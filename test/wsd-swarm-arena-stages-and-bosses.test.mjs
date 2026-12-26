// Workstream D: lit 3D arena stages for the non-Foundry Swarm rooms + distinct arena boss identities.
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  ARENA_STAGE_DECK_Y,
  ARENA_STAGE_SPECS,
  STAGE_ARENA_IDS,
  isArenaStageEntry,
  createArenaStageSet,
  createArenaStagePrecompileGroup,
} from '../src/render/arenaSets/arenaStageSet.js';
import { createLawArenaDressing } from '../src/render/lawArenaDressing.js';
import * as THREE from 'three';
import { isRetiredSwarmRoom } from '../src/data/swarmLadder.js';
import { arenaBossIdentityFor, ARENA_BOSS_IDS } from '../src/data/arenaBossIdentities.js';
import { COMBAT_LAB_ARENAS } from '../src/data/combatLabSetups.js';
import { BOSS_HULL_BY_DRESSING_KIND } from '../src/data/wholeShipVisualIdentity.js';

const NON_FOUNDRY_ARENAS = COMBAT_LAB_ARENAS.map((a) => a.id).filter((id) => id !== 'helios_core');
// The rooms Swarm still flies beside the Foundry: the four retired law rooms left with their stages
// (fh2-x-billet-one-blow), and the Ceres and Tethys side rooms left the course before them.
const STAGE_ROOMS = NON_FOUNDRY_ARENAS.filter((id) => !isRetiredSwarmRoom(id));

function mockScene() {
  const children = new Set();
  return {
    add(obj) { children.add(obj); },
    remove(obj) { children.delete(obj); },
    has(obj) { return children.has(obj); },
  };
}

// ── Coverage: every non-Foundry arena has a spec; the Foundry never does ────

test('both non-Foundry Swarm rooms have stage specs; the Foundry and the retired rooms do not', () => {
  assert.deepEqual([...STAGE_ROOMS].sort(), ['cryo_drift', 'lagrange_crucible']);
  for (const id of STAGE_ROOMS) {
    assert.ok(ARENA_STAGE_SPECS[id], `missing stage spec for ${id}`);
    assert.ok(typeof ARENA_STAGE_SPECS[id].architecture === 'string');
  }
  assert.equal(ARENA_STAGE_SPECS.helios_core, undefined);
  for (const id of ['cinder_sluice', 'storm_lattice', 'asteroid_mill', 'the_hive', 'ceres_belt', 'tethys_hub']) {
    assert.equal(ARENA_STAGE_SPECS[id], undefined, `${id} left with its room`);
  }
  assert.deepEqual([...STAGE_ARENA_IDS].sort(), [...STAGE_ROOMS].sort());
});

test('stage specs are visually distinct — no two arenas share a palette', () => {
  const palettes = STAGE_ROOMS.map((id) => {
    const s = ARENA_STAGE_SPECS[id];
    return `${s.deck}/${s.trim}/${s.accent}`;
  });
  assert.equal(new Set(palettes).size, STAGE_ROOMS.length, 'every arena palette is unique');
});

test('isArenaStageEntry gates on event, arena and run kind', () => {
  assert.equal(isArenaStageEntry('swarm:arenaEntered', 'lagrange_crucible'), true);
  assert.equal(isArenaStageEntry('sector:enter', 'cryo_drift', 'survival'), true);
  assert.equal(isArenaStageEntry('sector:enter', 'cryo_drift', null), false, 'sector enter without a survival run is not an arena entry');
  assert.equal(isArenaStageEntry('swarm:arenaEntered', 'the_hive'), false, 'a retired room has no stage');
  assert.equal(isArenaStageEntry('swarm:arenaEntered', 'helios_core'), false, 'the Foundry is never a stage arena');
  assert.equal(isArenaStageEntry('sector:enter', 'helios_core', 'survival'), false);
  assert.equal(isArenaStageEntry('swarm:arenaEntered', 'unknown_arena'), false);
  assert.equal(isArenaStageEntry('unrelated:event', 'lagrange_crucible'), false);
});

// ── Stage construction, frame, dispose ───────────────────────────────────────

test('createArenaStageSet builds a valid scene graph below the flight plane for both rooms', () => {
  for (const id of STAGE_ROOMS) {
    const scene = mockScene();
    const set = createArenaStageSet(scene, id);
    assert.ok(set.root, `${id}: root exists`);
    assert.equal(scene.has(set.root), true, `${id}: root attached to scene`);
    assert.equal(set.arenaId, id);
    assert.equal(set.spec, ARENA_STAGE_SPECS[id]);
    // The two zero-g levels are open space: no deck, no sub-deck, no bay plates (R26).
    const space = id === 'lagrange_crucible' || id === 'cryo_drift';
    if (space) {
      assert.equal(set.omitDeck, true, `${id}: open space omits the deck`);
      assert.equal(set.root.children.some((c) => c.position.y === ARENA_STAGE_DECK_Y), false,
        `${id}: no deck group hangs below the flight plane`);
      assert.ok(set.root.children.length >= 3, `${id}: the room mounts its planet, gates and set dressing`);
    } else {
      // Deck geometry rides in a child group pinned below the flight plane.
      const deck = set.root.children.find((c) => c.position.y === ARENA_STAGE_DECK_Y);
      assert.ok(deck, `${id}: a deck group sits at y=${ARENA_STAGE_DECK_Y}`);
      assert.ok(deck.children.length >= 4, `${id}: the stage is not a bare slab (${deck.children.length} pieces)`);
    }
    set.dispose();
    assert.equal(scene.has(set.root), false, `${id}: dispose detaches the root`);
  }
});

test('Lagrange deck culling leaves calibrators, pulse, accessibility settings and lights live', () => {
  const scene = mockScene();
  const lights = new Set();
  const nocturne = { createLight() {
    const light = { position: new THREE.Vector3(), dispose() { lights.delete(light); } };
    lights.add(light);
    return light;
  } };
  const set = createArenaStageSet(scene, 'lagrange_crucible', { spaceRun: false, nocturne });
  const deck = set.root.getObjectByName('arena-stage-deck-lagrange_crucible');
  const rotors = deck.children.filter(obj => obj.name === 'lagrange-calibrator-rotor');
  const accent = rotors[0].children.find(obj => obj.material.emissive.getHex() !== 0).material;
  const steady = accent.emissiveIntensity;
  set.frame(0);
  set.root.updateMatrixWorld();
  const camera = new THREE.OrthographicCamera(-50, 50, 50, -50, 1, 600);
  camera.position.x = 2000;
  assert.equal(set.applyStaticSectorVisibility(camera), true);
  assert.ok(deck.children.filter(obj => obj.isInstancedMesh).every(mesh => !mesh.visible && !mesh.count));
  assert.equal(rotors.length, 2);
  assert.ok(rotors.every(rotor => rotor.visible && rotor.parent.visible));
  set.frame(0.1);
  const full = rotors[0].rotation.y;
  assert.ok(full * rotors[1].rotation.y < 0, 'the arms counter-rotate');
  assert.notEqual(accent.emissiveIntensity, steady);
  const before = [...lights].map(light => light.position.x);
  set.center.x += 100;
  set.frame(0.1, { motionReduce: true, flashReduce: true });
  const reduced = Math.abs(rotors[0].rotation.y - full);
  assert.ok(reduced > 0 && reduced < Math.abs(full));
  assert.equal(accent.emissiveIntensity, steady);
  assert.equal(lights.size, 3);
  assert.deepEqual([...lights].map(light => light.position.x), before.map(x => x + 100));
  set.dispose();
  assert.equal(lights.size, 0);
});

test('center follows root.position and frame(0) is safe', () => {
  const scene = mockScene();
  const set = createArenaStageSet(scene, 'cryo_drift');
  set.center.x = 120;
  set.center.z = -80;
  set.frame(0, {});
  assert.equal(set.root.position.x, 120);
  assert.equal(set.root.position.z, -80);
  assert.equal(set.root.position.y, 0, 'the root rides the world plane; only the deck hangs below');
  set.dispose();
});

test('dispose is idempotent and survives a headless/mock scene', () => {
  const scene = mockScene();
  const set = createArenaStageSet(scene, 'cryo_drift');
  set.dispose();
  assert.doesNotThrow(() => set.dispose());
});

test('unknown arena produces an empty inert group rather than throwing', () => {
  for (const id of ['helios_core', 'the_hive', 'ceres_belt']) {
    const scene = mockScene();
    const set = createArenaStageSet(scene, id);
    assert.ok(set.root, `${id}: a root still mounts`);
    assert.equal(set.spec, null, `${id}: no stage spec`);
    set.dispose();
  }
});

// ── Boss identities ─────────────────────────────────────────────────────────

test('arenaBossIdentityFor covers every non-Foundry arena the door can fly, across waves 10/20/30', () => {
  // The boss table names exactly the flyable rooms: the cut Ceres and Tethys rooms carry no row.
  assert.deepEqual([...ARENA_BOSS_IDS].sort(), [...NON_FOUNDRY_ARENAS].sort());
  for (const id of NON_FOUNDRY_ARENAS) {
    const w10 = arenaBossIdentityFor(id, 10);
    const w20 = arenaBossIdentityFor(id, 20);
    const w30 = arenaBossIdentityFor(id, 30);
    assert.ok(w10 && w20 && w30, `${id}: identity at every boss wave`);
    assert.equal(w10.arenaId, id);
    assert.equal(w10.act, 1);
    assert.equal(w20.act, 2);
    assert.equal(w30.act, 3);
    // escalation reads in the name
    assert.match(w20.label, /Overclocked/);
    assert.match(w30.label, /Apex/);
    assert.ok(w10.line.length > 10, `${id}: the entrance line is a real sentence`);
    assert.ok(typeof w10.trickId === 'string' && w10.trickId.length > 0, `${id}: a live trick id`);
  }
});

test('arena boss labels are unique across arenas at every act', () => {
  for (const wave of [10, 20, 30]) {
    const labels = NON_FOUNDRY_ARENAS.map((id) => arenaBossIdentityFor(id, wave).label);
    assert.equal(new Set(labels).size, NON_FOUNDRY_ARENAS.length, `wave ${wave}: no two arenas share a boss name`);
  }
});

test('arenaBossIdentityFor refuses the Foundry and unknown arenas', () => {
  assert.equal(arenaBossIdentityFor('helios_core', 10), null);
  assert.equal(arenaBossIdentityFor('nope', 10), null);
  assert.equal(arenaBossIdentityFor(null, 10), null);
});

test('every boss trick id is a live hunter trick', async () => {
  const { default: hunterTricksDefault } = await import('../src/data/hunterTricks.js').then((m) => ({ default: m }));
  const source = await import('node:fs').then((fs) => fs.readFileSync(new URL('../src/data/hunterTricks.js', import.meta.url), 'utf8'));
  for (const id of ARENA_BOSS_IDS) {
    const trick = arenaBossIdentityFor(id, 10).trickId;
    assert.ok(source.includes(`id: '${trick}'`), `${id}: trick '${trick}' exists in hunterTricks.js`);
  }
  void hunterTricksDefault;
});

test('arena boss identities resolve to procedural dressing or an authored hull', async () => {
  const fs = await import('node:fs');
  const source = fs.readFileSync(new URL('../src/render/lawArenaDressing.js', import.meta.url), 'utf8');
  for (const id of ARENA_BOSS_IDS) {
    // fh2-x-swarm-rooms-cut: a retired law-only room fields no champion, so its dressing left too.
    if (isRetiredSwarmRoom(id)) continue;
    const dressing = arenaBossIdentityFor(id, 10).dressing;
    if (dressing == null) continue;
    assert.ok(Object.hasOwn(BOSS_HULL_BY_DRESSING_KIND, dressing) || source.includes(`'${dressing}'`),
      `${id}: ${dressing} has a presentation owner`);
  }
});

// ── ARENA-LOOK-1 invariants: light signature, membrane origin, zero rings, precompile, all 8 bosses ──

test('arena stages never add raw THREE.Light objects to the scene and route practicals through Nocturne', () => {
  for (const id of STAGE_ROOMS) {
    const registered = [];
    const disposed = [];
    const fakeNocturne = {
      createLight(lightId, kind, opts) {
        // Real Nocturne logical lights carry a THREE.Color (24edb1cdc2 tints the fed star's
        // core light via color.setHex in frame()); the fake mirrors that shape.
        const entry = {
          id: lightId, kind, opts,
          position: new THREE.Vector3(),
          color: new THREE.Color(opts?.color ?? 0xffffff),
          intensity: opts?.intensity ?? 0,
          dispose() { disposed.push(lightId); },
        };
        registered.push(entry);
        return entry;
      },
    };
    const scene = new THREE.Scene();
    const set = createArenaStageSet(scene, id, { nocturne: fakeNocturne });
    let rawLights = 0;
    let torusCount = 0;
    scene.traverse((obj) => {
      if (obj.isLight) rawLights += 1;
      if (obj.isMesh && obj.geometry && obj.geometry.type === 'TorusGeometry') torusCount += 1;
    });
    assert.equal(rawLights, 0, `${id}: zero raw THREE.Light nodes added to scene`);
    assert.equal(torusCount, 0, `${id}: zero TorusGeometry rings in arena stage`);
    assert.ok(registered.length >= 2, `${id}: registers practical local light pools via Nocturne`);

    // Floating-origin membrane shifts root and Nocturne lights into local render space.
    set.center.x = -12588;
    set.center.z = 8392;
    const membrane = {
      toLocal(pos, out) {
        out.x = pos.x - (-12288);
        out.z = pos.z - 8192;
        return out;
      },
    };
    set.frame(0.016, { membrane });
    assert.equal(set.root.position.x, -300, `${id}: root.x translated through floating-origin membrane`);
    assert.equal(set.root.position.z, 200, `${id}: root.z translated through floating-origin membrane`);
    set.dispose();
    assert.equal(disposed.length, registered.length, `${id}: all Nocturne practical lights disposed`);
  }
});

test('createArenaStagePrecompileGroup warms all stage material families with zero raw lights', () => {
  const group = createArenaStagePrecompileGroup();
  assert.ok(group && group.isGroup);
  let meshes = 0;
  let lights = 0;
  group.traverse((obj) => {
    if (obj.isMesh) meshes += 1;
    if (obj.isLight) lights += 1;
  });
  assert.ok(meshes >= 8, `precompile warmup group covers stage material families (${meshes})`);
  assert.equal(lights, 0, 'precompile group adds no lights');
});

test('bosses with procedural hardware keep their ring-free dressing', () => {
  const dressing = createLawArenaDressing();
  const cases = [
    ['ceres_belt', null, 'quarry_overseer_dressing'],
    ['tethys_hub', null, 'exchange_enforcer_dressing'],
    // fh2-x-swarm-rooms-cut: the four law-only rooms' champions left Swarm with their rooms.
    ['ceres_belt', 'quarry_overseer', 'quarry_overseer_dressing'],
    ['tethys_hub', 'exchange_enforcer', 'exchange_enforcer_dressing'],
  ];
  for (const [arenaId, stampedKind, expectedGroup] of cases) {
    const mesh = new THREE.Group();
    const hull = new THREE.Group();
    mesh.add(hull);
    mesh.userData.hull = hull;
    const entity = {
      id: `boss-${arenaId}`,
      type: 'ship',
      alive: true,
      radius: 60,
      data: stampedKind
        ? { boss: { kind: 'swarm', wave: 0 }, bossDressing: { kind: stampedKind, law: arenaId } }
        : { boss: { kind: 'swarm', wave: 0 } },
    };
    dressing.updateBossDressing(entity, mesh, 0, 1 / 60, { arenaId });
    dressing.updateBossDressing(entity, mesh, 1.0, 1 / 60, { arenaId });
    const group = hull.children.find((c) => c.name === expectedGroup);
    assert.ok(group, `${arenaId}: ${expectedGroup} attached`);
    let torusCount = 0;
    group.traverse((n) => {
      if (n.isMesh && n.geometry && n.geometry.type === 'TorusGeometry') torusCount += 1;
    });
    assert.equal(torusCount, 0, `${arenaId}: zero TorusGeometry rings on boss dressing`);
  }
  dressing.prune(new Set());
});

test('boss dressing re-seats across authored hull swap with scale normalization and rebuilds on reused entity id', () => {
  const dressing = createLawArenaDressing();
  const boundary = new THREE.Group();
  const fallbackHull = new THREE.Group();
  fallbackHull.name = 'fallback_hull';
  boundary.add(fallbackHull);
  boundary.userData.hull = fallbackHull;

  const quarryBoss = {
    id: 34, type: 'ship', alive: true, radius: 60,
    data: { boss: { kind: 'swarm', wave: 0 }, bossDressing: { kind: 'quarry_overseer', law: 'ceres_belt' } },
  };
  dressing.updateBossDressing(quarryBoss, boundary, 0, 1 / 60, { arenaId: 'ceres_belt' });
  assert.ok(fallbackHull.getObjectByName('quarry_overseer_dressing'), 'initial bind lands on fallback hull');

  // Authored ship admission hides fallbackHull and repoints boundary.userData.hull to a unit-normalized
  // authored hull scaled by entity.radius (shipKit finalizeShip) while keeping boundary identical.
  fallbackHull.visible = false;
  const authoredHull = new THREE.Group();
  authoredHull.name = 'authored_hull';
  authoredHull.scale.setScalar(60);
  boundary.add(authoredHull);
  boundary.userData.hull = authoredHull;

  for (let i = 1; i <= 60; i++) {
    dressing.updateBossDressing(quarryBoss, boundary, i / 60, 1 / 60, { arenaId: 'ceres_belt' });
  }
  assert.equal(fallbackHull.getObjectByName('quarry_overseer_dressing'), undefined,
    'detached from hidden fallback hull after authored swap');
  const mounted = authoredHull.getObjectByName('quarry_overseer_dressing');
  assert.ok(mounted, 're-seated onto visible authored hull');
  assert.ok(Math.abs(mounted.scale.x * authoredHull.scale.x - 1) < 0.05,
    `world-unit dressing normalized against hull.scale (${mounted.scale.x} * ${authoredHull.scale.x})`);

  // Reusing entity.id = 34 in a subsequent arena run switches dressing role cleanly.
  const enforcerBoss = {
    id: 34, type: 'ship', alive: true, radius: 60,
    data: { boss: { kind: 'swarm', wave: 0 }, bossDressing: { kind: 'exchange_enforcer', law: 'tethys_hub' } },
  };
  dressing.updateBossDressing(enforcerBoss, boundary, 2.0, 1 / 60, { arenaId: 'tethys_hub' });
  assert.equal(authoredHull.getObjectByName('quarry_overseer_dressing'), undefined, 'previous boss dressing disposed');
  assert.ok(authoredHull.getObjectByName('exchange_enforcer_dressing'), 'new arena boss dressing mounted on reused id');
  dressing.prune(new Set());
});
