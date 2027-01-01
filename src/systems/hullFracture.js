// PQ-154.00 — authored-seam hull fracture on wrecking-ball slams.
//
// collisionConsequences is the slam owner: it reads `physics:impact.preSolveClosingSpeed`.
// A closing-speed note is taken before impact damage routes so mining can yield the single-wreck
// spawn to two wreck pieces along one catalog seam. Not a general destruction solver.

import { finite } from '../core/math.js';
import { checkPoolCaps } from '../core/poolCaps.js';
import { SG02_SYNC_NATIVE_MINT_BUDGET, SG02_SYNC_NATIVE_REMOVE_BUDGET } from '../core/physics/nativeBudgets.js';
import { queuePhysicsImpulse, queuePhysicsTorqueImpulse, syncDerivedPhysicsMass } from '../core/physicsAuthority.js';
import { forwardSeam, HULL_HALVES } from '../data/hullHalves.js';
import { wholeHulkVisualForEntity } from '../data/wholeShipVisualIdentity.js';
import { WRECK_COLLIDER_PROPORTIONS } from '../data/wreckClasses.js';
import { worldPointToEntityLocal } from '../combat/geometry.js';
import { combatEventPosition } from '../combat/combatEventPosition.js';
import { liveSwarmIronMaw, hasSwarmIronMawMouth } from '../combat/capitalBossGeometry.js';
import { ownBodyOf, ownMassOf } from '../combat/haulState.js';
import { holdImpulseProvenance, readAssistChain, readRecentImpulseProvenance, recordImpulseProvenance, stampAssistChain } from '../combat/impulseKernel.js';
import { readTumbleStatus } from '../combat/tumbleStatus.js';
import { forEachDressingRow } from '../world/dressingTable.js';
import { findSwarmLocalSeat, sweptDiscsOverlap } from './swarmSafety.js';
import { transferRackLots, stampManifestCarrier } from './cargoCustody.js';
import { syncEntitySectorMembership } from '../core/entityIndex.js';
import {
  FRACTURE_PRESENTATION,
  fractureThresholdWU,
  hullClassForMass,
  OVERKILL_BLOW_MULT,
  OVERKILL_HULL_FRAC,
  OVERKILL_ORIGIN_KINDS,
  seamAtContact,
  seamFor,
} from '../data/hullFractureSeams.js';

export { fractureThresholdWU, hullClassForMass, seamFor };

// Runtime only. A load reconstructs life keys from the surviving bodies, including
// sleepers. No global victim namespace, serialized counters or per-tick world scan.
const FRACTURE = Symbol('hullFracture');
export const PENDING_SLAM_MAX_AGE_TICKS = 12;
export const LETHAL_BLOW_MAX_AGE_TICKS = 2;
const LETHAL_BLOW_KEY_CAP = 512;
export const PENDING_SLAM_KEY_CAP = 512;
const FRACTURE_SPLIT_SPEED = 12;
// A hard blow opens the hull as well as sending it: pieces part at this share of the closing speed.
const BLOW_PART_SHARE = 0.15;
// What comes off a struck hull leaves along the blow, never further off it than this.
const BLOW_SPREAD = 35 * Math.PI / 180;
const partingSpeed = note => note.blow
  ? Math.max(FRACTURE_SPLIT_SPEED, BLOW_PART_SHARE * finite(note.closingSpeed)) : FRACTURE_SPLIT_SPEED;
const BREAKUP_CLEARANCE = 0.25;
const FRACTURE_BIRTH_SWEEP_S = 4 / 60;
// A small ship parts only when the pilot threw what broke it, and only at twice the speed that crumples a
// hull. Guns, walls it flew into and the haul on the Rope leave it one whole wreck.
export const SMALL_HULL_SPLIT_CLOSING = 2 * fractureThresholdWU;
const HALF_SPIN = 1.6;

// Separation and recoil are horizontal. Carry the source plane through
// their offsets, without adding a new field to historical flat records.
export function fractureVector(x, z, y) {
  return Number.isFinite(y) && y !== 0 ? { x, y, z } : { x, z };
}

function fractureSnapshot(v) {
  return fractureVector(finite(v?.x), finite(v?.z), v?.y);
}

export const PHYSICAL_BREAKUP_LAW = Object.freeze({ livePieceCap: 32, tearOffLifetimeS: 60 });

function lifeKey(id, generation) {
  return id + ':' + (generation ?? '');
}

function victimKey(state, id) {
  return lifeKey(id, state.entities?.get(id)?.occupantGeneration);
}

function isPiece(data) {
  return data?.collisionTearOff === true || !!data?.fracturePiece || !!data?.arenaShardOf
    || data?.mawHalf === true || data?.swarmBossChunk === true
    || data?.detachedBossPlate === true || !!data?.capitalPlate
    || !!data?.reactiveMatter?.parentId;
}

function trackPiece(ledger, entity, plating = false) {
  if (entity?.alive !== false && isPiece(entity?.data)) {
    const key = lifeKey(entity.id, entity.occupantGeneration);
    if (ledger.live.get(key)?.piece !== entity) ledger.live.set(key, { piece: entity, plating });
  }
}

function fractureLedger(state) {
  let ledger = state[FRACTURE];
  if (!ledger) {
    ledger = {
      slams: new Map(), blows: new Map(), live: new Map(), pending: 0,
      tick: -1, mints: 0, removals: 0, primaries: 0, pendingPlating: 0,
    };
    for (const entity of state.entityList || state.entities?.values() || []) {
      if (!isPiece(entity?.data)) continue;
      const source = state.entities?.get(entity.data.collisionTearOffOf);
      trackPiece(ledger, entity, source?.type === 'ship' || source?.type === 'drone');
    }
    Object.defineProperty(state, FRACTURE, { value: ledger, configurable: true });
  }
  return ledger;
}

export function releaseFractureLedger(state) {
  if (state) delete state[FRACTURE];
}

// Also see bodies materialized by the marker owner after sector entry.
export function observeFracturePiece(state, entity) {
  if (isPiece(entity?.data)) trackPiece(fractureLedger(state), entity);
}

export function retireFractureLife(state, entity) {
  const ledger = state[FRACTURE];
  if (!ledger || !entity) return;
  if (!ledger.slams.size && !ledger.blows.size && !isPiece(entity.data)) return;
  const key = lifeKey(entity.id, entity.occupantGeneration);
  ledger.slams.delete(key);
  ledger.blows.delete(key);
  if (ledger.live.get(key)?.piece === entity) ledger.live.delete(key);
}

function availablePieces(state, ledger) {
  // A corpse may still be awaiting the end-of-step destruction receipt. Only
  // visit the bounded live set, never the world's entity list on a hot admission.
  for (const [key, { piece }] of ledger.live) {
    if (piece.alive === false || (state.entities && state.entities.get(piece.id) !== piece)) {
      ledger.live.delete(key);
    }
  }
  return PHYSICAL_BREAKUP_LAW.livePieceCap - ledger.live.size - ledger.pending;
}

export function livePiecesFit(state, count) {
  return !!state && Number.isSafeInteger(count) && count > 0
    && count <= availablePieces(state, fractureLedger(state));
}

function nativeWindow(state, ledger) {
  const tick = finite(state.tick, finite(state.simTime));
  if (ledger.tick !== tick) {
    ledger.tick = tick;
    ledger.mints = ledger.removals = 0;
  }
}

// Budget a complete group before the source gives up mass, custody or its life.
// The native owner still handles reuse and final disposal. Only a marker-bound
// primary occupies the arena wreck pool. Loose children all pay the physical cap.
export function reserveFracture(state, count, { removals = 0, primary = false, plating = false, bossBreakId } = {}) {
  if (!livePiecesFit(state, count)) return null;
  const ledger = fractureLedger(state);
  // Leave room for both halves and the throwable jaw. Ordinary fragments
  // can use the last three slots again as soon as the fight ends.
  if (ledger.live.size + ledger.pending + count > PHYSICAL_BREAKUP_LAW.livePieceCap - 3) {
    const maw = liveSwarmIronMaw(state);
    const boss = maw && state.entities.get(maw.bossId);
    if (boss?.alive && bossBreakId !== boss.id && hasSwarmIronMawMouth(maw, boss)) return null;
  }
  nativeWindow(state, ledger);
  if (ledger.mints + count > SG02_SYNC_NATIVE_MINT_BUDGET
      || ledger.removals + removals > SG02_SYNC_NATIVE_REMOVE_BUDGET) return null;
  if (plating) {
    let plates = ledger.pendingPlating;
    for (const slot of ledger.live.values()) if (slot.plating) plates++;
    if (plates + count > 20) return null;
  }
  if (primary) {
    const pool = checkPoolCaps(state).wrecks;
    if (pool && pool.count + ledger.primaries + 1 > pool.cap) return null;
    ledger.primaries++;
  }
  ledger.pending += count;
  if (plating) ledger.pendingPlating += count;
  ledger.mints += count;
  ledger.removals += removals;
  const tick = ledger.tick;
  let remaining = count;
  let started = false;
  function cancel() {
    if (!remaining) return;
    ledger.pending -= remaining;
    if (plating) ledger.pendingPlating -= remaining;
    if (ledger.tick === tick) {
      ledger.mints -= remaining;
      if (!started) ledger.removals -= removals;
    }
    if (!started && primary) ledger.primaries--;
    remaining = 0;
  }
  function ready(n = 1) {
    nativeWindow(state, ledger);
    return ledger.tick === tick || ledger.mints + n <= SG02_SYNC_NATIVE_MINT_BUDGET;
  }
  function commit(helpers, specs, onCommit) {
    if (state[FRACTURE] !== ledger || !remaining || !specs.length || specs.length > remaining
        || !ready(specs.length)) return null;
    const settle = group => {
      started = true;
      ledger.pending -= group.length;
      if (plating) ledger.pendingPlating -= group.length;
      remaining -= group.length;
      if (ledger.tick !== tick) ledger.mints += group.length;
      for (const piece of group) trackPiece(ledger, piece, plating);
      const spawn = helpers.spawnLedger;
      if (spawn) spawn.charge(group.length * spawn.chipUnits);
      onCommit?.(group);
    };
    try {
      const bodies = helpers.spawnEntityBatch(specs, settle);
      if (!bodies) cancel();
      return bodies;
    } catch (error) {
      cancel();
      throw error;
    } finally {
      if (started && primary) ledger.primaries--;
    }
  }
  return { commit, cancel, ready };
}

// Treat the separation velocities and spins as relative motion. Remove net
// drift, then solve one rigid rotation for the angular momentum left over.
// Each producer supplies the final masses, including any retained core, and `ownBody` when the
// source spins as part of something heavier than itself.
export function balanceFracture(source, specs, ownBody = source.physicsBody) {
  const y = finite(source.pos.y), vy = finite(source.vel?.y);
  let mass = 0, x = 0, z = 0, vx = 0, vz = 0;
  for (const p of specs) {
    mass += p.mass;
    x += p.mass * (p.pos.x - source.pos.x);
    z += p.mass * (p.pos.z - source.pos.z);
    vx += p.mass * finite(p.vel?.x);
    vz += p.mass * finite(p.vel?.z);
  }
  let inertia = 0;
  let angular = finite(source.angVel) * finite(ownBody?.inertiaY, 0.5 * mass * source.radius ** 2);
  for (const p of specs) {
    p.pos.x -= x / mass;
    p.pos.z -= z / mass;
    const dx = p.pos.x - source.pos.x, dz = p.pos.z - source.pos.z;
    if (y && !Number.isFinite(p.pos.y)) p.pos.y = y;
    const pieceVy = finite(p.vel?.y, vy);
    p.vel = { x: finite(p.vel?.x) - vx / mass, z: finite(p.vel?.z) - vz / mass };
    if (pieceVy || vy) p.vel.y = pieceVy;
    const body = p.physicsBody ||= {};
    body.mass = p.mass;
    body.inertiaY ??= 0.5 * p.mass * (body.radius ?? p.radius) ** 2;
    p.angVel = finite(p.angVel);
    inertia += body.inertiaY + p.mass * (dx * dx + dz * dz);
    angular -= body.inertiaY * p.angVel + p.mass * (dx * p.vel.z - dz * p.vel.x);
  }
  const spin = angular / inertia;
  for (const p of specs) {
    p.vel.x += finite(source.vel?.x) - spin * (p.pos.z - source.pos.z);
    p.vel.z += finite(source.vel?.z) + spin * (p.pos.x - source.pos.x);
    p.angVel += spin;
  }
}

// A split is neither a new throw nor an extra hop. Preserve the original
// actor and expiry on each child before any spawn observer can hit it.
/** Is this body on its way because the pilot rammed it, or because one he rammed hit it? A mere shot does not count, and a haul keeps its own book. */
export function pilotRammed(state, body) {
  const chain = body && readAssistChain(body, state, { observeOnly: true });
  return !!chain && chain.rootActorId === state.playerId && chain.rootVerb === 'boost_ram';
}

export function inheritFractureCredit(state, source, pieces) {
  if (!source) return;
  const cause = readRecentImpulseProvenance(source, state.tick, undefined, true);
  const chain = readAssistChain(source, state, { observeOnly: true });
  for (const piece of pieces) {
    for (const key of ['lastThrowerId', 'thrownByPlayerUntil', 'thrownBy']) {
      if (source.data?.[key] != null) piece.data[key] = source.data[key];
    }
    if (cause) {
      recordImpulseProvenance(piece, cause);
      if (cause.holdUntilTick != null) holdImpulseProvenance(piece, cause.holdUntilTick, state.tick);
    }
    if (chain) stampAssistChain(piece, chain);
    if (source.carry && state.thrownCarryBodies?.get(source) === source.occupantGeneration
        && state.tick < source.carry.expiresTick) {
      piece.carry = { ...source.carry };
      state.thrownCarryBodies.set(piece, piece.occupantGeneration);
    }
  }
}

function plainSalvagePool(entity) {
  const pool = entity?.data?.salvagePool;
  if (pool == null) return true;
  return typeof pool === 'object' && !Array.isArray(pool)
    && Object.values(pool).every((amount) => Number.isFinite(amount) && amount >= 0);
}

// Endpoint ids held out of plating decay. The attachment part is cached on the ledger's
// revision (create, cut and prune bump it; reel and telemetry do not change endpoints);
// the player-mirror fields sit outside the revision, so they are compared every call.
const protectedCache = new WeakMap();

export function protectedPlatingRebuilds(state) { return protectedCache.get(state)?.rebuilds || 0; }

function protectedPlatingIds(state) {
  const p = state.player;
  const tether = p?.tether?.active ? p.tether : null;
  const remote = p?.remoteMassline?.active ? p.remoteMassline : null;
  const container = state.combat?.attachments;
  const byId = container?.byId;
  const revision = container?.revision;
  const mining = p?.miningTargetId ?? null;
  const t1 = tether ? tether.targetId : null;
  const t2 = tether ? tether.sourceId : null;
  const r1 = remote ? remote.sourceId : null;
  const r2 = remote ? remote.targetId : null;
  const r3 = remote ? remote.caughtId : null;
  let c = protectedCache.get(state);
  if (c && c.container === container && c.byId === byId && Number.isSafeInteger(revision) && c.revision === revision
    && c.mining === mining && c.t1 === t1 && c.t2 === t2 && c.r1 === r1 && c.r2 === r2 && c.r3 === r3) return c.ids;
  if (!c) { c = { ids: null, rebuilds: 0 }; protectedCache.set(state, c); }
  const ids = new Set();
  const add = (id) => { if (id != null) ids.add(id); };
  add(mining); add(t1); add(t2); add(r1); add(r2); add(r3);
  // The attachment ledger is authoritative before player mirrors adopt a restored
  // line, and also includes NPC tows and remote lines that have no primary mirror.
  if (byId) {
    for (const key in byId) {
      if (!Object.hasOwn(byId, key)) continue;
      const attachment = byId[key];
      if (attachment?.state !== 'active') continue;
      add(attachment.ownerId);
      add(attachment.targetId);
    }
  }
  c.container = container; c.byId = byId; c.revision = revision;
  c.mining = mining; c.t1 = t1; c.t2 = t2; c.r1 = r1; c.r2 = r2; c.r3 = r3;
  c.ids = ids;
  c.rebuilds++;
  return ids;
}

function transientPlating(entity, protectedIds = null) {
  const data = entity?.data;
  return entity?.type === 'wreck' && data?.collisionTearOff === true
    && !data.fracturePiece && !data.markerId && !data.aftermath && !data.arenaShardOf
    && !data.salvageLots?.some(row => row.qty > 0)
    && !data.cargo && !entity.cargo && !data.loot?.length && plainSalvagePool(entity)
    && !protectedIds?.has(entity.id);
}

// Called only at an eviction, a kill, or a wall crossing. A live line may
// already exist before its HUD mirror catches up, including on Continue.
export function heldBreakupBody(state, entityId) {
  return entityId != null && protectedPlatingIds(state).has(entityId);
}

export function keepBreakupBody(state, body) {
  if (!body || body.alive === false) return false;
  if (body._haul) return true; // Aboard a haul, or carrying one.
  if (heldBreakupBody(state, body.id) || state.player?.targetId === body.id
      || body.data?.cargoManifest || body.data?.freightCustody || body.data?.salvageLots?.some(row => row.qty > 0)) return true;
  const player = state.entities?.get(state.playerId);
  if (!player?.pos || !body.pos || !body.vel) return false;
  // Keep a body on a live collision course, not every rock moving vaguely
  // toward the screen. Relative motion matters when the pilot is boosting.
  const x = body.pos.x - player.pos.x, z = body.pos.z - player.pos.z;
  const vx = body.vel.x - finite(player.vel?.x), vz = body.vel.z - finite(player.vel?.z);
  const speedSq = vx * vx + vz * vz;
  if (!(speedSq > 1)) return false;
  const t = -(x * vx + z * vz) / speedSq;
  return t > 0 && t <= 2 && (x + vx * t) ** 2 + (z + vz * t) ** 2
    <= (finite(player.radius, 10) + finite(body.radius, 7) + 5) ** 2;
}

export function holdAttachedPlatingLifetimes(state, dt) {
  if (!state || !(dt > 0) || !Number.isFinite(dt)) return;
  // Iterate the few active endpoints, never the whole wreck field. Adding this tick
  // back pauses the expiry clock that core advances while the body is in use.
  for (const id of protectedPlatingIds(state)) {
    const piece = state.entities?.get(id);
    if (!piece || piece.alive === false || !(transientPlating(piece)
      || (piece.data?.fracturePiece === 'seam' && Number.isFinite(piece.ttl)))) continue;
    piece.ttl = Number.isFinite(piece.ttl)
      ? Math.max(piece.ttl, dt) + dt
      : PHYSICAL_BREAKUP_LAW.tearOffLifetimeS + dt;
  }
}

// Older saves predate both the shared cap and plating TTL. Merely refusing new pieces
// leaves their existing hundreds of physics bodies alive forever. Restore the bounded
// population at the run/load boundary, preserving cargo, durable wrecks and salvage value.
export function restoreCollisionTearOffs(state) {
  if (!state) return;
  const pieces = [];
  const durable = [];
  const protectedIds = protectedPlatingIds(state);
  for (const entity of state.entityList || state.entities?.values() || []) {
    if (!entity || entity.alive === false) continue;
    if (transientPlating(entity, protectedIds) && !keepBreakupBody(state, entity)) pieces.push(entity);
    else if (isPiece(entity.data)) durable.push(entity);
  }
  const keep = Math.max(0, PHYSICAL_BREAKUP_LAW.livePieceCap - durable.length);
  const fallback = keep ? null : durable.find(e => e.type === 'wreck' && plainSalvagePool(e)
    && !keepBreakupBody(state, e));
  for (let i = 0; i < pieces.length; i++) {
    const piece = pieces[i];
    piece.ttl = Number.isFinite(piece.ttl)
      ? Math.min(piece.ttl, PHYSICAL_BREAKUP_LAW.tearOffLifetimeS)
      : PHYSICAL_BREAKUP_LAW.tearOffLifetimeS;
    if (i < keep) continue;
    const sink = keep ? pieces[i % keep] : fallback;
    if (!sink) continue;
    const pool = sink.data.salvagePool || (sink.data.salvagePool = {});
    for (const [id, amount] of Object.entries(piece.data.salvagePool || {})) {
      pool[id] = (pool[id] || 0) + amount;
    }
    // Distribute old plating among the retained chips. The native owner
    // integrates the momentum difference once at the next physical step.
    const mass = finite(piece.physicsBody?.mass, finite(piece.mass));
    const base = finite(sink.physicsBody?.mass, finite(sink.mass));
    if (mass > 0 && base > 0) {
      const inertia = finite(piece.physicsBody?.inertiaY, 0.5 * mass * finite(piece.radius, 1) ** 2);
      const prior = finite(sink.physicsBody?.inertiaY, 0.5 * base * finite(sink.radius, 1) ** 2);
      sink.mass = base + mass;
      syncDerivedPhysicsMass(sink, sink.mass, prior + inertia, sink.radius);
      const x = (finite(piece.vel?.x) - finite(sink.vel?.x)) * mass;
      const z = (finite(piece.vel?.z) - finite(sink.vel?.z)) * mass;
      const y = (finite(piece.angVel) - finite(sink.angVel)) * inertia;
      if (x || z) queuePhysicsImpulse(sink, { x, z });
      if (y) queuePhysicsTorqueImpulse(sink, { y });
    }
    piece.alive = false;
  }
  releaseFractureLedger(state);
  fractureLedger(state);
}

// FIGHT-13 — fresh capital debris is dangerous for its first seconds, then it is salvage.
//
// A capital kill's fracture pieces carry a hot window (authored seconds on the sim clock).
// Contact damage against a hot fragment runs full at birth and decays linearly to none at
// expiry; a settled (slow-drift) or expired fragment is salvage and deals no contact damage.
// Fragment counts and wreck permanence are untouched — this only stamps spawn-time truth and
// reads it back deterministically. Legacy fragments without the stamp read scale 1.
export const CAPITAL_HOT_DEBRIS_LAW = Object.freeze({
  // Capital band floor: aiPorts operationalMassBand 'capital' starts at mass 700.
  victimMass: 700,
  // Authored hot window in sim seconds.
  windowS: 5,
  // Below this drift speed a fragment reads settled even inside its window.
  settleSpeedWU: 6,
});

export function isCapitalHotDebris(entity) {
  const data = entity && entity.data;
  return !!data && data.capitalDebris === true && Number.isFinite(data.debrisHotT0)
    && (entity.type === 'wreck' || entity.type === 'debris');
}

// Contact-damage scale for a body that may be hot capital debris: 1 for every ordinary
// body (including legacy fragments without the stamp), 1 → 0 linearly over the authored
// window for a hot fragment, 0 when settled or expired. Never invents cold: an unknown
// clock reads full.
export function hotDebrisContactScale(entity, nowSimTime) {
  if (!isCapitalHotDebris(entity)) return 1;
  const data = entity.data;
  const windowS = Number(data.debrisHotWindowS);
  const span = Number.isFinite(windowS) && windowS > 0 ? windowS : CAPITAL_HOT_DEBRIS_LAW.windowS;
  const t0 = Number(data.debrisHotT0) || 0;
  const now = Number(nowSimTime);
  if (!Number.isFinite(now)) return 1;
  const age = now - t0;
  if (age >= span) return 0;
  if (age <= 0) {
    // Born this instant (or a clock that has not reached birth): full heat unless settled.
    const bx = Number(entity.vel && entity.vel.x) || 0;
    const bz = Number(entity.vel && entity.vel.z) || 0;
    if (Math.hypot(bx, bz) < CAPITAL_HOT_DEBRIS_LAW.settleSpeedWU) return 0;
    return 1;
  }
  const vx = Number(entity.vel && entity.vel.x) || 0;
  const vz = Number(entity.vel && entity.vel.z) || 0;
  if (Math.hypot(vx, vz) < CAPITAL_HOT_DEBRIS_LAW.settleSpeedWU) return 0;
  return Math.max(0, Math.min(1, 1 - age / span));
}

export function breakupConsumed(entity) {
  const data = entity && entity.data;
  if (!data) return false;
  // Existing stamps also cover fragments loaded from before the lifetime flag existed.
  // A per-body chip cap alone is insufficient: each descendant would get a fresh cap.
  return data.physicalBreakup === true || !!data.fracturePiece || data.collisionTearOff === true
    || Number(data.impactChipCount) > 0 || data.isChunk === true
    || (entity.type === 'wreck' && data.parentType === 'ship')
    || data.reactiveMatter?.parentId != null;
}

export function consumeBreakup(entity) {
  if (entity) (entity.data || (entity.data = {})).physicalBreakup = true;
}

// Packet 08: a dying hull's rupture is the one break-apart its kill wreck (parentType 'ship', which
// breakupConsumed treats as already spent) is still owed. Every other stamp - an earlier shed, a
// fracture piece, a tear-off - still refuses, and consumeBreakup latches it so it happens once.
function dyingRuptureMayShed(victim) {
  const d = victim && victim.data;
  return !!d && victim.type === 'wreck' && d.physicalBreakup !== true && !d.fracturePiece
    && d.collisionTearOff !== true && !(Number(d.impactChipCount) > 0) && d.isChunk !== true
    && d.reactiveMatter?.parentId == null;
}

export function closingSpeedFromImpact(payload) {
  const closing = Number(payload && payload.preSolveClosingSpeed);
  return Number.isFinite(closing) ? closing : NaN;
}

export function isSlamFractureCandidate(target, closingSpeed) {
  if (!target || target.type !== 'ship' || target.alive === false) return false;
  if (breakupConsumed(target)) return false;
  return Number.isFinite(closingSpeed) && closingSpeed >= fractureThresholdWU;
}

// Stale notes past the freshness window can never satisfy consumePendingSlamIfFresh again, and
// while they linger they only suppress the arena shard they were supposed to yield — so insert
// time prunes them, keyed off the incoming note's own tick (deterministic, no wall clock).
function pruneStalePendingSlams(slams, nowTick) {
  // Deleting during Map iteration is spec-safe: a deleted entry is simply not visited again.
  for (const [victimId, note] of slams) {
    if (Math.abs(nowTick - note.tick) > PENDING_SLAM_MAX_AGE_TICKS) slams.delete(victimId);
  }
}

export function notePendingSlam(state, target, slam = {}) {
  const closingSpeed = Number(slam.closingSpeed);
  if (!isSlamFractureCandidate(target, closingSpeed)) return false;
  const tick = Math.max(0, Math.trunc(finite(slam.tick)));
  // Keep the material point, never the borrowed contact receipt. Some
  // collision producers only know the two centers, so use the struck face.
  const contact = slam.contact;
  const point = Number.isFinite(contact?.x) && Number.isFinite(contact.z)
    && Math.hypot(contact.x - target.pos?.x, contact.z - target.pos?.z) > 1e-4 ? contact : slam.striker;
  return armCapturedSlam(state, target, {
    victimId: target.id,
    victimGeneration: target.occupantGeneration,
    rot: finite(target.rot),
    impactLocal: Number.isFinite(point?.x) && Number.isFinite(point.z)
      ? worldPointToEntityLocal(target, point) : null,
    closingSpeed,
    blow: slam.blow ? { x: slam.blow.x, z: slam.blow.z } : null,
    thrown: slam.thrown === true,
    tick,
    pos: fractureSnapshot(target.pos),
    vel: fractureSnapshot(target.vel),
    angVel: finite(target.angVel),
    mass: Math.max(0.1, finite(ownMassOf(state, target), 1)),
    radius: Math.max(1, finite(target.radius, 7)),
  });
}

/** A held hit keeps the original material point and motion, even if the victim has since moved. */
export function armCapturedSlam(state, target, note) {
  if (target.id !== note.victimId || target.occupantGeneration !== note.victimGeneration) return false;
  const { slams } = fractureLedger(state);
  pruneStalePendingSlams(slams, note.tick);
  if (slams.size >= PENDING_SLAM_KEY_CAP) {
    const oldest = slams.keys().next();
    if (oldest && !oldest.done) slams.delete(oldest.value);
  }
  slams.set(lifeKey(target.id, target.occupantGeneration), note);
  return true;
}

export function peekPendingSlam(state, victimId, tick) {
  const note = victimId == null ? null : state[FRACTURE]?.slams.get(victimKey(state, victimId)) || null;
  if (!note || tick == null) return note;
  // A note past the freshness window can never satisfy consumePendingSlamIfFresh again, so it
  // must not keep suppressing the shard path that reads this peek. Read-only: the insert-time
  // prune still owns deletion.
  const now = Math.max(0, Math.trunc(finite(tick)));
  const then = Math.max(0, Math.trunc(finite(note.tick)));
  return Math.abs(now - then) <= PENDING_SLAM_MAX_AGE_TICKS ? note : null;
}

function takeNote(state, notes, id, tick, maxAgeTicks) {
  if (id == null || !notes?.size) return null;
  const key = victimKey(state, id);
  const note = notes.get(key);
  if (!note) return null;
  notes.delete(key);
  return Math.abs(Math.trunc(finite(tick, note.tick)) - note.tick) <= maxAgeTicks ? note : null;
}

export function consumePendingSlamIfFresh(state, victimId, tick, maxAgeTicks = PENDING_SLAM_MAX_AGE_TICKS) {
  return takeNote(state, state[FRACTURE]?.slams, victimId, tick, maxAgeTicks);
}

/** Was this kill big enough to part the ship? Every other kill leaves one whole wreck. */
export function noteParts(note) {
  return !!note && (hullClassForMass(note.mass) !== 'light'
    || (note.thrown === true && note.closingSpeed >= SMALL_HULL_SPLIT_CLOSING));
}

export function clearPendingSlam(state, target) {
  state[FRACTURE]?.slams.delete(lifeKey(target.id, target.occupantGeneration));
}

// Gun/bomb/mine overkill plumbing. damage.js clamps target.hull at zero, so the
// kill receipt cannot tell a graze from a hull driven deep past zero — remember
// the last authored blow's raw depth here (from `combat:damage` before/after)
// and let the kill path below score it against the shared seam catalog.
export function noteLethalBlow(state, targetId, blow = {}) {
  if (targetId == null) return false;
  const hullBefore = Number(blow.hullBefore);
  const hullMax = Number(blow.hullMax);
  const rawBlow = Number(blow.rawBlow);
  if (!(hullMax > 0) || !Number.isFinite(hullBefore) || !(rawBlow > 0)) return false;
  const generation = state.entities?.get(targetId)?.occupantGeneration;
  if (blow.targetGeneration != null && blow.targetGeneration !== generation) return false;
  const { blows } = fractureLedger(state);
  // A survivable hit cannot lend its raw (pre-shield) damage to a later death.
  if (blow.hullAfter > 0) {
    blows.delete(lifeKey(targetId, generation));
    return false;
  }
  const contact = blow.contact;
  const target = state.entities?.get(targetId);
  if (blows.size >= LETHAL_BLOW_KEY_CAP) {
    const oldest = blows.keys().next();
    if (oldest && !oldest.done) blows.delete(oldest.value);
  }
  blows.set(lifeKey(targetId, generation), {
    victimGeneration: generation,
    victimId: targetId,
    impactLocal: target?.pos && Number.isFinite(contact?.x) && Number.isFinite(contact.z)
      ? worldPointToEntityLocal(target, contact) : null,
    hullBefore,
    hullMax,
    rawBlow,
    originKind: typeof blow.originKind === 'string' ? blow.originKind : null,
    tick: Math.max(0, Math.trunc(finite(blow.tick))),
  });
  return true;
}

export function consumeLethalBlow(state, victimId, tick, maxAgeTicks = LETHAL_BLOW_MAX_AGE_TICKS) {
  return takeNote(state, state[FRACTURE]?.blows, victimId, tick, maxAgeTicks);
}

// Overkill fracture eligibility: hull driven deep past zero
// (hullAfter ≈ before - blow <= -0.5 * hullMax) or the killing blow itself is
// massive (blow >= 2 * hullMax). Slam threshold (30) stays untouched.
export function isOverkillFractureCandidate(blow) {
  if (!blow) return false;
  if (!OVERKILL_ORIGIN_KINDS.includes(blow.originKind)) return false;
  if (!(blow.hullMax > 0) || !(blow.rawBlow > 0)) return false;
  const hullAfter = blow.hullBefore - blow.rawBlow;
  if (hullAfter <= -OVERKILL_HULL_FRAC * blow.hullMax) return true;
  return blow.rawBlow >= OVERKILL_BLOW_MULT * blow.hullMax;
}

export function overkillNoteForKill({ victim, blow, mass = victim?.mass } = {}) {
  // Victim is already dead when entity:killed fires (alive === false) — the
  // snapshot still carries pos/vel/mass/radius, which is all the seam split
  // needs. Death still permits the first split, but a hull that already shed physical
  // pieces has consumed its breakup and leaves the ordinary single wreck instead.
  if (!victim || victim.type !== 'ship') return null;
  if (breakupConsumed(victim)) return null;
  if (!isOverkillFractureCandidate(blow) || (blow.victimGeneration != null
      && blow.victimGeneration !== victim.occupantGeneration)) return null;
  return {
    victimId: victim.id,
    victimGeneration: victim.occupantGeneration,
    rot: finite(victim.rot),
    closingSpeed: NaN,
    overkill: true,
    impactLocal: blow.impactLocal,
    originKind: blow.originKind,
    blow: blow.rawBlow,
    tick: Math.max(0, Math.trunc(finite(blow.tick))),
    pos: fractureSnapshot(victim.pos),
    vel: fractureSnapshot(victim.vel),
    angVel: finite(victim.angVel),
    mass: Math.max(0.1, finite(mass, 1)),
    radius: Math.max(1, finite(victim.radius, 7)),
  };
}

function unitDir(dir) {
  const x = finite(dir && dir.x);
  const z = finite(dir && dir.z);
  const length = Math.hypot(x, z);
  return length > 1e-9 ? { x: x / length, z: z / length } : { x: 0, z: -1 };
}

function seamDirection(seam, heading) {
  const { x, z } = seam.impulseDir;
  const c = Math.cos(finite(heading)), s = Math.sin(finite(heading));
  return unitDir({ x: -z * c - x * s, z: -z * s + x * c });
}

// The press owns the external kick. The seam and spine leave on the
// nearest open side of its throat, so neither can be crushed recursively.
export function pressWreck(ctx, wreck, toy, speed) {
  const data = wreck?.data;
  if (wreck?.type !== 'wreck' || wreck.alive === false || !data || !wreck.pos || !wreck.vel
      || data.physicalBreakup || data.fracturePiece || data.collisionTearOff || data.arenaShardOf
      || data.physicalCustodyOnly || data.playerWreck || data.salvageSourceKey || data.roomOwner
      || wreck.physicsBody?.dynamic === false || !(speed >= fractureThresholdWU)) return false;
  const mass = finite(wreck.physicsBody?.mass, finite(wreck.mass));
  if (!(mass >= IMPACT_TEAROFF_LAW.minVictimMass)) return false;
  const jaw = toy.anvil || toy.pos;
  const axis = unitDir(toy.dir || { x: jaw.x - toy.pos.x, z: jaw.z - toy.pos.z });
  const lateral = (wreck.pos.z - jaw.z) * axis.x - (wreck.pos.x - jaw.x) * axis.z;
  const across = wreck.vel.z * axis.x - wreck.vel.x * axis.z;
  const side = Math.sign(lateral) || Math.sign(across) || 1;
  const outlet = { x: -axis.z * side, z: axis.x * side };
  const kick = Math.max(0, Math.min(55, speed * 0.55) - across * side);
  const pieces = spawnCollisionTearOff(ctx, {
    victimId: wreck.id, pos: wreck.pos, vel: wreck.vel, angVel: wreck.angVel,
    radius: wreck.radius, mass, count: 1, normal: outlet, closingSpeed: speed,
    tick: ctx.state.tick, killedAt: ctx.state.simTime, pressOutlet: true,
  });
  // Even at the live-piece limit the stroke is spent. The intact hull
  // carries all its original mass and goods through the same outward kick.
  if (!pieces) consumeBreakup(wreck);
  if (kick > 0) queuePhysicsImpulse(wreck, { x: outlet.x * kick * mass, z: outlet.z * kick * mass });
  return true;
}

function wreckPhysicsBody(mass, radius) {
  return {
    schemaVersion: 1,
    shape: 'capsule',
    radius,
    mass,
    inertiaY: 0.5 * mass * radius * radius,
    dynamic: true,
    ccd: false,
    material: 'debris',
    revision: 0,
  };
}

function pieceSpec({ note, mass, radius, offset, seam, role, salvagePool, label, markerId, victimVisual, victimRadius, killedAt, capitalHot }) {
  return {
    type: 'wreck',
    pos: fractureVector(note.pos.x + offset.x, note.pos.z + offset.z, note.pos.y),
    vel: combatEventPosition(note.vel),
    rot: finite(note.rot),
    angVel: finite(note.angVel),
    radius,
    mass,
    hull: 1,
    hullMax: 1,
    collides: true,
    physicsBody: wreckPhysicsBody(mass, radius),
    data: {
      parentType: 'ship',
      kind: 'wreck',
      label,
      scanLabel: label,
      name: label,
      fractureSeamId: seam.id,
      fracturePiece: role,
      physicalBreakup: true,
      // The shard correlator consumers read alongside markerId/provenance:
      // the seam offcut keeps pointing at the remainder's durable marker.
      // bindAftermath's identity merge (aftermathWrecks, read-only) assigns
      // marker/provenance onto the remainder only — this stamp must survive
      // it, so the stranded seam piece still names its marker.
      fractureOf: markerId != null ? markerId : null,
      // ANI-08: the victim's visual identity lets the render pass draw the spawned pieces as
      // authored fragments of the hull that died rather than generic aftermath debris.
      fractureVisual: victimVisual && typeof victimVisual === 'object' ? { ...victimVisual } : null,
      // The fragment GLBs are authored in intact-hull coordinates: the render pass fits each
      // piece to victimRadius x the fragment's authored share of that hull, not the mass-derived
      // collision radius (a 0.34-mass bow spans ~0.45 of hull length, not 0.70).
      fractureVictimRadius: Number.isFinite(victimRadius) && victimRadius > 0 ? victimRadius : null,
      // Kill-time stamp for the ember pass — without it the seam piece's torn edge stays cold
      // while the remainder flashes hot off its marker's killedAt.
      killedAt: Number.isFinite(killedAt) ? killedAt : 0,
      // FIGHT-13: capital fragments are hot debris for their first authored seconds, then
      // salvage. The stamp is spawn-time truth only; the contact gate reads it back.
      ...(capitalHot === true ? {
        capitalDebris: true,
        debrisHotT0: Number.isFinite(killedAt) ? killedAt : 0,
        debrisHotWindowS: CAPITAL_HOT_DEBRIS_LAW.windowS,
      } : null),
      proportions: WRECK_COLLIDER_PROPORTIONS,
      loot: [],
      salvagePool: salvagePool || { cmdty_scrap_metal: 1 },
      salvageTimeLeft: 6,
    },
  };
}

function fractureSeat(state, note, pieces, impulses, capsuleReach) {
  const pilot = state.entities?.get(state.playerId);
  if (!pilot?.pos) return note.pos;
  const sweep = { horizon: FRACTURE_BIRTH_SWEEP_S, clearance: BREAKUP_CLEARANCE };
  let radius = 0, blocksPilot = false;
  for (let i = 0; i < pieces.length; i++) {
    const piece = pieces[i], j = impulses[i];
    const dx = j.x / piece.mass, dz = j.z / piece.mass;
    const velocity = { x: piece.vel.x + dx, z: piece.vel.z + dz };
    const reach = capsuleReach * piece.radius;
    if (sweptDiscsOverlap(piece.pos, reach, pilot, { ...sweep, velocity })) blocksPilot = true;
    radius = Math.max(radius, Math.hypot(piece.pos.x - note.pos.x, piece.pos.z - note.pos.z)
      + reach + Math.hypot(dx, dz) * FRACTURE_BIRTH_SWEEP_S);
  }
  if (!blocksPilot) return note.pos;

  // Move the split together so the two capsules keep their gap, and cover the separation
  // gained from their original impulses throughout the short birth sweep.
  const sector = state.world?.currentSectorId;
  const reserved = [];
  forEachDressingRow(state, row => {
    if (row.collides && (!row.homeSectorId || !sector || row.homeSectorId === sector)) reserved.push(row);
  });
  return findSwarmLocalSeat(state, note.pos, radius, { ...sweep, velocity: note.vel,
    reach: note.radius + radius, reserved });
}

function fractureVisual(state, note, victim, identity) {
  // Cosmetic provenance only. The solver still owns the yaw, velocity and
  // collider of each piece. Never retain a live status or appearance object.
  const tumble = readTumbleStatus(state, note.victimId)?.data
    || victim?.data?.tumbleRecover;
  const hue = victim?.data?.swarmCharacter?.hue;
  const accent = victim?.data?.appearance?.accentColor;
  return {
    ...identity,
    sourceId: note.victimId,
    sourceGeneration: note.victimGeneration,
    factionId: victim?.factionId, team: victim?.team,
    stripe: Number.isFinite(hue) ? '#' + (hue & 0xffffff).toString(16).padStart(6, '0')
      : /^#[0-9a-f]{6}$/i.test(accent) ? accent : null,
    bank: finite(tumble?.rollAngle, finite(victim?.bank)),
    pitch: finite(tumble?.pitchAngle, finite(victim?.pitch)),
    rollVel: finite(tumble?.rollVel), pitchVel: finite(tumble?.pitchVel),
  };
}

// Snapshot only the dead life. The sweep may recycle its slot before this
// marker gets a turn, including across a save while the queue is backed up.
export function planDeferredFracture(state, victim, note, identity, fallbackRoll) {
  if (!victim || victim.occupantGeneration !== note.victimGeneration || breakupConsumed(victim)) return null;
  const visual = fractureVisual(state, note, victim, identity);
  // Only a real throw may travel with the pieces. An unrelated earlier
  // weapon hit does not turn every new shard into a second credited shot.
  const chain = readAssistChain(victim, state, { observeOnly: true });
  const cause = chain?.rootVerb === 'tether_throw' || pilotRammed(state, victim)
    ? readRecentImpulseProvenance(victim, state.tick, undefined, true) : null;
  const data = victim.data || {};
  const manifest = data.cargoManifest;
  return {
    note: { ...note, closingSpeed: null }, visual, fallbackRoll,
    killedAt: state.simTime, inertiaY: ownBodyOf(state, victim)?.inertiaY,
    // BREAK-SCATTER: snapshot the sealed-lot manifest with the dead life so the
    // deferred pair move can transfer lots by id exactly like the immediate lane.
    // Serialized with the pending job (clonePlain); older saves without the field
    // simply transfer nothing.
    ...(manifest && typeof manifest === 'object' ? {
      cargoManifest: { ...manifest, lines: Array.isArray(manifest.lines) ? manifest.lines.map(line => ({ ...line })) : manifest.lines },
      manifestPayloadDropped: data.manifestPayloadDropped === true,
      freightCustody: data.freightCustody ? { ...data.freightCustody } : null,
      freightRewardOwner: data.freightRewardOwner ?? null,
      openingRockCollateral: data.openingRockCollateral && typeof data.openingRockCollateral === 'object'
        ? { ...data.openingRockCollateral } : null,
      victimName: victim.name ?? null,
      victimDisplayName: data.displayName ?? null,
      victimDataName: data.name ?? null,
      victimFreighterLabel: data.freighterLabel ?? null,
      victimFreighterName: data.freighterName ?? null,
    } : null),
    ...(cause && cause.actorId === chain.rootActorId ? { cause, chain } : null),
  };
}

// The deferred lane's victim is gone by spawn time; its plan-time snapshot is
// enough for transferRackLots' guards and the carrier stamp. Null when the
// snapshot carried no manifest (older saves transfer nothing).
function deferredCargoSource(note, deferred) {
  if (!deferred?.cargoManifest || typeof deferred.cargoManifest !== 'object') return null;
  return {
    id: note.victimId,
    name: deferred.victimName ?? null,
    data: {
      cargoManifest: deferred.cargoManifest,
      manifestPayloadDropped: deferred.manifestPayloadDropped === true,
      freightCustody: deferred.freightCustody || undefined,
      freightRewardOwner: deferred.freightRewardOwner ?? undefined,
      openingRockCollateral: deferred.openingRockCollateral || undefined,
      displayName: deferred.victimDisplayName ?? undefined,
      name: deferred.victimDataName ?? undefined,
      freighterLabel: deferred.victimFreighterLabel ?? undefined,
      freighterName: deferred.victimFreighterName ?? undefined,
    },
  };
}

export function spawnFracturePieces(ctx, note, options = {}) {
  const state = ctx && ctx.state;
  const helpers = ctx && ctx.helpers;
  if (!state || !helpers || typeof helpers.spawnEntityBatch !== 'function' || !note) return null;
  if (typeof state.rng !== 'function') return null;
  const deferred = options.deferred;
  const victim = deferred ? null : state.entities?.get(note.victimId);
  if (!deferred && (breakupConsumed(victim)
      || (note.victimGeneration != null && note.victimGeneration !== victim?.occupantGeneration))) return null;

  if (!livePiecesFit(state, 2)) return null;
  const classId = hullClassForMass(note.mass);
  // Keep one seeded draw even for a direct strike so moving an impact from
  // port to starboard cannot reroll subsequent drops or formation choices.
  // Deferred kills already have a stable marker roll. Consuming another
  // gameplay draw here would change later loot according to queue pressure.
  const fallback = seamFor(classId, deferred ? deferred.fallbackRoll : state.rng);
  // A ship built with a cut parts there, wherever it was struck: bow one way, stern the other.
  const victimVisual = deferred?.visual ?? fractureVisual(state, note, victim, options.victimVisual);
  const halved = Object.hasOwn(HULL_HALVES,
    wholeHulkVisualForEntity({ data: { hulkVisual: victimVisual, hulkFactionId: victimVisual.factionId } })?.file);
  const struck = halved ? forwardSeam(classId) : seamAtContact(classId, note.impactLocal);
  const seam = struck || fallback;
  if (!seam) return null;

  const markerId = options.markerId != null ? options.markerId
    : note.markerId != null ? note.markerId : null;
  const dir = struck || deferred ? seamDirection(seam, note.rot) : unitDir(seam.impulseDir);
  // Two native bodies must fit the mass floor or the ordinary single wreck wins.
  const hullMass = finite(note.mass);
  if (hullMass < 0.2) return null;
  const seamMass = Math.min(hullMass - 0.1, Math.max(0.1, hullMass * finite(seam.massFrac, 0.34)));
  const remMass = hullMass - seamMass;
  const seamRadius = Math.max(2, note.radius * Math.cbrt(seamMass / hullMass));
  const remRadius = Math.max(2, note.radius * Math.cbrt(remMass / hullMass));
  // Bound the actual capsule, including its spine, so siblings begin separated instead
  // of asking the contact solver to eject two deeply interpenetrating new bodies.
  const capsuleReach = Math.max(WRECK_COLLIDER_PROPORTIONS.length * 0.5,
    WRECK_COLLIDER_PROPORTIONS.halfWidth);
  const gap = capsuleReach * (seamRadius + remRadius) + BREAKUP_CLEARANCE;
  // Weight both offsets about the original centre of mass. Rotation is positive
  // from +X to +Z in the simulation, so each seam inherits (-omega*z, omega*x).
  const seamOffset = gap * remMass / hullMass, remOffset = gap * seamMass / hullMass;
  // Equal and opposite impulses preserve the old relative opening speed. The light
  // end travels farther and faster, even if pilot clearance moves the whole split.
  const reducedMass = seamMass * remMass / hullMass;
  const radial = 2 * partingSpeed(note) * reducedMass;
  // A carried joint must not receive an extra torque impulse when the
  // endpoints move apart. Both pieces keep their spin, so only the change
  // in intrinsic inertia is available for orbital motion about the socket.
  let tangent = finite(note.angVel) * gap * reducedMass;
  if (options.carrySocket || note.overkill) {
    const original = finite(deferred?.inertiaY ?? (victim && ownBodyOf(state, victim)?.inertiaY),
      0.5 * hullMass * note.radius ** 2);
    const intrinsic = 0.5 * (seamMass * seamRadius ** 2 + remMass * remRadius ** 2);
    tangent = finite(note.angVel) * (original - intrinsic) / gap;
  }
  const jx = dir.x * radial - dir.z * tangent;
  const jz = dir.z * radial + dir.x * tangent;
  const impulses = [{ x: jx, z: jz }, { x: -jx, z: -jz }];
  const salvagePool = options.salvagePool && typeof options.salvagePool === 'object'
    ? options.salvagePool
    : { cmdty_scrap_metal: 2 };
  // FIGHT-13: only a capital victim's fragments run hot. Piece count is untouched.
  const capitalHot = Number(note.mass) >= CAPITAL_HOT_DEBRIS_LAW.victimMass;

  const seamSpec = pieceSpec({
    note,
    mass: seamMass,
    radius: seamRadius,
    offset: { x: dir.x * seamOffset, z: dir.z * seamOffset },
    seam,
    role: 'seam',
    salvagePool: { cmdty_scrap_metal: 1 },
    label: seam.label || 'Hull Fragment',
    markerId,
    victimVisual,
    victimRadius: options.victimRadius,
    killedAt: deferred?.killedAt ?? finite(state.simTime),
    capitalHot,
  });
  const remSpec = pieceSpec({
    note,
    mass: remMass,
    radius: remRadius,
    offset: { x: -dir.x * remOffset, z: -dir.z * remOffset },
    seam,
    role: 'remainder',
    salvagePool,
    label: 'Salvage Wreck',
    markerId,
    victimVisual,
    victimRadius: options.victimRadius,
    killedAt: deferred?.killedAt ?? finite(state.simTime),
    capitalHot,
  });
  // The offcut belongs to nobody's ledger, so it leaves on the tear-off clock unless it is on a Rope.
  seamSpec.ttl = PHYSICAL_BREAKUP_LAW.tearOffLifetimeS;
  const specs = [seamSpec, remSpec];
  if (options.runCohort) for (const spec of specs) {
    spec.data.runCohort = options.runCohort;
    if (options.runWave != null) spec.data.runWave = options.runWave;
  }
  const seat = fractureSeat(state, note, specs, impulses, capsuleReach);
  if (!seat) return null;
  if (seat !== note.pos) {
    // A pilot-clear relocation would drag a held socket through the player.
    // Keep the full body at the old socket instead of teleporting the pair.
    if (!deferred && heldBreakupBody(state, note.victimId)) return null;
    const x = seat.x - note.pos.x;
    const z = seat.z - note.pos.z;
    for (const spec of specs) {
      spec.pos.x += x;
      spec.pos.z += z;
    }
  }
  if (halved && !options.carrySocket) {
    // The blow lands on one side, so the halves roll away from it in opposite directions. Between them
    // they turn no more than the ship did.
    const side = finite(note.impactLocal?.z, note.victimId % 2 ? 1 : -1) < 0 ? -1 : 1;
    const seamInertia = seamMass * seamRadius ** 2, remInertia = remMass * remRadius ** 2;
    const share = 2 * HALF_SPIN / (seamInertia + remInertia);
    seamSpec.angVel -= side * share * remInertia;
    remSpec.angVel += side * share * seamInertia;
  }
  const admission = reserveFracture(state, 2, { removals: 1, primary: markerId != null });
  if (!admission) return null;
  const pair = admission.commit(helpers, [remSpec, seamSpec], ([main, offcut]) => {
    if (deferred) {
      for (const piece of [main, offcut]) {
        if (deferred.cause) {
          recordImpulseProvenance(piece, deferred.cause);
          const until = deferred.cause.holdUntilTick;
          if (until != null) holdImpulseProvenance(piece, until, state.tick);
        }
        if (deferred.chain) stampAssistChain(piece, deferred.chain);
      }
    } else if (options.carrySocket || victim?.data?.lastThrowerId != null || pilotRammed(state, victim)) {
      inheritFractureCredit(state, victim, [main, offcut]);
    }
    consumeBreakup(victim);
    queuePhysicsImpulse(offcut, impulses[0]);
    queuePhysicsImpulse(main, impulses[1]);
  });
  if (!pair) return null;
  const [remEntity, seamEntity] = pair;
  const pieces = [seamEntity, remEntity];
  // Marker adoption announces aftermathWreck:spawned. Keep it after both
  // entity:spawned receipts, while holding the marker slot through publication.
  options.bindAftermath?.(remEntity);

  // BREAK-SCATTER: a seam split moves the victim's sealed lots onto the freed
  // carriers by id, one custody change per lot (the deferred lane reads the
  // plan-time manifest snapshot). The kill lane's settleBrokenRack re-runs the
  // transfer afterwards and no-ops on the manifestPayloadDropped stamp, so a
  // lot can never be sold twice.
  const rackSource = deferred ? deferredCargoSource(note, deferred) : victim;
  if (rackSource && transferRackLots(rackSource, remEntity, seamEntity,
    options.retainedFreight || null, ctx.bus, stampManifestCarrier)
    && seamEntity.data.salvageLots?.length) {
    seamEntity.homeSectorId = seamEntity.data.homeSectorId;
    syncEntitySectorMembership(state.entityIndex, seamEntity);
    // Goods never expire (mirrors the mining lane's guard): lots riding the
    // tear-off clock would vanish with the piece in the deferred lane.
    seamEntity.ttl = Infinity;
  }

  if (ctx.bus && typeof ctx.bus.emit === 'function') {
    ctx.bus.emit('hull:fractured', {
      victimId: note.victimId,
      [FRACTURE_PRESENTATION]: {
        victimGeneration: note.victimGeneration ?? victim?.occupantGeneration ?? null,
        tick: state.tick,
        pos: fractureVector(seat.x, seat.z, note.pos.y),
        rot: finite(note.rot),
        vel: combatEventPosition(note.vel),
        angVel: finite(note.angVel),
        impulse: { x: jx, z: jz },
        pieceGenerations: pieces.map(piece => piece.occupantGeneration ?? null),
      },
      seamId: seam.id,
      hullClass: classId,
      closingSpeed: note.closingSpeed ?? NaN,
      overkill: note.overkill === true,
      originKind: typeof note.originKind === 'string' ? note.originKind : null,
      pieceIds: pieces.map((piece) => piece.id),
      pieceCount: pieces.length,
    });
    // The audio owner pairs this cue with the split so the sub plays once.
    ctx.bus.emit('audio:cue', {
      id: 'presentation.mining.fracture_break',
      position: combatEventPosition(note.pos),
      gain: note.overkill === true ? 1 : 0.85,
    });
    // Smaller hulls die in one rupture; a medium or larger hull's long throwable death gets
    // its own named beat so the sound layer can hear the split without re-deriving it from
    // hull:fractured. Once per victim rides the same consumeBreakup guard as the pieces.
    if (pieces.length && classId !== 'light') {
      ctx.bus.emit('wreck:split', {
        pos: combatEventPosition(note.pos),
        massClass: classId,
        pieces: pieces.length,
      });
    }
  }

  return { seam, pieces, hullClass: classId };
}

// --- Ordinary-kill plates (fh2-u-plate-orbit fix, D3) -------------------------
// Every ship the PLAYER kills drops grabbable seam plate(s) beside the ordinary wreck
// (one for a small hull, two for a heavy): the plate supply rides the same piece spec
// and the same shared live-piece budget as a slam/overkill split — this file stays the
// one spawner, mining only names the drop. Plates carry the tear-off lifetime (60 s
// despawn), the existing wreck-chip TTL.

function spendWreckMass(wreck, priorMass, spent) {
  const mass = priorMass - spent;
  const inertia = finite(wreck.physicsBody?.inertiaY, 0.5 * priorMass * wreck.radius ** 2);
  wreck.mass = mass;
  syncDerivedPhysicsMass(wreck, mass, inertia * mass / priorMass, wreck.radius);
}

// A marker's primary wreck already exists. Pay for its shard from that
// body's mass. Ejection is radial and inherits the surface speed at the
// break, with an equal and opposite recoil queued on the native owner.
export function shedArenaShard(state, helpers, parent, spec, speed) {
  const mass = finite(parent?.physicsBody?.mass, finite(parent?.mass));
  if (!parent?.pos || !parent.vel || mass < 1.2 || !helpers.spawnEntityBatch) return null;
  const admission = reserveFracture(state, 1);
  if (!admission) return null;
  const spent = Math.min(mass * 0.35, mass - 0.4);
  const x = spec.pos.x - parent.pos.x, z = spec.pos.z - parent.pos.z;
  const radius = Math.max(1, Math.hypot(x, z));
  const spin = finite(parent.angVel);
  const dx = speed * x / radius - spin * z, dz = speed * z / radius + spin * x;
  spec.mass = spec.physicsBody.mass = spent;
  if (!Number.isFinite(spec.pos.y) && finite(parent.pos.y)) spec.pos.y = parent.pos.y;
  spec.vel = fractureVector(parent.vel.x + dx, parent.vel.z + dz, parent.vel.y);
  spec.angVel = spin;
  const group = admission.commit(helpers, [spec], () => {
    spendWreckMass(parent, mass, spent);
    queuePhysicsImpulse(parent, { x: -dx * spent, z: -dz * spent });
  });
  return group?.[0] ?? null;
}

export function spawnKillPlates(ctx, note, options = {}) {
  const state = ctx && ctx.state;
  const helpers = ctx && ctx.helpers;
  if (!state || !helpers || typeof helpers.spawnEntityBatch !== 'function' || !note) return null;
  if (typeof state.rng !== 'function') return null;
  const victim = state.entities?.get(note.victimId);
  if (!victim || victim.type !== 'ship') return null;
  const remainder = options.remainder;
  const count = Math.max(1, Math.min(2, Math.trunc(finite(options.count, 1)) || 1));
  const victimMass = finite(remainder?.physicsBody?.mass, finite(remainder?.mass, note.mass));
  if (!remainder || victimMass < 0.4 * (count + 1)) return null;
  const admission = reserveFracture(state, count);
  if (!admission) return null;

  const classId = hullClassForMass(note.mass);
  let seam;
  try { seam = seamFor(classId, state.rng); } catch (error) { admission.cancel(); throw error; }
  if (!seam) { admission.cancel(); return null; }
  const blow = note.blow, part = partingSpeed(note);
  const dir = blow ? unitDir(blow) : unitDir(seam.impulseDir);
  const struckSide = finite(note.impactLocal?.z, note.victimId % 2 ? 1 : -1) < 0 ? -1 : 1;
  const victimRadius = Math.max(1, finite(note.radius, finite(victim.radius, 7)));
  const totalMass = Math.min(victimMass - 0.4, victimMass * finite(seam.massFrac, 0.34));
  const eachMass = Math.max(0.4, totalMass / count);
  const eachRadius = Math.max(2, victimRadius * Math.cbrt(eachMass / Math.max(victimMass, eachMass)));
  const capitalHot = victimMass >= CAPITAL_HOT_DEBRIS_LAW.victimMass;
  const specs = [], impulses = [];
  let recoilX = 0, recoilZ = 0;
  for (let i = 0; i < count; i++) {
    const turn = blow ? (i ? -1 : 1) * struckSide * BLOW_SPREAD * (count > 1 ? 0.8 : 0.5)
      : count > 1 ? (i * Math.PI * 2) / count : 0;
    const cos = Math.cos(turn); const sin = Math.sin(turn);
    const d = { x: dir.x * cos - dir.z * sin, z: dir.x * sin + dir.z * cos };
    const offsetDist = victimRadius + eachRadius + BREAKUP_CLEARANCE;
    const spec = pieceSpec({
      note,
      mass: eachMass,
      radius: eachRadius,
      offset: { x: d.x * offsetDist, z: d.z * offsetDist },
      seam,
      role: 'seam',
      salvagePool: { cmdty_scrap_metal: 1 },
      label: seam.label || 'Hull Plate',
      markerId: options.markerId != null ? options.markerId : (note.markerId != null ? note.markerId : null),
      victimVisual: options.victimVisual,
      victimRadius,
      killedAt: Number(state.simTime) || 0,
      capitalHot,
    });
    spec.ttl = PHYSICAL_BREAKUP_LAW.tearOffLifetimeS;
    // A chip off a whole wreck, never the bow of one.
    spec.data.hullPlate = true;
    specs.push(spec);
    const tangent = finite(victim.angVel, finite(note.angVel)) * offsetDist;
    const x = eachMass * (d.x * part - d.z * tangent);
    const z = eachMass * (d.z * part + d.x * tangent);
    impulses.push({ x, z });
    recoilX -= x;
    recoilZ -= z;
  }
  const spawned = admission.commit(helpers, specs, group => {
    spendWreckMass(remainder, victimMass, eachMass * count);
    if (pilotRammed(state, victim)) inheritFractureCredit(state, victim, group);
    for (let i = 0; i < count; i++) queuePhysicsImpulse(group[i], impulses[i]);
    if (Math.abs(recoilX) + Math.abs(recoilZ) > 1e-8) {
      queuePhysicsImpulse(remainder, { x: recoilX, z: recoilZ });
    }
  });
  if (!spawned) { admission.cancel(); return null; }
  if (ctx.bus && typeof ctx.bus.emit === 'function') {
    ctx.bus.emit('hull:plateDropped', {
      victimId: note.victimId,
      pieceIds: spawned.map((piece) => piece.id),
      pieceCount: spawned.length,
    });
  }
  return spawned;
}

// --- Frozen-body shatter -----------------------------------------------------
// A cryo-locked hull whose contact impact passed hull minus the shatter margin bursts into
// the plan's shard ring instead of splitting along a seam (fh2 tk-shatter). The caller
// (collisionConsequences, the contact-damage owner) stamps the victim's breakup consumed
// before routing the lethal blow, so spawnFracturePieces refuses the seam split and no
// wreck:split names this kill; this spawn claims the shared live-piece budget atomically —
// refused whole when fewer than the ring's count fit under the cap — and stamps each shard
// with the contact damage it deals (15 percent of the shattering impact, authored by the
// emergentPrimitives plan).

function shatterShardSpec({ plan, shard, index, sectorId, killedAt, victim }) {
  const mass = plan.shardMass;
  return {
    type: 'wreck',
    pos: combatEventPosition(shard.pos, victim.pos.y),
    vel: shard.vel,
    angVel: ((index % 3) - 1) * 1.7,
    radius: plan.shardRadius,
    mass,
    hull: 1,
    hullMax: 1,
    ttl: PHYSICAL_BREAKUP_LAW.tearOffLifetimeS,
    collides: true,
    physicsBody: wreckPhysicsBody(mass, plan.shardRadius),
    data: {
      parentType: 'ship',
      kind: 'wreck',
      label: 'Cryo Shard',
      scanLabel: 'Cryo Shard',
      name: 'Cryo Shard',
      fracturePiece: 'shatter',
      physicalBreakup: true,
      frozenShard: true,
      shatterContactDamage: plan.damagePerShard,
      killedAt: Number.isFinite(killedAt) ? killedAt : 0,
      homeSectorId: sectorId,
      persistenceOwner: 'collisionConsequences',
      proportions: WRECK_COLLIDER_PROPORTIONS,
      wreckClass: 'battlefield',
      loot: [],
      salvagePool: { cmdty_scrap_metal: 1 },
      salvageTimeLeft: 6,
    },
  };
}

export function spawnShatterShards(ctx, { victim, plan, admission } = {}) {
  const state = ctx && ctx.state;
  const helpers = ctx && ctx.helpers;
  if (!state || !helpers || typeof helpers.spawnEntityBatch !== 'function' || !victim || !plan) return null;
  if (!Array.isArray(plan.shards) || plan.shards.length !== plan.count) return null;
  const ring = admission ?? reserveFracture(state, plan.count, { removals: 1 });
  if (!ring) return null;
  const sectorId = state.world && state.world.currentSectorId || null;
  const killedAt = Number(state.simTime) || 0;
  const specs = plan.shards.map((shard, index) => shatterShardSpec({
    plan, shard, index, sectorId, killedAt, victim,
  }));
  balanceFracture(victim, specs, ownBodyOf(state, victim));
  const spawned = ring.commit(helpers, specs, pieces => {
    inheritFractureCredit(state, victim, pieces);
    ctx.registry?.get?.('tetherGameplay')?.carryRadialSockets(victim, pieces);
    for (const piece of pieces) piece.data.shatterOf = victim.id;
  });
  if (!spawned) return null;
  if (ctx.bus && typeof ctx.bus.emit === 'function') {
    ctx.bus.emit('combat:shattered', {
      pos: fractureSnapshot(victim.pos),
      count: spawned.length,
    });
  }
  return spawned;
}

// --- Collision tear-off ----------------------------------------------------
// Sub-lethal hard contacts shed real plating shards as bounded debris bodies — not a second
// wreck, not a durable marker. Pieces inherit the struck hull's velocity plus a contact-axis
// fling, collide like ordinary debris, and die with the sector (homeSectorId ownership).
// collisionConsequences owns impact admission (damage applied, non-lethal, cooldowns, live cap);
// this file owns the body spec and the shared one-breakup-per-lifetime guard.

const TEAROFF_PIECE_CAP = 2;
const TEAROFF_FLING_MIN = 8;
const TEAROFF_FLING_MAX = 42;
const TEAROFF_MASS_FRAC = 0.02;
const TEAROFF_RADIUS_MIN = 1.6;
const TEAROFF_RADIUS_MAX = 3.4;

// Impact tear-off admission for LOOSE bodies (wreck/debris), the sibling of the ship
// tear-off path collisionConsequences owns. The threshold is the same force that takes a
// craft's helm (COLLISION_CONSEQUENCE_LIMITS.tumbleDeltaV): the shove that tumbles a ship
// shears loose debris apart. Admission lives with the wreck owner (aftermathWrecks);
// the body spec is this file's (spawnCollisionTearOff), so ship chips and wreck chips
// share one debris law.
export const IMPACT_TEAROFF_LAW = Object.freeze({
  deltaV: 18,
  heavyDeltaV: 34,
  cooldownS: 1.0,
  maxPerVictim: 2,
  minVictimMass: 2,
});

function tearOffSpec({ note, dir, speed, mass, radius, sectorId }) {
  const offset = Math.max(1, finite(note.radius, 7)) + radius + BREAKUP_CLEARANCE;
  const tangent = finite(note.angVel) * offset;
  return {
    type: 'wreck',
    pos: fractureVector(note.pos.x + dir.x * offset, note.pos.z + dir.z * offset, note.pos.y),
    vel: fractureVector(note.vel.x + dir.x * speed - dir.z * tangent,
      note.vel.z + dir.z * speed + dir.x * tangent, note.vel.y),
    // The slab keeps the victim's spin; the tear adds speed in the same rotational sense instead
    // of cancelling it. Unspinning debris still picks a deterministic contact-side twist.
    angVel: finite(note.angVel) + ((Math.abs(finite(note.angVel)) > 0.2
      ? Math.sign(finite(note.angVel))
      : (dir.x - dir.z >= 0 ? 1 : -1)) * (1.2 + speed * 0.08)),
    radius,
    mass,
    hull: 1,
    hullMax: 1,
    ttl: PHYSICAL_BREAKUP_LAW.tearOffLifetimeS,
    collides: true,
    physicsBody: wreckPhysicsBody(mass, radius),
    data: {
      parentType: 'ship',
      kind: 'wreck',
      label: 'Hull Debris',
      scanLabel: 'Hull Debris',
      name: 'Hull Debris',
      collisionTearOff: true,
      physicalBreakup: true,
      // Correlator-only stamp: no production reader keys off it today (tests and the
      // stunt journal may) — a wreck-sourced chip's victimId is a wreck, not a ship,
      // and nothing downstream assumes otherwise.
      collisionTearOffOf: note.victimId != null ? note.victimId : null,
      // Rupture-born fragments carry the kill stamp, so the wreck aftermath pass treats them
      // as hot wreckage (embers and thinning smoke) instead of cold battlefield dressing.
      ...(Number.isFinite(note.killedAt) ? { killedAt: note.killedAt } : null),
      homeSectorId: sectorId,
      persistenceOwner: 'collisionConsequences',
      proportions: WRECK_COLLIDER_PROPORTIONS,
      wreckClass: 'battlefield',
      loot: [],
      salvagePool: { cmdty_scrap_metal: 1 },
      salvageTimeLeft: 6,
    },
  };
}

export function spawnCollisionTearOff(ctx, note, reserved = null) {
  const state = ctx && ctx.state;
  const helpers = ctx && ctx.helpers;
  if (!state || !helpers || typeof helpers.spawnEntityBatch !== 'function' || !note) return null;
  if (typeof state.rng !== 'function') return null;
  if (!note.pos || !Number.isFinite(note.pos.x) || !Number.isFinite(note.pos.z)) return null;
  const victim = state.entities?.get(note.victimId);
  // A work site's own section keeps its weight. Its crew and the save know it by that, and one chip off it
  // would leave a plate that nobody comes for.
  if (victim?.data?.worldSiteStructural === true) return null;
  if (breakupConsumed(victim) && !((note.dyingHullRupture || note.pressOutlet) && dyingRuptureMayShed(victim))) return null;
  // Ship receipts name a surface contact point; wreck receipts name the centre. Use
  // the source body's centre consistently when placing the separated physical chip.
  const spawnNote = victim?.pos
    ? { ...note, pos: victim.pos, angVel: finite(note.angVel, finite(victim.angVel)) }
    : note;
  const rng = state.rng;

  const victimMass = Math.max(0.1, finite(note.mass, 1));
  const victimRadius = Math.max(1, finite(note.radius, 7));
  // Solver normals are axes — the sign is a collider-order artifact — so without a signed blow a
  // shard may leave on either side of the contact axis; tangent spread keeps the spray off the
  // contact line. A blow has a way it went, and the shards go that way.
  const blow = note.blow && !note.pressOutlet ? unitDir(note.blow) : null;
  const n = blow || unitDir(note.normal);
  const tx = -n.z;
  const tz = n.x;
  const flingBase = TEAROFF_FLING_MIN + finite(note.closingSpeed, 0) * 0.18;
  const fling = Math.min(TEAROFF_FLING_MAX, Math.max(TEAROFF_FLING_MIN, flingBase));
  // S8: a caller may name a bigger burst (a Swarm heavy break-up sheds 3–6 ammunition
  // chunks). Every other caller keeps the authored two-piece cap — collision shave-offs
  // stay rare.
  const pieceCap = Math.max(1, Math.trunc(finite(note.pieceCap, TEAROFF_PIECE_CAP)));
  const wreckMass = victim?.type === 'wreck' && victim.alive !== false
    ? finite(victim.physicsBody?.mass, finite(victim.mass, victimMass)) : null;
  // One that carries a haul pays out of its own mass, not out of what the whole weighs in at.
  const purse = wreckMass == null ? null : Math.min(wreckMass, finite(ownMassOf(state, victim), wreckMass));
  const affordable = purse == null ? pieceCap : Math.floor((purse - 0.4) / 0.4);
  if (affordable < 1) return null;
  const count = Math.min(affordable, pieceCap, Math.max(1, Math.trunc(finite(note.count, 1))));
  const admission = reserved ?? reserveFracture(state, count, { plating: note.hullPlating });
  if (!admission) return null;
  const sectorId = note.sectorId != null
    ? note.sectorId
    : (state.world && state.world.currentSectorId) || null;

  // The spawn ledger decides how many chips mint on this tick; the rest are fully built now
  // (the rng draws happen here, so the stream is the same) and minted by the deferred lane on
  // the next ticks. Owe, never drop: a pack dying in one tick spreads its chips over a few.
  const ledger = helpers.spawnLedger;
  const nowCount = ledger && typeof helpers.deferEntitySpawnJob === 'function'
    ? Math.min(count, ledger.chipsFit()) : count;
  const chipSpecs = [];
  let chipMass = 0, extraX = 0, extraZ = 0;
  let firstSide = 1;
  for (let i = 0; i < count; i++) {
    const randomSide = rng() < 0.5 ? -1 : 1;
    if (i === 0) firstSide = randomSide;
    // Opposite flanks keep siblings clear even when both random rolls pick one side.
    const side = i === 0 ? firstSide : -firstSide;
    const tangentJitter = (rng() - 0.5) * 1.4;
    // Larger ruptures fan around the contact instead of piling every remaining
    // slab onto the second flank. Keep the same random draws regardless of budget.
    const angle = 2 * Math.PI * i / count + tangentJitter * 0.35;
    const normalPart = count > 2 ? firstSide * Math.cos(angle) : side;
    const sidePart = count > 2 ? firstSide * Math.sin(angle) : tangentJitter;
    const off = (i % 2 ? -1 : 1) * firstSide * BLOW_SPREAD * (0.4 + 0.6 * Math.abs(tangentJitter) / 0.7);
    const dir = note.pressOutlet ? n
      : blow ? { x: n.x * Math.cos(off) + tx * Math.sin(off), z: n.z * Math.cos(off) + tz * Math.sin(off) }
      : unitDir({ x: n.x * normalPart + tx * sidePart, z: n.z * normalPart + tz * sidePart });
    // Rupture pieces are the hull breaking apart, not peppered shrapnel: fewer, substantially
    // larger slabs. They still inherit the victim velocity in tearOffSpec; the fling only opens
    // the gap, it does not replace the ship's momentum. Ordinary contact shave-offs keep the
    // established small-chip law.
    const ruptureSlab = note.dyingHullRupture === true;
    const massFrac = ruptureSlab ? 0.075 : TEAROFF_MASS_FRAC;
    const desired = Math.max(0.4, victimMass * massFrac * (0.6 + rng() * 0.9));
    const mass = purse == null ? desired : Math.min(desired, (purse - 0.4) / count);
    const radius = ruptureSlab
      ? Math.min(Math.max(3.2, victimRadius * 0.34), Math.max(2.2, victimRadius * Math.cbrt(mass / victimMass)))
      : Math.min(TEAROFF_RADIUS_MAX,
        Math.max(TEAROFF_RADIUS_MIN, victimRadius * Math.cbrt(mass / victimMass)));
    const flingScale = ruptureSlab ? 0.42 + rng() * 0.28 : 0.75 + rng() * 0.5;
    const chipSpec = tearOffSpec({
      note: spawnNote, dir, speed: fling * flingScale, mass, radius, sectorId,
    });
    if (note.pressOutlet) chipSpec.data.salvagePool = {};
    // Every sibling belongs to the round that fractured its parent, even if
    // the spawn ledger cannot publish them all until after the shop opens.
    if (note.runCohort) {
      chipSpec.data.runCohort = note.runCohort;
      chipSpec.data.runWave = note.runWave;
    }
    chipSpecs.push(chipSpec);
    extraX += mass * (chipSpec.vel.x - spawnNote.vel.x);
    extraZ += mass * (chipSpec.vel.z - spawnNote.vel.z);
    chipMass += mass;
  }
  // Subtract the cluster's residual kick before ANY body is admitted. A deferred
  // sibling therefore leaves with the exact same velocity as an immediate one.
  if (count > 1 && !blow) for (const chip of chipSpecs) {
    chip.vel.x -= extraX / chipMass;
    chip.vel.z -= extraZ / chipMass;
  }
  const spawned = admission.commit(helpers, chipSpecs.slice(0, nowCount), () => {
    if (wreckMass != null) spendWreckMass(victim, wreckMass, chipMass);
    if ((count === 1 || blow) && victim?.alive && !victim.isPlayer && victim.id !== state.playerId) {
      queuePhysicsImpulse(victim, { x: -extraX, z: -extraZ });
    }
    consumeBreakup(victim);
  });
  if (!spawned) return null;
  for (let i = nowCount; i < chipSpecs.length; i++) {
    const chip = chipSpecs[i];
    let paid = false;
    const mint = () => {
      if (!paid) admission.commit(helpers, [chip], () => { paid = true; });
    };
    mint.ready = admission.ready;
    mint.cancel = admission.cancel;
    if (helpers.deferEntitySpawnJob(mint, ledger.chipUnits) === false) admission.cancel();
  }

  if (ctx.bus && typeof ctx.bus.emit === 'function') {
    ctx.bus.emit('collision:tearOff', {
      tick: Math.max(0, Math.trunc(finite(note.tick))),
      victimId: note.victimId,
      pieceIds: spawned.map((piece) => piece.id),
      pieceCount: spawned.length,
      pos: combatEventPosition(note.pos, victim?.pos?.y),
      momentum: finite(note.momentum, 0),
      closingSpeed: finite(note.closingSpeed, 0),
    });
    ctx.bus.emit('audio:cue', {
      id: 'sfx_hull_scrape',
      position: combatEventPosition(note.pos, victim?.pos?.y),
      gain: 0.55,
    });
  }
  return spawned;
}
