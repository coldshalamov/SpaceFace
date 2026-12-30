// One moment, one picture. The orchestrator turns gameplay events into semantic cues; the composed
// surface recipes draw them on the ship or the rock. Nothing else may draw the same moment.
import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';

import { createBus } from '../src/core/eventBus.js';
import { vfx } from '../src/render/vfx.js';
import { presentationOrchestrator } from '../src/systems/presentationOrchestrator.js';

const SHIP = 1;
const ROCK = 2;
const GATE = 3;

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
  for (const [name, payload, kind] of [
    ['cruise:charging', { playerId: SHIP }, 'travel.cruise.charging'],
    ['cruise:engaged', { playerId: SHIP }, 'travel.cruise.engaged'],
    ['cruise:dropped', { playerId: SHIP, reason: 'manual' }, 'travel.cruise.cancelled'],
    ['cruise:dropped', { playerId: SHIP, reason: 'damage' }, 'travel.cruise.interrupted'],
  ]) {
    const w = makeWorld();
    try {
      const heard = [];
      w.bus.on('audio:cue', (p) => heard.push(p.id ?? p.cueId));
      w.fire([name, payload]);
      assert.deepEqual(w.pictures().map((slot) => slot.kind), [kind]);
      assert.deepEqual([w.loose.sprites.length, w.loose.shards.length], [0, 0], `${name} has no second picture`);
      assert.ok(heard.length > 0, `${name} is still heard`);
      // A climb carries the picture with it.
      w.ship.pos.y = 70;
      w.state.simTime += 0.1;
      w.system._actionVfx.update(w.state);
      assert.equal(w.pictures()[0].y, 70);
    } finally { w.dispose(); }
  }
});
