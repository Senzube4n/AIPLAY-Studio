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
  const { config } = await import("../config.js");
  const { createDawRoutes } = await import("./routes.js");
  const { audioDir, DAW_DIR, listProjects, projectDir, updateProject } = await import("./store.js");
  const provenance = await import("../provenance.js");
  const takes = new Map();
  const json = (res, status, data) => {
    res.writeHead(status, { "Content-Type": "application/json" });
    res.end(JSON.stringify(data));
  };
  let codecRuns = 0, splitting = false;
  const handle = createDawRoutes({
    config, json, provenance, takes,
    stemsBusy: () => splitting,
    sameOriginLocalJson: (req) => req.headers.origin === `http://${req.headers.host}`
      && req.headers["content-type"] === "application/json",
    readBody: async (req) => {
      let raw = "";
      for await (const chunk of req) raw += chunk;
      return JSON.parse(raw);
    },
    spawnPython: (args, opts) => {
      codecRuns++;
      return spawn(config.python, args, { ...opts, windowsHide: true,
        env: { ...process.env, ...opts.env, CUDA_VISIBLE_DEVICES: "-1" } });
    },
  });
  const server = http.createServer(async (req, res) => {
    req.lanClient = req.headers["x-fixture-lan"] === "1";
    try {
      if (!await handle(req, res, new URL(req.url, "http://localhost"))) json(res, 404, { error: "No route." });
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
  const post = async (data, overrides) => {
    const response = await fetch(`${base}/api/daw/from-stems`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: base, ...overrides },
      body: JSON.stringify(data),
    });
    return { status: response.status, ...await response.json() };
  };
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

  const [first, second] = await Promise.all([post({ file: take, stems: ["ignore-this.flac"] }), post({ file: take })]);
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
  const { events } = await provenance.read({ dir: projectDir(slug) });
  assert.deepEqual(events.map((event) => ({ actor: event.actor, type: event.type, take: event.data.take, source: event.data.source, asset: event.asset })),
    doc.tracks.map((track, i) => ({ actor: "user", type: "import", take, source: `stems/${stems[i]}`, asset: `audio/${track.audioClips[0].file}` })));
  await updateProject(slug, (project) => { project.tracks[0].name = "Edited drums"; });
  const updatedTag = new Date(Date.now() + 3000);
  await utimes(path.join(config.outputDir, take), updatedTag, updatedTag);
  assert.deepEqual(await post({ file: take }), { status: 200, ok: true, daw: slug, reused: true });
  assert.equal((await fetch(`${base}/api/daw/project/${slug}`).then((res) => res.json())).project.tracks[0].name, "Edited drums");
  assert.equal(codecRuns, 4);

  await writeFile(path.join(config.outputDir, "stems", stems[1]), "Unreadable audio");
  const failed = await post({ file: take });
  assert.ok(failed.status >= 400, "a decode error fails the request");
  assert.equal(codecRuns, 7, "the second import failed after staging its first stem");
  assert.deepEqual((await listProjects()).map((project) => project.slug), [slug]);
  assert.deepEqual(await readdir(path.join(DAW_DIR(), ".imports")), []);
});
