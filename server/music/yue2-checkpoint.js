import { probeModel } from "../detect.js";

/* https://github.com/Comfy-Org/ComfyUI/pull/18125 first shipped in 0.48.0.
 * Earlier loaders silently discard ten layers from EACH tower. Check the
 * running engine, not a setup pin or the version on disk after an update. */
async function deepYue2Problem(engine) {
  const unknown = "38-layer YuE2 needs a running ComfyUI 0.48.0 or later. Check the engine or choose YuE2 3B.";
  try {
    if (!engine.isOurs()) return unknown;
    const stats = await engine.systemStats();
    const version = stats?.system?.comfyui_version;
    const release = typeof version === "string" && /^v?(\d+)\.(\d+)\.(\d+)$/.exec(version);
    if (!release) return unknown;
    if (Number(release[1]) > 0 || Number(release[2]) >= 48) return null;
    return `ComfyUI ${version} predates the 38-layer YuE2 fix. Use ComfyUI 0.48.0 or later, or choose YuE2 3B.`;
  } catch { return unknown; }
}

/* Share one version check across a picker refresh. Each submission and warm-up
 * gets a fresh check. Ordinary 28-layer checkpoints need no engine round trip. */
export function yue2CheckpointInspector(engine, read = probeModel) {
  let versionCheck;
  return async (file) => {
    const probe = await read(file).catch(() => null);
    const invalid = (note) => ({ model: "YuE2", available: false, note, reason: "checkpoint" });
    if (probe?.family !== "yue2") return invalid("That checkpoint is not a detected YuE2 model.");
    const { audio, score } = probe.yue2Layers || {};
    if (!audio || !score || audio !== score || !probe.companions?.vae) {
      return invalid("Choose a complete YuE2 ComfyUI checkpoint with a VAE and matching audio and score layers.");
    }
    if (audio === 28) return { model: "YuE2 3B", available: true, note: "via ComfyUI" };
    if (audio !== 38) return invalid(`Studio has no verified loader for a ${audio}-layer YuE2 checkpoint.`);

    /* A title can identify the advertised build only after both tensor lists
     * agree on depth. A renamed file still gets the same loader check. */
    const ftw = probe.metadata?.["modelspec.title"] === "YuE2-RS-FTW-4.6B";
    const model = ftw ? "YuE2 RS FTW 4.6B" : "YuE2 (38 layers)";
    const problem = await (versionCheck ??= deepYue2Problem(engine));
    if (problem) return { model, available: false, reason: "yue2-loader", note: problem };
    return { model, available: true, note: ftw
      ? "38 layers · FTW weights CC BY-NC-SA 4.0 · Individuals may sell songs under FTW terms. Organizations need licences from m-a-p and Ruach Studio for commercial use. Check LoRA terms."
      : "38 layers via ComfyUI" };
  };
}
