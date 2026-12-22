// PQ-176.03 — what the fit screen says before the player commits.
//
// Only ordnance draws on the capacitor when the player holds the trigger.
// Use the same classification as fitting, prediction and live fire.

import { MODULES } from '../../data/modules.js';
import { arsenalSentence } from '../../data/arsenalIdentity.js';
import { WEAPONS, usesOrdnance } from '../../data/weapons.js';
import { SHIPS } from '../../data/ships.js';
import { buildWeaponList, getDerivedStats } from '../../systems/ships.js';

const MODULE_BY_ID = new Map(MODULES.map((moduleDef) => [moduleDef.id, moduleDef]));
const WEAPON_BY_ID = new Map(WEAPONS.map((weaponDef) => [weaponDef.id, weaponDef]));
const SHIP_BY_ID = new Map(SHIPS.map((shipDef) => [shipDef.id, shipDef]));

function finite(value, fallback = 0) {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}

function round3(value) {
  if (!Number.isFinite(value)) return value;
  return Math.round(value * 1000) / 1000;
}

/** One player line, or '' when the text is blank or would wrap to a second line. */
export function oneLineSentence(value) {
  if (typeof value !== 'string') return '';
  const line = value.trim();
  if (!line || /[\r\n]/.test(line)) return '';
  return line;
}

function rateText(value) {
  const number = Math.round(finite(value, 0) * 10) / 10;
  return Number.isInteger(number) ? String(number) : number.toFixed(1);
}

export function secondsUntilEmpty(max, draw, regen) {
  const net = draw - Math.max(0, regen);
  return net > 0 ? Math.max(0, max) / net : Infinity;
}

export function fittedFireRates(runtime, def) {
  const rof = finite(runtime.rof, finite(def.rof));
  const lock = (runtime.tracking || def.tracking) === 'homing'
    ? finite(runtime.lockTimeS, finite(def.lockTimeS)) : 0;
  // The Thermal Cooker ticks eight times per second. A beam with no
  // authored tick rate already gives its damage as a per-second value.
  const shotsPerS = rof > 0 ? 1 / Math.max(1 / rof, lock) : def.continuous ? 1 : 0;
  const energyPerS = usesOrdnance(def, runtime)
    ? finite(runtime.energyCost, finite(def.energyCost)) * shotsPerS : 0;
  return { shotsPerS, energyPerS };
}

export const ACCELERATOR_NO_GUN = 'No compatible gun fitted. An Accelerator speeds direct guns and beams only.';

/**
 * Whether this fit carries a gun an Accelerator changes: a mounted direct gun or a beam. The
 * Saucer's built-in emitters count; the legacy starter fallback does not. Ordnance keeps its own
 * flight, emergent tools launch from their own table, and a flame cone takes neither the speed
 * nor the reach.
 */
export function acceleratorHasGun(shipDef, fittings) {
  return !!shipDef && buildWeaponList(shipDef, fittings, true, null, false).some((runtime) => {
    const def = WEAPON_BY_ID.get(runtime.defId);
    return !!def && !def.retiredInto && !def.emergentPrimitive && !usesOrdnance(def, runtime)
      && (def.continuous || (!(def.coneHalfAngleDeg > 0) && (def.projSpeed == null || def.projSpeed > 0)));
  });
}

export function sustainedFireForFit(shipId, fittings = [], player = null) {
  const shipDef = SHIP_BY_ID.get(shipId);
  const derived = shipDef ? getDerivedStats(shipId, fittings, player) : null;
  const runtimes = shipDef ? buildWeaponList(shipDef, fittings, true, derived) : [];
  let gunCount = 0, energyDrawPerS = 0;
  for (const runtime of runtimes) {
    const def = WEAPON_BY_ID.get(runtime.defId);
    if (!def) continue;
    const rate = fittedFireRates(runtime, def);
    if (!rate.shotsPerS) continue;
    gunCount++;
    energyDrawPerS += rate.energyPerS;
  }
  const capMax = finite(derived?.capMax);
  const capRegenPerS = finite(derived?.capRegen);
  const seconds = gunCount ? secondsUntilEmpty(capMax, energyDrawPerS, capRegenPerS) : null;
  const limit = !gunCount ? 'none' : Number.isFinite(seconds) ? 'energy' : 'open';
  let sentence = 'No gun fitted.';
  if (gunCount && !energyDrawPerS) sentence = 'Hold fire continuously, even with an empty capacitor.';
  if (energyDrawPerS > 0) {
    sentence = `Ordnance draws ${rateText(energyDrawPerS)}/s. `
      + (limit === 'open' ? 'Recharge keeps up.' : `Expect about ${rateText(seconds)} s before recharge limits ordnance.`);
  }
  // An Accelerator with nothing it can speed up (fh2-refvid-02). The shop says the same
  // line before the purchase (outfittingJobImpact).
  const acceleratorFitted = (fittings || []).some((id) => {
    const m = id && MODULE_BY_ID.get(id);
    return !!(m && m.mods && Number(m.mods.weaponProjSpeedPct) > 0);
  });
  if (acceleratorFitted && !acceleratorHasGun(shipDef, fittings)) sentence = ACCELERATOR_NO_GUN;
  return Object.freeze({
    gunCount, limit, seconds: round3(seconds), energySeconds: round3(seconds),
    energyDrawPerS: round3(energyDrawPerS), capRegenPerS: round3(capRegenPerS),
    capMax: round3(capMax), sentence,
  });
}

/** The turn the profile already predicts, as one line. Empty when the profile has no radius. */
export function turnRadiusSentence(predictions) {
  const radius = predictions && predictions.turnRadiusWu;
  if (!(radius > 0)) return '';
  return `At fight speed the turn radius is ${Math.round(radius)} m.`;
}

/** The reversal the profile already predicts, as one line. Empty when it was not computed. */
export function reversalSentence(predictions) {
  const seconds = predictions && predictions.reversalTimeS;
  if (!(seconds > 0)) return '';
  return `A full reversal takes ${rateText(seconds)} s.`;
}

function composeWeaponLine(def) {
  if (def.emergentPrimitive) return 'Fires without drawing power.';
  if (def.continuous) return 'Hold fire to keep the beam on target.';
  if (def.tracking === 'homing') return 'Locks, then flies the shot in.';
  if (def.tracking === 'auto_turret') return 'Aims itself and fires into its arc.';
  return usesOrdnance(def) ? 'Uses capacitor charge with each launch.' : 'Hold fire for a steady stream of shots.';
}

function composeModuleLine(def) {
  const mods = def.mods || {};
  if (mods.masslineHeadId === 'tractor' || mods.magnetRange) return 'Picks up what you fly over without stopping on it.';
  if (mods.masslineHeadId === 'elastic_whip') return 'Stores the stretch of a swing and gives it back as a snap.';
  if (mods.masslineHeadId === 'frame_coupler') return 'Holds a tow on a hitch so the load turns with you.';
  if (mods.masslineHeadId === 'monofilament_sweep') return 'A taut swing cuts a hostile line.';
  if (mods.masslineHeadId === 'transverse_snare') return 'A hull that crosses your line gets snatched.';
  if (mods.masslineHeadId === 'twin_bridle') return 'Anchors two points at once.';
  if (mods.weaponProjSpeedPct) return 'Your shots fly faster, so they reach sooner with less lead. Beams reach further instead.';
  if (mods.swingDrive) return 'A dash on a taut line swings you around the anchor.';
  if (mods.phaseBlink) return 'Hold Shift. A shadow of the ship sits ahead. Release, and you are there.';
  if (mods.countermeasure && mods.countermeasure.kind === 'chaff') return 'Breaks a missile lock and pulls the shot off you.';
  if (mods.countermeasure && mods.countermeasure.kind === 'ecm') return 'Jams a missile so it stops turning toward you.';
  if (mods.countermeasure && mods.countermeasure.kind === 'decoy') return 'Puts a false contact in the water and missiles go for it.';
  if (mods.repulsionTrap) return 'Brake and throw to drop a charge behind you that shoves whoever flies into it.';
  if (def.slotType === 'mining') return 'Cuts ore while you hold it on the rock.';
  if (def.slotType === 'engine') return 'Changes how hard you push and how fast you can run.';
  if (def.slotType === 'thruster') return 'Changes how the hull turns, slides and stops.';
  if (def.slotType === 'shield' || mods.shieldFlat) return 'Adds shield that keeps coming back while you fly.';
  if (mods.cargoFlat || mods.hiddenCargoPct) return 'Changes what the hold can carry.';
  if (finite(def.mass, 0) > 0) return 'You carry its mass, and that is what the ship feels.';
  return 'Fitted, and it does not change how the ship flies.';
}

/** The one line the fit row shows for a module or a gun the player can put on the ship. */
export function airSentenceForId(id) {
  const moduleDef = MODULE_BY_ID.get(id);
  if (moduleDef) return oneLineSentence(arsenalSentence(moduleDef)) || composeModuleLine(moduleDef);
  const weaponDef = WEAPON_BY_ID.get(id);
  if (weaponDef) return oneLineSentence(arsenalSentence(weaponDef)) || composeWeaponLine(weaponDef);
  return '';
}

/** One sentence per fitted id, in fit order, duplicates collapsed. */
export function moduleSentencesForFittings(fittings = []) {
  const rows = [];
  const seen = new Set();
  for (const id of fittings) {
    if (!id || seen.has(id)) continue;
    seen.add(id);
    rows.push(Object.freeze({ id, sentence: airSentenceForId(id) }));
  }
  return Object.freeze(rows);
}
