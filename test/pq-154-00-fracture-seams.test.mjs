// PQ-154.00 — wrecking-ball slam on a medium hull splits along an authored seam.
import assert from 'node:assert/strict';
import test from 'node:test';

import { projectBridgeEvent } from '../src/sim/runtime/simEventBridge.js';
import { createBus } from '../src/core/eventBus.js';
import { createSimulation } from '../src/core/sim.js';
import { consumePhysicsCommand } from '../src/core/physicsAuthority.js';
import { createSg02DynamicBodyOwner } from '../src/core/sg02DynamicBodyOwner.js';
import {
  FRACTURE_THRESHOLD_WU,
  hullClassForMass,
  seamFor,
} from '../src/data/hullFractureSeams.js';
import { combat } from '../src/systems/combat.js';
import { collisionConsequences } from '../src/systems/collisionConsequences.js';
import {
  fractureThresholdWU,
  spawnFracturePieces,
} from '../src/systems/hullFracture.js';
import { mining } from '../src/systems/mining.js';

const SEED = 15400;
const CLOSING = 32;
const MEDIUM_MASS = 45;

function shipSpec(extra = {}) {
  return {
    type: 'ship',
    team: extra.team != null ? extra.team : 0,
    pos: extra.pos || { x: 0, z: 0 },
    vel: extra.vel || { x: 0, z: 0 },
    rot: 0,
    angVel: extra.angVel != null ? extra.angVel : 0.4,
    radius: extra.radius || 12,
    mass: extra.mass || 18,
    hull: extra.hull != null ? extra.hull : 80,
    hullMax: extra.hullMax != null ? extra.hullMax : extra.hull || 80,
    shield: 0,
    shieldMax: 0,
    armorHp: 0,
    armorMax: 0,
    collides: true,
    flags: {},
    physicsBody: {
      schemaVersion: 1,
      radius: extra.radius || 12,
      mass: extra.mass || 18,
      inertiaY: 40,
      dynamic: true,
      ccd: true,
      material: 'ship',
      revision: 0,
    },
    data: {
      defId: extra.defId || 'ship_wasp',
      shipClass: extra.shipClass || 'fighter',
      combatProfileId: 'combat_profile_standard_ship',
    },
  };
}

function wreckingBallSpec() {
  return {
    type: 'payload',
    pos: { x: -20, z: 0 },
    vel: { x: 40, z: 0 },
    rot: 0,
    angVel: 0,
    radius: 10,
    mass: 400,
    hull: 200,
    hullMax: 200,
    collides: true,
    flags: {},
    physicsBody: {
      schemaVersion: 1,
      radius: 10,
      mass: 400,
      inertiaY: 200,
      dynamic: true,
      ccd: true,
      material: 'payload',
      revision: 0,
    },
    data: { payloadType: 'wrecking_ball', label: 'Wrecking Ball' },
  };
}

function boot(seed) {
  const sim = createSimulation({ seed, bus: createBus(), systems: [collisionConsequences, combat, mining] });
  const { state } = sim;
  state.mode = 'flight';
  const player = sim.spawn(shipSpec({
    defId: 'ship_kestrel',
    mass: 18,
    hull: 140,
    hullMax: 140,
    pos: { x: -80, z: 0 },
  }));
  state.playerId = player.id;
  const medium = sim.spawn(shipSpec({
    team: 1,
    defId: 'ship_hauler',
    shipClass: 'hauler',
    mass: MEDIUM_MASS,
    hull: 1,
    hullMax: 12,
    radius: 14,
    pos: { x: 0, z: 0 },
    vel: { x: -8, z: 2 },
    angVel: 0.35,
  }));
  const ball = sim.spawn(wreckingBallSpec());
  return { sim, state, player, medium, ball };
}

function slam(t, closingSpeed) {
  const fractures = [];
  t.sim.bus.on('hull:fractured', (payload) => fractures.push(payload));
  t.sim.bus.emit('physics:impact', {
    consequenceKernelVersion: 1,
    tick: t.state.tick,
    aId: t.ball.id,
    bId: t.medium.id,
    causalActorId: t.player.id,
    impulse: 5000,
    dp: 5000,
    preSolveClosingSpeed: closingSpeed,
    pos: { x: t.medium.pos.x, z: t.medium.pos.z },
    normal: { x: 1, z: 0 },
  });
  return fractures;
}

function liveWrecks(state) {
  return (state.entityList || []).filter((entity) => (
    entity && entity.alive !== false && entity.type === 'wreck'
  ));
}

test('agy catalog classifies medium mass and picks a deterministic seam', () => {
  assert.equal(fractureThresholdWU, 30);
  assert.equal(FRACTURE_THRESHOLD_WU, 30);
  assert.equal(hullClassForMass(MEDIUM_MASS), 'medium');
  assert.equal(seamFor('medium', 0).id, 'medium_forward_prow');
});

test('a wrecking-ball slam on a medium at closing ≥ 30 produces ≥ 2 pieces; same seed same seam', () => {

  assert.equal(hullClassForMass(MEDIUM_MASS), 'medium');
  assert.ok(CLOSING >= fractureThresholdWU);

  const first = boot(SEED);
  const fracturesA = slam(first, CLOSING);
  const wrecksA = liveWrecks(first.state);
  const seamA = fracturesA[0] && fracturesA[0].seamId;
  const pieceCount = wrecksA.length;

  console.log(
    `PQ-154.00 slam pieces=${pieceCount} seam=${seamA} closing=${CLOSING} `
    + `class=${hullClassForMass(MEDIUM_MASS)} threshold=${fractureThresholdWU}`,
  );

  assert.equal(first.medium.alive, false, 'the medium must die on the slam');
  assert.equal(fracturesA.length, 1, 'one authored-seam fracture receipt');
  assert.ok(pieceCount >= 2, `piece count ${pieceCount} must be ≥ 2`);
  assert.equal(fracturesA[0].pieceCount, pieceCount);
  const wire = projectBridgeEvent('hull:fractured', fracturesA[0]);
  assert.equal(wire.dropped, false);
  const event = structuredClone(wire.flat);
  assert.equal(event.victimId, first.medium.id);
  assert.equal(event.victimGeneration, first.medium.occupantGeneration);
  assert.equal(event.tick, first.state.tick);
  assert.deepEqual(event.pos, { x: 0, z: 0 });
  assert.equal(event.rot, first.medium.rot);
  assert.deepEqual(event.pieceGenerations, event.pieceIds.map(id => first.state.entities.get(id).occupantGeneration));
  assert.ok(seamA, 'slam must publish a seam id');
  assert.match(String(seamA), /^medium_/);

  const inherited = wrecksA.every((wreck) => (
    wreck.vel.x === first.medium.vel.x && wreck.vel.z === first.medium.vel.z
    && wreck.angVel === 0.35
  ));
  assert.equal(inherited, true, 'pieces inherit victim vel/angVel at spawn');

  for (const wreck of wrecksA) {
    const command = consumePhysicsCommand(wreck);
    const sign = wreck.data.fracturePiece === 'seam' ? 1 : -1;
    assert.equal(command.impulses[0].x, sign * event.impulse.x);
    assert.equal(command.impulses[0].z, sign * event.impulse.z);
    assert.ok(command && command.impulses && command.impulses.length >= 1,
      'split impulse must go through queuePhysicsImpulse');
  }

  first.sim.dispose();

  const second = boot(SEED);
  const fracturesB = slam(second, CLOSING);
  const wrecksB = liveWrecks(second.state);
  assert.equal(wrecksB.length, pieceCount);
  assert.equal(fracturesB[0] && fracturesB[0].seamId, seamA, 'same seed must pick the same seam');
  second.sim.dispose();
});

test('a sub-threshold player kill leaves one salvage wreck and pays for its loose plate', () => {

  const t = boot(SEED + 1);
  const fractures = slam(t, fractureThresholdWU - 1);
  const wrecks = liveWrecks(t.state);
  assert.equal(t.medium.alive, false, 'the medium can still die below the fracture gate');
  assert.equal(fractures.length, 0, 'closing < 30 must not split');
  const salvage = wrecks.filter(body => !body.data.fracturePiece);
  assert.equal(salvage.length, 1);
  assert.ok(salvage[0].data.salvagePool, 'the main salvage hold stays on the wreck');
  assert.equal(wrecks.filter(body => body.data.fracturePiece === 'seam').length, 1);
  assert.ok(Math.abs(wrecks.reduce((sum, body) => sum + body.physicsBody.mass, 0) - t.medium.mass) < 1e-8);
  let px = 0, pz = 0;
  for (const body of wrecks) {
    assert.equal(body.mass, body.physicsBody.mass);
    for (const j of consumePhysicsCommand(body)?.impulses || []) { px += j.x; pz += j.z; }
  }
  assert.ok(Math.hypot(px, pz) < 1e-8, 'plate and wreck take opposite kicks');
  t.sim.dispose();
});

test('a near-pilot fracture clears the immediate native sweep without changing the split', async () => {
  const makeSplit = (pilotPos, blocker = false) => {
    const sim = createSimulation({ seed: SEED, systems: [] });
    const { state } = sim;
    const pilot = sim.spawn({ ...shipSpec({ defId: 'ship_hornet', pos: pilotPos, radius: 16, mass: 20,
      vel: { x: -180, z: 0 } }), isPlayer: true });
    state.playerId = pilot.id;
    state.rng = () => 0.9;
    if (blocker) sim.spawn({ type: 'station', pos: { x: 0, z: 0 }, radius: 120, collides: true });
    const split = spawnFracturePieces(sim, { tick: 10, pos: { x: 0, z: 0 },
      radius: 12, mass: 16, vel: { x: 0, z: 0 }, angVel: 0.35 });
    return { sim, pilot, split };
  };
  const far = makeSplit({ x: 400, z: 400 });
  const [seam, remainder] = far.split.pieces;
  const approach = { x: seam.pos.x + 24, z: seam.pos.z };
  const near = makeSplit(approach);
  const blocked = makeSplit(approach, true);
  const native = await createSg02DynamicBodyOwner({ publishTelemetry: false, fixedDt: 1 / 60 });
  try {
    assert.equal(far.split.seam.id, 'light_starboard_spar');
    assert.equal(near.split.seam.id, far.split.seam.id);
    assert.equal(near.split.pieces.length, 2);
    const [nearSeam, nearRemainder] = near.split.pieces;
    assert.ok(Math.abs(nearSeam.pos.x - nearRemainder.pos.x - (seam.pos.x - remainder.pos.x)) < 1e-9);
    assert.ok(Math.abs(nearSeam.pos.z - nearRemainder.pos.z - (seam.pos.z - remainder.pos.z)) < 1e-9);

    native.syncFromEntities([near.pilot, ...near.split.pieces]);
    for (let tick = 1; tick <= 4; tick++) {
      native.step(1 / 60, tick);
      assert.ok(native.drainContactImpacts().every(hit => ![hit.aId, hit.bId].includes(near.pilot.id)),
        'a newly split piece does not kick the advancing pilot');
    }
    assert.equal(blocked.split, null, 'a blocked pair leaves mining its ordinary single-wreck fallback');
    assert.equal(liveWrecks(blocked.sim.state).length, 0, 'the pair is admitted atomically');
    for (const [i, part] of near.split.pieces.entries()) {
      const baseline = far.split.pieces[i];
      assert.equal(part.mass, baseline.mass);
      assert.equal(part.data.fracturePiece, baseline.data.fracturePiece);
      assert.equal(part.collides, true);
    }
  } finally {
    native.dispose();
    for (const fixture of [far, near, blocked]) fixture.sim.dispose();
  }
});
