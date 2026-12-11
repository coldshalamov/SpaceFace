// "Bowl the raider rack" — the lane, the hold and the strike tally for the rack_bowl set piece.
//
// Five raiders are parked in a wedge on the lane mouth, three rocks sit on the approach and a
// reef stands behind them. Unlike the other authored pieces the cast is STAGED along one lane
// instead of scattered around the pilot, the pins hold station with guns cold until something
// touches them, and the strike — pins that fall while one rock has the rack live — is what pays.
//
// Helper for the registered missions owner (src/systems/missionObjectiveOps.js stages and
// contacts it, src/systems/missions.js steps and settles it). Geometry, doctrine records and
// tally math: no bus, no spawn, no pay, no clock of its own. Every number it keeps lives on
// mission.params, so a save carries the lane, the fallen pins and the open strike window.

import { ActivityKind, RulesOfEngagement, normalizeActivity, setEntityDoctrine } from '../ai/doctrine.js';
import { AUTHORED_SET_PIECE_ENCOUNTERS } from '../data/encounters/set-piece-authored.js';

export const RACK_BOWL_ID = 'rack_bowl';
export const RACK_PIN_ROLE = 'rack_raider';

export const RACK_BOWL_METHODS = Object.freeze({
  bowl: 'bowl_the_rack',
  cut: 'cut_down_the_rack',
});

export const RACK_BOWL_TUNING = Object.freeze({
  // How long a rock keeps the rack live after it strikes. A released mass stays "the pilot's
  // whip" for six seconds (masslineImpacts WHIP_SLING_WINDOW_S); the window outlives that so a
  // pin that tumbles into its neighbour a beat later still belongs to the throw that started it.
  strikeWindowS: 6,
  // A bowled pin is now the thing flying into its neighbours: each one keeps the rack live.
  chainWindowS: 3,
  // A ball that left the line under speed is in flight; the window waits this long for it.
  flightWindowS: 10,
  // Strike pay: a rack of this many pins or more cleared by one rock.
  strikeMinPins: 4,
  pinCr: 150,        // every pin a rock takes down
  strikeCr: 1200,    // the whole rack off one rock, instead of the per-pin sum
  // The parked wedge station-keeps on its own slots; once woken it fights where it stands.
  holdLeashWu: 120,
  wakeLeashWu: 2600,
});

const HOLD_REASON = 'rack_bowl:holding';
const WAKE_REASON = 'rack_bowl:woken';

/** True for the rack piece on the live instance (an authored set piece by its catalog id). */
export function rackBowlOf(mission) {
  return !!(mission && mission.type === 'authored_set_piece'
    && mission.params && mission.params.authoredSetPieceId === RACK_BOWL_ID);
}

/**
 * The strike record. Created on first touch and carried on mission.params from then on, so a
 * save carries the fallen pins and the open strike window. A pin is down when its kill is
 * reported, never when it is missing: a cast unloaded by a sector change is not a rack that
 * fell. `pending` holds kills the step has not read yet (it does not run every tick), so one
 * reported a moment before a save is still waiting after the Continue.
 */
export function rackBowlTally(mission) {
  mission.params = mission.params || {};
  return mission.params.rackBowl || (mission.params.rackBowl = {
    version: 1,
    pending: 0,      // kills reported since the step last read the rack
    fallen: 0,       // pins down, however they went
    bowled: 0,       // pins that fell while a rock had the rack live
    chain: 0,        // bowled pins in a row, unbroken by the guns
    best: 0,         // the longest chain
    rocks: 0,        // mass strikes on the rack
    liveUntil: null,
  });
}

/** How many pins the rack was staged with, read from the encounter. */
export function rackBowlPinCount(mission) {
  const definition = AUTHORED_SET_PIECE_ENCOUNTERS[RACK_BOWL_ID];
  const actor = definition && definition.actors.find((row) => row.role === RACK_PIN_ROLE);
  return Math.max(1, (actor && actor.count) || 1);
}

/** The pins of this contract that are standing right now. */
export function rackBowlPins(owner, mission) {
  const pins = [];
  for (const id of mission.targetEntityIds || []) {
    const entity = owner.state.entities.get(id);
    if (entity && entity.alive !== false && entity.data && entity.data.missionTag === mission.id
      && entity.data.physicalRole === RACK_PIN_ROLE) pins.push(entity);
  }
  return pins;
}

/**
 * The one ship actor a staged cast stages, or null when a lane stages more than one ship role.
 * A body restored from a world record keeps its tag and its AI but not its authored role, so
 * the owner puts this role back on the contract's live ships.
 */
export function stagedShipActor(encounter) {
  const ships = ((encounter && encounter.actors) || []).filter((actor) => actor.kind === 'ship');
  return ships.length === 1 ? ships[0] : null;
}

// ── the lane ────────────────────────────────────────────────────────────────────────────────
// `forward` runs away from the pilot, down the lane toward the reef; `side` runs across it.

/** The lane frame from where the pilot stands to the rack's centre; null for a degenerate one. */
export function laneFrom(origin, centre) {
  const dx = centre.x - origin.x;
  const dz = centre.z - origin.z;
  const len = Math.hypot(dx, dz);
  if (!(len > 1)) return null;
  return { x: centre.x, z: centre.z, ux: dx / len, uz: dz / len };
}

export function lanePoint(lane, forwardWu, sideWu) {
  return {
    x: lane.x + lane.ux * forwardWu - lane.uz * sideWu,
    z: lane.z + lane.uz * forwardWu + lane.ux * sideWu,
  };
}

/** The farthest any staged actor's hull stands from the rack's centre. */
export function laneReachWu(encounter) {
  let reach = 0;
  for (const actor of encounter.actors || []) {
    const radius = Number(actor.radius) || 12;
    for (const offset of actor.stagingByIndex || []) {
      reach = Math.max(reach, (Number(offset && offset.forwardWu) || 0) + radius);
    }
  }
  return reach;
}

// ── the hold ────────────────────────────────────────────────────────────────────────────────

/** A parked pin's doctrine: station-keeping on its own wedge slot, guns cold. */
export function rackBowlHold(pos, tick) {
  return {
    activity: normalizeActivity({
      kind: ActivityKind.LOITER,
      reason: HOLD_REASON,
      anchor: { x: pos.x, z: pos.z },
      leashRadius: RACK_BOWL_TUNING.holdLeashWu,
      startedTick: tick,
    }),
    roe: RulesOfEngagement.HOLD_FIRE,
  };
}

function heldByRack(entity) {
  const ai = entity && entity.data && entity.data.ai;
  return !!(ai && ai.activity && ai.activity.reason === HOLD_REASON);
}

/** Something touched the rack: every pin still holding breaks off and fights where it stands.
 *  Returns how many woke, so the caller says the line once. */
export function rackBowlWake(entities, tick) {
  let woken = 0;
  for (const entity of entities) {
    if (!entity || entity.alive === false || !entity.pos || !heldByRack(entity)) continue;
    setEntityDoctrine(entity, {
      activity: {
        kind: ActivityKind.ATTACK_RUN,
        reason: WAKE_REASON,
        anchor: { x: entity.pos.x, z: entity.pos.z },
        leashRadius: RACK_BOWL_TUNING.wakeLeashWu,
        startedTick: tick,
      },
      roe: RulesOfEngagement.WEAPONS_FREE,
    });
    woken += 1;
  }
  return woken;
}

// ── the strike ──────────────────────────────────────────────────────────────────────────────

const rackLive = (tally, now) => tally.liveUntil != null && now <= tally.liveUntil;

/** Mass struck a pin: the strike window opens, or stays open from this contact. */
export function rackBowlRockOnRack(tally, now) {
  tally.rocks += 1;
  tally.liveUntil = Math.max(tally.liveUntil || 0, now + RACK_BOWL_TUNING.strikeWindowS);
}

/** A ball left the line under speed, toward the rack or not: the window waits for it to land. */
export function rackBowlBallThrown(tally, now) {
  tally.liveUntil = Math.max(tally.liveUntil || 0, now + RACK_BOWL_TUNING.flightWindowS);
}

/** The pilot opened fire. From here the rack is the guns' work until mass touches it again. */
export function rackBowlGunsFired(tally) {
  if (tally.liveUntil == null) return;
  tally.liveUntil = null;
  tally.chain = 0;
}

/**
 * A pin went down. Returns true when it was bowled — a rock had the rack live — and keeps the
 * rack live a moment longer, because this pin is now what is flying into its neighbours.
 */
export function rackBowlPinDown(tally, now) {
  tally.fallen += 1;
  if (!rackLive(tally, now)) {
    tally.chain = 0;
    return false;
  }
  tally.bowled += 1;
  tally.chain += 1;
  if (tally.chain > tally.best) tally.best = tally.chain;
  tally.liveUntil = now + RACK_BOWL_TUNING.chainWindowS;
  return true;
}

/** The whole rack off one rock. */
export function rackBowlIsStrike(tally, pins) {
  return pins >= RACK_BOWL_TUNING.strikeMinPins && tally.best >= pins;
}

/** How the rack went down. Mass decides a tie, the way it does for a capital. */
export function rackBowlMethod(tally) {
  return tally.bowled * 2 >= tally.fallen ? RACK_BOWL_METHODS.bowl : RACK_BOWL_METHODS.cut;
}

/** Strike pay on top of the contract: per bowled pin, or the strike purse for the whole rack. */
export function rackBowlBonusCr(mission) {
  const tally = mission && mission.params && mission.params.rackBowl;
  if (!tally || !rackBowlOf(mission)) return 0;
  if (rackBowlIsStrike(tally, rackBowlPinCount(mission))) return RACK_BOWL_TUNING.strikeCr;
  return tally.bowled * RACK_BOWL_TUNING.pinCr;
}

// ── what the pilot reads ────────────────────────────────────────────────────────────────────

const CHAIN_LINES = Object.freeze([null, null, 'Two off one rock.', 'Three off one rock.',
  'Four off one rock.', 'Five off one rock.']);

/** The line for the pin that just fell, or null when there is nothing worth saying yet. */
export function rackBowlPinLine(tally, pins) {
  if (rackBowlIsStrike(tally, pins)) return `Strike. All ${numberWord(pins)} off one rock.`;
  return CHAIN_LINES[tally.chain] || null;
}

/** One objective line that carries the count, for the tracker and the Mission Log. */
export function rackBowlNavLine(mission) {
  const tally = mission.params.rackBowl;
  const pins = rackBowlPinCount(mission);
  const left = pins - tally.fallen;
  if (left <= 0) return 'Rack is down';
  const down = `${tally.fallen}/${pins} down`;
  return tally.chain > 1 ? `${down} · ${numberWord(tally.chain)} off one rock` : down;
}

function numberWord(n) {
  return ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'][n] || String(n);
}

// ── the step ────────────────────────────────────────────────────────────────────────────────

/**
 * Read the rack's reported kills and settle the contract on the step that takes the last pin.
 * A fall is a kill the owner was told about (`pending`), never a body that went missing: the
 * sector evicts its residents before it changes hands, so an absent rack may simply be unloaded.
 * The strike window is read here rather than at the kill, so the rock that struck first and
 * opened the rack in the same tick still owns the pin it took with it.
 *
 * The owner calls this once per step while the contract is active. Only in the lane's sector:
 * elsewhere the pins are not on the board, and a kill waits in `pending` until the pilot is back.
 */
export function driveRackBowl(owner, mission, index) {
  const state = owner.state;
  const tally = rackBowlTally(mission);
  const pins = rackBowlPinCount(mission);
  if (state.world.currentSectorId !== mission.destSectorId) return;

  const now = Number(state.simTime) || 0;
  // One line per step, the highest: a strike lands inside a second and must not talk over itself.
  let line = null;
  for (let kills = Number(tally.pending) || 0; kills > 0; kills -= 1) {
    if (rackBowlPinDown(tally, now)) line = rackBowlPinLine(tally, pins) || line;
  }
  tally.pending = 0;
  mission.objectiveTarget = pins;
  mission.objectiveProgress = Math.min(pins, tally.fallen);
  if (line) owner._sayStoryLine(line, 4);
  if (tally.fallen < pins) return;
  owner._completePhysical(mission, index, rackBowlMethod(tally));
}
