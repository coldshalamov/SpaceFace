import { finite, clamp01 } from '../../core/math.js';
import * as THREE from 'three';
import { powerIdentity } from '../../data/vfxProfiles.js';
import { resolveVfxAccessibilityProfile } from '../vfxAccessibility.js';
import { GYRE_SNARE } from '../../data/gyreSnare.js';
import { worldNowFor } from '../worldFrame.js';
import { createTransportTracks } from '../vfx/actionPrimitives.js';

/**
 * Gyre Snare presentation — the held-verb telekinetic katamari lash.
 *
 * Owns everything visible the sim publishes on `state.gyreSnare`:
 *   - open, rippling intake channels, apex at the ship nose, wide mouth ("maw")
 *     at the gravity basin;
 *   - unequal gripping arcs and folded jaws framing the material without obscuring it;
 *   - curved mesh parcels converging into the mouth while the beam pulls;
 *   - the katamari: opaque material-specific pieces accreting on the snagged core;
 *   - the launch burst ring when the clump is bowled forward.
 *
 * Presentation-only: reads the published mirror + entity positions, never writes sim
 * state, never listens for game events it could derive from the mirror. Sleeps (quiet
 * latch) the moment the lash is off and no ball is still flying.
 */

// Same materials and UV convention as the original planes. One draw for
// all occupied chords, one for both filaments and their mechanical pads.
function dynamicStripGeometry(count) {
  const geo = new THREE.BufferGeometry();
  const pos = new THREE.BufferAttribute(new Float32Array(count * 12), 3).setUsage(THREE.DynamicDrawUsage);
  const uv = new THREE.BufferAttribute(new Float32Array(count * 8), 2).setUsage(THREE.DynamicDrawUsage);
  const index = [];
  for (let i = 0; i < count * 4; i += 4) index.push(i, i+1, i+2, i, i+2, i+3);
  geo.setIndex(index); geo.setAttribute('position', pos); geo.setAttribute('uv', uv);
  let n = 0;
  geo.begin = () => { n = 0; };
  geo.line = (x, z, X, Z, width, a, b) => {
    const len = Math.hypot(X-x, Z-z);
    if (len < 0.001 || n >= count * 4) return;
    const nx = (z-Z)*width/len, nz = (X-x)*width/len;
    pos.setXYZ(n, x+nx, 0, z+nz); pos.setXYZ(n+1, X+nx, 0, Z+nz);
    pos.setXYZ(n+2, X-nx, 0, Z-nz); pos.setXYZ(n+3, x-nx, 0, z-nz);
    uv.setXY(n,a,0); uv.setXY(n+1,b,0); uv.setXY(n+2,b,1); uv.setXY(n+3,a,1);
    n += 4;
  };
  geo.finish = () => {
    geo.setDrawRange(0, n / 4 * 6);
    if (n) {
      pos.clearUpdateRanges(); uv.clearUpdateRanges();
      pos.addUpdateRange(0,n*3); uv.addUpdateRange(0,n*2);
      pos.needsUpdate = uv.needsUpdate = true;
    }
    return n > 0;
  };
  return geo;
}

const MAX_LUMPS = GYRE_SNARE.maxAbsorbRecords; // the member ledger's bound, one source
const MAX_BURSTS = 8; // ballIds watches up to 8 — a grave pile of retired balls keeps every ring
const SPIRAL_COUNT = 18;

// Lump tint per absorbed type — the katamari reads what it ate.
// pickup/payload rows are RESERVED: non-absorbable since wave 22 (the lash tows
// loot, never eats it) — kept so a stale ledger entry can't NaN a tint lookup.
const LUMP_TINT = Object.freeze({
  asteroid: 0x9fb4c8, wreck: 0xc8a06a, pickup: 0x7fe0d8, payload: 0xe0c07f,
  rock: 0x827c73, metal: 0x7898ac, crystal: 0x9dcbd2, volatile: 0xb87335,
  fuel: 0xb87335, debris: 0xbba18c,
});

const CONE_VERT = /* glsl */`
uniform float uTime;
uniform float uPulse;
uniform float uMass;      // 0..1 payload frac — the loaded lash's shimmer reads heavier
uniform float uCalm;      // 0 = reduced motion: silhouette stays, ripple displacement off
uniform float uStrain;    // 0..1 — clump strain: WARNS the hue (chromatic, not motion — NOT calm-gated)
uniform float uTremble;   // 0..1 — strain * calm: the high-frequency shiver (motion — calm-gated)
uniform float uLeanZ;     // local-units lateral bend: the glass flexes toward the
                          // orbiting clump instead of the mouth sliding off a
                          // rigid silhouette (rim takes full lean, nose none)
uniform vec2 uGulp;       // x = meal-graded amplitude, y = swallow start (uTime) —
                          // a gulp band enters at the rim and runs to the apex
uniform float uNet;       // 0..1 — bodies riding the net (basinCount/3): the skin
                          // quickens with prey aboard before the catch lands
uniform vec2 uInner;      // shared with the frag: the interior shell runs the
                          // gulp band a hair ahead (uInner.y offset) so the
                          // swallow itself parallaxes between the two skins
varying vec2 vUv;
varying vec3 vN;
varying vec3 vV;
void main() {
  vUv = uv;
  vec3 p = position;
  // The lash flexes: lateral displacement grows from the nose's fixed anchor to
  // the rim, so the mouth seats on the mass because the cone tip REACHES for it.
  p.z += uLeanZ * smoothstep(0.25, 1.0, uv.y);
  float ang = atan(p.z, p.x);
  float ripple = sin(uv.y * 26.0 - uTime * 9.0 + ang * 4.0)
               + 0.55 * sin(uv.y * 47.0 - uTime * 15.0 - ang * 2.0)
               // strain tremble: a high-frequency shiver layered on the metronome
               // waves — under load the GLASS itself reads stressed, not just brighter.
               + uTremble * 0.6 * sin(uv.y * 110.0 - uTime * 60.0 + ang * 6.0);
  // The swallow swells the skin where the band is passing: same gk band as the
  // fragment's — the glass physically fattens around the meal as it runs aft.
  // uCalm is already inside amp, so the vertex side inherits the motion gate.
  float gkv = (uTime - uGulp.y) / 0.22 + uInner.y * 0.04;
  float swellD = (uv.y - (1.0 - gkv)) * 7.0;
  float swell = (gkv >= 0.0 && gkv <= 1.0)
    ? uGulp.x * (1.0 - gkv) * exp(-swellD * swellD) : 0.0;
  float amp = (0.014 + 0.05 * uv.y) * (1.0 + uPulse * 1.6) * (1.0 + uMass * 0.3) * uCalm * (1.0 + swell * 2.0) * (1.0 + uNet * 0.35);
  // Each open channel flexes at its own cadence. There is no filled cone under these
  // sheets: the negative space between them is where the player reads incoming bodies.
  float channel = floor(uv.x * 7.0);
  float twist = sin(uv.y * 8.0 - uTime * (1.4 + channel * 0.11) + channel * 1.7)
    * 0.085 * uv.y * uCalm;
  p.xz = mat2(cos(twist), -sin(twist), sin(twist), cos(twist)) * p.xz;
  vec2 radial = p.xz;
  float rl = max(length(radial), 1e-4);
  p.xz += (radial / rl) * ripple * amp;
  // The swallow band also fattens the skin coherently — fold-into-amp alone is
  // interference-shaped and pinches to nothing where the sines cancel, so a big
  // meal read as a louder wobble instead of a bulge running aft.
  p.xz += (radial / rl) * swell * 0.05 * uCalm;
  vec4 wp = modelMatrix * vec4(p, 1.0);
  vec4 mv = viewMatrix * wp;
  vV = -mv.xyz;
  // normalMatrix (view-space inverse-transpose): mat3(modelMatrix) skewed flank
  // normals ~2x toward the beam axis under the cone's non-uniform scale, so the
  // fres/lobe alpha terms read view-dependent wrong — VEIL_RIM's own pattern.
  vN = normalize(normalMatrix * normal);
  gl_Position = projectionMatrix * mv;
}
`;

const CONE_FRAG = /* glsl */`
uniform vec3 uColGlass;
uniform vec3 uColHot;
uniform vec3 uColWarn;    // strain warn wash — 'about to tear' chromatic read
uniform float uTime;
uniform float uAlpha;
uniform float uPulse;
uniform float uCalm;      // reduced motion freezes the traveling shimmer too
uniform float uStrain;    // raw strain — hue warn is a color read, NOT calm-gated
uniform vec2 uGulp;       // x = meal-graded amp, y = swallow start — the band
                          // enters at the rim, runs to the apex (~0.22 s)
uniform float uNet;       // 0..1 — bodies riding the net: the skin glows denser
                          // as the funnel fills (anticipation, before the catch)
uniform vec2 uInner;      // x = band-rate scale, y = band phase — the interior
                          // shell rides a slower counter-phase for parallax depth
uniform float uShellA;    // alpha grade per shell — outer 1, inner ~0.5
varying vec2 vUv;
varying vec3 vN;
varying vec3 vV;
void main() {
  vec3 V = normalize(vV);
  float ndv = abs(dot(normalize(vN), V));
  float fres = pow(1.0 - ndv, 2.3);
  // Glass needs a hard specular cue, not just shimmer: a sharper grazing lobe plus
  // a thin glint streak traveling around the skin (vUv.x is the cone's angle).
  float lobe = pow(1.0 - ndv, 6.0);
  // The streak's PHASE rides uCalm — but so must its amplitude: under reduced
  // motion a frozen full-bright glint would sit as two permanent vertical seams
  // the animated cone never shows. mix(0.3, 1.0) leaves a faint static sheen.
  float glint = pow(abs(sin(vUv.x * 6.2832 - uTime * 2.4 * uCalm)), 24.0) * mix(0.3, 1.0, uCalm);
  float band = 0.5 + 0.5 * sin(vUv.y * 34.0 - uTime * 13.0 * uCalm * uInner.x + uInner.y);
  float band2 = 0.5 + 0.5 * sin(vUv.y * 71.0 - uTime * 23.0 * uCalm * uInner.x + uInner.y * 1.7);
  // Same calm contract as the glint: frozen full-contrast interference bands
  // bake permanent axial stripes onto a cone the animated version never shows
  // — fold the product down to an even sheen under reduced motion.
  float bands = mix(0.25, band * band2, uCalm);
  float rim = smoothstep(0.80, 1.0, vUv.y);
  float apex = (1.0 - smoothstep(0.0, 0.20, vUv.y));
  // Each meal visibly travels the cone's surface: a brightness band enters at
  // the rim (uv.y=1) and sweeps to the apex over ~0.22 s, amplitude graded by
  // the meal — a uniform floor bump brightened the whole glass at once and read
  // as ambient shimmer instead of a swallow. An event cue, not ambient motion —
  // deliberately NOT folded by uCalm (like the warn wash).
  float gk = (uTime - uGulp.y) / 0.22 + uInner.y * 0.04;
  float gulpD = (vUv.y - (1.0 - gk)) * 7.0;
  float gulp = (gk >= 0.0 && gk <= 1.0)
    ? uGulp.x * (1.0 - gk) * exp(-gulpD * gulpD) : 0.0;
  // The apex anchors the lash's origin a hair harder — against a bright nebula
  // the additive cone can wash the nose end out, and nothing else marks where
  // the beam emits from.
  float a = uAlpha * uShellA * (0.05 + fres * 0.38 + lobe * 0.20 + glint * 0.10 + bands * 0.11 + rim * (0.30 + uPulse * 0.45) + apex * 0.30 + gulp * 0.30 + uNet * 0.08);
  vec3 col = mix(uColGlass, uColHot, clamp(rim * 0.75 + apex * 0.55 + fres * 0.4 + lobe * 0.3 + glint * 0.25 + uPulse * 0.4 + gulp * 0.6, 0.0, 1.0));
  // Strain warning = a warm wash toward uColWarn, not the near-identical rim
  // white — 'about to tear' is chromatic, not just kinetic. Raw strain (not
  // calm-gated): a color read is not motion, reduced-motion users keep it.
  // Warn reads rim-ward: the tear happens at the maw — the stressed mouth glows
  // amber while the apex stays glass, so 'about to slip' is localized not ambient.
  col = mix(col, uColWarn, uStrain * 0.45 * smoothstep(0.35, 1.0, vUv.y));
  // A loaded mouth develops deeper, stationary notches even with tremble disabled.
  float tooth = fract((1.0-vUv.y) * ${powerIdentity('gyre').picture.strainTeeth.toFixed(1)});
  float load = smoothstep(0.28,0.92,uStrain) * smoothstep(0.93-uStrain*0.24,0.94,vUv.y);
  float notch = smoothstep(0.24,0.38,tooth) * (1.0-smoothstep(0.62,0.78,tooth));
  a = a * (1.0 - 0.94 * notch * load) + uAlpha * uShellA * load * 0.36 * (1.0-smoothstep(0.06,0.24,tooth));
  gl_FragColor = vec4(col, a);
}
`;

const DISC_VERT = /* glsl */`
uniform float uTime;
uniform float uCalm;
attribute float aSeed;
varying vec2 vUv;
void main() {
  vUv = uv;
  vec3 p = position;
  float stroke = sin(uTime * (1.3 + aSeed * 0.65) + aSeed * 19.0) * uCalm;
  p.xy *= 1.0 + stroke * 0.045 * sin(uv.x * 3.14159);
  p.z += stroke * 0.055 * uv.x;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
}
`;

const DISC_FRAG = /* glsl */`
uniform vec3 uCol;
uniform float uAlpha;
uniform float uTime;
uniform float uCalm;      // reduced motion holds the ring at its rest radius
varying vec2 vUv;
void main() {
  float fold = pow(1.0 - abs(vUv.y * 2.0 - 1.0), 4.0);
  float feed = pow(0.5 + 0.5 * sin(vUv.x * 12.0 - uTime * 4.5 * uCalm), 3.0);
  gl_FragColor = vec4(uCol * (0.6 + fold * 0.5), uAlpha * (0.12 + fold * 0.30 + feed * 0.12));
}
`;

// Spiral motes: everything positional is computed in the vertex shader off uTime, so the
// CPU never touches buffers after upload. Local X is the beam axis (0=nose, uLen=maw).
const SPIRAL_VERT = /* glsl */`
uniform float uTime;
uniform float uLen;
uniform float uRad;
uniform float uSize;
uniform float uRelease;
uniform vec3 uAim;   // beam-local pull target — the HELD core's offset from the maw plane
uniform float uSwirl; // eased stir sign from the sim — the drawn funnel reverses with
                     // a -1 snag, matching the basin's real re-stir (never a flip)
attribute float aSeed;
varying float vFade;
varying float vGulp;
void main() {
  // Two seed bands in one draw call: ~28% of motes ride a long, slow, dim band
  // spanning nearly the whole glass so the suction reads down the funnel, not just
  // inside the mouth's last 22% (the gulp language at the rim stays untouched).
  float wide = step(0.72, aSeed);
  float speed = (0.35 + aSeed * 0.5) * mix(1.0, 0.55, wide);
  float clock = aSeed * 7.13 + uTime * speed;
  float head = fract(clock);
  float t = max(0.0, head - (1.0 - uv.x) * (0.12 + aSeed * 0.12));
  // Motes CONVERGE into the mouth: they spawn wide and up-beam of the maw, then run
  // inward/tight as t→1 — the funnel reads as matter being pulled to the gravity well.
  float x = uLen * (mix(0.78, 0.15, wide) + mix(0.22, 0.85, wide) * t);
  float r = uRad * (1.45 - 1.15 * t) * mix(1.0, 0.75, wide);
  float a = aSeed * 6.2832 + uTime * (1.6 + aSeed * 2.2) * mix(1.0, 0.6, wide) * uSwirl
    + (1.0 - t) * 1.6 * uSwirl;
  vec3 p = vec3(x, cos(a) * r, sin(a) * r);
  // A curled, folded strip in the beam's own frame, never a camera-facing particle.
  float taper = sin(uv.x * 3.14159);
  p += vec3(0.0, cos(a), sin(a)) * (uv.y - 0.5) * uSize * taper;
  p.x += position.z * uSize * taper * 0.3;
  // While a core is held the well it orbits is off-axis from the maw — bend the
  // funnel's last stretch toward it so the suction arrow points at the real mass.
  // The ~28% ambient wide band shares the lean at 0.3× — "everything feeds the
  // well" stays honest under a big orbit without losing the ambient read.
  p += uAim * smoothstep(0.55, 1.0, t) * mix(0.3, 1.0, 1.0 - wide);
  vFade = smoothstep(0.0, 0.15, t) * mix(1.0, 0.45, wide);
  float born = (floor(clock) - aSeed * 7.13) / speed;
  if (uRelease >= 0.0 && born > uRelease) vFade = 0.0;
  vFade *= 0.45 + 0.55 * (1.0 - abs(uv.y * 2.0 - 1.0));
  // Terminal gulp: the mote holds full bright, flashes as the mouth swallows it,
  // then snaps off AT the rim — the swallow beat was invisible when it faded early.
  vGulp = smoothstep(0.82, 1.0, t) * (1.0 - wide);
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
}
`;

const SPIRAL_FRAG = /* glsl */`
uniform vec3 uCol;
uniform float uFade;    // close-ramp gate — motes die WITH the glass, not past it
uniform float uCalm;    // reduced-motion folds the gulp's hot window the same way
                        // the glint (mix(0.3,1.0)) and bands (mix(0.25,...)) fold:
                        // a frozen _moteT would otherwise park rim motes at ~3x bright
varying float vFade;
varying float vGulp;
void main() {
  // Gulp = brighten into the swallow (peak ~3x near the rim) then cut dead at t→1.
  float a = vFade * (1.0 + 2.4 * vGulp * mix(0.3, 1.0, uCalm)) * (1.0 - smoothstep(0.88, 1.0, vGulp));
  gl_FragColor = vec4(uCol, a * 0.45 * uFade);
}
`;

const BURST_VERT = /* glsl */`
varying vec2 vUv;
void main() {
  vUv = uv * 2.0 - 1.0;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const BURST_FRAG = /* glsl */`
uniform vec3 uCol;
uniform float uT;         // 0..1 burst age
uniform float uFlashCalm; // flash-accessibility scale — the burst respects reduced-flash.
                          // (uCalm is the file's reduced-MOTION dialect — different contract)
varying vec2 vUv;
void main() {
  float r = length(vUv);
  float edge = (1.0 - smoothstep(0.0, 0.10, abs(r - uT)));
  float inner = (1.0 - smoothstep(0.0, 1.0, r)) * 0.25 * (1.0 - uT);
  float a = (edge * 0.85 + inner) * (1.0 - uT) * (1.0 - uT);
  gl_FragColor = vec4(uCol, a * uFlashCalm);
}
`;

function jitterGeometry(geo, amt, seed) {
  const pos = geo.attributes.position;
  let s = seed | 0;
  const rnd = () => { s = (s * 1664525 + 1013904223) | 0; return ((s >>> 9) & 0xffff) / 0xffff - 0.5; };
  for (let i = 0; i < pos.count; i++) {
    pos.setXYZ(i,
      pos.getX(i) + rnd() * amt,
      pos.getY(i) + rnd() * amt,
      pos.getZ(i) + rnd() * amt);
  }
  geo.computeVertexNormals();
  return geo;
}

// Three vertices across each strip give it a raised fold rather than a flat glow card.
// Shared topology keeps the intake to three existing draw calls and one parcel draw.
function stripGeometry(count, segments, sample) {
  const positions = [], uvs = [], seeds = [], indices = [];
  for (let strip = 0; strip < count; strip++) {
    const base = positions.length / 3;
    for (let row = 0; row <= segments; row++) {
      for (let col = 0; col < 3; col++) {
        const t = row / segments, side = col / 2;
        const p = sample(t, side, strip);
        positions.push(p[0], p[1], p[2]);
        uvs.push(p[3] ?? t, p[4] ?? side);
        seeds.push((strip * 0.61803398875) % 1);
      }
    }
    for (let row = 0; row < segments; row++) for (let col = 0; col < 2; col++) {
      const a = base + row * 3 + col, b = a + 3;
      indices.push(a, b, a + 1, a + 1, b, b + 1);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setAttribute('aSeed', new THREE.Float32BufferAttribute(seeds, 1));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function intakeGeometry() {
  return stripGeometry(7, 40, (t, side, i) => {
    const angle = i * Math.PI * 2 / 7 + Math.sin(t * 4.8 + i * 1.3) * t * 0.28
      + (side - 0.5) * (0.13 + 0.07 * Math.sin(t * 6 + i));
    const radius = 0.02 + t * 0.98 + (side === 0.5 ? 0.024 : 0) * Math.sin(t * Math.PI);
    return [Math.cos(angle) * radius, t, Math.sin(angle) * radius, (angle / (Math.PI * 2) + 1) % 1, t];
  });
}

function mawGeometry() {
  return stripGeometry(9, 9, (t, side, i) => {
    const angle = i * Math.PI * 2 / 9 + t * 0.46 + (side - 0.5) * (0.06 + Math.sin(t * Math.PI) * 0.18);
    const radius = 1 - t * (0.49 + (i % 3) * 0.045);
    return [Math.cos(angle) * radius, Math.sin(angle) * radius,
      Math.sin(t * Math.PI) * (side === 0.5 ? 0.12 : 0.04)];
  });
}

function mawArcGeometry() {
  return stripGeometry(9, 7, (t, side, i) => {
    const angle = i * Math.PI * 2 / 9 + t * (0.30 + (i % 3) * 0.055);
    const radius = 1 + (side - 0.5) * (0.012 + Math.sin(t * Math.PI) * 0.012);
    return [Math.cos(angle) * radius, Math.sin(angle) * radius, side === 0.5 ? 0.012 : 0];
  });
}

// Unequal, tilted retention straps leave the collected material exposed. They
// carry strain/armed/expiry cues without wrapping the payload in a grey globe.
function retentionGeometry() {
  return stripGeometry(5, 12, (t, side, i) => {
    const a = i * 2.39996 + t * (0.55 + (i % 3) * 0.19);
    const lat = (i - 2) * 0.19 + Math.sin(t * Math.PI) * 0.11;
    const r = 1 + (side === 0.5 ? 0.008 : 0);
    const y = lat + (side - 0.5) * 0.026;
    const planar = Math.sqrt(1 - y * y) * r;
    return [Math.cos(a) * planar, y * r, Math.sin(a) * planar];
  });
}

// Shared vertex source for the flat ring shaders: vP is the post-bake geometry
// plane (x, z). The meshes carry position + uniform scale only — never a
// rotation — so vP's angle IS the world angle atan2(z, x) that the clump spin
// advances at +_swirlDir, and the fragment chirality math needs no re-mapping.
const RING_VERT = `
varying vec2 vP;
void main() { vP = position.xz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
`;

// Suck/basin halo: a legible rim plus unequal angular arcs and a travelling
// swirl, both turning with the suck lanes' chirality — the ring reads as the
// moving energy boundary the lash promises, not a hairline that differs from
// its sibling only by tint. Geometry is coverage only: the shader's rim sits
// inside the band, fwidth-filtered, so no tessellation edge can silhouette.
const HALO_FRAG = `
uniform vec3 uCol;
uniform float uOp;     // mirror of material.opacity — a ShaderMaterial ignores it
uniform float uTime;
uniform float uFlow;   // signed angular rate: + advances the world angle the mass
                       // tumbles along at _swirlDir = +1; calm (0) freezes it
varying vec2 vP;
void main() {
  float r = length(vP);
  // One pixel in radius units, off the position gradient, clamped to the
  // coverage margin (see SPOT_FRAG) so the rim's filtered support can never
  // reach a geometry edge at any screen size — the rim keeps one readable
  // weight from a pebble's well to a capped moon's (grip-wave pattern;
  // selectionSigil.js carries the in-repo scale-invariance argument).
  float px = min(fwidth(r) * 0.75 + 1e-5, 0.011);
  // Stable legible rim at ~0.975 of the mesh scale — the suck radius itself.
  float rim = 1.0 - smoothstep(0.014 - px, 0.014 + px, abs(r - 0.975));
  // Unequal angular arcs: rigid integer-fold lobes — Re((x+iy)^3) and
  // Re((x+iy)^5) of the frame rotated by th. No per-fragment atan in the lobe
  // math, the arcs keep one shape while they turn, and the sum stays positive
  // so the full circumference always draws.
  float th = uTime * uFlow;
  float c = cos(th), s = sin(th);
  vec2 q = vec2(c * vP.x + s * vP.y, -s * vP.x + c * vP.y);
  vec2 q2 = vec2(q.x * q.x - q.y * q.y, 2.0 * q.x * q.y);
  vec2 q3 = vec2(q2.x * q.x - q2.y * q.y, q2.x * q.y + q2.y * q.x);
  float arcs = 0.72 + 0.30 * q3.x + 0.16 * (q3.x * q2.x - q3.y * q2.y);
  // Travelling swirl: a 3-fold wave sheared into spiral arms by the radial
  // term; the sign fold keeps the arms' handedness matched to the travel
  // direction uFlow carries. Both this and the arc rotation freeze at uFlow 0.
  float sgn = uFlow >= 0.0 ? 1.0 : -1.0;
  float swirl = 0.5 + 0.5 * sin(atan(vP.y, vP.x) * 3.0 - th * 3.0 + 9.0 * r * sgn);
  gl_FragColor = vec4(uCol, uOp * rim * arcs * (0.82 + 0.18 * swirl));
}
`;

// Basin pull glow on a dragged body: the marker rim (replacing the visibly
// polygonal 24-segment annulus with a filtered one) plus one short tapered
// streak aimed at the maw — direction on the victim without moving the marker
// the body anchor owns. The streak dies, filtered, AT the rim (never at a
// coverage edge) and fades out by r~0.56, so this stays rim + streak and never
// becomes a filled disc. The mesh's rotation.y carries the aim: in mesh-local
// space the streak is fixed along +x.
const SPOT_FRAG = `
uniform vec3 uCol;
uniform float uOp;     // mirror of material.opacity
varying vec2 vP;
void main() {
  float r = length(vP);
  // Filter width, clamped to the coverage margin: fwidth grows as the marker
  // shrinks on screen, and past the margin the geometry edge would become the
  // visible cutoff. The cap keeps the rim's support strictly inside the band —
  // below it the rim hardens to exactly the weight the old unfiltered
  // geometry already showed at that size.
  float px = min(fwidth(r) * 0.75 + 1e-5, 0.018);
  float rim = 1.0 - smoothstep(0.022 - px, 0.022 + px, abs(r - 0.94));
  // Streak along local +x: strongest at the rim, widening as it dims inward
  // (0 by r~0.56); the second factor stops it dead at the rim itself.
  float lat = abs(vP.y);
  float axial = vP.x;
  float t = clamp(1.0 - (0.94 - axial) * 2.6, 0.0, 1.0)
    * (1.0 - smoothstep(0.94 - px, 0.94 + px, axial));
  float w = 0.05 * (1.3 - t);
  float streak = (1.0 - smoothstep(w - px, w + px, lat)) * t * t * 0.5;
  gl_FragColor = vec4(uCol, uOp * min(rim + streak, 1.2));
}
`;

// Coverage-only geometry for a pull glow: the rim band (annulus 0.90-1.03)
// plus one narrow wedge along local +x (r 0.42-0.90) for the
// streak — ~1.2x the hairline annulus footprint, not a filled disc. Built
// once and shared by every pool slot; the mesh's own rotation.y aims the
// wedge at the maw each frame, so coverage never depends on the aim direction.
// The wedge STOPS at the band's inner edge: overlapping triangles inside one
// additive draw double-blend, which would brighten the rim inside the sector.
function spotCoverageGeometry() {
  const pos = [];
  const idx = [];
  const BAND_SEG = 48;
  for (let i = 0; i <= BAND_SEG; i++) {
    const a = i === BAND_SEG ? 0 : (i / BAND_SEG) * Math.PI * 2;
    const c = Math.cos(a), s = Math.sin(a);
    pos.push(c * 0.9, s * 0.9, 0, c * 1.03, s * 1.03, 0);
  }
  for (let i = 0; i < BAND_SEG; i++) {
    const b = i * 2;
    idx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
  }
  // Tile each half against the exact rim chord. A separately sampled arc
  // at the same radius leaves a gap on axis and double-lights its flanks.
  const inner = pos.length / 3;
  // At x = 0.94 - 1/2.6 the widest filtered streak reaches 0.083.
  // Keep the side outside that support as it narrows toward the rim.
  const HALF = 0.17;
  for (let i = -2; i <= 2; i++) {
    const a = i * HALF / 2;
    pos.push(Math.cos(a) * 0.42, Math.sin(a) * 0.42, 0);
  }
  for (let side = 0; side < 2; side++) {
    const b = inner + side * 2;
    const rim = side === 0 ? (BAND_SEG - 1) * 2 : 0;
    idx.push(b, rim, b + 1, b + 1, rim, rim + 2, b + 1, rim + 2, b + 2);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setIndex(idx);
  geo.rotateX(-Math.PI / 2);
  return geo;
}

export class GyreSnarePresentation {
  constructor(scene, { toLocal = null } = {}) {
    this.scene = scene;
    // toLocal is REQUIRED — the only producer supplies one (vfx falls back to
    // _toLocalXZ). Asserting crashes a helper-less/test host uniformly at
    // construction instead of whichever element happens to draw first.
    if (typeof toLocal !== 'function') throw new Error('GyreSnarePresentation requires a toLocal projector');
    this.toLocal = toLocal;
    this.disposed = false;
    // Consumed by the existing bounded event-light pool; this owner never adds a
    // light to the scene. Local coordinates are reprojected with the payload.
    this.payloadLight = { active: false, x: 0, y: 0, z: 0, intensity: 0, range: 0, color: 0xd5e5ef };
    this.time = 0;
    this._phase = 'off';
    this._quiet = true;
    this._absorbSeen = 0;
    this._ballId = null;
    this._lastBall = null;   // last tracked ballPos + radius — feeds the ball-death burst
    this._clumpRadius = 0;
    this._discKick = 0;
    this._prevNet = 0;       // basinCount mirror last frame — the first-fill maw-kick edge
    this._wakeRamp = 1;      // 0→1 over ~150 ms on the OFF→beam edge — the glass "opens" with the shimmer
    this._wakeEase = 0;      // smoothstep'd ramp — read outside the beam block by the basin-glow pool
    this._beamWasOn = false;
    this._closing = false;   // close-ramp: non-launch ends ease the glass out over ~250 ms
    this._closeT = 0;
    this._closeSpan = 0.25;  // ramp seconds — a strain break snaps down in ~120 ms instead
    this._closeK = 0;        // last k*k of the ramp — the clump group shrinks on it
    this._closeSeeds = null; // each element's last live alpha /flashCalm — the ramp starts continuous
    this._closeTear = false; // 'strained' close: the freed clump whips away — rubble rides its track
    this._tearFade = null;   // seconds left on the k² rubble fade once the torn track ends (no one-frame de-rez)
    this._tearGentle = false;// a core_adopted track ends its fade de-rezzing in place, not scattering
    this._tearBurst = null;  // the tear's ring slot — chases tornPos while the track publishes
    this._swirlMag = 0.9;    // last live tumble magnitude — the tear-follow keeps the dead ball's spin speed
    this._clumpKick = 0;     // absorb squash-pop on the clump (sibling of _discKick on the maw)
    this._moteKick = 0;      // absorb gulp: the mote spiral's own clock surges for a beat
    this._gulpDirX = 0;      // newest member's approach dir (world frame) — the funnel
    this._gulpDirZ = 0;      // dips toward the hit side while _moteKick is hot
    this._moteT = 0;         // spiral uTime accumulator — decoupled so a gulp doesn't rewind motes

    // The authored palette in src/data/gyreSnare.js is the single source of truth —
    // hex literals here drifted from it once already (maw disc vs palette.maw).
    const P = GYRE_SNARE.palette;
    const glass = P.glass, hot = P.rim;
    // Kept for per-spot hue grading — a body on the verge of snagging warms
    // toward rim-hot while a courtesy-tug loiterer stays flat glass.
    this._colGlass = new THREE.Color(glass);
    this._colHot = new THREE.Color(hot);
    this._colWarn = new THREE.Color(P.warn);
    this._colMaw = new THREE.Color(P.maw);

    // ── beam group: origin at the nose, +X along the beam ───────────────────
    this._beam = new THREE.Group();
    this._beam.visible = false;
    this._beam.name = 'SF_GyreSnare_beam';

    this._coneMat = new THREE.ShaderMaterial({
      vertexShader: CONE_VERT, fragmentShader: CONE_FRAG,
      uniforms: {
        uTime: { value: 0 }, uPulse: { value: 0 }, uMass: { value: 0 }, uCalm: { value: 1 }, uStrain: { value: 0 }, uTremble: { value: 0 },
        uLeanZ: { value: 0 },
        uGulp: { value: new THREE.Vector2(0, -1e4) }, // amp, start time — far past = idle
        uNet: { value: 0 },
        uColWarn: { value: new THREE.Color(P.warn) },
        uColGlass: { value: new THREE.Color(glass) },
        uColHot: { value: new THREE.Color(hot) },
        uAlpha: { value: 0.55 },
        uInner: { value: new THREE.Vector2(1, 0) }, // outer shell: full-rate in-phase bands
        uShellA: { value: 1 },
      },
      transparent: true, blending: THREE.AdditiveBlending,
      depthWrite: false, side: THREE.DoubleSide,
    });
    // Unit cylinder: apex (small) at -Y, mouth (unit radius) at +Y — then rotated so +Y→+X,
    // scaled x/z to mouth radius, y to beam length, offset so the apex sits at the group origin.
    // 40 height segments: the strain shiver sweeps ~17 cycles down the cone —
    // under ~22 at Nyquist it aliased into incoherent sparkle instead of a tremble.
    // Apex ~2% of mouth radius (~1.7 wu at endR 86) — the beam reads as light
    // emitted from a point; 4.5% was a visible muzzle stub at the nose.
    const coneGeo = intakeGeometry(); // open channels; apex at origin, mouth at y=1
    this._cone = new THREE.Mesh(coneGeo, this._coneMat);
    this._cone.rotation.z = -Math.PI / 2;   // cylinder +Y → beam +X
    this._cone.frustumCulled = false;       // scaled per frame; bounding sphere lies
    this._beam.add(this._cone);

    // Interior shell: the glassy read was resting entirely on rim/fresnel alpha.
    // A second pass of the same geometry — BackSide, ~0.8× radius, bands on a
    // slower counter-phase — puts a visible inside face behind the rim so the
    // cone has parallax depth (one extra draw call, same shaders). The uniform
    // objects are SHARED with the outer material, so every per-frame write
    // animates both shells; only uInner/uShellA differ.
    const coneU = this._coneMat.uniforms;
    this._coneInnerMat = new THREE.ShaderMaterial({
      vertexShader: CONE_VERT, fragmentShader: CONE_FRAG,
      uniforms: {
        uTime: coneU.uTime, uPulse: coneU.uPulse, uMass: coneU.uMass,
        uCalm: coneU.uCalm, uStrain: coneU.uStrain, uTremble: coneU.uTremble,
        uLeanZ: coneU.uLeanZ, uGulp: coneU.uGulp, uNet: coneU.uNet,
        uColWarn: coneU.uColWarn, uColGlass: coneU.uColGlass, uColHot: coneU.uColHot,
        uAlpha: coneU.uAlpha,
        uInner: { value: new THREE.Vector2(0.62, 2.6) }, // slower counter-phase bands
        uShellA: { value: 0.5 },
      },
      transparent: true, blending: THREE.AdditiveBlending,
      depthWrite: false, side: THREE.BackSide,
    });
    this._coneInner = new THREE.Mesh(coneGeo, this._coneInnerMat);
    this._coneInner.rotation.z = -Math.PI / 2;
    this._coneInner.frustumCulled = false;
    this._beam.add(this._coneInner);

    // Glass body under the additive rim: pure glow sells "light" but reads flat — a
    // whisper of normal-blend surface gives the cone a physical skin the rim sits on.
    this._bodyMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(glass), transparent: true, opacity: 0,
      depthWrite: false, side: THREE.DoubleSide,
    });
    // The skin must bend with the glass or the lean reads as the rim sliding off
    // the cone's own silhouette — same uv-graded displacement, its own uniform
    // (the skin scales z by coilR*0.97 vs the rim's coilR, so drawn-matched lean
    // needs its own denominator).
    this._bodyLeanU = { value: 0 };
    const bodyLeanU = this._bodyLeanU;
    this._bodyMat.onBeforeCompile = (sh) => {
      sh.uniforms.uLeanZ = bodyLeanU;
      sh.uniforms.uTremble = coneU.uTremble;   // shared — one strain*calm dialect
      sh.uniforms.uTime = coneU.uTime;         // shared — same metronome as the shells
      sh.vertexShader = 'uniform float uLeanZ;\nuniform float uTremble;\nuniform float uTime;\n' + sh.vertexShader.replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\n'
        + '\ttransformed.z += uLeanZ * smoothstep(0.25, 1.0, uv.y);\n'
        // A whisper of the shells' strain shiver so the whole glass kit trembles
        // in one language — scaled well under the additive amp: this skin is the
        // ~10%-alpha silhouette, a full ripple would read as banding.
        + '\t{\n'
        + '\t\tfloat tAng = atan(transformed.z, transformed.x);\n'
        + '\t\tfloat tRip = uTremble * 0.6 * sin(uv.y * 110.0 - uTime * 60.0 + tAng * 6.0);\n'
        + '\t\tvec2 tRad = transformed.xz;\n'
        + '\t\ttransformed.xz += (tRad / max(length(tRad), 1e-4)) * tRip * 0.02;\n'
        + '\t}'
      );
    };
    this._coneBody = new THREE.Mesh(coneGeo, this._bodyMat);
    this._coneBody.rotation.z = -Math.PI / 2;
    this._coneBody.frustumCulled = false;
    this._beam.add(this._coneBody);

    // Maw ring — torus encircling the beam mouth, normal along +X.
    this._mawMat = new THREE.MeshBasicMaterial({
      color: hot, transparent: true, opacity: 0.55,
      blending: THREE.AdditiveBlending, depthWrite: false,
    });
    this._mawMat.side = THREE.DoubleSide;
    this._maw = new THREE.Mesh(mawArcGeometry(), this._mawMat);
    this._maw.rotation.y = Math.PI / 2;
    this._beam.add(this._maw);

    // Folded intake jaws leave the mouth open so the held material remains visible.
    this._discMat = new THREE.ShaderMaterial({
      vertexShader: DISC_VERT, fragmentShader: DISC_FRAG,
      uniforms: { uCol: { value: new THREE.Color(P.maw) }, uAlpha: { value: 0.8 }, uTime: { value: 0 }, uCalm: { value: 1 } },
      transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
    });
    this._disc = new THREE.Mesh(mawGeometry(), this._discMat);
    this._disc.rotation.y = Math.PI / 2;
    this._beam.add(this._disc);

    // Unequal curved parcels transport toward the actual grip target in world-oriented sheets.
    const spiralGeo = stripGeometry(SPIRAL_COUNT, 8, (t, side) => [0, 0, side === 0.5 ? 1 : 0]);
    this._spiralMat = new THREE.ShaderMaterial({
      vertexShader: SPIRAL_VERT, fragmentShader: SPIRAL_FRAG,
      uniforms: {
        uTime: { value: 0 }, uLen: { value: 1 }, uRad: { value: 1 }, uFade: { value: 1 }, uRelease: { value: -1 },
        uAim: { value: new THREE.Vector3() }, uSwirl: { value: 1 }, uCalm: { value: 1 },
        uSize: { value: 3.4 }, uCol: { value: new THREE.Color(glass) },
      },
      transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
    });
    this._spiral = new THREE.Mesh(spiralGeo, this._spiralMat);
    this._spiral.frustumCulled = false;
    this._beam.add(this._spiral);
    scene.add(this._beam);

    // ── katamari clump ───────────────────────────────────────────────────────
    this._clump = new THREE.Group();
    this._clump.visible = false;
    this._clump.name = 'SF_GyreSnare_clump';
    this._lumps = [];   // {mesh, used}
    this._lumpMats = {};
    this._clumpSpin = 0;
    // Open retention straps follow the actual core and merged rubble. Keep the
    // existing envelope handle for release/strain lanes, but never fill its body.
    this._veilMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(glass), transparent: true, opacity: 0,
      blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
    });
    this._veil = new THREE.Mesh(retentionGeometry(), this._veilMat);
    this._veil.visible = false;
    this._clump.add(this._veil);
    scene.add(this._clump);

    // ── launch bursts ────────────────────────────────────────────────────────
    this._bursts = [];
    for (let i = 0; i < MAX_BURSTS; i++) {
      const mat = new THREE.ShaderMaterial({
        vertexShader: BURST_VERT, fragmentShader: BURST_FRAG,
        uniforms: { uCol: { value: new THREE.Color(P.hot) }, uT: { value: 1 }, uFlashCalm: { value: 1 } },
        transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
      });
      const m = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat);
      m.rotation.x = -Math.PI / 2;   // flat on the play plane
      m.visible = false;
      this.scene.add(m);
      this._bursts.push({ mesh: m, t: 1, r: 1 });
    }

    // ── absorb contact glints: a brief additive spark where each meal actually
    // stuck. The mouth gulps on every absorb, but on a capped clump the skin is
    // ~60 wu from the maw — the contact point deserves its own flash. Pooled 4
    // deep (the absorb gate allows ~12 merges/s and a spark lives ~0.4 s —
    // 2 slots made the 3rd meal in a burst steal a mid-flash slot or get none);
    // a fast feed still reuses the stalest slot. Rides the clump group so the
    // spark sits in the same space the lump pops into (clump-local gulp angle).
    this._glints = [];
    for (let i = 0; i < 4; i++) {
      const gm = new THREE.MeshBasicMaterial({
        color: new THREE.Color(P.hot), transparent: true, opacity: 0,
        blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
      });
      const g = new THREE.Mesh(new THREE.OctahedronGeometry(1, 0), gm);
      g.rotation.x = -Math.PI / 2; // flat on the play plane, like the basin glows
      g.visible = false;
      this._clump.add(g);
      this._glints.push({ mesh: g, t: 0 });
    }

    // One held core, watched throws, and both visible rubble pools.
    // Allow a full turnover before end() retires old lives.
    const capacity = 1 + GYRE_SNARE.ballWatchMax + MAX_LUMPS + 12;
    this._tracks = createTransportTracks(capacity * 2);
    const trailGeo = dynamicStripGeometry(capacity * 14);
    this._jaw = { id: null, opened: -Infinity };
    const origin = {};
    this._pathLine = (x,z,X,Z,w,k) => {
      const start = this.toLocal(x,z,origin);
      const end = this.toLocal(X,Z,this._ballPt);
      trailGeo.line(start.x,start.z,end.x,end.z,w,k,k * 0.88);
    };
    this._trailMat = new THREE.ShaderMaterial({
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: 'varying vec2 vUv; uniform vec3 uCol; uniform float uAlpha; void main(){ float a = pow(vUv.x, 1.6) * uAlpha; gl_FragColor = vec4(uCol, a); }',
      uniforms: { uCol: { value: new THREE.Color(glass) }, uAlpha: { value: 0 } },
      transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
    });
    this._trail = new THREE.Mesh(trailGeo, this._trailMat);
    this._trail.visible = false;
    this._trail.frustumCulled = false;
    scene.add(this._trail);
    this._trail.position.y = 0.55;

    // ── secondary katamari overlay ─────────────────────────────────────────
    // One bounded group (veil + ≤6 lumps) riding the soonest-dying secondary ball —
    // a second thrown katamari flew its whole 9 s as a bare collider. The launch
    // meta's serialized member slice (pub.balls[].members) lets it wear rubble too.
    this._secGroup = new THREE.Group();
    this._secGroup.visible = false;
    this._secGroup.frustumCulled = false;
    this._secVeilMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(glass), transparent: true, opacity: 0.07,
      blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
    });
    this._secVeil = new THREE.Mesh(retentionGeometry(), this._secVeilMat);
    this._secGroup.add(this._secVeil);
    this._secLumps = [];
    this._secId = null;   // which balls[] id the overlay currently tracks
    this._secN = -1;      // lump ledger size last laid out (rebuild key)
    scene.add(this._secGroup);

    // Grip-spoke: a faint tether from the maw ring to the orbiting clump so the ball
    // visibly circles a held point, not bare space. Opacity rides strain — the tether
    // tightens as the clump nears the slip point. The shader carries a faint
    // brightness wave along the spoke (uv.x runs maw->clump after the rotation),
    // chirality-matched to the suck lanes' _swirlDir: 'the mass is held by
    // flowing energy' — the one directional element gets a directional read.
    const gripGeo = dynamicStripGeometry(16);
    this._gripMat = new THREE.ShaderMaterial({
      uniforms: {
        uCol: { value: new THREE.Color(glass) },
        uOp: { value: 0 },
        uTime: { value: 0 },
        uFlow: { value: 0 }, // signed wave rate — _swirlDir chirality, calm-frozen
      },
      vertexShader: `
        varying vec2 vUv;
        void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
      `,
      fragmentShader: `
        uniform vec3 uCol; uniform float uOp; uniform float uTime; uniform float uFlow;
        varying vec2 vUv;
        void main() {
          float w = 0.5 + 0.5 * sin(6.2831 * (vUv.x * 2.0 - uTime * uFlow));
          gl_FragColor = vec4(uCol, uOp * (0.55 + 0.45 * w));
        }
      `,
      transparent: true,
      blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
    });
    this._grip = new THREE.Mesh(gripGeo, this._gripMat);
    this._grip.visible = false;
    this._grip.frustumCulled = false;
    scene.add(this._grip);

    // Gravity halo: a faint flat ring marking the clump's suck radius so the
    // held ball reads as the gravity source it is, not just a circling rock.
    // Shader ring (grip-wave pattern above): the band is coverage only — rim,
    // unequal arcs and swirl are drawn, filtered, inside it. Same one geometry,
    // one mesh, one draw per ring as the annulus it replaces.
    const haloGeo = new THREE.RingGeometry(0.95, 1.01, 72);
    haloGeo.rotateX(-Math.PI / 2);
    this._haloMat = new THREE.ShaderMaterial({
      uniforms: {
        uCol: { value: new THREE.Color(glass) },
        uOp: { value: 0 },
        uTime: { value: 0 },
        uFlow: { value: 0 }, // signed rate — _swirlDir chirality, calm-frozen
      },
      vertexShader: RING_VERT, fragmentShader: HALO_FRAG,
      transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
    });
    this._halo = new THREE.Mesh(haloGeo, this._haloMat);
    this._halo.visible = false;
    this._halo.frustumCulled = false;
    scene.add(this._halo);

    // Basin edge during HOLD: the pull lane keeps dragging bodies through the
    // cone while the suck annulus owns the shared halo around the clump — a
    // second, fainter ring keeps the two-zone gravity story drawn.
    this._basinHaloMat = new THREE.ShaderMaterial({
      uniforms: {
        // A hair toward the pale-blue maw tint: during HOLD the suck halo beside
        // it is the identical glass color and the two wells otherwise differ
        // only in opacity — the basin edge reads as its own zone at a glance.
        uCol: { value: new THREE.Color(glass).lerp(this._colMaw, 0.2) },
        uOp: { value: 0 },
        uTime: { value: 0 },
        uFlow: { value: 0 },
      },
      vertexShader: RING_VERT, fragmentShader: HALO_FRAG,
      transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
    });
    this._basinHalo = new THREE.Mesh(haloGeo, this._basinHaloMat);
    this._basinHalo.visible = false;
    this._basinHalo.frustumCulled = false;
    scene.add(this._basinHalo);

    // Basin pull glows: a faint flat brighten on each body the cone is actually
    // dragging this tick — "increases gravity" reads on the victim itself, not
    // just on the funnel motes. One pool slot per sim-published basinSpot.
    // Shader rim + maw-ward streak: the 24-segment annulus read as a spinning
    // polygon; the shader's rim is analytic and the streak adds the pull's
    // direction. Coverage is band + wedge (see spotCoverageGeometry) — the
    // mesh's rotation.y (below) aims the wedge, so the shader needs no aim.
    this._basinGlows = [];
    const spotGeo = spotCoverageGeometry();
    for (let i = 0; i < GYRE_SNARE.basinSpotMax; i++) {
      const mat = new THREE.ShaderMaterial({
        uniforms: {
          uCol: { value: new THREE.Color(glass) },
          uOp: { value: 0 },
        },
        vertexShader: RING_VERT, fragmentShader: SPOT_FRAG,
        transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
      });
      const g = new THREE.Mesh(spotGeo, mat);
      g.visible = false;
      g.frustumCulled = false;
      scene.add(g);
      this._basinGlows.push(g);
    }
    this._spotPt = { x: 0, z: 0 };
    this._spotAimPt = { x: 0, z: 0 }; // maw re-projection scratch — the streak's aim

    this._pt = { x: 0, z: 0 };
    this._mawPt = { x: 0, z: 0 };
    this._ballPt = { x: 0, z: 0 };
    this._corePt = { x: 0, z: 0 };
    this._throwBeat = false;   // latched once per launch: the big ring blooms on the sim's thrownBeat tick
    this._launchSeq = 0;       // last adopted thrownTick — 'larger than seen' IS the throw edge:
                               // a render frame spanning two sim ticks can't miss a monotonic value
    this._lastGraveTick = -1;  // graves dedupe — one bloom per sim tick, not per render frame
    this._seenGraves = null;   // per-entry dedupe for hosts without a sim tick counter
    this._deathT = 0;          // >0 while a dead ball's rubble dissolves into its grave (~0.25 s)
    this._adoptT = 0;          // >0 while an adopted ball's rubble de-rezzes in place (~0.15 s)
    this._secGraveT = null;    // >0 while a secondary ball's lumps scatter into its grave
    this._launchKick = 0;      // armed veil surge on the thrown ball — ~0.7 s tail off thrownBeat
  }

  _lumpMaterial(member) {
    const material = member.material || member.type;
    let mat = this._lumpMats[material];
    if (!mat) {
      mat = new THREE.MeshStandardMaterial({
        color: LUMP_TINT[material] || GYRE_SNARE.palette.lump,
        roughness: material === 'crystal' ? 0.22 : material === 'metal' ? 0.38 : 0.82,
        metalness: material === 'metal' || material === 'debris' ? 0.68 : 0.08,
        transparent: false, opacity: 1,
        emissive: GYRE_SNARE.palette.lumpGlow, emissiveIntensity: 0.08,
      });
      this._lumpMats[material] = mat;
    }
    return mat;
  }

  // Lump silhouette hash on the member's own identity — the primary pool AND the
  // secondary overlay seed from this one formula so a displaced primary or a
  // promoted secondary hands off pixel-identical rubble instead of re-jittering
  // into new rocks across the lane switch.
  _lumpSeed(member) {
    let h = 31;
    const tp = `${member.type || ''}:${member.material || ''}:${member.typeId || ''}`;
    for (let c = 0; c < tp.length; c++) h = ((h * 31) + tp.charCodeAt(c)) | 0;
    return Math.abs(h + Math.round(finite(member.mass) * 7)
      + Math.round(finite(member.nx) * 977) + Math.round(finite(member.nz) * 1291)) | 0;
  }

  // Katamari legibility is seeing WHAT you ate, not just its tint — the member
  // type picks the silhouette family (wreck: shard, pickup: crate, payload:
  // canister, asteroid: rock) on the same identity hash that seeds the jitter.
  _lumpGeometry(member, seed) {
    const t = member && member.type;
    let geo = new THREE.IcosahedronGeometry(1, 1);
    let rough = 0.28;
    if (member.material === 'crystal') { geo.dispose(); geo = new THREE.OctahedronGeometry(1, 0); geo.scale(0.66, 1.4, 0.78); rough = 0.1; }
    else if (member.material === 'metal') { geo.dispose(); geo = new THREE.BoxGeometry(1.6, 0.55, 1.1); rough = 0.16; }
    else if (member.material === 'volatile' || member.material === 'fuel') { geo.dispose(); geo = new THREE.CylinderGeometry(0.58, 0.75, 1.55, 7); geo.rotateZ(0.35); rough = 0.13; }
    else if (t === 'wreck') geo.scale(1.45, 0.55, 0.75);
    else if (t === 'payload') geo.scale(0.7, 1.35, 0.7);
    else if (t === 'pickup') { geo = new THREE.BoxGeometry(1.3, 1.3, 1.3, 2, 2, 2); rough = 0.12; }
    return jitterGeometry(geo, rough, seed);
  }

  _addLump(member, i, instant = false, stagger = null) {
    // Seed on the member's own identity, not its ledger index — a want<have
    // rebuild re-adds the same members and their silhouettes should survive
    // it instead of re-jittering into new rocks. A pooled slot recycled to a
    // DIFFERENT member rebuilds its geometry: silhouette follows type.
    const lSeed = this._lumpSeed(member);
    let slot = null;
    for (const l of this._lumps) if (!l.used) { slot = l; break; }
    if (!slot) {
      if (this._lumps.length >= MAX_LUMPS) return;
      const geo = this._lumpGeometry(member, lSeed);
      slot = { mesh: new THREE.Mesh(geo), used: false, baseScale: 1, spawnT: 0, lumpSeed: lSeed };
      this._clump.add(slot.mesh);
      this._lumps.push(slot);
    } else if (slot.lumpSeed !== lSeed) {
      slot.mesh.geometry.dispose();
      slot.mesh.geometry = this._lumpGeometry(member, lSeed);
      slot.lumpSeed = lSeed;
    }
    slot.used = true;
    // grow-in: lumps swell in over ~150 ms, not pop. Same-tick absorbs stagger
    // ~45 ms apart (per-frame counter, reset in update) — spawn in the FUTURE so
    // later lumps literally bloom later: a dense feed lands as a wave of arrivals,
    // oldest first, not N lumps in lockstep (nor reverse — a past spawnT would
    // arrive already grown). Capped so a long feed never delays beyond ~0.4 s.
    slot.spawnT = instant ? this.time + (stagger || 0) * 0.012
      : this.time + Math.min(this._spawnStagger || 0, 8) * 0.045;
    if (!instant) this._spawnStagger = (this._spawnStagger || 0) + 1;
    // Katamari compaction: the member ledger caps at MAX_LUMPS but the ball keeps
    // growing — lumps scale WITH the clump so 28 chunks still carpet a capped 60 wu
    // shell instead of leaving most of the sphere bare past the ledger's bound.
    // Capped at 45% of the clump — a lump is a lump OF the ball, never bigger
    // than it (a 30 wu member on a capped 60 wu clump drew ~56 wu unclamped).
    const r = Math.min(
      Math.max(0.35, finite(member.radius, 2) * 0.62)
        * Math.min(3, Math.max(1, finite(this._clumpRadius, 12) / 14)),
      finite(this._clumpRadius, 12) * 0.45);
    slot.baseScale = r;
    // The body the lump replaces vanished THIS tick — seed at nearly the body's
    // own drawn size so the swap doesn't step down visibly (a 30 wu wreck used
    // to trade for a ~12 wu lump at the contact point), then ease into rubble
    // scale. A ledger rebuild isn't a meal: `instant` restores full scale so
    // the same ball doesn't visibly re-bloom in place — UNLESS staggered (a
    // rebuild wave still swells each lump back rather than teleporting it whole).
    slot.spawnScale = instant ? (stagger != null ? 0.55 : 1)
      : Math.min(1, Math.max(0.45, finite(member.radius, 2) / Math.max(0.5, r) * 0.9));
    const m = slot.mesh;
    m.material = this._lumpMaterial(member);
    m.scale.setScalar(r * (slot.spawnScale || 0.45));
    const spread = Math.max(0, finite(this._clumpRadius) - r * 0.45);
    // member.nx/nz are WORLD-frame approach directions; the clump group renders
    // R_y(-_clumpSpin), so seats + fly-ins need the world->local rotation (the
    // same transform _coilLd uses) or the stick lands a tumble's worth of azimuth
    // off — and the gulp-squash proximity weight, which compares basePos angles
    // to the converted _gulpLocalA, would shove the wrong lump.
    const scs = Math.cos(this._clumpSpin || 0), ssn = Math.sin(this._clumpSpin || 0);
    const lnx = finite(member.nx, 0) * scs + finite(member.nz, 0) * ssn;
    const lnz = -finite(member.nx, 0) * ssn + finite(member.nz, 0) * scs;
    m.position.set(
      lnx * spread,
      // Seat on the visible shoulder of the real core. Negative heights buried
      // the first (and often only) meal behind its host in the flight camera.
      finite(this._clumpRadius) * 0.24 + ((i * 0.61803398875) % 1) * r * 0.4,
      lnz * spread,
    );
    // Loose-rubble drift: each lump bobs in place around its spawn seat so the clump
    // reads as levitating debris in zero-G, not a rigid flywheel.
    (slot.basePos || (slot.basePos = new THREE.Vector3())).copy(m.position);
    // Fly-in: the lump enters along the direction its victim approached from, starting
    // on the clump's rim and easing into its seat — the stick is a motion, not a pop.
    // Seed at the contact point, not inside the silhouette: the sim removed the victim
    // at clumpRadius + memberRadius + absorbEpsilonWu, so the lump pops in where the
    // body actually vanished — a capped ball doesn't teleport the meal ~16 wu inward.
    // _preMergeR is the radius BEFORE this member's merge (the published clumpRadius
    // is already grown) — same-tick siblings share the batch pre-merge value.
    const touch = finite(this._preMergeR, finite(this._clumpRadius)) + finite(member.radius, 0) + GYRE_SNARE.absorbEpsilonWu;
    if (instant) {
      // A rebuild isn't a meal: seed the fly-in at the seat itself so the same
      // ball doesn't visibly re-travel from its rim (a phantom meal).
      slot.fromX = m.position.x;
      slot.fromZ = m.position.z;
    } else {
      slot.fromX = lnx * touch;
      slot.fromZ = lnz * touch;
      // The real approach corkscrewed (suckSwirlFrac, the funnel's whole
      // promise) — rotating the rim entry ~0.45 rad along the clump's spin
      // keeps the stick reading as a spiral-in, not a straight radial slide.
      const swA = 0.45 * (this._swirlDir || 1);
      const sc = Math.cos(swA), ss = Math.sin(swA);
      const fX = slot.fromX * sc - slot.fromZ * ss;
      slot.fromZ = slot.fromX * ss + slot.fromZ * sc;
      slot.fromX = fX;
    }
    slot.bobPhase = i * 2.39;
    slot.bobRate = 1.15 + ((i * 0.61803398875) % 1) * 0.9;
    // Loose zero-G debris also TUMBLES — a slow per-lump spin rate staggered on the
    // same golden-ratio spread as bobRate so big clumps never read as a rigid wheel.
    slot.tumbleRate = 0.25 + ((i * 0.75487766624) % 1) * 0.55;
    slot.tumblePhase = i * 1.13;
    m.rotation.set(i * 1.7, i * 2.3, i * 0.9);
    m.visible = true;
  }

  _clearLumps() {
    for (const l of this._lumps) { l.used = false; l.mesh.visible = false; }
    // Contact sparks are clump children too — a cleared ledger resets them, or a
    // stale-t glint ghosts back at its old seat on the next hold.
    for (const g of this._glints) { g.t = 0; g.mesh.visible = false; }
  }

  // Contact glints decay wherever the clump still draws — the live beam block
  // AND the grave/tear-follow path both feed this, so a spark caught mid-fade
  // by a drop or tear finishes its falloff instead of freezing on the skin.
  _decayGlints(sdt, flashCalm) {
    for (const g2 of this._glints) {
      if (g2.t <= 0) continue;
      g2.t *= Math.exp(-sdt * 10);
      if (g2.t < 0.02) { g2.t = 0; g2.mesh.visible = false; continue; }
      // World-pin ~85% of the spark's life (t>0.2) — a capped ball tumbling
      // ~3 rad/s used to drag the fading half ~30° around the skin.
      if (g2.t > 0.2 && g2.a0 != null) {
        const la = g2.a0 - (this._clumpSpin - g2.spin0);
        g2.mesh.position.set(Math.cos(la) * g2.r, 0.35, Math.sin(la) * g2.r);
      }
      g2.mesh.material.opacity = g2.t * 0.5 * flashCalm;
      g2.mesh.visible = true;
    }
  }

  // Grave scatter: instead of the k² deflate, each lump flings out along its own
  // seat direction on a per-lump stagger — katamari payoff reads as rubble.
  _scatterLumps(e) {
    for (const l of this._lumps) {
      if (!l.used || !l.basePos) continue;
      const stag = ((l.bobPhase || 0) % 1.5) / 1.5 * 0.4;
      const tt = Math.min(1, Math.max(0, e * 1.4 - stag));
      // Fling from where the lump IS, not its ledger seat — a lump still mid
      // fly-in (~150 ms window) or mid rebuild-stagger would otherwise snap to
      // its seat for one frame before scattering: a positional pop on a death
      // mid-feed. Radial direction reads the live position too.
      const px = l.mesh.position.x, py = l.mesh.position.y, pz = l.mesh.position.z;
      const bl = Math.hypot(px, pz) || 1;
      // Floor + scale: a small ball still flings its rubble ~1.3 clump-radii clear
      // of the silhouette (16 wu min) — a capped moon scatters ~78 wu.
      const out = tt * Math.max(16, finite(this._clumpRadius, 8) * 1.3);
      l.mesh.position.set(
        px + (px / bl) * out,
        py + tt * 2.5,
        pz + (pz / bl) * out);
      l.mesh.scale.setScalar(Math.max(0.001, (l.baseScale || 1) * (1 - tt * 0.7)));
    }
  }

  _fireBurst(x, z, r, calm = 1, dir = null, rate = 1.7) {
    // Steal the MOST-decayed slot, not slot 0 — a full pool mid-expansion would
    // otherwise always cut the same ring.
    let slot = this._bursts[0];
    for (const b of this._bursts) if (b.t > slot.t) slot = b;
    slot.t = 0;
    slot.r = r;
    // Climax beats linger: the throw/tear rings run slower (rate ~1.1 → ~0.9 s)
    // than the routine catch/coil bloom (~0.59 s) so the payoff outlives it.
    slot.rate = rate;
    slot.stretch = dir ? 1.9 : 1;
    // The two brightest flashes in the vocabulary respect reduced-flash like
    // everything else — scale the ring's alpha, not just its lifespan.
    slot.mesh.material.uniforms.uFlashCalm.value = calm;
    const p = this.toLocal(x, z, this._pt);
    slot.mesh.position.set(p.x, 0.4, p.z);
    // A directed burst stretches its ring along the throw axis — the payoff
    // aims downrange instead of blooming radially. rotation.z spins the plane
    // in its own XY before the X-tilt lays it flat, so the stretch lands on
    // world (dir.x, dir.z).
    slot.mesh.rotation.z = dir ? Math.atan2(-dir.z, dir.x) : 0;
    slot.mesh.visible = true;
    return slot;
  }

  // applyMeal removes the free body. From then on the occupied point is
  // the displayed lump's seat, including its fly-in and the coil squeeze.
  _sampleSeats(members, pool, group, center, vx, vz, reduced) {
    if (!members?.length || !center) return;
    const c = Math.cos(group.rotation.y), s = Math.sin(group.rotation.y);
    for (let i = 0; i < members.length && i < pool.length; i++) {
      const member = members[i];
      if (member.id == null) continue;
      const mesh = pool[i].mesh || pool[i];
      if (!mesh.visible) continue;
      const x = mesh.position.x * group.scale.x, z = mesh.position.z * group.scale.z;
      const contact = Number.isFinite(member.x) && Number.isFinite(member.z);
      this._tracks.sample(member.id, member.occupantGeneration,
        contact ? member.x : center.x + c*x + s*z,
        contact ? member.z : center.z - s*x + c*z,
        contact ? member.radius : mesh.scale.x * group.scale.x,
        contact ? member.vx : finite(vx), contact ? member.vz : finite(vz),
        center, reduced, this._pathLine);
    }
  }

  _transport(state, m, reduced, flash, reset) {
    const tracks = this._tracks, geo = this._trail.geometry;
    tracks.begin(reset); geo.begin();
    const held = m?.phase === 'holding' || (m?.phase === 'launching' && !m.launchBurst01);
    if (held && m.coreId != null && m.corePos) {
      const body = state.entities?.get(m.coreId);
      tracks.sample(m.coreId, m.corePos.occupantGeneration ?? body?.occupantGeneration, m.corePos.x, m.corePos.z, m.clumpRadius,
        finite(m.corePos.vx ?? body?.vel?.x), finite(m.corePos.vz ?? body?.vel?.z), m.maw, reduced, this._pathLine);
    }
    if (m?.launchedId != null && m.ballPos && !(held && m.coreId === m.launchedId)) {
      tracks.sample(m.launchedId, m.ballPos.occupantGeneration ?? state.entities?.get(m.launchedId)?.occupantGeneration,
        m.ballPos.x, m.ballPos.z, m.ballClumpRadius, finite(m.ballVx), finite(m.ballVz),
        null, reduced, this._pathLine);
    }
    if (m?.balls) for (const b of m.balls) {
      tracks.sample(b.id, b.occupantGeneration ?? state.entities?.get(b.id)?.occupantGeneration,
        b.x,b.z,b.r,finite(b.vx),finite(b.vz),null,reduced,this._pathLine);
    }
    // The jaws detach at their last world seat, including on interruption.
    // Only the accepted ball can turn the opening onto a launch heading.
    const jaw = this._jaw;
    if (reset || held) jaw.opened = -Infinity;
    if (reset) jaw.id = null;
    if (!held && jaw.id != null) {
      jaw.opened = this.time;
      if (jaw.exitId !== jaw.id) jaw.exitId = null;
      jaw.id = null;
    }
    const k = (this.time - jaw.opened) / 0.12;
    if (k >= 0 && k < 1) {
      const speed = Math.hypot(finite(m?.ballVx), finite(m?.ballVz));
      if (jaw.exitId != null && jaw.exitId === m?.launchedId
        && jaw.life === m.ballPos?.occupantGeneration && speed > 0.001) {
        jaw.ux = m.ballVx / speed; jaw.uz = m.ballVz / speed;
      }
      const arm = Math.min(10, jaw.r * 0.65);
      for (let side = -1; side <= 1; side += 2) {
        const d = side * (jaw.r + 2 + k * 6);
        const x = jaw.x - jaw.uz*d, z = jaw.z + jaw.ux*d;
        this._pathLine(x-jaw.ux*arm,z-jaw.uz*arm,x+jaw.ux*arm,z+jaw.uz*arm,1.5,1-k);
      }
    }
    this._trailMat.uniforms.uAlpha.value = 0.65 * flash;
    if (!held || m.coreId == null) this._grip.visible = false;
  }


  update(dt, state = {}) {
    this.payloadLight.active = false;
    if (this.disposed) return;
    this._spawnStagger = 0; // same-tick absorbs stagger their grow-in per lump
    const mirror = state.gyreSnare;
    const phase = mirror && mirror.phase ? mirror.phase : 'off';
    const live = phase !== 'off' || (mirror && mirror.launchedId != null)
      || (mirror && mirror.balls && mirror.balls.length > 0); // a secondary ball still flying keeps the streak alive
    // A mid-flight ball-death burst must keep ticking after the mirror goes quiet —
    // early-returning here froze the ring at t≈0.03 as a faint glow stuck at the grave.
    // The close-ramp owns the quiet window too: latching _quiet on the first dead frame
    // strangled the ramp after ~1 tick, leaving a ghost cone + frozen clump on screen.
    if (!live && this.time - this._jaw.opened >= 0.12 && this._quiet && !this._closing && this._deathT <= 0 && this._adoptT <= 0 && !this._bursts.some((b) => b.t < 1) && this._tearFade == null && this._secGraveT == null && (!mirror || mirror.tornId == null)) return;
    if (!live) { this._quiet = true; }
    else this._quiet = false;

    const clock = Number.isFinite(worldNowFor(state)) ? worldNowFor(state) : this.time + dt;
    // Restored sim rewound the clock — the ledger AND every phase accumulator go back
    // to zero, or the first post-restore gulp dedupes against a pre-rewind _absorbSeen
    // and clump/motes snap against their frozen phase.
    const rewind = clock < this.time;
    if (rewind) {
      this._clearLumps(); this._absorbSeen = 0; this._clumpSpin = 0; this._moteT = 0;
      // A restored sim also orphans the presentation-owned residues the ledger
      // reset predates: a maw lean aimed at a clump that no longer exists, a
      // secondary grave scatter resuming against a new ball, a stale warn veil
      // or strain shimmer bleeding into the next hold.
      this._holdT = 0; this._leanZ = 0; this._strainVis = 0; this._swirlDir = 1;
      this._swirlMag = 0.9;
      this._secId = null; this._secGraveT = null; this._adoptT = 0;
      this._veilMat.opacity = 0; this._veilMat.color.copy(this._colGlass);
      this._veil.visible = false;
      this._prevNet = 0; // first-fill edge dies with the state it tracked
      // uGulp.y is an absolute sim-clock stamp — a mid-beam restore rewinding
      // simTime to before a gulp's start would replay the swallow band once at
      // its leftover amplitude on the new clock. One write covers both shells
      // (they share the uniform object).
      this._coneMat.uniforms.uGulp.value.set(0, -1e4);
    }
    const sdt = Math.max(0, clock - this.time);  // sim-domain delta — every accumulator
    this.time = clock;                           // below rides the same clock as the sim,
                                                 // so bullet-time/pause freeze the lash

    // The canonical VFX accessibility read: motionReduce lives under settings.video,
    // flashReduce under video or accessibility — never hand-roll the fallback order.
    const profile = resolveVfxAccessibilityProfile(state.settings);
    const reducedMotion = profile.id === 'reduced-motion' || profile.id === 'reduced-motion-and-flash';
    const reducedFlash = profile.id === 'reduced-flash' || profile.id === 'reduced-motion-and-flash';
    const calm = reducedMotion ? 0 : 1;
    const flashCalm = reducedFlash ? 0.55 : 1;
    // Latch before transport so the jaw can detach on this beat or a later frame.
    if (phase === 'launching' && phase !== this._phase) this._throwBeat = false;
    const throwBeat = phase === 'launching' && !this._throwBeat && finite(mirror.thrownTick) > this._launchSeq;
    if (rewind || phase === 'holding') this._jaw.exitId = null;
    if (throwBeat) this._jaw.exitId = mirror.launchedId ?? null;
    this._transport(state, mirror, reducedMotion, flashCalm, rewind);
    // Both the intake and payload use the same load state, including the release coil.
    const tense = phase === 'holding' || phase === 'launching';
    const massFrac = tense ? Math.min(1, finite(mirror.clumpMass) / Math.max(1, finite(mirror.maxClumpMass, 1))) : 0;

    // The snag's victim-side confirmation: the basin hot-glow dies the same tick
    // the rock becomes the core — bloom one ring where it was grabbed so 'the
    // rock got grabbed' lands AT the rock, not only as a lump flying inward.
    if (this._lastPhase === 'beaming' && phase === 'holding' && mirror.corePos) {
      // mirror.clumpRadius, not the cached field — it refreshes later in update(),
      // so on a fresh snag the field is still stale and every catch would bloom
      // the 6 wu floor regardless of what was grabbed. Sizing at ~1.5×R keeps the
      // verb's biggest early beat in parity with the ring language (the basin
      // glow it replaces already spans ~2.6× the body's radius).
      this._fireBurst(finite(mirror.corePos.x), finite(mirror.corePos.z),
        Math.max(6, finite(mirror.clumpRadius, 8) * 1.5), flashCalm);
    }
    // Hold-age for the ring bloom — the suck halo + grip spoke must not pop on
    // at full alpha the snag tick; they ramp in over ~0.2 s like every sibling
    // element's enter ramp (wakeEase iris, lump grow-in, close seeds). The clock
    // rides through LAUNCH: a sub-0.2 s hold releases with the bloom mid-ramp,
    // and the coil is a wall-clock fade — the rings finish blooming on the taut
    // beat instead of freezing at whatever fraction the flip caught them at.
    if (phase === 'holding' && this._lastPhase !== 'holding') this._holdT = 0;
    if (phase === 'holding' || phase === 'launching') this._holdT = (this._holdT || 0) + sdt;
    this._lastPhase = phase;

    // ── beam ─────────────────────────────────────────────────────────────────
    if (phase === 'beaming' || phase === 'holding' || phase === 'launching') {
      const nx = finite(mirror.nose && mirror.nose.x);
      const nz = finite(mirror.nose && mirror.nose.z);
      const mx = finite(mirror.maw && mirror.maw.x);
      const mz = finite(mirror.maw && mirror.maw.z);
      const nL = this.toLocal(nx, nz, this._pt);
      const mL = this.toLocal(mx, mz, this._mawPt);
      let dx = mL.x - nL.x, dz = mL.z - nL.z;
      let len = Math.max(1, Math.hypot(dx, dz));
      const endR = Math.max(0.5, finite(mirror.endRadius, len * 0.25));
      if (phase === 'launching' && mirror.launchedId != null && mirror.ballPos) {
        // The lash follows through: as the clump exits, the beam pins to the FROZEN launch
        // heading and the maw chases the ball's tail along it — a mid-throw yaw can't
        // visibly diverge the glass from the streak the ball is actually flying.
        const dir = mirror.launchDir;
        const dl = Math.hypot(finite(dir && dir.x, 1), finite(dir && dir.z, 0)) || 1;
        dx = finite(dir && dir.x, 1) / dl;
        dz = finite(dir && dir.z, 0) / dl;
        const bL = this.toLocal(finite(mirror.ballPos.x), finite(mirror.ballPos.z), this._ballPt);
        const axial = (bL.x - nL.x) * dx + (bL.z - nL.z) * dz;
        if (axial > len) len = axial;
      }

      this._beam.visible = true;
      this._beam.position.set(nL.x, 0.6, nL.z);
      this._beam.rotation.y = -Math.atan2(dz, dx);
      // OFF→beam edge: ease the cone in over ~150 ms instead of popping full-alpha
      // in one frame — the glass opens with the wake shimmer, plus a pulse bump.
      // Hoisted before the mesh writes: drawLen below needs the ramp this frame.
      if (!this._beamWasOn) {
        this._beamWasOn = true;
        this._closing = false; // a re-wake mid-fade cancels the ramp cleanly
        this._wakeRamp = 0;
        // A drop mid-fill left _prevNet >0: re-arming the first-fill edge keeps
        // the maw-kick honest with the sim's basinCatch latch (reset in _drop).
        this._prevNet = 0;
        this._coneMat.uniforms.uPulse.value = Math.max(this._coneMat.uniforms.uPulse.value, 0.4);
      }
      this._wakeRamp = Math.min(1, this._wakeRamp + sdt / 0.15);
      // Member, not a block local: the basin-glow pool lives past this block's
      // brace — a const here threw ReferenceError on every frame a spot existed.
      const wakeEase = this._wakeEase = this._wakeRamp * this._wakeRamp * (3 - 2 * this._wakeRamp); // smoothstep
      // The beam projects: the glass GROWS nose→maw over the ignition ramp instead
      // of materializing already-extended. Squared — the alpha ramp rides wakeEase
      // itself, so a linear length ramp still showed a ~60 wu cone on the first
      // visible frames; the lag makes the extrusion actually read as travel.
      const drawLen = len * Math.max(0.02, wakeEase * wakeEase);
      // The ~100 ms coil responds geometrically, not just in the pulse floor: the
      // funnel tapers ~7% and the mouth cocks aft a few wu — the glass visibly
      // tenses against the payload it's about to sling.
      const windup = phase === 'launching' ? clamp01(finite(mirror.launchWindup01)) : 0;
      const coilR = endR * (1 - windup * 0.07);
      // Cock-back graded by payload: the drawn mouth's retreat tracks the
      // sim's real draw-back (max(13, clumpRadius·0.4) ≈ 24 wu on a capped
      // clump) — a flat 6 wu cap left the glass ~18 wu ahead of the payload
      // on the tautest beat. Pebbles keep the old shallow cock.
      // The drawn cock-back rides the sim's own pull formula (max(13, r*0.4)
      // wu at gyreSnare.js:2515) — the rim sits ON the mass it's slinging even
      // on pebbles, where the old 6+r*0.3 under-read the real 13 wu draw.
      const coilBack = windup * Math.min(Math.max(13, this._clumpRadius * 0.4), endR * 0.5);
      this._cone.scale.set(coilR, drawLen - coilBack, coilR);
      this._coneInner.scale.set(coilR * 0.82, drawLen - coilBack, coilR * 0.82);
      this._coneBody.scale.set(coilR * 0.97, drawLen - coilBack, coilR * 0.97);
      this._maw.position.set(drawLen - coilBack, 0, 0);
      // The mouth gulps geometrically: each absorb kick dilates ring + disc, not just
      // their opacity — the verb's face visibly swallows. During the coil the maw
      // engorges off launchWindup01 — the mouth swells full before it blows.
      // Iris-in: the mouth opens with the glass's 150 ms wake projection instead
      // of a pre-formed ring sliding down the cone — scale eases 0.5→1 with it.
      const iris = 0.5 + 0.5 * wakeEase;
      this._maw.scale.setScalar(endR * iris * (1 + 0.12 * this._discKick + 0.16 * windup)); // uniform — the torus circle spans local X and Y
      this._disc.position.set(drawLen + 1.5 - coilBack, 0, 0);
      this._disc.scale.setScalar(endR * 0.96 * iris * (1 + 0.12 * this._discKick + 0.10 * windup));
      // Maw lean: the mouth seats ON the orbiting mass — _leanZ is the clump's
      // beam-local offset (pre-dip, meal-side excluded), already computed for the
      // funnel's uAim. Gating it on holdLag01 hid the whole lean on a healthy
      // orbit: a capped clump circling ±72 wu read dead-center. Now it rides the
      // seat offset itself — drag still exaggerates it since lag adds to the offset.
      // The lean's travel cap grades by the seat offset itself — a flat ±11 wu
      // was sub-perceptual on a pebble's 22 wu orbit and hard-capped on a capped
      // clump's ±72 wu swing under drag. ±min(18, |seat|·0.25) keeps the mouth's
      // reach proportional to the ball it's reaching for.
      const leanCap = Math.min(18, Math.abs(this._leanZ || 0) * 0.25);
      const lagLean = Math.max(-leanCap, Math.min(leanCap, (this._leanZ || 0) * 0.10));
      this._maw.position.z += lagLean;
      this._disc.position.z += lagLean;
      // And the rim YAWS to meet it: at max lean the mouth would otherwise sit
      // ~5° off facing the payload it reaches for — the plane stays normal to
      // the seat direction, same signal, same cap.
      const leanYaw = Math.atan2(lagLean, Math.max(1e-4, drawLen - coilBack));
      this._maw.rotation.y = Math.PI / 2 - leanYaw;
      this._disc.rotation.y = Math.PI / 2 - leanYaw;
      // The GLASS flexes to reach that seat — uLeanZ is the same lean in cone-local
      // units (divided by the mesh's z scale) so the rim's drawn offset equals the
      // mouth's exactly; the skin carries it via its own material hook.
      this._coneMat.uniforms.uLeanZ.value = lagLean / Math.max(1e-4, coilR);
      this._bodyLeanU.value = lagLean / Math.max(1e-4, coilR * 0.97);
      // The coil also raises the cone's pulse floor — the glass visibly tenses while it
      // winds back, legible at combat range where a subtle maw choke alone was too quiet.
      const holding = phase === 'holding';
      // The throw is the payoff beat — the glass keeps HOLD-phase tension through
      // the coil + burst instead of relaxing back to the weaker beaming floor.
      const strain = clamp01(finite(mirror.strain01));
      // strain01 hard-zeroes at the LAUNCH flip by sim contract (pinned). Rather
      // than popping the amber off in one frame, the warn channels ride a ~100 ms
      // decayed copy: follows raw strain while held, fades through the close.
      if (holding) this._strainVis = strain;
      else this._strainVis = (this._strainVis || 0) * Math.exp(-sdt * 10);
      const strainW = Math.max(strain, this._strainVis || 0);
      // The capacitor dying thins the glass itself — a lash <8 s from dry fades up to
      // 30% in-world, not just in the pill (same telegraph language as the ball's ·Ns).
      const fuseS = finite(mirror.fuseS);
      const fuseDim = fuseS > 0 && fuseS < GYRE_SNARE.fuseWarnVisS
        ? 0.7 + 0.3 * (fuseS / GYRE_SNARE.fuseWarnVisS) : 1;
      this._fuseDim = fuseDim; // basin glows run outside this branch — they read the cached dim
      // The verb's face reads the payload too: a 2000 t moon loads the mouth + glass
      // brighter than a 6 t pebble — escalation lands before FULL ever fires.
      // TENSE-gated (holding || launching): pub.clumpMass also carries a
      // still-FLYING ball's frozen mass (the ridingBall publish feeds HUD/lumps
      // through a fresh BEAM), so searching must not thrum as if loaded — but the
      // coil DOES still hold the payload, and a `holding`-only gate stepped every
      // mass-graded channel to floor for the ~100-180 ms coil on the tautest
      // beat. Same gate the audio mass ledger keeps (fieldAudio: holding ||
      // launching); the eased uMass already rides the far side's transition out.
      this._coneMat.uniforms.uTime.value = this.time;
      this._coneMat.uniforms.uCalm.value = calm;
      // A thrown lash is SPENT glass: during the burst no pull lane runs, so the
      // cone dims ~28% — but the ~100 ms COIL stays full-bright and taut (its own
      // tension language), and the spent dim lands only as the sling releases.
      const spent = phase === 'launching' && finite(mirror.launchBurst01) > 0 ? 0.72 : 1;
      this._lastSpent = spent; // the close-ramp's mote pace reads the last live spend
      this._coneMat.uniforms.uAlpha.value = (tense ? 0.46 : 0.36) * spent * flashCalm * wakeEase * fuseDim;
      // The normal-blend skin sits under the additive glass at a whisper — just enough
      // for the cone to occlude background glow and read as a surface, not a hologram.
      // A whisper floor keeps the silhouette readable when additive blowout washes
      // the glass out against a bright nebula/planet backdrop (fades with the wake ramp).
      this._bodyMat.opacity = Math.max(
        0.075 * flashCalm * wakeEase * fuseDim * spent * (tense ? 1.2 : 0.8),
        0.035 * flashCalm * wakeEase,
      );
      // Per-second decay like _discKick — a per-frame *0.9 halves the flash on 144 Hz
      // panels vs 60 Hz ones, so the snag/launch flash length must ride dt, not frames.
      // Single canonical writer: the decayed carry maxes against the strain
      // floor and the coil floor — the glass visibly tenses while it winds
      // back, legible at combat range where a subtle maw choke alone was too quiet.
      this._coneMat.uniforms.uPulse.value = Math.max(
        this._coneMat.uniforms.uPulse.value * Math.exp(-sdt * 6.3),
        strainW * 0.7,
        windup * 0.55, // coil tension: the glass winds up with the spring
        massFrac * 0.1, // payload tension: a loaded lash thrums higher than an empty one
      );
      // uStrain (hue warn) keeps RAW strain — a color read is not motion, so
      // reduced-motion must not mute the 'about to tear' telegraph. uTremble
      // (vertex shiver) is the motion term — that one IS calm-gated.
      this._coneMat.uniforms.uStrain.value = strainW;
      this._coneMat.uniforms.uTremble.value = strainW * calm;
      // The cone's own motion grades by payload too — ripple amp fattens up to
      // +30% on a capped moon (the shimmer reads heavier, matching the pulse
      // floor's massFrac*0.1). Eased both ways so the launch close can't pop it.
      this._coneMat.uniforms.uMass.value += (massFrac - this._coneMat.uniforms.uMass.value) * Math.min(1, sdt * 8);
      // Bodies riding the net quicken + deepen the glass: a funnel holding three
      // meals shimmered identically to an empty search while the disc and the
      // mote pace already read the load. ~8% alpha + 35% amp at a full net.
      // Eased like uMass — basinCount zeroes on _launch, so a raw write snapped
      // the shimmer off in one frame on the tautest beat of the vocabulary.
      this._coneMat.uniforms.uNet.value +=
        (Math.min(3, finite(mirror.basinCount, 0)) / 3 - this._coneMat.uniforms.uNet.value) * Math.min(1, sdt * 8);
      // Absorb pulse: each katamari hit kicks the maw disc + ring — the mouth flashes
      // as it feeds, so swallow reads visually even before the lump grows in.
      const absorbsNow = finite(mirror.absorbs, 0);
      if (absorbsNow > this._absorbSeen) {
        // The gulp grades by meal size — audio pitch + pad strength already scale,
        // and a wreck swallowing into the ball should land visibly harder than a
        // pebble. ~0.9 on a 4 wu rock, saturating at 1.5 from ~13 wu up.
        const mealK = Math.min(1.5, 0.6 + finite(mirror.absorbR, 4) * 0.07);
        // Retriggers ADD, capped — a dense feed's third meal still visibly bumps
        // instead of smearing into one sustained kick (the pad thumps discretely;
        // the glass keeps time with it). 2.0 ceiling bounds the additive blowout.
        this._discKick = Math.min(2.0, this._discKick + mealK);
        this._clumpKick = Math.min(2.0, this._clumpKick + mealK);
        this._moteKick = Math.min(2.0, this._moteKick + mealK);
        // The swallow ripples up the WHOLE glass, not just the mouth: a
        // meal-graded band enters at the rim and sweeps to the apex (~0.22 s) —
        // each meal visibly travels the cone's surface. A retrigger re-enters
        // at the rim keeping a third of the last gulp's heat, capped at 1.5.
        const uG = this._coneMat.uniforms.uGulp.value;
        uG.x = Math.min(1.5, uG.x * 0.35 + mealK * 0.45);
        uG.y = this.time;
        // The gulp lands on the side the mass actually hit — the member ledger's
        // approach direction (world frame) biases the funnel's aim while the kick lasts.
        this._gulpDirX = finite(mirror.absorbDir && mirror.absorbDir.x);
        this._gulpDirZ = finite(mirror.absorbDir && mirror.absorbDir.z);
        // And the existing lumps shiver on the hit side — capture the gulp angle in
        // CLUMP space at impact so the ripple weights each lump by angular proximity
        // (rotation.y = -clumpSpin → local angle = world angle - clumpSpin).
        this._gulpLocalA = Math.atan2(this._gulpDirZ, this._gulpDirX) - this._clumpSpin;
        // Contact spark at the skin the meal hit — same clump-local seat the
        // fly-in lump uses, so the flash blooms exactly where the stick happened.
        let gs = this._glints[0];
        for (const g2 of this._glints) if (g2.t < gs.t) gs = g2;
        const gr = Math.max(2, this._clumpRadius * 0.9);
        // The contact flash seats on the newest lump's own height share too —
        // rubble spreads ±(r·1.1) vertically, so a meal striking high rubble
        // was blooming its spark at the mid-plane regardless.
        let ly = 0.4, lyT = -1;
        for (const l of this._lumps) if (l.used && l.spawnT > lyT) { lyT = l.spawnT; ly = l.mesh.position.y || 0.4; }
        gs.mesh.position.set(Math.cos(this._gulpLocalA) * gr, ly * 0.85 + 0.3, Math.sin(this._gulpLocalA) * gr);
        gs.mesh.scale.setScalar(2 + this._clumpRadius * 0.18);
        // World-pin the bright half: a capped ball tumbles ~3 rad/s and would drag
        // 'the spark where it stuck' ~0.3 rad around the skin. Counter-rotate the
        // local angle by the spin delta so the contact flash holds its azimuth.
        gs.a0 = this._gulpLocalA;
        gs.spin0 = this._clumpSpin;
        gs.r = gr;
        gs.t = 1;
      }
      if (absorbsNow < this._absorbSeen) this._absorbSeen = 0; // new clump ledger
      this._absorbSeen = absorbsNow;
      this._discKick *= Math.exp(-sdt * 4.2);
      this._clumpKick *= Math.exp(-sdt * 6);
      this._moteKick *= Math.exp(-sdt * 5);
      // Contact glints burn ~100 ms to half-brightness and die out over ~400 ms
      // (exp(-10·dt) from 1 to the 0.02 cutoff) — fast enough that a sustained
      // feed strobes along the rim instead of smearing into one glow.
      this._decayGlints(sdt, flashCalm);
      // The mouth rides the same ignition ramp + dying-cap dim as the glass — a ring
      // that pops at full alpha a frame early or stays bright under a dying fuse
      // contradicts the telegraph the cone is making.
      // `spent` joins the lash's LAUNCH dim so the mouth fades with the glass it sits on
      // through the post-thrownBeat burst instead of glowing on a dead funnel.
      this._mawMat.opacity = Math.min(0.45, (0.18 + (tense ? 0.12 : 0) + massFrac * 0.04 + strainW * 0.13 + this._discKick * 0.15) * spent * flashCalm * fuseDim * wakeEase);
      // The tear happens AT the mouth — the chromatic warn the cone washes
      // rim-ward lands on its brightest element too, not just the glass skin:
      // ring + disc warm toward amber as the clump nears slipping.
      this._mawMat.color.copy(this._colHot).lerp(this._colWarn, strainW * 0.6);
      this._discMat.uniforms.uCol.value.copy(this._colMaw).lerp(this._colWarn, strainW * 0.6);
      // The mouth shivers too: glass, clump and funnel all tremble under strain
      // while the ring stayed geometrically calm — the tear's tremor belongs at
      // the rim where the snap actually happens, not only in its color.
      this._maw.scale.multiplyScalar(1 + 0.03 * strainW * Math.sin(this.time * 31) * calm);
      // Net anticipation: absorbables already inside the cone make the mouth glow
      // brighter before the catch — "×N IN NET" through the glass itself.
      const net = Math.min(3, finite(mirror.basinCount, 0));
      // The net's first fill lands a maw-kick too — the sim's basinCatch latch
      // already chirps ears (sfx_gyre_catch) and hands (gyre:caught) on the same
      // edge; the disc flashes the beat like every absorb's mealK does.
      if (net > 0 && this._prevNet === 0) this._discKick = Math.min(2.0, this._discKick + 0.3);
      this._prevNet = net;
      this._discMat.uniforms.uTime.value = this.time;
      this._discMat.uniforms.uCalm.value = calm;
      // Searching-breathe: an idle lash still reads "active gravity well" — a slow
      // ~0.8 Hz shimmer on the empty disc (silenced once mass is in the net: the +N
      // anticipation owns that brighter read). BEAM-only: the coil borrows this
      // formula through 'launching', and a breathing idle shimmer through the
      // draw would fight the windup swell + spent dim.
      this._discMat.uniforms.uAlpha.value = Math.min(1.2, (tense ? 0.9 : 0.55 + net * 0.12 + (net === 0 && phase === 'beaming' ? 0.05 * Math.sin(this.time * 5.03) * calm : 0)) + this._discKick * 0.5) * spent * flashCalm * fuseDim * wakeEase;
      // Reduced-motion keeps a STATIC mote scatter instead of hiding the funnel
      // outright — the frozen motes still read "matter is being pulled" where
      // visible=false left the cone with no suction signifier at all.
      this._spiral.visible = true;
      this._spiralMat.uniforms.uRelease.value = -1;
      // Strain hurries the funnel too — the glass shivers and the clump trembles,
      // so the spiral's metronome pace would otherwise betray the about-to-tear read.
      // `spent` slows the funnel with the glass it feeds — a dead lane that still
      // inhales at full gulp speed through the ~0.2 s LAUNCH betrays the thrown read.
      // The funnel holds its breath through the draw: launchWindup01 pins at 1.0
      // through the coil + burst, so motes stall instead of inhaling at full gulp
      // while the glass visibly winds back for an outward throw.
      if (calm !== 0) this._moteT += sdt * (1 + this._moteKick * 1.8 + net * 0.45 + strainW * 1.5)
        * spent * (1 - Math.min(1, finite(mirror.launchWindup01)));
      this._spiralMat.uniforms.uTime.value = this._moteT;
      // The funnel rides the same coil transform as the glass — without it the
      // frozen gulp point floats ~6 wu past the retracted rim and the scatter
      // sits ~7% proud of the tapered cone for the whole ~100 ms draw.
      this._spiralMat.uniforms.uLen.value = drawLen - coilBack;
      this._spiralMat.uniforms.uRad.value = coilR * spent; // narrows with the spent lash AND the taper
      // Aim the funnel's endpoint at the held core's beam-local offset: while a mass
      // is tethered it orbits ±75 wu off the maw plane, and the suction arrow should
      // point at the gravity well it really feeds — not an empty plane.
      // Beam frame: +x = nose→maw (dx,dz)/len; local ẑ maps to (-dz,dx)/len.
      // Lerp toward the target instead of snapping — the moment the coil engages the
      // funnel eases back to the maw over ~0.1 s rather than unbending in one frame.
      const aimT = this._aimTarget || (this._aimTarget = new THREE.Vector3());
      // corePos publishes live through the coil (rt.coreId clears only at
      // _finishLaunch), so the funnel keeps aiming at the ball it is winding
      // back — unbending to the empty plane while the payload visibly drags
      // ~24 wu aft of the maw reads as the suction losing its target.
      if ((holding || phase === 'launching') && mirror.corePos) {
        const cl = this.toLocal(finite(mirror.corePos.x), finite(mirror.corePos.z), this._corePt);
        // During the coil the aim origin is the DRAWN mouth on the frozen
        // launchDir frame — the glass, spoke, and basin ring all anchor there;
        // the live maw would bend the funnel toward a mouth it isn't drawing.
        const aimOx = phase === 'launching' ? nL.x + dx * (drawLen - coilBack) : mL.x;
        const aimOz = phase === 'launching' ? nL.z + dz * (drawLen - coilBack) : mL.z;
        const ox = cl.x - aimOx, oz = cl.z - aimOz;
        const inv = len > 0 ? 1 / len : 0;
        const bx = dx * inv, bz = dz * inv;
        aimT.set(ox * bx + oz * bz, 0, -ox * bz + oz * bx);
        this._leanZ = aimT.z; // pre-dip clump offset — the maw lean rides the drag
                             // alone, not the meal's hit side (two signals, one glass)
        // Gulp dip: while the absorb kick is hot the funnel leans toward the side the
        // meal hit (world dir → beam-local, same transform as the core offset above).
        if (this._moteKick > 0.02 && (this._gulpDirX || this._gulpDirZ)) {
          const gx = this._gulpDirX * bx + this._gulpDirZ * bz;
          const gz = -this._gulpDirX * bz + this._gulpDirZ * bx;
          aimT.x += gx * this._moteKick * 0.6;
          aimT.z += gz * this._moteKick * 0.6;
        }
      } else {
        aimT.set(0, 0, 0);
        // Searching but not empty-handed: while bodies ride the net the funnel
        // reaches for the hottest absorbable being dragged — the glass
        // anticipates the catch instead of staying dead-axial while a rock
        // visibly spirals in. basinSpots publish k-sorted, so the first
        // absorbable IS the hot seat the victim glows already picked.
        if (phase === 'beaming' && mirror.basinSpots) {
          const hot = mirror.basinSpots.find((s) => s && s.abs);
          if (hot) {
            const hl = this.toLocal(finite(hot.x), finite(hot.z), this._hotPt || (this._hotPt = { x: 0, z: 0 }));
            const ox = hl.x - mL.x, oz = hl.z - mL.z;
            const inv = len > 0 ? 1 / len : 0;
            const bx = dx * inv, bz = dz * inv;
            aimT.set(ox * bx + oz * bz, 0, -ox * bz + oz * bx);
          }
        }
        // The mouth sniffs too: during beaming _leanZ decays to 0 and the maw
        // stays dead-center while the funnel visibly bends toward the hot seat.
        // Ease a discounted share of the same aim target into the lean — capped
        // at ±60 leanZ (±6 wu at the 0.10 draw gain), vs the hold's ±180 seat:
        // anticipation, not a second gravity well.
        const sniff = phase === 'beaming' ? Math.max(-60, Math.min(60, aimT.z * 0.7)) : 0;
        this._leanZ = (this._leanZ || 0) * Math.exp(-sdt * 8)
          + sniff * (1 - Math.exp(-sdt * 6));
      }
      this._spiralMat.uniforms.uAim.value.lerp(aimT, 1 - Math.exp(-sdt * 8));
      // The drawn vortex stirs the way the sim's basin actually does — swirlBlend is
      // already eased sim-side (~0.5 s re-stir), so this needs no extra smoothing.
      this._spiralMat.uniforms.uSwirl.value = finite(mirror.swirlBlend, 1);
      // Dying-cap honesty reaches the funnel too — motes thin with the glass's own
      // fuse telegraph instead of inhaling full-bright on a lash <8 s from dry.
      // flashCalm rides here too — the mote gulp can brighten ~3.4x at the rim,
      // the vocabulary's third-brightest flash; reduced-flash can't skip it.
      this._spiralMat.uniforms.uFade.value = spent * fuseDim * flashCalm;
      this._spiralMat.uniforms.uCalm.value = calm;
      // The motes converge INTO the rim the warn wash targets — a funnel feeding
      // cool-white sparks into an amber mouth contradicts the tear read. Warm them
      // with the same decayed strain (lighter weight than the rim — moving motes
      // don't need to scream it).
      this._spiralMat.uniforms.uCol.value.copy(this._colGlass).lerp(this._colWarn, strainW * 0.4);
      // The gravity zone is legible space before the first body enters it AND
      // through the hold — the basin pull lane drags bodies to the maw in both
      // phases, so _basinHalo owns the pull edge: brighter while searching (it
      // is the only ring then), fainter once the suck annulus takes the bright
      // read on snag. (_halo stays suck-ring-only — drawing the basin edge on
      // it here was dead code: the cx==null branch force-hides it every frame.)
      // The pull edge collapses INTO the throw rather than popping at the
      // HOLD→launching flip: through the coil it fades on the windup — the well
      // draining into the payload. (A hide here was also a dead write into
      // _closeSeeds — the kk ramp only writes alpha onto still-visible rings.)
      const windFade = 1 - windup;
      if (phase === 'beaming' || phase === 'holding'
        || (phase === 'launching' && windFade > 0.02)) {
        // During the coil the ring anchors on the DRAWN mouth — the glass pins to
        // the frozen launchDir frame (dx/dz were rewritten to it above) while mL
        // is the live maw: a mid-coil yaw would slide the fading pull edge tens
        // of wu off the collapsing rim it's collapsing with.
        const bx = phase === 'launching' ? nL.x + dx * (drawLen - coilBack) : mL.x;
        const bz = phase === 'launching' ? nL.z + dz * (drawLen - coilBack) : mL.z;
        // The well drifts a hair toward its load — a capped clump orbits ±72 wu
        // with a 60 wu silhouette, so a fixed ring reads as one the ball ESCAPES
        // instead of one it sits within. ~30% of the mouth's lean, half the cap:
        // the ring stays the basin's edge, biased to the mass circling it.
        const haloLean = Math.max(-9, Math.min(9, (this._leanZ || 0) * 0.06));
        this._basinHalo.position.set(bx, 0.42, bz + haloLean);
        // Phase-staggered off the suck halo's identical 1.7 rad/s breathe —
        // both rings pulsing in lockstep read as one system; the rest of the
        // vocabulary staggers on golden-ratio phases.
        this._basinHalo.scale.setScalar(finite(GYRE_SNARE.basinRadius, 86)
          * (1 + (phase === 'beaming' ? 0.035 : 0.02) * Math.sin(this.time * 1.7 + 1.3) * calm));
        const liveA = phase === 'beaming' ? 0.06 * wakeEase : 0.03;
        this._basinHaloMat.opacity = liveA * flashCalm * (this._fuseDim || 1) * (phase === 'launching' ? windFade : 1);
        // The shader ignores material.opacity — mirror the alpha beside the
        // legacy write (the close-ramp ledger reads the property), plus the
        // clock and the suck lanes' chirality (calm-frozen), every visible frame.
        this._basinHaloMat.uniforms.uOp.value = this._basinHaloMat.opacity;
        this._basinHaloMat.uniforms.uTime.value = this.time;
        this._basinHaloMat.uniforms.uFlow.value = 0.55 * (this._swirlDir || 1) * calm;
        this._basinHalo.visible = true;
      } else if (this._basinHalo.visible) {
        this._basinHalo.visible = false;
      }
    } else {
      // The gulp kicks decay on the close path too — a drop/tear mid-feed followed
      // by a fast re-beam would otherwise carry a stale gulp into the new funnel's
      // first frames (the mouth/disc kicks own ~24% and ~+1.0 of leftover surge).
      this._discKick *= Math.exp(-sdt * 4.2);
      this._clumpKick *= Math.exp(-sdt * 6);
      this._moteKick *= Math.exp(-sdt * 5);
      // Close-ramp: every close (release, strain break, post-launch) eases the glass
      // down over ~0.25 s instead of popping — the collapse is part of the payoff.
      if (this._beamWasOn) {
        this._beamWasOn = false;
        this._spiralMat.uniforms.uRelease.value = this._moteT;
        this._closing = true;
        this._closeT = 0;
        // The ramp seeds from each element's LAST LIVE alpha — a flat seed stepped
        // the maw ~+37% brighter on an empty-beam release (up to ~2× under a dying
        // fuse) for the first frame of the collapse. /flashCalm so the ramp's own
        // flashCalm multiply lands frame-0 exactly on the last live value.
        const calmA = flashCalm > 1e-4 ? 1 / flashCalm : 0;
        this._closeSeeds = {
          cone: this._coneMat.uniforms.uAlpha.value * calmA,
          body: this._bodyMat.opacity * calmA,
          maw: this._mawMat.opacity * calmA,
          disc: this._discMat.uniforms.uAlpha.value * calmA,
          // The scene-level rings ride the same ramp — a ring that pops out
          // mid-collapse while every sibling fades breaks the close's one
          // language. (Invisible rings seed dead — an opacity seed never
          // re-shows a ring the live path already hid.)
          grip: this._gripMat.uniforms.uOp.value * calmA,
          halo: this._haloMat.opacity * calmA,
          basinHalo: this._basinHaloMat.opacity * calmA,
          // The mote scatter too — kk≈1 on frame 0 stepped the funnel UP to full
          // brightness off a spent/fuse-dimmed live value (the exact pop this
          // seed map exists to kill).
          motes: this._spiralMat.uniforms.uFade.value * calmA,
        };
        // A strain break is a TEAR, not a polite release: the glass snaps down in
        // ~120 ms (half the normal ramp) and a ring blooms where the core slipped —
        // the sim publishes the drop reason so the close reads it. Every other close
        // (release, post-launch, boundary) keeps the ~250 ms ease.
        // 'strained' AND 'core_lost' close like tears — a clump shot apart in
        // the grip reads as a shatter, not the calm release ramp. core_lost has
        // no body to whip (it died), so its burst blooms radially at the spot.
        const tornClose = mirror.dropReason === 'strained' || mirror.dropReason === 'core_lost';
        // Three close speeds, three stories: tear ~120 ms (snaps), spent sling
        // ~150 ms (the launch's glass drops fast — the ball already left),
        // polite release ~250 ms.
        this._closeSpan = tornClose ? 0.12 : (mirror.dropReason === 'launched' ? 0.15 : 0.25);
        this._closeTear = tornClose;
        if (tornClose) {
          // The verb's biggest loss beat outlives the routine bloom like the throw
          // does (rate 1.1 → ~0.9 s) and stretches along the parting whip the sim
          // just applied — the same directed payoff the thrownBeat ring gets.
          const tdx = finite(mirror.tornDir && mirror.tornDir.x),
            tdz = finite(mirror.tornDir && mirror.tornDir.z);
          this._tearBurst = this._fireBurst(finite(mirror.corePos.x), finite(mirror.corePos.z),
            Math.max(6, finite(mirror.clumpRadius, 8) * 1.4), flashCalm,
            Math.hypot(tdx, tdz) > 0.01 ? { x: tdx, z: tdz } : null, 1.1);
        }
      }
      if (this._closing) {
        this._closeT += sdt;
        const k = Math.max(0, 1 - this._closeT / (this._closeSpan || 0.25));
        const kk = k * k;
        // The dying funnel keeps its last pace — a post-launch close inhaling at full
        // pre-spend speed while the glass collapses would betray the spent read. A TEAR
        // is different: the well visibly SEIZES as it lets go (the kk ramp owns the
        // alpha either way).
        if (calm !== 0 && !this._closeTear) this._moteT += sdt * (this._lastSpent == null ? 1 : this._lastSpent);
        this._spiralMat.uniforms.uTime.value = this._moteT;
        this._coneMat.uniforms.uTime.value = this.time;
        this._coneMat.uniforms.uAlpha.value = (this._closeSeeds || { cone: 0.42 }).cone * kk * flashCalm;
        this._coneMat.uniforms.uPulse.value *= Math.exp(-sdt * 9);
        this._coneMat.uniforms.uStrain.value *= Math.exp(-sdt * 9); // warn dies with the ramp
        this._coneMat.uniforms.uTremble.value *= Math.exp(-sdt * 9); // tremble dies with the ramp
        // The mouth's warn tint rides the same decay — a polite release that ended
        // warm shouldn't freeze an amber ring while the glass neutralizes. A tear
        // keeps it: the slipped ball's mouth stays hot through the snap.
        if (!this._closeTear) {
          const sDecay = this._coneMat.uniforms.uStrain.value;
          this._mawMat.color.copy(this._colHot).lerp(this._colWarn, sDecay * 0.6);
          this._discMat.uniforms.uCol.value.copy(this._colMaw).lerp(this._colWarn, sDecay * 0.6);
        }
        // flashCalm rides every close-ramp alpha too — a reduced-flash user shouldn't
        // get a brighter 250 ms tail than those elements ever show while live. The
        // seeds are the last live alphas (fallbacks keep the old flat ramp).
        const sd = this._closeSeeds || { cone: 0.42, body: 0.1, maw: 0.55, disc: 0.55, grip: 0, halo: 0, basinHalo: 0, motes: 1 };
        // The scatter fades on the same ramp as the glass — seeded from its last
        // live uFade like every sibling instead of stepping to full brightness.
        this._spiralMat.uniforms.uFade.value = sd.motes * kk * flashCalm;
        this._bodyMat.opacity = sd.body * kk * flashCalm;
        this._mawMat.opacity = sd.maw * kk * flashCalm;
        this._discMat.uniforms.uAlpha.value = sd.disc * kk * flashCalm;
        this._gripMat.uniforms.uOp.value = sd.grip * kk * flashCalm;
        this._haloMat.opacity = sd.halo * kk * flashCalm;
        this._basinHaloMat.opacity = sd.basinHalo * kk * flashCalm;
        // Mirror the ramped alpha into the shaders (clock stays frozen through
        // the close, like the grip wave's).
        this._haloMat.uniforms.uOp.value = this._haloMat.opacity;
        this._basinHaloMat.uniforms.uOp.value = this._basinHaloMat.opacity;
        this._closeK = kk; // the clump block below shrinks the freed ball on the same ramp
        this._spiral.visible = true; // static scatter under reduced-motion too
        if (k <= 0) {
          this._closing = false; this._beam.visible = false; this._spiral.visible = false;
          this._grip.visible = false; this._halo.visible = false; this._basinHalo.visible = false;
        }
        // _closeTear survives the 120 ms glass ramp — the rubble follows the torn
        // body for its published ~0.5 s track and clears on tornId, not on k.
      } else {
        // No ramp to ride: the basin/pull rings are scene-level children — they
        // die with the beam, never parked under the quiet latch.
        this._grip.visible = false;
        this._halo.visible = false;
        this._basinHalo.visible = false;
        if (this._beam.visible) {
          this._beam.visible = false;
          this._spiral.visible = false; // spiral now stays visible through closing — hide it on the rare non-ramp off
          this._closeK = 0;
        }
      }
    }

    // ── clump ────────────────────────────────────────────────────────────────
    // Hold: lumps ride the core's orbit slot. Launch: they keep riding the free ball
    // until the mirror stops tracking it.
    // Clump overlay rides the body's real spin when held (the tumble servo parks it
    // near 0.55 rad/s), falling back to the authored drift only while that publishes.
    let cx = null, cz = null, spinRate = 0.9;
    if (phase === 'holding' && mirror.corePos) {
      cx = mirror.corePos.x; cz = mirror.corePos.z;
      const w = finite(mirror.coreAngVel);
      // Signed: an external torque that flips the core's tumble should flip the
      // rubble overlay's orbit too, not leave it revolving against its own spin.
      spinRate = Math.min(3, 0.35 + Math.abs(w) * 0.85) * (w < 0 ? -1 : 1);
    } else if (mirror.launchedId != null && mirror.ballPos) {
      cx = mirror.ballPos.x; cz = mirror.ballPos.z;
      // The tumble tracks the flight — a ricochet-stalled ball barely spins; a
      // clean bowl tumbles at full rate (2.6 at authored launch speed).
      const bs = Math.hypot(finite(mirror.ballVx), finite(mirror.ballVz));
      // Signed chirality from the thrown body's own spin — the contract the
      // secondary lane keeps: a ricochet-reversed ball must not counter-rotate
      // its rubble. Magnitude still grades off flight speed (a stalled ball
      // barely tumbles); unsigned angVel (~0) keeps the positive launch dir.
      spinRate = 2.6 * Math.max(0.15, Math.min(1, bs / (GYRE_SNARE.launchSpeed || 520)))
        * (finite(mirror.ballAngVel) < 0 ? -1 : 1);
    }
    // The armed surge decays whether or not a clump draws this frame — a ball
    // that retires inside the ~0.7 s tail used to freeze the kick mid-value,
    // leaking a spent surge into the NEXT coil's veil/lumps before that
    // throw's own beat.
    this._launchKick *= Math.exp(-sdt * 4);

    // The swirl's chirality for lump fly-ins: meals arrive spiralling the same
    // way the rubble tumbles, so their rim entry tilts along the group spin.
    // Written only on the lanes that compute a SIGNED spinRate — on the
    // close/tear lanes spinRate is the unsigned default and stamping _swirlDir
    // here would flip the dead ball's tumble to +1 the very frame the whip
    // tries to ride it. _swirlMag keeps its speed for the same lane.
    if (cx != null) {
      this._swirlDir = spinRate < 0 ? -1 : 1;
      this._swirlMag = Math.abs(spinRate);
    }

    // The flying ball's grave is tracked off ballPos only — a newly held core must
    // never poison where the OLD ball died (previously cx could be the held core).
    // Same-id gate: on the tick a younger survivor promotes, launchedId re-seats
    // but ballPos/ballClumpRadius still carry the corpse — tracking without the
    // id check would stamp the survivor's radius onto the dead ball's ring.
    if (mirror.launchedId != null && mirror.ballPos && this._ballId === mirror.launchedId) {
      const lb = this._lastBall || (this._lastBall = { x: 0, z: 0, r: 0 });
      lb.x = mirror.ballPos.x; lb.z = mirror.ballPos.z;
      lb.r = Math.max(1, finite(mirror.ballClumpRadius, this._clumpRadius));
    }
    // Ball-death fires the moment the tracker drops it — even mid-hold, so a ball
    // dying while a new clump orbits still gets its grave burst at its own spot.
    // The gate is an id MISMATCH, not launchedId == null: _promoteNextBall re-seats
    // launchedId to a survivor the same tick the retire publishes ballGrave, so
    // the common two-ball grave (ball dies while its sibling still flies) must
    // still bloom. Adoption retirements (ballGrave === false) get no ring — the
    // shatter must not bloom under a live ball.
    if (this._ballId != null && this._ballId !== mirror.launchedId && this._lastBall) {
      if (mirror.ballGrave === true) {
        // r is frozen at the last tracked tick — correct, not a bug: the launch
        // freezes the clump ledger, so a flying ball can never outgrow its ring.
        this._fireBurst(this._lastBall.x, this._lastBall.z, Math.max(6, this._lastBall.r * 1.6), flashCalm);
      }
      this._lastBall = null;
    }
    // Non-primary graves: a second ball retired on a quiet TTL gets its own ring at
    // its own spot — the sim publishes {x,z,r,id} only on the retire tick. Dedupe on
    // state.tick when the host forwards one: the list persists across render frames
    // within a tick, so a 144 Hz panel would otherwise bloom the same grave 2-3 times
    // (each burst steals a slot). On hosts without a tick counter the dedupe falls
    // to the grave's own id — one bloom per death either way.
    if (Array.isArray(mirror.graves)) {
      const tick = state && Number.isFinite(state.tick) ? state.tick : null;
      if (tick != null && tick !== this._lastGraveTick) {
        this._lastGraveTick = tick;
        this._seenGraves = null; // a new publish tick — the dedupe refills
      }
      if (mirror.graves.length) {
        const seen = this._seenGraves || (this._seenGraves = new Set());
        for (let i = 0; i < mirror.graves.length; i++) {
          const g = mirror.graves[i];
          const key = g && g.id != null ? g.id
            : finite(g && g.x) + ':' + finite(g && g.z) + ':' + finite(g && g.r);
          if (seen.has(key)) continue;
          seen.add(key);
          this._fireBurst(finite(g && g.x), finite(g && g.z), Math.max(6, finite(g && g.r, 6) * 1.6), flashCalm);
        }
      } else this._seenGraves = null; // the publish flushed — nothing pending can re-bloom
    }

    // Victim-side gravity read: each body the cone is dragging this tick gets a
    // faint flat brighten — "increases gravity" lands on the rock, not just the
    // funnel motes. Sim caps the ledger at the pool size.
    const spots = Array.isArray(mirror.basinSpots) ? mirror.basinSpots : null;
    // The hottest glow is reserved for the strongest ABSORBABLE — a courtesy-tugged
    // pickup topping the k-sort would otherwise fake "about to be grabbed".
    const hotIdx = spots ? spots.findIndex((s) => s && s.abs) : -1;
    for (let i = 0; i < this._basinGlows.length; i++) {
      const g = this._basinGlows[i];
      const s = spots && i < spots.length ? spots[i] : null;
      if (!this.toLocal) { g.visible = false; continue; }
      const su = g.material.uniforms; // shader mirrors — uOp rides every opacity write below
      if (!s) {
        // A polite/strained close still fades the victim glows with every
        // sibling: the publish went empty on _drop, so the last live k + parked
        // mesh position ride the kk ramp — blinking out frame-one of a 250 ms
        // collapse was the only lane that popped instead of easing.
        if (this._closing && g.userData.spotK != null) {
          const kk = this._closeK || 0;
          g.material.opacity = (0.06 + 0.14 * g.userData.spotK) * flashCalm * kk * this._wakeEase * (this._fuseDim || 1);
          su.uOp.value = g.material.opacity;
          g.visible = kk > 0.02;
          continue;
        }
        // A spot that expires from the ledger mid-collapse rides the same
        // spotFade its still-published siblings get — blinking out a frame
        // early pops under the winding cone.
        if (phase === 'launching' && g.userData.spotK != null) {
          const fade0 = 1 - clamp01(finite(mirror.launchWindup01));
          g.material.opacity = (0.06 + 0.14 * g.userData.spotK) * flashCalm * this._wakeEase * (this._fuseDim || 1) * fade0;
          su.uOp.value = g.material.opacity;
          g.visible = fade0 > 0.02;
          continue;
        }
        g.visible = false; g.userData.spotK = null; continue;
      }
      g.userData.spotK = finite(s.k, 0.5);
      const lp = this.toLocal(finite(s.x), finite(s.z), this._spotPt);
      g.position.set(lp.x, 0.35, lp.z);
      // Aim the streak's wedge at the maw by rotating the MESH: the wedge is
      // fixed along local +x, and rotation about the marker's own center moves
      // nothing — the body anchor stays authoritative. R_y(θ) maps local +x to
      // world (cosθ, −sinθ), so θ = atan2(−az, ax).
      const aimL = this.toLocal(finite(mirror.maw && mirror.maw.x), finite(mirror.maw && mirror.maw.z), this._spotAimPt);
      const ax = aimL.x - lp.x, az = aimL.z - lp.z;
      const al = Math.hypot(ax, az) || 1;
      g.rotation.y = Math.atan2(-az / al, ax / al);
      g.scale.setScalar(Math.max(1.5, finite(s.r, 3) * 2.6)
        * (1 + 0.08 * Math.sin(this.time * 4 + i * 1.7) * calm));
      // Opacity rides the pull strength the sim published (k = lane accel share):
      // a body at the basin's heart burns brighter than one fading at the lip —
      // and warms toward rim-hot in hue, so 'about to be grabbed' reads at a glance.
      // wakeEase gates them too: the sim's pull is live on frame one but the glass
      // takes ~150 ms to project — glows must not outrun the drawn rim. Through
      // the coil they collapse on the windup like the rings — the victims are
      // still free bodies at their last-dragged spots (rt.basinSpots rides LAUNCH),
      // so the residue dies with the throw instead of popping at the flip.
      const spotFade = phase === 'launching' ? 1 - clamp01(finite(mirror.launchWindup01)) : 1;
      g.material.opacity = (0.06 + 0.14 * finite(s.k, 0.5)) * flashCalm * this._wakeEase * (this._fuseDim || 1) * spotFade;
      su.uOp.value = g.material.opacity;
      // Courtesy-tugged loot (abs:false) stays in the cool maw channel — an
      // uneatable pickup dragged into the basin must not warm toward rim-hot
      // like an edible about to be grabbed (the glow lane's TOWING vs IN NET).
      if (s.abs === false) {
        // heavy: a body the net can never eat reads refusal on the rock itself —
        // amber-lean, not the pale tow tint it shares with retrievable loot.
        // refuse: heavy (won't ever fit) or hostile (a projectile being bent
        // into the maw — the beam's only defensive payoff) reads warn-lean on
        // the body; a plain towed pickup keeps the cool maw channel.
        const refuse = s.heavy === true || s.hostile === true;
        su.uCol.value.copy(this._colGlass).lerp(
          refuse ? this._colWarn : this._colMaw,
          Math.min(1, finite(s.k, 0.5) * (refuse ? 0.55 : 0.8)));
      } else {
        su.uCol.value.copy(this._colGlass).lerp(this._colHot, Math.min(1, finite(s.k, 0.5) * 1.3));
      }
      // The strongest ABSORBABLE puller burns hottest — the rock about to cross
      // snagRadius. A courtesy-tugged pickup/mine/projectile can top the k sort
      // but can never be caught; upgrading it would promise a grab that can't
      // happen (plain k-lerp for everyone when nothing edible is inside).
      if (i === hotIdx) {
        su.uCol.value.lerp(this._colHot, 0.4);
        g.material.opacity = Math.min(0.3, g.material.opacity * 1.6);
        su.uOp.value = g.material.opacity;
      }
      // Below ~2% the burst-collapse is invisible — same gate the basin halo uses,
      // or the burst ticks draw up to 8 zero-alpha spots a frame.
      g.visible = spotFade > 0.02;
    }

    if (cx == null) {
      // Sparks keep burning through the close the same way they did in the beam —
      // a glint caught mid-fade by a drop/tear finishes instead of freezing on
      // the riding rubble (its world-pinned seat still holds via a0/spin0).
      this._decayGlints(sdt, flashCalm);
      // A thrown ball's rubble shrinks INTO its grave over ~0.25 s (the k² language of
      // the close-ramp) instead of teleporting out under the blooming ring.
      // Adoption retirements (ballGrave === false: the body went to another lane
      // still live) skip the scatter like the ring — flinging rubble under a
      // still-flying ball reads as a mid-air burst for a body that never died.
      if (this._ballId != null && !this._closing && this._deathT <= 0) {
        if (mirror.ballGrave !== false) this._deathT = 0.25;
        else this._adoptT = 0.15; // adoption: a quick de-rez, not a death scatter
      }
      if (this._deathT > 0) {
        this._deathT -= sdt;
        const k = Math.max(0, this._deathT / 0.25);
        // Rubble scatters on the grave, not a shrinking ball — the lumps fling
        // along their seat dirs while the group fades via the lumps' own shrink.
        this._scatterLumps(1 - k);
        // The ball's glass deflates WITH its rubble — every sibling lane decays
        // its alphas on the grave (secondary exp(-12), tear-close exp(-6));
        // a full-opacity veil popping off with _clump.visible was the one lane
        // that held its last-live brightness to the final frame.
        this._veilMat.opacity *= Math.exp(-sdt * 6);
        this._veil.visible = this._veilMat.opacity > 0.004;
        this._clump.visible = this._deathT > 0;
        if (this._deathT <= 0) this._clearLumps();
      } else if (this._adoptT > 0) {
        // Adopted away: the body still flies for its new owner, so the rubble
        // can't scatter like a death — a ~0.15 s in-place shrink de-rezzes it.
        this._adoptT -= sdt;
        this._clump.scale.multiplyScalar(Math.exp(-sdt * 8));
        this._clump.visible = this._adoptT > 0;
        if (this._adoptT <= 0) { this._clearLumps(); this._clump.scale.setScalar(1); }
      } else if (this._closeTear || mirror.tornId != null || this._tearFade != null) {
        if (mirror.tornId != null) {
          // Tear follow: the freed core whips off on its parting snap and the rubble
          // RIDES it — the sim publishes the body's live pos for ~0.5 s (tornPos).
          // The lash visibly LOSES the ball instead of the rubble de-rezzing while
          // the grown body plainly still flies. Shrinks gently as it leaves.
          const p = this.toLocal(finite(mirror.tornPos.x), finite(mirror.tornPos.z), this._pt);
          this._clump.position.set(p.x, 0.6, p.z);
          // Latch the track's exit language while the follow rides — tornGentle
          // survives into the fade the way _tearFade's own seconds do.
          this._tearGentle = mirror.tornGentle === true;
          // Signed magnitude + chirality frozen at the whip — _swirlMag/_swirlDir
          // are written only on the live lanes, so the rubble keeps the dead
          // ball's own tumble instead of the unsigned default (+0.9 flips a -1
          // ball mid-whip).
          this._clumpSpin += sdt * this._swirlMag * this._swirlDir;
          this._clump.rotation.y = -this._clumpSpin;
          this._clump.scale.multiplyScalar(Math.exp(-sdt * 1.5));
          this._veilMat.opacity *= Math.exp(-sdt * 4);
          this._veil.visible = this._veilMat.opacity > 0.004;
          this._clump.visible = true;
        } else if (this._tearFade == null) {
          // Track just ended: ease the rubble out on the k² language of every
          // other close (~0.2 s) instead of de-rezzing in one frame mid-flight.
          this._tearFade = 0.2;
        } else {
          this._tearFade -= sdt;
          const k = Math.max(0, this._tearFade / 0.2);
          if (this._tearGentle) {
            // A core_adopted follow tracks a still-alive reclaimed body — the
            // rubble de-rezzes in place (the _adoptT language) instead of
            // flinging outward under a body that never died.
            this._clump.scale.multiplyScalar(Math.exp(-sdt * 8));
          } else {
            this._scatterLumps(1 - k); // same scatter language as the grave deflate
          }
          this._veilMat.opacity *= Math.exp(-sdt * 6);
          this._veil.visible = this._veilMat.opacity > 0.004;
          this._clump.visible = this._tearFade > 0;
          if (this._tearFade <= 0) {
            this._closeTear = false; this._tearFade = null; this._tearGentle = false;
            this._clump.visible = false; this._clearLumps();
          }
        }
      } else if (this._closing && this._clump.visible && this._closeK > 0) {
        this._clump.scale.setScalar(Math.max(0.001, this._closeK));
      } else {
        this._clump.visible = false;
      }
      this._lastBall = null;
      // While the close ramp runs it owns the rings' alphas — an instant hide
      // here would pop them out mid-collapse while every sibling fades on kk.
      if (!this._closing) {
        this._grip.visible = false;
        this._halo.visible = false;
        this._basinHalo.visible = false;
      }
      // The tear/release follow owns the lump pool while it rides tornPos and
      // through its _tearFade scatter — clearing under it left the whip bare.
      if (phase === 'off' && this._ballId == null && !this._closing
        && this._deathT <= 0 && this._adoptT <= 0 && !this._closeTear
        && mirror.tornId == null && this._tearFade == null) this._clearLumps();
    } else {
      this._deathT = 0; this._adoptT = 0;
      this._closeTear = false; // a re-beam mid-tear-follow hands the clump group to the new core
      this._tearFade = null;
      this._tearGentle = false;
      const p = this.toLocal(cx, cz, this._pt);
      this._clump.visible = true;
      // Loose zero-G also drifts UP: a slow ±0.3 wu bob seeded on the clump's orbit
      // phase breaks the rigid-hover look — lumps bob internally already; the ball
      // itself was the only rigid body in the composition. calm-gated like the bob.
      // HOLD-only: a thrown bowling ball flies the streak/rumble/frozen-heading
      // language — a gentle vertical bob through its ballistic arc reads wrong.
      this._clump.position.set(
        p.x, 0.6 + (phase === 'holding' ? Math.sin(this.time * 0.7 + finite(mirror.orbitSeed)) * 0.3 * calm : 0), p.z);
      // Feed squash-pop: each absorb compresses the clump ~12% then SPRINGS back —
      // sin(π·kick) peaks mid-decay so the tail rebounds ~+4% oversize before
      // settling: a snap, not a monotone squash. (Also clears cancelled ramp shrink.)
      this._clump.scale.setScalar(
        1 - 0.12 * this._clumpKick + 0.10 * Math.sin(this._clumpKick * Math.PI));
      // Coil wind: the payload visibly compresses through the ~100 ms draw — a
      // drawn spring, not a passive ball waiting for the burst. DIRECTIONAL in
      // the world launch frame: squash ALONG launchDir, bulge perpendicular —
      // applied per-lump in the placement pass (the group keeps tumbling
      // untouched; rotating the group onto the throw line left the squash axis
      // at clumpSpin+α — arbitrary tumble phase — plus a ≤180° position snap
      // at coil start/end). The y bulge stays on the group scale.
      const wind = clamp01(finite(mirror.launchWindup01));
      if (wind > 0) this._clump.scale.y *= (1 + 0.05 * wind);
      this._clumpSpin += sdt * spinRate;
      this._clump.rotation.y = -this._clumpSpin;
      // launchDir in the clump's LOCAL frame — the group renders R_y(−spin), so
      // world→local is R_y(+spin). The placement loop squashes each lump's
      // offset along this axis: the cinch pins to the throw line in world
      // space under any tumble phase.
      this._coilLd = null;
      if (wind > 0 && mirror.launchDir) {
        const dxw = finite(mirror.launchDir.x), dzw = finite(mirror.launchDir.z);
        const dl = Math.hypot(dxw, dzw) || 1;
        const cs = Math.cos(this._clumpSpin), sn = Math.sin(this._clumpSpin);
        this._coilLd = { x: (dxw / dl) * cs + (dzw / dl) * sn, z: -(dxw / dl) * sn + (dzw / dl) * cs };
      }
      // Stash the pre-merge radius: lumps added below this write want the
      // touch distance the SIM measured at removal, not the grown radius.
      this._preMergeR = this._clumpRadius;
      this._clumpRadius = finite(mirror.clumpRadius, this._clumpRadius);
      this._writePayloadLight(p.x, p.z, this._clumpRadius, flashCalm, mirror.nose, cx, cz);
      // Retention straps sit close to the bound, leaving the actual rubble's
      // contour and shading visible instead of claiming a second, larger body.
      const veilR = Math.max(2.5, this._clumpRadius * 1.04);
      this._veil.scale.setScalar(veilR);
      // Saturated payload: at cap the suck halo deliberately fades out, so the ball
      // itself carries the FULL read — the veil hot-pulses and the rubble's emissive
      // climbs, landing the cap on the thing the player is watching, not just the pill.
      // Same tense gate as massFrac — the payload is still at cap through the
      // coil, so the ball's FULL pulse must not drop for the windup either.
      const fullGlow = tense && finite(mirror.clumpMass) >= Math.max(1, finite(mirror.maxClumpMass, 1))
        ? 0.05 + 0.02 * Math.sin(this.time * 3.4) * calm : 0;
      // The thrown ball reads ARMED, not just a rock + ribbon: an ~0.7 s surge
      // off the thrownBeat latch brightens the veil and warms it toward rim-hot
      // (strain/clumpKick/fullGlow are all dead channels once it's flying).
      // The hold-gated massFrac term keeps the veil densifying past the 60 wu
      // radius cap — a half-fed moon reads heavier than a fresh snag on the
      // payload itself, not just the pill (0 off HOLD: flying balls ride armed).
      const armed = Math.min(1, this._launchKick);
      // The armed surge is hold-gated like lumpArmed's sibling channel below:
      // a re-snag mid-flight must not dress the fresh core's veil in the old
      // ball's launch-armed flash for the residual ~0.7 s.
      const veilArmed = phase === 'holding' ? 0 : armed;
      // _fuseDim like every sibling alpha lane — the ball's own glass sags with
      // the dying-cap veil window too (was the one continuous lane that skipped it).
      this._veilMat.opacity = (0.085 + clamp01(finite(mirror.strain01)) * 0.05 + this._clumpKick * 0.05 + fullGlow + veilArmed * 0.1 + massFrac * 0.04) * flashCalm * (this._fuseDim || 1);
      // Warn reaches the veil too — the ball is the object the player is actually
      // watching when strain climbs; cone/maw/disc already warm (strain * 0.6).
      this._veilMat.color.copy(this._colGlass).lerp(this._colWarn, clamp01(finite(mirror.strain01)) * 0.4)
        .lerp(this._colHot, veilArmed * 0.6);
      this._veil.visible = this._veilMat.opacity > 0.004;
      // Strain tremble: under load the held rubble visibly quivers — the core mesh
      // stays physics-true while its swarm shakes, which is exactly "about to slip".
      const tremble = (phase === 'holding' ? clamp01(finite(mirror.strain01)) : 0) * calm;
      if (tremble > 0) {
        this._clump.position.x += (Math.sin(this.time * 47) * 0.7 + Math.sin(this.time * 31 + 1.7) * 0.3) * tremble * 1.4;
        this._clump.position.z += Math.cos(this.time * 41 + 0.6) * tremble * 1.1;
      }
      // Expiry telegraph on the payload itself: inside ballTtlWarnS the flying
      // ball's rubble + veil shimmer loose — the katamari tells its own grave,
      // not just its fading ribbon and the HUD countdown.
      if (mirror.launchedId != null && phase !== 'holding') {
        const warnK = clamp01(1 - finite(mirror.ballTtlLeftS, 99) / Math.max(0.5, GYRE_SNARE.ballTtlWarnS));
        if (warnK > 0) {
          const shimmer = 0.5 + 0.5 * Math.sin(this.time * 26);
          this._veilMat.opacity += warnK * shimmer * 0.06 * flashCalm;
          this._clump.position.x += Math.sin(this.time * 43) * warnK * 0.35 * calm;
          this._clump.position.z += Math.cos(this.time * 37 + 1.2) * warnK * 0.35 * calm;
        }
      }

      // Grip-spoke: while the clump is held, draw the faint tether maw→clump so the
      // orbiting mass visibly rides a held point; strain visibly tightens the line.
      // The ~100 ms coil keeps the spoke drawn — the slingshot's most taut beat was
      // stretching a bare ball. The line thins + brightens as the wind-up peaks and
      // cuts at thrownBeat (the burst's first tick), not when the phase flag drops.
      const winding = phase === 'launching' && finite(mirror.launchBurst01) === 0;
      if ((phase === 'holding' || winding) && mirror.coreId != null) {
        const windGrip = winding ? clamp01(finite(mirror.launchWindup01)) : 0;
        const gL = this.toLocal(cx, cz, this._ballPt);
        const mL2 = this.toLocal(finite(mirror.maw && mirror.maw.x), finite(mirror.maw && mirror.maw.z), this._mawPt);
        if (winding && mirror.launchDir && mirror.nose) {
          // The glass pins to the FROZEN launchDir frame through the coil — anchor
          // the spoke's root on the drawn maw (nose + launchDir·len, len chasing
          // the ball's tail like the beam) or a mid-coil yaw detaches the line's
          // root from the mouth by tens of wu.
          const nL2 = this.toLocal(finite(mirror.nose.x), finite(mirror.nose.z), this._spokeN || (this._spokeN = { x: 0, z: 0 }));
          const dl = Math.hypot(finite(mirror.launchDir.x, 1), finite(mirror.launchDir.z, 0)) || 1;
          const dux = finite(mirror.launchDir.x, 1) / dl, duz = finite(mirror.launchDir.z, 0) / dl;
          const axial = (gL.x - nL2.x) * dux + (gL.z - nL2.z) * duz;
          const drawLen = Math.max(1, Math.hypot(mL2.x - nL2.x, mL2.z - nL2.z), axial);
          mL2.x = nL2.x + dux * drawLen;
          mL2.z = nL2.z + duz * drawLen;
        }
        const gx = gL.x - mL2.x, gz = gL.z - mL2.z;
        const gd = Math.hypot(gx, gz) || 1;
        const strain = clamp01(finite(mirror.strain01));
        const r = Math.max(2, finite(mirror.clumpRadius, 6));
        const tension = clamp01(0.4 * strain + 0.3 * massFrac + 0.3 * gd / (r + 12));
        const ux = gx || gz ? gx / gd : 1, uz = gz / gd;
        const jaw = this._jaw;
        jaw.life = mirror.corePos?.occupantGeneration;
        jaw.id = mirror.coreId; jaw.x = cx; jaw.z = cz; jaw.r = r;
        jaw.ux = ux; jaw.uz = uz;
        const geo = this._grip.geometry;
        geo.begin();
        for (let side = -1; side <= 1; side += 2) {
          const px = gL.x - uz * side * (r + 1), pz = gL.z + ux * side * (r + 1);
          const arm = Math.min(9, r * 0.52);
          geo.line(px-ux*arm,pz-uz*arm,px+ux*arm,pz+uz*arm,1+tension,0.8,1);
          let x = mL2.x, z = mL2.z;
          const steps = reducedMotion ? 3 : 6;
          const bow = side * Math.min(18, gd * (side > 0 ? 0.34 : 0.2)) * (1 - tension * 0.65);
          for (let i = 1; i <= steps; i++) {
            const f = i / steps, bend = 4 * f * (1-f) * bow;
            const X = mL2.x + (px-mL2.x)*f - uz*bend, Z = mL2.z + (pz-mL2.z)*f + ux*bend;
            geo.line(x,z,X,Z,0.52 + tension * 0.42,(i-1)/steps,f);
            x = X; z = Z;
          }
        }
        this._grip.position.y = 0.6;
        // Blooms in on the hold edge (~0.2 s) — a snag before ~150 ms was landing
        // the ~0.34-alpha spoke in a single frame while every sibling ramps in.
        this._gripMat.uniforms.uOp.value = (0.14 + strain * 0.3 + this._discKick * 0.2 + windGrip * 0.4) * flashCalm * (this._fuseDim || 1) * Math.min(1, (this._holdT || 0) / 0.2);
        // The wave flows maw->clump at the suck lanes' chirality (uv.x rises the
        // same way) and seizes under reduced-motion like every sibling lane.
        this._gripMat.uniforms.uTime.value = this.time;
        this._gripMat.uniforms.uFlow.value = 0.6 * (this._swirlDir || 1) * calm;
        this._grip.visible = geo.finish();
      } else if (!this._closing && this._grip.visible) {
        this._grip.visible = false;
      }

      // Gravity halo while held: the suck radius drawn faintly around the ball so
      // "within a radius of the held mass" is legible space, not just pull behavior.
      // It dims out as the clump saturates — at cap the suck lane is disabled and the
      // ring would advertise a dead well.
      const capFade = Math.max(0, 1 - finite(mirror.clumpMass) / Math.max(1, finite(mirror.maxClumpMass, 1)));
      const suckFade = phase === 'launching' ? 1 - wind : 1;
      if ((phase === 'holding' && capFade > 0.03)
        || (phase === 'launching' && capFade > 0.03 && suckFade > 0.02)) {
        // The drawn reach IS the sim's annulus — pub.suckRadius carries the
        // floor-banded, basin-capped formula so a data tuning edit can't desync
        // the ring from the pull it advertises (clumpRadius floor covers the
        // first-publish tick before the mirror fills). Through the coil the
        // ring rides the payload and dies on the windup like the basin ring —
        // the well collapsing into the throw, not a pop at the flip.
        const suckR = finite(mirror.suckRadius, 0) || this._clumpRadius;
        this._halo.position.set(p.x, 0.42, p.z);
        this._halo.scale.setScalar(suckR * (1 + 0.035 * Math.sin(this.time * 1.7) * calm));
        // Same ~0.2 s hold-edge bloom as the spoke — the ~50-129 wu annulus was
        // the only element that teleported onto a fresh snag at full alpha.
        this._haloMat.opacity = (0.1 + this._discKick * 0.12) * flashCalm * (this._fuseDim || 1) * Math.min(1, capFade * 1.6) * suckFade * Math.min(1, (this._holdT || 0) / 0.2);
        // Mirror + clock + chirality beside the legacy alpha — same mirror rule
        // as the basin ring above.
        this._haloMat.uniforms.uOp.value = this._haloMat.opacity;
        this._haloMat.uniforms.uTime.value = this.time;
        this._haloMat.uniforms.uFlow.value = 0.55 * (this._swirlDir || 1) * calm;
        this._halo.visible = true;
      } else if (!this._closing && this._halo.visible) {
        this._halo.visible = false;
      }

      // The shared lump materials glow hotter at cap — same saturated-payload tell
      // as the veil pulse above, carried by every merged chunk. Below FULL the
      // floor still grades by mass: a 60 wu ball at 600 t and a capped moon were
      // emissive-identical, so "it's still eating" read only on the pill.
      const lumpGlow = fullGlow > 0 ? 0.4 + 0.12 * Math.sin(this.time * 3.4) * calm : 0.22 + 0.15 * massFrac * massFrac;
      // The ARMED read reaches the rubble too — the thrown ball's contents
      // flash with its shell for the same ~0.7 s launchKick window (lumpGlow
      // is hold-gated, so without this floor a flying katamari's chunks sat at
      // the cold baseline while the veil surged rim-hot around them). HOLD
      // suppresses it: the shared pool also dresses a freshly re-snagged new
      // core's lumps — the armed read belongs to the flying payload, not the
      // new catch (the secondary overlay rides the same pool and accepts the
      // residual: under a fresh hold its armed flash yields to the new core).
      const lumpArmed = phase === 'holding' ? 0 : armed * 0.4;
      for (const k in this._lumpMats) this._lumpMats[k].emissiveIntensity = Math.max(lumpGlow, lumpArmed);
      const members = mirror.members;
      const want = Array.isArray(members) ? Math.min(members.length, MAX_LUMPS) : 0;
      let have = 0;
      for (const l of this._lumps) if (l.used) have++;
      for (let i = have; i < want; i++) this._addLump(members[i], i);
      // If the sim restarted the ledger (new core), rebuild.
      // A ledger restart re-forms staggered (~12 ms/lump, swell from 0.55) — the
      // ball visibly re-forms rather than every member teleporting to full scale
      // in one frame. Correct seats + no rim fly-in (still `instant`).
      if (want < have) { this._clearLumps(); for (let i = 0; i < want; i++) this._addLump(members[i], i, true, i); }
      // Grow-in: a fresh lump swells 0.45→1× over ~150 ms — katamari stick lands visibly.
      for (const l of this._lumps) {
        if (!l.used) continue;
        const g = Math.min(1, Math.max(0, (this.time - l.spawnT) / 0.15));
        // Hit-side squash: the gulp kick compresses lumps near the impact azimuth
        // (~20%) while the far side holds — the ball dents where it was struck
        // instead of shrinking uniformly.
        let sq = 1;
        if (this._moteKick > 0.01 && l.basePos) {
          const laS = Math.atan2(l.basePos.z, l.basePos.x);
          sq = 1 - 0.2 * this._moteKick * Math.max(0, Math.cos(laS - (this._gulpLocalA || 0)));
        }
        l.mesh.scale.setScalar(l.baseScale * ((l.spawnScale || 0.45) + (1 - (l.spawnScale || 0.45)) * g) * sq);
        // Zero-G rubble: a quiet per-lump bob (±15% of its own size, plus a hair of
        // lateral sway) keeps each chunk reading as debris in loose formation rather
        // than part of a rigid wheel. Frozen under reduced-motion like the spiral.
        if (l.basePos) {
          const bob = Math.sin(this.time * l.bobRate + l.bobPhase) * l.baseScale * 0.15 * calm;
          const sway = Math.sin(this.time * l.bobRate * 0.63 + l.bobPhase * 2.1) * l.baseScale * 0.06 * calm;
          // Entry path: rim → seat over ~0.3 s (ease-out), fading the bob in as it lands.
          const ft = Math.min(1, Math.max(0, (this.time - l.spawnT) / 0.3));
          const fe = 1 - (1 - ft) * (1 - ft);
          l.mesh.position.set(
            l.basePos.x + (l.fromX - l.basePos.x) * (1 - fe) + sway * fe,
            l.basePos.y + bob * fe,
            l.basePos.z + (l.fromZ - l.basePos.z) * (1 - fe) - sway * 0.7 * fe,
          );
          // Absorb shiver: while the gulp kick is hot the whole ball jolts — each lump
          // rides outward along its own seat dir, weighted by angular proximity to the
          // side the meal hit. The katamari reacts where it was struck, not just grows.
          if (this._moteKick > 0.01) {
            const la = Math.atan2(l.basePos.z, l.basePos.x);
            const prox = 0.35 + 0.65 * Math.max(0, Math.cos(la - (this._gulpLocalA || 0)));
            const sh = this._moteKick * prox * l.baseScale * 0.35 * calm;
            l.mesh.position.x += Math.cos(la) * sh;
            l.mesh.position.z += Math.sin(la) * sh;
          }
          // Coil cinch: squash the rubble ALONG the throw line — the offset
          // component parallel to the local launch dir compresses while the
          // perpendicular bulges. Per-lump (not a group scale+rotation) so the
          // squash axis stays pinned to launchDir in world space at any tumble.
          if (this._coilLd) {
            const kP = 1 - 0.10 * wind; const kN = 1 + 0.07 * wind;
            const tp = l.mesh.position.x * this._coilLd.x + l.mesh.position.z * this._coilLd.z;
            l.mesh.position.x = this._coilLd.x * tp * kP + (l.mesh.position.x - this._coilLd.x * tp) * kN;
            l.mesh.position.z = this._coilLd.z * tp * kP + (l.mesh.position.z - this._coilLd.z * tp) * kN;
          }
        }
        // And it tumbles: a quiet per-lump yaw/roll drift (staggered at spawn) sells
        // levitating debris on large clumps where each lump is individually readable.
        l.mesh.rotation.y += sdt * l.tumbleRate * calm;
        l.mesh.rotation.x += sdt * l.tumbleRate * 0.6 * calm * Math.sin(l.tumblePhase);
      }
    }
    this._ballId = mirror.launchedId;

    // Secondary katamari overlay: the soonest-dying secondary ball wears a light
    // version of the rubble language — a veil + ≤6 lumps off the serialized
    // member slice the sim publishes on pub.balls[].members. Rebuilt only when
    // the tracked ball or its ledger size changes; rides the live branch AND the
    // "nothing held, secondaries still flying" branch alike.
    {
      const sb = mirror.balls && mirror.balls.length ? mirror.balls[0] : null;
      if (sb) this._secGraveT = null; // a fresh ball takes the slot — cancel the grave
      const sbm = sb && Array.isArray(sb.members) ? sb.members : null;
      if (sb && Number.isFinite(sb.x) && this.toLocal) {
        const lp = this.toLocal(sb.x, sb.z, this._ballPt);
        // No y-bob here — the overlay only ever dresses THROWN balls, and the
        // primary clump's own rule is "no hover drift on a ballistic arc" (the
        // HOLD-gated bob above). A secondary rides its ballistic path flat.
        this._secGroup.position.set(lp.x, 0.6, lp.z);
        const ballR = Math.max(2.5, finite(sb.r, 8));
        if (!this.payloadLight.active) this._writePayloadLight(lp.x, lp.z, ballR, flashCalm);
        this._secR = ballR; // grave scatter flings off this radius
        this._secVeil.scale.setScalar(ballR * 1.04);
        // Mass-graded like its siblings — a capped secondary katamari flies with
        // more than a pebble's whisper veil. And it telegraphs its quiet grave:
        // the same 0.55→1 sag the rumble envelope + HUD ·Ns keep inside
        // ballTtlWarnS — the drawn veil was the one lane that stayed flat.
        const secTtlWarn = clamp01(finite(sb.ttlS, 99) / Math.max(0.5, GYRE_SNARE.ballTtlWarnS));
        // The quiet-grave telegraph gets the warn hue too — alpha sag alone
        // was the only warn channel with no chromatic read; the rim shell
        // copies this color each frame so the tint rides for free.
        this._secVeilMat.color.copy(this._colGlass).lerp(this._colWarn, 0.5 * (1 - secTtlWarn));
        // Same enter-ramp contract as every sibling: a fresh overlay's veil
        // eases in over ~150 ms instead of appearing at full opacity on attach
        // (the lumps get a matching per-lump swell in the bob loop below).
        this._secVeilIn = Math.min(1, (this._secVeilIn || 0) + sdt * 6.7);
        const veilSw = clamp01(this._secVeilIn);
        this._secVeilMat.opacity = (0.05 + 0.04 * Math.min(1, finite(sb.mass) / GYRE_SNARE.maxClumpMass)) * (0.55 + 0.45 * secTtlWarn) * flashCalm
          * (veilSw * veilSw * (3 - 2 * veilSw));
        // Rebuild key is (id, member-count): launch-meta members are FROZEN at
        // throw, so sbm.length only moves on a re-adopt — a live-members refactor
        // would silently never re-lay-out the lumps if this stayed id-only.
        if (this._secId !== sb.id || this._secN !== (sbm ? sbm.length : 0)) {
          this._secId = sb.id;
          this._secN = sbm ? sbm.length : 0;
          this._secVeilIn = 0; // re-lay-out re-enters the veil + lumps ramped
          for (let i = 0; i < this._secLumps.length; i++) this._secLumps[i].visible = false;
          // Radius-graded: a capped 60 wu secondary still reads as a katamari
          // (~11 lumps) instead of the sparse 6 a pebble needs — bounded at 12.
          const n = Math.min(this._secN, Math.min(12, 4 + Math.floor(this._secR / 8)));
          for (let i = 0; i < n; i++) {
            const member = sbm[i];
            let lm = this._secLumps[i];
            // The same identity hash the primary pool seeds on — a displaced
            // primary or a promoted secondary keeps its rubble's silhouette
            // across the lane hand-off. The slot is pooled by index across
            // balls, so re-jitter when this slot's member actually changed.
            const lSeed = this._lumpSeed(member);
            if (!lm) {
              lm = new THREE.Mesh(this._lumpGeometry(member, lSeed));
              lm.userData.lumpSeed = lSeed;
              this._secLumps.push(lm);
              this._secGroup.add(lm);
            } else if (lm.userData.lumpSeed !== lSeed) {
              lm.geometry.dispose();
              lm.geometry = this._lumpGeometry(member, lSeed);
              lm.userData.lumpSeed = lSeed;
            }
            lm.material = this._lumpMaterial(member);
            // Same compaction language as the primary lumps — chunks scale with
            // the ball so a capped secondary still carpets its own shell.
            const r = Math.max(0.35, finite(member.radius, 2) * 0.62)
              * Math.min(3, Math.max(1, ballR / 14));
            lm.userData.baseR = r;
            // Staggered re-form like the primary's rebuild wave — a fresh
            // overlay's rubble swells in ~12 ms/lump instead of teleporting on.
            lm.userData.spawnT = this.time + i * 0.012;
            lm.scale.setScalar(r * 0.55);
            const spread = Math.max(0, ballR - r * 0.45);
            // Same world->local convention the primary lumps use — the overlay
            // group renders rotation.y, so member.nx/nz land a rotation off raw.
            const sA = this._secGroup.rotation.y || 0;
            const sC = Math.cos(sA), sS = Math.sin(sA);
            const mnx = finite(member.nx, 0) * sC - finite(member.nz, 0) * sS;
            const mnz = finite(member.nx, 0) * sS + finite(member.nz, 0) * sC;
            lm.position.set(
              mnx * spread,
              ballR * 0.24 + ((i * 0.61803398875) % 1) * r * 0.4,
              mnz * spread);
            // Levitating bob like the primary's lumps — seat + amplitude pinned at
            // build time so the sway never drifts the rubble apart over a flight.
            lm.userData.baseY = lm.position.y;
            lm.userData.bobAmp = r * 0.15;
            lm.visible = true;
          }
        }
        // The whole group tumbles like the primary's rubble — levitating debris,
        // not a rigid wheel — and each lump drifts on its own index-seeded axes
        // so the rubble doesn't rotate as one body (frozen under reduced-motion).
        // The group's tumble grades by THIS ball's speed like the primary's — a
        // ricochet-stalled secondary barely spins; a clean bowl keeps pace.
        const sbv = Math.hypot(finite(sb.vx), finite(sb.vz));
        // Tumble chirality rides the ball's real spin sign — a ricochet that
        // reversed its angular velocity must not leave the overlay rubble
        // counter-rotating its owner (pub.balls[] now carries signed angVel).
        const sSign = finite(sb.angVel) < 0 ? -1 : 1;
        this._secGroup.rotation.y += sdt * 2.6 * Math.max(0.15, Math.min(1, sbv / (GYRE_SNARE.launchSpeed || 520))) * calm * sSign;
        for (let i = 0; i < this._secLumps.length; i++) {
          if (!this._secLumps[i].visible) continue;
          const lm = this._secLumps[i];
          lm.rotation.y += sdt * (0.35 + i * 0.17) * calm * sSign;
          lm.rotation.x += sdt * (0.21 + i * 0.11) * calm * sSign; // same chirality contract — a reversed ball doesn't counter-rotate its own rubble
          if (lm.userData.baseY !== undefined) {
            // Per-lump bob rate like the primary's (golden-ratio spread) — the
            // overlay rubble shouldn't bob in lockstep on a 6-lump read either.
            lm.position.y = lm.userData.baseY
              + Math.sin(this.time * (1.9 + ((i * 0.61803398875) % 1) * 0.8) + i * 1.7)
                * (lm.userData.bobAmp || 0) * calm;
          }
          // The primary pool's ~150 ms swell applies here too — spawnT was set
          // staggered at relayout so a fresh overlay's rubble blooms on.
          const sw = clamp01((this.time - (lm.userData.spawnT || 0)) / 0.15);
          lm.scale.setScalar((lm.userData.baseR || 1) * (0.55 + 0.45 * (sw * sw * (3 - 2 * sw))));
        }
        this._secGroup.visible = true;
      } else if (this._secGroup.visible && this._secGraveT == null) {
        // Same grave language as the primary clump: a brief scatter before the
        // de-rez — a second katamari shouldn't vanish the frame its ring blooms.
        // But ONLY on a real death — a ball adopted alive out of the lane (mark
        // stripped → sb null) is the secondary's ballGrave === false case: it
        // must leave quietly like the primary's adoption path, not fake a
        // shatter under a body that still lives for its new owner. The graves
        // ledger now carries each dead ball's id; a displaced PRIMARY's death
        // reports on ballGrave instead (its lane never pushes a graves entry).
        const died = this._secId != null && (
          (Array.isArray(mirror.graves) && mirror.graves.some((g) => g && g.id === this._secId))
          || mirror.ballGrave === true);
        if (died) {
          this._secGraveT = 0.15;
          for (const lm of this._secLumps) {
            if (!lm.visible) continue; // never-built pool slots have no scatter dir to stamp
            const bl = Math.hypot(lm.position.x, lm.position.z) || 1;
            lm.userData.scatX = lm.position.x / bl;
            lm.userData.scatZ = lm.position.z / bl;
          }
        } else {
          this._secGroup.visible = false;
          this._secId = null;
        }
      }
      // Secondary grave scatter — decays independent of whether a new ball
      // replaced the slot (a fresh sb cancels it via the branch above).
      if (this._secGraveT != null) {
        this._secGraveT -= sdt;
        // Same formula as the primary's _scatterLumps — one grave language.
        const fling = Math.max(16, finite(this._secR, 8) * 1.3) / 0.15;
        for (const lm of this._secLumps) {
          if (!lm.visible) continue; // same visibility contract the live loop keeps
          lm.position.x += (lm.userData.scatX || 0) * fling * sdt;
          lm.position.y += 1.5 * sdt;
          lm.position.z += (lm.userData.scatZ || 0) * fling * sdt;
          lm.scale.multiplyScalar(Math.exp(-sdt * 4));
        }
        this._secVeilMat.opacity *= Math.exp(-sdt * 12);
        if (this._secGraveT <= 0) {
          this._secGraveT = null;
          this._secGroup.visible = false;
          this._secId = null;
        }
      }
    }

    if (cx != null) {
      const holding = phase === 'holding';
      this._sampleSeats(mirror.members, this._lumps, this._clump,
        holding ? mirror.corePos : mirror.ballPos,
        holding ? mirror.corePos.vx : mirror.ballVx,
        holding ? mirror.corePos.vz : mirror.ballVz, reducedMotion);
    }
    const secondary = mirror.balls?.[0];
    if (secondary) this._sampleSeats(secondary.members, this._secLumps, this._secGroup,
      secondary, secondary.vx, secondary.vz, reducedMotion);
    this._tracks.end();
    this._trail.visible = this._trail.geometry.finish();

    // ── phase transitions ────────────────────────────────────────────────────
    if (phase !== this._phase) {
      // The grip is the payoff: entering HOLD flashes the cone hard AND gulps the
      // mouth — the disc kick + mote surge that an absorb gets, on the catch itself.
      if (phase === 'holding') {
        this._coneMat.uniforms.uPulse.value = 0.9;
        this._discKick = 1;
        this._moteKick = 1;
        // The catch IS the first swallow — the same gulp band every later meal
        // rides, graded by the cored body's own radius (the biggest meal the
        // verb ever takes).
        const uG = this._coneMat.uniforms.uGulp.value;
        uG.x = Math.min(1.5, uG.x * 0.35 + Math.min(1.5, 0.6 + finite(mirror.clumpRadius, 4) * 0.07) * 0.45);
        uG.y = this.time;
      }
      if (phase === 'launching') {
        // Coil-engage flare only — HALF-size: the big shatter blooms at the throw
        // itself (thrownBeat, below), matching where gyre:thrown/shake/recoil land.
        // Position: the tracked clump, else the ball mirror — a core that died on the
        // release edge shouldn't mute the vocabulary (mirror.launchedId is the marker).
        const fx = cx != null ? cx : finite(mirror.ballPos.x, finite(mirror.corePos.x));
        const fz = cx != null ? cz : finite(mirror.ballPos.z, finite(mirror.corePos.z));
        this._fireBurst(fx, fz, Math.max(6, finite(mirror.clumpRadius, 8) * 1.1), flashCalm, null, 1.1);
        this._coneMat.uniforms.uPulse.value = Math.max(this._coneMat.uniforms.uPulse.value, 0.5);
        // The surge belongs to this throw's own thrownBeat — any residual from
        // a previous throw dies at the coil, so a quick re-throw can't inherit
        // a spent warm before its beat.
        this._launchKick = 0;
      }
      // A live bowling ball keeps its frozen member ledger — the lumps ride the throw.
      // Only drop them when the mirror itself stopped tracking a ball (and no death
      // dissolve is still playing them out).
      if (phase === 'off' && mirror.launchedId == null && this._deathT <= 0 && this._adoptT <= 0
        && !this._closeTear && mirror.tornId == null && this._tearFade == null) this._clearLumps();
      this._phase = phase;
    }

    // The throw beat: the big ring blooms on the sim's thrownBeat flag — the FIRST
    // burst tick, where gyre:thrown, the pad thump, camera shake and the Newton kick
    // all land. Gating on windup01 alone fired a frame early (windup01 hits its end
    // on the decrement tick, a tick before the first impulse).
    if (throwBeat) {
      this._throwBeat = true;
      this._launchKick = 1; // the freed ball's veil surges armed for ~0.7 s
      const bx = mirror.ballPos ? finite(mirror.ballPos.x) : finite(mirror.corePos && mirror.corePos.x);
      const bz = mirror.ballPos ? finite(mirror.ballPos.z) : finite(mirror.corePos && mirror.corePos.z);
      const br = Math.max(6, finite(mirror.ballClumpRadius, finite(mirror.clumpRadius, 8)) * 2.2);
      const speed = Math.hypot(finite(mirror.ballVx), finite(mirror.ballVz));
      if (speed > 0.001) {
        this._fireBurst(bx, bz, br, flashCalm, { x: mirror.ballVx / speed, z: mirror.ballVz / speed }, 1.1);
      } else if (mirror.launchedId != null) {
        const dir = mirror.launchDir;
        if (Number.isFinite(dir?.x) && Number.isFinite(dir?.z)) {
          const length = Math.hypot(dir.x, dir.z);
          if (length > 0 && Number.isFinite(length)) {
            this._fireBurst(bx, bz, br, flashCalm, { x: dir.x / length, z: dir.z / length }, 1.1);
          }
        }
      }
      this._coneMat.uniforms.uPulse.value = 1;
    }
    this._launchSeq = finite(mirror.thrownTick);

    // The tear ring chases the whipping body, not just the bloom spot — under
    // contention (a live ball already owns the clump group) this moving ring
    // is the only 'lash lost the ball' dressing the freed core gets.
    if (mirror.tornId != null && mirror.tornPos && this._tearBurst && this._tearBurst.t < 1) {
      const tp = this.toLocal(finite(mirror.tornPos.x), finite(mirror.tornPos.z), this._pt);
      this._tearBurst.mesh.position.set(tp.x, 0.4, tp.z);
    }

    // ── bursts ───────────────────────────────────────────────────────────────
    for (const b of this._bursts) {
      if (b.t >= 1) { if (b.mesh.visible) b.mesh.visible = false; continue; }
      b.t = Math.min(1, b.t + sdt * (b.rate || 1.7));
      const s = b.r * (0.25 + b.t * 1.6);
      b.mesh.scale.set(s * (b.stretch || 1), s, 1);
      b.mesh.material.uniforms.uT.value = b.t;
    }
  }

  _writePayloadLight(x, z, radius, flashCalm, nose = null, worldX = 0, worldZ = 0) {
    const light = this.payloadLight;
    const r = Math.max(5, radius);
    const dx = nose ? finite(nose.x) - worldX : 0;
    const dz = nose ? finite(nose.z) - worldZ : -1;
    const len = Math.hypot(dx, dz) || 1;
    light.active = true;
    light.x = x + dx / len * r * 0.65;
    light.y = r * 1.65 + 8;
    light.z = z + dz / len * r * 0.65;
    // Inverse-square compensation keeps a large load as legible as a pebble;
    // no periodic flash, and reduced-flash keeps its gentler material read.
    light.intensity = Math.min(6400, (r + 8) * (r + 8) * 1.1) * flashCalm;
    light.range = r * 4.5 + 30;
  }

  getOwnerRoots() {
    return [this._beam, this._clump, this._trail, this._grip, this._halo, this._basinHalo, this._secGroup];
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.payloadLight.active = false;
    this.scene.remove(...this.getOwnerRoots());
    this._secVeil.geometry.dispose(); this._secVeilMat.dispose();
    for (const m of this._secLumps) m.geometry.dispose(); // lump MATERIALS stay shared via _lumpMats
    this._halo.geometry.dispose(); this._haloMat.dispose();
    this._basinHaloMat.dispose(); // shares haloGeo (disposed on the line above)
    this._veil.geometry.dispose(); this._veilMat.dispose();
    this._trail.geometry.dispose(); this._trailMat.dispose();
    this._grip.geometry.dispose(); this._gripMat.dispose();
    this._bodyMat.dispose();
    for (const b of this._bursts) this.scene.remove(b.mesh);
    this._cone.geometry.dispose();
    this._maw.geometry.dispose();
    this._disc.geometry.dispose();
    this._spiral.geometry.dispose();
    this._coneMat.dispose(); this._coneInnerMat.dispose(); this._mawMat.dispose(); this._discMat.dispose(); this._spiralMat.dispose();
    for (const l of this._lumps) l.mesh.geometry.dispose();
    for (const k in this._lumpMats) this._lumpMats[k].dispose();
    for (const b of this._bursts) { b.mesh.geometry.dispose(); b.mesh.material.dispose(); }
    if (this._basinGlows && this._basinGlows.length) {
      this._basinGlows[0].geometry.dispose();
      for (const g of this._basinGlows) this.scene.remove(g);
      for (const g of this._basinGlows) g.material.dispose();
    }
    if (this._glints) {
      for (const g of this._glints) { g.mesh.geometry.dispose(); g.mesh.material.dispose(); }
    }
  }
}
