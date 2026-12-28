import * as THREE from 'three';

/**
 * The hall's solid footprint grid: fixed walls and machines plus bank plates and breakable steel.
 * One RG8 texture over the stored-light bounds: R is 255 inside a solid, G is the soft contact shadow
 * the deck takes beside a solid (a blurred copy of R with the solid interior cleared). The CPU checks
 * each light's origin. The splat shader marches the same grid, and surfaces read it for contact shadows
 * and to keep a lit face on its own side of a wall. Re-upload happens when a footprint changes, never
 * per frame.
 */
export const FOUNDRY_CONTACT_RADIUS = 3;

export function createFoundryOccupancy({ minX, minZ, maxX, maxZ, width, height }) {
  const cellX = (maxX - minX) / width;
  const cellZ = (maxZ - minZ) / height;
  const solid = new Uint8Array(width * height);
  const staticSolid = new Uint8Array(width * height);
  const data = new Uint8Array(width * height * 2);
  const texture = new THREE.DataTexture(data, width, height, THREE.RGFormat, THREE.UnsignedByteType);
  texture.name = 'Foundry occupancy and contact';
  texture.magFilter = texture.minFilter = THREE.LinearFilter;
  texture.wrapS = texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.generateMipmaps = false;
  let dirty = false;

  // Permanent walls reserve 255. On the base mask, lower values count
  // intact breakable panels sharing an edge cell. Only the union is lit.
  function stamp(target, cx, cz, hx, hz, yaw, added, panelDelta = 0) {
    const cos = Math.cos(yaw);
    const sin = Math.sin(yaw);
    const reach = Math.abs(cos * hx) + Math.abs(sin * hz);
    const reachZ = Math.abs(sin * hx) + Math.abs(cos * hz);
    const x0 = Math.max(0, Math.floor((cx - reach - minX) / cellX));
    const x1 = Math.min(width - 1, Math.floor((cx + reach - minX) / cellX));
    const z0 = Math.max(0, Math.floor((cz - reachZ - minZ) / cellZ));
    const z1 = Math.min(height - 1, Math.floor((cz + reachZ - minZ) / cellZ));
    // The loop bounds test the hall axes. Project each cell's half extents
    // onto the plate axes too, so a diagonal face clips the correct corners.
    const limitX = hx + (Math.abs(cos) * cellX + Math.abs(sin) * cellZ) * 0.5;
    const limitZ = hz + (Math.abs(sin) * cellX + Math.abs(cos) * cellZ) * 0.5;
    for (let j = z0; j <= z1; j++) {
      const pz = minZ + (j + 0.5) * cellZ - cz;
      for (let i = x0; i <= x1; i++) {
        const px = minX + (i + 0.5) * cellX - cx;
        const lx = px * cos - pz * sin;
        const lz = px * sin + pz * cos;
        const p = j * width + i;
        if ((panelDelta ? target[p] !== 255 : !target[p]) && Math.abs(lx) <= limitX && Math.abs(lz) <= limitZ) {
          target[p] = panelDelta ? target[p] + panelDelta : 255;
          if (added) added.push(p);
        }
      }
    }
  }

  // A box filter over a binary mask is just the count of covered cells.
  // Keep that integer sum. A plate entering or leaving a cell only changes
  // the 7 by 7 neighbourhood around it, including across overlapping plates.
  const radius = FOUNDRY_CONTACT_RADIUS;
  const area = (2 * radius + 1) ** 2;
  const shade = Uint8Array.from({ length: area + 1 },
    (_, n) => Math.min(255, Math.round(n / area * 255 * 1.8)));
  const coverage = new Uint8Array(solid.length);
  let previous = [], current = [], staticChanged = false;
  const panelChanges = [];

  // Build the initial coverage with two rolling integer sums and one
  // short row of scratch, independent of how much machinery fills the hall.
  function fillHall() {
    const columns = new Uint8Array(width);
    const last = width - 1;
    for (let j = -radius; j <= radius; j++) {
      const row = Math.max(0, Math.min(height - 1, j)) * width;
      for (let i = 0; i < width; i++) columns[i] += solid[row + i] & 1;
    }
    for (let j = 0; j < height; j++) {
      let sum = 0;
      for (let i = -radius; i <= radius; i++) sum += columns[Math.max(0, Math.min(last, i))];
      let p = j * width;
      const remove = Math.max(0, j - radius) * width;
      const add = Math.min(height - 1, j + radius + 1) * width;
      for (let i = 0; i < width; i++, p++) {
        data[2 * p] = solid[p];
        data[2 * p + 1] = solid[p] ? 0 : shade[sum];
        coverage[p] = sum;
        sum += columns[Math.min(last, i + radius + 1)] - columns[Math.max(0, i - radius)];
      }
      for (let i = 0; i < width; i++) {
        columns[i] += (solid[add + i] & 1) - (solid[remove + i] & 1);
      }
    }
  }

  function updateCell(index) {
    const fresh = solid[index];
    if (data[index * 2] === fresh) return false;
    data[index * 2] = fresh;
    const delta = fresh ? 1 : -1;
    const x = index % width, z = (index - x) / width;
    const x0 = Math.max(0, x - radius), x1 = Math.min(width - 1, x + radius);
    const z0 = Math.max(0, z - radius), z1 = Math.min(height - 1, z + radius);
    // The original blur extends the outer texels beyond the atlas edges.
    for (let j = z0; j <= z1; j++) {
      const dz = 1 + (z === 0 ? radius - j : 0) + (z === height - 1 ? radius + j - z : 0);
      let p = j * width + x0;
      for (let i = x0; i <= x1; i++, p++) {
        const dx = 1 + (x === 0 ? radius - i : 0) + (x === width - 1 ? radius + i - x : 0);
        coverage[p] += delta * dx * dz;
        data[2 * p + 1] = solid[p] ? 0 : shade[coverage[p]];
      }
    }
    return true;
  }

  function rebuild() {
    if (staticChanged) solid.set(staticSolid);
    else for (const p of previous) solid[p] = 0;
    for (const p of panelChanges) solid[p] = staticSolid[p] ? 255 : 0;
    current.length = 0;
    for (const b of banks) stamp(solid, b.x, b.z, b.hx, b.hz, b.yaw, current);
    let changed = staticChanged;
    if (staticChanged) fillHall();
    else {
      for (const p of previous) if (!solid[p]) { updateCell(p); changed = true; }
      for (const p of current) if (updateCell(p)) changed = true;
      for (const p of panelChanges) if (updateCell(p)) changed = true;
    }
    panelChanges.length = 0;
    const swap = previous; previous = current; current = swap;
    if (changed || !texture.version) texture.needsUpdate = true;
    staticChanged = dirty = false;
  }

  const banks = [];
  return {
    texture,
    minX, minZ, width, height, cellX, cellZ,
    /** Static boxes: [x, z, halfX, halfZ, yaw]. Call once, then `flush`. */
    setStatic(boxes) {
      staticSolid.fill(0);
      for (const [x, z, hx, hz, yaw = 0] of boxes) stamp(staticSolid, x, z, hx, hz, yaw);
      staticChanged = true;
      dirty = true;
    },
    /** One placement or release per transition. Extents already follow the hall axes. */
    panelChanged(piece, standing) {
      stamp(staticSolid, piece.local.x, piece.local.z, piece.halfX, piece.halfZ, 0, panelChanges, standing ? 1 : -1);
      dirty = true;
    },
    /** The round's moving bank plates: [{x, z, hx, hz, yaw}] in hall space. Replaces the previous set. */
    setBanks(list) {
      banks.length = 0;
      for (const b of list) banks.push(b);
      dirty = true;
    },
    flush() { if (dirty) rebuild(); return dirty; },
    get dirty() { return dirty; },
    solidAt(x, z) {
      const i = Math.floor((x - minX) / cellX);
      const j = Math.floor((z - minZ) / cellZ);
      if (i < 0 || j < 0 || i >= width || j >= height) return false;
      return (dirty ? staticSolid : solid)[j * width + i] !== 0;
    },
    /**
     * Line of sight over the grid: true when a solid lies on the segment (the target texel itself counts). This is
     * the CPU twin of the fragment shader's occupancy march; using the same solid cell boundaries.
     */
    segmentBlocked(fromX, fromZ, toX, toZ, step = Math.min(cellX, cellZ) * 0.75) {
      const dx = toX - fromX;
      const dz = toZ - fromZ;
      const steps = Math.ceil(Math.hypot(dx, dz) / step);
      if (steps < 1) return this.solidAt(toX, toZ);
      for (let k = 1; k <= steps; k++) {
        const t = k / steps;
        if (this.solidAt(fromX + dx * t, fromZ + dz * t)) return true;
      }
      return false;
    },
    dispose() { texture.dispose(); },
  };
}
