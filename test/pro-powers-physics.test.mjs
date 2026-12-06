/**
 * POWERS-PHYSICS-1 item 2 — Pull pulls and Shove shoves. V2 is the only powers physics, W-1 2026-12-06.
 *
 * Deterministic seeded scenarios on the real Rapier path:
 *
 *   Pull  — ten Wasps on a 150 WU ring around a cursor well. Target: at least 8 come within 40 WU
 *           of the centre inside the 1.2 s yank, with real body contacts.
 *   Shove — 11 t hulls at 30/70/150/169 WU inside the 170 WU punch. Target: the light bodies near
 *           the rim leave at 90+ WU/s and earn the existing hitstun law.
 */
import assert from 'node:assert/strict';
import test from 'node:test';

import { createSimulation, SIM_DT } from '../src/core/sim.js';
import { createBus } from '../src/core/eventBus.js';
import { fields } from '../src/systems/fields.js';
import { physics } from '../src/core/physics.js';
import { FIELD_FLAGS } from '../src/data/fields.js';
import { HITSTUN_IMPULSE_EVENT, resolveHitstunLaw } from '../src/combat/impulseKernel.js';

const WASP_MASS = 11;        // ship_wasp authored mass (src/data/ships.js)
const WASP_RADIUS = 14;      // ship_wasp collisionRadius
const WASP_COMBAT_SPEED = 210; // drive_reaction_s combatSpeed (src/core/flight/propulsionCatalog.js)

async function boot({ seed = 4242 } = {}) {
  const prev = FIELD_FLAGS.enabled;
  FIELD_FLAGS.enabled = true;
  const sim = createSimulation({ seed, bus: createBus(), systems: [fields, physics] });
  const { state } = sim;
  state.mode = 'flight';
  state.input.actions = {};
  const player = sim.spawn({
    type: 'ship', team: 0, pos: { x: 0, z: -320 }, radius: 12, collides: true,
    vel: { x: 0, z: 0 }, rot: 0, angVel: 0, hull: 200, hullMax: 200,
    flightModel: { inertia: 88 }, flags: {},
    physicsBody: { schemaVersion: 1, radius: 12, mass: 28, inertiaY: 88, dynamic: true, ccd: true, material: 'ship', revision: 0 },
    data: { combatProfileId: 'combat_profile_standard_ship' },
  });
  state.playerId = player.id;
  state.settings.gameplay.physicsBackend = 'rapier-dynamic';
  const physicsSys = sim.registry.get('physics');
  assert.equal(await physicsSys.prepareBackend(state), true, 'rapier-dynamic should initialize headless');
  const hitstun = [];
  sim.bus.on(HITSTUN_IMPULSE_EVENT, (p) => hitstun.push(p));
  return {
    sim, state, player, hitstun,
    cleanup: () => {
      physicsSys._disableSg02DynamicAuthority?.();
      FIELD_FLAGS.enabled = prev;
    },
  };
}

function wasp(sim, x, z) {
  return sim.spawn({
    type: 'ship', team: 1, pos: { x, z }, vel: { x: 0, z: 0 }, rot: 0, angVel: 0,
    radius: WASP_RADIUS, collides: true, hull: 30, hullMax: 30, combatSpeed: WASP_COMBAT_SPEED,
    flightModel: { inertia: 40 },
    physicsBody: { schemaVersion: 1, radius: WASP_RADIUS, mass: WASP_MASS, inertiaY: 40, dynamic: true, ccd: true, material: 'ship', revision: 0 },
    data: { ai: { doctrine: 'balanced', passive: true }, combatProfileId: 'combat_profile_standard_ship' },
  });
}

function press(t, action, aim) {
  if (aim) t.state.input.aimWorld = aim;
  t.state.input.actions[action] = true;
  t.sim.step();
  assert.equal(t.state.input.actions[action], false, 'the deploy edge is consumed');
}

async function pullRun() {
  const t = await boot();
  const ring = [];
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2;
    ring.push(wasp(t.sim, Math.cos(a) * 150, Math.sin(a) * 150));
  }
  press(t, 'deployWell', { x: 0, z: 0 });
  const minR = ring.map((b) => Math.hypot(b.pos.x, b.pos.z));
  let contactPairs = 0;
  const ticks = Math.round(1.2 / SIM_DT);
  for (let i = 0; i < ticks; i++) {
    t.sim.step();
    ring.forEach((b, n) => { minR[n] = Math.min(minR[n], Math.hypot(b.pos.x, b.pos.z)); });
    for (let a = 0; a < ring.length; a++) {
      for (let b = a + 1; b < ring.length; b++) {
        const d = Math.hypot(ring[a].pos.x - ring[b].pos.x, ring[a].pos.z - ring[b].pos.z);
        if (d <= ring[a].radius + ring[b].radius) contactPairs++;
      }
    }
  }
  const inside = minR.filter((r) => r <= 40).length;
  const result = { inside, minR: minR.map((r) => +r.toFixed(1)), contactPairs };
  t.cleanup();
  return result;
}

async function shoveRun() {
  const t = await boot();
  t.player.pos.x = 0; t.player.pos.z = 0;
  const radii = [30, 70, 150, 169];
  const bodies = radii.map((r) => wasp(t.sim, r, r % 2 ? 4 : -4));
  press(t, 'deployRepulsor');
  const punchTicks = Math.round(0.35 / SIM_DT);
  for (let i = 0; i < punchTicks; i++) t.sim.step();
  const punchEnd = bodies.map((b) => Math.hypot(b.vel.x, b.vel.z));
  for (let i = 0; i < Math.round(1.5 / SIM_DT); i++) t.sim.step();
  const out = bodies.map((b) => Math.hypot(b.pos.x, b.pos.z) > 170);
  // Every receipt this shove published for the tested bodies, with the law that turns it into
  // control loss. A rim receipt is one delivered at 150 or 169 WU.
  const receipts = t.hitstun
    .filter((p) => bodies.some((b) => b.id === p.victimId) && p.provenance && p.provenance.tag === 'field_repulsor')
    .map((p) => ({ victimId: p.victimId, deltaV: p.deltaV, law: resolveHitstunLaw({
      deltaV: p.deltaV, victimCruise: WASP_COMBAT_SPEED,
      attackerMass: 28, victimMass: WASP_MASS,
    }).durationS }));
  const rimIds = new Set([bodies[2].id, bodies[3].id]);
  const rimReceipts = receipts.filter((r) => rimIds.has(r.victimId));
  const result = {
    punchEnd: punchEnd.map((s) => +s.toFixed(1)),
    out,
    receipts,
    rimReceipts,
    rimTumble: rimReceipts.some((r) => r.deltaV >= 60 && r.law > 0),
  };
  t.cleanup();
  return result;
}

test('Pull brings 8+ of 10 Wasps inside 40 WU in the 1.2 s yank, with contacts', async () => {
  const pull = await pullRun();
  console.log(`POWERS-PHYSICS pull: ${pull.inside}/10 inside 40 WU, min radii ${pull.minR.join(', ')}, contact pairs ${pull.contactPairs}`);
  assert.ok(pull.inside >= 8, `Pull must stack the pack: ${pull.inside}/10 inside 40 WU in 1.2 s`);
  assert.ok(pull.contactPairs > 0, 'the converging hulls really meet (geometric contact pairs)');
});

test('Shove clears the rim at 90+ WU/s through the existing hitstun law', async () => {
  const shove = await shoveRun();
  console.log(`POWERS-PHYSICS shove punch-end speed: ${shove.punchEnd.join(' / ')} WU/s; out ${shove.out.join(',')}`);
  console.log(`POWERS-PHYSICS shove receipts: ${shove.receipts.map((r) => `${r.deltaV.toFixed(0)}->${r.law.toFixed(2)}s`).join(', ')}`);
  assert.ok(shove.punchEnd[2] >= 90, `an 11 t hull at 150 WU leaves at 90+ WU/s (got ${shove.punchEnd[2]})`);
  assert.ok(shove.punchEnd[3] >= 90, `an 11 t hull at 169 WU leaves at 90+ WU/s (got ${shove.punchEnd[3]})`);
  assert.ok(shove.rimTumble, 'the rim receipt resolves to a real hitstun duration (status_tumbling follows)');
  assert.deepEqual(shove.out, [true, true, true, true], 'every shoved body clears the 170 WU radius');
});
