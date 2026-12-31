// Opening tableau contract (FND-PLAY-ONE-OPENER).
//
// The five-beat rail in src/systems/onboarding.js is the only opening rail. This
// module owns just the staged pocket its first beat uses: one loose rock, the
// derelict beyond it, and the asteroid wall whose bearing stages the raider
// beat. The old second rail (swing/shove/grab verbs, their funnel, and the
// scout/pod/beacon cast) is deleted: the swing is the rope beat's own
// latch→reel→let-go, the raider beat is the hostile lesson, and towing the
// 47-A sample to Helios is the run the dock beat already asks for.
//
// Pure data + deterministic helpers. No DOM, no Three.js, no wall clock, no
// ambient randomness: spawn placement draws from the caller's seeded rng and
// completion reads run off plain entity positions/velocities. Sim-safe by
// construction: scenario harness boots (game:started with a scenario payload)
// never stage this tableau, so their golden snapshots are untouched.

import { numberOr as finite } from '../core/math.js';
import { applyRockSubstance, authoredRockPlaceId } from '../data/rockSubstances.js';
import { ATTACHMENT_DEFS } from '../data/combatDefs.js';

// A replacement must fit the actual starter Line. The wider swing recovery
// radius is for a lesson already in motion, after a successful latch.
export const PRACTICE_LINE_REACH = ATTACHMENT_DEFS.find(d => d.id === 'tether_standard').maxLength;
// Fly further than this from the marked rock and the lesson marks a rock near the ship instead.
export const PRACTICE_GOAL_LEASH_WU = 250;

// The Helios starter ticket can be taken before the rope lesson is done.
// Both navigation writers must agree when the pilot is already flying that job.
export function trackedOpeningTicket(state) {
  const id = state?.ui?.trackedMissionId;
  if (id == null || id !== state.onboarding?.deferredMissionId) return null;
  return state.missions?.active?.find(job => job?.id === id && job.status === 'active'
    && job.source === 'starterJob') || null;
}

/** Borrow ordinary loose masses only. Mission, claim and cargo owners keep their own bodies. */
export function loosePracticeMass(e) {
  const d = e?.data;
  return !!e && e.alive !== false && !!e.pos && e.collides !== false && d?.tetherable !== false
    && !e.flags?.missionPinned && !e.flags?.protected && !d?.missionPinned && !d?.missionId
    && !d?.missionTag && !d?.contract47aSample && !d?.physicalRole && !d?.claimId
    && !d?.claimedBy && !d?.custodyOwner && !d?.ownerId && !d?.rescue && !d?.onboarding
    && !d?.worldSiteId && !d?.anchored && !d?.protected;
}

// Fixed seed the headless opening proof runs on (scenario + focused test share it).
export const RESCUE_PROOF_SEED = 47;

// ── Completion thresholds (world units, same scale as the drill) ───────────────
export const RESCUE_ROCK_HIT_MIN_SPEED_WU = 15; // released rock must arrive with intent
export const RESCUE_REEL_TIGHT_WU = 60;         // same winched-enough read as the B1 lesson

// Range fallback: the rope beat's swing has a dedicated rung — SWING, DO NOT
// PULL is the first drill. The Range screen reads the rail's current beat;
// 'rope' (and its retired 'swing' alias from pre-fold saves) land there.
export const RESCUE_RANGE_FALLBACK = Object.freeze({
  rope: 'swing_do_not_pull',
  swing: 'swing_do_not_pull',
});

export function rescueRangeRungId(beatKey) {
  return Object.prototype.hasOwnProperty.call(RESCUE_RANGE_FALLBACK, beatKey)
    ? RESCUE_RANGE_FALLBACK[beatKey]
    : null;
}

function dist2D(a, b) {
  if (!a || !b) return Infinity;
  return Math.hypot(finite(a.x) - finite(b.x), finite(a.z) - finite(b.z));
}

function speedOf(entity) {
  if (!entity || !entity.vel) return 0;
  return Math.hypot(finite(entity.vel.x), finite(entity.vel.z));
}

function drawRng(rng) {
  if (typeof rng === 'function') {
    const v = rng();
    if (Number.isFinite(v)) return v;
  }
  return 0.5;
}

// ── Cast specs ────────────────────────────────────────────────────────────────────────────
// Slots: rock (the swung mass), derelict (the scrap target), asteroid (the
// wall the raider beat stages against). Positions are relative to the player's
// opening position on one seeded bearing so the whole tableau is deterministic
// per seed and visible without a chase. The cast is rebuilt from the lesson
// state on Continue.
// `opts.beside` (a heading in radians) seats the tableau just off the pilot's nose instead of on a
// free bearing: the rock lands forward-left or forward-right on a seeded side, big and close enough
// to be the first thing the pilot sees. The draw count is unchanged.
export const RESCUE_ROCK_RADIUS = 18;
const RESCUE_ROCK_BESIDE_RAD = 0.8;
export function makeRescueCastSpecs(playerPos, rng, opts = {}) {
  const px = finite(playerPos && playerPos.x);
  const pz = finite(playerPos && playerPos.z);
  const draw = drawRng(rng);
  const beside = opts && Number.isFinite(opts.beside) ? opts.beside : null;
  let side = draw < 0.5 ? 1 : -1;
  // A nearby station can occupy the whole swing lane. Put the lesson pair on
  // the opposite side without consuming another random draw or moving a held rock.
  const berth = opts?.clearOf;
  if (beside != null && berth && dist2D(playerPos, berth) < 220) {
    const cross = Math.cos(beside) * (berth.z - pz) - Math.sin(beside) * (berth.x - px);
    if (Math.abs(cross) > 1) side = -Math.sign(cross);
  }
  const theta = beside == null ? draw * Math.PI * 2
    : beside + side * (RESCUE_ROCK_BESIDE_RAD + ((draw * 2) % 1 - 0.5) * 0.2);
  const dir = { x: Math.cos(theta), z: Math.sin(theta) };
  const at = (range, bearing) => ({
    x: px + Math.cos(theta + bearing) * range,
    z: pz + Math.sin(theta + bearing) * range,
  });
  // Beside the nose the pair is drawn in. The flight camera shows about ±64 m by
  // ±114 m of world at rest on a 16:9 window, so the rock at 58 is well inside the
  // frame whichever way the ship faces, and the wreck just past it comes into view
  // as the latch draws the ship in.
  const rockRange = beside == null ? 90 : 58;
  const wreckGap = beside == null ? 140 : 46;
  const rockPos = at(rockRange, 0);
  const alongX = rockPos.x + dir.x * wreckGap;
  const alongZ = rockPos.z + dir.z * wreckGap;
  const asteroidPos = at(420, 0.6);
  const rescueRockRadius = RESCUE_ROCK_RADIUS;
  const rescueRockData = {
    onboarding: true, rescue: true, rescueRole: 'rock',
    typeId: 'ast_rescue_rock',
    size: rescueRockRadius,
    authoredGeologySkin: true,
    placeId: authoredRockPlaceId('silicate', rescueRockRadius),
    placeTargetRadius: rescueRockRadius,
  };
  applyRockSubstance(rescueRockData, 'silicate');

  return {
    rock: {
      type: 'asteroid',
      pos: { ...rockPos },
      vel: { x: 0, z: 0 },
      radius: rescueRockRadius,
      mass: 220,
      hull: 120,
      hullMax: 120,
      data: rescueRockData,
    },
    derelict: {
      type: 'wreck',
      pos: { x: alongX, z: alongZ },
      vel: { x: 0, z: 0 },
      radius: 14,
      mass: 900,
      hull: 1,
      hullMax: 1,
      flags: { invuln: true },
      _invulnUntil: Infinity,
      // Keep the swing target in the opening pocket when traffic hits it. Its solid
      // collider still receives the learner rock.
      physicsBody: { dynamic: false },
      data: {
        parentType: 'ship', loot: [], salvagePool: {}, salvageTimeLeft: 0,
        onboarding: true, rescue: true, rescueRole: 'derelict', kind: 'derelict',
      },
    },
    asteroid: {
      type: 'asteroid',
      pos: { ...asteroidPos },
      vel: { x: 0, z: 0 },
      radius: 26,
      mass: 4000,
      hull: 5000,
      hullMax: 5000,
      data: {
        onboarding: true, rescue: true, rescueRole: 'asteroid',
        typeId: 'ast_rescue_wall',
      },
    },
  };
}

// ── Completion predicate (pure reads — shared by the system and the headless proof) ─────
export function rescueRockHitDerelict(rock, derelict, minSpeed = RESCUE_ROCK_HIT_MIN_SPEED_WU) {
  if (!rock || rock.alive === false || !rock.pos || !rock.vel) return false;
  if (!derelict || derelict.alive === false || !derelict.pos) return false;
  const contact = finite(rock.radius, 0) + finite(derelict.radius, 0) + 6;
  return dist2D(rock.pos, derelict.pos) <= contact && speedOf(rock) >= minSpeed;
}

// Defensive live-latch read: the combat attachment table is plain data
// (state.combat.attachments.byId), so the rail can adopt a latch that predates
// the beat instead of stranding a player who grabbed early.
export function rescuePlayerLatchedTo(state, playerId, targetId) {
  if (playerId == null || targetId == null || !state) return false;
  const byId = state.combat && state.combat.attachments && state.combat.attachments.byId;
  if (!byId || typeof byId !== 'object') return false;
  for (const key of Object.keys(byId)) {
    const att = byId[key];
    if (!att || att.state !== 'active') continue;
    if (att.ownerId === playerId && att.targetId === targetId) return true;
  }
  return false;
}

// ── Coherent retry placement ─────────────────────────────────────────────────────────────
// A restaged rock must re-open the SAME readable problem, not a fresh seeded
// bearing: the swing reads rock → derelict, so the retry's rock sits on the
// STANDING wreck's line again. Pure and deterministic: placement reads only the
// caller's player position, the standing derelict's live position, and the
// caller's rng. `standing` slots are entity-likes ({ pos: {x,z} }) or null. A pilot
// who has left the wreck behind gets the rock ahead of the ship instead, along
// `standing.course` (radians) and further out the faster they fly, on the first
// seat `standing.isClear(pos)` accepts.
export function rescueSlotRespawnTransform(slot, playerPos, standing, rng) {
  if (slot !== 'rock') return null;
  const px = finite(playerPos && playerPos.x);
  const pz = finite(playerPos && playerPos.z);
  const derelict = standing && standing.derelict && standing.derelict.pos
    ? standing.derelict : null;
  const d = derelict ? Math.hypot(px - derelict.pos.x, pz - derelict.pos.z) || 1 : Infinity;
  if (d <= PRACTICE_GOAL_LEASH_WU) {
    const dx = px - derelict.pos.x;
    const dz = pz - derelict.pos.z;
    const range = Math.min(140, Math.max(90, d * 0.5));
    const bearing = Math.atan2(dz, dx);
    const course = Number.isFinite(standing.course) ? standing.course : null;
    // The straight seat is 90 from the wreck, which lands on the hull of a pilot parked that far
    // out. Swing it round the wreck until it clears the ship and leaves the nose open to fly.
    let pos = null;
    let widest = -1;
    for (const turn of [0, 0.9, -0.9, 1.3, -1.3, 1.9, -1.9]) {
      const seat = turn === 0
        ? { x: derelict.pos.x + (dx / d) * range, z: derelict.pos.z + (dz / d) * range }
        : { x: derelict.pos.x + Math.cos(bearing + turn) * range, z: derelict.pos.z + Math.sin(bearing + turn) * range };
      if (typeof standing.isClear !== 'function') { pos = seat; break; }
      const ax = seat.x - px;
      const az = seat.z - pz;
      const ahead = course == null ? -1 : ax * Math.cos(course) + az * Math.sin(course);
      const aside = course == null ? 0 : Math.abs(az * Math.cos(course) - ax * Math.sin(course));
      const acrossNose = turn !== 0 && ahead > 0 && aside < RESCUE_ROCK_RADIUS + 26;
      if (!acrossNose && standing.isClear(seat)) { pos = seat; break; }
      const gap = Math.hypot(ax, az);
      if (gap > widest) { widest = gap; pos = seat; }
    }
    return { pos, vel: { x: 0, z: 0 } };
  }
  const draw = drawRng(rng);
  const course = standing && Number.isFinite(standing.course) ? standing.course : draw * Math.PI * 2;
  const side = draw < 0.5 ? 1 : -1;
  const range = 90 + Math.min(130, Math.max(0, finite(standing && standing.speed)));
  let pos = null;
  for (const turn of [0.4, -0.4, 0.9, -0.9, 1.5, -1.5, Math.PI]) {
    const theta = course + side * turn;
    const seat = { x: px + Math.cos(theta) * range, z: pz + Math.sin(theta) * range };
    if (!pos) pos = seat;
    if (typeof (standing && standing.isClear) !== 'function' || standing.isClear(seat)) { pos = seat; break; }
  }
  return { pos, vel: { x: 0, z: 0 } };
}

// Range funnel event ("The Range is the door"). Opening Range from the
// first-latch prompt is recorded in the telemetry stream. Honest counts only,
// no fake playtest percentages.
export function buildRangeOpenedFunnelEvent(atS, { fromPrompt = false, rungId = null, rungIndex = 0 } = {}) {
  return {
    type: 'range:opened',
    fromPrompt: Boolean(fromPrompt),
    rungId: rungId ? String(rungId) : null,
    rungIndex: Number.isInteger(rungIndex) ? Number(rungIndex) : 0,
    atS: Number.isFinite(Number(atS)) ? Number(atS) : 0,
  };
}
