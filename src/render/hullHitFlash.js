// OVH-06b — the two-frame emissive flash on the struck hull.
//
// The VFX owner (`vfx.js`, `combat:damage`) notes a hit into the shared flash book; the renderer's
// per-entity pass calls `syncHullHitFlash` for the entity's mesh group. The book reads the
// impact-chain timing and the authored look returns after the two-frame flash.
//
// Hull materials are shared across ships, so a shared material is never edited. The first time a
// hull flashes, each of its opaque lit meshes is given a private clone, kept in a WeakMap and
// swapped in only while a flash is live and swapped back out afterwards. A repeat hit re-uses
// the clone: no allocation on the hit path, no shader recompile (same program, same defines), and
// the authored materials are exactly as they were between flashes.
//
// Presentation only: nothing here reads or writes the simulation, and nothing uses randomness.
//
// fh2-feel-verbs-rank-up-moment rides the same machinery for the rank-up flare: taking a Swarm
// power card flares the player's hull in the card family's colour for RANK_UP_FLARE_S (250 ms),
// faded linearly and dimmed under reduced flash. The sim announces the pick (`swarm:rankUp` from
// swarmJuice); the VFX owner notes it here (`noteRankUpFlash`); this pass paints it.
import { createHitFlashBook } from './vfx/bodyHitRead.js';
import { cloneMaterialPreservingShaderHooks } from './materialClone.js';

/** One book for the renderer's lifetime; vfx.js feeds it, the renderer pass reads it. */
export const hullHitFlashBook = createHitFlashBook(64);

// Warm brighten: a struck plate reads as light on metal, not as a tint. Owner, 2026-11-30: at 2.4
// the whole body went flat white through bloom and its texture vanished ("janky ... monochrome
// white"). The surface must stay readable under the flash; the heat of the hit belongs at the
// impact point (sparks, glow), so the body itself only warms.
const FLASH_R = 1.0;
const FLASH_G = 0.82;
const FLASH_B = 0.55;
export const HULL_FLASH_INTENSITY = 0.7;

const records = new WeakMap();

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
export function noteRankUpFlash(entityId, now, family = null) {
  if (entityId == null || !Number.isFinite(now)) return false;
  const rgb = RANK_UP_FAMILY_COLOURS[family] || null;
  rankFlares.set(entityId, { born: now, rgb, family: rgb ? family : null });
  return true;
}

/** Live rank flare for an entity at `now`: `{ level, rgb, family }`, or null when idle/expired. */
export function rankUpFlareState(entityId, now, reducedFlash = false) {
  if (entityId == null) return null;
  const flare = rankFlares.get(entityId);
  if (!flare) return null;
  const age = now - flare.born;
  if (!(age >= 0) || age >= RANK_UP_FLARE_S) {
    // Expired — or stamped in a previous run's clock (ids restart with a run): never let a
    // stale flare paint in the new run.
    rankFlares.delete(entityId);
    return null;
  }
  let level = 1 - age / RANK_UP_FLARE_S;
  if (reducedFlash) level *= RANK_UP_REDUCED_SCALE;
  return { level, rgb: flare.rgb || [FLASH_R, FLASH_G, FLASH_B], family: flare.family };
}

function isFlashable(mat) {
  return !!(mat && mat.emissive && mat.emissive.isColor
    && !mat.transparent && mat.blending === 1 /* THREE.NormalBlending */
    && Number.isFinite(mat.emissiveIntensity)
    && !(mat.userData && (mat.userData.sfNoHitFlash || mat.userData.shieldShell || mat.userData.sfHitFlashClone)));
}

// Scratch for buildRecord. It runs on every flash start (swapIn), so it must not allocate: the
// carried clones, the mesh index and the traversal visitor are module-level and reused.
const _carryOrig = [];
const _carryClone = [];
const _carryIndex = new Map();
let _buildRec = null;

function collectFlashMesh(node) {
  if (!node.isMesh || node.isInstancedMesh || node.isSkinnedMesh) return;
  const mat = node.material;
  if (Array.isArray(mat) || !isFlashable(mat)) return;
  // Parts that already animate their own glow (lamps, plumes, blinkers) keep it.
  if (node.userData && (node.userData.blink || node.userData.plume)) return;
  const rec = _buildRec;
  rec.meshes.push(node);
  rec.orig.push(mat);
  const k = _carryIndex.get(node);
  rec.clones.push(k !== undefined && _carryOrig[k] === mat ? _carryClone[k] : null);
}

function buildRecord(group, rec) {
  // Re-reading the tree must not throw the warm away: a mesh whose authored material is still the
  // same one we cloned keeps its clone. Only genuinely new or retargeted meshes allocate.
  _carryIndex.clear();
  _carryOrig.length = 0;
  _carryClone.length = 0;
  for (let i = 0; i < rec.meshes.length; i += 1) {
    if (!rec.clones[i]) continue;
    _carryIndex.set(rec.meshes[i], _carryOrig.length);
    _carryOrig.push(rec.orig[i]);
    _carryClone.push(rec.clones[i]);
  }
  rec.meshes.length = 0;
  rec.orig.length = 0;
  rec.clones.length = 0;
  _buildRec = rec;
  try {
    group.traverse(collectFlashMesh);
  } finally {
    // Drop the references so the scratch never keeps a dead hull's meshes alive.
    _buildRec = null;
    _carryIndex.clear();
    _carryOrig.length = 0;
    _carryClone.length = 0;
  }
}

function swapIn(group, rec) {
  // The tree is re-read on every flash start, not just when it looks broken: a warm can run
  // before the authored body lands (bind time), and an authored commit, a LOD family swap, a
  // pooled-hardware seam or a later-attached part can change what is under this group. Reading
  // it here costs a traversal on the two frames a flash is live and keeps the clones already
  // warmed, so the flash never silently stops landing and a first hit still allocates nothing.
  buildRecord(group, rec);
  for (let i = 0; i < rec.meshes.length; i += 1) {
    let clone = rec.clones[i];
    if (!clone) {
      clone = cloneMaterialPreservingShaderHooks(rec.orig[i]);
      clone.userData = { ...(rec.orig[i].userData || {}), sfHitFlashClone: true };
      rec.clones[i] = clone;
    }
    rec.meshes[i].material = clone;
  }
  rec.active = true;
}

function swapOut(rec) {
  for (let i = 0; i < rec.meshes.length; i += 1) {
    const mesh = rec.meshes[i];
    if (rec.clones[i] && (mesh.material === rec.clones[i] || mesh.material?.userData?.sfHitFlashClone === true)) {
      mesh.material = rec.orig[i];
    }
  }
  rec.active = false;
}

function paint(rec, level, rgb = null) {
  const flash = level * HULL_FLASH_INTENSITY;
  const r = rgb ? rgb[0] : FLASH_R;
  const g = rgb ? rgb[1] : FLASH_G;
  const b = rgb ? rgb[2] : FLASH_B;
  for (let i = 0; i < rec.clones.length; i += 1) {
    const clone = rec.clones[i];
    if (!clone || rec.meshes[i].material !== clone) continue;
    const base = rec.orig[i];
    const authoredIntensity = base.emissiveIntensity;
    // Three uploads color times intensity. Add in that linear space so the authored
    // intensity scales its own glow and cannot amplify the flash.
    clone.emissive.setRGB(
      base.emissive.r * authoredIntensity + r * flash,
      base.emissive.g * authoredIntensity + g * flash,
      base.emissive.b * authoredIntensity + b * flash,
    );
    clone.emissiveIntensity = 1;
  }
}

/**
 * Per-entity renderer pass. `group` is the entity's mesh group, `now` is sim seconds.
 * Returns the flash level applied (0 when idle) so callers/tests can read it.
 */
export function syncHullHitFlash(entityId, group, now, reducedFlash = false, book = hullHitFlashBook) {
  if (!group || entityId == null) return 0;
  // The rank-up flare rides the same pass: while it lives, the brighter of the two levels
  // paints in the flare's family colour; otherwise the warm combat colour stands.
  const rank = rankUpFlareState(entityId, now, reducedFlash);
  const level = Math.max(book.level(entityId, now, reducedFlash), rank ? rank.level : 0);
  let rec = records.get(group);
  if (level <= 0) {
    if (rec && rec.active) swapOut(rec);
    return 0;
  }
  if (!rec) {
    rec = { meshes: [], orig: [], clones: [], active: false };
    records.set(group, rec);
  }
  if (!rec.active) {
    swapIn(group, rec);
  }
  paint(rec, level, rank ? rank.rgb : null);
  return level;
}

/**
 * Pre-warm a group's flash record: builds the WeakMap entry and pre-allocates every material
 * clone once, without swapping any mesh material and leaving the record inactive. The first
 * combat hit then costs zero material clones — the clone is already warm on the shelf.
 */
export function warmHullHitFlash(group) {
  if (!group) return 0;
  let rec = records.get(group);
  if (!rec) {
    rec = { meshes: [], orig: [], clones: [], active: false };
    records.set(group, rec);
  }
  // Re-read the tree and keep the clones that still match: a later warm (after an authored
  // commit, a LOD swap, or a part attached by an upgrade) warms the new hierarchy instead of
  // trusting a stale snapshot. A live flash owns the materials while it is on, so the record is
  // left alone until it swaps back out.
  if (!rec.active) buildRecord(group, rec);
  for (let i = 0; i < rec.meshes.length; i += 1) {
    if (!rec.clones[i]) {
      const clone = cloneMaterialPreservingShaderHooks(rec.orig[i]);
      clone.userData = { ...(rec.orig[i].userData || {}), sfHitFlashClone: true };
      rec.clones[i] = clone;
    }
  }
  return rec.meshes.length;
}

/** Test/inspection hook: how many meshes of a group the flash would touch. */
export function hullFlashMeshCount(group) {
  const rec = { meshes: [], orig: [], clones: [] };
  buildRecord(group, rec);
  return rec.meshes.length;
}
