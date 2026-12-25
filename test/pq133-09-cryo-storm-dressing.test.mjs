// Cryo Graveyard authored dressing: the warm hulk docks + coolant/heat props and the room's
// champion. fh2-x-swarm-rooms-cut: Storm Lattice left Swarm, so its pylon ring, relays and
// Grid Tyrant dressing left this test with it.
//
// These tests prove: the roomSpec key carries the law's extra authored shape on
// survivalArena:installed; zero-strength occupancy markers never grow generic pylons; the boss
// dressing propagates hull→kind; and the .08 lagrange path is undisturbed.

import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';

import { projectBridgeEvent } from '../src/sim/runtime/simEventBridge.js';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { createRunState } from '../src/core/runState.js';
import { CRYO_START } from '../src/data/cryoLevel.js';
import { CRYO_ARENA_ID, CRYO_BOSS_ROLE } from '../src/systems/cryoDriftArena.js';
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
  // 955615f78a "Tow the Heat Core": heat prop drops to 70 t so it can be towed; coolant stays 140 t.
  assert.ok(p.toySpecs.every((toy) => toy.kind === 'prop' && toy.dynamic),
    'both portable pockets ride dynamic bodies');
  assert.deepEqual(p.toySpecs.map((toy) => toy.mass), [140, 70],
    'coolant rides its 140 t body; the towable heat core rides 70 t');
  // Occupancy markers arrive as zero-strength fields — the dressing must not anchor on them.
  assert.ok(p.fieldSpecs.every((f) => f.strength === 0), 'cryo fields are occupancy only');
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

// ---- boss dressing ----

test('lawArenaBossDressing resolves the .09 roles on hull+role+law', () => {
  assert.equal(
    lawArenaBossDressing(CRYO_ARENA_ID, CRYO_BOSS_ROLE.hullId, CRYO_BOSS_ROLE.role).kind,
    'manifold_warden');
  assert.equal(lawArenaBossDressing('storm_lattice', 'dreadnought_boss', 'elite'), null,
    'Storm Lattice left Swarm with its Grid Tyrant');
  assert.equal(lawArenaBossDressing(CRYO_ARENA_ID, 'wasp_swarmer', 'elite'), null);
});

test('materializeWaveBatch stamps the .09 dressing kinds', () => {
  const h = boot();
  const ctx = { state: h.state, helpers: h.helpers };
  const cryo = materializeWaveBatch(ctx, {
    ownerId: 'w10', enemyId: 'dreadnought_boss', level: 4, count: 1,
    seed: SEED, wave: 10, role: 'elite', arenaId: CRYO_ARENA_ID,
  });
  assert.equal(h.state.entities.get(cryo.spawnedIds[0]).data.bossDressing.kind, 'manifold_warden');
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

test('the .08 lagrange path is undisturbed by the .09 gates', () => {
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
