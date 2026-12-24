// GATE-STRANGER-LOG: telemetry stranger firsts/counts and the pure one-page formatter.
import test from 'node:test';
import assert from 'node:assert/strict';

import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { createTelemetry } from '../src/systems/telemetry.js';
import { strangerLogText } from '../src/observability/strangerLog.js';

function boot() {
  const bus = createBus();
  const state = createGameState(1401);
  state.playerId = 42;
  state.run = { wave: 9 };
  const telemetry = createTelemetry(bus, state);
  return { bus, state, telemetry };
}

test('stranger firsts come only from the player\'s own acts; refusals dedup inside a second', () => {
  const { bus, state, telemetry } = boot();
  try {
    bus.emit('game:new', {});
    bus.emit('combat:fire', { ownerId: 7 });
    bus.emit('tether:attached', { actorId: 7 });
    let s = telemetry.getSessionStats().stranger;
    assert.equal(s.firstShotAt, -1, 'another ship\'s shot is not the first shot');
    assert.equal(s.tools.rope, -1, 'another ship\'s latch is not the first Rope');
    bus.emit('combat:fire', { ownerId: 42 });
    bus.emit('tether:attached', { actorId: 42 });
    bus.emit('telekinesis:cast', { thrown: 0 });
    bus.emit('telekinesis:cast', { thrown: 2 });
    s = telemetry.getSessionStats().stranger;
    assert.ok(s.firstShotAt >= 0);
    assert.ok(s.tools.rope >= 0);
    assert.ok(s.tools.telekinesis >= 0);
    bus.emit('telekinesis:refused', { reason: 'cooldown' });
    bus.emit('telekinesis:refused', { reason: 'cooldown' });
    bus.emit('telekinesis:refused', { reason: 'orbit_mass_cap' });
    assert.equal(telemetry.getSessionStats().stranger.refusals.telekinesis, 1,
      'two refusals inside a second count once; orbit_mass_cap never counts');
    bus.emit('haul:grew', { count: 2 });
    bus.emit('haul:grew', { count: 3 });
    s = telemetry.getSessionStats().stranger;
    assert.equal(s.haulMax, 3);
    assert.ok(s.haulThreeAt >= 0);
    // Swung kill and the dry stretch between two kills in one wave.
    state.simTime = 0;
    bus.emit('run:wavePlanned', { wave: 4 });
    state.simTime = 10;
    bus.emit('entity:killed', { id: 90, killerId: 42 });
    state.simTime = 100;
    bus.emit('entity:killed', { id: 91, killerId: 42, cause: 'massline_whip' });
    s = telemetry.getSessionStats().stranger;
    assert.ok(s.firstSwingKillAt >= 0, 'the whip kill is the first swung kill');
    assert.deepEqual(s.longestDry, { ms: 90000, round: 4 });
    bus.emit('game:exitToMenu', {});
    assert.equal(telemetry.getSessionStats().stranger.quit.round, 9, 'quitting records the round');
  } finally {
    telemetry.dispose();
  }
});

test('serialize copies the launch rows into stranger.launches and the current session is last', () => {
  const { state, telemetry } = boot();
  try {
    const rows = [{ door: 'swarm', again: false, pressToControlMs: 4200, firstTwentyGapMs: 30 }];
    state.hitchRecorder = { launches: () => rows.map(r => ({ ...r })) };
    const all = telemetry.getAllSessions();
    assert.deepEqual(all.at(-1).stranger.launches, rows);
  } finally {
    telemetry.dispose();
  }
});

const FRAMES = { meanFps: 58.26, proof: { frameTime: { p95Ms: 62 } }, worst: [{ tick: 5, ms: 84 }, { tick: 0, ms: 999 }] };
const MACHINE = { gpu: 'NVIDIA GeForce RTX 4070', memoryGb: 16, platformVersion: 14 };

function fixtureSession() {
  return {
    sessionId: 'SECRET-SESSION-ID',
    playerId: 'SECRET-PLAYER-NAME',
    path: '/home/secret-personal/save-slot',
    stranger: {
      firstShotAt: 12000, firstRopeAt: 63000, firstSwingKillAt: -1, haulThreeAt: 300000, haulMax: 5,
      tools: { rope: 63000, telekinesis: -1, shove: 90000, pull: 95000, bomb: 400000, pin: -1, plow: 500000 },
      longestDry: { ms: 107000, round: 4 },
      refusals: { telekinesis: 2, bomb: 0, pin: 1, beam: 0, countermeasure: 3 },
      failedLaunches: [{ atMs: 44000, stage: 'loading' }],
      quit: { atMs: 842000, round: 9 },
      launches: [
        { door: 'swarm', again: false, pressToControlMs: 4200 },
        { door: 'swarm', again: true, pressToControlMs: 2800 },
      ],
    },
    deathLog: [{ atMs: 720000, round: 7, killerName: 'Bruiser', cause: 'kinetic' }],
  };
}

test('the page prints every fact in order, never for what did not happen, and no identity', () => {
  const text = strangerLogText(fixtureSession(), FRAMES, MACHINE, fixtureSession());
  const lines = text.trim().split('\n');
  assert.equal(lines[0], 'Launch to control: 4.2s');
  assert.ok(lines.includes('First shot: 0:12'));
  assert.ok(lines.includes('First Rope: 1:03'));
  assert.ok(lines.includes('First swung kill: never'));
  assert.ok(lines.includes('First haul of 3: 5:00'));
  assert.ok(lines.includes('Largest haul: 5'));
  assert.ok(lines.includes('Telekinesis: never'));
  assert.ok(lines.includes('Pin: never'));
  assert.ok(lines.includes('Death at 12:00, round 7: Bruiser'));
  assert.ok(lines.includes('Again to control: 2.8s'));
  assert.ok(lines.includes('Longest without a kill: 1:47 in round 4'));
  assert.ok(lines.includes('Telekinesis refused: 2'));
  assert.ok(lines.includes('Bomb refused: never'));
  assert.ok(lines.includes('Frames a second: 58.3'));
  assert.ok(lines.includes('Frame time nineteen in twenty beat: over 62 ms'));
  assert.ok(lines.includes('Longest gap: 84 ms'), 'the tick-0 row is not a gap');
  assert.ok(lines.includes('Launch failed at 0:44: loading'));
  assert.ok(lines.includes('Quit at 14:02, round 9'));
  const beforeIdx = lines.indexOf('The session before');
  assert.ok(beforeIdx > 0, 'the previous session section exists');
  assert.equal(lines.filter(l => l.startsWith('Frames a second')).length, 1, 'frame lines print once, for the current session only');
  assert.deepEqual(lines.slice(-3), [
    'Graphics: NVIDIA GeForce RTX 4070',
    'Memory: 8 GB or more',
    'Windows: Windows 11',
  ]);
  for (const secret of ['SECRET-SESSION-ID', 'SECRET-PLAYER-NAME', '/home/secret-personal']) {
    assert.equal(text.includes(secret), false, `the page never prints ${secret}`);
  }
});

test('an empty session reads never throughout and unknown machine facts read not known', () => {
  const text = strangerLogText({ stranger: {}, deathLog: [] }, null, { gpu: 'unknown', memoryGb: null, platformVersion: null }, null);
  assert.ok(text.includes('First shot: never'));
  assert.ok(text.includes('Quit: never'));
  assert.ok(text.includes('Failed launches: never'));
  assert.ok(text.includes('Longest without a kill: never'));
  assert.deepEqual(text.trim().split('\n').slice(-3), [
    'Graphics: not known',
    'Memory: not known',
    'Windows: not known',
  ]);
});
