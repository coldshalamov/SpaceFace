// CX-fh2-fix-double-release-and-fracture-voices — one voice per doubled beat.
//
// Both checks drive the live producers on a real bus wired through the real audio
// subscriptions (audio.init, which installs the verb dispatch and the feel-verb
// subscriber list on the audio host itself):
//   razor — the production `tether:releaseRated` receipt (tetherGameplay rateRelease
//           fields) through heroBeat and the Massline instrument;
//   split — the real `spawnFracturePieces` emitter (hull:fractured + fracture cue +
//           wreck:split) for medium and light victims, plus a lone fracture cue.
import assert from 'node:assert/strict';
import test from 'node:test';

import { createBus } from '../src/core/eventBus.js';
import { makeEntity } from '../src/core/entity.js';
import { createGameState } from '../src/core/gameState.js';
import { RECIPES } from '../src/data/audioRecipes.js';
import { audio } from '../src/audio/audioSystem.js';
import { WRECK_SPLIT_GAIN, WRECK_SPLIT_RECIPE } from '../src/audio/feelVerbCues.js';
import { heroBeat } from '../src/systems/heroBeat.js';
import { resetPendingSlams, spawnFracturePieces } from '../src/systems/hullFracture.js';

const SUB = 'sfx_mining_fracture_sub';
const NOISE = 'sfx_mining_fracture_noise';
const BREAK = 'sfx_mining_fracture_break';
const LAYERS = new Map(RECIPES.map((r) => [r.id, r.layers && r.layers.length ? r.layers : [r.id]]));

function harness(seed = 231) {
  const state = createGameState(seed);
  state.mode = 'flight';
  state.simTime = 10;
  state.tick = 600;
  state.world.currentSectorId = 'test';
  const bus = createBus();
  const played = [];
  const beats = [];
  const host = Object.create(audio);
  host.state = state;
  host.rt = {};
  host.init({ state, bus, helpers: {} });
  host.play = (recipe, opts) => { played.push({ recipe, opts }); return { recipe }; };
  bus.on('hero:beat', (p) => beats.push(p));
  const helpers = {
    spawnEntity(spec) {
      const entity = makeEntity(spec);
      entity.id = state.nextEntityId++;
      entity.alive = true;
      state.entities.set(entity.id, entity);
      state.entityList.push(entity);
      return entity;
    },
  };
  return { state, bus, host, played, beats, helpers };
}

const effective = (plays) => plays.flatMap((p) => LAYERS.get(p.recipe) || [p.recipe]);
const countRecipe = (plays, recipe) => plays.filter((p) => p.recipe === recipe).length;

test('a razor release produces exactly one release voice (the graded instrument)', () => {
  const h = harness();
  heroBeat.init({ state: h.state, bus: h.bus });
  const target = h.helpers.spawnEntity({
    type: 'ship', pos: { x: 100, z: 0 }, vel: { x: 0, z: 0 }, radius: 10, mass: 500,
    hull: 100, hullMax: 100, collides: true, data: {},
  });
  // The production receipt: tetherGameplay rateRelease fields for a deliberate razor cut.
  h.bus.emit('tether:releaseRated', {
    targetId: target.id, sourceId: h.state.playerId, classification: 'razor',
    deliberate: true, targetX: 100, targetZ: 0, tonnageU: 500, observedTick: h.state.tick,
  });

  assert.equal(h.beats.length, 1, 'the hero beat still fires for the visual stop');
  assert.equal(h.beats[0].cause, 'razorRelease');
  assert.equal(countRecipe(h.played, 'sfx_massline_release'), 1,
    'the graded Massline release speaks once');
  assert.equal(countRecipe(h.played, 'sfx_rope_release_snap'), 0,
    'the hero beat adds no second rope snap');
  assert.equal(countRecipe(h.played, 'sfx_hero_wallop'), 0, 'a razor release never wallops');
  heroBeat.destroy();
});

function fractureVictim(h, { mass, radius }) {
  return h.helpers.spawnEntity({
    type: 'ship', pos: { x: 80, z: -40 }, vel: { x: 0, z: 0 }, radius, mass,
    hull: 100, hullMax: 100, collides: true,
    physicsBody: { shape: 'capsule', dynamic: true, mass, radius }, data: {},
  });
}

function fractureNote(victim) {
  return {
    victimId: victim.id, pos: victim.pos, vel: victim.vel, radius: victim.radius,
    mass: victim.mass, normal: { x: 1, z: 0 }, closingSpeed: 50, count: 2, tick: 600,
  };
}

test('a medium hull split with its fracture cue plays the fracture sub once', () => {
  resetPendingSlams();
  const h = harness();
  const victim = fractureVictim(h, { mass: 50, radius: 14 });
  const result = spawnFracturePieces({ state: h.state, bus: h.bus, helpers: h.helpers }, fractureNote(victim));

  assert.equal(result.pieces.length, 2, 'the split itself is unchanged');
  const layers = effective(h.played);
  assert.equal(layers.filter((r) => r === SUB).length, 1, 'the fracture sub sounds once');
  assert.equal(layers.filter((r) => r === NOISE).length, 1, 'the fracture noise sounds once');
  assert.equal(countRecipe(h.played, BREAK), 0,
    'the accompanying cue contributes only its noise layer on the split path');
  const subPlays = h.played.filter((p) => p.recipe === WRECK_SPLIT_RECIPE);
  assert.equal(subPlays.length, 1, 'the split receipt owns the sub');
  assert.equal(subPlays[0].opts.gain, WRECK_SPLIT_GAIN.medium, 'the surviving sub is class-graded');
});

test('a light hull fracture keeps its one full break (no split receipt follows)', () => {
  resetPendingSlams();
  const h = harness();
  const victim = fractureVictim(h, { mass: 12, radius: 6 });
  spawnFracturePieces({ state: h.state, bus: h.bus, helpers: h.helpers }, fractureNote(victim));

  assert.equal(countRecipe(h.played, BREAK), 1, 'the cue speaks the full layered break once');
  assert.equal(countRecipe(h.played, WRECK_SPLIT_RECIPE), 0, 'no split layer for a light hull');
  const layers = effective(h.played);
  assert.equal(layers.filter((r) => r === SUB).length, 1);
  assert.equal(layers.filter((r) => r === NOISE).length, 1);
});

test('a lone fracture cue with no split still plays the full break', () => {
  const h = harness();
  h.bus.emit('audio:cue', {
    id: 'presentation.mining.fracture_break', position: { x: 10, z: 10 }, gain: 0.85,
  });
  assert.equal(countRecipe(h.played, BREAK), 1,
    'non-split fracture cues keep sub and noise together');
});
