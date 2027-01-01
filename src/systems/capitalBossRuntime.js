// LAST_ARGUMENT_INTEGRATION_V1
import { withLastArgument, observeLastArgument, isLastArgumentFight } from './lastArgument.js';
// Production construction of the capital boss encounter system (packet 09: Three Capitals).
//
// `createCapitalBossEncounters` requires two explicitly injected ports and refuses to run without
// them. This module is the production wiring: the owner is declared once in src/sim/schedule.js
// and bound into the generated Node production-fidelity table (src/runtime/nodeSystemFactoryTable.js)
// and presentation registry (src/runtime/presentationRegistry.js), so every client drives the identical executable scores.
//
// Ownership rules preserved here:
//   - observe() reads the LIVE capability view (helpers.getCombatCapabilities) — never a cached
//     copy — and decides lifecycle activity with an explicit Boolean, including the 620/900 WU
//     engage/suspend hysteresis (capitalBossInRange) and the docked/unloaded/sector gates.
//   - spawnWing() runs inside the mission owner: the wing ledger lives in mission params, specs go
//     through makeEnemySpawnSpec, and every member is spawned (and stamped) through the missions
//     system's ONE owned-spawn boundary, so budget, placement safety and target registration
//     cannot be forgotten by a caller.
//   - No transform, hull, wallet, subsystem or AI-intent write happens here; the score writes its
//     own GameState orders and the tactical owner stays the sole AI-intent writer.
import {
  createCapitalBossEncounters,
  observeCapitalBody,
  capitalBossInRange,
} from './capitalBossEncounters.js';
import { spawnCapitalBossWing } from '../missions/capitalBossSpawn.js';
import { combatEventPosition } from '../combat/combatEventPosition.js';
import { requireCapitalBossEncounter, capitalBossEncounter } from '../data/encounters/capital-boss.js';
import { balanceFracture, fractureVector, inheritFractureCredit, livePiecesFit, reserveFracture } from './hullFracture.js';
import { activeFoundryHall } from './foundryHallRuntime.js';
import { foundryHallEnclosed } from '../data/foundryHall.js';
import { makeEnemySpawnSpec } from './combat.js';
import { SECTOR_BY_ID } from '../data/sectors.js';
import { swarmLevel } from '../data/swarmMode.js';
import { WAVE_30_SYSTEM_EVENT } from '../data/survivalActs.js';
import { SURVIVAL_COHORT_TAG, levelForWave } from './waveMaterialization.js';
import { GAUNTLET_REGENT_FIGHT_ID, SURVIVAL_WAVE_OWNER_PREFIX } from './survivalWave.js';
import { swarmPilotHasActed, swarmPlacementIsClear, findSwarmLocalSeat } from './swarmSafety.js';
import { queryPlacementObstacles } from './spawnClearance.js';
import { SWARM_MAW_OFFCUT, SWARM_MAW_OFFCUT_KEEP_KEY, SWARM_MAW_OFFCUT_TAG } from '../data/swarmMawOffcut.js';
import { initBossArmorPlates, accumulateBossPlateTear } from '../combat/bossArmorPlates.js';
import { isSwarmIronMawFight } from '../combat/capitalBossGeometry.js';

/**
 * FB-024 — swarm champion fights carry the `swarm:` prefix on their fight id; the record
 * says so with mode 'swarm'. They bind the SAME injected ports, but there is no mission row: the run owns the ledger and the spawn, and
 * "active" means a live survival run with both roles still on the field.
 */
// A Swarm fight is record.mode === 'swarm'; the round is record.wave (never read off the id).
const waveOfFight = (record) => (record && record.wave > 0 ? record.wave : 1);

function survivalRunLive(state) {
  const run = state && state.run;
  return !!(run && run.kind === 'survival' && run.phase === 'active');
}

function missionById(state, fightId) {
  const active = state && state.missions && state.missions.active;
  if (!Array.isArray(active) || fightId == null) return null;
  return active.find((m) => m && String(m.id) === String(fightId)) || null;
}

function previousPositionOf(state, entityId) {
  const entity = state && state.entities && typeof state.entities.get === 'function'
    ? state.entities.get(entityId)
    : null;
  const prev = entity && entity.prevPos;
  return prev && Number.isFinite(prev.x) && Number.isFinite(prev.z)
    ? prev // observeCapitalBody takes the snapshot, including vertical motion.
    : null;
}

/** Sector level for spawned actors, same formula the mission spawner uses. */
function sectorLevelForMission(state, mission) {
  const sector = mission && SECTOR_BY_ID.get(mission.destSectorId);
  const [lvLo, lvHi] = sector ? (sector.enemyLevel || [2, 4]) : [2, 4];
  return Math.round((lvLo + lvHi) / 2);
}

/**
 * S14 — a fallen swarm capital pays its mass forward: four to six big chunks spawned where the
 * hull died, every one an ordinary tetherable throw-mass that outlives the round. The run's
 * rng deals the count and the scatter; a record-stamped ledger keeps a restore or a second
 * start from minting a second field.
 * PRI-11c — seat the whole balanced group inside the arena's bounded search
 * band. No room for the group leaves a single wreck. The Maw's first loose piece
 * is its jaw. With little room the spare plates stay on the two halves.
 * The arena keeps the jaw on the floor through the following round.
 */
const SWARM_BOSS_CHUNKS = Object.freeze({
  min: 4, max: 6,
  radius: [14, 18],
  mass: [90, 140],
  hull: 320,
  scatterMin: 44, scatterMax: 54, reach: 224,
});

function planSwarmBossChunks(state, record, boss, count) {
  const rng = typeof state.rng === 'function' ? state.rng : null;
  const roll = (lo, hi) => lo + (rng ? rng() : 0.5) * (hi - lo);
  const bossName = (boss.data && ((boss.data.boss && boss.data.boss.name) || boss.data.scanLabel || boss.data.name)) || 'capital hulk';
  const name = String(bossName).replace(/\s+/g, ' ').toUpperCase();
  const label = `${name} CHUNK`;
  const vel = boss.vel && Number.isFinite(boss.vel.x) ? boss.vel : { x: 0, z: 0 };
  const maw = isSwarmIronMawFight(record);
  const pilot = maw && state.entities.get(state.playerId);
  const px = pilot?.pos?.x - boss.pos.x, pz = pilot?.pos?.z - boss.pos.z;
  const offer = pilot?.alive && Math.hypot(px, pz) > 0;
  let turn = 0;
  const specs = [];
  for (let i = 0; i < count; i++) {
    // Keep a gap for each end of the keel, even on an odd scatter.
    const front = Math.ceil(count / 2);
    const arc = i < front ? front : count - front;
    const slot = i < front ? i : i - front;
    const bearing = (boss.rot || 0) + (i < front ? 0 : Math.PI)
      + ((slot + roll(0.44, 0.56)) / arc - 0.5) * Math.PI;
    const dist = roll(SWARM_BOSS_CHUNKS.scatterMin, SWARM_BOSS_CHUNKS.scatterMax);
    const kick = roll(4, 14);
    // Rotate the scatter together. Keep the same draws and gaps even if the
    // jaw has to take a different seat in a crowded room.
    if (i === 0 && offer) turn = Math.atan2(pz, px) - bearing;
    const angle = bearing + turn;
    const spec = {
      type: 'wreck',
      team: 2,
      pos: { x: boss.pos.x + Math.cos(angle) * dist, z: boss.pos.z + Math.sin(angle) * dist },
      vel: { x: vel.x + Math.cos(angle) * kick, z: vel.z + Math.sin(angle) * kick },
      radius: roll(SWARM_BOSS_CHUNKS.radius[0], SWARM_BOSS_CHUNKS.radius[1]),
      mass: roll(SWARM_BOSS_CHUNKS.mass[0], SWARM_BOSS_CHUNKS.mass[1]),
      hull: SWARM_BOSS_CHUNKS.hull,
      hullMax: SWARM_BOSS_CHUNKS.hull,
      collides: true,
      data: {
        tetherable: true,
        masslineTetherable: true,
        physicalRole: 'throw_mass',
        swarmBossChunk: true,
        scanLabel: label,
        capitalBossActorKey: `${record.fightId}/boss_chunk/${i}`,
        capitalBossEncounterId: record.encounterId,
      },
      flags: { persistent: true },
    };
    if (maw && i === 0) {
      // The authored native mass is required: the wreck material would otherwise re-derive
      // a far heavier body from the small radius, and the offcut would stop being throwable.
      spec.radius = SWARM_MAW_OFFCUT.radius;
      spec.mass = SWARM_MAW_OFFCUT.mass;
      spec.physicsBody = { mass: SWARM_MAW_OFFCUT.mass, radius: SWARM_MAW_OFFCUT.radius, dynamic: true };
      spec.data.scanLabel = SWARM_MAW_OFFCUT.label;
      spec.data.fractureVisual = { partId: SWARM_MAW_OFFCUT.partId, label: SWARM_MAW_OFFCUT.label };
      spec.data[SWARM_MAW_OFFCUT_TAG] = true;
      const fightWave = waveOfFight(record);
      if (Number.isInteger(fightWave)) {
        spec.data[SWARM_MAW_OFFCUT_KEEP_KEY] = fightWave + SWARM_MAW_OFFCUT.keepRoundsAfter;
      }
    }
    specs.push(spec);
  }
  return specs;
}

/**
 * D1 death seams — a non-Maw capital whose encounter authors `swarmDeath.pieces` breaks into
 * those named pieces instead of the radial scatter: one ordinary tetherable boss chunk per
 * piece, at its anchor (fractions of the boss radius, +x toward the nose, turned by the boss's
 * rot), kicked outward along the anchor bearing, spinning as authored. Masses are weights;
 * fractureSwarmBoss rescales them onto the boss's mass exactly as it does chunks. At most eight.
 */
function swarmDeathPieces(record) {
  if (!record || isSwarmIronMawFight(record)) return null;
  const pieces = capitalBossEncounter(record.encounterId)?.swarmDeath?.pieces;
  if (!Array.isArray(pieces) || !pieces.length) return null;
  const valid = pieces.filter((p) => p && p.anchor
    && Number.isFinite(p.anchor.x) && Number.isFinite(p.anchor.z)
    && Number.isFinite(p.mass) && p.mass > 0
    && Number.isFinite(p.radius) && p.radius > 0).slice(0, 8);
  return valid.length ? valid : null;
}

function planSwarmBossSeams(record, boss, pieces) {
  const bossName = (boss.data && ((boss.data.boss && boss.data.boss.name) || boss.data.scanLabel || boss.data.name)) || 'capital hulk';
  const name = String(bossName).replace(/\s+/g, ' ').toUpperCase();
  const rot = Number(boss.rot) || 0;
  const cos = Math.cos(rot), sin = Math.sin(rot);
  const vel = boss.vel && Number.isFinite(boss.vel.x) ? boss.vel : { x: 0, z: 0 };
  const radius = Number(boss.radius) || 0;
  return pieces.map((piece, i) => {
    const ax = piece.anchor.x * radius, az = piece.anchor.z * radius;
    const anchorLen = Math.hypot(piece.anchor.x, piece.anchor.z);
    const dirX = anchorLen > 0 ? piece.anchor.x / anchorLen : 1;
    const dirZ = anchorLen > 0 ? piece.anchor.z / anchorLen : 0;
    const kick = Number.isFinite(piece.kick) ? piece.kick : 0;
    const label = piece.label
      ? `${name} ${String(piece.label).replace(/\s+/g, ' ').trim().toUpperCase()}`
      : `${name} CHUNK`;
    return {
      type: 'wreck',
      team: 2,
      pos: { x: boss.pos.x + ax * cos - az * sin, z: boss.pos.z + ax * sin + az * cos },
      vel: { x: vel.x + (dirX * cos - dirZ * sin) * kick, z: vel.z + (dirX * sin + dirZ * cos) * kick },
      rot,
      angVel: Number.isFinite(piece.spin) ? piece.spin : 0,
      radius: piece.radius,
      mass: piece.mass,
      hull: SWARM_BOSS_CHUNKS.hull,
      hullMax: SWARM_BOSS_CHUNKS.hull,
      collides: true,
      data: {
        tetherable: true,
        masslineTetherable: true,
        physicalRole: 'throw_mass',
        swarmBossChunk: true,
        scanLabel: label,
        ...(piece.id ? { swarmSeamPieceId: String(piece.id) } : {}),
        capitalBossActorKey: `${record.fightId}/boss_chunk/${i}`,
        capitalBossEncounterId: record.encounterId,
      },
      flags: { persistent: true },
    };
  });
}

/**
 * CX-113 — the Iron Maw's own death. The hull splits along the keel into two heavy halves that
 * are real terrain through round six; sixty scrap pieces fountain from the firebox and are
 * drawn in to the pilot. The aftermath owner (not a new system) places every body.
 */
function planMawHalves(record, boss) {
  const death = requireCapitalBossEncounter(record.encounterId).swarmMouth.death;
  const rot = Number(boss.rot) || 0;
  const cos = Math.cos(rot);
  const sin = Math.sin(rot);
  const px = -sin;
  const pz = cos;
  const vel = boss.vel && Number.isFinite(boss.vel.x) ? boss.vel : { x: 0, z: 0 };
  const halves = [];
  for (const side of [-1, 1]) {
    halves.push({
      type: 'wreck', team: 2,
      pos: { x: boss.pos.x + px * death.halfSeparation * side,
        z: boss.pos.z + pz * death.halfSeparation * side },
      vel: { x: vel.x + px * 12 * side, z: vel.z + pz * 12 * side },
      rot, angVel: 0.35 * side,
      radius: death.halfRadius, mass: death.halfMass,
      hull: death.halfHull, hullMax: death.halfHull, collides: true,
      physicsBody: { radius: death.halfRadius, mass: death.halfMass, dynamic: true },
      data: {
        kind: 'wreck', label: 'Iron Maw half', scanLabel: 'Iron Maw half',
        name: 'Iron Maw half', masslineTetherable: true, tetherable: true,
        physicalRole: 'throw_mass', swarmBossChunk: false, mawHalf: true,
        // The arena's keep-through-round-six tag is the one authored lifetime promise; a half
        // is the same kind of kept wreck as the offcut, just much heavier.
        [SWARM_MAW_OFFCUT_TAG]: true,
        capitalBossEncounterId: record.encounterId,
        identityKey: `maw_half:${record.fightId}/${side < 0 ? 'port' : 'starboard'}`,
      },
      flags: { persistent: true },
    });
  }
  return halves;
}

// A hall wall or machine is a slab, not the circle round it. As a disc one wall panel
// claimed 160 WU of floor, so a champion that died near where it came in left nothing at
// all. Slabs are measured as their own box, the one steering already reads.
function seatIsOffSlabs(hall, slabs, pos, radius, gap) {
  if (!hall) return true;
  if (!foundryHallEnclosed(hall, pos.x, pos.z, radius)) return false;
  const reach = (radius + gap) ** 2;
  return slabs.every((slab) => {
    const box = slab.data.foundryHallBox;
    const dx = Math.max(0, Math.abs(pos.x - slab.pos.x) - box.hx);
    const dz = Math.max(0, Math.abs(pos.z - slab.pos.z) - box.hz);
    return dx * dx + dz * dz >= reach;
  });
}

// Flat against a wall no balanced break fits round the hull's own middle, so it is tried
// again a hull's width out into the room, straight off the nearest slab.
function roomwardOf(boss, slabs) {
  let away = null, nearest = Infinity;
  for (const slab of slabs) {
    const box = slab.data.foundryHallBox;
    const dx = boss.pos.x - Math.max(slab.pos.x - box.hx, Math.min(boss.pos.x, slab.pos.x + box.hx));
    const dz = boss.pos.z - Math.max(slab.pos.z - box.hz, Math.min(boss.pos.z, slab.pos.z + box.hz));
    const gap = Math.hypot(dx, dz);
    if (gap > 0 && gap < nearest) { nearest = gap; away = { x: dx / gap, z: dz / gap }; }
  }
  if (!away) return null;
  const out = boss.radius * 1.5;
  return { x: boss.pos.x + away.x * out, z: boss.pos.z + away.z * out };
}

const LIGHT_LITTER_T = 13;
/** A loose body a falling half just pushes out of its way. Never a ship, a drone or a fixed piece. */
function isLightLitter(e) {
  const mass = e.physicsBody?.mass || e.mass;
  return e.type !== 'ship' && e.type !== 'drone' && e.type !== 'station'
    && mass > 0 && mass <= LIGHT_LITTER_T && e.physicsBody?.dynamic !== false;
}

// Search in the completed group's frame. Spread the whole pattern outward
// and rotate the loose scatter first. Keep the keel square to the hull when it fits.
// Test after balancing so no later recoil or translation invalidates a seat.
function seatSwarmBreak(state, boss, specs, keelCount) {
  const hall = activeFoundryHall(state);
  const slabs = [];
  const field = { entityList: queryPlacementObstacles(state, [], 'map',
    () => state.entities.values()).filter((e) => {
    if (e === boss) return false;
    // Chips, cans and scraps fly aside. Floating litter must never cost the player the split.
    if (isLightLitter(e)) return false;
    const box = hall && e.data?.foundryHallBox;
    // A breached or parted slab stays with the rest, where the placement test ignores it.
    if (!(box && box.hx > 0 && box.hz > 0) || e.alive === false || e.collides === false) return true;
    slabs.push(e);
    return false;
  }) };
  const initial = specs.map(p => ({
    x: p.pos.x - boss.pos.x, z: p.pos.z - boss.pos.z,
    vx: p.vel.x - (boss.vel?.x || 0), vz: p.vel.z - (boss.vel?.z || 0), spin: p.angVel,
  }));
  const seated = [];
  function fits() {
    seated.length = 0;
    for (const p of specs) {
      if (Math.hypot(p.pos.x - boss.pos.x, p.pos.z - boss.pos.z) > SWARM_BOSS_CHUNKS.reach
          || !swarmPlacementIsClear(field, p.pos, p.radius,
            { velocity: p.vel, clearance: 4, reserved: seated })
          || !seatIsOffSlabs(hall, slabs, p.pos, p.radius, 4)) break;
      seated.push(p);
    }
    return seated.length === specs.length;
  }
  const jaw = keelCount && specs[keelCount];
  const pilot = jaw && state.entities.get(state.playerId);
  // Try the death site first, then a hull's width off the wall.
  const room = hall && roomwardOf(boss, slabs);
  const aside = room && { pos: combatEventPosition(room, boss.pos.y), vel: boss.vel, angVel: boss.angVel,
    physicsBody: boss.physicsBody, radius: boss.radius };
  const locations = aside ? 2 : 1;
  const aligned = 13 * locations;
  // A pilot or a bank can block the same half at every distance. Only
  // after trying the original keel at both sites, fan the split around
  // the centre, keeping port and starboard on their own sides.
  for (let attempt = 0; attempt < (keelCount ? 2 * aligned : aligned); attempt++) {
    const source = attempt % aligned < 13 ? boss : aside;
    const step = attempt % 13;
    const angle = step * 2.399963229728653;
    const scale = 1 + step / 4;
    const turning = attempt >= aligned;
    // Start across the blocked line, alternating sides in twelve-degree steps.
    const keel = turning ? (step % 2 ? -1 : 1) * (7 - Math.floor(step / 2)) * Math.PI / 15 : 0;
    seated.length = 0;
    for (let i = 0; i < specs.length; i++) {
      const p = specs[i], start = initial[i];
      // Give the jaw first choice on the pilot's side. The outer tries still
      // let it turn with the plates when that side is blocked.
      const loose = p === jaw && step < 5 && !turning ? 0 : angle;
      const c = i < keelCount ? Math.cos(keel) : Math.cos(loose);
      const s = i < keelCount ? Math.sin(keel) : Math.sin(loose);
      p.pos.x = source.pos.x + scale * (c * start.x - s * start.z);
      p.pos.z = source.pos.z + scale * (s * start.x + c * start.z);
      p.vel.x = (boss.vel?.x || 0) + c * start.vx - s * start.vz;
      p.vel.z = (boss.vel?.z || 0) + s * start.vx + c * start.vz;
      p.angVel = start.spin;
      const options = { velocity: p.vel, clearance: 12, reserved: seated };
      if (i < keelCount) {
        if (!swarmPlacementIsClear(field, p.pos, p.radius, { ...options, clearance: 6 })
          || !seatIsOffSlabs(hall, slabs, p.pos, p.radius, 6)) break;
      } else {
        const seat = findSwarmLocalSeat(field, p.pos, p.radius, { ...options, reach: 90,
          inside: (pos) => seatIsOffSlabs(hall, slabs, pos, p.radius, options.clearance) });
        if (!seat) break;
        p.pos = seat;
      }
      seated.push(p);
    }
    if (seated.length !== specs.length) continue;
    // Give the jaw a single shove out of the wreck. Resolve the recoil in
    // the same break and check the resulting flight before admitting it.
    // A pilot already close enough to catch it gets the slow piece.
    if (pilot?.alive && pilot.pos) {
      const dx = pilot.pos.x - jaw.pos.x, dz = pilot.pos.z - jaw.pos.z;
      const distance = Math.hypot(dx, dz);
      if (distance > SWARM_MAW_OFFCUT.speed + jaw.radius + (pilot.radius || 0)
          && (jaw.pos.x - source.pos.x) * dx + (jaw.pos.z - source.pos.z) * dz > 0) {
        jaw.vel.x += dx / distance * SWARM_MAW_OFFCUT.speed;
        jaw.vel.z += dz / distance * SWARM_MAW_OFFCUT.speed;
      }
    }
    balanceFracture(source, specs);
    if (fits()) {
      // The two equal halves separate at 140 WU/s. Their initial outward
      // motion is 12 each. Add the remaining 58 as an opposing pair along
      // their line of centres. A common recoil from the jaw or a spinning
      // deck must not turn that kick into extra drift or torque.
      if (keelCount) {
        const [port, starboard] = specs;
        const dx = starboard.pos.x - port.pos.x, dz = starboard.pos.z - port.pos.z;
        const kick = 58 / Math.hypot(dx, dz);
        port.vel.x -= dx * kick;
        port.vel.z -= dz * kick;
        starboard.vel.x += dx * kick;
        starboard.vel.z += dz * kick;
      }
      return true;
    }
  }

  // A crowded corner can have room for the three pieces, but no open
  // firing line for a flying jaw. Let the hull open around a slow jaw.
  // Try the death site first, then two rings within the same offset as
  // the wall escape above. No new draws, extra bodies or smaller colliders.
  if (keelCount !== 2 || specs.length !== 3) return false;
  const source = { pos: { ...boss.pos }, vel: boss.vel, angVel: boss.angVel,
    physicsBody: boss.physicsBody, radius: boss.radius };
  const closeGap = specs[0].radius + jaw.radius + 6;
  // Try the hull's own bearing, then the hall's lanes even if the Maw
  // died askew. Keep the halves on their respective sides of the keel.
  const heading = boss.rot || 0;
  const bearings = [heading, 0, Math.PI / 2, Math.PI / 4, -Math.PI / 4];
  const wideBearings = bearings.concat([1, 3, 5, 7].map(i => i * Math.PI / 8));
  // A belt of little rocks can block both departing halves while the jaw
  // still fits at the kill. Try a wider split with the original slow drift
  // after exhausting the fast kick. Keep the jaw close to the impact.
  for (const gap of [closeGap, closeGap + specs[0].radius, closeGap + 2 * specs[0].radius]) {
    const fast = gap === closeGap;
    const speed = fast ? 70 : 12;
    for (let site = 0; site <= 16; site++) {
      const bearing = (site - 1) * Math.PI / 4;
      const shift = Math.ceil(site / 8) * boss.radius * (fast ? 0.75 : 0.375);
      source.pos.x = boss.pos.x + shift * Math.cos(bearing);
      source.pos.z = boss.pos.z + shift * Math.sin(bearing);
      // The two halves have equal mass, so rotating them cannot move
      // the central jaw out of an overlap. Skip that whole fan of poses.
      if (!seatIsOffSlabs(hall, slabs, source.pos, jaw.radius, 4)
          || !swarmPlacementIsClear(field, source.pos, jaw.radius, { horizon: 0, clearance: 4 })) continue;
      for (const angle of fast ? bearings : wideBearings) {
        const sign = Math.cos(angle - heading) < 0 ? -1 : 1;
        const x = -sign * Math.sin(angle), z = sign * Math.cos(angle);
        for (let i = 0; i < specs.length; i++) {
          const p = specs[i], side = i === 2 ? 0 : i === 0 ? -1 : 1;
          p.pos.x = source.pos.x + side * gap * x;
          p.pos.z = source.pos.z + side * gap * z;
          p.vel.x = (boss.vel?.x || 0) + side * speed * x;
          p.vel.z = (boss.vel?.z || 0) + side * speed * z;
          p.angVel = initial[i].spin;
        }
        balanceFracture(source, specs);
        if (fits()) return true;
      }
    }
  }
  return false;
}

// The two halves and all throw-mass share one admission. Only the offcut
// has a fixed handling mass. Treat the authored heavier masses as weights
// so a capital that has shed armour cannot mint that mass a second time.
function fractureSwarmBoss(ctx, record, boss) {
  // Only the kill event carries the reason. The fight still saves the two ID lists.
  const empty = reason => ({ halves: [], chunks: [], reason });
  if (!boss?.pos) return empty('missing pose');
  const halves = isSwarmIronMawFight(record) ? planMawHalves(record, boss) : [];
  let seams = halves.length ? null : swarmDeathPieces(record);
  // A floor already crowded with wreckage drops the last pieces (the chains), not the break.
  while (seams && seams.length > 2 && !livePiecesFit(ctx.state, seams.length)) seams = seams.slice(0, -1);
  const { min, max } = SWARM_BOSS_CHUNKS;
  const count = seams ? seams.length
    : min + Math.floor((ctx.state.rng?.() ?? 0.5) * (max - min + 1));
  const mass = boss.physicsBody?.mass || boss.mass;
  const canKeepJaw = halves.length === 2 && mass > SWARM_MAW_OFFCUT.mass;
  let admission = reserveFracture(ctx.state, halves.length + count, { removals: 1, bossBreakId: boss.id });
  // Both halves and the jaw form one complete break. Keep the remaining
  // plating on the halves if the native step cannot mint the full scatter.
  const compact = !admission && canKeepJaw;
  if (compact) admission = reserveFracture(ctx.state, 3, { removals: 1, bossBreakId: boss.id });
  if (!admission) return empty(livePiecesFit(ctx.state, compact ? 3 : halves.length + count)
    ? 'step budget' : 'live piece limit');
  const chunks = seams ? planSwarmBossSeams(record, boss, seams)
    : planSwarmBossChunks(ctx.state, record, boss, compact ? 1 : count);
  let specs = halves.concat(chunks);
  const fixed = canKeepJaw ? chunks[0] : null;
  const weight = specs.reduce((sum, p) => sum + (p === fixed ? 0 : p.mass), 0);
  const scale = (mass - (fixed?.mass || 0)) / weight;
  for (const p of specs) if (p !== fixed) p.mass *= scale;
  // A seam left without a body takes its inertia from the wreck density during the seat
  // search, and a slab would then turn like something nearly three times its weight.
  if (seams) {
    for (const p of chunks) {
      p.physicsBody = { mass: p.mass, radius: p.radius, inertiaY: 0.5 * p.mass * p.radius ** 2, dynamic: true };
    }
  }
  // Seating changes pose, recoil and inertia in place. Keep the jaw's
  // original launch for one tighter attempt without drawing another scatter.
  const jaw = canKeepJaw && !compact && { ...fixed, pos: { ...fixed.pos }, vel: { ...fixed.vel },
    physicsBody: { ...fixed.physicsBody } };
  if (!seatSwarmBreak(ctx.state, boss, specs, halves.length)) {
    admission.cancel();
    if (!jaw) return empty('no clear space');
    admission = reserveFracture(ctx.state, 3, { removals: 1, bossBreakId: boss.id });
    if (!admission) return empty('retry budget');
    specs = planMawHalves(record, boss);
    for (const half of specs) half.mass = (mass - jaw.mass) / 2;
    specs.push(jaw);
    if (!seatSwarmBreak(ctx.state, boss, specs, halves.length)) {
      admission.cancel();
      return empty('no clear space');
    }
  }
  const pieces = admission.commit(ctx.helpers, specs, group => {
    inheritFractureCredit(ctx.state, boss, group);
    if (halves.length) {
      ctx.registry?.get?.('tetherGameplay')?.carryBreakSockets(boss, face => group[face.z < 0 ? 0 : 1]);
    } else {
      // The pilot's Rope goes to a slab. A chain whips away and would leave the line's end
      // hanging where the middle of the hull was.
      const widest = Math.max(...group.map((p) => p.radius));
      ctx.registry?.get?.('tetherGameplay')?.carryRadialSockets(boss,
        seams ? group.filter((p) => p.radius >= widest / 2) : group);
    }
    boss.alive = false;
  });
  if (!pieces) return empty('group rejected');
  const ids = pieces.map(p => p.id);
  return { halves: ids.slice(0, halves.length), chunks: ids.slice(halves.length) };
}

// Scrap is collectible loot and never spends native fracture slots.
function spawnMawLoot({ state, helpers }, record, boss, halves) {
  if (!boss?.pos) return null;
  const spawn = helpers.spawnEntity;
  const death = requireCapitalBossEncounter(record.encounterId).swarmMouth.death;
  const rot = Number(boss.rot) || 0;
  const cos = Math.cos(rot), sin = Math.sin(rot);
  const vel = boss.vel || { x: 0, z: 0 };
  // Fifty-nine along a golden-angle fan plus the first one dead ahead: a fountain, not a ring.
  const scrap = [];
  const mouthX = boss.pos.x + cos * 70;
  const mouthZ = boss.pos.z + sin * 70;
  const total = Math.max(0, death.scrapCount | 0);
  const [slow, fast] = death.scrapSpeed;
  for (let i = 0; i < total; i += 1) {
    const angle = rot + i * 2.399963229728653;
    const speed = slow + (i % 9) * ((fast - slow) / 8);
    const entity = spawn({
      type: 'pickup', team: 2,
      pos: fractureVector(mouthX + Math.cos(angle) * (8 + (i % 5) * 3),
        mouthZ + Math.sin(angle) * (8 + (i % 5) * 3), boss.pos.y),
      vel: fractureVector(Math.cos(angle) * speed + vel.x, Math.sin(angle) * speed + vel.z, vel.y),
      radius: 2, mass: 1, hull: 1, hullMax: 1,
      collides: false, physicsBody: false,
      ttl: death.scrapTtlSeconds,
      data: {
        kind: 'scrap', mawScrap: true, scrapFlight: true,
        tetherable: false, masslineTetherable: false,
        mawScrapPullAt: state.simTime + death.scrapPullDelaySeconds,
        capitalBossEncounterId: record.encounterId,
      },
    });
    if (entity && entity.id != null) scrap.push(entity.id);
  }
  return {
    halves, scrap, at: state.simTime,
    houseLightSeconds: death.houseLightSeconds,
    seamFireSeconds: death.seamFireSeconds,
    killFeedLine: death.killFeedLine,
  };
}

/**
 * S14 rites — wrapped around the production encounters object the same way withLastArgument
 * is: the system mutates, never forks. Three swarm-only beats ride the existing seams:
 *   - `capitalBoss:actChanged` → the act's own three-word callout through `swarm:announce`.
 *   - `entity:killed` on the champion → the death into ammunition chunks above.
 *   - the run's first fallen champion → the run telemetry milestone.
 * All of it is gated on `swarm:` fight ids — contract bosses and Adventure never see it.
 */
function withSwarmBossRites(system) {
  const original = { init: system.init, destroy: system.destroy };
  const unsubs = [];
  let context = null;
  const announcedAct = new WeakMap();
  system.fractureSwarmBoss = function (boss) {
    const fights = context?.state.capitalBossEncounters?.fights;
    if (!fights) return;
    const record = Object.values(fights).find(r => r.mode === 'swarm'
      && r.bossId === boss.id && !r.swarmAmmoChunks);
    if (record) return fractureSwarmBoss(context, record, boss);
  };
  system.init = function (ctx) {
    original.init.call(system, ctx);
    context = ctx;
    const listen = (event, fn) => {
      const off = ctx.bus.on(event, fn);
      if (typeof off === 'function') unsubs.push(off);
      else if (typeof ctx.bus.off === 'function') unsubs.push(() => ctx.bus.off(event, fn));
    };

    listen('capitalBoss:detach', ({ fightId }) => {
      const store = ctx.state.capitalBossEncounters;
      if (store?.swarmWingLedgers) delete store.swarmWingLedgers[fightId];
      if (store?.swarmBallastLedgers) delete store.swarmBallastLedgers[fightId];
    });

    // A formation can shed throw-mass without a capital score record. Its
    // wreckage continues the same throw, just like a scored boss's scatter.
    listen('swarmBoss:chunks', ({ sourceId, ids }) => {
      const { state } = context;
      const source = state.entities.get(sourceId);
      const chunks = ids.map(id => state.entities.get(id)).filter(e => e?.data?.swarmBossChunk);
      inheritFractureCredit(state, source, chunks);
    });

    listen('capitalBoss:actChanged', (change) => {
      if (!change || !Number.isInteger(change.index)) return;
      const state = context.state;
      const fights = state.capitalBossEncounters && state.capitalBossEncounters.fights;
      if (!fights) return;
      // The score supplies its own key. Older unkeyed receipts are unambiguous
      // only with one fight. Reused wave ids get a fresh record on replay.
      const record = change.fightId != null ? fights[change.fightId]
        : Object.keys(fights).length === 1 ? Object.values(fights)[0] : null;
      if (record?.mode !== 'swarm' || record.terminal || record.actIndex !== change.index
        || !survivalRunLive(state) || announcedAct.get(record) === change.index) return;
      const act = (requireCapitalBossEncounter(record.encounterId).score.acts || [])[change.index];
      if (!act || typeof act.callout !== 'string' || !act.callout) return;
      announcedAct.set(record, change.index);
      ctx.bus.emit('swarm:announce', { kind: 'bossact', text: act.callout, count: 1,
        fightId: record.fightId, wave: record.wave, runToken: state.run.retireToken, actIndex: change.index });
    });

    listen('entity:killed', (p) => {
      if (!p || p.id == null) return;
      const state = context.state;
      const fights = state.capitalBossEncounters && state.capitalBossEncounters.fights;
      if (!fights) return;
      for (const [fightId, record] of Object.entries(fights)) {
        if (record.mode !== 'swarm' || record.bossId !== p.id || record.swarmAmmoChunks) continue;
        const boss = state.entities && typeof state.entities.get === 'function'
          ? state.entities.get(record.bossId) : null;
        // Scripted deaths can enter directly through the event.
        const broken = p.swarmBreak ?? (p.shattered ? { chunks: [], halves: [] }
          : fractureSwarmBoss(context, record, boss));
        record.swarmAmmoChunks = broken.chunks;
        // CX-113: the Iron Maw's own death — two halves that stay through round six, sixty scrap
        // pieces, the two-second house-light change and the kill-feed line from COPY.md.
        if (isSwarmIronMawFight(record) && !record.mawDeath) {
          record.mawDeath = spawnMawLoot(context, record, boss, broken.halves);
          if (record.mawDeath) {
            const death = record.mawDeath;
            context.bus.emit('capitalBoss:mawDeath', {
              fightId, bossId: record.bossId,
              halves: [...death.halves], scrap: [...death.scrap], scrapCount: death.scrap.length,
              houseLightSeconds: death.houseLightSeconds, seamFireSeconds: death.seamFireSeconds,
              killFeedLine: death.killFeedLine,
              pos: boss?.pos ? combatEventPosition(boss.pos) : null,
              bossRot: Number(boss?.rot) || 0, bossRadius: Number(boss?.radius) || 0,
            });
          }
        }
        // The run's first fallen champion is stamped on the run's record — the name and the
        // round, nothing more. It no longer stops the run with a plate: a boss round flows
        // straight on through the level-up breath (the Bench is the only menu in a run,
        // design/overhaul/04_SWARM.md section 2); BOSS DOWN is the in-flight beat (swarmJuice).
        const run = state.run;
        const telemetry = run && (run.telemetry || (run.telemetry = {}));
        if (run && run.kind === 'survival' && run.ruleset === 'swarm' && telemetry.firstBossDown == null) {
          const encounter = requireCapitalBossEncounter(record.encounterId);
          telemetry.firstBossDown = {
            name: (encounter.score && encounter.score.name) || 'BOSS',
            wave: run.wave,
          };
        }
      }
    });
  };
  system.destroy = function () {
    for (const off of unsubs.splice(0)) off();
    if (typeof original.destroy === 'function') original.destroy.call(system);
    context = null;
  };
  return system;
}

/**
 * build_map row 448 — rope-detachable boss armor plates ride the same wrapper pattern as the
 * swarm rites: the system mutates, never forks. Each fixed step lazily initializes plates on
 * every live capital boss, accumulates tear while the player holds a Massline on it, and when
 * a plate tears free spawns the physical throwable plate through the one spawn seam, stamps
 * the tear ledger, and speaks: boss:plateDetached, an audio/vfx cue pair, and a plain toast.
 * Whip impacts and player releases on the boss feed the tear as one-shot bursts. Adventure
 * contract bosses and swarm champions share the machinery; non-bosses never see it.
 */
function withBossArmorPlates(system) {
  const original = { init: system.init, update: system.update, destroy: system.destroy };
  const unsubs = [];
  let context = null;

  function detach(contextRef, boss, outcome) {
    const bus = contextRef.bus;
    const plate = outcome.plate;
    const detached = system.detachPlate(boss, outcome.spawnSpec, outcome.attachment, outcome.commit);
    if (!detached) return;
    const detachedEntityId = detached.id;
    if (bus && typeof bus.emit === 'function') {
      bus.emit('boss:plateDetached', {
        bossId: boss.id,
        plateId: plate.id,
        detachedEntityId,
        exposedArcCenterDeg: plate.arcCenterDeg,
        exposedArcHalfDeg: plate.arcHalfDeg,
      });
      bus.emit('audio:sfx', { id: 'boss_plate_tear', pos: boss.pos && combatEventPosition(boss.pos) });
      const at = outcome.spawnSpec.pos;
      if (at) {
        bus.emit('presentation:vfxCue', { id: 'capital.plateTear', lane: 'capital', pos: combatEventPosition(at, boss.pos?.y),
          color: '#ffb35c', particles: 14, lights: 1, magnitude: 3 });
      }
      bus.emit('toast', { text: 'Armor plate ripped off — weak spot exposed!', kind: 'good', ttl: 2.6 });
    }
  }

  function tickBosses(state, dt) {
    const fights = state.capitalBossEncounters && state.capitalBossEncounters.fights;
    if (!fights || !state.entities || typeof state.entities.get !== 'function') return;
    for (const record of Object.values(fights)) {
      if (!record || record.terminal || record.bossId == null) continue;
      const boss = state.entities.get(record.bossId);
      if (!boss || boss.alive === false || !boss.pos) continue;
      if (!boss.data) boss.data = {};
      if (!Array.isArray(boss.data.armorPlates)) {
        initBossArmorPlates(boss, boss.data.prowSurface ? boss.data : null);
        if (!Array.isArray(boss.data.armorPlates)) continue;
      }
      const player = state.player || null;
      const reelInSpeed = player && player.reelIn === true ? 24 : 0;
      const outcome = accumulateBossPlateTear(state, boss, dt, {
        headId: player && player.lineHeadId,
        reelInSpeed,
      });
      if (outcome) detach(context, boss, outcome);
    }
  }

  function burstOn(payload, amount) {
    if (!payload || payload.targetId == null || !context) return;
    const state = context.state;
    const boss = state.entities && typeof state.entities.get === 'function'
      ? state.entities.get(payload.targetId) : null;
    if (!boss || !boss.data || !Array.isArray(boss.data.armorPlates)) return;
    const outcome = accumulateBossPlateTear(state, boss, 1 / 60, {
      headId: state.player && state.player.lineHeadId,
      burst: amount,
    });
    if (outcome) detach(context, boss, outcome);
  }

  system.init = function (ctx) {
    original.init.call(system, ctx);
    context = ctx;
    const listen = (event, fn) => {
      const off = ctx.bus.on(event, fn);
      if (typeof off === 'function') unsubs.push(off);
      else if (ctx.bus && typeof ctx.bus.off === 'function') unsubs.push(() => ctx.bus.off(event, fn));
    };
    listen('tether:releaseRated', (p) => burstOn(p, 30));
    listen('tether:whipImpact', (p) => burstOn(p, p && p.rating === 'crushing' ? 46 : 22));
  };
  if (typeof original.update === 'function') {
    system.update = function (dt, state) {
      original.update.call(system, dt, state);
      if (context && state) tickBosses(state, Number.isFinite(dt) && dt > 0 ? dt : 1 / 60);
    };
  }
  system.destroy = function () {
    for (const off of unsubs.splice(0)) off();
    if (typeof original.destroy === 'function') original.destroy.call(system);
    context = null;
  };
  return system;
}

/** A focused fixture can initialize the factory result directly. The sim host forks it first,
 * so bind all score clocks, listeners and callbacks to the receiver of init in that case. */
export function createProductionCapitalBossEncounters() {
  const definition = installProductionCapitalBossEncounters({});
  const init = definition.init;
  definition.init = function (ctx) {
    if (this === definition) return init.call(this, ctx);
    return installProductionCapitalBossEncounters(this).init(ctx);
  };
  return definition;
}

function installProductionCapitalBossEncounters(owner) {
  return withBossArmorPlates(withSwarmBossRites(withLastArgument(createCapitalBossEncounters({
    observe(record, state, helpers) {
      if (isLastArgumentFight(record)) return observeLastArgument(record, state, helpers);
      const swarmFight = record.mode === 'swarm';
      const gauntletFight = record.fightId === GAUNTLET_REGENT_FIGHT_ID;
      const runFight = swarmFight || gauntletFight;
      const mission = runFight ? null : missionById(state, record.fightId);
      const bossEntity = state.entities.get(record.bossId);
      const targetEntity = state.entities.get(state.playerId);
      const boss = observeCapitalBody(
        bossEntity,
        bossEntity && helpers && typeof helpers.getCombatCapabilities === 'function'
          ? helpers.getCombatCapabilities(bossEntity.id)
          : null,
        bossEntity ? previousPositionOf(state, bossEntity.id) : null,
      );
      const target = observeCapitalBody(
        targetEntity,
        null,
        targetEntity ? previousPositionOf(state, targetEntity.id) : null,
      );
      // Explicit lifecycle activity: the fight suspends while the mission is settled, the player
      // is docked, the boss's sector is unloaded, the pause freeze skips fixed ticks entirely, or
      // the pair leaves the 620/900 WU hysteresis band. Absence of an entity record is NOT a kill.
      // A Crucible score is run-owned and has no campaign mission or sector to check.
      const missionLive = runFight
        ? survivalRunLive(state) && (!gauntletFight
          || (state.run.ruleset === 'scored' && state.run.wave === WAVE_30_SYSTEM_EVENT.wave))
        : !!(mission && mission.status === 'active');
      const sectorLive = runFight
        ? true
        : !!(state.world
          && state.world.currentSectorId
          && state.world.currentSectorId === mission?.destSectorId);
      const notDocked = !(state.ui && (state.ui.docked === true || state.ui.dockedStationId != null));
      const inRange = capitalBossInRange(record, boss, target);
      const characterAdmitted = !swarmFight || !bossEntity?.data?.ironKraken || swarmPilotHasActed(state);
      return {
        boss,
        target,
        active: Boolean(missionLive && sectorLive && notDocked && boss && target && inRange && characterAdmitted),
        targets: target ? [target] : [],
      };
    },

    spawnWing(command, record, ctx, onReserved) {
      const state = ctx.state;
      const boss = state.entities.get(record.bossId);
      if (!boss) throw new Error('Wing request reached an unresolved boss');
      const swarmFight = record.mode === 'swarm';
      if (swarmFight || record.fightId === GAUNTLET_REGENT_FIGHT_ID) {
        // The survival run is the owner: its wave's budget slot pays for the wing, its ledger
        // survives the tick, and each member is restamped as a run cohort exactly like a wave
        // materialization — arena contract, player hunt, morale/surrender immune.
        const wave = waveOfFight(record);
        const ownerId = `${SURVIVAL_WAVE_OWNER_PREFIX}${wave}`;
        // The ledger's owner for a swarm fight is the capital system's own state root — the
        // run record itself rejects unknown keys (`validateRunState` whitelists), while this
        // store is already serialized as the fight ledger's home. `restore` drops it, which is
        // safe: a restored fight carries bound wing ids and the score never re-requests a wing.
        const store = state.capitalBossEncounters && typeof state.capitalBossEncounters === 'object'
          ? state.capitalBossEncounters : null;
        if (!store) throw new Error('Wing request reached no capital encounter store');
        const ledgers = (store.swarmWingLedgers ??= {});
        const ledger = (ledgers[record.fightId] ??= {});
        const budget = ctx.helpers && ctx.helpers.spawnBudget;
        const spawn = ctx.helpers && ctx.helpers.spawnEntity;
        if (typeof spawn !== 'function') throw new Error('No spawn port for a Crucible wing');
        const memberCount = command && command.wing && Array.isArray(command.wing.members)
          ? command.wing.members.length : 0;
        const granted = budget && typeof budget.request === 'function'
          ? Math.max(0, budget.request(memberCount, ownerId) | 0)
          : memberCount;
        if (swarmFight && granted < memberCount) {
          if (granted) budget.releaseSome?.(ownerId, granted);
          return [];
        }
        onReserved?.(granted);
        let issued = 0;
        const ids = spawnCapitalBossWing({
          command,
          record,
          boss,
          level: swarmFight ? swarmLevel(wave) : levelForWave(wave),
          ledger,
          makeEnemySpawnSpec,
          spawnEntity: (spec) => {
            if (issued >= granted) return null;
            issued += 1;
            // Same cohort stamp the wave's own bodies carry — lawful hulls become arena
            // combatants, and every member hunts the pilot until the round resolves.
            const data = (spec.data = spec.data || {});
            data.ai = data.ai || {};
            data.ai.spawnContext = 'encounter';
            data.ai.forcePlayerTarget = true;
            data.ai.huntPlayer = true;
            data.ai.moraleImmune = true;
            data.ai.surrenderImmune = true;
            if (data.ai.lawful === true) {
              data.ai.lawful = false;
              data.ai.roe = 'weapons_free';
              data.ai.motive = 'arena_contract';
              data.ai.engagementTrigger = 'authorized_hostile_spawn';
            }
            data.runCohort = SURVIVAL_COHORT_TAG;
            data.runWave = wave;
            const entity = spawn(spec);
            const id = entity && entity.id;
            if (id != null && budget && typeof budget.bindEntity === 'function') {
              budget.bindEntity(id, ownerId);
            }
            return entity;
          },
        });
        const unused = granted - ids.filter(id => id != null).length;
        if (unused > 0) budget?.releaseSome?.(ownerId, unused);
        // Wing members are real hostiles on the field — they must join the wave's cohort
        // accounting or a living screen would linger, uncounted, into the draft window.
        if (Array.isArray(ids) && ctx.bus && typeof ctx.bus.emit === 'function') {
          const landed = ids.filter((id) => id != null);
          if (landed.length > 0) {
            ctx.bus.emit('survivalWave:cohortJoined', { wave, ids: landed });
          }
        }
        return ids;
      }
      const mission = missionById(state, record.fightId);
      if (!mission) throw new Error('Wing request reached an unresolved mission/boss');
      const missions = ctx.registry?.get?.('missions');
      mission.params ??= {};
      // The wing ledger is mission-owned durable state, serialized with mission params. The score
      // requests each wing at most once; the ledger (not the score) is what survives a reload.
      const ledger = (mission.params.capitalWingLedger ??= {});
      return spawnCapitalBossWing({
        command,
        record,
        boss,
        level: sectorLevelForMission(state, mission),
        ledger,
        makeEnemySpawnSpec,
        // A focused host without missions denies the spawn through the ordinary wing ledger.
        spawnEntity: (spec) => missions?.spawnOwnedCapitalBossActor?.(mission, spec) ?? null,
      });
    },
  }, owner))));
}

/** Registry definition. Each sim binds its own score and ports during init. */
export const capitalBossEncounters = createProductionCapitalBossEncounters();

export default capitalBossEncounters;
