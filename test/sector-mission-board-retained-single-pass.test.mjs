import test from 'node:test';
import assert from 'node:assert/strict';
import { createSimulation } from '../src/core/sim.js';
import { economy } from '../src/systems/economy.js';
import { missions } from '../src/systems/missions.js';
import { fragileCargo } from '../src/systems/fragileCargo.js';
import { ONBOARDING_CHOICE_SOURCE, POSTED_BOARD_SOURCE } from '../src/systems/missionShared.js';
import { LANDMARK_QUEST_SOURCE } from '../src/data/landmarkMissions.js';
import { PQ019C_HEIST_TYPE } from '../src/data/heistMission.js';
import { TENDER_HAUL_TYPE } from '../src/data/missions.js';

// Not station_helios: since 5c5db013b7 ("One opening, one job at the first dock") the
// Helios board is opening-gated while the tutorial runs — slots reset to the story
// spine only. The retained-bucket pass below is station-independent, so it is pinned
// at a desk the gate does not hold.
const STATION = 'station_ceres';

// Refresh a busy board through the live producer: seed previousSlots interleaved
// across sources (mixed-source order in the old board), advance to a new epoch,
// and let ensureBoard classify them in its one pass.
function refreshedRetainedIds(onboarding) {
  const sim = createSimulation({ seed: 47, systems: [economy, missions, fragileCargo] });
  const { state } = sim;
  const desk = sim.registry.get('missions');
  try {
    state.mode = 'flight';
    state.simTime = 6000;
    state.world.currentSectorId = 'sector_helios_prime';
    state.onboarding = onboarding;
    state.player.credits = 5000;
    state.player.cargo = { items: {}, usedVolume: 0, usedMass: 0, capVolume: 80, capMass: 120 };
    state.playerId = sim.spawn({
      type: 'ship', pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 },
      hull: 100, hullMax: 100, radius: 12, data: {},
    }).id;
    const epoch = desk._epoch();
    const row = (id, extra = {}) => ({
      id, stationId: STATION, type: 'recon_scan', title: id,
      reward_cr: 100, collateral_cr: 0, params: {}, ...extra,
    });
    const live = { expiresAtEpoch: epoch + 3 };
    state.missions.boards[STATION] = {
      refreshEpoch: epoch - 1,
      slots: [
        row('salvage-live-1', { source: 'salvage', ...live }),
        row('ecology-expired', { source: 'ecology', expiresAtEpoch: epoch }),
        row('poi-live-1', { source: 'poiBehavior', ...live }),
        row('onboarding-1', { source: ONBOARDING_CHOICE_SOURCE, ...live }),
        row('first-trade-1', { source: 'firstTradeContract', ...live }),
        row('first-trade-2', { source: 'firstTradeContract', ...live }),
        row('salvage-live-2', { source: 'salvage', ...live }),
        row('poi-expired', { source: 'poiBehavior', expiresAtEpoch: epoch - 1 }),
        row('salvage-expired', { source: 'salvage', expiresAtEpoch: epoch - 1 }),
        row('ghost-1', { source: 'ghostConvoyRumor', expiresAtEpoch: epoch - 9 }),
        row('cargo-kill-1', { source: 'cargoKillChain', ...live }),
        row('cargo-kill-2', { source: 'cargoKillChain', ...live }),
        row('ecology-live-1', { source: 'ecology', ...live }),
        row('ecology-live-2', { source: 'ecology', ...live }),
        row('poi-live-2', { source: 'poiBehavior', ...live }),
        row('landmark-bogus', { source: LANDMARK_QUEST_SOURCE }),
        row('heist-1', { type: PQ019C_HEIST_TYPE, source: 'pq019cHeist' }),
        row('tender-1', { type: TENDER_HAUL_TYPE }),
        row('mo_station_helios_0_0', {}),
        row('posted-1', { source: POSTED_BOARD_SOURCE }),
        row('doubled-1', { source: 'other', storyTag: 'campaign47a:b4:doubled' }),
        null,
      ],
    };
    const board = desk.ensureBoard(STATION);
    assert.equal(board.refreshEpoch, epoch);
    const ids = board.slots.filter(Boolean).map((offer) => offer.id);
    return { board, ids, epoch };
  } finally {
    sim.dispose();
  }
}

test('board refresh retains eligible rows in one pass, in old bucket and within-bucket order', () => {
  const { ids } = refreshedRetainedIds({ active: true, finished: false });
  const kept = [
    'onboarding-1', 'first-trade-1',
    'poi-live-1', 'poi-live-2',
    'heist-1', 'tender-1',
    'ghost-1', 'cargo-kill-1',
    'salvage-live-1', 'salvage-live-2',
    'ecology-live-1', 'ecology-live-2',
    'posted-1', 'doubled-1',
  ];
  // Retained rows appear in exactly the old assembly order, each bucket preserving
  // previous-board relative order despite the interleaved mixed sources above.
  assert.deepEqual(ids.filter((id) => kept.includes(id)), kept);
  for (const dropped of ['ecology-expired', 'poi-expired', 'salvage-expired',
    'first-trade-2', 'cargo-kill-2', 'landmark-bogus', 'mo_station_helios_0_0']) {
    assert.equal(ids.includes(dropped), false, `${dropped} must not survive the refresh`);
  }
  // Generated procedural offers still follow the retained first-trade row.
  const firstTradeAt = ids.indexOf('first-trade-1');
  const generatedAt = ids.findIndex((id) => typeof id === 'string' && id.startsWith('mo_'));
  assert.ok(firstTradeAt >= 0 && generatedAt > firstTradeAt,
    'generated offers follow retained onboarding/first-trade rows');
});

test('onboarding choices are retained only while the tutorial is active', () => {
  const { ids } = refreshedRetainedIds({ active: false, finished: true });
  assert.equal(ids.includes('onboarding-1'), false);
  assert.equal(ids.includes('first-trade-1'), true);
});
