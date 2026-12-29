/**
 * THE WORLD REMEMBERS - the Record spine. One ledger of player deeds under state.story.record,
 * fed by receipts other owners already sign, read by hunters, fences, stations, rivalry, gossip
 * and the Codex. Lazy (no key until a deed lands), capped, deterministic, saved with story.
 */
import test from 'node:test';
import assert from 'node:assert/strict';

import { createGameState } from '../src/core/gameState.js';
import { createBus } from '../src/core/eventBus.js';
import {
  deedRecord, recordDeed, deedsFor, notorietyIn, standingWith, pickDeedToTell, markTold,
  peekDeedRecord, deedToneFor, deedTally, DEED_CAP, DEED_KINDS,
} from '../src/systems/deedRecord.js';
import { deedLine } from '../src/data/deedPhrases.js';
import { WANTED_TIER } from '../src/systems/heat.js';
import { recordSectionModel } from '../src/ui/screens/codexRecord.js';
import { historyTrinketsFor, historyDecalFor, historyGraffitiFor } from '../src/data/historyWear.js';
import { mostCitedShipDeed, buildShipLedger } from '../src/systems/shipLedger.js';
import { selectStationSign } from '../src/ui/station/adBoard.js';

function makeCtx(seed) {
  const state = createGameState(seed);
  state.meta.seed = seed;
  state.mode = 'flight';
  state.simTime = 300;
  state.tick = 18000;
  state.playerId = 1;
  state.world.currentSectorId = 'sector_ceres_belt';
  const bus = createBus();
  const sys = { ...deedRecord };
  sys.init({ state, bus });
  return { state, bus, sys };
}

const SEEDS = [4242, 8008];

test('nothing happened: no record key, readers answer empty', () => {
  for (const seed of SEEDS) {
    const { state } = makeCtx(seed);
    assert.equal(peekDeedRecord(state), null);
    assert.equal('record' in state.story, false);
    assert.deepEqual(deedsFor(state, {}), []);
    assert.equal(notorietyIn(state, 'sector_ceres_belt'), 0);
    assert.equal(standingWith(state, 'faction_scn'), 0);
    assert.equal(pickDeedToTell(state, {}), null);
  }
});

test('every subscribed receipt writes one deed with the right kind and place', () => {
  for (const seed of SEEDS) {
    const { state, bus } = makeCtx(seed);
    bus.emit('station:slammed', { actorId: 1, stationId: 'station_ceres', sectorId: 'sector_ceres_belt', factionId: 'faction_dmc', fineCr: 600, mass: 12, tick: 100 });
    bus.emit('economy:oreFlood', { sectorId: 'sector_ceres_belt', byPlayer: true, yieldU: 30, commodityId: 'iron_ore', tick: 110 });
    bus.emit('well:haulerDragged', { actorId: 1, haulerId: 55, factionId: 'faction_mts', destStationId: 'station_helios', sectorId: 'sector_ceres_belt', deflectionWu: 40 });
    bus.emit('survivorPod:rescued', { id: 'survivor:9', playerAnswered: true, factionId: 'faction_scn', sectorId: 'sector_helios_prime', victimId: 9, t: 310 });
    bus.emit('survivorPod:abandoned', { id: 'survivor:10', playerLeftIt: true, factionId: 'faction_mts', sectorId: 'sector_ceres_belt', victimId: 10, t: 320 });
    bus.emit('survivorPod:captured', { id: 'survivor:11', factionId: 'faction_mts', captorFactionId: 'faction_reach', sectorId: 'sector_ceres_belt', victimId: 11, t: 330 });
    bus.emit('entity:killed', { id: 70, killerId: 1, type: 'ship', factionId: 'faction_scn', factionLawful: true, targetHostileToPlayer: false, victimClass: 'corvette' });
    // The outlaw kill is a ricochet the player authored (a fresh massline throw link on a terrain
    // collision): it keeps its civic kill_outlaw weight and also earns the kill_thrown deed.
    bus.emit('entity:killed', { id: 71, killerId: 1, type: 'ship', factionId: 'faction_reach', factionLawful: false, targetHostileToPlayer: true, victimClass: 'raider',
      presentation: { version: 1, cause: 'terrain_collision', surface: 'terrain', playerCaused: true,
        impactLink: { actorId: 1, tag: 'massline_throw', appliedTick: state.tick - 60, holdUntilTick: state.tick + 60 } } });
    bus.emit('combat:baseDestroyed', { type: 'pirate_den', factionId: 'faction_reach', sectorId: 'sector_ceres_belt', killerId: 1 });
    bus.emit('deniable:fenceBurned', { stationId: 'station_ceres', sectorId: 'sector_ceres_belt', tick: 200 });
    bus.emit('deniable:fenceEmboldened', { stationId: 'station_ceres', sectorId: 'sector_ceres_belt', tick: 201 });
    bus.emit('deniable:fenceThanked', { stationId: 'station_ceres', sectorId: 'sector_ceres_belt', factionId: 'faction_reach', tick: 202 });
    bus.emit('bounty:cleared', { amount: 1500, source: 'economy:payBounty' });
    bus.emit('heat:changed', { previousValue: 0, value: 80, tier: WANTED_TIER.NETS, reason: 'test' });
    bus.emit('combat:tumbleRake', { hullId: 1, factionId: 'faction_reach', victims: [2, 3, 4], tick: 300 });
    bus.emit('stunt:salvageRights', { trickId: 'bolas', name: 'Bolas', rarity: 'rare', tick: 310 });
    bus.emit('warrant:hunterDisabled', { hunterId: 'wh_ines_garrow', name: 'Writ', byPlayer: true, licensed: true, tier: 'nets', sectorId: 'sector_ceres_belt', grievance: 'disabled' });
    bus.emit('warrant:hunterEscaped', { hunterId: 'wh_dov_marrow', name: 'Furrow', tier: 'nets', sectorId: 'sector_ceres_belt', tick: 400 });
    bus.emit('station:strike', { stationId: 'station_ceres', sectorId: 'sector_ceres_belt', factionId: 'faction_dmc', actorId: 1, kills: 2, victimRole: 'miner', tick: 410 });
    bus.emit('station:grudge', { stationId: 'station_ceres', sectorId: 'sector_ceres_belt', factionId: 'faction_dmc', slams: 3, untilPaidCr: 0, tick: 420 });
    bus.emit('aceMemory:transition', { aceId: 'ace_vane', aceName: 'Vane Okoro', crew: 'reach', transition: 'defeated', record: { lastSectorId: 'sector_ceres_belt', factionId: 'faction_reach' } });
    bus.emit('aceMemory:transition', { aceId: 'ace_sable', aceName: 'Sable', crew: 'reach', transition: 'fled', record: { lastSectorId: 'sector_helios_prime', fleeCount: 1, returnTier: 2 } });
    bus.emit('aceMemory:transition', { aceId: 'ace_sable', aceName: 'Sable', crew: 'reach', transition: 'returned', record: {} });
    bus.emit('survivorPod:ransomed', { id: 'survivor:12', factionId: 'faction_mts', sectorId: 'sector_kepler_scar', victimId: 12, stationId: 'station_kepler', authorityFactionId: 'faction_reach', t: 340 });
    bus.emit('fence:routeCompleted', { fenceId: 'fence_ruan', stationId: 'station_sker', reward: { kind: 'credits', amount: 5200 }, tick: 500 });
    bus.emit('fence:scrubbed', { fenceId: 'fence_pask', stationId: 'station_smuggler_den', costCr: 900, cooled: 1, tick: 510 });

    const kinds = deedsFor(state, {}).map((d) => d.kind).sort();
    assert.deepEqual(kinds, [
      'ace_defeated', 'ace_routed', 'base_destroyed', 'bounty_paid', 'dock_slam', 'fence_burned', 'fence_emboldened',
      'fence_route', 'fence_thanked', 'hauler_dragged', 'heat_scrubbed', 'hunter_disabled', 'hunter_outran',
      'kill_lawful', 'kill_outlaw', 'kill_thrown', 'ore_flood', 'pod_abandoned', 'pod_captured', 'pod_ransomed', 'pod_rescued',
      'station_grudge', 'station_strike', 'stunt', 'tumble_rake', 'wanted_tier',
    ]);
    assert.equal(deedsFor(state, { kinds: ['pod_ransomed'] })[0].stationId, 'station_kepler');
    const routed = deedsFor(state, { kinds: ['ace_routed'] })[0];
    assert.equal(routed.sectorId, 'sector_helios_prime');
    assert.equal(routed.subject, 'Sable');
    assert.equal(routed.weight, 2.5);
    assert.equal(Object.keys(DEED_KINDS).length, kinds.length, 'every kind has a producer wired');
    const slam = deedsFor(state, { kinds: ['dock_slam'] })[0];
    assert.equal(slam.stationId, 'station_ceres');
    assert.equal(slam.factionId, 'faction_dmc');
    assert.equal(slam.detail.fineCr, 600);
    const rescue = deedsFor(state, { kinds: ['pod_rescued'] })[0];
    assert.equal(rescue.sectorId, 'sector_helios_prime');
    assert.equal(rescue.id, 'pod:rescued:survivor:9');
    assert.equal(deedTally(state, 'kill_lawful'), 1);
    // Every deed has a line in every voice (praise/grievance fall back to neutral).
    for (const d of deedsFor(state, {})) {
      for (const voice of ['neutral', 'grievance', 'praise']) {
        const line = deedLine(d, { voice });
        assert.equal(typeof line, 'string', `${d.kind} ${voice}`);
        assert.ok(line.length > 10 && !/undefined|null|NaN/.test(line), `${d.kind}/${voice}: ${line}`);
      }
    }
  }
});

test('gates: foreign actors, unattended pods, downward heat and self-kills write nothing', () => {
  for (const seed of SEEDS) {
    const { state, bus } = makeCtx(seed);
    bus.emit('station:slammed', { actorId: 77, stationId: 'station_ceres', fineCr: 600 });
    bus.emit('economy:oreFlood', { sectorId: 'sector_ceres_belt', byPlayer: false, yieldU: 30 });
    bus.emit('well:haulerDragged', { actorId: 5, haulerId: 55 });
    bus.emit('survivorPod:rescued', { id: 'survivor:9', factionId: 'faction_scn' });
    bus.emit('survivorPod:abandoned', { id: 'survivor:10', factionId: 'faction_mts' });
    bus.emit('entity:killed', { id: 1, killerId: 1, type: 'ship' });
    bus.emit('entity:killed', { id: 70, killerId: 9, type: 'ship', factionId: 'faction_scn' });
    bus.emit('entity:killed', { id: 72, killerId: 1, type: 'asteroid' });
    bus.emit('combat:baseDestroyed', { type: 'pirate_den', killerId: 9 });
    bus.emit('heat:changed', { previousValue: 80, value: 10, tier: WANTED_TIER.SCAN });
    bus.emit('heat:changed', { previousValue: 0, value: 5, tier: WANTED_TIER.SCAN });
    bus.emit('combat:tumbleRake', { hullId: 2, victims: [1] });
    bus.emit('combat:tumbleRake', { hullId: 1, victims: [] });
    bus.emit('warrant:hunterDisabled', { hunterId: 'wh_ines_garrow', byPlayer: false });
    bus.emit('station:strike', { stationId: 'station_ceres', actorId: 44 });
    bus.emit('aceMemory:transition', { aceId: 'ace_vane', transition: 'returned', record: {} });
    assert.equal(peekDeedRecord(state), null, `seed ${seed}`);
  }
});

test('explicit ids dedupe; the same pod never records twice', () => {
  const { state, bus } = makeCtx(4242);
  bus.emit('survivorPod:rescued', { id: 'survivor:9', playerAnswered: true, factionId: 'faction_scn' });
  bus.emit('survivorPod:rescued', { id: 'survivor:9', playerAnswered: true, factionId: 'faction_scn' });
  assert.equal(deedsFor(state, {}).length, 1);
  assert.equal(recordDeed(state, { kind: 'nonsense' }), null);
});

test('notoriety and standing read the axes and decay with the clock', () => {
  const { state } = makeCtx(8008);
  recordDeed(state, { kind: 'kill_lawful', sectorId: 'sector_ceres_belt', factionId: 'faction_scn' });
  recordDeed(state, { kind: 'dock_slam', sectorId: 'sector_ceres_belt', factionId: 'faction_dmc' });
  recordDeed(state, { kind: 'pod_rescued', sectorId: 'sector_helios_prime', factionId: 'faction_scn' });
  // notoriety counts only the crimes, only in that sector
  assert.equal(notorietyIn(state, 'sector_ceres_belt'), 5);
  assert.equal(notorietyIn(state, 'sector_helios_prime'), 0);
  // Concord: -3 (direct kill) + 3 (direct rescue) - 2*0.25 (slam elsewhere)
  assert.equal(standingWith(state, 'faction_scn'), -0.5);
  // an outlaw house reads the street axis: +3*0.25 for the lawful kill, nothing for the slam/rescue
  assert.equal(standingWith(state, 'faction_reach'), 0.75);
  // thirty minutes later everything weighs half
  assert.equal(notorietyIn(state, 'sector_ceres_belt', state.simTime + 1800), 2.5);
  assert.equal(deedToneFor(deedsFor(state, { kinds: ['kill_lawful'] })[0], 'faction_scn'), 'grievance');
  assert.equal(deedToneFor(deedsFor(state, { kinds: ['kill_lawful'] })[0], 'faction_reach'), 'praise');
  assert.equal(deedToneFor(deedsFor(state, { kinds: ['dock_slam'] })[0], 'faction_reach'), 'neutral');
});

test('pickDeedToTell prefers loud, untold, local deeds about the speaker; markTold quiets them', () => {
  for (const seed of SEEDS) {
    const { state } = makeCtx(seed);
    recordDeed(state, { kind: 'stunt', sectorId: 'sector_ceres_belt' });
    recordDeed(state, { kind: 'kill_lawful', sectorId: 'sector_helios_prime', factionId: 'faction_scn' });
    recordDeed(state, { kind: 'dock_slam', sectorId: 'sector_ceres_belt', factionId: 'faction_dmc' });
    const concord = pickDeedToTell(state, { speakerFactionId: 'faction_scn', sectorId: 'sector_helios_prime' });
    assert.equal(concord.kind, 'kill_lawful');
    const again = pickDeedToTell(state, { speakerFactionId: 'faction_scn', sectorId: 'sector_helios_prime' });
    assert.equal(again.id, concord.id, 'deterministic');
    markTold(state, concord.id, { by: 'bar:helios' });
    assert.equal(concord.told, 1);
    const next = pickDeedToTell(state, { speakerFactionId: 'faction_dmc', sectorId: 'sector_ceres_belt' });
    assert.equal(next.kind, 'dock_slam', 'local, direct, untold wins once the kill was told');
    // an outlaw speaker has no opinion about a dock slam: the fresh local stunt beats the
    // already-told kill elsewhere, and once the stunt is told the lawful kill is their praise line
    const reach = pickDeedToTell(state, { speakerFactionId: 'faction_reach', sectorId: 'sector_ceres_belt' });
    assert.equal(reach.kind, 'stunt');
    markTold(state, reach.id);
    const reachNext = pickDeedToTell(state, { speakerFactionId: 'faction_reach', sectorId: 'sector_ceres_belt' });
    assert.equal(reachNext.kind, 'kill_lawful');
    assert.equal(pickDeedToTell(state, { kinds: ['bounty_paid'] }), null);
  }
});

test('compaction keeps the record at the cap and drops the quiet told deed first', () => {
  const { state } = makeCtx(4242);
  const keep = recordDeed(state, { kind: 'base_destroyed', sectorId: 'sector_ceres_belt' });
  const toldQuiet = recordDeed(state, { kind: 'stunt', sectorId: 'sector_ceres_belt' });
  markTold(state, toldQuiet.id);
  for (let i = 0; i < DEED_CAP + 10; i++) recordDeed(state, { kind: 'ore_flood', sectorId: 'sector_ceres_belt', tick: 1000 + i });
  const record = peekDeedRecord(state);
  assert.equal(record.deeds.length, DEED_CAP);
  assert.ok(record.deeds.some((d) => d.id === keep.id), 'the loud deed survives');
  assert.ok(!record.deeds.some((d) => d.id === toldQuiet.id), 'the told stunt went first');
  assert.equal(deedTally(state, 'ore_flood'), DEED_CAP + 10, 'tallies outlive compaction');
});

test('the record survives a plain story clone (save shape) and destroy detaches listeners', () => {
  const { state, bus, sys } = makeCtx(8008);
  recordDeed(state, { kind: 'kill_lawful', sectorId: 'sector_ceres_belt', factionId: 'faction_scn', detail: { victimId: '70' } });
  const clone = JSON.parse(JSON.stringify(state.story));
  const restored = createGameState(8008);
  restored.story = clone;
  assert.equal(deedsFor(restored, {}).length, 1);
  assert.equal(deedsFor(restored, {})[0].detail.victimId, '70');
  sys.destroy();
  bus.emit('bounty:cleared', { amount: 100 });
  assert.equal(deedsFor(state, {}).length, 1, 'no writes after destroy');
});

// ── K1 — a fact remembered once ────────────────────────────────────────────────────────────────
// save/reload here is the suite's existing save shape: state.story cloned whole (the Record
// lives under it), restored into a fresh state with the writer re-initialised on it.

function reloadFrom(state, seed) {
  const restored = makeCtx(seed);
  restored.state.story = JSON.parse(JSON.stringify(state.story));
  restored.state.simTime = state.simTime;
  restored.state.tick = state.tick;
  return restored;
}

const idsOf = (state) => deedsFor(state, {}).map((d) => d.id);

for (const seed of SEEDS) {
  test(`K1-A [${seed}]: the same explicit pod receipt around a save is remembered once`, () => {
    const receipt = { id: 'survivor:k1-pod', playerAnswered: true, factionId: 'faction_scn', sectorId: 'sector_helios_prime', victimId: 42, t: 310 };
    const a = makeCtx(seed);
    a.bus.emit('survivorPod:rescued', receipt);
    a.bus.emit('survivorPod:rescued', receipt);
    assert.deepEqual(idsOf(a.state), ['pod:rescued:survivor:k1-pod']);
    assert.equal(recordDeed(a.state, { kind: 'pod_rescued', id: 'pod:rescued:survivor:k1-pod' }), null, 'direct writer dedupes on the explicit id');

    const b = reloadFrom(a.state, seed);
    b.bus.emit('survivorPod:rescued', receipt);
    assert.equal(recordDeed(b.state, { kind: 'pod_rescued', id: 'pod:rescued:survivor:k1-pod' }), null, 'still deduped after reload');
    assert.deepEqual(idsOf(b.state), ['pod:rescued:survivor:k1-pod']);
    assert.equal(deedTally(b.state, 'pod_rescued'), 1);

    // A genuinely distinct pod of the same kind is its own deed, even at the same t.
    b.bus.emit('survivorPod:rescued', { ...receipt, id: 'survivor:k1-pod-2', victimId: 43 });
    assert.deepEqual(idsOf(b.state), ['pod:rescued:survivor:k1-pod-2', 'pod:rescued:survivor:k1-pod']);
    assert.equal(deedTally(b.state, 'pod_rescued'), 2);
  });
}

test('K1-A: a replayed dock-slam receipt is remembered once across a save (receipt identity, not a time window)', () => {
  const receipt = { actorId: 1, stationId: 'station_ceres', sectorId: 'sector_ceres_belt', factionId: 'faction_dmc', fineCr: 600, mass: 12, tick: 100 };
  const a = makeCtx(4242);
  a.bus.emit('station:slammed', receipt);
  a.bus.emit('station:slammed', receipt);
  assert.equal(deedsFor(a.state, {}).length, 1, `pre-save replay minted ${idsOf(a.state).join(', ')}`);
  const b = reloadFrom(a.state, 4242);
  b.bus.emit('station:slammed', receipt);
  assert.deepEqual(idsOf(b.state), idsOf(a.state), 'post-reload replay adds nothing');
  assert.equal(deedTally(b.state, 'dock_slam'), 1);
});

test('K1-A: a replayed player-kill receipt is remembered once across a save (victim identity)', () => {
  const receipt = { id: 70, killerId: 1, type: 'ship', factionId: 'faction_scn', factionLawful: true, targetHostileToPlayer: false, victimClass: 'corvette' };
  const a = makeCtx(4242);
  a.bus.emit('entity:killed', receipt);
  a.bus.emit('entity:killed', receipt);
  assert.equal(deedsFor(a.state, {}).length, 1, `pre-save replay minted ${idsOf(a.state).join(', ')}`);
  const b = reloadFrom(a.state, 4242);
  b.bus.emit('entity:killed', receipt);
  assert.equal(deedsFor(b.state, {}).length, 1, `post-reload replay minted ${idsOf(b.state).join(', ')}`);
  assert.equal(deedTally(b.state, 'kill_lawful'), 1);
});

test('K1-B: genuinely distinct deeds of the same kind stay separate at the same tick', () => {
  const { state, bus } = makeCtx(4242);
  bus.emit('entity:killed', { id: 70, killerId: 1, type: 'ship', factionId: 'faction_scn', factionLawful: true, victimClass: 'corvette' });
  bus.emit('entity:killed', { id: 71, killerId: 1, type: 'ship', factionId: 'faction_scn', factionLawful: true, victimClass: 'frigate' });
  bus.emit('station:slammed', { actorId: 1, stationId: 'station_ceres', sectorId: 'sector_ceres_belt', factionId: 'faction_dmc', fineCr: 600, mass: 12, tick: 100 });
  bus.emit('station:slammed', { actorId: 1, stationId: 'station_ceres', sectorId: 'sector_ceres_belt', factionId: 'faction_dmc', fineCr: 700, mass: 14, tick: 101 });
  assert.equal(deedTally(state, 'kill_lawful'), 2);
  assert.equal(deedTally(state, 'dock_slam'), 2);
  assert.equal(new Set(idsOf(state)).size, 4, idsOf(state).join(', '));
});

for (const seed of SEEDS) {
  test(`K1-C [${seed}]: player, foreign and unattended-pod controls keep their rules after reload`, () => {
    const a = makeCtx(seed);
    // Player deeds: recorded.
    a.bus.emit('survivorPod:rescued', { id: 'survivor:k1-player', playerAnswered: true, factionId: 'faction_scn', t: 310 });
    a.bus.emit('survivorPod:abandoned', { id: 'survivor:k1-left', playerLeftIt: true, factionId: 'faction_mts', t: 320 });
    // Unattended pods: a rescue nobody answered and an abandonment the player did not choose write nothing.
    a.bus.emit('survivorPod:rescued', { id: 'survivor:k1-unattended' });
    a.bus.emit('survivorPod:abandoned', { id: 'survivor:k1-unattended-2' });
    // Captured has no player gate in _onPod today: an unattended capture is recorded (pinned actual).
    a.bus.emit('survivorPod:captured', { id: 'survivor:k1-captured', factionId: 'faction_mts', captorFactionId: 'faction_reach', t: 330 });
    // Foreign actors: another pilot's slam and another pilot's kill write nothing here.
    a.bus.emit('station:slammed', { actorId: 77, stationId: 'station_ceres', fineCr: 600 });
    a.bus.emit('entity:killed', { id: 70, killerId: 9, type: 'ship', factionId: 'faction_scn' });
    assert.deepEqual(idsOf(a.state).sort(), ['pod:abandoned:survivor:k1-left', 'pod:captured:survivor:k1-captured', 'pod:rescued:survivor:k1-player']);

    const b = reloadFrom(a.state, seed);
    // Replays after reload: player receipts dedupe, foreign/unattended still write nothing.
    b.bus.emit('survivorPod:rescued', { id: 'survivor:k1-player', playerAnswered: true, factionId: 'faction_scn', t: 310 });
    b.bus.emit('survivorPod:rescued', { id: 'survivor:k1-unattended' });
    b.bus.emit('survivorPod:abandoned', { id: 'survivor:k1-unattended-2' });
    b.bus.emit('station:slammed', { actorId: 77, stationId: 'station_ceres', fineCr: 600 });
    b.bus.emit('entity:killed', { id: 70, killerId: 9, type: 'ship', factionId: 'faction_scn' });
    assert.deepEqual(idsOf(b.state).sort(), ['pod:abandoned:survivor:k1-left', 'pod:captured:survivor:k1-captured', 'pod:rescued:survivor:k1-player']);
    assert.deepEqual(peekDeedRecord(b.state).tallies, { pod_abandoned: 1, pod_captured: 1, pod_rescued: 1 });
  });
}

function seedThreeDeeds(state) {
  recordDeed(state, { kind: 'kill_lawful', id: 'k1-kill', sectorId: 'sector_ceres_belt', factionId: 'faction_dmc', subject: 'corvette' });
  recordDeed(state, { kind: 'pod_rescued', id: 'k1-pod', sectorId: 'sector_ceres_belt', factionId: 'faction_scn' });
  recordDeed(state, { kind: 'base_destroyed', id: 'k1-base', sectorId: 'sector_ceres_belt', factionId: 'faction_reach', subject: 'pirate_den' });
  state.ui.dockedStationId = 'station_ceres';
}

const pureReaders = (state) => ({
  deeds: () => idsOf(state),
  notoriety: () => notorietyIn(state, 'sector_ceres_belt'),
  standing: () => standingWith(state, 'faction_dmc'),
  pick: () => pickDeedToTell(state, { speakerFactionId: 'faction_dmc', sectorId: 'sector_ceres_belt' })?.id,
  tally: () => deedTally(state, 'kill_lawful'),
  codex: () => recordSectionModel(state).rows.map((r) => r.id),
  trinkets: () => historyTrinketsFor(state).map((t) => t.id),
  decal: () => historyDecalFor(state),
  graffiti: () => historyGraffitiFor(state, 'sector_ceres_belt'),
  mostCited: () => mostCitedShipDeed(state),
  ledgerTotal: () => buildShipLedger(state).total,
  sign: () => selectStationSign(state, 'crawl')?.id,
});

for (const seed of SEEDS) {
  test(`K1-D [${seed}]: displayed-data readers in either order mint nothing and leave the next sim draw unchanged`, () => {
    const control = makeCtx(seed); seedThreeDeeds(control.state);
    const expectedDraw = control.state.rng();

    const orders = [
      ['deeds', 'notoriety', 'standing', 'pick', 'tally', 'codex', 'trinkets', 'decal', 'graffiti', 'mostCited', 'ledgerTotal', 'sign'],
      ['sign', 'ledgerTotal', 'mostCited', 'graffiti', 'decal', 'trinkets', 'codex', 'tally', 'pick', 'standing', 'notoriety', 'deeds'],
    ];
    const runs = orders.map((order) => {
      const { state } = makeCtx(seed); seedThreeDeeds(state);
      const rngBefore = state.rng.getState();
      const seqBefore = peekDeedRecord(state).seq;
      const readers = pureReaders(state);
      const picked = {};
      for (const key of order) picked[key] = readers[key]();
      assert.deepEqual(state.rng.getState(), rngBefore, `rng state after reads (${order[0]} first)`);
      assert.equal(peekDeedRecord(state).seq, seqBefore, 'no deed minted on read');
      assert.deepEqual(idsOf(state), ['k1-base', 'k1-pod', 'k1-kill']);
      assert.ok(deedsFor(state, {}).every((d) => d.told === 0), 'pure reads tell nothing');
      return { picked, next: state.rng() };
    });
    assert.deepEqual(runs[1].picked, runs[0].picked, 'either order, same answers');
    assert.equal(runs[0].next, expectedDraw, 'next simulation draw unaffected by reads');
    assert.equal(runs[1].next, expectedDraw);
  });

  test(`K1-D [${seed}]: readers on an empty record create no key and draw nothing`, () => {
    const { state } = makeCtx(seed);
    const rngBefore = state.rng.getState();
    assert.deepEqual(deedsFor(state, {}), []);
    assert.equal(pickDeedToTell(state, {}), null);
    assert.equal(notorietyIn(state, 'sector_ceres_belt'), 0);
    assert.equal(standingWith(state, 'faction_scn'), 0);
    assert.equal(recordSectionModel(state).empty, true);
    assert.deepEqual(historyTrinketsFor(state), []);
    assert.equal(historyDecalFor(state), null);
    assert.equal(historyGraffitiFor(state, 'sector_ceres_belt'), null);
    assert.equal(mostCitedShipDeed(state), null);
    assert.equal('record' in state.story, false, 'readers never create the record');
    assert.deepEqual(state.rng.getState(), rngBefore);
  });
}
