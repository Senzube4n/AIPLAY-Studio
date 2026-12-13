import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { after, test } from "node:test";

const scratch = await mkdtemp(path.join(os.tmpdir(), "aiplay-shot-approval-"));
process.env.AIPLAY_APPDATA = path.join(scratch, "appdata");
process.env.AIPLAY_INPUT = path.join(scratch, "input");
process.env.AIPLAY_OUTPUT = path.join(scratch, "output");
after(() => rm(scratch, { recursive: true, force: true }));

const { createProductionShotActions } = await import("./actions.js");
const { createMvRoutes } = await import("../mv/routes.js");
const { createProject, readProject, updateProject } = await import("../mv/store.js");

async function fixture(title, { withBoard = true } = {}) {
  const { slug } = await createProject(title);
  const segmentId = "s1_0";
  await updateProject(slug, doc => {
    doc.brief.videoEngine = "ltx";
    doc.segments.push({ id: segmentId, index: 0, mode: "generate", startSec: 0, endSec: 4, durationSec: 4 },
      { id: "s1_1", index: 1, mode: "generate", startSec: 4, endSec: 8, durationSec: 4 });
    if (!withBoard) return;
    doc.characters.push({ name: "Harper", imageFile: "private-harper-sheet.png" }, { name: "Lane" });
    doc.boards.push({ id: "board_a", segmentId, segmentIndex: 0, imageFile: "private-board.png", shots: [],
      characterRefs: ["Harper", "Lane"], backgroundRefs: [], propRefs: [], refRoles: { Harper: ["identity"] } });
    doc.clips.push({ id: "clip_a", segmentId, clipFile: "private-adopted.mp4", status: "done",
      promptOverride: "Saved shot prompt.", takes: [{ clip: "private-adopted.mp4", seed: 8 }] },
    { id: "clip_b", segmentId: "s1_1", clipFile: "other-shot.mp4", promptOverride: "Other scene only." });
  });
  return { slug, segmentId };
}

test("selected context exposes reference readiness and keeps media handles separate", async () => {
  const target = await fixture("Inspect the selected shot");
  const actions = createProductionShotActions();
  const snap = await actions.inspect(target);
  assert.equal(snap.context.prompt, "Saved shot prompt.");
  assert.deepEqual(snap.context.selectedRefs, ["Harper", "Lane"]);
  assert.deepEqual(snap.context.missingRefs.map(({ name, kind }) => ({ name, kind })), [{ name: "Lane", kind: "character" }]);
  assert.ok(snap.context.lint.every(issue => issue.where !== "scene 2"));
  assert.deepEqual(snap.visual, {
    takes: [{ file: "private-adopted.mp4", number: 1, engine: null, seed: 8, prompt: null, evidence: false }],
    currentFile: "private-adopted.mp4", boardId: "board_a", boardImage: "private-board.png", opensOn: "private-board.png",
    refs: [{ file: "private-harper-sheet.png", name: "Harper", kind: "character" }],
  });
  assert.doesNotMatch(JSON.stringify(snap.context), /private-|other-shot\.mp4|Other scene only/);
  await assert.rejects(actions.inspect({ ...target, slug: `../${target.slug}` }), { status: 400 });
  await assert.rejects(actions.inspect({ ...target, segmentId: "0" }), { status: 404 });
});

test("source review lists the same assigned guides as the built-in shot renderer", async () => {
  const target = await fixture("Inspect the render sources");
  const actions = createProductionShotActions({ localRenderStatus: () => ({ ready: true }), submitRender() {} });
  const names = async () => (await actions.inspect(target)).sourceImages.map(({ file, label }) => ({ file, label }));
  assert.deepEqual(await names(), [{ file: "private-board.png", label: "Opening and loop closing frame" }]);

  const frames = ["opening.png", "middle-a.png", "middle-b.png", "closing.png"];
  await updateProject(target.slug, doc => { doc.brief.qualityMode = "budget"; doc.boards[0].shotFrames = frames; });
  assert.deepEqual((await names()).map(({ file }) => file), frames);
  const { resolveShot } = await import("../mv/shot.js");
  const { videoGraph } = await import("../workflow.js");
  async function attached() {
    const shot = resolveShot(await readProject(target.slug), target.segmentId);
    const { opening, closing, waypoints, references } = shot.imageGuides;
    const graph = videoGraph({ engine: shot.engine, prompt: shot.prompt, seed: 1, seconds: 4, width: 864, height: 480,
      firstFrame: opening, lastFrame: closing, midFrames: waypoints, refImages: references });
    return Object.values(graph).filter(node => node.class_type === "LoadImage").map(node => node.inputs.image).sort();
  }
  assert.deepEqual(await attached(), [...frames].sort());
  const render = await actions.propose(await actions.inspect(target), { kind: "render", seed: 1 });
  assert.deepEqual([render.after.width, render.after.height], [864, 480]);

  await updateProject(target.slug, doc => {
    doc.brief.videoEngine = "h3";
    doc.brief.castRefs = false;
  });
  assert.deepEqual((await names()).map(({ file }) => file), ["opening.png", "closing.png"]);
  assert.deepEqual(await attached(), ["closing.png", "opening.png"]);

  await updateProject(target.slug, doc => {
    doc.brief.castRefs = true;
    doc.brief.boardRef = true;
  });
  assert.deepEqual(await names(), [{ file: "private-harper-sheet.png", label: "Picture 1 · Harper" },
    { file: "private-board.png", label: "Picture 2 · Storyboard composition" }]);
  assert.deepEqual(await attached(), ["private-board.png", "private-harper-sheet.png"]);
  await updateProject(target.slug, doc => { doc.segments[0].mode = "skip"; });
  assert.deepEqual(await names(), []);
});

test("proposal previews exact selected-shot prompt and refs, then applies through the MV store", async () => {
  const target = await fixture("Approve one shot edit");
  const actions = createProductionShotActions();
  const snap = await actions.inspect(target);
  const before = await readProject(target.slug);
  const proposal = await actions.propose(snap, { kind: "edit", prompt: " Tilt up. ", refs: ["Lane"] });
  assert.equal(proposal.before.prompt, "Saved shot prompt.");
  assert.equal(proposal.after.prompt, "Tilt up.");
  assert.deepEqual(proposal.after.refs, ["Lane"]);
  assert.deepEqual(proposal.before.refRoles, { Harper: ["identity"] });
  assert.deepEqual(proposal.after.refRoles, {});
  assert.deepEqual(await readProject(target.slug), before);

  await assert.rejects(actions.apply({ ...proposal, action: { ...proposal.action, prompt: "Invisible edit" } }), { status: 409 });
  assert.deepEqual(await actions.apply(proposal), { kind: "edit", ...target, state: "saved" });
  const saved = await readProject(target.slug);
  assert.equal(saved.clips[0].promptOverride, "Tilt up.");
  assert.equal(saved.clips[0].status, "stale");
  assert.equal(saved.clips[0].clipFile, before.clips[0].clipFile);
  assert.deepEqual(saved.clips[1], before.clips[1]);
  await assert.rejects(actions.apply(proposal), { status: 409, code: "stale-shot" });
});

test("validation rejects compound, out-of-scope, malformed and empty actions before confirmation", async () => {
  const target = await fixture("Scope approvals");
  const actions = createProductionShotActions();
  const snap = await actions.inspect(target);
  for (const action of [
    [{ kind: "edit", prompt: "One" }, { kind: "render" }],
    { kind: ["edit"], prompt: "One" },
    { kind: "edit", segmentId: "s1_1", prompt: "Wrong shot" },
    { kind: "edit", refs: ["C:/other.png"] },
    { kind: "edit", refs: ["Harper", " Harper "] },
    { kind: "edit", prompt: "Saved shot prompt." },
    { kind: "render", engine: "runpod" },
    { kind: "render", prompt: " " },
    { kind: "render", loop: "false" },
    { kind: "render", seed: -1 },
    { kind: "render", seed: 0x100000000 },
  ]) await assert.rejects(actions.propose(snap, action), { status: 400 });
  await assert.rejects(actions.propose(snap, { kind: "render" }), { status: 409, code: "local-render-unavailable" });
  const empty = await fixture("Clear a shot with no override", { withBoard: false });
  await assert.rejects(actions.propose(await actions.inspect(empty), { kind: "edit", prompt: "" }), { status: 400, code: "no-shot-change" });
});

test("leaving local mode invalidates a render and stale project data invalidates an edit", async () => {
  const target = await fixture("Refresh an approval", { withBoard: false });
  let ready = true;
  const actions = createProductionShotActions({ localRenderStatus: () => ({ ready }),
    submitRender: () => { throw new Error("must not submit"); } });
  const snap = await actions.inspect(target);
  const render = await actions.propose(snap, { kind: "render", seed: 0 });
  assert.equal(render.after.seed, 0);
  const edit = await actions.propose(snap, { kind: "edit", prompt: "A new composition." });
  ready = false;
  await assert.rejects(actions.apply(render), { code: "local-render-unavailable" });
  await updateProject(target.slug, doc => { doc.segments[0].durationSec = 5; });
  await assert.rejects(actions.apply(edit), { code: "stale-shot" });
});

test("native generator acknowledges a real queue receipt and files the trial without saving its prompt", async () => {
  const target = await fixture("Queue one trial", { withBoard: false });
  const art = new EventEmitter();
  const requests = [];
  art.request = job => { requests.push(job); return { id: "local-clip-job" }; };
  const { assistantRender } = createMvRoutes({ art });
  const actions = createProductionShotActions({ localRenderStatus: () => ({ ready: true }), submitRender: assistantRender });
  const proposal = await actions.propose(await actions.inspect(target), { kind: "render", prompt: "Slow sideways tracking." });
  assert.equal(proposal.after.promptSource, "argument");
  assert.equal(requests.length, 0);
  let result;
  try {
    result = await actions.apply(proposal, "script:review");
    assert.deepEqual(result, { kind: "render", ...target, state: "queued", jobId: "local-clip-job" });
    assert.equal(requests.length, 1);
    assert.equal(requests[0].seed, proposal.after.seed);
    assert.equal(requests[0].video.prompt, proposal.after.prompt);
    assert.equal(requests[0].video.engine, proposal.after.engine);
    assert.equal(requests[0].actor, "script:review");
    assert.equal(requests[0].builtInVideo, true);
    assert.deepEqual((await readProject(target.slug)).clips, []);
  } finally {
    if (requests.length) art.emit("clip", { file: requests[0].file, clip: "trial-clip.mp4", seconds: 1 });
  }
  let saved;
  for (let attempt = 0; attempt < 30; attempt++) {
    saved = await readProject(target.slug);
    if (saved.clips.length) break;
    await sleep(10);
  }
  assert.equal(saved.clips[0].takes[0].clip, "trial-clip.mp4");
  assert.equal(saved.clips[0].takes[0].prompt, proposal.after.prompt);
  assert.equal(saved.clips[0].promptOverride, undefined);
});

test("native queue rechecks approval after pending project writes", async () => {
  const target = await fixture("Guard the local render", { withBoard: false });
  const art = new EventEmitter();
  art.request = () => { throw new Error("must not reach the queue"); };
  const { assistantRender } = createMvRoutes({ art });
  let write;
  const actions = createProductionShotActions({ localRenderStatus: () => ({ ready: true }),
    submitRender: ({ assertApproved, ...request }) => assistantRender({ ...request, assertApproved(doc, plan) {
      assertApproved(doc, plan);
      write ??= updateProject(target.slug, draft => { draft.segments[0].durationSec = 5; });
    } }),
  });
  const proposal = await actions.propose(await actions.inspect(target), { kind: "render" });
  await assert.rejects(actions.apply(proposal), { status: 409, code: "stale-shot" });
  await write;
  assert.deepEqual((await readProject(target.slug)).clips, []);
});
