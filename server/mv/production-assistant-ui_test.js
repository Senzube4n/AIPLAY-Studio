import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { mountProductionAssistant } from "../../web/production-assistant.js";

class Node {
  constructor() { this.parts = {}; this.dataset = {}; this.children = []; this.events = {}; this.value = ""; }
  set innerHTML(markup) {
    for (const [, name] of markup.matchAll(/data-pa="([^"]+)"/g)) {
      const el = new Node(); el.dataset.pa = name; this.parts[name] = el;
    }
    this.parts.provider.options = [{ value: "codex" }, { value: "claude" }];
    this.parts.provider.value = "codex"; this.parts.effort.value = "off";
  }
  querySelectorAll() { return Object.values(this.parts); }
  addEventListener(name, fn) { this.events[name] = fn; }
  fire(name) { return this.events[name]?.({ preventDefault() {} }); }
  append(...children) { this.children.push(...children); }
  replaceChildren(...children) { this.children = children; }
  focus() { this.focused = true; }
  allText() { return (this.textContent || "") + " " + this.children.map(node => node.allText()).join(" "); }
}
const shot = { scene: 2, engine: "h3", clipFile: "take-2.mp4", current: { n: 2, file: "take-2.mp4" },
  refsMissing: [{ name: "Rin", kind: "character", why: "Missing side reference." }] };
const render = { id: "p1", kind: "render", summary: "Render the selected shot.",
  changes: [{ field: "Prompt", before: "a silhouette", after: "the lamp is lit" }] };
const answer = (proposal = render) => ({ reply: "Review the lighting.", findings: shot.refsMissing,
  review: { effort: "quick", frames: [{ time: 1.25, label: "Middle frame" }] }, proposal });
const response = (data, status = 200) => ({ ok: status < 400, status, json: async () => data });
const tick = () => new Promise(resolve => setImmediate(resolve));
function deferred() { let resolve; const promise = new Promise(r => { resolve = r; }); return { resolve, promise }; }
function fixture(handler, args = {}) {
  const calls = []; let refreshed = 0, selected = true;
  const assistant = mountProductionAssistant({ slug: "my-film", segment: "s1", shot,
    isCurrent: () => selected, refreshShot: async () => { refreshed++; }, doc: { createElement: () => new Node() },
    request: async (url, opts) => {
      const route = url.split("/").pop(), body = opts.body && JSON.parse(opts.body);
      calls.push({ route, body, signal: opts.signal });
      if (route === "providers") return response({ providers: [{ id: "codex", installed: true }, { id: "claude", installed: true }] });
      return handler(route, body);
    }, ...args });
  const ui = assistant.element.parts;
  return { ...assistant, ui, calls, stale() { selected = false; }, refreshed: () => refreshed,
    open: async () => { assistant.element.open = true; assistant.element.fire("toggle"); await tick(); },
    ask: value => { ui.message.value = value; ui.message.fire("input"); return ui.form.fire("submit"); } };
}

test("the normal shot inspector mounts and retires its assistant on shot and view changes", async () => {
  const mv = await readFile(new URL("../../web/mv.js", import.meta.url), "utf8");
  const app = await readFile(new URL("../../web/app.js", import.meta.url), "utf8");
  assert.match(mv, /mountProductionAssistant\(\{ slug, segment: segmentId, shot: sh/);
  assert.match(mv, /data-shot-assistant-host/);
  assert.match(mv, /openShotInspector\(btn.dataset.shot\)/);
  assert.match(mv, /if \(!current\(\)\) return;/);
  assert.match(app, /if \(name !== "workflow"\) wfCloseShotAssistant\(\)/);
});

test("findings are local until an explicit ask; only the chosen take is sent and a render requires a decision", async () => {
  const f = fixture((route, body) => response(route === "ask" ? answer() : { ok: true, status: "queued" }));
  assert.deepEqual(f.calls, []);
  assert.match(f.ui.findings.allText(), /Rin · Missing side reference/);
  assert.match(f.ui.scope.textContent, /Scene 2 · Take 2/);
  await f.open();
  assert.equal(f.ui.effort.value, "off");
  f.ui.provider.value = "claude"; f.ui.provider.fire("change");
  f.ui.effort.value = "quick"; f.ui.effort.fire("change");
  assert.match(f.ui.account.textContent, /one still.*Claude Code/);
  await f.ask("Inspect the arms.");
  assert.deepEqual(f.calls.map(x => x.route), ["providers", "ask"]);
  assert.deepEqual(f.calls[1].body, { slug: "my-film", segment: "s1", provider: "claude", effort: "quick",
    message: "Inspect the arms.", takeId: shot.clipFile });
  assert.equal(f.ui.reply.textContent, "Review the lighting.");
  assert.match(f.ui.frames.textContent, /Middle frame \(1.3 s\)/);
  assert.match(f.ui.changes.allText(), /Prompt.*the lamp is lit/);
  assert.doesNotMatch(f.ui.changes.allText(), /Before|a silhouette/);
  await f.ask("Unreviewed replacement");
  assert.equal(f.calls.length, 2);
  await f.ui.approve.fire("click");
  assert.deepEqual(f.calls[2].body, { slug: "my-film", segment: "s1", id: "p1", decision: "approve" });
  assert.equal(f.refreshed(), 1);
  assert.equal(f.ui.status.textContent, "Render queued");
  assert.equal(f.ui.card.hidden, true);
});

test("revise reopens editable wording, discards the old candidate, then requires a fresh approval", async () => {
  let number = 0;
  const f = fixture(route => response(route === "ask" ? answer({ ...render, kind: "edit", id: "p" + ++number })
    : { ok: true, status: "discarded" }));
  await f.open(); await f.ask("Propose an edit.");
  f.ui.revise.fire("click");
  assert.match(f.ui.message.value, /Prompt: the lamp is lit/);
  assert.equal(f.ui.approve.disabled, true);
  await f.ask("Make the light warmer.");
  assert.deepEqual(f.calls.map(x => x.route), ["providers", "ask", "decision", "ask"]);
  assert.deepEqual(f.calls[2].body, { slug: "my-film", segment: "s1", id: "p1", decision: "discard" });
  assert.equal(f.ui.card.hidden, false);
  await f.ui.discard.fire("click");
  assert.equal(f.calls.at(-1).body.id, "p2");
  assert.equal(f.refreshed(), 0);
});

test("Stop and shot replacement prevent a late response from presenting an actionable proposal", async () => {
  const done = deferred(), f = fixture(() => done.promise);
  await f.open();
  const turn = f.ask("Review this shot.");
  f.ui.stop.fire("click");
  assert.equal(f.calls[1].signal.aborted, true);
  f.update({ scene: 3, refsMissing: [] }, true);
  assert.equal(f.ui.visual.hidden, true);
  assert.equal(f.ui.effort.value, "off");
  done.resolve(response(answer()));
  await turn;
  assert.equal(f.ui.card.hidden, true);
  assert.equal(f.ui.status.textContent, "Shot updated");
  assert.doesNotMatch(f.ui.findings.allText(), /Rin/);
  const other = deferred(), g = fixture(() => other.promise);
  await g.open();
  const later = g.ask("Another shot");
  g.stale(); g.destroy();
  other.resolve(response(answer()));
  await later;
  assert.equal(g.calls[1].signal.aborted, true);
  assert.equal(g.ui.card.hidden, true);
});

test("a stale approval refreshes the shot before a new decision and a text-only request attaches no still", async () => {
  const f = fixture(route => route === "ask" ? response(answer()) : response({ error: "The shot changed." }, 409),
    { shot: { scene: 4, refsMissing: [], refs: [] } });
  await f.open(); await f.ask("Plan this edit.");
  assert.equal(f.calls[1].body.effort, "off");
  assert.equal("takeId" in f.calls[1].body, false);
  assert.equal(f.ui.visual.hidden, true);
  await f.ui.approve.fire("click");
  assert.equal(f.ui.card.hidden, true);
  assert.equal(f.ui.status.textContent, "The shot changed.");
  assert.equal(f.refreshed(), 1);
  await f.ui.approve.fire("click");
  assert.equal(f.calls.filter(x => x.route === "decision").length, 1);
});

test("the assistant keeps its reply and explains why a proposed action was rejected", async () => {
  const reason = "The selected local engine is unavailable.";
  const f = fixture(() => response({ ...answer(null), proposalError: reason }));
  await f.open(); await f.ask("Render the shot.");
  assert.equal(f.ui.reply.textContent, "Review the lighting.");
  assert.equal(f.ui.card.hidden, true);
  assert.match(f.ui.status.textContent, /Proposal unavailable.*local engine/);
  assert.equal(f.calls.filter(x => x.route === "decision").length, 0);
});

test("a reference-only anatomy check offers the same sources the server can sample", async () => {
  const f = fixture(() => response(answer(null)), { shot: { scene: 1, refsMissing: [],
    boardId: "board-1", refs: [{ kind: "prop", file: "seat.png" }] } });
  assert.equal(f.ui.visual.hidden, true);
  f.update({ scene: 1, boardId: "board-1", refs: [{ kind: "character", file: "kaya.png" }] });
  assert.equal(f.ui.visual.hidden, false);
  f.update({ scene: 2, opensOn: "night-bus.png" });
  assert.equal(f.ui.visual.hidden, false);
});

const guidedShot = { scene: 1, opensOn: "board-open.png", refsMissing: [] };
const sourceReview = { reply: "The gloves change between the opening and closing guides.", proposal: null,
  findings: [{ name: "Closing guide", kind: "wardrobe", certainty: "visible", why: "Both gloves are gone." },
    { name: "Opening guide", kind: "anatomy", certainty: "uncertain", why: "The left wrist is cropped." }],
  review: { mode: "sources", total: 4, frames: [{ label: "Opening guide" }, { label: "Middle guide / Picture 2" }, { label: "Closing guide" }] } };

test("source check sends only the selected binding and provider before a take exists", async () => {
  const f = fixture(() => response(sourceReview), { shot: guidedShot });
  await f.open();
  assert.equal(f.ui.sourceGroup.hidden, false);
  assert.equal(f.ui.send.disabled, true);
  f.ui.provider.value = "claude"; f.ui.provider.fire("change");
  assert.match(f.ui.sourceInfo.textContent, /three render guides to Claude Code/);
  assert.deepEqual(f.calls.map(x => x.route), ["providers"]);
  await f.ui.sources.fire("click");
  assert.deepEqual(f.calls[1].body, { slug: "my-film", segment: "s1", provider: "claude" });
  assert.deepEqual(f.calls.map(x => x.route), ["providers", "check-sources"]);
  assert.equal(f.ui.sourceReply.textContent, sourceReview.reply);
  assert.match(f.ui.sourceFrames.textContent, /3 of 4.*Opening guide, Middle guide \/ Picture 2, Closing guide/);
  assert.match(f.ui.sourceFindings.allText(), /Closing guide · wardrobe, visible · Both gloves are gone/);
  assert.match(f.ui.sourceFindings.allText(), /Opening guide · anatomy, uncertain/);
  assert.equal(f.ui.card.hidden, true);
});

test("source results leave the original proposal, assistant reply, and editable revision intact", async () => {
  const f = fixture(route => response(route === "ask" ? answer(render)
    : route === "check-sources" ? { ...sourceReview, proposal: { ...render, id: "ignore" } }
    : { ok: true, status: "discarded" }), { shot: { ...shot, refsSent: true } });
  await f.open(); await f.ask("Propose a render.");
  f.ui.revise.fire("click");
  f.ui.message.value = "Keep the original framing."; f.ui.message.fire("input");
  await f.ui.sources.fire("click");
  assert.equal(f.ui.sourceGroup.hidden, false);
  assert.equal(f.ui.reply.textContent, answer().reply);
  assert.equal(f.ui.message.value, "Keep the original framing.");
  assert.equal(f.ui.send.textContent, "Review changes");
  assert.equal(f.ui.approve.disabled, true);
  assert.equal(f.ui.card.hidden, false);
  assert.deepEqual(f.calls.map(x => x.route), ["providers", "ask", "check-sources"]);
  await f.ui.discard.fire("click");
  assert.equal(f.calls.at(-1).body.id, render.id);
});

test("stopping, changing shots and editing the shot cancel outstanding source checks", async () => {
  for (const change of ["stop", "edit", "leave"]) {
    const done = deferred(), f = fixture(() => done.promise, { shot: guidedShot });
    await f.open();
    const check = f.ui.sources.fire("click");
    assert.equal(f.ui.sources.textContent, "Stop source check");
    if (change === "stop") await f.ui.sources.fire("click");
    if (change === "edit") f.update({ scene: 2, clipFile: "only-a-take.mp4", refs: [{ file: "planning.png" }] }, true);
    if (change === "leave") { f.stale(); f.destroy(); }
    assert.equal(f.calls[1].signal.aborted, true);
    done.resolve(response(sourceReview)); await check;
    assert.equal(f.ui.sourceResult.hidden, true);
    assert.equal(f.calls.length, 2);
    if (change === "edit") assert.equal(f.ui.sourceGroup.hidden, true);
  }
});

test("a missing configured guide explains the unavailable check", async () => {
  const explanation = "The saved guide could not be opened.";
  const f = fixture(() => response({ reply: explanation, findings: [], proposal: null,
    review: { mode: "sources", frames: [], message: explanation, total: 1 } }), { shot: guidedShot });
  await f.open(); await f.ui.sources.fire("click");
  assert.equal(f.ui.sourceReply.textContent, explanation);
  assert.equal(f.ui.sourceFrames.hidden, true);
  assert.equal(f.ui.sourceFindings.hidden, true);
  assert.equal(f.ui.sourceStatus.textContent, "No guides reviewed");
});
