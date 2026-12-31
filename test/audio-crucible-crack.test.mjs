import test from 'node:test';
import assert from 'node:assert/strict';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { projectBridgeEvent } from '../src/sim/runtime/simEventBridge.js';
import { bindFoundryPropImpacts } from '../src/render/vfx/foundryPropImpacts.js';
import { PL66_DETONATED_EVENT, pl66RedBarrels } from '../src/systems/plants/pl66RedBarrels.js';
import { CRUCIBLE_RUPTURE } from '../src/data/redBarrel.js';
import { audio, AUDIO_RECIPE_BY_ID, audioRecipeBasePeak } from '../src/audio/audioSystem.js';
import { renderRecipePcmOffline, spectralCentroidHz } from './helpers/audioOffline.mjs';

test('one positioned crack crosses to the mixer when my shot leaves the Crucible dangerous', t => {
  const state = createGameState(47);
  state.playerId = 1;
  state.mode = 'flight';
  const bus = createBus(), page = createBus(), cues = [], heard = [], warnings = [];
  bus.on('toast', p => warnings.push(p.text));
  const plant = Object.create(pl66RedBarrels);
  plant.init({ state, bus });
  t.after(() => plant.destroy());
  bus.on('audio:cue', p => cues.push(projectBridgeEvent('audio:cue', p)));
  const host = Object.create(audio);
  host.init({ state, bus: page, helpers: {} });
  host.play = (id, opts) => heard.push({ id, opts });

  const fresh = () => state.entities.set(9, {
    id: 9, type: 'prop', alive: true, data: { hazardTotem: 'fire' },
    pos: { x: -230, z: 422 }, hull: 1000, hullMax: 1000,
  });
  const hit = (damage, attackerId = 1) => {
    state.entities.get(9).hull -= damage;
    bus.emit('combat:damage', { targetId: 9, attackerId, applied: damage });
  };
  fresh();
  hit(CRUCIBLE_RUPTURE.primeDamage - 1);
  assert.equal(cues.length, 0);
  hit(1);
  hit(5);
  state.entities.get(9).pos.x = 20;
  fresh();
  hit(CRUCIBLE_RUPTURE.primeDamage, 3);
  fresh();
  hit(CRUCIBLE_RUPTURE.burstDamage);
  assert.equal(cues.length, 1, 'no repeat, NPC warning or prelude to an immediate burst');
  assert.deepEqual(warnings, ['Fire pot cracked. Ready to blow.'], 'one warning with the split');
  assert.equal(cues[0].dropped, false);
  page.emit('audio:cue', cues[0].flat);
  assert.equal(heard.length, 1);
  assert.equal(heard[0].id, 'sfx_crucible_crack');
  assert.deepEqual(heard[0].opts.position, { x: -230, z: 422 });
  assert.equal(heard[0].opts.captionOwned, true, 'the existing warning supplies the words');
});

test('the retired pot sends a single reactor burst to the mixer and the real blast radius to the renderer', t => {
  const state = createGameState(47);
  state.mode = 'flight';
  const bus = createBus(), page = createBus(), plant = Object.create(pl66RedBarrels);
  plant.init({ state, bus });
  t.after(() => plant.destroy());
  const sounds = [], starts = [], waves = [], receipts = [];
  bus.on('audio:cue', p => sounds.push(projectBridgeEvent('audio:cue', p).flat));
  bus.on(PL66_DETONATED_EVENT, p => receipts.push(projectBridgeEvent(PL66_DETONATED_EVENT, p).flat));
  bindFoundryPropImpacts({ _scene: {}, state, _tableVfxCulled: () => false,
    _explosions: { start: p => starts.push(p) },
    _spawnSprite: (...args) => { if (args[0] === 'front') waves.push(args); },
  }, (name, handler) => page.on(name, handler), { SPR_PRESSURE: 'front' });
  for (const pot of [true, false]) {
    const pos = { x: -230, y: 4, z: 422 };
    state.entities.set(9, { id: 9, type: 'prop', alive: true, pos, radius: pot ? 24 : 9, rot: .7,
      data: pot ? { hazardTotem: 'fire' } : { volatileBarrel: true } });
    assert.ok(plant._detonate(state, 9, 'shot'));
    pos.x = 0;
    state.entities.delete(9);
    page.emit(PL66_DETONATED_EVENT, receipts.at(-1));
  }
  assert.deepEqual(sounds.map(c => c.id), ['sfx_explosion_large', 'sfx_explosion_small']);
  assert.equal(sounds[0].position.x, -230);
  assert.deepEqual(starts.map(s => [s.classId, s.materialId, s.y]), [['heavy', 'reactor', 4], ['small', 'fuel', 4]]);
  assert.equal(waves.length, 2);
  assert.equal(waves[0][6], CRUCIBLE_RUPTURE.radius * 2);
  assert.ok(waves[1][6] < waves[0][6]);
});

test('the casing rings once, vents briefly and leaves the low end for the blast', t => {
  const recipe = AUDIO_RECIPE_BY_ID.sfx_crucible_crack;
  assert.equal(recipe.bus, 'combat');
  const { pcm, sampleRate, durationS } = renderRecipePcmOffline(recipe, AUDIO_RECIPE_BY_ID,
    { peakGain: audioRecipeBasePeak(recipe) * 0.8 });
  const rms = (a, b) => {
    const segment = pcm.subarray(a * sampleRate, b * sampleRate);
    return Math.sqrt(segment.reduce((s, x) => s + x * x, 0) / segment.length);
  };
  const crack = rms(0, 0.025), vent = rms(0.085, 0.14), tail = rms(0.26, 0.3);
  assert.ok(crack > vent && vent > 0.008 && tail < vent * 0.05);
  assert.ok(durationS < 0.4 && pcm.every(x => Math.abs(x) < 1));
  const blast = renderRecipePcmOffline('sfx_explosion_large', AUDIO_RECIPE_BY_ID);
  const hz = spectralCentroidHz(pcm, sampleRate);
  assert.ok(hz > 2 * spectralCentroidHz(blast.pcm, blast.sampleRate));
  t.diagnostic(JSON.stringify({ durationS, hz, crack, vent, tail }));
});
