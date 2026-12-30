/**
 * Drive envelopes for the player plume.
 *
 * WHY THIS EXISTS
 * ---------------
 * The plume used to read its intensity from `Math.max(drive, throttle, ...)` — an unsmoothed maximum
 * of instantaneous inputs — and plume length and width were computed straight from it. Pressing
 * forward was therefore a literal one-frame step from idle to full, which is the "clips from small to
 * big instantly" the owner rejected. Boost was the only channel with any smoothing, which is exactly
 * why boost was the only part that read as animated.
 *
 * The same maximum also meant speed could never contribute: at full throttle the throttle term
 * always won, so "hauling ass" had no visual consequence at all. Speed is a weighted share of the
 * target here, not a competitor for it.
 *
 * Every transition is asymmetric, and every release is slower than its own attack, because a drive
 * cools more slowly than it lights.
 */

import { finiteOr } from '../../../core/math.js';

/** Faint bell glow when the drive is alive but making no thrust. */
export const IDLE_FLOOR = 0.06;

/**
 * Threshold above which the drive is actually throwing mass. Sits above IDLE_FLOOR so a lit but
 * unfired drive glows in the bell without laying down a contrail or counting as thrust anywhere else.
 * Anything that asks "is this engine firing?" must use this, not a separate hand-picked number — the
 * two drifting apart is what left the drive permanently "emitting" while parked.
 */
export const EMIT_FLOOR = IDLE_FLOOR * 1.35;

/** Share of the drive target owned by airspeed rather than by the throttle. */
export const SPEED_SHARE = 0.25;

/**
 * Time constants in seconds. A stopped or braking drive cuts quickly.
 * On release in flight, the spring loses 97% of its pressure in 0.6 s.
 */
export const RATES = Object.freeze({
  spoolRiseTau: 0.05,
  spoolFallTau: 0.06,
  coastFallTau: 0.21,
  // Boost release: the core normalizes in about 0.2 s (fh2-refvid-03 state table), so the
  // one-pole fall is mostly spent by then; the recorded trail outlives it on its own clock.
  boostFallTau: 0.10,
});

/**
 * The spool is a CRITICALLY DAMPED SPRING, not a one-pole filter (slice 1, thruster lifecycle).
 *
 * A one-pole filter has its steepest slope on the very first frame, so a key press jumped the spool
 * 0 -> 0.26 in 17 ms and the whole jet appeared two-thirds grown. A critically damped spring starts
 * with zero slope, accelerates, then settles: the jet is born small and opens up. It also keeps its
 * velocity when the target changes mid-flight, so a re-press during a release bends smoothly instead
 * of kinking.
 *
 * `omega = SPRING_K / tau` keeps RATES the single source of timing (the G10 windows are expressed
 * through it): with K = 1.9 the rise reaches 90% of its target in ~0.10 s and the fall passes the
 * `PLUME_DARK` threshold in ~0.17 s from a full-speed hold, both inside the Wave G10 windows
 * (grown 120 ms, dark 250 ms).
 */
export const SPRING_K = 1.9;

/**
 * Spool below which the plume is dark. Mirrors `THROTTLE_WINDOWS.plumeDark` (the Wave G10 contract).
 * Everything that draws the live jet reaches zero CONTINUOUSLY as the spool approaches this value, so
 * the later hard zero is never a visible pop.
 */
export const PLUME_DARK = 0.02;

/** Spool span above `PLUME_DARK` over which length and radiance ramp in from nothing. */
export const PLUME_BORN_SPAN = 0.20;

/** Seconds a boost takes to grow at the bells: the time the push itself takes. */
export const BOOST_GROW_S = 0.15;

/** One-shot dash flare: grows with the push, holds briefly, then a long cooling tail. */
export const DASH_ENVELOPE = Object.freeze({
  attackS: BOOST_GROW_S,
  sustainS: 0.12,
  releaseS: 0.62,
});

const DASH_TOTAL_S = DASH_ENVELOPE.attackS + DASH_ENVELOPE.sustainS + DASH_ENVELOPE.releaseS;

export function createDriveEnvelope() {
  return {
    spool: 0,
    spoolVel: 0,
    boost: 0,
    dash: 0,
    dashAge: -1,
    lit: false,
  };
}

/**
 * Exact critically damped spring step (no allocation). Returns the new position and writes the new
 * velocity back onto `state.spoolVel`.
 */
function stepSpoolSpring(state, target, omega, d) {
  const x0 = state.spool;
  const v0 = Number.isFinite(state.spoolVel) ? state.spoolVel : 0;
  const w = Math.max(1e-3, omega);
  const dx = x0 - target;
  const e = Math.exp(-w * d);
  const j = v0 + w * dx;
  let x = target + (dx + j * d) * e;
  let v = (v0 - w * j * d) * e;
  if (x < 0) { x = 0; if (v < 0) v = 0; }
  if (x > 1.4) { x = 1.4; if (v > 0) v = 0; }
  state.spoolVel = v;
  return x;
}

/**
 * Continuous "born" ramp for the live jet: 0 at `PLUME_DARK`, 1 by `PLUME_DARK + PLUME_BORN_SPAN`.
 * Replaces the old 10% length / 45% radiance floors that made the jet appear and vanish at a third
 * of its size.
 */
export function plumeBornRamp(spool) {
  return smoothstep01(PLUME_DARK, PLUME_DARK + PLUME_BORN_SPAN, spool);
}

/**
 * Sample the one-shot dash flare. Attack over the push, brief hold, long cooling release.
 * @param {number} age seconds since the dash fired, or negative when idle
 */
export function sampleDashFlare(age) {
  if (!(age >= 0)) return 0;
  const { attackS, sustainS, releaseS } = DASH_ENVELOPE;
  if (age < attackS) return attackS <= 0 ? 1 : age / attackS;
  if (age < attackS + sustainS) return 1;
  const rel = age - attackS - sustainS;
  if (rel >= releaseS) return 0;
  const u = rel / releaseS;
  // Quadratic tail: the flare dumps most of its brightness quickly and then lingers, which reads as
  // cooling rather than as a linear fade-out.
  return (1 - u) * (1 - u);
}

/** The age at which a cooling flare has fallen to `level` (0..1]. */
function coolingAge(level) {
  return DASH_ENVELOPE.attackS + DASH_ENVELOPE.sustainS + DASH_ENVELOPE.releaseS * (1 - Math.sqrt(level));
}

/**
 * Resolve the drive target from pilot input, before smoothing.
 *
 * Speed contributes SPEED_SHARE of the target only while the throttle is open. Zero throttle is
 * dark, including a coast: the hand off the throttle puts the engine out.
 *
 * @param {number} throttle 0..1 commanded forward authority
 * @param {number} speedNorm 0..1 airspeed as a fraction of the ship's top speed
 */
export function resolveDriveTarget(throttle, speedNorm) {
  const cmd = Math.max(0, Math.min(1, throttle || 0));
  const spd = Math.max(0, Math.min(1, speedNorm || 0));
  // Zero throttle is a dark engine. Coasting does not keep the plume lit.
  if (cmd <= 0.001) return 0;
  // smoothstep(0.05, 0.35, cmd)
  const t = Math.max(0, Math.min(1, (cmd - 0.05) / 0.30));
  const gate = 0.35 + 0.65 * (t * t * (3 - 2 * t));
  const blended = (1 - SPEED_SHARE) * cmd + SPEED_SHARE * spd * gate;
  return IDLE_FLOOR + (1 - IDLE_FLOOR) * Math.max(0, Math.min(1, blended));
}

/**
 * Advance the envelope. Mutates `state`; allocates nothing.
 *
 * @param {object} state from createDriveEnvelope
 * @param {{throttle:number, speedNorm:number, boosting:boolean, dashFired:boolean, stutter?:number, alive:boolean, coasting?:boolean}} input
 *   `stutter` is the flare level a tumbling hull's sputtering drive is held at this frame, 0 for none
 * @param {number} dt seconds
 */
export function integrateDriveEnvelope(state, input, dt) {
  const d = Math.max(0, dt || 0);
  const alive = input.alive !== false;

  const target = alive ? resolveDriveTarget(input.throttle, input.speedNorm) : 0;
  // Published so the plume slug can tell "the source is commanded" from "the source is dying".
  state.target = target;
  const spoolTau = target > state.spool ? RATES.spoolRiseTau
    : alive && input.coasting ? RATES.coastFallTau : RATES.spoolFallTau;
  state.spool = stepSpoolSpring(state, target, SPRING_K / Math.max(spoolTau, 1e-4), d);
  // A settled cold drive is exactly zero so the cold-sleep gates can see it.
  if (target === 0 && state.spool < 1e-4 && Math.abs(state.spoolVel) < 1e-3) {
    state.spool = 0;
    state.spoolVel = 0;
  }

  const boostTarget = alive && input.boosting ? 1 : 0;
  if (boostTarget > state.boost) state.boost = Math.min(boostTarget, state.boost + d / BOOST_GROW_S);
  else state.boost += (boostTarget - state.boost) * (1 - Math.exp(-d / RATES.boostFallTau));

  // The dash happened somewhere inside this frame, so its envelope starts one step in. Starting at
  // exactly zero would sample the very bottom of the attack and show nothing on the frame it fired.
  if (input.dashFired) state.dashAge = d;
  else if (input.stutter > 0) state.dashAge = coolingAge(input.stutter);
  else if (state.dashAge >= 0) state.dashAge += d;
  state.dash = sampleDashFlare(state.dashAge);
  // Retire on the clock, not on the sampled value. The envelope legitimately reads zero on its very
  // first frame because the attack starts at zero, so retiring on "dash <= 0" cancelled every flare
  // the instant it fired.
  if (state.dashAge > DASH_TOTAL_S) state.dashAge = -1;

  state.lit = state.spool > IDLE_FLOOR * 0.5;
  return state;
}

/**
 * Plume geometry driven by the envelope. Boost buys length and collimation, never width: a uniform
 * width multiply is what made boost read as a triangle inflating in place.
 *
 * LENGTH is the load-bearing number, because length is what the eye reads as the drive coming up. A
 * light touch on the throttle has to produce a genuinely short jet standing off the bell that then
 * lengthens; the failure this replaces was a full-length jet drawn at a lower opacity, which reads as
 * a decal fading in rather than as an engine lighting.
 *
 * Opacity is deliberately NOT scaled by the drive. Transparency is material, and how hard the engine
 * is running does not change how see-through its exhaust is — it changes how far the exhaust reaches
 * and how hot it is.
 *
 * @param {object} state envelope
 * @param {object} base recipe numbers
 * @param {object} out preallocated target
 */
export function resolvePlumeShape(state, base, out) {
  const spool = state.spool;
  const boost = state.boost;
  const dash = state.dash;

  // Zero command has already settled: no stub, no glow. Opacity stays a material only while the
  // drive is actually lit; a dark engine is dark.
  if (!(spool > PLUME_DARK)) {
    out.jetLength = 0;
    out.throatRadius = base.throatRadius;
    out.spread = base.spread;
    out.radiance = 0;
    out.opacity = 0;
    out.drive = 0;
    out.spool = spool;
    out.boost = boost;
    out.dash = dash;
    out.emitting = false;
    out.emitFloor = (EMIT_FLOOR - IDLE_FLOOR) / (1 - IDLE_FLOOR);
    return out;
  }

  const drive = Math.max(0, Math.min(1, (spool - IDLE_FLOOR) / (1 - IDLE_FLOOR)));

  // BORN FROM NOTHING. The old 10% length / 45% radiance floors meant the jet was already a third
  // of its size the instant it crossed the dark threshold, and snapped out of existence at that
  // size on the way down. `born` takes length and radiance to exactly zero AT `PLUME_DARK`, so the
  // hard zero above is continuous with this branch. Opacity stays a material (never a throttle).
  const born = plumeBornRamp(spool);
  out.jetLength = base.jetLength
    * (0.10 + drive * 0.90)
    * born
    * (1 + boost * 0.12 + dash * 0.55);
  out.throatRadius = base.throatRadius * (0.72 + drive * 0.28);
  out.spread = base.spread * (0.55 + drive * 0.45) * (1 - boost * 0.12);
  out.radiance = base.radiance * (0.45 + drive * 0.55) * born * (1 + boost * 0.45 + dash * 1.6);
  out.opacity = base.opacity;
  out.drive = drive;
  out.spool = spool;
  out.boost = boost;
  out.dash = dash;

  // One canonical firing decision, carried explicitly into the history recorder. The compatibility
  // threshold is expressed in the same normalized coordinate as `out.drive`; comparing that value
  // directly to raw-spool EMIT_FLOOR was a second, contradictory firing rule.
  out.emitting = spool >= EMIT_FLOOR;
  out.emitFloor = (EMIT_FLOOR - IDLE_FLOOR) / (1 - IDLE_FLOOR);
  return out;
}

/* ============================================================================================
 * E5 — THE APPEARANCE BOUNDARY BETWEEN THE JET AND THE RECORDED HISTORY
 * ============================================================================================
 *
 * The jet owns everything from the nozzle throat to the end of the instantaneous plume. The
 * history owns the recorded world-space path. The standard (VFX_TECHNIQUE_STANDARD §3, E5) asks
 * both to consume ONE shared appearance boundary so the pair reads as a single continuous thing
 * rather than two bright heads meeting at a join.
 *
 * This is the jet side of that boundary, published as data. It answers exactly one question:
 * "what does the jet look like where it hands over?" — width, radiance, colour, flow phase and
 * how many folds cross the seam. It is authoritative: the history consumer adapts to these
 * numbers. It never reaches into the history, never moves a recorded sample, and imports nothing
 * from the history's modules.
 *
 * WHERE THE BOUNDARY IS. Not at the far mesh vertex. Every sheet's material runs out before its
 * geometry does (`runout` in plasmaRibbons.js starts at life 0.64 and reaches zero at 1.0), so
 * the terminal vertex carries no material and describing it would hand the consumer a phantom.
 * The boundary is the station where the jet has spent about half its remaining material — the
 * last place it is still unambiguously the jet. That is HANDOFF_STATION below.
 */

/** Axial fraction of the designed jet length at which the jet hands over. See the note above. */
export const HANDOFF_STATION = 0.82;

/**
 * Constants of the ribbon fragment stage, evaluated once at HANDOFF_STATION so the handoff is a
 * derivation of the shipped shader rather than a second opinion about it. Each one names the
 * fragment expression it comes from (plasmaRibbons.js, RIBBON_FRAG).
 */
export const HANDOFF_TERMS = Object.freeze({
  /** `burn = exp(-vAxial * 1.35)` at the boundary. */
  burn: Math.exp(-HANDOFF_STATION * 1.35),
  /** `sear = exp(-vAxial * 9.0)` at the boundary — effectively cold. */
  sear: Math.exp(-HANDOFF_STATION * 9.0),
  /** `alight = 0.35 + vTongue * 1.15` at the mean tongue value of 0.5. */
  alight: 0.35 + 0.5 * 1.15,
  /** `emit` weights the burn term by 1.3 (the sear term contributes nothing this far out). */
  burnWeight: 1.3,
  /** Mean of `graze = min(5, 1/max(|N·V|, 0.22))` over a shell of sheet normals. */
  grazeMean: 1.75,
  /** `rad` adds `graze * 0.22`. */
  grazeWeight: 0.22,
  /** `rad` adds `uBoost * 0.40` and `uDash * 3.0`. */
  boostWeight: 0.40,
  dashWeight: 3.0,
  /** Mean of the `fold` desaturation gate `smoothstep(0.32, 0.78, |N·V|)`. */
  foldMean: 0.339,
  /** `col *= mix(vec3(0.29,0.24,0.70), vec3(1.0), fold*0.65 + sear*0.35)`. */
  foldTintFloor: Object.freeze([0.29, 0.24, 0.70]),
  /** Radius of the jet column at the throat, as a fraction of the throat radius. */
  coreRadiusFraction: 0.62,
  /** Mean per-sheet fan-out once the shear layer has broken down. */
  fanMean: 1.15,
  /** `radius += uSpread * pow(s, 0.7) * fan * 1.3`. */
  spreadWeight: 1.3,
  /** Sheets are not points: the far half-width adds to the column's outer edge. */
  sheetFarHalfWidth: 3.3 * 0.5,
  /** Travelling-wave defaults: `flow = s * axialFreq - t * flowRate`. */
  axialFreq: 3.2,
  flowRate: 2.6,
  /** Streamer sheets crossing the boundary when the recipe does not say. */
  foldCount: 12,
});

function smoothstep01(edge0, edge1, x) {
  if (!(edge1 > edge0)) return x >= edge1 ? 1 : 0;
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/**
 * The single reused result record.
 *
 * `resolveJetHandoff` is on the per-frame render path for every firing nozzle, so it allocates
 * nothing: it fills and returns this one object, `colorRGB` included. A caller that needs the
 * values past its own frame must copy them out — never retain the record itself.
 */
const HANDOFF_SCRATCH = {
  widthWU: 0,
  radiance: 0,
  colorRGB: [0, 0, 0],
  flowPhase: 0,
  foldCount: HANDOFF_TERMS.foldCount,
};

/**
 * Resolve the jet's appearance at its terminal station. Pure and allocation-free.
 *
 * @param {object|null} recipe a thruster recipe. Read, when present, in this order:
 *   `recipe.ribbon.{throatRadius,spread,radiance,jetLength}` (player plasma stream),
 *   then the flat `recipe.{exitRadiusWU,spread,radiance,lengthWU,ribbons}` (retro jets),
 *   then `recipe.jet.{exitRadiusWU,lengthWU}`, then `recipe.geometry.{baseWidth,baseLength}`
 *   (fleet family recipes). Colour comes from `recipe.volume` / the flat recipe
 *   `{coreColor,midColor,edgeColor}` triple. Anything missing falls back to the shipped
 *   player numbers, so a null recipe still returns a usable boundary.
 * @param {object|null} jetState the live jet, normally the object `resolvePlumeShape` filled.
 *   Reads `drive`, `boost`, `dash`, `jetLength`, `throatRadius`, `spread`, `radiance` and
 *   `time` (seconds; the plume's own flow clock — pass `0` if the consumer only wants the
 *   static part of the boundary). Every field is optional.
 * @returns {{widthWU:number, radiance:number, colorRGB:number[], flowPhase:number,
 *   foldCount:number}} the shared scratch record described above.
 */
export function resolveJetHandoff(recipe, jetState) {
  const r = recipe || null;
  const rib = (r && r.ribbon) || null;
  const jet = (r && r.jet) || null;
  const geo = (r && r.geometry) || null;
  const vol = (r && r.volume) || r || null;
  const s = jetState || null;

  const T = HANDOFF_TERMS;

  // ---- geometry of the boundary ------------------------------------------------------------
  const recipeThroat = finiteOr(
    rib && rib.throatRadius,
    finiteOr(r && r.exitRadiusWU, finiteOr(jet && jet.exitRadiusWU, finiteOr(geo && geo.baseWidth, 1.32))),
  );
  const recipeSpread = finiteOr(rib && rib.spread, finiteOr(r && r.spread, 1.7));
  const throat = Math.max(0, finiteOr(s && s.throatRadius, recipeThroat));
  const spread = Math.max(0, finiteOr(s && s.spread, recipeSpread));
  const drive = Math.max(0, Math.min(1.4, finiteOr(s && s.drive, 1)));
  const boost = Math.max(0, finiteOr(s && s.boost, 0));
  const dash = Math.max(0, finiteOr(s && s.dash, 0));

  // The column at the boundary: the collimated core, plus the billow the shear layer has opened
  // by this station, plus the far half-width of the sheets riding on it. Boost collimates rather
  // than inflates, exactly as the vertex stage does.
  const column = throat * T.coreRadiusFraction
    + spread * Math.pow(HANDOFF_STATION, 0.7) * T.fanMean * T.spreadWeight;
  const sheetEdge = T.sheetFarHalfWidth * Math.pow(HANDOFF_STATION, 0.8);
  HANDOFF_SCRATCH.widthWU = (column + sheetEdge) * (1 - boost * 0.14 + dash * 0.35);

  // ---- how hot it still is -----------------------------------------------------------------
  const emit = T.burn * T.burnWeight * T.alight;
  const baseRadiance = Math.max(0, finiteOr(
    s && s.radiance,
    finiteOr(rib && rib.radiance, finiteOr(r && r.radiance, 1.55)),
  ));
  HANDOFF_SCRATCH.radiance = baseRadiance
    * (emit + T.grazeMean * T.grazeWeight + boost * T.boostWeight + dash * T.dashWeight);

  // ---- what colour it is -------------------------------------------------------------------
  // The fragment's temperature ramp, evaluated at the boundary: edge tone lifted toward the mid
  // tone by the surviving burn, then the mean fold desaturation the shell's grazing term applies.
  const mid = (vol && vol.midColor) || [0.09, 0.55, 1.0];
  const edge = (vol && vol.edgeColor) || [0.12, 0.07, 0.70];
  const core = (vol && vol.coreColor) || [1.0, 0.99, 0.97];
  const toMid = smoothstep01(0.05, 0.55, T.burn * T.alight);
  const toCore = Math.max(0, Math.min(1, dash * 0.8));
  const tintMix = Math.max(0, Math.min(1, T.foldMean * 0.65 + T.sear * 0.35));
  for (let i = 0; i < 3; i++) {
    const e = finiteOr(edge[i], 0);
    const m = finiteOr(mid[i], 0);
    const c = finiteOr(core[i], 1);
    const ramp = e + (m - e) * toMid;
    const withDash = ramp + (c - ramp) * toCore;
    const floorC = T.foldTintFloor[i];
    HANDOFF_SCRATCH.colorRGB[i] = withDash * (floorC + (1 - floorC) * tintMix);
  }

  // ---- where the travelling wave is --------------------------------------------------------
  // `flow = s * axialFreq - time * flowRate`, wrapped to [0,1). A consumer that wants its own
  // structure to line up with the jet's advances from this, rather than inventing a second clock.
  const time = Math.max(0, finiteOr(s && s.time, 0));
  const raw = HANDOFF_STATION * T.axialFreq - time * T.flowRate;
  HANDOFF_SCRATCH.flowPhase = raw - Math.floor(raw);

  // ---- how many folds cross the seam -------------------------------------------------------
  const folds = finiteOr(rib && rib.ribbons, finiteOr(r && r.ribbons, T.foldCount));
  HANDOFF_SCRATCH.foldCount = Math.max(1, Math.round(folds));

  // A drive that is not firing hands over nothing to blend with. Width and fold count stay
  // truthful so a consumer can still size its own root, but the light genuinely goes out.
  if (drive <= 0) HANDOFF_SCRATCH.radiance = 0;

  return HANDOFF_SCRATCH;
}
