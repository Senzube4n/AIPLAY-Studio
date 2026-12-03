import path from "node:path";
import { createHash } from "node:crypto";
import { realpath, stat } from "node:fs/promises";
import { blankProject, blankTrack, LIMITS, noteLedger, publishStemProject } from "./store.js";

const songFile = /^[^<>:"/\\|?*\x00-\x1f]+\.(?:flac|mp3|opus|wav)$/i;
const folderName = /^[a-z0-9_-]+$/i;
const partName = /^[a-z0-9_-]+\.flac$/i;

function refusal(message, status = 409) {
  return Object.assign(new Error(message), { status });
}

function assertUnsharedStems(takes, file, paths) {
  // Demucs folders use the song's basename without its extension.
  const key = (name) => process.platform === "win32" ? String(name).toLowerCase() : String(name);
  const requested = new Set(paths.map(key));
  for (const [other, take] of takes) {
    if (other !== file && Array.isArray(take?.stems) && take.stems.some((name) => requested.has(key(name)))) {
      throw refusal("Another take shares these stem files. Separate a copy with a unique filename.");
    }
  }
}

async function fileVersion(filename) {
  const info = await stat(filename);
  if (!info.isFile() || !info.size) throw new Error("This file is unavailable.");
  return [info.size, info.mtimeMs, info.ctimeMs];
}

async function resolveStem(root, name, basename) {
  const parts = typeof name === "string" ? name.split("/") : [];
  if (parts.length !== 3 || !folderName.test(parts[0]) || parts[1] !== basename || !partName.test(parts[2])) {
    throw refusal("Refresh stem separation for this take, then try again.");
  }
  // Keep the Demucs sidecar's model directory, even if Settings picks a
  // different model later. Each real path must be the exact recorded asset.
  const logical = path.join(root, ...parts);
  try {
    const full = await realpath(logical);
    if (path.relative(logical, full)) throw new Error("This stem moved.");
    const part = parts[2].slice(0, -5).replace(/[_-]+/g, " ");
    return { full, relative: name, name: part[0].toUpperCase() + part.slice(1), version: await fileVersion(full) };
  } catch {
    throw refusal(`The ${parts[2].slice(0, -5).replace(/[_-]+/g, " ")} stem is unavailable. Separate the stems again.`);
  }
}

export async function openStemProject({ file, takes, stemsBusy, outputDir, importClip }) {
  if (typeof file !== "string" || !songFile.test(file) || !path.basename(file, path.extname(file)).trim()) {
    throw refusal("Pick a song from the Music library.", 400);
  }
  const take = takes.get(file);
  if (!take) throw refusal("This take is unavailable in the Music library.", 404);
  if (stemsBusy?.(file)) throw refusal("Stem separation is still in progress. Try again when it finishes.");
  const paths = Array.isArray(take.stems) ? [...new Set(take.stems)].sort() : [];
  if (!paths.length) throw refusal("Separate this take's stems first.");
  if (paths.length > LIMITS.tracks) throw refusal("This take has more stems than the DAW can open.");
  assertUnsharedStems(takes, file, paths);
  const root = await realpath(outputDir);
  const source = path.join(root, file);
  await realpath(source).then((full) => {
    if (path.relative(source, full)) throw new Error("This take moved.");
    return fileVersion(full);
  }).catch(() => {
    throw refusal("This take is unavailable in the Music library.", 404);
  });
  const stemsRoot = path.join(root, "stems");
  if (await realpath(stemsRoot).then((full) => !!path.relative(stemsRoot, full), () => true)) {
    throw refusal("The saved stems are unavailable. Separate the stems again.");
  }
  const basename = path.basename(file, path.extname(file));
  const stems = await Promise.all(paths.map((name) => resolveStem(stemsRoot, name, basename)));
  const stemImport = createHash("sha256")
    .update(JSON.stringify([file, stems.map((stem) => [stem.relative, stem.version])])).digest("hex");
  const bpm = Number(take.bpm) || 120;
  const num = [2, 3, 4, 6].includes(Number(take.timesignature)) ? Number(take.timesignature) : 4;
  const doc = blankProject(`${String(take.title || basename).slice(0, 72)} (stems)`, { bpm, num, den: num === 6 ? 8 : 4 });
  doc.slug = `stems-${stemImport.slice(0, 32)}`;
  doc.stemImport = stemImport;
  const result = await publishStemProject(outputDir, doc, async (audioFolder) => {
    for (const stem of stems) {
      const clip = await importClip(audioFolder, doc.sr, stem.full, stem.name);
      const track = blankTrack(stem.name);
      track.audioClips.push(clip);
      doc.tracks.push(track);
    }
    const unchanged = (await Promise.all(stems.map((stem) => resolveStem(stemsRoot, stem.relative, basename))))
      .every((stem, i) => JSON.stringify(stem.version) === JSON.stringify(stems[i].version));
    if (!unchanged || stemsBusy?.(file) || takes.get(file)?.stems !== take.stems) {
      throw refusal("The stems changed during import. Try again once separation finishes.");
    }
    assertUnsharedStems(takes, file, paths);
    const longest = Math.max(...doc.tracks.map((track) => track.audioClips[0].durSamples)) / doc.sr;
    const meter = doc.meterMap[0];
    const barSeconds = 60 / doc.tempoMap[0].bpm * meter.num * 4 / meter.den;
    doc.lengthBars = Math.max(1, Math.ceil(longest / barSeconds));
    if (doc.lengthBars > LIMITS.lengthBars) {
      // The audio keeps its exact sample position. Use a longer default grid
      // if the take's requested tempo would exceed the project's bar limit.
      doc.tempoMap[0].bpm = 60;
      doc.meterMap[0] = { atBar: 1, num: 4, den: 4 };
      doc.lengthBars = Math.ceil(longest / 4);
      if (doc.lengthBars > LIMITS.lengthBars) throw refusal("These stems exceed the DAW project length limit.");
    }
    noteLedger(doc, { action: "import_stems", by: "user", detail: `${doc.tracks.length} stems from ${file}` });
  });
  return { ...result, imported: result.reused ? [] : doc.tracks.map((track, i) => ({
    id: track.id, source: stems[i].relative, clip: track.audioClips[0],
  })) };
}
