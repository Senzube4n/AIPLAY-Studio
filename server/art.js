/**
 * Cover art — an IDLE-DRAIN queue, deliberately.
 *
 * Art must never make anyone wait for music. That is the whole design
 * constraint, and it is stronger than it first looks on a 16 GB card:
 *
 *   the music stack is ~14.1 GB resident (DiT fp16 4.91 + text encoder int8
 *   9.20), so there is NO headroom for the image models at any quantisation.
 *   Generating a cover always evicts the music models, and the next song then
 *   pays ~15 s to load them back.
 *
 * So the trigger is "the music queue is empty", not "a song finished". Ten
 * covers drained one-per-song is ten evictions; ten covers drained in one pass
 * is one. Historical FLUX measurement: 22.8 s for the first image (cold, loading 12.4 GB of
 * weights) against 3.3 s each once resident — so batching is worth roughly 4x
 * on an overnight run, which is the case that matters most.
 *
 * A new music job waits for the current image to finish, then the runner yields.
 * Render time depends on the selected engine; the FLUX timings above are not
 * a Qwen estimate.
 */
import { EventEmitter } from "node:events";
import { randomUUID, createHash } from "node:crypto";
import { spawn } from "node:child_process";
import { mkdir, rename, readdir, stat, writeFile, readFile, unlink } from "node:fs/promises";
import { stripPngText } from "./pngtext.js";
import zlib from "node:zlib";
import path from "node:path";
import { config, savedCardVendor } from "./config.js";
import { qwenImageGraph, qwenImageSettings, QWEN_IMAGE_PRESET, QWEN_IMAGE_FILES } from "./qwen-image.js";
import { qwenImageStatus } from "./qwen-status.js";
import { mossImageGraph, mossImageSettings, MOSS_IMAGE_PRESET } from "./moss-image.js";
import { mossImageStatus } from "./moss-status.js";
import { MING_IMAGE_ENGINE, MING_IMAGE_PRESET, readMingImageGraph } from "./ming-image.js";
import { resolvePick } from "./modelpick.js";
import { animaGraph, coverGraph, coverPrompt, COVER_NODES, ideogramGraph, ideogramPassSeeds, nextIdeogramSeed, isRefusalCard, ideogramRefusalMessage, checkpointGraph, zImageGraph, krea2Graph, videoGraph, videoPrompt, alignFrames, videoEngine, enhanceGraph, restyleGraph, h3SparseFor, h3BlockCacheFor } from "./workflow.js";
/* An engine failure as a sentence, the raw text behind Details (the Video screen's). */
import { plainVideoFailure, speedupNeededAtClip } from "./video-plain.js";
import { loraOnDisk } from "./workflow.js";
import { chosenAttention, vendorOf } from "./comfyargs.js";
import { gpuStatus } from "./gpu.js";
/* The music tools' lock (YuE2 training and the other community tools): they
 * hold the card in their own process, and the engine door refuses every run
 * while they do. */
import { externalMusicWork } from "./music/exclusive.js";
import { createVideoSpeed } from "./video-speed.js";
import { joinClips } from "./clipjoin.js";
import { runLrc, LRC_SCRIPT, WHISPER_SCRIPT, whisperArgs, stderrTail } from "./lrc.js";
import { buildCustom, assignedTo } from "./customWorkflows.js";
import { killProcessTree } from "./proctree.js";
import { FAST_COVER_ENGINE } from "./fastcover.js";
import { demucsMeter, stemsPipLine, STEMS_SETTING_WORDS, STEMS_SETUP_BUTTON, stemsPythonEpoch, demucsEnv } from "./music/stems.js";
/* The ledger, imported HERE and not only at the API seam in index.js: a clip
 * served from the engine's cache is a fact only the renderer can know, and it
 * is gone by the time the completion event is handled. */
import * as prov from "./provenance.js";
/* THE DOOR. Every one of the nine places this file used to touch the engine —
 * five POST /prompt loops, two interrupts, a queue clear, a /free — now goes
 * through here, which means each of them writes a full technical record before
 * the GPU spends anything and a completion record afterwards, INCLUDING the
 * renders that fail. Before this, a render that died left no trace of any kind:
 * no seed, no prompt, no model, no elapsed time, nothing. */
/* ⚠ ALIASED, because in this file `engine` ALREADY MEANS SOMETHING ELSE — it
 * is the name of the image or video model ("flux2", "ideogram4", "ltx"), in a
 * dozen local bindings. Importing it bare shadowed nothing at parse time and
 * failed at RUNTIME, inside a render, with "engine.run is not a function": the
 * `const engine = job.engine || …` two lines above won. Caught by
 * art_cache_test.js on the first run, which is exactly what that test is for. */
import { engine as engineDoor } from "./engine/client.js";
/* Engine starts that deployed Studio's nodes, counted: the T8 block cache
 * comes and goes only at a start (videoBlockCache asks again after each). */
import { deployEpoch } from "./comfy_nodes.js";
import { runRefMod } from "./refmod-run.js";
import { videoControlTerminal } from "./h3-video-control.js";
/* The minors rule, asked at the queue's door as well as the engine's: a
 * refusal here costs nothing and says so at once, before a job waits behind
 * music for the GPU. server/safety/minors.js is the rule. */
import { checkPrompt, fingerprintOf } from "./safety/minors.js";
import { announceRefusal, refusalBody, CODE as SAFETY_CODE, REFUSAL } from "./safety/refusal.js";

/**
 * Fold the track's filename into its seed.
 *
 * 🔑 NOT cosmetic — without this the whole feature silently loses most of its
 * output. ComfyUI caches by graph, and a graph is (prompt, seed): 11 tracks in
 * the test library shared `seed 0` with an empty caption and another 5 shared a
 * seed AND a boilerplate caption, so 16 of 48 produced byte-identical graphs.
 * Every duplicate was served from cache, returning the filename of an image the
 * FIRST job had already moved into covers/ — so the rename failed and the job
 * finished having written nothing, with no error anywhere.
 *
 * Deriving from the filename keeps a cover reproducible from the track's own
 * identity (same track, same picture, forever) while guaranteeing distinct
 * graphs. FNV-1a, because it only has to be stable and well-spread.
 */
function mixSeed(seed, file) {
  let h = 0x811c9dc5;
  const s = `${seed}:${file}`;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

const COVER_DIR = path.join(config.outputDir, "covers");
/* Standalone images — the ones asked for on the Images screen rather than drawn
 * for a track. Kept apart from covers because a cover is named after its song
 * and deleted with it, while these belong to nobody and outlive everything. */
const IMAGE_DIR = path.join(config.outputDir, "images");
// Timed lyrics sit beside the covers rather than next to the audio, so the
// library scan never has to filter them out of the track listing.
const LRC_DIR = path.join(config.outputDir, "lyrics");
// Clips live beside the covers for the same reason: the library scan looks for
// audio in the output root and must not trip over an mp4.
const CLIP_DIR = path.join(config.outputDir, "clips");
// ComfyUI writes SaveImage output relative to its own output folder, so the
// prefix carries the subfolder and the files land in COVER_DIR directly.
const PREFIX = "covers/cover";

/* ── THE RENDER INDEX: which graph produced which clip ──────────────────────
 *
 * THE BUG THIS EXISTS FOR. ComfyUI caches node outputs by their inputs, for the
 * lifetime of the process — that is the whole point of comfy.js keeping ONE
 * engine alive, and it buys an identical re-run in 0.3 s instead of 258 s. But
 * #clip finishes a render by MOVING the engine's file into the clip library,
 * and the library IS a subfolder of the engine's own output folder
 * (`<output>/clips`). So the second identical render is served from cache, the
 * SaveVideo node never executes, /history hands back the entry it wrote the
 * FIRST time — and the file that entry names was moved out from under it.
 * `rename` throws a bare ENOENT with two absolute Windows paths, and a render
 * that cost nothing and proved nothing is reported as a failure.
 *
 * Reproduced twice by hand, then measured on Video Lab's own first re-run:
 * both LTX arms failed this way in four seconds flat. That route papered over
 * it locally by spotting twin ARMS before rendering, which only helps inside
 * one comparison. An ordinary re-render of a clip you already have hits it too.
 *
 * THE KEY IS THE GRAPH, NOT THE PATH. Keying this on the engine's output path
 * would look simpler and be wrong: SaveVideo restarts its counter once the
 * folder is empty, so `clip_00001_.mp4` gets written again by the next
 * UNRELATED render, and a stale entry would hand back somebody else's video.
 * A graph is a total description of a render — prompt, seed, size, schedule,
 * references — so identical graph means identical output, which is exactly the
 * rule ComfyUI's own cache runs on. Hashing it can only ever agree with the
 * engine.
 */
const RENDER_INDEX = path.join(CLIP_DIR, ".renders.json");

/** How many graph→clip pairs to remember. A pair is ~120 bytes and only recent
 *  ones can still be live in the engine's cache, so this is generous. */
const RENDER_INDEX_MAX = 500;

/**
 * A continuation came back as NEW FRAMES ONLY (the graph dropped the overlap).
 * Join source + new into the job's own clip name; the new frames alone stay
 * beside it as <id>_new.mp4. Without ffmpeg the new frames are the clip and
 * the record says so — nothing is thrown away, nothing is promised.
 */
async function joinContinuation(job, clip) {
  const src = path.join(CLIP_DIR, job.extendedFrom);
  const fresh = path.join(CLIP_DIR, clip);
  const newName = clip.replace(/\.mp4$/i, "_new.mp4");
  const kept = path.join(CLIP_DIR, newName);
  try { await rename(fresh, kept); } catch (err) {
    job.continuation = { joined: false, newClip: null, error: `could not set the new frames aside: ${err.message}` };
    return clip;
  }
  const r = await joinClips(src, kept, fresh, { crf: config.video.saveCrf || 14 });
  if (r.ok) {
    job.continuation = { joined: true, newClip: newName, frames: r.frames, audio: r.audio };
    console.log(`  [art] continued ${job.extendedFrom} -> ${clip} (${r.frames} frames; new frames kept as ${newName})`);
    return clip;
  }
  // No join: the new frames ARE the clip, under the job's name, and the reason travels.
  await rename(kept, fresh).catch(() => {});
  job.continuation = { joined: false, newClip: null, error: r.error };
  console.warn(`  [art] continuation of ${job.extendedFrom} not joined: ${r.error}`);
  return clip;
}

/** JSON with the keys sorted, so two objects built from the same values hash
 *  the same however they were assembled. */
function stableJson(v) {
  if (Array.isArray(v)) return `[${v.map(stableJson).join(",")}]`;
  if (v && typeof v === "object") {
    return `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${stableJson(v[k])}`).join(",")}}`;
  }
  return JSON.stringify(v ?? null);
}

/** A stable fingerprint of a submitted graph — this render's identity. */
/**
 * The options ModelAttentionBackend offers, from an /object_info answer.
 *
 * TWO SHAPES, because ComfyUI changed it: the v3 node API reports a combo as
 * `["COMBO", { options: [...] }]` (what 0.36 sends, measured), older builds as
 * `[[...options], { ... }]`. Reading only one would make every engine on the
 * other shape look like it has no Comfy Kitchen — silently slow, never broken.
 * Anything unreadable is an empty list, which means "not offered".
 */
export function attentionOptions(info) {
  const spec = info?.ModelAttentionBackend?.input?.required?.attention;
  if (!Array.isArray(spec)) return [];
  if (Array.isArray(spec[0])) return spec[0].map(String);
  if (spec[0] === "COMBO" && Array.isArray(spec[1]?.options)) return spec[1].options.map(String);
  return [];
}

/**
 * How long a clip may take before it counts as hung: 4x the estimate plus five
 * minutes for a cold model load, never under 15 minutes. Generous on purpose:
 * killing a nearly-finished render wastes everything spent on it.
 *
 * THE ESTIMATE IS AN NVIDIA ONE. The cost curve was fitted on the lab's card,
 * so on any other card (AMD, Intel, one nobody could read) it gets three times
 * the room. MEASURED 2026-09-24 on an RX 9060 XT (16 GB, ROCm): H3 at
 * 1344x768, 124 frames, 8 steps took 1617 s against a 299 s estimate (5.4x).
 * The old 4x limit gave up at 1497 s, two minutes before the clip landed, and
 * the finished file was never filed.
 */
export function clipBudgetMs(expectedSeconds, vendor, factor = null, engine = null) {
  const slow = vendor === "nvidia" ? 1 : 3;
  const base = Math.max(900_000, (expectedSeconds * 4 * slow + 300) * 1000);
  /* Once this PC has rendered clips, its own measured factor (video-speed.js)
   * counts too: whichever allows more. */
  const measured = Number(factor) > 0 ? Math.max(base, Math.round((expectedSeconds * factor * 4 + 300) * 1000)) : base;
  /* A 16 GB NVIDIA card can spill H3's vision encoder and DiT into shared GPU
   * memory, especially with several reference images. The fitted cost curve
   * does not see that slowdown: a valid 124-frame render was abandoned after
   * 25 minutes and completed in ComfyUI later. Keep the job alive to collect
   * its output. Other engines retain their measured deadlines. */
  return engine === "h3" ? Math.max(measured, 7_200_000) : measured;
}

/**
 * THE CARD THIS PC RENDERS ON, for the clip rules measured per vendor (the
 * fresh engine and the clip deadline below): what setup saved first
 * (config.js savedCardVendor: comfyargs.js vendorOf, the card it read, else
 * the torch it installed, a "rocm" torch AMD's and a "cuda" one NVIDIA's; an
 * "xpu" torch is Intel's and a "cpu" one the CPU's), and only where the
 * settings name no card, what gpu.js reads now (nvidia-smi answers only on
 * NVIDIA; the operating system's counters name AMD and Intel). null: a card
 * nobody could tell.
 *
 * Settings alone were not enough: an NVIDIA PC whose settings.json has no
 * `gpu` and only a "cuda" torch, or nothing at all (a clone started without
 * setup, a Linux PC without nvidia-smi on its PATH), read as null, and the
 * fresh-engine rule restarted ComfyUI before every H3 and FastH3 clip there,
 * with three times the deadline. The live reading was available and unused.
 *
 * THE SETTINGS FIRST, so an AMD or Intel card reads exactly as main reads it
 * (Bucky's rule: his tests set those paths). The live reading does not know
 * which card ComfyUI renders on: an AMD rig on ROCm with a second NVIDIA card
 * answers nvidia-smi, and live-first would give it NVIDIA's 1x deadline,
 * which kills the RX 9060 XT's measured 1617 s clip as hung.
 */
export function cardVendor(live = gpuStatus(), saved = config) {
  return savedCardVendor(saved) || live?.vendor || null;
}

/** Whether an H3-family clip starts on a clean card (config.js
 *  video.freeBeforeClip, measured there): "auto" on every card this PC can
 *  name that is not NVIDIA, as main has it (AMD and Intel, where it was
 *  measured, and the CPU). Not on NVIDIA (never seen there) and not on a card
 *  nobody could read: a restart costs a warm engine, so it is not spent on a
 *  guess. That guess was the one change: main restarted a null vendor, and an
 *  NVIDIA PC whose settings named no card was restarted before every clip. */
export function clipNeedsCleanCard(engine, { mode = "auto", vendor = null } = {}) {
  if (engine !== "h3" && engine !== "fasth3") return false;
  if (mode === "always") return true;
  if (mode === "never") return false;
  return vendor != null && vendor !== "nvidia";
}

/**
 * WHAT ELSE IS ON THIS CARD that waitForQuietEngine's first two readings (a
 * song rendering, ComfyUI's own /queue) do not show: a few words naming it, or
 * null. comfy.restart() stops ComfyUI, and the queues that share this card
 * disagree in both directions, so the wait reads these too:
 *   door   the engine door's runs in flight (engineDoor.status().running): a
 *          chat reply, an agent's direct engine run, a song. It holds runs
 *          ComfyUI's queue does not show: one staged but not yet POSTed
 *          (uploads, the safety check, the model scan), and one ComfyUI
 *          finished that the door has not yet read from /history. A restart
 *          leaves both "vanished". This clip is not submitted yet, so none of
 *          them is ours.
 *   held   work made of several door runs, between two of them
 *          (engineDoor.status().held, engine/client.js hold()): a Reactive
 *          Paint look (one run per frame), the Motion look, a chat turn. Its
 *          door and queue are empty for 150 to 500 ms between two runs, and a
 *          restart there stopped the engine under the next one, which the door
 *          then refused, and the whole paint render was lost.
 *   tools  a music tool holding the card (YuE2 training and the other
 *          community tools, music/exclusive.js): its own process, which a
 *          restart does not stop, but the door refuses this clip while it runs.
 *   art    another job of the art queue on the engine. The runner renders
 *          one job at a time, so the jobs waiting BEHIND this clip are not on
 *          the engine: they start after it, on the fresh one. Counting them
 *          would switch the restart off in every batch of clips, the case it
 *          was measured for.
 *   plans  an overnight run or a music-video plan in the middle of a step
 *          that is not a picture or clip waiting in the art queue (index.js
 *          sets art.planBusy).
 */
export function otherWorkOnEngine({ doorRuns = 0, held = [], tools = null, artOther = false, plans = null } = {}) {
  const runs = Number(doorRuns) || 0;
  if (runs > 0) return `the engine door has ${runs} other run(s) in flight`;
  const holds = Array.isArray(held) ? held.filter(Boolean) : [];
  if (holds.length) return `${holds[0]} is between two of its runs on the engine`;
  if (tools) return `a music tool (${tools}) is running`;
  if (artOther) return "another job of the art queue is on the engine";
  if (plans) return `${plans} is in the middle of a step`;
  return null;
}

/**
 * THE MISSING-SPEED-UP REFUSAL, FOR EVERY DOOR (video-plain.js
 * speedupNeededAtClip, the rule POST /api/video checks before it queues): what
 * an H3 clip job needs that is not on disk, as {build, row, error}, or null.
 * Asked in #clip, the one place every clip passes through, because two doors
 * never asked: the music-video runner (mv/generate.js, the brief's count) and
 * Extend (index.js, the earlier clip's count). They loaded a LoRA that was not
 * on disk, which ComfyUI rejected minutes later (refused here on every card),
 * or, on NVIDIA and a card nobody could read, the 8-step file at 4 steps, "a
 * different model used wrongly" (config.js turboLora4), which videoPlan
 * refuses there. Read from the job exactly as the graph reads it (workflow.js
 * videoGraphH3: the engine's settings under the job's own model parts, its
 * step count, the reference path when a picture, a named audio or a RefMod
 * rides). H3 only: FastH3 has a fixed schedule and LTX loads no speed-up.
 */
export function clipSpeedupNeeded(job = {}, cfg = config, { onDisk = loraOnDisk } = {}) {
  const engine = job.engine || cfg.video.engine;
  if (engine !== "h3") return null;
  const eng = { ...cfg.video, ...cfg.video.engines.h3, ...(job.models || {}) };
  const refs = (Array.isArray(job.refImages) && job.refImages.some(Boolean))
    || (Array.isArray(job.refAudios) && job.refAudios.some((a) => a && a.name))
    || (Array.isArray(job.refMods) && job.refMods.length > 0);
  return speedupNeededAtClip(eng, { steps: job.steps ?? eng.steps, refs }, { onDisk });
}

/**
 * THE STEP COUNT A CONTINUATION RUNS (Extend: POST /api/video "extend",
 * extend_clip): the count the request names, else the clip's own, else the
 * engine's default, as {steps, note}. A continuation runs on the PLAIN path
 * (it carries no reference pictures), so a count the clip ran on the
 * reference path can need a file the plain path does not have: Keep my
 * character's default 4 on H3 + "Video references" is the ref2v 4-step, and
 * the plain path's 4 is the fl2v 4-step file, not on such a disk. Every
 * character clip on that set-up was refused, and the Clips page's Extend
 * offers no step count to change (review of the port, 2026-10-08). So a count
 * the request did NOT name, which the plain path refuses where the engine's
 * own default renders, gives way to that default, and `note` says so. A
 * count the request named stays, and is refused with its row (the route). On
 * every card: on AMD, Intel and the CPU the plain path refuses only a file
 * that is not on disk (speedupNeededAtClip), so a clip whose count still
 * renders there keeps it, as main does.
 */
export function extendSteps(b = {}, prior = null, cfg = config, { onDisk = loraOnDisk } = {}) {
  const clamp = (n) => Math.min(Math.max(n, 2), 40);
  const own = clamp(Number(cfg.video?.engines?.h3?.steps) || 20);
  const named = Number(b?.steps) || null;
  if (named) return { steps: clamp(named), note: null };
  const inherited = Number(prior?.steps) || null;
  if (!inherited) return { steps: own, note: null };
  const steps = clamp(inherited);
  const refused = (n) => clipSpeedupNeeded({ engine: "h3", steps: n }, cfg, { onDisk });
  if (steps === own || !refused(steps) || refused(own)) return { steps, note: null };
  const kept = (prior.refImages?.length || prior.refAudios?.length || prior.refMods?.length)
    ? `The clip ran ${steps} steps with reference pictures; a continuation runs without them, where ${steps} steps would need a speed-up that is not on this PC`
    : `The clip ran ${steps} steps, which would need a speed-up that is not on this PC now`;
  return { steps: own, note: `${kept}, so it runs this engine's own ${own}.` };
}

/**
 * Wait until nothing else is running on the card: no song (`musicBusy`) and
 * nothing running or pending in ComfyUI's own queue (`engineQueue`, its
 * /queue answer). True once quiet, false when `timeoutMs` passes first. A
 * queue that cannot be read counts as quiet: the engine is not answering, so
 * there is nothing in it to lose.
 *
 * `otherWork` (optional) names the rest of what is on the card, or null
 * (otherWorkOnEngine: the engine door's own runs and holds, a music tool,
 * another art job, a plan mid-step); it is asked only once the first two are
 * quiet, so a long song costs no status reads. A reading that throws counts as
 * busy: it is not the engine, and it cannot say the card is free.
 * `cancelled` (optional) ends the wait at once with false: the person pressed
 * Stop on the clip that waits (ArtRunner.stopCurrent, stopMine), and nothing
 * is restarted for it. `onBusy` hears the reason each time it changes, for
 * the log line.
 *
 * ⚠ THE FIRST TWO ARE READ AGAIN AFTER `otherWork`, and only that reading
 * says "free". otherWork is slow (engineDoor.status() reads the settings,
 * stats every stored graph, 814 ms on this rig's 3186, and asks ComfyUI
 * again), and the music queue starts a song whatever the art queue is doing:
 * a song started, or a prompt posted to ComfyUI, during that read was
 * restarted under (review of the port, 2026-10-08). The song is read last,
 * after the queue's await, so nothing asynchronous sits between it and the
 * restart that follows.
 */
export async function waitForQuietEngine({ musicBusy, engineQueue, otherWork = null, cancelled = null, onBusy = null, timeoutMs = 20 * 60_000, pollMs = 2000, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), now = Date.now } = {}) {
  const until = now() + timeoutMs;
  let said = null;
  const quick = async () => {
    let q = null;
    try { q = await engineQueue?.(); } catch { q = null; }
    const inQueue = q ? (q.queue_running || []).length + (q.queue_pending || []).length : 0;
    return musicBusy?.() ? "a song is rendering" : inQueue > 0 ? `ComfyUI has ${inQueue} job(s) running or waiting` : null;
  };
  for (;;) {
    if (cancelled?.()) return false;
    let why = await quick();
    if (!why && otherWork) {
      try { why = (await otherWork()) || null; } catch { why = "work that could not be read"; }
      if (!why) why = await quick();
    }
    if (!why && cancelled?.()) return false;
    if (!why) return true;
    if (why !== said) { said = why; try { onBusy?.(why); } catch { /* a log line is not a reason to stop */ } }
    if (now() >= until) return false;
    await sleep(pollMs);
    if (cancelled?.()) return false;
  }
}

/** This PC's measured clip speed, per engine (server/video-speed.js). */
export const videoSpeed = createVideoSpeed({ dir: config.paths?.appData });

/**
 * The methods BlockSparseAttention offers, from an /object_info answer, or
 * null when the node is not there at all. Its `selection` is a DynamicCombo
 * (ComfyUI 0.36 comfy_extras/nodes_sparse_attention.py: sol-attn, sla, vsa),
 * reported as [type, { options: [{ key, inputs }] }]; a plain combo list is
 * read too. A node whose options cannot be read counts as offering what it
 * was built with, [] meaning "present, unknown".
 */
export function sparseMethods(info) {
  const node = info?.BlockSparseAttention;
  if (!node) return null;
  const spec = node.input?.required?.selection;
  if (!Array.isArray(spec)) return [];
  if (Array.isArray(spec[0])) return spec[0].map(String);
  const opts = spec[1]?.options;
  return Array.isArray(opts) ? opts.map((o) => String(typeof o === "object" && o ? (o.key ?? o.name ?? "") : o)).filter(Boolean) : [];
}

export function graphHash(graph) {
  return createHash("sha256").update(stableJson(graph)).digest("hex").slice(0, 16);
}

async function readRenderIndex() {
  try {
    const v = JSON.parse(await readFile(RENDER_INDEX, "utf8"));
    return v && typeof v === "object" && !Array.isArray(v) ? v : {};
  } catch { return {}; }
}

/** Record that this graph produced this clip. Never fatal: an index that fails
 *  to write costs a future cache hit, and must not cost the render in hand. */
export async function noteRender(hash, clip, extra = {}) {
  try {
    const idx = await readRenderIndex();
    idx[hash] = { clip, at: Date.now(), ...extra };
    const keys = Object.keys(idx);
    if (keys.length > RENDER_INDEX_MAX) {
      keys.sort((a, b) => (idx[b].at || 0) - (idx[a].at || 0))
        .slice(RENDER_INDEX_MAX).forEach((k) => delete idx[k]);
    }
    await mkdir(CLIP_DIR, { recursive: true });
    await writeFile(RENDER_INDEX, JSON.stringify(idx), "utf8");
  } catch (err) {
    console.warn(`[art] render index not written (${err.message})`);
  }
}

/**
 * The clip this graph already produced — or null.
 *
 * The on-disk check is not belt and braces: the person may have deleted the
 * clip, and pointing a job at a file that is not there would swap one silent
 * ENOENT for another. A missing twin drops its entry, which is also what tells
 * the caller it has to render for real.
 */
export async function cachedRenderFor(hash) {
  const idx = await readRenderIndex();
  const hit = idx[hash];
  if (!hit?.clip) return null;
  try { await stat(path.join(CLIP_DIR, hit.clip)); }
  catch {
    delete idx[hash];
    await writeFile(RENDER_INDEX, JSON.stringify(idx), "utf8").catch(() => {});
    return null;
  }
  return hit;
}

/** Give the graph's save node a fresh prefix. Used only when the cache is
 *  serving a file that exists in neither place — see #clip. */
function bumpSavePrefix(graph, nonce) {
  let bumped = false;
  for (const node of Object.values(graph || {})) {
    const p = node?.inputs?.filename_prefix;
    if (typeof p === "string") {
      node.inputs.filename_prefix = `${p.replace(/__r[0-9a-z]{6}$/, "")}__r${nonce}`;
      bumped = true;
    }
  }
  return bumped;
}

/**
 * The clip the graph's SaveVideo wrote: picked by NODE, never by position.
 *
 * ⚠ NOT `outputs[0]`. On ComfyUI 0.36 LoadVideo reports the file it READ as an
 * output row of type "input", and /history keys outputs by node id, which a
 * JSON parse hands back in ascending numeric order. The enhance graph loads at
 * node 1 and saves at node 9, so the first row was the staged source: measured
 * 2026-09-23, seven RIFE jobs finished on the GPU and then died renaming
 * output/aiplay_enh_<hash>.mp4, a file that lives in the INPUT folder, while
 * the real result sat in output/clips as enh_0000N_.mp4. Restyle (load 30,
 * save 21) and a continuation or control video (load 70 or 30, save 15-29)
 * were right only because their loaders carry the larger id.
 *
 * With no row from a SaveVideo node, the first row of type "output": an
 * "input" echo or a "temp" preview is never a file in the output folder.
 */
export function savedClip(outputs, graph) {
  const saves = new Set(Object.keys(graph || {}).filter((id) => graph[id]?.class_type === "SaveVideo"));
  const written = (outputs || []).filter((o) => (o.type || "output") === "output");
  return written.find((o) => saves.has(String(o.node))) || written[0] || null;
}

/* How many pass-seeds one Ideogram job may burn before it gives up. Each one
 * is a full render, so this is a spend cap, not a confidence level — and it is
 * only ever reached on a machine whose ladder is long enough to offer three
 * DISTINCT seeds. */
const IDEO_MAX_TRIES = 3;

/**
 * How long to wait for one image before calling it dead.
 *
 * ⚠ THIS USED TO BE A FLAT 180 s, AND Z-IMAGE BASE FOUND THE HOLE. Every
 * engine before it finished a picture in seconds — 4 distilled FLUX steps, 20
 * Ideogram steps — so a constant was fine. Base is 25 steps with real
 * classifier-free guidance, which is a batch of two through a 6.15B DiT, and
 * on a machine short of free RAM the streamed weights come off the pagefile:
 * measured at 41 s with 16 GB free and STILL RUNNING AT 13 MINUTES with 3.8 GB
 * free. The flat deadline fired at three minutes, the job was marked failed,
 * and ComfyUI carried on rendering it — the app and the GPU disagreeing about
 * whether work was happening, which is the worst of the available outcomes:
 * the picture that eventually lands belongs to a job the library gave up on.
 *
 * ⚠ AND THE JOB SPACE IS BIGGER THAN ANY CONSTANT. The route clamps
 * width/height to 256..2048, steps to 60 on a checkpoint, and count to 4 — and
 * `count` batches INSIDE ONE PROMPT (see the two-SaveImage note in #render), so
 * all four pictures render under ONE deadline rather than four of them. The
 * worst job /api/image will cheerfully accept is therefore 2048² x 60 steps x
 * 4 slots x CFG on a cold SDXL checkpoint: several times 180 s on this card, so
 * the old constant did not make that job slow, it made it UNREACHABLE.
 *
 * So the cost is modelled the way the video path already models its own
 * (#clip below, which learned this exact lesson when a real user render was
 * killed with eleven minutes of GPU already spent), and every term is a factor
 * the route can actually vary:
 *
 *   PIXELS   quadratic in the side, so 2048² is 4x the work of 1024². This is
 *            the term the first version of this function missed.
 *   STEPS    linear, proven: Z-Image base measured 7.2 s at 6 steps and 23.3 s
 *            at 25, warm at 1024².
 *   COUNT    linear, because a batch samples every slot.
 *   CFG      x2 on the engines that evaluate an uncond branch (zimage-base,
 *            checkpoint). The distilled ones at cfg 1.0 never do.
 *
 * `imageCostSeconds` is the HONEST estimate — what the render should take on a
 * quiet machine. The padding lives in the deadline, on purpose, so the two can
 * be read and argued about separately.
 *
 * 0.6 s per model pass per megapixel is a little above what was measured here
 * (Z-Image base: 0.85 s/step at 1 MP with two passes = 0.42 s a pass), because
 * an estimate that only fits the fastest engine is not an estimate.
 *
 * THE MULTIPLIER IS 6, NOT THE VIDEO PATH'S 4, and the extra is bought with
 * evidence: this box runs TWO ComfyUI instances that between them held 15,749
 * of 16,376 MiB, and under that contention the same 1024² Z-Image base picture
 * went from 41 s to still-running-at-13-minutes because the streamed weights
 * came off the pagefile. A deadline that only covers a quiet machine is a
 * deadline that fires on the busy one, which is the case it exists for.
 *
 * Erring short costs a real picture; erring long costs a slow error message.
 * The 180 s floor is the old constant kept as a promise — nothing is ever given
 * less than it used to have — and with these terms nothing reaches it.
 *
 * Exported so scripts/test_workflow.mjs can pin the property that matters: the
 * deadline must cover the largest job the route accepts.
 */
const IMAGE_DEFAULT_STEPS = { "moss-image": MOSS_IMAGE_PRESET.steps, [MING_IMAGE_ENGINE]: MING_IMAGE_PRESET.steps,
  flux2: 4, zimage: 8, "zimage-base": 25, checkpoint: 28, "qwen-image-2.1": QWEN_IMAGE_PRESET.steps };
/* ⚠ IDEOGRAM'S STEP COUNT IS NOT `steps` — it comes from its PRESET.
 *
 * ideogramGraph reads `quality` and puts 20, 48 or 12 into its own scheduler;
 * the request's `steps` field never reaches that graph at all. But the route
 * still fills `steps` in for every engine, so a Quality render arrives here
 * carrying config.art.steps (4) and would be costed at a twelfth of the work
 * it is about to do. Same class of bug as costing a 2048² job as 1024²: the
 * number that reaches the deadline has to be the number the GRAPH uses. */
const IDEOGRAM_PRESET_STEPS = { quality: 48, turbo: 12, default: 20 };
/* FAST DRAFT'S CLOCK, measured on the 16 GB lab card on 2026-09-24 (the A/B
 * in lab/qwen_turbo and its switch-cost follow-up), not guessed:
 *   warm, the same prompt again     2.9 s at 1024² (3.1 s A/B median), and
 *                                   about 3.1 s per megapixel of batch: 12.1 s
 *                                   for 4 x 1344x768, 6.7 s at 1920x1088
 *   anything else with Qwen loaded  ~12 s: a new prompt pays the text encode
 *                                   (12.2 s), and a draft after a final
 *                                   re-patches the model (11.7 s, +8.8 s)
 *   Qwen not loaded                 36.7 s (the cold run)
 * and a FINAL straight after drafts pays the re-patch the other way, +2.5 s.
 * The two cannot stay loaded together with the stock loader: every switch
 * re-streams 6.9 GB and re-merges the LoRA. Grouping drafts keeps them fast.
 * Here these only size the queue's deadline (floored at 30 min for Qwen); the
 * number a person sees is Overnight's plan, web/app.js ovMediaCost, which
 * costs a draft take as a new prompt from the same figures
 * (server/qwen-draft_test.js holds the two together). */
export const QWEN_DRAFT_SECONDS = Object.freeze({
  perMegapixel: 3.1, notWarm: 9, cold: 34, perReference: 3, finalAfterDrafts: 2.5,
});

/** The render context the draft clock depends on, as ArtRunner remembers it:
 *  what the previous Qwen render was, keyed on what its text-encode cache
 *  keys on (the words, the references and the encoder). */
export function qwenRenderKey({ prompt = "", negative = "", refImages = [], refResolution = 1024, encoder = null } = {}) {
  return createHash("sha1").update(JSON.stringify([prompt, negative || "", refImages || [], refResolution ?? 1024, encoder || null])).digest("hex").slice(0, 16);
}

/** Seconds one image job should honestly take on a quiet machine.
 *  `previous` is the last Qwen render ({ draft, key }) or null when Qwen is
 *  not known to be loaded; only the Qwen engine reads it. */
export function imageCostSeconds({ engine = "flux2", steps, count = 1, width, height, quality, cfg = 1, refImages = [], refResolution = 1024, draft = false, key = null } = {}, { previous = null } = {}) {
  if (engine === "qwen-image-2.1" && draft === true) {
    const mp = Math.max((width || 1024) * (height || 1024), refImages.length ? (refResolution || 1024) ** 2 : 0) / 1048576;
    const S = QWEN_DRAFT_SECONDS;
    const warmSame = previous?.draft === true && key != null && previous.key === key;
    return S.perMegapixel * mp * Math.max(1, count) + refImages.length * S.perReference
      + (warmSame ? 0 : previous ? S.notWarm : S.cold);
  }
  if (engine === "moss-image") {
    // Scheduling allowance only, not a measured speed comparison.
    const mp = ((width || 1024) * (height || 1024)) / 1048576;
    return 120 + 4 * (steps || MOSS_IMAGE_PRESET.steps) * Math.max(1, count) * mp;
  }
  if (engine === "qwen-image-2.1") {
    // A provisional scheduling estimate, not a measured performance claim.
    // References add vision/latent processing, and cfg > 1 adds a second pass.
    const mp = Math.max((width || 1024) * (height || 1024), refImages.length ? (refResolution || 2048) ** 2 : 0) / 1048576;
    return 120 + 2 * (steps || QWEN_IMAGE_PRESET.steps) * Math.max(1, count) * mp * (cfg > 1 ? 2 : 1) + refImages.length * 45
      + (previous?.draft === true ? QWEN_DRAFT_SECONDS.finalAfterDrafts : 0);
  }
  const n = engine === "ideogram4"
    ? (IDEOGRAM_PRESET_STEPS[quality] ?? IDEOGRAM_PRESET_STEPS.default)
    : Math.max(1, Math.round(steps || IMAGE_DEFAULT_STEPS[engine] || 28));
  const slots = Math.min(Math.max(Math.round(count) || 1, 1), 4);
  /* Two model evaluations per step. zimage-base and a checkpoint run a real
   * uncond branch; Ideogram gets there differently but pays the same — its
   * DualModelGuider drives a SECOND 9B DiT (the unconditional one) alongside
   * the first, every step. The distilled engines at cfg 1.0 pay once. */
  const cfgPasses = engine === "zimage-base" || engine === "checkpoint" || engine === "ideogram4" ? 2 : 1;
  // 1024² is the unit. The route clamps both sides to 256..2048.
  const mp = ((width || config.art.size) * (height || config.art.size)) / (1024 * 1024);
  const PER_PASS_MP = 0.6;        // seconds; measured 0.42 here, rounded up
  /* Cold weight load, per engine, because the footprints are not comparable:
   * Z-Image swaps a 6.2 GB DiT (measured — turbo 21.5 s cold against 5.8 s
   * warm, so ~16 s, called 30), a checkpoint is one ~6 GB file, and Ideogram
   * loads TWO 9.3 GB DiTs plus a 6.3 GB encoder. That last figure is an
   * ESTIMATE from the file sizes, not a measurement — Ideogram's cold load has
   * not been timed on this rig — and it is deliberately the pessimistic end,
   * because being wrong here kills a live render. */
  const LOAD = { flux2: 30, zimage: 30, "zimage-base": 30, checkpoint: 45, ideogram4: 180 }[engine] ?? 45;
  return LOAD + PER_PASS_MP * n * slots * cfgPasses * mp;
}
export function imageDeadlineMs(job = {}, context = {}) {
  if (job.engine === "qwen-image-2.1" || job.engine === "moss-image" || job.engine === MING_IMAGE_ENGINE) return Math.max(1_800_000, (imageCostSeconds(job, context) * 6 + 120) * 1000);
  return Math.max(180_000, (imageCostSeconds(job, context) * 6 + 120) * 1000);
}

/**
 * Luma statistics of a PNG, no dependencies — a minimal reader for exactly what
 * SaveImage writes (8-bit, non-interlaced). Exists for one reason: Ideogram 4's
 * open weights render a trained-in "blocked by safety filter" card, and WHICH
 * seeds fall into that basin is random — the same innocent prompt renders on
 * one seed and refuses on the next. The card is near-uniform gray, so it is
 * cheap to detect and retry.
 *
 * Returns `{ variance, flat }` — `flat` being the share of sampled pixels
 * inside the best ±2 luma window, which is the signal that separates the card
 * from a dark-but-real picture. isRefusalCard() in workflow.js owns the
 * thresholds and the measurements behind them.
 *
 * ⚠ EXPORTED so scripts/harvest_ideogram_seeds.mjs can decide "pass" with the
 * SAME arithmetic the renderer uses to decide "card". It used to carry its own
 * copy sampling every 8th pixel against the app's every 4th, so a seed could
 * be harvested as passing and then have its render deleted as a card.
 */
export function pngLumaStats(buf) {
  try {
    if (buf.readUInt32BE(12) !== 0x49484452) return null;
    const width = buf.readUInt32BE(16), height = buf.readUInt32BE(20);
    const bitDepth = buf[24], colorType = buf[25], interlace = buf[28];
    if (bitDepth !== 8 || interlace !== 0) return null;
    const channels = { 0: 1, 2: 3, 4: 2, 6: 4 }[colorType];
    if (!channels) return null;
    let off = 8;
    const idat = [];
    while (off + 12 <= buf.length) {
      const len = buf.readUInt32BE(off), type = buf.toString("ascii", off + 4, off + 8);
      if (type === "IDAT") idat.push(buf.subarray(off + 8, off + 8 + len));
      if (type === "IEND") break;
      off += 12 + len;
    }
    const raw = zlib.inflateSync(Buffer.concat(idat));
    const stride = width * channels;
    const px = Buffer.alloc(stride * height);
    const paeth = (a, b, c) => {
      const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
      return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
    };
    for (let y = 0; y < height; y++) {
      const f = raw[y * (stride + 1)];
      const row = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
      const out = px.subarray(y * stride, (y + 1) * stride);
      const prev = y ? px.subarray((y - 1) * stride, y * stride) : null;
      for (let x = 0; x < stride; x++) {
        const a = x >= channels ? out[x - channels] : 0;
        const b = prev ? prev[x] : 0;
        const c = x >= channels && prev ? prev[x - channels] : 0;
        let v = row[x];
        if (f === 1) v += a; else if (f === 2) v += b;
        else if (f === 3) v += (a + b) >> 1; else if (f === 4) v += paeth(a, b, c);
        out[x] = v & 0xff;
      }
    }
    let n = 0, sum = 0, sum2 = 0;
    const hist = new Uint32Array(256);
    for (let y = 0; y < height; y += 4) for (let x = 0; x < width; x += 4) {
      const i = y * stride + x * channels;
      const l = channels >= 3 ? (px[i] * 3 + px[i + 1] * 4 + px[i + 2]) >> 3 : px[i];
      n++; sum += l; sum2 += l * l; hist[l]++;
    }
    if (!n) return null;
    const mean = sum / n;
    // The widest single shade: the best contiguous ±2 luma window. A refusal
    // card puts ~97% of its pixels in one; no real render measured goes past
    // half.
    let best = 0, bestC = 0;
    for (let c = 2; c < 254; c++) {
      let s = 0;
      for (let k = c - 2; k <= c + 2; k++) s += hist[k];
      if (s > best) { best = s; bestC = c; }
    }
    /* WHAT COLOUR that shade is. Flatness alone is not the card: a minimalist
     * poster — the exact thing Ideogram is best at — is also 96% one shade.
     * (Measured: "vintage travel poster, cream and teal" came back a flat
     * green field at 96% flat, and a flat-only rule DELETED it.) The card is
     * specifically a NEUTRAL MID-GREY, so the modal shade's chroma is what
     * separates the two. */
    let r = 0, g = 0, b = 0, m = 0;
    for (let y = 0; y < height; y += 4) for (let x = 0; x < width; x += 4) {
      const i = y * stride + x * channels;
      const R = px[i], G = channels >= 3 ? px[i + 1] : px[i], B = channels >= 3 ? px[i + 2] : px[i];
      const l = channels >= 3 ? (R * 3 + G * 4 + B) >> 3 : R;
      if (Math.abs(l - bestC) > 2) continue;
      r += R; g += G; b += B; m++;
    }
    const R = r / (m || 1), G = g / (m || 1), B = b / (m || 1);
    return {
      variance: sum2 / n - mean * mean,
      flat: best / n,
      modalLuma: bestC,
      modalChroma: Math.max(R, G, B) - Math.min(R, G, B),
    };
  } catch { return null; }
}

/** Is this PNG the model's refusal card? Reads the picture, workflow.js judges. */
export function refusalCard(buf) {
  return isRefusalCard(pngLumaStats(buf));
}

/**
 * The kinds that run a PROGRAM of their own (demucs, whisper) instead of a
 * graph on the engine. Two things follow, and both were missing (Tika's
 * report, 2026-09-24):
 *
 *  - Stop has to reach the program. Every Stop used to go to ComfyUI, which was
 *    never running these, so a separation ran on to the end after Stop and the
 *    Jobs row came straight back. The runner keeps the child on the job and
 *    kills its whole tree (server/proctree.js).
 *  - They do not wait for the engine to be ready. demucs never talks to
 *    ComfyUI, so in Music-only mode (no ComfyUI) a separation queued for ever.
 *    Music still comes first: nothing here starts while a song is running or
 *    waiting.
 *
 * "whisper" is a transcription somebody asked for (server/whisper.js, POST
 * /api/whisper): the timed-lyrics program pointed at any file. It is queued
 * here, not run beside the queue, so it never shares the card with a render.
 */
export const SUBPROCESS_KINDS = new Set(["stems", "lrc", "whisper"]);

/* A job that runs a program of its own: those kinds, and a song cover drawn
 * by fast covers (server/fastcover.js), which stays kind "cover" everywhere a
 * cover is looked for but runs Supra2-IMG on the processor, not on the engine. */
export const ownProgram = (job) => SUBPROCESS_KINDS.has(job?.kind) || job?.fast === true;

/** What a job the person stopped reads, in the Jobs list and to its waiters.
 *  Non-null on purpose: art-wait.js and index.js standing() read a job with an
 *  error as not-a-success, and a stopped job is not one. */
export const STOPPED_ERROR = "Stopped before it finished (you pressed Stop).";

/** A failure a separation meets when this python's PyTorch has no kernels for
 *  the card (an RTX 50 under a CUDA 12.6-or-older build prints both lines). */
const CUDA_ARCH_RE = /no kernel image is available|is not compatible with the current PyTorch installation|CUDA error: invalid device function/i;

export class ArtRunner extends EventEmitter {
  /**
   * @param {import("./comfy.js").ComfySupervisor} comfy
   * @param {import("./jobs.js").JobRunner} jobs   consulted for idleness only
   */
  /**
   * `spawnPython(python, args, opts)` replaces the spawn of the stems and
   * timed-lyrics interpreters when given. Tests pass a fake python (a Node
   * script) through it; nothing else does.
   */
  constructor(comfy, jobs, { qwenStatus = qwenImageStatus, mossStatus = mossImageStatus, spawnPython = null, videoControl = null } = {}) {
    super();
    this.comfy = comfy;
    this.jobs = jobs;
    this.qwenStatus = qwenStatus;
    this.mossStatus = mossStatus;
    this.videoControl = videoControl;
    this.spawnPython = typeof spawnPython === "function" ? spawnPython : null;
    this.queue = [];
    this.current = null;
    this.done = [];
    this.lastError = null;
    this.lastRefusal = null;
    /* The job a refusal was about, when there is one: a second separation of a
     * song already being separated is refused, and the caller joins this. */
    this.lastRefusalJob = null;
    /* Set for this session when a separation met a card its PyTorch cannot run
     * (see CUDA_ARCH_RE): { python, epoch, why }. Later separations go straight
     * to the processor instead of failing first, but ONLY in that python and
     * only until the stems python may have changed (stemsPythonEpoch(): a
     * setup finishing, or a new choice in Settings). A venv rebuilt in place
     * with a PyTorch that runs on the card must not stay on the processor for
     * the rest of the session. Not saved; the "stems" setup saves `stems.device`. */
    this.stemsOnCpu = null;
    this.enabled = config.art.enabled;
    this.paused = false;
    this.#timer = null;
    /* (job) => words naming a plan mid-step, or null: the plans the
     * fresh-engine restart waits for (otherWorkOnEngine). index.js sets it;
     * this file knows nothing about the plan runners. */
    this.planBusy = null;

    /* Post-processing gets its OWN websocket and client id.
     *
     * ComfyUI addresses progress to the client that submitted the prompt, and
     * these jobs were submitted with none — so a 40-second clip render reported
     * nothing at all while the music queue, which does have one, showed a
     * per-step bar. Sharing the job runner's connection would not work either:
     * its handler drops every message when no MUSIC job is current. */
    this.clientId = randomUUID();
    this.progress = 0;
    this.startedAt = null;
    this.#ws = null;

    /* ⚠ THE PORT MOVES NOW. It is reserved fresh at every engine start, so a
     * crash-restart or a tier change leaves this socket pointed at a number
     * that is either nobody's or — worse — somebody else's. Drop it and let
     * #connect() make a new one against the new port; progress is optional, so
     * a missed reconnection costs a progress bar and never a render. */
    engineDoor.on("rebound", () => {
      try { this.#ws?.close(); } catch { /* already gone */ }
      this.#ws = null;
      /* A restarted engine may be a different ComfyUI (an update, another
       * launch flag), so what it offers is asked again, not remembered. */
      this.#ckOffered = undefined;
      this.#sparseOffered = undefined;
      this.#cacheOffered = undefined;
      this.#lastQwen = null;
    });
  }

  /** otherWorkOnEngine, read now: the engine door's own runs and holds, a
   *  music tool, another art job, a plan mid-step (waitForQuietEngine asks it
   *  before a restart). A status that cannot be read throws, and the wait
   *  counts that as busy: the holds are read there, so a failed read must not
   *  say "free". */
  async #otherWork(job) {
    const live = await engineDoor.status();
    let plans = null;
    try { plans = typeof this.planBusy === "function" ? this.planBusy(job) : null; } catch { plans = "a plan that could not be read"; }
    return otherWorkOnEngine({
      doorRuns: Array.isArray(live?.running) ? live.running.length : 0,
      held: Array.isArray(live?.held) ? live.held : [],
      tools: externalMusicWork.owner?.label || null,
      artOther: !!(this.current && this.current !== job),
      plans,
    });
  }

  #ws;

  /* THE LAST QWEN RENDER, { draft, key }, or null when Qwen is not known to be
   * loaded (nothing yet, a music model came back, another engine or a clip
   * ran, the engine restarted). Fast draft's estimate reads it: ~3 s only
   * straight after a draft of the same words, ~12 s otherwise, and a final
   * after drafts pays +2.5 s (imageCostSeconds, QWEN_DRAFT_SECONDS). */
  #lastQwen = null;
  /** For tests and the status reader: what the next Qwen render follows. */
  get lastQwen() { return this.#lastQwen; }

  /* undefined = not asked this boot; true/false = the engine's own answer. */
  #ckOffered;
  /* The same for BlockSparseAttention's methods: undefined = not asked, null =
   * no node, [] = a node whose options could not be read, else the list. */
  #sparseOffered;

  /* Files refused under the minors rule, remembered briefly so a caller that
   * starts waiting AFTER request() returned (MV's awaitArt) still hears the
   * refusal instead of waiting twenty minutes for an event already gone. */
  #refused = new Map();
  #builtInVideo = new WeakSet();

  /** The refusal for a file this runner just refused under the minors rule,
   *  or null. */
  refusalFor(file) {
    return this.#refused.get(file) || null;
  }

  /**
   * The words a job will be rendered from, derived exactly the way #render,
   * #clip and #restyle derive them. Null for kinds that make no picture
   * (stems, timed lyrics, sound effects, enhancement): those are not checked.
   */
  #renderedWords(job) {
    if (job.kind === "video") return job.prompt || videoPrompt({ caption: job.caption, title: job.title, seed: job.seed });
    if (job.kind === "restyle") return job.prompt || "";
    if (job.kind === "cover" || !job.kind) {
      return String(job.file).startsWith("image:")
        ? (job.prompt || "")
        : coverPrompt({ caption: job.caption, title: job.title, seed: job.seed, lyrics: job.lyrics });
    }
    return null;
  }

  /**
   * Which attention an H3 graph should carry: "ck" or null (no node).
   *
   * THREE CONDITIONS, AND THE ORDER IS THE POINT.
   *  1. An EXPLICIT attention choice in the launcher's Advanced settings wins.
   *     Somebody who picked PyTorch there — to debug, or because a model
   *     misbehaved — asked for it, and a per-graph node would overrule them
   *     without a word. Only "no choice" or "Comfy Kitchen" lets CK through.
   *     The AMD/Intel fix's own PyTorch value is not a choice (comfyargs.js
   *     chosenAttention): the launcher shows it and a Save stores it. The
   *     vendor here is the one the LAUNCH judged the fix with (comfy.js reads
   *     the same saved settings, where a "cuda" torch now reads as NVIDIA),
   *     not the live card: the question is whether the fix laid PyTorch on
   *     this engine. On NVIDIA both readings give the same answer, since the
   *     fix is off there either way.
   *  2. config.video.engines.h3.attention says "ck" (see the measurement there).
   *  3. The RUNNING engine offers the option. ModelAttentionBackend lists
   *     "comfy kitchen attention" only when comfy_kitchen int8 is available, and
   *     a value its COMBO does not list fails the WHOLE prompt at validation —
   *     so on a card without the kernel, asking would not be slower, it would
   *     be a render that never starts. Asked once per engine boot; a probe that
   *     fails is "not offered", never an exception.
   */
  async h3Attention() {
    const chosen = chosenAttention(config.comfy?.options?.attention,
      { fix: config.comfy?.amdFix, vendor: vendorOf(config.gpu, config.torchBackend) });
    if (chosen && chosen !== "--use-ck-attention") return null;
    if ((config.video.engines.h3?.attention ?? "ck") !== "ck") return null;
    return (await this.#kitchenOffered()) ? "ck" : null;
  }

  /** Condition 3 on its own: whether the RUNNING engine's ModelAttentionBackend
   *  lists "comfy kitchen attention". Asked once per engine boot (the rebound
   *  handler forgets it); a probe that fails is "not offered", never a throw. */
  async #kitchenOffered() {
    if (this.#ckOffered === undefined) {
      try {
        const info = await engineDoor.objectInfo("ModelAttentionBackend");
        this.#ckOffered = attentionOptions(info).includes("comfy kitchen attention");
      } catch { this.#ckOffered = false; }
    }
    return this.#ckOffered;
  }

  /** The attention a video graph carries, for any engine. LTX: none (null).
   *  H3: h3Attention(), "ck" or null.
   *
   *  An engine with its own picker (config `sparseAttention`, FastH3) gets the
   *  backend the person PICKED, written into the graph: "ck" or "pytorch", never
   *  null. Leaving the node out would hand the dense part of the schedule to
   *  whatever the launcher started ComfyUI with (Sage, CK int8 or PyTorch), so a
   *  "PyTorch" pick ran under Sage and a "Kitchen" pick ran PyTorch, with nothing
   *  on screen saying so. H3's launcher veto is H3's rule for having NO per-render
   *  choice, so it does not apply here; the engine-offers probe still does, and a
   *  Kitchen pick the engine does not offer becomes an explicit PyTorch node,
   *  which is what ComfyUI would fall back to anyway. */
  async videoAttention(job) {
    const name = job.engine || config.video.engine;
    if (name === "ltx") return null;
    /* A signed standalone peer job names its backend. The receiver preflights
     * CK support before queueing, so an unavailable backend is never silently
     * substituted after the lender consents to the exact job. */
    if (name === "h3" && job.attention === "pytorch") return "pytorch";
    if (name === "h3" && (job.attention === "ck" || job.attention === "kitchen")) return (await this.#kitchenOffered()) ? "ck" : "pytorch";
    const eng = config.video.engines[name];
    if (eng?.sparseAttention) {
      const want = job.attention ?? eng.attention;
      if (want !== "kitchen" && want !== "ck") return "pytorch";
      return (await this.#kitchenOffered()) ? "ck" : "pytorch";
    }
    return this.h3Attention();
  }

  /**
   * H3's sparse attention for one render: "sol-attn" or "off" (FastH3 and LTX:
   * undefined, the graph decides; FastH3 always runs its own VSA).
   *
   * The person's per-render choice, else the saved one (config `sparse`), and
   * sol-attn only where the RUNNING engine has the node and the mode: a node
   * type or a DynamicCombo key the engine does not have fails the whole prompt
   * at validation, so asking would be a render that never starts. The node
   * itself runs dense on a card without the sol_attn kernel. Asked once per
   * engine boot, and only for a render whose graph would carry it (the Fast
   * setting's plain path, workflow.js h3SparseFor): a Standard, Best,
   * reference, continuation or video-to-video render never takes it, so it
   * neither asks nor gets a note. Where the graph would have carried it and
   * the engine cannot, the job says so (`sparseNote`, the clip's metadata).
   */
  async videoSparse(job) {
    const name = job.engine || config.video.engine;
    if (name !== "h3") return undefined;
    const want = job.sparse ?? config.video.engines.h3?.sparse ?? "off";
    if (want !== "sol-attn") return "off";
    const eng = { ...config.video, ...config.video.engines.h3, ...(job.models || {}) };
    const refs = (Array.isArray(job.refImages) && job.refImages.some(Boolean))
      || (Array.isArray(job.refAudios) && job.refAudios.some((a) => a && a.name));
    const would = h3SparseFor(eng, { steps: job.steps ?? eng.steps, refs, sparse: want,
      continuation: !!job.continueFrom?.file, control: !!(job.controlVideo && job.controlPatch) });
    if (!would) return "off";
    if (this.#sparseOffered === undefined) {
      try { this.#sparseOffered = sparseMethods(await engineDoor.objectInfo("BlockSparseAttention")); }
      catch { this.#sparseOffered = null; }
    }
    const m = this.#sparseOffered;
    const ok = Array.isArray(m) && (m.length === 0 || m.includes("sol-attn"));
    if (!ok) job.sparseNote = "This clip ran dense attention: the Fast setting's sparse attention (sol-attn) needs "
      + "ComfyUI's BlockSparseAttention in sol-attn mode, which this engine does not have (0.36 or newer has it).";
    return ok ? "sol-attn" : "off";
  }

  /**
   * H3's block cache for this job (h3tier.js H3_BLOCK_CACHE): true only when
   * video_settings block_cache is on, the render would carry it (plain path,
   * no sparse attention: workflow.js h3BlockCacheFor) and the engine has the
   * custom node. Where it would and cannot, the job says so (blockCacheNote).
   */
  async videoBlockCache(job) {
    if (job.blockCache === false) return false;
    const name = job.engine || config.video.engine;
    const eng = { ...config.video, ...(config.video.engines[name] || {}), ...(job.models || {}) };
    if (eng.blockCache !== true) return false;
    /* The same answer the graph gets for sparse attention (asked, not guessed). */
    const sparse = await this.videoSparse(job);
    const refs = (Array.isArray(job.refImages) && job.refImages.some(Boolean))
      || (Array.isArray(job.refAudios) && job.refAudios.some((a) => a && a.name));
    const sparseCfg = h3SparseFor(eng, { steps: job.steps ?? eng.steps, refs, sparse,
      continuation: !!job.continueFrom?.file, control: !!(job.controlVideo && job.controlPatch) });
    if (!h3BlockCacheFor(eng, { blockCache: true, refs, continuation: !!job.continueFrom?.file,
      control: !!(job.controlVideo && job.controlPatch), sparse: sparseCfg })) return false;
    /* Asked again after every engine start, not only when the port moved: a
     * start with the switch off takes Studio's copy out (comfy_nodes.js), and
     * a pinned port (AIPLAY_COMFY_PORT) restarts on the same number, where no
     * "rebound" comes. A remembered yes would then name a node the engine no
     * longer has, and ComfyUI refuses the whole clip. */
    if (this.#cacheEpoch !== deployEpoch()) { this.#cacheOffered = undefined; this.#cacheEpoch = deployEpoch(); }
    if (this.#cacheOffered === undefined) {
      try { this.#cacheOffered = !!(await engineDoor.objectInfo(eng.blockCacheRecipe.node))?.[eng.blockCacheRecipe.node]; }
      catch { this.#cacheOffered = false; }
    }
    /* Studio copies the node into custom_nodes only at an engine start with
     * the switch on (comfy_nodes.js), and ComfyUI reads custom_nodes only as
     * it starts: switched on while the engine ran, it arrives at the next start. */
    if (!this.#cacheOffered) job.blockCacheNote = "This clip ran without the block cache: it needs the MiniMax H3 Block Cache (T8) "
      + "custom node in ComfyUI, which this engine does not have. Studio copies the node in when the engine starts with "
      + "Block cache on, so if you switched it on while the engine was running, restart Studio to use it.";
    return this.#cacheOffered;
  }
  #cacheOffered;

  /**
   * QUICK DRAFT for this job (h3tier.js H3_DRAFT): false when the job did not
   * ask, else {adapter, sparse} for the graph. The engine is asked first: the
   * three ComfyUI-piFlow nodes must be there and its adapter list must hold
   * the file, named the way the engine names it (a subfolder's separator is
   * the engine's). Where it cannot run the job FAILS with the reason; a draft
   * never turns into another kind of render by itself. `sparse` is false
   * where the engine has no spark-attn, and the draft then runs dense.
   */
  async videoDraft(job) {
    if (job.draft !== true) return false;
    const eng = { ...config.video, ...config.video.engines.h3 };
    const r = eng.draftRecipe;
    const fail = (message) => { job.preflightFailed = true; job.errorReason = "draft"; throw new Error(message); };
    if ((job.engine || config.video.engine) !== "h3" || !r || !eng.draftAdapter)
      fail("Quick draft cannot run: it needs MiniMax H3 on an NVIDIA card and the pi-H3 2-step adapter in a loras folder.");
    let info = null;
    try {
      const got = await Promise.all(Object.values(r.nodes).map((n) => engineDoor.objectInfo(n)));
      info = Object.assign({}, ...got);
    } catch { /* an engine that cannot answer has no draft */ }
    const ask = async () => {
      try { return Object.assign({}, ...(await Promise.all(Object.values(r.nodes).map((n) => engineDoor.objectInfo(n))))); }
      catch { return null; }
    };
    let missing = Object.values(r.nodes).filter((n) => !info?.[n]);
    /* The nodes are Studio's bundled copy (comfy_nodes.js TREE_NODES), copied in
     * at an engine start with the adapter on disk, and ComfyUI reads
     * custom_nodes only as it starts. An adapter downloaded while the engine
     * ran therefore needs one fresh start, which is asked for here, once per
     * deploy, instead of failing the first draft. */
    if (missing.length && this.#draftRestartEpoch !== deployEpoch() && typeof this.comfy?.restart === "function") {
      console.log("  [art] quick draft: the engine lacks its nodes; restarting it once to load them");
      await this.comfy.restart().catch((e) => console.error(`  [art] engine restart failed: ${e.message}`));
      this.#draftRestartEpoch = deployEpoch();
      this.#sparseOffered = undefined;
      info = await ask();
      missing = Object.values(r.nodes).filter((n) => !info?.[n]);
    }
    if (missing.length)
      fail("Quick draft cannot run: this engine did not load the ComfyUI-piFlow nodes (" + missing.join(", ")
        + "). They need ComfyUI " + (r.minComfy || "0.45") + " or newer; update ComfyUI, or pick Fast.");
    const spec = info[r.nodes.adapter]?.input?.required?.adapter_name;
    const listed = Array.isArray(spec?.[0]) ? spec[0] : Array.isArray(spec?.[1]?.options) ? spec[1].options : [];
    const leaf = (v) => String(v || "").split(/[\\/]/).pop().toLowerCase();
    const adapter = listed.map(String).find((n) => leaf(n) === leaf(eng.draftAdapter));
    if (!adapter) fail("Quick draft cannot run: the engine does not list the pi-H3 adapter (" + leaf(eng.draftAdapter)
      + "). Put it in a loras folder the engine loads from.");
    if (this.#sparseOffered === undefined) {
      try { this.#sparseOffered = sparseMethods(await engineDoor.objectInfo("BlockSparseAttention")); }
      catch { this.#sparseOffered = null; }
    }
    const m = this.#sparseOffered;
    return { adapter, sparse: Array.isArray(m) && m.includes(r.sparse.method) };
  }
  #cacheEpoch;
  #draftRestartEpoch;

  /** Idempotent, lazy, and never fatal — progress is a nicety, not the work. */
  #connect() {
    if (this.#ws && this.#ws.readyState <= 1) return;
    try {
      const ws = engineDoor.socket(this.clientId);
      ws.on("message", (raw, isBinary) => {
        if (isBinary || !this.current) return;
        let msg; try { msg = JSON.parse(raw.toString()); } catch { return; }
        const { type, data = {} } = msg;
        if (type !== "progress" && type !== "progress_state") return;
        const value = data.value ?? Object.values(data.nodes || {})[0]?.value;
        const max = data.max ?? Object.values(data.nodes || {})[0]?.max ?? 1;
        /* ⚠ IGNORE SINGLE-STEP NODES.
         *
         * ComfyUI emits progress for every node, and the loaders and encoders
         * report 1/1 the instant they finish — so the bar shot to 100%, sat
         * there through the whole model load, then dropped back to 12% when the
         * sampler finally started. Only a node with more than one step is
         * reporting work you can actually watch. */
        if (typeof value === "number" && max > 1) {
          this.progress = Math.max(0, Math.min(1, value / max));
          this.emit("update");
        }
      });
      ws.on("error", () => {});
      ws.on("close", () => { this.#ws = null; });
      this.#ws = ws;
    } catch { /* progress is optional */ }
  }

  #timer;

  /** True when nothing musical is running or waiting. */
  get idle() {
    return this.comfy.ready && !this.jobs.current && this.jobs.queue.length === 0;
  }

  /* STOP EVERYTHING, which until now could not be done at all.
   *
   * /api/cancel has always cancelled the SONG job. Art — every image, cover,
   * board, clip and restyle — had no cancel of any kind, so a 28-minute H3 clip
   * queued by mistake had to be waited out, and a queue of fifty boards could
   * only be drained by restarting the server.
   *
   * Two halves and both are needed: clearing OUR queue stops what has not been
   * submitted, and interrupting ComfyUI stops what has. Clearing Comfy's own
   * queue catches anything it accepted but has not started. The running job's
   * awaiter then fails the same way it would for any render that dies, which is
   * a path this code already handles.
   */
  /* DROP ONE QUEUED JOB, leaving everything else alone.
   *
   * stopAll() is a sledgehammer — it clears the whole queue and interrupts the
   * render. There was nothing between that and waiting: a single mistyped job
   * behind forty good ones could only be dealt with by throwing away all
   * forty-one. Keyed on `file`, which is the id every job already carries and
   * the only handle the UI has.
   *
   * The RUNNING job is deliberately not droppable here — stopping a render in
   * flight is a different operation with a different cost, and quietly doing
   * it because a row looked the same would be a nasty surprise. stopCurrent()
   * below is the explicit version. */
  drop(file) {
    const before = this.queue.length;
    const refmods = this.queue.filter((j) => j.file === file && j.kind === "refmod");
    this.queue = this.queue.filter((j) => j.file !== file);
    const removed = before - this.queue.length;
    /* A cache's filename is reserved until a terminal event. Dropping its
     * waiting job must release that reservation just like queued Stop does. */
    for (const j of refmods) {
      j.cancelled = true;
      j.error = STOPPED_ERROR;
      try { this.emit("failed", { file: j.file, kind: j.kind, owner: j.owner || null,
        error: STOPPED_ERROR, runId: null, cancelled: true }); }
      catch { /* a listener's fault must not prevent the remaining drops */ }
    }
    if (removed) this.emit("update");
    return { removed, running: this.current?.file === file };
  }

  /* STOP WHAT IS RENDERING, and leave the queue to carry on.
   *
   * The counterpart to drop(): kill the one job in flight without discarding
   * the work queued behind it. Interrupting ComfyUI is the whole mechanism —
   * the job's own awaiter then fails down the same path any dead render takes,
   * and the runner picks up the next item by itself. */
  /* A job that runs a program of its own (SUBPROCESS_KINDS) is stopped by
   * killing that program's whole tree: ComfyUI never had it, so interrupting
   * the engine did nothing and the Jobs row came straight back (Tika's report).
   *
   *   → { stopped: title|null, kind, queued, killed, stopping }
   * `killed` is true when the tree is gone before the reply; `stopping` is true
   * while the program has not yet closed (the row then reads "stopping…"). */
  async stopCurrent() {
    const job = this.current;
    const none = { stopped: null, kind: null, queued: this.queue.length, killed: false, stopping: false };
    if (!job) return none;
    try {
      if (ownProgram(job)) {
        const r = await this.#stopChild(job);
        return { stopped: job.title || null, kind: job.kind || null, queued: this.queue.length, killed: r.killed, stopping: r.stopping };
      }
      /* A CLIP WAITING FOR A QUIET ENGINE (#clip, waitForQuietEngine) is not
       * on the engine: whatever runs there is somebody else's work, the very
       * work it waits for. So it is only marked, its wait ends and it throws
       * the Stop sentence, and the engine is not touched. An untargeted
       * interrupt here killed that other work, and the clip, never marked,
       * then found the engine quiet and rendered anyway. */
      if (job.waitingForQuiet || job.controlCpu) {
        job.cancelled = true; job.stopping = true; this.emit("update");
        return { stopped: job.title || null, kind: job.kind || null, queued: this.queue.length, killed: false, stopping: true };
      }
      // A RefMod timeout has left the door's live ledger, but its writer can
      // still be running. Stop that exact prompt, never an unrelated render.
      if (job.kind === "refmod" && job.refModPromptId) {
        const stop = await engineDoor.cancelRun({ runId: job.runId, promptId: job.refModPromptId }).catch(() => ({ stopped: false }));
        if (stop.stopped === true && this.current === job) {
          job.cancelled = true; job.stopping = true; this.emit("update");
        }
        return { stopped: job.title || null, kind: job.kind, queued: this.queue.length,
          killed: false, stopping: this.current === job && !!job.stopping };
      }
      /* AN ENGINE RENDER: cancelled BY RUN ID, and only a run of this queue's
       * own (its `via` starts with "art."; the queue renders one job at a time,
       * so that is this job's render, or an orphan of an earlier one nobody
       * waits on). Only a cancel the door confirms marks the job stopped: an
       * untargeted /interrupt answers {stopped:true} whatever ComfyUI was
       * running, and a job marked "stopping" on that word could render on to
       * the end with its Stop button disabled, then have a real failure
       * reported as the Stop sentence (review, 2026-09-24). */
      const live = await engineDoor.status().catch(() => ({ running: [] }));
      const mine = (live?.running || []).filter((r) => String(r.via || "").startsWith("art."));
      if (mine.length) {
        const stops = await Promise.all(mine.map((r) => engineDoor.cancelRun({ runId: r.runId }).catch(() => ({ stopped: false }))));
        if (stops.some((s) => s?.stopped === true) && this.current === job) {
          job.cancelled = true; job.stopping = true; this.emit("update");
        }
      } else {
        if (job.videoControl) {
          job.cancelled = true; job.stopping = true; this.emit("update");
          return { stopped: job.title || null, kind: job.kind || null, queued: this.queue.length, killed: false, stopping: true };
        }
        /* Not on the engine yet (a preflight, a model load), or a door that
         * keeps no record: the old way, an interrupt, and the job is NOT
         * marked. Never throws: Comfy already being gone is a perfectly good
         * outcome for "stop it", and the job's awaiter then fails down the same
         * path any dead render takes. */
        await engineDoor.interrupt();
      }
      return { stopped: job.title || null, kind: job.kind || null, queued: this.queue.length,
        killed: false, stopping: this.current === job && !!job.stopping };
    } catch {
      return { ...none, stopped: job.title || null, kind: job.kind || null };
    }
  }

  /**
   * STOP WHAT IS MINE: every queued art job, then the running one. The Stop
   * button's half for art (/api/cancel), moved here from index.js, which used
   * to reach into this queue itself and could not reach a program at all.
   *
   *   - queued jobs are dropped (they were never sent anywhere);
   *   - a running program (stems, timed lyrics) has its tree killed;
   *   - an engine render is cancelled through the door, BY RUN ID, and only a
   *     run whose `via` starts with "art." — a chat turn or a gate render
   *     queued beside it is somebody else's work and keeps its place (the
   *     reason /api/cancel never calls stopAll(), measured 2026-09-05).
   *
   *   → { dropped, wasRunning, kind, killed, stopping, interrupted, engineCancelled }
   * Never throws: a Stop button must not fail because a status read did.
   */
  async stopMine() {
    const out = { dropped: 0, wasRunning: null, kind: null, killed: false, stopping: false, interrupted: false, engineCancelled: 0 };
    try {
      const queued = this.queue;
      this.queue = [];
      /* Each dropped job is SAID to have stopped, the way a stopped running job
       * is: a waiter polling for it reads "stopped", and a listener (an
       * Overnight row, an image or clip waiter, ensureStem) ends at once
       * instead of waiting out its own deadline. They were never started, so
       * they join no history row. */
      for (const j of queued) {
        j.cancelled = true;
        j.error = STOPPED_ERROR;
        try { this.emit("failed", { file: j.file, kind: j.kind, owner: j.owner || null, error: STOPPED_ERROR, runId: null, cancelled: true }); }
        catch { /* a listener's fault must not keep the rest of the Stop from happening */ }
      }
      out.dropped = queued.length;
      if (queued.length) this.emit("update");
      const job = this.current;
      out.wasRunning = job?.title || null;
      out.kind = job?.kind || null;
      if (job && ownProgram(job)) {
        const r = await this.#stopChild(job);
        out.killed = r.killed;
        out.stopping = r.stopping;
      }
      /* A clip still waiting for a quiet engine has no run to cancel: it is
       * marked, and its wait ends with the Stop sentence (stopCurrent). */
      if (job?.waitingForQuiet || job?.controlCpu) {
        job.cancelled = true; job.stopping = true; out.stopping = true;
        this.emit("update");
      }
      /* The door's own record of who is running what. An orphaned render (its
       * waiter gave up) is still ours, so this is asked whatever is current. */
      const live = await engineDoor.status().catch(() => ({ running: [] }));
      const mine = (live?.running || []).filter((r) => String(r.via || "").startsWith("art."));
      const targets = mine.map((r) => ({ runId: r.runId }));
      if (job?.kind === "refmod" && job.refModPromptId && !mine.some((r) => r.runId === job.runId))
        targets.push({ runId: job.runId, promptId: job.refModPromptId });
      const stops = await Promise.all(targets.map((target) => engineDoor.cancelRun(target).catch(() => ({ stopped: false }))));
      out.engineCancelled = stops.filter((s) => s?.stopped === true).length;
      out.interrupted = out.engineCancelled > 0;
      if (out.interrupted && job && !ownProgram(job) && this.current === job) {
        job.cancelled = true; job.stopping = true; out.stopping = true;
        this.emit("update");
      }
    } catch { /* what was done is reported; the rest is not a reason to fail the button */ }
    return out;
  }

  /** The running job, or a waiting one, with this file and kind; else null.
   *  A running job that is being stopped does not count: it is going. */
  findJob(file, kind) {
    const c = this.current;
    if (c && c.file === file && c.kind === kind && !c.cancelled) return c;
    return this.queue.find((j) => j.file === file && j.kind === kind) || null;
  }

  /* Kill a running program's tree and wait a moment for it to close.
   * → { killed, stopping }. A job that has not started its program yet is
   * only marked: #runChild and the lyrics launcher refuse to start it. */
  async #stopChild(job) {
    job.cancelled = true;
    const child = job.child;
    if (!child) { this.emit("update"); return { killed: false, stopping: false }; }
    job.stopping = true;
    this.emit("update");
    const closed = new Promise((resolve) => {
      if (job.child !== child) return resolve();
      child.once("close", () => resolve());
    });
    const killed = await killProcessTree(child).catch(() => false);
    await Promise.race([closed, new Promise((r) => setTimeout(r, 1500))]);
    const stopping = job.child === child;
    return { killed: killed || !stopping, stopping };
  }

  /* Keep the program on its job, and let go of it when it closes. A Stop that
   * arrived while it was being started is carried out at once. */
  #adopt(job, proc) {
    job.child = proc;
    const gone = () => {
      if (job.child === proc) job.child = null;
      if (job.stopping) { job.stopping = false; this.emit("update"); }
    };
    proc.once?.("close", gone);
    proc.once?.("error", () => { if (proc.pid === undefined) gone(); });
    if (job.cancelled) killProcessTree(proc).catch(() => {});
    return proc;
  }

  /**
   * Run one program to its end: { code, signal, stderr, stdout, spawnError }.
   * Resolves on 'close' (its output is complete), or 3 s after 'exit' when a
   * grandchild holds the pipes open, or at once when it could not start.
   * `onOutput(text)` sees stderr and stdout as they come.
   */
  #runChild(job, start, { onOutput = null } = {}) {
    return new Promise((resolve) => {
      const r = { code: null, signal: null, stderr: "", stdout: "", spawnError: null };
      let settled = false, grace = null;
      const finish = () => { if (!settled) { settled = true; clearTimeout(grace); resolve(r); } };
      if (job.cancelled) {
        r.spawnError = Object.assign(new Error("stopped before it started"), { code: "STOPPED" });
        return finish();
      }
      let proc;
      try { proc = start(); } catch (e) { r.spawnError = e; return finish(); }
      this.#adopt(job, proc);
      const take = (key, cap) => (d) => {
        const s = String(d);
        r[key] = (r[key] + s).slice(-cap);
        if (onOutput) { try { onOutput(s, key); } catch { /* a meter never fails the run */ } }
      };
      proc.stderr?.setEncoding?.("utf8");
      proc.stdout?.setEncoding?.("utf8");
      proc.stderr?.on("data", take("stderr", 64_000));
      /* Read stdout too: demucs prints its "bag of N models" line there, and a
       * pipe nobody reads fills and stalls the program. */
      proc.stdout?.on("data", take("stdout", 16_000));
      proc.on("error", (e) => { r.spawnError = e; if (proc.pid === undefined) finish(); });
      proc.on("exit", (code, signal) => { r.code = code; r.signal = signal; grace = setTimeout(finish, 3000); });
      proc.on("close", (code, signal) => { if (r.code === null && r.signal === null) { r.code = code; r.signal = signal; } finish(); });
    });
  }

  async stopAll() {
    const dropped = this.queue.length;
    const wasRunning = this.current?.title || null;
    this.queue = [];
    /* A running program of its own (demucs, whisper) is not on the engine, so
     * the interrupt below never reached it: Battery Safe said "stopped" while
     * a separation kept the card busy. Its tree is killed too; what this
     * method returns is unchanged. */
    const cur = this.current;
    if (cur && ownProgram(cur)) await this.#stopChild(cur).catch(() => {});
    /* A CLIP WAITING FOR A QUIET ENGINE is marked too, as stopCurrent and
     * stopMine mark it. It is not on the engine, so the interrupt below never
     * reached it: it interrupted the work the clip waited for, cleared
     * ComfyUI's queue, and the clip, never marked, then read the card as
     * quiet, restarted the engine and rendered a whole H3 clip, on battery
     * when Battery Safe pressed this (review of the port, 2026-10-08). On
     * every card (the wait runs where the fresh engine does). */
    if (cur?.waitingForQuiet) { cur.cancelled = true; cur.stopping = true; this.emit("update"); }
    /* Two halves and both are needed: clearing OUR queue (above) stops what has
     * not been submitted, interrupting stops what is rendering, and clearing
     * ComfyUI's own queue catches what it accepted but has not started. */
    const stop = await engineDoor.interrupt();
    const cleared = await engineDoor.clearQueue();
    /* Comfy already down still counts as "the queue is cleared", which is most
     * of it — but say which half actually happened rather than reporting the
     * optimistic version of both. */
    const interrupted = stop.stopped === true && !cleared.error;
    return { dropped, interrupted, wasRunning, engineDropped: cleared.dropped ?? null };
  }

  status() {
    return {
      art: {
        enabled: this.enabled,
        paused: this.paused,
        queued: this.queue.length,
        /* "Every row below carries its job's `id`", SAID rather than inferred.
         * A waiter that guessed it from the rows present read an empty queue
         * and an empty history (a Studio just restarted) as a server without
         * ids, and reported a job that no longer existed as a success at once.
         * server/art-wait.js keys on this flag and nothing else. */
        jobIds: true,
        // Offline engine work remains queued, with an explicit reason. Once
        // ready, Qwen's file/node preflight either dispatches or records a
        // normal failed-job event; an unavailable model is never substituted.
        /* Only a job that needs the engine waits for it: stems and timed
         * lyrics run their own program and start without it. */
        deferred: this.queue.length > 0 && !this.current && !this.paused && !this.comfy.ready
          && this.queue.some((j) => !ownProgram(j))
          ? { reason: "engine", message: "Waiting for the image engine to start; model readiness has not been verified." }
          : null,
        // `kind` is reported so the UI can name the stage that is actually
        // running. Without it the status line said "Drawing a cover for X"
        // while the queue was separating stems or rendering a 30 s clip.
        current: this.current && {
          /* `id` on the running, the waiting and the finished rows alike: it is
           * the handle the routes already return as `job.id`, and the only one
           * that names exactly one job. A waiter (MCP's and the chat's) watches
           * ITS id through all three lists and reads its own `error`; see
           * server/art-wait.js for the verdict `lastError` used to borrow from
           * strangers. */
          id: this.current.id,
          file: this.current.file, title: this.current.title, kind: this.current.kind,
          // Real per-step progress from the engine, not a timer. For stems,
          // demucs's own bars on stderr (music/stems.js demucsMeter).
          progress: this.progress,
          elapsed: this.startedAt ? Math.round((Date.now() - this.startedAt) / 1000) : 0,
          /* Stop was pressed and the program has not closed yet: the row
           * says "stopping…" rather than offering Stop again. */
          stopping: !!this.current.stopping,
          /* What the bar alone cannot say: "fetching the separation model,
           * 336 MB, first run only", "model 2 of 4". */
          note: this.current.note || null,
          controlPhase: this.current.controlPhase || null,
        },
        queuedKinds: this.queue.reduce((m, j) => (m[j.kind] = (m[j.kind] || 0) + 1, m), {}),
        // The mini queue's ETA inputs: what this session actually measured.
        // (FORK — see FORK_DELTA.md.)
        doneCount: this.doneCount || 0,
        /* THE FINISHED JOBS, not just how many.
         *
         * `this.done` has always collected every completed job and nothing
         * outside this class could see it, so the app could tell you 47 jobs
         * finished and not one of them what they were or where the file went.
         * Trimmed to what a list needs — the full job objects carry graphs and
         * buffers that have no business crossing the wire. */
        recent: (this.done || []).slice(0, 200).map((j, i) => ({
          id: j.id || null,
          kind: j.kind,
          title: j.title || null,
          file: j.file || null,
          // The artefact each kind actually produced, by its own name.
          clip: j.clip || null,
          covers: j.covers || null,
          images: j.images || null,
          stems: j.stems ? j.stems.length : null,
          lrc: j.lrc || null,
          seed: Number.isFinite(j.seed) ? j.seed : null,
          engine: j.engine || null,
          ms: Number.isFinite(j.durationMs) ? j.durationMs
            : (j.startedAt && j.finishedAt) ? j.finishedAt - j.startedAt : null,
          at: j.finishedAt || j.at || null,
          error: j.error ? String(j.error).slice(0, 200) : null,
          /* Stopped by the person, not failed: the row reads "stopped". */
          cancelled: !!j.cancelled,
          /* The whole failure, for the newest rows only: `lastError` used to
           * be the one place the uncut text lived, and it now clears on the
           * next success (art-wait.js ownFailure reads this first). */
          ...(i < 20 && j.error && String(j.error).length > 200 ? { fullError: String(j.error).slice(0, 4000) } : {}),
          /* A render failure said in words (a clip's, video-plain.js): the raw
           * engine text beside it, for the page's Details, and the whole of
           * both in fullError for a waiter (art-wait.js reads it first). */
          ...(i < 20 && j.error && j.errorDetail ? { detail: String(j.errorDetail).slice(0, 4000), errorReason: j.errorReason || null,
            fullError: `${String(j.error)} Details: ${String(j.errorDetail)}`.slice(0, 4000) } : {}),
          /* A clip refused for a speed-up not on disk (#clip): the row to
           * download, which the page's model window opens (needsModel). */
          ...(j.error && j.needsModel ? { needsModel: j.needsModel, errorReason: j.errorReason || null } : {}),
          ...(j.controlReceipt ? { videoControl: j.controlReceipt } : {}),
          ...(j.controlRetained?.length ? { controlRetained: j.controlRetained.map((file) => path.basename(file)),
            controlRecovery: "The engine outcome is uncertain. Inspect this job before retrying; its temporary control files were kept." } : {}),
        })),
        stats: this.stats || {},
        nextTitles: this.queue.slice(0, 3).map((j) => ({ kind: j.kind, title: j.title })),
        /* EVERY waiting job, not just the next three. A queue you cannot see
         * is a queue you cannot manage — the UI needs one row per job, with
         * the `file` key that drop() takes. */
        items: this.queue.map((j) => ({ id: j.id, file: j.file, kind: j.kind, title: j.title || null })),
        lastError: this.lastError,
      },
    };
  }

  /**
   * Ask for a cover. Cheap and idempotent — a track already queued or already
   * carrying art is skipped, so this can be called from any code path that
   * notices a finished song without deduplicating first.
   */
  /**
   * Ask for a piece of post-processing.
   *
   * `kind` decides what runs — "cover" draws artwork, "stems" separates the
   * track. They share this queue rather than having one each because they share
   * the constraint that matters: both need the GPU, and neither may ever make
   * someone wait for music. One queue means one idleness rule and one place
   * where music preempts.
   */
  /* ⚠ THIS LIST IS THE WHOLE CONTRACT. It is a DESTRUCTURED parameter list,
   * so a field the caller sets and this line does not name is dropped in
   * silence — the job is built from these names and nothing else. That has
   * bitten before (engine, checkpoint and seed had to move inside `video`),
   * and it bit `private` the same way: the route set it, the render ran, and
   * the prompt went into the ledger verbatim because the flag never arrived.
   * Anything new belongs here AND on the job below. */
  request({ file, caption, title, seed, lyrics, kind = "cover", force = false, video, whisper, actor,
    asked = false, private: isPrivate = false, builtInVideo = false }) {
    this.lastRefusal = null;
    /* Set only when the refusal is the minors rule, so a route can answer 422
     * with the one sentence rather than its generic "not queued" 409. */
    this.lastRefusalCode = null;
    this.lastRefusalBody = null;
    this.lastRefusalJob = null;
    if (!file) return this.#refuse("nothing to render — no file was named");
    /* ONE SEPARATION PER SONG AT A TIME, force or not. `force` exists so a
     * caller can queue a second cover of the same song; for stems it made a
     * Transcribe with "Voice only", a Create "Start from its voice", Tokenize
     * and the row's "Separate stems" each queue their own demucs run of the
     * same file (Tika's report), and the running one was never checked at all.
     * The refusal names the job, and the callers join it (music/stems.js
     * ensureStem, /api/stems). */
    if (kind === "stems") {
      const already = this.findJob(file, "stems");
      if (already) {
        this.lastRefusalJob = already;
        return this.#refuse(`${already.title || file} is already being separated`);
      }
    }
    /* `enabled` is the COVER ART setting, and it used to gate every kind.
     *
     * That made one dropdown labelled "Cover art" a silent master switch over
     * stems, timed lyrics and video: turning it off made all four stages
     * enqueue nothing while every trigger still returned ok, so the Overnight
     * checkboxes and the row actions reported success and produced no files.
     * Each kind now answers for itself; the queue is still shared, because what
     * they share is the GPU and the rule that music always preempts.
     *
     * ⚠ AND IT STILL GATED THE IMAGES SCREEN, because a picture a person asks
     * for is queued as kind "cover" — the same kind a finished song queues by
     * itself. So "Cover art: off" in Settings silently turned off every Make
     * image on the Images screen: request() returned null, /api/image answered
     * ok anyway, and the button sat on "Queued" forever while nothing was ever
     * sent to ComfyUI. Measured on this machine: `prefs.art.enabled: false` in
     * settings.json and not one `got prompt` in the engine's log across four
     * sessions of trying.
     *
     * `asked` is the fix and the distinction the setting always meant: it is a
     * switch over covers drawn AUTOMATICALLY for finished songs, never over a
     * render somebody pressed a button for. config.js says as much about the
     * Video screen ("ignores this setting the same way a manual cover render
     * ignores the cover dropdown") — that sentence was true of every screen
     * except this one. */
    /* FAST COVERS (server/fastcover.js, Settings > Experimental): a song's
     * cover drawn by Supra2-IMG on the processor, when it is switched on and
     * set up. Never a picture from the Images screen (image:…), never one
     * that names its engine. The automatic-cover switch above is about the
     * covers ENGINE on the card: reported 2026-09-27, with it off and fast
     * covers on, no song got a cover until Regenerate was pressed. */
    const fast = kind === "cover" && !String(file).startsWith("image:") && !video?.engine && !assignedTo("cover")
      && this.fastCovers?.use?.() === true;
    if (kind === "cover" && !asked && !this.enabled && !fast) {
      return this.#refuse("automatic cover art is switched off in Settings");
    }
    if (!force && this.queue.some((j) => j.file === file && j.kind === kind)) {
      return this.#refuse(`${kind} for this file is already in the queue`);
    }
    const job = {
      id: randomUUID().slice(0, 8),
      kind,
      file,
      /* Somebody pressed a button for this one. Kept on the job so the status
       * line can say "your picture" and so a future reader can tell a render
       * that was asked for from one the app decided to make. */
      asked: !!asked,
      /* Redact this render's words everywhere they would be written. Carried on
       * the job because a render is asynchronous: the request that asked for it
       * is long gone by the time the file lands and the ledger line is written. */
      private: !!isPrivate,
      title: title || file,
      caption: caption || "",
      lyrics: lyrics || "",
      /* WHO ASKED, carried to the engine door so the technical record names
       * them rather than filing every render under `system`.
       *
       * "system" is the honest default and not a placeholder: a cover drawn
       * because a song finished, a clip queued by an overnight batch and a
       * stem separation all genuinely have no person behind them. The routes
       * that DO know — the Images screen, an MCP client — pass it, and
       * normalizeActor is what stops a caller claiming to be a human. */
      actor: prov.normalizeActor(actor ?? "system"),
      /* Song covers mix the seed with the track filename so one song seed
       * does not paint identical covers across the library. Standalone image,
       * video and SFX requests already carry a chosen or rolled seed: their
       * timestamp IDs are identities, not sampling inputs. Mixing an image
       * seed with image:<id> made the API's returned seed differ from the
       * actual graph and prevented exact replays with a fresh request ID. */
      seed: (kind === "video" || kind === "sfx" || (kind === "cover" && file.startsWith("image:"))) && Number.isFinite(seed) ? Number(seed)
        : Number.isFinite(seed) ? mixSeed(seed, file) : mixSeed(0, file),
      count: 1,
      // Everything a hand-authored clip needs. Spread rather than listed field by
      // field BECAUSE an explicit whitelist here is exactly what silently dropped
      // audioRef in jobs.js and the video stage in batch.js — the caller already
      // validated this object, and adding a knob should not need three edits.
      ...(video || {}),
      ...(kind === "video" ? {
        h3ModelBuild: video?.collabVideoBase ? "auto" : video?.h3ModelBuild ?? config.video.h3ModelBuild,
        // The route fills the saved build too, so only its explicit request flag
        // can distinguish a per-render choice from the custom workflow's defaults.
        h3ModelBuildExplicit: !video?.collabVideoBase && (video?.h3ModelBuildExplicit ?? (video?.h3ModelBuild !== undefined)),
      } : {}),
      /* A transcription's own spec (server/whisper.js validated and resolved
       * it): kept whole on its own key rather than spread, so none of its
       * fields can land on a name a render reads. */
      ...(kind === "whisper" ? { whisper: whisper || null } : {}),
    };
    /* ⚠ SEXUAL CONTENT INVOLVING MINORS IS NOT QUEUED. Checked on the words
     * this job WILL render — a cover's prompt written from lyrics, a clip's from
     * its caption — plus any `safetyContext` the caller attached (an MV cast
     * member's description behind a <Picture n>) and any `safetyFlags` (the
     * wordless fingerprints of the pictures it is handed). The engine door
     * checks the final graph again; this answer is the early, free one.
     *
     * Several callers ignore request()'s return and wait on events (MV's
     * awaitArt, sfxcue), so a refusal is also announced as `failed` for this
     * file and remembered for a late listener (refusalFor). */
    if (fast) job.fast = true;
    const words = this.#renderedWords(job);
    if (words !== null) {
      const verdict = checkPrompt([words], { context: job.safetyContext, flags: job.safetyFlags });
      if (!verdict.ok) {
        announceRefusal({ door: "art.request", via: `art.${kind}`, actor: job.actor });
        const body = refusalBody({ hint: verdict.hint, found: verdict.found });
        this.lastRefusalCode = SAFETY_CODE;
        this.lastRefusalBody = body;
        this.#refused.delete(file);
        this.#refused.set(file, { error: body.error, code: SAFETY_CODE, hint: verdict.hint || null });
        if (this.#refused.size > 200) this.#refused.delete(this.#refused.keys().next().value);
        this.emit("failed", { file, kind, owner: job.owner || null, error: body.error, code: SAFETY_CODE, runId: null });
        return this.#refuse(REFUSAL);
      }
    }
    /* A file refused earlier and asked for again with words that pass is no
     * longer refused: a late waiter must not hear the old answer. */
    this.#refused.delete(file);
    /* The wordless fingerprint of what this job will make (server/safety/
     * lineage.js): kept on the job, stamped on the picture or clip it makes. */
    job.safety = fingerprintOf([words ?? ""], { context: job.safetyContext, flags: job.safetyFlags });
    if (kind === "video" && builtInVideo === true) this.#builtInVideo.add(job);
    this.queue.push(job);
    this.emit("update");
    this.#schedule();
    return job;
  }

  /**
   * Say NO out loud.
   *
   * request() answers `null` for four different reasons and the callers could
   * not tell them apart, so every one of them was reported to the user as
   * success — which is how "Cover art: off" became an invisible master switch
   * over the Images screen. The reason is kept here for the route that is about
   * to answer, and cleared at the top of the next request so it can never be a
   * stale explanation for a fresh refusal.
   */
  #refuse(why) {
    this.lastRefusal = why;
    return null;
  }

  /* The index of the next job that may start now, or -1. Music first: nothing
   * starts while a song is running or waiting. Then the engine: a job that
   * renders on it waits until it is ready, while a program of its own
   * (SUBPROCESS_KINDS) does not, so a separation queued behind a cover still
   * runs while ComfyUI is down (Music-only mode has none at all). */
  #nextRunnable() {
    if (this.jobs?.current || (this.jobs?.queue?.length || 0) > 0) return -1;
    if (this.comfy?.ready) return this.queue.length ? 0 : -1;
    return this.queue.findIndex((j) => ownProgram(j));
  }

  /** Pause or resume the runner. Resuming used to only clear the flag: the
   *  paused drain had not rescheduled itself, so the queue sat still until
   *  something new was requested. */
  setPaused(value) {
    this.paused = !!value;
    if (!this.paused && this.queue.length) this.#schedule();
    this.emit("update");
  }

  #schedule() {
    if (this.#timer) return;
    this.#timer = setTimeout(() => {
      this.#timer = null;
      this.#drain().catch((err) => {
        this.lastError = String(err.message || err);
        this.emit("update");
      });
    }, 1200);
  }

  /**
   * Drain the whole queue in one pass while the GPU is free.
   *
   * Re-checks `idle` between every image rather than only at the top: an
   * overnight batch can enqueue a song at any moment, and the point of this
   * runner is that music always wins.
   */
  async #drain() {
    /* ⚠ `enabled` USED TO BE PART OF THIS GUARD, and it is the cover-art
     * dropdown. With it off, the runner returned here and — because it clears
     * its own timer first and only reschedules on the music branch below —
     * never came back: every job of every kind, a clip, a stem separation, a
     * picture somebody asked for, sat in the queue forever with no error and no
     * way to tell. Which kinds may be QUEUED is request()'s question and it is
     * answered there; what may RUN, once queued, is only ever "the GPU is free
     * and music is not waiting". */
    if (this.current || this.paused) return;
    if (this.queue.length === 0) return;
    if (this.#nextRunnable() < 0) return this.#schedule();   // music is busy (or the engine is not up); check back

    while (this.queue.length) {
      if (this.paused) break;
      const at = this.#nextRunnable();
      if (at < 0) break;                          // yield to music
      const [job] = this.queue.splice(at, 1);
      this.current = job;
      this.progress = 0;
      this.startedAt = Date.now();
      /* THE MUSIC MODEL LEAVES BEFORE A PICTURE OR A CLIP ARRIVES. ComfyUI
       * keeps MiniMax, ACE-Step or YuE2 loaded after a song, and would load the
       * image or video model beside it: on a 16 or 24 GB card that is how a
       * render ends up streaming from system RAM. The music runner's own
       * switch (jobs.js) only ever compared music models with each other.
       * `artResident` tells it the way back needs an unload too. */
      /* A fast cover runs on the processor: the music model stays where it is. */
      if (this.jobs.loaded && !job.fast) {
        console.log(`  [art] unloading ${this.jobs.loaded.key} before the ${job.kind || "image"} job`);
        await this.jobs.unloadModels().catch(() => {});
        this.#lastQwen = null;             // a music model had the card: Qwen is not warm
      }
      /* A program of its own puts nothing into the engine and reports no
       * progress over its socket: neither the resident flag nor the socket. */
      const own = ownProgram(job);
      if (!own) this.jobs.artResident = true;
      /* A clip, a separation or anything but a picture uses the card: Qwen is
       * not known to be warm after it. A picture sets this itself below. */
      if (job.kind !== "cover") this.#lastQwen = null;
      job.startedAt = this.startedAt;
      if (!own) this.#connect();
      this.emit("update");
      try {
        if (job.kind === "stems") {
          const stems = await this.#separate(job);
          job.stems = stems;
          this.done.unshift(job);
          this.emit("stems", { file: job.file, stems });
        } else if (job.kind === "refmod") {
          const done = await runRefMod(engineDoor, { graph: job.refModGraph, actor: job.actor, via: "art.refmod",
            private: job.private === true, adopt: false, label: job.title, clientId: this.clientId,
            timeoutMs: 15 * 60 * 1000, pollMs: 1000 }, { onAwaiting: (result) => {
              job.runId = result.runId; job.refModPromptId = result.promptId;
            } });
          job.runId = done.runId;
          if (done.status !== "completed") throw new Error(done.error || "RefMod creation did not complete.");
          job.refModResult = { name: job.refModName, runId: done.runId, status: done.status };
          this.done.unshift(job);
          this.emit("refmod-ready", { file: job.file, name: job.refModName, ...job.refModResult });
        } else if (job.kind === "video") {
          let clip = await this.#clip(job);
          if (clip && job.continueFrom && job.extendedFrom) clip = await joinContinuation(job, clip);
          job.clip = clip;
          this.done.unshift(job);
          // How long it actually took. Guesswork about render cost is the single
          // most common question about a 40-second job, and the app knows.
          /* Everything needed to make this clip AGAIN.
           *
           * Music has carried its prompt, seed and settings since the beginning
           * — that is what makes "reuse prompt" and "re-roll" possible. Clips
           * stored only their render time, so a clip you liked was a dead end:
           * no way to vary it, and no way for a timeline to re-roll one in
           * place. Same idea, same reason. */
          this.emit("clip", {
            file: job.file, clip,
            seconds: Math.round((Date.now() - this.startedAt) / 1000),
            /* THE JOIN. `clips/<name>`'s ledger entry now leads to
             * `engine/<runId>`, which holds the graph, every seed and cfg, the
             * model FILES with their sizes, the references with their hashes,
             * the wall time and the output digest. Before this the clip's
             * provenance was three fields and a filename. */
            runId: job.runId ?? null,
            meta: {
              engine: job.engine || config.video.engine,
              /* ⚠ `prompt` was a BARE IDENTIFIER here with no binding in this
               * scope. The resolved prompt is a local inside #clip, not a
               * field on the job, so evaluating this object threw
               * `ReferenceError: prompt is not defined` — AFTER the render had
               * finished and the file had already been moved into the clip
               * folder.
               *
               * That made it invisible for months: the Video grid lists the
               * DIRECTORY, so the clip appeared and looked fine, while
               * everything the event was supposed to do was skipped — the clip
               * was never written into its song's sidecar, never recorded a
               * render time or a prompt, and an Overnight run's video row sat
               * at "waiting" forever with the finished clip sitting on disk.
               *
               * Present since the first public commit. #clip now records what
               * it actually rendered on the job. */
              prompt: job.usedPrompt ?? null, seed: job.seed,
              width: job.width, height: job.height,
              clipSeconds: job.seconds, steps: job.steps,
              loras: job.loras?.length ? job.loras : null,
              firstFrame: job.firstFrame || null, loop: !!job.loop,
              // What the prompt's <Picture n> / <Audio n> tags pointed at, so a
              // liked clip can be re-rolled with the same references.
              refImages: job.refImages?.length ? job.refImages : null,
              refAudios: job.refAudios?.length ? job.refAudios : null,
              refMods: job.refMods?.length ? job.refMods : null,
              refModOptions: job.refMods?.length ? job.refModOptions : null,
              h3Tweaks: job.h3Tweaks || null,
              h3Checkpoint: job.h3Checkpoint || null,
              videoControl: job.controlReceipt || null,
              audioTrack: job.audioTrack || null,
              negative: job.negative || null,
              guidance: job.guidance ?? null, guideStrength: job.guideStrength ?? null,
              // A continuation: the clip it follows on from, and how the join went.
              extendedFrom: job.extendedFrom || null,
              continuation: job.continuation || null,
              overlapFrames: job.continueFrom?.overlapFrames ?? null,
              // The conditioning bridge this render asked for (undefined = the panel's).
              bridge: job.bridge ?? null, bridgeAlpha: job.bridgeAlpha ?? null,
              /* Set when the engine served this from its cache rather than
               * rendering: the clip is one it already made. index.js writes
               * this meta into the clip store and the song's sidecar untouched,
               * so the fact travels without the seam having to know about it.
               * Carries the graph fingerprint, so "why is this the same file?"
               * has an answer that can be checked. */
              cacheHit: job.cacheHit || null,
              // The wordless minors fingerprint (server/safety/lineage.js).
              safety: job.safety || null,
              /* The sparse attention the graph carried, and why not where
               * sol-attn was asked for and the engine could not take it. */
              sparse: job.sparseRan ?? null, sparseNote: job.sparseNote || null,
              attention: job.attentionRan ?? null,
              /* Whether H3's block cache ran, and why not where it was asked for. */
              blockCache: !!job.blockCacheRan, blockCacheNote: job.blockCacheNote || null,
              /* A quick draft (pi-H3 2-step): a preview, never a final. The library labels it. */
              draft: !!job.draftRan,
              at: Date.now(),
            },
          });
        } else if (job.kind === "restyle") {
          const clip = await this.#restyle(job);
          job.clip = clip;
          this.done.unshift(job);
          this.emit("restyled", {
            source: job.file, clip, owner: job.owner || null,
            seconds: Math.round((Date.now() - this.startedAt) / 1000),
            runId: job.runId ?? null,
            meta: {
              source: "restyle", from: job.file, prompt: job.prompt, safety: job.safety || null,
              guideEvery: job.guideEvery, strengths: job.strengths || null,
              width: job.width || null, height: job.height || null,
              clipSeconds: job.seconds || null,
              at: Date.now(),
            },
          });
        } else if (job.kind === "enhance") {
          const clip = await this.#enhance(job);
          job.clip = clip;
          this.done.unshift(job);
          this.emit("enhanced", {
            source: job.file, clip, owner: job.owner || null,
            seconds: Math.round((Date.now() - this.startedAt) / 1000),
            runId: job.runId ?? null,
            meta: {
              source: "enhance", from: job.file,
              interpolate: job.interpolate || null,
              upscale: job.upscale || null,
              /* The RESULT's own shape, not the source's. Without this an
               * enhanced clip reports the dimensions it came from, and
               * enhancing it a second time estimates memory against a picture
               * a quarter of its real size — which is the one direction the
               * estimate must never be wrong in. */
              width: Math.round((job.srcWidth || 0) * (job.upscale?.scale || 1)) || null,
              height: Math.round((job.srcHeight || 0) * (job.upscale?.scale || 1)) || null,
              clipSeconds: job.interpolate?.slow
                ? (job.srcSeconds || 0) * (job.interpolate.multiplier || 1)
                : (job.srcSeconds || null),
              at: Date.now(),
            },
          });
        } else if (job.kind === "lrc") {
          const info = await this.#timeLyrics(job);
          this.done.unshift(job);
          this.emit("lrc", { file: job.file, ...info });
        } else if (job.kind === "whisper") {
          /* The whole answer stays on the job: GET /api/whisper?job=<id>
           * reads it from the finished list, which is where the waiters
           * (art-wait.js) already look for the verdict. */
          const info = await this.#transcribe(job);
          job.transcript = info;
          job.lrc = info.lrc || null;
          this.done.unshift(job);
          this.emit("whisper", { file: job.file, id: job.id, language: info.language ?? null, lrc: job.lrc });
        } else if (job.kind === "sfx") {
          // Fork-only (FORK_DELTA): a 3-5 s sound effect through the same
          // queue as everything else, so music still preempts.
          const out = await this.#sfx(job);
          job.sfxFile = out;
          this.done.unshift(job);
          this.emit("sfx", { file: job.file, sfxFile: out, seed: job.seed, runId: job.runId ?? null });
        } else {
          const { covers, thumbs } = job.fast ? await this.#fastCover(job) : await this.#render(job);
          job.covers = covers;
          /* What the next Qwen render follows: this one, if Qwen painted it;
           * after any other engine, Qwen is not known to be warm. */
          this.#lastQwen = job._qwenKey && job._paintedBy === "qwen-image-2.1"
            ? { draft: job.draft === true, key: job._qwenKey } : null;
          this.done.unshift(job);
          this.emit("cover", { file: job.file, covers, thumbs, seed: job.seed, runId: job.runId ?? null,
                               durationMs: job.startedAt ? Date.now() - job.startedAt : null,
                               engine: job._paintedBy || job.engine || "flux2",
                               checkpoint: job._paintedWith || null,
                               /* The wordless minors fingerprint (server/safety/lineage.js) rides in
                                * imageOptions, which index.js spreads onto the picture's row, so it
                                * is kept even when the picture is private and its words are not. It
                                * is also on the event itself, for MV's takes. */
                               imageOptions: job._imageOptions || job.safety
                                 ? { ...(job._imageOptions || {}), ...(job.safety ? { safety: job.safety } : {}) } : null,
                               safety: job.safety || null });
        }
        /* Stamp the finish ONCE, here, rather than in each of the seven
         * kind-specific branches above — every one of them falls through to
         * this point, and a per-branch stamp is a per-branch chance to forget.
         * durationMs already existed but only ever reached a cover event; the
         * job itself never carried how long it took, so nothing downstream
         * could report it. */
        job.finishedAt = Date.now();
        job.durationMs = job.startedAt ? job.finishedAt - job.startedAt : null;
        /* A Stop that came too late to matter: the work finished and is kept. */
        job.cancelled = false; job.stopping = false;
        /* A success clears the queue's last failure. It used to stay until a
         * restart (the 2026-09-23 audit): Settings and studio_status kept
         * reporting a failure the next render had already put right. Each
         * finished row still carries its own `error`, and the newest ones
         * their uncut `fullError` for the waiters (art-wait.js). */
        this.lastError = null;
      } catch (err) {
        job.finishedAt = Date.now();
        job.durationMs = job.startedAt ? job.finishedAt - job.startedAt : null;
        this.#lastQwen = null;               // a failed render leaves the engine's state unknown
        /* A minors refusal is never read as a Stop, even when Stop was pressed
         * at the same moment: it takes the refusal path below, which blanks
         * the job's words before it is listed, logged or announced. */
        if (job.cancelled && !err?.safety) {
          /* STOPPED, NOT FAILED. The person pressed Stop: the row reads
           * "stopped", the queue's last failure is left alone (nothing went
           * wrong), and the event says `cancelled` so a waiter (ensureStem, an
           * Overnight row) ends at once instead of reporting a fault. The error
           * stays non-null: to art-wait.js and index.js standing() a stopped
           * job is not a success. Nothing re-queues it. */
          job.stopping = false;
          job.error = STOPPED_ERROR;
          if (!this.done.includes(job)) this.done.unshift(job);
          console.log(`  [${job.kind}] ${job.title}: stopped (you pressed Stop)`);
          this.emit("failed", {
            file: job.file, kind: job.kind, owner: job.owner || null,
            error: job.error, runId: job.runId ?? null, cancelled: true, durationMs: job.durationMs,
          });
          continue;
        }
        /* ...and its row reads as the refusal it is, not as "stopped". */
        job.cancelled = false; job.stopping = false;
        job.error = String(err.message || err);
        /* ⚠ A MINORS REFUSAL AT THE ENGINE DOOR LEAVES NO WORDS BEHIND. A
         * picture's title is the first 48 characters of its prompt, and this
         * job is about to be listed in status().art.recent, logged and shown as
         * lastError. So its words go before any of that: the title, the
         * prompt and the context, and the error is the sentence alone. */
        if (err?.safety) {
          job.title = null;
          job.prompt = null;
          job.usedPrompt = null;
          job.caption = null;
          job.lyrics = null;
          job.safetyContext = null;
        }
        if (!this.done.includes(job)) this.done.unshift(job);
        this.lastError = err?.safety ? String(err.message || err) : `${job.title}: ${String(err.message || err)}`
          /* A failure said in words keeps the engine's own text beside it, so
           * the log and Settings' last error are not left with the sentence
           * alone. A minors refusal is the sentence alone: no title, no details. */
          + (job.errorDetail ? ` Details: ${String(job.errorDetail).slice(0, 600)}` : "");
        console.error(`  [${job.kind}] ${this.lastError}`);
        /* ⚠ Announce the failure, or an Overnight row waits forever.
         *
         * Every stage is ticked off from its SUCCESS event — `clip`, `stems`,
         * `lrc`, `cover`. A job that throws emits none of them, so the run's
         * row kept saying "waiting" with nothing left that could ever change
         * it. Indistinguishable, at a glance, from a job still in the queue.
         *
         * `owner` is carried by enhance jobs because their row belongs to the
         * SONG while the job itself is about a clip. */
        this.emit("failed", {
          file: job.file, kind: job.kind, owner: job.owner || null,
          error: String(err.message || err),
          durationMs: job.durationMs,
          /* Present when the engine door refused the graph under the minors
           * rule, so a waiter can answer 422 rather than "render failed". */
          ...(err?.safety ? { code: err.code } : {}),
          /* Present when a clip was refused for a speed-up not on disk: the
           * Models row that brings it (#clip, clipSpeedupNeeded). */
          ...(job.needsModel ? { needsModel: job.needsModel } : {}),
          /* Present when the engine was actually reached: the door recorded the
           * failure too, with the status, the error and the elapsed time. A
           * render that died used to leave no trace of any kind. */
          runId: job.runId ?? null,
        });
      } finally {
        /* Rolling per-kind averages for the mini queue's ETA. Measured on THIS
         * session's hardware and settings rather than guessed — a budget video
         * and a native one differ 7x, and the average follows what the user is
         * actually rendering tonight. (FORK — see FORK_DELTA.md.) */
        if (this.startedAt && !job.preflightFailed && !job.cancelled) {
          const secs = (Date.now() - this.startedAt) / 1000;
          this.stats = this.stats || {};
          const s = this.stats[job.kind] || { n: 0, avg: 0 };
          s.avg = (s.avg * s.n + secs) / (s.n + 1);
          s.n = Math.min(s.n + 1, 8);           // rolling-ish: recent runs dominate
          this.stats[job.kind] = s;
          this.doneCount = (this.doneCount || 0) + 1;
        }
        this.current = null;
        this.progress = 0;
        this.startedAt = null;
        this.emit("update");
      }
    }
    if (this.queue.length) this.#schedule();      // yielded early; resume later
  }

  /* A song cover from fast covers (server/fastcover.js): Supra2-IMG in its
   * own Python on the processor, written straight to the names #render gives
   * a cover (<track stem>.png and _t.png in covers/). The program is kept on
   * the job, so Stop kills it like a separation. */
  async #fastCover(job) {
    const stem = job.file.replace(/\.(flac|mp3|opus|wav)$/i, "");
    await mkdir(COVER_DIR, { recursive: true });
    const names = { cover: `${stem}.png`, thumb: `${stem}_t.png` };
    const done = await this.fastCovers.render(job, {
      out: path.join(COVER_DIR, names.cover), thumb: path.join(COVER_DIR, names.thumb),
      run: (start) => this.#runChild(job, start),
    });
    job._paintedBy = FAST_COVER_ENGINE;
    job._imageOptions = { steps: done.steps, cfg: done.cfg, native: done.native, drawSeconds: done.drawSeconds };
    this.progress = 1;
    return { covers: [names.cover], thumbs: [names.thumb] };
  }

  async #render(job) {
    /* Two callers, same engine.
     *
     * A cover derives its prompt from the song and is named after it. A
     * standalone image carries its own prompt and its own id — same shape as
     * the `clip:` pseudo-file that standalone clips already use, so there is
     * one convention rather than two. */
    const standalone = job.file.startsWith("image:");
    const outDir = standalone ? IMAGE_DIR : COVER_DIR;
    await mkdir(outDir, { recursive: true });
    // Seed goes in too: captionless tracks pick their subject from it, so that a
    // library of untitled takes gets sixteen different objects rather than one.
    // The Images screen owns its prompt; a cover has one derived for it.
    const prompt = standalone
      ? job.prompt
      : coverPrompt({ caption: job.caption, title: job.title, seed: job.seed, lyrics: job.lyrics });
    /* A custom graph replaces the built-in one entirely.
     *
     * If it fails to load we fall back to the built-in rather than failing the
     * job: a cover is a nice-to-have that runs unattended overnight, and losing
     * an entire batch's art to one bad JSON file would be a poor trade. The
     * reason is logged where it will be read. */
    let graph = null;
    let modelOverridesApplied = false;
    const pickedEngine = job.engine || (standalone ? config.image.engine : config.art.engine);
    const customCover = job.collabImageBase || (standalone && pickedEngine === MING_IMAGE_ENGINE) ? null : assignedTo("cover");
    if (pickedEngine === "moss-image" && customCover) throw new Error("MOSS-Image needs its native workflow. Unassign the custom Cover workflow in Settings first.");
    if (customCover) {
      try {
        graph = await buildCustom(customCover, {
          prompt, seed: job.seed,
          // Covers are square; `size` is the one dimension config carries.
          width: config.art.size, height: config.art.size,
          filename: PREFIX,
        });
      } catch (err) {
        console.warn(`[art] custom cover workflow "${customCover}" did not load (${err.message}) — using the built-in graph`);
      }
    }
    /* Engine choice: a standalone image carries its own pick; a COVER follows
     * the library-wide default in Settings, so a whole library can be painted
     * by Ideogram or by the user's own checkpoint. */
    // an explicit job engine always wins — that is also how the ideogram
    // cover fallback reaches FLUX; covers otherwise follow the Settings default
    let engine = job.engine || (standalone ? config.image.engine : config.art.engine);
    const ckpt = job.checkpoint || config.art.checkpoint;
    /* A PICKED FILE DECIDES ITS OWN LOADER. The Images route settles this for a
     * standalone render, but a COVER follows the Settings default and reaches
     * here without passing through it — so the same question is asked again
     * rather than assuming models/checkpoints. A bare transformer (Z-Image,
     * Anima, FLUX.2, Krea 2) renders on its family's graph with the user's file
     * in place of the catalogue's; CheckpointLoader could not open it at all. */
    let ownDit = job.dit || null;
    if (engine === "checkpoint" && ckpt) {
      const pick = await resolvePick(ckpt).catch(() => null);
      if (pick?.ok && pick.engine !== "checkpoint") { engine = pick.engine; ownDit = pick.dit; }
    }
    /* The halves the person named on the Images screen, if they named any.
     * Null everywhere else, which is the catalogue's own files. */
    const ownEncoder = job.encoder || null;
    const ownVae = job.vae || null;
    /* WHAT ACTUALLY PAINTED IT, stashed for the cover event below.
     * The event used to report `job.engine || "flux2"`, which is only right for
     * a standalone image: a COVER carries no engine of its own and follows the
     * Settings default, so every cover Ideogram or a checkpoint painted was
     * filed as FLUX.2 — and the provenance ledger reads its `model` from this
     * same event, so the wrong answer was the notarised one.
     * Stashed on the job rather than threaded through #render's several return
     * paths, and re-stamped on the ideogram->flux fallback re-entry, where
     * FLUX genuinely is what painted. */
    job._paintedBy = engine;
    /* The FILE that painted it, whichever shelf it came from: a checkpoint, or
     * the user's own transformer standing in for the catalogue's. The ledger
     * reads this, so "my own model" must not be filed as the stock one. */
    job._paintedWith = engine === "checkpoint" ? (ckpt || null) : (ownDit || null);
    if (!graph && engine === MING_IMAGE_ENGINE) {
      try {
        graph = await readMingImageGraph({ ...job, prompt, prefix: PREFIX, thumbSize: config.art.thumbSize },
          { config, engine: engineDoor });
        modelOverridesApplied = true;
      } catch (error) {
        job.preflightFailed = true;
        throw error;
      }
      const sizes = graph[7].inputs;
      job._paintedWith = graph[1].inputs.unet_name;
      job._imageOptions = {
        steps: graph[6].inputs.steps, cfg: 1, sampler: graph[10].inputs.sampler_name, scheduler: graph[6].inputs.scheduler,
        count: sizes.batch_size, dit: graph[1].inputs.unet_name, encoder: graph[2].inputs.clip_name, vae: graph[3].inputs.vae_name,
        requestedWidth: sizes.width, requestedHeight: sizes.height, transparent: job.transparent === true, sizeSource: "requested",
      };
    } else if (!graph && engine === "moss-image") {
      const options = { ...job, prompt, seed: job.seed, prefix: PREFIX, thumbSize: config.art.thumbSize,
        dit: ownDit || undefined, encoder: ownEncoder || undefined, vae: ownVae || undefined };
      const readiness = await this.mossStatus({ options });
      if (!readiness.ready) { job.preflightFailed = true; throw new Error("MOSS-Image is unavailable: " + readiness.error); }
      graph = mossImageGraph(options);
      job._paintedWith = graph[1].inputs.unet_name;
      job._imageOptions = { ...mossImageSettings(graph), count: graph[7].inputs.batch_size,
        ...(readiness.adapter ? { adapterVerifiedSha256: readiness.adapter.sha256 } : {}),
        dit: graph[1].inputs.unet_name, encoder: graph[2].inputs.clip_name, vae: graph[3].inputs.vae_name,
        requestedWidth: graph[7].inputs.width, requestedHeight: graph[7].inputs.height,
        refImages: [], transparent: false, sizeSource: "requested" };
    } else if (!graph && engine === "qwen-image-2.1") {
      if (job.collabImageBase) {
        if (!Array.isArray(job.collabRefHashes) || job.collabRefHashes.length !== (job.refImages || []).length) {
          throw new Error("A peer image job has no complete staged reference fingerprint.");
        }
        for (let i = 0; i < job.collabRefHashes.length; i++) {
          const name = String(job.refImages[i] || "");
          if (!/^aiplay_frame_[0-9a-f]{12}\.(png|jpg|webp)$/.test(name)) throw new Error("A peer image reference name changed before rendering.");
          const current = await readFile(path.join(config.inputDir, name));
          if (createHash("sha256").update(current).digest("hex") !== job.collabRefHashes[i]) {
            throw new Error(`Peer image reference ${i + 1} changed while waiting in the render queue.`);
          }
        }
      }
      const qwenOptions = {
        prompt, negative: job.negative, seed: job.seed, width: job.width, height: job.height,
        steps: job.steps, cfg: job.cfg, count: job.count, prefix: PREFIX,
        sampler: job.sampler, scheduler: job.scheduler,
        refImages: job.refImages, refSizing: job.refSizing, refResolution: job.refResolution,
        transparent: job.transparent, thumbSize: config.art.thumbSize,
        /* The peer contract records stock Qwen base files. Do not let a
         * machine-local override make readiness check different files from
         * the graph whose result will be returned to the sender. */
        dit: job.collabImageBase ? QWEN_IMAGE_FILES.dit : ownDit,
        encoder: job.collabImageBase ? QWEN_IMAGE_FILES.encoder : ownEncoder,
        vae: job.collabImageBase ? QWEN_IMAGE_FILES.vae : ownVae,
        /* Fast draft: the turbo LoRA and its 5-step schedule (qwen-image.js
         * QWEN_DRAFT). Readiness below then also requires the LoRA on disk. */
        ...(job.draft === true ? { draft: true } : {}),
      };
      // Automatic song covers bypass /api/image, so they need the same
      // readiness check here. Recheck manual jobs too: a queued request may
      // outlive a runtime restart or a removed model. A failure goes through
      // the runner's ordinary error event so Overnight and the UI can finish
      // their waiting rows without spending GPU time or switching engines.
      const readiness = await this.qwenStatus({ options: qwenOptions });
      if (!readiness.ready) {
        job.preflightFailed = true;
        throw new Error(`Qwen Image 2.1 is unavailable: ${readiness.error || "Check its native model files and compatible runtime in Models."}`);
      }
      graph = qwenImageGraph(qwenOptions);
      const sampled = qwenImageSettings(graph);
      job._qwenKey = qwenRenderKey({ prompt, negative: job.negative, refImages: job.refImages,
        refResolution: graph[4].inputs.resolution, encoder: graph[2].inputs.clip_name });
      job._imageOptions = { steps: sampled.steps, cfg: sampled.cfg,
        sampler: sampled.sampler, scheduler: sampled.scheduler,
        count: graph[7]?.inputs?.batch_size || graph[7]?.inputs?.amount || 1,
        /* PROVENANCE: a draft says so on the picture's row, with the LoRA and
         * its strength, so "what made this" never reads as the full render.
         * Absent on a final, whose row is unchanged. */
        ...(sampled.draft ? { draft: true, lora: sampled.lora, loraStrength: sampled.loraStrength, sigmas: sampled.sigmas } : {}),
        refImages: job.refImages || [], refSizing: job.refSizing || "reference",
        refResolution: graph[4].inputs.resolution, transparent: !!job.transparent,
        requestedWidth: job.width, requestedHeight: job.height,
        sizeSource: job.refImages?.length && job.refSizing !== "custom" ? "first-reference" : "requested",
        dit: graph[1].inputs.unet_name, encoder: graph[2].inputs.clip_name, vae: graph[3].inputs.vae_name };
    } else if (!graph && engine === "ideogram4") {
      /* Noise-locked model: only seeds from the pass list render (see
       * workflow.js). A requested seed outside the list would buy the refusal
       * card, so it is swapped for a passing one and the SWAP is what gets
       * recorded — the recorded seed is always the one that painted.
       *
       * The seeds this job has already burned are carried on the job, so the
       * retry below can never re-pick one — see nextIdeogramSeed(). */
      const ladder = ideogramPassSeeds();
      const tried = job._ideoTried || (job._ideoTried = []);
      if (!ladder.includes(job.seed) || tried.includes(job.seed)) {
        // The requested seed picks WHICH pass-seed, so a re-roll is a different
        // picture rather than the same one — see nextIdeogramSeed().
        const fresh = nextIdeogramSeed(tried, ladder, job.seed);
        // Every seed burned and the caller still wants a render: fall through
        // on the one we have rather than inventing a seed the model refuses.
        if (fresh !== undefined) job.seed = fresh;
      }
      if (!tried.includes(job.seed)) tried.push(job.seed);
      graph = ideogramGraph({ prompt, seed: job.seed, width: job.width, height: job.height,
                              quality: job.quality || config.art.quality, count: job.count,
                              prefix: PREFIX });
    } else if (!graph && engine === "checkpoint" && ckpt) {
      graph = checkpointGraph({ ckpt, prompt, negative: job.negative,
                                seed: job.seed, width: job.width, height: job.height,
                                steps: standalone ? job.steps : 28, cfg: job.cfg, count: job.count,
                                /* The SD-family dials. Undefined leaves the graph exactly as
                                 * it was, so a cover keeps rendering byte-identically. */
                                clipSkip: job.clipSkip, sampler: job.sampler, scheduler: job.scheduler,
                                loras: job.loras,
                                prefix: PREFIX });
    } else if (!graph && engine === "anima") {
      /* Anima. The DiT is whichever file the caller named — this app does not
       * ship one, because a user who has an Anima checkpoint already has 4.2 GB
       * of it and the catalogue entry exists to supply the 1.45 GB of encoder
       * and VAE it cannot run without.
       *
       * `steps` and `cfg` arrive undefined unless asked for, exactly as the
       * Z-Image branch below explains: config.art.steps is 4, and handing FLUX
       * klein's distilled number to a 30-step model would look like the model
       * being bad rather than the form being wrong. animaGraph fills the
       * vendor preset when nobody asked. */
      graph = animaGraph({
        dit: ownDit || config.art.animaDit, encoder: ownEncoder, vae: ownVae,
        prompt, negative: job.negative, seed: job.seed,
        width: job.width, height: job.height, steps: job.steps, cfg: job.cfg,
        sampler: job.sampler, scheduler: job.scheduler, count: job.count,
        prefix: PREFIX,
      });
    } else if (!graph && engine === "krea2") {
      /* Krea 2 Turbo: the vendor's 8-step recipe, cfg 1.0. `steps` arrives
       * undefined unless asked for, for the same reason as Z-Image below —
       * config.art.steps is FLUX's 4. */
      graph = krea2Graph({
        prompt, seed: job.seed, width: job.width, height: job.height,
        steps: standalone ? job.steps : undefined,
        count: job.count, prefix: PREFIX, dit: ownDit, encoder: ownEncoder, vae: ownVae,
      });
    } else if (!graph && (engine === "zimage" || engine === "zimage-base")) {
      /* Z-Image, Apache-2.0 — two engine names, ONE graph builder, because the
       * only differences between the two checkpoints are the filename and the
       * sampler preset, and both live in workflow.js.
       *
       * ⚠ `steps` arrives UNDEFINED unless the caller actually asked for one —
       * the /api/image route deliberately does not fill in config.art.steps
       * for these two engines, because that value is 4 (FLUX.2 klein's number)
       * and handing it to Z-Image would sample turbo at half its schedule and
       * base at a sixth of its, silently. Undefined is the signal; zImageGraph
       * then uses the vendor preset for the variant it is building.
       *
       * The negative goes through UNCONDITIONALLY, and zImageGraph decides
       * whether it can be honoured: on turbo (cfg 1.0) ComfyUI never evaluates
       * the uncond branch, so there is nothing to honour. One rule, in one
       * place, rather than a second copy of it here. */
      graph = zImageGraph({
        prompt, negative: job.negative,
        seed: job.seed, width: job.width, height: job.height,
        steps: standalone ? job.steps : undefined,
        cfg: job.cfg,
        variant: engine === "zimage-base" ? "base" : "turbo",
        count: job.count, prefix: PREFIX, dit: ownDit, encoder: ownEncoder, vae: ownVae,
      });
    }
    if (!graph) {
      graph = coverGraph({
        prompt,
        seed: job.seed,
        count: job.count,
        /* ⚠ The route accepted width/height/steps from day one and this call
         * never forwarded them — the same silent field-drop that ate midFrames
         * and the MCP first_frame. Every Images-screen size choice rendered at
         * the config default until now. */
        width: job.width,
        height: job.height,
        steps: job.steps,
        // Reference images for FLUX in-context editing — see coverGraph.
        refImages: job.refImages,
        prefix: PREFIX,
        dit: ownDit, encoder: ownEncoder, vae: ownVae,
      });
    }

    // Standalone requests may deliberately replay an identical seed and graph.
    // Their prior SaveImage files were moved into the library, so reusing the
    // save-node cache would point at missing files. Give only SaveImage a new
    // prefix: ComfyUI can reuse the sampled pixels and write fresh output files.
    // File landing below reads the engine's returned node filenames.
    if (standalone) {
      for (const node of Object.values(graph)) {
        if (node.class_type === "SaveImage" && typeof node.inputs?.filename_prefix === "string") {
          node.inputs.filename_prefix += `__${job.id}`;
        }
      }
    }

    /* Sized from the job itself rather than a constant — see imageDeadlineMs()
     * above, the Z-Image base finding that forced it, and the size term that
     * the route's 2048² ceiling forces on top. Width and height must be passed:
     * without them a 2048² request is costed as though it were 1024² and the
     * deadline is a quarter of what that job needs.
     *
     * ⚠ THIS MATHS IS KEPT AND HANDED TO THE DOOR AS `timeoutMs`. The client's
     * own 30-minute default is a backstop for graphs nobody anticipated; this
     * number is fitted to the engine and the picture actually being made, and
     * it is better than a constant in both directions. */
    const budget = imageDeadlineMs({
      engine, steps: job.steps, count: job.count,
      width: job.width, height: job.height,
      cfg: job.cfg, refImages: job.refImages, refResolution: job.refResolution,
      /* Resolved the SAME way the ideogram branch above resolves it, because
       * that is the preset whose step count the graph will actually run. */
      quality: job.quality || config.art.quality,
      draft: job.draft === true, key: job._qwenKey || null,
    }, { previous: this.#lastQwen });

    // Poll history rather than sharing the job runner's websocket. Art progress
    // is not worth showing per-step — it is three seconds — and a second
    // consumer on that socket would have to filter every music event.
    /* 400 ms because a warm FLUX.2 klein cover is about three seconds end to
     * end: the door's 3 s default would roughly double that for nothing. The
     * failure bounds inside the client are stated as durations, so a fast
     * cadence buys latency without weakening them. */
    const done = await engineDoor.run({
      private: job.private === true,
      graph, actor: job.actor, via: `art.${standalone ? "image" : "cover"}`,
      modelOverridesApplied,
      safetyContext: job.safetyContext, safetyFlags: job.safetyFlags,
      clientId: this.clientId, timeoutMs: budget, pollMs: 400,
      label: job.title || job.file, project: null,
      /* The runner files these itself, under a name derived from the TRACK and
       * not known until after the rename below — so the door records the run
       * and index.js's `generate` seam records where the file landed, joined by
       * this runId. A `claim` here would have to guess the name, and a batch of
       * four would get one name for four files. */
      adopt: false,
    });
    /* Kept on the job so the completion event can carry it: this is the join
     * between `images/x.png` in the library and the full technical record of
     * the render that made it. */
    job.runId = done.runId;
    if (done.status !== "completed") {
      throw new Error(done.error || `the engine did not finish (${done.status})`);
    }
    {
      // Keyed by NODE, never by position in a flattened list: the graph has two
      // SaveImage nodes and with count > 1 their outputs interleave, so
      // "first N are the covers" is wrong the moment takes are batched.
      const pick = (node) => done.outputs.filter((o) => o.node === String(node));
      const fullImgs = pick(COVER_NODES.full);
      const thumbImgs = pick(COVER_NODES.thumb);
      if (!fullImgs.length) throw new Error("engine returned no image");

      // Name the files after the TRACK, so the pairing survives the sidecar
      // being lost and is obvious to anyone looking in Explorer.
      // `image:abc` would put a colon in a filename, which Windows refuses.
      const stem = standalone
        ? job.file.slice(6)
        : job.file.replace(/\.(flac|mp3|opus|wav)$/i, "");
      const move = async (list, suffix) => {
        const names = [];
        for (let i = 0; i < list.length; i++) {
          const src = path.join(config.outputDir, list[i].subfolder || "", list[i].file);
          const name = `${stem}${list.length > 1 ? `_${i + 1}` : ""}${suffix}.png`;
          // Throw rather than falling back to ComfyUI's own filename. The
          // fallback looked defensive but recorded a path that does not exist
          // once the file has been moved, which is exactly how the cache-hit
          // bug stayed invisible: 16 tracks "succeeded" and wrote nothing.
          const landed = path.join(outDir, name);
          await rename(src, landed);
          /* ⚠ THE ENGINE STAMPS THE GRAPH INTO THE PICTURE, so the prompt
           * travels wherever the file goes — a post, a zip, a backup. Measured
           * on one real library: 40 of 40 covers carried it. Stripped here,
           * losslessly (the chunk list is rewritten; IDAT is untouched), and the
           * app's own XMP disclosure is deliberately kept: this is privacy about
           * the words somebody typed, never about hiding what made a picture. */
          if (job.private) {
            if (job.collabImageBase) {
              const stripped = await stripPngText(landed);
              if (stripped.skipped) throw new Error("A private peer image was not a PNG whose metadata could be stripped.");
            } else {
              await stripPngText(landed).catch((err) =>
                console.warn(`[art] private render: could not strip metadata from ${name} (${err.message})`));
            }
          }
          if (job.collabImageBase && suffix === "") {
            job._imageOptions = { ...(job._imageOptions || {}),
              outputSha256: createHash("sha256").update(await readFile(landed)).digest("hex") };
          }
          names.push(name);
        }
        return names;
      };
      const result = { covers: await move(fullImgs, ""), thumbs: await move(thumbImgs, "_t") };
        /* Ideogram's refusal card is SEED-dependent (measured: the same prompt
         * renders on one seed and refuses on the next), so a card here usually
         * means an unlucky seed, not a bad prompt. Up to IDEO_MAX_TRIES seeds,
         * each one used at most ONCE — see nextIdeogramSeed().
         *
         * ⚠ EVERY PICTURE IN THE BATCH, not just the first. `count` renders one
         * seed into a batched latent and ComfyUI gives each slot DIFFERENT
         * noise — so the refusal is per-slot, and a count of 2 routinely comes
         * back as one picture and one card. Checking thumbs[0] alone filed that
         * card in the library with no error anywhere. Reproduced on 2026-08-27:
         * "tarot card gold luxurious minimalistic, 3d cgi octane render",
         * count 2, seed 777 → slot 1 variance 824 (a picture), slot 2 variance
         * 119 at 98% flat (the card), and the card was listed in the gallery. */
        if (engine === "ideogram4" && result.thumbs.length) {
          const verdicts = await Promise.all(result.thumbs.map(async (t) =>
            refusalCard(await readFile(path.join(outDir, t)).catch(() => Buffer.alloc(0)))));
          const cards = verdicts.map((v, i) => (v.isCard ? i : -1)).filter((i) => i >= 0);
          if (cards.length) {
            /* DELETED FIRST, BEFORE anything that can throw.
             *
             * This used to happen only on the give-up path, after the retry
             * had returned — so when the retry threw (and with a one-entry
             * ladder it re-rendered the same seed and threw a rename ENOENT,
             * every time) the card survived in the library. That is exactly
             * how a "blocked by safety filter" tile ended up on the owner's
             * Images wall. A refusal card is noise, not a result: it goes as
             * soon as it is recognised, whatever happens next. */
            for (const i of cards) {
              for (const f of [result.covers[i], result.thumbs[i]]) {
                if (f) await unlink(path.join(outDir, f)).catch(() => {});
              }
            }
            if (cards.length < result.thumbs.length) {
              /* A PARTIAL batch. The pictures that rendered are real results
               * and are kept; the refused slots simply are not there. Saying
               * so beats both alternatives — keeping the card, or throwing
               * away work the GPU already did. */
              console.warn(`  [image] ideogram refused ${cards.length} of ${result.thumbs.length} `
                + `pictures on pass-seed ${job.seed} (${verdicts[cards[0]].why}) — keeping the `
                + `${result.thumbs.length - cards.length} that rendered`);
              const keep = (list) => list.filter((_, i) => !cards.includes(i));
              return { covers: keep(result.covers), thumbs: keep(result.thumbs) };
            }
            const ladder = ideogramPassSeeds();
            const tried = job._ideoTried || [];
            const fresh = nextIdeogramSeed(tried, ladder);
            if (fresh !== undefined && tried.length < IDEO_MAX_TRIES) {
              console.warn(`  [image] ideogram card on pass-seed ${job.seed} (${verdicts[0].why}) — trying ${fresh}, `
                + `${tried.length}/${Math.min(IDEO_MAX_TRIES, ladder.length)} of the ladder burned`);
              job.seed = fresh;
              return await this.#render(job);
            }
            /* A cover falls back to FLUX so the song still gets art; a
             * standalone image fails with the reason — and the reason names
             * the real constraint, which is usually that this machine's
             * ladder has ONE entry and therefore no retry to offer. */
            if (!standalone) {
              console.warn("  [image] ideogram refused this cover — falling back to FLUX");
              return await this.#render({ ...job, engine: "flux2", _ideoTried: [] });
            }
            throw new Error(ideogramRefusalMessage(ladder.length, tried.length));
          }
        }
      return result;
    }
  }

  /**
   * Fork-only (FORK_DELTA): text → sound effect via Stable Audio 3 Small SFX.
   * job: { prompt, seconds (1-10), seed }. Returns the flac's absolute path.
   * The 3.5 GB stack loads beside nothing else — SFX renders run between
   * narration and mixing, when the queue is otherwise idle.
   */
  async #sfx(job) {
    const seconds = Math.min(10, Math.max(1, Number(job.seconds) || 4));
    const graph = {
      1: { class_type: "CheckpointLoaderSimple",
           inputs: { ckpt_name: "stable_audio_3_small_sfx_base.safetensors" } },
      2: { class_type: "CLIPLoader",
           inputs: { clip_name: "t5gemma_b_b_ul2.safetensors", type: "stable_audio" } },
      3: { class_type: "CLIPTextEncode",
           inputs: { clip: ["2", 0], text: String(job.prompt || job.caption || "sound effect") } },
      // the model happily drifts into scoring; keep it on effects
      4: { class_type: "CLIPTextEncode",
           inputs: { clip: ["2", 0], text: "music, melody, singing, speech, voice" } },
      5: { class_type: "ConditioningStableAudio",
           inputs: { positive: ["3", 0], negative: ["4", 0], seconds_start: 0, seconds_total: seconds } },
      6: { class_type: "EmptyLatentAudio", inputs: { seconds, batch_size: 1 } },
      7: { class_type: "KSampler",
           inputs: { model: ["1", 0], positive: ["5", 0], negative: ["5", 1], latent_image: ["6", 0],
                     seed: (job.seed >>> 0) || 1, steps: 20, cfg: 5,
                     sampler_name: "euler", scheduler: "simple", denoise: 1 } },
      8: { class_type: "VAEDecodeAudio", inputs: { samples: ["7", 0], vae: ["1", 2] } },
      9: { class_type: "SaveAudio", inputs: { audio: ["8", 0], filename_prefix: "sfx/aiplay_sfx" } },
    };

    const done = await engineDoor.run({
      private: job.private === true,
      graph, actor: job.actor, via: "art.sfx",
      clientId: this.clientId, timeoutMs: 300_000, pollMs: 500,
      label: `sfx: ${String(job.prompt || job.caption || "").slice(0, 60)}`,
      // Renamed into output/sfx/ below under a name minted at that moment.
      adopt: false,
    });
    job.runId = done.runId;
    if (done.status !== "completed") throw new Error(done.error || `sfx did not finish (${done.status})`);

    const audio = done.outputs.filter((o) => o.node === "9");
    if (!audio.length) throw new Error("engine returned no audio");
    const src = path.join(config.outputDir, audio[0].subfolder || "", audio[0].file);
    const outDir = path.join(config.outputDir, "sfx");
    await mkdir(outDir, { recursive: true });
    const name = `sfx_${job.file.replace(/[^\w-]/g, "_")}_${Date.now().toString(36)}${path.extname(audio[0].file)}`;
    const dest = path.join(outDir, name);
    await rename(src, dest);
    return dest;
  }

  /**
   * A short looping clip to sit under a finished track.
   *
   * Same idle-drain rule as everything else here, and it matters more for this
   * one: the H3 stack is ~29 GB and evicting the music engine for it is the most
   * expensive swap the app can make. Never while music is queued.
   */
  async #clip(job) {
    if (!job.videoControl) return this.#clipCore(job);
    if (!this.videoControl) throw new Error("Video control preparation is unavailable.");
    if (assignedTo("video")) throw new Error("Video control requires the built-in H3 workflow. Unassign the custom Video workflow first.");
    const missing = clipSpeedupNeeded(job);
    if (missing) { job.preflightFailed = true; job.needsModel = missing.row; throw new Error(missing.error); }
    let prepared;
    job.controlOutcomeKnown = true;
    try {
      prepared = await this.videoControl.prepare(job.videoControl, { actor: job.actor, label: job.title, private: job.private,
        cancelled: () => !!job.cancelled, onRun: (done) => { job.controlPreprocessRunId = done.runId ?? null; },
        onStage: (stage) => {
          job.controlCpu = stage === "cpu";
          job.controlPhase = stage === "preprocess" ? "extract" : "prepare";
          job.note = stage === "preprocess"
            ? (job.videoControl.mode === "pose" ? "Extracting pose guide" : "Extracting depth guide")
            : "Preparing control video";
          this.progress = 0; this.emit("update");
        } });
      job.controlVideo = prepared.file;
      job.controlPatch = prepared.patch;
      job.controlPatchLoader = prepared.patchLoader || "ModelPatchLoader";
      job.controlReceipt = prepared.receipt;
      if (job.videoControl?.checkpoint) job.models = { ...job.models,
        dit: job.videoControl.checkpoint.requested, ditRef: job.videoControl.checkpoint.requested };
      job.controlPhase = "render"; job.note = "Rendering controlled video";
      this.progress = 0; this.emit("update");
      // These were rejected if active at acceptance. Keep the queued native
      // control recipe off even if unrelated saved defaults change meanwhile.
      job.bridge = "off"; job.bridgeAlpha = 0; job.sparse = "off"; job.blockCache = false;
      return await this.#clipCore(job);
    } catch (error) {
      if (!job.runId && job.controlPreprocessRunId) job.runId = job.controlPreprocessRunId;
      if (error.needsModel) job.needsModel = error.needsModel;
      if (error.reason) job.errorReason = error.reason;
      if (error.controlRetained) job.controlRetained = error.controlRetained;
      throw error;
    } finally {
      job.controlCpu = false;
      if (prepared) {
        const result = await prepared.cleanup({ known: job.controlOutcomeKnown });
        if (result?.retained?.length) job.controlRetained = result.retained;
      }
    }
  }

  async #clipCore(job) {
    if (job.videoControl && this.videoControl?.revalidate) await this.videoControl.revalidate(job.videoControl);
    await mkdir(CLIP_DIR, { recursive: true });
    /* Two callers, two shapes.
     *
     * A clip queued AFTER A SONG describes itself from that song's caption and
     * takes every default. A clip asked for in the Video screen carries its own
     * prompt, size, length and first frame — so anything the job supplies wins,
     * and only what it leaves out is derived. */
    const prompt = job.prompt
      || videoPrompt({ caption: job.caption, title: job.title, seed: job.seed });
    /* Kept ON THE JOB, because the completion event is emitted by the runner
     * loop rather than from in here, and "what was actually rendered" is not
     * derivable from the job alone once a caption has been turned into a
     * prompt. This is what the event reads. */
    job.usedPrompt = prompt;
    let graph = null;
    /* A peer's signed job or an approved Production assistant shot commits to
     * a built-in graph. That choice stays with the job while it waits. */
    const customVideo = job.collabVideoBase || this.#builtInVideo.has(job) ? null : assignedTo("video");
    if (customVideo && job.videoControl)
      throw new Error("Video control requires the built-in H3 workflow. Unassign the custom Video workflow first.");
    if (customVideo && job.h3ModelBuildExplicit)
      throw new Error("An H3 checkpoint choice requires the built-in H3 workflow. Unassign the custom Video workflow first.");
    if (customVideo && (job.refMods?.length || job.h3Tweaks))
      throw new Error("Reference caches and Fizgig tweaks require the built-in H3 workflow. Unassign the custom Video workflow first.");
    if (customVideo) {
      try {
        graph = await buildCustom(customVideo, {
          prompt, negative: job.negative, seed: job.seed,
          width: job.width, height: job.height,
          length: alignFrames(job.seconds ?? config.video.seconds,
                              videoEngine(job.engine || config.video.engine).fps,
                              job.engine || config.video.engine),
          filename: "clips/clip",
        });
      } catch (err) {
        console.warn(`[art] custom video workflow "${customVideo}" did not load (${err.message}) — using the built-in graph`);
      }
    }
    /* A speed-up the built-in graph would load and the disk does not have:
     * refused here, before any restart or submission, whichever door queued
     * the clip (clipSpeedupNeeded). The job carries the row to download
     * (`needsModel`), and its failure event and status row say so. A custom
     * workflow loads its own files and is not judged. */
    /* A quick draft loads none of the speed-ups (its adapter is checked by videoDraft below). */
    const missing = graph || job.draft === true ? null : clipSpeedupNeeded(job);
    if (missing) {
      job.preflightFailed = true;
      job.errorReason = missing.build === 3 ? "taomate-missing" : "speedup-missing";
      job.needsModel = missing.row;
      throw new Error(missing.error);
    }
    const attention = graph ? null : await this.videoAttention(job);
    job.attentionRan = attention;
    if (!graph) graph = videoGraph({
      // Which engine. Carried on the job so a clip queued while LTX was selected
      // still renders with LTX even if the setting changed while it waited.
      engine: job.engine || config.video.engine,
      prompt, seed: job.seed, prefix: "clips/clip",
      seconds: job.seconds, width: job.width, height: job.height, steps: job.steps,
      // LTX only: sample once at the delivered size instead of half-then-upscale.
      // ⚠ This call names every field rather than spreading the job, so a new
      // option that is not listed here is dropped in silence.
      baseScale: job.baseScale,
      firstFrame: job.firstFrame, lastFrame: job.lastFrame, loop: job.loop,
      /* Model files the person named instead of the engine’s own
       * (server/modelpick.js). Undefined leaves every part as it was. */
      models: job.models,
      h3ModelBuild: job.h3ModelBuild,
      // The person's own LoRAs from the Video screen, on both engines.
      loras: job.loras,
      // Waypoints. Without this line the route stages the pictures, the job
      // carries them, and the graph never sees one -- silently.
      midFrames: job.midFrames,
      // References (<Picture n> / <Audio n> in the prompt) — H3's ref2va path.
      refImages: job.refImages,
      refAudios: job.refAudios,
      refMods: job.refMods,
      refModOptions: job.refModOptions,
      h3Tweaks: job.h3Tweaks,
      /* Video-to-video: the whole clip drives the render frame by frame. Named
       * here for the reason the warning above gives — an option this call does
       * not list is dropped without a word, and a control video that silently
       * did nothing would look like the model ignoring the footage. */
      controlVideo: job.controlVideo,
      controlPatch: job.controlPatch,
      controlPatchLoader: job.controlPatchLoader,
      controlStrength: job.controlStrength,
      controlStart: job.controlStart,
      controlEnd: job.controlEnd,
      // Soundtrack — LTX's frozen-audio path: the clip is generated ON it.
      audioTrack: job.audioTrack,
      continueFrom: job.continueFrom || null,
      bridge: job.bridge, bridgeAlpha: job.bridgeAlpha,
      negative: job.negative, guidance: job.guidance, guideStrength: job.guideStrength,
      /* Comfy Kitchen int8 attention on H3 — 1.5-1.9x on the sampler, measured
       * (config.js). Named here for the reason the warning above gives: an
       * option this call does not list is dropped in silence, and a speedup
       * dropped in silence is invisible — the clip is merely slow.
       * ONE `attention:` key in this object: a second one is not an error in
       * JavaScript, the later simply wins (fasth3_test.js guards it). FastH3's
       * per-render pick is read inside videoAttention(). */
      attention,
      /* H3's sol-attn on the Fast setting (workflow.js h3SparseFor), after the
       * engine was asked whether it has the node (videoSparse). Named here for
       * the reason the warning above gives. */
      sparse: await this.videoSparse(job),
      /* H3's block cache, after the engine was asked for the node (videoBlockCache). */
      blockCache: await this.videoBlockCache(job),
      /* Quick draft, after the engine was asked for its nodes and adapter (videoDraft). */
      draft: await this.videoDraft(job),
      // A clip under a song has that song's audio; a standalone one has nothing,
      // so H3's own audio is the only thing it could ever play.
      keepAudio: job.keepAudio ?? !job.file.startsWith("clip:"),
    });

    /* THE RENDER'S IDENTITY, taken from the graph as submitted. Everything that
     * decides what the clip looks like is in here, which is why this is a safe
     * key for the render index above — and why it is the same thing ComfyUI's
     * own cache is keyed on. */
    if (graph.h3CheckpointChoice) {
      const { requestedBuild, ranBuild, file, reference, fallback } = graph.h3CheckpointChoice;
      job.h3Checkpoint = { requestedBuild, ranBuild, file, reference, fallback };
    }
    const key = graphHash(graph);
    /* Which sparse attention the graph really carries (node 81), for the
     * clip's metadata: sol-attn on H3's Fast setting, vsa on FastH3. */
    job.sparseRan = graph?.["81"]?.inputs?.selection || null;
    job.draftRan = !!config.video.engines.h3?.draftRecipe && graph?.["12"]?.class_type === config.video.engines.h3.draftRecipe.nodes.decode;
    job.blockCacheRan = graph?.["82"]?.class_type === config.video.engines.h3?.blockCacheRecipe?.node;

    // Generous: a clip is ~25 s warm but the first one after a music render pays
    // to load 29 GB of weights back in.
    /* Scaled to the job, not a flat 15 minutes.
     *
     * The fixed 900 s was fine for the old 864x480 x 56-frame default. At native
     * size, 124 frames and 20 steps a COLD render is ~200 s of model load plus
     * ~660 s of sampling — and a real user job ("dancing girl") hit the ceiling
     * and was killed after eleven minutes of GPU time had already been spent.
     * A deadline exists to catch a hang, so it has to sit well above the honest
     * worst case rather than just above the old one. */
    /* Per ENGINE. Both halves of this were H3-only and both were wrong for LTX:
     *   - alignFrames defaults to H3's n mod 17 == 5, so the deadline was sized
     *     from a frame count the LTX graph never renders;
     *   - the cost curve is fitted to H3, and LTX has no single `steps` at all
     *     (its step count is baked into two literal sigma strings), so scaling
     *     by job.steps/8 is meaningless there. */
    const engine = job.engine || config.video.engine;
    const v = { ...config.video, ...videoEngine(engine) };
    const px = (job.width ?? v.width) * (job.height ?? v.height);
    const frames = alignFrames(job.seconds ?? v.seconds, v.fps, engine);
    const stepScale = engine === "ltx" ? 1 : (job.steps ?? v.steps) / 8;
    const expected = v.costFixedSeconds
      + v.costRate * Math.pow((px * frames) / 1e6, v.costExponent) * stepScale;
    /* The card this PC renders on (cardVendor: the settings first, the live
     * reading where they name no card). */
    const vendor = cardVendor();
    const budgetMs = clipBudgetMs(expected, vendor, videoSpeed.factor(engine), engine);

    /* A MUSIC TOOL ON THE CARD (YuE2 training and the other community tools)
     * runs in its own process and the engine door refuses every run while it
     * does ("Music tools are busy"). Said now, before a restart that would
     * only be wasted, on every card. */
    if (externalMusicWork.owner) {
      job.preflightFailed = true;
      throw new Error(`Music tools are busy: ${externalMusicWork.owner.label}. The clip was not started; queue it again when that tool has finished.`);
    }

    /* A FRESH ENGINE FIRST (config.js video.freeBeforeClip, measured there):
     * a second H3 render in the same engine process spilled into shared
     * memory and ran at half speed, and ComfyUI's /free with unload_models
     * did not bring it back; a new process did. So an engine that has already
     * rendered anything is restarted, same flags, before the clip (about 45
     * s against about 9 minutes lost on an 8-step clip). Nothing is loaded
     * afterwards: the music model is gone, Qwen is not warm. "auto" on AMD,
     * Intel and the CPU, as main has it; on NVIDIA and a card nobody could
     * read only when the person set "always". */
    // Control extraction and sampling share one hold and one engine process.
    if (!job.videoControl && clipNeedsCleanCard(engine, { mode: config.video.freeBeforeClip, vendor })
        && engineDoor.ranSinceStart() > 0 && typeof this.comfy?.restart === "function") {
      /* ...but never under someone else's work. A restart kills whatever the
       * engine is running, so a song rendering at that moment, or a graph an
       * agent sent through the engine door, died with it. Wait until the music
       * queue, the engine's own queue and the rest of the card
       * (otherWorkOnEngine: the door's own runs and holds, a music tool,
       * another art job, a plan mid-step) have nothing running (at most
       * waitForQuietEngine's 20 minutes), and render on the old process if it
       * never frees: slower, but nothing is lost. While it waits the clip is
       * not on the engine, so its Stop ends the wait and touches nothing else
       * (stopCurrent, stopMine: waitingForQuiet). On every card. */
      job.waitingForQuiet = true;
      let free = false;
      try {
        free = await waitForQuietEngine({
          musicBusy: () => !!this.jobs?.current,
          engineQueue: () => engineDoor.queue(),
          otherWork: () => this.#otherWork(job),
          cancelled: () => !!job.cancelled,
          onBusy: (why) => console.log(`  [art] waiting to restart the engine before the ${engine} clip: ${why}`),
        });
      } finally {
        job.waitingForQuiet = false;
      }
      if (job.cancelled) throw new Error(STOPPED_ERROR);
      if (free) {
        console.log(`  [art] restarting the engine before the ${engine} clip (it has rendered ${engineDoor.ranSinceStart()} since it started)`);
        await this.comfy.restart().catch((e) => console.error(`  [art] engine restart failed: ${e.message}`));
        this.jobs.loaded = null;
        this.jobs.artResident = true;
        this.#lastQwen = null;
      } else {
        console.log(`  [art] the engine stayed busy; the ${engine} clip renders without the fresh restart`);
      }
    }

    /* AT MOST TWO SUBMISSIONS, and the second one is rare — see the ENOENT arm
     * below for the only thing that reaches it. The deadline is per attempt
     * because the clock has to start when the engine does. */
    for (let attempt = 0; ; attempt++) {
      /* ⚠ INSIDE THE RETRY LOOP, so the second attempt is a SECOND RUN in the
       * ledger with its own record — which is exactly right. The prefix bump
       * below changes the graph, so the two attempts are genuinely different
       * renders and recording one for both would be the lie. */
      /* A SENTENCE, the raw text behind Details (server/video-plain.js). The
       * person read ComfyUI's JSON here, 900 characters of it. The raw text
       * rides on the job as `errorDetail`; status() carries it on the newest
       * rows, art-wait.js hands both to an agent, and the log and lastError
       * keep it too. Both ways a render fails go through it: a run that
       * finished badly, and a submission the engine refused before it ran
       * (engine/client.js THROWS "ComfyUI rejected the job: ..." for a
       * /prompt 400, a missing file or a value not in a list). */
      const failed = (raw, runId) => {
        const said = plainVideoFailure(raw);
        if (runId && !job.runId) job.runId = runId;
        /* The minors refusal from the engine's own check (the backstop node
         * inside ComfyUI) is already the one sentence: it is said as itself,
         * never as "a file or option it does not have". */
        if (String(raw).includes(REFUSAL)) return new Error(REFUSAL);
        job.errorDetail = said.detail || null;
        job.errorReason = said.reason;
        return new Error(said.sentence);
      };
      if (job.videoControl) {
        if (job.cancelled) throw new Error(STOPPED_ERROR);
        job.controlCpu = false;
        job.controlOutcomeKnown = false;
      }
      const done = await engineDoor.run({
      private: job.private === true,
        graph, actor: job.actor, via: "art.clip",
        cancelled: job.videoControl ? (submittedGraph) => { this.videoControl?.assertSelection?.(job.videoControl, submittedGraph); return !!job.cancelled; } : undefined,
        safetyContext: job.safetyContext, safetyFlags: job.safetyFlags,
        clientId: this.clientId, timeoutMs: budgetMs, pollMs: 1000,
        label: job.title || job.file,
        // Renamed into the clip library below, or resolved to an earlier clip
        // entirely on the cache-hit path — neither name is knowable from here
        // before the POST, so the join is index.js's `generate` seam and runId.
        adopt: false,
      }).catch((err) => {
        if (job.videoControl && /ComfyUI rejected the job:/.test(err?.message || "")) job.controlOutcomeKnown = true;
        /* ⚠ The engine door's minors refusal travels UNCHANGED: its `safety`
         * flag is what wipes the job's words below and answers 422. */
        if (err?.safety) throw err;
        throw failed(String(err?.message || err), err?.runId);
      });
      if (job.videoControl) {
        job.controlOutcomeKnown = videoControlTerminal(done);
        job.controlCpu = job.controlOutcomeKnown;
      }
      job.runId = done.runId;
      if (done.status !== "completed") {
        throw failed(done.error || `the engine did not finish (${done.status})`);
      }
      /* This PC's speed: what really rendered, against the curve's estimate. */
      if (!done.cached) videoSpeed.record(engine, done.runningSec ?? done.elapsedSec, expected);
      // SaveVideo reports under `images` with animated:true, not a `videos` key —
      // the client normalises both into one list, so this no longer has to care.
      const saved = savedClip(done.outputs, graph);
      if (!saved) throw new Error("engine returned no clip");
      const src = path.join(config.outputDir, saved.subfolder || "", saved.file);
      /* Standalone clips have no track to be named after, so they carry a
       * `clip:<id>` pseudo-file. Naming them after that keeps one flat folder
       * and one naming rule for both kinds. */
      const stem = job.file.startsWith("clip:")
        ? job.file.slice(5)
        : job.file.replace(/\.(flac|mp3|opus|wav)$/i, "");
      const name = `${stem}.mp4`;
      try {
        await rename(src, path.join(CLIP_DIR, name));
      } catch (err) {
        if (err.code !== "ENOENT") throw err;
        /* THE CACHE HIT. /history named a file that is not there, which for
         * this graph means one thing: the engine served the render from cache,
         * and the earlier run already moved that file into the library. See the
         * render index at the top of this file for why it happens at all.
         *
         * Re-rendering would be the wrong answer twice over. It would spend a
         * GPU slot proving that identical settings produce an identical clip,
         * and to make the engine actually do it something would have to change
         * — so the clip you got back would no longer be the one you asked for.
         * The honest answer is the clip that graph already made, said out loud. */
        const twin = await cachedRenderFor(key);
        if (twin) {
          job.cacheHit = {
            clip: twin.clip, graph: key,
            renderedAt: twin.at ?? null,
            why: "The engine served this from its cache: the same prompt, seed, size and "
              + "schedule were rendered before, so this IS that clip. Change the seed to vary it.",
          };
          /* The ledger has to carry it too, or the clip's chain says it was
           * generated twice and nothing explains the second one. Not a new
           * event type — a `regen` whose data records what actually happened,
           * which is that no pixels were made. */
          await prov.append("library", {
            actor: "system", type: "regen", asset: `clips/${twin.clip}`,
            data: {
              cacheHit: true, graph: key, engine,
              seed: job.seed ?? null,
              requestedFor: job.file.startsWith("clip:") ? null : job.file,
              note: "identical graph — ComfyUI served the earlier render, no new frames",
            },
          }).catch((e2) => console.error(`  [provenance] event lost (regen/clips/${twin.clip}): ${e2.message}`));
          return twin.clip;
        }
        /* NEITHER PLACE HAS IT. The cache is serving a file the library no
         * longer holds — the person deleted the clip and asked again. Without
         * this the engine would keep handing back that same dead entry for the
         * rest of the process's life, which is the original dead end wearing a
         * different hat. Changing the SAVE prefix invalidates one node, not the
         * sampler, so a warm cache re-saves the very same frames in about a
         * second and a cold one pays for an honest re-render. */
        if (attempt) throw err;
        if (!bumpSavePrefix(graph, Date.now().toString(36).slice(-6))) throw err;
        continue;
      }
      /* Not for a private clip: the graph's hash beside the clip's name is a
       * lookup key for a guessed prompt, the reason a private run's record
       * keeps no graphHash (engine/record.js). It costs that clip a cache hit. */
      if (job.private !== true) await noteRender(key, name, { engine, seed: job.seed ?? null });
      return name;
    }
  }

  /**
   * More frames, more pixels, or both — on a clip that already exists.
   *
   * Two things make this different from #clip. It reads a file rather than a
   * prompt, so the source has to be STAGED into ComfyUI's input directory
   * (`LoadVideo` reads nowhere else). And it is non-destructive: the output is a
   * new clip named for what was done to it, so the original survives an
   * upscale you end up not liking.
   */
  async #enhance(job) {
    await mkdir(CLIP_DIR, { recursive: true });
    const src = path.join(CLIP_DIR, path.basename(job.file));
    await stat(src);                                  // fail early, not mid-render

    /* Staged under a name derived from the SOURCE PATH — not from its bytes, so
     * re-running on the same clip reuses one staging file rather than accreting
     * one per attempt, and a clip name with anything awkward in it cannot reach
     * the graph. Safe because the file is rewritten on every call and removed in
     * `finally`; the hash is a stable short handle, not a cache key. */
    const staged = `aiplay_enh_${createHash("sha1").update(src).digest("hex").slice(0, 10)}${path.extname(src)}`;
    await mkdir(config.inputDir, { recursive: true });
    await writeFile(path.join(config.inputDir, staged), await readFile(src));

    try {
      /* The engine's resident weights go first: an enhance holds whole frame
       * batches in RAM (the 2x upscale of a 5 s clip at 1344x768 is 12 GB),
       * and under --lowvram a video model's weights sit in that same RAM.
       * Measured 2026-09-19: 1.1 GB free with H3 loaded, and the upscale
       * could not allocate. The models reload for the next render. */
      await engineDoor.freeMemory({ unloadModels: true });   // reports rather than throws
      const graph = enhanceGraph({
        file: staged,
        interpolate: job.interpolate || null,
        upscale: job.upscale || null,
        keepAudio: job.keepAudio !== false,
        prefix: "clips/enh",
      });

      /* Interpolation is roughly real time; upscaling is emphatically not, and
       * scales with pixels rather than seconds. Ten minutes plus a minute per
       * megapixel-second, floored at fifteen — the same generosity as #clip and
       * for the same reason: killing a nearly-finished job wastes all of it. */
      const px = (job.srcWidth || 1280) * (job.srcHeight || 704) / 1e6;
      const load = (job.srcSeconds || 10) * px
        * (job.upscale ? 12 : 1) * (job.interpolate?.multiplier || 1);
      const budgetMs = Math.max(900_000, (600 + load * 60) * 1000);

      const done = await engineDoor.run({
      private: job.private === true,
        graph, actor: job.actor, via: "art.enhance",
        clientId: this.clientId, timeoutMs: budgetMs, pollMs: 1000,
        label: `enhance ${path.basename(job.file)}`,
        // Named below after WHAT WAS DONE, with a collision counter — a name
        // that cannot exist before the render finishes.
        adopt: false,
      });
      job.runId = done.runId;
      if (done.status !== "completed") {
        throw new Error(done.error || `the engine did not finish (${done.status})`);
      }
      const saved = savedClip(done.outputs, graph);
      if (!saved) throw new Error("engine returned no clip");
      const out = path.join(config.outputDir, saved.subfolder || "", saved.file);

      /* Named for what was done, so the library reads as a list of versions
       * rather than a list of hashes. Collisions get a counter rather than
       * overwriting — enhancing the same clip twice at the same settings is
       * a re-roll, not a replacement. */
      const stem = path.basename(job.file).replace(/\.(mp4|webm)$/i, "");
      const bits = [];
      if (job.interpolate) bits.push(job.interpolate.slow ? "slowmo" : `${job.interpolate.multiplier}xfps`);
      if (job.upscale) bits.push(job.upscale.label || "upscaled");
      let name = `${stem}_${bits.join("_")}.mp4`;
      for (let i = 2; ; i++) {
        try { await stat(path.join(CLIP_DIR, name)); } catch { break; }
        name = `${stem}_${bits.join("_")}_${i}.mp4`;
      }
      await rename(out, path.join(CLIP_DIR, name));
      return name;
    } finally {
      // The staged copy is disposable and can be large; leaving it behind grows
      // ComfyUI's input folder by the size of every clip ever enhanced.
      await unlink(path.join(config.inputDir, staged)).catch(() => {});

      /* ⚠ Give the frames back, or one upscale costs the machine 15 GB for the
       * rest of the session.
       *
       * MEASURED: after a 2x upscale ComfyUI sat at 14.95 GB resident with an
       * EMPTY queue — its execution cache still holding the frame batch — and
       * 6 GB free was little enough that the browser's own renderer locked up.
       * `free_memory` alone took it to 0.37 GB.
       *
       * Deliberately NOT `unload_models`. That would evict the music engine
       * too, and this app exists around one long-lived warm process; the
       * enhance models are 22 MB and 67 MB, so there is nothing worth
       * reclaiming there anyway. */
      await engineDoor.freeMemory();   // reports rather than throws; never fails a finished job
    }
  }

  /**
   * Restyle an existing clip, keeping its motion.
   *
   * Same staging discipline as #enhance — LTX's `LoadVideo` reads ComfyUI's
   * input directory and nowhere else, so the source is copied in under a
   * derived name and removed afterwards.
   *
   * ⚠ No `/free` call at the end, unlike #enhance. That one holds a whole frame
   * batch at full size and measured 15 GB resident with an empty queue; this
   * runs entirely in latent space and does not. Freeing here would evict the
   * LTX weights and make the next restyle pay the load again.
   */
  async #restyle(job) {
    await mkdir(CLIP_DIR, { recursive: true });
    const src = path.join(CLIP_DIR, path.basename(job.file));
    await stat(src);                                  // fail early, not mid-render

    const staged = `aiplay_rs_${createHash("sha1").update(src).digest("hex").slice(0, 10)}${path.extname(src)}`;
    await mkdir(config.inputDir, { recursive: true });
    await writeFile(path.join(config.inputDir, staged), await readFile(src));

    try {
      const { graph } = restyleGraph({
        file: staged,
        prompt: job.prompt,
        negative: job.negative,
        seed: job.seed,
        width: job.width, height: job.height, seconds: job.seconds,
        guideEvery: job.guideEvery, guideStrength: job.guideStrength,
        strengths: job.strengths || null,
        prefix: "clips/rs",
      });

      // Measured 130-235s for 121 frames depending on guide count. The floor is
      // generous for the same reason it is everywhere else here: killing a
      // nearly-finished render wastes all of it.
      const done = await engineDoor.run({
      private: job.private === true,
        graph, actor: job.actor, via: "art.restyle",
        safetyContext: job.safetyContext, safetyFlags: job.safetyFlags,
        clientId: this.clientId, timeoutMs: 1_800_000, pollMs: 1000,
        label: `restyle ${path.basename(job.file)}`,
        adopt: false,   // named below with a collision counter, as in #enhance
      });
      job.runId = done.runId;
      if (done.status !== "completed") {
        throw new Error(done.error || `the engine did not finish (${done.status})`);
      }
      const saved = savedClip(done.outputs, graph);
      if (!saved) throw new Error("engine returned no clip");
      const out = path.join(config.outputDir, saved.subfolder || "", saved.file);
      const stem = path.basename(job.file).replace(/\.(mp4|webm)$/i, "");
      let name = `${stem}_restyled.mp4`;
      for (let i = 2; ; i++) {
        try { await stat(path.join(CLIP_DIR, name)); } catch { break; }
        name = `${stem}_restyled_${i}.mp4`;
      }
      await rename(out, path.join(CLIP_DIR, name));
      return name;
    } finally {
      await unlink(path.join(config.inputDir, staged)).catch(() => {});
    }
  }

  /**
   * Split a finished track into drums, bass, vocals and other.
   *
   * Runs demucs in the SYSTEM python rather than the ComfyUI venv. That is not
   * incidental: the venv is torch 2.13.0+cu130 and the engine's fused int8
   * kernels depend on that exact build, so letting pip resolve a second tool's
   * torch requirement in there risks a silently 5x slower app. Two environments,
   * one of which is allowed to change.
   *
   * FLAC output because stems are working material — you separate a track in
   * order to do something with it, and re-encoding lossy stems for editing is a
   * poor trade for a few megabytes. Measured: ~12 s for a 30 s track, four stems
   * totalling ~4 MB.
   */
  /*
   * 2026-09-24 (Tika's report: "0% for four minutes, nothing in the log, Stop
   * does nothing, it starts again"). The program is kept on the job so Stop can
   * kill its tree; demucs's own progress bars are read off stderr; the start is
   * logged with the interpreter; and each way it fails has its own sentence
   * instead of "demucs failed — see the console" over a console that said
   * nothing (the stderr tail was printed on the 'exit' path only, and a
   * missing interpreter takes the 'error' path).
   */
  async #separate(job) {
    const src = path.join(config.outputDir, job.file);
    const outRoot = path.join(config.outputDir, "stems");
    await mkdir(outRoot, { recursive: true });
    const model = config.stems.model;
    const python = config.systemPython;

    const run = async (cpu) => {
      const args = ["-m", "demucs", "-n", model, "--flac", "-o", outRoot];
      if (config.stems.twoStems) args.push("--two-stems", "vocals");
      /* "cpu" is saved by the stems setup when this card failed its tensor
       * test; stemsOnCpu is this session's own finding (below). */
      if (cpu) args.push("-d", "cpu");
      args.push(src);
      const meter = demucsMeter({ model });
      const note = (n) => (cpu && n ? `${n} · on the processor` : cpu ? "on the processor" : n);
      job.note = note(null);
      /* Detached on POSIX, so the tree kill reaches demucs's process group;
       * Windows walks the tree with taskkill instead. The environment puts an
       * AIPLAY_FFMPEG folder on PATH: demucs 4.1 writes FLAC through the
       * program named plain "ffmpeg" (music/stems.js demucsEnv). */
      const env = demucsEnv();
      const opts = { windowsHide: true, detached: process.platform !== "win32", ...(env ? { env } : {}) };
      return this.#runChild(job,
        () => (this.spawnPython ? this.spawnPython(config.systemPython, args, opts) : spawn(config.systemPython, args, opts)),
        { onOutput: (text, stream) => {
          const got = meter.feed(text, stream);
          if (!got) return;
          if (this.current === job) this.progress = got.progress;
          job.note = note(got.note);
          this.emit("update");
        } });
    };

    /* The setup's saved verdict counts only for the python it was measured on
     * (stems.devicePython; none recorded = an older save, applied as before),
     * and this session's own finding only for its python and epoch. */
    const cpuSaved = config.stems.device === "cpu"
      && (!config.stems.devicePython || config.stems.devicePython === python);
    const known = this.stemsOnCpu;
    const cpuSession = !!known && known.python === python && known.epoch === stemsPythonEpoch();
    console.log(`  [stems] separating ${job.title} with ${python} (${model}${cpuSaved || cpuSession ? ", on the processor" : ""})`);
    let r = await run(cpuSaved || cpuSession);
    /* A Stop too late to matter (it finished anyway) keeps the work. */
    if (job.cancelled && r.code !== 0) throw new Error(STOPPED_ERROR);
    const said = (res) => stderrTail(res.stderr, 12);
    const logTail = (res) => {
      const tail = said(res);
      console.error(`  [stems] ${python} ${res.spawnError ? `could not start (${res.spawnError.code || res.spawnError.message})` : res.signal ? `was stopped by ${res.signal}` : `exited ${res.code}`}`
        + (tail.length ? `; its stderr ended:\n    ${tail.join("\n    ")}` : ""));
    };
    /* THE CARD ITS PYTORCH CANNOT RUN. A CUDA build without this card's
     * kernels (an RTX 50 under CUDA 12.6 or older) fails on the first tensor.
     * The separation is run again on the processor, and so is every later one
     * in this python until it may have changed; the stems setup is what fixes
     * it for good. */
    if (!r.spawnError && r.code !== 0 && !cpuSaved && !cpuSession && CUDA_ARCH_RE.test(r.stderr)) {
      logTail(r);
      const why = said(r).reverse().find((l) => CUDA_ARCH_RE.test(l)) || "no kernel image for this card";
      this.stemsOnCpu = { python, epoch: stemsPythonEpoch(), why };
      console.error(`  [stems] this python's PyTorch cannot run on the card (${why}); separating ${job.title} on the processor instead`);
      r = await run(true);
      if (job.cancelled && r.code !== 0) throw new Error(STOPPED_ERROR);
    }
    if (r.spawnError) {
      logTail(r);
      if (r.spawnError.code === "ENOENT") {
        throw new Error(`The stem separation python is not at ${python}. Set it in ${STEMS_SETTING_WORDS}, or press "${STEMS_SETUP_BUTTON}".`);
      }
      throw new Error(`Could not start the stem separation python ${python} (${r.spawnError.code || r.spawnError.message}).`);
    }
    if (r.code !== 0) {
      logTail(r);
      if (/No module named ['"]?demucs\b/.test(r.stderr)) {
        throw new Error(`${python} has no demucs (No module named 'demucs'). Press "${STEMS_SETUP_BUTTON}", or run: ${stemsPipLine(python)}`);
      }
      /* demucs 4.1 raises this after every model has run, when it comes to
       * write the FLAC files and finds no ffmpeg (the doors' preflight says it
       * before anything is queued; a job queued without one lands here). */
      if (/requires ffmpeg to be installed/.test(r.stderr)) {
        throw new Error(`demucs separated the song but could not write its FLAC files: the demucs in ${python} writes them with ffmpeg, and none was found on PATH or in AIPLAY_FFMPEG. `
          + "Put ffmpeg on PATH, or name it in AIPLAY_FFMPEG, then start Studio again.");
      }
      const last = said(r).at(-1) || "it printed nothing";
      throw new Error(r.signal && r.code === null
        ? `demucs was stopped by ${r.signal}: ${last}`
        : `demucs stopped with exit code ${r.code}: ${last}`);
    }

    // demucs writes <out>/<model>/<track name without extension>/<stem>.flac
    // (the model it was run with: a Settings change mid-run must not move the folder)
    const stem = job.file.replace(/\.(flac|mp3|opus|wav)$/i, "");
    const dir = path.join(outRoot, model, stem);
    try {
      const names = await readdir(dir);
      return names.filter((n) => n.endsWith(".flac")).map((n) => `${model}/${stem}/${n}`);
    } catch {
      throw new Error("demucs wrote nothing where expected");
    }
  }

  /**
   * Two LRC files — line level and word level.
   *
   * The lyrics are written to a temp FILE rather than passed on argv: they carry
   * newlines, apostrophes and quotes, and shell quoting mangles all three. The
   * same lesson is already recorded in tag_audio.py, which learned it the hard
   * way on its first attempt.
   *
   * If the track already has a separated vocal stem, that is used as the input —
   * a clean vocal aligns better than a full mix — but the stem is never
   * generated just for this. Measured 92.9% word match on a raw mix, so the
   * extra 12 s of separation is not worth forcing.
   */
  async #timeLyrics(job) {
    const lyrics = (job.lyrics || "").trim();
    if (!lyrics) throw new Error("no lyrics to time (instrumental?)");

    const tmp = path.join(config.paths.appData, `lyr_${Date.now()}.txt`);
    await writeFile(tmp, lyrics, "utf8");

    const stem = job.file.replace(/\.(flac|mp3|opus|wav)$/i, "");
    const outStem = path.join(LRC_DIR, stem);
    await mkdir(LRC_DIR, { recursive: true });

    const args = [
      path.join(config.outputDir, job.file),
      tmp,
      outStem,
    ];
    const vocal = path.join(config.outputDir, "stems", config.stems.model, stem, "vocals.flac");
    if (config.lyrics.useVocalStem) {
      try { await stat(vocal); args.push("--vocals", vocal); } catch { /* mix is fine */ }
    }

    try {
      /* server/lrc.js runs server/lrc.py (LRC_SCRIPT, found with fileURLToPath)
       * and turns every failure into a sentence that names its cause. This used
       * to be an inline spawn that kept only stdout and threw "alignment failed"
       * for a missing python, an unopenable script, a native cuDNN abort and a
       * traceback alike: four causes, one message, no way to tell them apart. */
      const info = await runLrc({
        python: config.lyrics.python,
        launch: this.#whisperLaunch(job),
        script: LRC_SCRIPT,
        args,
        env: { ...process.env, AIPLAY_WHISPER_MODEL: config.lyrics.model },
        model: config.lyrics.model,
      });
      return { lrc: `${stem}.lrc`, wordLrc: `${stem}.word.lrc`, ...info };
    } finally {
      unlink(tmp).catch(() => {});
    }
  }

  /* How timed lyrics and a transcription start the whisper python.
   * config.lyrics.python is the interpreter scripts/extras_setup.mjs tells
   * people to install into; server/docs_test.js pairs that claim with this spawn.
   * The program is kept on the job, so Stop kills its tree the way it kills a
   * separation's (it had the same hole: whisper ran on after Stop). A stopped
   * job starts nothing more, and that includes runLrc's second, CPU run after a
   * GPU crash. Detached on POSIX for the group kill. */
  #whisperLaunch(job) {
    return (argv, opts) => {
      if (job.cancelled) throw Object.assign(new Error("stopped before it started"), { code: "STOPPED" });
      const o = { ...opts, detached: process.platform !== "win32" };
      return this.#adopt(job, this.spawnPython ? this.spawnPython(config.lyrics.python, argv, o) : spawn(config.lyrics.python, argv, o));
    };
  }

  /**
   * A transcription somebody asked for (kind "whisper"): server/whisper_run.py over
   * any file, in the same python, with the same model and the same failure
   * sentences as timed lyrics (server/lrc.js runLrc). `job.whisper` was
   * validated and resolved by server/whisper.js: absolute input and vocal
   * paths, the known lyrics, and the LRC stem when files were asked for.
   */
  async #transcribe(job) {
    const w = job.whisper || {};
    if (!w.input) throw new Error("nothing to transcribe (no input file)");
    let tmp = null;
    if (w.lyrics) {
      tmp = path.join(config.paths.appData, `whisper_${job.id}_${Date.now()}.txt`);
      await writeFile(tmp, w.lyrics, "utf8");
    }
    if (w.outStem) await mkdir(path.dirname(w.outStem), { recursive: true });
    try {
      return await runLrc({
        python: config.lyrics.python,
        launch: this.#whisperLaunch(job),
        script: WHISPER_SCRIPT,
        args: whisperArgs({ input: w.input, lyricsFile: tmp, outStem: w.outStem, language: w.language, words: w.words, vocals: w.vocals }),
        env: { ...process.env, AIPLAY_WHISPER_MODEL: config.lyrics.model },
        model: config.lyrics.model,
      });
    } finally {
      if (tmp) unlink(tmp).catch(() => {});
    }
  }

  /** Covers already on disk, so restarts do not redraw what exists. */
  async existing() {
    try {
      const names = await readdir(COVER_DIR);
      return new Set(names.filter((n) => n.endsWith(".png")));
    } catch {
      return new Set();
    }
  }

  /** Queue every library track that has no cover yet. The overnight case. */
  async backfill(tracks) {
    const have = await this.existing();
    let n = 0;
    for (const t of tracks) {
      const stem = t.file.replace(/\.(flac|mp3|opus|wav)$/i, "");
      if (have.has(`${stem}.png`)) continue;
      if (this.request({ file: t.file, caption: t.caption, title: t.title, seed: t.seed, lyrics: t.lyrics })) n++;
    }
    return n;
  }
}

export const coverPathFor = (file) => {
  const stem = String(file).replace(/\.(flac|mp3|opus|wav)$/i, "");
  return path.join(COVER_DIR, `${stem}.png`);
};

export const coverNameFor = (file) =>
  `${String(file).replace(/\.(flac|mp3|opus|wav)$/i, "")}.png`;

export { COVER_DIR, LRC_DIR, CLIP_DIR, IMAGE_DIR };
