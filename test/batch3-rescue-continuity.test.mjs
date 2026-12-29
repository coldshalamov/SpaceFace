import test from 'node:test';
import assert from 'node:assert/strict';
import { createBus } from '../src/core/eventBus.js';
import { core } from '../src/core/coreSystem.js';
import { createGameState } from '../src/core/gameState.js';
import { survivorPod, enforceCausalSurvivorPodCap } from '../src/systems/survivorPod.js';
import { factions as factionsProto } from '../src/systems/factions.js';
import { economy as economyProto } from '../src/systems/economy.js';
import { traffic } from '../src/systems/traffic.js';
import { stationContacts } from '../src/systems/stationContacts.js';
import { stationContactCounterValue } from '../src/data/stationContacts.js';
import { SECTORS } from '../src/data/sectors.js';
import { stationContactLoadBoundary, stationLifeSaveProjection } from '../src/systems/stationContactLoadBoundary.js';
import { save } from '../src/save/saveSystem.js';
import { buildDockArrival } from '../src/ui/dockArrival.js';

function boot(t) {
  const state = createGameState(47);
  const bus = createBus();
  const helpers = {};
  core.init({ state, bus, helpers });
  core.preStep(1 / 60, state);
  state.simTime = 40;
  state.mode = 'flight';
  state.world.currentSectorId = 'sector_tethys_junction';
  const player = helpers.spawnEntity({ type: 'ship', pos: { x: 0, z: 0 }, radius: 10,
    mass: 100, hull: 100, hullMax: 100, data: {} });
  state.playerId = player.id;
  state.player.tether = { active: false, targetId: null };
  const sys = { ...survivorPod };
  sys.init({ state, bus, helpers });
  t.after(() => { sys.destroy(); core.destroy(); });
  function pod(index = 0) {
    const entity = helpers.spawnEntity({ type: 'payload', pos: { x: 20 + index * 8, z: 0 },
      radius: 5, mass: 24, hull: 40, hullMax: 40, flags: { persistent: true },
      data: { payloadType: 'survivor_pod', transientSector: false } });
    const rec = { entityId: entity.id, victimId: 800 + index, factionId: 'faction_scn',
      memoryId: `batch3-pod:${index}`, sectorId: 'sector_tethys_junction', phase: 'adrift',
      ejectedAt: 40, expireAt: 220, resolved: false };
    entity.data.survivorPodCausal = { ...rec };
    state.survivorPod.causal.byEntityId[entity.id] = rec;
    return entity;
  }
  function rescuer(extra = {}) {
    return helpers.spawnEntity({ type: 'ship', pos: { x: 20, z: 0 }, radius: 8,
      mass: 100, hull: 100, hullMax: 100, data: { trafficRole: 'rescue', worldRecordId: 'test:rescue', ...extra } });
  }
  return { state, bus, helpers, player, sys, pod, rescuer };
}

test('a disabled rescue hull leaves a physical pod awaiting a working carrier', (t) => {
  const h = boot(t);
  const pod = h.pod();
  const rescue = h.rescuer();
  const rec = { id: rescue.id, role: 'rescue', carryingSurvivor: false };
  h.state.traffic = { freighters: [rec] };
  const owner = { ...traffic, state: h.state, _sectorStations: () => [], _pickStation: () => null };
  h.bus.on('survivorPod:boarded', (event) => owner._onSurvivorPodRescued(event));
  h.state.combat.entities = {};
  h.state.combat.entities[String(rescue.id)] = { capabilities: { drive: false } };
  const claims = [];
  h.bus.on('survivorPod:boarded', (event) => claims.push(event));
  h.sys.update(1 / 60, h.state);
  assert.equal(h.state.entities.get(pod.id), pod);
  assert.equal(claims.length, 0);
  h.state.combat.entities[String(rescue.id)].capabilities.drive = true;
  h.sys.update(1 / 60, h.state);
  assert.equal(claims.length, 1);
  assert.equal(claims[0].rescueHullId, rescue.id);
  assert.equal(h.state.entities.has(pod.id), false);
});

test('a carrying rescue craft cannot silently consume a second survivor in the same tick', (t) => {
  const h = boot(t);
  const first = h.pod();
  const second = h.pod(1);
  const rescue = h.rescuer();
  const rec = { id: rescue.id, role: 'rescue', carryingSurvivor: false };
  h.state.traffic = { freighters: [rec] };
  const station = h.helpers.spawnEntity({ type: 'station', pos: { x: 0, z: 0 }, radius: 40, data: {} });
  const owner = { ...traffic, state: h.state, bus: h.bus, helpers: h.helpers,
    _sectorStations: () => [station], _pickStation: () => station };
  h.bus.on('survivorPod:boarded', (event) => owner._onSurvivorPodRescued(event));
  h.sys.update(1 / 60, h.state);
  assert.equal(rec.carryingSurvivor, true);
  assert.equal(h.state.entities.has(first.id), false);
  assert.equal(h.state.entities.get(second.id), second);
  owner._stepRescue(rescue, rec, [station], h.state, 0.1); // real station delivery frees the berth
  h.sys.update(1 / 60, h.state);
  assert.equal(h.state.entities.has(second.id), false);
});

test('capped survivor residency preserves the actual player tow and retires unattended bodies', (t) => {
  const h = boot(t);
  const pods = Array.from({ length: 5 }, (_, index) => h.pod(index));
  h.state.player.tether = { active: true, targetId: pods[0].id };
  assert.equal(enforceCausalSurvivorPodCap(h.state, h.bus, 4, h.helpers), 1);
  assert.equal(h.state.entities.get(pods[0].id), pods[0]);
  assert.equal(h.state.entities.has(pods[1].id), false);
  assert.equal(h.state.entityIndex.payloads.length, 4);
  h.state.player.tether.active = false;
  assert.equal(enforceCausalSurvivorPodCap(h.state, h.bus, 3, h.helpers), 1);
  assert.equal(h.state.entities.has(pods[0].id), false);
});

function promoted(h) {
  const wreck = h.helpers.spawnEntity({ type: 'wreck', pos: { x: 60, z: 0 }, radius: 9,
    data: { salvagePointId: 'batch3-point', salvagePool: { cmdty_scrap_metal: 2 } } });
  const point = { id: 'batch3-point', entityId: wreck.id, sectorId: 'sector_tethys_junction',
    zoneId: 'zone_tethys_derelict', pos: { x: 60, z: 0 }, offered: false };
  h.state.salvage = { points: [point] };
  h.bus.emit('salvage:placed', { sectorId: point.sectorId });
  assert.ok(point.survivorPod);
  h.state.player.tether = { active: true, targetId: wreck.id };
  return { point, wreck };
}

test('a committed rescue cannot be stripped into an impossible active passenger contract', (t) => {
  const h = boot(t);
  const { point, wreck } = promoted(h);
  h.state.missions = { active: [] };
  h.bus.on('survivorPod:rescueSelected', () => h.state.missions.active.push({
    status: 'active', params: { survivorPodId: point.id },
  }));
  h.bus.emit('survivorPod:choose', { salvagePointId: point.id, optionId: 'rescue' });
  const strips = [], refusals = [], grants = [];
  h.bus.on('survivorPod:stripped', (event) => strips.push(event));
  h.bus.on('survivorPod:stripBlocked', (event) => refusals.push(event));
  h.bus.on('economy:grantCredits', (event) => grants.push(event));
  h.bus.emit('survivorPod:choose', { salvagePointId: point.id, optionId: 'strip' });
  assert.equal(refusals[0].reason, 'rescue_committed');
  assert.equal(strips.length, 0);
  assert.equal(grants.length, 0);
  assert.equal(wreck.alive, true);
  assert.equal(point.survivorPod.rescueSelected, true);
  h.state.missions.active[0].status = 'failed';
  h.bus.emit('survivorPod:choose', { salvagePointId: point.id, optionId: 'strip' });
  assert.equal(strips.length, 1, 'the ended commitment returns the other physical choice');
});

test('refused physical retirement cannot repeat a terminal rescue across tick or Continue', (t) => {
  const h = boot(t);
  const pod = h.pod();
  h.helpers.spawnEntity({ type: 'station', pos: { x: 20, z: 0 }, radius: 40,
    factionId: 'faction_scn', data: { stationId: 'station_test_medical' } });
  h.state.player.tether = { active: true, targetId: pod.id };
  let refuse = true;
  let attempts = 0;
  h.sys.helpers = { ...h.helpers, removeEntity: (...args) => {
    attempts += 1;
    return refuse ? false : h.helpers.removeEntity(...args);
  } };
  const grants = [], rep = [], outcomes = [];
  h.bus.on('economy:grantCredits', (event) => grants.push(event));
  h.bus.on('faction:repDelta', (event) => rep.push(event));
  h.bus.on('survivorPod:resolved', (event) => outcomes.push(event));
  h.sys.update(1 / 60, h.state);
  assert.equal(pod.data.survivorPodCausal.resolved, true);
  assert.equal(pod.data.survivorPodCausal.phase, 'rescued');
  assert.equal(grants.length, 1);
  h.sys.update(1 / 60, h.state);
  const savedCoordinator = h.sys.serialize();
  h.sys.deserialize(savedCoordinator);
  h.bus.emit('save:loaded', {});
  h.sys.update(1 / 60, h.state);
  assert.deepEqual([grants.length, rep.length, outcomes.length], [1, 1, 1]);
  assert.ok(attempts >= 3, 'refused retirement remains retryable');
  refuse = false;
  h.sys.update(1 / 60, h.state);
  assert.equal(h.state.entities.has(pod.id), false);
  assert.equal(h.state.entityIndex.payloads.includes(pod), false);
  assert.deepEqual([grants.length, rep.length, outcomes.length], [1, 1, 1]);
});

test('terminal retirement also drains a dead pod without skipping its adjacent terminal pod', (t) => {
  const h = boot(t);
  const pods = [h.pod(), h.pod(1)];
  for (const pod of pods) {
    pod.data.survivorPodCausal = { ...pod.data.survivorPodCausal, resolved: true, phase: 'abandoned' };
    pod.alive = false;
  }
  h.sys.update(1 / 60, h.state);
  assert.ok(pods.every((pod) => !h.state.entities.has(pod.id)));
});

test('a synchronous rescue observer cannot make late retirement remove a recycled civilian body', (t) => {
  const h = boot(t), pod = h.pod();
  h.helpers.spawnEntity({ type: 'station', pos: { x: 20, z: 0 }, radius: 40,
    factionId: 'faction_scn', data: { stationId: 'station_test_medical' } });
  h.state.player.tether = { active: true, targetId: pod.id };
  let replacement; let grants = 0;
  h.bus.on('economy:grantCredits', () => {
    grants++;
    h.sys.update(1 / 60, h.state); // The terminal stamp lets this tick retire the old pod.
    replacement = h.helpers.spawnEntity({ type: 'payload', pos: { x: 80, z: 0 }, hull: 40,
      data: { payloadType: 'cargo_pod', amount: 2, commodityId: 'cmdty_ore_iron' } });
    assert.equal(replacement.id, pod.id, 'the native allocator reuses the retired slot');
  });
  h.sys.update(1 / 60, h.state);
  assert.equal(grants, 1);
  assert.equal(h.state.entities.get(replacement.id), replacement);
  assert.equal(replacement.alive, true);
  assert.equal(replacement.data.amount, 2);
});

test('native player save and load boundary retain fresh station aftermath news and unclaimed rescue gossip', () => {
  const bus = createBus();
  const state = { simTime: 120, player: {}, world: { currentSectorId: 'sector_tethys_junction' } };
  const contacts = { ...stationContacts };
  const boundary = { ...stationContactLoadBoundary };
  contacts.init({ state, bus });
  boundary.init({ state, bus });
  try {
    bus.emit('recovery:completed', { outcome: 'rescue', recoveryId: 'batch3-returned-crew',
      sectorId: 'sector_tethys_junction' });
    bus.emit('encounter:resolved', { outcome: 'defended', encounterId: 'batch3-hauler-defended',
      shape: 'freighter', sectorId: 'sector_tethys_junction' });
    state.stationLife.traffic.push({ stationId: 'station_tethys', text: 'transient berth visit' });
    const playerSave = save._serializePlayer.call({ state });
    assert.equal(playerSave.stationLife.deeds.sector_tethys_junction.encounterId, 'batch3-hauler-defended');
    assert.equal(Object.hasOwn(playerSave.stationLife, 'traffic'), false);
    bus.emit('save:restoring', {});
    save._restorePlayer.call({ state }, JSON.parse(JSON.stringify(playerSave)));
    bus.emit('save:loaded', {});
    assert.equal(state.stationLife.rescueNotices.sector_tethys_junction.recordId, 'batch3-returned-crew');
    assert.equal(state.stationLife.deeds.sector_tethys_junction.outcome, 'defended');
    assert.equal(Object.hasOwn(state.player, 'stationLife'), false, 'transport ends at native owner');
    assert.deepEqual(state.stationLife.traffic, []);
    const view = buildDockArrival(state, { id: 'station_tethys', services: [] });
    assert.match(view.news, /DOCK LOG:.*defended/i, 'ordinary dock card hears the retained story');
    contacts.newGame();
    assert.deepEqual(state.stationLife.deeds, {});
    assert.deepEqual(state.stationLife.rescueNotices, {});
  } finally { boundary.destroy(); contacts.destroy(); }
});

test('station news save projection is bounded and refuses mismatched, stale and unsafe records', () => {
  const source = { traffic: ['do not persist'], rescueNotices: {}, deeds: {} };
  // Real sector ids: the projection now refuses unknown sectors (K4-A3).
  const realSectors = SECTORS.map((s) => s.id);
  for (let index = 0; index < realSectors.length; index += 1) {
    const sectorId = realSectors[index];
    source.rescueNotices[sectorId] = { recordId: `rescued-${index}`, sectorId, simTime: index };
    source.deeds[sectorId] = { sectorId, outcome: 'defended', text: 'A hauler was defended.', simTime: index };
  }
  source.rescueNotices.bad = { recordId: 'wrong-pocket', sectorId: 'elsewhere', simTime: 1 };
  assert.equal(Object.hasOwn(stationLifeSaveProjection({ rescueNotices: { sector_nope: { recordId: 'x', sectorId: 'sector_nope', simTime: 1 } }, deeds: {} }, 100).rescueNotices, 'sector_nope'), false, 'unknown-sector notice refused at the boundary');
  source.deeds.old = { sectorId: 'old', outcome: 'defended', text: 'Old.', simTime: 0 };
  const projected = stationLifeSaveProjection(source, 100);
  assert.equal(Object.keys(projected.rescueNotices).length, 16);
  assert.equal(Object.keys(projected.deeds).length, 8);
  assert.equal(Object.hasOwn(projected.rescueNotices, 'bad'), false);
  assert.equal(Object.hasOwn(projected, 'traffic'), false);
  assert.equal(stationLifeSaveProjection(source, 2000).deeds.old, undefined);
  assert.equal(Object.hasOwn(save._serializePlayer.call({ state: { player: {}, simTime: 0 } }), 'stationLife'), false);
});

// K4 — station contacts remember the right pilot. Durable counters/acknowledged facts ride the
// player blob; pending rescue gossip (rescueNotices, sector-keyed) and deed news (deeds,
// sector-keyed, TTL-bound) ride the bounded stationLife projection. Temporary traffic does not
// persist. Harness mirrors the native-boundary tests above: contacts + load boundary on one
// bus, save via _serializePlayer, load via save:restoring -> _restorePlayer -> save:loaded.
function contactWorld(t, simTime = 100) {
  const bus = createBus();
  const state = { simTime, player: {} };
  const contacts = { ...stationContacts };
  const boundary = { ...stationContactLoadBoundary };
  contacts.init({ state, bus });
  boundary.init({ state, bus });
  t.after(() => { boundary.destroy(); contacts.destroy(); });
  const load = (blob, at) => {
    if (at != null) state.simTime = at;
    bus.emit('save:restoring', {});
    save._restorePlayer.call({ state }, JSON.parse(JSON.stringify(blob)));
    bus.emit('save:loaded', {});
  };
  const talk = (contactId, stationId) => bus.emit('ui:talkContact',
    { contactId, stationId, role: 'barkeep', choiceId: 'rumor' });
  return { bus, state, load, talk };
}

test('K4-A: loading an earlier independent slot drops later claim facts, counters and news (no news from B in A)', (t) => {
  const h = contactWorld(t, 100);
  // Slot A (earlier): genuine Tethys-sector pending news, saved before any Helios activity.
  h.bus.emit('recovery:completed', { outcome: 'rescue', recoveryId: 'rec-A-tethys',
    sectorId: 'sector_tethys_junction' });
  h.bus.emit('encounter:resolved', { outcome: 'defended', encounterId: 'deed-A',
    shape: 'freighter', sectorId: 'sector_tethys_junction' });
  const blobA = save._serializePlayer.call({ state: h.state });
  assert.equal(blobA.stationLife.rescueNotices.sector_tethys_junction.recordId, 'rec-A-tethys');
  assert.equal(blobA.stationContactCounters['mara.debt'], 0);
  // Slot B timeline (later): a Helios-sector rescue is claimed and acknowledged, and the
  // pod-delivery counter moves. None of this may leak into the earlier slot.
  h.state.simTime = 200;
  h.bus.emit('recovery:completed', { outcome: 'rescue', recoveryId: 'rec-B-helios',
    sectorId: 'sector_helios_prime' });
  h.bus.emit('survivorPod:delivered', { rescueHullId: 9, podEntityId: 91,
    stationId: 'station_helios', simTime: 200 });
  h.talk('contact_b', 'station_helios');
  h.talk('contact_b', 'station_helios');
  assert.equal(stationContactCounterValue(h.state, 'mara.debt'), 1);
  assert.equal(h.state.player.stationContacts.contact_b.rescueMemory.recordId, 'rec-B-helios');
  assert.equal(h.state.player.stationContacts.contact_b.rescueMemory.acknowledged, true);
  // Load the EARLIER independent slot A over the live B state (Continue idiom).
  h.load(blobA, 200);
  assert.equal(stationContactCounterValue(h.state, 'mara.debt'), 0,
    'later counter facts must not leak into the earlier slot');
  assert.equal(h.state.player.stationContacts.contact_b, undefined,
    'later claimed contact record must not leak into the earlier slot');
  assert.deepEqual(h.state.stationLife.rescueNotices, {
    sector_tethys_junction: { recordId: 'rec-A-tethys', sectorId: 'sector_tethys_junction', simTime: 100 },
  }, 'only slot A\'s genuine local pending news survives the load');
  assert.equal(h.state.stationLife.deeds.sector_tethys_junction.encounterId, 'deed-A');
  assert.deepEqual(h.state.stationLife.traffic, [], 'temporary traffic never crosses slots');
  assert.equal(Object.hasOwn(h.state.player, 'stationLife'), false, 'transport ends at native owner');
  // A barkeep at the A station still claims A's news...
  h.talk('contact_a', 'station_tethys');
  assert.deepEqual(h.state.player.stationContacts.contact_a.rescueMemory, {
    schemaVersion: 1, recordId: 'rec-A-tethys', sectorId: 'sector_tethys_junction',
    simTime: 100, acknowledged: false,
  });
  // ...while a barkeep at the B station hears no news from B in slot A.
  h.talk('contact_b2', 'station_helios');
  assert.equal(h.state.player.stationContacts.contact_b2.rescueMemory, undefined,
    'no news from B appears in A');
  assert.equal(stationContactCounterValue(h.state, 'mara.debt'), 0);
});

test('K4-A2: load boundary refuses mismatched and future-dated pending news, keeps genuine local news', (t) => {
  const h = contactWorld(t, 100);
  const blob = { stationContacts: {}, stationContactCounters: {},
    stationLife: { schemaVersion: 1,
      rescueNotices: {
        // key says Tethys, payload says Helios: mismatched pocket, refused.
        sector_tethys_junction: { recordId: 'mismatch-key', sectorId: 'sector_helios_prime', simTime: 50 },
        sector_helios_prime: { recordId: 'genuine-helios', sectorId: 'sector_helios_prime', simTime: 50 },
        // dated after the loading run's clock: refused.
        sector_ceres_belt: { recordId: 'future-notice', sectorId: 'sector_ceres_belt', simTime: 9999 },
      },
      deeds: {
        sector_tethys_junction: { sectorId: 'sector_helios_prime', outcome: 'defended',
          text: 'mismatch deed', simTime: 50 },
        sector_helios_prime: { sectorId: 'sector_helios_prime', outcome: 'defended',
          text: 'genuine deed', simTime: 50 },
      } } };
  h.load(blob, 100);
  assert.deepEqual(Object.keys(h.state.stationLife.rescueNotices), ['sector_helios_prime'],
    'mismatched-key and future-dated rescue notices are refused at the load boundary');
  assert.equal(h.state.stationLife.deeds.sector_tethys_junction, undefined,
    'mismatched-key deed is refused at the load boundary');
  assert.equal(h.state.stationLife.deeds.sector_helios_prime.text, 'genuine deed');
  // Station-id validation at claim time: an unknown station maps to no sector, claims nothing,
  // and leaves the genuine notice pending for a real local barkeep.
  h.talk('contact_nowhere', 'station_nope');
  assert.equal(h.state.player.stationContacts.contact_nowhere.rescueMemory, undefined);
  assert.equal(h.state.stationLife.rescueNotices.sector_helios_prime.recordId, 'genuine-helios');
  h.talk('contact_helios', 'station_helios');
  assert.deepEqual(h.state.player.stationContacts.contact_helios.rescueMemory, {
    schemaVersion: 1, recordId: 'genuine-helios', sectorId: 'sector_helios_prime',
    simTime: 50, acknowledged: false,
  }, 'genuine local news kept through the boundary still claims');
});

test('K4-A3: load boundary refuses pending news for a sector with no station', (t) => {
  const h = contactWorld(t, 100);
  const blob = { stationContacts: {}, stationContactCounters: {},
    stationLife: { schemaVersion: 1,
      rescueNotices: {
        sector_helios_prime: { recordId: 'genuine-helios', sectorId: 'sector_helios_prime', simTime: 50 },
        sector_nope: { recordId: 'unknown-sector', sectorId: 'sector_nope', simTime: 50 },
      },
      deeds: {} } };
  h.load(blob, 100);
  assert.equal(h.state.stationLife.rescueNotices.sector_helios_prime.recordId, 'genuine-helios',
    'genuine local news kept');
  assert.equal(h.state.stationLife.rescueNotices.sector_nope, undefined,
    'pending news whose sector has no station is not genuine local news and must be refused');
});

test('K4-B: pending rescue news survives recovery and claims exactly once', (t) => {
  const h = contactWorld(t, 100);
  h.bus.emit('recovery:completed', { outcome: 'rescue', recoveryId: 'rec-A-tethys',
    sectorId: 'sector_tethys_junction' });
  const blob = save._serializePlayer.call({ state: h.state });
  h.load(blob, 100);
  assert.equal(h.state.stationLife.rescueNotices.sector_tethys_junction.recordId, 'rec-A-tethys',
    'pending item survives save -> reload on the same station');
  // First local barkeep claims it onto their own record (unacknowledged on this visit).
  h.talk('contact_one', 'station_tethys');
  assert.deepEqual(h.state.player.stationContacts.contact_one.rescueMemory, {
    schemaVersion: 1, recordId: 'rec-A-tethys', sectorId: 'sector_tethys_junction',
    simTime: 100, acknowledged: false,
  });
  assert.deepEqual(h.state.stationLife.rescueNotices, {}, 'claimed notice leaves the pending bag');
  const countersAfterClaim = structuredClone(h.state.player.stationContactCounters);
  // Second claim by another barkeep in the same sector is refused: no memory lands on their
  // record, and the first claimant's acknowledgement state and every counter stay unchanged.
  h.talk('contact_two', 'station_tethys');
  assert.equal(h.state.player.stationContacts.contact_two.rescueMemory, undefined,
    'second claim of the same notice is refused');
  assert.equal(h.state.player.stationContacts.contact_one.rescueMemory.acknowledged, false,
    'another barkeep\'s talk must not acknowledge the first claimant');
  assert.deepEqual(h.state.player.stationContactCounters, countersAfterClaim,
    'refused claim changes no counter');
  // The claimant's own next meeting acknowledges (news travels on this visit, remembered on
  // the next); a third meeting changes neither the fact nor the counters.
  h.talk('contact_one', 'station_tethys');
  assert.equal(h.state.player.stationContacts.contact_one.rescueMemory.acknowledged, true);
  h.talk('contact_one', 'station_tethys');
  assert.deepEqual(h.state.player.stationContacts.contact_one.rescueMemory, {
    schemaVersion: 1, recordId: 'rec-A-tethys', sectorId: 'sector_tethys_junction',
    simTime: 100, acknowledged: true,
  });
  assert.deepEqual(h.state.player.stationContactCounters, countersAfterClaim);
});

test('K4-C: deed news expires by simulation time on load, fresh deed news still lands', (t) => {
  const h = contactWorld(t, 100);
  h.bus.emit('encounter:resolved', { outcome: 'defended', encounterId: 'deed-old',
    shape: 'freighter', sectorId: 'sector_tethys_junction' });
  const blob = save._serializePlayer.call({ state: h.state });
  // Boundary exactness: DEED_NEWS_TTL_S is 1800 — kept at exactly +1800, expired at +1801.
  h.load(blob, 100 + 1800);
  assert.equal(h.state.stationLife.deeds.sector_tethys_junction.encounterId, 'deed-old');
  h.load(blob, 100 + 1801);
  assert.equal((h.state.stationLife.deeds || {}).sector_tethys_junction, undefined,
    'stale deed news expires by simulation time at the load boundary');
  // Fresh news at the new clock still lands and displays.
  h.bus.emit('encounter:resolved', { outcome: 'defended', encounterId: 'deed-fresh',
    shape: 'freighter', sectorId: 'sector_tethys_junction' });
  assert.equal(h.state.stationLife.deeds.sector_tethys_junction.encounterId, 'deed-fresh');
});

// -- D3: observer fault injection on the rescue settlement -------------------------------------
// Same real-bus law as w2b (eventBus.js invokeBusListener lines 112-118 catches and dispatchRange
// lines 207-214 continues). _resolveCausal stamps resolved+phase on the entity and pushes the
// receipt BEFORE any emit (survivorPod.js lines 1652-1692), then emits faction:repDelta,
// economy:grantCredits and survivorPod:resolved, and only then disposes the body (line 1774) —
// whose identity guard (line 379) refuses to remove a recycled replacement. The attacker is
// registered BEFORE the economy/factions owners init, first in its snapshot. Wallet/standing are
// asserted on the real owners (economy sole credits writer, factions rep), not just counted emits.
function bootD3(t, variant) {
  const state = createGameState(47);
  const bus = createBus();
  const helpers = {};
  core.init({ state, bus, helpers });
  core.preStep(1 / 60, state);
  state.simTime = 40;
  state.mode = 'flight';
  state.world.currentSectorId = 'sector_tethys_junction';
  const player = helpers.spawnEntity({ type: 'ship', pos: { x: 0, z: 0 }, radius: 10,
    mass: 100, hull: 100, hullMax: 100, data: {} });
  state.playerId = player.id;
  state.player.tether = { active: false, targetId: null };
  state.player.credits = 5000;
  const sys = { ...survivorPod };
  sys.init({ state, bus, helpers });
  const economy = Object.create(economyProto);
  const factions = Object.create(factionsProto);
  const obs = { calls: 0, notes: [] };
  let watchedPod = null;
  let replacement = null;
  if (variant === 'control') bus.on('survivorPod:resolved', () => { obs.calls++; });
  if (variant === 'throw-grant') bus.on('economy:grantCredits', () => { obs.calls++; throw new Error('D3 rescue throw grant'); });
  if (variant === 'reenter-on-rep') bus.on('faction:repDelta', (p) => {
    obs.calls++;
    if (p.reason === 'survivorPod:rescued') {
      const had = state.entities.has(watchedPod.id);
      sys.update(1 / 60, state); // reentrant tick while _resolveCausal is between repDelta and grantCredits
      obs.notes.push('hadBeforeNested=' + had + ' hasAfterNested=' + state.entities.has(watchedPod.id));
    }
  });
  if (variant === 'unsub-self') { let off; off = bus.on('survivorPod:resolved', () => { obs.calls++; off(); }); }
  if (variant === 'retire-on-resolved') bus.on('survivorPod:resolved', () => {
    obs.calls++;
    const removed = helpers.removeEntity(watchedPod.id, { immediate: true, reason: 'd3-observer-retire' });
    replacement = helpers.spawnEntity({ type: 'payload', pos: { x: 80, z: 0 }, hull: 40,
      data: { payloadType: 'cargo_pod', amount: 2, commodityId: 'cmdty_ore_iron' } });
    obs.notes.push('removed=' + removed + ' replId=' + replacement.id + ' podId=' + watchedPod.id);
  });
  const ctx = { state, bus, helpers, registry: { get: (id) => ({ economy, factions }[id] || null) } };
  economy.init(ctx);
  factions.init(ctx);
  t.after(() => { sys.destroy(); core.destroy(); economy.destroy(); factions.destroy(); });
  function makePod(index = 0) {
    const entity = helpers.spawnEntity({ type: 'payload', pos: { x: 20 + index * 8, z: 0 },
      radius: 5, mass: 24, hull: 40, hullMax: 40, flags: { persistent: true },
      data: { payloadType: 'survivor_pod', transientSector: false } });
    const rec = { entityId: entity.id, victimId: 800 + index, factionId: 'faction_scn',
      memoryId: `batch3-pod:${index}`, sectorId: 'sector_tethys_junction', phase: 'adrift',
      ejectedAt: 40, expireAt: 220, resolved: false };
    entity.data.survivorPodCausal = { ...rec };
    state.survivorPod.causal.byEntityId[entity.id] = rec;
    return entity;
  }
  helpers.spawnEntity({ type: 'station', pos: { x: 20, z: 0 }, radius: 40,
    factionId: 'faction_scn', data: { stationId: 'station_test_medical' } });
  const tail = [];
  bus.on('economy:grantCredits', (p) => tail.push('grant:' + p.reason + ':' + p.amount));
  bus.on('faction:repDelta', (p) => tail.push('rep:' + p.factionId + ':' + p.delta + ':' + p.reason));
  bus.on('survivorPod:resolved', (p) => tail.push('resolved:' + p.outcome + ':' + p.entityId));
  const repBefore = state.factions.faction_scn?.rep ?? 0;
  const capture = (fn) => {
    const errs = [];
    const original = console.error;
    console.error = (...args) => { errs.push(args.map((x) => x?.message || String(x)).join(' ')); };
    let thrown = null;
    try { fn(); } catch (err) { thrown = err.message; } finally { console.error = original; }
    return { thrown, errs };
  };
  const rescuePod = (index) => {
    const pod = makePod(index);
    watchedPod = pod;
    state.player.tether = { active: true, targetId: pod.id };
    const { thrown, errs } = capture(() => sys.update(1 / 60, state));
    return { pod, thrown, errs };
  };
  const snapshot = (pod) => ({
    credits: state.player.credits,
    repScn: state.factions.faction_scn?.rep ?? null,
    receipts: (state.survivorPod.causal.receipts || []).map((r) => r.id + ':' + r.outcome + ':' + r.entityId),
    byEntityIdKeys: Object.keys(state.survivorPod.causal.byEntityId || {}),
    podResident: state.entities.get(pod.id) === pod,
    podAlive: pod.alive,
    resolvedStamp: pod.data.survivorPodCausal?.resolved,
    phase: pod.data.survivorPodCausal?.phase,
    indexHasPod: state.entityIndex?.payloads?.includes(pod) ?? null,
    replacementAlive: replacement?.alive ?? null,
    replacementResident: replacement ? state.entities.get(replacement.id) === replacement : null,
    replacementInIndex: replacement ? state.entityIndex?.payloads?.includes(replacement) : null,
    tail: [...tail],
  });
  return { state, bus, sys, obs, repBefore, rescuePod, snapshot, capture,
    get replacement() { return replacement; } };
}

/** Committed rescue facts every arm must match (control-verbatim): +420cr, +3 rep, one receipt. */
function assertD3RescueCommitted(h, pod, result) {
  assert.equal(result.thrown, null, 'nothing propagates out of the tick');
  const snap = h.snapshot(pod);
  assert.equal(snap.credits, 5420, 'wallet: 5000 + 420 mayday fee, paid once');
  assert.equal(snap.repScn, h.repBefore + 3, 'standing: +3 rescue rep, applied once');
  assert.deepEqual(snap.receipts, [`batch3-pod:0:rescued:${pod.id}`], 'one rescued receipt');
  assert.deepEqual(snap.byEntityIdKeys, [], 'causal tracking entry consumed');
  assert.equal(snap.resolvedStamp, true);
  assert.equal(snap.phase, 'rescued');
  assert.equal(snap.indexHasPod, false, 'entity index no longer lists the pod body');
  assert.deepEqual(snap.tail, [
    `rep:faction_scn:3:survivorPod:rescued`,
    `grant:survivor_mayday:${pod.id}:420`,
    `resolved:rescued:${pod.id}`,
  ]);
  return snap;
}

test('D3 control: an uninterrupted rescue pays the fee and standing exactly once, and the next pod rescues cleanly', (t) => {
  const h = bootD3(t, 'control');
  const first = h.rescuePod(0);
  assertD3RescueCommitted(h, first.pod, first);
  const afterFirst = h.snapshot(first.pod);
  assert.equal(afterFirst.podResident, false, 'pod body retired');
  assert.equal(afterFirst.podAlive, false);
  h.sys.update(1 / 60, h.state);
  assert.equal(h.state.player.credits, 5420, 'a second tick pays nothing again');
  assert.equal(h.state.survivorPod.causal.receipts.length, 1);
  const second = h.rescuePod(1);
  assert.equal(second.thrown, null);
  assert.equal(h.state.player.credits, 5840, 'next successful action: a second rescue pays again');
  assert.equal(h.state.factions.faction_scn.rep, h.repBefore + 6);
  assert.equal(h.state.survivorPod.causal.receipts.length, 2);
  assert.equal(h.obs.calls, 2, 'the normal unrelated observer saw both resolutions');
});

test('D3(a): a throwing economy:grantCredits observer (registered before economy) cannot corrupt the rescue receipt, wallet or standing', (t) => {
  const h = bootD3(t, 'throw-grant');
  const first = h.rescuePod(0);
  assert.match(first.errs.join('\n'), /\[bus\] handler error for "economy:grantCredits": D3 rescue throw grant/,
    'the bus logs the fault instead of propagating it');
  const snap = assertD3RescueCommitted(h, first.pod, first);
  assert.equal(snap.podResident, false, 'the body still retires after the resolved emits');
  h.sys.update(1 / 60, h.state);
  assert.equal(h.state.player.credits, 5420, 'no retry double-pay on the next tick');
  assert.equal(h.state.survivorPod.causal.receipts.length, 1);
  const second = h.rescuePod(1);
  assert.equal(second.thrown, null);
  assert.equal(h.state.player.credits, 5840, 'the next rescue still pays (attacker threw again, bus contained it)');
  assert.equal(h.state.survivorPod.causal.receipts.length, 2);
  assert.equal(h.obs.calls, 2);
});

test('D3(b): reentering survivorPod.update during faction:repDelta retires the stamped body early but cannot double-pay or skip the grant', (t) => {
  const h = bootD3(t, 'reenter-on-rep');
  const first = h.rescuePod(0);
  assert.deepEqual(h.obs.notes, ['hadBeforeNested=true hasAfterNested=false'],
    'the nested tick found the terminal stamp and retired the body before grantCredits was even emitted');
  const snap = assertD3RescueCommitted(h, first.pod, first);
  assert.equal(snap.podResident, false);
  const second = h.rescuePod(1);
  assert.equal(second.thrown, null);
  assert.equal(h.state.player.credits, 5840, 'the next rescue pays normally');
  assert.equal(h.state.survivorPod.causal.receipts.length, 2, 'still exactly one receipt per pod');
});

test('D3(c): an observer that unsubscribes itself on survivorPod:resolved keeps the first rescue and never fires again', (t) => {
  const h = bootD3(t, 'unsub-self');
  const first = h.rescuePod(0);
  assertD3RescueCommitted(h, first.pod, first);
  assert.equal(h.obs.calls, 1);
  const second = h.rescuePod(1);
  assert.equal(second.thrown, null);
  assert.equal(h.obs.calls, 1, 'self-unsubscribe persisted across the next rescue');
  assert.equal(h.state.player.credits, 5840);
  assert.equal(h.state.factions.faction_scn.rep, h.repBefore + 6);
  assert.equal(h.state.survivorPod.causal.receipts.length, 2);
  assert.equal(h.state.entities.has(second.pod.id), false, 'the second pod still retires');
});

test('D3(d): an observer that retires the pod body on survivorPod:resolved cannot make the late disposal remove its recycled replacement', (t) => {
  const h = bootD3(t, 'retire-on-resolved');
  const first = h.rescuePod(0);
  assert.deepEqual(h.obs.notes, [`removed=true replId=${first.pod.id} podId=${first.pod.id}`],
    'the observer retired the pod and the allocator reused its numeric id for the replacement');
  const snap = assertD3RescueCommitted(h, first.pod, first);
  assert.equal(snap.replacementAlive, true, 'the outer disposeEntity at the end of _resolveCausal left the replacement alone');
  assert.equal(snap.replacementResident, true);
  assert.equal(snap.replacementInIndex, true);
  assert.equal(snap.indexHasPod, false, 'the index lists the replacement identity, not the dead pod');
  const firstReplacement = h.replacement;
  const second = h.rescuePod(1);
  assert.equal(second.thrown, null);
  assert.equal(h.state.player.credits, 5840, 'the next rescue pays normally');
  assert.equal(h.state.survivorPod.causal.receipts.length, 2);
  assert.equal(firstReplacement.alive, true, 'the first replacement survives the following rescue too');
  assert.equal(h.state.entities.get(firstReplacement.id), firstReplacement);
});

test('K4-C2: stale rescue news expires by simulation time and cannot be claimed', (t) => {
  const h = contactWorld(t, 100);
  h.bus.emit('recovery:completed', { outcome: 'rescue', recoveryId: 'rec-old',
    sectorId: 'sector_tethys_junction' });
  const blob = save._serializePlayer.call({ state: h.state });
  const countersBefore = structuredClone(h.state.player.stationContactCounters);
  h.load(blob, 100 + 1801);
  assert.equal(h.state.stationLife.rescueNotices.sector_tethys_junction, undefined,
    'stale pending rescue news must expire by simulation time at the load boundary');
  h.talk('contact_late', 'station_tethys');
  assert.equal(h.state.player.stationContacts.contact_late.rescueMemory, undefined,
    'expired rescue news cannot be claimed');
  assert.deepEqual(h.state.player.stationContactCounters, countersBefore,
    'expired claim changes no counter');
});
