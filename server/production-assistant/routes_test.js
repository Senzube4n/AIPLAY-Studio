import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { createProductionAssistantRoutes } from "./routes.js";

const binding = { slug: "demo", segment: "s1" };
const query = { ...binding, provider: "codex", message: "Tighten this shot." };
const declared = { name: "Lead", kind: "character", why: "Missing sheet" };

async function fixture(t) {
  const dir = await mkdtemp(path.join(os.tmpdir(), "studio-production-assistant-"));
  const calls = { asks: [], sources: [], extractions: [], proposals: [], approvals: [], discover: 0 };
  let time = Date.now(), response, failApply = false, forceVisualError = false, sourceImages = [], custom = false;
  const config = { paths: { appData: dir } };
  const routes = createProductionAssistantRoutes({
    config,
    json(res, code, body) { res.writeHead(code, { "Content-Type": "application/json" }); res.end(JSON.stringify(body)); },
    async readBody(req) {
      const body = [];
      for await (const chunk of req) body.push(chunk);
      return JSON.parse(Buffer.concat(body));
    },
    sameOriginLocalJson: req => req.headers["content-type"] === "application/json",
    clipDir: path.join(dir, "clips"),
    assetsDir: slug => path.join(dir, slug, "assets"),
    discover: async () => {
      calls.discover++;
      return { codex: { command: "codex" }, claude: { command: "claude" } };
    },
    sourceReviewUnavailable: () => custom ? "Custom workflow sources cannot be determined." : null,
    now: () => time,
    findSource(options) { calls.sources.push(options); return { file: "internal-only", kind: "clip" }; },
    extract(options) {
      calls.extractions.push(options);
      if (forceVisualError) throw Error("unreadable media");
      return { kind: "clip", instruction: "Describe only the verified frames.", images: [
        { mimeType: "image/jpeg", data: "AAAA", timeSeconds: 1.5 },
      ] };
    },
    clientFactory(options) {
      return {
        async connect() { return { authenticated: true }; },
        async run(input) {
          calls.asks.push({ ...options, ...input });
          options.onEvent({ type: "message", id: "final", text: response || JSON.stringify({
            reply: "Use a wider shot to show both hands.", proposal: { kind: "edit", prompt: "Wider shot." },
          }) });
        },
        async close() {},
      };
    },
    actions: {
      async inspect({ slug, segmentId }) {
        return { slug, segmentId, revision: "saved-1", sourceImages, context: { durationSec: 6, missingRefs: [declared] }, visual: {
          currentFile: "current.mp4", takes: [
            { file: "current.mp4" }, { file: "older.mp4", number: 1, prompt: "Old take evidence." },
          ], boardImage: "board.png",
        } };
      },
      async propose(snapshot, action) {
        calls.proposals.push(action);
        if (action.kind !== "edit" && action.kind !== "render") throw Error("Unsupported proposal.");
        return { kind: action.kind, revision: snapshot.revision, before: { prompt: "Old" }, after: { prompt: action.prompt },
          summary: action.kind === "edit" ? "Edit the shot" : "Render the shot" };
      },
      async apply(plan, actor) {
        assert.equal(actor, "user");
        calls.approvals.push(plan);
        if (failApply) throw Object.assign(Error("The shot changed."), { status: 409 });
        return plan.kind === "render" ? { state: "queued", jobId: "job-1" } : { state: "saved" };
      },
    },
  });
  const server = http.createServer((req, res) => void routes(req, res, new URL(req.url, "http://localhost")));
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    await rm(dir, { recursive: true, force: true });
  });
  const base = `http://127.0.0.1:${server.address().port}`;
  async function send(endpoint, body, origin = base) {
    const res = await fetch(`${base}/api/production-assistant/${endpoint}`, body ? {
      method: "POST", headers: { "Content-Type": "application/json", Origin: origin }, body: JSON.stringify(body),
    } : {});
    return { status: res.status, data: await res.json() };
  }
  return { calls, send, passTime(ms) { time += ms; }, respond(text) { response = text; },
    async setSources(rows, files) {
      sourceImages = rows;
      const assets = path.join(dir, binding.slug, "assets");
      await mkdir(assets, { recursive: true });
      await Promise.all(files.map(file => writeFile(path.join(assets, file), "fixture")));
    },
    customWorkflow() { custom = true; },
    failApproval() { failApply = true; }, failVisual() { forceVisualError = true; } };
}

test("the selected shot is read-only until one exact proposal is approved", async t => {
  const { send, calls } = await fixture(t);
  assert.deepEqual((await send("providers")).data.providers.map(p => [p.id, p.installed]), [["codex", true], ["claude", true]]);
  assert.equal((await send("ask", query, "https://another.invalid")).status, 403);
  const { status, data } = await send("ask", query);
  assert.equal(status, 200);
  assert.equal(calls.sources.length, 0);
  assert.equal(calls.extractions.length, 0);
  assert.deepEqual(calls.asks[0].images, []);
  assert.equal(calls.asks[0].textOnly, true);
  assert.equal(calls.asks[0].production, true);
  assert.deepEqual(data.findings, [declared]);
  assert.deepEqual(data.proposal.changes, [{ field: "prompt", before: "Old", after: "Wider shot." }]);
  assert.equal(calls.approvals.length, 0);
  const decision = { ...binding, id: data.proposal.id, decision: "approve" };
  assert.equal((await send("decision", { ...decision, segment: "other" })).status, 409);
  const results = await Promise.all([send("decision", decision), send("decision", decision)]);
  assert.deepEqual(results.map(x => x.status).sort(), [200, 409]);
  assert.deepEqual(results.find(x => x.status === 200).data, { ok: true, status: "applied" });
  assert.equal(calls.approvals.length, 1);
  assert.equal(calls.approvals[0].revision, "saved-1");
});

test("visual review attaches only the chosen saved take and degrades honestly if decoding fails", async t => {
  const { send, calls, failVisual } = await fixture(t);
  assert.equal((await send("ask", { ...query, effort: "detailed", takeId: "another-shot.mp4" })).status, 409);
  assert.equal(calls.asks.length, 0);
  const { data } = await send("ask", { ...query, provider: "claude", effort: "quick", takeId: "older.mp4" });
  assert.equal(calls.sources[0].shot.clipFile, "older.mp4");
  assert.equal(calls.extractions[0].effort, "quick");
  assert.equal(calls.asks[0].images[0].data, "AAAA");
  assert.ok(calls.asks[0].text.includes("Describe only the verified frames."));
  assert.ok(calls.asks[0].text.includes("Old take evidence."));
  assert.ok(!calls.asks[0].text.includes("older.mp4"));
  assert.ok(!calls.asks[0].text.includes("internal-only"));
  assert.deepEqual(data.review.frames, [{ time: 1.5, label: "Take frame" }]);
  failVisual();
  const fallback = (await send("ask", { ...query, effort: "detailed" })).data;
  assert.match(fallback.review.message, /shot details only/);
  assert.deepEqual(fallback.review.frames, []);
  assert.deepEqual(calls.asks[1].images, []);
});

test("source checks attach selected stills, report partial coverage, and never save model proposals", async t => {
  const { send, calls, setSources, respond } = await fixture(t);
  const check = { ...binding, provider: "codex" };
  await setSources([
    { file: "opening.png", label: "Opening frame", role: "opening" },
    { file: "missing.png", label: "Waypoint 1", role: "waypoint" },
    { file: "unsampled.png", label: "Waypoint 2", role: "waypoint" },
    { file: "closing.png", label: "Closing frame", role: "closing" },
  ], ["opening.png", "closing.png", "unsampled.png", "current.mp4"]);
  respond(JSON.stringify({ reply: "Check the grip.", proposal: { kind: "render" }, findings: [
    { frame: 3, kind: "anatomy", certainty: "uncertain", why: "The wrist is cropped." },
    { frame: 4, kind: "props", certainty: "visible", why: "Unavailable frame." }, null,
  ] }));
  assert.equal((await send("check-sources", check, "https://another.invalid")).status, 403);
  assert.equal((await send("check-sources", { ...check, takeId: "current.mp4" })).status, 400);
  const { status, data } = await send("check-sources", check);
  assert.equal(status, 200);
  assert.deepEqual(data, { reply: "Check the grip.", proposal: null,
    findings: [{ name: "Closing frame", kind: "anatomy", certainty: "uncertain", why: "The wrist is cropped." }],
    review: { mode: "sources", total: 4, frames: [{ label: "Opening frame" }, { label: "Waypoint 2" }, { label: "Closing frame" }],
      message: "Reviewed 3 of 4 source images. Some sampled sources could not be opened." } });
  assert.deepEqual(calls.extractions.map(({ source }) => [path.basename(source.file), source.kind]),
    [["opening.png", "reference"], ["closing.png", "reference"], ["unsampled.png", "reference"]]);
  assert.equal(calls.sources.length, 0);
  assert.equal(calls.asks.length, 1);
  assert.equal(calls.asks[0].images.length, 3);
  assert.equal(calls.asks[0].text.includes("opening.png"), false);
  assert.equal(calls.asks[0].text.includes("current.mp4"), false);
  assert.equal(calls.proposals.length, 0);
  assert.equal(calls.approvals.length, 0);
});

test("source checks without readable eligible stills never discover or connect a provider", async t => {
  const { send, calls, setSources, customWorkflow } = await fixture(t);
  const check = { ...binding, provider: "claude" };
  const empty = await send("check-sources", check);
  assert.equal(empty.status, 200);
  assert.match(empty.data.reply, /no visual sources/);
  assert.deepEqual(empty.data.review, { mode: "sources", total: 0, frames: [] });
  await setSources([{ file: "../outside.png", label: "Opening frame", role: "opening" }], ["current.mp4"]);
  const missing = await send("check-sources", check);
  assert.match(missing.data.reply, /could not open/);
  assert.deepEqual(missing.data.review, { mode: "sources", total: 1, frames: [] });
  customWorkflow();
  await setSources([{ file: "opening.png", label: "Opening frame", role: "opening" }], ["opening.png"]);
  assert.match((await send("check-sources", check)).data.reply, /Custom workflow/);
  assert.equal(calls.discover, 0);
  assert.equal(calls.asks.length, 0);
  assert.equal(calls.extractions.length, 0);
  assert.equal(calls.proposals.length, 0);
});

test("discarded, expired, stale, and invalid proposals cannot change or render a shot", async t => {
  const { send, calls, respond, passTime, failApproval } = await fixture(t);
  respond(JSON.stringify({ reply: "Ready for review.", proposal: { kind: "render", prompt: "Trial." } }));
  const propose = async () => (await send("ask", query)).data.proposal.id;
  const id = await propose();
  assert.equal(calls.approvals.length, 0);
  assert.deepEqual((await send("decision", { ...binding, id, decision: "approve" })).data,
    { ok: true, status: "queued", renderId: "job-1" });
  const discarded = { ...binding, id: await propose() };
  assert.equal((await send("decision", { ...discarded, decision: "discard" })).data.status, "discarded");
  assert.equal((await send("decision", { ...discarded, decision: "approve" })).status, 409);
  const expired = { ...binding, id: await propose(), decision: "approve" };
  passTime(20 * 60_000);
  assert.equal((await send("decision", expired)).status, 409);
  const stale = { ...binding, id: await propose(), decision: "approve" };
  failApproval();
  assert.match((await send("decision", stale)).data.error, /shot changed/);
  assert.equal((await send("decision", stale)).status, 409);
  assert.equal(calls.approvals.length, 2);
  respond('{"reply":"Proposed.","proposal":{"kind":"delete"}}');
  const invalid = (await send("ask", query)).data;
  assert.equal(invalid.proposal, null);
  assert.match(invalid.proposalError, /Unsupported/);
});
