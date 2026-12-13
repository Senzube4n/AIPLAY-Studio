import assert from "node:assert/strict";
import { test, after } from "node:test";
import path from "node:path";
import { tmpdir } from "node:os";
import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { createAccompaniment, passage } from "./accompaniment.js";
import { audition, condition, magentaArgs, checkMagenta } from "./magenta.js";
import { bounceOrigin, hasMagentaAudio } from "./bounce-origin.js";
import { createDawRoutes } from "./routes.js";
import { config } from "../config.js";
import { audioDir, blankAudioClip, blankProject, blankTrack, createProject, readProject, SR, updateProject } from "./store.js";

const prev = config.outputDir;
const root = await mkdtemp(path.join(tmpdir(), "studio-accompaniment-"));
config.outputDir = root;
after(async () => { config.outputDir = prev; await rm(root, { recursive: true, force: true }); });
const signal = new AbortController().signal;
const fakeConfig = { paths: { appData: root } };
const dryTrack = () => blankTrack("Source", "pluck", { mute: true,
  audioClips: [blankAudioClip("test.flac", { durSamples: 10 * SR })] });
const range = { fromBar: 2, toBar: 3, role: "bass+drums", style: "swing" };

test("dry render isolates one muted track across meter and tempo changes", () => {
  const d = blankProject("Grid");
  d.tracks = [dryTrack(), blankTrack("Other", "pluck", { solo: true })];
  d.tempoMap.push({ atBar: 3, bpm: 90 });
  d.meterMap.push({ atBar: 3, num: 3, den: 8 });
  const b = { ...range, track: d.tracks[0].id };
  const { job, metadata } = passage(d, b);
  assert.equal(job.start_sample, 2 * SR);
  assert.equal(job.n_samples, 3 * SR);
  assert.deepEqual(job.audio.map(a => a.track_id), [b.track]);
  assert.equal(d.tracks[0].mute, true);
  assert.equal(metadata.role, b.role);
  for (const patch of [{ track: "other" }, { fromBar: 2.5 }, { toBar: 19 }, { fromBar: 4 },
    { role: "unsupported" }, { style: "--backend" }, { style: "x".repeat(241) }, { fromBar: 10, toBar: 10 }]) {
    assert.throws(() => passage(d, { ...b, ...patch }));
  }
  d.tempoMap = [{ atBar: 1, bpm: 20 }];
  d.meterMap = [{ atBar: 1, num: 4, den: 4 }];
  assert.throws(() => passage(d, { ...b, toBar: 8 }), /60 seconds/);
});

test("explicit offline audio.cpp arguments keep text together and omit duration", async () => {
  const args = magentaArgs({ backend: "cpu", model: "/fixed/file.gguf" },
    { ...range, seed: 8, style: "jazz & strings" }, "/in.wav", "/out.wav");
  for (const x of ["magenta_realtime_3", "offline", "jazz & strings", "target_role=bass+drums", "seed=8"]) assert.ok(args.includes(x));
  assert.doesNotMatch(args.join(" "), /duration/);
  await assert.rejects(checkMagenta({ backend: "cpu", model: "fake", cli: "fake" }, signal), /runtime/);
});

test("pre-roll, fractional codec frames and solo vs mix sample boundaries", () => {
  const length = 150768;
  const dry = Buffer.alloc(44 + 4 * length);
  dry.write("RIFF"); dry.write("fmt ", 12); dry.writeUInt32LE(16, 16); dry.writeUInt32LE(SR, 24);
  dry.write("data", 36); dry.writeUInt32LE(4 * length, 40);
  assert.throws(() => condition(dry, length), /silent/);
  dry.writeFloatLE(0.5, 44);
  const input = condition(dry, length);
  assert.equal(input.readInt16LE(44 + 13440 * 4), 16384);
  assert.equal((input.length - 44) % (1920 * 4), 0);
  const out = Buffer.from(input.subarray(0, -1920 * 4));
  out.writeUInt32LE(out.length - 8, 4); out.writeUInt32LE(out.length - 44, 40);
  out.fill(0, 44);
  assert.throws(() => audition(input, out, length), /silence/);
  out.writeInt16LE(4000, 44);
  const { mix, solo } = audition(input, out, length);
  const gain = 10 ** (-6 / 20);
  assert.equal(mix.readInt16LE(44), Math.round((16384 + 4000 * gain) / (1 + gain)));
  assert.equal(solo.readInt16LE(44), 4000);
  assert.equal(solo.length, 44 + 4 * length);
  assert.equal(solo.readUInt32LE(40), length * 4);
  assert.throws(() => audition(input, out.subarray(1), length), /incompatible/);
});

async function fixture(overrides = {}) {
  const fresh = await createProject("Preview");
  const d = await updateProject(fresh.slug, doc => { doc.tracks = [dryTrack()]; });
  const b = { ...range, slug: d.slug, id: d.id, updatedAt: d.updatedAt, track: d.tracks[0].id };
  const action = createAccompaniment({
    config: fakeConfig, check: async () => {},
    generate: async () => ({ mix: Buffer.from("mix"), solo: Buffer.alloc(52) }),
    async encode(job) {
      assert.equal((await readFile(job.raw)).length, 16);
      await writeFile(job.out, "backing");
      return { ...job, format: "flac", n_samples: 2 };
    },
    async mutate(slug, _, action, apply) {
      assert.equal(action, "accompaniment");
      let extra;
      const doc = await updateProject(slug, async draft => { extra = await apply(draft); });
      return { doc, extra };
    },
    ...overrides,
  });
  return { b, d, call: (name, more = {}, s = signal) => action({ ...b, ...more, action: name }, s) };
}

test("generate, listen and discard never mutate the project", async () => {
  const { b, d, call } = await fixture();
  const p = await call("generate");
  assert.equal((await call("listen", p)).toString(), "mix");
  assert.equal((await call("listen", { ...p, solo: true })).length, 52);
  await assert.rejects(call("keep", { ...p, id: "another" }), /expired/);
  await call("discard", p);
  await assert.rejects(call("keep", p), /expired/);
  assert.deepEqual(await readProject(b.slug), d);
  await assert.rejects(readdir(audioDir(b.slug)), { code: "ENOENT" });
});

test("only keep imports a new muted stereo clip with provenance, exactly once", async () => {
  const { call, b } = await fixture();
  const p = await call("generate");
  const results = await Promise.allSettled([call("keep", p), call("keep", p)]);
  assert.equal(results.filter(r => r.status === "fulfilled").length, 1);
  const d = await readProject(b.slug);
  assert.equal(d.tracks.length, 2);
  const t = d.tracks[1], c = t.audioClips[0];
  assert.ok(t.mute);
  assert.equal(t.gainDb, -6);
  assert.equal(c.bar, b.fromBar);
  assert.equal(c.generated.sourceTrack, b.track);
  assert.equal(c.channels, 2);
  assert.deepEqual(await readdir(audioDir(b.slug)), [c.file]);
  assert.ok(!hasMagentaAudio(d));
  t.mute = false;
  assert.ok(hasMagentaAudio(d));
  assert.equal(bounceOrigin(d), "composite-synthetic");
  await assert.rejects(call("keep", p), /expired/);
});

test("a concurrent edit during encoding rejects stale adoption inside the writer", async () => {
  const { call, b } = await fixture({ async encode(job) {
    await updateProject(b.slug, doc => { doc.name = "Changed"; });
    await writeFile(job.out, "ignored");
    return { ...job, n_samples: 2 };
  } });
  const p = await call("generate");
  await assert.rejects(call("keep", p), /project changed/);
  assert.equal((await readProject(b.slug)).tracks.length, 1);
  await assert.rejects(readdir(audioDir(b.slug)), { code: "ENOENT" });
});

test("single flight, revision checks, cancellation and output folder changes", async () => {
  let release;
  const { call } = await fixture({ generate: () => new Promise(resolve => { release = resolve; }) });
  await assert.rejects(call("generate", { slug: "../other" }), /project/);
  await assert.rejects(call("generate", { updatedAt: -1 }), /changed/);
  const abort = new AbortController();
  const first = call("generate", {}, abort.signal);
  await assert.rejects(call("generate"), /busy/);
  while (!release) await new Promise(resolve => setImmediate(resolve));
  abort.abort();
  release({});
  await assert.rejects(first, { name: "AbortError" });
  assert.equal((await call("status")).ready, true);
  const next = await fixture();
  const p = await next.call("generate");
  config.outputDir = path.join(root, "other");
  try { await assert.rejects(next.call("keep", p), /changed/); }
  finally { config.outputDir = root; }
});

test("the HTTP route rejects other origins and LAN clients before reading a body", async () => {
  for (const lanClient of [true, false]) {
    const route = createDawRoutes({ config, json: (_, status) => assert.equal(status, 403),
      sameOriginLocalJson: () => lanClient, readBody: () => assert.fail() });
    assert.equal(await route({ method: "POST", lanClient }, {}, { pathname: "/api/daw/accompaniment" }), true);
  }
});
