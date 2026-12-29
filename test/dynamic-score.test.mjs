import test from 'node:test';
import assert from 'node:assert/strict';
import { createBus } from '../src/core/eventBus.js';
import { arrange } from '../src/audio/band.js';
import { bandScene, bindBandScore, conductBand } from '../src/audio/bandScore.js';
import { createAudioSession, replaceAudioSession } from '../src/audio/sessionVoices.js';
import { createScoreDirector, SECTOR_SCORE_IDENTITY } from '../src/audio/scoreDirector.js';
import { checkScorePack, scoreLevels, scoreSheetFor } from '../src/audio/scoreStems.js';

test('road music follows player work, discovery and danger, without surviving a load', () => {
  const bus = createBus();
  const state = { simTime: 3, playerId: 17, player: {} };
  const rt = createAudioSession();
  const host = { state, rt };
  const band = { setPlace() {}, target: arrange({ mode: 'travel' }) };
  const scene = t => {
    state.simTime = t;
    const facts = {};
    conductBand(host, band, facts);
    return facts.mode;
  };
  bindBandScore(host, bus);
  rt._themeSectorId = 'sector_ceres_belt';
  bus.emit('sector:enter', { sectorId: rt._themeSectorId });
  assert.equal(scene(4), 'arrival');
  rt._wantMining = { minerId: 18 };
  assert.equal(scene(16), 'travel');
  rt._wantMining.minerId = 17;
  assert.equal(scene(17), 'work');
  rt._wantMining = null;
  assert.equal(scene(20), 'work');
  assert.equal(scene(22), 'travel');
  state.player.tether = { active: true, load: 0.72 };
  assert.equal(scene(23), 'work');
  state.player.tether.active = false;
  bus.emit('discovery:plateUnlocked', { sectorId: 'elsewhere' });
  assert.equal(scene(24), 'work');
  bus.emit('discovery:plateUnlocked', { sectorId: rt._themeSectorId });
  assert.equal(scene(25), 'discovery');
  rt.musicState = 'tense';
  assert.equal(scene(26), 'threat');
  rt.musicState = 'combat';
  assert.equal(scene(27), 'fight');
  rt._themeMatrix = { state: 'boss' };
  assert.equal(scene(28), 'boss');
  rt.musicState = 'docked';
  assert.equal(scene(29), 'dock');
  rt._mineIntent = { musicSilenced: true };
  assert.equal(scene(30), 'silent');
  rt._mineIntent = null;
  replaceAudioSession(rt, 'save:loaded');
  assert.equal(scene(4), 'travel');
  bus.emit('salvage:cutComplete', { minerId: 17 });
  assert.equal(scene(5), 'work');
  assert.equal(scene(11), 'travel');
});

test('a clear goes straight into the aftermath while the director confirms it', () => {
  const director = createScoreDirector();
  director.step({ threat: 0.9 }, 3);
  for (const t of [4, 4.1, 4.4, 10]) {
    const scoreFrame = director.step({ threat: 0 }, t);
    assert.equal(bandScene(null, { musicState: 'calm', bandBed: { scoreFrame } }), 'aftermath');
  }
});

test('recorded roles respect the radio rest, danger, a forced Swarm rest and a growing haul', () => {
  const mix = (mode, f = {}) => scoreLevels({ mode, ...f }, arrange({ mode, ...f }));
  const quiet = { bed: 0, motion: 0, danger: 0, lift: 0 };
  for (const mode of ['silent', 'over', 'title', 'door']) assert.deepEqual(mix(mode), quiet);
  assert.deepEqual(mix('travel', { bar: 18 }), quiet);
  assert.deepEqual(mix('round', { forced: { open: [] }, haul: 8 }), quiet);
  for (const mode of ['arrival', 'departure', 'travel', 'dock', 'discovery', 'work', 'aftermath']) {
    assert.equal(mix(mode).danger, 0);
    assert.equal(arrange({ mode }).drums, 0);
  }
  assert.ok(mix('work').motion > mix('travel').motion);
  assert.ok(mix('discovery').lift > mix('arrival').lift);
  assert.ok(mix('fight').danger > mix('threat').danger);
  assert.equal(mix('round', { haul: 1 }).danger, 0);
  assert.ok(mix('round', { haul: 4 }).danger > 0);
  assert.equal(mix('round', { haul: 8 }).lift, 1);
});

test('each sector keeps its own recording identity and rejects incompatible sheets or excessive memory', () => {
  for (const id of Object.keys(SECTOR_SCORE_IDENTITY)) assert.equal(scoreSheetFor(id).id, id);
  const id = 'sector_helios_prime';
  const pack = { ...scoreSheetFor(id), bars: 8, layers: { bed: { file: 'assets/audio/music/test.wav', gain: 0.2 } } };
  assert.equal(checkScorePack(id, pack).seconds, 32 * 60 / 92);
  for (const field of ['bpm', 'key', 'mode', 'swing', 'beatsPerBar', 'stepsPerBar', 'bars']) {
    assert.throws(() => checkScorePack(id, { ...pack, [field]: -1 }));
  }
  assert.throws(() => checkScorePack(id, { ...pack, bars: 32 }, 96000), /budget/);
  assert.throws(() => checkScorePack(id, { ...pack, layers: { ...pack.layers, motion: pack.layers.bed } }));
  assert.throws(() => checkScorePack(id, { ...pack, layers: { bed: { file: '../test.wav', gain: 1 } } }));
});
