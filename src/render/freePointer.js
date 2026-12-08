// The free pointer: the mark that shows where the mouse aims in the flight plane when nothing is
// locked. One screen-facing quad with a fragment shader that draws a small neon-clockwork
// instrument at a constant pixel size, with exact-distance coverage (sharp at every zoom and
// every device pixel ratio):
//
//   bezel    24 chronometer ticks, a longer one at each quarter, fixed to the screen.
//   ring     four arc segments that sit between the bezel marks and step round one tick (15 deg) on an
//            escapement beat, snapping fast and settling, like a balance wheel.
//   centre   a bright point, with a soft blue bloom around everything.
//   dark     a firm ink edge under every lit line so it reads on tan decking and on lit floors.
//
// It answers the hand: the instrument leans (stretches) along the pointer's motion and sheds a short
// fading streak of neon points that replays the last positions the pointer really had. At rest it
// settles and only ticks. All motion is shader work from uniforms (centre, velocity, streak offsets,
// time); the update writes a handful of numbers and allocates nothing.
//
// Accessibility: `reduced` (motionReduce) draws the plain still instrument: no lean, no streak, no
// ticking. `calm` (flashReduce) removes the slow breathing of the centre point.

import * as THREE from 'three';

export const FREE_POINTER = Object.freeze({
  halfPx: 76,          // half the quad, CSS px: room for the streak
  streakSamples: 8,
  sampleEveryS: 0.02,
  streakMaxPx: 66,
  beatS: 0.9,          // one escapement step per beat
  snapFrac: 0.17,      // the step takes this much of the beat
  stepRad: Math.PI / 12,
  velTauS: 0.05,
});

const N = FREE_POINTER.streakSamples;

const VERT = /* glsl */`
uniform vec3 uCenter;
uniform vec2 uRes;
varying vec2 vP;
void main() {
  vec4 c = modelViewMatrix * vec4(uCenter, 1.0);
  c = projectionMatrix * c;
  vP = position.xy * ${FREE_POINTER.halfPx.toFixed(1)};
  vP.y = -vP.y;   // CSS px from the centre, y down (screen)
  c.xy += position.xy * ${FREE_POINTER.halfPx.toFixed(1)} * 2.0 / uRes * c.w;
  gl_Position = c;
}
`;

const FRAG = /* glsl */`
precision highp float;
varying vec2 vP;
uniform float uDpr;
uniform float uAmt;
uniform float uScale;
uniform float uRot;
uniform float uPulse;
uniform vec2 uVel;
uniform vec2 uTrail[${N}];
uniform float uStreak;
uniform vec3 uBlue;
const float PI = 3.14159265;
const float R_RING = 11.0;
const float STEP = PI / 12.0;

float segD(vec2 p, vec2 a, vec2 b) {
  vec2 pa = p - a; vec2 ba = b - a;
  return length(pa - ba * clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0));
}

void main() {
  float aa = 0.72 / uDpr;
  vec2 p = vP / max(uScale, 0.05);
  // Lean: stretch the whole instrument along the motion, a few percent, never more than a third.
  vec2 q = p;
  float sp = length(uVel);
  if (sp > 1.0) {
    vec2 dir = uVel / sp;
    float s = clamp(sp / 1400.0, 0.0, 1.0) * 0.32;
    float along = dot(p, dir);
    q = p + dir * (along / (1.0 + s) - along);
  }
  float len = length(q);

  // Bezel ticks, fixed.
  float ang = atan(q.y, q.x);
  float idx = floor(ang / STEP + 0.5);
  float tAng = idx * STEP;
  vec2 tp = vec2(cos(tAng) * q.x + sin(tAng) * q.y, -sin(tAng) * q.x + cos(tAng) * q.y);
  float quarter = step(abs(mod(idx + 24.0, 6.0)), 0.5);
  float dTick = segD(tp, vec2(15.5, 0.0), vec2(15.5 + 1.8 + quarter * 2.8, 0.0)) - (0.38 + quarter * 0.3);

  // Ring: four arcs that sit between the bezel marks, stepped by the escapement.
  float a2 = ang - uRot;
  float m = mod(a2 + PI * 0.25, PI * 0.5) - PI * 0.25;           // signed offset from the nearest arc centre
  float ex = max(abs(m) - 0.50, 0.0);                             // past the arc end, radians
  vec2 lp = len * vec2(cos(ex), sin(ex));
  float dArc = length(lp - vec2(R_RING, 0.0)) - 1.15;

  // Centre point.
  float dDot = len - 1.9;

  float dLit = min(min(dArc, dTick), dDot);
  float lit = 1.0 - smoothstep(-aa, aa, dLit);
  float ink = (1.0 - smoothstep(1.7 - aa, 1.7 + aa, dLit)) * 0.84;
  float hot = 1.0 - smoothstep(0.0, 1.0, dLit + 1.0);
  float bloom = exp(-max(dLit, 0.0) * 0.22) * 0.2 + exp(-len * len * 0.012) * 0.1 * uPulse;

  // Smear: the instrument's light dragged along the path the pointer really took. Tapered capsules
  // between the recent positions (nearest first), thinner and dimmer toward the tail.
  float sLit = 0.0; float sInk = 0.0;
  vec2 pa = vec2(0.0);
  for (int i = 0; i < ${N}; i++) {
    vec2 pb = uTrail[i];
    float k0 = float(i) / ${N}.0;
    float k1 = float(i + 1) / ${N}.0;
    vec2 ba = pb - pa;
    float l2 = dot(ba, ba);
    float h = l2 > 1e-4 ? clamp(dot(vP - pa, ba) / l2, 0.0, 1.0) : 0.0;
    float k = mix(k0, k1, h);
    float dm = length(vP - (pa + ba * h)) - (2.6 * pow(1.0 - k, 1.3) + 0.25);
    float vis = smoothstep(1.0, 7.0, length(pb)) * uStreak * pow(1.0 - k, 2.0);
    sLit = max(sLit, (1.0 - smoothstep(-aa, aa, dm)) * vis * 0.95);
    sInk = max(sInk, (1.0 - smoothstep(1.2 - aa, 1.2 + aa, dm)) * vis * 0.75);
    bloom += exp(-max(dm, 0.0) * 0.3) * 0.07 * vis;
    pa = pb;
  }

  vec3 col = uBlue * (1.0 + 0.0 * hot) + vec3(0.55, 0.75, 0.9) * hot * 0.55;
  col = mix(col, vec3(1.0), (1.0 - smoothstep(-aa, 1.2, dDot)) * 0.85 * (0.85 + 0.15 * uPulse));
  float litA = max(lit, sLit);
  float inkA = max(ink, sInk);
  vec3 rgb = col * litA + uBlue * bloom * (1.0 - inkA);
  float alpha = inkA * uAmt;
  if (litA < 0.002 && bloom * uAmt < 0.003 && alpha < 0.003) discard;
  gl_FragColor = vec4(rgb * uAmt, alpha);
}
`;

export function createFreePointer({ renderOrder = 46 } = {}) {
  const trail = [];
  for (let i = 0; i < N; i++) trail.push(new THREE.Vector2());
  const material = new THREE.ShaderMaterial({
    name: 'sf-free-pointer',
    uniforms: {
      uCenter: { value: new THREE.Vector3() },
      uRes: { value: new THREE.Vector2(1280, 800) },
      uDpr: { value: 1 },
      uAmt: { value: 1 },
      uScale: { value: 1 },
      uRot: { value: 0 },
      uPulse: { value: 1 },
      uVel: { value: new THREE.Vector2() },
      uTrail: { value: trail },
      uStreak: { value: 1 },
      uBlue: { value: new THREE.Color(0.2, 0.62, 1.0) },
    },
    vertexShader: VERT,
    fragmentShader: FRAG,
    transparent: true,
    depthTest: false,
    depthWrite: false,
    // Premultiplied "over", the same blend the reticle points use: the ink alpha takes light away
    // under the lit line, the colour adds neon on top. Nothing flips with the background.
    blending: THREE.CustomBlending,
    blendEquation: THREE.AddEquation,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
    blendSrcAlpha: THREE.ZeroFactor,
    blendDstAlpha: THREE.OneFactor,
    toneMapped: false,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material);
  mesh.frustumCulled = false;
  mesh.renderOrder = renderOrder;
  mesh.visible = false;
  mesh.name = 'sf-free-pointer';

  // Screen-space history (CSS px): the last few places the pointer really was.
  const histX = new Float32Array(N); const histY = new Float32Array(N);
  let head = 0; let acc = 0; let primed = false;
  let prevX = 0; let prevY = 0;
  let velX = 0; let velY = 0;

  function reset() { primed = false; velX = velY = 0; acc = 0; for (let i = 0; i < N; i++) trail[i].set(0, 0); material.uniforms.uVel.value.set(0, 0); }

  return {
    mesh,
    hide() { if (mesh.visible) { mesh.visible = false; reset(); } },
    /**
     * Place and animate the pointer for this frame.
     *  x, z: world (local frame) point; sx, sy: the pointer on screen, CSS px
     *  amt 0..1 (visibility), scale (gathers while a lock sweeps in), clock: wall seconds
     *  reduced: motionReduce; calm: flashReduce
     */
    draw(x, y, z, sx, sy, step, clock, amt, scale, reduced, calm) {
      const u = material.uniforms;
      mesh.visible = amt > 0.003;
      if (!mesh.visible) { reset(); return; }
      u.uCenter.value.set(x, y, z);
      if (typeof window !== 'undefined') {
        if (window.innerWidth > 0 && window.innerHeight > 0) u.uRes.value.set(window.innerWidth, window.innerHeight);
        u.uDpr.value = window.devicePixelRatio || 1;
      }
      u.uAmt.value = amt;
      u.uScale.value = scale;
      u.uPulse.value = reduced || calm ? 1 : 0.88 + 0.12 * Math.sin(clock * 3.1);
      if (reduced) {
        u.uRot.value = 0; u.uStreak.value = 0; u.uVel.value.set(0, 0);
        return;
      }
      // Escapement: one step per beat, a fast eased snap then rest.
      const beat = clock / FREE_POINTER.beatS;
      const n = Math.floor(beat);
      const f = beat - n;
      const t = Math.min(1, f / FREE_POINTER.snapFrac);
      const e = 1 - (1 - t) * (1 - t) * (1 - t);
      u.uRot.value = ((n % 24) + e) * FREE_POINTER.stepRad;
      // Motion: smoothed velocity and the sampled history.
      if (!primed) { prevX = sx; prevY = sy; for (let i = 0; i < N; i++) { histX[i] = sx; histY[i] = sy; } primed = true; }
      if (step > 1e-4) {
        const f2 = 1 - Math.exp(-step / FREE_POINTER.velTauS);
        velX += ((sx - prevX) / step - velX) * f2;
        velY += ((sy - prevY) / step - velY) * f2;
      }
      prevX = sx; prevY = sy;
      acc += step;
      if (acc >= FREE_POINTER.sampleEveryS) {
        acc = 0; head = (head + 1) % N; histX[head] = sx; histY[head] = sy;
      }
      u.uVel.value.set(velX, velY);
      u.uStreak.value = 1;
      const cap = FREE_POINTER.streakMaxPx;
      for (let i = 0; i < N; i++) {
        const h = (head - i + N * 2) % N;
        let ox = histX[h] - sx; let oy = histY[h] - sy;
        const m = Math.hypot(ox, oy);
        if (m > cap) { ox *= cap / m; oy *= cap / m; }
        trail[i].set(ox, oy);
      }
    },
    dispose() {
      mesh.removeFromParent();
      mesh.geometry.dispose();
      material.dispose();
    },
    _debug: { material, trail },
  };
}
