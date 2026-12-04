import assert from 'node:assert/strict';
import test from 'node:test';
import { authoredPreloadPlanForEntity } from '../src/render/partsLibrary.js';
import { warmEcologyScavengerDecode } from '../src/render/renderer.js';
import { aftermathWrecks } from '../src/systems/aftermathWrecks.js';

const SCAVENGER_SECTOR = 'sector_helios_prime';
const SCAVENGER_WARM_ROLE = 'ecology-scavenger-warm-pool';

function scavengerField(zoneId, sectorId = SCAVENGER_SECTOR, status = 'live') {
  return {
    fieldId: `${sectorId}:${zoneId}`,
    sectorId,
    zoneId,
    roster: [{ role: 'scavenger', status }],
  };
}

function pollScavengerPrewarm(seed, fields) {
  const state = {
    meta: { seed },
    world: { currentSectorId: SCAVENGER_SECTOR },
    entities: new Map(),
    aftermathWrecks: { ecology: Object.fromEntries(fields.map((field) => [field.zoneId, field])) },
  };
  const owner = { state, renderer: { domElement: {} } };
  const requests = [];
  warmEcologyScavengerDecode(owner,
    (actualOwner, sectorId, residencyRole) => {
      assert.equal(actualOwner, owner);
      requests.push({ pool: true, sectorId, residencyRole });
    },
    (renderer, entity, { sectorId, residencyRole }) => {
      assert.equal(renderer, owner.renderer);
      requests.push({ plan: authoredPreloadPlanForEntity(entity), sectorId, residencyRole });
    });
  return { state, requests };
}

function spawnScavenger(state, field) {
  return aftermathWrecks._spawnScavenger.call({
    state,
    helpers: { spawnEntity: (spec) => ({ ...spec, id: 942 }) },
    _stampEcologyData: aftermathWrecks._stampEcologyData,
  }, field, { x: 0, z: 0 });
}

test('Wasp-only wreck fields warm the exact spawned body before the actor is bound', () => {
  const first = scavengerField('test-graphics-ecology');
  const second = scavengerField('wreck-b');
  const gone = scavengerField('wreck-a', SCAVENGER_SECTOR, 'gone');
  const away = scavengerField('wreck-a', 'sector_charon_expanse');
  const { state, requests } = pollScavengerPrewarm(2, [first, second, gone, away]);
  const plan = { hull: ['wholeships/wasp_production_v1.glb'] };
  assert.equal(state.entities.size, 0);
  assert.deepEqual(requests, [{ plan, sectorId: SCAVENGER_SECTOR, residencyRole: SCAVENGER_WARM_ROLE }]);
  for (const field of [first, second]) {
    assert.deepEqual(authoredPreloadPlanForEntity(spawnScavenger(state, field)), plan);
  }
  assert.deepEqual(pollScavengerPrewarm(2, [gone, away]).requests, []);
});

test('Corsair, mixed and unidentified wreck fields retain the modular warm pool', () => {
  const wasp = scavengerField('test-graphics-ecology');
  const corsair = scavengerField('wreck-a');
  const result = pollScavengerPrewarm(2, [corsair]);
  const actual = spawnScavenger(result.state, corsair);
  assert.equal(actual.data.defId, 'ship_corsair');
  assert.match(authoredPreloadPlanForEntity(actual).hull[0], /^hulls\/hull_/);

  const expected = [{ pool: true, sectorId: SCAVENGER_SECTOR, residencyRole: SCAVENGER_WARM_ROLE }];
  assert.deepEqual(result.requests, expected);
  assert.deepEqual(pollScavengerPrewarm(2, [wasp, corsair]).requests, expected);
  assert.deepEqual(pollScavengerPrewarm(2, [corsair, wasp]).requests, expected);
  assert.deepEqual(pollScavengerPrewarm(undefined, [wasp]).requests, expected);
  assert.deepEqual(pollScavengerPrewarm(2, [{ ...wasp, fieldId: undefined }]).requests, expected);
});
