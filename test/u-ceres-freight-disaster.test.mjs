// fh2-u-ceres-freight-disaster — CERES FREIGHT DISASTER. An MTS freighter shed three pods
// braking for a Ceres seam: her captain holds over the spill, DMC tenders work the pods back,
// Reach raiders make for them. Every exit is physical and paid on its outcome, never on the
// choice: DEFEND turns the raiders in hot and pays only when they are destroyed or driven
// off; STEAL pays only when a pod latched through the combat kernel is hauled clear of the
// spill (attach-and-release pays nothing); LEAVE lets the tenders/raiders finish the spill
// before the scene settles. The scene is driven from the real planner booking, and each exit
// is asserted on the RESULTING player credits and faction standing, not on emitted intents.
import assert from 'node:assert/strict';
import test from 'node:test';
import { bootRealPath } from '../scripts/lib/bench/realPath.mjs';
import { spawnBudget } from '../src/systems/spawnBudget.js';
import { encounterDirector, planEncounters } from '../src/systems/encounterDirector.js';
import { economy } from '../src/systems/economy.js';
import { cargo } from '../src/systems/cargo.js';
import { factions } from '../src/systems/factions.js';
import { combat } from '../src/systems/combat.js';
import { lootShards } from '../src/systems/lootShards.js';
import { getCombatKernel } from '../src/combat/kernel.js';
import { ENCOUNTERS } from '../src/data/encounters.js';
import { FACTION_BY_ID } from '../src/data/factions.js';
import { NEW_GAME } from '../src/data/newGameDefaults.js';
import { zonesForSector } from '../src/data/sectorZones.js';
import { CERES_FREIGHT_DISASTER } from '../src/data/encounters/8304-ceres-freight-disaster.js';

const SEED = 4242;
const SECTOR = 'sector_ceres_belt';
const SHAPE = 'the_ceres_freight_disaster';
const FACTIONS = ['faction_mts', 'faction_dmc', 'faction_reach'];

/** The real Ceres/Belt booking from the seeded planner, with its day. */
function findBookedPlan() {
  const zones = zonesForSector(SECTOR);
  for (let day = 0; day < 365; day++) {
    const booked = planEncounters(SEED, SECTOR, day, zones)
      .find((item) => item.shapeId === SHAPE) || null;
    if (booked) return { booked, day };
  }
  return { booked: null, day: -1 };
}

async function boot(booked) {
  const anchor = booked.zoneCenter;
  const host = await bootRealPath({
    seed: SEED,
    systems: [spawnBudget, encounterDirector, economy, cargo, factions, lootShards,
      'collisionConsequences', 'physics', combat],
    hulls: [{ hullId: 'ship_kestrel', pos: { x: anchor.x + 120, z: anchor.z - 120 }, isPlayer: true, factionId: 'faction_free' }],
  });
  const { state, bus } = host;
  state.world.currentSectorId = SECTOR;
  state.world.activeSector = { stations: [], fields: [], hazards: [], pois: [], gates: [] };
  state.player.credits = 5000;
  const events = [];
  for (const name of [
    'encounter:resolved', 'encounter:voice', 'encounter:choiceOffered',
    'economy:grantCredits', 'faction:repDelta',
  ]) {
    bus.on(name, (p) => events.push({ name, p: { ...p } }));
  }
  // The director's real entry, carrying the planner booking's own id, anchor and zone.
  const director = host.runtime.getSystem('encounterDirector');
  const res = director.requestAuthoredEncounter({
    shapeId: booked.shapeId, encounterId: booked.encounterId, sectorId: SECTOR,
    anchor: { ...anchor }, zoneType: booked.zoneType, zoneRadius: booked.zoneRadius,
  });
  assert.equal(res.ok, true, JSON.stringify(res));
  const live = Object.values(state.encounterDirector.live).find((l) => l.shapeId === SHAPE);
  assert.ok(live, 'the freight disaster went live');
  const w = live.data.ceresFreightDisaster;
  host.step(4);
  const ent = (id) => state.entities.get(id);
  return { host, state, bus, director, live, w, events, ent };
}

const outcomes = (h) => h.events.filter((e) => e.name === 'encounter:resolved').map((e) => e.p.outcome);
const choose = (h, id) => h.host.withFeatures(() => h.bus.emit('encounter:choose', { encounterId: h.live.id, choiceId: id }));
const runUntilResolved = (h, maxTicks) => h.host.step(maxTicks, { after: () => outcomes(h).length === 0 });
const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

/** Resulting player truth: credits and standing as the owning systems actually hold them. */
function snapshot(h) {
  const reps = {};
  for (const factionId of FACTIONS) {
    const rec = h.state.factions && h.state.factions[factionId];
    // Standing records seed lazily on the first write (factions' defaultFactionRecord):
    // before any rep lands, the standing carried is exactly that seeded default.
    reps[factionId] = rec && Number.isFinite(rec.rep)
      ? rec.rep
      : ((NEW_GAME.factionRep && NEW_GAME.factionRep[factionId] != null)
        ? NEW_GAME.factionRep[factionId]
        : (FACTION_BY_ID.get(factionId)?.startingRep ?? 0));
  }
  return { credits: h.state.player.credits, reps };
}
const repDelta = (before, after) => Object.fromEntries(
  FACTIONS.map((f) => [f, after.reps[f] - before.reps[f]]));

/**
 * Latch through the real attachment path: the combat kernel creates the attachment itself
 * (physics joint, roster, and its own `tether:attached` emit the encounterDirector routes
 * to the encounter). Nothing is fabricated — if the kernel refuses, this fails here.
 */
function playerLatch(h, targetId) {
  const kernel = getCombatKernel({ state: h.state, bus: h.bus });
  const made = h.host.withFeatures(() => kernel.attachments.create({
    defId: 'tether_standard', ownerId: h.state.playerId, targetId,
  }));
  assert.equal(made.ok, true, `kernel refused the latch: ${JSON.stringify(made)}`);
  assert.ok(made.attachment && made.attachment.state === 'active', 'the attachment is live in the kernel');
  return made.attachment;
}

function playerCut(h, attachment) {
  const kernel = getCombatKernel({ state: h.state, bus: h.bus });
  const cut = h.host.withFeatures(() => kernel.attachments.cut(attachment.id, h.state.playerId));
  assert.equal(cut.ok, true, `kernel refused the cut: ${JSON.stringify(cut)}`);
  assert.equal(attachment.state, 'broken', 'the line is really off the pod');
}

/** Stage the player ship within latch range of the pod (fixture placement, as the shelf harness does). */
function stagePlayerAtPod(h, podId) {
  const pod = h.ent(podId);
  const player = h.state.entities.get(h.state.playerId);
  assert.ok(pod && player, 'pod and player are live bodies');
  player.pos = { x: pod.pos.x + 60, z: pod.pos.z };
  player.vel = { x: 0, z: 0 };
  return player;
}

/**
 * Haul the latched pod clear of the spill: fly the player ship outward, away from the spill
 * centre, and let the kernel's physics joint tow the pod body with her. Returns the ticks
 * flown; the encounter must resolve the theft inside the haul, not before it.
 */
function haulPodClear(h, podId, maxTicks = 6000) {
  const pod = h.ent(podId);
  const player = h.state.entities.get(h.state.playerId);
  const dx = pod.pos.x - h.w.sceneCenter.x;
  const dz = pod.pos.z - h.w.sceneCenter.z;
  const len = Math.hypot(dx, dz) || 1;
  const ux = dx / len;
  const uz = dz / len;
  let stepped = 0;
  while (stepped < maxTicks && outcomes(h).length === 0) {
    // Ramp the tow gently: a real line parts under a snatched haul.
    const speed = Math.min(150, 40 + stepped / 4);
    player.vel = { x: ux * speed, z: uz * speed };
    h.host.step(10);
    stepped += 10;
    if (dist(pod.pos, h.w.sceneCenter) >= CERES_FREIGHT_DISASTER.haulClearWu) break;
  }
  h.host.step(30);
  return stepped;
}

/** One real kernel damage packet from the player onto a raider — the hit the director routes. */
function playerHit(h, targetId) {
  const kernel = getCombatKernel({ state: h.state, bus: h.bus });
  const target = h.ent(targetId);
  const before = (Number(target.shield) || 0) + (Number(target.hull) || 0);
  const hit = h.host.withFeatures(() => kernel.routeDamage({
    attackerId: h.state.playerId,
    targetId,
    packet: {
      channels: { kinetic: 40, thermal: 0, ion: 0, plasma: 0, phase: 0 },
      penetration: 0, shieldBypass: 0, heat: 0,
      flags: { ignoreFriendlyFire: true, allowAnyTarget: true },
    },
    origin: { kind: 'weapon', id: h.state.playerId },
  }));
  assert.equal(hit.ok, true, `kernel damage refused: ${JSON.stringify(hit)}`);
  const after = (Number(target.shield) || 0) + (Number(target.hull) || 0);
  assert.ok(before > after || (Number(hit.totalApplied) || 0) > 0, 'the hit really landed on the raider');
  return hit;
}

test('registered for the Ceres route, booked and driven from the real planner plan, parties on real pod jobs', async () => {
  const enc = ENCOUNTERS[SHAPE];
  assert.ok(enc, 'registered through the generated index');
  assert.deepEqual([...enc.zoneTypes], ['mining_belt']);
  assert.deepEqual([...enc.gates.sectorIds], ['sector_ceres_belt']);
  assert.equal(enc.script, 'selfRegistered');
  for (const outcome of ['defended', 'stolen', 'left', 'freight_lost', 'overrun']) {
    assert.ok(enc.receipts[outcome], `receipt for ${outcome}`);
  }

  const { booked, day } = findBookedPlan();
  assert.ok(booked, 'planner never books the freight disaster at Ceres in 365 days');
  assert.equal(booked.zoneType, 'mining_belt', 'the booking is a Ceres belt booking');
  assert.equal(booked.zoneId, 'zone_ceres_belt');
  assert.ok(Number.isFinite(booked.zoneCenter.x) && Number.isFinite(booked.zoneCenter.z));

  const h = await boot(booked);
  try {
    assert.ok(day >= 0, `booked on day ${day}`);
    const captain = h.ent(h.w.captainId);
    assert.ok(captain && captain.alive !== false, 'the captain is a live hull');
    assert.equal(captain.factionId, 'faction_mts');
    assert.match(captain.data.scanLabel, /HOLDING OVER A SPILLED LOAD/);
    // The freight is physical: three manifested pods adrift around the freighter.
    assert.equal(h.w.podIds.length, 3, 'three pods spilled from the freighter');
    const pools = h.w.podIds.map((id) => h.ent(id).data.salvagePool);
    assert.deepEqual(pools.find((p) => p.cmdty_consumer_goods), { cmdty_consumer_goods: 4 });
    assert.deepEqual(pools.find((p) => p.cmdty_salvage_electronics), { cmdty_salvage_electronics: 3 });
    assert.deepEqual(pools.find((p) => p.cmdty_fuel_cells), { cmdty_fuel_cells: 2 });
    // Each tender is running at its own pod body; each raider is making for a pod.
    assert.equal(h.w.workerIds.length, 2, 'two DMC tenders work the spill');
    for (const id of h.w.workerIds) {
      const worker = h.ent(id);
      assert.ok(worker && worker.alive !== false, 'each tender is a live hull');
      assert.equal(worker.factionId, 'faction_dmc');
      const activity = worker.data.ai.activity;
      assert.equal(activity.kind, 'transit', 'the tender is running a recovery transit');
      assert.equal(activity.targetId, h.w.tenderPod[id], 'the tender is assigned a specific pod');
      assert.ok(h.w.podIds.includes(activity.targetId), 'the assigned body is a spilled pod');
      assert.ok(dist(activity.anchor, h.ent(activity.targetId).pos) < 1, 'the transit anchors on the pod body');
    }
    assert.equal(h.w.raiderIds.length, 2, 'two Reach raiders make for the spill');
    for (const id of h.w.raiderIds) {
      const raider = h.ent(id);
      assert.ok(raider && raider.alive !== false, 'each raider is a live hull');
      assert.equal(raider.factionId, 'faction_reach');
      const activity = raider.data.ai.activity;
      assert.equal(activity.kind, 'transit', 'the raider is sorting toward the pods');
      assert.ok(h.w.podIds.includes(activity.targetId), 'the raider is assigned a spilled pod');
      assert.equal(raider.data.ai.roe, 'hold_fire', 'the raiders hold fire until somebody touches the spill');
    }
    // All three exits ride the wire, and nothing resolves on its own while you watch.
    const offered = h.events.find((e) => e.name === 'encounter:choiceOffered');
    assert.ok(offered, 'the three exits ride the wire');
    assert.deepEqual(offered.p.options.map((o) => o.id).sort(), ['defend_it', 'leave_it', 'steal_it']);
    h.host.step(120);
    assert.deepEqual(outcomes(h), [], 'nothing resolves on its own');
    assert.ok(h.w.pods.every((rec) => rec.fate === null), 'no pod has been worked yet');
  } finally { h.host.dispose(); }
});

test('defend it: signing on pays nothing — raiders turn in hot, and the fee lands on the driven-off outcome', async () => {
  const { booked } = findBookedPlan();
  const h = await boot(booked);
  try {
    const before = snapshot(h);
    choose(h, 'defend_it');
    h.host.step(120);
    assert.deepEqual(outcomes(h), [], 'the choice alone does not resolve the scene');
    assert.deepEqual(snapshot(h), before, 'signing on as guard wires no fee and writes no standing');
    for (const id of h.w.raiderIds) {
      const raider = h.ent(id);
      const activity = raider.data.ai.activity;
      assert.equal(activity.kind, 'attack_run', 'the raiders turn in hot on the guard');
      assert.equal(activity.targetId, h.state.playerId, 'the raiders are coming at the registry hull');
      assert.equal(raider.data.ai.roe, 'weapons_free');
    }
    // Drive both raiders off the spill with real player damage packets.
    for (const id of h.w.raiderIds) playerHit(h, id);
    h.host.step(4);
    runUntilResolved(h, 600);
    assert.deepEqual(outcomes(h), ['defended']);
    const after = snapshot(h);
    assert.equal(after.credits, before.credits + CERES_FREIGHT_DISASTER.defendFeeCr,
      'the captain wired the guard fee on the outcome');
    // Resulting standing: the direct intents (+4/+3/-3) as written by factions' sole
    // writer, plus its one spillover round (the Reach rival loses 2 more when the
    // helped syndicates gain) — the numbers the player actually carries away.
    assert.deepEqual(repDelta(before, after), {
      faction_mts: CERES_FREIGHT_DISASTER.repDefendedMts,
      faction_dmc: CERES_FREIGHT_DISASTER.repDefendedDmc,
      faction_reach: CERES_FREIGHT_DISASTER.repDefendedReach - 2,
    }, 'the standing the captain, tenders and raiders actually carry');
    for (const id of h.w.raiderIds) {
      assert.equal(h.w.raiderDrivenOff[id], true, 'each raider was driven off, not merely relabelled');
      assert.equal(h.ent(id).data.ai.activity.kind, 'transit', 'the driven-off raiders break away');
    }
    // No second fee: the outcome resolves exactly once.
    choose(h, 'defend_it');
    h.host.step(120);
    assert.deepEqual(outcomes(h), ['defended']);
    assert.deepEqual(snapshot(h), after);
  } finally { h.host.dispose(); }

  // Not otherwise: signed on, window closes with raiders still on the spill — no fee.
  const overrun = await boot(booked);
  try {
    const before = snapshot(overrun);
    choose(overrun, 'defend_it');
    overrun.host.step(30);
    overrun.state.simTime += CERES_FREIGHT_DISASTER.windowS + 1;
    runUntilResolved(overrun, 600);
    assert.deepEqual(outcomes(overrun), ['overrun']);
    const after = snapshot(overrun);
    assert.equal(after.credits, before.credits, 'no guard fee without the outcome');
    // Resulting standing: direct losses -2/-2, and the Reach (their rival) gains the
    // +2 spillover factions writes when they lose freight under a guard.
    assert.deepEqual(repDelta(before, after), {
      faction_mts: CERES_FREIGHT_DISASTER.repLostMts,
      faction_dmc: CERES_FREIGHT_DISASTER.repLostDmc,
      faction_reach: 2,
    });
  } finally { overrun.host.dispose(); }
});

test('steal it: attaching and releasing pays nothing — hauling the pod clear of the spill is the theft', async () => {
  const { booked } = findBookedPlan();
  const h = await boot(booked);
  try {
    const before = snapshot(h);
    const podId = h.w.podIds[0];
    const pod = h.ent(podId);
    choose(h, 'steal_it');
    h.host.step(60);
    assert.deepEqual(outcomes(h), [], 'declaring the theft steals nothing');
    assert.deepEqual(snapshot(h), before);

    // A real kernel latch on the pod, then cut it loose again inside the spill.
    stagePlayerAtPod(h, podId);
    const att = playerLatch(h, podId);
    h.host.step(120);
    assert.deepEqual(outcomes(h), [], 'a line on the pod alone does not settle the theft');
    assert.deepEqual(snapshot(h), before, 'attaching pays nothing and penalises nothing');
    assert.ok(dist(pod.pos, h.w.sceneCenter) < CERES_FREIGHT_DISASTER.haulClearWu, 'the pod is still in the spill');
    playerCut(h, att);
    h.host.step(120);
    assert.deepEqual(outcomes(h), [], 'attach-and-release changes nothing');
    assert.deepEqual(snapshot(h), before);
    assert.equal(h.w.playerLatchedPodId, null, 'the released pod is back in the spill pool');
    assert.equal(h.w.pods.find((r) => r.podId === podId).fate, null, 'the pod was never taken');

    // Latch again through the kernel and haul the body clear of the spill on the line.
    stagePlayerAtPod(h, podId);
    const att2 = playerLatch(h, podId);
    assert.equal(att2.targetId, podId, 'the live attachment holds the pod');
    const distAtLatch = dist(pod.pos, h.w.sceneCenter);
    haulPodClear(h, podId);
    assert.ok(dist(pod.pos, h.w.sceneCenter) >= CERES_FREIGHT_DISASTER.haulClearWu,
      `the pod body was hauled clear (${Math.round(distAtLatch)} -> ${Math.round(dist(pod.pos, h.w.sceneCenter))} WU)`);
    assert.deepEqual(outcomes(h), ['stolen']);
    const after = snapshot(h);
    assert.equal(after.credits, before.credits + CERES_FREIGHT_DISASTER.stealPayCr,
      'the pod paid only once it was hauled clear');
    // Resulting standing: direct intents -4/-3/-2 plus factions' spillover round
    // (+2 written to each as their rivals lose) — what the player actually carries.
    assert.deepEqual(repDelta(before, after), {
      faction_mts: CERES_FREIGHT_DISASTER.repStolenMts + 2,
      faction_dmc: CERES_FREIGHT_DISASTER.repStolenDmc + 2,
      faction_reach: CERES_FREIGHT_DISASTER.repStolenReach + 2,
    });
    assert.equal(pod.alive !== false, true, 'the hauled pod is still a body on the player line');
    assert.match(pod.data.scanLabel, /HAULED CLEAR OF THE SPILL/);
    assert.match(h.ent(h.w.captainId).data.scanLabel, /RAISING THE CLAIM/);
    // The theft resolves exactly once.
    choose(h, 'steal_it');
    h.host.step(120);
    assert.deepEqual(outcomes(h), ['stolen']);
    assert.deepEqual(snapshot(h), after);
  } finally { h.host.dispose(); }
});

test('leave it: the tenders and raiders finish the spill, and leaving pays and costs nothing', async () => {
  const { booked } = findBookedPlan();
  const h = await boot(booked);
  try {
    const before = snapshot(h);
    // Bring each party onto its pod (fixture placement): tender 0 on pod 0, tender 1 on
    // pod 1, raider 0 on pod 2 — their work loop does the rest on the bodies.
    const [pod0, pod1, pod2] = h.w.podIds.map((id) => h.ent(id));
    const tender0 = h.ent(h.w.workerIds[0]);
    const tender1 = h.ent(h.w.workerIds[1]);
    const raider0 = h.ent(h.w.raiderIds[0]);
    tender0.pos = { ...pod0.pos }; tender0.vel = { x: 0, z: 0 };
    tender1.pos = { ...pod1.pos }; tender1.vel = { x: 0, z: 0 };
    raider0.pos = { ...pod2.pos }; raider0.vel = { x: 0, z: 0 };

    choose(h, 'leave_it');
    assert.deepEqual(outcomes(h), [], 'leaving does not freeze the scene mid-work');
    runUntilResolved(h, 600);
    assert.deepEqual(outcomes(h), ['left']);
    assert.deepEqual(snapshot(h), before, 'leaving pays nothing and costs no standing');
    // The work finished on the bodies before the scene settled.
    const fates = Object.fromEntries(h.w.pods.map((r) => [r.podId, r.fate]));
    assert.equal(fates[h.w.podIds[0]], 'recovered', 'tender 0 winched its pod aboard');
    assert.equal(fates[h.w.podIds[1]], 'recovered', 'tender 1 winched its pod aboard');
    assert.equal(fates[h.w.podIds[2]], 'raider_taken', 'raider 0 cut the last pod loose');
    for (const id of h.w.podIds) {
      const podBody = h.ent(id);
      assert.ok(!podBody || podBody.alive === false, 'worked pods left the field in a hold');
    }
    assert.equal(tender0.data.cargo.items.cmdty_consumer_goods, 4, 'the recovered pod is in the tender hold');
    assert.equal(tender1.data.cargo.items.cmdty_salvage_electronics, 3, 'the recovered pod is in the tender hold');
    assert.equal(raider0.data.cargo.items.cmdty_fuel_cells, 2, 'the raider carry its take in its hold');
    assert.equal(h.w.raiderDeparted[raider0.id], true, 'the laden raider withdrew');
    assert.equal(raider0.data.ai.activity.kind, 'transit', 'the laden raider is on its egress transit');
    // A settled scene cannot settle twice.
    h.host.step(120);
    assert.deepEqual(outcomes(h), ['left']);
    assert.deepEqual(snapshot(h), before);
  } finally { h.host.dispose(); }

  // LEAVE by the window ending: untouched, the parties had the whole window — left, unpaid.
  const window = await boot(booked);
  try {
    const before = snapshot(window);
    window.state.simTime += CERES_FREIGHT_DISASTER.windowS + 1;
    runUntilResolved(window, 600);
    assert.deepEqual(outcomes(window), ['left']);
    assert.deepEqual(snapshot(window), before);
  } finally { window.host.dispose(); }
});
