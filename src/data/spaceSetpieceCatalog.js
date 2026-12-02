// Measured zero-g setpiece catalog — exact LOD1 bounds from the authored place GLBs.
//
// Pure data + pure geometry. No Three.js, no DOM, no state: the same numbers answer in the
// simulation worker, the renderer, a Node validator and a test.
//
// The measurements come from `scripts/measure-space-setpieces.mjs` (GLB JSON chunk, LOD1_*
// subtree, normalized KHR_mesh_quantization values, node hierarchy applied). Both the dev
// (`assets/ships/parts/places/`) and release (`assets/ships/release/parts/places/`) copies of
// every listed asset exist; the release tree is what the runtime loads.
//
// `renderedSizeFor` reproduces `loadArenaAuthoredProps` exactly (src/render/arenaSets/
// stageDeckUtils.js): the longest raw axis is scaled to `fit`, the model is horizontally
// centred on the placement point, and its lowest point sits at `y`. `solidsForSetpiece`
// therefore emits collider footprints 1:1 with the drawn model instead of a guessed disc.

export const SPACE_SETPIECES = Object.freeze({
  place_ceres_second_measure_keel: Object.freeze({
    label: 'ship-breaker keel',
    file: 'place_ceres_second_measure_keel',
    min: Object.freeze([-17.497, -2.995, -4.997]),
    max: Object.freeze([17.497, 2.995, 4.995]),
    size: Object.freeze([34.994, 5.991, 9.992]),
    forwardAxis: 'x',
    defaultFit: 420,
    role: 'spine',
  }),
  place_ceres_second_measure_long_plate: Object.freeze({
    label: 'drydock long plate',
    file: 'place_ceres_second_measure_long_plate',
    min: Object.freeze([-17, -2.496, -27.497]),
    max: Object.freeze([17, 2.497, 27.498]),
    size: Object.freeze([34, 4.993, 54.995]),
    forwardAxis: 'z',
    defaultFit: 520,
    role: 'wall',
  }),
  place_ceres_second_measure_crossbeam: Object.freeze({
    label: 'drydock crossbeam',
    file: 'place_ceres_second_measure_crossbeam',
    min: Object.freeze([-17, -3, -27.497]),
    max: Object.freeze([17, 2.995, 27.497]),
    size: Object.freeze([34, 5.995, 54.994]),
    forwardAxis: 'z',
    defaultFit: 360,
    role: 'spine',
  }),
  place_sedna_ringworld_arc: Object.freeze({
    label: 'ringworld containment arc',
    file: 'place_sedna_ringworld_arc',
    min: Object.freeze([-0.601, -0.04, -1]),
    max: Object.freeze([1, 0.09, 1]),
    size: Object.freeze([1.601, 0.13, 2]),
    forwardAxis: 'z',
    defaultFit: 540,
    role: 'containment',
  }),
  place_phoebe_shard_sphere: Object.freeze({
    label: 'shard cluster',
    file: 'place_phoebe_shard_sphere',
    min: Object.freeze([-1.064, -1.11, -1.065]),
    max: Object.freeze([1.085, 1.09, 1.092]),
    size: Object.freeze([2.148, 2.2, 2.157]),
    forwardAxis: 'z',
    defaultFit: 120,
    role: 'shard',
  }),
  place_gate_jump_ring: Object.freeze({
    label: 'jump-ring gate',
    file: 'place_gate_jump_ring',
    min: Object.freeze([-9.498, -48.61, -50.65]),
    max: Object.freeze([9.498, 56.675, 50.65]),
    size: Object.freeze([18.995, 105.285, 101.3]),
    forwardAxis: 'z',
    defaultFit: 190,
    role: 'gate',
  }),
  place_interdiction_buoy: Object.freeze({
    label: 'interdiction buoy',
    file: 'place_interdiction_buoy',
    min: Object.freeze([-3.238, -2.2, -3.238]),
    max: Object.freeze([3.238, 2.832, 3.238]),
    size: Object.freeze([6.476, 5.032, 6.477]),
    forwardAxis: 'z',
    defaultFit: 52,
    role: 'buoy',
  }),
  place_sensor_mast: Object.freeze({
    label: 'sensor mast',
    file: 'place_sensor_mast',
    min: Object.freeze([-1.311, 0.002, -2.085]),
    max: Object.freeze([3.713, 12.824, 2.085]),
    size: Object.freeze([5.025, 12.822, 4.17]),
    forwardAxis: 'x',
    defaultFit: 96,
    role: 'mast',
  }),
  place_radiator_bank: Object.freeze({
    label: 'radiator bank',
    file: 'place_radiator_bank',
    min: Object.freeze([-8.96, 0, -1.2]),
    max: Object.freeze([8.96, 8.659, 1.2]),
    size: Object.freeze([17.92, 8.659, 2.4]),
    forwardAxis: 'x',
    defaultFit: 150,
    role: 'radiator',
  }),
  place_landmark_wreck_cathedral: Object.freeze({
    label: 'wreck cathedral',
    file: 'place_landmark_wreck_cathedral',
    min: Object.freeze([-310.415, -117.607, -199.769]),
    max: Object.freeze([324.176, 163.958, 169.46]),
    size: Object.freeze([634.591, 281.564, 369.229]),
    forwardAxis: 'x',
    defaultFit: 520,
    role: 'cathedral',
  }),
  place_aftermath_wreck_liner_bow_authored_down: Object.freeze({
    label: 'broken liner bow',
    file: 'place_aftermath_wreck_liner_bow_authored_down',
    min: Object.freeze([-34.502, -19.849, -34.054]),
    max: Object.freeze([34.501, 19.847, 34.054]),
    size: Object.freeze([69.003, 39.697, 68.107]),
    forwardAxis: 'x',
    defaultFit: 340,
    role: 'wreck',
  }),
  place_dead_hulk: Object.freeze({
    label: 'dead hulk',
    file: 'place_dead_hulk',
    min: Object.freeze([-27.6, -6.045, -7.661]),
    max: Object.freeze([27.6, 8.493, 7.293]),
    size: Object.freeze([55.2, 14.537, 14.954]),
    forwardAxis: 'x',
    defaultFit: 260,
    role: 'wreck',
  }),
  place_io_reach_wreck: Object.freeze({
    label: 'io-reach wreck',
    file: 'place_io_reach_wreck',
    min: Object.freeze([-0.76, 0, -1.32]),
    max: Object.freeze([0.6, 0.56, 0.4]),
    size: Object.freeze([1.36, 0.56, 1.72]),
    forwardAxis: 'z',
    defaultFit: 300,
    role: 'wreck',
  }),
  place_quiessence_freighter_c: Object.freeze({
    label: 'freighter hulk',
    file: 'place_quiessence_freighter_c',
    min: Object.freeze([-22.77, -2.229, -4.75]),
    max: Object.freeze([20.53, 6.775, 4.75]),
    size: Object.freeze([43.3, 9.004, 9.5]),
    forwardAxis: 'x',
    defaultFit: 320,
    role: 'wreck',
  }),
  place_rock_ice_monolith: Object.freeze({
    label: 'ice monolith',
    file: 'place_rock_ice_monolith',
    min: Object.freeze([-8.039, -8.645, -7.517]),
    max: Object.freeze([6.734, 9.366, 8.449]),
    size: Object.freeze([14.773, 18.011, 15.966]),
    forwardAxis: 'z',
    defaultFit: 110,
    role: 'ice',
  }),
  place_drill_platform_cold: Object.freeze({
    label: 'cold drill platform',
    file: 'place_drill_platform_cold',
    min: Object.freeze([-7.3, -6.2, -7.3]),
    max: Object.freeze([7.3, 3.945, 7.3]),
    size: Object.freeze([14.6, 10.145, 14.6]),
    forwardAxis: 'x',
    defaultFit: 170,
    role: 'platform',
  }),
  place_anvil_condensate_pod: Object.freeze({
    label: 'condensate pod',
    file: 'place_anvil_condensate_pod',
    min: Object.freeze([-2.119, -1.309, -1.309]),
    max: Object.freeze([2, 1.309, 1.309]),
    size: Object.freeze([4.12, 2.618, 2.618]),
    forwardAxis: 'x',
    defaultFit: 90,
    role: 'pod',
  }),
  place_slurry_tank: Object.freeze({
    label: 'slurry tank',
    file: 'place_slurry_tank',
    min: Object.freeze([-5.519, 0.003, -2.177]),
    max: Object.freeze([5.517, 6.298, 2.597]),
    size: Object.freeze([11.036, 6.295, 4.774]),
    forwardAxis: 'x',
    defaultFit: 120,
    role: 'tank',
  }),
  place_worklight_tower: Object.freeze({
    label: 'worklight tower',
    file: 'place_worklight_tower',
    min: Object.freeze([-1.498, 0, -1.498]),
    max: Object.freeze([1.498, 15.656, 1.498]),
    size: Object.freeze([2.996, 15.656, 2.996]),
    forwardAxis: 'x',
    defaultFit: 76,
    role: 'light',
  }),
});

export const SPACE_SETPIECE_IDS = Object.freeze(Object.keys(SPACE_SETPIECES));

export function spaceSetpiece(id) {
  return SPACE_SETPIECES[id] || null;
}

function finite(value, fallback = 0) {
  return Number.isFinite(value) ? value : fallback;
}

/**
 * Reproduce `loadArenaAuthoredProps`'s placement scale exactly.
 * Returns the model's drawn XZY size in WU and the scale factors that produced it.
 */
export function renderedSizeFor(id, options = {}) {
  const entry = SPACE_SETPIECES[id];
  if (!entry) return null;
  const fit = Number.isFinite(options.fit) && options.fit > 0 ? options.fit : entry.defaultFit;
  const maxHeight = Number.isFinite(options.maxHeight) && options.maxHeight > 0
    ? options.maxHeight : Infinity;
  const height = Number.isFinite(options.height) && options.height > 0 ? options.height : null;
  const raw = entry.size;
  const maxDim = Math.max(raw[0], raw[1], raw[2], 1e-4);
  let scale = fit / maxDim;
  let sy = height && raw[1] > 0 ? height / raw[1] : scale;
  if (raw[1] * sy > maxHeight && raw[1] > 0) {
    const clampRatio = maxHeight / (raw[1] * sy);
    sy *= clampRatio;
    if (!height) scale *= clampRatio;
  }
  return {
    width: raw[0] * scale,
    height: raw[1] * sy,
    depth: raw[2] * scale,
    scale,
    scaleY: sy,
  };
}

/** Axis-aligned footprint half extents of the drawn model, before yaw. */
export function footprintFor(id, options = {}) {
  const size = renderedSizeFor(id, options);
  if (!size) return null;
  return {
    hx: size.width / 2,
    hz: size.depth / 2,
    radius: Math.hypot(size.width, size.depth) / 2,
  };
}

function rotateOffset(lx, lz, yaw) {
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  return { x: lx * c + lz * s, z: -lx * s + lz * c };
}

function aabbHalf(hx, hz, yaw) {
  const c = Math.abs(Math.cos(yaw));
  const s = Math.abs(Math.sin(yaw));
  return { hx: hx * c + hz * s, hz: hx * s + hz * c };
}

function plateToy(id, x, z, yaw, halfWidth, halfDepth, extra = {}) {
  return {
    id,
    kind: 'plate',
    verb: 'bank',
    material: 'plate',
    hazardType: 'debris',
    solid: true,
    pos: { x, z },
    // foundryPlateShape turns this normal back into the plate's yaw.
    normal: { x: -Math.sin(yaw), z: Math.cos(yaw) },
    halfWidth,
    halfDepth,
    referenceRadius: Math.max(8, Math.min(halfWidth, halfDepth) * 0.45),
    radius: Math.hypot(halfWidth, halfDepth),
    levelBox: aabbHalf(halfWidth, halfDepth, yaw),
    ...extra,
  };
}

/**
 * Emit the static collider toys for one drawn setpiece.
 *
 * solidMode:
 *   'solid'    one OBB covering the drawn footprint (default).
 *   'disc'     one round hull (asteroid-like wrecks, spires, pods).
 *   'corridor' twin walls along the model's long axis, leaving `corridorWidth` WU open.
 *
 * Every toy carries `levelBox` (axis-aligned world footprint) so `tacticalAI` routes around
 * the body it actually is, and a stable id so `survivalArena` can persist it across waves.
 * `props` is the placement record for `loadArenaAuthoredProps`.
 */
export function solidsForSetpiece({
  id,
  file = null,
  x = 0,
  z = 0,
  yaw = 0,
  y = 0,
  fit = undefined,
  maxHeight = undefined,
  height = undefined,
  solidMode = 'solid',
  corridorWidth = 220,
  instance = null,
  kind = null,
  extra = null,
} = {}) {
  const entry = SPACE_SETPIECES[id];
  if (!entry) throw new Error(`unknown space setpiece: ${id}`);
  const size = renderedSizeFor(id, { fit, maxHeight, height });
  const footprint = footprintFor(id, { fit, maxHeight, height });
  const angle = finite(yaw, 0);
  const world = { x: finite(x), z: finite(z) };
  const placed = (lx, lz) => {
    const offset = rotateOffset(lx, lz, angle);
    return { x: world.x + offset.x, z: world.z + offset.z };
  };
  const prop = {
    file: file || entry.file,
    x: world.x,
    z: world.z,
    yaw: angle,
    y: finite(y, 0),
    fit: Number.isFinite(fit) ? fit : entry.defaultFit,
    // Open-space hulls are allowed to rise above the deck-loaded 42 WU default; without this
    // explicit ceiling `loadArenaAuthoredProps` would squash a cathedral to ankle height.
    maxHeight: Number.isFinite(maxHeight) ? maxHeight : 4000,
    height: Number.isFinite(height) ? height : undefined,
  };
  const toys = [];
  // Repeated placements of one authored file (three keels, eight ice spires) need distinct
  // collider ids; `setpieceId` still names the asset.
  const toyBase = typeof instance === 'string' && instance ? instance : id;
  if (solidMode === 'disc') {
    toys.push({
      id: `${toyBase}-hull`,
      kind: 'setpiece',
      solid: true,
      pos: world,
      radius: Math.max(12, footprint.radius),
      levelBox: aabbHalf(footprint.hx, footprint.hz, angle),
      setpieceId: id,
      material: 'station',
      ...(extra || {}),
    });
  } else if (solidMode === 'corridor') {
    const alongX = size.width >= size.depth;
    const longHalf = alongX ? footprint.hx : footprint.hz;
    const shortHalf = alongX ? footprint.hz : footprint.hx;
    const wallHalf = Math.max(10, (shortHalf * 2 - corridorWidth) / 2);
    if (wallHalf < 10 || shortHalf <= wallHalf + 8) {
      // Too thin to hold a corridor: fall back to the honest solid.
      toys.push(plateToy(`${toyBase}-hull`, world.x, world.z, angle,
        footprint.hx, footprint.hz, { setpieceId: id, ...(extra || {}) }));
    } else {
      const offset = corridorWidth / 2 + wallHalf;
      for (const side of [-1, 1]) {
        const centre = alongX ? placed(0, side * offset) : placed(side * offset, 0);
        const hw = alongX ? longHalf : wallHalf;
        const hd = alongX ? wallHalf : longHalf;
        toys.push(plateToy(`${toyBase}-wall-${side < 0 ? 'a' : 'b'}`, centre.x, centre.z, angle,
          hw, hd, { setpieceId: id, corridorSide: side, ...(extra || {}) }));
      }
    }
  } else {
    toys.push(plateToy(`${toyBase}-hull`, world.x, world.z, angle,
      footprint.hx, footprint.hz, { setpieceId: id, ...(extra || {}) }));
  }
  return {
    id,
    file: prop.file,
    prop,
    size,
    footprint,
    toys,
    bounds: {
      minX: world.x - footprint.radius,
      maxX: world.x + footprint.radius,
      minZ: world.z - footprint.radius,
      maxZ: world.z + footprint.radius,
    },
  };
}

/** Placement jobs grouped for `loadArenaAuthoredProps` from setpiece records. */
export function setpiecePropJob(records) {
  const byFile = new Map();
  for (const record of records || []) {
    if (!record || !record.prop) continue;
    const list = byFile.get(record.prop.file) || [];
    list.push({
      x: record.prop.x,
      z: record.prop.z,
      y: record.prop.y,
      yaw: record.prop.yaw,
      fit: record.prop.fit,
      ...(record.prop.maxHeight ? { maxHeight: record.prop.maxHeight } : {}),
      ...(record.prop.height ? { height: record.prop.height } : {}),
    });
    byFile.set(record.prop.file, list);
  }
  return [...byFile.entries()].map(([file, placements]) => [file, placements, file]);
}
