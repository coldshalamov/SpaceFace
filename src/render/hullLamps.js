import * as THREE from 'three';
import { getGeometry, getMaterial } from './visualResources.js';
import { cloneMaterialPreservingShaderHooks } from './materialClone.js';
import { SHARED_MATERIAL_ROLE, stampSharedMaterialRole } from './sharedMaterialRoles.js';
import { resolveTetherCableView } from './masslinePresentation.js';

// Additive-ish emissive material for accent strips / cockpit / weapon ports.
export function emissiveMaterial(color, intensity = 1.6, role = SHARED_MATERIAL_ROLE.HULL) {
  const key = `emis:${color}:${intensity}:${role}`;
  return getMaterial(key, () => stampSharedMaterialRole(new THREE.MeshStandardMaterial({
    color: 0x070709, emissive: new THREE.Color(color), emissiveIntensity: intensity,
    roughness: 1, metalness: 0,
  }), role));
}

// Hot lamp as a fixture: metal cup + emissive lens. Bloom comes from the surface, not a sprite.
export function lampFixture(color, scale, intensity = 1.15) {
  const root = new THREE.Group();
  const cup = new THREE.Mesh(
    getGeometry('lamp:cup', () => new THREE.CylinderGeometry(0.38, 0.52, 0.28, 8)),
    getMaterial('lamp:cup', () => stampSharedMaterialRole(new THREE.MeshStandardMaterial({
      color: 0x16191e, roughness: 0.4, metalness: 0.82,
    }), SHARED_MATERIAL_ROLE.HULL)),
  );
  const lens = new THREE.Mesh(
    getGeometry('lamp:lens', () => new THREE.SphereGeometry(0.34, 12, 10)),
    emissiveMaterial(color, intensity),
  );
  lens.position.y = 0.16;
  root.add(cup, lens);
  root.scale.setScalar(scale);
  return root;
}

const DART_FUSE_ARMED = new THREE.Color(0xff5030);
const DART_FUSE_HELD = new THREE.Color(0x39d0ff);

/** Private lens state shared by both procedural and authored Dart hulls. */
export function createDetonatorDartFuse(scale, housing = null) {
  const root = housing ? housing(scale, emissiveMaterial('#ff5030', 1.1)) : lampFixture('#ff5030', scale, 1.1);
  const lens = root.children[1];
  lens.name = 'Detonator Dart fuse';
  lens.material = cloneMaterialPreservingShaderHooks(lens.material);
  const material = lens.material;
  const steady = material.emissiveIntensity;
  const update = (entity, _time, a11y, state) => {
    const player = state?.player;
    const { tether } = resolveTetherCableView(player?.tether, player?.remoteMassline, state?.render?.combatLine);
    const held = tether?.active === true && tether.targetId === entity.id
      && (tether.targetGeneration ?? null) === (entity.occupantGeneration ?? null);
    const color = held ? DART_FUSE_HELD : DART_FUSE_ARMED;
    // A parked stock root can restore its material before the next life claims it.
    if (!material.emissive.equals(color)) material.emissive.copy(color);
    let until = entity.data?.dartLessonUntilTick;
    if (until == null && state?.run?.wave === 3 && Number.isSafeInteger(entity.occupantGeneration)) {
      // Packet actors keep their recipe data. The dated introduction belongs to this spawned life.
      const spawned = state.entities?.get?.(entity.id);
      if (spawned?.occupantGeneration === entity.occupantGeneration) until = spawned.data?.dartLessonUntilTick;
    }
    const left = until - state?.tick;
    const pulse = !held && a11y?.reducedFlash !== true && left > 0 && left <= 240;
    const intensity = pulse ? steady * (0.66 + 0.34 * Math.cos(left * Math.PI / 30)) : steady;
    if (material.emissiveIntensity !== intensity) material.emissiveIntensity = intensity;
  };
  return { root, material, update };
}
