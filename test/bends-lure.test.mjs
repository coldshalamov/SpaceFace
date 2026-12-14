import assert from 'node:assert/strict';
import test from 'node:test';

import { tickSelection } from '../src/combat/targetSelect.js';
import { createBus } from '../src/core/eventBus.js';
import { createSimulation } from '../src/core/sim.js';
import { GRAVITY_MARK_STATUS_ID } from '../src/data/combatDefs.js';
import { FIELD_KINDS } from '../src/data/fields.js';
import { massSeed } from '../src/systems/massSeed.js';
import { physics } from '../src/core/physics.js';
import { actions } from '../src/systems/actions.js';
import { combat } from '../src/systems/combat.js';
import { tetherGameplay } from '../src/systems/tetherGameplay.js';
import { fields } from '../src/systems/fields.js';

function ship(sim, x, z, team) {
  return sim.spawn({
    type: 'ship', team, pos: { x, z }, radius: 12, collides: true,
    vel: { x: 0, z: 0 }, rot: 0, angVel: 0,
    hull: 200, hullMax: 200, shield: 0, shieldMax: 0, armorHp: 0, armorMax: 0,
    flightModel: { inertia: 88 }, flags: {},
    physicsBody: { schemaVersion: 1, radius: 12, mass: 40, inertiaY: 160, dynamic: true, ccd: true, material: 'ship', revision: 0 },
    data: { combatProfileId: 'combat_profile_standard_ship', ...(team !== 0 ? { ai: { hostileTeams: [0] } } : {}) },
  });
}

test('Gravity Mark follows the deployed Pull radius for Implode at 150 WU and Wide Bore at 230 WU', () => {
  for (const [node, distance, marked] of [['conjurer_implode', 150, false], ['conjurer_wide_bore', 230, true]]) {
    const sim = createSimulation({ seed: 4242, bus: createBus(), systems: [fields, combat] });
    try {
      const { state } = sim;
      state.mode = 'flight';
      state.run = { kind: 'survival', ruleset: 'swarm', phase: 'active', pilot: { nodes: [node], points: {} } };
      state.playerId = ship(sim, 0, 0, 0).id;
      const target = ship(sim, 200, distance, 1);
      state.input.selectEdges = [{ kind: 'pick', ...target.pos }];
      tickSelection(state);
      state.input.selectEdges.length = 0;
      assert.equal(state.player.targetId, target.id, 'picked the hostile before aiming away');

      const marks = [];
      sim.bus.on('fields:pullMarked', (p) => marks.push(p.targetId));
      state.input.aimWorld = { x: 200, z: 0 };
      state.input.actions = { deployWell: true };
      sim.step();
      const well = state.fields.snapshot.find((f) => f.kind === FIELD_KINDS.WELL);
      assert.ok(well, 'the press deployed a well');
      assert.deepEqual(well.center, state.input.aimWorld);
      assert.equal(distance <= well.radius, marked, node);
      assert.deepEqual(marks, marked ? [target.id] : [], node);
    } finally {
      sim.dispose();
    }
  }
});

test('Pull accelerates the locked tow harder than a free twin and leaves the Pin anchored', async () => {
  const sim = createSimulation({ seed: 4242, bus: createBus(), systems: [massSeed, fields, actions, physics, combat, tetherGameplay] });
  const { state } = sim;
  const physicsSys = sim.registry.get('physics');
  const fieldsSys = sim.registry.get('fields');
  const events = [];
  for (const name of ['massSeed:locked', 'tether:latched', 'fields:deployed', 'fields:pullMarked']) {
    sim.bus.on(name, (p) => events.push({ name, p }));
  }
  const named = (name) => events.filter((e) => e.name === name);
  try {
    state.mode = 'flight';
    state.input.actions = {};
    const player = ship(sim, 0, 0, 0);
    state.playerId = player.id;
    const tow = ship(sim, 150, 0, 1);
    state.settings.gameplay.physicsBackend = 'rapier-dynamic';
    assert.equal(await physicsSys.prepareBackend(state), true, 'SG-02 backend initializes headless');

    // Real Pin first: deploy into empty sky, wait for the anchor tick.
    state.input.aimWorld = { x: 180, z: -95 };
    state.input.actions.deployMassSeed = true;
    sim.step();
    for (let i = 0; i < 300 && state.massSeed.phase !== 'active'; i++) sim.step();
    assert.equal(state.massSeed.phase, 'active', 'pin anchored (frame-locks active)');
    const pin = state.entities.get(state.massSeed.seedId);
    assert.ok(pin, 'anchored pin is a live entity');
    const pinPos = { x: pin.pos.x, z: pin.pos.z };
    state.input.actions = {};

    state.input.selectEdges = [{ kind: 'pick', ...tow.pos }];
    tickSelection(state);
    state.input.selectEdges.length = 0;
    assert.equal(state.player.targetId, tow.id);
    state.input.aimWorld = { x: tow.pos.x, z: tow.pos.z };
    for (let i = 0; i < 5; i++) sim.step();
    state.input.actions.tetherFire = true;
    sim.step();
    state.input.actions.tetherFire = false;
    assert.equal(named('tether:latched').at(-1)?.p.targetId, tow.id, 'real latch press ropes the locked tow');
    const attachment = Object.values(state.combat.attachments.byId).find((a) => a && a.state === 'active');
    assert.equal(attachment?.targetId, tow.id, 'live attachment belongs to the tow');
    for (let i = 0; i < 5; i++) sim.step();
    assert.equal(state.player.tether?.active, true, 'tetherGameplay mirror went live on its own');
    assert.equal(state.player.tether?.targetId, tow.id);

    state.input.aimWorld = { x: tow.pos.x + 40, z: tow.pos.z };
    state.input.actions.deployWell = true;
    sim.step();
    state.input.actions = {};
    // By deployed field id, not "first well": the anchored Pin carries its own kernel field.
    const deployedWell = named('fields:deployed').find((e) => e.p.kind === FIELD_KINDS.WELL);
    const well = fieldsSys._kernel.list().find((f) => f.id === deployedWell?.p.fieldId);
    assert.ok(well, 'Pull well deployed through the ordinary input action');

    // Real control twin: same hostile hull, same distance from the well centre, never locked/towed.
    const d = Math.hypot(tow.pos.x - well.center.x, tow.pos.z - well.center.z);
    assert.ok(d > 20 && d < well.radius);
    assert.ok(Math.hypot(pin.pos.x - well.center.x, pin.pos.z - well.center.z) < well.radius);
    const twin = ship(sim, well.center.x, well.center.z + d, 1);

    for (let i = 0; i < 3; i++) sim.step();

    assert.deepEqual(named('fields:pullMarked').map((e) => e.p.targetId), [tow.id],
      'the deployed Pull well marks the locked target it lands on');
    const towRuntime = state.combat.entities[String(tow.id)];
    const twinRuntime = state.combat.entities[String(twin.id)];
    assert.ok(towRuntime?.statuses?.[GRAVITY_MARK_STATUS_ID], 'the locked tow carries the Gravity Mark');
    assert.ok(!twinRuntime?.statuses?.[GRAVITY_MARK_STATUS_ID], 'merely sitting in the same well earns no mark');

    // Rope still live at force-read time — the grip is measured on a towed body, not a staged one.
    assert.equal(state.player.tether?.active, true, 'tether still live while Pull grips the tow');
    assert.equal(state.player.tether?.targetId, tow.id);
    const towAccel = fieldsSys.readAcceptedFieldAcceleration(tow);
    const twinAccel = fieldsSys.readAcceptedFieldAcceleration(twin);
    assert.ok(towAccel && twinAccel, 'both bodies took accepted field force this pass');
    const towMag = Math.hypot(towAccel.ax, towAccel.az);
    const twinMag = Math.hypot(twinAccel.ax, twinAccel.az);
    assert.ok(twinMag > 0, 'the unmarked twin is pulled too (control is live)');
    assert.ok(towMag > 1.5 * twinMag,
      `marked tow is gripped harder: ${towMag.toFixed(1)} vs twin ${twinMag.toFixed(1)} WU/s^2`);

    assert.deepEqual({ x: pin.pos.x, z: pin.pos.z }, pinPos, 'the anchored Pin is never relocated by the well');
  } finally {
    sim.dispose();
  }
});
