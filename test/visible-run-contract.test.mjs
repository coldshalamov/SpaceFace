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
const bloomSource = readFileSync(new URL('../src/render/bloom.js', import.meta.url), 'utf8');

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
