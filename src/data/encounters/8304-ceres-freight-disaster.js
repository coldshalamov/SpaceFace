// 8304 — CERES FREIGHT DISASTER. Calm until you touch it: hard-braking around a Ceres seam,
// an MTS freighter has shed three pods across the lane. Her captain is holding station over
// the spill trying to keep the manifest whole; two DMC yard tenders are working the pods back;
// two Reach raiders are making for the spill, waiting for the tenders to look away. Three
// parties, three wants, one pile of freight — and every want is worked on the bodies:
//   * DEFEND: sign on as guard — the raiders turn in hot on you, and the captain wires the
//     guard fee only when they are destroyed or driven off. No outcome, no fee.
//   * STEAL: put your line on a spilled pod and haul it clear of the spill — attaching alone
//     pays nothing; attach-and-release changes nothing. Once the pod is out, the captain and
//     the tenders lose freight they will remember losing.
//   * LEAVE: fly on. The tenders keep recovering pods and the raiders keep cutting pods loose
//     while the window runs; the scene settles when their work is done (or the window ends).
import { deepFreeze, defineEncounter } from './catalog.js';
import { ActivityKind, RulesOfEngagement, setEntityDoctrine } from '../../ai/doctrine.js';
import { isAlive } from '../../core/entityIndexRead.js';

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
  haulClearWu: 420,         // a latched pod this far from the spill centre has been hauled clear
  grabWu: 90,               // a tender/raider this close to a loose pod has worked it loose
  defendFeeCr: 400,         // the captain's wired guard fee — paid on the outcome, never on the choice
  stealPayCr: 650,          // what a hauled-clear pod is worth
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
  if (!isAlive(ent)) return;
  ent.data = ent.data || {};
  ent.data.scanLabel = text;
}

function dist(a, b) {
  return Math.hypot(((a && a.x) || 0) - ((b && b.x) || 0), ((a && a.z) || 0) - ((b && b.z) || 0));
}

/** Run at a spilled pod: TRANSIT naming the pod body (the doctrine freight-recovery shape). */
function transitToPod(ent, live, now, pod, reason) {
  setEntityDoctrine(ent, {
    activity: {
      kind: ActivityKind.TRANSIT,
      reason,
      anchor: { x: pod.pos.x, z: pod.pos.z },
      leashRadius: 2600,
      preferredRange: 45,
      startedTick: tick60(now),
      targetId: pod.id,
      encounterId: live.id,
    },
    roe: RulesOfEngagement.HOLD_FIRE,
  });
}

/** The raiders' answer to a signed-on guard: weapons-free on the registry hull. */
function goHotOnPlayer(ent, live, now, reason, playerId) {
  setEntityDoctrine(ent, {
    activity: {
      kind: ActivityKind.ATTACK_RUN,
      reason,
      anchor: { x: ent.pos.x, z: ent.pos.z },
      leashRadius: 2400,
      preferredRange: 180,
      startedTick: tick60(now),
      targetId: playerId == null ? null : playerId,
      encounterId: live.id,
    },
    roe: RulesOfEngagement.WEAPONS_FREE,
  });
  const ai = ent.data && ent.data.ai;
  if (ai) ai.passive = false;
}

function podRecord(w, podId) {
  return (w.pods || []).find((rec) => rec.podId === podId) || null;
}

function spilledPod(state, w, podId) {
  const rec = podRecord(w, podId);
  if (!rec || rec.fate) return null;
  if (podId === w.playerLatchedPodId) return null;
  const pod = entityById(state, podId);
  return isAlive(pod) ? pod : null;
}

/** Nearest pod still adrift in the spill (not worked, not on the player's line). */
function nearestSpilledPod(state, w, fromPos) {
  let best = null;
  let bestD = Infinity;
  for (const rec of w.pods || []) {
    const pod = spilledPod(state, w, rec.podId);
    if (!pod) continue;
    const dd = dist(fromPos, pod.pos);
    if (dd < bestD) { bestD = dd; best = pod; }
  }
  return best;
}

/**
 * Keep a worker/raider on its job: run at its assigned pod (re-issue only when the mark
 * changes or the pod has drifted away from the issued anchor), else take the nearest loose
 * pod, else head for the captain. Returns the pod being worked, or null.
 */
function assignToPod(d, live, state, w, ent, assignments, reason) {
  const now = d.now();
  let pod = assignments[ent.id] != null ? spilledPod(state, w, assignments[ent.id]) : null;
  if (!pod) pod = nearestSpilledPod(state, w, ent.pos);
  assignments[ent.id] = pod ? pod.id : null;
  if (!pod) {
    const captain = entityById(state, w.captainId);
    const home = isAlive(captain) ? captain.pos : w.sceneCenter;
    setEntityDoctrine(ent, {
      activity: {
        kind: ActivityKind.TRANSIT, reason,
        anchor: { x: home.x, z: home.z }, leashRadius: 2600,
        startedTick: tick60(now), encounterId: live.id,
      },
      roe: RulesOfEngagement.HOLD_FIRE,
    });
    return null;
  }
  const activity = ent.data && ent.data.ai && ent.data.ai.activity;
  const stale = !activity || activity.targetId !== pod.id
    || !activity.anchor || dist(activity.anchor, pod.pos) > 90;
  if (stale) transitToPod(ent, live, now, pod, reason);
  return pod;
}

/** A worked pod goes into the carrier's hold and off the field — the body really leaves. */
function securePod(pod, carrier, fate) {
  const pool = (pod.data && pod.data.salvagePool) || {};
  const cargo = carrier.data.cargo || (carrier.data.cargo = { items: {} });
  cargo.items = cargo.items || {};
  for (const [commodityId, qty] of Object.entries(pool)) {
    cargo.items[commodityId] = (Math.floor(Number(cargo.items[commodityId]) || 0)) + (Math.floor(Number(qty) || 0));
  }
  if (pod.data) pod.data.salvagePool = {};
  pod.alive = false;
  return fate;
}

/**
 * The spill's own work loop, every tick: tenders run at pods and winch them aboard; raiders
 * run at pods and cut them loose, then withdraw laden. A pod on the player's line is out of
 * both loops until the player lets it go.
 */
function workTheSpill(d, live, state, w) {
  for (const id of w.workerIds) {
    const worker = entityById(state, id);
    if (!isAlive(worker)) continue;
    const pod = assignToPod(d, live, state, w, worker, w.tenderPod, 'the_ceres_freight_disaster:workers_recovering');
    if (!pod || dist(worker.pos, pod.pos) > CERES_FREIGHT_DISASTER.grabWu) continue;
    const rec = podRecord(w, pod.id);
    rec.fate = securePod(pod, worker, 'recovered');
    label(worker, 'DMC TENDER — POD SECURED ABOARD');
    d.say(live, 'bark', 'DMC TENDER: pod secured aboard — manifest coming back together.', null, { literal: true });
    assignToPod(d, live, state, w, worker, w.tenderPod, 'the_ceres_freight_disaster:workers_recovering');
  }
  if (w.defending) return; // signed-on guard: the raiders are after the player, not the pods
  for (const id of w.raiderIds) {
    if (w.raiderDrivenOff[id] || w.raiderDeparted[id]) continue;
    const raider = entityById(state, id);
    if (!isAlive(raider)) continue;
    const pod = assignToPod(d, live, state, w, raider, w.raiderPod, 'the_ceres_freight_disaster:raiders_sorting_the_spill');
    if (!pod || dist(raider.pos, pod.pos) > CERES_FREIGHT_DISASTER.grabWu) continue;
    const rec = podRecord(w, pod.id);
    rec.fate = securePod(pod, raider, 'raider_taken');
    w.raiderDeparted[id] = true;
    label(raider, 'REACH RAIDER — AWAY WITH A SPILLED POD');
    boltAway(raider, live, d.now(), (d.player() || {}).pos, 'the_ceres_freight_disaster:raider_laden');
    d.say(live, 'bark', 'REACH RAIDER: a pod cut loose and aboard — they are withdrawing with the freight.', null, { literal: true });
  }
}

/** Released hulls keep real finishing jobs: tenders/raiders run at what is left of the spill. */
function finishAssignments(d, live, state, w) {
  for (const id of w.workerIds) {
    const worker = entityById(state, id);
    if (isAlive(worker)) assignToPod(d, live, state, w, worker, w.tenderPod, 'the_ceres_freight_disaster:workers_recovering');
  }
  for (const id of w.raiderIds) {
    if (w.raiderDrivenOff[id] || w.raiderDeparted[id]) continue;
    const raider = entityById(state, id);
    if (!isAlive(raider)) continue;
    if (!assignToPod(d, live, state, w, raider, w.raiderPod, 'the_ceres_freight_disaster:raiders_sorting_the_spill')) {
      boltAway(raider, live, d.now(), (d.player() || {}).pos, 'the_ceres_freight_disaster:raiders_dry');
    }
  }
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
    // Reached only on a real outcome (every raider destroyed or driven off): the survivors
    // are already breaking away; captain and tenders stay on the spill, tenders still working.
    for (const raider of raiders) {
      if (!isAlive(raider)) continue;
      if (!w.raiderDrivenOff[raider.id]) {
        label(raider, 'REACH RAIDER — SEEN OFF THE SPILL, BREAKING AWAY');
        boltAway(raider, live, d.now(), awayFrom, 'the_ceres_freight_disaster:raiders_seen_off');
      }
      release(live, raider.id);
    }
    label(captain, 'MTS FREIGHTER — GUARDED, RAIDERS SEEN OFF');
    for (const worker of workers) label(worker, 'DMC TENDER — RECOVERING THE PODS');
    finishAssignments(d, live, state, w);
    release(live, w.captainId);
    for (const worker of workers) if (isAlive(worker)) release(live, worker.id);
  } else if (outcome === 'stolen') {
    d.grant(CERES_FREIGHT_DISASTER.stealPayCr, 'the_ceres_freight_disaster:pod_taken');
    d.rep(CAPTAIN_FACTION, CERES_FREIGHT_DISASTER.repStolenMts, 'the_ceres_freight_disaster_stolen');
    d.rep(WORKER_FACTION, CERES_FREIGHT_DISASTER.repStolenDmc, 'the_ceres_freight_disaster_stolen');
    d.rep(RAIDER_FACTION, CERES_FREIGHT_DISASTER.repStolenReach, 'the_ceres_freight_disaster_stolen');
    const pod = entityById(state, podId);
    const stolenRec = podRecord(w, podId);
    if (stolenRec) stolenRec.fate = 'stolen';
    label(pod, 'SPILLED POD — HAULED CLEAR OF THE SPILL ON THE REGISTRY LINE');
    // The captain breaks station in disgust; the tenders run at what is left of the spill;
    // the raiders lose the prize they made for and withdraw.
    if (isAlive(captain)) {
      label(captain, 'MTS FREIGHTER — A POD GONE, CAPTAIN RAISING THE CLAIM');
      boltAway(captain, live, d.now(), awayFrom, 'the_ceres_freight_disaster:captain_claiming');
      release(live, w.captainId);
    }
    for (const worker of workers) {
      if (!isAlive(worker)) continue;
      label(worker, 'DMC TENDER — POD TAKEN UNDER THEIR NOSES');
    }
    finishAssignments(d, live, state, w);
    for (const worker of workers) if (isAlive(worker)) release(live, worker.id);
    for (const raider of raiders) {
      if (!isAlive(raider)) continue;
      label(raider, 'REACH RAIDER — THE PRIZE WENT TO THE REGISTRY');
      boltAway(raider, live, d.now(), awayFrom, 'the_ceres_freight_disaster:raiders_beaten_to_it');
      release(live, raider.id);
    }
  } else if (outcome === 'freight_lost') {
    d.rep(CAPTAIN_FACTION, CERES_FREIGHT_DISASTER.repLostMts, 'the_ceres_freight_disaster_lost');
    d.rep(WORKER_FACTION, CERES_FREIGHT_DISASTER.repLostDmc, 'the_ceres_freight_disaster_lost');
    for (const worker of workers) label(worker, 'DMC TENDER — FREIGHTER DOWN, PODS ADRIFT');
    for (const raider of raiders) label(raider, 'REACH RAIDER — WORKING THE WRECKAGE');
    finishAssignments(d, live, state, w);
    for (const worker of workers) if (isAlive(worker)) release(live, worker.id);
    for (const raider of raiders) if (isAlive(raider)) release(live, raider.id);
  } else if (outcome === 'overrun') {
    // Signed on as guard, window closed with raiders still on the spill: no fee is wired.
    d.rep(CAPTAIN_FACTION, CERES_FREIGHT_DISASTER.repLostMts, 'the_ceres_freight_disaster_overrun');
    d.rep(WORKER_FACTION, CERES_FREIGHT_DISASTER.repLostDmc, 'the_ceres_freight_disaster_overrun');
    label(captain, 'MTS FREIGHTER — GUARD WINDOW CLOSED, RAIDERS STILL ON THE SPILL');
    for (const worker of workers) label(worker, 'DMC TENDER — STILL RECOVERING THE PODS');
    for (const raider of raiders) label(raider, 'REACH RAIDER — STILL ON THE PODS');
    finishAssignments(d, live, state, w);
    release(live, w.captainId);
    for (const worker of workers) if (isAlive(worker)) release(live, worker.id);
    for (const raider of raiders) if (isAlive(raider)) release(live, raider.id);
  } else { // left — the parties worked the spill without the registry; jobs persist past resolve
    label(captain, 'MTS FREIGHTER — LEFT TO SORT THE SPILL');
    for (const worker of workers) label(worker, 'DMC TENDER — STILL RECOVERING THE PODS');
    for (const raider of raiders) label(raider, 'REACH RAIDER — STILL WORKING THE PODS');
    finishAssignments(d, live, state, w);
    release(live, w.captainId);
    for (const worker of workers) if (isAlive(worker)) release(live, worker.id);
    for (const raider of raiders) if (isAlive(raider)) release(live, raider.id);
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
    const pods = [];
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
        pods.push({ podId: pod.id, commodityId: spec.commodityId, amount: spec.amount, fate: null });
        pod.data = pod.data || {};
        pod.data.scanLabel = 'SPILLED FREIGHT POD — MANIFESTED TO THE MTS FREIGHTER';
      }
    }

    // The workers: two DMC tenders, each starting just outside its own pod and running at it.
    const podBodies = podIds.map((id) => entityById(state, id)).filter(Boolean);
    const workerSpecs = [0, 1].map((i) => {
      const pod = podBodies[i] || podBodies[0];
      const dx = pod ? pod.pos.x - center.x : 1;
      const dz = pod ? pod.pos.z - center.z : 0;
      const len = Math.hypot(dx, dz) || 1;
      return {
        archetype: 'mule_trader', level: 2, role: 'worker', factionId: WORKER_FACTION, team: 2,
        context: 'civilian', passive: true,
        pos: pod
          ? { x: pod.pos.x + (dx / len) * 140, z: pod.pos.z + (dz / len) * 140 }
          : { x: center.x + 150 + i * 50, z: center.z },
        hullFrac: 0.9,
        scanLabel: 'DMC TENDER — WORKING THE SPILLED PODS',
      };
    });
    d.spawnShips(live, workerSpecs);
    const workers = d.entsOf(live, 'worker');

    // The raiders: two Reach hulls making for the spill from wide, holding fire until
    // somebody touches the freight — then they sort the pods themselves.
    const raiderAngle = rng() * Math.PI * 2;
    const raiderSpecs = [0, 1].map((i) => {
      const a = raiderAngle + i * 0.7;
      const off = 300 + i * 60;
      return {
        archetype: 'wasp_swarmer', level: 2, role: 'raider', factionId: RAIDER_FACTION,
        context: 'encounter',
        pos: { x: center.x + Math.cos(a) * off, z: center.z + Math.sin(a) * off },
        scanLabel: 'REACH RAIDERS — MAKING FOR THE SPILL',
      };
    });
    d.spawnShips(live, raiderSpecs);
    const raiders = d.entsOf(live, 'raider');

    if (!workers.length || !raiders.length || !podIds.length) return d.abort(live, 'no_cast');

    live.data.ceresFreightDisaster = {
      captainId: captain.id,
      workerIds: workers.map((s) => s.id),
      raiderIds: raiders.map((s) => s.id),
      podIds,
      pods,
      tenderPod: {},
      raiderPod: {},
      playerLatchedPodId: null,
      defending: false,
      raiderDrivenOff: {},
      raiderDeparted: {},
      sceneCenter: { x: center.x, z: center.z },
      firedAt: now,
      settled: false,
    };
    const w = live.data.ceresFreightDisaster;
    workers.forEach((worker, i) => {
      if (podBodies[i]) w.tenderPod[worker.id] = podBodies[i].id;
      assignToPod(d, live, state, w, worker, w.tenderPod, 'the_ceres_freight_disaster:workers_recovering');
    });
    for (const raider of raiders) {
      assignToPod(d, live, state, w, raider, w.raiderPod, 'the_ceres_freight_disaster:raiders_sorting_the_spill');
    }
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
    if (choiceId === 'defend_it') {
      // Signing on as guard settles and pays nothing: the raiders turn in hot on the
      // registry, and the fee is wired only when they are destroyed or driven off.
      if (w.defending) return;
      w.defending = true;
      live.phase = 'defending';
      const player = d.player();
      for (const id of w.raiderIds) {
        const raider = entityById(state, id);
        if (!isAlive(raider) || w.raiderDrivenOff[id] || w.raiderDeparted[id]) continue;
        label(raider, 'REACH RAIDER — IN HOT ON THE GUARD');
        goHotOnPlayer(raider, live, d.now(), 'the_ceres_freight_disaster:raiders_in_hot', player && player.id);
      }
      d.say(live, 'bark',
        'Registry guarding the spill — raiders coming in hot. Destroy them or drive them off and the captain wires the guard fee.',
        null, { literal: true });
      return;
    }
    if (choiceId === 'leave_it') {
      // Flying on does not freeze the scene: tenders and raiders work the spill to its
      // end (the tick settles 'left' once every pod has a fate, or at the window's end).
      // A signed-on guard who walks away is no longer guarding: the raiders go back to
      // the pods and no fee can be earned.
      if (live.phase === 'leaving') return;
      w.defending = false;
      live.phase = 'leaving';
      d.say(live, 'bark',
        'Registry flying on — captain, tenders and raiders, the spill is yours to sort.',
        null, { literal: true });
      return;
    }
    if (choiceId === 'steal_it') {
      // Declaring the theft does not settle it: a pod has to be hauled clear on your line.
      if (!w.defending) live.phase = 'stealing';
      d.say(live, 'bark',
        'Rope on a spilled pod and haul it clear of the spill — attaching alone pays nothing.',
        null, { literal: true });
    }
  },

  event(d, live, state, name, payload) {
    const w = live.data && live.data.ceresFreightDisaster;
    if (!w || w.settled || live.phase === 'done') return;
    const player = d.player();
    if (name === 'tetherAttached') {
      if (!payload || !w.podIds.includes(payload.targetId)) return;
      if (!player || (payload.actorId !== player.id && payload.byPlayer !== true)) return;
      // A line on a spilled pod only starts the theft: pay and penalty wait until tick
      // sees the pod body hauled clear of the spill. Attach-and-release changes nothing.
      w.playerLatchedPodId = payload.targetId;
      if (!w.defending) live.phase = 'stealing';
      if (w.haulBarkedFor !== payload.targetId) {
        w.haulBarkedFor = payload.targetId;
        d.say(live, 'bark',
          'The line reads on her — haul the pod clear of the spill, out past the tenders.',
          null, { literal: true });
      }
      return;
    }
    if (name === 'tetherBroken') {
      if (payload && payload.targetId === w.playerLatchedPodId
        && (!player || payload.actorId === player.id || payload.byPlayer === true)) {
        // Released inside the spill: nothing happened. Released already hauled clear:
        // the theft was physically complete before the line parted — settle it now.
        const pod = entityById(state, payload.targetId);
        if (isAlive(pod) && dist(pod.pos, w.sceneCenter) >= CERES_FREIGHT_DISASTER.haulClearWu) {
          return settle(d, live, state, 'stolen', payload.targetId);
        }
        w.playerLatchedPodId = null;
      }
      return;
    }
    if (name === 'playerHitSquad') {
      // Raiders who came for freight do not duel: a player hit drives the hull off the
      // spill for good. Driven off (like destroyed) is a real defend outcome.
      if (!payload || payload.targetId == null || !w.raiderIds.includes(payload.targetId)) return;
      if (player && payload.attackerId != null && payload.attackerId !== player.id) return;
      if (!(Number(payload.applied ?? payload.amount ?? 1) > 0)) return;
      const raider = entityById(state, payload.targetId);
      if (!isAlive(raider) || w.raiderDrivenOff[raider.id] || w.raiderDeparted[raider.id]) return;
      w.raiderDrivenOff[raider.id] = true;
      label(raider, 'REACH RAIDER — SEEN OFF THE SPILL, BREAKING AWAY');
      boltAway(raider, live, d.now(), (player || {}).pos, 'the_ceres_freight_disaster:raiders_seen_off');
      d.say(live, 'bark', 'Raider breaking off the spill — driven off the freight.', null, { literal: true });
    }
  },

  tick(d, live, state, now) {
    const w = live.data && live.data.ceresFreightDisaster;
    if (!w || w.settled || live.phase === 'done') return;
    const captain = entityById(state, w.captainId);
    if (!isAlive(captain)) {
      // The freighter is gone — shot down or broken up. The spill belongs to whoever is left.
      return settle(d, live, state, 'freight_lost');
    }
    // The parties work the pods throughout: tenders secure them, raiders cut them loose.
    workTheSpill(d, live, state, w);
    // The live-route read beside the event: a line already on a pod starts the haul.
    if (w.playerLatchedPodId == null) {
      const tether = state.player && state.player.tether;
      if (tether && tether.active && w.podIds.includes(tether.targetId)) {
        w.playerLatchedPodId = tether.targetId;
      }
    }
    // STOLEN only when the pod body is physically clear of the spill on the player's line.
    if (w.playerLatchedPodId != null) {
      const pod = entityById(state, w.playerLatchedPodId);
      if (isAlive(pod) && dist(pod.pos, w.sceneCenter) >= CERES_FREIGHT_DISASTER.haulClearWu) {
        return settle(d, live, state, 'stolen', w.playerLatchedPodId);
      }
    }
    // DEFENDED only on a real outcome: every raider destroyed or driven off the spill.
    const raiderGone = (id) => !isAlive(entityById(state, id)) || !!w.raiderDrivenOff[id];
    if (w.raiderIds.every(raiderGone)) {
      const anyDown = w.raiderIds.some((id) => !isAlive(entityById(state, id)));
      const anyDriven = w.raiderIds.some((id) => !!w.raiderDrivenOff[id]);
      if (w.defending || anyDown || anyDriven) return settle(d, live, state, 'defended');
    }
    // LEFT settles when the parties have finished the spill without the registry —
    // by the player's leave, or by simply working it out inside the window.
    if ((live.phase === 'leaving' || live.phase === 'witness')
      && (w.pods || []).every((rec) => rec.fate)) {
      return settle(d, live, state, 'left');
    }
    // At the window's end: a guard still fighting raiders has not earned the fee.
    if (now >= live.deadlineAt) {
      return settle(d, live, state, w.defending ? 'overrun' : 'left');
    }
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
      text: 'Sign on as guard: the raiders turn in on you, and the fee pays only when they are destroyed or driven off.',
      playerLine: 'Freighter — registry guarding the spill. Raiders, break off.',
    },
    {
      id: 'steal_it', verb: 'latch',
      label: 'Steal a spilled pod',
      text: 'Rope on a spilled pod and haul it clear of the spill before the tenders work it back.',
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
    defended: 'DEFENDED — the raiders were destroyed or driven off the spill, the tenders kept their pods, and the captain wired the guard fee.',
    stolen: 'STOLEN — a spilled pod hauled clear of the spill on your line, paid for. The captain is raising a claim; the tenders will remember the line that took it.',
    left: 'LEFT — you flew on and left the spill to its three owners. Captain, tenders and raiders are still out there sorting it.',
    freight_lost: 'FREIGHT LOST — the freighter went down over her own spill. The tenders lost their captain; the raiders kept working the wreckage.',
    overrun: 'OVERRUN — the guard window closed with raiders still on the spill. No guard fee is wired; the captain and tenders lost freight under your guns.',
  },
});
