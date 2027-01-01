// OVH-06b — the two-frame emissive flash on the struck hull.
//
// The VFX owner (`vfx.js`, `combat:damage`) notes a hit into the shared flash book; the renderer's
// per-entity pass calls `syncHullHitFlash` for the entity's mesh group. The book reads the
// impact-chain timing and the authored look returns after the two-frame flash.
//
// Resident fittings take an additive colour in the crowd stream. Only private
// draws and parts still waiting for admission need a material swap.
//
// Presentation only: nothing here reads or writes the simulation, and nothing uses randomness.
//
// fh2-feel-verbs-rank-up-moment rides the same machinery for the rank-up flare: taking a Swarm
// power card flares the player's hull in the card family's colour for RANK_UP_FLARE_S (250 ms),
// faded linearly and dimmed under reduced flash. The sim announces the pick (`swarm:rankUp` from
// swarmJuice); the VFX owner notes it here (`noteRankUpFlash`); this pass paints it.
import { createHitFlashBook, STRIKE_COLORS } from './vfx/bodyHitRead.js';
import { cloneMaterialPreservingShaderHooks } from './materialClone.js';
import { isInstanceFlashable, setSurfaceFlash, hasSurfaceRow } from './instanceLayer/instanceAppearance.js';
import { SEAM_HURT, SEAM_WOUND_UP, packSeam } from './hullSeam.js';
import { INSTANCE_FLASH_COLOR, INSTANCE_FLASH_INTENSITY as HULL_FLASH_INTENSITY, setRockHitFlash } from './forceLanguage/plowRim.js';

/** One book for the renderer's lifetime; vfx.js feeds it, the renderer pass reads it. */
export const hullHitFlashBook = createHitFlashBook(64);

export { HULL_FLASH_INTENSITY };

const records = new WeakMap();
// Seam light lives on the instance rows only. A flash also borrows a private finish for parts that have none.
const OFF = 0, SEAMS = 1, FLASH = 2;
const directSources = new WeakMap();

export function isDirectHullFlash(material, source) {
  return !!source && directSources.get(material) === source;
}

/** What a hull part wears when it is not flashing. A copy of a dead hull keeps its material, and nobody puts that flash out. */
export function unflashedMaterial(material) {
  return directSources.get(material) || material;
}

// ---- the rank-up flare (fh2-feel-verbs-rank-up-moment) -----------------------------------------

export const RANK_UP_FLARE_S = 0.25;
/** Family colours in the brief's words: gun amber-white, body green, mind violet, line cyan. */
export const RANK_UP_FAMILY_COLOURS = Object.freeze({
  gun: Object.freeze([1.0, 0.85, 0.6]),
  body: Object.freeze([0.3, 1.0, 0.45]),
  mind: Object.freeze([0.6, 0.35, 1.0]),
  line: Object.freeze([0.25, 0.85, 1.0]),
});
const RANK_UP_REDUCED_SCALE = 0.35;
// entityId -> { born, rgb, family }; pruned on read once expired (one ship in practice).
const rankFlares = new Map();

/** Note a rank-up flare for an entity: family colour, 250 ms. Returns false without an id. */
export function noteRankUpFlash(entityId, now, family = null, generation = null) {
  if (entityId == null || !Number.isFinite(now)) return false;
  const rgb = RANK_UP_FAMILY_COLOURS[family] || null;
  rankFlares.set(entityId, { born: now, rgb, family: rgb ? family : null, generation });
  return true;
}

/** Live rank flare for an entity at `now`: `{ level, rgb, family }`, or null when idle/expired. */
export function rankUpFlareState(entityId, now, reducedFlash = false, generation = null) {
  if (entityId == null) return null;
  const flare = rankFlares.get(entityId);
  if (!flare || (generation != null && flare.generation != null && flare.generation !== generation)) return null;
  const age = now - flare.born;
  if (!(age >= 0) || age >= RANK_UP_FLARE_S) {
    // Expired — or stamped in a previous run's clock (ids restart with a run): never let a
    // stale flare paint in the new run.
    rankFlares.delete(entityId);
    return null;
  }
  let level = 1 - age / RANK_UP_FLARE_S;
  if (reducedFlash) level *= RANK_UP_REDUCED_SCALE;
  return { level, rgb: flare.rgb || INSTANCE_FLASH_COLOR, family: flare.family };
}

// Re-index on activation for late fittings and LOD.
function recordFor(group) {
  let rec = records.get(group);
  if (!rec) {
    rec = { paints: new Map(), active: OFF, heat: null, appearance: {
      r: 1, g: 1, b: 1, glow: 0, flash: 0, dissolve: 0, spot: null, seam: null, seamBits: 0, seamX: 0, seamZ: 0,
    },
      generation: group.userData?.presentationOccupantGeneration };
    records.set(group, rec);
  } else if (rec.generation !== group.userData?.presentationOccupantGeneration) {
    if (rec.active) swapOut(rec);
    rec.heat = null;
    rec.generation = group.userData?.presentationOccupantGeneration;
  }
  return rec;
}

function flashable(node) {
  return node.isMesh && !node.isInstancedMesh && !node.isSkinnedMesh
    && !node.userData?.asteroidInstanceAdopted && !node.userData?.blink && !node.userData?.plume
    && isInstanceFlashable(node.material);
}

let collecting = null;
function collectFlashMesh(node) {
  if (!flashable(node)) return;
  const base = node.material;
  let paint = collecting.get(base);
  if (!paint) {
    paint = { clone: null, privateFinish, parts: [], band: (collecting.size % 4) / 3, r: 0, g: 0, b: 0, seam: 0, seamX: 0, seamZ: 0 };
    collecting.set(base, paint);
  }
  paint.parts.push(node);
}

function prepare(group, rec, mode) {
  const paints = rec.paints;
  for (const paint of paints.values()) paint.parts.length = 0;
  collecting = paints;
  try { group.traverse(collectFlashMesh); } finally { collecting = null; }
  let count = 0;
  for (const [base, paint] of paints) {
    if (!paint.parts.length) {
      paints.delete(base);
      paint.clone?.dispose();
      continue;
    }
    count += paint.parts.length;
    for (const part of paint.parts) {
      if (mode ? setSurfaceFlash(part, paint) : hasSurfaceRow(part)) continue;
      if (mode === SEAMS) continue;
      const finish = paint.privateFinish(base);
      if (mode) part.material = finish;
    }
  }
  rec.active = mode;
  return count;
}

function swapOut(rec) {
  for (const [base, paint] of rec.paints) {
    for (const mesh of paint.parts) {
      setSurfaceFlash(mesh, null);
      if (mesh.material?.userData?.sfHitFlashClone) {
        mesh.material = base;
      }
    }
  }
  rec.active = OFF;
}

// Strip only our own paint before classification. Refit reuses the sampled
// appearance, including reduced decay, without reading or restarting the book.
export function detachHullFlash(group, refit = false) {
  const rec = records.get(group);
  if (!rec) return null;
  const active = rec.active;
  if (active) swapOut(rec);
  if (refit && rec.generation === group.userData?.presentationOccupantGeneration) {
    return active ? rec : null;
  }
  for (const paint of rec.paints.values()) paint.clone?.dispose();
  records.delete(group);
  return null;
}

export function rebindHullFlash(group, rec) {
  prepare(group, rec, rec.wants || FLASH);
  rec.paints.forEach(paintMaterial, rec.appearance);
}

// Borrow the live, bounded dying-trail clock. A rupture sheds real debris but
// leaves a towable wreck. Dissolve the hot coating, never the solid silhouette.
export function bindHullRupture(group, wreck, trail) {
  if (!group || !wreck || wreck.id !== trail.wreckId) return;
  const generation = group.userData.presentationOccupantGeneration;
  if (generation != null && generation !== wreck.occupantGeneration) return;
  const rec = recordFor(group);
  rec.heat = trail;
}

const struck = { x: 0, z: 0, r: 0, tone: 0, power: 0 };

function paint(rec, level, rgb, now, reducedFlash, spot, group, seam) {
  const a = rec.appearance;
  a.spot = spot;
  a.seam = seam;
  a.seamBits = packSeam(seam);
  if (seam) { a.seamX = group.position.x; a.seamZ = group.position.z; }
  a.flash = level * HULL_FLASH_INTENSITY;
  a.r = rgb[0]; a.g = rgb[1]; a.b = rgb[2];
  const heat = rec.heat;
  a.glow = heat ? Math.min(1, (now - heat.startedAt) / heat.windowS) * (reducedFlash ? .24 : .54) : 0;
  a.dissolve = heat ? Math.max(0, (now - heat.ruptureAt) / HULL_COOLING_S) : 0;

  rec.paints.forEach(paintMaterial, a);
}

function paintMaterial(paint, base) {
  const { clone, band } = paint, a = this;
  // Plates cool in staggered bands. Preserve authored trim and surface maps.
  const molten = a.glow * Math.max(0, Math.min(1, 1 + band - 2 * a.dissolve));
  paint.r = a.r * a.flash + molten;
  paint.g = a.g * a.flash + molten * .21;
  paint.b = a.b * a.flash + molten * .035;
  const spot = a.spot;
  paint.power = spot ? spot.power : 0;
  if (spot) { paint.x = spot.x; paint.z = spot.z; paint.reach = spot.r; paint.tone = spot.tone; }
  paint.seam = a.seamBits;
  paint.seamX = a.seamX;
  paint.seamZ = a.seamZ;
  // A part drawn on its own has no seams to light, so the whole part takes a little of them.
  paint.hurt = paint.seam ? a.seam.level * 0.15 : 0;
  paint.wound = paint.seam ? a.seam.charge * (a.seam.dim ? 0.12 : 0.25) : 0;
  if (clone) writePrivateFinish(clone, base, paint);
}

// Also used during a capacity handoff when a hit part must draw on its own.
function privateFinish(base) {
  if (!this.clone) {
    this.clone = cloneMaterialPreservingShaderHooks(base);
    this.clone.userData.sfHitFlashClone = true;
    directSources.set(this.clone, base);
    writePrivateFinish(this.clone, base, this);
  }
  return this.clone;
}

function writePrivateFinish(clone, base, paint) {
  const e = base.emissive, intensity = base.emissiveIntensity;
  // A part drawn on its own has no spot to light, so the whole part takes some of it.
  const tone = STRIKE_COLORS[paint.tone] || STRIKE_COLORS[0];
  const whole = (paint.power || 0) * 0.3, hurt = paint.hurt || 0, wound = paint.wound || 0;
  const r = e.r * intensity + paint.r + tone[0] * whole + SEAM_HURT[0] * hurt + SEAM_WOUND_UP[0] * wound;
  const g = e.g * intensity + paint.g + tone[1] * whole + SEAM_HURT[1] * hurt + SEAM_WOUND_UP[1] * wound;
  const b = e.b * intensity + paint.b + tone[2] * whole + SEAM_HURT[2] * hurt + SEAM_WOUND_UP[2] * wound;
  // Skip the rewrite only when the clone already holds exactly these values
  // (held frame, saturated heat): an unchanged flash must not repaint colours
  // another driver touched since the last write.
  const c = clone.color, bc = base.color;
  if (clone.emissiveIntensity === 1 && clone.emissive.r === r && clone.emissive.g === g && clone.emissive.b === b
      && (!bc || (c && c.r === bc.r && c.g === bc.g && c.b === bc.b))) return;
  if (bc) clone.color.copy(bc);
  clone.emissive.setRGB(r, g, b);
  clone.emissiveIntensity = 1;
}

export const HULL_COOLING_S = 0.35;

/**
 * Per-entity renderer pass. `group` is the entity's mesh group, `now` is sim seconds and `seam` what
 * its seams show (hullSeam.js), or null. Returns the flash level applied (0 when idle) so callers/tests can read it.
 */
export function syncHullHitFlash(entityId, group, now, reducedFlash = false, book = hullHitFlashBook, seam = null) {
  if (!group || entityId == null) return 0;
  // The rank-up flare rides the same pass: while it lives, the brighter of the two levels
  // paints in the flare's family colour; otherwise the warm combat colour stands.
  const generation = group.userData?.presentationOccupantGeneration;
  const rank = rankFlares.size ? rankUpFlareState(entityId, now, reducedFlash, generation) : null;
  const hit = book.level(entityId, now, reducedFlash, generation);
  const level = Math.max(hit, rank ? rank.level : 0);
  let rec = records.get(group);
  if (rec && rec.generation !== generation) rec = recordFor(group);
  const heat = rec?.heat;
  if (heat && (heat.wreckId !== entityId
      || now < heat.startedAt || now >= heat.ruptureAt + HULL_COOLING_S)) rec.heat = null;
  if (group.userData?.asteroidInstanceBody?.userData?.asteroidInstanceAdopted) {
    if (rec?.active) swapOut(rec);
    setRockHitFlash(group, level);
    return level;
  }
  const wants = level > 0 || rec?.heat ? FLASH : seam ? SEAMS : OFF;
  if (!wants) {
    if (rec?.active) swapOut(rec);
    return 0;
  }
  const current = rec || recordFor(group);
  current.wants = wants;
  if (current.active !== wants) {
    if (current.active) swapOut(current);
    prepare(group, current, wants);
  }
  const spot = book.strike?.(entityId, hit, reducedFlash, struck) ? struck : null;
  if (spot) { spot.x += group.position.x; spot.z += group.position.z; }
  paint(current, level, rank?.rgb || INSTANCE_FLASH_COLOR, now, reducedFlash, spot, group, seam);
  return level;
}

/**
 * Index the group and pre-warm private draws without changing the visible paint.
 */
export function warmHullHitFlash(group) {
  if (!group || group.userData?.asteroidInstanceBody?.userData?.asteroidInstanceAdopted) return 0;
  const rec = recordFor(group);
  if (!rec.active) return prepare(group, rec, OFF);
  let count = 0;
  for (const paint of rec.paints.values()) count += paint.parts.length;
  return count;
}

/** Test/inspection hook: how many meshes of a group the flash would touch. */
export function hullFlashMeshCount(group) {
  let count = 0;
  group.traverse(node => { if (flashable(node)) count++; });
  return count;
}
