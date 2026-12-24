// The pure half of scripts/sound-bench.mjs: what it renders, what it writes and what it flags.
import assert from 'node:assert/strict';
import test from 'node:test';

import {
  SCENE_IDS, audibleFrames, buildCatalog, encodeWav, flagsFor, parseArgs, parseEbur128, seedFor, selectJobs,
} from '../scripts/sound-bench.mjs';
import { SCENES } from '../scripts/lib/soundBenchScenes.js';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { RECIPES } from '../src/data/audioRecipes.js';
import { PLACE_SCORES } from '../src/data/scoreSheet.js';

test('the catalog holds every recipe, the music of every place and the fight scenes', () => {
  const catalog = buildCatalog();
  assert.equal(catalog.filter((job) => job.kind === 'recipe').length, RECIPES.length);
  assert.equal(catalog.filter((job) => job.kind === 'music').length, Object.keys(PLACE_SCORES).length);
  assert.deepEqual(catalog.filter((job) => job.kind === 'scene').map((job) => job.id), [...SCENE_IDS]);
  assert.deepEqual(Object.keys(SCENES), [...SCENE_IDS]);
  assert.equal(new Set(catalog.map((job) => job.id)).size, catalog.length, 'ids name one file each');
});

test('--only picks ids, groups and prefixes, and names what it does not know', () => {
  const catalog = buildCatalog([{ id: 'sfx.a' }, { id: 'sfx.b' }, { id: 'ui' }], ['a'], ['fight_x']);
  const ids = (only) => selectJobs(catalog, only).jobs.map((job) => job.id);
  assert.deepEqual(ids(null), ['sfx.a', 'sfx.b', 'ui', 'music_a', 'fight_x']);
  assert.deepEqual(ids(['ui', 'sfx.a']), ['sfx.a', 'ui']);
  assert.deepEqual(ids(['music', 'scenes']), ['music_a', 'fight_x']);
  assert.deepEqual(ids(['sfx.*']), ['sfx.a', 'sfx.b']);
  assert.deepEqual(selectJobs(catalog, ['nope']), { jobs: [], unknown: ['nope'] });
  assert.deepEqual(parseArgs(['--only=ui, sfx.a', '--list']).only, ['ui', 'sfx.a']);
  assert.throws(() => parseArgs(['--onyl=ui']), /unknown argument/);
});

test('a sound keeps its random draws whether it renders alone or with the rest', () => {
  assert.equal(seedFor('sfx.killMedium'), seedFor('sfx.killMedium'));
  assert.notEqual(seedFor('sfx.killMedium'), seedFor('sfx.killHeavy'));
});

test('the written file stops after the last audible sample and keeps overshoot', () => {
  const quiet = new Float32Array(48000);
  quiet[100] = 0.5;
  quiet[40000] = 0.00001;
  assert.equal(audibleFrames([quiet], 48000), 101 + 4800);

  // A cue that peaks at -50 keeps a decay 30 dB under it, far below the silence line.
  const faint = new Float32Array(48000);
  faint[100] = 0.003;
  faint[20000] = 0.0001;
  assert.equal(audibleFrames([faint], 48000), 20001 + 4800);
  assert.equal(audibleFrames([new Float32Array(48000)], 48000), 4800);

  const pcm = encodeWav([Float32Array.of(0, 0.5), Float32Array.of(-0.5, 0)], 48000);
  assert.equal(pcm.readUInt16LE(20), 1);
  assert.equal(pcm.readUInt16LE(22), 2);
  assert.equal(pcm.length, 44 + 8);
  assert.equal(pcm.readInt16LE(46), Math.round(-0.5 * 32767));

  const over = encodeWav([Float32Array.of(1.5)], 48000);
  assert.equal(over.readUInt16LE(20), 3);
  assert.equal(over.readFloatLE(44), 1.5);
});

test('levels are read from the ebur128 output and short clips have no integrated loudness', () => {
  const stderr = '[Parsed_ebur128_1] Summary:\n\n  Integrated loudness:\n    I:         -70.0 LUFS\n    Threshold: -70.0 LUFS\n\n'
    + '  Sample peak:\n    Peak:      -23.1 dBFS\n\n  True peak:\n    Peak:      -22.9 dBFS\n';
  const stdout = 'lavfi.r128.M=-120.691\nlavfi.r128.M=-39.608\nlavfi.r128.M=-41.000\n';
  assert.deepEqual(parseEbur128(stdout, stderr), { lufs: null, momentary: -39.608, peakDb: -23.1, truePeakDb: -22.9 });
});

test('silent, clipped, over and missing sounds are flagged', () => {
  assert.deepEqual(flagsFor({ peakDb: -12, truePeakDb: -11 }), []);
  assert.deepEqual(flagsFor({ peakDb: -Infinity, truePeakDb: -Infinity, refused: true }), ['MISSING(refused)', 'SILENT']);
  assert.deepEqual(flagsFor({ peakDb: 0.4, truePeakDb: 0.6 }), ['CLIPPED']);
  assert.deepEqual(flagsFor({ peakDb: -0.4, truePeakDb: 0.3 }), ['TRUE-PEAK-OVER']);
  assert.deepEqual(flagsFor({ peakDb: -9, truePeakDb: -9, sampleMissing: true, errors: ['x'] }), ['MISSING(sample)', 'ERROR']);
});

test('every fight scene runs its events on a bare state and bus', () => {
  for (const id of SCENE_IDS) {
    const scene = SCENES[id]();
    const state = createGameState(47);
    state.mode = 'flight';
    const env = { state, bus: createBus(), data: {} };
    const heard = [];
    env.bus.on('combat:damage', (p) => heard.push(p));
    scene.prepare(env);
    for (const event of [...scene.events].sort((a, b) => a.at - b.at)) {
      assert.ok(event.at >= 0 && event.at < scene.seconds, `${id}: event at ${event.at} is outside the scene`);
      state.simTime = event.at;
      state.tick = Math.round(event.at * 60);
      scene.step?.(env, event.at);
      event.run(env);
    }
    assert.equal(heard.length > 0, id.startsWith('fight_'), `${id}: only the fights have hits`);
  }
});
