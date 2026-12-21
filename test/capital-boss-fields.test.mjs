// FND-SIM-BOSS-FIELDS — a beat's `field` pulls/pushes the room, and a thrown body
// can knock the boss itself. Drives the generic owner (capitalBossFields) directly:
// per tick the step queues physics impulses, and this harness plays the physics
// owner — consuming each command and applying dv = impulse / mass — exactly as the
// live physics system does. No shipped score carries `field`/`knock` yet, so the
// records here carry the resolved spec inline (the same shape runCommand's start
// record resolves to through the catalog lookup).
import assert from 'node:assert/strict';
import test from 'node:test';

import {
  enterCapitalBossAct, onCapitalBossKnock, startCapitalBossField, stepCapitalBossField,
} from '../src/combat/capitalBossFields.js';
import { restoreCapitalBossFight } from '../src/combat/capitalBossScore.js';
import { stampAssistChain } from '../src/combat/impulseKernel.js';
import { consumePhysicsCommand } from '../src/core/physicsAuthority.js';
import { CAPITAL_BOSS_ENCOUNTER_ID } from '../src/data/encounters/capital-boss.js';

const PULL_BEAT = Object.freeze({
  id: 'test_pull',
  field: Object.freeze({
    kind: 'pull', shape: 'cone', halfAngle: 0.52, radius: 420, accel: 160,
    pilotScale: 0.25, maxMass: 120, ticks: 150, toward: 'mouth', mouthAhead: 58,
  }),
});
const KNOCK_ACT = Object.freeze({ id: 'test_late', knock: Object.freeze({ minSpeed: 100, dv: 40, ticks: 90 }) });

function makeBody(over = {}) {
  return {
    id: over.id ?? 1, type: 'asteroid', alive: true,
    pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, mass: 40, rot: 0, radius: 10,
    hull: 100, hullMax: 100, team: 1, ...over,
  };
}

function makeWorld(extras) {
  const player = makeBody({ id: 9001, type: 'ship', team: 0, mass: 24, pos: { x: 200, z: 0 } });
  const boss = makeBody({ id: 9002, type: 'ship', team: 1, mass: 300, pos: { x: 0, z: 0 }, rot: 0 });
  const bodies = [player, boss, ...extras];
  const state = {
    tick: 0, simTime: 0, playerId: player.id,
    player: {
      id: player.id, tether: { active: false, targetId: null },
      masslineImpacts: { tracking: false, slung: false, massId: null },
    },
    entities: new Map(bodies.map((b) => [b.id, b])),
    entityList: bodies,
  };
  return { state, player, boss };
}

function makeRecord(boss, player, over = {}) {
  return {
    version: 2, encounterId: CAPITAL_BOSS_ENCOUNTER_ID, fightId: 'field-test-fight',
    bossId: boss.id, targetId: player.id, mirror: 1, lastTick: -1, clock: 0,
    started: true, suspended: false, terminal: null, actIndex: 0, phase: 'act',
    actStartedAt: 0, nextAt: 0, sequence: 0, castOrdinal: 0, cast: null, recovery: null,
    disarmedSpoken: false, plates: [], wings: {}, lastVoiceAt: -1000000,
    lastOrderSignature: null, lastWingGate: null,
    telemetry: { casts: 0, cancelled: 0, hits: 0, actsSeen: [], actsSkipped: [], suspensions: 0 },
    ...over,
  };
}

// The physics owner's turn: consume queued commands, apply dv, integrate one tick.
function drainMove(bodies) {
  for (const body of bodies) {
    const command = consumePhysicsCommand(body);
    if (!command) continue;
    for (const imp of command.impulses) {
      body.vel.x += imp.x / body.mass;
      body.vel.z += imp.z / body.mass;
    }
  }
  for (const body of bodies) {
    body.pos.x += (body.vel.x || 0) / 60;
    body.pos.z += (body.vel.z || 0) / 60;
  }
}

test('pull cone drags a light rock to the mouth, spares the cone edge and the heavy rock, eases the pilot, and stops at tick 150', () => {
  const rockIn = makeBody({ id: 101, pos: { x: 200, z: 0 } });
  const rockOut = makeBody({ id: 102, pos: { x: 0, z: 200 } });
  const rockHeavy = makeBody({ id: 103, mass: 200, pos: { x: 210, z: 10 } });
  const { state, player, boss } = makeWorld([rockIn, rockOut, rockHeavy]);
  const record = makeRecord(boss, player);
  assert.equal(startCapitalBossField(record, PULL_BEAT, 0), true, 'the beat opens its field');
  assert.equal(record.field.until, 150);

  const step = (tick) => {
    record.clock = tick;
    state.tick = tick;
    state.simTime = tick / 60;
    stepCapitalBossField(record, boss, state);
    drainMove([rockIn, rockOut, rockHeavy, player]);
  };

  for (let t = 0; t < 30; t++) step(t);

  // 30 ticks at 160 WU/s^2 toward the mouth at (58, 0): dv = 80, closing on it.
  assert.ok(Math.abs(rockIn.vel.x + 80) < 1e-6, `rock gains pull dv (got ${rockIn.vel.x})`);
  assert.ok(rockIn.pos.x < 200 && rockIn.pos.x > 58, `rock closes on the mouth (got x=${rockIn.pos.x})`);
  assert.equal(rockIn.vel.z, 0, 'on-axis rock keeps no sideways drift');
  // Outside the cone (bearing 90 deg > 0.52 rad) and over maxMass: untouched.
  assert.equal(rockOut.vel.x, 0);
  assert.equal(rockOut.vel.z, 0);
  assert.deepEqual(rockOut.pos, { x: 0, z: 200 });
  assert.equal(rockHeavy.vel.x, 0, 'a 200 t rock over maxMass is left alone');
  assert.equal(rockHeavy.vel.z, 0);
  assert.deepEqual(rockHeavy.pos, { x: 210, z: 10 });
  // The pilot feels the same field at pilotScale 0.25 of the rock's rate.
  assert.ok(Math.abs(player.vel.x / rockIn.vel.x - 0.25) < 1e-6,
    `pilot pulled at a quarter rate (got ${player.vel.x} vs rock ${rockIn.vel.x})`);

  // Runs while clock < until, then the record drops the field and pushes stop.
  for (let t = 30; t < 150; t++) step(t);
  assert.ok(record.field, 'field still live before its last tick');
  const velAtEnd = { x: rockIn.vel.x, z: rockIn.vel.z };
  step(150);
  assert.equal(record.field, undefined, 'field record deleted at expiry');
  assert.deepEqual({ x: rockIn.vel.x, z: rockIn.vel.z }, velAtEnd, 'no impulse after expiry');
  step(151);
  assert.deepEqual({ x: rockIn.vel.x, z: rockIn.vel.z }, velAtEnd, 'field stays stopped');
});

test('push ring shoves a rock outside the inner radius and leaves the near one alone', () => {
  const far = makeBody({ id: 201, pos: { x: 200, z: 0 } });
  const near = makeBody({ id: 202, pos: { x: 50, z: 0 } });
  const { state, player, boss } = makeWorld([far, near]);
  const record = makeRecord(boss, player);
  startCapitalBossField(record, {
    id: 'test_ring',
    field: { kind: 'push', shape: 'ring', inner: 74, radius: 310, accel: 120, maxMass: 1000, toward: 'boss', ticks: 90 },
  }, 0);

  for (let t = 0; t < 12; t++) {
    record.clock = t;
    state.tick = t;
    state.simTime = t / 60;
    stepCapitalBossField(record, boss, state);
    drainMove([far, near]);
  }

  assert.ok(far.vel.x > 0, `far rock shoved outward (got ${far.vel.x})`);
  assert.ok(far.pos.x > 200, 'far rock travels away from the boss');
  assert.equal(near.vel.x, 0, 'rock inside inner 74 is untouched');
  assert.equal(near.vel.z, 0);
  assert.deepEqual(near.pos, { x: 50, z: 0 });
});

test('a thrown strike at 140 WU/s knocks the boss to dv; a slow or unthrown strike does not', () => {
  const thrown = makeBody({ id: 301, pos: { x: -100, z: 0 }, vel: { x: 140, z: 0 } });
  const { state, player, boss } = makeWorld([thrown]);
  const record = makeRecord(boss, player);
  enterCapitalBossAct(record, KNOCK_ACT);
  stampAssistChain(thrown, {
    rootActorId: player.id, rootVerb: 'tether_throw', startedTick: 0, startedAt: 0,
  });

  const armed = onCapitalBossKnock(record, boss, thrown, {
    aId: boss.id, bId: thrown.id, preSolveClosingSpeed: 140, tick: 0, backend: 'custom',
  }, state);
  assert.equal(armed, true, '140 WU/s thrown impact arms the knock');
  assert.ok(record.knock, 'knock record armed');
  assert.ok(Math.abs(record.knock.dirX - 1) < 1e-9 && Math.abs(record.knock.dirZ) < 1e-9,
    'knock follows the thrown body velocity');

  for (let t = 0; t < 6; t++) {
    record.clock = t;
    state.tick = t;
    state.simTime = t / 60;
    stepCapitalBossField(record, boss, state);
    drainMove([boss]);
  }
  assert.ok(Math.abs(boss.vel.x - 40) < 1e-6, `boss carried to dv=40 (got ${boss.vel.x})`);
  assert.ok(boss.pos.x > 0, 'boss moves across the floor');

  // A newer strike replaces the knock direction.
  const side = makeBody({ id: 302, pos: { x: 0, z: -100 }, vel: { x: 0, z: 140 } });
  state.entities.set(side.id, side);
  state.entityList.push(side);
  stampAssistChain(side, {
    rootActorId: player.id, rootVerb: 'tether_throw', startedTick: 6, startedAt: 6 / 60,
  });
  state.tick = 6;
  state.simTime = 6 / 60;
  const rearmed = onCapitalBossKnock(record, boss, side, {
    aId: side.id, bId: boss.id, preSolveClosingSpeed: 140, tick: 6, backend: 'custom',
  }, state);
  assert.equal(rearmed, true);
  assert.ok(Math.abs(record.knock.dirZ - 1) < 1e-9, 'newer knock replaces the older');

  // Slow strike: below minSpeed, nothing arms and the boss stays put.
  const slow = makeBody({ id: 303, pos: { x: -100, z: 0 }, vel: { x: 60, z: 0 } });
  const w2 = makeWorld([slow]);
  const record2 = makeRecord(w2.boss, w2.player);
  enterCapitalBossAct(record2, KNOCK_ACT);
  stampAssistChain(slow, {
    rootActorId: w2.player.id, rootVerb: 'tether_throw', startedTick: 0, startedAt: 0,
  });
  const slowArmed = onCapitalBossKnock(record2, w2.boss, slow, {
    aId: w2.boss.id, bId: slow.id, preSolveClosingSpeed: 60, tick: 0, backend: 'custom',
  }, w2.state);
  assert.equal(slowArmed, false, '60 WU/s strike is under minSpeed');
  assert.equal(record2.knock, undefined);
  stepCapitalBossField(record2, w2.boss, w2.state);
  drainMove([w2.boss]);
  assert.equal(w2.boss.vel.x, 0, 'boss unmoved by the slow strike');

  // Fast but never thrown by the pilot: no assist chain, no knock.
  const loose = makeBody({ id: 304, pos: { x: -100, z: 0 }, vel: { x: 140, z: 0 } });
  const w3 = makeWorld([loose]);
  const record3 = makeRecord(w3.boss, w3.player);
  enterCapitalBossAct(record3, KNOCK_ACT);
  const looseArmed = onCapitalBossKnock(record3, w3.boss, loose, {
    aId: w3.boss.id, bId: loose.id, preSolveClosingSpeed: 140, tick: 0, backend: 'custom',
  }, w3.state);
  assert.equal(looseArmed, false, 'an unthrown fast rock does not knock the boss');
  assert.equal(record3.knock, undefined);
});

test('an act without knock disarms the old one; a finished fight drops field and knock', () => {
  const { player, boss } = makeWorld([]);
  const record = makeRecord(boss, player);
  startCapitalBossField(record, PULL_BEAT, 0);
  enterCapitalBossAct(record, KNOCK_ACT);
  record.knock = { dirX: 1, dirZ: 0, until: 90, dv: 40 };
  enterCapitalBossAct(record, { id: 'plain_act' });
  assert.equal(record.field, undefined, 'the old act\'s field ends');
  assert.equal(record.knock, undefined, 'the old act\'s knock ends');
  assert.equal(record.knockSpec, undefined, 'an act with no knock cannot be knocked');
  startCapitalBossField(record, PULL_BEAT, 0);
  enterCapitalBossAct(record, KNOCK_ACT);
  record.terminal = { reason: 'boss_killed' };
  stepCapitalBossField(record, null, null);
  assert.equal(record.field, undefined);
  assert.equal(record.knockSpec, undefined);
});

test('a record carrying a live field (and knock) survives restoreCapitalBossFight', () => {
  const { player, boss } = makeWorld([]);
  const record = makeRecord(boss, player);
  startCapitalBossField(record, PULL_BEAT, 0);
  enterCapitalBossAct(record, KNOCK_ACT);
  record.knock = { dirX: 1, dirZ: 0, until: 90, dv: 40 };
  const restored = restoreCapitalBossFight(record);
  assert.deepEqual(restored.field, record.field, 'field survives the save copy');
  assert.deepEqual(restored.knockSpec, record.knockSpec, 'act knock spec survives the save copy');
  assert.deepEqual(restored.knock, record.knock, 'knock survives the save copy');
});
