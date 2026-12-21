// R112 guard pins for adventureFieldPicture.js L187 `rocks.sort((a, b) => a.id - b.id)`.
// Screen verdict: NO_CHANGE. The sort is not winner-selection: the full sorted
// array is the published product (frozen `rocks`, L191) and the canonical order
// is what makes the identity-reuse check (L188) hold regardless of grid-walk
// order. `rocks` is a fresh local per call (L160), so the sort mutates no
// retained authority list. These pins lock that contract: ascending output
// from a descending walk, dedup across walks, empty/all-ineligible, retained
// ownership, and no RNG consumption. Mutant trace: deleting L187 fails the
// reverse-order pin (walk precondition is descending ids) and the ascending
// assertions in the dedup pin.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createGameState } from '../src/core/gameState.js';
import { createAdventureFieldPictureCollector } from '../src/runtime/adventureFieldPicture.js';
import {
  ASTEROID_FIELD_CELL, insertAsteroidFieldRock, queryAsteroidField,
} from '../src/world/asteroidField.js';
import { presentationCollectRadius } from '../src/world/presentationSources.js';

// Real-producer rig mirrored from representative-combat-actor-packets.test.mjs
// ('Adventure field packets match the native camera and player runway...').
function rig(seed = 19) {
  const state = createGameState(seed);
  const player = { id: 400, occupantGeneration: 3, pos: { x: 10_000, z: -8_000 }, maxSpeed: 160 };
  state.playerId = player.id;
  state.entities.set(player.id, player);
  state.simTime = 2;
  Object.assign(state.world, {
    currentSectorId: 'helios', enterSerial: 4, frameOrigin: { x: 9_000, z: -8_200 },
  });
  const camera = { zoom: 144, liveZoom: 175, composedZoom: 250, fov: 54, aspect: 2, tilt: 60 };
  state.camera = camera;
  const radius = presentationCollectRadius(state);
  const lookX = player.pos.x + 1.5 * radius;
  camera.focus = { x: lookX - state.world.frameOrigin.x, z: player.pos.z - state.world.frameOrigin.z };
  const insert = (x, spec = {}) => insertAsteroidFieldRock(state, {
    pos: { x, z: player.pos.z }, vel: { x: 0, z: 0 }, lastExactT: 0, radius: 8, ...spec,
  });
  return { state, player, camera, radius, lookX, insert };
}

const ascending = ids => ids.every((id, i) => i === 0 || ids[i - 1] < id);

test('R112: descending grid walk publishes strictly ascending ids (sort is load-bearing)', () => {
  const { state, player, radius, insert } = rig();
  // Step exceeds one grid cell so each rock sits in its own cell; the walk
  // iterates cells west-to-east while insertion (id allocation) runs east-to-west.
  const step = Math.max(300, 0.15 * radius);
  assert.ok(2 * step < radius, `rig geometry: step ${step} must keep rocks inside collect radius ${radius}`);
  assert.ok(step > ASTEROID_FIELD_CELL, 'rig geometry: rocks must occupy distinct cells');
  const inserted = [2, 1, 0, -1, -2].map(k => insert(player.pos.x + k * step));

  // Precondition (independent oracle): the raw walk really is descending, so a
  // missing sort would publish descending ids and fail below.
  const walked = queryAsteroidField(state, player.pos, radius * 1.5, []).map(row => row.id);
  assert.deepEqual(walked, [...walked].sort((a, b) => b - a), 'precondition: grid walk is descending');
  assert.equal(ascending(walked), false, 'precondition: walk is not ascending');

  const collect = createAdventureFieldPictureCollector();
  const picture = collect(state);
  assert.equal(picture.status, 'ready');
  assert.deepEqual(picture.rocks.map(row => row.id), inserted.map(row => row.id).sort((a, b) => a - b));
  assert.ok(ascending(picture.rocks.map(row => row.id)), 'published ids strictly ascending');
  assert.equal(collect(state), picture, 'identity reuse holds on an unchanged repeat collect');
});

test('R112: camera-leg overlap publishes each rock once, still ascending (tie/dedup pin)', () => {
  const { state, player, camera, radius, lookX, insert } = rig();
  const playerRock = insert(player.pos.x - 0.3 * radius);
  const overlap = insert(player.pos.x + 0.6 * radius);
  const cameraRock = insert(lookX + 0.2 * radius);
  const collect = createAdventureFieldPictureCollector();

  // No runway frame yet: tableLookAtOrigin already puts the camera leg on
  // lookX (companion rig L1024), so all three rocks publish, ascending.
  const legs = collect(state);
  assert.deepEqual(legs.rocks.map(row => row.id), [playerRock.id, overlap.id, cameraRock.id]);

  const frame = {
    ...camera, focusX: camera.focus.x, focusZ: camera.focus.z,
    frameOriginX: state.world.frameOrigin.x, frameOriginZ: state.world.frameOrigin.z,
    playerId: player.id, playerGeneration: player.occupantGeneration,
    sectorId: state.world.currentSectorId, enterSerial: state.world.enterSerial,
  };
  state.world.frameOrigin = { x: 21_000, z: -9_000 };
  state.camera = { zoom: 144, fieldRunwayFrame: frame };
  const picture = collect(state);
  const ids = picture.rocks.map(row => row.id);
  assert.deepEqual(ids, [playerRock.id, overlap.id, cameraRock.id]);
  assert.equal(new Set(ids).size, ids.length, 'overlap rock appears exactly once across both walks');
  assert.ok(ascending(ids));
  assert.equal(collect(state), picture);
});

test('R112: empty field and all-ineligible rocks publish an empty ready list', () => {
  const empty = rig();
  const emptyCollect = createAdventureFieldPictureCollector();
  const emptyPicture = emptyCollect(empty.state);
  assert.deepEqual(emptyPicture, { status: 'ready', rocks: [] });
  assert.ok(Object.isFrozen(emptyPicture) && Object.isFrozen(emptyPicture.rocks));
  assert.equal(emptyCollect(empty.state), emptyPicture);

  // Far stationary rock: candidate-adjacent but never reaches the runway.
  const far = rig();
  far.insert(far.player.pos.x + 4 * far.radius);
  assert.deepEqual(createAdventureFieldPictureCollector()(far.state).rocks, []);

  // Near rock with a live entity owner: excluded by the live-entity rule.
  const owned = rig();
  const rock = owned.insert(owned.player.pos.x + 10);
  owned.state.entities.set(rock.id, { id: rock.id, alive: true, pos: { x: 0, y: 0, z: 0 } });
  assert.deepEqual(createAdventureFieldPictureCollector()(owned.state).rocks, []);

  // Mixed: only the unowned near rock survives.
  const mixed = rig();
  const kept = mixed.insert(mixed.player.pos.x - 20);
  const dropped = mixed.insert(mixed.player.pos.x + 20);
  mixed.state.entities.set(dropped.id, { id: dropped.id, alive: true, pos: { x: 0, y: 0, z: 0 } });
  assert.deepEqual(
    createAdventureFieldPictureCollector()(mixed.state).rocks.map(row => row.id), [kept.id],
  );
});

test('R112: collect mutates no retained authority list and consumes no RNG', () => {
  const build = () => {
    const r = rig();
    const step = Math.max(300, 0.15 * r.radius);
    const recs = [2, 1, 0, -1, -2].map(k => r.insert(r.player.pos.x + k * step));
    return { ...r, recs };
  };

  const treated = build();
  const field = treated.state.world.asteroidField;
  const walkBefore = queryAsteroidField(treated.state, treated.player.pos, treated.radius * 1.5, [])
    .map(row => row.id);
  const rocksBefore = field.rocks.length;
  const collect = createAdventureFieldPictureCollector();
  const picture = collect(treated.state);
  collect(treated.state);
  assert.equal(picture.status, 'ready');

  // Retained ownership: authority rows, membership and walk order untouched;
  // the sorted array is the fresh frozen publication, snapshots frozen.
  assert.equal(field.rocks.length, rocksBefore);
  for (const rec of treated.recs) assert.equal(field.byId.get(rec.id), rec);
  assert.deepEqual(
    queryAsteroidField(treated.state, treated.player.pos, treated.radius * 1.5, []).map(row => row.id),
    walkBefore,
    'grid walk order unchanged by collect',
  );
  assert.ok(Object.isFrozen(picture) && Object.isFrozen(picture.rocks));
  assert.ok(picture.rocks.every(row => Object.isFrozen(row)));

  // RNG: a twin rig that never collects yields the same next value.
  const control = build();
  assert.equal(treated.state.rng(), control.state.rng(), 'collect consumed no RNG');
});

test('R112: a rock without a native visual owner makes the whole collect unavailable', () => {
  const { state, player, insert } = rig();
  insert(player.pos.x + 10, { data: { storyPropKind: 'unsupported' } });
  const picture = createAdventureFieldPictureCollector()(state);
  assert.equal(picture.status, 'unavailable');
  assert.match(picture.reason, /requires a native visual owner/);
});
