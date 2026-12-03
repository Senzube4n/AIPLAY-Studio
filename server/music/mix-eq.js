import { rm } from 'node:fs/promises';
import path from 'node:path';
import { ffmpegPath } from '../clipjoin.js';
import { MIXER_CATALOG, normParams } from '../daw/mixer.js';
import { runTool } from './community-process.js';
import { comparisonGains } from './take-comparison.js';

const CEILING_DBTP = -1.1;
const SAMPLE_RATE = 48000;
const audioInput = ['-hide_banner', '-nostdin', '-nostats'];
const tag = value => String(value ?? '').replaceAll('\0', '').slice(0, 4000);

export function mixEqSettings({ eq, outputGainDb = 0 }) {
  if (!eq || typeof eq !== 'object' || Array.isArray(eq)) {
    throw new Error('Choose EQ settings.');
  }
  const { params } = MIXER_CATALOG.eq;
  for (const [key, value] of Object.entries(eq)) {
    const spec = Object.hasOwn(params, key) && params[key];
    if (!spec || (spec.type === 'bool' ? typeof value !== 'boolean'
      : spec.type === 'enum' ? value !== spec.default
      : !Number.isFinite(value) || value < spec.min || value > spec.max)) {
      throw new Error('An EQ setting is out of range.');
    }
  }
  if (!Number.isFinite(outputGainDb) || Math.abs(outputGainDb) > 12) {
    throw new Error('Output gain must be between −12 and +12 dB.');
  }
  return { eq: normParams('eq', eq), outputGainDb };
}

// FFmpeg evaluates the same static RBJ biquads used by the DAW rack. Floating
// point between filters preserves boosts until the final headroom trim.
function eqFilters({ eq, outputGainDb }) {
  const filters = [`aresample=${SAMPLE_RATE}`];
  if (eq.hp_on) filters.push(`highpass=f=${eq.hp_hz}:p=2:t=q:w=${Math.SQRT1_2}:r=f64`);
  if (eq.lp_on) filters.push(`lowpass=f=${eq.lp_hz}:p=2:t=q:w=${Math.SQRT1_2}:r=f64`);
  for (let i = 1; i <= 4; i++) {
    const gain = eq[`b${i}_gain_db`];
    if (Math.abs(gain) >= 0.01) {
      filters.push(`equalizer=f=${eq[`b${i}_hz`]}:t=q:w=${eq[`b${i}_q`]}:g=${gain}:r=f64`);
    }
  }
  if (outputGainDb) filters.push(`volume=${outputGainDb}dB:precision=double`);
  return filters.join(',');
}

async function measure(file, signal) {
  const { log } = await runTool(ffmpegPath(), [
    ...audioInput, '-i', file, '-map', '0:a:0',
    '-af', 'loudnorm=I=-23:TP=-1:LRA=7:print_format=json', '-f', 'null', '-',
  ], { signal });
  const match = /\{\s*"input_i"[\s\S]*?\}/.exec(log);
  if (!match) throw new Error('Could not measure the EQ preview.');
  const facts = JSON.parse(match[0]);
  const finite = value => typeof value === 'string' && value.trim() && Number.isFinite(Number(value))
    ? Number(value) : null;
  return { integrated: finite(facts.input_i), truePeakDb: finite(facts.input_tp) };
}

const peakTrim = peak => peak === null ? 0 : Math.min(0, CEILING_DBTP - peak);
const volume = db => 10 ** (db / 20);

function monitorGains(original, processed) {
  try {
    const { takes } = comparisonGains([{ measurement: original }, { measurement: processed }]);
    return { originalGain: takes[0].volume, processedGain: takes[1].volume, loudnessMatched: true };
  } catch {
    // Silent, very short or unusually mismatched takes can still be auditioned.
    return {
      originalGain: volume(peakTrim(original.truePeakDb)),
      processedGain: volume(peakTrim(processed.truePeakDb)),
      loudnessMatched: false,
    };
  }
}

export async function renderMixEq(input, output, settings, { signal, title, marker, attribution }) {
  const floating = path.join(path.dirname(output), 'eq-float.wav');
  try {
    await runTool(ffmpegPath(), [
      ...audioInput, '-loglevel', 'error', '-y', '-i', input, '-map', '0:a:0',
      '-af', eqFilters(settings), '-c:a', 'pcm_f32le', floating,
    ], { signal });
    const original = await measure(input, signal);
    const processed = await measure(floating, signal);
    const safetyTrimDb = peakTrim(processed.truePeakDb);
    const outputPeakDb = processed.truePeakDb === null ? null : processed.truePeakDb + safetyTrimDb;
    const metadata = ['-metadata', `title=${tag(title)}`];
    if (marker) metadata.push('-metadata', 'comment=' + tag([
      `DIGITALSOURCETYPE=${marker.digitalSourceType}`,
      `AI_DISCLOSURE=${marker.disclosure}`,
      `GENERATOR=${marker.generator}`,
    ].join('\n')));
    if (attribution) metadata.push('-metadata', `copyright=${tag(attribution)}`);
    await runTool(ffmpegPath(), [
      ...audioInput, '-loglevel', 'error', '-y', '-i', floating, '-map', '0:a:0',
      ...(safetyTrimDb ? ['-af', `volume=${safetyTrimDb}dB:precision=double`] : []),
      '-c:a', 'pcm_s24le', ...metadata, output,
    ], { signal });
    const monitor = monitorGains(original, {
      integrated: processed.integrated === null ? null : processed.integrated + safetyTrimDb,
      truePeakDb: outputPeakDb,
    });
    return { monitor, outputPeakDb, safetyTrimDb };
  } catch (error) {
    if (error.code === 'ENOENT') throw new Error('Install FFmpeg to render an EQ preview.');
    throw error;
  } finally {
    await rm(floating, { force: true }).catch(() => {});
  }
}
