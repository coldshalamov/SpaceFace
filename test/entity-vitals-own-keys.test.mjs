// The vital writer asks a body's `data` only for keys it carries. A key missing from its list
// would silently stop that fact reaching the screen, so send each one in a bag holding nothing else.
import test from 'node:test';
import assert from 'node:assert/strict';
import { entityVitalsOf } from '../src/runtime/entityVitals.js';
import { CERES_WORKFLEET_CONTRACT as CERES } from '../src/data/ceresWorkfleet.js';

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
    ['beacon', { passageShift: true }, 'dataShiftPickup'],
    ['debris', { bellhopCrystal: true }, 'dataBellhopTuned'],
    ['beacon', { storyPropKind: 'claim_beacon', expireAt: 5 }, 'dataBeaconExpireAt'],
    ['prop', { ecology: {} }, 'ecologyDisguised'],
    ['ship', { nemesis: true }, 'nemesisLivingHullJson'],
    ['ship', { cm: {} }, 'cmEffectT'],
    ['ship', { ai: { fsm: 'attack' } }, 'aiFsm'],
    ['ship', { activityActorSlotId: 'helios_seam_miner' }, 'heliosCuttingActive'],
    ['payload', { playerJettisonOrigin: true }, 'contractSealsPublic'],
    ['prop', { role: 'latch_nine', placeId: 'place_latch_nine' }, 'machineryEffectivePublic'],
    ['wreck', { ceresWorkfleetRole: 'cradle', worldRecordId: CERES.identities.cradle, placeId: CERES.assets.cradle.id },
      'machineryEffectivePublic'],
    ['wreck', { itinerary: { kind: 'anvil_rack' } }, 'machineryEffectivePublic'],
  ];
  for (const [type, data, field] of cases) {
    const vitals = entityVitalsOf({ id: 2, type, occupantGeneration: 7, alive: true, data });
    assert.ok(field in vitals, `${type} ${Object.keys(data)} lost ${field}`);
  }
});

test('a machinery key alone cannot publish character controls from a leftover pose', () => {
  const data = { itinerary: { kind: 'anvil_rack' }, morrowPose: { awake: true } };
  const actor = { id: 2, type: 'wreck', occupantGeneration: 7, alive: true, data };
  const rack = entityVitalsOf(actor);
  assert.ok('machineryEffectivePublic' in rack);
  assert.ok(!('characterControls' in rack));
  data.authoredCharacter = 'morrow';
  const both = entityVitalsOf(actor);
  assert.ok('machineryEffectivePublic' in both);
  assert.equal(both.characterControls.key, 'morrowPose');
  delete data.itinerary;
  const character = entityVitalsOf(actor);
  assert.ok(!('machineryEffectivePublic' in character));
  assert.equal(character.characterControls.key, 'morrowPose');
});

test('a passage beacon clears a delivered pickup without publishing a leftover character pose', () => {
  const data = { passageShift: true, passagePickupId: 29, passagePickupLife: 4, morrowPose: { awake: true } };
  const lamp = { id: 3, type: 'beacon', occupantGeneration: 9, alive: true, data };
  const pickup = entityVitalsOf(lamp);
  assert.equal(pickup.dataShiftPickup, 29);
  assert.equal(pickup.dataShiftLife, 4);
  assert.ok(!('characterControls' in pickup));
  data.passagePickupId = data.passagePickupLife = null;
  const receiver = entityVitalsOf(lamp);
  assert.equal(receiver.dataShiftPickup, null);
  assert.equal(receiver.dataShiftLife, null);
  delete data.passageShift;
  assert.ok(!('dataShiftPickup' in entityVitalsOf(lamp)));
});
