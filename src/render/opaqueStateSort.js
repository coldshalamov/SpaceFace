// State-sorted opaque draw list (render lead, 2026-11-20).
//
// The opaque list used to draw in raw scene-traversal order (`setOpaqueSort(() => 0)`), so
// consecutive draws kept switching shader program: ~62 program binds for ~100 draws a frame on
// the Helios belt. Every bind makes three re-send the camera block, the whole light block and every
// material uniform — the ~900 uniform calls a frame that made `setProgram` the largest single
// cost inside the scene draw. Engines sort the opaque queue by pipeline state (shader, then
// material) for exactly this reason; depth testing makes the order invisible on screen.
//
// Traversal order was load-bearing in a few places, so the sort is segmented instead of global:
// any draw whose result depends on what drew before it is a BARRIER and never moves, and only the
// ordinary draws between two barriers are reordered among themselves. Barriers:
//   - depth-only draws (colorWrite false): the station depth prepass is prepended before its
//     sources and must still precede them;
//   - draws that skip or do not write depth, use a non-default depth function, blend, or use stencil.
// The clip-space sky also splits the list, but can follow its next ordinary segment (see below).
// Within a segment: renderOrder (an author's "draw this big occluder first/last"), then wide
// receivers last (see markWideReceiver), then program, then program variant and material, then
// front-to-back distance (early depth rejection), with the original traversal
// order as the final tie-break (stable).
import { AdditiveBlending, LessEqualDepth, LessDepth, NoBlending, NormalBlending } from 'three';

function isBarrier(material) {
  return material.colorWrite === false
    || material.depthTest === false
    || material.depthWrite === false
    || material.stencilWrite === true
    || material.transparent === true
    || (material.blending != null && material.blending !== NormalBlending && material.blending !== NoBlending)
    || (material.depthFunc !== LessEqualDepth && material.depthFunc !== LessDepth);
}

// Only the deep-field triangle places every fragment at the clear depth (z = w).
// It can fill the holes left by opaque geometry without writing any depth itself.
// Keep the check on the actual render item, independent of scene group order.
function isFarSky(item) {
  if (!item.geometry?.userData?.deepFieldFullscreen) return false;
  const m = item.material;
  return m.depthTest === true && m.depthWrite === false && m.depthFunc === LessEqualDepth
    && m.colorWrite === true && !m.stencilWrite && !m.transparent && m.blending === NoBlending;
}

function isCommutativeAdditive(material) {
  return !!material && material.blending === AdditiveBlending && material.depthWrite === false;
}

/**
 * Flag a wide lit receiver (a deck plate run, a grout plane, an apron, a planet disc) so the
 * opaque sort draws it after every ordinary occluder in its segment. Such a surface lies under
 * the whole screen and carries an expensive lit shader; drawn first, every covered fragment is
 * shaded for nothing. Drawn last — still depth-tested LessEqual, so the picture is identical —
 * early depth rejection skips all but the visible pixels. This replaces the old hand-set
 * `renderOrder = 1` hacks on deck foundations. Barriers still never move, so a flagged surface
 * never crosses one.
 */
export function markWideReceiver(material, { underlay = false } = {}) {
  if (material) {
    material.userData = material.userData || {};
    material.userData.sfWideReceiver = true;
    material.userData.sfWideUnderlay = underlay;
  }
  return material;
}

function byState(a, b) {
  return (a.renderOrder - b.renderOrder) || (a.__sfWide - b.__sfWide) || (a.__sfProgramKey - b.__sfProgramKey)
    || (a.__sfMaterialKey - b.__sfMaterialKey) || (a.z - b.z) || (a.__sfOrder - b.__sfOrder);
}

// The session proof, world-stills bench and frame sample read per-frame deltas. Counting only, the
// sorted order above never reads them. A program switch is one adjacent pair in the final list
// whose program ids differ (barrier draws included: binding a different program for one is still a
// bind). A material switch is one adjacent pair whose material ids differ. Distinct lit-world
// materials are built-in lit materials (the classes the flight program table binds lit surface
// programs to: standard, physical, lambert, phong, toon); distinct effect materials are
// ShaderMaterial/RawShaderMaterial or any unlit material. The transparent comparator is pairwise
// and never sees the list, so it is not counted here.
// Module-level because the renderer creates the sorter; the host reads the shared object.
// `passes` tags the same counts by the active render target (canvas, world colour, depth, shadow),
// so shadow/depth/colour passes are not collapsed into one undifferentiated sum.
export const opaqueSortStats = {
  sorts: 0,
  draws: 0,
  switches: 0,
  materialSwitches: 0,
  litMaterials: 0,
  effectMaterials: 0,
  lastSwitches: 0,
  lastDraws: 0,
  lastMaterialSwitches: 0,
  lastLitMaterials: 0,
  lastEffectMaterials: 0,
  lastTarget: 'canvas',
  passes: [],
};

// Found by identity; kept out of the exported stats so serializing the stats never walks a render
// target. Capped because render targets are recreated on resize; the oldest bucket is dropped then.
const MAX_TRACKED_PASSES = 12;
const passTargets = [];
const seenLitMaterials = new Set();
const seenEffectMaterials = new Set();

function targetLabel(target) {
  if (!target) return 'canvas';
  const name = target.texture?.name || target.name || 'renderTarget';
  const width = Number.isFinite(target.width) ? target.width : 0;
  const height = Number.isFinite(target.height) ? target.height : 0;
  return `${name}:${width}x${height}`;
}

function passBucketFor(target) {
  const found = passTargets.indexOf(target);
  if (found !== -1) return opaqueSortStats.passes[found];
  if (passTargets.length >= MAX_TRACKED_PASSES) {
    passTargets.shift();
    opaqueSortStats.passes.shift();
  }
  passTargets.push(target);
  const bucket = {
    target: targetLabel(target),
    sorts: 0,
    draws: 0,
    switches: 0,
    materialSwitches: 0,
    litMaterials: 0,
    effectMaterials: 0,
    lastDraws: 0,
    lastSwitches: 0,
    lastMaterialSwitches: 0,
    lastLitMaterials: 0,
    lastEffectMaterials: 0,
  };
  opaqueSortStats.passes.push(bucket);
  return bucket;
}

export function isLitWorldMaterial(material) {
  return !!material && (
    material.isMeshStandardMaterial === true
    || material.isMeshPhysicalMaterial === true
    || material.isMeshLambertMaterial === true
    || material.isMeshPhongMaterial === true
    || material.isMeshToonMaterial === true
  );
}

export function resetOpaqueSortStats() {
  opaqueSortStats.sorts = 0;
  opaqueSortStats.draws = 0;
  opaqueSortStats.switches = 0;
  opaqueSortStats.materialSwitches = 0;
  opaqueSortStats.litMaterials = 0;
  opaqueSortStats.effectMaterials = 0;
  opaqueSortStats.lastSwitches = 0;
  opaqueSortStats.lastDraws = 0;
  opaqueSortStats.lastMaterialSwitches = 0;
  opaqueSortStats.lastLitMaterials = 0;
  opaqueSortStats.lastEffectMaterials = 0;
  opaqueSortStats.lastTarget = 'canvas';
  opaqueSortStats.passes.length = 0;
  passTargets.length = 0;
}

function programIdFor(props, material) {
  if (!props || typeof props.get !== 'function' || !material) return 0;
  const rec = props.get(material);
  const program = rec && rec.currentProgram;
  // A never-drawn material has no program yet: keep it at the end of its segment.
  return program && Number.isFinite(program.id) ? program.id : 0xfffff;
}

export function createOpaqueStateSort(renderer) {
  const props = renderer && renderer.properties;
  const readRenderTarget = renderer && typeof renderer.getRenderTarget === 'function'
    ? renderer.getRenderTarget : null;
  const scratch = [];
  function sortRange(list, start, end) {
    const n = end - start;
    if (!n) return;
    // A sky at the preceding boundary follows this segment only. This leaves
    // all other barriers (including stencil and depth-only prepasses) in place
    // and never moves an ordinary draw across a different ordinary draw group.
    const sky = start && isFarSky(list[start - 1]) ? list[start - 1] : null;
    if (n === 1) {
      if (sky) {
        list[start - 1] = list[start];
        list[start] = sky;
      }
      return;
    }
    scratch.length = n;
    for (let i = 0; i < n; i++) {
      const item = list[start + i];
      item.__sfOrder = i;
      const data = item.material.userData;
      item.__sfWide = data?.sfWideReceiver ? (data.sfWideUnderlay ? 2 : 1) : 0;
      // One material can draw as several program variants (instanced bucket and direct leaf):
      // keep each variant's draws together so they do not ping-pong between programs.
      item.__sfMaterialKey = (item.materialVariant | 0) * 0x1000000 + (item.material.id & 0xffffff);
      scratch[i] = item;
    }
    scratch.sort(byState);
    const offset = sky ? start - 1 : start;
    for (let i = 0; i < n; i++) list[offset + i] = scratch[i];
    if (sky) list[end - 1] = sky;
    scratch.length = 0;
  }
  function opaqueStateSort(list) {
    // An unpatched three (node tests resolve node_modules/three) calls this as a comparator:
    // answer "equal", which is exactly the old traversal-order behaviour.
    if (!Array.isArray(list)) return 0;
    let start = 0;
    const n = list.length;
    for (let i = 0; i < n; i++) {
      const item = list[i];
      item.__sfProgramKey = programIdFor(props, item.material);
      if (isBarrier(item.material)) {
        sortRange(list, start, i);
        start = i + 1;
      }
    }
    sortRange(list, start, n);
    let switches = 0, materialSwitches = 0, prevProgram = 0, prevMaterialId = null;
    seenLitMaterials.clear();
    seenEffectMaterials.clear();
    for (let i = 0; i < n; i++) {
      const item = list[i];
      const program = item.__sfProgramKey;
      if (i > 0 && program !== prevProgram) switches++;
      prevProgram = program;
      const material = item.material;
      const materialId = material ? material.id : null;
      if (i > 0 && materialId !== prevMaterialId) materialSwitches++;
      prevMaterialId = materialId;
      if (material) {
        if (isLitWorldMaterial(material)) seenLitMaterials.add(materialId);
        else seenEffectMaterials.add(materialId);
      }
    }
    const litMaterials = seenLitMaterials.size;
    const effectMaterials = seenEffectMaterials.size;
    const target = readRenderTarget ? readRenderTarget.call(renderer) : null;
    const bucket = passBucketFor(target);
    opaqueSortStats.sorts++;
    opaqueSortStats.draws += n;
    opaqueSortStats.switches += switches;
    opaqueSortStats.materialSwitches += materialSwitches;
    opaqueSortStats.litMaterials += litMaterials;
    opaqueSortStats.effectMaterials += effectMaterials;
    opaqueSortStats.lastSwitches = switches;
    opaqueSortStats.lastDraws = n;
    opaqueSortStats.lastMaterialSwitches = materialSwitches;
    opaqueSortStats.lastLitMaterials = litMaterials;
    opaqueSortStats.lastEffectMaterials = effectMaterials;
    opaqueSortStats.lastTarget = bucket.target;
    bucket.sorts++;
    bucket.draws += n;
    bucket.switches += switches;
    bucket.materialSwitches += materialSwitches;
    bucket.litMaterials += litMaterials;
    bucket.effectMaterials += effectMaterials;
    bucket.lastDraws = n;
    bucket.lastSwitches = switches;
    bucket.lastMaterialSwitches = materialSwitches;
    bucket.lastLitMaterials = litMaterials;
    bucket.lastEffectMaterials = effectMaterials;
  }
  // Read by the vendored WebGLRenderList.sort: hand over the whole list instead of a comparator.
  opaqueStateSort.sortsWholeList = true;
  opaqueStateSort.stats = opaqueSortStats;
  return opaqueStateSort;
}

/**
 * Transparent comparator that preserves exact back-to-front painter order for alpha-blended
 * surfaces while coalescing purely commutative AdditiveBlending (depthWrite:false) draws at the
 * same (groupOrder, renderOrder) by shader program and material. Strictly transitive weak order.
 */
export function createTransparentStateSort(renderer) {
  const props = renderer && renderer.properties;
  return function transparentStateSort(a, b) {
    if (a.groupOrder !== b.groupOrder) return a.groupOrder - b.groupOrder;
    if (a.renderOrder !== b.renderOrder) return a.renderOrder - b.renderOrder;
    const addA = isCommutativeAdditive(a.material) ? 1 : 0;
    const addB = isCommutativeAdditive(b.material) ? 1 : 0;
    if (addA !== addB) return addA - addB;
    if (addA === 1) {
      const progDiff = programIdFor(props, a.material) - programIdFor(props, b.material);
      if (progDiff !== 0) return progDiff;
      const matDiff = (a.material.id | 0) - (b.material.id | 0);
      if (matDiff !== 0) return matDiff;
      return a.id - b.id;
    }
    return (b.z - a.z) || (a.id - b.id);
  };
}

export const __test = { isBarrier, isCommutativeAdditive, isLitWorldMaterial };
