import { cloneMaterialPreservingShaderHooks } from '../materialClone.js';
import { paletteFor } from '../partsLibrary.js';

// Both the just-killed plate and its cooled, fully fitted successor retain
// the victim's livery under the same dull, unpowered metal finish.
export const HULK_COLOR_SCALE = 0.75;
export const HULK_ENVMAP_SCALE = 0.45;
export const HULK_EMBER_COLOR = 0xff6a2a;

export function wreckPaletteFor(entity, visual = entity.data?.hulkVisual) {
  const hue = visual?.hue ?? (visual?.stripe ? parseInt(visual.stripe.slice(1), 16) : null);
  return paletteFor({ type: 'ship', team: visual?.team, radius: entity.radius,
    factionId: entity.data?.hulkFactionId ?? visual?.factionId ?? null,
    data: { ...visual, swarmCharacter: hue == null ? undefined : { hue } } });
}

// Uniforms only. Keep the flown program, maps and lighting response without
// changing the shared source of a surviving ship of the same class.
export function unpoweredHullPaint(base) {
  const paint = cloneMaterialPreservingShaderHooks(base);
  paint.userData.sfHostile = false;
  delete paint.userData.sfFlightPlate;
  paint.color?.multiplyScalar(HULK_COLOR_SCALE);
  paint.emissive?.setHex(HULK_EMBER_COLOR);
  paint.emissiveIntensity = 0;
  if ('envMapIntensity' in paint) {
    paint.envMapIntensity = (Number.isFinite(paint.envMapIntensity) ? paint.envMapIntensity : 1) * HULK_ENVMAP_SCALE;
  }
  // Leave enough specular response for the key light to catch a turning plate.
  if (Number.isFinite(paint.roughness)) paint.roughness = Math.max(paint.roughness, 0.6);
  return paint;
}
