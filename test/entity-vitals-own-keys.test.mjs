// The vital writer asks a body's `data` only for keys it carries. A key missing from its list
// would silently stop that fact reaching the screen, so send each one in a bag holding nothing else.
import test from 'node:test';
import assert from 'node:assert/strict';
import { entityVitalsOf } from '../src/runtime/entityVitals.js';

test('each optional fact comes through from a data bag that carries only its own keys', () => {
  const cases = [
    ['ship', { machine: { repairing: true } }, 'machineRepairing'],
    ['ship', { swarmSpecialist: { kind: 'tug' } }, 'swarmSpecialistFrame'],
    ['ship', { lootTableId: 'load_tug' }, 'swarmSpecialistFrame'],
    ['ship', { enemyTypeId: 'load_tug' }, 'swarmSpecialistFrame'],
    ['ship', { swarmAffix: 'rider' }, 'swarmRideTell'],
    ['ship', { swarmAffix2: 'rider' }, 'swarmRideTell'],
    ['asteroid', { scanLabel: 'Ore' }, 'dataScanLabel'],
    ['wreck', { scanned: false }, 'dataScanned'],
    ['beacon', { storyPropKind: 'claim_beacon', expireAt: 5 }, 'dataBeaconExpireAt'],
    ['prop', { ecology: {} }, 'ecologyDisguised'],
    ['ship', { nemesis: true }, 'nemesisLivingHullJson'],
    ['ship', { cm: {} }, 'cmEffectT'],
    ['ship', { ai: { fsm: 'attack' } }, 'aiFsm'],
    ['ship', { activityActorSlotId: 'helios_seam_miner' }, 'heliosCuttingActive'],
    ['payload', { playerJettisonOrigin: true }, 'contractSealsPublic'],
  ];
  for (const [type, data, field] of cases) {
    const vitals = entityVitalsOf({ id: 2, type, occupantGeneration: 7, alive: true, data });
    assert.ok(field in vitals, `${type} ${Object.keys(data)} lost ${field}`);
  }
});
