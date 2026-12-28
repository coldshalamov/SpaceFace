// Left square: the machines' trim islands. Right square: full-resolution access
// panel for the vertical walls seen at nose range. One lookup per face.
import * as THREE from 'three';

export const FOUNDRY_NIGHT_STEEL_TEXTURE = 'assets/background/foundry-machine-trim.webp';
const SHEET_WIDTH = 2048, SHEET_HEIGHT = 1024;
// Leave the worn outer bleed of each island outside the sampled area.
const GUTTER_PX = 8;

/** Island ids, as rows carry them. */
export const STEEL = Object.freeze({
  rolled: 0, cheek: 1, cheekTagged: 2, cheekSide: 3, column: 4, strap: 5, flange: 6, rail: 7, foot: 8,
  tooth: 9, toothOchre: 10, hub: 11, ring: 12, spoke: 13, shutter: 14,
});

// [x, y, w, h] in px from the top left, then the face's own width : height, and whether it repeats along its length.
const ISLANDS = Object.freeze([
  [768, 768, 256, 256, 1, true],
  [0, 0, 256, 512, 1, false],
  [256, 0, 256, 512, 1, false],
  [512, 0, 256, 512, 1, false],
  [768, 0, 256, 512, 0.5, true],
  [0, 512, 512, 128, 9.6, false],
  [0, 640, 512, 128, 4, true],
  [0, 768, 512, 128, 4, true],
  [0, 896, 512, 128, 4, true],
  [512, 512, 128, 256, 1, false],
  [640, 512, 128, 256, 1, false],
  [768, 512, 256, 256, 1, false],
  [512, 768, 256, 128, 2.4, false],
  [512, 896, 256, 128, 4.3, false],
  [1024, 0, 1024, 1024, 1, true],
]);

/** The WU one repeat of the rolled plate covers, laid in hall space on every plain face. */
export const ROLLED_STEEL_PERIOD_WU = 60;

/** The island's inside, as texture [u, v, width, height] with v measured up from the bottom (Three flips the image). */
function insetRect([x, y, w, h]) {
  const pad = x === 1024 ? 3 : GUTTER_PX;
  return [(x + pad) / SHEET_WIDTH, 1 - (y + h - pad) / SHEET_HEIGHT,
    (w - 2 * pad) / SHEET_WIDTH, (h - 2 * pad) / SHEET_HEIGHT];
}

/** Sheet UV of a point on an island: `u` runs right and `down` runs down the face, both 0..1. */
export function steelSheetUv(island, u, down) {
  const [x, y, w, h] = insetRect(ISLANDS[island]);
  return [x + u * w, y + (1 - down) * h];
}

// The hall owns the full sheet. Freight uses grey while it loads. Equipment
// that also travels to other sectors can supply its own small standby map.
let hallSheet = null;
let greyTexel = null;
const wearers = new Map();
const grey = () => {
  if (!greyTexel) {
    greyTexel = new THREE.DataTexture(new Uint8Array([70, 72, 74, 255]), 1, 1);
    greyTexel.colorSpace = THREE.SRGBColorSpace;
    greyTexel.needsUpdate = true;
  }
  return greyTexel;
};

function forgetWearer({ target }) {
  wearers.delete(target);
  target.removeEventListener('dispose', forgetWearer);
}

/** Dress a long-lived material whose geometry carries `steelSheetUv` coordinates. */
export function wearSteelSheet(material, standby = grey) {
  material.map = hallSheet || standby();
  wearers.set(material, standby);
  material.addEventListener('dispose', forgetWearer);
  return material;
}

/** The hall's sheet has landed. Returns the call that takes it back off when the hall goes. */
export function publishSteelSheet(texture) {
  const dress = () => {
    for (const [material, standby] of wearers) material.map = hallSheet || standby();
  };
  hallSheet = texture;
  dress();
  return () => { if (hallSheet === texture) { hallSheet = null; dress(); } };
}

/** Lay a box-shaped geometry's faces on the sheet: one island for the top and bottom, one for the four sides. */
export function layBoxOnSheet(geometry, topIsland, sideIsland = topIsland) {
  geometry.computeBoundingBox();
  const { min, max } = geometry.boundingBox;
  const { position, normal } = geometry.attributes;
  const at = (axis, value) => (max[axis] - value) / (max[axis] - min[axis]);
  const uv = new Float32Array(position.count * 2);
  for (let i = 0; i < position.count; i++) {
    const top = Math.abs(normal.getY(i)) > 0.8;
    const across = !top && Math.abs(normal.getX(i)) > Math.abs(normal.getZ(i)) ? at('z', position.getZ(i)) : at('x', position.getX(i));
    uv.set(steelSheetUv(top ? topIsland : sideIsland, across, top ? at('z', position.getZ(i)) : at('y', position.getY(i))), i * 2);
  }
  return geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
}

const f = value => value.toFixed(6);
const vec = values => `vec${values.length}(${values.map(f).join(', ')})`;

/**
 * Vertex stage. `foundryIsland` is per instance on a box batch (top id, side id; w = 1) and per vertex on a mesh that
 * brings its own UVs (u, v, occlusion; w = 0). A geometry without the attribute reads (0, 0, 0, 1): plain rolled plate.
 */
export const steelSheetVertexPars = /* glsl */`
attribute vec4 foundryIsland;
varying vec2 foundryTrimUv;
varying vec4 foundryTrimRect;
varying vec2 foundryTrim; // x: 1 on a painted island, 0 on rolled plate; y: baked vertex occlusion
const vec4 foundryIslandRect[${ISLANDS.length}] = vec4[${ISLANDS.length}](${ISLANDS.map(row => vec(insetRect(row))).join(', ')});
const vec2 foundryIslandFit[${ISLANDS.length}] = vec2[${ISLANDS.length}](${ISLANDS.map(row => vec([row[4], row[5] ? 1 : 0])).join(', ')});
`;

/** Needs `foundrySteelUv` (hall space, in rolled periods) in scope. */
export const steelSheetVertex = /* glsl */`
  if (foundryIsland.w < 0.5) {
    foundryTrimRect = vec4(0.0, 0.0, 1.0, 1.0);
    foundryTrimUv = foundryIsland.xy;
    foundryTrim = vec2(1.0, foundryIsland.z);
  } else {
    bool topFace = abs(normal.y) > 0.5;
    int island = int((topFace ? foundryIsland.x : foundryIsland.y) * 255.0 + 0.5);
    foundryTrimRect = foundryIslandRect[island];
    foundryTrim = vec2(island == 0 ? 0.0 : 1.0, 1.0);
    if (island == 0) {
      foundryTrimUv = foundrySteelUv;
    } else {
      vec3 size = vec3(1.0);
      #ifdef USE_INSTANCING
        size = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
      #endif
      // Hall +X is screen left and +Z is screen up, so both run backwards across the picture.
      vec2 at = 0.5 - (topFace ? position.xz : abs(normal.x) > 0.5 ? position.zy : position.xy);
      vec2 extent = topFace ? size.xz : abs(normal.x) > 0.5 ? size.zy : size.xy;
      // A return at the end of a blast wall is a slim upright, never a
      // whole maintenance hatch squeezed into a strip.
      if (island == ${STEEL.shutter} && extent.x < extent.y * 0.43) {
        island = ${STEEL.column};
        foundryTrimRect = foundryIslandRect[island];
      }
      vec2 fit = foundryIslandFit[island];
      if (fit.x > 1.5 && extent.y > extent.x) { at = at.yx; extent = extent.yx; }
      float repeats = fit.y > 0.5 ? max(1.0, floor(extent.x / max(extent.y * fit.x, 0.001) + 0.5)) : 1.0;
      at = mix(vec2(0.0005), vec2(0.9995), at);
      foundryTrimUv = vec2(at.x * repeats, 1.0 - at.y);
    }
  }
`;

export const steelSheetFragmentPars = /* glsl */`
varying vec2 foundryTrimUv;
varying vec4 foundryTrimRect;
varying vec2 foundryTrim;
`;

const texel = (uv, rect) => `textureGrad(foundrySteel, ${rect}.xy + fract(${uv}) * ${rect}.zw, dFdx(${uv}) * ${rect}.zw, dFdy(${uv}) * ${rect}.zw).rgb`;
const ROLLED = 'mix(vec3(0.31), vec3(1.72), foundryTexel)';

/** One lookup: islands carry their own paint; rolled plate lifts and dirties the row's own colour. */
export const steelSheetAlbedo = /* glsl */`
  vec3 foundryTexel = ${texel('foundryTrimUv', 'foundryTrimRect')};
  diffuseColor.rgb = mix(diffuseColor.rgb * ${ROLLED}, foundryTexel * foundryTrim.y, foundryTrim.x);
`;

// Decimated rack corners share a bevel normal across three faces. On the
// tall posts even the side normals point mostly up, collapsing an entire
// wall to one scanline of an XZ projection. The source still has separate
// UV seams. Keep those hard edges in the room without changing the kit.
export function fitFoundryRack(model) {
  for (const mesh of model.children) {
    const { material, geometry } = mesh;
    const { position, uv, color } = geometry.attributes;
    if (!geometry.index || !uv || color || material.emissive?.getHex()) continue;
    const view = new THREE.BufferGeometry().setIndex(geometry.index).setAttribute('position', position);
    view.computeVertexNormals();
    // The decimator leaves a minute slope on flat plates. Give the two
    // halves the same light response and keep their normals compressible.
    const normal = view.attributes.normal;
    for (let i = 0; i < normal.count; i++) {
      if (Math.abs(normal.getX(i)) > 0.998) normal.setXYZ(i, Math.sign(normal.getX(i)), 0, 0);
      else if (Math.abs(normal.getY(i)) > 0.998) normal.setXYZ(i, 0, Math.sign(normal.getY(i)), 0);
      else if (Math.abs(normal.getZ(i)) > 0.998) normal.setXYZ(i, 0, 0, Math.sign(normal.getZ(i)));
    }
    mesh.geometry = view;
    const post = material.name === 'Material_Warning';
    if (!post && !material.name.startsWith('Material_Hull_')) continue;

    // Fit whole isolated quads only. Bevels and joined details keep the
    // ordinary steel projection, including when a later LOD changes topology.
    const indices = geometry.index.array;
    const uses = new Uint32Array(position.count);
    for (const id of indices) uses[id]++;
    const paint = new THREE.BufferAttribute(new Float32Array(position.count * 3), 3);
    for (let i = 0; i < position.count; i++) material.color.toArray(paint.array, 3 * i);
    const bounds = new THREE.Box2(), point = new THREE.Vector2(), ids = new Set();
    for (let i = 0; i + 5 < indices.length; i += 3) {
      ids.clear();
      for (let j = i; j < i + 6; j++) ids.add(indices[j]);
      if (ids.size !== 4) continue;
      let references = 0;
      bounds.makeEmpty();
      for (const id of ids) {
        references += uses[id];
        bounds.expandByPoint(point.fromBufferAttribute(uv, id));
      }
      const { min, max } = bounds;
      if (references !== 6 || max.x === min.x || max.y === min.y) continue;
      const lid = Math.abs(view.attributes.normal.getY(indices[i])) > 0.9;
      for (const id of ids) {
        const u = (uv.getX(id) - min.x) / (max.x - min.x);
        const down = (uv.getY(id) - min.y) / (max.y - min.y);
        const [s, t] = post
          ? steelSheetUv(STEEL.flange, down, 0.25 + 0.27 * u)
          : steelSheetUv(STEEL.shutter, u, lid ? 0.26 + 0.28 * down : 0.55 * down);
        // No extra attribute on the merged hall. Paint is below 1, lenses
        // are negative, so store half-texel coordinates above the paint.
        paint.setXY(id, 2 + Math.round(s * 4096) + material.color.r, 2 + Math.round(t * 4096) + material.color.g);
      }
      i += 3;
    }
    view.setAttribute('color', paint);
    mesh.material = { color: new THREE.Color(1, 1, 1) };
  }
}

// One worn return per shelf. Decode fitted paint before interpolation.
// The whole hall fits inside 64 rail lengths on either side of the origin.
export const freightSteelVertex = /* glsl */`
  foundrySteelUv = foundrySteelUv * vec2(${f(ROLLED_STEEL_PERIOD_WU / 46)}, ${f(ROLLED_STEEL_PERIOD_WU / 14.75)})
    + vec2(0.0, ${f(24.5 / 14.75)});
  #ifdef USE_COLOR
    if (vColor.r >= 2.0) {
      foundrySteelUv = vec2(65.0, 0.0) + (floor(vColor.rg) - 2.0) / 4096.0;
      vColor.rg = fract(vColor.rg);
    } else {
      // Exposed shoulders of the blue-black runner and channel catch wear.
      // Keep the recess, downward returns, lenses and coloured paint intact.
      // Work before interpolation so the existing bevel carries the edge.
      float steel = smoothstep(0.0, 0.008, min(vColor.r, vColor.b - vColor.r))
        * (1.0 - smoothstep(0.025, 0.055, vColor.g - vColor.r))
        * (1.0 - smoothstep(0.08, 0.16, vColor.g));
      float shoulder = max(0.0, dot(foundryFaceN, vec3(0.48, 0.8, 0.36)));
      vColor.rgb += vec3(0.102, 0.099, 0.089) * (steel * shoulder);
    }
  #endif
`;

export const freightSteelAlbedo = /* glsl */`
  const vec4 freightRail = ${vec(insetRect(ISLANDS[STEEL.rail]))};
  bool fitted = foundrySteelUv.x > 64.0;
  vec4 freightRect = fitted ? vec4(0.0, 0.0, 1.0, 1.0) : freightRail;
  vec3 rail = ${texel('foundrySteelUv', 'freightRect')};
  // The median steel texel is 0.045 linear. Keep the paint dark, letting
  // scoured edges show some bare metal even on black enamel.
  // The shutter occupies the lighter, right half of the sheet.
  diffuseColor.rgb = foundrySteelUv.x > 65.5
    ? diffuseColor.rgb * 0.18 + rail * (6.1 * diffuseColor.rgb + 0.09)
    : diffuseColor.rgb * 0.52 + rail * (5.0 * diffuseColor.rgb + 0.22);
`;

/**
 * A view of `geometry` for one batch: the same position, normal and index buffers, plus the batch's own island table.
 * A row names its islands in slots 8 (top) and 9 (sides).
 */
export function withSteelIslands(geometry, rows) {
  const view = new THREE.BufferGeometry();
  for (const [name, attribute] of Object.entries(geometry.attributes)) view.setAttribute(name, attribute);
  view.setIndex(geometry.index);
  const ids = new Uint8Array(rows.length * 4);
  rows.forEach((row, i) => ids.set([row[8] ?? 0, row[9] ?? 0, 0, 255], i * 4));
  view.setAttribute('foundryIsland', new THREE.InstancedBufferAttribute(ids, 4, true));
  view.boundingBox = geometry.boundingBox;
  view.boundingSphere = geometry.boundingSphere;
  view.name = geometry.name;
  return view;
}
