/** Explicit, model-only setup for the DAW. Never install or update audio.cpp here. */
import path from "node:path";
import { fileURLToPath } from "node:url";
import { lstat } from "node:fs/promises";
import { magentaPaths, checkMagenta } from "../server/daw/magenta.js";
import { fileMatches, verifiedDownload } from "../server/music/gguf-download.js";
import { fetchModelFile } from "../server/engine/model-catalog.js";

export const MAGENTA_Q8 = Object.freeze({
  url: "https://huggingface.co/audio-cpp/Magenta-RealTime-3-GGUF/resolve/fb49737d6362de908cd4528406252ca534791cd1/magenta-rt3-base-q8_0.gguf",
  bytes: 3594652384,
  sha256: "a2446c79d8dac9d6558a8decefbc7f442008caf31c05ee1a744de0980ae5a429",
});

const terms = `Magenta RealTime 3 by Google DeepMind, copyright 2026 Google LLC.
Q8_0 conversion by audio.cpp. Weights under CC BY 4.0.
https://creativecommons.org/licenses/by/4.0/
Use only material you have the right to use. You are responsible for your outputs.
Review the model terms before downloading.
https://huggingface.co/google/magenta-realtime-3#terms-of-use
https://huggingface.co/audio-cpp/Magenta-RealTime-3-GGUF`;

const help = `node scripts/setup-magenta.mjs --download   Download and verify the 3.59 GB Q8_0 model
node scripts/setup-magenta.mjs --check      Check its SHA-256 and the offline loader locally

Supply a trusted audio.cpp build with the magenta_realtime_3 loader.
Set AIPLAY_MRT3_CLI and AIPLAY_MRT3_MODEL to override the default absolute paths.
The runtime is installed separately.`;

export async function setupMagenta(args, {
  config, env = process.env, pin = MAGENTA_Q8, fetchFn = fetch, check = checkMagenta, print = console.log,
} = {}) {
  if (!args.length || (args.length === 1 && ["--help", "-h"].includes(args[0]))) {
    print(help + "\n\n" + terms);
    return;
  }
  if (args.length !== 1 || !["--download", "--check"].includes(args[0])) throw new Error(help);
  const paths = magentaPaths(config ?? (await import("../server/config.js")).config, env);
  const { model, cli } = paths;
  if (!path.isAbsolute(model) || !path.isAbsolute(cli)) throw new Error("Use absolute paths for the runtime and model.");
  print(terms);
  print("Model  " + model);
  print("Runtime  " + cli);

  if (args[0] === "--check") {
    if (!await fileMatches(model, pin)) throw new Error("Missing or incorrect Magenta Q8_0 model. Check its path and SHA-256.");
    await check(paths, new AbortController().signal);
    print("Q8_0 checksum and offline Magenta loader verified. No audio was rendered.");
    return;
  }

  const existing = await lstat(model).catch(error => {
    if (error.code !== "ENOENT") throw error;
    return null;
  });
  if (existing) {
    if (!await fileMatches(model, pin)) throw new Error("A different file is already there. Choose another AIPLAY_MRT3_MODEL path.");
    print("Q8_0 model already verified.");
    return;
  }
  let step = 0;
  await verifiedDownload(pin, model, {
    fetchFn: (url, init) => fetchModelFile(url, init, fetchFn),
    onProgress(bytes) {
      const progress = Math.floor(bytes / pin.bytes * 10);
      if (progress > step) { step = progress; print(progress * 10 + "% downloaded"); }
    },
  });
  print("Q8_0 model verified. Run node scripts/setup-magenta.mjs --check after installing the runtime.");
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { await setupMagenta(process.argv.slice(2)); }
  catch (error) { console.error(error.message); process.exitCode = 1; }
}
