import assert from "node:assert/strict";
import test from "node:test";
import { createStemAudio } from "../web/music-stem-audio.js";

const vocal = "htdemucs_ft/Tune/vocals.flac";
const drums = "htdemucs_ft/Tune/drums.flac";
const url = id => `/api/stem/${encodeURIComponent(id)}`;

class AudioParam {
  constructor(value = 0) { this.value = value; this.automation = []; }
  cancelScheduledValues() {}
  setTargetAtTime(value, when) { this.value = value; this.automation.push({ value, when }); }
}

class AudioNode {
  constructor() { this.connections = []; }
  connect(node, channel = 0) { this.connections.push({ node, channel }); return node; }
  disconnect() { this.connections = []; }
}

class AudioContext {
  currentTime = 0;
  sampleRate = 48000;
  state = "suspended";
  destination = new AudioNode();
  sources = [];
  gains = [];
  filters = [];
  meters = [];
  decoded = [];
  resumed = 0;

  async resume() { this.resumed++; this.state = "running"; }
  async close() { this.state = "closed"; }
  createGain() {
    const node = Object.assign(new AudioNode(), { gain: new AudioParam(1) });
    this.gains.push(node);
    return node;
  }
  createBiquadFilter() {
    const node = Object.assign(new AudioNode(), { frequency: new AudioParam(), Q: new AudioParam(), gain: new AudioParam() });
    this.filters.push(node);
    return node;
  }
  createChannelSplitter() { this.split = new AudioNode(); return this.split; }
  createAnalyser() {
    const node = Object.assign(new AudioNode(), {
      sample: 0,
      getFloatTimeDomainData(array) { array.fill(this.sample); },
    });
    this.meters.push(node);
    return node;
  }
  createBufferSource() {
    const node = Object.assign(new AudioNode(), {
      start(when, offset) { this.started = { when, offset }; },
      stop() { this.stopped = true; },
    });
    this.sources.push(node);
    return node;
  }
  async decodeAudioData(bytes) {
    const header = new DataView(bytes);
    const length = header.getUint32(22);
    const numberOfChannels = ((header.getUint32(18) >>> 9) & 7) + 1;
    const decoded = { length, duration: length / this.sampleRate, numberOfChannels };
    this.decoded.push(decoded);
    return decoded;
  }
}

function makeFlac(seconds, { sampleRate = 48000, channels = 2 } = {}) {
  const bytes = new Uint8Array(44);
  const header = new DataView(bytes.buffer);
  const frames = seconds * sampleRate;
  header.setUint32(0, 0x664c6143);
  header.setUint32(4, 0x80000022);
  header.setUint32(18, sampleRate * 4096 + (channels - 1) * 512 + 15 * 16 + Math.floor(frames / 2 ** 32));
  header.setUint32(22, frames % 2 ** 32);
  return bytes;
}

function response(seconds) {
  const bytes = makeFlac(seconds);
  return new Response(bytes, { headers: { "content-length": bytes.byteLength } });
}

test("the mixer uses a shared clock, EQ and faders, with an independent stereo monitor", async () => {
  const context = new AudioContext();
  const requests = [];
  let ended = 0;
  const audio = createStemAudio({ makeContext: () => context, onEnded: () => ended++, request: async (target, options) => {
    requests.push(target);
    assert.equal(options.redirect, "error");
    assert.equal(options.headers["If-Match"], target === url(vocal) ? '"vocal-revision"' : '"drums-revision"');
    return response(target === url(vocal) ? 5 : 6);
  } });
  assert.equal(await audio.play(), false);
  audio.setVolume(0.35);
  audio.update({ stems: { [vocal]: {
    gainDb: 6, eq: { hp_on: true, hp_hz: 90, lp_on: true, lp_hz: 9000, b3_hz: 2300, b3_gain_db: -3, b3_q: 2 },
  } }, masterGainDb: -6 });
  const ready = audio.load([vocal, drums], { etags: { [vocal]: '"vocal-revision"', [drums]: '"drums-revision"' } });
  assert.equal(context.resumed, 1, "resume is called during the initiating gesture");
  assert.equal(await ready, 6);
  assert.deepEqual(requests, [url(vocal), url(drums)]);
  assert.deepEqual(context.split.connections.map(({ channel }) => channel), [0, 1]);

  const [hp, lp, low, lowMid, highMid, high] = context.filters;
  assert.equal(hp.type, "highpass");
  assert.equal(hp.frequency.value, 90);
  assert.ok(Math.abs(hp.Q.value + 3.0103) < 0.00001);
  assert.equal(lp.type, "lowpass");
  assert.equal(lp.frequency.value, 9000);
  assert.deepEqual([low, lowMid, highMid, high].map(node => node.frequency.value), [120, 500, 2300, 6000]);
  assert.deepEqual([low, lowMid, highMid, high].map(node => node.Q.value), [1, 1, 2, 1]);
  assert.equal(highMid.gain.value, -3);
  const [master, monitor, , vocalFader] = context.gains;
  const drumsFader = context.gains[11];
  assert.equal(master.gain.value, 10 ** (-6 / 20));
  assert.equal(monitor.gain.value, 0.35);
  assert.equal(vocalFader.gain.value, 10 ** (6 / 20));

  audio.seek(1);
  assert.equal(await audio.play(), true);
  assert.equal(audio.position(), 1);
  assert.equal(context.sources.length, 2);
  assert.deepEqual(context.sources.map(node => node.started), [{ when: 0.025, offset: 1 }, { when: 0.025, offset: 1 }]);
  context.currentTime = 1.025;
  assert.equal(audio.position(), 2);
  audio.update({ stems: { [vocal]: { mute: true, solo: true, eq: { b3_gain_db: -5 } } } });
  assert.equal(context.sources.length, 2, "live adjustments never restart stems");
  assert.equal(highMid.gain.value, -5);
  assert.equal(vocalFader.gain.value, 1, "DAW solo overrides mute on the same stem");
  assert.equal(drumsFader.gain.value, 0);
  audio.update({ stems: { [vocal]: { mute: true } } });
  assert.equal(vocalFader.gain.value, 0);
  assert.equal(drumsFader.gain.value, 1);
  context.meters[0].sample = 0.3;
  context.meters[1].sample = -1.5;
  audio.setVolume(0);
  assert.equal(monitor.gain.value, 0);
  assert.equal(audio.peak(), 1.5, "overloads stay visible with a muted monitor");

  const staleEnded = context.sources[1].onended;
  audio.seek(3);
  assert.ok(context.sources.slice(0, 2).every(node => node.stopped));
  assert.deepEqual(context.sources.slice(2).map(node => node.started), [
    { when: context.currentTime + 0.025, offset: 3 }, { when: context.currentTime + 0.025, offset: 3 },
  ]);
  staleEnded();
  assert.ok(audio.playing(), "a superseded source cannot end the replacement run");
  audio.pause();
  assert.equal(audio.position(), 3);
  assert.equal(audio.playing(), false);
  assert.equal(audio.peak(), 0);
  audio.seek(5.5);
  assert.equal(await audio.play(), true);
  assert.equal(context.sources.length, 5, "a shorter stem stays silent beyond its end");
  context.sources.at(-1).onended();
  assert.equal(audio.position(), 6);
  assert.equal(ended, 1);
  assert.equal(await audio.play(), true);
  assert.equal(context.sources.at(-1).started.offset, 0);
  audio.clear();
  assert.equal(audio.duration(), 0);
  assert.ok(context.sources.every(node => node.stopped && node.connections.length === 0));
  await audio.dispose();
  assert.equal(context.state, "closed");
});

test("a stale source response cannot start a mix assembled from different stem versions", async () => {
  const context = new AudioContext();
  const audio = createStemAudio({ makeContext: () => context,
    request: async (target) => target === url(vocal) ? response(5) : new Response(null, { status: 412 }) });
  await assert.rejects(audio.load([vocal, drums]), /saved stems changed/i);
  assert.equal(await audio.play(), false);
  assert.equal(context.sources.length, 0);
});

test("undersized headers, non-stem URLs and oversized decoded/encoded assets fail safely", async () => {
  const context = new AudioContext();
  let requests = 0;
  let reply = () => response(1);
  const audio = createStemAudio({ makeContext: () => context, request: async () => { requests++; return reply(); } });
  for (const id of ["https://example.test/x.flac", "model/../drums.flac", "model/a\\b/drums.flac", "/api/stem/path.flac"]) {
    await assert.rejects(audio.load([id]), /invalid/);
  }
  assert.equal(requests, 0);
  reply = () => new Response(new Uint8Array(12));
  await assert.rejects(audio.load([vocal]), /incomplete FLAC/);
  reply = () => new Response(makeFlac(1), { headers: { "content-length": 97 * 1024 ** 2 } });
  await assert.rejects(audio.load([vocal]), /too large/);
  reply = () => response(15_000);
  await assert.rejects(audio.load([vocal]), /too large/);
  assert.equal(context.decoded.length, 0);
  assert.equal(audio.duration(), 0);

  const bytes = makeFlac(1);
  reply = () => new Response(new ReadableStream({ start(controller) {
    controller.enqueue(bytes.subarray(0, 5));
    controller.enqueue(bytes.subarray(5, 37));
    controller.enqueue(bytes.subarray(37));
    controller.close();
  } }));
  assert.equal(await audio.load([drums]), 1);
  await audio.dispose();
});

test("failed or replaced selections never start, and replacements wait for obsolete native decode", async () => {
  const context = new AudioContext();
  const decode = context.decodeAudioData.bind(context);
  let first = true;
  let finishOld, oldStarted;
  const oldDecoding = new Promise(resolve => { oldStarted = resolve; });
  context.decodeAudioData = async bytes => {
    if (first) {
      first = false;
      oldStarted();
      await new Promise(resolve => { finishOld = resolve; });
    }
    return decode(bytes);
  };
  const requested = [];
  let requestSignal, missing = true;
  const audio = createStemAudio({ makeContext: () => context, request: async (target, { signal }) => {
    requested.push(target);
    if (target === url(vocal)) requestSignal = signal;
    if (target === url(drums) && missing) return new Response(null, { status: 404 });
    return response(target === url(vocal) ? 5 : 6);
  } });
  const stale = audio.load([vocal]);
  await oldDecoding;
  missing = false;
  const replacement = audio.load([drums]);
  assert.equal(requestSignal.aborted, true);
  assert.equal(context.decoded.length, 0);
  assert.deepEqual(requested, [url(vocal)]);
  finishOld();
  assert.equal(await stale, null);
  assert.equal(await replacement, 6);
  missing = true;
  await assert.rejects(audio.load([vocal, drums]), /Could not load a saved stem/);
  assert.equal(audio.duration(), 0);
  assert.equal(await audio.play(), false);
  assert.deepEqual(context.sources, []);
  await audio.dispose();
});
