import test from 'node:test';
import assert from 'node:assert/strict';
import { makeShipEntitySpec } from '../src/systems/ships.js';
import { stampCaptainIdentity } from '../src/systems/captainMemory.js';
import { shouldEjectCausalSurvivorPod, isCausalSurvivorPod } from '../src/systems/survivorPod.js';
import { productionContinueFixture, nextHostTurn } from './fixtures/production-continue-finalizer.mjs';

// Real production systems, native pod adoption, save envelope, Continue router/finalizer and
// rescue producer. Storage/paint are the existing headless ports; the handoff's latch is setup.
// This is not a browser picture, earned flight/tow route, or a quiet-host performance claim.
test('a first-met captain remains the same client through production Continue and original-pod rescue', { timeout: 20000 }, async () => {
  const h = await productionContinueFixture();
  try {
    const { runtime, state, bus, registry } = h;
    const player = state.entities.get(state.playerId);
    const victim = runtime.spawn(makeShipEntitySpec('ship_mule', {
      team: 2, factionId: 'faction_mts', pos: { x: player.pos.x + 400, z: player.pos.z },
    }));
    Object.assign(victim.data, { trafficRole: 'hauler', trafficLabel: 'Relief hauler', homeSectorId: 'sector_helios_prime' });
    for (let i = 0; i < 100; i++) {
      victim.data.worldRecordId = `continue-civilian:${i}`;
      if (shouldEjectCausalSurvivorPod(state, victim)) break;
    }
    assert.ok(shouldEjectCausalSurvivorPod(state, victim), 'ordinary seeded ejection rule selects the fixture identity');
    const identity = stampCaptainIdentity(state, victim);
    assert.ok(identity);
    assert.equal((state.traffic.captainRoster || []).some(row => row.id === identity.id), false, 'first meeting has no invented previous outcome');
    const ejections = [];
    bus.on('survivorPod:ejected', receipt => ejections.push(receipt));
    victim.alive = false;
    bus.emit('entity:killed', { id: victim.id, type: 'ship', killerId: state.playerId,
      pos: { ...victim.pos }, vel: { ...victim.vel }, factionId: victim.factionId, data: victim.data });
    assert.equal(ejections.length, 1);
    const pod = state.entities.get(ejections[0].entityId);
    assert.ok(isCausalSurvivorPod(pod));
    const key = pod.data.captainPodKey, memoryId = pod.data.survivorPodCausal.memoryId;
    assert.ok(key);
    const prior = structuredClone(state.traffic.captainRoster.find(row => row.id === identity.id));
    assert.equal(prior.alive, false);
    assert.equal(prior.outcomes.killed, 1);
    const envelope = h.saves.serialize('captain-rescue-continue');
    assert.equal(await h.load(envelope), true);
    assert.deepEqual(await h.finalization(), { stale: false });
    await nextHostTurn();
    assert.equal(state.mode, 'flight');
    state.render.worldSubmittedFrames = (Number(state.render.worldSubmittedFrames) || 0) + 1;
    assert.equal(state.render.releaseOpeningPresentationHold(), true);
    const copies = state.entityList.filter(entity => entity.alive !== false && entity.data?.survivorPodCausal?.memoryId === memoryId);
    assert.equal(copies.length, 1, 'full restore retains exactly the original durable pod');
    const restored = copies[0];
    assert.equal(restored.data.captainPodKey, key);
    assert.ok(registry.get('physics')._sg02.records.has(restored.id), 'real Continue adopts the original pod into native physics');
    assert.deepEqual(state.traffic.captainRoster.find(row => row.id === identity.id), prior);
    runtime.step();
    assert.equal(state.entityList.filter(entity => entity.alive !== false && entity.data?.captainPodKey === key).length, 1);
    const currentPlayer = state.entities.get(state.playerId);
    // Focused handoff setup after real Continue. The original pod remains the only passenger;
    // a traffic-owned rescue hull takes custody before its real delivery owner completes rescue.
    const rescuer = runtime.spawn(makeShipEntitySpec('ship_kestrel', {
      team: 2, factionId: 'faction_mts', pos: { x: restored.pos.x + 24, z: restored.pos.z },
    }));
    rescuer.data.trafficRole = 'rescue';
    rescuer.data.role = 'rescue';
    rescuer.data.worldRecordId = `continue-rescue:${rescuer.id}`;
    state.traffic.freighters.push({ id: rescuer.id, role: 'rescue', targetId: null,
      waitT: 0, carryingSurvivor: false });
    rescuer.flags.noInterp = true;
    currentPlayer.pos.x = restored.pos.x; currentPlayer.pos.z = restored.pos.z;
    currentPlayer.vel.x = 0; currentPlayer.vel.z = 0;
    currentPlayer.flags.noInterp = true;
    state.player.tether = { ...state.player.tether, active: true, targetId: restored.id, attachmentId: null };
    const receipts = [], grants = [], boarded = [];
    bus.on('survivorPod:rescued', receipt => receipts.push(receipt));
    bus.on('survivorPod:boarded', receipt => boarded.push(receipt));
    bus.on('economy:grantCredits', intent => { if (String(intent.reason).startsWith('survivor_mayday:')) grants.push(intent); });
    registry.get('survivorPod').update(0, state);
    assert.equal(boarded.length, 1, 'the latched pod transfers into rescue-hull custody');
    assert.equal(boarded[0].entityId, restored.id, 'custody keeps the original durable pod identity');
    assert.equal(receipts.length, 0, 'boarding is custody transfer, not terminal rescue');
    assert.equal(grants.length, 0, 'boarding alone must not pay the rescue fee');
    const custody = state.survivorPod.causal.receipts.find(item => item.id === memoryId);
    assert.equal(custody?.outcome, 'in_transit');
    assert.equal(custody?.carrierEntityId, rescuer.id);
    assert.equal(rescuer.data.carryingSurvivor, true);
    const traffic = registry.get('traffic');
    const rescueRecord = state.traffic.freighters.find(item => item.id === rescuer.id);
    assert.ok(traffic && rescueRecord?.targetId != null, 'the production traffic owner assigns a station destination');
    const deliveryStation = state.entities.get(rescueRecord.targetId);
    assert.ok(deliveryStation?.type === 'station', 'rescue destination is a real station entity');
    // Focus the final delivery handoff on the assigned real station; this is not a flown route test.
    rescuer.pos.x = deliveryStation.pos.x; rescuer.pos.z = deliveryStation.pos.z;
    // Invoke the production role owner at that arrival geometry. This focused Continue test
    // does not substitute an offscreen-scheduler or flown-route claim for the custody contract.
    assert.equal(traffic._stepRescue(rescuer, rescueRecord, traffic._sectorStations(), state, 0), true);
    assert.equal(receipts.length, 1);
    assert.equal(receipts[0].reason, 'player_handoff_rescue_hull');
    assert.equal(receipts[0].playerAnswered, true);
    assert.equal(grants.length, 1);
    assert.equal(rescuer.data.carryingSurvivor, false);
    assert.equal(state.survivorPod.causal.receipts.find(item => item.id === memoryId)?.outcome, 'rescued');
    const row = state.traffic.captainRoster.find(item => item.id === identity.id);
    assert.equal(row.name, prior.name); assert.equal(row.worldRecordId, prior.worldRecordId);
    assert.equal(row.alive, true); assert.equal(row.outcomes.rescued, 1);
    const due = row.orderDueAtS;
    bus.emit('survivorPod:rescued', receipts[0]);
    assert.equal(row.outcomes.rescued, 1); assert.equal(row.orderDueAtS, due);
    state.simTime = due;
    const offers = registry.get('missions').ensureBoard(row.homeStationId).slots.filter(offer => offer.giverId === identity.id);
    assert.equal(offers.length, 1);
    assert.equal(offers[0].clientId, identity.id);
    assert.match(offers[0].title, new RegExp(prior.name));
    assert.equal(offers[0].preloadedCargo, true);
    assert.equal(offers[0].params.qty, 2);
    assert.deepEqual(h.events.filter(event => event.name === 'save:error' || event.name === 'game:startFailed'), []);
  } finally { h.close(); }
});

// H1 — one captain through pod, carrier, station return and a later offer. The route helper
// reuses the production fixture above; `mode` picks where the saves land: continuous (none),
// carrier (save while the pod rides the rescue hull), station (save after the rescue receipt).
// The pod-save leg is the test above.
function h1Wire(h) {
  const seen = { ejected: [], boarded: [], rescued: [], delivered: [], grants: [], reps: [], remembered: [] };
  h.bus.on('survivorPod:ejected', p => seen.ejected.push(structuredClone(p)));
  h.bus.on('survivorPod:boarded', p => seen.boarded.push(structuredClone(p)));
  h.bus.on('survivorPod:rescued', p => seen.rescued.push(structuredClone(p)));
  h.bus.on('survivorPod:delivered', p => seen.delivered.push(structuredClone(p)));
  h.bus.on('economy:grantCredits', p => { if (String(p.reason).startsWith('survivor_mayday:')) seen.grants.push(structuredClone(p)); });
  h.bus.on('faction:repDelta', p => { if (p.reason === 'survivorPod:rescued') seen.reps.push(structuredClone(p)); });
  h.bus.on('captain:remembered', p => seen.remembered.push(structuredClone(p)));
  return seen;
}

function h1Eject(h) {
  const { runtime, state, bus } = h;
  const seen = h.__h1seen;
  const player = state.entities.get(state.playerId);
  const victim = runtime.spawn(makeShipEntitySpec('ship_mule', {
    team: 2, factionId: 'faction_mts', pos: { x: player.pos.x + 400, z: player.pos.z },
  }));
  Object.assign(victim.data, { trafficRole: 'hauler', trafficLabel: 'Relief hauler', homeSectorId: 'sector_helios_prime' });
  for (let i = 0; i < 100; i++) {
    victim.data.worldRecordId = `continue-civilian:${i}`;
    if (shouldEjectCausalSurvivorPod(state, victim)) break;
  }
  const identity = stampCaptainIdentity(state, victim);
  victim.alive = false;
  bus.emit('entity:killed', { id: victim.id, type: 'ship', killerId: state.playerId,
    pos: { ...victim.pos }, vel: { ...victim.vel }, factionId: victim.factionId, data: victim.data });
  const pod = state.entities.get(seen.ejected.at(-1).entityId);
  assert.ok(isCausalSurvivorPod(pod));
  return { victim, identity, pod };
}

function h1SpawnRescuer(h, pod, worldRecordId = null) {
  const { runtime, state } = h;
  const rescuer = runtime.spawn(makeShipEntitySpec('ship_kestrel', {
    team: 2, factionId: 'faction_mts', pos: { x: pod.pos.x + 24, z: pod.pos.z },
  }));
  rescuer.data.trafficRole = 'rescue';
  rescuer.data.role = 'rescue';
  rescuer.data.worldRecordId = worldRecordId || `continue-rescue:${rescuer.id}`;
  state.traffic.freighters.push({ id: rescuer.id, role: 'rescue', targetId: null,
    waitT: 0, carryingSurvivor: false });
  rescuer.flags.noInterp = true;
  return rescuer;
}

function h1Latch(h, pod) {
  const { state } = h;
  const player = state.entities.get(state.playerId);
  player.pos.x = pod.pos.x; player.pos.z = pod.pos.z;
  player.vel.x = 0; player.vel.z = 0;
  player.flags.noInterp = true;
  state.player.tether = { ...state.player.tether, active: true, targetId: pod.id, attachmentId: null };
}

function h1Deliver(h, rescuer) {
  const { state } = h;
  const traffic = h.registry.get('traffic');
  const rec = state.traffic.freighters.find(item => item.id === rescuer.id);
  assert.ok(rec, 'carrier keeps a traffic freighter record');
  // A carrier that never adopted custody has no station target (H1 fix):
  // step it in place instead of teleporting to a station it never plotted.
  const station = rec.targetId ? state.entities.get(rec.targetId) : null;
  if (station?.type === 'station') {
    rescuer.pos.x = station.pos.x; rescuer.pos.z = station.pos.z;
  }
  return traffic._stepRescue(rescuer, rec, traffic._sectorStations(), state, 0);
}

async function h1Reload(h, slot) {
  const { state } = h;
  const envelope = h.saves.serialize(slot);
  assert.equal(await h.load(envelope), true);
  assert.deepEqual(await h.finalization(), { stale: false });
  await nextHostTurn();
  state.render.worldSubmittedFrames = (Number(state.render.worldSubmittedFrames) || 0) + 1;
  state.render.releaseOpeningPresentationHold();
  h.runtime.step();
}

function h1Snapshot(h, seen, identity, memoryId) {
  const { state } = h;
  const row = (state.traffic.captainRoster || []).find(item => item.id === identity.id);
  assert.ok(row, 'captain row survives the route');
  const keep = state.simTime;
  state.simTime = Math.max(keep, row.orderDueAtS || 0);
  const offers = h.registry.get('missions').ensureBoard(row.homeStationId).slots
    .filter(offer => offer.giverId === identity.id)
    .map(offer => ({ id: offer.id, clientId: offer.clientId, giverId: offer.giverId,
      factionId: offer.factionId, reward_cr: offer.reward_cr, title: offer.title }));
  state.simTime = keep;
  return {
    captainId: row.id, name: row.name, memoryId, podKey: row.podKey,
    rosterFactionId: row.factionId, homeStationId: row.homeStationId, alive: row.alive,
    outcomes: row.outcomes, rescuedReceipt: row.receiptIds.includes(`rescued:${memoryId}`),
    grants: seen.grants.map(g => ({ amount: g.amount, reason240: String(g.reason).startsWith('survivor_mayday:') })),
    reps: seen.reps.map(r => ({ factionId: r.factionId, delta: r.delta })),
    offers,
  };
}

async function h1Route(mode) {
  const h = await productionContinueFixture();
  try {
    const seen = (h.__h1seen = h1Wire(h));
    const { identity, pod } = h1Eject(h);
    const memoryId = pod.data.survivorPodCausal.memoryId;
    h1Latch(h, pod);
    const rescuer = h1SpawnRescuer(h, pod);
    h.registry.get('survivorPod').update(0, h.state);
    assert.equal(seen.boarded.length, 1, 'player handoff boards the pod into carrier custody');
    assert.equal(seen.grants.length, 0, 'boarding alone pays no fee');
    if (mode === 'carrier') {
      const carrierRecord = rescuer.data.worldRecordId;
      await h1Reload(h, 'h1-carrier');
      const restored = h.state.entityList.find(e => e.data?.worldRecordId === carrierRecord);
      assert.ok(restored, 'carrier hull is restored by its durable record');
      const custody = h.state.survivorPod.causal.receipts.find(r => r.id === memoryId);
      assert.equal(custody?.outcome, 'in_transit');
      assert.equal(custody?.carrierWorldRecordId, carrierRecord);
      assert.equal(h1Deliver(h, restored), true);
    } else {
      assert.equal(h1Deliver(h, rescuer), true);
    }
    assert.equal(seen.rescued.length, 1);
    if (mode === 'station') await h1Reload(h, 'h1-station');
    return h1Snapshot(h, seen, identity, memoryId);
  } finally { h.close(); }
}

test('H1: continuous, carrier-save and station-save routes keep one captain, employer, fee and offer', { timeout: 60000 }, async () => {
  const continuous = await h1Route('continuous');
  const carrierSave = await h1Route('carrier');
  const stationSave = await h1Route('station');
  assert.deepEqual(carrierSave, continuous, 'save at carrier custody changes no identity, employer, fee, rep or offer');
  assert.deepEqual(stationSave, continuous, 'save after station return changes no identity, employer, fee, rep or offer');
  assert.equal(continuous.captainId, 'captain:continue-civilian:2');
  assert.equal(continuous.rosterFactionId, 'faction_mts', 'roster employer is the captain faction');
  assert.deepEqual(continuous.grants, [{ amount: 420, reason240: true }]);
  assert.deepEqual(continuous.reps, [{ factionId: 'faction_scn', delta: 3 }]);
  assert.equal(continuous.rescuedReceipt, true);
  assert.deepEqual(continuous.outcomes, { rescued: 1, robbed: 0, killed: 1 });
  assert.equal(continuous.offers.length, 1);
  assert.equal(continuous.offers[0].factionId, 'faction_scn', 'offer employer is the home station faction');
  assert.equal(continuous.offers[0].reward_cr, 360);
});

test('H1: a replacement carrier body receives the same durable pod memory, not a new captain', { timeout: 60000 }, async () => {
  const h = await productionContinueFixture();
  try {
    const seen = (h.__h1seen = h1Wire(h));
    const { state, bus } = h;
    const { identity, pod } = h1Eject(h);
    const memoryId = pod.data.survivorPodCausal.memoryId;
    const podKey = pod.data.captainPodKey;
    h1Latch(h, pod);
    const carrier = h1SpawnRescuer(h, pod);
    const carrierRecord = carrier.data.worldRecordId;
    h.registry.get('survivorPod').update(0, state);
    assert.equal(seen.boarded.length, 1);
    // The carrier body is lost mid-ride. Custody recovers the pod adrift under the same
    // durable memory id; a replacement body for the same carrier record (new runtime slot
    // and generation) boards it again. Identity must follow memoryId/podKey throughout.
    carrier.alive = false;
    bus.emit('entity:killed', { id: carrier.id, type: 'ship', killerId: state.playerId,
      pos: { ...carrier.pos }, vel: { ...carrier.vel }, factionId: carrier.factionId, data: carrier.data });
    h.registry.get('survivorPod').update(0, state);
    const recovered = state.entityList.filter(e => e.alive !== false && e.data?.survivorPodCausal?.memoryId === memoryId);
    assert.equal(recovered.length, 1, 'exactly one pod body carries the durable memory after carrier loss');
    assert.equal(recovered[0].data.captainPodKey, podKey);
    assert.equal(seen.grants.length, 0);
    const replacement = h1SpawnRescuer(h, recovered[0], carrierRecord);
    assert.notEqual(replacement.id, carrier.id, 'replacement hull is a different runtime body');
    h1Latch(h, recovered[0]);
    h.registry.get('survivorPod').update(0, state);
    assert.equal(seen.boarded.length, 2, 'the recovered pod boards the replacement carrier');
    assert.equal(seen.boarded[1].rescueHullId, replacement.id);
    assert.equal(seen.boarded[1].custodyId, memoryId);
    assert.equal(h1Deliver(h, replacement), true);
    const snap = h1Snapshot(h, seen, identity, memoryId);
    assert.equal(snap.podKey, podKey);
    assert.deepEqual(snap.outcomes, { rescued: 1, robbed: 0, killed: 1 });
    assert.deepEqual(snap.grants, [{ amount: 420, reason240: true }]);
    assert.deepEqual(snap.reps, [{ factionId: 'faction_scn', delta: 3 }]);
    assert.equal(snap.offers.length, 1);
    assert.equal(snap.offers[0].clientId, identity.id);
  } finally { h.close(); }
});

test('H1: a forged boarding naming another hull cannot adopt this captain custody', { timeout: 60000 }, async () => {
  const h = await productionContinueFixture();
  try {
    const seen = (h.__h1seen = h1Wire(h));
    const { state, bus } = h;
    const { identity, pod } = h1Eject(h);
    const memoryId = pod.data.survivorPodCausal.memoryId;
    h1Latch(h, pod);
    const carrier = h1SpawnRescuer(h, pod);
    h.registry.get('survivorPod').update(0, state);
    assert.equal(seen.boarded.length, 1);
    // Another rescue hull (different durable record) is named in a boarding payload for the
    // same custody. The survivor owner must refuse its delivery; traffic must not adopt it.
    const impostor = h1SpawnRescuer(h, pod, 'impostor-carrier:1');
    bus.emit('survivorPod:boarded', { ...structuredClone(seen.boarded[0]),
      rescueHullId: impostor.id, rescueHullGeneration: impostor.occupantGeneration });
    const impostorRec = state.traffic.freighters.find(rec => rec.id === impostor.id);
    assert.equal(h1Deliver(h, impostor), false, 'impostor step idle-refuses: it adopted nothing to carry');
    assert.equal(seen.grants.length, 0, 'impostor delivery pays no fee');
    assert.equal(seen.rescued.length, 0, 'impostor delivery rescues nobody');
    assert.equal(h1Deliver(h, carrier), true);
    const snap = h1Snapshot(h, seen, identity, memoryId);
    assert.deepEqual(snap.outcomes, { rescued: 1, robbed: 0, killed: 1 },
      'the captain is credited once, to the original durable pod');
    assert.deepEqual(snap.grants, [{ amount: 420, reason240: true }]);
    assert.deepEqual(snap.reps, [{ factionId: 'faction_scn', delta: 3 }]);
    assert.equal(snap.offers.length, 1);
    // First disagreement (probed): traffic trusts the forged boarded payload and adopts the
    // impostor as carrier. survivorPod.canDeliver still blocks fee/delivery, but the other
    // body is left carrying this custody. Contract: it must not be adopted at all.
    assert.equal(impostorRec.carryingSurvivor, false,
      `impostor freighter adopted custody ${memoryId}: carryingSurvivor=${impostorRec.carryingSurvivor} rescueCustodyId=${impostorRec.rescueCustodyId}`);
    assert.equal(impostor.data.carryingSurvivor, undefined,
      `impostor hull data adopted custody ${memoryId}: carryingSurvivor=${impostor.data.carryingSurvivor}`);
  } finally { h.close(); }
});

test('H1: replaying the boarding event after arrival pays nothing twice and adopts nothing', { timeout: 60000 }, async () => {
  const h = await productionContinueFixture();
  try {
    const seen = (h.__h1seen = h1Wire(h));
    const { state, bus } = h;
    const { identity, pod } = h1Eject(h);
    const memoryId = pod.data.survivorPodCausal.memoryId;
    h1Latch(h, pod);
    const carrier = h1SpawnRescuer(h, pod);
    h.registry.get('survivorPod').update(0, state);
    assert.equal(h1Deliver(h, carrier), true);
    assert.equal(seen.grants.length, 1);
    const rec = state.traffic.freighters.find(item => item.id === carrier.id);
    assert.equal(rec.carryingSurvivor, false, 'ownership clears the carrier at arrival');
    // Replay the exact boarding payload twice after arrival, then the delivery receipt.
    bus.emit('survivorPod:boarded', structuredClone(seen.boarded[0]));
    bus.emit('survivorPod:boarded', structuredClone(seen.boarded[0]));
    // The carrier step still runs (and idle-refuses: nothing to carry).
    assert.equal(h1Deliver(h, carrier), false, 'carrier step runs without re-adopting the replayed custody');
    bus.emit('survivorPod:delivered', structuredClone(seen.delivered[0]));
    bus.emit('survivorPod:rescued', structuredClone(seen.rescued[0]));
    h.registry.get('survivorPod').update(0, state);
    const snap = h1Snapshot(h, seen, identity, memoryId);
    assert.deepEqual(snap.grants, [{ amount: 420, reason240: true }], 'no second rescue fee');
    assert.deepEqual(snap.reps, [{ factionId: 'faction_scn', delta: 3 }], 'no second standing award');
    assert.deepEqual(snap.outcomes, { rescued: 1, robbed: 0, killed: 1 }, 'no second captain outcome');
    assert.equal(snap.offers.length, 1, 'no second invitation');
    // First disagreement (probed): traffic re-adopts the delivered custody from the replayed
    // boarding payload and stays carrying it; canDeliver blocks a second fee, but the hull
    // is left transporting a passenger already delivered. Contract: adopt nothing.
    assert.equal(rec.carryingSurvivor, false,
      `replayed boarding re-adopted delivered custody ${memoryId}: carryingSurvivor=${rec.carryingSurvivor} rescueCustodyId=${rec.rescueCustodyId}`);
    assert.equal(rec.rescueCustodyId, null,
      `replayed boarding re-adopted delivered custody ${memoryId}: rescueCustodyId=${rec.rescueCustodyId}`);
  } finally { h.close(); }
});

// J1 — pilot rescues someone who remembers. Meet → rescue → change sector → return →
// collect once → talk again, compared across four save arms against uninterrupted play:
// continuous, saved before boarding (pod adrift), saved during transit (pod aboard the
// carrier) and saved after arrival (rescue receipt committed). Every arm replays the
// delayed stale boarded/rescued/delivered notices after arrival before its snapshot.
const J1_CARRIER_RECORD = 'j1-rescue-carrier:1';
const J1_FOREIGN_SECTOR = 'sector_helios_prime';

function j1PodByMemory(h, memoryId) {
  const pod = h.state.entityList.find(e => e.alive !== false && e.data?.survivorPodCausal?.memoryId === memoryId);
  assert.ok(pod, 'exactly the durable pod body is present');
  return pod;
}

function j1CarrierBodies(h) {
  return h.state.entityList.filter(e => e.alive !== false && e.data?.worldRecordId === J1_CARRIER_RECORD);
}

function j1Snapshot(h, seen, identity, memoryId, carryingBodies) {
  const base = h1Snapshot(h, seen, identity, memoryId);
  const custody = h.state.survivorPod.causal.receipts.find(item => item.id === memoryId);
  return {
    person: { captainId: base.captainId, name: base.name, podKey: base.podKey, memoryId: base.memoryId },
    employer: base.rosterFactionId,
    workplace: base.homeStationId,
    alive: base.alive,
    // The carrier's durable identity is its world record on the custody receipt. Exactly
    // one live body carries the person while in transit (asserted in-route per arm); after
    // delivery the idle rescue hull is ambient traffic and may despawn across Continue.
    carrier: {
      worldRecordId: J1_CARRIER_RECORD,
      liveBodiesWhileCarrying: carryingBodies,
      custodyOutcome: custody?.outcome ?? null,
      custodyCarrierWorldRecordId: custody?.carrierWorldRecordId ?? null,
    },
    acknowledged: {
      outcomes: base.outcomes,
      rescuedReceipt: base.rescuedReceipt,
      rememberedOutcomes: seen.remembered.filter(r => r.captainId === base.captainId).map(r => r.outcome),
    },
    reward: { grants: base.grants, reps: base.reps },
    offers: base.offers,
  };
}

async function j1Route(mode) {
  const h = await productionContinueFixture();
  try {
    const seen = (h.__h1seen = h1Wire(h));
    const { identity, pod } = h1Eject(h);
    const memoryId = pod.data.survivorPodCausal.memoryId;
    assert.equal(seen.grants.length, 0, 'meeting and ejection alone pay nothing');
    let podNow = pod;
    if (mode === 'before-boarding') {
      await h1Reload(h, 'j1-before-boarding');
      podNow = j1PodByMemory(h, memoryId);
      assert.equal(seen.grants.length, 0, 'save before boarding collects nothing');
    }
    h1Latch(h, podNow);
    let carrier = h1SpawnRescuer(h, podNow, J1_CARRIER_RECORD);
    h.registry.get('survivorPod').update(0, h.state);
    assert.equal(seen.boarded.length, 1, 'player handoff boards the pod into carrier custody');
    assert.equal(seen.grants.length, 0, 'boarding alone pays no fee');
    let carryingBodies = j1CarrierBodies(h).length;
    assert.equal(carryingBodies, 1, 'exactly one live carrier body while carrying');
    // Change sector while the rescued person rides the carrier, then return. Custody is
    // durable state, not sector-local presence: nothing collects in the foreign sector.
    const homeSectorId = h.state.world.currentSectorId;
    h.state.world.currentSectorId = J1_FOREIGN_SECTOR;
    const custodyForeign = h.state.survivorPod.causal.receipts.find(item => item.id === memoryId);
    assert.equal(custodyForeign?.outcome, 'in_transit', 'custody survives the sector change');
    assert.equal(custodyForeign?.carrierWorldRecordId, J1_CARRIER_RECORD);
    assert.equal(seen.grants.length, 0, 'a foreign sector collects nothing');
    h.state.world.currentSectorId = homeSectorId;
    if (mode === 'transit') {
      await h1Reload(h, 'j1-transit');
      const restored = j1CarrierBodies(h);
      assert.equal(restored.length, 1, 'exactly one live carrier body after the transit restore');
      carryingBodies = restored.length;
      carrier = restored[0];
      const custody = h.state.survivorPod.causal.receipts.find(item => item.id === memoryId);
      assert.equal(custody?.outcome, 'in_transit', 'transit save keeps the person aboard');
      assert.equal(custody?.carrierWorldRecordId, J1_CARRIER_RECORD);
      assert.equal(seen.grants.length, 0, 'transit save collects nothing early');
    }
    assert.equal(h1Deliver(h, carrier), true, 'carrier completes the rescue at the station');
    assert.equal(seen.rescued.length, 1, 'one rescue receipt at arrival');
    assert.equal(seen.grants.length, 1, 'collect once at arrival');
    if (mode === 'arrival') await h1Reload(h, 'j1-arrival');
    // Delayed stale notices: the old boarded/rescued/delivered payloads arrive again
    // after arrival. They must not double-collect or double-reward.
    busReplayStale(h, seen);
    assert.equal(seen.grants.length, 1, 'stale notices collect no second fee');
    assert.equal(seen.reps.length, 1, 'stale notices award no second standing');
    return j1Snapshot(h, seen, identity, memoryId, carryingBodies);
  } finally { h.close(); }
}

function busReplayStale(h, seen) {
  h.bus.emit('survivorPod:boarded', structuredClone(seen.boarded[0]));
  h.bus.emit('survivorPod:rescued', structuredClone(seen.rescued[0]));
  if (seen.delivered[0]) h.bus.emit('survivorPod:delivered', structuredClone(seen.delivered[0]));
  h.registry.get('survivorPod').update(0, h.state);
}

test('J1: uninterrupted, before-boarding, transit and arrival saves keep one person, carrier, workplace, acknowledgement and reward', { timeout: 180000 }, async () => {
  const continuous = await j1Route('continuous');
  const beforeBoarding = await j1Route('before-boarding');
  const transit = await j1Route('transit');
  const arrival = await j1Route('arrival');
  assert.deepEqual(beforeBoarding, continuous,
    `save before boarding changes nothing durable: ${JSON.stringify({ beforeBoarding, continuous })}`);
  assert.deepEqual(transit, continuous,
    `save during transit changes nothing durable: ${JSON.stringify({ transit, continuous })}`);
  assert.deepEqual(arrival, continuous,
    `save after arrival changes nothing durable: ${JSON.stringify({ arrival, continuous })}`);
  assert.equal(continuous.person.captainId, 'captain:continue-civilian:2');
  assert.ok(continuous.person.memoryId, 'the rescued person carries a durable memory id');
  assert.equal(continuous.carrier.liveBodiesWhileCarrying, 1, 'exactly one live carrier body while carrying');
  assert.equal(continuous.carrier.custodyOutcome, 'rescued');
  assert.deepEqual(continuous.acknowledged.outcomes, { rescued: 1, robbed: 0, killed: 1 },
    'one acknowledged rescue consequence');
  assert.equal(continuous.acknowledged.rescuedReceipt, true);
  assert.deepEqual(continuous.acknowledged.rememberedOutcomes.filter(outcome => outcome === 'rescued'), ['rescued'],
    'the rescue is remembered exactly once');
  assert.deepEqual(continuous.reward.grants, [{ amount: 420, reason240: true }], 'one rescue reward');
  assert.deepEqual(continuous.reward.reps, [{ factionId: 'faction_scn', delta: 3 }]);
  assert.equal(continuous.offers.length, 1, 'talking again yields the one remembered offer');
  assert.equal(continuous.offers[0].clientId, continuous.person.captainId);
});

test('J1: delayed stale rescue notices after arrival collect no second fee, standing, outcome or offer', { timeout: 120000 }, async () => {
  const h = await productionContinueFixture();
  try {
    const seen = (h.__h1seen = h1Wire(h));
    const { identity, pod } = h1Eject(h);
    const memoryId = pod.data.survivorPodCausal.memoryId;
    h1Latch(h, pod);
    const carrier = h1SpawnRescuer(h, pod, J1_CARRIER_RECORD);
    h.registry.get('survivorPod').update(0, h.state);
    assert.equal(h1Deliver(h, carrier), true);
    assert.equal(seen.grants.length, 1);
    const before = j1Snapshot(h, seen, identity, memoryId, j1CarrierBodies(h).length);
    // The delayed notices land late, twice, after the reward is already collected.
    busReplayStale(h, seen);
    busReplayStale(h, seen);
    assert.equal(seen.grants.length, 1, 'no second fee from stale notices');
    assert.equal(seen.reps.length, 1, 'no second standing from stale notices');
    assert.deepEqual(j1Snapshot(h, seen, identity, memoryId, j1CarrierBodies(h).length), before,
      'stale notices change no durable person, carrier, workplace, acknowledgement, reward or offer');
  } finally { h.close(); }
});

test('J1: a fresh same-seed campaign re-authors the person with no rescue memory from the other save', { timeout: 120000 }, async () => {
  const control = await j1Route('continuous');
  const h = await productionContinueFixture();
  try {
    const seen = (h.__h1seen = h1Wire(h));
    // Authored per-campaign starting data is intact in the fresh campaign.
    assert.equal(h.state.world.currentSectorId, 'sector_tethys_junction');
    assert.equal(h.envelope.data.chronicler.schemaVersion, 1);
    assert.ok(h.envelope.data.sites.anvilOrchard, 'authored starting sites survive in a fresh campaign');
    const { identity, pod } = h1Eject(h);
    const memoryId = pod.data.survivorPodCausal.memoryId;
    // The same deterministic person may exist again under the same seed...
    assert.equal(identity.id, control.person.captainId, 'same-seed campaign re-authors the same person identity');
    // ...but nothing in this campaign remembers the other save's rescue.
    const row = h.state.traffic.captainRoster.find(item => item.id === identity.id);
    assert.ok(row, 'fresh campaign establishes its own roster row at ejection');
    assert.equal(row.outcomes.rescued, 0, 'no rescued outcome leaks from the other save');
    assert.equal(row.receiptIds.some(receipt => receipt === `rescued:${memoryId}`), false,
      'no rescue receipt from the other save');
    assert.equal(seen.remembered.filter(r => r.captainId === identity.id && r.outcome === 'rescued').length, 0,
      'no remembered rescue in the fresh campaign');
    assert.equal(seen.grants.length, 0, 'no fee is collected in the fresh campaign yet');
    assert.equal(row.homeStationId, control.workplace, 'authored workplace is re-derived identically');
  } finally { h.close(); }
});
