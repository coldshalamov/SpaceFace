import { cloneMaterialPreservingShaderHooks } from '../materialClone.js';
import { stationLoadingWork } from '../infrastructureMotion.js';
import { worldNowFor } from '../worldFrame.js';

// Readability on released station windows and berth lamps. This owner changes only the
// emissive strength of the station's own named mesh surfaces; it creates no geometry, lamps,
// motion or simulation state. Emission is independent of the sun, as real self-lit glass is.
const SURFACE = /(?:^|_)(?:Lights_(?:Warm|Cyan)|HOOK_NAV_(?:PORT|STARBOARD))$/;
export const STATION_NIGHT_STATION_CAP = 16;
export const STATION_NIGHT_SURFACE_CAP = 64;
export const STATION_NIGHT_REFRESH_S = 1;
// A settled station root is walked in full ever more rarely (1, 2, 4 ... 16 s); a change to its
// graft key (direct children, their child counts, the authored asset state) walks it at once.
export const STATION_NIGHT_FULL_SCAN_MAX_S = 16;
export const STATION_NIGHT_GAIN = 1.35;
// The trade hub's cyan wayfinding is continuous curved geometry. At full emission bloom merges it
// into one target-like ring around the docking hub; held just above the bloom floor its separate
// lamp fixtures read as station lights instead. Warm windows and nav lamps keep the readability gain.
export const STATION_NIGHT_CYAN_INTENSITY = 1.2;

// Cheap structural fingerprint of a station root: its direct children, their child counts and
// their authored-asset load state (partsLibrary's boundary lifecycle). An authored model grafted
// under the root, or swapped in under one of its children, changes it.
function graftKey(root) {
  const kids = root.children;
  if (!kids) return 0;
  let key = kids.length;
  for (let i = 0; i < kids.length; i++) {
    const kid = kids[i];
    const grand = kid && kid.children;
    const asset = kid && kid.userData && kid.userData.authoredAssetState;
    key = (Math.imul(key, 31) + (grand ? grand.length : 0) + 1) | 0;
    if (typeof asset === 'string') key = (Math.imul(key, 31) + asset.length + asset.charCodeAt(asset.length - 1)) | 0;
  }
  return key;
}

// Match the fused lens quadrants used by StationBerthLightLayer. Keep the
// original geometry, UVs, maps and shader hooks. Only dim the existing mask.
function bindBerthLamps(material, levels) {
  const compile = material.onBeforeCompile;
  const key = material.customProgramCacheKey();
  material.customProgramCacheKey = () => key + '|berth-load';
  material.onBeforeCompile = function(shader, renderer) {
    compile.call(this, shader, renderer);
    shader.uniforms.uBerthLevels = { value: levels };
    shader.vertexShader = 'uniform vec4 uBerthLevels; varying float vBerthLevel;\n' +
      shader.vertexShader.replace('#include <begin_vertex>', `
        #include <begin_vertex>
        vBerthLevel = position.z < 0.0
          ? (position.x > 0.0 ? uBerthLevels.x : uBerthLevels.y)
          : (position.x < 0.0 ? uBerthLevels.z : uBerthLevels.w);
      `);
    shader.fragmentShader = 'varying float vBerthLevel;\n' +
      shader.fragmentShader.replace('#include <emissivemap_fragment>', `
        #include <emissivemap_fragment>
        totalEmissiveRadiance *= vBerthLevel;
      `);
  };
}

function updateBerthLamps(slot, now, reduced, approach) {
  const work = stationLoadingWork(slot.root);
  const bearing = work?.localBearing;
  const span = bearing == null ? -1 : Math.sin(bearing) < 0
    ? (Math.cos(bearing) > 0 ? 0 : 1) : (Math.cos(bearing) < 0 ? 2 : 3);
  for (let i = 0; i < 4; i++) {
    const idle = reduced ? 0.74 : 0.74 + 0.035 * Math.sin(now * 0.65 - i * 1.57);
    const load = i === span ? work.pose.reach01 : 0;
    slot.levels[i] = idle + (1 - idle) * Math.max(load, approach?.[i] || 0);
  }
}

export class StationNightLightLayer {
  constructor() {
    this.slots = new Map();
    this.epoch = 0;
    this.sector = null;
    this.activeSlot = null;
    this.visit = (node) => this._visit(node);
    this.created = 0;
    this._known = [];
  }
  _visit(node) {
    const slot = this.activeSlot;
    if (!slot || !node?.isMesh || Array.isArray(node.material)) return;
    const mat = node.material;
    const berth = (mat?.userData?.spacefaceAuthoredMaterialName || mat?.name) === 'Material_Emissive_Amber_floodlamp';
    if (!berth && !SURFACE.test(node.name || '')) return;
    const previous = slot.surfaces.get(node);
    if (previous && node.material === previous.clone) return;
    if (previous) { previous.clone.dispose(); slot.surfaces.delete(node); }
    const original = node.material;
    if (!original?.emissive?.isColor || !Number.isFinite(original.emissiveIntensity)
      || original.emissive.getHex() === 0 || typeof original.clone !== 'function'
      || slot.surfaces.size >= STATION_NIGHT_SURFACE_CAP) return;
    const clone = cloneMaterialPreservingShaderHooks(original);
    if (berth) {
      slot.levels ??= new Float32Array(4);
      bindBerthLamps(clone, slot.levels);
    } else if (/(?:^|_)Lights_Cyan$/.test(node.name || '')) {
      clone.emissive.setRGB(1, 0.54, 0.2);
      clone.emissiveIntensity = Math.min(original.emissiveIntensity, STATION_NIGHT_CYAN_INTENSITY);
    } else {
      clone.emissiveIntensity = original.emissiveIntensity + Math.min(Math.max(0, 5 - original.emissiveIntensity), original.emissiveIntensity * (STATION_NIGHT_GAIN - 1));
    }
    node.material = clone;
    slot.surfaces.set(node, { original, clone });
    this.created++;
  }
  // Re-assert the clones on the surfaces this slot already owns (another owner may have swapped a
  // material). Bounded by STATION_NIGHT_SURFACE_CAP; no tree walk.
  _revisit(slot) {
    const known = this._known;
    known.length = 0;
    for (const node of slot.surfaces.keys()) known.push(node);
    this.activeSlot = slot;
    for (let i = 0; i < known.length; i++) this._visit(known[i]);
    this.activeSlot = null;
    known.length = 0;
  }
  _release(slot) {
    for (const [mesh, row] of slot.surfaces) {
      if (mesh.material === row.clone) mesh.material = row.original;
      row.clone.dispose();
    }
    slot.surfaces.clear();
  }
  update(stations, state, berths) {
    const sector = state?.world?.currentSectorId ?? null;
    if (sector !== this.sector) { this.clear(); this.sector = sector; }
    const now = Number.isFinite(worldNowFor(state)) ? worldNowFor(state) : 0;
    const epoch = ++this.epoch;
    let admitted = 0;
    for (let i = 0; i < stations.length && admitted < STATION_NIGHT_STATION_CAP; i++) {
      const entity = stations[i], root = entity?.view?.root;
      if (!entity || entity.type !== 'station' || entity.alive === false || !root?.traverse) continue;
      if (sector && entity.data?.sectorId && entity.data.sectorId !== sector) continue;
      let slot = this.slots.get(entity);
      if (root.visible === false) {
        if (slot?.root === root) slot.seen = epoch;
        continue;
      }
      if (slot && slot.root !== root) { this._release(slot); this.slots.delete(entity); slot = null; }
      if (!slot) {
        slot = { root, surfaces: new Map(), seen: epoch, nextScan: -Infinity, nextFull: -Infinity,
          fullEvery: STATION_NIGHT_REFRESH_S, key: -1, asset: undefined };
        this.slots.set(entity, slot);
      }
      slot.seen = epoch;
      admitted++;
      // Authored GLBs can graft under a retained station root after its first frame. Once a
      // second, check the root's graft key and re-assert the owned surfaces; walk the whole tree
      // only when the key moved or the settled back-off interval ran out.
      if (now >= slot.nextScan || now < slot.nextScan - STATION_NIGHT_REFRESH_S) {
        const key = graftKey(root);
        const asset = root.userData ? root.userData.authoredAssetState : undefined;
        const moved = key !== slot.key || asset !== slot.asset;
        if (moved || now >= slot.nextFull || now < slot.nextFull - slot.fullEvery) {
          const before = this.created;
          this.activeSlot = slot;
          root.traverse(this.visit);
          this.activeSlot = null;
          slot.fullEvery = moved || this.created !== before
            ? STATION_NIGHT_REFRESH_S
            : Math.min(STATION_NIGHT_FULL_SCAN_MAX_S, slot.fullEvery * 2);
          slot.nextFull = now + slot.fullEvery;
          slot.key = key;
          slot.asset = asset;
        } else {
          this._revisit(slot);
        }
        slot.nextScan = now + STATION_NIGHT_REFRESH_S;
      }
      if (slot.levels) updateBerthLamps(slot, now, state?.settings?.video?.motionReduce, berths?.approachFor(entity));
    }
    for (const [entity, slot] of this.slots) {
      if (slot.seen !== epoch) { this._release(slot); this.slots.delete(entity); }
    }
    return admitted;
  }
  clear() {
    for (const slot of this.slots.values()) this._release(slot);
    this.slots.clear();
    this.activeSlot = null;
  }
  dispose() { this.clear(); }
}
