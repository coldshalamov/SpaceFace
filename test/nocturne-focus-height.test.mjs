import test from 'node:test';
import assert from 'node:assert/strict';
import { Group, PerspectiveCamera, Scene } from 'three';
import { NocturneRuntime } from '../src/render/nocturne/runtime.js';
import { NocturneHeadlightSources } from '../src/render/nocturne/headlightSources.js';
import { NocturneRegistry } from '../src/render/nocturne/registry.js';

const membrane = { toLocal(p, out) { out.x = p.x - 1000; out.z = p.z - 2000; return out; } };
const ship = (id, x, y) => ({ id, type: 'ship', alive: true, pos: { x: 1000 + x, y, z: 2000 } });

test('two pooled lights favour a hit at the drawn pilot height over coincident floor flashes', () => {
  const scene = new Scene();
  const pilot = ship(1, 30, 120);
  const state = { mode: 'flight', settings: { video: { nocturneShadows: false } }, playerId: 1,
    entities: new Map([[1, pilot]]), entityList: [pilot], render: { scene }, simTime: 1 };
  const renderer = { shadowMap: { enabled: false }, toneMappingExposure: 1 };
  const runtime = new NocturneRuntime({ scene, renderer, state });
  const camera = new PerspectiveCamera(60, 1, 1, 2000);
  camera.position.set(30, 50, 280);
  camera.lookAt(30, 50, 0);
  const root = new Group();
  root.position.set(30, 100, 0);
  scene.add(root);
  const meshes = new Map([[pilot.id, root]]);
  const winners = () => {
    runtime.prepare(.25, camera, membrane, meshes, false);
    return runtime.director.slots.filter(s => s.light.intensity > 0).map(s => s.source.id);
  };
  try {
    for (const id of ['hit', 'floor-a', 'floor-b']) {
      const source = runtime.registry.register(id, { type: 'point', priority: 3, intensity: 120, range: 18 });
      source.position.set(30, id === 'hit' ? 100 : 0, 0);
    }
    const first = winners();
    assert.equal(first.length, 2);
    assert.ok(first.includes('hit'));
    root.position.y = 0;
    assert.deepEqual(winners().sort(), ['floor-a', 'floor-b'], 'displayed zero wins over the newer simulation pose');
    meshes.clear();
    pilot.pos.y = -100;
    runtime.registry.get('hit').position.y = -100;
    assert.ok(winners().includes('hit'), 'unmounted pilot retains height across XZ origin conversion');
    delete pilot.pos.y;
    assert.deepEqual(winners().sort(), ['floor-a', 'floor-b']);
  } finally { runtime.dispose(); }
});

test('traffic lamps rank in 3D and a replacement pilot with the same ID immediately gets the headlight', () => {
  const player = ship(1, 0, 100), wing = ship(2, 5, 99), below = ship(3, 1, 0);
  const state = { playerId: 1, entities: new Map([[1, player], [2, wing], [3, below]]) };
  const lights = new NocturneHeadlightSources(new NocturneRegistry(), { capacity: 2 });
  try {
    lights.update(state, .25, membrane);
    const [pilot, other] = lights.rows;
    assert.equal(other.entity, wing);
    const replacement = ship(1, 1, -13);
    state.entities.set(1, replacement);
    lights.update(state, .016, membrane);
    assert.equal(pilot.entity, replacement);
    assert.ok(pilot.source.enabled);
    assert.equal(pilot.source.position.y, -13 + lights.look.height);
    assert.equal(other.entity, below);
    wing.pos.y = -13;
    lights.update(state, .016, membrane);
    assert.equal(other.entity, below, 'normal frames keep the existing traffic selection cadence');
    lights.update(state, .25, membrane);
    assert.equal(other.entity, wing);
  } finally { lights.dispose(); }
});
