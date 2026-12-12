// fh2-mix-enemy-bomb-arm: an arming enemy bomb is heard by mechanism, positionally.
// Real producer: src/systems/bombs.js drop() + its fixed-step update (warning phase,
// warningAt/resolveAt are producer-set). Real countdown handler: bindBombAudio /
// syncBombBlinkTicks in src/audio/bombAudio.js, fed a play() recorder host.
import assert from 'node:assert/strict';
import test from 'node:test';

import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { BOMB_DEFS, BOMB_DRIFT } from '../src/data/bombs.js';
import { bombs } from '../src/systems/bombs.js';
import {
  BOMB_AUDIO_CUES, BOMB_RACK_CUES, bindBombAudio, resolveBombPhaseVoice, syncBombBlinkTicks,
} from '../src/audio/bombAudio.js';
import { BOMB_BLINK_CADENCE } from '../src/audio/massAwareSound.js';

const DT = 1 / 60;

function boot() {
  const state = createGameState(47);
  state.mode = 'flight';
  state.simTime = 0;
  state.playerId = 1;
  const player = {
    id: 1, type: 'ship', alive: true, team: 0, mass: 32, radius: 6, rot: 0,
    pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 },
  };
  const enemy = {
    id: 2, type: 'ship', alive: true, team: 1, mass: 32, radius: 6, rot: 0,
    pos: { x: 40, z: 15 }, vel: { x: 0, z: 0 },
  };
  state.entities.set(player.id, player);
  state.entities.set(enemy.id, enemy);
  state.entityList = [player, enemy];
  const bus = createBus();
  let nextId = 50;
  const helpers = {
    spawnEntity(spec) {
      const entity = { id: nextId++, alive: true, hull: 1, hullMax: 1, ...spec };
      state.entities.set(entity.id, entity);
      state.entityList.push(entity);
      return entity;
    },
    routeCombatDamage() { return { ok: true }; },
    combatPhysics: { applyImpulse() { return true; } },
  };
  const system = Object.create(bombs);
  system.init({ state, bus, helpers });
  const calls = [];
  const host = {
    state,
    rt: { loops: {}, _paused: false },
    play(recipeId, opts = {}) {
      calls.push({
        recipeId, gain: opts.gain, rate: opts.rate, warning: opts.warning, lockRate: opts.lockRate,
        position: opts.position ? { x: opts.position.x, z: opts.position.z } : null,
      });
      return { recipeId };
    },
    _emitPresentationCaption() {},
  };
  bindBombAudio(host, bus);
  return {
    state, bus, system, player, enemy, host, calls,
    tick(n = 1) {
      for (let i = 0; i < n; i++) {
        state.simTime += DT;
        state.tick += 1;
        system.update(DT, state);
      }
    },
    // Audio frames only: advance the sim clock the handler reads, never the producer.
    runAudioUntil(endS) {
      while (state.simTime <= endS) {
        syncBombBlinkTicks(host);
        state.simTime += DT;
        state.tick += 1;
      }
    },
  };
}

function loadRack(t, payloadId) {
  const rt = t.state.bombs, def = BOMB_DEFS[payloadId];
  const free = rt.rack.cells.findIndex((c) => !c || !c.count);
  if (free >= 0) rt.rack.cells[free] = { id: payloadId, count: def.magazine };
  rt.selectedId = payloadId;
}

function armFromEnemy(payloadId) {
  const t = boot();
  try {
    const bomb = t.system.drop(t.enemy, payloadId, t.state);
    assert.ok(bomb, `${payloadId}: producer dropped the enemy bomb`);
    assert.equal(bomb.data.bombId, payloadId);
    assert.equal(bomb.data.ownerId, t.enemy.id);
    let guard = 0;
    while (bomb.data.phase !== 'warning' && guard++ < 600) t.tick(1);
    assert.equal(bomb.data.phase, 'warning', `${payloadId}: producer primed it (proximity/fuze)`);
    // Producer-set warning window only — no invented span.
    assert.ok(bomb.data.resolveAt - bomb.data.warningAt <= BOMB_DRIFT.warningS + 1e-9);
    assert.ok(bomb.data.armed, `${payloadId}: armed before warning`);
    return { t, bomb };
  } catch (err) {
    t.bus.clear();
    throw err;
  }
}

test('enemy bomb families arm positionally by mechanism, and countdown ticks sit on the bomb', () => {
  const armRates = {}, tickRates = {};
  for (const payloadId of ['bomb_singularity', 'bomb_frag', 'bomb_emp']) {
    const { t, bomb } = armFromEnemy(payloadId);
    try {
      const voice = resolveBombPhaseVoice(payloadId, 'arm');
      assert.ok(!t.calls.some(c => c.recipeId === BOMB_RACK_CUES.cycle), 'enemy release never clicks our rack');
      assert.equal(t.calls.filter(c => c.recipeId === 'sfx_massline_bomb_drop').length, 1);
      const arms = t.calls.filter((c) => c.warning === true);
      assert.equal(arms.length, 1, `${payloadId}: one arm voice through the live handler`);
      assert.equal(arms[0].recipeId, BOMB_AUDIO_CUES[payloadId].recipeId, `${payloadId}: mechanism recipe`);
      assert.equal(arms[0].recipeId, voice.recipeId);
      assert.equal(arms[0].rate, voice.rate, `${payloadId}: family arm rate`);
      assert.equal(arms[0].gain, voice.gain);
      assert.ok(arms[0].position, `${payloadId}: arm voice is positional`);
      assert.ok(Math.hypot(arms[0].position.x, arms[0].position.z) > 20, `${payloadId}: armed away from the player, behind enemy cover`);
      armRates[payloadId] = arms[0].rate;

      const before = t.calls.length;
      const at = { ...bomb.pos };
      t.runAudioUntil(bomb.data.resolveAt);
      const ticks = t.calls.slice(before).filter((c) => c.recipeId === BOMB_BLINK_CADENCE.TICK_RECIPE_ID);
      assert.ok(ticks.length >= 1, `${payloadId}: warning bomb emits countdown ticks`);
      tickRates[payloadId] = ticks[0].rate;
      for (const tick of ticks) {
        assert.deepEqual(tick.position, at, `${payloadId}: tick positioned on the bomb`);
        assert.equal(tick.lockRate, true);
      }
    } finally {
      t.bus.clear();
    }
  }
  assert.ok(tickRates.bomb_singularity < tickRates.bomb_frag && tickRates.bomb_frag < tickRates.bomb_emp);
  assert.ok(armRates.bomb_singularity < armRates.bomb_frag, 'singularity arm sinks below frag');
  assert.ok(armRates.bomb_frag < armRates.bomb_emp, 'EMP arm sits above frag');
});

test('a live Dart clicks at the current hull through catch, release, contact and slot reuse', () => {
  const { state, host, enemy, bus, calls } = boot();
  enemy.occupantGeneration = 9;
  const start = { entityId: enemy.id, sourceGeneration: 9, tick: 0, doctrineId: 'detonator_run',
    kind: 'detonator_fuse', phase: 'fuse_cue', durationTicks: 130 };
  const sync = tick => {
    state.tick = tick; state.simTime = tick / 60;
    return syncBombBlinkTicks(host);
  };
  bus.emit('ai:telegraph', start);
  assert.equal(sync(0), 1);
  bus.emit('detonator:lineFuse', { ...start, tick: 6, armAtTick: null });
  bus.emit('ai:doctrinePhase', { ...start, tick: 7, phase: 'breakaway' });
  enemy.pos.x = -110;
  assert.equal(sync(150), 1);
  assert.equal(calls.at(-1).position.x, -110);
  bus.emit('detonator:lineFuse', { ...start, tick: 151, armAtTick: 166 });
  enemy.pos.x = 215;
  assert.equal(sync(165), 1);
  assert.equal(calls.at(-1).position.x, 215);
  assert.ok(calls.at(-1).rate > calls[0].rate);
  bus.emit('detonator:detonated', { entityId: enemy.id, occupantGeneration: 9, tick: 170 });
  assert.equal(sync(190), 0);
  bus.emit('ai:telegraph', { ...start, tick: 191 });
  assert.equal(sync(191), 1);
  enemy.occupantGeneration++;
  assert.equal(sync(250), 0, 'replacement occupant is silent');
  bus.emit('ai:telegraph', { ...start, tick: 251, sourceGeneration: 10 });
  bus.emit('sector:exit', {});
  assert.equal(sync(252), 0);
});

test('no countdown ticks after the bomb is spent', () => {
  const { t, bomb } = armFromEnemy('bomb_frag');
  try {
    assert.equal(bomb.data.phase, 'warning');
    t.runAudioUntil(bomb.data.resolveAt);
    const ticksBefore = t.calls.filter((c) => c.recipeId === BOMB_BLINK_CADENCE.TICK_RECIPE_ID).length;
    assert.ok(ticksBefore >= 1, 'bomb ticked while warning');

    let guard = 0;
    while (bomb.data.phase !== 'spent' && guard++ < 120) t.tick(1);
    assert.equal(bomb.data.phase, 'spent', 'producer spent the frag bomb');
    assert.equal(bomb.alive, false);

    t.runAudioUntil(t.state.simTime + 2);
    const ticksAfter = t.calls.filter((c) => c.recipeId === BOMB_BLINK_CADENCE.TICK_RECIPE_ID).length;
    assert.equal(ticksAfter, ticksBefore, 'spent bombs end their ticks');
  } finally {
    t.bus.clear();
  }
});

test('own launch keeps the bay click, not the payload mechanism', () => {
  const t = boot();
  try {
    loadRack(t, 'bomb_frag');
    const bomb = t.system.drop(t.player, 'bomb_frag', t.state);
    assert.ok(bomb, 'producer dropped the player bomb');
    const clicks = t.calls.filter((c) => c.recipeId === BOMB_RACK_CUES.cycle);
    assert.equal(clicks.length, 1, 'one rack click at launch through the live handler');
    const voice = resolveBombPhaseVoice('bomb_frag', 'release');
    assert.equal(clicks[0].rate, voice.rate);
    assert.equal(clicks[0].gain, voice.gain);
    assert.deepEqual(clicks[0].position, { x: bomb.pos.x, z: bomb.pos.z });
    assert.equal(
      t.calls.some((c) => c.recipeId === BOMB_AUDIO_CUES.bomb_frag.recipeId),
      false, 'no frag burst at launch — the mechanism sounds on arm/detonate, not on release',
    );
  } finally {
    t.bus.clear();
  }
});
