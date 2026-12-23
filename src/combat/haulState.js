// Reads and short notes about the haul: the body on the pilot's Rope, or one let go a moment ago.
// The numbers live in src/data/haul.js and the wrecks aboard belong to src/systems/haul.js. Nothing
// here is saved, hashed or sent to the page: the memory is WeakMaps keyed by state and by wreck.
//
// Why it remembers velocities: a contact is published after the solver has answered it, so by then
// a light body that met a ship has already stopped. The haul is judged by the speed it had going
// into that step, which is what `rememberHaulVelocity` writes down just before physics runs.
import { isHostileForAI } from '../ai/engagementAuthority.js';
import { isDynamicPhysicsBodyEntity } from '../core/physicsAuthority.js';
import { HAUL } from '../data/haul.js';
import { isClaimed } from '../matter/aggregateEligibility.js';
import { forEachPloughing, isPloughing } from './ploughFlight.js';

const MEMORY = new WeakMap();
// The wrecks that may stick: what the ship weighed, when its wreck stood, when it last left a haul.
const STAMPS = new WeakMap();
const FROM = { x: 0, z: 0 };

function memoryOf(state) {
  let memory = MEMORY.get(state);
  if (!memory) {
    MEMORY.set(state, memory = {
      now: { tick: -1, count: 0, rows: [] },
      before: { tick: -1, count: 0, rows: [] },
      asked: { count: 0, rows: [] },
      notes: new Map(),
      scrap: { count: 0, rows: [] },
    });
  }
  return memory;
}

const generationOf = body => body.occupantGeneration ?? null;

function rowFor(page, body) {
  const generation = generationOf(body);
  for (let i = 0; i < page.count; i++) {
    const row = page.rows[i];
    if (row.id === body.id && row.generation === generation) return row;
  }
  return null;
}

// Rows are reused, so a swing costs no garbage.
function write(page, body, x, z) {
  let row = rowFor(page, body);
  if (!row) {
    row = page.rows[page.count] || (page.rows[page.count] = { id: null, generation: null, x: 0, z: 0 });
    page.count++;
    row.id = body.id;
    row.generation = generationOf(body);
  }
  row.x = Number(x) || 0;
  row.z = Number(z) || 0;
}

function heldBody(state) {
  const line = state.player && state.player.tether;
  if (!line || !line.active || line.targetId == null) return null;
  const body = state.entities.get(line.targetId);
  return body && body.alive !== false ? body : null;
}

function rememberBody(body, state) {
  const page = memoryOf(state).now;
  if (!rowFor(page, body)) write(page, body, body.vel && body.vel.x, body.vel && body.vel.z);
}

/** Call once a tick, before physics: the speed the haul and every body just let go go in with. */
export function rememberHaulVelocity(state) {
  const memory = memoryOf(state);
  const page = memory.before;
  memory.before = memory.now;
  memory.now = page;
  page.tick = state.tick;
  page.count = 0;
  // A speed asked for since the last step lands inside the next one. It goes on record in place of
  // the stopped body the last contact left, or a second ship met in that step would not break.
  const { asked, notes } = memory;
  for (let i = 0; i < asked.count; i++) {
    const row = asked.rows[i];
    const body = state.entities.get(row.id);
    if (body && body.alive !== false && generationOf(body) === row.generation) write(page, body, row.x, row.z);
  }
  asked.count = 0;
  const held = heldBody(state);
  if (held) rememberBody(held, state);
  forEachPloughing(state, rememberBody);
  if (notes.size > 0) {
    for (const [victimId, note] of notes) {
      if (state.tick - note.tick > HAUL.hitNoteTicks) notes.delete(victimId);
    }
  }
  const { scrap } = memory;
  for (let i = scrap.count - 1; i >= 0; i--) {
    const row = scrap.rows[i];
    if (state.tick - row.tick <= HAUL.scrapTicks) continue;
    scrap.rows[i] = scrap.rows[--scrap.count];
    scrap.rows[scrap.count] = row;
  }
}

/** The velocity a haul body went into `tick` with, else its newest earlier one, else null. */
export function haulVelocityBefore(state, body, tick) {
  const memory = MEMORY.get(state);
  if (!memory || !body) return null;
  if (memory.now.tick <= tick) {
    const row = rowFor(memory.now, body);
    if (row) return row;
  }
  return memory.before.tick <= tick ? rowFor(memory.before, body) : null;
}

/**
 * Record the velocity the haul should have after this step. The slowest ask of a step stands, so a
 * break counts once however many ships it broke, and counts over the scrap met beside it. Returns
 * the velocity the body would have had without this ask, or null when an earlier ask stands.
 */
export function askHaulVelocity(state, body, x, z) {
  const { asked } = memoryOf(state);
  const row = rowFor(asked, body);
  if (row && !(Math.hypot(x, z) < Math.hypot(row.x, row.z))) return null;
  const from = row || body.vel;
  FROM.x = Number(from && from.x) || 0;
  FROM.z = Number(from && from.z) || 0;
  write(asked, body, x, z);
  return FROM;
}

/** The velocity asked for the haul's next step, or null when nothing asked for one. */
export function haulVelocityAsked(state, body) {
  const memory = MEMORY.get(state);
  return memory ? rowFor(memory.asked, body) : null;
}

/**
 * What the haul is, when `body` is it: `held` on the Rope, or let go less than PLOUGH_FLIGHT_TICKS
 * ago. Null for every other body, the pilot, a boss and anything the solver cannot move. With wrecks
 * aboard the core still counts at its own mass, and `livingMass` is what those ships weighed alive.
 */
export function readHaul(state, body) {
  if (!body || body.alive === false || body.id === state.playerId) return null;
  const line = state.player && state.player.tether;
  const held = !!(line && line.active && line.targetId === body.id);
  if (!held && !isPloughing(state, body)) {
    // The ship it just met may have stopped it, and F may have cut the Rope after this very step's
    // contact. Either way it went into the step as the haul.
    const page = MEMORY.get(state)?.now;
    if (!page || page.count === 0 || state.tick - page.tick > 1 || !rowFor(page, body)) return null;
  }
  if (!body.physicsBody || body.physicsBody.dynamic === false || body.data?.boss != null) return null;
  const aboard = state.haul;
  let coreMass = body.mass, livingMass = 0, count = 0;
  if (aboard && aboard.coreId === body.id && aboard.coreGen === generationOf(body)) {
    coreMass = aboard.coreMass;
    for (const ship of aboard.ships) { livingMass += ship.mass; count++; }
  }
  // A ship broken a moment ago in this same step already counts.
  if (aboard) for (const ship of aboard.waiting) if (ship.coreId === body.id) { livingMass += ship.mass; count++; }
  return { held, coreMass, livingMass, count };
}

/** Mark a dead ship's wreck as one that may stick to a haul. A wreck with no mark never does. */
export function stampHaulWreck(state, wreck, { mass, victimId }) {
  STAMPS.set(wreck, { life: generationOf(wreck), mass, victimId, tick: state.tick, leftTick: null });
}

/** The mark on this life of the wreck, or null. */
export function readHaulStamp(wreck) {
  const stamp = STAMPS.get(wreck);
  return stamp && stamp.life === generationOf(wreck) ? stamp : null;
}

/** The wreck has just come off a haul: it stays off for HAUL.returnWaitTicks. */
export function noteHaulLeft(state, wreck) {
  const stamp = readHaulStamp(wreck);
  if (stamp) stamp.leftTick = state.tick;
}

/**
 * May this wreck stick to a haul now, when it has stood for at least `minAge` ticks? Its salvage does
 * not hold it back. Mission and lasting world bodies stay where they are, and so does anything
 * another tool already owns.
 */
export function haulMaySeat(state, wreck, minAge) {
  const stamp = wreck && wreck.alive !== false && wreck.type === 'wreck' && !wreck._haul ? readHaulStamp(wreck) : null;
  if (!stamp || state.tick - stamp.tick < minAge) return false;
  if (stamp.leftTick !== null && state.tick - stamp.leftTick < HAUL.returnWaitTicks) return false;
  if (!(wreck.mass >= HAUL.looseMinMass) || !wreck.physicsBody || !isDynamicPhysicsBodyEntity(wreck)) return false;
  const { flags, data } = wreck;
  return !isClaimed(wreck) && !(flags && (flags.persistent || flags.missionPinned))
    && !(data && (data.persistent || data.missionPinned || data.missionTargetSlot != null || data.cargoManifest));
}

/** One note per victim: which body broke it and where. Written before the kill that reads it. */
export function noteHaulHit(state, { victimId, victimGen, coreId, coreGen, tick, x, z }) {
  memoryOf(state).notes.set(victimId, {
    victimGen: victimGen ?? null, coreId, coreGen: coreGen ?? null, tick, x, z,
  });
}

/** The note for this life of the victim, or null once HAUL.hitNoteTicks have passed. */
export function readHaulHit(state, victimId, victimGen) {
  const note = MEMORY.get(state)?.notes.get(victimId);
  return note && note.victimGen === (victimGen ?? null) && state.tick - note.tick <= HAUL.hitNoteTicks
    ? note : null;
}

/** Record `piece` as something left behind by a ship that `core` has just broken. Safe to repeat. */
export function noteHaulScrap(state, core, piece) {
  if (isHaulScrap(state, core, piece)) return;
  const { scrap } = memoryOf(state);
  const row = scrap.rows[scrap.count] || (scrap.rows[scrap.count] = {});
  scrap.count++;
  row.id = piece.id;
  row.generation = generationOf(piece);
  row.coreId = core.id;
  row.coreGen = generationOf(core);
  row.tick = state.tick;
}

/**
 * The haul that broke a ship goes through everything it left, also the shard that comes after the kill
 * and that wreck:settled does not name. `facts` is what settleFacts read inside that kill.
 */
export function noteHaulLeavings(state, facts, piece) {
  const core = facts && facts.coreId != null && piece ? state.entities.get(facts.coreId) : null;
  if (core && generationOf(core) === facts.coreGen) noteHaulScrap(state, core, piece);
}

/** True when `piece` came out of a ship `core` broke in the last HAUL.scrapTicks. */
export function isHaulScrap(state, core, piece) {
  const scrap = MEMORY.get(state)?.scrap;
  if (!scrap) return false;
  for (let i = 0; i < scrap.count; i++) {
    const row = scrap.rows[i];
    if (row.id === piece.id && row.generation === generationOf(piece)
      && row.coreId === core.id && row.coreGen === generationOf(core)) return state.tick - row.tick <= HAUL.scrapTicks;
  }
  return false;
}

/**
 * What a dead ship leaves behind, for `wreck:settled`. `p` is the entity:killed payload, and this is
 * read inside that kill: the wreck may come later, when the ship itself is gone. Null without a victim.
 */
export function settleFacts(state, p) {
  const victim = p && p.id != null ? state.entities?.get(p.id) : null;
  if (!victim) return null;
  const pilot = state.entities.get(state.playerId);
  const note = readHaulHit(state, victim.id, victim.occupantGeneration);
  return {
    victimId: victim.id,
    mass: victim.mass,
    // May this wreck stick to a haul?
    sticks: victim.type === 'ship' && victim.data?.boss == null && isHostileForAI(state, victim, pilot),
    coreId: note ? note.coreId : null,
    coreGen: note ? note.coreGen : null,
    x: note ? note.x : null,
    z: note ? note.z : null,
  };
}

/** The one event for a dead ship whose wreck now stands in the world, whichever owner made it. */
export function announceWreckSettled(bus, facts, pieces) {
  if (facts && bus) bus.emit('wreck:settled', { ...facts, pieceIds: pieces.map(piece => piece.id) });
}
