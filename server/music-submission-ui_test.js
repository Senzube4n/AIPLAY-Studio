/** Real Music handlers with simulated local and paid requests, no GPU or network. */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

const read = file => readFileSync(new URL("../web/" + file, import.meta.url), "utf8");
const app = read("app.js"), html = read("index.html");
function section(start, end) {
  const i = app.indexOf(start), j = app.indexOf(end, i);
  assert.ok(i >= 0 && j > i);
  return app.slice(i, j);
}
const controller = [
  section("function currentSpec(", "/* The YuE2 rows"),
  section("const AREF_BANDS =", "// Send the current prompt to the overnight"),
  section("function applyApiConstraints()", "async function apiPost("),
  "({ generate, currentSpec, applyApiConstraints, paintMusicSubmission })",
].join("\n");
const reply = (data, status = 200) => ({ status, ok: status < 300, json: async () => data });
const receipt = id => reply({ job: { id } });
const quote = () => reply({ reason: "confirm-spend", error: "Bill my key?" }, 409);

function session(takes = "1") {
  const nodes = {}, calls = [], responses = [], errors = [], dialogs = [], confirmations = [], setups = [];
  const $ = id => nodes[id] ??= { value: "", textContent: "", classList: { toggle() {} } };
  for (const [k,v] of Object.entries({ title: "Test", lyrics: "Words", seed: "17", arefStrength: "75" })) $(k).value = v;
  $("arefField").querySelectorAll = () => [$("arefFile"), $("arefClear")];
  const state = { musicEngine: "minimax-music3", musicEngines: { "minimax-music3": { audioReference: true } },
    apiMode: { enabled: false }, seedLocked: true, engineReady: true };
  const actions = runInNewContext(controller, {
    $, state, document: { querySelectorAll: () => [] }, localStorage: { getItem: () => takes },
    captionValue: () => "folk", yueEngine: () => false, yueSpec: () => ({}), reusesConditioning: () => false,
    alert: message => errors.push(message), appAlert: message => dialogs.push(message),
    aiplayStartFailed: (_, e) => errors.push(e.error), offerSetup: value => setups.push(value),
    confirmPaidRun: async (_, options) => { confirmations.push(options.takes); return state.consent; },
    setTimeout: fn => fn(),
    fetch: async (url, opts) => {
      calls.push(url === "/api/generate" ? JSON.parse(opts.body) : opts.body.name);
      return responses.shift();
    },
  });
  const select = name => {
    $("arefFile").files = [{ name }]; $("arefFile").value = name;
    return $("arefFile").onchange();
  };
  return { ...actions, $, state, calls, responses, errors, dialogs, confirmations, setups, select,
    summary: () => $("musicSubmission").textContent };
}

test("replacing A with a refused B removes A from the summary, controls and actual song", async () => {
  const h = session();
  h.responses.push(reply({ latent: "A.latent" }), reply({ error: "Cannot decode B" }, 400), receipt("song"));
  await h.select("A.wav");
  assert.match(h.summary(), /A\.wav/);
  assert.equal(h.currentSpec(false).audioRef, "A.latent");
  await h.select("B.wav");
  assert.equal(h.$("arefState").textContent, "off");
  assert.equal(h.$("arefFile").value, "");
  assert.ok(h.$("arefTune").hidden && h.$("arefClear").hidden);
  assert.equal(h.summary(), "");
  assert.deepEqual(h.errors, ["Cannot decode B"]);
  await h.generate(false);
  assert.equal("audioRef" in h.calls[2], false);
  assert.equal("audioRefDenoise" in h.calls[2], false);
});

test("a pending reference blocks Create, and removing or superseding it invalidates late replies", async () => {
  const h = session();
  let release;
  h.responses.push(new Promise(r => { release = r; }));
  const upload = h.select("A.wav");
  assert.equal(h.$("arefClear").hidden, false);
  await h.generate(false);
  assert.deepEqual(h.calls, ["A.wav"]);
  assert.match(h.errors.pop(), /encoding/);
  h.$("arefClear").onclick();
  release(reply({ latent: "A.latent", weak: true }));
  await upload;
  assert.equal(h.state.audioRef, null);
  h.responses.push(new Promise(r => { release = r; }), reply({ latent: "new.latent" }));
  const older = h.select("same.wav");
  await h.select("same.wav");
  release(reply({ error: "late refusal" }, 500));
  await older;
  assert.equal(h.currentSpec(false).audioRef, "new.latent");
  assert.deepEqual(h.errors, []);
});

test("hosted and incompatible engines keep the reference out of the request and its summary", async () => {
  const h = session();
  h.responses.push(reply({ latent: "ref.latent" }));
  const upload = h.select("Ref.wav");
  h.state.apiMode.enabled = true;
  h.applyApiConstraints();
  await upload;
  assert.match(h.$("arefState").textContent, /hosted/);
  assert.ok(h.$("arefFile").disabled);
  assert.equal(h.summary(), "");
  assert.equal(h.currentSpec(false).audioRef, undefined);
  h.state.apiMode.enabled = false;
  h.applyApiConstraints();
  assert.match(h.$("arefState").textContent, /Ref\.wav/);
  assert.equal(h.currentSpec(false).audioRefDenoise, .75);
  h.state.musicEngine = "yue2-comfy";
  h.paintMusicSubmission();
  assert.equal(h.summary(), "");
  assert.equal(h.currentSpec(false).audioRef, undefined);
});

test("only displayed counts can be restored or submitted, with one preview or re-roll", async () => {
  const options = html.match(/class="howmany"[\s\S]*?<\/div>/)[0];
  assert.match(html, /id="musicSubmission" role="status"/);
  assert.match(html, /id="musicTakeDetails"/);
  const counts = [...options.matchAll(/data-n="(\d+)"/g)].map(m => m[1]);
  assert.deepEqual(counts, ["1", "2", "3", "4", "8"]);
  for (const n of counts) assert.equal(session(n).state.takes, +n);
  for (const n of [null, "-1", "0", "1.5", "5", "100", "Infinity", "8e0", "oops"]) assert.equal(session(n).state.takes, 1);
  const h = session("8");
  h.responses.push(receipt("a"), receipt("b"), receipt("c"));
  await h.generate(true);
  await h.generate(false, 23);
  h.state.takes = 999;
  await h.generate(false);
  assert.equal(h.calls.length, 3);
  assert.equal(h.calls[1].mixSeed, 23);
  assert.equal(h.calls[1].seed, 17);
});

test("a later refusal stops the batch and retains setup, seeds and exact accepted IDs", async () => {
  const h = session("4");
  h.responses.push(receipt("first"), reply({ error: "Wait a minute", setup: "kit" }, 429));
  await h.generate(false);
  assert.equal(h.calls.length, 2);
  assert.match(h.errors[0], /Take 2.*Wait a minute/);
  assert.deepEqual(h.setups, ["kit"]);
  assert.match(h.summary(), /1 accepted · 1 rejected · 2 unsent/);
  h.state.lastSnap = { current: { id: "other", state: "running" }, history: [{ id: "first", state: "done" }] };
  h.$("musicTakeDetails").onclick();
  assert.match(h.dialogs[0], /Take 1 · done · job first · seed 17/);
  assert.ok(h.dialogs[0].includes("Take 2 · rejected · seed " + h.calls[1].seed));
  assert.equal(h.state.lastSpec.seed, 17);
  assert.equal(h.$("btnCreate").disabled, false);
});

test("paid consent applies to the selected takes, with no second POST on a declined quote", async () => {
  const h = session("2");
  h.responses.push(quote(), quote(), receipt("a"), receipt("b"));
  await h.generate(false);
  assert.equal(h.calls.length, 1);
  h.state.consent = true;
  await h.generate(false);
  assert.deepEqual(h.confirmations, [2, 2]);
  assert.deepEqual(h.calls.map(r => !!r.confirmSpend), [false, false, true, true]);
  assert.equal(h.calls[1].seed, h.calls[2].seed);
  assert.match(h.calls[3].title, /take 2$/);
  assert.match(h.summary(), /2 accepted/);
});

test("ambiguous paid responses never advance, retry or match by title", async () => {
  for (const ambiguous of [() => Promise.reject(new Error("offline")), () => reply({}), () => receipt("a"),
    () => reply({ error: "timed out" }, 408), () => reply({ error: "unavailable" }, 503),
    () => ({ status: 200, ok: true, json: async () => { throw new Error("truncated"); } })]) {
    const h = session("4");
    h.state.consent = true;
    let release;
    h.responses.push(quote(), receipt("a"), new Promise(r => { release = r; }));
    const submission = h.generate(false);
    await h.generate(false);
    await new Promise(setImmediate);
    assert.equal(h.calls.length, 3);
    release(ambiguous());
    await submission;
    assert.equal(h.calls.length, 3);
    assert.match(h.summary(), /1 accepted · 1 unconfirmed · 2 unsent.*Check Jobs/);
    assert.equal(h.state.musicSubmission.rows[1].id, null);
    assert.equal(h.state.musicSubmission.rows[1].seed, h.calls[2].seed);
    assert.equal(h.$("btnPreview").disabled, false);
  }
});
