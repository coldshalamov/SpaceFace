// Reads and short notes about the haul: the body on the pilot's Rope, or one let go a moment ago.
// The numbers live in src/data/haul.js and the wrecks aboard belong to src/systems/haul.js. Nothing
// here is saved, hashed or sent to the page: the memory is WeakMaps keyed by state and by wreck.
//
// Why it remembers velocities: a contact is published after the solver has answered it, so by then
// a light body that met a ship has already stopped. The haul is judged by the speed it had going
// into that step, which is what `rememberHaulVelocity` writes down just before physics runs.
import { isHostileForAI } from '../ai/hostility.js';
import { isDynamicPhysicsBodyEntity, resolvePhysicsBodySpec } from '../core/physicsAuthority.js';
import { isSwarmRun } from '../core/runState.js';
import { HAUL, haulStrength } from '../data/haul.js';
import { pilotHas } from '../data/pilotTree.js';
import { isClaimed } from '../matter/aggregateEligibility.js';
import { forEachPloughing, isPloughing } from './ploughFlight.js';

const MEMORY = new WeakMap();
// The wrecks that may stick: what the ship weighed and when its wreck stood.
const STAMPS = new WeakMap();
// When a body last came off a haul, and what knocked it off. Apart from the stamps: a crate that
// carried a haul never had one, and a ship lost to a wall no longer does.
const LEFT = new WeakMap();
const FROM = { x: 0, z: 0 };

function memoryOf(state) {
  let memory = MEMORY.get(state);
  if (!memory) {
    MEMORY.set(state, memory = {
      now: { tick: -1, count: 0, rows: [] },
      before: { tick: -1, count: 0, rows: [] },
      asked: { count: 0, rows: [] },
      notes: new Map(),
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
  // One in the air is a haul until it bursts, long after a thrown body stops ploughing.
  const flying = state.haulFlying;
  const thrown = flying && state.entities.get(flying.coreId);
  if (thrown && thrown.alive !== false && generationOf(thrown) === flying.coreGen) rememberBody(thrown, state);
  if (notes.size > 0) {
    for (const [victimId, note] of notes) {
      if (state.tick - note.tick > HAUL.hitNoteTicks) notes.delete(victimId);
    }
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

/** The haul in the air, when this body carries it, or null. */
function haulInAir(state, id, generation) {
  const flying = state.haulFlying;
  return flying && flying.coreId === id && flying.coreGen === generation ? flying : null;
}

/** The haul this body carries, on the Rope (state.haul) or in the air (state.haulFlying), or null. */
export function haulCarriedBy(state, id, generation) {
  const held = state.haul;
  return held && held.coreId != null && held.coreId === id && held.coreGen === generation ? held
    : haulInAir(state, id, generation);
}

/** True when the haul on the Rope has ships aboard and `id` is its core or one of them. */
export function haulHolds(state, id) {
  const haul = state && state.haul;
  if (!haul || haul.coreId == null || !haul.ships || haul.ships.length === 0) return false;
  if (id === haul.coreId) return true;
  for (const ship of haul.ships) if (ship.id === id) return true;
  return false;
}

/** The pilot has this body in Cold Grip, Orbit or Plow. Rope ownership is separate. */
export function pilotPowerHolds(state, entity) {
  const tk = state.player?.telekinesis;
  if (tk?.coldHeld?.includes(entity.id)) return true;
  for (let i = 0; i < 2; i++) {
    const slots = i ? state.fields?.plow?.held : tk?.orbit;
    if (!slots) continue;
    for (let j = 0; j < slots.length; j++) {
      const slot = slots[j];
      if (slot.id === entity.id && slot.generation === entity.occupantGeneration) return true;
    }
  }
  return false;
}

function haulCoreTouched(state, haul, test) {
  if (!haul || haul.coreId == null || !haul.ships || haul.ships.length === 0) return null;
  const core = state.entities?.get(haul.coreId);
  if (!core || (haul.coreGen != null && core.occupantGeneration !== haul.coreGen)) return null;
  if (test(core)) return core;
  for (const ship of haul.ships) {
    const body = state.entities?.get(ship.id);
    if (body && (ship.gen == null || body.occupantGeneration === ship.gen) && test(body)) return core;
  }
  return null;
}

/**
 * The core of the held haul, or else of the flying one, when `test(body)` is true for that core or
 * any ship aboard it; otherwise null. A bare body on the Rope carries no haul here.
 */
export function haulTouched(state, test) {
  if (!state || typeof test !== 'function') return null;
  return haulCoreTouched(state, state.haul, test) || haulCoreTouched(state, state.haulFlying, test);
}

/**
 * What this body weighs by itself. One that carries a haul weighs in as more: in the air as all of it, on
 * the Rope as what the pilot swings. Whoever breaks one, or asks how big a ship it was, asks here.
 */
export function ownMassOf(state, body) {
  const haul = haulCarriedBy(state, body.id, generationOf(body));
  return haul ? haul.coreMass : body.mass;
}

/** The same for its physics body: its own, not the one that stands for the whole lump. */
export function ownBodyOf(state, body) {
  const haul = haulCarriedBy(state, body.id, generationOf(body));
  return haul ? haul.coreBody : body.physicsBody;
}

/** The body an entity had before the haul took it, scaled when salvage has made it lighter since. */
export function ownBody(entity, saved, share) {
  const revision = Math.max(saved.revision || 0, (entity.physicsBody && entity.physicsBody.revision) || 0) + 1;
  const body = { ...saved, revision };
  if (share !== 1) {
    body.mass = saved.mass * share;
    if (Number.isFinite(saved.inertiaY)) body.inertiaY = saved.inertiaY * share;
  }
  return body;
}

/**
 * What a carrier or a ship aboard was before it joined, for a save: the haul itself is never saved, so
 * everything on it is written down as the loose body it will be. Null for every other body.
 */
export function haulOwnBody(state, entity) {
  const at = left => (left == null ? null : state.simTime + left);
  const generation = generationOf(entity);
  for (const haul of [state.haul, state.haulFlying]) {
    if (!haul || haul.coreId == null) continue;
    if (haul.coreId === entity.id && haul.coreGen === generation) {
      return { mass: haul.coreMass, physicsBody: ownBody(entity, haul.coreBody, 1), collides: entity.collides, despawnAt: at(haul.coreDespawnLeft) };
    }
    for (const ship of haul.ships) {
      if (ship.id !== entity.id || ship.gen !== generation) continue;
      const share = ship.ownMass > 0 ? entity.mass / ship.ownMass : 1;
      return { mass: entity.mass, physicsBody: ownBody(entity, ship.body, share), collides: ship.collides, despawnAt: at(ship.despawnLeft) };
    }
  }
  return null;
}

/** Does the pilot's Rope keep this body into the next round? It has to move, and not outweigh him too far. */
export function ropeKeepsBody(state, body) {
  const pilot = state.entities.get(state.playerId);
  return !!pilot && !!body && body.alive !== false && isDynamicPhysicsBodyEntity(body)
    && resolvePhysicsBodySpec(body).mass <= HAUL.roundMassRatio * resolvePhysicsBodySpec(pilot).mass;
}

/**
 * The ids of what stays the pilot's from one round to the next: the body on his Rope, every ship aboard it,
 * the plates orbiting him, and all of a throw still in the air. A room that is tidying itself up leaves these alone.
 */
export function haulKeepIds(state) {
  const ids = new Set();
  const held = heldBody(state), flying = state.haulFlying;
  if (held && ropeKeepsBody(state, held)) ids.add(held.id);
  if (flying) ids.add(flying.coreId);
  for (const haul of [state.haul, flying]) if (haul) for (const ship of haul.ships) ids.add(ship.id);
  for (const plate of state.player?.telekinesis?.orbit || []) ids.add(plate.id);
  return ids;
}

/** Did the pilot throw this body in the last four seconds, off the Rope or out of a haul that burst (stampPlayerThrow)? */
export function pilotJustThrew(state, body) {
  return Number(body.data?.thrownByPlayerUntil) >= state.simTime;
}

/** May this body be a haul at all? Not the pilot, a boss or anything the solver cannot move. */
export function canBeHauled(state, body) {
  return !!body && body.alive !== false && body.id !== state.playerId
    && !!body.physicsBody && body.physicsBody.dynamic !== false && body.data?.boss == null;
}

/**
 * What the haul is, when `body` is it: `held` on the Rope, or let go. A body let go with nothing aboard
 * is one while it ploughs (isPloughing), and one with ships aboard until it bursts. Null for every
 * other body. With wrecks aboard the core still counts at its own mass, and
 * `livingMass` is what those ships weighed alive.
 */
export function readHaul(state, body) {
  if (!canBeHauled(state, body)) return null;
  const line = state.player && state.player.tether;
  const held = !!(line && line.active && line.targetId === body.id);
  if (!held && !haulInAir(state, body.id, generationOf(body)) && !isPloughing(state, body)) {
    // The ship it just met may have stopped it, and F may have cut the Rope after this very step's
    // contact. Either way it went into the step as the haul.
    const page = MEMORY.get(state)?.now;
    if (!page || page.count === 0 || state.tick - page.tick > 1 || !rowFor(page, body)) return null;
  }
  const haul = weighHaul(state, body.id, generationOf(body), body.mass, held);
  // The Foundry's white-hot load: nothing sticks to it, and its own limit stands in place of its weight.
  const burns = body.data?.burnsThrough;
  return burns ? { ...haul, burns } : haul;
}

/**
 * What the body `id` counts for with the ships aboard it. It need not be alive: the contact that kills
 * a ship on the Rope is still that haul's contact. `mass` is its own, for when nothing is aboard yet.
 */
export function weighHaul(state, id, generation, mass, held = true) {
  const haul = haulCarriedBy(state, id, generation);
  let coreMass = mass, livingMass = 0, count = 0;
  if (haul) {
    coreMass = haul.coreMass;
    for (const ship of haul.ships) { livingMass += ship.mass; count++; }
  }
  // A ship broken a moment ago in this same step already counts.
  if (state.haul) for (const ship of state.haul.waiting) if (ship.coreId === id) { livingMass += ship.mass; count++; }
  return { held, coreMass, livingMass, count };
}

/** How far past the hulls aboard a loose wreck may climb on. No card, no reach. */
export function haulClimbRange(state) {
  return isSwarmRun(state.run) && pilotHas(state, 'rigger_magnet_load') ? HAUL.magnet.range : 0;
}

/** The heaviest ship that `haul`, as readHaul or weighHaul tells it, breaks right now. */
export function haulStrengthNow(state, { coreMass, livingMass, held, burns }) {
  if (burns) return burns - 1e-6; // a hull of exactly that weight stops it
  return pilotHas(state, 'evolution_freight_train') ? Infinity : haulStrength({ coreMass, livingMass, released: !held });
}

/** Mark a dead ship's wreck as one that may stick to a haul. A wreck with no mark never does. */
export function stampHaulWreck(state, wreck, { mass, victimId, victimKind = null }) {
  STAMPS.set(wreck, { life: generationOf(wreck), mass, victimId, victimKind, tick: state.tick });
}

/** This wreck never sticks again: a wall or a machine has taken it. */
export function clearHaulStamp(wreck) {
  STAMPS.delete(wreck);
}

/** The mark on this life of the wreck, or null. */
export function readHaulStamp(wreck) {
  const stamp = STAMPS.get(wreck);
  return stamp && stamp.life === generationOf(wreck) ? stamp : null;
}

/**
 * The body has just come off a haul, carrier or carried. It stays off for HAUL.returnWaitTicks. `knock`
 * is what knocked it off: `byId` and `byGen` name the body the haul met, both null for a machine.
 */
export function noteHaulLeft(state, body, knock = null) {
  LEFT.set(body, { life: generationOf(body), tick: state.tick, knock });
}

/** The machine that knocked this body off a haul is still on it: its time apart starts when that lets go. */
export function holdHaulKnock(state, body) {
  const left = LEFT.get(body);
  if (left && left.life === generationOf(body) && left.knock?.cause === 'machine') left.tick = state.tick;
}

/** The note that this life of the body came off a haul within the last `ticks`, or null. */
function leftWithin(state, body, ticks) {
  const left = LEFT.get(body);
  return left && left.life === generationOf(body) && state.tick - left.tick < ticks ? left : null;
}

/** A shed piece keeps this life until it may stick again, even if it normally returns to a light row. */
export function haulReturnPending(state, body) {
  return !!leftWithin(state, body, HAUL.returnWaitTicks);
}

/**
 * What stops a haul that can break ships up to `strength`: 'wall' for a hall plate, a shutter or
 * anything else that is fixed, 'boss', 'ship' for one too big to break, or null. A loose rock, a crate
 * and a wreck stop nothing. The caller answers for a ship that is dead.
 */
export function haulObstacle(state, body, strength) {
  if (!body || body._haul) return null;
  if (body.data?.boss != null) return 'boss';
  if (body.type === 'station' || !isDynamicPhysicsBodyEntity(body)) return 'wall';
  return (body.type === 'ship' || body.type === 'drone') && body.id !== state.playerId
    && body.mass > strength ? 'ship' : null;
}

/**
 * True when this contact is a haul against its own ships, or two of them parting, or a load on a claim's
 * hook (yardWinch.js) being reeled in through whatever lies there: no harm either way.
 * A dead ship has one point of hull and still carries the pilot's cause, so any of these would break it.
 */
export function haulNoHurt(state, a, b) {
  if ((a._haul && readHaulStamp(b)) || (b._haul && readHaulStamp(a)) || a.data?.yardReel || b.data?.yardReel) return true;
  // Shedding happens after the impact is solved. Protect the next full half second
  // of contacts, including the last step. The pickup wait still starts on release.
  const steps = HAUL.partTicks + 1;
  const leftA = leftWithin(state, a, steps), leftB = leftWithin(state, b, steps);
  if (leftA && leftB) return true;
  // What knocked it off is still in the way, and so is the haul it came off. A hall's wall is many
  // plates, so any of them counts; a ship is that one ship. A machine drags whatever lies loose in its
  // bed onto what it has knocked off, and first of all the scrap of the ships that were on that haul.
  const knock = (leftA || leftB)?.knock;
  if (!knock) return false;
  const other = leftA ? b : a;
  return !!other._haul || (knock.byId === other.id && knock.byGen === generationOf(other))
    || (knock.cause === 'machine' && other.type !== 'ship' && other.type !== 'drone')
    || haulObstacle(state, other, Infinity) === 'wall';
}

/**
 * May this wreck stick to a haul now, when it has stood for at least `minAge` ticks? Its salvage does
 * not hold it back. Mission and lasting world bodies stay where they are, and so do the pilot's own
 * lost ship and anything another tool already owns.
 */
export function haulMaySeat(state, wreck, minAge) {
  const stamp = wreck && wreck.alive !== false && wreck.type === 'wreck' && !wreck._haul ? readHaulStamp(wreck) : null;
  if (!stamp || state.tick - stamp.tick < minAge) return false;
  if (haulReturnPending(state, wreck)) return false;
  if (!(wreck.mass >= HAUL.looseMinMass) || !wreck.physicsBody || !isDynamicPhysicsBodyEntity(wreck)) return false;
  const { flags, data } = wreck;
  return !isClaimed(wreck) && !(flags && (flags.persistent || flags.missionPinned))
    && !(data && (data.persistent || data.missionPinned || data.missionTargetSlot != null || data.cargoManifest
      || data.playerWreck || data.salvageSourceKey || data.physicalCustodyOnly));
}

/** What this wreck's ship weighed alive, by its mark or by the one the world remembers it by. 0 for any other body. */
export function haulLivingMass(body, marker) {
  return readHaulStamp(body)?.mass || marker?.haulMass || marker?.victimMass || 0;
}

/** Both a dock and a yard must leave protected wrecks in the world. */
export function mayScrapWreck(body, marker) {
  const { flags, data = {} } = body;
  return body.type === 'wreck' && !flags?.persistent && !flags?.missionPinned && !data.missionPinned && !data.missionId
    && !data.missionTag && !data.cargoManifest && !data.playerWreck && data.provenance?.source !== 'authored_site'
    && !data.persistent && data.missionTargetSlot == null && !data.physicalCustodyOnly && !marker?.victimMission;
}

/**
 * The dead ships on the pilot's Rope that a dock buys: everything aboard, and what the Rope itself holds when
 * that is one too (`sellsCore`). Null with no Rope out. `markerOf` finds a wreck's marker, or null.
 */
export function haulForSale(state, markerOf) {
  const line = state.combat?.attachments?.byId[String(state.player?.tether?.attachmentId)];
  if (!line || line.state !== 'active' || line.ownerId !== state.playerId) return null;
  const ships = [];
  const add = body => {
    const marker = body && body.alive !== false ? markerOf(body) : null;
    if (!body || body.alive === false || !mayScrapWreck(body, marker) || !haulLivingMass(body, marker)) return false;
    ships.push({ entity: body, mass: haulLivingMass(body, marker), markerId: marker ? marker.markerId : null });
    return true;
  };
  const core = state.entities.get(line.targetId) || null;
  const sellsCore = add(core);
  if (state.haul && state.haul.coreId === line.targetId) for (const ship of state.haul.ships) add(state.entities.get(ship.id));
  return { line, core, sellsCore, ships };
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

/**
 * Read during the kill. The solver met the flying core. Did a wreck of this kind
 * contribute its living mass to that blow? A held haul and loose spray do not count.
 */
export function thrownHaulBrokeWith(state, victim, kind) {
  const flying = state.haulFlying;
  if (!flying || !kind || !victim || state.entities.get(victim.id) !== victim) return false;
  const hit = readHaulHit(state, victim.id, generationOf(victim));
  if (!hit || hit.tick !== state.tick || hit.coreId !== flying.coreId || hit.coreGen !== flying.coreGen) return false;
  const core = state.entities.get(hit.coreId);
  if (!core || generationOf(core) !== hit.coreGen) return false;
  for (const ship of flying.ships) {
    const wreck = state.entities.get(ship.id);
    if (wreck?.alive && generationOf(wreck) === ship.gen && readHaulStamp(wreck)?.victimKind === kind) return true;
  }
  return false;
}

/**
 * Mark `piece` as something left behind by a ship that `core` has just broken. A broken ship leaves
 * its halves and its charge cell right in front of the body that broke it. The physics owner lets
 * that one body pass through a marked piece (`_passesScrap`); everything else still meets it.
 */
export function noteHaulScrap(state, core, piece) {
  piece._haulScrap = {
    life: generationOf(piece), coreId: core.id, coreGen: generationOf(core), until: state.tick + HAUL.scrapTicks,
  };
}

/**
 * What comes off a haul goes on passing through the scrap that haul was passing through: it lies in the
 * middle of it. The scrap keeps the clock.
 */
export function shareHaulScrap(ship, { coreId, coreGen }) {
  ship._haulFrom = { life: generationOf(ship), coreId, coreGen };
}

/**
 * The haul that broke a ship goes through everything it left, also the shard that comes after the kill
 * and that wreck:settled does not name. `facts` is what settleFacts read inside that kill.
 */
export function noteHaulLeavings(state, facts, piece) {
  const core = facts && facts.coreId != null && piece ? state.entities.get(facts.coreId) : null;
  if (core && generationOf(core) === facts.coreGen) noteHaulScrap(state, core, piece);
}

/** A ship the haul breaks and keeps: an enemy, also a raider the station's law or his own nerve has turned round. */
export function isHaulPrey(state, body, pilot) {
  const ai = body.data?.ai;
  return isHostileForAI(state, body, pilot) || (ai?.pirateDisengaged === true && ai.fsm !== 'surrender');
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
    victimKind: victim.data?.lootTableId ?? null,
    mass: ownMassOf(state, victim),
    // May this wreck stick to a haul?
    sticks: victim.type === 'ship' && victim.data?.boss == null && isHaulPrey(state, victim, pilot),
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
