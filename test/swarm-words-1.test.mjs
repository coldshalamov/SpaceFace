// SWARM-WORDS-1 — the words on screen in Swarm's first rounds are right, once, and in the right
// place. One focused test per fix from the fresh-eyes pass (SWARM-15-LOOK-1 findings 7–10, 12).
//
// Run: node --test test/swarm-words-1.test.mjs
import assert from 'node:assert/strict';
import test from 'node:test';

import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { createRunState } from '../src/core/runState.js';
import { PILOT_NODES } from '../src/data/pilotTree.js';
import {
  doctrineTellGeometryKey,
  resolveDoctrineTellPlacement,
} from '../src/ui/hud.js';
import {
  swarmJuiceHud,
  swarmSlamBanner,
  swarmRoundAnswer,
} from '../src/ui/swarmJuiceHud.js';
import { latchTargetWithinReach } from '../src/ui/line/model.js';
import { lineReachForEntity } from '../src/ui/radar.js';
import { INPUT_WINDOWS } from '../src/data/inputWindows.js';
import {
  readoutLevel,
  swarmChainReadout,
} from '../src/ui/survivalHud.js';
import {
  gateBearingWordFor,
  survivalAnnounce,
  waveOpeningLine,
} from '../src/systems/survivalAnnounce.js';

// ── 1. The INCOMING tell is measured with the sentence it actually prints ──────────────────────

test('tell geometry is keyed on the final hint and pack count, not the push-time placeholder', () => {
  const lead = doctrineTellGeometryKey('INCOMING', 'Sidestep or send it back', 1);
  const hintless = doctrineTellGeometryKey('INCOMING', '', 1);
  const pack = doctrineTellGeometryKey('INCOMING', 'Sidestep or send it back', 3);
  assert.notEqual(lead, hintless, 'a hint-less measurement is a different chip');
  assert.notEqual(lead, pack, 'the pack count widens the kind word, so it is a different chip');
});

test('a chip seated from the final width stays inside the left safe margin', () => {
  // The reported frame read `COMING Sidestep or send it back`: a 280px sentence seated from a
  // narrow, hint-less box. A 120px seat is legal for the sentence it measured and clips the one
  // the player reads; the final-width seat keeps both edges inside the 8px safe margin.
  const finalWidth = 280;
  const staleSeat = resolveDoctrineTellPlacement(
    1280, 720, { x: 0, y: 360, onScreen: false }, 0, null, null, { width: 120, height: 24 },
  );
  assert.ok(staleSeat.x - finalWidth / 2 < 8, 'the narrow seat would clip the full sentence');
  const finalSeat = resolveDoctrineTellPlacement(
    1280, 720, { x: 0, y: 360, onScreen: false }, 0, null, null, { width: finalWidth, height: 28 },
  );
  assert.ok(finalSeat.x - finalWidth / 2 >= 8, 'the final-width seat holds the left margin');
  assert.ok(finalSeat.y - finalSeat.height / 2 >= 8);
});

// ── 3. One round plate, one Kiln line, and round one keeps its time ───────────────────────────

test('the slam card carries the round words once — no ROUND/N under the Round Plate', () => {
  const round1 = swarmSlamBanner({ wave: 1, arenaId: 'helios_core' });
  assert.equal(round1.kicker, '', 'the persistent plate already says ROUND 1');
  assert.equal(round1.title, '', 'the persistent plate already says Doors Open');
  // Rounds 1-5 are the one-verb ladder: the card says the wave table's own question (its verb sits under it).
  assert.equal(round1.sub, swarmRoundAnswer(1, 'helios_core').question);
  assert.equal(round1.kiln, 'Doors open, darling. Do try.',
    'round one carries her one opening line above the question — the announcer no longer speaks it');

  const round2 = swarmSlamBanner({ wave: 2, arenaId: 'helios_core' });
  assert.equal(round2.sub, swarmRoundAnswer(2, 'helios_core').question);
  assert.equal(round2.kiln, null, 'a later ladder card is the question and its key — no second line');
});

test('run:waveStarted does not wipe the round-one plate', () => {
  const hud = Object.create(swarmJuiceHud);
  hud.state = { simTime: 0.5, run: { arenaId: 'helios_core' } };
  hud._dom = null;
  hud._onSlam({ wave: 1 });
  assert.equal(hud._slam.wave, 1);
  hud._onFight({ wave: 1 });
  assert.ok(hud._slam, 'the same wave’s start leaves the plate on the glass');
  assert.equal(hud._fightUntil, 0, 'and does not replace it with a bare FIGHT');
  hud._onFight({ wave: 2 });
  assert.equal(hud._slam, null, 'a stale plate from another wave is retired');
});

// ── 4a. The compass names the door the pack actually pours out of ────────────────────────────

function foundryState() {
  const state = createGameState(7);
  state.mode = 'flight';
  state.tick = 0;
  state.simTime = 0;
  const run = createRunState({ kind: 'survival', seed: 7 });
  run.ruleset = 'swarm';
  run.arenaId = 'helios_core';
  run.phase = 'wave_intro';
  run.wave = 1;
  state.run = run;
  const player = { id: 1, type: 'ship', alive: true, team: 0, pos: { x: 0, z: 0 }, radius: 8, mass: 12 };
  state.entities.set(player.id, player);
  state.playerId = player.id;
  return state;
}

test('Foundry round one reads east: the gatehouse is the door, not the planned gate vector', () => {
  const state = foundryState();
  assert.equal(gateBearingWordFor(state, 1, { gateGroup: 'ne' }), 'the east');
  const plan = {
    packages: [{ gateGroup: 'ne', role: 'mass', enemyId: 'wasp_swarmer', count: 10 }],
    swarm: {},
  };
  assert.match(
    waveOpeningLine(1, plan, (pkg) => gateBearingWordFor(state, 1, pkg)),
    /Contact from the east\./,
  );
});

test('a live Foundry opening speaks the door word, not the gate table', () => {
  const state = foundryState();
  const raw = createBus();
  const emitted = [];
  const bus = {
    on: raw.on.bind(raw),
    off: raw.off.bind(raw),
    once: raw.once.bind(raw),
    emit(event, payload) { emitted.push({ event, payload }); raw.emit(event, payload); },
  };
  survivalAnnounce.init({ state, bus, helpers: {} });
  try {
    bus.emit('run:wavePlanned', {
      wave: 1,
      plan: {
        ok: true,
        packages: [{ gateGroup: 'ne', role: 'mass', enemyId: 'wasp_swarmer', count: 10 }],
        swarm: {},
      },
    });
    const opening = emitted.find((e) => e.event === 'voice:say' && /ROUND 1/.test(e.payload.text));
    assert.ok(opening, 'round one still opens');
    assert.match(opening.payload.text, /Contact from the east\./);
    assert.doesNotMatch(opening.payload.text, /southwest/);
  } finally {
    survivalAnnounce.destroy();
  }
});

test('a reinforcement tell names the receipt’s true arrival point', () => {
  const state = foundryState();
  const raw = createBus();
  const emitted = [];
  const bus = {
    on: raw.on.bind(raw),
    off: raw.off.bind(raw),
    once: raw.once.bind(raw),
    emit(event, payload) { emitted.push({ event, payload }); raw.emit(event, payload); },
  };
  survivalAnnounce.init({ state, bus, helpers: {} });
  try {
    state.simTime = 10;
    const spoke = survivalAnnounce._tryReinforcementTell(1, {
      wave: 1, reinforcement: true, gateGroup: 'ne', admitted: 2, tick: 9,
      arrival: { x: -200, z: 0 },
    });
    assert.equal(spoke, true);
    const alert = emitted.find((e) => e.event === 'alert');
    assert.ok(alert, 'the arrival tell still speaks');
    assert.match(alert.payload.text, /out of the east\./);
    assert.doesNotMatch(alert.payload.text, /southwest/);
  } finally {
    survivalAnnounce.destroy();
  }
});

// ── 4c. A latch caption never points past the Line’s reach ───────────────────────────────────

test('the latch caption reads the radar’s live Line reach', () => {
  const state = { playerId: 1 };
  const player = { id: 1, pos: { x: 0, z: 0 }, data: { derived: { tetherSpoolMult: 1 } } };
  assert.equal(latchTargetWithinReach(state, player, { pos: { x: 380, z: 0 }, radius: 6 }), true);
  assert.equal(latchTargetWithinReach(state, player, { pos: { x: 520, z: 0 }, radius: 6 }), false);
});

test('the latch caption reads in reach across the sim’s 12% reach margin band, and not past it', () => {
  const state = { playerId: 1 };
  const player = { id: 1, pos: { x: 0, z: 0 }, data: { derived: { tetherSpoolMult: 1 } } };
  const reach = lineReachForEntity(state, player);
  const inBand = reach * (1 + INPUT_WINDOWS.rangeMarginFrac) - 1;
  assert.ok(inBand > reach, 'the band lies beyond the bare reach');
  assert.equal(latchTargetWithinReach(state, player, { pos: { x: inBand, z: 0 }, radius: 0 }), true,
    'a target inside the margin band is one the sim latches, so the glass says in reach');
  assert.equal(latchTargetWithinReach(state, player, { pos: { x: reach * (1 + INPUT_WINDOWS.rangeMarginFrac) + 2, z: 0 }, radius: 0 }), false);
});

// ── 5a. One level for both readouts ──────────────────────────────────────────────────────────

test('the corner LV and the centre LEVEL read the event’s level on the level-up frame', () => {
  assert.equal(readoutLevel(1, 2, 10, 5), 2, 'ride live: the event level is the truth');
  assert.equal(readoutLevel(1, 2, 10, 11), 1, 'ride over: the run snapshot owns it again');
  assert.equal(readoutLevel(3, 2, 10, 5), 3, 'a lagging ride never lowers the level');
});

// ── 5d. No ×1 chain readout before a multiplier exists ───────────────────────────────────────

test('the chain readout stays off until a real multiplier is on it', () => {
  assert.equal(swarmChainReadout(1), null);
  assert.equal(swarmChainReadout(4), null);
  assert.equal(swarmChainReadout(5).mult, '×1.5', 'five kills is the first real step');
  assert.equal(swarmChainReadout(10).mult, '×2');
});

// ── 5e. The Cue Sight card uses the plain gun-family name ────────────────────────────────────

test('Cue Sight names the Impact gun, never the internal “kick-gun”', () => {
  const node = PILOT_NODES.find((n) => n.id === 'bruiser_cue_sight');
  assert.ok(node, 'the node still exists');
  assert.doesNotMatch(node.text, /kick-gun/i);
  assert.match(node.text, /Impact gun/);
});
