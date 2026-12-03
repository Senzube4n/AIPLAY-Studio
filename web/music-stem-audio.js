const BAND_HZ = [120, 500, 2000, 6000];
const MAX_STEMS = 32; // Matches DAW project's track limit.
const MAX_ENCODED = 96 * 1024 ** 2;
const MAX_DECODED = 512 * 1024 ** 2;
const SIZE_MESSAGE = "This take is too large for browser playback. Open it in the DAW.";
const SMOOTH_SECONDS = 0.008;
const START_SECONDS = 0.025;
const CUT_Q_DB = 20 * Math.log10(Math.SQRT1_2);

const clip = (value, min, max, fallback = min) =>
  Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback;
const gain = db => 10 ** (db / 20);

function makeAudioContext() {
  const Audio = globalThis.AudioContext || globalThis.webkitAudioContext;
  if (!Audio) throw new Error("This browser cannot play the stem mix.");
  try { return new Audio({ sampleRate: 48000, latencyHint: "interactive" }); }
  catch (error) {
    if (error.name !== "NotSupportedError") throw error;
    return new Audio({ latencyHint: "interactive" });
  }
}

function stemUrl(name) {
  const parts = typeof name === "string" ? name.split("/") : [];
  if (parts.length !== 3 || name.length > 1024 || name.includes("..")
      || !/^[\w-]+$/.test(parts[0]) || !/^[^<>:"\\|?*\p{Cc}]+$/u.test(parts[1])
      || !/^[\w-]+\.flac$/i.test(parts[2])) throw new Error("A saved stem path is invalid.");
  return `/api/stem/${encodeURIComponent(name)}`;
}

// FLAC STREAMINFO is always the first block. Bound float PCM at the output
// sample rate before decodeAudioData allocates the decoded track (RFC 9639).
function checkFlacSize(bytes, sampleRate, remaining) {
  if (bytes.length < 42) throw new Error("A stem has incomplete FLAC audio.");
  const header = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (header.getUint32(0) !== 0x664c6143 || (header.getUint32(4) & 0x7fffffff) !== 34) {
    throw new Error("A stem has invalid FLAC audio.");
  }
  const format = header.getUint32(18);
  const rate = format >>> 12;
  const channels = ((format >>> 9) & 7) + 1;
  const frames = (format & 15) * 2 ** 32 + header.getUint32(22);
  if (!rate || !frames || channels > 2) throw new Error("A stem has an unsupported FLAC format.");
  if (Math.ceil(frames * sampleRate / rate) * channels * 4 > remaining) throw new Error(SIZE_MESSAGE);
}

async function receiveStem(response, signal, sampleRate, remaining) {
  if (response.status === 412) throw new Error("The saved stems changed. Reopen the mixer.");
  if (!response.ok) throw new Error("Could not load a saved stem.");
  const size = Number(response.headers.get("content-length"));
  if (size > MAX_ENCODED) throw new Error(SIZE_MESSAGE);
  const reader = response.body.getReader();
  const header = new Uint8Array(42);
  const chunks = [];
  let bytes, received = 0, complete = false;
  try {
    while (true) {
      const { value, done } = await reader.read();
      signal.throwIfAborted();
      if (done) break;
      const next = received + value.length;
      if (next > MAX_ENCODED) throw new Error(SIZE_MESSAGE);
      if (size > 0 && next > size) throw new Error("A saved stem changed while loading.");
      if (received < header.length) {
        header.set(value.subarray(0, header.length - received), received);
        if (next >= header.length) {
          checkFlacSize(header, sampleRate, remaining);
          if (size > 0) {
            bytes = new Uint8Array(size);
            let offset = 0;
            for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
            chunks.length = 0;
          }
        }
      }
      if (bytes) bytes.set(value, received);
      else chunks.push(value);
      received = next;
    }
    if (received < header.length || (size > 0 && received !== size)) throw new Error("A stem has incomplete FLAC audio.");
    if (!bytes) {
      bytes = new Uint8Array(received);
      let offset = 0;
      for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
    }
    complete = true;
    return bytes.buffer;
  } finally {
    if (!complete) void reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

export function createStemAudio({ request = globalThis.fetch, onEnded = () => {}, makeContext = makeAudioContext } = {}) {
  let context, master, monitor, split, left, right, samples;
  let selection, run, end = 0, offset = 0, volume = 1, disposed = false;
  let playTurn = 0;
  let settings = {}, masterDb = 0;
  let strips = [];
  let decodeTail = Promise.resolve();
  const targets = new WeakMap();

  function set(param, value, immediate = false) {
    if (targets.get(param) === value) return;
    if (immediate) param.value = value;
    else {
      param.cancelScheduledValues(context.currentTime);
      param.setTargetAtTime(value, context.currentTime, SMOOTH_SECONDS);
    }
    targets.set(param, value);
  }

  function ensureContext() {
    if (context) return context;
    context = makeContext();
    master = context.createGain();
    monitor = context.createGain();
    // Measure both channels separately. A mono downmix can hide peaks when
    // stereo channels differ or cancel. Monitoring gain is downstream.
    split = context.createChannelSplitter(2);
    left = context.createAnalyser();
    right = context.createAnalyser();
    left.fftSize = right.fftSize = 8192;
    samples = new Float32Array(left.fftSize);
    split.connect(left, 0);
    split.connect(right, 1);
    master.connect(split);
    master.connect(monitor).connect(context.destination);
    set(master.gain, gain(masterDb), true);
    set(monitor.gain, volume, true);
    return context;
  }

  function makeStrip(id, buffer) {
    const input = context.createGain();
    const fader = context.createGain();
    const nodes = [input, fader];
    let tail = input;
    const cuts = ["highpass", "lowpass"].map(type => {
      const filter = context.createBiquadFilter();
      const dry = context.createGain(), wet = context.createGain(), output = context.createGain();
      filter.type = type;
      filter.Q.value = CUT_Q_DB;
      tail.connect(dry).connect(output);
      tail.connect(filter).connect(wet).connect(output);
      tail = output;
      nodes.push(filter, dry, wet, output);
      return { filter, dry, wet };
    });
    const bands = BAND_HZ.map(() => {
      const band = context.createBiquadFilter();
      band.type = "peaking";
      tail.connect(band);
      tail = band;
      nodes.push(band);
      return band;
    });
    tail.connect(fader).connect(master);
    return { id, buffer, input, fader, cuts, bands, nodes };
  }

  function apply(immediate = false) {
    if (!context) return;
    const anySolo = strips.some(({ id }) => settings[id]?.solo === true);
    for (const strip of strips) {
      const row = settings[strip.id] || {};
      const eq = row.eq || {};
      const audible = anySolo ? row.solo === true : row.mute !== true;
      set(strip.fader.gain, audible ? gain(clip(row.gainDb, -60, 12, 0)) : 0, immediate);
      for (const [index, [enabled, hz]] of [[eq.hp_on, clip(eq.hp_hz, 10, 1000, 80)],
        [eq.lp_on, clip(eq.lp_hz, 200, 20000, 12000)]].entries()) {
        const { filter, dry, wet } = strip.cuts[index];
        set(filter.frequency, Math.min(hz, context.sampleRate / 2 - 1), immediate);
        set(dry.gain, enabled === true ? 0 : 1, immediate);
        set(wet.gain, enabled === true ? 1 : 0, immediate);
      }
      for (const [index, band] of strip.bands.entries()) {
        const key = `b${index + 1}`;
        set(band.frequency, Math.min(clip(eq[`${key}_hz`], 20, 20000, BAND_HZ[index]), context.sampleRate / 2 - 1), immediate);
        set(band.Q, clip(eq[`${key}_q`], 0.1, 12, 1), immediate);
        set(band.gain, clip(eq[`${key}_gain_db`], -18, 18, 0), immediate);
      }
    }
    set(master.gain, gain(masterDb), immediate);
  }

  function stopRun() {
    const previous = run;
    run = null;
    if (!previous) return;
    for (const source of previous.sources) {
      source.onended = null;
      source.stop();
      source.disconnect();
    }
  }

  function clearSelection() {
    playTurn++;
    selection?.controller.abort();
    selection?.buffers.clear();
    selection = null;
    stopRun();
    for (const strip of strips) for (const node of strip.nodes) node.disconnect();
    strips = [];
    end = offset = 0;
  }

  function position() {
    return run ? Math.min(end, offset + Math.max(0, context.currentTime - run.when)) : offset;
  }

  function startRun() {
    const playing = { sources: [], when: context.currentTime + START_SECONDS };
    run = playing;
    let last, longest = 0;
    for (const strip of strips) {
      if (offset >= strip.buffer.duration) continue;
      const source = context.createBufferSource();
      source.buffer = strip.buffer;
      source.connect(strip.input);
      source.start(playing.when, offset);
      playing.sources.push(source);
      if (strip.buffer.duration <= longest) continue;
      last = source;
      longest = strip.buffer.duration;
    }
    last.onended = () => {
      if (run !== playing) return;
      stopRun();
      offset = end;
      onEnded();
    };
  }

  return {
    async load(paths, { duration, etags = {} } = {}) {
      clearSelection();
      if (disposed) return null;
      if (!Array.isArray(paths) || !paths.length || paths.length > MAX_STEMS) throw new Error(SIZE_MESSAGE);
      if (new Set(paths).size !== paths.length) throw new Error("Some saved stems are duplicated.");
      const urls = paths.map(stemUrl);
      const ctx = ensureContext();
      if (duration * ctx.sampleRate * paths.length * 4 > MAX_DECODED) throw new Error(SIZE_MESSAGE);
      const resume = (ctx.state === "running" ? Promise.resolve() : ctx.resume()).catch(error => error);
      const loading = { controller: new AbortController(), buffers: new Map() };
      selection = loading;
      const { signal } = loading.controller;
      const abandoned = new Promise(resolve => signal.addEventListener("abort", resolve, { once: true }));
      let remaining = MAX_DECODED;
      try {
        for (const [index, url] of urls.entries()) {
          // A native decode can't be aborted. Serialize fetch and decode so a
          // replacement can't accumulate compressed files behind stale work.
          const pending = decodeTail.then(async () => {
            signal.throwIfAborted();
            const etag = etags[paths[index]];
            const response = await request(url, { signal, redirect: "error", ...(etag && { headers: { "If-Match": etag } }) });
            const bytes = await receiveStem(response, signal, ctx.sampleRate, remaining);
            signal.throwIfAborted();
            return ctx.decodeAudioData(bytes);
          });
          decodeTail = pending.then(() => {}, () => {});
          const buffer = await pending;
          signal.throwIfAborted();
          remaining -= buffer.length * buffer.numberOfChannels * 4;
          if (remaining < 0) throw new Error(SIZE_MESSAGE);
          if (!Number.isFinite(buffer.duration) || buffer.duration <= 0) throw new Error("A stem has no audio.");
          loading.buffers.set(paths[index], buffer);
        }
        const resumeError = await Promise.race([resume, abandoned]);
        signal.throwIfAborted();
        if (resumeError) throw new Error("The browser could not start audio playback.");
        strips = Array.from(loading.buffers, ([id, buffer]) => makeStrip(id, buffer));
        loading.buffers.clear();
        end = Math.max(...strips.map(({ buffer }) => buffer.duration));
        apply(true);
        return end;
      } catch (error) {
        if (selection !== loading) return null;
        clearSelection();
        throw error;
      }
    },
    async play() {
      const turn = ++playTurn;
      if (!end || !context) return false;
      if (context.state !== "running") await context.resume();
      if (turn !== playTurn || !end) return false;
      if (!run) {
        if (offset >= end) offset = 0;
        startRun();
      }
      return true;
    },
    pause() { playTurn++; offset = position(); stopRun(); },
    seek(seconds) {
      const resume = !!run;
      stopRun();
      offset = clip(seconds, 0, end);
      if (resume && offset < end) startRun();
    },
    position,
    duration: () => end,
    playing: () => !!run,
    update({ stems = {}, masterGainDb = 0 } = {}) {
      settings = stems;
      masterDb = clip(masterGainDb, -60, 12, 0);
      apply();
    },
    setVolume(value) {
      volume = clip(value, 0, 1, 1);
      if (monitor) set(monitor.gain, volume);
    },
    peak() {
      if (!run) return 0;
      let peak = 0;
      for (const meter of [left, right]) {
        meter.getFloatTimeDomainData(samples);
        for (const sample of samples) peak = Math.max(peak, Math.abs(sample));
      }
      return peak;
    },
    clear() { clearSelection(); settings = {}; masterDb = 0; apply(); },
    async dispose() {
      if (disposed) return;
      disposed = true;
      clearSelection();
      if (!context) return;
      const closing = context;
      context = master = monitor = split = left = right = samples = null;
      if (closing.state !== "closed") await closing.close();
    },
  };
}
