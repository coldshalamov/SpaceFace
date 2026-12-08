import { Frustum, Matrix4 } from 'three';

// Draw census: how many draws a frame submits, by pass, by category and by quality preset
// (uf.unified-frame step R2-2). It sets the brief's k, the factor by which batching can cut
// submission: k = draws / distinct (geometry, material) keys, per category.
//
// Two readings, both free of any change to what is drawn:
//   passes      each pass the compositor makes is lapped by reading
//               renderer.info.render.calls/triangles after it, so a pass's number is what GL really
//               submitted (shadow-map casters ride inside the pass that triggered them).
//   categories  a SAMPLED walk of the scene graph (every `sampleEvery` frames, never per frame)
//               that counts the draws each kind of body would make, how many are distinct, how
//               many are already instanced, and how many cast shadows.
//
// Read it with `globalThis.__sfDrawCensus()` (or `.reset()`); totals are per frame, per preset.

export const DRAW_CATEGORIES = Object.freeze([
  'hull', 'rock', 'projectile', 'pickup', 'wreck', 'station', 'vfx', 'backdrop', 'other',
]);

const DRAW_CATEGORY_SET = new Set(DRAW_CATEGORIES);

const KIND_TO_CATEGORY = new Map([
  ['ship', 'hull'],
  ['drone', 'hull'],
  ['freighter', 'hull'],
  ['fauna', 'hull'],
  ['machine', 'hull'],
  ['hull', 'hull'],
  ['player', 'hull'],
  ['enemy', 'hull'],
  ['npc', 'hull'],
  ['fighter', 'hull'],
  ['cruiser', 'hull'],
  ['frigate', 'hull'],
  ['craft', 'hull'],
  ['rover', 'hull'],
  ['swarm', 'hull'],
  ['asteroid', 'rock'],
  ['rock', 'rock'],
  ['boulder', 'rock'],
  ['pebble', 'rock'],
  ['ore', 'rock'],
  ['slag', 'rock'],
  ['projectile', 'projectile'],
  ['mine', 'projectile'],
  ['vectormine', 'projectile'],
  ['bomb', 'projectile'],
  ['charge', 'projectile'],
  ['massSeed', 'projectile'],
  ['massseed', 'projectile'],
  ['masslineSnareAnchor', 'projectile'],
  ['masslinesnareanchor', 'projectile'],
  ['missile', 'projectile'],
  ['torpedo', 'projectile'],
  ['bolt', 'projectile'],
  ['beam', 'projectile'],
  ['pickup', 'pickup'],
  ['payload', 'pickup'],
  ['pod', 'pickup'],
  ['cargo', 'pickup'],
  ['crate', 'pickup'],
  ['loot', 'pickup'],
  ['salvage', 'pickup'],
  ['wreck', 'wreck'],
  ['debris', 'wreck'],
  ['hulk', 'wreck'],
  ['shard', 'wreck'],
  ['fragment', 'wreck'],
  ['station', 'station'],
  ['place', 'station'],
  ['gate', 'station'],
  ['beacon', 'station'],
  ['prop', 'station'],
  ['scenario-prop', 'station'],
  ['machineProp', 'station'],
  ['machineprop', 'station'],
  ['alienGrowth', 'station'],
  ['aliengrowth', 'station'],
  ['landmark', 'station'],
  ['arena', 'station'],
  ['structure', 'station'],
  ['hall', 'station'],
  ['foundry', 'station'],
  ['dock', 'station'],
  ['vfx', 'vfx'],
  ['fx', 'vfx'],
  ['particle', 'vfx'],
  ['decal', 'vfx'],
  ['trail', 'vfx'],
  ['spark', 'vfx'],
  ['shield', 'vfx'],
  ['backdrop', 'backdrop'],
  ['skybox', 'backdrop'],
  ['starfield', 'backdrop'],
  ['planet', 'backdrop'],
  ['nebula', 'backdrop'],
  ['sun', 'backdrop'],
  ['atmosphere', 'backdrop'],
]);

const _frustum = new Frustum();
const _projScreen = new Matrix4();

const CATEGORY_RULES = [
  ['projectile', /(bolt|projectile|missile|torpedo|shell|slug|beam)/i],
  ['vfx', /(vfx|particle|spark|flash|smoke|trail|glow|ring|ribbon|decal|wake|shield|sprite|plume|exhaust|burst|ember)/i],
  ['pickup', /(pickup|chip|credit|cargo|crate|loot|salvage)/i],
  ['wreck', /(wreck|debris|shard|chunk|fragment)/i],
  ['rock', /(asteroid|rock|boulder|pebble|slag|ore)/i],
  ['station', /(station|dock|gate|hall|foundry|arena|floor|wall|structure|prop)/i],
  ['backdrop', /(backdrop|spacebackground|skybox|starfield|nebula|planet|sun|atmosphere|deep.?field|far)/i],
  ['hull', /(ship|hull|fighter|drone|frigate|cruiser|player|enemy|npc|swarm|rover|craft)/i],
];

function categoryFromTag(tag) {
  const direct = KIND_TO_CATEGORY.get(tag);
  if (direct) return direct;
  const byLower = KIND_TO_CATEGORY.get(tag.toLowerCase());
  if (byLower) return byLower;
  for (let i = 0; i < CATEGORY_RULES.length; i++) {
    if (CATEGORY_RULES[i][1].test(tag)) return CATEGORY_RULES[i][0];
  }
  return null;
}

/** One category label for a drawable: nearest tagged ancestor first, name regex fallback last. */
export function classifyDrawable(object) {
  for (let cur = object; cur; cur = cur.parent) {
    const data = cur.userData;
    if (!data) continue;
    if (typeof data.sfCategory === 'string' && data.sfCategory) {
      if (DRAW_CATEGORY_SET.has(data.sfCategory)) return data.sfCategory;
      const fromExplicit = categoryFromTag(data.sfCategory);
      if (fromExplicit) return fromExplicit;
    }
    const tag = typeof data.kind === 'string' && data.kind
      ? data.kind
      : (typeof data.entityType === 'string' && data.entityType ? data.entityType : null);
    if (tag) {
      const fromTag = categoryFromTag(tag);
      if (fromTag) return fromTag;
    }
    if (data.asteroidInstancePool === true) return 'rock';
    if (data.spacefaceWeaponBoltPool === true) return 'projectile';
    if (data.deepFieldRecipeId != null || data.assetId === 'SPACE_BACKGROUND') return 'backdrop';
    if (data.floorMarksSystem === true) return 'vfx';
  }
  for (let cur = object; cur; cur = cur.parent) {
    const name = cur.name;
    if (!name) continue;
    for (let i = 0; i < CATEGORY_RULES.length; i++) {
      if (CATEGORY_RULES[i][1].test(name)) return CATEGORY_RULES[i][0];
    }
  }
  return 'other';
}

export function isDrawCensusQueryArmed(search = typeof location !== 'undefined' && location ? location.search : '') {
  if (typeof search !== 'string' || !search) return false;
  try {
    const value = new URLSearchParams(search).get('drawcensus');
    return value != null && value !== '0' && value !== 'false';
  } catch (_) {
    return false;
  }
}

function emptyCategory() {
  return { draws: 0, keys: new Set(), instanced: 0, casters: 0, samples: 0 };
}

function emptyPreset() {
  return { frames: 0, passes: new Map(), categories: new Map(), sampledFrames: 0 };
}

function visibleMaterialCount(object) {
  const material = object.material;
  if (!Array.isArray(material)) return material.visible === false ? 0 : 1;
  const groups = object.geometry && object.geometry.groups;
  if (groups && groups.length) {
    let n = 0;
    for (let i = 0; i < groups.length; i++) {
      const g = groups[i];
      const m = g && material[g.materialIndex];
      if (g && g.count > 0 && m && m.visible !== false) n++;
    }
    return n;
  }
  let n = 0;
  for (let i = 0; i < material.length; i++) {
    const m = material[i];
    if (m && m.visible !== false) n++;
  }
  return n;
}

function resourceId(resource) {
  if (!resource) return 'none';
  if (typeof resource.id === 'number') return resource.id;
  return resource.uuid != null ? resource.uuid : 'none';
}

function drawKey(geometry, material) {
  if (!Array.isArray(material)) {
    const gId = geometry ? (typeof geometry.id === 'number' ? geometry.id : null) : -1;
    const mId = typeof material.id === 'number' ? material.id : null;
    if (gId !== null && mId !== null && gId >= -1 && gId < 0x3ffffff && mId >= 0 && mId < 0x3ffffff) {
      return (gId + 1) * 0x4000000 + (mId + 1);
    }
    return `${resourceId(geometry)}|${resourceId(material)}`;
  }
  let key = `${resourceId(geometry)}|`;
  for (let i = 0; i < material.length; i++) {
    const m = material[i];
    key += (m ? resourceId(m) : '-') + ',';
  }
  return key;
}

/**
 * @param {{ sampleEvery?: number, getPreset?: () => string, armed?: boolean }} [options]
 */
export function createDrawCensus(options = {}) {
  const sampleEvery = Math.max(1, (options.sampleEvery | 0) || 30);
  const getPreset = typeof options.getPreset === 'function' ? options.getPreset : () => 'unknown';
  const byPreset = new Map();
  let frameCounter = 0;
  let current = null;
  let framePasses = new Map();
  let lapCalls = 0;
  let lapTris = 0;
  let lapFrame = -1;
  let walkArmed = options.armed === true;

  function presetRow(label) {
    let row = byPreset.get(label);
    if (!row) { row = emptyPreset(); byPreset.set(label, row); }
    return row;
  }

  function activeRow() {
    let label = 'unknown';
    try { label = String(getPreset() || 'unknown'); } catch (_) { /* label only */ }
    if (!current || current.label !== label) current = { label, row: presetRow(label) };
    return current.row;
  }

  const api = {
    /** Open a frame. Returns true when this frame should also take the scene walk. */
    beginFrame() {
      if (!walkArmed) return false;
      frameCounter++;
      framePasses.clear();
      activeRow();
      return walkArmed && frameCounter % sampleEvery === 0;
    },

    /** Start reading laps: the next lap() is everything submitted since this call. */
    lapStart(renderer) {
      if (!walkArmed) return;
      const info = renderer && renderer.info && renderer.info.render;
      lapCalls = info ? info.calls : 0;
      lapTris = info ? info.triangles : 0;
      lapFrame = info && typeof info.frame === 'number' ? info.frame : -1;
    },

    /**
     * Attribute everything submitted since the previous lap/lapStart to pass `name`. No closures,
     * two number reads per pass. With info.autoReset on, the counters zero at every render(), so
     * the value read now is that render's own total (one render per lapped pass).
     */
    lap(renderer, name) {
      if (!walkArmed) return;
      const info = renderer && renderer.info && renderer.info.render;
      if (!info) return;
      const reset = renderer.info.autoReset === true;
      const frameNum = typeof info.frame === 'number' ? info.frame : -1;
      if (reset && frameNum >= 0 && frameNum === lapFrame) return;
      const calls = reset ? info.calls : info.calls - lapCalls;
      const tris = reset ? info.triangles : info.triangles - lapTris;
      lapCalls = info.calls;
      lapTris = info.triangles;
      lapFrame = frameNum;
      let slot = framePasses.get(name);
      if (!slot) { slot = { calls: 0, triangles: 0 }; framePasses.set(name, slot); }
      if (calls > 0) slot.calls += calls;
      if (tris > 0) slot.triangles += tris;
    },

    /** Fold the frame's pass counters into the running per-preset totals. */
    endFrame() {
      if (!walkArmed) return;
      const row = activeRow();
      row.frames++;
      for (const [name, slot] of framePasses) {
        let total = row.passes.get(name);
        if (!total) { total = { calls: 0, triangles: 0, frames: 0 }; row.passes.set(name, total); }
        total.calls += slot.calls;
        total.triangles += slot.triangles;
        total.frames++;
      }
    },

    /** Walk the visible scene once and tally draws, distinct keys, instancing and casters. */
    sampleScene(scene, camera) {
      if (!scene || typeof scene.traverseVisible !== 'function') return;
      const row = activeRow();
      row.sampledFrames++;
      let frustum = null;
      if (camera && camera.projectionMatrix && camera.matrixWorldInverse) {
        if (typeof camera.updateMatrixWorld === 'function') camera.updateMatrixWorld();
        _projScreen.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
        _frustum.setFromProjectionMatrix(_projScreen);
        frustum = _frustum;
      }
      const camLayers = camera && camera.layers && typeof camera.layers.test === 'function' ? camera.layers : null;
      const seen = new Map();
      scene.traverseVisible((object) => {
        if (!(object.isMesh || object.isPoints || object.isLine || object.isSprite) || !object.material) return;
        if (object.isInstancedMesh === true && !(object.count > 0)) return;
        if (camLayers && object.layers && !camLayers.test(object.layers)) return;
        const geometry = object.geometry;
        if (geometry && geometry.drawRange && geometry.drawRange.count === 0) return;
        const draws = visibleMaterialCount(object);
        if (draws === 0) return;
        if (frustum && object.frustumCulled !== false && object.matrixWorld) {
          if (object.isSprite) {
            if (!frustum.intersectsSprite(object)) return;
          } else if (object.boundingSphere !== undefined || (geometry && geometry.boundingSphere !== undefined)) {
            if (!frustum.intersectsObject(object)) return;
          }
        }
        const category = classifyDrawable(object);
        let cat = seen.get(category);
        if (!cat) { cat = emptyCategory(); seen.set(category, cat); }
        cat.draws += draws;
        cat.keys.add(drawKey(geometry, object.material));
        if (object.isInstancedMesh === true) cat.instanced += draws;
        if (object.castShadow === true) cat.casters += draws;
      });
      for (const [category, cat] of seen) {
        let total = row.categories.get(category);
        if (!total) {
          total = { draws: 0, distinctKeys: 0, instanced: 0, casters: 0, samples: 0 };
          row.categories.set(category, total);
        }
        total.draws += cat.draws;
        total.distinctKeys += cat.keys.size;
        total.instanced += cat.instanced;
        total.casters += cat.casters;
        total.samples++;
      }
    },

    /** Per-frame averages per preset, with k (draws per distinct key) for each category. */
    snapshot() {
      const out = {};
      for (const [label, row] of byPreset) {
        const passes = {};
        for (const [name, t] of row.passes) {
          passes[name] = {
            callsPerFrame: +(t.calls / Math.max(1, t.frames)).toFixed(1),
            trianglesPerFrame: Math.round(t.triangles / Math.max(1, t.frames)),
          };
        }
        const categories = {};
        let drawsTotal = 0; let keysTotal = 0;
        for (const [name, t] of row.categories) {
          const n = Math.max(1, row.sampledFrames);
          const draws = t.draws / n; const keys = t.distinctKeys / n;
          drawsTotal += draws; keysTotal += keys;
          categories[name] = {
            draws: +draws.toFixed(1),
            distinctKeys: +keys.toFixed(1),
            k: keys > 0 ? +(draws / keys).toFixed(2) : 0,
            instanced: +(t.instanced / n).toFixed(1),
            shadowCasters: +(t.casters / n).toFixed(1),
          };
        }
        out[label] = {
          frames: row.frames,
          sampledFrames: row.sampledFrames,
          passes,
          categories,
          sceneDraws: +drawsTotal.toFixed(1),
          sceneDistinctKeys: +keysTotal.toFixed(1),
          k: keysTotal > 0 ? +(drawsTotal / keysTotal).toFixed(2) : 0,
        };
      }
      return out;
    },

    arm(on = true) {
      walkArmed = Boolean(on);
      frameCounter = 0;
      framePasses.clear();
      lapFrame = -1;
      return walkArmed;
    },

    reset() { byPreset.clear(); current = null; frameCounter = 0; framePasses.clear(); lapFrame = -1; },
  };
  return api;
}
