import path from "node:path";
import { blankProject, blankTrack, LIMITS, noteLedger, publishStemProject } from "./store.js";
import { MIXER_LIMITS, normInserts, normParams } from "./mixer.js";
import { resolveMusicStems } from "../music/stem-source.js";

const controls = ["fader", "mute", "solo"];
const defaultEq = normParams("eq", {});
const dry = { fader: 0, mute: false, solo: false, eq: defaultEq };
const bandGains = ["b1_gain_db", "b2_gain_db", "b3_gain_db", "b4_gain_db"];

function refusal(message, status = 409) {
  return Object.assign(new Error(message), { status });
}

function hasAudibleEq(eq) {
  return eq.hp_on || eq.lp_on || bandGains.some((key) => Math.abs(eq[key]) >= 0.01);
}

function addEq(track, eq) {
  const [insert] = normInserts([{ type: "eq", params: eq }]);
  track.inserts.unshift(insert);
  return insert.id;
}

function initialMix(doc, stems, mix) {
  const tracks = {};
  for (const [i, stem] of stems.entries()) {
    const track = doc.tracks[i];
    const settings = mix.settings[stem.relative] || dry;
    for (const key of controls) track[key] = settings[key];
    const eqId = hasAudibleEq(settings.eq) ? addEq(track, settings.eq) : null;
    tracks[stem.relative] = { trackId: track.id, clipId: track.audioClips[0].id, eqId, settings };
  }
  doc.stemMix = { revision: mix.revision, tracks };
}

function legacyTrack(project, stem, file, events) {
  // The old handoff named the original DAW track and audio clip in provenance.
  // Track names and arrangement order may have changed since that import.
  const entries = events.filter((event) => event.type === "import"
    && event.data?.take === file && event.data?.source === `stems/${stem.relative}`);
  if (entries.length !== 1) return null;
  const [event] = entries;
  const track = project.tracks.find(({ id }) => id === event.data.track);
  if (!track?.audioClips.some((clip) => clip.id === event.data.clip && `audio/${clip.file}` === event.asset)) return null;
  return { trackId: track.id, clipId: event.data.clip, eqId: null, settings: dry };
}

function mergeChannel(track, previous, next, changes, eqChanges) {
  const conflicts = [];
  let mixUpdated = false;
  const apply = (host, key, oldValue, value, label) => {
    if (host[key] === value) return;
    if (host[key] === oldValue) {
      host[key] = value;
      mixUpdated = true;
    } else conflicts.push(label);
  };
  for (const key of changes) apply(track, key, previous.settings[key], next[key], key);
  if (eqChanges.length) {
    const insert = track.inserts.find(({ id }) => id === previous.eqId);
    if (insert?.type === "eq" && insert.enabled) {
      for (const key of eqChanges) apply(insert.params, key, previous.settings.eq[key], next.eq[key], "EQ");
    } else if (previous.eqId || (hasAudibleEq(next.eq) && track.inserts.length >= MIXER_LIMITS.insertsPerChain)) {
      conflicts.push("EQ");
    } else if (hasAudibleEq(next.eq)) {
      previous.eqId = addEq(track, next.eq);
      mixUpdated = true;
    }
  }
  return { mixUpdated, conflicts: [...new Set(conflicts)] };
}

async function updateMix(project, source, mix, file, readImports) {
  const stamp = project.stemMix;
  if (!mix.revision || (stamp && mix.revision <= stamp.revision)) {
    return stamp?.mixConflicts?.length ? { mixConflicts: stamp.mixConflicts } : undefined;
  }
  const tracked = stamp?.tracks || {};
  const imports = stamp ? [] : (await readImports?.(project.slug)) || [];
  let changed = false;
  let mixUpdated = false;
  const mixConflicts = [];
  for (const stem of source.stems) {
    const key = stem.relative;
    const entry = tracked[key] || legacyTrack(project, stem, file, imports);
    const prior = entry?.settings || dry;
    const next = mix.settings[key] || dry;
    if (entry) tracked[key] = entry;
    const changes = controls.filter((field) => prior[field] !== next[field]);
    const eqChanges = Object.keys(defaultEq).filter((field) => prior.eq[field] !== next.eq[field]);
    if (!changes.length && !eqChanges.length) continue;
    changed = true;
    const track = entry && project.tracks.find(({ id }) => id === entry.trackId);
    if (!track?.audioClips.some(({ id }) => id === entry.clipId)) {
      mixConflicts.push(`${stem.name} track`);
      continue;
    }
    // The safe baseline advances to the user's most recent Music intent.
    // An independently edited DAW value stays different and is still protected.
    const result = mergeChannel(track, entry, next, changes, eqChanges);
    entry.settings = next;
    mixUpdated ||= result.mixUpdated;
    mixConflicts.push(...result.conflicts.map((control) => `${stem.name} ${control}`));
  }
  if (!changed) return stamp?.mixConflicts?.length ? { mixConflicts: stamp.mixConflicts } : undefined;
  project.stemMix = { revision: mix.revision, tracks: tracked, mixConflicts };
  if (mixUpdated) noteLedger(project, { action: "sync_stem_mix", by: "user", detail: file });
  return { write: true, ...(mixUpdated ? { mixUpdated } : {}), ...(mixConflicts.length ? { mixConflicts } : {}) };
}

export async function openStemProject({ file, takes, stemsBusy, outputDir, importClip,
  readStemMix, readImports, sourceRevision, mixRevision }) {
  const resolveSource = () => resolveMusicStems({ file, takes, stemsBusy, outputDir });
  const source = await resolveSource();
  const { take, stems, revision: stemImport } = source;
  if (sourceRevision !== undefined && sourceRevision !== stemImport) {
    throw refusal("The saved stems changed. Reopen this take and try again.");
  }
  const basename = path.basename(file, path.extname(file));
  const readMix = async () => {
    const mix = await readStemMix?.(source) || { sourceRevision: stemImport, revision: 0, settings: {} };
    if (mix.sourceRevision !== stemImport || (mixRevision !== undefined && mixRevision !== mix.revision)) {
      throw refusal("The stem mix changed. Refresh the mix and try again.");
    }
    return mix;
  };
  const verifySource = async () => {
    if ((await resolveSource()).revision !== stemImport) {
      throw refusal("The stems changed during import. Try again once separation finishes.");
    }
  };
  const bpm = Number(take.bpm) || 120;
  const num = [2, 3, 4, 6].includes(Number(take.timesignature)) ? Number(take.timesignature) : 4;
  const doc = blankProject(`${String(take.title || basename).slice(0, 72)} (stems)`, { bpm, num, den: num === 6 ? 8 : 4 });
  doc.slug = `stems-${stemImport.slice(0, 32)}`;
  doc.stemImport = stemImport;
  const result = await publishStemProject(outputDir, doc, async (audioFolder) => {
    await readMix();
    for (const stem of stems) {
      const clip = await importClip(audioFolder, doc.sr, stem.full, stem.name);
      const track = blankTrack(stem.name);
      track.audioClips.push(clip);
      doc.tracks.push(track);
    }
    const longest = Math.max(...doc.tracks.map((track) => track.audioClips[0].durSamples)) / doc.sr;
    const meter = doc.meterMap[0];
    const barSeconds = 60 / doc.tempoMap[0].bpm * meter.num * 4 / meter.den;
    doc.lengthBars = Math.max(1, Math.ceil(longest / barSeconds));
    if (doc.lengthBars > LIMITS.lengthBars) {
      // The audio keeps its exact sample position. Use a longer default grid
      // if the take's requested tempo would exceed the project's bar limit.
      doc.tempoMap[0].bpm = 60;
      doc.meterMap[0] = { atBar: 1, num: 4, den: 4 };
      doc.lengthBars = Math.ceil(longest / 4);
      if (doc.lengthBars > LIMITS.lengthBars) throw refusal("These stems exceed the DAW project length limit.");
    }
    await verifySource();
    initialMix(doc, stems, await readMix());
    noteLedger(doc, { action: "import_stems", by: "user", detail: `${doc.tracks.length} stems from ${file}` });
  }, async (project) => {
    await verifySource();
    return updateMix(project, source, await readMix(), file, readImports);
  });
  return { ...result, imported: result.reused ? [] : doc.tracks.map((track, i) => ({
    id: track.id, source: stems[i].relative, clip: track.audioClips[0],
  })) };
}
