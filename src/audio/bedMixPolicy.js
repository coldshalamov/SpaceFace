// Continuous mix calculations for engine, field, score and mining updates.
import { clamp } from '../core/math.js';
import { SECTOR_PALETTE_CLASSES } from '../data/sectors.js';
import { mountCooldownS } from '../data/weapons.js';

// Combat choreography: the mix builds with threat instead of sitting flat. `rt.threat`
// (recomputed at MUSIC_RECOMPUTE_S) leans the combat fader in and the music fader out, and a
// continuous pressure bed rides the combat bus so escalation is audible between shots.
// Everything is bounded — the limiter still owns the ceiling.
export const PRESSURE_MIX = Object.freeze({
  combatLift: 0.14,     // combat bus fader lift at full threat (~+1.2 dB)
  musicDuck: 0.30,      // music bus fader dip at full threat (~-3 dB)
  bedBaseGain: 0.004,   // floor once engaged — pressure never quite zero under threat
  bedGain: 0.075,       // bandpassed noise layer peak at full threat
  bedBaseHz: 180,
  bedSpanHz: 1500,
  bedQ: 0.9,
  subHz: 38,
  subGain: 0.05,
  subAt: 0.55,          // sub-osc growl opens above this threat
  ledgerS: 0.25,        // bus-meter sample cadence
  ledgerCap: 240,       // 60 s of meter history, preallocated ring
});

/** Silence floor for the combat pressure bed once nothing is still threatening. */
export const QUIET_BED_GAIN = 0.0001;

/**
 * The crowded bed follows live threats. A recent-damage tail, with no hostile,
 * encounter, or doctrine still in the picture, does not keep the growl.
 * Docked flight is quiet even if the damage window has not expired.
 */
export function combatPressureThreat(context, docked) {
  if (docked || !context) return 0;
  if ((context.committedHostiles || 0) > 0
    || context.activeEncounter || context.doctrineThreat
    || (context.nearbyHostiles || 0) > 0) {
    return clamp(Number(context.threat) || 0, 0, 1);
  }
  return 0;
}

export function pressureBedGainForThreat(threat) {
  const t = clamp(Number(threat) || 0, 0, 1);
  if (t <= 0.02) return QUIET_BED_GAIN;
  return PRESSURE_MIX.bedBaseGain + Math.pow(t, 1.6) * PRESSURE_MIX.bedGain;
}

/** SF-233 — a swell is evidence, not a timer on the anomaly palette. */
export function resolveAnomalyEvidenceCue(input = {}) {
  const type = String(input.type || input.poiType || input.kind || '').toLowerCase();
  const anomaly = type === 'anomaly' || input.anomaly === true;
  const evidence = input.scanned === true || input.perceived === true;
  if (!anomaly || !evidence || input.hostile === true && !evidence) {
    return Object.freeze({ play: false, recipeId: null, caption: null });
  }
  if (!anomaly || !evidence) return Object.freeze({ play: false, recipeId: null, caption: null });
  return Object.freeze({
    play: true,
    recipeId: 'sfx_anomaly_swell',
    gain: 0.22,
    caption: 'Anomaly evidence.',
  });
}

export function originShiftReset(prevSeq, nextSeq) {
  const next = Number(nextSeq);
  if (!Number.isFinite(next) || !Number.isFinite(Number(prevSeq))) return false;
  return next !== Number(prevSeq);
}

export function voiceInheritsOwner(voice, entity) {
  if (Number.isSafeInteger(voice?._trackOwnerGeneration)) {
    return entity?.occupantGeneration === voice._trackOwnerGeneration && entity.alive !== false;
  }
  if (!voice || voice._trackEntity == null) return true;
  return entity != null && voice._trackEntity === entity;
}

/**
 * Hull-breach acoustics. Below `engageBelow` hull the cabin is venting: the physical buses run
 * through a low-pass (external roar conducts through the seat rather than the air), a conduction
 * bed opens under everything, and the frame groans. Hysteresis keeps the state from chattering
 * on the threshold; ui/comms stay open — the cockpit speaker and radio are inside the pressure.
 */
export const HULL_BREACH_MIX = Object.freeze({
  engageBelow: 0.34,     // hull fraction where the cabin starts venting
  releaseAbove: 0.46,    // hysteresis: pressure is treated as restored above this
  openHz: 20000,
  minCutHz: 620,         // deepest muffle — hollow and dead, not silent; the seat still talks
  filterTauS: 0.18,
  intensityTauS: 0.35,   // approach time toward the hull-driven target
  bedPeak: 0.16,         // conducted-rumble gain at zero hull
  subPeak: 0.055,
  busLevel: 8.3,         // rumble bus at default sliders: the lift the fight got, so the bed keeps up with it
  groanMinS: 2.4,
  groanVarS: 2.8,
});

/**
 * Resolve breach on/off + muffle intensity from player hull state. Pure — the caller owns
 * hysteresis state (`active` is the previous latch), smoothing, and node writes.
 * @returns {{active:boolean, intensity:number, edge:'enter'|'exit'|null, exitSilent:boolean}}
 */
export function resolveBreachState(input = {}, out = {}) {
  const hullPct = Number.isFinite(input.hullPct) ? clamp(input.hullPct, 0, 1) : 1;
  const alive = input.alive !== false;
  const docked = input.docked === true;
  const was = input.active === true;
  const enter = !was && alive && !docked && hullPct <= HULL_BREACH_MIX.engageBelow;
  const exit = was && (!alive || docked || hullPct >= HULL_BREACH_MIX.releaseAbove);
  out.active = enter || (was && !exit);
  // Intensity rides the engage threshold so the muffle eases in, then deepens toward zero hull.
  out.intensity = out.active ? clamp(1 - hullPct / HULL_BREACH_MIX.engageBelow, 0, 1) : 0;
  out.edge = enter ? 'enter' : exit ? 'exit' : null;
  // Dying mid-breach: pressure is gone for good — no repressurize hiss over a corpse.
  out.exitSilent = exit && !alive;
  return out;
}

/**
 * Dead-trigger detection — a pure read of the same mount records weapons.js services. A press
 * that cannot produce any shot (every mount cooling down, capacitor dry, overheated, venting, or
 * unarmed) earns one solenoid clack on the press edge. "Cycling soon" (a mount inside the ready
 * window) stays silent: the trigger works, it just isn't time.
 */
export const DRY_FIRE = Object.freeze({
  readyWindowS: 0.3,
  gain: 0.42,
});

export function resolveDryFireReadiness(player, state) {
  const mounts = player && player.data && Array.isArray(player.data.weapons) ? player.data.weapons : [];
  if (!mounts.length) return { clack: true, reason: 'unarmed' };
  const cap = player && (Number.isFinite(player.cap) ? player.cap
    : (player.data && player.data.derived && Number.isFinite(player.data.derived.cap)
      ? player.data.derived.cap : null));
  const simT = state && Number.isFinite(state.simTime) ? state.simTime : 0;
  const combat = player.data && player.data.combat;
  const locked = !!(combat && combat.lockTarget != null && Number(combat.lockProgress) >= 1);
  let soonestReadyS = Infinity;
  let anyBlocked = false, needsLock = false;
  for (const w of mounts) {
    if (!w || typeof w !== 'object') continue;
    const energyCost = Number.isFinite(w.energyCost) ? w.energyCost : 0;
    // Continuous beams sip per-tick energy — any meaningful capacitor charge keeps them live.
    const costNow = w.continuous ? energyCost / 60 : energyCost;
    const heatPerShot = Number.isFinite(w.heat) && w.heat > 0 ? w.heat : 0;
    const heatMax = heatPerShot > 0 && Number.isFinite(w.heatMax) && w.heatMax > 0 ? w.heatMax : Infinity;
    const heat = Number.isFinite(w._heat) ? w._heat : 0;
    // Homing tubes only release with a lock; an unlocked tube counts as blocked-by-lock.
    const lockBlocked = w.tracking === 'homing' && !locked;
    const mountLocked = Number.isFinite(w._lockUntil) && simT < w._lockUntil;
    const blocked = mountLocked || lockBlocked
      || (cap != null && cap < costNow)
      || heat >= heatMax;
    if (blocked) { anyBlocked = true; needsLock ||= lockBlocked; continue; }
    const readyIn = mountCooldownS(w, simT);
    if (readyIn < soonestReadyS) soonestReadyS = readyIn;
  }
  if (soonestReadyS === Infinity) return { clack: true, reason: anyBlocked ? 'blocked' : 'unarmed', needsLock };
  return soonestReadyS > DRY_FIRE.readyWindowS
    ? { clack: true, reason: 'cycling' }
    : { clack: false, reason: 'armed' };
}

export function getPaletteClassName(sector) {
  if (!sector) return 'core';
  if (sector.palette) {
    if (sector.palette === SECTOR_PALETTE_CLASSES.belt) return 'belt';
    if (sector.palette === SECTOR_PALETTE_CLASSES.fringe) return 'fringe';
    if (sector.palette === SECTOR_PALETTE_CLASSES.anomaly) return 'anomaly';
    if (sector.palette === SECTOR_PALETTE_CLASSES.viscera) return 'anomaly';
  }
  const id = sector.id || '';
  if (id.includes('belt') || id.includes('forge') || id.includes('drift')) return 'belt';
  if (id.includes('fringe') || id.includes('reach') || id.includes('expanse')) return 'fringe';
  if (id.includes('anomaly') || id.includes('choir') || id.includes('vael')) return 'anomaly';
  return 'core';
}

export const DRILL_GRIND_LOOP_ID = 'sfx_mining_drill_grind';

// Pure mix target for the drill bed. Heat raises RPM/brightness while a depleted capacitor sags;
// hardness adds load without spawning another voice. This remains presentation-only.
export function drillGrindMix(drillState, out = {}) {
  const active = !!(drillState && drillState.active && drillState.avatar && drillState.avatar.isDrilling);
  const heat = clamp((Number(drillState && drillState.drillTemp) || 0) / 100, 0, 1);
  const energy = clamp((Number(drillState && drillState.drillEnergy) || 0) / 100, 0, 1);
  const target = drillState && drillState.avatar && drillState.avatar.drillTarget;
  const tile = target && drillState.field && drillState.field[target.col] && drillState.field[target.col][target.row];
  const hardness = clamp((Number(tile && tile.hardness) || 1) / 2.4, 0, 1);
  const energyStrain = 1 - energy;
  out.active = active;
  out.gain = 0.58 + hardness * 0.18 + heat * 0.08;
  out.rate = clamp(0.92 + heat * 0.28 + hardness * 0.06 - energyStrain * 0.12, 0.78, 1.26);
  out.filterHz = clamp(480 + heat * 420 + hardness * 220 - energyStrain * 100, 360, 1120);
  return out;
}

// Law §8/§9 envelope: fade in on enter (<= 600 ms), fade out on retract.
export const MINE_BED_FADE_IN_S = 0.55;

export const MINE_BED_FADE_OUT_S = 0.45;

export const MINE_BUS_PEAK = 1;

// Sub-fader peaks under the mine bus, referred to the AMBIENT bus input so they can be compared
// against what already ships there: the station hum enters at 0.038–0.045 and a `sfx_mining_*`
// one-shot at audioRecipeBasePeak('mining') 0.3 x the 0.8 cue gain = 0.24.
//   • bed: two unity room oscillators x roomGain 0.5, plus air at 0.20 => 1.2 into this fader, so
//     0.10 lands the room tone at ~0.12 — about 3x the station hum. Present, not a hangar.
//   • grind: a unity noise layer plus its oscillator bed (<= 1.42) x the mix gain (<= 0.76), so
//     0.22 lands the loudest possible bore at ~0.24 — level with a foreground mining one-shot,
//     which is right for the primary action sound of the screen and no hotter.
// test/asteroid-sound-routing.test.mjs §7 MEASURES both off the live graph rather than trusting
// this arithmetic, and pins them against those two shipped references.
export const MINE_BED_PEAK = 0.10;

export const MINE_GRIND_PEAK = 0.22;

// ---- grind: three hardness layers, crossfaded by the target cell's material ----
export const MINE_GRIND_LAYERS = Object.freeze(['matrix', 'basalt', 'locked']);

// Centres in `materialHardness()` units (src/systems/drill.js): regolith/dirt sits at 0.75, plain
// and deep rock climb 1.15 -> 2.0 (the generator's hardest plain rock is 1.15 + 0.85), and the
// locked centre is deliberately parked ABOVE that ceiling so no ungated cell is ever mistaken for
// a locked one — the tier gate, not the hardness, is what selects the metallic skate. The test
// pins these against the live materialHardness() so the two tables cannot drift apart.
export const MINE_GRIND_CENTRES = Object.freeze({ matrix: 0.75, basalt: 1.5, locked: 2.6 });

/** Local mirror of drill.js `materialHardness` — audio must not import the sim. */
export function mineTileHardness(tile) {
  if (!tile || tile.type === 'empty') return 0;
  if (Number.isFinite(tile.hardness)) return Math.max(0.35, tile.hardness);
  if (tile.type === 'gas') return 0.5;
  if (tile.type === 'dirt') return 0.75;
  if (tile.type === 'vein') return 1.15;
  return 1.45;
}

/**
 * Pure mix target for the three-layer grind. Selection is a function of the TARGET CELL only
 * (type, hardness, tier gate); bore progress and heat drive intensity, never layer choice.
 * `boring: false` returns a silent, layer-less result — the law's "silent when not boring".
 */
export function mineGrindLayers(tile, opts = {}, out = null) {
  const c = MINE_GRIND_CENTRES;
  const hardness = mineTileHardness(tile);
  const gated = Math.max(1, Math.trunc(Number(tile && tile.tierReq) || 1)) > 1
    || String((tile && tile.type) || '') === 'exotic';
  const bore = clamp(Number(opts.bore) || 0, 0, 1);
  const heat = clamp(Number(opts.heat) || 0, 0, 1);
  const energy = clamp(opts.energy == null ? 1 : Number(opts.energy), 0, 1);
  const weights = (out && out.weights) || { matrix: 0, basalt: 0, locked: 0 };
  weights.matrix = 0; weights.basalt = 0; weights.locked = 0;
  if (gated) {
    // A cell the bit is not rated for reads as the locked layer no matter how soft the stone is:
    // that metallic skate IS the information.
    weights.locked = 1;
    weights.basalt = clamp((hardness - c.matrix) / (c.locked - c.matrix), 0, 1) * 0.35;
  } else if (hardness <= c.matrix) {
    weights.matrix = 1;
  } else if (hardness >= c.locked) {
    weights.locked = 1;
  } else if (hardness <= c.basalt) {
    const t = (hardness - c.matrix) / (c.basalt - c.matrix);
    weights.matrix = 1 - t; weights.basalt = t;
  } else {
    const t = (hardness - c.basalt) / (c.locked - c.basalt);
    weights.basalt = 1 - t; weights.locked = t;
  }
  const sum = weights.matrix + weights.basalt + weights.locked || 1;
  weights.matrix /= sum; weights.basalt /= sum; weights.locked /= sum;
  let layer = 'matrix';
  if (weights.basalt > weights[layer]) layer = 'basalt';
  if (weights.locked > weights[layer]) layer = 'locked';
  const active = !!opts.boring && hardness > 0;
  const res = out || {};
  res.active = active;
  res.layer = active ? layer : null;
  res.hardness = hardness;
  res.gated = gated;
  res.bore = bore;
  res.weights = weights;
  // Rises with bore progress (law §5 "Bore progress"), sags on a flat capacitor.
  res.gain = active ? clamp(0.34 + bore * 0.34 + heat * 0.08 - (1 - energy) * 0.10, 0, 1) : 0;
  res.rate = clamp(0.92 + heat * 0.24 - (1 - energy) * 0.12, 0.78, 1.24);
  res.filterHz = clamp(1180 - hardness * 300 + bore * 220 + heat * 180, 240, 1500);
  return res;
}

// Heat thresholds for the derived critical/vent edges (drill.js clamps drillTemp to 0..100 and
// latches `overheated` at 100).
export const MINE_HEAT_CRITICAL = 78;

export const MINE_HEAT_RELIEF = 46;
