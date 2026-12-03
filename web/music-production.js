async function postJson(url, body, request) {
  const res = await request(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const result = await res.json().catch(() => ({}));
  if (!res.ok && !result.error) result.error = `Request failed (${res.status}).`;
  return result;
}

export function requestStemSeparation(file, request = globalThis.fetch) {
  return postJson("/api/stems", { action: "run", file }, request);
}

export function mountMusicProduction({ offerSetup, refresh, beforeStemOpen, request = globalThis.fetch, doc = document }) {
  const el = (id) => doc.getElementById(id);
  const panel = el("spProduction");
  const separate = el("spSeparate");
  const stemStatus = el("spStemStatus");
  const stemDownloads = el("spStemDownloads");
  const stemExport = el("spStemExport");
  const stemProjectButton = el("spStemProjectBtn");
  const stemProjectLink = el("spStemProjectLink");
  const stemProjectStatus = el("spStemProjectStatus");
  const scoreExports = el("spScoreExports");
  const scoreMidi = el("spScoreMidi");
  const projectButton = el("spScoreProjectBtn");
  const projectLink = el("spScoreProjectLink");
  const projectStatus = el("spScoreProjectStatus");
  const splits = new Map();
  const stemProjects = new Map();
  const projects = new Map();
  let track, art, stemKey, scoreKey;

  function chip(node, text = "", tone = "", detail = "") {
    if (node.textContent !== text) node.textContent = text;
    node.className = tone ? `chip ${tone}` : "chip";
    node.title = detail;
    node.hidden = !text;
  }

  function paint() {
    panel.hidden = !track;
    if (!track) return;

    const stems = Array.isArray(track.stems) ? track.stems.filter((path) => typeof path === "string" && /\.flac$/i.test(path)) : [];
    const nextStemKey = JSON.stringify(stems);
    if (stemKey !== nextStemKey) {
      stemKey = nextStemKey;
      stemDownloads.replaceChildren(...stems.map((path) => {
        const file = path.split("/").at(-1);
        const name = file.replace(/\.flac$/i, "").replace(/[_-]+/g, " ");
        const link = doc.createElement("a");
        link.className = "btn2";
        link.textContent = name.charAt(0).toUpperCase() + name.slice(1);
        link.title = `Download ${name} FLAC`;
        link.setAttribute("aria-label", link.title);
        link.href = `/api/stem/${encodeURIComponent(path)}`;
        link.download = file;
        return link;
      }));
    }
    stemDownloads.hidden = !stems.length;

    const ownSplit = (job) => job?.kind === "stems" && job.file === track.file;
    const split = splits.get(track.file);
    const running = ownSplit(art?.current);
    const queued = art?.items?.some(ownSplit);
    const recent = art?.recent?.find(ownSplit);
    separate.hidden = !!stems.length;
    separate.disabled = !!(split?.pending || running || queued);
    if (running) chip(stemStatus, art.current.stopping ? "Stopping stems…" : "Separating stems…", "busy");
    else if (queued || split?.pending) chip(stemStatus, queued ? "Stems queued" : "Queuing stems…", "busy");
    else if (split?.error) chip(stemStatus, "Stem request failed", "err", split.error);
    else if (recent?.cancelled) chip(stemStatus, "Stems stopped", "warn");
    else if (recent?.error) chip(stemStatus, "Stem separation failed", "err", recent.fullError || recent.error);
    else if (recent?.stems === 0 && !stems.length) chip(stemStatus, "No stems saved", "err");
    else chip(stemStatus);

    stemExport.hidden = !stems.length;
    if ((running || queued) && !stemProjects.get(track.file)?.pending) stemProjects.delete(track.file);
    const stemProject = stemProjects.get(track.file);
    stemProjectButton.disabled = !!stemProject?.pending || !!running || !!queued;
    stemProjectLink.hidden = !stemProject?.slug;
    if (stemProject?.slug) stemProjectLink.href = `/daw.html?project=${encodeURIComponent(stemProject.slug)}`;
    if (stemProject?.pending) chip(stemProjectStatus, "Preparing DAW project…", "busy");
    else if (stemProject?.error) chip(stemProjectStatus, "DAW import failed", "err", stemProject.error);
    else if (stemProject?.conflicts?.length) chip(stemProjectStatus, "Some DAW edits kept", "warn", stemProject.conflicts.join("\n"));
    else chip(stemProjectStatus);

    scoreKey = track.scoreSlug && track.scoreVersion ? JSON.stringify([track.scoreSlug, track.scoreVersion]) : null;
    scoreExports.hidden = !scoreKey;
    if (!scoreKey) return;
    const score = projects.get(scoreKey);
    scoreMidi.href = `/api/score/midi/${encodeURIComponent(track.scoreSlug)}/${encodeURIComponent(track.scoreVersion)}.mid`;
    projectButton.disabled = !!score?.pending;
    projectButton.hidden = !!score?.slug;
    projectLink.hidden = !score?.slug;
    if (score?.slug) projectLink.href = `/daw.html?project=${encodeURIComponent(score.slug)}`;
    if (score?.pending) chip(projectStatus, "Preparing DAW project…", "busy");
    else if (score?.error) chip(projectStatus, "DAW import failed", "err", score.error);
    else if (score?.refused?.length) chip(projectStatus, "Some notes skipped", "warn", score.refused.join("\n"));
    else chip(projectStatus);
  }

  separate.addEventListener("click", async () => {
    const file = track?.file;
    if (!file || separate.disabled) return;
    splits.set(file, { pending: true });
    paint();
    try {
      const result = await requestStemSeparation(file, request);
      if (result.error || !result.ok) {
        if (result.setup && track?.file === file) offerSetup(result.setup, result.error);
        throw new Error(result.error || "Stem separation could not start.");
      }
      splits.delete(file);
      if (result.art) art = result.art;
    } catch (error) {
      splits.set(file, { error: error.message });
    } finally {
      paint();
      refresh();
    }
  });

  stemProjectButton.addEventListener("click", async () => {
    const file = track?.file;
    if (!file || stemExport.hidden || stemProjectButton.disabled) return;
    let tab;
    try {
      tab = doc.defaultView?.open("about:blank", "_blank");
      if (tab) {
        tab.opener = null;
        tab.document.title = "Preparing DAW project";
        tab.document.body.textContent = "Preparing DAW project…";
      }
    } catch {
      tab?.close();
      tab = null;
    }
    const opening = { pending: true, edited: false };
    stemProjects.set(file, opening);
    paint();
    try {
      const mix = beforeStemOpen ? await beforeStemOpen(file) : null;
      opening.edited = false;
      const result = await postJson("/api/daw/from-stems", {
        file, ...(mix && { sourceRevision: mix.sourceRevision, mixRevision: mix.revision }),
      }, request);
      if (result.error || !result.daw) throw new Error(result.error || "Studio could not open the project.");
      const conflicts = result.mixConflicts;
      stemProjects.set(file, { slug: opening.edited ? null : result.daw, conflicts });
      if (tab && !tab.closed) {
        try {
          tab.location.href = new URL(`/daw.html?project=${encodeURIComponent(result.daw)}`, doc.baseURI).href;
          if (conflicts?.length) stemProjects.set(file, { conflicts });
          else stemProjects.delete(file);
        } catch { tab.close(); }
      }
    } catch (error) {
      tab?.close();
      stemProjects.set(file, { error: error.message });
    } finally {
      const focusLink = track?.file === file && doc.activeElement === stemProjectButton && stemProjects.get(file)?.slug;
      paint();
      if (focusLink) stemProjectLink.focus();
    }
  });

  projectButton.addEventListener("click", async () => {
    if (!scoreKey || projectButton.disabled || projectButton.hidden) return;
    const key = scoreKey;
    const { scoreSlug: slug, scoreVersion: version } = track;
    projects.set(key, { pending: true });
    paint();
    try {
      const result = await postJson("/api/score", { action: "to_daw", slug, version }, request);
      if (result.error || !result.daw) throw new Error(result.error || "Studio could not create the DAW project.");
      projects.set(key, { slug: result.daw, refused: result.refused });
    } catch (error) {
      projects.set(key, { error: error.message });
    } finally {
      const focusResult = scoreKey === key && doc.activeElement === projectButton && projects.get(key).slug;
      paint();
      if (focusResult) projectLink.focus();
    }
  });

  return {
    invalidateStemOpen(file) {
      const current = stemProjects.get(file);
      if (!current) return;
      if (current.pending) current.edited = true;
      else {
        stemProjects.delete(file);
        if (track?.file === file) paint();
      }
    },
    update(nextTrack, nextArt) {
      track = nextTrack;
      art = nextArt;
      paint();
    },
  };
}
