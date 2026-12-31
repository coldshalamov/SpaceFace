// Foundry's first three rooms (slag, ore and scrap only: the crystal asset is a placeholder octahedron
// until the asset thread replaces it; every bank keeps clear of the shop pads in swarmFloor.js —
// test/swarm-floor-apron.test.mjs): a small throwing court, a flanking yard, then an
// outer bank. This is placement, not a new encounter/reward/physics authority.
// Existing pebbles, lesson hull/well and the arena tier remain their owners' work.
const STATIONS = Object.freeze([
  // Near shoulders leave the bank-only X strip open; crosswise throws meet a bank.
  [150, -100, 'rock'], [60, 80, 'metal'],
  [-180, -80, 'cryo'], [-150, 100, 'debris'],
  [30, -230, 'rock'], [180, 225, 'volatile'],
  [-80, -245, 'calcite'], [-175, 235, 'metal'],
  // Round two stretches the same court onto flanks rather than filling its exits.
  [250, -150, 'metal'], [210, 180, 'rock'], [-210, -210, 'debris'],
  // Bank centers stay inside the T0 300wu band, away from the positive-Z optic fuse.
  // Round three's outer bank gives a longer throw somewhere to end.
  [-230, 170, 'metal'], [100, -275, 'rock'], [140, 190, 'metal'],
].map(([x, z, material], index) => Object.freeze({ x, z, material, index })));

/** Other arenas, mutators and upgraded line tiers keep their existing layouts. */
export function swarmOpeningTerrainStage({ arenaId, wave, lineTier, altered = false } = {}) {
  if (arenaId !== 'helios_core' || altered || lineTier !== 0
    || !Number.isInteger(wave) || wave < 1 || wave > 3) return null;
  return Object.freeze({ id: `foundry-opening-${wave}`, count: [8, 11, 14][wave - 1] });
}

/** Authored empty slots only. Never move surviving furniture or force occupied
 * slots. The live owner checks swept native collider clearance before spawning.
 * Authored banks alone leave a 96wu-wide X strip; other room owners may occupy it.
 * This is not a native-envelope or whole-room free-corridor guarantee. Bank centers
 * stay inside the tier-owned radial bounds.
 * Stage counts are bank props; the live owner's cap also includes lesson/pocket bodies.
 */
export function planSwarmOpeningTerrain({ stage, anchor, existing = [], occupiedSlots = [], want = 0, layout } = {}) {
  if (!stage || !anchor || !layout || !Number.isFinite(anchor.x) || !Number.isFinite(anchor.z)
    || !Array.isArray(existing) || existing.length > 4096
    || !Array.isArray(occupiedSlots) || occupiedSlots.length > 4096
    || existing.some(b => !Number.isFinite(b?.x) || !Number.isFinite(b?.z)
      || !Number.isFinite(b?.radius) || b.radius < 0)) return [];
  const radius = layout.sizeMaxWu;
  if (!(radius > 0) || !Number.isFinite(radius) || !Number.isFinite(want) || want <= 0) return [];
  const spots = [];
  // A thrown bank still counts in the live fight. Stage growth must not remint
  // its old station just because that physical body moved away from the slot.
  const occupied = new Set([...occupiedSlots, ...existing.map(b => b.openingTerrainSlot)]
    .filter(Number.isInteger));
  for (const slot of STATIONS.slice(0, stage.count)) {
    if (spots.length >= Math.floor(want)) break;
    if (occupied.has(slot.index)) continue;
    const distance = Math.hypot(slot.x, slot.z);
    if (distance < Math.max(layout.inner, layout.safeRadius + radius)
      || distance > layout.outer || Math.abs(slot.z) - radius < 48) continue;
    const spot = { ...slot, x: anchor.x + slot.x, z: anchor.z + slot.z, radius,
      openingTerrainSlot: slot.index, layoutId: stage.id };
    // A closed room (FOUNDRY-HALL-1) admits only its own floor.
    if (typeof layout.accept === 'function' && !layout.accept(spot.x, spot.z, radius)) continue;
    if (existing.concat(spots).some(b => Math.hypot(spot.x - b.x, spot.z - b.z)
      < radius + b.radius + Math.max(24, layout.separation || 0))) continue;
    spots.push(spot);
  }
  return spots;
}

// Lesson objects (content.swarm-rounds-1-5): rounds 3 and 4 each place the thing their verb needs,
// at authored spots, tagged `lessonObject` so the one lesson evaluator (swarmCourseTwists) can find
// them. Round 3 'heavy' is the heaviest rock the pilot's starting line can still hold: a metal
// pebble at the top of the pebble band (class I carries 20 t; a boulder is 60 t and says TOO
// HEAVY). Round 4 'wall' rocks stand just off the freight lane's edge: a throw from there ends in
// the lane wall. `frame` 'anchor' = offset from the pilot's anchor, 'lane' = offset from the
// freight lane's centre. Candidates, not promises: a spot that does not fit is dropped.
// The first two post-boss stretches lend one class-I body if the pilot spent the pile.
// Breadcrumbs has its own mine drift. These are launch-relative seats, never a kill gate.
export const SWARM_ANSWER_ROCK = Object.freeze({
  5: 'offcut', 6: 'bank', 7: 'cover', 9: 'heavy',
  11: 'shield', 12: 'freight', 13: 'lane', 14: 'pin',
});
const ANSWER_SEATS = [[96, -48], [96, 48], [-100, 25], [-75, -75], [0, 125], [0, -125], [-160, 84], [160, -84]]
  .map(([x, z], index) => ({ x, z, index, radius: 13.5, material: 'metal' }));

export const LESSON_STATIONS = Object.freeze([
  // The opening Crucible and Bell can occupy the first two seats. Leave the fallback
  // a quarter turn from the lift so Shove cannot fire it straight into the returning Dart.
  { round: 3, object: 'heavy', frame: 'anchor', x: -100, z: 25, radius: 13.5, material: 'metal' },
  { round: 3, object: 'heavy', frame: 'anchor', x: 50, z: -100, radius: 13.5, material: 'metal' },
  { round: 3, object: 'heavy', frame: 'anchor', x: 0, z: -130, radius: 13.5, material: 'metal' },
  { round: 4, object: 'wall', frame: 'lane', x: -300, z: -125, radius: 13, material: 'rock' },
  { round: 4, object: 'wall', frame: 'lane', x: 0, z: -125, radius: 13, material: 'rock' },
  { round: 4, object: 'wall', frame: 'lane', x: 300, z: -125, radius: 13, material: 'rock' },
].map((row, index) => Object.freeze({ ...row, index })));

/** At most this many bodies per lesson object, however many candidates fit. */
export const LESSON_OBJECTS_PER_ROUND = 2;

/**
 * Lesson-object spots for a round, through the same clearance and floor checks as the opening
 * court: a spot that overlaps a solid or fails `layout.accept` is dropped, never forced.
 * `laneAt` is the freight lane's centre (the Foundry hall owns it); a lane row without one is
 * dropped. Pure: no randomness, no clock.
 */
export function planSwarmLessonObjects({ wave, anchor, laneAt = null, existing = [], layout } = {}) {
  if (!anchor || !Number.isFinite(anchor.x) || !Number.isFinite(anchor.z) || !Array.isArray(existing)) return [];
  const spots = [];
  const object = SWARM_ANSWER_ROCK[wave];
  for (const row of object ? ANSWER_SEATS : LESSON_STATIONS) {
    if (!object && row.round !== wave) continue;
    if (spots.length >= (object ? 1 : LESSON_OBJECTS_PER_ROUND)) break;
    const origin = row.frame === 'lane' ? laneAt : anchor;
    if (!origin || !Number.isFinite(origin.x) || !Number.isFinite(origin.z)) continue;
    const spot = { x: origin.x + row.x, z: origin.z + row.z, radius: row.radius,
      material: row.material, lessonObject: object || row.object, lessonStation: row.index };
    if (layout && typeof layout.accept === 'function' && !layout.accept(spot.x, spot.z, spot.radius, spot.material)) continue;
    if (existing.concat(spots).some(b => Math.hypot(spot.x - b.x, spot.z - b.z)
      < spot.radius + (b.radius || 0) + 24)) continue;
    spots.push(spot);
  }
  return spots;
}
