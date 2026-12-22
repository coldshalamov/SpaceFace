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

import { applyRockSubstance, authoredRockPlaceId } from '../data/rockSubstances.js';
import { ATTACHMENT_DEFS } from '../data/combatDefs.js';

// A replacement must fit the actual starter Line. The wider swing recovery
// radius is for a lesson already in motion, after a successful latch.
export const PRACTICE_LINE_REACH = ATTACHMENT_DEFS.find(d => d.id === 'tether_standard').maxLength;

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

function finite(value, fallback = 0) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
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
// free bearing: the rock lands forward-left or forward-right on a seeded side, so it is on screen at
// rest zoom level with the ship while the harbour the pilot faces stays behind it. The draw count is
// unchanged.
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
    : beside + side * (Math.PI / 3 + ((draw * 2) % 1 - 0.5) * 0.2);
  const dir = { x: Math.cos(theta), z: Math.sin(theta) };
  const at = (range, bearing) => ({
    x: px + Math.cos(theta + bearing) * range,
    z: pz + Math.sin(theta + bearing) * range,
  });
  // Beside the nose the pair is drawn in so the wreck is on screen when the lesson
  // asks for the swing. The flight camera holds a fixed height of world (about
  // ±64 m at rest), so a 16:9 window shows about ±114 m across (measured on the
  // 1280x720 route): rock 75 forward-abeam and wreck ~110 off the hull put the
  // pair at the frame's edge at rest and fully in view once the latch draws the
  // ship toward the rock. A narrower window or a portrait phone still needs the
  // camera to frame the pair; this spacing cannot do that alone.
  const rockRange = beside == null ? 90 : 75;
  const wreckGap = beside == null ? 140 : 35;
  const rockPos = at(rockRange, 0);
  const alongX = rockPos.x + dir.x * wreckGap;
  const alongZ = rockPos.z + dir.z * wreckGap;
  const asteroidPos = at(420, 0.6);
  const rescueRockRadius = 12;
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
// caller's rng. `standing` slots are entity-likes ({ pos: {x,z} }) or null.
export function rescueSlotRespawnTransform(slot, playerPos, standing, rng) {
  if (slot !== 'rock') return null;
  const px = finite(playerPos && playerPos.x);
  const pz = finite(playerPos && playerPos.z);
  const bearing = () => drawRng(rng) * Math.PI * 2;
  const derelict = standing && standing.derelict && standing.derelict.pos
    ? standing.derelict : null;
  if (derelict) {
    const dx = px - derelict.pos.x;
    const dz = pz - derelict.pos.z;
    const d = Math.hypot(dx, dz) || 1;
    // A pilot who has flown beyond the lesson still needs a reachable
    // retry. Keep the bearing to the wreck, but start near the pilot.
    const range = d > PRACTICE_LINE_REACH ? d - 90 : Math.min(140, Math.max(90, d * 0.5));
    return {
      pos: { x: derelict.pos.x + (dx / d) * range, z: derelict.pos.z + (dz / d) * range },
      vel: { x: 0, z: 0 },
    };
  }
  const theta = bearing();
  return {
    pos: { x: px + Math.cos(theta) * 90, z: pz + Math.sin(theta) * 90 },
    vel: { x: 0, z: 0 },
  };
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
