/** Offline setup fixtures. No runtime, real weights or network required. */
import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { MAGENTA_Q8, setupMagenta } from "../scripts/setup-magenta.mjs";

const data = Buffer.from("GGUF tiny offline fixture");
async function fixture(t) {
  const dir = await mkdtemp(path.join(tmpdir(), "aiplay-mrt3-setup-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const messages = [], downloads = [], probes = [];
  const options = {
    config: { paths: { appData: dir } },
    env: { AIPLAY_MRT3_CLI: path.join(dir, "runtime"), AIPLAY_MRT3_MODEL: path.join(dir, "model.gguf") },
    pin: { ...MAGENTA_Q8, bytes: data.length, sha256: createHash("sha256").update(data).digest("hex") },
    print: message => messages.push(message),
    check: async paths => probes.push(paths),
    fetchFn: async (url, init) => { downloads.push({ url, init }); return new Response(data); },
  };
  return { dir, model: options.env.AIPLAY_MRT3_MODEL, options, messages, downloads, probes };
}

test("Magenta setup requires an explicit action and absolute paths", async t => {
  const f = await fixture(t);
  for (const args of [[], ["--help"]]) await setupMagenta(args, f.options);
  assert.match(f.messages[0], /CC BY 4\.0/);
  assert.match(f.messages[0], /magenta-realtime-3#terms-of-use/);
  for (const args of [["--download", "--check"], ["--install"], ["--download", "https://example.org"]]) {
    await assert.rejects(setupMagenta(args, f.options), /--download/);
  }
  for (const key of ["AIPLAY_MRT3_CLI", "AIPLAY_MRT3_MODEL"]) {
    await assert.rejects(setupMagenta(["--download"], { ...f.options, env: { [key]: "relative" } }), /absolute/);
  }
  assert.deepEqual(await readdir(f.dir), []);
  assert.deepEqual(f.downloads, []);
  assert.deepEqual(f.probes, []);
});

test("Magenta setup downloads only the pinned Q8 file and checks the loader offline", async t => {
  const f = await fixture(t);
  assert.equal(MAGENTA_Q8.bytes, 3594652384);
  assert.match(MAGENTA_Q8.sha256, /^[0-9a-f]{64}$/);
  assert.match(MAGENTA_Q8.url, /^https:\/\/huggingface\.co\/audio-cpp\/Magenta-RealTime-3-GGUF\/resolve\/[0-9a-f]{40}\/magenta-rt3-base-q8_0\.gguf$/);
  await assert.rejects(setupMagenta(["--check"], f.options), /Missing/);
  await setupMagenta(["--download"], f.options);
  await setupMagenta(["--download"], f.options);
  assert.deepEqual(f.probes, []);
  assert.deepEqual(await readdir(f.dir), ["model.gguf"]);
  assert.deepEqual(await readFile(f.model), data);
  await setupMagenta(["--check"], f.options);
  assert.deepEqual(f.probes, [{ model: f.model, cli: f.options.env.AIPLAY_MRT3_CLI, backend: "cpu" }]);
  assert.equal(f.downloads.length, 1);
  assert.equal(f.downloads[0].url, MAGENTA_Q8.url);
  assert.equal(f.downloads[0].init.redirect, "manual");
  assert.deepEqual(f.downloads[0].init.headers, {});
});

test("Magenta setup reuses Studio's model location and resumes exact partial data", async t => {
  const f = await fixture(t);
  f.options.env = {};
  await setupMagenta(["--download"], f.options);
  const model = path.join(f.dir, "magenta-rt3", "models", "magenta-rt3-base-q8_0.gguf");
  assert.deepEqual(await readFile(model), data);
  f.options.env = { AIPLAY_MRT3_MODEL: f.model };
  await writeFile(f.model + ".part", data.subarray(0, 3));
  f.options.fetchFn = async (url, { headers }) => {
    assert.equal(headers.Range, "bytes=3-");
    return new Response(data.subarray(3), { status: 206, headers: { "content-range": `bytes 3-${data.length - 1}/${data.length}` } });
  };
  await setupMagenta(["--download"], f.options);
  assert.deepEqual(await readFile(f.model), data);
});

test("Magenta setup rejects damaged content and keeps unrelated files", async t => {
  const f = await fixture(t);
  const bad = Buffer.alloc(data.length);
  f.options.fetchFn = async () => new Response(bad);
  await assert.rejects(setupMagenta(["--download"], f.options), /checksum/);
  assert.deepEqual(await readdir(f.dir), []);
  await writeFile(f.model, bad);
  await assert.rejects(setupMagenta(["--download"], f.options), /different file/);
  await assert.rejects(setupMagenta(["--check"], f.options), /incorrect/);
  assert.deepEqual(f.probes, []);
  assert.deepEqual(await readFile(f.model), bad);
});
