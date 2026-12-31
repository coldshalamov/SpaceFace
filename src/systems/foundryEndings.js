// How a door stage of the Foundry level ends, for the owner of the round (survivalWave.js).
//
//   wall_down    its ships are dead, and its wall is out of the way. However it fell, late ships and all.
//   fly_through  the wall is out of the way and the pilot is through the hole. Who is still alive is let go.
//
// Both are asked of the hall as it stands, never remembered from an event, so there is nothing to miss: a pilot
// who is past the wall has gone through it. A stage that ends when its ships are dead has nothing to ask here.

import { haulTouched } from '../combat/haulState.js';
import { FOUNDRY_TRAIN, FOUNDRY_WALLS } from '../data/foundryStages.js';
import { activeFoundryHall } from './foundryHallRuntime.js';

const WALLS = new Map(FOUNDRY_WALLS.map((wall) => [wall.id, wall]));
/** From the middle of a wall to its far face. */
const WALL_HALF_WU = 24;
/** An empty room gets the next pack this long after its last ship. */
const NEXT_PACK_TICKS = 45;
/** Past the edge of the glass at its widest. */
export const OUT_OF_SIGHT_WU = 480;
/** So few ships, all out of sight for so long, are an empty room to the pilot. */
const STRAGGLERS = 2;
const NOBODY_SEEN_TICKS = 90;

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

let asked = null;
const isAsked = (body) => body === asked;
/** On the pilot's Rope, or aboard his haul on the Rope or in the air. */
function inHand(state, entity) {
  const rope = state.player?.tether;
  asked = entity;
  const held = (rope?.active && rope.targetId === entity.id) || !!haulTouched(state, isAsked);
  asked = null;
  return held;
}

/** The pilot is through and the round is over: this one breaks off, and is worth nothing from now on. */
export function letGo(entity) {
  const data = entity.data ||= {};
  data.paysNothing = true;
  data.ai ||= {};
  data.ai.forceFlee = data.ai.swarmPanicked = true;
}

/**
 * Take away the ships that were let go: out of the pilot's sight as they get there, and all of them when the
 * next round is set up (`all`). One on his Rope or in his haul stays until he lets go of it.
 */
export function clearLetGo(state, helpers, gone, all) {
  const pilot = state.entities.get(state.playerId);
  let kept = 0;
  for (let i = 0; i < gone.length; i++) {
    const { entity, life } = gone[i];
    if (entity.alive === false || (entity.occupantGeneration ?? null) !== life) continue;
    const far = !pilot || Math.hypot(entity.pos.x - pilot.pos.x, entity.pos.z - pilot.pos.z) > OUT_OF_SIGHT_WU;
    if ((all || far) && !inHand(state, entity)) helpers.removeEntity(entity.id);
    else gone[kept++] = gone[i];
  }
  gone.length = kept;
}
