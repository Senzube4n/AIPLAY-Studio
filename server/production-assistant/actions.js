import { createHash, randomInt } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { lintProject } from "../mv/bible.js";
import { clipStepsFor } from "../mv/clipsteps.js";
import { assetReferenceImages, namedReferences } from "../mv/references.js";
import { applyShotEdit, findBoard, findClip, shotRecord } from "../mv/shot.js";
import { MV_CLIP_CEILING_SEC, renderSizeOf } from "../mv/sizes.js";
import { noteRun, readProject as readSavedProject, updateProject as updateSavedProject } from "../mv/store.js";
import { videoSizeFor } from "../workflow.js";

const MAX_PROMPT = 8000;
const MAX_SEED = 0xffffffff;
const actionFields = {
  edit: ["kind", "prompt", "refs"],
  render: ["kind", "prompt", "seed", "loop"],
};

function refusal(message, status = 400, code = "invalid-shot-action") {
  return Object.assign(new Error(message), { status, code });
}

function stale() {
  return refusal("The saved Production shot or its render plan changed. Review it and ask again.", 409, "stale-shot");
}

// Store timestamps have millisecond resolution. Hash the saved document so a
// second write in that millisecond still invalidates approval.
function revisionOf(doc) {
  return createHash("sha256").update(JSON.stringify(doc)).digest("hex");
}

function targetOf({ slug, segmentId } = {}) {
  if (typeof slug !== "string" || !/^[a-z0-9][a-z0-9-]{0,99}$/.test(slug)) {
    throw refusal("Select a saved Production project.");
  }
  if (typeof segmentId !== "string" || !/^[a-zA-Z0-9_-]{1,100}$/.test(segmentId)) {
    throw refusal("Select a shot in Production.");
  }
  return { slug, segmentId };
}

function selectedSegment(doc, segmentId) {
  const segment = doc.segments.find(({ id }) => id === segmentId);
  if (!segment) throw refusal("This shot is no longer in the saved project.", 404, "shot-not-found");
  return segment;
}

function declaredReferences(doc) {
  return [
    ...doc.characters.map(row => ({ row, kind: "character" })),
    ...doc.backgrounds.map(row => ({ row, kind: "background" })),
    ...(doc.props || []).map(row => ({ row, kind: "prop" })),
  ].map(({ row, kind }) => ({ name: row.name, kind, hasImage: assetReferenceImages(row).length > 0 }));
}

function normalizeAction(input, doc) {
  if (!input || Object.getPrototypeOf(input) !== Object.prototype || typeof input.kind !== "string"
      || !Object.hasOwn(actionFields, input.kind)) {
    throw refusal("Propose one selected-shot edit or one local render.");
  }
  if (Object.keys(input).some(key => !actionFields[input.kind].includes(key))) {
    throw refusal("The proposal contains a field outside the selected-shot action.");
  }
  const action = { kind: input.kind };
  if (Object.hasOwn(input, "prompt")) {
    if (typeof input.prompt !== "string" || input.prompt.length > MAX_PROMPT || input.prompt.includes("\0")) {
      throw refusal(`A shot prompt must be text with up to ${MAX_PROMPT} characters.`);
    }
    action.prompt = input.prompt.trim();
    if (action.kind === "render" && !action.prompt) throw refusal("A trial render prompt must contain text.");
  }
  if (action.kind === "edit") {
    if (Object.hasOwn(input, "refs")) {
      const names = new Set(declaredReferences(doc).map(ref => ref.name));
      if (!Array.isArray(input.refs) || input.refs.length > names.size
          || input.refs.some(name => typeof name !== "string" || !names.has(name.trim()))
          || new Set(input.refs.map(name => name.trim())).size !== input.refs.length) {
        throw refusal("Choose each reference once by its exact saved Production name.");
      }
      action.refs = input.refs.map(name => name.trim());
    }
    if (action.prompt === undefined && action.refs === undefined) {
      throw refusal("Choose a prompt or references to edit.");
    }
    return action;
  }
  if (Object.hasOwn(input, "seed") && (!Number.isInteger(input.seed) || input.seed < 0 || input.seed > MAX_SEED)) {
    throw refusal(`The render seed must be a whole number from 0 to ${MAX_SEED}.`);
  }
  if (Object.hasOwn(input, "loop") && typeof input.loop !== "boolean") {
    throw refusal("The render loop setting must be on or off.");
  }
  action.seed = input.seed ?? randomInt(MAX_SEED + 1);
  if (Object.hasOwn(input, "loop")) action.loop = input.loop;
  return action;
}

function missingReferences(shot) {
  return shot.refsMissing.map(({ name, kind, why }) => ({ name, kind, why }));
}

function editValues(doc, segment, shot) {
  const board = findBoard(doc, segment);
  return {
    prompt: shot.promptOverride,
    effectivePrompt: shot.prompt,
    refs: board ? namedReferences(board).map(ref => ref.name) : null,
    refRoles: shot.refRoles,
    engine: shot.engine,
    missingRefs: missingReferences(shot),
  };
}

function renderValues(doc, shot, action) {
  const { engine, prompt, promptSource } = shot;
  const loop = action.loop !== false && shot.guideMode === "loop";
  const onePass = Boolean(shot.imageGuides.closing || loop || doc.brief.baseScale === "full");
  const { width, height } = videoSizeFor(engine, ...renderSizeOf(doc.brief), { onePass });
  return {
    engine, width, height, prompt, promptSource,
    durationSec: Math.min(Math.max(shot.durationSec, 1), MV_CLIP_CEILING_SEC),
    ...(engine === "h3" && { steps: clipStepsFor(doc.brief, { refs: shot.useRefs }) }),
    seed: action.seed,
    loop,
    guideMode: action.loop === false && shot.guideMode === "loop" ? "open-only" : shot.guideMode,
    refs: shot.refsSent ? shot.refNames : [],
    missingRefs: missingReferences(shot),
  };
}

const cutText = text => typeof text === "string" ? text.slice(0, MAX_PROMPT) : null;

function takeContext(take) {
  return { number: take.n, engine: take.engine, seed: take.seed, prompt: cutText(take.prompt), evidence: take.evidence };
}

function conditioningSources(shot) {
  if (shot.blocked) return [];
  const { references, opening, waypoints, closing } = shot.imageGuides;
  if (references.length) {
    return references.map((file, i) => ({
      file,
      label: `Picture ${i + 1} · ${i === shot.boardRefIndex ? "Storyboard composition" : shot.refNames[i]}`,
      role: i === shot.boardRefIndex ? "composition" : "reference",
    }));
  }
  return [
    ...(opening ? [{ file: opening, label: closing ? "Opening frame" : "Opening and loop closing frame", role: "opening" }] : []),
    ...waypoints.map((file, i) => ({ file, label: `Waypoint ${i + 1}`, role: "waypoint" })),
    ...(closing ? [{ file: closing, label: "Closing frame", role: "closing" }] : []),
  ];
}

function shotContext(doc, segment, shot, renderReadiness) {
  const sceneName = `scene ${shot.scene}`;
  const current = shot.current;
  const saved = editValues(doc, segment, shot);
  return {
    projectTitle: doc.title,
    scene: shot.scene,
    mode: shot.mode,
    durationSec: shot.durationSec,
    prompt: cutText(shot.prompt),
    promptOverride: cutText(shot.promptOverride),
    promptSource: shot.promptSource,
    status: shot.status,
    staleReasons: shot.staleReasons,
    engine: shot.engine,
    steps: clipStepsFor(doc.brief, { refs: shot.useRefs }),
    referenceNames: shot.refNames,
    selectedRefs: saved.refs,
    declaredRefs: declaredReferences(doc),
    missingRefs: missingReferences(shot),
    warnings: shot.warnings.map(({ kind, why }) => ({ kind, why })),
    lint: lintProject(doc)
      .filter(({ where }) => [sceneName, "style", "story"].includes(where))
      .slice(0, 20)
      .map(({ level, where, msg }) => ({ level, where, msg })),
    currentTake: current ? takeContext(current) : null,
    renderReadiness,
  };
}

export function createProductionShotActions({
  readProject = readSavedProject,
  updateProject = updateSavedProject,
  localRenderStatus,
  submitRender,
} = {}) {
  function readiness(doc, shot) {
    if (shot.blocked) return { ready: false, reason: shot.blocked };
    if (!submitRender || !localRenderStatus || !["h3", "ltx"].includes(shot.engine)) {
      return { ready: false, reason: "Local Production rendering is unavailable." };
    }
    const status = localRenderStatus(shot.engine, {
      steps: clipStepsFor(doc.brief, { refs: shot.useRefs }), usesReferences: shot.useRefs,
    });
    if (status?.ready === true) return { ready: true };
    return { ready: false, reason: status?.reason || "The shot's local video engine is unavailable." };
  }

  function requireReady(doc, shot) {
    const status = readiness(doc, shot);
    if (!status.ready) throw refusal(status.reason, 409, "local-render-unavailable");
  }

  async function inspect(target) {
    const { slug, segmentId } = targetOf(target);
    const doc = await readProject(slug);
    if (doc?.kind !== "mv") throw refusal("No saved Production video project has this name.", 404, "project-not-found");
    const segment = selectedSegment(doc, segmentId);
    const shot = shotRecord(doc, segmentId);
    const clip = findClip(doc, segment);
    return {
      slug, segmentId, revision: revisionOf(doc),
      context: shotContext(doc, segment, shot, readiness(doc, shot)),
      sourceImages: conditioningSources(shot),
      visual: {
        takes: shot.takes.filter(take => typeof take.file === "string").map(take => {
          const durationSeconds = clip?.takes?.[take.n - 1]?.durationSeconds;
          return { file: take.file, ...takeContext(take),
            ...(Number.isFinite(durationSeconds) && durationSeconds > 0 && { durationSeconds }) };
        }),
        currentFile: shot.clipFile,
        boardId: shot.boardId,
        boardImage: shot.boardImage,
        opensOn: shot.opensOn,
        refs: shot.refs.map(({ file, name, kind }) => ({ file, name, kind })),
      },
    };
  }

  function describe(doc, target, input) {
    const { slug, segmentId, revision } = target;
    if (doc?.kind !== "mv" || revision !== revisionOf(doc)) throw stale();
    const segment = selectedSegment(doc, segmentId);
    const current = shotRecord(doc, segmentId);
    const action = normalizeAction(input, doc);
    let before, after, summary;
    if (action.kind === "edit") {
      const draft = structuredClone(doc);
      before = editValues(doc, segment, current);
      if (action.prompt !== undefined && (action.prompt || null) === (before.prompt || null)) {
        delete action.prompt;
      }
      if (action.prompt === undefined && action.refs === undefined) {
        throw refusal("The proposed edit matches the saved shot.", 400, "no-shot-change");
      }
      applyShotEdit(draft, segmentId, action);
      after = editValues(draft, segment, shotRecord(draft, segmentId));
      if (isDeepStrictEqual(before, after)) throw refusal("The proposed edit matches the saved shot.", 400, "no-shot-change");
      if (isDeepStrictEqual(before.refs, after.refs) && isDeepStrictEqual(before.refRoles, after.refRoles)) {
        delete action.refs;
      }
      const fields = [
        ...(action.prompt !== undefined ? ["prompt"] : []),
        ...(action.refs !== undefined ? ["references"] : []),
      ];
      summary = `Save ${fields.join(" and ")} for shot ${current.scene}.`;
    } else {
      const trial = action.prompt === undefined ? current : shotRecord(doc, segmentId, { prompt: action.prompt });
      requireReady(doc, trial);
      if (action.loop === true && trial.guideMode !== "loop") {
        throw refusal("This shot needs a single opening frame to render as a loop.");
      }
      before = { status: current.status, takeCount: current.takes.length };
      after = renderValues(doc, trial, action);
      summary = `Queue one ${trial.engine === "ltx" ? "LTX" : "MiniMax H3"} take for shot ${trial.scene} on this Studio engine.`;
    }
    return { kind: action.kind, slug, segmentId, revision, before, after, summary, action };
  }

  async function propose(snapshot, input) {
    const { slug, segmentId } = targetOf(snapshot);
    return describe(await readProject(slug), { slug, segmentId, revision: snapshot.revision }, input);
  }

  async function apply(proposal, actor = "system") {
    const { slug, segmentId } = targetOf(proposal);
    if (proposal.kind !== proposal.action?.kind) throw refusal("The approved action is invalid.");
    const target = { slug, segmentId, revision: proposal.revision };
    function verify(doc) {
      const current = describe(doc, target, proposal.action);
      if (!isDeepStrictEqual(current.before, proposal.before) || !isDeepStrictEqual(current.after, proposal.after)) {
        throw stale();
      }
      return current.action;
    }

    if (proposal.kind === "edit") {
      if (!await readProject(slug)) throw stale();
      await updateProject(slug, doc => {
        const action = verify(doc);
        const changed = applyShotEdit(doc, segmentId, action);
        noteRun(doc, { tool: "mv_set_shot", outcome: `scene ${selectedSegment(doc, segmentId).index + 1}: ${changed.join(" and ")}` });
        return doc;
      });
      return { kind: "edit", slug, segmentId, state: "saved" };
    }

    const { prompt, seed, loop } = verify(await readProject(slug));
    const result = await submitRender({ slug, segmentId, prompt, seed, loop, actor, assertApproved(doc, plan) {
      if (!doc || !plan || revisionOf(doc) !== proposal.revision) throw stale();
      if (!isDeepStrictEqual(renderValues(doc, plan, { seed, loop }), proposal.after)) throw stale();
      requireReady(doc, plan);
    } });
    return { kind: "render", slug, segmentId, state: "queued", jobId: result.jobId };
  }

  return { inspect, propose, apply };
}
