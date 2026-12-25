/**
 * Shared shield-shell construction.
 *
 * Both shield lanes compose their fragment from these pure functions — the pooled instanced
 * material in `shipEffectPools.js` (what players actually see) and the per-ship fallback material in
 * `ships/shipKit.js` — so the two cannot drift into different-looking shields. This module is the
 * single owner of that construction; `shipKit.js` re-exports `SHIELD_SHELL_GLSL` from here.
 *
 * WHAT THIS IS
 * ------------
 * The shell is a BUILT membrane: a welded seam network, a machined frame set inside each seam, and
 * a pane left deliberately clear. Everything that lights up is structure. The pane interior stays
 * transparent, so the protected hull reads straight through the shield at every stage — which is
 * the only accepted shield reference (the observed shield-00 / shield-03 / shield-07 sequence:
 * bright polygon seams around transparent panels that weaken and disappear, hull visible
 * throughout). It is never a permanent bright bubble and never a scatter of sparkles.
 *
 * WHAT CHANGED ON 2026-09-20
 * --------------------------
 * The shell had no clock at all. Every term was a function of the scalar charge, so while the
 * shield was visible the picture was frozen and its only animation was its own brightness ramp —
 * B16 (deformation keyed to state frozen at emission) sitting on top of B17 (opacity used as the
 * animation channel). Two things fix it:
 *
 *   1. `uShellTime` — the shell's own clock. Charge circulates panel to panel, a current runs
 *      ALONG the welded seams, and each panel breathes on its own phase. A loaded shell is
 *      visibly working, with or without a contact on it. Contact modulates that; it is not the
 *      only source of motion.
 *   2. The contact record's two separated channels (see `shieldContacts.js`): `hit.w` is radiance
 *      and `length(hit.xyz) - 1` is how far the stress front has crossed the shell. The ring's
 *      travel is no longer the same number as its opacity.
 *
 * SAFE WITHOUT THE CLOCK. `uShellTime` is declared here, so both consumers compile whether or not
 * they supply it. A material that does not resolves it to 0 and renders the previous static
 * lattice — no error, no wrong picture, just no idle life.
 *
 * ACCESSIBILITY. There is no separate reduced-motion uniform: the owner of the clock simply holds
 * `uShellTime` constant when motion is reduced, which freezes circulation, the seam current and
 * the breath while leaving every lifecycle and contact term intact.
 */

/** Name of the clock uniform both shield materials must declare for the shell to be alive. */
import { IcosahedronGeometry } from 'three';
import { LIVING_NOISE_GLSL } from '../vfx/livingMaterial.glsl.js';

// Both pooled and individual shells use this same process-wide template.
let shell;
export function shieldBubbleGeometry() {
  if (!shell) {
    shell = new IcosahedronGeometry(1, 2);
    shell.dispose = () => {};
  }
  return shell;
}

// No quality uniform is required. The sparse-band flag travels per hit in
// length, so pooled instances and fallback materials share the full default.
export const SHIELD_SHELL_TIME_UNIFORM = 'uShellTime';

export const SHIELD_SHELL_FRAME_UNIFORMS = Object.freeze([
  'uShellFrameX', 'uShellFrameY', 'uShellFrameZ',
]);

/**
 * Uniform bundle shared by pooled and fallback shield materials.
 *
 * The three frame vectors are a precomputed rotation basis. Precession used to be evaluated with
 * several sin/cos calls in every shield fragment; computing it once here per presentation frame
 * keeps the same motion while making the transient much cheaper on integrated GPUs.
 */
export function shieldShellUniforms() {
  return {
    [SHIELD_SHELL_TIME_UNIFORM]: { value: 0 },
    uShellFlex: { value: 1 },
    uShellFrameX: { value: new Float32Array([1, 0, 0]) },
    uShellFrameY: { value: new Float32Array([0, 1, 0]) },
    uShellFrameZ: { value: new Float32Array([0, 0, 1]) },
  };
}

const SF_NUTATION_AXIS_X = 0.30941267335188954;
const SF_NUTATION_AXIS_Y = 0.8883138041392957;
const SF_NUTATION_AXIS_Z = 0.3393558352891692;

// Every shield sees the same simulation timestamp. Cache that timestamp's frame once so a fleet
// fight pays the trigonometry once, then each material only copies nine floats into its uniforms.
let SF_FRAME_CACHE_CLOCK = Number.NaN;
const SF_FRAME_CACHE_X = new Float32Array(3);
const SF_FRAME_CACHE_Y = new Float32Array(3);
const SF_FRAME_CACHE_Z = new Float32Array(3);

function writeShieldFrameBasis(
  target, x, y, z,
  ax, ay, az, spinC, spinS,
  nutC, nutS,
) {
  const spinDot = ax * x + ay * y + az * z;
  const sx = x * spinC + (ay * z - az * y) * spinS + ax * spinDot * (1 - spinC);
  const sy = y * spinC + (az * x - ax * z) * spinS + ay * spinDot * (1 - spinC);
  const sz = z * spinC + (ax * y - ay * x) * spinS + az * spinDot * (1 - spinC);

  const nutDot = SF_NUTATION_AXIS_X * sx + SF_NUTATION_AXIS_Y * sy + SF_NUTATION_AXIS_Z * sz;
  target[0] = sx * nutC + (SF_NUTATION_AXIS_Y * sz - SF_NUTATION_AXIS_Z * sy) * nutS
    + SF_NUTATION_AXIS_X * nutDot * (1 - nutC);
  target[1] = sy * nutC + (SF_NUTATION_AXIS_Z * sx - SF_NUTATION_AXIS_X * sz) * nutS
    + SF_NUTATION_AXIS_Y * nutDot * (1 - nutC);
  target[2] = sz * nutC + (SF_NUTATION_AXIS_X * sy - SF_NUTATION_AXIS_Y * sx) * nutS
    + SF_NUTATION_AXIS_Z * nutDot * (1 - nutC);
}

function updateShieldWorkingFrame(uniforms, clock) {
  const frameX = uniforms && uniforms.uShellFrameX && uniforms.uShellFrameX.value;
  const frameY = uniforms && uniforms.uShellFrameY && uniforms.uShellFrameY.value;
  const frameZ = uniforms && uniforms.uShellFrameZ && uniforms.uShellFrameZ.value;
  if (!frameX || !frameY || !frameZ) return;

  if (clock !== SF_FRAME_CACHE_CLOCK) {
    let ax = 0.54 + 0.16 * Math.sin(clock * 0.071);
    let ay = 0.73 + 0.13 * Math.cos(clock * 0.053);
    let az = 0.42 + 0.14 * Math.sin(clock * 0.061 + 1.7);
    const invAxisLen = 1 / (Math.hypot(ax, ay, az) || 1);
    ax *= invAxisLen; ay *= invAxisLen; az *= invAxisLen;

    // ~28.5 s full turn: slow enough to feel massive, fast enough to move visibly during the
    // roughly one-second post-hit presentation tail.
    const spinAngle = clock * 0.22 + 0.12 * Math.sin(clock * 0.071);
    const nutation = 0.13 * Math.sin(clock * 0.083);
    const spinC = Math.cos(spinAngle), spinS = Math.sin(spinAngle);
    const nutC = Math.cos(nutation), nutS = Math.sin(nutation);

    writeShieldFrameBasis(SF_FRAME_CACHE_X, 1, 0, 0, ax, ay, az, spinC, spinS, nutC, nutS);
    writeShieldFrameBasis(SF_FRAME_CACHE_Y, 0, 1, 0, ax, ay, az, spinC, spinS, nutC, nutS);
    writeShieldFrameBasis(SF_FRAME_CACHE_Z, 0, 0, 1, ax, ay, az, spinC, spinS, nutC, nutS);
    SF_FRAME_CACHE_CLOCK = clock;
  }

  frameX.set(SF_FRAME_CACHE_X);
  frameY.set(SF_FRAME_CACHE_Y);
  frameZ.set(SF_FRAME_CACHE_Z);
}

/**
 * Advance a shield material's shell clock.
 *
 * `simTime` is the simulation clock, so a paused game freezes the shell exactly like every other
 * effect; `motionReduce` holds both time and the precomputed rotation basis. Returns the value in force.
 */
export function setShieldShellClock(material, simTime, motionReduce = false) {
  const uniforms = material && material.uniforms;
  const uniform = uniforms && uniforms[SHIELD_SHELL_TIME_UNIFORM];
  if (!uniform) return 0;
  if (uniforms.uShellFlex) uniforms.uShellFlex.value = motionReduce ? 0 : 1;
  if (motionReduce) return uniform.value;
  const next = Number.isFinite(simTime) ? simTime : uniform.value;
  uniform.value = next;
  updateShieldWorkingFrame(uniforms, next);
  return uniform.value;
}

// The hull-relative panel lattice moves with its vertices. Hits are world-space
// unit normals with the front's progress encoded in their length.
export const SHIELD_FLEX_GLSL = /* glsl */`
  uniform float uShellFlex;
  float sfMembraneLoad(vec3 n, vec4 hit) {
    if (hit.w <= 0.001) return 0.0;
    float len = max(length(hit.xyz), 0.0001);
    float flags = floor((len-0.5)*0.5);
    float age = clamp(len-1.0-2.0*flags, 0.0, 1.0);
    float facing = dot(n,hit.xyz)/len;
    if (facing <= 0.0) return 0.0;
    float d = max(0.0, 1.0-facing);
    if (mod(flags,8.0) >= 4.0) {
      float opening = max(0.0,1.0-d/max(0.001,0.21*age));
      return 0.052*opening*opening*age*min(1.0,hit.w*3.0);
    }
    float bowl = max(0.0,1.0-d/0.21);
    float lip = max(0.0,1.0-abs(d-0.08-age*0.62)/0.108);
    lip *= 1.0-smoothstep(0.8,1.0,age);
    float recover = 1.0-smoothstep(0.0,0.58,age);
    return clamp(hit.w,0.0,1.0)*(0.041*lip*lip-0.127*bowl*bowl*recover);
  }
  float sfMembraneRadius(vec3 n,vec4 a,vec4 b,vec4 c,vec4 d) {
    if (uShellFlex < 0.5 || max(max(a.w,b.w),max(c.w,d.w)) <= 0.001) return 1.0;
    float load = sfMembraneLoad(n,a)+sfMembraneLoad(n,b)+sfMembraneLoad(n,c)+sfMembraneLoad(n,d);
    return 1.0+clamp(load,-0.12,0.052);
  }
`;

export const SHIELD_SHELL_GLSL = /* glsl */`
  ${LIVING_NOISE_GLSL}
  // The shell's own clock. Left at 0 by a material that does not supply it, which resolves every
  // term below to the previous static lattice rather than to anything wrong.
  uniform float uShellTime;

  // The twelve five-fold axes of the shell's own IcosahedronGeometry, as six +/- pairs. Reading the
  // lattice from OBJECT space is what gives the shield real structure: the panels are welded to the
  // hull, so they neither swim as the camera orbits nor counter-rotate as the ship turns.
  const vec3 SF_SHIELD_AXIS_A = vec3(0.0, 0.52573111, 0.85065081);
  const vec3 SF_SHIELD_AXIS_B = vec3(0.0, 0.52573111, -0.85065081);
  const vec3 SF_SHIELD_AXIS_C = vec3(0.52573111, 0.85065081, 0.0);
  const vec3 SF_SHIELD_AXIS_D = vec3(-0.52573111, 0.85065081, 0.0);
  const vec3 SF_SHIELD_AXIS_E = vec3(0.85065081, 0.0, 0.52573111);
  const vec3 SF_SHIELD_AXIS_F = vec3(0.85065081, 0.0, -0.52573111);
  // cos(31.717 deg) — a vertex-cell's angular radius at the wall, so the inward coordinate spans 0..1.
  const float SF_SHIELD_WALL_COS = 0.85065081;
  const float SF_SHIELD_TAU = 6.2831853;

  // Thin structure retains its integrated energy as it becomes subpixel. This filters seams
  // and contact fronts in the material, so the shell does not depend on bloom to hide stair steps.
  float sfShieldBand(float distance, float width) {
    float resolved = max(width, fwidth(distance));
    return exp(-pow(distance / resolved, 2.0)) * width / resolved;
  }

  // The CPU-side clock owner supplies this orthonormal basis once per presentation frame. Doing
  // the precession there rather than per fragment is materially cheaper when several shields light
  // at once, while the result is identical for every fragment of the same membrane.
  uniform vec3 uShellFrameX;
  uniform vec3 uShellFrameY;
  uniform vec3 uShellFrameZ;

  vec3 sfShieldWorkingFrame(vec3 dir) {
    vec3 rotated = uShellFrameX * dir.x + uShellFrameY * dir.y + uShellFrameZ * dir.z;
    float m2 = dot(rotated, rotated);
    // Defensive compatibility: if a legacy/custom material declares the shared GLSL but does not
    // supply the new frame uniforms, preserve the old identity-frame picture instead of normalizing zero.
    return m2 > 1e-8 ? rotated * inversesqrt(m2) : normalize(dir);
  }

  void sfShieldAxis(vec3 dir, vec3 axis, float id, inout float best, inout float second,
                    inout float bestId, inout vec3 bestAxis, inout vec3 secondAxis) {
    float d = dot(dir, axis);
    float m = abs(d);
    vec3 oriented = d < 0.0 ? -axis : axis;
    if (m > best) {
      second = best;
      secondAxis = bestAxis;
      best = m;
      bestAxis = oriented;
      bestId = d < 0.0 ? id + 6.0 : id;
    } else if (m > second) {
      second = m;
      secondAxis = oriented;
    }
  }

  // Spherical Voronoi of those twelve axes is the dodecahedral panel set: twelve pentagons whose
  // walls are great-circle arcs, plus one concentric rib inside each panel.
  // Returns (wall proximity, panel identity, distance inward from the wall, position ALONG the
  // shared wall). The along-wall coordinate is what lets charge run through the seam NETWORK
  // instead of every weld brightening at once.
  vec4 sfShieldPanels(vec3 dir) {
    dir = sfShieldWorkingFrame(normalize(dir));
    float best = -1.0;
    float second = -1.0;
    float bestId = 0.0;
    vec3 bestAxis = SF_SHIELD_AXIS_A;
    vec3 secondAxis = SF_SHIELD_AXIS_B;
    sfShieldAxis(dir, SF_SHIELD_AXIS_A, 0.0, best, second, bestId, bestAxis, secondAxis);
    sfShieldAxis(dir, SF_SHIELD_AXIS_B, 1.0, best, second, bestId, bestAxis, secondAxis);
    sfShieldAxis(dir, SF_SHIELD_AXIS_C, 2.0, best, second, bestId, bestAxis, secondAxis);
    sfShieldAxis(dir, SF_SHIELD_AXIS_D, 3.0, best, second, bestId, bestAxis, secondAxis);
    sfShieldAxis(dir, SF_SHIELD_AXIS_E, 4.0, best, second, bestId, bestAxis, secondAxis);
    sfShieldAxis(dir, SF_SHIELD_AXIS_F, 5.0, best, second, bestId, bestAxis, secondAxis);
    float gap = best - second;
    float wallWidth = max(0.055, fwidth(gap));
    float ribWidth = max(0.030, fwidth(gap));
    float wall = (1.0 - smoothstep(0.0, wallWidth, gap)) * 0.055 / wallWidth;
    float rib = (1.0 - smoothstep(0.0, ribWidth, abs(gap - 0.135))) * 0.030 / ribWidth;
    // A low-discrepancy per-panel constant, not a noise lookup: it only orders the panels.
    float cell = fract(bestId * 0.6180339887);
    float inward = clamp((best - SF_SHIELD_WALL_COS) * 6.71, 0.0, 1.0);
    // Signed position along the weld between this panel and its neighbour: zero at the edge
    // midpoint, extreme at the two vertices the weld runs between.
    float along = dot(dir, normalize(cross(bestAxis, secondAxis)));
    return vec4(clamp(wall + rib * 0.45, 0.0, 1.0), cell, inward, along);
  }

  float sfShieldRim(vec3 N, vec3 V) {
    float f = 1.0 - max(0.0, dot(N, V));
    return f * f * f;
  }

  // A hit is a LOCAL event, and it now arrives on two separate channels:
  //   hit.w            RADIANCE. How hot this contact still is.
  //   length(hit.xyz)  1 + PROPAGATION. How far its stress front has crossed the shell.
  // Splitting them is the whole point. The travelling front used to be derived from the same
  // number as the brightness, so a contact could only be a circle that grew at a constant rate
  // while dimming at a constant rate. A record that still ships a unit direction (length exactly
  // one) falls back to the old age-from-strength read, so an unpatched producer is still correct.
  // Returns (incandescent core, expanding front).
  vec2 sfShieldContact(vec3 N, vec4 hit) {
    if (hit.w <= 0.001) return vec2(0.0);
    vec3 dir = hit.xyz;
    float len = length(dir);
    if (len < 1e-4) return vec2(0.0);
    dir /= len;
    float w = clamp(hit.w, 0.0, 1.0);
    float flags = floor((len-0.5)*0.5);
    len -= 2.0*flags;
    float lowTank = mod(flags,2.0);
    float overload = mod(floor(flags*0.5),2.0);
    float torn = step(4.0,mod(flags,8.0));
    float bands = 1.0-step(8.0,flags);
    float spread = clamp(len - 1.0, 0.0, 1.0);
    float age = spread > 0.0005 ? spread : 1.0 - w;
    if (flags > 0.0) age = spread;
    // 0 at the impact point, 2 at the far side; a chord measure, so no inverse trig on the hot path.
    float d = 1.0 - clamp(dot(N, dir), -1.0, 1.0);
    float ringR = 0.035 + age * 0.62;
    float ringW = 0.030 + age * 0.085;
    // HEXAGONAL FACETING. The stress front travels further along six lattice directions, so the
    // ripple expands as a hexagonal energy cell anchored at the strike — the directional grid
    // read — instead of a smooth circle. Azimuth around the impact axis needs a stable tangent
    // frame; the degenerate pole case falls back to the X axis.
    vec3 hexAxis = abs(dir.y) < 0.92 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0);
    vec3 hexT1 = normalize(cross(dir, hexAxis));
    vec3 hexT2 = cross(dir, hexT1);
    // Four vec4s cannot carry arbitrary incident azimuth losslessly. Use
    // the CPU tangent fallback frame. Exact incident stays in contact meta.
    float across = dot(N, hexT2);
    float alongHit = dot(N, hexT1);
    float hexAz = atan(across, alongHit + 0.000001);
    float fringe = sfShieldBand(abs(across)-0.105,0.026)
      * exp(-18.0*alongHit*alongHit) * (1.0-age) * w;
    float hexMod = 0.86 + 0.14 * cos(6.0 * hexAz);
    // The travelling wave gathers along manufactured panel directions. This gives
    // each hit a scalloped liquid-glass edge instead of another perfect neon circle.
    float scallop = 1.0 + 0.16 * sin(N.x * 21.0 + N.z * 13.0) * sin(N.y * 17.0 - N.z * 9.0);
    float ring = sfShieldBand(d - ringR * scallop * hexMod, ringW) * w * (0.35 + 0.65 * w);
    // Trailing inner cell: a fainter hex echo at 60% of the front's reach — the lattice charging
    // behind the wavefront. Same facet modulation, tighter band, so the grid read survives bloom.
    ring += bands * sfShieldBand(d - ringR * scallop * hexMod * 0.62, ringW * 0.55) * w * (0.30 + 0.40 * w);
    ring *= 1.0-smoothstep(0.8,1.0,age);
    ring *= 1.0-lowTank*smoothstep(-0.3,0.2,sin(hexAz+0.65));
    ring += bands*fringe*0.32;
    float coreWidth = 0.016 + age * 0.020;
    float resolvedCore = max(coreWidth, fwidth(d));
    float core = exp(-d / resolvedCore) * coreWidth / resolvedCore * w * w;

    // The round does not only draw a line: the struck FACE of the dielectric loads up and briefly
    // becomes more opaque. Keep it broad, directional and short-lived so the player can read where
    // the shot landed without turning the whole shield into a permanent translucent ball.
    float impactVeilWidth = 0.105 + age * 0.090;
    impactVeilWidth *= 1.0-0.48*lowTank;
    float resolvedVeil = max(impactVeilWidth, fwidth(d));
    float impactVeil = exp(-d / resolvedVeil) * w * (0.35 + 0.65 * w);
    // Keep the veil out of the incandescent core. It is mostly opacity / dielectric loading, with
    // only a modest radiance contribution; this makes the struck FACE denser without bleaching the
    // whole patch white. The second channel already represents the extended surface response.
    ring = clamp(ring + impactVeil * 0.52, 0.0, 1.4);
    // Broaden localLoad onto adjacent welds under overload.
    ring += overload*impactVeil*0.48;
    if (torn > 0.5) {
      core = 0.0;
      ring = sfShieldBand(d-0.18*spread,0.024+0.028*spread)*w;
    }
    return vec2(core, ring) * smoothstep(0.0,0.14,1.0-d);
  }

  // One response for both lanes. The pooled instance passes its four accumulated contacts; the
  // per-ship fallback passes none. Every term is thin — a grazing limb, the welded seams, the
  // machined frames, and whatever a local impact is doing — so a fragment in the middle of a pane
  // is fully transparent and the hull reads straight through the bubble.
  vec4 sfShieldShellResponse(vec4 lattice, float rim, float flash, float base, vec2 contact, vec3 tint) {
    float seam = lattice.x;
    float cell = lattice.y;
    float inward = lattice.z;
    float along = lattice.w;

    float clock = uShellTime;
    float load = clamp(flash, 0.0, 1.0);
    // Anything above 1.0 is the renderer's dielectric rupture punch on a shield break. It is the
    // one state the shell can read honestly, so it is the only one this shader invents geometry for.
    float rupture = clamp(flash - 1.0, 0.0, 1.5);

    // CIRCULATION — the shell is working the whole time it is visible. Charge sweeps the lattice
    // panel by panel, a current runs along the welds, and each panel breathes on its own phase.
    // With the clock unset all three collapse to constants and the shell is simply the old still.
    float sweep = 1.0 - abs(fract(cell - clock * 0.19) * 2.0 - 1.0);
    float circulation = sweep * sweep * sweep;
    float currentPhase = (along * 3.4 - clock * 0.62 + cell) * SF_SHIELD_TAU;
    float current = mix(pow(0.5 + 0.5 * cos(currentPhase), 6.0), 0.225586,
      smoothstep(0.7,3.14159,fwidth(currentPhase)));
    // Unsynchronised load transfer between panels replaces the shared breathe loop.
    // Still confined to the welded members: the protected hull remains visible through panes.
    vec3 loadFlow=sfLivingPotential(vec2(along*2.6-clock*.46,cell*13.7));
    float breath = loadFlow.x;
    float shellPulse = 0.76 + 0.24 * loadFlow.x;
    float layerPulse = sfLivingPotential(vec2(along*3.8-clock*.31,cell*19.1+4.7)).x;

    // Absorbed charge does not light every panel at once: each panel has its own place in the
    // sequence, so the lattice energises as a scatter across the shell and drains the same way.
    // GRAPHICS BAR: an ordinary contact flash (~0.7-0.8) used to charge almost every panel and
    // saturate activity, so one round lit the whole dodecahedral cage as a bright football over the
    // hull. The shell now answers an ordinary hit locally (contact + nearby welds) and only a heavy
    // load (approaching rupture) charges the whole lattice.
    // COMBAT-READ-2: an ordinary hit is local. Flash alone must not charge the far-side lattice,
    // or the response becomes the banned translucent sphere again. Only rupture/base charge may
    // energise the whole membrane; ordinary contacts light through core+ring below.
    float structuralLoad = clamp(rupture + base * 4.0, 0.0, 1.0);
    float panelCharge = clamp(structuralLoad * structuralLoad * 0.95 - cell * 0.45, 0.0, 1.0);
    float core = clamp(contact.x, 0.0, 1.4);
    float ring = clamp(contact.y, 0.0, 1.4);
    float activity = clamp(structuralLoad * 0.45 + panelCharge * 1.3 + (core + ring) * 2.5 + base * 4.0, 0.0, 1.0);

    // CONSTRUCTED MEMBERS. Three nested frame depths make the membrane read as layered machinery,
    // not one painted sphere. Their phases are offset so the layers breathe through one another.
    float frame = sfShieldBand(inward - 0.20, 0.085);
    float innerFrame = sfShieldBand(inward - 0.43, 0.052);
    float outerFrame = sfShieldBand(inward - 0.66, 0.036);
    float pane = smoothstep(0.30, 0.90, inward);

    // A stress seam is a weld CARRYING load, and the travelling current is what says so. Without
    // it the whole network sits at one brightness that only ramps with the hit.
    //
    // Deliberately a REDISTRIBUTION of the charge the shell already had, not an addition to it. The
    // drive averages about 0.62 over a cycle, which pays for the machined frame below and keeps the
    // shell's total coverage at or under what it was: the point is that the light MOVES, and a
    // shield that answered "make it alive" by getting brighter would just be a brighter bubble.
    float wallDrive = (0.22 + 0.78 * panelCharge) * (0.46 + 0.36 * circulation + 0.30 * current);
    float wall = seam * wallDrive * shellPulse * activity;
    float nestedFrames =
      innerFrame * (0.08 + 0.34 * panelCharge) * (0.32 + 0.68 * layerPulse)
      + outerFrame * (0.06 + 0.26 * panelCharge) * (0.32 + 0.68 * (1.0 - layerPulse));
    float ribLight = (
      frame * (0.16 + 0.60 * panelCharge) * (0.30 + 0.70 * breath)
      + nestedFrames
    ) * shellPulse * activity;
    float shoulder = pow(1.0 - inward, 2.4) * panelCharge * 0.24 * (0.90 + 0.10 * shellPulse);

    // LOCAL RESPONSE. A contact energises the structure it landed on, so the impact spreads
    // through the built surface instead of floating on top of it as an unattached ring.
    float localLoad = clamp(core * 1.6 + ring * 1.1, 0.0, 1.0);
    wall += seam * localLoad * 0.85;
    ribLight += (frame + innerFrame * 0.55 + outerFrame * 0.35) * localLoad * 0.55;

    // FAILURE AND RE-KNIT. Rupture blows the weld network open in an ordered sequence rather than
    // dimming the whole shell together, and the panes go dark behind the torn welds. As the charge
    // falls back through 1.0 the same sequence runs closed again, which is the recovery read.
    float fail = smoothstep(0.05, 0.95, rupture * 1.4 - fract(cell * 3.0 + along * 0.7));
    float intact = 1.0 - 0.92 * fail;
    wall = wall * intact + fail * seam * (0.85 + 0.65 * current);
    ribLight *= intact;

    float limb = rim * (base * 6.2 + 0.22 * rupture);

    // The pane contributes NOTHING to alpha. A shell that tints its own panes is a bubble over the
    // hull however thin the tint is, and the hull reading through is the whole accepted reference.
    float alpha = clamp(limb + wall * 0.62 + ribLight * 0.26 + shoulder
      + ring * 0.55 + core * 0.85, 0.0, 1.0);
    float heat = clamp(core * 1.25 + ring * 0.45 + seam * panelCharge * 0.55
      + load * 0.22 + fail * 0.85, 0.0, 1.0);
    vec3 glassTint = mix(tint * vec3(0.50, 0.47, 0.94), tint, smoothstep(0.10, 0.45, heat));
    // Thin-film hue separates the compressed face from the travelling ridge.
    // Keep the pane transparent and never increase the contact's peak energy.
    vec3 film = mix(vec3(0.61,1.0,0.96),vec3(0.94,0.64,1.0),smoothstep(0.12,0.79,rim+ring*0.5));
    vec3 col = mix(glassTint, vec3(0.90, 0.98, 1.0), heat * heat);
    col *= mix(vec3(1.0),film,localLoad);
    // Lift hot impact cores and the seam current only where heat is already high, so weak
    // contacts keep their authored restraint. Alpha and panes untouched.
    float crestLift = smoothstep(0.30, 0.90, heat);
    vec3 rgb = col * (0.85 + (0.65 * seam * panelCharge + 1.35 * core) * (1.0 + 0.30 * crestLift)
      + 0.45 * ring + 0.35 * rim + 0.55 * ribLight + 0.70 * fail) * (1.0 - 0.35 * pane);
    // Soft shoulder independent of propagation and panel phase.
    vec3 excess = max(rgb-vec3(1.35),vec3(0.0));
    rgb = min(rgb,vec3(1.35)) + excess/(1.0+excess);
    return vec4(rgb, alpha);
  }
`;
