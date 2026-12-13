import path from "node:path";
import { existsSync } from "node:fs";

/** The launcher and the Studio must check the same native kit. Never rewrite
 * an explicit path, even if the configured executable is currently missing. */
export function ggufPaths(appdata, settings, { env = process.env, platform = process.platform } = {}) {
  const root = path.join(appdata, "yue2-gguf");
  const cli = env.AIPLAY_AUDIOCPP_CLI || settings.audioCppCli;
  const modelDir = env.AIPLAY_YUE_GGUF_MODEL_DIR || settings.yueGgufModelDir || path.join(root, "models");
  if (cli) return { cli, modelDir };
  const native = path.join(root, "runtime", "audiocpp_cli");
  // Keep the existing .exe path for Unix users who already supplied it.
  const useExe = platform === "win32" || (!existsSync(native) && existsSync(native + ".exe"));
  return { cli: useExe ? native + ".exe" : native, modelDir };
}
