// The same transport auditions the original and the rendered WAV. The monitor
// correction is playback-only; keeping a version uses the server's WAV unchanged.
export function mountMusicMix({ mainAudio, pauseMain, refreshLibrary, openSaved, doc = document,
  request = globalThis.fetch, wait = (ms) => new Promise(resolve => setTimeout(resolve, ms)) }) {
  const el = (id) => doc.getElementById(id);
  const panel = el("takeMix"), media = el("mixAudio"), seek = el("mixSeek");
  const cut = el("mixCut"), frequency = el("mixHz"), gain = el("mixGain");
  const bands = ["mixLow", "mixLowMid", "mixHighMid", "mixHigh"].map(el);
  const sliders = [frequency, ...bands, gain];
  const original = el("mixOriginal"), processed = el("mixProcessed");
  const preview = el("mixPreview"), keep = el("mixKeep"), play = el("mixPlay");
  const savedLink = el("mixOpenSaved");
  const status = el("mixStatus"), peak = el("mixPeak"), time = el("mixTime");
  let track, result, revision = 0, pending = false, saving = false;
  let activeLaunch, release = Promise.resolve();
  let side = "original", positionToLoad = null, playing = false, playbackRevision = 0;

  function show(message = "", tone = "", detail = "") {
    status.hidden = !message;
    status.className = "chip " + tone;
    status.textContent = message;
    status.title = detail;
  }
  function clock(seconds) {
    const whole = Math.max(0, Math.floor(seconds || 0));
    return Math.floor(whole / 60) + ":" + String(whole % 60).padStart(2, "0");
  }
  function position() { return positionToLoad ?? media.currentTime ?? 0; }
  function transport() {
    const duration = Number.isFinite(media.duration) ? media.duration : Number(track?.durationSeconds) || 0;
    const current = position();
    seek.disabled = !duration;
    seek.max = String(duration);
    seek.value = String(current);
    seek.setAttribute("aria-valuetext", clock(current) + " of " + clock(duration));
    time.textContent = clock(current) + " / " + clock(duration);
    play.textContent = playing ? "Pause" : "Play";
  }
  function volume() {
    const factor = side === "original" ? result?.monitor?.originalGain : result?.monitor?.processedGain;
    media.volume = mainAudio.volume * (Number.isFinite(factor) ? Math.min(1, Math.max(0, factor)) : 1);
    media.muted = mainAudio.muted;
  }
  function paint() {
    frequency.disabled = !cut.checked;
    for (const slider of sliders) {
      const n = Number(slider.value);
      const label = slider === frequency ? n + " Hz" : (n > 0 ? "+" : "") + n + " dB";
      el(slider.id + "Value").textContent = label;
      slider.setAttribute("aria-valuetext", label);
    }
    original.setAttribute("aria-pressed", String(side === "original"));
    processed.setAttribute("aria-pressed", String(side === "processed"));
    processed.disabled = !result;
    preview.disabled = !track || pending || saving;
    keep.disabled = !result || saving || !!result.keptAs;
    keep.hidden = !!result?.keptAs;
    savedLink.hidden = !result?.keptAs || !openSaved;
    savedLink.disabled = saving;
    peak.hidden = !result;
    peak.textContent = result ? "Output peak " + (Number.isFinite(result.outputPeakDb)
      ? result.outputPeakDb.toFixed(1) + " dBTP" : "unavailable") : "";
    volume();
    transport();
  }
  function stop() {
    playbackRevision++;
    playing = false;
    media.pause();
    transport();
  }
  async function start() {
    if (!track || !panel.open) return;
    const ticket = ++playbackRevision;
    if (!mainAudio.paused) {
      if (mainAudio.getAttribute("src") === "/api/audio/" + encodeURIComponent(track.file)) {
        setPosition(mainAudio.currentTime);
      }
      pauseMain();
    }
    playing = true;
    transport();
    try { await media.play(); }
    catch (error) {
      if (ticket !== playbackRevision) return;
      stop();
      show(error.message || "Playback unavailable", "err");
    }
  }
  function select(next) {
    const seconds = position();
    side = next;
    const url = side === "processed" ? result?.outputUrl : result?.originalUrl || (track && "/api/audio/" + encodeURIComponent(track.file));
    if (url && panel.open && media.getAttribute("src") !== url) {
      const resume = playing;
      stop();
      positionToLoad = seconds;
      media.src = url;
      media.load();
      if (resume) void start();
    }
    paint();
  }
  function resetValues() {
    cut.checked = false;
    for (const slider of sliders) slider.value = slider.defaultValue;
  }
  function invalidate() {
    revision++;
    // The server owns one EQ renderer. A user can edit or change takes before
    // the initial POST returns its ID, so wait for that exact ID to release it.
    if (activeLaunch) {
      release = activeLaunch.then(({ run }) => {
        if (run?.id && ["running", "queued"].includes(run.state)) return post({ action: "cancelMix", run: run.id });
      }).catch(() => {});
      activeLaunch = null;
    }
    result = null;
    pending = saving = false;
    select("original");
    show();
  }
  function update(next) {
    if (track?.file === next?.file) return;
    stop();
    media.removeAttribute("src");
    media.load();
    positionToLoad = 0;
    track = next;
    resetValues();
    invalidate();
  }
  function settings() {
    const eq = { hp_on: cut.checked, hp_hz: Number(frequency.value) };
    bands.forEach((field, i) => { eq["b" + (i + 1) + "_gain_db"] = Number(field.value); });
    return { eq, outputGainDb: Number(gain.value) };
  }
  async function post(body) {
    const res = await request("/api/music-tools", { method: "POST",
      headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const data = await res.json();
    if (!res.ok || data.error) throw Error(data.error || "Music request failed (" + res.status + ").");
    return data;
  }
  preview.addEventListener("click", async () => {
    if (preview.disabled) return;
    invalidate();
    const ticket = revision;
    pending = true;
    show("Rendering EQ…", "busy");
    paint();
    try {
      await release;
      if (ticket !== revision) return;
      activeLaunch = post({ action: "mixEq", file: track.file, ...settings() });
      let { run } = await activeLaunch;
      if (!run?.id) throw Error("Missing preview run.");
      const id = run.id;
      while (ticket === revision && ["queued", "running"].includes(run.state)) {
        await wait(800);
        if (ticket !== revision) return;
        ({ run } = await post({ action: "read", run: id }));
        if (run?.id !== id) throw Error("Preview run changed.");
      }
      if (ticket !== revision) return;
      activeLaunch = null;
      if (run.state !== "done" || !run.outputUrl || !run.originalUrl) throw Error(run.error || "EQ preview failed.");
      result = run;
      select("processed");
      show(run.monitor?.loudnessMatched === false ? "Loudness match unavailable" : "Level-matched preview", run.monitor?.loudnessMatched === false ? "warn" : "ok");
    } catch (error) {
      if (ticket === revision) show(error.message, "err");
    } finally {
      if (ticket === revision) { activeLaunch = null; pending = false; paint(); }
    }
  });
  keep.addEventListener("click", async () => {
    if (keep.disabled) return;
    const ticket = revision, id = result.id;
    saving = true;
    paint();
    show("Saving version…", "busy");
    try {
      const saved = await post({ action: "keep", run: id });
      if (!saved.file) throw Error("Missing saved version.");
      if (ticket === revision) {
        result.keptAs = saved.file;
        show("Version saved", "ok", saved.file);
      }
      await refreshLibrary();
    } catch (error) {
      if (ticket === revision) show(error.message, "err");
    } finally {
      if (ticket === revision) { saving = false; paint(); }
    }
  });
  savedLink.addEventListener("click", async () => {
    const file = result?.keptAs, ticket = revision;
    if (!file || !openSaved || savedLink.disabled) return;
    if (openSaved(file)) return;
    await refreshLibrary();
    if (ticket === revision && !openSaved(file)) show("Saved version unavailable", "warn", file);
  });
  cut.addEventListener("change", invalidate);
  for (const slider of sliders) slider.addEventListener("input", invalidate);
  el("mixReset").addEventListener("click", () => { resetValues(); invalidate(); });
  original.addEventListener("click", () => select("original"));
  processed.addEventListener("click", () => { if (result) select("processed"); });
  play.addEventListener("click", () => { if (playing) stop(); else { select(side); void start(); } });
  function setPosition(seconds) {
    if (media.readyState) { positionToLoad = null; media.currentTime = seconds; }
    else positionToLoad = seconds;
    transport();
  }
  seek.addEventListener("input", () => setPosition(Number(seek.value)));
  media.addEventListener("loadedmetadata", () => {
    if (positionToLoad !== null && media.readyState) {
      media.currentTime = Math.min(positionToLoad, Number.isFinite(media.duration) ? media.duration : Infinity);
      positionToLoad = null;
    }
    transport();
  });
  media.addEventListener("timeupdate", transport);
  media.addEventListener("durationchange", transport);
  media.addEventListener("ended", () => { if (media.ended) stop(); });
  media.addEventListener("error", () => {
    if (media.error && media.hasAttribute("src") && track) { stop(); show("Audio unavailable", "err"); }
  });
  mainAudio.addEventListener("play", () => { if (!mainAudio.paused) stop(); });
  mainAudio.addEventListener("volumechange", volume);
  panel.addEventListener("toggle", () => { if (panel.open) select(side); else stop(); });
  return { update, stop, open() { panel.open = true; panel.querySelector("summary").focus(); } };
}
