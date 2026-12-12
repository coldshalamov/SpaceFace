// fh2-bends-funnel — Pull feeds real debris into a moving Plow, one constraint per mass.
//
// A free rock takes well force until the scoop mouth captures it; while held, only the
// pocket spring owns it (no field force stacked on top); on the launch tick no field
// impulse stacks on the launch Δv, and from the next tick normal field influence resumes.
// A flail link the scoop takes leaves the chain, so launch through the far side is clean.
import assert from 'node:assert/strict';
import test from 'node:test';

import { createSimulation } from '../src/core/sim.js';
import { createBus } from '../src/core/eventBus.js';
import { fields } from '../src/systems/fields.js';
import { physics } from '../src/core/physics.js';
import { FIELD_FLAGS, FIELD_KINDS, FIELD_DEFS } from '../src/data/fields.js';
import { fieldAffectsBody } from '../src/core/fields/fieldKernel.js';
import { launchPlow, plowFieldExclusionIds } from '../src/systems/plow.js';
import { createRockCoreSystem } from '../src/systems/rockCore.js';
import { LINE_FLAIL_MIN_TIER } from '../src/data/lineRating.js';

function spawn(sim, type, x, z = 0, data = {}) {
  return sim.spawn({ type, alive: true, team: 2, radius: 8, mass: 12, collides: true,
    pos: { x, z }, vel: { x: 0, z: 0 }, rot: 0, angVel: 0, hull: 1000, hullMax: 1000,
    flags: {}, data,
    physicsBody: { schemaVersion: 1, radius: 8, mass: 12, inertiaY: 512, dynamic: true,
      ccd: true, shape: 'ball', material: 'debris', revision: 0 } });
}

test('live route: Pull funnels a rock into the Plow once, the scoop owns it while held, launch exits clean', async () => {
  const previous = FIELD_FLAGS.enabled;
  FIELD_FLAGS.enabled = true;
  const sim = createSimulation({ seed: 4242, bus: createBus(), systems: [fields, physics], updateOrder: [fields, physics] });
  const physicsSys = sim.registry.get('physics');
  const fieldsSys = sim.registry.get('fields');
  try {
    const state = sim.state;
    state.mode = 'flight';
    state.settings.gameplay.physicsBackend = 'rapier-dynamic';
    assert.equal(await physicsSys.prepareBackend(state), true);
    const player = spawn(sim, 'ship', 0, 0);
    player.radius = 12;
    player.isPlayer = true;
    state.playerId = player.id;

    const capturedEvents = [];
    sim.bus.on('fields:plowCaptured', (p) => capturedEvents.push(p));

    // Cone (Plow) on first, then a Pull well across the scoop's mouth.
    state.input.actions = { toggleClearingCone: true };
    sim.step();
    state.input.actions = { deployWell: true };
    state.input.aimWorld = { x: 120, z: 0 };
    sim.step();
    state.input.actions = {};
    const well = fieldsSys._kernel.list().find((f) => f.kind === FIELD_KINDS.WELL);
    assert.ok(well, 'the Pull well really deployed on the live route');

    // Free stock: a light rock in the wedge lane that the well drags across the mouth,
    // and a heavy rock inside the well but outside the wedge (the free-stock control).
    const rock = spawn(sim, 'asteroid', 70, 40);
    const bystander = spawn(sim, 'asteroid', 60, 150);
    bystander.mass = 2000;
    bystander.physicsBody.mass = 2000;
    bystander.physicsBody.inertiaY = 4000;

    const rockProfile = { id: rock.id, type: 'asteroid', mass: 12, dynamic: true };
    assert.equal(fieldAffectsBody(well, rockProfile), true, 'free rock takes the well until capture');

    let held = [];
    for (let i = 0; i < 90 && held.length === 0; i++) {
      sim.step();
      held = (state.fields?.plow?.held || []).map((r) => r.id);
    }
    assert.deepEqual(held, [rock.id], 'the well-fed rock is captured at the mouth');

    // While held: captured exactly once, and the well no longer admits it — the pocket
    // spring is its one constraint. The free heavy rock is still admitted.
    let peakSpeed = 0;
    for (let i = 0; i < 30; i++) {
      sim.step();
      peakSpeed = Math.max(peakSpeed, Math.hypot(rock.vel.x, rock.vel.z));
      assert.equal(state.fields.plow.held.length, 1, 'no doubled collection while held');
    }
    assert.ok(peakSpeed < 80, `held rock is not slung by stacked field force (peak ${peakSpeed.toFixed(1)})`);
    assert.equal(fieldsSys._affectedIds.has(rock.id), false, 'the scoop owns the held rock');
    assert.equal(fieldAffectsBody(well, rockProfile), true, 'authored filters stay intact');
    assert.equal(fieldAffectsBody(well, { id: bystander.id, type: 'asteroid', mass: 2000, dynamic: true }), true,
      'free stock keeps normal field influence');
    const captureIds = capturedEvents.flatMap((p) => p.ids || []);
    assert.equal(captureIds.filter((id) => id === rock.id).length, 1, 'capture resolves once at the mouth');

    // Launch through the far side: ejection-tick speed is the plain launch Δv (no well
    // impulse stacked on it), then field influence visibly resumes the next ticks.
    state.input.actions = { toggleClearingCone: true };
    sim.step();
    state.input.actions = {};
    assert.equal(state.fields.plow.held.length, 0, 'launch empties the pocket');
    const launchSpeed = FIELD_DEFS.cone.plow.launchSpeed;
    const exitSpeed = Math.hypot(rock.vel.x, rock.vel.z);
    assert.ok(rock.vel.x > launchSpeed - 25 && exitSpeed < launchSpeed + 25,
      `launch through the other side at ${exitSpeed.toFixed(1)} (launch ${launchSpeed}, no spike)`);
    const exitVel = { x: rock.vel.x, z: rock.vel.z };
    for (let i = 0; i < 6; i++) sim.step();
    const resumed = Math.hypot(rock.vel.x - exitVel.x, rock.vel.z - exitVel.z);
    assert.ok(resumed > 0.5, `field influence resumes after ejection (Δv ${resumed.toFixed(1)} with no extra impulse)`);
  } finally {
    physicsSys._disableSg02DynamicAuthority();
    sim.bus.clear();
    FIELD_FLAGS.enabled = previous;
  }
});

test('launch stamps one ejection tick: excluded that tick, free the next, Δv stays the plain launch', async () => {
  const { consumePhysicsCommand } = await import('../src/core/physicsAuthority.js');
  const rock = { id: 5, type: 'asteroid', alive: true, pos: { x: 30, z: 0 }, vel: { x: 0, z: 0 }, mass: 10, physicsBody: { dynamic: true, mass: 10 }, data: {} };
  const player = { id: 1, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, rot: 0 };
  const state = { tick: 7, simTime: 2, playerId: 1, entities: new Map([[1, player], [5, rock]]) };
  const rt = { plow: { held: [{ id: 5, f: 30, l: 0, at: 0, mass: 10 }], lastScanTick: -1, launchedAt: null, launchedCount: 0 } };
  assert.equal(launchPlow({ state, rt, player, bus: null }), 1);
  const cmd = consumePhysicsCommand(rock);
  assert.ok(Math.abs(Math.hypot(cmd.impulses[0].x, cmd.impulses[0].z) / 10 - FIELD_DEFS.cone.plow.launchSpeed) < 1e-6,
    'launch Δv is exactly the authored launch speed');
  const ids = new Set();
  assert.deepEqual([...plowFieldExclusionIds(rt, 7, ids)], [5], 'ejection tick still field-free');
  assert.equal(plowFieldExclusionIds(rt, 8, ids), null, 'free stock again from the next tick');
});

test('a flail link the scoop takes leaves the chain — at capture, and if chained while held', () => {
  const listeners = new Map();
  const bus = {
    on(type, fn) { if (!listeners.has(type)) listeners.set(type, new Set()); listeners.get(type).add(fn); return () => listeners.get(type).delete(fn); },
    emit(type, payload) { for (const fn of listeners.get(type) || []) fn(payload); },
  };
  const player = { id: 1, type: 'ship', alive: true, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 } };
  const rock = { id: 5, type: 'wreck', alive: true, pos: { x: 500, z: 0 }, vel: { x: 0, z: 0 }, mass: 10 };
  const state = { playerId: 1, tick: 1, simTime: 0, entities: new Map([[1, player], [5, rock]]) };
  const sys = createRockCoreSystem();
  sys.init({ state, bus });
  try {
    state.rockCore.flail.links.push({ id: 5, gapWu: 50 });
    bus.emit('fields:plowCaptured', { ids: [5] });
    assert.deepEqual(state.rockCore.flail.links, [], 'capture releases the flail link');

    state.rockCore.flail.links.push({ id: 5, gapWu: 50 });
    state.fields = { plow: { held: [{ id: 5 }] } };
    sys._tickFlail(state, state.rockCore, player, LINE_FLAIL_MIN_TIER);
    assert.deepEqual(state.rockCore.flail.links, [], 'a link chained while held prunes instead of constraining');
    assert.equal(rock.pos.x, 500, 'the flail never teleports a scoop-held body');
  } finally {
    sys.destroy();
  }
});
