// The cold-vital key probe must stay allocation-free on data bags that have moved to dictionary
// storage (a delete on a fast-mode bag), and must still see facts added after the first visit.
// These cases pin the published fields and drain order for the Object.hasOwn probe and Map.forEach.
import test from 'node:test';
import assert from 'node:assert/strict';
import { collectEntityVitals, createRenderVitalEvents, entityVitalsOf } from '../src/runtime/entityVitals.js';
import { LANTERN_WARD_ID } from '../src/data/lanternWardLayout.js';
import { LANTERN_WARD_RECORD_IDS } from '../src/data/lanternWardHardware.js';

function dictionaryBag(data) {
  const bag = { ...data, __dictionaryA: 1, __dictionaryB: 2 };
  delete bag.__dictionaryA;
  return bag;
}

const CASES = [
  ['ship', { machine: { repairing: true } }, 'machineRepairing'],
  ['ship', { swarmSpecialist: { kind: 'tug' } }, 'swarmSpecialistFrame'],
  ['ship', { lootTableId: 'load_tug' }, 'swarmSpecialistFrame'],
  ['ship', { enemyTypeId: 'load_tug' }, 'swarmSpecialistFrame'],
  ['ship', { swarmAffix: 'rider' }, 'swarmRideTell'],
  ['ship', { swarmAffix2: 'rider' }, 'swarmRideTell'],
  ['drone', { ruckusPart: 'body', ruckusPose: { phase: 'sleep', bond: 0, charge: 0, speed: 0, pulseAt: 0, held: false, waiting: false, countdown: 0 } }, 'ruckusVisualPose'],
  ['asteroid', { scanLabel: 'Ore' }, 'dataScanLabel'],
  ['wreck', { scanned: false }, 'dataScanned'],
  ['beacon', { storyPropKind: 'claim_beacon', expireAt: 5 }, 'dataBeaconExpireAt'],
  ['prop', { ecology: {} }, 'ecologyDisguised'],
  ['ship', { nemesis: true }, 'nemesisLivingHullJson'],
  ['ship', { cm: {} }, 'cmEffectT'],
  ['ship', { ai: { fsm: 'attack' } }, 'aiFsm'],
  ['ship', { activityActorSlotId: 'helios_seam_miner' }, 'heliosCuttingActive'],
  ['payload', { ninthMouthRole: 'lamp:0', ninthMouthIdentity: 'lw_ceres_ninth_mouth:lamp:0', worldRecordId: 'lw_ceres_ninth_mouth:lamp:0', ninthMouthLight: true }, 'ninthMouthLightOn'],
  ['ship', { lanternWardId: LANTERN_WARD_ID, lanternWardActor: 'tug', worldRecordId: LANTERN_WARD_RECORD_IDS.tug }, 'lanternWardLife'],
  ['asteroid', { persistenceOwner: 'missionMawWorksite', mawWorksiteVersion: 1, mawSlot: 0, missionStoryTag: 'campaign47a:b3:maw', mawMissionId: 'm1', furnaceMaw: true, materialFragment: false, mawWorksite: {} }, 'mawPresentationRadius'],
  ['asteroid', { persistenceOwner: 'missionMawWorksite', mawWorksiteVersion: 1, mawSlot: 0, missionStoryTag: 'campaign47a:b3:maw', mawMissionId: 'm1', furnaceMaw: true, materialFragment: false }, 'mawPresentationRadius'],
  ['payload', { orchardKind: 'frame' }, 'orchardFramePosePublic'],
  ['payload', { playerJettisonOrigin: true }, 'contractSealsPublic'],
];

test('every cold fact publishes from a dictionary-mode data bag exactly as from a fast bag', () => {
  for (const [type, data, field] of CASES) {
    const extra = field === 'mawPresentationRadius' ? { physicsBody: { radius: 12 } } : {};
    const base = { id: 2, type, occupantGeneration: 7, alive: true, ...extra };
    const fast = entityVitalsOf({ ...base, data: { ...data } }, undefined, { tick: 1 });
    const dict = entityVitalsOf({ ...base, data: dictionaryBag(data) }, undefined, { tick: 1 });
    assert.ok(field in dict, `${type} ${Object.keys(data)} lost ${field} after delete`);
    assert.equal(JSON.stringify(dict), JSON.stringify(fast), `${type} ${field}: dictionary bag bytes differ`);
  }
});

test('facts added after the first visit still publish and unchanged rows stay silent', () => {
  const state = { entities: new Map(), tick: 10, simTime: 0.1, playerId: 99 };
  const entity = { id: 5, type: 'ship', occupantGeneration: 3, alive: true, data: dictionaryBag({ ai: { fsm: 'patrol' } }) };
  state.entities.set(5, entity);
  const vitals = createRenderVitalEvents();
  vitals.visit(state, entity);
  assert.deepEqual(vitals.drain(state), [[5, { aiFsm: 'patrol' }, 3]]);
  vitals.visit(state, entity);
  assert.deepEqual(vitals.drain(state), [], 'unchanged dictionary bag emits nothing');
  entity.data.cm = { effectT: 0 };
  entity.data.scanLabel = 'Ore';
  vitals.visit(state, entity);
  assert.deepEqual(vitals.drain(state), [[5, { aiFsm: 'patrol', cmEffectId: null, cmEffectKind: null,
    cmEffectX: null, cmEffectZ: null, cmEffectT: 0, dataScanLabel: 'Ore' }, 3]]);
});

test('drain keeps insertion order, row shape and skips stale lives; full collect matches', () => {
  const state = { entities: new Map(), tick: 10, simTime: 0.1, playerId: 99 };
  const make = (id, generation, fsm) => {
    const e = { id, type: 'ship', occupantGeneration: generation, alive: true, data: dictionaryBag({ ai: { fsm } }) };
    state.entities.set(id, e);
    return e;
  };
  const a = make(11, 1, 'patrol');
  const b = make(12, 2, 'attack');
  const c = make(13, 3, 'flank');
  const vitals = createRenderVitalEvents();
  vitals.visit(state, a);
  vitals.visit(state, b);
  vitals.visit(state, c);
  state.entities.delete(12);
  const rows = vitals.drain(state);
  assert.deepEqual(rows, [[11, { aiFsm: 'patrol' }, 1], [13, { aiFsm: 'flank' }, 3]]);
  assert.ok(rows.every(row => Array.isArray(row) && row.length === 3));

  const shadow = new Map();
  const seen = new Set();
  state.entityList = [a, c];
  const full = collectEntityVitals(state, shadow, seen, true);
  const fullRow = (fsm) => ({ alive: true, remoteEngineThrottle: null, aiFsm: fsm, fixedBody: false, bodyMassT: 0 });
  assert.deepEqual(full, [[11, fullRow('patrol')], [13, fullRow('flank')]]);
  assert.deepEqual(collectEntityVitals(state, shadow, seen, true), [], 'unchanged dictionary bags stay silent');
});
