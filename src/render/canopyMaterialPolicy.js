const DEFAULT_ALPHA_GLASS_OPACITY = 0.78;

// These four plated canopies ship as dark, opaque physical glass. A single
// specular lobe follows the station lights and sky as the pilot banks. Keep
// the glass colour, depth policy, maps and shader feature set unchanged.
const FLIGHT_GLASS = Object.freeze({
  kestrel: [0.085, 1.1, 0.78, 1.2, 1.55],
  wasp: [0.115, 0.98, 0.85, 1.12, 1.32],
  hornet: [0.105, 1.02, 1.24, 1.13, 0.87],
  mule: [0.16, 0.91, 1.13, 1.03, 0.82],
});

export function seatFlightGlass(material) {
  const data = material?.userData;
  if (data?.forgeFinish !== 'glass' || (data.spacefaceAuthoredMaterialName || material.name) !== 'Material_Canopy'
      || material.transmission > 0 || !Object.hasOwn(FLIGHT_GLASS, data.forgeShip)) return;
  const [roughness, sky, r, g, b] = FLIGHT_GLASS[data.forgeShip];
  material.roughness = roughness;
  material.envMapIntensity = sky;
  material.specularColor?.setRGB(r, g, b);
}

export function canopyOpacityForTransmission(transmission) {
  const value = Number(transmission);
  if (!Number.isFinite(value) || value <= 0) return DEFAULT_ALPHA_GLASS_OPACITY;
  return Math.max(0.7, Math.min(0.88, 1 - value * 0.38));
}

/**
 * Replace Three.js screen-space physical transmission on small top-down ship canopies with
 * environment-reflective alpha glass. Physical transmission forces a second opaque scene render;
 * the replacement retains the authored tint, PBR roughness/clearcoat, environment reflection,
 * geometry, and glass silhouette without that duplicate full-scene pass.
 */
export function configureRealtimeCanopyMaterials(root) {
  if (!root || typeof root.traverse !== 'function') return 0;
  const changed = new Set();
  root.traverse((object) => {
    if (!object || !object.isMesh) return;
    const tags = object.userData && object.userData.spacefaceTags || {};
    const materials = Array.isArray(object.material) ? object.material : [object.material];
    for (const material of materials) {
      if (!isCanopyMaterial(material, tags) || changed.has(material)) continue;
      changed.add(material);
      prepareCanopyMaterial(material);
    }
  });
  return changed.size;
}

export function applyRealtimeCanopyPolicy(material) {
  if (!material || !(Number(material.transmission) > 0)) return false;
  const sourceTransmission = Number(material.transmission);
  const priorOptics = material.userData && material.userData.spacefaceCanopyOptics || {};
  material.userData = {
    ...(material.userData || {}),
    spacefaceCanopyOptics: {
      ...priorOptics,
      strategy: 'environment-alpha-glass',
      sourceTransmission,
      sourceIor: Number.isFinite(Number(material.ior)) ? Number(material.ior) : null,
      sourceThickness: Number.isFinite(Number(material.thickness)) ? Number(material.thickness) : null,
      sourceAttenuationDistance: Number.isFinite(Number(material.attenuationDistance))
        ? Number(material.attenuationDistance)
        : null,
      sourceAttenuationColor: material.attenuationColor && typeof material.attenuationColor.toArray === 'function'
        ? material.attenuationColor.toArray()
        : null,
      sourceTransmissionMap: textureSamplingMetadata(material.transmissionMap),
    },
  };
  material.transmission = 0;
  material.transparent = true;
  material.opacity = Math.min(
    Number.isFinite(Number(material.opacity)) ? Number(material.opacity) : 1,
    canopyOpacityForTransmission(sourceTransmission),
  );
  material.depthWrite = false;
  if (Number.isFinite(Number(material.envMapIntensity))) {
    material.envMapIntensity = Math.max(1, Number(material.envMapIntensity));
  }
  material.needsUpdate = true;
  return true;
}

/**
 * One derivation of a glass material's live state: seat the authored flight-glass glint first,
 * then apply the environment-alpha canopy policy. Idempotent; returns true when the policy
 * converted a transmissive canopy.
 */
export function prepareCanopyMaterial(material) {
  if (!material) return false;
  seatFlightGlass(material);
  return applyRealtimeCanopyPolicy(material);
}

function textureSamplingMetadata(texture) {
  if (!texture || !texture.isTexture) return null;
  if (texture.matrixAutoUpdate && typeof texture.updateMatrix === 'function') texture.updateMatrix();
  return {
    uuid: texture.uuid,
    name: texture.name || '',
    channel: Number(texture.channel) || 0,
    colorSpace: texture.colorSpace || '',
    offset: texture.offset && texture.offset.toArray ? texture.offset.toArray() : null,
    repeat: texture.repeat && texture.repeat.toArray ? texture.repeat.toArray() : null,
    center: texture.center && texture.center.toArray ? texture.center.toArray() : null,
    rotation: Number(texture.rotation) || 0,
    matrix: texture.matrix && texture.matrix.toArray ? texture.matrix.toArray() : null,
  };
}

export function isCanopyMaterial(material, tags) {
  if (!material || !(Number(material.transmission) > 0)) return false;
  if (tags && tags.canopy) return true;
  return /canopy|cockpit.?glass/i.test(String(material.name || ''));
}
