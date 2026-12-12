// fh2-engine-sim-16: the doctrine brain is a plain function. The AI core calls stepCombatDoctrine
// per row (job 17) while the stack still goes through CombatDoctrineRuntime; both must take the
// same path. These frames drive the class and the function from identical prior state and require
// the same record (the step's contract) and a snapshot that carries the same phase.
import test from 'node:test';
import assert from 'node:assert/strict';

import { ContactKind } from '../src/ai/contracts.js';
import {
  CombatDoctrineId,
  CombatDoctrineRuntime,
  stepCombatDoctrine,
} from '../src/ai/combatDoctrine.js';

const DOCTRINES = Object.values(CombatDoctrineId);
const TARGET_IDS = [3, 7, 11, 19];
const WARD_ID = 41;
const ENTITY_ID = 'hull_1';
const FRAMES = 300;

// snapshot() writes the maneuver view onto the record after the step. Those fields are not part of
// the step's contract, so a pure record is compared without them.
const SNAPSHOT_ONLY_FIELDS = [
  'preferredRange', 'turretEdge', 'openingOpen', 'openingCue', 'openingTransitionId', 'fireWindow',
  '_cachePosX', '_cachePosZ', '_cacheRot', '_cachePhase', '_cacheAim', '_cachedAttackLine',
];

function withoutSnapshotFields(record) {
  if (!record) return record;
  const copy = structuredClone(record);
  for (const key of SNAPSHOT_ONLY_FIELDS) delete copy[key];
  return copy;
}

// Seeded generator: no Math.random, so every run walks the same 300 frames.
function mulberry32(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const pick = (rand, list) => list[Math.min(list.length - 1, Math.floor(rand() * list.length))];
const num = (rand, lo, hi) => lo + rand() * (hi - lo);
const chance = (rand, p) => rand() < p;
const point = (rand) => ({ x: num(rand, -900, 900), z: num(rand, -900, 900) });

function makeFrame(rand, tick, index) {
  const doctrineId = pick(rand, DOCTRINES);
  const roe = chance(rand, 0.2) ? 'lawful_wanted_only' : 'weapons_free';
  // Ineligible activity kinds appear too: those frames must drop the record on both paths.
  const activityKind = roe === 'lawful_wanted_only'
    ? pick(rand, ['patrol_route', 'scan_approach', 'attack_run'])
    : pick(rand, ['attack_run', 'reposition', 'screen', 'idle']);

  const contacts = [];
  const hostileCount = Math.floor(num(rand, 0, 4));
  for (let i = 0; i < hostileCount; i += 1) {
    contacts.push({
      kind: ContactKind.SHIP,
      id: TARGET_IDS[i % TARGET_IDS.length],
      hostile: true,
      alive: chance(rand, 0.9),
      valid: chance(rand, 0.92),
      visible: chance(rand, 0.9),
      confidence: num(rand, 0.35, 1),
      pos: point(rand),
      vel: { x: num(rand, -160, 160), z: num(rand, -160, 160) },
      team: 2,
      threat: num(rand, 0, 1),
      mobilityBand: pick(rand, ['low', 'medium', 'high']),
      operationalMassBand: pick(rand, ['light', 'medium', 'heavy', 'capital']),
      cargoBand: pick(rand, ['empty', 'light', 'valuable', 'rich']),
      tetherabilityBand: pick(rand, ['poor', 'good', 'excellent']),
      disabled: chance(rand, 0.15),
    });
  }
  if (chance(rand, 0.5)) {
    contacts.push({
      kind: ContactKind.SHIP, id: WARD_ID, hostile: false, alive: true, valid: true,
      visible: true, confidence: 1, pos: point(rand), team: 1,
      cargoBand: pick(rand, ['empty', 'light', 'valuable', 'rich']),
    });
  }
  if (chance(rand, 0.3)) {
    contacts.push({
      kind: ContactKind.TETHER, id: `line_${index}`, attachmentId: `line_${index}`,
      ownerId: ENTITY_ID, targetId: pick(rand, TARGET_IDS), alive: true, valid: true,
      visible: true, pos: point(rand), tags: [],
    });
  }

  const self = {
    id: ENTITY_ID,
    team: 1,
    pos: point(rand),
    rot: num(rand, -Math.PI, Math.PI),
    vel: { x: num(rand, -180, 180), z: num(rand, -180, 180) },
    radius: num(rand, 8, 90),
    hullFraction: num(rand, 0.05, 1),
    heatFraction: num(rand, 0, 1),
    roe,
    activity: {
      kind: activityKind,
      reason: chance(rand, 0.15) ? `npc_grudge:${pick(rand, TARGET_IDS)}` : 'squad_call',
      targetId: pick(rand, TARGET_IDS),
      startedTick: Math.max(0, tick - Math.floor(num(rand, 0, 150))),
    },
    factionBehavior: chance(rand, 0.5)
      ? { disableThenRun: chance(rand, 0.5), destroyTarget: chance(rand, 0.2) ? false : true }
      : null,
    ramAuthorized: chance(rand, 0.2),
    swarmTellFloor: chance(rand, 0.3),
    swarmHunt: chance(rand, 0.2),
    swarmLastStand: chance(rand, 0.1),
    swarmWardTargetId: chance(rand, 0.25) ? WARD_ID : null,
    swarmSpecialistKind: pick(rand, [null, 'anchor', 'warden', 'jackal']),
    operationalMassBand: pick(rand, ['light', 'medium', 'heavy', 'capital']),
    noFireResponseWindowS: pick(rand, [1, 2, 3]),
    woundedFallbackSpent: chance(rand, 0.2),
    subsystemFractions: { engines: num(rand, 0, 1), weapons: num(rand, 0, 1), hull: num(rand, 0.1, 1) },
    turretPhaseEdges: [Math.floor(num(rand, 0, 3)), Math.floor(num(rand, 0, 3))],
    turretsLost: Math.floor(num(rand, 0, 3)),
    aimProjectileSpeed: num(rand, 0, 420),
    ai: {},
  };

  const directive = chance(rand, 0.5) ? null : {
    objective: { kind: 'focus', targetId: pick(rand, [...TARGET_IDS, null]), reason: 'fixture' },
    formation: {
      breakReason: pick(rand, ['security_response_target', 'wanted_warrant_target', 'fixture']),
    },
  };

  return {
    doctrineId,
    perception: { self, contacts },
    directive,
    disabledNonlethalTargetId: chance(rand, 0.2) ? pick(rand, TARGET_IDS) : undefined,
  };
}

function argsFor(tick, frame) {
  return {
    tick,
    entityId: ENTITY_ID,
    doctrineId: frame.doctrineId,
    perception: frame.perception,
    directive: frame.directive,
    disabledNonlethalTargetId: frame.disabledNonlethalTargetId,
  };
}

test('300 random frames: stepCombatDoctrine and the class produce the same record', () => {
  const seed = 16;
  const rand = mulberry32(0x16b);
  const runtime = new CombatDoctrineRuntime({ seed });
  let tick = 0;
  let chain = null;
  let held = 0;

  for (let i = 0; i < FRAMES; i += 1) {
    tick += Math.floor(num(rand, 1, 40));
    const frame = makeFrame(rand, tick, i);
    const args = argsFor(tick, frame);
    const pre = runtime.byEntity.has(ENTITY_ID) ? structuredClone(runtime.byEntity.get(ENTITY_ID)) : null;

    const snapshotFromClass = runtime.update(args);
    const snapshot = runtime.byEntity.get(ENTITY_ID) || null;
    const pure = stepCombatDoctrine(pre ? structuredClone(pre) : null, { seed, ...args });

    assert.equal(!!pure, !!snapshotFromClass,
      `frame ${i} (${frame.doctrineId}): class and function agree on whether a record is held`);
    assert.deepEqual(withoutSnapshotFields(pure), withoutSnapshotFields(snapshot),
      `frame ${i} (${frame.doctrineId}): the plain function is the class step`);
    if (!pure) assert.equal(runtime.byEntity.has(ENTITY_ID), false,
      `frame ${i}: a dropped record is evicted from the store`);

    if (snapshotFromClass) {
      held += 1;
      assert.equal(snapshotFromClass.phase, pure.phase, `frame ${i}: snapshot phase comes from the function record`);
      assert.equal(snapshotFromClass.cycle, pure.cycle, `frame ${i}: snapshot cycle comes from the function record`);
      assert.equal(snapshotFromClass.targetId, pure.targetId, `frame ${i}: snapshot target comes from the function record`);
      assert.equal(snapshotFromClass.outcome, pure.outcome, `frame ${i}: snapshot outcome comes from the function record`);
    }

    // The function keeps no instance state: equal prior records give equal records.
    const chained = stepCombatDoctrine(chain ? structuredClone(chain) : null, { seed, ...args });
    const again = stepCombatDoctrine(chain ? structuredClone(chain) : null, { seed, ...args });
    assert.deepEqual(again, chained, `frame ${i}: stepCombatDoctrine is deterministic and instance-free`);
    chain = chained;
  }

  assert.ok(held > FRAMES / 2, `the fixture exercises live doctrine frames (held ${held}/${FRAMES})`);
});

test('two runtimes driven by the same 300 frames return identical snapshots', () => {
  const seed = 33;
  const a = new CombatDoctrineRuntime({ seed });
  const b = new CombatDoctrineRuntime({ seed });
  const rand = mulberry32(0x16c);
  let tick = 0;

  for (let i = 0; i < FRAMES; i += 1) {
    tick += Math.floor(num(rand, 1, 40));
    const frame = makeFrame(rand, tick, i);
    const args = argsFor(tick, frame);
    assert.deepEqual(b.update(args), a.update(args), `frame ${i}: class output is deterministic`);
    assert.deepEqual(b.inspect(ENTITY_ID), a.inspect(ENTITY_ID), `frame ${i}: stored doctrine view is deterministic`);
  }
});

test('invalid input leaves the stored record alone, exactly as before the split', () => {
  const runtime = new CombatDoctrineRuntime({ seed: 9 });
  const rand = mulberry32(0x16d);
  const frame = makeFrame(rand, 60, 0);
  runtime.update(argsFor(60, frame));
  const before = runtime.inspect(ENTITY_ID);
  assert.ok(before, 'a valid frame stores a record');

  assert.equal(runtime.update({ ...argsFor(61, frame), tick: NaN }), null);
  assert.equal(runtime.update({ ...argsFor(61, frame), doctrineId: 'not_a_doctrine' }), null);
  assert.deepEqual(runtime.inspect(ENTITY_ID), before, 'a bad frame never evicts the record');
});
