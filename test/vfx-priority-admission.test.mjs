import { DynamicLightPool, EVENT_LIGHT_BUDGET } from '../src/render/dynamicLightPool.js';
import { bindNocturneScene } from '../src/render/nocturne/bridge.js';
import assert from 'node:assert/strict';
import test from 'node:test';

import * as THREE from 'three';

import { createBus } from '../src/core/eventBus.js';
import {
  DEFAULT_VFX_ADMISSION_PRIORITY,
  VFX_COVER_LANE,
  deriveVfxAdmissionMetadata,
  vfxCoverLane,
} from '../src/presentation/vfxAdmissionPriority.js';
import { PhasedExplosionLifecycle } from '../src/render/combat/phasedExplosions.js';
import { vfx } from '../src/render/vfx.js';
import { presentationAdapters } from '../src/systems/presentationAdapters.js';
import { presetFor } from '../src/render/vfxColorLightDirector.js';

function makeState(particleQuality = 'low') {
  const player = { id: 1, type: 'ship', alive: true, pos: { x: 0, z: 0 } };
  const target = { id: 9, type: 'ship', alive: true, pos: { x: 12, z: 0 } };
  return {
    playerId: player.id,
    player: { targetId: target.id },
    entities: new Map([[player.id, player], [target.id, target]]),
    entityList: [player, target],
    settings: {
      video: { particleQuality, motionReduce: false, engineTrails: true },
      accessibility: { flashReduce: false },
    },
    render: { scene: new THREE.Scene() },
    content: {},
  };
}

function makeVfxHarness(particleQuality = 'low') {
  const state = makeState(particleQuality);
  const system = Object.create(vfx);
  bindNocturneScene(state.render.scene, new DynamicLightPool(state.render.scene));
  system.init({ state, bus: createBus(), helpers: {} });
  return { state, system };
}

// Live lean-pool records are the slots whose death clock still lies ahead, up to the family's
// high-water mark; the GPU pool's own liveCount() diagnostics use exactly this rule.
function liveLeanPriorities(system, familyId) {
  const pool = system._leanEffects;
  const family = pool && pool.families[familyId];
  if (!family) return [];
  const priorities = [];
  for (let slot = 0; slot < family.highWater; slot++) {
    if (family.death[slot] > pool.clock) priorities.push(family.priority[slot]);
  }
  return priorities;
}

function spawnParticle(system, priority) {
  return system._spawnParticle(
    0, 0, 0, 0, 30, 1, 0,
    { r: 1, g: 0.5, b: 0.2 },
    { r: 0.2, g: 0.1, b: 0.05 },
    0, 0, 0, 0, 0, priority,
  );
}

function spawnSprite(system, priority) {
  return system._spawnSprite(
    0, 0, 0, 0, 30, 1, 2, 0.8, 0,
    '#ffffff', 0, 0, 1, 0, priority,
  );
}

function spawnStructuralStreak(system, priority) {
  return system._spawnProjectileTrailStreak(
    0, 0, 0, 30, 0.1, 2, 0.8, '#ffffff', 0, 0, 1, 0, priority,
  );
}

test('presentation adapters preserve causal priority components and order hero work above ambient work', () => {
  const state = makeState();
  const bus = createBus();
  const system = Object.create(presentationAdapters);
  const cues = [];
  bus.on('presentation:vfxCue', (payload) => cues.push(payload));
  system.init({ state, bus });

  const hero = {
    id: 'combat.test.hero',
    lanes: { vfx: 'vfx.test' },
    budgets: { particles: 3, lights: 1 },
    importance: 0.82,
    playerRelevance: 0.88,
    distance: 12,
    position: { x: 12, y: 0, z: 0 },
    direction: { x: 1, y: 0, z: 0 },
    magnitude: 84,
    material: 'hull',
    sourceId: 1,
    targetId: 9,
    tags: ['kinetic'],
    payload: { severity: 0.91 },
  };
  const ambient = {
    id: 'combat.test.ambient',
    lanes: { vfx: 'vfx.test' },
    budgets: { particles: 3, lights: 1 },
    importance: 0.35,
    playerRelevance: 0.08,
    distance: 900,
    position: { x: 900, y: 0, z: 0 },
    magnitude: 5,
    material: 'hull',
    sourceId: 22,
    targetId: 23,
    payload: { severity: 0.1, playerCaused: false },
  };

  bus.emit('presentation:cue', hero);
  bus.emit('presentation:cue', ambient);
  system.dispose();

  assert.equal(cues.length, 2);
  assert.deepEqual(
    {
      importance: cues[0].importance,
      playerRelevance: cues[0].playerRelevance,
      distance: cues[0].distance,
      magnitude: cues[0].magnitude,
      severity: cues[0].severity,
      sourceId: cues[0].sourceId,
      targetId: cues[0].targetId,
      playerCaused: cues[0].playerCaused,
      currentTarget: cues[0].currentTarget,
    },
    {
      importance: 0.82,
      playerRelevance: 0.88,
      distance: 12,
      magnitude: 84,
      severity: 0.91,
      sourceId: 1,
      targetId: 9,
      playerCaused: true,
      currentTarget: true,
    },
  );
  assert.ok(cues[0].admissionPriority >= 0 && cues[0].admissionPriority <= 1);
  assert.ok(cues[0].admissionPriority > cues[1].admissionPriority);
  assert.deepEqual(cues[0].priorityComponents, {
    importance: 0.82,
    playerRelevance: 0.88,
    proximity: cues[0].proximity,
    severity: 0.91,
    targetRelevance: 1,
    playerCaused: true,
    currentTarget: true,
  });
});

test('cover lanes rank danger and force above material, smoke and distant decoration', () => {
  const { DISTANT, RESIDUAL, MATERIAL, FORCE, DANGER } = VFX_COVER_LANE;
  assert.ok(DISTANT < RESIDUAL && RESIDUAL < MATERIAL && MATERIAL < FORCE && FORCE < DANGER);
  assert.equal(vfxCoverLane(RESIDUAL, 0.1), DISTANT);
  assert.equal(vfxCoverLane(RESIDUAL, undefined), RESIDUAL, 'callers without a priority are ordinary smoke');
  assert.equal(vfxCoverLane(RESIDUAL, 1), MATERIAL, 'no event may make broad smoke unrefusable');
  assert.equal(vfxCoverLane(MATERIAL, 0.94), MATERIAL);
  assert.equal(vfxCoverLane(MATERIAL, 1), DANGER);
  assert.equal(vfxCoverLane(FORCE, 0), FORCE);
});

test('a smoke-filled explosion on Low keeps its contact rings and the danger line', () => {
  const { state, system } = makeVfxHarness('low');
  const scene = state.render.scene, pool = system._leanEffects;
  system._explosionRupture?.dispose();
  system._explosionRupture = null;
  const camera = new THREE.PerspectiveCamera(90, 2, 0.1, 2000);
  camera.up.set(0, 0, -1);
  camera.position.set(0, 100, 0);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld(true);
  pool.families.shard.mesh.onBeforeRender({ getCurrentViewport: (out) => out.set(0, 0, 1600, 800) }, scene, camera);
  pool.setCoverFrame(4, 1600 * 800);
  assert.equal(pool.ledger.enforcing, true, 'the live owner set the budget for this preset');

  const sprite = (kind, size, priority) => system._spawnSprite(
    kind, 25, 0, 25, 30, size, size, 0.8, 0.4, '#ffffff', 0, 0, 1, 0, priority);
  for (let i = 0; i < 50; i++) assert.ok(sprite(2, 20, 0.5));
  system._explosions.start({
    classId: 'ordinary', x: 25, z: 25, radius: 8, direction: { x: 1, z: 0 }, priority: 0.93,
  });
  system._explosions.update(0.3, system._explosionEmitter);
  for (let i = 0; i < 4; i++) assert.ok(sprite(1, 12, 0.9));
  assert.notEqual(system._spawnParticle(
    25, 25, 0, 0, 30, 4, 4, { r: 1, g: 0.5, b: 0.2 }, { r: 0.2, g: 0.1, b: 0.05 }, 0, 0, 0, 0, 30, 1,
  ), null, 'the danger line is admitted over the pile');

  const batches = system._spriteBatches;
  const rings = () => Array.from(system._activeSprites.slice(0, system._liveSpriteCount))
    .filter((slot) => system._spr[slot].kind === 1 || system._spr[slot].kind === 3).length;
  system._integrateSprites(0);
  const smoke = batches.smoke.writeCount;
  assert.ok(smoke > 0 && smoke < 50, `smoke is trimmed, not emptied: ${smoke}`);
  assert.ok(batches.budgetDropped > 0);
  for (let i = 0; i < 4; i++) {
    system._integrateSprites(0);
    assert.equal(batches.smoke.writeCount, smoke, 'a paused picture does not flicker');
    assert.equal(batches.ring.writeCount, rings(), 'every live contact ring draws');
  }
  assert.ok(rings() >= 4);

  system._leanEffects.clear();
  assert.equal(pool.ledger.heldTotal, 0);
});

test('a committed kill keeps its fire in a saturated cell while ordinary fire and smoke give way', () => {
  const { state, system } = makeVfxHarness('low');
  const scene = state.render.scene, pool = system._leanEffects;
  const camera = new THREE.PerspectiveCamera(90, 2, 0.1, 2000);
  camera.up.set(0, 0, -1);
  camera.position.set(0, 100, 0);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld(true);
  pool.families.shard.mesh.onBeforeRender({ getCurrentViewport: (out) => out.set(0, 0, 1600, 800) }, scene, camera);
  pool.setCoverFrame(4, 1600 * 800);
  assert.equal(pool.ledger.enforcing, true);

  const sprite = (kind, priority, color = '#ffffff') => {
    const spawned = system._spawnSprite(kind, 25, 0, 25, 30, 20, 20, 0.8, 0.4, color, 0, 0, 1, 0, priority);
    assert.ok(spawned);
    return spawned;
  };
  const SMOKE = 2, FIRE = 4, ORDINARY = 120;
  // Fire may stack deeper than smoke, so ordinary fire is what fills the cell to fire's own limit.
  for (let i = 0; i < 20; i++) sprite(SMOKE, 0.5);
  for (let i = 0; i < ORDINARY; i++) sprite(FIRE, 0.5);
  const batches = system._spriteBatches, fire = batches.combustion;
  system._integrateSprites(0);
  const shown = fire.writeCount, dropped = batches.budgetDropped;
  assert.ok(shown > 0 && shown < ORDINARY, `ordinary fire is trimmed, not emptied: ${shown}`);
  assert.equal(batches.smoke.writeCount, 0, 'ambient smoke gives way first');

  sprite(FIRE, 0.94);
  system._integrateSprites(0);
  assert.equal(fire.writeCount, shown, 'anything short of a committed event is refused in the full cell');
  assert.equal(batches.budgetDropped, dropped + 1);

  assert.equal(sprite(FIRE, 1, '#00ff00').admissionPriority, 1);
  for (let i = 0; i < 4; i++) {
    system._integrateSprites(0);
    assert.equal(fire.writeCount, shown + 1, 'the kill draws on every frame');
    assert.equal(batches.budgetDropped, dropped + 1, 'and is never counted as a drop');
    const row = (fire.writeCount - 1) * fire.row.length;
    assert.deepEqual(Array.from(fire.stream.array.slice(row + 6, row + 9)), [0, 1, 0], 'the added row is the kill');
  }
});

test('causality requires explicit metadata or exact player source identity', () => {
  const state = makeState();
  const fromPlayer = deriveVfxAdmissionMetadata({ sourceId: 1, targetId: 9 }, state);
  const explicitNo = deriveVfxAdmissionMetadata({
    sourceId: 1,
    targetId: 9,
    payload: { playerCaused: false },
  }, state);
  const unrelated = deriveVfxAdmissionMetadata({ sourceId: '1', targetId: 9 }, state);

  assert.equal(fromPlayer.playerCaused, true);
  assert.equal(explicitNo.playerCaused, false, 'explicit causal metadata outranks inference');
  assert.equal(unrelated.playerCaused, false, 'identity comparison must not coerce unrelated ids');
});

test('raw kill positions and nested presentation receipts derive safe near/far proximity', () => {
  const state = makeState();
  const near = deriveVfxAdmissionMetadata({
    id: 'npc-near',
    killerId: state.playerId,
    pos: { x: 24, z: 0 },
  }, state);
  const far = deriveVfxAdmissionMetadata({
    id: 'npc-far',
    killerId: state.playerId,
    pos: { x: 900, z: 0 },
  }, state);
  const nested = deriveVfxAdmissionMetadata({
    id: 'npc-nested',
    presentation: {
      playerCaused: true,
      position: { x: 48, z: 0 },
    },
  }, state);
  const normalizedNested = deriveVfxAdmissionMetadata({
    id: 'combat.player.kill',
    lanes: { vfx: 'vfx.combat' },
    payload: {
      presentation: {
        playerCaused: true,
        position: { x: 72, z: 0 },
      },
    },
  }, state);
  const invalid = deriveVfxAdmissionMetadata({
    id: 'npc-invalid',
    killerId: state.playerId,
    pos: { x: Number.NaN, z: 0 },
  }, state);

  assert.ok(near.proximity > far.proximity);
  assert.ok(near.admissionPriority > far.admissionPriority);
  assert.ok(nested.proximity > 0.9);
  assert.ok(normalizedNested.proximity > 0.85);
  assert.equal(invalid.proximity, 0.5,
    'malformed position evidence must stay neutral rather than becoming a zero-distance hero cue');
});

test('saturated lean shard pool admits hero work, rejects weaker ambient work, and counts the drop', () => {
  const { system } = makeVfxHarness('low');
  const pool = system._leanEffects;
  const family = pool.families.shard;
  const capacity = family.activeCapacity;
  for (let i = 0; i < capacity; i++) assert.notEqual(spawnParticle(system, 0.1), null);
  assert.equal(pool.liveCount('shard'), capacity);
  assert.equal(pool.stats.spawns, capacity);

  const heroSlot = spawnParticle(system, 0.95);
  assert.ok(heroSlot >= 0, 'higher-priority work is admitted by the probe-window eviction');
  assert.equal(pool.liveCount('shard'), capacity, 'the family stays at capacity, not above it');
  assert.equal(pool.stats.spawns, capacity + 1);
  assert.equal(family.priority[heroSlot], 0.95);

  const dropsBefore = pool.stats.dropped;
  assert.equal(spawnParticle(system, 0.01), null, 'weaker work is rejected when the probe window is all stronger');
  assert.equal(pool.stats.dropped, dropsBefore + 1);
  assert.equal(pool.liveCount('shard'), capacity);
});

test('particle quality migration keeps the lean shard live records across the resize', () => {
  const { state, system } = makeVfxHarness('low');
  const pool = system._leanEffects;
  const lowCapacity = pool.families.shard.activeCapacity;
  spawnParticle(system, 0.22);
  spawnParticle(system, 0.87);
  assert.equal(pool.liveCount('shard'), 2);

  state.settings.video.particleQuality = 'medium';
  assert.equal(system._syncParticleQuality(), true);
  assert.ok(pool.families.shard.activeCapacity > lowCapacity, 'the migration grew the shard family');
  assert.equal(pool.liveCount('shard'), 2, 'live records survive the capacity migration');
  assert.equal(pool.stats.spawns, 2);
});

// Deleted: 'recycle-before-migration rebuilds stale packed particle trail identity from CPU state'
// pinned the legacy packed-particle slot arrays (_pPackedParticleSlots / _activeParticles); the lean
// GPU pool owns this family now and carries no packed slot identity to rebuild.

test('particle quality downgrade clamps the lean shard family and keeps the strongest residents', () => {
  const { state, system } = makeVfxHarness('high');
  const pool = system._leanEffects;
  const family = pool.families.shard;
  const highCapacity = family.activeCapacity;
  for (let i = 0; i < highCapacity; i++) spawnParticle(system, 0.15);
  spawnParticle(system, 0.98);
  assert.equal(pool.liveCount('shard'), highCapacity);

  state.settings.video.particleQuality = 'low';
  assert.equal(system._syncParticleQuality(), true);
  const lowCapacity = pool.families.shard.activeCapacity;
  assert.ok(lowCapacity < highCapacity);
  assert.equal(pool.liveCount('shard'), lowCapacity, 'the downgrade clamps the live count to the new capacity');
  const retained = Array.from(pool.families.shard.priority.slice(0, pool.liveCount('shard')));
  assert.equal(retained.filter((priority) => priority === 0.98).length, 1,
    'the hero record is retained ahead of equal-priority ambient residents');
  assert.equal(retained.filter((priority) => priority === 0.15).length, lowCapacity - 1);
});

test('saturated sprite pool uses priority then age and keeps generic callers compatible', () => {
  const { system } = makeVfxHarness();
  for (let i = 0; i < system._spr.length; i++) assert.ok(spawnSprite(system, 0.12));
  const oldest = system._activeSprites[0];
  const hero = spawnSprite(system, 0.9);

  assert.equal(system._liveSpriteCount, system._spr.length);
  assert.equal(system._activeSpritePos[oldest] >= 0, true);
  assert.equal(hero, system._spr[oldest]);
  assert.equal(hero.admissionPriority, 0.9);
  assert.equal(spawnSprite(system, 0.01), null);

  system._retireSprite(oldest);
  assert.equal(system._spr[oldest].admissionPriority, DEFAULT_VFX_ADMISSION_PRIORITY);
  assert.equal(system._spr[oldest].admissionSerial, -1);
  const generic = spawnSprite(system, undefined);
  assert.ok(generic);
  assert.equal(generic.admissionPriority, DEFAULT_VFX_ADMISSION_PRIORITY);
});

test('directional flash sprites integrate their authored velocity', () => {
  const { system } = makeVfxHarness();
  const flash = system._spawnSprite(
    0, 2, 0.2, 3, 1, 1, 2, 0.8, 0,
    '#ffffff', 10, -5, 1, 0,
  );

  assert.ok(flash);
  system._integrateSprites(0.1);

  assert.equal(flash.x, 3);
  assert.equal(flash.z, 2.5);
});

test('saturated lean streak pool admits hero work, rejects weaker work, and drains on save load', () => {
  const { system } = makeVfxHarness();
  const pool = system._leanEffects;
  const capacity = pool.families.streak.activeCapacity;
  for (let i = 0; i < capacity; i++) assert.ok(spawnStructuralStreak(system, 0.12));
  assert.equal(pool.liveCount('streak'), capacity);
  assert.equal(pool.stats.spawns, capacity);

  assert.ok(spawnStructuralStreak(system, 0.94), 'hero work is admitted by the probe-window eviction');
  assert.equal(pool.liveCount('streak'), capacity, 'the family stays at capacity, not above it');
  assert.equal(pool.stats.spawns, capacity + 1);

  const dropsBefore = pool.stats.dropped;
  assert.equal(spawnStructuralStreak(system, 0.01), null);
  assert.equal(pool.stats.dropped, dropsBefore + 1);
  assert.equal(pool.liveCount('streak'), capacity);

  system._collisionContactTicks.set('stale-contact', 12);
  system._collisionMediumTicks.set('stale-medium', 12);
  system.bus.emit('save:loaded');
  assert.equal(pool.liveCount('streak'), 0, 'save:loaded drains the lean streak family');
  assert.equal(system._collisionContactTicks.size, 0);
  assert.equal(system._collisionMediumTicks.size, 0);
  assert.ok(spawnStructuralStreak(system, undefined));
  assert.equal(pool.liveCount('streak'), 1);
});

test('event-light saturation preserves hero lights and rejects weaker ambient replacement', () => {
  const { system } = makeVfxHarness();
  for (let i = 0; i < EVENT_LIGHT_BUDGET; i++) {
    assert.equal(system._flashLight({ x: i, z: 0 }, '#ffffff', 3, 8, 100, 0.1), true);
  }
  const oldest = system.effectSources()[0];
  assert.equal(system._flashLight({ x: 0, z: 0 }, '#ffcc88', 8, 8, 120, 0.96), true);
  assert.equal(oldest.registered, false);
  const hero = system.effectSources().at(-1);
  assert.equal(hero.admissionPriority, 0.96);
  assert.equal(system._flashLight({ x: 0, z: 0 }, '#ffffff', 2, 8, 100, 0.01), false);
  assert.ok(hero.registered);
  assert.equal(system.activeEffectLights(), EVENT_LIGHT_BUDGET);

  system._decayEventLights(10);
  assert.equal(system.activeEffectLights(), 0);
  assert.equal(hero.registered, false);
});

test('fallback explosion preserves resident shard and streak pool priority and authored light priorities', () => {
  const { system } = makeVfxHarness();
  // The authored rupture presenter owns the default solid explosion now. This fixture
  // exercises the retained fallback's pool admission contract, rather than requiring
  // the default presenter to emit the superseded sprite composition.
  system._explosionRupture?.dispose();
  system._explosionRupture = null;
  const entry = system._explosions.start({
    classId: 'ordinary',
    x: 4,
    z: 0,
    radius: 8,
    direction: { x: 1, z: 0 },
    priority: 0.93,
  });
  assert.ok(entry);
  system._explosions.update(0.3, system._explosionEmitter);

  assert.ok(system._liveSpriteCount > 0);
  const shardPriorities = liveLeanPriorities(system, 'shard');
  assert.ok(shardPriorities.length > 0, 'the fallback fills the lean shard family');
  assert.ok(shardPriorities.every((priority) => priority === 0.93),
    'the fallback shard family preserves the resident pool priority');
  assert.ok(system.activeEffectLights() > 0);
  assert.ok(Array.from(system._activeSprites.slice(0, system._liveSpriteCount),
    (slot) => system._spr[slot].admissionPriority).every((priority) => priority === 0.93));
  // FB-074 gives the lighting director its own authored admission policy. It no longer
  // borrows the particle priority; the restored shard and streak priority assertions above
  // still protect the resident pool admission path.
  const authoredLightPriorities = new Set(['ignition', 'internal', 'internal-secondary', 'burst', 'rupture', 'beat']
    .map(severity => presetFor('explosion', severity)?.priority));
  assert.ok(system.effectSources()
    .every((slot) => authoredLightPriorities.has(slot.admissionPriority)));
  const streakPriorities = liveLeanPriorities(system, 'streak');
  assert.ok(streakPriorities.length > 0, 'the fallback fills the lean streak family');
  assert.ok(streakPriorities.every((priority) => priority === 0.93),
    'the fallback streak family preserves the resident pool priority');
});

test('phased explosions admit by priority then age, default old callers, and drain cleanly', () => {
  const lifecycle = new PhasedExplosionLifecycle({ capacity: 2 });
  const first = lifecycle.start({ classId: 'small', x: 1, priority: 0.6 });
  const second = lifecycle.start({ classId: 'small', x: 2, priority: 0.6 });
  assert.equal(lifecycle.start({ classId: 'capital', x: 3, priority: 0.2 }), null);

  const hero = lifecycle.start({ classId: 'ordinary', x: 4, priority: 0.95 });
  assert.equal(hero.slot, first.slot, 'equal lowest priorities evict the oldest explosion');
  assert.equal(hero.priority, 0.95);
  assert.equal(second.active, true);

  const phases = [];
  for (let i = 0; i < 80; i++) {
    lifecycle.update(0.05, (phase, entry) => phases.push([phase, entry.priority]));
  }
  assert.ok(phases.some(([, priority]) => priority === 0.95),
    'resident priority must reach phase emission');
  assert.equal(lifecycle.activeCount, 0);
  assert.ok(lifecycle.entries.every((entry) => entry.priority === DEFAULT_VFX_ADMISSION_PRIORITY));
  assert.ok(lifecycle.entries.every((entry) => entry.admissionSerial === -1));

  const generic = lifecycle.start({ classId: 'small' });
  assert.equal(generic.priority, DEFAULT_VFX_ADMISSION_PRIORITY);
  lifecycle.clear();
  assert.equal(lifecycle.activeCount, 0);
  assert.equal(generic.priority, DEFAULT_VFX_ADMISSION_PRIORITY);
});
