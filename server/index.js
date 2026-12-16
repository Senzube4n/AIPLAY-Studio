import { prepareAceMusicInput, selectAceMusicModels, checkAceMusic } from './music/ace-comfy-input.js';
import { createModelLibraryRoutes } from './model-library.js';
import { MODEL_PROFILES } from '../shared/model-profiles.js';
import { remoteAceShelf, remoteYueCheckpoints, preserveSelectedAce } from './engine/remote-models.js';
import { setupPlan, selectionFor, localModelReadiness, profileGraph } from './setup-plan.js';
import { validModelSelection, selectedAceDit } from '../shared/model-profiles.js';
import {createBatchMusicBridge} from './batch-music-context.js';
import { createWeightTransferRoutes } from './mesh/avatar-weight-transfer.js';
import { createAvatarFittingRoutes } from './mesh/avatar-fitting.js';
import { createStandRigRoutes } from './standrig/routes.js';
import { lanConfig, createLanGate, lanAddresses } from './lan.js';
import { createPages } from './pages.js';
import { createVoiceRoute, createVoiceTranscriber } from "./voice.js";
import { createStandRigPsdRoutes } from './standrig/psd-export-routes.js';
import {makeVideoRecipe,readVideoRecipe,describeVideoRecipe,videoRecipeMcpArgs} from "./collab/video-recipe.js";
/**
 * AIPLAY Studio — local server.
 *
 * Serves the UI and brokers between it and one long-lived ComfyUI process.
 * Packaging as a desktop app (Tauri) wraps this unchanged; the frontend is web
 * either way, so nothing here is throwaway.
 */
import http from "node:http";
import { readFile, stat, writeFile, unlink, mkdir, readdir, rename, copyFile, realpath } from "node:fs/promises";
import { ImgWorker } from "./imgworker.js";
import { createImageEditor } from "./image-editor.js";
import { vectorizeImage, vectorReviewImage } from "./vectorize.js";
import { importVectorSource, MAX_VECTOR_SOURCE_BYTES } from "./vector-import.js";
import { requestImageAndWait } from "./image-job.js";
import { createReadStream, statSync } from "node:fs";
import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createHash, randomUUID } from "node:crypto";
import { readJSON as readCloudJSON, jsonStore as cloudJSONStore } from "./engine/remote-common.js";
import { WebSocketServer } from "ws";
import { config, PREF_PATHS, prefsSnapshot, loraStepsOf, whisperPython, defaultWhisperPython, prefChosen, prefOrigin, applyMachineDefault, forgetPref, overrideForSession, sessionOverride, LITERAL_DEFAULTS, refreshVideoPicks } from "./config.js";
import { createVfxRoutes } from "./vfx/routes.js";
import { createScoreRoutes } from "./score/routes.js";
import { createCommunityRoutes } from "./music/community-tools.js";
import { createStemMix } from "./music/stem-mix.js";
import { openStemAudio } from "./music/stem-source.js";
import { createAuditions, createAuditionRoutes, createAuditionSourceInspector, audioHash, exactJobReceipt, finishReplacement } from "./music/auditions.js";
import { createDawPassages, createDawPassageRoutes } from "./music/daw-passages.js";
import { createTakeComparisonRoutes } from "./music/take-comparison.js";
import { createSharedCueRoutes } from "./music/shared-cues.js";
import { readProject as readDawPassageProject } from "./daw/store.js";
import { compareArchivedTrainingPair } from "./music/train-archive.js";
import { createDawRoutes } from "./daw/routes.js";
import { createDawAssistantRoutes } from "./daw/assistant.js";
/* The Video lab (FORK): compare one prompt across engine configurations, the
 * self-explaining quality selector, and the turbo toggles. Additive — it owns
 * /api/videolab and nothing else. */
import { createVideoLabRoutes } from "./videolab/routes.js";
/* DAWUI: pushes DAW document revisions onto the /live socket below, so an
 * agent's MCP edit lands in an open DAW page without a refresh (report §13a). */
import { createDawLive } from "./daw/live.js";
import { createEarRoutes } from "./daw/ear.js";
import os from "node:os";
import { deriveTitle, videoEngine, videoReady, resolveVideoEngine, enhanceCost, guideStrengths, ZIMAGE_PRESET, buildYue2ComfyGraph, yue2ComfySamplingReceipt, INSTRUMENTAL_PLANNER_LORA, buildAceStep15Graph, aceMeta, ACE_LANGUAGES, isGguf, GGUF_NODES, videoLoras, alignFrames } from "./workflow.js";
import { ComfySupervisor, studioLaunchArgs } from "./comfy.js";
import { hasAmdMusicFix, vendorOf } from "./comfyargs.js";
/* THE ENGINE DOOR. `comfy` supervises the process; `engine` is the only thing
 * in this tree that talks to it — one client, one ledger entry per prompt,
 * written before the POST. Nothing else here may construct an engine URL. */
/* Aliased for the same reason art.js aliases it: `engine` is already the name
 * of an image/video MODEL throughout this file, and a bare import would be
 * shadowed inside the very handlers that need the door. */
import { engine as engineDoor } from "./engine/client.js";
import { qwenImageGraph, QWEN_IMAGE_PRESET, QWEN_DRAFT, QWEN_IMAGE_FILES, qwenImageSettings } from "./qwen-image.js";
import { validateVideoLoras } from "./video-lora-validation.js";
import { qwenImageStatus, stageQwenReferences, QWEN_IMAGE_ENGINE } from "./qwen-status.js";
import { mossImageOptions, MOSS_IMAGE_ENGINE, MOSS_IMAGE_PRESET } from "./moss-image.js";
import { MING_IMAGE_ENGINE, MING_IMAGE_PRESET, mingImageOptions, readMingImageGraph } from "./ming-image.js";
import { mossImageStatus } from "./moss-status.js";
import { mossGenerationProvenance } from "./moss-provenance.js";
import { createEngineRoutes } from "./engine/routes.js";
import { createH3RefModService, createH3RefModRoutes } from "./h3-refmod.js";
import { createH3VideoControl, h3ControlOptions } from "./h3-video-control.js";
import { stageRefModImage } from "./refmod-stage.js";
import { validateYue2StyleAdapter, yue2StyleAdapterFor, yue2StyleAdapterFromProbe } from "./music/yue2-style-adapters.js";
/* RunPod rendering (the launcher's "RunPod GPU" mode): the worker client, the
 * account (Pods and billing) and their routes, contributed by nemesisone-dev. */
import { createRemoteRoutes } from "./engine/remote-routes.js";
import { awaitRemoteMusicJob } from "./engine/remote-music.js";
import { JobRunner } from "./jobs.js";
import { Library } from "./library.js";
import { isNativeLibraryWav } from "./library-wav.js";
import { BatchRunner, plannedPaidSongs } from "./batch.js";
import { gpuStatus, ramStatus, cpuStatus, gpuFirstReading, gpuReadOnce } from "./gpu.js";
import { ArtRunner, COVER_DIR, LRC_DIR, CLIP_DIR, IMAGE_DIR, coverNameFor, videoSpeed, clipSpeedupNeeded, extendSteps } from "./art.js";
import { jobStanding, ownFailure } from "./art-wait.js";
import { whisperPythonMissing, pythonVerdict } from "./lrc.js";
import { createWhisperRoutes } from "./whisper.js";
import { probeClip, overlapFor, extensionFrames } from "./clipjoin.js";
import { setSecret, clearSecret, secretStatus, protectionAvailable, getSecret, hasSecret } from "./secrets.js";
import { createCloud } from "./llm/providers.js";
import { createLlmRoutes } from "./llm/routes.js";
import { createRouterClient, routerKeyCache } from "./router/client.js";
import { createCatalog } from "./router/catalog.js";
import { createRouterJobs } from "./router/jobs.js";
import { createRouterRoutes, KEY_NAME as ROUTER_KEY } from "./router/routes.js";
import { apiStatus, spendSummary, estimateUsd, PROVIDERS } from "./apiEngine.js";
import { createCloudRoutes, hostedWouldBill, paidRefusal, HOSTED_KEY_PLACE, CLOUD_CARD_PLACE, localUiHost, LENDER_ROLE_LABEL } from "./cloud-switch.js";
import { listCustom, CUSTOM_DIR, TOKENS, KINDS, assignedTo } from "./customWorkflows.js";
import { stageLibrarySong, STAGED_SONG } from "./songstage.js";
import { ModelManager, diskFree, CATALOG, MODEL_TO_CAPABILITY, modelLabel, modelPageUrl, engineFromModelFile, markRequired, modulesOf, songRights, songRightsStamp, isVideoRow, musicCapabilityFor } from "./models.js";
import { createLocalModelAccessRoutes } from './local-model-access.js';
import { createHuggingFaceLogin } from './huggingface-login.js';
import { createClipFavorites, createClipFavoriteFlagRoute, clipFavoriteFailure } from './clip-favorites.js';
import { probeModel, loadableAs, presetFor, loraFits } from "./detect.js";
import { listPickable, listVideoPickable, listParts, listVideoParts, resolvePick, isDitFolder, DIT_ENGINE, VIDEO_DIT_ENGINE } from "./modelpick.js";

/**
 * The parts a VIDEO render may be pointed at instead of the engine's own.
 *
 * Same bargain as the Images screen: the file must be on the shelf this app
 * scans, so a typo is a sentence here rather than a ComfyUI stack trace three
 * minutes into a render. Returns {models, error}: `models` is the patch handed
 * to the graph, and is null when nothing was named.
 */
async function videoModelPatch(b, engine) {
  const named = {
    dit: String(b.modelFile || "").trim(),
    textEncoder: String(b.encoder || "").trim(),
    videoVae: String(b.videoVae || "").trim(),
    audioVae: String(b.audioVae || "").trim(),
  };
  if (!Object.values(named).some((x) => x && x !== "auto")) return { models: null };
  /* listVideoParts, because the three rows below are checked for FIT and not
   * only for existence — the same verdict the Video screen filters its
   * dropdowns with, so the door and the screen cannot drift apart. */
  const [shelf, parts] = await Promise.all([listVideoPickable(config), listVideoParts(config)]);
  const patch = {};
  if (named.dit && named.dit !== "auto") {
    const row = findShelfModel(shelf, "diffusion_models", named.dit);
    if (!row) return { error: `No such video model: ${requireModelName(named.dit)}. It must be in models/diffusion_models.` };
    if (!row.ok) return { error: `${row.name} cannot drive a video render. ${row.why || ""}`.trim() };
    if (row.engine !== engine) {
      return { error: `${row.name} is a ${row.family} model, which renders on the ${row.engine.toUpperCase()} engine — switch the engine above, or pick a ${engine.toUpperCase()} model.` };
    }
    patch.dit = row.name;
    /* H3 renders references on a checkpoint built for them; a named file is the
     * one the person wants used, so it stands in for both rather than half. */
    if (engine === "h3") patch.ditRef = row.name;
  }
  for (const [key, list, folder, verdict] of [["textEncoder", parts.encoders, "text_encoders", "fit"],
                                              ["videoVae", parts.vaes, "vae", "fitVideo"],
                                              ["audioVae", parts.vaes, "vae", "fitAudio"]]) {
    const want = named[key] && named[key] !== "auto" ? requireModelName(named[key]) : "";
    if (!want) continue;
    const row = findShelfModel(list, folder, want);
    if (!row) return { error: `No such file in models/${folder}: ${want}.` };
    /* ⚠ THE DOOR, NOT ONLY THE DROPDOWN. The screen stopped offering parts that
     * belong to another engine, but this route takes them by name from anything
     * that can POST — the MCP tools, a script, a second window on the old page.
     * Until this line a FLUX autoencoder named as H3's video VAE was accepted
     * and failed three minutes later inside ComfyUI.
     *
     * Only a positive "no" is refused: "unknown" (a .gguf encoder, a file with
     * no embedding tensor to measure) goes through, because turning "we could
     * not tell" into "you may not" would block a working file at the door with
     * no way around it. */
    if (row[verdict]?.[engine] === "no") {
      return { error: `${want} is not a ${key === "textEncoder" ? "text encoder" : key === "videoVae" ? "video VAE" : "audio VAE"} `
        + `the ${engine.toUpperCase()} engine can load — it is built differently from the one it came with.` };
    }
    patch[key] = row.name;
  }
  return { models: patch };
}

/**
 * What a family still needs when the user brought their own transformer.
 *
 * The catalogue row for Z-Image or Krea 2 is the DiT plus its text encoder and
 * VAE, and readiness is normally all three. With a picked file from
 * models/diffusion_models the DiT is the user's, so demanding the catalogue's
 * copy of it would refuse a render that would have worked. The encoder and the
 * VAE are still required — a bare transformer cannot run without them.
 * Returns a sentence when something is missing, or null when it can go.
 */
/**
 * WHETHER AN AUTOMATIC COVER CAN BE DRAWN AT ALL.
 *
 * Every finished song queued a cover with FLUX.2 klein whether or not its files
 * were on disk, so a machine with only a music model got ComfyUI's validation
 * refusal ("vae_name 'flux2-vae.safetensors' not in [...]") in the log after
 * every song, and a failed job in the queue. A cover is a nice-to-have: with
 * its model missing it is simply not queued. A custom cover workflow or a
 * checkpoint of the user's own is theirs to answer for, so those still go.
 */
let coverSkipSaid = false;
async function checkedVideoLoras(value, engine) {
  const e = videoEngine(engine);
  return validateVideoLoras(value, {
    engine, loraBase: e.loraBase, label: e.label, shelf: async () => scanBases(await modelBases()), probe: probeModel,
    automatic: [e.turboLora, e.turboLora4, e.turboLora3, e.refTurboLora, e.refTurboLora4]
      .concat(e.automaticLoras ?? []).filter(Boolean),
  });
}
/* Qwen too, now: its files missing is the same "not installed" as any other
 * engine's, and a cover queued without them could only fail ("Qwen Image 2.1
 * is unavailable") after every song. Its runtime check still runs in art.js
 * when the files are there. The answer and its one sentence are the cover row
 * of machineDefaults() (server/fit.js defaultFor "cover"). */
async function coverCanRun() {
  /* Fast covers draw on the processor (server/fastcover.js): no picture model needed. */
  if (fastCovers.use()) return true;
  const cover = (await machineDefaults().catch(() => null))?.find((d) => d.key === "art.engine");
  if (!cover || cover.canRun) return true;
  if (!coverSkipSaid) console.log(`  [cover] skipped: ${cover.why} Songs are unaffected.`);
  coverSkipSaid = true;
  return false;
}

/**
 * DEFAULTS THAT FOLLOW THE DISK, and who chose each one.
 *
 * server/fit.js defaultFor() decides; this reads what it needs (the catalogue,
 * the music model choices, the machine) and puts the answer into the live
 * config ONLY where nobody chose — config.js applyMachineDefault, which never
 * reaches settings.json. Worked out on read: /api/status, a song queued with no
 * engine named, and a cover about to be queued. Cached for five seconds, like
 * the music model list it reads, because /api/status is polled every four
 * seconds by every open tab; a choice clears the cache at once.
 * Returns studio_status's `defaults`: [{key, value, chosenBy, why, …}].
 */
let defaultsCache = { at: 0, value: null };
/* No graphics card at all: the launcher installed ComfyUI's CPU-only PyTorch
 * (settings.json torchBackend "cpu"). H3 is then not offered, rather than
 * "cannot tell" (server/h3tier.js H3_NO_CARD); an AMD or Intel card whose
 * memory was not read keeps "cannot tell". */
function cpuOnlyEngine() { return config.torchBackend === "cpu"; }
/* THE VIDEO DECODER THE H3 LAB MEASURED WITH (server/h3tier.js
 * H3_VAE_MEASURED): the int8 file of the rig's own size, as config.js loads
 * it. On a PC that loads it the measured tier sentences drop their "measured
 * with a smaller video decoder" clause; everywhere else (a new install's fp16,
 * Comfy-Org's same-named 2.81 GB int8) they keep it. Two stats, every 30 s. */
let h3VaeCheck = { at: 0, value: false };
function h3VaeMeasured() {
  if (Date.now() - h3VaeCheck.at < 30_000) return h3VaeCheck.value;
  const name = config.video.engines.h3?.videoVae;
  const value = modelLeaf(name) === H3_VAE_MEASURED.file && [config.modelsDir, ...(config.modelsAlso || [])].some((base) => {
    try { return statSync(path.join(base, "vae", name)).size === H3_VAE_MEASURED.bytes; } catch { return false; }
  });
  h3VaeCheck = { at: Date.now(), value };
  return value;
}
async function machineDefaults() {
  if (defaultsCache.value && Date.now() - defaultsCache.at < 5000) return defaultsCache.value;
  /* The card first: until its first reading gpuStatus() is null and every
   * machine looks like one with no card (native GGUF on NVIDIA, the int8 build
   * on AMD). Waited for once, bounded; instant afterwards. */
  await gpuFirstReading();
  const cat = await models.status();
  const choices = await musicModelChoices(cat);
  const machine = readMachine(gpuStatus(), ramStatus(), { cpuOnly: cpuOnlyEngine(), vaeMeasured: h3VaeMeasured() });
  machine.amdMusicFixed = hasAmdMusicFix(studioLaunchArgs());
  /* What settings.json holds (a session's swap reports the saved value beside
   * the one running) and who put it there. */
  const swap = sessionOverride("music", "engine");
  const ckptSwap = sessionOverride("music", "yue2Checkpoint");
  const music = defaultFor("music", {
    saved: prefChosen("music", "engine")
      ? { engine: swap ? swap.saved : config.music.engine,
        dit: config.music.aceModel || null,
        checkpoint: prefChosen("music", "yue2Checkpoint") ? (ckptSwap ? ckptSwap.saved : config.music.yue2Checkpoint) : null,
        kept: prefOrigin("music", "engine") === "kept" }
      : null,
    session: swap || ckptSwap
      ? { engine: config.music.engine, checkpoint: ckptSwap ? config.music.yue2Checkpoint : null, reason: (swap || ckptSwap).reason }
      : null,
    choices, machine, musicOnly: config.musicOnly,
    api: { enabled: !!config.api?.enabled, provider: config.api?.provider || null },
    /* Nothing ready names YuE2 through ComfyUI only where this launch runs one,
     * on a PC its row does not put under the minimum (card or RAM: the
     * launcher asks the same function, launcher/checks.mjs). */
    comfy: comfyWanted,
    ...(() => { const f = yue2ComfyFitOn(cat.find((c) => c.id === MODEL_TO_CAPABILITY["yue2-comfy"]), machine);
      return { comfyFits: f.fits, comfyShort: f.short }; })(),
  });
  applyMachineDefault("music", "engine", music.value);
  if (music.checkpointBy === "machine") applyMachineDefault("music", "yue2Checkpoint", music.checkpoint);
  const image = defaultFor("image", {
    saved: prefChosen("image", "engine") ? config.image.engine : null, kept: prefOrigin("image", "engine") === "kept",
    capabilities: cat, machine, literal: LITERAL_DEFAULTS.image.engine,
  });
  applyMachineDefault("image", "engine", image.value);
  const cover = defaultFor("cover", {
    saved: prefChosen("art", "engine") ? config.art.engine : null, kept: prefOrigin("art", "engine") === "kept",
    custom: !!assignedTo("cover") || (config.art.engine === "checkpoint" && !!config.art.checkpoint),
    capabilities: cat, machine, literal: LITERAL_DEFAULTS.art.engine,
  });
  applyMachineDefault("art", "engine", cover.value);
  const h3 = config.video.engines.h3;
  const steps = h3?.stepDefaults ? defaultFor("videoSteps", { engine: "h3", label: h3.label, stepDefaults: h3.stepDefaults, turboBuilds: h3.turboBuilds }) : null;
  const value = [music, image, cover, steps].filter(Boolean);
  /* Not cached while the card is still unread (the wait above timed out):
   * the next read answers again rather than repeating a no-card answer. */
  defaultsCache = gpuReadOnce() ? { at: Date.now(), value } : { at: 0, value: null };
  return value;
}
/* A startup swap: the machine's pick when nobody chose; for a saved choice,
 * this session only (config.js overrideForSession), never written back. */
const settle = (group, key, value, reason) => overrideForSession(group, key, value, reason);

function missingSupport(cap, ownDit, own = {}) {
  if (!cap) return null;
  if (!ownDit) return cap.ready ? null : `${cap.label} is not downloaded yet (${(((cap.totalBytes - cap.haveBytes) || 0) / 1e9).toFixed(1)} GB missing). Open the Models screen.`;
  /* WHICH SHELF EACH FILE GOES ON. `folder` is there when the catalogue's
   * destination sits under config.modelsDir, and null when it does not — a rig
   * whose weights live somewhere else entirely — so the path is read too and
   * either answer is enough. */
  const at = (f) => String(f.dest || f.name || "").replace(/\\/g, "/");
  const on = (f, ...names) => names.includes(f.folder)
    || new RegExp(`/(${names.join("|")})/`, "i").test(at(f));
  const isDit = (f) => isDitFolder(f.folder) || on(f, "diffusion_models", "unet");
  const isEncoder = (f) => on(f, "text_encoders", "clip");
  const isVae = (f) => on(f, "vae");
  /* AND WHAT THE CALLER BROUGHT. Naming an encoder and a VAE on the Images
   * screen is saying "load these instead" — demanding the catalogue's copies
   * anyway is asking for 8 GB that the render was never going to open. Z-Image
   * with your own transformer and your own encoder was refused over
   * qwen_3_4b.safetensors, a file the graph would not have touched. */
  const need = (cap.files || []).filter((f) => !f.present && !isDit(f)
    && !(own.encoder && isEncoder(f)) && !(own.vae && isVae(f)));
  if (!need.length) return null;
  const gb = need.reduce((s, f) => s + (f.bytes || 0), 0) / 1e9;
  const what = need.every(isEncoder) ? "text encoder"
    : need.every(isVae) ? "VAE" : "text encoder and VAE";
  return `${cap.label.replace(/^Images — /, "")} still needs its ${what} (${gb.toFixed(2)} GB): `
    + `${need.map((f) => path.basename(at(f))).join(", ")}. Download it on the Models screen, or name one you `
    + `already have in the rows under the model file.`;
}
import {
  scanBases, engineBases, uniqueDirs, countByFolder, shelfOf, pickFolderDialog, samePath, requireModelName, modelLeaf, findShelfModel,
} from "./localmodels.js";
import { readMachine, fitFor, recommendFor, FIT_STATES, defaultFor, yue2BuildFor, yue2ComfyFitOn } from "./fit.js";
import { h3Status, h3StartSize, H3_VAE_MEASURED } from "./h3tier.js";
/* The Video screen's sentences and the one plan behind a render (UI_PLAN C3/E4, the H3 lab's #5-#7). */
import { videoPlan, refsIgnored, h3NotOfferedLine, isH3Family, fastNote, personaUnknown, personaMissing, keepFast, qualityChips, speedupTable, draftSay, draftOffer } from "./video-plain.js";
import { createPersonaStore, applyPersona, personaFits, bindPersonaForClip, stagePersonaForClip, CLIP_PERSONA_PICTURES } from "./personas.js";
import { referenceSteps, h3DraftRefusal } from "./workflow.js";
import { createReviewStore, reviewState, makeThumbnailer, suggestExpect } from "./review.js";
import { createPromptStore } from "./prompts.js";
import { expand, enumerate, hasWildcards, combinations, createDuplicateGuard, resolveRepeat } from "./wildcards.js";
import * as reactive from "./reactive.js";
import { runReactive } from "./reactive.js";
import { paintClip, paintDials } from "./reactive_paint.js";
import { motionClip, motionChoices } from "./reactive_motion.js";
// Video Workflow (fork-only). See FORK_DELTA.md.
import { createMvRoutes } from "./mv/routes.js";
import { createProductionShotActions } from "./production-assistant/actions.js";
import { createProductionAssistantRoutes } from "./production-assistant/routes.js";
import { convert as convertAudio, FORMATS as AUDIO_FORMATS } from "./exportAudio.js";
import * as prov from "./provenance.js";
/* The welcome window and its capability catalogue (FORK). Additive — it owns
 * /api/welcome and nothing else, and the document it serves is the same one
 * server/mcp-welcome.js hands an agent. */
import { createWelcomeRoutes } from "./welcome/routes.js";
/* Simple or Advanced: saved on the first start so a new install stays the new
 * install it was (UI_PLAN E1; server/welcome/level.js says why). */
import { persistStartLevel } from "./welcome/level.js";
/* CHAT v1 (FORK): the first entry under More tools. Owns /api/chat and nothing
 * else. Its eight tools reach this same server's own routes over loopback rather
 * than importing the runners out of this file's closure — the shape
 * welcome/routes.js already uses for /api/models, and for the same reason: one
 * implementation of every behaviour, not a second that can disagree with it. */
import { createChatRoutes } from "./chat/routes.js";
import { createChatModels } from "./chat/models.js";
import { createQwenModel, engineBusy } from "./chat/loop.js";
import { createGallery, createEnhancer, createPromptToolRoutes } from "./prompt-tools.js";
import { createMusicInputRoutes } from "./music-input.js";
/* One-click setups: a private Python per feature (timed lyrics), built with the
 * kept uv, and Studio's own packages again in an engine Studio installed. */
import { createSetupRunner } from "./setup/venv.js";
import { createFastCovers, FAST_COVER_ENGINE, FAST_COVER_SETUP } from "./fastcover.js";
import { labelYueLyrics } from "./music/yue-lyrics.js";
import { createEnginePackagesRunner } from "./setup/engine-packages.js";
import { createQwenEngineRunner } from "./setup/qwen-engine.js";
import { createQwenActivation } from "./setup/qwen-activation.js";
import { createComfyMaintenance } from "./setup/comfy-maintenance.js";
/* Read through the namespace, not by name: engineModuleRefusal (lane D) is
 * called only when the module carries it, so this file loads either way. */
import * as enginePackages from "./setup/engine-packages.js";
import { createSetupRoutes, oneRunner } from "./setup/routes.js";
import { createMusicPlanRoutes } from "./music-plan.js";
import { createAvatarRoutes, createAvatarService } from "./mesh/avatar.js";
import { fit, rungArgs, fp8Allowed, maxTokensFor, GENERATION_CAP_SECONDS, CONTEXT_SECONDS } from "./music/yue_fit.js";
import { cudaCapability } from "./mesh/runner.js";
/* The YuE2 door's own refusals, answered at the click rather than as a failed
 * job minutes later: bracketed section labels, and a kit that is not there.
 * YUE_MODEL is the name the door writes as data.model on its own ledger rows
 * — "yue2", the key models.js's rights map is keyed by. */
import { refuseLyrics, yueStatus, yueReadinessNote, YUE_MODEL } from "./music/yue.js";
import { yueGgufStatus } from "./music/yue-gguf.js";
import { prepareGgufJob } from "./music-gguf-input.js";
import { yue2ComfyFields } from "./music/yue2-comfy-input.js";
import { yue2CheckpointInspector } from "./music/yue2-checkpoint.js";
import { GgufSetup } from "./music/gguf-setup.js";
/* Where a YuE2 render lands its score: the run folder is adopted by its
 * receipt, and the sheet is engraved so the ♪ badge on the row answers. */
import { createScore, adoptVersion, adoptComfyVersion, readScoreDoc, readScoreAbc, setSheet, findVersion } from "./score/store.js";
import { engrave, sheetCapability } from "./score/sheet.js";
import { transcribeHum } from "./music/hum.js";
import { tokenizerStatus, tokenizeTrack, codesDirFor } from "./music/tokenize.js";
import * as train from "./music/train.js";
import { soundsLike } from "./music/similar.js";
import { identity as collabIdentity, privateKeys as collabPrivateKeys, keyCard, readKeyCard, words as collabWords } from "./collab/identity.js";
import { MAX_BUNDLE_BYTES, sealTo, openSealed } from "./collab/seal.js";
import * as collabRoster from "./collab/roster.js";
import { createCollabPlanningRoutes } from "./collab/planning.js";
import { createMusicWorkflowRoutes } from "./music/workflows.js";
import { createMusicArtifactRoutes } from "./music/artifacts.js";
import { createListeningLabRoutes } from "./music/listening-lab.js";
import { createListeningLabRuntime, saveTrainingReceipt, readTrainingReceipt, completeTrainingReceipt } from "./music/lab-runtime.js";
import { shotPacket, projectBundle, describePacket } from "./collab/packet.js";
import { createPreviewStore, assertPreviewFresh } from "./collab/preview.js";
const collabPreviews = createPreviewStore();
/* A return claim still active in this process must not be mistaken for an
 * orphaned claim after a restart. The orderbook records the intended sealed
 * filename/hash before publication so a new process can reconcile it. */
const collabImageReturnClaims = new Set();
import { resourceCard, readResourceCard, describeResources, ageOf } from "./collab/resources.js";
import { creditRollup, creditLines } from "./collab/credit.js";
import { makeOrder, readOrder, orderPlanItem, describeOrder, makeReturn, shotFlags } from "./collab/order.js";
import { makeImageJob, readImageJob, readStoredImageJob, compactImageJob, describeImageJob, IMAGE_JOB_REF_CAP, IMAGE_JOB_REF_BYTES_CAP } from "./collab/image-job.js";
import { makeVideoJob, readVideoJob, readStoredVideoJob, compactVideoJob, describeVideoJob } from "./collab/video-job.js";
import { receiverBaseH3Models } from "./collab/video-render-profile.js";
import { measureImageJobReferences } from "./collab/image-reference.js";
import { makeImageReturn, readImageReturn } from "./collab/image-return.js";
import { landImageReturn, listImageQuarantine, imageQuarantinePicture, adoptImageReturn, dropImageReturn } from "./collab/image-quarantine.js";
import { makeVideoReturn, readVideoReturn, VIDEO_RETURN_BYTES_CAP } from "./collab/video-return.js";
import { landVideoReturn, listVideoQuarantine, videoQuarantineClip, reviewVideoReturn, adoptVideoReturn, dropVideoReturn } from "./collab/video-quarantine.js";
import { machineBusy, readWorkload } from "./collab/free.js";
import * as book from "./collab/orderbook.js";
import { imageIdFromArtFile, recentImageOutcome, recordImageOutcome } from "./collab/image-lifecycle.js";
import { recordVideoFailure, videoIdFromArtFile } from "./collab/video-lifecycle.js";
import { ERRAND_SEGMENT, MIME_FOR, errandDoc, errandTitle, pictureKind, stageOrderFiles } from "./collab/errand.js";
import { describePacket as describeAnyPacket } from "./collab/packet.js";
import { speaks, stamp as collabStamp, describeStamp } from "./collab/compat.js";
import { adoptReturn, dropReturn, landReturn, listQuarantine } from "./collab/quarantine.js";
/* Lending for a person with no strong card: the renderer's own frame grid, the
 * speed-up file check, the minutes a day, and filing a take onto a scene that
 * was never rendered here. One namespace, so the door gains one name. */
import * as collabLending from "./collab/lending.js";
import { quarantineTake } from "./collab/quarantine.js";
/* One reading of a Range header for the take door and /api/clip; each used to
 * carry its own copy, and both misread a suffix range. */
import { byteRange } from "./byterange.js";
/* The audio door's sender: closes the song's handle when the player hangs up. */
import { sendFile } from "./sendfile.js";
import { scanInbox } from "./collab/inbox.js";
import { createProject as createMvProject, updateProject as updateMvProject } from "./mv/store.js";
import { anyRunning as plansRunningNow } from "./mv/planrun.js";
import { readProject as readMvProject, assetsDir as mvAssetsDir } from "./mv/store.js";
import { songToScore } from "./music/cover.js";
import { ensureVocalStem, ensureStem, STEMS } from "./music/stems.js";
/* The stems preflight and its cache (lane C), and the stems-python choice in
 * config.js (lane C), read through namespaces for the same reason. */
import * as stemsLib from "./music/stems.js";
import * as configLib from "./config.js";
import { seedScore } from "./music/seed.js";
import { appVersion, versionLine } from "./version.js";
import { checkUpdates, lastCheck, updateSentence } from "./updates.js";
import { BatteryGuard, PowerMonitor, batterySafeEnabled } from "./power.js";
/* THE MINORS RULE (docs/SAFETY.md): sexual content involving minors is refused
 * at every door, whatever the model, the agent or the setting. */
import { onRefusal, safetyRefusal, assertSafe, bodyOfError } from "./safety/refusal.js";
import { LineageMap, lineageOf } from "./safety/lineage.js";
import { createSafetyRoutes } from "./safety/routes.js";
import { BACKSTOP_TOKEN } from "./safety/backstop.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WEB = path.join(__dirname, "..", "web");

const comfy = new ComfySupervisor();
const jobs = new JobRunner(comfy);
const library = new Library();
/* `postBusy` lets a run hold the machine awake until its covers, stems, lyrics
 * and clips have drained — not merely until the last song rendered. Injected so
 * batch.js keeps knowing nothing about the art runner. */
/**
 * One picture or one clip for an overnight run, through the app's OWN route.
 *
 * An internal request rather than a second copy of the render path. The manual
 * and overnight paths must not be able to drift, and they cannot if there is
 * only one of them — every guard, clamp, licence check, wildcard expansion and
 * duplicate check applies to a night exactly as it applies to a click. It costs
 * one loopback round trip against a render measured in tens of seconds.
 *
 * The ACTOR the run was started with rides along in the header actorFrom()
 * reads, so a night an agent scheduled is stamped agent:* on every picture,
 * rather than becoming "user" because the request came from localhost.
 */
const batchMusicBridge = createBatchMusicBridge({submit:submitStudioJson});
async function renderMediaForBatch(kind, item, take, actor) {
  const base = `http://127.0.0.1:${config.uiPort}`;
  const headers = { "Content-Type": "application/json" };
  if (actor && actor !== "user") headers["x-aiplay-actor"] = actor;

  /* Resolve when the media LANDS, not when it is accepted. The art runner
   * announces both kinds by the `file` handle the route minted, so the wait is
   * an event rather than a poll, and a run advances the moment its step is
   * really finished. */
  const landed = (event, file, jobId) => new Promise((resolve, reject) => {
    const produced = (e) => (event === "cover" ? (e.covers || []) : [e.clip].filter(Boolean));
    const done = (e) => {
      if (e.file !== file) return;
      cleanup();
      resolve(produced(e));
    };
    /* ITS OWN FAILURE, heard the way its success is heard: art.js emits
     * "failed" with the job's own `file` and its whole error text.
     *
     * ⚠ THIS USED TO WAIT FOR THE QUEUE TO GO IDLE AND THEN REJECT WITH
     * `art.lastError`, and neither half worked. It read art.status().queued and
     * .current at the top level, where status() has neither (both live under
     * .art), so the idle test never passed: a failed overnight picture or clip
     * held the whole night for the three-hour ceiling below and was then
     * recorded as "step timed out". And had it fired, lastError is the QUEUE's
     * last failure, whoever's it was, so a step could have been failed with
     * another job's error: the verdict server/art-wait.js stopped borrowing for
     * the MCP tools and the chat. */
    const failed = (e) => {
      if (e.file !== file) return;
      cleanup();
      reject(new Error(e.error || "the render did not produce anything"));
    };
    /* A JOB NO EVENT WILL EVER NAME, found by the `job.id` the route returned
     * and the same jobStanding() the MCP waiter reads: dropped from the queue
     * (drop() and stopAll() emit nothing for it), or already finished before
     * these listeners were attached. Asked once now and again on every update.
     * A route that returned no id ("unnamed") leaves only the events and the
     * ceiling, as before. */
    const standing = () => {
      const a = art.status().art || {};
      const { where, row } = jobStanding(a, jobId);
      if (where === "missing") {
        cleanup();
        reject(new Error(`the ${kind} job ${jobId} is no longer queued, running or finished: it was dropped from the queue before it rendered`));
      } else if (where === "finished") {
        cleanup();
        if (row.error) reject(new Error(ownFailure(row, a.lastError, kind)));
        else resolve(produced(row));
      }
    };
    const cleanup = () => {
      art.off(event, done); art.off("failed", failed); art.off("update", standing); clearTimeout(t);
    };
    /* A ceiling, not a schedule: art.js already sizes its own per-render
     * deadline from the job. This only catches a step that vanished entirely,
     * which would otherwise stall the whole night on one item. */
    const t = setTimeout(() => { cleanup(); reject(new Error("step timed out")); }, 3 * 60 * 60 * 1000);
    art.on(event, done);
    art.on("failed", failed);
    art.on("update", standing);
    standing();
  });

  if (kind === "image") {
    const r = await (await fetch(`${base}/api/image`, {
      method: "POST", headers,
      body: JSON.stringify({
        action: "create", prompt: item.prompt,
        engine: item.engine, checkpoint: item.checkpoint, negative: item.negative,
        width: item.width, height: item.height, steps: item.steps,
        cfg: item.cfg, count: item.count,
        dit: item.dit, ditEngine: item.ditEngine, encoder: item.encoder, vae: item.vae, mossPreset: item.mossPreset,
        quality: item.quality, persona: item.persona, refImages: item.refImages,
        refSizing: item.refSizing, refResolution: item.refResolution, transparent: item.transparent,
        draft: item.draft,
        sampler: item.sampler, scheduler: item.scheduler, clipSkip: item.clipSkip, loras: item.loras,
        /* No seed on purpose. Every take rolls its own, and the duplicate guard
         * catches a repeat that slips through anyway — which is the whole
         * reason an unattended run is safe to leave. */
      }),
    })).json();
    if (r.error) throw new Error(r.error);
    return await landed("cover", `image:${r.id}`, r.job?.id);
  }

  if (kind === "video") {
    const r = await (await fetch(`${base}/api/video`, {
      method: "POST", headers,
      body: JSON.stringify({
        action: "create", prompt: item.prompt,
        seconds: item.seconds, width: item.width, height: item.height,
        steps: item.steps, negative: item.negative,
      }),
    })).json();
    if (r.error) throw new Error(r.error);
    return await landed("clip", r.file ?? `clip:${r.id}`, r.job?.id);
  }

  throw new Error(`Unknown overnight kind: ${kind}`);
}


const batch = new BatchRunner(jobs, {
  enqueueMusic: spec => batchMusicBridge.enqueue(spec),
  renderMedia: renderMediaForBatch,
  postBusy: () => art.queue.length > 0 || !!art.current,
});
// Draws covers only while the music queue is empty — see art.js for why that is
// a hard requirement rather than politeness.
const videoControlService = createH3VideoControl({ clipDir: CLIP_DIR, inputDir: config.inputDir,
  outputDir: config.outputDir, engine: engineDoor, catalog: CATALOG, modelConfig: config });
const videoControlFailure = (error) => ({ error: error.reason ? error.message : "Video control could not be checked. Verify the source video and local engine, then try again.", reason: error.reason || "control-video",
  ...(error.needsModel ? { needsModel: error.needsModel } : {}), ...(error.needsNodes ? { needsNodes: error.needsNodes } : {}) });
const art = new ArtRunner(comfy, jobs, { videoControl: videoControlService });
/* THE PLAN RUNNERS, the third queue the fresh-engine restart waits for
 * (art.js otherWorkOnEngine): an overnight run in the middle of a step that is
 * not a picture or clip it is waiting on (a music step, or between two), or a
 * music-video plan whose step is not a job in the art queue (its jobs are
 * named `…:mv_<slug>_…`, mv/generate.js). A plan waiting on the art queue is
 * waiting on this clip or on one behind it, which the restart does not touch.
 * On every card: it is part of the wait before Bucky's restart. */
art.planBusy = () => {
  const r = batch.run;
  if (r && r.state === "running" && !batch.pendingMedia) return "an overnight run";
  const artFiles = [art.current, ...art.queue].map((j) => String(j?.file || ""));
  const mid = plansRunningNow().find((slug) => !artFiles.some((f) => f.includes(`:mv_${slug}_`)));
  return mid ? `the music-video plan for ${mid}` : null;
};
const h3RefModService = createH3RefModService({
  config, objectInfo: (name) => engineDoor.objectInfo(name),
  workflowAssigned: () => assignedTo("video"),
  stageImage: (name) => stageRefModImage(name, { inputDir: config.inputDir, imageDir: IMAGE_DIR, coverDir: COVER_DIR }),
  async submit(spec) {
    const name = spec.graph[2].inputs.name;
    const job = art.request({ file: `refmod:${name}`, title: spec.label, kind: "refmod", force: true, asked: true,
      actor: spec.actor, video: { refModGraph: spec.graph, refModName: name } });
    if (!job) throw new Error(art.lastRefusal || "RefMod creation was not queued.");
    return { id: job.id, file: job.file, state: "queued" };
  },
});
const h3RefModRoutes = createH3RefModRoutes({ json, readBody, sameOriginLocalJson, service: h3RefModService,
  actorFrom: prov.actorFrom });
art.on("refmod-ready", ({ name }) => h3RefModService.complete(name));
art.on("failed", ({ file, kind }) => { if (kind === "refmod") h3RefModService.complete(String(file).slice(7)); });

// A finished cover is metadata like any other, so it goes through the same
// sidecar the rest of the library uses.
art.on("cover", async ({ file, covers, thumbs, runId, engine }) => {
  /* ⚠ A standalone image is not a cover.
   *
   * It rides the same engine and therefore the same event, but it belongs to no
   * track — writing it into the library sidecar would invent an `image:i123`
   * entry the library then tries to find audio for, and the tagging pass below
   * would look for a FLAC that does not exist. Handled by its own listener. */
  if (String(file).startsWith("image:")) return;
  if (covers?.length) library.remember(file, { cover: covers[0], covers, thumb: thumbs?.[0] || null });
  // A track's cover is AI-generated art drawn by an internal job: actor
  // system, model = the configured art engine. Registered per file written.
  for (const name of covers || []) {
    provNote("library", {
      actor: "system", type: "generate", asset: `covers/${name}`,
      /* THE JOIN, added here and at every other `generate` seam in this file.
       * `model` and `for` are what this line has always said; `runId` is what
       * makes the rest recoverable — /api/provenance?asset=engine/<runId>
       * answers with the graph, the prompt, the seed, the model FILES, the
       * elapsed time and the SHA-256 of the picture. Purely additive: every
       * existing reader of this event is unaffected. */
      /* A fast cover names its own model (server/fastcover.js), not the engine setting. */
      data: { model: engine === FAST_COVER_ENGINE ? engine : config.art.engine || "flux2", for: file, runId: runId ?? null },
    });
  }
  batch.noteStage(file, "cover", covers?.length ? "done" : "failed");
  push(jobs.snapshot());
  /* Second tagging pass, purely to embed the art.
   *
   * The first pass runs when the song lands, and at that moment no cover exists
   * — it has not even been queued. So a file tagged once carries its provenance
   * and no picture, which is why every export looked blank in other players.
   * Re-tagging here is the only point at which both halves exist.
   *
   * Best-effort by design: a failure must cost the artwork, never the audio. */
  if (!covers?.length) return;
  try {
    await embedCover(file, covers[0]);
  } catch (err) {
    console.error(`  cover embed failed for ${file}: ${err.message}`);
  }
});

/**
 * Re-tag a finished track so its cover travels inside the file.
 *
 * Rebuilds the same metadata the first pass wrote, from the sidecar, so the
 * second pass never drops a field the first one set.
 */
async function embedCover(file, coverName) {
  /* ⚠ A NATIVE YuE2 WAV CANNOT HOLD A PICTURE. RIFF INFO has no image field
   * (library-wav.js says so in its first line), so "embedding" the cover
   * rewrote a 30 MB WAV to add nothing — and on a song somebody was playing,
   * failed with EPERM and a warning on the console. The cover is already in
   * the sidecar; nothing is written here. */
  if (isNativeLibraryWav(file)) return { ok: true, cover: false, skipped: "native-wav" };
  const m = library.meta.get(file) || {};
  const meta = {
    title: m.title, caption: m.caption, lyrics: m.lyrics,
    seed: m.seed, mixSeed: m.mixSeed, steps: m.steps,
    cfg: m.cfg, shift: config.sampling.shift,
    model: m.model || "int8",
    ...(m.engine === 'ace-step15' ? { precision: m.acePrecision ?? null, dit: m.aceDit, lm: m.aceLm,
      trackChecksums: true, executionTarget: m.executionTarget } : {}),
    date: new Date(m.createdAt || Date.now()).toISOString().slice(0, 10),
    // The re-tag must not drop the marker or the record the first pass wrote.
    ...(await songProvMeta(file)),
    ...songCredit(file),
  };
  const res = await library.tagFile(file, meta, path.join(COVER_DIR, coverName));
  if (res?.cover) library.remember(file, { coverEmbedded: true });
  /* This pass rewrites every tag the first one wrote, so it also settles a
   * first pass that failed (tagPending). */
  if (res?.ok === true) library.remember(file, { taggedAt: Date.now(), tagPending: null });
  else if (res?.ok === false) console.error(`  cover embed for ${file} left the tags as they were: ${res.error || "no reason given"}`);
  return res;
}
art.on("stems", ({ file, stems }) => {
  if (stems?.length) library.remember(file, { stems });
  batch.noteStage(file, "stems", stems?.length ? "done" : "failed");
  push(jobs.snapshot());
});
/* An enhanced clip is a first-class clip: it lands in the same folder, shows in
 * the same grid, and carries provenance saying what it came from and what was
 * done. It is never written into a track's sidecar — the ORIGINAL is still that
 * track's clip, and quietly repointing it would make a non-destructive action
 * destructive at the one place it matters. */
/* A restyled clip is a NEW clip, never a replacement — same rule as an
 * enhancement. The original is what the timeline may already point at. */
/* When a clip was made, kept with its meta: the bin dated clips by the file's
 * time, so copying or restoring the library reset every date. */
const madeNow = (meta) => (meta && !meta.madeAt ? { ...meta, madeAt: Date.now() } : meta);
art.on("restyled", ({ clip, seconds, meta, runId }) => {
  if (clip && seconds) clipTimes.set(clip, seconds);
  if (clip && meta) clipMeta.set(clip, madeNow(meta));
  if (clip) {
    saveClipStore();
    // A restyle is a NEW ai-generated clip derived from an existing one.
    provNote("library", {
      actor: "system", type: "generate", asset: `clips/${clip}`,
      data: { model: meta?.engine || config.video.engine || null,
              derivedFrom: meta?.source ? `clips/${meta.source}` : null, op: "restyle",
              runId: runId ?? null },
    });
  }
  push(jobs.snapshot());
});
art.on("enhanced", ({ source, clip, seconds, meta, owner }) => {
  // An Overnight run's row is ticked here, not where the job was queued: the
  // stage is only done when the file exists.
  if (owner) batch.noteStage(owner, "enhance", clip ? "done" : "failed");
  if (clip && seconds) clipTimes.set(clip, seconds);
  if (clip && meta) clipMeta.set(clip, madeNow(meta));
  if (clip) {
    saveClipStore();
    /* Enhancement (interpolate/upscale) is algorithmic processing of an
     * existing clip, not fresh generation — an `edit` by the system. It never
     * promotes anything toward a human class (only user edits do). */
    provNote("library", {
      actor: "system", type: "edit", asset: `clips/${clip}`,
      data: { op: "enhance", derivedFrom: source ? `clips/${source}` : null },
    });
  }
  push(jobs.snapshot());
});
/* A standalone image has no track to be written against, so its provenance
 * lives in the same side-map that standalone clips use. */
art.on("cover", ({ file, covers, seed, imageOptions, durationMs, engine, checkpoint, runId }) => {
  if (!file.startsWith("image:") || !covers?.length) return;
  const prompt = pendingImagePrompt.get(file) || "";
  const actor = pendingImageActor.get(file) || "system";
  const wildOf = pendingImageWild.get(file) || null;
  /* ⚠ THE ROW SURVIVES, THE WORDS DO NOT. Dropping the whole row would make
   * a private picture an orphan in the gallery — no seed, no engine, no date,
   * and no way to tell it apart from a file somebody copied in by hand. Only
   * the prompt goes, and it says so, so the Images screen can explain an empty
   * prompt box rather than looking broken.
   *
   * The wildcard expansion goes with it: `template` and `promptChoices` are the
   * prompt in two pieces, and keeping them would rebuild it. */
  const isPrivate = pendingImagePrivate.get(file) === true;
  /* ⚠ A PROMPT HASH IS NOT A REDACTION. Measured on this app's own ledger,
   * 305 of 419 promptHash values were confirmed just by hashing candidate
   * prompts out of the picture sidecar — a prompt is low-entropy text, so a
   * bare sha256 of one is a lookup key. append() drops it for a private event
   * as well; this is simply the site that would otherwise compute it. */
  const ledgerPromptHash = prompt && !isPrivate ? `sha256:${prov.sha256hex(prompt)}` : null;
  for (const name of covers) {
    imageMeta.set(name, { ...(isPrivate ? { promptRedacted: true } : { prompt }), seed, at: Date.now(),
                          durationMs: durationMs ?? null, engine: engine || "flux2",
                          /* Which FILE, not just which engine. "checkpoint" names
                           * one of however many .safetensors the user has on the
                           * shelf, so without this the answer to "what made this?"
                           * is a category rather than a model. */
                          checkpoint: checkpoint ?? null,
                          /* imageOptions carries `safety` too: two booleans,
                           * never words, kept when private — what the minors
                           * rule knows this picture was made from
                           * (art.js, server/safety/lineage.js). */
                          ...(imageOptions || {}),
                          ...(isPrivate ? {} : (wildOf || {})) });
    // Generated-media registration: the image entered the library here.
    provNote("library", {
      actor, type: "generate", asset: `images/${name}`, private: isPrivate,
      /* ⚠ A PROMPT HASH IS NOT A REDACTION — measured, 305 of 419 were
       * confirmed by hashing candidates out of the sidecar. */
      data: { model: engine || "flux2", promptHash: ledgerPromptHash,
              /* ADDED beside `model`, never replacing it: existing ledger lines
               * and the provenance tests both read `model`, and a hash chain is
               * not a thing to rewrite the meaning of. For the checkpoint engine
               * this is the field that actually identifies the weights. */
              checkpoint: checkpoint ?? null,
              seed: seed ?? null,
              runId: runId ?? null,
              ...mossGenerationProvenance(engine, imageOptions),
              /* FAST DRAFT, said in the ledger as well as on the row: the same
               * model with Viggle's turbo LoRA on it. Only on a draft, so every
               * other line keeps the shape the chain already has. */
              ...(imageOptions?.draft ? { draft: true, lora: imageOptions.lora ?? null } : {}) },
    });
  }
  pendingImagePrompt.delete(file);
  pendingImagePrivate.delete(file);
  pendingImageActor.delete(file);
  pendingImageWild.delete(file);
  saveImageStore();
  push(jobs.snapshot());
});
/* A queued friend image is an errand until the ArtRunner says exactly how that
 * image attempt ended. An unanswered queue HTTP request is not an outcome. */
function noteCollabImageOutcome(file, outcome) {
  if (!imageIdFromArtFile(file)) return;
  void recordImageOutcome({ book, outDir: path.join(config.outputDir, "collab"), file, outcome })
    .catch((error) => console.error(`[collab image] Could not record terminal render state: ${error.message}`));
}
art.on("cover", ({ file, covers, durationMs }) => {
  const imageId = imageIdFromArtFile(file);
  if (imageId && covers?.includes(`${imageId}.png`))
    noteCollabImageOutcome(file, { type: "complete", cover: `${imageId}.png`, durationMs });
});
art.on("failed", ({ file, kind, cancelled, durationMs, runId }) => {
  if (kind === "cover") noteCollabImageOutcome(file, { type: "failed", cancelled: cancelled === true, durationMs });
  if (kind === "video") void recordVideoFailure({
    book, outDir: path.join(config.outputDir, "collab"), file, kind, cancelled, durationMs, runId,
  }).catch((error) => console.error(`[collab video] Could not record render failure: ${error.message}`));
});
/* A stage that failed is a stage that FINISHED, as far as the display goes.
 *
 * The runner's success events each tick their own row off; nothing ticked a row
 * off when the job threw, so a single exception left an Overnight run showing
 * "waiting" for the rest of its life. The one thing worse than a visible
 * failure is a row that never resolves, because it teaches people to ignore the
 * panel entirely. */
const STAGE_OF_KIND = { video: "video", enhance: "enhance", stems: "stems", lrc: "lrc", cover: "cover" };
art.on("failed", ({ file, kind, owner }) => {
  const stage = STAGE_OF_KIND[kind];
  if (!stage) return;
  // An enhance job is named after the clip; its row belongs to the song.
  const target = owner || file;
  if (String(target).startsWith("clip:") || String(target).startsWith("image:")) return;
  batch.noteStage(target, stage, "failed");
  /* Video failing takes enhancement down with it — there is no clip for it to
   * work on, so the row would otherwise wait on something that is not coming. */
  if (kind === "video") batch.noteStage(target, "enhance", "failed");
  push(jobs.snapshot());
});

art.on("clip", ({ file, clip, seconds, meta, runId }) => {
  // A standalone clip belongs to no track, so it must not be written into the
  // library sidecar — that would invent a `clip:v123` entry the library then
  // tries to find audio for. Its render time is kept separately, keyed by the
  // clip filename, so the gallery can show what it cost either way.
  /* ⚠ `clipRenderSeconds`, NOT `clipSeconds`.
   *
   * This number is how long the RENDER took. The clip's own duration lives at
   * `clipMeta.clipSeconds` — and the sidecar used to spell its render time
   * `clipSeconds` too, so the same key meant two different things in two
   * objects written on the same line. That confusion has already caused one
   * measured bug: the enhancement estimator read a 99-second render as 99
   * seconds of video, costed it at 2376 frames and ~51 GB, and refused a clip
   * that was actually five seconds long. */
  if (clip && !file.startsWith("clip:")) library.remember(file, { clip, clipRenderSeconds: seconds, clipMeta: meta });
  if (clip && seconds) clipTimes.set(clip, seconds);
  // Standalone clips have no library row, so their provenance lives here.
  if (clip && meta) clipMeta.set(clip, madeNow(meta));
  if (clip && (seconds || meta)) saveClipStore();
  const friendJob = /^clip:collab_(o_[0-9a-f]{12})$/.exec(String(file || ""));
  if (friendJob && clip) void (async () => {
    const dir = path.join(config.outputDir, "collab");
    const row = await book.findOrder({ outDir: dir, id: friendJob[1], side: "in" });
    if (!row || row.jobType !== "video" || !["queued", "rendering"].includes(row.state)
        || row.renderStatus === "complete") return;
    if (clip !== `collab_${friendJob[1]}.mp4`) {
      await book.transitionOrderState({ outDir: dir, id: friendJob[1], from: row.state, to: "failed",
        expected: { renderStatus: row.renderStatus },
        patch: { renderStatus: "wrong-output", renderFailedAt: Date.now(),
          renderRunMs: typeof seconds === "number" && Number.isFinite(seconds) && seconds >= 0 ? seconds * 1000 : null,
          renderRunId: runId ?? null,
          note: "The engine served a cached library clip rather than this order's own output; no return can be sealed." } });
      return;
    }
    const bytes = await readFile(path.join(CLIP_DIR, clip));
    await book.transitionOrderState({ outDir: dir, id: friendJob[1], from: row.state, to: row.state,
      expected: { renderStatus: row.renderStatus }, patch: {
      renderStatus: "complete", renderCompletedAt: Date.now(), renderClip: clip,
      renderSha256: createHash("sha256").update(bytes).digest("hex"), renderRunId: runId ?? null,
      /* `seconds` is ArtRunner's render clock, not request-to-finish queue time. */
      renderRunMs: typeof seconds === "number" && Number.isFinite(seconds) && seconds >= 0 ? seconds * 1000 : null,
    } });
  })().catch((error) => console.error(`[collab video] Could not record completed clip: ${error.message}`));
  // Generated-media registration: a rendered clip is ai-generated video.
  if (clip) {
    provNote("library", {
      actor: "system", type: "generate", asset: `clips/${clip}`,
      data: { model: meta?.engine || config.video.engine || null,
              for: file.startsWith("clip:") ? null : file,
              seed: meta?.seed ?? null,
              derivedFrom: meta?.videoControl?.source?.name ? `clips/${meta.videoControl.source.name}`
                : meta?.extendedFrom ? `clips/${meta.extendedFrom}` : null,
              videoControl: meta?.videoControl || null,
              op: meta?.extendedFrom ? "extend" : null,
              runId: runId ?? null },
    });
  }
  if (!file.startsWith("clip:")) batch.noteStage(file, "video", clip ? "done" : "failed");

  /* Chain the enhancement off the CLIP, not off the song.
   *
   * Every other post-stage takes the finished audio and can start the moment it
   * exists. This one takes a clip, so it can only be queued here — and only if
   * a clip was actually produced. */
  if (clip && batch.wantsStage(file, "enhance")) {
    // `file` travels with the job so the enhanced event can tick the run's row
    // off — the event itself only knows the clip it made, not the song it
    // ultimately belongs to.
    if (!queueEnhance(clip, meta, "overnight", null, file)) {
      batch.noteStage(file, "enhance", "failed");
    }
  }
  push(jobs.snapshot());
});

/* How long each clip took, keyed by its filename.
 *
 * In memory only: a render time is worth showing while you are looking at what
 * you just made, and not worth a schema for. Track-attached clips also record it
 * in the sidecar, which is the copy that survives a restart. */
/**
 * How much memory an enhancement may ask for.
 *
 * Every frame of an upscale is held at full size, so the peak is the batch
 * itself and no amount of VRAM tiling reduces it. A fixed number would be
 * calibrated to whatever machine wrote it — 24 GB is generous on 32 GB and
 * fatal on 16 — so it scales, leaving room for ComfyUI's resident weights, the
 * OS, and the browser this UI runs in.
 */
function enhanceLimitBytes() {
  /* Against what is FREE, not what the machine has: with the engine's
   * offloaded weights sitting in RAM a 32 GB machine had 1-3 GB free, the
   * 2x upscale of a 5 s clip asked for 12 GB, and two clips failed at the
   * enhance step (2026-09-19). os.freemem() on Windows is the available
   * figure, standby included. */
  return Math.max(4e9, Math.min(os.totalmem() * 0.55, os.freemem() * 0.85));
}

/* ── the provenance ledger (server/provenance.js) ──────────────────────────
 *
 * Capture seams in this file append events; a ledger failure is logged loudly
 * and never costs the media (same bargain tagging already makes). `provNote`
 * is the one wrapper so no seam hand-rolls its own .catch. */
const provNote = (scope, evt) =>
  prov.append(scope, evt).catch((err) =>
    console.error(`  [provenance] event lost (${evt?.type}/${evt?.asset}): ${err.message}`));

/* ⚠ EVERY REFUSAL UNDER THE MINORS RULE IS FILED, AND NOTHING OF WHAT WAS
 * ASKED. server/safety/refusal.js builds the event: type "refused", the code,
 * the door and a caller id, no prompt, no label, no hash. The engine door files
 * its own; this is the one listener for every other door (routes, the art
 * queue, collab orders and recipes, overnight plans, the Comfy Router, the
 * enhancer, MV control renders, the engine's own backstop). */
onRefusal((evt) => provNote("library", evt));

/**
 * The tagging meta's provenance fields for a library audio file: the pinned
 * Tier-1 marker inputs plus — when the user's embed toggle is on — the Tier-2
 * origin map and ledger chain head. tag_audio.py writes the marker no matter
 * what this returns; these fields only make it specific (class, generator)
 * and attach the rich record.
 */
async function songProvMeta(file, { generator = "MiniMax-Music3", cls } = {}) {
  const out = { tier2: config.provenance.embedRecord !== false };
  try {
    const s = await prov.summarize("library", file);
    const klass = cls || s.class || "ai-generated";
    const marker = prov.markerFor(klass, { model: s.model || generator, media: "audio" });
    out.digitalSourceType = marker.digitalSourceType;
    out.disclosure = marker.disclosure;
    out.generator = s.model || generator;
    if (out.tier2) {
      out.provenance = {
        originMap: {
          class: klass, model: s.model || generator,
          editsBy: s.editsBy, authoredBy: s.authoredBy, events: s.events,
        },
        chainHead: s.chainHead,
      };
    }
  } catch (err) {
    console.error(`  [provenance] summary failed for ${file}: ${err.message}`);
    if (cls) {
      const marker = prov.markerFor(cls, { model: generator, media: "audio" });
      out.digitalSourceType = marker.digitalSourceType;
      out.disclosure = marker.disclosure;
      out.generator = generator;
    }
  }
  return out;
}

/**
 * The two-tier embed payload for one library image (SPEC D3.1): the marker
 * always, the record only while the user's embed toggle is on. Class comes
 * from the ledger; images that predate it fall back to what imageMeta knows —
 * an engine means ai-generated, otherwise the honest `composite` ("parts may
 * be AI-generated; origin partially unrecorded") rather than a guess.
 */
async function imageProvenancePayload(name) {
  const m = imageMeta.get(name) || {};
  let cls = null, model = m.engine || null, summary = null, chainHead = null;
  try {
    const s = await prov.summarize("library", `images/${name}`);
    if (s.events > 0) {
      cls = s.class; model = s.model || model; chainHead = s.chainHead;
      summary = { class: s.class, model: s.model, editsBy: s.editsBy,
                  authoredBy: s.authoredBy, events: s.events };
    }
  } catch (err) {
    console.error(`  [provenance] image summary failed for ${name}: ${err.message}`);
  }
  if (!cls) cls = m.engine ? "ai-generated" : "composite";
  const marker = prov.markerFor(cls, { model, media: "image" });
  const record = config.provenance.embedRecord === false ? null : {
    prompt: m.prompt || undefined,
    seed: m.seed ?? undefined,
    model: model || undefined,
    editedFrom: m.editedFrom || m.cutoutFrom || m.upscaledFrom || undefined,
    originMap: summary || { class: cls, model, note: "pre-ledger item; class from the image store" },
    chainHead: chainHead || undefined,
  };
  return { cls, payload: { marker, record } };
}

/* Provenance for standalone images. The cover event reports which files it
 * wrote but not what was asked for, so the prompt is parked here between the
 * request and the result. */
/* ComfyUI stamps the graph it ran into the PNG's own tEXt chunk, so a picture
 * made before the checkpoint was ever recorded can still say what painted it —
 * read exactly, not inferred. Walks chunks and stops at IDAT: metadata precedes
 * the pixels, and there is no reason to pull megabytes of image data into
 * memory to find a text field. Returns null for anything that is not a PNG we
 * wrote, which includes every exported jpg/webp and every SVG. */
async function pngComfyGraph(file) {
  let buf;
  try { buf = await readFile(file); } catch { return null; }
  if (buf.length < 8 || buf.readUInt32BE(0) !== 0x89504e47) return null;
  let off = 8;
  while (off + 8 <= buf.length) {
    const len = buf.readUInt32BE(off);
    const type = buf.toString("ascii", off + 4, off + 8);
    if (type === "IDAT" || type === "IEND") break;
    if (type === "tEXt" && off + 8 + len <= buf.length) {
      const chunk = buf.subarray(off + 8, off + 8 + len);
      const nul = chunk.indexOf(0);
      if (nul > 0 && chunk.toString("latin1", 0, nul) === "prompt") {
        try { return JSON.parse(chunk.toString("utf8", nul + 1)); } catch { /* not ours */ }
      }
    }
    off += 12 + len;
  }
  return null;
}

/* CheckpointLoaderSimple is what every checkpoint graph in workflow.js loads
 * through; the prefix match also catches CheckpointLoader and the Config
 * variant, so a graph built by hand in ComfyUI and dropped into the library
 * reads back too. */
function modelFromGraph(graph) {
  if (!graph || typeof graph !== "object") return null;
  for (const node of Object.values(graph)) {
    const ct = typeof node?.class_type === "string" ? node.class_type : "";
    /* A user's own file. The prefix also catches CheckpointLoader and the
     * Config variant, so a graph built by hand in ComfyUI and dropped into the
     * library reads back too. */
    if (ct.startsWith("CheckpointLoader")) {
      const n = node.inputs?.ckpt_name;
      if (typeof n === "string" && n) return { engine: "checkpoint", checkpoint: n };
    }
    /* Everything this app ships. FLUX.2, Z-Image and Ideogram are DiTs loaded
     * as a bare UNet, which is why looking only for CheckpointLoader found
     * nothing on all of them. */
    if (ct === "UNETLoader" || ct === "UnetLoaderGGUF") {
      const e = engineFromModelFile(node.inputs?.unet_name);
      if (e) return { engine: e, checkpoint: null };
    }
  }
  return null;
}

/* Keyed by name+mtime, so replacing a file re-probes it and nothing else does. */
/* What has been rendered recently, so an overnight run with a forgotten fixed
 * seed makes different pictures instead of one picture two hundred times. In
 * memory on purpose: the question is only ever "did I just do this", and a
 * restart is a fine moment to stop caring. */
const imageDupGuard = createDuplicateGuard({ limit: 500 });

/* The character shelf. Beside the image store, because a persona is about the
 * pictures and travels with them. */
const personas = createPersonaStore(path.join(config.outputDir, "images", "_personas.json"));
/* A SAVED CHARACTER IN A CLIP (the Video screen's Keep my character, make_clip
 * `persona`): the row, {name, missing:true} for a name the shelf does not have
 * (the plan refuses it by name, reason "persona"), or null when none is named. */
async function clipPersona(name) {
  if (name === undefined || name === null || String(name).trim() === "") return null;
  return (await personas.get(String(name).trim())) || { name: String(name).trim(), missing: true };
}
/* The saved characters with pictures, for the Keep line's "pick X" hint. */
async function clipCharacters() {
  return (await personas.list()).filter((x) => x.refImages?.length).map((x) => ({ name: x.name, pictures: x.refImages.length }));
}
/* Templates worth keeping. Beside the personas for the same reason: both are
 * about making the next picture, and both are a few kilobytes of text. */
const promptShelf = createPromptStore(path.join(config.outputDir, "images", "_prompts.json"));

const ckptProbeCache = new Map();
async function probeShelfLora(file) {
  const info = await stat(file.full).catch(() => ({}));
  const key = `lora:${file.full}:${info.size ?? 0}:${info.mtimeMs ?? 0}`;
  let probe = ckptProbeCache.get(key);
  if (!probe) { probe = await probeModel(file.full); ckptProbeCache.set(key, probe); }
  return probe;
}

/* ⚠ A LineageMap, NOT A PLAIN Map (server/safety/lineage.js). Every row
 * written here gets its wordless minors fingerprint, `safety: {minor,
 * sexual}`, from its own words and from every file it names as its parent, so
 * the dozens of places below that write a derived picture (edit, upscale,
 * cutout, mask, sheet, composite, document, vector...) copy it forward without
 * each having to remember. Rows read back from disk go in with `load`. */
const libraryRows = (n) => [imageMeta.get(n), clipMeta.get(n)].filter(Boolean);
const imageMeta = new LineageMap(libraryRows);
const pendingImagePrompt = new Map();
/* WHO asked for the image — parked beside the prompt for the same reason, so
 * the ledger's generate event can carry the honest actor (user vs agent:*)
 * once the render lands minutes later. */
const pendingImageActor = new Map();
/* The template and the choices that expanded it. Without these a picture from
 * an overnight run can be admired and never made again — which is the whole
 * reason dynamic prompts record anything at all. */
const pendingImageWild = new Map();
/* Whether this render was asked for privately. Parked with the others for the
 * same reason: the request is gone by the time the file lands, and the seam
 * that writes the sidecar has no other way to know. */
const pendingImagePrivate = new Map();
const IMAGE_STORE = path.join(config.outputDir, "images", "_meta.json");
let imageStoreWriteTail = Promise.resolve();
function saveImageStore({ strict = false, mutate = null } = {}) {
  /* Serialize snapshots so an older background save cannot land after a
   * checked peer adoption and erase its rights/model record. The rename also
   * leaves either the old complete JSON or the new one after a process crash. */
  const job = imageStoreWriteTail.then(async () => {
    /* A strict caller installs its metadata while it owns this write queue.
     * On failure it rolls back before a later background save can snapshot
     * an image whose quarantine row is still unadopted. */
    const undo = typeof mutate === "function" ? mutate() : null;
    const tmp = `${IMAGE_STORE}.tmp-${process.pid}-${randomUUID()}`;
    try {
      await mkdir(path.dirname(IMAGE_STORE), { recursive: true });
      await writeFile(tmp, JSON.stringify(Object.fromEntries(imageMeta)), { flag: "wx" });
      await rename(tmp, IMAGE_STORE);
    } catch (error) {
      await unlink(tmp).catch(() => {});
      if (typeof undo === "function") undo();
      throw error;
    }
  });
  imageStoreWriteTail = job.catch(() => {});
  /* Ordinary generated art may still finish if the optional index is
   * unavailable. A peer image's signed rights record is required, so its
   * adoption asks for strict failure propagation below. */
  return strict ? job : imageStoreWriteTail;
}
try {
  const raw = JSON.parse(await readFile(IMAGE_STORE, "utf8"));
  for (const [k, v] of Object.entries(raw)) imageMeta.load(k, v);
} catch { /* none yet */ }

/* WHAT WAS ASKED FOR, and whether anyone checked (server/review.js).
 *
 * Kept beside the prompt because it is the same kind of fact: the prompt is
 * what was said, the checklist is what was MEANT, and until now only the first
 * survived the render. A picture with no entry here is unchecked, which is the
 * honest default — not "fine". */
const reviews = createReviewStore(path.join(config.outputDir, "images", "_reviews.json"));
const imageThumb = makeThumbnailer(config.python);

/** Saved Studio projects. Beside the media they reference, not in the browser. */
const PROJECT_DIR = path.join(config.outputDir, "projects");

const clipTimes = new Map();

/* What each clip was MADE from, keyed by filename.
 *
 * The point is reuse: a clip you liked is worth varying, and a timeline needs to
 * be able to re-roll one in place. Music has carried this since the start; clips
 * carried only a duration, which made every good one a dead end.
 *
 * In memory for standalone clips (they are not library rows); track-attached
 * ones also go into the sidecar, which is the copy that survives a restart. */
const clipMeta = new LineageMap(libraryRows);

/**
 * WHAT THE PICTURES A REQUEST HANDS OVER WERE MADE FROM, for the minors rule.
 *
 * A reference picture, an opening frame, the image being edited and the clip
 * being continued or restyled all reach the model as pixels, which no text
 * check can read. What this app CAN read is what each library file was made
 * from: its stored prompt (imageMeta, clipMeta) and its wordless fingerprint,
 * for it and for EVERY ancestor it names (an edit's `derivedFrom`, a sheet's
 * `sheetOf`, a composite's sources...), with no depth limit
 * (server/safety/lineage.js). The words go in as context and the fingerprints
 * as flags; both count on both sides exactly like the prompt, so "make her
 * nude" on a picture that was made as "a portrait of a child" is refused, on
 * the fifth edit as on the first, and on a private render that kept no words.
 * An upload has no history; that residual is stated in docs/SAFETY.md.
 * @returns {{ texts: string[], flags: object[] }}
 */
function lineage(values) {
  return lineageOf(values, libraryRows);
}

/** The words an MV project row carries (a cast member's description and sheet
 *  prompt, a plate prompt), for the rows named: what stands behind a
 *  <Picture n> in a scene sent to a friend. Context only; never sent. */
function mvRowWords(doc, names = []) {
  const rows = [...(doc?.characters || []), ...(doc?.backgrounds || []), ...(doc?.props || [])];
  const out = [];
  for (const n of new Set(names)) {
    const row = rows.find((r) => r?.name === n);
    for (const k of ["description", "sheetPrompt", "platePrompt"]) {
      if (typeof row?.[k] === "string" && row[k].trim()) out.push(row[k]);
    }
  }
  return out;
}

/** The library pictures an editor document is built from: every `src` its
 *  layers (and masks) name, read from the document shelf imgdoc.py keeps
 *  beside the images. A shelf this cannot read names nothing. */
async function documentSources(id) {
  try {
    const shelf = JSON.parse(await readFile(path.join(IMAGE_DIR, "_documents.json"), "utf8"));
    const doc = shelf?.documents?.[String(id)];
    const out = [];
    const visit = (v, d) => {
      if (d > 16 || !v || typeof v !== "object") return;
      if (Array.isArray(v)) { for (const x of v) visit(x, d + 1); return; }
      for (const [k, x] of Object.entries(v)) {
        if (k === "src" && typeof x === "string" && x.trim()) out.push(x);
        else visit(x, d + 1);
      }
    };
    visit(doc, 0);
    return out;
  } catch { return []; }
}

/**
 * Both of the above, on disk.
 *
 * Small enough to rewrite whole on every change, and written debounced because a
 * batch of ten clips would otherwise do ten writes in a second for no gain. Read
 * failures are silent on purpose: a corrupt or missing store should cost you the
 * provenance of old clips, never the ability to start the app.
 */
const CLIP_STORE = path.join(config.paths.appData, "clips.json");
const clipFavorites = createClipFavorites({ file:path.join(config.paths.appData,'clip-favorites.json'), clipDir:CLIP_DIR });
const clipFavoriteFlagRoute = createClipFavoriteFlagRoute({ favorites:clipFavorites, json, sameOriginLocalJson });
let clipStoreTimer = null;

async function loadClipStore() {
  try {
    const raw = JSON.parse(await readFile(CLIP_STORE, "utf8"));
    for (const [k, v] of Object.entries(raw.meta ?? {})) clipMeta.load(k, v);
    for (const [k, v] of Object.entries(raw.times ?? {})) clipTimes.set(k, v);
  } catch { /* first run, or unreadable — neither is worth failing over */ }
}

function saveClipStore() {
  clearTimeout(clipStoreTimer);
  clipStoreTimer = setTimeout(() => {
    writeFile(CLIP_STORE, JSON.stringify({
      meta: Object.fromEntries(clipMeta),
      times: Object.fromEntries(clipTimes),
    }, null, 2), "utf8").catch(() => {});
  }, 400);
}
art.on("lrc", ({ file, lrc, wordLrc, confidence, lines }) => {
  // `confidence` is the share of words timed by measurement rather than
  // interpolation. Stored so the UI can be honest about the word-level file
  // instead of presenting every alignment as equally trustworthy.
  library.remember(file, { lrc, wordLrc, lrcConfidence: confidence, lrcLines: lines });
  batch.noteStage(file, "lrc", lrc ? "done" : "failed");
  push(jobs.snapshot());
});
art.on("update", () => {
  // The tail of an overnight pipeline finishing is the moment the sleep lock
  // can finally be dropped.
  batch.checkAwake();
  push(jobs.snapshot());
});

// Optional model weights. Nothing here downloads on its own — the catalogue
// reports what is missing and how large it is, and the user presses a button.
const models = new ModelManager();

/* ── what the models are costing on disk ──────────────────────────────────
 *
 * The rail shows VRAM and RAM; disk is the third thing that runs out, and it
 * is the one that runs out QUIETLY — a download stops, and nothing on the
 * screen had been counting.
 *
 * ⚠ CACHED FOR A MINUTE, and that is not an optimisation. /api/status is
 * polled every few seconds and models.status() stats every file in a
 * 45-capability catalogue; doing that per poll would put hundreds of syscalls
 * a minute behind a number that changes when somebody downloads a model. The
 * Models screen recomputes it directly, so a fresh download is never more than
 * a minute from being counted here and is immediate there.
 */
let diskMark = { at: 0, value: null };
async function modelsDisk() {
  if (Date.now() - diskMark.at < 60000) return diskMark.value;
  diskMark.at = Date.now();
  try {
    const [cat, free] = await Promise.all([models.status(), diskFree()]);
    /* Installed means present AND the right size, which is the same test the
     * Models screen shows a tick for: a half-finished download is not storage
     * this app is using on purpose. */
    /* ⚠ DEDUPLICATED BY PATH. Several capabilities share a file — three rows
     * name the same Qwen3-4B encoder — and counting per capability would quote
     * storage that is not being used twice. A partially downloaded file counts
     * for what is actually on the disk (`have`), because that is the question. */
    const seen = new Map();
    for (const cap of cat || []) {
      for (const f of cap.files || []) {
        if (!f.dest || seen.has(f.dest)) continue;
        seen.set(f.dest, f.present ? (Number(f.bytes) || 0) : (Number(f.have) || 0));
      }
    }
    let bytes = 0, files = 0;
    for (const n of seen.values()) { if (n > 0) { bytes += n; files += 1; } }
    diskMark.value = { modelBytes: bytes, modelFiles: files,
      freeBytes: free?.freeBytes ?? null, totalBytes: free?.totalBytes ?? null };
  } catch { diskMark.value = null; }
  return diskMark.value;
}
const ggufSetup = new GgufSetup();
models.on("update", () => push(jobs.snapshot()));
/* EVERY VIDEO FILE IS LOOKED FOR AT START, AND AGAIN WHENEVER A VIDEO ROW
 * LANDS OR GOES (setF, from a tester's report). config.js picks the file names
 * each video graph loads (H3's DiT, encoder and VAEs, the reference DiT,
 * FastH3's, LTX's VAE, the speed-ups) when it loads, and only the speed-ups
 * were picked again. A Studio started before its H3 download finished kept
 * the names chosen on an empty disk, so the Models screen said "installed"
 * and the Video screen refused with "Get MiniMax H3 (0.0 GB)" until a restart.
 * Now:
 *   - "ready": a download finished. Any video row (models.js isVideoRow: H3,
 *     its references row, LTX, FastH3 and the rows on them, the speed-ups
 *     among them) picks every file again;
 *   - "changed": a status() found a row's files came or went without a
 *     download (a copy by hand, a stand-in, a file deleted);
 *   - and the doors that refuse for missing video files look once more first
 *     (videoReadyFresh, the video gate).
 * refreshVideoPicks() is the one function, on every card. /api/status reads
 * the picks on every poll, so the page has the new state at its next one. */
refreshVideoPicks();
models.on("ready", (id) => {
  if (isVideoRow(id)) refreshVideoPicks();
});
models.on("changed", (ids) => {
  if (ids.some((id) => isVideoRow(id))) refreshVideoPicks();
});
/* The first look, which "changed" compares the next ones with. */
models.status().catch(() => {});

/** videoReady(), looked for again once before a door refuses (setF): a file
 *  that landed or was copied in while Studio ran is found here too. */
function videoReadyFresh(engine) {
  const r = videoReady(engine);
  if (r.ready) return r;
  refreshVideoPicks();
  return videoReady(engine);
}

/**
 * MAY A CLIP BE RENDERED — and if so, on WHICH engine.
 *
 * Both video entry points asked this and both answered it wrong in the same
 * way: they looked up the capability for `config.video.engine` and, when its
 * weights were absent, told the user to "open the Models screen". On the
 * shipped default that named LTX 2.5, whose repo is gated — so the Models
 * screen had no button, and the instruction was a dead end. See
 * resolveVideoEngine() in workflow.js for the whole shape of that bug.
 *
 * One gate now, for both, and it returns the RESOLVED engine rather than the
 * configured one. Which matters beyond the error text: on a machine holding H3
 * while the setting says LTX, the old code refused a render the machine could
 * perfectly well do. Now it renders, on H3, and says which.
 *
 * The refusal it does produce carries a capability id that the Models screen
 * has an actual button for, plus the licence acknowledgement that button will
 * demand — a suggestion that bounces at the downloader is not a fix either.
 *
 * IT NEVER CONTRADICTS THE MODELS SCREEN (setF, from a tester's report). The
 * Models screen listed H3 as installed while this refused with "Get MiniMax
 * H3 (0.0 GB)": config.js still held the file names it picked before the
 * download finished, and "0.0" is a string, so it was printed.
 *   1. Before refusing it has config.js look at the disk again
 *      (refreshVideoPicks) and asks once more. That alone renders the
 *      tester's case, and a file copied in by hand. Before rendering on
 *      ANOTHER engine than the chosen one too: an H3 copied in by hand under
 *      a build name config.js had not picked yet, beside FastH3, read "H3
 *      missing, FastH3 here", so the clip went to FastH3 until the next look.
 *   2. If an engine's Models row still reads complete while the renderer
 *      cannot find its files, the refusal names each file, why it did not
 *      count and the path it was looked for at, and offers no download:
 *      `recheck` instead of `needsModel`, so the page's Fix looks again
 *      rather than opening a window whose row says "Installed".
 *   3. A download it does offer is never "0.0 GB": what is left is said in MB
 *      under 0.05 GB (downloadSize), and not at all when nothing is. It is
 *      the chosen engine's own row where Studio can fetch it (FastH3), not
 *      always H3's.
 */
function downloadSize(bytes) {
  const n = Math.max(0, Number(bytes) || 0);
  return n >= 5e7 ? `${(n / 1e9).toFixed(1)} GB` : `${Math.max(1, Math.round(n / 1e6))} MB`;
}
async function videoWeightsGate() {
  let resolution = resolveVideoEngine();
  if (resolution.ready && !resolution.substituted) return { engine: resolution.key, resolution };
  refreshVideoPicks();
  resolution = resolveVideoEngine();
  if (resolution.ready) return { engine: resolution.key, resolution };

  const cat = await models.status();
  /* status() may have found files that came since (models "changed" picks
   * again), so ask once more before reading the rows against it. */
  resolution = resolveVideoEngine();
  if (resolution.ready) return { engine: resolution.key, resolution };
  const rowOf = (k) => cat.find((c) => c.id === MODEL_TO_CAPABILITY[k]) || null;
  const stuck = [resolution.configured, resolution.get?.engine, ...Object.keys(resolution.present || {})]
    .find((k) => k && rowOf(k)?.ready && !resolution.present?.[k]);
  if (stuck) {
    const label = config.video.engines[stuck]?.label || stuck;
    const files = videoReady(stuck).files || [];
    const words = { missing: "was not found at", empty: "is empty (0 bytes) at" };
    const said = files.map((f) => `${f.standIn ? `${f.standIn} (standing in for ${f.name})` : f.name} `
      + `${words[f.reason] || `could not be read ${String(f.reason).replace(/^unreadable /, "")} at`} ${f.path}`);
    return {
      error: {
        error: `The Models screen lists ${label} as installed, but Studio cannot open `
          + `${files.length === 1 ? "one of its files" : `${files.length} of its files`}: ${said.join("; ")}. `
          + `Studio looked at the disk again just now. Put ${files.length === 1 ? "the file" : "them"} back there, then press Fix to look again; nothing needs downloading.`,
        reason: "weights-unreadable",
        needsModel: null,
        recheck: { engine: stuck, label, capabilityId: MODEL_TO_CAPABILITY[stuck] || null, files },
        alsoGated: resolution.alsoGated || [],
        configuredEngine: resolution.configured,
      },
    };
  }
  /* The chosen engine's own row where Studio can fetch it (a FastH3 choice
   * gets FastH3's row), else the engine resolveVideoEngine names. */
  const ownRow = rowOf(resolution.configured);
  const want = ownRow && !ownRow.gated && !ownRow.ready
    ? { engine: resolution.configured, capabilityId: ownRow.id, label: config.video.engines[resolution.configured]?.label || ownRow.label,
      region: ownRow.region || null }
    : resolution.get;
  const cap = want ? cat.find((c) => c.id === want.capabilityId) : null;
  const left = cap ? Math.max(0, cap.totalBytes - cap.haveBytes) : 0;

  return {
    error: {
      error: want
        ? `No video weights on this machine yet. Get ${want.label}`
          + (left > 0 ? ` (${downloadSize(left)})` : "")
          + " from the Models screen — it is the video engine Studio can download for you."
          + (want.region ? ` Its licence grants no rights inside ${want.region.excluded.join(", ")}; the download asks you to confirm first.` : "")
        : `${resolution.label} is not downloaded yet. Open the Models screen.`,
      /* Named so the page can scroll to the row and press the button rather
       * than leaving the reader to find it among seventeen. */
      needsModel: want ? want.capabilityId : null,
      needsRegionAck: !!want?.region,
      region: want?.region || null,
      /* The gated engine, mentioned but never prescribed. Somebody who wants
       * the faster one should be able to find the hand-fetch; nobody should be
       * pointed at it by a refusal. */
      alsoGated: resolution.alsoGated || [],
      configuredEngine: resolution.configured,
    },
  };
}

/**
 * Which python packages the optional features need.
 *
 * Checked against the SYSTEM python, not the ComfyUI venv: faster-whisper and
 * demucs are separate tools that happen to need torch, and installing them into
 * the engine's environment risks moving the torch build the engine depends on —
 * which on this stack is the difference between fused CUDA kernels and a
 * silently 5x slower app.
 */
/* ⚠ NO SECOND COPY OF THE STEMS PYTHON. A constant here used to hold the
 * Python310 default, and the Models screen named it as "the python" even after
 * Settings (or AIPLAY_SYS_PYTHON) had chosen another: config.systemPython is
 * the interpreter art.js spawns, so it is the one probed and the one named. */
let packageCache = null;
// Each package is probed in the interpreter that RUNS it, or the answer is about
// nothing: demucs runs from config.systemPython (art.js), faster_whisper from
// config.lyrics.python (art.js), and those may differ from each other. The
// Models screen once reported faster_whisper present in an
// interpreter that never launches it. `probed` says which python answered.
//
// BOTH modules lrc.py imports, in the lyrics interpreter. Probing only
// faster_whisper badged timed lyrics Ready in a fresh venv where every run then
// died on "No module named 'stable_whisper'" (measured 2026-09-23). The list is
// written out here because welcome/catalogue_test.js reads these literals; it
// must equal the catalogue's `needsModules` for "lyrics", which lrc_test.js pins.
const PACKAGE_PROBES = () => {
  const sys = config.systemPython;
  const groups = new Map();
  const add = (py, m) => groups.set(py, [...(groups.get(py) || []), m]);
  for (const m of ["demucs", "torch", "av", "numpy"]) add(sys, m);
  for (const m of ["faster_whisper", "stable_whisper"]) add(config.lyrics?.python || sys, m);
  return [...groups.entries()];
};
/** What POST /api/lyrics "python" probes: the catalogue's list, the one the
 *  Models row reads, so Settings and that row cannot disagree. */
const LYRICS_MODULES = modulesOf(CATALOG.find((c) => c.id === "lyrics") || {});
function probeOne(py, mods, timeoutMs = 20_000) {
  return new Promise((resolve) => {
    const proc = spawn(py, ["-c",
      `import importlib.util as u,json;print(json.dumps({m:u.find_spec(m) is not None for m in ${JSON.stringify(mods)}}))`],
      { windowsHide: true });
    // find_spec imports nothing, so a real python answers in well under a
    // second; one that hangs (a stalled disk, a wrapper waiting on input) must
    // not hold the route or the Models screen open. It reads as "not found".
    const timer = setTimeout(() => { try { proc.kill(); } catch { /* gone */ } resolve({}); }, timeoutMs);
    let so = "";
    proc.stdout.on("data", (d) => (so += d));
    proc.on("exit", () => { clearTimeout(timer); try { resolve(JSON.parse(so)); } catch { resolve({}); } });
    proc.on("error", () => { clearTimeout(timer); resolve({}); });
  });
}
let probedBy = {};
async function pythonPackages() {
  if (config.musicOnly || config.cloudOnly || config.remoteOnly) return {};
  if (packageCache && Date.now() - packageCache.at < 30_000) return packageCache.value;
  const value = {};
  const by = {};
  for (const [py, mods] of PACKAGE_PROBES()) {
    const got = await probeOne(py, mods).catch(() => ({}));
    for (const m of mods) { value[m] = !!got[m]; by[m] = py; }
  }
  probedBy = by;
  packageCache = { at: Date.now(), value };
  return value;
}

// When a job finishes: stamp provenance into the file and record what the file
// cannot say. `renderSeconds` is how long it took to make; `durationSeconds` is
// how long the music is — two different numbers that were previously conflated.
const tagged = new Set();
// A render's bytes are stable only after its library tags have been written.
const filedMusicJobs = new Set();
/* EVERY SONG'S OUTCOME, IN STUDIO'S OWN CONSOLE.
 *
 * The console is what the launcher's Log shows, and until this listener it
 * said nothing at all about songs: a render that failed after it was queued,
 * or "finished" without writing anything new, left its only trace in the page's
 * job object and the ledger. One line per state change, for every engine,
 * because the runner's many exits (socket error, ComfyUI rejection, watchdog,
 * native driver) all end in the same `update` event. */
const jobSeen = new Map();
jobs.on("update", (snap) => {
  for (const j of [snap.current, ...(snap.history || []).slice(0, 10)]) {
    if (!j || jobSeen.get(j.id) === j.state) continue;
    jobSeen.set(j.id, j.state);
    const name = `"${j.title || "Untitled"}"`;
    if (j.state === "running") {
      // ASCII separators: a legacy cmd console on a non-UTF-8 codepage renders "·" as "Â·".
      console.log(`  [music] started ${name} | ${j.engine || "minimax-music3"} | seed ${j.seed}`);
    } else if (j.state === "done" && j.cached) {
      console.warn(`  [music] WARNING nothing new rendered for ${name}: identical to an earlier take, `
        + `served from ComfyUI's cache (${j.file}). Change the seed for a new song.`);
    } else if (j.state === "done" && !j.file) {
      console.warn(`  [music] WARNING ${name} finished but no audio file was found in the output folder.`);
    } else if (j.state === "done") {
      console.log(`  [music] done ${name} -> ${j.file} in ${j.durationSeconds ?? "?"} s`);
    } else if (j.state === "failed") {
      console.error(`  [music] FAILED ${name}: ${j.error || "no reason was given"}`);
    } else if (j.state === "cancelled") {
      console.log(`  [music] cancelled ${name}`);
    }
  }
});

jobs.on("update", async (snap) => {
  const h = snap.history[0];
  /* A cache hit is not a new song: filing it would add a second library row
   * for a file that already has one. */
  if (!h || h.state !== "done" || !h.file || h.cached || tagged.has(h.file)) return;
  tagged.add(h.file);

  const job = jobs.history.find((j) => j.file === h.file) || {};
  /* Which engine made it decides the model name on every row below — the
   * ledger's, the library's and the file's tags. The two carry different
   * rights classes, so a wrong name here is a wrong licence, not a typo. */
  const isGguf = job.engine === "yue2-gguf";
  const isYue = job.engine === "yue2" || isGguf;
  /* The same YuE2 3B weights through ComfyUI's nodes: filed under the same
   * model name (and so the same CC BY-NC rights row), with its own params. */
  const isYueComfy = job.engine === "yue2-comfy";
  /* ⚠ "yue2", NOT "YuE2-3B". provenance.js stampRights() resolves the rights
   * of a generate row through models.js MODEL_TO_CAPABILITY, keyed by the
   * lowercase name the renderer writes as data.model — and the renderer
   * (yue.js YUE_MODEL) writes "yue2". The first version of this line wrote
   * the human name, which mapped to nothing, so the first Create-made song
   * (aiplay_yue2_439df5cf.flac) carries a rights row reading `unknown` in an
   * append-only ledger. The Library badge keeps its own "YuE2 3B" below. */
  const isAce = job.engine === "ace-step15";
  const modelName = isAce ? "ace-step15" : isGguf ? "yue2-gguf" : (isYue || isYueComfy) ? YUE_MODEL : "MiniMax-Music3";

  /* A YuE2 render lands its SCORE too: the run folder is adopted into the
   * score store by its receipt (the version the ♪ badge on the row links to)
   * and engraved, so the sheet exists before anyone clicks. Rendered from a
   * draft in the panel, the new version hangs off that draft as its parent;
   * otherwise a score is created under the song's title. Failure here loses
   * the sheet, never the song — the audio is already filed by the runner. */
  let score = null;
  if ((job.engine === "yue2" && job.yue?.dir) || (isYueComfy && job.yueComfyScore?.abc)) {
    try {
      let slug = job.scoreSlug || null;
      /* The parent is kept only when it still exists in the score it was
       * loaded from; a slug that no longer resolves gets a fresh score and NO
       * parent, because adoptVersion refuses a parent it cannot find and the
       * refusal would lose the sheet for a lineage claim nobody can check. */
      const loaded = slug ? await readScoreDoc(slug).catch(() => null) : null;
      if (slug && !loaded) slug = null;
      if (!slug) slug = (await createScore(h.title || job.title || "Untitled")).slug;
      const parent = loaded && job.scoreVersion && findVersion(loaded, job.scoreVersion) ? job.scoreVersion : null;
      const by = prov.normalizeActor(job.actor);
      const adopted = isYueComfy ? await adoptComfyVersion(slug, {
        abc: job.yueComfyScore.abc, file: h.file, promptId: job.promptId,
        audioSeconds: job.audioSeconds ?? null, checkpoint: job.yue2Checkpoint || null,
        request: { style: job.caption || "", lyrics: job.lyrics || "", cot: job.cot || "full", seed: job.seed,
          sampling: yue2ComfySamplingReceipt(job).audio, planSampling: job.planSampling || null,
          narSteps: job.narSteps || 32,
          lora: job.lora || null, loraStrength: job.lora ? (job.loraStrength ?? 1) : null,
          loraClip: job.loraClip || null, loraClipStrength: job.loraClip ? (job.loraClipStrength ?? 1) : null },
        by, parent, note: "Rendered through ComfyUI; notation timing is approximate",
      }) : await adoptVersion(slug, {
        dir: job.yue.dir, by, parent,
        note: `rendered from Create — ${job.rung?.label || "Standard"} configuration`
          + (job.quantization === "fp8" ? ", 8-bit AR" : "")
          + (job.narSteps === 16 ? ", 16 solver steps" : ""),
      });
      score = { slug, version: adopted.id };
    } catch (err) {
      const why = String(err?.message || err).slice(0, 300);
      job.scoreWarning = `Sheet music could not be saved. ${why}`;
      console.error(`  [score] ${h.file}: the run was not adopted — ${why}`);
      library.remember(h.file, { scoreWarning: job.scoreWarning });
      await library.save().catch(saveErr => console.error(`  [score] ${h.file}: warning not saved — ${saveErr.message}`));
    }
  }
  /* The sheet is engraved AFTER the song is filed (see the end of this
   * handler): engraving runs Edge twice with a minute's timeout each, and a
   * hang in that window used to leave the song with no sidecar row and no
   * ledger rows for up to two minutes — the song is the thing that must not
   * be lost, the sheet can be engraved again from the ⋯ menu. */

  // An extension arrives as its own file containing only the new section. Splice
  // it onto the original at the resume point so the user gets one whole song.
  // Both source files are kept: the original is untouched, so a bad extension
  // costs nothing but disk.
  if (job.extendedFrom) {
    try {
      /* A YuE2 continuation is a WHOLE song (the kept part re-rendered by the
       * NAR, then the new material), so only its tail past the seam is taken;
       * a MiniMax extension file holds the new section alone. */
      const isYueExt = job.engine === "yue2";
      const at = isYueExt ? (job.fromSeconds || 0) : (job.resumeFrames || 0) / 25;
      /* A replaced section: the new material fills [at, replaceTo) and the
       * original returns after it. The result is a mix — it carries no
       * trajectory and no run folder, so it is not offered for extension. */
      if (Number.isFinite(job.replaceTo)) {
        const result = await finishReplacement({ job, receipt: h, library, store: auditions, modelName,
          append: event => prov.append("library", event), hashFile: file => audioHash(path.join(config.outputDir, file)) });
        if (result.state === "ready") console.log(`  section replaced ${at.toFixed(1)}s–${job.replaceTo.toFixed(1)}s -> ${result.file}`);
        else console.warn(`  replace failed; the new render is kept as ${h.file}: ${result.error}`);
        return;
      }
      const joined = await library.joinExtension(job.extendedFrom, h.file, at, { from: isYueExt ? at : 0 });
      if (joined) {
        // Splice the trajectories too, or a second extension would resume from
        // the last section alone and forget the song it belongs to. A YuE2
        // continuation's run folder already holds the whole performance.
        const priorCodes = isYueExt ? null : library.meta.get(job.extendedFrom)?.codes;
        const chained = isYueExt ? null : await library.spliceTrajectory(
          priorCodes, h.codes, job.resumeFrames || 0);
        library.remember(joined, {
          title: h.title, seed: h.seed, caption: job.caption, lyrics: job.lyrics,
          model: job.model, steps: h.steps,
          codes: chained || h.codes,
          ...(isYueExt ? {
            engine: "yue2", yueDir: job.yue?.dir ?? null, cot: job.cot || "full",
            quantization: job.quantization || "none",
            rights: songRights({ engine: "yue2", tokenized: job.tokenized || null }).label,
            /* A continued RECORDING was read through the real-audio tokenizer
             * (not for sale); songRights() finds that by this marker. */
            ...(job.tokenized ? { tokenized: job.tokenized } : {}),
          } : {}),
          extendedFrom: job.extendedFrom,
          // WHERE the model rejoined, so this take's own new material can later
          // be isolated. Without it a merge cannot tell which part of a branch is
          // new, and every branch would drag a copy of the parent along with it.
          joinedAt: at,
          createdAt: Date.now(),
        });
        console.log(`  extension joined at ${at.toFixed(1)}s -> ${joined}`
          + (chained ? " (trajectory chained)" : " (trajectory NOT chained)"));
        // The joined file is a new library asset assembled from two renders.
        provNote("library", {
          actor: prov.normalizeActor(job.actor), type: "generate", asset: joined,
          /* `runId` is the EXTENSION's render, which is the only one that
            * happened here — the join itself is a splice on disk, not a
            * render. Saying so beats leaving the field out. */
          /* The engine that rendered the new part: this said MiniMax-Music3
           * for a YuE2 continuation too, so the ledger stamped a YuE2 join
           * with MiniMax's rights. A tokenized recording's join says so. */
          data: { model: modelName, modelVersion: isYueExt ? "3B" : (job.model || "int8"),
                  op: "extend-join", extendedFrom: job.extendedFrom, joinedAt: at,
                  runId: job.runId ?? null,
                  ...songOutputRights({ engine: job.engine, tokenized: job.tokenized }) },
        });
      }
    } catch (err) {
      console.error(`  join failed (both parts kept): ${err.message}`);
    }
  }

  /* ── the ledger: this is where a generated song is REGISTERED, so this is
   * where its provenance events land (SPEC D1.2, R6.1). The actor was stamped
   * at the API boundary when the job was enqueued: "user" for the Create
   * form, "agent:<name>" for MCP, "system" when nothing attributable asked
   * (overnight batches, watchdog regens). Typed lyrics are a human-authored
   * contribution ONLY when a human typed them — an agent's lyrics are
   * recorded under the agent's own name, which is the entire point. */
  {
    const actor = prov.normalizeActor(job.actor);
    if ((job.lyrics || "").trim() && !h.instrumental) {
      provNote("library", {
        actor, type: "author_text", asset: h.file,
        data: { field: "lyrics", chars: job.lyrics.length,
                textHash: `sha256:${prov.sha256hex(job.lyrics)}` },
      });
    }
    provNote("library", {
      actor, type: "generate", asset: h.file,
      data: {
        model: modelName, modelVersion: isAce ? job.acePrecision ?? null : (isYue || isYueComfy) ? "3B" : (job.model || "int8"),
        promptHash: `sha256:${prov.sha256hex(`${job.caption || ""}\n${job.lyrics || ""}`)}`,
        seed: h.seed, mixSeed: h.mixSeed ?? null,
        /* The parameters that changed WHICH ARITHMETIC made the song: for
         * YuE2 the chain-of-thought mode, the guidance, the rung and the
         * precision, all of which the door's own ledger row (song/<runId>)
         * carries in full — this is the join to it. */
        params: isAce
          ? { runtime: "comfy", dit: job.aceDit, lm: job.aceLm, precision: job.acePrecision ?? null, bpm: job.bpm, keyscale: job.keyscale,
              timesignature: job.timesignature, metaFrom: job.aceMetaFrom || null, language: job.language,
              steps: job.aceSteps ?? null, cfg: job.aceCfg ?? null, planner: !!job.aceCodes,
              plannerTemperature: job.acePlanTemp ?? null, hardwareReference: job.aceHardwareEvidenceId || null,
              lora: job.lora || null, loraStrength: job.lora ? (job.loraStrength ?? 1) : null,
              cover: job.aceCover || null, seconds: job.maxDuration ?? null }
          : isGguf
          ? { runtime: "audiocpp", precision: job.quantization || "q4_0", cot: job.cot, narSteps: job.narSteps || 32,
              cfgScale: job.cfgScale ?? null, runId: job.yueGguf?.runId ?? null,
              scoreSupplied: !!job.abc }
          : isYueComfy
          ? { runtime: "comfy", checkpoint: job.yue2Checkpoint || null, cot: job.cot || "full",
              scoreSupplied: !!job.abc, sampling: job.sampling || null, planSampling: job.planSampling || null,
              /* Preserve the supplied-score lineage beside the exact score
               * captured from this completed prompt. */
              scoreFrom: job.scoreSlug ? (job.scoreVersion ? `${job.scoreSlug}/${job.scoreVersion}` : job.scoreSlug) : null,
              score: score ? `${score.slug}/${score.version}` : null,
              narSteps: job.narSteps || 32, maxDuration: job.maxDuration ?? null,
              lora: job.lora || null, loraStrength: job.lora ? (job.loraStrength ?? 1) : null }
          : isYue
          ? { cot: job.cot, cfgScale: job.cfgScale ?? null, rung: job.rung?.id ?? null,
              offloadAr: !!job.rung?.offloadAr, queryChunk: job.rung?.queryChunk ?? 0,
              quantization: job.quantization || "none", scoreSupplied: !!job.abc,
              narSteps: job.narSteps || 32, maxTokensAsked: job.maxTokens || null,
              score: score ? `${score.slug}/${score.version}` : null }
          : { steps: h.steps, cfg: job.cfg, shift: config.sampling.shift },
        reroll: !!h.reroll, extendedFrom: job.extendedFrom || null,
        ...(job.musicInput ? { musicInput: job.musicInput } : {}),
        instrumental: !!h.instrumental,
        /* Null on an API render, which is honest: that song was made on
         * somebody else's hardware and there is no local engine record of it.
         * A local render's runId leads to the graph, both cfgs, the model
         * files and the wall time. */
        runId: job.runId ?? null,
        /* Stricter than the model when an add-on made it so (a Mothersuperior
         * LoRA, the tokenizer): the ledger and the library row then agree. */
        ...songOutputRights({ engine: job.engine || "minimax-music3", lora: job.lora, loraClip: job.loraClip, tokenized: job.tokenized }),
      },
    });
  }

  const comparisonSampling = isYueComfy
    ? yue2ComfySamplingReceipt({ sampling: job.sampling, planSampling: job.planSampling, cot: job.cot, abc: job.abc })
    : null;
  library.remember(h.file, {
    title: h.title, seed: h.seed, mixSeed: isYueComfy ? (h.mixSeed ?? h.seed) : h.mixSeed,
    /* The Library's model column and its "YuE2 3B" badge read `model`; the
     * MiniMax value is a precision (int8/fp16/fp32) because that engine has
     * one weight file per precision. YuE2's 32 is the NAR's ODE step count,
     * the number the vendor's own protocol fixes. */
    steps: isAce ? job.aceSteps : (isYue || isYueComfy) ? (job.narSteps || 32) : h.steps,
    cfg: isAce ? job.aceCfg : isYue ? (job.cfgScale ?? null) : isYueComfy ? 1 : job.cfg,
    model: isGguf ? (job.quantization === "q8_0" ? "YuE2 GGUF Q8" : "YuE2 GGUF Q4")
      : isYueComfy ? `${job.yue2Model || "YuE2"} (ComfyUI)` : isYue ? "YuE2 3B"
      : isAce ? `ACE-Step 1.5 ${aceBuildName(job.aceDit)}`
      : job.viaApi ? "MiniMax Music 3 (API)" : job.model,
    ...(job.viaApi ? { viaApi: true, costUsd: job.costUsd ?? null } : {}),
    engine: job.engine || "minimax-music3",
    executionTarget: job.remote ? 'runpod' : job.viaApi ? 'api' : 'local',
    ...(isGguf ? {
      warnings: job.warnings || [], generationLimits: job.generationLimits ?? null,
    } : {}),
    ...(isYue ? {
      cot: job.cot || "full", quantization: job.quantization || "none",
      rung: job.rung?.id ?? null,
      // The run folder: the whole performance, which is what Extend replays.
      yueDir: job.yue?.dir ?? null,
      ...(job.artifactReplay ? { artifactReplay: job.yue?.artifactReplay || null,
        artifactSource: job.artifactSource, artifactSourceRunId: job.artifactSourceRunId } : {}),
      scoreSlug: score?.slug ?? null, scoreVersion: score?.version ?? null,
      durationSeconds: Number.isFinite(job.audioSeconds) ? Math.round(job.audioSeconds) : undefined,
      /* The words at write time, from the catalogue (models.js songRights);
       * library rows recompute them, so a later change still reaches this song. */
      rights: songRights({ engine: job.engine, tokenized: job.tokenized || null }).label,
    } : {}),
    ...(isAce ? {
      aceDit: job.aceDit || null, acePrecision: job.acePrecision ?? null, bpm: job.bpm, keyscale: job.keyscale, timesignature: job.timesignature,
      aceLm: job.aceLm, aceCodes: job.aceCodes, acePlanTemp: job.acePlanTemp, maxDuration: job.maxDuration,
      aceHardwareEvidenceId: job.aceHardwareEvidenceId || null,
      language: job.language, lora: job.lora || null, loraStrength: job.lora ? (job.loraStrength ?? 1) : null,
      coverOf: job.aceCover || null,
    } : {}),
    ...(isYueComfy ? {
      cot: job.cot || "full", checkpoint: job.yue2Checkpoint || null,
      scoreSlug: score?.slug ?? null, scoreVersion: score?.version ?? null,
      scoreWarning: job.scoreWarning || null,
      durationSeconds: Number.isFinite(job.audioSeconds) ? Math.round(job.audioSeconds) : undefined,
      /* Sung from a score you supplied (hummed, pasted, transcribed), not
       * from the model's own plan. Its source version stays in the ledger
       * (params.scoreFrom), while the ♪ badge links this prompt's capture. */
      scoreSupplied: !!job.abc,
      /* This explicit comparison receipt lets Training distinguish a matched
       * baseline/adapter pair from older rows whose sampler inputs were never
       * saved. Only the supplied score's hash is kept, not its full text. */
      comparisonVersion: 1, maxDuration: job.maxDuration ?? null,
      scoreHash: job.abc ? prov.sha256hex(job.abc) : null,
      sampling: comparisonSampling.audio, planSampling: comparisonSampling.planner,
      lora: job.lora || null, loraStrength: job.lora ? (job.loraStrength ?? 1) : null,
      /* The planner's LoRA beside the audio one — including the one the
       * Instrumental switch picks by itself, which is why this matters more
       * than the line above it. */
      loraClip: job.loraClip || null, loraClipStrength: job.loraClip ? (job.loraClipStrength ?? 1) : null,
      rights: songRights({ engine: "yue2-comfy", lora: job.lora, loraClip: job.loraClip }).label,
    } : {}),
    /* WHICH RECORDING THIS IS A COVER OF. Lineage only — nothing splices on
     * it, unlike extendedFrom — and the rights in the song it covers stay the
     * caller's to clear, which no field here can do for them. */
    ...(job.coverOf ? { coverOf: job.coverOf, coverSeconds: job.fromSeconds || null, tokenized: job.tokenized || null } : {}),
    /* A continued or section-replaced RECORDING, and any take extended from
     * one, was read through the real-audio tokenizer too, and its weights are
     * not for sale: songRights() finds that by this marker. It used to be kept
     * for covers only, so those songs read "Sellable by individuals". */
    ...(job.tokenized && !job.coverOf ? { tokenized: job.tokenized } : {}),
    caption: job.caption,
    // Kept so the song panel can show what actually produced the track. It is in
    // the FLAC tags too, but reading tags back per row would mean a subprocess
    // per track just to draw a list.
    lyrics: job.lyrics,
    // Path to the captured AR trajectory. Its presence is what makes a track
    // extendable — anything rendered before the capture patch has none, and
    // never will.
    codes: h.codes,
    ...(job.musicInput ? { musicInput: job.musicInput } : {}),
    instrumental: h.instrumental, preview: h.preview, reroll: h.reroll,
    renderSeconds: h.durationSeconds, createdAt: h.createdAt,
  });

  try {
    const meta = isAce
      ? {
        title: h.title, caption: job.caption, lyrics: job.lyrics, seed: h.seed, mixSeed: h.mixSeed,
        steps: job.aceSteps, cfg: job.aceCfg, precision: job.acePrecision ?? null,
        dit: job.aceDit, lm: job.aceLm, trackChecksums: true, executionTarget: job.remote ? 'runpod' : 'local',
        bpm: job.bpm, key: job.keyscale, timesignature: job.timesignature, language: job.language,
        ...(job.lora ? { lora: `${job.lora} @ ${job.loraStrength ?? 1}` } : {}),
        model: modelName, date: new Date().toISOString().slice(0, 10),
        ...(await songProvMeta(h.file, { generator: modelName })),
      }
      : (isYue || isYueComfy)
      ? {
        title: h.title, caption: job.caption, lyrics: job.lyrics,
        seed: h.seed, steps: job.narSteps || 32, cfg: isYueComfy ? 1 : (job.cfgScale ?? "model default"),
        cot: job.cot || "full", quantization: isYueComfy ? (job.yue2Checkpoint || "comfy") : (job.quantization || "none"),
        ...(isYueComfy && job.lora ? { lora: `${job.lora} @ ${job.loraStrength ?? 1}` } : {}),
        ...(isYueComfy && job.loraClip ? { plannerLora: `${job.loraClip} @ ${job.loraClipStrength ?? 1}` } : {}),
        model: modelName, date: new Date().toISOString().slice(0, 10),
        ...(score ? { score: `${score.slug}/${score.version}` } : {}),
        ...(await songProvMeta(h.file, { generator: modelName })),
      }
      : {
        title: h.title, caption: job.caption, lyrics: job.lyrics,
        seed: h.seed, mixSeed: h.mixSeed, steps: job.steps ?? config.sampling.steps,
        cfg: job.cfg ?? config.sampling.cfg, shift: config.sampling.shift,
        model: job.model || "int8", date: new Date().toISOString().slice(0, 10),
        // Tier-1 marker specifics + (toggle-governed) Tier-2 ledger summary.
        ...(await songProvMeta(h.file)),
      };
    /* The model's credit line (YuE2: the authors, the statement, the licence
     * file) rides in the file itself as ATTRIBUTION/COPYRIGHT (ICOP on a WAV). */
    Object.assign(meta, songCredit(h.file));
    const info = await library.tagFile(h.file, meta);
    if (info?.seconds) library.remember(h.file, { durationSeconds: Math.round(info.seconds) });
    if (info?.ok !== true) throw new Error(info?.error || "the tagger gave no answer (is the engine's python there?)");
    library.remember(h.file, { taggedAt: Date.now(), tagPending: null });
  } catch (err) {
    /* ⚠ NEVER LOSE A TRACK OVER A TAG — BUT SAY SO. This used to be an
     * empty catch, so a locked file (the audio door's leak, antivirus) left a
     * song with no AI disclosure and no attribution in its tags and nobody was
     * told. It is logged, and the sidecar remembers it: list_songs reports
     * `tagged: false` until a later pass (the cover's) writes them. */
    const why = String(err?.message || err).slice(0, 300);
    console.error(`  tags not written for ${h.file}: ${why}`);
    library.remember(h.file, { tagPending: { at: Date.now(), error: why } });
  }

  filedMusicJobs.add(job.id);

  /* Now the sheet — the song is filed, so a slow or hung engraver costs the
   * sheet and nothing else. Same call the score routes make. */
  if (score && sheetCapability().html !== false) {
    try {
      const doc = await readScoreDoc(score.slug);
      const v = findVersion(doc, score.version);
      const abc = await readScoreAbc(score.slug, score.version);
      const sheet = await engrave({ slug: score.slug, versionId: score.version, abc, title: doc.title,
        author: v?.author ?? doc.author ?? null, note: v?.note ?? null,
        audioSeconds: v?.audioSeconds ?? job.audioSeconds ?? null,
        /* The PDF is printed by Edge from the served page, so it needs an
         * http origin — the same one the score routes hand engrave(). */
        origin: `http://127.0.0.1:${config.uiPort}` });
      await setSheet(score.slug, score.version, sheet);
    } catch (err) {
      const why = String(err?.message || err).slice(0, 300);
      job.scoreWarning = `Sheet music could not be engraved. ${why}`;
      console.error(`  [score] ${h.file}: adopted as ${score.slug}/${score.version} but not engraved — ${why}`);
      library.remember(h.file, { scoreWarning: job.scoreWarning });
      await library.save().catch(saveErr => console.error(`  [score] ${h.file}: warning not saved — ${saveErr.message}`));
    }
  }

  // Ask for a cover. This only QUEUES — the runner waits for the music queue to
  // empty before touching the GPU, so an overnight batch draws all of its art at
  // the end rather than evicting the music models between every song.
  if (!h.preview && !config.musicOnly) {
    /* What runs after this song.
     *
     * Read off the JOB, not off the live batch run. Both this listener and the
     * batch runner are on the same emitter and the batch one fires first, so on
     * the last song of a run the run had already flipped to "done" and this saw
     * nothing — every overnight run silently lost one song's post-processing.
     * The chain now travels with the job, so ordering cannot matter. */
    const live = job.stages || null;
    const want = (k, globalWhen) => (live ? !!live[k] : globalWhen === "all");

    // The Overnight "Cover art" checkbox used to be decorative: this fired
    // unconditionally and never consulted it. Outside a run, art.enabled is
    // still the switch, which is what the Settings dropdown means.
    if ((live ? live.cover : true) && await coverCanRun()) {
      art.request({
        file: h.file, title: h.title, caption: job.caption,
        // The cover is drawn from the line the song repeats most (lyricHook).
        lyrics: job.lyrics,
        // Same seed as the music, so a cover is reproducible from the song's own
        // provenance rather than being a second unrecorded random number.
        seed: h.seed,
      });
    }
    // Stems only when the setting asks for every track. The starred/liked modes
    // are handled where the flag is SET, not here — at generation time nobody
    // has starred anything yet, so triggering on those here would never fire.
    /* A run's chain wins over the global settings for songs it produced, so a
     * run does what it was told to do at bedtime regardless of what the
     * dropdowns say by morning. `live` above is that chain. */
    if (want("stems", config.stems.when)) {
      art.request({ file: h.file, title: h.title, kind: "stems" });
    }
    // Timed lyrics need words. An instrumental has none, and asking whisper to
    // align nothing wastes a minute of GPU to produce an empty file.
    if (want("lrc", config.lyrics.when) && (job.lyrics || "").trim()) {
      art.request({ file: h.file, title: h.title, kind: "lrc", lyrics: job.lyrics });
    }
    /* Video, on the same terms as every other stage: the RUN'S CHAIN WINS.
     *
     * This used to also require `config.video.enabled`, a Settings toggle that
     * defaults to off. So a run could tick "video", the panel would list the
     * stage, and nothing would ever queue it — the row said "waiting" until
     * morning and no error was written anywhere. The chain is an explicit
     * instruction for THIS run and outranks a global default, exactly as it
     * already does for cover, stems and lyrics.
     *
     * What genuinely CAN stop it is missing weights, so that is what is checked
     * — and a stage that cannot run is FAILED rather than left waiting, because
     * a row stuck at "waiting" is indistinguishable from one still queued. */
    if (want("video", config.video.when)) {
      /* Looked for again once before the stage fails, as the video gate does
       * (setF): a file copied in while Studio ran is found here too. */
      const vr = videoReadyFresh();
      if (vr.ready) {
        art.request({ file: h.file, title: h.title, caption: job.caption, seed: h.seed, kind: "video" });
      } else {
        console.warn(`  [video] skipped for ${h.file} — missing: ${vr.missing.join(", ")}`);
        batch.noteStage(h.file, "video", "failed");
        // Enhancement chains off the clip, so it can never arrive either.
        batch.noteStage(h.file, "enhance", "failed");
      }
    }
  }
  /* Music-only mode has no picture engine, so it never drew covers. Fast
   * covers need none (server/fastcover.js): with them set up, its songs get
   * a cover too. Only the cover: the other stages stay full Studio's. */
  if (!h.preview && config.musicOnly && fastCovers.use() && (job.stages ? job.stages.cover : true)) {
    art.request({ file: h.file, title: h.title, caption: job.caption, lyrics: job.lyrics, seed: h.seed });
  }
});

/**
 * Write the preference half of Settings back to disk.
 *
 * Called after every switch a user can flip. Fire-and-forget on purpose: the
 * setting has ALREADY taken effect in memory by the time this runs, so a failed
 * write costs the memory of the choice and nothing else, and blocking the reply
 * on a disk round-trip would make every toggle feel slow.
 *
 * Read-merge-write, never a blind overwrite: the same file holds the folder
 * paths, the API mode and the custom-workflow assignments, and three other
 * routes write those.
 */
/* ── Models screen: what is already on disk ────────────────────────────────
 * Every folder the engine loads weights from: the chosen models folder, the
 * base_path of every extra_model_paths YAML the engine is launched with, and
 * the install's own models folder. One answer with the video picks, the
 * Models screen and the engine door (localmodels.js engineBases). */
async function modelBases() {
  return engineBases(config);
}

/** Merge keys into settings.json without touching the rest of it. */
async function mergeSettings(next) {
  let current = {};
  try { current = JSON.parse(await readFile(config.settingsFile, "utf-8")); } catch { /* first write */ }
  await mkdir(path.dirname(config.settingsFile), { recursive: true });
  await writeFile(config.settingsFile, JSON.stringify({ ...current, ...next }, null, 2));
}

/** The weights on disk, catalogue or not, each labelled by its own header. */
async function localModelsPayload(cat) {
  const bases = await modelBases();
  const files = await scanBases(bases);
  const known = new Set(cat.flatMap((c) => (c.files || []).map((f) => f.name)));
  const standsIn = Object.fromEntries(Object.entries(config.modelOverrides || {}).map(([k, v]) => [v, k]));
  const rows = [];
  for (const f of files) {
    let family = null, variant = null;
    if (/\.(safetensors|sft)$/i.test(f.name)) {
      const k = `local:${f.full}:${f.at}`;
      let probe = ckptProbeCache.get(k);
      if (!probe) { probe = await probeModel(f.full).catch(() => ({})); ckptProbeCache.set(k, probe); }
      family = probe.family ?? null;
      variant = probe.variant ?? null;
    }
    rows.push({
      folder: f.folder, shelf: f.shelf, name: f.name, base: f.base, bytes: f.bytes,
      family, variant, known: known.has(modelLeaf(f.name)), standsInFor: standsIn[f.name] || null,
    });
  }
  return { modelsDir: config.modelsDir, also: config.modelsAlso || [], bases, files: rows };
}

/* ── the music model picker (Models screen and Music tab) ───────────────────
 * One list of concrete choices — an engine plus the build it renders with —
 * each saying whether it can render on this machine right now. Cached for a few
 * seconds because /api/status is polled by every open tab. */
let musicChoicesCache = { at: 0, value: null };
/* Shown without the extension — "minimax_music3_dit_fp16", not the file. */
const bareName = (n) => String(n || "").replace(/\.(safetensors|sft|gguf|ckpt|pt|pth|bin)$/i, "");
/* MiniMax Music 3 on an AMD card: the weights fit and the graph runs, but the
 * renders reported from this machine were not listenable. Said wherever the
 * engine can be chosen, rather than left to be found by rendering. */
const onAmd = () => config.torchBackend === "rocm" || config.gpu?.vendor === "amd";

/* Whether this process starts ComfyUI. Always in full Studio; in music-only
 * only when a YuE2 checkpoint makes YuE2-through-ComfyUI possible. Sent in
 * /api/status so the launcher knows whether to wait for the engine. */
let comfyWanted = !config.musicOnly && !config.cloudOnly && !config.remoteOnly;

/** YuE2 checkpoints in any checkpoints folder the engine loads from. */
async function findYue2Checkpoints() {
  const seen = new Set();
  return (await scanBases(await modelBases()))
    .filter((f) => f.folder === "checkpoints" && /yue2?/i.test(modelLeaf(f.name)) && /\.(safetensors|sft)$/i.test(f.name))
    .map((f) => f.name)
    .filter((n) => (seen.has(n) ? false : seen.add(n)));
}
const MINIMAX_AMD_WARNING = "Broken on AMD (ROCm) with this ComfyUI launch: renders come out broken or "
  + "unlistenable. Starting ComfyUI with PyTorch attention and CUDA graphs off (Studio's default) fixes it; "
  + "check the launcher's Advanced settings, or use YuE2.";
/* The warning stands only while the launch lacks the fix (comfyargs.js AMD_MUSIC_FIX). */
const minimaxAmdRisk = () => onAmd() && !hasAmdMusicFix(studioLaunchArgs());
/* ACE-STEP 1.5 on the shelves. DiTs are found by NAME (acestep_v1.5*.safetensors
 * in diffusion_models / unet), the way YuE2 checkpoints are: the key probe
 * cannot tell an ACE-Step 1.5 DiT from MiniMax Music 3, which shares its lyric
 * encoder layer. The encoders and the VAE are ComfyUI's split-file names. */
const ACE_DIT = /^acestep[_-]?v?1\.?5.*\.(safetensors|sft)$/i;
const ACE_LMS = ["qwen_4b_ace15.safetensors", "qwen_1.7b_ace15.safetensors"];
const aceBuildName = (n) => modelLeaf(n).replace(/\.(safetensors|sft)$/i, "").replace(/^acestep[_-]?v?1\.?5[_-]?/i, "").replace(/_/g, " ") || String(n || "");
async function aceShelf() {
  if (config.remoteOnly) {
    try { return remoteAceShelf(await (await remoteRoutes.start()).models(), config.music.aceLm); }
    catch { return { dits: [], vae: false, enc: false, lms: [], lm: null, ready: false, missing: 'Connect your RunPod AI service to discover its ACE models' }; }
  }
  const shelf = await scanBases(await modelBases());
  const on = (folders, name) => {
    try { return findShelfModel(shelf, folders[0], name); }
    catch (err) { if (err.status === 400) return null; throw err; }
  };
  const seen = new Set();
  const dits = shelf.filter((f) => ["diffusion_models", "unet"].includes(f.folder) && ACE_DIT.test(modelLeaf(f.name)))
    .map((f) => f.name).filter((n) => (seen.has(n) ? false : seen.add(n)));
  const vae = !!on(["vae"], "ace_1.5_vae.safetensors");
  const enc = !!on(["text_encoders", "clip"], "qwen_0.6b_ace15.safetensors");
  const lms = ACE_LMS.map((n) => on(["text_encoders", "clip"], n)?.name).filter(Boolean);
  const selectedLm = config.music.aceLm && on(["text_encoders", "clip"], config.music.aceLm)?.name;
  const lm = lms.includes(selectedLm) ? selectedLm : lms[0] || null;
  const missing = [!vae && "the ACE 1.5 VAE", !enc && "the 0.6B text encoder", !lm && "a planner (qwen_4b_ace15 or qwen_1.7b_ace15)"].filter(Boolean);
  return { dits, vae, enc, lms, lm, ready: vae && enc && !!lm, missing: missing.length ? `missing ${missing.join(", ")}` : null };
}

async function musicModelChoices(cat) {
  if (!cat && musicChoicesCache.value && Date.now() - musicChoicesCache.at < 5000) return musicChoicesCache.value;
  cat ||= await models.status();
  const byId = Object.fromEntries(cat.map((c) => [c.id, c]));
  const out = [];
  const minimax = byId.engine;
  if (config.music.engines["minimax-music3"] && minimax && !config.musicOnly) {
    const dit = minimax.files.find((f) => f.name === modelLeaf(config.models.dit));
    const restReady = minimax.files.filter((f) => f !== dit).every((f) => f.present);
    const musicShelf = await scanBases(await modelBases());
    const onDisk = async (name) => {
      try { return !!findShelfModel(musicShelf, "diffusion_models", name); }
      catch (err) { if (err.status === 400) return false; throw err; }
    };
    const builds = [
      { precision: "int8", present: !!dit?.present, note: dit?.override ? `using ${bareName(dit.override)}` : null },
      { precision: "fp16", present: await onDisk(config.models.ditFp16), note: null },
      { precision: "fp32", present: await onDisk(config.models.ditFp32), note: "untested" },
    ];
    for (const b of builds) {
      out.push({
        value: `minimax-music3:${b.precision}`, engine: "minimax-music3", precision: b.precision,
        label: `MiniMax Music 3 · ${b.precision}`,
        available: restReady && b.present,
        note: [
          !restReady ? "text encoder or VAE missing" : !b.present ? "not on disk" : b.note,
          restReady && b.present && minimaxAmdRisk() ? "⚠ broken on AMD with this launch" : null,
        ].filter(Boolean).join(" · ") || null,
      });
    }
  }
  /* HOSTED MUSIC 3 (API mode) is a choice in the same picker, not only a
   * switch in Settings: one row per provider with a saved key, and the chosen
   * provider's row even without one, so the way to it is visible. Choosing it
   * turns API mode on; choosing a local Music 3 build turns it off. */
  if (config.music.engines["minimax-music3"] && !config.musicOnly) {
    for (const [name, prov] of Object.entries(PROVIDERS)) {
      const key = await secretStatus(prov.keyName).catch(() => ({}));
      if (!key.set && name !== (config.api.provider || "fal")) continue;
      out.push({
        value: `minimax-music3:api:${name}`, engine: "minimax-music3", precision: null, api: name,
        label: `MiniMax Music 3 · API (${prov.label.split(" — ")[0]})`,
        available: !!key.usable,
        /* Where the key goes, in the words on screen (one copy: cloud-switch.js). */
        keyPlace: HOSTED_KEY_PLACE,
        note: key.usable ? `billed per song, asks each time${prov.verified ? "" : " · untested adapter"}`
          : key.set ? `saved key cannot be read here, paste it again in ${HOSTED_KEY_PLACE}`
          : `needs your own key · ${HOSTED_KEY_PLACE}`,
      });
    }
  }
  if (config.music.engines["yue2-gguf"]) {
    const s = await ggufSetup.status().catch(() => ({}));
    const variants = Object.entries(s.variants || {});
    for (const [p, v] of (variants.length ? variants : [["q4_0", { ready: !!s.ready }]])) {
      out.push({
        value: `yue2-gguf:${p}`, engine: "yue2-gguf", precision: p,
        label: `YuE2 GGUF · ${p.replace(/_0$/, "").toUpperCase()}`,
        available: v?.ready === true,
        note: v?.ready ? `native audio.cpp, ${s.backend === "cpu" ? "CPU" : s.backend || "GPU"}` : "not installed",
      });
    }
  }
  /* The name only finds candidates. Inspect both towers before offering a
   * local checkpoint. RunPod has its own files and loader. */
  if (!config.remoteOnly && config.music.engines["yue2-comfy"] && (!config.musicOnly || comfyWanted)) {
    const seen = new Set();
    const inspect = yue2CheckpointInspector(engineDoor);
    const ckpts = (await scanBases(await modelBases()))
      .filter((f) => f.folder === "checkpoints" && /yue2?/i.test(modelLeaf(f.name)) && /\.(safetensors|sft)$/i.test(f.name))
      .filter((f) => (seen.has(f.name) ? false : seen.add(f.name)));
    for (const f of ckpts) {
      const { model, available, note } = await inspect(f.full);
      const build = bareName(f.name).replace(/^yue2?[_-]?(?:3b|rs[_-]ftw[_-]4\.6b)[_-]?/i, "") || bareName(f.name);
      out.push({
        value: `yue2-comfy:${f.name}`, engine: "yue2-comfy", precision: null, checkpoint: f.name,
        label: `${model} · ${build}`, available, note,
      });
    }
    if (!ckpts.length) {
      out.push({
        value: "yue2-comfy", engine: "yue2-comfy", precision: null, checkpoint: null,
        label: "YuE2 3B (ComfyUI)", available: false, note: "no YuE2 checkpoint in a checkpoints folder",
      });
    }
  }
  if (config.music.engines["ace-step15"] && !config.musicOnly && !config.remoteOnly) {
    const ace = await aceShelf();
    for (const dit of ace.dits) {
      out.push({
        value: `ace-step15:${dit}`, engine: "ace-step15", precision: null, dit,
        label: `ACE-Step 1.5 · ${aceBuildName(dit)}`, available: ace.ready,
        note: ace.ready ? `via ComfyUI · planner ${ace.lm.replace(/^qwen_|_ace15\.safetensors$/g, "").toUpperCase()}` : ace.missing,
        lms: ace.lms, lm: ace.lm,
      });
    }
    if (!ace.dits.length) {
      out.push({ value: "ace-step15", engine: "ace-step15", precision: null, dit: null,
        label: "ACE-Step 1.5 turbo (ComfyUI)", available: false, note: "not downloaded — the Models screen has it" });
    }
  }
  if (config.music.engines.yue2 && byId.musicYue2 && !config.musicOnly) {
    const kit = await yueStatus();
    out.push({
      value: "yue2", engine: "yue2", precision: null, label: "YuE2 3B (Python kit)",
      available: kit.installed, note: kit.installed ? null : kit.runtime?.issue || "Python kit setup needed",
      readinessNote: yueReadinessNote(kit), runtimeReadiness: kit.runtime,
    });
  }
  /* RUNPOD GPU MODE: the ComfyUI engines render on the Pod, so this PC's disk
   * does not decide whether they are ready. The Pod's worker checks each graph
   * against its own files and names any that are missing. Native GGUF and the
   * Python kit still run here and keep their own answer. */
  if (config.remoteOnly) {
    for (let i = out.length - 1; i >= 0; i--) if (['ace-step15', 'yue2-comfy'].includes(out[i].engine)) out.splice(i, 1);
    let info = null;
    try { info = await (await remoteRoutes.start()).models(); } catch {}
    const ace = config.music.engines["ace-step15"] ? remoteAceShelf(info, config.music.aceLm) : { dits: [] };
    for (const dit of ace.dits) out.push({ value: 'ace-step15:' + dit, engine: 'ace-step15', precision: null, dit,
      label: 'ACE-Step 1.5 · ' + aceBuildName(dit) + ' · RunPod', available: ace.ready,
      note: ace.ready ? 'RunPod files available; inference unverified' : ace.missing, lms: ace.lms, lm: ace.lm });
    if (config.music.engines["ace-step15"] && !ace.dits.length) out.push({ value: 'ace-step15', engine: 'ace-step15', label: 'ACE-Step 1.5 · RunPod', available: false, note: 'Connect and install ACE on your RunPod' });
    const checkpoints = config.music.engines["yue2-comfy"] ? remoteYueCheckpoints(info) : [];
    for (const checkpoint of checkpoints) out.push({ value: 'yue2-comfy:' + checkpoint, engine: 'yue2-comfy', checkpoint,
      label: 'YuE2 · ' + bareName(checkpoint) + ' · RunPod', available: true, note: 'Runs on RunPod; runtime validated when submitted' });
    if (config.music.engines["yue2-comfy"] && !checkpoints.length) out.push({ value: 'yue2-comfy', engine: 'yue2-comfy', label: 'YuE2 · RunPod', available: false, note: 'Connect and install YuE2 on your RunPod' });
    for (const c of out) {
      if (c.api || c.engine !== 'minimax-music3') continue;
      // Preserve the existing remote MiniMax path; submission validates its graph.
      c.available = true; c.note = 'Runs on RunPod; checked when submitted';
    }
    for (const c of out) if (['yue2', 'yue2-gguf'].includes(c.engine)) c.label += ' · Local';
  } else for (const c of out) if (!c.api) c.note = [c.note, 'Runs on this PC'].filter(Boolean).join(' · ');
  if (!config.musicOnly && !config.cloudOnly && config.music.engines['ace-step15']) preserveSelectedAce(out, config.music.aceModel);
  for (const c of out) if (c.engine === 'ace-step15') {
    const profile = MODEL_PROFILES.find(p => p.settings?.dit === c.dit);
    c.hardwareAcceptance = profile?.hardwareAcceptance || null; c.capability = profile?.capability;
    c.shortLabel = profile?.label.split(' (')[0];
  }
  musicChoicesCache = { at: Date.now(), value: out };
  return out;
}

/* Which collapsible section of the Models screen a capability sits in. */
const MODEL_GROUPS = [
  { id: "music", label: "Music & audio" },
  { id: "images", label: "Images" },
  { id: "video", label: "Video" },
  { id: "3d", label: "3D" },
  { id: "chat", label: "Chat & writing" },
  /* The YuE2 style adapters (models.js, group "music-addon"): they showed up
   * under their raw id as a section heading. */
  { id: "music-addon", label: "Music styles (YuE2 add-ons)" },
];
function modelGroupOf(c) {
  /* A row can say where it belongs. The rules below guess from `makes` and the
   * id, and the guess's last resort is "music": the Motion look's SD1.5
   * checkpoint, ControlNets and IP-Adapter, the depth extractor and H3's
   * bridges all landed under Music & audio because none of them matched. */
  if (c.group) return c.group;
  if (c.makes === "mesh") return "3d";
  if (c.makes === "picture" || c.id === "imageCutout" || c.id === "upscale") return "images";
  if (/^(video|pose|interpolate)/.test(c.id)) return "video";
  return "music";
}

/** The hosted engine's switch, provider and cap, from POST /api/apimode
 *  {action:"config"} and POST /api/cloud {action:"set"}: one writer, so the
 *  Settings card and set_cloud cannot clamp differently. */
async function applyApiConfig(b) {
  const patch = {};
  if (typeof b.enabled === "boolean") patch.enabled = b.enabled;
  if (typeof b.provider === "string" && PROVIDERS[b.provider]) patch.provider = b.provider;
  if (Number.isFinite(b.monthlyCapUsd)) {
    // Clamped rather than free-form: a typo'd extra zero is the exact
    // accident the cap exists to prevent.
    patch.monthlyCapUsd = Math.min(Math.max(b.monthlyCapUsd, 0), 1000);
  }
  Object.assign(config.api, patch);
  await saveApiSettings();
  musicChoicesCache.at = 0;
  return { ok: true, api: config.api, spend: await spendSummary() };
}

/** What a hosted song would cost and which key it would bill: the words of the
 *  paid-run question (server/cloud-switch.js paidRefusal). */
async function hostedQuote(seconds) {
  const name = PROVIDERS[config.api.provider] ? config.api.provider : "fal";
  const prov = PROVIDERS[name];
  return {
    provider: name, name: prov.label.split(" — ")[0], label: prov.label, seconds,
    usd: estimateUsd(seconds, name),
    key: await secretStatus(prov.keyName).catch(() => ({ set: false })),
    spend: await spendSummary(),
  };
}

/** API mode's switch, provider and cap, kept in settings.json and read back
 *  by config.js at start. */
async function saveApiSettings() {
  let cur = {};
  try { cur = JSON.parse(await readFile(config.settingsFile, "utf-8")); } catch { /* first write */ }
  await mkdir(path.dirname(config.settingsFile), { recursive: true });
  await writeFile(config.settingsFile,
    JSON.stringify({ ...cur, api: { ...config.api } }, null, 2), "utf-8");
}

async function savePrefs() {
  try {
    let cur = {};
    try { cur = JSON.parse(await readFile(config.settingsFile, "utf-8")); } catch { /* first write */ }
    await mkdir(path.dirname(config.settingsFile), { recursive: true });
    await writeFile(config.settingsFile,
      JSON.stringify({ ...cur, prefs: prefsSnapshot() }, null, 2), "utf-8");
    return true;
  } catch (err) {
    console.warn(`  [settings] could not be saved: ${err.message}`);
    return false;
  }
}

/* The keep-awake child a plan run holds open. batch.js owns four identical
 * lines privately and its file belongs to another strand, so this one lives
 * here for the same reason renderTimeline and saveStudioProject do: the process
 * is index.js's business, and the route should ask for an outcome rather than
 * learn how to get one. Null means nothing is holding the machine up. */
let mvAwake = null;

/* Video Workflow routes. Built here because this is the first point where every
 * dependency it borrows exists — the library, the art runner and the beat
 * cache below. Injected rather than imported so server/mv/ stays additive. */
/* ⚠ A NAMED FUNCTION, NOT AN INLINE PROPERTY, AND THAT IS THE WHOLE FIX.
 * This was written inside the object literal handed to createMvRoutes(), so
 * the only code on earth that could call it was the music-video routes — not
 * because anything here is music-video-specific (it takes a slug and reads
 * PROJECT_DIR) but because that object is where it happened to be typed. A
 * timeline saved from Studio, sitting in the same folder, could only leave as
 * a real-time canvas capture: 148 seconds for a 148-second video, at 17 fps
 * against a requested 24. Hoisting changes no behaviour; the deps object now
 * references the same function instead of holding the only copy of it. */
async function renderTimeline(name, { fade = 0, beatZoom = 0, beatsFile = null } = {}) {
  const slug = name.replace(/[^\w-]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 60) || "project";
  const proj = path.join(PROJECT_DIR, `${slug}.json`);
  try { await stat(proj); } catch { throw new Error(`No saved timeline called "${name}" — build it first.`); }
  const out = path.join(CLIP_DIR, `mv_${slug.replace(/_video$/, "")}.mp4`);
  const args = [path.join(__dirname, "..", "scripts", "timeline_render.py"),
                proj, CLIP_DIR, config.outputDir, out];
  if (fade > 0) args.push(`--fade=${Number(fade)}`);
  /* The beat pulse. Both are required together — an amplitude with no tempo
   * has nothing to pulse against, and a tempo with no amplitude is off. */
  if (beatZoom > 0 && beatsFile) {
    args.push(`--beatzoom=${Number(beatZoom)}`, `--beats=${beatsFile}`);
  }
  const r = await new Promise((resolve) => {
    const proc = spawn(config.python, args);
    let so = "", se = "";
    proc.stdout.on("data", (d) => (so += d));
    proc.stderr.on("data", (d) => (se += d));
    proc.on("exit", (code) => resolve({ code, so, se }));
    proc.on("error", (e) => resolve({ code: 1, so: "", se: pythonStartFailed(e) }));
  });
  let body;
  try { body = JSON.parse(r.so); }
  catch { throw new Error(r.se.slice(-300) || "the renderer said nothing"); }
  if (body.error) throw new Error(body.error);
  /* Stamped into the same two maps every other clip maker writes, so the
   * library and the MV importer see a finished timeline exactly as they see
   * a generated clip -- media length in clipMeta, not a guess from the file. */
  clipMeta.set(path.basename(out), {
    ...(clipMeta.get(path.basename(out)) || {}),
    clipSeconds: body.total, source: "timeline",
    width: body.w, height: body.h,
  });
  saveClipStore();
  return { ...body, name: path.basename(out) };
}

const mvRoutes = createMvRoutes({
  json, readBody, library, art, beatsFor, LRC_DIR, CLIP_DIR, IMAGE_DIR, COVER_DIR,
  /* What a library clip or picture was made from, for the minors rule: a
   * control render's driving clip is judged with its own history. */
  lineage,
  /* The reading the music video's size pick is judged against: the Video
   * screen's own (a PC with no card is "not offered" on both). */
  cardReading: () => ({ gpu: gpuStatus(), ram: ramStatus(), cpuOnly: cpuOnlyEngine(), vaeMeasured: h3VaeMeasured() }),
  /* Whether LTX's weights are on disk: "hybrid" sends a scene with no cast
   * there only when they are (server/mv/shot.js). */
  ltxReady: () => videoReadyFresh("ltx").ready,
  /* THE PLAN OBJECT's two dependencies, and they are the whole of its wiring.
   *
   * `provenance` is the same module every other surface writes through, so a
   * plan's decisions land in the project's own ledger beside its renders: the
   * `choice` that approved an item, the `delegate` that authorised a threshold,
   * and one `plan_step` per execution naming the choice it ran under. */
  provenance: prov,
  keepAwake: (on) => {
    if (on) {
      if (mvAwake) return;
      try {
        mvAwake = spawn(config.python, [path.join(__dirname, "keepawake.py")],
                        { stdio: "ignore", windowsHide: true });
        mvAwake.on("exit", () => { mvAwake = null; });
      } catch { mvAwake = null; }
    } else if (mvAwake) {
      try { mvAwake.kill(); } catch { /* already gone */ }
      mvAwake = null;
    }
  },
  /* MEDIA length of a library clip, when anything recorded it — a vfx render
   * stamps clipSeconds (see rememberClip below), a generated clip's sidecar
   * carries it too. Null means "nothing measured it"; the importer then falls
   * back to the segment length rather than inventing a number. */
  clipSeconds: (name) => {
    const v = Number(clipMeta.get(name)?.clipSeconds);
    return Number.isFinite(v) && v > 0 ? v : null;
  },
  /* Saves a Studio project through the same rules as the Save button — derived
   * filename, overwrite-on-same-name — so the workflow's "Move to Studio" and
   * a human's Save can never disagree about what a project is. */
  saveStudioProject: async (name, doc) => {
    const slug = name.replace(/[^\w-]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 60) || "project";
    const file = `${slug}.json`;
    await mkdir(PROJECT_DIR, { recursive: true });
    await writeFile(path.join(PROJECT_DIR, file),
      JSON.stringify({ ...doc, name, savedAt: Date.now() }, null, 1));
    return { file, name };
  },
  outputDir: () => config.outputDir,
  /* EXACT RENDER, offline, when ffmpeg is on the machine.
   *
   * Studio's own export captures the canvas with MediaRecorder — the choice
   * that needs nothing installed, and the one that stays the default. But it is
   * real time, and real time is a ceiling: measured at 1920x1088 the draw path
   * sustains 17 fps against a requested 24, so every export judders and a
   * 148-second video costs 148 seconds. scripts/timeline_render.py composes the
   * same timeline from the source files instead — exactly `fps`, and 4 seconds
   * for a 44-second video on this card.
   *
   * The spawn lives here rather than in mv/routes.js for the same reason
   * saveStudioProject does: config and the process are this file's business,
   * and the route should ask for an outcome rather than know how to get one. */
  renderTimeline,
  copyFile: async (src, dest) => writeFile(dest, await readFile(src)),
  jobs,
  /* TTS shares the one GPU with everything else. It politely waits for both
   * queues to drain, then runs as its own process and releases VRAM on exit. */
  waitForIdle: async () => {
    for (;;) {
      const a = art.status().art;             // status() nests under `art`
      if (!jobs.current && !a.queued && !a.current) return;
      await new Promise((r) => setTimeout(r, 5000));
    }
  },
});

const productionAssistant = createProductionAssistantRoutes({
  config, json, readBody, sameOriginLocalJson, clipDir: CLIP_DIR, assetsDir: mvAssetsDir,
  sourceReviewUnavailable: () => assignedTo("video") ? "Source images for the active custom Video workflow cannot be determined here." : null,
  actions: createProductionShotActions({
    localRenderStatus(engine, { steps, usesReferences } = {}) {
      if (config.musicOnly || config.remoteOnly || config.cloudOnly || cpuOnlyEngine()) {
        return { ready: false, reason: "Switch to the local video engine to render this shot." };
      }
      if (assignedTo("video")) return { ready: false, reason: "A custom Video workflow is active. Open the shot inspector to render with it." };
      if (!["h3", "ltx"].includes(engine) || !videoReadyFresh(engine).ready) {
        return { ready: false, reason: "Set up this shot's video model in Models." };
      }
      if (clipSpeedupNeeded({ engine, steps, ...(usesReferences ? { refImages: ["shot reference"] } : {}) })) {
        return { ready: false, reason: "Install the H3 speed-up for this shot's steps and references in Models." };
      }
      return { ready: true };
    },
    submitRender: mvRoutes.assistantRender,
  }),
});

/**
 * The beat analysis for a track, straight from the same on-disk cache
 * `/api/beats/` writes. Three seconds of CPU the first time, milliseconds after.
 */
async function beatsFor(song) {
  const cache = path.join(config.outputDir, ".beats", `${song}.json`);
  try {
    const st = await stat(path.join(config.outputDir, song));
    const hit = JSON.parse(await readFile(cache, "utf-8"));
    if (hit.srcMtime === Math.round(st.mtimeMs)) return hit;
  } catch { /* not analysed yet */ }
  const r = await new Promise((resolve) => {
    const proc = spawn(config.python, [path.join(__dirname, "..", "scripts", "beats.py"),
                                       path.join(config.outputDir, song)]);
    let so = "", se = "";
    proc.stdout.on("data", (d) => (so += d));
    proc.stderr.on("data", (d) => (se += d));
    proc.on("exit", (code) => resolve({ code, so, se }));
    proc.on("error", (e) => resolve({ code: 1, so: "", se: pythonStartFailed(e) }));
  });
  try {
    const d = JSON.parse(r.so);
    if (d.error) return null;
    /* ⚠ AND WRITE THE CACHE IT READS. This function has always LOOKED for
     * .beats/<song>.json at the top and never once written one, so every call
     * re-ran the analysis — and anything downstream that wanted the full
     * result (the bass envelope, the onset curve) found no file to read. Two
     * stale files in that folder came from some other path entirely.
     *
     * srcMtime is what the read above compares against, so it has to travel
     * with the payload or the cache can never hit. */
    try {
      const st = await stat(path.join(config.outputDir, song));
      await mkdir(path.dirname(cache), { recursive: true });
      await writeFile(cache, JSON.stringify({ ...d, srcMtime: Math.round(st.mtimeMs) }));
    } catch { /* an unwritable cache is a slow analysis, not a failure */ }
    return d;
  } catch { return null; }
}

/** The four named outcomes, server-side. Mirrors ENH_MODES in the client. */
const ENHANCE_MODES = {
  smooth: { interpolate: true, upscale: false, multiplier: 2, slow: false, scale: 1 },
  slowmo: { interpolate: true, upscale: false, multiplier: 2, slow: true, scale: 1 },
  bigger: { interpolate: false, upscale: true, multiplier: 1, slow: false, scale: 2 },
  both:   { interpolate: true, upscale: true, multiplier: 2, slow: false, scale: 2 },
};

/**
 * Queue an enhancement, choosing a mode that will actually fit.
 *
 * Used by the Overnight chain and the one-click button, both of which run
 * without anyone watching the numbers. Rather than failing on a clip that turns
 * out to be too large, it steps DOWN through the modes until one fits and
 * reports which one it used — a quiet failure at 3am and a silent downgrade are
 * both worse than a job that says what it did.
 *
 * @returns {{mode: string, cost: object}|null} null when nothing fits at all
 */
function queueEnhance(clipName, meta, why, preferred = null, owner = null) {
  const order = preferred
    ? [preferred, ...["both", "bigger", "smooth"].filter((m) => m !== preferred)]
    : [config.enhance.mode || "smooth", "smooth"];
  const w = Number(meta?.width) || 1280;
  const h = Number(meta?.height) || 704;
  const secs = Number(meta?.clipSeconds) || 10;

  for (const name of order) {
    const m = ENHANCE_MODES[name];
    if (!m) continue;
    const cost = enhanceCost({
      width: w, height: h, seconds: secs, fps: 24,
      multiplier: m.interpolate ? m.multiplier : 1, scale: m.upscale ? m.scale : 1,
    });
    if (cost.peakBytes > enhanceLimitBytes()) continue;
    art.request({
      file: clipName, title: clipName, kind: "enhance", force: true,
      video: {
        interpolate: m.interpolate
          ? { model: "rife_v4.26.safetensors", multiplier: m.multiplier, slow: m.slow }
          : null,
        upscale: m.upscale
          ? { model: "RealESRGAN_x2.pth", label: `${m.scale}x`, scale: m.scale }
          : null,
        keepAudio: true,
        srcWidth: w, srcHeight: h, srcSeconds: secs,
        owner,
      },
    });
    console.log(`  [enhance] ${clipName} → ${name} (${why})`);
    return { mode: name, cost };
  }
  console.warn(`  [enhance] ${clipName} skipped — even the cheapest option needs more memory than this machine can give`);
  return null;
}

/**
 * Flagging a track is the moment it becomes worth post-processing.
 *
 * The starred/liked modes CANNOT be handled at generation time — nothing has
 * been starred yet when a song finishes — so they are triggered here instead,
 * where the flag is actually set.
 */
function maybePost(file, flag, on) {
  if (!on) return;
  const m = library.meta.get(file) || {};
  const matches = (w) => (w === "starred" && flag === "starred") || (w === "liked" && flag === "rating");
  if (matches(config.stems.when)) {
    art.request({ file, title: m.title, kind: "stems" });
  }
  if (matches(config.lyrics.when) && (m.lyrics || "").trim()) {
    art.request({ file, title: m.title, kind: "lrc", lyrics: m.lyrics });
  }
  // Video has the same two flag-driven modes as the others, and was the only
  // stage missing from here — so "make a clip for anything I star" could be
  // selected in Settings and would never fire.
  if (config.video.enabled && matches(config.video.when)) {
    art.request({ file, title: m.title, caption: m.caption, seed: m.seed, kind: "video" });
  }
}

/**
 * Repair the links the feed hands us.
 *
 * Two independent faults, both of which produced a dead page:
 *   - the host was the PRODUCTION site while the ids come from dev, and
 *   - the path segment is `/session/<id>` where the real route is `/sessions/`.
 *
 * Rewriting here rather than in the browser keeps one copy of the rule and means
 * every consumer of /api/community — including anything added later — gets a
 * link that actually opens. The proper fix belongs in the dev endpoint; this
 * stays correct either way, because a URL that is already right is left alone.
 */
/**
 * Recent blog posts from the public site.
 *
 * Cached for fifteen minutes: the Community pane refreshes on a two-minute
 * timer, and hitting someone else's server 30 times an hour to re-read nine
 * weekly articles would be rude and pointless.
 *
 * Every failure returns an empty list. This is decoration on a pane that already
 * copes with having nothing — there is no version of "the blog is down" that
 * should cost the user anything.
 */
let blogCache = { at: 0, items: [] };

async function blogArticles() {
  if (Date.now() - blogCache.at < 15 * 60_000) return blogCache.items;
  try {
    const r = await fetch(config.community.blogUrl, { signal: AbortSignal.timeout(5000) });
    if (!r.ok) throw new Error(String(r.status));
    const body = await r.json();
    const raw = body?.json?.articles ?? body?.articles ?? [];
    const items = raw
      .filter((a) => !a.status || a.status === "approved")
      .slice(0, 6)
      .map((a) => ({
        title: String(a.title || "").slice(0, 200),
        excerpt: String(a.excerpt || "").slice(0, 300),
        slug: String(a.slug || ""),
        image: a.featuredImageUrl || a.featured_image_url || null,
        category: a.category || null,
        at: a.publishedAt || a.published_at || null,
        /* ⚠ `likeCount` arrives as a string from production — "0", not 0.
         * The client tested it for truthiness and compared it to a number, so
         * every article with no likes rendered "· 0 likes" and a single like
         * would have read "1 likes". Coerced once, here, rather than in each
         * place that displays it. */
        likes: Number.isFinite(Number(a.likeCount)) ? Number(a.likeCount) : null,
      }))
      .filter((a) => a.slug);
    blogCache = { at: Date.now(), items };
  } catch {
    // Keep whatever we had rather than blanking the section on one bad fetch.
    blogCache = { at: Date.now() - 14 * 60_000, items: blogCache.items };
  }
  return blogCache.items;
}

function normaliseFeed(feed) {
  if (!feed || typeof feed !== "object") return feed;
  const origin = config.community.site;
  /* ⚠ ONLY rewrite links that are already AIPLAY's.
   *
   * The first version of this forced the host on every URL it was handed, which
   * was right for session links and catastrophic for the radio: all five
   * stations are YouTube watch URLs, and they came out as
   * https://dev.aiplay.live/watch?v=... — five dead links, caused entirely by
   * the fix for a different bug. Anything pointing elsewhere is somebody else's
   * link and must be passed through untouched. */
  const ours = new Set(["aiplay.live", "dev.aiplay.live", "www.aiplay.live", new URL(origin).host]);
  const fix = (u) => {
    if (!u || typeof u !== "string") return u;
    try {
      // Relative URLs are ours by definition; absolute ones have to prove it.
      const isRelative = !/^[a-z][a-z0-9+.-]*:/i.test(u) && !u.startsWith("//");
      const parsed = new URL(u, origin);
      if (!isRelative && !ours.has(parsed.host)) return u;
      // Follow whichever environment the feed itself points at.
      parsed.protocol = "https:";
      parsed.host = new URL(origin).host;
      parsed.pathname = parsed.pathname.replace(/^\/session\//, "/sessions/");
      return parsed.toString();
    } catch {
      return u;
    }
  };
  const mapUrls = (arr) => Array.isArray(arr) ? arr.map((x) => ({ ...x, url: fix(x?.url) })) : arr;
  /* Every link and picture in the feed is a web address or nothing (security
   * review, 2026-10-12): a javascript:, file: or Windows protocol link
   * (ms-msdt:, search-ms:) in a spoofed or broken feed was passed straight to
   * window.open and <img>. Relative ones are the site's own and stay. */
  const webOnly = (v, key = "") => {
    if (Array.isArray(v)) return v.map((x) => webOnly(x));
    if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, webOnly(x, k)]));
    if (typeof v === "string" && /(url|art|image|avatar|thumb|logo|icon|href)$/i.test(key)
      && /^[a-z][a-z0-9+.-]*:/i.test(v.trim()) && !/^https?:\/\//i.test(v.trim())) return null;
    return v;
  };
  feed = webOnly(feed);
  return {
    ...feed,
    sessions: mapUrls(feed.sessions),
    parties: mapUrls(feed.parties),
    // `stations` is deliberately NOT mapped — see above. Kept in the list as a
    // comment so nobody adds it back thinking it was an oversight.
    stations: feed.stations,
  };
}

// Peaks are deterministic per file, so compute once and keep the last few.
const peakCache = new Map();

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".pdf": "application/pdf",
  ".md": "text/plain; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".flac": "audio/flac",
  ".mp3": "audio/mpeg",
  ".wav": "audio/wav",
  ".opus": "audio/ogg",
  ".json": "application/json; charset=utf-8",
  // The About page's showcase ships as static mp4/webm under web/assets — a
  // <video> handed application/octet-stream refuses to play, so name them.
  ".mp4": "video/mp4",
  ".webm": "video/webm",
};

/* Said instead of "spawn failed" when Studio cannot start its Python: which
 * program, and whether it is missing. Shown on the Training page and elsewhere. */
function pythonStartFailed(err) {
  /* The tail of the path is enough to recognise it, and some routes keep only
   * the last 200 characters of an error. */
  const parts = String(config.python || "").split(/[\\/]/);
  const shown = parts.length > 3 ? `…${path.sep}${parts.slice(-3).join(path.sep)}` : String(config.python);
  return `Studio could not start its Python (${shown})${err?.code === "ENOENT" ? ": it is not there" : err?.message ? `: ${String(err.message).slice(0, 80)}` : ""}.`;
}

function json(res, code, body) {
  const s = JSON.stringify(body);
  /* ⚠ `e.status || 400` IS ALL OVER THIS FILE, and an engine error carries its
   * RUN status there ("rejected", when ComfyUI refuses a graph for a missing
   * model file). writeHead threw on it, so the person got a stack trace in the
   * log and a broken reply instead of the sentence explaining what is missing.
   * Anything that is not an HTTP code is the engine refusing: 502. */
  if (!(Number.isInteger(code) && code >= 100 && code <= 599)) code = 502;
  res.writeHead(code, { "Content-Type": "application/json; charset=utf-8", "Content-Length": Buffer.byteLength(s) });
  res.end(s);
}

/* A REQUEST THAT CHOOSES WHAT RUNS ON THIS MACHINE comes from Studio's own page
 * or a local client, never from a web page the person happens to have open.
 * readBody parses the bytes whatever the Content-Type, and a cross-site page can
 * POST a text/plain JSON body with mode 'no-cors' and no preflight: it gets no
 * answer back, but the route still runs. So the test is on the request itself:
 * the Host is this machine on the UI port (a rebound DNS name fails here), an
 * Origin, which a browser sends on every cross-site POST, is this same origin,
 * and the body is declared application/json, which a cross-site page cannot
 * send without a preflight no route answers. The Settings page and MCP's api()
 * both send application/json. One copy: /api/music-gguf/setup (installs a
 * runtime), /api/lyrics's python choice (names a program to run), POST
 * /api/models (every action: the folders the engine loads from and downloads
 * into, overrides, downloads), POST /api/settings (the rig whose ComfyUI Studio
 * launches, and the output folder), POST /api/apimode (the paid mode, its cap
 * and its keys), POST /api/generate (a song, which in API mode is billed) and
 * the Comfy API page's POSTs (a key, and runs that spend credits;
 * server/router/routes.js) share it. */
function sameOriginLocalJson(req) {
  const host = req.headers.host || "";
  const local = [`127.0.0.1:${config.uiPort}`, `localhost:${config.uiPort}`, `[::1]:${config.uiPort}`];
  return local.includes(host)
    && (!req.headers.origin || req.headers.origin === `http://${host}`)
    && /^application\/json(?:;|$)/i.test(req.headers["content-type"] || "");
}

/* ⚠ A SIZE CAP HAS TO REFUSE WHILE READING, NOT AFTER. Everything below runs
 * before any route sees a byte: the body is concatenated and handed to
 * JSON.parse, so a hundred-megabyte paste is a hundred-megabyte string in V8
 * before anything can object — and a heap abort is not a catchable error, it
 * takes the studio down with the ComfyUI child still attached.
 *
 * `maxBytes` defaults to 0, meaning no cap, so every existing caller behaves
 * exactly as it did. Routes that can be handed an arbitrarily large body by
 * accident — anything carrying a data URL — pass one. */
async function readBody(req, maxBytes = 0) {
  const chunks = [];
  let n = 0, over = false;
  for await (const c of req) {
    n += c.length;
    /* ⚠ STOP ACCUMULATING, BUT KEEP DRAINING. Destroying the request here
     * does bound the memory — and it also tears the socket down before the
     * route can write its 413, so the caller measured `HTTP 100` and an empty
     * body: indistinguishable from the studio having crashed, which is the very
     * thing this cap exists to prevent. Dropping the chunks keeps the memory
     * bound; letting the request END lets the refusal go out.
     *
     * The rest of an oversized upload still crosses the loopback before it is
     * refused. Locally that is a few seconds of a connection nobody is
     * competing for, in exchange for an error message that says what to do. */
    if (maxBytes && n > maxBytes) { over = true; continue; }
    chunks.push(c);
  }
  if (over) {
    /* In the unit the cap was set in: a 64 KB door said "over 0 MB". */
    const err = new Error(`body is over ${maxBytes >= 1048576 ? `${Math.round(maxBytes / 1048576)} MB` : `${Math.round(maxBytes / 1024)} KB`}`);
    err.tooBig = true;
    throw err;
  }
  return chunks.length ? JSON.parse(Buffer.concat(chunks).toString()) : {};
}

/* ── REFUSALS THAT CARRY THEIR REMEDY ─────────────────────────────────────
 *
 * 409 means "this machine is not ready": a python, a module or a model is
 * missing. The sentence says what and where; when one button would fix THIS
 * machine the reply also names it (`setup`, the id POST /api/setup takes),
 * so the page can offer an Install dialog (offerSetup) and an agent can name
 * setup_feature, instead of both being handed a bare sentence — which is how a
 * person ended up hunting for the engine's venv to pip into by hand. Every door
 * that relays an error from hum.js, tokenize.js, stems.js or a python spawn
 * spreads refusalFields(e): only the keys the error actually carries. */
const REFUSAL_KEYS = ["setup", "pip", "python", "module", "reason"];
function refusalFields(e) {
  const out = {};
  if (!e || typeof e !== "object") return out;
  for (const k of REFUSAL_KEYS) if (typeof e[k] === "string" && e[k]) out[k] = e[k];
  return out;
}
/** The error's own HTTP status when it names one (400-599), else the door's. */
function refusalStatus(e, fallback) {
  const n = Number(e?.status);
  return Number.isInteger(n) && n >= 400 && n <= 599 ? n : fallback;
}
/** A stem that could not be made. A refusal (409: no demucs here, a stopped
 *  separation) says its own sentence and carries its setup id; any other
 *  failure says which stem. */
function stemFailure(e, stem, extra = {}) {
  if (refusalStatus(e, 0) === 409) return { status: 409, body: { error: e.message, ...extra, ...refusalFields(e) } };
  return { status: 500, body: { error: `The ${stem} stem could not be separated: ${e?.message || e}`, ...extra, reason: "stem-failed" } };
}
/**
 * A python that died on a missing module, as a refusal (setup/engine-packages.js
 * engineModuleRefusal): which module, the pip line for THAT python, and the
 * "studio-packages" setup id when Studio installed that engine itself. Null
 * when the text names no missing module (or before that helper exists), and
 * the caller keeps its own sentence.
 */
async function moduleRefusal(stderr, feature, python = config.python) {
  const read = enginePackages.engineModuleRefusal;
  if (typeof read !== "function") return null;
  const r = await read({ stderr: String(stderr || ""), feature, rig: config.rig, python }).catch(() => null);
  return r ? Object.assign(new Error(r.message), r) : null;
}
/** An image-editor door's failure: a missing-module refusal speaks for itself
 *  (409, with its setup id); anything else keeps the door's own sentence. */
function imageFailure(res, err, status, error) {
  if (refusalStatus(err, 0) === 409) return json(res, 409, { error: err.message, ...refusalFields(err) });
  return json(res, status, { error });
}
/** The warm image worker's failure as a refusal when it names a missing
 *  module: a worker that died on `import imagetools` (cv2) carries its stderr
 *  tail, a lazy import inside the engine (scipy) its own sentence. An error
 *  that is already a refusal, or names no module, comes back as it was. */
async function imageRefusal(err) {
  if (refusalStatus(err, 0) === 409) return err;
  return (await moduleRefusal(err?.stderr || err?.message, "The image editor", config.python)) || err;
}

/* ── STEM SEPARATION'S PYTHON ─────────────────────────────────────────────
 *
 * config.systemPython is the interpreter art.js spawns for demucs (and the
 * audio-reference encoder). Settings > Songs > "stem separation python" and the
 * stems setup choose it through chooseStemsPython(); AIPLAY_SYS_PYTHON still
 * wins when set. The resolution itself (env, then saved, then the Python310
 * default) is config.js's (lane C); until it is there, the same order is kept
 * here with the interpreter Studio started with as the default. */
const BOOT_SYSTEM_PYTHON = config.systemPython;
const STEMS_MODULES = ["demucs", "torch"];
const stemsPythonSource = () => (typeof configLib.systemPythonSource === "function"
  ? configLib.systemPythonSource()
  : process.env.AIPLAY_SYS_PYTHON ? "env" : config.stems?.systemPython ? "saved" : "default");
const defaultStemsPython = () => (typeof configLib.defaultSystemPython === "function" ? configLib.defaultSystemPython() : null);
/** Can stem separation run here? C1's preflight: demucs and torch in the stems
 *  python, cached 30 s, a missing file answered without spawning. */
async function stemsReady() {
  if (typeof stemsLib.stemsPreflight !== "function") return { ok: true, python: config.systemPython };
  return stemsLib.stemsPreflight();
}
/** Choose the stems python (a path, or null for the default), at once and across restarts. */
async function chooseStemsPython(value) {
  config.stems.systemPython = value || null;
  config.systemPython = typeof configLib.systemPython === "function"
    ? configLib.systemPython(config.stems.systemPython)
    : (process.env.AIPLAY_SYS_PYTHON || config.stems.systemPython || BOOT_SYSTEM_PYTHON);
  packageCache = null; // the Models screen probes the new interpreter on its next read
  if (typeof stemsLib.clearStemsPreflight === "function") stemsLib.clearStemsPreflight();
  await savePrefs();
}
/** The stems setup (setup/venv.js RECIPES.stems) would change nothing while
 *  AIPLAY_SYS_PYTHON names the interpreter: refused up front, in the words
 *  Settings uses. */
function stemsBlockedBy(id) {
  if (id !== "stems" || !process.env.AIPLAY_SYS_PYTHON) return null;
  return `AIPLAY_SYS_PYTHON is set, so stems run in ${config.systemPython} whatever Studio builds. `
    + "Install demucs there, or remove the variable and start Studio again to use the button.";
}
/** A finished stems build becomes the stem separation python the way the
 *  Settings field chooses one, and the preflight's cache is cleared so the
 *  next Separate stems sees it at once. */
async function saveStemsBuild(py) {
  await chooseStemsPython(py);
  return { note: `Stem separation now runs in ${py}.` };
}
/**
 * POST /api/stems {action:"python"}: Settings > Songs > "stem separation
 * python" and the stems_python tool, the twin of /api/lyrics "python". No
 * `value` reports; a path chooses it (at once: art.js reads
 * config.systemPython at every spawn); "" or null goes back to the default.
 * The answer probes demucs and PyTorch in THAT python. Setting it names a
 * program Studio will run, so only Studio's page or a local client may.
 */
async function answerStemsPython(req, res, b) {
  if (b.value !== undefined) {
    if (!sameOriginLocalJson(req)) {
      return json(res, 403, { error: "Choosing the stem separation python requires a same-origin local JSON request." });
    }
    // Explorer's "Copy as path" wraps the path in quotes; take it as pasted.
    const raw = b.value === null ? "" : String(b.value).trim().replace(/^"(.*)"$/, "$1").trim();
    if (raw) {
      /* A UNC or device path (\\server\share, \\?\, \\.\) would run a
       * program off another machine. A python lives on a local disk. */
      if (/^[\\/]{2}/.test(raw)) {
        return json(res, 400, { error: "Choose a python on this computer's own disk, not a network or device path." });
      }
      if (!path.isAbsolute(raw) || /[\r\n\0]/.test(raw) || raw.length > 1024) {
        return json(res, 400, { error: `Give the full path to the python, for example ${defaultStemsPython() || "C:\\Users\\you\\AppData\\Local\\Programs\\Python\\Python310\\python.exe"}.` });
      }
      let st = null;
      try { st = await stat(raw); } catch { /* answered below */ }
      if (!st?.isFile()) return json(res, 400, { error: `There is no file at ${raw}.` });
    }
    await chooseStemsPython(raw ? path.resolve(raw) : null);
  }
  return json(res, 200, { ok: true, stems: await stemsVerdict() });
}
/** What Settings, the stems_python tool and a finished setup say about it. */
async function stemsVerdict() {
  const py = config.systemPython;
  let there = false;
  try { there = (await stat(py)).isFile(); } catch { /* answered below */ }
  const got = there ? await probeOne(py, STEMS_MODULES).catch(() => ({})) : {};
  const modules = Object.fromEntries(STEMS_MODULES.map((m) => [m, !!got[m]]));
  const ready = STEMS_MODULES.every((m) => modules[m]);
  const source = stemsPythonSource();
  const missing = STEMS_MODULES.filter((m) => !modules[m]).map((m) => (m === "torch" ? "PyTorch" : m));
  const note = !there
    ? `There is no python at ${py}. Press "Set up stem separation", or name your own python here.`
    : ready ? `Stem separation runs in ${py}: demucs and PyTorch both import.`
    : `${py} lacks ${missing.join(" and ")}. Press "Set up stem separation", or install into it: "${py}" -m pip install demucs`;
  return {
    python: py, chosen: config.stems?.systemPython || null, source, defaultPython: defaultStemsPython(),
    modules, ready,
    note: source === "env" ? `${note} AIPLAY_SYS_PYTHON names this python, so the field and a Studio-built python are not used while it is set.` : note,
  };
}
/** The credit line a song's own tags carry (models.js songRights): the
 *  engine's attribution — YuE2's names the authors and the licence file — and
 *  a not-for-sale add-on's licence. Nothing for an engine that asks for none. */
function songCredit(file) {
  const r = songRights(library.meta.get(file) || {}, { parentOf: (f2) => library.meta.get(f2) });
  return r.attribution ? { attribution: r.attribution } : {};
}

/** The ledger's rights for a song when an add-on made it stricter than its
 *  model (models.js songRightsStamp), as a generate event's `outputRights`;
 *  nothing otherwise, and provenance.js stamps the model's own row. */
function songOutputRights(meta) {
  const stamp = songRightsStamp(meta || {}, { parentOf: (f2) => library.meta.get(f2) });
  return stamp ? { outputRights: stamp } : {};
}

/* The close handler for an engine that speaks {ok:false, error} on STDOUT and
 * then exits 1 (imgdoc.py, imgexport.py — both wrap main in exactly that).
 * Rejecting on the exit code before reading stdout is how the CLI's full
 * diagnosis became `{"error":"exit 1"}` over HTTP: the JSON error is the
 * message, stderr and the exit code are only the fallback for a crash that
 * never got to print one. */
function engineClose(resolve, reject, so, se, code, tailBytes = 400) {
  const tail = so.trim().split(/\r?\n/).pop();
  if (code === 0 && tail) return resolve(tail);
  try {
    const r = JSON.parse(tail);
    if (r && r.ok === false && r.error) {
      /* The engine's own sentence comes first; a lazy import that failed
       * inside it (scipy for curves) still becomes the refusal. */
      const said = new Error(r.error);
      return void moduleRefusal(r.error, "The image editor", config.python).then((m) => reject(m || said), () => reject(said));
    }
  } catch { /* no JSON on stdout — the engine died before answering */ }
  /* A crash on a missing module (cv2, scipy…) becomes the engine-package
   * refusal: status 409, the pip line for the python that ran, and Studio's
   * Install setup id when it built that engine. Every caller is an image-editor
   * door, and imageFailure() passes those fields on. */
  const plain = new Error(se.trim().slice(-tailBytes) || `exit ${code}`);
  moduleRefusal(se, "The image editor", config.python).then((r) => reject(r || plain), () => reject(plain));
}

/* The studio runs unattended for hours. A single unhandled rejection anywhere
 * — a fetch that times out inside a timer, a listener that throws — makes Node
 * exit, and the exit takes the ComfyUI child with it: an overnight run dies at
 * 3am with an empty log and no way to tell what happened. Logging loudly and
 * staying up is the better trade for a local single-user app; a wedged feature
 * beats a dead studio, and now it says so. */
process.on("unhandledRejection", (err) => {
  console.error(`  [unhandled rejection] ${err?.stack || err}`);
});
process.on("uncaughtException", (err) => {
  console.error(`  [uncaught] ${err?.stack || err}`);
});

/* The compositor's own surface. It is mounted before everything else because
 * it owns a whole prefix, and it answers `handled` so an unknown /api/vfx path
 * still falls through to the 404 the rest of the app gives. */
const vfxRoutes = createVfxRoutes({
  json, readBody, config, IMAGE_DIR, CLIP_DIR, art,
  provenance: prov,
  /* Renders stamp their provenance into the same two maps every other clip
   * maker uses — source, comp slug and MEDIA length (clipSeconds) in clipMeta,
   * render wall time in clipTimes — so list_clips and the MV importer see a
   * vfx render exactly as they see a generated or imported clip. */
  rememberClip: (name, renderSeconds, meta) => {
    if (!name) return;
    if (renderSeconds) clipTimes.set(name, renderSeconds);
    if (meta) clipMeta.set(name, { ...(clipMeta.get(name) || {}), ...meta });
    saveClipStore();
  },
  /* ⚠ THE TWIN, FOR A STILL RATHER THAN A CLIP. Without it /api/vfx/still
   * writes a real PNG into the image library that the library knows nothing
   * about: no parent, no gallery row, and image_lineage answers on it the
   * way it answered on a document before that was fixed. vfx/routes.js
   * calls this behind a guard and reports `remembered:false` honestly when
   * it is missing, so supplying it is what turns an orphan into a picture. */
  rememberImage: (name, meta) => {
    if (!name) return;
    imageMeta.set(name, { ...(imageMeta.get(name) || {}), ...(meta || {}) });
    saveImageStore();
  },
});

/* The DAW's surface — the same whole-prefix-plus-`handled` bargain as vfx,
 * so an unknown /api/daw path still falls through to the app's own 404.
 * [DAWREC] provenance rides in so recorded takes land as `record` events. */
const stemsBusy = (file) => art.findJob(file, "stems") || (art.current?.kind === "stems" && art.current.file === file);
const stemMix = createStemMix({ config, takes: library.meta, stemsBusy, json, readBody, sameOriginLocalJson });
const dawRoutes = createDawRoutes({ json, readBody, config, provenance: prov, sameOriginLocalJson,
  takes: library.meta, stemsBusy, readStemMix: stemMix.read });
const dawAssistantRoutes = createDawAssistantRoutes({ config });
const sharedCueRoutes = createSharedCueRoutes({ json, readBody, renderAccent: dawRoutes.renderCueAccent });
const scoreRoutes = createScoreRoutes({ json, readBody, config, provenance: prov });
const communityRoutes = createCommunityRoutes({ json, readBody, library, jobs, engine: engineDoor, provenance: prov,
  daw:(body,actor)=>submitStudioJson('/api/daw',body,actor) });
// Workflow modules submit through the ordinary validated API. Keeping a
// receipt for the exact id matters when another song is already rendering.
function jobReceipt(job) { return exactJobReceipt(job, jobs.snapshot()); }
function submitStudioJson(apiPath, body, actor = "system", internalHeaders = {}) {
  return new Promise((resolve, reject) => {
    const payload = Buffer.from(JSON.stringify(body));
    const call = http.request({ hostname: "127.0.0.1", port: config.uiPort, path: apiPath, method: "POST",
      headers: { "content-type": "application/json", "content-length": payload.length,
        ...(actor === "user" ? {} : { "x-aiplay-actor": prov.normalizeActor(actor) }), ...internalHeaders }, timeout: 900_000 }, answer => {
      const chunks = []; answer.on("data", chunk => chunks.push(chunk));
      answer.on("error", reject);
      answer.on("end", () => {
        try {
          const parsed = JSON.parse(Buffer.concat(chunks).toString("utf8"));
          if (answer.statusCode >= 400) throw Object.assign(new Error(parsed.error || `HTTP ${answer.statusCode}`), {
            status: answer.statusCode, definitelyNotQueued: answer.statusCode < 500 });
          resolve(parsed);
        } catch (e) { reject(e); }
      });
    });
    call.on("timeout", () => call.destroy(new Error("Studio did not acknowledge this request. Check its queue before retrying.")));
    call.on("error", reject); call.end(payload);
  });
}
const inspectAuditionSource = createAuditionSourceInspector({ library, outputDir: config.outputDir,
  yueReady: yueStatus, minimaxReady: async () => !!(await models.status()).find(c => c.id === "engine")?.ready,
  apiEnabled: () => !!config.api.enabled });
const auditions = createAuditions({
  dir: path.join(config.paths.appData, "music-auditions"), inspectSource: inspectAuditionSource,
  listSources: async () => Promise.all((await library.list()).map(row => inspectAuditionSource(row.file).catch(e => ({ file: row.file, title: row.title, available: false, reason: e.message })))),
  enqueueReplacement: (body, actor) => submitStudioJson("/api/replace", body, actor),
  cancelJob: id => jobs.cancelById(id),
  verifyCandidate: async take => !!take.sha256 && await audioHash(path.join(config.outputDir, take.file)).catch(() => null) === take.sha256,
  async recordChoice(choice, actor) {
    await prov.append("library", { type: "choice", actor, asset: choice.candidate,
      data: { op: "chorus-audition-keep", ...choice } });
    library.remember(choice.candidate, { audition: { sessionId: choice.sessionId, takeId: choice.takeId, chosenAt: Date.now() } });
    await library.save();
  },
});
const auditionRoutes = createAuditionRoutes({ store: auditions, json, readBody, actorFrom: prov.actorFrom });
jobs.on("update", snap => { auditions.observe(snap).catch(e => console.error(`  [auditions] ${e.message}`)); });
async function trackReplacement(job, replacing) {
  if (replacing) await auditions.result(job.id, { state: "queued", source: job.extendedFrom,
    requestedFrom: job.fromSeconds ?? job.resumeFrames / 25, requestedTo: job.replaceTo,
    seed: job.seed, engine: job.engine || "minimax-music3" });
  if (replacing) await auditions.observe(jobs.snapshot());
}
const musicInputRoutes = createMusicInputRoutes({ json, config, jobs, provenance: prov });
/* POST /api/setup (server/setup/). A finished build is chosen through the same
 * two fields as Settings > Songs > "timed lyrics python", and only after the
 * both-modules probe passed there; the answer is that door's own verdict.
 * With AIPLAY_WHISPER_PYTHON set the environment names the interpreter and
 * wins over the field, so a build would change nothing: it is refused up
 * front, in the same words Settings uses. */
async function qwenRepairBusy() {
  const a = art.status().art;
  if (jobs.current || jobs.queue.length || a?.current || a?.queued) return true;
  const e = await engineDoor.status();
  if (!e.queue) return "Studio could not check the render queue. Try again shortly.";
  return !!(e.running?.length || e.queue?.running || e.queue?.pending
    || e.held?.some((h) => h !== "a chat turn"));
}
const qwenActivation = createQwenActivation({ config, supervisor: comfy, engine: engineDoor,
  readiness: () => qwenImageStatus(), busy: qwenRepairBusy });
const comfyMaintenance = createComfyMaintenance({ config, engine: engineDoor, supervisor: comfy,
  busy: qwenRepairBusy,
  vendor: () => config.torchBackend === "cpu" ? "cpu"
    : vendorOf(config.gpu, config.torchBackend) || gpuStatus()?.vendor || "cpu",
  gpuName: () => gpuStatus()?.name || config.gpu?.name || "",
});
const setupRunner = oneRunner(createSetupRunner({
  appData: config.dataDir,
  vendor: () => gpuStatus()?.vendor || vendorOf(config.gpu, config.torchBackend),
  probe: (py, mods) => probeOne(py, mods),
  currentPython: (id) => (id === "lyrics" ? config.lyrics.python : id === "stems" ? config.systemPython
    : id === FAST_COVER_SETUP ? config.art.fastCoverPython : null),
  blockedBy: (id) => (id === "lyrics" && process.env.AIPLAY_WHISPER_PYTHON
    ? `AIPLAY_WHISPER_PYTHON is set, so timed lyrics run in ${config.lyrics.python} whatever Studio builds. `
      + "Install faster-whisper and stable-ts there, or remove the variable and start Studio again to use the button."
    : stemsBlockedBy(id)),
  save: async (id, py) => {
    if (id === "stems") return saveStemsBuild(py);
    if (id === FAST_COVER_SETUP) {
      config.art.fastCoverPython = py;
      await savePrefs();
      return null;
    }
    if (id !== "lyrics") return null;
    config.lyrics.whisperPython = py;
    config.lyrics.python = whisperPython();
    packageCache = null;
    await savePrefs();
    const got = await probeOne(config.lyrics.python, LYRICS_MODULES).catch(() => ({}));
    return pythonVerdict({ python: config.lyrics.python, chosen: config.lyrics.whisperPython,
      modules: Object.fromEntries(LYRICS_MODULES.map((m) => [m, !!got[m]])) });
  },
}), createEnginePackagesRunner({
  appData: config.dataDir,
  rig: () => config.rig,
  python: () => config.python,
  probe: (py, mods) => probeOne(py, mods),
}), createQwenEngineRunner({
  appData: config.dataDir,
  readiness: () => qwenImageStatus(),
  vendor: () => config.torchBackend === "cpu" ? "cpu"
    : vendorOf(config.gpu, config.torchBackend) || gpuStatus()?.vendor || "cpu",
  gpuName: () => gpuStatus()?.name || config.gpu?.name || "",
  busy: qwenRepairBusy,
  blockedBy: () => config.remoteOnly || config.cloudOnly || config.musicOnly
    ? "Fix Qwen is available in Full Studio with a local engine."
    : process.env.AIPLAY_RIG || process.env.AIPLAY_PYTHON
      ? "This engine is selected by a launch override. Remove that override to let Studio fix Qwen."
      : null,
  activate: (metadata) => qwenActivation.activate(metadata),
}), comfyMaintenance.runner);
const setupRoutes = createSetupRoutes({ json, readBody, sameOriginLocalJson, runner: setupRunner });
const modelAccessSecrets = { get:getSecret, set:setSecret, clear:clearSecret, status:secretStatus };
const huggingFaceLogin = createHuggingFaceLogin({ secrets:modelAccessSecrets });
const localModelAccessRoutes = createLocalModelAccessRoutes({ json, readBody, sameOriginLocalJson, models,
  secrets:modelAccessSecrets, login:huggingFaceLogin, modelsDir:() => config.modelsDir,
  diskFree, uiPort:config.uiPort, enabled:() => !config.remoteOnly && !config.cloudOnly && !config.musicOnly });
const modelLibraryRoutes = createModelLibraryRoutes({config,json,readBody,sameOriginLocalJson,getSecret,setSecret,clearSecret,
  localFiles:async()=>scanBases(await modelBases()),
  localMachine:()=>readMachine(gpuStatus(),ramStatus(),{cpuOnly:cpuOnlyEngine(),vaeMeasured:h3VaeMeasured()}),
  localObjects:()=>config.remoteOnly ? Promise.resolve(null) : engineDoor.objectInfo(),
  busy:()=>!!(jobs.current || jobs.queue.length || art.status().art?.current || [...models.progress.values()].some(p=>p.state==='downloading')) });
/* Fast covers (server/fastcover.js): song covers on the processor. The art
 * queue asks use() for every song cover it queues. */
const fastCovers = createFastCovers({ config, catalog: CATALOG, models, setup: setupRunner, save: () => savePrefs() });
art.fastCovers = fastCovers;
const musicPlanRoutes = createMusicPlanRoutes({ json, readBody });
const listeningRuntime = createListeningLabRuntime({ config, library,
  shelf: async () => scanBases(await modelBases()), probe: probeModel, engine: engineDoor });
// Only library members verified by the calling workflow reach this door.
async function serveReviewedMusic(req, res, name) {
  if (typeof name !== 'string' || path.basename(name) !== name || /[:\\/]|\.\./.test(name)) throw new Error('Choose a library recording.');
  const full = path.join(config.outputDir, name), info = await stat(full);
  return sendFile(req, res, full, { size: info.size, headers: {
    'Content-Type': MIME[path.extname(name).toLowerCase()] || 'application/octet-stream',
    'Accept-Ranges': 'bytes', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': 'sandbox',
  } });
}
const dawPassages = createDawPassages({ dir: path.join(config.paths.appData, 'music-daw-passages'),
  readProject: readDawPassageProject, inspectSource: inspectAuditionSource,
  inspectAudio: listeningRuntime.inspectSource, listSources: async () => (await auditions.list()).sources, auditions });
const dawPassageRoutes = createDawPassageRoutes({ store: dawPassages, json, readBody,
  actorFrom: prov.actorFrom, serveAudio: serveReviewedMusic });
const takeComparisonRoutes = createTakeComparisonRoutes({ json, readBody, actorFrom: prov.actorFrom,
  appData: config.paths.appData, listSongs: () => library.list(), inspectSource: listeningRuntime.inspectSource,
  sourceReceipt: async file => ({ metadata: structuredClone(library.meta.get(file) || {}),
    provenance: await prov.read('library', { asset: file, limit: 100 }) }),
  measureSource: (file, actor) => submitStudioJson('/api/daw', { action: 'analyze', file: path.join(config.outputDir, file), goniometer: false }, actor),
  setFavourite: async (file, value) => { library.setFlag(file, 'starred', value); await library.save(); },
  recordEvent: event => prov.append('library', event), serveAudio: serveReviewedMusic });
async function readWorkflowJob(id) {
  const job = [jobs.current, ...jobs.queue, ...jobs.history].find(row => row?.id === id);
  if (!job) return null;
  const state = job.state === "done" && !job.cached && !filedMusicJobs.has(job.id) ? "composing" : job.state;
  if (state !== "done") return { id: job.id, state, error: job.error || null };
  try {
    const source = await listeningRuntime.inspectSource(job.file);
    return { id: job.id, state, file: source.file, seconds: source.seconds, sha256: source.sha256,
      runId: job.yue?.runId || job.runId || job.id, cached: !!job.cached, artifactReplay: job.yue?.artifactReplay ?? null,
      timings: job.yue?.timings ?? null, error: null };
  } catch (e) { return { id: job.id, state: "failed", error: `The completed audio cannot be verified: ${e.message}` }; }
}
const musicArtifactRoutes = createMusicArtifactRoutes({ json, readBody, actorFrom: prov.actorFrom,
  appData: config.paths.appData,
  listSources: async () => (await library.list()).filter(row => row.engine === "yue2" && row.yueDir)
    .map(row => ({ file: row.file, title: row.title })),
  resolveSource: async file => {
    const meta = library.meta.get(file);
    if (!meta || meta.engine !== "yue2" || !meta.yueDir) throw Object.assign(new Error("Choose a saved Python YuE2 library song."), { status: 400 });
    const [root, dir] = await Promise.all([realpath(path.join(config.outputDir, "yue2")), realpath(meta.yueDir)]);
    const rel = path.relative(root, dir);
    if (!rel || rel.startsWith("..") || path.isAbsolute(rel)) throw new Error("The saved run is outside Studio's YuE2 output folder.");
    const source = await listeningRuntime.inspectSource(file);
    return { file, dir, engine: "yue2", title: source.title, sourceHash: source.sha256, runId: meta.runId || path.basename(dir) };
  },
  submitReplay: async ({ spec, actor }) => {
    const ready = await yueStatus();
    if (!ready.installed) throw new Error(`YuE2 is not ready: ${(ready.why || []).join(" ")}`);
    const chosen = fit(spec.wantSeconds, { capability: await cudaCapability() });
    const job = jobs.enqueue({ ...spec, actor, stages: { cover: false, stems: false, lrc: false, video: false },
      rung: { id: chosen.rung.id, label: chosen.rung.label, ...rungArgs(chosen.rung.id) } });
    return { job: jobReceipt(job) };
  },
  readJob: readWorkflowJob, cancelJob: id => jobs.cancelById(id),
  record: (data, actor) => prov.append("library", { type: "edit", actor, asset: data.source, data }),
});
const listeningLabRoutes = createListeningLabRoutes({ json, readBody, actorFrom: prov.actorFrom,
  appData: config.paths.appData, ...listeningRuntime,
  submitGenerate: ({ request, actor }) => submitStudioJson("/api/generate", { ...request, postprocess: false }, actor),
  readJob: readWorkflowJob, cancelJob: id => jobs.cancelById(id),
  recordEvent: event => prov.append("library", event),
});
const musicWorkflowRoutes = createMusicWorkflowRoutes({
  config, engine: engineDoor, songToScore, json, readBody, provenance: prov,
  submitGenerate: ({ request, actor }) => submitStudioJson("/api/generate", request, actor),
  readJob: async id => {
    const job = [jobs.current, ...jobs.queue, ...jobs.history].find(row => row?.id === id);
    if (!job) return null;
    const meta = job.file ? library.meta.get(job.file) : null;
    const present = job.file ? await stat(path.join(config.outputDir, job.file)).then(s => s.isFile() && s.size > 0, () => false) : false;
    return { id: job.id, status: job.state === "done" && !present ? "composing" : job.state,
      file: present ? job.file : null, error: job.error || null,
      durationSeconds: meta?.durationSeconds ?? job.audioSeconds ?? job.durationSeconds ?? null,
      score: meta?.score || null };
  },
  capabilities: async () => {
    const [python, native] = await Promise.allSettled([yueStatus(), ggufSetup.status()]);
    return [{ id: "yue2", suppliedAbc: true, ready: python.status === "fulfilled" && !!python.value.installed,
      reason: python.status === "fulfilled" ? (python.value.why || []).join(" ") || null : python.reason.message },
    { id: "yue2-gguf", suppliedAbc: true, ready: native.status === "fulfilled" && !!native.value.ready,
      reason: native.status === "fulfilled" ? native.value.message || null : native.reason.message }];
  },
});
const collabPlanningRoutes = createCollabPlanningRoutes({
  json, readBody, appData: config.paths.appData,
  readProject: readMvProject,
  readPeers: () => collabRoster.roster({ appData: config.paths.appData }),
  readOrders: () => book.listOrders({ outDir: path.join(config.outputDir, "collab"), side: "out" }),
  actorFrom: prov.actorFrom,
  resolveKitCue: musicWorkflowRoutes.resolveKitCue,
});
const imageEditor = createImageEditor({
  imageDir: IMAGE_DIR, inputDir: config.inputDir, coverDir: COVER_DIR, python: config.python,
  async preflight(options) {
    await stageQwenReferences(options.refImages, {
      inputDir: config.inputDir, coverDir: COVER_DIR, imageDir: IMAGE_DIR,
    });
    const readiness = await qwenImageStatus({ options });
    if (!readiness.ready) throw new Error(readiness.error || "Qwen Image is not ready.");
  },
  generate: (options, actor) => requestImageAndWait({
    art, options, actor,
    async submit(body, who) {
      // The editor flattens its own extra references. Its frozen source keeps
      // its alpha, which a masked edit composites through.
      const response = await fetch(`http://127.0.0.1:${config.uiPort}/api/image`, {
        method: "POST", headers: { "Content-Type": "application/json", "x-aiplay-actor": who || "system" },
        body: JSON.stringify({ ...body, refAlpha: "keep" }), signal: AbortSignal.timeout(120_000),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "The image request was refused.");
      return result;
    },
  }),
  async register(name, metadata, actor) {
    imageMeta.set(name, { ...metadata, at: Date.now(), durationMs: null });
    await saveImageStore();
    provNote("library", {
      actor, type: "edit", asset: `images/${name}`,
      data: { op: metadata.operation, model: QWEN_IMAGE_ENGINE,
        derivedFrom: metadata.generatedFrom ? `images/${metadata.generatedFrom}` : undefined,
        source: metadata.derivedFrom ? `images/${metadata.derivedFrom}` : undefined,
        documentId: metadata.documentId, masked: metadata.masked,
        seed: metadata.seed, runId: metadata.runId },
    });
  },
  async documentChanged(event, actor) {
    provNote("library", {
      actor, type: "edit", asset: `documents/${event.documentId}`,
      data: { op: `qwen-${event.action}`, jobId: event.id,
        layerId: event.layerId, candidate: `images/${event.candidate}` },
    });
  },
});
const avatarRoutes = createAvatarRoutes({ json, directory: path.join(config.outputDir, 'avatars'), provenance: prov });
const standRigRoutes = createStandRigRoutes({ json, readBody, sameOriginLocalJson });
const standRigPsdRoutes = createStandRigPsdRoutes({
  json, readBody, sameOriginLocalJson, imageDir: IMAGE_DIR, python: config.python,
  onExport: ({ name, documentId, layers }, req) => provNote("library", {
    actor: prov.actorFrom(req), type: "export", asset: `images/_standrig/${name}`,
    data: { op: "document.standrig-psd", documentId, layers },
  }),
});
const weightTransferRoutes = createWeightTransferRoutes({json, directory:path.join(config.outputDir,'avatar-weight-transfer'), provenance:prov});
const avatarFitAssets = createAvatarService({directory:path.join(config.outputDir,'avatars')});
const avatarFittingRoutes = createAvatarFittingRoutes({json,directory:path.join(config.outputDir,'avatar-fitting'),inspectAsset:avatarFitAssets.file,provenance:prov});

/* The Video lab. It needs the art runner (an arm is awaited by the clip event
 * the runner emits, not by polling a directory) and the same rememberClip the
 * compositor uses — so a comparison arm is tagged into clipMeta exactly the way
 * every other clip maker tags one, and /api/clips shows the group without
 * knowing this subsystem exists. */
const videoLabRoutes = createVideoLabRoutes({
  /* The guard POST /api/video uses: a comparison switches the engine and
   * queues renders, and set_knob saves video settings. */
  json, readBody, art, sameOriginLocalJson,
  rememberClip: (name, renderSeconds, meta) => {
    if (!name) return;
    if (renderSeconds) clipTimes.set(name, renderSeconds);
    if (meta) clipMeta.set(name, { ...(clipMeta.get(name) || {}), ...meta });
    saveClipStore();
  },
});

/* THE EAR — the DAW's critique loop. Its own prefix under /api/daw/ear, so it
 * mounts BEFORE the DAW's mount (which owns /api/daw and falls through on
 * anything it does not recognise) and stays a three-line seam for the merge. */
const earRoutes = createEarRoutes({ json, readBody, config, provenance: prov });

/* The welcome window's surface: the capability catalogue, the showcase read off
 * this disk, and the first-run flag. Two dependencies, both of them this file's
 * own helpers — everything else it needs it reads from config. */
const welcomeRoutes = createWelcomeRoutes({ json, readBody, sameOriginLocalJson });

/* Chat v1. Two dependencies, both of them this file's own helpers; the model it
 * runs, the tools it can call and where it keeps its conversations all come
 * from config and from the engine door. */
/* Cloud language models (the Agent page): one registry shared by the Chat tab,
 * Simple mode and /api/llm, so a key saved on one screen is live on all three. */
const cloud = createCloud({
  config,
  secrets: { get: getSecret, set: setSecret, has: hasSecret, clear: clearSecret, status: secretStatus },
  usageFile: path.join(config.paths.appData, "llm-usage.json"),
});
const llmRoutes = createLlmRoutes({ json, readBody, cloud, config });
/* My pages (server/pages.js): a person's own AI-built pages, kept in app data.
 * Besides the API rows it offers the engine's own language models (the Chat
 * menu's local rows), run through the engine door like any local job, and
 * refused while a render holds the card. A page is long, so the budget is
 * 12k tokens and 15 minutes rather than the chat's 700 and 4. */
const pagesLocalModels = createChatModels({ engine: engineDoor, config, key: "pagesModel", fallbackKey: ["chatModel"], gpu: gpuStatus });
const myPages = createPages({ dir: path.join(config.dataDir, "pages"), cloud, local: {
  models: async () => {
    const st = await pagesLocalModels.status().catch(() => null);
    return st && !st.offline ? st.models : null;
  },
  complete: async (file, prompt) => {
    const m = (await pagesLocalModels.list().catch(() => null))?.find((x) => x.file === file);
    if (!m) throw new Error("The engine cannot load that model now. Start the engine, or pick another model.");
    return createQwenModel({ engine: engineDoor, maxLength: 12000, timeoutMs: 900_000, resolve: async () => m })(prompt, { label: "my page" });
  },
  busy: async () => {
    if (jobs.current) return `A song is rendering ("${jobs.current.title || "untitled"}").`;
    if (art.current) return "A picture or clip is rendering.";
    const door = await engineBusy(engineDoor).catch(() => null);
    return door?.blocked ? door.why : null;
  },
} });

/* Voice prompts (server/voice.js): the mic button in Chat and My pages. A
 * recording, transcribed by the timed-lyrics whisper on the art queue (kind
 * "whisper", so it never shares the card with a render), then deleted. */
const transcribeVoice = createVoiceTranscriber({
  art, dir: path.join(config.paths.appData, "voice-prompts"),
  checkSetup: () => {
    const noPython = whisperPythonMissing(config.lyrics.python);
    if (noPython) throw Object.assign(new Error(noPython), { setup: process.env.AIPLAY_WHISPER_PYTHON ? null : "lyrics" });
  },
});
const voiceRoute = createVoiceRoute({ json, readBody, sameOriginLocalJson, transcribe: transcribeVoice });

/* Comfy Router (the launcher's "Use Comfy API" mode): hosted models on the
 * user's own Comfy key and credits. Mounted only in that mode, so full Studio
 * has no route that can spend a credit. */
/* The key, decrypted once. secrets.js decrypts through DPAPI in a new
 * powershell.exe per call, and the client asks on every poll of every run;
 * dropped by the page's own save and forget, the only two ways it changes.
 * ⚠ A GENERATION, NOT JUST A CLEAR. A save takes ~300 ms (read the store,
 * encrypt in powershell, write), and a poll that started reading during it
 * decrypted the OLD file and cached it after the clear: every later run was
 * submitted and polled on the old key until Studio restarted. The generation
 * moves before AND after each write, so a read that began before the write
 * finished never stores what it read. */
const { getKey: getRouterKey, drop: dropRouterKey } = routerKeyCache(() => getSecret(ROUTER_KEY));
const routerClient = createRouterClient({ getKey: getRouterKey });
const routerJobs = createRouterJobs({
  client: routerClient,
  dir: path.join(config.paths.appData, "router"),
  outDir: path.join(config.outputDir, "router"),
});
/* sameOriginLocalJson: the one rule for a request that spends or chooses
 * what runs here. The routes check the Host themselves before anything. */
const routerRoutes = config.cloudOnly ? createRouterRoutes({
  json, readBody, config, sameOriginLocalJson,
  secrets: { has: hasSecret, status: secretStatus,
    set: async (name, value) => { dropRouterKey(); try { return await setSecret(name, value); } finally { dropRouterKey(); } },
    clear: async (name) => { dropRouterKey(); try { return await clearSecret(name); } finally { dropRouterKey(); } } },
  client: routerClient,
  catalog: createCatalog({ dir: path.join(config.paths.appData, "router") }),
  jobs: routerJobs,
}) : null;
const chatRoutes = createChatRoutes({ json, readBody, config, cloud, gpu: gpuStatus });
/* No strong graphics card? Friend first, then your own key (server/
 * cloud-switch.js): GET /api/cloud reads the order, the paid switch and both
 * keys; POST sets the switch through applyApiConfig, the same writer as POST
 * /api/apimode, and saves or forgets the Comfy key with the Comfy page's own
 * free check. Mounted in every mode: saving a key spends nothing, and the
 * Comfy key is still only USED by the launcher's Use Comfy API mode. */
const cloudRoutes = createCloudRoutes({
  json, readBody, config, sameOriginLocalJson,
  hosted: {
    status: async () => {
      const st = await apiStatus();
      const prov = PROVIDERS[st.provider] || PROVIDERS.fal;
      return { ...st, key: await secretStatus(prov.keyName).catch(() => ({ set: false })) };
    },
    configure: (patch) => applyApiConfig(patch),
  },
  comfy: {
    status: () => secretStatus(ROUTER_KEY).catch(() => ({ set: false })),
    save: async (key) => {
      if (!/^\S{16,400}$/.test(key)) return { error: "That does not look like a Comfy API key." };
      try { await routerClient.listModels({ key }); }
      catch (e) { return { error: e.type === "unauthorized" ? "Comfy did not accept that key." : e.message }; }
      dropRouterKey();
      try { return await setSecret(ROUTER_KEY, key); } finally { dropRouterKey(); }
    },
    forget: async () => { dropRouterKey(); try { await clearSecret(ROUTER_KEY); } finally { dropRouterKey(); } },
  },
});

/* Saved galleries (styles, lyrics, Simple descriptions, chat prompts) and the
 * Enhance button (server/prompt-tools.js). Enhance asks its own chosen model —
 * saved as enhanceModel, falling back to Simple mode's and then Chat's — and a
 * local one is refused while a render holds the card. */
const enhanceModels = createChatModels({ engine: engineDoor, config, key: "enhanceModel",
  fallbackKey: ["chatModelMusic", "chatModel"], cloud, gpu: gpuStatus });
const promptToolRoutes = createPromptToolRoutes({
  json, readBody,
  gallery: createGallery({ file: path.join(config.paths.appData, "prompt-gallery.json") }),
  enhancer: createEnhancer({
    models: enhanceModels,
    ownChoice: () => config.enhanceModel || null,
    ask: createQwenModel({ engine: engineDoor, resolve: enhanceModels.resolve, cloud, maxLength: 1400 }),
    cardBusy: async () => {
      if (jobs.current) return `A song is rendering ("${jobs.current.title || "untitled"}").`;
      if (art.current) return "A picture or clip is rendering.";
      // The engine's own answer: not up yet (music-only has no ComfyUI), or which render holds the card.
      const door = await engineBusy(engineDoor).catch(() => null);
      if (door?.blocked) return door.why;
      return null;
    },
  }),
});

/* WHISPER AS A TOOL (server/whisper.js): transcribe or time any library song,
 * clip or file in the output folder, through the art queue (kind "whisper")
 * in the timed-lyrics python, and choose the model both use. */
const whisperRoutes = createWhisperRoutes({
  json, readBody, sameOriginLocalJson, art, config, probe: probeOne, modules: LYRICS_MODULES,
  savePrefs, lrcDir: LRC_DIR, clipDir: CLIP_DIR,
});

/* THE ENGINE DOOR's public side. Same whole-prefix-plus-`handled` bargain as
 * vfx and the DAW, and it gets the same `rememberClip` closure every other clip
 * maker gets — so a render driven by a script or an agent lands in the clip
 * library tagged exactly the way a render driven by the Render button does, and
 * /api/clips shows it without knowing this subsystem exists.
 *
 * ⚠ The engine port is NOT among the things this route may return. That is not
 * a convention here, it is asserted at runtime on the `status` and `identity`
 * responses by server/engine/client_test.js. */
const engineRoutes = createEngineRoutes({
  json, readBody, config, provenance: prov, engine: engineDoor, comfy,
  maintenance: comfyMaintenance, sameOriginLocalJson,
  IMAGE_DIR, CLIP_DIR,
  rememberClip: (name, renderSeconds, meta) => {
    if (!name) return;
    if (renderSeconds) clipTimes.set(name, renderSeconds);
    if (meta) clipMeta.set(name, { ...(clipMeta.get(name) || {}), ...meta });
    saveClipStore();
  },
  /* A picture adopted with a fingerprint (a RunPod render): its row, so the
   * minors rule reads what it was made as when it is edited or referenced. */
  rememberImage: (name, meta) => {
    if (!name) return;
    imageMeta.set(name, { ...(imageMeta.get(name) || {}), ...(meta || {}) });
    saveImageStore();
  },
});
/* The one line that closes the last seam in the door: until this runs, a
 * dispatch with `adopt` on records `adoptedAs: null` because nothing in the
 * client knows where this app's shelves are. It is registered here rather than
 * injected at construction because the client is a module-level singleton and
 * CLIP_DIR, IMAGE_DIR and the closure above are all built in this file. */
engineDoor.setAdopter(engineRoutes.adopt);
/* RUNPOD, in its own launch mode only (config.remoteOnly). A Pod bills by the
 * hour and its account routes can create one, so full Studio never builds these
 * routes: /api/runpod answers there with a refusal naming the mode. Results
 * are adopted into the same library as a local render; audio goes to the
 * music library under a runpod- name. */
const cloudQueueFile = path.join(config.dataDir, "runpod", "paused-music-queue.json");
const cloudQueueSave = cloudJSONStore(cloudQueueFile);
let cloudQueueSignature = null;
const savePausedCloudQueue = async () => {
  const signature = JSON.stringify(jobs.queue);
  if (signature === cloudQueueSignature) return;
  await cloudQueueSave({ jobs: JSON.parse(signature) }); cloudQueueSignature = signature;
};
jobs.on("update", () => {
  if (config.remoteOnly && jobs.cloudQueuePaused) savePausedCloudQueue().catch(() => console.warn("  [cloud] The paused queue could not be saved."));
});
const remoteRoutes = config.remoteOnly ? createRemoteRoutes({ config, getSecret, setSecret, clearSecret, savePrefs,
  append: prov.append, actorFrom: prov.actorFrom, sameOriginLocalJson,
  localActivity: () => ({ active: !!jobs.current, queued: jobs.cloudQueuePaused ? 0 : jobs.queue.length }),
  pauseQueuedWork: async () => {
    jobs.pauseCloudQueue();
    cloudQueueSignature = null; await savePausedCloudQueue();
  },
  resumeQueuedWork: async () => {
    const file = cloudQueueFile;
    const saved = await readCloudJSON(file, { jobs: [] });
    const known = new Set([...jobs.queue, ...jobs.history, ...(jobs.current ? [jobs.current] : [])].map(j => j.id));
    for (const job of saved.jobs || []) if (typeof job.id === "string" && !known.has(job.id)) { jobs.queue.push({ ...job, state: "queued" }); known.add(job.id); }
    await cloudQueueSave({ jobs: [] }); cloudQueueSignature = null; jobs.resumeCloudQueue();
  },
  setSchedulingBlocked: value => { jobs.cloudStopping = !!value; },
  cancelLocal: async () => {
    for (const job of [...jobs.queue]) await jobs.cancelById(job.id);
    if (jobs.current) await jobs.cancel();
    if (jobs.cloudQueuePaused) { cloudQueueSignature = null; await savePausedCloudQueue(); }
  },
  adopt: async (details) => {
    if (/\.(wav|flac|mp3|ogg|opus)$/i.test(details.output.file)) {
      /* "aiplay_" first: the library lists only its own prefixes (library.js
       * PREFIXES), and a "runpod-" name never appeared in it. */
      const name = `aiplay_runpod_${details.runId}_${path.basename(details.output.file)}`;
      await rename(path.join(config.outputDir, details.output.subfolder, details.output.file), path.join(config.outputDir, name));
      library.remember(name, { title: details.record.label || name, engine: "runpod", runId: details.runId });
      await library.save();
      return name;
    }
    return engineRoutes.adopt(details);
  },
}) : null;
/* MUSIC ON THE POD: the queue builds the same graph it builds for this PC and
 * hands it here instead of to the local engine (jobs.js #runRemote). The song
 * comes back through the adopt above (audio -> the library) and is filed by the
 * queue's usual "done" path, title, tags and all. */
if (remoteRoutes) jobs.setRemote(async ({ graph, label, actor, isCancelled, onState }) => {
  const c = await remoteRoutes.start();
  if (isCancelled()) {
    const error = new Error("Stopped before the Pod job was submitted.");
    error.remoteState = "cancelled";
    throw error;
  }
  const sent = await c.submit({ graph, bindings: [], label: `AIPLAY music · ${label || "song"}`, actor, fromQueue: true });
  return await awaitRemoteMusicJob({ client: c, sent, isCancelled, onState });
});

/* THE ENGINE'S OWN BACKSTOP ASKS HERE. server/comfy_nodes/aiplay_safety_gate.py
 * sends every graph posted to the engine (including through a revealed or
 * pinned port, which never passes through this process) to POST
 * /api/safety/check with the per-boot token the supervisor gave it. */
const safetyRoutes = createSafetyRoutes({ json, readBody, token: BACKSTOP_TOKEN });

/* ⚠ MODULE SCOPE, BECAUSE THE HANDLER BELOW RUNS PER REQUEST. This was first
 * written beside adoptEngineImage, which READS like module scope and is not -
 * it lives inside the createServer callback. Every request re-declared this as
 * null, so every preview spawned a fresh python, paid the 258 ms handshake the
 * worker exists to avoid, and leaked the process: previews measured ~400 ms
 * against the 65 ms a warm worker actually does, and ten interpreters were left
 * behind. A worker that is never warm looks exactly like a slow one.
 *
 * Started by whoever previews first, so a studio that never opens the image
 * editor never pays for it. */
let _imgWorker = null;
function imgWorker() {
  if (!_imgWorker) _imgWorker = new ImgWorker(config.python, { onLog: (m) => console.log(m) });
  return _imgWorker;
}

/* ⚠ THIS PC'S STUDIO ANSWERS ONLY ITS OWN ADDRESS, ON EVERY ROUTE (review of
 * the port, 2026-10-08). Studio listens on 127.0.0.1 alone, but a page on a
 * DNS name that a rebinding attack points at 127.0.0.1 reaches it with that
 * name as the Host and, for a GET, no Origin. /api/runpod refused it already
 * (remote-routes.js), and the doors that choose what runs refuse it through
 * sameOriginLocalJson; a GET elsewhere did not, so such a page could read
 * /api/provenance (every non-private render's full prompt), /api/images and
 * the pictures and clips themselves. The Host is what such a page cannot fake,
 * so every request is asked first, and so is the live socket (wss below). */
const foreignHost = (req) => !localUiHost(req, config.uiPort);
/* On the local network only when the launcher asked for it, and then only for
 * a device holding the access key (server/lan.js): it is admitted as this PC's
 * own page, so every rule below still applies to it. */
const LAN = lanConfig();
const lanGate = LAN.on ? createLanGate({ key: LAN.key, port: config.uiPort }) : null;
const server = http.createServer(async (req, res) => {
  if (lanGate && lanGate.http(req, res) === "handled") return;
  if (foreignHost(req)) {
    return json(res, 403, { error: "Studio answers only on this PC's own address (127.0.0.1, localhost or [::1] on its port)." });
  }
  /* ⚠ NO OTHER WEBSITE MAY CHANGE ANYTHING HERE (security review, 2026-10-12).
   * The money doors were already same-origin JSON only (sameOriginLocalJson),
   * but the project, DAW, VFX, library, trash, import and render doors read any
   * body: a page the person happened to have open could POST
   * '{"action":"delete","slug":"…"}' with mode 'no-cors' and the route ran.
   * A browser always names the page a cross-site request comes from (Origin,
   * Sec-Fetch-Site); Studio's own page names this address, and local clients
   * (MCP, the launcher, curl) name none. So every request that is not a read
   * is refused when a browser says it comes from somewhere else. */
  if (req.method !== "GET" && req.method !== "HEAD") {
    const origin = req.headers.origin;
    const site = String(req.headers["sec-fetch-site"] || "");
    if ((origin !== undefined && origin !== `http://${req.headers.host}`) || (site && site !== "same-origin" && site !== "none")) {
      return json(res, 403, { error: "Refused: this request came from another website. Studio only takes changes from its own page or a program on this PC." });
    }
  }
  const url = new URL(req.url, "http://localhost");
  const p = url.pathname;
  if (await modelLibraryRoutes(req,res,url)) return;

  try {
    if (p === "/api/runpod" || p.startsWith("/api/runpod/")) {
      if (!remoteRoutes) return json(res, 404, { error: "RunPod rendering is the launcher's RunPod GPU mode. Start Studio from there to use it." });
      if (await remoteRoutes(req, res, url)) return;
    }
    /* Video Workflow — the whole music-video pipeline, additive. Claims only
     * its own prefix and returns false otherwise, so upstream routing below is
     * untouched and a rebase never has to reason about it. */
    if (p === "/api/mv" || p.startsWith("/api/mv/")) {
      if (await mvRoutes.handle(p, req, res, url)) return;
    }
    if (p.startsWith("/api/production-assistant/") && await productionAssistant(req, res, url)) return;

    /* The engine door. Owns /api/engine and its one documented alias, and
     * answers `handled`, so an unknown /api/engine/... path still falls
     * through to the app's own 404. */
    if (p === "/api/engine" || p.startsWith("/api/engine/")) {
      if (await engineRoutes(req, res, url)) return;
    }
    if (p === "/api/h3-refmods") {
      if (await h3RefModRoutes(req, res, url)) return;
    }
    if (p === "/api/safety/check") {
      if (await safetyRoutes(req, res, url)) return;
    }

    // ---- API ------------------------------------------------------------
    if (p === '/api/standrig') {
      return standRigRoutes(req, res);
    }
    if (p === '/api/images/standrig-psd' || p.startsWith('/api/images/standrig-psd/')) {
      return standRigPsdRoutes(req, res, url);
    }
    if (p === '/api/avatars' || p.startsWith('/api/avatars/')) {
      if (await avatarRoutes(req, res, url)) return;
    }
    if (p === '/api/avatar-weight-transfer') {
      if (await weightTransferRoutes(req, res, url)) return;
    }
    if (p === '/api/avatar-fitting' || p.startsWith('/api/avatar-fitting/')) {
      if (await avatarFittingRoutes(req, res, url)) return;
    }
    if (p === "/api/music-input") {
      if (await musicInputRoutes(req, res, url)) return;
    }
    if (p === "/api/setup") {
      if (await setupRoutes(req, res, url)) return;
    }
    if (p === "/api/music-plan") {
      if (await musicPlanRoutes(req, res, url)) return;
    }
    if (p === "/api/collab/plan") {
      if (await collabPlanningRoutes(req, res, url)) return;
    }
    if (p === "/api/images/document-preview" && req.method === "POST") {
      try { return json(res, 200, await imageEditor.preview(await readBody(req))); }
      catch (error) { return json(res, 400, { error: error.message }); }
    }
    if (p === "/api/images/ai-edit" && req.method === "POST") {
      try {
        const b = await readBody(req);
        /* ⚠ THE MINORS RULE, before the editor prepares anything. The picture
         * being edited is pixels; the prompt it was made from (and whatever it
         * was derived from) is read as context, so an edit instruction on a
         * picture of a child is judged with that child in view. The render
         * itself goes through /api/image and the engine door, which check the
         * words again. */
        if (!b?.action || b.action === "create") {
          /* A document is edited as a whole: its layers' own library pictures
           * are what it was made from. */
          const editLineage = lineage([b?.source, ...(Array.isArray(b?.refImages) ? b.refImages : []),
            ...(b?.documentId ? await documentSources(b.documentId) : [])]);
          const refused = safetyRefusal({
            door: "api.images.ai-edit", actor: prov.actorFrom(req), texts: [String(b?.prompt || "")],
            context: editLineage.texts, flags: editLineage.flags,
          });
          if (refused) return json(res, 422, refused);
        }
        return json(res, 200, await imageEditor.request(b, prov.actorFrom(req)));
      }
      catch (error) { return json(res, 400, { error: error.message }); }
    }
    /* ⚠ THE DOOR THAT WAS NEVER HUNG. server/score/ shipped with 2451 lines and
     * 1287 passing assertions across four suites, and none of it was reachable:
     * nothing here dispatched to it, so /api/score answered the app's own 404
     * while every test went on passing. The suites call the handler directly,
     * which proves the module works and says nothing about whether anything
     * calls it — the same shape as a guard that matches nothing and reports
     * success, one level up. Found by asking the running server for a score
     * list rather than by running the tests again. */
    if (p === "/api/score" || p.startsWith("/api/score/")) {
      if (await scoreRoutes(req, res, url)) return;
    }
    if (p.startsWith('/api/music-tools') && req.method === 'POST' && !sameOriginLocalJson(req)) return json(res,403,{error:'Music tools are available to Studio and local clients.'});
    if (await communityRoutes(req, res, url)) return;
    if (await stemMix.handle(req, res, url)) return;
    if (await auditionRoutes(req, res, url)) return;
    if (p === '/api/music-daw-passages' && req.method === 'POST' && !sameOriginLocalJson(req)) return json(res,403,{error:'DAW passage changes are only accepted from Studio\'s own page or a local client.'});
    if (await dawPassageRoutes(req, res, url)) return;
    if (p === '/api/music-take-comparison' && req.method === 'POST' && !sameOriginLocalJson(req)) return json(res,403,{error:'Take comparison changes are only accepted from Studio\'s own page or a local client.'});
    if (await takeComparisonRoutes(req, res, url)) return;
    if (p === '/api/music-cues' && req.method === 'POST' && !sameOriginLocalJson(req)) return json(res,403,{error:'Shared cue changes are only accepted from Studio\'s own page or a local client.'});
    if (await sharedCueRoutes(req, res, url)) return;
    if (await musicWorkflowRoutes(req, res, url)) return;
    if (await musicArtifactRoutes(req, res, url)) return;
    if (await listeningLabRoutes(req, res, url)) return;
    if (p === "/api/vfx" || p.startsWith("/api/vfx/")) {
      if (await vfxRoutes(req, res, url)) return;
    }

    if (p.startsWith("/api/daw-assistant/")) {
      if (await dawAssistantRoutes(req, res, url)) return;
    }

    if (p === "/api/daw/ear" || p.startsWith("/api/daw/ear/")) {
      if (await earRoutes(req, res, url)) return;
    }

    if (p === "/api/daw" || p.startsWith("/api/daw/")) {
      if (await dawRoutes(req, res, url)) return;
    }

    /* The Video lab owns exactly one path and answers `handled`, so an unknown
     * one still falls through to the app's own 404. */
    if (p === "/api/videolab") {
      if (await videoLabRoutes(req, res, url)) return;
    }

    /* The welcome window. Same whole-prefix-plus-`handled` bargain as the rest,
     * so an unknown /api/welcome path still falls through to the app's 404. */
    if (p === "/api/welcome" || p.startsWith("/api/welcome/")) {
      if (await welcomeRoutes(req, res, url)) return;
    }

    /* Chat. Same bargain, and note that POST /api/chat answers with an EVENT
     * STREAM rather than JSON — it writes its own head and ends its own
     * response, so nothing below it may touch `res` after it returns true. */
    if (p === "/api/chat" || p.startsWith("/api/chat/")) {
      if (await chatRoutes(req, res, url)) return;
    }
    if (p === "/api/llm" || p === "/api/llm/models") {
      if (await llmRoutes(req, res, url)) return;
    }
    if (p === "/api/pages" || p.startsWith("/api/pages/")) {
      if (await myPages.handle(req, res, url, { json, readBody, sameOriginLocalJson })) return;
    }
    if ((p === '/api/models/access' || p === '/api/models/access/callback') && await localModelAccessRoutes(req, res, url)) return;
    if (p === "/api/voice" && await voiceRoute(req, res, url)) return;
    if (routerRoutes && (p === "/api/router" || p.startsWith("/api/router/"))) {
      if (await routerRoutes(req, res, url)) return;
    }
    if (p === "/api/cloud") {
      if (await cloudRoutes(req, res, url)) return;
    }
    if (p === "/api/gallery" || p === "/api/enhance") {
      if (await promptToolRoutes(req, res, url)) return;
    }
    if (p === "/api/whisper") {
      if (await whisperRoutes(req, res, url)) return;
    }

    /* WHICH BUILD, AND IS THERE A NEWER ONE.
     *
     * GET answers from what this build already carries — git or the stamp in
     * the zip — and touches no network. POST {action:"check"} is the only part
     * that asks GitHub, and only when a person presses the button; its answer
     * is kept for an hour. The protocol number rides along because it is what
     * Collab compares, and a screen showing one should show the other. */
    if (p === "/api/version") {
      if (req.method === "POST") {
        const b = await readBody(req);
        if (b.action !== "check") return json(res, 400, { error: "unknown action" });
        const r = await checkUpdates({ force: true });
        return json(res, 200, { version: appVersion(), line: versionLine(), update: r, says: updateSentence(r) });
      }
      const last = lastCheck();
      return json(res, 200, { version: appVersion(), line: versionLine(), update: last, says: last ? updateSentence(last) : "" });
    }

    if (p === "/api/status") {
      /* Before anything below reads config.music.engine: an unchosen default
       * follows the disk (machineDefaults), so the page and studio_status name
       * what will actually run. */
      const defaults = await machineDefaults().catch(() => null);
      return json(res, 200, {
        engine: {
          ready: comfy.ready,
          /* Why it is not running, when it is not: { message, at, gaveUp }. */
          failure: comfy.ready ? null : comfy.failure,
          backend: comfy.assertBackend(),
          torch: comfy.backend.torch,
          device: comfy.backend.device,
          /* The AMD/Intel launch fix (PyTorch attention + CUDA graphs off):
           * the setting, the card it was decided by, and whether this launch
           * carries it. Changed in the launcher's Advanced settings. */
          fix: { mode: config.comfy.amdFix, vendor: vendorOf(config.gpu, config.torchBackend), applies: hasAmdMusicFix(studioLaunchArgs()) },
        },
        config: {
          steps: config.sampling.steps,
          shift: config.sampling.shift,
          cfg: config.sampling.cfg,
          realtimeRatio: config.speed.realtimeRatio,
          /* WHICH MUSIC ENGINE, and what it can actually do.
           *
           * Sent as data rather than left for the screen to hardcode, for the
           * same reason the video engines are (see the comment at `engines`
           * below): the screen kept its own copy of engine facts once and the
           * copy went stale the day a build was added.
           *
           * The capability flags matter more here than they do for video,
           * because two of them make a control ACTIVELY WRONG rather than
           * merely unused:
           *   sectionTags     — whether the tag buttons ([Verse], [Chorus], …)
           *                     are shown; every current engine takes them.
           *   audioReference  — the vendor states YuE2 "exposes no
           *                     audio-reference, phoneme-alignment, or
           *                     local-inpainting argument", so the field
           *                     cannot be honoured at all.
           * and one changes what the ETA line may claim:
           *   warmCache       — the preview x0.45 and re-roll x0.6 multipliers
           *                     are MiniMax AR-cache facts. A subprocess engine
           *                     has no such cache, so a re-roll there costs
           *                     full price and the estimate must say so. */
          musicEngine: config.music.engine,
          musicPrecision: config.music.precision,
          musicYue2Checkpoint: config.music.yue2Checkpoint,
          musicYue2Lora: config.music.yue2Lora,
          musicYue2LoraStrength: config.music.yue2LoraStrength,
          musicYue2LoraClip: config.music.yue2LoraClip,
          musicYue2LoraClipStrength: config.music.yue2LoraClipStrength,
          musicComputer: config.remoteOnly ? await remoteRoutes.musicState() : null,
          musicAceModel: config.music.aceModel,
          musicAceLm: config.music.aceLm,
          musicAceLora: config.music.aceLora,
          musicAceLoraStrength: config.music.aceLoraStrength,
          musicModels: await musicModelChoices(),
          /* Who chose each default: {key, value, chosenBy "machine"|"you", why}.
           * studio_status returns it; the receipts and Settings read it. */
          defaults,
          musicOnly: config.musicOnly,
          /* Simple or Advanced, and who chose (UI_PLAN E1). web/level.js reads
           * the same through /api/welcome, which also carries the tooltips. */
          ui: { level: config.ui.level, levelBy: config.ui.levelBy },
          // The launcher's "Use Comfy API" mode: the web app shows the Comfy API page only.
          cloudOnly: !!config.cloudOnly,
          // The launcher's "RunPod GPU" mode: Images and Video render on the saved Pod.
          remoteOnly: !!config.remoteOnly,
          engineExpected: comfyWanted,
          /* The real-audio tokenizer (musicYue2Tokenizer): with it on disk,
           * Continue works on any track in the library, not only on takes. */
          tokenizer: await tokenizerStatus(),
          musicEngines: Object.fromEntries(await Promise.all(Object.entries(config.music.engines).map(async ([k, e]) => [k, {
            label: e.label, runtime: e.runtime, capability: e.capability,
            ...(k === "yue2" ? await yueStatus().then(s => ({
              ready: s.installed, readinessNote: yueReadinessNote(s),
            })) : {}),
            ...(k === "yue2-gguf" ? await ggufSetup.status().then(s => {
              const ready = Object.values(s.variants || {}).some(v => v.ready) || s.ready;
              return {ready, variants:s.variants, readinessNote:ready?null:s.message, experimental:true};
            }) : {}),
            audioReference: !!e.audioReference, sectionTags: !!e.sectionTags,
            instrumentalToggle: !!e.instrumentalToggle, score: !!e.score,
            warmCache: !!e.warmCache, emergentLength: !!e.emergentLength,
            realtimeRatio: e.realtimeRatio ?? null, cot: e.cot ?? null,
            maxDuration: e.maxDuration ?? null,
            ace: !!e.ace, loras: !!e.loras, cover: !!e.cover,
            amdWarning: k === "minimax-music3" && minimaxAmdRisk() ? MINIMAX_AMD_WARNING : null,
            /* ⚠ `!== false` RATHER THAN `!!`, to mirror the refusal in
             * /api/generate exactly. Only an explicit false means "no render
             * path"; a missing flag means an engine that predates this field
             * and works. With `!!` an engine that forgot the flag would be
             * marked unrenderable in the UI while the server happily rendered
             * it, which is the two ends disagreeing about the same fact — the
             * failure the music engine choice already had once, when it lived
             * in client state and the server never heard about it. */
            renderPath: e.renderPath !== false,
            /* `!!` here, unlike renderPath above, and for the opposite
             * reason: an engine that predates this field has no ladder,
             * so absent must mean false. renderPath's absence means a
             * working engine; this one's absence means no rungs. */
            durationLadder: !!e.durationLadder,
          }]))),
          // The UI had no way to learn these, so its "open the site" buttons
          // fell back to a hardcoded production URL while the feed served dev
          // ids. Both now come from one place.
          site: config.community.site,
          // Shown in Settings so the folder fields start filled in rather than
          // empty, which would read as "unset" when they are anything but.
          paths: { outputDir: config.outputDir, rig: config.rig },
          siteSessions: config.community.sessions,
          output: config.output,
          /* The stems python beside the setting, as Settings > Songs shows it:
           * the one that runs, where it came from, and the default. */
          stems: { ...config.stems, python: config.systemPython, pythonSource: stemsPythonSource(), defaultPython: defaultStemsPython() },
          lyrics: {
            when: config.lyrics.when, model: config.lyrics.model,
            // Settings > Songs shows the interpreter that will run, and the one
            // chosen there; they differ when AIPLAY_WHISPER_PYTHON is set.
            python: config.lyrics.python, whisperPython: config.lyrics.whisperPython,
            pythonFromEnv: !!process.env.AIPLAY_WHISPER_PYTHON, defaultPython: defaultWhisperPython(),
          },
          video: {
            enabled: config.video.enabled, when: config.video.when,
            engine: config.video.engine,
            /* Weights on disk, which is a different question from the Settings
             * toggle. The UI greys the Overnight video stage on THIS, not on
             * `enabled` — a machine holding every model should not be told the
             * stage is unavailable because a switch it never saw is off. */
            ...(() => { const r = videoReady(); return { ready: r.ready, missing: r.missing }; })(),
            /* WHICH ENGINE WILL ACTUALLY RENDER, beside the one the setting
             * names. They differ on two machines that both exist: one holding
             * H3 with the setting on LTX (renders, on H3, and should say so),
             * and a fresh install holding neither (renders nothing, and must
             * name the engine it can FETCH rather than the gated one the
             * default used to point at). The page reads `resolved.why` — it is
             * a whole sentence on purpose, so no surface has to compose its own
             * and get the licence wording wrong.
             *
             * COST, because this endpoint is polled every four seconds by every
             * open tab and videoReady() was already in it: measured 0.40 ms per
             * call against videoReady()'s own 0.24 ms — one extra engine's worth
             * of statSync, about 6 ms per minute per tab. Not cached on purpose;
             * a download finishing has to show up without a reload. */
            resolved: resolveVideoEngine(),
            /* Each engine's OWN sizes, frame rule and cost curve. The UI cannot
             * share one list: H3's native 1344x768 is not a legal LTX size, and
             * LTX quantises to a 32px latent grid after halving, so two of H3's
             * four options would silently render at a different size. */
            engines: Object.fromEntries(Object.entries(config.video.engines).map(([k, e]) => [k, {
              label: e.label, sizes: e.sizes, seconds: e.seconds, fps: e.fps,
              width: e.width, height: e.height, steps: e.steps ?? null,
              /* The trained size where the start size differs (720p off NVIDIA, config.js). */
              nativeWidth: e.nativeWidth ?? e.width, nativeHeight: e.nativeHeight ?? e.height,
              frameRule: e.frameRule,
              costFixedSeconds: e.costFixedSeconds, costRate: e.costRate, costExponent: e.costExponent,
              /* The step counts at which each distillation takes over. Sent so
               * the screen can name the path a setting lands on without keeping
               * its own copy of these numbers — it did, and the copy went stale
               * the day the 4-step build was added. */
              turboMaxSteps: e.turboMaxSteps ?? null, turbo4MaxSteps: e.turbo4MaxSteps ?? null,
              turbo3MaxSteps: e.turbo3MaxSteps ?? null,
              /* A distillation that runs at one step count (FastH3: 8) and its
               * attention choice: the screen hides the step slider for it and
               * shows the attention picker instead. */
              fixedSteps: e.fixedSteps ?? null,
              attention: e.sparseAttention ? (e.attention || "pytorch") : null,
              /* Whether the 3-step distillation is actually on disk: config
               * falls back to the 4-step file at these step counts otherwise,
               * and a 4-step LoRA sampled at 3 is the wrong model. make_clip's
               * "fast" and the Video screen's Fast chip read stepDefaults.fast
               * below, which is 3 exactly where this is true. */
              turbo3Ready: /taomate/i.test(String(e.turboLora3 || "")),
              /* The step counts this DISK runs matched (config.js, the block
               * after `config`): Standard is 8 only where both 8-step files
               * resolved, else 4, and Fast is 3 only where TaoMate did. The
               * Video screen's slider opens on `standard` and its chips read
               * all three, and make_clip's `quality` maps through them, so no
               * surface keeps a literal 8 that a Models-screen install (4-step
               * files only) would run as a 4-step LoRA at 8 steps. */
              stepDefaults: e.stepDefaults ?? null,
              /* Keep my character's step count: the reference build's own
               * (workflow.js referenceSteps), a sibling of stepDefaults so its
               * {fast, standard, best} shape stays as mcp-steer_test pins it. */
              referenceSteps: e.stepDefaults ? referenceSteps(e) : null,
              /* Fast while a character is kept: the count the reference path
               * really runs (TaoMate is text-only) and the chip's words
               * (video-plain.js keepFast), H3 only. */
              keepFast: k === "h3" ? keepFast(e) : null,
              turboBuilds: e.turboBuilds ?? null,
              /* Each path's own files (config.js resolveH3Steps): what a
               * render is checked by. Null on AMD, Intel and the CPU
               * (config.js offNvidia), where turboBuilds, main's both-paths
               * reading, is the check (Bucky's rule). */
              plainBuilds: e.plainBuilds ?? null,
              refBuilds: e.refBuilds ?? null,
              /* The quality chips as the page draws them and make_clip's
               * `quality` sends them, {plain, keep} of {fast, standard,
               * best} each {steps, needsModel}, and every count's missing
               * speed-up by path (video-plain.js qualityChips, speedupTable):
               * the page keeps no number or rule of its own. No chips on AMD,
               * Intel and the CPU: the page draws main's there, and make_clip
               * sends stepDefaults. */
              chips: k === "h3" ? qualityChips(e) : null,
              speedupNeeds: k === "h3" ? speedupTable(e) : null,
              /* This PC's measured speed against the cost curve (video-speed.js):
               * the page multiplies its estimate by it. Null before a clip. */
              speedFactor: videoSpeed.factor(k), speedSamples: videoSpeed.samples(k),
              /* The step count each resolved file was distilled for, by slot
               * (config.js loraStepsOf), so the screen names "the 4-step
               * build" by the file that loads rather than by the
               * turbo4MaxSteps threshold, which is 5. */
              loraSteps: Object.fromEntries(["turboLora", "turboLora4", "turboLora3", "refTurboLora", "refTurboLora4"]
                .map((k) => [k, loraStepsOf(e[k])])),
              /* The distillations this engine loads by itself: the Video screen's
               * LoRA picker leaves them out, because stacking one again would
               * apply it twice. */
              ownLoras: [e.turboLora, e.turboLora4, e.turboLora3, e.refTurboLora, e.refTurboLora4]
                .concat(e.automaticLoras ?? []).filter(Boolean).map((n) => requireModelName(n)),
              /* The base a LoRA must have been made for (config.js), which the
               * Video screen's picker judges against and /api/video checks: null
               * means this engine takes none, and the picker hides. */
              loraBase: e.loraBase ?? null,
              /* An engine offered under Advanced only (FastH3): its label and
               * note there. The Video screen's main list leaves it out unless
               * it is the saved choice, which keeps rendering on it. */
              advanced: e.advanced ?? null,
              /* H3's sparse attention on the Fast setting (config.js solAttn):
               * the saved choice and its measured note, for the Advanced switch. */
              sparse: e.solAttn ? { value: e.sparse ?? "off", options: ["sol-attn", "off"], note: e.solAttn.note } : null,
              /* The reference slots' sentence on an engine that takes no
               * references (server/video-plain.js), null on H3. */
              refsIgnored: refsIgnored(k, e.label),
              /* Whether H3's card tiers (the size chips, the start size, the
               * RAM line, More motion) are about this engine: the server's
               * call, so the page never decides it from a label. */
              h3Tiers: isH3Family(k),
              /* The Fast chip's note, which follows the disk and the saved
               * sparse attention (sol-attn makes Fast slightly softer). */
              fastNote: fastNote(e),
              /* Quick draft (pi-H3 2-step) where this engine can render one:
               * {label, steps, note, measured}, else null. A preview only. */
              draft: k === "h3" ? draftSay(e) : null,
              draftOffer: k === "h3" ? draftOffer(e) : null,
            }])),
            seconds: videoEngine().seconds,
            width: videoEngine().width, height: videoEngine().height,
            /* H3's tier for THIS card (server/h3tier.js): the size and longest
             * clip it is offered at, the need table for that size, the fit's
             * inputs and the RAM warning. From the same readings as `gpu` and
             * `ram` below; arithmetic only, cheap enough to poll. */
            h3: (() => {
              const h = h3Status({ gpu: gpuStatus(), ram: ramStatus(), cpuOnly: cpuOnlyEngine(), vaeMeasured: h3VaeMeasured() });
              /* The Video screen's start size for this card and, where H3 is
               * not offered, its one sentence (friend first, own key second). */
              return { ...h, start: h3StartSize(h), notOffered: h3NotOfferedLine(h) };
            })() },
          tier: comfy.tier || "auto",
          tiers: Object.entries(config.vramTiers).map(([k, v]) => ({ id: k, label: v.label, note: v.note })),
          /* Said beside every tier: it restarts the engine for every model, video included. */
          tierScope: config.vramTierScope,
          // The two provenance toggles (display + Tier-2 record). Tier 1 has
          // no setting to report because it has no setting.
          provenance: { ...config.provenance },
        },
        power: powerSnapshot(),
        gpu: gpuStatus(),
        ram: ramStatus(),
        cpu: cpuStatus(),
        disk: await modelsDisk(),
        ...art.status(),
        ...jobs.snapshot(),
        // Disk is the source of truth, so the library survives restarts and shows
        // anything already in the output folder.
        library: await library.list(),
        /* The Trash filter reads this. Without it the client had a "trash"
         * option and nothing to show under it — the /api/track reply was the
         * only carrier, and only after an action. */
        trash: await library.listTrash(),
        playlists: library.playlists,
        ...batch.status(),
      });
    }

    // Overnight batches. The plan lives on the server and on disk, so closing the
    // browser -- or losing it to a crash -- does not touch a run in progress.
    if (p === "/api/batch" && req.method === "POST") {
      /* A night of renders, which with the hosted engine on is a night of
       * bills: only Studio's page and local clients start or steer one. */
      if (!sameOriginLocalJson(req)) return json(res, 403, { error: "Overnight runs are only queued from Studio's own page or a local client." });
      const b = await readBody(req);
      try {
        /* The actor is taken from the REQUEST, not from the body: a caller must
         * not be able to claim to be a human. Every picture the run makes is
         * then stamped with it. */
        if (b.action === "start") {
          /* The hosted MiniMax steps of a music night are priced and asked
           * once, with the night's estimate, and carried on each job as
           * paidConfirmed (server/cloud-switch.js). Never assumed. */
          const night = (b.kind || "music") === "music" && config.api.enabled
            ? plannedPaidSongs({ ...b, defaultEngine: config.music?.engine || "minimax-music3" }) : { songs: 0 };
          const paidNight = night.songs > 0 && hostedWouldBill({ apiEnabled: !!config.api.enabled, engine: "minimax-music3" });
          /* No idea with a style: nothing to pay for, and start() says so. */
          if (paidNight && b.confirmSpend !== true && night.songs) {
            const refusal = paidRefusal(await hostedQuote(night.longestSeconds), { songs: night.songs });
            return json(res, refusal.status, refusal.body);
          }
          const started = batch.start({ ...b, actor: prov.actorFrom(req), paidConfirmed: paidNight && b.confirmSpend === true });
          // Confirm a future appointment only after its engine, actor and paid
          // answer are saved. The timer is not armed if that write fails.
          if (b.startAt !== undefined) { await batch.persist(); return json(res, 200, batch.status()); }
          return json(res, 200, started);
        }
        if (b.action === "pause") { batch.pause(); await batch.persist(); return json(res, 200, batch.status()); }
        if (b.action === "resume") { batch.resume(); await batch.persist(); return json(res, 200, batch.status()); }
        if (b.action === "stop") { batch.stop(); await batch.persist(); return json(res, 200, batch.status()); }
        if (b.action === "clear") { batch.clear(); await batch.persist(); return json(res, 200, batch.status()); }
        return json(res, 400, { error: "Unknown action." });
      } catch (err) {
        /* An overnight plan refused under the minors rule (batch.js) says so. */
        if (err?.safety) return json(res, 422, { error: String(err.message), code: err.code, ...(err.hint ? { hint: err.hint } : {}) });
        return json(res, 400, { error: String(err.message || err) });
      }
    }

    /**
     * The model catalogue.
     *
     * This is what makes the optional features shippable rather than "works on
     * the machine where someone already filled the cache". It reports every
     * capability, exactly which files are missing, their real sizes and their
     * licences — and downloads only what is asked for.
     */
    if (p === "/api/music-gguf" && req.method === "GET") {
      try { return json(res, 200, await yueGgufStatus({quantization:url.searchParams.get("precision") ?? undefined})); }
      catch(err) { return json(res, 400, {error:err.message}); }
    }
    if (p === "/api/music-gguf/setup") {
      if (req.method === "GET") {
        try { return json(res, 200, await ggufSetup.status({quantization:url.searchParams.get("precision") ?? undefined})); }
        catch(err) { return json(res, 400, {error:err.message}); }
      }
      if (req.method !== "POST") return json(res, 405, {error:"Use GET or POST."});
      if (!sameOriginLocalJson(req)) {
        return json(res,403,{error:"Native setup requires a same-origin local JSON request."});
      }
      const b=await readBody(req);
      try {
        if (b.action === "cancel") return json(res, 200, {...ggufSetup.cancel(),...await ggufSetup.status()});
        if (b.action !== "install") return json(res, 400, {error:"Unknown setup action."});
        if (jobs.current || jobs.queue.length || art.status().art?.current) return json(res, 409, {error:"Wait for Studio's active jobs to finish before changing the runtime."});
        const started=await ggufSetup.start({acceptLicense:b.acceptLicense,quantization:b.quantization});
        return json(res, 202, {...started,...await ggufSetup.status({quantization:b.quantization})});
      } catch(err) {return json(res,400,{error:err.message});}
    }
    // Planning has no provider calls and never switches launch modes or generation preferences.
    if (p === '/api/setup-plan') {
      const hosts = ['127.0.0.1:' + config.uiPort, 'localhost:' + config.uiPort, '[::1]:' + config.uiPort];
      if (!hosts.includes(String(req.headers.host || '')) || req.headers.origin && !['http://127.0.0.1:' + config.uiPort, 'http://localhost:' + config.uiPort].includes(req.headers.origin))
        return json(res, 403, { error: 'Open setup on this PC’s Studio address.' });
      try {
        const b = req.method === 'POST' ? (sameOriginLocalJson(req) ? await readBody(req) : null) : {};
        if (!b) return json(res, 403, { error: 'Save setup from Studio’s own page using JSON.' });
        if (!['GET', 'POST'].includes(req.method)) return json(res, 405, { error: 'Use GET or POST for setup planning.' });
        const target = b.target || url.searchParams.get('target') || (config.remoteOnly ? 'runpod' : 'local');
        if (!['local','runpod'].includes(target)) throw Error('Choose Local or RunPod.');
        if (req.method === 'POST' && b.verify !== true) {
          if (!validModelSelection(b.selection)) throw Error('Select at least one category and a supported model for each.');
          const group = target === 'runpod' ? 'cloudSetup' : 'modelSetup', key = target === 'runpod' ? 'plan' : 'local';
          const previous = config[group][key]; config[group][key] = { ...b.selection };
          try { await savePrefs(); } catch (e) { config[group][key] = previous; throw e; }
        }
        const machine = target === 'local' ? readMachine(gpuStatus(), ramStatus(), { cpuOnly: cpuOnlyEngine(), vaeMeasured: h3VaeMeasured() }) : undefined;
        const plan = setupPlan({ selection: selectionFor(config, target), target, machine, localFiles: target === 'local' ? await scanBases(await modelBases()) : [] });
        const activeMode = config.remoteOnly ? 'runpod' : !config.musicOnly && !config.cloudOnly ? 'local' : 'other';
        let readiness;
        if (target === 'local') {
          let objects = null;
          if (activeMode === 'local') {
            const nodes = [...new Set(plan.profiles.flatMap(p => Object.values(profileGraph(p)).map(n => n.class_type)))];
            objects = Object.assign({}, ...await Promise.all(nodes.map(n => engineDoor.objectInfo(n).catch(() => ({})))));
          }
          readiness = await localModelReadiness(plan, { engine: engineDoor, connected: !!objects && Object.keys(objects).length > 0, objects, verify: b.verify === true });
        }
        return json(res, 200, { ...plan, activeMode, readiness, machine });
      } catch (e) { return json(res, 400, { error: e.message }); }
    }
    if (p === "/api/models" && req.method !== "POST") {
      // The selected engine (REQUIRED badge, the recommendation's music slot) follows the disk when unchosen.
      if (typeof machineDefaults === "function") await machineDefaults().catch(() => null);
      const [cat, pkgs, disk] = await Promise.all([models.status(), pythonPackages(), diskFree()]);

      /* THE MACHINE, READ ONCE. Both readings are already taken for the status
       * bar; what was missing was anybody dividing one by the other. Read here
       * rather than inside the map so all seventeen verdicts are computed
       * against the SAME reading — nvidia-smi is polled on a timer and a fit
       * table where row 3 saw a different card than row 11 would be indefensible
       * on the one screen whose job is to be trusted. */
      const machine = readMachine(gpuStatus(), ramStatus(), { cpuOnly: cpuOnlyEngine(), vaeMeasured: h3VaeMeasured() });
      machine.amdMusicFixed = hasAmdMusicFix(studioLaunchArgs());
      machine.engineFix = { mode: config.comfy.amdFix, vendor: vendorOf(config.gpu, config.torchBackend), applies: machine.amdMusicFixed };

      const nativeSetup = await ggufSetup.status();
      const nativeReadyLabels = Object.entries(nativeSetup.variants || {})
        .filter(([, variant]) => variant.ready).map(([precision]) => precision.toUpperCase());
      /* markRequired() again, over the overlaid rows: the native GGUF row's
       * readiness is known only here, from its setup, and the badge follows
       * the selected engine's readiness (models.js says why). */
      const capabilities = markRequired(cat.map((c) => ({
        ...c,
        ...(c.nativeSetup ? {ready:Object.values(nativeSetup.variants || {}).some(v=>v.ready) || nativeSetup.ready,
          nativeVariants:nativeSetup.variants,totalBytes:nativeSetup.downloadBytes,progress:nativeSetup.progress,
          downloading:!!ggufSetup.pending,runtimeLabel:nativeSetup.runtimeLabel||null,backend:nativeSetup.backend||null,
          licence:nativeSetup.licence?.label||c.licence,note:c.note+" "+(nativeReadyLabels.length
            ? `Installed and verified: ${nativeReadyLabels.join(", ")}. Choose precision in Music.`
            : nativeSetup.message)} : {}),
        // A capability can have every weight on disk and still not run if its
        // python package is absent. Saying so is the difference between a
        // useful message and a mystery.
        packageReady: modulesOf(c).every((m) => !!pkgs[m]),
        /* WHICH ones are missing, so the row can name stable_whisper when it is
         * the one absent, rather than the faster_whisper it does have. */
        packageMissing: modulesOf(c).filter((m) => !pkgs[m]),
        /* "4 GB to download" and "will it run on my card" are different
         * questions and only the first one was ever answered here. `requires`
         * has been on every row since the catalogue was written; this is the
         * subtraction. */
        fit: fitFor(c.requires, machine),
        /* The shelf a stand-in may come from (unet counts as diffusion_models). */
        files: (c.files || []).map((f) => ({ ...f, shelf: f.folder ? shelfOf(f.folder) : null })),
        group: modelGroupOf(c),
        ...(c.id === "engine" && minimaxAmdRisk() ? { note: [`⚠ ${MINIMAX_AMD_WARNING}`, c.note].filter(Boolean).join(" ") } : {}),
      })));

      return json(res, 200, {
        disk,
        // Sent so the UI can quote the machine back rather than keeping its own
        // idea of what the card is: one reading, one set of numbers, and every
        // sentence on the screen traceable to it.
        machine,
        capabilities,
        /* WHAT TO ACTUALLY DOWNLOAD. Seventeen rows and no advice is not a
         * neutral position — it is the position that made a newcomer give up and
         * hand the job to an agent. */
        /* The music slot is the default machineDefaults() applied above, and
         * who chose it, so the recommendation and the Music screen agree. */
        recommended: recommendFor({ capabilities, machine, disk,
          music: (await machineDefaults().catch(() => null))?.find((d) => d.key === "music.engine") || null }),
        /* THE FOUR WORDS, SENT RATHER THAN RETYPED IN THE PAGE.
         *
         * Every row on the Models screen needs a short label for its verdict,
         * and the page is the obvious place to write four of them. That is
         * exactly how a screen and an agent end up describing the same machine
         * differently: `streams` means "it runs, from system RAM, slower" in
         * fit.js's own words and in models_for_this_machine's tool description,
         * and the day somebody shortens the badge to "Too slow" the page is
         * telling a person not to bother with a model the agent is recommending.
         * So the chip and its one-line explanation travel with the verdict, from
         * the single definition in fit.js. web/modelfit.js renders these and
         * writes none of its own; server/modelfit_test.js fails if it starts. */
        fitStates: FIT_STATES,
        python: { path: config.systemPython, packages: pkgs, probed: probedBy },
        /* The models folder, every folder the engine loads from, and what is in
         * them — so a file the catalogue does not name is still visible, and can
         * stand in for one it does. */
        local: await localModelsPayload(cat),
        groups: MODEL_GROUPS,
        musicModels: await musicModelChoices(cat),
        musicEngine: config.music.engine,
        musicPrecision: config.music.precision,
        musicYue2Checkpoint: config.music.yue2Checkpoint,
        musicYue2Lora: config.music.yue2Lora,
        musicYue2LoraStrength: config.music.yue2LoraStrength,
        musicYue2LoraClip: config.music.yue2LoraClip,
        musicYue2LoraClipStrength: config.music.yue2LoraClipStrength,
      });
    }

    if (p === "/api/models" && req.method === "POST") {
      /* EVERY action here chooses what the engine loads or fetches: the main
       * models folder (setModelsDir, which also makes a folder the page names),
       * the extra ones (addAlso, dropAlso), a catalogue file's stand-in
       * (override), a download, a folder scan, the OS folder dialog. A guard
       * on addAlso alone left setModelsDir, which does more, open to any page,
       * so the one guard is the handler's first line, before the body is read. */
      if (!sameOriginLocalJson(req)) return json(res, 403, { error: "Changing models or model folders is only accepted from Studio's own page or a local client." });
      const b = await readBody(req);
      try {
        /* The OS folder picker. Blocks until the dialog closes. */
        if (b.action === "pickFolder") {
          const r = await pickFolderDialog(config.modelsDir);
          if (r.unsupported) return json(res, 400, { error: "No folder dialog on this platform — type the path instead." });
          return json(res, r.error ? 500 : 200, r);
        }
        /* Preview a folder (scanFolder), or adopt it as the models folder
         * (setModelsDir). Adopting needs a restart: the catalogue's download
         * paths and the engine's model paths are both fixed at start. */
        /* One more models folder to check and load from, beside the main one.
         * Downloads still go to the main folder. Needs a restart: the engine's
         * model paths are written when it starts. */
        if (b.action === "addAlso") {
          /* It decides which folders the engine LOADS from: the handler's
           * first line has already asked whether the request is Studio's own. */
          const raw = String(b.dir || "").trim();
          if (!raw) return json(res, 400, { error: "Give a folder." });
          const dir = path.resolve(raw);
          if (!(await stat(dir).catch(() => null))?.isDirectory()) return json(res, 400, { error: `Not a folder: ${dir}` });
          if (samePath(dir, config.modelsDir)) return json(res, 400, { error: "That is already the models folder." });
          const files = await scanBases([dir]);
          if (!files.length) {
            return json(res, 400, {
              error: `No model files in the usual subfolders of ${dir} (checkpoints, diffusion_models, vae, …). `
                + "Pick the folder that CONTAINS those subfolders.",
            });
          }
          const next = uniqueDirs([...(config.modelsAlso || []), dir]);
          await mergeSettings({ modelsAlso: next });
          return json(res, 200, { ok: true, also: next, needsRestart: true,
            note: `Saved. Restart AIPLAY Studio to load the ${files.length} model files in ${dir}. Downloads still go to the models folder.` });
        }
        /* Stop loading from an earlier models folder (it stays on disk). */
        if (b.action === "dropAlso") {
          if (typeof b.dir !== "string" || !b.dir.trim()) return json(res, 400, { error: "Give the previous folder to stop using." });
          const drop = path.resolve(b.dir.trim());
          const next = (config.modelsAlso || []).filter((d) => !samePath(d, drop));
          await mergeSettings({ modelsAlso: next });
          return json(res, 200, { ok: true, also: next, needsRestart: true,
            note: "Saved. Restart AIPLAY Studio to stop loading from that folder. Nothing in it was deleted." });
        }
        if (b.action === "scanFolder" || b.action === "setModelsDir") {
          const raw = String(b.dir || "").trim();
          if (!raw) return json(res, 400, { error: "Give a folder." });
          const dir = path.resolve(raw);
          /* A new folder for downloads may not exist yet: made when asked to,
           * and only when its parent does (a mistyped drive is still an error). */
          if (b.action === "setModelsDir" && b.force && b.create && !(await stat(dir).catch(() => null))
              && (await stat(path.dirname(dir)).catch(() => null))?.isDirectory()) {
            await mkdir(dir, { recursive: true });
          }
          const st = await stat(dir).catch(() => null);
          if (!st?.isDirectory()) return json(res, 400, { error: `Not a folder: ${dir}` });
          const files = await scanBases([dir]);
          const folders = countByFolder(files);
          const bytes = files.reduce((s, f) => s + f.bytes, 0);
          if (b.action === "scanFolder") return json(res, 200, { dir, files: files.length, bytes, folders });
          if (!files.length && !b.force) {
            return json(res, 400, {
              error: `No model files in the usual subfolders of ${dir} (checkpoints, diffusion_models, vae, …). `
                + "Pick the folder that CONTAINS those subfolders.",
              dir, folders, empty: true,
            });
          }
          /* The folder being left keeps working: remembered as "also load
           * from", so its weights still count as installed and the engine still
           * finds them. Only new downloads go to the new folder. */
          const prev = config.modelsDir;
          const also = uniqueDirs([...(config.modelsAlso || []), ...(samePath(prev, dir) ? [] : [prev])])
            .filter((d) => !samePath(d, dir));
          await mergeSettings({ modelsDir: dir, modelsDirPinned: true, modelsAlso: also });
          return json(res, 200, {
            ok: true, dir, files: files.length, bytes, folders, also, needsRestart: true,
            note: "Saved. Restart AIPLAY Studio to use this folder: new downloads go there, and the models you already have "
              + "keep working from where they are.",
          });
        }
        /* A local file standing in for a catalogue file, or `use: null` to undo.
         * Takes effect immediately: presence is re-read on every status, and the
         * engine door renames the file in each graph it sends. */
        if (b.action === "override") {
          const catName = path.basename(String(b.file || ""));
          const entry = CATALOG.flatMap((c) => c.files || []).find((f) => path.basename(f.dest) === catName);
          if (!entry) return json(res, 400, { error: "That is not a file the catalogue knows." });
          const next = { ...config.modelOverrides };
          if (b.use === null || b.use === undefined || b.use === "") {
            delete next[catName];
          } else {
            const useName = requireModelName(b.use);
            const folder = path.relative(config.modelsDir, path.dirname(entry.dest)).split(path.sep)[0];
            if (!folder || folder.startsWith("..")) {
              return json(res, 400, { error: `${catName} does not live in the models folder, so it cannot be swapped here.` });
            }
            const found = findShelfModel(await scanBases(await modelBases()), folder, useName, { fallback: false });
            if (!found) {
              return json(res, 400, { error: `${useName} is not in a configured ${shelfOf(folder)} model folder.` });
            }
            next[catName] = found.name;
          }
          config.modelOverrides = next;
          musicChoicesCache.at = 0;
          /* A stand-in counts for the name it stands in for (config.js
           * localFile), so the video picks follow it at once. */
          refreshVideoPicks();
          await mergeSettings({ modelOverrides: next });
          return json(res, 200, { ok: true, overrides: next });
        }
        if (b.action === "download") {
          /* The region gate is checked HERE, not inside the promise below. That
           * promise is deliberately not awaited and its rejection is swallowed,
           * so a refusal thrown inside it would reach nobody and the UI would
           * show a download that silently never starts. */
          const cap = CATALOG.find((c) => c.id === String(b.id));
          if (!cap) return json(res, 400, {error:"Unknown model capability. Nothing was downloaded."});
          if (cap.nativeSetup) return json(res, 400, {error:"Use YuE2 GGUF setup and review its model/runtime terms first.",setup:"/api/music-gguf/setup"});
          if (cap.gated || cap.awaiting || !cap.files.length) return json(res, 400, {error:cap.gated?.how || cap.awaiting || "This capability needs a separate package installation."});
          if (cap?.region && !b.acceptRegion) {
            return json(res, 400, {
              error: `${cap.label} is licensed only outside ${cap.region.excluded.join(", ")}.`,
              needsRegionAck: true,
              region: cap.region,
            });
          }
          // Deliberately not awaited: these are multi-gigabyte fetches and the
          // UI follows them over the websocket.
          models.download(String(b.id), { acceptRegion: !!b.acceptRegion, exact: b.exact === true }).catch(() => {});
          return json(res, 200, { ok: true, started: b.id });
        }
        if (b.action === "cancel") {
          models.cancel(String(b.id));
          return json(res, 200, { ok: true });
        }
        return json(res, 400, { error: "Unknown action." });
      } catch (err) {
        return json(res, 400, { error: String(err.message || err) });
      }
    }

    /**
     * Output format. Applies to the NEXT render — the graph is built per job, so
     * nothing already queued changes format underneath the user, and no engine
     * restart is needed.
     */
    if (p === "/api/format" && req.method === "POST") {
      const b = await readBody(req);
      const fmt = String(b.format || "").toLowerCase();
      if (!["flac", "mp3", "opus"].includes(fmt)) {
        return json(res, 400, { error: "Format must be flac, mp3 or opus." });
      }
      config.output.format = fmt;
      if (b.mp3Quality && ["V0", "128k", "320k"].includes(b.mp3Quality)) {
        config.output.mp3Quality = b.mp3Quality;
      }
      if (b.opusQuality && ["64k", "96k", "128k", "192k", "320k"].includes(b.opusQuality)) {
        config.output.opusQuality = b.opusQuality;
      }
      savePrefs();
      return json(res, 200, { ok: true, output: config.output });
    }

    // Graphics-memory tier. Restarts the engine, because ComfyUI reads these flags
    // at process start — and that clears the AR cache, so the UI warns first.
    /* Convert a finished track. Goes through ComfyUI, which already encodes
     * these formats, rather than shelling out to ffmpeg -- see exportAudio.js
     * for why WAV is not among them. */
    if (p === "/api/export" && req.method === "POST") {
      if (config.remoteOnly) return json(res, 400, { error: 'Save the original audio from the song menu. Format conversion needs the local Engine.' });
      const b = await readBody(req);
      try {
        /* The supervisor is no longer a parameter: a conversion is a graph, and
         * every graph in this app goes through the engine door. The actor comes
         * from the request, so an export driven by an MCP client is recorded as
         * that agent rather than as `system`. */
        const out = await convertAudio({ ...b, actor: prov.actorFrom(req) });
        /* The conversion goes through ComfyUI's encoder, which writes a fresh
         * container — the source file's tags do NOT survive it. Re-stamp the
         * export with the same two-tier metadata the library file carries:
         * the marker unconditionally, the record per the user's toggle. A
         * tagging failure never costs the converted file. */
        const rel = path.join(out.subfolder || "", out.file);
        let embedded = null;
        try {
          const src = path.basename(String(b.file || ""));
          const m = library.meta.get(src) || {};
          const meta = {
            title: m.title, caption: m.caption, lyrics: m.lyrics,
            seed: m.seed, mixSeed: m.mixSeed, steps: m.steps,
            cfg: m.cfg, shift: config.sampling.shift, model: m.model || "int8",
            ...(m.engine === 'ace-step15' ? { precision: m.acePrecision ?? null, dit: m.aceDit, lm: m.aceLm,
              trackChecksums: true, executionTarget: m.executionTarget } : {}),
            date: new Date(m.createdAt || Date.now()).toISOString().slice(0, 10),
            ...(await songProvMeta(src)),
            /* ⚠ THE CREDIT TRAVELS WITH THE EXPORT. The conversion writes a
             * fresh container, and this re-tag used to carry no attribution,
             * so an MP3 or FLAC of a YuE2 song left Studio without the model's
             * name or its licence in COPYRIGHT/ATTRIBUTION. */
            ...songCredit(src),
          };
          const tagRes = await library.tagFile(rel, meta);
          embedded = tagRes?.ok ? "tags" : null;
          /* Opus rides an Ogg container the C2PA SDK cannot embed into yet
           * (SPEC R1.3), so the export ALSO gets the sidecar — the graceful
           * story for the format, stated rather than silently thinner. */
          if (rel.toLowerCase().endsWith(".opus")) {
            const s = await prov.summarize("library", src).catch(() => null);
            await prov.writeSidecar(path.join(config.outputDir, rel), {
              marker: prov.markerFor(s?.class || "ai-generated",
                { model: s?.model || "MiniMax-Music3", media: "audio" }),
              originMap: s ? { class: s.class, model: s.model, editsBy: s.editsBy,
                               authoredBy: s.authoredBy, events: s.events } : null,
              chainHead: s?.chainHead || null,
            });
            embedded = embedded ? "tags+sidecar" : "sidecar";
          }
          provNote("library", {
            actor: prov.actorFrom(req), type: "export", asset: src,
            data: { format: String(b.format || "").toLowerCase(), out: rel, embedded },
          });
        } catch (err) {
          console.error(`  [provenance] export tagging failed for ${rel}: ${err.message}`);
        }
        return json(res, 200, { ...out, provenance: embedded });
      } catch (err) {
        return json(res, 400, { error: String(err.message || err) });
      }
    }
    if (p === "/api/export/formats") {
      return json(res, 200, Object.fromEntries(
        Object.entries(AUDIO_FORMATS).map(([k, v]) => [k, { qualities: v.qualities, lossy: v.lossy }])));
    }

    /**
     * The provenance ledger, read side (SPEC D1/D2). `asset` filters exactly;
     * `prefix` filters by prefix; `slug` reads a VFX comp's own ledger instead
     * of the library's; `verify=1` walks the whole chain. This is the surface
     * the song panel, the image editor and the `provenance_read` MCP tool all
     * share — one implementation, no drift.
     */
    if (p === "/api/provenance" && req.method === "GET") {
      try {
        const q = url.searchParams;
        const slug = q.get("slug");
        const scope = slug
          ? { dir: path.join(config.outputDir, "vfx", path.basename(slug)) }
          : "library";
        const asset = q.get("asset") || undefined;
        const prefix = q.get("prefix") || undefined;
        const limit = Math.min(Math.max(Number(q.get("limit")) || 100, 1), 500);
        const { events, total, head: chainHead, corrupt } = await prov.read(scope, {
          asset, assetPrefix: prefix, limit,
        });
        const out = {
          ok: true, scope: slug ? `vfx/${slug}` : "library",
          asset: asset ?? prefix ?? null,
          summary: asset ? { asset, ...prov.foldOrigin(events) } : null,
          events, total, chainHead, corrupt: corrupt || undefined,
        };
        if (q.get("verify") === "1") out.chain = await prov.verify(scope);
        return json(res, 200, out);
      } catch (err) {
        return json(res, 400, { error: String(err.message || err) });
      }
    }

    /**
     * The two provenance toggles — and ONLY the two (SPEC D5):
     * `showBadges` governs display, `embedRecord` governs the Tier-2 record
     * in exports. There is deliberately no key that reaches the Tier-1
     * marker or the ledger's capture: the marker is the tool's legal duty
     * (model licences + EU AI Act Art 50(2)), and a gap in the user's own
     * record only ever costs the user.
     */
    /* Battery Safe: the switch, the countdown length, and the person's answer
     * to "this is running on battery". `allow: true` keeps generating until the
     * power comes back; `allow: false` withdraws that; `stopNow` stops at once. */
    if (p === "/api/power") {
      if (req.method === "POST") {
        if (req.lanClient || !sameOriginLocalJson(req)) return json(res, 403, { error: "Battery Safe changes require Studio on this PC." });
        const b = await readBody(req);
        let save = false;
        if (typeof b.batterySafe === "boolean") {
          config.power.batterySafe = b.batterySafe;
          // Only this explicit switch opts Windows into starting its reader.
          if (process.platform === "win32") config.power.windowsMonitoring = b.batterySafe;
          powerMonitor.setEnabled(batterySafeEnabled(config.power));
          save = true;
        }
        if (Number.isInteger(b.graceMinutes) && b.graceMinutes >= 1 && b.graceMinutes <= 60) { config.power.graceMinutes = b.graceMinutes; save = true; }
        if (typeof b.allow === "boolean") batteryGuard.allow(b.allow);
        if (b.stopNow === true) await stopForBattery("You pressed Stop");
        if (save) powerPrefsError = await savePrefs() ? null : "Battery Safe changed for this session, but settings could not be saved; the previous setting may return after restart.";
        await powerTick();
        if (save && powerPrefsError) return json(res, 500, { ...powerSnapshot(), error: powerPrefsError });
      }
      return json(res, 200, powerSnapshot());
    }

    /* Fast covers (server/fastcover.js): GET its state; POST { enabled } is
     * the Settings switch and the first-run answer alike. On sets up the
     * Python and fetches the Models row by itself, so only Studio's own page
     * or a local client may post it. */
    if (p === "/api/fastcovers") {
      if (req.method === "GET") return json(res, 200, await fastCovers.status());
      if (req.method !== "POST") return json(res, 405, { error: "GET or POST" });
      if (!sameOriginLocalJson(req)) return json(res, 403, { error: "Fast covers are switched from Studio's own page or a local client." });
      const b = await readBody(req);
      if (typeof b.enabled !== "boolean") return json(res, 400, { error: "enabled must be true or false." });
      return json(res, 200, await fastCovers.setEnabled(b.enabled));
    }

    if (p === "/api/provenance/settings" && req.method === "POST") {
      const b = await readBody(req);
      if (typeof b.showBadges === "boolean") config.provenance.showBadges = b.showBadges;
      if (typeof b.embedRecord === "boolean") config.provenance.embedRecord = b.embedRecord;
      savePrefs();
      return json(res, 200, { ok: true, provenance: { ...config.provenance } });
    }

    /* Reactive — pictures that move with a song, on the Studio's OWN compositor
     * (server/reactive.js). The route hands the recipe the doors it needs and
     * nothing else: the compositor's own door by loopback (so the comp is a
     * real comp on the VFX screen), the analysis script the compositor uses,
     * the image door for pictures made from a prompt, and the images library.
     * No second engine: this renders wherever the compositor renders. */
    if (p === "/api/reactive/status") {
      return json(res, 200, await reactive.status({ motion: () => motionChoices(engineDoor) }));
    }
    if (p === "/api/reactive/run" && req.method === "POST") {
      const b = await readBody(req);
      /* ⚠ WHO ASKED. Read once, here, from the header the MCP client has always
       * sent — and not assumed. Every render this door files used to be stamped
       * `user` as a literal, so an agent's work was recorded as the person's,
       * and a `user` edit is the one thing that PROMOTES an asset's origin class
       * in foldOrigin. A door that fabricates a human is worse than a door that
       * records nothing. */
      const who = prov.actorFrom(req);
      /* ⚠ THE MINORS RULE, before a bar is analysed. Pictures made from this
       * prompt go through /api/image, the Paint look through /api/engine and
       * the Motion look through the engine door, and each checks again. */
      if (typeof b.prompt === "string" && b.prompt.trim()) {
        const refused = safetyRefusal({ door: "api.reactive", actor: who, texts: [b.prompt] });
        if (refused) return json(res, 422, refused);
      }
      const loop = async (door, body) => {
        const r = await fetch(`http://127.0.0.1:${config.uiPort}${door}`, {
          method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
        });
        return r.json().catch(() => ({ error: `${door} answered ${r.status} without JSON` }));
      };
      /* The compositor's analysis script, run the way the compositor runs it:
       * one job file in, JSON lines out, the last line the result. Beat and
       * bar TIMES are what the recipe cuts on, which the door itself does not
       * return (it reports counts), so this reads the script directly. */
      /* One file through audiokeys.py: the job in, JSON lines out, the last
       * line the result. Used twice when the hits come from the drum stem. */
      const analyseFile = async (audio, fps, tracks) => {
        const script = path.join(path.dirname(fileURLToPath(import.meta.url)), "vfx", "audiokeys.py");
        const dir = path.join(config.outputDir, "vfx");
        await mkdir(dir, { recursive: true });
        const jobPath = path.join(dir, `.job_reactive_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}.json`);
        await writeFile(jobPath, JSON.stringify({ audio, fps, tracks, beats: true, beatDecay: 0.12 }), "utf8");
        try {
          const line = await new Promise((resolve, reject) => {
            const proc = spawn(config.python, [script, jobPath], { windowsHide: true });
            let out = "", err = "";
            proc.stdout.on("data", (d) => (out += d));
            proc.stderr.on("data", (d) => (err += d));
            proc.on("error", (e) => reject(new Error(`could not start python (${config.python}): ${e.message}`)));
            proc.on("close", (code) => {
              const lines = out.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
              if (code !== 0 || !lines.length) return reject(new Error(`the audio analysis failed: ${err.trim().split("\n").pop() || `exit ${code}`}`));
              resolve(lines[lines.length - 1]);
            });
          });
          const r = JSON.parse(line);
          if (r.ok === false || r.error) throw new Error(r.error || "the audio analysis failed");
          return r;
        } finally { await unlink(jobPath).catch(() => {}); }
      };
      const analyse = async (song, fps, { hits = "mix" } = {}) => {
        const candidates = [path.join(config.outputDir, song), path.join(CLIP_DIR, song)];
        let audio = null;
        for (const c of candidates) { try { await stat(c); audio = c; break; } catch { /* next */ } }
        if (!audio) throw new Error(`No song called ${song} in the library.`);
        const keysOf = (r, name) => (r.tracks?.[name]?.keys || []).map((k) => ({ t: k.t, v: k.v }));
        /* The mix gives the tracks that breathe and flash; the hits come from
         * the mix too unless the drums were asked for — then the drum stem is
         * separated first (demucs, once per song; the cover path shares it)
         * and the beats, bars and onsets are read off that alone. */
        const mix = await analyseFile(audio, fps, ["onset", "amplitude", "bass", "beat"]);
        let rhythm = mix;
        let rhythmPath = audio;
        if (hits === "drums") {
          const got = await ensureStem(song, "drums", { art, outputDir: config.outputDir, actor: who });
          rhythmPath = got.path;
          rhythm = await analyseFile(got.path, fps, ["onset"]);
        }
        const amp = keysOf(mix, "amplitude");
        return {
          beats: rhythm.beats || [], bars: rhythm.bars || [], bpm: rhythm.bpm ?? null,
          onsets: keysOf(rhythm, "onset"),
          tracks: { bass: keysOf(mix, "bass"), beat: keysOf(mix, "beat"), amplitude: amp },
          duration: Number(mix.seconds) || (amp.length ? amp[amp.length - 1].t : 0),
          hits, rhythmPath,
        };
      };
      const waitIdle = async () => {
        const until = Date.now() + 20 * 60_000;
        for (;;) {
          const s = art.status().art || {};   // status() nests under `art`
          if (!s.current && !(s.queued || 0)) return;
          if (Date.now() > until) throw new Error("the pictures did not finish within 20 minutes");
          await new Promise((r) => setTimeout(r, 4000));
        }
      };
      try {
        const out = await runReactive(b, {
          analyse,
          vfx: (body) => loop("/api/vfx", body),
          image: (body) => loop("/api/image", body),
          images: async () => {
            const r = await fetch(`http://127.0.0.1:${config.uiPort}/api/images`);
            return (await r.json()).images || [];
          },
          waitIdle,
          /* The Paint look's renderer: frames through the engine door, the
           * clip into the library, progress on the console. */
          /* ⚠ THE MINORS RULE, on the look's words with what the source clip
           * and the style pictures were made from (server/safety/lineage.js).
           * Paint's frames reach the engine one by one through /api/engine,
           * which sees the words but not this history, so it is judged here. */
          /* ⚠ A HOLD ON THE ENGINE DOOR, from the first frame to the last
           * (engine/client.js hold()). The frames are hundreds of door runs
           * with a few hundred ms between them, and the fresh-engine restart
           * before an H3 clip (art.js) waits for runs in flight: without the
           * hold it restarted in a gap, the next frame was refused and the
           * whole render was lost. */
          paint: async (po) => {
            const lin = lineage([po.clip, ...(Array.isArray(po.styles) ? po.styles : [])]);
            const d = paintDials(po.dials || {});
            assertSafe({ door: "reactive.paint", via: "reactive.paint", actor: who, texts: [d.styleA, d.styleB],
              context: lin.texts, flags: lin.flags });
            const release = engineDoor.hold("a Reactive Paint look");
            try {
              return await paintClip({ ...po, clipDir: CLIP_DIR, imageDir: IMAGE_DIR }, {
                actor: who,
                onProgress: (p) => console.log(`  [reactive paint] ${p.frame}/${p.frames} frames`),
              });
            } finally { release(); }
          },
          /* The Motion look: AnimateDiff through the engine door, adopted
           * into the clips library like any other render. The door judges
           * its graph with the source clip's and the pictures' history. Two
           * door runs, held together like Paint's frames. */
          motion: async (mo) => {
            const lin = lineage([mo.clip, ...(Array.isArray(mo.pictures) ? mo.pictures : [])]);
            const release = engineDoor.hold("a Reactive Motion look");
            try {
              return await motionClip({ ...mo, clipDir: CLIP_DIR, imageDir: IMAGE_DIR, safetyContext: lin.texts, safetyFlags: lin.flags },
                { engine: engineDoor, actor: who });
            } finally { release(); }
          },
        });
        return json(res, 200, out);
      } catch (err) {
        if (err?.safety) return json(res, 422, bodyOfError(err));
        /* The drum stem's refusal (no demucs here) keeps its 409 and setup id. */
        return json(res, refusalStatus(err, 400), { error: String(err.message || err), ...refusalFields(err) });
      }
    }

    if (p === "/api/tier" && req.method === "POST") {
      const b = await readBody(req);
      try {
        const r = await comfy.setTier(b.tier);
        config.tier = b.tier;
        savePrefs();
        jobs.emit("update", jobs.snapshot());
        return json(res, 200, { ok: true, tier: b.tier, backend: r });
      } catch (err) {
        return json(res, 500, { error: String(err.message || err) });
      }
    }

    /* A song rendered OUTSIDE the job queue — YuE2 through its driver, a file
     * from another machine — becomes a library track. A copy into outputDir is
     * all "importing" is, because the library lists that folder; the sidecar row
     * is what makes it more than a bare file. Its own route, because /api/track
     * acts on a file that EXISTS and guards on that first, and this makes one.
     *
     * ⚠ UNIQUE NAME, OR THE WRONG SONG. The MV route's import_song does
     * `try { stat(dest) } catch { copyFile }` under the source's basename, and
     * every YuE2 render is called audio.flac — so importing <run>/audio.flac
     * silently reused whichever audio.flac reached the folder first, and a 107 s
     * track reported 167 s. MEASURED 2026-09-11. Here the name comes from the
     * caller's id and a collision is refused instead of adopted. */
    if (p === "/api/library/import" && req.method === "POST") {
      const b = await readBody(req);
      const src = String(b.path || "");
      if (!src || !/\.(flac|wav|mp3|ogg|m4a|opus)$/i.test(src)) return json(res, 400, { error: "import needs a path to an audio file." });
      try { await stat(src); } catch { return json(res, 400, { error: `No file at ${src}` }); }
      const rawId = String(b.id || path.parse(src).name).replace(/[^\w.-]+/g, "_").slice(0, 72);
      /* ⚠ THE LIBRARY LISTS ONLY NAMES IT RECOGNISES. library.js:22 admits
       * files starting with aiplay / preview / edit / extend / merge — the job
       * runner's own vocabulary. A copy named anything else is on disk, in the
       * sidecar, and invisible: MEASURED 32/32 imported, 0/32 listed. So an
       * unprefixed id gets the library's own prefix rather than a silent no-show. */
      const id = /^(aiplay|preview|edit|extend|merge)/.test(rawId) ? rawId : `aiplay_${rawId}`;
      const dest = path.join(config.outputDir, `${id}${path.extname(src).toLowerCase()}`);
      const base = path.basename(dest);
      try { await stat(dest); return json(res, 409, { error: `${base} is already in the library; choose another id.`, file: base }); } catch { /* free */ }
      await copyFile(src, dest);
      const meta = (b.meta && typeof b.meta === "object") ? b.meta : {};
      /* The row's badge reads `model`; without it a YuE2 song is labelled int8,
       * which is a MiniMax quantisation and a false statement here. */
      library.remember(base, {
        title: String(b.title || meta.title || id).slice(0, 120),
        imported: true, importedFrom: src, importedAt: Date.now(),
        ...meta,
      });
      return json(res, 200, { ok: true, file: base });
    }

    // Star, pin, thumb, trash. Trash MOVES the file to output/trash rather than
    // deleting it — a bad click must not cost a 30 MB render.
    if (p === "/api/track" && req.method === "POST") {
      const b = await readBody(req);
      /* SEVERAL SONGS AT ONCE, for the Library's selection bar: one request and
       * one re-list, rather than a request and a full library scan per song.
       * The same three actions a row has (a flag, trash, restore), each song
       * judged on its own, so one missing file does not stop the rest. */
      if (b.action === "batch") {
        const bad = (f) => !f || f.includes("..") || f.includes("/") || f.includes("\\");
        const files = Array.isArray(b.files) ? [...new Set(b.files.map((f) => String(f || "")))] : [];
        if (!files.length || files.length > 2000 || files.some(bad)) return json(res, 400, { error: "bad files" });
        if (!["flag", "trash", "restore"].includes(b.op)) return json(res, 400, { error: "Unknown batch action." });
        if (b.op === "flag" && !["starred", "pinned", "archived"].includes(b.flag)) return json(res, 400, { error: "Unknown flag." });
        const failed = [];
        for (const f of files) {
          try {
            if (b.op === "flag") { library.setFlag(f, b.flag, !!b.value); maybePost(f, b.flag, !!b.value); }
            else if (b.op === "trash") await library.trash(f);
            else await library.restore(f);
          } catch (err) { failed.push({ file: f, error: String(err.message || err) }); }
        }
        return json(res, 200, { ok: true, done: files.length - failed.length, failed,
          library: await library.list(), trash: await library.listTrash() });
      }
      const file = String(b.file || "");
      if (!file || file.includes("..") || file.includes("/") || file.includes("\\")) {
        return json(res, 400, { error: "bad file" });
      }
      try {
        if (b.action === "flag") {
          library.setFlag(file, b.flag, b.value);
          maybePost(file, b.flag, b.value);
        }
        else if (b.action === "rename") {
          // Title is sidecar metadata, not the filename — renaming the file would
          // break the cover, stems and LRC that are all keyed to its stem.
          const title = String(b.title ?? "").trim().slice(0, 120);
          library.remember(file, { title: title || undefined });
          if (!title) {
            // Clearing it hands the name back to the library's own derivation.
            const m = library.meta.get(file);
            if (m) { delete m.title; library.dirty = true; library.save(); }
          }
        }
        /**
         * Edit everything a song carries ABOUT itself.
         *
         * ⚠ None of this re-renders audio. Style and lyrics are what PRODUCED
         * the track; changing them here corrects the record, it does not change
         * the recording. The dialog says so, because a field that looks like an
         * input invites the assumption that editing it does something.
         *
         * `notes` is separate from `caption` on purpose: caption is the prompt
         * the model was given, notes are what the human wants to remember.
         * Collapsing them would destroy the provenance the file is stamped with.
         */
        else if (b.action === "details") {
          const patch = {};
          if (b.title !== undefined) patch.title = String(b.title).trim().slice(0, 120) || undefined;
          if (b.notes !== undefined) patch.notes = String(b.notes).trim().slice(0, 2000);
          if (b.caption !== undefined) patch.caption = String(b.caption).trim().slice(0, 4000);
          if (b.lyrics !== undefined) patch.lyrics = String(b.lyrics).slice(0, 20000);
          library.remember(file, patch);
          if (b.title !== undefined && !patch.title) {
            const m = library.meta.get(file);
            if (m) { delete m.title; library.dirty = true; library.save(); }
          }
        }
        else if (b.action === "trash") await library.trash(file);
        else if (b.action === "restore") await library.restore(file);
        else return json(res, 400, { error: "Unknown action." });
        return json(res, 200, { ok: true, library: await library.list(), trash: await library.listTrash() });
      } catch (err) {
        return json(res, 400, { error: String(err.message || err) });
      }
    }

    // Recover lyrics and style for a track whose sidecar predates them. They
    // were written into the FLAC at generation time, so the file still knows
    // even when our JSON does not. Lazy — reading tags costs a subprocess, so it
    // happens when a panel opens, not on every library listing.
    if (p === "/api/trackmeta") {
      const file = url.searchParams.get("file") || "";
      if (!file || file.includes("..") || file.includes("/") || file.includes("\\")) {
        return json(res, 400, { error: "bad file" });
      }
      const found = await library.readTags(file);
      if (found?.lyrics || found?.caption) {
        library.remember(file, {
          lyrics: found.lyrics || undefined,
          caption: found.caption || undefined,
        });
      }
      return json(res, 200, found || {});
    }

    if (p === "/api/playlist" && req.method === "POST") {
      const b = await readBody(req);
      if (b.action === "create") library.createPlaylist(b.name);
      else if (b.action === "toggle") library.togglePlaylistFile(b.id, b.file);
      else if (b.action === "add" && Array.isArray(b.files)) {
        library.addToPlaylist(b.id, b.files.map(String).filter((f) => f && !/[\\/]|\.\./.test(f)));
      }
      else if (b.action === "delete") library.deletePlaylist(b.id);
      return json(res, 200, { playlists: library.playlists });
    }

    if (p === '/api/music/ace-check' && req.method === 'POST') {
      if (!sameOriginLocalJson(req)) return json(res, 403, { error: 'Use this PC’s Studio to check Music setup.' });
      try {
        const body = await readBody(req);
        return json(res, 200, await checkAceMusic(body, { config, getShelf: aceShelf,
          localFiles: async () => scanBases(await modelBases()), engine: engineDoor,
          remoteReadiness: (plan, options) => remoteRoutes.modelReadiness(plan, options) }));
      } catch (e) { return json(res, 400, { error: e.message }); }
    }

    if (p === "/api/generate" && req.method === "POST") {
      /* A song costs GPU time, and with API mode on it bills the person's own
       * fal.ai or MiniMax key: only Studio's page and local clients queue one. */
      if (!sameOriginLocalJson(req)) return json(res, 403, { error: "Songs are only queued from Studio's own page or a local client." });
      const body = await readBody(req);
      const batchMusicMetadata = batchMusicBridge.metadata(req);
      if (typeof body?.caption !== "string" || !body.caption.trim()) return json(res, 400, { error: "Add a style description." });
      if (body.engine !== undefined && !Object.hasOwn(config.music.engines, body.engine)) return json(res, 400, {error:"Unknown music engine. Nothing was queued."});
      // No engine named: the default follows the disk when nobody chose (machineDefaults).
      if (body.engine === undefined && typeof machineDefaults === "function") await machineDefaults().catch(() => null);
      const requestedEngine=body.engine || config.music.engine;
      try {
        if (requestedEngine !== "yue2-comfy")
        validateYue2StyleAdapter({ engine: requestedEngine, lora: body.lora, loraClip: body.loraClip,
          cot: body.cot || "full", explicit: true });
      } catch (error) { return json(res, 400, { error: error.message, reason: error.reason }); }
      /* YuE2 sings labelled lyrics (server/music/yue-lyrics.js): lyrics with no
       * [Verse] / [Chorus] at all are given them, for every YuE2 build. The
       * song keeps the labelled text, so what rendered is what is stored. */
      if (/^yue2(-|$)/.test(requestedEngine) && !body.instrumental) {
        const labelled = labelYueLyrics(body.lyrics);
        if (labelled.changed) {
          body.lyrics = labelled.lyrics;
          console.log(`  [yue2] the lyrics had no section labels; [Verse]/[Chorus] were added before rendering`);
        }
      }
      if (config.musicOnly && requestedEngine !== "yue2-gguf" && !(requestedEngine === "yue2-comfy" && comfyWanted)) return json(res, 400, {error:"Music-only mode runs YuE2 (native GGUF, or through ComfyUI when a YuE2 checkpoint is found). Start full Studio for other engines."});
      if (requestedEngine === "yue2-gguf") {
        try {
          const named=body.quantization!==undefined;
          const nativeJob=prepareGgufJob(body,prov.actorFrom(req));
          if (ggufSetup.pending) return json(res, 409, {error:"Wait for the native installation to finish."});
          // No precision named: the kit answers for the one that is installed, so a
          // Q8-only install is not refused over a Q4 nobody asked for.
          const kit=await ggufSetup.status({quantization:named?nativeJob.quantization:undefined});
          if (!named && kit.quantization) nativeJob.quantization=kit.quantization;
          if (ggufSetup.pending) return json(res, 409, {error:"Wait for the native installation to finish."});
          if (!kit.ready) return json(res, 400, {error:kit.message,reason:"kit-missing",needsModel:"musicYue2Gguf",engine:"yue2-gguf"});
          batchMusicBridge.beforeQueue(req);
          const job=jobs.enqueue({ ...nativeJob, ...batchMusicMetadata, ...(body.postprocess === false ? { stages: { cover: false, stems: false, lrc: false, video: false } } : {}) });
          batchMusicBridge.record(req,job);
          return json(res, 200, {ok:true,engine:"yue2-gguf",...jobs.snapshot(),job:{id:job.id,title:job.title,engine:"yue2-gguf",quantization:job.quantization}});
        } catch(err) {return json(res, 400, {error:err.message,reason:err.refusal||"request",engine:"yue2-gguf"});}
      }
      /* ⚠ REFUSE AN ENGINE THIS DOOR CANNOT REACH, rather than quietly using
       * the one it can. An engine whose `renderPath` is false in
       * config.music.engines has wiring that is not finished; rendering with
       * the other engine instead would stamp the song with a model that did
       * not make it, and the two carry DIFFERENT rights classes — a false
       * licence claim rather than a cosmetic mismatch. That is why this
       * refuses instead of substituting. (YuE2 carried `false` until
       * 2026-09-11; its branch is below.) */
      /* The Music page's choice, unless the body names an engine for THIS song —
       * MCP's make_song does, so an agent can render with either without
       * flipping the page's setting under whoever is typing at it. An unknown
       * name falls back to the page's choice rather than refusing: the field
       * is a preference, and the response says which engine took the job. */
      const musicEngine = (typeof body.engine === "string" && config.music.engines[body.engine])
        ? body.engine : config.music.engine;
      /* A per-job engine skips the switch, and the switch is where "are the
       * weights here" is asked (POST /api/music action engine). Ask it here
       * for a named engine, the same way, so an absent kit answers at the
       * click and not as a failed job. YuE2's own kit check follows below. */
      /* yue2-comfy is checked below by its checkpoint, not by the Python kit's row. */
      if (typeof body.engine === "string" && musicEngine === body.engine && musicEngine !== config.music.engine
          && musicEngine !== "yue2-comfy") {
        const capId = MODEL_TO_CAPABILITY[musicEngine];
        const cap = capId ? (await models.status()).find((c) => c.id === capId) : null;
        /* RunPod GPU mode: the song renders on the Pod, whose worker checks the
         * graph against ITS files and names any that are missing. */
        if (cap && !cap.ready && !config.remoteOnly) {
          const gb = ((cap.totalBytes - cap.haveBytes) / 1e9).toFixed(1);
          return json(res, 400, {
            error: cap.gated
              ? `${config.music.engines[musicEngine].label} cannot be downloaded by Studio (${gb} GB, access-gated repository). ${cap.gated.how}`
              : `${config.music.engines[musicEngine].label} is not downloaded yet (${gb} GB missing). Open the Models screen.`,
            engine: musicEngine, needsModel: cap.gated ? null : capId, capability: capId, gated: cap.gated || null, reason: "weights-missing",
          });
        }
      }
      {
        const eng = config.music.engines[musicEngine];
        if (eng && eng.renderPath === false) {
          return json(res, 400, {
            error: `${eng.label} cannot render from here yet: its wiring is marked unfinished `
              + `(renderPath: false in server/config.js). Rendering with another engine instead `
              + `would stamp the song with a model that did not make it, and the two do not share `
              + `a licence. Switch the engine on the Music page to render here.`,
            engine: musicEngine,
            /* So a UI or an agent can say WHY, rather than only that it failed. */
            reason: "no-render-path",
          });
        }
      }

      /* PAID, SO ASKED FOR EVERY TIME (server/cloud-switch.js). With the hosted
       * engine switched on, a MiniMax song bills the person's own key: it is
       * queued only when THIS request carries confirmSpend: true, and the
       * refusal says what it would cost and which key it would bill. The job
       * carries paidConfirmed, which the runner checks again before it sends. */
      const paidSong = hostedWouldBill({ apiEnabled: !!config.api.enabled, engine: musicEngine });
      if (paidSong && body.confirmSpend !== true) {
        const refusal = paidRefusal(await hostedQuote(Math.min(Math.max(Number(body.maxDuration) || 240, 30), 300)));
        return json(res, refusal.status, refusal.body);
      }

      /* ── YuE2: the second kind of job. ─────────────────────────────────
       * Same door for the browser and for MCP's make_song, so an agent's song
       * and a typed one take the identical path and file the same way. The
       * refusals that can be answered NOW are answered here (bracketed section
       * labels, a preview that does not exist, a precision the card lacks);
       * the ones that need the driver (a busy card, a bad score) surface as
       * the job's own `error` with the door's sentence, minutes later at most.
       * The rung is the ladder's choice for the WANTED length (yue_fit.js) —
       * the same answer the info box on the Create form showed. */
      if (musicEngine === "yue2") {
        if (["q4_0", "q8_0"].includes(body.quantization)) {
          return json(res, 400, {
            error: "Q4_0 and Q8_0 require the native yue2-gguf engine. No Python BF16 fallback was started.",
            engine: musicEngine, reason: "precision-engine-mismatch",
          });
        }
        if (body.preview) {
          return json(res, 400, {
            error: "YuE2 has no preview: every render is the full model writing a score and "
              + "singing it, and there is no cheaper pass to offer. Press Create.",
            engine: musicEngine, reason: "no-preview",
          });
        }
        try {
          refuseLyrics(body.lyrics || "", { allowSectionLabels: !!body.allowSectionLabels });
        } catch (e) {
          return json(res, 400, { error: e.message, engine: musicEngine, reason: e.refusal || "lyrics" });
        }
        /* The kit, checked at the door — a stat() per file, so it is answerable
         * NOW. The engine switch performs this check; a per-job `engine` from
         * MCP skips the switch, and without this line the answer would arrive
         * minutes later as a failed job on a machine that never had the weights. */
        {
          const kit = await yueStatus();
          if (!kit.installed) {
            return json(res, 400, {
              error: "YuE2 is not set up on this machine, so nothing was started:\n"
                + (kit.why || []).map((w) => `  - ${w}`).join("\n")
                + "\nOpen the Models screen, or choose MiniMax Music 3.",
              engine: musicEngine, reason: "kit-missing", needsModel: "musicYue2",
            });
          }
        }
        const capability = await cudaCapability();
        const quantization = body.quantization === "fp8" ? "fp8" : "none";
        if (quantization === "fp8" && !fp8Allowed(capability)) {
          return json(res, 400, {
            error: `8-bit needs an NVIDIA card of compute capability 8.9 or newer (RTX 40-series `
              + `or later); this one reports ${capability ? capability.join(".") : "no CUDA device"}, `
              + `so the kernels do not exist on it. Choose the model's own bf16 precision.`,
            engine: musicEngine, reason: "fp8-capability",
          });
        }
        const want = Number(body.maxDuration) > 0 ? Number(body.maxDuration) : null;
        const chosen = fit(want, { capability });
        const rung = { id: chosen.rung.id, label: chosen.rung.label, ...rungArgs(chosen.rung.id) };
        const cot = ["full", "melody", "off"].includes(body.cot) ? body.cot : "full";
        let abc = typeof body.abc === "string" && body.abc.trim() ? body.abc : null;
        /* Key, tempo, meter: an OPEN seed score of headers only, which the
         * planner continues (server/music/seed.js). Only when no score was
         * supplied and the plan is on; refused by sentence when a value is
         * out of range. */
        let seeded = false;
        if (!abc && cot !== "off" && (body.key || body.bpm || body.meter)) {
          try { abc = seedScore({ key: body.key, bpm: body.bpm, meter: body.meter }); seeded = !!abc; }
          catch (e) { return json(res, 400, { error: e.message, engine: musicEngine, reason: "seed" }); }
        }
        /* The sampler's dials, range-checked here with the vendor's own limits
         * (protocol.py Sampling.__post_init__) so a slider cannot queue a
         * render that dies in the driver. */
        const dial = (v, lo, hi, int = false) => {
          if (v === undefined || v === null || v === "") return undefined;
          const n = Number(v);
          if (!Number.isFinite(n) || n < lo || n > hi || (int && !Number.isInteger(n))) throw new Error(`${n} is outside ${lo}–${hi}`);
          return n;
        };
        let sampling = null, planSampling = null;
        try {
          const s = { temperature: dial(body.temperature, 0, 5), top_p: dial(body.topP, 0.01, 1), top_k: dial(body.topK, 1, 32768, true), repetition_penalty: dial(body.repetitionPenalty, 0.01, 10) };
          const p = { temperature: dial(body.planTemperature, 0, 5), top_p: dial(body.planTopP, 0.01, 1) };
          sampling = Object.fromEntries(Object.entries(s).filter(([, v]) => v !== undefined)); if (!Object.keys(sampling).length) sampling = null;
          planSampling = Object.fromEntries(Object.entries(p).filter(([, v]) => v !== undefined)); if (!Object.keys(planSampling).length) planSampling = null;
        } catch (e) {
          return json(res, 400, { error: `A sampler dial is out of range: ${e.message}. Temperature 0–5, top-p 0.01–1, top-k 1–32768, repetition penalty 0.01–10.`, engine: musicEngine, reason: "sampling" });
        }
        /* A supplied score with the chain of thought off is refused here, in
         * the door's own words (protocol.py:99), rather than silently dropped
         * — the first version dropped it and still filed the render as a
         * child of the score's version, a lineage claim about notes the model
         * never saw. The lineage fields travel only with the score. */
        if (abc && cot === "off") {
          return json(res, 400, {
            error: "A supplied score needs the chain of thought on — set it to full or melody, or "
              + "untick \"render from this score\". With it off the model plans nothing and cannot "
              + "take a score (protocol.py:99), so nothing was started.",
            engine: musicEngine, reason: "score-needs-cot",
          });
        }
        /* COVER A REAL SONG. Two readings of the same recording go in: its
         * SCORE (SheetSage2, in `abc` above) and the first seconds of its
         * PERFORMANCE, read into YuE2's own codes by the real-audio tokenizer.
         * The model then performs that score in the caption's style, primed by
         * what the original sounded like.
         *
         * ⚠ THIS IS A CREATE, NOT AN EDIT, and the distinction is mechanical
         * rather than philosophical. /api/extend's finish splices on
         * `job.extendedFrom` and keeps the source's own samples up to the seam
         * — right for a continuation, and for a cover it would ship the
         * original recording inside the deliverable. So the lineage rides in
         * `coverOf`, which nothing splices on, and the render lands whole.
         *
         * ⚠ EIGHT SECONDS, NOT EIGHTY PER CENT. A continuation primes on most
         * of its take; a cover primes on a little. Measured on this rig, the
         * tokenizer's codes are flatter than the model's own — 0.43–0.53
         * distinct codes per frame against 0.68–0.73, holding one code for up
         * to 8 frames where a real trajectory never repeats more than twice —
         * so a long prime walks the sampler off its own distribution, and it
         * re-renders the original's arrangement under a caption that asks for
         * a different one. A short prime sets the key and the pocket. */
        let coverCodes = null, coverSeconds = 0, coverFile = null, coverTokenized = null, coverFit = null;
        if (body.coverOf && typeof body.coverOf === "object") {
          coverFile = String(body.coverOf.file || "");
          if (!coverFile || coverFile.includes("..") || coverFile.includes("/") || coverFile.includes("\\")) {
            return json(res, 400, { error: "coverOf.file must be a library file name.", engine: musicEngine, reason: "cover-source" });
          }
          const meta = library.meta.get(coverFile);
          if (!meta) {
            return json(res, 400, {
              error: `${coverFile} is not in the library, so nothing can be read from it. Import it first.`,
              engine: musicEngine, reason: "cover-source",
            });
          }
          if (!abc) {
            return json(res, 400, {
              error: "A cover needs the song's score: run song_to_score on it and send the result as `abc`. "
                + "Without one the model would perform the caption alone, which is a new song, not a cover.",
              engine: musicEngine, reason: "cover-score",
            });
          }
          if (body.abcOpen === true) {
            return json(res, 400, {
              error: "A cover's score is performed, not continued: leave it closed. With the score open the "
                + "planner writes new bars past it, and the key and tempo you asked to keep hold only for "
                + "the opening.",
              engine: musicEngine, reason: "cover-open-score",
            });
          }
          if (!body.instrumental && !(body.lyrics || "").trim()) {
            return json(res, 400, {
              error: "Say the words, or say it is instrumental. A cover with neither renders as an instrumental "
                + "by accident, which is rarely what a cover is for.",
              engine: musicEngine, reason: "cover-words",
            });
          }
          const tok = await tokenizerStatus();
          if (!tok.ready) {
            return json(res, 400, {
              error: "A cover reads the original into YuE2's own tokens first: download the YuE2 real-audio "
                + "tokenizer from the Models screen.",
              engine: musicEngine, reason: "tokenizer-missing", missing: tok.missing,
            });
          }
          const dur = meta.durationSeconds || 0;
          const askedSecs = body.coverOf.seconds === undefined ? 8 : Number(body.coverOf.seconds);
          const ceiling = Math.min(30, Math.max(1, Math.floor(dur ? dur - 1 : 30)));
          if (!Number.isFinite(askedSecs) || askedSecs < 1 || askedSecs > ceiling) {
            return json(res, 400, {
              error: `How much of the original to start from must be 1 to ${ceiling} seconds`
                + `${dur ? ` (the track is ${Math.round(dur)} s)` : ""} — got ${body.coverOf.seconds}. `
                + "A long prime re-renders the original's own arrangement under a caption asking for another.",
              engine: musicEngine, reason: "cover-seconds",
            });
          }
          coverSeconds = Math.round(askedSecs);
          /* The whole track is read, not only the primed seconds: the codes are
           * kept by the audio and continuing this track later then costs
           * nothing. On a card with a render in flight that reading is the
           * processor's job — MERT in bf16 is 1.3 GB and there is no room. */
          let coverSource = path.join(config.outputDir, coverFile), coverStem = null;
          if (body.coverOf.stem) {
            if (!STEMS.includes(String(body.coverOf.stem))) {
              return json(res, 400, { error: `No stem called "${body.coverOf.stem}". Demucs writes: ${STEMS.join(", ")}.`, engine: musicEngine, reason: "stem" });
            }
            coverStem = String(body.coverOf.stem);
            try {
              const got = await ensureStem(coverFile, coverStem, { art, outputDir: config.outputDir, actor: prov.actorFrom(req) });
              coverSource = got.path;
            } catch (e) {
              const fail = stemFailure(e, coverStem, { engine: musicEngine });
              return json(res, fail.status, fail.body);
            }
          }
          const busy = await engineDoor.status().then((s) => (s.running || []).length > 0).catch(() => true);
          try {
            const r = await tokenizeTrack({ source: coverSource, device: busy ? "cpu" : null });
            coverCodes = r.dir;
            coverTokenized = { frames: r.frames, seconds: r.seconds, device: r.device, cached: !!r.cached, stem: coverStem };
          } catch (e) {
            return json(res, e?.status || 500, { error: e?.message || String(e), engine: musicEngine, reason: e?.reason || "tokenizer-failed", ...refusalFields(e) });
          }
          /* The render is prime + new, so the memory plan and the sampler's
           * stop are sized on the total rather than on the new part alone. */
          coverFit = fit((want || 180) + coverSeconds, { capability });
        }
        const cfgRaw = body.cfgScale === "" || body.cfgScale == null ? null : Number(body.cfgScale);
        batchMusicBridge.beforeQueue(req);
        const job = jobs.enqueue({
          ...batchMusicMetadata,
          engine: "yue2",
          actor: prov.actorFrom(req),
          ...(body.postprocess === false ? { stages: { cover: false, stems: false, lrc: false, video: false } } : {}),
          title: body.title?.trim() || deriveTitle({ lyrics: body.lyrics, caption: body.caption }),
          /* An instrumental on YuE2 is a phrasing, not a flag: the vendor
           * exposes none, and the model sings brackets, so MiniMax's tag
           * scaffold cannot be used. Empty lyrics plus a style that says so
           * is the whole mechanism; whether the model keeps quiet is measured
           * per render, not promised here. */
          caption: body.instrumental
            ? `${body.caption.trim().replace(/[.,;\s]+$/, "")}. Instrumental, no vocals, no singing, no voice.`
            : body.caption.trim(),
          lyrics: body.instrumental ? "" : (body.lyrics || ""),
          /* protocol.py:95 — an integer in [0, 2^63). The random one stays in
           * MiniMax's 32-bit range so the seed field on the page reads the same. */
          seed: Number.isFinite(body.seed) ? Math.max(0, Math.floor(body.seed)) : Math.floor(Math.random() * 4294967296),
          cot,
          /* cfg_scale in [0, 20] (protocol.py:101); null is the model's own
           * default — 1.0, or 1.01 with the chain of thought off. */
          cfgScale: Number.isFinite(cfgRaw) ? Math.min(Math.max(cfgRaw, 0), 20) : null,
          /* A supplied score is honoured verbatim for zero planning tokens
           * (yue.js STAGES "Using provided score"). It needs cot melody/full
           * (protocol.py:99), so with cot off it is dropped rather than refused
           * by the driver eight minutes in. */
          abc,
          /* The hum-to-song recipe: with a score, leave it open for the planner. */
          abcOpen: !!abc && (body.abcOpen === true || seeded),
          seeded,
          sampling, planSampling,
          scoreSlug: abc && typeof body.scoreSlug === "string" && /^[a-z0-9][a-z0-9-]{0,79}$/.test(body.scoreSlug) ? body.scoreSlug : null,
          scoreVersion: abc && typeof body.scoreVersion === "string" && /^[\w.-]{1,40}$/.test(body.scoreVersion) ? body.scoreVersion : null,
          wantSeconds: want,
          rung,
          fitCeiling: chosen.ceiling,
          quantization,
          /* The solver's step count: 32 (the vendor's) or 16 (MEASURED the
           * same render — narab_verdict, 2026-09-11). Nothing else is offered
           * because nothing else was measured. */
          narSteps: Number(body.narSteps) === 16 ? 16 : 32,
          /* A song longer than the vendor's 360 s stop asks the sampler for
           * more. fit() owns the number (maxTokensFor) so the box the form
           * showed and the job that follows it are one decision; the driver's
           * exact clamp (which knows the plan's prefix) trims it under the
           * context window. An attempt past what this card has measured. */
          maxTokens: maxTokensFor(want),
          allowSectionLabels: !!body.allowSectionLabels,
          instrumental: !!body.instrumental,
          preview: false,
          model: "YuE2 3B",
          /* Last, so the cover's own duration wins over the plain one above. */
          ...(coverCodes ? {
            extendCodes: coverCodes,
            fromSeconds: coverSeconds,
            /* ⚠ coverOf, NEVER extendedFrom: the finish splices on that name. */
            coverOf: coverFile,
            tokenized: coverTokenized,
            wantSeconds: (want || 180) + coverSeconds,
            maxTokens: maxTokensFor((want || 180) + coverSeconds),
            rung: { id: coverFit.rung.id, label: coverFit.rung.label, ...rungArgs(coverFit.rung.id) },
            fitCeiling: coverFit.ceiling,
          } : {}),
        });
        batchMusicBridge.record(req,job);
        return json(res, 200, {
          job: jobReceipt(job), engine: "yue2",
          rung: coverCodes ? { id: coverFit.rung.id, label: coverFit.rung.label } : rung,
          ceiling: (coverCodes ? coverFit : chosen).ceiling,
          promoted: (coverCodes ? coverFit : chosen).promoted,
          ...(coverCodes ? { cover: { file: coverFile, seconds: coverSeconds, tokenized: coverTokenized } } : {}),
        });
      }

      /* ACE-Step 1.5: the refusals that cost nothing, then everything the graph
       * needs, decided here so the job carries exactly what renders. */
      let aceJob = null;
      if (musicEngine === "ace-step15") {
        if (body.preview) {
          return json(res, 400, { error: "ACE-Step has no preview pass; turbo is already 8 steps. Press Create instead.", engine: musicEngine, reason: "no-preview" });
        }
        const ace = await aceShelf();
        const dit = selectedAceDit(ace.dits, body.aceDit ?? config.music.aceModel);
        if (!dit || !ace.ready) {
          return json(res, 400, {
            error: `ACE-Step 1.5 is not ready: ${ace.missing || (config.music.aceModel ? 'the selected DiT is missing' : 'no ACE-Step 1.5 DiT is installed')}. Open Models or Cloud Setup.`,
            engine: musicEngine, reason: "weights-missing", needsModel: musicCapabilityFor("ace-step15", config.music.aceModel),
          });
        }
        try { selectAceMusicModels(ace, { dit, lm: body.aceLm ?? config.music.aceLm }); }
        catch (e) { return json(res, 400, { error: e.message, reason: 'planner-missing' }); }
        if (config.remoteOnly && (body.lora || body.aceCover)) return json(res, 400, { error: 'Remote ACE LoRAs and cover inputs need a supported upload workflow. Use the local workflow for these controls.', reason: 'unsupported-remote-input' });
        const shelf = config.remoteOnly ? [] : await scanBases(await modelBases());
        const askedLora = config.remoteOnly ? '' : body.lora === undefined ? config.music.aceLora : body.lora;
        let loraName = typeof askedLora === "string" && askedLora.trim() ? requireModelName(askedLora) : null;
        if (loraName) loraName = findShelfModel(shelf, "loras", loraName)?.name || loraName;
        if (loraName && !(/\.safetensors$/i.test(loraName) && shelf.some((f) => f.folder === "loras" && f.name === loraName))) {
          return json(res, 400, { error: `The LoRA ${bareName(loraName)} is not in a loras folder. Pick another, or choose none.`, engine: musicEngine, reason: "lora-missing" });
        }
        /* The song to cover: an upload /api/refaudio named, or a Library song
         * copied into ComfyUI's input folder. A name, never a path. */
        let cover = null;
        const c = body.aceCover;
        if (c && typeof c === "object") {
          if (c.upload) {
            const nm = path.basename(String(c.upload));
            if (!STAGED_SONG.test(nm)) return json(res, 400, { error: "That cover source was not uploaded here.", reason: "cover-missing" });
            if (!(await stat(path.join(config.inputDir, nm)).catch(() => null))) return json(res, 400, { error: "The uploaded cover source is gone. Add it again.", reason: "cover-missing" });
            cover = nm;
          } else if (c.song) {
            /* songstage.js: any name the Library lists (it refused brackets,
             * commas and accents with "not in the output folder any more"). */
            try { cover = await stageLibrarySong(c.song, { outputDir: config.outputDir, inputDir: config.inputDir }); }
            catch (err) { return json(res, 400, { error: err.message, reason: "cover-missing", song: err.song || null }); }
          }
        }
        const seedNow = Number.isFinite(body.seed) ? body.seed : Math.floor(Math.random() * 4294967296);
        body.seed = seedNow;
        const prepared = prepareAceMusicInput(body, { shelf: ace, savedDit: config.music.aceModel,
          savedLm: config.music.aceLm, lora: loraName, cover, defaultLoraStrength: config.music.aceLoraStrength ?? 1,
          maxDuration: config.music.engines['ace-step15'].maxDuration || 300 });
        aceJob = prepared.job;
        body.lyrics = prepared.lyrics;
        if (prepared.profile?.id === 'ace15-xl-sft') {
          const checked = await checkAceMusic({ ...body, verify: true }, { config, prepared, getShelf: async () => ace,
            localFiles: async () => scanBases(await modelBases()), engine: engineDoor,
            remoteReadiness: (plan, options) => remoteRoutes.modelReadiness(plan, options) });
          if (!checked.ready) return json(res, 400, { error: checked.error || 'Check the selected model files, AI connection and workflow before creating.', reason: 'ace-not-ready', readiness: checked });
        }
      }

      /* YuE2 through ComfyUI: the refusals that cost nothing. */
      let yueLora = null, yueLoraStrength = 1, yueLoraClip = null, yueLoraClipStrength = 1, yueSheet = null, yueCheckpoint = null, yueComfy = null;
      let yue2Model = null;
      if (musicEngine === "yue2-comfy") {
        if (body.preview) {
          return json(res, 400, { error: "YuE2 has no preview pass: every render is the full model. Press Create instead.", engine: musicEngine, reason: "no-preview" });
        }
        /* THE SCORE AND THE DIALS (server/music/yue2-comfy-input.js). A
         * supplied score is carried to the graph; what the graph cannot do
         * (an open score, a key/tempo/meter seed, the cover prime) is refused
         * by sentence. The first version read `abc` only for the Python kit,
         * so a hummed score was accepted here and never sung. */
        try {
          yueComfy = yue2ComfyFields(body, { cot: ["full", "melody", "off"].includes(body.cot) ? body.cot : "full" });
        } catch (e) {
          return json(res, e.status || 400, { error: e.message, engine: "yue2-comfy", reason: e.reason });
        }
        if (body.checkpoint !== undefined) {
          try { body.checkpoint = requireModelName(body.checkpoint); }
          catch (err) { return json(res, 400, { error: err.message, reason: "checkpoint" }); }
        }
        let ckpt = body.checkpoint ?? config.music.yue2Checkpoint ?? (config.remoteOnly ? "yue2_3b_int8_convrot.safetensors" : undefined);
        const shelf = await scanBases(await modelBases());
        const found = !config.remoteOnly && ckpt && findShelfModel(shelf, "checkpoints", ckpt);
        if (found) ckpt = found.name;
        if (!found && !config.remoteOnly) {
          /* NONE AT ALL: a fresh install whose music default is YuE2 through
           * ComfyUI (server/music-default.js). The page opens the download for
           * that row (needsModel), not a list to pick from. */
          const anyYue = shelf.some((f) => f.folder === "checkpoints" && /yue2?/i.test(modelLeaf(f.name)) && /\.(safetensors|sft)$/i.test(f.name));
          if (!ckpt && !anyYue) {
            /* The size from the catalogue row the Models screen fetches, never typed here. */
            const get = CATALOG.find((c) => c.id === MODEL_TO_CAPABILITY["yue2-comfy"])?.files?.[0]?.bytes;
            return json(res, 400, {
              error: `YuE2 3B for ComfyUI is not on this PC yet${get ? ` (the ${(get / 1e9).toFixed(2)} GB int8 build)` : ""}. Open the Models screen to get it.`,
              engine: musicEngine, reason: "weights-missing", needsModel: MODEL_TO_CAPABILITY["yue2-comfy"],
            });
          }
          return json(res, 400, {
            error: ckpt
              ? `The YuE2 checkpoint ${bareName(ckpt)} is no longer in a checkpoints folder. Pick another in the music model list.`
              : "No YuE2 checkpoint is chosen. Pick one in the music model list (Models screen or Music tab).",
            engine: musicEngine, reason: "weights-missing",
          });
        }
        if (found) {
          const checked = await yue2CheckpointInspector(engineDoor)(found.full);
          if (!checked.available) return json(res, 400, { error: checked.note, engine: musicEngine, reason: checked.reason });
          yue2Model = checked.model;
        }
        yueCheckpoint = ckpt;
        /* The LoRA, if one is named — by this request, else by the Music tab's
         * saved choice. "" means none, whatever is saved. A name that is not on
         * any loras shelf is refused here, not dropped: LoraLoaderModelOnly
         * skips keys it cannot match without an error, and a render that
         * silently ignored the LoRA is the failure the picker exists to end. */
        const askedLora = body.lora === undefined ? config.music.yue2Lora : body.lora;
        let loraName = typeof askedLora === "string" && askedLora.trim() ? requireModelName(askedLora) : null;
        if (loraName) loraName = findShelfModel(shelf, "loras", loraName)?.name || loraName;
        if (loraName && !(/\.safetensors$/i.test(loraName) && shelf.some((f) => f.folder === "loras" && f.name === loraName))) {
          return json(res, 400, {
            error: `The LoRA ${bareName(loraName)} is not in a loras folder. Pick another under Melody & score, or choose none.`,
            engine: musicEngine, reason: "lora-missing",
          });
        }
        yueLora = loraName;
        yueLoraStrength = Number.isFinite(Number(body.loraStrength))
          ? Math.min(Math.max(Number(body.loraStrength), -4), 4)
          : (Number.isFinite(config.music.yue2LoraStrength) ? config.music.yue2LoraStrength : 1);
        /* THE PLANNER'S LoRA, the same way: this request's, else the saved
         * one, "" for none. And the one case the Studio picks by itself: an
         * instrumental with nothing named, when the catalogued instrumental
         * planner LoRA is on a loras shelf — the planner is patched to write
         * a sectioned instrumental and the sheet becomes "[instrumental]",
         * the bare form its card asks for. Without the file, an instrumental
         * stays what it was: a phrasing of the style and empty words. */
        const onShelf = (n) => /\.safetensors$/i.test(n) && !!findShelfModel(shelf, "loras", n);
        const askedClip = body.loraClip === undefined ? config.music.yue2LoraClip : body.loraClip;
        let clipName = typeof askedClip === "string" && askedClip.trim() ? requireModelName(askedClip) : null;
        /* Not beside a supplied score: the planner does not run then (node 4
         * is left out), so the reason for the pick is gone, and the same
         * language model would sing the score through an adapter nobody has
         * measured there. A planner LoRA the request names is still honoured. */
        if (!clipName && body.loraClip === undefined && body.instrumental && !yueComfy.abc && onShelf(INSTRUMENTAL_PLANNER_LORA)) {
          clipName = INSTRUMENTAL_PLANNER_LORA;
        }
        if (clipName) clipName = findShelfModel(shelf, "loras", clipName)?.name || clipName;
        if (clipName && !onShelf(clipName)) {
          return json(res, 400, {
            error: `The planner LoRA ${bareName(clipName)} is not in a loras folder. Pick another under Melody & score, or choose none.`,
            engine: musicEngine, reason: "lora-missing",
          });
        }
        yueLoraClip = clipName;
        yueLoraClipStrength = Number.isFinite(Number(body.loraClipStrength))
          ? Math.min(Math.max(Number(body.loraClipStrength), -4), 4)
          : (Number.isFinite(config.music.yue2LoraClipStrength) ? config.music.yue2LoraClipStrength : 1);
        if (body.instrumental && modelLeaf(yueLoraClip) === INSTRUMENTAL_PLANNER_LORA) yueSheet = "[instrumental]";
      }
      if (musicEngine === "yue2-comfy") {
        try { validateYue2StyleAdapter({ engine: musicEngine, lora: yueLora, loraClip: yueLoraClip, cot: body.cot || "full" }); }
        catch (error) { return json(res, 400, { error: error.message, reason: error.reason }); }
      }
      batchMusicBridge.beforeQueue(req);
      const job = jobs.enqueue({
        ...batchMusicMetadata,
        ...(aceJob || {}),
        ...(musicEngine === "yue2-comfy" ? {
          engine: "yue2-comfy",
          cot: ["full", "melody", "off"].includes(body.cot) ? body.cot : "full",
          narSteps: Number(body.narSteps) > 0 ? Math.min(Math.max(Math.round(Number(body.narSteps)), 8), 64) : 32,
          yue2Checkpoint: yueCheckpoint, yue2Model,
          lora: yueLora, loraStrength: yueLoraStrength,
          loraClip: yueLoraClip, loraClipStrength: yueLoraClipStrength,
          /* The pump hands these three to buildYue2ComfyGraph (jobs.js); the
           * score's lineage rides only with a score, as on the Python kit. */
          abc: yueComfy.abc, sampling: yueComfy.sampling, planSampling: yueComfy.planSampling,
          scoreSlug: yueComfy.abc && typeof body.scoreSlug === "string" && /^[a-z0-9][a-z0-9-]{0,79}$/.test(body.scoreSlug) ? body.scoreSlug : null,
          scoreVersion: yueComfy.abc && typeof body.scoreVersion === "string" && /^[\w.-]{1,40}$/.test(body.scoreVersion) ? body.scoreVersion : null,
        } : {}),
        /* WHO asked, stamped at the API boundary (provenance.js). The browser
         * carries no actor header → "user"; MCP always sends agent:<name>;
         * nothing can claim "user" through the header. Rides the job so the
         * ledger's generate event carries it when the song lands. */
        actor: prov.actorFrom(req),
        ...(paidSong ? { paidConfirmed: true } : {}),
        ...(body.postprocess === false ? { stages: { cover: false, stems: false, lrc: false, video: false } } : {}),
        /* Derived here rather than in the browser, so an overnight run, an API
         * caller and the Create form all get the same treatment. The client's
         * own first-lyric-line guess still arrives as `body.title`; this only
         * fires when nothing at all was supplied. */
        title: body.title?.trim()
          || deriveTitle({ lyrics: body.lyrics, caption: body.caption }),
        caption: body.caption.trim(),
        lyrics: yueSheet ?? (["yue2", "yue2-comfy"].includes(musicEngine) ? (body.lyrics || "") : (body.lyrics || "").trim()),
        // The performance. Holding this steady is what lets the AR stage be reused.
        seed: Number.isFinite(body.seed) ? body.seed : Math.floor(Math.random() * 4294967296),
        // The mix. A re-roll keeps `seed` and changes only this, so ComfyUI reuses
        // the cached conditioning and the render costs ~60% of a full one.
        mixSeed: Number.isFinite(body.mixSeed) ? body.mixSeed : undefined,
        maxDuration: Math.min(Math.max(Number(body.maxDuration) || 240, 30),
          config.music.engines[musicEngine]?.maxDuration || 300),
        // Both map to real model parameters. No cosmetic dials — the
        // ComfyUI-literate half of the audience will check.
        steps: aceJob ? aceJob.aceSteps : body.steps ? Math.min(Math.max(Number(body.steps), 6), 40) : undefined,
        cfg: aceJob ? aceJob.aceCfg : body.cfg ? Math.min(Math.max(Number(body.cfg), 1), 5) : undefined,
        // Separated so the two guidance scales can be swept independently; the
        // UI still sends one `cfg` and both follow it.
        arCfg: body.arCfg ? Math.min(Math.max(Number(body.arCfg), 0), 5) : undefined,
        flowCfg: body.flowCfg ? Math.min(Math.max(Number(body.flowCfg), 0), 5) : undefined,
        model: aceJob ? aceJob.acePrecision : ["int8", "fp16", "fp32"].includes(body.model) ? body.model : config.music.precision,
        instrumental: !!body.instrumental,
        preview: !!body.preview,
        reusesConditioning: !!body.reusesConditioning,
        /* Audio reference. A .latent basename produced by /api/audioref, and how
         * much of the schedule still runs — LOW keeps more of the reference.
         * Validated here rather than trusted: the name goes into a ComfyUI graph
         * and must not be able to point outside the input directory. */
        audioRef: typeof body.audioRef === "string"
          && /^[\w.-]+\.latent$/.test(body.audioRef) ? body.audioRef : undefined,
        audioRefDenoise: Number.isFinite(body.audioRefDenoise)
          ? Math.min(Math.max(Number(body.audioRefDenoise), 0.05), 1)
          : config.audioRef.denoise,
      });
      batchMusicBridge.record(req,job);
      return json(res, 200, { job: jobReceipt(job), engine: musicEngine });
    }

    /**
     * Extend an existing take.
     *
     * No audio is read. The AR stage replays the saved token trajectory to
     * rebuild its state, then keeps sampling — so this works on tracks WE
     * generated and needs none of the blocked audio-encoder machinery.
     *
     * Only the new section is rendered. The original file is never touched, so
     * a bad extension costs nothing.
     */
    /* A hummed melody → the two-voice score YuE2 takes verbatim. CPU only:
     * ffmpeg converts the recording, the engine's python runs a pitch tracker
     * (server/music/hum.js). The answer is ABC for Melody & score or for
     * make_song's `abc`, plus what was heard. */
    /* A finished song → the two-voice score YuE2 sings from: SheetSage2 as
     * ComfyUI's own audio-encoder node (server/music/cover.js). Holds the card
     * for the transcription. The answer is ABC for Melody & score or for
     * make_song's `abc`; the cover itself is then an ordinary render under a
     * new style line. */
    if (p === "/api/song_to_score" && req.method === "POST") {
      /* It runs the transcriber on a path the body names and can start a
       * separation: only Studio's own page or a local client may ask. */
      if (!sameOriginLocalJson(req)) return json(res, 403, { error: "Song to score is only accepted from Studio's own page or a local client." });
      let b;
      try { b = await readBody(req, 72 * 1024 * 1024); } catch (err) {
        if (err.tooBig) return json(res, 413, { error: `That song is too large to send (${err.message}). Send a library song by name (source.library_file) or a path on this PC instead.` });
        return json(res, 400, { error: "could not read that body as JSON" });
      }
      try {
        let source = b.source;
        let stemUsed = null;
        /* THE VOCAL STEM FIRST. On a mix the transcriber can file the tune
         * under the accompaniment; the separated voice gives it the melody
         * that was sung. The separation is the Studio's own (art queue,
         * demucs) and is made here when it is not on disk yet — a minute or
         * so — and the transcription then reads the stem. Library files only:
         * a stem is filed under the library name. */
        if (b.stem === "vocals") {
          const lib = source && typeof source === "object" ? source.library_file : null;
          if (!lib) return json(res, 400, { error: "a vocal stem needs a library file — pass source.library_file (list_songs), not a path or a data URL.", reason: "stem-source" });
          const got = await ensureVocalStem(path.basename(String(lib)), {
            art, outputDir: config.outputDir, model: config.stems.model, actor: prov.actorFrom(req),
          });
          source = { path: got.path };
          stemUsed = { file: path.basename(String(lib)), stem: "vocals", path: got.path, made: got.made };
        }
        const r = await songToScore({ source, mode: b.mode || "melody", engine: engineDoor, actor: prov.actorFrom(req) });
        return json(res, 200, { ok: true, ...r, ...(stemUsed ? { stem: stemUsed } : {}) });
      } catch (e) {
        return json(res, e?.status || 400, { error: e?.message || String(e), ...(e?.needsModel ? { needsModel: e.needsModel } : {}), ...refusalFields(e) });
      }
    }

    /* THE TOKENIZER ON ITS OWN: read a library track into YuE2's codes and
     * say how it went, without continuing anything — an agent pre-reading a
     * set of recordings, or a person checking a track before an Extend. The
     * codes land where /api/extend looks, so the Extend that follows is
     * instant. `device` "cpu" forces the CPU; left out, the CPU is used only
     * while the card has a render in flight. `force` reads it again. */
    /* ── TRAIN A LoRA ON A SONG YOU OWN ───────────────────────────────────
     *
     * See server/music/train.js for why this could not exist a week ago: the
     * conditioning had no encoder and the rotary kernels had no derivative.
     * Both are fixed, and this is the door that lets a person use it.
     *
     * ⚠ THIS TAKES THE CARD FOR AN HOUR OR MORE. Every refusal below happens
     * BEFORE any of that is spent, and each one names a single fixable thing.
     */
    if (p === "/api/train" && req.method === "POST") {
      const b = await readBody(req);
      const action = String(b.action || "status");

      /* Listening review is read-only and must work while another render owns
       * the card. Resolve both names against the current library, so a stale
       * sidecar cannot masquerade as a playable comparison take. */
      if (action === "compare") {
        const before = String(b.before || ""), after = String(b.after || "");
        if (!before || !after || [before, after].some((file) => file.includes("..") || /[/\\]/.test(file))) {
          return json(res, 400, { error: "Choose two library takes to compare.", reason: "file" });
        }
        const rows = await library.list();
        if (!rows.some((row) => row.file === before) || !rows.some((row) => row.file === after)) {
          return json(res, 404, { error: "One of those takes is no longer in the library.", reason: "file" });
        }
        const baseline = { file: before, ...(library.meta.get(before) || {}) };
        const adapterTake = { file: after, ...(library.meta.get(after) || {}) };
        const recorded = train.compareTrainingTakes(baseline, adapterTake);
        /* Old library rows have no complete sampler receipt. A saved lab may
         * still have the exact finished run graphs and final audio hashes.
         * Fail closed to the older "unverified" result if any link is absent. */
        const archived = recorded.status === "unverified"
          ? await compareArchivedTrainingPair({ appData: config.paths.appData, outputDir: config.outputDir,
            before, after, baseline, adapterTake, prior: recorded,
            runRecord: (runId, options) => engineDoor.runRecord(runId, options),
            readProvenance: () => prov.read("library"), verifyProvenance: () => prov.verify("library") }).catch(() => null)
          : null;
        return json(res, 200, { ok: true, before, after, ...(archived || recorded) });
      }

      /* Free VRAM, and an honest null where it cannot be read. `usedMb` comes
       * from nvidia-smi, which does not exist on an AMD machine — and refusing
       * to train on a card we simply cannot measure would be the wrong answer
       * for exactly the friend this feature is meant to reach. */
      const g = gpuStatus();
      const freeVramMb = g && Number.isFinite(Number(g.usedMb)) && Number(g.totalMb) > 0
        ? Math.max(0, Math.round(Number(g.totalMb) - Number(g.usedMb)))
        : null;
      const busy = await engineDoor.status()
        .then((st) => (st.running || []).length > 0 || Number(st.queue?.running || 0) > 0)
        .catch(() => false);
      const ckpts = await findYue2Checkpoints();

      if (action === "status") {
        const st = await train.trainStatus({
          tokenizer: await tokenizerStatus(), checkpoints: ckpts, freeVramMb, busy,
        });
        return json(res, 200, { ok: true, ...st, trained: await train.listTrained() });
      }

      if (action === "list") {
        return json(res, 200, { ok: true, trained: await train.listTrained() });
      }

      if (action === "start") {
        const st = await train.trainStatus({
          tokenizer: await tokenizerStatus(), checkpoints: ckpts, freeVramMb, busy,
        });
        if (!st.ready) return json(res, 400, { error: st.why, reason: st.reason, missing: st.missing });

        const file = String(b.file || "");
        if (!file || file.includes("..") || file.includes("/") || file.includes("\\")) {
          return json(res, 400, { error: "Pick a song from this machine's library.", reason: "file" });
        }
        if (!library.meta.get(file)) return json(res, 404, { error: `${file} is not in the library.`, reason: "file" });

        let name;
        try { name = train.trainName(b.name); }
        catch (e) { return json(res, e.status || 400, { error: e.message, reason: e.reason }); }

        let set;
        try {
          set = train.trainSettings(b);
          set = train.trainRegion(set, await train.probeTrainAudio(path.join(config.outputDir, file)));
        } catch (e) { return json(res, e.status || 400, { error: e.message, reason: e.reason || "region" }); }

        /* A slice, into the engine's own input folder so LoadAudio can name it.
         * Training on three minutes when twenty seconds carries the character
         * costs an hour for nothing, so the length is a control and not a
         * constant. */
        const trainingSource = await listeningRuntime.inspectSource(file);
        const outputPrefix = `${name}_${randomUUID().slice(0, 8)}`;
        const sliceName = `train_${outputPrefix}_at${set.startSeconds}s_${set.seconds}s.wav`;
        const inputDir = config.inputDir;
        await mkdir(inputDir, { recursive: true });
        const slice = path.join(inputDir, sliceName);
        try {
          await new Promise((resolve, reject) => {
            const proc = spawn(train.trainFfmpeg(), train.trainSliceArgs(path.join(config.outputDir, file), slice, set), { windowsHide: true });
            let err = "";
            proc.stderr.on("data", (d) => (err += d));
            proc.on("error", (e) => reject(new Error(e.message)));
            proc.on("close", (c) => (c === 0 ? resolve() : reject(new Error(err.trim().split("\n").pop() || `ffmpeg exit ${c}`))));
          });
        } catch (e) {
          return json(res, 500, { error: `That song could not be cut: ${e.message}`, reason: "slice" });
        }

        if ((await listeningRuntime.inspectSource(file)).sha256 !== trainingSource.sha256) {
          return json(res, 409, { error: "The training recording changed while extracting its region. No training was started." });
        }

        try { await train.verifyTrainSliceAudio(slice, set); }
        catch (e) { return json(res, e.status || 422, { error: e.message, reason: e.reason || "slice-duration" }); }

        /* Reading the audio into codes is itself a minute or two of work, and it
         * is CACHED by the decoded bytes — so re-training the same song with
         * different settings does not pay for it twice. */
        let tok;
        try { tok = await tokenizeTrack({ source: slice }); }
        catch (e) { return json(res, e.status || 500, { error: `That song could not be read into codes: ${e.message}`, reason: e.reason || "tokenize" }); }

        const graph = train.trainGraph({
          ckpt: st.checkpoint, sliceName, codesDir: tok.dir,
          seconds: set.seconds, steps: set.steps, rank: set.rank,
          learningRate: set.learningRate, name: outputPrefix, seed: Number(b.seed) || 0,
        });

        const who = prov.actorFrom(req);
        /* dispatch, not a fetch back into our own door: the ledger entry, the
         * stored graph and the actor are all client.js's job, and going through
         * HTTP here would only add a second place that can disagree about who
         * asked. `wait: false` because training outlives any held request —
         * scripts/yue2_train_probe2.mjs learned that at 306 seconds. */
        const started = await engineDoor.dispatch({
          graph, actor: who, via: "api", wait: false, adopt: false,
          label: `train ${name}`,
        }).catch((e) => ({ error: e?.message || String(e) }));
        if (started?.error) return json(res, 500, { error: started.error, reason: "engine" });

        let receiptWarning = null;
        try {
          await saveTrainingReceipt(config.paths.appData, { runId: started.runId, name, outputPrefix,
            conditioning: "source-audio-encode-only", checkpoint: st.checkpoint,
            source: { file, sha256: trainingSource.sha256, startSeconds: set.startSeconds, seconds: set.seconds },
            settings: { ...set, seed: Number(b.seed) || 0 },
            ...(started.record?.graphHash ? { graphHash: `sha256:${started.record.graphHash.replace(/^sha256:/, "")}` } : {}) });
        } catch (error) { receiptWarning = `Training started, but its source receipt could not be saved: ${error.message}`; }
        return json(res, 200, {
          ok: true, runId: started.runId || null, name, outputPrefix, receiptWarning, settings: set,
          note: `Training "${name}" on ${set.seconds}s of ${file}, starting at ${set.startSeconds}s: ${set.steps} steps at rank ${set.rank}. `
            + `This has the graphics card until it finishes. Come back to this screen and press Check.`,
          licence: st.licence,
        });
      }

      /* ⚠ THE ADAPTER IS NOT USABLE WHERE THE TRAINER LEAVES IT. SaveLoRA writes
       * to the output folder and every LoRA picker reads models/loras, so this
       * is the step that turns an hour of somebody's electricity into a thing
       * they can select on the Music screen. Done on a CHECK rather than by a
       * watcher, so a restart mid-training does not lose the adapter. */
      if (action === "check") {
        const runId = String(b.runId || "").trim();
        const name = String(b.name || "");
        if (!runId || !name) return json(res, 400, { error: "Pass the runId and the name that start gave you.", reason: "bad-arguments" });
        const rec = await engineDoor.runRecord(runId, { graph: true }).catch(() => null);
        if (!rec) return json(res, 404, { error: `No run "${runId}" in this ledger.`, reason: "no-run" });
        /* ⚠ A NULL `result` MEANS STILL RUNNING, AND MUST NEVER READ AS DONE.
         * The record is `{runId, request, result, graph}` — there is no `state`
         * and no `status` on it while the work is in flight. An earlier version
         * looked for those, got an empty string, decided the training had
         * finished four seconds after it began, and told the person their run
         * "wrote no adapter". Absence of a verdict is not a verdict. */
        const done = rec.result || null;
        if (!done) {
          const live = await engineDoor.activity({ limit: 20 })
            .then((a) => (a.runs || []).find((x) => x.runId === runId) || null)
            .catch(() => null);
          return json(res, 200, {
            ok: true, done: false,
            state: live?.status || "running",
            runningSec: live?.runningSec ?? live?.elapsedSec ?? null,
          });
        }
        if (done.status !== "completed") {
          return json(res, 200, {
            ok: true, done: true, failed: true, state: "error",
            error: done.error || `the engine reported ${done.status || "an incomplete result"}`,
          });
        }
        try {
          const receipt = await readTrainingReceipt(config.paths.appData, runId).catch(error => { if (error.code === "ENOENT") return null; throw error; });
          const adoption = train.verifyTrainAdoption({ runId, name, receipt, record: rec });
          const kept = await train.adoptLora(name, adoption);
          let trainingReceipt = null, receiptWarning = null;
          try { trainingReceipt = await completeTrainingReceipt(config.paths.appData, { runId, adapterFullPath: kept.file, name: kept.name }); }
          catch (error) { receiptWarning = `Adapter copied, but its training receipt could not be completed: ${error.message}`; }
          return json(res, 200, {
            ok: true, done: true, kept, trainingReceipt, receiptWarning,
            note: `"${kept.name}" is in your LoRA folder now — pick it on the Music screen under the YuE2 engine.`,
          });
        } catch (e) {
          return json(res, e.status || 500, { error: e.message, reason: e.reason || "adopt" });
        }
      }

      return json(res, 400, { error: `Unknown action "${action}". Try status, start, check, list, compare.`, reason: "action" });
    }

    if (p === "/api/tokenize" && req.method === "POST") {
      const b = await readBody(req);
      const file = String(b.file || "");
      if (!file || file.includes("..") || file.includes("/") || file.includes("\\")) {
        return json(res, 400, { error: "bad file" });
      }
      if (!library.meta.get(file)) return json(res, 404, { error: `${file} is not in the library.` });
      const tok = await tokenizerStatus();
      if (!tok.ready) {
        return json(res, 400, { error: "The YuE2 real-audio tokenizer is not on this machine: download it from the Models screen.", reason: "tokenizer-missing", missing: tok.missing });
      }
      const busy = await engineDoor.status().then((s) => (s.running || []).length > 0).catch(() => true);
      const device = b.device === "cpu" ? "cpu" : (busy ? "cpu" : null);
      /* ONE STEM RATHER THAN THE MIX. The Studio already separates a track into
       * vocals, drums, bass and other; reading only one of them gives codes
       * that carry that layer alone — a groove to build on, or a voice to
       * arrange under. Demucs writes all four at once, so asking for the drums
       * after the vocals costs nothing. */
      let source = path.join(config.outputDir, file), stem = null;
      if (b.stem) {
        if (!STEMS.includes(String(b.stem))) {
          return json(res, 400, { error: `No stem called "${b.stem}". Demucs writes: ${STEMS.join(", ")}.`, reason: "stem" });
        }
        stem = String(b.stem);
        try {
          const got = await ensureStem(file, stem, { art, outputDir: config.outputDir, actor: prov.actorFrom(req) });
          source = got.path;
        } catch (e) {
          const fail = stemFailure(e, stem);
          return json(res, fail.status, fail.body);
        }
      }
      try {
        const r = await tokenizeTrack({ source, device, force: b.force === true });
        return json(res, 200, {
          ok: true, file, stem, dir: r.dir, frames: r.frames, seconds: r.seconds, framesPerSecond: 25,
          device: r.device, cached: !!r.cached, timing: r.timing ?? null, distinctCodes: r.distinctCodes ?? null,
        });
      } catch (e) {
        return json(res, e?.status || 500, { error: e?.message || String(e), reason: e?.reason || "tokenizer-failed", ...refusalFields(e) });
      }
    }

    /* WHICH OF MY SONGS SOUND LIKE THIS ONE. Over the codes every take and
     * every read recording already carries — no card, no tagging, no second
     * model. It answers "the same kind of sound", not "the same tune": the
     * signature is how often each of YuE2's 32,768 codes is used, with the
     * order thrown away. A recording that has never been read is read first
     * unless `tokenize` is false, in which case it is refused by name. */
    if (p === "/api/sounds_like" && req.method === "POST") {
      const b = await readBody(req);
      const file = String(b.file || "");
      if (!file || file.includes("..") || file.includes("/") || file.includes("\\")) {
        return json(res, 400, { error: "bad file" });
      }
      if (!library.meta.get(file)) return json(res, 404, { error: `${file} is not in the library.` });
      let found = await codesDirFor(file);
      if (!found) {
        if (b.tokenize === false) {
          return json(res, 400, { error: `${file} has not been read into YuE2's tokens yet, and tokenize was false.`, reason: "not-read" });
        }
        const tok = await tokenizerStatus();
        if (!tok.ready) {
          return json(res, 400, { error: "Reading a recording needs the YuE2 real-audio tokenizer: download it from the Models screen.", reason: "tokenizer-missing", missing: tok.missing });
        }
        const busy = await engineDoor.status().then((s) => (s.running || []).length > 0).catch(() => true);
        try {
          const r = await tokenizeTrack({ source: path.join(config.outputDir, file), device: busy ? "cpu" : null });
          found = { dir: r.dir, kind: "recording" };
        } catch (e) {
          return json(res, e?.status || 500, { error: e?.message || String(e), reason: e?.reason || "tokenizer-failed" });
        }
      }
      try {
        const r = await soundsLike(found.dir, { limit: Number(b.limit) || 10 });
        return json(res, 200, { ok: true, file, kind: found.kind, ...r });
      } catch (e) {
        return json(res, 500, { error: e?.message || String(e), reason: "compare-failed" });
      }
    }

    /* ── COLLAB ─────────────────────────────────────────────────────────
     *
     * Sharing a project, and lending a card, between people who have read
     * twelve words aloud to each other. Phase one is a FILE: this door writes
     * one sealed to a friend and reads one a friend sent, and opens no socket
     * at all — the network is whichever one you already use to send them
     * things, which is also the one you already trust.
     *
     * ⚠ THREE THINGS THIS DOOR WILL NOT DO, and each absence is the feature.
     * It will not verify a friend: that is a person hearing twelve words and
     * saying they match, and a route that flips the flag grants trust nobody
     * gave. It will not render what arrives: a bundle is a stranger's sentence
     * until somebody reads it, so `open` describes and stops. And it will not
     * give a role to a peer whose words were never read — the roster refuses
     * that, underneath this door rather than in it, so no second caller can
     * route around the rule.
     */
    /* ── A FILE A FRIEND SENT, FROM WHEREVER IT LANDED ────────────────────
     *
     * ⚠ A BROWSER NEVER HANDS OVER A PATH, which is why the three typed boxes
     * on the old Collab screen could not be used by the person they were for.
     * Their friend's bundle is in Downloads; the inbox is a folder six levels
     * deep under the output directory; and Explorer's "Copy as path" yields a
     * QUOTED string, so `path.isAbsolute` is false for it and the door answered
     * by telling them to drop the file where they had just tried to. This takes
     * the bytes instead and puts them where `scanInbox` will find them.
     *
     * The name is rebuilt from scratch rather than trusted: basename only, then
     * a character filter, then a forced extension. A sender chooses that string
     * and it is about to become a filename on somebody else's disk.
     */
    if (p === "/api/collab-drop" && req.method === "POST") {
      const origin = String(req.headers.origin || "");
      const sameOrigin = origin
        ? (origin === `http://127.0.0.1:${config.uiPort}` || origin === `http://localhost:${config.uiPort}`)
        : String(req.headers["sec-fetch-site"] || "") === "same-origin";
      if (!req.headers["x-aiplay-actor"] && !sameOrigin) {
        return json(res, 403, { error: "This door is only open to the Collab screen on this machine.", reason: "not-same-origin" });
      }
      const dir = path.join(config.outputDir, "collab", "in");
      const chunks = [];
      let n = 0;
      for await (const c of req) {
        n += c.length;
        /* The same ceiling seal.js reads to: a bundle larger than this cannot
         * be opened anyway, so accepting it would only fill the disk. */
        if (n > 96 * 1024 * 1024) return json(res, 413, { error: "A sealed bundle is at most 96 MB. Nothing was written." });
        chunks.push(c);
      }
      if (!n) return json(res, 400, { error: "No file received." });
      const asked = path.basename(String(url.searchParams.get("name") || "bundle"));
      const stem = (asked.replace(/\.[^.]*$/, "").replace(/[^A-Za-z0-9._-]/g, "_") || "bundle").slice(0, 60);
      await mkdir(dir, { recursive: true });
      /* Preserve every received copy. Reusing the sender's basename could
       * replace a bundle between the review and consent presses. */
      const name = `${stem}-${randomUUID().replaceAll("-", "")}.aiplay`;
      const file = path.join(dir, name);
      await writeFile(file, Buffer.concat(chunks), { flag: "wx" });
      return json(res, 200, { ok: true, file, name, bytes: n });
    }

    /* WATCH A RETURNED TAKE BEFORE KEEPING IT. A take that failed its checks
     * may still be the one somebody wants — "Keep anyway" exists for that — and
     * nobody should keep a friend's render unseen. Read-only; the name is
     * checked against the one shape quarantine.js writes. A page on another
     * site could otherwise embed a friend's unreleased take, so a request that
     * says it came from elsewhere is refused. */
    if (p.startsWith("/api/collab-take/") && req.method === "GET") {
      const site = String(req.headers["sec-fetch-site"] || "");
      if (site && site !== "same-origin" && site !== "none") {
        return json(res, 403, { error: "Returned takes play only on the Collab screen of this machine.", reason: "not-same-origin" });
      }
      const [fromFp = "", name = ""] = p.slice("/api/collab-take/".length).split("/").map((s) => { try { return decodeURIComponent(s); } catch { return ""; } });
      let take;
      try { take = await quarantineTake({ outDir: path.join(config.outputDir, "collab"), fromFp, file: name }); }
      catch (e) { return json(res, e.status || 400, { error: e.message, reason: e.reason }); }
      const base = { "Content-Type": take.type, "Accept-Ranges": "bytes", "X-Content-Type-Options": "nosniff", "Cache-Control": "no-store" };
      const range = byteRange(req.headers.range, take.size);
      if (range?.unsatisfiable) { res.writeHead(416, { ...base, "Content-Range": `bytes */${take.size}` }); return res.end(); }
      if (range) {
        const { start, end } = range;
        res.writeHead(206, { ...base, "Content-Range": `bytes ${start}-${end}/${take.size}`, "Content-Length": end - start + 1 });
        return createReadStream(take.file, { start, end }).pipe(res);
      }
      res.writeHead(200, { ...base, "Content-Length": take.size });
      return createReadStream(take.file).pipe(res);
    }

    if (p.startsWith("/api/collab-image/") && req.method === "GET") {
      const site = String(req.headers["sec-fetch-site"] || "");
      if (site !== "same-origin") return json(res, 403, { error: "Returned images are shown only on this Studio's Collab screen.", reason: "not-same-origin" });
      const parts = p.slice("/api/collab-image/".length).split("/");
      if (parts.length !== 2) return json(res, 400, { error: "Choose one returned image.", reason: "file" });
      let fromFp, name;
      try { [fromFp, name] = parts.map(decodeURIComponent); }
      catch { return json(res, 400, { error: "The image address is invalid.", reason: "file" }); }
      let picture;
      try { picture = await imageQuarantinePicture({ outDir: path.join(config.outputDir, "collab"), fromFp, file: name }); }
      catch (error) { return json(res, error.status || 400, { error: error.message, reason: error.reason }); }
      res.writeHead(200, { "Content-Type": "image/png", "Content-Length": picture.size,
        "X-Content-Type-Options": "nosniff", "Cache-Control": "no-store" });
      return res.end(picture.bytes);
    }

    if (p.startsWith("/api/collab-video/") && req.method === "GET") {
      if (String(req.headers["sec-fetch-site"] || "") !== "same-origin") return json(res, 403, { error: "Returned videos play only on this Studio's Collab screen.", reason: "not-same-origin" });
      const parts = p.slice("/api/collab-video/".length).split("/");
      if (parts.length !== 2) return json(res, 400, { error: "Choose one returned video.", reason: "file" });
      let fromFp, name;
      try { [fromFp, name] = parts.map(decodeURIComponent); }
      catch { return json(res, 400, { error: "The video address is invalid.", reason: "file" }); }
      let clip;
      try { clip = await videoQuarantineClip({ outDir: path.join(config.outputDir, "collab"), fromFp, file: name }); }
      catch (e) { return json(res, e.status || 400, { error: e.message, reason: e.reason }); }
      const size = clip.bytes.length;
      const base = { "Content-Type": "video/mp4", "Accept-Ranges": "bytes", "X-Content-Type-Options": "nosniff", "Cache-Control": "no-store" };
      const range = byteRange(req.headers.range, size);
      if (range?.unsatisfiable) { res.writeHead(416, { ...base, "Content-Range": `bytes */${size}` }); return res.end(); }
      if (range) {
        const { start, end } = range;
        res.writeHead(206, { ...base, "Content-Range": `bytes ${start}-${end}/${size}`, "Content-Length": end - start + 1 });
        return res.end(clip.bytes.subarray(start, end + 1));
      }
      res.writeHead(200, { ...base, "Content-Length": size });
      return res.end(clip.bytes);
    }

    if (p === "/api/collab" && req.method === "POST") {
      /* ⚠ THE ONE DOOR IN THIS FILE THAT IS GATED, AND WHY IT HAD TO BE. There
       * are more than fifty `readBody(req)` sites here and almost none of them
       * check who is knocking, which is survivable for doors that only make
       * pictures. This one is different: it writes the roster, records that a
       * human verified a stranger, hands out a role and then seals a whole
       * project to whoever holds it. A page the user merely VISITS can POST
       * here — it cannot READ the answer, the browser's own rules see to that,
       * but not one of those four steps needs an answer to be useful. Add a key
       * card, mark it verified, make it a collaborator, pack the project: four
       * posts, no reply required, and the work of the last year is sealed to
       * somebody else on this machine's own disk.
       *
       * The test is the strongest one in this repo (server/chat/routes.js:128)
       * rather than the Origin-only one next door, because a browser OMITS
       * `Origin` on a same-origin GET while `Sec-Fetch-Site` is a forbidden
       * header name no page script can forge. Everything that is not a browser
       * — curl, node, our own MCP tools — says who it is in `x-aiplay-actor`,
       * which is exactly what the tools already send. */
      const origin = String(req.headers.origin || "");
      const sameOrigin = origin
        ? (origin === `http://127.0.0.1:${config.uiPort}` || origin === `http://localhost:${config.uiPort}`)
        : String(req.headers["sec-fetch-site"] || "") === "same-origin";
      if (!req.headers["x-aiplay-actor"] && !sameOrigin) {
        return json(res, 403, {
          error: "This door is only open to the Collab screen on this machine, or to a caller that names itself in the x-aiplay-actor header. It was refused because it looks like a request from another page. Nothing was read and nothing was written.",
          reason: "not-same-origin",
        });
      }
      let b;
      try { b = await readBody(req, MAX_BUNDLE_BYTES); }
      catch (err) { return json(res, err.tooBig ? 413 : 400, { error: err.tooBig ? "That Collab request is too large." : "Could not read that Collab request as JSON.", reason: err.tooBig ? "too-big" : "bad-json" }); }
      const appData = config.paths.appData;
      const outDir = path.join(config.outputDir, "collab");
      /* ⚠ ONE READER FOR EVERY SEALED FILE, AND IT REFUSES BY SIZE BEFORE IT
       * READS. `readFile` on a path somebody handed you materialises the whole
       * thing; the three collab actions that open a bundle each did their own, and
       * none of them looked at how big it was. A `stat` first costs nothing and is
       * the only check that happens before the bytes are in memory. */
      const readSealed = async (file) => {
        const info = await stat(file).catch(() => null);
        if (!info || !info.isFile()) return { error: `${file} is not there.`, reason: "no-such-file", status: 404 };
        if (info.size > MAX_BUNDLE_BYTES) {
          return {
            error: `That file is ${Math.round(info.size / 1048576)} MB and this Studio opens at most ${Math.round(MAX_BUNDLE_BYTES / 1048576)} MB. Nothing was read. A file far over the limit is not a large project.`,
            reason: "too-big", status: 413,
          };
        }
        const blob = await readFile(file).catch(() => null);
        return blob ? { blob } : { error: `${file} could not be read.`, reason: "no-such-file", status: 404 };
      };

      const action = String(b.action || "");
      try {
        if (action === "me") {
          const me = await collabIdentity({ appData });
          return json(res, 200, {
            ok: true, ...me,
            words: collabWords(me.fp),
            card: keyCard({ ...me, nickname: String(b.nickname || "").slice(0, 40) }),
          });
        }
        if (action === "resources") {
          /* ⚠ THE REDACTION IS IN resources.js AND NOT HERE. This route hands
           * that module three objects and gets a card back; it does not get to
           * add a field, because a field added at a door is a field nobody
           * reviewed against the list of what must never leave. */
          const rows = await models.status().catch(() => []);
          /* See the note in the pack branch: the first read after a restart is
           * null on a machine with a perfectly good card. */
          let gpuNow = gpuStatus();
          if (!gpuNow) { await new Promise((r) => setTimeout(r, 1500)); gpuNow = gpuStatus(); }
          const mine = resourceCard({ rows, gpu: gpuNow, ram: ramStatus(), note: String(b.note || ""), at: Date.now() });
          return json(res, 200, { ok: true, resources: mine, describes: describeResources(mine, Date.now()) });
        }
        if (action === "set_resources") {
          /* Filed by a PERSON pressing a button after reading what arrived —
           * `open` describes and changes nothing, and that stays true.
           *
           * ⚠ READ THROUGH THE MODULE, NEVER STORED AS SENT. Every field in a
           * card was chosen by somebody else's machine: a 5 000-character note
           * and a `gpu.name` full of linefeeds made a 5 314-character sentence
           * on this screen, a 50 kB object with a file path in it went straight
           * into peers.json, and a `gpu.name` that was a NUMBER threw out of the
           * page's own formatter and stopped the friend list painting. */
          const card = readResourceCard(b.resources);
          if (!card) {
            return json(res, 400, { error: "That is not a resource card this Studio can read. A friend's Studio makes one on its own Collab screen; if theirs is newer than yours, ask them which version it sealed.", reason: "bad-resources" });
          }
          const peer = await collabRoster.setResources({ appData, fp: String(b.fp || ""), resources: card });
          return json(res, 200, { ok: true, peer });
        }
        /* ── IS THIS MACHINE FREE ────────────────────────────────────────
         * Asked before accepting a friend's order, and by the friend's screen
         * before they bother sending one. The reading lives in free.js because
         * the obvious expression is wrong twice over — see its header, which
         * carries both measurements. */
        if (action === "free") {
          const readings = await readWorkload({
            artStatus: async () => art.status(),
            jobsStatus: async () => ({ current: jobs.current ?? null, queue: jobs.queue ?? [] }),
            anyRunning: async () => plansRunningNow(),
            engineStatus: async () => engineDoor.status(),
          });
          return json(res, 200, { ok: true, ...machineBusy(readings) });
        }

        /* ── WHAT I SENT, WHAT LANDED HERE, WHAT IS WAITING ──────────────── */
        if (action === "orders") {
          const side = b.side === "in" ? "in" : "out";
          const orders = await book.listOrders({ outDir, side });
          return json(res, 200, { ok: true, side, orders: orders.map((row) => row.imageJob?.job?.references
            ? { ...row, imageJob: { ...row.imageJob, job: { ...row.imageJob.job,
              references: row.imageJob.job.references.map(({ b64, ...reference }) => reference),
            } } }
            : row) });
        }
        if (action === "inbox") {
          return json(res, 200, { ok: true, ...(await scanInbox({ outDir })) });
        }
        if (action === "quarantine") {
          return json(res, 200, { ok: true, takes: await listQuarantine({ outDir }), images: await listImageQuarantine({ outDir }), videos: await listVideoQuarantine({ outDir }) });
        }

        /* Standalone Video gets a real signed render order. Accepting merely
         * records consent; only video_render may spend the receiver's GPU. */
        if (action === "video_accept") {
          const asked = String(b.file || "");
          if (!asked) return json(res, 400, { error: "Choose the signed video job first.", reason: "file" });
          const file = path.isAbsolute(asked) ? asked : path.join(outDir, "in", path.basename(asked));
          const read = await readSealed(file);
          if (read.error) return json(res, read.status, { error: read.error, reason: read.reason });
          const reviewDigest = createHash("sha256").update(read.blob).digest("hex");
          if (b.seen === true && b.expectedDigest !== reviewDigest) return json(res, 409, { error: "The signed file changed after review. Open it again before accepting.", reason: "review-changed" });
          const me = await collabIdentity({ appData });
          const { sealPrivate } = await collabPrivateKeys({ appData });
          const { peers } = await collabRoster.roster({ appData });
          let sender = null;
          const opened = openSealed({ blob: read.blob, me: me.fp, sealPrivate,
            senderSignPublicB64: (envelope) => {
              sender = peers.find((peer) => peer.fp === envelope.from) || null;
              if (!sender) { const e = new Error("The video job signer is not on your roster."); e.reason = "unknown-sender"; throw e; }
              return sender.sign;
            } });
          if (!sender.verified || !["lender", "collaborator"].includes(sender.role)) return json(res, 403, { error: "Verify the sender and give them a render role first.", reason: "role" });
          let packet;
          try { packet = JSON.parse(opened.payload.toString("utf8")); }
          catch { return json(res, 400, { error: "The video job is not readable JSON.", reason: "bad-packet" }); }
          const order = readVideoJob(packet, { now: Date.now(), myFp: me.fp });
          if (order.returnTo.fp !== sender.fp) return json(res, 400, { error: "The return address differs from the signer.", reason: "return-address" });
          const model = (await models.status()).find((item) => item.id === MODEL_TO_CAPABILITY.h3);
          const readiness = videoReadyFresh("h3");
          const reviewMinutes = b.seen !== true ? await collabLending.budgetCheckVideoJob({ peer: sender, orderDoc: order,
            rows: await book.listOrders({ outDir, side: "in" }), readProject: readMvProject, now: Date.now() }) : null;
          if (b.seen !== true) return json(res, 409, { error: "Review the complete job and this machine's H3 readiness, then accept explicitly. Accepting does not render.", reason: "not-seen",
            from: { fp: sender.fp, nickname: sender.nickname }, videoJob: order, reviewDigest,
            describes: describeVideoJob(order), readiness, outputRights: model?.outputRights ?? null,
            minutes: reviewMinutes.why, overBudget: reviewMinutes.over,
            readinessNote: "Model and engine readiness are checked again when Render is pressed; accepting only reserves this friend's daily allowance." });
          if (await book.findOrder({ outDir, id: order.id, side: "in" })) return json(res, 409, {
            error: `Video job ${order.id} was already accepted on this machine. It cannot reserve or render twice.`, reason: "already-landed" });
          const readings = await readWorkload({
            artStatus: async () => art.status(),
            jobsStatus: async () => ({ current: jobs.current ?? null, queue: jobs.queue ?? [] }),
            anyRunning: async () => plansRunningNow(),
            engineStatus: async () => engineDoor.status(),
          });
          const busy = machineBusy(readings);
          /* A signed job may be accepted before its model/engine is installed;
           * that is consent, not a promise of GPU availability. Every unreadable
           * LOCAL queue and a paused queue still block acceptance. Render makes
           * the full engine/readiness check when it can actually spend GPU time. */
          if (busy.busy && ["art-paused", "workload-unreachable"].includes(busy.reason)) return json(res, 409, {
            error: busy.why, reason: busy.reason, busy: true, overridable: false });
          const busyOverride = busy.busy && busy.reason !== "engine-unreachable" ? { reason: busy.reason, why: busy.why } : null;
          /* Price and land within one orderbook writer turn. Two concurrent
           * accepts must see each other's reservations before either can spend
           * the same remaining daily minutes. */
          const landed = await book.landOrderRowChecked({ outDir, row: { id: order.id, at: order.at, expires: order.expires,
            from: { fp: sender.fp, nickname: sender.nickname, role: sender.role }, jobType: "video",
            videoJob: compactVideoJob(order), returnTo: order.returnTo, reviewDigest,
            state: "landed", consentAt: Date.now(), landedAt: Date.now() },
          check: async (rows) => {
            const minutes = await collabLending.budgetCheckVideoJob({ peer: sender, orderDoc: order,
              rows, readProject: readMvProject, now: Date.now() });
            const overrides = [...(busyOverride ? [busyOverride] : []), ...(minutes.over ? [{ reason: minutes.reason, why: minutes.why }] : [])];
            if (overrides.length && b.anyway !== true) return { refusal: {
              error: `${overrides.map((item) => item.why).join(" ")} Review these checks and explicitly choose Accept anyway to reserve this job.`,
              reason: overrides[0].reason, busy: !!busyOverride, overridable: true, overrides,
            } };
            return { minutes, patch: { renderEstimatedMinutes: minutes.thisOne } };
          } });
          if (landed.decision.refusal) return json(res, 409, landed.decision.refusal);
          return json(res, 200, { ok: true, order: order.id, state: landed.row.state,
            note: `Accepted locally; about ${landed.decision.minutes.thisOne ?? "unknown"} min reserved. Model and engine readiness are checked at Render. No video has been queued.` });
        }

        if (action === "video_render") {
          const id = String(b.id || "");
          const row = await book.findOrder({ outDir, id, side: "in" });
          if (!row || row.jobType !== "video") return json(res, 404, { error: "No accepted video job has that id.", reason: "no-such-order" });
          if (row.state !== "landed") return json(res, 409, { error: `Video job ${id} is ${row.state}; it cannot be queued again.`, reason: "already-rendering" });
          const me = await collabIdentity({ appData });
          const { peers } = await collabRoster.roster({ appData });
          const sender = peers.find((peer) => peer.fp === row.from?.fp);
          if (!sender?.verified || !["lender", "collaborator"].includes(sender.role)) return json(res, 403, { error: "The sender no longer has a verified render role.", reason: "role" });
          const order = readStoredVideoJob(row.videoJob, { now: Date.now(), myFp: me.fp });
          if (order.returnTo.fp !== sender.fp || !config.video.enabled) return json(res, 409, { error: "The accepted order changed or Video is disabled on this machine.", reason: "video-disabled" });
          if (assignedTo("video")) return json(res, 409, { error: "A custom Video workflow is active; this job needs the built-in H3 graph. Unassign it and review again.", reason: "workflow-incompatible" });
          const readiness = videoReadyFresh("h3");
          if (!readiness.ready) return json(res, 409, { error: "MiniMax H3 is not ready on this machine.", reason: "model-not-ready", readiness });
          const renderReadings = await readWorkload({
            artStatus: async () => art.status(),
            jobsStatus: async () => ({ current: jobs.current ?? null, queue: jobs.queue ?? [] }),
            anyRunning: async () => plansRunningNow(),
            engineStatus: async () => engineDoor.status(),
          });
          const renderBusy = machineBusy(renderReadings);
          if (renderBusy.busy) {
            const overridable = !["art-paused", "workload-unreachable", "engine-unreachable"].includes(renderBusy.reason);
            if (!overridable || b.anyway !== true) return json(res, 409, {
              error: renderBusy.why, reason: renderBusy.reason, busy: true, overridable,
              ...(overridable ? { overrides: [{ reason: renderBusy.reason, why: renderBusy.why }] } : {}),
            });
          }
          const j = order.job;
          if (Number(videoEngine("h3")?.fps) !== 24) return json(res, 409, {
            error: "This machine's H3 graph is not set to 24 fps. It would change the signed video contract; nothing was queued.",
            reason: "settings-incompatible" });
          if ((await art.videoAttention({ engine: "h3", attention: j.attention })) !== j.attention) return json(res, 409, {
            error: "This machine cannot run the signed H3 attention backend. Nothing was queued.",
            reason: "attention-incompatible" });
          const eng = videoEngine("h3");
          const renderModels = receiverBaseH3Models(eng, config.video);
          const plan = videoPlan({ prompt: j.prompt, seed: j.seed, width: j.width, height: j.height,
            seconds: j.seconds, steps: j.steps, guidance: j.guidance, sparse: "off", keepAudio: j.keepAudio },
            { engineKey: "h3", eng: { ...config.video, ...eng, ...renderModels },
              h3: h3Status({ gpu: gpuStatus(), ram: ramStatus(), cpuOnly: cpuOnlyEngine(), vaeMeasured: h3VaeMeasured() }),
              framed: false, control: false });
          if (plan.refusal || plan.prompt !== j.prompt || plan.width !== j.width || plan.height !== j.height || plan.seconds !== j.seconds || plan.steps !== j.steps || plan.sparse !== "off") return json(res, 409, {
            error: plan.refusal?.error || "This machine would change a signed Video setting. Nothing was queued.",
            reason: plan.refusal?.reason || "settings-incompatible", plan });
          const model = (await models.status()).find((item) => item.id === MODEL_TO_CAPABILITY.h3);
          await book.transitionOrderState({ outDir, id, from: "landed", to: "rendering", patch: {
            renderRequestedAt: Date.now(), renderStatus: "requested", renderModel: String(renderModels.dit || "minimax-h3"),
            renderModels,
            renderRights: model?.outputRights ?? { class: "unknown", why: "No local model rights record was found." },
          } });
          let queued;
          try {
            queued = art.request({ actor: "script:collab-video", file: `clip:collab_${id}`,
              title: `Friend video ${id}`, kind: "video", force: true, seed: j.seed,
              video: { engine: "h3", prompt: j.prompt, seconds: j.seconds, width: j.width, height: j.height,
                steps: j.steps, guidance: j.guidance, keepAudio: j.keepAudio, negative: "", sparse: "off",
                attention: j.attention, blockCache: false, bridge: "off", bridgeAlpha: 0, loras: [], refImages: [], refAudios: [],
                models: renderModels, collabVideoBase: true,
                firstFrame: null, lastFrame: null, midFrames: [], audioTrack: null,
              } });
          } catch (e) { return json(res, 409, { error: `The video queue's outcome is uncertain: ${e.message}. Do not press Render again.`, reason: "render-uncertain" }); }
          if (!queued) {
            await book.transitionOrderState({ outDir, id, from: "rendering", to: "landed", patch: { renderStatus: "refused" } });
            return json(res, 422, art.lastRefusalBody || { error: "The local Video queue refused this prompt.", reason: "render-refused" });
          }
          await book.transitionOrderState({ outDir, id, from: "rendering", to: "queued", patch: { queuedAt: Date.now(), artJobId: queued.id } });
          return json(res, 200, { ok: true, order: id, state: "queued", job: queued.id,
            note: "Queued locally after explicit receiver consent. No result has been sent." });
        }

        if (action === "video_send_back") {
          const id = String(b.id || "");
          let row = await book.findOrder({ outDir, id, side: "in" });
          if (!row || row.jobType !== "video") return json(res, 404, { error: "No accepted video job has that id.", reason: "no-such-order" });
          const returnNameOK = (name) => new RegExp(`^video-return-${id}-[0-9a-f]{8}\\.aiplay$`).test(String(name || ""));
          if (row.state === "returning") {
            if (!returnNameOK(row.videoReturnFile)) return json(res, 409, {
              error: "The prepared return name changed; nothing was re-sealed.", reason: "return-changed" });
            const file = path.join(outDir, "out", row.videoReturnFile);
            const prior = await readFile(file).catch((e) => { if (e.code === "ENOENT") return null; throw e; });
            if (prior && createHash("sha256").update(prior).digest("hex") !== row.videoReturnSha256)
              return json(res, 409, { error: "The prepared return changed; nothing was re-sealed.", reason: "return-changed" });
            if (prior) {
              await book.transitionOrderState({ outDir, id, from: "returning", to: "rendered",
                patch: { renderedAt: Date.now() } });
              return json(res, 200, { ok: true, replay: true, order: id, state: "rendered",
                file, name: row.videoReturnFile, bytes: prior.length });
            }
            /* The atomic book claim happened, but no output file was published.
             * Re-sealing the same checked clip is safe: no render is repeated
             * and the receiver de-duplicates by order and content hash. */
            row = await book.transitionOrderState({ outDir, id, from: "returning", to: "queued",
              patch: { videoReturnFile: null, videoReturnSha256: null } });
          }
          if (row.state === "rendered" && row.videoReturnFile) {
            if (!returnNameOK(row.videoReturnFile)) return json(res, 409, {
              error: "The prepared return name changed; nothing was re-sealed.", reason: "return-changed" });
            const file = path.join(outDir, "out", row.videoReturnFile);
            const bytes = await readFile(file).catch(() => null);
            if (bytes && createHash("sha256").update(bytes).digest("hex") === row.videoReturnSha256) return json(res, 200, { ok: true, replay: true, order: id, file, name: row.videoReturnFile, bytes: bytes.length });
            return json(res, 409, { error: "The prepared return changed or disappeared. Its state needs review; nothing was sealed again.", reason: "return-changed" });
          }
          if (row.state !== "queued" || row.renderStatus !== "complete" || !row.renderClip) return json(res, 409, { error: "This job has no completed, recorded clip to return.", reason: "not-rendered" });
          const me = await collabIdentity({ appData });
          const { peers } = await collabRoster.roster({ appData });
          const peer = peers.find((item) => item.fp === row.from?.fp);
          if (!peer?.verified || !["lender", "collaborator"].includes(peer.role)) return json(res, 403, { error: "The borrower is no longer a verified rendering friend.", reason: "role" });
          const order = readStoredVideoJob(row.videoJob);
          if (order.returnTo.fp !== peer.fp || row.renderClip !== `collab_${id}.mp4`) return json(res, 409, { error: "The recorded clip or return address changed.", reason: "render-record-mismatch" });
          const bytes = await readFile(path.join(CLIP_DIR, row.renderClip)).catch(() => null);
          if (!bytes || bytes.length > VIDEO_RETURN_BYTES_CAP || createHash("sha256").update(bytes).digest("hex") !== row.renderSha256) return json(res, 409, { error: "The rendered MP4 changed, is missing or exceeds 64 MiB.", reason: "render-output-changed" });
          const meta = clipMeta.get(row.renderClip);
          const j = order.job;
          if (!meta || meta.engine !== "h3" || meta.prompt !== j.prompt || meta.seed !== j.seed || meta.width !== j.width || meta.height !== j.height || meta.clipSeconds !== j.seconds || meta.steps !== j.steps || meta.guidance !== j.guidance || meta.firstFrame || meta.refImages || meta.refAudios || meta.audioTrack || meta.loras || meta.bridge !== "off" || meta.bridgeAlpha !== 0 || meta.sparse === "sol-attn" || meta.blockCache !== false || meta.attention !== j.attention) return json(res, 409, { error: "The renderer's clip record differs from the signed job. No return was sealed.", reason: "render-record-mismatch" });
          const { type: _videoType, ...recordSettings } = j;
          const record = { ...recordSettings, model: "minimax-h3", modelVersion: row.renderModel || "minimax-h3", modelSha256: null,
            outputRights: row.renderRights || { class: "unknown", why: "No local rights record was found." } };
          const payload = await makeVideoReturn({ orderDoc: order, fromFp: me.fp, resultBytes: bytes, record, now: Date.now() });
          const { signPrivate } = await collabPrivateKeys({ appData });
          const blob = sealTo({ payload: Buffer.from(JSON.stringify({ ...payload, by: collabStamp() }), "utf8"),
            toSealPublicB64: peer.seal, toSignPublicB64: peer.sign,
            toFp: peer.fp, fromFp: me.fp, signPrivate });
          const name = `video-return-${id}-${randomUUID().replaceAll("-", "").slice(0, 8)}.aiplay`;
          const dest = path.join(outDir, "out", name);
          const digest = createHash("sha256").update(blob).digest("hex");
          await book.transitionOrderState({ outDir, id, from: "queued", to: "returning", patch: { videoReturnFile: name, videoReturnSha256: digest, returnRequestedAt: Date.now() } });
          await mkdir(path.dirname(dest), { recursive: true });
          try { await writeFile(dest, blob, { flag: "wx" });
            await book.transitionOrderState({ outDir, id, from: "returning", to: "rendered", patch: { renderedAt: Date.now() } }); }
          catch (e) { return json(res, 409, { error: `Return publication was interrupted: ${e.message}. Review the order before retrying.`, reason: "return-uncertain" }); }
          return json(res, 200, { ok: true, order: id, state: "rendered", file: dest, name, bytes: blob.length,
            to: { fp: peer.fp, nickname: peer.nickname }, note: "Prepared the signed MP4 return. Hand this sealed file to the friend; their Studio will quarantine it." });
        }

        /* A standalone image job has its own consent and queue. It never enters
         * the movie plan or the older scene-order wire format. */
        if (action === "image_accept") {
          const asked = String(b.file || "");
          if (!asked) return json(res, 400, { error: "Choose the received image job file first.", reason: "file" });
          const file = path.isAbsolute(asked) ? asked : path.join(outDir, "in", path.basename(asked));
          const read = await readSealed(file);
          if (read.error) return json(res, read.status, { error: read.error, reason: read.reason });
          const reviewDigest = createHash("sha256").update(read.blob).digest("hex");
          if (b.seen === true && (typeof b.expectedDigest !== "string" || b.expectedDigest !== reviewDigest)) {
            return json(res, 409, { error: "This signed image job changed since review, or no review digest was supplied. Open and review the current file again before accepting it.", reason: "review-changed" });
          }
          const me = await collabIdentity({ appData });
          const { sealPrivate } = await collabPrivateKeys({ appData });
          const { peers } = await collabRoster.roster({ appData });
          let sender = null;
          const opened = openSealed({ blob: read.blob, me: me.fp, sealPrivate,
            senderSignPublicB64: (envelope) => {
              sender = peers.find((row) => row.fp === envelope.from) || null;
              if (!sender) { const error = new Error("The image job signer is not on your roster."); error.reason = "unknown-sender"; throw error; }
              return sender.sign;
            },
          });
          if (!sender.verified || !["lender", "collaborator"].includes(sender.role)) return json(res, 403, { error: "Verify the sender and grant a render role before accepting their image job.", reason: "role" });
          let packet;
          try { packet = JSON.parse(opened.payload.toString("utf8")); }
          catch { return json(res, 400, { error: "The image job is not a readable packet.", reason: "bad-packet" }); }
          const imageOrder = readImageJob(packet, { now: Date.now(), myFp: me.fp });
          if (imageOrder.returnTo.fp !== sender.fp) return json(res, 400, { error: "The return address differs from the signer. Nothing was accepted.", reason: "return-address" });
          /* A signed hash proves which compressed bytes arrived, not whether
           * they are bounded, decodable pictures. The browser must never get
           * data URLs for a peer reference before this independent preflight. */
          await measureImageJobReferences(imageOrder.job.references);
          const pictures = imageOrder.job.references.map((reference) => ({
            ordinal: reference.ordinal, mime: reference.mime, bytes: reference.bytes, sha256: reference.sha256,
            dataUrl: `data:${reference.mime};base64,${reference.b64}`,
          }));
          if (b.seen !== true) {
            const minutes = await collabLending.budgetCheck({ peer: sender, imageOrder,
              rows: await book.listOrders({ outDir, side: "in" }), readProject: readMvProject, now: Date.now() });
            return json(res, 409, {
            error: "Review the full prompt and reference pictures, then accept this job explicitly. Acceptance only stages its references; it does not render.",
            reason: "not-seen", from: { fp: sender.fp, nickname: sender.nickname },
            imageJob: { ...imageOrder, job: { ...imageOrder.job, references: imageOrder.job.references.map(({ b64, ...reference }) => reference) } },
            pictures, reviewDigest, describes: describeImageJob(imageOrder), minutes: minutes.why, overBudget: minutes.over,
            });
          }
          /* The signed bytes and hashes alone do not make an image safe to
           * decode. Measure every included source under bounded pixels and a
           * full decoder before an order row or Comfy input file is created. */
          const readings = await readWorkload({
            artStatus: async () => art.status(),
            jobsStatus: async () => ({ current: jobs.current ?? null, queue: jobs.queue ?? [] }),
            anyRunning: async () => plansRunningNow(),
            engineStatus: async () => engineDoor.status(),
          });
          const busy = machineBusy(readings);
          if (busy.busy && ["art-paused", "workload-unreachable"].includes(busy.reason)) return json(res, 409, {
            error: busy.why, reason: busy.reason, busy: true, overridable: false });
          /* Consent stages pictures. Engine startup may happen later, but a
           * known running job is an explicit override. Actual GPU use gets a
           * fresh full workload reading at image_render. */
          const busyOverride = busy.busy && busy.reason !== "engine-unreachable" ? { reason: busy.reason, why: busy.why } : null;
          const landed = await book.landOrderRowChecked({ outDir, row: {
            id: imageOrder.id, at: imageOrder.at, expires: imageOrder.expires,
            from: { fp: sender.fp, nickname: sender.nickname, role: sender.role },
            jobType: "image", imageJob: compactImageJob(imageOrder), returnTo: imageOrder.returnTo,
            state: "claimed", consentAt: Date.now(), landedAt: Date.now(), reviewDigest,
          }, check: async (rows) => {
            const minutes = await collabLending.budgetCheck({ peer: sender, imageOrder,
              rows, readProject: readMvProject, now: Date.now() });
            const overrides = [...(busyOverride ? [busyOverride] : []), ...(minutes.over ? [{ reason: minutes.reason, why: minutes.why }] : [])];
            if (overrides.length && b.anyway !== true) return { refusal: {
              error: `${overrides.map((item) => item.why).join(" ")} Review these checks and explicitly choose Accept anyway to reserve this image job.`,
              reason: overrides[0].reason, busy: !!busyOverride, overridable: true, overrides,
            } };
            return { minutes, patch: { renderEstimatedMinutes: minutes.thisOne } };
          } });
          if (landed.decision.refusal) return json(res, 409, landed.decision.refusal);
          try {
            const stagedRefs = [];
            await mkdir(config.inputDir, { recursive: true });
            for (const reference of imageOrder.job.references) {
              const bytes = Buffer.from(reference.b64, "base64");
              const ext = reference.mime === "image/jpeg" ? "jpg" : reference.mime === "image/webp" ? "webp" : "png";
              const name = `aiplay_frame_${createHash("sha1").update(bytes).digest("hex").slice(0, 12)}.${ext}`;
              const target = path.join(config.inputDir, name);
              const old = await readFile(target).catch(() => null);
              if (old && !old.equals(bytes)) { const error = new Error("A staged reference filename already contains different bytes. Nothing was accepted."); error.reason = "reference-collision"; throw error; }
              if (!old) await writeFile(target, bytes);
              stagedRefs.push(name);
            }
            const row = await book.fillOrderRow({ outDir, id: imageOrder.id, patch: { state: "landed", stagedRefs, landedAt: Date.now() } });
            return json(res, 200, { ok: true, order: imageOrder.id, state: row.state, stagedRefs,
              imageJob: { ...imageOrder, job: { ...imageOrder.job, references: imageOrder.job.references.map(({ b64, ...reference }) => reference) } },
              note: `Accepted and staged locally; about ${landed.decision.minutes.thisOne ?? "unknown"} min reserved. Nothing is queued. Press Render separately after checking this machine's Qwen readiness.` });
          } catch (error) {
            await book.releaseOrder({ outDir, id: imageOrder.id }).catch(() => {});
            throw error;
          }
        }

        if (action === "image_render") {
          const id = String(b.id || "");
          const row = await book.findOrder({ outDir, id, side: "in" });
          if (!row || row.jobType !== "image") return json(res, 404, { error: "No accepted image job has that id.", reason: "no-such-order" });
          const retrying = row.state === "failed";
          if (retrying && b.retry !== true) return json(res, 409, { error: "The previous image render failed or was stopped. Review that result, then explicitly retry this accepted job.", reason: "retry-review-required" });
          if ((!retrying && row.state !== "landed") || (!retrying && row.imageId)) return json(res, 409, { error: `This image job is ${row.state || "already in progress"}. It cannot be queued twice.`, reason: "already-rendering" });
          const me = await collabIdentity({ appData });
          const { peers } = await collabRoster.roster({ appData });
          const sender = peers.find((peer) => peer.fp === row.from?.fp);
          if (!sender?.verified || !["lender", "collaborator"].includes(sender.role)) return json(res, 403, { error: "The sender is no longer a verified rendering friend. No image was queued.", reason: "role" });
          const imageOrder = readStoredImageJob(row.imageJob, { now: Date.now(), myFp: me.fp });
          if (imageOrder.returnTo.fp !== sender.fp || !Array.isArray(row.stagedRefs)
              || row.stagedRefs.length !== imageOrder.job.references.length) return json(res, 400, { error: "The accepted job or its staged pictures no longer match the signer.", reason: "order-changed" });
          for (let i = 0; i < row.stagedRefs.length; i++) {
            const name = String(row.stagedRefs[i] || "");
            if (!/^aiplay_frame_[0-9a-f]{12}\.(png|jpg|webp)$/.test(name)) return json(res, 400, { error: "A staged image reference has an invalid filename.", reason: "bad-reference" });
            const bytes = await readFile(path.join(config.inputDir, name)).catch(() => null);
            if (!bytes || createHash("sha256").update(bytes).digest("hex") !== imageOrder.job.references[i].sha256) return json(res, 400, { error: `Reference ${i + 1} changed or disappeared after acceptance. No image was queued.`, reason: "reference-changed" });
          }
          const ready = await qwenImageStatus({ options: {
            prompt: imageOrder.job.prompt, seed: imageOrder.job.seed,
            width: imageOrder.job.width, height: imageOrder.job.height,
            steps: imageOrder.job.steps, cfg: imageOrder.job.cfg,
            sampler: imageOrder.job.sampler, scheduler: imageOrder.job.scheduler,
            refImages: row.stagedRefs, refSizing: "custom", count: 1, draft: false, transparent: false,
            dit: QWEN_IMAGE_FILES.dit, encoder: QWEN_IMAGE_FILES.encoder, vae: QWEN_IMAGE_FILES.vae,
          } });
          if (!ready.ready) return json(res, 409, { error: "Qwen Image 2.1 base is not ready on this machine. Install the missing files or nodes, then render this accepted job.", reason: "model-not-ready", readiness: ready });
          const readings = await readWorkload({
            artStatus: async () => art.status(),
            jobsStatus: async () => ({ current: jobs.current ?? null, queue: jobs.queue ?? [] }),
            anyRunning: async () => plansRunningNow(),
            engineStatus: async () => engineDoor.status(),
          });
          const busy = machineBusy(readings);
          if (busy.busy && ["art-paused", "engine-unreachable", "workload-unreachable"].includes(busy.reason)) return json(res, 409, {
            error: busy.why, reason: busy.reason, busy: true, overridable: false });
          const minutes = await collabLending.budgetCheck({ peer: sender, imageOrder,
            rows: await book.listOrders({ outDir, side: "in" }), readProject: readMvProject, now: Date.now() });
          const overrides = [...(busy.busy ? [{ reason: busy.reason, why: busy.why }] : []),
            ...(minutes.over ? [{ reason: minutes.reason, why: minutes.why }] : [])];
          if (overrides.length && b.anyway !== true) return json(res, 409, {
            error: `${overrides.map((item) => item.why).join(" ")} Check this machine and explicitly choose Render anyway to spend the card.`,
            reason: overrides[0].reason, busy: !!busy.busy, overridable: true, overrides,
          });
          await book.transitionOrderState({ outDir, id, from: retrying ? "failed" : "landed", to: "rendering",
            patch: { renderRequestedAt: Date.now(), renderStatus: "requested",
              ...(retrying ? { lastFailedImageId: row.imageId || row.lastFailedImageId || null,
                imageId: null, renderFailedAt: null, renderCompletedAt: null, renderDurationMs: null,
                retryCount: (Number(row.retryCount) || 0) + 1 } : {}) } });
          let response, queued;
          try {
            response = await fetch(`http://127.0.0.1:${config.uiPort}/api/image`, {
              method: "POST", headers: { "Content-Type": "application/json", "x-aiplay-actor": "script:collab-image" },
              body: JSON.stringify({ action: "create", engine: "qwen-image-2.1", prompt: imageOrder.job.prompt,
                seed: imageOrder.job.seed, width: imageOrder.job.width, height: imageOrder.job.height,
                steps: imageOrder.job.steps, cfg: imageOrder.job.cfg,
                sampler: imageOrder.job.sampler, scheduler: imageOrder.job.scheduler,
                count: 1, refSizing: "custom", refImages: row.stagedRefs,
                draft: false, transparent: false, negative: "", private: true,
                dit: QWEN_IMAGE_FILES.dit, encoder: QWEN_IMAGE_FILES.encoder, vae: QWEN_IMAGE_FILES.vae,
                dedupe: false,
              }),
            });
          } catch (error) {
            return json(res, 409, { error: "The image queue did not answer. Its outcome is uncertain, so this job will not be queued a second time automatically.", reason: "render-uncertain", detail: error.message });
          }
          try { queued = await response.json(); }
          catch { return json(res, 409, { error: "The image queue answered without a readable receipt. Its outcome is uncertain; do not queue it again automatically.", reason: "render-uncertain" }); }
          if (!response.ok) {
            await book.transitionOrderState({ outDir, id, from: "rendering", to: retrying ? "failed" : "landed",
              patch: { renderRequestedAt: null, renderStatus: retrying ? "failed" : null } });
            return json(res, response.status, { error: queued?.error || "The local image queue refused this job.", reason: "render-refused", readiness: queued });
          }
          if (!queued?.ok || !/^i[a-z0-9]+$/.test(String(queued.id || "")) || queued.seed !== imageOrder.job.seed) {
            return json(res, 409, { error: "The image queue receipt did not match this job. Its outcome is uncertain; do not queue it again automatically.", reason: "render-uncertain" });
          }
          await book.transitionOrderState({ outDir, id, from: "rendering", to: "queued",
            patch: { imageId: queued.id, queuedAt: Date.now(), renderStatus: "queued" } });
          /* An exceptionally fast job can emit its terminal event before this
           * receipt is committed. Reconcile the runner's own recent record;
           * absence is unknown, never a failure inferred from an empty queue. */
          const recent = recentImageOutcome(art.status(), queued.id);
          if (recent) await recordImageOutcome({ book, outDir, file: `image:${queued.id}`,
            outcome: { ...recent, ...(recent.type === "complete" ? { cover: `${queued.id}.png` } : {}) } });
          const latest = await book.findOrder({ outDir, id, side: "in" });
          return json(res, 200, { ok: true, order: id, state: latest?.state || "queued", imageId: queued.id,
            renderStatus: latest?.renderStatus || "queued",
            note: "The local Qwen render was queued after your explicit request. Nothing has been sent back yet." });
        }

        if (action === "image_send_back") {
          const id = String(b.id || "");
          let row = await book.findOrder({ outDir, id, side: "in" });
          if (!row || row.jobType !== "image") return json(res, 404, { error: "No accepted image job has that id.", reason: "no-such-order" });
          if (row.state === "returning") {
            if (collabImageReturnClaims.has(id)) return json(res, 409, { error: "This image return is being prepared now. Check again shortly.", reason: "return-in-progress" });
            const intended = String(row.imageReturnFile || "");
            if (!/^image-return-o_[0-9a-f]{12}-[0-9a-f]{8}\.aiplay$/.test(intended)
                || !/^[0-9a-f]{64}$/.test(String(row.imageReturnSha256 || ""))) {
              return json(res, 409, { error: "The interrupted return has no complete sealed-file record. It needs manual review before it can be retried.", reason: "return-record-changed" });
            }
            const intendedFile = path.join(outDir, "out", intended);
            const existing = (await readSealed(intendedFile)).blob || null;
            if (!existing && await stat(intendedFile).catch(() => null)) {
              return json(res, 409, { error: "The interrupted return file exists but could not be read within the sealed-file limit. It cannot be replaced automatically.", reason: "return-file-changed" });
            }
            if (existing) {
              if (createHash("sha256").update(existing).digest("hex") !== row.imageReturnSha256) {
                return json(res, 409, { error: "The interrupted return file differs from its saved hash. It cannot be handed off or replaced automatically.", reason: "return-file-changed" });
              }
              await book.transitionOrderState({ outDir, id, from: "returning", to: "rendered",
                patch: { renderedAt: Date.now() } });
            } else {
              /* No finished file was published. A lone temp file can only
               * contain this attempt's incomplete bytes; remove that exact
               * path and allow a new explicit Send back press to seal again. */
              await unlink(`${intendedFile}.tmp`).catch((error) => { if (error.code !== "ENOENT") throw error; });
              await book.transitionOrderState({ outDir, id, from: "returning", to: "queued",
                patch: { imageReturnFile: null, imageReturnSha256: null, returnRequestedAt: null } });
            }
            row = await book.findOrder({ outDir, id, side: "in" });
          }
          if (row.state === "rendered") {
            const name = String(row.imageReturnFile || "");
            if (!/^image-return-o_[0-9a-f]{12}-[0-9a-f]{8}\.aiplay$/.test(name)
                || !/^[0-9a-f]{64}$/.test(String(row.imageReturnSha256 || ""))) {
              return json(res, 409, { error: "The recorded image return is incomplete; it cannot be handed off as verified.", reason: "return-record-changed" });
            }
            const file = path.join(outDir, "out", name);
            const existing = (await readSealed(file)).blob || null;
            if (!existing || createHash("sha256").update(existing).digest("hex") !== row.imageReturnSha256) {
              return json(res, 409, { error: "The prepared image return changed or disappeared. It cannot be handed off as verified.", reason: "return-file-changed" });
            }
            return json(res, 200, { ok: true, order: id, state: "rendered", file, name, bytes: existing.length,
              to: row.from, note: "This verified sealed result was already prepared. Hand this file to your friend." });
          }
          if (!/^i[a-z0-9]+$/.test(String(row.imageId || "")) || row.state !== "queued") return json(res, 409, { error: "This image job has not completed a local render.", reason: "not-rendered" });
          const imageOrder = readStoredImageJob(row.imageJob);
          const me = await collabIdentity({ appData });
          const { peers } = await collabRoster.roster({ appData });
          const peer = peers.find((item) => item.fp === imageOrder.returnTo.fp);
          if (!peer?.verified || !["lender", "collaborator"].includes(peer.role) || peer.fp !== row.from?.fp) return json(res, 403, { error: "The sender is no longer a verified rendering friend. No image was prepared for them.", reason: "role" });
          const name = `${row.imageId}.png`;
          const imageBytes = await readFile(path.join(IMAGE_DIR, name)).catch(() => null);
          if (!imageBytes) return json(res, 409, { error: "The image is still rendering or failed. Check its status before preparing a return.", reason: "not-rendered" });
          const meta = imageMeta.get(name);
          if (meta?.engine !== "qwen-image-2.1" || meta?.draft === true) return json(res, 409, { error: "The finished file is not recorded as a Qwen Image 2.1 base render. It was not sent.", reason: "model-mismatch" });
          if (!/^[0-9a-f]{64}$/.test(String(meta.outputSha256 || ""))
              || createHash("sha256").update(imageBytes).digest("hex") !== meta.outputSha256) {
            return json(res, 409, { error: "The finished image file changed after this render was recorded. No return was sealed.", reason: "render-output-changed" });
          }
          const settings = imageOrder.job;
          const actual = meta.refImages;
          const sameSettings = meta.seed === settings.seed && meta.steps === settings.steps
            && meta.cfg === settings.cfg && meta.sampler === settings.sampler
            && meta.scheduler === settings.scheduler && meta.count === settings.count
            && meta.requestedWidth === settings.width && meta.requestedHeight === settings.height
            && meta.refSizing === settings.refSizing && meta.transparent === settings.transparent
            && meta.dit === QWEN_IMAGE_FILES.dit && meta.encoder === QWEN_IMAGE_FILES.encoder
            && meta.vae === QWEN_IMAGE_FILES.vae && Array.isArray(actual)
            && actual.length === settings.references.length && Array.isArray(row.stagedRefs)
            && row.stagedRefs.length === settings.references.length;
          if (!sameSettings) return json(res, 409, { error: "The completed image's recorded model, settings or reference count differ from the signed job. No return was sealed.", reason: "render-record-mismatch" });
          for (let i = 0; i < settings.references.length; i++) {
            const source = String(row.stagedRefs[i] || "");
            if (!/^aiplay_frame_[0-9a-f]{12}\.(png|jpg|webp)$/.test(source)) return json(res, 409, { error: "A staged reference name changed since acceptance.", reason: "render-record-mismatch" });
            const bytes = await readFile(path.join(config.inputDir, source)).catch(() => null);
            if (!bytes || createHash("sha256").update(bytes).digest("hex") !== settings.references[i].sha256) return json(res, 409, { error: "A signed reference changed before the return could be sealed.", reason: "render-record-mismatch" });
            const flat = `aiplay_frame_${createHash("sha1").update(`${path.join(config.inputDir, source)}\0over white`).digest("hex").slice(0, 12)}.png`;
            if (actual[i] !== source && actual[i] !== flat) return json(res, 409, { error: "The completed image used a different reference order. No return was sealed.", reason: "render-record-mismatch" });
          }
          const model = (await models.status()).find((item) => item.id === "qwen-image-2.1");
          const record = {
            engine: settings.engine, model: "qwen-image-2.1",
            modelVersion: meta.dit,
            modelSha256: null, modelPolicy: settings.modelPolicy,
            seed: settings.seed, width: settings.width, height: settings.height,
            steps: settings.steps, cfg: settings.cfg, sampler: settings.sampler,
            scheduler: settings.scheduler, count: settings.count,
            refSizing: settings.refSizing, draft: settings.draft,
            transparent: settings.transparent, negative: settings.negative,
            referenceSha256s: settings.references.map((reference) => reference.sha256),
            outputRights: model?.outputRights ?? { class: "unknown", why: "The rendering Studio has no local rights record for this model." },
          };
          /* Build the exact sealed bytes before claiming the row. The CAS then
           * persists their intended name and hash, allowing the next process
           * to reconcile a crash before or after the atomic publish. */
          const payload = await makeImageReturn({ orderDoc: imageOrder, fromFp: me.fp,
            resultBytes: imageBytes, record, now: Date.now() });
          const { signPrivate } = await collabPrivateKeys({ appData });
          const blob = sealTo({ payload: Buffer.from(JSON.stringify({ ...payload, by: collabStamp() }), "utf8"),
            toSealPublicB64: peer.seal, toSignPublicB64: peer.sign,
            toFp: peer.fp, fromFp: me.fp, signPrivate });
          const outName = `image-return-${id}-${randomUUID().replaceAll("-", "").slice(0, 8)}.aiplay`;
          const outFile = path.join(outDir, "out", outName);
          const tempFile = `${outFile}.tmp`;
          const outSha256 = createHash("sha256").update(blob).digest("hex");
          if (collabImageReturnClaims.has(id)) return json(res, 409, { error: "This image return is being prepared now. Check again shortly.", reason: "return-in-progress" });
          collabImageReturnClaims.add(id);
          let claimed = false;
          let published = false;
          let prepared;
          try {
            await book.transitionOrderState({ outDir, id, from: "queued", to: "returning",
              patch: { returnRequestedAt: Date.now(), imageReturnFile: outName,
                imageReturnSha256: outSha256 } });
            claimed = true;
            await mkdir(path.join(outDir, "out"), { recursive: true });
            await writeFile(tempFile, blob, { flag: "wx" });
            if (await stat(outFile).catch(() => null)) throw new Error("An image return already exists at the selected handoff name.");
            await rename(tempFile, outFile);
            published = true;
            await book.transitionOrderState({ outDir, id, from: "returning", to: "rendered",
              patch: { renderedAt: Date.now() } });
            prepared = { ok: true, order: id, state: "rendered", file: outFile,
              name: outName, bytes: blob.length, to: { fp: peer.fp, nickname: peer.nickname },
              note: "Prepared the verified image return. Hand the sealed file to the friend; their Studio will quarantine it for review." };
          } catch (error) {
            await unlink(tempFile).catch(() => {});
            if (claimed) {
              if (published) await unlink(outFile).catch(() => {});
              await book.transitionOrderState({ outDir, id, from: "returning", to: "queued",
                patch: { returnRequestedAt: null, imageReturnFile: null, imageReturnSha256: null } }).catch(() => {});
            }
            throw error;
          } finally {
            collabImageReturnClaims.delete(id);
          }
          return json(res, 200, prepared);
        }

        /* ── ACCEPT AN ORDER: it becomes a PROPOSED plan and nothing more ───
         *
         * ⚠ THREE THINGS HAPPEN HERE AND RENDERING IS NOT ONE OF THEM. The
         * order is re-opened and re-checked (never trusted from a previous
         * `open`), its pictures are written under names derived from their own
         * bytes, and a one-scene project is created carrying a plan that a
         * human must still approve: the Plan card on the new "Order … from
         * <name>" project (lending.js planPlace). The card is not touched.
         */
        if (action === "accept") {
          const asked = String(b.file || "");
          if (!asked) return json(res, 400, { error: "Give the bundle's path or its name in the inbox.", reason: "file" });
          const file = path.isAbsolute(asked) ? asked : path.join(outDir, "in", path.basename(asked));
          const read = await readSealed(file);
          if (read.error) return json(res, read.status, { error: read.error, reason: read.reason });
          const blob = read.blob;

          const me = await collabIdentity({ appData });
          const { sealPrivate } = await collabPrivateKeys({ appData });
          const { peers } = await collabRoster.roster({ appData });
          let sender = null;
          const opened = openSealed({
            blob, me: me.fp, sealPrivate,
            senderSignPublicB64: (envelope) => {
              sender = peers.find((x) => x.fp === envelope.from) || null;
              if (!sender) {
                const err = new Error(`This order says it is from ${envelope.from}, who is not on your roster. Nothing was accepted.`);
                err.reason = "unknown-sender";
                throw err;
              }
              return sender.sign;
            },
          });
          /* ⚠ A STRANGER'S ORDER IS NOT WORK. Verification is what makes a
           * fingerprint a person; an unverified peer may send you a project to
           * look at and may not spend your electricity. */
          if (!sender.verified) {
            return json(res, 400, { error: `${sender.nickname || sender.fp} has not been verified — read the twelve words to each other before you render anything for them.`, reason: "not-verified" });
          }
          let packet = null;
          try { packet = JSON.parse(opened.payload.toString("utf8")); } catch {
            return json(res, 400, { error: "That bundle opened but what is inside it is not a packet.", reason: "bad-packet" });
          }
          const orderDoc = readOrder(packet, { now: Date.now(), myFp: me.fp });
          /* ⚠ THE TAKE GOES BACK TO WHOEVER SIGNED THE ORDER, AND NOBODY ELSE.
           * Without this a verified friend could name a third party as the
           * return address: this machine would spend an hour of its card and
           * post the result to somebody it has never agreed to send anything
           * to — a lender turned into a relay, with the friend's name on the
           * request and a stranger holding the output. */
          if (String(orderDoc.returnTo?.fp || "").toLowerCase() !== String(sender.fp).toLowerCase()) {
            return json(res, 400, {
              error: `${sender.nickname || sender.fp} signed this order but asked for the finished take to be sent to ${orderDoc.returnTo?.fp}. An order comes back to the person who sent it; nothing was accepted.`,
              reason: "return-address",
            });
          }
          /* ⚠ AND A PEER WITH NO ROLE MAY NOT SPEND THE CARD. Verification says
           * this is really them; a role says what they are to you. `none` is
           * where everybody starts and where somebody lands when a role is
           * taken away, and neither is a person you have agreed to render for. */
          if (sender.role !== "lender" && sender.role !== "collaborator") {
            return json(res, 400, {
              error: `${sender.nickname || sender.fp} is not a lending friend or a collaborator here, so this machine has not agreed to render for them. To agree: Collab → Friends → their row → “${LENDER_ROLE_LABEL}”, then accept again.`,
              reason: "role",
            });
          }

          /* ⚠ THE PROMPT IS THE THING BEING AGREED TO, AND IT IS SHOWN BEFORE
           * IT IS AGREED TO. Every other refusal here is about whether this
           * person may spend your card; this one is about WHAT they will make
           * it produce. A prompt is free text that this machine will send to an
           * image model and then keep the output of on this disk, and the Accept
           * card used to say only "one scene, 5 seconds, 1344x768" — the shape
           * of the work and nothing about its content.
           *
           * Stateless on purpose: the refusal carries the prompt, and the same
           * call with `seen: true` goes through. No mistake on the page can skip
           * it. The `collab_accept` tool must send `seen: true` itself, and its
           * description tells an agent to get the person's word on that exact
           * file first; the in-app chat asks before it (chat/router.js
           * "writes"). */
          if (b.seen !== true) {
            /* ⚠ WHAT A YES WOULD COST THIS PC, ON THE SAME CARD AS WHAT IT WOULD
             * DRAW: a speed-up file it lacks for this step count, and the
             * friend's minutes a day. Both are said before anybody agrees. */
            const speedUp = collabLending.speedUpForOrder(orderDoc);
            const minutes = await collabLending.budgetCheck({ peer: sender, orderDoc,
              rows: await book.listOrders({ outDir, side: "in" }), readProject: readMvProject, now: Date.now() });
            return json(res, 409, {
              error: `${sender.nickname || sender.fp.slice(0, 8)} is asking this machine to render this, and it will be a file on your disk when it is done. Read it, then accept again if you want to.`,
              reason: "not-seen",
              prompt: String(orderDoc.shot?.prompt || ""),
              describes: describeOrder(orderDoc, Date.now()),
              from: { fp: sender.fp, nickname: sender.nickname },
              speedUp: speedUp.why, minutes: minutes.why, overBudget: minutes.over,
              /* ⚠ THE PICTURES THEMSELVES, NOT A COUNT. They are the render's
               * reference conditioning — the model sees every one of them — so a
               * card that shows the prompt and says "2 pictures" hides the half
               * of the instruction that is hardest to describe in words. The
               * media type is read from the bytes here, never taken from the
               * sender: a type from the wire is how a picture becomes an SVG. */
              pictures: (orderDoc.files || []).map((f) => {
                const buf = Buffer.from(String(f.b64 || ""), "base64");
                const kind = pictureKind(buf);
                return {
                  role: f.role || "ref", bytes: buf.length, sha256: f.sha256,
                  dataUrl: kind ? `data:${MIME_FOR[kind]};base64,${buf.toString("base64")}` : null,
                };
              }),
            });
          }

          /* ⚠ FREE FIRST, AND THE READING IS THE MODULE'S. Accepting while the
           * card is busy means a friend waits on a take that is queued behind
           * a render nobody told them about. */
          const readings = await readWorkload({
            artStatus: async () => art.status(),
            jobsStatus: async () => ({ current: jobs.current ?? null, queue: jobs.queue ?? [] }),
            anyRunning: async () => plansRunningNow(),
            engineStatus: async () => engineDoor.status(),
          });
          const busy = machineBusy(readings);
          /* ⚠ `anyway` OVERRIDES A BUSY CARD OR THIS FRIEND'S MINUTES A DAY AND
           * NOTHING ELSE, and two of the busy readings are not overridable at
           * all: a PAUSED queue will accept work that never starts, and an
           * engine this machine cannot read is not a machine anybody can promise
           * a render on. Everything else in this branch — verification, the
           * role, the return address, the expiry — is a refusal and has no
           * override. Every overridable reason is listed in ONE refusal, so the
           * confirmation a person reads names everything `anyway` will walk
           * past — a yes to "busy" never silently spends minutes too. */
          if (busy.busy && ["art-paused", "engine-unreachable", "workload-unreachable"].includes(busy.reason)) {
            return json(res, 409, { error: busy.why, reason: busy.reason, busy: true, overridable: false });
          }
          const busyOverride = busy.busy ? { reason: busy.reason, why: busy.why } : null;
          const from = { fp: sender.fp, nickname: sender.nickname };
          /* Claim and price the scene in one orderbook writer turn. Until its
           * errand project exists, the claim carries its estimated minutes, so
           * concurrent image, H3 and scene accepts see the same reservation. */
          const landed = await book.landOrderRowChecked({ outDir, row: {
            id: orderDoc.id, at: orderDoc.at, from, slug: null, order: orderDoc.order,
            state: "claimed", returnTo: orderDoc.returnTo, landedAt: Date.now(),
          }, check: async (rows) => {
            const minutes = await collabLending.budgetCheck({ peer: sender, orderDoc,
              rows, readProject: readMvProject, now: Date.now() });
            const overrides = [...(busyOverride ? [busyOverride] : []),
              ...(minutes.over ? [{ reason: minutes.reason, why: minutes.why }] : [])];
            if (overrides.length && b.anyway !== true) return { refusal: {
              error: overrides.map((item) => item.why).join(" ")
                + " It can still be taken: on the Collab screen press “Yes, take the job” again and answer “Accept anyway” (a tool sends anyway: true)"
                + (busyOverride ? ", and your friend's scene waits its turn behind what is running" : "") + ".",
              reason: overrides[0].reason, busy: !!busyOverride, overridable: true, overrides,
            } };
            return { minutes, patch: { renderEstimatedMinutes: minutes.thisOne } };
          } });
          if (landed.decision.refusal) return json(res, 409, landed.decision.refusal);
          const minutes = landed.decision.minutes;
          let slug = null;
          let built = null;
          try {
            const created = await createMvProject(errandTitle(orderDoc, from), "mv");
            slug = created.slug;
            const staged = await stageOrderFiles({ orderDoc, assetsDir: mvAssetsDir(slug) });
            built = errandDoc({ orderDoc, from, staged, now: Date.now(), expect: collabLending.expectForOrder(orderDoc) });
            await updateMvProject(slug, (d) => ({ ...built, slug: d.slug, id: d.id, createdAt: d.createdAt }));
          } catch (err) {
            /* The claim goes back, so an honest retry is possible. */
            await book.releaseOrder({ outDir, id: orderDoc.id }).catch(() => {});
            throw err;
          }

          /* ⚠ THE PLAN IS PROPOSED THROUGH THE DOOR A PERSON USES, not through
           * a second code path of our own. One machine, one way of proposing a
           * plan; a peer's order gets no shortcut. */
          const proposed = await fetch(`http://127.0.0.1:${config.uiPort}/api/mv`, {
            method: "POST",
            headers: { "Content-Type": "application/json", "x-aiplay-actor": "agent:collab" },
            body: JSON.stringify({
              action: "plan_propose", slug,
              title: `Order ${orderDoc.id} from ${from.nickname || from.fp.slice(0, 8)}`,
              intent: "A friend asked this machine to render one scene. Nothing runs until it is approved here.",
              /* ⚠ THE ERRAND'S OWN SCENE, NOT THE OWNER'S. An errand project
               * has exactly one segment and it is called s1_0; naming the
               * owner's id here proposed an item for a scene this project does
               * not contain, so every order for anything but a first scene
               * would have failed at render time. */
              items: [orderPlanItem(orderDoc, slug, ERRAND_SEGMENT)],
            }),
          }).then((r) => r.json()).catch((e) => ({ error: String(e.message || e) }));

          const planId = proposed?.planId ?? proposed?.plan?.id ?? null;
          /* ⚠ A FAILED PROPOSE IS NOT A LANDED ORDER. The first version filed it
           * as landed anyway and told the person to go and approve a plan that
           * does not exist — and the double-spend guard then refused the retry
           * that would have fixed it. */
          if (proposed?.error || !planId) {
            await book.releaseOrder({ outDir, id: orderDoc.id }).catch(() => {});
            return json(res, 500, {
              error: `The project was made (${slug}) but the plan could not be proposed: ${proposed?.error || "the plan door (/api/mv/plan) answered without a plan id"}. Nothing will render. The order was not filed, so you can accept it again once that is fixed; delete ${slug} if you do.`,
              reason: "plan-not-proposed", slug,
            });
          }
          /* The claim becomes a landing. Not through `landOrderRow` — that one
           * refuses an id it has already seen, which is exactly what it is for
           * and exactly why the step after a claim cannot use it. */
          const row = await book.fillOrderRow({ outDir, id: orderDoc.id, patch: {
            slug, planId, state: "landed",
            expect: built.collab.expect, landedAt: Date.now(),
          } });

          /* ⚠ THE PLAN IS A CARD ON A PROJECT, NOT A PLACE OF ITS OWN. It is the
           * Plan card of the project this accept just made, so the sentence
           * names that project (lending.js planPlace, one place name for every
           * sentence here) and the page offers a button that opens it. */
          const title = errandTitle(orderDoc, from);
          const speedUp = collabLending.speedUpForOrder(orderDoc);
          return json(res, 200, {
            ok: true, slug, title, order: orderDoc.id, from, row, plan: planId,
            describes: describeOrder(orderDoc, Date.now()),
            speedUp: speedUp.why, minutes: minutes.why,
            note: `Accepted as the project “${title}” on this machine, with a plan that is PROPOSED. Nothing has rendered and nothing will until you approve that plan: ${collabLending.planPlace(title)} (the “Open its plan” button under “What you agreed to render” takes you there).`
              + (speedUp.why ? ` ⚠ ${speedUp.why}` : ""),
          });
        }

        /* ── SEND THE FINISHED TAKE HOME ────────────────────────────────────
         * The lender's side, after their own plan has run. */
        if (action === "send_back") {
          const row = await book.findOrder({ outDir, id: String(b.id || ""), side: "in" });
          if (!row) return json(res, 404, { error: `No order called ${b.id} was accepted here.`, reason: "no-such-order" });
          const doc = await readMvProject(row.slug).catch(() => null);
          if (!doc) return json(res, 404, { error: `The errand project ${row.slug} is gone.`, reason: "no-such-project" });
          const clip = (doc.clips || [])[0];
          const takes = clip?.takes || [];
          const take = takes[takes.length - 1];
          if (!take?.clip) {
            return json(res, 400, { error: `That errand has not rendered yet. Approve its plan — ${collabLending.planPlace(doc.title || row.slug)} — and let it finish.`, reason: "not-rendered", slug: row.slug });
          }
          const clipPath = path.join(CLIP_DIR, take.clip);
          const bytes = await readFile(clipPath).catch(() => null);
          if (!bytes) return json(res, 404, { error: `${take.clip} is not in the clips library any more.`, reason: "no-such-clip" });
          const probe = await probeClip(clipPath);
          const rows = await models.status().catch(() => []);
          /* ⚠ THE TAKE'S OWN ENGINE, NOT THE PROJECT'S MODE. `brief.videoEngine`
           * can be "hybrid", which resolves per scene — so reading it would
           * tell the owner a SETTING where the record is supposed to carry the
           * licence of the weights that actually made the pixels. */
          const ranOn = String(take.engine || doc.brief?.videoEngine || "h3");
          const engineId = ranOn === "ltx" ? "videoLtx" : "videoH3Turbo3";
          const cap = rows.find((r) => r.id === engineId) || null;
          const payload = makeReturn({
            orderId: row.id, segmentId: row.order.segmentId,
            result: { bytes, ext: path.extname(take.clip) || ".mp4" },
            probe: probe.error ? null : {
              frames: probe.frames, fps: probe.fps, width: probe.width, height: probe.height,
              seconds: probe.seconds, videoStreams: probe.videoStreams, audioStreams: probe.audioStreams,
            },
            record: {
              /* ⚠ THIS MACHINE'S OWN ANSWER ABOUT ITS OWN WEIGHTS. The owner
               * must not look it up: the model that made these pixels is on
               * THIS disk under THIS licence. */
              model: ranOn,
              outputRights: cap?.outputRights ?? { class: "unknown", why: "This Studio's catalogue has no rights row for the model it used." },
              engine: ranOn, steps: doc.brief?.videoSteps ?? null,
              seed: take.seed ?? null, ms: take.ms ?? null,
              actor: "agent:plan",
              /* Which step count this PC's speed-up file was made for — a
               * number, so the owner is told when it was not the ordered one. */
              turboSteps: collabLending.speedUpCheck({ engine: ranOn, steps: doc.brief?.videoSteps,
                refs: typeof take.refsSent === "boolean" ? take.refsSent : ranOn === "h3" && (take.refs || []).length > 0 }).madeFor,
            },
            now: Date.now(),
          });
          const peer = (await collabRoster.roster({ appData })).peers.find((x) => x.fp === row.returnTo?.fp);
          if (!peer) return json(res, 404, { error: `${row.returnTo?.fp} is not on your roster any more, so there is nowhere to send this.`, reason: "no-such-peer" });
          const meS = await collabIdentity({ appData });
          const { signPrivate } = await collabPrivateKeys({ appData });
          const blob = sealTo({
            payload: Buffer.from(JSON.stringify(payload), "utf8"),
            toSealPublicB64: peer.seal, toSignPublicB64: peer.sign,
            toFp: peer.fp, fromFp: meS.fp, signPrivate,
          });
          await mkdir(path.join(outDir, "out"), { recursive: true });
          const name = `return-${row.id}-to-${peer.fp.slice(0, 8)}.aiplay`;
          const outFile = path.join(outDir, "out", name);
          await writeFile(outFile, blob);
          await book.setOrderState({ outDir, id: row.id, side: "in", state: "rendered" });
          return json(res, 200, { ok: true, file: outFile, name, bytes: blob.length, to: { fp: peer.fp, nickname: peer.nickname } });
        }

        /* ── RECEIVE A FINISHED TAKE INTO QUARANTINE ────────────────────────
         * A write, so it has its own verb: `open` still describes and changes
         * nothing. Quarantine is a room, not the library. */
        if (action === "receive") {
          const asked = String(b.file || "");
          const file = path.isAbsolute(asked) ? asked : path.join(outDir, "in", path.basename(asked));
          const read = await readSealed(file);
          if (read.error) return json(res, read.status, { error: read.error, reason: read.reason });
          const blob = read.blob;
          const me = await collabIdentity({ appData });
          const { sealPrivate } = await collabPrivateKeys({ appData });
          const { peers } = await collabRoster.roster({ appData });
          let sender = null;
          const opened = openSealed({
            blob, me: me.fp, sealPrivate,
            senderSignPublicB64: (envelope) => {
              sender = peers.find((x) => x.fp === envelope.from) || null;
              if (!sender) { const e = new Error(`This take says it is from ${envelope.from}, who is not on your roster.`); e.reason = "unknown-sender"; throw e; }
              return sender.sign;
            },
          });
          /* ⚠ THE SAME GATE `accept` HAS, AND FOR A STRONGER REASON. A take is
           * only ever the answer to an order YOU sent, and sending one already
           * required this person to be verified and to hold a role. Without
           * this, anybody whose card you had merely added could make you write
           * their file to your disk — the one action here that writes bytes
           * from a stranger. */
          if (!sender.verified) {
            return json(res, 400, { error: `${sender.nickname || sender.fp} has not been verified, so nothing of theirs is written to this disk. Read the twelve words to each other first.`, reason: "not-verified" });
          }
          if (sender.role !== "lender" && sender.role !== "collaborator") {
            return json(res, 400, { error: `${sender.nickname || sender.fp} has no role here, so this machine never asked them to render anything and has nothing to receive from them.`, reason: "role" });
          }
          let packet = null;
          try { packet = JSON.parse(opened.payload.toString("utf8")); } catch {
            return json(res, 400, { error: "That bundle opened but what is inside it is not a packet.", reason: "bad-packet" });
          }
          if (packet?.kind === "job-return" && packet?.jobType === "video") {
            const videoReturn = readVideoReturn(packet).doc;
            const sent = await book.findOrder({ outDir, id: videoReturn.orderId, side: "out" });
            if (!sent || sent.jobType !== "video" || sent.to?.fp !== sender.fp || videoReturn.to !== me.fp) return json(res, 400, { error: "This video answers no job sent to this verified friend.", reason: "return-unknown-order" });
            const landed = await landVideoReturn({ outDir, payload: videoReturn,
              orderDoc: sent.videoJob, orderToFp: sent.to.fp, fromFp: sender.fp, toFp: me.fp, now: Date.now() });
            await book.reconcileVideoReturn({ outDir, id: sent.id,
              entry: { ok: landed.ok, reason: landed.reason, file: landed.file, kind: "video" },
              state: landed.adopted ? "adopted" : landed.ok ? "returned" : "refused", note: landed.why });
            return json(res, landed.ok ? 200 : 400, { ok: landed.ok, video: landed, reason: landed.reason,
              note: landed.ok ? "The MP4 passed the signed-order and independent decode checks. Review it in quarantine before keeping it."
                : `${landed.why} The MP4 remains in video quarantine for review or deletion.` });
          }
          if (packet?.kind === "job-return" && packet?.jobType === "image") {
            const imageReturn = readImageReturn(packet).doc;
            const imageOrderRow = await book.findOrder({ outDir, id: imageReturn.orderId, side: "out" });
            if (!imageOrderRow || imageOrderRow.jobType !== "image") return json(res, 400, { error: "This image answers no image job this Studio sent. Nothing was written.", reason: "return-unknown-order" });
            if (imageOrderRow.to?.fp !== sender.fp) return json(res, 400, { error: "This image came from a different friend than the one asked to render it. Nothing was written.", reason: "return-not-my-order" });
            const landedImage = await landImageReturn({ outDir, payload: imageReturn,
              orderDoc: imageOrderRow.imageJob, orderToFp: imageOrderRow.to.fp,
              fromFp: sender.fp, toFp: me.fp, now: Date.now() });
            await book.reconcileImageReturn({ outDir, id: imageOrderRow.id,
              entry: { ok: landedImage.ok, reason: landedImage.reason, file: landedImage.file, kind: "image" },
              state: landedImage.adopted ? "adopted" : landedImage.ok ? "returned" : "refused",
              note: landedImage.why });
            return json(res, landedImage.ok ? 200 : 400, { ok: landedImage.ok, image: landedImage,
              reason: landedImage.reason,
              note: landedImage.ok ? "The PNG passed the signed-order and independent decode checks. It is in quarantine until you review and keep it."
                : `${landedImage.why} The PNG remains in image quarantine for review or deletion.` });
          }
          /* ⚠ AND IT MUST ANSWER AN ORDER THIS MACHINE ACTUALLY SENT — to THEM.
           * A return naming somebody else's order used to be able to flip that
           * order's state, and a return naming no order at all was still
           * written to disk before anything was checked. */
          const orderRow = await book.findOrder({ outDir, id: String(packet.orderId || ""), side: "out" });
          if (!orderRow) {
            return json(res, 400, { error: `This take answers order ${packet.orderId || "(none)"}, which is not one this machine sent. Nothing was written.`, reason: "return-unknown-order" });
          }
          if (String(orderRow.to?.fp || "").toLowerCase() !== String(sender.fp).toLowerCase()) {
            return json(res, 400, { error: `Order ${orderRow.id} went to ${orderRow.to?.nickname || orderRow.to?.fp}, and this take came from ${sender.nickname || sender.fp}. Nothing was written.`, reason: "return-not-my-order" });
          }
          const landed = await landReturn({ outDir, payload: packet, fromFp: sender.fp, orderRow, now: Date.now(), probe: probeClip });
          if (orderRow) {
            await book.noteReturn({ outDir, id: orderRow.id, entry: { ok: landed.ok, reason: landed.reason, file: landed.file } });
            await book.setOrderState({ outDir, id: orderRow.id, state: landed.ok ? "returned" : "refused", note: landed.why });
          }
          const landedNotes = Array.isArray(landed.notes) ? landed.notes : [];
          return json(res, landed.ok ? 200 : 400, {
            ok: landed.ok, take: landed, reason: landed.reason,
            note: (landed.ok
              ? "In quarantine. It has been measured here and it matches the order. Nothing is in your film yet — adopting it is a separate press."
              : `${landed.why} It waits under “Finished scenes waiting for you”: watch it there if this browser can play it, and keep it anyway if it is what you wanted.`)
              + (landedNotes.length ? ` ${landedNotes.join(" ")}` : ""),
          });
        }

        if (action === "image_review_return") {
          const fromFp = String(b.from || ""), file = String(b.file || "");
          const picture = await imageQuarantinePicture({ outDir, fromFp, file });
          return json(res, 200, { ok: true, from: fromFp, file, sha256: picture.row.sha256,
            mime: "image/png", b64: picture.bytes.toString("base64") });
        }

        if (action === "video_review_return") {
          const fromFp = String(b.from || ""), file = String(b.file || "");
          const clip = await reviewVideoReturn({ outDir, fromFp, file });
          return json(res, 200, { ok: true, from: fromFp, file, sha256: clip.row.sha256,
            bytes: clip.bytes.length, measured: clip.row.measured, prompt: clip.row.prompt,
            record: clip.row.record, path: path.join(outDir, "video-quarantine", fromFp, file),
            reviewReceipt: clip.receipt,
            note: "Checked local MP4 for review; its receipt is bound to these exact bytes. No adoption occurred." });
        }

        if (action === "image_adopt") {
          const fromFp = String(b.from || ""), file = String(b.file || "");
          const kept = await adoptImageReturn({ outDir, imageDir: IMAGE_DIR, fromFp, file, now: Date.now(),
            allowAlreadyAdopted: true,
            persistMetadata: async ({ name, metadata }) => {
              await saveImageStore({ strict: true, mutate: () => {
                const previous = imageMeta.get(name);
                imageMeta.set(name, metadata);
                return () => {
                  if (previous) imageMeta.set(name, previous);
                  else imageMeta.delete(name);
                };
              } });
            },
          });
          if (!kept.replay) provNote("library", { actor: prov.actorFrom(req), type: "import", asset: `images/${kept.name}`,
            data: { source: "peer-image", peer: fromFp, orderId: kept.row.orderId,
              model: kept.metadata.model, modelVersion: kept.metadata.modelVersion,
              modelSha256: kept.metadata.modelSha256, outputRights: kept.metadata.outputRights,
              seed: kept.metadata.seed },
          });
          await book.reconcileImageReturn({ outDir, id: kept.row.orderId,
            entry: { ok: true, reason: kept.row.reason, file: kept.name, kind: "image" }, state: "adopted" });
          return json(res, 200, { ok: true, name: kept.name, metadata: kept.metadata, replay: kept.replay,
            note: "Added the reviewed PNG to this Studio's Images library with the lender's model and rights record." });
        }
        if (action === "image_drop") {
          const dropped = await dropImageReturn({ outDir, fromFp: String(b.from || ""), file: String(b.file || "") });
          return json(res, 200, { ok: true, ...dropped });
        }

        if (action === "video_adopt") {
          const kept = await adoptVideoReturn({ outDir, clipDir: CLIP_DIR,
            fromFp: String(b.from || ""), file: String(b.file || ""), reviewReceipt: String(b.reviewReceipt || ""), now: Date.now(),
            persistMetadata: async ({ name, metadata }) => { clipMeta.set(name, metadata); saveClipStore(); },
          });
          if (!kept.replay) provNote("library", { actor: prov.actorFrom(req), type: "import",
            asset: `clips/${kept.name}`, data: { source: "peer-video", peer: kept.row.from,
              orderId: kept.row.orderId, model: kept.metadata.model, modelVersion: kept.metadata.modelVersion,
              modelSha256: kept.metadata.modelSha256, outputRights: kept.metadata.outputRights,
              seed: kept.metadata.seed } });
          await book.reconcileVideoReturn({ outDir, id: kept.row.orderId,
            entry: { ok: true, reason: null, file: kept.name, kind: "video" }, state: "adopted" });
          return json(res, 200, { ok: true, name: kept.name, metadata: kept.metadata,
            replay: kept.replay, note: "Added the reviewed MP4 to the Clips library with its peer provenance." });
        }
        if (action === "video_drop") {
          const dropped = await dropVideoReturn({ outDir, fromFp: String(b.from || ""), file: String(b.file || "") });
          return json(res, 200, { ok: true, ...dropped });
        }

        /* ── ADOPT ──────────────────────────────────────────────────────────
         * The press that puts somebody else's render into your project, as a
         * take NOBODY HAS PICKED, with their model and their licence on it. */
        if (action === "adopt") {
          const got = await adoptReturn({
            outDir, clipDir: CLIP_DIR, fromFp: String(b.from || ""),
            file: String(b.file || ""), force: b.anyway === true, now: Date.now(),
          });
          const orderRow = await book.findOrder({ outDir, id: got.row.orderId, side: "out" });
          const notes = Array.isArray(got.row.notes) ? got.row.notes : [];
          const tail = notes.length ? ` ${notes.join(" ")}` : "";
          if (!orderRow?.slug) {
            return json(res, 200, { ok: true, ...got, notes, note: `Adopted into the clips library. The order it answers names no project on this machine, so it was not filed onto a scene.${tail}` });
          }
          /* ⚠ THE SCENE THE OWNER ORDERED, NOT THE ONE THE LENDER NAMED. The
           * return's `segmentId` is a string from somebody else's machine; the
           * order row is this machine's own record of what it asked for.
           *
           * ⚠ AND A SCENE NEVER RENDERED HERE IS STILL A SCENE. Clip rows are
           * made by a first render, so this used to file only onto scenes this
           * machine had rendered — which, for a borrower with no card, is none
           * of them — and then said the scene did not exist. lending.js makes
           * the row the way generate.js does, and still picks nothing. */
          const wanted = orderRow.order?.segmentId || got.row.segmentId;
          let filedAs = { filed: false, created: false };
          await updateMvProject(orderRow.slug, (d) => {
            filedAs = collabLending.fileTakeOnScene(d, wanted, got.take);
            return d;
          });
          const filed = filedAs.filed;
          /* ⚠ THE LEDGER LINE IS WRITTEN HERE, ONCE, BY THE DOOR. quarantine.js
           * builds the event and does not append it: one writer on a hash
           * chain. */
          await prov.append({ dir: path.dirname(mvAssetsDir(orderRow.slug)) }, {
            asset: `mv/${orderRow.slug}`, ...got.event,
          }).catch(() => {});
          await book.setOrderState({ outDir, id: orderRow.id, state: "adopted" });
          /* ⚠ AND IT SAYS SO ONLY IF IT DID. The first version reported the
           * scene it MEANT to file onto whether or not that scene existed, so a
           * take that landed nowhere read as filed. */
          return json(res, 200, {
            ok: true, ...got, slug: orderRow.slug, filed, created: filedAs.created, segmentId: wanted, notes,
            note: (filed
              ? (filedAs.created
                ? `Filed onto ${wanted} in ${orderRow.slug} as a take nobody has picked. Nothing was ever rendered for that scene here, so nothing plays there until you choose it: ${collabLending.pickPlace()} on that scene.`
                : `Filed onto ${wanted} in ${orderRow.slug} as a take nobody has picked. The scene keeps whatever it was using until you choose this one (${collabLending.pickPlace()}).`)
              : `Adopted into the clips library as ${got.take.clip}, but ${orderRow.slug} has no scene called ${wanted} any more, so it was not filed onto one. The clip is yours; put it where you want it.`)
              + tail,
          });
        }
        if (action === "drop") {
          return json(res, 200, { ok: true, ...(await dropReturn({ outDir, fromFp: String(b.from || ""), file: String(b.file || "") })) });
        }

        if (action === "credit") {
          /* ⚠ FOLDED FROM THE LEDGER, NEVER FROM THE DOCUMENT. A project file
           * is edited by whoever opens it; the ledger is hash-chained and its
           * actor is stamped at the door each event came through, so no caller
           * can write itself into a credit list. That is the whole reason this
           * reads events rather than a `contributors` field. */
          const slugC = String(b.slug || "");
          if (!slugC || slugC.includes("..") || slugC.includes("/") || slugC.includes("\\")) {
            return json(res, 400, { error: `${JSON.stringify(slugC)} is not a project name.`, reason: "bad-slug" });
          }
          if (slugC.length > 64) {
            return json(res, 400, { error: "That is not a project name — it is far too long.", reason: "bad-slug" });
          }
          const dir = path.dirname(mvAssetsDir(slugC));
          /* ⚠ A PROJECT NOBODY HAS TOUCHED AND A PROJECT THAT DOES NOT EXIST
           * MUST NOT READ THE SAME. Without this, a typo answered 200 with a
           * confident empty credit list, which reads as "nobody contributed". */
          const ledger = path.join(dir, "provenance.jsonl");
          if (!(await stat(ledger).catch(() => null))) {
            return json(res, 404, { error: `No project called ${slugC} has a ledger here, so there is nothing to credit. Check the name.`, reason: "no-such-project" });
          }
          /* The limit is a stop, not a policy: this parses every line on a
           * single-threaded server, measured at roughly 300 ms per hundred
           * thousand lines, and a loop on this door would stall every other
           * route. */
          const { events, corrupt } = await prov.read({ dir, limit: 200_000 });
          /* ⚠ THE CHAIN IS CHECKED AND THE ANSWER IS PRINTED. A hash chain over
           * a local file proves only that no line was altered in place — anyone
           * who can write the file can rewrite the chain — so its value is that
           * tampering cannot be SILENT. Returning the credit list without the
           * verdict spends that value: a ledger with a hand-inserted `user`
           * line answered `ok: true` beside a note asserting integrity, while
           * this module's own verifier said the chain broke at line 100. */
          const chain = await prov.verify({ dir }).catch(() => ({ ok: null, why: "the chain could not be checked" }));
          /* ⚠ NOT `.catch(() => ({ peers: [] }))`. The roster refuses rather
           * than emptying itself precisely so a transient read failure cannot
           * look like having no friends, and catching that refusal here puts
           * the behaviour back. It is only nicknames on this path, but the next
           * person to copy the line will copy it into a write. */
          const { peers: known } = await collabRoster.roster({ appData });
          const names = Object.fromEntries(known.map((x) => [x.fp, x.nickname]));
          const rollup = creditRollup(events, { names });
          const out = creditLines(rollup);
          if (corrupt || chain.ok === false) {
            out.lines.unshift(`⚠ This ledger is not intact${chain.ok === false ? ` — its chain breaks at line ${chain.brokenAt}` : ""}${corrupt ? `, and ${corrupt} line${corrupt === 1 ? "" : "s"} could not be read` : ""}. Read what follows as a report of what is on disk, not as a record of what happened.`);
          }
          return json(res, 200, { ok: true, slug: slugC, corrupt: corrupt || 0, chain: { ok: chain.ok ?? null, brokenAt: chain.brokenAt ?? null }, ...rollup, ...out });
        }
        if (action === "roster") {
          const { peers } = await collabRoster.roster({ appData });
          /* ⚠ THE AGE SENTENCE IS WRITTEN ONCE, HERE, AND NOT ON THE PAGE. The
           * page had its own copy of that sum and they disagreed on the case
           * that matters: a card stamped in the future read "just now" there
           * and printed nothing in the module. A card is a message and not a
           * window, and the sentence that says so may not have two authors. */
          const now = Date.now();
          /* WHAT EACH LENDING FRIEND HAS USED OF THIS CARD TODAY, counted the
           * way accept counts it (lending.js lentToday) and said in one
           * sentence written there — so the Friends row and collab_roster show
           * the number behind "Minutes of my card per day" without a refused
           * accept being the only place it appears. */
          const lends = (x) => x.role === "lender" || x.role === "collaborator";
          const lendRows = peers.some(lends) ? await book.listOrders({ outDir, side: "in" }).catch(() => []) : [];
          const usedToday = await Promise.all(peers.map(async (x) => {
            if (!lends(x)) return null;
            const used = await collabLending.lentToday({ rows: lendRows, readProject: readMvProject, fp: x.fp, now });
            return { ...used, said: collabLending.usedSentence(used) };
          }));
          return json(res, 200, {
            ok: true,
            /* ⚠ TWO DIFFERENT SETS OF TWELVE WORDS, AND ONLY ONE WAS EVER ON
             * SCREEN. `collabWords(me.fp)` is what THEY read back to you;
             * this is what YOU read to them, and the page had it only in a
             * one-shot note that the next repaint erased — leaving the button
             * that says "I read the words and they matched" sitting on a row
             * with no words anywhere near it. Derived from the fingerprint the
             * roster already returns, so nothing new leaves this machine. */
            peers: peers.map((x, i) => ({
              ...x,
              words: collabWords(x.fp),
              ...(x.resources ? { resourcesSaid: ageOf(x.resources.at, now) } : {}),
              ...(usedToday[i] ? { usedToday: usedToday[i] } : {}),
            })),
          });
        }
        if (action === "add_peer") {
          const card = readKeyCard(String(b.card || ""));
          const peer = await collabRoster.addPeer({ appData, card });
          return json(res, 200, { ok: true, peer, words: collabWords(peer.fp) });
        }
        if (action === "verify_peer") {
          /* A PERSON pressing this after hearing the words. The route records
           * what they said; it cannot hear anything itself, and the tool that
           * would let an agent say it does not exist. */
          const peer = await collabRoster.markVerified({ appData, fp: String(b.fp || ""), verified: b.verified !== false });
          return json(res, 200, { ok: true, peer });
        }
        if (action === "set_role") {
          const peer = await collabRoster.setRole({ appData, fp: String(b.fp || ""), role: String(b.role || "") });
          return json(res, 200, { ok: true, peer });
        }
        if (action === "set_lend_minutes") {
          const peer = await collabRoster.setLendMinutes({ appData, fp: String(b.fp || ""), minutesPerDay: Number(b.minutesPerDay) });
          return json(res, 200, { ok: true, peer });
        }
        if (action === "remove_peer") {
          await collabRoster.removePeer({ appData, fp: String(b.fp || "") });
          return json(res, 200, { ok: true, removed: String(b.fp || "") });
        }
        if (action === "pack" || action === "preview") {
          let frozen = null;
          if (action === "pack" && b.previewId) {
            if (Object.keys(b).some((key) => !["action", "previewId"].includes(key))) return json(res, 400, { error: "Pack a frozen preview with only action and previewId; changed choices need a new preview.", reason: "preview-changed" });
            frozen = collabPreviews.take(b.previewId);
            b.kind = frozen.payload.kind; b.to = frozen.peer.fp;
          }
          const kind = String(b.kind || "");
          if (!["shot", "project", "resources", "order", "video-recipe", "image-job", "video-job", "job-order"].includes(kind)) {
            return json(res, 400, { error: "Unknown Collab package kind.", reason: "kind" });
          }
          const { peers } = await collabRoster.roster({ appData });
          const peer = peers.find((x) => x.fp === String(b.to || ""));
          if (!peer) return json(res, 404, { error: `${b.to} is not on the roster.`, reason: "no-such-peer" });
          if (!peer.verified) {
            return json(res, 400, {
              error: `${peer.nickname || peer.fp} has not been verified: read the twelve words to them and mark it before sending them anything.`,
              reason: "not-verified",
            });
          }
          /* ⚠ THE ROLE DECIDES WHAT LEAVES, and it is checked HERE rather than
           * trusted from the caller, because the whole point of the two roles
           * is that a lender never receives the script. A collaborator may
           * have either; a lender may have only a shot. */
          if (kind === "project" && peer.role !== "collaborator") {
            return json(res, 400, {
              error: `${peer.nickname || peer.fp} is a ${peer.role}, and a whole project only goes to a collaborator. A lender receives one scene at a time.`,
              reason: "role",
            });
          }
          /* ⚠ A RESOURCE CARD IS THE ONE THING A PEER WITH NO ROLE MAY HAVE,
           * and that is deliberate rather than an oversight in the role check.
           * Saying "here is what my machine can do" is how two people DECIDE
           * whether to make each other lenders; requiring the role first makes
           * the decision depend on its own outcome. It still requires
           * verification, checked above: you do not advertise to a stranger. */
          /* ⚠ MEMBERSHIP, NOT `=== "none"`. Testing for one spelling of the
           * absence fails open on every other: a row carrying `undefined`,
           * `"None"` or `"admin"` — a hand-edited or migrated peers.json — was
           * handed a scene. This is the same shape the roster's own header
           * congratulates itself for having removed from `markVerified`. */
          if (peer.role !== "lender" && peer.role !== "collaborator" && kind !== "resources") {
            return json(res, 400, { error: `${peer.nickname || peer.fp} has no role yet — make them a lender or a collaborator first. You can send them what this Studio can do without giving them a role.`, reason: "role" });
          }
          /* ONE SEALER FOR ALL THREE KINDS. It was written twice — once for a
           * project or a scene and once for a resource card — so a change to
           * the sealing path had two places to be made and only one of them
           * carried the note about why `sealTo` is given both of a peer's
           * keys. */
          const sealFor = async (payload, name) => {
            const meS = await collabIdentity({ appData });
            const { signPrivate } = await collabPrivateKeys({ appData });
            /* EVERY PACKET SAYS WHICH BUILD MADE IT, in one place rather than in
             * each packet builder: a caption for the person who receives it, so
             * "their Studio is older than mine" is a thing you can read instead
             * of guess. It is not what decides whether the file opens — that is
             * the packet's own `v`, checked by speaks() on the other side. */
            const blob = sealTo({
              payload: Buffer.from(JSON.stringify({ ...payload, by: payload.by || collabStamp() }), "utf8"),
              /* BOTH of their public keys: sealTo checks that the two hash to
               * the fingerprint we say we are sealing to, so a roster row
               * carrying a friend's fingerprint beside somebody else's sealing
               * key is refused here rather than encrypted to. */
              toSealPublicB64: peer.seal, toSignPublicB64: peer.sign,
              toFp: peer.fp, fromFp: meS.fp, signPrivate,
            });
            await mkdir(path.join(outDir, "out"), { recursive: true });
            const file = path.join(outDir, "out", name);
            await writeFile(file, blob);
            return { file, name, bytes: blob.length };
          };

          const previewFor = (payload, name, { slug = null, document = null, describes, note = null } = {}) => json(res, 200,
            collabPreviews.create({ payload: { ...payload, by: collabStamp() }, peer, name, slug, document, describes, note }));
          if (frozen) {
            await assertPreviewFresh(frozen, { peer, readProject: readMvProject, assetsDir: mvAssetsDir,
              readAsset: (directory, file) => readFile(path.join(directory, file)) });
            const packet = frozen.payload;
            const wrote = await sealFor(packet, frozen.name);
            if (packet.kind === "order") await book.rememberOrder({ outDir, row: {
              id: packet.id, at: packet.at, expires: packet.expires,
              to: { fp: peer.fp, nickname: peer.nickname, role: peer.role },
              slug: frozen.slug, order: packet.order, file: wrote.file,
              /* The renderer's own frame count for this order (H3's 17k+5 grid,
               * LTX's 8k+1), and whether lip-sync stays home — see lending.js. */
              expect: collabLending.expectForOrder(packet), songUnder: packet.shot.songUnder ?? null,
            } });
            if (packet.kind === "job-order" && packet.jobType === "image") await book.rememberOrder({ outDir, row: {
              id: packet.id, at: packet.at, expires: packet.expires,
              to: { fp: peer.fp, nickname: peer.nickname, role: peer.role },
              jobType: "image", imageJob: compactImageJob(packet), file: wrote.file,
            } });
            if (packet.kind === "job-order" && packet.jobType === "video") await book.rememberOrder({ outDir, row: {
              id: packet.id, at: packet.at, expires: packet.expires,
              to: { fp: peer.fp, nickname: peer.nickname, role: peer.role },
              jobType: "video", videoJob: compactVideoJob(packet), file: wrote.file,
            } });
            return json(res, 200, { ok: true, ...wrote, kind, previewId: b.previewId,
              ...(kind === "order" || kind === "job-order" ? { order: packet.id } : {}),
              to: { fp: peer.fp, nickname: peer.nickname, role: peer.role }, describes: frozen.describes,
              note: "Packed exactly the reviewed snapshot. Send this file using your usual file-sharing method." });
          }

          if (kind === "image-job") {
            if (action !== "preview") return json(res, 400, { error: "Preview the exact image request before preparing it.", reason: "preview-required" });
            const image = b.image;
            if (!image || typeof image !== "object" || Array.isArray(image)) return json(res, 400, { error: "Choose the image prompt and canvas first.", reason: "image" });
            if (hasWildcards(String(image.prompt || ""))) return json(res, 400, { error: "Resolve this dynamic prompt into the exact text you want your friend to render before previewing it.", reason: "prompt-not-frozen" });
            const allowed = ["prompt", "width", "height", "seed", "refs", "negative", "steps", "cfg", "sampler", "scheduler", "count", "refSizing", "draft", "transparent", "private", "persona"];
            if (Object.keys(image).some((key) => !allowed.includes(key))) return json(res, 400, { error: "This image job contains settings the receiving Studio cannot reproduce.", reason: "settings-incompatible" });
            for (const [key, wanted] of Object.entries({ negative: "", steps: 25, cfg: 1, sampler: "euler", scheduler: "simple", count: 1, refSizing: "custom", draft: false, transparent: false, private: false, persona: "" })) {
              if (image[key] !== undefined && image[key] !== wanted) return json(res, 400, { error: `${key} must be ${JSON.stringify(wanted)} for a friend's Qwen base image job.`, reason: "settings-incompatible" });
            }
            const names = image.refs === undefined ? [] : image.refs;
            if (!Array.isArray(names) || names.length > IMAGE_JOB_REF_CAP) return json(res, 400, { error: `Choose up to ${IMAGE_JOB_REF_CAP} reference pictures.`, reason: "references-count" });
            const references = [];
            const safetyContext = [];
            for (const picked of names) {
              const name = String(picked || "");
              if (!name || name !== path.basename(name) || !/^[a-zA-Z0-9_.-]{1,120}\.(png|jpe?g|webp)$/i.test(name)) return json(res, 400, { error: "An image reference must be a filename from this Studio's image shelf or upload door.", reason: "bad-reference" });
              let source = null;
              for (const dir of [config.inputDir, IMAGE_DIR, COVER_DIR]) {
                const candidate = path.join(dir, name);
                const st = await stat(candidate).catch(() => null);
                if (st?.isFile()) { source = candidate; break; }
              }
              if (!source) return json(res, 404, { error: `${name} is no longer available on this Studio. Pick the reference again.`, reason: "reference-missing" });
              const st = await stat(source);
              if (st.size < 1 || st.size > IMAGE_JOB_REF_BYTES_CAP) return json(res, 400, { error: `${name} exceeds the 8 MiB per-reference limit.`, reason: "reference-too-large" });
              const data = await readFile(source);
              const mime = data.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])) ? "image/png"
                : data[0] === 255 && data[1] === 216 && data[2] === 255 ? "image/jpeg"
                  : data.toString("ascii", 0, 4) === "RIFF" && data.toString("ascii", 8, 12) === "WEBP" ? "image/webp" : null;
              if (!mime) return json(res, 400, { error: `${name} is not a PNG, JPEG or WebP picture.`, reason: "reference-type" });
              const ancestry = lineage([name]);
              safetyContext.push(...ancestry.texts);
              references.push({ data, mime, safety: {
                minor: ancestry.flags.some((flag) => flag?.minor === true),
                sexual: ancestry.flags.some((flag) => flag?.sexual === true),
              } });
            }
            const meI = await collabIdentity({ appData });
            const orderI = makeImageJob({
              prompt: typeof image.prompt === "string" ? expand(image.prompt.trim()).prompt : image.prompt,
              seed: image.seed === undefined ? Math.floor(Math.random() * 4294967296) : image.seed,
              width: image.width, height: image.height, references,
              returnTo: { fp: meI.fp, nickname: String(b.nickname || "").slice(0, 40) },
              safetyContext, now: Date.now(),
            });
            return previewFor(orderI, `image-${orderI.id}-to-${peer.fp.slice(0, 8)}.aiplay`, {
              describes: describeImageJob(orderI),
              note: "One Qwen base image with these exact settings and included references. The friend must review and explicitly accept; preparing does not transmit or render.",
            });
          }
          if (kind === "video-job") {
            if (action !== "preview") return json(res, 400, { error: "Preview the exact video request before preparing it.", reason: "preview-required" });
            const video = b.video;
            if (!video || typeof video !== "object" || Array.isArray(video)) return json(res, 400, { error: "Choose the video prompt and settings first.", reason: "video" });
            const allowed = ["engine", "prompt", "width", "height", "seconds", "steps", "guidance", "negative", "keepAudio", "seed", "sparse", "attention", "blockCache", "bridge", "bridgeAlpha", "guideStrength", "refImages", "refAudios", "audioTrack", "fromCover", "toCover", "fromUpload", "toUpload", "midUploads", "persona", "loop", "loras", "models", "sourceVideo"];
            if (Object.keys(video).some((key) => !allowed.includes(key))) return json(res, 400, { error: "This video request has settings the friend job cannot reproduce.", reason: "settings-incompatible" });
            for (const key of ["refImages", "refAudios", "midUploads", "loras"]) if (video[key] !== undefined && (!Array.isArray(video[key]) || video[key].length)) return json(res, 400, { error: `${key} cannot travel in this text-to-video job.`, reason: "references-unsupported" });
            for (const key of ["audioTrack", "fromCover", "toCover", "fromUpload", "toUpload", "persona", "sourceVideo", "models"]) if (video[key]) return json(res, 400, { error: `${key} cannot travel in this text-to-video job.`, reason: "references-unsupported" });
            if (video.loop || video.engine !== "h3" || video.steps !== 20 || video.guidance !== 1 || video.negative !== "" || video.sparse !== "off" || !["ck", "pytorch"].includes(video.attention) || video.blockCache !== false || video.bridge !== "off" || video.bridgeAlpha !== 0 || video.guideStrength !== 0.7) return json(res, 400, { error: "This base-only friend job needs H3 at 20 steps, default guidance 1, CK or PyTorch attention, and no negative prompt, sparse attention, block cache, bridge or guide. Clear unsupported settings before preview.", reason: "settings-incompatible" });
            /* A saved bridge can affect the normal Video button even when its
             * render request omits a bridge field. Refuse it at this boundary. */
            if (config.video.engines.h3?.bridge && config.video.engines.h3.bridge !== "off") return json(res, 409, { error: "The saved H3 conditioning bridge is enabled. Turn it off before asking a friend for the same text-to-video clip.", reason: "settings-incompatible" });
            if (config.video.engines.h3?.blockCache === true) return json(res, 409, { error: "The saved H3 block cache is enabled. Turn it off before asking for a base-only friend clip.", reason: "settings-incompatible" });
            const meV = await collabIdentity({ appData });
            const orderV = makeVideoJob({ prompt: video.prompt, seed: video.seed === undefined ? Math.floor(Math.random() * 4294967296) : video.seed,
              width: video.width, height: video.height, seconds: video.seconds, steps: video.steps,
              guidance: video.guidance, keepAudio: video.keepAudio, attention: video.attention,
              returnTo: { fp: meV.fp, nickname: String(b.nickname || "").slice(0, 40) }, now: Date.now() });
            return previewFor(orderV, `video-${orderV.id}-to-${peer.fp.slice(0, 8)}.aiplay`, {
              describes: describeVideoJob(orderV), note: "Exact H3 text-to-video settings are frozen for this friend. They must review, accept and separately render. No file is sent automatically." });
          }
          if (kind === "video-recipe") {
            if (action !== "preview") return json(res,400,{error:"Preview this recipe before preparing it.",reason:"preview-required"});
            const recipe=makeVideoRecipe(b.video);
            return previewFor(recipe, `${recipe.id}-to-${peer.fp.slice(0,8)}.aiplay`, {
              describes:describeVideoRecipe(recipe),
              note:"Text-only recipe. Uses the receiver's default models with custom LoRAs and conditioning bridge off. Review before rendering. Return tracking is not included."
            });
          }
          if (kind === "resources") {
            /* ⚠ `gpuStatus()` ANSWERS FROM A CACHE a background nvidia-smi
             * fills, so the first call after a restart is null on a machine
             * with a perfectly good card — and a card that says "no card" is a
             * lie told to a friend deciding whether to ask. One short wait
             * rather than a wrong answer. */
            let gpu = gpuStatus();
            if (!gpu) { await new Promise((r) => setTimeout(r, 1500)); gpu = gpuStatus(); }
            const card = resourceCard({
              rows: await models.status().catch(() => []),
              gpu, ram: ramStatus(), note: String(b.note || ""), at: Date.now(),
            });
            if (action === "preview") return previewFor(card, `resources-to-${peer.fp.slice(0, 8)}.aiplay`, { describes: describeResources(card, Date.now()) });
            const wrote = await sealFor(card, `resources-to-${peer.fp.slice(0, 8)}.aiplay`);
            return json(res, 200, {
              ok: true, ...wrote, kind,
              to: { fp: peer.fp, nickname: peer.nickname, role: peer.role },
              describes: describeResources(card, Date.now()),
            });
          }

          /* ── AN ORDER: one scene, four words, and the pictures it names ───
           *
           * ⚠ IT IS BUILT ON A SHOT PACKET RATHER THAN BESIDE ONE. packet.js is
           * where the decision about what may leave this machine lives — the
           * prompt is composed here so the lender's style bible cannot reach
           * it, the script and the song and the other scenes stay behind — and
           * an order that assembled its own payload would be that decision
           * made twice, in two places, by two people. */
          if (kind === "order") {
            const slugO = String(b.slug || "");
            if (!slugO || slugO.includes("..") || slugO.includes("/") || slugO.includes("\\")) {
              return json(res, 400, { error: `${JSON.stringify(slugO)} is not a project name.`, reason: "bad-slug" });
            }
            const docO = await readMvProject(slugO).catch(() => null);
            if (!docO) return json(res, 404, { error: `No such project: ${slugO}`, reason: "no-such-project" });
            const assetsO = mvAssetsDir(slugO);
            const shotO = await shotPacket({ doc: docO, segmentId: String(b.segmentId || ""), assetsDir: assetsO });
            /* The pictures the packet names, as bytes. Nothing else travels. */
            const filesO = [];
            for (const r of new Map([...(shotO.refs || []), ...(shotO.guides || [])].map((row) => [row.file, row])).values()) {
              if (!r.file || path.basename(r.file) !== r.file || /[\\/]/.test(r.file)) return json(res, 400, { error: "The scene contains an invalid asset filename. Fix it before previewing or packing.", reason: "bad-asset" });
              const raw = await readFile(path.join(assetsO, r.file)).catch(() => null);
              if (!raw) return json(res, 404, { error: `${r.file} is named by that scene and is not in the project's assets. Render its sheet first.`, reason: "file-missing" });
              filesO.push({ file: r.file, b64: raw.toString("base64") });
            }
            const meO = await collabIdentity({ appData });
            const orderDoc = makeOrder({
              shot: shotO, files: filesO,
              /* THE MINORS RULE, with the words behind each <Picture n>: the
               * named rows' own descriptions, which stay on this machine. What
               * each picture was made as also travels, wordless, on its row. */
              safetyContext: mvRowWords(docO, (shotO.refs || []).map((r) => r.assetName || r.name)),
              order: {
                segmentId: shotO.segmentId,
                /* The defaults are the SCENE's own, so an order with nothing
                 * typed into it asks for what this machine would have made. */
                seed: Number.isInteger(b.seed) ? b.seed : Math.floor(Math.random() * 4294967296),
                steps: Number.isInteger(b.steps) ? b.steps
                  : Number.isInteger(shotO.steps) ? shotO.steps : (docO.brief?.videoSteps ?? 8),
                engineMode: String(b.engineMode || shotO.engineMode || "hybrid"),
              },
              returnTo: { fp: meO.fp, nickname: String(b.nickname || "") },
              expiresInHours: Number(b.expiresInHours) || 48,
              now: Date.now(),
            });
            if (action === "preview") return previewFor(orderDoc, `order-${orderDoc.id}-to-${peer.fp.slice(0, 8)}.aiplay`, {
              slug: slugO, document: docO, describes: describeOrder(orderDoc, Date.now()),
            });
            const wroteO = await sealFor(orderDoc, `order-${orderDoc.id}-to-${peer.fp.slice(0, 8)}.aiplay`);
            await book.rememberOrder({ outDir, row: {
              id: orderDoc.id, at: orderDoc.at, expires: orderDoc.expires,
              to: { fp: peer.fp, nickname: peer.nickname, role: peer.role },
              slug: slugO, order: orderDoc.order, file: wroteO.file,
              expect: collabLending.expectForOrder(orderDoc), songUnder: shotO.songUnder ?? null,
            } });
            return json(res, 200, {
              ok: true, ...wroteO, kind, order: orderDoc.id,
              to: { fp: peer.fp, nickname: peer.nickname, role: peer.role },
              describes: describeOrder(orderDoc, Date.now()),
              note: "Send them that file. Their Studio will not render it until a person there accepts it, and the take comes back for you to adopt or throw away.",
            });
          }

          /* ⚠ THE SLUG IS JOINED STRAIGHT INTO A PATH by mv/store.js
           * `projectDir`, so it is checked here rather than trusted. It carries
           * a reason like everything else at this door; the first draft called
           * a `safeName` helper that exists in mcp.js and has never existed in
           * this file, so every pack threw a ReferenceError into the catch
           * below and came back as a 500 naming a variable. */
          const slug = String(b.slug || "");
          if (!slug || slug.includes("..") || slug.includes("/") || slug.includes("\\")) {
            return json(res, 400, { error: `${JSON.stringify(slug)} is not a project name. Pick the project from the list rather than typing a path.`, reason: "bad-slug" });
          }
          const doc = await readMvProject(slug).catch(() => null);
          if (!doc) return json(res, 404, { error: `No such project: ${slug}`, reason: "no-such-project" });
          const assets = mvAssetsDir(slug);
          const packet = kind === "shot"
            ? await shotPacket({ doc, segmentId: String(b.segmentId || ""), assetsDir: assets })
            : await projectBundle({ doc, assetsDir: assets });
          /* ⚠ THE MINORS RULE ON A SHOT SENT FOR SOMEBODY ELSE TO RENDER: the
           * same check an order gets, before anything is sealed or shown. */
          if (kind === "shot") {
            assertSafe({ door: "collab.shot", via: "collab", texts: [String(packet.prompt || "")],
              context: mvRowWords(doc, (packet.refs || []).map((r) => r.assetName || r.name)), flags: shotFlags(packet) });
          }
          if (action === "preview") return previewFor(packet, `${slug}-${kind}${kind === "shot" ? `-${String(b.segmentId || "")}` : ""}-to-${peer.fp.slice(0, 8)}.aiplay`, {
            slug, document: doc, describes: describePacket(packet),
          });
          const wrote = await sealFor(packet, `${slug}-${kind}${kind === "shot" ? `-${String(b.segmentId || "")}` : ""}-to-${peer.fp.slice(0, 8)}.aiplay`);
          return json(res, 200, {
            ok: true, ...wrote, kind,
            to: { fp: peer.fp, nickname: peer.nickname, role: peer.role },
            describes: describePacket(packet),
          });
        }
        if (action === "open") {
          const asked = String(b.file || "");
          if (!asked) return json(res, 400, { error: "Give the bundle's path or its name in the inbox.", reason: "file" });
          const file = path.isAbsolute(asked) ? asked : path.join(outDir, "in", path.basename(asked));
          const read = await readSealed(file);
          if (read.error) {
            return json(res, read.status, {
              error: read.reason === "no-such-file"
                ? `${asked} is not there. Drop the file into ${path.join(outDir, "in")} or give its full path.`
                : read.error,
              reason: read.reason,
            });
          }
          const blob = read.blob;
          const me = await collabIdentity({ appData });
          const { sealPrivate } = await collabPrivateKeys({ appData });
          const { peers } = await collabRoster.roster({ appData });
          /* WHOSE SIGNATURE TO CHECK IT AGAINST. The envelope says who it is
           * from, and that claim is worth nothing until it has been checked
           * against a key we already hold — so the sender must be on the
           * roster, and an unknown fingerprint is refused rather than believed.
           *
           * ⚠ THE LOOKUP IS HANDED TO THE READER RATHER THAN RUN BEFORE IT, and
           * that is not a style choice. Choosing the key by the `from` of the
           * very bundle being verified is what binds the name this screen
           * prints to the key the signature survived; done in two steps, the
           * two can drift. It also keeps this file from growing a SECOND
           * parser for the bundle format — the earlier version here decoded the
           * whole blob as text and split it on linefeeds, which is the exact
           * read seal.js says corrupts a ciphertext that happens to contain
           * one. There is one parser, it lives beside the writer, and this is
           * how it is reached. */
          let sender = null;
          const opened = openSealed({
            blob, me: me.fp, sealPrivate,
            senderSignPublicB64: (envelope) => {
              sender = peers.find((x) => x.fp === envelope.from) || null;
              if (!sender) {
                const err = new Error(`This bundle says it is from ${envelope.from}, who is not on your roster. Nothing was decrypted. Add their key card first: a signature can only be checked against a key you already hold.`);
                err.reason = "unknown-sender";
                throw err;
              }
              return sender.sign;
            },
          });
          let packet = null;
          try { packet = JSON.parse(opened.payload.toString("utf8")); } catch {
            return json(res, 400, { error: "The bundle opened but what was inside it is not a packet.", reason: "bad-packet" });
          }
          /* ⚠ A PACKET FROM A NEWER STUDIO IS REFUSED HERE, before anything is
           * described or acted on. The old build read any known `kind` at any
           * version and would have shown a person an order it did not fully
           * understand. Older is fine and says so; newer is a wall with a
           * sentence that names both numbers. */
          const talk = speaks(packet?.v);
          if (!talk.ok) return json(res, 409, { error: talk.why, reason: talk.reason, protocol: talk.theirs, from: { fp: sender.fp, nickname: sender.nickname } });
          /* ⚠ THE MINORS RULE BEFORE THE CARD. An order or a shot this Studio
           * would refuse to accept is refused when it is OPENED, so its words
           * are never put on a screen here either: only the sentence, and who
           * sent it. */
          if (packet?.kind === "order" || packet?.kind === "shot") {
            const shotIn = packet.kind === "order" ? packet.shot : packet;
            const refusedIn = safetyRefusal({ door: "collab.open", via: "collab",
              texts: [String(shotIn?.prompt || "")], flags: shotFlags(shotIn) });
            if (refusedIn) return json(res, 422, { ...refusedIn, from: { fp: sender.fp, nickname: sender.nickname } });
          }
          let videoRecipe = null;
          if (packet?.kind === "video-recipe") {
            if (!sender.verified || !["lender","collaborator"].includes(sender.role)) return json(res,403,{error:"Verify this sender and assign a role before using a video recipe.",reason:"role"});
            videoRecipe = readVideoRecipe(packet);
          }
          let imageOrder = null;
          if (packet?.kind === "job-order" && packet?.jobType === "image") {
            if (!sender.verified || !["lender", "collaborator"].includes(sender.role)) return json(res, 403, { error: "Verify this sender and give them a render role before using their image job.", reason: "role" });
            imageOrder = readImageJob(packet, { now: Date.now(), myFp: me.fp });
            if (imageOrder.returnTo.fp !== sender.fp) return json(res, 400, { error: "The image job asks this machine to return the result to somebody other than its signer.", reason: "return-address" });
            await measureImageJobReferences(imageOrder.job.references);
          }
          let videoOrder = null;
          if (packet?.kind === "job-order" && packet?.jobType === "video") {
            if (!sender.verified || !["lender", "collaborator"].includes(sender.role)) return json(res, 403, { error: "Verify this sender and give them a render role before reviewing their video job.", reason: "role" });
            videoOrder = readVideoJob(packet, { now: Date.now(), myFp: me.fp });
            if (videoOrder.returnTo.fp !== sender.fp) return json(res, 400, { error: "The video job return address differs from its signer.", reason: "return-address" });
          }
          let imageReturnPreview = null;
          if (packet?.kind === "job-return" && packet?.jobType === "image") {
            if (!sender.verified || !["lender", "collaborator"].includes(sender.role)) return json(res, 403, { error: "Verify this sender and give them a render role before receiving an image return.", reason: "role" });
            imageReturnPreview = readImageReturn(packet).doc;
            const sent = await book.findOrder({ outDir, id: imageReturnPreview.orderId, side: "out" });
            if (!sent || sent.jobType !== "image" || sent.to?.fp !== sender.fp || imageReturnPreview.to !== me.fp) return json(res, 400, { error: "This image return does not answer a job sent to this verified friend.", reason: "return-unknown-order" });
          }
          let videoReturnPreview = null;
          if (packet?.kind === "job-return" && packet?.jobType === "video") {
            if (!sender.verified || !["lender", "collaborator"].includes(sender.role)) return json(res, 403, { error: "Verify this sender and give them a render role before reviewing their video return.", reason: "role" });
            videoReturnPreview = readVideoReturn(packet).doc;
            const sent = await book.findOrder({ outDir, id: videoReturnPreview.orderId, side: "out" });
            if (!sent || sent.jobType !== "video" || sent.to?.fp !== sender.fp || videoReturnPreview.to !== me.fp) return json(res, 400, { error: "This video return does not answer a job sent to this verified friend.", reason: "return-unknown-order" });
          }
          /* Their build, recorded on their row: a caption, never a gate. */
          if (packet?.by) await collabRoster.setBuild({ appData, fp: sender.fp, by: packet.by }).catch(() => {});
          return json(res, 200, {
            ok: true, file,
            madeBy: describeStamp(packet?.by),
            ...(talk.why ? { compatNote: talk.why } : {}),
            from: { fp: sender.fp, nickname: sender.nickname, verified: !!sender.verified, role: sender.role },
            kind: packet.kind ?? null,
            ...(videoRecipe ? {videoRecipe, makeClipArgs:videoRecipeMcpArgs(packet)} : {}),
            ...(imageOrder ? { imageJob: { ...imageOrder, job: { ...imageOrder.job,
              references: imageOrder.job.references.map(({ b64, ...reference }) => reference) } },
              prompt: imageOrder.job.prompt } : {}),
            ...(videoOrder ? { videoJob: videoOrder, prompt: videoOrder.job.prompt,
              reviewDigest: createHash("sha256").update(blob).digest("hex") } : {}),
            ...(imageReturnPreview ? { imageReturn: { ...imageReturnPreview,
              result: { ...imageReturnPreview.result, b64: "[picture bytes]" } } } : {}),
            ...(videoReturnPreview ? { videoReturn: { ...videoReturnPreview,
              result: { ...videoReturnPreview.result, b64: "[video bytes]" } } } : {}),
            /* The prompt as its own field: a screen must be able to show it
             * whole and unstyled rather than trimmed into a sentence. */
            ...(packet?.kind === "order" ? { prompt: String(packet.shot?.prompt || "") } : {}),
            /* ⚠ THE ACCEPT CARD. Without this an order opened as "an unreadable
             * packet" and the four words a person is being asked to agree to
             * were only ever visible after they had already agreed. */
            describes: videoReturnPreview ? `A returned ${videoReturnPreview.record.width}×${videoReturnPreview.record.height} MP4 for video job ${videoReturnPreview.orderId}. Receive it into quarantine before keeping it.`
              : imageReturnPreview ? `A returned ${imageReturnPreview.record.width}×${imageReturnPreview.record.height} PNG for image job ${imageReturnPreview.orderId}, made with ${imageReturnPreview.record.model}. Receive it into quarantine before keeping it.`
              : videoOrder ? describeVideoJob(videoOrder) : imageOrder ? describeImageJob(imageOrder) : videoRecipe ? describeVideoRecipe(packet) : packet?.kind === "resources" ? describeResources(packet, Date.now())
              : packet?.kind === "order" ? describeOrder(packet, Date.now())
                : packet?.kind === "return" ? `A finished take for scene ${packet.segmentId} of order ${packet.orderId}, rendered on ${packet.record?.model || "their machine"}. Press Receive to check it against what you ordered.`
                  : describeAnyPacket(packet),
            /* A returned PNG can be 64 MiB. Opening is only a review step;
             * the verified bytes remain in the sealed file until Receive.
             * Sending their base64 back in JSON freezes the Collab screen. */
            packet: imageReturnPreview || videoReturnPreview ? { ...packet,
              result: { ...packet.result, b64: videoReturnPreview ? "[video bytes]" : "[picture bytes]" } } : packet,
            /* Said every time rather than once in a manual: opening is not
             * accepting, and nothing has been rendered. */
            note: "Read and verified. Nothing has been rendered: turning this into work is a separate press on the Collab screen.",
          });
        }
        return json(res, 400, { error: `Unknown action: ${action}`, reason: "action" });
      } catch (e) {
        /* A minors refusal answers like every other door: 422, the sentence, its code. */
        if (e?.safety) return json(res, 422, { ...bodyOfError(e), reason: e.reason });
        const status = e?.status || (e?.reason ? 400 : 500);
        return json(res, status, { error: e?.message || String(e), ...(e?.reason ? { reason: e.reason } : {}) });
      }
    }

    if (p === "/api/hum" && req.method === "POST") {
      /* The pitch tracker runs the engine's python on a path the body names:
       * only Studio's own page or a local client may ask (a page elsewhere
       * could POST text/plain and have it read any file on this PC). */
      if (!sameOriginLocalJson(req)) return json(res, 403, { error: "Hum to score is only accepted from Studio's own page or a local client." });
      /* A recording arrives as a data URL: the 50 MB the tracker accepts is
       * about 67 MB of base64, so 72 MB, refused WHILE reading, before
       * JSON.parse can hold a heap's worth of string. */
      let b;
      try { b = await readBody(req, 72 * 1024 * 1024); } catch (err) {
        if (err.tooBig) return json(res, 413, { error: `That recording is too large to send (${err.message}). Hum to score reads one to sixty seconds of one voice.` });
        return json(res, 400, { error: "could not read that body as JSON" });
      }
      try {
        const r = await transcribeHum({ source: b.source, bpm: b.bpm, key: b.key });
        return json(res, 200, { ok: true, ...r });
      } catch (e) {
        /* A missing module (librosa, scipy…) comes back with its setup id and
         * pip line (hum.js HumRefusal), so the page offers the Install button. */
        return json(res, e?.status || 400, { error: e?.message || String(e), ...refusalFields(e) });
      }
    }

    /* /api/replace is /api/extend with a second point: the model continues
     * from A as it would for an extension, and the finish hands back to the
     * original at B (library.replaceSection). Same body plus `toSeconds`. */
    if ((p === "/api/extend" || p === "/api/replace") && req.method === "POST") {
      const b = await readBody(req);
      const file = String(b.file || "");
      if (!file || file.includes("..") || file.includes("/") || file.includes("\\")) {
        return json(res, 400, { error: "bad file" });
      }
      const meta = library.meta.get(file);
      const replacing = p === "/api/replace";
      const replaceTo = replacing ? Number(b.toSeconds) : null;
      if (replacing) {
        const dur = meta?.durationSeconds || 0;
        const from = Number.isFinite(b.fromSeconds) ? b.fromSeconds : NaN;
        if (!Number.isFinite(from) || !Number.isFinite(replaceTo) || !(replaceTo > from + 0.5) || !(replaceTo <= dur + 0.01)) {
          return json(res, 400, { error: `Replace needs fromSeconds and toSeconds inside the take, at least half a second apart (the take is ${Math.round(dur)} s).`, reason: "replace-range" });
        }
      }
      /* YuE2: the take's run folder holds its whole performance (prefix.npy +
       * semantic.npy), which is what MiniMax keeps as `codes`. The driver
       * replays it behind the words and continues; the join below keeps the
       * original audio up to the seam. */
      const yueMatch = /^aiplay_yue2_([0-9a-f]{8})\.flac$/i.exec(file);
      const yueDir = meta?.yueDir || (yueMatch ? path.join(config.outputDir, "yue2", yueMatch[1]) : null);
      if (meta && (meta.engine === "yue2" || yueDir)) {
        if (!yueDir || !(await stat(path.join(yueDir, "result.json")).catch(() => null))) {
          return json(res, 400, { error: "This YuE2 take's run folder is gone, so its performance cannot be replayed.", reason: "run-missing" });
        }
        const dur = meta.durationSeconds || 0;
        const fromSec = Number.isFinite(b.fromSeconds)
          ? Math.max(1, Math.min(b.fromSeconds, Math.max(1, dur - 1)))
          : Math.max(1, dur * 0.8);
        /* The WHOLE sheet, old words then new: the replayed tokens sit under the
         * old words and the sampler continues into the new ones. Brackets are
         * refused as they are on Create — this model sings them. */
        const lyrics = typeof b.lyrics === "string" && b.lyrics.trim() ? b.lyrics.trim() : (meta.lyrics || "");
        if (/^\s*\[[^\]\n]+\]\s*$/m.test(lyrics)) {
          return json(res, 400, { error: "YuE2 sings whatever is in brackets: send the whole lyric sheet, old words then new, with no [section] labels.", reason: "lyrics" });
        }
        const abc = typeof b.abc === "string" && b.abc.trim() ? b.abc.trim() : null;
        const extra = replacing
          ? Math.min(Math.max(Math.round(replaceTo - fromSec) + 8, 8), 300)   // the gap, plus a little to cut into
          : Math.min(Math.max(Number(b.seconds) || 45, 8), 300);
        const want = Math.round(fromSec + extra);
        const capability = await cudaCapability();
        const chosen = fit(want, { capability });
        const rung = { id: chosen.rung.id, label: chosen.rung.label, ...rungArgs(chosen.rung.id) };
        const job = jobs.enqueue({
          engine: "yue2", actor: prov.actorFrom(req),
          title: `${meta.title || file} · extended`,
          caption: b.caption?.trim() || meta.caption || "",
          lyrics, abc,
          seed: Number.isFinite(b.seed) ? Math.max(0, Math.floor(b.seed)) : Math.floor(Math.random() * 4294967296),
          cot: ["full", "melody", "off"].includes(meta.cot) ? meta.cot : "full",
          cfgScale: Number.isFinite(meta.cfg) ? meta.cfg : null,
          quantization: meta.quantization === "fp8" ? "fp8" : "none",
          narSteps: meta.steps === 16 ? 16 : 32,
          wantSeconds: want, rung, fitCeiling: chosen.ceiling, maxTokens: maxTokensFor(want),
          instrumental: !!meta.instrumental, preview: false, model: "YuE2 3B",
          extendFrom: yueDir, fromSeconds: fromSec, extendedFrom: file,
          /* Continuing a cover or a continued recording replays codes that
           * came through the tokenizer: the marker travels with them. */
          ...(meta.tokenized ? { tokenized: meta.tokenized } : {}),
          replaceTo,
        });
        await trackReplacement(job, replacing);
        return json(res, 200, { job: jobReceipt(job), engine: "yue2", resumedFromSeconds: Math.round(fromSec) });
      }
      /* ANY OTHER RECORDING, through the real-audio tokenizer. A track with
       * no trajectory and no run folder — an import, a MiniMax take from
       * before the capture patch, anything — is read into YuE2's own codes
       * first (once; the codes are kept by the file's bytes), and the YuE2
       * Python engine replays them the way it replays a take's, with no score.
       * The tokenizer runs on the CPU while the card has a render in flight
       * (MERT in bf16 is 1.3 GB and a render leaves no room), on the card
       * otherwise; the join keeps the original audio up to the seam either
       * way. A style is required: a recording carries none of its own. */
      if (meta && !meta.codes) {
        const tok = await tokenizerStatus();
        if (!tok.ready) {
          return json(res, 400, {
            /* One plain sentence. Every MiniMax take made on an engine Studio
             * installed lands here: the codes capture is one of the rig's
             * app patches, which that engine does not ship (server/setup/pins.js). */
            error: "This track has no saved performance, so continuing it needs the YuE2 real-audio tokenizer: download it on the Models screen, and any recording can be continued.",
            reason: "tokenizer-missing", missing: tok.missing,
          });
        }
        if (config.music.engine !== "yue2") {
          return json(res, 400, {
            error: "Continuing a recording needs the YuE2 Python engine: pick YuE2 3B as the music model.",
            reason: "engine", engine: config.music.engine,
          });
        }
        const caption = String(b.caption || meta.caption || "").trim();
        if (!caption) return json(res, 400, { error: "Say the style: a recording carries no caption of its own, and YuE2 continues under one.", reason: "caption" });
        const lyrics = typeof b.lyrics === "string" ? b.lyrics.trim() : "";
        if (/^\s*\[[^\]\n]+\]\s*$/m.test(lyrics)) {
          return json(res, 400, { error: "YuE2 sings whatever is in brackets: send the words with no [section] labels, or none for an instrumental.", reason: "lyrics" });
        }
        /* The prime may be ONE STEM of the recording rather than its mix:
         * continue the drums alone and the model writes over a groove, not
         * over a full arrangement. */
        let tokSource = path.join(config.outputDir, file), tokStem = null;
        if (b.stem) {
          if (!STEMS.includes(String(b.stem))) {
            return json(res, 400, { error: `No stem called "${b.stem}". Demucs writes: ${STEMS.join(", ")}.`, reason: "stem" });
          }
          tokStem = String(b.stem);
          try {
            const got = await ensureStem(file, tokStem, { art, outputDir: config.outputDir, actor: prov.actorFrom(req) });
            tokSource = got.path;
          } catch (e) {
            const fail = stemFailure(e, tokStem);
            return json(res, fail.status, fail.body);
          }
        }
        const busy = await engineDoor.status().then((s) => (s.running || []).length > 0).catch(() => true);
        let tok2;
        try { tok2 = await tokenizeTrack({ source: tokSource, device: busy ? "cpu" : null }); }
        catch (e) { return json(res, e?.status || 500, { error: e?.message || String(e), reason: e?.reason || "tokenizer-failed", ...refusalFields(e) }); }
        const dur = meta.durationSeconds || tok2.seconds || 0;
        const fromSec = Number.isFinite(b.fromSeconds)
          ? Math.max(1, Math.min(b.fromSeconds, Math.max(1, dur - 1)))
          : Math.max(1, dur * 0.8);
        const abc = typeof b.abc === "string" && b.abc.trim() ? b.abc.trim() : null;
        const extra = Number.isFinite(replaceTo)
          ? Math.min(Math.max(Math.round(replaceTo - fromSec) + 8, 8), 300)   // the gap, plus a little to cut into
          : Math.min(Math.max(Number(b.seconds) || 45, 8), 300);
        const want = Math.round(fromSec + extra);
        const capability = await cudaCapability();
        const chosen = fit(want, { capability });
        const rung = { id: chosen.rung.id, label: chosen.rung.label, ...rungArgs(chosen.rung.id) };
        const job = jobs.enqueue({
          engine: "yue2", actor: prov.actorFrom(req),
          title: `${meta.title || file} · ${Number.isFinite(replaceTo) ? "replaced" : "continued"}`,
          caption, lyrics, abc,
          seed: Number.isFinite(b.seed) ? Math.max(0, Math.floor(b.seed)) : Math.floor(Math.random() * 4294967296),
          cot: abc ? (["full", "melody"].includes(b.cot) ? b.cot : "melody") : "off",
          cfgScale: null, quantization: "none", narSteps: 32,
          wantSeconds: want, rung, fitCeiling: chosen.ceiling, maxTokens: maxTokensFor(want),
          instrumental: !lyrics, preview: false, model: "YuE2 3B",
          extendCodes: tok2.dir, fromSeconds: fromSec, extendedFrom: file,
          tokenized: { frames: tok2.frames, seconds: tok2.seconds, device: tok2.device, cached: !!tok2.cached, stem: tokStem },
          /* A replaced stretch on a recording: the new material fills
           * [from, to) and the original returns after it, exactly as it does
           * for a take. Without this the job renders a continuation and the
           * finish never hands the ending back. */
          ...(Number.isFinite(replaceTo) ? { replaceTo } : {}),
        });
        await trackReplacement(job, replacing);
        return json(res, 200, {
          job: jobReceipt(job), engine: "yue2", resumedFromSeconds: Math.round(fromSec),
          tokenized: { frames: tok2.frames, seconds: tok2.seconds, device: tok2.device, cached: !!tok2.cached, timing: tok2.timing ?? null, stem: tokStem },
        });
      }
      if (!meta?.codes) {
        return json(res, 400, {
          error: "This take has no saved trajectory, so it cannot be extended. "
               + "Only tracks generated after the capture update can be.",
        });
      }
      /* A continuation always renders on this PC's Music 3: the hosted engine
       * cannot resume from a take's codes. With it switched on, say so here
       * instead of queueing a job that can only fail (the runner refuses a
       * requiresLocal job with the switch on, and sends nothing). */
      if (hostedWouldBill({ apiEnabled: !!config.api.enabled, engine: null })) {
        return json(res, 409, {
          error: `${replacing ? "Replace" : "Extend"} always renders on this PC's own Music 3, and the paid hosted engine is switched on, so nothing was queued or sent. `
               + `Switch the hosted engine off in ${CLOUD_CARD_PLACE}, then try again.`,
          reason: "hosted-on",
        });
      }
      // Resume from a POINT, not from the end. Replaying a whole trajectory
      // leaves the model exactly where it chose to stop, so the next token is
      // end-of-audio and nothing is generated. Default to 80% through, which
      // keeps the song recognisable while leaving it mid-phrase.
      const fps = 25;
      const dur = meta.durationSeconds || 0;
      const fromSec = Number.isFinite(b.fromSeconds)
        ? Math.max(1, Math.min(b.fromSeconds, Math.max(1, dur - 1)))
        : Math.max(1, dur * 0.8);
      const resumeFrames = Math.max(1, Math.round(fromSec * fps));

      // The model also has to be given somewhere to go. The original lyrics
      // describe a song it already finished; without extra sections it will
      // simply stop again.
      const baseLyrics = b.lyrics ?? meta.lyrics ?? "";
      const extraSections = b.lyrics
        ? ""
        : "\n[Instrumental - continue and develop]\n[Outro - resolve]";

      const job = jobs.enqueue({
        actor: prov.actorFrom(req),
        title: `${meta.title || file} · extended`,
        caption: b.caption?.trim() || meta.caption || "",
        // Same words plus somewhere to go. Wholly new lyrics mean re-prefilling
        // different text under the old audio history, which is off-distribution
        // — allowed, but the caller's decision, not a default.
        lyrics: baseLyrics + extraSections,
        seed: Number.isFinite(b.seed) ? b.seed : Math.floor(Math.random() * 4294967296),
        arCfg: meta.arCfg, flowCfg: meta.flowCfg, steps: meta.steps,
        model: meta.model === "fp16" ? "fp16" : "int8",
        instrumental: !!meta.instrumental,
        maxDuration: replacing
          ? Math.min(Math.max(Math.round(replaceTo - fromSec) + 3, 5), 180)     // the gap, plus a little to cut into
          : Math.min(Math.max(Number(b.seconds) || 30, 5), 180),
        resumeFrom: `${meta.codes}#${resumeFrames}`,
        extendedFrom: file,
        resumeFrames,
        replaceTo,
        /* The hosted engine cannot continue a song from its codes: with it
         * switched on this fails in words, and no paid request is sent. */
        requiresLocal: true,
      });
      await trackReplacement(job, replacing);
      return json(res, 200, {
        job: jobReceipt(job),
        resumedFromSeconds: Math.round(fromSec),
      });
    }

    /**
     * Merge a take and its continuations into ONE song.
     *
     * Extending does not build a chain — it builds a TREE. Every extension is
     * joined onto its parent immediately, so each `extend_*` file is already a
     * complete song (parent + that continuation), and extending the same take
     * three times gives three complete alternatives that all share an opening.
     *
     * So merging cannot simply concatenate the files: that would play the shared
     * parent three times. Instead the first branch is taken whole and every later
     * branch contributes only the audio past its own resume point — each piece of
     * music appears exactly once, in the order the user chose.
     *
     * Sources are never touched. A merge that sounds wrong costs a file.
     */
    if (p === "/api/merge" && req.method === "POST") {
      const b = await readBody(req);
      const files = Array.isArray(b.files) ? b.files.filter(Boolean) : [];
      if (files.length < 2) return json(res, 400, { error: "Pick at least two takes to merge." });
      for (const f of files) {
        if (f.includes("..") || f.includes("/") || f.includes("\\")) {
          return json(res, 400, { error: "bad file" });
        }
      }

      // Where each branch's own material begins. Anything made before joinedAt
      // was recorded falls back to the 80% default that /api/extend uses, which
      // is the same figure those files were actually built with.
      const startOf = (f) => {
        const m = library.meta.get(f) || {};
        if (Number.isFinite(m.joinedAt)) return m.joinedAt;
        const parent = m.extendedFrom ? library.meta.get(m.extendedFrom) : null;
        if (parent?.durationSeconds) return parent.durationSeconds * 0.8;
        return 0;
      };

      const [first, ...rest] = files;
      const ops = rest.map((f) => ({
        op: "join",
        with: path.join(config.outputDir, f),
        at: 1e9,               // clamped to the running length: append at the end
        from: startOf(f),      // skip the parent this branch carries with it
        fade: 0.12,
      }));

      const out = `merge_${Date.now()}.flac`;
      const r = await new Promise((resolve) => {
        const proc = spawn(config.python, [
          path.join(__dirname, "edit_audio.py"),
          path.join(config.outputDir, first), path.join(config.outputDir, out),
          JSON.stringify(ops),
        ]);
        let so = "", se = "";
        proc.stdout.on("data", (d) => (so += d));
        proc.stderr.on("data", (d) => (se += d));
        proc.on("exit", (code) => resolve({ code, so, se }));
        proc.on("error", (e) => resolve({ code: 1, so: "", se: pythonStartFailed(e) }));
      });
      if (r.code !== 0) {
        return json(res, 500, { error: r.se.split("\n").filter(Boolean).slice(-2).join(" ").slice(0, 300) });
      }
      const info = JSON.parse(r.so || "{}");
      const base = library.meta.get(first) || {};
      library.remember(out, {
        title: `${base.title || "Merged"} · merged`,
        seed: base.seed ?? 0, caption: base.caption, lyrics: base.lyrics,
        model: base.model, durationSeconds: Math.round(info.seconds || 0),
        mergedFrom: files, createdAt: Date.now(),
      });
      // Give it a cover like anything else, rather than leaving one track in the
      // library conspicuously without art — when a picture model can draw one.
      if (await coverCanRun()) art.request({ file: out, title: `${base.title || "Merged"} · merged`, caption: base.caption, lyrics: base.lyrics, seed: base.seed });
      return json(res, 200, { file: out, ...info, merged: files.length });
    }

    if (p === "/api/cancel" && req.method === "POST") {
      /* ONE STOP BUTTON FOR EVERY KIND OF GENERATION — AND FOR NOBODY ELSE'S.
       *
       * This used to cancel only the song job, so the button was a lie the
       * moment the thing running was an image or a clip. Both are stopped, and
       * the reply says what each one did.
       *
       * ⚠ IT ALSO USED TO STOP THE ENGINE. `art.stopAll()` interrupts whatever
       * is rendering and then POSTs `{clear:true}` to ComfyUI's queue, which
       * empties the pending list wholesale. Measured twice on 2026-09-05: with
       * a chat turn queued behind a song, one press left that turn in neither
       * /history nor /queue, with no output file and a ledger row reading
       * `vanished`. This button may stop the user's song and the user's
       * pictures; a chat turn, a gate render or a control pass queued beside
       * them is somebody else's work and keeps its place.
       *
       * So each half is addressed at its own work. The song goes through
       * jobs.cancel(), which now withdraws its own prompt and nothing else.
       * Art's QUEUED jobs were never submitted to the engine, so dropping them
       * touches no engine queue at all; and art's one IN-FLIGHT render is
       * cancelled through the door, by runId, from the door's own record of who
       * is running what.
       *
       * ⚠ THE RESIDUAL, SAID RATHER THAN LEFT TO BE FOUND: this reaches into
       * the art runner's queue instead of calling one method on it, because
       * that method — a `stopMine()` beside `stopAll()` — belongs in art.js,
       * which is outside this change. `stopAll()` itself is left alone: as the
       * engine-wide sledgehammer reached from the Engine panel it is honest
       * about what it does. It is just not what a Stop button may mean. */
      /* THE RAIL'S STOP ALSO PAUSES A RUNNING WORKFLOW PLAN, first
       * (server/mv/routes.js pauseRunningPlans): otherwise the clip cancelled
       * below fails its plan item and the plan walks on to the next one. In
       * flight is three queues, and that button reads all three: the plan
       * runner here, the app's queues and the engine below. Only the rail's
       * Stop asks for it (?plans=1): the Music screen's Cancel and the Chat's
       * Cancel post this route to stop a song or a picture, and a night of
       * approved plan items is not theirs to touch. Paused, not cancelled, so
       * Run on the Plan card carries on. */
      const plansPaused = url.searchParams.get("plans") === "1"
        ? await mvRoutes.pauseRunningPlans().catch(() => []) : [];
      await jobs.cancel();
      /* A Stop button must never fail because a status read did. Nothing to
       * cancel is the right answer when the door cannot say what is running. */
      const live = await engineDoor.status().catch(() => ({ running: [] }));
      /* ⚠ STOP NOW REACHES THE STEM SPLITTER. art.stopMine() drops the art
       * queue and stops the running job itself: demucs and the lyrics timer
       * are processes Studio starts, which no engine interrupt ever reached,
       * so a separation ran on to the end while the button said "stopped".
       * It kills the process tree, and reports `stopping` until it is gone.
       * The engine runs it cancels (via "art.") add into interrupted and
       * engineCancelled below. */
      let artStopped, mine;
      if (typeof art.stopMine === "function") {
        artStopped = await art.stopMine();
        /* The person's own song-to-score transcription (a remix's first step,
         * music.cover) is not an art job; it is stopped here. */
        mine = (live.running || []).filter((r) => r.via === "music.cover");
      } else {
        /* Until art.js carries stopMine (lane C): the queue drop and the door
         * runs by hand, as before. Every distinct file once: drop() is keyed on
         * file and removes every job carrying it. */
        const wasRunning = art.status().art?.current?.title ?? null;
        let dropped = 0;
        for (const f of [...new Set(art.queue.map((j) => j.file))]) dropped += art.drop(f).removed;
        artStopped = { dropped, wasRunning, interrupted: false, engineCancelled: 0 };
        mine = (live.running || []).filter((r) => String(r.via || "").startsWith("art.") || r.via === "music.cover");
      }
      const stops = await Promise.all(mine.map((r) => engineDoor.cancelRun({ runId: r.runId }).catch(() => ({}))));
      const stoppedHere = stops.filter((s) => s?.stopped === true).length;
      artStopped = {
        ...artStopped,
        interrupted: !!artStopped?.interrupted || stoppedHere > 0,
        engineCancelled: (Number(artStopped?.engineCancelled) || 0) + stoppedHere,
      };
      return json(res, 200, { ...jobs.snapshot(), artStopped, plansPaused });
    }

    // Community feed. Proxied so the UI never talks to aiplay directly (CORS, and
    // it keeps the endpoint swappable). Returns an empty feed rather than an error
    // when the endpoint does not exist yet — the pane hides itself when empty,
    // because "0 sessions live" advertises exactly the wrong thing.
    if (p === "/api/community") {
      // Both sources are fetched together and NEITHER can fail the response. The
      // feed is often absent (not built on prod yet) and the blog is a nicety;
      // one being down must not blank a pane that the other could fill.
      const [feed, articles] = await Promise.all([
        (async () => {
          try {
            const r = await fetch(config.community.feedUrl, { signal: AbortSignal.timeout(4000) });
            if (r.ok) {
              // AIPLAY serialises every endpoint with superjson, so the payload
              // arrives as { json: {...} }. Unwrap so the UI sees the plain shape.
              const body = await r.json();
              return normaliseFeed(body?.json ?? body);
            }
          } catch { /* offline, or not built yet */ }
          return { sessions: [], parties: [], stations: [], offline: true };
        })(),
        blogArticles(),
      ]);
      return json(res, 200, { ...feed, articles });
    }

    // Post-generation edits — pure DSP on the finished file. The model cannot take
    // audio in (decoder-only VAE), so this is the whole of what "editing" can mean
    // here: trim, cut a section, fade, reverse, speed.
    if (p === "/api/edit" && req.method === "POST") {
      const body = await readBody(req);
      const name = String(body.file || "");
      if (!name || name.includes("..") || path.isAbsolute(name)) return json(res, 400, { error: "bad file" });
      const src = path.join(config.outputDir, name);
      const out = path.join(config.outputDir, `edit_${Date.now()}.flac`);
      /* ⚠ `file` WAS GUARDED AND `with` WAS NOT, AND THEY ARE THE SAME RULE.
       * Two ops carry a second path — {"op":"join","with":\u2026} and
       * {"op":"replace","with":\u2026} — and edit_audio.py opens it directly. The
       * check three lines above was simply never written for the other half of
       * the same request, so any caller could name any file this user can read.
       *
       * The list is REBUILT rather than inspected: a validator that approves an
       * array and then forwards the original is one edit away from approving one
       * thing and sending another. What is checked below is what is spawned. */
      const ops = [];
      for (const raw of Array.isArray(body.ops) ? body.ops : []) {
        if (!raw || typeof raw !== "object") continue;
        const op = { ...raw };
        if (op.with !== undefined) {
          const w = path.basename(String(op.with));
          if (!w || w === "." || w === "..") return json(res, 400, { error: "bad `with` file" });
          const wp = path.join(config.outputDir, w);
          // refused here, where it can be a sentence; edit_audio.py would die
          // on the open and this route would hand back a Python traceback
          if (!(await stat(wp).catch(() => null))) {
            return json(res, 400, { error: `no such file in the library: ${w}` });
          }
          op.with = wp;
        }
        ops.push(op);
      }
      const r = await new Promise((resolve) => {
        const proc = spawn(config.python, [
          path.join(__dirname, "edit_audio.py"), src, out, JSON.stringify(ops),
        ]);
        let so = "", se = "";
        proc.stdout.on("data", (d) => (so += d));
        proc.stderr.on("data", (d) => (se += d));
        proc.on("exit", (code) => resolve({ code, so, se }));
      });
      if (r.code !== 0) return json(res, 500, { error: r.se.split("\n").slice(-3).join(" ").slice(0, 300) });
      const info = JSON.parse(r.so || "{}");
      const src0 = library.meta.get(name) || {};
      library.remember(path.basename(out), {
        title: `${src0.title || "Edit"} (edit)`, seed: src0.seed ?? 0,
        durationSeconds: Math.round(info.seconds || 0), createdAt: Date.now(),
      });
      return json(res, 200, { file: path.basename(out), ...info });
    }

    /**
     * Cover art control.
     *
     * `backfill` is the one that matters: it queues every track without a cover
     * and lets the idle-drain runner work through them whenever the GPU is free.
     * On a library of fifty that is one model load and roughly three seconds a
     * picture, which is why it is offered as a single button rather than a
     * per-track action.
     */
    /* Cancel ONE thing, rather than everything. /api/cancel is all-or-nothing
     * and was the only option; these two are the surgical versions. */
    if (p === "/api/artqueue" && req.method === "POST") {
      const b = await readBody(req);
      if (b.action === "drop") {
        const file = String(b.file || "");
        if (!file) return json(res, 400, { error: "give a file" });
        const r = art.drop(file);
        /* drop() removes a waiting job without an ArtRunner terminal event.
         * Release this friend's reservation as a stopped, zero-time attempt. */
        if (r.removed && videoIdFromArtFile(file)) await recordVideoFailure({
          book, outDir: path.join(config.outputDir, "collab"), file,
          kind: "video", cancelled: true, durationMs: null,
        });
        return json(res, 200, { ok: true, ...r, ...art.status() });
      }
      if (b.action === "stop_current") {
        const r = await art.stopCurrent();
        return json(res, 200, { ok: true, ...r, ...art.status() });
      }
      return json(res, 400, { error: "action must be drop or stop_current" });
    }

    if (p === "/api/art" && req.method === "POST") {
      const b = await readBody(req);
      try {
        /* A cover that could only fail is not queued: with no picture model on
         * this PC (or the chosen one missing) say the one sentence instead. */
        /* Fast covers draw without a picture model (server/fastcover.js). */
        if ((b.action === "backfill" || b.action === "regenerate") && !fastCovers.use()) {
          const cover = (await machineDefaults().catch(() => null))?.find((d) => d.key === "art.engine");
          if (cover && cover.canRun === false) {
            return json(res, 409, { error: cover.why, needsModel: MODEL_TO_CAPABILITY[cover.value] || null, ...art.status() });
          }
        }
        if (b.action === "backfill") {
          const n = await art.backfill(await library.list());
          return json(res, 200, { ok: true, queued: n, ...art.status() });
        }
        if (b.action === "regenerate") {
          const file = String(b.file || "");
          if (!file || file.includes("..") || file.includes("/") || file.includes("\\")) {
            return json(res, 400, { error: "bad file" });
          }
          const m = library.meta.get(file) || {};
          // A fresh seed, or "regenerate" would redraw the identical picture.
          // `asked`: a person pressed Regenerate, so the automatic-cover switch
          // has no business refusing it — see request() in server/art.js.
          const redraw = art.request({
            file, title: m.title, caption: m.caption, lyrics: m.lyrics, asked: true,
            seed: Math.floor(Math.random() * 4294967296), force: true,
          });
          if (!redraw) {
            if (art.lastRefusalBody) return json(res, 422, art.lastRefusalBody);
            return json(res, 409, {
              error: `The cover was not queued — ${art.lastRefusal || "the queue refused it"}.`,
              ...art.status(),
            });
          }
          return json(res, 200, { ok: true, ...art.status() });
        }
        if (b.action === "enable") {
          art.enabled = !!b.value;
          config.art.enabled = art.enabled;
          savePrefs();
          return json(res, 200, { ok: true, ...art.status() });
        }
        /**
         * Replace a cover with the user's own image, or remove it.
         *
         * The upload arrives as a data URL rather than multipart, because the
         * whole app is a single local page talking to a local server and a
         * multipart parser would be a dependency bought for nothing.
         *
         * Both the full image and the 256px thumbnail are written from the same
         * source: the library list reads thumbnails, so writing only the full
         * one leaves every row still showing the OLD picture.
         */
        if (b.action === "upload" || b.action === "remove") {
          const file = String(b.file || "");
          if (!file || file.includes("..") || file.includes("/") || file.includes("\\")) {
            return json(res, 400, { error: "bad file" });
          }
          const stem = file.replace(/\.(flac|mp3|opus|wav)$/i, "");
          const full = path.join(COVER_DIR, `${stem}.png`);
          const thumb = path.join(COVER_DIR, `${stem}_t.png`);
          if (b.action === "remove") {
            await Promise.all([full, thumb].map((f) => unlink(f).catch(() => {})));
            library.remember(file, { cover: null, covers: null, thumb: null });
            return json(res, 200, { ok: true, library: await library.list() });
          }
          const m = /^data:image\/(png|jpeg|webp);base64,([\s\S]+)$/.exec(String(b.data || ""));
          if (!m) return json(res, 400, { error: "Expected a PNG, JPEG or WebP image." });
          const buf = Buffer.from(m[2], "base64");
          if (buf.length > 25 * 1024 * 1024) return json(res, 400, { error: "Image is over 25 MB." });
          await mkdir(COVER_DIR, { recursive: true });
          await writeFile(full, buf);
          // Delete the OLD thumbnail before regenerating: make_thumbs.py skips
          // anything that already has one, so replacing a cover would otherwise
          // leave every library row still showing the previous picture.
          await unlink(thumb).catch(() => {});
          // Derive the thumbnail with the same script used for the backlog, so
          // there is one implementation of "make a 256px copy".
          await new Promise((resolve) => {
            const proc = spawn(config.python, [
              path.join(__dirname, "..", "scripts", "make_thumbs.py"), COVER_DIR,
            ], { windowsHide: true });
            proc.on("exit", resolve);
            proc.on("error", resolve);
          });
          library.remember(file, { cover: `${stem}.png`, covers: [`${stem}.png`], thumb: `${stem}_t.png` });
          // A hand-picked cover deserves to travel inside the file just as much
          // as a generated one — otherwise uploading art is the one path that
          // silently leaves the audio blank in every other player.
          embedCover(file, `${stem}.png`).catch(() => {});
          return json(res, 200, { ok: true, library: await library.list() });
        }
        /**
         * Backfill: put existing covers inside the files that already have them.
         *
         * Everything made before embedding existed has a loose PNG and a blank
         * file. Runs sequentially and re-tags nothing that is already done,
         * because each pass rewrites a whole FLAC.
         */
        if (b.action === "embed") {
          const rows = await library.list();
          /* MP3 cannot take the picture this way, and a native YuE2 WAV cannot
           * take one at all: both are left alone rather than rewritten for
           * nothing and counted as failures. */
          const todo = rows.filter((t) => t.cover && !t.coverEmbedded
            && !/\.mp3$/i.test(t.file) && !isNativeLibraryWav(t.file));
          res.writeHead(200, { "Content-Type": "application/json" });
          let done = 0, failed = 0;
          for (const t of todo) {
            try { (await embedCover(t.file, t.cover))?.cover ? done++ : failed++; }
            catch { failed++; }
          }
          return res.end(JSON.stringify({
            ok: true, done, failed,
            skippedMp3: rows.filter((t) => t.cover && /\.mp3$/i.test(t.file)).length,
            skippedNativeWav: rows.filter((t) => t.cover && isNativeLibraryWav(t.file)).length,
            library: await library.list(),
          }));
        }
        if (b.action === "pause") {
          art.setPaused(b.value);
          return json(res, 200, { ok: true, ...art.status() });
        }
        return json(res, 400, { error: "Unknown action." });
      } catch (err) {
        return json(res, 400, { error: String(err.message || err) });
      }
    }

    /**
     * Stem separation — the setting and the manual trigger.
     *
     * Separation runs on the SAME idle-drain queue as cover art, so it can never
     * delay music: both wait for the generation queue to empty.
     */
    if (p === "/api/stems" && req.method === "POST") {
      let b;
      try { b = await readBody(req, 1024 * 1024); } catch (err) {
        return json(res, err.tooBig ? 413 : 400, { error: err.tooBig ? `That request is too large (${err.message}).` : "could not read that body as JSON" });
      }
      if (b.action === "when") {
        if (!["off", "all", "starred", "liked"].includes(b.value)) {
          return json(res, 400, { error: "Must be off, all, starred or liked." });
        }
        config.stems.when = b.value;
        savePrefs();
        return json(res, 200, { ok: true, stems: config.stems });
      }
      /* WHICH PYTHON SEPARATES STEMS: Settings > Songs > "stem separation
       * python" and the stems_python tool (answerStemsPython, above). */
      if (b.action === "python") return answerStemsPython(req, res, b);
      /* SEPARATE ONE SONG. This runs demucs, so only Studio's page or a local
       * client may ask (the page, daw/refprofile.js and MCP all send local
       * JSON). Four answers and never ok after a refusal:
       *   409 — this machine cannot separate yet (the preflight: no python, no
       *         demucs or no PyTorch), before anything is queued (a missing
       *         file within a second, an import probe a few), with setup "stems";
       *   200 joined — the song is already being separated: that job, not a
       *         second one (a second Voice-only or Separate press used to queue
       *         another copy of the same four-minute run);
       *   200 — queued;
       *   409 refused — the queue said no, and why. */
      if (b.action === "run") {
        if (!sameOriginLocalJson(req)) {
          return json(res, 403, { error: "Separating stems runs a program on this machine, so it needs a same-origin local JSON request." });
        }
        const file = String(b.file || "");
        if (!file || file.includes("..") || file.includes("/") || file.includes("\\")) {
          return json(res, 400, { error: "bad file" });
        }
        const pre = await stemsReady();
        if (!pre?.ok) {
          return json(res, pre?.status || 409, {
            error: pre?.error || "Stem separation cannot run on this machine yet.",
            ...(pre?.setup ? { setup: pre.setup } : {}),
            python: pre?.python || config.systemPython,
            reason: pre?.reason || "stems-not-ready",
            ...(pre?.pip ? { pip: pre.pip } : {}),
          });
        }
        const running = typeof art.findJob === "function" ? art.findJob(file, "stems") : null;
        if (running) return json(res, 200, { ok: true, joined: true, jobId: running.id ?? null, ...art.status() });
        const m = library.meta.get(file) || {};
        const job = art.request({ file, title: m.title, kind: "stems", force: true, actor: prov.actorFrom(req) });
        if (!job) {
          return json(res, 409, { error: art.lastRefusal || "The queue did not take the separation.", reason: "refused", ...art.status() });
        }
        return json(res, 200, { ok: true, jobId: job.id ?? null, ...art.status() });
      }
      return json(res, 400, { error: "Unknown action." });
    }

    /** Video clips — enable flag and manual trigger. */
    if (p === "/api/video" && req.method === "POST") {
      /* A DOOR THAT CHOOSES WHAT RUNS: the engine, and a render. Studio's own
       * page or a local client only (sameOriginLocalJson, which the page's,
       * make_clip's and the Video Lab's posts all satisfy), and a body capped
       * before it is parsed: a request is a description and a few names. */
      if (!sameOriginLocalJson(req)) {
        return json(res, 403, { error: "Video settings and renders are only accepted from Studio's own page or a local client." });
      }
      let b;
      try { b = await readBody(req, 1024 * 1024); }
      catch (err) {
        return json(res, err.tooBig ? 413 : 400, { error: err.tooBig
          ? `A video request is at most 1 MB (${err.message}). Nothing was queued.` : "could not read that body as JSON" });
      }
      if (b.action === "enable") {
        config.video.enabled = !!b.value;
        // Switching the model off must not leave `when` pointing at a mode that
        // silently does nothing, and switching it on must not immediately start
        // rendering 30 s clips for every song. Off means off, both ways.
        if (!config.video.enabled) config.video.when = "off";
        savePrefs();
        return json(res, 200, { ok: true, video: { enabled: config.video.enabled, when: config.video.when } });
      }
      /**
       * Make a clip on its own terms — the Video screen.
       *
       * Distinct from `run`, which derives everything from a finished song.
       * Here the caller owns the prompt, the size, the length and optionally the
       * opening frame, and the result is not attached to any track unless they
       * say so.
       */
      /* CONTINUE A CLIP. H3 only: the source's last second (17k+5 frames) is
       * anchored as a native guide at frame 0 of a longer window, the model
       * carries on, the overlap is dropped in the graph, and ffmpeg joins the
       * two files (server/clipjoin.js). The result is a NEW clip under its own
       * id; the source is untouched and the new frames alone are kept beside
       * the join. `seconds` is the extension wished for, snapped up to a
       * multiple of 17 frames. */
      if (b.action === "extend") {
        if (!config.video.enabled) return json(res, 400, { error: "Video is switched off in Settings." });
        const name = String(b.clip || b.name || "");
        if (!name || name.includes("..") || name.includes("/") || name.includes("\\") || !/\.(mp4|webm)$/i.test(name)) {
          return json(res, 400, { error: "bad clip name" });
        }
        const src = path.join(CLIP_DIR, name);
        const st = await stat(src).catch(() => null);
        if (!st?.isFile()) return json(res, 404, { error: `No clip called ${name}.` });
        /* Looked for again once before refusing, as the video gate does. */
        const vr = videoReadyFresh("h3");
        if (!vr.ready) return json(res, 400, { error: `Continuing a clip needs MiniMax H3, which is not installed: ${vr.missing.join(", ")}` });
        try { b.loras = await checkedVideoLoras(b.loras, "h3"); }
        catch (err) { return json(res, 400, { error: err.message }); }
        const prior = clipMeta.get(name);
        /* The request's count, else the clip's own, unless the clip ran it on
         * the reference path and the plain path the continuation runs on
         * cannot: then the engine's own, said in `stepsNote` (art.js
         * extendSteps). */
        const { steps, note: stepsNote } = extendSteps(b, prior);
        /* A speed-up this count loads that is not on disk is refused here, in
         * the sentence the Video screen says, with the row that brings it,
         * before anything is staged (art.js clipSpeedupNeeded, which the runner
         * asks again). It used to queue, and the job failed in ComfyUI. */
        const missingSpeedup = clipSpeedupNeeded({ engine: "h3", steps });
        if (missingSpeedup) {
          return json(res, 400, { error: missingSpeedup.error, reason: missingSpeedup.build === 3 ? "taomate-missing" : "speedup-missing",
            needsModel: missingSpeedup.row });
        }
        const probe = await probeClip(src);
        if (probe.error) return json(res, 400, { error: `The clip could not be measured — ${probe.error}`, reason: "probe" });
        const overlap = overlapFor(probe.frames, Number(b.overlapFrames) || 22);
        if (!overlap) return json(res, 400, { error: `${name} has ${probe.frames} frames; a continuation needs at least 5.`, reason: "too-short" });
        const ext = extensionFrames(Math.min(Math.max(Number(b.seconds) || 3, 1), 20), probe.fps || videoEngine("h3").fps);
        const prompt = String(b.prompt || prior?.prompt || "").trim();
        if (!prompt) return json(res, 400, { error: "Describe what happens next — this clip carries no prompt of its own." });
        /* ⚠ THE MINORS RULE: the continuation's words, with the clip it
         * continues (and that clip's own history) as context. */
        const extendLineage = lineage([name]);
        {
          const refused = safetyRefusal({ door: "api.video.extend", actor: prov.actorFrom(req), texts: [prompt],
            context: extendLineage.texts, flags: extendLineage.flags });
          if (refused) return json(res, 422, refused);
        }
        // Staged under a content name so the engine's LoadVideo can pick it from its input folder.
        const staged = `aiplay_cont_${createHash("sha1").update(`${name}:${st.size}:${Math.round(st.mtimeMs)}`).digest("hex").slice(0, 12)}${path.extname(name).toLowerCase()}`;
        await mkdir(config.inputDir, { recursive: true });
        await writeFile(path.join(config.inputDir, staged), await readFile(src));
        const id = `v${Date.now().toString(36)}`;
        const job = art.request({
          actor: prov.actorFrom(req),
          file: `clip:${id}`,
          title: (String(b.title || "").trim() || `${prior?.title || name.replace(/\.[a-z0-9]+$/i, "")} · continued`).slice(0, 80),
          kind: "video", force: true,
          seed: Number.isFinite(b.seed) ? Number(b.seed) : Math.floor(Math.random() * 4294967296),
          video: {
            engine: "h3",
            prompt,
            seconds: (overlap + ext) / (probe.fps || 24),
            width: probe.width || videoEngine("h3").width,
            height: probe.height || videoEngine("h3").height,
            steps,
            keepAudio: b.keepAudio === false ? false : probe.hasAudio,
            continueFrom: {
              file: staged, frames: probe.frames, fps: probe.fps || 24, hasAudio: !!probe.hasAudio,
              overlapFrames: overlap, extensionFrames: ext,
            },
            extendedFrom: name,
            safetyContext: extendLineage.texts, safetyFlags: extendLineage.flags,
            bridge: typeof b.bridge === "string" && b.bridge ? requireModelName(b.bridge) : undefined,
            bridgeAlpha: Number.isFinite(Number(b.bridgeAlpha)) && b.bridgeAlpha !== "" && b.bridgeAlpha !== null
              ? Math.min(Math.max(Number(b.bridgeAlpha), 0), 1) : undefined,
            // The person's own LoRAs, [{name, strength}]; cleaned, at most eight.
            loras: videoLoras(b.loras),
          },
        });
        if (!job && art.lastRefusalBody) return json(res, 422, art.lastRefusalBody);
        return json(res, 200, {
          ok: true, id, job: job && { id: job.id }, steps, ...(stepsNote ? { stepsNote } : {}),
          overlapFrames: overlap, extensionFrames: ext, windowFrames: overlap + ext,
          extensionSeconds: Number((ext / (probe.fps || 24)).toFixed(2)),
          ...art.status(),
        });
      }
      /* THE PLAN WITHOUT THE RENDER (server/video-plain.js videoPlan): what a
       * `create` with this body would run on this card, the size, the steps,
       * sparse attention, what the size needs, and every warning or refusal it
       * would carry. Stages nothing and queues nothing, and answers with video
       * switched off too. The Video screen's Advanced line and make_clip's
       * check_only read it, so both say what a render does before it is asked
       * for. Reference names are counted, not staged. */
      if (b.action === "check") {
        if (b.h3ModelBuild !== undefined && !["auto", "w6a8"].includes(b.h3ModelBuild))
          return json(res, 400, { error: "Choose auto or w6a8 for the H3 build. Nothing was queued." });
        if (b.h3ModelBuild !== undefined && assignedTo("video"))
          return json(res, 200, { ok: false, refusal: { error: "An H3 checkpoint choice requires the built-in H3 workflow. Unassign the custom Video workflow first.", reason: "workflow-incompatible" }, warnings: [] });
        const gate = await videoWeightsGate();
        if (gate.error) return json(res, 200, { ok: false, refusal: gate.error, warnings: [] });
        /* The soundtrack is looked for (not copied), so check_only, the
         * Advanced line and create agree about a song that cannot be staged. */
        if (b.audioTrack?.name && !STAGED_SONG.test(String(b.audioTrack.name))) {
          try { await stageLibrarySong(b.audioTrack.name, { outputDir: config.outputDir, inputDir: config.inputDir, check: true }); }
          catch (err) {
            return json(res, 200, { ok: false, engine: gate.engine, refusal: { error: `${err.message} The clip would not be queued: without it there is no song under the clip and no lip-sync.`,
              reason: "song-missing", song: err.song || String(b.audioTrack.name) }, warnings: [] });
          }
        }
        let optionalH3;
        try { optionalH3 = await h3RefModService.checkRender(b, { engine: gate.engine }); }
        catch (error) { return json(res, 200, { ok: false, refusal: { error: error.message, reason: error.reason }, warnings: [] }); }
        /* Frames and a control video are named, not staged: the plan only
         * needs to know they ride. */
        const plan = videoPlan({ ...b, ...optionalH3 }, { engineKey: gate.engine, eng: videoEngine(gate.engine),
          persona: await clipPersona(b.persona), characters: await clipCharacters(),
          h3: h3Status({ gpu: gpuStatus(), ram: ramStatus(), cpuOnly: cpuOnlyEngine(), vaeMeasured: h3VaeMeasured() }),
          framed: !!(b.fromCover || b.fromUpload || b.toCover || b.toUpload || b.framed === true),
          control: !!(b.sourceVideo || b.source_video) });
        let videoControl = null, videoModels = null;
        if (!plan.refusal) {
          let picked;
          try { picked = await videoModelPatch(b, gate.engine); }
          catch (error) { picked = { error: error.message }; }
          if (picked.error) return json(res, 200, { ok: false, engine: gate.engine, refusal: { error: picked.error, reason: "video-model" }, warnings: plan.warnings || [] });
          videoModels = picked.models || null;
          try { videoControl = await videoControlService.check({ ...b, ...optionalH3 }, { engineKey: gate.engine,
            width: plan.width, height: plan.height, fps: videoEngine(gate.engine).fps,
            frames: alignFrames(plan.seconds, videoEngine(gate.engine).fps, gate.engine), customWorkflow: !!assignedTo("video"),
            models: videoModels, refImages: plan.refImages || b.refImages || [], refAudios: b.refAudios || [] }); }
          catch (error) { return json(res, 200, { ok: false, engine: gate.engine, refusal: videoControlFailure(error), warnings: plan.warnings || [] }); }
        }
        return json(res, 200, { ok: !plan.refusal, engine: gate.engine, enabled: !!config.video.enabled, ...plan, videoControl, videoModels });
      }
      if (b.action === "create") {
        if (!config.video.enabled) return json(res, 400, { error: "Video is switched off in Settings." });
        if (b.h3ModelBuild !== undefined && !["auto", "w6a8"].includes(b.h3ModelBuild))
          return json(res, 400, { error: "Choose auto or w6a8 for the H3 build. Nothing was queued." });
        if (b.h3ModelBuild !== undefined && assignedTo("video"))
          return json(res, 400, { error: "An H3 checkpoint choice requires the built-in H3 workflow. Unassign the custom Video workflow first.", reason: "workflow-incompatible" });
        /* `eng` is the engine that will really render — the setting when its
         * weights are here, whatever IS here when they are not. Everything
         * below reads it instead of config.video.engine, because a substituted
         * engine that still took the other engine's frame rule and native size
         * would be worse than the refusal it replaced. */
        /* A quick draft is the built-in H3 graph; a custom workflow would render something else under its name. */
        if (b.draft === true && assignedTo("video"))
          return json(res, 400, { error: "Quick draft needs the built-in H3 workflow. Unassign the custom Video workflow first. Nothing was queued.", reason: "workflow-incompatible" });
        const gate = await videoWeightsGate();
        if (gate.error) return json(res, 400, gate.error);
        const eng = gate.engine;
        try { b.loras = await checkedVideoLoras(b.loras, eng); }
        catch (err) { return json(res, 400, { error: err.message }); }
        /* A quick draft asked for with references is refused on what was ASKED:
         * staging below leaves out a picture that is not on disk, and the plan
         * would then see none and render a draft the person did not describe. */
        if (b.draft === true && ((Array.isArray(b.refImages) && b.refImages.some(Boolean))
          || (Array.isArray(b.refAudios) && b.refAudios.some(Boolean)) || b.persona)) {
          const why = h3DraftRefusal(videoEngine(eng), { engine: eng, refs: true });
          return json(res, 400, { error: why, reason: "draft" });
        }
        const prompt = String(b.prompt || "").trim();
        if (!prompt) return json(res, 400, { error: "Describe the clip first." });
        /* A SAVED CHARACTER, resolved FIRST, so the check below sees what will
         * really be sent: its pictures in the lineage, its words bound into the
         * prompt ("<Picture N> is Name." and its fragment, personas.js
         * bindPersonaForClip). A name the shelf does not have is refused by
         * name before anything is staged. */
        const persona = await clipPersona(b.persona);
        if (persona?.missing) return json(res, 400, { error: personaUnknown(persona.name), reason: "persona" });
        const boundPrompt = persona ? bindPersonaForClip(persona, { prompt, refImages: b.refImages }).prompt : prompt;
        /* ⚠ THE MINORS RULE, before anything is staged: the prompt with the
         * character's words bound in, with the stored prompts of every library
         * picture or clip it is handed (the opening and closing frames, the
         * waypoints, the character's pictures, the references, the driving
         * video) as context. The check moved after the character's resolution;
         * it is not skipped. */
        const clipLineage = lineage([
          b.fromCover, b.toCover,
          ...(Array.isArray(b.midUploads) ? b.midUploads : []),
          ...(persona?.refImages || []),
          ...(Array.isArray(b.refImages) ? b.refImages : []),
          b.sourceVideo || b.source_video,
        ]);
        {
          const refused = safetyRefusal({ door: "api.video.create", actor: prov.actorFrom(req), texts: [boundPrompt],
            context: clipLineage.texts, flags: clipLineage.flags });
          if (refused) return json(res, 422, refused);
        }

        /* Opening and closing frames have to be readable by LoadImage, which only
         * looks in ComfyUI's input directory — so a cover living in output/covers
         * has to be copied there first. Copied, not moved: the library still
         * needs it. The name is content-addressed, so picking the same cover
         * twice reuses one file instead of filling the input directory. */
        const stageFrame = async (cover) => {
          if (!cover) return undefined;
          /* Covers OR standalone images.
           *
           * ⚠ This looked in the cover folder alone, so nothing made on the
           * Images screen could ever be used as an opening frame — which is
           * most of the reason that screen exists. The two live in different
           * folders because a cover belongs to a song and an image belongs to
           * nobody; that is a storage decision and was never meant to become a
           * capability boundary. Covers are tried first, so a name that somehow
           * exists in both keeps the meaning it always had. */
          const base = path.basename(String(cover));
          let src = path.join(COVER_DIR, base);
          try {
            await stat(src);
          } catch {
            src = path.join(IMAGE_DIR, base);
          }
          await stat(src);
          const name = `aiplay_frame_${createHash("sha1").update(src).digest("hex").slice(0, 10)}${path.extname(src)}`;
          await mkdir(config.inputDir, { recursive: true });
          await writeFile(path.join(config.inputDir, name), await readFile(src));
          return name;
        };
        /* An uploaded frame is ALREADY in the input directory — /api/frame put it
         * there and named it. So it bypasses stageFrame, which exists only to
         * copy covers out of the output folder. It is still validated: only a
         * name this server itself minted is accepted, so the render route cannot
         * be talked into loading an arbitrary path. */
        const staged = (v) => {
          if (!v) return undefined;
          const nm = path.basename(String(v));
          return /^aiplay_frame_[0-9a-f]{12}\.(png|jpg|webp)$/.test(nm) ? nm : undefined;
        };

        // Validate options before staging any references; the shared media/node
        // check below uses the actual render plan in both check and create.
        let controlOptions;
        try { controlOptions = h3ControlOptions(b); }
        catch (error) { return json(res, 400, videoControlFailure(error)); }
        const control = { video: controlOptions?.source || null, patch: null,
          strength: controlOptions?.strength ?? 1, start: controlOptions?.start ?? 0, end: controlOptions?.end ?? 1 };
        let firstFrame, lastFrame, midFrames = [], refImages = [], refAudios = [], audioTrack, personaStaged = null, personaLost = 0;
        /* A song that could not be staged (songstage.js): the soundtrack is
         * refused below, a reference audio is said as a warning. */
        let songRefusal = null;
        const refAudioLost = [];
        try {
          firstFrame = staged(b.fromUpload) || await stageFrame(b.fromCover);
          // A closing frame is a separate choice from the loop tick. `loop`
          // means "end where you started" and the graph derives it from the
          // opening frame, so an explicit closing frame is only read when the
          // clip is NOT a loop — otherwise the two would contradict each other.
          if (!b.loop) lastFrame = staged(b.toUpload) || await stageFrame(b.toCover);
          /* Waypoints. Staged the same way as the two ends, and capped at four:
           * a guide every few frames leaves the sampler no room to move and the
           * clip degrades into a crossfade of stills. One bad name here should
           * drop that picture, not fail the whole clip. */
          const wanted = Array.isArray(b.midUploads) ? b.midUploads.slice(0, 4) : [];
          midFrames = (await Promise.all(wanted.map(async (v) => {
            try { return staged(v) || await stageFrame(v); } catch { return undefined; }
          }))).filter(Boolean);
          /* REFERENCES — H3's ref2va path. Pictures the prompt can call
           * <Picture 1>…, audio it can call <Audio 1>…. Staged like the frames;
           * a bad name drops that reference rather than failing the clip. */
          const wantedRefs = Array.isArray(b.refImages) ? b.refImages.slice(0, 9) : [];
          /* One resolver for every reference picture: a name /api/frame minted
           * (already in ComfyUI's input folder: a picture uploaded on Pictures,
           * which is what a character saved from uploads holds), else a library
           * picture copied there. */
          const stageRef = async (v) => { try { return staged(v) || await stageFrame(v); } catch { return undefined; } };
          refImages = (await Promise.all(wantedRefs.map(stageRef))).filter(Boolean);
          /* The character's pictures, staged the same way and only the ones
           * that can ride (personas.js stagePersonaForClip); one that cannot be
           * found drops out and the reply says so (persona-missing). */
          ({ persona: personaStaged, lost: personaLost } = await stagePersonaForClip(persona, { own: refImages.length, stage: stageRef }));
          /* Ref audio: an upload this server named, or a song straight out of
           * the library. A library file is copied into ComfyUI's input dir the
           * same way a cover is — content of the graph, not a path, so the
           * render route still cannot be talked into reading anywhere else. */
          /* An upload /api/refaudio named, or a Library song by its file name
           * (songstage.js: any name the Library lists, brackets, commas,
           * accents and .opus included; never a path). */
          const stagedAud = (v) => {
            if (!v) return undefined;
            const nm = String(v);
            return STAGED_SONG.test(nm) ? nm : undefined;
          };
          const stageSong = (name) => stageLibrarySong(name, { outputDir: config.outputDir, inputDir: config.inputDir });
          const wantedAuds = Array.isArray(b.refAudios) ? b.refAudios.slice(0, 3) : [];
          const audsStaged = await Promise.all(wantedAuds.map(async (a) => {
            if (!a) return undefined;
            const start = Math.min(Math.max(Number(a.start) || 0, 0), 7200);
            try {
              const name = stagedAud(a.name) || await stageSong(a.name);
              return name ? { name, start } : undefined;
            } catch (err) { return { lost: err.song || String(a.name || "") }; }
          }));
          refAudios = audsStaged.filter((a) => a && !a.lost);
          refAudioLost.push(...audsStaged.filter((a) => a?.lost).map((a) => a.lost));
          /* SONG UNDER THE CLIP, both engines — one audio the clip is generated
           * ON: its latent is frozen during sampling and the output's sound IS
           * this segment; on H3 it is also anchored at frame 0, so the model
           * hears the vocal (frozen + anchored = lip-sync). Staged exactly like
           * a reference audio. NEVER DROPPED UNSAID: a render is minutes and the
           * song is the lip-sync, so one that cannot be staged refuses the clip
           * with its name (it used to render without it, the plan still saying
           * "+ song (lip-sync)"). */
          if (b.audioTrack && b.audioTrack.name) {
            const start = Math.min(Math.max(Number(b.audioTrack.start) || 0, 0), 7200);
            try {
              const name = stagedAud(b.audioTrack.name) || await stageSong(b.audioTrack.name);
              if (name) audioTrack = { name, start };
            } catch (err) {
              songRefusal = { error: `${err.message} The clip was not queued: without it there is no song under the clip and no lip-sync.`,
                reason: "song-missing", song: err.song || String(b.audioTrack.name) };
            }
          }
        } catch {
          return json(res, 400, { error: "That cover image is not on disk." });
        }
        if (songRefusal) return json(res, 400, songRefusal);
        /* THE PLAN (server/video-plain.js videoPlan), on the references that
         * really staged. References are an H3 capability: FastH3 was distilled
         * without them, and every LTX node that takes an image pins it to a
         * frame index. So on those a clip WITH references is refused, in the
         * sentence the Video screen's reference slots and make_clip show,
         * rather than rendered without them. A <Picture n> / <Audio n> nothing
         * answers is taken out of the description and said, never sent as
         * plain words; a Fast render with references runs the reference
         * build's own step count; a render naming no size gets this card's
         * size. Each change is a warning in the reply. */
        let optionalH3;
        try { optionalH3 = await h3RefModService.checkRender(b, { engine: eng }); }
        catch (error) { return json(res, error.status || 400, { error: error.message, reason: error.reason }); }
        /* The plan reads what really staged: the soundtrack too, so a receipt
         * never says "+ song (lip-sync)" for a song the render does not carry. */
        const plan = videoPlan({ ...b, ...optionalH3, refImages, refAudios, audioTrack }, { engineKey: eng, eng: videoEngine(eng),
          persona: personaStaged,
          h3: h3Status({ gpu: gpuStatus(), ram: ramStatus(), cpuOnly: cpuOnlyEngine(), vaeMeasured: h3VaeMeasured() }), framed: !!(firstFrame || lastFrame),
          control: !!control.video });
        if (plan.refusal) return json(res, 400, { error: plan.refusal.error, reason: plan.refusal.reason,
          ...(plan.refusal.needsModel ? { needsModel: plan.refusal.needsModel } : {}) });
        const picked = await videoModelPatch(b, eng);
        if (picked.error) return json(res, 400, { error: picked.error });
        let videoControl;
        try {
          videoControl = await videoControlService.check({ ...b, ...optionalH3 }, { engineKey: eng,
            width: plan.width, height: plan.height, fps: videoEngine(eng).fps,
            frames: alignFrames(plan.seconds, videoEngine(eng).fps, eng), customWorkflow: !!assignedTo("video"),
            models: picked.models || null, refImages: plan.refImages || refImages || [], refAudios });
          if (videoControl) control.patch = videoControl.patch;
        } catch (error) { return json(res, 400, videoControlFailure(error)); }
        /* What the render really carries: the request's references, then the
         * character's (bound in plan.prompt). A character picture that could
         * not be found is said, not dropped unsaid. */
        refImages = plan.refImages || refImages;
        if (persona && personaLost > 0) {
          plan.warnings.push({ id: "persona-missing", text: personaMissing(persona.name, personaLost) });
        }
        /* A reference audio that could not be staged rides without it, and the
         * reply says which (it was dropped unsaid). */
        if (refAudioLost.length) {
          plan.warnings.push({ id: "ref-audio-missing", text: `${refAudioLost.length === 1 ? "A reference audio was" : `${refAudioLost.length} reference audios were`} left out: ${refAudioLost.map((n) => `"${n}"`).join(", ")} ${refAudioLost.length === 1 ? "is" : "are"} not a song in the Library's folder.` });
        }
        /* Soundtrack works on BOTH engines now. LTX freezes the audio latent
         * (measured r=0.995 mel); H3 freezes AND anchors so the DiT can read
         * the vocal while the output plays the real track (measured r=0.984
         * waveform on the freeze). No refusal left on this axis. */

        const id = `v${Date.now().toString(36)}`;
        const job = art.request({
          actor: prov.actorFrom(req),
          // No track to belong to, so it carries a pseudo-file. #clip names the
          // output after it and library.remember is never called for these.
          file: `clip:${id}`,
          title: String(b.title || "").trim() || prompt.slice(0, 48),
          kind: "video", force: true,
          // An explicit seed makes a clip reproducible; a rolled one is RECORDED in
          // the metadata, so "I liked that, give me another like it" still works.
          seed: Number.isFinite(b.seed) ? Number(b.seed) : Math.floor(Math.random() * 4294967296),
          video: {
            // Carried on the job so a queued clip keeps the engine it was made
            // with, even if the setting changes while it waits for the GPU.
            // The RESOLVED one: what actually renders, not what the setting
            // says, so the provenance record names the model that made the file.
            engine: eng,
            h3ModelBuild: b.h3ModelBuild ?? config.video.h3ModelBuild,
            h3ModelBuildExplicit: b.h3ModelBuild !== undefined,
            /* Undefined unless something was named — see videoModelPatch. */
            models: picked.models || undefined,
            // The plan's: unanswered reference tags taken out (and said).
            prompt: plan.prompt,
            firstFrame,
            lastFrame,
            // Only meaningful on the guided path, which needs both ends. The
            // graph ignores them otherwise rather than half-applying them.
            midFrames,
            // H3 only — refused above for LTX rather than silently dropped.
            refImages,
            refAudios,
            refMods: optionalH3.refMods,
            refModOptions: optionalH3.refModOptions,
            h3Tweaks: optionalH3.h3Tweaks,
            /* Video-to-video. Resolved and refused above: by here either both
             * the clip and the patch are real, or neither is set. */
            controlVideo: control.video,
            controlPatch: control.patch,
            controlStrength: control.strength,
            controlStart: control.start,
            controlEnd: control.end,
            videoControl,
            // Song under the clip, both engines (H3: frozen + anchored = lip-sync).
            audioTrack,
            /* ⚠ Defaults come from the ENGINE, not from `config.video`.
             *
             * `config.video.seconds`, `.width`, `.height` and `.steps` do not
             * exist — every one of them lives on the selected engine, because
             * H3's native 1344x768 is not a legal LTX size. Reading them here
             * gave `undefined`, and `Math.max(undefined, 256)` is NaN, which
             * JSON-encodes as `null` and reached ComfyUI as
             * "Failed to convert an input value to a INT value: height, None".
             *
             * Invisible until now because the Video screen always sends all
             * four explicitly — so the default path had never once run. The
             * first caller to omit them was an MCP client, and all four of its
             * clips failed validation before a single frame was rendered. */
            /* The plan's, which clamps as this did and, for a render that names
             * no size, starts at this card's tier (and says so). */
            seconds: plan.seconds,
            /* 3840, not 1920. Native resolution retains detail an upscaler can
             * only invent, so the ceiling is the hardware's rather than a round
             * number's — and the honest limit here is TIME and free system RAM,
             * not VRAM: both engines stream weights from pinned host memory.
             * The render deadline already scales with pixels x frames, so a big
             * ask gets a big budget instead of being killed mid-render. */
            width: plan.width,
            height: plan.height,
            // A fixed-schedule distillation (FastH3) records the steps it will run;
            // the reference path runs its build's own count (the plan says so).
            steps: videoEngine(eng).fixedSteps || plan.steps,
            /* H3's sparse attention for this render ("sol-attn" | "off"); unset
             * means the saved setting. art.js videoSparse() decides with the
             * engine's answer, and the graph takes it on the Fast setting only. */
            sparse: b.sparse === "sol-attn" || b.sparse === "off" ? b.sparse : undefined,
            /* A quick draft, only when the request named it and the plan took it. */
            draft: plan.draft === true ? true : undefined,
            keepAudio: b.keepAudio !== false,
            // FastH3's dense attention backend; anything else means its default.
            attention: b.attention === "kitchen" || b.attention === "pytorch" ? b.attention : undefined,
            negative: typeof b.negative === "string" ? b.negative.slice(0, 500) : undefined,
            // One dial for both CFG scales — see videoGraphLtx for why they must
            // not be settable apart.
            guidance: Number.isFinite(b.guidance) ? Math.min(Math.max(b.guidance, 1), 8) : undefined,
            guideStrength: Number.isFinite(b.guideStrength)
              ? Math.min(Math.max(b.guideStrength, 0.1), 1) : undefined,
            // Same picture at both ends. Measured: it still animates in between
            // (mid-clip divergence 6.00) and returns home (1.62), because the
            // guides sit at strength 0.7 rather than pinning at 1.0.
            loop: !!b.loop,
            /* The conditioning bridge, per render: an adapter file name (or "off")
             * and a strength 0–1. Absent = the Video panel's setting. */
            bridge: typeof b.bridge === "string" && b.bridge ? requireModelName(b.bridge) : undefined,
            bridgeAlpha: Number.isFinite(Number(b.bridgeAlpha)) && b.bridgeAlpha !== "" && b.bridgeAlpha !== null
              ? Math.min(Math.max(Number(b.bridgeAlpha), 0), 1) : undefined,
            // The person's own LoRAs, [{name, strength}]; cleaned, at most eight.
            loras: videoLoras(b.loras),
            safetyContext: clipLineage.texts, safetyFlags: clipLineage.flags,
          },
        });
        if (!job && art.lastRefusalBody) return json(res, 422, art.lastRefusalBody);
        return json(res, 200, { ok: true, id, job: job && { id: job.id }, warnings: plan.warnings, ...art.status(),
          character: plan.character ?? null, sampler: plan.sampler ?? null });
      }

      if (b.action === "engine") {
        const e = String(b.value || "");
        if (!config.video.engines[e]) return json(res, 400, { error: "Unknown engine." });
        /* Refuse an engine whose weights are absent. Otherwise the choice looks
         * accepted and every render fails inside a ComfyUI node minutes later,
         * detached from the click that caused it. */
        /* One map, in models.js, rather than this ternary retyped at each of
         * the three places that needed it. A third engine added to config.js
         * used to silently resolve to "video" here — H3's capability — and
         * report H3's download size for a model that is not H3. */
        const capId = MODEL_TO_CAPABILITY[e];
        const cap = (await models.status()).find((c) => c.id === capId);
        /* Refused only when the RENDERER cannot run it (videoReady: the files
         * config.js resolved, stand-ins included). The Models row alone said
         * "not downloaded" for an H3 missing one optional speed-up, and for an
         * LTX holding the template's VAE, and left FastH3 the only choice. */
        if (cap && !cap.ready && !videoReadyFresh(e).ready) {
          /* Never "0.0 GB" (setF): under 0.05 GB the size is said in MB. */
          const gb = downloadSize(cap.totalBytes - cap.haveBytes);
          return json(res, 400, {
            /* A gated engine gets the hand-fetch, not "open the Models screen"
             * — there is no button there for it, which is the whole reason this
             * app pointed a fresh install at a dead end for as long as it did. */
            error: cap.gated
              ? `${config.video.engines[e].label} cannot be downloaded by Studio (${gb}, access-gated repository). ${cap.gated.how}`
              : `${config.video.engines[e].label} is not downloaded yet (${gb} missing). Open the Models screen.`,
            needsModel: cap.gated ? null : capId,
            capability: capId,
            gated: cap.gated || null,
          });
        }
        config.video.engine = e;
        savePrefs();
        return json(res, 200, { ok: true, video: { engine: e, enabled: config.video.enabled } });
      }

      if (b.action === "when") {
        const v = String(b.value || "off");
        if (!["off", "all", "starred", "liked"].includes(v)) return json(res, 400, { error: "bad mode" });
        if (v !== "off" && !config.video.enabled) {
          return json(res, 400, { error: "Switch the H3 model on before choosing when clips are made." });
        }
        config.video.when = v;
        savePrefs();
        return json(res, 200, { ok: true, video: { enabled: config.video.enabled, when: v } });
      }
      if (b.action === "run") {
        if (!config.video.enabled) return json(res, 400, { error: "Video is switched off in Settings." });
        /* Check the weights are actually here. Without this the job is queued,
         * runs 30 s later, and fails inside a ComfyUI node — so the error shows
         * up detached from the click that caused it, saying something about a
         * missing safetensors rather than "open the Models screen". */
        const gate = await videoWeightsGate();
        if (gate.error) return json(res, 400, gate.error);
        const file = String(b.file || "");
        if (!file || file.includes("..") || file.includes("/") || file.includes("\\")) {
          return json(res, 400, { error: "bad file" });
        }
        const m = library.meta.get(file) || {};
        const queued = art.request({ file, title: m.title, caption: m.caption, seed: m.seed, kind: "video", force: true });
        /* No typed prompt here: the caption becomes one, and the queue checks
         * THAT under the minors rule. */
        if (!queued && art.lastRefusalBody) return json(res, 422, art.lastRefusalBody);
        return json(res, 200, { ok: true, ...art.status() });
      }
      return json(res, 400, { error: "Unknown action." });
    }

    /**
     * Settings that outlive the process.
     *
     * Only the ones that genuinely have to persist live here — where ComfyUI is
     * and where songs go. Everything else in Settings is a runtime toggle and
     * belongs in memory, because a per-session choice that silently survives a
     * restart is its own kind of confusing.
     *
     * Neither takes effect until the engine restarts, and this says so rather
     * than pretending otherwise: `--output-directory` is a launch argument.
     */
    /* Cover-art preferences: which engine paints the library's thumbnails,
     * and the style line every auto cover prompt opens with. Takes effect on
     * the NEXT cover — nothing needs a restart. */
    if (p === "/api/artconfig" && req.method === "GET") {
      await machineDefaults().catch(() => null);   // an unchosen engine follows the disk
      return json(res, 200, {
        engine: config.art.engine, checkpoint: config.art.checkpoint,
        quality: config.art.quality, style: config.art.style,
        styleDefault: config.artStyleDefault,
        /* The Images screen's engine (a picture with none named), and which
         * of the two somebody chose rather than the machine. */
        imageEngine: config.image.engine,
        chosen: { engine: prefChosen("art", "engine"), imageEngine: prefChosen("image", "engine") },
      });
    }
    if (p === "/api/artconfig" && req.method === "POST") {
      /* This door chooses what paints every cover and every picture made with
       * no engine named, and saves it: Studio's own page or a local client
       * only, asked before the body is read (cross-origin-doors_test.js). */
      if (!sameOriginLocalJson(req)) return json(res, 403, { error: "Picture and cover settings are only accepted from Studio's own page or a local client." });
      /* A few settings, never a file: capped at 64 KB before JSON.parse, as /api/cloud is. */
      let b;
      try { b = await readBody(req, 64 * 1024); } catch (err) {
        return json(res, err.tooBig ? 413 : 400, { error: err.tooBig ? `That request is too large (${err.message}).` : "could not read that body as JSON" });
      }
      const answer = () => ({ ok: true, engine: config.art.engine, checkpoint: config.art.checkpoint,
        quality: config.art.quality, style: config.art.style, imageEngine: config.image.engine,
        chosen: { engine: prefChosen("art", "engine"), imageEngine: prefChosen("image", "engine") } });
      /* "auto" (Settings' "Let Studio pick", set_image_engine engine "auto"):
       * forget the choice, so the machine picks from the disk again. */
      if (b.engine === "auto" || b.imageEngine === "auto") {
        if (b.engine === "auto") forgetPref("art", "engine");
        if (b.imageEngine === "auto") forgetPref("image", "engine");
        defaultsCache.at = 0;
        await machineDefaults().catch(() => null);
        savePrefs();
        return json(res, 200, answer());
      }
      /* The Images screen's engine, remembered when the person picks it there
       * (or set_image_engine with use_for "pictures"). Kept even when its
       * files are missing: Make says what to download, and nothing switches. */
      if (b.imageEngine !== undefined) {
        /* config.js's own check for the saved value (the covers' list minus "checkpoint"). */
        if (!PREF_PATHS.find(([g, k]) => g === "image" && k === "engine")[2](b.imageEngine)) {
          return json(res, 400, { error: "imageEngine must be flux2 | zimage | zimage-base | anima | ideogram4 | krea2 | qwen-image-2.1 | moss-image | ming-image (your own model file is picked per picture)" });
        }
      }
      if (b.engine !== undefined) {
        if (!["flux2", "zimage", "zimage-base", "anima", "ideogram4", "krea2", "qwen-image-2.1", "moss-image", "ming-image", "checkpoint"].includes(b.engine)) {
          return json(res, 400, { error: "engine must be flux2 | zimage | zimage-base | anima | ideogram4 | krea2 | qwen-image-2.1 | moss-image | ming-image | checkpoint" });
        }
        if (b.engine === MING_IMAGE_ENGINE) {
          try { await readMingImageGraph({ prompt: "Cover readiness check" }, { config, engine: engineDoor }); }
          catch (err) { return json(res, 400, { error: err.message, ...(err.needsModel ? { needsModel: err.needsModel } : {}) }); }
        }
        if (b.engine === MOSS_IMAGE_ENGINE) {
          const readiness = await mossImageStatus();
          if (!readiness.ready) return json(res, 400, readiness);
        }
        if (b.engine === QWEN_IMAGE_ENGINE) {
          const readiness = await qwenImageStatus();
          if (!readiness.ready) return json(res, 400, readiness);
        }
        if (b.engine === "krea2") {
          const cap = (await models.status()).find((c) => c.id === "imageKrea2");
          if (cap && !cap.ready) return json(res, 400, { error: `${cap.label} is not downloaded — open the Models screen first.` });
        }
        if (b.engine === "zimage" || b.engine === "zimage-base") {
          const capId = b.engine === "zimage" ? "imageZImage" : "imageZImageBase";
          const cap = (await models.status()).find((c) => c.id === capId);
          if (cap && !cap.ready) return json(res, 400, { error: `${cap.label} is not downloaded — open the Models screen first.` });
        }
        if (b.engine === "ideogram4") {
          const cap = (await models.status()).find((c) => c.id === "imageIdeogram");
          if (cap && !cap.ready) return json(res, 400, { error: "Ideogram 4 is not downloaded — open the Models screen first. And mind its NON-COMMERCIAL licence before making it the library default." });
        }
        /* Apply on the covers card posts the engine with the style line; the
         * machine's own pick sent back unchanged is not a choice to freeze.
         * Picked on purpose it is: `choose` (the card when its engine was
         * touched, set_image_engine always) remembers even the machine's pick. */
        if (b.choose === true || b.engine !== config.art.engine || prefChosen("art", "engine")) config.art.engine = b.engine;
      }
      if (b.checkpoint !== undefined) {
        let nm = b.checkpoint === null ? null : requireModelName(b.checkpoint);
        if (nm) {
          const found = findShelfModel(await scanBases(await modelBases()), "checkpoints", nm);
          if (!found) return json(res, 400, { error: `No such checkpoint: ${nm}` });
          nm = found.name;
        }
        config.art.checkpoint = nm;
      }
      if (config.art.engine === "checkpoint" && !config.art.checkpoint) {
        return json(res, 400, { error: "Pick which checkpoint file paints the covers." });
      }
      if (b.quality !== undefined) {
        if (!["default", "quality"].includes(b.quality)) return json(res, 400, { error: "quality must be default | quality" });
        config.art.quality = b.quality;
      }
      if (b.style !== undefined) {
        const st = String(b.style).trim();
        if (!st || st.length > 1500) return json(res, 400, { error: "The style line must be 1-1500 characters." });
        config.art.style = st;
      }
      if (b.imageEngine !== undefined) config.image.engine = b.imageEngine;   // checked above, applied with the rest
      defaultsCache.at = 0;   // the covers line says "you" from the next read
      savePrefs();
      return json(res, 200, answer());
    }

    /**
     * The music engine, chosen and REMEMBERED.
     *
     * ⚠ THE CHOICE WAS CLIENT-ONLY UNTIL THIS EXISTED, which is subtler than it
     * sounds: `config.music.engine` was already in PREF_PATHS and /api/status
     * already served it, so the round trip LOOKED complete from both ends — the
     * page paints the saved engine on load, and the select updates
     * `state.musicEngine` on change. Nothing carried the change back, so
     * picking YuE2 and reloading returned you to MiniMax with no error to
     * explain it. The video engine has posted its choice since it shipped
     * (/api/video, action "engine"); this is the same shape for the same reason.
     *
     * The readiness check is not decoration. Accepting an engine whose weights
     * are absent makes the click look successful and the render fail minutes
     * later inside a subprocess, detached from the cause. MODEL_TO_CAPABILITY
     * is consulted rather than a ternary, because a third engine added to
     * config.js must not silently resolve to another engine's capability — that
     * is exactly how the video path once reported H3's download size for a
     * model that was not H3.
     */
    if (p === "/api/music" && req.method === "POST") {
      /* Every action here chooses what runs or saves a file name (the model,
       * its build, the LoRAs, "auto"), and its "model" action switches the
       * paid hosted engine on or off: Studio's own page or a local client
       * only, asked before the body is read (cross-origin-doors_test.js). */
      if (!sameOriginLocalJson(req)) return json(res, 403, { error: "Music settings are only accepted from Studio's own page or a local client." });
      /* A model choice and a few names, never a file: capped at 64 KB before JSON.parse. */
      let b;
      try { b = await readBody(req, 64 * 1024); } catch (err) {
        return json(res, err.tooBig ? 413 : 400, { error: err.tooBig ? `That request is too large (${err.message}).` : "could not read that body as JSON" });
      }
      /* THE MUSIC MODEL PICKER: an engine and its build in one choice. A build
       * that cannot render here is refused at the click; native YuE2 GGUF may be
       * chosen while not installed, because choosing it is how its setup panel
       * is reached (and it downloads nothing). */
      /* LOAD / UNLOAD — optional; nothing needs them. The first song loads its
       * model and a different model unloads the old one (jobs.js). Load exists
       * to take the wait out of the first song; Unload gives the card and the
       * RAM back without stopping Studio. */
      if (b.action === "unload" || b.action === "load") {
        if (jobs.current || jobs.queue.length) return json(res, 409, { error: "Wait for the current song to finish first." });
        if (!comfy.ready) return json(res, 409, { error: "ComfyUI is not running yet." });
        if (art.current || art.queue.length) return json(res, 409, { error: "Wait for the picture, clip or other queued artwork to finish first." });
        const card = await engineDoor.status().catch(() => null);
        if (!card?.ready || card.running?.length || Number(card.queue?.running || 0) || Number(card.queue?.pending || 0)) {
          return json(res, 409, { error: "The engine is busy or unavailable. Load and Unload require an idle engine." });
        }
        if (b.action === "unload") return json(res, 200, { ok: true, report: await jobs.unloadModels(), ...jobs.snapshot() });
        if (config.music.engine === "ace-step15") {
          /* One second, one step, no planner: the DiT, both encoders and the VAE
           * go into ComfyUI. Saved as a preview, never a song. */
          const ace = await aceShelf();
          const dit = ace.dits.includes(config.music.aceModel) ? config.music.aceModel : ace.dits[0];
          if (!dit || !ace.ready) return json(res, 400, { error: `ACE-Step 1.5 is not ready (${ace.missing || "no DiT on a shelf"}).` });
          const aceKey = `ace-step15:${dit}`;
          if (jobs.loaded && jobs.loaded.key !== aceKey) await jobs.unloadModels();
          const g = buildAceStep15Graph({ caption: "warm-up", lyrics: "[Instrumental]", duration: 1, steps: 1, codes: false,
            dit, lm: ace.lm, seed: Date.now() % 4294967296, prefix: "aiplay_warmup",
            lora: config.music.aceLora, loraStrength: config.music.aceLoraStrength });
          for (const n of Object.values(g)) {
            if (/^Save/.test(n.class_type || "")) { n.class_type = "PreviewAudio"; n.inputs = { audio: n.inputs.audio }; }
          }
          const t1 = Date.now();
          const r1 = await engineDoor.run({ graph: g, actor: prov.actorFrom(req), via: "music.load", label: "Load ACE-Step 1.5 into ComfyUI", adopt: false });
          const st1 = r1?.status ?? r1?.result?.status;
          if (st1 && st1 !== "completed") return json(res, 500, { error: `Loading failed: ${r1?.error || r1?.result?.error || st1}` });
          jobs.markLoaded(aceKey);
          const sec = Math.round((Date.now() - t1) / 1000);
          console.log(`  [music] loaded ${aceKey} into ComfyUI in ${sec} s`);
          return json(res, 200, { ok: true, seconds: sec, ...jobs.snapshot() });
        }
        if (config.music.engine !== "yue2-comfy" || !config.music.yue2Checkpoint) {
          return json(res, 400, { error: "Load now is for YuE2 or ACE-Step through ComfyUI. Other models load with their first song." });
        }
        let warmCheckpoint = config.music.yue2Checkpoint;
        if (!config.remoteOnly) {
          const found = findShelfModel(await scanBases(await modelBases()), "checkpoints", warmCheckpoint);
          if (!found) return json(res, 400, { error: "Pick an installed YuE2 checkpoint before loading.", reason: "weights-missing" });
          const checked = await yue2CheckpointInspector(engineDoor)(found.full);
          if (!checked.available) return json(res, 400, { error: checked.note, reason: checked.reason });
          warmCheckpoint = found.name;
        }
        const key = `yue2-comfy:${warmCheckpoint}`;
        if (jobs.loaded && jobs.loaded.key !== key) await jobs.unloadModels();
        /* A one-second render with no score plan and one step: enough to put
         * the language model, the audio model and the VAE into ComfyUI. The
         * save node becomes PreviewAudio, which writes to ComfyUI's TEMP
         * folder — a warm-up must never become a song or a library row. */
        /* Fused style adapters require a full score plan. Load their base here;
         * their saved pair remains available for the next full song. Ordinary
         * adapters retain the existing warm-up behaviour. */
        const fusedStyle = yue2StyleAdapterFor(config.music.yue2Lora) || yue2StyleAdapterFor(config.music.yue2LoraClip);
        const graph = buildYue2ComfyGraph({
          caption: "warm-up", lyrics: "", cot: "off", maxDuration: 1, steps: 1,
          checkpoint: warmCheckpoint, seed: Date.now() % 4294967296, prefix: "aiplay_warmup",
          lora: fusedStyle ? null : config.music.yue2Lora, loraStrength: config.music.yue2LoraStrength,
          loraClip: fusedStyle ? null : config.music.yue2LoraClip, loraClipStrength: config.music.yue2LoraClipStrength,
        });
        for (const n of Object.values(graph)) {
          if (/^Save/.test(n.class_type || "")) { n.class_type = "PreviewAudio"; n.inputs = { audio: n.inputs.audio }; }
        }
        const t0 = Date.now();
        const r = await engineDoor.run({ graph, actor: prov.actorFrom(req), via: "music.load", label: "Load YuE2 into ComfyUI", adopt: false });
        const status = r?.status ?? r?.result?.status;
        if (status && status !== "completed") return json(res, 500, { error: `Loading failed: ${r?.error || r?.result?.error || status}` });
        jobs.markLoaded(key);
        const seconds = Math.round((Date.now() - t0) / 1000);
        console.log(`  [music] loaded ${key} into ComfyUI in ${seconds} s`);
        return json(res, 200, { ok: true, seconds, ...jobs.snapshot() });
      }
      /* ACE-Step's own remembered choices: the planner LM and the LoRA. Each is
       * checked against the shelves now, not saved for a later render to trip on. */
      if (b.action === "aceLm") {
        const ace = await aceShelf();
        const name = b.value ? requireModelName(b.value) : null;
        if (name && !ace.lms.includes(name)) return json(res, 400, { error: `${name} is not in a text_encoders folder.` });
        config.music.aceLm = name;
        musicChoicesCache.at = 0;
        savePrefs();
        return json(res, 200, { ok: true, music: { aceLm: config.music.aceLm } });
      }
      if (b.action === "aceLora") {
        const raw = b.value == null ? "" : String(b.value).trim();
        let name = raw ? requireModelName(raw) : null;
        if (name) {
          const shelf = await scanBases(await modelBases());
          name = findShelfModel(shelf, "loras", name)?.name || name;
          if (!/\.safetensors$/i.test(name) || !shelf.some((f) => f.folder === "loras" && f.name === name)) {
            return json(res, 400, { error: `${bareName(name)} is not in a loras folder.` });
          }
        }
        config.music.aceLora = name;
        if (Number.isFinite(Number(b.strength))) config.music.aceLoraStrength = Math.min(Math.max(Number(b.strength), -4), 4);
        savePrefs();
        return json(res, 200, { ok: true, music: { aceLora: config.music.aceLora, aceLoraStrength: config.music.aceLoraStrength } });
      }
      if (b.action === "style-adapter") {
        if (b.value === "") {
          config.music.yue2Lora = null; config.music.yue2LoraClip = null;
          savePrefs();
          return json(res, 200, { ok: true, music: { yue2Lora: null, yue2LoraClip: null } });
        }
        if (config.music.engine !== "yue2-comfy") return json(res, 400, { error: "Choose YuE2 ComfyUI before selecting this adapter." });
        const shelf = await scanBases(await modelBases());
        const installed = findShelfModel(shelf, "loras", requireModelName(b.value));
        if (!installed)
          return json(res, 400, { error: "This adapter is not installed. Add it to a loras folder, then refresh LoRAs." });
        const adapter = yue2StyleAdapterFromProbe(installed.name, await probeShelfLora(installed));
        if (!adapter) return json(res, 400, { error: "Choose a fused YuE2 adapter with planner and audio weights." });
        config.music.yue2Lora = installed.name;
        config.music.yue2LoraClip = installed.name;
        config.music.yue2LoraStrength = adapter.recipe?.audioStrength ?? 1;
        config.music.yue2LoraClipStrength = adapter.recipe?.plannerStrength ?? 1;
        savePrefs();
        return json(res, 200, { ok: true, music: { yue2Lora: installed.name, yue2LoraClip: installed.name,
          yue2LoraStrength: config.music.yue2LoraStrength, yue2LoraClipStrength: config.music.yue2LoraClipStrength },
          ...(adapter.recipe?.cot ? { cot: adapter.recipe.cot } : {}), styleAdapter: adapter });
      }
      if (b.action === "lora") {
        /* The Music tab's LoRA choice for YuE2 through ComfyUI, remembered.
         * null / "" clears it. The file must be on a loras shelf now; a name
         * that is not there is refused rather than saved for a later render to
         * trip over. */
        const raw = b.value == null ? "" : String(b.value).trim();
        let name = raw ? requireModelName(raw) : null;
        if (name) {
          const shelf = await scanBases(await modelBases());
          name = findShelfModel(shelf, "loras", name)?.name || name;
          if (!/\.safetensors$/i.test(name) || !shelf.some((f) => f.folder === "loras" && f.name === name)) {
            return json(res, 400, { error: `${bareName(name)} is not in a loras folder.` });
          }
        }
        config.music.yue2Lora = name;
        if (Number.isFinite(Number(b.strength))) config.music.yue2LoraStrength = Math.min(Math.max(Number(b.strength), -4), 4);
        savePrefs();
        return json(res, 200, { ok: true, music: { yue2Lora: config.music.yue2Lora, yue2LoraStrength: config.music.yue2LoraStrength } });
      }
      if (b.action === "planner-lora") {
        /* The planner's LoRA, remembered the same way as the audio one. */
        const raw = b.value == null ? "" : String(b.value).trim();
        let name = raw ? requireModelName(raw) : null;
        if (name) {
          const shelf = await scanBases(await modelBases());
          name = findShelfModel(shelf, "loras", name)?.name || name;
          if (!/\.safetensors$/i.test(name) || !shelf.some((f) => f.folder === "loras" && f.name === name)) {
            return json(res, 400, { error: `${bareName(name)} is not in a loras folder.` });
          }
        }
        config.music.yue2LoraClip = name;
        if (Number.isFinite(Number(b.strength))) config.music.yue2LoraClipStrength = Math.min(Math.max(Number(b.strength), -4), 4);
        savePrefs();
        return json(res, 200, { ok: true, music: { yue2LoraClip: config.music.yue2LoraClip, yue2LoraClipStrength: config.music.yue2LoraClipStrength } });
      }
      /* "auto": forget the choice, so the machine picks from the disk again
       * (server/fit.js defaultFor). Only ever on an explicit ask. */
      if (b.action === "engine" && b.value === "auto") {
        forgetPref("music", "engine"); forgetPref("music", "yue2Checkpoint");
        defaultsCache.at = 0;
        const d = (await machineDefaults()).find((x) => x.key === "music.engine");
        musicChoicesCache.at = 0;
        savePrefs();
        return json(res, 200, { ok: true, music: { engine: config.music.engine }, chosenBy: "machine", why: d?.why ?? null });
      }
      if (b.action === "model") {
        const choice = (await musicModelChoices(await models.status())).find((x) => x.value === String(b.value || ""));
        if (!choice) return json(res, 400, { error: "Unknown music model." });
        if (config.musicOnly && choice.engine !== "yue2-gguf" && !(choice.engine === "yue2-comfy" && comfyWanted)) {
          return json(res, 400, { error: "Start full Studio to use other engines." });
        }
        if (!choice.available && choice.engine !== "yue2-gguf") {
          return json(res, 400, { error: `${choice.label} is not ready (${choice.note}). Open the Models screen.` });
        }
        config.music.engine = choice.engine;
        if (choice.engine === "minimax-music3" && choice.precision) config.music.precision = choice.precision;
        if (choice.engine === "yue2-comfy") config.music.yue2Checkpoint = choice.checkpoint;
        if (choice.engine === "ace-step15" && choice.dit) config.music.aceModel = choice.dit;
        /* Hosted or local Music 3 is one choice here, so API mode follows it.
         * Other engines leave the switch alone: they always render locally. */
        if (choice.engine === "minimax-music3") {
          const want = !!choice.api;
          if (want !== !!config.api.enabled || (want && config.api.provider !== choice.api)) {
            /* The switch's one writer (applyApiConfig), as for /api/apimode and
             * /api/cloud. Switching it on bills nothing: each song still asks. */
            await applyApiConfig({ enabled: want, ...(want ? { provider: choice.api } : {}) });
          }
        }
        musicChoicesCache.at = 0;
        /* Choosing a different model gives the card back straight away rather
         * than at the next song. Native GGUF has no ComfyUI key, so choosing it
         * unloads too — its own runtime needs that VRAM. Never mid-render. */
        const nextKey = choice.engine === "ace-step15" && choice.dit ? `ace-step15:${choice.dit}`
          : choice.engine === "yue2-comfy" ? `yue2-comfy:${choice.checkpoint}`
          : choice.engine === "minimax-music3" ? `minimax-music3:${choice.precision}` : null;
        if (jobs.loaded && jobs.loaded.key !== nextKey && !jobs.current && !jobs.queue.length) {
          await jobs.unloadModels().catch(() => {});
        }
        defaultsCache.at = 0;
        savePrefs();
        return json(res, 200, { ok: true, music: { engine: choice.engine, precision: choice.precision } });
      }
      if (b.action === "engine") {
        const e = String(b.value || "");
        if (!config.music.engines[e]) return json(res, 400, { error: "Unknown engine." });
        if (config.musicOnly && e !== "yue2-gguf" && !(e === "yue2-comfy" && comfyWanted)) return json(res,400,{error:"Start full Studio to use other engines."});
        const capId = MODEL_TO_CAPABILITY[e];
        const cap = capId ? (await models.status()).find((c) => c.id === capId) : null;
        /* RunPod GPU mode: the ComfyUI engines' files are on the Pod, not here. */
        const onPod = config.remoteOnly && ["minimax-music3", "ace-step15", "yue2-comfy"].includes(e);
        if (e !== "yue2-gguf" && cap && !cap.ready && !onPod) {
          const gb = ((cap.totalBytes - cap.haveBytes) / 1e9).toFixed(1);
          return json(res, 400, {
            error: cap.gated
              ? `${config.music.engines[e].label} cannot be downloaded by Studio (${gb} GB, access-gated repository). ${cap.gated.how}`
              : `${config.music.engines[e].label} is not downloaded yet (${gb} GB missing). Open the Models screen.`,
            needsModel: cap.gated ? null : capId,
            capability: capId,
            gated: cap.gated || null,
          });
        }
        config.music.engine = e;
        defaultsCache.at = 0;
        savePrefs();
        return json(res, 200, { ok: true, music: { engine: e } });
      }
      /* WHICH CONFIGURATION REACHES A WANTED DURATION, and what to say about
       * it. Server-side because `fit()` is the only place that decides, and a
       * browser copy of that decision is a second opinion waiting to drift.
       *
       * The capability is read here rather than sent by the page: the card is
       * the server's fact, and a client that could assert "capability 9.0"
       * would be choosing its own rung. Cached because it cannot change while
       * the process lives.
       */
      if (b.action === "fit") {
        const eng = config.music.engines[config.music.engine];
        if (!eng || !eng.durationLadder) {
          return json(res, 400, {
            error: `${eng?.label || config.music.engine} has no configuration ladder — `
              + `its length is a parameter, not an outcome.`,
            engine: config.music.engine,
          });
        }
        const seconds = Number(b.seconds);
        const answer = fit(Number.isFinite(seconds) && seconds > 0 ? seconds : null,
                           { capability: await cudaCapability() });
        return json(res, 200, {
          ok: true,
          rung: { id: answer.rung.id, label: answer.rung.label,
                  quantization: answer.rung.quantization, offloadAr: answer.rung.offloadAr,
                  savesGib: answer.rung.savesGib, lowers: answer.rung.lowers },
          ceiling: answer.ceiling, promoted: answer.promoted,
          wantSeconds: answer.wantSeconds, info: answer.info,
          /* The ceilings travel with the answer so the slider can mark them
           * without a second request and without hardcoding 360 in the page. */
          ceilings: { generation: GENERATION_CAP_SECONDS, context: CONTEXT_SECONDS },
        });
      }
      return json(res, 400, { error: "Unknown action." });
    }

    if (p === "/api/settings" && req.method === "POST") {
      /* The rig is the folder whose ComfyUI/main.py Studio RUNS at its next
       * start, and the output folder is where every render lands: a web page in
       * another origin must not choose either. Refused before the body is read. */
      if (!sameOriginLocalJson(req)) return json(res, 403, { error: "Changing the rig or output folder is only accepted from Studio's own page or a local client." });
      const b = await readBody(req);
      if (Object.hasOwn(b, "comfyCheckUpdatesOnStart")) {
        if (typeof b.comfyCheckUpdatesOnStart !== "boolean") return json(res, 400, { error: "The startup update check must be on or off." });
        try {
          const savedSettings = JSON.parse(await readFile(config.settingsFile, "utf8"));
          if (!savedSettings || typeof savedSettings !== "object" || Array.isArray(savedSettings)) throw new Error("Invalid settings");
        } catch (error) {
          if (error.code !== "ENOENT") return json(res, 409, { error: "Restore access to valid Studio settings before saving this preference." });
        }
        const before = config.comfy.checkUpdatesOnStart;
        config.comfy.checkUpdatesOnStart = b.comfyCheckUpdatesOnStart;
        if (!await savePrefs()) {
          config.comfy.checkUpdatesOnStart = before;
          return json(res, 500, { error: "The startup update check preference could not be saved." });
        }
        if (b.comfyCheckUpdatesOnStart) void comfyMaintenance.start().catch(() => {});
        return json(res, 200, { ok: true, checkUpdatesOnStart: config.comfy.checkUpdatesOnStart, needsRestart: false });
      }
      /* A folder on this computer's own disk. \\server\share is absolute to
       * path.win32, so a UNC or device path (\\?\, \\.\) would pass the stat
       * below and make Studio run, or write to, another machine; it is refused
       * before anything touches it (the mkdir probe would already reach the
       * host). The same rule as the timed lyrics python. */
      for (const key of ["outputDir", "rig"]) {
        if (typeof b[key] !== "string" || !b[key].trim()) continue;
        const raw = b[key].trim();
        if (/^[\\/]{2}/.test(raw)) return json(res, 400, { error: "Choose a folder on this computer's own disk, not a network or device path." });
        if (!path.isAbsolute(raw) || /[\r\n\0]/.test(raw) || raw.length > 1024) return json(res, 400, { error: "Give the full path to the folder, not a relative one." });
      }
      const next = {};
      if (typeof b.outputDir === "string" && b.outputDir.trim()) {
        const dir = path.resolve(b.outputDir.trim());
        try {
          await mkdir(dir, { recursive: true });
          // Prove it is writable NOW. Discovering otherwise at 3am, four songs
          // into an overnight run, is the version of this that costs a night.
          const probe = path.join(dir, ".aiplay-write-test");
          await writeFile(probe, "");
          await unlink(probe);
        } catch (err) {
          return json(res, 400, { error: `Cannot write to that folder: ${err.message}` });
        }
        next.outputDir = dir;
      }
      if (typeof b.rig === "string" && b.rig.trim()) {
        const rig = path.resolve(b.rig.trim());
        try { await stat(path.join(rig, "ComfyUI", "main.py")); }
        catch { return json(res, 400, { error: "That folder does not contain ComfyUI/main.py." }); }
        next.rig = rig;
      }
      if (!Object.keys(next).length) return json(res, 400, { error: "Nothing to change." });

      let current = {};
      try { current = JSON.parse(await readFile(config.settingsFile, "utf-8")); } catch { /* first write */ }
      const merged = { ...current, ...next };
      await mkdir(path.dirname(config.settingsFile), { recursive: true });
      await writeFile(config.settingsFile, JSON.stringify(merged, null, 2));
      return json(res, 200, {
        ok: true, settings: merged,
        // The honest part: nothing has moved yet.
        needsRestart: true,
        note: "Saved. Restart AIPLAY Studio for this to take effect — the engine is launched with the folder as an argument.",
      });
    }

    /**
     * Audio reference — turn a piece of audio into a latent the sampler can
     * start from.
     *
     * Two sources, one result. `file` reuses a track already in the library
     * (remix your own song); a raw upload covers anything else. Raw bytes
     * rather than a base64 data URI, because a five-minute FLAC is ~50 MB and
     * base64 would make it 67 MB of JSON for no benefit — the image upload
     * elsewhere uses a data URI only because thumbnails are small.
     *
     * The encode is cached by content: the same audio encoded twice reuses the
     * .latent, so re-rolling a remix costs nothing.
     */
    if (p === "/api/audioref" && req.method === "POST") {
      const src = url.searchParams.get("file");
      const name = url.searchParams.get("name") || "reference";
      let audioPath = null;
      let tmp = null;

      if (src) {
        if (src.includes("..") || src.includes("/") || src.includes("\\")) {
          return json(res, 400, { error: "bad file" });
        }
        audioPath = path.join(config.outputDir, src);
      } else {
        const chunks = [];
        let n = 0;
        for await (const c of req) {
          n += c.length;
          // A hard ceiling so a stray upload cannot fill the disk. Generous:
          // a lossless 10-minute master fits.
          if (n > 200 * 1024 * 1024) return json(res, 413, { error: "Reference audio must be under 200 MB." });
          chunks.push(c);
        }
        if (!n) return json(res, 400, { error: "No audio received." });
        const ext = (path.extname(name).toLowerCase().match(/^\.(mp3|wav|flac|ogg|opus|m4a|aac)$/) || [".mp3"])[0];
        tmp = path.join(config.inputDir, `upload_${Date.now()}${ext}`);
        await mkdir(config.inputDir, { recursive: true });
        await writeFile(tmp, Buffer.concat(chunks));
        audioPath = tmp;
      }

      try { await stat(audioPath); } catch { return json(res, 404, { error: "Audio not found." }); }

      // Deterministic name so the same source reuses its latent across re-rolls.
      const stem = "ref_" + createHash("sha1")
        .update(audioPath + String((await stat(audioPath)).size)).digest("hex").slice(0, 12);

      const out = await new Promise((resolve) => {
        const proc = spawn(config.systemPython, [
          path.join(__dirname, "..", "scripts", "dav_encode.py"), audioPath,
          "--out-dir", config.inputDir, "--name", stem,
          "--seconds", String(config.audioRef.maxSeconds), "--json",
        ], { windowsHide: true });
        let last = "", err = "";
        proc.stdout.on("data", (d) => { last += d.toString(); });
        proc.stderr.on("data", (d) => { err += d.toString(); });
        proc.on("error", (e) => resolve({ error: String(e.message || e) }));
        proc.on("close", (code) => {
          // Parse the LAST JSON object on stdout. Anything else the script
          // printed is on stderr by construction, but this stays robust if that
          // ever stops being true.
          const m = last.trim().match(/\{[\s\S]*\}$/);
          if (code !== 0 || !m) return resolve({ error: (err.trim().split("\n").pop() || `encoder exited ${code}`) });
          try { resolve(JSON.parse(m[0])); } catch { resolve({ error: "encoder produced no result" }); }
        });
      });

      if (tmp) await unlink(tmp).catch(() => {});
      if (out.error) return json(res, 500, out);
      return json(res, 200, {
        ...out,
        denoise: config.audioRef.denoise,
        // Surfaced so the UI can warn rather than let a bad reference show up
        // later as a bad-sounding song with no explanation.
        weak: typeof out.siSdrDb === "number" && out.siSdrDb < config.audioRef.warnBelowSdrDb,
      });
    }

    /**
     * Every clip on disk, newest first.
     *
     * Read from the folder rather than from the library, because standalone
     * clips are deliberately not library entries — the folder is the only place
     * that knows about both kinds.
     */
    if (p === "/api/clips" && req.method !== "POST") {
      let favorites;
      try { favorites = await clipFavorites.read(); }
      catch (error) { const failure=clipFavoriteFailure(error); return json(res,failure.status,failure.body); }
      let names = [];
      // .webm as well as .mp4: studio exports are WebM (MediaRecorder's format),
      // and a listing that only knows about .mp4 makes them invisible in the very
      // library they were assembled from.
      try {
        /* Imports live in this folder too, so the filter cannot be "video only"
         * any more — an imported still or song would be written successfully
         * and then be invisible in the very bin it was imported into. */
        names = (await readdir(CLIP_DIR)).filter((f) =>
          /\.(mp4|webm|mov|mkv|m4v|mp3|wav|flac|ogg|opus|m4a|png|jpg|jpeg|webp|gif)$/i.test(f));
      } catch { /* none yet */ }
      const rows = await Promise.all(names.map(async (name) => {
        const st = await stat(path.join(CLIP_DIR, name)).catch(() => null);
        // A clip named after a track carries that track's title; a standalone one
        // has only its filename, so the job title is lost once the process ends.
        const stem = name.replace(/\.[a-z0-9]+$/i, "");
        const owner = [...library.meta.entries()]
          .find(([f]) => f.replace(/\.(flac|mp3|opus|wav)$/i, "") === stem);
        return {
          name, starred:favorites.has(name), bytes: st?.size ?? 0, at: (clipMeta.get(name) ?? null)?.madeAt ?? st?.mtimeMs ?? 0,
          track: owner ? owner[0] : null,
          title: owner ? (owner[1].title || owner[0]) : null,
          // Render time. `clipSeconds` is read too, for sidecars written before
          // the name was disambiguated — those hold render time under the old
          // spelling, so dropping it would blank the figure on every clip made
          // up to now.
          seconds: clipTimes.get(name) ?? owner?.[1]?.clipRenderSeconds ?? owner?.[1]?.clipSeconds ?? null,
          meta: clipMeta.get(name) ?? owner?.[1]?.clipMeta ?? null,
        };
      }));
      rows.sort((a, b) => b.at - a.at);
      return json(res, 200, {
        clips: rows, enabled: config.video.enabled,
        // So the dialog's warning and the route's refusal cannot disagree.
        enhanceLimitBytes: enhanceLimitBytes(),
      });
    }

    /**
     * API mode: what is configured, what it protects the key with, what it has
     * cost this month. Never the key itself.
     */
    if (p === "/api/apimode" && req.method !== "POST") {
      /* The keys' status says where the key file is and which copy of Studio
       * saved each key: this machine's own page and local clients only, the
       * same Host check as GET /api/cloud. */
      if (!localUiHost(req, config.uiPort)) return json(res, 403, { error: "Only Studio on this machine may read its paid services." });
      const st = await apiStatus();
      st.protection = protectionAvailable();
      st.keys = {};
      for (const [name, prov] of Object.entries(PROVIDERS)) {
        st.keys[name] = await secretStatus(prov.keyName);
      }
      return json(res, 200, st);
    }

    if (p === "/api/apimode" && req.method === "POST") {
      /* The paid API mode: its switch, its spending cap and the provider keys it
       * bills. Another origin must not turn it on, raise the cap, or swap in its
       * own key so later prompts and lyrics go to its account. */
      if (!sameOriginLocalJson(req)) return json(res, 403, { error: "API mode settings are only accepted from Studio's own Settings page or a local client." });
      const b = await readBody(req);

      /* Saving a key. It is written straight to the encrypted store and dropped
       * — this handler never returns it, and the response says only HOW it was
       * protected so the UI can be truthful about DPAPI versus file
       * permissions. */
      if (b.action === "setKey") {
        const prov = PROVIDERS[b.provider];
        if (!prov) return json(res, 400, { error: "Unknown provider." });
        const r = await setSecret(prov.keyName, b.key);
        musicChoicesCache.at = 0;           // the picker's API row changes with the key
        return json(res, 200, { ok: true, ...r, status: await secretStatus(prov.keyName) });
      }

      if (b.action === "clearKey") {
        const prov = PROVIDERS[b.provider];
        if (!prov) return json(res, 400, { error: "Unknown provider." });
        await clearSecret(prov.keyName);
        musicChoicesCache.at = 0;
        return json(res, 200, { ok: true, status: await secretStatus(prov.keyName) });
      }

      /* Toggling the mode and the cap. Both live in settings.json rather than in
       * memory: an overnight run that starts under one cap and continues under
       * another after a restart would make the ceiling meaningless. */
      if (b.action === "config") return json(res, 200, await applyApiConfig(b));

      /* A cheap "is this key real" check. Deliberately does NOT generate — the
       * point is to fail for free rather than to spend money finding out. */
      if (b.action === "test") {
        const prov = PROVIDERS[b.provider || config.api.provider];
        if (!prov) return json(res, 400, { error: "Unknown provider." });
        const st = await secretStatus(prov.keyName);
        if (!st.set) return json(res, 200, { ok: false, reason: "No key saved for that provider." });
        if (!st.usable) {
          return json(res, 200, { ok: false,
            reason: "The saved key cannot be decrypted on this machine or account — save it again." });
        }
        return json(res, 200, { ok: true, reason: `Key is stored and readable (${st.hint}).` });
      }

      return json(res, 400, { error: "Unknown action." });
    }

    /**
     * Custom ComfyUI graphs: what is in the folder, what is wrong with each, and
     * which kind each is standing in for.
     */
    if (p === "/api/workflows" && req.method !== "POST") {
      return json(res, 200, {
        dir: CUSTOM_DIR,
        tokens: TOKENS,
        kinds: KINDS,
        assigned: config.customWorkflows || {},
        workflows: await listCustom(),
      });
    }

    if (p === "/api/workflows" && req.method === "POST") {
      const b = await readBody(req);
      if (b.action !== "assign") return json(res, 400, { error: "Unknown action." });
      if (!KINDS.includes(b.kind)) return json(res, 400, { error: "Unknown kind." });
      const list = await listCustom();
      // Only a graph that actually loads can be assigned. Accepting a broken one
      // would move the failure to render time, hours later, inside a batch.
      if (b.workflow && !list.some((w) => w.id === b.workflow && w.ok)) {
        return json(res, 400, { error: "That workflow is missing or does not load." });
      }
      config.customWorkflows = { ...(config.customWorkflows || {}), [b.kind]: b.workflow || null };
      let cur = {};
      try { cur = JSON.parse(await readFile(config.settingsFile, "utf-8")); } catch { /* first write */ }
      await writeFile(config.settingsFile,
        JSON.stringify({ ...cur, customWorkflows: config.customWorkflows }, null, 2), "utf-8");
      return json(res, 200, { ok: true, assigned: config.customWorkflows });
    }

    /**
     * A picture to use as a starting or closing frame.
     *
     * Written into ComfyUI's input directory, which is the only place LoadImage
     * looks. Returns the name Studio chose, which is what the client passes back
     * when it asks for a render — the client never names the file.
     */
    if (p === "/api/frame" && req.method === "POST") {
      const chunks = [];
      let n = 0;
      for await (const c of req) {
        n += c.length;
        // 40 MB. A 4K PNG is comfortably inside it; a video file is not, and
        // this must refuse before buffering rather than after.
        if (n > 40 * 1024 * 1024) return json(res, 413, { error: "Images must be under 40 MB." });
        chunks.push(c);
      }
      if (!n) return json(res, 400, { error: "No image received." });
      const buf = Buffer.concat(chunks);

      /* Sniff the actual bytes. An extension is a claim by whoever uploaded the
       * file; a magic number is the file itself. WEBP needs the RIFF container
       * AND the WEBP tag, because RIFF alone is also a WAV. */
      const sig = (b) => {
        if (b.length > 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return "png";
        if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "jpg";
        if (b.length > 12 && b.toString("ascii", 0, 4) === "RIFF" && b.toString("ascii", 8, 12) === "WEBP") return "webp";
        return null;
      };
      const ext = sig(buf);
      if (!ext) {
        return json(res, 400, {
          error: "That is not a PNG, JPEG or WEBP. Studio checks the file itself, not its name.",
        });
      }

      // Ours, and derived from the content: the same picture twice is one file.
      const name = `aiplay_frame_${createHash("sha1").update(buf).digest("hex").slice(0, 12)}.${ext}`;
      try {
        await mkdir(config.inputDir, { recursive: true });
        await writeFile(path.join(config.inputDir, name), buf);
      } catch (err) {
        return json(res, 500, { error: `Could not save it: ${err.message}` });
      }
      return json(res, 200, { ok: true, name, bytes: buf.length, kind: ext });
    }

    /**
     * Upload an audio file to use as a video REFERENCE (<Audio n> in an H3
     * prompt). Same contract as /api/frame: bytes in, a server-minted name
     * out, the file sniffed rather than trusted. Distinct from /api/audioref,
     * which encodes a recording into the MUSIC model's latent — this one just
     * stages a file where ComfyUI's LoadAudio can read it.
     */
    if (p === "/api/refaudio" && req.method === "POST") {
      const chunks = [];
      let n = 0;
      for await (const c of req) {
        n += c.length;
        // 40 MB holds ~4 minutes of WAV — and only ten seconds ride into the
        // render anyway (the graph trims), so bigger is never useful.
        if (n > 40 * 1024 * 1024) return json(res, 413, { error: "Audio must be under 40 MB." });
        chunks.push(c);
      }
      if (!n) return json(res, 400, { error: "No audio received." });
      const buf = Buffer.concat(chunks);
      const sig = (b) => {
        if (b.length > 12 && b.toString("ascii", 0, 4) === "RIFF" && b.toString("ascii", 8, 12) === "WAVE") return "wav";
        if (b.length > 4 && b.toString("ascii", 0, 4) === "fLaC") return "flac";
        if (b.length > 4 && b.toString("ascii", 0, 4) === "OggS") return "ogg";
        if (b.length > 3 && b.toString("ascii", 0, 3) === "ID3") return "mp3";
        if (b.length > 2 && b[0] === 0xff && (b[1] & 0xe0) === 0xe0) return "mp3";
        if (b.length > 12 && b.toString("ascii", 4, 8) === "ftyp") return "m4a";
        return null;
      };
      const ext = sig(buf);
      if (!ext) {
        return json(res, 400, {
          error: "That is not a WAV, FLAC, MP3, OGG or M4A. Studio checks the file itself, not its name.",
        });
      }
      const name = `aiplay_refaud_${createHash("sha1").update(buf).digest("hex").slice(0, 12)}.${ext}`;
      try {
        await mkdir(config.inputDir, { recursive: true });
        await writeFile(path.join(config.inputDir, name), buf);
      } catch (err) {
        return json(res, 500, { error: `Could not save it: ${err.message}` });
      }
      return json(res, 200, { ok: true, name, bytes: buf.length, kind: ext });
    }

    /** What a render would cost before anyone commits to it. */
    if (p === "/api/apicost") {
      const secs = Number(new URL(req.url, "http://x").searchParams.get("seconds")) || 60;
      return json(res, 200, {
        seconds: secs,
        usd: estimateUsd(secs),
        spend: await spendSummary(),
      });
    }

    /**
     * A studio export, arriving as raw bytes.
     *
     * WebM rather than MP4 because MediaRecorder is what produced it — see
     * web/studio.js for why that is the right trade. It lands in CLIP_DIR so it
     * shows up in the clip library next to the renders it was assembled from,
     * which is where someone would look for it.
     */
    /**
     * Import a file the user already had.
     *
     * Written into the SAME clip folder as everything the app generates, on
     * purpose: an imported file then behaves like a generated one everywhere —
     * it survives a reload, appears in the bin, can be enhanced, and the
     * autosaved project can point at it. Keeping imports in memory as object
     * URLs would be less code and would break every one of those.
     */
    /**
     * Studio projects — list, save, delete.
     *
     * Stored beside the media rather than in the browser: a project references
     * clips and songs that live on the server, so keeping the one part of that
     * graph in localStorage is how you lose a week's work to a cleared cache.
     */
    /** The Images screen: make one, list them, throw one away. */
    if (p === "/api/images/moss-status" && req.method === "GET") {
      const options = {};
      for (const key of ["dit", "encoder", "vae"]) {
        const value = url.searchParams.get(key);
        if (value && value !== "auto") options[key] = value;
      }
      if (url.searchParams.has("mossPreset")) options.mossPreset = url.searchParams.get("mossPreset");
      return json(res, 200, await mossImageStatus({ options }));
    }
    if (p === "/api/images/qwen-status" && req.method === "GET") {
      const options = {};
      for (const key of ["dit", "encoder", "vae"]) {
        const value = url.searchParams.get(key);
        if (value && value !== "auto") options[key] = value;
      }
      const refs = Number(url.searchParams.get("refs") || 0);
      if (!Number.isInteger(refs) || refs < 0 || refs > 10) return json(res, 400, { ready: false, filesReady: false, runtimeReady: false, missingFiles: [], missingNodes: [], totalBytes: 0, error: "refs must be an integer from 0 to 10." });
      options.refImages = Array.from({ length: refs }, (_, i) => `reference-${i + 1}.png`);
      options.transparent = url.searchParams.get("transparent") === "true";
      /* Fast draft: `ready` then covers its LoRA and nodes too. Every answer
       * carries `draft` (its own readiness) whether or not this asked. */
      if (url.searchParams.get("draft") === "true") options.draft = true;
      options.count = 4; // includes the latent batch node available to the UI
      return json(res, 200, await qwenImageStatus({ options }));
    }
    if (p === "/api/image" && req.method === "POST") {
      const b = await readBody(req);
      if (b.action !== "create") return json(res, 400, { error: "Unknown action." });

      /* A PICKED FILE DECIDES ITS OWN LOADER. "checkpoint" means "the model
       * file I chose", and that file may be a full checkpoint (CheckpointLoader)
       * or a bare transformer in models/diffusion_models (UNETLoader plus the
       * catalogue's encoder and VAE for its family). Resolved HERE, before the
       * per-engine checks below, so a picked Z-Image is held to Z-Image's rules
       * — its step preset, its refusal of a negative prompt on turbo — rather
       * than to a checkpoint's. */
      if (b.engine === "checkpoint" && String(b.checkpoint || "").trim()) {
        const pick = await resolvePick(b.checkpoint);
        if (!pick) return json(res, 400, { error: `No such model file: ${path.basename(String(b.checkpoint))}. It must be in models/checkpoints or models/diffusion_models.` });
        if (!pick.ok) return json(res, 400, { error: `${pick.name} cannot be rendered here. ${pick.why || ""}`.trim() });
        b.checkpoint = pick.name;
        if (pick.engine !== "checkpoint") { b.engine = pick.engine; b.dit = pick.dit; }
        /* WHAT IT IS, when the person knows better than the tensors. Detection
         * reads the architecture and is right for every file measured here, but
         * a merge can carry another family's layer names — so the answer is a
         * default, not a verdict, and this is where it is overridden. */
        const said = String(b.ditEngine || "").trim();
        if (said && said !== "auto") {
          if (!Object.values(DIT_ENGINE).includes(said) && said !== "checkpoint") {
            return json(res, 400, { error: `"${said}" is not a model kind this app can load.` });
          }
          if (said === "checkpoint" && isDitFolder(pick.folder)) {
            return json(res, 400, { error: `${pick.name} is in ${pick.folder}, and CheckpointLoader only reads models/checkpoints.` });
          }
          b.engine = said;
          b.dit = said === "checkpoint" ? null : pick.name;
        }
        /* A QUANTISED FILE WHOSE NAME SAYS NOTHING. Nothing in a GGUF header
         * tells us which family it is, so the loader is known and the GRAPH is
         * not — asked for by name rather than guessed, because guessing here
         * renders garbage on somebody else's recipe. */
        if (!b.engine) {
          return json(res, 400, {
            error: `${pick.name} is a quantised GGUF and its name does not say which family it is. `
              + `Choose what it loads as (Z-Image, Anima, FLUX.2 or Krea 2) in the row under the model file.`,
          });
        }
        /* The encoder and the VAE, named from the shelves rather than typed. */
        const parts = await listParts(config);
        for (const [key, list, what] of [["encoder", parts.encoders, "text encoder"], ["vae", parts.vaes, "VAE"]]) {
          const want = b[key] && b[key] !== "auto" ? requireModelName(b[key]) : "";
          if (!want || want === "auto") { b[key] = null; continue; }
          const found = findShelfModel(list, key === "vae" ? "vae" : "text_encoders", want);
          if (!found) {
            return json(res, 400, { error: `No such ${what}: ${want}. It must be in models/${key === "vae" ? "vae" : "text_encoders"}.` });
          }
          b[key] = found.name;
        }
        /* THE PACK THAT READS A .gguf. ComfyUI's own loaders are safetensors
         * loaders; a quantised transformer or encoder goes through
         * ComfyUI-GGUF, which is a community pack and not ours to ship. Asked
         * of the ENGINE rather than assumed, so the answer is a sentence naming
         * the pack instead of a validation error naming a node class nobody
         * has heard of, three minutes into a queue. */
        const gguf = [b.checkpoint, b.dit, b.encoder].filter((n) => isGguf(n));
        if (gguf.length) {
          const need = [isGguf(b.checkpoint) || isGguf(b.dit) ? GGUF_NODES.unet : null,
            isGguf(b.encoder) ? GGUF_NODES.clip : null].filter(Boolean);
          /* One class per request — /object_info/<name> takes a single class —
           * and an engine that does not answer at all is not evidence of a
           * missing node, so silence lets the render through. */
          const absent = [];
          for (const n of need) {
            const info = await engineDoor.objectInfo(n).catch(() => null);
            if (info && !info[n]) absent.push(n);
          }
          if (absent.length) {
            return json(res, 400, {
              error: `${gguf.map((n) => path.basename(n)).join(" and ")} ${gguf.length > 1 ? "are" : "is"} quantised (.gguf), `
                + `which this ComfyUI cannot read: it has no ${absent.join(" or ")} node. Install the ComfyUI-GGUF pack `
                + `(Manager → ComfyUI-GGUF), or pick a .safetensors file instead.`,
            });
          }
        }
      }
      /* No engine named (make_image without one): the saved picture engine, or
       * the machine's pick from the disk when nobody chose (machineDefaults). */
      if (!b.engine && typeof machineDefaults === "function") await machineDefaults().catch(() => null);
      const engine = b.engine || config.image.engine;
      if (!["flux2", "zimage", "zimage-base", "anima", "ideogram4", "krea2", "qwen-image-2.1", "moss-image", "ming-image", "checkpoint"].includes(engine)) return json(res, 400, { error: `Unknown image engine: ${engine}.` });
      /* FAST DRAFT (QWEN_DRAFT in qwen-image.js): Viggle's 5-step turbo LoRA on
       * Qwen Image 2.1, about 3x quicker and worse at small text. Refused, never
       * ignored, on any other engine; the base-only cases (transparent, more
       * than 3 references, CFG above 1, a negative, other step counts, a canvas
       * above the measured ~2 MP) are
       * refused by the graph builder below with its own sentences. */
      if (b.draft !== undefined && typeof b.draft !== "boolean") return json(res, 400, { error: QWEN_DRAFT.refusals.type });
      if (b.draft === true && engine !== QWEN_IMAGE_ENGINE) return json(res, 400, { error: QWEN_DRAFT.refusals.engine, draftRefused: "engine" });
      if (b.mossPreset !== undefined && engine !== MOSS_IMAGE_ENGINE) return json(res, 400, { error: "mossPreset is only supported by the MOSS-Image engine." });
      if (engine === MING_IMAGE_ENGINE) {
        if (config.remoteOnly) return json(res, 400, { error: "Choose Local Studio to render with Ming Image." });
        try {
          const options = mingImageOptions({ ...b, seed: b.seed ?? 0 });
          await readMingImageGraph(options, { config, engine: engineDoor });
          const { width, height, count, steps } = options;
          Object.assign(b, { width, height, count, steps, cfg: MING_IMAGE_PRESET.cfg,
            sampler: MING_IMAGE_PRESET.sampler, scheduler: MING_IMAGE_PRESET.scheduler });
        } catch (err) { return json(res, 400, { error: err.message, ...(err.needsModel ? { needsModel: err.needsModel } : {}) }); }
      }
      let mossRecipe;
      if (engine === MOSS_IMAGE_ENGINE) {
        if (assignedTo("cover")) return json(res, 400, { error: "MOSS-Image needs its native workflow. Unassign the custom Cover workflow in Settings first." });
        try {
          const selected = mossImageOptions({ ...b, prompt: b.prompt || "readiness check", seed: b.seed ?? 0 });
          const { seed: ignoredSeed, prompt: ignoredPrompt, prefix: ignoredPrefix, thumbSize: ignoredThumbSize, ...normalized } = selected;
          Object.assign(b, normalized);
          const readiness = await mossImageStatus({ options: selected });
          if (!readiness.ready) return json(res, 400, readiness);
          mossRecipe = readiness.mossRecipe;
        } catch (err) { return json(res, 400, { error: err.message }); }
      }
      if (engine === QWEN_IMAGE_ENGINE) {
        try {
          const graph = qwenImageGraph({ ...b, prompt: b.prompt || "readiness check", seed: b.seed ?? 0 });
          const sampled = qwenImageSettings(graph);
          b.steps = sampled.steps; b.cfg = sampled.cfg;
          b.count = graph[7]?.inputs.batch_size || graph[7]?.inputs.amount || 1;
          if (graph[7]?.class_type === "EmptyLatentImage") { b.width = graph[7].inputs.width; b.height = graph[7].inputs.height; }
          b.refSizing = b.refSizing ?? "reference"; b.refResolution = graph[4].inputs.resolution;
          b.transparent = b.transparent ?? false;
          /* TextEncodeQwenImage21 shows its vision tower a reference's alpha
           * over white, but its VAE encodes all four channels, so one cutout
           * reference turned a whole opaque generation transparent. Unless
           * transparency is asked for, a reference goes in as the vision tower
           * sees it. "keep" is for a caller that prepared its own. */
          b.refAlpha = b.refAlpha ?? (b.transparent ? "keep" : "white");
          if (!["white", "keep"].includes(b.refAlpha)) throw new TypeError("refAlpha must be white or keep.");
          const readiness = await qwenImageStatus({ options: { ...b, prompt: "readiness check", seed: b.seed ?? 0 } });
          /* needsModel opens that Models row: Fast draft's own when its LoRA is
           * the only file missing (the Qwen row would read "installed"). */
          const loraOnly = readiness.missingFiles?.length > 0 && readiness.draft?.lora != null
            && readiness.missingFiles.every((name) => name === readiness.draft.lora);
          if (!readiness.ready) return json(res, 400, { ...readiness, ...(readiness.missingFiles?.length ? { needsModel: loraOnly ? QWEN_DRAFT.capability : QWEN_IMAGE_ENGINE } : {}) });
        } catch (err) { return json(res, 400, { error: err.message }); }
      }
      if (engine === "anima") {
        const cap = (await models.status()).find((c) => c.id === "imageAnima");
        const missing = missingSupport(cap, b.dit, { encoder: b.encoder, vae: b.vae });
        // needsModel: the page opens its "you need a model" window on this row.
        if (missing) return json(res, 400, { error: missing, needsModel: cap?.id || null });
        /* The DiT is named by the CALLER and must live in models/diffusion_models:
         * UNETLoader reads that folder, so an Anima file left in
         * models/checkpoints is invisible to it however the engine is picked.
         * Checked here so the answer is a sentence rather than a ComfyUI stack
         * trace three minutes into a queue. */
        const dn = b.dit || config.art.animaDit ? requireModelName(b.dit || config.art.animaDit) : "";
        if (!dn) {
          return json(res, 400, { error: "Pick an Anima model file first (models/diffusion_models)." });
        }
        /* Every base the engine loads from, not only config.modelsDir — a
         * ComfyUI Desktop install keeps its models where extra_model_paths
         * says, and the picker lists them from there too. */
        const found = await resolvePick(dn);
        if (!found || !isDitFolder(found.folder)) {
          return json(res, 400, {
            error: `No such Anima model in models/diffusion_models: ${dn}. If it is still in models/checkpoints, move it — a bare transformer is loaded from diffusion_models.`,
          });
        }
        b.dit = found.name;
        if (Array.isArray(b.refImages) && b.refImages.length) {
          return json(res, 400, { error: "Anima has no reference input — in-context editing is FLUX.2's trick. Switch the engine to FLUX.2 for refs." });
        }
      }
      if (engine === "zimage" || engine === "zimage-base") {
        const capId = engine === "zimage" ? "imageZImage" : "imageZImageBase";
        const cap = (await models.status()).find((c) => c.id === capId);
        const missing = missingSupport(cap, b.dit, { encoder: b.encoder, vae: b.vae });
        // needsModel: the page opens its "you need a model" window on this row.
        if (missing) return json(res, 400, { error: missing, needsModel: cap?.id || null });
        if (Array.isArray(b.refImages) && b.refImages.length) {
          return json(res, 400, { error: "Reference images are FLUX's trick — no released Z-Image checkpoint takes them. ComfyUI has the node (TextEncodeZImageOmni, up to 3 images) but the weights it needs, Z-Image-Edit and Z-Image-Omni-Base, are both still unreleased. Switch the engine to FLUX.2 for refs." });
        }
        /* REFUSED, not ignored — the same rule the reference block above
         * follows, for the same reason. Turbo samples at cfg 1.0, where
         * ComfyUI never evaluates the uncond branch at all, so a negative
         * prompt would be text the model never sees. Silently dropping the
         * user's own input is the failure mode this codebase keeps finding;
         * saying which engine WOULD honour it is the fix.
         *
         * ⚠ ASKED OF THE PRESET, not re-derived from the engine name. The
         * graph builder is what decides whether a variant gets a real
         * CLIPTextEncode or a ConditioningZeroOut, so `cfgs` is the one place
         * that answer lives — a third variant added to ZIMAGE_PRESET is
         * refused or accepted correctly here without anyone remembering to
         * come back. */
        const variant = engine === "zimage-base" ? "base" : "turbo";
        if (!ZIMAGE_PRESET[variant].cfgs && String(b.negative || "").trim()) {
          return json(res, 400, { error: "Z-Image Turbo is distilled and samples at cfg 1.0, where the negative prompt is never evaluated — it would be ignored, so it is refused instead. Switch the engine to Z-Image base (25 steps, cfg 4.0), which does honour it." });
        }
      }
      if (engine === "krea2") {
        const cap = (await models.status()).find((c) => c.id === "imageKrea2");
        const missing = missingSupport(cap, b.dit, { encoder: b.encoder, vae: b.vae });
        // needsModel: the page opens its "you need a model" window on this row.
        if (missing) return json(res, 400, { error: missing, needsModel: cap?.id || null });
        if (Array.isArray(b.refImages) && b.refImages.length) {
          return json(res, 400, { error: "Krea 2 has no reference input — in-context editing is FLUX.2's trick. Switch the engine to FLUX.2 for refs." });
        }
        if (String(b.negative || "").trim()) {
          return json(res, 400, { error: "Krea 2 Turbo is distilled and samples at cfg 1.0, where the negative prompt is never evaluated — it would be ignored, so it is refused instead." });
        }
      }
      if (engine === "flux2") {
        /* ⚠ THIS BRANCH USED TO DEMAND cap.ready OUTRIGHT — the only image
         * engine that did. So a FLUX.2 transformer of your own, in
         * models/diffusion_models, with its encoder and VAE named on the
         * screen, was refused with "the image model is not downloaded yet"
         * about a klein checkpoint the render would never have opened. Same
         * rule as every other engine now: your own file is the big half, and
         * only what it genuinely cannot run without is required. */
        const cap = (await models.status()).find((c) => c.id === "coverArt");
        const missing = missingSupport(cap, b.dit, { encoder: b.encoder, vae: b.vae });
        // needsModel: the page opens its "you need a model" window on this row.
        if (missing) return json(res, 400, { error: missing, needsModel: cap?.id || null });
      }
      if (engine === "ideogram4") {
        const cap = (await models.status()).find((c) => c.id === "imageIdeogram");
        if (cap && !cap.ready) {
          return json(res, 400, {
            error: `Ideogram 4 is not downloaded yet (${((cap.totalBytes - cap.haveBytes) / 1e9).toFixed(1)} GB missing). Open the Models screen — and mind its NON-COMMERCIAL licence.`,
          });
        }
        if (Array.isArray(b.refImages) && b.refImages.length) {
          return json(res, 400, { error: "Reference images are FLUX's trick — Ideogram 4 has no reference input. Switch the engine to FLUX.2 for refs." });
        }
      }
      if (engine === "checkpoint") {
        /* Existence and loadability were settled by resolvePick above; what is
         * left is the one thing a checkpoint cannot do. */
        if (!String(b.checkpoint || "").trim()) {
          return json(res, 400, { error: "Pick a model file first (models/checkpoints or models/diffusion_models)." });
        }
        if (Array.isArray(b.refImages) && b.refImages.length) {
          return json(res, 400, { error: "Reference images are FLUX's trick — switch the engine to FLUX.2 for refs." });
        }
      }
      /* DYNAMIC PROMPTS. `{a|b|c}` picks one option per render, and an empty
       * option is legal — `{, at night|}` is how a detail appears half the
       * time. The template is what the user typed; the EXPANSION is what the
       * model sees, and both are kept: the choices are recorded beside the
       * seed so any one frame of an overnight run can be reproduced exactly.
       * A prompt with no braces goes through untouched. */
      const template = String(b.prompt || "").trim();
      if (!template) return json(res, 400, { error: "Describe the picture first." });
      const wild = hasWildcards(template);
      const { prompt, choices } = Array.isArray(b.promptChoices)
        ? expand(template, { replay: b.promptChoices })
        : expand(template);

      /* A PERSONA, folded in. Its references go FIRST because the prompt refers
       * to them by position ("image 1") and a character whose number moves when
       * a scene reference is added is a character that stops working. Refused
       * loudly on an engine that cannot use references rather than quietly
       * dropped — a picture that silently lacks the character it was asked for
       * looks like the feature not working. */
      let personaUsed = null;
      if (b.persona) {
        personaUsed = await personas.get(String(b.persona));
        if (!personaUsed) return json(res, 400, { error: `No persona called "${b.persona}".` });
        const fit = personaFits(engine);
        if (fit.fit !== "yes") {
          return json(res, 400, {
            error: `"${personaUsed.name}" cannot be used on this engine — ${fit.why}. Choose Qwen Image 2.1 or FLUX.2.`,
          });
        }
      }

      /* ⚠ THE MINORS RULE, on the words this picture will really be made from:
       * the template expanded and the persona's words folded in exactly as
       * applyPersona folds them below. The stored prompts of the library
       * pictures handed over as references (the caller's and the persona's)
       * count as well. Before anything is staged: 422 and nothing copied,
       * queued or recorded but the refusal. The art queue and the engine door
       * check again, the door on the final graph. */
      const imageLineage = lineage([
        ...(Array.isArray(b.refImages) ? b.refImages : []),
        ...(personaUsed?.refImages || []),
      ]);
      {
        const refused = safetyRefusal({
          door: "api.image", actor: prov.actorFrom(req),
          texts: [applyPersona(personaUsed, { prompt }).prompt], context: imageLineage.texts, flags: imageLineage.flags,
        });
        if (refused) return json(res, 422, refused);
      }

      /* Reference images — FLUX in-context editing. Staged into ComfyUI's
       * input dir exactly the way video frames are: an already-staged upload
       * name passes through, a cover or Images-screen file is copied in. The
       * prompt refers to them as "image 1", "image 2" in this order. */
      let refImages = [];
      if (engine === QWEN_IMAGE_ENGINE) {
        try {
          const own = b.refImages ?? [];
          if (!Array.isArray(own)) throw new Error("refImages must be an array of image filenames.");
          const personaRefs = personaUsed?.refImages || [];
          /* A character's pictures count toward Fast draft's three, and the
           * refusal comes before anything is copied. */
          if (b.draft === true && personaRefs.length + own.length > QWEN_DRAFT.maxRefs) {
            return json(res, 400, { error: QWEN_DRAFT.refusals.refs, draftRefused: "refs" });
          }
          const staged = await stageQwenReferences([...personaRefs, ...own], {
            inputDir: config.inputDir, coverDir: COVER_DIR, imageDir: IMAGE_DIR,
            flatten: b.refAlpha === "white" ? imageEditor.flattenReferences : null,
          });
          if (personaUsed) personaUsed = { ...personaUsed, refImages: staged.slice(0, personaRefs.length) };
          refImages = staged.slice(personaRefs.length);
          // A persona can introduce nodes absent from a plain generation
          // preflight. Check the final reference graph before accepting work.
          const readiness = await qwenImageStatus({ options: { ...b, prompt: "readiness check", refImages: staged, seed: b.seed ?? 0 } });
          if (!readiness.ready) return json(res, 400, readiness);
        } catch (err) { return json(res, 400, { error: err.message }); }
      }
      /* Hoisted: the persona path stages its own references through the same
       * function, and a second copy would be a second thing to drift. */
      const stage = async (v) => {
          const nm = path.basename(String(v || ""));
          if (/^aiplay_frame_[0-9a-f]{12}\.(png|jpg|webp)$/.test(nm)) return nm;
          let src = path.join(COVER_DIR, nm);
          try { await stat(src); } catch { src = path.join(IMAGE_DIR, nm); }
          await stat(src);
          const name = `aiplay_frame_${createHash("sha1").update(src).digest("hex").slice(0, 12)}${path.extname(src)}`;
          await mkdir(config.inputDir, { recursive: true });
          await writeFile(path.join(config.inputDir, name), await readFile(src));
          return name;
        };
      if (engine !== QWEN_IMAGE_ENGINE && Array.isArray(b.refImages) && b.refImages.length) {
        refImages = (await Promise.all(b.refImages.slice(0, 10).map(async (v) => {
          try { return await stage(v); } catch { return undefined; }
        }))).filter(Boolean);
      }

      /* The persona's own reference pictures have to be STAGED too — they are
       * library names exactly like the ones the caller passed, and a name that
       * never reached ComfyUI's input folder is a reference the sampler cannot
       * see. Done here so both sources go through one path. */
      if (engine !== QWEN_IMAGE_ENGINE && personaUsed?.refImages?.length) {
        const staged = (await Promise.all(personaUsed.refImages.map(async (v) => {
          try { return await stage(v); } catch { return undefined; }
        }))).filter(Boolean);
        personaUsed = { ...personaUsed, refImages: staged };
      }
      const shaped = applyPersona(personaUsed, { prompt, refImages });
      const finalPrompt = shaped.prompt;
      refImages = shaped.refImages;

      /* A peer job may wait behind music before Comfy reads its references.
       * Pin the staged bytes and recheck them in art.js at execution. */
      const collabImageBase = engine === QWEN_IMAGE_ENGINE && req.headers?.["x-aiplay-actor"] === "script:collab-image";
      const collabRefHashes = collabImageBase ? await Promise.all(refImages.map(async (name) => {
        if (!/^aiplay_frame_[0-9a-f]{12}\.(png|jpg|webp)$/.test(name)) throw new Error("A peer image reference has an invalid staged name.");
        return createHash("sha256").update(await readFile(path.join(config.inputDir, name))).digest("hex");
      })) : null;

      /* Two friend jobs can be queued in one millisecond. An image id also
       * names its output file and private prompt metadata, so sharing that id
       * could return one friend's image to another. */
      const id = `i${randomUUID().replaceAll("-", "")}`;
      const file = `image:${id}`;
      pendingImagePrompt.set(file, finalPrompt);
      if (b.private === true) pendingImagePrivate.set(file, true);
      pendingImageActor.set(file, prov.actorFrom(req));
      if (wild) pendingImageWild.set(file, { template, promptChoices: choices });
      /* Everything the render is, BEFORE it is queued — so the duplicate
       * guard can see the real numbers rather than guess them. */
      const shot = {
        file, title: finalPrompt.slice(0, 48), kind: "cover", force: true,
        /* SOMEBODY PRESSED A BUTTON. The queue calls a picture a "cover"
         * whoever asked for it, and the cover-art dropdown in Settings used to
         * refuse every one of them — so turning off automatic album art turned
         * off the Images screen, silently, and this route answered ok while
         * nothing was queued. See request() in server/art.js. */
        asked: true,
        /* WHO ASKED, carried all the way to the engine door — the same value
         * that already goes into pendingImageActor for the library event, so
         * the technical record and the library row cannot disagree about who
         * wanted this picture. */
        actor: prov.actorFrom(req),
        seed: Number.isFinite(b.seed) ? Number(b.seed) : Math.floor(Math.random() * 4294967296),
        video: {
          prompt: finalPrompt,
          engine,
          /* Carried to the engine door, which checks the final graph with it. */
          safetyContext: imageLineage.texts, safetyFlags: imageLineage.flags,
          quality: b.quality === "quality" ? "quality" : "default",
          checkpoint: b.checkpoint || undefined,
          /* The model file a person picked, and the halves they named for it.
           * `dit` is no longer Anima-only: a picked Z-Image, FLUX.2 or Krea 2
           * transformer arrives the same way (server/modelpick.js). */
          dit: b.dit || undefined,
          encoder: b.encoder || undefined,
          vae: b.vae || undefined,
          negative: typeof b.negative === "string" ? b.negative.slice(0, 2000) : undefined,
          cfg: Number.isFinite(b.cfg) ? Math.min(Math.max(Number(b.cfg), 1), 15) : undefined,
          refSizing: engine === QWEN_IMAGE_ENGINE ? b.refSizing : undefined,
          refResolution: engine === QWEN_IMAGE_ENGINE ? b.refResolution : undefined,
          transparent: engine === QWEN_IMAGE_ENGINE || engine === MING_IMAGE_ENGINE ? b.transparent : undefined,
          /* Fast draft rides to art.js's qwenOptions and on to the picture's
           * provenance (draft: true and the LoRA). Absent unless asked for, so
           * every other render's job is unchanged. */
          ...(engine === QWEN_IMAGE_ENGINE && b.draft === true ? { draft: true } : {}),
          ...(engine === MOSS_IMAGE_ENGINE ? { mossPreset: b.mossPreset } : {}),
          /* An explicitly accepted peer job is pinned to the built-in Qwen base
           * graph. A custom cover assignment must not silently replace it. */
          ...(collabImageBase ? { collabImageBase: true, collabRefHashes } : {}),
          // One text encode serves up to four pictures — see coverGraph.
          count: Math.min(Math.max(Number(b.count) || 1, 1), 4),
          width: Math.min(Math.max(Number(b.width) || config.art.size, 256), engine === QWEN_IMAGE_ENGINE ? 4096 : 2048),
          height: Math.min(Math.max(Number(b.height) || config.art.size, 256), engine === QWEN_IMAGE_ENGINE ? 4096 : 2048),
          /* ⚠ NO APP-WIDE DEFAULT FOR Z-IMAGE, on purpose.
           *
           * `config.art.steps` is 4 — FLUX.2 klein's distilled number — and
           * substituting it here would sample Z-Image Turbo at half its
           * schedule and Z-Image base at a sixth of its, silently, whenever a
           * caller (the MCP tool, curl, an old client) omitted the field.
           * Undefined is the signal that nobody asked, and zImageGraph then
           * fills in the vendor preset for the variant it is building — 8 for
           * turbo, 25 for base (ZIMAGE_PRESET in workflow.js).
           *
           * The ceiling differs too: base's own README suggests up to 50, so
           * the 30 that suits FLUX and Ideogram would clip a legitimate ask. */
          steps: (() => {
            if (engine === MOSS_IMAGE_ENGINE) return b.steps ?? MOSS_IMAGE_PRESET.steps;
            if (engine === QWEN_IMAGE_ENGINE) return b.steps ?? QWEN_IMAGE_PRESET.steps;
            if (engine === MING_IMAGE_ENGINE) return b.steps;
            const zimage = engine === "zimage" || engine === "zimage-base";
            const asked = Number(b.steps);
            if (!(asked > 0)) return zimage ? undefined : Math.min(Math.max(config.art.steps, 1), 30);
            return Math.min(Math.max(asked, 1), engine === "checkpoint" ? 60 : zimage ? 50 : 30);
          })(),
          /* SD-FAMILY DIALS. Only meaningful on the checkpoint engine — FLUX,
           * Z-Image and Anima have no CLIP text encoder at all, so a CLIP-skip
           * box on those would be a control that does nothing. Passed through
           * undefined otherwise, which leaves every other graph untouched. */
          /* LoRAs, stacked. Checkpoint engine only: FLUX.2 klein, Z-Image and
           * Ideogram load as bare DiTs here and LoraLoader takes a
           * CheckpointLoader’s model+clip pair, which they do not produce.
           * Names are relative to models/loras, including its subfolders. */
          loras: engine === "checkpoint" && Array.isArray(b.loras)
            ? b.loras.slice(0, 8)
                .map((l) => ({
                  name: l?.name ? requireModelName(l.name) : "",
                  strength: Number.isFinite(l?.strength) ? Math.min(Math.max(Number(l.strength), -4), 4) : 1,
                  clipStrength: Number.isFinite(l?.clipStrength)
                    ? Math.min(Math.max(Number(l.clipStrength), -4), 4) : undefined,
                }))
                .filter((l) => l.name && /\.safetensors$/i.test(l.name))
            : undefined,
          clipSkip: engine === "checkpoint" && Number(b.clipSkip) > 1
            ? Math.min(Math.round(Number(b.clipSkip)), 12) : undefined,
          /* The checkpoint and Anima take a sampler and schedule (animaGraph reads
           * them); the other engines' graphs fix their own. */
          sampler: (engine === "checkpoint" || engine === "anima" || engine === QWEN_IMAGE_ENGINE || engine === MOSS_IMAGE_ENGINE || engine === MING_IMAGE_ENGINE) && typeof b.sampler === "string" ? b.sampler.slice(0, 40) : undefined,
          scheduler: (engine === "checkpoint" || engine === "anima" || engine === QWEN_IMAGE_ENGINE || engine === MOSS_IMAGE_ENGINE || engine === MING_IMAGE_ENGINE) && typeof b.scheduler === "string" ? b.scheduler.slice(0, 40) : undefined,
          refImages,
        },
      };

      /* THE FORGOTTEN SEED. Each render individually succeeds, so nothing was
       * ever in a position to notice that an overnight run was making the same
       * picture all night. Identity is the EXPANDED prompt plus the model and
       * every sampling number; a fresh seed is rolled rather than refused,
       * because the caller wanted this picture and the only thing wrong is that
       * it already exists — but the move is reported, never silent. */
      const dedupe = b.dedupe !== false;
      const identityJob = {
        engine, checkpoint: shot.video.checkpoint || null, prompt: finalPrompt,
        negative: shot.video.negative || "", seed: shot.seed,
        width: shot.video.width, height: shot.video.height,
        steps: shot.video.steps, cfg: shot.video.cfg, refImages,
        ...(engine === MOSS_IMAGE_ENGINE ? { mossPreset: b.mossPreset } : {}),
        ...(engine === MING_IMAGE_ENGINE ? { transparent: b.transparent === true } : {}),
        ...(engine === QWEN_IMAGE_ENGINE ? { refSizing: b.refSizing, refResolution: b.refResolution, transparent: b.transparent, dit: b.dit, encoder: b.encoder, vae: b.vae, draft: b.draft === true } : {}),
      };
      let dupNote = null;
      if (dedupe) {
        const r = resolveRepeat(identityJob, imageDupGuard, { reroll: b.dedupe !== "refuse" });
        if (r.refused) return json(res, 400, { error: r.note });
        if (r.changed) { shot.seed = r.job.seed; identityJob.seed = r.job.seed; }
        dupNote = r.note;
      }
      imageDupGuard.remember(identityJob);

      shot.private = b.private === true;
      const job = art.request(shot);
      /* NOTHING QUEUED IS NOT A SUCCESS. This answered `ok: true` with
       * `job: null` and the screen dutifully reported "Queued." for a render
       * that did not exist — the failure was invisible from the outside, which
       * is the only reason it survived. art.lastRefusal is the reason the queue
       * gave, said in the caller's own answer. */
      if (!job) {
        pendingImagePrompt.delete(file);
        pendingImageActor.delete(file);
        pendingImageWild.delete(file);
        /* The queue's own minors check said no: the one sentence, as a 422. */
        if (art.lastRefusalBody) return json(res, 422, art.lastRefusalBody);
        return json(res, 409, {
          error: `The render was not queued — ${art.lastRefusal || "the queue refused it"}.`,
          ...art.status(),
        });
      }
      return json(res, 200, {
        ok: true, id, job: job && { id: job.id }, seed: shot.seed,
        ...(shot.video.draft ? { draft: true } : {}),
        ...(engine === MOSS_IMAGE_ENGINE ? { mossPreset: b.mossPreset, mossRecipe } : {}),
        /* The expansion travels back so the screen and an MCP caller both see
         * WHAT WAS ACTUALLY ASKED, not the template. `promptChoices` fed back
         * into a later call reproduces this exact prompt. */
        ...(wild ? { template, prompt, promptChoices: choices, combinations: combinations(template) } : {}),
        ...(dupNote ? { note: dupNote } : {}),
        ...art.status(),
      });
    }

    /* The bring-your-own-model shelf: whatever .safetensors sits in
     * ComfyUI/models/checkpoints. The app lists, it does not curate. */
    /* See what a dynamic prompt will actually produce, before spending a night
     * on it. Renders nothing and touches no model. */
    /* WHAT THIS INSTALL CAN ACTUALLY SAMPLE WITH, read from ComfyUI rather than
     * written down here. A hardcoded list goes stale the first time a custom
     * node pack adds a sampler, and offering a name the engine does not have
     * fails at render time with a stack trace instead of at pick time with a
     * list. */
    if (p === "/api/sampling/options" && req.method !== "POST") {
      try {
        /* Read from the ENGINE, through the one client that knows where it is.
         * A hardcoded list goes stale the first time a node pack adds a sampler;
         * a hardcoded ADDRESS goes stale at every engine start now that the port
         * is reserved fresh, which is why this cannot be a fetch here. */
        const info = await engineDoor.objectInfo("KSampler");
        /* ⚠ Only SOME nodes inline their combo options; others report the bare
         * string "COMBO" and resolve lazily. Reading [0] and testing .length
         * would "pass" on the five characters of the word COMBO — a check that
         * cannot fail, which is worse than no check. Only trust a real array. */
        const asList = (v) => (Array.isArray(v) ? v : null);
        const req_ = info.KSampler?.input?.required || {};
        return json(res, 200, {
          ok: true,
          samplers: asList(req_.sampler_name?.[0]) ?? [],
          schedulers: asList(req_.scheduler?.[0]) ?? [],
          defaults: { sampler: "dpmpp_2m", scheduler: "karras" },
        });
      } catch {
        return json(res, 200, { ok: false, reason: "the engine did not answer" });
      }
    }

    if (p === "/api/prompt/preview" && req.method === "POST") {
      const b = await readBody(req);
      const template = String(b.prompt || "");
      const n = Math.min(Math.max(Number(b.samples) || 8, 1), 50);
      const all = enumerate(template, 200);
      const samples = Array.from({ length: n }, () => expand(template));
      return json(res, 200, {
        ok: true, template, wildcards: hasWildcards(template),
        combinations: combinations(template),
        /* enumerate() caps; saying so matters because a truncated list that
         * looks complete is worse than no list. */
        all: all.prompts, truncated: all.truncated,
        samples: samples.map((r) => ({ prompt: r.prompt, choices: r.choices })),
      });
    }

    /* THE LoRA SHELF. Same idea as the checkpoint shelf and the same reason: a
     * filename does not say what a file is for, and here the failure is silent.
     * LoraLoader matches keys and SKIPS what does not match, so an SDXL LoRA on
     * FLUX renders happily and changes nothing — no error, no effect, and a
     * night wasted wondering why the style never arrived.
     *
     * Pass ?for=<checkpoint filename> and each row says whether it fits THAT
     * model, in three states: a "cannot tell" is not a "no", because removing a
     * file someone deliberately downloaded is worse than letting them try it. */
    /* BARE TRANSFORMERS. UNETLoader reads models/diffusion_models, and a DiT
     * left in models/checkpoints is invisible to it however the engine is
     * picked — so the Anima picker lists from the folder that actually works,
     * and the checkpoint shelf tells anyone with a file in the wrong place.
     * ?family= filters to one architecture, because offering a Z-Image DiT to
     * the Anima engine would be a choice that can only fail. */
    /* PERSONAS. A saved character: references plus a description, attachable to
     * a render so the same face turns up in a new scene. ?for=<engine> judges
     * whether it can be used at all — references are FLUX.2-only, and offering
     * a character that will be silently ignored is the failure worth avoiding. */
    /* THE PROMPT SHELF. Templates the agent drafted or a person wrote, kept so
     * a good one is reusable. ?tag= filters to a kind (characters, outfits,
     * sceneries, styles). Every row carries what its template can produce, so
     * the count that decides whether a night is varied is on the shelf rather
     * than a preview away. */
    if (p === "/api/prompts" && req.method === "GET") {
      const rows = await promptShelf.list(url.searchParams.get("tag") || "");
      return json(res, 200, {
        templates: rows.map((t) => ({ ...t, combinations: combinations(t.template) })),
      });
    }

    if (p === "/api/prompts" && req.method === "POST") {
      const b = await readBody(req);
      try {
        if (b.action === "delete") {
          const gone = await promptShelf.remove(String(b.id || b.name || ""));
          return json(res, gone ? 200 : 404, gone ? { ok: true } : { error: "No such template." });
        }
        /* WHO WROTE IT is taken from the request, never the body: a caller must
         * not be able to claim a template was typed by a person. */
        const saved = await promptShelf.save({ ...b, by: prov.actorFrom(req) });
        return json(res, 200, { ok: true, template: { ...saved, combinations: combinations(saved.template) } });
      } catch (err) {
        return json(res, 400, { error: String(err.message || err) });
      }
    }

    if (p === "/api/personas" && req.method === "GET") {
      const eng = String(url.searchParams.get("for") || "");
      const rows = await personas.list();
      return json(res, 200, {
        personas: eng ? rows.map((x) => ({ ...x, fits: personaFits(eng) })) : rows,
        ...(eng ? { engine: eng, fits: personaFits(eng) } : {}),
        /* In a clip, how many of a character's pictures ride (personas.js). */
        ...(eng === "h3" ? { clipPictures: CLIP_PERSONA_PICTURES } : {}),
      });
    }

    if (p === "/api/personas" && req.method === "POST") {
      const b = await readBody(req);
      try {
        if (b.action === "delete") {
          const gone = await personas.remove(String(b.id || b.name || ""));
          return json(res, gone ? 200 : 404, gone ? { ok: true } : { error: "No such persona." });
        }
        const saved = await personas.save(b);
        return json(res, 200, { ok: true, persona: saved });
      } catch (err) {
        return json(res, 400, { error: String(err.message || err) });
      }
    }

    if (p === "/api/dits" && req.method === "GET") {
      const want = String(url.searchParams.get("family") || "").toLowerCase();
      const seen = new Set();
      const files = (await scanBases(await modelBases())).filter((f) => isDitFolder(f.folder)
        && /\.safetensors$/i.test(f.name) && !seen.has(f.name) && seen.add(f.name));
      const rows = [];
      for (const { name, full, at } of files) {
        const key = `dit:${full}:${at}`;
        let probe = ckptProbeCache.get(key);
        if (!probe) { probe = await probeModel(full); ckptProbeCache.set(key, probe); }
        if (want && String(probe.family).toLowerCase() !== want) continue;
        rows.push({ name, bytes: probe.bytes, at: probe.at, family: probe.family, variant: probe.variant ?? null });
      }
      rows.sort((a, b) => (b.at || 0) - (a.at || 0));
      return json(res, 200, { dits: rows });
    }

    if (p === "/api/loras" && req.method === "GET") {
      if (remoteRoutes) {
        const remote = await remoteRoutes.start();
        if (!remote.status().configured) return json(res, 200, { loras: [], remote: true });
        try { return json(res, 200, { ...await remote.loras(), remote: true }); }
        catch (error) { return json(res, 200, { loras: [], remote: true, warning: error.message }); }
      }
      /* Every base the engine loads from (the Models screen's folder, a ComfyUI
       * Desktop install's extra paths), not only config.modelsDir: the music
       * checkpoint list reads the same shelves, and a LoRA beside a checkpoint
       * ComfyUI can see must be listable here. Relative subfolders remain part
       * of the selection, and duplicate copies are refused at the render door. */
      const shelf = await scanBases(await modelBases());
      const seen = new Set();
      const files = shelf.filter((f) => f.folder === "loras" && /\.safetensors$/i.test(f.name)
        && !seen.has(f.name) && seen.add(f.name));

      const forName = url.searchParams.get("for") ? requireModelName(url.searchParams.get("for")) : "";
      let against = null;
      if (forName) {
        /* A bare DiT (Krea 2, the MiniMax models) lives in diffusion_models or
         * unet, not checkpoints; a LoRA is judged against whichever holds it. */
        const ck = findShelfModel(shelf, ["checkpoints", "diffusion_models", "unet"], forName);
        /* An ACE-Step 1.5 DiT probes as MiniMax Music 3 (the two share a lyric
         * encoder layer), so it is named by its file, as the music list does. */
        if (ck && ACE_DIT.test(modelLeaf(ck.name))) against = { variant: "ACE-Step 1.5", family: "ace-step15" };
        else if (ck) { try { against = await probeModel(ck.full); } catch { /* unreadable checkpoint */ } }
      }

      const rows = await Promise.all(files.map(async ({ name, full }) => {
        const probe = await probeShelfLora({ name, full });
        const base = probe.family === "lora" ? probe.variant : null;
        const styleAdapter = yue2StyleAdapterFromProbe(name, probe);
        return {
          name, bytes: probe.bytes, at: probe.at,
          base, confidence: probe.confidence ?? null,
          ...(probe.loraParts ? { loraParts: probe.loraParts } : {}),
          ...(styleAdapter ? { styleAdapter } : {}),
          /* A file in models/loras that is not a LoRA is worth saying out loud
           * rather than listing as one — the three MiniMax turbo files here are
           * genuinely LoRAs, but a checkpoint dropped in the wrong folder is a
           * mistake the shelf can catch. */
          isLora: probe.family === "lora",
          ...(against ? { fits: loraFits(base, against.variant) } : {}),
        };
      }));
      rows.sort((a, b) => (b.at || 0) - (a.at || 0));
      return json(res, 200, {
        loras: rows,
        ...(against ? { against: { name: forName, variant: against.variant, family: against.family } } : {}),
      });
    }

    if (p === "/api/checkpoints" && req.method === "GET") {
      /* BOTH SHELVES. models/checkpoints holds full SD-family checkpoints;
       * models/diffusion_models holds the bare transformers (Z-Image, Anima,
       * FLUX.2, Krea 2) that UNETLoader reads — and that is where most of them
       * live. Listing only the first told a rig full of models it had none.
       * server/modelpick.js probes each file and says which loader it needs. */
      return json(res, 200, { checkpoints: await listPickable(config) });
    }

    /* The halves a bare transformer needs beside it. Detection names the family
     * and the family names its encoder and VAE, which is right almost always —
     * but a community model trained against a different encoder cannot be
     * detected as such, so the shelves are offered and the person decides. */
    if (p === "/api/modelparts" && req.method === "GET") {
      return json(res, 200, await listParts(config));
    }

    /* The Video screen's own shelf: the transformers in models/diffusion_models
     * with the video engine each one can drive, plus the encoder and VAE
     * shelves. One request, because the screen shows all four together. */
    if (p === "/api/videomodels" && req.method === "GET") {
      /* listVideoParts, not listParts: the encoder and VAE rows arrive with a
       * per-engine verdict on them. It is decided from the safetensors headers
       * on disk against the file each engine came with, which the browser
       * cannot do — and it is 169 ms for the whole shelf, measured, because
       * only headers are read and the prints are cached on path+size+mtime. */
      const [models, parts] = await Promise.all([listVideoPickable(config), listVideoParts(config)]);
      return json(res, 200, { models, ...parts, engines: VIDEO_DIT_ENGINE });
    }


    if (p === "/api/images" && req.method !== "POST") {
      let names = [];
      try {
        /* png+svg is what the ENGINE writes, but the export dialog promises
         * "the exported file also lands in the images library" — so the
         * listing admits every export format a browser's <img> can actually
         * show (jpg/webp/avif). tiff/ico/pdf stay off the wall: a broken-image
         * tile is worse than the dialog saying they are download-only. */
        names = (await readdir(IMAGE_DIR)).filter((f) => /\.(png|svg|jpe?g|webp|avif)$/i.test(f) && !f.endsWith("_t.png"));
      } catch { /* none yet */ }
      /* BACK-FILL, once per file ever. A picture from before the checkpoint was
       * recorded still carries ComfyUI's graph in its own bytes, so the honest
       * answer is recoverable rather than lost. `probed` marks the attempt, not
       * the success — without it every listing would re-read every PNG that
       * legitimately has no graph (exports, edits, SVGs) on every paint. */
      let backfilled = false;
      const rows = await Promise.all(names.map(async (name) => {
        const st = await stat(path.join(IMAGE_DIR, name)).catch(() => null);
        let meta = imageMeta.get(name) ?? null;
        if (name.toLowerCase().endsWith(".png") && !meta?.probed && !meta?.engine) {
          const found = modelFromGraph(await pngComfyGraph(path.join(IMAGE_DIR, name)));
          meta = { ...(meta || {}), probed: true, ...(found || {}) };
          imageMeta.set(name, meta);
          backfilled = true;
        }
        return {
          name, bytes: st?.size ?? 0, at: st?.mtimeMs ?? 0,
          meta,
          /* Resolved server-side so the Images screen, the MCP tools and
           * anything else reading this route all get the SAME answer from the
           * one table in models.js. */
          model: meta ? modelLabel(meta) : null,
          modelId: meta?.engine ?? null,
          /* Exposed on the ROW, not read off meta downstream: an inherited
           * model has no meta of its own, and a label that says
           * "dreamshaper_8" beside a null checkpoint is a picture an agent
           * can read about but cannot reproduce. */
          checkpoint: meta?.checkpoint ?? null,
          modelUrl: meta ? modelPageUrl(meta) : null,
        };
      }));
      /* An EDIT inherits what painted its original. New edits already carry it
       * (the edit route spreads the parent's meta forward), but a picture
       * edited before any of this was recorded has a parent that only learned
       * its own model in the back-fill a few lines above — so the chain is
       * walked here rather than left blank. Bounded: a corrupted store must not
       * be able to spin this forever. */
      const byName = new Map(rows.map((r) => [r.name, r]));
      for (const r of rows) {
        if (r.model) continue;
        let cur = r.meta, hops = 0;
        while (cur?.editedFrom && hops++ < 12) {
          const parent = byName.get(cur.editedFrom);
          if (!parent) break;
          if (parent.model) {
            r.model = parent.model; r.modelId = parent.modelId;
            r.modelUrl = parent.modelUrl; r.checkpoint = parent.checkpoint;
            r.inheritedModel = true;
            break;
          }
          cur = parent.meta;
        }
      }
      if (backfilled) saveImageStore();
      rows.sort((a, b) => b.at - a.at);
      return json(res, 200, { images: rows, enabled: true });
    }

    /* The editing engine (server/imagetools.py). One implementation serves the
     * Images screen and the MCP tools: the browser previews with CSS
     * approximations, every COMMITTED edit renders here. Always a NEW file —
     * the original is never touched. */
    /* The effect catalog, for images. Same registry the compositor uses — one
     * source of truth — with the timeline-only ones flagged, because a still
     * has no previous frames and a caller deserves to know that BEFORE asking
     * for an echo rather than after getting an unexplained no-op. */
    if (p === "/api/images/effects" && req.method !== "POST") {
      try {
        const r = await new Promise((resolve, reject) => {
          const prog = [
            "import json,sys,os",
            `d = ${JSON.stringify(path.join(__dirname, "vfx"))}`,
            "sys.path.insert(0, d)",
            "from effects import CATALOG",
            "print(json.dumps(CATALOG))",
          ].join("\n");
          const proc = spawn(config.python, ["-c", prog], { windowsHide: true });
          let so = "", se = "";
          proc.stdout.on("data", (d) => { so += d; });
          proc.stderr.on("data", (d) => { se += d; });
          proc.on("error", reject);
          proc.on("close", (code) => {
            const tail = so.trim().split(/\r?\n/).pop();
            if (code !== 0 || !tail) reject(new Error(se.trim().slice(-300) || `exit ${code}`));
            else { try { resolve(JSON.parse(tail)); } catch (e) { reject(e); } }
          });
        });
        const TIMELINE = ["echo", "timeDifference", "posterizeTime"];
        for (const k of TIMELINE) if (r[k]) r[k].needsTimeline = true;
        return json(res, 200, { effects: r, timelineOnly: TIMELINE });
      } catch (err) {
        return json(res, 503, { error: `The effect catalog is not readable: ${err.message}` });
      }
    }

    /* Every image module's CATALOG, in one call. Enumerated from a table
     * because a route per module is a route to forget: a module that is not on
     * disk yet is reported unavailable rather than taking the others down. */
    if (p === "/api/images/tools" && req.method !== "POST") {
      const MODULES = { selection: "imgselect", strokes: "imgstroke",
                        shapes: "imgshape", text: "imgtext",
                        photo: "imgphoto", export: "imgexport", doc: "imgdoc",
                        // The MCP tool has promised `module=paths` since the
                        // pen landed; this row is what makes that promise true.
                        paths: "imgpath",
                        /* A module with no row here is a module whose catalog
                         * nothing can read: the panel builds itself from this
                         * reply and image_tools_catalog serves it verbatim, so
                         * a parameter that is implemented, tested and absent
                         * from this table is a parameter nobody can look up. */
                        styles: "imgstyles", svg: "imgsvg", lut: "imglut" };
      const prog = [
        "import json,sys,os",
        `sys.path.insert(0, ${JSON.stringify(__dirname)})`,
        `mods = ${JSON.stringify(MODULES)}`,
        "out = {}",
        "for key, mod in mods.items():",
        "    try:",
        "        m = __import__(mod)",
        "        cat = getattr(m, 'CATALOG', None) or {}",
        /* ⚠ CATALOG IS NOT THE WHOLE VOCABULARY. imgselect keeps its modes and
         * MODIFIERS — mode, feather, invert, expand, antialias, and now smooth
         * and border — OUTSIDE CATALOG, so a modifier could be implemented,
         * tested, and published by the module's own catalog() while staying
         * invisible here. Same class of hole as eleven ops refused by a closed
         * schema: built, working, unreachable. A module that publishes a
         * catalog() knows its own shape better than a getattr does. */
        "        fn = getattr(m, 'catalog', None)",
        "        out[key] = (fn() if callable(fn) else cat) or cat",
        "    except Exception as exc:",
        "        out[key] = {'_unavailable': str(exc)[:200]}",
        "print(json.dumps(out))",
      ].join("\n");
      try {
        const r = await new Promise((resolve, reject) => {
          const proc = spawn(config.python, ["-c", prog], { windowsHide: true });
          let so = "", se = "";
          proc.stdout.on("data", (d) => { so += d; });
          proc.stderr.on("data", (d) => { se += d; });
          proc.on("error", reject);
          proc.on("close", (code) => {
            const tail = so.trim().split(/\r?\n/).pop();
            if (code !== 0 || !tail) reject(new Error(se.trim().slice(-300) || `exit ${code}`));
            else { try { resolve(JSON.parse(tail)); } catch (e) { reject(e); } }
          });
        });
        return json(res, 200, { tools: r });
      } catch (err) {
        return json(res, 503, { error: `The tool catalogs are not readable: ${err.message}` });
      }
    }

    /* Export: a library image out in a chosen format, at a chosen quality,
     * optionally resized and optionally squeezed under a byte target. Always a
     * NEW file — every other image route in here holds that line. */
    /* The photo tools that MEASURE rather than edit: an angle to straighten by,
     * a set of values to set, a colour temperature from a picked pixel. They
     * return numbers, never an image — which is what lets a person see the
     * proposal and argue with it instead of pressing an opaque Enhance. */
    /* What the editor can actually do, so the UI does not have to guess.
     *
     * A capability is live only when BOTH halves hold: the module imports, AND
     * apply_edit reads its ops key. Checking only the first is how a dead
     * button gets enabled — every one of these modules existed and was unwired
     * an hour ago. The ops key is read out of imagetools.py's OWN SOURCE, so
     * this answer cannot drift away from the pipeline it describes. */
    /* The layer document, so the Layers panel can stop being dark: masks, nested groups, adjustment layers, 21 blend
     * modes, non-destructive. GET returns the catalog so a UI can build its
     * panels; POST renders a document to a new image.
     *
     * The document holds library NAMES and never paths — that is what makes it
     * safe to store and hand around, since it cannot name a file outside the
     * library. Resolution happens on this side, which already knows where the
     * library is, and a name that resolves to nothing comes back as a missing
     * SOURCE rather than a failed render: one absent file must not cost the
     * other forty layers. */
    if (p === "/api/images/document") {
      if (req.method !== "POST") {
        try {
          const line = await new Promise((resolve, reject) => {
            const proc = spawn(config.python, [path.join(__dirname, "imgdoc.py"), "catalog"], { windowsHide: true });
            let so = "", se = "";
            proc.stdout.on("data", (d) => { so += d; });
            proc.stderr.on("data", (d) => { se += d; });
            proc.on("error", reject);
            proc.on("close", (code) => engineClose(resolve, reject, so, se, code, 300));
          });
          return json(res, 200, JSON.parse(line));
        } catch (err) {
          return imageFailure(res, err, 503, `The layer document is not readable: ${err.message}`);
        }
      }

      const b = await readBody(req);
      const doc = b.doc;
      if (!doc || typeof doc !== "object" || !Array.isArray(doc.layers)) {
        return json(res, 400, { error: "Give a `doc` with a layers array. GET this route for the catalog." });
      }

      /* Every library name the document mentions, at any depth — groups nest,
       * so this walks rather than scanning the top level.
       *
       * Written against imgdoc.py's SHAPE, not against the layer kinds that
       * happen to use it: `src` sits on image layers, and EVERY layer kind —
       * image, solid, text, adjustment, group, any of them — may carry a
       * mask whose `src` names a library image too (MASK_PARAMS is common to
       * all). A mask src this walk missed used to render the layer UNMASKED,
       * with a warning blaming a missing file that was sitting in the
       * library the whole time. */
      const sources = {};
      const missing = [];
      const stage = async (src) => {
        if (!src || typeof src !== "string") return;
        const nm = path.basename(src);
        if (nm in sources || missing.includes(nm)) return;
        const full = path.join(IMAGE_DIR, nm);
        // forward slashes: this path is read back by python
        try { await stat(full); sources[nm] = full.replace(/\\/g, "/"); }
        catch { missing.push(nm); }
      };
      const walk = async (layers) => {
        for (const l of layers || []) {
          if (!l || typeof l !== "object") continue;
          await stage(l.src);
          if (l.mask && typeof l.mask === "object") await stage(l.mask.src);
          if (Array.isArray(l.layers)) await walk(l.layers);
        }
      };
      await walk(doc.layers);

      const outName = `doc_${Date.now().toString(36)}.png`;
      const jobPath = path.join(IMAGE_DIR, `.doc_${Date.now().toString(36)}.json`);
      await writeFile(jobPath, JSON.stringify({
        doc, sources,
        out: path.join(IMAGE_DIR, outName),
        thumbOut: path.join(IMAGE_DIR, `${outName.replace(/\.png$/, "")}_t.png`),
        thumbSize: config.art.thumbSize,
        scale: Number(b.scale) > 0 ? Number(b.scale) : 1,
      }));
      try {
        const line = await new Promise((resolve, reject) => {
          const proc = spawn(config.python, [path.join(__dirname, "imgdoc.py"), "render", jobPath], { windowsHide: true });
          let so = "", se = "";
          proc.stdout.on("data", (d) => { so += d; });
          proc.stderr.on("data", (d) => { se += d; });
          proc.on("error", reject);
          proc.on("close", (code) => engineClose(resolve, reject, so, se, code));
        });
        const r = JSON.parse(line);
        if (r.ok === false) throw new Error(r.error || "the document did not render");
        /* The layered-document render seam. One `edit` event carrying the
         * layer-kind census (the document is the record of compositional
         * structure), plus an `author_layer` event when a HUMAN put text,
         * shape or paint layers in — those are human-authored contributions
         * (D1.3); an agent's layers are logged under the agent. */
        {
          const actor = prov.actorFrom(req);
          const kinds = {};
          const census = (layers) => {
            for (const l of layers || []) {
              if (!l || typeof l !== "object") continue;
              const k = l.type || "image";       // imgdoc.py stores kind as `type`
              kinds[k] = (kinds[k] || 0) + 1;
              if (Array.isArray(l.layers)) census(l.layers);
            }
          };
          census(doc.layers);
          provNote("library", {
            actor, type: "edit", asset: `images/${outName}`,
            data: { op: "document", layers: kinds, painted: r.painted ?? null },
          });
          // Typed text layers are authored expression (imgdoc has no paint/
          // shape layer kind — vectors ride the ops pipeline, logged there).
          if (kinds.text > 0) {
            provNote("library", {
              actor, type: "author_layer", asset: `images/${outName}`,
              data: { kind: "text", count: kinds.text },
            });
          }
        }
        /* ⚠ THE ROW, WITHOUT WHICH THE LINEAGE IS A DEAD END. This route wrote to
         * the ledger above and then left the picture with no parent, so
         * image_lineage came back as one entry with via:null — on the single
         * route whose whole job is composing MANY sources into one file. The
         * parents are the layers' own staged sources, which is what somebody
         * means by "where did this come from". */
        {
          const parents = Object.keys(sources);
          imageMeta.set(outName, {
            documentOf: parents.length ? parents : undefined,
            at: Date.now(), durationMs: null,
          });
          saveImageStore();
        }
        return json(res, 200, {
          ok: true, name: outName, width: r.width, height: r.height,
          painted: r.painted,
          // Both lists reach the caller. A layer the renderer skipped is the
          // thing a person most needs told about, and it has never been an error.
          missingSources: missing.length ? missing : undefined,
          missing: r.missing?.length ? r.missing : undefined,
          warnings: r.warnings?.length ? r.warnings : undefined,
        });
      } catch (err) {
        return imageFailure(res, err, 400, String(err.message || err));
      } finally {
        unlink(jobPath).catch(() => {});
      }
    }

    if (p === "/api/images/capabilities" && req.method !== "POST") {
      const CAPS = {
        selection: { mod: "imgselect", ops: ["selection"] },
        strokes:   { mod: "imgstroke", ops: ["strokes"] },
        shapes:    { mod: "imgshape",  ops: ["shapes"] },
        geometry:  { mod: "imgshape",  ops: ["canvas", "geometry"] },
        photo:     { mod: "imgphoto",  ops: ["photo"] },
        paths:     { mod: "imgpath",   ops: ["paths"] },
        liquify:   { mod: "imgpath",   ops: ["liquify"] },
        text:      { mod: "imgtext",   ops: ["text"] },
        // No pipeline stage of their own, so they are backed by a ROUTE and
        // that is what gets checked. imgdoc imports perfectly and has no route
        // yet; reporting it live would enable a Layers menu calling nothing.
        layerdoc:  { mod: "imgdoc",    ops: [], route: "/api/images/document" },
        export:    { mod: "imgexport", ops: [], route: "/api/images/export" },
      };
      const prog = [
        "import json,sys,os,re",
        `sys.path.insert(0, ${JSON.stringify(__dirname)})`,
        `caps = json.loads(${JSON.stringify(JSON.stringify(CAPS))})`,
        `src = open(${JSON.stringify(path.join(__dirname, "imagetools.py"))}, encoding="utf-8", errors="replace").read()`,
        `idx = open(${JSON.stringify(path.join(__dirname, "index.js"))}, encoding="utf-8", errors="replace").read()`,
        // The quote goes in via chr(34) so this JS string literal does not
        // have to carry it — escaping through three layers is how it broke.
        "Q = chr(34)",
        "read = set(re.findall(r'ops\\.get\\(' + Q + '([a-zA-Z]+)' + Q, src))",
        "out = {}",
        "why = {}",
        "for key, spec in caps.items():",
        "    try:",
        "        __import__(spec['mod'])",
        "        importable = True",
        "        note = ''",
        "    except Exception as exc:",
        "        importable = False",
        "        note = str(exc)[:160]",
        "    if spec['ops']:",
        "        wired = all(o in read for o in spec['ops'])",
        "    elif spec.get('route'):",
        // Look for a HANDLER, not the string: the capability table above names
        // the route, in this same file, so a bare substring search finds its
        // own declaration and every route reports itself present.
        "        wired = ('p === ' + Q + spec['route'] + Q) in idx",
        "    else:",
        "        wired = importable",
        "    out[key] = bool(importable and wired)",
        "    if not out[key]:",
        "        if note:",
        "            why[key] = note",
        "        elif spec['ops']:",
        "            why[key] = ('%s.py imports but apply_edit never reads %s'",
        "                        % (spec['mod'], ', '.join(o for o in spec['ops'] if o not in read)))",
        "        else:",
        "            why[key] = ('%s.py imports but %s has no handler'",
        "                        % (spec['mod'], spec.get('route') or 'it'))",
        "print(json.dumps({'capabilities': out, 'why': why}))",
      ].join("\n");
      try {
        const line = await new Promise((resolve, reject) => {
          const proc = spawn(config.python, ["-c", prog], { windowsHide: true });
          let so = "", se = "";
          proc.stdout.on("data", (d) => { so += d; });
          proc.stderr.on("data", (d) => { se += d; });
          proc.on("error", reject);
          proc.on("close", (code) => engineClose(resolve, reject, so, se, code, 300));
        });
        return json(res, 200, JSON.parse(line));
      } catch (err) {
        return imageFailure(res, err, 503, `Could not read the capabilities: ${err.message}`);
      }
    }

    if (p === "/api/images/measure" && req.method === "POST") {
      const b = await readBody(req);
      const name = path.basename(String(b.name || ""));
      if (!/\.(png|jpg|jpeg|webp)$/i.test(name)) return json(res, 400, { error: "bad name" });
      const src = path.join(IMAGE_DIR, name);
      try { await stat(src); } catch { return json(res, 404, { error: "no such image" }); }

      const prog = [
        "import json,sys",
        `sys.path.insert(0, ${JSON.stringify(__dirname)})`,
        "import numpy as np",
        "from PIL import Image",
        "import imgphoto",
        `im = Image.open(${JSON.stringify(src)}).convert("RGBA")`,
        "rgba = np.asarray(im).astype(np.float32) / 255.0",
        `spec = json.loads(${JSON.stringify(JSON.stringify({ tool: String(b.tool || ""), params: b.params || {} }))})`,
        "name = spec['tool']",
        "if name not in imgphoto.CATALOG:",
        "    print(json.dumps({'ok': False, 'error': 'No photo tool called \\\"%s\\\". There are %d: %s.' % (name, len(imgphoto.CATALOG), ', '.join(sorted(imgphoto.CATALOG)))}))",
        "    sys.exit(1)",
        "out = imgphoto.analyze(name, rgba, spec.get('params') or {})",
        "print(json.dumps({'ok': True, 'tool': name, 'result': out}, default=float))",
      ].join("\n");

      try {
        const line = await new Promise((resolve, reject) => {
          const proc = spawn(config.python, ["-c", prog], { windowsHide: true });
          let so = "", se = "";
          proc.stdout.on("data", (d) => { so += d; });
          proc.stderr.on("data", (d) => { se += d; });
          proc.on("error", reject);
          proc.on("close", () => {
            const tail = so.trim().split(/\r?\n/).pop();
            if (!tail) reject(new Error(se.trim().slice(-300) || "no answer"));
            else resolve(tail);
          });
        });
        const r = JSON.parse(line);
        if (r.ok === false) return json(res, 400, { error: r.error });
        return json(res, 200, r);
      } catch (err) {
        return json(res, 400, { error: String(err.message || err) });
      }
    }

    if (p === "/api/images/export" && req.method === "POST") {
      const b = await readBody(req);
      const name = path.basename(String(b.name || ""));
      if (!/\.(png|jpg|jpeg|webp)$/i.test(name)) return json(res, 400, { error: "bad name" });
      const src = path.join(IMAGE_DIR, name);
      try { await stat(src); } catch { return json(res, 404, { error: "no such image" }); }

      const opts = (b.opts && typeof b.opts === "object") ? b.opts : {};
      const FORMATS = { png: "png", jpeg: "jpg", jpg: "jpg", webp: "webp",
                        avif: "avif", tiff: "tif", ico: "ico", pdf: "pdf" };
      const fmt = String(opts.format || "png").toLowerCase();
      if (!FORMATS[fmt]) {
        return json(res, 400, { error: `Format "${opts.format}" is not one of: ${Object.keys(FORMATS).join(", ")}.` });
      }
      const stem = name.replace(/\.[^.]+$/, "");
      const outName = `${stem}_x${Date.now().toString(36)}.${FORMATS[fmt]}`;
      const jobPath = path.join(IMAGE_DIR, `.export_${Date.now().toString(36)}.json`);
      /* The CLI reads `export` (or `ops`), not `opts`, and byte targeting is a
       * separate mode rather than another key — it searches quality, so it
       * cannot be one encode. */
      const wantsTarget = Number.isFinite(Number(opts.maxBytes)) && Number(opts.maxBytes) > 0;
      /* `maxBytes`/`allowMiss` are TOP-LEVEL job keys for the "target" mode,
       * not export options — imgexport.resolve() validates the export opts
       * against its catalog and refuses unknown keys by name, so leaving them
       * inside `export:` failed EVERY export that asked for a byte budget
       * ("unknown option(s) ['maxBytes']"). Pop them before the job is written. */
      const exportOpts = { ...opts };
      delete exportOpts.maxBytes;
      delete exportOpts.allowMiss;
      /* The embed layer (SPEC D3): imgexport writes the provenance XMP into
       * PNG/JPEG and a `.provenance.json` sidecar beside anything else. The
       * marker half of the payload is not optional; the record half already
       * honours the user's embed toggle (built above the write, not in
       * python, so the toggle has exactly one reader). */
      const { payload: provPayload } = await imageProvenancePayload(name);
      await writeFile(jobPath, JSON.stringify({
        in: src, out: path.join(IMAGE_DIR, outName), export: exportOpts,
        maxBytes: wantsTarget ? Number(opts.maxBytes) : undefined,
        allowMiss: !!opts.allowMiss,
        provenance: provPayload,
      }));
      try {
        const line = await new Promise((resolve, reject) => {
          const proc = spawn(config.python, [path.join(__dirname, "imgexport.py"),
                                             wantsTarget ? "target" : "export", jobPath], { windowsHide: true });
          let so = "", se = "";
          proc.stdout.on("data", (d) => { so += d; });
          proc.stderr.on("data", (d) => { se += d; });
          proc.on("error", reject);
          proc.on("close", (code) => engineClose(resolve, reject, so, se, code));
        });
        let r; try { r = JSON.parse(line); } catch { throw new Error(`imgexport did not answer with JSON: ${line.slice(0, 200)}`); }
        if (r.ok === false) throw new Error(r.error || "export failed");
        await library.rescan?.().catch?.(() => {});
        // The export seals the origin map into the artifact — and the reply
        // says WHICH of embed/sidecar happened, never claiming one for the
        // other (D3.3).
        provNote("library", {
          actor: prov.actorFrom(req), type: "export", asset: `images/${name}`,
          data: { format: fmt, out: `images/${outName}`,
                  embedded: r.provenance || null, bytes: r.bytes ?? null },
        });
        return json(res, 200, { ok: true, name: outName, bytes: r.bytes, format: fmt,
                                width: r.width, height: r.height,
                                quality: r.quality, ignored: r.ignored,
                                provenance: r.provenance ?? null });
      } catch (err) {
        return imageFailure(res, err, 400, String(err.message || err));
      } finally {
        unlink(jobPath).catch(() => {});
      }
    }

    /* The exact selection edge, sampled at the same stage as an edit. A seed
     * marker cannot show a wand's connected region. Keep this in memory: a
     * selection click must not add a matte, thumbnail or ledger entry. */
    if (p === "/api/images/preview-selection" && req.method === "POST") {
      try {
        const b = await readBody(req, 8 * 1024 * 1024);
        const name = String(b.name || "");
        const documentId = String(b.documentId || "").trim();
        if (!!name === !!documentId) return json(res, 400, { error: "Pass one image name or documentId." });
        for (const key of ["selection", "frame"]) {
          if (b[key] != null && (typeof b[key] !== "object" || Array.isArray(b[key]))) {
            return json(res, 400, { error: `${key} must be an object.` });
          }
        }
        const frame = {};
        for (const k of ["canvas", "crop", "geometry", "rotate", "flipH", "flipV"]) {
          if ((b.frame || {})[k] !== undefined && (b.frame || {})[k] !== null) frame[k] = b.frame[k];
        }
        const job = { selection: b.selection || {}, frame, preview: true };
        if (documentId) {
          job.doc = (await imgdocRun("store", { action: "open", id: documentId })).doc;
          if (!job.doc) return json(res, 404, { error: "no such document" });
          job.dir = IMAGE_DIR;
        } else {
          if (name !== path.basename(name) || /[\\/]/.test(name) || !/\.(png|jpg|jpeg|webp)$/i.test(name)) {
            return json(res, 400, { error: "Use an image library filename, not a path." });
          }
          job.src = path.join(IMAGE_DIR, name);
          try { await stat(job.src); } catch { return json(res, 404, { error: "no such image" }); }
        }
        const result = await imgWorker().run("describe", job);
        result.says = result.empty ? "This selection covers no pixels."
          : result.everything ? "This selection covers the whole picture."
            : `${((Number(result.coverage) || 0) * 100).toFixed(1)}% of the picture is selected.`;
        res.setHeader("Cache-Control", "no-store");
        return json(res, 200, result);
      } catch (err) {
        if (err.tooBig) return json(res, 413, { error: err.message });
        return imageFailure(res, await imageRefusal(err), 400, String(err.message || err));
      }
    }

    /* WHAT A SELECTION ACTUALLY CAUGHT — before an edit is spent on it.
     *
     * ⚠ AN EMPTY SELECTION IS A SILENT NO-OP EVERYWHERE ELSE. imgselect's
     * resolve() is explicit that an empty or degenerate shape list is a mask of
     * zeros and "every op becomes a no-op", so a wand tolerance that catches
     * nothing writes a file identical to its input and answers ok. This is the
     * only thing in the system that can say so, and until now nothing could
     * call it. */
    if (p === "/api/images/describe-selection" && req.method === "POST") {
      const b = await readBody(req);
      const name = path.basename(String(b.name || ""));
      if (!name || !imageMeta.get(name)) {
        return json(res, 404, { error: `${name || "(no name)"} is not in the image library.`, reason: "name" });
      }
      /* ⚠ THE FRAME THE SHAPES WERE WRITTEN IN. A selection is resolved at
       * stage 4, after canvas/crop/geometry, and the editor writes its shapes
       * in exactly those coordinates — so describing one against the raw
       * source while a crop is pending measures a DIFFERENT PICTURE and
       * reports the coverage of it, confidently. Only the stages that move a
       * coordinate travel: the adjustments and effects cannot, and running
       * them here would spend real time to change nothing. */
      const dframe = {};
      for (const k of ["canvas", "crop", "geometry", "rotate", "flipH", "flipV"]) {
        if ((b.frame || {})[k] !== undefined && (b.frame || {})[k] !== null) dframe[k] = b.frame[k];
      }
      const jobPath = path.join(IMAGE_DIR, `.describe_${Date.now().toString(36)}.json`);
      await writeFile(jobPath, JSON.stringify({
        src: path.join(IMAGE_DIR, name), selection: b.selection || {}, frame: dframe,
      }), "utf8");
      try {
        const line = await new Promise((resolve, reject) => {
          const proc = spawn(config.python, [path.join(__dirname, "imagetools.py"), "describe", jobPath], { windowsHide: true });
          let out = "", err = "";
          proc.stdout.on("data", (d) => (out += d));
          proc.stderr.on("data", (d) => (err += d));
          proc.on("error", (e) => reject(new Error(e.message)));
          proc.on("close", () => {
            const lines = out.split(/\r?\n/).map((x) => x.trim()).filter(Boolean);
            if (!lines.length) return reject(new Error(err.trim().split("\n").pop() || "no answer"));
            resolve(lines[lines.length - 1]);
          });
        });
        const r = JSON.parse(line);
        if (r.ok === false) return json(res, 400, { error: r.error || "the selection could not be resolved" });
        /* The sentence, composed here once rather than by each caller: the
         * numbers are the answer and the reading of them is the useful part. */
        const pct = (Number(r.coverage) || 0) * 100;
        r.says = r.empty
          ? "This selection caught NOTHING. Every op you run through it will do nothing and still report success \u2014 widen the tolerance, or check the colour you sampled."
          : r.everything
            ? "This selection covers the whole picture, so it is the same as no selection at all."
            : `${pct.toFixed(1)}% of the picture, ${r.fullyIn} pixels fully in and ${r.partial} on the soft edge.`;
        return json(res, 200, r);
      } catch (e) {
        return json(res, 500, { error: `The selection could not be described: ${e.message}` });
      } finally {
        await unlink(jobPath).catch(() => {});
      }
    }
    /* WHERE THE TYPE WILL LAND, BEFORE THERE IS A PICTURE TO LAND ON.
     *
     * A layout has to commit to a size and a box before it renders, and
     * everything else in this editor answers that question by rendering and
     * looking. imgtext.measure_text() returns the ink box, the line count, the
     * baseline step and whether the text overflowed — and its own CLI
     * docstring says it was shaped for the {mode, jobPath} spawn this file was
     * already doing everywhere. This file had never mentioned imgtext.py. */
    if (p === "/api/images/measure-text" && req.method === "POST") {
      const b = await readBody(req);
      const spec = b.text && typeof b.text === "object" ? b.text : b.spec;
      if (!spec || typeof spec !== "object") return json(res, 400, { error: "give a `text` spec." });
      const jobPath = path.join(IMAGE_DIR, `.mtext_${Date.now().toString(36)}.json`);
      await mkdir(IMAGE_DIR, { recursive: true });
      await writeFile(jobPath, JSON.stringify({ text: spec }), "utf8");
      try {
        const line = await new Promise((resolve, reject) => {
          const proc = spawn(config.python, [path.join(__dirname, "imgtext.py"), "measure", jobPath], { windowsHide: true });
          let so = "", se = "";
          proc.stdout.on("data", (d) => { so += d; });
          proc.stderr.on("data", (d) => { se += d; });
          proc.on("error", reject);
          proc.on("close", (code) => engineClose(resolve, reject, so, se, code));
        });
        const r = JSON.parse(line);
        if (r.ok === false) return json(res, 400, { error: r.error || "the type could not be measured" });
        return json(res, 200, { ok: true, ...r });
      } catch (err) {
        return imageFailure(res, err, 400, `measure failed: ${err.message}`);
      } finally {
        unlink(jobPath).catch(() => {});
      }
    }

    /* WHY A LETTER FILLED SOLID.
     *
     * ⚠ BOTH WAYS TO GET A FIGURE WITH HOLES WRONG ARE SILENT. An open
     * contour fills identically to a closed one and strokes with a seam where
     * it starts; a counter wound the same way as the contour around it is
     * simply not a hole under nonzero, and the 'o' comes back a solid blob.
     * Neither can raise — both are legal figures somebody might mean — so
     * imgpath.check_figure() says it out loud instead, naming the contour and
     * what to do to it. It had a catalog entry and a test suite and no door.
     *
     * The report's own `ok` means "no problems with the figure" and the
     * envelope's means "the call worked": a figure with a backwards hole is a
     * successful diagnosis, not a failed request, and collapsing the two would
     * make the tool refuse exactly the case it exists for. */
    if (p === "/api/images/check-figure" && req.method === "POST") {
      const b = await readBody(req);
      const figure = b.figure ?? b.paths ?? null;
      if (figure === null || typeof figure !== "object") {
        return json(res, 400, { error: "give a `figure`: the {paths: [...]} spec you were about to draw." });
      }
      const jobPath = path.join(IMAGE_DIR, `.figure_${Date.now().toString(36)}.json`);
      await mkdir(IMAGE_DIR, { recursive: true });
      await writeFile(jobPath, JSON.stringify({
        figure: b.figure ? b.figure : { paths: b.paths },
        rule: b.rule || null,
      }), "utf8");
      try {
        const line = await new Promise((resolve, reject) => {
          const proc = spawn(config.python, [path.join(__dirname, "imgpath.py"), "check", jobPath], { windowsHide: true });
          let so = "", se = "";
          proc.stdout.on("data", (d) => { so += d; });
          proc.stderr.on("data", (d) => { se += d; });
          proc.on("error", reject);
          proc.on("close", (code) => engineClose(resolve, reject, so, se, code));
        });
        const r = JSON.parse(line);
        if (r.ok === false) return json(res, 400, { error: r.error || "the figure could not be checked" });
        const rep = r.report || {};
        /* The reading of the numbers, composed once here so the panel and an
         * agent get the same words. A report with an empty `problems` list is
         * the only good case; everything else names a contour. */
        const says = rep.ok
          ? `${rep.contours} contour${rep.contours === 1 ? "" : "s"}, ${rep.holes?.length || 0} of them holes — this figure will fill the way you drew it.`
          : (rep.problems || []).join(" ");
        /* ⚠ `ok` MEANT TWO THINGS AND THE SPREAD PICKED THE WRONG ONE. The
         * report carries its own `ok` — "this figure has no problems" — and
         * spreading it after the envelope's overwrote it, so a figure with a
         * backwards counter answered {ok:false} and every caller here reads a
         * top-level ok:false as a failed request. That is the exact confusion
         * the comment above warns about, written into the line below it.
         * The verdict gets its own word instead. */
        return json(res, 200, { ...rep, ok: true, clean: rep.ok === true,
                                says, notes: r.notes || undefined });
      } catch (err) {
        return imageFailure(res, err, 400, `check failed: ${err.message}`);
      } finally {
        unlink(jobPath).catch(() => {});
      }
    }

    /* THE LUT SHELF — list what is on it, and put one on it.
     *
     * LUTs live beside the pictures in `_luts/`, for the same reason the
     * document shelf does: server/config.js owns where this app writes, and a
     * second opinion about that is how two features disagree about where the
     * user's work is. */
    if (p === "/api/images/luts" && req.method !== "POST") {
      const dir = path.join(IMAGE_DIR, "_luts");
      let names = [];
      try { names = (await readdir(dir)).filter((f) => /\.(cube|3dl)$/i.test(f)); } catch { /* none yet */ }
      const rows = [];
      for (const n of names.slice(0, 500)) {
        const st = await stat(path.join(dir, n)).catch(() => null);
        rows.push({ name: n, bytes: st?.size ?? 0, at: st?.mtimeMs ?? 0 });
      }
      rows.sort((a, b) => b.at - a.at);
      return json(res, 200, { ok: true, luts: rows });
    }

    if (p === "/api/images/luts" && req.method === "POST") {
      const b = await readBody(req);
      /* ⚠ A NAME FROM A CLIENT IS NOT A PATH. basename strips every directory
       * it might be carrying, and the extension is a whitelist rather than a
       * blacklist — the question is what this shelf holds, not what it refuses. */
      const name = path.basename(String(b.name || "")).slice(0, 120);
      if (!/\.(cube|3dl)$/i.test(name)) {
        return json(res, 400, { error: "a LUT is a .cube or .3dl file. Name it with one of those." });
      }
      const raw = String(b.data || "");
      /* ⚠ CAPPED BEFORE THE DECODE, NOT AFTER. Base64 is 4/3 of the bytes it
       * carries, so the string length bounds the file without materialising it;
       * checking the decoded length would mean having already decoded it. A
       * 65-cubed LUT is 274,625 lines and still well under this. */
      const MAX_LUT_BYTES = 64 * 1024 * 1024;
      if (raw.length > MAX_LUT_BYTES * 1.4) {
        return json(res, 413, { error: `that file is larger than ${Math.round(MAX_LUT_BYTES / 1048576)} MB, which is far past any real LUT. Nothing was read.` });
      }
      const dir = path.join(IMAGE_DIR, "_luts");
      await mkdir(dir, { recursive: true });
      const dest = path.join(dir, name);
      const bytes = /^data:/.test(raw)
        ? Buffer.from(raw.slice(raw.indexOf(",") + 1), "base64")
        : Buffer.from(raw, "utf8");
      await writeFile(dest, bytes);
      /* ⚠ PARSED BEFORE THE REPLY SAYS IT WORKED. "Uploaded" must not be able
       * to mean "a file that turns out not to be a LUT is now on the shelf and
       * will fail the first time somebody picks it". */
      const jobPath = path.join(IMAGE_DIR, `.lutinfo_${Date.now().toString(36)}.json`);
      await writeFile(jobPath, JSON.stringify({ lut: dest }), "utf8");
      try {
        const line = await new Promise((resolve, reject) => {
          const proc = spawn(config.python, [path.join(__dirname, "imglut.py"), "info", jobPath], { windowsHide: true });
          let so = "", se = "";
          proc.stdout.on("data", (d) => { so += d; });
          proc.stderr.on("data", (d) => { se += d; });
          proc.on("error", reject);
          proc.on("close", () => resolve((so.trim().split("\n").pop()) || se));
        });
        const r = JSON.parse(line);
        if (r.ok === false) {
          await unlink(dest).catch(() => {});
          return json(res, 400, { error: r.error || "that file is not a LUT this can read. Nothing was kept." });
        }
        return json(res, 200, { ok: true, name, bytes: bytes.length, ...r });
      } catch (err) {
        await unlink(dest).catch(() => {});
        return json(res, 400, { error: `the LUT could not be read: ${err.message}. Nothing was kept.` });
      } finally {
        unlink(jobPath).catch(() => {});
      }
    }

    /* WHAT A LUT IS, without applying it — title, kind, size, domain, and the
     * things it cannot know. */
    if (p === "/api/images/lut-info" && req.method === "POST") {
      const b = await readBody(req);
      const lut = path.basename(String(b.lut || ""));
      if (!/\.(cube|3dl)$/i.test(lut)) return json(res, 400, { error: "which LUT? Give the file name from /api/images/luts." });
      const jobPath = path.join(IMAGE_DIR, `.lutinfo_${Date.now().toString(36)}.json`);
      await writeFile(jobPath, JSON.stringify({ lut: path.join(IMAGE_DIR, "_luts", lut) }), "utf8");
      try {
        const line = await new Promise((resolve, reject) => {
          const proc = spawn(config.python, [path.join(__dirname, "imglut.py"), "info", jobPath], { windowsHide: true });
          let so = "", se = "";
          proc.stdout.on("data", (d) => { so += d; });
          proc.stderr.on("data", (d) => { se += d; });
          proc.on("error", reject);
          proc.on("close", () => resolve((so.trim().split("\n").pop()) || se));
        });
        const r = JSON.parse(line);
        if (r.ok === false) return json(res, 400, { error: r.error || "that LUT could not be read" });
        return json(res, 200, r);
      } catch (err) {
        return json(res, 400, { error: `lut-info failed: ${err.message}` });
      } finally {
        unlink(jobPath).catch(() => {});
      }
    }

    /* THE LOOK, ON THE PICTURE. A new library file, like every other edit. */
    if (p === "/api/images/lut" && req.method === "POST") {
      const b = await readBody(req);
      const name = path.basename(String(b.name || ""));
      if (!/\.(png|jpg|jpeg|webp)$/i.test(name)) return json(res, 400, { error: "bad name" });
      const lut = path.basename(String(b.lut || ""));
      if (!/\.(cube|3dl)$/i.test(lut)) return json(res, 400, { error: "which LUT? Give the file name from /api/images/luts." });
      const src = path.join(IMAGE_DIR, name);
      try { await stat(src); } catch { return json(res, 404, { error: "no such image" }); }
      const tag = Date.now().toString(36);
      const outName = `${name.replace(/\.[^.]+$/, "")}_lut${tag}.png`;
      const jobPath = path.join(IMAGE_DIR, `.lut_${tag}.json`);
      await writeFile(jobPath, JSON.stringify({
        in: src, out: path.join(IMAGE_DIR, outName),
        lut: path.join(IMAGE_DIR, "_luts", lut),
        strength: b.strength === undefined ? 100 : Number(b.strength),
        interpolation: b.interpolation || "tetrahedral",
      }), "utf8");
      try {
        const line = await new Promise((resolve, reject) => {
          const proc = spawn(config.python, [path.join(__dirname, "imglut.py"), "apply", jobPath], { windowsHide: true });
          let so = "", se = "";
          proc.stdout.on("data", (d) => { so += d; });
          proc.stderr.on("data", (d) => { se += d; });
          proc.on("error", reject);
          proc.on("close", () => resolve((so.trim().split("\n").pop()) || se));
        });
        const r = JSON.parse(line);
        if (r.ok === false) return json(res, 400, { error: r.error || "the LUT could not be applied" });
        imageMeta.set(outName, { ...(imageMeta.get(name) || {}), editedFrom: name,
          lut, lutTitle: r.lut?.title || null, lutStrength: b.strength ?? 100,
          at: Date.now(), durationMs: null });
        saveImageStore();
        provNote("library", {
          actor: prov.actorFrom(req), type: "edit", asset: `images/${outName}`,
          data: { op: "lut", lut, title: r.lut?.title || null,
                  strength: b.strength ?? 100, derivedFrom: `images/${name}` },
        });
        delete r.out;
        return json(res, 200, { ok: true, name: outName, ...r });
      } catch (err) {
        return json(res, 400, { error: `lut failed: ${err.message}` });
      } finally {
        unlink(jobPath).catch(() => {});
      }
    }

    /* DOES THIS PICTURE HAVE A SHAPE TO STYLE?
     *
     * ⚠ A LAYER STYLE NEEDS A LAYER, AND A PHOTOGRAPH IS OPAQUE EVERYWHERE.
     * In a document a style decorates the layer's alpha — the bevel bevels
     * that shape, the glow glows around it. A flat picture has alpha 1 in every
     * pixel, so each of the ten either paints the whole frame or does nothing
     * at all. Measured on a plate at defaults: stroke, outerGlow and dropShadow
     * changed 0.0000; the other seven changed every pixel. Both failure modes
     * at once, which is why the shape has to come from somewhere — a selection,
     * or the picture's own alpha when it is a cutout.
     *
     * This route answers that question without painting, so the Layer Style
     * control can be dark with a reason in its tooltip rather than live and
     * refusing. `ok` is the call; `report.shaped` is the answer. */
    if (p === "/api/images/describe-styles" && req.method === "POST") {
      const b = await readBody(req);
      const name = path.basename(String(b.name || ""));
      if (!/\.(png|jpg|jpeg|webp)$/i.test(name)) return json(res, 400, { error: "bad name" });
      const src = path.join(IMAGE_DIR, name);
      try { await stat(src); } catch { return json(res, 404, { error: "no such image" }); }
      const jobPath = path.join(IMAGE_DIR, `.styles_${Date.now().toString(36)}.json`);
      await writeFile(jobPath, JSON.stringify({
        in: src, selection: b.selection || null, useAlpha: b.useAlpha === true,
      }), "utf8");
      try {
        const line = await new Promise((resolve, reject) => {
          const proc = spawn(config.python, [path.join(__dirname, "imgstyles.py"), "describe", jobPath], { windowsHide: true });
          let so = "", se = "";
          proc.stdout.on("data", (d) => { so += d; });
          proc.stderr.on("data", (d) => { se += d; });
          proc.on("error", reject);
          proc.on("close", (code) => engineClose(resolve, reject, so, se, code));
        });
        const r = JSON.parse(line);
        if (r.ok === false) return json(res, 400, { error: r.error || "the styles could not be described" });
        return json(res, 200, { ok: true, ...r });
      } catch (err) {
        return imageFailure(res, err, 400, `describe-styles failed: ${err.message}`);
      } finally {
        unlink(jobPath).catch(() => {});
      }
    }

    /* THE VECTOR SIDE, AS A FILE.
     *
     * server/imgpath.py is a full pen tool — beziers, booleans, offset, stroke
     * outlines, fill rules — and server/vfx/shapes.py calls itself "the vector
     * side of the compositor". Everything either makes could only ever leave as
     * PIXELS. Meanwhile `vectorize` has always turned a picture INTO vectors, so
     * the app could make vectors from a photograph and not from its own pen.
     *
     * ⚠ A FIGURE WITH HOLES IS ONE <path> WITH SEVERAL SUBPATHS. Emit one
     * element per contour and the counters fill solid in every renderer on
     * earth — measured here at 0.75 IoU against the correct file, with the
     * centre pixel reading ink instead of hole. imgsvg does it right and runs
     * check_figure on the way out; `figureOk` carries that verdict. */
    if (p === "/api/images/svg" && req.method === "POST") {
      const b = await readBody(req);
      const kind = b.text ? "text" : "paths";
      if (kind === "paths" && !(b.figure || b.paths || b.items)) {
        return json(res, 400, { error: "give a `figure` (the {paths:[...]} spec you would draw), or a `text` spec." });
      }
      const tag = Date.now().toString(36);
      const outName = `${(String(b.name || "vector").replace(/[^A-Za-z0-9_-]/g, "") || "vector").slice(0, 40)}_${tag}.svg`;
      const jobPath = path.join(IMAGE_DIR, `.svg_${tag}.json`);
      await mkdir(IMAGE_DIR, { recursive: true });
      /* Everything the caller sent EXCEPT the keys this route owns. The paint
       * parameters are imgpath's own `draw` params by object identity, so the
       * job that draws a figure and the job that exports it are one object and
       * re-listing them here would be a second, drifting copy. */
      const { name: _n, out: _o, ...rest } = b;
      await writeFile(jobPath, JSON.stringify({
        ...rest, out: path.join(IMAGE_DIR, outName),
      }), "utf8");
      try {
        const line = await new Promise((resolve, reject) => {
          const proc = spawn(config.python, [path.join(__dirname, "imgsvg.py"), kind, jobPath], { windowsHide: true });
          let so = "", se = "";
          proc.stdout.on("data", (d) => { so += d; });
          proc.stderr.on("data", (d) => { se += d; });
          proc.on("error", reject);
          proc.on("close", (code) => engineClose(resolve, reject, so, se, code));
        });
        const r = JSON.parse(line);
        if (r.ok === false) return json(res, 400, { error: r.error || "the SVG could not be written" });
        /* ⚠ A TEXT EXPORT HAS NO PARENT PICTURE. The outlines came out of a
         * FONT FILE, not out of a render, and `vectorFrom` would claim a
         * lineage that does not exist — the provenance ledger is folded into
         * the credit list, so an invented parent is an invented contributor. */
        imageMeta.set(outName, {
          prompt: kind === "text"
            ? `type outlines: ${String(b.text?.content || "").slice(0, 60)}`
            : "vector figure",
          svgOf: kind, fromFont: kind === "text" ? (b.text?.font || null) : undefined,
          contours: r.contours ?? r.subpaths ?? null, at: Date.now(), durationMs: null });
        saveImageStore();
        provNote("library", {
          actor: prov.actorFrom(req), type: "edit", asset: `images/${outName}`,
          data: { op: `svg.${kind}`, elements: r.elements ?? null, figureOk: r.figureOk !== false },
        });
        delete r.out;
        return json(res, 200, { ok: true, name: outName, ...r });
      } catch (err) {
        return imageFailure(res, err, 400, `svg export failed: ${err.message}`);
      } finally {
        unlink(jobPath).catch(() => {});
      }
    }

    /* THE DOCUMENT SHELF — the file this editor never had.
     *
     * A layered document has been renderable since imgdoc.py was written, and
     * it lived for exactly one POST: build a twelve-layer comp, render it, and
     * nothing on disk was the COMP. Every program that does this has a file
     * for it. `save` mints an id and a slug when the document has none, so
     * "save a new one" and "save the one I have open" are one call and a
     * caller never has to decide which it is doing.
     *
     * ⚠ A DOCUMENT OFF DISK IS AS UNTRUSTED AS ONE OFF THE WIRE. The shelf is
     * a plain JSON file any process on this machine can write, so `open` runs
     * what it read through the same normalize() a posted document goes
     * through, and hands back the warnings. "We wrote it, therefore it is well
     * formed" is an assumption about every other program on the box. */
    if (p === "/api/images/documents" && req.method === "POST") {
      const b = await readBody(req);
      const action = String(b.action || "").trim();
      if (!["save", "open", "list", "delete"].includes(action)) {
        return json(res, 400, { error: `action must be save, open, list or delete — got "${action}".` });
      }
      const jobPath = path.join(IMAGE_DIR, `.shelf_${Date.now().toString(36)}.json`);
      await mkdir(IMAGE_DIR, { recursive: true });
      await writeFile(jobPath, JSON.stringify({
        /* forward slashes: python reads this path back */
        dir: IMAGE_DIR.replace(/\\/g, "/"), action,
        doc: b.doc || null, id: b.id ? String(b.id) : null,
      }), "utf8");
      try {
        const line = await new Promise((resolve, reject) => {
          const proc = spawn(config.python, [path.join(__dirname, "imgdoc.py"), "store", jobPath], { windowsHide: true });
          let so = "", se = "";
          proc.stdout.on("data", (d) => { so += d; });
          proc.stderr.on("data", (d) => { se += d; });
          proc.on("error", reject);
          proc.on("close", (code) => engineClose(resolve, reject, so, se, code));
        });
        const r = JSON.parse(line);
        if (r.ok === false) return json(res, 400, { error: r.error || "the shelf refused that" });
        /* ⚠ THE SHELF PATH IS A PATH ON THIS MACHINE. It is useful to the
         * engine and to nobody on the other end of an HTTP reply, and shipping
         * absolute paths to a browser is how a directory layout leaks. */
        delete r.shelf;
        /* A saved or deleted document is a change to the record of the work,
         * so it is a ledger event like every other edit. `open` and `list`
         * read and are not. */
        if (action === "save" || action === "delete") {
          provNote("library", {
            actor: prov.actorFrom(req), type: "edit",
            asset: `documents/${r.id || r.deleted?.id || "?"}`,
            data: { op: `document.${action}`, name: r.name || r.deleted?.name || null,
                    layers: r.layers ?? r.deleted?.layers ?? null },
          });
        }
        return json(res, 200, r);
      } catch (err) {
        return imageFailure(res, err, 400, `the document shelf failed: ${err.message}`);
      } finally {
        unlink(jobPath).catch(() => {});
      }
    }

    /* LAYER EDITS ON A SHELVED DOCUMENT, applied ALL OR NONE.
     *
     * The alternative to one call is read-modify-write from the client, and
     * that loses every edit anyone else made in between — which is exactly
     * what a shelf is for. Each op returns a new document, so apply_edits
     * keeps the half-applied case from existing at all: a shelf holding a
     * document that is neither what it was nor what was asked for has no way
     * back, because the undo buffer is in the browser that is now wrong. */
    /* PAINT ONTO ONE LAYER OF A DOCUMENT.
     *
     * ⚠ THE RASTER LAYER ALREADY EXISTED. The standing conclusion was that
     * imgdoc stores NAMES and never bytes, so a painted pixel had nowhere to
     * live and a new layer kind had to be built. A layer whose pixels are a
     * library picture IS a raster layer — the `image` kind — and its bytes
     * live where every picture's bytes live. What was missing was a door.
     *
     * ⚠ IT IS NOT AN EDIT_OP, and that is deliberate. Every entry in
     * imgdoc's EDIT_OPS is a pure doc -> doc transform: apply_edits has no
     * resolver, no writer and no way to reach a pixel. Painting happens here,
     * where I/O lives, and the document only learns the new name.
     *
     * ⚠ AND IT GOES THROUGH apply_edit, the flat editor's own engine, so an
     * agent painting a layer and a person dragging a brush commit the same
     * bytes — which is what imgstroke's docstring asks for in as many words.
     *
     * ⚠ THE SOURCE IS NEVER OVERWRITTEN. One library picture can be the
     * source of several layers in several documents; painting writes a new one
     * and repoints this layer, or it would edit pictures nobody asked about. */
    if (p === "/api/images/document-paint" && req.method === "POST") {
      const b = await readBody(req, 8 * 1024 * 1024);
      const id = String(b.id || "").trim();
      const ref = String(b.ref || "").trim();
      if (!id) return json(res, 400, { error: "which document? Pass `id` from /api/images/documents." });
      if (!ref) return json(res, 400, { error: "which layer? Pass `ref` \u2014 a layer id from the document." });
      const ops = (b.ops && typeof b.ops === "object" && !Array.isArray(b.ops)) ? b.ops : null;
      if (!ops || !Object.keys(ops).length) {
        return json(res, 400, { error: "nothing to paint \u2014 `ops` takes the same shape /api/images/edit does (strokes, shapes, paths, clear, selection)." });
      }
      const paintKeys = new Set(["strokes", "shapes", "paths", "clear", "selection"]);
      if (Object.keys(ops).some(key => !paintKeys.has(key)) || !["strokes", "shapes", "paths", "clear"].some(key => key in ops)) {
        return json(res, 400, { error: "Document paint takes strokes, shapes, paths or clear, with an optional selection. Geometry and other image adjustments require rendering the document to a new image first." });
      }
      try {
        const doc = (await imgdocRun("store", { action: "open", id })).doc;
        if (!doc) return json(res, 404, { error: `no document called "${id}".` });
        const found = findDocLayer(doc.layers || [], ref);
        if (!found) return json(res, 404, { error: `no layer "${ref}" in that document.` });
        if (found.type !== "image" || !found.src) {
          return json(res, 400, {
            error: `layer "${found.name || ref}" is a ${found.type} layer, and only an image layer holds pixels to paint on. `
              + `A solid, gradient, shape or text layer is regenerated from its parameters on every render, so a stroke would be discarded the next time it drew.`,
          });
        }
        if (found.locked) {
          return json(res, 400, { error: `layer "${found.name || ref}" is locked. Unlock it first: document-edit update_layer with {"locked": false}.` });
        }
        const src = path.join(IMAGE_DIR, path.basename(found.src));
        try { await stat(src); } catch { return json(res, 404, { error: `the layer names "${found.src}", which is not in the library.` }); }
        await imageEditor.paintTarget({ doc, ref });

        const stamp = `${Date.now().toString(36)}${Math.floor(Math.random() * 1296).toString(36)}`;
        const outName = `${path.basename(found.src).replace(/\.[^.]+$/, "")}_p${stamp}.png`;
        /* ⚠ STAGED OUTSIDE IMAGE_DIR, WITH A REAL EXTENSION. apply_edit takes
         * its save format from the extension, so a .tmp name is refused outright
         * ("unknown file extension: .tmp"); and a .png name inside IMAGE_DIR
         * would be matched by the gallery's own listing for the few milliseconds
         * before the rename. A sibling directory is neither. Same volume, so
         * adoptEngineImage's rename is still a rename. */
        const stage = path.join(config.outputDir, ".paint");
        await mkdir(stage, { recursive: true }).catch(() => {});
        const tmp = path.join(stage, `${stamp}.png`);
        await imgWorker().run("edit", { in: src, out: tmp, ops, thumbOut: null });
        await adoptEngineImage(tmp, outName, path.basename(found.src),
          { paintedLayer: ref, ofDocument: id });

        const after = await imgdocRun("edit", {
          id, doc: true, expectedUpdatedAt: doc.updatedAt,
          ops: [{ op: "update_layer", ref, patch: { src: outName } }],
        });
        const actor = prov.actorFrom(req);
        provNote("library", {
          actor, type: "edit", asset: `documents/${id}`,
          data: { op: "document.paint", layer: ref, src: outName, ops: Object.keys(ops) },
        });
        return json(res, 200, {
          ok: true, id, ref, src: outName, url: `/api/image/${outName}`,
          layers: after.layers ?? null, doc: after.doc ?? null,
        });
      } catch (err) {
        /* A missing module (the warm worker's, or imgdoc's 409) keeps its
         * setup id and pip line; anything else keeps its own sentence. */
        return imageFailure(res, await imageRefusal(err), 400, String(err.message || err));
      }
    }

    if (p === "/api/images/document-edit" && req.method === "POST") {
      const b = await readBody(req);
      const id = String(b.id || "").trim();
      if (!id) return json(res, 400, { error: "which document? Pass the `id` or the slug from /api/images/documents." });
      if (!Array.isArray(b.ops) || !b.ops.length) return json(res, 400, { error: "give at least one op." });
      const jobPath = path.join(IMAGE_DIR, `.docedit_${Date.now().toString(36)}.json`);
      await writeFile(jobPath, JSON.stringify({
        dir: IMAGE_DIR.replace(/\\/g, "/"), id, ops: b.ops, doc: b.doc === true,
      }), "utf8");
      try {
        const line = await new Promise((resolve, reject) => {
          const proc = spawn(config.python, [path.join(__dirname, "imgdoc.py"), "edit", jobPath], { windowsHide: true });
          let so = "", se = "";
          proc.stdout.on("data", (d) => { so += d; });
          proc.stderr.on("data", (d) => { se += d; });
          proc.on("error", reject);
          proc.on("close", (code) => engineClose(resolve, reject, so, se, code));
        });
        const r = JSON.parse(line);
        if (r.ok === false) return json(res, 400, { error: r.error || "the edit was refused" });
        delete r.shelf;
        provNote("library", {
          actor: prov.actorFrom(req), type: "edit", asset: `documents/${r.id || id}`,
          data: { op: "document.edit", applied: r.applied || [], layers: r.layers ?? null },
        });
        return json(res, 200, r);
      } catch (err) {
        return imageFailure(res, err, 400, `the document edit failed: ${err.message}`);
      } finally {
        unlink(jobPath).catch(() => {});
      }
    }

    /* THE MATTE ON ITS OWN, with no edit attached.
     *
     * A baked matte is an INPUT elsewhere in this repo — vfx `setMatte` reads a
     * matte layer's luminance, gradientWipe and displacementMap take maps, and
     * imgdoc's `mask.src` takes a library name. Key a neon sign on one cover
     * frame, bake it, and drive the chorus cut's luma wipe with it.
     *
     * ⚠ apply_edit ALWAYS WRITES `out`. There is no matte-only path through
     * it and inventing one would mean a second code path resolving selections,
     * which is how two answers to "what did the wand catch" start. So `out`
     * goes to a dot-prefixed temp beside the other job files and is unlinked:
     * asking for a matte must not quietly leave an untouched duplicate of the
     * picture in the gallery. */
    if (p === "/api/images/bake-selection" && req.method === "POST") {
      const b = await readBody(req);
      const name = path.basename(String(b.name || ""));
      if (!/\.(png|jpg|jpeg|webp)$/i.test(name)) return json(res, 400, { error: "bad name" });
      const src = path.join(IMAGE_DIR, name);
      try { await stat(src); } catch { return json(res, 404, { error: "no such image" }); }
      const stem = name.replace(/\.[^.]+$/, "");
      const tag = Date.now().toString(36);
      const outName = `${stem}_m${tag}.png`;
      const scratch = path.join(IMAGE_DIR, `.bake_${tag}.png`);
      const jobPath = path.join(IMAGE_DIR, `.bake_${tag}.json`);
      /* ⚠ ONLY THE STAGES THAT MOVE A COORDINATE. The selection is resolved
       * at stage 4 — after canvas, crop and geometry — so a bake sent without
       * them resolves the editor's shapes against a frame they were never
       * written in: right numbers, wrong picture, and no error anywhere.
       * Whitelisted by name because `ops` also carries the adjustments and the
       * 88 effects, and none of those move a coordinate: running them would
       * cost real time on a file this route unlinks, and an alpha-changing
       * effect would quietly change what a `channel` selection catches. */
      const frame = {};
      for (const k of ["canvas", "crop", "geometry", "rotate", "flipH", "flipV"]) {
        if ((b.frame || {})[k] !== undefined && (b.frame || {})[k] !== null) frame[k] = b.frame[k];
      }
      await writeFile(jobPath, JSON.stringify({
        in: src, out: scratch, thumbOut: null,
        maskOut: path.join(IMAGE_DIR, outName),
        ops: { ...frame, selection: b.selection || {} },
      }));
      try {
        const out = await new Promise((resolve, reject) => {
          const proc = spawn(config.python, [path.join(__dirname, "imagetools.py"), "edit", jobPath], { windowsHide: true });
          let so = "", se = "";
          proc.stdout.on("data", (d) => { so += d; });
          proc.stderr.on("data", (d) => { se += d; });
          proc.on("close", (code) => code === 0 ? resolve(so) : reject(new Error(se.slice(-300) || `exit ${code}`)));
        });
        const r = JSON.parse(out.trim().split("\n").pop());
        if (!r.ok || !r.maskOut) throw new Error(r.error || "the selection could not be baked");
        /* The frame is recorded beside the selection: a matte is only meaningful
         * against the frame it was cut in, and `${r.width}\u00d7${r.height}` on a
         * crop is NOT the source picture's size. */
        imageMeta.set(outName, { maskOf: name, prompt: `selection matte of ${name}`,
          selection: b.selection || null, maskFrame: Object.keys(frame).length ? frame : null,
          coverage: r.coverage, width: r.width, height: r.height,
          everything: r.everything === true, at: Date.now(), durationMs: null });
        saveImageStore();
        provNote("library", {
          actor: prov.actorFrom(req), type: "edit", asset: `images/${outName}`,
          data: { op: "bakeSelection", derivedFrom: `images/${name}` },
        });
        /* The same reading describe-selection gives, because a matte that
         * caught nothing is a black PNG and looks like a working file. */
        const pct = (Number(r.coverage) || 0) * 100;
        return json(res, 200, { ok: true, name: outName, coverage: r.coverage,
          everything: r.everything === true,
          says: r.everything
            ? "No selection was given, so this matte is solid white \u2014 the whole picture."
            : pct < 0.01
              ? "This selection caught NOTHING: the matte is solid black, and anything you drive with it will do nothing."
              : `${pct.toFixed(1)}% of the picture is in this matte.` });
      } catch (err) {
        return json(res, 400, { error: `bake failed: ${err.message}` });
      } finally {
        unlink(jobPath).catch(() => {});
        unlink(scratch).catch(() => {});
      }
    }

    if (p === "/api/images/edit" && req.method === "POST") {
      const b = await readBody(req);
      const name = path.basename(String(b.name || ""));
      if (!/\.(png|jpg|jpeg|webp)$/i.test(name)) return json(res, 400, { error: "bad name" });
      const src = path.join(IMAGE_DIR, name);
      try { await stat(src); } catch { return json(res, 404, { error: "no such image" }); }
      const stem = name.replace(/\.[^.]+$/, "");
      const outName = `${stem}_e${Date.now().toString(36)}.png`;
      const jobPath = path.join(IMAGE_DIR, `.edit_${Date.now().toString(36)}.json`);
      /* ⚠ THE STEP imgdoc.py TELLS YOU TO TAKE AND COULD NOT PROVIDE. Refusing
       * a wand inside a document mask it says, in its own words, to "bake the
       * result into a library image and use mask.src" — and nothing baked. The
       * kinds worth baking are exactly the ones that cannot be written down:
       * a rect can be re-sent as JSON, but `wand` and `colorRange` are computed
       * FROM PIXELS with a tolerance you tuned blind, and that result lived for
       * one call and was dropped. */
      const bakeName = b.saveSelection === true
        ? `${stem}_m${Date.now().toString(36)}.png` : null;
      await writeFile(jobPath, JSON.stringify({
        in: src, out: path.join(IMAGE_DIR, outName),
        thumbOut: path.join(IMAGE_DIR, `${outName.replace(/\.png$/, "")}_t.png`),
        thumbSize: config.art.thumbSize, ops: b.ops || {},
        maskOut: bakeName ? path.join(IMAGE_DIR, bakeName) : null,
      }));
      try {
        const out = await new Promise((resolve, reject) => {
          const proc = spawn(config.python, [path.join(__dirname, "imagetools.py"), "edit", jobPath], { windowsHide: true });
          let so = "", se = "";
          proc.stdout.on("data", (d) => { so += d; });
          proc.stderr.on("data", (d) => { se += d; });
          proc.on("close", (code) => code === 0 ? resolve(so) : reject(new Error(se.slice(-300) || `exit ${code}`)));
        });
        const r = JSON.parse(out.trim().split("\n").pop());
        if (!r.ok) throw new Error(r.error || "edit failed");
        const parent = imageMeta.get(name) || {};
        imageMeta.set(outName, { ...parent, editedFrom: name, ops: b.ops || {}, at: Date.now(), durationMs: null });
        saveImageStore();
        /* The capture seam for image edits (SPEC D1.2 `edit`): one event per
         * committed apply, op names + a params hash rather than the params
         * themselves. When the ACTUAL editor was a person this is what later
         * promotes an AI image to ai-assisted-human-edited; an agent's edit
         * stays an agent's edit. */
        provNote("library", {
          actor: prov.actorFrom(req), type: "edit", asset: `images/${outName}`,
          data: {
            ops: Object.keys(b.ops || {}),
            paramsHash: `sha256:${prov.sha256hex(JSON.stringify(b.ops || {}))}`,
            derivedFrom: `images/${name}`,
          },
        });
        // The engine's honesty channels ride along: `notes` is a compromise a
        // stage reported (smartResize past maxCarve becoming a plain resize),
        // `fxSkipped` the timeline effects that did nothing on a still. The
        // route knowing and not saying is the silence IMAGE_SPEC is written
        // against.
        /* The plate is a PICTURE, filed like one: a `mask.src` takes a library
         * name, and a file the library has never heard of is not addressable
         * by the very thing that asked for it. */
        if (bakeName && r.maskOut) {
          imageMeta.set(bakeName, { maskOf: name, prompt: `selection matte of ${name}`,
            selection: b.ops?.selection || null, coverage: r.coverage,
            everything: r.everything === true, at: Date.now(), durationMs: null });
          saveImageStore();
          provNote("library", {
            actor: prov.actorFrom(req), type: "edit", asset: `images/${bakeName}`,
            data: { op: "bakeSelection", derivedFrom: `images/${name}` },
          });
        }
        return json(res, 200, { ok: true, name: outName,
          mask: bakeName && r.maskOut
            ? { name: bakeName, coverage: r.coverage, everything: r.everything === true }
            : undefined,
          notes: r.notes?.length ? r.notes : undefined,
          fxSkipped: r.fxSkipped?.length ? r.fxSkipped : undefined });
      } catch (err) {
        return json(res, 400, { error: `edit failed: ${err.message}` });
      } finally {
        unlink(jobPath).catch(() => {});
      }
    }

    /* One-shot engine graphs for the image tools: background cutout
     * (BiRefNet, MIT) and RealESRGAN upscaling. Both are seconds of GPU, but
     * the GPU is still the music engine's — they wait for an idle moment
     * rather than shoving into a render. */
    /**
     * @returns {Promise<{file: string, runId: string}>} the written file's
     *   absolute path, and the run that made it — so the `edit` event these
     *   tools already append can point at the full technical record.
     */
    async function runImageGraph(graph, saveNode, timeoutMs = 120_000, { actor = "system" } = {}) {
      const idleBy = Date.now() + 60_000;
      while (!art.idle && Date.now() < idleBy) await new Promise((s) => setTimeout(s, 1000));
      /* `adopt: false` on purpose, and it is not a shortcut: the output of a
       * cutout or an upscale is a TEMPORARY file that adoptEngineImage renames
       * into the image library under a name derived from the source. Filing it
       * twice would put a `imgtools/cutout_00001.png` row in the library beside
       * the real one. Fully recorded either way — that is the point of the
       * door — just not filed by it. */
      const done = await engineDoor.run({
        graph, actor, via: "imagetools", adopt: false,
        timeoutMs, pollMs: 700, label: `imagetools node ${saveNode}`,
      });
      if (done.status !== "completed") {
        throw new Error(done.error || `the engine did not finish (${done.status})`);
      }
      const img = done.outputs.find((o) => o.node === String(saveNode));
      if (!img) throw new Error("engine returned no image");
      return {
        file: path.join(config.outputDir, img.subfolder || "", img.file),
        runId: done.runId,
      };
    }

    /* Content-addressed, so re-cutting the same image reuses one staged copy
     * instead of minting a new one per call — and the caller unlinks it in a
     * finally. The old Date.now() salt meant every cutout/upscale left a
     * full-size duplicate in ComfyUI/input forever (art.js's enhance/restyle
     * staging always cleaned up; this one was the odd one out). */
    async function stageImageForEngine(name) {
      const src = path.join(IMAGE_DIR, name);
      const bytes = await readFile(src);
      const staged = `aiplay_edit_${createHash("sha1").update(bytes).digest("hex").slice(0, 12)}${path.extname(name)}`;
      await mkdir(config.inputDir, { recursive: true });
      await writeFile(path.join(config.inputDir, staged), bytes);
      return staged;
    }
    const unstage = (staged) =>
      staged ? unlink(path.join(config.inputDir, staged)).catch(() => {}) : null;

    /* imgdoc.py, once, as a function rather than as the same twenty lines
     * spelled out in each route that needs it. Both callers below built their
     * own job file and their own spawn, which is how two doors end up handling
     * a refusal differently. */
    async function imgdocRun(mode, job) {
      const jobPath = path.join(IMAGE_DIR, `.doc_${Date.now().toString(36)}${Math.floor(Math.random() * 1296).toString(36)}.json`);
      await mkdir(IMAGE_DIR, { recursive: true });
      await writeFile(jobPath, JSON.stringify({ dir: IMAGE_DIR.replace(/\\/g, "/"), ...job }), "utf8");
      try {
        const line = await new Promise((resolve, reject) => {
          const proc = spawn(config.python, [path.join(__dirname, "imgdoc.py"), mode, jobPath], { windowsHide: true });
          let so = "", se = "";
          proc.stdout.on("data", (d) => { so += d; });
          proc.stderr.on("data", (d) => { se += d; });
          proc.on("error", reject);
          proc.on("close", (code) => engineClose(resolve, reject, so, se, code));
        });
        const r = JSON.parse(line);
        if (r.ok === false) throw new Error(r.error || "the document engine refused that");
        delete r.shelf;
        return r;
      } finally {
        unlink(jobPath).catch(() => {});
      }
    }

    /* A layer by id, anywhere in the tree — groups nest, so this recurses.
     * Returns the LAYER, not a path to it: the caller only wants to read it. */
    function findDocLayer(layers, ref) {
      for (const l of layers || []) {
        if (!l || typeof l !== "object") continue;
        if (l.id === ref || l.name === ref) return l;
        if (l.type === "group") {
          const hit = findDocLayer(l.layers || [], ref);
          if (hit) return hit;
        }
      }
      return null;
    }

    async function adoptEngineImage(tmpPath, outName, parentName, extraMeta) {
      const dest = path.join(IMAGE_DIR, outName);
      await rename(tmpPath, dest);
      // thumbnail through the same tool that edits use
      const jobPath = path.join(IMAGE_DIR, `.th_${Date.now().toString(36)}.json`);
      await writeFile(jobPath, JSON.stringify({
        in: dest, out: dest, thumbOut: path.join(IMAGE_DIR, `${outName.replace(/\.png$/i, "")}_t.png`),
        thumbSize: config.art.thumbSize, ops: {},
      }));
      await new Promise((resolve) => {
        const proc = spawn(config.python, [path.join(__dirname, "imagetools.py"), "edit", jobPath], { windowsHide: true });
        proc.on("close", resolve);
      });
      unlink(jobPath).catch(() => {});
      const parent = imageMeta.get(parentName) || {};
      imageMeta.set(outName, { ...parent, ...extraMeta, at: Date.now(), durationMs: null });
      saveImageStore();
    }

    /* Background cutout — BiRefNet (MIT), the model ComfyUI's own core node
     * family is built around. Result is a transparent PNG in the library. */
    /* Gallery privacy blur — a per-image flag the tiles respect. The pixels
     * are untouched; this is presentation, reversible with one click. */
    if (p === "/api/images/flag" && req.method === "POST") {
      const b = await readBody(req);
      const name = path.basename(String(b.name || ""));
      const meta = imageMeta.get(name);
      if (!meta && !(await stat(path.join(IMAGE_DIR, name)).catch(() => null))) {
        return json(res, 404, { error: "no such image" });
      }
      imageMeta.set(name, { ...(meta || {}), blur: !!b.blur });
      saveImageStore();
      return json(res, 200, { ok: true, name, blur: !!b.blur });
    }

    /* The type tool's font shelf: TTFs from the system font folder. Listed,
     * not curated — same philosophy as checkpoints. */
    if (p === "/api/fonts" && req.method === "GET") {
      let fonts = [];
      try {
        fonts = (await readdir("C:/Windows/Fonts"))
          .filter((f) => /\.(ttf|otf)$/i.test(f) && !/^(marlett|symbol|wingding|webdings|holomdl)/i.test(f))
          .sort();
      } catch { /* empty shelf */ }
      return json(res, 200, { fonts });
    }

    /* A NEW PAGE, OR WHATEVER IS ON THE CLIPBOARD.
     *
     * Two ways in because they end in the same place — a picture in the
     * library, ready to open in the editor:
     *
     *   {width, height, background:[r,g,b,a]}   a blank page
     *   {data_url}                              a pasted image
     *
     * ⚠ THE DEFAULT BACKGROUND IS TRANSPARENT, NOT WHITE. A blank page is
     * usually the thing somebody is about to paste a cutout onto, and black at
     * alpha 0 is not the same picture as opaque black — one composites away,
     * the other has to be erased first.
     *
     * ⚠ EVERY PASTE LANDS AS A PNG, WHICHEVER MIME ARRIVED. The adopt pass
     * reopens the file and re-saves it; PIL sniffs content rather than trusting
     * the name, and takes its save format from the extension — so JPEG bytes
     * under a .png name come back a real PNG. Measured, not assumed: a JPEG
     * written to fake.png reopened as `PNG (64, 48) RGBA`.
     *
     * Keeping the source extension would cost a broken thumbnail for every
     * pasted photo, because adoptEngineImage builds the thumb name by stripping
     * a trailing .png — a .jpg would become `paste_x.jpg_t.png`, which
     * nothing ever looks for. */
    if (p === "/api/images/create" && req.method === "POST") {
      let b;
      try {
        b = await readBody(req, 64 * 1024 * 1024);
      } catch (err) {
        if (err.tooBig) {
          return json(res, 413, { error: `that image is too large to paste (${err.message}). Save it to a file and open it from the gallery instead.` });
        }
        return json(res, 400, { error: "could not read that body as JSON" });
      }
      const actor = prov.actorFrom(req);
      const stamp = `${Date.now().toString(36)}${Math.floor(Math.random() * 1296).toString(36)}`;
      const tmp = path.join(IMAGE_DIR, `.new_${stamp}.tmp`);
      try {
        let outName, note, provType;
        if (b.data_url !== undefined) {
          const m = /^data:image\/(png|jpeg|jpg|webp);base64,([\s\S]+)$/i.exec(String(b.data_url || ""));
          if (!m) {
            return json(res, 400, { error: "that clipboard item is not a PNG, JPEG or WebP image." });
          }
          const buf = Buffer.from(m[2].replace(/\s+/g, ""), "base64");
          if (buf.length < 8) return json(res, 400, { error: "the pasted image decoded to nothing." });
          outName = `paste_${stamp}.png`;
          note = { op: "paste", bytes: buf.length, mime: `image/${m[1].toLowerCase()}` };
          /* ⚠ NOTHING IS DECLARED ABOUT WHERE THIS CAME FROM. foldOrigin reads
           * an `import` with no `declared` as third-party-licensed, which is the
           * honest standing for an image off the clipboard — we know it arrived,
           * not who made it. Declaring human-recorded to get a friendlier label
           * would be the ledger asserting a provenance nobody established. */
          provType = "import";
          await writeFile(tmp, buf);
        } else {
          const width = Math.max(1, Math.min(16384, Math.round(Number(b.width) || 1920)));
          const height = Math.max(1, Math.min(16384, Math.round(Number(b.height) || 1080)));
          const bg = Array.isArray(b.background) && b.background.length === 4
            ? b.background.map((c) => Math.max(0, Math.min(255, Math.round(Number(c) || 0))))
            : [0, 0, 0, 0];
          outName = `paint_${stamp}.png`;
          note = { op: "blank", width, height, background: bg };
          /* A person chose a size and a colour and now has a page. That is
           * author_layer, which folds to human-authored — and it is the only
           * picture in this library that is unambiguously theirs. */
          provType = "author_layer";
          const jobPath = path.join(IMAGE_DIR, `.new_${stamp}.json`);
          await writeFile(jobPath, JSON.stringify({ out: tmp, width, height, background: bg }));
          try {
            await new Promise((resolve, reject) => {
              let so = "", se = "";
              const proc = spawn(config.python, [path.join(__dirname, "imagetools.py"), "blank", jobPath],
                { windowsHide: true });
              proc.stdout.on("data", (d) => { so += d; });
              proc.stderr.on("data", (d) => { se += d; });
              proc.on("close", (code) => engineClose(resolve, reject, so, se, code));
            });
          } finally {
            unlink(jobPath).catch(() => {});
          }
        }
        await adoptEngineImage(tmp, outName, null, { ...note, createdHere: true });
        provNote("library", { actor, type: provType, asset: `images/${outName}`, data: note });
        return json(res, 200, { ok: true, name: outName, ...note });
      } catch (err) {
        await unlink(tmp).catch(() => {});
        return imageFailure(res, err, 400, `could not create that image: ${err.message}`);
      }
    }

    if (p === "/api/images/cutout" && req.method === "POST") {
      const b = await readBody(req);
      const name = path.basename(String(b.name || ""));
      if (!/\.(png|jpg|jpeg|webp)$/i.test(name)) return json(res, 400, { error: "bad name" });
      const cutoutModel = findShelfModel(await scanBases(await modelBases()), "background_removal", "birefnet.safetensors");
      if (!cutoutModel) return json(res, 400, { error: "BiRefNet is not downloaded (models/background_removal/birefnet.safetensors — 444 MB, MIT licence)." });
      let staged;
      try {
        staged = await stageImageForEngine(name);
        const graph = {
          1: { class_type: "LoadImage", inputs: { image: staged } },
          2: { class_type: "LoadBackgroundRemovalModel", inputs: { bg_removal_name: cutoutModel.name } },
          3: { class_type: "RemoveBackground", inputs: { bg_removal_model: ["2", 0], image: ["1", 0] } },
          4: { class_type: "InvertMask", inputs: { mask: ["3", 0] } },
          5: { class_type: "JoinImageWithAlpha", inputs: { image: ["1", 0], alpha: ["4", 0] } },
          6: { class_type: "SaveImage", inputs: { images: ["5", 0], filename_prefix: "imgtools/cutout" } },
        };
        const actor = prov.actorFrom(req);
        const { file: tmp, runId } = await runImageGraph(graph, "6", 120_000, { actor });
        const outName = `${name.replace(/\.[^.]+$/, "")}_cut.png`;
        await adoptEngineImage(tmp, outName, name, { cutoutFrom: name });
        provNote("library", {
          actor, type: "edit", asset: `images/${outName}`,
          /* `runId` leads to engine/<runId>, which holds the graph, the model
           * files and the output digest for this exact cutout. */
          data: { op: "cutout", model: "BiRefNet", derivedFrom: `images/${name}`, runId },
        });
        return json(res, 200, { ok: true, name: outName });
      } catch (err) {
        return json(res, 400, { error: `cutout failed: ${err.message}` });
      } finally {
        await unstage(staged);
      }
    }

    /* Upscale ×2 — RealESRGAN (BSD-3), already on disk. */
    if (p === "/api/images/upscale" && req.method === "POST") {
      const b = await readBody(req);
      const name = path.basename(String(b.name || ""));
      if (!/\.(png|jpg|jpeg|webp)$/i.test(name)) return json(res, 400, { error: "bad name" });
      let staged;
      try {
        staged = await stageImageForEngine(name);
        const graph = {
          1: { class_type: "LoadImage", inputs: { image: staged } },
          2: { class_type: "UpscaleModelLoader", inputs: { model_name: "RealESRGAN_x2.pth" } },
          3: { class_type: "ImageUpscaleWithModel", inputs: { upscale_model: ["2", 0], image: ["1", 0] } },
          4: { class_type: "SaveImage", inputs: { images: ["3", 0], filename_prefix: "imgtools/up" } },
        };
        const actor = prov.actorFrom(req);
        const { file: tmp, runId } = await runImageGraph(graph, "4", 240_000, { actor });
        const outName = `${name.replace(/\.[^.]+$/, "")}_x2.png`;
        await adoptEngineImage(tmp, outName, name, { upscaledFrom: name });
        provNote("library", {
          actor, type: "edit", asset: `images/${outName}`,
          data: { op: "upscale", model: "RealESRGAN_x2", derivedFrom: `images/${name}`, runId },
        });
        return json(res, 200, { ok: true, name: outName });
      } catch (err) {
        return json(res, 400, { error: `upscale failed: ${err.message}` });
      } finally {
        await unstage(staged);
      }
    }

    /* Compositing: layers onto a base, Photoshop blend maths. Every path is a
     * library name — the engine never takes a path from the client. */
    /* A PREVIEW OF THE EDIT, WHICH IS NOT THE EDIT.
     *
     * ⚠ IT COMMITS NOTHING. /api/images/edit writes a library PNG, a
     * thumbnail, an imageMeta row and a provenance event — right for a
     * commit, ruinous for a preview, because a drag would file a picture and an
     * authorship claim per frame. This renders to a scratch file outside
     * IMAGE_DIR, streams it back and deletes it, so nothing outlives the call.
     *
     * ⚠ AND IT GOES THROUGH THE WARM WORKER, which is the only reason it is
     * worth having: the spawning route costs 653 ms at 1024x1024 of which 596 ms
     * is paid by an edit that does NOTHING — a fresh interpreter importing
     * numpy, cv2 and PIL. The same work through a python that stays is 65-71 ms.
     * The rasterisation was 11 ms all along. */
    if (p === "/api/images/preview" && req.method === "POST") {
      const b = await readBody(req, 8 * 1024 * 1024);
      const name = path.basename(String(b.name || ""));
      if (!/\.(png|jpg|jpeg|webp)$/i.test(name)) return json(res, 400, { error: "bad name" });
      const src = path.join(IMAGE_DIR, name);
      try { await stat(src); } catch { return json(res, 404, { error: "no such image" }); }
      const dir = path.join(config.outputDir, ".preview");
      await mkdir(dir, { recursive: true }).catch(() => {});
      const out = path.join(dir, `p_${Date.now().toString(36)}${Math.floor(Math.random() * 1296).toString(36)}.png`);
      try {
        /* thumbOut null: a preview has no place in the gallery, and the thumb
         * is a measurable slice of the render it does not need. */
        await imgWorker().run("edit", { in: src, out, ops: b.ops || {}, thumbOut: null });
        const png = await readFile(out);
        res.writeHead(200, {
          "Content-Type": "image/png",
          "Content-Length": png.length,
          "Cache-Control": "no-store",
        });
        res.end(png);
        return undefined;
      } catch (err) {
        /* The first image-editor call a newcomer makes: a worker that died
         * on a missing cv2 said "image worker exited (1)" and nothing else. */
        return imageFailure(res, await imageRefusal(err), 400, String(err.message || err));
      } finally {
        unlink(out).catch(() => {});
      }
    }

    if (p === "/api/images/composite" && req.method === "POST") {
      const b = await readBody(req);
      const nameOf = (v) => path.basename(String(v || ""));
      const base = nameOf(b.base);
      if (!/\.(png|jpg|jpeg|webp)$/i.test(base)) return json(res, 400, { error: "bad base name" });
      const layers = [];
      for (const l of (Array.isArray(b.layers) ? b.layers : []).slice(0, 12)) {
        const src = nameOf(l.src);
        if (!/\.(png|jpg|jpeg|webp)$/i.test(src)) continue;
        try { await stat(path.join(IMAGE_DIR, src)); } catch { continue; }
        layers.push({
          src: path.join(IMAGE_DIR, src),
          x: Number(l.x) || 0, y: Number(l.y) || 0,
          scale: Math.min(8, Math.max(0.02, Number(l.scale) || 1)),
          opacity: Math.min(1, Math.max(0, l.opacity == null ? 1 : Number(l.opacity))),
          mode: String(l.mode || "normal"),
          rotate: Number(l.rotate) || 0,
          flipH: !!l.flipH, flipV: !!l.flipV,
          anchor: l.anchor === "center" ? "center" : "topleft",
          effects: (l.effects && typeof l.effects === "object") ? l.effects : undefined,
          clipped: !!l.clipped,
        });
      }
      if (!layers.length) return json(res, 400, { error: "no usable layers" });
      try { await stat(path.join(IMAGE_DIR, base)); } catch { return json(res, 404, { error: "no such base image" }); }

      /* ── clipping masks ride the LAYER DOCUMENT ──────────────────────────
       * `clipped: true` on a layer is Photoshop's clipping mask: the layer
       * keeps the alpha of the nearest non-clipped layer beneath it — the
       * base image counts — as its matte. server/imgdoc.py owns those
       * semantics, and there must be exactly ONE implementation of them, so a
       * composite carrying the flag is translated into a layer document and
       * rendered there instead of imagetools.composite. Two honest
       * differences: flipH/flipV would land a half-pixel off through the
       * document's transform, so they are REFUSED with the workaround named
       * rather than approximated; and rotation pivots about the anchor
       * (Photoshop's semantics) instead of re-placing the expanded box. */
      if (layers.some((l) => l.clipped)) {
        if (layers.some((l) => l.flipH || l.flipV)) {
          return json(res, 400, { error: "flipH/flipV cannot ride a clipped composite — flip the source image first (image_adjust geometry.flipH/flipV), or drop the clip" });
        }
        const canvas = b.canvas || {};
        const cw = Math.round(Number(canvas.w) || 0), ch = Math.round(Number(canvas.h) || 0);
        const styleOf = (fx) => {
          if (!fx || typeof fx !== "object") return undefined;
          const styles = {};
          if (fx.shadow && typeof fx.shadow === "object") {
            // dropShadow speaks angle+distance; the flat effect speaks dx/dy.
            const dx = fx.shadow.dx == null ? 6 : Number(fx.shadow.dx) || 0;
            const dy = fx.shadow.dy == null ? 6 : Number(fx.shadow.dy) || 0;
            styles.dropShadow = {
              color: Array.isArray(fx.shadow.color) ? fx.shadow.color : [0, 0, 0],
              opacity: 100 * (fx.shadow.opacity == null ? 0.55 : Number(fx.shadow.opacity) || 0),
              distance: Math.hypot(dx, dy), angle: (Math.atan2(dy, dx) * 180) / Math.PI,
              size: fx.shadow.blur == null ? 8 : Number(fx.shadow.blur) || 0,
            };
          }
          if (fx.glow && typeof fx.glow === "object") {
            styles.outerGlow = {
              color: Array.isArray(fx.glow.color) ? fx.glow.color : [255, 240, 180],
              opacity: 100 * (fx.glow.opacity == null ? 0.8 : Number(fx.glow.opacity) || 0),
              size: fx.glow.size == null ? 10 : Number(fx.glow.size) || 0,
            };
          }
          if (fx.stroke && typeof fx.stroke === "object") {
            styles.stroke = {
              color: Array.isArray(fx.stroke.color) ? fx.stroke.color : [0, 0, 0],
              size: Math.max(1, fx.stroke.width == null ? 3 : Number(fx.stroke.width) || 0),
              position: "outside",
            };
          }
          return Object.keys(styles).length ? styles : undefined;
        };
        const doc = {
          width: cw > 0 && ch > 0 ? cw : undefined,
          height: cw > 0 && ch > 0 ? ch : undefined,
          bg: Array.isArray(canvas.bg) ? canvas.bg : [0, 0, 0, 0],
          layers: [
            { type: "image", src: base, name: "base",
              transform: { anchor: [0, 0], position: [0, 0] } },
            ...layers.map((l, i) => ({
              type: "image", src: path.basename(l.src), name: `layer ${i + 1}`,
              blend: l.mode, clipped: l.clipped || undefined,
              styles: styleOf(l.effects),
              transform: {
                ...(l.anchor === "center" ? {} : { anchor: [0, 0] }),
                position: [l.x, l.y],
                scale: [l.scale * 100, l.scale * 100],
                rotation: l.rotate || 0,
                opacity: l.opacity * 100,
              },
            })),
          ],
        };
        const sources = { [base]: path.join(IMAGE_DIR, base).replace(/\\/g, "/") };
        for (const l of layers) sources[path.basename(l.src)] = l.src.replace(/\\/g, "/");
        const outName = `${base.replace(/\.[^.]+$/, "")}_c${Date.now().toString(36)}.png`;
        const jobPath = path.join(IMAGE_DIR, `.comp_${Date.now().toString(36)}.json`);
        await writeFile(jobPath, JSON.stringify({
          doc, sources,
          sizeFrom: cw > 0 && ch > 0 ? undefined : base,
          out: path.join(IMAGE_DIR, outName),
          thumbOut: path.join(IMAGE_DIR, `${outName.replace(/\.png$/, "")}_t.png`),
          thumbSize: config.art.thumbSize,
        }));
        try {
          const line = await new Promise((resolve, reject) => {
            const proc = spawn(config.python, [path.join(__dirname, "imgdoc.py"), "render", jobPath], { windowsHide: true });
            let so = "", se = "";
            proc.stdout.on("data", (d) => { so += d; });
            proc.stderr.on("data", (d) => { se += d; });
            proc.on("error", reject);
            proc.on("close", (code) => engineClose(resolve, reject, so, se, code));
          });
          const r = JSON.parse(line);
          if (r.ok === false) throw new Error(r.error || "the clipped composite did not render");
          /* The layer SOURCES, not only how many there were: "which logo went on
           * this sleeve" is the question, and a count cannot answer it. */
          const sourceNames = layers.map((l) => path.basename(String(l.src || ""))).filter(Boolean);
          imageMeta.set(outName, { ...(imageMeta.get(base) || {}), compositeOf: base,
            compositeSources: sourceNames.length ? sourceNames : undefined,
            layers: layers.length, at: Date.now(), durationMs: null });
          saveImageStore();
          /* ⚠ THE LEDGER ENTRY THIS ROUTE NEVER WROTE. Edit, export, cutout,
           * upscale and document all call provNote; composite called it nowhere,
           * so a composited picture was absent from the provenance ledger
           * entirely — and server/collab/credit.js folds the credit list out of
           * that ledger. This is the route that puts somebody else's artwork on
           * your picture, which is precisely where credit has to survive. */
          provNote("library", {
            actor: prov.actorFrom(req), type: "edit", asset: `images/${outName}`,
            data: { op: "composite", base, layers: layers.length, sources: sourceNames, clipped: true },
          });
          return json(res, 200, { ok: true, name: outName, layers: layers.length,
            clipped: true, warnings: r.warnings?.length ? r.warnings : undefined });
        } catch (err) {
          return imageFailure(res, err, 400, `composite failed: ${err.message}`);
        } finally {
          unlink(jobPath).catch(() => {});
        }
      }

      const outName = `${base.replace(/\.[^.]+$/, "")}_c${Date.now().toString(36)}.png`;
      const jobPath = path.join(IMAGE_DIR, `.comp_${Date.now().toString(36)}.json`);
      await writeFile(jobPath, JSON.stringify({
        base: path.join(IMAGE_DIR, base), out: path.join(IMAGE_DIR, outName),
        thumbOut: path.join(IMAGE_DIR, `${outName.replace(/\.png$/, "")}_t.png`),
        thumbSize: config.art.thumbSize, layers, canvas: b.canvas || null,
      }));
      try {
        const out = await new Promise((resolve, reject) => {
          const proc = spawn(config.python, [path.join(__dirname, "imagetools.py"), "composite", jobPath], { windowsHide: true });
          let so = "", se = "";
          proc.stdout.on("data", (d) => { so += d; });
          proc.stderr.on("data", (d) => { se += d; });
          proc.on("close", (code) => code === 0 ? resolve(so) : reject(new Error(se.slice(-300) || `exit ${code}`)));
        });
        const r = JSON.parse(out.trim().split("\n").pop());
        if (!r.ok) throw new Error(r.error || "composite failed");
        /* ⚠ THE UNCLIPPED PATH NEEDS THIS TOO, AND ONLY TESTING FOUND THAT OUT.
         * This route has two completions — clipped and not — and the first fix
         * here patched the clipped one, then a plain composite was run and the
         * ledger still had nothing in it. Two exits, two ledger writes. */
        const sourceNames = layers.map((l) => path.basename(String(l.src || ""))).filter(Boolean);
        imageMeta.set(outName, { ...(imageMeta.get(base) || {}), compositeOf: base,
          compositeSources: sourceNames.length ? sourceNames : undefined,
          layers: layers.length, at: Date.now(), durationMs: null });
        saveImageStore();
        provNote("library", {
          actor: prov.actorFrom(req), type: "edit", asset: `images/${outName}`,
          data: { op: "composite", base, layers: layers.length, sources: sourceNames, clipped: false },
        });
        return json(res, 200, { ok: true, name: outName, layers: r.layers });
      } catch (err) {
        return json(res, 400, { error: `composite failed: ${err.message}` });
      } finally {
        unlink(jobPath).catch(() => {});
      }
    }

    /* Auto-enhance: the analysis PROPOSES ops rather than baking them, so
     * the sliders land where it decided and you can argue with any of it. */
    if (p === "/api/images/analyze" && req.method === "POST") {
      const b = await readBody(req);
      const name = path.basename(String(b.name || ""));
      if (!/\.(png|jpg|jpeg|webp)$/i.test(name)) return json(res, 400, { error: "bad name" });
      const src = path.join(IMAGE_DIR, name);
      try { await stat(src); } catch { return json(res, 404, { error: "no such image" }); }
      const jobPath = path.join(IMAGE_DIR, `.an_${Date.now().toString(36)}.json`);
      await writeFile(jobPath, JSON.stringify({ in: src }));
      try {
        const out = await new Promise((resolve, reject) => {
          const proc = spawn(config.python, [path.join(__dirname, "imagetools.py"), "analyze", jobPath], { windowsHide: true });
          let so = "", se = "";
          proc.stdout.on("data", (d) => { so += d; });
          proc.stderr.on("data", (d) => { se += d; });
          proc.on("close", (code) => code === 0 ? resolve(so) : reject(new Error(se.slice(-300) || `exit ${code}`)));
        });
        const r = JSON.parse(out.trim().split("\n").pop());
        if (!r.ok) throw new Error(r.error || "analyze failed");
        return json(res, 200, { ok: true, ops: r.ops, notes: r.notes, stats: r.stats });
      } catch (err) {
        return json(res, 400, { error: `analyze failed: ${err.message}` });
      } finally {
        unlink(jobPath).catch(() => {});
      }
    }

    /* ── did it come back with what was asked for? ────────────────────────
     *
     * The check this app could not make. Everything above measures pixels —
     * brightness, chroma, clipping — and none of it can count the strings on a
     * guitar or the fingers on a hand, which is where image models actually
     * fail. So the judging is done by whoever has eyes (a person at the screen,
     * or the agent now that MCP hands it the picture), and these routes carry
     * the three things that makes durable: the pixels, the intention, and the
     * verdict.
     *
     * Same shape for both callers, deliberately. A verdict a person gave and a
     * verdict an agent gave differ only in the `by` field, and both land in the
     * ledger as a judge event. */
    if (p === "/api/images/review" && req.method === "POST") {
      const b = await readBody(req);
      const name = path.basename(String(b.name || ""));
      if (!/\.(png|jpg|jpeg|webp)$/i.test(name)) return json(res, 400, { error: "bad name" });
      const src = path.join(IMAGE_DIR, name);
      let st;
      try { st = await stat(src); } catch { return json(res, 404, { error: "no such image" }); }
      const entry = await reviews.get(name);
      const meta = imageMeta.get(name) || {};
      const current = { size: st.size, mtime: Math.round(st.mtimeMs) };
      let image = null, imageError = null;
      /* A thumbnail that cannot be made must not hide the rest: the checklist
       * and the verdict are still worth returning, and the caller is told
       * plainly why there is no picture attached. */
      try {
        image = await imageThumb(src, b.max_edge);
      } catch (err) { imageError = err.message; }
      return json(res, 200, {
        ok: true,
        name,
        prompt: meta.prompt || "",
        engine: meta.engine || "",
        seed: meta.seed ?? null,
        expect: entry?.expect || [],
        /* The obvious checks, read off the prompt. Offered rather than applied:
         * a suggestion that cannot be deleted is a rule pretending to be help,
         * and this one is a keyword match that will sometimes be wrong. */
        suggested: suggestExpect(meta.prompt || ""),
        verdict: entry?.verdict || null,
        state: reviewState(entry, current),
        image,
        imageError,
      });
    }

    /* The checklist, after the fact. Usually written at render time by
     * make_image's `expect`, but a picture is often only questioned once it is
     * on screen — which is exactly when the expectation becomes articulable. */
    if (p === "/api/images/expect" && req.method === "POST") {
      const b = await readBody(req);
      const name = path.basename(String(b.name || ""));
      if (!/\.(png|jpg|jpeg|webp)$/i.test(name)) return json(res, 400, { error: "bad name" });
      const entry = await reviews.expect(name, b.expect);
      return json(res, 200, { ok: true, name, expect: entry.expect, state: reviewState(entry) });
    }

    if (p === "/api/images/verdict" && req.method === "POST") {
      const b = await readBody(req);
      const name = path.basename(String(b.name || ""));
      if (!/\.(png|jpg|jpeg|webp)$/i.test(name)) return json(res, 400, { error: "bad name" });
      const src = path.join(IMAGE_DIR, name);
      try { await stat(src); } catch { return json(res, 404, { error: "no such image" }); }
      const actor = prov.actorFrom(req);
      const entry = await reviews.verdict(name, {
        ok: b.ok, failed: b.failed, notes: b.notes, by: actor, file: src,
      });
      /* In the ledger, because "someone looked and it was wrong" is exactly the
       * kind of claim the ledger exists to make checkable later. */
      provNote("images", {
        actor, type: "judge", asset: name,
        detail: {
          ok: entry.verdict.ok,
          failed: entry.verdict.failed,
          against: entry.verdict.against,
          notes: entry.verdict.notes,
        },
      });
      return json(res, 200, { ok: true, name, verdict: entry.verdict, state: reviewState(entry) });
    }

    /* Everything known, so a screen can show a shelf of unchecked pictures and
     * a report can say how many were ever looked at. */
    if (p === "/api/images/reviews" && req.method === "GET") {
      const all = await reviews.all();
      const out = [];
      const counts = { unchecked: 0, pass: 0, fail: 0, stale: 0 };
      for (const [name, entry] of Object.entries(all)) {
        let current = null;
        try {
          const st = await stat(path.join(IMAGE_DIR, name));
          current = { size: st.size, mtime: Math.round(st.mtimeMs) };
        } catch { /* gone from disk; the verdict is still a record of the past */ }
        const state = reviewState(entry, current);
        counts[state] = (counts[state] || 0) + 1;
        out.push({ name, expect: entry.expect || [], verdict: entry.verdict || null, state, onDisk: Boolean(current) });
      }
      out.sort((a, b) => (b.verdict?.at || 0) - (a.verdict?.at || 0));
      return json(res, 200, { ok: true, reviews: out, counts });
    }

    /* Edit lineage. Every edit writes a NEW file, which is what makes the
     * editor non-destructive — but a chain nobody can see is just clutter.
     * This walks the parent links back to the render the whole branch grew
     * from, so the editor can offer "back to the original". */
    if (p.startsWith("/api/images/lineage/")) {
      const name = path.basename(decodeURIComponent(p.slice("/api/images/lineage/".length)));
      const chain = [];
      let cur = name;
      const seen = new Set();
      while (cur && !seen.has(cur)) {
        seen.add(cur);
        const m = imageMeta.get(cur) || {};
        const via = m.editedFrom ? "edit" : m.compositeOf ? "composite" : m.cutoutFrom ? "cutout"
          : m.upscaledFrom ? "upscale" : m.vectorFrom ? "vectorize" : m.sheetOf ? "collage"
          : m.maskOf ? "selection" : null;
        chain.push({ name: cur, via, ops: m.ops || null, at: m.at || null,
                     exists: !!(await stat(path.join(IMAGE_DIR, cur)).catch(() => null)) });
        cur = m.editedFrom || m.compositeOf || m.cutoutFrom || m.upscaledFrom || m.vectorFrom || m.maskOf || null;
      }
      return json(res, 200, { chain });
    }

    /* Contact sheet: the collage a gallery implies. Names from the library
     * only — the engine never takes a path from the client. */
    if (p === "/api/images/sheet" && req.method === "POST") {
      const b = await readBody(req);
      const names = [];
      for (const v of (Array.isArray(b.names) ? b.names : []).slice(0, 64)) {
        const n = path.basename(String(v || ""));
        if (!/\.(png|jpg|jpeg|webp)$/i.test(n)) continue;
        try { await stat(path.join(IMAGE_DIR, n)); names.push(n); } catch { /* skip */ }
      }
      if (names.length < 2) return json(res, 400, { error: "give at least two library images" });
      const outName = `sheet_${Date.now().toString(36)}.png`;
      const jobPath = path.join(IMAGE_DIR, `.sheet_${Date.now().toString(36)}.json`);
      await writeFile(jobPath, JSON.stringify({
        images: names.map((n) => path.join(IMAGE_DIR, n)),
        out: path.join(IMAGE_DIR, outName),
        thumbOut: path.join(IMAGE_DIR, `${outName.replace(/\.png$/, "")}_t.png`),
        thumbSize: config.art.thumbSize,
        cols: Number(b.cols) || 0, cell: Number(b.cell) || 512, gap: Number(b.gap) || 8,
        fit: b.fit === "contain" ? "contain" : "cover",
        bg: Array.isArray(b.bg) ? b.bg : null,
        labels: b.labels === true
          ? names.map((n) => (imageMeta.get(n)?.prompt || n).slice(0, 60))
          : (Array.isArray(b.labels) ? b.labels : null),
      }));
      try {
        const out = await new Promise((resolve, reject) => {
          const proc = spawn(config.python, [path.join(__dirname, "imagetools.py"), "sheet", jobPath], { windowsHide: true });
          let so = "", se = "";
          proc.stdout.on("data", (d) => { so += d; });
          proc.stderr.on("data", (d) => { se += d; });
          proc.on("close", (code) => code === 0 ? resolve(so) : reject(new Error(se.slice(-300) || `exit ${code}`)));
        });
        const r = JSON.parse(out.trim().split("\n").pop());
        if (!r.ok) throw new Error(r.error || "sheet failed");
        imageMeta.set(outName, { prompt: `contact sheet of ${names.length} images`,
          sheetOf: names, at: Date.now(), durationMs: null });
        saveImageStore();
        return json(res, 200, { ok: true, name: outName, tiles: r.tiles, cols: r.cols, rows: r.rows });
      } catch (err) {
        return json(res, 400, { error: `sheet failed: ${err.message}` });
      } finally {
        unlink(jobPath).catch(() => {});
      }
    }

    /* Edit presets: a named ops recipe, saved beside the images. The point is
     * batch — one look applied to a whole shoot, by hand or by an agent. */
    if (p === "/api/images/presets" && req.method === "GET") {
      let presets = {};
      try { presets = JSON.parse(await readFile(path.join(IMAGE_DIR, "_presets.json"), "utf-8")); } catch { /* none */ }
      return json(res, 200, { presets });
    }
    if (p === "/api/images/presets" && req.method === "POST") {
      const b = await readBody(req);
      const name = String(b.name || "").trim().slice(0, 60);
      if (!name) return json(res, 400, { error: "name it" });
      let presets = {};
      try { presets = JSON.parse(await readFile(path.join(IMAGE_DIR, "_presets.json"), "utf-8")); } catch { /* first */ }
      if (b.remove) delete presets[name];
      else presets[name] = b.ops || {};
      await mkdir(IMAGE_DIR, { recursive: true });
      await writeFile(path.join(IMAGE_DIR, "_presets.json"), JSON.stringify(presets, null, 1));
      return json(res, 200, { ok: true, presets });
    }

    /* Swatches — the editor's named colours. APP-LEVEL persistence, decided:
     * this editor has no saved document format for a palette to travel with
     * (every Apply bakes to a new PNG and the ops queue is per-session), so
     * "document-level" would be a file that does not exist. A palette is a
     * workspace preference exactly like a preset, so it lives where presets
     * live — a JSON file beside the images, server-side rather than in
     * localStorage, which is what lets MCP and the UI see the SAME palette.
     * Colours are 0-255 RGB, §9's rule, validated here so a 0..1 triple is
     * refused at the door instead of stored as near-black. */
    if (p === "/api/images/swatches" && req.method === "GET") {
      let swatches = [];
      try { swatches = JSON.parse(await readFile(path.join(IMAGE_DIR, "_swatches.json"), "utf-8")); } catch { /* none yet */ }
      return json(res, 200, { swatches });
    }
    if (p === "/api/images/swatches" && req.method === "POST") {
      const b = await readBody(req);
      let swatches = [];
      try { swatches = JSON.parse(await readFile(path.join(IMAGE_DIR, "_swatches.json"), "utf-8")); } catch { /* first */ }
      if (b.remove != null) {
        const i = Number(b.remove);
        if (!Number.isInteger(i) || i < 0 || i >= swatches.length) {
          return json(res, 400, { error: `no swatch ${b.remove} — there are ${swatches.length}` });
        }
        swatches.splice(i, 1);
      } else {
        const c = Array.isArray(b.color) ? b.color.slice(0, 3).map(Number) : null;
        if (!c || c.length !== 3 || c.some((v) => !Number.isFinite(v) || v < 0 || v > 255)) {
          return json(res, 400, { error: "color must be [r, g, b], each 0-255" });
        }
        // A 0..1 triple is a LEGAL near-black, which is exactly why it is
        // refused: nobody saving a swatch means rgb(1,1,1).
        if (c.every((v) => v <= 1) && c.some((v) => v > 0 && !Number.isInteger(v))) {
          return json(res, 400, { error: "that looks like a 0..1 colour — swatches are 0-255" });
        }
        if (swatches.length >= 200) return json(res, 400, { error: "200 swatches is the shelf; remove one first" });
        swatches.push({ color: c.map((v) => Math.round(v)),
                        ...(b.name ? { name: String(b.name).slice(0, 40) } : {}) });
      }
      await mkdir(IMAGE_DIR, { recursive: true });
      await writeFile(path.join(IMAGE_DIR, "_swatches.json"), JSON.stringify(swatches, null, 1));
      return json(res, 200, { ok: true, swatches });
    }

    /* Raster tracing owns its bounded worker and strict shared controls.
     * Each run is a new asset with measured settings kept beside it. */
    if (p === "/api/images/vectorize" && req.method === "POST") {
      if (!sameOriginLocalJson(req)) return json(res, 403, { error: "Vectorization requires a local JSON request." });
      const b = await readBody(req, 2 * 1024 * 1024);
      try {
        const r = await vectorizeImage({ imageDir: IMAGE_DIR, python: config.python,
          register: async ({ name, source, result }) => {
            const { settings, palette, stats, warnings, sourceWidth, sourceHeight, width, height, paths, bytes, traceFingerprint, shapes, shapesTruncated, cleanup, replay } = result;
            await saveImageStore({ strict: true, mutate: () => {
              const parent = imageMeta.get(source) || {};
              imageMeta.set(name, { ...parent, vectorFrom: source, at: Date.now(), durationMs: null,
                vectorization: { settings, palette, stats, warnings, sourceWidth, sourceHeight, width, height, paths, bytes, traceFingerprint, shapes, shapesTruncated, cleanup, replay } });
              return () => imageMeta.delete(name);
            } });
          },
        }, b);
        return json(res, 200, r);
      } catch (err) {
        return json(res, err.status || 500, { error: err.message });
      }
    }

    if (p === "/api/images/vector-review" && req.method === "POST") {
      if (!sameOriginLocalJson(req)) return json(res, 403, { error: "Vector review requires a local JSON request." });
      const b = await readBody(req, 32768);
      try {
        const r = await vectorReviewImage({ imageDir: IMAGE_DIR, python: config.python }, b);
        return json(res, 200, { ...r, replay: imageMeta.get(r.name)?.vectorization?.replay || null });
      }
      catch (err) { return json(res, err.status || 500, { error: err.message }); }
    }

    if (p === "/api/images/vector-import" && req.method === "POST") {
      if (!sameOriginLocalJson(req)) return json(res, 403, { error: "Image import requires a local JSON request." });
      const b = await readBody(req, Math.ceil(MAX_VECTOR_SOURCE_BYTES / 3) * 4 + 4096);
      try {
        const r = await importVectorSource({ imageDir: IMAGE_DIR, register: async (receipt) => {
          await saveImageStore({ strict: true, mutate: () => {
            imageMeta.set(receipt.name, { at: Date.now(), engine: "import", imported: receipt.source });
            return () => imageMeta.delete(receipt.name);
          } });
        } }, b);
        return json(res, 200, r);
      } catch (err) { return json(res, err.status || 500, { error: err.message }); }
    }

    if (p === "/api/images" && req.method === "POST") {
      const b = await readBody(req);
      if (b.action !== "trash") return json(res, 400, { error: "Unknown action." });
      const name = path.basename(String(b.name || ""));
      /* Everything the library can actually HOLD, not just what the engine
       * renders: vectorize writes .svg and export writes six more formats —
       * all of them are offered a trash button in the UI, and a `.png$` guard
       * here answered every one of them "bad name". Same set /api/image/
       * serves; path.basename above is what keeps this inside the folder. */
      if (!name || !/\.(png|jpg|jpeg|webp|svg|avif|tif|tiff|ico|pdf)$/i.test(name)) {
        return json(res, 400, { error: "bad name" });
      }
      const dir = path.join(config.outputDir, "trash");
      try {
        await mkdir(dir, { recursive: true });
        await rename(path.join(IMAGE_DIR, name), path.join(dir, name));
        // The thumbnail travels with it, or the trash fills with orphans.
        await rename(path.join(IMAGE_DIR, name.replace(/\.[^.]+$/, "_t.png")),
                     path.join(dir, name.replace(/\.[^.]+$/, "_t.png"))).catch(() => {});
      } catch (err) {
        return json(res, 400, { error: `Could not move it: ${err.message}` });
      }
      imageMeta.delete(name);
      saveImageStore();
      return json(res, 200, { ok: true });
    }

    if (p.startsWith("/api/image/")) {
      const name = path.basename(decodeURIComponent(p.slice("/api/image/".length)));
      /* Every format /api/images/export can WRITE must be servable here, or
       * the export dialog hands back a file nobody can download. */
      if (!/\.(png|jpg|jpeg|webp|svg|avif|tif|tiff|ico|pdf)$/i.test(name)) return json(res, 400, { error: "bad name" });
      try {
        const buf = await readFile(path.join(IMAGE_DIR, name));
        /* From the EXTENSION. It was hardcoded to image/png while the check
         * above accepts three other types — the same mistake `/api/clip/` had,
         * where an imported PNG was served as video/mp4. Latent today because
         * the engine only writes PNG, which is exactly how it would survive
         * until the day something else lands here. */
        const mime = { ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp",
          ".svg": "image/svg+xml", ".avif": "image/avif", ".tif": "image/tiff",
          ".tiff": "image/tiff", ".ico": "image/x-icon",
          ".pdf": "application/pdf" }[path.extname(name).toLowerCase()] || "image/png";
        /* Sandboxed and never sniffed, like /api/audio/ (security review,
         * 2026-10-12): an SVG or PDF opened as a PAGE (a link, a chat reply's
         * link) would otherwise run its scripts in Studio's origin. <img> and
         * <embed> ignore a subresource's CSP, so pictures show as before. */
        res.writeHead(200, { "Content-Type": mime, "Cache-Control": "public, max-age=3600",
          "X-Content-Type-Options": "nosniff", "Content-Security-Policy": "sandbox" });
        return res.end(buf);
      } catch { return json(res, 404, { error: "no image" }); }
    }

    /**
     * What the MCP server offers, read from the MCP server itself.
     *
     * The explanation page renders this rather than a typed-out list, so it
     * cannot advertise a tool that does not exist or miss one that does — same
     * reasoning as the Thanks page building its licence table from the live
     * model catalogue. `mcp.js` only wires up stdin when it is RUN, so importing
     * it here is safe.
     */
    if (p === "/api/mcp") {
      try {
        const { TOOL_SUMMARY } = await import("./mcp.js");
        return json(res, 200, {
          tools: TOOL_SUMMARY(),
          command: process.execPath,
          args: [path.join(__dirname, "mcp.js")],
          url: `http://127.0.0.1:${config.uiPort}`,
        });
      } catch (err) {
        return json(res, 500, { error: String(err.message || err) });
      }
    }

    /* RENDER A SAVED TIMELINE TO A FILE, OFFLINE.
     *
     * ⚠ THIS IS NOT THE EXPORT BUTTON, AND THE DIFFERENCE IS THE WHOLE POINT.
     * Studio's export captures the canvas with MediaRecorder in REAL TIME, so a
     * 148-second video costs 148 seconds — and measured on this card the draw
     * path sustains 17 fps against a requested 24, so it judders. This composes
     * from the source clips at exactly the timeline's fps, in about four seconds
     * per forty-four of video.
     *
     * The renderer never cared which kind of project it was handed; it takes a
     * slug and reads PROJECT_DIR. It was reachable only through the music-video
     * route because that is the file that happened to call it, which is a gate
     * nobody chose. */
    if (p === "/api/timeline/render" && req.method === "POST") {
      const b = await readBody(req);
      const name = String(b.project || b.name || "").trim();
      if (!name) return json(res, 400, { error: "which timeline? Pass `project` \u2014 the name from /api/studio/projects." });
      const fade = Math.max(0, Math.min(2, Number(b.fade) || 0));
      const beatZoom = Math.max(0, Math.min(0.08, Number(b.beat_zoom) || 0));
      /* ⚠ BOTH HALVES OR NEITHER. An amplitude with no tempo has nothing to
       * pulse against and a tempo with no amplitude is silent; renderTimeline
       * drops a lone one, so a caller who sent only `beat_zoom` would get a
       * render with no pulse and no explanation. Said here instead. */
      if (beatZoom > 0 && !b.beats_file) {
        return json(res, 400, { error: "a beat pulse needs `beats_file` as well as `beat_zoom` \u2014 an amplitude with no tempo has nothing to pulse against. Omit both for no pulse." });
      }
      try {
        const out = await renderTimeline(name, {
          fade, beatZoom,
          beatsFile: b.beats_file ? path.join(config.outputDir, path.basename(String(b.beats_file))) : null,
        });
        provNote("library", {
          actor: prov.actorFrom(req), type: "edit", asset: `clips/${out.clip || name}`,
          data: { op: "timeline.render", project: name, fade, beatZoom },
        });
        return json(res, 200, { ok: true, ...out });
      } catch (err) {
        return json(res, 400, { error: String(err.message || err) });
      }
    }

    if (p === "/api/studio/projects" && req.method !== "POST") {
      let rows = [];
      try {
        const names = (await readdir(PROJECT_DIR)).filter((f) => f.endsWith(".json"));
        rows = await Promise.all(names.map(async (f) => {
          const st = await stat(path.join(PROJECT_DIR, f)).catch(() => null);
          let title = f.replace(/\.json$/, ""), items = 0;
          try {
            const d = JSON.parse(await readFile(path.join(PROJECT_DIR, f), "utf8"));
            title = d.name || title;
            items = (d.tracks || []).reduce((a, t) => a + (t.items?.length || 0), 0);
          } catch { /* a corrupt file still lists, so it can be deleted */ }
          return { file: f, name: title, items, bytes: st?.size ?? 0, at: st?.mtimeMs ?? 0 };
        }));
      } catch { /* none yet */ }
      rows.sort((a, b) => b.at - a.at);
      return json(res, 200, { projects: rows });
    }

    if (p === "/api/studio/projects" && req.method === "POST") {
      const b = await readBody(req);

      if (b.action === "save") {
        const name = String(b.name || "").trim().slice(0, 80);
        if (!name) return json(res, 400, { error: "Give the project a name." });
        if (!b.doc || !Array.isArray(b.doc.tracks)) return json(res, 400, { error: "Nothing to save." });
        /* The filename is DERIVED from the name, never taken from the client.
         * Saving twice under one name overwrites, which is what Save means. */
        const slug = name.replace(/[^\w-]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 60) || "project";
        const file = `${slug}.json`;
        try {
          await mkdir(PROJECT_DIR, { recursive: true });
          await writeFile(path.join(PROJECT_DIR, file),
            JSON.stringify({ ...b.doc, name, savedAt: Date.now() }, null, 1));
        } catch (err) {
          return json(res, 500, { error: `Could not save: ${err.message}` });
        }
        return json(res, 200, { ok: true, file, name });
      }

      if (b.action === "open" || b.action === "delete") {
        const file = path.basename(String(b.file || ""));
        if (!file.endsWith(".json")) return json(res, 400, { error: "bad name" });
        const full = path.join(PROJECT_DIR, file);
        try {
          if (b.action === "delete") {
            await unlink(full);
            return json(res, 200, { ok: true });
          }
          return json(res, 200, { ok: true, doc: JSON.parse(await readFile(full, "utf8")) });
        } catch (err) {
          return json(res, 400, { error: `Could not open it: ${err.message}` });
        }
      }
      return json(res, 400, { error: "Unknown action." });
    }

    if (p === "/api/studio/import" && req.method === "POST") {
      const chunks = [];
      let size = 0;
      for await (const c of req) {
        size += c.length;
        if (size > 2_000_000_000) return json(res, 413, { error: "Too large — 2 GB is the limit." });
        chunks.push(c);
      }
      if (!size) return json(res, 400, { error: "Empty file." });

      let raw = "import";
      try { raw = decodeURIComponent(req.headers["x-name"] || "") || "import"; } catch { /* keep default */ }

      /* The extension decides how the file is treated, so it is taken from an
       * ALLOW-LIST rather than from whatever the client sent. A name is a hint
       * for the label; it is never allowed to become a path or an extension we
       * do not serve. */
      const ext = (path.extname(raw).toLowerCase().match(
        /^\.(mp4|webm|mov|mkv|m4v|mp3|wav|flac|ogg|opus|m4a|png|jpg|jpeg|webp|gif)$/) || [])[0];
      if (!ext) {
        return json(res, 400, {
          error: "That file type is not supported. Video, audio or an image, please.",
        });
      }
      const slug = path.basename(raw, path.extname(raw))
        .replace(/[^\w-]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 40) || "import";
      const name = `import_${slug}_${Date.now().toString(36)}${ext}`;

      try {
        await mkdir(CLIP_DIR, { recursive: true });
        await writeFile(path.join(CLIP_DIR, name), Buffer.concat(chunks));
      } catch (err) {
        return json(res, 500, { error: `Could not write it: ${err.message}` });
      }
      const kind = /\.(mp3|wav|flac|ogg|opus|m4a)$/i.test(name) ? "audio"
        : /\.(png|jpg|jpeg|webp|gif)$/i.test(name) ? "image" : "video";
      clipMeta.set(name, { source: "import", kind, at: Date.now() });
      saveClipStore();
      return json(res, 200, { ok: true, name, kind });
    }

    if (p === "/api/studio/save" && req.method === "POST") {
      const chunks = [];
      let size = 0;
      for await (const c of req) {
        size += c.length;
        // A cap, because this route accepts an opaque body. 2 GB is well past any
        // plausible timeline and well short of anything that would exhaust RAM
        // slowly enough to be mistaken for a hang.
        if (size > 2_000_000_000) return json(res, 413, { error: "Too large." });
        chunks.push(c);
      }
      if (!size) return json(res, 400, { error: "Empty body." });
      // The title is a hint for the filename only — never trusted as a path.
      let hint = "timeline";
      try { hint = decodeURIComponent(req.headers["x-title"] || "") || "timeline"; } catch { /* keep default */ }
      const slug = hint.replace(/[^\w-]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 40) || "timeline";
      const name = `studio_${slug}_${Date.now().toString(36)}.webm`;
      try {
        await mkdir(CLIP_DIR, { recursive: true });
        await writeFile(path.join(CLIP_DIR, name), Buffer.concat(chunks));
      } catch (err) {
        return json(res, 500, { error: `Could not write it: ${err.message}` });
      }
      clipMeta.set(name, { source: "studio", at: Date.now() });
      saveClipStore();
      return json(res, 200, { ok: true, name });
    }

    /**
     * Bounce a timeline's AUDIO to one file — the other half of Export.
     *
     * `Export video` is a real-time MediaRecorder capture and needs a browser.
     * The sound does not: server/timelinemix.py renders the mix offline from
     * the same numbers playback uses — track levels, mutes, solos, per-item
     * fades and in-points — so what lands here is what the monitor plays.
     *
     * ⚠ RESOLVING `src` IS THIS ROUTE'S JOB, not the worker's. Items carry app
     * URLs ("/api/audio/x.flac", "/api/clip/y.mp4"); the worker takes absolute
     * paths only, so a job cannot become a second file-access surface that
     * nobody audited.
     *
     * The file lands in the LIBRARY rather than beside the clips, because a
     * bounce is a track: it should play, take a cover, get tagged and export
     * like anything else. Which is also why wav is refused — server/library.js
     * indexes .flac/.mp3/.opus, so a WAV would be written and then appear
     * nowhere in the app. Same lesson exportAudio.js already learned about
     * offering a format the rest of the stack does not carry.
     */
    if (p === "/api/studio/bounce" && req.method === "POST") {
      const b = await readBody(req);
      const format = String(b.format || "flac").toLowerCase();
      if (format !== "flac" && format !== "mp3") {
        return json(res, 400, { error: "Bounce to flac or mp3 — a WAV would not show up in your library." });
      }

      let doc = b.doc;
      if (!doc && b.project) {
        const file = path.basename(String(b.project)).endsWith(".json")
          ? path.basename(String(b.project))
          : `${String(b.project).replace(/[^\w-]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 60)}.json`;
        try { doc = JSON.parse(await readFile(path.join(PROJECT_DIR, file), "utf8")); }
        catch { return json(res, 404, { error: `No saved project called “${b.project}”.` }); }
      }
      if (!doc || !Array.isArray(doc.tracks)) return json(res, 400, { error: "Nothing to bounce." });

      // Only our own two media folders, and only by basename — the same rule
      // /api/audio/ and /api/clip/ enforce when they serve these files.
      const srcPath = (src) => {
        const s = String(src || "");
        for (const [prefix, dir] of [["/api/audio/", config.outputDir], ["/api/clip/", CLIP_DIR]]) {
          if (!s.startsWith(prefix)) continue;
          let name;
          try { name = decodeURIComponent(s.slice(prefix.length)); } catch { return null; }
          if (!name || name.includes("..") || path.isAbsolute(name)) return null;
          return path.join(dir, path.basename(name));
        }
        return null;
      };

      const missing = [];
      const tracks = doc.tracks.map((t) => ({
        kind: t.kind === "video" ? "video" : "audio",
        level: t.level ?? 1, muted: !!t.muted, solo: !!t.solo,
        items: (t.items || []).map((it) => {
          const src = srcPath(it.src);
          if (!src && t.kind !== "video") missing.push(it.name || it.src);
          return {
            src, start: Number(it.start) || 0, dur: Number(it.dur) || 0,
            inPoint: Number(it.inPoint) || 0,
            fadeIn: Number(it.fadeIn) || 0, fadeOut: Number(it.fadeOut) || 0,
          };
        }).filter((it) => it.src),
      }));
      if (missing.length) {
        return json(res, 400, { error: `Could not find ${missing.slice(0, 3).join(", ")} — bounce only reads your own library and clips.` });
      }

      const title = String(doc.name || doc.songTitle || "Timeline").slice(0, 60);
      // `aiplay_` because library.js lists by PREFIX: a bounce called anything
      // else is written, indexed by nothing, and invisible in Music.
      const outName = `aiplay_bounce_${Date.now().toString(36)}.${format}`;
      const jobPath = path.join(config.outputDir, `.bounce_${Date.now().toString(36)}.json`);
      await writeFile(jobPath, JSON.stringify({
        tracks, out: path.join(config.outputDir, outName), format,
        sampleRate: Number(b.sampleRate) || 44100,
        seconds: Number(b.seconds) || null,
        normalize: b.normalize === undefined ? { rmsDb: -14, peakDb: -1 } : b.normalize,
      }));
      try {
        const out = await new Promise((resolve, reject) => {
          const proc = spawn(config.python, [path.join(__dirname, "timelinemix.py"), jobPath], { windowsHide: true });
          let so = "", se = "";
          proc.stdout.on("data", (d) => { so += d; });
          proc.stderr.on("data", (d) => { se += d; });
          proc.on("close", (code) => code === 0 ? resolve(so) : reject(new Error(se.slice(-300) || `exit ${code}`)));
        });
        // `out` is an absolute path on this machine; the client gets the name.
        const { out: _abs, ...r } = JSON.parse(out.trim().split("\n").pop());
        if (!r.ok) throw new Error(r.error || "the mix failed");
        library.remember(outName, {
          title: `${title} · bounce`, seed: 0,
          durationSeconds: Math.round(r.seconds || 0), createdAt: Date.now(),
          bouncedFrom: doc.name || null, bounceTracks: r.tracks, bounceItems: r.items,
        });
        /* A bounce is a human (or agent) ARRANGEMENT of AI-generated tracks:
         * the timeline mix is an `edit`, the file it seals is an `export`,
         * and the whole-work class is composite-synthetic — AI parts certain,
         * arrangement recorded under whoever actually did it. */
        {
          const actor = prov.actorFrom(req);
          provNote("library", {
            actor, type: "edit", asset: outName,
            data: { op: "bounce", tracks: r.tracks ?? null, items: r.items ?? null,
                    bouncedFrom: doc.name || null },
          });
          provNote("library", {
            actor, type: "export", asset: outName,
            data: { format, embedded: "tags" },
          });
        }
        // Stamp the file itself: composite marker + (toggle-governed) record.
        try {
          await library.tagFile(outName, {
            title: `${title} · bounce`,
            date: new Date().toISOString().slice(0, 10),
            digitalSourceType: prov.DIGITAL_SOURCE_TYPE["composite-synthetic"],
            disclosure: prov.markerFor("composite-synthetic", { media: "audio" }).disclosure,
            generator: "MiniMax-Music3",
            ...(config.provenance.embedRecord === false ? { tier2: false } : {
              provenance: {
                originMap: { class: "composite-synthetic", tracks: r.tracks ?? null,
                             items: r.items ?? null },
                chainHead: await prov.head("library").catch(() => null),
              },
            }),
          });
        } catch (err) {
          console.error(`  [provenance] bounce tagging failed for ${outName}: ${err.message}`);
        }
        return json(res, 200, { ...r, name: outName, title: `${title} · bounce` });
      } catch (err) {
        /* A half-written mix is still `aiplay_*.flac` in the output folder,
         * which is all the library needs to list it — so a failed bounce would
         * put a broken track in Music. Take it back out. */
        await unlink(path.join(config.outputDir, outName)).catch(() => {});
        return json(res, 400, { error: `Bounce failed: ${err.message}` });
      } finally {
        unlink(jobPath).catch(() => {});
      }
    }

    /**
     * Clip management. Trash only, and reversible.
     *
     * Deliberately a MOVE into output/trash rather than a delete, matching what
     * tracks already do: a render costs minutes of GPU and an accidental click
     * should not be the end of it.
     */
    /**
     * Restyle a clip, keeping its motion, with the look driven by a song.
     *
     * Runs at FULL denoise and holds the motion with LTX guides rather than by
     * holding denoise down — which is the only arrangement that both restyles
     * and preserves. See restyleGraph() for the measurements behind that.
     */
    if (p === "/api/restyle" && req.method === "POST") {
      const b = await readBody(req);
      const name = String(b.name || "");
      if (!name || name.includes("..") || name.includes("/") || name.includes("\\")) {
        return json(res, 400, { error: "bad clip name" });
      }
      if (!/\.(mp4|webm)$/i.test(name)) return json(res, 400, { error: "not a video clip" });
      const prompt = String(b.prompt || "").trim();
      if (!prompt) return json(res, 400, { error: "Describe the look first." });
      /* ⚠ THE MINORS RULE: the new look, with the source clip's own history. */
      const restyleLineage = lineage([name]);
      {
        const refused = safetyRefusal({ door: "api.restyle", actor: prov.actorFrom(req), texts: [prompt],
          context: restyleLineage.texts, flags: restyleLineage.flags });
        if (refused) return json(res, 422, refused);
      }
      const vr = videoReadyFresh("ltx");
      if (!vr.ready) return json(res, 400, { error: `LTX is not installed: ${vr.missing.join(", ")}` });

      const every = Math.min(Math.max(Number(b.guideEvery) || 16, 4), 48);

      /* The audio, if a song was named. Guide strength is INVERTED against
       * loudness — a weaker guide gives the model more freedom, so a loud
       * passage restyles harder. Driving it the intuitive way round makes the
       * picture go flat exactly where the track gets big. */
      let strengths = null;
      let bpm = null;
      if (b.song) {
        const song = path.basename(String(b.song));
        try {
          const beats = await beatsFor(song);
          if (beats) {
            bpm = beats.bpm;
            const guides = Math.ceil(121 / every);
            strengths = guideStrengths(beats, guides, {
              band: b.band || "bass",
              start: Number(b.start) || 0,
              every, fps: videoEngine("ltx").fps,
            });
          }
        } catch { /* a restyle without the audio is still a restyle */ }
      }

      /* ⚠ Everything the job needs goes in the `video` bag.
       *
       * `art.request()` destructures a FIXED set of fields and spreads only
       * `video` — so top-level extras are silently dropped, and the render
       * fails much later inside ComfyUI with "Required input is missing: text"
       * rather than anywhere near the caller. Its own comment warns that an
       * explicit whitelist there is what once dropped `audioRef`; this is the
       * same trap from the other side. */
      const job = art.request({
        actor: prov.actorFrom(req),
        file: name, title: name, kind: "restyle", force: true,
        seed: Number.isFinite(b.seed) ? Number(b.seed) : Math.floor(Math.random() * 4294967296),
        video: {
          prompt, negative: b.negative,
          safetyContext: restyleLineage.texts, safetyFlags: restyleLineage.flags,
          guideEvery: every,
          guideStrength: Number.isFinite(b.guideStrength) ? Number(b.guideStrength) : undefined,
          strengths,
          width: Number(b.width) || undefined, height: Number(b.height) || undefined,
          seconds: Number(b.seconds) || undefined,
        },
      });
      if (!job && art.lastRefusalBody) return json(res, 422, art.lastRefusalBody);
      return json(res, 200, {
        ok: true, job: job && { id: job.id },
        guides: strengths?.length ?? null, strengths, bpm,
        ...art.status(),
      });
    }

    if (p === "/api/clips" && req.method === "POST") {
      const b = await readBody(req);
      if (b.action === 'flag') return clipFavoriteFlagRoute(req,res,b);

      /**
       * MEASURE a clip instead of judging it. Free, no GPU, no model.
       *
       * This is the deterministic floor, and it exists because a VLM judge
       * saturates — AutoMV measured Qwen-Omni scoring nearly everything 4.7-5.0,
       * and Gemini-2.5-Pro rating AutoMV's own output 4.30/4.55/4.59 where human
       * experts gave 2.94/2.05/2.62 on the same footage. So every ABSOLUTE
       * threshold here has to come from a signal like this one, and a model may
       * only ever COMPARE two candidates above it.
       *
       * It earned its place on the first run: sub-rosa scene 1's chosen take was
       * the most static of the five takes rendered for it (median flow 0.036
       * against 0.247 for the H3 take of the same scene, 52 of 89 frames still).
       * Nothing in the pipeline could see that, because nothing looked at motion.
       *
       * scripts/clipflow.py carries the method, the units and the thresholds —
       * including why a frozen TAIL is counted apart from stillness generally.
       */
      if (b.action === "flow") {
        const names = (Array.isArray(b.names) ? b.names : [b.name]).map((x) => String(x || ""));
        if (!names.length || names.some((n) => !n || n.includes("..") || n.includes("/") || n.includes("\\"))) {
          return json(res, 400, { error: "bad name" });
        }
        const paths = [];
        for (const n of names) {
          const full = path.join(CLIP_DIR, n);
          try { await stat(full); }
          catch { return json(res, 400, { error: `${n} is not on disk.` }); }
          paths.push(full);
        }
        const r = await new Promise((resolve) => {
          const proc = spawn(config.python, [path.join(__dirname, "..", "scripts", "clipflow.py"), ...paths]);
          let so = "", se = "";
          proc.stdout.on("data", (d) => (so += d));
          proc.stderr.on("data", (d) => (se += d));
          proc.on("exit", (code) => resolve({ code, so, se }));
          proc.on("error", (e) => resolve({ code: 1, so: "", se: pythonStartFailed(e) }));
        });
        let body;
        try { body = JSON.parse(r.so); }
        catch { return json(res, 500, { error: r.se.slice(-200) || "flow analysis failed" }); }
        const clips = Array.isArray(body) ? body : [body];
        /* `unreadable` is counted SEPARATELY, and that distinction is the whole
         * point of a deterministic floor. clipflow.py returns {error} with no
         * `ok` key when OpenCV cannot decode a file, and `undefined === false`
         * is false — so counting only `ok === false` filed every unmeasurable
         * clip under "passed". CLIP_DIR holds imported stills and audio beside
         * the renders, so this is ordinary library content, not a corrupt-file
         * edge case. A caller branching on `flagged === 0` must never be told a
         * clip cleared a gate that did not run on it. */
        const unreadable = clips.filter((c) => c.error).length;
        return json(res, 200, {
          ok: true,
          clips,
          flagged: clips.filter((c) => c.ok === false).length,
          unreadable,
        });
      }

      /**
       * FRAMES from a clip, as pictures — the comparator layer.
       *
       * Deliberately weaker than the `flow` action above it, and the pairing is
       * the point. `flow` MEASURES and may hold a threshold; this hands over
       * pictures so something else can form an opinion, and that opinion may
       * only ever COMPARE two candidates. A VLM judge saturates — Qwen-Omni
       * scored nearly everything 4.7-5.0, and Gemini-2.5-Pro rated AutoMV's own
       * output 4.30/4.55/4.59 where human experts gave 2.94/2.05/2.62 on the
       * same footage — so "which of these takes is better" is answerable here
       * and "is this take good enough" is not. That one belongs to `flow`.
       *
       * Returns `_images`, the shape the MCP transport already turns into image
       * content for image_review, so no new case is needed there.
       */
      if (b.action === "review") {
        const name = String(b.name || "");
        if (!name || name.includes("..") || name.includes("/") || name.includes("\\")) {
          return json(res, 400, { error: "bad name" });
        }
        const full = path.join(CLIP_DIR, name);
        try { await stat(full); } catch { return json(res, 400, { error: `${name} is not on disk.` }); }
        const count = Math.max(1, Math.min(Number(b.count) || 6, 12));
        const r = await new Promise((resolve) => {
          const proc = spawn(config.python, [path.join(__dirname, "..", "scripts", "clipframes.py"),
                                             full, String(count), String(Number(b.width) || 512)]);
          let so = "", se = "";
          proc.stdout.on("data", (d) => (so += d));
          proc.stderr.on("data", (d) => (se += d));
          proc.on("exit", (code) => resolve({ code, so, se }));
          proc.on("error", (e) => resolve({ code: 1, so: "", se: pythonStartFailed(e) }));
        });
        let body;
        try { body = JSON.parse(r.so); }
        catch { return json(res, 500, { error: r.se.slice(-200) || "could not read frames" }); }
        if (body.error) return json(res, 500, body);
        return json(res, 200, {
          ok: true, name,
          durationSec: body.durationSec, fps: body.fps, sampled: body.sampled,
          at: body.images.map((i) => i.atSec),
          _images: body.images.map((i) => ({ data: i.data, mimeType: i.mimeType })),
        });
      }

      /**
       * Make a better version of a clip that already exists.
       *
       * Everything below is refused BEFORE queueing. This costs minutes of GPU
       * on a file the user already has, so "you cannot do that" is worth saying
       * up front rather than after the wait.
       */
      if (b.action === "enhance") {
        const name = String(b.name || "");
        if (!name || name.includes("..") || name.includes("/") || name.includes("\\")) {
          return json(res, 400, { error: "bad name" });
        }
        let srcStat;
        try { srcStat = await stat(path.join(CLIP_DIR, name)); }
        catch { return json(res, 400, { error: "That clip is not on disk." }); }

        /* One-click mode: no explicit choice, just "make this better". Handled
         * up here because it answers the question the rest of the route is
         * about to ask, and answers it by stepping down until something fits
         * rather than by refusing. */
        if (b.auto) {
          const st0 = await models.status();
          for (const id of ["interpolate", "upscale"]) {
            const cap = st0.find((c) => c.id === id);
            if (cap && !cap.ready) {
              return json(res, 400, {
                error: `${cap.label} is not downloaded yet (${Math.round((cap.totalBytes - cap.haveBytes) / 1e6)} MB). Open the Models screen.`,
              });
            }
          }
          const meta0 = clipMeta.get(name) || {};
          const pxc = (v, f) => {
            const n = Number(v);
            return Number.isFinite(n) && n >= 16 && n <= 16384 ? Math.round(n) : f;
          };
          const hint = Number(b.seconds);
          const chosen = queueEnhance(name, {
            width: Number(meta0.width) || pxc(b.srcWidth, 1920),
            height: Number(meta0.height) || pxc(b.srcHeight, 1080),
            clipSeconds: Number(meta0.clipSeconds)
              || (Number.isFinite(hint) ? Math.min(Math.max(hint, 0.5), 600) : 0) || 20,
          }, "one-click", String(b.auto));
          if (!chosen) {
            return json(res, 400, {
              error: `Even the smallest option needs more memory than this machine can give `
                   + `(about ${(enhanceLimitBytes() / 1e9).toFixed(0)} GB available). Try a shorter clip.`,
            });
          }
          return json(res, 200, {
            ok: true, mode: chosen.mode, cost: chosen.cost,
            steppedDown: chosen.mode !== String(b.auto),
            ...art.status(),
          });
        }

        const want = { interp: !!b.interpolate, up: !!b.upscale };
        if (!want.interp && !want.up) {
          return json(res, 400, { error: "Pick smoother motion, a larger size, or both." });
        }

        /* Each half needs its own weights, and they are separate downloads — so
         * the message has to say WHICH one is missing, not that "a model" is. */
        const st = await models.status();
        for (const [need, id] of [[want.interp, "interpolate"], [want.up, "upscale"]]) {
          const cap = need && st.find((c) => c.id === id);
          if (cap && !cap.ready) {
            return json(res, 400, {
              error: `${cap.label} is not downloaded yet (${Math.round((cap.totalBytes - cap.haveBytes) / 1e6)} MB). Open the Models screen.`,
            });
          }
        }

        const mult = Math.min(Math.max(Math.round(Number(b.multiplier) || 2), 2), 8);
        const slow = !!b.slow;
        const meta = clipMeta.get(name) || {};
        /* Same order of trust as the duration below: what we recorded, then
         * what the client measured off its own <video> element, then a large
         * default. Clamped to a sane pixel range so a hand-rolled request
         * cannot shrink its way past the memory ceiling. */
        const px = (v, fallback) => {
          const n = Number(v);
          return Number.isFinite(n) && n >= 16 && n <= 16384 ? Math.round(n) : fallback;
        };
        const srcW = Number(meta.width) || px(b.srcWidth, 1920);
        const srcH = Number(meta.height) || px(b.srcHeight, 1080);
        /* ⚠ NOT `clipTimes` — that map holds how long the RENDER took, which is
         * unrelated to how long the clip plays and is often much larger. Using
         * it here costed a 5-second clip as 99 seconds of video and refused it.
         *
         * Order of trust: the length the clip was rendered at, then the real
         * duration the client read off the <video> element it is already
         * showing, then a conservative default. The client value is clamped
         * rather than believed — it decides how much memory we predict, and a
         * request that skipped the UI must not be able to talk its way past
         * the ceiling by claiming a clip is half a second long. */
        const hinted = Number(b.seconds);
        const srcS = Number(meta.clipSeconds)
          || (Number.isFinite(hinted) ? Math.min(Math.max(hinted, 0.5), 600) : 0)
          || 20;

        /* The one failure this feature can produce that a user cannot diagnose:
         * a 4x upscale holds every frame at full size, and 20 GB of float32 is
         * not a VRAM problem that tiling solves — it is the batch itself. Refuse
         * it here, with the number, rather than letting ComfyUI die at 90%. */
        const scale = want.up ? (Number(b.scale) || 2) : 1;
        const cost = enhanceCost({
          width: srcW, height: srcH, seconds: srcS,
          fps: 24, multiplier: want.interp ? mult : 1, scale,
        });
        if (cost.peakBytes > enhanceLimitBytes()) {
          return json(res, 400, {
            error: `That would need about ${(cost.peakBytes / 1e9).toFixed(0)} GB of memory `
                 + `(${cost.frames} frames at ${cost.width}x${cost.height}), and this machine can `
                 + `safely give about ${(enhanceLimitBytes() / 1e9).toFixed(0)} GB. Try 2x, or a shorter clip.`,
          });
        }

        const job = art.request({
          actor: prov.actorFrom(req),
          file: name, title: name, kind: "enhance", force: true,
          video: {
            interpolate: want.interp
              ? { model: String(b.interpModel || "rife_v4.26.safetensors"), multiplier: mult, slow }
              : null,
            upscale: want.up
              ? { model: String(b.upscaleModel || "RealESRGAN_x2.pth"), label: `${scale}x`, scale }
              : null,
            keepAudio: b.keepAudio !== false,
            // Only used to size the timeout — see #enhance.
            srcWidth: srcW, srcHeight: srcH, srcSeconds: srcS,
          },
        });
        return json(res, 200, { ok: true, job: job && { id: job.id }, cost, ...art.status() });
      }

      if (b.action !== "trash") return json(res, 400, { error: "Unknown action." });
      const name = String(b.name || "");
      if (!name || name.includes("..") || name.includes("/") || name.includes("\\")) {
        return json(res, 400, { error: "bad name" });
      }
      const src = path.join(CLIP_DIR, name);
      const dir = path.join(config.outputDir, "trash");
      try {
        await stat(src);
        await mkdir(dir, { recursive: true });
        /* The VFX serve child keeps decoders open between frames, and Windows
         * refuses to move a file a process holds open. Ask it to let go first;
         * a no-op when the compositor has not been used. */
        if (vfxRoutes.releaseSources) await vfxRoutes.releaseSources();
        await rename(src, path.join(dir, name));
      } catch (err) {
        return json(res, 400, { error: `Could not move it: ${err.message}` });
      }
      // Drop the sidecar link too, or the song panel keeps showing a dead player.
      for (const [file, m] of library.meta.entries()) {
        if (m.clip === name) library.remember(file, { clip: null, clipSeconds: null, clipMeta: null });
      }
      clipTimes.delete(name);
      clipMeta.delete(name);
      saveClipStore();
      return json(res, 200, { ok: true });
    }

    /** Timed lyrics — the setting and the manual trigger. */
    if (p === "/api/lyrics" && req.method === "POST") {
      const b = await readBody(req);
      if (b.action === "when") {
        if (!["off", "all", "starred", "liked"].includes(b.value)) {
          return json(res, 400, { error: "Must be off, all, starred or liked." });
        }
        config.lyrics.when = b.value;
        savePrefs();
        return json(res, 200, { ok: true, lyrics: config.lyrics });
      }
      /* WHICH PYTHON TIMES THE LYRICS: Settings > Songs > "timed lyrics python",
       * and the timed_lyrics_python tool. No `value` reports; a path chooses it
       * (at once: art.js reads config.lyrics.python at every spawn, so nothing
       * restarts); "" or null goes back to the default venv. The answer carries
       * the same probe the Models screen runs, so a chosen python that lacks
       * stable-ts says so HERE, not on the first song. */
      if (b.action === "python") {
        if (b.value !== undefined) {
          /* This names a program Studio runs at once (the probe below) and on
           * every later lyrics job, so only Studio's page or a local client may
           * set it: the same guard as the native runtime installer. Reading it
           * stays open (no `value`), because a verdict runs nothing new. */
          if (!sameOriginLocalJson(req)) {
            return json(res, 403, { error: "Choosing the timed lyrics python requires a same-origin local JSON request." });
          }
          // Explorer's "Copy as path" wraps the path in quotes; take it as pasted.
          const raw = b.value === null ? "" : String(b.value).trim().replace(/^"(.*)"$/, "$1").trim();
          if (raw) {
            /* \\server\share\python.exe is absolute to path.win32 and stat()s as
             * a file, so a UNC or device path (\\?\, \\.\) would run a program
             * off another machine. A python lives on a local disk. */
            if (/^[\\/]{2}/.test(raw)) {
              return json(res, 400, { error: "Choose a python on this computer's own disk, not a network or device path." });
            }
            if (!path.isAbsolute(raw) || /[\r\n\0]/.test(raw) || raw.length > 1024) {
              return json(res, 400, { error: `Give the full path to the python, for example ${defaultWhisperPython()}.` });
            }
            let st = null;
            try { st = await stat(raw); } catch { /* answered below */ }
            if (!st?.isFile()) return json(res, 400, { error: `There is no file at ${raw}.` });
          }
          config.lyrics.whisperPython = raw ? path.resolve(raw) : null;
          config.lyrics.python = whisperPython();
          packageCache = null; // the Models screen probes the new interpreter on its next read
          savePrefs();
        }
        const py = config.lyrics.python;
        const got = whisperPythonMissing(py) ? {} : await probeOne(py, LYRICS_MODULES).catch(() => ({}));
        return json(res, 200, {
          ok: true,
          lyrics: pythonVerdict({
            python: py, chosen: config.lyrics.whisperPython,
            modules: Object.fromEntries(LYRICS_MODULES.map((m) => [m, !!got[m]])),
          }),
        });
      }
      if (b.action === "run") {
        const file = String(b.file || "");
        if (!file || file.includes("..") || file.includes("/") || file.includes("\\")) {
          return json(res, 400, { error: "bad file" });
        }
        const m = library.meta.get(file) || {};
        // Recover the words from the file itself when the sidecar predates them
        // — they were written into the tags at generation time.
        let lyr = (m.lyrics || "").trim();
        if (!lyr) {
          const found = await library.readTags(file);
          lyr = (found?.lyrics || "").trim();
          if (lyr) library.remember(file, { lyrics: lyr });
        }
        if (!lyr) return json(res, 400, { error: "This track has no lyrics to time." });
        /* Refuse here, where the click can show it, rather than queue a job
         * that dies at once: a missing whisper python is the usual first
         * failure on a new machine, and the sentence says how to make it. */
        const noPython = whisperPythonMissing(config.lyrics.python);
        /* The page offers [Set up timed lyrics] with this refusal, unless
         * AIPLAY_WHISPER_PYTHON names the interpreter: a build would not be used. */
        if (noPython) return json(res, 400, { error: noPython, ...(process.env.AIPLAY_WHISPER_PYTHON ? {} : { setup: "lyrics" }) });
        art.request({ file, title: m.title, kind: "lrc", lyrics: lyr, force: true });
        return json(res, 200, { ok: true, ...art.status() });
      }
      return json(res, 400, { error: "Unknown action." });
    }

    // The LRC files themselves, as plain text so they can be opened or copied.
    if (p.startsWith("/api/lrc/")) {
      const name = decodeURIComponent(p.slice("/api/lrc/".length));
      if (!name || name.includes("..") || name.includes("/") || name.includes("\\")) {
        return json(res, 400, { error: "bad name" });
      }
      try {
        const data = await readFile(path.join(LRC_DIR, name));
        res.writeHead(200, { "Content-Type": "text/plain; charset=utf-8", "Content-Length": data.length });
        return res.end(data);
      } catch {
        return json(res, 404, { error: "no lrc" });
      }
    }

    /**
     * A poster frame for a clip, so the library can be pictures instead of video.
     *
     * MEASURED, and the reason this exists: the grid rendered one <video> per
     * clip and the folder holds 438 of them. Every tile that scrolled into view
     * fetched 1-3 MB of MP4 to show one still. The JPEG is about 15 KB, and an
     * <img> lazy-loads natively — no observer, no media element, no decode.
     *
     * Cached beside the clips under `.thumbs`, keyed on the SOURCE mtime rather
     * than on existence: an enhanced clip keeps its name and replaces its bytes,
     * and a stale poster of the pre-enhance version is a silent lie. `.thumbs`
     * is invisible to the listing above, which filters on media extensions.
     *
     * Generated by scripts/clipthumb.py through OpenCV — NOT ffmpeg, which this
     * codebase deliberately does not depend on. Same shape as beats.py.
     */
    if (p.startsWith("/api/clipthumb/")) {
      const name = decodeURIComponent(p.slice("/api/clipthumb/".length));
      if (!name || name.includes("..") || path.isAbsolute(name)) {
        return json(res, 400, { error: "bad name" });
      }
      const full = path.join(CLIP_DIR, name);
      let srcSt;
      try { srcSt = await stat(full); } catch { return json(res, 404, { error: "no clip" }); }

      const dest = path.join(CLIP_DIR, ".thumbs", `${name}.jpg`);
      let fresh = false;
      try { fresh = (await stat(dest)).mtimeMs >= srcSt.mtimeMs; } catch { /* not made yet */ }

      if (!fresh) {
        const r = await new Promise((resolve) => {
          const proc = spawn(config.python, [path.join(__dirname, "..", "scripts", "clipthumb.py"), full, dest]);
          let so = "", se = "";
          proc.stdout.on("data", (d) => (so += d));
          proc.stderr.on("data", (d) => (se += d));
          proc.on("exit", (code) => resolve({ code, so, se }));
          proc.on("error", (e) => resolve({ code: 1, so: "", se: pythonStartFailed(e) }));
        });
        if (r.code !== 0) {
          /* A missing module (OpenCV, most often) is a refusal with its pip line
           * and, for Studio's own engine, the Install button's setup id. */
          const refusal = await moduleRefusal(r.se, "Clip posters", config.python);
          if (refusal) return json(res, 409, { error: refusal.message, ...refusalFields(refusal) });
          return json(res, 500, { error: r.se.slice(-200) || "could not make a poster" });
        }
      }

      let buf;
      try { buf = await readFile(dest); } catch { return json(res, 500, { error: "poster vanished" }); }
      /* REVALIDATE rather than cache blind.
       *
       * The URL is keyed on the clip NAME, and a clip can be replaced under its
       * own name — `enhance` writes a better version back over it. A hard
       * max-age would pin a poster of footage that no longer exists, which is
       * exactly the staleness the mtime check above exists to prevent: the
       * server would regenerate correctly and the browser would never ask. An
       * ETag over the source mtime keeps the bytes off the wire through a 304
       * while leaving the decision with the server. */
      const etag = `"${Math.round(srcSt.mtimeMs)}-${buf.length}"`;
      if (req.headers["if-none-match"] === etag) {
        res.writeHead(304, { ETag: etag, "Cache-Control": "no-cache" });
        return res.end();
      }
      res.writeHead(200, {
        "Content-Type": "image/jpeg",
        "Content-Length": buf.length,
        ETag: etag,
        "Cache-Control": "no-cache",
      });
      return res.end(buf);
    }

    // Video clips. Range support, because these DO get scrubbed in a player.
    if (p.startsWith("/api/clip/")) {
      const name = decodeURIComponent(p.slice("/api/clip/".length));
      if (!name || name.includes("..") || path.isAbsolute(name)) {
        return json(res, 400, { error: "bad name" });
      }
      const full = path.join(CLIP_DIR, name);
      let size;
      try { size = (await stat(full)).size; } catch { return json(res, 404, { error: "no clip" }); }
      /* ⚠ Driven by the EXTENSION, not assumed to be video.
       *
       * This route used to answer video/mp4 for anything that was not .webm,
       * which was true while the folder only ever held generated clips. Imports
       * put audio and stills in the same folder, and a PNG served as video/mp4
       * simply does not render in an <img>. */
      const MIME = {
        ".webm": "video/webm", ".mp4": "video/mp4", ".mov": "video/quicktime",
        ".mkv": "video/x-matroska", ".m4v": "video/mp4",
        ".mp3": "audio/mpeg", ".wav": "audio/wav", ".flac": "audio/flac",
        ".ogg": "audio/ogg", ".opus": "audio/ogg", ".m4a": "audio/mp4",
        ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg",
        ".webp": "image/webp", ".gif": "image/gif",
      };
      const base = {
        "Content-Type": MIME[path.extname(name).toLowerCase()] || "application/octet-stream",
        "Accept-Ranges": "bytes",
      };
      const range = byteRange(req.headers.range, size);
      if (range?.unsatisfiable) {
        res.writeHead(416, { ...base, "Content-Range": `bytes */${size}` });
        return res.end();
      }
      if (range) {
        const { start, end } = range;
        res.writeHead(206, { ...base, "Content-Range": `bytes ${start}-${end}/${size}`, "Content-Length": end - start + 1 });
        return createReadStream(full, { start, end }).pipe(res);
      }
      res.writeHead(200, { ...base, "Content-Length": size });
      return createReadStream(full).pipe(res);
    }

    // The Music mixer decodes complete stems on one playback clock.
    if (p.startsWith("/api/stem/")) {
      const name = decodeURIComponent(p.slice("/api/stem/".length));
      if (!name || name.includes("..") || path.isAbsolute(name)) {
        return json(res, 400, { error: "bad name" });
      }
      const full = path.join(config.outputDir, "stems", name);
      try {
        const { stream, size } = await openStemAudio(full, req.headers["if-match"]);
        res.writeHead(200, { "Content-Type": "audio/flac", "Content-Length": size, "Cache-Control": "no-store" });
        res.on("close", () => stream.destroy());
        return stream.on("error", (error) => res.destroy(error)).pipe(res);
      } catch (error) {
        return json(res, error.status === 412 ? 412 : 404, { error: error.status === 412 ? error.message : "no stem" });
      }
    }

    // Cover images. Served from their own folder rather than the output root so
    // the library scan never has to filter them out of the track listing.
    if (p.startsWith("/api/cover/")) {
      const name = decodeURIComponent(p.slice("/api/cover/".length));
      if (!name || name.includes("..") || path.isAbsolute(name)) {
        return json(res, 400, { error: "bad name" });
      }
      const full = path.join(COVER_DIR, name);
      try {
        const s = await stat(full);
        res.writeHead(200, {
          "Content-Type": "image/png",
          "Content-Length": s.size,
          // Covers are immutable once drawn; regenerating writes a new seed.
          "Cache-Control": "public, max-age=86400",
        });
        return createReadStream(full).pipe(res);
      } catch {
        return json(res, 404, { error: "no cover" });
      }
    }

    // Files are generated locally, so "download" would just duplicate them. Reveal
    // the real file in Explorer instead.
    if (p === "/api/reveal" && req.method === "POST") {
      const body = await readBody(req);
      // Clips live in a subfolder, so they need their own root rather than a
      // path the caller supplies — which would be a traversal waiting to happen.
      const name = String(body.clip || body.image || body.file || "");
      if (!name || name.includes("..") || path.isAbsolute(name)) return json(res, 400, { error: "bad file" });
      // Each kind names its own root. The caller never supplies a path — that
      // would be a traversal waiting to happen.
      const full = body.clip ? path.join(CLIP_DIR, name)
        : body.image ? path.join(IMAGE_DIR, name)
        : path.join(config.outputDir, name);
      spawn("explorer.exe", ["/select,", full], { detached: true, stdio: "ignore" }).unref();
      return json(res, 200, { ok: true, path: full });
    }

    // Waveform peaks, computed here rather than in the browser. Chrome's FLAC
    // support in decodeAudioData is unreliable, and when it fails the editor sits
    // on "reading audio…" with no way forward. PyAV decodes it every time.
    /**
     * The beat grid, and the audio-reactive envelopes that go with it.
     *
     * Cached ON DISK rather than in memory, unlike `/api/peaks/`. Three and a
     * half seconds of CPU for a three-minute track is cheap once and irritating
     * on every reload, and the Studio asks for this the moment a song is
     * dropped on the timeline. A track never changes after it is rendered, so
     * the cache never needs invalidating — the file's own mtime guards the one
     * case that could (an edit that rewrote it in place).
     */
    if (p.startsWith("/api/beats/")) {
      const name = decodeURIComponent(p.slice("/api/beats/".length));
      if (!name || name.includes("..") || path.isAbsolute(name)) return json(res, 400, { error: "bad file" });
      const src = path.join(config.outputDir, name);
      const st = await stat(src).catch(() => null);
      if (!st) return json(res, 404, { error: "no such track" });

      const cacheDir = path.join(config.outputDir, ".beats");
      const cacheFile = path.join(cacheDir, `${name}.json`);
      try {
        const hit = JSON.parse(await readFile(cacheFile, "utf-8"));
        // Re-analyse if the audio was replaced under the same name.
        if (hit.srcMtime === Math.round(st.mtimeMs)) return json(res, 200, hit);
      } catch { /* not analysed yet, or the cache is unreadable */ }

      const r = await new Promise((resolve) => {
        const proc = spawn(config.python, [path.join(__dirname, "..", "scripts", "beats.py"), src]);
        let so = "", se = "";
        proc.stdout.on("data", (d) => (so += d));
        proc.stderr.on("data", (d) => (se += d));
        proc.on("exit", (code) => resolve({ code, so, se }));
        proc.on("error", (e) => resolve({ code: 1, so: "", se: pythonStartFailed(e) }));
      });
      let body;
      try { body = JSON.parse(r.so); } catch { return json(res, 500, { error: r.se.slice(-200) || "beat analysis failed" }); }
      if (body.error) return json(res, 500, body);

      body.srcMtime = Math.round(st.mtimeMs);
      try {
        await mkdir(cacheDir, { recursive: true });
        await writeFile(cacheFile, JSON.stringify(body));
      } catch { /* an uncacheable answer is still an answer */ }
      return json(res, 200, body);
    }

    if (p.startsWith("/api/peaks/")) {
      const name = decodeURIComponent(p.slice("/api/peaks/".length));
      if (!name || name.includes("..") || path.isAbsolute(name)) return json(res, 400, { error: "bad file" });
      const cached = peakCache.get(name);
      if (cached) return json(res, 200, cached);
      const r = await new Promise((resolve) => {
        const proc = spawn(config.python, [path.join(__dirname, "peaks.py"), path.join(config.outputDir, name), "1200"]);
        let so = "", se = "";
        proc.stdout.on("data", (d) => (so += d));
        proc.stderr.on("data", (d) => (se += d));
        proc.on("exit", (code) => resolve({ code, so, se }));
        proc.on("error", (e) => resolve({ code: 1, so: "", se: pythonStartFailed(e) }));
      });
      if (r.code !== 0) return json(res, 500, { error: r.se.slice(-200) || "peaks failed" });
      let body;
      try { body = JSON.parse(r.so); } catch { return json(res, 500, { error: "bad peaks output" }); }
      peakCache.set(name, body);
      if (peakCache.size > 60) peakCache.delete(peakCache.keys().next().value);
      return json(res, 200, body);
    }

    /**
     * Audio, with HTTP range support.
     *
     * This used to answer every request with a plain 200 and the whole file. A
     * browser will not seek a resource that does not advertise `Accept-Ranges`:
     * setting `currentTime` made Chrome re-request from byte zero, so clicking
     * the progress bar restarted the track instead of scrubbing to that point.
     * Range replies are what make the scrubber work at all.
     */
    if (p.startsWith("/api/audio/")) {
      const name = decodeURIComponent(p.slice("/api/audio/".length));
      if (name.includes("..") || path.isAbsolute(name)) return json(res, 400, { error: "bad name" });
      const full = path.join(config.outputDir, name);
      /* The Comfy API's results (outputDir/router) have their own door,
       * /api/router/file/, which serves them sandboxed; a provider's scripted
       * SVG is not served through this one as well. Judged on the joined path
       * ("./router/x" is router/x), and on the folder name as Windows opens it:
       * trailing dots and spaces dropped, a ":stream" suffix ignored. The
       * sandbox header below is the protection; this is the second fence. */
      const top = path.relative(config.outputDir, full).split(/[\\/]/)[0].split(":")[0].replace(/[. ]+$/, "").toLowerCase();
      if (top === "router") return json(res, 404, { error: "not found" });

      let size;
      try { size = (await stat(full)).size; } catch { return json(res, 404, { error: "not found" }); }
      const type = MIME[path.extname(name)] || "application/octet-stream";
      /* ⚠ SANDBOXED AND NEVER SNIFFED. Anything under outputDir can be named
       * here, SVG and HTML included, and a file opened as a PAGE would run its
       * scripts in Studio's origin, past every same-origin guard. `sandbox`
       * gives such a page an opaque origin and no scripts; <audio>, <video> and
       * <img> ignore a subresource's CSP, so playback and scrubbing are
       * unchanged (the app uses this door only for media and covers). */
      const base = { "Content-Type": type, "Accept-Ranges": "bytes",
        "X-Content-Type-Options": "nosniff", "Content-Security-Policy": "sandbox" };
      if (url.searchParams.has('download')) base['Content-Disposition'] = `attachment; filename*=UTF-8''${encodeURIComponent(path.basename(name))}`;

      /* ⚠ THROUGH sendFile, WHICH LETS GO OF THE FILE WHEN THE PLAYER DOES.
       * This door used to `.pipe(res)` a bare read stream, and a player that
       * hung up early (seek, pause, next track) left the song open inside
       * Studio: Windows then refused the tag rewrite's rename over it, and the
       * cover embed failed with EPERM (server/sendfile.js; audio-door_test.js
       * aborts a range request and watches the handle close). Ranges are read
       * by byteRange, so `bytes=-N` is now the last N bytes. */
      return sendFile(req, res, full, { size, headers: base });
    }

    // ---- static ---------------------------------------------------------
    const file = p === "/" ? "index.html" : p.replace(/^\//, "");
    if (file.includes("..")) return json(res, 400, { error: "bad path" });
    const full = path.join(WEB, file);
    const data = await readFile(full);
    res.writeHead(200, { "Content-Type": MIME[path.extname(full)] || "application/octet-stream" });
    res.end(data);
  } catch (err) {
    if (err.code === "ENOENT") return json(res, 404, { error: "not found" });
    console.error(err);
    return json(res, err.status || 500, { error: String(err.message || err) });
  }
});

// Push job state to the UI so progress is live rather than polled.
const wss = new WebSocketServer({ server, path: "/live",
  /* The same Host rule as every request (foreignHost above), and an Origin, when
   * a page sends one, that is that same address: the socket carries every job's
   * state, titles included. */
  verifyClient: ({ req }) => (!lanGate || lanGate.upgrade(req)) && !foreignHost(req)
    && (!req.headers.origin || req.headers.origin === `http://${req.headers.host}`) });
/* The live socket: a keyed device is admitted before the Host rule above
 * reads the request (server/lan.js); anything else is refused by it as before. */
function push(snap) {
  /* ⚠ AND THE ART LANE'S OWN STATE. The socket fires on every art progress
   * tick (art.on("update") below) and carried nothing about art, so anything
   * watching a render live — the rail's queue rows, the Images screen's
   * progress bar — could only learn about it from the four-second poll. One
   * spread, and a bar that moves. */
  const msg = JSON.stringify({ type: "state", ...snap, ...batch.status(), ...art.status() });
  for (const c of wss.clients) if (c.readyState === 1) c.send(msg);
}
wss.on("connection", (ws) => {
  ws.send(JSON.stringify({ type: "state", ...jobs.snapshot(), ...batch.status(), ...art.status() }));
});
art.on("refmod-ready", (result) => {
  const message = JSON.stringify({ type: "refmod-ready", ...result });
  for (const client of wss.clients) if (client.readyState === 1) client.send(message);
});

/* DAWUI: the DAW's live document sync rides this SAME socket — one connection
 * per page, two kinds of frame (`state` for jobs, `daw` for documents). It
 * watches <output>/daw/<slug>/project.json rather than hooking the route, so
 * a mutation made by ANY writer — this server, an MCP tool in another
 * process, a repair script — reaches an open page. Purely additive: if the
 * watch cannot start the DAW is unchanged, it simply stops animating. */
const dawLive = createDawLive({
  dir: path.join(config.outputDir, "daw"),
  broadcast: (msg) => { for (const c of wss.clients) if (c.readyState === 1) c.send(msg); },
  log: (m) => console.log(`  ${m}`),
});
dawLive.start();
jobs.on("update", push);
// A batch transition is not always a job transition -- pausing, finishing the
// last song -- so the runner gets its own push.
batch.on("update", () => push(jobs.snapshot()));

/* ── Battery Safe ─────────────────────────────────────────────────────────
 * server/power.js reads the power state; this decides what to do with it. A
 * generation running on battery gets a countdown, shown on screen, and is
 * stopped when it runs out unless the person chose to keep going. */
let powerNow = { known: false, onBattery: false, hasBattery: false, percent: null };
const batteryGuard = new BatteryGuard();
let powerBusy = false;
let powerPrefsError = null;
const powerMonitor = new PowerMonitor((r) => {
  const was = powerNow.onBattery;
  powerNow = r;
  if (!r.known) {
    powerBusy = false;
    batteryGuard.update({ power: r, busy: false, enabled: false, graceMs: 0 });
  }
  if (r.known && r.onBattery !== was) console.log(r.onBattery ? `  [battery] running on battery${r.percent != null ? ` (${r.percent}%)` : ""}` : "  [battery] back on mains power");
  powerTick().catch(() => {});
});

function powerSnapshot() {
  return {
    batterySafe: batterySafeEnabled(config.power), graceMinutes: config.power.graceMinutes,
    monitoring: { platform: process.platform, enabled: powerMonitor.enabled, state: powerMonitor.state },
    settingsError: powerPrefsError,
    ...powerNow, busy: powerBusy, ...batteryGuard.snapshot(),
  };
}

/** Anything using the graphics card: a song, a picture or clip, an overnight
 *  run, or any other run on the engine (chat, training, video lab). */
async function gpuWorkRunning() {
  if (jobs.current || jobs.queue.length || art.current || art.queue.length) return true;
  if (batch.run?.state === "running") return true;
  const st = await engineDoor.status().catch(() => null);
  return !!st && ((st.running || []).length > 0 || Number(st.queue?.running || 0) + Number(st.queue?.pending || 0) > 0);
}

/** Stop every generation, queued ones included, the way the Stop buttons do:
 *  cancelled work is discarded cleanly rather than cut off mid-write. */
async function stopForBattery(why) {
  const what = [];
  if (batch.run && ["running", "paused", "scheduled"].includes(batch.run.state)) { batch.stop(); what.push("the overnight run"); }
  if (jobs.current || jobs.queue.length) {
    what.push(jobs.current?.title ? `"${jobs.current.title}"` : "a song");
    for (const j of [...jobs.queue]) await jobs.cancelById(j.id).catch(() => {});
    await jobs.cancel().catch(() => {});
  }
  if (art.current || art.queue.length) what.push("pictures and clips");
  /* The engine-wide stop on purpose: on a draining battery a chat turn or a
   * training run queued beside the rest must stop too. */
  await art.stopAll().catch(() => {});
  batteryGuard.noteStop(`${why}: stopped ${what.length ? what.join(", ") : "the engine's work"}.`);
  console.log(`  [battery] ${batteryGuard.lastStop.what}`);
}

let powerTicking = false;
async function powerTick() {
  if (powerTicking) return;
  powerTicking = true;
  try {
    /* Only ask the engine when the answer can matter: on mains, with Battery
     * Safe off, or with the person's go-ahead, nothing will be stopped. */
    const enabled = batterySafeEnabled(config.power);
    const watch = powerNow.onBattery && enabled && !batteryGuard.consent;
    const busy = watch ? await gpuWorkRunning() : false;
    // A setting or sensor result can change while engine status is pending.
    powerBusy = !!(busy && powerNow.known && powerNow.onBattery && batterySafeEnabled(config.power) && !batteryGuard.consent);
    const r = batteryGuard.update({ power: powerNow, busy: powerBusy, enabled: batterySafeEnabled(config.power), graceMs: config.power.graceMinutes * 60_000 });
    if (r.stop) {
      await stopForBattery(`Running on battery for ${config.power.graceMinutes} minute${config.power.graceMinutes === 1 ? "" : "s"}`);
      powerBusy = false;
    }
    const msg = JSON.stringify({ type: "power", ...powerSnapshot() });
    for (const c of wss.clients) if (c.readyState === 1) c.send(msg);
  } finally { powerTicking = false; }
}

/* A port someone else holds (another Studio, a Vite preview on 4173) used to
 * be one logged line while the process stayed up serving nothing, and the
 * launcher waited six minutes before blaming ComfyUI. Say it and stop. */
server.on("error", (err) => {
  if (err?.code === "EADDRINUSE" || err?.code === "EACCES") {
    console.error(`\n  Port ${config.uiPort} is already in use, so Studio cannot start. Close the other program`
      + ` (or another Studio window) using it, or start Studio with AIPLAY_UI_PORT set to a free port.\n`);
    process.exit(1);
  }
});
server.listen(config.uiPort, LAN.on ? "0.0.0.0" : "127.0.0.1", async () => {
  console.log(`\n  AIPLAY Studio  →  http://127.0.0.1:${config.uiPort}\n`);
  persistStartLevel().catch((err) => console.warn(`  [settings] the starting level was not saved: ${err.message}`));
  // This lookup cannot delay startup or stop offline use; installs require a press.
  void comfyMaintenance.start().catch((error) => console.warn(`  [ComfyUI updates] ${error.message}`));
  if (LAN.why) console.warn(`  [network] ${LAN.why}`);
  if (LAN.on) {
    const ips = lanAddresses().map((a) => `http://${a.ip}:${config.uiPort}`);
    console.log(`  [network] also on your local network${ips.length ? `: ${ips.join(", ")}` : ""} (the launcher's link carries the access key)`);
  }
  /* Fast covers switched on and answered, but not all there (a setup or a
   * download a restart cut short): carry on by itself. */
  if (config.art.fastCovers && config.art.fastCoversAsked) {
    fastCovers.ensure().catch((err) => console.warn(`  [fast covers] could not resume the setup: ${err.message}`));
  }

  /* Open the browser HERE, not in the launcher.
   *
   * The .cmd used to run `start "" http://127.0.0.1:4173` on the line BEFORE
   * `node server/index.js`, so it aimed the browser at a port nothing was
   * listening on yet. Node's own startup is enough to lose that race, and what
   * the user sees is ERR_CONNECTION_REFUSED while the black window looks
   * perfectly healthy -- which reads as "this is broken", not "refresh in a
   * second". The launcher sets AIPLAY_OPEN=1; anything else driving this server
   * (tests, headless runs, a restart in place) leaves it unset and keeps its
   * browser to itself. */
  /* Battery Safe: Windows starts no battery helper until explicitly enabled
   * in Settings; old saved defaults are not an opt-in. */
  powerMonitor.setEnabled(batterySafeEnabled(config.power));
  setInterval(() => { if (powerNow.onBattery) powerTick().catch(() => {}); }, 5000).unref();

  if (process.env.AIPLAY_OPEN === "1") {
    spawn("cmd", ["/c", "start", "", `http://127.0.0.1:${config.uiPort}`],
      { detached: true, stdio: "ignore", windowsHide: true }).unref();
  }

  await library.load();
  // Clip provenance, so a clip you liked is still reusable after a restart.
  await loadClipStore();
  // The lab's knobs and comparison groups, applied back into config on the way in.
  await videoLabRoutes.load();
  console.log(`  library: ${(await library.list()).length} tracks on disk`);
  await batch.load();
  const b = batch.status().run;
  if (b) console.log(`  batch "${b.name}": ${b.done}/${b.total} done, ${b.state}`);
  if (config.remoteOnly) {
    /* RunPod mode: the saved worker's jobs are picked up again (polling and
     * downloads resume with their original ids). No local ComfyUI. */
    await remoteRoutes.start().catch((error) => console.warn(`  [runpod] ${error.message}`));
    console.log("  RunPod mode: Images and Video render on your RunPod worker. ComfyUI is not started here.");
    return;
  }
  if (config.cloudOnly) {
    /* Comfy API mode needs nothing local: no ComfyUI, no card. Runs left
     * queued by the last session are collected now. */
    console.log("  Comfy API mode: models run on Comfy's cloud with your key and credits. ComfyUI is not started.");
    await routerJobs.resume();
    jobs.emit("update", jobs.snapshot());
    return;
  }
  /* Defaults that follow the disk (machineDefaults), before anything below
   * reads the music engine. Said once, so the log shows what Studio picked,
   * and what this session runs instead of a saved choice. machineDefaults
   * waits for the card's first reading, so vendorNow() below has it too. */
  for (const d of (await machineDefaults().catch(() => null)) || []) {
    if (d.chosenBy === "machine" || d.savedValue) console.log(`  default: ${d.why}`);
  }
  const vendorNow = () => { const g = gpuStatus(); return g?.totalMb ? (g.vendor || "nvidia") : null; };
  if (config.musicOnly) {
    /* Music-only starts no ComfyUI — unless this machine has a ComfyUI install
     * AND a YuE2 checkpoint, and native GGUF is not the chosen, installed
     * engine. Native GGUF runs on any card now (CUDA, Vulkan or CPU), so when
     * it is picked and ready, starting ComfyUI would only hold a second model
     * on the same card for nothing. */
    const exists = (p) => stat(p).then(() => true, () => false);
    const ggufNow = await ggufSetup.status().catch(() => ({}));
    const ggufChosen = config.music.engine === "yue2-gguf"
      && (Object.values(ggufNow.variants || {}).some((v) => v?.ready) || ggufNow.ready === true);
    const ckpts = ggufChosen ? [] : await findYue2Checkpoints().catch(() => []);
    const hasRig = await exists(path.join(config.comfyDir, "main.py")) && await exists(config.python);
    if (ggufChosen) {
      console.log(`  native music-only mode: YuE2 GGUF is selected and installed (${ggufNow.backend || "native"}) — ComfyUI is not started.`);
      jobs.emit("update",jobs.snapshot());
      return;
    }
    if (!hasRig || !ckpts.length) {
      console.log("  native music-only mode: ComfyUI is not started. Open Models to install YuE2 GGUF"
        + " (or put a YuE2 checkpoint in ComfyUI's models/checkpoints to use YuE2 through ComfyUI).");
      jobs.emit("update",jobs.snapshot());
      return;
    }
    comfyWanted = true;
    if (!ckpts.includes(config.music.yue2Checkpoint)) {
      settle("music", "yue2Checkpoint", yue2BuildFor(ckpts, vendorNow()), "Your YuE2 build is not in a checkpoints folder");
    }
    const gguf = await ggufSetup.status().catch(() => ({}));
    const ggufReady = Object.values(gguf.variants || {}).some((v) => v?.ready) || gguf.ready === true;
    if (config.music.engine !== "yue2-comfy" && !ggufReady) {
      settle("music", "engine", "yue2-comfy", "The music-only launch runs YuE2, and native YuE2 GGUF is not installed");
    }
    musicChoicesCache.at = 0; defaultsCache.at = 0;
    console.log(`  music-only mode: YuE2 checkpoint found (${bareName(config.music.yue2Checkpoint)}) — starting ComfyUI for YuE2`);
  } else if (config.music.engine === "yue2-gguf") {
    /* Full Studio remembering native GGUF where it is not installed (it is a
     * separate native install): every Create would be refused. With a YuE2
     * checkpoint on disk, YuE2 through ComfyUI is the same model, so use it —
     * and say so, rather than switching silently. */
    const gguf = await ggufSetup.status().catch(() => ({}));
    const ggufReady = Object.values(gguf.variants || {}).some((v) => v?.ready) || gguf.ready === true;
    const ckpts = ggufReady ? [] : await findYue2Checkpoints().catch(() => []);
    if (!ggufReady && ckpts.length) {
      /* This session only: settings.json keeps native GGUF, and the Studio
       * runs it again once it is installed (config.js overrideForSession). */
      settle("music", "engine", "yue2-comfy", "Native YuE2 GGUF is not installed");
      if (!ckpts.includes(config.music.yue2Checkpoint)) {
        settle("music", "yue2Checkpoint", yue2BuildFor(ckpts, vendorNow()), "Your YuE2 build is not in a checkpoints folder");
      }
      musicChoicesCache.at = 0; defaultsCache.at = 0;
      console.log(`  native YuE2 GGUF is selected but not installed — this session uses YuE2 through ComfyUI (${bareName(config.music.yue2Checkpoint)}); the choice stays saved`);
    }
  }
  console.log("  starting the engine (one long-lived ComfyUI process)…");
  try {
    /* Launch with the tier the user last chose. ComfyUI reads these flags at
     * process start, so this has to happen BEFORE start() — setTier exists to
     * change it afterwards, and restarts the engine to do so. */
    if (config.tier !== "auto" && config.vramTiers[config.tier]) {
      comfy.tier = config.tier;
      comfy.flags = config.vramTiers[config.tier].flags;
    }
    await comfy.start();
    const check = comfy.assertBackend();
    if (!check.ok) {
      console.error(`\n  ⚠  ${check.message}\n     ${check.fix}\n`);
    } else {
      console.log(`  engine ready — torch ${check.torch}, fused CUDA kernels active`);
      /* The selected music engine's own settings, not MiniMax's regardless. */
      console.log(config.music.engine === "yue2-comfy"
        ? `  YuE2 (ComfyUI) · ${bareName(config.music.yue2Checkpoint) || "no checkpoint chosen"} · dpm_2 / sgm_uniform · 32 steps\n`
        : config.music.engine === "minimax-music3"
          ? `  MiniMax Music 3 · ${config.sampling.sampler} · shift ${config.sampling.shift} · ${config.sampling.steps} steps\n`
          : `  music engine: ${config.music.engines[config.music.engine]?.label || config.music.engine}\n`);
    }
    jobs.emit("update", jobs.snapshot());
  } catch (err) {
    comfy.noteFailure(err.message);
    console.error(`\n  engine failed to start: ${err.message}\n`);
  }
});

for (const sig of ["SIGINT", "SIGTERM"]) {
  process.on(sig, async () => {
    powerMonitor.dispose();
    console.log("\n  shutting the engine down…");
    await comfy.stop();
    process.exit(0);
  });
}
process.once("exit", () => powerMonitor.dispose());
