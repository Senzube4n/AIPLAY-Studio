const endpoint = "/api/production-assistant";
const providers = { codex: "Codex", claude: "Claude Code" };
const fieldLabels = { engine: "Model", width: "Width (px)", height: "Height (px)", prompt: "Prompt", promptSource: "Prompt source",
  effectivePrompt: "Effective prompt", durationSec: "Clip length (s)", steps: "Steps", seed: "Seed", loop: "Loop",
  guideMode: "Frame guidance", refs: "References", refRoles: "Reference roles", missingRefs: "Missing references" };
const valueText = value => value == null ? "(none)" : typeof value === "string" ? value : JSON.stringify(value, null, 2);

export function mountProductionAssistant({ slug, segment, shot, projectTitle, refreshShot, isCurrent,
  doc = document, request = globalThis.fetch }) {
  const element = doc.createElement("details");
  element.className = "shot-assistant";
  element.innerHTML = `
    <summary>Shot assistant</summary>
    <div class="pa-body">
      <p class="hint" data-pa="scope"></p>
      <div data-pa="findings" hidden></div>
      <form data-pa="form">
        <div class="pa-tools">
          <label>Assistant <select class="sel2 sm" data-pa="provider">
            <option value="codex">Codex</option><option value="claude">Claude Code</option>
          </select></label>
          <label data-pa="visual" hidden>Anatomy review <select class="sel2 sm" data-pa="effort">
            <option value="off">Off</option><option value="quick">Quick · 1 still</option>
            <option value="detailed">Detailed · up to 3 stills</option>
          </select></label>
          <button type="button" class="edtool sm" data-pa="check" hidden>Check connections</button>
        </div>
        <p class="hint" data-pa="account"></p>
        <div data-pa="sourceGroup" hidden>
          <div class="framepick">
            <button type="button" class="edtool sm" data-pa="sources" title="Review hands, wardrobe and prop continuity before rendering.">Check source images</button>
            <span class="hint" data-pa="sourceInfo"></span>
          </div>
          <span class="chip" role="status" data-pa="sourceStatus" hidden></span>
          <section class="pa-answer" data-pa="sourceResult" aria-label="Source image review" hidden>
            <b>Source image review</b><p class="hint" data-pa="sourceFrames" hidden></p>
            <p data-pa="sourceReply"></p><div data-pa="sourceFindings" hidden></div>
          </section>
        </div>
        <textarea class="wprompt" rows="3" maxlength="4000" aria-label="Ask about this shot" data-pa="message" placeholder="What does this shot need?"></textarea>
        <div class="framepick">
          <button class="btn2" type="submit" data-pa="send">Ask</button>
          <button class="edtool sm" type="button" data-pa="stop" hidden>Stop</button>
        </div>
      </form>
      <span class="chip" data-pa="status" role="status" hidden></span>
      <div class="pa-answer" data-pa="answer" hidden><b>Assistant reply</b><p data-pa="reply"></p></div>
      <p class="hint" data-pa="frames" hidden></p>
      <section class="pa-proposal" data-pa="card" hidden aria-label="Review proposal">
        <b data-pa="heading"></b><p data-pa="summary"></p><div data-pa="changes"></div>
        <div class="framepick">
          <button class="btn2 go" type="button" data-pa="approve"></button>
          <button class="edtool sm" type="button" data-pa="revise">Revise</button>
          <button class="edtool sm" type="button" data-pa="discard">Discard</button>
        </div>
      </section>
    </div>`;
  const ui = Object.fromEntries([...element.querySelectorAll("[data-pa]")].map(node => [node.dataset.pa, node]));
  let context = shot, pending, revising = false, disposed = false, work, lookup, installed = null;
  const live = () => !disposed && isCurrent();
  const setText = (node, text) => { node.textContent = text || ""; node.hidden = !text; };
  function notice(text, tone = "") {
    ui.status.className = "chip " + tone;
    setText(ui.status, text);
  }
  function scope() {
    const take = context.takes?.find(t => t.file === context.clipFile) || context.current;
    ui.scope.textContent = (projectTitle ? projectTitle + " · " : "") + "Scene " + context.scene + (take?.n ? " · Take " + take.n : "") +
      (context.engine ? " · " + context.engine : "");
    const castSheet = context.boardId && context.refs?.some(ref => ref.kind === "character" && ref.file);
    ui.visual.hidden = !(context.clipFile || take?.file || context.boardImage || context.opensOn || castSheet);
    ui.sourceGroup.hidden = !(context.opensOn || context.refsSent);
    if (ui.visual.hidden) ui.effort.value = "off";
  }
  function findings(list = [], container = ui.findings, title = "Reference findings") {
    const rows = [...new Set(list.filter(Boolean).map(f => {
      const label = container === ui.sourceFindings ? [f.kind, f.certainty].filter(Boolean).join(", ") : "";
      return [f.name, label, f.why].filter(Boolean).join(" · ");
    }).filter(Boolean))];
    container.hidden = !rows.length;
    container.replaceChildren();
    if (!rows.length) return;
    const heading = doc.createElement("b"), ul = doc.createElement("ul");
    heading.textContent = title;
    for (const text of rows) { const li = doc.createElement("li"); li.textContent = text; ul.append(li); }
    container.append(heading, ul);
  }
  function controls() {
    const busy = !!work, withDraft = !!pending, provider = ui.provider.value;
    ui.provider.disabled = busy || withDraft || !!lookup;
    ui.effort.disabled = busy || (withDraft && !revising);
    ui.message.disabled = busy || (withDraft && !revising);
    ui.send.disabled = busy || !!lookup || !installed?.has(provider) || !ui.message.value.trim() || (withDraft && !revising);
    ui.send.textContent = revising ? "Review changes" : "Ask";
    ui.stop.hidden = work?.kind !== "ask";
    const checkingSources = work?.kind === "sources";
    ui.sources.disabled = !checkingSources && (busy || !!lookup || !installed?.has(provider));
    ui.sources.textContent = checkingSources ? "Stop source check" : "Check source images";
    ui.check.hidden = installed?.size === 2 || busy || withDraft || !!lookup;
    ui.check.disabled = !!lookup;
    ui.card.hidden = !withDraft;
    ui.approve.disabled = busy || revising;
    ui.revise.disabled = ui.discard.disabled = busy;
    ui.revise.textContent = revising ? "Cancel changes" : "Revise";
    const label = providers[provider] || "the assistant";
    ui.sourceInfo.textContent = "Sends up to three render guides to " + label + ".";
    ui.account.textContent = ui.effort.value === "off" ? "Uses your signed-in " + label + " account." :
      "Sends " + (ui.effort.value === "quick" ? "one still" : "up to three stills") +
      " to your signed-in " + label + " account for visual review.";
  }
  async function call(path, body, signal) {
    const res = await request(endpoint + path, body ? {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal,
    } : { signal });
    const result = await res.json();
    if (!res.ok || result.error) throw Object.assign(Error(result.error || "Assistant unavailable."), { status: res.status });
    return result;
  }
  async function check() {
    if (lookup || work || !live()) return;
    const controller = new AbortController();
    lookup = controller;
    controls(); notice("Checking connections…", "busy");
    try {
      const { providers: list } = await call("/providers", null, controller.signal);
      if (!live() || lookup !== controller) return;
      installed = new Set(list.filter(item => Object.hasOwn(providers, item.id) && item.installed).map(item => item.id));
      for (const option of ui.provider.options) option.disabled = !installed.has(option.value);
      if (installed.size && !installed.has(ui.provider.value)) ui.provider.value = [...installed][0];
      notice(installed.size ? "" : "Install Codex or Claude Code to ask about this shot.", "warn");
    } catch (error) {
      if (live() && lookup === controller) { installed = null; notice(error.message, "err"); }
    } finally { if (lookup === controller) { lookup = null; controls(); } }
  }
  function card(proposal) {
    pending = proposal;
    revising = false;
    ui.changes.replaceChildren();
    if (pending) {
      const render = pending.kind === "render";
      ui.heading.textContent = render ? "Proposed render" : "Proposed shot edit";
      ui.approve.textContent = render ? "Confirm render" : "Confirm edit";
      ui.summary.textContent = pending.summary;
      for (const change of pending.changes || []) {
        const group = doc.createElement("div"), name = doc.createElement("strong");
        name.textContent = fieldLabels[change.field] || change.field;
        group.append(name);
        if (render) {
          const value = doc.createElement("p");
          value.textContent = valueText(change.after);
          group.append(value); ui.changes.append(group);
          continue;
        }
        const dl = doc.createElement("dl");
        for (const [label, value] of [["Before", change.before], ["After", change.after]]) {
          const dt = doc.createElement("dt"), dd = doc.createElement("dd");
          dt.textContent = label;
          dd.textContent = valueText(value);
          dl.append(dt, dd);
        }
        group.append(dl); ui.changes.append(group);
      }
    }
    controls();
  }
  function evidence(review, target = ui.frames, reply = "") {
    const supplied = review?.frames || [];
    const frames = (target === ui.frames ? supplied.slice(0, 3) : supplied).map((frame, i) => {
      const label = String(frame.label || "");
      const name = label && (target !== ui.frames || !/[\\/]/.test(label)) ? label : "Still " + (i + 1);
      return name + (Number.isFinite(frame.time) ? " (" + frame.time.toFixed(1) + " s)" : "");
    });
    const count = target === ui.sourceFrames && review?.total > frames.length ? " " + frames.length + " of " + review.total : "";
    const message = review?.message === reply ? "" : review?.message;
    setText(target, [frames.length ? "Reviewed" + count + ": " + frames.join(", ") : "", message].filter(Boolean).join(" · "));
  }
  function start(kind) {
    const task = { kind, controller: new AbortController() };
    work = task; controls();
    return task;
  }
  const current = task => live() && work === task && !task.controller.signal.aborted;
  function end(task) { if (work === task) { work = null; controls(); } }
  function stop() {
    if (!work || !["ask", "sources"].includes(work.kind)) return;
    const isSourceCheck = work.kind === "sources";
    work.controller.abort(); work = null; controls();
    if (isSourceCheck) sourceNotice("Source check stopped");
    else notice("Request stopped");
  }
  function sourceNotice(text, tone = "") {
    ui.sourceStatus.className = "chip " + tone;
    setText(ui.sourceStatus, text);
  }
  async function checkSources() {
    if (!live() || ui.sourceGroup.hidden || ui.sources.disabled) return;
    if (work?.kind === "sources") { stop(); return; }
    const task = start("sources"), provider = ui.provider.value;
    ui.sourceResult.hidden = true;
    sourceNotice("Checking source images…", "busy");
    try {
      const data = await call("/check-sources", { slug, segment, provider }, task.controller.signal);
      if (!current(task)) return;
      setText(ui.sourceReply, data.reply);
      evidence(data.review, ui.sourceFrames, data.reply);
      findings(data.findings, ui.sourceFindings, "Findings");
      ui.sourceResult.hidden = false;
      if (data.review?.frames?.length) sourceNotice("Source review ready", "ok");
      else sourceNotice("No guides reviewed", "warn");
    } catch (error) {
      if (current(task)) sourceNotice(error.message, "err");
    } finally { end(task); }
  }
  async function ask(event) {
    event.preventDefault();
    if (!live() || ui.send.disabled || (pending && !revising)) return;
    const text = ui.message.value.trim(), provider = ui.provider.value;
    const replacing = pending;
    const task = start(replacing ? "replace" : "ask");
    try {
      if (replacing) {
        notice("Discarding previous proposal…", "busy");
        await call("/decision", { slug, segment, id: replacing.id, decision: "discard" }, task.controller.signal);
        if (!current(task)) return;
        card(null);
        task.kind = "ask"; controls();
      }
      notice("Asking " + providers[provider] + "…", "busy");
      const takeId = context.clipFile || context.current?.file;
      const data = await call("/ask", { slug, segment, provider, message: text, effort: ui.effort.value,
        ...(takeId ? { takeId } : {}) }, task.controller.signal);
      if (!current(task)) return;
      ui.reply.textContent = data.reply || "";
      ui.answer.hidden = !data.reply;
      findings(data.findings ?? context.refsMissing);
      evidence(data.review);
      const proposal = data.proposal;
      if (proposal && (!proposal.id || !["edit", "render"].includes(proposal.kind))) throw Error("The proposal could not be read.");
      card(proposal);
      ui.message.value = "";
      if (data.proposalError) notice("Proposal unavailable. " + data.proposalError, "warn");
      else notice(proposal ? "Review proposal" : "Reply ready", "ok");
    } catch (error) {
      if (current(task)) {
        if (task.kind === "replace" && error.status === 409) card(null);
        notice(error.message, "err");
      }
    }
    finally { end(task); }
  }
  async function decide(decision) {
    if (!live() || !pending || work || (revising && decision === "approve")) return;
    const task = start("decision");
    notice(decision === "approve" ? "Confirming…" : "Discarding…", "busy");
    try {
      const result = await call("/decision", { slug, segment, id: pending.id, decision }, task.controller.signal);
      if (!current(task)) return;
      card(null); ui.message.value = "";
      if (decision === "approve") {
        const status = result.status === "queued" ? "Render queued" : "Shot edit applied";
        notice(status, "ok");
        try { await refreshShot(); }
        catch { if (current(task)) notice(status + ". Refresh the shot to see its latest state.", "warn"); }
      } else notice("Proposal discarded");
    } catch (error) {
      if (current(task)) {
        // A lost response can follow a successful write. Re-read the shot and
        // require a new proposal before another approval.
        if (error.status === 409 || (decision === "approve" && (!error.status || error.status >= 500))) {
          card(null);
          try { await refreshShot(); } catch { /* the failure remains visible */ }
        }
        if (current(task)) notice(error.message, "err");
      }
    } finally { end(task); }
  }
  ui.form.addEventListener("submit", ask);
  ui.stop.addEventListener("click", stop);
  ui.check.addEventListener("click", check);
  ui.sources.addEventListener("click", checkSources);
  ui.approve.addEventListener("click", () => decide("approve"));
  ui.discard.addEventListener("click", () => decide("discard"));
  ui.revise.addEventListener("click", () => {
    if (!pending || work) return;
    revising = !revising;
    ui.message.value = revising ? ("Revise this " + pending.kind + " proposal:\n" +
      (pending.changes?.length ? pending.changes.map(change => change.field + ": " + valueText(change.after)).join("\n") : pending.summary)) : "";
    controls();
    if (revising) { ui.message.focus(); notice("Edit the request, then review the new proposal."); }
    else notice("Review proposal");
  });
  ui.provider.addEventListener("change", controls);
  ui.effort.addEventListener("change", controls);
  ui.message.addEventListener("input", controls);
  element.addEventListener("toggle", () => {
    if (element.open && !installed) void check();
    if (!element.open) stop();
  });
  scope(); findings(context.refsMissing); controls();
  return {
    element,
    update(next, invalidate = false) {
      if (work?.kind === "sources") stop();
      ui.sourceResult.hidden = true; sourceNotice("");
      context = next; scope(); findings(next.refsMissing);
      if (invalidate) {
        work?.controller.abort(); work = null; card(null); ui.message.value = "";
        ui.answer.hidden = true; setText(ui.frames, ""); notice("Shot updated");
      }
      controls();
    },
    destroy() { disposed = true; work?.controller.abort(); lookup?.abort(); work = lookup = null; element.remove?.(); },
  };
}
