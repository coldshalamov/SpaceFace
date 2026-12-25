// Hull loss can cool the bell. Only combat-confirmed drive loss interrupts it.
/** Hull fraction below which the drive starts to gutter. */
export const DRIVE_HULL_FAIL_FRAC = 0.4;
/** Hull fraction below which the bell is dying and sputters hard. */
export const DRIVE_HULL_CRITICAL_FRAC = 0.12;

/** Frozen no-op answer for an intact or unknown hull — shareable, never allocated. */
export const DRIVE_DYING_INTACT = Object.freeze({
  fail: 0, cool: 0, sputter: 0, dim: 1, turbulenceAdd: 0,
});

/**
 * Pass reusable output for a damaged drive. Healthy drives return DRIVE_DYING_INTACT. `hullFrac` is the hull the sim owns (0..1, unknown reads intact);
 * `sputterPhase` advances with sim dt on the ship record; `entityPhase` is the entity's
 * static offset so a crowd does not sputter in unison. The same inputs always answer the
 * same way — no ambient randomness.
 */
export function resolveDyingDrive(hullFrac, sputterPhase = 0, entityPhase = 0, accessibility = null, drive = null, out = null) {
  const frac = Number.isFinite(hullFrac) ? Math.max(0, Math.min(1, hullFrac)) : 1;
  const failed = drive?.destroyed || drive?.effectiveDisabled;
  if (frac <= 0 || (!failed && frac >= DRIVE_HULL_FAIL_FRAC)) return DRIVE_DYING_INTACT;
  const fail = failed ? 1 : (DRIVE_HULL_FAIL_FRAC - frac) / DRIVE_HULL_FAIL_FRAC;
  const critical = failed || frac < DRIVE_HULL_CRITICAL_FRAC;
  // A wounded bell misses beats: deterministic sputter on the ship's own phase.
  const beat = !failed || accessibility?.reducedMotion || accessibility?.reducedFlash ? 0
    : Math.max(0, Math.sin((Number(sputterPhase) || 0) * 13 + (Number(entityPhase) || 0) * 6.283));
  const sputter = failed ? beat * 0.75 : 0;
  const cool = fail * (critical ? 0.85 : 0.5);
  // Ember lean: green and blue collapse harder than red, so the bell reads burnt, not gray.
  const dim = Math.max(0.15, 1 - cool * 0.72 - sputter * 0.55);
  out ??= {};
  out.fail = fail;
  out.cool = cool;
  out.sputter = sputter;
  out.dim = dim;
  out.turbulenceAdd = fail * 0.8;
  return out;
}

/**
 * Apply one dying answer to one plume slot (plain object with color[3] and turbulence —
 * the same slot shape the drive-mode heat pass writes). Red falls last: the picture cools
 * toward ember instead of toward flat gray.
 */
export function applyDyingDriveToSlot(slot, dying) {
  if (!slot || !dying || !(dying.fail > 0)) return;
  const d = dying.dim;
  slot.color[0] *= Math.min(1, d * 1.35);
  slot.color[1] *= Math.max(0.08, d);
  slot.color[2] *= Math.max(0.04, d * 0.8);
  slot.turbulence = (slot.turbulence || 0) + dying.turbulenceAdd;
}
