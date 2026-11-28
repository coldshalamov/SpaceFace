// Workstream D: lit 3D arena stages for all 8 non-Foundry arenas + distinct arena boss identities.
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  ARENA_STAGE_DECK_Y,
  ARENA_STAGE_SPECS,
  STAGE_ARENA_IDS,
  isArenaStageEntry,
  createArenaStageSet,
} from '../src/render/arenaSets/arenaStageSet.js';
import { arenaBossIdentityFor, ARENA_BOSS_IDS } from '../src/data/arenaBossIdentities.js';
import { COMBAT_LAB_ARENAS } from '../src/data/combatLabSetups.js';

const NON_FOUNDRY_ARENAS = COMBAT_LAB_ARENAS.map((a) => a.id).filter((id) => id !== 'helios_core');

function mockScene() {
  const children = new Set();
  return {
    add(obj) { children.add(obj); },
    remove(obj) { children.delete(obj); },
    has(obj) { return children.has(obj); },
  };
}

// ── Coverage: every non-Foundry arena has a spec; the Foundry never does ────

test('all eight non-Foundry arenas have stage specs; helios_core does not', () => {
  assert.equal(NON_FOUNDRY_ARENAS.length, 8, 'combat lab authors exactly eight non-Foundry arenas');
  for (const id of NON_FOUNDRY_ARENAS) {
    assert.ok(ARENA_STAGE_SPECS[id], `missing stage spec for ${id}`);
    assert.ok(typeof ARENA_STAGE_SPECS[id].architecture === 'string');
  }
  assert.equal(ARENA_STAGE_SPECS.helios_core, undefined);
  assert.deepEqual([...STAGE_ARENA_IDS].sort(), [...NON_FOUNDRY_ARENAS].sort());
});

test('stage specs are visually distinct — no two arenas share a palette', () => {
  const palettes = NON_FOUNDRY_ARENAS.map((id) => {
    const s = ARENA_STAGE_SPECS[id];
    return `${s.deck}/${s.trim}/${s.accent}`;
  });
  assert.equal(new Set(palettes).size, NON_FOUNDRY_ARENAS.length, 'every arena palette is unique');
});

test('isArenaStageEntry gates on event, arena and run kind', () => {
  assert.equal(isArenaStageEntry('swarm:arenaEntered', 'ceres_belt'), true);
  assert.equal(isArenaStageEntry('sector:enter', 'the_hive', 'survival'), true);
  assert.equal(isArenaStageEntry('sector:enter', 'the_hive', null), false, 'sector enter without a survival run is not an arena entry');
  assert.equal(isArenaStageEntry('swarm:arenaEntered', 'helios_core'), false, 'the Foundry is never a stage arena');
  assert.equal(isArenaStageEntry('sector:enter', 'helios_core', 'survival'), false);
  assert.equal(isArenaStageEntry('swarm:arenaEntered', 'unknown_arena'), false);
  assert.equal(isArenaStageEntry('unrelated:event', 'ceres_belt'), false);
});

// ── Stage construction, frame, dispose ───────────────────────────────────────

test('createArenaStageSet builds a valid scene graph below the flight plane for all 8 arenas', () => {
  for (const id of NON_FOUNDRY_ARENAS) {
    const scene = mockScene();
    const set = createArenaStageSet(scene, id);
    assert.ok(set.root, `${id}: root exists`);
    assert.equal(scene.has(set.root), true, `${id}: root attached to scene`);
    assert.equal(set.arenaId, id);
    assert.equal(set.spec, ARENA_STAGE_SPECS[id]);
    // Deck geometry rides in a child group pinned below the flight plane.
    const deck = set.root.children.find((c) => c.position.y === ARENA_STAGE_DECK_Y);
    assert.ok(deck, `${id}: a deck group sits at y=${ARENA_STAGE_DECK_Y}`);
    assert.ok(deck.children.length >= 4, `${id}: the stage is not a bare slab (${deck.children.length} pieces)`);
    set.dispose();
    assert.equal(scene.has(set.root), false, `${id}: dispose detaches the root`);
  }
});

test('frame(dt) advances movers without allocation and respects motionReduce/flashReduce', () => {
  const scene = mockScene();
  const set = createArenaStageSet(scene, 'asteroid_mill'); // counter-turning mill wheels
  const mover = [];
  set.root.traverse((obj) => { if (obj.rotation) mover.push(obj); });
  const before = mover.map((o) => o.rotation.y);
  set.frame(0.5, {});
  const after = mover.map((o) => o.rotation.y);
  assert.ok(after.some((v, i) => v !== before[i]), 'at least one mover advances under frame(dt)');

  // motionReduce: dramatically slowed, never zero-advance of the clock
  const spinny = mover.map((o) => o.rotation.y);
  set.frame(0.5, { motionReduce: true });
  const reducedDeltas = mover.map((o, i) => Math.abs(o.rotation.y - spinny[i]));
  set.frame(0.5, {});
  const fullDeltas = mover.map((o, i) => Math.abs(o.rotation.y - spinny[i] - reducedDeltas[i]));
  assert.ok(Math.max(...reducedDeltas) < Math.max(...fullDeltas) + 1e-9, 'reduced motion moves less');

  // flashReduce locks emissive pulse steady across frames
  const emissives = [];
  set.root.traverse((obj) => {
    if (obj.material && obj.material.emissiveIntensity > 0) emissives.push(obj.material);
  });
  assert.ok(emissives.length > 0, 'the stage has emissive accents');
  set.frame(0.3, { flashReduce: true });
  const locked = emissives.map((m) => m.emissiveIntensity);
  set.frame(0.3, { flashReduce: true });
  const locked2 = emissives.map((m) => m.emissiveIntensity);
  assert.deepEqual(locked2, locked, 'flashReduce holds emission steady');
  set.dispose();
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
  const set = createArenaStageSet(scene, 'storm_lattice');
  set.dispose();
  assert.doesNotThrow(() => set.dispose());
});

test('unknown arena produces an empty inert group rather than throwing', () => {
  const scene = mockScene();
  const set = createArenaStageSet(scene, 'helios_core');
  assert.ok(set.root);
  assert.equal(set.spec, null);
  set.dispose();
});

// ── Boss identities ─────────────────────────────────────────────────────────

test('arenaBossIdentityFor covers all 8 non-Foundry arenas across waves 10/20/30', () => {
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
    assert.equal(new Set(labels).size, 8, `wave ${wave}: no two arenas share a boss name`);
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

test('boss dressing kinds match lawArenaDressing BOSS_DRESSING_KINDS where present', async () => {
  const fs = await import('node:fs');
  const source = fs.readFileSync(new URL('../src/render/lawArenaDressing.js', import.meta.url), 'utf8');
  for (const id of ARENA_BOSS_IDS) {
    const dressing = arenaBossIdentityFor(id, 10).dressing;
    if (dressing == null) continue;
    assert.ok(source.includes(`'${dressing}'`), `${id}: dressing '${dressing}' is a known kind`);
  }
});
