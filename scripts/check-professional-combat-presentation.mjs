import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';

import { createBus } from '../src/core/eventBus.js';
import { Masks } from '../src/core/entity.js';
import { physics } from '../src/core/physics.js';
import { getPresentationRecipe, validatePresentationRecipes } from '../src/presentation/cueRecipes.js';
import {
  DOCTRINE_IDS,
  damageLayerHierarchy,
  deepestDamageLayer,
  doctrinePhaseStage,
  validateCombatChoreography,
} from '../src/presentation/combatChoreography.js';
import { presentationOrchestrator } from '../src/systems/presentationOrchestrator.js';
import { PRESENTATION_AUDIO_CUE_BY_ID, presentationAdapters } from '../src/systems/presentationAdapters.js';
import { AUDIO_RECIPE_BY_ID, resolveAudioCueRecipeId } from '../src/audio/recipeIndex.js';
import { resolveWeaponAudioSignature } from '../src/audio/combatVoicePolicy.js';
import { DOCTRINE_AUDIO_SIGNATURES } from '../src/data/doctrineAudioSignatures.js';
import { ENEMY_TELLS } from '../src/data/enemyJobs.js';
import { DOCTRINE_TELEGRAPH_TICKS, DETONATOR_TELEGRAPH_TICKS } from '../src/ai/combatDoctrine.js';
import { bindBombAudio, syncBombBlinkTicks } from '../src/audio/bombAudio.js';
import { combatHandlers } from '../src/audio/handlers/combat.js';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const choreography = validateCombatChoreography();
assert(choreography.ok, choreography.issues.join('\n'));
const extraRuns = [
  [5, 'brawler_commit', 'engine_flare', 'engine_flare', 'breakaway', 'reform'],
  [6, 'escort_screen', 'screen_deploy', 'engine_flare', 'regroup', 'screen_approach'],
  [7, 'detonator_run', 'fuse_cue', 'detonator_fuse', 'breakaway', 'reform'],
];
assert.deepEqual([...DOCTRINE_IDS].sort(), [
  'interceptor_flyby', 'tether_control_raider', 'ranged_disengager', ...extraRuns.map((run) => run[1]),
].sort(), 'every live doctrine needs an exercised attack cycle');
assert.equal(doctrinePhaseStage('interceptor_flyby', 'extend'), 'break');
assert.equal(doctrinePhaseStage('interceptor_flyby', 'reform'), 'withdraw');
assert.equal(doctrinePhaseStage('tether_control_raider', 'escape'), 'break');
assert.equal(doctrinePhaseStage('ranged_disengager', 'retreat'), 'break');
assert.equal(doctrinePhaseStage('ranged_disengager', 'outer_standoff'), 'withdraw');
assert.deepEqual(damageLayerHierarchy({ shieldDamage: 4, armorDamage: 3, hullDamage: 2 }), ['shield', 'armor', 'hull']);
assert.equal(deepestDamageLayer({ shieldDamage: 4, armorDamage: 3, hullDamage: 2 }), 'hull');
const recipes = validatePresentationRecipes();
assert(recipes.ok, recipes.issues.join('\n'));

const state = {
  playerId: 1,
  tick: 100,
  get simTime() { return this.tick / 60; },
  settings: { video: { motionReduce: false }, accessibility: { flashReduce: false, highContrast: false } },
  entities: new Map([
    [1, { id: 1, type: 'ship', alive: true, occupantGeneration: 1, team: 1, radius: 5, pos: { x: 0, y: 0, z: 0 } }],
    [2, { id: 2, alive: true, team: 2, radius: 5, pos: { x: 80, y: 0, z: 0 } }],
    [3, { id: 3, alive: true, team: 2, radius: 5, pos: { x: -90, y: 0, z: 20 } }],
    [4, { id: 4, alive: true, team: 2, radius: 5, pos: { x: 140, y: 0, z: -40 } }],
  ]),
};
const bus = createBus();
const cues = [];
const applied = [];
const vfx = [];
const alerts = [];
const audioCues = [];
const rawVoices = [];
const ear = { state, rt: {}, play: id => rawVoices.push(id), _markMusicDirty() {}, _emitPresentationCaption() {} };
bus.on('ai:telegraph', p => combatHandlers._onDoctrineTelegraphAudio.call(ear, p), { committedPresentation: true });
bus.on('presentation:cue', (payload) => cues.push(payload));
bus.on('presentation:cueApplied', (payload) => applied.push(payload));
bus.on('presentation:vfxCue', (payload) => vfx.push(payload));
bus.on('alert', (payload) => alerts.push(payload));
bus.on('audio:cue', (payload) => audioCues.push(payload));
presentationOrchestrator.init({ state, bus });
presentationAdapters.init({ state, bus });

bus.emit('ai:telegraph', {
  entityId: 2,
  targetId: 1,
  doctrineId: 'interceptor_flyby',
  phase: 'engine_flare',
  kind: 'engine_flare',
  durationTicks: DOCTRINE_TELEGRAPH_TICKS,
  tick: state.tick,
});
bus.flush();
assert.deepEqual(cues.slice(-2).map((cue) => cue.id), ['combat.doctrine.setup', 'combat.doctrine.telegraph']);
assert(cues.slice(-2).every((cue) => cue.sourceId === 2 && cue.targetId === 1), 'doctrine cues must name exact attacker and target');
assert.equal(vfx.length, 0, 'semantic doctrine receipts must not double-spawn direct doctrine VFX');
assert.equal(audioCues.filter((cue) => cue.cueId && cue.cueId.startsWith('combat.doctrine.')).length, 1,
  'setup+telegraph from one raw event must own one doctrine audio floor');
assert.equal(audioCues.at(-1).id, 'presentation.combat.interceptor_flyby.setup');
assert.equal(audioCues.at(-1).position.x, 80, 'doctrine setup must remain spatially attached to the attacker');

state.tick++;
bus.emit('combat:fire', { ownerId: 2, weaponId: 'pulse', origin: { x: 80, z: 0 }, dir: { x: -1, z: 0 } });
bus.flush();
assert.equal(cues.at(-1).id, 'combat.doctrine.action');
assert.equal(cues.at(-1).targetId, 1);
assert.equal(audioCues.filter((cue) => cue.cueId === 'combat.doctrine.action').length, 0,
  'gun commit keeps its doctrine-modulated physical weapon voice instead of stacking presentation audio');

state.tick++;
bus.emit('combat:damage', {
  attackerId: 2,
  targetId: 1,
  applied: 17,
  shieldDamage: 8,
  armorDamage: 6,
  hullDamage: 3,
  shieldHit: true,
  armorHit: true,
  hullHit: true,
  dominantLayer: 'hull',
  before: { hull: 20 },
  after: { hull: 17 },
  isPlayer: true,
  pos: { x: 0, z: 0 },
});
bus.flush();
assert(cues.some((cue) => cue.id === 'combat.damage.applied' && cue.tags.includes('hull')));
assert(cues.some((cue) => cue.id === 'combat.player.hit' && cue.targetId === 1));
assert(cues.some((cue) => cue.id === 'combat.doctrine.aftermath' && cue.tags.includes('hit')));
assert.equal(vfx.length, 0, 'direct damage receipts must leave existing combat VFX as owner');
assert.equal(audioCues.filter((cue) => cue.cueId === 'combat.doctrine.aftermath').length, 0,
  'damage/kill own their impacts; doctrine aftermath remains a silent semantic receipt');
assert.equal(audioCues.filter((cue) => cue.cueId === 'combat.damage.applied' || cue.cueId === 'combat.player.hit').length, 0,
  'normalized damage receipts must not double the raw shield/armor/hull and player-damage voices');

state.tick++;
bus.emit('ai:doctrinePhase', {
  entityId: 2, targetId: 1, doctrineId: 'interceptor_flyby', phase: 'extend',
  fireWindow: false, maneuverKind: 'intercept', tick: state.tick,
});
bus.flush();
state.tick++;
bus.emit('ai:doctrinePhase', {
  entityId: 2, targetId: 1, doctrineId: 'interceptor_flyby', phase: 'reform',
  fireWindow: false, maneuverKind: 'formation', tick: state.tick,
});
bus.flush();
assert(cues.some((cue) => cue.id === 'combat.doctrine.break' && cue.tags.includes('extend')));
assert(cues.some((cue) => cue.id === 'combat.doctrine.withdraw' && cue.tags.includes('reform')));

// Tether raider: mechanical setup, truthful attach action, escape break, reform withdraw.
state.tick++;
bus.emit('ai:telegraph', {
  entityId: 3, targetId: 1, doctrineId: 'tether_control_raider', phase: 'spool_cue',
  kind: 'attach_spool', durationTicks: DOCTRINE_TELEGRAPH_TICKS, tick: state.tick,
});
bus.flush();
state.tick++;
bus.emit('combat:actionStarted', {
  actorId: 3, actionId: 'action_attach', actionInstanceId: 'attach-3', target: { entityId: 1 }, startedTick: state.tick,
});
bus.flush();
state.tick++;
bus.emit('tether:attached', { actorId: 3, targetId: 1, attachmentId: 'line-3' });
bus.flush();
state.tick++;
bus.emit('ai:doctrinePhase', {
  entityId: 3, targetId: 1, doctrineId: 'tether_control_raider', phase: 'escape',
  fireWindow: false, maneuverKind: 'retreat', tick: state.tick,
});
bus.flush();
state.tick++;
bus.emit('ai:doctrinePhase', {
  entityId: 3, targetId: 1, doctrineId: 'tether_control_raider', phase: 'reform',
  fireWindow: false, maneuverKind: 'formation', tick: state.tick,
});
bus.flush();

// Ranged disengager: capacitor setup, physical shot commit, reset break, standoff recovery.
state.tick++;
bus.emit('ai:telegraph', {
  entityId: 4, targetId: 1, doctrineId: 'ranged_disengager', phase: 'charge_cue',
  kind: 'weapon_charge', durationTicks: DOCTRINE_TELEGRAPH_TICKS, tick: state.tick,
});
bus.flush();
state.tick++;
bus.emit('combat:fire', { ownerId: 4, weaponId: 'pulse', origin: { x: 140, z: -40 }, dir: { x: -1, z: 0 } });
bus.flush();
state.tick++;
bus.emit('projectile:nearMiss', {
  projectileId: 79, ownerId: 4, targetId: 1, distance: 18, damageType: 'energy',
  pos: { x: 2, z: 14 }, direction: { x: 1, z: 0 },
});
bus.flush();
state.tick++;
bus.emit('ai:doctrinePhase', {
  entityId: 4, targetId: 1, doctrineId: 'ranged_disengager', phase: 'reset',
  fireWindow: false, maneuverKind: 'orbit', tick: state.tick,
});
bus.flush();
state.tick++;
bus.emit('ai:doctrinePhase', {
  entityId: 4, targetId: 1, doctrineId: 'ranged_disengager', phase: 'outer_standoff',
  fireWindow: false, maneuverKind: 'orbit', tick: state.tick,
});
bus.flush();

// The Swarm Dart announces its job and carries a live fuse until the missed run breaks off.
const clicks = [];
const bombs = { state, rt: {}, play: (id, options) => clicks.push({ id, ...options }) };
bindBombAudio(bombs, bus);
for (const [entityId, doctrineId, phase, kind, exit, recovery] of extraRuns) {
  const dart = doctrineId === 'detonator_run';
  const pos = { x: 20 * entityId, z: -35 };
  state.entities.set(entityId, { id: entityId, alive: true, team: 2, pos, occupantGeneration: 2,
    data: dart ? { runCohort: 'survival', enemyTypeId: 'detonator_dart' } : {} });
  const pair = { entityId, targetId: 1, doctrineId, sourceGeneration: 2, targetGeneration: 1,
    sourceX: pos.x, sourceZ: pos.z, targetX: 0, targetZ: 0 };
  state.tick++;
  const before = cues.length;
  bus.emit('ai:telegraph', { ...pair, phase, kind, tick: state.tick,
    durationTicks: dart ? DETONATOR_TELEGRAPH_TICKS : DOCTRINE_TELEGRAPH_TICKS });
  bus.flush();
  assert.deepEqual(cues.slice(before).map(c => c.id), ['combat.doctrine.setup', 'combat.doctrine.telegraph']);
  assert.equal(audioCues.at(-1).position.x, pos.x);
  if (dart) {
    assert.equal(syncBombBlinkTicks(bombs), 1);
    assert.deepEqual(clicks[0].position, pos);
  } else {
    state.tick += DOCTRINE_TELEGRAPH_TICKS;
    bus.emit('combat:fire', { ownerId: entityId, weaponId: 'pulse', origin: pos, dir: { x: -1, z: 0 } });
    bus.flush();
    assert.equal(cues.at(-1).id, 'combat.doctrine.action');
  }
  for (const next of [exit, recovery]) {
    state.tick++;
    bus.emit('ai:doctrinePhase', { ...pair, phase: next, tick: state.tick, fireWindow: false });
    bus.flush();
    assert.equal(cues.at(-1).id, next === exit ? 'combat.doctrine.break' : 'combat.doctrine.withdraw');
    assert.equal(cues.at(-1).sourceId, entityId);
  }
  if (dart) {
    state.tick += 60;
    assert.equal(syncBombBlinkTicks(bombs), 0, 'a missed Dart must stop ticking before its fuse expires');
  }
}

const setups = new Set();
for (const doctrineId of DOCTRINE_IDS) {
  for (const stage of ['setup', 'break', 'withdraw']) {
    const semanticId = doctrineId === 'detonator_run'
      ? (stage === 'setup' ? ENEMY_TELLS.burst.voice : PRESENTATION_AUDIO_CUE_BY_ID[`combat.doctrine.${stage}`])
      : `presentation.combat.${doctrineId}.${stage}`;
    const recipeId = resolveAudioCueRecipeId(semanticId);
    assert(AUDIO_RECIPE_BY_ID[recipeId], `${semanticId} must resolve to a concrete doctrine recipe`);
    assertFiniteRecipe(recipeId);
    if (stage === 'setup') setups.add(recipeId);
    assert(audioCues.some((cue) => cue.id === semanticId && cue.cueId === `combat.doctrine.${stage}`),
      `${semanticId} must be audible in its truthful phase`);
  }
}
assert.equal(setups.size, DOCTRINE_IDS.length, 'all doctrine setups must remain aurally distinct');
assert(audioCues.filter((cue) => cue.cueId && cue.cueId.startsWith('combat.doctrine.')).every((cue) => cue.duck === false),
  'routine doctrine choreography must not duck music');
const weaponSignatures = DOCTRINE_IDS.map((doctrineId) => resolveWeaponAudioSignature({
  weaponId: 'pulse', doctrineId,
}, state));
assert.equal(new Set(weaponSignatures.map((signature) => signature.rate)).size, DOCTRINE_IDS.length,
  'physical gun commit must retain distinct doctrine rate identity without a stacked semantic voice');
for (const doctrineId of DOCTRINE_IDS) {
  assert(AUDIO_RECIPE_BY_ID[DOCTRINE_AUDIO_SIGNATURES[doctrineId].recipeId], `${doctrineId} setup recipe must remain authored`);
}

// Full flee owns a bark/combat-outcome voice; normalized withdraw remains a silent receipt.
state.tick++;
bus.emit('ai:telegraph', {
  entityId: 4, targetId: 1, doctrineId: 'ranged_disengager', phase: 'charge_cue',
  kind: 'weapon_charge', durationTicks: DOCTRINE_TELEGRAPH_TICKS, tick: state.tick,
});
bus.flush();
const doctrineAudioBeforeFlee = audioCues.filter((cue) => cue.cueId && cue.cueId.startsWith('combat.doctrine.')).length;
state.tick++;
bus.emit('ai:flee', { entityId: 4, reason: 'wingMorale:leaderDown' });
bus.flush();
assert(cues.some((cue) => cue.id === 'combat.doctrine.withdraw' && cue.sourceEvent === 'ai:flee'));
assert.equal(audioCues.filter((cue) => cue.cueId && cue.cueId.startsWith('combat.doctrine.')).length, doctrineAudioBeforeFlee,
  'ai:flee must not stack a doctrine tone under its existing bark/outcome voice');

for (const cueId of [
  'combat.doctrine.setup', 'combat.doctrine.telegraph', 'combat.doctrine.action',
  'combat.doctrine.aftermath', 'combat.doctrine.break', 'combat.doctrine.withdraw',
]) {
  const semanticId = PRESENTATION_AUDIO_CUE_BY_ID[cueId];
  assert(semanticId, `${cueId} needs a total SG-08 semantic mapping`);
  assert(AUDIO_RECIPE_BY_ID[resolveAudioCueRecipeId(semanticId)], `${cueId} static semantic must resolve`);
  assert(Number.isFinite(getPresentationRecipe(cueId).budgets.voices), `${cueId} needs a finite SG-08 voice budget`);
}

const doctrineAudioFloors = new Map();
for (const record of applied.filter((entry) => entry.id.startsWith('combat.doctrine.') && entry.outputs.audio)) {
  const key = `${record.tick}:${record.sourceEvent || record.id}`;
  doctrineAudioFloors.set(key, (doctrineAudioFloors.get(key) || 0) + 1);
}
const duplicateDoctrineFloors = [...doctrineAudioFloors.values()].reduce((sum, count) => sum + Math.max(0, count - 1), 0);
assert.equal(duplicateDoctrineFloors, 0, 'one source event must never spawn two normalized doctrine voices');

state.tick++;
const normalizedKillVoicesBefore = audioCues.filter((cue) => cue.cueId === 'combat.player.kill').length;
bus.emit('entity:killed', { id: 2, killerId: 1, type: 'ship', pos: { x: 80, z: 0 } });
bus.flush();
assert.equal(cues.at(-1).id, 'combat.player.kill');
assert.equal(cues.at(-1).sourceId, 1);
assert.equal(cues.at(-1).targetId, 2);
assert.equal(alerts.at(-1).text, 'TARGET DESTROYED');
assert.equal(audioCues.filter((cue) => cue.cueId === 'combat.player.kill').length, normalizedKillVoicesBefore,
  'player kill receipt must not stack over the canonical entity:killed explosion');

state.tick++;
const nearMissAudioBefore = audioCues.length;
bus.emit('projectile:nearMiss', {
  projectileId: 77,
  ownerId: 2,
  targetId: 1,
  distance: 14,
  damageType: 'kinetic',
  pos: { x: 0, z: 14 },
  direction: { x: 1, z: 0 },
});
bus.flush();
assert.equal(cues.at(-1).id, 'combat.near_miss');
assert.equal(vfx.at(-1).particles, 12);
assert.equal(vfx.at(-1).lights, 0);
assert.equal(audioCues.length, nearMissAudioBefore + 1, 'a player near miss should own exactly one audible flyby');
assert.equal(audioCues.at(-1).id, 'presentation.combat.near_miss');
assert.deepEqual(audioCues.at(-1).position, { x: 0, y: 0, z: 14 }, 'near-miss flyby must remain spatially truthful');
assert.equal(audioCues.at(-1).duck, false, 'routine near misses must not duck music');
assertFiniteRecipe(resolveAudioCueRecipeId(audioCues.at(-1).id));

// NPC-only crossfire keeps its semantic/VFX receipt but cannot steal the player's audible floor.
state.tick++;
const npcNearMissAudioBefore = audioCues.length;
bus.emit('projectile:nearMiss', {
  projectileId: 78,
  ownerId: 3,
  targetId: 2,
  distance: 12,
  damageType: 'kinetic',
  pos: { x: 76, z: 12 },
  direction: { x: -1, z: 0 },
});
bus.flush();
assert.equal(cues.at(-1).id, 'combat.near_miss');
assert.equal(audioCues.length, npcNearMissAudioBefore, 'NPC-only near misses must remain silent to the player');

for (const cueId of ['combat.damage.applied', 'combat.near_miss', 'combat.player.hit', 'combat.player.kill']) {
  const semanticId = PRESENTATION_AUDIO_CUE_BY_ID[cueId];
  assert(semanticId, `${cueId} needs a total SG-08 semantic mapping`);
  assert(AUDIO_RECIPE_BY_ID[resolveAudioCueRecipeId(semanticId)], `${cueId} static semantic must resolve`);
  assert(Number.isFinite(getPresentationRecipe(cueId).budgets.voices), `${cueId} needs a finite SG-08 voice budget`);
}

const nearMisses = [];
const hits = [];
const physicsBus = createBus();
physicsBus.on('projectile:nearMiss', (payload) => nearMisses.push(payload));
physicsBus.on('projectile:hit', (payload) => hits.push(payload));
const player = state.entities.get(1);
player.collides = true;
player.collisionMask = Masks.PROJECTILE;
const projectile = makeProjectile(88, 15);
const physicsState = {
  playerId: 1,
  tick: 140,
  entities: new Map([[1, player], [88, projectile]]),
  entityList: [player, projectile],
  entityIndex: { projectiles: [projectile], collidables: [player] },
};
const host = Object.create(physics);
host.init({ state: physicsState, bus: physicsBus, helpers: {} });
host.sweepProjectiles(1 / 60, physicsState);
host.sweepProjectiles(1 / 60, physicsState);
assert.equal(nearMisses.length, 1, 'a projectile close pass should emit exactly one deterministic receipt');
assert.equal(hits.length, 0);
assert.equal(nearMisses[0].ownerId, 2);
assert.equal(nearMisses[0].targetId, 1);

const hitProjectile = makeProjectile(89, 0);
physicsState.entities.set(89, hitProjectile);
physicsState.entityIndex.projectiles = [hitProjectile];
host.sweepProjectiles(1 / 60, physicsState);
assert.equal(hits.length, 1, 'a true collision must remain a hit, not a near miss');
assert.equal(nearMisses.length, 1);

const vfxSource = readFileSync(resolve(ROOT, 'src/render/vfx.js'), 'utf8');
assert(vfxSource.includes("id === 'combat.near_miss'"), 'VFX needs a bounded near-miss style');
assert(!vfxSource.includes('} else if (p.armorHit)'), 'penetrating damage must be able to show shield and armor layers');
assert(!vfxSource.includes('} else if (p.hullHit)'), 'penetrating damage must be able to show armor and hull layers');
assert(ear.rt._doctrineThreatUntil > state.simTime, 'the attack sequence still registers as combat pressure');
assert.deepEqual(rawVoices, [], 'ordinary telegraphs must not double their normalized warning');
// SurvivalWave and tacticalAI also send targetless warnings. Only the raw handler voices those.
const normalized = audioCues.length;
for (let repeat = 0; repeat < 2; repeat++) {
  bus.emit('ai:telegraph', { entityId: 3, kind: 'pack_call', doctrineId: 'pack_call', durationTicks: 180, tick: state.tick });
  bus.emit('ai:telegraph', { entityId: 4, kind: 'engine_flare', phase: 'incoming_mass', durationTicks: 48, tick: state.tick });
  bus.flush();
}
assert.deepEqual(rawVoices, ['sfx_pack_call_horn', 'sfx_ui_alert'], 'each live warning has a single owner');
assert.equal(audioCues.length, normalized, 'the adapter must not duplicate targetless warnings');
for (const rel of ['src/presentation/combatChoreography.js', 'src/systems/presentationOrchestrator.js']) {
  const source = readFileSync(resolve(ROOT, rel), 'utf8');
  for (const forbidden of ['document.', 'window.', 'THREE.', 'Date.now', 'Math.random']) {
    assert(!source.includes(forbidden), `${rel} must remain headless and deterministic: ${forbidden}`);
  }
}

presentationAdapters.dispose();
presentationOrchestrator.dispose();
console.log(JSON.stringify({
  schema: 'spaceface.professionalCombatPresentation.v1',
  ok: true,
  doctrines: DOCTRINE_IDS,
  cueCount: cues.length,
  nearMissReceipts: nearMisses.length,
  pooledNearMissParticles: 12,
  doctrineAudioVoices: audioCues.filter((cue) => cue.cueId && cue.cueId.startsWith('combat.doctrine.')).length,
  duplicateDoctrineFloors,
  headlessErrors: 0,
}, null, 2));

function assertFiniteRecipe(recipeId, seen = new Set()) {
  if (seen.has(recipeId)) return;
  seen.add(recipeId);
  const recipe = AUDIO_RECIPE_BY_ID[recipeId];
  assert(recipe, `missing recipe ${recipeId}`);
  assert(!String(recipe.type || '').startsWith('continuous'), `${recipeId} must remain a finite doctrine one-shot`);
  if (recipe.type === 'layered') {
    assert(Array.isArray(recipe.layers) && recipe.layers.length > 0, `${recipeId} must own authored layers`);
    for (const layerId of recipe.layers) assertFiniteRecipe(layerId, seen);
    return;
  }
  const envelope = recipe.gainEnvelope || {};
  assert(Number.isFinite(envelope.attack) && Number.isFinite(envelope.sustain) && Number.isFinite(envelope.release),
    `${recipeId} must declare a finite one-shot envelope`);
}

function makeProjectile(id, z) {
  return {
    id,
    type: 'projectile',
    alive: true,
    collides: true,
    collisionMask: Masks.SHIP,
    ownerId: 2,
    team: 2,
    radius: 1,
    prevPos: { x: -20, z },
    pos: { x: 20, z },
    vel: { x: 2400, z: 0 },
    data: { weaponId: 'test_pulse', damageType: 'kinetic' },
  };
}
