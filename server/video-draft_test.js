/**
 * QUICK DRAFT (2026-12-15): pi-H3's 2-step adapter as a rough preview on H3.
 * A draft is asked for by name, is refused by name where it cannot run, never
 * turns into another kind of render, and always says it is not a final.
 * NVIDIA only (Bucky's rule), and absent where the adapter is not on disk.
 *
 *   node --test server/video-draft_test.js
 */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const read = (rel) => fs.readFileSync(new URL(rel, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const { config } = await import("./config.js");
const { H3_DRAFT } = await import("./h3tier.js");
const { videoGraphH3, h3DraftFor, h3DraftRefusal } = await import("./workflow.js");
const { videoPlan, qualityChips, draftSay } = await import("./video-plain.js");

const ADAPTER = "pi-H3/" + H3_DRAFT.files[0];
/* An H3 engine as an NVIDIA disk with the adapter resolves it, whatever this machine has. */
const engWith = (over = {}) => ({ ...config.video, ...config.video.engines.h3, draftRecipe: H3_DRAFT, draftAdapter: ADAPTER,
  plainBuilds: { three: true, four: true, eight: true }, refBuilds: { four: true, eight: true },
  turboBuilds: { three: true, four: true, eight: true }, stepDefaults: { fast: 3, standard: 8, best: 20 }, ...over });
/* The graph reads config itself: lend it the adapter for one call. */
const withAdapter = (fn, adapter = ADAPTER) => {
  const h3 = config.video.engines.h3, was = [h3.draftRecipe, h3.draftAdapter];
  h3.draftRecipe = H3_DRAFT; h3.draftAdapter = adapter;
  try { return fn(); } finally { [h3.draftRecipe, h3.draftAdapter] = was; }
};

test("the recipe is the measured one", () => {
  assert.equal(H3_DRAFT.steps, 2);
  assert.deepEqual(H3_DRAFT.nodes, { adapter: "Load LakonLab Adapter", scheduler: "pi-Flow Scheduler", decode: "DWD Decode" });
  assert.deepEqual([H3_DRAFT.shiftVideo, H3_DRAFT.shiftAudio, H3_DRAFT.sampler], [12, 3, "euler"]);
  assert.deepEqual([H3_DRAFT.sparse.method, H3_DRAFT.sparse.keepPercent, H3_DRAFT.sparse.denseBlocks], ["spark-attn", 20, "0, 1"]);
  assert.match(H3_DRAFT.note, /Not a final render/);
});

test("the draft graph: adapter, pi-Flow schedule, pixels without the video decoder", () => {
  const g = withAdapter(() => videoGraphH3({ prompt: "a lamp", seed: 7, seconds: 5, width: 864, height: 480,
    draft: { adapter: "pi-H3\\" + H3_DRAFT.files[0], sparse: true }, firstFrame: "aiplay_frame_0123456789ab.png" }));
  assert.equal(g[18].class_type, "Load LakonLab Adapter");
  assert.equal(g[18].inputs.adapter_name, "pi-H3\\" + H3_DRAFT.files[0], "the engine's own spelling of the file is sent");
  assert.equal(g[18].inputs.adapter_strength, 1, "the node refuses a graph without it (the engine said so, 2026-12-15)");
  assert.deepEqual(g[6].inputs, { model: ["18", 0], shift_video: 12, shift_audio: 3 });
  assert.equal(g[81].inputs.selection, "spark-attn");
  assert.equal(g[81].inputs["selection.keep_percent"], 20);
  assert.deepEqual(g[8], { class_type: "pi-Flow Scheduler",
    inputs: { model: ["81", 0], steps: 2, min_raw_t: 0, max_raw_t: 1, final_step_size_scale: 0.5 } });
  assert.equal(g[9].inputs.sampler_name, "euler");
  assert.deepEqual(g[12], { class_type: "DWD Decode", inputs: { samples: ["11", 0] } });
  assert.equal(g[13].class_type, "VAEDecodeAudio", "the sound still goes through its VAE");
  assert.deepEqual(g[5].inputs.first_frame, ["16", 0]);
  assert.ok(!Object.values(g).some((n) => ["VAEDecode", "LoraLoaderModelOnly", "BasicScheduler", "ModelAttentionBackend"].includes(n.class_type)),
    "no video decode, turbo LoRA, step schedule or attention backend rides a draft");
});

test("an engine without spark-attn runs the draft dense", () => {
  const g = withAdapter(() => videoGraphH3({ prompt: "a lamp", seed: 7, draft: { adapter: ADAPTER, sparse: false } }));
  assert.equal(g[81], undefined);
  assert.deepEqual(g[7].inputs.model, ["6", 0]);
  assert.deepEqual(g[8].inputs.model, ["6", 0]);
});

test("a render that did not ask for a draft is untouched", () => {
  const plain = () => videoGraphH3({ prompt: "a lamp", seed: 7, seconds: 5, steps: 8 });
  const before = JSON.stringify(plain());
  const lent = JSON.stringify(withAdapter(plain));
  assert.equal(lent, before, "having the adapter on disk changes no other graph");
  assert.ok(!before.includes("LakonLab") && !before.includes("DWD Decode"));
});

test("a draft that cannot run throws; it never becomes another render", () => {
  const refuse = (opts, re) => assert.throws(() => withAdapter(() => videoGraphH3({ prompt: "a", seed: 1, draft: true, ...opts })), re);
  refuse({ refImages: ["a.png"] }, /cannot keep a character/);
  refuse({ audioTrack: { name: "song.flac", start: 0 } }, /cannot render on a song/);
  refuse({ loras: [{ name: "mine.safetensors", strength: 1 }] }, /without your own LoRAs/);
  refuse({ continueFrom: { file: "c.mp4", frames: 124, overlapFrames: 22, extensionFrames: 119, fps: 24 } }, /cannot continue a clip/);
  assert.throws(() => withAdapter(() => videoGraphH3({ prompt: "a", seed: 1, draft: true }), null), /adapter/);
  assert.throws(() => withAdapter(() => videoGraphH3({ prompt: "a", seed: 1, draft: true, engine: "fasth3" })), /MiniMax H3/);
});

test("the refusals, by name, and the one case that runs", () => {
  const eng = engWith();
  assert.equal(h3DraftRefusal(eng, {}), null);
  assert.equal(h3DraftFor(eng, { draft: true }), H3_DRAFT);
  assert.equal(h3DraftFor(eng, {}), null, "only a render that asks gets one");
  assert.match(h3DraftRefusal(eng, { engine: "ltx" }), /MiniMax H3 on an NVIDIA card/);
  assert.match(h3DraftRefusal(engWith({ draftAdapter: null }), {}), /pi-H3 2-step adapter/);
  assert.match(h3DraftRefusal(engWith({ draftRecipe: null }), {}), /NVIDIA/);
  for (const k of ["refs", "continuation", "control", "sound", "loras", "tweaks"])
    assert.ok(h3DraftRefusal(eng, { [k]: true }), `${k} is refused`);
});

test("the plan: 2 steps whatever was asked, said as a draft, no speed-up file needed", () => {
  const p = videoPlan({ prompt: "a lamp", draft: true, steps: 20 }, { engineKey: "h3", eng: engWith({ turboBuilds: { three: false, four: false, eight: false },
    plainBuilds: { three: false, four: false, eight: false } }) });
  assert.equal(p.refusal, null);
  assert.equal(p.steps, 2);
  assert.equal(p.draft, true);
  assert.equal(p.sampler, "euler");
  assert.ok(p.warnings.some((w) => w.id === "draft" && /Not a final render/.test(w.text)), "every draft says it is not a final");
  assert.match(p.notes.find((n) => n.id === "runs").text, /pi-H3 2-step draft adapter/);
  assert.equal(videoPlan({ prompt: "a lamp", steps: 8 }, { engineKey: "h3", eng: engWith() }).draft, false);
});

test("the plan refuses a draft with references, a song, or without the adapter", () => {
  const plan = (b, eng = engWith()) => videoPlan({ prompt: "a lamp", draft: true, ...b }, { engineKey: "h3", eng });
  assert.equal(plan({ prompt: "<Picture 1> walks", refImages: ["a.png"] }).refusal.reason, "draft");
  assert.match(plan({ audioTrack: { name: "s.flac" } }).refusal.error, /song/);
  assert.match(plan({ loras: [{ name: "x.safetensors" }] }).refusal.error, /LoRAs/);
  assert.match(plan({}, engWith({ draftAdapter: null })).refusal.error, /adapter/);
  assert.equal(videoPlan({ prompt: "a lamp", draft: true }, { engineKey: "ltx", eng: config.video.engines.ltx }).refusal.reason, "draft");
});

test("the chip and the status line exist only where a draft can run", () => {
  const eng = engWith();
  assert.deepEqual(draftSay(eng), { label: "Draft", steps: 2, note: H3_DRAFT.note, measured: H3_DRAFT.measured });
  assert.deepEqual(Object.keys(qualityChips(eng).plain), ["fast", "standard", "best"], "the step chips stay three: a draft is a mode");
  assert.equal(draftSay(engWith({ draftAdapter: null })), null);
  assert.equal(draftSay(engWith({ plainBuilds: null, refBuilds: null })), null, "off NVIDIA there is none");
  assert.equal(config.video.engines.fasth3.draftRecipe, null);
  assert.equal(config.video.engines.fasth3.draftAdapter, null);
});

test("the wiring: NVIDIA only, asked by name at every door, labelled in the library", () => {
  const cfg = read("./config.js"), index = read("./index.js"), art = read("./art.js"), mcp = read("./mcp.js");
  assert.match(cfg, /function draftAdapterOnDisk\(\) \{\s*if \(OFF_NVIDIA\) return null;/);
  assert.match(cfg, /h3\.draftAdapter = draftAdapterOnDisk\(\);/, "found again when a file lands");
  assert.match(index, /draft: plan\.draft === true \? true : undefined,/);
  assert.match(index, /b\.draft === true && assignedTo\("video"\)/, "a custom workflow is refused, not rendered under the draft's name");
  assert.match(index, /b\.draft === true && \(\(Array\.isArray\(b\.refImages\) && b\.refImages\.some\(Boolean\)\)/,
    "references are refused on what was asked, before staging can drop one");
  assert.match(index, /draft: k === "h3" \? draftSay\(e\) : null,/);
  assert.match(art, /draft: await this\.videoDraft\(job\),/);
  assert.match(art, /graph \|\| job\.draft === true \? null : clipSpeedupNeeded\(job\)/);
  assert.match(art, /draft: !!job\.draftRan,/);
  assert.match(mcp, /draft: \{ type: "boolean", description: "QUICK DRAFT/);
  assert.match(mcp, /draft: a\.draft === true \? true : undefined,/);
  assert.match(mcp, /const steps = a\.draft === true \? undefined/, "a draft sends no step count");
  const app = read("../web/app.js"), html = read("../web/index.html"), fit = read("../web/vidfit.js");
  assert.match(html, /id="vidQDraft" hidden aria-pressed="false"/, "hidden until the server offers it");
  assert.ok(!/id="vidQDraft"[^>]*data-vq/.test(html), "not one of the step chips");
  /* Read off the chip in place: the Render handler is lifted and run alone by
   * h3-video-control tests, where a new helper name would not exist. */
  assert.match(app, /draft: \(\(\) => \{ const q = \$\("vidQDraft"\); return q && !q\.hidden/);
  assert.match(app, /m\.draft \? "draft" : null,/);
  assert.match(fit, /draft: \(\(\) => \{ const b = \$\("vidQDraft"\); return b && !b\.hidden && b\.getAttribute\?\.\("aria-pressed"\) === "true"/);
});

/* ── the download (2026-12-16): the adapter's Models row, Studio's bundled nodes ── */
const os = await import("node:os");
const path = await import("node:path");
const { createHash } = await import("node:crypto");
const { CATALOG } = await import("./models.js");
const { deployStudioNodes, TREE_NODES, MARKER, STUDIO_NODES_DIR } = await import("./comfy_nodes.js");
const { draftOffer } = await import("./video-plain.js");

test("the Models row downloads the recipe's file, pinned, NVIDIA only", () => {
  const row = CATALOG.find((r) => r.id === H3_DRAFT.row);
  assert.ok(row, "the recipe names a row that exists");
  assert.equal(row.addonFor, "video", "so the downloader's ready looks for H3's add-ons again");
  assert.equal(row.required, false);
  const src = read("./models.js");
  const at = src.indexOf('id: "videoH3Draft"'), block = src.slice(at, src.indexOf("\n  {\n", at));
  assert.match(block, /Lakonik\/pi-H3\/resolve\/[0-9a-f]{40}\/pi_h3_1_5_2step_dwd_adapter_int8_convrot\.safetensors/, "a pinned revision");
  assert.ok(block.includes(`dest: M("loras/${H3_DRAFT.files[0]}")`), "lands where draftAdapterOnDisk looks");
  assert.match(block, /bytes: 2_192_176_240,\n\s+sha256: "486ec7a69badeafadc12876c6a45321f83dcbfb55775dd4f222e04657a3a9a5c",\n\s+nvidiaOnly: true/);
  assert.match(row.label, /Quick draft/);
  assert.match(row.why, /Never a final render/);
});

test("where only the adapter is missing the status offers its row; elsewhere nothing", () => {
  const missing = engWith({ draftAdapter: null });
  assert.deepEqual(Object.keys(draftOffer(missing)), ["needsModel", "label", "note"]);
  assert.equal(draftOffer(missing).needsModel, "videoH3Draft");
  assert.equal(draftOffer(engWith()), null, "on disk: nothing to offer");
  assert.equal(draftOffer(engWith({ draftAdapter: null, draftRecipe: null })), null, "off NVIDIA the recipe is absent");
  const plan = videoPlan({ prompt: "a paper bird", draft: true }, { engineKey: "h3", eng: missing });
  assert.equal(plan.refusal.reason, "draft");
  assert.equal(plan.refusal.needsModel, "videoH3Draft", "the refusal a download ends names the download");
  assert.match(plan.refusal.error, /isn't installed yet/);
  const index = read("./index.js"), app = read("../web/app.js");
  assert.match(index, /draftOffer: k === "h3" \? draftOffer\(e\) : null,/);
  assert.match(app, /const offer = !d && cur === "h3" \? eng\.draftOffer : null;/);
  assert.match(app, /if \(b\.dataset\.get\) \{ offerModel\(\{ needsModel: b\.dataset\.get, error: "Quick draft isn't installed yet\." \}\); return; \}/);
});

test("the bundled ComfyUI-piFlow: pinned source, its licence, the three nodes", () => {
  assert.deepEqual([...TREE_NODES], [H3_DRAFT.pack]);
  const dir = path.join(STUDIO_NODES_DIR, H3_DRAFT.pack);
  const src = JSON.parse(fs.readFileSync(path.join(dir, "SOURCES.json"), "utf8"));
  assert.equal(src.repository, "https://github.com/Lakonik/ComfyUI-piFlow");
  assert.match(src.commit, /^[0-9a-f]{40}$/);
  assert.match(fs.readFileSync(path.join(dir, "LICENSE"), "utf8"), /Apache License\s+Version 2\.0/);
  const init = fs.readFileSync(path.join(dir, "__init__.py"), "utf8");
  for (const n of Object.values(H3_DRAFT.nodes)) assert.ok(init.includes(`"${n}"`) || init.includes(n), n);
  assert.ok(fs.existsSync(path.join(dir, "modules", "architectures", "minimax_h3_dwd.py")), "subfolders ride along");
});

test("the pack is copied whole only while wanted, taken out again, and never over somebody else's", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "aiplay-piflow-"));
  try {
    const cn = path.join(tmp, "custom_nodes"), to = path.join(cn, "ComfyUI-piFlow");
    let d = deployStudioNodes(cn, undefined, { want: {} });
    assert.equal(fs.existsSync(to), false, "not wanted: not copied");
    d = deployStudioNodes(cn, undefined, { want: { "ComfyUI-piFlow": true } });
    assert.ok(d.copied.includes("ComfyUI-piFlow/modules/architectures/minimax_h3_dwd.py"));
    const marker = JSON.parse(fs.readFileSync(path.join(to, MARKER), "utf8"));
    assert.equal(marker.tree, true);
    const one = "modules/architectures/minimax_h3_dwd.py";
    assert.equal(marker.files[one], createHash("sha256").update(fs.readFileSync(path.join(to, ...one.split("/")))).digest("hex"));
    d = deployStudioNodes(cn, undefined, { want: { "ComfyUI-piFlow": true } });
    assert.equal(d.copied.filter((n) => n.startsWith("ComfyUI-piFlow/")).length, 0, "unchanged: nothing rewritten");
    /* A file somebody changed stays when Studio's copy comes out. */
    fs.writeFileSync(path.join(to, "piflow_scheduler.py"), "# mine\n");
    d = deployStudioNodes(cn, undefined, { want: { "ComfyUI-piFlow": true } });
    assert.ok(d.foreign.includes("ComfyUI-piFlow"), "a changed copy is left as it is");
    d = deployStudioNodes(cn, undefined, { want: {} });
    assert.equal(fs.readFileSync(path.join(to, "piflow_scheduler.py"), "utf8"), "# mine\n");
    assert.equal(fs.existsSync(path.join(to, "modules")), false, "the rest is gone, folders and all");
    fs.rmSync(to, { recursive: true });
    deployStudioNodes(cn, undefined, { want: { "ComfyUI-piFlow": true } });
    d = deployStudioNodes(cn, undefined, { want: {} });
    assert.equal(fs.existsSync(to), false, "an untouched copy leaves nothing behind");
    /* A git clone or ComfyUI Manager's copy: no marker, never touched either way. */
    fs.mkdirSync(to, { recursive: true });
    fs.writeFileSync(path.join(to, "__init__.py"), "# theirs\n");
    for (const want of [true, false]) {
      d = deployStudioNodes(cn, undefined, { want: { "ComfyUI-piFlow": want } });
      assert.deepEqual(fs.readdirSync(to), ["__init__.py"]);
      assert.equal(fs.readFileSync(path.join(to, "__init__.py"), "utf8"), "# theirs\n");
    }
    const comfy = read("./comfy.js"), art = read("./art.js");
    assert.match(comfy, /"ComfyUI-piFlow": !!config\.video\?\.engines\?\.h3\?\.draftAdapter \}/, "wanted while the adapter is on disk");
    assert.match(art, /this\.#draftRestartEpoch !== deployEpoch\(\) && typeof this\.comfy\?\.restart === "function"/, "one fresh start loads them");
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
});
