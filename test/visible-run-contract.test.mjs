import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

const rendererModule = await import('../src/render/renderer.js');
const {
  buildRunContentManifest,
  entityInsideNearSolidDeadlineBand,
  updateStreamingCensus,
} = rendererModule;
const rendererSource = readFileSync(new URL('../src/render/renderer.js', import.meta.url), 'utf8');
const bloomSource = readFileSync(new URL('../src/render/pipelineReadiness.js', import.meta.url), 'utf8');

function fakeState() {
  const player = {
    id: 1, type: 'ship', isPlayer: true, alive: true, pos: { x: 0, y: 0, z: 0 },
    vel: { x: 0, z: 0 }, radius: 8, data: { defId: 'ship_mule' },
  };
  const entities = new Map([[1, player]]);
  return {
    playerId: 1,
    entities,
    entityList: [...entities.values()],
    simTime: 10,
    run: { wave: 1, arenaId: 'helios_core', seed: 7 },
    world: { currentSectorId: 'helios_core' },
    render: { meshes: new Map(), streamingCensus: null },
  };
}

test('the run manifest names wave stock, stowaways, drops, wrecks, projectiles, arena solids and the player', () => {
  const state = fakeState();
  state.entities.set(2, {
    id: 2, type: 'asteroid', alive: true, pos: { x: 20, z: 0 }, radius: 4, data: { defId: 'rock_test' },
  });
  state.entityList = [...state.entities.values()];
  const rows = [{
    key: 11, capacity: 6, warmCount: 5, stowawayCount: 2,
    exemplar: {
      id: 'wave:wasp', type: 'ship', pos: { x: 0, z: 0 }, radius: 6,
      data: { defId: 'ship_wasp', lootTableId: 'wasp_swarmer', weapons: [{ defId: 'wasp_sting' }] },
    },
  }, {
    key: 21, capacity: 3, warmCount: 3,
    exemplar: { id: 'wave:rock', type: 'asteroid', pos: { x: 0, z: 0 }, radius: 4, data: { defId: 'rock_a' } },
  }];
  const manifest = buildRunContentManifest(state, { swarm: { wave: 1 } }, rows);
  for (const family of ['wave-body', 'stowaway', 'arena-geology', 'drops-pickups', 'wreck', 'projectile', 'player', 'arena-solid']) {
    assert.ok(manifest.entries.some((entry) => entry.family === family), `${family} is named before the veil`);
  }
  assert.equal(manifest.counts.stowaway, 1);
  assert.equal(manifest.preparation, undefined, 'preparation is attached only after the stock pass settles');
});

test('solid census entries identify the exact gate and remain capped', () => {
  const state = fakeState();
  const rock = {
    id: 2, type: 'asteroid', alive: true, pos: { x: 100, z: 0 }, radius: 4,
    data: { defId: 'rock_test' },
  };
  state.entities.set(2, rock);
  state.entityList = [...state.entities.values()];
  const owner = { state, meshes: state.render.meshes, scene: null };
  let census = updateStreamingCensus(owner, 10);
  assert.equal(census.solidUndrawn600, 1);
  assert.equal(census.solidUndrawn[0].gate, 'hidden');
  assert.equal(census.solidUndrawn[0].mesh, false);
  const mesh = { visible: false, parent: null, userData: { pipelinesPending: true }, traverseVisible(fn) { fn(this); } };
  state.render.meshes.set(2, mesh);
  census = updateStreamingCensus(owner, 10);
  assert.equal(census.solidUndrawn[0].gate, 'pipelinesPending');
  assert.equal(census.solidUndrawn[0].def, 'rock_test');
  assert.equal(census.solidUndrawn[0].distance, 100);
});

test('a closing solid joins the deadline band by speed while a passive distant solid does not', () => {
  const state = fakeState();
  const rock = {
    id: 2, type: 'asteroid', alive: true, collides: true,
    pos: { x: 1500, z: 0 }, radius: 5, vel: { x: 0, z: 0 }, data: { defId: 'rock_test' },
  };
  assert.equal(entityInsideNearSolidDeadlineBand(rock, state), false);
  state.entities.get(1).vel = { x: 1000, z: 0 };
  assert.equal(entityInsideNearSolidDeadlineBand(rock, state), true);
  rock.collides = false;
  assert.equal(entityInsideNearSolidDeadlineBand(rock, state), false, 'visual dressing stays off the collision lane');
});

test('a loose payload inside the contact reach owes a draw; a stowed one does not', () => {
  const state = fakeState();
  const owner = { state, meshes: state.render.meshes, scene: null };
  const pod = {
    id: 4, type: 'payload', alive: true, collides: true,
    pos: { x: 500, z: 0 }, radius: 5, data: { defId: 'pod_cargo' },
  };
  state.entities.set(4, pod);
  state.entityList = [...state.entities.values()];
  // A submitted payload draws: its visible root carries real leaves.
  state.render.meshes.set(4, {
    visible: true, parent: null, userData: {},
    traverseVisible(fn) { fn({ isMesh: true }); },
  });
  let census = updateStreamingCensus(owner, 10);
  assert.equal(census.solidUndrawn600, 0, 'a drawn loose pod is not a miss');
  // A stowed pod rides inside a container: no hull is owed until it comes out.
  pod.data.ridingContainerId = 9;
  state.render.meshes.set(4, { visible: false, parent: null, userData: {} });
  census = updateStreamingCensus(owner, 10);
  assert.equal(census.solidUndrawn600, 0, 'concealment is not an undrawn solid');
});

test('the freight containers themselves are measured like any solid', () => {
  const state = fakeState();
  const crate = {
    id: 6, type: 'container', alive: true, collides: true,
    pos: { x: 450, z: 0 }, radius: 18, data: { freightString: 'freight-w6-s0' },
  };
  state.entities.set(6, crate);
  state.entityList = [...state.entities.values()];
  const census = updateStreamingCensus({ state, meshes: state.render.meshes, scene: null }, 10);
  assert.equal(census.solidUndrawn600, 1);
  assert.equal(census.solidUndrawn[0].type, 'container');
});

test('a stowed rider joins the late clock at its reveal, not its birth', () => {
  const state = fakeState();
  const owner = { state, meshes: state.render.meshes, scene: null };
  const wasp = {
    id: 5, type: 'ship', alive: true, collides: false, pos: { x: 120, z: 0 }, radius: 6,
    data: { defId: 'ship_wasp', pl61Stowaway: true, ridingContainerId: 9 },
    activity: { presentationTier: 'R1_RUNWAY' },
  };
  state.entities.set(5, wasp);
  state.entityList = [...state.entities.values()];
  state.render.meshes.set(5, { visible: false, parent: null, userData: {} });
  let census = updateStreamingCensus(owner, 10);
  assert.equal(census.ships.length, 1, 'the seated rider still belongs to the scene census');
  assert.equal(census.ships[0].spawnS, 10, 'but its age is held at now while it rides');
  assert.equal(census.ships[0].spawnToRealS, 0, 'a seated rider is never charged as late');
  // A later concealed sample keeps the clock parked, so a long ride is not a late hull.
  state.simTime = 20;
  census = updateStreamingCensus(owner, 20);
  assert.equal(census.ships[0].spawnS, 20);
  // The sim reveals it: the hull is first owed here, so the late clock restarts at 30.
  wasp.collides = true;
  wasp.data.ridingContainerId = null;
  state.simTime = 30;
  census = updateStreamingCensus(owner, 30);
  assert.equal(census.ships.length, 1);
  assert.equal(census.ships[0].spawnS, 30, 'the first-draw clock starts when the rider is revealed');
  assert.equal(census.ships[0].realS, 30, 'the reveal gets a draw grace, not a late charge');
  // The grace holds through the next beat while the submit pass lands the stock hull.
  state.simTime = 30.3;
  census = updateStreamingCensus(owner, 30.3);
  assert.equal(census.ships[0].realS, 30);
  // Grace expired with no drawable: the clock now runs from this sample.
  state.simTime = 30.6;
  census = updateStreamingCensus(owner, 30.6);
  assert.equal(census.ships[0].realS, null);
  assert.equal(census.ships[0].spawnS, 30.6);
});

test('an asteroid submitted by the instance pool counts as drawn even with no per-entity leaf', () => {
  const state = fakeState();
  const rock = {
    id: 9, type: 'asteroid', alive: true, collides: true,
    pos: { x: 200, z: 0 }, radius: 6, data: { defId: 'ast_common_rock' },
  };
  state.entities.set(9, rock);
  state.entityList = [...state.entities.values()];
  // Root exists but its body is hidden by adoption; the pool's own submitted list is the draw.
  state.render.meshes.set(9, {
    visible: true, parent: null, userData: {},
    traverseVisible() { /* the adopted body draws through the pool, not this root */ },
  });
  const bucket = { entityIds: [], submittedRecords: [], records: [], retiring: null, mesh: null };
  const leaf = { userData: { asteroidInstanceAdopted: true } };
  const record = { entityId: 9, leaf, ownerRoot: {}, detail: false };
  bucket.entityIds.push(9);
  bucket.submittedRecords.push(record);
  const pool = { disposed: false, byEntity: new Map([[9, { bucket, record }]]) };
  const census = updateStreamingCensus({ state, meshes: state.render.meshes, scene: null, _asteroidInstancePool: pool }, 10);
  assert.equal(census.solidUndrawn600, 0, 'the keyed instance batch is the real draw');
  const emptyPool = { disposed: false, byEntity: new Map() };
  const missing = updateStreamingCensus({ state, meshes: state.render.meshes, scene: null, _asteroidInstancePool: emptyPool }, 10);
  assert.equal(missing.solidUndrawn600, 1, 'a pool miss is still a real miss');
});

test('an asteroid submitted only through authored detail instances counts as drawn', () => {
  const state = fakeState();
  const rock = {
    id: 10, type: 'asteroid', alive: true, collides: true,
    pos: { x: 200, z: 0 }, radius: 6, data: { defId: 'ast_metallic' },
  };
  state.entities.set(10, rock);
  state.entityList = [...state.entities.values()];
  state.render.meshes.set(10, {
    visible: true, parent: null, userData: {},
    traverseVisible() { /* authored geology hides its direct leaves after adoption */ },
  });
  const detailRecord = { entityId: 10, detail: true, leaf: { userData: {} } };
  const bucket = { entityIds: [10], submittedRecords: [detailRecord], records: [detailRecord] };
  const detailKey = '10#detail';
  const pool = {
    disposed: false,
    byEntity: new Map(),
    byDetail: new Map([[detailKey, { bucket, record: detailRecord }]]),
    byDetailOwner: new Map([[10, new Set([detailKey])]]),
  };
  const census = updateStreamingCensus({ state, meshes: state.render.meshes, scene: null, _asteroidInstancePool: pool }, 10);
  assert.equal(census.solidUndrawn600, 0, 'detail-only authored geology is drawn by its submitted instances');
});

test('the contact band reaches a quickly closing payload and still ignores dressing', () => {
  const state = fakeState();
  const steady = {
    id: 8, type: 'payload', alive: true, collides: true,
    pos: { x: 500, z: 0 }, radius: 5, vel: { x: 0, z: 0 }, data: { defId: 'pod_cargo' },
  };
  assert.equal(entityInsideNearSolidDeadlineBand(steady, state), true,
    'a static payload inside the 600 wu reach is contact work');
  const pod = {
    id: 7, type: 'payload', alive: true, collides: true,
    pos: { x: 900, z: 0 }, radius: 5, vel: { x: 0, z: 0 }, data: { defId: 'pod_cargo' },
  };
  assert.equal(entityInsideNearSolidDeadlineBand(pod, state), false);
  state.entities.get(1).vel = { x: 500, z: 0 };
  assert.equal(entityInsideNearSolidDeadlineBand(pod, state), true,
    '500 wu/s closing puts a 900 wu pod inside the 2 s approach reach');
  pod.collides = false;
  assert.equal(entityInsideNearSolidDeadlineBand(pod, state), false);
});

test('the renderer no longer skips exact Swarm mounted roots and split submit causes are counted', () => {
  assert.match(rendererSource, /admissionOptions\.debugBy === 'entity-mesh-mount' && survivalRunHoldsArena\(state\)/);
  assert.match(rendererSource, /return admitSubjectPipelines\(subject, preReleaseLaneOptions\(\{/);
  assert.match(rendererSource, /'submit-pipelines-pending'/);
  assert.match(rendererSource, /'submit-geometry-pending'/);
  assert.match(rendererSource, /'submit-authored-pending'/);
  assert.match(rendererSource, /entityPredictedOnDeadlineGlass\(entity, state\)/);
});

test('authored bodies never draw a fallback material and a compile miss links synchronously once', () => {
  assert.match(bloomSource, /presentedColor && !authoredDrawBody\(object\)/);
  assert.match(bloomSource, /correct material links once here[\s\S]*never hide the body, and never paint an authored body/);
  assert.doesNotMatch(bloomSource, /COMPILE_REFUSAL_FAIL_OPEN_MS\) \{\s*renderer\.__sfCompileRefusalCount/);
});
