const endpoint = "/api/music/stem-mix";
const eqBands = [
  ["b1_gain_db", "Low", 120], ["b2_gain_db", "Low-mid", 500],
  ["b3_gain_db", "High-mid", 2000], ["b4_gain_db", "High", 6000],
];
const db = n => (n > 0 ? "+" : "") + n + " dB";
const clock = n => Math.floor(n / 60) + ":" + String(Math.floor(n % 60)).padStart(2, "0");

function stemStrip(doc, stem, settings, index, changed) {
  const make = (tag, cls, text) => {
    const node = doc.createElement(tag);
    if (cls) node.className = cls;
    if (text) node.textContent = text;
    return node;
  };
  const row = make("section", "stem-strip");
  row.setAttribute("aria-label", stem.name);
  const head = make("div", "stem-strip-head");
  head.append(make("strong", "", stem.name));
  for (const [key, name] of [["mute", "Mute"], ["solo", "Solo"]]) {
    const button = make("button", "edtool sm", name);
    button.type = "button";
    button.setAttribute("aria-label", name + " " + stem.name);
    if (key === "solo") button.title = "Soloed stems play even when muted.";
    button.setAttribute("aria-pressed", String(settings[key]));
    button.addEventListener("click", () => {
      settings[key] = !settings[key];
      button.setAttribute("aria-pressed", String(settings[key]));
      changed(true);
    });
    head.append(button);
  }
  const eqButton = make("button", "edtool sm", "EQ");
  eqButton.type = "button";
  function markEq() {
    const active = settings.eq.hp_on || settings.eq.lp_on || eqBands.some(([key]) => Number(settings.eq[key]) !== 0);
    eqButton.textContent = active ? "EQ on" : "EQ";
    eqButton.setAttribute("aria-label", stem.name + (active ? " EQ on" : " EQ"));
  }
  markEq();
  const bands = make("div", "mix-bands");
  bands.id = "stemMixEq" + index;
  bands.hidden = true;
  eqButton.setAttribute("aria-controls", bands.id);
  eqButton.setAttribute("aria-expanded", "false");
  eqButton.addEventListener("click", () => {
    bands.hidden = !bands.hidden;
    eqButton.setAttribute("aria-expanded", String(!bands.hidden));
  });
  head.append(eqButton);
  const fader = make("div", "stem-fader");
  row.append(head, fader, bands);
  function slider(parent, key, label, min, max, step, unit, text) {
    const field = make("input"), out = make("output");
    const target = key === "fader" ? settings : settings.eq;
    field.id = "stemMix" + index + "-" + key;
    field.type = "range"; field.min = min; field.max = max; field.step = step;
    field.value = target[key];
    field.setAttribute("aria-label", stem.name + " " + label);
    out.setAttribute("for", field.id);
    if (text) {
      const name = make("label", "", label + " ");
      name.htmlFor = field.id;
      name.append(make("small", "", text));
      parent.append(name);
    }
    const paint = () => {
      out.textContent = unit === "Hz" ? field.value + " Hz" : db(Number(field.value));
      field.setAttribute("aria-valuetext", out.textContent);
    };
    paint();
    function adjust(commit) {
      const value = Number(field.value);
      const modified = value !== target[key];
      target[key] = value;
      paint();
      if (key !== "fader") markEq();
      changed(commit, modified);
    }
    field.addEventListener("input", () => adjust(false));
    field.addEventListener("change", () => adjust(true));
    parent.append(field, out);
    return field;
  }
  slider(fader, "fader", "volume", -60, 12, 0.5, "dB");
  const lowCut = make("input"), cutLabel = make("label");
  lowCut.type = "checkbox"; lowCut.checked = settings.eq.hp_on;
  lowCut.setAttribute("aria-label", stem.name + " low cut");
  cutLabel.append(lowCut, doc.createTextNode(" Low cut"));
  bands.append(cutLabel);
  const hz = slider(bands, "hp_hz", "low cut frequency", 10, 1000, 1, "Hz");
  hz.disabled = !lowCut.checked;
  lowCut.addEventListener("change", () => {
    settings.eq.hp_on = lowCut.checked;
    markEq();
    hz.disabled = !lowCut.checked;
    changed(true);
  });
  for (const [key, label, fallback] of eqBands) {
    const hz = settings.eq[key.replace("_gain_db", "_hz")] ?? fallback;
    slider(bands, key, label, -18, 18, 0.5, "dB", hz >= 1000 ? (hz / 1000) + " kHz" : hz + " Hz");
  }
  return row;
}

export function mountMusicStemMixer({ pauseOthers, onMixEdited, mainAudio, doc = document,
  request = globalThis.fetch, audioFactory }) {
  const el = id => doc.getElementById(id);
  const panel = el("stemMixer"), rows = el("stemMixRows"), play = el("stemMixPlay");
  const seek = el("stemMixSeek"), time = el("stemMixTime"), retry = el("stemMixRetry");
  const status = el("stemMixStatus"), audioStatus = el("stemMixAudioStatus"), clip = el("stemMixClip");
  let selected, transportId = 0, decoding = false, decoded = false, cursor = 0, clockTimer, peakUntil = 0;
  const sessions = new Map();
  const audio = audioFactory({ onEnded() { clearInterval(clockTimer); cursor = 0; paintTransport(); } });

  function chip(node, text = "", tone = "") {
    node.hidden = !text;
    node.className = "chip " + tone;
    node.textContent = text;
  }
  function paintStatus(s) {
    if (selected !== s) return;
    retry.hidden = !s.error;
    retry.textContent = s.conflict ? "Reload saved mix" : "Retry";
    if (s.error) chip(status, s.error.message, "err");
    else if (s.loading) chip(status, "Loading mix…", "busy");
    else if (s.saving || s.dirty) chip(status, "Saving mix…", "busy");
    else chip(status, s.saved ? "Mix saved" : "", "ok");
  }
  async function json(url, options) {
    const response = await request(url, options);
    const body = await response.json();
    if (!response.ok || body.error) throw Object.assign(Error(body.error || "Stem mix unavailable."), { status: response.status });
    return body;
  }
  function monitor() { audio.setVolume(mainAudio.muted ? 0 : mainAudio.volume); }
  function applyChannels(s) {
    audio.update({ stems: Object.fromEntries(Object.entries(s.settings).map(([id, strip]) =>
      [id, { gainDb: strip.fader, mute: strip.mute, solo: strip.solo, eq: strip.eq }])), masterGainDb: 0 });
  }
  function paintTransport() {
    const length = audio.duration() || selected?.duration || 0;
    const pos = decoded ? audio.position() : cursor;
    const playing = audio.playing();
    if (!playing) peakUntil = 0;
    else if (audio.peak() > 1) peakUntil = Date.now() + 1200;
    clip.hidden = Date.now() >= peakUntil;
    const ready = !!selected?.settings && !selected.loading && !(selected.error && !selected.dirty);
    play.disabled = !ready;
    play.textContent = decoding ? "Cancel" : playing ? "Pause" : "Play stems";
    seek.disabled = !length || !ready;
    seek.max = String(length);
    seek.value = String(pos);
    time.textContent = clock(pos) + " / " + clock(length);
    seek.setAttribute("aria-valuetext", clock(pos) + " of " + clock(length));
  }
  function stop(release = false) {
    transportId++;
    clearInterval(clockTimer);
    if (decoded) cursor = audio.position();
    if (release || decoding) { audio.clear(); decoded = false; }
    else audio.pause();
    decoding = false;
    chip(audioStatus);
    paintTransport();
  }
  function changes(s, writeNow, modified) {
    if (selected !== s || !s.settings) return;
    if (modified) {
      s.dirty = true;
      onMixEdited?.(s.file);
      applyChannels(s);
    } else if (!s.dirty) return;
    s.error = s.conflict ? s.error : null;
    clearTimeout(s.timer);
    if (!s.error) {
      if (writeNow) void save(s).catch(() => {});
      else s.timer = setTimeout(() => { void save(s).catch(() => {}); }, 450);
    }
    paintStatus(s);
  }
  function save(s) {
    clearTimeout(s.timer);
    if (s.saving) return s.saving;
    if (s.conflict) return Promise.reject(s.error);
    if (!s.dirty) return Promise.resolve();
    s.saving = (async () => {
      do {
        s.dirty = false;
        const response = await json(endpoint, { method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ file: s.file, sourceRevision: s.sourceRevision, revision: s.revision, settings: s.settings }) });
        s.revision = response.revision;
        s.saved = true;
        s.error = null;
      } while (s.dirty);
    })().catch(error => {
      s.dirty = true;
      s.error = error;
      s.conflict = error.status === 409;
      throw error;
    }).finally(() => {
      s.saving = null;
      if (selected !== s && !s.dirty && sessions.get(s.file) === s) sessions.delete(s.file);
      paintStatus(s);
    });
    paintStatus(s);
    return s.saving;
  }
  function draw(s) {
    if (selected !== s) return;
    rows.replaceChildren(...s.stems.map((stem, i) => stemStrip(doc, stem, s.settings[stem.id], i,
      (now, modified = true) => changes(s, now, modified))));
    applyChannels(s);
    paintTransport();
  }
  function read(s) {
    if (s.loading) return s.loading;
    s.loading = json(endpoint + "?file=" + encodeURIComponent(s.file)).then(record => {
      Object.assign(s, { revision: record.revision, sourceRevision: record.sourceRevision, settings: record.settings,
        stems: record.stems, duration: record.durationSeconds || s.duration, dirty: false, conflict: false, error: null });
      draw(s);
    }).catch(error => { s.error = error; }).finally(() => {
      s.loading = null;
      if (selected === s) { paintStatus(s); paintTransport(); }
    });
    paintStatus(s);
    return s.loading;
  }
  function open(s) {
    if (s.loading) return;
    if (s.settings && (s.dirty || s.saving)) { draw(s); paintStatus(s); }
    else {
      rows.replaceChildren();
      play.disabled = seek.disabled = true;
      void read(s);
    }
  }
  function update(track, art) {
    const paths = (Array.isArray(track?.stems) ? track.stems : []).filter(p => typeof p === "string" && /\.flac$/i.test(p)).sort();
    const sameJob = j => j?.kind === "stems" && j.file === track?.file;
    const available = !!paths.length && !sameJob(art?.current) && !art?.items?.some(sameJob);
    const key = available ? JSON.stringify([track.file, paths]) : null;
    if ((selected?.key || null) === key) return;
    const old = selected;
    if (old?.dirty && !old.error) void save(old).catch(() => {});
    if (old && !old.saving && !old.dirty) sessions.delete(old.file);
    stop(true);
    selected = null;
    cursor = 0;
    rows.replaceChildren();
    panel.hidden = !available;
    chip(status);
    retry.hidden = true;
    if (available) {
      const cached = sessions.get(track.file);
      selected = cached?.key === key ? cached : { file: track.file, key, duration: track.durationSeconds || 0 };
      sessions.set(track.file, selected);
      if (panel.open) open(selected);
    }
    paintTransport();
  }
  async function flush(file) {
    const s = sessions.get(file);
    if (!s) return null;
    if (s.loading) await s.loading;
    if (s.error) throw s.error;
    if (!s.settings) return null;
    await save(s);
    return { sourceRevision: s.sourceRevision, revision: s.revision };
  }
  play.addEventListener("click", async () => {
    if (decoding || audio.playing()) { stop(); return; }
    const s = selected;
    if (!s?.settings || !panel.open) return;
    const turn = ++transportId;
    try {
      pauseOthers();
      monitor();
      chip(audioStatus);
      if (!decoded) {
        decoding = true;
        chip(audioStatus, "Loading stem audio…", "busy");
        paintTransport();
        const loading = audio.load(s.stems.map(stem => stem.id), {
          duration: s.duration, etags: Object.fromEntries(s.stems.map(stem => [stem.id, stem.etag])),
        });
        applyChannels(s);
        const length = await loading;
        if (turn !== transportId || length === null) return;
        decoded = true;
        audio.seek(cursor);
      }
      if (!await audio.play() || turn !== transportId) return;
      clockTimer = setInterval(paintTransport, 160);
    } catch (error) {
      if (turn === transportId) { stop(true); chip(audioStatus, error.message, "err"); }
      return;
    } finally {
      if (turn === transportId) { decoding = false; chip(audioStatus); paintTransport(); }
    }
  });
  seek.addEventListener("input", () => {
    cursor = Number(seek.value);
    if (decoded) audio.seek(cursor);
    if (!audio.playing()) clearInterval(clockTimer);
    paintTransport();
  });
  mainAudio.addEventListener("volumechange", monitor);
  panel.addEventListener("toggle", () => {
    if (!selected) return;
    if (panel.open) open(selected);
    else { stop(true); if (selected.dirty && !selected.error) void save(selected).catch(() => {}); }
  });
  retry.addEventListener("click", () => {
    const s = selected;
    if (!s || s.loading || s.saving) return;
    if (!s.settings || s.conflict) {
      stop(true);
      rows.replaceChildren();
      play.disabled = seek.disabled = true;
      void read(s);
    } else {
      s.error = null;
      void save(s).catch(() => {});
    }
  });
  return { update, flush, stop };
}
