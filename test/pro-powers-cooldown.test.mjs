/**
 * POWERS-PHYSICS-1 item 1 — the cooldown the HUD shows is the real cooldown.
 *
 * The recharge starts when the key is pressed and lasts the data's number (Pull 6 s, Shove 5 s,
 * one feel in both doors). Field retirement used to ADD its authored cooldown on top of the
 * elapsed lifetime: Pull recharged at 3.2 + 7 = 10.2 s and Shove at 1.85 + 8 = 9.85 s while the
 * rail showed six and five. This test measures cast-to-ready on the same state the HUD reads
 * (state.fields.cooldowns) and pins that expiry, destruction and replacement never extend it.
 */
import assert from 'node:assert/strict';
import test from 'node:test';

import { createSimulation, SIM_DT } from '../src/core/sim.js';
import { createBus } from '../src/core/eventBus.js';
import { fields } from '../src/systems/fields.js';
import { FIELD_FLAGS } from '../src/data/fields.js';
import { oneFeelCooldownS, oneFeelPhaseTable } from '../src/data/swarmFeelProfile.js';

function boot(seed = 12001) {
  const sim = createSimulation({ seed, bus: createBus(), systems: [fields] });
  const { state } = sim;
  state.mode = 'flight';
  state.input.actions = {};
  const player = sim.spawn({
    type: 'ship', team: 0, pos: { x: 0, z: 0 }, radius: 12, collides: true,
    vel: { x: 0, z: 0 }, rot: 0, angVel: 0, hull: 200, hullMax: 200,
    flightModel: { inertia: 88 }, flags: {},
    physicsBody: { schemaVersion: 1, radius: 12, mass: 28, inertiaY: 88, dynamic: true, ccd: true, material: 'ship', revision: 0 },
    data: { combatProfileId: 'combat_profile_standard_ship' },
  });
  state.playerId = player.id;
  const events = [];
  for (const name of ['fields:deployed', 'fields:ended', 'fields:deployDenied']) {
    sim.bus.on(name, (p) => events.push({ name, p, tick: state.tick, at: state.simTime }));
  }
  return { sim, state, events, player, fieldsSys: sim.registry.get('fields') };
}

function press(t, action, aim) {
  if (aim) t.state.input.aimWorld = aim;
  t.state.input.actions[action] = true;
  t.sim.step();
}

function endReason(t, reason) {
  return t.events.some((e) => e.name === 'fields:ended' && e.p.reason === reason);
}

// The live field's life and recharge are one table (src/data/swarmFeelProfile.js): the press sets
// the recharge, the phase table sets how long the emitter works.
function fieldLifeS(kind) {
  const phases = oneFeelPhaseTable(kind);
  return phases.punchS + phases.fadeS;
}

function withFlag(on, fn) {
  const prev = FIELD_FLAGS.enabled;
  FIELD_FLAGS.enabled = on;
  try { return fn(); } finally { FIELD_FLAGS.enabled = prev; }
}

test('Pull recharges in 6 s from the press, not after its lifetime plus 7 s', () => {
  withFlag(true, () => {
    const t = boot();
    const lifeS = fieldLifeS('well');
    assert.ok(lifeS < 6, `the well lives ${lifeS}s; the recharge still has to be the press's 6 s`);
    press(t, 'deployWell', { x: 300, z: 0 });
    const pressAt = t.state.simTime;
    assert.equal(t.events.filter((e) => e.name === 'fields:deployed').length, 1, 'the press deploys');
    assert.ok(Math.abs(t.state.fields.cooldowns.well - (pressAt + oneFeelCooldownS('well'))) < 1e-9,
      `cooldown starts at the press (${t.state.fields.cooldowns.well})`);

    // Let the field live its whole bounded lifetime and retire.
    const lifeTicks = Math.ceil(lifeS / SIM_DT) + 2;
    for (let i = 0; i < lifeTicks; i++) t.sim.step();
    assert.ok(endReason(t, 'field_expired'), 'the well expired on its own lifetime');
    assert.ok(Math.abs(t.state.fields.cooldowns.well - (pressAt + oneFeelCooldownS('well'))) < 1e-9,
      `retirement must not rewrite the cooldown (got ${t.state.fields.cooldowns.well})`);

    // Still short of six seconds: the press is denied, and the HUD's number is the wait left.
    press(t, 'deployWell', { x: 300, z: 0 });
    const denied = t.events.find((e) => e.name === 'fields:deployDenied' && e.p.reason === 'cooldown');
    assert.ok(denied, 'a second press inside six seconds is denied');
    const waitS = denied.p.readyAt - denied.at;
    assert.ok(waitS > 2 && waitS < 6, `the wait left is the press's own clock (${waitS.toFixed(2)}s)`);

    // Step to the press's ready instant (not the retirement's) and deploy again.
    while (t.state.simTime + 1e-9 < pressAt + oneFeelCooldownS('well')) t.sim.step();
    press(t, 'deployWell', { x: 300, z: 0 });
    assert.equal(t.events.filter((e) => e.name === 'fields:deployed').length, 2,
      'Pull is ready at 6.0 s from the press');
    console.log(`Pull cast-to-ready measured ${(t.state.simTime - pressAt).toFixed(3)}s (HUD number ${oneFeelCooldownS('well')}s)`);
  });
});

test('Shove recharges in 5 s from the press, and being shot down does not extend it', () => {
  withFlag(true, () => {
    const t = boot();
    press(t, 'deployRepulsor');
    const pressAt = t.state.simTime;
    assert.equal(t.events.filter((e) => e.name === 'fields:deployed').length, 1, 'the press deploys');
    assert.ok(Math.abs(t.state.fields.cooldowns.repulsor - (pressAt + oneFeelCooldownS('repulsor'))) < 1e-9,
      `cooldown starts at the press (${t.state.fields.cooldowns.repulsor})`);
    // Shoot the emitter down at 1 s: a destroyed field is still the press's own recharge.
    for (let i = 0; i < 60; i++) t.sim.step();
    const emitter = [...t.state.entities.values()].find((e) => e.type === 'fieldEmitter' && e.alive);
    assert.ok(emitter, 'the shove emitter is alive before the hit');
    emitter.alive = false;
    t.sim.step();
    assert.ok(endReason(t, 'field_destroyed'), 'the shove field ended with its emitter');
    assert.ok(Math.abs(t.state.fields.cooldowns.repulsor - (pressAt + oneFeelCooldownS('repulsor'))) < 1e-9,
      `destruction must not rewrite the cooldown (got ${t.state.fields.cooldowns.repulsor})`);

    press(t, 'deployRepulsor');
    assert.ok(t.events.some((e) => e.name === 'fields:deployDenied' && e.p.reason === 'cooldown'),
      'a second press inside five seconds is denied');

    while (t.state.simTime + 1e-9 < pressAt + oneFeelCooldownS('repulsor')) t.sim.step();
    press(t, 'deployRepulsor');
    assert.equal(t.events.filter((e) => e.name === 'fields:deployed').length, 2,
      'Shove is ready at 5.0 s from the press');
    console.log(`Shove cast-to-ready measured ${(t.state.simTime - pressAt).toFixed(3)}s (HUD number ${oneFeelCooldownS('repulsor')}s)`);
  });
});

