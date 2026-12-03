import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { copyFile, mkdir, mkdtemp, readdir, readFile, rm, utimes, writeFile } from "node:fs/promises";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import test from "node:test";

test("the local Production action publishes one editable project only after all stems import", async (t) => {
  const tmp = await mkdtemp(path.join(os.tmpdir(), "aiplay-stem-project-"));
  process.env.AIPLAY_OUTPUT = path.join(tmp, "output");
  process.env.AIPLAY_APPDATA = path.join(tmp, "appdata");
  process.env.AIPLAY_DAW_NO_SERVE = "1";
  const { config } = await import("../config.js");
  const { createDawRoutes } = await import("./routes.js");
  const { createStemMix } = await import("../music/stem-mix.js");
  const { normInserts } = await import("./mixer.js");
  const { audioDir, DAW_DIR, listProjects, projectDir, updateProject } = await import("./store.js");
  const provenance = await import("../provenance.js");
  const takes = new Map();
  const json = (res, status, data) => {
    res.writeHead(status, { "Content-Type": "application/json" });
    res.end(JSON.stringify(data));
  };
  let codecRuns = 0, splitting = false;
  const stemsBusy = () => splitting;
  const sameOriginLocalJson = (req) => req.headers.origin === `http://${req.headers.host}`
    && req.headers["content-type"] === "application/json";
  const readBody = async (req) => {
    let raw = "";
    for await (const chunk of req) raw += chunk;
    return JSON.parse(raw);
  };
  const stemMix = createStemMix({ config, takes, stemsBusy, json, readBody, sameOriginLocalJson });
  const handle = createDawRoutes({
    config, json, provenance, takes, stemsBusy, readBody, sameOriginLocalJson, readStemMix: stemMix.read,
    spawnPython: (args, opts) => {
      if (path.basename(args[0]) === "capture.py") codecRuns++;
      return spawn(config.python, args, { ...opts, windowsHide: true,
        env: { ...process.env, ...opts.env, CUDA_VISIBLE_DEVICES: "-1" } });
    },
  });
  const server = http.createServer(async (req, res) => {
    req.lanClient = req.headers["x-fixture-lan"] === "1";
    try {
      const url = new URL(req.url, "http://localhost");
      if (!await stemMix.handle(req, res, url) && !await handle(req, res, url)) json(res, 404, { error: "No route." });
    } catch (error) {
      json(res, 500, { error: error.message });
    }
  });
  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    await rm(tmp, { recursive: true, force: true });
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const postJson = async (url, data, overrides) => {
    const response = await fetch(base + url, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: base, ...overrides },
      body: JSON.stringify(data),
    });
    return { status: response.status, ...await response.json() };
  };
  const post = (data, overrides) => postJson("/api/daw/from-stems", data, overrides);
  const generate = (file, seconds) => execFileSync("ffmpeg", ["-v", "error", "-f", "lavfi", "-i",
    "aevalsrc=0.2*sin(2*PI*440*t)|0.1*cos(2*PI*659*t):s=44100", "-t", String(seconds), file], { windowsHide: true });
  const take = "My take.flac";
  const stems = ["htdemucs_ft/My take/drums.flac", "htdemucs_ft/My take/vocals.flac"];
  await mkdir(path.join(config.outputDir, "stems", "htdemucs_ft", "My take"), { recursive: true });
  for (const [i, stem] of stems.entries()) generate(path.join(config.outputDir, "stems", stem), 1.5 + i);
  await copyFile(path.join(config.outputDir, "stems", stems[0]), path.join(config.outputDir, take));
  takes.set(take, { title: "Test mix", bpm: 120, timesignature: 3, stems: [...stems].reverse() });

  assert.equal((await post({ file: take }, { Origin: "https://other.invalid" })).status, 403);
  assert.equal((await post({ file: take }, { "x-fixture-lan": "1" })).status, 403);
  assert.equal((await post({ file: "../My take.flac" })).status, 400);
  assert.equal((await post({ file: "Unknown.flac" })).status, 404);
  takes.set(take, { stems: ["htdemucs_ft/Other take/vocals.flac"] });
  assert.equal((await post({ file: take })).status, 409);
  takes.set(take, { title: "Test mix", bpm: 120, timesignature: 3, stems });
  splitting = true;
  assert.equal((await post({ file: take })).status, 409);
  splitting = false;
  assert.equal(codecRuns, 0);

  takes.set("My take.mp3", { stems });
  const ambiguous = await post({ file: take });
  assert.equal(ambiguous.status, 409);
  assert.match(ambiguous.error, /shares these stem files/);
  assert.equal(codecRuns, 0);
  takes.delete("My take.mp3");

  const mixUrl = "/api/music/stem-mix";
  const { sourceRevision, settings } = await fetch(`${base}${mixUrl}?file=${encodeURIComponent(take)}`).then((res) => res.json());
  const [drums, vocals] = stems;
  Object.assign(settings[drums], { fader: -3, mute: true, eq: { b1_gain_db: -4 } });
  Object.assign(settings[vocals], { fader: -6, solo: true, eq: { hp_on: true, hp_hz: 91 } });
  const saveMix = (revision) => postJson(mixUrl, { file: take, sourceRevision, revision, settings });
  const seeded = await saveMix(0);
  assert.equal(seeded.status, 200, seeded.error);
  assert.equal((await post({ file: take, sourceRevision, mixRevision: 0 })).status, 409);
  assert.equal((await post({ file: take, sourceRevision: "a".repeat(64), mixRevision: 1 })).status, 409);
  assert.equal(codecRuns, 0);
  const openMix = (mixRevision) => post({ file: take, sourceRevision, mixRevision });
  const [first, second] = await Promise.all([
    post({ file: take, sourceRevision, mixRevision: 1, stems: ["ignore-this.flac"] }), openMix(1),
  ]);
  assert.equal(first.status, 200, first.error);
  assert.equal(second.status, 200, second.error);
  assert.deepEqual([first.reused, second.reused].sort(), [false, true]);
  assert.equal(first.daw, second.daw);
  assert.equal(codecRuns, 4, "only one decode and encode per stem");
  const slug = first.daw;
  const { project: doc, totalSeconds } = await fetch(`${base}/api/daw/project/${slug}`).then((res) => res.json());
  assert.equal(doc.name, "Test mix (stems)");
  assert.equal(doc.master.stereo, true);
  assert.equal(doc.master.outputMode, "transparent");
  assert.equal(doc.meterMap[0].num, 3);
  assert.equal(doc.tempoMap[0].bpm, 120);
  assert.equal(doc.lengthBars, 2);
  assert.equal(totalSeconds, 3);
  assert.deepEqual(doc.tracks.map((track) => track.name), ["Drums", "Vocals"]);
  assert.deepEqual(doc.tracks.map(({ fader, mute, solo }) => [fader, mute, solo]), [[-3, true, false], [-6, false, true]]);
  assert.equal(doc.tracks[0].inserts[0].params.b1_gain_db, -4);
  assert.equal(doc.tracks[1].inserts[0].params.hp_hz, 91);
  for (const [i, track] of doc.tracks.entries()) {
    assert.equal(track.audioClips.length, 1);
    const { file, channels, bar, beat, tick, shiftSamples, gainDb, durSamples, source_sr } = track.audioClips[0];
    assert.deepEqual({ channels, bar, beat, tick, shiftSamples, gainDb, source_sr },
      { channels: 2, bar: 1, beat: 1, tick: 0, shiftSamples: 0, gainDb: 0, source_sr: 44100 });
    assert.equal(durSamples, doc.sr * (1.5 + i));
    const response = await fetch(`${base}/api/daw/take/${slug}/${file}`);
    assert.equal(response.status, 200);
    const asset = path.join(audioDir(slug), file);
    assert.deepEqual(Buffer.from(await response.arrayBuffer()), await readFile(asset));
    const stream = JSON.parse(execFileSync("ffprobe", ["-v", "error", "-show_streams", "-of", "json", asset],
      { encoding: "utf8", windowsHide: true })).streams[0];
    assert.equal(stream.codec_name, "flac");
    assert.equal(stream.channels, 2);
    assert.equal(Number(stream.sample_rate), doc.sr);
  }
  const rendered = await postJson("/api/daw", { action: "render", slug });
  assert.equal(rendered.status, 200, rendered.error);
  const renderedAudio = await fetch(base + rendered.regions[0].url);
  assert.equal(renderedAudio.status, 200);
  const mixFile = path.join(tmp, "daw-mix.wav");
  await writeFile(mixFile, Buffer.from(await renderedAudio.arrayBuffer()));
  const decoded = execFileSync("ffmpeg", ["-v", "error", "-i", mixFile, "-f", "f32le", "-c:a", "pcm_f32le", "-"],
    { windowsHide: true, maxBuffer: 4 * 1024 * 1024 });
  assert.equal(decoded.length, totalSeconds * doc.sr * 8);
  const peakAt = (from, to) => {
    let peak = 0;
    for (let frame = from * doc.sr; frame < to * doc.sr; frame++) {
      peak = Math.max(peak, Math.abs(decoded.readFloatLE(frame * 8)));
    }
    return peak;
  };
  assert.ok(Math.abs(peakAt(0.5, 1) - 0.1) < 0.005, "the rendered rack applies the soloed vocal fader");
  assert.ok(Math.abs(peakAt(0.5, 1) - peakAt(1.75, 2)) < 0.0001, "the shorter muted drum track does not leak into the mix");
  assert.equal(peakAt(2.75, 3), 0);
  const { events } = await provenance.read({ dir: projectDir(slug) });
  assert.deepEqual(events.map((event) => ({ actor: event.actor, type: event.type, take: event.data.take, source: event.data.source, asset: event.asset })),
    doc.tracks.map((track, i) => ({ actor: "user", type: "import", take, source: `stems/${stems[i]}`, asset: `audio/${track.audioClips[0].file}` })));
  const edited = await updateProject(slug, (project) => {
    const track = project.tracks[0];
    track.name = "Edited drums";
    track.fader = -15;
    track.inserts[0].params.b1_gain_db = -10;
    track.inserts.push(...normInserts([{ type: "compressor" }]));
  });
  const updatedTag = new Date(Date.now() + 3000);
  await utimes(path.join(config.outputDir, take), updatedTag, updatedTag);
  const loadProject = async () => (await fetch(`${base}/api/daw/project/${slug}`).then((res) => res.json())).project;
  assert.deepEqual(await openMix(1), { status: 200, ok: true, daw: slug, reused: true });
  assert.equal((await loadProject()).updatedAt, edited.updatedAt, "same Music recipe does not rewrite DAW edits");
  Object.assign(settings[drums], { fader: -8, mute: false, eq: { b1_gain_db: -6, b2_gain_db: 2 } });
  Object.assign(settings[vocals], { fader: -9, solo: false, eq: { hp_on: true, hp_hz: 104 } });
  assert.equal((await saveMix(1)).status, 200);
  assert.equal((await openMix(1)).status, 409);
  const sync = await openMix(2);
  assert.equal(sync.status, 200, sync.error);
  assert.deepEqual(sync.mixConflicts, ["Drums fader", "Drums EQ"]);
  assert.equal(sync.mixUpdated, true);
  const synced = await loadProject();
  assert.equal(synced.tracks[0].name, "Edited drums");
  assert.equal(synced.tracks[0].fader, -15);
  assert.equal(synced.tracks[0].mute, false);
  assert.equal(synced.tracks[0].inserts[0].params.b1_gain_db, -10);
  assert.equal(synced.tracks[0].inserts[0].params.b2_gain_db, 2);
  assert.equal(synced.tracks[0].inserts[1].type, "compressor");
  assert.equal(synced.tracks[1].fader, -9);
  assert.equal(synced.tracks[1].solo, false);
  assert.equal(synced.tracks[1].inserts[0].params.hp_hz, 104);
  assert.deepEqual((await openMix(2)).mixConflicts, sync.mixConflicts);
  assert.equal((await loadProject()).updatedAt, synced.updatedAt);
  assert.notDeepEqual(synced.tracks[0].inserts[0].params, doc.tracks[0].inserts[0].params);

  // Simulate the old imported document. Its original clip IDs remain in the
  // ledger, while the user has renamed one track and rearranged both of them.
  await updateProject(slug, (project) => {
    delete project.stemMix;
    for (const track of project.tracks) {
      Object.assign(track, { fader: 0, mute: false, solo: false, inserts: [] });
    }
    project.tracks.reverse();
  });
  const legacySync = await openMix(2);
  assert.equal(legacySync.mixUpdated, true);
  assert.equal(legacySync.mixConflicts, undefined);
  const legacy = await loadProject();
  assert.deepEqual(legacy.tracks.map(({ name, fader }) => [name, fader]), [["Vocals", -9], ["Edited drums", -8]]);
  assert.equal(codecRuns, 4);

  await writeFile(path.join(config.outputDir, "stems", stems[1]), "Unreadable audio");
  const failed = await post({ file: take });
  assert.ok(failed.status >= 400, "a decode error fails the request");
  assert.equal(codecRuns, 7, "the second import failed after staging its first stem");
  assert.deepEqual((await listProjects()).map((project) => project.slug), [slug]);
  assert.deepEqual(await readdir(path.join(DAW_DIR(), ".imports")), []);
});
