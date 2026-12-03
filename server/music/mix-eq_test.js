import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { ffmpegPath } from '../clipjoin.js';
test('Music EQ validates static DAW parameters and output gain', async () => {
  const { mixEqSettings } = await import('./mix-eq.js');
  const { eq, outputGainDb } = mixEqSettings({ eq: { hp_on: true, hp_hz: 65, b1_gain_db: -6 }, outputGainDb: 2 });
  assert.equal(eq.hp_hz, 65);
  assert.equal(eq.b1_hz, 120);
  assert.equal(eq.b4_q, 1);
  assert.equal(outputGainDb, 2);
  for (const bad of [{ hp_on: 'true' }, { hp_hz: 0 }, { b1_gain_db: [10] }, { b4_gain_db: '5' },
    { b3_gain_db: Infinity }, { unknown: 3 }]) {
    assert.throws(() => mixEqSettings({ eq: bad }), /out of range/);
  }
  assert.throws(() => mixEqSettings({ eq: {}, outputGainDb: 12.1 }), /Output gain/);
});

const ffmpeg = (...args) => execFileSync(ffmpegPath(), ['-v', 'error', ...args], { windowsHide: true, maxBuffer: 4 * 1024 * 1024 });
const hasFfmpeg = spawnSync(ffmpegPath(), ['-version'], { stdio: 'ignore', windowsHide: true }).status === 0;
const peakDb = amplitude => 20 * Math.log10(amplitude);

function stereoPeaks(raw) {
  const peaks = [0, 0];
  // Measure settled tones, away from the transients of a newly initialized EQ.
  for (let offset = 48000 * 8; offset < raw.length; offset += 8) {
    peaks[0] = Math.max(peaks[0], Math.abs(raw.readFloatLE(offset)));
    peaks[1] = Math.max(peaks[1], Math.abs(raw.readFloatLE(offset + 4)));
  }
  return peaks;
}

test('Music EQ previews a real stereo take without the GPU queue and keeps the exact audition once',
  { skip: !hasFfmpeg && 'FFmpeg is required for the audio integration test.' }, async t => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'aiplay-music-eq-'));
    t.after(() => rm(root, { recursive: true, force: true }));
    const { Library } = await import('../library.js');
    const { createCommunityRoutes } = await import('./community-tools.js');
    const { foldOrigin } = await import('../provenance.js');
    const { config } = await import('../config.js');
    const savedConfig = { outputDir: config.outputDir, appData: config.paths.appData };
    config.outputDir = path.join(root, 'output');
    config.paths.appData = path.join(root, 'appdata');
    t.after(() => {
      config.outputDir = savedConfig.outputDir;
      config.paths.appData = savedConfig.appData;
    });
    await mkdir(config.paths.appData, { recursive: true });
    const library = new Library({
      saveMetadata: text => writeFile(path.join(config.paths.appData, 'test-library.json'), text),
    });
    await mkdir(config.outputDir, { recursive: true });
    const file = 'aiplay_two_tones.wav';
    const original = path.join(config.outputDir, file);
    ffmpeg('-f', 'lavfi', '-i', 'aevalsrc=0.36*sin(2*PI*120*t)|0.36*sin(2*PI*6000*t):s=48000:d=3', original);
    const inputBytes = await readFile(original);
    library.remember(file, { title: 'Two tones', engine: 'ace-step15', durationSeconds: 3,
      stems: ['vocal.flac'], codes: 'original.yml', lyrics: 'Original words' });
    await library.save();
    const runs = path.join(config.paths.appData, 'music-tools', 'runs');
    const expired = path.join(runs, 'a'.repeat(32)), unrelated = path.join(runs, 'b'.repeat(32));
    for (const [dir, kind] of [[expired, 'mixEq'], [unrelated, 'process']]) {
      await mkdir(dir, { recursive: true });
      await writeFile(path.join(dir, 'run.json'), JSON.stringify({
        id: path.basename(dir), kind, state: 'done', createdAt: Date.now() - 48 * 60 * 60 * 1000,
      }));
      await writeFile(path.join(dir, 'audio.wav'), inputBytes);
    }
    const events = [];
    const route = createCommunityRoutes({
      json: (res, status, body) => Object.assign(res, { status, ...body }),
      readBody: async req => req.body,
      library,
      jobs: { snapshot: () => assert.fail('EQ must not reserve the GPU') },
      provenance: { actorFrom: () => 'user', append: async (scope, event) => events.push({ scope, ...event }) },
    });
    const post = async body => {
      const res = {};
      await route({ method: 'POST', body }, res, new URL('http://localhost/api/music-tools'));
      return res;
    };
    const request = { action: 'mixEq', file, eq: { b1_gain_db: -9, b4_gain_db: 12 }, outputGainDb: 4 };
    assert.equal((await post({ ...request, file: '../aiplay_two_tones.wav' })).status, 400);
    const response = await post(request);
    assert.equal(response.status, 202, response.error);
    const id = response.run.id;
    let row;
    for (let attempt = 0; attempt < 160; attempt++) {
      ({ run: row } = await post({ action: 'read', run: id }));
      if (row.state !== 'running') break;
      await delay(50);
    }
    assert.equal(row.state, 'done', row.error);
    assert.equal(row.originalUrl, '/api/audio/' + file);
    assert.match(row.outputUrl, /\/audio\.wav$/);
    assert.ok(row.outputPeakDb <= -1.09);
    assert.ok(row.safetyTrimDb < -3);
    assert.equal(row.monitor.loudnessMatched, true);
    for (const gain of [row.monitor.originalGain, row.monitor.processedGain]) assert.ok(gain > 0 && gain <= 1);
    const preview = path.join(config.paths.appData, 'music-tools', 'runs', id, 'audio.wav');
    assert.ok((await readFile(preview)).includes('DIGITALSOURCETYPE='));
    assert.ok((await readFile(preview)).includes('AI_DISCLOSURE='));
    assert.deepEqual(await readdir(expired), ['run.json']);
    assert.deepEqual(await readFile(path.join(unrelated, 'audio.wav')), inputBytes);
    assert.deepEqual((await post({ action: 'status' })).runs.map(run => run.kind), ['process']);
    const raw = ffmpeg('-i', preview, '-f', 'f32le', '-c:a', 'pcm_f32le', '-');
    assert.equal(raw.length, 3 * 48000 * 2 * 4);
    const [low, high] = stereoPeaks(raw);
    assert.ok(peakDb(high / low) > 20);
    assert.ok(peakDb(high) < -1);
    await writeFile(original, 'changed');
    assert.match((await post({ action: 'keep', run: id })).error, /preview changed/);
    await writeFile(original, inputBytes);
    const [first, second] = await Promise.all([post({ action: 'keep', run: id }), post({ action: 'keep', run: id })]);
    assert.equal(first.status, 200, first.error);
    assert.equal(second.file, first.file);
    assert.deepEqual(await readFile(path.join(config.outputDir, first.file)), await readFile(preview));
    assert.deepEqual(await readFile(original), inputBytes);
    assert.deepEqual((await readdir(config.outputDir)).sort(), [file, first.file].sort());
    const mix = (await library.list()).find(take => take.file === first.file);
    assert.equal(mix.title, 'Two tones (EQ mix)');
    assert.equal(mix.lyrics, 'Original words');
    assert.equal(mix.stems, null);
    assert.equal(mix.codes, null);
    assert.equal(events.length, 1);
    assert.equal(events[0].data.sourceHash, row.sourceHash);
    assert.equal(events[0].data.sha256, row.sha256);
    const origin = foldOrigin(events);
    assert.equal(origin.class, 'ai-assisted-human-edited');
    assert.equal(origin.model, 'ace-step15');
    assert.equal(origin.outputRights.class, mix.rights.class);
  });
