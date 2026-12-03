import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { mountMusicProduction } from "../web/music-production.js";

const html = await readFile(new URL("../web/index.html", import.meta.url), "utf8");
const reply = (data, status = 200) => ({ status, ok: status < 400, json: async () => data });

function fixture(request, defaultView, beforeStemOpen) {
  const nodes = new Map();
  const node = () => ({
    addEventListener(event, callback) { this[event] = callback; },
    replaceChildren(...children) { this.children = children; },
    setAttribute() {},
    focus() {},
  });
  const doc = {
    defaultView,
    baseURI: "http://localhost:8787/",
    getElementById(id) {
      assert.match(html, new RegExp(`id="${id}"`));
      if (!nodes.has(id)) nodes.set(id, node());
      return nodes.get(id);
    },
    createElement: node,
  };
  const setups = [];
  const ui = mountMusicProduction({ doc, request, beforeStemOpen, refresh() {}, offerSetup: (...args) => setups.push(args) });
  return { ...ui, setups, get: doc.getElementById };
}

test("stem separation follows the displayed take and download links reuse the saved files", async () => {
  const take = { file: "take one.flac" };
  const job = { kind: "stems", file: take.file };
  const ui = fixture(async (url, options) => {
    assert.equal(url, "/api/stems");
    assert.deepEqual(JSON.parse(options.body), { action: "run", file: take.file });
    return reply({ ok: true, art: { items: [job] } });
  });
  ui.update(take);
  assert.equal(ui.get("spScoreExports").hidden, true);
  await ui.get("spSeparate").click();
  assert.equal(ui.get("spStemStatus").textContent, "Stems queued");
  assert.equal(ui.get("spSeparate").disabled, true);

  ui.update({ file: "take two.flac" }, { current: job });
  assert.equal(ui.get("spStemStatus").hidden, true);
  assert.equal(ui.get("spSeparate").disabled, false);

  const path = "htdemucs_ft/take one/vocals.flac";
  ui.update({ ...take, stems: [path] });
  const [vocals] = ui.get("spStemDownloads").children;
  assert.equal(vocals.href, `/api/stem/${encodeURIComponent(path)}`);
  assert.equal(vocals.download, "vocals.flac");
  assert.equal(ui.get("spSeparate").hidden, true);
  ui.update({ ...take, stems: [path] });
  assert.equal(ui.get("spStemDownloads").children[0], vocals, "a poll preserves the focused link");
});

test("a failed split offers the existing setup and permits retry", async () => {
  const ui = fixture(async () => reply({ error: "Demucs missing", setup: "stems" }, 409));
  ui.update({ file: "demo.flac" });
  await ui.get("spSeparate").click();
  assert.deepEqual(ui.setups, [["stems", "Demucs missing"]]);
  assert.equal(ui.get("spStemStatus").textContent, "Stem request failed");
  assert.equal(ui.get("spSeparate").disabled, false);
});

test("the stem import opens the DAW for the requested take and gets out of the way when switching takes", async () => {
  const firstTake = { file: "first.flac", stems: ["htdemucs_ft/first/drums.flac"] };
  const secondTake = { file: "second.flac", stems: ["htdemucs_ft/second/vocals.flac"] };
  const tab = { opener: {}, document: { body: {} }, location: {} };
  let finish;
  const ui = fixture(async (url, options) => {
    assert.equal(url, "/api/daw/from-stems");
    assert.deepEqual(JSON.parse(options.body), { file: firstTake.file });
    return new Promise((resolve) => { finish = resolve; });
  }, {
    open(url, target) {
      assert.equal(url, "about:blank");
      assert.equal(target, "_blank");
      return tab;
    },
  });
  ui.update({ file: firstTake.file });
  assert.equal(ui.get("spStemExport").hidden, true);
  ui.update(firstTake);
  assert.equal(ui.get("spStemExport").hidden, false);
  const opening = ui.get("spStemProjectBtn").click();
  assert.equal(tab.opener, null);
  assert.equal(ui.get("spStemProjectBtn").disabled, true);
  assert.equal(ui.get("spStemProjectStatus").textContent, "Preparing DAW project…");
  ui.update(secondTake);
  finish(reply({ daw: "stems-first" }));
  await opening;
  assert.equal(tab.location.href, "http://localhost:8787/daw.html?project=stems-first");
  assert.equal(ui.get("spStemProjectLink").hidden, true);
  ui.update(firstTake);
  assert.equal(ui.get("spStemProjectBtn").disabled, false);
  ui.update(firstTake, { current: { kind: "stems", file: firstTake.file } });
  assert.equal(ui.get("spStemProjectLink").hidden, true);
  assert.equal(ui.get("spStemProjectBtn").disabled, true);
});

test("a stem import can retry after a DAW error and still offers a link with no popup", async () => {
  const take = { file: "demo.flac", stems: ["htdemucs_ft/demo/drums.flac"] };
  let attempts = 0;
  const ui = fixture(async () => ++attempts === 1
    ? reply({ error: "The drums stem is unavailable." }, 409)
    : reply({ daw: "stems-demo", reused: true }));
  ui.update(take);
  await ui.get("spStemProjectBtn").click();
  assert.equal(ui.get("spStemProjectStatus").title, "The drums stem is unavailable.");
  assert.equal(ui.get("spStemProjectBtn").disabled, false);
  await ui.get("spStemProjectBtn").click();
  assert.equal(ui.get("spStemProjectLink").href, "/daw.html?project=stems-demo");
  assert.equal(ui.get("spStemProjectLink").hidden, false);
  assert.equal(ui.get("spStemProjectBtn").disabled, false, "repeat opens always revalidate the saved stems");
});

test("the stem handoff waits for the selected mix revision and reports preserved DAW edits", async () => {
  const file = "demo.flac";
  const payloads = [];
  let save;
  const ui = fixture(async (url, options) => {
    assert.equal(url, "/api/daw/from-stems");
    payloads.push(JSON.parse(options.body));
    return reply({ daw: "stems-demo", mixConflicts: ["Drums fader"] });
  }, undefined, (selected) => {
    assert.equal(selected, file);
    return new Promise((resolve) => { save = resolve; });
  });
  ui.update({ file, stems: ["htdemucs_ft/demo/drums.flac"] });
  const opening = ui.get("spStemProjectBtn").click();
  assert.deepEqual(payloads, []);
  save({ sourceRevision: "a".repeat(64), revision: 3 });
  await opening;
  assert.deepEqual(payloads, [{ file, sourceRevision: "a".repeat(64), mixRevision: 3 }]);
  assert.equal(ui.get("spStemProjectStatus").textContent, "Some DAW edits kept");
  assert.equal(ui.get("spStemProjectStatus").title, "Drums fader");
  ui.invalidateStemOpen(file);
  assert.equal(ui.get("spStemProjectLink").hidden, true, "a changed mix clears the fallback prepared-project link");
});

test("MIDI and a completed DAW import are tied to the exact score version", async () => {
  const score = { file: "planned.flac", scoreSlug: "take", scoreVersion: "v1" };
  let finish;
  const ui = fixture(async (url, options) => {
    assert.equal(url, "/api/score");
    assert.deepEqual(JSON.parse(options.body), { action: "to_daw", slug: "take", version: "v1" });
    return new Promise((resolve) => { finish = resolve; });
  });
  ui.update(score);
  assert.equal(ui.get("spScoreMidi").href, "/api/score/midi/take/v1.mid");
  const exporting = ui.get("spScoreProjectBtn").click();
  assert.equal(ui.get("spScoreProjectBtn").disabled, true);
  ui.update({ ...score, scoreVersion: "v2" });
  finish(reply({ daw: "take-v1", refused: ["note outside the project"] }));
  await exporting;
  assert.equal(ui.get("spScoreProjectLink").hidden, true);
  assert.equal(ui.get("spScoreMidi").href, "/api/score/midi/take/v2.mid");
  ui.update(score);
  assert.equal(ui.get("spScoreProjectLink").href, "/daw.html?project=take-v1");
  assert.equal(ui.get("spScoreProjectLink").hidden, false);
  assert.equal(ui.get("spScoreProjectStatus").textContent, "Some notes skipped");
});
