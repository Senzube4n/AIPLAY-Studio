import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { after, test } from "node:test";

const root = await mkdtemp(path.join(os.tmpdir(), "aiplay-project-create-"));
after(() => rm(root, { recursive: true, force: true }));
process.env.AIPLAY_OUTPUT = path.join(root, "output");
process.env.AIPLAY_APPDATA = path.join(root, "appdata");
process.env.AIPLAY_RIG = path.join(root, "rig");
const daw = await import("./daw/store.js");
const mv = await import("./mv/store.js");
assert.equal(daw.DAW_DIR(), path.join(root, "output", "daw"));
assert.equal(mv.MV_DIR(), path.join(root, "output", "mv"));

for (const [label, store] of [["DAW", daw], ["Production", mv]]) {
  test(label + " keeps the first project and numbers later copies", async () => {
    const first = await store.createProject("First draft");
    assert.equal(first.slug, "first-draft");
    const copy = await store.createProject("First draft!");
    assert.equal(copy.slug, "first-draft-2");
    assert.equal((await store.readProject(first.slug)).id, first.id);
    assert.equal((await store.readProject(copy.slug)).id, copy.id);
    await store.deleteProject(first.slug);
    assert.equal((await store.createProject("First draft")).slug, first.slug);
    assert.equal((await store.readProject(copy.slug)).id, copy.id);
  });

  test(label + " reserves distinct folders for simultaneous creates", async () => {
    const projects = await Promise.all(Array.from({ length: 4 }, () => store.createProject("New song")));
    assert.deepEqual(projects.map(doc => doc.slug).sort(), ["new-song", "new-song-2", "new-song-3", "new-song-4"]);
    for (const doc of projects) assert.equal((await store.readProject(doc.slug)).id, doc.id);
  });

  test(label + " leaves damaged and incomplete projects available for recovery", async () => {
    const broken = path.join(store.projectDir("sketch"), "project.json");
    const incomplete = store.projectDir("sketch-2");
    await mkdir(path.dirname(broken), { recursive: true });
    await writeFile(broken, '{"partial":');
    await mkdir(incomplete);
    await writeFile(path.join(incomplete, "original.wav"), "audio");
    const fresh = await store.createProject("Sketch");
    assert.equal(await readFile(broken, "utf8"), '{"partial":');
    assert.deepEqual(await readdir(incomplete), ["original.wav"]);
    assert.equal(fresh.slug, "sketch-3");
  });
}

test("video and audiobook projects share the Production namespace", async () => {
  const [video, book] = await Promise.all([
    mv.createProject("Session", "mv", { brief: { resolution: "720x1280" } }),
    mv.createProject("Session", "audiobook"),
  ]);
  assert.notEqual(video.slug, book.slug);
  assert.equal((await mv.readProject(video.slug)).brief.resolution, "720x1280");
  assert.equal((await mv.readProject(book.slug)).kind, "audiobook");
});
