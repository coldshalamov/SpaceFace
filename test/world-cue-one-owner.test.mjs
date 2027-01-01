// One moment, one picture. The orchestrator turns gameplay events into semantic cues; the composed
// surface recipes draw them on the ship or the rock. Nothing else may draw the same moment.
import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';

import { createBus } from '../src/core/eventBus.js';
import { vfx } from '../src/render/vfx.js';
import { PRESENTATION_RECIPES } from '../src/presentation/cueRecipes.js';
import { TRAVEL_PRESENTATION_CUE_IDS } from '../src/presentation/travelChoreography.js';
import { WORLD_CUE_ACTION_RECIPE } from '../src/render/vfx/worldCueRecipes.js';
import { presentationOrchestrator } from '../src/systems/presentationOrchestrator.js';
import { presentationAdapters } from '../src/systems/presentationAdapters.js';
import { AUDIO_CUE_TO_RECIPE } from '../src/data/audioCueRecipes.js';

const SHIP = 1;
const ROCK = 2;

// Every mining and travel cue is in the composed table, steers a picture drawn elsewhere, or is here.
const STEERING = ['mining.seam.quality', 'travel.transition.continuity'];
const SILENT = {
  'travel.gate.approach': 'the gate aperture answers the same gate:range',
  'travel.discovery.mapped': 'the map, toast and postcard',
  'travel.recovery.resumed': 'arrives with a cruise charge or a jump alignment',
  'travel.aftermath.contested': 'the interdiction picture just before it',
  'mining.chunk.mass_engaged': 'heard and felt on the Line',
  'mining.cargo.mass_settled': 'heard',
  'mining.field.aftermath': 'heard',
  'mining.drill.aborted': 'the drill screen',
  'mining.drill.retry': 'the drill screen',
};

function makeWorld({ motionReduce = false } = {}) {
  const ship = { id: SHIP, type: 'ship', alive: true, pos: { x: 40, y: 9, z: -20 }, vel: { x: 0, z: 0 }, rot: 0.5, radius: 6 };
  const rock = { id: ROCK, type: 'asteroid', alive: true, pos: { x: 80, y: 5, z: 10 }, vel: { x: 0, z: 0 }, rot: 0, radius: 12, data: {} };
  const state = {
    playerId: SHIP, player: {}, tick: 60, simTime: 1,
    entities: new Map([[SHIP, ship], [ROCK, rock]]), entityList: [ship, rock],
    world: { currentSectorId: 'sector_a', sectors: {} },
    settings: { video: { particleQuality: 'low', motionReduce, engineTrails: false }, accessibility: {} },
    render: { scene: new THREE.Scene(), renderer: null },
  };
  const bus = createBus();
  const system = Object.create(vfx);
  system.init({ state, bus, helpers: { player: () => ship } });
  const orchestrator = Object.create(presentationOrchestrator);
  orchestrator.init({ state, bus });
  const loose = { sprites: [], shards: [], lights: [] };
  system._spawnSprite = (...args) => { loose.sprites.push(args); };
  system._spawnParticle = (...args) => { loose.shards.push(args); };
  system._eventLight = (...args) => { loose.lights.push(args); return true; };
  return {
    state, bus, system, ship, rock, loose,
    fire(...events) {
      for (const [name, payload] of events) bus.emit(name, payload);
      bus.flush();
    },
    pictures: () => (system._actionVfx?.slots || []).filter((slot) => slot.alive),
    dispose() { orchestrator.dispose?.(); system.destroy(); },
  };
}

test('cruise charge, engage and drop are each one picture riding the hull', () => {
  for (const [name, payload, kind, voice] of [
    ['cruise:charging', { playerId: SHIP }, 'travel.cruise.charging', 'presentation.travel.cruise_charge'],
    ['cruise:engaged', { playerId: SHIP }, 'travel.cruise.engaged', 'presentation.travel.lane_lock'],
    ['cruise:dropped', { playerId: SHIP, reason: 'manual' }, 'travel.cruise.cancelled', 'presentation.travel.cancel'],
    ['cruise:dropped', { playerId: SHIP, reason: 'damage' }, 'travel.cruise.interrupted', 'presentation.travel.fail'],
  ]) {
    const w = makeWorld();
    // The sound comes from the adapters, as in the game. The picture itself asks for none.
    const adapters = Object.create(presentationAdapters);
    adapters.init({ state: w.state, bus: w.bus });
    try {
      const heard = [];
      w.bus.on('audio:cue', (p) => heard.push(p.id));
      w.fire([name, payload]);
      assert.deepEqual(w.pictures().map((slot) => slot.kind), [kind]);
      assert.deepEqual([w.loose.sprites.length, w.loose.shards.length], [0, 0], `${name} has no second picture`);
      assert.deepEqual(heard, [voice], `${name} is heard once, in its own voice`);
      assert.ok(AUDIO_CUE_TO_RECIPE[voice], `${voice} is a sound that exists`);
      // A climb carries the picture with it.
      w.ship.pos.y = 70;
      w.state.simTime += 0.1;
      w.system._actionVfx.update(w.state);
      assert.equal(w.pictures()[0].y, 70);
    } finally { adapters.dispose(); w.dispose(); }
  }
});

test('a rich core pays out as one harvest on its rock, with the ore burst at the rock\'s own height', () => {
  for (const motionReduce of [false, true]) {
    const w = makeWorld({ motionReduce });
    try {
      // The order mining.js sends them in.
      w.fire(
        ['mining:yield', { commodityId: 'cmdty_core', qty: 3, acceptedAmount: 3, pos: { ...w.rock.pos }, minerId: SHIP, richCore: true }],
        ['mining:richCoreCompleted', { asteroidId: ROCK, commodityId: 'cmdty_core', qty: 3, acceptedAmount: 3, multiplier: 3 }],
      );
      const [slot, ...rest] = w.pictures();
      assert.equal(rest.length, 0);
      assert.deepEqual([slot.id, slot.recipe.verb], [ROCK, 'harvest']);
      const burst = w.loose.shards.filter((args) => args[4] >= 0.65 && args[5] === 3);
      if (motionReduce) assert.equal(burst.length, 0);
      else {
        assert.ok(burst.length >= 6, 'the core throws ore');
        for (const args of burst) assert.equal(args[10], w.rock.pos.y);
      }
      assert.equal(w.loose.lights.filter((args) => args[1] === 'vein').length, 1, 'one light');
    } finally { w.dispose(); }
  }
});

test('a rich core that fizzles is one cooling picture on its rock', () => {
  const w = makeWorld();
  try {
    w.fire(['mining:richCoreFizzle', { asteroidId: ROCK, commodityId: 'cmdty_core' }]);
    assert.deepEqual(w.pictures().map((slot) => [slot.id, slot.recipe.verb]), [[ROCK, 'cool']]);
    assert.deepEqual([w.loose.sprites.length, w.loose.shards.length], [0, 0]);
  } finally { w.dispose(); }
});

test('every mining and travel cue has one owner or a reason to be silent', () => {
  const ids = new Set([...TRAVEL_PRESENTATION_CUE_IDS,
    ...Object.keys(PRESENTATION_RECIPES).filter((id) => /^(mining|travel)\./.test(id))]);
  for (const id of ids) {
    const owners = [Object.hasOwn(WORLD_CUE_ACTION_RECIPE.variants, id), STEERING.includes(id), Object.hasOwn(SILENT, id)];
    assert.equal(owners.filter(Boolean).length, 1, id);
    const w = makeWorld();
    try {
      // Interdiction names the sector as source and the hull as receiver.
      const targetId = id.startsWith('mining.') ? ROCK : id === 'travel.interdiction.triggered' ? SHIP : 'sector_b';
      w.fire(['presentation:cue', { id, sourceId: SHIP, targetId, position: { ...w.rock.pos }, tags: ['on_seam'], payload: {} }]);
      assert.equal(w.pictures().length, owners[0] ? 1 : 0, id);
      assert.equal(w.loose.sprites.length, 0, `${id} draws no loose sprites`);
      assert.equal(w.system._transitSweepT, id === 'travel.transition.continuity' ? 0 : -1, id);
      assert.equal(w.system._miningSeamPulseId === ROCK, id === 'mining.seam.quality', id);
    } finally { w.dispose(); }
  }
});

test('a free-flight crossing keeps its arrival pictures while the enter is still being handed round', () => {
  const w = makeWorld();
  try {
    w.bus.setEmitSliceBudget('sector:enter', 1);
    w.fire(['cruise:charging', { playerId: SHIP }]);
    assert.equal(w.pictures().length, 1);
    w.state.tick += 30; w.state.simTime += 0.5;
    w.bus.emit('sector:exit', { sectorId: 'sector_a', continuous: true, noTeleport: true });
    assert.equal(w.pictures().length, 0, 'leaving clears what belonged to the old sector');
    w.state.world.currentSectorId = 'sector_b';
    w.bus.emit('world:membership', { sectorId: 'sector_b', previousSectorId: 'sector_a', reason: 'free_flight', noTeleport: true });
    w.bus.emit('sector:enter', { sectorId: 'sector_b', sector: {}, continuous: true, noTeleport: true, entryPoint: { x: 0, z: 0, heading: 0 } });
    w.bus.flush();
    while (w.bus.pendingEmitSliceCount() > 0) { w.bus.drainEmitSlice(4); w.bus.flush(); }
    assert.deepEqual(w.pictures().map((slot) => slot.kind).sort(),
      ['travel.arrival.oriented', 'travel.arrival.sector_identity', 'travel.corridor.continuity']);
    assert.ok(w.pictures().every((slot) => slot.id === SHIP));
  } finally { w.dispose(); }
});
