// Hall-local stored lighting. This module has no renderer, worker, or cache
// dependency, so the loading worker can hash a spec before paying for the bake.
import { hash32 } from '../../core/rng.js';
import { FOUNDRY_ESCAPEMENT } from '../../data/environmentalMachinery.js';
import { FOUNDRY_SHOP_PRESS_IDS } from '../../data/foundryArenaPlan.js';
import { FOUNDRY_BAYS, FOUNDRY_OBSTACLE_KINDS, planFoundryHall } from '../../data/foundryHall.js';

import { foundryFloorLamps } from './foundryUnderfloor.js';
import { foundryGateSills } from './foundryWear.js';

const HOUSE = 0;
const FIRE = 1;
const DOOR = 2;
// CX-181 §4.1: the bake is authored, solved and stored at 5 WU per texel — 1,040 x 800 over
// the 5,200 x 4,000 WU hall — so the 400 ms load budget buys the whole room. Do not raise it.
const TEXEL_WU = 5;
const DIRECTION_TEXEL_WU = 20;
const MAX_PIXELS = 1040 * 800;
const SHADOW_SOFTNESS = 0.08;
const DOOR_EDGE_RAD = Math.PI / 90;
const BAKE_VERSION = 'foundry-light-v8';
// Spec `feet` (the live presses' column footprints) ride in the layers alpha, which otherwise stays
// 255: alpha is 0.5 at a footprint edge, 1 at 20 WU outside it, 0 at 20 WU inside. The stored-light
// floor shader reads that one channel as close-in occlusion plus a cool edge peaking at the edge.
const FOOT_FALLOFF_WU = 40;
// Taller steel casts no longer shadow than this: past it the lamps have run out of reach.
const SHADOW_HEIGHT_WU = 58;

export const FOUNDRY_BAY_LAMPS = Object.freeze({ P: [[-150, -100, 115, 0.95], [150, -100, 115, 0.95], [-150, 100, 115, 0.95], [150, 100, 115, 0.95]], F: [[-190, -120, 90, 0.26], [190, 120, 90, 0.26]], R: [[-150, 0, 120, 0.55], [0, 0, 120, 0.55], [150, 0, 120, 0.55]], C: [[-190, 0, 150, 0.7], [190, 0, 150, 0.7]], G: [[-160, 0, 105, 0.8], [0, 0, 105, 0.8], [160, 0, 105, 0.8]], Y: [[0, 0, 270, 0.5]] }); // [dx, dz, radius, strength] about the bay centre before its quarter turn
export const FOUNDRY_DOOR_LAMP = Object.freeze({ out: 70, radius: 140, strength: 0.6 });
export const FOUNDRY_START_COURT_LAMP = Object.freeze({ x: -244, z: 260, radius: 78, strength: 0.26 }); // the gate's own lamp: a glow on its sill, never a white disc under the first fight
// Caged lanterns along the crane rails: small copper glints on worn plate around the opening fight, never a wide wash.
const LANTERN_GLINTS = Object.freeze([
  [102, 242], [-66, 308], [-162, 222], [-148, 48], [38, 396], [-150, 408], [-236, 128], [196, -96], [-150, -80],
]);
// Each is the smear a lantern leaves in brushed steel: a narrow core with faint tails up and down the screen, as
// [dz, radius, strength]. Together they stay under 1, where the stored byte clips and a glint turns into a flat disc.
const LANTERN_SMEAR = Object.freeze([[0, 24, 0.5], [-13, 38, 0.2], [15, 40, 0.2], [-36, 50, 0.12], [40, 54, 0.12]]);
// The fires throw well past their own rims: light that dies under the lip leaves the plate beside a furnace cold.
const FIRE_SPILL = Object.freeze({
  hearth: { radius: 165, strength: 1.05 }, escapement: { radius: 128, strength: 1.2 }, smelter: { radius: 135, strength: 0.9 },
  openingPress: { radius: 120, strength: 0.6 }, shopPress: { radius: 105, strength: 0.45 },
});
export function foundryWorkLamps(hall = planFoundryHall()) {
  const out = [];
  for (const bay of FOUNDRY_BAYS) {
    for (const [dx, dz, radius, strength] of FOUNDRY_BAY_LAMPS[bay.stamp] || []) {
      const x = bay.yaw % 2 ? -dz : dx;
      const z = bay.yaw % 2 ? dx : dz;
      out.push({ kind: 'bay', x: bay.x + x, z: bay.z + z, radius, strength });
    }
  }
  for (const door of hall.doors) {
    if (door.opening === true) continue;
    out.push({ kind: 'door', id: door.id, side: door.side, x: door.local.x + door.normal.x * FOUNDRY_DOOR_LAMP.out, z: door.local.z + door.normal.z * FOUNDRY_DOOR_LAMP.out, radius: FOUNDRY_DOOR_LAMP.radius, strength: FOUNDRY_DOOR_LAMP.strength });
  }
  return out;
}

/** Cloneable inputs, expressed in hall-local WU. Lamp strength is linear. */
export function buildFoundryLightBakeSpec(hall = planFoundryHall()) {
  const lamps = [];
  for (const lamp of foundryWorkLamps(hall)) lamps.push({ layer: HOUSE, x: lamp.x, z: lamp.z, radius: lamp.radius, strength: lamp.strength });
  lamps.push({ layer: HOUSE, ...FOUNDRY_START_COURT_LAMP }, { layer: FIRE, x: 0, z: 0, ...FIRE_SPILL.hearth },
    { layer: FIRE, x: FOUNDRY_ESCAPEMENT.x, z: FOUNDRY_ESCAPEMENT.z, ...FIRE_SPILL.escapement });
  for (const [x, z] of LANTERN_GLINTS) {
    for (const [dz, radius, strength] of LANTERN_SMEAR) lamps.push({ layer: HOUSE, x, z: z + dz, radius, strength });
  }
  // What the floor plan throws up through its own gratings, and the flood over some of its bays.
  const floor = foundryFloorLamps(hall, lamps.filter(lamp => lamp.radius > 60));
  for (const lamp of floor.glow) lamps.push({ layer: FIRE, ...lamp });
  for (const lamp of floor.floods) lamps.push({ layer: HOUSE, ...lamp });
  const occluders = [];
  // The occupancy grid already shadows these heavy castings. Only bake
  // the narrow worn seat. Moving leaves and breakable steel leave no print.
  const sills = foundryGateSills();
  for (const solid of hall.solids) {
    if (!FOUNDRY_OBSTACLE_KINDS[solid.obstacle]) continue;
    const { x, z } = solid.local;
    // The hall already rotates its rectangular footprint into these axes.
    occluders.push({ x, z, halfX: solid.halfX, halfZ: solid.halfZ, height: Math.min(solid.top - hall.floorTopY, SHADOW_HEIGHT_WU) });
    if (solid.obstacle === 'smelter') {
      if (!solid.breach) sills.push({ x, z, halfX: solid.halfX, halfZ: solid.halfZ });
      lamps.push({ layer: FIRE, x, z: z + solid.halfZ + 1, ...FIRE_SPILL.smelter });
    }
  }
  // Every press that can close on a body keeps a low fire and grounded feet. Passive gantries stay cold.
  const feet = [];
  for (const press of hall.presses) {
    const opening = press.id === 'foundry_start_press' || press.id === 'foundry_crusher_press';
    if (!opening && !FOUNDRY_SHOP_PRESS_IDS.includes(press.id)) continue;
    lamps.push({ layer: FIRE, x: press.local.x, z: press.local.z, ...(opening ? FIRE_SPILL.openingPress : FIRE_SPILL.shopPress) });
    for (const solid of hall.solids) {
      if (solid.pressId === press.id) feet.push({ x: solid.local.x, z: solid.local.z, halfX: solid.halfX, halfZ: solid.halfZ });
    }
  }
  const { local, normal, along, halfWidth } = hall.gateDoor;
  lamps.push({
    layer: DOOR, ...local, radius: 230, strength: 0.46,
    dirX: normal.x, dirZ: normal.z, halfAngle: Math.PI / 12,
  });
  for (const side of [-1, 1]) {
    lamps.push({
      layer: DOOR,
      x: local.x + normal.x * 2 + along.x * halfWidth * side,
      z: local.z + normal.z * 2 + along.z * halfWidth * side,
      radius: 125, strength: 0.39,
    });
  }
  return {
    minX: -hall.halfX, minZ: -hall.halfZ, maxX: hall.halfX, maxZ: hall.halfZ,
    texelWu: TEXEL_WU, directionTexelWu: DIRECTION_TEXEL_WU, lamps, occluders, feet, sills,
  };
}

/** Hash the consumed fields in canonical order, independent of object key order. */
export function hashFoundryLightBakeSpec(spec) {
  const layout = JSON.stringify([
    spec.minX, spec.minZ, spec.maxX, spec.maxZ,
    spec.texelWu ?? TEXEL_WU, spec.solveTexelWu ?? 0, spec.directionTexelWu ?? DIRECTION_TEXEL_WU,
    spec.lamps.map(({ layer, x, z, radius, strength, dirX, dirZ, halfAngle }) =>
      [layer, x, z, radius, strength, dirX ?? 0, dirZ ?? 0, halfAngle ?? 0]),
    spec.occluders.map(({ x, z, halfX, halfZ, height, yaw }) => [x, z, halfX, halfZ, height, yaw ?? 0]),
    (spec.feet ?? []).map(({ x, z, halfX, halfZ }) => [x, z, halfX, halfZ]),
    (spec.sills ?? []).map(({ x, z, halfX, halfZ }) => [x, z, halfX, halfZ]),
  ]);
  const lower = hash32(BAKE_VERSION, layout).toString(16).padStart(8, '0');
  const upper = hash32(layout, BAKE_VERSION).toString(16).padStart(8, '0');
  return `${BAKE_VERSION}:${upper}${lower}`;
}

function gridFor(spec, step) {
  const width = Math.ceil((spec.maxX - spec.minX) / step);
  const height = Math.ceil((spec.maxZ - spec.minZ) / step);
  if (!Number.isFinite(step) || !(step > 0 && width > 0 && height > 0 && width * height <= MAX_PIXELS)) {
    throw new RangeError('Invalid Foundry light bake grid');
  }
  return { x: spec.minX + step / 2, z: spec.minZ + step / 2, step, width, height };
}

function pixelBounds(grid, minX, minZ, maxX, maxZ) {
  return {
    x0: Math.max(0, Math.ceil((minX - grid.x) / grid.step)),
    z0: Math.max(0, Math.ceil((minZ - grid.z) / grid.step)),
    x1: Math.min(grid.width - 1, Math.floor((maxX - grid.x) / grid.step)),
    z1: Math.min(grid.height - 1, Math.floor((maxZ - grid.z) / grid.step)),
  };
}

function prepareOccluder(box) {
  const c = Math.cos(box.yaw ?? 0);
  const s = Math.sin(box.yaw ?? 0);
  const corners = [];
  for (const [u, v] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
    corners.push({
      x: box.x + u * box.halfX * c - v * box.halfZ * s,
      z: box.z + u * box.halfX * s + v * box.halfZ * c,
    });
  }
  return { ...box, c, s, corners, radius: Math.hypot(box.halfX, box.halfZ) };
}

function distanceFromBoxSq(box, x, z) {
  const dx = x - box.x;
  const dz = z - box.z;
  const u = Math.max(Math.abs(dx * box.c + dz * box.s) - box.halfX, 0);
  const v = Math.max(Math.abs(dz * box.c - dx * box.s) - box.halfZ, 0);
  return u * u + v * v;
}

function shadowPolygon(lamp, box, length) {
  // The extreme rays around the lamp-to-center direction hit two corners.
  const dx = box.x - lamp.x;
  const dz = box.z - lamp.z;
  let low = Infinity;
  let high = -Infinity;
  let first, last;
  for (const corner of box.corners) {
    const vx = corner.x - lamp.x;
    const vz = corner.z - lamp.z;
    const angle = Math.atan2(dx * vz - dz * vx, dx * vx + dz * vz);
    if (angle < low) { low = angle; first = corner; }
    if (angle > high) { high = angle; last = corner; }
  }
  // A fire one unit from the smelter face sees almost 180 degrees of
  // steel. Joining two equal-length corner rays cuts the shadow off
  // just inside that face. If the throw covers the entire illuminated
  // disc, put the closing chord beyond it, including the soft edge.
  // The chord's nearest approach is at least R * cos(half span).
  const minReach = length >= lamp.radius
    ? lamp.radius * (1 + SHADOW_SOFTNESS) / Math.cos((high - low) * .5)
    : 0;
  const extend = point => {
    const vx = point.x - lamp.x;
    const vz = point.z - lamp.z;
    const distance = Math.hypot(vx, vz);
    const scale = Math.max(length, minReach - distance) / distance;
    return { x: point.x + vx * scale, z: point.z + vz * scale };
  };
  return [first, extend(first), extend(last), last];
}

function polygonEdges(polygon) {
  return polygon.map((point, i) => {
    const next = polygon[(i + 1) % polygon.length];
    const dx = next.x - point.x;
    const dz = next.z - point.z;
    const length = Math.hypot(dx, dz);
    return { x: point.x, z: point.z, ux: dx / length, uz: dz / length, length };
  });
}

function shadowCoverage(edges, box, x, z) {
  let signedDistance = Infinity;
  for (const edge of edges) {
    signedDistance = Math.min(signedDistance, (z - edge.z) * edge.ux - (x - edge.x) * edge.uz);
  }
  const penumbraSq = SHADOW_SOFTNESS ** 2 * distanceFromBoxSq(box, x, z);
  if (signedDistance ** 2 >= penumbraSq) return signedDistance >= 0 ? 255 : 0;
  if (signedDistance < 0) {
    // Near a corner, use the finite edge closest point, not the infinite line.
    let distanceSq = Infinity;
    for (const edge of edges) {
      const dx = x - edge.x;
      const dz = z - edge.z;
      const along = Math.max(0, Math.min(edge.length, dx * edge.ux + dz * edge.uz));
      distanceSq = Math.min(distanceSq, (dx - along * edge.ux) ** 2 + (dz - along * edge.uz) ** 2);
    }
    signedDistance = -Math.sqrt(distanceSq);
  }
  return Math.round(255 * Math.max(0, 0.5 + signedDistance / (2 * Math.sqrt(penumbraSq))));
}

function rasterShadow(grid, lamp, lampBounds, rowStart, rowEnd, mask, stride, obstacle) {
  const radius = lamp.radius + obstacle.radius;
  if ((obstacle.x - lamp.x) ** 2 + (obstacle.z - lamp.z) ** 2 > radius * radius
    || distanceFromBoxSq(obstacle, lamp.x, lamp.z) <= 0) return;
  const length = obstacle.height * (lamp.layer === HOUSE ? 3 : 8);
  const polygon = shadowPolygon(lamp, obstacle, length);
  const pad = SHADOW_SOFTNESS * (length + 2 * obstacle.radius) + grid.step;
  const xs = polygon.map(point => point.x);
  const zs = polygon.map(point => point.z);
  const bounds = pixelBounds(grid, Math.min(...xs) - pad, Math.min(...zs) - pad,
    Math.max(...xs) + pad, Math.max(...zs) + pad);
  const x0 = Math.max(bounds.x0, lampBounds.x0);
  const x1 = Math.min(bounds.x1, lampBounds.x1);
  const z0 = Math.max(bounds.z0, lampBounds.z0);
  const z1 = Math.min(bounds.z1, lampBounds.z1);
  if (x0 > x1 || z0 > z1) return;
  const edges = polygonEdges(polygon);
  for (let z = z0; z <= z1; z++) {
    const pz = grid.z + z * grid.step;
    const row = (z - lampBounds.z0) * stride - lampBounds.x0;
    const left = Math.max(x0, rowStart[z]);
    const right = Math.min(x1, rowEnd[z]);
    for (let x = left; x <= right; x++) {
      const index = row + x;
      if (mask[index] === 255) continue;
      const coverage = shadowCoverage(edges, obstacle, grid.x + x * grid.step, pz);
      if (coverage > mask[index]) mask[index] = coverage;
    }
  }
}

function prepareLamp(lamp) {
  const d = Math.hypot(lamp.dirX ?? 0, lamp.dirZ ?? 0);
  return {
    ...lamp,
    invRadiusSq: 1 / (lamp.radius * lamp.radius),
    cone: lamp.halfAngle > 0 && d > 0,
    ux: d > 0 ? lamp.dirX / d : 0,
    uz: d > 0 ? lamp.dirZ / d : 0,
    outerCos: Math.cos(lamp.halfAngle ?? 0),
    innerCos: Math.cos(Math.max(0, (lamp.halfAngle ?? 0) - DOOR_EDGE_RAD)),
  };
}

function contribution(lamp, dx, dz) {
  const distanceSq = dx * dx + dz * dz;
  const remaining = 1 - distanceSq * lamp.invRadiusSq;
  if (remaining <= 0) return 0;
  let intensity = lamp.strength * remaining * remaining;
  if (lamp.cone && distanceSq > 0) {
    const cos = (dx * lamp.ux + dz * lamp.uz) / Math.sqrt(distanceSq);
    if (cos <= lamp.outerCos) return 0;
    if (cos < lamp.innerCos) {
      const t = (cos - lamp.outerCos) / (lamp.innerCos - lamp.outerCos);
      intensity *= t * t * (3 - 2 * t);
    }
  }
  return intensity;
}

function maskAt(mask, bounds, stride, x, z) {
  if (x < bounds.x0 || x > bounds.x1 || z < bounds.z0 || z > bounds.z1) return 0;
  return mask[(z - bounds.z0) * stride + x - bounds.x0];
}

function sampleMask(mask, bounds, stride, x, z) {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const a = maskAt(mask, bounds, stride, ix, iz) * (1 - fx) + maskAt(mask, bounds, stride, ix + 1, iz) * fx;
  const b = maskAt(mask, bounds, stride, ix, iz + 1) * (1 - fx) + maskAt(mask, bounds, stride, ix + 1, iz + 1) * fx;
  return (a * (1 - fz) + b * fz) / 255;
}

function encode(value) {
  return Math.round(Math.max(0, Math.min(1, value)) * 255);
}

function bakeFootAlpha(feet, output, layers, edge, atFace) {
  for (const foot of feet ?? []) {
    const bounds = pixelBounds(output, foot.x - foot.halfX - edge, foot.z - foot.halfZ - edge,
      foot.x + foot.halfX + edge, foot.z + foot.halfZ + edge);
    for (let z = bounds.z0; z <= bounds.z1; z++) {
      const dz = Math.abs(output.z + z * output.step - foot.z) - foot.halfZ;
      for (let x = bounds.x0; x <= bounds.x1; x++) {
        const dx = Math.abs(output.x + x * output.step - foot.x) - foot.halfX;
        const outside = Math.hypot(Math.max(dx, 0), Math.max(dz, 0));
        const signed = outside > 0 ? outside : Math.max(dx, dz);
        const index = (z * output.width + x) * 4 + 3;
        layers[index] = Math.min(layers[index], encode(atFace + signed * (1 - atFace) / edge));
      }
    }
  }
}

function packLayers(light, grid, output) {
  const layers = new Uint8Array(output.width * output.height * 4);
  if (grid === output) {
    // The authored bake already lands on the output texels. Keep resampling for finer
    // solve grids and preserve its handling of non-finite data from custom inputs.
    let src = 0;
    for (let dst = 0; dst < layers.length; src += 3, dst += 4) {
      const house = light[src];
      const fire = light[src + 1];
      const gate = light[src + 2];
      if (!Number.isFinite(house) || !Number.isFinite(fire) || !Number.isFinite(gate)) break;
      layers[dst] = encode(house);
      layers[dst + 1] = encode(fire);
      layers[dst + 2] = encode(gate);
      layers[dst + 3] = 255;
    }
    if (src === light.length) return layers;
  }

  const index = new Int32Array(output.width);
  const fractions = new Float32Array(output.width);
  const ratio = output.step / grid.step;
  for (let x = 0; x < output.width; x++) {
    const at = Math.max(0, Math.min(grid.width - 1, (x + 0.5) * ratio - 0.5));
    index[x] = Math.floor(at);
    fractions[x] = at - index[x];
  }
  for (let z = 0, dst = 0; z < output.height; z++) {
    const at = Math.max(0, Math.min(grid.height - 1, (z + 0.5) * ratio - 0.5));
    const y = Math.floor(at);
    const t = at - y;
    const near = y * grid.width * 3;
    const far = Math.min(y + 1, grid.height - 1) * grid.width * 3;
    for (let x = 0; x < output.width; x++, dst += 4) {
      const left = index[x] * 3;
      const right = Math.min(index[x] + 1, grid.width - 1) * 3;
      const u = fractions[x];
      for (let c = 0; c < 3; c++) {
        const a = light[near + left + c] * (1 - u) + light[near + right + c] * u;
        const b = light[far + left + c] * (1 - u) + light[far + right + c] * u;
        layers[dst + c] = encode(a * (1 - t) + b * t);
      }
      layers[dst + 3] = 255;
    }
  }
  return layers;
}

function accumulateLamp(grid, lamp, bounds, rowStart, rowEnd, mask, stride, light) {
  for (let z = bounds.z0; z <= bounds.z1; z++) {
    const dz = grid.z + z * grid.step - lamp.z;
    const offset = (z - bounds.z0) * stride - bounds.x0;
    const row = z * grid.width * 3 + lamp.layer;
    for (let x = rowStart[z]; x <= rowEnd[z]; x++) {
      const shadow = mask[offset + x];
      if (shadow === 255) continue;
      light[row + x * 3] += contribution(lamp, grid.x + x * grid.step - lamp.x, dz) * (1 - shadow / 255);
    }
  }
}

function accumulateDirection(grid, directionGrid, lamp, bounds, mask, stride, strongest, direction) {
  const area = pixelBounds(directionGrid, lamp.x - lamp.radius, lamp.z - lamp.radius,
    lamp.x + lamp.radius, lamp.z + lamp.radius);
  for (let z = area.z0; z <= area.z1; z++) {
    const pz = directionGrid.z + z * directionGrid.step;
    for (let x = area.x0; x <= area.x1; x++) {
      const px = directionGrid.x + x * directionGrid.step;
      const dx = px - lamp.x;
      const dz = pz - lamp.z;
      const unshadowed = contribution(lamp, dx, dz);
      if (!(unshadowed > 0)) continue;
      const shadow = sampleMask(mask, bounds, stride, (px - grid.x) / grid.step, (pz - grid.z) / grid.step);
      const strength = unshadowed * (1 - shadow);
      const index = z * directionGrid.width + x;
      if (!(strength > strongest[index])) continue;
      const distance = Math.hypot(dx, dz);
      const k = index * 4;
      strongest[index] = strength;
      direction[k] = distance > 0 ? encode((dx / distance + 1) * 0.5) : 128;
      direction[k + 1] = distance > 0 ? encode((dz / distance + 1) * 0.5) : 128;
      direction[k + 2] = encode(strength);
      direction[k + 3] = distance > 0 ? 255 : 0;
    }
  }
}

/**
 * Pure load-time raster. Both textures are transferable row-major RGBA8, X
 * fastest and row zero nearest minZ. Layers are linear house/fire/door in RGB.
 * Direction is lamp-to-cell unit X/Z in RG, strength in B, validity in A.
 * Layers alpha holds the signed-distance ramps of press feet and fixed sills, otherwise 255.
 */
export function bakeFoundryLight(spec) {
  const output = gridFor(spec, spec.texelWu ?? TEXEL_WU);
  // One 5 WU grid casts the soft shadows and stores the three layers (CX-181 §4.1). A spec may
  // still ask for a finer solve grid; it is reconstructed into `output` in linear light.
  const grid = spec.solveTexelWu ? gridFor(spec, spec.solveTexelWu) : output;
  const directionGrid = gridFor(spec, spec.directionTexelWu ?? DIRECTION_TEXEL_WU);
  const pixels = grid.width * grid.height;
  const light = new Float32Array(pixels * 3);
  const cells = directionGrid.width * directionGrid.height;
  const strongest = new Float32Array(cells);
  const direction = new Uint8Array(cells * 4);
  for (let k = 0; k < direction.length; k += 4) direction[k] = direction[k + 1] = 128;

  const obstacles = spec.occluders.filter(box => box.halfX > 0 && box.halfZ > 0 && box.height > 0)
    .map(prepareOccluder);
  // Only the current lamp's clipped rectangle needs a shadow mask. Reuse its
  // storage, and touch obstacle pixels only inside the finite shadow polygon's bounds.
  let mask = new Uint8Array(0);
  const rowStart = new Int32Array(grid.height);
  const rowEnd = new Int32Array(grid.height);
  for (const source of spec.lamps) {
    if (![HOUSE, FIRE, DOOR].includes(source.layer) || !(source.radius > 0 && source.strength > 0)) continue;
    const lamp = prepareLamp(source);
    const bounds = pixelBounds(grid, lamp.x - lamp.radius, lamp.z - lamp.radius,
      lamp.x + lamp.radius, lamp.z + lamp.radius);
    if (bounds.x0 > bounds.x1 || bounds.z0 > bounds.z1) continue;
    const stride = bounds.x1 - bounds.x0 + 1;
    const samples = stride * (bounds.z1 - bounds.z0 + 1);
    if (mask.length < samples) mask = new Uint8Array(samples);
    else mask.fill(0, 0, samples);
    // Clip the room and stamp bounding boxes to each row's circular lamp domain.
    for (let z = bounds.z0; z <= bounds.z1; z++) {
      const dz = grid.z + z * grid.step - lamp.z;
      const reach = Math.sqrt(Math.max(0, lamp.radius ** 2 - dz * dz));
      rowStart[z] = Math.max(bounds.x0, Math.ceil((lamp.x - reach - grid.x) / grid.step));
      rowEnd[z] = Math.min(bounds.x1, Math.floor((lamp.x + reach - grid.x) / grid.step));
    }
    for (const box of obstacles) rasterShadow(grid, lamp, bounds, rowStart, rowEnd, mask, stride, box);
    accumulateLamp(grid, lamp, bounds, rowStart, rowEnd, mask, stride, light);
    accumulateDirection(grid, directionGrid, lamp, bounds, mask, stride, strongest, direction);
  }

  const layers = packLayers(light, grid, output);
  bakeFootAlpha(spec.feet, output, layers, FOOT_FALLOFF_WU / 2, 0.5);
  // The floor shader's brushed lip peaks at 0.64. Seat it 1 WU outside
  // the casting and return to untouched plate within two stored texels.
  bakeFootAlpha(spec.sills, output, layers, 10, 0.6);
  return {
    key: hashFoundryLightBakeSpec(spec),
    minX: spec.minX, minZ: spec.minZ, maxX: spec.maxX, maxZ: spec.maxZ,
    width: output.width, height: output.height,
    layers,
    directionWidth: directionGrid.width, directionHeight: directionGrid.height, direction,
  };
}
