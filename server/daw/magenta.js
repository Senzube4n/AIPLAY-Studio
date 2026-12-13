/** The offline audio.cpp Magenta path is independent of the YuE2 runtime. */
import path from "node:path";
import { availableParallelism, tmpdir } from "node:os";
import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { spawn } from "node:child_process";
import { parseWavF32 } from "./capture.js";
import { SR } from "./store.js";

export function magentaPaths(config, env = process.env) {
  const home = path.join(config.paths.appData, "magenta-rt3");
  return {
    cli: env.AIPLAY_MRT3_CLI || path.join(home, "runtime", process.platform === "win32" ? "audiocpp_cli.exe" : "audiocpp_cli"),
    model: env.AIPLAY_MRT3_MODEL || path.join(home, "models", "magenta-rt3-base-q8_0.gguf"),
    backend: env.AIPLAY_MRT3_BACKEND || "cpu",
  };
}

function run(cli, args, signal, timeout) {
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    const child = spawn(cli, args, { windowsHide: true, shell: false, stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "", stderr = "", failure;
    child.stdout.on("data", chunk => { stdout = (stdout + chunk).slice(-262144); });
    child.stderr.on("data", chunk => { stderr = (stderr + chunk).slice(-2048); });
    const abort = () => child.kill("SIGKILL");
    const timer = setTimeout(() => { failure = new Error("Accompaniment timed out. Try fewer bars."); abort(); }, timeout);
    signal.addEventListener("abort", abort, { once: true });
    child.once("error", err => { failure = err; });
    child.once("close", code => {
      clearTimeout(timer);
      signal.removeEventListener("abort", abort);
      if (signal.aborted) return reject(signal.reason);
      if (failure) return reject(failure);
      if (code !== 0) {
        console.warn("Magenta exited", code, stderr);
        return reject(new Error("Magenta stopped. Check the runtime, model and available memory."));
      }
      resolve(stdout);
    });
  });
}

export async function checkMagenta({ cli, model, backend }, signal) {
  if (!["cpu", "cuda", "vulkan", "metal"].includes(backend)) throw new Error("Unsupported Magenta backend.");
  for (const [file, name] of [[cli, "audio.cpp runtime"], [model, "Magenta model"]]) {
    const info = path.isAbsolute(file) ? await stat(file).catch(() => null) : null;
    if (!info?.isFile() || !info.size) throw new Error("Set up the local " + name + " first.");
  }
  const data = await run(cli, ["--list-loaders", "--json"], signal, 15000);
  if (!JSON.parse(data)?.loaders?.magenta_realtime_3?.tasks?.gen?.includes("offline")) {
    throw new Error("This audio.cpp build lacks offline Magenta RealTime 3 support.");
  }
}

export function magentaArgs({ model, backend }, { role, style, seed }, input, output) {
  return ["--model", model, "--family", "magenta_realtime_3", "--task", "gen",
    "--mode", "offline", "--backend", backend, "--threads", String(Math.min(8, availableParallelism())),
    "--audio", input, ...(style ? ["--text", style] : []),
    "--request-option", "target_role=" + role, "--request-option", "seed=" + seed, "--out", output];
}

// 25 Hz codec. The model anticipates its conditioning. Pre-roll keeps the
// anticipated notes inside the clip. Pad the last frame for encoder priming.
const FRAME = SR / 25;
export const BACKING_DB = -6;
const BACKING_GAIN = 10 ** (BACKING_DB / 20);
// Six frames relative to the latest input, plus the first discarded frame.
const LEAD = 7 * FRAME;

function pcmWave(samples, headerOnly = false) {
  const buf = Buffer.alloc(headerOnly ? 44 : 44 + samples * 4);
  buf.write("RIFF"); buf.writeUInt32LE(36 + samples * 4, 4);
  buf.write("WAVEfmt ", 8); buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20); buf.writeUInt16LE(2, 22);
  buf.writeUInt32LE(SR, 24); buf.writeUInt32LE(SR * 4, 28);
  buf.writeUInt16LE(4, 32); buf.writeUInt16LE(16, 34);
  buf.write("data", 36); buf.writeUInt32LE(samples * 4, 40);
  return buf;
}

export function condition(dry, length) {
  const { sr, samples } = parseWavF32(dry);
  if (sr !== SR || samples.length !== length) throw new Error("Unexpected DAW render length or rate.");
  const wav = pcmWave((Math.ceil((length + LEAD) / FRAME) + 1) * FRAME);
  let peak = 0;
  for (let i = 0; i < length; ++i) {
    const v = Math.round(Math.max(-1, Math.min(1, samples[i])) * 32767);
    peak = Math.max(peak, Math.abs(v));
    const pos = 44 + (i + LEAD) * 4;
    wav.writeInt16LE(v, pos);
    wav.writeInt16LE(v, pos + 2);
  }
  if (!(peak > 1)) throw new Error("The selected track is silent in these bars.");
  return wav;
}

export function audition(input, output, length) {
  // The supported CLI emits N-1 frames of 48 kHz stereo PCM16 with a
  // canonical RIFF header. Never stretch a truncated job to fit the song.
  const expected = input.length - 4 * FRAME;
  if (output.length !== expected || !output.subarray(0, 44).equals(pcmWave((expected - 44) / 4, true))) {
    throw new Error("Magenta returned an incomplete or incompatible WAV.");
  }
  const solo = pcmWave(length);
  output.copy(solo, 44, 44, solo.length);
  const mix = Buffer.from(solo);
  let peak = 0;
  for (let offset = 44; offset < solo.length; offset += 2) {
    const v = solo.readInt16LE(offset);
    peak = Math.max(peak, Math.abs(v));
    mix.writeInt16LE(Math.round((v * BACKING_GAIN + input.readInt16LE(offset + LEAD * 4)) / (1 + BACKING_GAIN)), offset);
  }
  if (peak <= 1) throw new Error("Magenta returned silence. Try a different role or passage.");
  return { solo, mix };
}

export async function renderMagenta(paths, selection, render, signal) {
  const dir = await mkdtemp(path.join(tmpdir(), "aiplay-mrt3-"));
  const dry = path.join(dir, "dry.wav"), file = path.join(dir, "input.wav"), out = path.join(dir, "part.wav");
  try {
    await render({ ...selection.job, out: dry });
    signal.throwIfAborted();
    const length = selection.job.n_samples;
    const input = condition(await readFile(dry), length);
    await writeFile(file, input);
    await run(paths.cli, magentaArgs(paths, selection.metadata, file, out), signal, 15 * 60_000);
    if ((await stat(out)).size > input.length) throw new Error("Unexpected Magenta output length.");
    return audition(input, await readFile(out), length);
  } finally {
    await rm(dir, { recursive: true, force: true, maxRetries: 3 });
  }
}
