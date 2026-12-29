import assert from 'node:assert/strict';
import test from 'node:test';
import { AICoreBrain, PACK_PHASE } from '../src/ai/core/brain.js';
import { SWARM_PACK_ARCHETYPES, PACK_ARCHETYPES } from '../src/data/aiBehaviours.js';

// Round 11, seed 4242, tick 1500. Rounded into the Warden's local frame. The
// two nearest Foundry faces flank an ally directly between it and its post.
function steer({ blocked, routed, holding, inside, adventure, escort } = {}) {
  const brain = new AICoreBrain({ seed: 4242 });
  const tick = 1500;
  const player = { id: 1, alive: true, pos: { x: 52, z: inside ? -60 : -109 }, vel: { x: 4, z: -1 }, radius: 16 };
  const ward = { id: 349, alive: true, pos: { x: -27, z: -176 } };
  const state = { tick, simTime: 25, playerId: 1, run: { wave: 11 }, entities: new Map([[1, player], [349, ward]]) };
  const entity = { id: 346, alive: true, rot: -1.14, pos: { x: 0, z: 0 }, vel: { x: -2, z: blocked ? -80 : -9 },
    radius: 21, data: { ai: {}, swarmSpecialist: escort || adventure ? null : { kind: 'warden' } } };
  const roles = adventure ? PACK_ARCHETYPES : SWARM_PACK_ARCHETYPES;
  const rec = { id: entity.id, entity, arch: escort ? roles.pd_screen_escort : roles.warden_escort, ward, slotIndex: 0,
    phase: holding ? PACK_PHASE.STRIKE : PACK_PHASE.APPROACH, phaseTick: 1105, farTick: -1, dirX: 0, dirZ: -1,
    fire: { combatDoctrine: { phase: holding ? 'screen_hold' : 'screen_approach' } },
    hzTick: tick, hzCount: 2, hz: blocked ? [0, -28, 4, -82, 0, 4] : [66, -15, 4, -82, 0, 4],
    hzBodies: [{ type: 'station' }, { type: 'station' }] };
  const ships = [[0, 0, 21, -2, entity.vel.z], [52, player.pos.z, 16, 4, -1],
    [-1, -39, 14, 16, -6], [0, -58, 12, 38, 65], [63, 34, 14, -24, -17], [-81, -49, 14, 31, -3]];
  ships.forEach(([x, z, radius, vx, vz], i) => {
    brain.px[i] = x; brain.pz[i] = z; brain.rad[i] = radius;
    brain.vx[i] = vx; brain.vz[i] = vz; brain.mate[i] = i > 1;
  });
  brain.playerRow = 1;
  brain.shipGrid.build(brain.px, brain.pz, ships.length);
  brain._samplePilot(player);
  const ctx = routed ? { levelRoute(x, z, tx, tz, out) { out.x = 0; out.z = -80; return true; } } : {};
  brain._think(state, ctx, rec, tick, player, false, { ok: true });
  return { brain, request: rec.req };
}

for (const escort of [false, true]) for (const routed of [false, true]) {
  const leg = (escort ? 'PD escort' : 'Warden') + ' approaching its ' + (routed ? 'doorway' : 'post');
  test(leg + ' rounds the ally instead of backing away', () => {
    const { brain, request } = steer({ escort, routed });
    const { choice, screenPoint, danger } = brain;
    const goal = routed ? brain.routePoint : screenPoint;
    assert.ok(choice.x * goal.x + choice.z * goal.z > 0, 'close on the actual goal');
    assert.ok(choice.x < 0 && choice.z < 0 && choice.danger === 0, 'take the clear left shoulder');
    assert.ok(danger[12] > 0.5, 'the direct path through the ally stays blocked');
    assert.equal(request.brake, false);
  });

  test(leg + ' still brakes immediately for a wall', () => {
    const { brain, request } = steer({ escort, routed, blocked: true });
    assert.equal(request.brake, true);
    assert.equal(brain.danger[12], 1);
  });
}

test('ordinary wall clearance stays in force away from an off-screen guard approach', () => {
  for (const escort of [false, true]) for (const mode of ['inside', 'holding', 'adventure']) {
    const { brain } = steer({ escort, [mode]: true });
    assert.ok(brain.danger[9] > 0.3, mode + ' still keeps its berth from the left wall');
  }
});
