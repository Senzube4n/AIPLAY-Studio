import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { mountMusicMix } from "../web/music-mix.js";

const html = await readFile(new URL("../web/index.html", import.meta.url), "utf8");
const app = await readFile(new URL("../web/app.js", import.meta.url), "utf8");
const originalUrl = "/api/audio/one%20take.flac", outputUrl = "/api/music-assets/test/audio.wav";
const take = { file: "one take.flac", durationSeconds: 100 };
const done = { id: "run1", state: "done", originalUrl, outputUrl, outputPeakDb: -1.14,
  monitor: { originalGain: 0.6, processedGain: 0.8, loudnessMatched: true } };

function fixture(answer, wait = async () => {}) {
  const nodes = new Map(), requests = [];
  let refreshed = 0, opened;
  function get(id) {
    if (nodes.has(id)) return nodes.get(id);
    const tag = html.match(new RegExp('<[^>]+\\bid="' + id + '"[^>]*>'))?.[0];
    assert.ok(tag, id + " is present on the Music page");
    const initial = tag.match(/\bvalue="([^"]*)"/)?.[1];
    const attributes = new Map(), listeners = new Map();
    const element = { id, defaultValue: initial, value: initial, checked: false, disabled: tag.includes(" disabled"),
      open: false, paused: true, readyState: 0, currentTime: 0, duration: NaN, volume: 1, muted: false,
      set src(url) { attributes.set("src", url); }, get src() { return attributes.get("src"); },
      getAttribute: name => attributes.get(name) ?? null,
      setAttribute: (name, value) => attributes.set(name, value),
      removeAttribute: name => attributes.delete(name), hasAttribute: name => attributes.has(name),
      addEventListener: (event, cb) => listeners.set(event, cb),
      fire: (event) => listeners.get(event)?.(),
      play() { this.paused = false; return Promise.resolve(); }, pause() { this.paused = true; },
      load() { this.readyState = 0; this.currentTime = 0; this.duration = NaN; },
      metadata() { this.readyState = 1; this.duration = 100; this.fire("loadedmetadata"); },
      querySelector() { return { focus() {} }; },
    };
    nodes.set(id, element);
    return element;
  }
  const main = get("audio"), media = get("mixAudio");
  const ui = mountMusicMix({ doc: { getElementById: get }, mainAudio: main, pauseMain: () => main.pause(),
    refreshLibrary: () => { refreshed++; }, openSaved(file) { opened = file; return true; }, wait, request: async (url, opts) => {
      assert.equal(url, "/api/music-tools");
      const body = JSON.parse(opts.body);
      requests.push(body);
      const data = await answer(body);
      return { ok: !data.error, json: async () => data };
    } });
  ui.update(take);
  ui.open();
  get("takeMix").fire("toggle");
  return { ...ui, get, main, media, requests, refreshed: () => refreshed, opened: () => opened };
}

test("the library menu opens Mix inside the selected take beside Production", () => {
  assert.ok(html.indexOf('id="songPanel"') < html.indexOf('id="takeMix"'));
  assert.ok(html.indexOf('id="takeMix"') < html.indexOf('id="spProduction"'));
  assert.match(app, /openSong\(decodeURIComponent\(mix\.dataset\.mixTake\)\); musicMix\.open\(\)/);
  assert.match(app, /state\.songFile = file;\s*if \(typeof musicMix[^\n]*musicMix\.update\(t\)/);
  assert.match(app, /if \(!open\) musicMix\.update\(null\)/);
});

test("render uses the displayed settings, swaps at the playhead with matching, and saves once", async () => {
  const f = fixture(body => {
    if (body.action === "mixEq") return { run: { id: "run1", state: "running" } };
    if (body.action === "read") return { run: { ...done } };
    return { file: "my new version.wav" };
  });
  const { get, media, main } = f;
  main.volume = 0.75;
  main.src = originalUrl;
  main.currentTime = 21;
  await main.play();
  media.metadata();
  get("mixPlay").fire("click");
  assert.equal(main.paused, true);
  assert.equal(media.currentTime, 21, "picks up from the main player");
  get("mixCut").checked = true;
  get("mixCut").fire("change");
  get("mixHighMid").value = "3.5";
  get("mixHighMid").fire("input");
  get("mixGain").value = "-1.5";
  get("mixGain").fire("input");
  media.currentTime = 35;
  await get("mixPreview").fire("click");
  assert.deepEqual(f.requests[0], { action: "mixEq", file: take.file, outputGainDb: -1.5,
    eq: { hp_on: true, hp_hz: 80, b1_gain_db: 0, b2_gain_db: 0, b3_gain_db: 3.5, b4_gain_db: 0 } });
  assert.deepEqual(f.requests[1], { action: "read", run: "run1" });
  assert.equal(media.src, outputUrl);
  assert.equal(media.paused, false);
  media.metadata();
  assert.equal(media.currentTime, 35);
  assert.equal(media.volume, 0.75 * 0.8);
  assert.equal(get("mixPeak").textContent, "Output peak -1.1 dBTP");
  media.currentTime = 38;
  get("mixOriginal").fire("click");
  assert.equal(media.src, originalUrl);
  assert.equal(media.volume, 0.75 * 0.6);
  media.metadata();
  assert.equal(media.currentTime, 38);
  main.paused = false;
  main.fire("play");
  assert.equal(media.paused, true);
  get("mixSeek").value = "69.5";
  get("mixSeek").fire("input");
  get("mixProcessed").fire("click");
  media.metadata();
  assert.equal(media.currentTime, 69.5);
  assert.equal(media.paused, true);
  await get("mixKeep").fire("click");
  await get("mixKeep").fire("click");
  assert.deepEqual(f.requests.slice(2), [{ action: "keep", run: "run1" }]);
  assert.equal(f.refreshed(), 1);
  assert.equal(get("mixStatus").textContent, "Version saved");
  assert.equal(get("mixStatus").title, "my new version.wav");
  await get("mixOpenSaved").fire("click");
  assert.equal(f.opened(), "my new version.wav");
});

test("changing settings or take drops in-flight and completed previews", async () => {
  let finish;
  const f = fixture(body => {
    if (body.action === "mixEq") return { run: { id: "run1", state: "running" } };
    if (body.action === "cancelMix") return { ok: true };
    return new Promise(resolve => { finish = resolve; });
  });
  const rendering = f.get("mixPreview").fire("click");
  await new Promise(resolve => setImmediate(resolve));
  f.update({ file: "different.wav" });
  finish({ run: done });
  await rendering;
  assert.equal(f.media.src, "/api/audio/different.wav");
  assert.equal(f.get("mixProcessed").disabled, true);
  assert.equal(f.get("mixKeep").disabled, true);
  assert.equal(f.get("mixPeak").hidden, true);

  const g = fixture(() => ({ run: { ...done, outputPeakDb: null, monitor: { ...done.monitor, loudnessMatched: false } } }));
  await g.get("mixPreview").fire("click");
  assert.equal(g.get("mixStatus").textContent, "Loudness match unavailable");
  assert.equal(g.get("mixPeak").textContent, "Output peak unavailable");
  g.get("mixLow").value = "4";
  g.get("mixLow").fire("input");
  assert.equal(g.media.src, originalUrl);
  assert.equal(g.get("mixKeep").disabled, true);
  assert.equal(g.get("mixProcessed").disabled, true);
  g.get("mixReset").fire("click");
  assert.equal(g.get("mixLow").value, "0");
  g.get("mixPlay").fire("click");
  g.get("takeMix").open = false;
  g.get("takeMix").fire("toggle");
  assert.equal(g.media.paused, true);
  g.update(null);
  assert.equal(g.media.src, undefined);
});

test("an edit before the server assigns a run cancels only that render before starting another", async () => {
  let started, cancelled;
  const f = fixture(body => {
    if (body.action === "cancelMix") return new Promise(resolve => { cancelled = resolve; });
    if (body.file === take.file) return new Promise(resolve => { started = resolve; });
    return { run: { ...done, id: "second", originalUrl: "/api/audio/another.wav" } };
  });
  const firstRender = f.get("mixPreview").fire("click");
  await new Promise(resolve => setImmediate(resolve));
  f.update({ file: "another.wav" });
  const secondRender = f.get("mixPreview").fire("click");
  assert.equal(f.requests.length, 1);
  started({ run: { id: "first", state: "running" } });
  await firstRender;
  assert.deepEqual(f.requests[1], { action: "cancelMix", run: "first" });
  assert.equal(f.requests.length, 2, "the release is still pending");
  cancelled({ ok: true });
  await secondRender;
  assert.equal(f.requests[2].file, "another.wav");
  assert.equal(f.get("mixKeep").disabled, false);
});

test("a failed render can be retried and a failed save keeps the matching preview", async () => {
  let first = true;
  const f = fixture(body => {
    if (body.action === "keep") return { error: "Source changed" };
    if (!first) return { run: { ...done } };
    first = false;
    return { run: { id: "run1", state: "failed", error: "Missing audio" } };
  });
  await f.get("mixPreview").fire("click");
  assert.equal(f.get("mixStatus").textContent, "Missing audio");
  assert.equal(f.get("mixPreview").disabled, false);
  await f.get("mixPreview").fire("click");
  await f.get("mixKeep").fire("click");
  assert.equal(f.get("mixStatus").textContent, "Source changed");
  assert.equal(f.get("mixKeep").disabled, false);
});
