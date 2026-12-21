// T08 (LIFE-27): reply vitals were built in two read passes over the same
// populated entities during one synchronous append — syncVitalShadow scanned
// every field for change detection, then entityVitalsOf/writeColdVitals
// re-read the same fields (and re-derived the same cold values) to encode
// changed rows. The ceres stage then rescanned the built rows for its
// id -> row-index membership map. Fusion: sync captures each row's wire
// values in the same single read that updates the shadow, the encoder
// builds fields from that capture (identical omissions and key order), and
// collection fills the append's membership index at push time for ceres.
// Live route: projectSimulationTurn's vitals append, driven through the exact
// exported builders it calls in order (collectEntityVitals / scheduled
// collect / ceres append), sharing one vitalShadow across consecutive
// full and scheduled ("lean") collects as the host does.
//
// Before counts, traced on the (a) fixture (laneSimulationService pre-fusion):
//   Changed row A (counted `hull` getter): sync reads e.hull x1 (tuple line);
//     encode reads e.hull x2 more (`if (e.hull !== undefined)` condition plus
//     `fields.hull = e.hull`). Before = 3 reads per changed collect; unchanged
//     rows encode-skip, so before = 1. After: sync reads e.hull once into the
//     capture and the encoder reads the capture: 1 in both phases.
//   Changed specialist row B (counted data.lootTableId getter): sync gate
//     reads it x1 and swarmSpecialistFrameValue reads it x1 (kind argument);
//     encode gate + encode-time derivation read x2 more. Before = 4 per
//     changed collect, 2 when unchanged (sync only). After = sync's 2 only.
//   Ceres membership: append scanned vitals[i][0] xN (N rows) before encoding.
//     After: collection filled the index at push time, so the fused append
//     reads row[0] x0; the legacy no-index fallback still scans (xN, parity).
// Fail-before pins: (a)/(b) changed-phase hull/loot increments (3->1, 4->2),
// (a)/(c) indexMap sizes (0->3 / 0->2: the extra argument is ignored by the
// pre-fusion collectors), (c) fused ceres row[0] reads (2->0). Every JSON /
// deep-equal parity pin below passes before and after: published fields and
// key order are unchanged, unchanged-row cost is identical, retirement and
// same-id-birth generation identity is preserved, and a delayed reader's
// earlier rows keep their bytes/content after later appends. The fused
// capture is collect-scoped scratch: it is never stored in the shadow
// record or published row (fields hold captured values; the ruckus pose is
// cloned as encode built it fresh before).
import test from 'node:test';
import assert from 'node:assert/strict';
import { createBus } from '../src/core/eventBus.js';
import {
  collectEntityVitals,
  createCeresReceiptProjection,
  createScheduledVitalProjection,
} from '../src/runtime/laneSimulationService.js';

function ship(id, generation, { hull = 50, data = {}, countedHull = null } = {}) {
  const e = {
    id, type: 'ship', occupantGeneration: generation,
    hullMax: 100, shield: 0, shieldMax: 10, cap: 5, capMax: 20,
    fuel: 10, fuelMax: 40, heat: 0, heatMax: 100,
    rot: 0, bank: 0, pitch: 0, angVel: 0, radius: 5, mass: 10, team: 1,
    collides: true, alive: true, isPlayer: false, physicsSleeping: false,
    vel: { x: 1, z: 2 }, boost: { energy: 3, max: 6 },
    physicsBody: { dynamic: true, mass: 10 },
    data,
  };
  if (countedHull) {
    let backing = hull;
    Object.defineProperty(e, 'hull', {
      enumerable: true,
      get() { countedHull.hull++; return backing; },
      set(v) { backing = v; },
    });
  } else {
    e.hull = hull;
  }
  return e;
}

function countedLootData(counts, initial = 'warden_escort') {
  const data = {};
  let backing = initial;
  Object.defineProperty(data, 'lootTableId', {
    enumerable: true,
    get() { counts.loot++; return backing; },
    set(v) { backing = v; },
  });
  return data;
}

function stateOf(list, playerId = 999) {
  return {
    entityList: [...list],
    entities: new Map(list.map((e) => [e.id, e])),
    playerId, tick: 10, simTime: 10 / 60,
  };
}

const rowJson = (hull) => `{"hull":${hull},"hullMax":100,"shield":0,"shieldMax":10,"cap":5,"capMax":20,"fuel":10,"fuelMax":40,"heat":0,"heatMax":100,"rot":0,"bank":0,"pitch":0,"angVel":0,"radius":5,"mass":10,"team":1,"collides":true,"alive":true,"isPlayer":false,"physicsSleeping":false,"remoteEngineThrottle":null,"vx":1,"vz":2,"boostEnergy":3,"boostMax":6,"fixedBody":false,"bodyMassT":0}`;
// Player-row shape (entity id === state.playerId), derived from the pre-fusion
// encode: remoteEngineThrottleOf returns undefined for the local player
// (isPlayer or id match), so entityVitalsOf omits the key entirely; and
// externalShoveValue returns null (not VITAL_SHADOW_MISSING) for the player
// when there is no external hit, so writeColdVitals emits an explicit
// "externalShoveReceipt":null before fixedBody. Non-player rows invert both:
// "remoteEngineThrottle":null present, externalShoveReceipt omitted (rowJson).
const playerRowJson = (hull) => `{"hull":${hull},"hullMax":100,"shield":0,"shieldMax":10,"cap":5,"capMax":20,"fuel":10,"fuelMax":40,"heat":0,"heatMax":100,"rot":0,"bank":0,"pitch":0,"angVel":0,"radius":5,"mass":10,"team":1,"collides":true,"alive":true,"isPlayer":false,"physicsSleeping":false,"vx":1,"vz":2,"boostEnergy":3,"boostMax":6,"externalShoveReceipt":null,"fixedBody":false,"bodyMassT":0}`;

test('(a) full collect fuses diff+encode reads and fills the ceres index; bytes parity; unchanged cost parity; delayed rows intact', () => {
  const counts = { hull: 0, loot: 0 };
  const a = ship(11, 1, { hull: 90, countedHull: counts });
  const b = ship(12, 1, { hull: 50, data: countedLootData(counts) });
  const c = ship(13, 1, { hull: 33 });
  const state = stateOf([a, b, c]);
  const shadow = new Map();
  const seen = new Set();

  // Phase 1: every row is new (changed), so encode runs for each row.
  counts.hull = 0; counts.loot = 0;
  const idx1 = new Map();
  const rows1 = collectEntityVitals(state, shadow, seen, true, idx1);
  assert.deepEqual(rows1.map((r) => r[0]), [11, 12, 13], 'parity: full collect emits every new row in roster order');
  assert.equal(JSON.stringify(rows1[0][1]), rowJson(90), 'parity: published fields and key order byte-identical');
  assert.equal(rows1[1][1].hull, 50, 'parity: specialist row carries its hull');
  assert.equal(rows1[1][1].swarmSpecialistFrame, null, 'parity: specialist frame key present as before (loot kind warden, no specialist view)');
  assert.equal(counts.hull, 1, 'fused: changed row reads hull once (before: sync x1 + encode x2 = 3)');
  assert.equal(counts.loot, 2, 'fused: changed specialist reads lootTableId in sync only (before: sync x2 + encode x2 = 4)');
  assert.equal(idx1.size, 3, 'fused: collection filled the membership index at push time (before: argument ignored, size 0)');
  assert.deepEqual([idx1.get(11), idx1.get(12), idx1.get(13)], [0, 1, 2], 'index names each row position for the ceres stage');
  const snapshot1 = JSON.stringify(rows1);

  // Phase 2: nothing changed; encode is skipped on both codes.
  counts.hull = 0; counts.loot = 0;
  const rows2 = collectEntityVitals(state, shadow, seen, true, new Map());
  assert.deepEqual(rows2, [], 'parity: unchanged roster publishes no rows');
  assert.equal(counts.hull, 1, 'parity pin: unchanged row cost is the sync read alone, fused or not');
  assert.equal(counts.loot, 2, 'parity pin: unchanged specialist cost is sync gate+derive, fused or not');

  // Phase 3: one hull change; only that row encodes.
  a.hull = 95;
  counts.hull = 0; counts.loot = 0;
  const rows3 = collectEntityVitals(state, shadow, seen, true, new Map());
  assert.deepEqual(rows3.map((r) => r[0]), [11], 'parity: only the changed row publishes');
  assert.equal(JSON.stringify(rows3[0][1]), rowJson(95), 'parity: changed row bytes identical with the new hull');
  assert.equal(counts.hull, 1, 'fused: re-encoded row reads hull once (before: 3)');
  assert.equal(counts.loot, 2, 'parity: untouched specialist still pays sync only');

  // Delayed reader + scratch lifetime: earlier published rows and the first
  // append's index are untouched by later collects (the fused capture and
  // index are per-append scratch; published fields are per-row objects).
  assert.equal(JSON.stringify(rows1), snapshot1, 'delayed reader: reply 1 bytes unchanged after replies 2 and 3 built');
  rows3[0][1].hull = 999;
  assert.equal(rows1[0][1].hull, 90, 'mutating a later reply cannot alias an earlier reply row');
  assert.equal(idx1.size, 3, 'first append index survives later appends (each append owns its map)');
  assert.equal(idx1.get(11), 0);
});

test('(b) consecutive full then scheduled collects share one shadow; scheduled encode is fused too', () => {
  const counts = { hull: 0 };
  const player = ship(21, 1, { hull: 70, countedHull: counts });
  const other = ship(22, 1, { hull: 44 });
  const state = stateOf([player, other], 21);
  const shadow = new Map();
  const scheduled = createScheduledVitalProjection(state, createBus(), shadow, () => true);
  try {
    counts.hull = 0;
    const full = collectEntityVitals(state, shadow, new Set(), true);
    assert.deepEqual(full.map((r) => r[0]), [21, 22], 'parity: full collect publishes both new rows');
    assert.equal(JSON.stringify(full[0][1]), playerRowJson(70), 'parity: full row bytes identical');
    assert.equal(counts.hull, 1, 'fused: full-path changed row reads hull once (before: 3)');

    player.hull = 71;
    counts.hull = 0;
    const lean = scheduled.collect();
    assert.deepEqual(lean.map((r) => r[0]), [21], 'parity: scheduled collect publishes the changed player row');
    assert.equal(JSON.stringify(lean[0][1]), playerRowJson(71), 'parity: scheduled (lean) row bytes identical to the full-path encoding');
    assert.equal(counts.hull, 1, 'fused: scheduled-path changed row reads hull once (before: 3)');

    assert.deepEqual(collectEntityVitals(state, shadow, new Set(), true), [],
      'next full collect sees the scheduled append already synced the shadow (one owner, no re-emission)');
  } finally {
    scheduled.dispose();
  }
});

test('(c) ceres append consumes the fused index without rescanning rows; legacy fallback unchanged', () => {
  const w = ship(31, 4, { hull: 10, data: { ceresWorkfleetRole: 't08_unknown_role' } });
  const a = ship(32, 1, { hull: 60 });
  const state = stateOf([w, a]);
  const shadow = new Map();
  const ceres = createCeresReceiptProjection(state, createBus(), () => null);
  try {
    const idx = new Map();
    const built = collectEntityVitals(state, shadow, new Set(), true, idx);
    assert.equal(idx.size, 2, 'fused: collection built the ceres membership index (unknown-role entity still a member row)');
    const reads = { zero: 0 };
    const counted = built.map((row) => new Proxy(row, {
      get(target, key, receiver) {
        if (key === '0') reads.zero++;
        return Reflect.get(target, key, receiver);
      },
    }));
    const beforeAppend = JSON.stringify(built);
    reads.zero = 0;
    ceres.append(counted, 0, false, idx);
    assert.equal(reads.zero, 0, 'fused: ceres append reads no row[0] when the index is supplied (before: scanned x2)');
    assert.equal(counted.length, 2, 'unknown role writes no rows either way');
    assert.equal(JSON.stringify(built), beforeAppend, 'parity: no-role append leaves published rows byte-identical');

    reads.zero = 0;
    ceres.append(counted, 0, false);
    assert.equal(reads.zero, 2, 'parity pin: legacy direct callers keep the membership scan (one row[0] read per row)');
  } finally {
    ceres.dispose();
  }
});

test('(d) rollback: retired roster rows vanish with their shadow; stale dirty scheduled rows excluded', () => {
  // Full-collect rollback: entity leaves the roster entirely.
  const a = ship(41, 1, { hull: 10 });
  const b = ship(42, 1, { hull: 20 });
  const c = ship(43, 1, { hull: 30 });
  const state = stateOf([a, b, c]);
  const shadow = new Map();
  const first = collectEntityVitals(state, shadow, new Set(), true);
  assert.deepEqual(first.map((r) => r[0]), [41, 42, 43]);
  const firstJson = JSON.stringify(first);
  state.entityList = [a, c];
  state.entities.delete(42);
  assert.deepEqual(collectEntityVitals(state, shadow, new Set(), true), [],
    'rolled-back roster publishes only surviving rows (none changed here)');
  assert.equal(shadow.has(42), false, 'retired shadow entry is cleaned in the same collect');
  assert.equal(JSON.stringify(first), firstJson, 'delayed reader: the pre-rollback reply keeps its bytes');

  // Scheduled rollback: a dirty-marked life is replaced before the reply;
  // the stale-generation dirty entry must not publish.
  const p = ship(51, 1, { hull: 15 });
  const victim = ship(52, 1, { hull: 25 });
  const sState = stateOf([p, victim], 51);
  const bus = createBus();
  const sShadow = new Map();
  const scheduled = createScheduledVitalProjection(sState, bus, sShadow, () => true);
  try {
    bus.emit('combat:damage', { targetId: 52 });
    const reborn = ship(52, 2, { hull: 5 });
    sState.entities.set(52, reborn);
    sState.entityList = [p, reborn];
    const rows = scheduled.collect();
    assert.deepEqual(rows.map((r) => r[0]), [51],
      'stale dirty entry rolls back: only the live player row publishes, the replaced life emits nothing');
    assert.equal(sState.entities.get(52).occupantGeneration, 2, 'state holds the new life; the projection simply never observed it');
  } finally {
    scheduled.dispose();
  }
});

test('(e) retired entity plus same-id birth: new generation publishes, retired fields do not donate', () => {
  const gen1 = ship(61, 1, { hull: 90, data: { lootTableId: 'warden_escort' } });
  const state = stateOf([gen1]);
  const shadow = new Map();
  const first = collectEntityVitals(state, shadow, new Set(), true);
  assert.equal(first[0][1].hull, 90);
  assert.equal(first[0][1].swarmSpecialistFrame, null, 'gen1 carries its (null) specialist frame');

  const gen2 = ship(61, 2, { hull: 17 });
  state.entityList = [gen2];
  state.entities.set(61, gen2);
  const second = collectEntityVitals(state, shadow, new Set(), true);
  assert.deepEqual(second.map((r) => r[0]), [61], 'same-id birth publishes as a new row');
  assert.equal(second[0][1].hull, 17, 'gen2 hull publishes, held gen1 hull cannot donate');
  assert.equal('swarmSpecialistFrame' in second[0][1], false, 'retired specialist frame does not carry into the new life');
  assert.equal(shadow.get(61).generation, 2, 'shadow identity moves to the new generation');

  // Same-life retirement still rides the explicit clear, fused encoders included.
  gen2.data.lootTableId = 'warden_escort';
  const third = collectEntityVitals(state, shadow, new Set(), true);
  assert.equal(third[0][1].swarmSpecialistFrame, null, 'specialist frame appears when the loot identity arrives');
  delete gen2.data.lootTableId;
  const fourth = collectEntityVitals(state, shadow, new Set(), true);
  assert.equal(fourth[0][1].swarmSpecialistFrame, null, 'parity: same-life specialist retirement rides the explicit null clear');
  assert.equal('swarmSpecialistFrame' in fourth[0][1], true, 'the clear is a present key, not an omission');
});

test('Ceres tracks only live members and forgets their row positions between worker replies', () => {
  const fighter = ship(41, 1);
  const member = ship(42, 1, { data: { ceresWorkfleetRole: 'breaker' } });
  const state = stateOf([fighter]);
  const bus = createBus();
  const projection = createCeresReceiptProjection(state, bus);
  try {
    assert.equal(projection.beginIndex(), null, 'no per-reply index outside the fleet');
    state.entities.set(member.id, member);
    state.entityList.push(member);
    bus.emit('entity:spawned', { entity: member });
    const index = projection.beginIndex();
    const rows = collectEntityVitals(state, new Map(), new Set(), true, index);
    assert.equal(index.get(fighter.id), undefined);
    assert.equal(index.get(member.id), rows.findIndex(([id]) => id === member.id));
    index.set(member.id, 7);
    assert.equal(index.get(member.id), 7, 'fused collection keeps the last row for an id');
    assert.equal(projection.beginIndex().get(member.id), undefined);
    bus.emit('entity:destroyed', { entity: member, id: member.id });
    assert.equal(projection.beginIndex(), null);
  } finally { projection.dispose(); }
});
