import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createBus } from '../src/core/eventBus.js';
import { holdfastClampSpot } from '../src/characters/holdfastRules.js';
import { HOLDFAST } from '../src/data/holdfast.js';
import { KEPLER_DECK as deck, keplerWireZ } from '../src/data/keplerDeck.js';
import { TRITON_WAKE } from '../src/data/tritonWake.js';
import { TALLYHO as rail } from '../src/data/tallyho.js';
import { createTallyho } from '../src/systems/tallyho.js';
import { SHEPHERD12 } from '../src/data/shepherd12.js';
import { NocturneRegistry } from '../src/render/nocturne/registry.js';
import { shepherd12Spec, shepherd12MemberSpec, shepherd12FragmentSpec } from '../src/systems/shepherd12.js';
import { shepherd12FragmentSpot, shepherd12Cast } from '../src/characters/shepherd12Rules.js';
import { createHoldfast, holdfastSpec, holdfastSpireSpec, holdfastFragmentSpec } from '../src/systems/holdfast.js';
import { applyDomainPathUpdate, createDomainDiffer } from '../src/sim/runtime/simReadModel.js';
import { disposeFrontierLandmark, presentFrontierLandmark } from '../src/render/frontierLandmarkView.js';

function view(site) {
  const origin = site.post || site.start || site.flockCenter;
  const scene = new THREE.Scene();
  const pilot = { id: 1, pos: { ...origin }, alive: true };
  const state = {
    playerId: pilot.id, player: {}, mode: 'flight', run: { kind: 'adventure' },
    world: { currentSectorId: site.sectorId, frameOrigin: { ...origin } },
    story: { flags: {} }, settings: { video: {} }, missions: { active: [] },
    entities: new Map([[pilot.id, pilot]]), entityList: [pilot],
  };
  const add = (spec) => {
    const e = { ...spec, alive: true, id: state.entityList.length + 1 };
    state.entities.set(e.id, e);
    state.entityList.push(e);
    return e;
  };
  const r = { state, scene };
  let now = 0;
  function frame(at = (now += .25)) {
    presentFrontierLandmark(r, at);
    if (!r._frontierLandmark) return null;
    const { mesh } = r._frontierLandmark;
    assert.ok(mesh.count <= mesh.instanceMatrix.count);
    assert.ok(mesh.instanceMatrix.array.every(Number.isFinite));
    return mesh;
  }
  return { r, scene, state, pilot, add, frame };
}

function countInk(mesh, hex) {
  const color = new THREE.Color();
  let matches = 0;
  for (let i = 0; i < mesh.count; i++) {
    mesh.getColorAt(i, color);
    if (color.getHex() === hex) matches++;
  }
  return matches;
}

test('Haumea jaws read the actual catch, occupancy, crack and uncollected fragment in one draw', () => {
  const { r, scene, state, pilot, add, frame } = view(HOLDFAST);
  const robot = add(holdfastSpec());
  const stock = Array.from({ length: 6 }, (_, i) => add(holdfastSpireSpec(i)));
  const pad = holdfastClampSpot(0);
  const mesh = frame();
  assert.equal(mesh.visible, true);
  assert.equal(scene.children.length, 1);
  assert.equal(countInk(mesh, 0xfffef1), 0);
  const e = stock[0];
  state.player.tether = { active: true, targetId: e.id };
  e.pos = { x: pad.x, z: pad.z - 90 };
  e.vel.z = -100;
  assert.equal(countInk(frame(), 0xfffef1), 0);
  e.vel.z = 100;
  assert.ok(countInk(frame(), 0xfffef1) >= 16);
  pilot.pos.y = -19.9;
  const top = frame().instanceMatrix.array.slice();
  pilot.pos.y = -20.1;
  assert.ok(frame().instanceMatrix.array.every((n, i) => Math.abs(n - top[i]) < .5), 'continuous descent');
  pilot.pos.y = -63;
  assert.ok(countInk(frame(), 0xfffef1) >= 16);
  state.story.flags[HOLDFAST.crackFlag] = 50;
  assert.equal(countInk(frame(), 0xff5c36), 10);
  for (let i = 0; i < 4; i++) {
    Object.assign(stock[i].data, { holdfastAnchored: true, holdfastClamp: i });
  }
  assert.equal(countInk(frame(), 0xfffef1), 0);
  assert.ok(countInk(mesh, 0x66ffac) > 60);
  const before = countInk(mesh, 0xffb142);
  const piece = add(holdfastFragmentSpec(HOLDFAST.post, robot.id, 10));
  assert.ok(countInk(frame(), 0xffb142) > before);
  piece.data.trialConsumed = true;
  assert.equal(countInk(frame(), 0xffb142), before);
  state.world.frameOrigin.x += 311;
  assert.equal(frame().position.x, -311);
  state.world.currentSectorId = 'sector_helios';
  assert.equal(frame(), null);
  assert.equal(r._frontierLandmark, null);
  assert.equal(scene.children.length, 0);
});

test('worker projection carries a seated, dislodged or replaced spire without respawning its mesh', () => {
  const { state, add, frame } = view(HOLDFAST);
  add(holdfastSpec());
  const ice = add(holdfastSpireSpec(0));
  ice.occupantGeneration = 47;
  const server = { ...state, world: { ...state.world, activeSector: {} }, tick: 1, simTime: 0 };
  const spire = { ...ice, data: { ...ice.data }, pos: holdfastClampSpot(0) };
  server.entityList = server.entityList.map(e => e === ice ? spire : e);
  const owner = createHoldfast(), differ = createDomainDiffer(), domains = new Map();
  owner.init({ state: server });
  function publish() {
    owner.update(.5, server);
    for (let i = 0; i < 15; ++i) {
      const changes = differ.diff(server, server.tick++).updates;
      for (const u of changes) applyDomainPathUpdate(domains, structuredClone(u));
    }
    state.world.activeSector = domains.get('world.activeSector');
    return countInk(frame(), 0x66ffac);
  }
  assert.ok(publish() > 20);
  assert.equal(ice.data.holdfastAnchored, undefined, 'spawn metadata remains a snapshot');
  ice.occupantGeneration = 48;
  assert.equal(countInk(frame(), 0x66ffac), 0, 'recycled id');
  ice.occupantGeneration = 47;
  spire.pos = { ...ice.pos };
  assert.equal(publish(), 0);
  Object.assign(ice.data, { holdfastAnchored: true, holdfastClamp: 0 });
  state.player.tether = { active: true, targetId: ice.id };
  ice.pos = holdfastClampSpot(0);
  ice.pos.z -= 75;
  ice.vel.z = 100;
  assert.ok(countInk(frame(), 0xfffef1) >= 16, 'an old seated spawn can be caught again after slipping');
  owner.destroy();
});

test('Wake lighting stays local, binds the live foil and stops travelling with reduced motion', () => {
  const { r, state, pilot, add, frame, scene } = view(TRITON_WAKE);
  pilot.pos.x -= 3000;
  assert.equal(frame(), null);
  pilot.pos.x += 3000;
  const mesh = frame(), n = mesh.count;
  assert.ok(n > 0);
  const before = mesh.instanceMatrix.array.slice();
  assert.notDeepEqual(frame().instanceMatrix.array, before);
  state.settings.video.motionReduce = true;
  const resting = frame().instanceMatrix.array.slice();
  assert.deepEqual(frame().instanceMatrix.array, resting);
  const foil = add({ pos: { ...TRITON_WAKE.start }, vel: { x: 0, z: 0 }, data: { tritonFoil: true } });
  assert.ok(frame().count > n);
  foil.alive = false;
  assert.equal(frame().count, n);
  state.missions.active.push({ status: 'active', type: 'race', params: {} });
  assert.equal(frame().visible, false);
  disposeFrontierLandmark(r);
  assert.equal(scene.children.length, 0);
});

test('the Tide projects a live patrol shelter, brake approach and earned fragment in one draw', () => {
  const { r, pilot, state, frame, add, scene } = view(SHEPHERD12);
  r._nocturne = { registry: new NocturneRegistry() };
  const d = add(shepherd12Spec());
  const struts = Array.from({ length: SHEPHERD12.flockCount }, (_, i) => add(shepherd12MemberSpec(i)));
  const e = struts[0], theta = SHEPHERD12.strayBearingStart;
  const c = SHEPHERD12.flockCenter;
  pilot.pos = { x: e.pos.x - Math.cos(theta) * 90, z: e.pos.z - Math.sin(theta) * 90 };
  state.player.tether = { active: true, targetId: e.id };
  const mesh = frame(), low = countInk(mesh, 0xfffef1);
  assert.equal(scene.children.length, 1);
  assert.ok(mesh.count > 80 && mesh.count < 340);
  assert.ok(countInk(mesh, 0xff8129) >= 15);
  e.vel = { x: -100 * Math.cos(theta), z: -100 * Math.sin(theta) };
  assert.ok(shepherd12Cast(e, d));
  assert.ok(countInk(frame(), 0xfffef1) >= low + 11);
  pilot.pos.y = -63;
  frame();
  const color = new THREE.Color();
  for (let i = mesh.count - 6; i < mesh.count; ++i) {
    mesh.getColorAt(i, color);
    assert.equal(color.getHex(), 0xfffef1, 'a white cue stays ahead of the lowered nose');
    assert.equal(mesh.instanceMatrix.array[i * 16 + 13], -69);
  }
  d.pos = { x: c.x, z: c.z + SHEPHERD12.patrolRadius };
  assert.equal(shepherd12Cast(e, d), false);
  frame();
  for (let i = mesh.count - 6; i < mesh.count; ++i) {
    mesh.getColorAt(i, color);
    assert.equal(color.getHex(), 0xff8129, 'the moving patrol leaves the cast outside its shelter');
  }
  const green = countInk(mesh, 0x66ffac);
  e.pos = { ...c };
  e.vel = { x: 0, z: 0 };
  assert.ok(countInk(frame(), 0x66ffac) > green);
  state.player.tether.active = false;
  add(shepherd12FragmentSpec(shepherd12FragmentSpot(), d.id, 45));
  state.story.flags[SHEPHERD12.waitingFlag] = true;
  assert.ok(countInk(frame(), 0xffb142) > 0);
  delete state.story.flags[SHEPHERD12.waitingFlag];
  assert.equal(countInk(frame(), 0xffb142), 0);
  // The ring keeps its tags and its lamp when nobody is left to count it.
  d.alive = false;
  const ring = frame().count;
  assert.ok(ring > 30 && ring < 70);
  assert.equal(countInk(mesh, 0xffd49a), SHEPHERD12.ringPlaces - 1);
  assert.equal(r._nocturne.registry.size, 1);
  assert.deepEqual(r._nocturne.registry.sources[0].position.toArray(), [0, 24, 0]);
  state.mode = 'menu';
  frame();
  assert.equal(r._nocturne.registry.sources[0].enabled, false);
  disposeFrontierLandmark(r);
  assert.equal(r._nocturne.registry.size, 0);
});

test('Kepler · cable payout, low brackets and return arrows track worker state in a single draw', () => {
  const { state, pilot, scene, frame } = view(deck);
  pilot.occupantGeneration = 7;
  pilot.pos.z += deck.offset;
  assert.equal(frame(), null, 'no floating wires without the resident carrier');
  const port = { x: deck.start.x - 560, z: deck.start.z };
  const bag = {
    pois: [{ id: 77, poiId: deck.poiId, pos: { ...deck.start } }],
    stations: [{ stationId: 'station_kepler_scar', pos: port }],
  };
  const server = { ...state, world: { ...state.world, activeSector: bag }, tick: 1, simTime: 1 };
  const differ = createDomainDiffer(), domains = new Map();
  function publish() {
    for (let i = 0; i < 15; ++i) {
      for (const u of differ.diff(server, server.tick++).updates) {
        applyDomainPathUpdate(domains, structuredClone(u));
      }
    }
    state.world.activeSector = domains.get('world.activeSector');
    return frame(server.simTime);
  }
  const mesh = publish(), n = mesh.count;
  assert.equal(scene.children.length, 1);
  assert.ok(n > 80 && n < 200);
  assert.ok(countInk(mesh, 0xfffef1) > 10, 'in the middle catch window');
  assert.ok(countInk(mesh, 0xffb142) > 20);
  assert.equal(countInk(mesh, 0x66ffac), 0);
  const matrix = mesh.instanceMatrix.array;
  const gap = () => keplerWireZ(0, server.simTime) - deck.halfWidth / 2;
  assert.ok(Math.abs(matrix[14] - gap()) < .01);
  pilot.pos.y = -62;
  state.settings.video.motionReduce = true;
  server.simTime = 3;
  publish();
  assert.equal(matrix[13], -67);
  assert.ok(Math.abs(matrix[14] - gap()) < .01, 'real winches still move with reduced motion');
  assert.ok(countInk(mesh, 0x79faff) > 24);
  bag.keplerWire = { phase: 'catch', index: 0, id: 1, generation: 7 };
  pilot.pos.x += deck.wires[0] - 19;
  const held = countInk(publish(), 0x66ffac);
  assert.ok(held > 10);
  assert.equal(matrix[12], deck.wires[0] - 9.5, 'cable pays out to the live ship');
  pilot.occupantGeneration++;
  assert.equal(countInk(frame(), 0x66ffac), 0);
  pilot.occupantGeneration--;
  bag.keplerWire.phase = 'ready';
  assert.ok(countInk(publish(), 0x66ffac) > held);
  bag.keplerWire.phase = 'launch';
  assert.equal(countInk(publish(), 0x66ffac), 20);
  assert.equal(matrix[12], deck.wires[0], 'the wire falls back on launch');
  delete bag.keplerWire;
  assert.equal(countInk(publish(), 0x66ffac), 0);
  pilot.pos = { x: port.x, z: port.z + 70 };
  assert.equal(frame().count, n + 18, 'route around outbound traffic');
  state.nav = { autopilot: { active: true } };
  assert.equal(frame().count, n);
  state.missions.active.push({ status: 'active', type: 'race', params: {} });
  assert.equal(frame().visible, false);
  state.world.currentSectorId = 'sector_helios';
  assert.equal(frame(), null);
  assert.equal(scene.children.length, 0);
});

test('Rhea · the worker sends only live calls, with distinct marks for the hot lane, pursuit and rival', () => {
  const { state, scene, add, pilot, frame } = view(rail);
  const at = (x, z) => ({ x: rail.post.x + x, z: rail.post.z + z });
  pilot.pos = at(-647, -471);
  pilot.rot = 1.27;
  const bag = { id: rail.sectorId, gates: [{ to: 'sector_sker_haven', pos: at(-700, -500) }],
    hazards: [{ type: 'radiation', center: at(70, -80), radius: 720, intensity: .55 }] };
  const owner = createTallyho(), bus = createBus(), differ = createDomainDiffer(), domains = new Map();
  const server = { ...state, world: { ...state.world, activeSector: bag }, tick: 1, simTime: 1 };
  const q = add({ type: 'ship', team: 1, pos: at(-530, -606), vel: { x: 0, z: 0 },
    occupantGeneration: 6, data: { name: 'Raider', ai: { pirate: true } } });
  function publish() {
    for (let i = 0; i < 15; ++i) {
      for (const u of differ.diff(server, server.tick++).updates) {
        applyDomainPathUpdate(domains, structuredClone(u));
      }
    }
    state.world.activeSector = domains.get('world.activeSector');
    return frame(server.simTime);
  }
  assert.equal(frame(), null);
  owner.init({ state: server, helpers: { spawnEntity: add }, bus });
  const mesh = publish(), n = mesh.count;
  assert.equal(scene.children.length, 1);
  assert.ok(n > 45 && n < 260);
  const call = state.world.activeSector.tallyhoRail.calls[0];
  assert.equal(call.id, q.id);
  assert.equal(call.mark, undefined);
  assert.equal(call.bet, undefined);
  assert.ok(countInk(mesh, 0x79faff) > 8);
  assert.ok(countInk(mesh, 0xff8129) > 8);
  assert.equal(countInk(mesh, 0xfffef1), 4);
  pilot.pos.y = -58;
  assert.equal(countInk(frame(1), 0xfffef1), 6, 'a low pilot can follow the call over the nose');
  assert.equal(mesh.instanceMatrix.array[(mesh.count - 1) * 16 + 13], -65);
  const blue = countInk(mesh, 0x79faff);
  q.pos = at(-930, -220);
  assert.equal(countInk(frame(1), 0x79faff), blue - 2, 'outside blue the quarry is worth half');
  q.occupantGeneration++;
  assert.equal(countInk(frame(1), 0xfffef1), 0, 'no old call on a fresh hull');
  q.occupantGeneration--;
  q.pos = at(-530, -606);
  server.simTime += 22;
  owner.update(.5, server);
  assert.equal(countInk(publish(), 0xd093ff), 2);
  q.alive = false;
  bus.emit('entity:killed', { id: q.id, killerId: pilot.id, pos: { ...q.pos }, type: 'ship' });
  assert.equal(countInk(publish(), 0xfffef1), 0);
  assert.equal(countInk(mesh, 0xd093ff), 0);
  bag.hazards[0].intensity = 0;
  assert.equal(countInk(publish(), 0xff8129), 0);
  owner.destroy();
  assert.equal(publish().visible, false);
  state.world.currentSectorId = 'sector_helios';
  assert.equal(frame(), null);
  assert.equal(scene.children.length, 0);
});
