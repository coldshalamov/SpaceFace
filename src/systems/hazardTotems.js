// HAZARD-TOW-1 — the towable-hazard owner (the Arc Coil first; ledger 26 rows 25-28).
//
// A hazard totem is a loose body with a power around it. The pilot latches it with the Line and
// tows it, and wherever it goes behind the ship is mayhem. This module owns the totems' lifecycle
// (spawned once per Foundry hall, they persist across rounds), their clocks, and their effect.
//
// Ownership (one writer each):
//   * The coil is an ordinary dynamic body (type 'prop', real authored mass). The physics owner
//     moves it; the tether latches and tows it exactly like any other loose mass. This module never
//     writes a pose, a velocity or tether state. It READS who is latched from the attachment
//     authority's records (state.combat.attachments.byId).
//   * A Shield Bell's bubble is not a second shield: it is a surface in the pylon pair's own shape,
//     published in `state.shieldBells` for the ONE shield query (src/combat/pylonShieldQuery.js)
//     every attack path already asks, and paid out of a pool by the shared surface law
//     (src/combat/shieldSurface.js). Whatever a pylon wall stops, the bubble stops.
//   * Damage goes through combat's single damage route (kernel.routeDamage). Shoves go through the
//     SG-02 command membrane (queuePhysicsImpulse). The chain is the shared hop rule
//     (combat/attackChain selectChainTarget: score, then distance, then id — never insertion order,
//     never a roll) paying the shared lineage proc budget (combat/attackLineage), the same pieces the
//     Storm Lattice's conductAlongGraph walks with. It does not go through fields.js.
//   * Presentation is told by events only: 'hazard:totemMode' (dormant/charged edges),
//     'hazard:arcDischarge' (the committed walk, in sim coordinates), 'hazard:totemHum'
//     (the sustained loop's on/off edges) and 'hazard:doseTick' (one tick of a dose field).
//     Render and audio never feed back.
//
// Determinism: state.simTime and state.tick only; no rng; ids and lineage ids are explicit.
//
// Hosting: survivalArena creates this director beside its other Foundry machinery (init/update/
// destroy). Spawning happens on 'survivalArena:installed' — inside round planning, behind the
// loading veil — so the body is built before the first frame of the round.

import { burnOf } from '../data/lightKinds.js';
import { CRUCIBLE_RUPTURE, firePotDamage } from '../data/redBarrel.js';
import { finite } from '../core/math.js';
import { Masks, occupantGenerationOf } from '../core/entity.js';
import { isDynamicPhysicsBodyEntity, queuePhysicsImpulse } from '../core/physicsAuthority.js';
import { entityIndexLane } from '../core/entityIndexRead.js';
import { LOOSE_TAG, queryTagMembers, queryTypes } from '../core/entityQuery.js';
import { selectChainTarget } from '../combat/attackChain.js';
import { selectTargets } from '../combat/attackTargeting.js';
import {
  PROC_COSTS,
  createLineage,
  recordTargetHit,
  tryConsumeProc,
} from '../combat/attackLineage.js';
import { getCombatKernel } from '../combat/kernel.js';
import { couplingScale } from '../core/fields/fieldKernel.js';
import { isFlungRelease } from './masslineThrow.js';
import { haulCarriedBy, readHaulStamp } from '../combat/haulState.js';
import { ensureCombatant } from '../combat/runtime.js';
import { isFlammableBody } from '../combat/statuses.js';
import { scalarHitToDamagePacket } from '../combat/damage.js';
import { isHostileToPlayer } from './scannerReadModel.js';
import { activeFoundryHall, pilotReach } from './foundryHallRuntime.js';
import { activeSwarmSpaceLevel } from './swarmSpaceLevelRuntime.js';
import { swarmPlacementIsClear } from './swarmSafety.js';
import { ADVENTURE_ARENA_WORLD_SITES } from '../data/adventureArenaSites.js';
import { foundryHallFieldSpot } from '../data/foundryHall.js';
import {
  FOUNDRY_OPENING_CRUCIBLE, HAZARD_SPOTS_BY_ARENA,
  HAZARD_SPOTS_BY_SITE,
  HAZARD_TOTEM_TAG,
  comboForPair,
  gravityLoad,
  hazardTotemKind,
} from '../data/hazardTotems.js';
import { isHostileForAI } from '../ai/engagementAuthority.js';
import { makePanel, writePanel, sweptPanelBounds } from '../combat/pylonShieldGeometry.js';
import { classifyBody } from '../combat/pylonShieldPolicy.js';
import { setPylonHostilityOracle } from '../combat/pylonShieldQuery.js';
import {
  shieldCapacityForSpan, debitShieldPool, regenShieldPool, shieldStrainEdge, overloadShieldPool,
  recoverShieldPool, surfaceBodyContact,
} from '../combat/shieldSurface.js';
import { PYLON_STATES as POOL, SHIELD_PYLON_DEF as PYLON_DEF } from '../data/shieldPylons.js';

export const HAZARD_TOTEM_OWNER = 'hazard-totems';
const MITE_MASS = 10;
const PULL_MITE_DPS = 20;    // caught in the core's teeth, a mite lasts a quarter second
const DOSE_MITE_SHARE = 0.4; // near the source one pulse kills; at the rim it takes three
const WAKE_MITE_BURN = 3;    // twice through the flame, or once and lingering

export const HAZARD_DISCHARGE_EVENT = 'hazard:arcDischarge';
export const HAZARD_MODE_EVENT = 'hazard:totemMode';
export const HAZARD_HUM_EVENT = 'hazard:totemHum';
export const HAZARD_FIRE_WAKE_EVENT = 'hazard:fireWake';
export const HAZARD_DOSE_EVENT = 'hazard:doseTick';
/** The state key the one shield query reads towable bubbles from (src/combat/pylonShieldQuery.js). */
export const SHIELD_BELL_MIRROR_KEY = 'shieldBells';
const activePlace = (state) => activeFoundryHall(state) || activeSwarmSpaceLevel(state);

function simTimeOf(state) {
  return Number.isFinite(state && state.simTime) ? state.simTime : (Number(state && state.tick) || 0) / 60;
}

const HULLS = Object.freeze(['ship', 'drone']);
// Everything classifyBody lets the Shield Bell stop.
const BELL_BODIES = Object.freeze([...HULLS, 'asteroid', 'wreck', 'payload']);
const bodyScratch = [];

function compareIds(a, b) {
  const as = String(a);
  const bs = String(b);
  return as < bs ? -1 : as > bs ? 1 : 0;
}

/** A Swarm champion or capital boss — the marker set collisionConsequences/survivalWave use. */
export function isHazardBossBody(entity) {
  const data = entity && entity.data;
  return !!(data && data.boss != null);
}

// ---- placement --------------------------------------------------------------------------------

function onHallMachine(hall, x, z, r) {
  for (const solid of hall.solids || []) {
    if (!solid || solid.hallPiece !== 'obstacle' || !solid.pos) continue;
    const hx = finite(solid.halfX) + r + 12;
    const hz = finite(solid.halfZ) + r + 12;
    if (Math.abs(x - solid.pos.x) < hx && Math.abs(z - solid.pos.z) < hz) return true;
  }
  return false;
}

/**
 * PURE. The world spots for this hall's totems: each authored hall-local spot, or — if a machine,
 * door mouth or partition covers it — the nearest clear point on a fixed ring walk (8 bearings,
 * 60 WU steps, bearing order fixed). Never a roll.
 */
export function planHazardSpots(hall, spots = HAZARD_SPOTS_BY_ARENA[hall?.arenaId || (hall?.isSpaceLevel ? hall.id : 'helios_core')] || [], joined = null, field = null) {
  const out = [];
  if (!hall || !hall.at) return out;
  // The pilot can park on tomorrow's berth, or leave a tow crossing it.
  // Check the same swept clearance as other arrivals, including this batch.
  const placement = field && { skipHallPieces: true, reserved: [] };
  for (const spot of spots) {
    const kind = hazardTotemKind(spot.kind);
    if (!kind) continue;
    const r = kind.radius;
    const bx = hall.at.x + spot.x;
    const bz = hall.at.z + spot.z;
    // A spot behind a shut wall waits: every round asks again. One in reach never steps through a wall either.
    if (joined && !joined({ x: bx, z: bz })) continue;
    const floor = (x, z) => hall.isSpaceLevel
      ? hall.fieldSpot(x, z, r)
      : foundryHallFieldSpot(hall, x, z, r) && !onHallMachine(hall, x, z, r) && (!joined || joined({ x, z }));
    const clear = (x, z) => floor(x, z)
      && (!placement || swarmPlacementIsClear(field, { x, z }, r, placement));
    let pos = clear(bx, bz) ? { x: bx, z: bz } : null;
    for (let step = 1; !pos && step <= 6; step++) {
      for (let k = 0; k < 8 && !pos; k++) {
        const a = (k / 8) * Math.PI * 2;
        const x = bx + Math.cos(a) * step * 60;
        const z = bz + Math.sin(a) * step * 60;
        if (clear(x, z)) pos = { x, z };
      }
    }
    if (pos) {
      out.push({ id: spot.id, kind: kind.id, pos });
      placement?.reserved.push({ pos, radius: r });
    }
  }
  return out;
}

/** PURE spawn spec for one totem body: a loose, latchable prop with real authored mass. */
export function hazardTotemSpawnSpec(kindId, spotId, pos) {
  const kind = hazardTotemKind(kindId);
  if (!kind || !pos) return null;
  const r = kind.radius;
  const m = kind.mass;
  return {
    type: 'prop',
    pos: { x: pos.x, z: pos.z },
    vel: { x: 0, z: 0 },
    rot: 0,
    angVel: 0,
    radius: r,
    mass: m,
    hull: kind.hull,
    hullMax: kind.hull,
    collides: true,
    collisionMask: Masks.SHIP | Masks.STATION | Masks.ASTEROID | Masks.PROJECTILE
      | Masks.DRONE | Masks.PAYLOAD | Masks.WRECK,
    physicsBody: {
      schemaVersion: 1,
      radius: r,
      mass: m,
      inertiaY: Math.round(m * r * r * 0.5),
      dynamic: true,
      ccd: true,
      revision: 0,
    },
    data: {
      [HAZARD_TOTEM_TAG]: kind.id,
      hazardTotemSpot: spotId,
      hazardTotemOwner: HAZARD_TOTEM_OWNER,
      // Real mass on the Line: deliberately latchable and throwable, never a berth. A 'prop' has no
      // default combat profile, so it carries the loose-mass tether socket rocks and wrecks wear
      // (without it the attachment authority refuses with target_socket_unavailable).
      combatProfileId: 'combat_profile_tether_anchor',
      masslineTetherable: true,
      nonHostile: true,
      dockable: false,
      scanLabel: kind.scanLabel,
      // The Line's aim tag names what it would catch ("Arc Coil", not "Prop").
      displayName: kind.label,
      surfaceMaterial: 'station',
    },
  };
}

// ---- the chain --------------------------------------------------------------------------------

/**
 * The hostiles a totem may strike: live ships/drones by default; fire supplies its own body filter.
 * Every kind shares the pilot's hostility rule and excludes the pilot, allies and neutrals.
 */
export function hazardTargetCandidates(state, center, radius, out = [], acceptsBody = null, touchHull = false) {
  out.length = 0;
  if (!Array.isArray(state?.entityList)) return out;
  const playerId = state.playerId;
  const player = state.entities && typeof state.entities.get === 'function' ? state.entities.get(playerId) : null;
  const team = player ? player.team : 0;
  const r2 = radius * radius;
  // A room's steel is on nobody's side, so no filter is asked about it.
  const lanes = acceptsBody
    ? [queryTagMembers(state, LOOSE_TAG, bodyScratch), entityIndexLane(state, 'projectiles') || queryTypes(state, 'projectile')]
    : [entityIndexLane(state, 'shipLike') || queryTypes(state, HULLS, bodyScratch)];
  for (const bodies of lanes) for (const e of bodies) {
    if (!e || e.alive === false || (acceptsBody && !acceptsBody(e))) continue;
    if (e.id === playerId || e.isPlayer === true) continue;
    if (player && e.team === team) continue;
    if (!e.pos || !Number.isFinite(e.pos.x) || !Number.isFinite(e.pos.z)) continue;
    const dx = e.pos.x - center.x;
    const dz = e.pos.z - center.z;
    if (dx * dx + dz * dz > (touchHull ? (radius + (e.radius || 0)) ** 2 : r2)) continue;
    if (!isHostileToPlayer(e, team, state)) continue;
    out.push({ id: e.id, pos: e.pos, score: isHazardBossBody(e) ? 0 : 1, valid: true, entity: e });
  }
  // Candidate order never decides anything (selectTargets sorts by score, distance, id), but a
  // stable list keeps any diagnostic dump readable.
  out.sort((a, b) => compareIds(a.id, b.id));
  return out;
}

function chainSpec(kind) {
  const hops = kind.charged.hops || 0;
  return {
    digest: `hazard_totem_${kind.id}`,
    constraints: {
      lineageProcBudget: kind.procBudget,
      generationMax: 8,
      childMax: Math.max(1, hops),
      sameTargetCooldownTicks: 0,
      activeFamilyCap: 24,
      descendantsPerTickMax: 24,
    },
    trajectory: {},
    propagation: { chain: { count: hops, range: kind.charged.hopRangeWu || 0 } },
  };
}

/**
 * PURE walk. A charged discharge strikes EVERY hostile inside `reach` at once, best first by the
 * shared rule (score, then distance, then id), up to `strikes` bolts; the direct payload is free.
 * The chain then hops up to `hops` times to bodies BEYOND the ring, inside `hopRange` of the last
 * struck body. Every hop pays PROC_COSTS.chain on the shared lineage budget and records the target
 * on the lineage's visited set, so a body is never struck twice by one discharge. Nothing inside
 * the ring is ever a hop (the ring already struck it, or the six-bolt cap deliberately left it).
 */
export function walkHazardBurst(origin, candidates, lineage, {
  reach, strikes = 1, hops = 0, hopRange = 0, tick = 0, excludeId = null,
} = {}) {
  const hits = [];
  const suppressed = [];
  const visited = lineage ? lineage.visitedTargets : new Map();
  const reachSq = reach > 0 ? reach * reach : 0;
  const inReach = [];
  const beyond = [];
  const list = Array.isArray(candidates) ? candidates : [];
  for (let i = 0; i < list.length; i++) {
    const c = list[i];
    if (!c || c.id == null || c.valid === false) continue;
    if (excludeId != null && c.id === excludeId) continue;
    if (visited && typeof visited.has === 'function' && visited.has(c.id)) continue;
    const pos = c.pos || { x: 0, z: 0 };
    const dx = pos.x - origin.x;
    const dz = pos.z - origin.z;
    const d2 = dx * dx + dz * dz;
    if (!(d2 > 0)) continue;
    if (d2 <= reachSq) inReach.push(c);
    else beyond.push(c);
  }
  const count = Number.isInteger(strikes) && strikes > 0 ? strikes : 1;
  const direct = selectTargets(inReach, { count, sourcePos: origin, visited });
  for (const target of direct) {
    if (lineage) recordTargetHit(lineage, target.id, tick); else visited.set(target.id, tick);
    hits.push({ ...target, hop: 0 });
  }
  let current = direct.length ? direct[direct.length - 1] : null;
  for (let n = 0; current && n < hops; n++) {
    const next = selectChainTarget(beyond, {
      sourcePos: current.pos, range: hopRange, visited, excludeId: current.id,
    });
    if (!next) break;
    if (lineage) {
      const paid = tryConsumeProc(lineage, PROC_COSTS.chain, 'chain');
      if (!paid.ok) {
        suppressed.push({ id: next.id, reason: paid.reason || 'proc_budget' });
        break;
      }
      recordTargetHit(lineage, next.id, tick);
    } else visited.set(next.id, tick);
    hits.push({ ...next, hop: n + 1 });
    current = next;
  }
  return { hits, suppressed };
}

/**
 * One burning paint is a paid status-reaction action. Like the coil's direct payload, all of its
 * recipients share that action; charging per recipient would wrongly cap a radius pulse at three.
 * Repeated walks on the same lineage pay from the same ledger and cannot revisit a recipient.
 */
export function walkHazardFire(candidates, lineage, { tick = 0 } = {}) {
  const hits = [];
  const seen = new Set();
  for (const candidate of candidates || []) {
    if (!candidate || candidate.id == null || candidate.valid === false || seen.has(candidate.id)
      || lineage?.visitedTargets.has(candidate.id)) continue;
    seen.add(candidate.id);
    hits.push(candidate);
  }
  hits.sort((a, b) => compareIds(a.id, b.id));
  if (!hits.length) return { hits, suppressed: [] };
  const paid = tryConsumeProc(lineage, PROC_COSTS.statusReactionChild, 'hazard_burning');
  if (!paid.ok) return { hits: [], suppressed: hits.map((hit) => ({ id: hit.id, reason: paid.reason })) };
  for (const hit of hits) recordTargetHit(lineage, hit.id, tick);
  return { hits, suppressed: [] };
}

/** Whether two positions are close enough to join. */
export function totemsOverlap(a, b, joinR) {
  if (!a?.pos || !b?.pos || !Number.isFinite(joinR) || joinR <= 0) return false;
  const dx = a.pos.x - b.pos.x;
  const dz = a.pos.z - b.pos.z;
  return dx * dx + dz * dz <= joinR * joinR;
}

/** At most two live combos in a room: the player starts every chain, there is no pinball. */
export const MAX_LIVE_COMBOS = 2;

/**
 * PURE pair selection for new combos, in coil order: a pair whose bodies are live and inside
 * their join radius, with at least one body on the pilot's Line, and whose key is not already
 * live, starts only while fewer than `cap` combos are live (existing plus those just picked).
 * The director runs this each tick; the cap is enforced here so a third pair never starts.
 */
export function selectComboStarts(recs, { existing = new Set(), cap = MAX_LIVE_COMBOS, isLive, isHeld } = {}) {
  const starts = [];
  const live = typeof isLive === 'function' ? isLive : () => true;
  const held = typeof isHeld === 'function' ? isHeld : () => false;
  const list = Array.isArray(recs) ? recs : [];
  outer: for (let i = 0; i < list.length; i++) {
    const a = list[i];
    if (!a || !live(a)) continue;
    for (let j = i + 1; j < list.length; j++) {
      if (existing.size + starts.length >= cap) break outer;
      const b = list[j];
      const row = comboForPair(a.kind.id, b.kind.id);
      if (!row || !live(b) || !totemsOverlap(a.entity, b.entity, row.joinR)) continue;
      const key = [String(a.entity.id), String(b.entity.id)].sort().join(':');
      if (existing.has(key) || starts.some(start => start.key === key)) continue;
      if (!held(a) && !held(b)) continue;
      starts.push({ a, b, row, key });
    }
  }
  return starts;
}

// ---- the director -----------------------------------------------------------------------------

/**
 * Hosted on survivalArena's slot: init() once, update() every fixed tick of a live Swarm run,
 * destroy() with the host. Spawns on 'survivalArena:installed'.
 */
export function createHazardTotemDirector(ctx) {
  const state = ctx && ctx.state;
  const bus = ctx && ctx.bus;
  let coils = [];          // { entity, spotId, kind, mode, nextAt, hotUntil, latched }
  const combos = new Map();
  let hall = null;
  let serial = 0;
  let unsubs = [];
  const scratch = [];
  const fireCenter = { x: 0, z: 0 };
  const liveFireBody = (entity) => state.entities.get(entity.id) === entity;
  const flammableFireBody = (entity) => liveFireBody(entity) && isFlammableBody(state, entity);

  const emit = (event, payload) => { if (bus && typeof bus.emit === 'function') bus.emit(event, payload); };

  function liveCoil(rec) {
    const e = rec && rec.entity;
    return !!(e && e.alive !== false && state && state.entities && state.entities.get(e.id) === e);
  }

  function release() {
    combos.clear();
    const remove = ctx && ctx.helpers && ctx.helpers.removeEntity;
    for (const rec of coils) {
      clearFireWake(rec);
      closeBell(rec);
      if (!liveCoil(rec)) continue;
      if (rec.mode === 'charged') setHum(rec, false);
      if (rec.adopted) continue;
      if (typeof remove === 'function') remove(rec.entity.id, { reason: 'hazard_totem_release' });
      else rec.entity.alive = false;
    }
    coils = [];
    hall = null;
  }

  function spawnFor(nextHall, plannedWaveRaw) {
    const spawn = ctx && ctx.helpers && ctx.helpers.spawnEntity;
    if (typeof spawn !== 'function') return;
    const now = simTimeOf(state);
    const have = new Set(coils.filter(liveCoil).map((rec) => rec.spotId));
    coils = coils.filter(liveCoil);
    // A spot may wait for its round (arc_start from round 6): until then it is not placed and
    // not in `have`, so the first planning round that admits it places it in that round's
    // breath. Practice places everything at once; no planned wave (Adventure sites) admits all.
    const plannedWave = Number.isInteger(plannedWaveRaw) ? plannedWaveRaw
      : (Number.isInteger(state.run?.wave) ? state.run.wave : null);
    const admitAll = state.run?.practice === true || plannedWave == null;
    const admitted = (spot) => !have.has(spot.id) && (admitAll || !(spot.fromRound > plannedWave));
    let authored = (nextHall.siteId ? (HAZARD_SPOTS_BY_SITE[nextHall.siteId] || [])
      : (HAZARD_SPOTS_BY_ARENA[nextHall.arenaId || (nextHall.isSpaceLevel ? nextHall.id : 'helios_core')] || []))
      .filter(admitted);
    // The west wing can be sealed, and even in the open hall it is more than
    // three casts away. Both openings use the berth beside the starting court.
    // Keep its spot id: a player who tows it keeps it through the break.
    const foundry = nextHall === activeFoundryHall(state);
    if (!admitAll && plannedWave >= 1 && plannedWave <= 3 && foundry) {
      authored = authored.map(spot => spot.id === 'fire_wing_west' ? { ...spot, ...FOUNDRY_OPENING_CRUCIBLE } : spot);
    }
    const adopted = authored.filter((spot) => spot.propRole);
    const placed = nextHall.siteId
      ? authored.map((spot) => ({ ...spot, pos: { x: nextHall.center.x + spot.x, z: nextHall.center.z + spot.z } }))
      : planHazardSpots(nextHall, authored.filter((row) => !row.propRole), pilotReach(state), foundry ? state : null);
    for (const spot of [...placed, ...adopted]) {
      const spec = spot.propRole ? null : hazardTotemSpawnSpec(spot.kind, spot.id, spot.pos);
      const entity = spot.propRole
        ? state.entityList.find((body) => body?.alive !== false && body?.data?.propRole === spot.propRole)
        : (nextHall.siteId && state.entityList.find((body) => body?.alive !== false
          && body?.data?.hazardTotemSpot === spot.id) || (spec ? spawn(spec) : null));
      if (!entity || typeof entity !== 'object') continue;
      const kind = hazardTotemKind(spot.kind);
      if (spot.propRole) {
        Object.assign(entity.data, { [HAZARD_TOTEM_TAG]: kind.id, hazardTotemSpot: spot.id,
          combatProfileId: 'combat_profile_tether_anchor', masslineTetherable: true,
          nonHostile: true, scanLabel: kind.scanLabel, displayName: kind.label, hazardReach: kind.dormant.reachWu });
        entity.flags = { ...entity.flags, invuln: true };
      }
      const rec = { entity, spotId: spot.id, kind, adopted: !!spot.propRole, mode: 'dormant', latched: false,
        nextAt: now + (kind.dormant.periodS || 0), hotUntil: -Infinity, shield: null,
        fire: kind.effect === 'burning' ? {
          points: new Array(kind.charged.pointLimit), head: 0, count: 0, lastSampleTick: -1,
          // The pot beside the first crate starts banked. The first three
          // Wasps line up inside its reach while the pilot reads the controls.
          bankedAt: foundry && !admitAll && plannedWave === 1 && spot.id === 'fire_wing_west'
            ? { x: entity.pos.x, z: entity.pos.z } : null,
          castUntil: 0, nextDormantTick: (state.tick | 0) + kind.dormant.periodTicks,
          targetTicks: new WeakMap(),
        } : null };
      coils.push(rec);
      if (kind.effect === 'shield_bubble') openBell(rec);
    }
    hall = nextHall;
  }

  function onInstalled(payload) {
    if (!state) return;
    const nextHall = activePlace(state);
    if (!nextHall) return;
    if (hall && hall !== nextHall) release();
    // Persist across rounds: a coil the pilot towed somewhere stays there. A missing one (a new
    // hall, or a body something removed) is placed at its authored spot.
    spawnFor(nextHall, payload?.wave);
  }

  function onSiteEntered({ siteId } = {}) {
    const site = ADVENTURE_ARENA_WORLD_SITES.find((row) => row.siteId === siteId
      && row.sectorId === state.world?.currentSectorId);
    if (!site || !HAZARD_SPOTS_BY_SITE[siteId] || state.run?.kind === 'survival') return;
    if (hall && hall !== site) release();
    spawnFor(site);
  }

  function heldByPilot(coilId, any = false) {
    const byId = state.combat && state.combat.attachments ? state.combat.attachments.byId : null;
    if (!byId || typeof byId !== 'object') return false;
    const playerId = state.playerId;
    for (const id in byId) {
      if (!Object.prototype.hasOwnProperty.call(byId, id)) continue;
      const a = byId[id];
      if (!a || a.state !== 'active') continue;
      if (any && (a.targetId === playerId || a.ownerId === playerId || a.controllerId === playerId)) return true;
      if (a.targetId !== coilId && a.ownerId !== coilId) continue;
      const holder = a.targetId === coilId ? a.ownerId : a.targetId;
      if (holder === playerId || a.controllerId === playerId) return true;
    }
    return false;
  }

  function fightLive() {
    const run = state.run;
    return state.mode === 'flight' && (hall?.siteId
      ? run?.kind !== 'survival'
      : !!run && (run.phase === 'active' || run.phase === 'cleanup'));
  }

  function updateCombos(now) {
    // Retain a started pair until its bodies separate; a new pair needs the pilot's line.
    for (const [key, combo] of combos) {
      if (!liveCoil(combo.a) || !liveCoil(combo.b)
        || !totemsOverlap(combo.a.entity, combo.b.entity, combo.row.joinR)) combos.delete(key);
    }
    // A coil discharge may have changed the lines since the charge pass.
    // Only an active pilot line can start a pair. Existing pairs run hands-free.
    if (coils.length >= 2 && combos.size < MAX_LIVE_COMBOS && heldByPilot(null, true)) {
      for (const start of selectComboStarts(coils, {
        existing: combos, isLive: liveCoil,
        isHeld: (rec) => heldByPilot(rec.entity.id),
      })) {
        combos.set(start.key, { a: start.a, b: start.b, row: start.row, nextAt: now });
      }
    }
    for (const combo of combos.values()) {
      if (now < combo.nextAt) continue;
      combo.nextAt = now + combo.row.periodS;
      const bell = combo.a.kind.effect === 'shield_bubble' ? combo.a : combo.b;
      const source = bell === combo.a ? combo.b : combo.a;
      const origin = { x: bell.entity.pos.x, z: bell.entity.pos.z };
      const reach = bell.shield?.panel?.h || bell.kind.dormant.reachWu;
      // A bubble that is down does not burn: overloaded/recovering (anything but the blocking
      // active/strained states the one shield query counts) skips the dose and its voice.
      const bubbleUp = !!(bell.shield && (bell.shield.state === POOL.ACTIVE || bell.shield.state === POOL.STRAINED));
      const hits = [];
      if (bubbleUp) strikePack({ pos: origin, radius: reach, damage: combo.row.damage });
      if (bubbleUp) for (const candidate of hazardTargetCandidates(state, origin, reach, scratch)) {
        const body = candidate.entity;
        const amount = combo.row.damage * (isHazardBossBody(body) ? source.kind.bossShare : 1);
        const isArc = source.kind.id === 'arc';
        const packet = scalarHitToDamagePacket({ damage: amount, damageType: 'energy', pos: body.pos,
          approach: isArc ? { x: body.pos.x - source.entity.pos.x, z: body.pos.z - source.entity.pos.z } : null,
          // Storm Bubble carries a real arc strike's payload: ionized, like every discharge.
          statuses: isArc ? [{ id: 'status_ionized', stacks: 1 }] : [],
          source: { kind: 'hazard_combo', coilId: source.entity.id, combo: combo.row.name } });
        const result = getCombatKernel(ctx).routeDamage({ attackerId: state.playerId, targetId: body.id, packet,
          origin: { kind: 'hazard_combo', id: source.entity.id } });
        if (isArc && body.alive !== false) {
          // ...and its capped jolt, from the coil along the strike, exactly as discharge() shoves.
          const dx = body.pos.x - source.entity.pos.x;
          const dz = body.pos.z - source.entity.pos.z;
          const d = Math.hypot(dx, dz) || 1;
          const mass = Math.min(source.kind.shoveMassCap,
            Math.max(1, finite(body.physicsBody && body.physicsBody.mass, finite(body.mass, 20))));
          queuePhysicsImpulse(body, { x: (dx / d) * source.kind.charged.shoveWuS * mass, y: 0,
            z: (dz / d) * source.kind.charged.shoveWuS * mass },
            { tick: state.tick | 0, kind: 'hazard_arc_shove', actorId: source.entity.id, tag: 'hazard_arc_shove' });
        }
        hits.push({ id: body.id, x: body.pos.x, z: body.pos.z, dose: amount,
          applied: Number.isFinite(result?.totalApplied) ? result.totalApplied : 0 });
      }
      emit(HAZARD_DOSE_EVENT, { coilId: source.entity.id, kind: source.kind.id, charged: true,
        bellId: bell.entity.id, atSim: now, tick: state.tick | 0, origin, reachWu: reach, hits, combo: combo.row.name });
      if (source.kind.id === 'arc' && hits.length) {
        serial += 1;
        const from = source.entity.pos;
        emit(HAZARD_DISCHARGE_EVENT, { serial, coilId: source.entity.id, kind: source.kind.id, charged: true,
          atSim: now, tick: state.tick | 0, origin: { x: from.x, z: from.z },
          segments: hits.map((hit) => ({ ax: from.x, az: from.z, bx: hit.x, bz: hit.z, hop: 0 })),
          hits, strikes: hits.length, suppressed: 0 });
      } else if (source.kind.id === 'radiation' && hits.length) {
        // Only a burn that hurt someone cracks: an empty (or downed) bubble is silent.
        emit('audio:cue', { id: 'sfx.shieldHit', position: origin, gain: 0.35 });
      }
    }
  }

  function emitFireWake(rec, tick = state.tick | 0) {
    const fire = rec.fire;
    const points = [];
    for (let i = 0; i < fire.count; i++) {
      const point = fire.points[(fire.head + i) % fire.points.length];
      points.push({ x: point.x, z: point.z, tick: point.tick });
    }
    emit(HAZARD_FIRE_WAKE_EVENT, { entityId: rec.entity.id, kind: rec.kind.id, tick, points });
  }

  function clearFireWake(rec) {
    if (!rec.fire || !rec.fire.count) return;
    rec.fire.points.fill(undefined);
    rec.fire.head = rec.fire.count = 0;
    emitFireWake(rec);
  }

  // ---- the pack ----
  // Light enemies are not entities, so the body walks in this file never find them. What the pilot carries is
  // his; a coil standing alone still hurts them, as it hurts hulls, and pays nobody.

  function strikePack(request, ownerId = state.playerId) {
    // edge 1 is strike's own default: a lone coil reaches as evenly as a carried one.
    if (ownerId !== state.playerId) ctx?.helpers?.pack?.blast({ cause: 'direct', edge: 1, ...request, ownerId });
    else ctx?.helpers?.pack?.strike({ ...request, ownerId });
  }

  /** The nearest few mites take a bolt each. Returns the drawn segments. */
  function arcToPack(origin, tune, ownerId) {
    const pack = ctx?.helpers?.pack;
    if (!pack) return [];
    const away = (mite) => Math.hypot(mite.pos.x - origin.x, mite.pos.z - origin.z);
    const own = ownerId === state.playerId;
    return pack.targetsNear(origin, tune.reachWu)
      .sort((a, b) => away(a) - away(b)).slice(0, tune.strikes || 1)
      .map((mite) => {
        const d = away(mite) || 1;
        if (own) pack.strikeTarget(mite.id, { damage: tune.damage, dv: tune.shoveWuS, ownerId,
          dir: { x: (mite.pos.x - origin.x) / d, z: (mite.pos.z - origin.z) / d } });
        else pack.wound(mite.id, tune.damage, ownerId, 'direct');
        return { ax: origin.x, az: origin.z, bx: mite.pos.x, bz: mite.pos.z, hop: 0 };
      });
  }

  /** The sampled trail belongs to the pilot until it cools. The pot's idle pulse belongs to the room. */
  function burnRows(center, reach, points, pointReach, wake) {
    const fire = burnOf({ statuses: [{ id: 'status_burning' }] });
    ctx?.helpers?.pack?.visit(center, reach, (t, i) => {
      const x = t.x(i), z = t.z(i), r = pointReach + t.world.body.RAD[i];
      if (!points.some(p => p && (x - p.x) ** 2 + (z - p.z) ** 2 <= r * r)) return;
      t.burn(i, fire.seconds, fire.heat, wake);
    });
  }

  function burnPackInWake(fire, reach, pointReach) {
    const pack = ctx?.helpers?.pack;
    if (!pack) return;
    for (const mite of pack.targetsNear(fireCenter, reach)) {
      // Light rows burn (burnRows); the old Brood cannot, so it takes the wake's damage.
      if (String(mite.id).startsWith('light:')) continue;
      for (let i = 0; i < fire.count; i++) {
        const point = fire.points[(fire.head + i) % fire.points.length];
        if (Math.hypot(mite.pos.x - point.x, mite.pos.z - point.z) > pointReach + mite.radius) continue;
        pack.strikeTarget(mite.id, { damage: WAKE_MITE_BURN, ownerId: state.playerId });
        break;
      }
    }
  }

  function paintFire(rec, candidates, tick, wake) {
    if (!candidates.length) return;
    const lineage = createLineage({
      spec: chainSpec(rec.kind), lineageId: `hazard:${rec.entity.id}:${tick}`,
      createdTick: tick, sourceEntityId: rec.entity.id,
    });
    const walk = walkHazardFire(candidates, lineage, { tick });
    if (!walk.hits.length) return;
    const kernel = getCombatKernel(ctx);
    for (const hit of walk.hits) {
      const entity = hit.entity;
      const runtime = ensureCombatant(state, entity, kernel.catalog);
      const result = kernel.statuses.schedule(entity, runtime, { id: 'status_burning', stacks: 1 }, {
        attackerId: wake ? state.playerId : rec.entity.id,
      });
      if (wake && result.ok) rec.fire.targetTicks.set(entity, tick);
    }
  }

  // An earned throw carries its flame for at most one trail length.
  // A slack drop or a snapped line can only leave the heat already on the floor.
  function onThrow(payload) {
    if (!payload?.physicsEarned) return;
    const body = state.entities.get(payload.payloadId);
    const rec = coils.find(row => row.entity === body && row.fire);
    if (!rec || !liveCoil(rec) || !isFlungRelease(state, body)) return;
    rec.fire.castUntil = (state.tick | 0) + rec.kind.charged.pointLifetimeTicks;
  }

  function updateFire(rec, now, live) {
    const { kind, fire } = rec;
    const tick = state.tick | 0;
    const latched = heldByPilot(rec.entity.id);
    if (latched || (tick < fire.castUntil && !isFlungRelease(state, rec.entity))) fire.castUntil = 0;
    const hot = latched || tick < fire.castUntil;
    // Heat stays on once the pilot ropes the pot, cracks it or knocks it
    // clear of its seat. An unrelated tap or catching the crate does nothing.
    // Later rounds start with the ordinary pulsing hazard.
    if (fire.bankedAt && (hot || state.run?.wave > 1
        || firePotDamage(rec.entity) >= CRUCIBLE_RUPTURE.primeDamage
        || Math.hypot(rec.entity.pos.x - fire.bankedAt.x, rec.entity.pos.z - fire.bankedAt.z) >= kind.radius)) {
      fire.bankedAt = null;
    }
    const mode = hot ? 'charged' : 'dormant';
    if (latched !== rec.latched || mode !== rec.mode) {
      rec.latched = latched;
      rec.mode = mode;
      if (!hot) fire.nextDormantTick = tick + kind.dormant.periodTicks;
      emit(HAZARD_MODE_EVENT, { coilId: rec.entity.id, kind: kind.id, mode, latched,
        reachWu: hot ? kind.charged.reachWu : kind.dormant.reachWu, atSim: now });
    }
    const tune = kind.charged;
    let changed = false;
    while (fire.count && tick - fire.points[fire.head].tick >= tune.pointLifetimeTicks) {
      fire.points[fire.head] = undefined;
      fire.head = (fire.head + 1) % fire.points.length;
      fire.count--;
      changed = true;
    }
    if (live && hot && tick % tune.sampleTicks === 0 && fire.lastSampleTick !== tick) {
      const index = (fire.head + fire.count) % fire.points.length;
      fire.points[index] = { x: rec.entity.pos.x, z: rec.entity.pos.z, tick };
      if (fire.count < fire.points.length) fire.count++;
      else fire.head = (fire.head + 1) % fire.points.length;
      fire.lastSampleTick = tick;
      changed = true;
    }
    if (changed) emitFireWake(rec, tick);
    if (!live) return;
    if (!hot && tick >= fire.nextDormantTick) {
      // Empty pulses still advance by the full period. No idle fast-recheck and no catch-up burst.
      fire.nextDormantTick = tick + kind.dormant.periodTicks;
      if (fire.bankedAt) return;
      burnRows(rec.entity.pos, kind.dormant.reachWu, [rec.entity.pos], kind.dormant.reachWu, false);
      paintFire(rec, hazardTargetCandidates(state, rec.entity.pos, kind.dormant.reachWu,
        scratch, flammableFireBody), tick, false);
    }
    if (!fire.count) return;
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (let i = 0; i < fire.count; i++) {
      const point = fire.points[(fire.head + i) % fire.points.length];
      minX = Math.min(minX, point.x); maxX = Math.max(maxX, point.x);
      minZ = Math.min(minZ, point.z); maxZ = Math.max(maxZ, point.z);
    }
    fireCenter.x = (minX + maxX) * 0.5;
    fireCenter.z = (minZ + maxZ) * 0.5;
    const reach = Math.hypot(maxX - minX, maxZ - minZ) * 0.5 + tune.reachWu;
    if (tick % tune.targetCooldownTicks === 0) burnPackInWake(fire, reach, tune.reachWu);
    // Blood refreshes a duration. Waiting for the half-second damage beat
    // lets a fast ship cross the entire trail between two contact checks.
    if (tick % tune.sampleTicks === 0) burnRows(fireCenter, reach, fire.points, tune.reachWu, true);
    const candidates = hazardTargetCandidates(state, fireCenter, reach, scratch, liveFireBody, true);
    let count = 0;
    for (const candidate of candidates) {
      const previous = fire.targetTicks.get(candidate.entity);
      if (previous != null && tick - previous < tune.targetCooldownTicks) continue;
      const reachSq = (tune.reachWu + (candidate.entity.radius || 0)) ** 2;
      for (let i = 0; i < fire.count; i++) {
        const point = fire.points[(fire.head + i) % fire.points.length];
        const dx = candidate.pos.x - point.x, dz = candidate.pos.z - point.z;
        if (dx * dx + dz * dz > reachSq) continue;
        candidates[count++] = candidate;
        break;
      }
    }
    candidates.length = count;
    paintFire(rec, candidates, tick, true);
  }

  function discharge(rec, now, charged) {
    const kind = rec.kind;
    const tune = charged ? kind.charged : kind.dormant;
    const coil = rec.entity;
    const origin = { x: coil.pos.x, z: coil.pos.z };
    const tick = state.tick | 0;
    const span = tune.reachWu + tune.hopRangeWu * tune.hops;
    const segments = arcToPack(origin, tune, charged ? state.playerId : coil.id);
    const packStrikes = segments.length;
    const candidates = hazardTargetCandidates(state, origin, span, scratch);
    if (!candidates.length && !packStrikes) return false;
    const lineage = createLineage({
      spec: chainSpec(kind),
      lineageId: `hazard:${coil.id}:${tick}`,
      createdTick: tick,
      sourceEntityId: coil.id,
    });
    const walk = walkHazardBurst(origin, candidates, lineage, {
      reach: tune.reachWu, strikes: tune.strikes || 1, hops: tune.hops,
      hopRange: tune.hopRangeWu, tick, excludeId: coil.id,
    });
    if (!walk.hits.length && !packStrikes) return false;
    let kernel = null;
    try { kernel = getCombatKernel(ctx); } catch (_) { kernel = null; }
    const attackerId = charged ? state.playerId : coil.id;
    const hits = [];
    let from = origin;
    for (const hit of walk.hits) {
      const body = hit.entity;
      const to = { x: body.pos.x, z: body.pos.z };
      // Every in-ring bolt leaves the coil; the chain continues from the last body it struck.
      if (hit.hop > 0) from = hits.length ? { x: hits[hits.length - 1].x, z: hits[hits.length - 1].z } : origin;
      else from = origin;
      segments.push({ ax: from.x, az: from.z, bx: to.x, bz: to.z, hop: hit.hop });
      const damage = tune.damage * (isHazardBossBody(body) ? kind.bossShare : 1);
      let applied = 0;
      if (kernel && typeof kernel.routeDamage === 'function') {
        const packet = scalarHitToDamagePacket({
          damage, damageType: kind.damageType, pos: to,
          approach: { x: to.x - from.x, z: to.z - from.z },
          statuses: [{ id: 'status_ionized', stacks: 1 }],
          source: { kind: 'hazard_arc', coilId: coil.id, charged },
        });
        const result = kernel.routeDamage({ attackerId, targetId: body.id, packet,
          origin: { kind: 'hazard_arc', id: coil.id } });
        applied = result && Number.isFinite(result.totalApplied) ? result.totalApplied : 0;
      }
      // A jolt, not a launch: the arc's direction of travel, a capped mass.
      const dx = to.x - from.x;
      const dz = to.z - from.z;
      const d = Math.hypot(dx, dz) || 1;
      const mass = Math.min(kind.shoveMassCap, Math.max(1, finite(body.physicsBody && body.physicsBody.mass, finite(body.mass, 20))));
      if (body.alive !== false) {
        queuePhysicsImpulse(body, { x: (dx / d) * tune.shoveWuS * mass, y: 0, z: (dz / d) * tune.shoveWuS * mass },
          { tick, kind: 'hazard_arc_shove', actorId: coil.id, tag: 'hazard_arc_shove' });
      }
      hits.push({ id: body.id, x: to.x, z: to.z, applied, hop: hit.hop });
    }
    serial += 1;
    emit(HAZARD_DISCHARGE_EVENT, {
      serial, coilId: coil.id, kind: kind.id, charged, atSim: now, tick,
      origin, segments, hits, strikes: packStrikes + hits.filter((h) => h.hop === 0).length,
      suppressed: walk.suppressed.length,
    });
    // No audio:cue here: the audio owner subscribes to hazard:arcDischarge itself for the
    // coil's strike voice (fh2-feel-environment-environment-verb-sounds) — one voice, not a
    // borrowed shield crack stacked under a second crack.
    return true;
  }

  /** The hum follows the mode edge (including the 2 s afterglow). Audio stops it by coil id. */
  function setHum(rec, on) {
    if (!rec || !rec.kind || !rec.kind.audio) return;
    const audio = rec.kind.audio;
    emit(HAZARD_HUM_EVENT, {
      coilId: rec.entity.id,
      kind: rec.kind.id,
      on: on === true,
      recipeId: audio.humRecipe,
      gain: audio.humGain,
      position: rec.entity.pos ? { x: rec.entity.pos.x, z: rec.entity.pos.z } : null,
    });
  }

  function maybeHint(now) {
    if (!state.player || state.settings?.gameplay?.tutorialHints === false) return;
    if (!state.player.hints) state.player.hints = {};
    const player = state.entities.get(state.playerId);
    if (!player || !player.pos) return;
    for (const rec of coils) {
      const hint = rec.kind.hint;
      const hintKey = hint?.id === 'swarm:teach:hazard_arc_coil' ? 'hazardArcCoil' : hint?.id;
      if (!liveCoil(rec) || !hint || state.player.hints[hintKey]) continue;
      const dx = rec.entity.pos.x - player.pos.x;
      const dz = rec.entity.pos.z - player.pos.z;
      if (dx * dx + dz * dz > hint.nearWu * hint.nearWu) continue;
      state.player.hints[hintKey] = true;
      emit('swarm:teach', { id: hint.id, mechanic: hint.mechanic, kicker: hint.kicker,
        title: hint.title, line: hint.line, entityId: rec.entity.id, atSim: now });
      return;
    }
  }

  /** The crowd's half of the pull: light ships are no entities, so the battle core moves them, every step. */
  function crowdWells(put) {
    for (const rec of coils) {
      if (rec.kind.effect !== 'pull' || !liveCoil(rec)) continue;
      const charged = rec.mode === 'charged';
      const tune = charged ? rec.kind.charged : rec.kind.dormant;
      const { crowd } = tune;
      put({ x: rec.entity.pos.x, z: rec.entity.pos.z, r: rec.flightReach || tune.reachWu,
        pull: crowd.pull * pullScale(rec), pow: rec.flightReach ? 1 : crowd.pow,
        damp: rec.flightReach ? 0 : crowd.damp, credit: charged });
    }
  }

  function pullScale(rec) {
    return 1 + (rec.load || 0) * rec.kind.gather.pullBonus;
  }

  function pull(rec, charged, dt) {
    // Released wrecks carry a tight well. Slide neighbours in without
    // braking them or dealing damage across empty space. The ball keeps
    // its course and each hull still has to touch it to take the hit.
    const kind = rec.kind;
    const tune = charged ? kind.charged : kind.dormant;
    const core = rec.entity;
    const acceleration = (rec.flightReach ? tune.crowd.pull : tune.acceleration) * pullScale(rec);
    const reach = rec.flightReach || tune.reachWu;
    const crush = charged && !rec.flightReach;
    const candidates = hazardTargetCandidates(state, core.pos, reach, scratch,
      (body) => body.id !== core.id && body.collides !== false && body.physicsBody?.dynamic !== false
        // haul.js owns the loose hulls a towed core can gather, including neutral wreckage.
        && !(rec.latched && body.type === 'wreck' && readHaulStamp(body))
        && ['ship', 'drone', 'asteroid', 'wreck', 'prop', 'payload'].includes(body.type));
    if (crush) strikePack({ pos: core.pos, radius: tune.damageRadius, damage: PULL_MITE_DPS * dt });
    let kernel = null;
    for (const { entity: body } of candidates) {
      const dx = core.pos.x - body.pos.x;
      const dz = core.pos.z - body.pos.z;
      const distance = Math.hypot(dx, dz);
      if (distance < 1e-6) continue;
      const mass = Math.max(1, finite(body.physicsBody?.mass, finite(body.mass, 20)));
      const impulse = rec.flightReach
        ? acceleration * dt * mass * couplingScale(body) * (1 - distance / reach)
        : acceleration * dt * Math.min(kind.shoveMassCap, mass) / Math.sqrt(mass);
      queuePhysicsImpulse(body, { x: dx / distance * impulse, y: 0, z: dz / distance * impulse },
        { tick: state.tick | 0, kind: 'hazard_pull', actorId: core.id, tag: 'hazard_pull' });
      if (crush && distance <= tune.damageRadius && body.hullMax > 0) {
        if (!kernel) kernel = getCombatKernel(ctx);
        const packet = scalarHitToDamagePacket({ damage: body.hullMax * tune.hullSharePerS * dt,
          damageType: kind.damageType, penetration: 1, subsystemShare: 0, pos: body.pos,
          source: { kind: 'hazard_pull', coilId: core.id, charged } });
        kernel.routeDamage({ attackerId: state.playerId, targetId: body.id, packet,
          origin: { kind: 'hazard_pull', id: core.id } });
      }
    }
  }

  /**
   * One tick of a dose field (the Radiation Source). Every hostile inside the reach takes a dose
   * that falls off linearly toward the edge; while the source is carried THE CARRIER takes the same
   * dose — the source trails on the pilot's own line, inside its own field. A plain ordinary damage
   * tick through combat's route (shields and armour apply), credited to the carrier while it is
   * carried and to the source when it stands alone. The tick lands whether or not anybody stands in
   * it, so the field's pulse is a steady heartbeat a pilot can read a range off.
   */
  function dose(rec, now, charged) {
    const kind = rec.kind;
    const tune = charged ? kind.charged : kind.dormant;
    const source = rec.entity;
    const origin = { x: source.pos.x, z: source.pos.z };
    const tick = state.tick | 0;
    const reach = tune.reachWu;
    const reachSq = reach * reach;
    const bodies = hazardTargetCandidates(state, origin, reach, scratch);
    strikePack({ pos: origin, radius: reach, damage: tune.damage * DOSE_MITE_SHARE, edge: tune.edgeShare },
      charged ? state.playerId : source.id);
    let kernel = null;
    const hits = [];
    for (let i = 0; i <= bodies.length; i++) {
      // The carrier is dosed last, after every hostile: fixed order, never a roll.
      const isCarrier = i === bodies.length;
      const body = isCarrier ? (charged ? state.entities.get(state.playerId) : null) : bodies[i].entity;
      if (!body || body.alive === false || !body.pos) continue;
      const dx = body.pos.x - origin.x;
      const dz = body.pos.z - origin.z;
      const d2 = dx * dx + dz * dz;
      if (d2 > reachSq) continue;
      const share = 1 - (1 - tune.edgeShare) * (Math.sqrt(d2) / reach);
      const amount = tune.damage * share * (isHazardBossBody(body) ? kind.bossShare : 1);
      if (!kernel) kernel = getCombatKernel(ctx);
      const packet = scalarHitToDamagePacket({ damage: amount, damageType: kind.damageType, pos: body.pos,
        source: { kind: 'hazard_dose', coilId: source.id, charged } });
      const result = kernel.routeDamage({ attackerId: charged ? state.playerId : source.id, targetId: body.id, packet,
        origin: { kind: 'hazard_dose', id: source.id } });
      hits.push({ id: body.id, x: body.pos.x, z: body.pos.z, dose: amount, carrier: isCarrier,
        applied: result && Number.isFinite(result.totalApplied) ? result.totalApplied : 0 });
    }
    emit(HAZARD_DOSE_EVENT, { coilId: source.id, kind: kind.id, charged, atSim: now, tick, origin,
      reachWu: reach, hits });
  }

  // ---- the bell's bubble -----------------------------------------------------------------------

  /** The mirror the one shield query reads towable bubbles from. This director is its only writer. */
  function bellMirror() {
    let m = state[SHIELD_BELL_MIRROR_KEY];
    if (m && m.schemaVersion === 1) return m;
    m = { schemaVersion: 1, bells: [], blocking: 0 };
    state[SHIELD_BELL_MIRROR_KEY] = m;
    return m;
  }

  /**
   * Stand the bell's bubble: a shield surface in the pylon pair's own shape, so the one query and
   * the one policy answer for it. Its capsule's axis is closed to zero (both endpoints are the
   * bell), which makes the footprint a disc. The pool stands full.
   */
  function openBell(rec) {
    // A kind that carries a bubble must name the one rule this owner runs.
    if (!rec.kind.shield || rec.kind.shield.rule !== 'pylon') return;
    const entity = rec.entity;
    const surface = {
      id: `bell_${entity.id}`, bellId: entity.id, ownerId: state.playerId,
      state: POOL.ACTIVE, energy: 0, capacity: 0, pending: 0, lastHitAt: -1e9, overloadUntil: 0, recoverUntil: 0,
      a: { id: entity.id, life: occupantGenerationOf(entity) }, b: null,
      panel: null, prevPanel: null, moving: false, bounds: null,
      inbox: [],
    };
    surface.b = surface.a;
    rec.shield = surface;
    writeBellPose(rec, rec.kind.dormant.reachWu, true);
    surface.capacity = shieldCapacityForSpan(rec.kind.dormant.reachWu * 2);
    surface.energy = surface.capacity;
    bellMirror().bells.push(surface);
    syncBellBlocking();
  }

  /** Publish the bubble's footprint from the bell's live pose: this tick's, last tick's, and whether it moved. */
  function writeBellPose(rec, reach, first) {
    const surface = rec.shield;
    const x = rec.entity.pos.x;
    const z = rec.entity.pos.z;
    if (first || !surface.panel) {
      surface.panel = makePanel(x, z, x, z, reach);
      surface.prevPanel = makePanel(x, z, x, z, reach);
      surface.moving = false;
    } else {
      const cur = surface.panel;
      writePanel(surface.prevPanel, cur.ax, cur.az, cur.bx, cur.bz, cur.h);
      writePanel(cur, x, z, x, z, reach);
      surface.moving = Math.hypot(cur.ax - surface.prevPanel.ax, cur.az - surface.prevPanel.az) > 1e-6;
    }
    surface.bounds = sweptPanelBounds(surface.prevPanel, surface.panel, 0, surface.bounds);
    surface.a.id = rec.entity.id;
    surface.a.life = occupantGenerationOf(rec.entity);
  }

  /**
   * The bubble for one tick, in the pylon system's own order: pose, the single debit, the pool's
   * clock, then the hull stop. Nothing here is the bell's own arithmetic: the reach is the kind
   * row's, and every number and test is the shared surface law (combat/shieldSurface.js).
   */
  function tickBell(rec, charged, dt, now, live) {
    const surface = rec.shield;
    const entity = rec.entity;
    const reach = (charged ? rec.kind.charged : rec.kind.dormant).reachWu;
    writeBellPose(rec, reach, false);
    // A wide bubble is a thin bubble, as a long wall is a thin wall.
    const capacity = shieldCapacityForSpan(reach * 2);
    if (surface.capacity !== capacity) {
      surface.capacity = capacity;
      if (surface.energy > capacity) surface.energy = capacity;
    }
    surface.ownerId = state.playerId;
    const energyFrac = () => (surface.capacity > 0 ? surface.energy / surface.capacity : 0);
    // 1. The single debit: every contact the attack paths and the hull pass accepted. The receipt is
    //    the pylon's own, so one shield voice and one shield read serve both surfaces.
    const inbox = surface.inbox;
    for (let i = 0; i < inbox.length; i++) {
      const c = inbox[i];
      const spent = debitShieldPool(surface, c.amount, now);
      emit('shieldPylon:contact', { pairId: surface.id, bellId: entity.id, kind: c.kind, amount: spent,
        requested: c.amount, x: c.x, z: c.z, nx: c.nx, nz: c.nz, energyFrac: energyFrac(),
        sourceId: c.sourceId != null ? c.sourceId : null, tick: state.tick });
    }
    inbox.length = 0;
    surface.pending = 0;
    // 2. The pool's clock: strain, overload, recovery, on the pylon's numbers.
    if (surface.state === POOL.ACTIVE || surface.state === POOL.STRAINED) {
      if (surface.energy <= 0) {
        overloadShieldPool(surface, now);
        const centre = { x: entity.pos.x, z: entity.pos.z };
        emit('shieldPylon:overloaded', { pairId: surface.id, ownerId: surface.ownerId, until: surface.overloadUntil,
          tick: state.tick, a: centre, b: centre });
        emit('toast', { text: 'Shield Bell overloaded - its bubble is offline', kind: 'warn', ttl: 2.2 });
      } else {
        regenShieldPool(surface, dt, now);
        const edge = shieldStrainEdge(surface);
        if (edge) {
          surface.state = edge;
          if (edge === POOL.STRAINED) emit('shieldPylon:strained', { pairId: surface.id, energyFrac: energyFrac(), tick: state.tick });
        }
      }
    } else if (surface.state === POOL.OVERLOADED) {
      if (now >= surface.overloadUntil) {
        surface.state = POOL.RECOVERING;
        surface.recoverUntil = now + PYLON_DEF.recoverS;
      }
    } else if (surface.state === POOL.RECOVERING && now >= surface.recoverUntil) {
      recoverShieldPool(surface, now);
      emit('shieldPylon:recovered', { pairId: surface.id, energyFrac: PYLON_DEF.recoverEnergyFrac, tick: state.tick });
    }
    // 3. Hulls and loose debris: the pylon's hull stop, on the bubble's own footprint.
    if (!live) return;
    for (const e of queryTypes(state, BELL_BODIES, bodyScratch)) {
      if (!e.pos || !e.vel || e === entity) continue;
      const cls = classifyBody(e);
      if (cls === 'exempt') continue;
      if (cls === 'debris' && !isDynamicPhysicsBodyEntity(e)) continue;
      const contact = surfaceBodyContact(state, surface, e, cls, finite(e.radius), dt);
      if (!contact) continue;
      inbox.push({ pairId: surface.id, ...contact, tick: state.tick | 0, bodyId: e.id });
      surface.pending += contact.amount;
    }
  }

  /** The bell is gone (released, retired, loaded over): its bubble leaves the one query's list. */
  function closeBell(rec) {
    const surface = rec.shield;
    if (!surface) return;
    rec.shield = null;
    const m = state[SHIELD_BELL_MIRROR_KEY];
    const i = m ? m.bells.indexOf(surface) : -1;
    if (i >= 0) m.bells.splice(i, 1);
    syncBellBlocking();
  }

  /** How many bubbles can block right now: the one query's early-out for the whole family. */
  function syncBellBlocking() {
    const m = state[SHIELD_BELL_MIRROR_KEY];
    if (!m) return;
    let blocking = 0;
    for (let i = 0; i < m.bells.length; i++) {
      const pool = m.bells[i].state;
      if (pool === POOL.ACTIVE || pool === POOL.STRAINED) blocking++;
    }
    m.blocking = blocking;
  }

  return {
    init() {
      unsubs = [];
      // The bubble asks the pylon's relation rule, and that rule reads the engine's own hostility
      // oracle. Wherever totems run the bell needs it (the shieldPylons system registers the same
      // function for its own pairs).
      setPylonHostilityOracle(isHostileForAI);
      if (ctx?.helpers) (ctx.helpers.lightAreas ||= new Map()).set('hazardTotems', crowdWells);
      if (bus && typeof bus.on === 'function') {
        // Installation precedes run.wave advancing. Use the round being built, including round one.
        unsubs.push(bus.on('survivalArena:installed', onInstalled));
        unsubs.push(bus.on('massline:throw', onThrow));
        unsubs.push(bus.on('adventureArenaSite:entered', onSiteEntered));
        unsubs.push(bus.on('sector:exit', () => { if (hall?.siteId) release(); }));
        unsubs.push(bus.on('save:loaded', () => {
          combos.clear();
          if (hall?.siteId) { for (const rec of coils) closeBell(rec); coils = []; hall = null; }
          const activeId = state.world?.adventureArenaSites?.activeSiteId;
          const site = ADVENTURE_ARENA_WORLD_SITES.find((row) => row.sectorId === state.world?.currentSectorId
            && HAZARD_SPOTS_BY_SITE[row.siteId]
            && (row.arenaId === activeId || HAZARD_SPOTS_BY_SITE[row.siteId].some((spot) =>
              state.entityList.some((body) => body?.alive !== false && body?.data?.hazardTotemSpot === spot.id))));
          if (site) onSiteEntered({ siteId: site.siteId });
        }));
      }
    },

    update(dt, st) {
      if (!coils.length) return;
      const s = st || state;
      if (s !== state) return;
      if (hall?.siteId ? state.world?.currentSectorId !== hall.sectorId : activePlace(state) !== hall) { release(); return; }
      const now = simTimeOf(state);
      const live = fightLive();
      for (const rec of coils) {
        if (!liveCoil(rec)) { clearFireWake(rec); closeBell(rec); continue; }
        if (rec.fire) { updateFire(rec, now, live); continue; }
        const kind = rec.kind;
        const latched = heldByPilot(rec.entity.id);
        if (latched) rec.hotUntil = now + kind.hotS;
        const loadout = kind.effect === 'pull' && haulCarriedBy(state, rec.entity.id, occupantGenerationOf(rec.entity));
        const load = loadout ? gravityLoad(loadout) : 0;
        // The inner gathering field leaves with the wrecks. A catch restores
        // the full towing field, a burst lets go of the stored load.
        const flightReach = loadout && loadout === state.haulFlying
          ? Math.max(loadout.shape.reach, kind.gather.reachWu) : 0;
        const charged = latched || now < rec.hotUntil || flightReach > 0;
        const mode = charged ? 'charged' : 'dormant';
        const modeChanged = mode !== rec.mode || latched !== rec.latched;
        if (modeChanged || load !== (rec.load || 0) || flightReach !== (rec.flightReach || 0)) {
          // Latching pulls the next discharge in: the Line closing on the coil is the moment.
          if (mode === 'charged' && rec.mode !== 'charged') rec.nextAt = Math.min(rec.nextAt, now + 0.15);
          rec.mode = mode;
          rec.latched = latched;
          rec.load = load;
          rec.flightReach = flightReach;
          if (modeChanged) setHum(rec, charged);
          emit(HAZARD_MODE_EVENT, { coilId: rec.entity.id, kind: kind.id, mode, latched,
            ...(kind.effect === 'pull' && { load, inFlight: !!flightReach }),
            reachWu: flightReach || (charged ? kind.charged.reachWu : kind.dormant.reachWu), atSim: now });
        }
        if (kind.effect === 'shield_bubble') {
          const owner = state.entities.get(state.playerId);
          if (!owner || owner.alive === false) closeBell(rec);
          else if (!rec.shield) openBell(rec);
        }
        if (rec.shield) tickBell(rec, charged, dt, now, live);
        if (kind.effect === 'hot_bubble') {
          rec.entity.data.hazardReach = charged ? kind.charged.reachWu : kind.dormant.reachWu;
          continue;
        }
        if (!live) continue;
        if (kind.effect === 'pull') { pull(rec, charged, dt); continue; }
        if (now < rec.nextAt) continue;
        const tune = charged ? kind.charged : kind.dormant;
        if (kind.effect === 'dose') {
          dose(rec, now, charged);
          rec.nextAt = now + tune.periodS;
          continue;
        }
        rec.nextAt = discharge(rec, now, charged) ? now + tune.periodS : now + kind.idleRecheckS;
      }
      syncBellBlocking();
      if (live) updateCombos(now);
      if (live) maybeHint(now);
    },

    // The totem's solid body belongs in the light-ship contact pass as well as its field.
    // A room prop also carrying a power (the Cryo heat core) is already there.
    appendProps(out) {
      for (const rec of coils) {
        if (liveCoil(rec) && rec.entity.type === 'prop' && !out.includes(rec.entity)) out.push(rec.entity);
      }
    },

    destroy() {
      if (ctx?.helpers?.lightAreas?.get('hazardTotems') === crowdWells) ctx.helpers.lightAreas.delete('hazardTotems');
      for (const off of unsubs) if (typeof off === 'function') off();
      unsubs = [];
      for (const rec of coils) if (rec.mode === 'charged') setHum(rec, false);
      for (const rec of coils) { clearFireWake(rec); closeBell(rec); }
      coils = [];
      combos.clear();
      hall = null;
    },

    diagnostics() {
      return {
        serial,
        combos: Array.from(combos.values(), (combo) => combo.row.name),
        coils: coils.map((rec) => ({
          id: rec.entity && rec.entity.id,
          spot: rec.spotId,
          kind: rec.kind && rec.kind.id,
          alive: liveCoil(rec),
          mode: rec.mode,
          latched: rec.latched,
          pos: rec.entity && rec.entity.pos ? { x: rec.entity.pos.x, z: rec.entity.pos.z } : null,
        })),
      };
    },
  };
}
