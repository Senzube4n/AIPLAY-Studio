import assert from "node:assert/strict";
import { mkdir, mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { createStemMix } from "./stem-mix.js";
import { openStemAudio } from "./stem-source.js";

test("stem mix revisions validate the exact source and serialize overlapping saves", async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), "aiplay-stem-mixer-"));
  t.after(() => rm(root, { force: true, recursive: true }));
  const config = { outputDir: path.join(root, "songs"), paths: { appData: path.join(root, "app") } };
  const file = "aiplay_Test song.flac";
  const stems = ["htdemucs/aiplay_Test song/bass.flac", "htdemucs/aiplay_Test song/drums.flac"];
  const take = { stems: [...stems].reverse(), durationSeconds: 30 };
  const takes = new Map([[file, take]]);
  const bassPath = path.join(config.outputDir, "stems", stems[0]);
  await mkdir(path.dirname(bassPath), { recursive: true });
  await writeFile(path.join(config.outputDir, file), "source");
  await writeFile(bassPath, "bass stem");
  await writeFile(path.join(config.outputDir, "stems", stems[1]), "drums stem");

  let busy = false;
  const dependencies = {
    config, takes, stemsBusy: () => busy,
    json: (res, status, body) => Object.assign(res, { status, ...body }),
    readBody: async (req) => req.body,
    sameOriginLocalJson: (req) => req.local,
  };
  let service = createStemMix(dependencies);
  const call = async (method, body, local = true, requested = file) => {
    const url = new URL("/api/music/stem-mix", "http://localhost");
    url.searchParams.set("file", requested);
    const res = {};
    assert.equal(await service.handle({ method, body, local }, res, url), true);
    return res;
  };
  const initial = await call("GET");
  assert.equal(initial.status, 200);
  assert.equal(initial.revision, 0);
  assert.equal(initial.durationSeconds, 30);
  assert.deepEqual(initial.stems.map(({ id, name }) => [id, name]), [[stems[0], "Bass"], [stems[1], "Drums"]]);
  assert.equal(initial.stems[0].url, `/api/stem/${encodeURIComponent(stems[0])}`);
  assert.equal(initial.stems[0].bytes, 9);
  const opened = await openStemAudio(bassPath, initial.stems[0].etag);
  const chunks = [];
  for await (const chunk of opened.stream) chunks.push(chunk);
  assert.equal(Buffer.concat(chunks).toString(), "bass stem");
  assert.equal(initial.settings[stems[0]].eq.b1_hz, 120);
  assert.equal(initial.settings[stems[1]].fader, 0);

  const request = { file, sourceRevision: initial.sourceRevision, revision: 0, settings: structuredClone(initial.settings) };
  assert.equal((await call("POST", request, false)).status, 403);
  const unchanged = await call("POST", request);
  assert.equal(unchanged.status, 200, unchanged.error);
  assert.equal(unchanged.revision, 0, "an unchanged mix keeps the same revision");
  request.settings[stems[0]].fader = 12.5;
  assert.equal((await call("POST", request)).status, 400);
  request.settings[stems[0]].fader = -8;
  request.settings[stems[0]].eq.b1_gain_db = { keys: [] };
  assert.equal((await call("POST", request)).status, 400);
  request.settings[stems[0]].eq.b1_gain_db = 5;
  request.settings[stems[0]].eq.hp_on = true;
  request.settings[stems[1]].solo = true;
  request.settings[stems[1]].mute = true;
  assert.equal((await call("POST", { ...request, settings: { ...request.settings, "another/file.flac": request.settings[stems[0]] } })).status, 400);
  const [first, second] = await Promise.all([call("POST", request), call("POST", request)]);
  assert.deepEqual([first.status, second.status].sort(), [200, 409]);
  assert.equal((first.status === 200 ? first : second).revision, 1);
  service = createStemMix(dependencies);
  const saved = await call("GET");
  assert.equal(saved.revision, 1);
  assert.deepEqual(saved.settings, request.settings);
  assert.equal((await readdir(path.join(config.paths.appData, "music-stem-mixes"))).length, 1);

  busy = true;
  assert.equal((await call("GET")).status, 409);
  busy = false;
  await writeFile(bassPath, "the separation has been redone");
  await assert.rejects(openStemAudio(bassPath, initial.stems[0].etag), { status: 412 });
  assert.equal((await call("POST", { ...request, revision: 1 })).status, 409);
  const replacement = await call("GET");
  assert.notEqual(replacement.sourceRevision, saved.sourceRevision);
  assert.equal(replacement.revision, 0);
  assert.equal(replacement.settings[stems[0]].fader, 0);
  assert.equal((await call("GET", undefined, true, "../outside.flac")).status, 400);
  takes.set("aiplay_Test song.wav", take);
  assert.equal((await call("GET")).status, 409, "a take with ambiguous stem ownership is refused");
});
