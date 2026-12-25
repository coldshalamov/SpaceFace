// 8303 — THE BLACKOUT COURIER. The trade lane goes dark around the zone centre — the lane
// beacons die with the cruise power — and a courier is running the wide bend for the far
// exit with a receipt aboard. She flees on her own route the moment the scene opens, and
// when the registry closes on her she kills her own lamps and runs darker still. There is
// no menu answer here; the catch is made of bodies:
//   * WIDE LINE: stay close behind her along the wide bend with your velocity matched to
//     hers, held for a couple of seconds — a sustained matched-speed tail cuts her thrust.
//   * SHORTCUT: cut the gap between the rocks astride the straight lane and station
//     yourself, slow, at the merge where the wide bend rejoins the lane. She drives into
//     the block and cuts thrust.
// Caught either way, she drifts: line on her through the real tether and tow her body back
// to the receipt beacon at the lane's near end. The pay is wired once, on the delivered
// body — never on the catch, never on the latch alone. Reach the far exit, or run the
// window out, and she is gone into the dark.
//
// The dark itself is a lasting presentation state, not a cue burst: the encounter asks
// the sector rig for a light level on the existing `swarm:arenaLights` seam (the swarm
// Lights Out owner, render/sectorDimmer.js) when the lane dies and again, deeper, when
// she kills her lamps, and asks level 1 back from `retire` on every terminal path. The
// one-shot cues still burst at the moments the power dies, but the lane stays dark
// between them for the whole window.
//
// The catch and the pay need a real chase: she must first flee untethered for a minimum
// distance from her spawn before any latch counts as a catch, delivery only pays while
// the player's line is CURRENTLY on her at the beacon, and while she is caught or in tow
// the deadline rolls forward instead of resolving her as escaped.
import { deepFreeze, defineEncounter } from './catalog.js';
import { ActivityKind, RulesOfEngagement, setEntityDoctrine } from '../../ai/doctrine.js';
import { getCombatKernel } from '../../combat/kernel.js';
import { SWARM_LIGHTS_OUT_INTENSITY, SWARM_LIGHTS_OUT_RAMP_S } from '../swarmTwists.js';
import { isAlive } from '../../core/entityIndexRead.js';

export const encounterOrder = 8303;
export const trigger = deepFreeze({
  id: 'the_blackout_courier',
  tier: 'minor',
  deck: 'civilian',
  weight: 0.9,
  zoneTypes: ['trade_lane'],
  script: 'selfRegistered',
  pressureCost: 8,
  cooldownS: 2400,
  proximity: true,
  gates: { sectorIds: ['sector_helios_prime', 'sector_tethys_junction'] },
});

export const BLACKOUT_COURIER = Object.freeze({
  windowS: 420,              // the blackout window; past it the scene settles as escaped
  startBackWu: 520,          // the courier starts this far short of the zone centre
  wideBendAlongWu: -80,      // the wide bend swings out here along the lane axis
  wideBendSideWu: 430,       // ...and this far to the side, clear of the rock pair
  mergeWu: 480,              // where the wide bend rejoins the straight lane (the shortcut wait)
  exitWu: 2400,              // the far exit she is running for
  waypointReachWu: 170,      // close enough to a route waypoint to take the next leg
  exitReachWu: 240,          // close enough to the exit waypoint to be gone
  fleeNoticeWu: 650,         // the registry this close is noticed: her lamps go out
  catchWu: 240,              // matched-speed tailing distance on the wide line
  matchSpeedWuS: 60,         // relative speed that still counts as matched
  matchHoldS: 1.2,           // matched tailing held this long cuts her thrust
  interceptWu: 190,          // station distance at the merge that counts as cut off
  rendezvousHoldSpeedWuS: 90, // the shortcut wait is a station, not a fly-through
  towReturnWu: 280,          // the receipt beacon's delivery radius
  minFleeWu: 400,            // untethered flee distance before any latch can count as a catch
  laneDarkLevel: SWARM_LIGHTS_OUT_INTENSITY, // sector-rig light level while the lane is dark
  lampsOutLevel: 0.12,       // deeper still while she runs dark after spotting the registry
  darkFadeS: SWARM_LIGHTS_OUT_RAMP_S, // seconds the rig takes to cross to a new level
  payCr: 520,                // wired once, on the delivered courier
  repDeliveredMts: 4,        // the desk remembers the registry that brought its receipt back
  repDeliveredDmc: -2,       // the yard syndicate lost the runner it hired
  repEscapedMts: -1,         // the desk remembers the receipt that never arrived
});

const DESK_FACTION = 'faction_mts';
const RUNNER_FACTION = 'faction_dmc';

function entityById(state, id) {
  if (id == null || !state || !state.entities) return null;
  return state.entities.get(id) || null;
}

function label(ent, text) {
  if (!isAlive(ent)) return;
  ent.data = ent.data || {};
  ent.data.scanLabel = text;
}

function dist(a, b) {
  return Math.hypot(((a && a.x) || 0) - ((b && b.x) || 0), ((a && a.z) || 0) - ((b && b.z) || 0));
}

function speedOf(ent) {
  const v = (ent && ent.vel) || { x: 0, z: 0 };
  return Math.hypot(Number(v.x) || 0, Number(v.z) || 0);
}

function tick60(now) { return Math.round(now * 60); }

/**
 * Bank the courier's untethered flee distance from her spawn. Only distance covered while
 * she is neither caught nor on the player's line counts — a hull dragged away on a rope
 * has not fled, and a latch made at the spawn (the receipt beacon stands there) must not
 * be able to pay for a chase that never happened.
 */
function noteFlee(w, courier, onLine) {
  if (!w || !courier || onLine || w.caught) return w.maxFleeWu || 0;
  const fled = dist(courier.pos, w.startPoint);
  if (fled > (w.maxFleeWu || 0)) w.maxFleeWu = fled;
  return w.maxFleeWu;
}

function hasFled(w) {
  return !!w && (w.maxFleeWu || 0) >= BLACKOUT_COURIER.minFleeWu;
}

/**
 * Is the player's line on the courier RIGHT NOW? The combat kernel's attachment roster is
 * the authority (an active player-owned attachment naming her); the tether mirror is the
 * fallback for a boot without the kernel, the same event-plus-live-read pairing the
 * freight disaster and countersign use. A latch banked earlier never counts here.
 */
function courierOnPlayerLine(d, state, w) {
  if (!w || w.courierId == null || !state) return false;
  try {
    const kernel = getCombatKernel({ state, bus: d && d.bus });
    const attachments = kernel && kernel.attachments;
    if (attachments && typeof attachments.listForEntity === 'function') {
      const rows = attachments.listForEntity(w.courierId) || [];
      return rows.some((a) => a && a.state === 'active' && a.ownerId === state.playerId);
    }
  } catch { /* fall through to the mirror read */ }
  const tether = state.player && state.player.tether;
  return !!(tether && tether.active && tether.targetId === w.courierId);
}

/** Ask the sector rig (render/sectorDimmer, via `swarm:arenaLights`) for a light level. */
function setLaneLights(d, w, level, reason) {
  if (!w) return;
  w.lightsLevel = level;
  d.emit('swarm:arenaLights', {
    level,
    fadeS: BLACKOUT_COURIER.darkFadeS,
    reason,
    shape: 'the_blackout_courier',
  });
}

/**
 * The courier's route leg: a real transit at the leg's marker body — the waypoint is a
 * physical lane marker on the field, named as the transit target the way the freight
 * disaster's tenders run at their pods, so her helm flies at a body, not a bare point.
 */
function transitToWaypoint(ent, live, now, leg, reason) {
  const pos = leg.pos || leg;
  setEntityDoctrine(ent, {
    activity: {
      kind: ActivityKind.TRANSIT,
      reason: reason || leg.reason,
      anchor: { x: pos.x, z: pos.z },
      leashRadius: 5200,
      preferredRange: 50,
      startedTick: tick60(now),
      targetId: leg.targetId != null ? leg.targetId : null,
      encounterId: live.id,
    },
    roe: RulesOfEngagement.HOLD_FIRE,
  });
}

/** A hull on a tow line has no helm of its own: activity released, thrust zeroed. */
function releaseHelm(ent) {
  if (!isAlive(ent)) return;
  ent.data = ent.data || {};
  if (ent.data.ai) {
    ent.data.ai.activity = null;
    ent.data.ai.allowPassiveManeuver = false;
  }
  ent.data.intent = { moveX: 0, moveZ: 0, fire: false };
}

/** A hull whose story is settled keeps living in the world past the resolve sweep. */
function releaseShip(live, id) {
  const i = live.ids.indexOf(id);
  if (i >= 0) live.ids.splice(i, 1);
  if (live.roles && live.roles[id] !== undefined) delete live.roles[id];
}

/** A prop the encounter no longer owns: it stays in the sector instead of riding resolve's despawn stamp. */
function releaseProp(live, id) {
  if (id == null || !Array.isArray(live.propIds)) return;
  const i = live.propIds.indexOf(id);
  if (i >= 0) live.propIds.splice(i, 1);
}

function settle(d, live, state, outcome) {
  const w = live.data && live.data.blackoutCourier;
  if (!w || w.settled || live.phase === 'done') return;
  w.settled = true;
  const courier = entityById(state, w.courierId);

  if (outcome === 'delivered') {
    d.grant(BLACKOUT_COURIER.payCr, 'the_blackout_courier:receipt');
    d.rep(DESK_FACTION, BLACKOUT_COURIER.repDeliveredMts, 'the_blackout_courier_delivered');
    d.rep(RUNNER_FACTION, BLACKOUT_COURIER.repDeliveredDmc, 'the_blackout_courier_delivered');
    label(courier, 'COURIER — DELIVERED AT THE RECEIPT BEACON');
    if (isAlive(courier)) releaseShip(live, w.courierId);
    releaseProp(live, w.receiptBeaconId);
  } else if (outcome === 'escaped') {
    d.rep(DESK_FACTION, BLACKOUT_COURIER.repEscapedMts, 'the_blackout_courier_escaped');
    if (isAlive(courier)) {
      // Gone into the dark: she keeps her exit transit past the resolve, lamps out.
      label(courier, 'COURIER — GONE DARK OUT OF THE BLACKOUT');
      transitToWaypoint(courier, live, d.now(),
        { pos: w.farAnchor, targetId: w.exitMarkerId }, 'the_blackout_courier:escaped_for_exit');
      releaseShip(live, w.courierId);
    }
  } else { // courier_lost — the runner broke up under the chase; no receipt comes back
    d.rep(DESK_FACTION, BLACKOUT_COURIER.repEscapedMts, 'the_blackout_courier_lost');
    releaseShip(live, w.courierId);
  }
  return d.resolve(live, outcome, { speak: true });
}

/**
 * The catch, made of bodies: her thrust is cut in the world — intent zeroed, holding
 * doctrine on the spot she was caught — and the doctrine-break cue bursts at her hull
 * through the existing presentation recipe. Until a line is on her she only drifts.
 */
function catchCourier(d, live, state, w, route, now) {
  if (w.caught || w.settled) return false;
  // No chase, no catch: a latch (or a tail) inside the first metres of her run counts
  // for nothing — she has to have actually fled before her thrust can be cut.
  if (!hasFled(w)) return false;
  w.caught = true;
  w.caughtRoute = route;
  w.caughtAt = now;
  w.matchedS = 0;
  live.phase = 'caught';
  const courier = entityById(state, w.courierId);
  const player = d.player();
  if (isAlive(courier)) {
    courier.data = courier.data || {};
    courier.data.intent = { moveX: 0, moveZ: 0, fire: false };
    setEntityDoctrine(courier, {
      activity: {
        kind: ActivityKind.LOITER,
        reason: `the_blackout_courier:caught_${route}`,
        anchor: { x: courier.pos.x, z: courier.pos.z },
        leashRadius: 160,
        startedTick: tick60(now),
        encounterId: live.id,
      },
      roe: RulesOfEngagement.HOLD_FIRE,
    });
    label(courier, route === 'shortcut'
      ? 'COURIER — CUT OFF AT THE SHORTCUT MERGE, DRIFTING'
      : 'COURIER — CAUGHT ON THE WIDE LINE, DRIFTING');
    d.emit('presentation:cue', {
      id: 'combat.doctrine.break',
      sourceEvent: `blackout_courier:caught:${route}`,
      sourceId: player ? player.id : null,
      targetId: w.courierId,
      position: { x: courier.pos.x, z: courier.pos.z },
      magnitude: 1,
    });
  }
  d.say(live, 'bark',
    route === 'shortcut'
      ? 'Cut off at the merge — she cuts thrust and drifts. Line on her and tow her back to the receipt beacon at the near end of the lane.'
      : 'Matched speed held — she cuts thrust and drifts. Line on her and tow her back to the receipt beacon at the near end of the lane.',
    null, { literal: true });
  return true;
}

/** Which catch a point-blank latch on the still-fleeing courier amounts to, read off the bodies. */
function latchRoute(w, player, courier) {
  if (player && courier
    && dist(player.pos, w.mergePoint) <= BLACKOUT_COURIER.interceptWu
    && speedOf(player) <= BLACKOUT_COURIER.rendezvousHoldSpeedWuS) {
    return 'shortcut';
  }
  return 'wide_line';
}

export const runtime = Object.freeze({
  fire(d, live, state) {
    const center = (live.plan && live.plan.zoneCenter) || live.anchor;
    if (!center || !Number.isFinite(center.x) || !Number.isFinite(center.z)) {
      return d.abort(live, 'no_zone_anchor');
    }
    const now = d.now();

    // The lane axis is the bearing the pilot approached on (the read she saw), with a
    // seeded fallback — the same frame the toll run uses, so the run reads down-lane.
    const player = d.player();
    let ux = center.x - (player && player.pos ? player.pos.x : center.x - 1);
    let uz = center.z - (player && player.pos ? player.pos.z : center.z);
    let ul = Math.hypot(ux, uz);
    if (!(ul > 1)) { ux = 1; uz = 0; ul = 1; }
    const u = { x: ux / ul, z: uz / ul };
    const n = { x: -u.z, z: u.x };
    const at = (along, side) => ({
      x: center.x + u.x * along + n.x * side,
      z: center.z + u.z * along + n.z * side,
    });

    const start = at(-BLACKOUT_COURIER.startBackWu, 0);
    const wideBend = at(BLACKOUT_COURIER.wideBendAlongWu, BLACKOUT_COURIER.wideBendSideWu);
    const mergePoint = at(BLACKOUT_COURIER.mergeWu, 0);
    const exitPoint = at(BLACKOUT_COURIER.exitWu, 0);

    live.data.blackoutCourier = {
      courierId: null,
      route: [],
      wpIndex: 0,
      bendMarkerId: null,
      mergeMarkerId: null,
      exitMarkerId: null,
      startPoint: start,
      mergePoint,
      exitPoint,
      farAnchor: at(BLACKOUT_COURIER.exitWu + 2600, 0),
      receiptBeaconId: null,
      laneBeaconIds: [],
      rockIds: [],
      dark: false,
      darkAt: null,
      lightsLevel: null,
      caught: false,
      caughtRoute: null,
      caughtAt: null,
      matchedS: 0,
      maxFleeWu: 0,
      towing: false,
      towSaid: false,
      earlyLatchSaid: false,
      lastTickAt: now,
      firedAt: now,
      settled: false,
    };
    const w = live.data.blackoutCourier;

    // The rocks astride the straight lane: a pair with a gap between them is the shortcut
    // mouth; the third closes the far side of the pair so the gap reads as a cut-through.
    for (const [along, side, radius] of [[0, 210, 85], [0, -210, 85], [300, 250, 70]]) {
      const rock = d.spawnProp(live, {
        type: 'asteroid',
        pos: at(along, side),
        radius,
        scanLabel: 'LANE ROCKS — THE GAP BETWEEN THEM IS THE SHORTCUT',
        storyPropKind: 'blackout_courier_rocks',
      });
      if (rock && rock.id != null) w.rockIds.push(rock.id);
    }

    // The receipt beacon at the near end: where a caught courier has to be towed back to.
    const receiptBeacon = d.spawnProp(live, {
      pos: { x: start.x, z: start.z },
      radius: 8, tetherable: false,
      scanLabel: 'RECEIPT BEACON — BRING THE COURIER BACK HERE',
      storyPropKind: 'blackout_courier_receipt_beacon',
    });
    if (receiptBeacon) w.receiptBeaconId = receiptBeacon.id;

    // The lane beacons astride the merge: lit when the scene opens, dark with the blackout.
    for (const side of [-1, 1]) {
      const beacon = d.spawnProp(live, {
        pos: at(BLACKOUT_COURIER.mergeWu, side * 260),
        radius: 7, tetherable: false,
        scanLabel: 'LANE BEACON — LIT OVER THE MERGE',
        storyPropKind: 'blackout_courier_lane_beacon',
      });
      if (beacon && beacon.id != null) w.laneBeaconIds.push(beacon.id);
    }

    // The route markers: physical bodies at each leg of her line, so her transit flies
    // at a hull she can see — the wide bend, the merge, and the far exit. They are
    // lights, not walls: near-zero mass, so a hull that overshoots a leg boundary and
    // bumps the marker she was aimed at is nudged, not killed by a 1e6-mass beacon.
    const markerAt = (pos, scanLabel, kind) => {
      const marker = d.spawnProp(live, {
        pos: { x: pos.x, z: pos.z },
        radius: 7, tetherable: false, mass: 2,
        scanLabel,
        storyPropKind: kind,
      });
      return marker && marker.id != null ? marker.id : null;
    };
    w.bendMarkerId = markerAt(wideBend, 'WIDE BEND MARKER — THE COURIER\'S LINE', 'blackout_courier_bend_marker');
    w.mergeMarkerId = markerAt(mergePoint, 'MERGE MARKER — WHERE THE WIDE LINE REJOINS', 'blackout_courier_merge_marker');
    w.exitMarkerId = markerAt(exitPoint, 'FAR EXIT MARKER — END OF THE DARK LANE', 'blackout_courier_exit_marker');
    w.route = [
      { pos: wideBend, targetId: w.bendMarkerId, reason: 'the_blackout_courier:fleeing_wide_line' },
      { pos: mergePoint, targetId: w.mergeMarkerId, reason: 'the_blackout_courier:fleeing_to_merge' },
      { pos: exitPoint, targetId: w.exitMarkerId, reason: 'the_blackout_courier:fleeing_for_exit' },
    ];

    // The courier: lamps lit while the lane still has power, running the wide bend.
    const ids = d.spawnShips(live, [{
      archetype: 'wasp_swarmer', level: 2, role: 'courier', factionId: RUNNER_FACTION, team: 2,
      context: 'civilian', passive: true, pos: { x: start.x, z: start.z }, hullFrac: 0.9,
      scanLabel: 'COURIER — LAMPS LIT, RUNNING THE WIDE BEND',
    }]);
    const courier = ids.length ? entityById(state, ids[0]) : null;
    if (!courier) return d.abort(live, 'no_cast');
    w.courierId = courier.id;
    // A passive hull only maneuvers when the helm is explicitly allowed to it (the
    // candle-relighting / press-camp pattern): without this the maneuver port skips
    // her and the fleeing route is a label on a drifting ship.
    if (courier.data && courier.data.ai) courier.data.ai.allowPassiveManeuver = true;
    transitToWaypoint(courier, live, now, w.route[0]);

    // The blackout itself is a world event, not a line: the cruise-interrupted cue bursts
    // over the merge where the lane power dies, the lane beacons go dark in the world, and
    // the sector rig itself dims on the existing Lights Out seam — a lasting level the
    // dimmer holds until this encounter retires and asks full light back.
    const playerEnt = d.player();
    d.emit('presentation:cue', {
      id: 'travel.cruise.interrupted',
      sourceEvent: 'blackout_courier:blackout',
      sourceId: playerEnt ? playerEnt.id : null,
      targetId: w.laneBeaconIds[0] != null ? w.laneBeaconIds[0] : w.receiptBeaconId,
      position: { x: mergePoint.x, z: mergePoint.z },
      magnitude: 1,
    });
    setLaneLights(d, w, BLACKOUT_COURIER.laneDarkLevel, 'blackout_courier:blackout');
    for (const id of w.laneBeaconIds) label(entityById(state, id), 'LANE BEACON — DARK IN THE BLACKOUT');

    live.deadlineAt = now + BLACKOUT_COURIER.windowS;
    live.phase = 'chase';
    live.approach = { signal: 'courier_running_the_dark_lane', contacts: ids.length, t: now };
    d.say(live, 'alert',
      'BLACKOUT COURIER: the lane just went dark and a courier is running the wide bend for the far exit with a receipt aboard. Match her speed behind her on the wide line — or cut through the gap between the lane rocks and wait slow at the merge to cut her off. Catch her, line on, and tow her back to the receipt beacon for the pay.',
      null, { primary: true, literal: true });
  },

  event(d, live, state, name, payload) {
    const w = live.data && live.data.blackoutCourier;
    if (!w || w.settled || live.phase === 'done') return;
    if (name === 'tetherBroken') {
      if (!payload || payload.targetId !== w.courierId) return;
      const player = d.player();
      if (!player || (payload.actorId !== player.id && payload.ownerId !== player.id && payload.byPlayer !== true)) return;
      w.towing = false;
      if (live.phase === 'towing') live.phase = 'caught';
      return;
    }
    if (name !== 'tetherAttached') return;
    if (!payload || payload.targetId !== w.courierId) return;
    const player = d.player();
    if (!player || (payload.actorId !== player.id && payload.byPlayer !== true)) return;
    const courier = entityById(state, w.courierId);
    // Her flee distance at the instant of the latch, banked before the line counts as a tow.
    noteFlee(w, courier, false);
    if (!w.caught && !hasFled(w)) {
      // A latch before she has run is just a rope on a fleeing ship: no catch, no tow
      // credit, and the pay still needs the real chase, a real catch, and her body
      // delivered on the line.
      if (!w.earlyLatchSaid) {
        w.earlyLatchSaid = true;
        d.say(live, 'bark',
          'Line on her, but she has not run yet — there is no receipt for a courier who never fled. Cut her loose and let her run, then catch her for real.',
          null, { literal: true });
      }
      return;
    }
    if (!w.caught) catchCourier(d, live, state, w, latchRoute(w, player, courier), d.now());
    if (!w.caught) return;
    releaseHelm(courier);
    w.towing = true;
    live.phase = 'towing';
    if (!w.towSaid) {
      w.towSaid = true;
      d.say(live, 'bark',
        'The line reads on her — tow her back to the receipt beacon at the near end of the lane.',
        null, { literal: true });
    }
  },

  // Every terminal path (resolve and abort alike) retires through here: the lane gets
  // its light back exactly once, however the encounter ended.
  retire(d, live) {
    const w = live.data && live.data.blackoutCourier;
    if (!w || w.lightsLevel == null || w.lightsLevel === 1) return;
    setLaneLights(d, w, 1, 'blackout_courier:lights_restore');
  },

  tick(d, live, state, now) {
    const w = live.data && live.data.blackoutCourier;
    if (!w || w.settled || live.phase === 'done') return;
    const dt = Math.max(0, Math.min(0.5, now - (w.lastTickAt ?? now)));
    w.lastTickAt = now;

    const courier = entityById(state, w.courierId);
    if (!isAlive(courier)) return settle(d, live, state, 'courier_lost');
    const player = d.player();

    // The chase, banked tick by tick: flee distance only accrues untethered and uncaught.
    const onLine = courierOnPlayerLine(d, state, w);
    noteFlee(w, courier, onLine);

    // The live-route read beside the event: a line already on her starts (or continues)
    // the tow — but only a courier who has really fled can be caught by it.
    if (onLine && player && !w.caught && hasFled(w)) {
      catchCourier(d, live, state, w, latchRoute(w, player, courier), now);
    }
    if (w.caught) {
      // On the line she is deadweight: keep her helm released while the tow runs.
      if (onLine) {
        releaseHelm(courier);
        if (!w.towing) {
          w.towing = true;
          live.phase = 'towing';
          if (!w.towSaid) {
            w.towSaid = true;
            d.say(live, 'bark',
              'The line reads on her — tow her back to the receipt beacon at the near end of the lane.',
              null, { literal: true });
          }
        }
        // Delivered: her body at the beacon WHILE the line is on her. A released
        // tether pays nothing, however she got there and whenever she was latched.
        if (dist(courier.pos, w.startPoint) <= BLACKOUT_COURIER.towReturnWu) {
          return settle(d, live, state, 'delivered');
        }
      } else {
        w.towing = false;
        if (live.phase === 'towing') live.phase = 'caught';
      }
    }

    if (!w.caught) {
      // The route: take each leg as the courier body reaches it, keeping her transit
      // pointed at the waypoint ahead — she really flies the wide bend to the exit.
      const leg = w.route[w.wpIndex];
      const reachWu = w.wpIndex >= w.route.length - 1
        ? BLACKOUT_COURIER.exitReachWu : BLACKOUT_COURIER.waypointReachWu;
      if (leg && dist(courier.pos, leg.pos) <= reachWu) {
        if (w.wpIndex >= w.route.length - 1) return settle(d, live, state, 'escaped');
        w.wpIndex += 1;
        transitToWaypoint(courier, live, now, w.route[w.wpIndex]);
      } else if (leg) {
        const activity = courier.data && courier.data.ai && courier.data.ai.activity;
        const stale = !activity || activity.kind !== ActivityKind.TRANSIT
          || activity.targetId !== leg.targetId
          || !activity.anchor || dist(activity.anchor, leg.pos) > 90;
        if (stale) transitToWaypoint(courier, live, now, leg);
      }

      // Noticed: the registry this close and she kills her lamps — the existing
      // subsystem-disabled cue bursts at her hull as the lights go out in the world,
      // the sector rig dims deeper on the same lasting seam, and from here she runs
      // dark. The deficit is distance only; the cue fires once.
      if (!w.dark && player && dist(player.pos, courier.pos) <= BLACKOUT_COURIER.fleeNoticeWu) {
        w.dark = true;
        w.darkAt = now;
        label(courier, 'COURIER — DARK, RUNNING FOR THE EXIT');
        setLaneLights(d, w, BLACKOUT_COURIER.lampsOutLevel, 'blackout_courier:lights_out');
        d.emit('presentation:cue', {
          id: 'subsystem.disabled',
          sourceEvent: 'blackout_courier:lights_out',
          sourceId: player.id,
          targetId: w.courierId,
          position: { x: courier.pos.x, z: courier.pos.z },
          magnitude: 1,
        });
        d.say(live, 'bark',
          'She saw you — courier lamps just went out. She is running dark for the exit now.',
          null, { literal: true });
      }

      if (player) {
        // Wide line: close behind her at matched velocity, held — the sustained tail.
        const relSpeed = Math.hypot(
          ((player.vel && player.vel.x) || 0) - ((courier.vel && courier.vel.x) || 0),
          ((player.vel && player.vel.z) || 0) - ((courier.vel && courier.vel.z) || 0),
        );
        const matched = dist(player.pos, courier.pos) <= BLACKOUT_COURIER.catchWu
          && relSpeed <= BLACKOUT_COURIER.matchSpeedWuS
          && hasFled(w);
        w.matchedS = matched ? w.matchedS + dt : 0;
        if (w.matchedS >= BLACKOUT_COURIER.matchHoldS) {
          catchCourier(d, live, state, w, 'wide_line', now);
        } else if (hasFled(w) && w.wpIndex >= 1
          && dist(player.pos, w.mergePoint) <= BLACKOUT_COURIER.interceptWu
          && dist(courier.pos, w.mergePoint) <= BLACKOUT_COURIER.interceptWu
          && speedOf(player) <= BLACKOUT_COURIER.rendezvousHoldSpeedWuS) {
          // Shortcut: stationed slow at the merge, she drives into the block.
          catchCourier(d, live, state, w, 'shortcut', now);
        }
      }
    }

    // The deadline only spends an uncaught courier. While she is caught or on the line
    // the window rolls forward to the delivery instead of resolving her as escaped
    // under the pilot's tow rope.
    if (now >= live.deadlineAt) {
      if (w.caught || onLine) {
        live.deadlineAt = now + BLACKOUT_COURIER.windowS;
      } else {
        return settle(d, live, state, 'escaped');
      }
    }
  },
});

export default defineEncounter(trigger, {
  shape: {
    situation: 'hunt',
    place: trigger.zoneTypes,
    twist: 'none',
    actor: 'faction_mts',
  },
  factionId: DESK_FACTION,
  context: 'civilian',
  title: 'THE BLACKOUT COURIER',
  primaryLine: 'BLACKOUT COURIER: the lane just went dark and a courier is running the wide bend for the far exit with a receipt aboard. Match her speed behind her on the wide line — or cut through the gap between the lane rocks and wait slow at the merge to cut her off. Catch her, line on, and tow her back to the receipt beacon for the pay.',
  telegraph: 'A courier running a dark lane: follow the wide bend at matched speed, or cut the gap and be waiting at the merge.',
  bark: null,
  verbs: ['fly', 'latch', 'tow'],
  deadlineS: BLACKOUT_COURIER.windowS,
  receipts: {
    delivered: `DELIVERED — the courier is back at the receipt beacon, receipt aboard and paid once. ${BLACKOUT_COURIER.payCr} cr wired by the desk.`,
    escaped: 'ESCAPED — she reached the far exit or the blackout window closed first. The receipt went dark with her.',
    courier_lost: 'COURIER LOST — the runner broke up under the chase. No receipt comes back from a wreck.',
  },
});
