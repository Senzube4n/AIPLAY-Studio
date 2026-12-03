import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import { mountMusicStemMixer } from "../web/music-stem-mixer.js";

const html = await readFile(new URL("../web/index.html", import.meta.url), "utf8");
const app = await readFile(new URL("../web/app.js", import.meta.url), "utf8");
const drums = "htdemucs_ft/one/drums.flac", bass = "htdemucs_ft/one/bass.flac";
const take = { file: "one.wav", stems: [drums, bass], durationSeconds: 30 };
const flat = () => ({ fader: 0, mute: false, solo: false, eq: {
  hp_on: false, hp_hz: 80, b1_gain_db: 0, b2_gain_db: 0, b3_gain_db: 0, b4_gain_db: 0,
} });
const record = () => ({ revision: 0, sourceRevision: "source-one",
  stems: [{ id: drums, name: "Drums" }, { id: bass, name: "Bass" }],
  settings: { [drums]: flat(), [bass]: flat() }, durationSeconds: 30 });
const reply = (data, status = 200) => ({ ok: status < 400, status, json: async () => data });
const tick = () => new Promise(resolve => setImmediate(resolve));
function deferred() { let resolve; const promise = new Promise(r => { resolve = r; }); return { resolve, promise }; }

class Element {
  children = [];
  attrs = {};
  listeners = {};
  textContent = "";
  addEventListener(event, callback) { this.listeners[event] = callback; }
  fire(event) { return this.listeners[event]?.(); }
  setAttribute(name, value) { this.attrs[name] = value; }
  append(...nodes) { this.children.push(...nodes); }
  replaceChildren(...nodes) { this.children = nodes; }
  find(label) {
    if (this.attrs["aria-label"] === label) return this;
    for (const child of this.children) {
      const match = child.find?.(label);
      if (match) return match;
    }
  }
}
function fixture(answer, decode = async () => 30) {
  const ids = new Map(), requests = [], loads = [], updates = [], edits = [];
  const el = id => {
    assert.ok(html.includes('id="' + id + '"'));
    if (!ids.has(id)) ids.set(id, new Element());
    return ids.get(id);
  };
  let running = false, position = 0, length = 0, pauseCount = 0;
  const audio = { setVolume() {}, peak: () => 1.1, duration: () => length, position: () => position, playing: () => running,
    load: async paths => { loads.push(paths); return length = await decode(); },
    play: async () => (running = true), pause() { running = false; },
    seek(seconds) { position = seconds; if (seconds >= length) running = false; },
    clear() { running = false; length = position = 0; }, update(settings) { updates.push(structuredClone(settings)); } };
  const ui = mountMusicStemMixer({ doc: { getElementById: el, createElement: () => new Element(), createTextNode: String },
    mainAudio: new Element(), pauseOthers() { pauseCount++; }, onMixEdited: file => edits.push(file), audioFactory: () => audio,
    request: async (url, opts) => {
      const body = opts?.body && JSON.parse(opts.body);
      requests.push(body || url);
      return answer(url, body);
    } });
  ui.update(take);
  const open = async () => { el("stemMixer").open = true; el("stemMixer").fire("toggle"); await tick(); };
  return { ...ui, open, el, audio, requests, loads, updates, edits, pauseCount: () => pauseCount,
    field: label => el("stemMixRows").find(label) };
}

test("the selected take owns the production mixer and a DAW handoff flushes its exact state", () => {
  assert.ok(html.indexOf('id="stemMixer"') > html.indexOf('id="spStemDownloads"'));
  assert.ok(html.indexOf('id="stemMixer"') < html.indexOf('id="spStemProjectBtn"'));
  assert.match(app, /beforeStemOpen\(file\) \{ stemMixer\.stop\(\); return stemMixer\.flush\(file\)/);
  assert.match(app, /onMixEdited: file => musicProduction\.invalidateStemOpen\(file\)/);
  assert.match(app, /stemMixer\.update\(t, state.lastStatus\?\.art\)/);
  assert.match(app, /if \(!open\) stemMixer\.update\(null\)/);
});

test("rows and audio load lazily, scoped EQ/faders audition live and flush before the DAW handoff", async () => {
  let server = record();
  const ui = fixture((url, body) => {
    if (body) server = { ...server, revision: server.revision + 1, settings: body.settings };
    return reply(structuredClone(server));
  });
  assert.deepEqual(ui.requests, []);
  assert.equal(await ui.flush(take.file), null);
  await ui.open();
  assert.deepEqual(ui.requests, ["/api/music/stem-mix?file=one.wav"]);
  assert.deepEqual(ui.loads, []);
  assert.deepEqual(ui.edits, []);
  const level = ui.field("Drums volume");
  level.value = "-5.5"; level.fire("input");
  const eq = ui.field("Drums Low-mid");
  eq.value = "2.5"; eq.fire("input");
  ui.field("Solo Bass").fire("click");
  level.fire("change");
  assert.deepEqual(ui.edits, [take.file, take.file, take.file], "each edited value invalidates the prepared DAW link once");
  assert.deepEqual(await ui.flush(take.file), { sourceRevision: "source-one", revision: 1 });
  assert.equal(server.settings[drums].fader, -5.5);
  assert.equal(server.settings[drums].eq.b2_gain_db, 2.5);
  assert.equal(server.settings[bass].solo, true);
  assert.equal(ui.el("stemMixStatus").textContent, "Mix saved");
  const seeking = ui.el("stemMixSeek"); seeking.value = "9"; seeking.fire("input");
  await ui.el("stemMixPlay").fire("click");
  assert.deepEqual(ui.loads, [[drums, bass]]);
  assert.equal(ui.audio.position(), 9);
  assert.equal(ui.audio.playing(), true);
  assert.equal(ui.el("stemMixClip").hidden, false, "boosted stems can clip together at the master");
  assert.equal(ui.pauseCount(), 1);
  assert.equal(ui.updates.at(-1).stems[drums].gainDb, -5.5);
  assert.equal(ui.updates.at(-1).stems[bass].solo, true);
  const muted = ui.field("Mute Drums");
  muted.fire("click");
  assert.equal(ui.updates.at(-1).stems[drums].mute, true);
  ui.stop();
  assert.equal(ui.audio.playing(), false);
  assert.equal(ui.el("stemMixClip").hidden, true);
  await ui.flush(take.file);
});

test("changes made during a save are serialized against the returned revision even when the take closes", async () => {
  const first = deferred(), second = deferred();
  let writes = 0;
  const ui = fixture((url, body) => body ? (++writes === 1 ? first.promise : second.promise) : reply(record()));
  await ui.open();
  ui.field("Mute Drums").fire("click");
  ui.field("Solo Bass").fire("click");
  ui.update(null);
  const handoff = ui.flush(take.file);
  assert.equal(writes, 1);
  first.resolve(reply({ revision: 1 }));
  await tick();
  assert.equal(writes, 2);
  assert.equal(ui.requests.at(-1).revision, 1);
  assert.equal(ui.requests.at(-1).settings[bass].solo, true);
  second.resolve(reply({ revision: 2 }));
  assert.deepEqual(await handoff, { sourceRevision: "source-one", revision: 2 });
  assert.equal(ui.el("stemMixRows").children.length, 0);
});

test("seeking to the end stops refreshing the transport and replay starts one clock", async (t) => {
  const timers = new Set();
  t.mock.method(globalThis, "setInterval", () => {
    const timer = Symbol();
    timers.add(timer);
    return timer;
  });
  t.mock.method(globalThis, "clearInterval", (timer) => timers.delete(timer));
  const ui = fixture(() => reply(record()));
  await ui.open();
  const play = ui.el("stemMixPlay"), seek = ui.el("stemMixSeek");
  await play.fire("click");
  assert.equal(timers.size, 1);
  seek.value = "30";
  seek.fire("input");
  assert.equal(ui.audio.playing(), false);
  assert.equal(timers.size, 0);
  await play.fire("click");
  assert.equal(timers.size, 1);
  ui.stop();
  assert.equal(timers.size, 0);
});

test("a conflicting save requires reloading the saved mix explicitly", async () => {
  let source = record();
  const ui = fixture((url, body) => body ? reply({ error: "The stem mix changed." }, 409) : reply(structuredClone(source)));
  await ui.open();
  ui.field("Mute Drums").fire("click");
  await tick();
  await assert.rejects(ui.flush(take.file), /mix changed/);
  assert.equal(ui.el("stemMixRetry").textContent, "Reload saved mix");
  source.revision = 2; source.settings[drums].fader = 5;
  ui.el("stemMixRetry").fire("click");
  await tick();
  assert.equal(ui.field("Drums volume").value, 5);
  assert.equal(ui.field("Mute Drums").attrs["aria-pressed"], "false");
  assert.deepEqual(await ui.flush(take.file), { sourceRevision: "source-one", revision: 2 });
});

test("late settings or audio completions cannot repaint or play after leaving the take", async () => {
  const response = deferred(), decoding = deferred();
  const ui = fixture(() => response.promise);
  await ui.open();
  ui.update({ file: "fresh.wav", stems: [] });
  response.resolve(reply(record()));
  await tick();
  assert.equal(ui.el("stemMixRows").children.length, 0);
  assert.equal(ui.el("stemMixer").hidden, true);
  const playing = fixture(() => reply(record()), () => decoding.promise);
  await playing.open();
  const attempt = playing.el("stemMixPlay").fire("click");
  playing.update(take, { current: { kind: "stems", file: take.file } });
  decoding.resolve(30);
  await attempt;
  assert.equal(playing.audio.playing(), false);
  assert.equal(playing.el("stemMixer").hidden, true);
});
