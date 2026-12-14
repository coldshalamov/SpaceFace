// PACKET 11 — the dossier's Accept must be refused wherever the dock would refuse it.
//
// The page's preflight feeds `!preflight.blocker` (adventureDecisions.js:122,
// station/screens/contracts.js:297), so a null blocker means a live Accept button. Five refusals
// live only in the sim's `_acceptPreflight`: an active race run, the wrong starter hull on a
// starter ticket, a missing required fit, a committed launcher and an occupied yard. Each one is
// refused AFTER Accept today — the log grows a row the dock will not settle — so the page must say
// the dock's own words up front. This test runs the real page preflight and the real sim owner on
// the same offer and state and demands the two agree verbatim: no live Accept the dock will reject.

import test from 'node:test';
import assert from 'node:assert/strict';

import { missionPreflight } from '../src/ui/missionPreflight.js';
import { missions } from '../src/systems/missions.js';
import { createGameState } from '../src/core/gameState.js';
import { createBus } from '../src/core/eventBus.js';
import { STARTER_JOBS, starterJobForShip } from '../src/data/starterJobs.js';
import { PQ019_FACILITIES } from '../src/data/heistFacilities.js';
import {
  PQ019C_HEIST_TYPE,
  BREAKAWAY_RECOVERY_TYPE,
  COUNTERWEIGHT_WATCH_TYPE,
} from '../src/data/heistMission.js';

// The real sim owner, built the way the game builds it (see mission-log-truthful-47a.test.mjs).
function fixture() {
  const state = createGameState(4242);
  const bus = createBus();
  const owner = Object.create(missions);
  owner.init({ state, bus, helpers: {}, registry: { get: () => null } });
  return { state, owner };
}

/** One offer, one state: the live page preflight and the live sim gate read the same inputs. */
function bothRefuse(state, owner, offer) {
  return {
    page: missionPreflight(offer, state),
    sim: owner._acceptPreflight(offer),
  };
}

const PILOT_JOB = STARTER_JOBS.find((job) => job.shipId === 'ship_kestrel');
const OTHER_JOB = STARTER_JOBS.find((job) => job.shipId === 'ship_wasp');

const REFUSALS = [
  {
    player: 'a second race cannot start while a run is live',
    offer: { id: 'race2', type: 'race', params: {} },
    prepare(state) {
      state.missions.active = [{ id: 'race1', status: 'active', type: 'race' }];
    },
    reason: 'Finish or leave the current run before accepting another.',
  },
  {
    player: 'a starter ticket only accepts on the hull it names',
    offer: {
      id: 'starter2',
      type: 'bounty_hunt',
      params: { starterEncounter: 'blind_pass', starterJobId: OTHER_JOB.id },
    },
    prepare(state) {
      state.player.ownedShips = [{ defId: PILOT_JOB.shipId, fittings: [] }];
      state.player.activeShipIndex = 0;
    },
    reason: 'Switch back to the starter hull named on this ticket.',
  },
  {
    player: 'a ram ticket is refused without the plate',
    offer: { id: 'fit2', type: 'bounty_hunt', params: { requiredModule: 'mod_ram_plate' } },
    prepare(state) {
      state.player.ownedShips = [{ defId: PILOT_JOB.shipId, fittings: [] }];
      state.player.activeShipIndex = 0;
    },
    reason: 'This job needs the fit you woke up in',
  },
  {
    player: 'the launcher runs one schedule at a time',
    offer: { id: 'heist2', type: PQ019C_HEIST_TYPE, params: {} },
    prepare(state) {
      state.missions.active = [{
        id: 'heist1', status: 'active', type: PQ019C_HEIST_TYPE, heist: { settled: false },
      }];
    },
    reason: `${PQ019_FACILITIES.heist_launcher.name} is committed to another run`,
  },
  {
    player: 'the yard runs one watch at a time',
    offer: { id: 'cw2', type: COUNTERWEIGHT_WATCH_TYPE, params: {} },
    prepare(state) {
      state.missions.active = [{
        id: 'cw1', status: 'active', type: COUNTERWEIGHT_WATCH_TYPE, counterweight: { settled: false },
      }];
    },
    reason: 'The yard is already under a watch contract',
  },
];

test('the starter-hull case names two real, different starter hulls', () => {
  assert.ok(PILOT_JOB, 'ship_kestrel owns a starter job');
  assert.ok(OTHER_JOB, 'ship_wasp owns a starter job');
  assert.equal(starterJobForShip(PILOT_JOB.shipId).id, PILOT_JOB.id);
  assert.notEqual(starterJobForShip(PILOT_JOB.shipId).id, OTHER_JOB.id,
    'the offer names the other hull\'s job, so the active hull is genuinely wrong');
});

for (const refusal of REFUSALS) {
  test(`the dossier refuses when ${refusal.player}, in the dock's words`, () => {
    const { state, owner } = fixture();
    refusal.prepare(state);
    const { page, sim } = bothRefuse(state, owner, refusal.offer);
    // The sim is the live producer: it refuses after Accept, with exactly these words.
    assert.deepEqual(sim, { ok: false, reason: refusal.reason });
    // The page must mirror those words, or the dossier and the dock show two different games.
    assert.equal(page.blocker, refusal.reason);
    // The dossier enables Accept on !preflight.blocker — this must read as the refusal.
    assert.equal(!page.blocker, false);
  });
}

test('the launcher gate covers the recovery contract too', () => {
  const { state, owner } = fixture();
  state.missions.active = [{
    id: 'heist1', status: 'active', type: PQ019C_HEIST_TYPE, heist: { settled: false },
  }];
  const offer = { id: 'breakaway2', type: BREAKAWAY_RECOVERY_TYPE, params: {} };
  const { page, sim } = bothRefuse(state, owner, offer);
  const reason = `${PQ019_FACILITIES.heist_launcher.name} is committed to another run`;
  assert.deepEqual(sim, { ok: false, reason });
  assert.equal(page.blocker, reason);
  assert.equal(!page.blocker, false);
});

test('an ordinary offer on a fitting hull still offers Accept — the new blockers are the gate, not a blanket refusal', () => {
  const { state, owner } = fixture();
  state.player.ownedShips = [{ defId: OTHER_JOB.shipId, fittings: ['mod_ram_plate'] }];
  state.player.activeShipIndex = 0;
  const { page, sim } = bothRefuse(state, owner, { id: 'open1', type: 'bounty_hunt', params: {} });
  assert.deepEqual(sim, { ok: true }, 'the dock accepts an ordinary writ on a fitted hull');
  assert.equal(page.blocker, null, 'nothing to refuse, so the dossier shows no blocker');
  assert.equal(!page.blocker, true, 'Accept would be enabled');
});
