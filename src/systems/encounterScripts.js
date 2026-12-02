// src/systems/encounterScripts.js — per-shape PHASE SCRIPTS for the campaign director.
//
// Each script runs one encounter shape through its life: telegraph → offer/approach → conflict or
// resolution → outcome → receipt. Scripts never touch other systems' owned state — every
// consequence goes through the director's intent helpers (economy:chargeCredits / grantCredits,
// faction:repDelta, contraband:bribe, patrol:proximity → economy.runScan, sectorsim:impulse,
// economy:applyTradePressure, mission/comms hooks). Scripts receive `d` (the director facade,
// see encounterDirector.js) and the `live` encounter record; they may only write live.* fields and
// the ai/data fields of entities THIS encounter spawned.
//
// Determinism: no Math.random, no wall clock. All rolls come from d.stream(live, label) — a
// mulberry32 stream keyed on (world seed, encounterId, label). Timers key off state.simTime.
//
// Hostility levers (verified against the live tree — do not "improve"):
//   * ai.passive=true  → invisible to tactical AI rostering (aiPorts.js:254) AND non-hostile both
//     ways (aiPorts.js:797, scanner.js:275). This is the sanctioned "menace that holds fire" state.
//   * flipping passive→false with spawnContext 'encounter'/'bounty_hunter' makes the squad live.
//   * lawful patrols (ai.lawful) NEVER attack a clean player — the isPlayerWanted gate is the
//     architecture; scripts must never bypass it.
//   * passive ships are unrostered, so the director may steer them by writing data.intent
//     (the claim-beacon pattern, beacons.js:147) — used for convoy/trader route life.

import { ENCOUNTERS, NAMED_CAPTAINS, CONVOY_CARGO, WHISPER_LINES, WHISPER_SOURCE_NAMES, FACTION_LABELS, tollAmountFor, barkText } from '../data/encounters.js';
import { aceById, escalatedStyleFromMemory, styleEscalationBark, styleLoadoutForAce } from '../data/namedAces.js';
import { reachCultureDoctrineById } from '../data/pirateDoctrines.js';
import { massline2Flag } from '../data/featureFlags.js';
import {
  uniqueWreckCassandraHardliners,
  uniqueWreckCeresRefineryTender,
  uniqueWreckChoirTenderInvestigator,
  uniqueWreckHeldMass,
  uniqueWreckLongChordWarden,
  uniqueWreckNestbreakerAdmirers,
  uniqueWreckPingElite,
  uniqueWreckSilverDraftCleaner,
} from './uniqueWreckEncounterScripts.js';
import { markEntityGhost } from './scanner.js';
import { weirAmbush } from './encounterScripts/weirAmbush.js';
import { mines as minesSystem, MINE_TELEGRAPH_CUE, mineCorridorLayout } from './mines.js';
import { ActivityKind, RulesOfEngagement, setEntityDoctrine } from '../ai/doctrine.js';
import { isPdScreenActor } from '../ai/pdScreen.js';
import { buildEncounterCausality } from '../world/encounterCausality.js';
import { bumpCollidesFlipEpoch } from '../world/livingWorldViews.js';
import { syncEntityCollisionIndexMembership } from '../core/coreSystem.js';
import { queryNearbyEntities } from '../core/spatialQuery.js';
import { writePickupRemainder } from '../core/pickupAcceptance.js';

// ── shared tuning ─────────────────────────────────────────────────────────────────────────────────
const TOLL_PAY_DIST = 520;        // brake inside this of the toll leader to hand over the toll
const TOLL_PAY_SPEED = 8;         // "cut thrust" threshold (wu/s)
const TOLL_PAY_HOLD_TICKS = 3;    // seconds of holding still that count as deliberate payment
const TOLL_ESCAPE_R = 2600;       // beyond this from the squad, a runner has escaped
const SCAN_RANGE = 700;           // patrol scan holds while the player is inside this
const SCAN_BREAK_TICKS = 2;       // seconds outside range that count as running the scan
const AMBUSH_SPRING_R = 900;      // ambushers spring when prey is inside this
const ESCAPE_R = 2600;            // generic combat-escape distance
const CONVOY_ARRIVE_R = 240;      // convoy centroid inside this of the endpoint = arrived
const CONVOY_NOTICE_R = 1200;     // player inside this of a hauler marks the convoy "witnessed"
const TRADE_PRESSURE_CAP = 12;    // hard cap on units of market pressure per arrival (bounded valve)
const PREDATION_MIN_RESPONSE_S = 1;
const FREIGHT_POD_LIMIT = 3;
// VERB-11 — spilled freight must outlive the fight that made it: pods go over the side
// mid-battle, and 90 s can elapse before the player is free to fly the two screen-depths
// to latch range. Four minutes covers the engagement plus the fetch; announced pods are
// still claimed by the salvor machinery, so the window stays bounded.
const FREIGHT_POD_TTL_S = 240;
const FREIGHT_CUSTODY_WINDOW_S = 80;
const FREIGHT_RAIDER_CONTACT_PAD = 1;
const FREIGHT_RAIDER_ESCAPE_R = 600;
const FREIGHT_RAIDER_ESCAPE_S = 20;
const FREIGHT_CARRIER_INSTANCE = Symbol('freightCarrierInstance');
const FREIGHT_RAIDER_INSTANCE = Symbol('freightRaiderInstance');
const FREIGHT_POD_INSTANCE = Symbol('freightPodInstance');
const DIST_TELL_R = 1500;         // scan-pulse inside this of a distress site reads the signal
const CLAIM_TELEGRAPH_S = 3;      // arrival breath: read formation/motive before weapons open
const CLAIM_RETREAT_R = 2400;     // leaving the defended site is a deliberate retreat
const CLAIM_RETREAT_HOLD_S = 12;  // brief overshoots do not forfeit the defense
const MINEFIELD_WAKE_COUNT = 3;   // mines seeded on minefield_wake spring (layout: mines.mineCorridorLayout)

// Demand mode: an ambush shape that declares choices gets a voiced demand and a decision
// window instead of a silent stalk. The Ceres activity adoption keeps its choreography.
function ambushHasDemand(live) {
  return !!(live && live.shape && Array.isArray(live.shape.choices) && live.shape.choices.length > 0
    && !(live.data && live.data.ceresActivityAmbush === true));
}

// Demand mode for convoys: a convoy shape that declares choices (329) opens a stance
// offer — defend the hauler, join the claim, or keep clear — while the convoy keeps
// flying. Choiceless convoys (070, 340) keep the pure physical transit.
function convoyHasDemand(live) {
  return !!(live && live.shape && Array.isArray(live.shape.choices) && live.shape.choices.length > 0);
}

// The spring, shared by proximity, refusal, timeout and opening fire: the squad goes
// hot, the trap shuts, and the wake (325) seeds its mines behind the jackal.
// The trigger stamp is load-bearing, not bookkeeping: the engagement authority denies
// cargo_extortion shots until the robbery escalates (explicit_refusal / ignored_demand /
// player_attack). An unstamped spring maneuvers but can never fire.
function springAmbush(d, live, state, player, trigger = 'ignored_demand') {
  d.setPassive(live, false);
  live.phase = 'conflict';
  settleWakeMotive(d, live, trigger);
  d.say(live, 'alert', (live.shape && live.shape.springBark) || 'ambush_spring');
  // W03 shape 325: mine_layer_jackal seeds wake mines on spring (telegraph cue wake_mines).
  if (live.shapeId === 'minefield_wake') seedMinefieldWake(d, live, state, player || d.player());
  // A demand-mode shape also speaks its authored telegraph as the trap shuts — 325's
  // "Wake mines arming. Break the trail." was declared but never voiced.
  if (ambushHasDemand(live) && live.shape.telegraph) {
    d.say(live, 'alert', live.shape.telegraph, null, { literal: true });
  }
}

// Toll-standard motive settling for the wake: every spring path stamps how the robbery
// escalated, so the engagement authority releases the squad's guns. The Ceres activity
// adoption is excluded: its AI state is world-owned with an exact-restore contract.
function settleWakeMotive(d, live, trigger) {
  if (live && live.data && live.data.ceresActivityAmbush === true) return;
  for (const entity of d.entsOf(live)) {
    const data = entity.data || (entity.data = {});
    const ai = data.ai || (data.ai = {});
    ai.motive = (live.shape && live.shape.motive) || 'cargo_extortion';
    ai.engagementTrigger = trigger;
    ai.motiveSatisfied = false;
  }
}

/**
 * W03: seed physical mines behind the jackal on minefield_wake spring.
 * Prefer the registered mines system helper; fall back to bus placeRequest.
 */
function seedMinefieldWake(d, live, state, player) {
  if (!live || !state || !player || !player.pos) return;
  let jackal = null;
  for (const id of live.ids || []) {
    const e = state.entities && state.entities.get && state.entities.get(id);
    if (!e || !e.alive) continue;
    const role = String((e.data && e.data.lootTableId) || '');
    if (role === 'mine_layer_jackal') { jackal = e; break; }
  }
  if (!jackal) {
    // Fall back to first squad ship as the layer.
    const firstId = live.ids && live.ids[0];
    jackal = firstId != null && state.entities ? state.entities.get(firstId) : null;
  }
  if (!jackal || !jackal.pos) return;

  const place = (opts) => {
    const helpers = d.helpers || (state && state._helpers) || null;
    if (helpers && typeof helpers.placeMine === 'function') return helpers.placeMine(opts);
    if (minesSystem && minesSystem.state === state && typeof minesSystem.placeMine === 'function') {
      return minesSystem.placeMine(opts);
    }
    if (typeof d.emit === 'function') d.emit('mines:placeRequest', opts);
    return null;
  };

  // Wake geometry (SF-041): the corridor law lives on the mines owner — the fence hugs ONE
  // flank of the approach line, leaving the opposite flank an open, readable safe lane.
  // Threading it, displacing the fence with a field/blast, or throwing a body through are
  // all real solutions against the same hulls.
  live.data.minesSeeded = live.data.minesSeeded || [];
  for (const pos of mineCorridorLayout(jackal.pos, player.pos, MINEFIELD_WAKE_COUNT)) {
    const mine = place({
      ownerId: jackal.id,
      pos,
      team: jackal.team,
      factionId: jackal.factionId || null,
      telegraph: live.data.minesSeeded.length === 0,
    });
    if (mine && mine.id != null) live.data.minesSeeded.push(mine.id);
  }
  if (d.emit) {
    d.emit('ai:telegraph', {
      entityId: jackal.id,
      kind: MINE_TELEGRAPH_CUE,
      cue: MINE_TELEGRAPH_CUE,
      shapeId: live.shapeId,
      count: (live.data.minesSeeded || []).length,
    });
  }
}

// ── tiny vector helpers (no allocation in hot paths — these run at 1 Hz on a handful of ships) ───
function dist2(ax, az, bx, bz) { const dx = ax - bx, dz = az - bz; return dx * dx + dz * dz; }

/** Steer an unrostered (passive) ship toward a point by writing its flight intent — the sanctioned
 *  claim-beacon pattern. No-op within `slow` so arrivals settle instead of orbiting. */
function steerToward(e, tx, tz, slow) {
  if (!e || !e.pos) return;
  const dx = tx - e.pos.x, dz = tz - e.pos.z;
  const d2 = dx * dx + dz * dz;
  const stop = (slow || 90);
  const data = e.data || (e.data = {});
  const intent = data.intent || (data.intent = {});
  // The stamped goal point is observability only: readers of intent see WHERE the passive
  // hull is being asked to go (a stand-off point reads differently from the route endpoint).
  intent.tx = tx; intent.tz = tz;
  if (d2 <= stop * stop) { intent.moveZ = 0; intent.moveX = 0; intent.fire = false; return; }
  const len = Math.sqrt(d2) || 1;
  const ux = dx / len, uz = dz / len;
  const cf = Math.cos(e.rot || 0), sf = Math.sin(e.rot || 0);
  intent.moveZ = clamp1(cf * ux + sf * uz);
  intent.moveX = clamp1(-sf * ux + cf * uz);
  intent.aimAngle = Math.atan2(dz, dx);
  intent.fire = false;
}
function clamp1(v) { return v < -1 ? -1 : v > 1 ? 1 : v; }

// Physical cloak and smuggling utilities compose at the scan-initiation seam. A patrol outside
// the live detection ring cannot see the ship well enough to hail/scan it; once inside the ring,
// economy.runScan retains full authority over scannerCloak/hidden-hold dice. Fixed jump-gate
// sensors do not use this encounter seam and therefore remain unavoidable.
export function patrolCanInitiateScan(state, observer, player) {
  if (!massline2Flag('cloak')) return true;
  const runtime = state && state.massline2 && state.massline2.cloak;
  if (!runtime || !runtime.active || !(runtime.radius > 0)) return true;
  if (!observer || !observer.pos || !player || !player.pos) return true;
  return dist2(observer.pos.x, observer.pos.z, player.pos.x, player.pos.z)
    <= runtime.radius * runtime.radius;
}

// ══════════════════════════════════════════════════════════════════════════════════════════════════
// A. PIRATE TOLL — scan, price, choice. Pay / Refuse / Run, physical verbs included.
// ══════════════════════════════════════════════════════════════════════════════════════════════════
const toll = {
  fire(d, live, state) {
    const cargoValue = d.cargoValue();
    const amount = tollAmountFor(cargoValue);
    live.vars.amount = amount;
    // The squad cuts the lane ahead of the player, between them and open space — zone-motivated
    // (proximity gate guarantees we're on the lane), positioned at fire time for readability.
    const p = d.player(); if (!p) return d.abort(live, 'no_player');
    const rng = d.stream(live, 'pos');
    const zc = live.anchor || p.pos;
    let dirX = zc.x - p.pos.x, dirZ = zc.z - p.pos.z;
    const dl = Math.hypot(dirX, dirZ);
    if (dl < 1) { const a = rng() * Math.PI * 2; dirX = Math.cos(a); dirZ = Math.sin(a); } else { dirX /= dl; dirZ /= dl; }
    const ships = live.plan.ships.map((sh, i) => ({
      ...sh,
      passive: true,                                    // demand phase: menace, hold fire
      pos: { x: p.pos.x + dirX * 620 + (rng() - 0.5) * 180, z: p.pos.z + dirZ * 620 + (rng() - 0.5) * 180 },
    }));
    const ids = d.spawnShips(live, ships);
    if (!ids.length) return d.abort(live, 'no_budget');
    live.phase = 'offer';
    live.deadlineAt = d.now() + (live.shape.offerS || 14);
    live.data.payHold = 0;
    d.say(live, 'bark', 'toll_demand', live.vars, { primary: true });
    d.offerChoices(live, ['pay', 'refuse', 'run'], 'refuse', live.deadlineAt);
  },

  tick(d, live, state, now) {
    const p = d.player(); if (!p) return d.abort(live, 'no_player');
    if (live.phase === 'offer') {
      const leader = d.entsOf(live)[0];
      if (!leader) return d.abort(live, 'squad_gone');
      const dd2 = dist2(p.pos.x, p.pos.z, leader.pos.x, leader.pos.z);
      // Physical PAY: cut thrust and hold near the leader — a deliberate, readable handover.
      const speed = p.vel ? Math.hypot(p.vel.x || 0, p.vel.z || 0) : 0;
      if (dd2 <= TOLL_PAY_DIST * TOLL_PAY_DIST && speed <= TOLL_PAY_SPEED) {
        if (++live.data.payHold >= TOLL_PAY_HOLD_TICKS) return toll.choose(d, live, state, 'pay');
      } else live.data.payHold = 0;
      // Physical RUN: put real distance on them before the deadline.
      if (dd2 >= TOLL_ESCAPE_R * TOLL_ESCAPE_R) return toll.choose(d, live, state, 'run');
      if (now >= live.deadlineAt) return toll.choose(d, live, state, 'timeout');
      return;
    }
    if (live.phase === 'conflict') {
      if (d.aliveCount(live) === 0) {
        d.dangerImpulse(live, 'toll_cleared', -0.02);
        return d.resolve(live, 'cleared');
      }
      if (d.minDist2ToSquad(live, p) >= ESCAPE_R * ESCAPE_R) {
        // Escaped a refused toll: the lane keeps its pirates. Local pressure partially refunds.
        d.refundPressure(live, 0.35);
        return d.resolve(live, 'escaped');
      }
    }
  },

  choose(d, live, state, choiceId) {
    if (live.phase !== 'offer') return;
    if (choiceId === 'pay') {
      const amount = live.vars.amount | 0;
      if ((Number(state.player.credits) || 0) < amount) {
        d.say(live, 'bark', 'toll_broke_ack');
        return toll.choose(d, live, state, 'refuse');
      }
      d.charge(amount, `toll:${String(live.factionId || 'faction_reach').replace(/^faction_/, '')}`);
      d.rep(live.factionId || 'faction_reach', 1, 'toll_paid'); // the tolling faction respects a payer, slightly
      d.dangerImpulse(live, 'toll_paid', -0.01);        // paid lanes run a touch cooler
      d.say(live, 'bark', 'toll_paid_ack');
      settleTollMotive(d, live, 'parley_resolved', true);
      d.despawnAll(live, 22);                            // they peel off with the take
      return d.resolve(live, 'paid', { vars: live.vars });
    }
    if (choiceId === 'run') {
      d.say(live, 'bark', 'toll_flee_ack');
      settleTollMotive(d, live, 'target_departed', true);
      d.despawnAll(live, 18);
      return d.resolve(live, 'escaped', { vars: live.vars });
    }
    // refuse (also the deterministic timeout default, and the response to opening fire)
    d.say(live, 'bark', 'toll_refused_ack');
    live.phase = 'conflict';
    const trigger = choiceId === 'timeout' ? 'ignored_demand'
      : choiceId === 'attack' ? 'player_attack'
        : 'explicit_refusal';
    settleTollMotive(d, live, trigger, false);
    d.setPassive(live, false);
  },

  event(d, live, state, name, p) {
    if (name === 'playerHitSquad' && live.phase === 'offer') toll.choose(d, live, state, 'attack');
  },
};

function settleTollMotive(d, live, trigger, satisfied) {
  for (const entity of d.entsOf(live)) {
    const data = entity.data || (entity.data = {});
    const ai = data.ai || (data.ai = {});
    ai.motive = 'cargo_extortion';
    ai.engagementTrigger = trigger;
    ai.motiveSatisfied = satisfied === true;
    if (satisfied) {
      ai.passive = true;
      ai.forcePlayerTarget = false;
      ai.huntPlayer = false;
      const intent = data.intent || (data.intent = {});
      intent.fire = false;
      intent.fireGroup = null;
      const combat = data.combat || (data.combat = {});
      combat.targetId = null;
      combat.lockTarget = null;
    }
  }
}

// ══════════════════════════════════════════════════════════════════════════════════════════════════
// B. PATROL SCAN — lawful friction. Submit / Bribe / Dump / Run. Clean players are never attacked.
// ══════════════════════════════════════════════════════════════════════════════════════════════════
const patrolScan = {
  fire(d, live, state) {
    const p = d.player(); if (!p) return d.abort(live, 'no_player');
    const rng = d.stream(live, 'pos');
    const zc = live.anchor || p.pos;
    let dirX = zc.x - p.pos.x, dirZ = zc.z - p.pos.z;
    const dl = Math.hypot(dirX, dirZ);
    if (dl < 1) { const a = rng() * Math.PI * 2; dirX = Math.cos(a); dirZ = Math.sin(a); } else { dirX /= dl; dirZ /= dl; }
    // Lawful wing, rostered (official doctrine flies itself); the lawful/WANTED gate is their leash.
    const ships = live.plan.ships.map((sh) => ({
      ...sh,
      pos: { x: p.pos.x + dirX * 560 + (rng() - 0.5) * 140, z: p.pos.z + dirZ * 560 + (rng() - 0.5) * 140 },
    }));
    const ids = d.spawnShips(live, ships);
    if (!ids.length) return d.abort(live, 'no_budget');
    // Resolve before the hail/choice surface: an outside-ring patrol cannot see the cloaked ship
    // well enough to initiate the encounter, not merely fail the final cargo scan ten seconds
    // later. The submit-time guard below remains necessary if the player cloaks during a hail.
    const leader = d.entsOf(live)[0];
    if (!patrolCanInitiateScan(state, leader, p)) {
      d.despawnAll(live, 16);
      return d.resolve(live, 'cloak_evaded', { speak: false });
    }
    live.phase = 'offer';
    live.deadlineAt = d.now() + (live.shape.offerS || live.shape.scanS || 10);
    live.data.breakTicks = 0;
    live.data.scan = null;
    d.say(live, 'bark', 'patrol_scan_hail', null, { primary: true });
    // Stage the bribe price BEFORE offering, like the toll scripts: the director's
    // needs:credits gate reads live.vars.amount, and an unset amount reads as zero —
    // a free-looking bribe that burns the offer when clicked. Same expression as the
    // bribe branch below, so the gate and the charge can never disagree.
    live.vars.amount = Math.round(d.fineEstimate() * 0.3);
    const declared = Array.isArray(live.shape.choices) ? live.shape.choices.map((c) => c.id) : null;
    if (declared && declared.length) {
      // A shape that declares its own verbs (326: comply/bribe/run) is offered verbatim,
      // so the director's shape-side validation accepts what the player clicks. Bribe only
      // shows with contraband aboard — offering a fee for a clean hold is a dead button.
      const opts = declared.filter((id) => id !== 'bribe' || d.hasContraband());
      d.offerChoices(live, opts, live.shape.timeoutChoice || 'comply', live.deadlineAt);
    } else {
      const opts = ['submit', 'run'];
      if (d.hasContraband()) { opts.splice(1, 0, 'bribe', 'dump'); }
      d.offerChoices(live, opts, 'submit', live.deadlineAt);
    }
  },

  tick(d, live, state, now) {
    if (live.phase !== 'offer') return;
    const p = d.player(); if (!p) return d.abort(live, 'no_player');
    if (d.aliveCount(live) === 0) return d.abort(live, 'squad_gone');
    const near2 = d.minDist2ToSquad(live, p);
    if (near2 > SCAN_RANGE * SCAN_RANGE) {
      if (++live.data.breakTicks >= SCAN_BREAK_TICKS) return patrolScan.choose(d, live, state, 'run');
    } else live.data.breakTicks = 0;
    if (now >= live.deadlineAt) return patrolScan.choose(d, live, state, live.shape.timeoutChoice || 'submit');
  },

  choose(d, live, state, choiceId) {
    if (live.phase !== 'offer') return;
    if (choiceId !== 'run' && choiceId !== 'dump' && choiceId !== 'bribe'
        && choiceId !== 'submit' && choiceId !== 'comply') return;
    if (choiceId === 'run') {
      // No attack on a clean (or even suspected) runner — no scan, no proof. The consequence is a
      // transponder flag: a small rep nick. WANTED heat only ever comes from heat's own inputs.
      d.emit('customs:breakScan', {
        factionId: live.factionId || 'faction_scn',
        patrolId: d.entsOf(live)[0]?.id ?? null,
        stationId: live.data && live.data.stationId || null,
      });
      d.rep('faction_scn', -3, 'scan_refused');
      d.say(live, 'bark', 'patrol_scan_refused');
      d.despawnAll(live, 40);
      return d.resolve(live, 'ran');
    }
    if (choiceId === 'dump') {
      if (!d.hasContraband()) return;                   // nothing to dump → ignore
      const dumped = d.dumpContraband();
      live.vars.units = dumped;
      d.say(live, 'info', 'CARGO JETTISONED.', null, { literal: true });
      return;                                           // scan continues — and now reads clean
    }
    if (choiceId === 'bribe') {
      const fine = d.fineEstimate();
      if (fine <= 0) return;
      const cost = Math.round(fine * 0.3);
      if ((Number(state.player.credits) || 0) < cost) return; // cannot afford → choice unavailable
      // The economy writer returns its decision on this synchronous intent. Do not tell the
      // patrol the pilot paid (or despawn/close the offer) unless the wallet debit committed.
      const payment = { fine, encounterId: live.id, result: null };
      d.emit('contraband:bribe', payment);
      if (!payment.result || payment.result.ok !== true) return;
      d.rep('faction_scn', -2, 'bribe');
      d.despawnAll(live, 40);
      return d.resolve(live, 'bribed');
    }
    // submit / comply — acknowledge the pilot's choice, then run the real customs machinery
    // (economy owns fines/confiscation/rep/heat). The generic scan fact is emitted after resolution
    // and is not a UI decision signal; this is the actionable, pre-scan owner path.
    if (choiceId === 'submit' || choiceId === 'comply') {
      const submitLeader = d.entsOf(live)[0];
      d.emit('customs:submit', {
        factionId: live.factionId || 'faction_scn',
        patrolId: submitLeader ? submitLeader.id : null,
        stationId: live.data && live.data.stationId || null,
      });
    }
    const leader = d.entsOf(live)[0];
    const player = d.player();
    if (!patrolCanInitiateScan(state, leader, player)) {
      d.despawnAll(live, 16);
      return d.resolve(live, 'cloak_evaded', { speak: false });
    }
    d.emit('patrol:proximity', {
      patrolId: leader ? leader.id : null,
      factionId: live.factionId || 'faction_scn',
      security: d.sectorSecurity(),
    });
    // economy.runScan is synchronous: contraband:scanned (if caught) has already routed back into
    // live.data.scan by the time we get here.
    const scan = live.data.scan;
    d.despawnAll(live, 40);
    if (scan && scan.found) {
      live.vars.fine = scan.fine | 0;
      d.say(live, 'bark', 'patrol_scan_caught');
      return d.resolve(live, 'fined', { vars: live.vars });
    }
    d.rep('faction_scn', 1, 'scan_clean');
    d.say(live, 'bark', 'patrol_scan_clear');
    return d.resolve(live, 'clean');
  },

  event(d, live, state, name, p) {
    // routed only while this scan is live; a berth-sourced bust belongs to the checkpoint
    // that docked the player, a weir-bolt bust belongs to the gate that flagged the runner,
    // a jump-gate bust belongs to the jump, and a weir/cone pod read belongs to the gate
    // or scanner that dwelled it — none is this patrol's own scan result (D179/D180: an
    // adopted gate read resolved the offer 'fined' at 0 credits).
    if (name === 'contrabandScanned' && !(p && (
      p.source === 'dock' || p.source === 'customs_weir_bolt' || p.source === 'jump'
      || p.source === 'customs_weir' || p.source === 'customs_scan_cone'
    ))) live.data.scan = p;
  },
};

// ══════════════════════════════════════════════════════════════════════════════════════════════════
// C. AMBUSH SNARE — telegraphed trap; snares cruise (one snare max), springs on proximity.
// ══════════════════════════════════════════════════════════════════════════════════════════════════
function ambushOpening(live) {
  const text = live.shape && typeof live.shape.telegraph === 'string' ? live.shape.telegraph.trim() : '';
  if (!text) return null;
  return text;
}

function sayAmbushOpen(d, live) {
  const text = live.shape && live.shape.claimVictim ? ambushOpening(live) : null;
  if (text) { d.say(live, 'alert', text, null, { literal: true, primary: true }); return; }
  // An authored bark is the encounter's own voice: the first haul's "Light hulls are mass" is
  // the road's lesson, not the generic lane warning. Only fall back when the authored id has no
  // line in the bark table, so a shape can never go silent.
  const authored = live.shape && typeof live.shape.bark === 'string' ? live.shape.bark : '';
  const authoredText = authored && authored !== 'ambush_tele'
    ? barkText(authored, live.vars, live.id)
    : '';
  d.say(live, 'bark', authoredText ? authored : 'ambush_tele', null, { primary: true });
}

function claimHostilesLeft(d, live) {
  if (live.shape && live.shape.claimVictim) return d.aliveCount(live, 'squad');
  return d.aliveCount(live);
}

function claimHostileDist2(d, live, p) {
  if (!(live.shape && live.shape.claimVictim) || !p) return d.minDist2ToSquad(live, p);
  let best = Infinity;
  for (const e of d.entsOf(live, 'squad')) {
    const dx = p.pos.x - e.pos.x;
    const dz = p.pos.z - e.pos.z;
    const d2 = dx * dx + dz * dz;
    if (d2 < best) best = d2;
  }
  return best;
}

function releaseClaimVictims(live) {
  if (!live.shape || !live.shape.claimVictim || !Array.isArray(live.ids)) return;
  const keep = [];
  for (const id of live.ids) {
    if (live.roles && live.roles[id] === 'claim') {
      delete live.roles[id];
      continue;
    }
    keep.push(id);
  }
  live.ids = keep;
}

function spawnClaimVictim(d, live, ships) {
  const victim = live.shape && live.shape.claimVictim;
  if (!victim || typeof victim.archetype !== 'string' || !victim.archetype) return;
  const anchor = (ships[0] && ships[0].pos) || live.anchor || { x: 0, z: 0 };
  d.spawnShips(live, [{
    archetype: victim.archetype,
    level: (ships[0] && ships[0].level) || 1,
    pos: { x: (anchor.x || 0) + 48, z: (anchor.z || 0) + 12 },
    factionId: victim.factionId || 'faction_dmc',
    team: 2,
    passive: true,
    role: 'claim',
    scanLabel: victim.scanLabel || 'Miner — still cutting the claim',
    context: 'encounter',
  }]);
}

const ambush = {
  fire(d, live, state) {
    if (live.data && live.data.ceresActivityAmbush === true) {
      const ids = d.adoptCeresActivityAmbush(live, 'offer');
      if (!ids.length) return d.abort(live, 'adopted_squad_missing');
      live.phase = 'offer';
      live.data.springAt = d.now() + 4;
      live.data.snared = false;
      live.deadlineAt = d.now() + 300;
      d.setPassive(live, true);
      d.say(live, 'bark', 'ambush_tele', null, { primary: true });
      return;
    }
    const ships = live.plan.ships.map((sh) => ({ ...sh, passive: true }));
    const ids = d.spawnShips(live, ships);
    if (!ids.length) return d.abort(live, 'no_budget');
    spawnClaimVictim(d, live, ships);
    // W05 shape 327: ghost_on_the_bearing spawns quiet_ghost actors as scanner ghosts
    // (isGhost / ghostConfidence / revealStage on entity.data — sim-truth path A).
    if (live.shapeId === 'ghost_on_the_bearing' && state.entities && typeof state.entities.get === 'function') {
      for (const id of ids) {
        const ent = state.entities.get(id);
        if (!ent || !ent.alive) continue;
        const roleId = String((ent.data && (ent.data.lootTableId || ent.data.enemyTypeId)) || '');
        const arch = String((ent.data && ent.data.ai && ent.data.ai.archetype) || '');
        if (roleId === 'quiet_ghost' || roleId === 'lancer_sniper' || arch === 'sniper') {
          markEntityGhost(ent, { spawnedAt: d.now(), revealStage: 0 });
        }
      }
    }
    live.phase = 'offer';                               // "offer" = the telegraph window
    live.data.springAt = d.now() + 4;
    live.data.snared = false;
    // Demand mode: an ambush shape that declares choices (minefield wake) voices its own
    // demand bark and opens the decision window. Choiceless ambushes keep the 300 s stalk.
    if (ambushHasDemand(live)) {
      // A flat contract price when the shape declares one (327's Quiet buyout), else the
      // cargo-scaled toll amount the wake pirates quote.
      live.vars.amount = Number.isFinite(live.shape && live.shape.buyoutCr)
        ? live.shape.buyoutCr
        : tollAmountFor(d.cargoValue());
      live.deadlineAt = d.now() + (live.shape.offerS || 12);
      d.say(live, 'bark', live.shape.bark || 'ambush_tele', live.vars, { primary: true });
      d.offerChoices(live, live.shape.choices.map((c) => c.id), live.shape.timeoutChoice || 'refuse', live.deadlineAt);
    } else {
      live.deadlineAt = d.now() + 300;
      sayAmbushOpen(d, live);
    }
    // Cruise interdiction: one snare per shape instance, warned ≥1 s ahead — a vector break or
    // manual cruise-drop inside the warning defeats it (the counterplay IS the design).
    const cruise = state.player && state.player.cruise;
    if (cruise && cruise.phase === 'cruising' && d.playerNearZone(live, 500)) {
      d.say(live, 'alert', 'snare_warn');
      live.data.snareAt = d.now() + 2;
    }
  },

  tick(d, live, state, now) {
    const p = d.player(); if (!p) return d.abort(live, 'no_player');
    if (live.data.snareAt && now >= live.data.snareAt && !live.data.snared) {
      live.data.snared = true;                          // one snare max, ever
      const cruise = state.player && state.player.cruise;
      if (cruise && cruise.phase === 'cruising') {
        d.emit('cruise:snareRequest', { sourceId: live.id });
        d.emit('interdiction:triggered', { sectorId: live.sectorId });
      }
      live.data.snareAt = 0;
    }
    if (live.phase === 'offer') {
      const springNow = now >= live.data.springAt && d.minDist2ToSquad(live, p) <= AMBUSH_SPRING_R * AMBUSH_SPRING_R;
      if (springNow) {
        springAmbush(d, live, state, p);
        return;
      }
      // Demand mode: silence at the deadline shuts the wake (325's declared timeout
      // choice is refuse). Choiceless ambushes keep the quiet stalk-away.
      if (now >= live.deadlineAt) {
        if (ambushHasDemand(live)) return ambush.choose(d, live, state, 'timeout');
        d.despawnAll(live, 10); return d.resolve(live, 'escaped', { speak: false });
      }
      return;
    }
    if (live.phase === 'conflict') {
      if (live.data.masslineSquadRouted || claimHostilesLeft(d, live) === 0) {
        d.dangerImpulse(live, 'ambush_cleared', -0.02);
        releaseClaimVictims(live);
        return d.resolve(live, 'cleared');
      }
      if (claimHostileDist2(d, live, p) >= ESCAPE_R * ESCAPE_R) {
        releaseClaimVictims(live);
        return d.resolve(live, 'escaped');
      }
    }
  },

  choose(d, live, state, choiceId) {
    if (live.phase !== 'offer' || !ambushHasDemand(live)) return;
    const ack = (live.shape && live.shape.ackBarks) || {};
    if (choiceId === 'buyout') {
      // Credits-priced contract buyout (327 ghost): the quiet honors a paid contract.
      const amount = live.vars.amount | 0;
      if ((Number(state.player && state.player.credits) || 0) < amount) {
        d.say(live, 'bark', ack.broke || 'toll_broke_ack');
        return ambush.choose(d, live, state, 'refuse');
      }
      d.charge(amount, 'contract:quiet_buyout');
      d.rep('faction_quiet', 1, 'contract_bought_out');
      d.dangerImpulse(live, 'contract_bought_out', -0.01);
      d.say(live, 'bark', ack.bought || 'wake_tithe_paid');
      d.despawnAll(live, 22);                              // the lock releases; the ghost is gone
      return d.resolve(live, 'paid', { vars: live.vars });
    }
    if (choiceId === 'pay') {
      const amount = live.vars.amount | 0;
      if (d.cargoValue() < amount) {
        d.say(live, 'bark', ack.broke || 'toll_broke_ack');
        return ambush.choose(d, live, state, 'refuse');
      }
      const tithe = d.takeTithe(amount);
      d.rep('faction_reach', 1, 'wake_tithe_paid');        // pirates respect a payer, slightly
      d.dangerImpulse(live, 'wake_tithe_paid', -0.01);
      // A shape may voice its own paid ack (dart shepherd weighs off bombs, not mines);
      // undeclared, the wake-tithe line stays the house default.
      d.say(live, 'bark', ack.paid || 'wake_tithe_paid');
      d.despawnAll(live, 22);                              // they peel off to scoop the tithe
      return d.resolve(live, 'paid', { vars: { ...live.vars, tithe: tithe.label } });
    }
    if (choiceId === 'run') {
      d.say(live, 'bark', ack.flee || 'toll_flee_ack');
      d.despawnAll(live, 18);
      return d.resolve(live, 'escaped');
    }
    // refuse (and the response to opening fire): the demand collapses into the spring —
    // mines and all. Timeout arrives as 'timeout' so silence stamps ignored_demand while
    // an explicit refusal stamps explicit_refusal, mirroring the toll contract.
    d.say(live, 'bark', ack.refused || 'toll_refused_ack');
    const trigger = choiceId === 'attack' ? 'player_attack'
      : choiceId === 'timeout' ? 'ignored_demand' : 'explicit_refusal';
    springAmbush(d, live, state, d.player(), trigger);
  },

  event(d, live, state, name, payload) {
    if (name === 'squadDisengaged' && live.shapeId === 'first_haul_ambush' && live.phase === 'conflict'
      && payload.reason === 'massline-tumbled' && payload.outcome === 'fled' && Array.isArray(payload.memberIds)) {
      const survivors = d.entsOf(live);
      // The lane teaches driving the Wasps off with a throw. Let the ordinary clear publish
      // on the next encounter tick after everyone has had the stand-down receipt.
      if (survivors.length && survivors.every((entity) => payload.memberIds.includes(entity.id))) {
        live.data.masslineSquadRouted = true;
      }
    }
    if (name === 'playerHitSquad' && live.phase === 'offer') {
      if (ambushHasDemand(live)) return ambush.choose(d, live, state, 'attack');
      d.setPassive(live, false);
      live.phase = 'conflict';
      d.say(live, 'alert', 'ambush_spring');
    }
  },

  resume(d, live, state, phase) {
    if (!(live.data && live.data.ceresActivityAmbush === true)) return false;
    const normalizedPhase = phase === 'conflict' ? 'conflict' : 'offer';
    const ids = d.adoptCeresActivityAmbush(live, normalizedPhase);
    if (!ids.length) return d.abort(live, 'adopted_squad_missing');
    live.phase = normalizedPhase;
    live.data.springAt = d.now();
    live.data.snared = false;
    live.deadlineAt = d.now() + 300;
    d.setPassive(live, normalizedPhase !== 'conflict');
    return true;
  },
};

// ══════════════════════════════════════════════════════════════════════════════════════════════════
// D. DISTRESS — 60/40 genuine/bait preserved. Assist commits a mark and a reply. Scan reads
//    the hull when you are close enough, and says the range when you are not. Ignore drops it.
//    The fight itself still starts when you arrive.
// ══════════════════════════════════════════════════════════════════════════════════════════════════
function distressSpringR(live) {
  const genuine = live.plan && live.plan.variantKind === 'distress_genuine';
  return genuine ? (live.shape.approachR || 900) : (live.shape.springR || 650);
}

// The broadcasting hull can drift or be towed away from its spawn anchor. Navigation,
// scanning and arrival must all refer to the same live signal, never an empty old site.
function distressSignalPos(d, live) {
  const role = live.plan && live.plan.variantKind === 'distress_genuine' ? 'victim' : 'bait';
  const hull = d.entsOf(live, role)[0];
  return hull && hull.pos && Number.isFinite(hull.pos.x) && Number.isFinite(hull.pos.z)
    ? { x: hull.pos.x, z: hull.pos.z }
    : null;
}

function refreshDistressMark(d, live, state, pos) {
  const mark = state.nav && state.nav.waypoint;
  // Following the hull must not reclaim navigation after the pilot selects another job.
  if (!live.data.markSaved || !mark || mark.encounterId !== live.id || mark.kind !== 'distress_assist') return;
  if (mark.pos && mark.pos.x === pos.x && mark.pos.z === pos.z) return;
  d.markEncounter(live, { ...mark, pos });
}

/** The scan tell, shared by the C-key pulse and the card. False when the hull will not read. */
function distressReadSignal(d, live) {
  if (live.data.toldTell) return true;
  const player = d.player();
  const pos = distressSignalPos(d, live);
  if (!player || !player.pos || !pos) return false;
  if (dist2(player.pos.x, player.pos.z, pos.x, pos.z) > DIST_TELL_R * DIST_TELL_R) return false;
  live.data.toldTell = true;
  const genuine = live.plan && live.plan.variantKind === 'distress_genuine';
  const tellRoll = d.stream(live, 'tell')();
  const showsTell = !genuine && tellRoll < 0.7;
  d.say(live, 'info', showsTell ? 'scan_tell_bait' : 'scan_tell_genuine');
  return true;
}

function distressOfferAgain(d, live) {
  live.offerConsumed = false;
  d.offerChoices(live, ['assist', 'scan', 'ignore'], 'ignore', live.deadlineAt);
}

const distress = {
  fire(d, live, state) {
    const genuine = live.plan.variantKind === 'distress_genuine';
    const ships = live.plan.ships.map((sh) => {
      const out = { ...sh };
      if (genuine && sh.role === 'victim') {
        out.team = 2;                                   // a true civilian — never a valid NPC target
        out.hullFrac = 0.35;                            // visibly holed: the story is on the hull
        out.scanLabel = 'Stricken Hauler';
      } else {
        out.passive = true;                             // harriers idle at the wreck / bait plays dead
        if (!genuine) out.scanLabel = 'Distress Beacon';
      }
      return out;
    });
    const ids = d.spawnShips(live, ships);
    if (!ids.length) return d.abort(live, 'no_budget');
    live.phase = 'offer';
    live.deadlineAt = d.now() + (live.shape.windowS || 240);
    live.data.onScene = false;
    live.data.toldTell = false;
    d.say(live, 'bark', 'distress_call', null, { primary: true });
    // PIC-32 — the mayday is a lamp on the broadcasting hull (victim when genuine, the
    // beacon when bait) while the script is live; the director clears it on encounter:resolved.
    const lampTarget = d.entsOf(live, genuine ? 'victim' : 'bait')[0];
    if (lampTarget) {
      d.emit('encounter:distressBroadcast', {
        encounterId: live.id,
        targetId: lampTarget.id,
        sectorId: live.sectorId,
      });
    }
    d.offerChoices(live, ['assist', 'scan', 'ignore'], 'ignore', live.deadlineAt);
  },

  tick(d, live, state, now) {
    const p = d.player(); if (!p) return d.abort(live, 'no_player');
    const genuine = live.plan.variantKind === 'distress_genuine';
    if (live.phase === 'offer') {
      const pos = distressSignalPos(d, live);
      if (!pos) return d.resolve(live, 'lost');
      refreshDistressMark(d, live, state, pos);
      const pd2 = dist2(p.pos.x, p.pos.z, pos.x, pos.z);
      const springR = distressSpringR(live);
      if (pd2 <= springR * springR) {
        live.data.onScene = true;
        live.phase = 'conflict';
        d.clearEncounterMark(live);
        d.setPassive(live, false, genuine ? 'threat' : null);   // genuine: harriers turn; bait: trap springs
        if (!genuine) d.say(live, 'alert', 'distress_bait_spring');
        return;
      }
      if (now >= live.deadlineAt) {                     // ignored: the signal fades. No punishment.
        d.clearEncounterMark(live);
        d.despawnAll(live, 10);
        return d.resolve(live, 'ignored', { speak: false });
      }
      return;
    }

    if (live.phase === 'conflict') {
      if (genuine) {
        const victim = d.entsOf(live, 'victim')[0];
        if (!victim || victim.alive === false) return d.resolve(live, 'lost');
        if (d.aliveCount(live, 'threat') === 0) {
          d.grant(live.shape.rescuePay || 120, 'rescue:distress');
          d.emit('distress:rescued', { factionId: 'faction_free', encounterId: live.id });
          d.emit('comms:log', { from: 'STRICKEN HAULER', text: barkText('distress_rescued_ack', null, live.id), kind: 'encounter' });
          d.despawnAll(live, 30, 'victim');             // she limps off to a dock, alive
          live.vars.faction = 'Frontier';
          live.vars.pay = live.shape.rescuePay || 120;
          return d.resolve(live, 'rescued', { vars: live.vars });
        }
      } else {
        if (d.aliveCount(live) === 0) {
          d.dangerImpulse(live, 'bait_broken', -0.015);
          return d.resolve(live, 'bait_broken');
        }
        if (d.minDist2ToSquad(live, p) >= ESCAPE_R * ESCAPE_R) return d.resolve(live, 'escaped');
      }
    }
  },

  choose(d, live, state, choiceId) {
    if (live.phase !== 'offer') return;
    if (choiceId === 'ignore') {
      d.clearEncounterMark(live);
      d.despawnAll(live, 10);
      d.resolve(live, 'ignored', { speak: false });
      return;
    }
    if (choiceId === 'assist') {
      const pos = distressSignalPos(d, live);
      if (!pos) {
        distressOfferAgain(d, live);
        return;
      }
      const marked = d.markEncounter(live, {
        kind: 'distress_assist',
        markerKind: 'mission-objective',
        encounterId: live.id,
        sectorId: live.sectorId,
        pos,
        label: 'MAYDAY',
        reason: 'You answered. Fly the mark — the fight starts when you arrive.',
        arrivalRadius: distressSpringR(live),
      });
      if (!marked) {
        distressOfferAgain(d, live);
        return;
      }
      live.data.assisting = true;
      // Info, not bark: the mayday just took the one-voice bark slot on this same tick.
      d.say(live, 'info', 'distress_assist_ack');
      return;
    }
    if (choiceId === 'scan') {
      // A far click must not burn the card. The pulse path stays range-gated too.
      if (!distressReadSignal(d, live)) {
        const player = d.player();
        const pos = distressSignalPos(d, live);
        const range = player && player.pos && pos
          ? Math.round(Math.hypot(player.pos.x - pos.x, player.pos.z - pos.z))
          : null;
        d.say(live, 'info', range != null
          ? `The mayday is ${range} m out. Close in before a scan will hold.`
          : 'The mayday will not read from here.', null, { literal: true });
      }
      // A successful read is information, not a commitment to abandon the rescue. Re-open
      // the one-shot choice after either result so the pilot can still Assist or Ignore.
      // toldTell remains latched, so a later card scan never rolls or speaks a second read.
      distressOfferAgain(d, live);
    }
  },

  event(d, live, state, name) {
    if (name !== 'scanPulse' || live.phase !== 'offer') return;
    distressReadSignal(d, live);
  },

  retire(d, live) {
    // All terminal paths, including sector exit and a lost broadcaster, release only
    // this encounter's mark and restore the navigation it temporarily borrowed.
    d.clearEncounterMark(live);
  },
};

// ══════════════════════════════════════════════════════════════════════════════════════════════════
// E. CONVOY / TRADER RUN — cargo with somewhere to be. Scannable, guardable, robbable; arrival
//    applies BOUNDED market pressure through the economy's own valve.
// ══════════════════════════════════════════════════════════════════════════════════════════════════
function convoyFire(d, live, state, isConvoy) {
  const rng = d.stream(live, 'route');
  const cargo = CONVOY_CARGO[Math.floor(rng() * CONVOY_CARGO.length) % CONVOY_CARGO.length];
  const stations = d.stationsInSector();
  const dest = stations.length ? stations[Math.floor(rng() * stations.length) % stations.length] : null;
  const zc = live.anchor || { x: 0, z: 0 };
  const zr = live.zoneRadius || 800;
  // Route: enter at the lane's edge, run to the destination station (or straight across the lane).
  const ang = rng() * Math.PI * 2;
  const start = { x: zc.x + Math.cos(ang) * zr, z: zc.z + Math.sin(ang) * zr };
  const end = dest && dest.pos ? { x: dest.pos.x, z: dest.pos.z } : { x: zc.x - Math.cos(ang) * zr * 1.6, z: zc.z - Math.sin(ang) * zr * 1.6 };
  const band = live.shape.unitsPerHauler || [4, 8];
  const perHauler = Math.round(band[0] + rng() * Math.max(0, band[1] - band[0]));
  const routeDx = end.x - start.x;
  const routeDz = end.z - start.z;
  const routeLen = Math.hypot(routeDx, routeDz) || 1;
  const routeX = routeDx / routeLen;
  const routeZ = routeDz / routeLen;
  const sideX = -routeZ;
  const sideZ = routeX;

  const ships = live.plan.ships.map((sh, i) => {
    const out = { ...sh, passive: true };
    // A live convoy's physical run IS the encounter — arrival is endpoint geometry in
    // convoyTick. The route spans dormant space, so the transit cast pins mission-critical:
    // it stays awake and moving end to end instead of freezing (native) or catching a
    // double-counted catch-up drift past the mark (check-living-universe-events §J).
    // Raiders stay unpinned on purpose — the ambush curtain shelves until the player nears;
    // predation members pin through predationRole when the attack arms.
    if (sh.role === 'hauler' || sh.role === 'escort') out.transitCritical = true;
    if (sh.role === 'hauler') {
      out.team = 2;                                     // true civilians; killing them is piracy (heat)
      out.scanLabel = `Hauler — ${cargo.label}`;
      out.pos = { x: start.x + (rng() - 0.5) * 120 - i * 40, z: start.z + (rng() - 0.5) * 120 };
    } else if (sh.role === 'raider') {
      out.pos = { ...start }; // resolved carrier-relative below once the full composition is known
    } else {
      out.pos = { x: start.x + (rng() - 0.5) * 200, z: start.z + (rng() - 0.5) * 200 };
    }
    return out;
  });
  const carrierStart = ships.find((ship) => ship.role === 'hauler')?.pos || start;
  const curtainAngles = [-0.87, -0.29, 0.29, 0.87];
  let curtainIndex = 0;
  for (const ship of ships) {
    if (ship.role !== 'raider') continue;
    // Keep the threat readable in the same camera bubble as its prey. Four points across a rear arc
    // remain 125–135 WU from the carrier and at least ~70 WU apart without consuming another RNG.
    const angle = curtainAngles[curtainIndex % curtainAngles.length];
    const radius = 125 + (curtainIndex % 2) * 10;
    const trail = Math.cos(angle) * radius;
    const side = Math.sin(angle) * radius;
    ship.pos = {
      x: carrierStart.x - routeX * trail + sideX * side,
      z: carrierStart.z - routeZ * trail + sideZ * side,
    };
    curtainIndex++;
  }
  const ids = d.spawnShips(live, ships);
  if (!ids.length) return d.abort(live, 'no_budget');

  live.phase = 'transit';
  live.deadlineAt = d.now() + (live.shape.transitS || 200);
  live.data.end = end;
  live.data.destId = dest ? dest.id : null;
  live.data.destName = dest ? (dest.name || 'the exchange') : 'the far lane';
  live.data.cargoId = cargo.commodityId;
  live.data.perHauler = perHauler;
  live.data.initialHaulerCount = d.aliveCount(live, 'hauler');
  live.data.initialCargoUnits = live.data.initialHaulerCount * perHauler;
  live.data.freightManifest = {
    manifestId: `fm_encounter_${live.id}`,
    freighterKey: `encounter:${live.id}`,
    role: 'hauler',
    lines: live.data.initialCargoUnits > 0
      ? [{ commodityId: cargo.commodityId, qty: live.data.initialCargoUnits }]
      : [],
    totalQty: live.data.initialCargoUnits,
  };
  live.data.robbed = false;
  live.data.lossKillerId = null;
  live.data.guardKills = 0;
  live.data.noticed = false;
  live.vars.cargo = cargo.label;
  live.vars.dest = live.data.destName;
  live.vars.faction = FACTION_LABELS[live.factionId] || 'Meridian';
  if (live.plan.predation && live.plan.predation.enabled === true) {
    attachConvoyCargoManifests(d, live, cargo.commodityId, perHauler);
    if (!initializeConvoyPredation(d, live, state)) return d.abort(live, 'predation_composition');
  }
  if (convoyHasDemand(live)) {
    // Demand mode: the curtain opens with a voiced stance offer on its own decision
    // window. The transit deadline stays physical — arrival-by-deadline still means
    // the run completed, not that the player went silent.
    live.phase = 'offer';
    live.data.offerDeadlineAt = d.now() + (live.shape.offerS || 12);
    d.say(live, isConvoy ? 'news' : 'info', live.shape.bark, live.vars, { primary: true });
    d.offerChoices(live, live.shape.choices.map((c) => c.id), live.shape.timeoutChoice || 'pass', live.data.offerDeadlineAt);
    return;
  }
  d.say(live, isConvoy ? 'news' : 'info', live.shape.bark, live.vars, { primary: true });
}

function attachConvoyCargoManifests(d, live, commodityId, perHauler) {
  const haulers = d.entsOf(live, 'hauler').slice().sort(compareEntityIds);
  for (let i = 0; i < haulers.length; i++) {
    const entity = haulers[i];
    const aggregate = live.data.freightManifest;
    const manifestId = haulers.length === 1
      ? aggregate.manifestId
      : `${aggregate.manifestId}:carrier:${i}`;
    entity.data = entity.data || {};
    // This authored manifest is the only physical cargo reward owner for the civilian hull. Keep
    // lootTableId as its render/archetype identity, but suppress the generic combat bounty/roll.
    entity.data.bountyCr = 0;
    entity.data.loot = null;
    entity.data.freightRewardOwner = 'manifest_custody';
    entity.data.cargoManifest = {
      manifestId,
      freighterKey: haulers.length === 1
        ? aggregate.freighterKey
        : `${aggregate.freighterKey}:carrier:${i}`,
      role: 'hauler',
      lines: perHauler > 0 ? [{ commodityId, qty: perHauler }] : [],
      totalQty: Math.max(0, perHauler | 0),
    };
  }
}

const predationStalkTelegraphs = new WeakMap();

/**
 * Publish encounter:predationTelegraph once per stalk, before the commit.
 * A second call for the same raid or encounter id does not telegraph again.
 * Pairing odds stay with the caller; this only gates the telegraph event.
 */
export function emitPredationStalkTelegraph(state, payload, emit) {
  if (!state || !payload || typeof emit !== 'function') return false;
  const key = payload.raidId != null && payload.raidId !== ''
    ? payload.raidId
    : payload.encounterId;
  if (key == null || key === '') return false;
  let seen = predationStalkTelegraphs.get(state);
  if (!seen) {
    seen = new Set();
    predationStalkTelegraphs.set(state, seen);
  }
  const id = String(key);
  if (seen.has(id)) return false;
  seen.add(id);
  emit('encounter:predationTelegraph', payload);
  return true;
}

function initializeConvoyPredation(d, live, state) {
  const config = live.plan.predation;
  const carriers = d.entsOf(live, config.carrierRole || 'hauler').slice().sort(compareEntityIds);
  const raiders = d.entsOf(live, config.raiderRole || 'raider').slice().sort(compareEntityIds);
  if (!carriers.length || !raiders.length) return false;

  for (let i = 0; i < carriers.length; i++) {
    const carrier = carriers[i];
    const data = carrier.data || (carrier.data = {});
    data.predationEncounterId = live.id;
    data.predationRole = 'manifest_carrier';
    if (config.engagementOwner === 'encounter') data.predationEngagementOwner = 'encounter';
    data.predationIdentityKey = `${live.id}:hauler:${i}`;
    data.freightCustody = {
      status: 'carrier',
      carrierId: carrier.id,
      carrierIdentityKey: data.predationIdentityKey,
      encounterId: live.id,
      manifestId: data.cargoManifest && data.cargoManifest.manifestId || null,
    };
  }
  // A hot start is for encounters whose fight is already committed when custody opens (the
  // opening hauler raid fires already happening). Nobody stands down: the squad keeps its
  // attack doctrine and the designated thief goes straight to the active approach instead of
  // the hold-fire telegraph. The custody identity stamps are unchanged either way.
  const hotStart = config.hotStart === true;
  for (let i = 0; i < raiders.length; i++) {
    const raider = raiders[i];
    const data = raider.data || (raider.data = {});
    const ai = data.ai || (data.ai = {});
    data.predationEncounterId = live.id;
    data.predationRole = 'raider';
    data.predationIdentityKey = `${live.id}:raider:${i}`;
    // The authored scene owns the approach; custody only takes over after a real spill.
    if (config.engagementOwner === 'encounter') {
      data.predationEngagementOwner = 'encounter';
      continue;
    }
    if (!hotStart) {
      ai.predationStatus = 'standby';
      ai.passive = true;
    }
    delete ai.predationTargetId;
    delete ai.predationTargetIdentityKey;
  }

  const target = carriers[0];
  // The authored anchor is a point-defense controller. Giving it the carrier as an ATTACK_RUN
  // target makes the PD policy treat that same carrier as its protected charge and correctly
  // refuse to fire. Keep the screen as the readable curtain and select the first stable offensive
  // hull for the bounded theft relation. A malformed all-screen roster fails closed.
  const raider = raiders.find((candidate) => !isPdScreenActor(candidate));
  if (!raider) return false;
  Object.defineProperty(target, FREIGHT_CARRIER_INSTANCE, {
    value: target.data.predationIdentityKey,
    configurable: true,
  });
  target.data.freightCustodyCarrierIdentityKey = target.data.predationIdentityKey;
  Object.defineProperty(raider, FREIGHT_RAIDER_INSTANCE, {
    value: raider.data.predationIdentityKey,
    configurable: true,
  });
  raider.data.freightCustodyRaiderIdentityKey = raider.data.predationIdentityKey;
  if (config.engagementOwner === 'encounter') {
    live.data.predationStatus = 'authored';
    live.data.predationRaiderId = raider.id;
    live.data.predationRaiderIdentityKey = raider.data.predationIdentityKey;
    live.data.predationTargetId = target.id;
    live.data.predationTargetIdentityKey = target.data.predationIdentityKey;
    return true;
  }
  const ai = raider.data.ai;
  const responseWindowS = Math.max(
    PREDATION_MIN_RESPONSE_S,
    Number(config.responseWindowS) || PREDATION_MIN_RESPONSE_S,
  );
  const objectiveS = Math.max(responseWindowS, Number(config.objectiveS) || 90);
  const leashRadius = Math.max(400, Number(config.leashRadius) || 2600);
  const startedTick = Number.isInteger(state.tick) ? state.tick : Math.round(d.now() * 60);
  const deadlineTick = startedTick + Math.ceil(objectiveS * 60);

  ai.motive = String(config.motive || 'cargo_raid');
  ai.engagementTrigger = String(config.engagementTrigger || 'manifest_predation');
  if (typeof config.attackerDoctrineId === 'string' && config.attackerDoctrineId.length > 0) {
    ai.combatDoctrineId = config.attackerDoctrineId;
  }
  ai.approachTelegraph = String(config.approachTelegraph || 'pirate_approach');
  ai.noFireResponseWindowS = responseWindowS;
  ai.predationStatus = hotStart ? 'active' : 'telegraph';
  ai.predationTargetId = target.id;
  ai.predationTargetIdentityKey = target.data.predationIdentityKey;
  ai.predationLeashRadius = leashRadius;
  ai.motiveSatisfied = false;
  ai.pirateDisengaged = false;
  ai.predationObjective = {
    kind: 'interdict_manifest',
    encounterId: live.id,
    targetId: target.id,
    targetIdentityKey: target.data.predationIdentityKey,
    manifestId: target.data.cargoManifest.manifestId,
    startedTick,
    deadlineTick,
    leashRadius,
  };
  setEntityDoctrine(raider, hotStart ? {
    activity: {
      kind: ActivityKind.ATTACK_RUN,
      reason: `${live.shapeId}:manifest_predation`,
      anchor: live.anchor,
      leashRadius,
      startedTick,
      deadlineTick,
      targetId: target.id,
      routeId: live.zoneId,
      encounterId: live.id,
    },
    roe: RulesOfEngagement.WEAPONS_FREE,
  } : {
    activity: {
      kind: ActivityKind.HAIL_HOLD,
      reason: `${live.shapeId}:predation_telegraph`,
      anchor: raider.pos,
      leashRadius,
      startedTick,
      deadlineTick,
      targetId: target.id,
      routeId: live.zoneId,
      encounterId: live.id,
    },
    roe: RulesOfEngagement.HOLD_FIRE,
  });

  live.data.predationStatus = hotStart ? 'active' : 'telegraph';
  live.data.predationRaiderId = raider.id;
  live.data.predationRaiderIdentityKey = raider.data.predationIdentityKey;
  live.data.predationTargetId = target.id;
  live.data.predationTargetIdentityKey = target.data.predationIdentityKey;
  live.data.predationStartedTick = startedTick;
  live.data.predationNoFireUntil = d.now() + responseWindowS;
  live.data.predationDeadlineAt = Math.min(live.deadlineAt, d.now() + objectiveS);
  live.data.predationAwaySince = null;
  live.data.predationEndReason = null;
  emitPredationStalkTelegraph(state, {
    encounterId: live.id,
    raiderId: raider.id,
    raiderIdentityKey: raider.data.predationIdentityKey,
    targetId: target.id,
    targetIdentityKey: target.data.predationIdentityKey,
    manifestId: target.data.cargoManifest.manifestId,
    motive: ai.motive,
    approachTelegraph: ai.approachTelegraph,
    responseWindowS,
    noFireUntil: live.data.predationNoFireUntil,
    deadlineAt: live.data.predationDeadlineAt,
    sectorId: live.sectorId,
    zoneId: live.zoneId,
  }, (name, body) => d.emit(name, body));
  d.emit('ai:telegraph', {
    entityId: raider.id,
    targetId: target.id,
    encounterId: live.id,
    doctrineId: ai.combatDoctrineId,
    kind: ai.approachTelegraph,
    durationTicks: Math.max(30, Math.ceil(responseWindowS * 60)),
    tick: startedTick,
  });
  if (hotStart) {
    // Same engagement event the telegraph branch emits after the window — a hot start is the
    // transition with zero wait, not a skipped contract.
    d.emit('encounter:predationEngaged', {
      encounterId: live.id,
      raiderId: raider.id,
      targetId: target.id,
      manifestId: target.data.cargoManifest.manifestId,
      t: d.now(),
    });
  }
  return true;
}

function tickConvoyPredation(d, live, state, now) {
  if (!live.plan.predation || !['telegraph', 'active'].includes(live.data.predationStatus)) return;
  const raider = state.entities && state.entities.get(live.data.predationRaiderId);
  const target = state.entities && state.entities.get(live.data.predationTargetId);
  const targetIdentity = live.data.predationTargetIdentityKey;
  if (!raider || raider.alive === false || raider.data?.predationIdentityKey !== live.data.predationRaiderIdentityKey) {
    clearConvoyPredation(d, live, 'raider_lost');
    return;
  }
  if (!target || target.alive === false || target.data?.predationIdentityKey !== targetIdentity) {
    clearConvoyPredation(d, live, 'target_lost');
    return;
  }
  if (convoyTargetDisabled(state, target)) {
    clearConvoyPredation(d, live, 'target_disabled');
    return;
  }
  if (!manifestStillInCarrierCustody(target)) {
    clearConvoyPredation(d, live, 'custody_changed');
    return;
  }
  if (now >= live.data.predationDeadlineAt) {
    clearConvoyPredation(d, live, 'objective_timeout');
    return;
  }

  const config = live.plan.predation;
  const leash = Math.max(400, Number(config.leashRadius) || 2600);
  const separation2 = dist2(raider.pos.x, raider.pos.z, target.pos.x, target.pos.z);
  if (separation2 > leash * leash) {
    if (live.data.predationAwaySince == null) live.data.predationAwaySince = now;
    if (now - live.data.predationAwaySince >= Math.max(1, Number(config.escapeHoldS) || 3)) {
      clearConvoyPredation(d, live, 'target_escaped');
    }
    return;
  }
  live.data.predationAwaySince = null;

  if (live.data.predationStatus === 'telegraph' && now >= live.data.predationNoFireUntil) {
    const ai = raider.data.ai;
    ai.passive = false;
    ai.predationStatus = 'active';
    setEntityDoctrine(raider, {
      activity: {
        kind: ActivityKind.ATTACK_RUN,
        reason: `${live.shapeId}:manifest_predation`,
        anchor: live.anchor,
        leashRadius: leash,
        startedTick: live.data.predationStartedTick,
        deadlineTick: ai.predationObjective.deadlineTick,
        targetId: target.id,
        routeId: live.zoneId,
        encounterId: live.id,
      },
      roe: RulesOfEngagement.WEAPONS_FREE,
    });
    live.data.predationStatus = 'active';
    d.emit('encounter:predationEngaged', {
      encounterId: live.id,
      raiderId: raider.id,
      targetId: target.id,
      manifestId: target.data.cargoManifest.manifestId,
      t: now,
    });
  }
}

function clearConvoyPredation(d, live, reason) {
  if (!live || !live.data || !['telegraph', 'active'].includes(live.data.predationStatus)) return false;
  const raiderId = live.data.predationRaiderId;
  const targetId = live.data.predationTargetId;
  d.clearPredation(live, reason);
  d.emit('encounter:predationCleared', {
    encounterId: live.id,
    raiderId,
    targetId,
    reason,
    t: d.now(),
  });
  return true;
}

function convoyTargetDisabled(state, target) {
  if (!target || target.disabled === true) return true;
  const runtime = state.combat && state.combat.entities && state.combat.entities[String(target.id)];
  return !!(runtime && runtime.capabilities && runtime.capabilities.drive === false);
}

function manifestStillInCarrierCustody(target) {
  const data = target && target.data;
  const manifest = data && data.cargoManifest;
  if (!manifest || !Array.isArray(manifest.lines)
    || !manifest.lines.some((line) => line && Number(line.qty) > 0)) return false;
  const custody = data.freightCustody;
  return !custody || (custody.status === 'carrier'
    && custody.carrierId === target.id
    && custody.carrierIdentityKey === data.predationIdentityKey);
}

function compareEntityIds(a, b) {
  const an = Number(a && a.id);
  const bn = Number(b && b.id);
  if (Number.isFinite(an) && Number.isFinite(bn) && an !== bn) return an - bn;
  return String(a && a.id).localeCompare(String(b && b.id));
}

function selectedFreightCarrier(live, state, allowDead = false) {
  if (!live || !live.data || !state || !state.entities) return null;
  const id = live.data.predationTargetId;
  const identity = live.data.predationTargetIdentityKey;
  const entity = id == null ? null : state.entities.get(id);
  if (!entity || (!allowDead && entity.alive === false) || live.roles[id] !== 'hauler') return null;
  const data = entity.data || {};
  if (!identity || data.predationIdentityKey !== identity
    || data.freightCustodyCarrierIdentityKey !== identity
    || entity[FREIGHT_CARRIER_INSTANCE] !== identity) return null;
  return entity;
}

function selectedFreightRaider(live, state, allowDead = false) {
  if (!live || !live.data || !state || !state.entities) return null;
  const id = live.data.predationRaiderId;
  const identity = live.data.predationRaiderIdentityKey;
  const entity = id == null ? null : state.entities.get(id);
  if (!entity || (!allowDead && entity.alive === false) || live.roles[id] !== 'raider') return null;
  const data = entity.data || {};
  if (!identity || data.freightCustodyRaiderIdentityKey !== identity
    || entity[FREIGHT_RAIDER_INSTANCE] !== identity) return null;
  return entity;
}

function authoredManifestLine(carrier) {
  const manifest = carrier && carrier.data && carrier.data.cargoManifest;
  if (!manifest || typeof manifest.manifestId !== 'string' || !manifest.manifestId
    || typeof manifest.freighterKey !== 'string' || !manifest.freighterKey
    || !Array.isArray(manifest.lines)) return null;
  const lines = manifest.lines.filter((line) => (
    line && typeof line.commodityId === 'string' && line.commodityId && Number(line.qty) > 0
  ));
  if (!lines.length || lines.some((line) => line.commodityId !== lines[0].commodityId)) return null;
  const qty = lines.reduce((sum, line) => sum + Math.max(0, Math.floor(Number(line.qty) || 0)), 0);
  if (qty <= 0) return null;
  return { manifest, commodityId: lines[0].commodityId, qty };
}

// PQ-047 residual — the raid's selected carrier. Identity stamps on the entity can be wiped by a
// predation clear, but live.data.predationTargetId survives it; the squadKill routing uses the same
// live field, so selection is judged by exactly that field.
function isSelectedFreightCarrier(live, carrier) {
  return !!(live && live.data && carrier
    && live.data.predationTargetId === carrier.id);
}

// PQ-047 residual — a second custody-stamped hauler (an authored multi-hauler predation convoy)
// keeps its custody record beside, never in, the single slot the whole custody stack reads. The
// selected carrier's ledger stays byte-identical; the side ledger exists so the side hauler's
// death can spill through the same writer without displacing the raid's live record.
function sideFreightCustodyRecord(live, carrier) {
  // the stamp's own key is canonical: store and lookup read the same field, so the two can never
  // diverge into a silent overwrite (the predation key and stamp key agree by construction, but
  // only one of them should name the slot)
  const key = carrier && carrier.data && carrier.data.freightCustody
    && carrier.data.freightCustody.carrierIdentityKey;
  if (key == null || !live.data.freightSideCustody) return null;
  return live.data.freightSideCustody[key] || null;
}

function ensureFreightCargoCustody(d, live, state, carrier) {
  const sideCarrier = !isSelectedFreightCarrier(live, carrier)
    && !!(carrier && carrier.data && carrier.data.freightCustody
      && carrier.data.freightCustody.carrierIdentityKey != null);
  const existing = sideCarrier
    ? sideFreightCustodyRecord(live, carrier)
    : live.data.freightCargoCustody;
  // one canonical identity per path: the slot reads the predation stamp, the side ledger reads
  // the freight stamp it was minted under — the two agree by construction, and the store key,
  // the lookup key and this match key can never silently diverge
  const carrierIdentityKey = sideCarrier
    ? carrier.data.freightCustody.carrierIdentityKey
    : carrier.data.predationIdentityKey;
  if (existing) {
    return existing.carrierId === carrier.id
      && existing.carrierIdentityKey === carrierIdentityKey
      && existing.manifestId === carrier.data.cargoManifest?.manifestId
      ? existing
      : null;
  }
  const source = authoredManifestLine(carrier);
  if (!source) return null;
  const custodyId = `${source.manifest.manifestId}:custody:${carrierIdentityKey}`;
  const now = d.now();
  const civilianOwner = carrier.team === 2
    && carrier.data.predationRole === 'manifest_carrier'
    && carrier.data.freightCustody?.status === 'carrier';
  const record = {
    version: 1,
    custodyId,
    receiptId: `${custodyId}:receipt`,
    encounterId: live.id,
    carrierId: carrier.id,
    carrierIdentityKey,
    raiderId: live.data.predationRaiderId,
    raiderIdentityKey: live.data.predationRaiderIdentityKey,
    manifestId: source.manifest.manifestId,
    freighterKey: source.manifest.freighterKey,
    commodityId: source.commodityId,
    legalOwnerKind: civilianOwner ? 'civilian' : 'other',
    legalOwnerStableId: civilianOwner ? source.manifest.freighterKey : null,
    legalOwnerFactionId: civilianOwner && typeof carrier.factionId === 'string'
      ? carrier.factionId
      : null,
    lawTheftReportId: null,
    lawTheftCausalTick: null,
    lawTheftIncidentReceiptId: null,
    initialQty: source.qty,
    carrierQty: source.qty,
    playerCollectedQty: 0,
    raiderSecuredQty: 0,
    stationRecoveredQty: 0,
    deliveredQty: 0,
    lostQty: 0,
    pods: [],
    nextPodIndex: 0,
    respillSeq: 0,
    // FIGHT-15 — the loot sweep. Null until the raid's escort wing is observed cleared; the
    // surviving raider-role hulls then join the one designated thief on the spill: approach a
    // pod, collect through this same custody writer, depart with the take. Escapees and
    // persistence ownership are per-sweeper maps keyed on the entity id.
    hadEscortWing: null,
    sweepStartedAt: null,
    sweepEscapees: null,
    sweepPersistenceOwned: null,
    disableSpilled: false,
    deathSpilled: false,
    spillWindowClosed: false,
    carrierDead: false,
    carrierAbandoned: false,
    carrierRecovered: false,
    carrierArrived: false,
    carrierDestructionPending: false,
    raiderDead: false,
    raiderEscaped: false,
    raiderRecoveryClosed: false,
    carrierPersistenceOwned: false,
    raiderPersistenceOwned: false,
    terminal: false,
    receiptEmitted: false,
    lossAccountedQty: 0,
    startedAt: now,
    deadlineAt: now + FREIGHT_CUSTODY_WINDOW_S,
    escapeStartedAt: null,
    escapeDeadlineAt: null,
    escapeRadius: FREIGHT_RAIDER_ESCAPE_R,
    escapeOrigin: null,
    escapeTarget: null,
    transitionSeq: 0,
  };
  if (sideCarrier) {
    // The side hauler is already dead when this record opens: there is no custody window left to
    // keep a hull present for, so no persistence claim — the spilled pods carry the freight.
    // Side ledgers are runtime-transient: the durable open-custody channel would evict a real
    // envelope under its cap, and a restore would promote a side record into the raid's slot.
    record.sideCustody = true;
    const map = live.data.freightSideCustody
      || (live.data.freightSideCustody = {});
    map[carrierIdentityKey] = record;
  } else {
    record.carrierPersistenceOwned = claimFreightCustodyPersistence(carrier, record, 'carrier');
    live.data.freightCargoCustody = record;
  }
  return record;
}

function splitFreightQty(qty, slots) {
  const count = Math.max(0, Math.min(slots | 0, qty | 0));
  if (!count) return [];
  const base = Math.floor(qty / count);
  const extra = qty % count;
  return Array.from({ length: count }, (_, index) => base + (index < extra ? 1 : 0));
}

function updateCarrierManifest(record, carrier) {
  const manifest = carrier && carrier.data && carrier.data.cargoManifest;
  if (!manifest || manifest.manifestId !== record.manifestId || manifest.freighterKey !== record.freighterKey) return false;
  let assigned = false;
  for (const line of manifest.lines || []) {
    if (!line || line.commodityId !== record.commodityId) continue;
    line.qty = assigned ? 0 : record.carrierQty;
    assigned = true;
  }
  if (!assigned && record.carrierQty > 0) return false;
  manifest.totalQty = record.carrierQty;
  const custody = carrier.data.freightCustody;
  if (custody && custody.manifestId === record.manifestId
    && custody.carrierIdentityKey === record.carrierIdentityKey) {
    custody.status = record.carrierQty > 0 ? 'carrier' : 'spilled';
    custody.carrierId = carrier.id;
  }
  return true;
}

function claimFreightCustodyPersistence(entity, record, role) {
  if (!entity || !record) return false;
  const alreadyPersistent = entity.flags && entity.flags.persistent === true;
  // surrenderRecovery is registered first in production and may be the owner that made this
  // disabled carrier persistent. Adopt that exact owned flag before installing our handoff marker;
  // an unrelated pre-persistent actor (including a C annotation with ownedPersistent=false) stays
  // externally owned and must not have its persistence cleared by freight custody later.
  const adoptsCivilianRecoveryPersistence = alreadyPersistent
    && activeCivilianRecoveryOwnsPersistence(entity);
  entity.flags = entity.flags || {};
  entity.flags.persistent = true;
  const data = entity.data || (entity.data = {});
  data.freightCustodyPersistence = { custodyId: record.custodyId, role };
  return !alreadyPersistent || adoptsCivilianRecoveryPersistence;
}

function activeCivilianRecoveryOwnsPersistence(entity) {
  const annotation = entity && entity.data && entity.data.surrenderRecovery;
  return !!(annotation && annotation.recoveryKind === 'civilian_disabled'
    && annotation.ownedPersistent === true
    && annotation.phase !== 'lost' && annotation.phase !== 'recovered');
}

function freightActorPlayerOwned(state, entity) {
  if (!entity) return false;
  if (entity.id === state?.playerId) return true;
  const vesselId = entity.data.vesselId;
  return typeof vesselId === 'string' && vesselId.length > 0
    && !!state?.player?.ownedShips?.some(ship => ship.vesselId === vesselId);
}

function releaseFreightCustodyPersistence(entity, record, owned, state) {
  if (!entity || !record) return false;
  const data = entity.data || {};
  const marker = data.freightCustodyPersistence;
  if (marker && marker.custodyId === record.custodyId) delete data.freightCustodyPersistence;
  if (!owned || freightActorPlayerOwned(state, entity)
    || activeCivilianRecoveryOwnsPersistence(entity) || !entity.flags) return false;
  delete entity.flags.persistent;
  return true;
}

function releaseFreightCustodyActors(live, state, record) {
  if (!record || !state || !state.entities) return;
  const carrier = selectedFreightCarrier(live, state, true);
  const raider = selectedFreightRaider(live, state, true);
  releaseFreightCustodyPersistence(carrier, record, record.carrierPersistenceOwned, state);
  releaseFreightCustodyPersistence(raider, record, record.raiderPersistenceOwned, state);
  record.carrierPersistenceOwned = false;
  record.raiderPersistenceOwned = false;
  // Loot-sweep survivors holding pods claimed persistence per hull; custody closing releases
  // each still-owned claim. Escapees already deleted their entries (and keep their mark).
  const sweepOwned = record.sweepPersistenceOwned;
  if (sweepOwned) {
    record.sweepPersistenceOwned = null;
    for (const key of Object.keys(sweepOwned)) {
      releaseFreightCustodyPersistence(state.entities.get(Number(key)), record, sweepOwned[key] === true, state);
    }
  }
}

/**
 * SF-157 — a clean getaway is a trail, not a reset. The escaped raider hands its take to the
 * durable ai.stolenLoot bag — the same shape a cleared ambient raid writes
 * (clearAmbientPredationBinding), so the generic kill/pressure paths in ambientPredation.js
 * respill it later with victim/manifest provenance — and keeps the flags.persistent mark the
 * custody stack already gave it while it held the cargo. The thief stays a real body on its
 * finite escape leg: findable again by returning to the scene, shedding freight under pursuit
 * fire, spilling the take on a later kill. No marker or ledger tracks it — the trail is
 * physical, and a save/shelf boundary keeps the loot on the thief's own ai bag.
 *
 * This replaces the older release-and-despawn exit, under which the secured cargo ceased to
 * exist the moment the leash crossed. Custody accounting is unchanged: the record still books
 * the escaped qty once via accountFreightDiversion at finish.
 */
function releaseEscapedFreightRaider(live, record, raider) {
  if (!raider || raider.alive === false || !raider.data) return false;
  const data = raider.data;
  const ai = data.ai || (data.ai = {});
  const secured = record.pods
    .filter((pod) => pod.status === 'raider_secured')
    .map((pod) => ({ commodityId: record.commodityId, qty: Math.floor(Number(pod.qty) || 0) }))
    .filter((line) => line.qty > 0);
  if (secured.length) {
    const loot = ai.stolenLoot && typeof ai.stolenLoot === 'object' ? ai.stolenLoot : null;
    const lines = loot && Array.isArray(loot.lines) ? loot.lines : [];
    for (const line of secured) {
      const existing = lines.find((row) => row.commodityId === line.commodityId);
      if (existing) existing.qty += line.qty;
      else lines.push(line);
    }
    ai.stolenLoot = {
      lines,
      // Ambient shape: victimId is the carrier's entity id when known; the stable custody
      // identity key is the fallback so provenance still names the victim it came off.
      victimId: record.carrierId != null ? record.carrierId
        : (record.carrierIdentityKey != null ? record.carrierIdentityKey
          : (loot && loot.victimId != null ? loot.victimId : null)),
      manifestId: record.manifestId || (loot && loot.manifestId) || null,
    };
  }
  // Custody's claim is settled; the body's own persistence stays on. Only the custody marker
  // and the escape despawn timer leave — the thief now rides the ordinary actor lifecycle.
  if (data.freightCustodyPersistence && data.freightCustodyPersistence.custodyId === record.custodyId) {
    delete data.freightCustodyPersistence;
  }
  if (data.despawnAt != null) delete data.despawnAt;
  // The raid binding is over. Strip encounter/roster membership so resolve/abort/despawnAll and
  // the save/sector lifecycle sweeps treat the thief as a free actor again, and so the terminal
  // record can never rebind it. The FLEE doctrine already stamped still runs its finite leg;
  // when it lapses, ordinary AI resumes — exactly like a released ambient raider.
  delete data.predationEncounterId;
  delete data.predationRole;
  delete data.predationIdentityKey;
  delete data.freightCustodyRaiderIdentityKey;
  ai.predationStatus = 'cleared';
  ai.predationEndReason = 'escaped';
  delete ai.predationTargetId;
  delete ai.predationTargetIdentityKey;
  delete ai.predationObjective;
  delete ai.predationLeashRadius;
  const rosterIndex = live.ids.indexOf(raider.id);
  if (rosterIndex !== -1) live.ids.splice(rosterIndex, 1);
  if (live.roles) delete live.roles[raider.id];
  return true;
}

// ══════════════════════════════════════════════════════════════════════════════════════════════
// FIGHT-15 — the loot sweep. The escort wing is the only thing standing between the surviving
// raiders and the spill: while it lives the raider squad fights, the moment it is cleared every
// survivor stops fighting and starts hauling. The sweep is not a second custody path — each
// sweeper approaches a pod and collects through the one freight-custody writer above, its take
// held by its own hull (securedById), its respill and escape following the same rules as the
// designated thief's.
// ══════════════════════════════════════════════════════════════════════════════════════════════

function freightLootSweepEligible(d, live, record) {
  if (!record || record.terminal) return false;
  if (record.hadEscortWing == null) {
    // Roles survive a member's death (squadKill reads them after), so the roster still names
    // the escort wing it spawned with even after the last escort is gone. Persisted on the
    // record so a save/restore cycle — whose rebound roster holds only custody actors — keeps
    // the same answer.
    record.hadEscortWing = !!(live.roles && Object.values(live.roles).includes('escort'));
  }
  if (!record.hadEscortWing) return false;
  return d.aliveCount(live, 'escort') === 0;
}

function freightSweeperForCollector(live, state, record, collectorId) {
  if (collectorId == null || collectorId === live.data.predationRaiderId || !record || !state) return null;
  // The sweep is runtime-transient like the side ledger: the durable envelope only promises
  // carrier, designated thief, and spill. A restored record carries no sweepStartedAt — stale
  // sweeper marks on a persisted hull then admit nobody, and its held pods read as the thief's.
  if (record.sweepStartedAt == null) return null;
  if (record.sweepEscapees && record.sweepEscapees[collectorId] === true) return null;
  const entity = state.entities && state.entities.get(collectorId);
  const data = entity && entity.data;
  if (!entity || entity.alive === false || entity.type !== 'ship' || !data
    || freightActorPlayerOwned(state, entity)) return null;
  if (data.freightSweeperCustodyId !== record.custodyId || data.freightSweeperKey == null) return null;
  if (live.roles && live.roles[collectorId] !== 'raider') return null;
  return entity;
}


const FREIGHT_CONTROL_LEASES = new WeakMap();

// Only doctrine submitted by this custody owner receives a process-local control lease.
function setFreightCustodyDoctrine(d, entity, values) {
  const previous = FREIGHT_CONTROL_LEASES.get(entity);
  if (previous && previous.port && previous.token) previous.port.cancelActivity(previous.token);
  const ai = setEntityDoctrine(entity, values);
  const port = d.helpers && d.helpers.aiManeuver;
  const token = port && typeof port.claimActivity === 'function' ? port.claimActivity(entity, ai.activity) : null;
  FREIGHT_CONTROL_LEASES.set(entity, { ai, activity: ai.activity, generation: entity.occupantGeneration,
    body: entity.physicsBody,
    passive: ai.passive, status: ai.predationStatus, port, token });
  return ai;
}

export function captureFreightCustodyControl(state, entity) {
  const own = entity && FREIGHT_CONTROL_LEASES.get(entity);
  if (!own) return null;
  return () => releaseFreightCustodyControl(state, entity, own);
}

function releaseFreightCustodyControl(state, entity, own) {
  if (!own || FREIGHT_CONTROL_LEASES.get(entity) !== own || !freightActorPlayerOwned(state, entity) || state.entities.get(entity.id) !== entity || entity.occupantGeneration !== own.generation
    || entity.physicsBody !== own.body) return false;
  if (own.port && own.token) own.port.cancelActivity(own.token);
  // Do not clear intent or write a neutral physics packet: either may belong to a later owner.
  if (entity.data.ai === own.ai && own.ai.activity === own.activity) {
    own.ai.activity = null;
    if (own.ai.passive === own.passive) own.ai.passive = true;
    if (own.ai.predationStatus === own.status) delete own.ai.predationStatus;
  }
  FREIGHT_CONTROL_LEASES.delete(entity);
  return true;
}

function beginFreightLootSweep(d, live, state, record, now) {
  record.sweepStartedAt = now;
  const raiderRole = live.plan && live.plan.predation && live.plan.predation.raiderRole || 'raider';
  const survivors = d.entsOf(live, raiderRole).filter((entity) => {
    if (!entity || entity.id === live.data.predationRaiderId || !entity.data) return false;
    if (entity.data.freightSweeperCustodyId != null || freightActorPlayerOwned(state, entity)) return false;
    // A surrendered hull stays surrendered — it is nobody's survivor. Any other stand-down is
    // exactly what the cleared screen undoes: the survivor turns back for the spill.
    const ai = entity.data.ai;
    const phase = entity.data.pirateDisengage && entity.data.pirateDisengage.phase;
    return !(ai && ai.fsm === 'surrender') && phase !== 'surrender';
  });
  for (const sweeper of survivors) {
    const data = sweeper.data;
    const ai = data.ai || (data.ai = {});
    data.freightSweeperCustodyId = record.custodyId;
    data.freightSweeperKey = data.predationIdentityKey || `${record.custodyId}:sweep:${sweeper.id}`;
    // Undo whichever stand-down the raid already stamped (predation target-disabled, morale
    // flee): the sweep is the new order and isPirateDisengaged must not keep telling targetting
    // and threat systems this hull is leaving.
    ai.fsm = null;
    ai.passive = false;
    ai.pirateDisengaged = false;
    ai.motiveSatisfied = false;
    delete ai.disengageUntil;
    delete data.pirateDisengage;
    ai.predationStatus = 'loot_sweep';
  }
  d.emit('freight:lootSweepStarted', {
    encounterId: live.id,
    custodyId: record.custodyId,
    reason: 'escort_cleared',
    sweeperIds: survivors.map((entity) => entity.id),
    t: now,
  });
}

function resumeFreightSweeperRaidDoctrine(d, live, state, sweeper) {
  const data = sweeper.data;
  const ai = data.ai || (data.ai = {});
  if (ai.predationStatus === 'raid_resume') return;
  ai.passive = false;
  ai.predationStatus = 'raid_resume';
  const carrier = live.data.predationTargetId != null ? state.entities.get(live.data.predationTargetId) : null;
  setEntityDoctrine(sweeper, {
    activity: {
      kind: ActivityKind.ATTACK_RUN,
      reason: `${live.shapeId}:raid_resume`,
      anchor: live.anchor,
      leashRadius: Math.max(700, Number(live.plan.predation && live.plan.predation.leashRadius) || 2600),
      startedTick: state.tick | 0,
      targetId: carrier && carrier.alive !== false ? carrier.id : null,
      encounterId: live.id,
    },
    roe: RulesOfEngagement.WEAPONS_FREE,
  });
}

function beginFreightSweeperEscape(d, live, state, record, sweeper, now) {
  const data = sweeper.data;
  if (!data || (data.freightSweepEscape && data.freightSweepEscape.target)) return;
  const rng = d.stream(live, `freight-sweep-escape:${sweeper.id}`);
  let dx = sweeper.pos.x - (live.anchor && live.anchor.x || 0);
  let dz = sweeper.pos.z - (live.anchor && live.anchor.z || 0);
  let len = Math.hypot(dx, dz);
  if (!(len > 0.001)) {
    const angle = rng() * Math.PI * 2;
    dx = Math.cos(angle); dz = Math.sin(angle); len = 1;
  }
  const escapeRadius = FREIGHT_RAIDER_ESCAPE_R;
  const target = {
    x: sweeper.pos.x + dx / len * escapeRadius * 1.25,
    z: sweeper.pos.z + dz / len * escapeRadius * 1.25,
  };
  data.freightSweepEscape = {
    origin: { x: sweeper.pos.x, z: sweeper.pos.z },
    target,
    radius: escapeRadius,
    startedAt: now,
  };
  const ai = data.ai || (data.ai = {});
  ai.passive = false;
  ai.predationStatus = 'loot_sweep_escape';
  setFreightCustodyDoctrine(d, sweeper, {
    activity: {
      kind: ActivityKind.FLEE,
      reason: `${live.shapeId}:freight_sweep_escape`,
      anchor: target,
      leashRadius: escapeRadius * 1.5,
      startedTick: state.tick | 0,
      deadlineTick: (state.tick | 0) + Math.ceil(FREIGHT_RAIDER_ESCAPE_S * 60),
      encounterId: live.id,
    },
    roe: RulesOfEngagement.HOLD_FIRE,
  });
}

/**
 * A sweeper's clean getaway books exactly like the designated thief's: the take moves onto its
 * durable ai.stolenLoot bag (so the generic kill/pressure paths respill it later), the custody
 * marker and roster membership leave, and the hull rides the ordinary actor lifecycle. The pods
 * keep their raider_secured line — the record's terminal accounting still books the take once.
 */
function releaseEscapedFreightSweeper(d, live, record, sweeper) {
  if (!sweeper || sweeper.alive === false || !sweeper.data) return false;
  const data = sweeper.data;
  const ai = data.ai || (data.ai = {});
  const secured = record.pods
    .filter((pod) => pod.status === 'raider_secured' && pod.securedById === sweeper.id)
    .map((pod) => ({ commodityId: record.commodityId, qty: Math.floor(Number(pod.qty) || 0) }))
    .filter((line) => line.qty > 0);
  if (secured.length) {
    const loot = ai.stolenLoot && typeof ai.stolenLoot === 'object' ? ai.stolenLoot : null;
    const lines = loot && Array.isArray(loot.lines) ? loot.lines : [];
    for (const line of secured) {
      const existing = lines.find((row) => row.commodityId === line.commodityId);
      if (existing) existing.qty += line.qty;
      else lines.push(line);
    }
    ai.stolenLoot = {
      lines,
      victimId: record.carrierId != null ? record.carrierId
        : (record.carrierIdentityKey != null ? record.carrierIdentityKey
          : (loot && loot.victimId != null ? loot.victimId : null)),
      manifestId: record.manifestId || (loot && loot.manifestId) || null,
    };
  }
  // Like the escaped thief: the custody marker leaves, the flags.persistent mark the sweep
  // gave the hull stays — the trail on this sweeper is physical too.
  if (data.freightCustodyPersistence && data.freightCustodyPersistence.custodyId === record.custodyId) {
    delete data.freightCustodyPersistence;
  }
  if (record.sweepPersistenceOwned) delete record.sweepPersistenceOwned[sweeper.id];
  delete data.freightSweeperKey;
  delete data.freightSweeperCustodyId;
  delete data.freightSweepEscape;
  delete data.predationEncounterId;
  delete data.predationRole;
  delete data.predationIdentityKey;
  ai.predationStatus = 'cleared';
  ai.predationEndReason = 'sweep_escaped';
  delete ai.predationTargetId;
  delete ai.predationTargetIdentityKey;
  delete ai.predationObjective;
  delete ai.predationLeashRadius;
  const rosterIndex = live.ids.indexOf(sweeper.id);
  if (rosterIndex !== -1) live.ids.splice(rosterIndex, 1);
  if (live.roles) delete live.roles[sweeper.id];
  return true;
}

function tickFreightLootSweep(d, live, state, record, now) {
  const raiderRole = live.plan && live.plan.predation && live.plan.predation.raiderRole || 'raider';
  const escapees = record.sweepEscapees || (record.sweepEscapees = {});
  const sweepers = d.entsOf(live, raiderRole).filter((entity) => (
    entity && entity.id !== live.data.predationRaiderId
      && entity.data && entity.data.freightSweeperCustodyId === record.custodyId
      && escapees[entity.id] !== true
  ));
  if (!sweepers.length) return;
  const livePods = record.pods
    .filter((pod) => pod.status === 'live')
    .map((pod) => ({ pod, entity: podEntityForRecord(state, record, pod) }))
    .filter((entry) => entry.entity);
  const leash = Math.max(700, Number(live.plan.predation && live.plan.predation.leashRadius) || 2600);
  const claimed = new Set();
  for (const sweeper of sweepers) {
    const data = sweeper.data;
    const ai = freightActorPlayerOwned(state, sweeper) ? data.ai : (data.ai || (data.ai = {}));
    const securedQty = freightHeldQty(record, sweeper.id);
    const escape = data.freightSweepEscape;
    if (freightActorPlayerOwned(state, sweeper)) {
      if (record.sweepPersistenceOwned) record.sweepPersistenceOwned[sweeper.id] = false;
      if (securedQty > 0) respillFreightFromRaider(d, live, state, record, sweeper, 'sweeper_player_owned', sweeper.id);
      delete data.freightSweepEscape;
      continue;
    }
    if (escape && escape.target) {
      const radius = Math.max(1, Number(escape.radius) || FREIGHT_RAIDER_ESCAPE_R);
      if (Number.isFinite(escape.startedAt) && now - escape.startedAt > FREIGHT_RAIDER_ESCAPE_S) {
        // A run that cannot make the leash inside the thief's own window gives the take back:
        // same stall rule, per-hull.
        respillFreightFromRaider(d, live, state, record, sweeper, 'sweeper_escape_stalled', sweeper.id);
        delete data.freightSweepEscape;
        continue;
      }
      if (dist2(sweeper.pos.x, sweeper.pos.z, escape.origin.x, escape.origin.z) >= radius * radius) {
        escapees[sweeper.id] = true;
        releaseEscapedFreightSweeper(d, live, record, sweeper);
        d.emit('freight:sweeperEscaped', {
          encounterId: live.id,
          custodyId: record.custodyId,
          sweeperId: sweeper.id,
          qty: securedQty,
          t: now,
        });
      }
      continue;
    }
    const ineligible = freightRaiderIneligibleReason(state, sweeper);
    if (ineligible) {
      if (securedQty > 0) {
        respillFreightFromRaider(d, live, state, record, sweeper, `sweeper_${ineligible}`, sweeper.id);
      }
      continue;
    }
    // The nearest pod no earlier sweeper claimed this tick: one hull per pod, never a queue.
    let target = null;
    let best = Infinity;
    for (const entry of livePods) {
      if (claimed.has(entry.entity.id)) continue;
      const dd = dist2(sweeper.pos.x, sweeper.pos.z, entry.entity.pos.x, entry.entity.pos.z);
      if (dd < best || (dd === best && target && entry.pod.podIndex < target.pod.podIndex)) {
        best = dd;
        target = entry;
      }
    }
    if (target) {
      claimed.add(target.entity.id);
      ai.predationStatus = 'loot_sweep';
      const contactRange = Math.max(
        1,
        (Number(sweeper.radius) || 0) + (Number(target.entity.radius) || 0) - FREIGHT_RAIDER_CONTACT_PAD,
      );
      setFreightCustodyDoctrine(d, sweeper, {
        activity: {
          kind: ActivityKind.TRANSIT,
          reason: `${live.shapeId}:freight_pod_sweep`,
          anchor: target.entity.pos,
          leashRadius: leash,
          preferredRange: contactRange,
          startedTick: state.tick | 0,
          targetId: target.entity.id,
          encounterId: live.id,
        },
        roe: RulesOfEngagement.HOLD_FIRE,
      });
    } else if (securedQty > 0) {
      beginFreightSweeperEscape(d, live, state, record, sweeper, now);
    } else {
      // Nothing to carry and nothing left to grab: the survivor goes back to being a raider.
      resumeFreightSweeperRaidDoctrine(d, live, state, sweeper);
    }
  }
}

/**
 * A rostered sweeper's destruction spills only the pods riding on its own hull — the designated
 * thief's take and every other sweeper's stay put. Escaped sweepers are free actors: their take
 * already moved to stolenLoot and is none of this record's business.
 */
function freightSweeperGone(d, live, state, record, entityId) {
  if (!record || record.terminal || record.sweepStartedAt == null || entityId == null) return false;
  if (entityId === record.raiderId) return false;
  if (record.sweepEscapees && record.sweepEscapees[entityId] === true) return false;
  if (freightHeldQty(record, entityId) <= 0) return false;
  const body = state.entities && state.entities.get(entityId);
  const respilled = respillFreightFromRaider(d, live, state, record, body, 'sweeper_destroyed', entityId);
  if (respilled) publishFreightCustody(d, live, record, 'sweeper_destroyed');
  return respilled;
}

function liveFreightPodQty(record) {
  return record.pods.reduce((sum, pod) => sum + (pod.status === 'live' ? pod.qty : 0), 0);
}

function freightCustodySnapshot(record, reason, now) {
  const livePodQty = liveFreightPodQty(record);
  const accountedQty = record.carrierQty + livePodQty + record.playerCollectedQty
    + record.raiderSecuredQty + record.stationRecoveredQty + record.deliveredQty + record.lostQty;
  return {
    receiptId: record.receiptId,
    custodyId: record.custodyId,
    encounterId: record.encounterId,
    carrierId: record.carrierId,
    carrierIdentityKey: record.carrierIdentityKey,
    raiderId: record.raiderId,
    manifestId: record.manifestId,
    freighterKey: record.freighterKey,
    commodityId: record.commodityId,
    legalOwnerKind: record.legalOwnerKind,
    legalOwnerStableId: record.legalOwnerStableId,
    lawTheftIncidentReceiptId: record.lawTheftIncidentReceiptId,
    initialQty: record.initialQty,
    carrierRemainingQty: record.carrierQty,
    livePodQty,
    playerCollectedQty: record.playerCollectedQty,
    raiderSecuredQty: record.raiderSecuredQty,
    stationRecoveredQty: record.stationRecoveredQty,
    deliveredQty: record.deliveredQty,
    lostQty: record.lostQty,
    accountedQty,
    podCount: record.pods.length,
    livePodCount: record.pods.filter((pod) => pod.status === 'live').length,
    terminal: record.terminal,
    reason,
    transitionSeq: record.transitionSeq,
    t: now,
  };
}

function publishFreightCustody(d, live, record, reason, carrier = null) {
  record.transitionSeq += 1;
  if (typeof d.persistOpenFreightCustody === 'function') d.persistOpenFreightCustody(live, record);
  const snapshot = freightCustodySnapshot(record, reason, d.now());
  d.emit('freight:custodyChanged', snapshot);
  d.emit('freight:manifestRemaining', {
    encounterId: live.id,
    custodyId: record.custodyId,
    carrierId: record.carrierId,
    carrierIdentityKey: record.carrierIdentityKey,
    manifestId: record.manifestId,
    freighterKey: record.freighterKey,
    commodityId: record.commodityId,
    remainingQty: record.carrierQty,
    manifest: carrier && carrier.data && carrier.data.cargoManifest
      ? {
          manifestId: record.manifestId,
          freighterKey: record.freighterKey,
          role: carrier.data.cargoManifest.role,
          lines: carrier.data.cargoManifest.lines.map((line) => ({ ...line })),
          totalQty: carrier.data.cargoManifest.totalQty,
        }
      : null,
    reason,
    t: d.now(),
  });
  return snapshot;
}

function accountFreightDiversion(d, live, record) {
  if (!record || record.lossAccountedQty > 0) return false;
  const divertedQty = record.playerCollectedQty + record.raiderSecuredQty + record.lostQty;
  if (divertedQty <= 0) return false;
  const manifest = {
    manifestId: record.manifestId,
    freighterKey: record.freighterKey,
    role: 'hauler',
    lines: [{ commodityId: record.commodityId, qty: divertedQty }],
    totalQty: divertedQty,
  };
  if (!d.freightLoss(live, {
    manifest,
    freighterKey: record.freighterKey,
    stationId: live.data.destId,
    killerId: live.data.lossKillerId,
  })) return false;
  record.lossAccountedQty = divertedQty;
  return true;
}

function finishFreightCustody(d, live, record, outcome) {
  if (!record || record.terminal) return false;
  record.terminal = true;
  record.outcome = outcome;
  record.resolvedAt = d.now();
  if (typeof d.clearOpenFreightCustody === 'function') d.clearOpenFreightCustody(record.custodyId);
  releaseFreightCustodyActors(live, d.state, record);
  accountFreightDiversion(d, live, record);
  const snapshot = publishFreightCustody(d, live, record, outcome);
  if (!record.receiptEmitted) {
    record.receiptEmitted = true;
    d.emit('freight:custodyReceipt', { ...snapshot, outcome });
  }
  return true;
}

/**
 * PQ-047 residual — a non-selected custody-stamped hauler's ledger ends at its death spill: its
 * pods carry their own custody provenance and survive on their authored TTL (SF-150 keeps the
 * encounter's closing sweep off persistent pickups). Nothing is released or booked here —
 * releaseFreightCustodyActors resolves the selected pair by live selection, and the side carrier
 * is already gone. Open side records from a side drive-disable spill stay open on purpose:
 * the later death spill continues them through ensureFreightCargoCustody and closes them here.
 */
function finishSideFreightCustody(d, live, record) {
  if (!record || record.terminal) return false;
  record.terminal = true;
  record.outcome = 'carrier_destroyed';
  record.resolvedAt = d.now();
  if (typeof d.clearOpenFreightCustody === 'function') d.clearOpenFreightCustody(record.custodyId);
  const snapshot = publishFreightCustody(d, live, record, record.outcome);
  if (!record.receiptEmitted) {
    record.receiptEmitted = true;
    d.emit('freight:custodyReceipt', { ...snapshot, outcome: record.outcome });
  }
  return true;
}

function spawnFreightCargo(d, live, state, carrier, cause) {
  if (!live.plan.predation || live.plan.predation.enabled !== true) return false;
  const record = ensureFreightCargoCustody(d, live, state, carrier);
  if (!record || record.terminal || record.carrierQty <= 0) return false;
  if (cause === 'drive_disabled') {
    if (record.disableSpilled) return false;
    record.disableSpilled = true; // reserve before spawning; duplicate bus events cannot re-enter
  } else if (cause === 'carrier_destroyed') {
    if (record.deathSpilled) return false;
    record.deathSpilled = true;
    record.carrierDead = true;
  } else {
    return false;
  }

  const available = Math.max(0, FREIGHT_POD_LIMIT - record.pods.length);
  const requested = cause === 'drive_disabled'
    ? Math.max(1, Math.floor(record.carrierQty / 2))
    : record.carrierQty;
  const chunks = splitFreightQty(requested, cause === 'drive_disabled' ? Math.min(1, available) : available);
  // seeded per custody chain, not per cause: two haulers dying the same death scatter their own
  // pods — a label shared across carriers would lay both spills on identical angles and radii
  const rng = d.stream(live, `freight-cargo:${cause}:${record.custodyId}`);
  let spawnedQty = 0;
  for (const qty of chunks) {
    const podIndex = record.nextPodIndex++;
    const podIdentity = `${record.custodyId}:pod:${podIndex}`;
    const angle = rng() * Math.PI * 2;
    const radius = (carrier.radius || 8) + 5 + rng() * 5;
    const speed = 7 + rng() * 7;
    const pod = d.spawnFreightPickup(live, {
      commodityId: record.commodityId,
      qty,
      ttlS: FREIGHT_POD_TTL_S,
      pos: {
        x: carrier.pos.x + Math.cos(angle) * radius,
        z: carrier.pos.z + Math.sin(angle) * radius,
      },
      vel: {
        x: (carrier.vel && carrier.vel.x || 0) + Math.cos(angle) * speed,
        z: (carrier.vel && carrier.vel.z || 0) + Math.sin(angle) * speed,
      },
      custody: {
        status: 'live',
        podIdentity,
        custodyId: record.custodyId,
        encounterId: live.id,
        manifestId: record.manifestId,
        freighterKey: record.freighterKey,
        carrierIdentityKey: record.carrierIdentityKey,
        commodityId: record.commodityId,
        podIndex,
        cause,
        legalOwnerStableId: record.legalOwnerStableId,
        custodySourceKind: record.legalOwnerKind === 'civilian' ? 'lawful_carrier' : 'other_carrier',
        sourceCustodianStableId: record.carrierIdentityKey,
      },
    });
    if (!pod) continue;
    Object.defineProperty(pod, FREIGHT_POD_INSTANCE, { value: podIdentity, configurable: true });
    record.pods.push({
      podIdentity,
      entityId: pod.id,
      podIndex,
      instanceSeq: 0,
      qty,
      status: 'live',
      cause,
      custodySourceKind: record.legalOwnerKind === 'civilian' ? 'lawful_carrier' : 'other_carrier',
      sourceCustodianStableId: record.carrierIdentityKey,
    });
    spawnedQty += qty;
  }
  if (spawnedQty <= 0) return false;
  record.carrierQty -= spawnedQty;
  updateCarrierManifest(record, carrier);
  // PQ-047 residual — only the selected target's loss ends the predation relation; a second
  // custody-stamped hauler spills its own cargo while the raid on the selected carrier runs on.
  const sideSpill = !isSelectedFreightCarrier(live, carrier);
  if (!sideSpill) {
    clearConvoyPredation(d, live, cause === 'carrier_destroyed' ? 'target_destroyed' : 'target_disabled');
  }
  publishFreightCustody(d, live, record, cause, carrier);
  d.emit('freight:cargoSpilled', {
    encounterId: live.id,
    custodyId: record.custodyId,
    manifestId: record.manifestId,
    carrierId: record.carrierId,
    cause,
    qty: spawnedQty,
    podCount: record.pods.length,
    t: d.now(),
  });
  if (sideSpill && cause === 'carrier_destroyed') finishSideFreightCustody(d, live, record);
  return true;
}

function podEntityForRecord(state, record, pod) {
  const entity = state.entities && state.entities.get(pod.entityId);
  const annotation = entity && entity.data && entity.data.freightCustodyPod;
  return entity && entity.alive !== false && entity.type === 'pickup'
    && entity[FREIGHT_POD_INSTANCE] === pod.podIdentity
    && annotation && annotation.podIdentity === pod.podIdentity
    && annotation.custodyId === record.custodyId
    && annotation.legalOwnerStableId === record.legalOwnerStableId
    && annotation.custodySourceKind === pod.custodySourceKind
    && annotation.sourceCustodianStableId === pod.sourceCustodianStableId
    && Math.floor(Number(annotation.qty) || 0) === pod.qty
    && Math.floor(Number(entity.data.amount) || 0) === pod.qty
    ? entity
    : null;
}

function settleFreightPod(d, live, state, record, pod, status, reason, collector) {
  if (!pod || pod.status !== 'live') return false;
  const entity = podEntityForRecord(state, record, pod);
  if (!entity) return false;
  pod.status = status;
  if (status === 'player_collected') {
    record.playerCollectedQty += pod.qty;
    if (typeof d.reportFreightTheft === 'function') d.reportFreightTheft(live, record, pod, entity);
  }
  else if (status === 'raider_secured') {
    record.raiderSecuredQty += pod.qty;
    if (collector) {
      // A loot-sweep survivor: the pod rides with ITS hull, so per-holder respill and escape
      // accounting can name the body the take is physically on. Custody stays in this record —
      // one writer — the sweeper only adds a held-by line inside it.
      pod.securedById = collector.id;
      pod.securedByIdentityKey = collector.data && collector.data.freightSweeperKey || null;
      const owned = record.sweepPersistenceOwned || (record.sweepPersistenceOwned = {});
      owned[collector.id] = claimFreightCustodyPersistence(collector, record, 'sweep_raider')
        || owned[collector.id] === true;
    } else {
      const raider = selectedFreightRaider(live, state);
      if (raider) {
        pod.securedById = raider.id;
        pod.securedByIdentityKey = raider.data && raider.data.predationIdentityKey || null;
        record.raiderId = raider.id;
        record.raiderPersistenceOwned = claimFreightCustodyPersistence(raider, record, 'secured_raider')
          || record.raiderPersistenceOwned;
      }
    }
  }
  else record.lostQty += pod.qty;
  const annotation = entity.data.freightCustodyPod;
  annotation.status = status;
  if (entity.collides !== false) bumpCollidesFlipEpoch();
  entity.collides = false;
  // T→F flip: the player_collected leg skips retireFreightPickup (which also re-keys),
  // so this is the only place the stale collidable/spatial member gets vacated.
  syncEntityCollisionIndexMembership(state && state.entityIndex, entity);
  if (entity.flags) delete entity.flags.persistent;
  if (status !== 'player_collected') d.retireFreightPickup(entity, status);
  publishFreightCustody(d, live, record, reason);
  return true;
}

function collectFreightPod(d, live, state, payload) {
  if (!payload || payload.pickupId == null) return false;
  // the pod's record lives in the raid's one slot — or, for a second custody-stamped hauler, in
  // the side ledger that hauler's own death minted. A side record is already terminal (its ledger
  // closed at the death spill) but its pods are live world objects: collection still settles its
  // bookkeeping and the lawful-theft report through the same writers (PQ-047 residual).
  let record = live.data.freightCargoCustody;
  let pod = record && !record.terminal
    ? record.pods.find((candidate) => candidate.entityId === payload.pickupId)
    : null;
  if (!pod && live.data.freightSideCustody) {
    for (const key of Object.keys(live.data.freightSideCustody)) {
      const side = live.data.freightSideCustody[key];
      const found = side && side.pods
        && side.pods.find((candidate) => candidate.entityId === payload.pickupId);
      if (found) { record = side; pod = found; break; }
    }
  }
  if (!record || !pod || (!record.sideCustody && record.terminal)) return false;
  if (pod.status !== 'live' || payload.kind !== 'cargo'
    || payload.commodityId !== record.commodityId || Math.floor(Number(payload.amount) || 0) !== pod.qty) return false;
  if (payload.collectorId === state.playerId) {
    const accepted = Number(payload.acceptedAmount);
    const rejected = Number(payload.rejectedAmount);
    if (!Number.isFinite(accepted) || !Number.isFinite(rejected)
      || Math.floor(accepted) !== accepted || Math.floor(rejected) !== rejected
      || accepted < 0 || rejected < 0 || accepted + rejected !== pod.qty) return false;
    if (accepted <= 0) return false;
    if (rejected > 0) {
      const entity = podEntityForRecord(state, record, pod);
      if (!entity) return false;
      record.playerCollectedQty += accepted;
      pod.qty = rejected;
      // The annotation on data.freightCustodyPod is a mirror of the same remainder — both
      // branches write it through writePickupRemainder (frozen-safe), never in place.
      if (typeof d.resizeFreightPickup === 'function') {
        d.resizeFreightPickup(entity, record.commodityId, rejected);
      } else {
        writePickupRemainder(entity.data, rejected);
      }
      if (typeof d.reportFreightTheft === 'function') d.reportFreightTheft(live, record, pod, entity);
      publishFreightCustody(d, live, record, 'player_partially_collected');
      return true;
    }
    return settleFreightPod(d, live, state, record, pod, 'player_collected', 'player_collected');
  }
  const raider = selectedFreightRaider(live, state);
  if (raider && payload.collectorId === raider.id && freightActorPlayerOwned(state, raider)) {
    payload.acceptedAmount = 0;
    payload.rejectedAmount = pod.qty;
    return false;
  }
  if (raider && payload.collectorId === raider.id) {
    payload.acceptedAmount = pod.qty;
    payload.rejectedAmount = 0;
    return settleFreightPod(d, live, state, record, pod, 'raider_secured', 'raider_secured');
  }
  // FIGHT-15 — a rostered loot-sweep survivor collects through the same writer: its take is
  // held by its own hull (securedById), never a second custody path.
  const sweeper = freightSweeperForCollector(live, state, record, payload.collectorId);
  if (sweeper) {
    payload.acceptedAmount = pod.qty;
    payload.rejectedAmount = 0;
    return settleFreightPod(d, live, state, record, pod, 'raider_secured', 'raider_secured', sweeper);
  }
  // Physics asks every overlapping ship through the same synchronous acceptance payload. Only the
  // exact stable raider may take manifest custody; other NPC overlaps reject the pickup so the
  // selected hull can still make real contact on a later physics step.
  payload.acceptedAmount = 0;
  payload.rejectedAmount = pod.qty;
  payload.acceptanceRetryAt = d.now() + 0.25;
  return false;
}

function freightRaiderTethered(state, entityId) {
  const playerEntity = state.entities && state.entities.get(state.playerId);
  const playerTether = state.player && state.player.tether || playerEntity && playerEntity.tether;
  if (playerTether && playerTether.active === true && playerTether.targetId === entityId) return true;
  const attachments = state.combat && state.combat.attachments && state.combat.attachments.byId;
  if (!attachments || typeof attachments !== 'object') return false;
  return Object.values(attachments).some((attachment) => (
    attachment && attachment.state === 'active'
      && (attachment.ownerId === entityId || attachment.targetId === entityId)
  ));
}

function freightRaiderIneligibleReason(state, raider) {
  if (!raider) return 'identity_lost';
  if (freightActorPlayerOwned(state, raider)) return 'player_owned';
  if (raider.alive === false) return 'destroyed';
  if (raider.disabled === true) return 'drive_disabled';
  const runtime = state.combat && state.combat.entities && state.combat.entities[String(raider.id)];
  const drive = runtime && runtime.subsystems && runtime.subsystems.subsystem_drive;
  if (runtime && runtime.capabilities && runtime.capabilities.drive === false
    || drive && drive.effectiveDisabled === true) return 'drive_disabled';
  if (freightRaiderTethered(state, raider.id)) return 'tethered';
  return null;
}

function freightHeldQty(record, holderId) {
  return record.pods.reduce((sum, pod) => {
    if (pod.status !== 'raider_secured') return sum;
    // securedById is stamped at collect; pods from records older than the sweep carry no holder
    // line and belong to the designated raider by definition.
    const held = pod.securedById != null ? pod.securedById === holderId : holderId === record.raiderId;
    return sum + (held ? pod.qty : 0);
  }, 0);
}

function respillFreightFromRaider(d, live, state, record, raider, reason, holderId) {
  if (!record || record.terminal || record.raiderSecuredQty <= 0) return false;
  // The holder defaults to the designated raider so every pre-sweep callsite keeps its exact
  // contract; a loot-sweep survivor respills only the pods riding on its own hull.
  const holder = holderId != null ? holderId
    : (raider && raider.id != null ? raider.id : record.raiderId);
  // Escaped cargo is gone with ITS holder: once the leash crossing settles a theft no later
  // event (drive disable inside the despawn window, entityGone) may respawn it — but another
  // sweeper's take still rides this record.
  if (holder === record.raiderId ? record.raiderEscaped
      : (record.sweepEscapees && record.sweepEscapees[holder] === true)) return false;
  const secured = record.pods
    .filter((pod) => pod.status === 'raider_secured'
      && (pod.securedById != null ? pod.securedById === holder : holder === record.raiderId))
    .sort((a, b) => a.podIndex - b.podIndex);
  if (!secured.length) return false;
  const liveCount = record.pods.filter((pod) => pod.status === 'live').length;
  const slots = Math.max(0, FREIGHT_POD_LIMIT - liveCount);
  if (slots <= 0) return false;
  const sourcePos = raider && raider.pos || record.raiderLastPos || live.anchor || { x: 0, z: 0 };
  const sourceVel = raider && raider.vel || { x: 0, z: 0 };
  const respillSeq = record.respillSeq++;
  const rng = d.stream(live, `freight-cargo:raider-respill:${respillSeq}:${reason}`);
  let respilledQty = 0;
  let respilledCount = 0;
  for (const podRecord of secured.slice(0, slots)) {
    const instanceSeq = Math.max(0, Number(podRecord.instanceSeq) || 0) + 1;
    const podIdentity = `${record.custodyId}:pod:${podRecord.podIndex}:instance:${instanceSeq}`;
    const angle = rng() * Math.PI * 2;
    const radius = (raider && raider.radius || 8) + 5 + rng() * 5;
    const speed = 7 + rng() * 7;
    const entity = d.spawnFreightPickup(live, {
      commodityId: record.commodityId,
      qty: podRecord.qty,
      ttlS: FREIGHT_POD_TTL_S,
      pos: {
        x: sourcePos.x + Math.cos(angle) * radius,
        z: sourcePos.z + Math.sin(angle) * radius,
      },
      vel: {
        x: (sourceVel.x || 0) + Math.cos(angle) * speed,
        z: (sourceVel.z || 0) + Math.sin(angle) * speed,
      },
      custody: {
        status: 'live',
        podIdentity,
        custodyId: record.custodyId,
        encounterId: live.id,
        manifestId: record.manifestId,
        freighterKey: record.freighterKey,
        carrierIdentityKey: record.carrierIdentityKey,
        commodityId: record.commodityId,
        podIndex: podRecord.podIndex,
        cause: reason,
        legalOwnerStableId: record.legalOwnerStableId,
        custodySourceKind: 'hostile_raider',
        sourceCustodianStableId: record.raiderIdentityKey,
      },
    });
    if (!entity) continue;
    Object.defineProperty(entity, FREIGHT_POD_INSTANCE, { value: podIdentity, configurable: true });
    podRecord.entityId = entity.id;
    podRecord.podIdentity = podIdentity;
    podRecord.instanceSeq = instanceSeq;
    podRecord.status = 'live';
    podRecord.cause = reason;
    podRecord.custodySourceKind = 'hostile_raider';
    podRecord.sourceCustodianStableId = record.raiderIdentityKey;
    record.raiderSecuredQty -= podRecord.qty;
    respilledQty += podRecord.qty;
    respilledCount++;
  }
  if (respilledQty <= 0) return false;
  record.raiderSecuredQty = Math.max(0, record.raiderSecuredQty);
  if (holder === record.raiderId) {
    if (record.raiderSecuredQty === 0) {
      releaseFreightCustodyPersistence(raider, record, record.raiderPersistenceOwned, state);
      record.raiderPersistenceOwned = false;
    }
    record.escapeStartedAt = null;
    record.escapeDeadlineAt = null;
    record.escapeOrigin = null;
    record.escapeTarget = null;
  } else if (freightHeldQty(record, holder) === 0) {
    const ownedMap = record.sweepPersistenceOwned || {};
    releaseFreightCustodyPersistence(raider, record, ownedMap[holder] === true, state);
    delete ownedMap[holder];
  }
  if (reason === 'raider_escape_stalled' || reason === 'custody_timeout_respill') {
    record.raiderRecoveryClosed = true;
  }
  if (raider && raider.alive !== false && raider.data && !freightActorPlayerOwned(state, raider)) {
    const ai = raider.data.ai || (raider.data.ai = {});
    ai.passive = true;
    ai.predationStatus = 'cargo_respilled';
    setFreightCustodyDoctrine(d, raider, {
      activity: {
        kind: ActivityKind.DISENGAGE,
        reason: `${live.shapeId}:freight_${reason}`,
        anchor: sourcePos,
        leashRadius: Math.max(700, Number(live.plan.predation && live.plan.predation.leashRadius) || 2600),
        startedTick: state.tick | 0,
        targetId: null,
        encounterId: live.id,
      },
      roe: RulesOfEngagement.HOLD_FIRE,
    });
  }
  publishFreightCustody(d, live, record, reason);
  d.emit('freight:cargoSpilled', {
    encounterId: live.id,
    custodyId: record.custodyId,
    manifestId: record.manifestId,
    carrierId: record.carrierId,
    raiderId: record.raiderId,
    holderId: holder,
    cause: reason,
    qty: respilledQty,
    podCount: liveCount + respilledCount,
    t: d.now(),
  });
  return true;
}

function beginFreightRaiderEscape(d, live, state, record, raider) {
  if (record.escapeStartedAt != null) return;
  const rng = d.stream(live, 'freight-raider-escape');
  let dx = raider.pos.x - (live.anchor && live.anchor.x || 0);
  let dz = raider.pos.z - (live.anchor && live.anchor.z || 0);
  let len = Math.hypot(dx, dz);
  if (!(len > 0.001)) {
    const angle = rng() * Math.PI * 2;
    dx = Math.cos(angle); dz = Math.sin(angle); len = 1;
  }
  const escapeRadius = FREIGHT_RAIDER_ESCAPE_R;
  record.escapeStartedAt = d.now();
  record.escapeDeadlineAt = d.now() + FREIGHT_RAIDER_ESCAPE_S;
  record.escapeRadius = escapeRadius;
  record.escapeOrigin = { x: raider.pos.x, z: raider.pos.z };
  record.escapeTarget = {
    x: raider.pos.x + dx / len * escapeRadius * 1.25,
    z: raider.pos.z + dz / len * escapeRadius * 1.25,
  };
  const ai = raider.data.ai || (raider.data.ai = {});
  ai.passive = false;
  ai.motiveSatisfied = false;
  ai.pirateDisengaged = false;
  ai.predationStatus = 'cargo_escape';
  setFreightCustodyDoctrine(d, raider, {
    activity: {
      kind: ActivityKind.FLEE,
      reason: `${live.shapeId}:freight_custody_escape`,
      anchor: record.escapeTarget,
      leashRadius: escapeRadius * 1.5,
      startedTick: state.tick | 0,
      deadlineTick: (state.tick | 0) + Math.ceil(FREIGHT_RAIDER_ESCAPE_S * 60),
      encounterId: live.id,
    },
    roe: RulesOfEngagement.HOLD_FIRE,
  });
  publishFreightCustody(d, live, record, 'raider_escape_started');
}


function setFreightRecoveryDoctrine(d, live, state, operationalRaider, livePods) {
  if (livePods.length && operationalRaider) {
    if (live.plan.predation?.engagementOwner === 'encounter') operationalRaider.data.predationEngagementOwner = 'custody';
    const ai = operationalRaider.data.ai || (operationalRaider.data.ai = {});
    ai.passive = false;
    ai.motiveSatisfied = false;
    ai.pirateDisengaged = false;
    ai.predationStatus = 'cargo_recovery';
    livePods.sort((a, b) => {
      const ad = dist2(operationalRaider.pos.x, operationalRaider.pos.z, a.entity.pos.x, a.entity.pos.z);
      const bd = dist2(operationalRaider.pos.x, operationalRaider.pos.z, b.entity.pos.x, b.entity.pos.z);
      return ad - bd || a.pod.podIndex - b.pod.podIndex;
    });
    const nearest = livePods[0];
    const contactRange = Math.max(
      1,
      (Number(operationalRaider.radius) || 0) + (Number(nearest.entity.radius) || 0)
        - FREIGHT_RAIDER_CONTACT_PAD,
    );
    setFreightCustodyDoctrine(d, operationalRaider, {
      activity: {
        kind: ActivityKind.TRANSIT,
        reason: `${live.shapeId}:freight_pod_recovery`,
        anchor: nearest.entity.pos,
        leashRadius: Math.max(700, Number(live.plan.predation && live.plan.predation.leashRadius) || 2600),
        preferredRange: contactRange,
        startedTick: state.tick | 0,
        targetId: nearest.entity.id,
        encounterId: live.id,
      },
      roe: RulesOfEngagement.HOLD_FIRE,
    });
  }
}

function tickFreightCargoCustody(d, live, state, now) {
  const record = live.data.freightCargoCustody;
  if (!record || record.terminal) return;

  for (const pod of record.pods) {
    if (pod.status !== 'live') continue;
    const entity = podEntityForRecord(state, record, pod);
    if (!entity) {
      pod.status = 'lost';
      record.lostQty += pod.qty;
      publishFreightCustody(d, live, record, 'pod_lost');
    }
  }

  let livePods = record.pods
    .filter((pod) => pod.status === 'live')
    .map((pod) => ({ pod, entity: podEntityForRecord(state, record, pod) }))
    .filter((entry) => entry.entity);
  const raider = selectedFreightRaider(live, state, true);
  if (raider) {
    record.raiderLastPos = { x: raider.pos.x, z: raider.pos.z };
    record.raiderLastVel = { x: raider.vel && raider.vel.x || 0, z: raider.vel && raider.vel.z || 0 };
  }
  const raiderIneligible = record.raiderEscaped ? null : freightRaiderIneligibleReason(state, raider);
  if (raiderIneligible === 'player_owned') {
    record.raiderRecoveryClosed = true;
    record.raiderPersistenceOwned = false;
  }
  if (raiderIneligible === 'destroyed' || raiderIneligible === 'identity_lost') record.raiderDead = true;
  if (raiderIneligible && record.raiderSecuredQty > 0 && !record.raiderEscaped) {
    respillFreightFromRaider(d, live, state, record, raider, `raider_${raiderIneligible}`);
    livePods = record.pods
      .filter((pod) => pod.status === 'live')
      .map((pod) => ({ pod, entity: podEntityForRecord(state, record, pod) }))
      .filter((entry) => entry.entity);
  }
  const operationalRaider = !raiderIneligible && !record.raiderEscaped && !record.raiderRecoveryClosed
    ? raider
    : null;

  setFreightRecoveryDoctrine(d, live, state, operationalRaider, livePods);

  // FIGHT-15 — the escort wing was the only thing between the surviving raiders and the spill.
  // Once it is cleared each survivor joins the loot sweep beside the designated thief. The latch
  // lives on the record so a dead-but-restored encounter cannot restart it.
  if (record.sweepStartedAt == null && freightLootSweepEligible(d, live, record)) {
    beginFreightLootSweep(d, live, state, record, now);
  }
  if (record.sweepStartedAt != null) {
    tickFreightLootSweep(d, live, state, record, now);
  }

  const remainingLivePods = record.pods.some((pod) => pod.status === 'live');
  if (!remainingLivePods && record.raiderSecuredQty > 0 && operationalRaider) {
    beginFreightRaiderEscape(d, live, state, record, operationalRaider);
    const escapeRadius = Math.max(1, Number(record.escapeRadius) || FREIGHT_RAIDER_ESCAPE_R);
    const escapedLeash = dist2(
      operationalRaider.pos.x,
      operationalRaider.pos.z,
      record.escapeOrigin.x,
      record.escapeOrigin.z,
    ) >= escapeRadius * escapeRadius;
    if (!record.raiderEscaped && escapedLeash) {
      record.raiderEscaped = true;
      releaseEscapedFreightRaider(live, record, operationalRaider);
      record.raiderPersistenceOwned = false;
      d.emit('freight:raiderEscaped', {
        encounterId: live.id,
        custodyId: record.custodyId,
        raiderId: operationalRaider.id,
        qty: record.raiderSecuredQty,
        reason: 'leash',
        // SF-157 — the bounded clue, not a tracker: what was taken, who took it, and where the
        // thief was last seen headed. A listener can name the theft without ever being handed
        // a live position; the thief's own body is the only trail.
        manifestId: record.manifestId,
        freighterKey: record.freighterKey,
        commodityId: record.commodityId,
        raiderIdentityKey: record.raiderIdentityKey,
        raiderFactionId: operationalRaider.factionId || null,
        sectorId: live.sectorId || null,
        zoneId: live.zoneId || null,
        lastObservedPos: record.raiderLastPos ? { ...record.raiderLastPos } : null,
        lastObservedVel: record.raiderLastVel ? { ...record.raiderLastVel } : null,
        escapeTarget: record.escapeTarget ? { ...record.escapeTarget } : null,
        t: now,
      });
      if (record.carrierDead || record.carrierRecovered || record.carrierQty <= 0) {
        finishFreightCustody(d, live, record,
          record.playerCollectedQty > 0 || record.stationRecoveredQty > 0 ? 'split_custody' : 'raider_escaped');
      } else {
        publishFreightCustody(d, live, record, 'raider_escaped');
      }
      return;
    }
    if (!record.raiderEscaped && now >= record.escapeDeadlineAt) {
      respillFreightFromRaider(d, live, state, record, operationalRaider, 'raider_escape_stalled');
      return;
    }
  }

  if (!remainingLivePods && record.raiderSecuredQty === 0
    && (record.carrierDead || record.carrierRecovered || record.carrierAbandoned || record.carrierArrived)) {
    // A failed/partial physical spawn cannot leave cargo aboard a destroyed carrier forever.
    if (record.carrierDead && record.carrierQty > 0) {
      record.lostQty += record.carrierQty;
      record.carrierQty = 0;
      const carrier = selectedFreightCarrier(live, state, true);
      if (carrier) updateCarrierManifest(record, carrier);
    }
    finishFreightCustody(d, live, record,
      record.playerCollectedQty > 0 ? 'player_recovered' : (record.carrierRecovered ? 'lawful_recovery' : 'lost'));
    return;
  }

  if (now >= record.deadlineAt && !record.spillWindowClosed) {
    if (record.raiderSecuredQty > 0 && !record.raiderEscaped) {
      respillFreightFromRaider(d, live, state, record, operationalRaider || raider, 'custody_timeout_respill');
    }
    for (const pod of record.pods) {
      if (pod.status !== 'live') continue;
      const entity = podEntityForRecord(state, record, pod);
      pod.status = 'lost';
      record.lostQty += pod.qty;
      // VERB-11 — the custody ledger writes the freight off at the deadline, and the pod
      // leaves the encounter roster: free salvage on its own despawnAt
      // (FREIGHT_POD_TTL_S), rope-collectible after the fight ends. Keeping it rostered
      // lets the encounter's closing despawnAll sweep it with the scene (~80 s),
      // re-imposing the bound the pod TTL already replaced.
      const rosterIndex = live.ids.indexOf(pod.entityId);
      if (rosterIndex !== -1) live.ids.splice(rosterIndex, 1);
      if (live.roles) delete live.roles[pod.entityId];
      if (entity && entity.data && entity.data.freightCustodyPod) {
        entity.data.freightCustodyPod.status = 'custody_timeout';
      }
    }
    const carrier = selectedFreightCarrier(live, state, true);
    const carrierCannotContinue = record.carrierDead || record.carrierAbandoned
      || !carrier || carrier.alive === false || convoyTargetDisabled(state, carrier);
    if (carrierCannotContinue && record.carrierQty > 0) {
      record.lostQty += record.carrierQty;
      record.carrierQty = 0;
      record.carrierAbandoned = true;
      if (carrier) updateCarrierManifest(record, carrier);
    }
    record.spillWindowClosed = true;
    if (!carrierCannotContinue && record.carrierQty > 0) {
      publishFreightCustody(d, live, record, 'custody_window_closed', carrier);
      return;
    }
    finishFreightCustody(d, live, record,
      record.raiderSecuredQty > 0 ? 'raider_secured' : (record.playerCollectedQty > 0 ? 'partial_recovery' : 'timed_out'));
  }
}

function closeFreightCargoCustody(d, live, state, reason) {
  const record = live.data.freightCargoCustody;
  if (!record || record.terminal) return false;
  for (const pod of record.pods) {
    if (pod.status !== 'live') continue;
    const entity = podEntityForRecord(state, record, pod);
    pod.status = 'lost';
    record.lostQty += pod.qty;
    if (entity) d.retireFreightPickup(entity, reason);
  }
  if (record.carrierDead && record.carrierQty > 0) {
    record.lostQty += record.carrierQty;
    record.carrierQty = 0;
  }
  return finishFreightCustody(d, live, record, reason);
}

function restoreFreightCargoCustody(d, state, envelope) {
  if (!d || !state || !state.entities || !envelope || !envelope.live || !envelope.record) return null;
  const savedLive = envelope.live;
  const savedRecord = envelope.record;
  const shape = ENCOUNTERS[savedLive.shapeId];
  if (!shape || (savedLive.script !== 'convoy' && savedLive.script !== 'traderRun')) return null;
  // One entity pass builds all three match sets + the pod candidate index — the restore used
  // to pay an alive-filter allocation plus one full walk per match kind and one per live pod.
  let carrier = null, carrierCount = 0;
  let raider = null, raiderCount = 0;
  const podCandidates = new Map();
  for (const entity of state.entities.values()) {
    if (!entity || entity.alive === false) continue;
    if (entity.type === 'ship') {
      const data = entity.data || {};
      const manifest = data.cargoManifest;
      if (entity.team === 2
        && data.freightCustodyCarrierIdentityKey === savedRecord.carrierIdentityKey
        && manifest && manifest.manifestId === savedRecord.manifestId
        && manifest.freighterKey === savedRecord.freighterKey) {
        if (!carrier) carrier = entity;
        carrierCount++;
      }
      if (data.freightCustodyRaiderIdentityKey === savedRecord.raiderIdentityKey) {
        if (!raider) raider = entity;
        raiderCount++;
      }
    } else if (entity.type === 'pickup') {
      const annotation = entity.data && entity.data.freightCustodyPod;
      if (annotation && annotation.custodyId === savedRecord.custodyId) {
        const key = `${annotation.podIdentity}|${Math.floor(Number(annotation.qty) || 0)}|${Math.floor(Number(entity.data.amount) || 0)}`;
        const list = podCandidates.get(key);
        if (list) list.push(entity);
        else podCandidates.set(key, [entity]);
      }
    }
  }
  const carrierRequired = savedRecord.carrierQty > 0 && !savedRecord.carrierDead
    && !savedRecord.carrierRecovered && !savedRecord.carrierArrived && !savedRecord.carrierAbandoned;
  if (carrierCount > 1 || (carrierRequired && carrierCount !== 1)) return null;
  if (carrierCount !== 1) carrier = null;

  const raiderRequired = savedRecord.raiderSecuredQty > 0 && !savedRecord.raiderEscaped;
  if (raiderCount > 1 || (raiderRequired && raiderCount !== 1)) return null;
  if (raiderCount !== 1) raider = null;

  const podEntities = new Map();
  for (const pod of savedRecord.pods) {
    if (pod.status !== 'live') continue;
    const matches = podCandidates.get(`${pod.podIdentity}|${pod.qty}|${pod.qty}`) || [];
    if (matches.length !== 1) return null;
    podEntities.set(pod.podIdentity, matches[0]);
  }

  const record = {
    ...savedRecord,
    pods: savedRecord.pods.map((pod) => ({ ...pod })),
    escapeOrigin: savedRecord.escapeOrigin ? { ...savedRecord.escapeOrigin } : null,
    escapeTarget: savedRecord.escapeTarget ? { ...savedRecord.escapeTarget } : null,
    raiderLastPos: savedRecord.raiderLastPos ? { ...savedRecord.raiderLastPos } : null,
    raiderLastVel: savedRecord.raiderLastVel ? { ...savedRecord.raiderLastVel } : null,
    terminal: false,
    receiptEmitted: false,
  };
  const plan = {
    encounterId: envelope.encounterId,
    squadId: savedLive.squadId,
    sectorId: savedLive.sectorId,
    zoneId: savedLive.zoneId,
    zoneName: savedLive.zoneName,
    factionId: savedLive.factionId,
    variantKind: savedLive.plan.variantKind,
    predation: { ...savedLive.plan.predation },
  };
  const aggregateManifest = savedLive.data.freightManifest
    ? {
        ...savedLive.data.freightManifest,
        lines: savedLive.data.freightManifest.lines.map((line) => ({ ...line })),
      }
    : {
        manifestId: record.manifestId,
        freighterKey: record.freighterKey,
        role: 'hauler',
        lines: [{ commodityId: record.commodityId, qty: record.initialQty }],
        totalQty: record.initialQty,
      };
  const live = {
    id: envelope.encounterId,
    shapeId: savedLive.shapeId,
    script: savedLive.script,
    shape,
    plan,
    tier: shape.tier,
    deck: shape.deck,
    sectorId: savedLive.sectorId,
    zoneId: savedLive.zoneId,
    zoneName: savedLive.zoneName,
    factionId: savedLive.factionId,
    squadId: savedLive.squadId,
    anchor: savedLive.anchor ? { ...savedLive.anchor } : null,
    zoneRadius: savedLive.zoneRadius,
    phase: savedLive.phase || 'transit',
    startedAt: savedLive.startedAt,
    deadlineAt: savedLive.deadlineAt,
    ids: [],
    roles: {},
    vars: { ...savedLive.vars },
    data: {
      ...savedLive.data,
      end: savedLive.data.end ? { ...savedLive.data.end } : null,
      freightManifest: aggregateManifest,
      freightCargoCustody: record,
      predationTargetId: carrier && carrier.id,
      predationTargetIdentityKey: record.carrierIdentityKey,
      predationRaiderId: raider && raider.id,
      predationRaiderIdentityKey: record.raiderIdentityKey,
    },
    outcome: null,
    primarySaid: true,
    lastBarkAt: -1e9,
  };
  live.causality = buildEncounterCausality({
    seed: state.meta && state.meta.seed,
    encounterId: live.id,
    shapeId: live.shapeId,
    variantKind: plan.variantKind,
    sectorId: live.sectorId,
    zoneId: live.zoneId,
    zoneName: live.zoneName,
    factionId: live.factionId,
    doctrineId: plan.predation.attackerDoctrineId,
    script: live.script,
  });

  if (carrier) {
    const data = carrier.data || (carrier.data = {});
    data.predationEncounterId = live.id;
    data.predationRole = 'manifest_carrier';
    data.predationIdentityKey = record.carrierIdentityKey;
    data.freightCustodyCarrierIdentityKey = record.carrierIdentityKey;
    if (plan.predation.engagementOwner === 'encounter') data.predationEngagementOwner = 'custody';
    data.freightCustody = data.freightCustody || {};
    Object.assign(data.freightCustody, {
      status: record.carrierQty > 0 ? 'carrier' : (record.carrierArrived ? 'delivered' : 'spilled'),
      carrierId: carrier.id,
      carrierIdentityKey: record.carrierIdentityKey,
      encounterId: live.id,
      manifestId: record.manifestId,
    });
    Object.defineProperty(carrier, FREIGHT_CARRIER_INSTANCE, {
      value: record.carrierIdentityKey,
      configurable: true,
    });
    claimFreightCustodyPersistence(carrier, record, 'carrier');
    if (freightActorPlayerOwned(state, carrier)) record.carrierPersistenceOwned = false;
    record.carrierId = carrier.id;
    updateCarrierManifest(record, carrier);
    live.ids.push(carrier.id);
    live.roles[carrier.id] = 'hauler';
  } else {
    record.carrierId = null;
  }

  if (raider) {
    const data = raider.data || (raider.data = {});
    const ai = freightActorPlayerOwned(state, raider) ? data.ai : (data.ai || (data.ai = {}));
    data.predationEncounterId = live.id;
    data.predationRole = 'raider';
    data.predationIdentityKey = record.raiderIdentityKey;
    data.freightCustodyRaiderIdentityKey = record.raiderIdentityKey;
    if (plan.predation.engagementOwner === 'encounter') data.predationEngagementOwner = 'custody';
    Object.defineProperty(raider, FREIGHT_RAIDER_INSTANCE, {
      value: record.raiderIdentityKey,
      configurable: true,
    });
    if (freightActorPlayerOwned(state, raider)) {
      record.raiderRecoveryClosed = true;
      record.raiderPersistenceOwned = false;
    }
    if (record.raiderSecuredQty > 0 && !record.raiderEscaped && !freightActorPlayerOwned(state, raider)) {
      claimFreightCustodyPersistence(raider, record, 'secured_raider');
      ai.passive = false;
      ai.motiveSatisfied = false;
      ai.pirateDisengaged = false;
      ai.predationStatus = record.escapeStartedAt != null ? 'cargo_escape' : 'cargo_recovery';
      if (record.escapeStartedAt != null && record.escapeTarget) {
        const remainingS = Math.max(1, (record.escapeDeadlineAt || d.now() + 1) - d.now());
        setFreightCustodyDoctrine(d, raider, {
          activity: {
            kind: ActivityKind.FLEE,
            reason: `${live.shapeId}:freight_custody_escape`,
            anchor: record.escapeTarget,
            leashRadius: Math.max(1, record.escapeRadius) * 1.5,
            startedTick: state.tick | 0,
            deadlineTick: (state.tick | 0) + Math.ceil(remainingS * 60),
            encounterId: live.id,
          },
          roe: RulesOfEngagement.HOLD_FIRE,
        });
      }
    }
    record.raiderId = raider.id;
    record.raiderLastPos = { x: raider.pos.x, z: raider.pos.z };
    record.raiderLastVel = { x: raider.vel && raider.vel.x || 0, z: raider.vel && raider.vel.z || 0 };
    live.ids.push(raider.id);
    live.roles[raider.id] = 'raider';
  } else {
    record.raiderId = null;
  }

  for (const pod of record.pods) {
    if (pod.status !== 'live') continue;
    const entity = podEntities.get(pod.podIdentity);
    Object.defineProperty(entity, FREIGHT_POD_INSTANCE, { value: pod.podIdentity, configurable: true });
    entity.flags = entity.flags || {};
    entity.flags.persistent = true;
    Object.assign(entity.data.freightCustodyPod, {
      status: 'live',
      qty: pod.qty,
      legalOwnerStableId: record.legalOwnerStableId,
      custodySourceKind: pod.custodySourceKind,
      sourceCustodianStableId: pod.sourceCustodianStableId,
    });
    if (typeof d.resizeFreightPickup === 'function') d.resizeFreightPickup(entity, record.commodityId, pod.qty);
    pod.entityId = entity.id;
    live.ids.push(entity.id);
    live.roles[entity.id] = 'freight_pod';
  }

  const dir = state.encounterDirector;
  if (!dir || !dir.live || dir.live[live.id]) return null;
  dir.live[live.id] = live;
  if (raider && !freightRaiderIneligibleReason(state, raider) && !record.raiderEscaped
    && !record.raiderRecoveryClosed && record.escapeStartedAt == null) {
    const recoveryPods = record.pods.filter(pod => pod.status === 'live')
      .map(pod => ({ pod, entity: podEntities.get(pod.podIdentity) })).filter(row => row.entity);
    if (recoveryPods.length) setFreightRecoveryDoctrine(d, live, state, raider, recoveryPods);
    else if (record.raiderSecuredQty > 0) beginFreightRaiderEscape(d, live, state, record, raider);
  }
  if (typeof d.persistOpenFreightCustody === 'function') d.persistOpenFreightCustody(live, record);
  return live;
}

// ── NXB-015 ordered passage at a narrow obstruction ────────────────────────────────────────────
// One moving convoy meets one narrow obstruction: a stable latched order sends the leading
// freight through the gap while the rest of the freight waits at hull-clearance stand-off
// points and the escort keeps station on its ward. The blocker is ordinary colliding geometry —
// a parked tow, a wreck, a station edge — found by ONE bounded spatial probe inside the convoy's
// lane stripe, never a universe scan. A stalled commitment releases the local order (the convoy
// steers free for a beat) rather than pinning the convoy on a wait that can never finish.
const CONVOY_GAP_LOOKAHEAD = 560;   // corridor probe reach ahead of the convoy's front hull
const CONVOY_GAP_MARGIN = 26;       // open water beside the lane that still reads as "narrow"
const CONVOY_GAP_ARRIVE_SKIP = 260; // dock approach inside this of the endpoint steers free
const CONVOY_HOLD_CLEAR = 16;       // air kept between a stand-off point and the body ahead of it
const CONVOY_STALL_S = 18;          // a committed hull this long without progress drops the order
const CONVOY_RELEASE_S = 14;        // after a release the convoy steers free before re-queuing
const CONVOY_PASS_EPS = 4;          // a hull counts as through the gap this far past the disc
const _gapProbeScratch = [];

/** The nearest foreign solid inside the convoy's lane stripe. Own members are excluded by
 * identity (live.ids), never by distance; pickups and projectiles are not obstruction-grade. */
function convoyGapBlocker(state, live, front, rearT, headT, dirX, dirZ) {
  const probeR = CONVOY_GAP_LOOKAHEAD + Math.max(0, headT - rearT);
  const near = queryNearbyEntities(state, front.pos, probeR, _gapProbeScratch, null);
  let blocker = null, blockerT = Infinity;
  for (const e of near) {
    if (!e || !e.pos || e === front) continue;
    if (e.alive === false || e.collides === false) continue;
    if (e.type === 'pickup' || e.type === 'projectile' || e.type === 'beam') continue;
    if (live.ids && live.ids.indexOf(e.id) >= 0) continue;
    const t = e.pos.x * dirX + e.pos.z * dirZ;
    if (t <= rearT + CONVOY_PASS_EPS || t > headT + CONVOY_GAP_LOOKAHEAD) continue;
    const lateral = Math.abs((e.pos.x - front.pos.x) * dirZ - (e.pos.z - front.pos.z) * dirX);
    if (lateral >= (e.radius || 8) + CONVOY_GAP_MARGIN) continue;
    if (!blocker || t < blockerT || (t === blockerT && compareEntityIds(e, blocker) < 0)) {
      blocker = e; blockerT = t;
    }
  }
  return blocker;
}

/** Ordered passage steering for the whole transit group. Returns nothing; only writes intent
 * on this encounter's own passive hulls — the same sanctioned writer the route already uses. */
function convoyPassageSteering(d, live, state, haulers, escorts, end, now) {
  const data = live.data;
  const movers = haulers.filter((e) => !convoyTargetDisabled(state, e));
  const steerAll = () => {
    for (const e of [...movers, ...escorts]) {
      if (!convoyTargetDisabled(state, e)) steerToward(e, end.x, end.z, 120);
    }
  };
  if (!movers.length) { steerAll(); return; }
  // A released order steers free for a beat before the corridor probe may re-queue it: this is
  // the release half of "release/recompute", so a dead wait can never pin the convoy forever.
  if (data.passageHoldUntil != null && now < data.passageHoldUntil) { steerAll(); return; }

  let cx = 0, cz = 0;
  for (const m of movers) { cx += m.pos.x; cz += m.pos.z; }
  cx /= movers.length; cz /= movers.length;
  let dirX = end.x - cx, dirZ = end.z - cz;
  const dLen = Math.hypot(dirX, dirZ) || 1;
  dirX /= dLen; dirZ /= dLen;
  const projOf = (e) => e.pos.x * dirX + e.pos.z * dirZ;
  let front = movers[0], rear = movers[0];
  for (const m of movers) {
    if (projOf(m) > projOf(front)) front = m;
    if (projOf(m) < projOf(rear)) rear = m;
  }
  if (dist2(front.pos.x, front.pos.z, end.x, end.z) <= CONVOY_GAP_ARRIVE_SKIP * CONVOY_GAP_ARRIVE_SKIP) {
    delete data.passage;
    steerAll();
    return;
  }
  const blocker = convoyGapBlocker(state, live, front, projOf(rear), projOf(front), dirX, dirZ);
  // The gap is a geometric slot, not a timer: while a blocking body is present the slot tracks
  // it, and once the body clears — the player towing off, a wreck nudged aside — the latched
  // slot drains the order one committed member at a time instead of a simultaneous surge
  // (NXI-059). The record dies only when the whole order has passed the slot.
  let gapT, gapR, gapX, gapZ;
  if (blocker) {
    gapT = projOf(blocker);
    gapR = blocker.radius || 8;
    gapX = blocker.pos.x;
    gapZ = blocker.pos.z;
  } else if (data.passage && Number.isFinite(data.passage.gapT)) {
    gapT = data.passage.gapT;
    gapR = data.passage.gapR;
    gapX = data.passage.gapX;
    gapZ = data.passage.gapZ;
  } else {
    delete data.passage;
    steerAll();
    return;
  }

  // The passage order is latched once from the live formation — frontmost freight first, ties by
  // stable id — then kept while the gap lasts. Lost or disabled members are filtered out of the
  // wait condition every tick (NXI-058) so nobody queues behind a hull that can no longer move.
  let passage = data.passage;
  if (!passage) {
    const ordered = movers.slice().sort((a, b) => {
      const dt = projOf(b) - projOf(a);
      return dt !== 0 ? dt : compareEntityIds(a, b);
    });
    passage = data.passage = {
      order: ordered.map((m) => m.id),
      committedId: null,
      bestT: -Infinity,
      progressAt: now,
      gapT, gapR, gapX, gapZ,
    };
  } else if (blocker) {
    passage.gapT = gapT;
    passage.gapR = gapR;
    passage.gapX = gapX;
    passage.gapZ = gapZ;
  }
  const passT = gapT + gapR + CONVOY_PASS_EPS;
  const pending = [];
  for (const id of passage.order) {
    const m = state.entities && typeof state.entities.get === 'function' ? state.entities.get(id) : null;
    if (!m || m.alive === false || convoyTargetDisabled(state, m)) continue;
    if (projOf(m) > passT + (m.radius || 8)) continue;   // already through the gap — free
    pending.push(m);
  }
  for (const m of movers) {
    if (passage.order.indexOf(m.id) < 0 && projOf(m) <= passT + (m.radius || 8)) pending.push(m);
  }
  if (!pending.length) { delete data.passage; steerAll(); return; }

  const committed = pending[0];
  const committedT = projOf(committed);
  if (passage.committedId !== committed.id) {
    passage.committedId = committed.id;
    passage.bestT = committedT;
    passage.progressAt = now;
  } else if (committedT > passage.bestT + 1) {
    passage.bestT = committedT;
    passage.progressAt = now;
  } else if (now - passage.progressAt > CONVOY_STALL_S) {
    delete data.passage;
    data.passageHoldUntil = now + CONVOY_RELEASE_S;
    steerAll();
    return;
  }
  steerToward(committed, end.x, end.z, 120);   // leading freight commits to the gap

  // Followers wait at physical stand-off points: a single file behind the gap mouth, each point
  // spaced by the real hull diameters of the pair, never one shared parking point (NXI-057).
  let chainT = gapT - gapR - CONVOY_HOLD_CLEAR;
  for (let i = 1; i < pending.length; i++) {
    const prev = pending[i - 1], m = pending[i];
    chainT -= (prev.radius || 8) + (m.radius || 8) + CONVOY_HOLD_CLEAR;
    const trailT = projOf(prev) - (prev.radius || 8) - (m.radius || 8) - CONVOY_HOLD_CLEAR;
    const holdT = Math.min(chainT, trailT);
    steerToward(m, gapX + dirX * (holdT - gapT), gapZ + dirZ * (holdT - gapT), 26);
  }
  // Freight already through the gap keeps steering for the endpoint.
  for (const m of movers) {
    if (pending.indexOf(m) < 0) steerToward(m, end.x, end.z, 120);
  }

  // The escort keeps its guard target — the rear hauler — while the line waits (NXI-060):
  // one flank station per escort, trailing the ward so the lane mouth stays clear. A rostered
  // (weapons-free) escort is left to tacticalAI exactly as before.
  const ward = rear;
  for (let i = 0; i < escorts.length; i++) {
    const e = escorts[i];
    if (convoyTargetDisabled(state, e)) continue;
    const ai = e.data && e.data.ai;
    if (ai && ai.passive === false) continue;
    const rE = e.radius || 8, rW = ward.radius || 8;
    const side = (i % 2 === 0) ? 1 : -1;
    const back = rW + rE + CONVOY_HOLD_CLEAR + Math.floor(i / 2) * (rE * 2 + CONVOY_HOLD_CLEAR);
    const flank = (rW + rE + 14) * side;
    steerToward(e,
      ward.pos.x - dirX * back - dirZ * flank,
      ward.pos.z - dirZ * back + dirX * flank,
      30);
  }
}

function convoyTick(d, live, state, now, isConvoy) {
  const p = d.player();
  const haulers = d.entsOf(live, 'hauler');
  tickConvoyPredation(d, live, state, now);
  tickFreightCargoCustody(d, live, state, now);
  const custody = live.data.freightCargoCustody;
  if (live.data.freightCarrierRecovered === true) {
    if (custody && !custody.terminal) return;
    d.despawnAll(live, 6);
    return d.resolve(live, 'recovered', { vars: live.vars, speak: false });
  }
  if (custody && custody.terminal && custody.carrierAbandoned) {
    d.despawnAll(live, 8);
    return d.resolve(live, live.data.robbed ? 'robbed' : 'lost', {
      vars: live.vars,
      speak: live.data.noticed || live.data.robbed,
    });
  }
  if (custody && custody.terminal && custody.carrierArrived) {
    d.despawnAll(live, 8);
    return d.resolve(live, live.data.robbed ? 'robbed' : 'arrived', {
      vars: live.vars,
      speak: isConvoy ? true : live.data.noticed,
      channel: 'news',
    });
  }
  if (!haulers.length) {
    // All cargo dead: the initial manifest is retained even though its carriers are gone. Route
    // scarcity through the economy owner exactly once, then resolve as robbed/lost.
    const outcome = live.data.robbed ? 'robbed' : 'lost';
    if (custody) {
      if (!custody.terminal) return;
    } else {
      d.freightLoss(live, {
        manifest: live.data.freightManifest,
        stationId: live.data.destId,
        killerId: live.data.lossKillerId,
      });
    }
    d.despawnAll(live, 8);
    return d.resolve(live, outcome, { vars: live.vars, speak: live.data.noticed || live.data.robbed });
  }
  // Every surviving carrier is dead in the water (drive-disabled — not a passage stall): a
  // non-custody convoy can never close the endpoint, so write the freight off instead of
  // holding the pinned transit cast in an unending transit (REV-89a814). Custody convoys
  // keep their own terminal paths — a disabled carrier mid-robbery is predation business.
  if (!custody && haulers.length && haulers.every((h) => convoyTargetDisabled(state, h))) {
    d.freightLoss(live, {
      manifest: live.data.freightManifest,
      stationId: live.data.destId,
      killerId: live.data.lossKillerId,
    });
    d.despawnAll(live, 8);
    return d.resolve(live, live.data.robbed ? 'robbed' : 'lost', {
      vars: live.vars,
      speak: live.data.noticed || live.data.robbed,
    });
  }
  const end = live.data.end;
  if (!end) return;
  // Only route-owned passive hulls receive director intent. The selected raider is rostered and
  // tacticalAI remains the sole writer of its movement/fire decisions. NXB-015: at a narrow
  // obstruction the same intents carry a stable passage order — leading freight commits, the
  // rest of the freight waits at hull-clearance stand-off points, escorts keep their wards.
  convoyPassageSteering(d, live, state, haulers, d.entsOf(live, 'escort'), end, now);
  if (p && !live.data.noticed) {
    for (const h of haulers) {
      if (dist2(p.pos.x, p.pos.z, h.pos.x, h.pos.z) <= CONVOY_NOTICE_R * CONVOY_NOTICE_R) { live.data.noticed = true; break; }
    }
  }
  const lead = haulers[0];
  // Arrival is endpoint geometry only. A transit deadline does not book the freight: a
  // drive-capable carrier keeps running, and a carrier that cannot continue is written off
  // by the custody window as conserved loss, never as arrival pressure.
  const arrivedByPosition = dist2(lead.pos.x, lead.pos.z, end.x, end.z) <= CONVOY_ARRIVE_R * CONVOY_ARRIVE_R;
  if (!arrivedByPosition) {
    // Demand mode: silence at the offer deadline keeps clear — the convoy just runs.
    // Physical arrival above still wins ties: freight truth beats indecision.
    if (live.phase === 'offer' && convoyHasDemand(live)
        && Number.isFinite(live.data.offerDeadlineAt) && now >= live.data.offerDeadlineAt) {
      return convoy.choose(d, live, state, 'timeout');
    }
    return;
  }

  if (custody && custody.carrierArrived) return;

  // Arrival: surviving cargo applies bounded supply pressure at the destination market.
  clearConvoyPredation(d, live, 'carrier_arrived');
  // a second custody-stamped hauler arrives with its own manifest: its freight presses the market
  // like the lead's, and its stamp closes so the post-arrival sweep cannot spill a delivered
  // manifest (PQ-047 residual — the delivery leg of the same fix). The gate is the same endpoint
  // geometry the lead just proved — a side hauler still holding station back at the spill site or
  // disabled mid-route keeps its 'carrier' stamp and its manifest resolves through the custody
  // loss path, never as arrival pressure it did not earn.
  let sideArrivingQty = 0;
  for (const h of haulers) {
    if (isSelectedFreightCarrier(live, h)) continue;
    const stamp = h.data && h.data.freightCustody;
    if (stamp && stamp.status === 'carrier' && stamp.carrierId === h.id
        && h.pos && dist2(h.pos.x, h.pos.z, end.x, end.z) <= CONVOY_ARRIVE_R * CONVOY_ARRIVE_R) {
      sideArrivingQty += Math.max(0, Number(h.data.cargoManifest && h.data.cargoManifest.totalQty) || 0);
      stamp.status = 'delivered';
    }
  }
  const arrivingQty = custody
    ? custody.carrierQty + sideArrivingQty
    : haulers.length * (live.data.perHauler | 0);
  const units = Math.min(TRADE_PRESSURE_CAP, arrivingQty);
  if (live.data.destId && units > 0) d.tradePressure(live.data.destId, live.data.cargoId, units);
  if (custody && !custody.terminal) {
    custody.deliveredQty += custody.carrierQty;
    custody.carrierQty = 0;
    custody.carrierArrived = true;
    live.data.freightCarrierArrived = true;
    updateCarrierManifest(custody, lead);
    releaseFreightCustodyPersistence(lead, custody, custody.carrierPersistenceOwned, state);
    custody.carrierPersistenceOwned = false;
    lead.data = lead.data || {};
    lead.data.despawnAt = now + 6;
    publishFreightCustody(d, live, custody, 'carrier_arrived', lead);
    const livePodsRemain = custody.pods.some((pod) => pod.status === 'live');
    const raiderChoiceRemains = custody.raiderSecuredQty > 0 && !custody.raiderEscaped;
    if (livePodsRemain || raiderChoiceRemains) return;
    finishFreightCustody(d, live, custody, 'carrier_arrived');
  }
  d.despawnAll(live, 6);                                // docked — off the board
  const carrierFaction = (live.shape.civilian && live.shape.civilian.factionId) || live.factionId;
  if (isConvoy && live.data.guardKills > 0) {
    d.grant(live.shape.guardPay || 200, 'convoy:guard');
    d.rep(carrierFaction || 'faction_mts', 5, 'convoy_guard');
    live.vars.pay = live.shape.guardPay || 200;
    live.vars.faction = FACTION_LABELS[carrierFaction] || live.vars.faction;
    return d.resolve(live, 'guarded', { vars: live.vars });
  }
  if (isConvoy && live.data.convoyStance === 'defend' && !live.data.robbed && live.data.noticed) {
    // Pledged the screen, showed up in person, freight intact: no pay without kills,
    // but the carrier's faction notes the wingman. The destination desk remembers too —
    // the escorted resolve is the one outcome that earns a thank-you story, so it names
    // the arrival berth and the station's traffic rail records the wingman line (U3).
    d.rep(carrierFaction || 'faction_mts', 2, 'convoy_escorted');
    if (typeof d.emit === 'function') {
      d.emit('encounter:convoyEscorted', {
        stationId: live.data.destId || null,
        sectorId: live.sectorId || null,
        encounterId: live.id,
      });
    }
    live.vars.faction = FACTION_LABELS[carrierFaction] || live.vars.faction;
    return d.resolve(live, 'escorted', { vars: live.vars });
  }
  return d.resolve(live, 'arrived', {
    vars: live.vars,
    speak: isConvoy ? true : live.data.noticed,          // convoys make the ticker; lone haulers only if seen
    channel: 'news',
  });
}

// Demand mode: 329's defend/raid/pass stance. The choice pledges a side — the physical
// verbs still carry the outcome (raider kills pay guarded, hauler kills flag robbed).
function convoyChoose(d, live, state, choiceId) {
  if (live.phase !== 'offer' || !convoyHasDemand(live)) return;
  if (choiceId !== 'defend' && choiceId !== 'raid' && choiceId !== 'pass' && choiceId !== 'timeout') return;
  const carrierFaction = (live.shape.civilian && live.shape.civilian.factionId) || 'faction_mts';
  if (choiceId === 'defend') {
    live.data.convoyStance = 'defend';
    live.vars.stance = 'defend';
    live.vars.faction = FACTION_LABELS[carrierFaction] || live.vars.faction;
    d.rep(carrierFaction, 1, 'convoy_defend_pledge');
    d.say(live, 'bark', 'convoy_guard_ack', live.vars);
  } else if (choiceId === 'raid') {
    live.data.convoyStance = 'raid';
    live.vars.stance = 'raid';
    d.rep(live.factionId || 'faction_reach', 1, 'convoy_raid_pledge');
    d.say(live, 'bark', 'convoy_raid_ack', live.vars);
  } else {
    // pass / timeout: keep clear. No pledge, no ack — the lane just runs.
    live.data.convoyStance = 'pass';
    live.vars.stance = 'pass';
  }
  live.phase = 'transit';
}

const convoy = {
  restoreCustody(d, state, envelope) { return restoreFreightCargoCustody(d, state, envelope); },
  fire(d, live, state) { convoyFire(d, live, state, true); },
  tick(d, live, state, now) { convoyTick(d, live, state, now, true); },
  choose(d, live, state, choiceId) { convoyChoose(d, live, state, choiceId); },
  // Predation is plan-level (plan.predation), not script-owned: a self-registered runtime whose
  // live.script label still reads 'convoy' gets the manifest-theft surface through these entries
  // rather than duplicating the custody stack inside its own runtime.
  initPredation(d, live, state) { return initializeConvoyPredation(d, live, state); },
  tickPredation(d, live, state, now) {
    tickConvoyPredation(d, live, state, now);
    tickFreightCargoCustody(d, live, state, now);
  },
  event(d, live, state, name, p) {
    if (name === 'openingCarrierEscaped') {
      // Only the freight owner may retire its pre-spill marker. A real ledger, recovery
      // persistence, or mismatched identity belongs to another lifecycle and stays untouched.
      if (live.shapeId !== 'opening_hauler_raid' || live.data.freightCargoCustody
          || !p || p.carrierId !== live.data.predationTargetId) return;
      const carrier = state.entities?.get(p.carrierId);
      const data = carrier && carrier.data;
      const stamp = data && data.freightCustody;
      const manifest = data && data.cargoManifest;
      const identity = live.data.predationTargetIdentityKey;
      if (!carrier || carrier.alive === false || carrier.occupantGeneration !== p.generation
          || live.roles?.[carrier.id] !== 'hauler' || !identity || !stamp
          || data.freightCustodyCarrierIdentityKey !== identity || carrier[FREIGHT_CARRIER_INSTANCE] !== identity
          || (data.predationEncounterId && data.predationEncounterId !== live.id)
          || stamp.encounterId !== live.id || stamp.status !== 'carrier'
          || stamp.carrierId !== carrier.id || stamp.carrierIdentityKey !== identity
          || data.freightCustodyPersistence || !manifest || stamp.manifestId !== p.manifestId
          || manifest.manifestId !== p.manifestId || Number(manifest.totalQty) !== p.totalQty
          || !Array.isArray(manifest.lines)
          || JSON.stringify(manifest.lines.map((line) => [line.commodityId, line.qty])) !== p.lines) return;
      delete data.freightCustody;
      delete data.freightCustodyCarrierIdentityKey;
      delete carrier[FREIGHT_CARRIER_INSTANCE];
      if (data.predationEncounterId !== live.id && data.predationIdentityKey === stamp.carrierIdentityKey) {
        delete data.predationIdentityKey;
      }
      return;
    }
    if (name === 'subsystemDisabled') {
      if (!p || p.subsystemId !== 'subsystem_drive') return;
      if (p.targetId === live.data.predationTargetId) {
        const carrier = selectedFreightCarrier(live, state);
        if (carrier) spawnFreightCargo(d, live, state, carrier, 'drive_disabled');
      } else {
        const record = live.data.freightCargoCustody;
        if (record && p.targetId === record.raiderId) {
          const raider = selectedFreightRaider(live, state, true);
          respillFreightFromRaider(d, live, state, record, raider, 'raider_drive_disabled');
        } else {
          // a second custody-stamped hauler drive-disabled off the selected target: its manifest
          // spills through the same writer into a side record that stays open for collection —
          // a disabled hull sits with its freight, it does not swallow it (PQ-047 residual)
          const carrier = state.entities.get(p.targetId);
          const data = carrier && carrier.data;
          const stamp = data && data.freightCustody;
          if (stamp && stamp.status === 'carrier' && stamp.carrierId === carrier.id
            && data.cargoManifest && Number(data.cargoManifest.totalQty) > 0) {
            spawnFreightCargo(d, live, state, carrier, 'drive_disabled');
          }
        }
      }
      return;
    }
    if (name === 'pickupCollected') {
      collectFreightPod(d, live, state, p);
      return;
    }
    if (name === 'freightRecovered') {
      const record = live.data.freightCargoCustody;
      const manifestId = p && p.manifestId;
      const matches = manifestId && (manifestId === (record && record.manifestId)
        || manifestId === selectedFreightCarrier(live, state)?.data?.cargoManifest?.manifestId);
      if (!matches || p.entityId !== live.data.predationTargetId) return;
      live.data.freightCarrierRecovered = true;
      clearConvoyPredation(d, live, 'lawful_recovery');
      if (record && !record.terminal) {
        record.carrierRecovered = true;
        record.stationRecoveredQty += record.carrierQty;
        record.carrierQty = 0;
        publishFreightCustody(d, live, record, 'lawful_recovery');
        if (!record.pods.some((pod) => pod.status === 'live')
          && (record.raiderSecuredQty === 0 || record.raiderEscaped || record.raiderDead)) {
          finishFreightCustody(d, live, record,
            record.raiderSecuredQty > 0 || record.playerCollectedQty > 0 ? 'split_custody' : 'lawful_recovery');
        }
      }
      return;
    }
    if (name === 'freightRecoveryAbandoned') {
      const record = live.data.freightCargoCustody;
      if (!record || !p || p.manifestId !== record.manifestId) return;
      if (p.outcome === 'drive_restored') {
        record.driveRestored = true;
        publishFreightCustody(d, live, record, 'recovery_drive_restored');
        return;
      }
      if (p.outcome === 'destroyed') {
        // surrenderRecovery is registered before the director in production and therefore reports
        // abandonment before this same entity:killed reaches squadKill. Keep the carrier remainder
        // in carrier custody for that synchronous kill continuation to spill physically.
        record.carrierDestructionPending = true;
        publishFreightCustody(d, live, record, 'recovery_destroyed_pending_spill');
        return;
      }
      const carrier = selectedFreightCarrier(live, state, true);
      record.carrierAbandoned = true;
      if (record.carrierQty > 0) {
        record.lostQty += record.carrierQty;
        record.carrierQty = 0;
        if (carrier) updateCarrierManifest(record, carrier);
      }
      publishFreightCustody(d, live, record, `recovery_${p.outcome || 'abandoned'}`);
      if (!record.pods.some((pod) => pod.status === 'live')
        && (record.raiderSecuredQty === 0 || record.raiderEscaped || record.raiderDead)) {
        finishFreightCustody(d, live, record, 'recovery_abandoned');
      }
      return;
    }
    if (name === 'entityGone') {
      const record = live.data.freightCargoCustody;
      if (!record || record.terminal || !p) return;
      const pod = record.pods.find((candidate) => candidate.entityId === p.id && candidate.status === 'live');
      if (pod) {
        pod.status = 'lost';
        record.lostQty += pod.qty;
        publishFreightCustody(d, live, record, 'pod_destroyed');
      } else if (p.id === record.raiderId) {
        if (record.raiderEscaped) {
          // The escaped raider's scheduled despawn (set when the leash was crossed) is the
          // theft's designed exit, not a death: the secured cargo leaves with it, so no
          // respill and no raider_destroyed receipt may reopen the settled verdict.
          return;
        }
        record.raiderDead = true;
        respillFreightFromRaider(d, live, state, record, selectedFreightRaider(live, state, true) || p,
          'raider_destroyed');
        publishFreightCustody(d, live, record, 'raider_destroyed');
      } else {
        // A sweeper leaving the world by any non-escape path (despawn sweep, scene close)
        // respills what it held; an escapee's take already settled off-record.
        freightSweeperGone(d, live, state, record, p.id);
      }
      return;
    }
    if (name === 'lifecycle') {
      const reason = p && p.reason || 'lifecycle';
      if (reason === 'save_restoring' || reason === 'save_loaded') return;
      closeFreightCargoCustody(d, live, state, reason);
      return;
    }
    if (name === 'squadKill') {
      const role = p && p.role;
      if (live.phase === 'offer' && convoyHasDemand(live) && p && p.byPlayer) {
        // Violence is a choice: a player kill collapses the open offer into the transit
        // it always was, stamped with the side the guns picked. No pledge rep — the
        // physical consequences (robbed flag, guard kills, heat) already apply.
        live.data.convoyStance = role === 'raider' ? 'defend' : role === 'hauler' || role === 'escort' ? 'raid' : 'pass';
        live.vars.stance = live.data.convoyStance;
        live.phase = 'transit';
      }
      if (role === 'hauler') {
        if (p.id === live.data.predationTargetId) {
          const carrier = selectedFreightCarrier(live, state, true);
          if (carrier) {
            spawnFreightCargo(d, live, state, carrier, 'carrier_destroyed');
            const record = live.data.freightCargoCustody;
            if (record) record.carrierDestructionPending = false;
          }
        } else {
          // PQ-047 residual — a second custody-stamped hauler owns its own manifest: its death
          // spills ITS cargo through the same writer instead of deleting it with the hull the
          // raid was not pointed at. Gate on the hauler's own stamp and manifest (both survive a
          // predation clear) so un-stamped convoys and duplicate kill events never spill.
          const carrier = state.entities.get(p.id);
          const data = carrier && carrier.data;
          const stamp = data && data.freightCustody;
          if (stamp && stamp.status === 'carrier' && stamp.carrierId === carrier.id
            && data.cargoManifest && Number(data.cargoManifest.totalQty) > 0) {
            spawnFreightCargo(d, live, state, carrier, 'carrier_destroyed');
          }
        }
        if (p.id === live.data.predationTargetId) clearConvoyPredation(d, live, 'target_destroyed');
        if (p.byPlayer) {
          live.data.robbed = true;
          if (p.killerId != null) live.data.lossKillerId = p.killerId;
          d.setPassive(live, false, 'escort');          // escorts go weapons-free (lawful gate applies)
        } else if (!live.data.robbed && p && p.killerId != null) live.data.lossKillerId = p.killerId;
      }
      if (role === 'raider') {
        const record = live.data.freightCargoCustody;
        if (record && p.id === record.raiderId) {
          record.raiderDead = true;
          respillFreightFromRaider(d, live, state, record, selectedFreightRaider(live, state, true),
            'raider_destroyed');
          publishFreightCustody(d, live, record, 'raider_destroyed');
        } else if (record) {
          // A loot-sweep survivor's death spills only its own take, through the same writer.
          freightSweeperGone(d, live, state, record, p.id);
        }
        if (p.id === live.data.predationRaiderId) clearConvoyPredation(d, live, 'raider_destroyed');
        if (p.byPlayer) live.data.guardKills += 1;
      }
    }
    if (name === 'guardKill') live.data.guardKills += 1; // player killed an attacker near the convoy
  },
};

const traderRun = {
  fire(d, live, state) { convoyFire(d, live, state, false); },
  tick(d, live, state, now) { convoyTick(d, live, state, now, false); },
  event(d, live, state, name, p) { convoy.event(d, live, state, name, p); },
  choose(d, live, state, choiceId) { convoyChoose(d, live, state, choiceId); },
};

// ══════════════════════════════════════════════════════════════════════════════════════════════════
// F. PATROL BEAT — law walking its corridor. Ambient presence; resolves quietly.
// ══════════════════════════════════════════════════════════════════════════════════════════════════
const patrolBeat = {
  fire(d, live, state) {
    const ids = d.spawnShips(live, live.plan.ships);    // rostered, lawful, official doctrine
    if (!ids.length) return d.abort(live, 'no_budget');
    live.phase = 'window';
    live.deadlineAt = d.now() + (live.shape.beatS || 120);
    d.say(live, 'info', live.shape.bark || 'patrol_beat_hail', null, { primary: true });
  },
  tick(d, live, state, now) {
    if (d.aliveCount(live) === 0) return d.resolve(live, 'completed', { speak: false });
    if (now >= live.deadlineAt) {
      d.despawnAll(live, 20);
      return d.resolve(live, 'completed', { speak: false });
    }
  },
};

// ══════════════════════════════════════════════════════════════════════════════════════════════════
// G. SALVAGE SIGNAL — a faint transponder; rides the REAL salvage system (no parallel loop).
// ══════════════════════════════════════════════════════════════════════════════════════════════════
const salvageSignal = {
  fire(d, live, state) {
    // Prefer pointing at a real, un-offered communicator the salvage system already placed.
    const pts = (state.salvage && state.salvage.points) || [];
    const target = pts.find((pt) => pt.sectorId === live.sectorId && pt.isCommunicator && !pt.offered);
    if (target) {
      live.data.pointId = target.id;
      live.anchor = { x: target.pos.x, z: target.pos.z };
    } else {
      // Every communicator is spent: drop one director-owned debris cache on the same entity
      // contract (salvagePool/salvageTimeLeft) so tether/beam/scanner all just work.
      const rng = d.stream(live, 'cache');
      const zc = live.anchor || { x: 0, z: 0 };
      const a = rng() * Math.PI * 2, r = 120 + rng() * 260;
      const ent = d.spawnWreck(live, {
        pos: { x: zc.x + Math.cos(a) * r, z: zc.z + Math.sin(a) * r },
        pool: { ...(live.shape.cachePool || { cmdty_scrap_metal: 3 }) },
        scanLabel: 'Salvage Cache',
      });
      if (!ent) return d.abort(live, 'no_spawn');
      live.data.cacheId = ent.id;
    }
    live.phase = 'window';
    live.deadlineAt = d.now() + (live.shape.windowS || 300);
    d.say(live, 'info', 'salvage_ping', null, { primary: true });
  },
  tick(d, live, state, now) {
    if (now >= live.deadlineAt) return d.resolve(live, 'faded', { speak: false });
  },
  event(d, live, state, name, p) {
    if (name === 'communicatorFound' && live.data.pointId && p && p.salvagePointId === live.data.pointId) {
      d.resolve(live, 'recovered');                     // mission:offered already emitted by salvage
    }
    if (name === 'cacheGone' && live.data.cacheId && p && p.id === live.data.cacheId) {
      d.resolve(live, 'stripped');
    }
    if (name === 'deliverCargo') {
      const entity = p && p.receiverId != null && state.entities && typeof state.entities.get === 'function'
        ? state.entities.get(p.receiverId)
        : null;
      live.data.lastHandover = handoverCargoToReceiver(entity, p || {});
    }
  },
};

/** A destroyed or departed receiver cannot take cargo. No replacement is spawned. */
export function receiverCanAccept(entity) {
  if (!entity || entity.alive === false || (entity.data && entity.data.departed === true)) {
    return { ok: false, reason: 'receiver-gone', consumed: 0, spawned: false };
  }
  return { ok: true, reason: null, consumed: 0, spawned: false };
}

export function handoverCargoToReceiver(entity, _delivery = {}) {
  const gate = receiverCanAccept(entity);
  if (!gate.ok) return { ...gate, ledgerUnchanged: true };
  return { ok: true, reason: null, consumed: 0, spawned: false, entityId: entity.id };
}

// ══════════════════════════════════════════════════════════════════════════════════════════════════
// H. ANOMALY WHISPER — a discovery chain. The line is the clue; a physical source is placed
//    nearby and the player investigates: close in to identify it (survey data + a wreck to
//    strip), scan first for a range hint, destroy it from afar for partial data, or let it fade.
// ══════════════════════════════════════════════════════════════════════════════════════════════════
const whisper = {
  fire(d, live) {
    const rng = d.stream(live, 'line');
    const line = WHISPER_LINES[Math.floor(rng() * WHISPER_LINES.length) % WHISPER_LINES.length];
    // The source sits 120–380 WU out — same readability band as salvage-signal caches.
    const site = d.stream(live, 'site');
    const zc = live.anchor || { x: 0, z: 0 };
    const a = site() * Math.PI * 2, r = 120 + site() * 260;
    const ent = d.spawnProp(live, {
      pos: { x: zc.x + Math.cos(a) * r, z: zc.z + Math.sin(a) * r },
      scanLabel: 'Unresolved Signal',
      storyPropKind: 'anomaly_whisper_source',
      radius: 6,
    });
    if (!ent) return d.abort(live, 'no_spawn');
    live.ids.push(ent.id);
    live.roles[ent.id] = 'source';
    live.data.sourceId = ent.id;
    live.phase = 'seek';
    live.deadlineAt = d.now() + (live.shape.windowS || 420);
    d.say(live, 'info', line, null, { primary: true, literal: true, kind: 'anomaly' });
    d.offerChoices(live, ['approach', 'scan', 'ignore'], 'ignore', live.deadlineAt);
  },
  tick(d, live, state, now) {
    if (live.phase !== 'seek') return;
    const p = d.player(); if (!p) return d.abort(live, 'no_player');
    const src = state.entities.get(live.data.sourceId);
    if (!src || src.alive === false) return d.resolve(live, 'scattered', { speak: false });
    const pd2 = dist2(p.pos.x, p.pos.z, src.pos.x, src.pos.z);
    const investigateR = live.shape.investigateR || 70;
    if (pd2 <= investigateR * investigateR) {
      const stats = state.encounterDirector && state.encounterDirector.stats;
      const prior = (stats && stats.whisperIdentified) || 0;
      const nameRoll = d.stream(live, 'name');
      const name = WHISPER_SOURCE_NAMES[Math.floor(nameRoll() * WHISPER_SOURCE_NAMES.length) % WHISPER_SOURCE_NAMES.length];
      const pay = (live.shape.identifyPay || 90) + prior * (live.shape.identifyPayStep || 30);
      if (stats) stats.whisperIdentified = prior + 1;
      live.vars.name = name;
      live.vars.pay = pay;
      d.say(live, 'info', 'whisper_reveal', live.vars);
      d.emit('comms:log', { from: 'SURVEY', text: `Signal source identified: ${name}. Data accepted, ${pay} cr.`, kind: 'encounter' });
      d.grant(pay, 'survey:whisper');
      d.spawnWreck(live, {
        pos: { x: src.pos.x, z: src.pos.z },
        pool: { ...(live.shape.cachePool || { cmdty_scrap_metal: 2 }) },
        scanLabel: 'Opened Signal Source',
      });
      d.despawnAll(live, 2, 'source');
      return d.resolve(live, 'identified', { vars: live.vars });
    }
    if (now >= live.deadlineAt) {
      d.despawnAll(live, 10);
      return d.resolve(live, 'faded', { speak: false });
    }
  },
  choose(d, live, state, choiceId) {
    // 'approach' is flown, not clicked; 'scan' is the C-key pulse (routed as an event).
    if (choiceId === 'ignore' && live.phase === 'seek') {
      d.despawnAll(live, 10);
      d.resolve(live, 'ignored', { speak: false });
    }
  },
  event(d, live, state, name, p) {
    if (live.phase !== 'seek') return;
    if (name === 'squadKill' && p && p.role === 'source') {
      // Shot from afar: partial survey data, no wreck to strip.
      if (p.byPlayer) {
        const pay = live.shape.brokenPay || 30;
        live.vars.pay = pay;
        d.say(live, 'info', 'whisper_broken');
        d.grant(pay, 'survey:whisper-broken');
        d.resolve(live, 'broken', { vars: live.vars });
      } else {
        d.resolve(live, 'scattered', { speak: false });
      }
      return;
    }
    if (name === 'sourceGone') {
      d.resolve(live, 'scattered', { speak: false });
      return;
    }
    if (name !== 'scanPulse' || live.data.toldHint) return;
    const player = d.player(); if (!player) return;
    const src = state.entities.get(live.data.sourceId);
    if (!src) return;
    const tellR = live.shape.scanTellR || 700;
    if (dist2(player.pos.x, player.pos.z, src.pos.x, src.pos.z) > tellR * tellR) return;
    live.data.toldHint = true;
    d.say(live, 'info', 'whisper_scan_hint', {
      range: `${Math.round(Math.sqrt(dist2(player.pos.x, player.pos.z, src.pos.x, src.pos.z)))} m`,
    });
  },
};

// ══════════════════════════════════════════════════════════════════════════════════════════════════
// I. NAMED HUNTER — a persistent captain with a staged entrance, a grudge, and a permanent death.
// ══════════════════════════════════════════════════════════════════════════════════════════════════
const namedHunter = {
  fire(d, live, state) {
    const named = d.namedState();
    const rng = d.stream(live, 'captain');
    const authoredAce = live.data && aceById(live.data.aceId) || null;
    const culture = authoredAce && reachCultureDoctrineById(authoredAce.cultureId);
    const cultureProfile = culture && culture.factionPresenceDoctrine || null;
    const style = authoredAce
      ? escalatedStyleFromMemory(state && state.aceMemory, authoredAce)
      : null;
    const styleLoadout = authoredAce ? styleLoadoutForAce(authoredAce, style) : null;
    let cap;
    if (authoredAce) {
      cap = {
        ...authoredAce,
        archetype: styleLoadout.bossArchetype,
        combatDoctrineId: styleLoadout.doctrineId
          || (cultureProfile && cultureProfile.combatDoctrineId),
        gimmickTag: styleLoadout.gimmickTag,
        levelBonus: 2,
        bountyCr: 500,
        escort: {
          archetypes: [styleLoadout.escortArchetype],
          size: [1, 1],
          doctrine: 'scavenger',
          formation: cultureProfile ? cultureProfile.liveFormation : 'wedge',
        },
      };
    } else {
      const pool = NAMED_CAPTAINS.filter((c) => { const n = named[c.id]; return !n || n.alive !== false; });
      if (!pool.length) return d.abort(live, 'all_dead');
      cap = pool[Math.floor(rng() * pool.length) % pool.length];
    }
    const rec = named[cap.id] || (named[cap.id] = { alive: true, tier: 0, escapes: 0, kills: 0, lastSeenSector: null });
    const tier = rec.tier | 0;
    live.data.captainId = cap.id;
    if (culture) live.data.cultureId = culture.id;
    live.vars.name = cap.name;
    // Revenge vow: a hunter entering after the player killed one of the seed roster names
    // the most recent victim. Culture aces keep their own entrance.
    let avenged = null;
    if (!culture && typeof cap.id === 'string') {
      for (const fallen of NAMED_CAPTAINS) {
        const frec = named[fallen.id];
        if (frec && frec.killedBy === 'player' && Number.isInteger(frec.deathTick)
            && (!avenged || frec.deathTick > avenged.deathTick)) {
          avenged = { name: fallen.name, deathTick: frec.deathTick };
        }
      }
    }

    const p = d.player(); if (!p) return d.abort(live, 'no_player');
    const zc = live.anchor || p.pos;
    let dirX = zc.x - p.pos.x, dirZ = zc.z - p.pos.z;
    const dl = Math.hypot(dirX, dirZ);
    if (dl < 1) { const a = rng() * Math.PI * 2; dirX = Math.cos(a); dirZ = Math.sin(a); } else { dirX /= dl; dirZ /= dl; }
    const base = { x: p.pos.x + dirX * 1400, z: p.pos.z + dirZ * 1400 };

    const band = live.plan.levelBand || [3, 6];
    const ships = [{
      archetype: cap.archetype,
      combatDoctrineId: cap.combatDoctrineId,
      level: band[1] + (cap.levelBonus || 2),
      pos: base,
      factionId: live.factionId,
      context: 'encounter',
      doctrine: 'scavenger',
      formation: cultureProfile ? cultureProfile.liveFormation : 'wedge',
      factionPresenceDoctrine: cultureProfile,
      cultureId: culture && culture.id,
      namedAceId: authoredAce && authoredAce.id,
      // The entrance is a 1400 WU approach — past the player's near band at spawn, so the
      // cast must physically close. An authored ace already pins via namedAceId; a pool
      // captain needs the stamp or it shelves mid-approach and the hunt resolves 'unmet'
      // without ever arriving (same shelved-transit class as the convoy fix).
      transitCritical: true,
      role: 'boss',
      passive: true,                                    // the entrance: silhouette first, guns later
      bossName: cap.name,
      bountyCr: (cap.bountyCr || 400) + tier * 100,
    }];
    // Escalation is COMPOSITION: +1 escort per grudge tier, never +HP%.
    const esc = cap.escort || { archetypes: ['reaver_pirate'], size: [1, 1] };
    const escCount = Math.min(4, (esc.size ? esc.size[0] : 1) + tier);
    for (let i = 0; i < escCount; i++) {
      ships.push({
        archetype: esc.archetypes[Math.floor(rng() * esc.archetypes.length) % esc.archetypes.length],
        level: Math.round(band[0] + (band[1] - band[0]) * (0.5 + rng() * 0.5)),
        pos: { x: base.x + (rng() - 0.5) * 260, z: base.z + (rng() - 0.5) * 260 },
        factionId: live.factionId,
        context: 'encounter',
        doctrine: esc.doctrine || 'scavenger',
        formation: esc.formation || 'wedge',
        factionPresenceDoctrine: cultureProfile,
        cultureId: culture && culture.id,
        namedAceId: authoredAce && authoredAce.id,
        transitCritical: true,
        role: 'escort',
        passive: true,
      });
    }
    const ids = d.spawnShips(live, ships);
    if (!ids.length) return d.abort(live, 'no_budget');
    live.phase = 'offer';
    live.data.engageAt = d.now() + (live.shape.entranceS || 8);
    live.data.engaged = false;
    live.deadlineAt = d.now() + 300;
    if (authoredAce) {
      const styleLine = style ? styleEscalationBark(authoredAce, style) : '';
      d.say(
        live,
        'alert',
        styleLine
          || (culture
            ? `${cap.name}, ${culture.label}: This lane answers to ${cap.crew}.`
            : (cap.signatureBark || `${cap.name}: this lane has your name on it.`)),
        live.vars,
        { primary: true, literal: true },
      );
      d.emit('namedAce:appeared', {
        aceId: authoredAce.id,
        aceName: authoredAce.name,
        cultureId: culture && culture.id,
        encounterId: live.id,
        sectorId: live.sectorId,
        zoneId: live.zoneId,
        spawnedIds: ids.slice(),
        signatureSpoken: true,
        t: d.now(),
      });
    } else if (avenged) {
      d.say(live, 'alert',
        `${barkText(cap.bark || 'miniboss_taunt', live.vars, live.id)} ${cap.name} flies for ${avenged.name}.`,
        live.vars, { primary: true, literal: true });
    } else {
      d.say(live, 'alert', cap.bark || 'miniboss_taunt', live.vars, { primary: true });
    }
  },

  tick(d, live, state, now) {
    const p = d.player(); if (!p) return namedHunter._depart(d, live, false);
    if (live.phase === 'offer' && now >= live.data.engageAt) {
      d.setPassive(live, false);
      live.phase = 'conflict';
      live.data.engaged = true;
    }
    if (live.phase === 'conflict') {
      const boss = d.entsOf(live, 'boss')[0];
      if (!boss || boss.alive === false) return;        // kill event will resolve
      if (d.minDist2ToSquad(live, p) >= ESCAPE_R * ESCAPE_R * 2) return namedHunter._depart(d, live, true);
    }
    if (now >= live.deadlineAt) return namedHunter._depart(d, live, live.data.engaged);
  },

  event(d, live, state, name, p) {
    if (name === 'squadKill' && p && p.role === 'boss') {
      const captainName = live.vars.name || 'The hunter';
      const named = d.namedState();
      const rec = named[live.data.captainId];
      if (rec) {
        rec.alive = false;
        rec.lastSeenSector = live.sectorId;
        rec.killedBy = p.byPlayer ? 'player' : 'world';
        rec.deathSector = live.sectorId;
        rec.deathTick = state.tick | 0;
      }
      if (typeof live.data.captainId === 'string' && live.data.captainId) {
        // The ledger hears it too: scripted hunter kills never emitted the defeat event
        // the external-captain path always has, so consequences never chained from them.
        d.emit('encounter:namedCaptainDefeated', {
          captainId: live.data.captainId,
          captainName,
          entityId: p.id,
          byPlayer: !!p.byPlayer,
          sectorId: live.sectorId,
          t: d.now(),
          tick: state.tick | 0,
        });
        if (p.byPlayer) {
          // Revenge is composition: every surviving seed captain flies one wing heavier
          // next time, capped like the escape grudge. World kills carry no grudge.
          for (const survivor of NAMED_CAPTAINS) {
            if (survivor.id === live.data.captainId) continue;
            const srec = named[survivor.id]
              || (named[survivor.id] = { alive: true, tier: 0, escapes: 0, kills: 0, lastSeenSector: null });
            if (srec.alive !== false) srec.tier = Math.min(3, (srec.tier | 0) + 1);
          }
        }
      }
      // The hulk stays where they fell: named, scannable, worth stripping.
      const at = (p.pos && Number.isFinite(p.pos.x)) ? p.pos : (live.anchor || { x: 0, z: 0 });
      d.spawnWreck(live, {
        pos: { x: at.x, z: at.z },
        pool: { ...(live.shape.killCachePool || { cmdty_salvage_electronics: 2, cmdty_scrap_metal: 3 }) },
        scanLabel: `${captainName}'s Hulk`,
        wreckClass: 'battlefield',
        provenance: {
          victimLabel: captainName,
          killerLabel: p.byPlayer ? 'You' : 'Unknown',
          source: 'named_hunter',
        },
      });
      d.emit('comms:log', {
        from: 'RUMOR',
        text: p.byPlayer
          ? `${captainName} is dead. You did that — the lanes noticed.`
          : `${captainName} is dead.`,
        kind: 'encounter',
      });
      d.dangerImpulse(live, 'hunter_down', -0.03);
      d.despawnAll(live, 20, 'escort');                 // the wing scatters without its captain
      d.resolve(live, 'killed', { vars: live.vars });
    }
  },

  // The captain leaves alive. If the player actually engaged, the grudge deepens.
  _depart(d, live, engaged) {
    const named = d.namedState();
    const rec = named[live.data.captainId];
    if (rec && rec.alive !== false) {
      rec.lastSeenSector = live.sectorId;
      if (engaged) { rec.escapes = (rec.escapes | 0) + 1; rec.tier = Math.min(3, (rec.tier | 0) + 1); }
    }
    d.despawnAll(live, 12);
    d.resolve(live, engaged ? 'escaped' : 'unmet', { vars: live.vars, speak: !!engaged });
  },
};

// ══════════════════════════════════════════════════════════════════════════════════════════════════
// J. BOUNTY HUNTER — only exists while state.player.bounty stands. Consequence made flesh.
// ══════════════════════════════════════════════════════════════════════════════════════════════════
const bountyHunter = {
  fire(d, live, state) {
    const p = d.player(); if (!p) return d.abort(live, 'no_player');
    const rng = d.stream(live, 'pos');
    const a = rng() * Math.PI * 2;
    const ships = live.plan.ships.map((sh, i) => ({
      ...sh,
      // ~1000 WU out: inside the near band at default zoom, outside it once the player
      // zooms in — a shelved hunter freezes mid-approach and the deadline resolves
      // 'escaped'. The pursuit must keep closing, so it pins like a transit cast.
      transitCritical: true,
      pos: { x: p.pos.x + Math.cos(a) * 1000 + (rng() - 0.5) * 200, z: p.pos.z + Math.sin(a) * 1000 + (rng() - 0.5) * 200 },
    }));
    const ids = d.spawnShips(live, ships);
    if (!ids.length) return d.abort(live, 'no_budget');
    live.phase = 'conflict';
    live.deadlineAt = d.now() + 240;
    d.say(live, 'alert', 'bounty_notice', null, { primary: true });
  },
  tick(d, live, state, now) {
    const p = d.player(); if (!p) return d.abort(live, 'no_player');
    if (d.aliveCount(live) === 0) return d.resolve(live, 'cleared');
    if (d.minDist2ToSquad(live, p) >= ESCAPE_R * ESCAPE_R || now >= live.deadlineAt) {
      d.despawnAll(live, 15);
      return d.resolve(live, 'escaped');
    }
  },
};

// ══════════════════════════════════════════════════════════════════════════════════════════════════
// K. CLAIM THREAT — scavengers ping a claim you own here. Defend it or let them nose around.
// ══════════════════════════════════════════════════════════════════════════════════════════════════
const claimThreat = {
  fire(d, live, state) {
    const body = (state.claims && state.claims.bodies || []).find((entry) => (
      entry && entry.id === (live.data && live.data.claimId) && entry.sectorId === live.sectorId
    ));
    if (!body) return d.abort(live, 'no_claim');
    const rng = d.stream(live, 'claim');
    live.anchor = { x: body.x || 0, z: body.z || 0 };
    const ships = live.plan.ships.map((sh) => ({
      ...sh,
      passive: true,
      pos: sh.pos || { x: live.anchor.x + (rng() - 0.5) * 900, z: live.anchor.z + (rng() - 0.5) * 900 },
    }));
    const ids = d.spawnShips(live, ships);
    if (!ids.length) return d.abort(live, 'no_budget');
    live.phase = 'staging';
    live.data.initialCount = ids.length;
    live.data.telegraphEndsAt = d.now() + CLAIM_TELEGRAPH_S;
    live.data.awaySince = null;
    live.deadlineAt = d.now() + 180;
    d.say(live, 'alert', 'claim_defense_arrival', {
      claim: body.name || 'your claim',
      count: ids.length,
    }, { primary: true });
  },
  tick(d, live, state, now) {
    const p = d.player();
    if (!p) {
      if (live.data.missingPlayerSince == null) live.data.missingPlayerSince = now;
      if (now - live.data.missingPlayerSince >= 10) return d.abort(live, 'no_player');
      return;
    }
    live.data.missingPlayerSince = null;
    if (p.alive === false) return d.resolve(live, 'destroyed');
    if (live.phase === 'staging') {
      if (now < live.data.telegraphEndsAt) return;
      d.setPassive(live, false);
      live.phase = 'conflict';
      return;
    }
    const alive = d.aliveCount(live);
    if (alive === 0) return d.resolve(live, 'defended');
    const killed = Math.max(0, (live.data.initialCount || live.ids.length) - alive);
    const dx = p.pos.x - live.anchor.x;
    const dz = p.pos.z - live.anchor.z;
    if (dx * dx + dz * dz > CLAIM_RETREAT_R * CLAIM_RETREAT_R) {
      if (live.data.awaySince == null) live.data.awaySince = now;
      if (now - live.data.awaySince >= CLAIM_RETREAT_HOLD_S) {
        d.despawnAll(live, 12);
        return d.resolve(live, 'retreated');
      }
    } else {
      live.data.awaySince = null;
    }
    if (now >= live.deadlineAt) {
      d.despawnAll(live, 12);
      return d.resolve(live, killed > 0 ? 'partial' : 'timeout');
    }
  },
};

// ── PQ-171.01 encounter-shape repetition meter ──────────────────────────────────────────────────
// Counts grammar shapes (situation × place × twist × actor), not encounter file ids.
// Live place is the zone the beat actually landed in so combination depth is visible.
// Sightings are event-time only (script fire) — no per-tick allocation.

export const ENCOUNTER_SHAPE_BUDGET_PER_HOUR = 4;
export const ENCOUNTER_REPETITION_HOURS = 10;
export const ENCOUNTER_REPETITION_SEED = 17101;
export const ENCOUNTER_REPETITION_SECTOR_ID = 'sector_ceres_belt';
export const ENCOUNTER_SHAPE_HOUR_SECONDS = 3600;
export const ENCOUNTER_REPETITION_DAY_SECONDS = 600;

export function encounterGrammarKey(shape, placeOverride = null) {
  const grammar = shape && shape.shape && typeof shape.shape === 'object' && !Array.isArray(shape.shape)
    ? shape.shape
    : shape;
  if (!grammar || typeof grammar !== 'object') return 'unknown|unknown|unknown|unknown';
  const situation = typeof grammar.situation === 'string' && grammar.situation ? grammar.situation : 'unknown';
  const twist = typeof grammar.twist === 'string' && grammar.twist ? grammar.twist : 'unknown';
  const actor = typeof grammar.actor === 'string' && grammar.actor ? grammar.actor : 'unknown';
  let place = placeOverride;
  if (typeof place !== 'string' || !place) {
    if (typeof grammar.place === 'string' && grammar.place) place = grammar.place;
    else if (Array.isArray(grammar.place) && grammar.place.length) {
      place = grammar.place.filter((entry) => typeof entry === 'string' && entry).slice().sort().join('+');
    } else place = 'unknown';
  }
  return `${situation}|${place}|${twist}|${actor}`;
}

export function encounterGrammarKeyFromLive(live, placeOverride = null) {
  const encounter = live && live.shape ? live.shape : live;
  const place = placeOverride
    || (live && live.plan && live.plan.zoneType)
    || (live && live.causality && live.causality.topology)
    || null;
  return encounterGrammarKey(encounter, place);
}

export function createEncounterShapeMeter() {
  return { sightings: [], counts: Object.create(null) };
}

export function ensureEncounterShapeMeter(state) {
  if (!state || typeof state !== 'object') return createEncounterShapeMeter();
  const existing = state.encounterShapeMeter;
  if (existing && Array.isArray(existing.sightings) && existing.counts && typeof existing.counts === 'object') {
    return existing;
  }
  state.encounterShapeMeter = createEncounterShapeMeter();
  return state.encounterShapeMeter;
}

export function recordEncounterShapeSighting(state, liveOrShape, simTime, placeOverride = null) {
  const t = Number.isFinite(simTime)
    ? simTime
    : (state && Number.isFinite(state.simTime) ? state.simTime : 0);
  const key = liveOrShape && (liveOrShape.shapeId || liveOrShape.plan || liveOrShape.causality)
    ? encounterGrammarKeyFromLive(liveOrShape, placeOverride)
    : encounterGrammarKey(liveOrShape, placeOverride);
  const meter = ensureEncounterShapeMeter(state);
  meter.sightings.push({ t, key });
  meter.counts[key] = (meter.counts[key] || 0) + 1;
  return key;
}

export function summarizeEncounterShapeMeter(meter, hours = ENCOUNTER_REPETITION_HOURS) {
  const windowHours = Number.isFinite(hours) && hours > 0 ? hours : ENCOUNTER_REPETITION_HOURS;
  const sightings = meter && Array.isArray(meter.sightings) ? meter.sightings : [];
  const totals = new Map();
  const hourCount = Math.max(1, Math.ceil(windowHours));
  const buckets = Array.from({ length: hourCount }, () => new Map());
  for (const row of sightings) {
    const key = row && typeof row.key === 'string' ? row.key : 'unknown|unknown|unknown|unknown';
    totals.set(key, (totals.get(key) || 0) + 1);
    const hour = Math.min(hourCount - 1, Math.max(0, Math.floor((Number(row.t) || 0) / ENCOUNTER_SHAPE_HOUR_SECONDS)));
    buckets[hour].set(key, (buckets[hour].get(key) || 0) + 1);
  }
  const rows = [...totals.entries()].map(([key, total]) => {
    let peakHour = 0;
    for (const bucket of buckets) peakHour = Math.max(peakHour, bucket.get(key) || 0);
    return { key, total, perHour: total / windowHours, peakHour };
  }).sort((a, b) => b.perHour - a.perHour || a.key.localeCompare(b.key, 'en'));
  return {
    hours: windowHours,
    sightingCount: sightings.length,
    distinctShapes: rows.length,
    rows,
  };
}

export function evaluateEncounterRepetition(meter, options = {}) {
  const hours = Number.isFinite(options.hours) && options.hours > 0
    ? options.hours
    : ENCOUNTER_REPETITION_HOURS;
  const budget = Number.isFinite(options.budget) && options.budget > 0
    ? options.budget
    : ENCOUNTER_SHAPE_BUDGET_PER_HOUR;
  const summary = summarizeEncounterShapeMeter(meter, hours);
  const violations = summary.rows.filter((row) => row.perHour > budget);
  const errors = [];
  if (summary.sightingCount < 1) {
    errors.push('repetition meter recorded no encounter shapes over the sim window');
  }
  if (summary.distinctShapes < 2 && summary.sightingCount > 0) {
    errors.push(`repetition meter saw only ${summary.distinctShapes} distinct grammar shape(s)`);
  }
  for (const row of violations) {
    errors.push(
      `${row.key} at ${row.perHour.toFixed(2)}/h exceeds budget ${budget}/h (${row.total} over ${hours}h, peak hour ${row.peakHour})`,
    );
  }
  return {
    ok: errors.length === 0,
    hours,
    budget,
    seed: options.seed,
    sectorId: options.sectorId,
    violations,
    errors,
    ...summary,
  };
}

export function formatEncounterRepetitionReport(result) {
  const lines = [
    'check:content:repetition',
    `  seed ${result.seed ?? ENCOUNTER_REPETITION_SEED}  sector ${result.sectorId ?? ENCOUNTER_REPETITION_SECTOR_ID}  hours ${result.hours}  budget ${result.budget}/h`,
    `  scheduled ${result.sightingCount}  distinct shapes ${result.distinctShapes}  ${result.ok ? 'PASS' : 'FAIL'}`,
  ];
  const top = (result.rows || []).slice(0, 8);
  for (const row of top) {
    const mark = row.perHour > result.budget ? 'EXCEED' : 'ok';
    lines.push(`  ${mark}  ${row.perHour.toFixed(2)}/h  peak ${row.peakHour}  ${row.key}`);
  }
  if (!result.ok) {
    lines.push('  errors:');
    for (const error of result.errors || []) lines.push(`    - ${error}`);
  }
  return lines.join('\n');
}

function recordShapeOnScriptFire(d, live, state) {
  const simTime = d && typeof d.now === 'function' ? d.now() : undefined;
  recordEncounterShapeSighting(state, live, simTime);
}

function withShapeMeter(script) {
  if (!script || typeof script.fire !== 'function') return script;
  const fire = script.fire.bind(script);
  return Object.freeze({
    ...script,
    fire(d, live, state) {
      recordShapeOnScriptFire(d, live, state);
      return fire(d, live, state);
    },
  });
}

/** Script registry, keyed by the `script` field on encounter shapes. */
export const ENCOUNTER_SCRIPTS = Object.freeze({
  toll: withShapeMeter(toll),
  patrolScan: withShapeMeter(patrolScan),
  ambush: withShapeMeter(ambush),
  distress: withShapeMeter(distress),
  convoy: withShapeMeter(convoy),
  traderRun: withShapeMeter(traderRun),
  patrolBeat: withShapeMeter(patrolBeat),
  salvageSignal: withShapeMeter(salvageSignal),
  whisper: withShapeMeter(whisper),
  namedHunter: withShapeMeter(namedHunter),
  bountyHunter: withShapeMeter(bountyHunter),
  claimThreat: withShapeMeter(claimThreat),
  uniqueWreckHeldMass: withShapeMeter(uniqueWreckHeldMass),
  uniqueWreckPingElite: withShapeMeter(uniqueWreckPingElite),
  uniqueWreckSilverDraftCleaner: withShapeMeter(uniqueWreckSilverDraftCleaner),
  uniqueWreckLongChordWarden: withShapeMeter(uniqueWreckLongChordWarden),
  uniqueWreckCassandraHardliners: withShapeMeter(uniqueWreckCassandraHardliners),
  uniqueWreckNestbreakerAdmirers: withShapeMeter(uniqueWreckNestbreakerAdmirers),
  uniqueWreckChoirTenderInvestigator: withShapeMeter(uniqueWreckChoirTenderInvestigator),
  uniqueWreckCeresRefineryTender: withShapeMeter(uniqueWreckCeresRefineryTender),
  weirAmbush: withShapeMeter(weirAmbush),
});
