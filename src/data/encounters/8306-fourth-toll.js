// 8306 — THE FOURTH TOLL. A drift toll gate astride the trade lane: a gate bar across the
// lane, two pylons drawing the corridor, a warden cutter holding the post, and a line of
// civilian haulers queued short of the bar. Nobody here fights anybody — the whole drama is
// the queue, the fee, and the shut gate:
//   * PAY: the toll is charged plainly (250 cr), the gate cue sounds at the bar and the bar
//     itself physically slides aside — then the lane is yours.
//   * WAIT: take your place in the line. The queue cycles on the lane's own clock whether
//     you act or not — each hauler ahead pays, crosses, and the line shuffles up. When the
//     ships ahead of you have cleared, the gate opens for a pilot who waited, free.
//   * REFUSE: pay nothing, cross nothing. The bar stays shut across the lane and you fly on.
// No combat system added; holding fire is the warden's standing order for the whole scene.
import { deepFreeze, defineEncounter } from './catalog.js';
import { ActivityKind, RulesOfEngagement, setEntityDoctrine } from '../../ai/doctrine.js';
import { isAlive } from '../../core/entityIndexRead.js';

export const encounterOrder = 8306;
export const trigger = deepFreeze({
  id: 'the_fourth_toll',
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

export const FOURTH_TOLL = Object.freeze({
  feeCr: 250,               // the plain number on the board
  windowS: 300,             // how long the gate holds the scene before it settles as left
  queueStepS: 18,           // the gate's own cycle: one queued ship pays and crosses per step
  queueCount: 3,            // haulers standing in line when the scene opens
  slotGapWu: 130,           // spacing between queue slots, front slot nearest the bar
  frontSlotWu: 150,         // the front queue slot sits this far short of the bar
  exitWu: 950,              // where a crossed hauler is headed when it clears the bar
  pylonSideWu: 86,          // pylons astride the lane draw the gate corridor
  barSegmentGapWu: 27,      // spacing along the lane across the bar (just beyond touching)
  barSegmentRadiusWu: 13,   // one toll-gate wreck body link; plates overlap, bodies do not
  pylonRadiusWu: 15,        // gate pylons are wreck bodies too, not lane beacons
  barTravelWu: 115,         // how far the bar slides aside when the gate opens — clear of the lane
  barOpenS: 2.5,            // full slide time for the bar
  repPaidMts: 1,            // the warden logs a clean payer
});

const WARDEN_FACTION = 'faction_mts';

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
  flyPassive(ent);
}

/** A hull with a destination: along the lane, through the gate, or up one queue slot. */
function transitTo(ent, live, now, anchor, reason) {
  setEntityDoctrine(ent, {
    activity: {
      kind: ActivityKind.TRANSIT,
      reason,
      anchor: { x: anchor.x, z: anchor.z },
      leashRadius: 4000,
      startedTick: tick60(now),
      encounterId: live.id,
    },
    roe: RulesOfEngagement.HOLD_FIRE,
  });
  flyPassive(ent);
}

/**
 * These hulls are passive (they never fight — hold_fire stands), but passive hulls are
 * skipped by the tactical helm unless they may maneuver, which is why a bare TRANSIT
 * doctrine left the queue frozen in place. Explicit passive navigation, the vignette
 * contract: the helm flies them, engagement authority still says no.
 */
function flyPassive(ent) {
  const ai = ent && ent.data && ent.data.ai;
  if (ai) ai.allowPassiveManeuver = true;
}

/** A hull whose story is settled keeps living in the world past the resolve sweep. */
function releaseShip(live, id) {
  const i = live.ids.indexOf(id);
  if (i >= 0) live.ids.splice(i, 1);
  if (live.roles && live.roles[id] !== undefined) delete live.roles[id];
}

/** A prop the encounter no longer owns: it stays in the sector instead of riding resolve's despawn stamp. */
function releaseProp(live, id) {
  if (Array.isArray(live.propIds)) {
    const i = live.propIds.indexOf(id);
    if (i >= 0) live.propIds.splice(i, 1);
  }
}

function label(ent, text) {
  if (!isAlive(ent)) return;
  ent.data = ent.data || {};
  ent.data.scanLabel = text;
}

function slotPos(w, index) {
  const back = FOURTH_TOLL.frontSlotWu + index * FOURTH_TOLL.slotGapWu;
  return {
    x: w.post.x - w.u.x * back + w.n.x * (w.slotJitter[index] || 0),
    z: w.post.z - w.u.z * back + w.n.z * (w.slotJitter[index] || 0),
  };
}

function alongOf(w, pos) {
  const dx = pos.x - w.post.x, dz = pos.z - w.post.z;
  return dx * w.u.x + dz * w.u.z;
}

/** Every wreck segment of the bar, with the lateral offset it parks at when shut. */
function gateSegments(state, w) {
  const segs = Array.isArray(w.gateSegments) ? w.gateSegments : [];
  return segs
    .map((seg) => ({ ent: entityById(state, seg.id), offset: seg.offset }))
    .filter((seg) => seg.ent);
}

function settle(d, live, state, outcome) {
  const w = live.data && live.data.fourthToll;
  if (!w || w.settled || live.phase === 'done') return;
  w.settled = true;
  const bar = entityById(state, w.gateId);
  const warden = entityById(state, w.wardenId);
  const cast = [...w.queueIds, ...w.crossingIds]
    .filter((id, i, all) => all.indexOf(id) === i)
    .map((id) => entityById(state, id))
    .filter(Boolean);

  if (outcome === 'paid') {
    d.rep(WARDEN_FACTION, FOURTH_TOLL.repPaidMts, 'the_fourth_toll_paid');
    label(bar, 'TOLL GATE — OPEN, LANE CLEAR');
    label(warden, 'GATE WARDEN — TOLL PAID, LANE OPEN');
    for (const ship of cast) label(ship, 'TOLL QUEUE — STILL WAITING AT THE SHUT GATE');
  } else if (outcome === 'waited_through') {
    label(bar, 'TOLL GATE — OPEN, LANE CLEAR');
    label(warden, 'GATE WARDEN — QUEUE WAITED THROUGH, LANE OPEN');
    for (const ship of cast) label(ship, 'TOLL QUEUE — STILL WAITING AT THE GATE');
  } else { // left — refused or untouched: the bar returns shut across the lane and stays there
    w.barProgress = 0;
    for (const seg of gateSegments(state, w)) {
      seg.ent.pos = {
        x: w.post.x + w.n.x * seg.offset,
        z: w.post.z + w.n.z * seg.offset,
      };
      label(seg.ent, seg.ent.id === w.gateId
        ? `TOLL GATE — SHUT, TOLL ${FOURTH_TOLL.feeCr} CR`
        : 'TOLL GATE BAR — SHUT');
    }
    // A hauler caught mid-crossing short of the bar holds there; one already through
    // keeps its transit and flies on. Either way the shut bar is the visible consequence.
    const crossing = w.crossingId != null ? entityById(state, w.crossingId) : null;
    if (crossing && isAlive(crossing) && alongOf(w, crossing.pos) < 0) {
      holdAt(crossing, live, d.now(), 'the_fourth_toll:gate_shut_hold');
    }
    label(warden, 'GATE WARDEN — GATE STAYS SHUT');
    for (const ship of cast) {
      const through = ship === crossing && alongOf(w, ship.pos) >= 0;
      label(ship, through ? 'TOLL QUEUE — PAID, THROUGH THE GATE' : 'TOLL QUEUE — GATE STAYS SHUT');
    }
  }

  // The gate is world furniture, not encounter dressing: bar segments and pylons leave
  // live.propIds on every outcome, so resolve's 45 s despawn sweep never erases the post
  // (paid open, waited open, or refused shut) from under the pilot who just read it.
  for (const seg of gateSegments(state, w)) {
    seg.ent.vel = { x: 0, z: 0 };
    releaseProp(live, seg.ent.id);
  }
  if (w.gateId != null) releaseProp(live, w.gateId);
  for (const id of w.pylonIds || []) {
    const pylon = entityById(state, id);
    if (pylon) pylon.vel = { x: 0, z: 0 };
    releaseProp(live, id);
  }

  if (isAlive(warden)) releaseShip(live, w.wardenId);
  for (const ship of cast) releaseShip(live, ship.id);
  return d.resolve(live, outcome, { speak: true });
}

/**
 * The gate opening is a world event, not a line of dialogue: the existing gate cue
 * (`travel.gate.approach` — its composed recipe bursts the gate VFX at this position and the
 * adapters map it to the positioned sfx_travel_gate_approach voice) fires at the bar, and the
 * bar prop itself slides aside in tick while the opening runs. For a paid crossing the plain
 * fee is charged here, at the moment the gate starts to open.
 */
function startGateOpen(d, live, state, w, outcome) {
  if (w.phase === 'opening' || w.settled) return;
  if (outcome === 'paid') d.charge(FOURTH_TOLL.feeCr, 'the_fourth_toll:paid');
  const bar = entityById(state, w.gateId);
  const pos = (isAlive(bar) && bar.pos) || w.post;
  const player = d.player();
  d.emit('presentation:cue', {
    id: 'travel.gate.approach',
    sourceEvent: `fourth_toll:gate_open:${outcome}`,
    sourceId: player ? player.id : null,
    targetId: w.gateId,
    position: { x: pos.x, z: pos.z },
    magnitude: 1,
  });
  w.phase = 'opening';
  w.openOutcome = outcome;
  w.openStartedAt = d.now();
  live.phase = 'opening';
  label(bar, 'TOLL GATE — OPENING, LANE CLEARING');
}

function spawnQueueShip(d, live, w, index, now) {
  const pos = slotPos(w, index);
  const ids = d.spawnShips(live, [{
    archetype: 'mule_trader', level: 2, role: 'queue', factionId: WARDEN_FACTION, team: 2,
    context: 'civilian', passive: true, pos, hullFrac: 0.9,
    scanLabel: 'TOLL QUEUE — WAITING AT THE GATE',
  }]);
  const ship = ids.length ? entityById(d.state, ids[0]) : null;
  if (ship) holdAt(ship, live, now, 'the_fourth_toll:queue_holding');
  return ship;
}

/**
 * One gate cycle: the front of the line has paid (in the fiction every queued hauler pays its
 * own toll) and crosses; the rest shuffle one slot up; while the pilot has not chosen, a fresh
 * hauler joins the back so the line never empties on its own. For a pilot who chose to wait,
 * the ships still queued ahead of them are the count — recomputed from the live line every
 * cycle, never decremented by hand, so a hauler already crossing (or lost) at the moment of
 * choosing can never strand the counter above zero. At zero queued ahead, their gate opens free.
 */
function advanceQueue(d, live, state, w, now) {
  w.queueIds = w.queueIds.filter((id) => isAlive(entityById(state, id)));
  const frontId = w.queueIds.shift();
  if (frontId != null) {
    const front = entityById(state, frontId);
    const exit = {
      x: w.post.x + w.u.x * FOURTH_TOLL.exitWu + w.n.x * (w.slotJitter[0] || 0),
      z: w.post.z + w.u.z * FOURTH_TOLL.exitWu + w.n.z * (w.slotJitter[0] || 0),
    };
    transitTo(front, live, now, exit, 'the_fourth_toll:queue_crossing');
    label(front, 'TOLL QUEUE — PAID, CROSSING THE GATE');
    w.crossingIds.push(frontId);
    w.crossingId = frontId;
    if (w.phase === 'waiting') {
      w.ahead = w.queueIds.length;
      if (w.ahead <= 0) {
        startGateOpen(d, live, state, w, 'waited_through');
        return;
      }
    }
  } else if (w.phase === 'waiting') {
    w.ahead = w.queueIds.length;
    if (w.ahead <= 0) {
      startGateOpen(d, live, state, w, 'waited_through');
      return;
    }
  }

  w.queueIds.forEach((id, i) => {
    const ship = entityById(state, id);
    if (!ship) return;
    transitTo(ship, live, now, slotPos(w, i), 'the_fourth_toll:queue_advancing');
  });

  if (w.phase === 'queued') {
    const replacement = spawnQueueShip(d, live, w, w.queueIds.length, now);
    if (replacement) w.queueIds.push(replacement.id);
  }
}

export const runtime = Object.freeze({
  fire(d, live, state) {
    const center = (live.plan && live.plan.zoneCenter) || live.anchor;
    if (!center || !Number.isFinite(center.x) || !Number.isFinite(center.z)) {
      return d.abort(live, 'no_zone_anchor');
    }
    const rng = d.stream(live, 'fourth_toll_layout');
    const now = d.now();

    // The lane axis is the bearing the pilot approached on (the read she saw), with a seeded
    // fallback — the same frame the liner toll run uses, so the queue reads down-lane.
    const player = d.player();
    let ux = center.x - (player && player.pos ? player.pos.x : center.x - 1);
    let uz = center.z - (player && player.pos ? player.pos.z : center.z);
    let ul = Math.hypot(ux, uz);
    if (!(ul > 1)) {
      const a = rng() * Math.PI * 2;
      ux = Math.cos(a); uz = Math.sin(a); ul = 1;
    }
    const u = { x: ux / ul, z: uz / ul };
    const n = { x: -u.z, z: u.x };

    live.data.fourthToll = {
      post: { x: center.x, z: center.z },
      u, n,
      slotJitter: [0, 1, 2, 3].map(() => (rng() - 0.5) * 24),
      gateId: null,
      gateSegments: [],
      pylonIds: [],
      wardenId: null,
      queueIds: [],
      crossingIds: [],
      crossingId: null,
      phase: 'queued',
      ahead: 0,
      barProgress: 0,
      barWasOpen: false,
      openOutcome: null,
      openStartedAt: null,
      nextCycleAt: now + FOURTH_TOLL.queueStepS,
      lastTickAt: now,
      settled: false,
    };
    const w = live.data.fourthToll;

    // The bar across the lane: a chain of toll-gate wreck bodies (type 'wreck', the authored
    // set-piece toll gate's own body) spanning pylon to pylon, spines turned across the lane.
    // The tick physically slides the whole chain aside; the centre segment carries the gate's
    // scan label and cue target. A default-type prop here would render as a lone lane beacon.
    const barRot = Math.atan2(n.z, n.x);
    for (const step of [-2, -1, 0, 1, 2]) {
      const offset = step * FOURTH_TOLL.barSegmentGapWu;
      const seg = d.spawnProp(live, {
        type: 'wreck',
        pos: {
          x: center.x + n.x * offset,
          z: center.z + n.z * offset,
        },
        radius: FOURTH_TOLL.barSegmentRadiusWu, mass: 1e6,
        scanLabel: offset === 0
          ? `TOLL GATE — SHUT, TOLL ${FOURTH_TOLL.feeCr} CR`
          : 'TOLL GATE BAR — SHUT',
        storyPropKind: 'fourth_toll_gate',
        tetherable: false,
      });
      if (!seg) return d.abort(live, 'no_gate');
      seg.rot = barRot;
      seg.data = seg.data || {};
      seg.data.fourthTollGate = true;
      w.gateSegments.push({ id: seg.id, offset });
      if (offset === 0) w.gateId = seg.id;
    }
    if (w.gateId == null) return d.abort(live, 'no_gate');

    // The pylons draw the corridor the bar closes: wreck bodies at either end of the chain.
    for (const side of [-1, 1]) {
      const pylon = d.spawnProp(live, {
        type: 'wreck',
        pos: {
          x: center.x + n.x * FOURTH_TOLL.pylonSideWu * side,
          z: center.z + n.z * FOURTH_TOLL.pylonSideWu * side,
        },
        radius: FOURTH_TOLL.pylonRadiusWu, mass: 1e6, tetherable: false,
        scanLabel: 'GATE PYLON — TOLL CORRIDOR',
        storyPropKind: 'fourth_toll_pylon',
      });
      if (!pylon) return d.abort(live, 'no_gate');
      pylon.rot = barRot;
      if (pylon.id != null) w.pylonIds.push(pylon.id);
    }

    // The warden: a cutter holding the post beside the bar, guns cold by standing order.
    const wardenIds = d.spawnShips(live, [{
      archetype: 'customs_cutter', level: 2, role: 'warden', factionId: WARDEN_FACTION, team: 2,
      context: 'civilian', passive: true,
      pos: {
        x: center.x + n.x * 190,
        z: center.z + n.z * 190,
      },
      hullFrac: 0.9,
      scanLabel: 'GATE WARDEN — HOLDING THE TOLL POST',
    }]);
    const warden = wardenIds.length ? entityById(state, wardenIds[0]) : null;
    if (!warden) return d.abort(live, 'no_cast');
    w.wardenId = warden.id;
    holdAt(warden, live, now, 'the_fourth_toll:warden_post');

    // The queue: haulers in line short of the bar, front slot nearest the gate.
    for (let i = 0; i < FOURTH_TOLL.queueCount; i++) {
      const ship = spawnQueueShip(d, live, w, i, now);
      if (ship) w.queueIds.push(ship.id);
    }
    if (w.queueIds.length < FOURTH_TOLL.queueCount) return d.abort(live, 'no_cast');

    live.deadlineAt = now + FOURTH_TOLL.windowS;
    live.phase = 'queued';
    live.approach = {
      signal: 'toll_gate_with_queue',
      contacts: 1 + w.queueIds.length,
      t: now,
    };
    live.vars = { ...(live.vars || {}), amount: FOURTH_TOLL.feeCr };
    d.say(live, 'alert',
      `FOURTH TOLL: a gate bar across the lane, a warden on the post, and ${FOURTH_TOLL.queueCount} haulers queued short of it. Pay ${FOURTH_TOLL.feeCr} cr and the bar slides aside. Wait in line and the queue works you through free, one ship at a time. Refuse, and the gate stays shut.`,
      null, { primary: true, literal: true });
    d.offerChoices(live, ['pay_toll', 'wait_in_queue', 'leave_it'], 'leave_it', live.deadlineAt);
  },

  choose(d, live, state, choiceId) {
    const w = live.data && live.data.fourthToll;
    if (!w || w.settled || live.phase === 'done') return;
    if (choiceId === 'pay_toll') {
      if (w.phase === 'waiting') return; // already in line — the wait rides out
      startGateOpen(d, live, state, w, 'paid');
      return;
    }
    if (choiceId === 'wait_in_queue') {
      if (w.phase !== 'queued') return;
      w.phase = 'waiting';
      // Only ships still queued count ahead of the waiter. A hauler already crossing was
      // shifted before the choice, so no later cycle will ever shift it again — counting it
      // here stranded the counter at one and the gate never opened (the soft-lock).
      w.ahead = w.queueIds.filter((id) => isAlive(entityById(state, id))).length;
      live.phase = 'waiting';
      d.say(live, 'bark',
        'In line behind the queued haulers. Every cycle one ship pays and crosses — yours is the free one at the end of it.',
        null, { literal: true });
      return;
    }
    if (choiceId === 'leave_it') {
      // Refusal is a real world cue at the bar, not just a line: the crossing is cancelled
      // through the existing travel recipe, and the bar never moves.
      const bar = entityById(state, w.gateId);
      const pos = (isAlive(bar) && bar.pos) || w.post;
      const player = d.player();
      d.emit('presentation:cue', {
        id: 'travel.cruise.cancelled',
        sourceEvent: 'fourth_toll:refused',
        sourceId: player ? player.id : null,
        targetId: w.gateId,
        position: { x: pos.x, z: pos.z },
        magnitude: 1,
      });
      return settle(d, live, state, 'left');
    }
  },

  tick(d, live, state, now) {
    const w = live.data && live.data.fourthToll;
    if (!w || w.settled || live.phase === 'done') return;
    const dt = Math.max(0, Math.min(1, now - (w.lastTickAt ?? now)));
    w.lastTickAt = now;

    // The gate crew is gone — shot down while the pilot watched. The toll post stands empty;
    // the scene settles with the bar shut and the line unwound.
    if (!isAlive(entityById(state, w.wardenId))) {
      return settle(d, live, state, 'left');
    }

    // Prune the dead out of the line; a crossing ship that is gone frees the bar.
    w.queueIds = w.queueIds.filter((id) => isAlive(entityById(state, id)));
    if (w.crossingId != null && !isAlive(entityById(state, w.crossingId))) {
      w.crossingIds = w.crossingIds.filter((id) => isAlive(entityById(state, id)));
      w.crossingId = null;
    }

    // The queue cycles on the lane's own clock, chosen or not.
    if ((w.phase === 'queued' || w.phase === 'waiting') && now >= w.nextCycleAt) {
      w.nextCycleAt = now + FOURTH_TOLL.queueStepS;
      advanceQueue(d, live, state, w, now);
      if (w.settled || live.phase === 'done') return;
    }

    // Ships that reached their slot hold there; the line reads as a line, not a drift.
    if (w.phase !== 'opening') {
      w.queueIds.forEach((id, i) => {
        const ship = entityById(state, id);
        if (!ship) return;
        const slot = slotPos(w, i);
        const activity = ship.data && ship.data.ai && ship.data.ai.activity;
        if (activity && activity.kind === ActivityKind.TRANSIT
          && Math.hypot(ship.pos.x - slot.x, ship.pos.z - slot.z) < 45) {
          holdAt(ship, live, now, 'the_fourth_toll:queue_holding');
        }
      });
    }

    // The bar: open for the pilot's opening, and while a paying hauler is crossing the line.
    const bar = entityById(state, w.gateId);
    let wantOpen = w.phase === 'opening';
    if (!wantOpen && w.crossingId != null) {
      const crossing = entityById(state, w.crossingId);
      if (crossing && isAlive(crossing) && alongOf(w, crossing.pos) <= 160) wantOpen = true;
      if (crossing && alongOf(w, crossing.pos) > 160) {
        w.crossingIds = w.crossingIds.filter((id) => id !== w.crossingId);
        w.crossingId = null;
      }
    }
    const step = dt / FOURTH_TOLL.barOpenS;
    w.barProgress = Math.max(0, Math.min(1,
      w.barProgress + (wantOpen ? step : -step)));
    const segments = gateSegments(state, w);
    if (segments.length) {
      for (const seg of segments) {
        const lateral = seg.offset + FOURTH_TOLL.barTravelWu * w.barProgress;
        seg.ent.pos = {
          x: w.post.x + w.n.x * lateral,
          z: w.post.z + w.n.z * lateral,
        };
      }
      const isOpen = w.barProgress >= 1;
      const isShut = w.barProgress <= 0;
      if ((isOpen && !w.barWasOpen) || (isShut && w.barWasOpen)) {
        if (w.phase !== 'opening') {
          for (const seg of segments) {
            label(seg.ent, seg.ent.id === w.gateId
              ? (isOpen ? 'TOLL GATE — OPEN, LANE CLEAR' : `TOLL GATE — SHUT, TOLL ${FOURTH_TOLL.feeCr} CR`)
              : (isOpen ? 'TOLL GATE BAR — OPEN' : 'TOLL GATE BAR — SHUT'));
          }
        } else if (isOpen) {
          label(bar, 'TOLL GATE — OPEN, LANE CLEAR');
        }
      }
      w.barWasOpen = isOpen;
    }

    // The pilot's opening completes when the bar is fully aside: then the lane is theirs.
    if (w.phase === 'opening' && w.barProgress >= 1) {
      return settle(d, live, state, w.openOutcome || 'left');
    }

    if (w.phase !== 'opening' && now >= live.deadlineAt) {
      return settle(d, live, state, 'left');
    }
  },
});

export default defineEncounter(trigger, {
  shape: {
    situation: 'toll',
    place: trigger.zoneTypes,
    twist: 'none',
    actor: 'faction_mts',
  },
  factionId: WARDEN_FACTION,
  context: 'civilian',
  title: 'THE FOURTH TOLL',
  primaryLine: `FOURTH TOLL: a gate bar across the lane, a warden on the post, and a queue of haulers short of it. Pay ${FOURTH_TOLL.feeCr} cr and the bar slides aside. Wait in line and the queue works you through free. Refuse, and the gate stays shut.`,
  telegraph: 'A toll bar across the lane with a queue of haulers waiting on it. The fee is a plain number; the wait is the other price.',
  verbs: ['hail', 'wait', 'fly_on'],
  choices: [
    {
      id: 'pay_toll', verb: 'pay', needs: 'credits',
      label: `Pay the toll — ${FOURTH_TOLL.feeCr} cr`,
      text: `Pay ${FOURTH_TOLL.feeCr} cr plain. The gate cue sounds at the bar and the bar slides aside.`,
      playerLine: 'Toll paid. Open the gate.',
    },
    {
      id: 'wait_in_queue', verb: 'wait',
      label: 'Wait in line',
      text: 'Take your place behind the queued haulers. Each cycle one ship pays and crosses; when the line ahead of you clears, the gate opens free.',
      playerLine: 'Holding in line. Patience pays here.',
    },
    {
      id: 'leave_it', verb: 'fly_on',
      label: 'Refuse — turn away',
      text: 'Pay nothing and cross nothing. The gate stays shut across the lane and you fly on.',
      playerLine: 'Not paying. The gate can stay shut.',
    },
  ],
  timeoutChoice: 'leave_it',
  deadlineS: FOURTH_TOLL.windowS,
  receipts: {
    paid: `PAID — ${FOURTH_TOLL.feeCr} cr charged, the bar slid aside, and the lane opened. The warden logs a clean payer.`,
    waited_through: 'WAITED THROUGH — the queue worked through ahead of you and the gate opened free. Patience was the toll.',
    left: 'GATE STAYS SHUT — you refused the toll or flew on without it. The bar never moved; the haulers keep their line.',
  },
});
