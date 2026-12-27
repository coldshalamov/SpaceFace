import test from 'node:test';
import assert from 'node:assert/strict';
import { Group, Scene } from 'three';
import { NocturneContent } from '../src/render/nocturne/content.js';
import { NocturneRegistry } from '../src/render/nocturne/registry.js';

function fixture() {
  const scene = new Scene(), registry = new NocturneRegistry(), content = new NocturneContent(registry);
  const state = { playerId: 1, entities: new Map(), simTime: 1 };
  const meshes = new Map();
  function mount(id, y) {
    const root = new Group(), socket = new Group();
    root.userData.nocturne = { lights: [{ id: 'lamp', profile: 'shop_amber', socket: 'Lamp' }] };
    root.position.y = y;
    socket.name = 'Lamp';
    root.add(socket);
    scene.add(root);
    meshes.set(id, root);
    return root;
  }
  function spawn(id, y) {
    state.entities.set(id, { id, type: 'ship', alive: true, pos: { x: 0, y, z: 0 } });
    return mount(id, y);
  }
  function update(dt = .016) {
    state.simTime += dt;
    content.update(state, dt, null, { meshes });
    registry.tick(dt);
  }
  const lamp = id => registry.get('nocturne:entity:' + id + ':lamp');
  spawn(1, 10);
  spawn(2, 15);
  update(.25);
  return { content, state, meshes, registry, spawn, mount, update, lamp };
}

test('pilot light rebinds to a new root, graft and same-ID life without disturbing retained lamps', () => {
  const { content, state, mount, update, lamp } = fixture();
  try {
    const old = lamp(1), other = lamp(2);
    const root = mount(1, 20); // Stale root still visible during the handoff.
    update();
    assert.equal(old.registered, false);
    assert.equal(lamp(1).position.y, 20);
    assert.equal(lamp(1).intensity * lamp(1).gain, 2800);
    root.remove(root.children[0]);
    const next = new Group();
    next.name = 'Lamp';
    next.position.y = -4;
    root.add(next);
    root.userData.__socketCache = new Map();
    update();
    assert.equal(lamp(1).position.y, 16);
    const prior = lamp(1);
    state.entities.set(1, { ...state.entities.get(1), occupantGeneration: 2 });
    update();
    assert.equal(prior.registered, false);
    assert.equal(lamp(1).intensity * lamp(1).gain, 2800);
    assert.equal(lamp(2), other);
    const scans = content.diagnostics.census;
    next.position.y = 5;
    update();
    assert.equal(lamp(1).position.y, 25);
    assert.equal(content.diagnostics.census, scans);
  } finally { content.dispose(); }
});

test('a climbing pilot keeps nearby lamps, lifted fallback sockets and a current shadow footprint', () => {
  const registry = new NocturneRegistry(), content = new NocturneContent(registry, { maxOwners: 2 });
  const ship = (id, y, x) => ({ id, type: 'ship', alive: true, pos: { x, y, z: 3 },
    data: { nocturne: { lights: [{ id: 'lamp', profile: 'shop_amber', offset: [1, 2, 0] }] } } });
  const pilot = ship(1, 40, 10);
  const state = { playerId: 1, simTime: 1, entities: new Map([[1, pilot], [2, ship(2, -40, 10)], [3, ship(3, 40, 12)]]) };
  const membrane = { toLocal(pos, out) { out.x = pos.x - 4; out.z = pos.z - 17; } };
  const frame = () => { content.update(state, .25, membrane); registry.tick(.25); };
  try {
    frame();
    assert.deepEqual([...content.records.keys()], [1, 3]);
    const light = registry.get('nocturne:entity:1:lamp');
    assert.deepEqual(light.position.toArray(), [7, 42, -14]);
    const start = content.casterEpoch;
    pilot.pos.y--;
    frame();
    assert.equal(light.position.y, 41);
    assert.equal(content.casterEpoch, start + 1);
    frame();
    assert.equal(content.casterEpoch, start + 1);
    pilot.bank = .7;
    frame();
    assert.equal(content.casterEpoch, start + 2);
  } finally { content.dispose(); }
});

test('death camera retires missing lamps, keeps surviving sockets live, and relights the first respawn frame', () => {
  const { content, state, meshes, registry, spawn, update, lamp } = fixture();
  try {
    const old = lamp(1), other = lamp(2);
    state.entities.delete(1);
    meshes.get(2).position.y = 23;
    update(.25);
    assert.equal(old.registered, false);
    assert.equal(other.position.y, 23);
    assert.equal(other.enabled, true);
    state.entities.delete(2);
    update(.25);
    assert.equal(registry.size, 0);
    assert.equal(content.sourceCount, 0);
    spawn(1, -40);
    update();
    assert.equal(lamp(1).position.y, -40);
    assert.equal(lamp(1).intensity * lamp(1).gain, 2800);
    assert.equal(registry.size, 1);
    content.clear();
    assert.equal(registry.size, 0);
  } finally { content.dispose(); }
});
