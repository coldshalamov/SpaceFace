/**
 * The drive CONTRAIL — an immutable world-space history of the thruster base.
 *
 * The nozzle records world positions during a burn and a faint coast. The hot
 * ribbons sample the same line. A distance budget trims the oldest end along
 * the curve, so stopping draws the tail inward without moving surviving points.
 */
import * as THREE from 'three';
import { createFissureMap } from './pilotFissure.js';
// E5 — the jet/history appearance boundary. The engine-jet lane owns driveEnvelope.js and landed
// resolveJetHandoff in 145aaf929; the recorder reads it and never writes it.
import { HANDOFF_TERMS, resolveJetHandoff } from './driveEnvelope.js';

/**
 * The jet's own radiance at the handoff station with the drive flat out and no boost or dash,
 * expressed as a multiple of the jet's base radiance. Derived from the jet lane's own published
 * terms so the seam is a reading of the shipped jet, never a second opinion about it.
 *
 * WHY A RATIO AND NOT THE NUMBER. The jet's radiance and the recorder's radiance are not the same
 * quantity: different alpha, different sheet counts, different overdraw. Importing the jet's
 * absolute value would darken the mouth of the wake by roughly eight times. Dividing the live
 * handoff radiance by this reference gives a dimensionless "how hard is the jet handing over"
 * scalar, which is the only radiance number that means anything across the two shaders.
 */
const HANDOFF_ENERGY_REF = (() => {
  const emit = HANDOFF_TERMS.burn * HANDOFF_TERMS.burnWeight * HANDOFF_TERMS.alight;
  const ref = emit + HANDOFF_TERMS.grazeMean * HANDOFF_TERMS.grazeWeight;
  return Number.isFinite(ref) && ref > 1e-4 ? ref : 0.783;
})();

/** Seconds an emitted history sample remains alive. */
export const TRAIL_SECONDS = 1.0;
/**
 * Fixed buffer/geometry capacity. At normal 60–144 Hz presentation rates this is comfortably above
 * the number of samples that can be born during TRAIL_SECONDS. If an extreme frame rate fills the
 * buffer, new samples are skipped until age creates room; existing history is never deleted to make
 * space, because that would violate time-only retirement.
 */
export const SAMPLE_COUNT = 384;
const HISTORY_STRIDE = 8; // two adjacent std140 vec4s per nozzle sample
/** Overlapping plasma sheets around the recorded centerline. */
export const SHEET_COUNT = 8;
/** Stable alias retained for callers and tests. */
export const STRAND_COUNT = SHEET_COUNT;
/** Vertices across each sheet, allowing a curved luminous cross-section. */
export const STRAND_ACROSS = 7;
/** Minimum movement before another exact nozzle position is committed. */
export const MIN_STEP_WU = 0.12;

/**
 * Curvature-aware sampling. The step gate above shortens as the bell's heading swings, so detail
 * lands on bends instead of being spread evenly along a line that is mostly straight.
 *
 * CURVE_GATE_REF is the turn measure (1 - cos) at which the gate is fully shortened: 0.25 is a
 * heading change of about 41 degrees between consecutive recorded steps, which at any normal frame
 * rate only a genuine hard pivot reaches. CURVE_GATE_MIN_FRACTION is how short the gate may get.
 */
export const CURVE_GATE_REF = 0.25;
export const CURVE_GATE_MIN_FRACTION = 0.3;

/**
 * A slow picture. At 20 pictures a second a turning ship is seen 10 to 20 WU apart, and joining
 * those places with straight lines drew the wake as a bent wire. When a step is this long in time
 * and the path is turning, lay the places between on the bell's measured arc. A held clock can
 * still present a new pose, so allow a long spatial step to qualify at zero elapsed time.
 */
export const CURVE_FILL_MIN_DT = 1 / 45;
export const CURVE_FILL_RATE_HZ = 100;
const CURVE_FILL_MAX = 7;
const CURVE_FILL_MIN_TURN = 0.02;
const CURVE_FILL_SPACING_WU = 2; // 200 WU/s at the usual 100 samples/s
const CURVE_ENTRY_LIMIT = Math.PI / 4;
const CURVE_EXIT_LIMIT = Math.PI / 8;

/**
 * A YANK. The Rope, a wall or a dash can turn the ship further than this between two pictures. Drawn as
 * one line that is a bent wire; a hand would lift the brush. So the old stroke closes to a point at the
 * corner, a new one opens out of the same place, and both cool towards it over YANK_TAPER_WU.
 */
export const YANK_TURN = Math.PI / 2;
const YANK_MIN_STEP_WU = 1.5;
export const YANK_TAPER_WU = 14;
/** Flown line this far over the hull, in WU, leaves the jet nothing to follow: it blows straight aft. */
const JET_STRAIGHT_WU = 2;
/** So does a line crumpled into this share of its own length. A hairpin holds about 0.65. */
const JET_CRUMPLED = 0.35;
/** Heat of a stroke `wu` away from the yank that ended or opened it. */
const yankHeat = (wu) => Math.min(1, Math.max(0, wu / YANK_TAPER_WU)) ** 2;

/**
 * TUMBLING SHIPS CORKSCREW (PQ-139.04, design/VISION.md "he becomes a projectile").
 *
 * A spun hull's nozzle traces a circle of a few units as the hull yaws, which the recorded history
 * already keeps — but at the chase camera that helix is narrower than the plume itself and reads as
 * nothing. So the recorded point is offset ACROSS the exhaust axis by a spin-driven phase: the
 * offset is zero at rest (bit-identical to before), grows with the spin rate, saturates at a hard
 * tumble, and follows the hull's own phase (the phase advances by angVel * dt), so the helix on
 * screen has the period of the spin a viewer sees. Only the RECORDED point moves; the nozzle that
 * gates sampling (B14) and the plume root are untouched, so a corkscrew never puts the mouth off
 * the bell. Brightness already follows drive (each sample records the drive it was born with).
 *
 * Helm yaw is not tumble. Player turn is capped at 3.8 rad/s (4.56 with coast helm). The old
 * 2 rad/s saturation sat *below* that cap, so pressing either turn key fully opened a 6 WU
 * lateral shove. Opposite yaw signs also flip the flown-line perpendicular, so both arrows
 * offset the same world-X / screen-right way from a +X rest heading. Ordinary flight must
 * record the bell itself; only a real tumble/drift may corkscrew.
 */
export const SPIN_HELIX_REF_RAD_S = 2.0;
export const SPIN_HELIX_AMP_WU = 6.0;
/** Above `PLAYER_TURN_RATE_CAP * COAST_HELM_YAW_MULT` (3.8 * 1.2 = 4.56). */
export const SPIN_HELIX_HELM_DEADZONE_RAD_S = 4.75;

/** Lateral offset (WU) of the recorded point for a spin rate and the accumulated phase. Pure. */
export function spinHelixOffset(spin, phase) {
  const s = Number.isFinite(spin) ? Math.abs(spin) : 0;
  if (!(s > SPIN_HELIX_HELM_DEADZONE_RAD_S)) return 0;
  const amp = Math.min(1, s / SPIN_HELIX_REF_RAD_S) * SPIN_HELIX_AMP_WU;
  return amp > 0 ? amp * Math.sin(phase) : 0;
}

/**
 * Spin the contrail helix is allowed to see. Ordinary owner.angVel is helm yaw and must stay 0.
 * Tumble/drift presentation is the only live caller that may pass a rate through.
 */
export function resolveContrailSpin(owner) {
  if (!owner || !Number.isFinite(owner.angVel)) return 0;
  const mode = owner.presentation && owner.presentation.tumble && owner.presentation.tumble.mode;
  if (mode !== 'tumbling' && mode !== 'drifting') return 0;
  return owner.angVel;
}
/** A teleport/sector jump starts another disconnected history segment; it never erases the old one. */
export const DISCONTINUITY_WU = 160;

/**
 * JET HANDOFF (E5). The live jet's material runs out around `HANDOFF_STATION` of its designed
 * length, so the jet physically covers the newest stretch of the flown line. The overlap the
 * recorder flares across is measured in that jet's own terminal width: a short, controlled join
 * rather than a length guessed in seconds. Walking is bounded so a hitch cannot turn the seam into
 * an unbounded scan.
 */
export const SEAM_SPAN_WIDTHS = 2.2;
export const SEAM_WALK_LIMIT = 48;
/** Hard ceiling on the overlap as a fraction of the history's life: the seam is a join, not a mood. */
export const SEAM_MAX_LIFE_FRACTION = 0.3;

/**
 * Smallest half-width, in world units per unit of camera distance, that a sheet is allowed to
 * project to. Sized for a 1080-line frame at a 60 degree vertical field: one pixel spans about
 * 0.00107 * distance world units there, so 0.0009 holds a sheet at roughly 1.7 px across.
 *
 * Below a pixel an additive sheet stops covering pixel centres reliably and crawls — the classic
 * thin-line sparkle. The fix is to widen the geometry and divide the radiance by exactly the same
 * factor, so the wake keeps its integrated light instead of gaining energy into the bloom pass.
 * Brightness is preserved; only the sampling is repaired. It never shortens or dims the history.
 */
export const MIN_PROJECTED_HALF_WIDTH = 0.0009;

const UP = new THREE.Vector3(0, 1, 0);

const TRAIL_VERT = /* glsl */`
  precision highp float;

  attribute float aSample;
  attribute float aSide;
  attribute float aStrand;

  layout(std140) uniform DriveHistory {
    vec4 uDriveSample[${SAMPLE_COUNT * 2}];
  };
  uniform float uSampleCount;
  uniform float uStrandCount;
  uniform float uLive;
  uniform float uTailRow;
  uniform float uTrailSeconds;
  // Ring head. Recorded facts never move between slots; only this cursor moves, so inserting the
  // newest fact is one slot write instead of shuffling the whole retained window down by one.
  uniform float uHead;
  // The history's own clock: advanced only by update(dt), so a paused game pauses the fade.
  // path.a stores each sample's birth on this clock; age is derived on the GPU so the buffer
  // contents do not change as time passes.
  uniform float uNow;
  // Keep the world-fixed sheet pattern stable when recorded positions are rebased.
  uniform vec2 uPatternPhase;

  uniform float uRadiusHead;
  uniform float uRadiusTail;
  uniform float uWidthHead;
  uniform float uWidthTail;
  uniform float uCurve;
  uniform float uMinPxWidth;
  uniform vec3  uCamPos;
  // The live bell and the way it blows. w is 0 until a bell with an axis has been seen.
  uniform vec4  uBell;
  uniform vec3  uBellAft;

  // E5 seam. uSeamAge is the normalized age at which the overlap with the live jet has fully
  // handed over; zero disables the whole seam and the recorder draws its own mouth.
  uniform float uSeamAge;
  uniform float uSeamHalfWidth;
  uniform float uSeamFoldCount;
  uniform float uSeamPhase;

  varying float vAge;
  varying float vLife;
  varying float vSide;
  varying float vDrive;
  varying float vBoost;
  varying float vDash;
  varying vec2 vFault;
  varying float vStaticTexture;
  varying float vCore;
  varying float vSeam;
  varying float vWidthGain;
  varying float vRunout;
  varying vec3  vWorldPos;
  varying vec3  vNormal;

  float hash11(float p) {
    p = fract(p * 0.1031);
    p *= p + 33.33;
    return fract(p * (p + p));
  }

  float hash31(vec3 p) {
    p = fract(p * 0.1031);
    p += dot(p, p.yzx + 33.33);
    return fract((p.x + p.y) * p.z);
  }

  void samplePath(
    float slot,
    out vec3 posOut,
    out float ageOut,
    out float driveOut,
    out float boostOut,
    out float dashOut,
    out float segmentOut
  ) {
    float idx = clamp(slot, 0.0, max(uLive - 1.0, 0.0));
    // Logical index (0 = newest) to physical ring slot. Every clamp/neighbour decision above and
    // below stays in logical space; the ring is a storage detail and nothing else may see it.
    float ring = mod(uHead + idx, uSampleCount);
    int pair = int(ring) * 2;
    vec4 path = uDriveSample[pair];
    vec4 state = uDriveSample[pair + 1];
    posOut = path.rgb;
    ageOut = clamp((uNow - path.a) / max(uTrailSeconds, 0.001), 0.0, 1.0);
    driveOut = state.r;
    boostOut = state.g;
    dashOut = state.b;
    segmentOut = state.a;
  }

  float sameSegment(float a, float b) {
    return 1.0 - step(0.25, abs(a - b));
  }

  void main() {
    vec3 p;
    float age;
    float drive;
    float boost;
    float dash;
    float segment;
    samplePath(aSample, p, age, drive, boost, dash, segment);

    vec3 pPrev;
    float agePrev;
    float drivePrev;
    float boostPrev;
    float dashPrev;
    float segmentPrev;
    samplePath(max(aSample - 1.0, 0.0), pPrev, agePrev, drivePrev, boostPrev, dashPrev, segmentPrev);

    vec3 pNext;
    float ageNext;
    float driveNext;
    float boostNext;
    float dashNext;
    float segmentNext;
    samplePath(min(aSample + 1.0, max(uLive - 1.0, 0.0)), pNext, ageNext, driveNext, boostNext, dashNext, segmentNext);

    float hasPrev = step(0.5, aSample);
    float hasNext = step(aSample + 1.5, uLive);
    float prevSame = mix(1.0, sameSegment(segment, segmentPrev), hasPrev);
    float nextSame = mix(1.0, sameSegment(segment, segmentNext), hasNext);

    if (prevSame < 0.5) pPrev = p;
    if (nextSame < 0.5) pNext = p;

    // NEAR REVERSAL. When the ship flies back down its own line the central difference cancels and
    // the old code snapped the tangent to world +X, which threw one ring of the sheath sideways at
    // the cusp. Fall back to the one-sided differences, which still describe the real line there.
    vec3 tangent = pNext - pPrev;
    if (dot(tangent, tangent) < 1e-7) tangent = p - pPrev;
    if (dot(tangent, tangent) < 1e-7) tangent = pNext - p;
    if (dot(tangent, tangent) < 1e-7) tangent = vec3(1.0, 0.0, 0.0);
    tangent = normalize(tangent);

    vec3 ref = cross(tangent, vec3(0.0, 1.0, 0.0));
    if (dot(ref, ref) < 1e-7) ref = cross(tangent, vec3(1.0, 0.0, 0.0));
    ref = normalize(ref);
    // FRAME CONTINUITY, and a warning. cross(tangent, up) on a horizontal path is (-tz, 0, tx),
    // which already rotates smoothly with the tangent: there is no discontinuity to repair on an
    // ordinary turn, only at a true cusp, and the one-sided fallback above covers that.
    //
    // Do NOT pin this vector's sign to a world axis to make the frame a function of the line rather
    // than of the direction it was flown. That was tried here and reverted. The sign flips whenever
    // tz crosses zero, which on a circle is twice a revolution at the plus and minus X headings,
    // and it rotates the whole sheath by pi between two CONSECUTIVE rows. The index buffer joins
    // each sheet to itself across those rows, so every quad then spans the tube's diameter:
    // measured as a frame step of 2.0 against 0.02 for the construction kept below. Additively
    // blended that is a bright knot on every turn, which is the case the owner cares most about.
    vec3 up = normalize(cross(ref, tangent));

    // CURVATURE. 1 - cos(turn) between the incoming and outgoing chords: 0 straight, 2 reversed.
    // The local radius of the bend follows from it, and a tube wider than that radius folds through
    // its own inside edge on a hard turn. Bounding the lateral reach by the bend keeps a fast turn a
    // clean cord instead of a crumpled one. It is a local guard on a real bend, never a global trim.
    vec3 chordIn = p - pPrev;
    vec3 chordOut = pNext - p;
    float lenIn = length(chordIn);
    float lenOut = length(chordOut);
    float turn = 0.0;
    if (lenIn > 1e-5 && lenOut > 1e-5) {
      turn = 1.0 - clamp(dot(chordIn / lenIn, chordOut / lenOut), -1.0, 1.0);
    }
    float bendRadius = turn > 1e-4
      ? (0.5 * (lenIn + lenOut)) / sqrt(2.0 * turn)
      : 1.0e6;
    float bendReach = max(0.35, bendRadius * 0.85);

    // Every geometric variation is keyed to immutable data: recorded world position, segment and
    // sheet id. There is deliberately no time uniform and no age-driven position deformation.
    float sheetSeed = hash11(aStrand * 7.13 + segment * 0.37 + 1.7);
    // Continuous, world-fixed folds. Independent hashes per sample made straight flight
    // look like stacked rectangular splinters. Nothing here moves an old path or adds a clock.
    float worldSeed = 0.5 + 0.5 * sin(dot(p, vec3(0.037, 0.021, 0.053)) + uPatternPhase.x + aStrand * 2.3 + segment * 0.11);
    float staticTexture = 0.5 + 0.5 * sin(dot(p, vec3(0.061, 0.033, 0.047)) + uPatternPhase.y + aStrand * 3.1 + segment * 0.7);

    // Four interlaced wakes with space BETWEEN them. A constant-radius sixteen-sheet tube
    // saturated into a ruler-straight white bar. These long folds are fixed to the recorded
    // positions, so turning or releasing thrust never drags an old curl along with the ship.
    // The first strand pair is the BURN CORE: pinched onto the recorded line itself, so the wake
    // has a searing heart exactly where the bell flew, corded around by the outer sheets. Every
    // offset below is still a function of immutable per-sheet seed, never of age or time.
    float isCore = 1.0 - step(1.5, aStrand);
    float braid = floor(aStrand / 2.0);
    // Keep the pigment on its original piece of exhaust, including
    // when the simulation rebases the world. Only the hot jet scrolls.
    float flowCoordinate = dot(p, vec3(0.061, 0.033, 0.047)) + uPatternPhase.y;

    // BIRTH WIDTH. The size uniforms describe the bell at FULL drive; every sample then carries the
    // drive it was recorded with, and the shipped throat shape is base * (0.72 + drive * 0.28).
    // Reconstructing the width from the sample's own drive is what stops the whole retained wake
    // from inflating and deflating with the live throttle: that breathing changed the thickness of
    // light already laid down, which is the same class of lie as moving it. A sample born at full
    // burn stays a fat searing cord after the pilot eases off; one born at a touch stays thin.
    // A coasting ship leaves two fine residual filaments. A broad cord
    // behind a sideways slide reads as a solid extension of the cowl.
    // The drive sample belongs to this point, never to the current input.
    float burn = smoothstep(0.0, 0.18, drive);
    float birthScale = (0.72 + clamp(drive, 0.0, 1.0) * 0.28) * mix(0.87, 1.08, burn);

    float radius = mix(uRadiusHead, uRadiusTail, worldSeed) * (0.55 + sheetSeed * 0.38);
    radius = mix(radius, uRadiusHead * 0.16, isCore);
    radius *= birthScale;
    float theta = braid * 1.5707963 + flowCoordinate
      + sin(dot(p, vec3(0.037, 0.021, 0.053)) + uPatternPhase.x + braid * 1.7) * 0.65
      + mod(aStrand, 2.0) * 0.26;

    float halfWidth = mix(uWidthHead, uWidthTail, 0.18 + staticTexture * 0.66) * 0.5;
    halfWidth *= 0.62 + sheetSeed * 0.5;
    halfWidth = mix(halfWidth, uWidthHead * 0.65, isCore);
    halfWidth *= birthScale;

    // E5 SEAM. The live jet covers the newest stretch of the flown line, so over that short overlap
    // the recorded mouth takes the jet's terminal cross-section and opens out of it. The scale is
    // deliberately seed-free and shared by every sheet: scaling each sheet to the same outer radius
    // would collapse the braid into one ring at the mouth and hand the frame a second bright head,
    // which is exactly the join E5 forbids. Nothing here touches a recorded POSITION.
    float seam = uSeamAge > 0.0 ? 1.0 - smoothstep(0.0, uSeamAge, age) : 0.0;
    float nominalOuter = (uRadiusHead * 0.92 + uWidthHead * 0.5) * birthScale;
    float seamScale = clamp(uSeamHalfWidth / max(nominalOuter, 0.05), 0.35, 3.0);
    // Finer striations out on the lip. The last few inches share
    // the jet's fold registration only while new gas is issued.
    float laid = uNow - age * uTrailSeconds;
    float curl = sin(6.2831853 * (uSeamPhase + aStrand / uSeamFoldCount));
    vFault = vec2(laid * (4.0 + braid * .61) + aStrand * .172 + .17 * worldSeed,
      .5 + .45 * aSide + .20 * (staticTexture - .5) + .085 * seam * curl);
    float seamK = mix(1.0, seamScale, seam);
    radius *= seamK;
    halfWidth *= seamK;

    // Let one pair peel off the throat as fine opposing blue edges.
    // Their curl follows the recorded folds and closes with the sheath.
    float rimPair = 1.0 - step(0.5, abs(braid - 1.0));
    float rim = rimPair * (1.0 - seam);
    theta += rimPair * mod(aStrand, 2.0) * (3.14159265 - 0.26);
    radius *= 1.0 + rim * 1.04;
    halfWidth *= 1.0 - rim * 0.25;

    // Bound the lateral reach by the local bend so a fast turn cannot fold through its inside edge.
    radius = min(radius, bendReach);
    halfWidth = min(halfWidth, bendReach * 0.6);

    // Collapse both rows surrounding a segment break. This prevents the fixed index buffer from
    // drawing a bridge across a teleport or a period when the engine was not emitting. Rows beyond
    // the live range never reach the shader: the draw range covers live sample boundaries only.
    float segmentEdge = 1.0 - max(1.0 - prevSame, 1.0 - nextSame);
    // The first recorded burn is still young when its finite mesh end becomes visible. Let each
    // sheet close over a few rows instead of exposing a full-width cross-section there. This caps
    // the retained surface only: its recorded centres, birth state and time-based retirement stay
    // untouched, and the sheet seed gives the outer filaments slightly different exit lengths.
    float runout = smoothstep(0.0, min(0.24 * uTailRow, 8.0) + 0.5 + sheetSeed,
      max(uTailRow - aSample, 0.0));
    // Cool the sheath into the two central filaments. Close the outer
    // sheets geometrically too, so the long tail costs little fill and
    // the pixel-width floor cannot keep six transparent sheets open.
    float sheath = burn * (1.0 - smoothstep(0.09, 0.38, age));
    radius *= 1.0 + 0.34 * sheath * (1.0 - isCore) * (1.0 - seam);
    radius = min(radius, bendReach);
    halfWidth *= 1.0 + 0.32 * sheath * (1.0 - isCore);
    // A pair of blue rails survives beyond the hot sheath. Collapse
    // the other four sheets early, keeping the long arc cheap to draw.
    float rails = rimPair * (0.58 + 0.42 * burn) * (1.0 - smoothstep(0.41, 0.79, age));
    float coverage = mix(max(sheath, rails), 1.0, isCore);
    // A ship the Rope drags backward slides over its own track. Gas is blown clear of the hull it
    // left, so the track ahead of the bell closes up out to the wing tips.
    vec3 fromBell = p - uBell.xyz;
    float overHull = -dot(fromBell, uBellAft);
    float beside = length(fromBell + uBellAft * overHull);
    // A hard impact can turn the bell across the previous burn.
    // Close the rim under the wings instead of sprouting a second jet.
    float wing = overHull + min(4.5, beside * 0.29);
    coverage *= 1.0 - uBell.w * smoothstep(-0.67, 1.55, wing) * (1.0 - smoothstep(26.0, 38.0, overHull))
      * (1.0 - smoothstep(24.0, 34.0, beside));
    float edgeCoverage = segmentEdge * runout * coverage;
    radius *= edgeCoverage;
    halfWidth *= edgeCoverage;

    // EDGE STABILITY. A sheet thinner than a pixel stops covering pixel centres reliably and
    // crawls. Widen it to a stable footprint and hand the fragment stage the exact factor, which it
    // divides back out of the radiance: same integrated light over the same screen area, so the
    // wake keeps its brightness instead of gaining energy into the bloom pass as it recedes.
    float wantedHalf = halfWidth;
    vec3 toEye = uCamPos - p;
    float eyeDistance = max(length(toEye), 0.0001);
    float floorHalf = eyeDistance * uMinPxWidth;
    // The pair below is crossed at 45 degrees. Give the brighter sheet a
    // two-pixel half-width at the reference resolution even in the worst
    // orientation (1/cos(45°)). Divide out the extra area immediately.
    halfWidth = max(halfWidth, floorHalf * edgeCoverage * mix(1.0, 2.828427, isCore));
    vWidthGain = halfWidth > 1e-5 ? clamp(wantedHalf / halfWidth, 0.06, 1.0) : 1.0;
    // In chase, long lengths of a single filament can cover the same pixels.
    // Let the engine remain the brightest part of that sightline.
    float axial = abs(dot(toEye, tangent)) / eyeDistance;
    vWidthGain *= 1.0 - 0.62 * smoothstep(0.71, 0.995, axial);

    vec3 center = p + ref * (cos(theta) * radius) + up * (sin(theta) * radius);

    float twist = theta + 0.8 + sin(flowCoordinate + braid) * 1.1;
    // Bank the core filaments together, a quarter turn apart. From a low
    // chase camera, two near-horizontal sheets both vanish edge-on as the
    // ship yaws. A crossed pair keeps one projected width >= 1/sqrt(2).
    float bank = 0.22 * sin(flowCoordinate) + (aStrand - 0.5) * 1.5707963;
    twist = mix(twist, bank, isCore);
    vec3 wide = normalize(ref * cos(twist) + up * sin(twist));
    vec3 sheetN = normalize(cross(tangent, wide));

    float v = aSide;
    float curveAmt = uCurve * (0.72 + staticTexture * 0.42);
    vec3 offset = wide * (halfWidth * v)
      + sheetN * (curveAmt * halfWidth * (v * v - 0.3333));
    vec3 acrossTan = wide * halfWidth
      + sheetN * (curveAmt * halfWidth * 2.0 * v);

    vec3 world = center + offset;

    vAge = age;
    vLife = max(age, aSample / max(uTailRow, 1.0));
    vSide = aSide;
    vDrive = drive;
    vBoost = boost;
    vDash = dash;
    vStaticTexture = staticTexture;
    vCore = isCore;
    vSeam = seam;
    vRunout = runout * coverage * (1.0 + rim * 0.65);
    vWorldPos = world;
    vNormal = normalize(cross(tangent, acrossTan + vec3(1e-6)));

    gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
  }
`;

const TRAIL_FRAG = /* glsl */`
  precision highp float;

  uniform vec3  uCoreColor;
  uniform vec3  uMidColor;
  uniform vec3  uEdgeColor;
  uniform float uRadiance;
  uniform float uOpacity;
  uniform float uGrazeGain;
  uniform float uGrazeFloor;
  uniform vec3  uCamPos;

  // E5 seam: the jet's terminal colour, its hand-over energy as a multiple of its own full-drive
  // reference, and the structural motif it is handing across (fold count and registration).
  uniform sampler2D uFissures;
  uniform vec3  uSeamColor;
  uniform float uSeamEnergy;

  varying float vAge;
  varying float vLife;
  varying float vSide;
  varying float vDrive;
  varying float vBoost;
  varying float vDash;
  varying vec2 vFault;
  varying float vStaticTexture;
  varying float vCore;
  varying float vSeam;
  varying float vWidthGain;
  varying float vRunout;
  varying vec3  vWorldPos;
  varying vec3  vNormal;

  void main() {
    vec3 V = normalize(uCamPos - vWorldPos);
    vec3 N = normalize(vNormal);
    float facing = abs(dot(N, V));
    float graze = min(uGrazeGain, 1.0 / max(facing, uGrazeFloor));
    float spec = smoothstep(1.4, 4.8, graze);
    // A thin luminous cleft runs down each core. The old broad white
    // centre saturated exactly the region where two wakes crossed.
    vec3 field = texture2D(uFissures, vFault).rgb;
    float side = abs(vSide);
    float line = abs(vSide + .18 * (vStaticTexture - .50));
    float footprint = .25 / max(.25, fwidth(vSide));
    float hair = footprint * (1.0 - smoothstep(.016, .19, line * footprint));
    float lip = footprint * (1.0 - smoothstep(0., .14, abs(side - .63) * footprint));
    float cut = field.g + lip * .29 + vCore * .68 * hair;
    float run = 1.0 - smoothstep(.52, 1.0, side);
    float life = mix(1.0 - vAge, 1.0 - smoothstep(0.68, 1.0, vAge), vCore);
    float coast = mix(0.82, 1.0, smoothstep(0.0, 0.12, vDrive));
    float density = run * life * vRunout * coast * (.74 + .26 * vDrive + .13 * vDash);
    float alpha = clamp(uOpacity * 2.85 * density * (.66 + .44 * spec + vCore * .52), 0.0, 1.0);
    if (alpha < 0.0015) discard;

    float cooling = max(vAge, vLife * .62);
    float heat = exp(-cooling * 3.4);
    float warm = smoothstep(.07, .67, uMidColor.r - uMidColor.b);
    vec3 prism = mix(vec3(.003,.107,1.0),vec3(.95,.026,.008),warm);
    vec3 blue = mix(uEdgeColor, prism, .25 + .55 * vStaticTexture);
    vec3 glass = mix(blue, uMidColor, min(1., .12 + .47 * field.r + .12 * heat));
    glass *= .74 + .44 * vStaticTexture;
    float ridge = (.26 + 1.22 * field.r) * cut;
    // The live jet owns the first white thrust. The recorded seam
    // picks up the remaining light as the gas separates from the bell.
    float sear = heat * (.15 + vBoost * .65 + vDash * .54);
    sear *= 1.0 - vSeam;
    vec3 crest = mix(uMidColor, uCoreColor, .08 * heat + .28 * hair * vCore * (1.0 - vSeam));
    vec3 col = glass * (.45 + .67 * field.r + .18 * spec) + crest * (ridge * 1.14 + .19 * lip);
    col += uCoreColor * field.b * sear;
    col = mix(col, uSeamColor * (.28 + .58 * field.r + cut), .48 * vSeam);

    // Continuous ion spine under the fissures. Hold the line through
    // sparse samples and let it cool toward cobalt along the flown arc.
    float spine = vCore * (1.0 - smoothstep(.14, .58, line)) * (1.0 - vSeam);
    col += spine * (uMidColor * .55 + uCoreColor * (.10 + .24 * heat + .15 * hair));
    float rad = uRadiance * life * (.58 + heat * .35 + vBoost * .20 + vCore * 1.02);
    rad *= mix(1.0, uSeamEnergy * 0.32, vSeam);
    rad *= vWidthGain;
    gl_FragColor = vec4(col * rad, alpha);
  }
`;

function buildTrailGeometry(T, sheets, samples, across) {
  const verts = sheets * samples * across;
  const sample = new Float32Array(verts);
  const side = new Float32Array(verts);
  const strand = new Float32Array(verts);
  const position = new Float32Array(verts * 3);

  let v = 0;
  for (let r = 0; r < sheets; r++) {
    for (let s = 0; s < samples; s++) {
      for (let k = 0; k < across; k++) {
        sample[v] = s;
        side[v] = across <= 1 ? 0 : (k / (across - 1)) * 2 - 1;
        strand[v] = r;
        v++;
      }
    }
  }

  // Quads are grouped by sample boundary, not by sheet: every quad joining rows s and s + 1 sits in
  // one contiguous block, so drawRange can limit the draw to the live prefix's boundaries and dead
  // sample rows never reach the vertex shader at all.
  const quads = sheets * (samples - 1) * (across - 1);
  const index = new Uint32Array(quads * 6);
  let i = 0;
  for (let s = 0; s < samples - 1; s++) {
    for (let r = 0; r < sheets; r++) {
      const rowA = (r * samples + s) * across;
      const rowB = (r * samples + s + 1) * across;
      for (let k = 0; k < across - 1; k++) {
        const a = rowA + k;
        const b = rowA + k + 1;
        const c = rowB + k;
        const d = rowB + k + 1;
        index[i++] = a; index[i++] = b; index[i++] = c;
        index[i++] = b; index[i++] = d; index[i++] = c;
      }
    }
  }

  const geo = new T.BufferGeometry();
  geo.setAttribute('position', new T.BufferAttribute(position, 3));
  geo.setAttribute('aSample', new T.BufferAttribute(sample, 1));
  geo.setAttribute('aSide', new T.BufferAttribute(side, 1));
  geo.setAttribute('aStrand', new T.BufferAttribute(strand, 1));
  geo.setIndex(new T.BufferAttribute(index, 1));
  return geo;
}

// The ring stays full 32-bit float: rgb are world/render-frame positions and a is a birth time on
// a clock that only grows, and half float would make the first jitter and the age fade step after
// a few minutes. It is NEAREST-filtered because 32-bit float textures are only filterable where
// OES_texture_float_linear exists — iPhone GPUs do not filter RGBA32F, and a LINEAR float texture
// there is incomplete and samples zero, which collapsed the whole wake. samplePath only ever reads
// exact slot centres ((ring + 0.5) / uSampleCount with integer slots), so NEAREST returns the same
// slots LINEAR did on every device, and it can never blend the ring's newest slot into its oldest
// across the wrap seam.
export function createContrailMaterial(T, opts = {}) {
  const coreCol = opts.coreColor || [1.0, 0.99, 0.97];
  const midCol = opts.midColor || [0.045, 0.78, 1.0];
  const edgeCol = opts.edgeColor || [0.34, 0.12, 0.95];

  const material = new T.ShaderMaterial({
    uniforms: {
      uFissures: { value: opts.fissures || createFissureMap(T) },
      uSampleCount: { value: SAMPLE_COUNT },
      uStrandCount: { value: SHEET_COUNT },
      uLive: { value: 0 },
      uTrailSeconds: { value: TRAIL_SECONDS },
      uNow: { value: 0 },
      uPatternPhase: { value: new T.Vector2() },
      uHead: { value: 0 },

      // The wake is a tight corded sheath around a searing core, roughly bell-radius — it must
      // read as something the nozzle emitted, never as a field the ship is dragging alongside it.
      uRadiusHead: { value: opts.radiusHead != null ? opts.radiusHead : 1.25 },
      uRadiusTail: { value: opts.radiusTail != null ? opts.radiusTail : 1.95 },
      uWidthHead: { value: opts.widthHead != null ? opts.widthHead : 1.3 },
      uWidthTail: { value: opts.widthTail != null ? opts.widthTail : 1.8 },
      uCurve: { value: 1.25 },

      uCoreColor: { value: new T.Color(coreCol[0], coreCol[1], coreCol[2]) },
      uMidColor: { value: new T.Color(midCol[0], midCol[1], midCol[2]) },
      uEdgeColor: { value: new T.Color(edgeCol[0], edgeCol[1], edgeCol[2]) },

      uRadiance: { value: 2.4 },
      uOpacity: { value: 0.1 },
      uGrazeGain: { value: 5.2 },
      uGrazeFloor: { value: 0.22 },
      uCamPos: { value: new T.Vector3() },
      uBell: { value: new T.Vector4() },
      uBellAft: { value: new T.Vector3() },
      uMinPxWidth: { value: MIN_PROJECTED_HALF_WIDTH },

      // E5 seam, all resolved from the jet lane's own handoff record. uSeamAge 0 means "no jet is
      // handing over", and every seam term then falls out of the shader.
      uSeamAge: { value: 0 },
      uSeamHalfWidth: { value: 0 },
      uSeamEnergy: { value: 1 },
      uSeamFoldCount: { value: HANDOFF_TERMS.foldCount },
      uSeamPhase: { value: 0 },
      uSeamColor: { value: new T.Color(midCol[0], midCol[1], midCol[2]) },
      uTailRow: { value: 0 },
    },
    vertexShader: TRAIL_VERT,
    fragmentShader: TRAIL_FRAG,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: T.AdditiveBlending,
    // Both faces of the sheath are shaded in one submission: additive light with no depth write is
    // order-independent, so the two-pass transparent split only doubled the draw.
    side: T.DoubleSide,
    forceSinglePass: true,
    toneMapped: false,
  });
  // Live nozzles borrow the hot jet's atlas. A standalone history in
  // the effects lab owns only the atlas it created for itself.
  if (!opts.fissures) {
    const atlas = material.uniforms.uFissures.value;
    material.addEventListener('dispose', () => atlas.dispose());
  }
  return material;
}

/**
 * One nozzle's immutable emission history. Logical index 0 is the newest fact.
 *
 * Storage is a RING. A fact is written once, into one slot, and stays in that slot until its own
 * age retires it — it is never copied, shifted or compacted. The newest-first ordering the rest of
 * the class speaks in is produced by a cursor (`_head`), and the shader turns a logical index into
 * a slot with one `mod`. The previous layout shifted the whole retained window down by one slot on
 * every recorded sample, which the 2026-09-16 quality audit named as this family's open cost.
 */
export class ContrailTrail {
  constructor(T = THREE, opts = {}) {
    this.THREE = T;
    this.strands = opts.sheets || opts.strands || SHEET_COUNT;
    this.samples = opts.samples || SAMPLE_COUNT;
    this.across = opts.across || STRAND_ACROSS;
    this.trailSeconds = opts.trailSeconds || TRAIL_SECONDS;
    this._filamentScale = opts.filamentScale ?? 1;
    this._maxSpanWU = opts.maxVisibleSpanWU > 0 ? opts.maxVisibleSpanWU : 0;

    this.geometry = buildTrailGeometry(T, this.strands, this.samples, this.across);
    this.material = createContrailMaterial(T, opts);
    this.material.uniforms.uSampleCount.value = this.samples;
    this.material.uniforms.uStrandCount.value = this.strands;
    this.material.uniforms.uTrailSeconds.value = this.trailSeconds;

    this.mesh = new T.Mesh(this.geometry, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 5;
    this.mesh.visible = false;

    // Keep path (xyz, birth) and state (drive, boost, dash, segment) in
    // adjacent vec4s. One append now reaches the GPU in one 32-byte write.
    const storage = new Float32Array(SAMPLE_COUNT * HISTORY_STRIDE);
    this._distance = new Float64Array(this.samples);
    this._retractRate = 0;
    this._sampleStride = HISTORY_STRIDE;
    this._path = storage;
    this._state = storage.subarray(4);
    this._history = new T.UniformsGroup().setName('DriveHistory').setUsage(T.DynamicDrawUsage);
    this._history.sfPackedData = storage;
    this._history.sfPackedVersion = 0;
    this._history.sfPackedLimit = this.samples * HISTORY_STRIDE;
    this.material.uniformsGroups = [this._history];
    this._live = 0;
    // Texel holding the newest live fact. Logical index i lives at (_head + i) % samples.
    this._head = 0;
    this._now = 0;
    this._dirtySamples = 0;
    this._isEmitting = false;
    this._segmentId = 0;
    this._capacitySkips = 0;
    // The corkscrew's phase, advanced by the hull's spin; the last RAW nozzle point that gated a
    // sample (the recorded point may sit off it by the helix offset).
    this._helixPhase = 0;
    this._gateX = 0;
    this._gateY = 0;
    this._gateZ = 0;
    // The raw bell track controls both the sampling gate and real reversals.
    this._dirX = 0;
    this._dirZ = 0;
    this._hasDir = false;
    this._solidStep = false;
    this._chordWU = 0;
    this._chordHeading = 0;
    this._bendRate = 0;
    this._exitLead = 0;
    // Length still to fly before the stroke opened by a yank burns at full heat.
    this._taperLeft = 0;
    // E5: the handoff's flow registration, latched on the frames a fact is actually recorded. The
    // recorder deliberately has no clock of its own, so the seam's motif advances with EMISSION,
    // never with time: a parked ship's seam is perfectly still.
    this._seamPhase = 0;
    this._recorded = false;

    this.geometry.setDrawRange(0, 0);
  }

  attach(parent) {
    if (parent && this.mesh.parent !== parent) parent.add(this.mesh);
  }

  reset() {
    this._retractRate = 0;
    this._helixPhase = 0;
    this._gateX = 0; this._gateY = 0; this._gateZ = 0;
    this._live = 0;
    this._head = 0;
    this._dirtySamples = 0;
    this._isEmitting = false;
    this._segmentId = 0;
    this._capacitySkips = 0;
    this._seamPhase = 0;
    this._recorded = false;
    this._dirX = 0; this._dirZ = 0; this._hasDir = false; this._solidStep = false;
    this._chordWU = 0;
    this._taperLeft = 0;
    this.material.uniforms.uLive.value = 0;
    this.material.uniforms.uHead.value = 0;
    this.material.uniforms.uSeamAge.value = 0;
    this.geometry.setDrawRange(0, 0);
    this.mesh.visible = false;
  }

  liveSampleCount() {
    return this._live;
  }

  /** Float offset of logical sample `i` (0 = newest) inside the ring. */
  _slot(i) {
    const n = this.samples;
    return (((this._head + i) % n) + n) % n;
  }

  /**
   * Advances the history clock and retires samples whose own lifetime expired. The oldest live fact
   * is always at logical index `_live - 1`, so expiry is a contiguous tail trim: no surviving fact
   * is moved, rewritten or aged in place — the GPU derives age from uNow.
   */
  _age(dt) {
    this._now += dt;
    let live = this._live;
    while (live > 0
      && this._now - this._path[this._slot(live - 1) * HISTORY_STRIDE + 3] >= this.trailSeconds) live--;
    this._live = live;
  }

  /**
   * Inserts one immutable fact at the newest slot. Existing live samples are never evicted to make
   * space and never move; in the pathological full-buffer case the new fact is skipped until age
   * frees a slot, because evicting a young fact to fit a younger one is not time-only retirement.
   */
  _push(x, y, z, drive, boost, dash, segment, birth = this._now) {
    if (this._live >= this.samples) {
      this._capacitySkips++;
      return false;
    }
    const n = this.samples;
    const prev = this._head;
    this._head = (prev - 1 + n) % n;
    const j = prev * HISTORY_STRIDE;
    this._distance[this._head] = this._live ? this._distance[prev] + Math.hypot(
      x - this._path[j], y - this._path[j + 1], z - this._path[j + 2]) : 0;
    const s = this._head * HISTORY_STRIDE;
    this._path[s] = x;
    this._path[s + 1] = y;
    this._path[s + 2] = z;
    this._path[s + 3] = birth;
    this._state[s] = drive;
    this._state[s + 1] = boost;
    this._state[s + 2] = dash;
    this._state[s + 3] = segment;
    this._live++;
    this._dirtySamples++;
    return true;
  }

  /** The bell was yanked round between two pictures: close this stroke here and open the next. */
  _breakStroke() {
    const h = this._head * HISTORY_STRIDE;
    const corner = this._distance[this._head];
    const segment = this._state[h + 3];
    for (let i = 0; i < this._live; i++) {
      const slot = this._slot(i), s = slot * HISTORY_STRIDE;
      const back = corner - this._distance[slot];
      if (back >= YANK_TAPER_WU || this._state[s + 3] !== segment) break;
      const heat = yankHeat(back);
      for (let c = 0; c < 3; c++) this._state[s + c] *= heat;
      this._dirtySamples = Math.max(this._dirtySamples, i + 1);
    }
    this._chordWU = 0;
    this._taperLeft = YANK_TAPER_WU;
    if (this._push(this._path[h], this._path[h + 1], this._path[h + 2], 0, 0, 0,
      this._segmentId + 1, this._path[h + 3])) this._segmentId++;
  }

  /** Lay the curve between the newest recorded point and (x, z), and note how the line ends. */
  _fillCurve(dt, x, y, z, drive, boost, dash) {
    const h = this._head * HISTORY_STRIDE;
    const px = this._path[h], py = this._path[h + 1], pz = this._path[h + 2];
    const from = this._path[h + 3];
    const drive0 = this._state[h], boost0 = this._state[h + 1], dash0 = this._state[h + 2];
    const dx = x - px, dz = z - pz;
    const chord = Math.hypot(dx, dz);
    if (chord < 1e-4) { this._chordWU = 0; return; }
    const along = Math.atan2(dz, dx);
    const previous = this._chordWU;
    const delta = along - this._chordHeading;
    const turn = delta > Math.PI ? delta - 2 * Math.PI : delta < -Math.PI ? delta + 2 * Math.PI : delta;
    this._chordWU = chord;
    this._chordHeading = along;
    if (!previous || Math.abs(turn) > YANK_TURN) {
      this._bendRate = NaN;
      this._exitLead = 0;
      return;
    }

    // On a circle the angle between chords is split in proportion to their lengths.
    // Only measured chords predict the next exit. A previous prediction can shape
    // this entrance, but feeding it into the next prediction amplified jitter.
    const bendRate = turn / (previous + chord);
    const prior = Number.isFinite(this._bendRate) ? this._bendRate : 0.5 * bendRate;
    // A sub-unit pose correction followed by a long step is a poor tangent
    // estimate. Neither handle may throw it sideways farther than its source.
    const ratio = previous / chord;
    const limit = Math.min(CURVE_EXIT_LIMIT, ratio, Math.abs(bendRate) * chord);
    const lead = Math.max(-limit, Math.min(limit, prior * chord));
    const entryLimit = Math.min(CURVE_ENTRY_LIMIT, ratio);
    const entry = Math.max(-entryLimit, Math.min(entryLimit, turn - this._exitLead));
    this._bendRate = bendRate;
    this._exitLead = 0;
    const span = Math.max(dt * CURVE_FILL_RATE_HZ, chord / CURVE_FILL_SPACING_WU);
    if (span < CURVE_FILL_MIN_DT * CURVE_FILL_RATE_HZ
        || Math.max(Math.abs(entry), Math.abs(lead)) < CURVE_FILL_MIN_TURN) return;
    // The last available slot always belongs to the real nozzle.
    const steps = Math.min(CURVE_FILL_MAX + 1, Math.round(span), this.samples - this._live);
    if (steps < 2) return;
    this._exitLead = lead;
    const start = along - entry, end = along + lead;
    const heat = yankHeat(YANK_TAPER_WU - this._taperLeft + chord);
    const m1x = Math.cos(start) * chord, m1z = Math.sin(start) * chord;
    const m2x = Math.cos(end) * chord, m2z = Math.sin(end) * chord;
    for (let i = 1; i < steps; i++) {
      const t = i / steps, t2 = t * t, t3 = t2 * t;
      const h2 = t3 - 2 * t2 + t, h3 = 3 * t2 - 2 * t3, h4 = t3 - t2;
      if (!this._push(px + h3 * dx + h2 * m1x + h4 * m2x, py + (y - py) * t,
        pz + h3 * dz + h2 * m1z + h4 * m2z, drive0 + (drive * heat - drive0) * t, boost0 + (boost * heat - boost0) * t,
        dash0 + (dash * heat - dash0) * t, this._segmentId, from + (this._now - from) * t)) return;
    }
  }

  /**
   * Re-express every retained fact in a rebased render frame (E2, floating origin).
   *
   * This is NOT a mutation of the record. The render frame is re-pegged every 8192 WU, and a point
   * that does not move with it is describing a different place afterwards. Shifting by the frame
   * delta is what keeps the recorded fact the SAME world position; leaving it alone is what would
   * move it. Without this the whole player wake pops out of existence at every rebase and regrows
   * over the next second and a bit.
   */
  reproject(dx, dz) {
    const ox = Number.isFinite(dx) ? dx : 0;
    const oz = Number.isFinite(dz) ? dz : 0;
    if (ox === 0 && oz === 0) return;
    const phase = this.material.uniforms.uPatternPhase.value;
    phase.x = (phase.x - ox * 0.037 - oz * 0.053) % (Math.PI * 2);
    phase.y = (phase.y - ox * 0.061 - oz * 0.047) % (Math.PI * 2);
    for (let i = 0; i < this._live; i++) {
      const s = this._slot(i) * HISTORY_STRIDE;
      this._path[s] += ox;
      this._path[s + 2] += oz;
    }
    this._gateX += ox;
    this._gateZ += oz;
    this._dirtySamples = Math.max(this._dirtySamples, this._live);
  }

  // A single forward walk fills this bell's part of the existing uniform array.
  // Beyond a short track, ease the tangent back to the fitted exhaust
  // direction. A slight pivot at low speed must not swing the whole jet.
  writeSpine(out, first, count, bell, offset, length) {
    let x = bell.x, y = bell.y, z = bell.z;
    let dx = bell.aftX, dy = bell.aftY, dz = bell.aftZ;
    let end = 0, row = 0;
    const segment = this._state[this._head * HISTORY_STRIDE + 3];
    // Gas leaves a fitted bell along its axis, even in a sideways skid.
    // Rejoin the flown line within four radii, before the hot/cool handoff.
    const throat = Math.min(length * 0.62, (bell.bellRadiusWU || 0) * 4, 8);
    let bent = 0;
    for (let i = 0; i < count; i++) {
      const d = offset + length * i / (count - 1);
      while (d > end && row < this._live) {
        const j = this._slot(row++) * HISTORY_STRIDE;
        if (this._state[j + 3] !== segment) { row = this._live; break; }
        const vx = this._path[j] - x, vy = this._path[j + 1] - y, vz = this._path[j + 2] - z;
        const step = Math.hypot(vx, vy, vz);
        if (step < 0.001) continue;
        dx = vx / step; dy = vy / step; dz = vz / step;
        end += step;
        x = this._path[j]; y = this._path[j + 1]; z = this._path[j + 2];
      }
      const k = (first + i) * 4;
      const extra = Math.max(0, d - end);
      const aft = extra * extra / (extra + Math.min(2, end) + 1e-6);
      const along = d - end - aft;
      out[k] = x + dx * along + bell.aftX * aft;
      out[k + 1] = y + dy * along + bell.aftY * aft;
      out[k + 2] = z + dz * along + bell.aftZ * aft;
      // Dragged tail first, or thrusting against its way, a ship has its flown line lying forward over
      // the hull. Bucking on the Rope, it crumples the line where it is.
      const ox = out[k] - bell.x, oy = out[k + 1] - bell.y, oz = out[k + 2] - bell.z;
      bent = Math.max(bent, -(ox * bell.aftX + oy * bell.aftY + oz * bell.aftZ) / JET_STRAIGHT_WU,
        d > 6 ? (0.6 - Math.hypot(ox, oy, oz) / d) / (0.6 - JET_CRUMPLED) : 0);
    }
    // The gas still leaves aft, so then the jet stands straight out of the bell. One answer for its
    // whole length: a line that points forward and then turns back flips every sheet hung on it.
    const b = Math.min(1, bent), straight = b * b * (3 - 2 * b);
    for (let i = 0; i < count; i++) {
      const d = offset + length * i / (count - 1), k = (first + i) * 4;
      const u = d > 0 && d < throat ? d / throat : 1;
      const seat = Math.max(straight, 1 - u * u * (3 - 2 * u));
      out[k] += (bell.x + d * bell.aftX - out[k]) * seat;
      out[k + 1] += (bell.y + d * bell.aftY - out[k + 1]) * seat;
      out[k + 2] += (bell.z + d * bell.aftZ - out[k + 2]) * seat;
    }
  }

  _trimTail(dt, env) {
    if (env?.maxVisibleSpanWU > 0) this._maxSpanWU = env.maxVisibleSpanWU;
    let limit = this._maxSpanWU || Infinity;
    if (env?.stopped && this._live > 1) {
      if (!this._retractRate) {
        this._remaining = Math.min(limit, this._distance[this._head] - this._distance[this._slot(this._live - 1)]);
        this._retractRate = this._remaining / 0.36;
      }
      this._remaining = Math.max(0, this._remaining - dt * this._retractRate);
      limit = this._remaining;
    } else this._retractRate = 0;
    // Keep one boundary row for interpolation. Retired loops cannot reappear
    // when the pilot flies back across them or starts boosting again.
    const cutoff = this._distance[this._head] - limit;
    while (this._live > 1 && this._distance[this._slot(this._live - 2)] <= cutoff) this._live--;
    let tail = this._live - 1;
    if (tail > 0) {
      const a = this._distance[this._slot(tail)];
      const b = this._distance[this._slot(tail - 1)];
      if (a < cutoff && b > a) tail -= (cutoff - a) / (b - a);
    }
    this.material.uniforms.uTailRow.value = Math.max(0, tail);
  }

  /**
   * Resolve the jet/history appearance boundary (E5) and the overlap it is handed across.
   *
   * The overlap is measured along the RECORDED path, not in seconds: the jet covers the newest
   * stretch of the flown line, and how long that took depends on how fast the ship was going. The
   * walk is bounded and stops at a segment break, so a teleport or a thrust gap never lets the seam
   * reach across into a disconnected burn.
   */
  _resolveSeam(env) {
    const u = this.material.uniforms;
    if (!env || this._live < 2 || !this._isEmitting) {
      u.uSeamAge.value = 0;
      return;
    }
    const handoff = (env.jetHandoff && Number.isFinite(env.jetHandoff.widthWU))
      ? env.jetHandoff
      : resolveJetHandoff(env.recipe || null, env);
    const widthWU = Number.isFinite(handoff.widthWU) ? Math.max(0, handoff.widthWU) : 0;
    if (!(widthWU > 0.05)) {
      u.uSeamAge.value = 0;
      return;
    }

    const span = widthWU * SEAM_SPAN_WIDTHS;
    const head = this._slot(0) * HISTORY_STRIDE;
    const segment = this._state[head + 3];
    let px = this._path[head];
    let py = this._path[head + 1];
    let pz = this._path[head + 2];
    let walked = 0;
    let seamBirth = this._path[head + 3];
    const limit = Math.min(SEAM_WALK_LIMIT, this._live);
    for (let i = 1; i < limit; i++) {
      const s = this._slot(i) * HISTORY_STRIDE;
      if (Math.abs(this._state[s + 3] - segment) >= 0.25) break;
      const qx = this._path[s];
      const qy = this._path[s + 1];
      const qz = this._path[s + 2];
      walked += Math.hypot(qx - px, qy - py, qz - pz);
      px = qx; py = qy; pz = qz;
      seamBirth = this._path[s + 3];
      if (walked >= span) break;
    }

    const seamAge = Math.max(0, this._now - seamBirth);
    const capped = Math.min(seamAge, this.trailSeconds * SEAM_MAX_LIFE_FRACTION);
    u.uSeamAge.value = capped / this.trailSeconds;
    u.uSeamHalfWidth.value = widthWU * 0.5 * this._filamentScale;
    const base = Number.isFinite(env.radiance) && env.radiance > 1e-4 ? env.radiance : 1;
    const energy = Number.isFinite(handoff.radiance)
      ? handoff.radiance / (base * HANDOFF_ENERGY_REF)
      : 1;
    u.uSeamEnergy.value = Math.max(0.15, Math.min(3, energy));
    if (this._recorded && Number.isFinite(handoff.flowPhase)) this._seamPhase = handoff.flowPhase;
    if (Number.isFinite(handoff.foldCount)) u.uSeamFoldCount.value = Math.max(1, handoff.foldCount);
    const rgb = handoff.colorRGB;
    if (rgb && rgb.length >= 3) {
      u.uSeamColor.value.setRGB(
        Number.isFinite(rgb[0]) ? rgb[0] : 0,
        Number.isFinite(rgb[1]) ? rgb[1] : 0,
        Number.isFinite(rgb[2]) ? rgb[2] : 0,
      );
    }
    u.uSeamPhase.value = this._seamPhase;
  }

  _publish(env) {
    const u = this.material.uniforms;
    // Buffer bytes change only when a fact is recorded or reset. Aging and expiry move only the
    // uNow/uLive uniforms and the draw range — a fading trail uploads nothing.
    if (this._dirtySamples) {
      this._history.sfPackedStart = this._head * HISTORY_STRIDE;
      this._history.sfPackedCount = Math.min(this.samples, this._dirtySamples) * HISTORY_STRIDE;
      this._history.sfPackedVersion++;
      this._dirtySamples = 0;
    }
    u.uLive.value = this._live;
    u.uNow.value = this._now;
    u.uHead.value = this._head;
    this.geometry.setDrawRange(0,
      Math.max(0, this._live - 1) * this.strands * (this.across - 1) * 6);

    const throat = env && env.throatRadius != null ? env.throatRadius : 0;
    if (throat > 0.05) {
      // Head sized to the bell, not to the hull: the burn exits the throat, so its mouth is the
      // throat's own width. The sheath loosens downstream but stays a cord, not a gauze tube.
      //
      // THESE UNIFORMS DESCRIBE THE BELL AT FULL DRIVE, NOT THE BELL RIGHT NOW. The live throat is
      // `base * (0.72 + drive * 0.28)`, so dividing that shape back out recovers the drive-free
      // base; the vertex stage then re-applies each SAMPLE's own recorded drive. Writing the live
      // throat straight in, as this did, inflated and deflated the entire retained wake with the
      // throttle — light already laid down changing thickness, which is the same class of untruth
      // as moving it. The width a sample is born with is now part of the record.
      const driveNorm = Math.max(0, Math.min(1,
        (env && env.drive != null ? env.drive : env && env.spool) || 0));
      const baseThroat = throat / Math.max(0.72 + driveNorm * 0.28, 0.2);
      u.uRadiusHead.value = baseThroat * 0.92 * this._filamentScale;
      u.uRadiusTail.value = (baseThroat * 0.92 + 0.6) * this._filamentScale;
      u.uWidthHead.value = Math.max(1.1, baseThroat * 0.95) * this._filamentScale;
      u.uWidthTail.value = u.uWidthHead.value * 1.4;
    }
    if (env && env.trailRadiance != null) u.uRadiance.value = env.trailRadiance;
    if (env && env.trailOpacity != null) u.uOpacity.value = env.trailOpacity;

    this._resolveSeam(env);

    this.mesh.visible = this._live >= 2;
  }

  /**
   * @param {number} dt seconds
   * @param {{x:number,y:number,z:number}|null} nozzle current world position of the exhaust source
   * @param {object} env immutable birth-state source; reads drive/spool, emitFloor, boost and dash
   */
  update(dt, nozzle, env) {
    const d = Math.max(0, dt || 0);
    this._recorded = false;
    this._age(d);

    const drive = env?.drifting ? 0 : Math.max(0, Math.min(1.4,
      (env && env.drive != null ? env.drive : env && env.spool) || 0));
    const floor = env && env.emitFloor != null ? env.emitFloor : 0.02;
    const boost = env?.drifting ? 0 : Math.max(0, (env && env.boost) || 0);
    const dash = env?.drifting ? 0 : Math.max(0, (env && env.dash) || 0);
    const spin = env && Number.isFinite(env.spin) ? env.spin : 0;
    if (spin !== 0) this._helixPhase += spin * d;
    const wasEmitting = this._isEmitting;
    const isEmitting = !!(nozzle && (env?.drifting || (env?.emitting ?? (drive > floor))));
    this._isEmitting = isEmitting;

    if (isEmitting) {
      const x = Number.isFinite(nozzle.x) ? nozzle.x : 0;
      const y = Number.isFinite(nozzle.y) ? nozzle.y : 0;
      const z = Number.isFinite(nozzle.z) ? nozzle.z : 0;
      // Across the FLOWN LINE in the flight plane (the perpendicular of the bell's own movement since
      // the last recorded sample — never the exhaust axis, which this history must not know about):
      // the recorded point rides the helix, the gate below reads the raw nozzle, so a spun ship
      // samples when its bell moves, not when the helix turns. The first sample of a segment has no
      // movement to be across, and records where the bell is.
      const helix = spinHelixOffset(spin, this._helixPhase);
      let rx = x;
      let rz = z;
      if (helix !== 0 && this._live > 0 && wasEmitting) {
        const mx = x - this._gateX;
        const mz = z - this._gateZ;
        const ml = Math.hypot(mx, mz);
        if (ml > 1e-9) {
          rx = x - (mz / ml) * helix;
          rz = z + (mx / ml) * helix;
        }
      }

      // A break starts a separate segment without bridging the old burn.
      // Measure turns on the raw bell track, never on the spin-offset path.
      const dx = x - this._gateX;
      const dy = y - this._gateY;
      const dz = z - this._gateZ;
      const dist = Math.sqrt(dx * dx + dy * dy + dz * dz);
      const restart = !this._live || !wasEmitting || dist > DISCONTINUITY_WU;
      const solidStep = dx * dx + dz * dz > YANK_MIN_STEP_WU * YANK_MIN_STEP_WU;
      let gate = MIN_STEP_WU;
      if (!restart && this._hasDir && dist > 1e-9) {
        const turn = 1 - Math.max(-1, Math.min(1,
          (dx / dist) * this._dirX + (dz / dist) * this._dirZ));
        const bend = Math.max(0, Math.min(1, turn / CURVE_GATE_REF));
        gate = MIN_STEP_WU * (1 - bend * (1 - CURVE_GATE_MIN_FRACTION));
      }

      // Below the gate the newest sample keeps its original position and age.
      if (restart || dist >= gate) {
        if (restart) {
          this._hasDir = false;
          this._chordWU = 0;
          this._taperLeft = 0;
        } else {
          // Only two substantial, observed bell displacements can split a stroke.
          // Neither a tiny correction on a held frame nor a helix offset is a bash.
          if (solidStep && this._solidStep && this._dirX * dx + this._dirZ * dz < 0) {
            this._breakStroke();
          }
          this._fillCurve(d, rx, y, rz, drive, boost, dash);
          this._taperLeft = Math.max(0, this._taperLeft - dist);
        }
        // A real reversal has already opened its own stroke at the last bell position.
        const segment = restart && this._live ? this._segmentId + 1 : this._segmentId;
        const heat = yankHeat(YANK_TAPER_WU - this._taperLeft);
        if (this._push(rx, y, rz, drive * heat, boost * heat, dash * heat, segment)) {
          this._segmentId = segment;
          this._gateX = x; this._gateY = y; this._gateZ = z;
          this._solidStep = !restart && solidStep;
          if (!restart && dist > 1e-9) {
            this._dirX = dx / dist;
            this._dirZ = dz / dist;
            this._hasDir = true;
          }
          this._recorded = true;
        }
      }
    }

    if (nozzle && Number.isFinite(nozzle.aftX) && Number.isFinite(nozzle.aftZ)) {
      const u = this.material.uniforms;
      u.uBell.value.set(nozzle.x, nozzle.y || 0, nozzle.z, 1);
      u.uBellAft.value.set(nozzle.aftX, nozzle.aftY || 0, nozzle.aftZ);
    }
    this._trimTail(d, env);
    this._publish(env);
  }

  setCamera(camera) {
    if (camera) this.material.uniforms.uCamPos.value.copy(camera.position);
  }

  /**
   * Unit direction from the newest recorded sample into its own history segment. False when there is
   * no same-segment neighbour. This is a read-only description of history, never a hull heading.
   */
  headAftDirection(out) {
    if (!out || this._live < 2) return false;
    const head = this._slot(0) * HISTORY_STRIDE;
    const segment = this._state[head + 3];
    let back = -1;
    const limit = Math.min(4, this._live);
    for (let i = 1; i < limit; i++) {
      const s = this._slot(i) * HISTORY_STRIDE;
      if (Math.abs(this._state[s + 3] - segment) < 0.25) back = s;
      else break;
    }
    if (back < 0) return false;
    const dx = this._path[back] - this._path[head];
    const dy = this._path[back + 1] - this._path[head + 1];
    const dz = this._path[back + 2] - this._path[head + 2];
    const len = Math.sqrt(dx * dx + dy * dy + dz * dz);
    if (len < 1e-5) return false;
    out.x = dx / len;
    out.y = dy / len;
    out.z = dz / len;
    return true;
  }

  /** History has no pulse clock, so the only valid compatibility gain is steady. */
  bandFlash() {
    return 1;
  }

  /** Newest-first copy of immutable centerline facts, for tests and probes. */
  samplePositions() {
    const out = [];
    for (let i = 0; i < this._live; i++) {
      const s = this._slot(i) * HISTORY_STRIDE;
      out.push({
        x: this._path[s],
        y: this._path[s + 1],
        z: this._path[s + 2],
        age: Math.max(0, this._now - this._path[s + 3]),
        drive: this._state[s],
        boost: this._state[s + 1],
        dash: this._state[s + 2],
        segment: this._state[s + 3],
      });
    }
    return out;
  }

  inspect() {
    let chord = 0;
    let pathLength = 0;
    if (this._live > 1) {
      const h = this._slot(0) * HISTORY_STRIDE;
      const b = this._slot(this._live - 1) * HISTORY_STRIDE;
      chord = Math.hypot(
        this._path[h] - this._path[b],
        this._path[h + 1] - this._path[b + 1],
        this._path[h + 2] - this._path[b + 2],
      );
      for (let i = 1; i < this._live; i++) {
        const a = this._slot(i - 1) * HISTORY_STRIDE;
        const c = this._slot(i) * HISTORY_STRIDE;
        if (Math.abs(this._state[a + 3] - this._state[c + 3]) >= 0.25) continue;
        pathLength += Math.hypot(
          this._path[a] - this._path[c],
          this._path[a + 1] - this._path[c + 1],
          this._path[a + 2] - this._path[c + 2],
        );
      }
    }
    return {
      construction: 'immutable-worldline-sheets',
      element: 'contrail',
      strands: this.strands,
      sheets: this.strands,
      samples: this.samples,
      liveSamples: this._live,
      trailSeconds: this.trailSeconds,
      spanWU: chord,
      pathLengthWU: pathLength,
      visibleSpanWU: this._maxSpanWU > 0 ? Math.min(pathLength, this._maxSpanWU) : pathLength,
      maxVisibleSpanWU: this._maxSpanWU || 0,
      retention: this._maxSpanWU ? 'arc-and-age' : 'time-only',
      sampleCenters: 'immutable-world-space',
      temporalModulation: false,
      distanceTrim: this._maxSpanWU > 0,
      liveHeadOverride: false,
      advectsAft: false,
      grazing: true,
      emitting: this._isEmitting,
      segmentId: this._segmentId,
      capacitySkips: this._capacitySkips,
      visible: !!this.mesh.visible,
      // Storage shape and the E5 join, for probes and the cost note.
      storage: 'ring',
      ringHead: this._head,
      sampleShifts: 0,
      birthWidth: true,
      jetSeam: this.material.uniforms.uSeamAge.value > 0,
      jetSeamAgeFraction: this.material.uniforms.uSeamAge.value,
      jetSeamHalfWidthWU: this.material.uniforms.uSeamHalfWidth.value,
    };
  }

  /** Raw owner seam for context-loss cleanup; the history buffer is not safe to infer from mesh
   * traversal after a material replacement, so publish them explicitly. */
  contextLossResources() {
    return [this.mesh, this.geometry, this.material, this._history, this.material.uniforms.uFissures.value];
  }

  dispose() {
    this.geometry.dispose();
    this.material.dispose();
    this._history.dispose();
    if (this.mesh.parent) this.mesh.parent.remove(this.mesh);
  }
}

export const __testables = { buildTrailGeometry, UP };
export default ContrailTrail;
