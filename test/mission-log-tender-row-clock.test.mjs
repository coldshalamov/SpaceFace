/**
 * Row 14 — a tender haul's Mission Log row reads the intake window, not an absent deadline.
 *
 * The tender carries no `deadline_s`: the desk's intake window (params.tenderCloseAt_s, stamped by
 * initializeTenderHaul on the real accept path) is the clock. The card, dial and trace already read
 * tenderWindowClock; this pins the Active row to the same clock and keeps its non-urgent tone. An
 * ordinary mission still reads `deadline_s` and still turns urgent under two minutes.
 *
 * RUN: node --test test/mission-log-tender-row-clock.test.mjs
 */
import test from 'node:test';
import assert from 'node:assert/strict';

import { createGameState } from '../src/core/gameState.js';
import { createBus } from '../src/core/eventBus.js';
import { ensurePadWalkDocument } from '../scripts/lib/pq16400-gamepad-screens.mjs';
import { formatDuration } from '../src/ui/units.js';
// Load order matters (see test/tender-haul-fork.test.mjs): missions.js must finish initializing
// before missionSpawningOps's importers see it.
import '../src/systems/missions.js';
import { missions } from '../src/systems/missions.js';
import { missionLogScreen } from '../src/ui/screens/missionLog.js';

const TETHYS = 'sector_tethys_junction';
const TETHYS_STATION = 'station_tethys';

function setup() {
  const state = createGameState(4714);
  state.mode = 'flight';
  state.simTime = 1000;
  state.tick = 1;
  state.playerId = 1;
  state.player.credits = 5000;
  state.world.currentSectorId = TETHYS;
  state.onboarding = { active: false, finished: true };
  state.settings.gameplay.tutorialHints = false;
  state.ui.screenStack = ['missionLog'];
  const player = {
    id: state.playerId, type: 'ship', alive: true, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 },
    data: { ai: {} },
  };
  state.entities.set(player.id, player);
  state.entityList.push(player);
  let nextEntityId = 9000;
  const helpers = {
    player: () => player,
    spawnEntity(spec) {
      const entity = {
        ...spec,
        id: nextEntityId++,
        alive: true,
        pos: { ...spec.pos },
        vel: { ...(spec.vel || { x: 0, z: 0 }) },
        data: structuredClone(spec.data || {}),
      };
      state.entities.set(entity.id, entity);
      state.entityList.push(entity);
      return entity;
    },
  };
  const bus = createBus();
  const owner = Object.create(missions);
  owner.init({ state, bus, helpers, registry: { get: () => null } });
  return { state, bus, owner };
}

function ctxFor(state, bus) {
  return {
    state,
    bus,
    screenManager: { pushScreen() {}, popScreen() {}, top() { return 'missionLog'; } },
    registry: { get: () => null },
  };
}

test('a tender row shows the intake-window clock without the urgent tone; a deadline row stays urgent', () => {
  ensurePadWalkDocument();
  const { state, bus, owner } = setup();

  // The real producer: the Tethys board posts the authored tender, and the live accept path stamps
  // params.tenderCloseAt_s and the durable tender record. No deadline_s is written on the tender.
  const board = owner.ensureBoard(TETHYS_STATION);
  assert.ok(board, 'Tethys has a mission board');
  const offer = board.slots.find((row) => row && row.type === 'tender_haul');
  assert.ok(offer, 'the authored tender row is on the Tethys board');
  assert.equal(owner.acceptMission(offer.id), true, 'the live accept path takes the tender');
  const tender = state.missions.active.find((m) => m && m.type === 'tender_haul');
  assert.ok(tender, 'the tender is the live active mission');
  assert.equal(tender.deadline_s, null, 'a tender carries no deadline_s — the window is the clock');
  assert.ok(tender.params.tenderCloseAt_s > state.simTime, 'accept stamped the intake window close');

  // Sixty seconds of intake window left, and an ordinary contract with sixty on its deadline.
  state.simTime = tender.params.tenderCloseAt_s - 60;
  const deadline = {
    id: 'm_row14_deadline', type: 'cargo_delivery', status: 'active',
    stationId: TETHYS_STATION, destStationId: 'station_forge',
    acceptedAt_s: state.simTime - 540, deadline_s: state.simTime + 60,
    objectiveTarget: 1, objectiveProgress: 0, reward_cr: 400,
  };
  state.missions.active.push(deadline);

  const root = document.createElement('div');
  document.body.appendChild(root);
  const ctx = ctxFor(state, bus);
  missionLogScreen.mount(root, ctx);

  const rows = Array.from(root.querySelectorAll('.k-row'));
  const tenderRow = rows.find((row) => row.dataset.id === String(tender.id));
  assert.ok(tenderRow, 'the Active list has the tender row');
  const tenderSub = tenderRow.querySelector('.k-row__sub');
  const tenderClock = tenderRow.querySelector('.sf-mlog-row-clock');
  assert.ok(tenderClock, 'the tender row carries a clock');
  assert.equal(tenderClock.textContent, formatDuration(60), 'the row reads the intake window, not 0s');
  assert.equal(tenderSub.classList.contains('k-bad'), false,
    'a tender window under two minutes never takes the threat tone');

  const deadlineRow = rows.find((row) => row.dataset.id === deadline.id);
  assert.ok(deadlineRow, 'the Active list has the ordinary deadline row');
  const deadlineSub = deadlineRow.querySelector('.k-row__sub');
  const deadlineClock = deadlineRow.querySelector('.sf-mlog-row-clock');
  assert.ok(deadlineClock, 'the deadline row carries its timer');
  assert.equal(deadlineClock.textContent, formatDuration(60), 'the deadline row still counts its deadline down');
  assert.equal(deadlineSub.classList.contains('k-bad'), true,
    'an ordinary mission under two minutes still turns urgent');

  // The card/dial reads the same clock the row does, and its tone agrees with the row's.
  const dialRead = root.querySelector('.orr-mdial__clock-read');
  assert.ok(dialRead, 'the focused contract dial is on the stage');
  assert.match(dialRead.textContent, new RegExp(formatDuration(60).replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*window left'),
    'the dial reads the same window the row reads');
  assert.equal(dialRead.classList.contains('is-threat'), false, 'the dial keeps the window non-urgent');

  if (typeof missionLogScreen.unmount === 'function') missionLogScreen.unmount();
  else if (typeof missionLogScreen.onHide === 'function') missionLogScreen.onHide();
  root.remove();
});
