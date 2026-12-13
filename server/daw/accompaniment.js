import { randomInt, randomUUID } from "node:crypto";
import { constants } from "node:fs";
import { copyFile, mkdir, mkdtemp, rm, unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { audioDir, audioJobClips, blankAudioClip, blankTrack, buildTimeline, LIMITS, newId, noteEvents, projectDir, readProject, SR } from "./store.js";
import { instrumentsDir } from "./patches.js";
import { BACKING_DB, checkMagenta, magentaPaths, renderMagenta } from "./magenta.js";

const ROLES = new Set(["bass", "drums", "other", "bass+drums", "bass+other", "drums+other", "bass+drums+other"]);
const PREVIEW_MS = 15 * 60_000;
const stale = () => new Error("The project changed. Reload it and generate a new preview.");

function checkProject(doc, source) {
  if (!doc || doc.id !== source.id || doc.updatedAt !== source.updatedAt || doc.slug !== source.slug
      || projectDir(source.slug) !== source.root) throw stale();
  if (doc.tracks.length >= LIMITS.tracks) throw new Error("Free a track before adding accompaniment.");
}

/** Same bar clock and voice jobs as region rendering, isolated before the
 * mixer. Round both endpoints so adjacent selections meet at one sample. */
export function passage(doc, { track, fromBar, toBar, role, style = "" }) {
  const selected = doc.tracks.find(t => t.id === track);
  if (!selected) throw new Error("Select a source track.");
  if (!ROLES.has(role) || typeof style !== "string" || style.length > 240 || /^\s*-|[\x00-\x1f]/.test(style)) {
    throw new Error("Choose a part and a short style description.");
  }
  if (![fromBar, toBar].every(Number.isInteger) || fromBar < 1 || fromBar > toBar
      || toBar > doc.lengthBars || toBar - fromBar >= 16) throw new Error("Select 1 to 16 whole bars in the project.");
  const timeline = buildTimeline(doc);
  const t0 = timeline[fromBar - 1].sec, last = timeline[toBar - 1], t1 = last.sec + last.secLen;
  const start = Math.round(t0 * SR), length = Math.round(t1 * SR) - start;
  if (length > SR * 60 || length < SR) throw new Error("Select between 1 and 60 seconds of music.");
  const dry = { ...doc, tracks: [{ ...selected, mute: false, solo: false, inserts: [], sends: [] }] };
  const notes = noteEvents(dry).filter(e => e.startSec < t1 && e.endSec > t0).map(e => ({
    inst: e.inst, params: e.params, midi: e.midi, vel: e.vel, start_sample: e.startSample,
    dur_samples: e.durSamples, gain_db: e.gainDb, seed: e.seed,
  }));
  const audio = audioJobClips(dry, doc.slug, t0, t1);
  if (!audio.length && !notes.length) throw new Error("There are no notes or audio in these bars.");
  return {
    job: { sr: SR, start_sample: start, n_samples: length, instruments_dir: instrumentsDir(), notes, audio },
    metadata: { model: "magenta-realtime-3", sourceTrack: track, fromBar, toBar, role,
      style: style.trim(), seed: randomInt(0x80000000) },
  };
}

export function createAccompaniment({ config, render, mutate, encode, check = checkMagenta, generate = renderMagenta }) {
  // Bound memory even if a tab vanishes. No project asset until explicit keep.
  const previews = new Map();
  let active = false;
  function forget(token) {
    clearTimeout(previews.get(token)?.timer);
    previews.delete(token);
  }

  async function keep(p) {
    const { source, metadata, solo } = p;
    checkProject(await readProject(source.slug), source);
    const dir = await mkdtemp(path.join(tmpdir(), "aiplay-keep-"));
    let created;
    try {
      // capture.py can encode float PCM even without PyAV. In that case the
      // asset is a float WAV understood by the DAW's built-in reader.
      const raw = path.join(dir, "part.f32");
      const pcm = Buffer.alloc((solo.length - 44) * 2);
      for (let i = 44; i < solo.length; i += 2) pcm.writeFloatLE(solo.readInt16LE(i) / 32768, (i - 44) * 2);
      await writeFile(raw, pcm);
      const name = "Magenta · " + metadata.role.replaceAll("+", " + ");
      const enc = await encode({ sr: SR, raw, channels: 2, out: path.join(dir, newId("imp") + ".flac") });
      const clip = blankAudioClip(path.basename(enc.out), {
        name, bar: metadata.fromBar, by: "agent", generated: metadata, durSamples: enc.n_samples,
        channels: enc.channels, format: enc.format, peak: enc.peak, sr: SR, source_sr: SR, source_channels: 2,
      });
      if (clip.durSamples !== (solo.length - 44) / 4 || clip.channels !== 2) throw new Error("Accompaniment import changed the audio length or channels.");
      const track = blankTrack(name, "pluck", { mute: true, gainDb: BACKING_DB, audioClips: [clip] });
      return await mutate(source.slug, {}, "accompaniment", async doc => {
        checkProject(doc, source);
        const folder = audioDir(source.slug);
        await mkdir(folder, { recursive: true });
        const dest = path.join(folder, clip.file);
        await copyFile(enc.out, dest, constants.COPYFILE_EXCL);
        created = dest;
        checkProject(doc, source);
        doc.tracks.push(track);
        return { track: track.id, clip, ledger: { detail: name + " at bar " + metadata.fromBar } };
      });
    } catch (error) {
      if (created) await unlink(created).catch(() => {});
      throw error;
    } finally {
      await rm(dir, { recursive: true, force: true, maxRetries: 3 }).catch(() => {});
    }
  }

  return async (b, signal) => {
    if (config.cloudOnly || config.remoteOnly) throw new Error("Open a local Studio to use Magenta.");
    if (b.action === "generate" || b.action === "status") {
      if (active) throw new Error("Magenta is busy. Wait for the current preview.");
      active = true;
      try {
        const paths = magentaPaths(config);
        await check(paths, signal);
        if (b.action === "status") return { ready: true, backend: paths.backend };
        if (previews.size >= 2) throw new Error("Close another preview or wait for it to expire.");
        const { slug, id, updatedAt } = b;
        if (typeof slug !== "string" || !/^[a-z0-9][a-z0-9-]{0,80}$/.test(slug)) throw new Error("Select a project.");
        const source = { slug, id, updatedAt, root: projectDir(slug) };
        const doc = await readProject(slug);
        checkProject(doc, source);
        const selection = passage(doc, b);
        const result = await generate(paths, selection, render, signal);
        checkProject(await readProject(slug), source);
        signal.throwIfAborted();
        const token = randomUUID();
        const timer = setTimeout(() => forget(token), PREVIEW_MS);
        timer.unref();
        previews.set(token, { source, metadata: selection.metadata, ...result, timer });
        return { token };
      } finally { active = false; }
    }

    const p = previews.get(b.token);
    if (!p || b.slug !== p.source.slug || b.id !== p.source.id) throw new Error("This preview expired. Generate a new one.");
    if (p.saving) throw new Error("Already saving this accompaniment.");
    if (b.action === "discard") { forget(b.token); return { discarded: true }; }
    if (b.action === "listen") return b.solo ? p.solo : p.mix;
    if (b.action !== "keep") throw new Error("Unknown accompaniment action.");
    p.saving = true;
    try {
      const mutation = await keep(p);
      forget(b.token);
      return { mutation, root: p.source.root };
    } finally { p.saving = false; }
  };
}
