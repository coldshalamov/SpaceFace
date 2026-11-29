import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { createBus } from '../src/core/eventBus.js';
import {
  ADAPTIVE_PACE_ACCESSIBILITY_KEY,
  ADAPTIVE_PACE_DEFAULT,
  createGameState,
} from '../src/core/gameState.js';
import {
  COMBAT_PACE_MIN_SCALE,
  COMBAT_PACE_TIME_SOURCE,
  createTimeEffects,
  readLocalTimeEffectsSnapshot,
} from '../src/core/timeEffects.js';
import { bulletTime } from '../src/systems/bulletTime.js';
import {
  adaptiveCombatPaceEnabled,
  countCombatPaceHostiles,
  createCombatPaceController,
} from '../src/systems/combatPace.js';
import { feel } from '../src/render/feel.js';
import { adaptivePaceAudioMix, ADAPTIVE_PACE_AUDIO, audio } from '../src/audio/audioSystem.js';
import {
  combatPaceBoltStreakScale,
  combatPaceThrusterStretch,
} from '../src/render/combatPacePresentation.js';

const STEP = 1 / 60;

function hostile(id, x = 0, z = 0) {
  return { id, type: 'ship', team: 1, alive: true, pos: { x, z }, data: { ai: { hostileTeams: [0] } } };
}

function fixture(hostileCount = 3) {
  const player = { id: 1, type: 'ship', alive: true, team: 0, pos: { x: 0, z: 0 } };
  const ships = [player, ...Array.from({ length: hostileCount }, (_, i) => hostile(i + 2))];
  const state = {
    mode: 'flight',
    world: { currentSectorId: 'helios', enterSerial: 1 },
    run: { kind: 'adventure' },
    playerId: player.id,
    entities: new Map(ships.map((ship) => [ship.id, ship])),
    entityIndex: { __spacefaceEntityIndexV1: true, ready: true, laneEpoch: 1, shipLike: ships, projectiles: [] },
    settings: { accessibility: { [ADAPTIVE_PACE_ACCESSIBILITY_KEY]: true }, gameplay: {}, video: {} },
  };
  const bus = createBus();
  const timeEffects = createTimeEffects(state);
  const lease = () => readLocalTimeEffectsSnapshot(state).requests[COMBAT_PACE_TIME_SOURCE]?.scale ?? 1;
  const owner = createCombatPaceController(timeEffects, { enabled: (nextState) => adaptiveCombatPaceEnabled(nextState, true) });
  owner.update(STEP, state);
  return { player, ships, state, bus, timeEffects, lease, owner };
}

function advance(owner, state, ticks) {
  for (let i = 0; i < ticks; i++) owner.update(STEP, state);
}

test('the trigger counts hostile hulls inside the existing radius, not live ordnance or neutrals', () => {
  const { state, player, ships } = fixture(3);
  assert.equal(countCombatPaceHostiles(state, player), 3);
  ships.push(
    hostile(20, 721),
    { ...hostile(21), alive: false },
    { ...hostile(22), type: 'wreck' },
    { ...hostile(23), team: 2 },
    { ...hostile(24), data: { ai: { passive: true, hostileTeams: [0] } } },
    { ...hostile(25), data: { ai: { lawful: true } } },
  );
  assert.equal(countCombatPaceHostiles(state, player), 3);
  ships[1].pos.x = 719;
  ships[2].pos.z = 639;
  assert.equal(countCombatPaceHostiles(state, player), 3);
  ships[1].pos.x = 721;
  assert.equal(countCombatPaceHostiles(state, player), 2);
});

test('engagement is required: a crowd alone never slows the fight', () => {
  const { owner, state, lease } = fixture(8);
  advance(owner, state, 180);
  assert.equal(lease(), 1);
});

test('firing engagement ramps smoothly to the 0.88 floor and releases smoothly', () => {
  const { owner, state, lease } = fixture(3);
  const trace = [];
  owner.noteEngagement();
  for (let tick = 0; tick < 420; tick++) {
    owner.update(STEP, state);
    trace.push(lease());
    if (tick < 240 && tick % 30 === 0) owner.noteEngagement();
  }
  const deltas = trace.slice(1).map((scale, i) => Math.abs(scale - trace[i]));
  assert.ok(Math.max(...deltas) <= 0.01, `largest per-tick step ${Math.max(...deltas)}`);
  assert.ok(trace.some((scale) => scale === COMBAT_PACE_MIN_SCALE), 'reaches the exact 0.88 floor');
  assert.ok(trace.every((scale) => scale >= COMBAT_PACE_MIN_SCALE && scale <= 1));
  assert.equal(trace.at(-1), 1, 'the lease fully releases after engagement ends');
  assert.ok(trace.slice(130, 220).every((scale) => scale > 1 - 0.120001), 'never dips below the floor');
});

test('fewer than three engaged hostiles or an expired engagement window leaves full speed', () => {
  const sparse = fixture(2);
  sparse.owner.noteEngagement();
  advance(sparse.owner, sparse.state, 180);
  assert.equal(sparse.lease(), 1);

  const expired = fixture(3);
  expired.owner.noteEngagement();
  advance(expired.owner, expired.state, 90);
  assert.ok(expired.lease() < 1);
  advance(expired.owner, expired.state, 420);
  assert.equal(expired.lease(), 1);
});

test('player combat events feed engagement through the bullet-time owner and the accessibility toggle clears it', () => {
  const { state, bus, timeEffects, lease, player } = fixture(3);
  const system = Object.create(bulletTime);
  system.init({ state, bus, timeEffects });
  system._combatPace = createCombatPaceController(timeEffects, { enabled: (nextState) => adaptiveCombatPaceEnabled(nextState, true) });
  advance(system, state, 90);
  assert.equal(lease(), 1);

  bus.emit('combat:fire', { ownerId: player.id });
  advance(system, state, 120);
  assert.ok(lease() < 1, 'a player shot engages the pace trigger');

  state.settings.accessibility[ADAPTIVE_PACE_ACCESSIBILITY_KEY] = false;
  bus.emit('settings:changed', { section: 'accessibility', key: ADAPTIVE_PACE_ACCESSIBILITY_KEY, value: false });
  assert.equal(lease(), 1);
  system.destroy();
});

test('damage and latch events also count as engagement, while enemy-only actions do not', () => {
  for (const [event, payload] of [
    ['combat:damage', { targetId: 1, attackerId: 8 }],
    ['tether:attached', { actorId: 1 }],
  ]) {
    const { state, bus, timeEffects, lease } = fixture(3);
    const system = Object.create(bulletTime);
    system.init({ state, bus, timeEffects });
    system._combatPace = createCombatPaceController(timeEffects, { enabled: (nextState) => adaptiveCombatPaceEnabled(nextState, true) });
    system.update(STEP, state);
    bus.emit(event, { ...payload, ownerId: 99 });
    advance(system, state, 120);
    assert.ok(lease() < 1, `${event} engages`);
    system.destroy();
  }

  const enemyOnly = fixture(3);
  const system = Object.create(bulletTime);
  system.init({ state: enemyOnly.state, bus: enemyOnly.bus, timeEffects: enemyOnly.timeEffects });
  system._combatPace = createCombatPaceController(enemyOnly.timeEffects, { enabled: (nextState) => adaptiveCombatPaceEnabled(nextState, true) });
  system.update(STEP, enemyOnly.state);
  enemyOnly.bus.emit('combat:fire', { ownerId: 8 });
  advance(system, enemyOnly.state, 120);
  assert.equal(enemyOnly.lease(), 1);
  system.destroy();
});

test('the pace cue is faint, follows the smooth depth, and never kicks camera trauma', () => {
  const { state, timeEffects } = fixture(3);
  const shake = [];
  state.render = { cameraCtrl: { addTrauma: (amount, cause) => shake.push({ amount, cause }) } };
  const presentation = Object.assign(Object.create(feel), { state });
  const frame = () => presentation._updateCombatPaceCue(0.25, { active: false });
  frame();
  assert.equal(state.render.combatPaceVignette || 0, 0);

  timeEffects.set(COMBAT_PACE_TIME_SOURCE, { scale: COMBAT_PACE_MIN_SCALE });
  frame();
  const fullCue = state.render.combatPaceVignette;
  assert.ok(fullCue > 0.06 && fullCue <= 0.08, `faint vignette ${fullCue}`);
  assert.deepEqual(shake, [], 'no screen shake is part of the cue');
  assert.ok(combatPaceThrusterStretch(state) > 1.1 && combatPaceThrusterStretch(state) < 1.2);
  assert.ok(combatPaceBoltStreakScale(state) > 1.08 && combatPaceBoltStreakScale(state) < 1.15);

  state.settings.video.motionReduce = true;
  frame();
  assert.ok(state.render.combatPaceVignette < fullCue, 'reduced motion softens the wash');
  const beforePhoto = state.render.combatPaceVignette;
  presentation._updateCombatPaceCue(0.25, { active: true });
  assert.ok(state.render.combatPaceVignette < beforePhoto, 'a photo mode fades rather than hard-cuts the cue');
});

test('the audio treatment is low depth and limited to music/ambience rates', () => {
  const open = adaptivePaceAudioMix(0);
  const half = adaptivePaceAudioMix(0.5);
  const full = adaptivePaceAudioMix(1);
  assert.equal(open.cutoffHz, ADAPTIVE_PACE_AUDIO.openHz);
  assert.equal(open.rate, 1);
  assert.ok(full.cutoffHz >= 8500 && full.cutoffHz <= 9500, `slight low-pass ${full.cutoffHz}`);
  assert.ok(full.rate <= 0.944 && full.rate >= 0.891, `one-to-two semitone rate ${full.rate}`);
  assert.ok(half.cutoffHz > full.cutoffHz && half.rate > full.rate);
  assert.ok(ADAPTIVE_PACE_AUDIO.semitoneDrop >= 1 && ADAPTIVE_PACE_AUDIO.semitoneDrop <= 2);
  const audioOwner = Object.assign(Object.create(audio), { rt: { _adaptivePacePitch: 0.92, _scoreIdentity: null } });
  assert.equal(audioOwner._noteFreq('A', 4), 440, 'cue and weapon-adjacent note math is not pitch-shifted');
  assert.ok(Math.abs(audioOwner._musicNoteFreq('A', 4) - 440 * 0.92) < 1e-9, 'only the music bed is pitch-shifted');
});

test('the feature ships off behind one constant and the player control is the plain accessibility preference', () => {
  assert.equal(ADAPTIVE_PACE_DEFAULT, false);
  const settings = createGameState(1).settings;
  assert.equal(settings.gameplay.adaptiveCombatPace, undefined);
  assert.equal(settings.accessibility[ADAPTIVE_PACE_ACCESSIBILITY_KEY], true);
  assert.equal(adaptiveCombatPaceEnabled({ settings }, true), true);
  settings.accessibility[ADAPTIVE_PACE_ACCESSIBILITY_KEY] = false;
  assert.equal(adaptiveCombatPaceEnabled({ settings }, true), false);
  assert.equal(adaptiveCombatPaceEnabled({ settings }, false), false);

  const source = readFileSync(new URL('../src/ui/screens/settings.js', import.meta.url), 'utf8');
  assert.ok(source.includes("'Slow-motion in heavy fights'"));
  assert.equal(source.includes("'Adaptive combat pace'"), false);
});
