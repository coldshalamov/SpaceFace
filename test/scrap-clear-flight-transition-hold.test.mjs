// CODEX-DS-CLEANUP-SCRAP-HOLD — the final paid scrap must arrive when the draft opens.
//
// design/program/vm-results/t4-round5-maw-scrap-visuals-a.md, "Cleanup-sweep visual miss":
// a cleanup `swarm:scrapSwept` is emitted by survivalRewards on the cleanup->draft transition
// (`_onTransitioned`), the draft screen holds the world clock at 0, and the renderer's ghost was
// left frozen on the floor with no arrival cue. These tests drive the real survivalRewards
// transition and the real module entry the renderer calls, then present the held frame.
import assert from 'node:assert/strict';
import test from 'node:test';

import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { createRunState } from '../src/core/runState.js';
import { CREDIT_CHIP_KIND } from '../src/data/killRewards.js';
import { runSession } from '../src/systems/runSession.js';
import { survivalRewards } from '../src/systems/survivalRewards.js';
import {
  SCRAP_ARRIVAL_CUE_ID,
  SCRAP_FLIGHT_CAP,
  SCRAP_FLIGHT_DURATION_S,
  SCRAP_FLIGHT_SOUND_CAP,
  createScrapClearFlight,
} from '../src/render/scrapClearFlight.js';

const DT = 1 / 60;
const PLAYER = Object.freeze({ x: 0, y: 0, z: 0 });

/** The live cleanup->draft transition: survivalRewards sweeps one earned chip and pays it. */
function openCleanupTransition() {
  const state = createGameState(4242);
  state.mode = 'flight';
  state.tick = 90;
  state.simTime = 1.5;
  state.run = createRunState({ kind: 'survival', ruleset: 'swarm', seed: 4242 });
  state.run.phase = 'cleanup';
  state.run.wave = 1;
  state.run.retireToken = 7;
  state.run.arenaId = 'helios_core';

  const player = { id: 1, alive: true, type: 'ship', pos: { x: 0, z: 0 } };
  state.entities.set(player.id, player);
  state.entityList.push(player);
  state.playerId = player.id;
  state.nextEntityId = 2;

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
  runSession.init({ state, bus, helpers: {} });
  survivalRewards.init({ state, bus, helpers: {} });

  const rewards = state.stunts.rewards;
  const chip = {
    id: 90,
    alive: true,
    type: 'pickup',
    radius: 2.2,
    pos: { x: 40, z: 12 },
    data: {
      wallet: 'run',
      kind: CREDIT_CHIP_KIND,
      credits: 38,
      entitlementId: 'chip-cleanup',
      playerCollectOnly: true,
    },
  };
  state.entities.set(chip.id, chip);
  state.entityList.push(chip);
  state.nextEntityId = 91;
  rewards.entitlements['chip-cleanup'] = { credits: 38, settled: false, wave: 1 };
  rewards.chips[String(chip.id)] = 'chip-cleanup';
  return { state, bus, emitted, chip, player };
}

test('a cleanup-paid chip lands on the hull at the draft transition instead of freezing with no cue', () => {
  const h = openCleanupTransition();
  const flight = createScrapClearFlight();
  const cues = [];
  h.bus.on('audio:cue', (payload) => cues.push(payload));

  let swept = null;
  // This is the renderer's shipped handoff: swarm:scrapSwept -> beginWaveClearSweep(paidReason).
  h.bus.on('swarm:scrapSwept', (payload) => {
    swept = payload;
    flight.beginWaveClearSweep(payload.wave, payload.chips, PLAYER, { paidReason: payload.reason });
  });

  h.bus.emit('run:transitioned', { previousPhase: 'cleanup', phase: 'draft', reason: 'draft_open' });

  assert.ok(swept, 'the cleanup->draft transition emits the paid sweep');
  assert.equal(swept.reason, 'cleanup');
  assert.equal(swept.runToken, h.state.run.retireToken);
  assert.equal(swept.chips.length, 1);
  const award = h.emitted.find((entry) => entry.event === 'run:awardRequested'
    && entry.payload.reason === 'sweep:cleanup');
  assert.equal(award?.payload.credits, 38, 'the simulation payout is unchanged');
  assert.equal(h.state.run.credits, 38, 'runSession still writes the paid purse');
  assert.equal(h.chip.alive, false, 'the paid body is cleared by the same transition');
  assert.equal(flight.activeCount(), 1, 'the renderer starts one flying ghost');

  // One presented frame of the transition still advances the world; the flight has not arrived.
  flight.step(DT, PLAYER, h.bus, false);
  assert.equal(cues.length, 0);
  assert.ok(flight.ghosts()[0].progress > 0 && flight.ghosts()[0].progress < 1);

  const movingProgress = flight.ghosts()[0].progress;
  flight.step(0, PLAYER, h.bus, false, 'cleanup');
  assert.equal(flight.ghosts()[0].progress, movingProgress, 'a held picture alone cannot settle a cleanup chip');
  assert.equal(cues.length, 0);

  // The draft opens and the presented frame advances 0 s.
  const drawnOnTransitionFrame = flight.step(0, PLAYER, h.bus, false, 'draft');
  assert.equal(drawnOnTransitionFrame, 1, 'the arrival is drawn on the held frame');
  const [landed] = flight.ghosts();
  assert.equal(landed.progress, 1, 'the paid chip reaches the hull instead of freezing mid-flight');
  assert.ok(Math.abs(landed.x - PLAYER.x) < 1e-9, 'arrival x is the live player hull');
  assert.ok(Math.abs(landed.z - PLAYER.z) < 1e-9, 'arrival z is the live player hull');
  assert.ok(landed.scale < 2.2, 'the arrival is compressed into the scoop');
  assert.equal(cues.length, 1, 'the arrival cue plays at the transition');
  assert.equal(cues[0].id, SCRAP_ARRIVAL_CUE_ID);
  assert.deepEqual(cues[0].position, { x: PLAYER.x, z: PLAYER.z });
  assert.equal(flight.isClaimed(90), false, 'the settled ghost releases its entity claim');

  // The next held frame retires the drawn arrival and leaves nothing frozen for the next wave.
  flight.step(0, PLAYER, h.bus, false, 'draft');
  assert.equal(flight.activeCount(), 0, 'no frozen ghost survives the draft');
  assert.equal(cues.length, 1, 'the receipt is one cue, not one per held frame');
});

test('the shipped 4-arg step still lands the cleanup receipt on the held frame', () => {
  const flight = createScrapClearFlight();
  const bus = createBus();
  const cues = [];
  bus.on('audio:cue', (payload) => cues.push(payload));
  const chip = { entityId: 401, occupantGeneration: 1, x: 60, z: 0, radius: 2.2 };
  assert.equal(flight.beginWaveClearSweep(6, [chip], PLAYER, { paidReason: 'cleanup' }), 1);
  flight.step(DT, PLAYER, bus, false);
  assert.equal(cues.length, 0);

  // The current renderer has not passed a phase yet: the held frame is still the receipt.
  flight.step(0, PLAYER, bus, false);
  const [landed] = flight.ghosts();
  assert.equal(landed.progress, 1);
  assert.ok(Math.abs(landed.x - PLAYER.x) < 1e-9);
  assert.equal(cues.length, 1);
  flight.step(0, PLAYER, bus, false);
  assert.equal(flight.activeCount(), 0);
});

test('pause still freezes an ordinary round-clear flight and slow motion still scales its clock', () => {
  const flight = createScrapClearFlight();
  const bus = createBus();
  const cues = [];
  bus.on('audio:cue', (payload) => cues.push(payload));
  const chip = { entityId: 11, occupantGeneration: 5, x: 80, z: 0, radius: 2.2 };
  assert.equal(flight.beginWaveClearSweep(3, [chip], PLAYER, { paidReason: 'round_clear' }), 1);

  flight.step(DT, PLAYER, bus, false);
  const afterOneFrame = flight.ghosts()[0].progress;
  assert.ok(afterOneFrame > 0 && afterOneFrame < 1);

  for (let i = 0; i < 30; i++) flight.step(0, PLAYER, bus, false);
  assert.equal(flight.activeCount(), 1, 'an ordinary sweep stays frozen under pause / Photo');
  assert.equal(flight.ghosts()[0].progress, afterOneFrame, 'a held world does not advance it');
  assert.equal(cues.length, 0);
  flight.step(0, PLAYER, bus, false, 'draft');
  assert.equal(flight.ghosts()[0].progress, afterOneFrame, 'the draft never settles ordinary sweep ghosts');
  assert.equal(cues.length, 0);

  flight.step(1 / 240, PLAYER, bus, false);
  const afterSlowFrame = flight.ghosts()[0].progress;
  const expected = (DT + 1 / 240) / SCRAP_FLIGHT_DURATION_S;
  assert.ok(Math.abs(afterSlowFrame - expected) < 1e-9, 'the game clock (slow motion included) drives it');
  assert.equal(cues.length, 0);
});

test('the transition settles no more than the current 40-chip and 12-cue caps', () => {
  const flight = createScrapClearFlight();
  const bus = createBus();
  const cues = [];
  bus.on('audio:cue', (payload) => cues.push(payload));
  const chips = Array.from({ length: 45 }, (_, i) => ({
    entityId: 200 + i, occupantGeneration: 1, x: 50 + i, z: 0, radius: 2.2,
  }));
  assert.equal(flight.beginWaveClearSweep(4, chips, PLAYER, { paidReason: 'cleanup' }),
    SCRAP_FLIGHT_CAP, 'still caps the visual fleet at 40');
  flight.step(0, PLAYER, bus, false, 'draft');
  assert.equal(cues.length, SCRAP_FLIGHT_SOUND_CAP, 'still caps the arrival cue ladder at 12');
  flight.step(0, PLAYER, bus, false, 'draft');
  assert.equal(flight.activeCount(), 0, 'every admitted ghost is retired after its arrival frame');
});

test('a cleanup sweep with the world still running keeps the normal 0.45 s arrival', () => {
  const flight = createScrapClearFlight();
  const bus = createBus();
  const cues = [];
  bus.on('audio:cue', (payload) => cues.push(payload));
  const chip = { entityId: 300, x: 40, z: 0, radius: 2.2 };
  assert.equal(flight.beginWaveClearSweep(5, [chip], PLAYER, { paidReason: 'cleanup' }), 1);

  // 26 frames = 0.433 s of game time: still short of the authored 0.45 s flight.
  for (let i = 0; i < 26; i++) flight.step(DT, PLAYER, bus, false);
  assert.equal(flight.activeCount(), 1, 'the normal flight is not cut short');
  assert.equal(cues.length, 0);

  // 28 frames = 0.467 s: the authored arrival has happened, with no settle shortcut.
  flight.step(DT, PLAYER, bus, false);
  flight.step(DT, PLAYER, bus, false);
  assert.equal(flight.activeCount(), 0);
  assert.equal(cues.length, 1);
});
