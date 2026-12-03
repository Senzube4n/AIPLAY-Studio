import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { mountMusicProduction } from "../web/music-production.js";

const html = await readFile(new URL("../web/index.html", import.meta.url), "utf8");
const reply = (data, status = 200) => ({ status, ok: status < 400, json: async () => data });

function fixture(request) {
  const nodes = new Map();
  const node = () => ({
    addEventListener(event, callback) { this[event] = callback; },
    replaceChildren(...children) { this.children = children; },
    setAttribute() {},
    focus() {},
  });
  const doc = {
    getElementById(id) {
      assert.match(html, new RegExp(`id="${id}"`));
      if (!nodes.has(id)) nodes.set(id, node());
      return nodes.get(id);
    },
    createElement: node,
  };
  const setups = [];
  const ui = mountMusicProduction({ doc, request, refresh() {}, offerSetup: (...args) => setups.push(args) });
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
