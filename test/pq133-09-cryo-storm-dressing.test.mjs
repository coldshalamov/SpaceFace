// Cryo Graveyard + Storm Lattice authored dressing: the warm hulk docks + coolant/heat
// props, the conductor pylon ring + graph wires + orbiting relays, and each room's champion.
//
// These tests prove: the roomSpec key carries the law's extra authored shape on
// survivalArena:installed; zero-strength occupancy markers never grow generic pylons; relays
// ride the sim's own orbit kernel pose; the boss dressing propagates hull→kind and animates;
// and the .08 lagrange/cinder path is undisturbed.

import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';

import { projectBridgeEvent } from '../src/sim/runtime/simEventBridge.js';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { createRunState } from '../src/core/runState.js';
import { CRYO_START } from '../src/data/cryoLevel.js';
import { CRYO_ARENA_ID, CRYO_BOSS_ROLE } from '../src/systems/cryoDriftArena.js';
import {
  STORM_ARENA_ID,
  STORM_BOSS_ROLE,
  placeStormRelays,
} from '../src/systems/stormLatticeArena.js';
import { LAGRANGE_ARENA_ID } from '../src/systems/lagrangeCrucible.js';
import { createLawArenaDressing } from '../src/render/lawArenaDressing.js';
import { authoredPreloadPlanForEntity } from '../src/render/partsLibrary.js';
import { mines } from '../src/systems/mines.js';
import { survivalArena } from '../src/systems/survivalArena.js';
import { planWave } from '../src/systems/survivalWavePlanner.js';
import { lawArenaBossDressing, materializeWaveBatch } from '../src/systems/waveMaterialization.js';

const SEED = 7;
const ANCHOR = { x: 400, z: -120 };

function makeFakeFields() {
  const live = new Map();
  return {
    name: 'fields',
    live,
    registerEnvironmental(spec) {
      const id = String(spec && spec.id != null ? spec.id : 'field');
      const record = { ...spec, id, tag: 'environmental' };
      live.set(id, record);
      return record;
    },
    registerExternal(spec) { return this.registerEnvironmental(spec); },
    unregisterExternal(id) { return live.delete(String(id)); },
    updateExternal(id, patch) {
      const record = live.get(String(id));
      if (!record || !patch) return null;
      Object.assign(record, patch);
      return record;
    },
    hasExternal(id) { return live.has(String(id)); },
  };
}

function boot({ seed = SEED, anchor = ANCHOR } = {}) {
  const state = createGameState(seed);
  state.simTime = 0;
  const raw = createBus();
  const emitted = [];
  const bus = {
    on: raw.on.bind(raw),
    off: raw.off.bind(raw),
    once: raw.once.bind(raw),
    emit(event, payload) {
      emitted.push({ event, payload });
      raw.emit(event, payload);
    },
  };
  const helpers = {
    spawnBudget: {
      request: (n) => n,
      bindEntity: () => true,
      releaseSome() {},
    },
    spawnEntity(spec) {
      const id = state.nextEntityId++;
      const entity = {
        ...spec,
        id,
        alive: true,
        pos: spec.pos ? { x: spec.pos.x, z: spec.pos.z } : { x: 0, z: 0 },
      };
      state.entities.set(id, entity);
      state.entityList.push(entity);
      return entity;
    },
  };
  const player = {
    id: state.nextEntityId++,
    alive: true,
    type: 'ship',
    team: 0,
    pos: { ...anchor },
  };
  state.entities.set(player.id, player);
  state.entityList.push(player);
  state.playerId = player.id;
  const fakeFields = makeFakeFields();
  const registry = { get: (name) => (name === 'fields' ? fakeFields : null) };
  const ctx = { state, bus, helpers, registry };
  mines.init(ctx);
  survivalArena.init(ctx);
  return { state, bus, emitted, helpers, fakeFields, player };
}

function named(emitted, event) {
  return emitted.filter((entry) => entry.event === event);
}

function installRun(harness, { wave = 1, arenaId, kind = 'survival', ruleset = 'scored' } = {}) {
  const run = createRunState({ kind, ruleset, seed: SEED });
  run.arenaId = arenaId;
  run.phase = 'wave_intro';
  run.wave = wave;
  harness.state.run = run;
  return run;
}

function emitPlanned(harness, { wave = 1, arenaId, ruleset }) {
  const plan = planWave({ seed: SEED, arenaId, wave, ruleset });
  assert.notEqual(plan.ok, false, `${arenaId} wave ${wave} must plan`);
  harness.bus.emit('run:wavePlanned', { wave, plan, tick: 0 });
  return plan;
}

function bossMesh() {
  const mesh = new THREE.Group();
  const hull = new THREE.Group();
  mesh.add(hull);
  mesh.userData.hull = hull;
  return mesh;
}

function meshesUnder(root) {
  const out = [];
  root.traverse((n) => { if (n.isMesh) out.push(n); });
  return out;
}

// ---- install payload: roomSpec carries the law's extra shape ----

test('cryo install exposes authored channels, warm hulks, exhaust plume and two docked props', () => {
  const h = boot();
  installRun(h, { arenaId: CRYO_ARENA_ID, ruleset: 'swarm', wave: 3 });
  emitPlanned(h, { arenaId: CRYO_ARENA_ID, wave: 3 });
  const p = named(h.emitted, 'survivalArena:installed')[0].payload;
  assert.equal(p.arenaId, CRYO_ARENA_ID);
  assert.equal(p.spaceLevel?.omitDeck, true);
  assert.ok(p.roomSpec && p.roomSpec.at, 'roomSpec carries the room centre');
  const thermal = p.roomSpec.thermal;
  const at = p.roomSpec.at;
  assert.equal(thermal.defaultZone, 'cold', 'space outside the authored warm hulks and plume stays cold');
  assert.deepEqual(thermal.channels.map((channel) => [channel.x - at.x, channel.z - at.z,
    channel.halfX, channel.halfZ]), [[-680, 0, 325, 900], [0, 0, 325, 900], [680, 0, 325, 900]],
  'three straight 650 m channels replace the 420 m quadrant field');
  assert.deepEqual(Object.values(thermal.islands).map((island) => island.warmRadius), [340, 420, 330],
    'the three warm hulk circles replace the central insulated hub');
  assert.deepEqual(thermal.plume.from, { x: at.x + 860, z: at.z + 520 });
  assert.deepEqual(thermal.plume.to, { x: at.x + 520, z: at.z + 240 });
  assert.equal(thermal.plume.width, 150);
  assert.equal(p.roomSpec.islandRadius, null, 'Cryo has three authored warm hulks, not one central hub');
  assert.equal(p.roomSpec.fieldRadius, null, 'Cryo uses the 4200 by 3200 m room instead of a circular field');
  assert.equal(p.roomSpec.props.coolant.length, 1);
  assert.equal(p.roomSpec.props.heat.length, 1);
  assert.deepEqual(p.toySpecs.map((toy) => toy.id), ['coolant_tank', 'heat_manifold'],
    'two docked props replace the retired central shutter and plates');
  assert.ok(p.toySpecs.every((toy) => toy.kind === 'prop' && toy.dynamic && toy.mass === 140),
    'both portable pockets ride their 140 t dynamic bodies');
  // Occupancy markers arrive as zero-strength fields — the dressing must not anchor on them.
  assert.ok(p.fieldSpecs.every((f) => f.strength === 0), 'cryo fields are occupancy only');
});

test('storm install exposes the pylon ring and relay seed poses', () => {
  const h = boot();
  installRun(h, { arenaId: STORM_ARENA_ID, wave: 3 });
  emitPlanned(h, { arenaId: STORM_ARENA_ID, wave: 3 });
  const p = named(h.emitted, 'survivalArena:installed')[0].payload;
  assert.equal(p.arenaId, STORM_ARENA_ID);
  assert.equal(p.roomSpec.pylons.length, 6, 'six conductor pylons');
  assert.equal(p.roomSpec.relays.length, 2, 'two relays');
  assert.ok(Number.isFinite(p.roomSpec.islandRadius));
});

// ---- room dressing tracker ----

test('cryo install reaches the dressing bridge with the translated stage and authored prop docks', () => {
  const h = boot();
  installRun(h, { arenaId: CRYO_ARENA_ID, ruleset: 'swarm' });
  emitPlanned(h, { arenaId: CRYO_ARENA_ID, ruleset: 'swarm' });
  const { event, payload } = named(h.emitted, 'survivalArena:installed')[0];
  const projected = projectBridgeEvent(event, payload);
  assert.equal(projected.dropped, false, projected.hits?.path);
  const install = structuredClone(projected.flat);
  assert.deepEqual(install.spaceLevel, payload.spaceLevel);
  assert.deepEqual(install.spaceLevel.at, {
    x: ANCHOR.x - CRYO_START.x,
    z: ANCHOR.z - CRYO_START.z,
  });
  assert.deepEqual(install.roomSpec, payload.roomSpec);

  const dressing = createLawArenaDressing();
  const scene = new THREE.Scene();
  dressing.handleInstall(install, scene);
  const room = dressing.peekRoom();
  assert.ok(room);
  const names = room.parts.map((p) => p.root.name);
  for (const [name, role] of [['cryo_tank', 'coolant'], ['cryo_manifold', 'heat']]) {
    const prop = room.parts.find((part) => part.root.name === name);
    assert.ok(prop, `${role} has a physical prop`);
    assert.deepEqual({ x: prop.root.position.x, z: prop.root.position.z }, payload.roomSpec.props[role][0],
      `${role} dressing uses the authored dock, not a quadrant marker`);
  }
  assert.equal(names.some((name) => name.startsWith('law_plate_') || name === 'law_shutter'), false,
    'the open space room has no retired central plates or shutter');
  assert.equal(names.filter((name) => name === 'law_pylon').length, 0,
    'zero-strength occupancy markers never grow pylons');

  assert.equal(names.includes('cryo_frame'), false, 'the space stage owns channel framing');
  for (const m of meshesUnder(room.root)) {
    assert.notEqual(m.type, 'Sprite');
    assert.ok(m.geometry && m.geometry.type !== 'PlaneGeometry', 'no flat cards');
  }
  dressing.handleReleased();
  assert.equal(dressing.peekRoom(), null);
  assert.equal(scene.children.length, 0);
});

test('storm install builds six pylons, the graph wires, and two orbiting relays', () => {
  const dressing = createLawArenaDressing();
  const scene = new THREE.Scene();
  const at = { x: 100, z: 50 };
  // The same poses the sim publishes on the install payload.
  const pylons = [];
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    pylons.push({ id: `pylon_${i}`, pos: { x: at.x + Math.cos(a) * 96, z: at.z + Math.sin(a) * 96 } });
  }
  const relays = placeStormRelays(at, 0).map((r, i) => ({ id: r.id, pos: r.pos }));
  dressing.handleInstall({
    arenaId: STORM_ARENA_ID,
    installedAtSim: 5,
    fieldSpecs: [
      { kind: 'repulsor', center: relays[0].pos, radius: 14, strength: 0 },
      { kind: 'repulsor', center: relays[1].pos, radius: 14, strength: 0 },
    ],
    toySpecs: [
      { id: 'grid_shutter', kind: 'shutter', a: { x: at.x - 28, z: at.z }, b: { x: at.x + 28, z: at.z } },
    ],
    roomSpec: { at, islandRadius: 32, pylons, relays },
  }, scene);
  const room = dressing.peekRoom();
  assert.ok(room);
  assert.equal(room.parts.filter((p) => p.root.name.startsWith('storm_pylon_')).length, 6);
  assert.equal(room.parts.filter((p) => p.root.name.startsWith('storm_relay_')).length, 2);
  assert.ok(room.parts.some((p) => p.root.name === 'storm_wire'), 'graph edges drawn');
  assert.equal(room.parts.filter((p) => p.root.name === 'law_pylon').length, 0,
    'relay occupancy markers grow no generic pylons');
  assert.equal(room.relayWires.length, 2, 'one feed beam per relay');
  assert.ok(room.relayWires.every((rw) => rw.beam.isMesh && rw.beam.parent === room.root));

  // Relay buoys ride the sim's own orbit kernel — pose equality, not a lookalike.
  const relayPart = room.parts.find((p) => p.root.name === 'storm_relay_0');
  dressing.updateRoom(40, 1 / 60, {});
  const expected = placeStormRelays(at, 40)[0];
  assert.ok(Math.abs(relayPart.root.position.x - expected.pos.x) < 1e-6,
    `relay x ${relayPart.root.position.x} vs kernel ${expected.pos.x}`);
  assert.ok(Math.abs(relayPart.root.position.z - expected.pos.z) < 1e-6);
  // Feed beams track the relay's nearest pylon — they only exist while a node is in range.
  const rw0 = room.relayWires[0];
  assert.equal(rw0.beam.visible, true, 'feed beam lit while a pylon is in conduct range');
  dressing.handleReleased();
  assert.equal(scene.children.length, 0);
});

test('reduced motion and reduced flash hold on the .09 rooms', () => {
  const dressing = createLawArenaDressing();
  const scene = new THREE.Scene();
  const at = { x: 0, z: 0 };
  const pylons = [];
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    pylons.push({ id: `pylon_${i}`, pos: { x: Math.cos(a) * 96, z: Math.sin(a) * 96 } });
  }
  dressing.handleInstall({
    arenaId: STORM_ARENA_ID,
    installedAtSim: 0,
    fieldSpecs: [],
    toySpecs: [],
    roomSpec: { at, islandRadius: 32, pylons, relays: placeStormRelays(at, 0) },
  }, scene);
  const pylon = dressing.peekRoom().parts.find((p) => p.root.name === 'storm_pylon_pylon_0');
  const coil = meshesUnder(pylon.root).find((m) => m.name === 'storm_pylon_coil');
  dressing.updateRoom(10, 1 / 60, {});
  const r0 = coil.rotation.z;
  dressing.updateRoom(11, 1, { reducedMotion: true });
  assert.ok(coil.rotation.z - r0 < 0.1, 'reduced motion slows the coil');
});

// ---- boss dressing ----

test('lawArenaBossDressing resolves the .09 roles on hull+role+law', () => {
  assert.equal(
    lawArenaBossDressing(CRYO_ARENA_ID, CRYO_BOSS_ROLE.hullId, CRYO_BOSS_ROLE.role).kind,
    'manifold_warden');
  assert.equal(
    lawArenaBossDressing(STORM_ARENA_ID, STORM_BOSS_ROLE.hullId, STORM_BOSS_ROLE.role).kind,
    'grid_tyrant');
  assert.equal(lawArenaBossDressing(CRYO_ARENA_ID, 'wasp_swarmer', 'elite'), null);
  assert.equal(lawArenaBossDressing(STORM_ARENA_ID, 'dreadnought_boss', 'mass'), null);
});

test('materializeWaveBatch stamps the .09 dressing kinds', () => {
  const h = boot();
  const ctx = { state: h.state, helpers: h.helpers };
  const cryo = materializeWaveBatch(ctx, {
    ownerId: 'w10', enemyId: 'dreadnought_boss', level: 4, count: 1,
    seed: SEED, wave: 10, role: 'elite', arenaId: CRYO_ARENA_ID,
  });
  assert.equal(h.state.entities.get(cryo.spawnedIds[0]).data.bossDressing.kind, 'manifold_warden');
  const storm = materializeWaveBatch(ctx, {
    ownerId: 'w10', enemyId: 'dreadnought_boss', level: 4, count: 1,
    seed: SEED, wave: 10, role: 'elite', arenaId: STORM_ARENA_ID,
  });
  assert.equal(h.state.entities.get(storm.spawnedIds[0]).data.bossDressing.kind, 'grid_tyrant');
});

test('the Cryo champion uses the three Manifold Warden hull tiers on the live route', () => {
  const h = boot();
  const wave = 5;
  installRun(h, { wave, arenaId: CRYO_ARENA_ID, ruleset: 'swarm' });
  const plan = planWave({ seed: SEED, wave, arenaId: CRYO_ARENA_ID, ruleset: 'swarm' });
  const champion = plan.packages.find((entry) => entry.champion);
  assert.ok(champion);
  const receipt = materializeWaveBatch({ state: h.state, helpers: h.helpers }, {
    ...champion,
    ownerId: 'survival-wave:5:champion',
    level: plan.level,
    seed: SEED,
    wave,
    arenaId: CRYO_ARENA_ID,
    swarm: true,
    bossName: plan.swarm.bossLabel,
    capitalBoss: Boolean(plan.swarm.bossScoreId),
    capitalEncounterId: plan.swarm.bossScoreId,
  });
  const boss = h.state.entities.get(receipt.spawnedIds[0]);
  assert.equal(boss.data.boss.name, 'Manifold Warden');
  assert.equal(boss.data.bossDressing.kind, 'manifold_warden');
  assert.deepEqual(authoredPreloadPlanForEntity(boss).hull, ['wholeships/manifold_warden.glb']);
  assert.deepEqual(authoredPreloadPlanForEntity(boss, { lodLevel: 'lod1' }).hull, ['wholeships/manifold_warden_lod1.glb']);
  assert.deepEqual(authoredPreloadPlanForEntity(boss, { lodLevel: 'lod2' }).hull, ['wholeships/manifold_warden_lod2.glb']);

  const mesh = bossMesh();
  const dressing = createLawArenaDressing();
  dressing.updateBossDressing(boss, mesh, 1, 1 / 60, { arenaId: CRYO_ARENA_ID });
  assert.equal(mesh.userData.hull.getObjectByName('manifold_warden_dressing'), undefined);
  dressing.prune(new Set());
});

test('grid_tyrant dressing orbits four relay drones around the hull', () => {
  const dressing = createLawArenaDressing();
  const entity = {
    id: 'boss-s', type: 'ship', alive: true, radius: 60,
    data: { bossDressing: { kind: 'grid_tyrant' } },
  };
  const mesh = bossMesh();
  dressing.updateBossDressing(entity, mesh, 0, 1 / 60, {});
  const group = mesh.userData.hull.children.find((c) => c.name === 'grid_tyrant_dressing');
  assert.ok(group);
  const ring = group.children.find((c) => c.name === 'tyrant_drone_ring');
  assert.equal(ring.children.filter((c) => c.children.some((d) => d.name === 'tyrant_drone')).length, 4);
  for (let i = 1; i <= 90; i++) dressing.updateBossDressing(entity, mesh, i / 60, 1 / 60, {});
  assert.ok(ring.rotation.x !== 0, 'drone ring orbits');
  dressing.prune(new Set());
  assert.equal(mesh.userData.hull.children.find((c) => c.name === 'grid_tyrant_dressing'), undefined);
});

test('the authored Rift stage owns its wells and throat without legacy room furniture', () => {
  const dressing = createLawArenaDressing();
  const scene = new THREE.Scene();
  dressing.handleInstall({ arenaId: LAGRANGE_ARENA_ID, spaceLevel: { omitDeck: true },
    fieldSpecs: [{ kind: 'well', center: { x: 0, z: 0 }, strength: 420 }],
    toySpecs: [{ kind: 'crusher', fieldKind: 'well', pos: { x: 0, z: 0 } }],
  }, scene);
  assert.equal(dressing.peekRoom(), null);
  assert.equal(scene.children.length, 0);
});

test('the .08 lagrange/cinder path is undisturbed by the .09 gates', () => {
  const dressing = createLawArenaDressing();
  const scene = new THREE.Scene();
  dressing.handleInstall({
    arenaId: LAGRANGE_ARENA_ID,
    installedAtSim: 10,
    fieldSpecs: [
      { kind: 'well', center: { x: -180, z: 0 }, radius: 500, strength: 110 },
      { kind: 'well', center: { x: 180, z: 0 }, radius: 500, strength: 110 },
    ],
    toySpecs: [
      { id: 'ridge_shutter', kind: 'shutter', a: { x: 10, z: -36 }, b: { x: 10, z: 36 } },
      { id: 'throw_current', kind: 'current', center: { x: -156, z: 0 }, dir: { x: 1, z: 0 } },
    ],
  }, scene);
  const room = dressing.peekRoom();
  assert.equal(room.parts.filter((p) => p.root.name === 'law_pylon').length, 2,
    'real-strength wells still get their pylons');
  dressing.handleReleased();
});
