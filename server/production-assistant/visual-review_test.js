import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, readdir, rm, symlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { promisify } from 'node:util';
import { ffmpegPath, ffprobePath } from '../clipjoin.js';
import { prepareVisualReview, resolveVisualSource } from './visual-review.js';

const exec = promisify(execFile);

async function fixture(t) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'aiplay-visual-review-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const assetsDir = path.join(root, 'assets');
  const clipDir = path.join(root, 'clips');
  await Promise.all([mkdir(assetsDir), mkdir(clipDir)]);
  return { root, assetsDir, clipDir };
}

test('OFF prepares nothing and only the selected shot can supply media', async t => {
  const off = await prepareVisualReview({ run: () => assert.fail('Unexpected tool call') });
  assert.deepEqual(off, { kind: null, images: [], instruction: '' });
  const dirs = await fixture(t);
  const clip = path.join(dirs.clipDir, 'take-a.mp4');
  const board = path.join(dirs.assetsDir, 'board-a.png');
  const cast = path.join(dirs.assetsDir, 'cast-a.jpg');
  const other = path.join(dirs.root, 'outside.mp4');
  await Promise.all([clip, board, cast, other].map(file => writeFile(file, 'fixture')));
  const shot = { clipFile: 'take-a.mp4', boardImage: 'board-a.png', boardId: 'board',
    refs: [{ kind: 'character', file: 'cast-a.jpg' }] };
  const resolve = changed => resolveVisualSource({ ...dirs, shot: { ...shot, ...changed } });
  assert.equal((await resolve()).file, clip);
  assert.deepEqual(await resolve({ clipFile: '../outside.mp4' }), { file: board, kind: 'reference' });
  assert.deepEqual(await resolve({ clipFile: other, boardImage: 'missing.png' }), { file: cast, kind: 'reference' });
  assert.equal(await resolve({ clipFile: 'https://unauthorized.invalid/clip.mp4', boardImage: null, boardId: null }), null);
  const link = path.join(dirs.clipDir, 'linked-outside.mp4');
  const linked = await symlink(other, link, 'file').then(() => true, error => {
    if (error.code === 'EPERM') return false;
    throw error;
  });
  if (linked) assert.equal((await resolve({ clipFile: 'linked-outside.mp4' })).file, board);
});

test('quick and detailed bound image count and label the exact evidence kind', async t => {
  const { root } = await fixture(t);
  const file = path.join(root, 'owned clip.mp4');
  const still = path.join(root, 'owned reference.png');
  await Promise.all([file, still].map(name => writeFile(name, 'fixture')));
  const signal = new AbortController().signal;
  let samples = [];
  const run = async (command, args, options) => {
    assert.equal(options.signal, signal);
    assert.ok(options.timeout <= 8000);
    assert.equal(args[args.indexOf('-protocol_whitelist') + 1], 'file,pipe');
    if (command === 'probe') return { stdout: '{"streams":[{"width":640,"height":480,"duration":10,"avg_frame_rate":"24/1"}]}' };
    const time = args.includes('-ss') ? Number(args[args.indexOf('-ss') + 1]) : null;
    samples.push(time);
    return { stdout: Buffer.from([255, 216, samples.length, 255, 217]) };
  };
  const review = (effort, source) => prepareVisualReview({ effort, source, signal, run, ffmpeg: 'mpeg', ffprobe: 'probe' });
  const quick = await review('quick', { file, kind: 'clip' });
  assert.deepEqual(samples, [5]);
  assert.match(quick.instruction, /5\.000s/);
  assert.match(quick.instruction, /occlusion/);
  const detailed = await review('detailed', { file, kind: 'clip' });
  assert.deepEqual(detailed.images.map(frame => frame.timeSeconds), [1.5, 5, 8.5]);
  assert.ok(detailed.images.every(image => image.mimeType === 'image/jpeg'));
  assert.match(detailed.instruction, /uncertain/);
  assert.ok(!JSON.stringify(detailed).includes('owned clip.mp4'));
  samples = [];
  const reference = await review('detailed', { file: still, kind: 'reference' });
  assert.deepEqual(samples, [null]);
  assert.match(reference.instruction, /reference design only/);
});

test('oversized frames or interrupted preparation cannot reach the assistant', async t => {
  const { root } = await fixture(t);
  const file = path.join(root, 'take.mp4');
  await writeFile(file, 'fixture');
  const controller = new AbortController();
  const source = { file, kind: 'clip' };
  const probe = { stdout: '{"streams":[{"width":640,"height":480,"duration":3}]}' };
  await assert.rejects(prepareVisualReview({ effort: 'quick', source, ffprobe: 'probe', run: async command =>
    command === 'probe' ? probe : { stdout: Buffer.alloc(330 * 1024) } }), /Could not read a frame/);
  await assert.rejects(prepareVisualReview({ effort: 'detailed', source, ffprobe: 'probe', signal: controller.signal,
    run: async command => {
      if (command === 'probe') return probe;
      controller.abort();
      return { stdout: Buffer.from([255, 216, 1, 255, 217]) };
    } }), { name: 'AbortError' });
});

test('real FFmpeg produces distinct JPEGs from one selected clip without writing frame files', async t => {
  const encode = ffmpegPath();
  const probe = ffprobePath();
  try { await Promise.all([exec(encode, ['-version']), exec(probe, ['-version'])]); }
  catch { t.skip('FFmpeg and ffprobe are not installed'); return; }
  const { clipDir } = await fixture(t);
  const file = path.join(clipDir, 'changing shot.mp4');
  await exec(encode, ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc2=s=1280x720:r=8:d=2',
    '-c:v', 'mpeg4', '-threads', '1', '-q:v', '4', file], { windowsHide: true, timeout: 8000 });
  const evidence = await prepareVisualReview({ effort: 'detailed', source: { file, kind: 'clip' } });
  assert.equal(evidence.kind, 'clip');
  assert.deepEqual(evidence.images.map(image => image.timeSeconds), [0.3, 1, 1.7]);
  assert.equal(new Set(evidence.images.map(image => image.data)).size, 3);
  assert.deepEqual(await readdir(clipDir), ['changing shot.mp4']);
});
