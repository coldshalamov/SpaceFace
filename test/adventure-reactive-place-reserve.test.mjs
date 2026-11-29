import assert from 'node:assert/strict';
import test from 'node:test';
import { makeEntity } from '../src/core/entity.js';
import { reactiveHabitatFor } from '../src/data/reactiveMatter/habitats.js';
import { sectorLocalToGlobalForSector } from '../src/data/sectorCoordinates.js';
import { authoredCompositionFingerprintForEntity, resolvePlaceFileForEntity } from '../src/render/partsLibrary.js';
import { createAdventurePlacePictureCollector } from '../src/runtime/adventurePlacePicture.js';
import { adventureReactivePlaceReserveSpecs } from '../src/runtime/adventureReactivePlaceReserve.js';
import { installReactiveEntity } from '../src/systems/reactiveMatter.js';

const sectorId = 'sector_helios_prime';
const placeId = 'place_claim_outpost_relay';

function materializeYard(savedRadius) {
  const state = { world: { currentSectorId: sectorId, enterSerial: 2 }, run: { kind: 'adventure' },
    entities: new Map(), entityList: [] };
  function spawnEntity(spec) {
    const id = 492 + state.entityList.length;
    const entity = makeEntity({ ...spec, id });
    entity.occupantGeneration = 119 + state.entityList.length;
    state.entities.set(id, entity);
    state.entityList.push(entity);
    return entity;
  }
  const habitat = reactiveHabitatFor(sectorId);
  const body = habitat.bodies.find(({ id }) => id === 'crane');
  const pos = sectorLocalToGlobalForSector({ x: habitat.x + body.x, z: habitat.z + body.z }, sectorId);
  const crane = installReactiveEntity(state, { ...body, ...pos, radius: savedRadius,
    key: `reactive:${sectorId}:${body.id}` }, { spawnEntity });
  const relay = spawnEntity({ type: 'fx', radius: 18, pos: { x: 760, z: -620 }, collides: false,
    data: { placeId, placeScale: 0.14, homeSectorId: sectorId, role: 'world_site_root',
      worldRecordId: 'world_site_helios_relay/root', reactivePlaceKey: crane.data.reactiveMatter.key },
  });
  const packet = createAdventurePlacePictureCollector()(state);
  assert.equal(packet.status, 'ready', packet.reason);
  return { crane, relay, rows: packet.places };
}

test('the exact anchored reactive fixture can prepare before its first native birth', () => {
  const [reserve] = adventureReactivePlaceReserveSpecs(sectorId);
  assert.equal(reserve.type, 'fx');
  assert.equal(reserve.isAdventurePlace, true);
  assert.equal(reserve.source, 'entity');
  assert.equal(reserve.physicsBody, undefined);
  assert.deepEqual(adventureReactivePlaceReserveSpecs('sector_tethys_junction'), []);
  assert.deepEqual(adventureReactivePlaceReserveSpecs('__proto__'), []);
  const allKeys = [sectorId, 'sector_ceres_belt', 'sector_vesta_forge'].flatMap(sector =>
    adventureReactivePlaceReserveSpecs(sector).map(spec => spec.id));
  assert.equal(allKeys.length, 3);
  assert.equal(new Set(allKeys).size, 3);

  const { crane, relay, rows } = materializeYard();
  const native = rows.find(({ id }) => id === crane.id);
  const unrelated = rows.find(({ id }) => id === relay.id);
  assert.equal(native.occupantGeneration, 119);
  assert.deepEqual(native.pos, reserve.pos);
  assert.equal(native.collides, reserve.collides);
  assert.equal(native.data.reactivePlaceKey, reserve.data.reactivePlaceKey);
  assert.equal(unrelated.data.reactivePlaceKey, undefined, 'a lookalike asset and prefilled key do not establish native ownership');
  assert.equal(resolvePlaceFileForEntity(native), `places/${placeId}.glb`);
  assert.equal(resolvePlaceFileForEntity(reserve), resolvePlaceFileForEntity(native));
  assert.equal(authoredCompositionFingerprintForEntity({ ...reserve, id: native.id }),
    authoredCompositionFingerprintForEntity(native));

  const changed = materializeYard(5).rows.find(row => row.data.reactivePlaceKey === reserve.data.reactivePlaceKey);
  assert.equal(changed.radius, 5);
  assert.notEqual(authoredCompositionFingerprintForEntity({ ...reserve, id: changed.id }),
    authoredCompositionFingerprintForEntity(changed), 'a restored custom radius cannot claim the stock fit');
});
