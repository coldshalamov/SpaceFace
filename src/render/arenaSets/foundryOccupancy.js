import * as THREE from 'three';

/**
 * The hall's solid footprint grid: walls and machines (static) plus the round's bank plates (moving).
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
  const scratch = new Float32Array(width * height);
  const soft = new Float32Array(width * height);
  const texture = new THREE.DataTexture(data, width, height, THREE.RGFormat, THREE.UnsignedByteType);
  texture.name = 'Foundry occupancy and contact';
  texture.magFilter = texture.minFilter = THREE.LinearFilter;
  texture.wrapS = texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.generateMipmaps = false;
  let dirty = false;

  function stamp(target, cx, cz, hx, hz, yaw) {
    const cos = Math.cos(yaw);
    const sin = Math.sin(yaw);
    const reach = Math.abs(cos * hx) + Math.abs(sin * hz);
    const reachZ = Math.abs(sin * hx) + Math.abs(cos * hz);
    const x0 = Math.max(0, Math.floor((cx - reach - minX) / cellX));
    const x1 = Math.min(width - 1, Math.ceil((cx + reach - minX) / cellX));
    const z0 = Math.max(0, Math.floor((cz - reachZ - minZ) / cellZ));
    const z1 = Math.min(height - 1, Math.ceil((cz + reachZ - minZ) / cellZ));
    const padX = cellX * 0.5;
    const padZ = cellZ * 0.5;
    for (let j = z0; j <= z1; j++) {
      const pz = minZ + (j + 0.5) * cellZ - cz;
      for (let i = x0; i <= x1; i++) {
        const px = minX + (i + 0.5) * cellX - cx;
        const lx = px * cos - pz * sin;
        const lz = px * sin + pz * cos;
        if (Math.abs(lx) <= hx + padX && Math.abs(lz) <= hz + padZ) target[j * width + i] = 255;
      }
    }
  }

  function rebuild() {
    solid.set(staticSolid);
    for (const b of banks) stamp(solid, b.x, b.z, b.hx, b.hz, b.yaw);
    // Separable box blur of the solid mask, then the solid interior itself is cleared.
    const span = FOUNDRY_CONTACT_RADIUS * 2 + 1;
    for (let j = 0; j < height; j++) {
      for (let i = 0; i < width; i++) {
        let sum = 0;
        for (let k = -FOUNDRY_CONTACT_RADIUS; k <= FOUNDRY_CONTACT_RADIUS; k++) {
          const x = Math.min(width - 1, Math.max(0, i + k));
          sum += solid[j * width + x];
        }
        scratch[j * width + i] = sum / span / 255;
      }
    }
    for (let j = 0; j < height; j++) {
      for (let i = 0; i < width; i++) {
        let sum = 0;
        for (let k = -FOUNDRY_CONTACT_RADIUS; k <= FOUNDRY_CONTACT_RADIUS; k++) {
          const y = Math.min(height - 1, Math.max(0, j + k));
          sum += scratch[y * width + i];
        }
        soft[j * width + i] = sum / span;
      }
    }
    for (let n = 0, d = 0; n < solid.length; n++, d += 2) {
      data[d] = solid[n];
      data[d + 1] = solid[n] ? 0 : Math.min(255, Math.round(soft[n] * 255 * 1.8));
    }
    texture.needsUpdate = true;
    dirty = false;
  }

  const banks = [];
  return {
    texture,
    minX, minZ, width, height, cellX, cellZ,
    /** Static boxes: [x, z, halfX, halfZ, yaw]. Call once, then `flush`. */
    setStatic(boxes) {
      staticSolid.fill(0);
      for (const [x, z, hx, hz, yaw = 0] of boxes) stamp(staticSolid, x, z, hx, hz, yaw);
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
