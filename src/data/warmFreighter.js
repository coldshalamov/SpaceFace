import { SHIPS } from './ships.js';
import { modelTruthProxyManifest, modelTruthRow } from './modelTruth.js';
import { packagedSkinFit } from './packagedSkinFit.js';

const mule = SHIPS.find(ship => ship.id === 'ship_mule');
// Shipped Mule package bounds, asset space; visualFactory.fitPackagedGroup recenters
// this box and fits its longest side to twice the actual wreck radius.
export const WARM_FREIGHTER_HOST = Object.freeze({
  siteId: 'warm_freighter', sectorId: 'sector_charon_expanse',
  markerId: 'aft_site_warm_freighter', center: Object.freeze({ x: -2200, z: 900 }),
  defId: mule.id, radius: mule.collisionRadius, mass: mule.mass, rot: 0,
  assetId: 'SF_MULE_PRODUCTION_V1', file: 'wholeships/mule_production_v1.glb',
  assetCenter: Object.freeze({ x: 0.49363615250941795, y: 0.7934447155455506, z: 0 }),
  assetSize: Object.freeze({ x: 17.387331051356725, y: 4.513906788437804, z: 10.543079944635858 }),
});

export function warmFreighterWorldScale(radius = WARM_FREIGHTER_HOST.radius) {
  return Number.isFinite(radius) && radius > 0 ? radius * 2 / WARM_FREIGHTER_HOST.assetSize.x : null;
}

export function warmFreighterAssetToLocal(point, radius = WARM_FREIGHTER_HOST.radius) {
  const scale = warmFreighterWorldScale(radius), center = WARM_FREIGHTER_HOST.assetCenter;
  if (scale == null || ![point?.x, point?.y, point?.z].every(Number.isFinite)) return null;
  return { x: (point.x - center.x) * scale, y: (point.y - center.y) * scale, z: (point.z - center.z) * scale };
}

// The live ship's measured skin, refitted to the packaged wreck. This is one body, never a second wreck owner.
let fittedMuleCollision = null;
export function warmFreighterCollisionModel() {
  if (fittedMuleCollision) return fittedMuleCollision;
  const row = modelTruthRow(WARM_FREIGHTER_HOST.defId);
  const measured = modelTruthProxyManifest({ type: 'ship', radius: WARM_FREIGHTER_HOST.radius,
    data: { defId: WARM_FREIGHTER_HOST.defId } });
  const fit = row && measured && packagedSkinFit(row, measured);
  if (!fit) throw new Error('Warm Freighter requires the measured Mule collision skin');
  fittedMuleCollision = {
    manifest: { ...measured, id: 'warm-freighter:mule:packaged-fit-v1',
      referenceRadius: 'radius', primitives: fit.primitives, ...fit.geometry },
    inertiaPerMassRadiusSquared: fit.inertiaPerMassRadiusSquared,
  };
  return fittedMuleCollision;
}
