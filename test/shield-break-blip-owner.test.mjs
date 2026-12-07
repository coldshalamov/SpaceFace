import test from 'node:test';
import assert from 'node:assert/strict';
import { createBus } from '../src/core/eventBus.js';
import { audio } from '../src/audio/audioSystem.js';

function makeState(tick = 300, simTime = 5) {
  const playerEntity = { id: 'player', pos: { x: 0, z: 0 }, isPlayer: true };
  const npcEntity = { id: 'npc', pos: { x: 400, z: 0 }, isPlayer: false };
  return {
    tick,
    simTime,
    playerId: 'player',
    entities: new Map([['player', playerEntity], ['npc', npcEntity]]),
    player: {
      tether: { active: false, phase: 'slack', load: 0, strain: 0 },
      cargo: { items: {} },
    },
    settings: {
      audio: { muted: false, master: 1, sfx: 1, music: 0 },
      video: { motionReduce: false },
    },
    audioRuntime: {},
  };
}

function makeHost(tick = 300, simTime = 5) {
  try { audio.destroy(); } catch (_) {}
  const bus = createBus();
  const plays = [];
  const state = makeState(tick, simTime);
  const host = Object.create(audio);
  host.play = function playSpy(recipeId, opts) {
    plays.push({ recipeId, opts });
    return { recipeId };
  };
  host.init({ state, bus, helpers: {} });
  return { bus, plays, state, host };
}

test('one shield break plays ui_deny exactly once even with echoes', () => {
  const { bus, plays } = makeHost(300, 5);
  try {
    bus.emit('shieldDown', { combatantId: 'player', pos: { x: 0, z: 0 } });
    // Same-break echoes on the same sim tick must collapse to one blip.
    bus.emit('shieldDown', { combatantId: 'player', pos: { x: 0, z: 0 } });
    bus.emit('shieldDown', { combatantId: 'player', pos: { x: 0, z: 0 } });
    const blips = plays.filter((p) => p.recipeId === 'sfx_ui_error');
    assert.equal(blips.length, 1, 'exactly one ui_deny blip per shield break');
  } finally {
    try { audio.destroy(); } catch (_) {}
  }
});

test('a genuinely later break plays a second blip after the sim window', () => {
  const { bus, plays, state } = makeHost(300, 5);
  try {
    bus.emit('shieldDown', { combatantId: 'player', pos: { x: 0, z: 0 } });
    assert.equal(plays.filter((p) => p.recipeId === 'sfx_ui_error').length, 1);
    // Advance sim time past the 0.18 s guard window — a new break must blip again.
    state.simTime += 0.5;
    state.tick += 30;
    bus.emit('shieldDown', { combatantId: 'player', pos: { x: 0, z: 0 } });
    assert.equal(plays.filter((p) => p.recipeId === 'sfx_ui_error').length, 2, 'second break after window blips again');
  } finally {
    try { audio.destroy(); } catch (_) {}
  }
});

test('an NPC shield break stays silent on the warning blip', () => {
  const { bus, plays } = makeHost(300, 5);
  try {
    bus.emit('shieldDown', { combatantId: 'npc', pos: { x: 400, z: 0 } });
    assert.equal(plays.filter((p) => p.recipeId === 'sfx_ui_error').length, 0, 'NPC break has no ui_deny blip');
    // The universal collapse voice still plays for NPCs.
    assert.ok(plays.some((p) => p.recipeId === 'sfx.shieldBreak'), 'universal shield voice still plays');
  } finally {
    try { audio.destroy(); } catch (_) {}
  }
});
