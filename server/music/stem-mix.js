import { randomUUID } from "node:crypto";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { MIXER_LIMITS, normParams } from "../daw/mixer.js";
import { renameAtomic } from "../fs-atomic.js";
import { mixEqSettings } from "./mix-eq.js";
import { resolveMusicStems, stemETag } from "./stem-source.js";

const route = "/api/music/stem-mix";
const isObject = (value) => !!value && typeof value === "object" && !Array.isArray(value);
const failure = (message, status = 400) => Object.assign(new Error(message), { status });
const defaultStem = () => ({ fader: 0, mute: false, solo: false, eq: normParams("eq", {}) });

function normalizeMix(stems, settings) {
  if (!isObject(settings) || Object.keys(settings).length !== stems.length) {
    throw failure("Provide settings for each saved stem.");
  }
  const [min, max] = MIXER_LIMITS.faderDb;
  return Object.fromEntries(stems.map(({ relative }) => {
    const row = Object.hasOwn(settings, relative) && settings[relative];
    if (!isObject(row) || !Number.isFinite(row.fader) || row.fader < min || row.fader > max
        || typeof row.mute !== "boolean" || typeof row.solo !== "boolean") {
      throw failure("Invalid stem fader or mute/solo setting.");
    }
    return [relative, { fader: row.fader, mute: row.mute, solo: row.solo, eq: mixEqSettings({ eq: row.eq }).eq }];
  }));
}

export function createStemMix({ config, takes, stemsBusy, json, readBody, sameOriginLocalJson }) {
  const pending = new Map();
  const resolveSource = (file) => resolveMusicStems({ file, takes, stemsBusy, outputDir: config.outputDir });
  const recordPath = (sourceRevision) => path.join(config.paths.appData, "music-stem-mixes", `${sourceRevision}.json`);

  async function read(source) {
    const sourceRevision = source.revision;
    let saved;
    try {
      saved = JSON.parse(await readFile(recordPath(sourceRevision), "utf8"));
      if (saved.sourceRevision !== sourceRevision || !Number.isSafeInteger(saved.revision) || saved.revision < 1) {
        throw new Error("Invalid mix revision");
      }
      return { sourceRevision, revision: saved.revision, settings: normalizeMix(source.stems, saved.settings) };
    } catch (error) {
      if (error.code !== "ENOENT") throw failure("The saved stem mix could not be read.", 500);
      return {
        sourceRevision, revision: 0,
        settings: Object.fromEntries(source.stems.map(({ relative }) => [relative, defaultStem()])),
      };
    }
  }

  function lock(key, work) {
    const current = (pending.get(key) || Promise.resolve()).catch(() => {}).then(work);
    pending.set(key, current);
    const release = () => { if (pending.get(key) === current) pending.delete(key); };
    current.then(release, release);
    return current;
  }

  async function save(source, request) {
    if (source.revision !== request.sourceRevision) {
      throw failure("The saved stems changed. Reopen the mixer.", 409);
    }
    const current = await read(source);
    if (current.revision !== request.revision) {
      throw failure("The stem mix changed. Reload it before saving.", 409);
    }
    const settings = normalizeMix(source.stems, request.settings);
    if (JSON.stringify(settings) === JSON.stringify(current.settings)) return current;
    const next = { sourceRevision: source.revision, revision: current.revision + 1, settings };
    const target = recordPath(source.revision);
    await mkdir(path.dirname(target), { recursive: true });
    const temp = `${target}.${randomUUID()}.tmp`;
    try {
      await writeFile(temp, JSON.stringify(next), { flag: "wx" });
      await renameAtomic(temp, target);
    } finally { await rm(temp, { force: true }).catch(() => {}); }
    return next;
  }

  function respond(res, source, mix) {
    const duration = source.take.durationSeconds;
    json(res, 200, {
      ok: true, ...mix, durationSeconds: Number.isFinite(duration) && duration > 0 ? duration : null,
      stems: source.stems.map(({ relative, name, version }) => ({
        id: relative, name, url: `/api/stem/${encodeURIComponent(relative)}`, bytes: version[0], etag: stemETag(version),
      })),
    });
  }

  async function handle(req, res, url) {
    if (url.pathname !== route) return false;
    try {
      if (req.method === "GET") {
        const source = await resolveSource(url.searchParams.get("file"));
        respond(res, source, await read(source));
      } else if (req.method === "POST") {
        if (req.lanClient || !sameOriginLocalJson(req)) {
          throw failure("Open Studio on this computer to save the stem mix.", 403);
        }
        const request = await readBody(req, 64 * 1024);
        if (!isObject(request) || typeof request.sourceRevision !== "string" || !/^[a-f0-9]{64}$/.test(request.sourceRevision)
            || !Number.isSafeInteger(request.revision) || request.revision < 0) {
          throw failure("Choose a saved stem mix revision.");
        }
        await lock(request.sourceRevision, async () => {
          const source = await resolveSource(request.file);
          respond(res, source, await save(source, request));
        });
      } else {
        throw failure("Use GET or POST for stem mixes.", 405);
      }
    } catch (error) {
      json(res, error.tooBig ? 413 : error.status || 400, { error: error.message });
    }
    return true;
  }

  return { read, handle };
}
