/** Local, explicitly requested generation. The preview belongs to this
 * opening of the dialog, even if a request outlives a close and reopen. */
async function request(action, body, signal) {
  const response = await fetch("/api/daw/accompaniment", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action, ...body }), signal,
  });
  if (response.ok && action === "listen") return response.blob();
  const data = await response.json();
  if (!response.ok || data.error) throw new Error(data.error || "Accompaniment failed.");
  return data;
}

export function mountAccompaniment({ S, captureSession, sessionCurrent, noteEditBusy,
  beginEdit, finishEdit, refreshDoc, selectTrack, status }) {
  const dlg = document.getElementById("backingDlg");
  const find = selector => dlg.querySelector(selector);
  const form = find("form"), controls = form.elements, fields = find("fieldset");
  const preview = find("[data-preview]"), player = find("audio"), message = find("[role=status]");
  const submit = find("[type=submit]"), close = find("[data-close]"), reset = find("[data-reset]"), keep = find("[data-keep]");
  let current;

  function paint() {
    const { ready, busy, saving, token } = current;
    const a = controls.fromBar.valueAsNumber, b = controls.toBar.valueAsNumber;
    const first = S.timeline[a - 1], last = S.timeline[b - 1];
    const duration = first && last && b >= a ? last.sec + last.secLen - first.sec : 0;
    const ok = duration >= 1 && duration <= 60 && b - a < 16;
    find("[data-range]").textContent = ok
      ? (b - a + 1) + (a === b ? " bar · " : " bars · ") + duration.toFixed(1) + " s"
      : "Choose 1 to 16 bars lasting 1 to 60 seconds.";
    fields.disabled = !!(busy || token);
    submit.disabled = !ready || !!busy || !ok;
    submit.hidden = !!token;
    keep.hidden = reset.hidden = preview.hidden = !token;
    keep.disabled = reset.disabled = controls.solo.disabled = !!busy;
    close.disabled = !!saving;
    close.textContent = busy && !saving ? "Cancel" : "Close";
  }

  function discard(state) {
    if (state.token) request("discard", payload(state)).catch(() => {});
    state.token = null;
    player.pause();
    player.removeAttribute("src");
    player.load();
    if (state.url) URL.revokeObjectURL(state.url);
    state.url = null;
    controls.solo.checked = false;
  }

  function payload(state) {
    const { slug, id, updatedAt, token } = state;
    return { slug, id, updatedAt, token };
  }

  async function listen(state) {
    const solo = controls.solo.checked;
    const blob = await request("listen", { ...payload(state), solo }, state.controller.signal);
    if (state !== current) return;
    const time = player.currentTime, resume = !player.paused;
    if (state.url) URL.revokeObjectURL(state.url);
    player.src = state.url = URL.createObjectURL(blob);
    player.currentTime = time;
    if (resume) player.play().catch(() => {});
    message.textContent = "The new track contains only the backing · 15 minute preview";
  }

  async function perform(task) {
    const state = current;
    if (!state || state.busy) return;
    state.busy = true;
    paint();
    try { await task(state); }
    catch (error) { if (state === current) message.textContent = error.message; }
    finally {
      state.busy = false;
      if (state === current) paint();
    }
  }

  document.getElementById("backingBtn").addEventListener("click", () => {
    if (!S.proj || !S.trackId) return status("Select a track for accompaniment.");
    if (S.recording || S.projectChanging || noteEditBusy()) return status("Finish recording or editing first.");
    const { id, updatedAt, tracks, lengthBars } = S.proj;
    current = { ...captureSession(), id, updatedAt, controller: new AbortController() };
    controls.track.replaceChildren(...tracks.map(t => new Option(t.name, t.id)));
    controls.track.value = S.trackId;
    controls.fromBar.max = controls.toBar.max = lengthBars;
    const first = Math.min(lengthBars, Math.max(1, Math.floor(S.loopA ?? 1)));
    controls.fromBar.value = first;
    controls.toBar.value = Math.min(lengthBars, first + 15,
      Math.max(first, Math.ceil(S.loopB ?? (first + 8)) - 1));
    message.textContent = "Checking local runtime…";
    dlg.showModal();
    perform(async state => {
      const result = await request("status", {}, state.controller.signal);
      if (state !== current) return;
      state.ready = result.ready;
      message.textContent = "Local · " + result.backend.toUpperCase() + " · Use audio you have permission to use.";
    });
  });
  fields.addEventListener("input", paint);
  close.addEventListener("click", () => dlg.close());
  dlg.addEventListener("cancel", e => { if (current?.saving) e.preventDefault(); });
  dlg.addEventListener("close", () => {
    current.controller.abort();
    discard(current);
    current = null;
  });
  reset.addEventListener("click", () => {
    discard(current);
    message.textContent = "Preview discarded.";
    paint();
  });
  controls.solo.addEventListener("change", () => perform(async state => {
    try { await listen(state); }
    catch (err) { if (state === current) controls.solo.checked = !controls.solo.checked; throw err; }
  }));
  form.addEventListener("submit", e => {
    e.preventDefault();
    if (submit.disabled || current.token) return;
    perform(async state => {
      if (!sessionCurrent(state) || S.recording) throw new Error("Reopen accompaniment after the project change.");
      message.textContent = "Generating locally…";
      const result = await request("generate", {
        ...payload(state), track: controls.track.value, role: controls.role.value,
        fromBar: controls.fromBar.valueAsNumber, toBar: controls.toBar.valueAsNumber, style: controls.style.value,
      }, state.controller.signal);
      if (state !== current) return;
      state.token = result.token;
      await listen(state);
    });
  });
  keep.addEventListener("click", () => perform(async state => {
    if (!sessionCurrent(state) || S.proj?.id !== state.id || S.recording || S.projectChanging) {
      throw new Error("The project changed. Reopen accompaniment.");
    }
    const edit = beginEdit();
    if (!edit) throw new Error("Finish the current edit first.");
    state.saving = true;
    paint();
    player.pause();
    message.textContent = "Saving backing track…";
    let saved, refreshed;
    try {
      saved = await request("keep", payload(state));
      state.token = null;
      refreshed = await refreshDoc(edit);
    } finally {
      finishEdit(edit);
      state.saving = false;
      if (saved) {
        dlg.close();
        if (refreshed && sessionCurrent(edit)) {
          selectTrack(saved.track);
          status("Added a muted backing track. Unmute to hear it.");
        } else status("Backing track saved. Reload the project to see it.");
      }
    }
  }));
}
