// 8302 — THE INSURANCE HULL. Refinery ground, off the sensor lane: a DMC hauler has drifted
// into the quiet spot and is putting herself down on purpose — beacon dead, cargo already
// offloaded beside her, charges finishing the job on a timer. The Meridian desk underwrites
// the manifest; a total loss pays the crew twice. She hails you the moment you are in earshot:
// "You see nothing, we owe you a favor."
//
// Three exits, no new combat system — the crime is witnessed through physical evidence only
// (the venting hull, the offloaded cargo pods, the dead beacon that marks the blind spot):
//   * REPORT: file her with the Meridian desk — her standing there rises, the crew's falls,
//     and she runs for open water.
//   * LET GO: say nothing and let the scuttle finish — the crew owes a registry that looked
//     away at the right moment.
//   * TOW IN: line on her hull and drag her out of the blind spot into the open before the
//     charges finish — the desk wires a tow fee, and a hull in the open is a claim nobody pays.
import { deepFreeze, defineEncounter } from './catalog.js';
import { ActivityKind, RulesOfEngagement, setEntityDoctrine } from '../../ai/doctrine.js';

export const encounterOrder = 8302;
export const trigger = deepFreeze({
  id: 'the_insurance_hull',
  tier: 'minor',
  deck: 'civilian',
  weight: 0.9,
  zoneTypes: ['refinery_approach'],
  script: 'selfRegistered',
  pressureCost: 10,
  cooldownS: 2400,
  proximity: true,
  gates: { sectorIds: ['sector_ceres_belt', 'sector_vesta_forge'] },
});

export const INSURANCE_HULL = Object.freeze({
  windowS: 240,             // the charges' finishing window — untouched, she scuttles at its end
  towClearWu: 420,          // out of the blind spot: this far from her scuttle point she is in the open
  towFeeCr: 450,            // the desk's wired fee for a hull saved in the open
  repLetGoDmc: 3,           // the crew remembers a registry that looked away
  repReportedMts: 4,        // the desk remembers who filed the fraud in time
  repReportedDmc: -3,       // the crew knows who filed it
  repTowedMts: 3,           // the desk remembers who saved the hull and the cargo
});

const CREW_FACTION = 'faction_dmc';
const DESK_FACTION = 'faction_mts';

function dist(a, b) {
  return Math.hypot(((a && a.x) || 0) - ((b && b.x) || 0), ((a && a.z) || 0) - ((b && b.z) || 0));
}

function tick60(now) { return Math.round(now * 60); }

function entityById(state, id) {
  if (id == null || !state || !state.entities) return null;
  return state.entities.get(id) || null;
}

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

/** A reported crew runs for open water on its own bearing. */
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

/** A hull whose story is settled keeps living in the world past the resolve sweep. */
function release(live, hullId) {
  const i = live.ids.indexOf(hullId);
  if (i >= 0) live.ids.splice(i, 1);
  if (live.roles && live.roles[hullId] !== undefined) delete live.roles[hullId];
}

function settle(d, live, state, outcome) {
  const w = live.data && live.data.insuranceHull;
  if (!w || w.settled || live.phase === 'done') return;
  w.settled = true;
  const hauler = entityById(state, w.haulerId);
  if (outcome === 'reported') {
    d.rep(DESK_FACTION, INSURANCE_HULL.repReportedMts, 'the_insurance_hull_reported');
    d.rep(CREW_FACTION, INSURANCE_HULL.repReportedDmc, 'the_insurance_hull_reported');
    if (hauler && hauler.alive !== false) {
      hauler.data = hauler.data || {};
      hauler.data.scanLabel = 'DMC HAULER — REPORTED TO THE DESK, RUNNING';
      boltAway(hauler, live, d.now(), (d.player() || {}).pos, 'the_insurance_hull:reported_fleeing');
      release(live, w.haulerId);
    }
  } else if (outcome === 'towed_in') {
    d.grant(INSURANCE_HULL.towFeeCr, 'the_insurance_hull:tow_fee');
    d.rep(DESK_FACTION, INSURANCE_HULL.repTowedMts, 'the_insurance_hull_towed_in');
    if (hauler && hauler.alive !== false) {
      hauler.data = hauler.data || {};
      hauler.data.scanLabel = 'DMC HAULER — TOWED INTO THE OPEN, CREW HELD FOR THE DESK';
      release(live, w.haulerId);
    }
  } else { // let_go — the charges finished the job with the registry standing by
    d.rep(CREW_FACTION, INSURANCE_HULL.repLetGoDmc, 'the_insurance_hull_let_go');
    if (hauler && hauler.alive !== false) {
      hauler.data = hauler.data || {};
      hauler.data.scanLabel = 'DMC HAULER — SCUTTLING IN THE BLIND SPOT, CREW AWAY';
      release(live, w.haulerId);
    }
  }
  return d.resolve(live, outcome, { speak: true });
}

export const runtime = Object.freeze({
  fire(d, live, state) {
    const center = (live.plan && live.plan.zoneCenter) || live.anchor;
    if (!center || !Number.isFinite(center.x) || !Number.isFinite(center.z)) {
      return d.abort(live, 'no_zone_anchor');
    }
    const rng = d.stream(live, 'insurance_hull_layout');
    const now = d.now();

    // The hauler: a crewed hull hove-to in the quiet spot, venting on purpose, beacon dead.
    const ids = d.spawnShips(live, [{
      archetype: 'mule_trader', level: 3, role: 'hauler', factionId: CREW_FACTION, team: 2,
      context: 'civilian', passive: true, pos: { x: center.x, z: center.z }, hullFrac: 0.9,
      scanLabel: 'DMC HAULER — VENTING, BEACON DEAD, CREW ABOARD',
    }]);
    const hauler = d.entsOf(live, 'hauler')[0];
    if (!hauler) return d.abort(live, 'no_cast');
    holdAt(hauler, live, now, 'the_insurance_hull:holding_in_blind_spot');

    // The evidence, physical: the cargo is already off her back and adrift beside the hull,
    // and the dead nav beacon marks the edge of the sensor blind spot she chose.
    const cargoPodIds = [];
    const cargoSpec = [
      { commodityId: 'cmdty_consumer_goods', amount: 4 },
      { commodityId: 'cmdty_salvage_electronics', amount: 2 },
    ];
    for (const spec of cargoSpec) {
      const a = rng() * Math.PI * 2;
      const off = 60 + rng() * 70;
      const pod = d.spawnCargoPod(live, {
        commodityId: spec.commodityId,
        amount: spec.amount,
        pos: { x: center.x + Math.cos(a) * off, z: center.z + Math.sin(a) * off },
        vel: { x: (rng() - 0.5) * 8, z: (rng() - 0.5) * 8 },
        ownerId: hauler.id,
      });
      if (pod && pod.id != null) cargoPodIds.push(pod.id);
    }
    const beaconA = rng() * Math.PI * 2;
    const beacon = d.spawnProp(live, {
      pos: { x: center.x + Math.cos(beaconA) * 180, z: center.z + Math.sin(beaconA) * 180 },
      radius: 6, tetherable: false,
      scanLabel: 'DEAD NAV BEACON — THE QUIET SPOT',
      storyPropKind: 'insurance_hull_beacon',
    });

    live.data.insuranceHull = {
      haulerId: hauler.id,
      cargoPodIds,
      beaconId: beacon ? beacon.id : null,
      sceneCenter: { x: center.x, z: center.z },
      firedAt: now,
      scuttleAt: now + INSURANCE_HULL.windowS,
      towedPlan: false,
      latchedOnce: false,
      settled: false,
    };
    live.deadlineAt = now + INSURANCE_HULL.windowS;
    live.phase = 'witness';
    live.approach = { signal: 'hauler_venting_in_blind_spot', contacts: ids.length, t: now };
    d.say(live, 'alert',
      'DMC HAULER, venting in the refinery blind spot, beacon dead and her cargo already adrift beside her: "Registry — you see nothing, we owe you a favor. We are putting her down for the Meridian payout: hull valued, cargo lost." Report her to the desk, let her scuttle, or line on and tow her out into the open before the charges finish.',
      null, { primary: true, literal: true });
    d.offerChoices(live, ['report_it', 'let_it_go', 'tow_it_in'], 'let_it_go', live.deadlineAt);
  },

  choose(d, live, state, choiceId) {
    const w = live.data && live.data.insuranceHull;
    if (!w || w.settled || live.phase === 'done') return;
    if (choiceId === 'report_it') return settle(d, live, state, 'reported');
    if (choiceId === 'let_it_go') return settle(d, live, state, 'let_go');
    if (choiceId === 'tow_it_in') {
      // Declaring the tow does not settle it: the hull has to physically leave the blind spot.
      w.towedPlan = true;
      live.phase = 'towing';
      d.say(live, 'bark',
        'Line on her hull and drag her clear of the blind spot — into the open, where the desk can see her.',
        null, { literal: true });
    }
  },

  event(d, live, state, name, payload) {
    const w = live.data && live.data.insuranceHull;
    if (!w || w.settled || live.phase === 'done' || name !== 'tetherAttached') return;
    if (!payload || payload.targetId !== w.haulerId) return;
    const player = d.player();
    if (!player || (payload.actorId !== player.id && payload.byPlayer !== true)) return;
    // A line on a crewed hull stops the scuttle work: she stops thrusting against the rope.
    const hauler = entityById(state, w.haulerId);
    if (hauler && hauler.alive !== false) {
      hauler.data = hauler.data || {};
      hauler.data.intent = { moveX: 0, moveZ: 0, fire: false };
    }
    if (!w.latchedOnce) {
      w.latchedOnce = true;
      w.towedPlan = true;
      if (live.phase === 'witness') live.phase = 'towing';
      d.say(live, 'bark',
        'The line reads on her — haul her out of the blind spot, into the open.',
        null, { literal: true });
    }
  },

  tick(d, live, state, now) {
    const w = live.data && live.data.insuranceHull;
    if (!w || w.settled || live.phase === 'done') return;
    const hauler = entityById(state, w.haulerId);
    if (!hauler || hauler.alive === false) {
      // The hull is gone — shot down, broken up, or finished early. The scuttle is a fact
      // either way; nothing else on the field changes hands.
      release(live, w.haulerId);
      return settle(d, live, state, 'let_go');
    }
    // Towed in: a line has been on her and she is physically out of the blind spot.
    if (w.latchedOnce && dist(hauler.pos, w.sceneCenter) >= INSURANCE_HULL.towClearWu) {
      return settle(d, live, state, 'towed_in');
    }
    // Untouched at the window's end, the charges finish: the registry stood by.
    if (now >= w.scuttleAt) return settle(d, live, state, 'let_go');
  },
});

export default defineEncounter(trigger, {
  shape: {
    situation: 'claim',
    place: trigger.zoneTypes,
    twist: 'logic',
    actor: 'faction_dmc',
  },
  factionId: CREW_FACTION,
  context: 'civilian',
  title: 'THE INSURANCE HULL',
  primaryLine: 'DMC HAULER, venting in the refinery blind spot, beacon dead and her cargo already adrift beside her: "Registry — you see nothing, we owe you a favor. We are putting her down for the Meridian payout: hull valued, cargo lost." Report her to the desk, let her scuttle, or line on and tow her out into the open before the charges finish.',
  telegraph: 'A hauler venting in a sensor blind spot, cargo already off her back. The payout is the cargo\'s alibi.',
  verbs: ['scan', 'latch', 'tow', 'fly_on'],
  choices: [
    {
      id: 'report_it', verb: 'sign',
      label: 'Report her to the Meridian desk',
      text: 'File the fraud with the desk while the charges are still finishing — the claim dies before it pays.',
      playerLine: 'Desk — she is putting herself down for the payout. File it.',
    },
    {
      id: 'let_it_go', verb: 'fly_on',
      label: 'Let her scuttle — say nothing',
      text: 'Stand by and say nothing. The crew owes a registry that looked away.',
      playerLine: 'You see nothing. We owe you.',
    },
    {
      id: 'tow_it_in', verb: 'latch',
      label: 'Tow her out into the open',
      text: 'Line on her hull and drag her clear of the blind spot before the charges finish.',
      playerLine: 'Line on. Drag her out of the blind spot.',
    },
  ],
  timeoutChoice: 'let_it_go',
  deadlineS: INSURANCE_HULL.windowS,
  receipts: {
    reported: 'REPORTED — the Meridian desk voids the claim before the charges finish the job. The crew runs; the desk remembers the registry that filed it.',
    let_go: 'LET GO — she puts herself down in the blind spot and the payout clears. The crew saw nothing from you, and owes you for it.',
    towed_in: 'TOWED IN — you dragged her out of the blind spot into the open before the charges finished. 450 cr wired; the claim is dead.',
  },
});
