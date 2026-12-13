// Real DAW capture handlers with deferred permissions, a synthetic worklet
// and a local fake transport. No microphone, MIDI device or Studio process.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { runInNewContext } from "node:vm";

const source = (await readFile(new URL("../../web/daw.js", import.meta.url), "utf8")).replaceAll("\r\n", "\n");
function section(from, to) {
  const start = source.indexOf(from), end = source.indexOf(to, start);
  assert.ok(start >= 0 && end > start, from);
  return source.slice(start, end);
}
const deferred = () => {
  let resolve;
  const promise = new Promise(done => { resolve = done; });
  return { promise, resolve };
};
const tick = () => new Promise(resolve => setImmediate(resolve));
const reply = (value, status = 200) => ({ status, ok: status < 400, json: async () => value });
const handlers = [
  section("function captureSession()", "const setupOffered ="),
  section("async function api(body)", "async function get(p)"),
  section("const REC = {", '$("recDev").addEventListener("focus"'),
  section("async function initMidi()", "async function loadProject("),
  section("async function loadProject(", "async function boot("),
  "({ REC, MIDI, onMidi, loadProject, stopTransport, toggleTransport, api })",
].join("\n");

function fixture() {
  const nodes = new Map(), calls = [], chunks = [], messages = [], events = {};
  const get = id => {
    if (!nodes.has(id)) nodes.set(id, {
      value: id === "cntIn" ? "1" : "", options: [], classList: { toggle() {} },
      setAttribute(key, value) { this[key] = value; }, getAttribute(key) { return this[key]; },
      addEventListener(key, fn) { this[key] = fn; },
    });
    return nodes.get(id);
  };
  const S = { slug: "first", projectEpoch: 5, trackId: "a", grid: 480,
    proj: { id: "original", tracks: [{ id: "a", name: "Keys", armed: true }, { id: "b", name: "Lead" }] },
    timeline: [{ bar: 1, num: 4, den: 4, bpm: 120, sec: 0, ticksPerBar: 3840 }],
    buffers: new Map([[0, {}]]), playing: false };
  const mic = { label: "fixture", stopped: false, stop() { this.stopped = true; } };
  const stream = { getTracks: () => [mic], getAudioTracks: () => [mic] };
  const ctx = { sampleRate: 48000, currentTime: 0, resume: async () => {},
    audioWorklet: { addModule: async () => {} }, createMediaStreamSource: () => ({ connect() {}, disconnect() {} }),
    decodeAudioData: async () => ({}), createGain: () => ({ gain: {}, connect() {} }),
    createBufferSource: () => ({ connect: node => node, start() {}, stop() {} }) };
  const env = {
    S, $: get, Blob, URL, performance, TPB: 960, audioCtx: () => ctx, binding: () => "F9",
    AudioWorkletNode: class { port = {}; disconnect() {} },
    navigator: { mediaDevices: { getUserMedia: async () => stream, enumerateDevices: async () => [] },
      requestMIDIAccess: async () => ({ inputs: new Map() }) },
    window: { addEventListener(key, fn) { events[key] = fn; } },
    status: msg => messages.push(msg), refreshDoc: async () => true, renderAndSwap() {}, drawHistory() {},
    play: async () => { S.playing = true; }, stop() { S.playing = false; }, setPlayhead() {}, posSecs: () => 0,
    appConfirm: async () => true, heldAuditions: null, auditionMidiNote() {}, stopHeldAuditions() {}, projTime: () => ctx.currentTime,
    midiAuditionKey: (e, st, note) => [e.target.id, st & 15, note].join("/"),
    fetch: async (url, opts) => {
      if (url === "/click") return env.clickResponse || { ok: true, arrayBuffer: async () => new ArrayBuffer(4) };
      if (url.startsWith("/api/daw/record/chunk")) {
        const seq = Number(new URL(url, "http://localhost").searchParams.get("seq"));
        chunks.push({ seq, bytes: opts.body });
        return env.send?.(seq) || reply({ ok: true, seq });
      }
      assert.equal(url, "/api/daw");
      const body = JSON.parse(opts.body);
      calls.push(body);
      const custom = env.post?.(body);
      if (custom) return custom;
      if (body.action === "record_start") return reply({ rec_id: "take-1", track: body.track, click_url: "/click", countin_seconds: 1 });
      if (body.action === "record_notes") return reply({ added: body.notes });
      if (body.action === "record_stop") return reply(body.cancel ? { canceled: true } : { take: { id: "saved", name: "Take" }, seconds: 1 });
      throw Error(body.action);
    },
  };
  const api = runInNewContext(handlers, env);
  return { ...api, env, ctx, S, mic, stream, calls, chunks, messages, events, get,
    record: get("recBtn").click, midi: get("midiRecBtn").click,
    samples: (frame = 60000, length = 8) => api.REC.active.node.port.onmessage({ data: { frame, data: new Float32Array(length) } }),
    note: (status = 0x90) => api.onMidi({ data: [status, 64, 87], target: { id: "input" } }),
  };
}

test("pending microphone access locks project changes and a canceled grant cannot start capture", async () => {
  const f = fixture(), grant = deferred();
  f.env.navigator.mediaDevices.getUserMedia = () => grant.promise;
  const start = f.record();
  await tick();
  assert.equal(f.S.recording, true);
  assert.equal(f.get("delProj").disabled, true);
  assert.equal(await f.loadProject("second"), false);
  assert.equal(f.get("projSel").value, "first");
  await f.record();
  grant.resolve(f.stream);
  await start;
  assert.equal(f.mic.stopped, true);
  assert.equal(f.S.recording, false);
  assert.deepEqual(f.calls, []);
});

test("a late start reply is canceled in its original project even after switching", async () => {
  const f = fixture(), startReply = deferred();
  f.env.post = body => body.action === "record_start" && startReply.promise;
  const start = f.record();
  await tick();
  f.stopTransport();
  assert.ok(f.mic.stopped);
  f.S.slug = "second";
  startReply.resolve(reply({ rec_id: "late", track: "a" }));
  await start;
  assert.deepEqual(f.calls.at(-1), { by: "user", action: "record_stop", slug: "first", rec_id: "late", cancel: true });
  assert.equal(f.S.playing, false);
});

test("stopping during click preparation or count-in closes the microphone without publishing an empty take", async () => {
  for (const beforeClick of [true, false]) {
    const f = fixture(), click = deferred();
    if (beforeClick) f.env.clickResponse = click.promise;
    const start = f.record();
    await tick();
    assert.equal(await f.loadProject("second"), false);
    if (!beforeClick) f.samples(0);
    await f.record();
    click.resolve({ ok: false });
    await start;
    assert.equal(f.mic.stopped, true);
    assert.equal(f.chunks.length, 0);
    assert.equal(f.calls.filter(c => c.cancel).length, 1);
    assert.equal(f.S.playing, false);
    assert.equal(f.S.recording, false);
  }
});

test("a stalled save owns its track, blocks switches and ignores duplicate stop", async () => {
  const f = fixture(), save = deferred();
  f.env.post = body => body.action === "record_stop" && save.promise;
  await f.record();
  f.S.trackId = "b";
  await assert.rejects(f.api({ action: "remove_track", slug: "first", track: "a" }), /Finish recording/);
  f.samples(59996, 8);
  const pending = f.record();
  await tick();
  assert.equal(f.chunks[0].bytes.byteLength, 4 * 4);
  assert.equal(await f.loadProject("first"), false);
  assert.equal(f.get("projSel").disabled, true);
  await f.record();
  assert.equal(f.calls.length, 2);
  assert.equal(f.calls[0].track, "a");
  assert.equal(f.calls[1].slug, "first");
  f.env.refreshDoc = async () => { throw Error("offline"); };
  save.resolve(reply({ take: { id: "saved" } }));
  await pending;
  assert.equal(f.S.recording, false);
  assert.match(f.messages.at(-1), /Take saved/);
});

test("the play toggle cancels an empty count-in without restarting playback", async () => {
  const f = fixture();
  await f.record();
  f.toggleTransport();
  await tick();
  assert.equal(f.S.playing, false);
  assert.equal(f.mic.stopped, true);
  assert.equal(f.calls.at(-1).cancel, true);
  assert.equal(f.S.recording, false);
});

test("only failed chunks are retried, with identical bytes and sequence, before saving", async () => {
  const f = fixture();
  f.env.send = seq => seq === 0 && Promise.reject(Error("lost response"));
  await f.record();
  f.samples(60000, 24000);
  await tick();
  f.samples(84000);
  await f.record();
  assert.equal(f.calls.length, 1);
  assert.equal(f.get("recBtn").textContent, "Retry save");
  f.env.send = () => reply({ error: "chunk 0 was already received." }, 400);
  await f.record();
  assert.deepEqual(f.chunks.map(c => c.seq), [0, 1, 0]);
  assert.equal(f.chunks[0].bytes, f.chunks[2].bytes);
  assert.equal(f.calls.at(-1).action, "record_stop");
  assert.equal(f.S.recording, false);
});

test("a refused stop retains the session until retry or explicit discard", async () => {
  const f = fixture();
  f.env.post = body => body.action === "record_stop" && !body.cancel && reply({ error: "Disk full" }, 400);
  await f.record();
  f.samples();
  await f.record();
  assert.equal(f.get("recDiscard").hidden, false);
  f.env.appConfirm = async () => false;
  await f.get("recDiscard").click();
  assert.ok(f.S.recording);
  f.env.appConfirm = async () => true;
  await f.get("recDiscard").click();
  assert.ok(f.calls.at(-1).cancel);
  assert.equal(f.calls.at(-1).rec_id, "take-1");
  assert.equal(f.S.recording, false);
});

test("retrying a refused microphone save reuses the server session and acknowledged chunks", async () => {
  const f = fixture();
  f.env.post = body => body.action === "record_stop" && reply({ error: "Disk full" }, 400);
  await f.record();
  f.samples();
  await f.record();
  assert.equal(f.get("recBtn").textContent, "Retry save");
  f.env.post = null;
  await f.record();
  assert.deepEqual(f.calls[1], f.calls[2]);
  assert.equal(f.chunks.length, 1);
  assert.equal(f.S.recording, false);
});

test("MIDI owns the original track from permission through retry, including held notes", async () => {
  const f = fixture(), permission = deferred();
  f.env.navigator.requestMIDIAccess = () => permission.promise;
  const start = f.midi();
  assert.equal(await f.loadProject("second"), false);
  f.S.trackId = "b";
  permission.resolve({ inputs: new Map() });
  await start;
  f.S.playing = true;
  f.get("midiQuant").checked = true;
  f.note(); f.note(0x91); f.ctx.currentTime = 0.5; f.note(0x80);
  f.env.post = () => reply({ error: "Track busy" }, 400);
  await f.midi();
  assert.equal(f.MIDI.notes.length, 2);
  assert.equal(f.get("midiDiscard").hidden, false);
  assert.equal(f.calls[0].track, "a");
  assert.equal(f.calls[0].notes[1].dur_ticks, 960);
  f.S.grid = 120;
  f.env.post = null;
  await f.midi();
  assert.deepEqual(f.calls[1], f.calls[0]);
  assert.equal(f.S.recording, false);
  assert.equal(f.MIDI.notes.length, 0);
});

test("ambiguous saves offer a read-only check, never a duplicate write", async () => {
  for (const kind of ["mic", "midi"]) {
    const f = fixture();
    if (kind === "mic") { await f.record(); f.samples(); }
    else { await f.midi(); f.S.playing = true; f.note(); }
    f.env.post = () => Promise.reject(Error("offline"));
    const press = kind === "mic" ? f.record : f.midi;
    await press();
    const count = f.calls.length;
    assert.equal(f.get(kind === "mic" ? "recBtn" : "midiRecBtn").textContent, "Check save");
    await press();
    assert.equal(f.calls.length, count);
    let warned = false;
    f.events.beforeunload({ preventDefault() { warned = true; } });
    assert.ok(warned);
  }
});

test("a late MIDI permission grant cannot rearm a canceled session", async () => {
  const f = fixture(), grant = deferred();
  f.env.navigator.requestMIDIAccess = () => grant.promise;
  const start = f.midi();
  await f.midi();
  f.S.projectEpoch++;
  grant.resolve({ inputs: new Map() });
  await start;
  assert.equal(f.MIDI.on, false);
  assert.equal(f.S.recording, false);
  assert.deepEqual(f.calls, []);
});

test("microphone denial and failed worklet setup restore the project controls", async () => {
  const f = fixture();
  f.env.navigator.mediaDevices.getUserMedia = async () => { throw Error("Permission denied"); };
  await f.record();
  assert.match(f.messages.at(-1), /Permission denied/);
  assert.equal(f.S.recording, false);
  f.env.navigator.mediaDevices.getUserMedia = async () => f.stream;
  f.env.AudioWorkletNode = class { constructor() { throw Error("Worklet unavailable"); } };
  await f.record();
  assert.equal(f.mic.stopped, true);
  assert.ok(f.calls.at(-1).cancel);
  assert.equal(f.get("projSel").disabled, false);
});

test("a replacement project with the same slug cannot receive the original MIDI notes", async () => {
  const f = fixture();
  await f.midi();
  f.S.playing = true;
  f.note();
  f.S.proj.id = "replacement";
  await f.midi();
  assert.equal(f.MIDI.notes.length, 1);
  assert.equal(f.calls.length, 0);
  await f.get("midiDiscard").click();
  assert.equal(f.S.recording, false);
});
