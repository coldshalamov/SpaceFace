import assert from 'node:assert/strict';
import test from 'node:test';
import { actions } from '../src/systems/actions.js';
import { flightV3 } from '../src/systems/flightV3.js';
import { collisionConsequences } from '../src/systems/collisionConsequences.js';
import { physics } from '../src/core/physics.js';
import { resolvePhysicsBodySpec } from '../src/core/physicsAuthority.js';
import { tetherGameplay } from '../src/systems/tetherGameplay.js';
import { HAUL } from '../src/data/haul.js';
import { makeShipEntitySpec } from '../src/systems/ships.js';
import { SWARM_RANK_LONG_REEL_ID as REEL } from '../src/data/swarmRanks.js';
import { flightKeyDownDescriptor, flightKeyUpDescriptor } from '../src/core/inputCapture.js';
import * as L from '../src/core/battle/battleLayout.js';
import { fight } from './helpers/swarmPowerFight.mjs';

const cases = [
  { name: 'two ranks leave the ordinary winch in charge', rank: 2, distance: 150 },
  { name: 'three ranks conserve momentum between a Wasp and the Kestrel, then settle at swing length', rank: 3, distance: 150, yank: true },
  { name: 'three ranks cannot yank a close Wasp into the pilot', rank: 3, distance: 60 },
  { name: 'a neutral ship is still a plain catch', rank: 3, distance: 150, neutral: true },
];

for (const { name, rank, distance, neutral, yank } of cases) {
  test('Long Reel on F: ' + name, async t => {
    // Seed 4 offers Long Reel in all three hands at the break.
    const h = fight(t, Array(rank).fill(REEL), { seed: 4, beforeArena: [actions, flightV3, collisionConsequences],
      beforeBattle: [physics], afterCombat: [tetherGameplay] });
    const { state, sim, player } = h;
    state.settings.gameplay.physicsBackend = 'rapier-dynamic';
    assert.ok(await sim.registry.get('physics').prepareBackend(state, { reset: true }));
    const catches = [];
    sim.bus.on('tether:latched', e => catches.push({ ...e }));
    if (neutral) sim.spawn(makeShipEntitySpec('ship_wasp', { team: 2, pos: { x: distance, z: 0 } }));
    else h.spawn(distance, 0);
    sim.step();
    const input = sim.registry.get('input');
    const point = { x: distance, z: 0, active: true, pickId: null, pickGeneration: null };
    input.ingestLaneDomEvent({ type: 'cursorProjection', x: distance, z: 0, tetherPointer: point });
    input.ingestLaneDomEvent(flightKeyDownDescriptor(state, { code: 'KeyF' }, () => point));
    sim.step();
    input.ingestLaneDomEvent(flightKeyUpDescriptor({ code: 'KeyF' }));
    assert.equal(catches.length, 1);
    assert.ok(catches[0].massRatio <= 1, 'a light load');
    const prey = state.entities.get(catches[0].targetId);
    assert.equal(state.player.tether.targetId, prey.id);
    if (neutral) assert.equal(prey.team, 2);
    else {
      const { mark } = sim.helpers.lightTable().world;
      assert.equal(mark.CLASS[0], L.HELD);
      assert.deepEqual(prey.data.lightRow, { slot: 0, gen: mark.GEN[0] });
    }
    // The card pulls before the ordinary motor has started. The target was
    // already moving, so compare the change in momentum across the two ends.
    const vx = prey.vel.x, pilotVx = player.vel.x;
    sim.step();
    const loadDv = prey.vel.x - vx, pilotDv = player.vel.x - pilotVx;
    if (!yank) {
      assert.ok(Math.abs(loadDv) < 5 && Math.abs(pilotDv) < 5);
      return;
    }
    assert.ok(loadDv < -100 && pilotDv > 100);
    const mass = e => resolvePhysicsBodySpec(e).mass;
    assert.ok(Math.abs(loadDv * mass(prey) + pilotDv * mass(player)) < 2);
    const gap = () => Math.hypot(prey.pos.x - player.pos.x, prey.pos.z - player.pos.z);
    for (let i = 0; i < 72; i++) {
      sim.step();
      assert.equal(state.player.tether.targetId, prey.id);
      assert.ok(gap() > HAUL.swingLength - 5);
    }
    assert.ok(Math.abs(gap() - HAUL.swingLength) < 3);
    assert.ok(Math.hypot(prey.vel.x - player.vel.x, prey.vel.z - player.vel.z) < 5);
  });
}
