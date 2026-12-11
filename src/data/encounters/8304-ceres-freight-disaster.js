// 8304 — CERES FREIGHT DISASTER. Calm until you touch it: hard-braking around a Ceres seam,
// an MTS freighter has shed three pods across the lane. Her captain is holding station over
// the spill trying to keep the manifest whole; two DMC yard tenders are working the pods back;
// two Reach raiders are circling wide, waiting for the tenders to look away. Three parties,
// three wants, one pile of freight:
//   * DEFEND: sign on as guard — the raiders break off, the captain wires a guard fee, and
//     the tenders keep recovering their pods.
//   * STEAL: put your line on a spilled pod and take it — the captain and the tenders lose
//     freight they will remember losing, and the raiders lose the prize they circled for.
//   * LEAVE: fly on. The captain, the tenders and the raiders sort it out without you;
//     leaving is a complete answer, not a missed prompt.
import { deepFreeze, defineEncounter } from './catalog.js';
import { ActivityKind, RulesOfEngagement, setEntityDoctrine } from '../../ai/doctrine.js';

export const encounterOrder = 8304;
export const trigger = deepFreeze({
  id: 'the_ceres_freight_disaster',
  tier: 'minor',
  deck: 'civilian',
  weight: 0.9,
  zoneTypes: ['mining_belt'],
  script: 'selfRegistered',
  pressureCost: 10,
  cooldownS: 2400,
  proximity: true,
  gates: { sectorIds: ['sector_ceres_belt'] },
});

export const CERES_FREIGHT_DISASTER = Object.freeze({
  windowS: 300,             // how long the spill holds together before the scene settles as left
  defendFeeCr: 400,         // the captain's wired guard fee
  stealPayCr: 650,          // what a spilled pod is worth once it is in your hold
  repDefendedMts: 4,        // the captain remembers a guard who showed up
  repDefendedDmc: 3,        // the tenders remember whose line kept the raiders off
  repDefendedReach: -3,     // the raiders remember being seen off
  repStolenMts: -4,         // the captain will name the registry that took a pod
  repStolenDmc: -3,         // the tenders lost freight to that same line
  repStolenReach: -2,       // the raiders circled for that pod and watched you take it
  repLostMts: -2,           // a freighter lost under the registry's nose
  repLostDmc: -2,
});

const CAPTAIN_FACTION = 'faction_mts';
const WORKER_FACTION = 'faction_dmc';
const RAIDER_FACTION = 'faction_reach';

const POD_SPEC = Object.freeze([
  { commodityId: 'cmdty_consumer_goods', amount: 4 },
  { commodityId: 'cmdty_salvage_electronics', amount: 3 },
  { commodityId: 'cmdty_fuel_cells', amount: 2 },
]);

function entityById(state, id) {
  if (id == null || !state || !state.entities) return null;
  return state.entities.get(id) || null;
}

function alive(ent) {
  return !!ent && ent.alive !== false;
}

function tick60(now) { return Math.round(now * 60); }

function holdAt(ent, live, now, reason) {
  setEntityDoctrine(ent, {
    activity: {
      kind: ActivityKind.LOITER,
      reason,
      anchor: { x: ent.pos.x, z: ent.pos.z },
      leashRadius: 160,
      startedTick: tick60(now),
      encounterId: live.id,
    },
    roe: RulesOfEngagement.HOLD_FIRE,
  });
}

/** A hull whose story is settled runs for open water on its own bearing. */
function boltAway(ent, live, now, awayFrom, reason) {
  let dx = (ent.pos.x || 0) - ((awayFrom && awayFrom.x) || 0);
  let dz = (ent.pos.z || 0) - ((awayFrom && awayFrom.z) || 0);
  const len = Math.hypot(dx, dz);
  if (!(len > 1)) { dx = Math.cos(now); dz = Math.sin(now); }
  else { dx /= len; dz /= len; }
  setEntityDoctrine(ent, {
    activity: {
      kind: ActivityKind.TRANSIT,
      reason,
      anchor: { x: ent.pos.x + dx * 2600, z: ent.pos.z + dz * 2600 },
      leashRadius: 5200,
      startedTick: tick60(now),
      encounterId: live.id,
    },
    roe: RulesOfEngagement.HOLD_FIRE,
  });
}

/** A body the encounter no longer owns: it stays in the sector instead of riding resolve's despawn stamp. */
function release(live, id) {
  const i = live.ids.indexOf(id);
  if (i >= 0) live.ids.splice(i, 1);
  if (live.roles && live.roles[id] !== undefined) delete live.roles[id];
}

function label(ent, text) {
  if (!alive(ent)) return;
  ent.data = ent.data || {};
  ent.data.scanLabel = text;
}

function settle(d, live, state, outcome, podId) {
  const w = live.data && live.data.ceresFreightDisaster;
  if (!w || w.settled || live.phase === 'done') return;
  w.settled = true;
  const player = d.player() || {};
  const awayFrom = player.pos;
  const captain = entityById(state, w.captainId);
  const workers = w.workerIds.map((id) => entityById(state, id));
  const raiders = w.raiderIds.map((id) => entityById(state, id));

  if (outcome === 'defended') {
    d.grant(CERES_FREIGHT_DISASTER.defendFeeCr, 'the_ceres_freight_disaster:guard_fee');
    d.rep(CAPTAIN_FACTION, CERES_FREIGHT_DISASTER.repDefendedMts, 'the_ceres_freight_disaster_defended');
    d.rep(WORKER_FACTION, CERES_FREIGHT_DISASTER.repDefendedDmc, 'the_ceres_freight_disaster_defended');
    d.rep(RAIDER_FACTION, CERES_FREIGHT_DISASTER.repDefendedReach, 'the_ceres_freight_disaster_defended');
    // The raiders break off under the registry's guns; captain and tenders stay on the spill.
    for (const raider of raiders) {
      if (!alive(raider)) continue;
      label(raider, 'REACH RAIDER — SEEN OFF THE SPILL, BREAKING AWAY');
      boltAway(raider, live, d.now(), awayFrom, 'the_ceres_freight_disaster:raiders_seen_off');
      release(live, raider.id);
    }
    label(captain, 'MTS FREIGHTER — GUARDED, MANIFEST INTACT');
    for (const worker of workers) label(worker, 'DMC TENDER — RECOVERING THE PODS');
    release(live, w.captainId);
    for (const worker of workers) if (alive(worker)) release(live, worker.id);
  } else if (outcome === 'stolen') {
    d.grant(CERES_FREIGHT_DISASTER.stealPayCr, 'the_ceres_freight_disaster:pod_taken');
    d.rep(CAPTAIN_FACTION, CERES_FREIGHT_DISASTER.repStolenMts, 'the_ceres_freight_disaster_stolen');
    d.rep(WORKER_FACTION, CERES_FREIGHT_DISASTER.repStolenDmc, 'the_ceres_freight_disaster_stolen');
    d.rep(RAIDER_FACTION, CERES_FREIGHT_DISASTER.repStolenReach, 'the_ceres_freight_disaster_stolen');
    const pod = entityById(state, podId);
    label(pod, 'SPILLED POD — TAKEN BY THE REGISTRY');
    // The captain breaks station in disgust; the tenders stand off the spill; the raiders
    // lose the prize they circled for and drift clear.
    if (alive(captain)) {
      label(captain, 'MTS FREIGHTER — A POD GONE, CAPTAIN RAISING THE CLAIM');
      boltAway(captain, live, d.now(), awayFrom, 'the_ceres_freight_disaster:captain_claiming');
      release(live, w.captainId);
    }
    for (const worker of workers) {
      if (!alive(worker)) continue;
      label(worker, 'DMC TENDER — POD TAKEN UNDER THEIR NOSES');
      release(live, worker.id);
    }
    for (const raider of raiders) {
      if (!alive(raider)) continue;
      label(raider, 'REACH RAIDER — THE PRIZE WENT TO THE REGISTRY');
      boltAway(raider, live, d.now(), awayFrom, 'the_ceres_freight_disaster:raiders_beaten_to_it');
      release(live, raider.id);
    }
  } else if (outcome === 'freight_lost') {
    d.rep(CAPTAIN_FACTION, CERES_FREIGHT_DISASTER.repLostMts, 'the_ceres_freight_disaster_lost');
    d.rep(WORKER_FACTION, CERES_FREIGHT_DISASTER.repLostDmc, 'the_ceres_freight_disaster_lost');
    for (const worker of workers) {
      if (!alive(worker)) continue;
      label(worker, 'DMC TENDER — FREIGHTER DOWN, PODS ADRIFT');
      release(live, worker.id);
    }
    for (const raider of raiders) {
      if (!alive(raider)) continue;
      label(raider, 'REACH RAIDER — CIRCLING THE WRECKAGE');
      release(live, raider.id);
    }
  } else { // left — every party stays on the spill and sorts it out without the registry
    label(captain, 'MTS FREIGHTER — LEFT TO SORT THE SPILL');
    for (const worker of workers) label(worker, 'DMC TENDER — STILL RECOVERING THE PODS');
    for (const raider of raiders) label(raider, 'REACH RAIDER — STILL CIRCLING THE PODS');
    release(live, w.captainId);
    for (const worker of workers) if (alive(worker)) release(live, worker.id);
    for (const raider of raiders) if (alive(raider)) release(live, raider.id);
  }
  return d.resolve(live, outcome, { speak: true });
}

export const runtime = Object.freeze({
  fire(d, live, state) {
    const center = (live.plan && live.plan.zoneCenter) || live.anchor;
    if (!center || !Number.isFinite(center.x) || !Number.isFinite(center.z)) {
      return d.abort(live, 'no_zone_anchor');
    }
    const rng = d.stream(live, 'ceres_freight_disaster_layout');
    const now = d.now();

    // The captain: the MTS freighter holding station over her own spill, manifest half out.
    const captainIds = d.spawnShips(live, [{
      archetype: 'mule_trader', level: 3, role: 'captain', factionId: CAPTAIN_FACTION, team: 2,
      context: 'civilian', passive: true, pos: { x: center.x, z: center.z }, hullFrac: 0.8,
      scanLabel: 'MTS FREIGHTER — HOLDING OVER A SPILLED LOAD',
    }]);
    const captain = d.entsOf(live, 'captain')[0];
    if (!captain) return d.abort(live, 'no_cast');
    holdAt(captain, live, now, 'the_ceres_freight_disaster:captain_holding');

    // The spill: three pods adrift around the freighter — the freight everyone wants.
    const podIds = [];
    for (const spec of POD_SPEC) {
      const a = rng() * Math.PI * 2;
      const off = 70 + rng() * 80;
      const pod = d.spawnCargoPod(live, {
        commodityId: spec.commodityId,
        amount: spec.amount,
        pos: { x: center.x + Math.cos(a) * off, z: center.z + Math.sin(a) * off },
        vel: { x: (rng() - 0.5) * 8, z: (rng() - 0.5) * 8 },
        ownerId: captain.id,
      });
      if (pod && pod.id != null) {
        podIds.push(pod.id);
        pod.data = pod.data || {};
        pod.data.scanLabel = 'SPILLED FREIGHT POD — MANIFESTED TO THE MTS FREIGHTER';
      }
    }

    // The workers: two DMC tenders working the pods, between the spill and the seam.
    const workerSpecs = [0, 1].map((i) => {
      const a = rng() * Math.PI * 2;
      const off = 150 + i * 50;
      return {
        archetype: 'mule_trader', level: 2, role: 'worker', factionId: WORKER_FACTION, team: 2,
        context: 'civilian', passive: true,
        pos: { x: center.x + Math.cos(a) * off, z: center.z + Math.sin(a) * off },
        hullFrac: 0.9,
        scanLabel: 'DMC TENDER — WORKING THE SPILLED PODS',
      };
    });
    d.spawnShips(live, workerSpecs);
    const workers = d.entsOf(live, 'worker');
    for (const worker of workers) holdAt(worker, live, now, 'the_ceres_freight_disaster:workers_recovering');

    // The raiders: two Reach hulls circling wide, holding fire until somebody touches the spill.
    const raiderAngle = rng() * Math.PI * 2;
    const raiderSpecs = [0, 1].map((i) => {
      const a = raiderAngle + i * 0.7;
      const off = 300 + i * 60;
      return {
        archetype: 'wasp_swarmer', level: 2, role: 'raider', factionId: RAIDER_FACTION,
        context: 'encounter',
        pos: { x: center.x + Math.cos(a) * off, z: center.z + Math.sin(a) * off },
        scanLabel: 'REACH RAIDERS — CIRCLING THE SPILL',
      };
    });
    d.spawnShips(live, raiderSpecs);
    const raiders = d.entsOf(live, 'raider');
    for (const raider of raiders) holdAt(raider, live, now, 'the_ceres_freight_disaster:raiders_circling');

    if (!workers.length || !raiders.length || !podIds.length) return d.abort(live, 'no_cast');

    live.data.ceresFreightDisaster = {
      captainId: captain.id,
      workerIds: workers.map((s) => s.id),
      raiderIds: raiders.map((s) => s.id),
      podIds,
      sceneCenter: { x: center.x, z: center.z },
      firedAt: now,
      settled: false,
    };
    live.deadlineAt = now + CERES_FREIGHT_DISASTER.windowS;
    live.phase = 'witness';
    live.approach = { signal: 'freighter_holding_over_spilled_pods', contacts: captainIds.length + workers.length + raiders.length, t: now };
    d.say(live, 'alert',
      'CERES FREIGHT DISASTER: an MTS freighter shed three pods braking for the seam. Her captain is holding over the spill, DMC tenders are working the pods back, and two Reach raiders are circling wide waiting for a gap. Guard the freight, take a pod, or fly on and leave them to it.',
      null, { primary: true, literal: true });
    d.offerChoices(live, ['defend_it', 'steal_it', 'leave_it'], 'leave_it', live.deadlineAt);
  },

  choose(d, live, state, choiceId) {
    const w = live.data && live.data.ceresFreightDisaster;
    if (!w || w.settled || live.phase === 'done') return;
    if (choiceId === 'defend_it') return settle(d, live, state, 'defended');
    if (choiceId === 'leave_it') return settle(d, live, state, 'left');
    if (choiceId === 'steal_it') {
      // Declaring the theft does not settle it: a pod has to physically come onto your line.
      live.phase = 'stealing';
      d.say(live, 'bark',
        'Line on a spilled pod and take it — the captain and the tenders will have words for the registry.',
        null, { literal: true });
    }
  },

  event(d, live, state, name, payload) {
    const w = live.data && live.data.ceresFreightDisaster;
    if (!w || w.settled || live.phase === 'done' || name !== 'tetherAttached') return;
    if (!payload || !w.podIds.includes(payload.targetId)) return;
    const player = d.player();
    if (!player || (payload.actorId !== player.id && payload.byPlayer !== true)) return;
    // A line on a spilled pod is the theft, declared or not: the pod changes hands now.
    return settle(d, live, state, 'stolen', payload.targetId);
  },

  tick(d, live, state, now) {
    const w = live.data && live.data.ceresFreightDisaster;
    if (!w || w.settled || live.phase === 'done') return;
    const captain = entityById(state, w.captainId);
    if (!alive(captain)) {
      // The freighter is gone — shot down or broken up. The spill belongs to whoever is left.
      return settle(d, live, state, 'freight_lost');
    }
    // Raiders shot down without a declaration still count as defended freight.
    const raidersAlive = w.raiderIds.some((id) => alive(entityById(state, id)));
    if (!raidersAlive) return settle(d, live, state, 'defended');
    // The live-route read beside the event: a line already on a pod pays the same way.
    if (live.phase === 'stealing') {
      const tether = state.player && state.player.tether;
      if (tether && tether.active && w.podIds.includes(tether.targetId)) {
        return settle(d, live, state, 'stolen', tether.targetId);
      }
    }
    // Untouched at the window's end, the registry flew on: the spill sorts itself out.
    if (now >= live.deadlineAt) return settle(d, live, state, 'left');
  },
});

export default defineEncounter(trigger, {
  shape: {
    situation: 'convoy',
    place: trigger.zoneTypes,
    twist: 'logic',
    actor: 'faction_mts',
  },
  factionId: CAPTAIN_FACTION,
  context: 'civilian',
  title: 'CERES FREIGHT DISASTER',
  primaryLine: 'CERES FREIGHT DISASTER: an MTS freighter shed three pods braking for the seam. Her captain is holding over the spill, DMC tenders are working the pods back, and two Reach raiders are circling wide waiting for a gap. Guard the freight, take a pod, or fly on and leave them to it.',
  telegraph: 'A freighter holding over spilled pods, tenders working them, raiders circling wide. Calm until somebody touches the freight.',
  verbs: ['scan', 'latch', 'shoot', 'fly_on'],
  choices: [
    {
      id: 'defend_it', verb: 'sign',
      label: 'Defend the freight',
      text: 'Sign on as guard alongside the captain and the tenders until the raiders break off.',
      playerLine: 'Freighter — registry guarding the spill. Raiders, break off.',
    },
    {
      id: 'steal_it', verb: 'latch',
      label: 'Steal a spilled pod',
      text: 'Line on a spilled pod and take it before the tenders work it back.',
      playerLine: 'That pod is mine now. Manifest can argue with the registry.',
    },
    {
      id: 'leave_it', verb: 'fly_on',
      label: 'Leave them to it',
      text: 'Fly on. The captain, the tenders and the raiders sort the spill out without you.',
      playerLine: 'Not my freight. Fly on.',
    },
  ],
  timeoutChoice: 'leave_it',
  deadlineS: CERES_FREIGHT_DISASTER.windowS,
  receipts: {
    defended: 'DEFENDED — the raiders broke off, the tenders kept their pods, and the captain wired the guard fee.',
    stolen: 'STOLEN — a spilled pod is in your hold and paid for. The captain is raising a claim; the tenders will remember the line that took it.',
    left: 'LEFT — you flew on and left the spill to its three owners. Captain, tenders and raiders are still out there sorting it.',
    freight_lost: 'FREIGHT LOST — the freighter went down over her own spill. The tenders lost their captain; the raiders kept circling.',
  },
});
