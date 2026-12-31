// How a door stage of the Foundry level ends, for the owner of the round (survivalWave.js).
//
//   wall_down    its ships are dead, and its wall is out of the way. However it fell, late ships and all.
//   fly_through  the wall is out of the way and the pilot is through the hole. Who is still alive is let go.
//
// Both are asked of the hall as it stands, never remembered from an event, so there is nothing to miss: a pilot
// who is past the wall has gone through it. A stage that ends when its ships are dead has nothing to ask here.

import { haulTouched } from '../combat/haulState.js';
import { foundryDoorsFrom, foundryHallRoute } from '../data/foundryHall.js';
import { FOUNDRY_TRAIN, FOUNDRY_WALLS } from '../data/foundryStages.js';
import { activeFoundryHall } from './foundryHallRuntime.js';

const WALLS = new Map(FOUNDRY_WALLS.map((wall) => [wall.id, wall]));
/** From the middle of a wall to its far face. */
const WALL_HALF_WU = 24;
/** An empty room gets the next pack this long after its last ship. */
const NEXT_PACK_TICKS = 45;
/** Past the edge of the glass at its widest. */
export const OUT_OF_SIGHT_WU = 480;
/** In front of a door, clear of the wall it hangs in. */
const DOORSTEP_WU = 60;
/** So few ships, all out of sight for so long, are an empty room to the pilot. */
const STRAGGLERS = 2;
const NOBODY_SEEN_TICKS = 90;
/** A ship that was let go and is still in his sight after so long is stuck. Most are away within ten seconds. */
export const LET_GO_LASTS_TICKS = 40 * 60;

/** The ending that asks for more than dead ships, or null. Null in a hall with no inner walls to ask about. */
export function foundryEndingOf(state, stage) {
  const ending = stage?.ending;
  if (ending?.kind !== 'wall_down' && ending?.kind !== 'fly_through') return null;
  return activeFoundryHall(state)?.walls ? ending : null;
}

export function foundryWallDown(state, ending) {
  return activeFoundryHall(state).walls[ending.wall] === 'open';
}

export function foundryFlownThrough(state, ending) {
  if (!foundryWallDown(state, ending)) return false;
  const pilot = state.entities.get(state.playerId);
  if (!pilot || pilot.alive === false) return false;
  return (pilot.pos.x - activeFoundryHall(state).at.x - WALLS.get(ending.wall).x) * ending.toward > WALL_HALF_WU;
}

/** From the train's horn until it moves: the door is half a second falling, and then he has a full warning to look at. */
export const FOUNDRY_TRAIN_LEAVES_S = 2;

/** Behind the freight door stands the train. It comes out into the Court; one already on its way ignores this. */
export function sendFoundryTrain(bus, ending) {
  if (ending.wall === 'west_freight') bus.emit('freight:trainSend', { toX: FOUNDRY_TRAIN.wedge.x, afterS: FOUNDRY_TRAIN_LEAVES_S });
}

/**
 * Nobody is left in the room and more are owed: the next pack comes now, and the ones after it keep their times.
 * `pending` is the wave owner's list of { entry }, and `tick` its own clock. Gives how many ships that hurried.
 */
export function hurryNextPack(pending, tick) {
  let next = Infinity;
  for (const { entry } of pending) next = Math.min(next, entry.atTick);
  if (!(next > tick + NEXT_PACK_TICKS)) return 0;
  let ships = 0;
  for (const { entry } of pending) {
    if (entry.atTick !== next) continue;
    entry.atTick = tick + NEXT_PACK_TICKS;
    ships += entry.count;
  }
  return ships;
}

/**
 * How many ticks the pilot has had nobody to look at: only a straggler or two left, and those out of his sight.
 * `census` is the wave owner's count of his round, `before` what this gave a tick ago.
 */
export function ticksWithNobody(state, census, before) {
  if (census.actionable === 0) return NOBODY_SEEN_TICKS;
  const pilot = state.entities.get(state.playerId);
  if (census.actionable > STRAGGLERS || !pilot) return 0;
  for (let i = 0; i < census.count; i++) {
    const { entity } = census.rows[i];
    if (entity && entity.alive !== false && Math.hypot(entity.pos.x - pilot.pos.x, entity.pos.z - pilot.pos.z) <= OUT_OF_SIGHT_WU) return 0;
  }
  return before + 1;
}

export const nobodyToFight = (ticks) => ticks >= NOBODY_SEEN_TICKS;

/** Could the pilot see this body go? Nothing in the staged level may blink out while he can. */
export function inSight(state, { pos }) {
  const pilot = state.entities.get(state.playerId);
  return !!pilot && Math.hypot(pos.x - pilot.pos.x, pos.z - pilot.pos.z) <= OUT_OF_SIGHT_WU;
}

let asked = null;
const isAsked = (body) => body === asked;
/** On the pilot's Rope, or aboard his haul on the Rope or in the air. */
export function inHand(state, entity) {
  const rope = state.player?.tether;
  asked = entity;
  const held = (rope?.active && rope.targetId === entity.id) || !!haulTouched(state, isAsked);
  asked = null;
  return held;
}

/**
 * The pilot is through and the round is over: this one breaks off, unarmed, and is worth nothing from now on. It
 * belongs to no round, so whoever counts a round's ships leaves it out (`letGo`), and its place is free at once.
 */
export function letGo(entity, helpers) {
  const data = entity.data ||= {};
  data.paysNothing = data.letGo = true;
  data.ai ||= {};
  data.ai.forceFlee = data.ai.swarmPanicked = true;
  data.ai.roe = 'hold_fire';
  helpers.spawnBudget?.releaseEntity(entity.id, entity);
}

/**
 * Where a ship that was let go steers: for the door that lies furthest behind it as the pilot sees it, by the ways
 * that are open. Without this it would only turn its back on him, and at a wall between them go round to him.
 */
export function letGoRoute(state, entity, out) {
  const hall = activeFoundryHall(state);
  const pilot = state.entities.get(state.playerId);
  if (!hall || !pilot) return false;
  const { x, z } = entity.pos;
  let to = null, most = -Infinity;
  for (const door of foundryDoorsFrom(hall, x, z)) {
    const his = Math.hypot(door.pos.x - pilot.pos.x, door.pos.z - pilot.pos.z);
    if (his < OUT_OF_SIGHT_WU + DOORSTEP_WU) continue;
    const lead = his - Math.hypot(door.pos.x - x, door.pos.z - z);
    if (lead > most) { most = lead; to = door; }
  }
  if (!to) return false;
  const toX = to.pos.x + to.normal.x * DOORSTEP_WU, toZ = to.pos.z + to.normal.z * DOORSTEP_WU;
  if (!foundryHallRoute(hall, x, z, toX, toZ, out)) { out.x = toX; out.z = toZ; }
  return true;
}

/**
 * Take away the ships that were let go, each once it is out of the pilot's sight, whatever round it is by then. One
 * on his Rope or in his haul stays until he lets go of it. One that cannot get away is not left to live for ever: it
 * breaks up where it is, for all to see, and is nobody's kill.
 */
export function clearLetGo(state, bus, helpers, gone) {
  let kept = 0;
  for (let i = 0; i < gone.length; i++) {
    const row = gone[i];
    const { entity, life } = row;
    if (entity.alive === false || (entity.occupantGeneration ?? null) !== life) continue;
    if (!inHand(state, entity)) {
      if (!inSight(state, entity)) { helpers.removeEntity(entity.id); continue; }
      if (++row.seen > LET_GO_LASTS_TICKS) {
        entity.alive = false;
        bus.emit('entity:killed', { id: entity.id, tick: state.tick });
        continue;
      }
    }
    gone[kept++] = row;
  }
  gone.length = kept;
}
