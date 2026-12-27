import { LinearFilter, LinearMipmapLinearFilter, RepeatWrapping, SRGBColorSpace } from 'three';
import { runtimeAssetUrl } from '../core/runtimeAssetUrl.js';
import { acquireSharedKtx2Loader, releaseSharedKtx2Loader } from './assetLoader.js';
import { decodeOpeningImages } from './openingImages.js';
import { bindHarbourRoof, loadHarbourStamp, ORIGIN } from './nocturne/harbourStamp.js';
import { prepareStartupGpuResidency } from './residencyManager.js';

// The tally wheel is a separate SCN package. Its bronze face, oxide cranes and
// teeth surround the market's teal paint, ivory lighthouse and much darker apron.
// These tints multiply a deliberately dark albedo sheet. The SCN stripe, stencils,
// freight, navigation lamps and illuminated rooms keep the actual Forge finishes.
const harbour = {
  paint: 0xc4c5bb, 'paint.cap': 0xffedca, 'paint.hall': 0xa09184, 'paint.apron': 0x535e65,
  'paint.primer': 0x8a968d, 'paint.graphite': 0x8997a4, paint2: 0x539e98,
  gunmetal: 0xabbfca, dark: 0x556270, 'dark.core': 0x373e49,
};
const wheel = {
  paint: 0xd7ad80, 'paint.tooth': 0xd2b898, 'paint.graphite': 0x899fb0, paint2: 0xc05942,
  gunmetal: 0xabbfca, dark: 0x556270,
};

// Replace smooth secondary paint on the housings that open for service.
// Leave clean enamel, hazard bands, glass, identity stripes and bare fittings
// alone. These tints compensate for the sheet's ~.095 linear reflectance.
const workshop = new Map([
  ['place_gate_jump_ring',       { paint2: 0x8297a6 }], // blue-steel coil jackets
  ['place_station_refinery',     { paint2: 0xf6ab51, 'paint.graphite': 0x74808c }],
  ['place_station_mining',       { paint2: 0xeac16c }], // ochre dressing guards
  ['place_station_military',     { paint2: 0x565e68, paint: 0x819cbb }],
  ['place_station_fab',          { 'paint.primer': 0xb4c7b5, paint2: 0x94b6d4 }],
  ['place_station_research',     { paint2: 0x5eb0aa }],
  ['place_station_blackmarket',  { paint2: 0x6c625f, 'paint.olive': 0xae9b6d }],
]);

export function preloadWorkshopPlate(renderer, placeFile) {
  if (typeof placeFile !== 'string' || !placeFile.startsWith('places/place_')
      || !placeFile.endsWith('.glb') || !workshop.has(placeFile.slice(7, -4))) return null;
  return preloadSteel(renderer);
}

export function heliosStationPlate(material, harbourSite = true) {
  // An early warm specimen can still use the supplied maps. Give it the
  // ordinary material key so it cannot seed the finished variant cache.
  if (!plating || !material?.isMeshStandardMaterial || !material.map || material.transparent) return null;
  const { forgeShip, forgeKey } = material.userData;
  if (!harbourSite) return workshop.get(forgeShip)?.[forgeKey] ?? null;
  // A gate may finish decoding before the harbour shadow volume arrives.
  // Keep the hub off the permanent plate key until both jobs have settled.
  if (!harbourSettled) return null;
  if (forgeShip === 'place_station_trade_hub') return harbour[forgeKey];
  if (forgeShip === 'var_station_trade_hub_scn_overlay_v01') return wheel[forgeKey];
  return null;
}

// The cladding is fitted once while the station package decodes. All meshes
// share the same three textures. No shader variants, per-frame work or new slots.
const maps = ['plate', 'relief', 'orm'].map(slot => ({
  slot, url: runtimeAssetUrl('assets/ships/release/surfaces/breakwater/' + slot + '.png', import.meta.url),
}));
let plating, pending, harbourReady, harbourSettled = false;

function fit(texture, { slot }) {
  texture.name = 'Helios_' + slot;
  // Each 4 m of the Forge projection covers one UV unit. A 20 m span
  // takes the full service run across several teeth of the market wheel.
  texture.repeat.set(.20, .20);
  texture.offset.set(.06, .35);
  texture.wrapS = texture.wrapT = RepeatWrapping;
  texture.magFilter = LinearFilter;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.anisotropy = 4;
  if (slot === 'plate') texture.colorSpace = SRGBColorSpace;
  texture.needsUpdate = true;
}

async function loadCladding(renderer, options) {
  const loader = options.loadTexture || options.loadCompressedTexture
    ? null : await acquireSharedKtx2Loader(renderer);
  try {
    const [map, normal, orm] = await decodeOpeningImages(renderer, maps, fit, {
      ...options, loadCompressedTexture: loader ? url => loader.loadAsync(url) : options.loadCompressedTexture,
    });
    plating = { map, normal, orm, stamp: null };
    return plating;
  } finally {
    if (loader) releaseSharedKtx2Loader(loader);
  }
}

export function installHeliosRoof(root, scale) {
  bindHarbourRoof(root, scale, plating?.stamp?.texture.userData.harbourRoof);
}

function preloadSteel(renderer, options = {}) {
  if (plating) return Promise.resolve(plating);
  if (!renderer?.isWebGLRenderer && !options.loadTexture && !options.loadCompressedTexture) return null;
  if (!pending) {
    pending = loadCladding(renderer, options).catch(error => {
      pending = null;
      console.warn('[Cladding] Using the supplied hull finish', error);
      return null;
    });
  }
  return pending;
}

export function preloadHeliosCladding(renderer, options = {}) {
  const steel = preloadSteel(renderer, options);
  if (!steel) return null;
  if (!harbourReady) {
    // The harbour shadow volume is specific to its sun, cranes and deck.
    // An ordinary gate or refinery should only cause the steel set to load.
    harbourReady = Promise.all([steel, loadHarbourStamp()]).then(async ([skin, texture]) => {
      if (!skin) {
        harbourReady = null;
        return null;
      }
      if (texture) {
        await prepareStartupGpuResidency(renderer, [], { textures: [texture], includeGeometry: false });
        skin.stamp = { strength: -1, center: ORIGIN, texture };
      }
      harbourSettled = true;
      return skin;
    }).catch(error => {
      harbourSettled = true;
      console.warn('[Helios] Using cladding without the harbour shadow volume', error);
      return steel;
    });
  }
  return harbourReady;
}

// Called on the keyed local copy only. Reuse the exact map slots on each
// quality tier; no rim draws, variant programs or frame callbacks.
export function finishHeliosStationPlate(material, plate) {
  material.color.setHex(plate);
  applySteelMaps(material);
  if (plating?.stamp && !workshop.has(material.userData.forgeShip)) {
    material.userData.spacefaceHullStencils = plating.stamp;
  }
}

// Multipliers for the breakwater sheet. Its painted fields average .64
// roughness and .46 metalness, its scuffed lips .42 and .93. A moving tooth
// keeps that exposed edge while tower paint only catches a satin reflection.
const cladding = {
  'paint.tooth': [.78, 1],
  'paint.apron': [.98, .72],
  'paint.primer': [1, .22],
  'paint.cap': [.88, .13],
  'paint.hall': [.94, .21],
  'paint.graphite': [.95, .6],
  dark: [1, .64],
  'dark.core': [1, .52],
  gunmetal: [.84, .95],
  paint: [.96, .24],
  paint2: [.93, .31],
};

function applySteelMaps(material) {
  if (!plating) return;
  material.map = plating.map;
  if (material.normalMap) {
    material.normalMap = plating.normal;
    material.normalScale.set(.91, Math.sign(material.normalScale.y) * .91);
  }
  if (material.aoMap) material.aoMap = plating.orm;
  if (material.roughnessMap) material.roughnessMap = plating.orm;
  if (material.metalnessMap) material.metalnessMap = plating.orm;
  const [roughness, metalness] = cladding[material.userData.forgeKey] || cladding.paint;
  material.roughness = roughness * (material.roughnessMap ? 1 : .64);
  material.metalness = metalness * (material.metalnessMap ? 1 : .46);
}

// The Candle Fleet in the same harbour is a memorial. Every lantern has a broad
// amber glass body, a separate thin luminous collar and six bronze cage ribs.
// Keep the strongest light at the collar so the 24 towers and the deliberately
// unlit 25th plinth resolve even when the camera is level with the parapet.
export const candleFleetFinish = Object.freeze({
  paint(material) {
    // Weathered steel on the ivory pylons, preserving the supplied paint variation.
    material.color.r *= 0.82;
    material.color.g *= 1.06;
    material.color.b *= 1.62;
    if (material.map) applySteelMaps(material);
    else material.color.multiplyScalar(0.14);
  },
  paint2(material) {
    material.color.multiplyScalar(1.42);
    if (material.map) applySteelMaps(material);
    else material.color.multiplyScalar(0.14);
  },
  stripe(material) {
    // Patinated bronze cage, plaques and course line. No light on the recovered recorder.
    material.metalness = 0.72;
    material.roughness = 0.49;
  },
  glow_warm(material) {
    material.color.multiplyScalar(0.09);
    material.emissiveIntensity *= 0.055;
    material.roughness = 0.28;
    material.metalness = 0.28;
  },
  glow_amber(material) {
    material.color.multiplyScalar(0.4);
    material.emissiveIntensity *= 0.38;
  },
});
