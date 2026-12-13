/**
 * DAW — the project store. P0-1 of the DAW plan (daw_research REPORT §7/§14).
 *
 * One JSON document per project:
 *   <outputDir>/daw/<slug>/project.json
 *   <outputDir>/daw/<slug>/cache/        rendered bar-region audio, disposable
 *
 * SINGLE WRITER, the same discipline as server/vfx/store.js and for the same
 * reason: HTTP routes, MCP tools and a render that finishes at some arbitrary
 * moment all write here. Every mutation goes through one promise chain per
 * slug and lands via write-temp-then-rename, and updatedAt bumps MONOTONICALLY
 * (the frame-cache lesson: Date.now() has millisecond resolution, and a stale
 * region served for a fresh edit is the worst failure this subsystem has).
 *
 * ── TIME IS MUSICAL, §12 of the report — the day-one requirement ──────────
 *
 * Meter and tempo are FIRST-CLASS EVENT LISTS on the project; a bar is a
 * DERIVED object. Nothing in this file, the routes, or the MCP tools assumes
 * bars are equal length or four beats. Seconds exist only at the render
 * boundary (regionsOf / posToSeconds, called when a job is built).
 *
 *   meterMap: [{ atBar: 1, num: 4, den: 4 }, { atBar: 17, num: 7, den: 8 }]
 *   tempoMap: [{ atBar: 1, bpm: 120 }]           bpm is QUARTER-NOTE bpm
 *
 * A position is `{ bar, beat, tick }`: bar and beat 1-based, tick 0..959.
 * TICKS_PER_BEAT = 960 where a BEAT is the meter's DENOMINATOR unit — a
 * quarter in 4/4, an eighth in 7/8 — so `bar 3, beat 2` always names what a
 * musician counting the bar would call "two", and a 7/8 bar has exactly 7
 * beats of 960 ticks. Tempo, by contrast, is pinned to the QUARTER NOTE (the
 * MIDI SMF convention): 120 bpm means quarters last 500 ms in every meter, so
 * a 4/4→7/8 change does not silently halve the pulse. The two conventions
 * meet in one line: a beat in x/den lasts (4/den) quarters.
 *
 * Durations (`durTicks`) are in ticks of the LOCAL beat unit and are walked
 * through the meter map bar by bar, so a note that crosses a meter change is
 * exactly as long as the bars it crosses say it is.
 *
 * ── A CLIP IS THE CONTAINER THAT DECIDES WHAT SOUNDS (agent/dawparity) ────
 *
 * `fromBar`/`toBar` are not decoration. A note whose bar falls outside its
 * clip's range is STORED and SILENT: noteEvents skips it, so it leaves every
 * region hash, and widening the clip again brings it back unchanged. That is
 * what makes shrinking a clip non-destructive (the Ableton bargain: hidden,
 * not deleted) and what makes a resize a real edit the dirty-region diff can
 * see. Moving a clip moves its notes with it — see shiftClipNotes.
 *
 * ── DIRTY REGIONS ARE CONTENT HASHES ──────────────────────────────────────
 *
 * The render is chunked into fixed REGION_BARS-bar regions. Each region's
 * identity is a sha1 over everything that can reach its samples: the region's
 * absolute sample window, and every note whose SOUNDING interval — start to
 * end-plus-instrument-tail — intersects it, with the note's absolute sample
 * placement, pitch, velocity, instrument, track gain and seed. An edit in bar
 * 9 changes only the hashes of the regions bar 9's sound can reach; every
 * other region keeps its hash and therefore its cache file. There is no
 * separate "mark dirty" bookkeeping to drift out of sync with the truth —
 * the hash IS the dirty bit, and diffing hashes before/after a mutation is
 * how the routes answer "what did this edit touch".
 */
import { readFileSync } from "node:fs";
import { readFile, writeFile, mkdir, readdir, rm, mkdtemp, lstat } from "node:fs/promises";
import { renameAtomic } from "../fs-atomic.js";
import { createUniqueProject } from "../project-create.js";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { randomUUID, createHash } from "node:crypto";
import { config } from "../config.js";
/* CHAIN STAGE (agent/dawrack): the mixer model lives in mixer.js — this file
 * only calls its migrate/audibility/reach/signature hooks so the dirty-region
 * truth stays in one place. A fully default mixer must leave every hash
 * byte-identical to P0's; mixer_test.js pins that. */
import {
  migrateTrackMixer, migrateDocMixer, mixerAudible, mixerReach, mixerSigBundle,
} from "./mixer.js";

export const DAW_DIR = (outputDir = config.outputDir) => path.join(outputDir, "daw");
export const projectDir = (slug) => path.join(DAW_DIR(), slug);
export const cacheDir = (slug) => path.join(projectDir(slug), "cache");
/* [DAWREC] where a project's recorded takes, imports and comps live —
 * write-once files (tk_/imp_/cmp_ names are minted, never reused), so the
 * file NAME is the content identity the region hasher leans on. */
export const audioDir = (slug) => path.join(projectDir(slug), "audio");
const docPath = (slug) => path.join(projectDir(slug), "project.json");

/** Document version. Bump only with a migration in `migrate()`. */
export const DOC_VERSION = 1;

/* ─────────────────────────────────────────────── the vocabulary and limits */

export const TICKS_PER_BEAT = 960;
export const SR = 48000;               // the render boundary's sample rate
export const REGION_BARS = 4;          // the dirty-render chunk, ≤ the 1 s gate's range

/* ── THE PATCH TABLE — server/daw/patches.json, read by BOTH sides ────────
 *
 * One manifest is the whole vocabulary: registry rows (family, label,
 * licence, attribution) AND engine facts (backend kind, file, tail).
 * server/daw/instruments.py reads the same file, so a patch added on one
 * side only cannot exist; engine.py's probe reports the python view
 * (patch_tails) and the e2e holds the two views to byte-equality. */
const HERE_DIR = path.dirname(fileURLToPath(import.meta.url));
export const PATCH_MANIFEST = JSON.parse(
  readFileSync(path.join(HERE_DIR, "patches.json"), "utf8"));
export const PATCHES = PATCH_MANIFEST.patches;

/** Patch ids a track may hold: everything that can render. `generate` rows
 * exist in the registry so the gap has a name, but refuse assignment with
 * their own honest message (routes surface it). */
export const PATCH_IDS = Object.keys(PATCHES).filter((p) => PATCHES[p].kind !== "generate");

/** The P0 prototype synths — still first-class patches (zero-download sound). */
export const INSTRUMENTS = Object.keys(PATCHES).filter((p) => PATCHES[p].kind === "builtin");

/**
 * How long each patch can still be heard AFTER its note ends, seconds.
 * This is the region hasher's reach: a note in bar 4 whose tail crosses into
 * bar 5 must dirty bar 5's region too. Derived from the manifest — the same
 * numbers instruments.py gates every voice to (the seam-equality proof
 * depends on a voice being EXACTLY silent past this bound); probe reports
 * the python view so the e2e can assert the two tables agree.
 */
export const TAILS = Object.fromEntries(
  PATCH_IDS.map((p) => [p, PATCHES[p].tail]));

/** Instrument params a track may carry — anything else is dropped on write.
 * These reach the engine per note and are part of every region hash. */
export function normParams(params, patch) {
  const src = params && typeof params === "object" ? params : {};
  const out = {};
  if (src.transpose !== undefined) {
    const t = clampInt(num(src.transpose, 0), -48, 48);
    if (t) out.transpose = t;
  }
  if (src.gain_db !== undefined) {
    const g = clamp(num(src.gain_db, 0), -24, 24);
    if (g) out.gain_db = g;
  }
  if (PATCHES[patch]?.gm_programs) {
    if (src.program !== undefined) out.program = clampInt(num(src.program, 0), 0, 127);
    if (src.drum_kit) out.drum_kit = true;
  }
  /* ── PER-PATCH KNOBS (the drum machines) ────────────────────────────────
   * A patch may DECLARE its own params in patches.json — min, max, default,
   * unit, doc — and those are the only extra keys accepted for it. The same
   * table is what drums.py clamps against and what daw_patches publishes, so
   * a knob cannot exist on one side only.
   *
   * Two rules keep the region hash stable. A value equal to the declared
   * default is DROPPED, so an untouched track still hashes as {} exactly as
   * it did before this table existed; and every value is rounded to 4
   * decimals, so a float that arrived as 0.30000000000000004 cannot re-hash
   * a region that nothing about the music changed. */
  const spec = PATCHES[patch]?.params;
  if (spec) {
    for (const [key, s] of Object.entries(spec)) {
      if (src[key] === undefined) continue;
      const d = Number(s.default);
      const v = Math.round(clamp(num(src[key], d), Number(s.min), Number(s.max)) * 1e4) / 1e4;
      if (v !== d) out[key] = v;
    }
  }
  return out;
}

export const LIMITS = {
  lengthBars: 256,
  tracks: 32,
  clipsPerTrack: 64,
  notesPerClip: 4096,
  meterNum: [1, 32],
  meterDen: [1, 2, 4, 8, 16, 32],       // the legal denominators
  bpm: [20, 400],
  pitch: [0, 127],
  vel: [1, 127],
  durTicks: [1, TICKS_PER_BEAT * 256],
  gainDb: [-48, 12],
  ledger: 300,
  /* [DAWREC] the capture additions. shiftSamples is the fine (sub-tick)
   * placement: latency compensation and sample-anchored comps both live
   * there, bounded at ±1 h of project audio (a comp anchored at 1.1.0
   * carries its whole absolute start in the shift, so the bound must cover
   * the longest legal project, not just a latency offset). */
  audioClipsPerTrack: 64,
  takesPerTrack: 64,
  shiftSamples: [-3600 * SR, 3600 * SR],
};

/* ─────────────────────────────────────────────────────────────── identity */

export function slugify(title) {
  const base = String(title || "")
    .toLowerCase()
    .replace(/['"]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
  return base || "untitled";
}

/* Four hex digits collided between two tracks in one arranged song. Keep the
 * old call shape, but give every new DAW object at least 48 random bits. Old
 * project IDs remain readable; only IDs minted from now on grow longer. */
export const newId = (prefix, n = 12) =>
  `${prefix}_${randomUUID().replace(/-/g, "").slice(0, Math.max(12, n))}`;

/* A collision must still never enter a document, even if a random source (or
 * a test) returns the same candidate twice. Call inside the project's writer. */
export function uniqueId(candidate, used, mint) {
  const taken = new Set(used);
  let id = candidate;
  while (taken.has(id)) id = mint();
  return id;
}

export const clamp = (v, lo, hi) => Math.min(Math.max(Number(v), lo), hi);
export const clampInt = (v, lo, hi) => Math.round(clamp(v, lo, hi));
const num = (v, fallback) => (Number.isFinite(Number(v)) ? Number(v) : fallback);

/* ─────────────────────────────────────────────────────── blank documents */

export function blankProject(name, opts = {}) {
  const now = Date.now();
  const title = String(name || "Untitled").slice(0, 80);
  return {
    v: DOC_VERSION,
    id: newId("prj", 6),
    slug: slugify(title),
    name: title,
    sr: SR,
    lengthBars: clampInt(num(opts.lengthBars, 16), 1, LIMITS.lengthBars),
    meterMap: [{
      atBar: 1,
      num: clampInt(num(opts.num, 4), LIMITS.meterNum[0], LIMITS.meterNum[1]),
      den: LIMITS.meterDen.includes(Number(opts.den)) ? Number(opts.den) : 4,
    }],
    tempoMap: [{ atBar: 1, bpm: clamp(num(opts.bpm, 120), LIMITS.bpm[0], LIMITS.bpm[1]) }],
    tracks: [],
    /* CHAIN STAGE: return tracks and the master chain (mixer.js migrates). */
    returns: [],
    /* `stereo: true` — a NEW project renders each voice's own channels through
     * the rack (a unison lead's spread, a sampled piano's image) instead of
     * the (L+R)/2 fold rack.py still defaults to. It is set HERE and only
     * here because the fold is the byte-identical past: an existing document
     * has no `stereo` key, migrate leaves it that way, and its cached regions
     * and pinned bounces survive an engine commit. An old project opts in
     * with mixer_set target=master stereo=true (every region re-renders).
     * `outputMode: transparent` gives new projects unity post-master output.
     * Missing mode in a saved document keeps the original soft clip.
     * `target_lufs` is absent: a bounce aims at a loudness only when asked. */
    master: { inserts: [], fader: 0, stereo: true, outputMode: "transparent" },
    /* New songs open on the bottom mixer with the browser/device dock folded.
     * Normalize into fresh nested objects; legacy migration keeps its old view. */
    view: normalizeView({ ...VIEW_PRESET_VALUES.deck, preset: "deck" }),
    /* Every mutation appends here with its author — `by: "agent" | "user"` —
     * the dual-control ledger §13a asks for. Stored, shown nowhere yet. */
    ledger: [],
    createdAt: now,
    updatedAt: now,
  };
}

export function blankTrack(name, instrument, patch = {}) {
  const pid = typeof instrument === "object" ? instrument?.patch : instrument;
  const chosen = PATCH_IDS.includes(pid) ? pid : "pluck";
  return {
    id: newId("trk"),
    name: String(name || chosen || "track").slice(0, 80),
    /* A track's instrument is { patch, params }: the patch id from the
     * registry plus per-track params (transpose, gain_db, and program/
     * drum_kit for the GM bank). Both halves reach the engine per note and
     * both are hashed — an instrument change dirties what it re-voices. */
    instrument: {
      patch: chosen,
      params: normParams(typeof instrument === "object" ? instrument?.params : patch.params, chosen),
    },
    gainDb: 0,
    mute: false,
    /* CHAIN STAGE: the mixer strip (mixer.js owns the shapes and limits). */
    inserts: [],
    fader: 0,
    pan: 0,
    solo: false,
    sends: [],
    clips: [],
    /* [DAWREC] the capture surfaces. armed is transport state (never hashed,
     * never dirties a region); audioClips render, takes only audition. */
    armed: false,
    audioClips: [],
    takes: [],
    ...patch,
  };
}

/**
 * [DAWREC] An audio clip: a file placed on the timeline. Placement is one
 * formula everywhere —
 *
 *   startSample = round(posToSeconds({bar,beat,tick}) * sr) + shiftSamples
 *
 * — a MUSICAL anchor plus a SIGNED sample shift. A recorded take's clip uses
 * the anchor it was recorded at and shift = −(calibrated latency); an import
 * uses the anchor it was dropped at and shift 0; a comp anchors at 1.1.0 and
 * carries its absolute start in the shift. offsetSamples trims into the
 * file; durSamples is how much of it plays (stamped from the decode at
 * creation — the store never opens audio files).
 */
export function blankAudioClip(file, patch = {}) {
  const c = {
    id: newId("aud", 6),
    name: "audio",
    file: String(file),
    bar: 1, beat: 1, tick: 0,
    shiftSamples: 0,
    offsetSamples: 0,
    durSamples: 1,
    gainDb: 0,
    ...patch,
  };
  c.name = String(c.name || "audio").slice(0, 80);
  c.by = patch.by === "agent" ? "agent" : "user";
  return c;
}

/** [DAWREC] A take: a captured lane entry. Same placement formula as a clip;
 * takes never render into the mix — they audition, and comps flatten them. */
export function blankTake(file, patch = {}) {
  const t = {
    id: newId("tk", 6),
    name: "take",
    file: String(file),
    bar: 1, beat: 1, tick: 0,
    shiftSamples: 0,
    samples: 0,
    sr: SR,
    device: "",
    recordedAt: Date.now(),
    ...patch,
  };
  t.name = String(t.name || "take").slice(0, 80);
  t.device = String(t.device || "").slice(0, 120);
  t.by = patch.by === "agent" ? "agent" : "user";
  return t;
}

export function blankClip(fromBar, toBar, patch = {}) {
  return {
    id: newId("clp"),
    name: String(patch.name || "clip").slice(0, 80),
    fromBar: Math.max(1, Math.round(fromBar)),
    toBar: Math.max(1, Math.round(toBar)),
    notes: [],
  };
}

/* ─────────────────── clip bounds: the container rule, in three helpers ────
 *
 * (agent/dawparity — the write-once gap. `add_clip` set fromBar/toBar and
 * nothing could ever change them again, so a MIDI clip could only be moved
 * by dragging every note inside it one at a time.)
 */

/** Does this note sound? Only if its bar is inside its clip. */
export const noteInClip = (clip, n) => n.bar >= clip.fromBar && n.bar <= clip.toBar;

/** How many of a clip's notes are currently stored-but-silent. */
export const notesOutsideClip = (clip) =>
  clip.notes.reduce((a, n) => a + (noteInClip(clip, n) ? 0 : 1), 0);

/**
 * Move every note in a clip by `deltaBars` — the way every DAW moves a clip:
 * the notes ride along, keeping their beat and tick.
 *
 * The one place that cannot be a straight `bar += delta` is MIXED METER: beat
 * 7 exists in a 7/8 bar and does not in a 4/4 one. Rather than store a
 * position the document's own normPos would refuse — which would sound a beat
 * and a half late, in the NEXT bar's time — the beat is CLAMPED to the
 * destination bar's last beat and counted, so a lossy move says so out loud.
 *
 * Bars below 1 clamp to 1. Bars past the project's end are kept as they are:
 * a note pushed off the end is stored, silent (noteEvents skips it), and
 * comes back if the project is lengthened — the same bargain as the clip
 * bound above.
 */
export function shiftClipNotes(doc, clip, deltaBars) {
  const d = Math.round(Number(deltaBars) || 0);
  if (!d || !clip.notes.length) return { moved: 0, clamped: 0 };
  let maxBar = doc.lengthBars;
  for (const n of clip.notes) maxBar = Math.max(maxBar, Math.max(1, n.bar + d));
  const rows = buildTimeline(doc, maxBar);
  let moved = 0, clamped = 0;
  for (const n of clip.notes) {
    const bar = Math.max(1, n.bar + d);
    const row = rows[Math.min(bar, rows.length) - 1];
    if (n.beat > row.num) { n.beat = row.num; clamped++; }
    n.bar = bar;
    moved++;
  }
  return { moved, clamped };
}

/* ──────────────────────────────────────────── the single-writer queue */

const chains = new Map();

function enqueue(slug, fn) {
  const prev = chains.get(slug) ?? Promise.resolve();
  const next = prev.then(fn, fn);
  chains.set(slug, next.then(() => {}, () => {}));
  return next;
}

async function writeDoc(slug, doc, outputDir) {
  const project = path.join(DAW_DIR(outputDir), slug);
  const destination = path.join(project, "project.json");
  await mkdir(project, { recursive: true });
  const tmp = destination + `.tmp-${process.pid}`;
  await writeFile(tmp, JSON.stringify(doc, null, 2), "utf8");
  await renameAtomic(tmp, destination);
  return doc;
}

/* renameAtomic (rename, but survivable on Windows) lives in server/fs-atomic.js
 * now, so the library's tag rewrite retries the same way these saves do. */

/* ─────────────────────────────────────────────────────────────── migrate */

/**
 * Repair rather than reject, the house rule: a project with one malformed
 * note should open with that note sane, not refuse to open at all. What
 * cannot be repaired (a missing id) is minted; nonsense falls back.
 * Normalised FIELD-BY-FIELD, never by rebuilding the doc from a key list —
 * that is how five fields have been silently erased in this repo before.
 */
export function migrate(doc) {
  if (!doc || typeof doc !== "object") return null;
  doc.v = DOC_VERSION;
  doc.id ||= newId("prj", 6);
  doc.name = String(doc.name ?? "Untitled").slice(0, 80);
  doc.slug ||= slugify(doc.name);
  doc.sr = SR;                                 // one rate; not negotiable in v0
  doc.lengthBars = clampInt(num(doc.lengthBars, 16), 1, LIMITS.lengthBars);

  /* The meter map: sorted, deduplicated by bar, and ALWAYS anchored at bar 1 —
   * a map whose first event is at bar 5 leaves bars 1-4 meterless, which is
   * not a meter map, it is a bug the whole timeline would be derived from. */
  doc.meterMap = normalizeMeterMap(doc.meterMap);
  doc.tempoMap = normalizeTempoMap(doc.tempoMap);

  if (!Array.isArray(doc.ledger)) doc.ledger = [];
  doc.ledger = doc.ledger.slice(0, LIMITS.ledger);

  if (!Array.isArray(doc.tracks)) doc.tracks = [];
  doc.tracks = doc.tracks.filter(Boolean).slice(0, LIMITS.tracks).map((t) => migrateTrack(t, doc));

  migrateDocMixer(doc);                     // CHAIN STAGE: returns + master

  doc.view = normalizeView(doc.view);       // where the panels are, per project

  doc.createdAt = num(doc.createdAt, Date.now());
  doc.updatedAt = num(doc.updatedAt, doc.createdAt);
  return doc;
}

/* WHERE THE PANELS ARE — carried by the project, not by the browser.
 *
 * ⚠ migrate() PRESERVES KEYS IT DOES NOT KNOW, so `doc.view` would round-trip
 * with no code here at all. That is exactly why this exists: an unvalidated
 * pocket in a document that both an agent and a page write is a pocket that
 * eventually holds nonsense, and the first symptom is a layout the person
 * cannot get back out of because the control that would fix it is off-screen.
 *
 * Every bound below is a measurement, and one of them was measured twice.
 *
 * ⚠ 280 IS THE DECK FLOOR BECAUSE OF THE FULL STRIP, NOT THE COMPACT ONE. The
 * first number here was 260, taken with compact strips — and compact is the
 * SHORT variant: it drops the patch line, the sends and the pan readout. Turn it
 * off, which is one click, and at 260 the strip overruns its scroller by 14px
 * with .d-strip set to overflow:hidden, so every strip is quietly cut off at the
 * bottom. A bound that only holds in one of two modes is not a bound. Measured
 * on the full strip: fixed rows 89 + padding 11 + gaps 24 + the fader's own
 * floor 108 = 232, plus 31 of deck chrome = 263; 280 is where walking it up
 * actually cleared, at -6px overrun with 25 of 25 solo/mute/arm buttons
 * hit-testing to themselves. It costs a compact deck 51px it could have used,
 * which is the right trade against a mode that silently clips every strip.
 *
 * 108 is where the nine dB labels at 9px start to collide. 640 is where the
 * mixer becomes wider than the arrangement, which is not a mixing layout, it is
 * a mistake somebody can save and then live with.
 *
 * The presets are named for WHAT THEY DO, not for whose product they resemble —
 * same reason the keymap profiles are `ctrl` / `fkeys` / `numeric`. */
export const VIEW_PRESETS = ["default", "deck", "wide"];

/* WHAT EACH PRESET IS, AND WHAT IT COSTS.
 *
 * `default`  browser left, mixer as a right column, dock along the bottom.
 *            Everything reachable, and with more than about four tracks the
 *            mixer column shows a few strips and scrolls for the rest.
 *
 * `deck`     the mixer moves to a deck ACROSS THE BOTTOM and the browser folds.
 *            This is the shape that fits a whole song's channels at once —
 *            measured: a 1920 window holds fourteen compact strips in a deck
 *            against three in a 268px column. COSTS: the instrument browser and
 *            the bottom dock (chain, analysis, the Ear) are a click away rather
 *            than on screen, and the deck takes 300px off the arrangement.
 *
 * `wide`     both side panels folded, mixer folded, dock folded. Nothing but
 *            the arrangement and the piano roll. COSTS: everything else, and it
 *            is meant to — it is the layout for writing notes, not for mixing.
 *
 * ⚠ faderH MOVES WITH THE MODE. A deck is 300px tall and a 180px fader inside
 * one leaves 120px for the name, the meter numbers, the pan and the buttons,
 * which does not fit — measured, the solo/mute/arm row lands below the visible
 * area and .d-strip is overflow:hidden, so it is not merely ugly, it is not
 * clickable. 132 is what a 300px deck can actually afford. */
export const VIEW_PRESET_VALUES = {
  default: {
    mixer: { mode: "side", width: 268, height: 300, folded: false, compact: false },
    browser: { width: 236, folded: false },
    dock: { folded: false },
    faderH: 180,
  },
  deck: {
    /* Wider than the default column on purpose: in deck mode this is the width
     * the column REVERTS to when somebody switches back, and 268 was measured
     * as the value that shows three of nine. */
    mixer: { mode: "deck", width: 420, height: 300, folded: false, compact: true },
    browser: { width: 236, folded: true },
    dock: { folded: true },
    faderH: 132,
  },
  wide: {
    mixer: { mode: "side", width: 268, height: 300, folded: true, compact: false },
    browser: { width: 236, folded: true },
    dock: { folded: true },
    faderH: 180,
  },
};

export function normalizeView(v) {
  const o = (v && typeof v === "object") ? v : {};
  const mx = (o.mixer && typeof o.mixer === "object") ? o.mixer : {};
  const br = (o.browser && typeof o.browser === "object") ? o.browser : {};
  const dk = (o.dock && typeof o.dock === "object") ? o.dock : {};
  return {
    preset: VIEW_PRESETS.includes(o.preset) ? o.preset : "default",
    mixer: {
      /* side = a column on the right, deck = across the bottom. The deck is
       * what fits fourteen strips where the column fits three. */
      mode: mx.mode === "deck" ? "deck" : "side",
      width: clampInt(num(mx.width, 268), 180, 640),
      height: clampInt(num(mx.height, 300), 280, 520),
      folded: mx.folded === true,
      compact: mx.compact === true,
    },
    browser: {
      width: clampInt(num(br.width, 236), 160, 480),
      folded: br.folded === true,
    },
    dock: { folded: dk.folded === true },
    faderH: clampInt(num(o.faderH, 180), 108, 320),
  };
}

export function normalizeMeterMap(list) {
  const rows = (Array.isArray(list) ? list : [])
    .filter((m) => m && Number.isFinite(Number(m.atBar)))
    .map((m) => ({
      atBar: Math.max(1, Math.round(Number(m.atBar))),
      num: clampInt(num(m.num, 4), LIMITS.meterNum[0], LIMITS.meterNum[1]),
      den: LIMITS.meterDen.includes(Number(m.den)) ? Number(m.den) : 4,
    }))
    .sort((a, b) => a.atBar - b.atBar);
  const dedup = [];
  for (const r of rows) {
    if (dedup.length && dedup[dedup.length - 1].atBar === r.atBar) dedup[dedup.length - 1] = r;
    else dedup.push(r);
  }
  if (!dedup.length || dedup[0].atBar !== 1) dedup.unshift({ atBar: 1, num: 4, den: 4 });
  return dedup;
}

export function normalizeTempoMap(list) {
  const rows = (Array.isArray(list) ? list : [])
    .filter((m) => m && Number.isFinite(Number(m.atBar)))
    .map((m) => ({
      atBar: Math.max(1, Math.round(Number(m.atBar))),
      bpm: clamp(num(m.bpm, 120), LIMITS.bpm[0], LIMITS.bpm[1]),
    }))
    .sort((a, b) => a.atBar - b.atBar);
  const dedup = [];
  for (const r of rows) {
    if (dedup.length && dedup[dedup.length - 1].atBar === r.atBar) dedup[dedup.length - 1] = r;
    else dedup.push(r);
  }
  if (!dedup.length || dedup[0].atBar !== 1) dedup.unshift({ atBar: 1, bpm: 120 });
  return dedup;
}

function migrateTrack(t, doc) {
  t.id ||= newId("trk");
  t.name = String(t.name ?? "track").slice(0, 80);
  /* P0 documents stored a bare string; the palette stores { patch, params }.
   * Repair either shape; an unknown patch falls back to the P0 pluck. */
  const pid = typeof t.instrument === "object" && t.instrument
    ? t.instrument.patch : t.instrument;
  t.instrument = {
    patch: PATCH_IDS.includes(pid) ? pid : "pluck",
    params: normParams(typeof t.instrument === "object" ? t.instrument?.params : undefined,
      PATCH_IDS.includes(pid) ? pid : "pluck"),
  };
  t.gainDb = clamp(num(t.gainDb, 0), LIMITS.gainDb[0], LIMITS.gainDb[1]);
  t.mute = !!t.mute;
  /* An OPTIONAL colour index into the page's palette. Absent means "take the
   * one my position implies", which is what both hands compute when nobody
   * has chosen — so the field only ever exists because a human picked it, and
   * a document that never had one stays byte-identical through a migrate. */
  if (t.colour === undefined || t.colour === null) delete t.colour;
  else t.colour = clampInt(t.colour, 0, 15);
  migrateTrackMixer(t);                     // CHAIN STAGE: inserts/fader/pan/sends
  if (!Array.isArray(t.clips)) t.clips = [];
  t.clips = t.clips.filter(Boolean).slice(0, LIMITS.clipsPerTrack).map((c) => migrateClip(c, doc));
  /* [DAWREC] the capture fields, same repair-not-reject rule. A clip or take
   * whose file name is unusable is dropped — a row that cannot name its
   * samples names nothing. */
  t.armed = !!t.armed;
  if (!Array.isArray(t.audioClips)) t.audioClips = [];
  t.audioClips = t.audioClips.filter((c) => c && typeof c.file === "string" && c.file)
    .slice(0, LIMITS.audioClipsPerTrack).map((c) => migrateAudioClip(c));
  if (!Array.isArray(t.takes)) t.takes = [];
  t.takes = t.takes.filter((k) => k && typeof k.file === "string" && k.file)
    .slice(0, LIMITS.takesPerTrack).map((k) => migrateTake(k));
  return t;
}

/* [DAWREC] */
function migrateAudioClip(c) {
  c.id ||= newId("aud", 6);
  c.name = String(c.name ?? "audio").slice(0, 80);
  c.file = String(c.file);
  c.bar = Math.max(1, Math.round(num(c.bar, 1)));
  c.beat = Math.max(1, Math.round(num(c.beat, 1)));
  c.tick = clampInt(num(c.tick, 0), 0, TICKS_PER_BEAT - 1);
  c.shiftSamples = clampInt(num(c.shiftSamples, 0), LIMITS.shiftSamples[0], LIMITS.shiftSamples[1]);
  c.offsetSamples = Math.max(0, Math.round(num(c.offsetSamples, 0)));
  c.durSamples = Math.max(1, Math.round(num(c.durSamples, 1)));
  c.gainDb = clamp(num(c.gainDb, 0), LIMITS.gainDb[0], LIMITS.gainDb[1]);
  c.by = c.by === "agent" ? "agent" : "user";
  return c;
}

/* [DAWREC] */
function migrateTake(k) {
  k.id ||= newId("tk", 6);
  k.name = String(k.name ?? "take").slice(0, 80);
  k.file = String(k.file);
  k.bar = Math.max(1, Math.round(num(k.bar, 1)));
  k.beat = Math.max(1, Math.round(num(k.beat, 1)));
  k.tick = clampInt(num(k.tick, 0), 0, TICKS_PER_BEAT - 1);
  k.shiftSamples = clampInt(num(k.shiftSamples, 0), LIMITS.shiftSamples[0], LIMITS.shiftSamples[1]);
  k.samples = Math.max(0, Math.round(num(k.samples, 0)));
  k.sr = Math.max(1, Math.round(num(k.sr, SR)));
  k.device = String(k.device ?? "").slice(0, 120);
  k.by = k.by === "agent" ? "agent" : "user";
  k.recordedAt = num(k.recordedAt, Date.now());
  return k;
}

function migrateClip(c, doc) {
  c.id ||= newId("clp");
  c.name = String(c.name ?? "clip").slice(0, 80);
  c.fromBar = clampInt(num(c.fromBar, 1), 1, LIMITS.lengthBars);
  c.toBar = clampInt(num(c.toBar, c.fromBar), c.fromBar, LIMITS.lengthBars);
  if (!Array.isArray(c.notes)) c.notes = [];
  c.notes = c.notes.filter(Boolean).slice(0, LIMITS.notesPerClip).map((n) => ({
    id: n.id || newId("nt", 6),
    bar: Math.max(1, Math.round(num(n.bar, c.fromBar))),
    beat: Math.max(1, Math.round(num(n.beat, 1))),
    tick: clampInt(num(n.tick, 0), 0, TICKS_PER_BEAT - 1),
    durTicks: clampInt(num(n.durTicks, TICKS_PER_BEAT), LIMITS.durTicks[0], LIMITS.durTicks[1]),
    pitch: clampInt(num(n.pitch, 60), LIMITS.pitch[0], LIMITS.pitch[1]),
    vel: clampInt(num(n.vel, 100), LIMITS.vel[0], LIMITS.vel[1]),
    by: n.by === "agent" ? "agent" : "user",
  }));
  return c;
}

/* ─────────────────────────────────────────────────────────────── CRUD */

export async function readProject(slug) {
  try {
    return migrate(JSON.parse(await readFile(docPath(slug), "utf8")));
  } catch {
    return null;
  }
}

/**
 * Read, mutate, write — atomically against every other writer of this slug.
 * `fn` mutates in place or returns a replacement; `false` abandons the write.
 * updatedAt is MONOTONIC, not merely current — see the header.
 */
export async function updateProject(slug, fn) {
  return enqueue(slug, async () => {
    // A settings change during an async edit must never redirect its save.
    const outputDir = config.outputDir;
    const doc = await readProject(slug);
    if (!doc) throw new Error(`No such project: ${slug}`);
    const out = await fn(doc);
    if (out === false) return doc;
    const next = out && typeof out === "object" ? out : doc;
    next.updatedAt = Math.max(Date.now(), (doc.updatedAt || 0) + 1);
    return writeDoc(slug, next, outputDir);
  });
}

export async function createProject(name, opts = {}) {
  return createUniqueProject(DAW_DIR(), blankProject(name, opts), enqueue, writeDoc);
}

/** Prepare assets within the project volume. The directory rename is the only
 * moment the completed import becomes visible to the DAW. */
export async function publishStemProject(outputDir, doc, prepare, reuse) {
  const root = DAW_DIR(outputDir);
  const target = path.join(root, doc.slug);
  const existing = async () => {
    const directory = await lstat(target).catch((error) => {
      if (error.code === "ENOENT") return null;
      throw error;
    });
    if (!directory) return null;
    if (!directory.isDirectory()) throw new Error("This stem project folder is already in use.");
    const saved = await readFile(path.join(target, "project.json"), "utf8")
      .then(JSON.parse, (error) => { if (error.code === "ENOENT") return null; throw error; });
    return saved?.stemImport === doc.stemImport ? saved : null;
  };
  const reopen = async (saved) => {
    const project = migrate(saved);
    const { write, ...response } = await reuse?.(project) || {};
    if (write) {
      project.updatedAt = Math.max(Date.now(), (project.updatedAt || 0) + 1);
      await writeDoc(doc.slug, project, outputDir);
    }
    return { slug: doc.slug, reused: true, ...response };
  };
  return enqueue(doc.slug, async () => {
    const saved = await existing();
    if (saved) return reopen(saved);
    const occupied = await lstat(target).then(() => true, (error) => {
      if (error.code === "ENOENT") return false;
      throw error;
    });
    if (occupied) throw new Error("This stem project folder is already in use.");
    const scratch = path.join(root, ".imports");
    await mkdir(scratch, { recursive: true });
    const stage = await mkdtemp(path.join(scratch, "stems-"));
    try {
      await prepare(path.join(stage, "audio"));
      await writeFile(path.join(stage, "project.json"), JSON.stringify(doc, null, 2), "utf8");
      try {
        await renameAtomic(stage, target);
      } catch (error) {
        const saved = await existing();
        if (saved) return reopen(saved);
        throw error;
      }
      return { slug: doc.slug, reused: false };
    } finally {
      await rm(stage, { recursive: true, force: true }).catch(() => {});
    }
  });
}

export async function deleteProject(slug) {
  return enqueue(slug, async () => {
    await rm(projectDir(slug), { recursive: true, force: true });
    return true;
  });
}

export async function listProjects() {
  let names = [];
  try {
    names = (await readdir(DAW_DIR(), { withFileTypes: true }))
      .filter((d) => d.isDirectory()).map((d) => d.name);
  } catch {
    return [];                                  // no daw folder yet is not an error
  }
  const rows = await Promise.all(names.map(async (slug) => {
    const doc = await readProject(slug);
    if (!doc) return null;
    return {
      slug: doc.slug, id: doc.id, name: doc.name,
      lengthBars: doc.lengthBars,
      tracks: doc.tracks.length,
      notes: doc.tracks.reduce((a, t) => a + t.clips.reduce((b, c) => b + c.notes.length, 0), 0),
      meterMap: doc.meterMap, tempoMap: doc.tempoMap,
      createdAt: doc.createdAt, updatedAt: doc.updatedAt,
    };
  }));
  return rows.filter(Boolean).sort((a, b) => b.updatedAt - a.updatedAt);
}

/** Append a ledger entry — the dual-control audit trail. Bounded. */
export function noteLedger(doc, entry) {
  if (!Array.isArray(doc.ledger)) doc.ledger = [];
  doc.ledger.unshift({ at: Date.now(), by: entry.by === "agent" ? "agent" : "user", ...entry });
  doc.ledger = doc.ledger.slice(0, LIMITS.ledger);
  return doc;
}

/* ─────────────────────────────── finding things, by id or unambiguous name */

export function findTrack(doc, ref) {
  const id = String(ref ?? "");
  const byId = doc.tracks.find((t) => t.id === id);
  if (byId) return byId;
  const byName = doc.tracks.filter((t) => t.name === id);
  if (byName.length === 1) return byName[0];
  if (byName.length > 1) {
    throw new Error(`${byName.length} tracks are called "${id}" — use the id: ${byName.map((t) => t.id).join(", ")}`);
  }
  throw new Error(`No such track: ${id}. This project has ${doc.tracks.map((t) => `${t.id} (${t.name})`).join(", ") || "no tracks"}.`);
}

export function findClip(track, ref) {
  const id = String(ref ?? "");
  const clip = track.clips.find((c) => c.id === id);
  if (clip) return clip;
  throw new Error(`No such clip on ${track.id}: ${id}. It has ${track.clips.map((c) => `${c.id} (bars ${c.fromBar}-${c.toBar})`).join(", ") || "no clips"}.`);
}

/** The clip whose bar range covers `bar`, when the caller did not name one. */
export function clipCovering(track, bar) {
  const hits = track.clips.filter((c) => bar >= c.fromBar && bar <= c.toBar);
  if (hits.length === 1) return hits[0];
  if (hits.length > 1) {
    throw new Error(`${hits.length} clips on ${track.id} cover bar ${bar} — name one: ${hits.map((c) => c.id).join(", ")}.`);
  }
  throw new Error(`No clip on ${track.id} covers bar ${bar}. Its clips: ${track.clips.map((c) => `${c.id} (bars ${c.fromBar}-${c.toBar})`).join(", ") || "none — add_clip first"}.`);
}

export function findNote(clip, ref) {
  const id = String(ref ?? "");
  const note = clip.notes.find((n) => n.id === id);
  if (note) return note;
  throw new Error(`No such note in ${clip.id}: ${id}. It holds ${clip.notes.length} note(s).`);
}

/* [DAWREC] */
export function findAudioClip(track, ref) {
  const id = String(ref ?? "");
  const clip = (track.audioClips || []).find((c) => c.id === id);
  if (clip) return clip;
  throw new Error(`No such audio clip on ${track.id}: ${id}. It has ${(track.audioClips || []).map((c) => `${c.id} (${c.name})`).join(", ") || "no audio clips"}.`);
}

/* [DAWREC] */
export function findTake(track, ref) {
  const id = String(ref ?? "");
  const take = (track.takes || []).find((t) => t.id === id);
  if (take) return take;
  throw new Error(`No such take on ${track.id}: ${id}. It has ${(track.takes || []).map((t) => `${t.id} (${t.name})`).join(", ") || "no takes"}.`);
}

/* ────────────────────────────── the derived timeline — bars from the maps */

/**
 * One row per bar, 1..uptoBar: meter, tempo, quarter-note offset and length,
 * and the SECONDS the render boundary needs. This is the only place bars are
 * turned into time; everything else reads these rows.
 *
 * The maps may point past `lengthBars` (a meter event at bar 40 of a 16-bar
 * project is stored, not lost); rows simply stop at uptoBar.
 */
export function buildTimeline(doc, uptoBar = doc.lengthBars) {
  const rows = [];
  let mi = 0, ti = 0;
  let q = 0, sec = 0;
  for (let bar = 1; bar <= uptoBar; bar++) {
    while (mi + 1 < doc.meterMap.length && doc.meterMap[mi + 1].atBar <= bar) mi++;
    while (ti + 1 < doc.tempoMap.length && doc.tempoMap[ti + 1].atBar <= bar) ti++;
    const { num: n, den: d } = doc.meterMap[mi];
    const bpm = doc.tempoMap[ti].bpm;
    const qLen = n * 4 / d;                     // a beat in x/den is 4/den quarters
    const secLen = qLen * 60 / bpm;             // bpm is quarter-note bpm
    rows.push({ bar, num: n, den: d, bpm, qStart: q, qLen, sec, secLen,
                ticksPerBar: n * TICKS_PER_BEAT });
    q += qLen; sec += secLen;
  }
  return rows;
}

/** Total project seconds — the last bar's end. */
export function projectSeconds(doc) {
  const rows = buildTimeline(doc);
  const last = rows[rows.length - 1];
  return last ? last.sec + last.secLen : 0;
}

/** Validate a position against the doc's own meter. Throws naming the fix. */
export function normPos(doc, pos, label = "position") {
  const bar = Math.round(Number(pos?.bar));
  const beat = Math.round(Number(pos?.beat ?? 1));
  const tick = Math.round(Number(pos?.tick ?? 0));
  if (!Number.isFinite(bar) || bar < 1) throw new Error(`${label}: bar must be a whole number ≥ 1.`);
  if (bar > doc.lengthBars) throw new Error(`${label}: bar ${bar} is past the project's ${doc.lengthBars} bars — extend it with set_length first.`);
  const row = buildTimeline(doc, bar)[bar - 1];
  if (!Number.isFinite(beat) || beat < 1 || beat > row.num) {
    throw new Error(`${label}: beat ${beat} does not exist — bar ${bar} is in ${row.num}/${row.den}, so beats run 1..${row.num}.`);
  }
  if (!Number.isFinite(tick) || tick < 0 || tick >= TICKS_PER_BEAT) {
    throw new Error(`${label}: tick must be 0..${TICKS_PER_BEAT - 1}.`);
  }
  return { bar, beat, tick };
}

/** A position in seconds — the render boundary. */
export function posToSeconds(doc, pos, rows = null) {
  rows = rows || buildTimeline(doc, Math.max(pos.bar, 1));
  const row = rows[pos.bar - 1];
  const ticksIn = (pos.beat - 1) * TICKS_PER_BEAT + pos.tick;
  const beatSec = (4 / row.den) * 60 / row.bpm;
  return row.sec + ticksIn / TICKS_PER_BEAT * beatSec;
}

/**
 * How long `durTicks` lasts starting at `pos`, in seconds — walked bar by bar
 * because ticks are LOCAL beat ticks and a beat's length changes with the
 * meter. Past the last bar the final meter and tempo simply continue: a note
 * ringing off the end of the project is a note, not an error.
 */
export function durationSeconds(doc, pos, durTicks, rows = null) {
  rows = rows || buildTimeline(doc);
  let bar = pos.bar;
  let ticksIn = (pos.beat - 1) * TICKS_PER_BEAT + pos.tick;
  let left = Math.max(1, Math.round(durTicks));
  let sec = 0;
  for (;;) {
    const row = rows[Math.min(bar, rows.length) - 1];   // last row extends
    const beatSec = (4 / row.den) * 60 / row.bpm;
    const barTicks = row.num * TICKS_PER_BEAT;
    const room = barTicks - ticksIn;
    const take = Math.min(left, room);
    sec += take / TICKS_PER_BEAT * beatSec;
    left -= take;
    if (left <= 0) return sec;
    bar++; ticksIn = 0;
  }
}

/* ──────────────────────────── regions — the dirty-render chunks, derived */

/**
 * The project chopped into REGION_BARS-bar regions with ABSOLUTE sample
 * windows. Sample boundaries are computed once, from the same float seconds,
 * and each region's nSamples is the DIFFERENCE of adjacent boundaries — so
 * regions abut sample-exactly by construction and their lengths sum to the
 * whole, which is what the seam-equality proof stitches against.
 */
export function regionsOf(doc) {
  const rows = buildTimeline(doc);
  const total = rows.length ? rows[rows.length - 1].sec + rows[rows.length - 1].secLen : 0;
  const out = [];
  const bounds = [];                            // sample index of each region start
  for (let from = 1; from <= doc.lengthBars; from += REGION_BARS) {
    bounds.push(Math.round(rows[from - 1].sec * doc.sr));
  }
  bounds.push(Math.round(total * doc.sr));
  let idx = 0;
  for (let from = 1; from <= doc.lengthBars; from += REGION_BARS, idx++) {
    const to = Math.min(from + REGION_BARS - 1, doc.lengthBars);
    out.push({
      idx, fromBar: from, toBar: to,
      t0: rows[from - 1].sec,
      t1: to < doc.lengthBars ? rows[to].sec : total,
      startSample: bounds[idx],
      nSamples: bounds[idx + 1] - bounds[idx],
    });
  }
  return out;
}

/** Deterministic per-note seed — the ±cents realism must survive a re-render. */
export function noteSeed(trackId, noteId, pitch, startSample) {
  const h = createHash("sha1").update(`${trackId}:${noteId}:${pitch}:${startSample}`).digest();
  return h.readUInt32BE(0);
}

/**
 * Every audible note, flattened to what the renderer needs: absolute sample
 * placement, instrument, velocity, gain, seed. Muted tracks contribute
 * nothing (and therefore fall out of every region hash, which is what makes
 * un-muting a dirty edit). endSec includes the instrument tail — the reach
 * the region hasher tests against.
 */
export function noteEvents(doc) {
  const rows = buildTimeline(doc);
  const out = [];
  for (const track of doc.tracks) {
    /* CHAIN STAGE: audibility composes solo with the P0 mute (any solo →
     * only solo tracks sound), and a note's REACH grows by the mixer's
     * rule — [start − back, ∞) through a stateful chain, unchanged when
     * the path is memoryless. See mixer.js's header for the whole rule. */
    if (!mixerAudible(doc, track)) continue;
    const reach = mixerReach(doc, track);
    for (const clip of track.clips) {
      for (const n of clip.notes) {
        const pos = { bar: n.bar, beat: n.beat, tick: n.tick };
        if (pos.bar > doc.lengthBars) continue;         // stored but out of the song
        /* THE CONTAINER RULE (see the header): a note outside its clip's bar
         * range is stored and silent. This is the whole of what makes
         * shrinking a clip a real, reversible, dirty-region-visible edit. */
        if (!noteInClip(clip, n)) continue;
        const startSec = posToSeconds(doc, pos, rows);
        const durSec = durationSeconds(doc, pos, n.durTicks, rows);
        const startSample = Math.round(startSec * doc.sr);
        const durSamples = Math.max(1, Math.round(durSec * doc.sr));
        const endSec = startSec + durSec + (TAILS[track.instrument.patch] ?? 1.5);
        out.push({
          trackId: track.id, clipId: clip.id, noteId: n.id,
          inst: track.instrument.patch,
          params: track.instrument.params || {},
          gainDb: track.gainDb,
          midi: n.pitch, vel: n.vel,
          startSample, durSamples,
          startSec,
          endSec,
          reach0: startSec - reach.back,
          reach1: reach.fwd === Infinity ? Infinity : endSec + reach.fwd,
          seed: noteSeed(track.id, n.id, n.pitch, startSample),
        });
      }
    }
  }
  // Deterministic order: the same events must hash the same way every time.
  out.sort((a, b) => a.startSample - b.startSample || a.midi - b.midi
    || (a.trackId < b.trackId ? -1 : a.trackId > b.trackId ? 1 : 0)
    || (a.noteId < b.noteId ? -1 : a.noteId > b.noteId ? 1 : 0));
  return out;
}

/**
 * [DAWREC] The absolute sample where an audio clip (or take) starts — THE
 * placement formula, written once: the musical anchor through the maps, plus
 * the signed sample shift (latency compensation / sample anchoring).
 */
export function audioStartSample(doc, c, rows = null) {
  rows = rows || buildTimeline(doc, Math.max(c.bar, 1));
  const pos = { bar: Math.min(c.bar, doc.lengthBars), beat: c.beat, tick: c.tick };
  return Math.round(posToSeconds(doc, pos, rows) * doc.sr) + (c.shiftSamples | 0);
}

/**
 * [DAWREC] Every audible audio clip, flattened for the renderer and the
 * region hasher: absolute start sample, file identity, trim, gain. A clip has
 * no synth tail — its SAMPLES end where the file ends — but its SOUND does
 * not, which is what reach0/reach1 below are for. Takes are NOT here: a take
 * auditions and gets comped, but never renders into the mix.
 *
 * AUDIBILITY IS THE NOTES' OWN TEST, and it has to be: `track.mute` alone was
 * right only while clips could not reach the rack at all. A solo forces the
 * chain path (isDefaultMixer refuses a soloed document), so the moment the
 * chain stage learned to mix clips, a clip on a NON-soloed track would have
 * sounded straight through a solo — the fix for one silence writing a
 * different one. mixerAudible composes solo with mute in the one place
 * noteEvents already reads it.
 *
 * AND SO IS REACH, for the same reason and on the same day. A clip's own
 * samples were the whole truth only while its sound could not cross a device.
 * rack._mix_audio now mixes the clip into the track's DRY buffer, so it
 * crosses that track's inserts, and clause 2 of THE DEPENDENCY-GRAPH RULE
 * (mixer.js's header) governs it exactly as it governs a note: through a
 * STATEFUL device the reach is [start − 0.02 s, ∞). Measured on the tree
 * before this line existed: a one-second take at 6 s, through a tempo-synced
 * delay into a reverb, put −26.2 dBFS of tail into the NEXT region — a region
 * that neither hashed the clip (so no clip edit could ever invalidate its
 * cached wav) nor was sent it (so `bounce`, which concatenates those wavs,
 * stepped 0.002510 at the seam where the correct render steps 0.000039). One
 * silence traded for a click and a cache that cannot be told it is wrong.
 *
 * A MEMORYLESS path — and every default mixer — gets { back: 0, fwd: 0 }, so
 * reach0 === startSec and reach1 === endSec and nothing below can move: the
 * P0 region hashes are byte-identical, proven by hand in capture_test.js.
 */
export function audioEvents(doc) {
  const rows = buildTimeline(doc);
  const out = [];
  for (const track of doc.tracks) {
    if (!mixerAudible(doc, track)) continue;
    const reach = mixerReach(doc, track);
    for (const c of track.audioClips || []) {
      const startSample = audioStartSample(doc, c, rows);
      const startSec = startSample / doc.sr;
      const endSec = startSec + c.durSamples / doc.sr;
      out.push({
        trackId: track.id, clipId: c.id,
        file: c.file, offsetSamples: c.offsetSamples, durSamples: c.durSamples,
        gainDb: (track.gainDb || 0) + (c.gainDb || 0),
        startSample, startSec,
        endSec,
        reach0: startSec - reach.back,
        reach1: reach.fwd === Infinity ? Infinity : endSec + reach.fwd,
      });
    }
  }
  out.sort((a, b) => a.startSample - b.startSample
    || (a.file < b.file ? -1 : a.file > b.file ? 1 : 0)
    || (a.clipId < b.clipId ? -1 : a.clipId > b.clipId ? 1 : 0));
  return out;
}

/**
 * [DAWREC] The clips that reach one window, in the ENGINE JOB's own shape —
 * and the only place a document clip becomes an engine clip.
 *
 * There were three copies of this mapping (the region render in routes.js,
 * the stems in voicelab.js, and the meters job that had none at all), which
 * is three chances for one lane to carry a field the others do not.
 * `track_id` is exactly such a field: rack.chain_graph needs it to know whose
 * dry buffer the samples belong in, and a clip without it lands in the
 * unnamed bus. It rides on every clip, chained or not — the P0 mono path has
 * one bus and ignores the key, and a job that means the same thing in both
 * lanes is worth more than a key saved.
 *
 * THE WINDOW TEST IS REACH, character for character the one routes.js applies
 * to notes (`e.reach0 < t1 && e.reach1 > t0`). A clip whose delay tail rings
 * into this window has to be IN this window's job or the graph cannot produce
 * the tail: rack.chain_graph renders from absolute sample 0, so a clip placed
 * before the window still lands at its true position and its state arrives
 * where it belongs. On the P0 mono lane engine.mix_clips intersects the clip
 * against the window and a clip that ends before it contributes nothing — and
 * a default mixer never widens the filter anyway, so that lane cannot move.
 */
export function audioJobClips(doc, slug, t0, t1, audio = null) {
  return (audio || audioEvents(doc))
    .filter((a) => a.reach0 < t1 && a.reach1 > t0)
    .map((a) => ({
      path: path.join(audioDir(slug), a.file),
      start_sample: a.startSample, offset_samples: a.offsetSamples,
      dur_samples: a.durSamples, gain_db: a.gainDb,
      track_id: a.trackId,
    }));
}

/**
 * One sha1 per region over everything that can reach its samples. THE dirty
 * mechanism: compare these before and after a mutation and the changed ones
 * are the regions that need re-rendering — and the hash doubles as the cache
 * key, so "not dirty" and "already on disk" are the same test.
 *
 * [DAWREC] Audio clips are hashed by file NAME plus placement — legal
 * because take/import/comp files are write-once under minted names, so the
 * name IS the content identity (see audioDir's note).
 */
export function regionHashes(doc, events = null, regions = null, audio = null) {
  events = events || noteEvents(doc);
  regions = regions || regionsOf(doc);
  audio = audio || audioEvents(doc);
  /* CHAIN STAGE: with a non-default mixer, a region's identity also covers
   * the chains its sound crosses — the sending tracks' strips, the returns
   * they feed, the master — per the rule in mixer.js. `sigs` is null on a
   * default mixer and then NOTHING below changes: hashes stay byte-identical
   * to P0's, which is what keeps old caches warm and the P0 gates honest. */
  const sigs = mixerSigBundle(doc);
  return regions.map((r) => {
    const h = createHash("sha1");
    h.update(`sr=${doc.sr};w=${r.startSample}+${r.nSamples};`);
    const touched = sigs ? new Set() : null;
    for (const e of events) {
      if (e.reach0 >= r.t1 || e.reach1 <= r.t0) continue;
      // params ride the hash: normParams builds them key-by-key in a fixed
      // order, so JSON.stringify is stable and a transpose/program change
      // dirties exactly the regions that patch sounds in.
      h.update(`${e.inst}|${JSON.stringify(e.params || {})}|${e.midi}|${e.vel}|`
        + `${e.startSample}|${e.durSamples}|${e.gainDb.toFixed(3)}|${e.seed};`);
      if (touched) touched.add(e.trackId);
    }
    /* [DAWREC] The clips, BEFORE the MX block, because a clip's sound now
     * crosses its track's chain too (rack._mix_audio) and the region's
     * identity has to cover it: without this line, adding an EQ to a track
     * that carries only a recorded take changed the sound and not the hash,
     * and the old render stayed on disk forever. Moving the loop above the
     * MX block cannot move a default-mixer hash — `touched` is null there, so
     * the MX block writes nothing and the byte order is notes-then-audio
     * either way.
     *
     * TESTED BY REACH, not by the clip's own span, and by the same clause of
     * the same rule the note loop above obeys: state flows forward, so a clip
     * through a stateful chain influences every later region and each of them
     * must carry it in its identity. Hashing only the clip's own span left
     * the regions its tail rings into unable to notice the clip changing at
     * all — a stale render no edit could ever invalidate, which is the one
     * failure a content-addressed cache cannot recover from. On a memoryless
     * path reach0/reach1 ARE startSec/endSec, so this is the old test. */
    for (const a of audio) {
      if (a.reach0 >= r.t1 || a.reach1 <= r.t0) continue;
      h.update(`A|${a.file}|${a.offsetSamples}|${a.durSamples}|${a.startSample}|`
        + `${a.gainDb.toFixed(3)};`);
      if (touched) touched.add(a.trackId);
    }
    if (touched && touched.size) {
      for (const tid of [...touched].sort()) {
        h.update(`MX|${tid}|${sigs.tracks[tid] ?? ""};`);
        for (const rid of sigs.sendTargets[tid] ?? []) {
          h.update(`RT|${rid}|${sigs.returns[rid] ?? ""};`);
        }
      }
      h.update(`MASTER|${sigs.master};`);
    }
    return h.digest("hex").slice(0, 12);
  });
}

/** The regions whose hashes differ between two hash lists (same project shape). */
export function dirtyBetween(before, after, regions) {
  const out = [];
  for (let i = 0; i < after.length; i++) {
    if (before[i] !== after[i]) {
      const r = regions[i];
      out.push({ idx: i, fromBar: r.fromBar, toBar: r.toBar });
    }
  }
  /* A meter/tempo/length change can change the region COUNT, and every
   * region past the old list's end is new and therefore dirty — which the
   * loop above ALREADY reports, because `before[i]` is undefined there and
   * undefined never equals a hash. A second pass over that same tail used to
   * follow this comment, and it emitted every new region TWICE: a 16→24-bar
   * set_length answered with dirty [4, 5, 4, 5]. Nothing crashed on it, which
   * is why it survived — the render decides what to re-render from the hash
   * files on disk, not from this list. But this list is what the page
   * invalidates from and what an agent reads back, and a duplicate is a lie
   * about how much work an edit caused. (agent/dawparity) */
  return out;
}
