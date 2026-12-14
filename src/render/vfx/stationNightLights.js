import { cloneMaterialPreservingShaderHooks } from '../materialClone.js';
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
    if (!slot || !node?.isMesh || !SURFACE.test(node.name || '') || Array.isArray(node.material)) return;
    const previous = slot.surfaces.get(node);
    if (previous && node.material === previous.clone) return;
    if (previous) { previous.clone.dispose(); slot.surfaces.delete(node); }
    const original = node.material;
    if (!original?.emissive?.isColor || !Number.isFinite(original.emissiveIntensity)
      || original.emissive.getHex() === 0 || typeof original.clone !== 'function'
      || slot.surfaces.size >= STATION_NIGHT_SURFACE_CAP) return;
    const clone = cloneMaterialPreservingShaderHooks(original);
    if (/(?:^|_)Lights_Cyan$/.test(node.name || '')) {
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
  update(stations, state) {
    const sector = state?.world?.currentSectorId ?? null;
    if (sector !== this.sector) { this.clear(); this.sector = sector; }
    const now = Number.isFinite(worldNowFor(state)) ? worldNowFor(state) : 0;
    const epoch = ++this.epoch;
    let admitted = 0;
    for (let i = 0; i < stations.length && admitted < STATION_NIGHT_STATION_CAP; i++) {
      const entity = stations[i], root = entity?.view?.root;
      if (!entity || entity.type !== 'station' || entity.alive === false || !root?.traverse) continue;
      let slot = this.slots.get(entity);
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
