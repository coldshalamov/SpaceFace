// The one recipe for a belt rock. Scatter, authored boulders, ladder rungs, regrown seams and the
// onward cluster after a used-up field all come through here, so a rock weighs, breaks and looks
// like its neighbours however it got there. The caller owns the seat, the slot and the size.
import { asteroidColliderRadius } from '../data/asteroidColliders.js';
import { adventureMaterialFor, environmentSurfaceData } from '../data/environmentMaterials.js';
import { deriveAsteroidSeams, rockIdentityKey } from '../data/mining.js';
import { applyRockSubstance, authoredRockPlaceId, rockSubstanceForSlot } from '../data/rockSubstances.js';
import { asteroidMass } from '../data/sectorPhysical.js';
import { hash32, mulberry32 } from '../core/rng.js';

/** Ore HP, size, and the yield that goes with that HP. Spends two draws. */
export function rollFieldRock(def, rng) {
  const [hpLo, hpHi] = def.hp || [120, 520];
  const oreHP = Math.round(hpLo + (hpHi - hpLo) * rng());
  const [szLo, szHi] = def.sizeRange || [6, 14];
  const size = szLo + (szHi - szLo) * rng();
  const [yLo, yHi] = def.yieldU || [8, 22];
  const t = hpHi === hpLo ? 1 : (oreHP - hpLo) / (hpHi - hpLo); // same line as mining's _defaultYield
  return { oreHP, size, yieldU: Math.max(1, Math.round(yLo + (yHi - yLo) * t)) };
}

/**
 * A spawn spec for `spawnEntity` or `insertAsteroidFieldRock`; spends no rng.
 * `belt` is world._beltParams(sector).
 * `grain` picks the material and substance. It is a number wherever the belt should vary: the
 * pickers read it as one, and a slot name like `regrow:0:1` would give every rock the same stuff.
 */
export function makeFieldRock(seed, belt, {
  def, fieldId, slotId, grain = slotId, pos, size, oreHP, yieldU, angVel = 0, material, skinPlaceId, data: extra,
}) {
  const substance = rockSubstanceForSlot(seed, fieldId, grain);
  const data = environmentSurfaceData(material || adventureMaterialFor(def.id, seed, fieldId, grain), {
    typeId: def.id,
    tier: def.tierCap,
    tierCap: Math.min(def.tierCap, belt.tierCap ?? def.tierCap),
    oreHP, oreHPMax: oreHP, yieldU,
    ecologyFingerprint: belt._ecologyFingerprint || null,
    size, pctEjected: 0, respawnSec: belt.respawnSec || 120,
    fieldId,
    asteroidSlotId: String(slotId),
    // Row 495: a field's hero rock wears the hand-made body of the substance it is made of.
    ...(skinPlaceId ? {
      authoredGeologySkin: true,
      placeId: authoredRockPlaceId(substance, size) || skinPlaceId,
      placeTargetRadius: size,
    } : {}),
    ...extra,
  });
  const density = applyRockSubstance(data, substance);
  data.seams = deriveAsteroidSeams(seed, rockIdentityKey({ data }), size, { hash32, mulberry32 });
  return {
    type: 'asteroid',
    pos,
    rot: 0,
    angVel,
    radius: size,
    mass: Math.round(asteroidMass(belt._homeSectorId, size) * density),
    hull: oreHP,
    hullMax: oreHP,
    collides: true,
    // The render mesh's displaced bumps exceed entity.radius; the collider covers them.
    physicsBody: { radius: asteroidColliderRadius(def.id, size) },
    data,
    homeSectorId: belt._homeSectorId,
  };
}
