import assert from 'node:assert/strict';
import test from 'node:test';

import * as rendererModule from '../src/render/renderer.js';
import { shouldAutoTriggerAuthoredUpgrade } from '../src/render/partsLibrary.js';
import { AUTHORED_ASSET_PREFETCH_RADIUS } from '../src/render/authoredAdmissionPolicy.js';

const enqueueMissingMeshBuilds = rendererModule.enqueueMissingMeshBuilds;
const isEntityRenderRelevant = rendererModule.isEntityRenderRelevant;
const isEntityAuthoredUpgradeRelevant = rendererModule.isEntityAuthoredUpgradeRelevant;

test('cold-start mesh queue admits all ships before bulk world geometry', () => {
  assert.equal(
    typeof enqueueMissingMeshBuilds,
    'function',
    'renderer must expose the queue-order seam used by reconcileMeshes',
  );

  const player = { id: 1, type: 'ship', alive: true };
  const asteroids = Array.from({ length: 280 }, (_, index) => ({
    id: index + 2,
    type: 'asteroid',
    alive: true,
  }));
  const wasp = { id: 282, type: 'ship', alive: true };
  const mule = { id: 283, type: 'ship', alive: true };
  const station = { id: 284, type: 'station', alive: true };
  const entityList = [player, ...asteroids, wasp, mule, station];

  const queue = [];
  const queuedIds = new Set();
  const meshes = new Map();
  enqueueMissingMeshBuilds(entityList, meshes, queuedIds, queue);

  assert.deepEqual(
    queue.slice(0, 3),
    [player.id, wasp.id, mule.id],
    'late-spawned NPC ships must not sit behind hundreds of asteroid/place meshes',
  );
  assert.equal(queue[3], asteroids[0].id, 'non-ship order stays deterministic after ships');
  assert.equal(queue.at(-1), station.id, 'all renderable non-ships remain queued at full quality');
  assert.equal(new Set(queue).size, entityList.length, 'each entity queues exactly once');

  // The live runtime budget is two builds per frame. Ship-first ordering guarantees every
  // cold-start ship is admitted within two frames without raising the budget or dropping visuals.
  assert.deepEqual(queue.slice(0, 2), [player.id, wasp.id]);
  assert.equal(queue[2], mule.id);
});

test('queue seam preserves existing mesh, no-mesh, and idempotency rules', () => {
  assert.equal(typeof enqueueMissingMeshBuilds, 'function');
  const alreadyBuilt = { id: 1, type: 'ship', alive: true };
  const alreadyQueued = { id: 2, type: 'ship', alive: true };
  const noMesh = { id: 3, type: 'ship', alive: true, _noMesh: true };
  const dead = { id: 4, type: 'ship', alive: false };
  const pending = { id: 5, type: 'ship', alive: true };
  const rock = { id: 6, type: 'asteroid', alive: true };
  const queue = [alreadyQueued.id];
  const queuedIds = new Set([alreadyQueued.id]);
  const meshes = new Map([[alreadyBuilt.id, {}]]);

  enqueueMissingMeshBuilds(
    [alreadyBuilt, alreadyQueued, noMesh, dead, pending, rock],
    meshes,
    queuedIds,
    queue,
  );

  // The queue seam is live-only: dead rows are filtered before they reach the bounded drain.
  assert.deepEqual(queue, [alreadyQueued.id, pending.id, rock.id]);
  assert.equal(queue.includes(dead.id), false, 'a dead entity must never be newly admitted');
});

test('hold-exempt mesh build grades only unowned buildable rows in canonical ship-first order', () => {
  const rows = Array.from({ length: 284 }, (_, index) => ({
    id: index + 1,
    type: index % 9 === 0 ? 'ship' : 'asteroid',
    alive: true,
    pos: { x: index % 10 - 5, z: 10 },
    radius: 10,
    data: {},
    _noMesh: index >= 230 && index < 249,
  }));
  const player = rows[0];
  player.isPlayer = true;
  const state = {
    mode: 'flight',
    playerId: player.id,
    entityList: rows,
    entities: new Map(rows.map(row => [row.id, row])),
    camera: { zoom: 160 },
    world: {},
  };
  const meshes = new Map(rows.slice(0, 215).map(row => [row.id, {}]));
  const initialQueue = rows.slice(215, 230).map(row => row.id);
  const queue = initialQueue.slice();
  const queuedIds = new Set(queue);
  const grade = rendererModule.makeHoldExemptMeshBuildEvaluator(state);
  const graded = [];
  enqueueMissingMeshBuilds(rows, meshes, queuedIds, queue, row => {
    graded.push(row.id);
    return grade(row);
  });

  const candidates = rows.slice(249);
  const expected = [...candidates.filter(row => row.type === 'ship'),
    ...candidates.filter(row => row.type !== 'ship')].map(row => row.id);
  assert.deepEqual(queue, [...initialQueue, ...expected]);
  assert.deepEqual(graded, expected, 'only the 35 new candidates need the hold-exempt camera verdict');
});

test('the unsorted queue can admit a live boundary released while its pass was parked', () => {
  const ship = { id: 81, type: 'ship', alive: true };
  const asteroid = { id: 82, type: 'asteroid', alive: true };
  const meshes = new Map([[ship.id, {}]]);
  const queue = [];
  const steps = rendererModule.enqueueMissingMeshBuildsSteps(
    [asteroid, ship], meshes, new Set(), queue, () => true,
  );
  // Park just before enqueue. Releasing a boundary during the pause must
  // still admit the ship ahead of the asteroid.
  for (const row of [asteroid, ship]) assert.equal(steps.next().done, false);
  assert.equal(steps.next().done, false);
  assert.deepEqual(queue, []);
  meshes.delete(ship.id);
  while (!steps.next().done) { /* resume the parked enqueue */ }
  assert.deepEqual(queue, [ship.id, asteroid.id]);
});

test('ranked builds grade unowned candidates once and preserve urgency and ship priority', () => {
  const rows = ['ship', 'ship', 'asteroid', 'ship', 'asteroid', 'ship', 'asteroid']
    .map((type, id) => ({ id, type, alive: true, seconds: [8, 2, 1, 5, 9, 1, 7][id] }));
  const graded = [], queue = [0];
  enqueueMissingMeshBuilds(rows, new Map([[4, {}]]), new Set(queue), queue,
    row => { graded.push(row.id); return true; }, row => row.seconds < 4, row => row.seconds);
  assert.deepEqual(graded, [1, 2, 3, 5, 6]);
  assert.deepEqual(queue, [0, 5, 1, 2, 3, 6]);
});

test('render residency keeps the active sector and a seam runway without building distant sectors', () => {
  assert.equal(typeof isEntityRenderRelevant, 'function');
  const state = {
    playerId: 1,
    player: { targetId: 9 },
    entities: new Map([[1, { id: 1, pos: { x: 0, z: 0 }, vel: { x: 160, z: 0 } }]]),
    world: { currentSectorId: 'sector_helios_prime' },
  };
  const player = { id: 1, type: 'ship', pos: { x: 0, z: 0 } };
  const currentFar = {
    id: 2, type: 'station', homeSectorId: 'sector_helios_prime', pos: { x: 9000, z: 0 },
  };
  const neighborNear = {
    id: 3, type: 'station', homeSectorId: 'sector_ceres_belt', pos: { x: 4900, z: 0 },
  };
  const neighborFar = {
    id: 4, type: 'station', homeSectorId: 'sector_ceres_belt', pos: { x: 14000, z: 0 },
  };
  const targetedFar = {
    id: 9, type: 'ship', homeSectorId: 'sector_ceres_belt', pos: { x: 14000, z: 0 },
  };

  assert.equal(isEntityRenderRelevant(player, state), true, 'player is always resident');
  assert.equal(isEntityRenderRelevant(currentFar, state), false,
    'a station across the belt is a map fact, not a live 3D resident');
  const currentFarShip = {
    id: 5, type: 'ship', homeSectorId: 'sector_helios_prime', pos: { x: 9000, z: 0 },
  };
  assert.equal(isEntityRenderRelevant(currentFarShip, state), false,
    'a far current-sector ship stays off the mesh list until the travel runway');
  assert.equal(isEntityRenderRelevant(neighborNear, state), false,
    'thirty seconds of travel is not an approach runway');
  assert.equal(isEntityRenderRelevant(neighborFar, state), false, 'a distant reduced sector does not own live meshes');
  assert.equal(isEntityRenderRelevant(targetedFar, state), true, 'an explicit target remains renderable');

  const nearbyStation = {
    id: 11, type: 'station', homeSectorId: 'sector_helios_prime', pos: { x: 200, z: 0 },
  };
  const queue = [];
  enqueueMissingMeshBuilds(
    [player, currentFar, neighborNear, neighborFar, targetedFar, nearbyStation],
    new Map(),
    new Set(),
    queue,
    (entity) => isEntityRenderRelevant(entity, state),
  );
  assert.deepEqual(queue, [player.id, targetedFar.id, nearbyStation.id]);
});

test('loading residency admits only the authored opening composition before flight', () => {
  const player = { id: 1, type: 'ship', isPlayer: true, pos: { x: 0, z: 0 } };
  const state = {
    mode: 'loading',
    playerId: 1,
    player: { targetId: null },
    entities: new Map([[1, player]]),
    world: { currentSectorId: 'sector_helios_prime' },
  };
  const currentFar = {
    id: 2, type: 'station', homeSectorId: 'sector_helios_prime', pos: { x: 9000, z: 0 },
  };

  assert.equal(isEntityRenderRelevant(player, state), true);
  assert.equal(isEntityRenderRelevant(currentFar, state), false,
    'noncritical active-sector roots stream after the opening frame instead of bloating it');
});

test('authored assets preload ahead of visibility without decoding the whole active sector', () => {
  assert.equal(typeof isEntityAuthoredUpgradeRelevant, 'function');
  const state = {
    playerId: 1,
    player: { targetId: null },
    entities: new Map([[1, { id: 1, pos: { x: 0, z: 0 }, vel: { x: 160, z: 0 } }]]),
    world: { currentSectorId: 'sector_helios_prime' },
  };
  const immediate = { id: 2, type: 'station', homeSectorId: 'sector_helios_prime', pos: { x: 150, z: 0 } };
  const approaching = { id: 3, type: 'station', homeSectorId: 'sector_helios_prime', pos: { x: 500, z: 0 } };
  // The 4 s authored decode circle (AUTHORED_ASSET_PREFETCH_RADIUS) admits everything inside it,
  // including a body the player is sliding past with no closing speed: skipping those was a
  // late-pop hole for crossing traffic, and hulls already decode that way (isInboundDecodeHull).
  // Off-axis content OUTSIDE the circle with no closing speed is what must not decode speculatively.
  const offAxisInside = { id: 4, type: 'station', homeSectorId: 'sector_helios_prime', pos: { x: 0, z: 500 } };
  const offAxisOutside = {
    id: 8, type: 'station', homeSectorId: 'sector_helios_prime',
    pos: { x: 0, z: AUTHORED_ASSET_PREFETCH_RADIUS + 60 },
  };
  const far = { id: 5, type: 'station', homeSectorId: 'sector_helios_prime', pos: { x: 3000, z: 0 } };
  const inboundTraffic = {
    id: 6,
    type: 'ship',
    homeSectorId: 'sector_helios_prime',
    pos: { x: 500, z: 0 },
    vel: { x: -160, z: 0 },
  };
  assert.ok(AUTHORED_ASSET_PREFETCH_RADIUS > 500, 'fixture assumes the 500 WU subjects sit inside the decode circle');
  assert.equal(isEntityAuthoredUpgradeRelevant(immediate, state), true, 'near content gets an immediate quality runway');
  assert.equal(isEntityAuthoredUpgradeRelevant(approaching, state), true, 'approaching content preloads before entry');
  assert.equal(isEntityAuthoredUpgradeRelevant(offAxisInside, state), true,
    'content already inside the decode circle preloads even while sliding along the rim');
  assert.equal(isEntityAuthoredUpgradeRelevant(offAxisOutside, state), false,
    'stationary/off-axis content outside the decode circle does not decode speculatively');
  assert.equal(isEntityAuthoredUpgradeRelevant(far, state), false, 'offscreen current-sector content stays dormant');
  state.entities.get(1).vel.x = 0;
  assert.equal(isEntityAuthoredUpgradeRelevant(inboundTraffic, state), true,
    'inbound traffic preloads even while the player is stationary');
});

test('main-scene first renders do not decode every loading-screen entity', () => {
  assert.equal(typeof shouldAutoTriggerAuthoredUpgrade, 'function');
  const mainScene = {};
  const previewScene = {};
  const liveState = { mode: 'loading', render: { scene: mainScene } };
  const npc = { id: 7, type: 'ship', alive: true };
  const player = { id: 1, type: 'ship', alive: true, isPlayer: true };
  const hub = {
    id: 2,
    type: 'station',
    alive: true,
    data: { stationId: 'station_helios', sectorId: 'sector_helios_prime' },
  };

  assert.equal(shouldAutoTriggerAuthoredUpgrade(npc, mainScene, liveState), false,
    'loading-screen traversal must not enqueue unrelated NPC assets');
  assert.equal(shouldAutoTriggerAuthoredUpgrade(player, mainScene, liveState), true,
    'the player remains a startup quality invariant');
  assert.equal(shouldAutoTriggerAuthoredUpgrade(hub, mainScene, liveState), true,
    'the starting landmark remains a startup quality invariant');
  assert.equal(shouldAutoTriggerAuthoredUpgrade(npc, previewScene, liveState), true,
    'isolated preview scenes retain their first-render upgrade trigger');
});
