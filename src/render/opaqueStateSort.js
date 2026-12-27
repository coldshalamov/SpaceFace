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
// receivers last (see markWideReceiver), then program. Inside a group of ordinary native
// unbatched opaque meshes, contiguous whole material runs order by nearest depth (equal minima
// keep material-run order), then by front-to-back distance within each run. Other groups keep
// program variant and material order, then distance, with original traversal order as the final
// tie-break (stable).
import { AdditiveBlending, LessEqualDepth, LessDepth, NoBlending, NormalBlending } from 'three';
import { SF_DEV } from '../core/devMode.js';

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

function isOrdinaryOpaqueHull(item) {
  const object = item.object, material = item.material;
  return item.__sfWide === 0 && object?.isMesh === true && object.isBatchedMesh !== true
    && object.isInstancedMesh !== true && object.isSkinnedMesh !== true
    && (item.materialVariant | 0) === 0 && !!material && material.transparent !== true
    && material.depthWrite !== false && material.depthTest !== false
    && material.stencilWrite !== true && !(material.alphaTest > 0);
}

function reverseItems(items, a, b) {
  while (a < b) { const swap = items[a]; items[a++] = items[b]; items[b--] = swap; }
}

// Within a state-sorted native opaque group, material runs are already contiguous. Order
// those whole runs by nearest depth so near hulls still reject farther fragments first.
function orderHullRuns(items, start, end) {
  for (let group = start; group < end;) {
    const first = items[group];
    const renderOrder = first.renderOrder, wide = first.__sfWide, program = first.__sfProgramKey;
    let groupEnd = group + 1;
    while (groupEnd < end) {
      const next = items[groupEnd];
      if (next.renderOrder !== renderOrder || next.__sfWide !== wide || next.__sfProgramKey !== program) break;
      groupEnd++;
    }
    if (wide === 0 && groupEnd - group > 1) {
      let runs = false, key = first.__sfMaterialKey, ok = isOrdinaryOpaqueHull(first);
      for (let i = group + 1; i < groupEnd && ok; i++) {
        if (!isOrdinaryOpaqueHull(items[i])) ok = false;
        else if (items[i].__sfMaterialKey !== key) runs = true;
      }
      if (ok && runs) {
        const prevId = group > start ? items[group - 1].material?.id : null;
        const nextId = groupEnd < end ? items[groupEnd].material?.id : null;
        let boundarySwitch = false;
        for (let i = group; i < groupEnd; i++) {
          const id = items[i].material.id;
          if (id === prevId || id === nextId) { boundarySwitch = true; break; }
        }
        if (!boundarySwitch) {
          for (let sorted = group; sorted < groupEnd;) {
            const runKey = items[sorted].__sfMaterialKey;
            let runEnd = sorted + 1, minZ = items[sorted].z;
            while (runEnd < groupEnd && items[runEnd].__sfMaterialKey === runKey) {
              if (items[runEnd].z < minZ) minZ = items[runEnd].z;
              runEnd++;
            }
            let insert = group;
            while (insert < sorted) {
              const priorKey = items[insert].__sfMaterialKey;
              let priorEnd = insert + 1, priorMin = items[insert].z;
              while (priorEnd < sorted && items[priorEnd].__sfMaterialKey === priorKey) {
                if (items[priorEnd].z < priorMin) priorMin = items[priorEnd].z;
                priorEnd++;
              }
              if (priorMin > minZ) break;
              insert = priorEnd;
            }
            if (insert < sorted) {
              reverseItems(items, insert, sorted - 1);
              reverseItems(items, sorted, runEnd - 1);
              reverseItems(items, insert, runEnd - 1);
            }
            sorted = runEnd;
          }
        }
      }
    }
    group = groupEnd;
  }
}

// The session proof, world-stills bench and frame sample read per-frame deltas. Counting only, the
// sorted order above never reads them. A program switch is one adjacent pair in the final list
// whose program ids differ (barrier draws included: binding a different program for one is still a
// bind). A material switch is one adjacent pair whose material ids differ. Distinct lit-world
// materials are built-in lit materials (the classes the flight program table binds lit surface
// programs to: standard, physical, lambert, phong, toon); distinct effect materials are
// ShaderMaterial/RawShaderMaterial or any unlit material. Only the opaque queue is counted here.
// Module-level because the renderer creates the sorter; the host reads the shared object.
// `passes` tags the same counts by the active render target (canvas, world colour, depth, shadow),
// so shadow/depth/colour passes are not collapsed into one undifferentiated sum.
//
// The two switch totals are the exception: every build keeps them, because the session proof a
// packaged game writes is scored on them. Running sums; readers take a difference across a frame.
export const opaqueSwitchCounts = { programs: 0, materials: 0 };

export const opaqueSortStats = SF_DEV ? {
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
} : null;

// Found by identity; kept out of the exported stats so serializing the stats never walks a render
// target. Capped because render targets are recreated on resize; the oldest bucket is dropped then.
const MAX_TRACKED_PASSES = 12;
const passTargets = SF_DEV ? [] : null;
const seenLitMaterials = SF_DEV ? new Set() : null;
const seenEffectMaterials = SF_DEV ? new Set() : null;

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
  if (!opaqueSortStats) return;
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
  const readRenderTarget = SF_DEV && renderer && typeof renderer.getRenderTarget === 'function'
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
    // Three recycles the same render items by traversal slot. Their last ranks are
    // hints only. Never reuse a key, a material, or membership across views.
    scratch.length = n;
    let free = 0;
    let ordered = true;
    for (let i = 0; i < n; i++) {
      const item = list[start + i];
      let rank = item.__sfOrder;
      item.__sfOrder = i;
      if (!(rank >= 0 && rank < n) || scratch[rank]) {
        // A new row, a shorter segment, or two old segments joined at a removed barrier.
        while (scratch[free]) free++;
        rank = free++;
        ordered = false;
      }
      // The second arrival of each adjacent pair checks it, including this
      // view's traversal tie-break. No extra validation walk on stable views.
      if (ordered && (
        (rank > 0 && scratch[rank - 1] && byState(scratch[rank - 1], item) > 0)
        || (rank + 1 < n && scratch[rank + 1] && byState(item, scratch[rank + 1]) > 0)
      )) ordered = false;
      scratch[rank] = item;
    }
    if (!ordered) scratch.sort(byState);
    for (let i = 0; i < n; i++) scratch[i].__sfOrder = i;
    orderHullRuns(scratch, 0, n);
    const offset = sky ? start - 1 : start;
    for (let i = 0; i < n; i++) {
      const item = scratch[i];
      list[offset + i] = item;
      scratch[i] = undefined;
    }
    if (sky) list[end - 1] = sky;
  }
  function opaqueStateSort(list) {
    // An unpatched three (node tests resolve node_modules/three) calls this as a comparator:
    // answer "equal", which is exactly the old traversal-order behaviour.
    if (!Array.isArray(list)) return 0;
    const props = renderer?.properties;
    let start = 0;
    const n = list.length;
    for (let i = 0; i < n; i++) {
      const item = list[i];
      const material = item.material;
      item.__sfProgramKey = programIdFor(props, material);
      if (isBarrier(material)) {
        sortRange(list, start, i);
        start = i + 1;
      } else {
        const data = material.userData;
        item.__sfWide = data?.sfWideReceiver ? (data.sfWideUnderlay ? 2 : 1) : 0;
        // A shared material may draw both an instanced bucket and a direct leaf.
        item.__sfMaterialKey = (item.materialVariant | 0) * 0x1000000 + (material.id & 0xffffff);
      }
    }
    sortRange(list, start, n);
    // Three's properties.get can create a binding, even at a barrier. Keep
    // resolution and ordering identical. This walk runs in every build and reads
    // only program keys and material ids; the rest of it is developer diagnosis.
    let switches = 0, materialSwitches = 0, prevProgram = 0, prevMaterialId = null;
    if (SF_DEV) {
      seenLitMaterials.clear();
      seenEffectMaterials.clear();
    }
    for (let i = 0; i < n; i++) {
      const item = list[i];
      const program = item.__sfProgramKey;
      if (i > 0 && program !== prevProgram) switches++;
      prevProgram = program;
      const material = item.material;
      const materialId = material ? material.id : null;
      if (i > 0 && materialId !== prevMaterialId) materialSwitches++;
      prevMaterialId = materialId;
      if (SF_DEV && material) {
        if (isLitWorldMaterial(material)) seenLitMaterials.add(materialId);
        else seenEffectMaterials.add(materialId);
      }
    }
    opaqueSwitchCounts.programs += switches;
    opaqueSwitchCounts.materials += materialSwitches;
    if (!SF_DEV) return;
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
function transparentKey(props, material) {
  return isCommutativeAdditive(material) ? programIdFor(props, material) : null;
}

function byTransparentState(a, b, keyA = a.__sfProgramKey, keyB = b.__sfProgramKey) {
  if (a.groupOrder !== b.groupOrder) return a.groupOrder - b.groupOrder;
  if (a.renderOrder !== b.renderOrder) return a.renderOrder - b.renderOrder;
  if (keyA === null) return keyB === null ? (b.z - a.z) || (a.id - b.id) : -1;
  if (keyB === null) return 1;
  return (keyA - keyB) || ((a.material.id | 0) - (b.material.id | 0)) || (a.id - b.id);
}

export function createTransparentStateSort(renderer) {
  function transparentStateSort(list, b) {
    const props = renderer?.properties;
    // Unpatched Three calls a pairwise comparator and supplies no queue.
    if (!Array.isArray(list)) return byTransparentState(list, b,
      transparentKey(props, list.material), transparentKey(props, b.material));
    for (let i = 0; i < list.length; i++) {
      const item = list[i];
      item.__sfProgramKey = transparentKey(props, item.material);
    }
    list.sort(byTransparentState);
  }
  transparentStateSort.sortsWholeList = true;
  return transparentStateSort;
}

export const __test = { isBarrier, isCommutativeAdditive, isLitWorldMaterial };
