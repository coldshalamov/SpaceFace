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
// tapered streak of neon through the last positions the pointer really had, with a few lit flecks
// sheared off it. Nothing in the streak is older than trailS. At rest it settles and only ticks. All
// motion is shader work from uniforms; the update writes a handful of numbers and allocates nothing.
//
// On a lock the mechanism folds: ring and ticks hand over to the target, and only the centre point
// and its dark edge stay at the mouse, at full strength, because the rope still reads the mouse.
//
// Accessibility: `reduced` (motionReduce) draws the plain still instrument: no lean, no streak, no
// ticking. `calm` (flashReduce) removes the slow breathing of the centre point.

import * as THREE from 'three';

export const FREE_POINTER = Object.freeze({
  halfPx: 76,          // half the quad, CSS px: room for the streak
  streakSamples: 8,
  sampleEveryS: 0.015,
  trailS: 0.12,        // the streak's whole life, at any frame rate
  streakMaxPx: 66,
  beatS: 0.9,          // one escapement step per beat
  snapFrac: 0.17,      // the step takes this much of the beat
  stepRad: Math.PI / 12,
  velTauS: 0.05,
});

const N = FREE_POINTER.streakSamples;
const SERIALS = 64;

/** Line weights (CSS px, half widths) and the key light, shared by the pointer and the target's gear. */
export const CLOCK_INK = Object.freeze({ arc: 1.15, tick: 0.38, edge: 1.7, sheen: 0.18 });

/** The one escapement: a fast eased step of one tick per beat, then rest. Both marks read it. */
export function escapementAngle(clock) {
  const beat = Math.max(0, Number(clock) || 0) / FREE_POINTER.beatS;
  const n = Math.floor(beat);
  const t = Math.min(1, (beat - n) / FREE_POINTER.snapFrac);
  return ((n % 24) + 1 - (1 - t) * (1 - t) * (1 - t)) * FREE_POINTER.stepRad;
}

export const POINTER_INK = /* glsl */`
uniform float uAmt;
uniform float uFold;
uniform float uRot;
uniform float uPulse;
uniform vec2 uVel;
uniform vec3 uTrail[${N}]; // offset from the pointer (px) and age: 0 new, 1 gone
uniform float uSerial;     // the newest sample's number, so a fleck stays with its own sample
uniform float uStreak;
uniform vec3 uBlue;
const float CLOCK_PI = 3.14159265;
const float R_RING = 11.0;
const float STEP = CLOCK_PI / 12.0;

float fleckHash(float n) { return fract(sin(n * 12.9898) * 43758.5453); }

float segD(vec2 p, vec2 a, vec2 b) {
  vec2 pa = p - a; vec2 ba = b - a;
  return length(pa - ba * clamp(dot(pa, ba) / max(dot(ba, ba), 1e-6), 0.0, 1.0));
}

void drawPointer(vec2 vP) {
  float aa = 0.72 / uDpr;
  // Lean: stretch the whole instrument along the motion, a few percent, never more than a third.
  vec2 q = vP;
  float sp = length(uVel);
  if (sp > 1.0) {
    vec2 dir = uVel / sp;
    float s = clamp(sp / 1400.0, 0.0, 1.0) * 0.32;
    float along = dot(vP, dir);
    q = vP + dir * (along / (1.0 + s) - along);
  }
  float len = length(q);

  // Bezel ticks, fixed.
  float ang = atan(q.y, q.x);
  float idx = floor(ang / STEP + 0.5);
  float tAng = idx * STEP;
  vec2 tp = vec2(cos(tAng) * q.x + sin(tAng) * q.y, -sin(tAng) * q.x + cos(tAng) * q.y);
  float quarter = step(abs(mod(idx + 24.0, 6.0)), 0.5);
  float dTick = segD(tp, vec2(15.5, 0.0), vec2(15.5 + 1.8 + quarter * 2.8, 0.0)) - (${CLOCK_INK.tick.toFixed(2)} + quarter * 0.3);

  // Ring: four arcs that sit between the bezel marks, stepped by the escapement.
  float a2 = ang - uRot;
  float m = mod(a2 + CLOCK_PI * 0.25, CLOCK_PI * 0.5) - CLOCK_PI * 0.25;           // signed offset from the nearest arc centre
  float ex = max(abs(m) - 0.50, 0.0);                             // past the arc end, radians
  vec2 lp = len * vec2(cos(ex), sin(ex));
  float dArc = length(lp - vec2(R_RING, 0.0)) - ${CLOCK_INK.arc.toFixed(2)};

  // Centre point.
  float dDot = len - 1.9;

  // The centre never folds. The ring and ticks leave together with their own ink and bloom.
  float dMech = min(dArc, dTick);
  float open = 1.0 - uFold;
  float lit = max(1.0 - smoothstep(-aa, aa, dDot), (1.0 - smoothstep(-aa, aa, dMech)) * open);
  float ink = max(1.0 - smoothstep(${CLOCK_INK.edge} - aa, ${CLOCK_INK.edge} + aa, dDot),
    (1.0 - smoothstep(${CLOCK_INK.edge} - aa, ${CLOCK_INK.edge} + aa, dMech)) * open) * 0.84;
  float hot = max(1.0 - smoothstep(0.0, 1.0, dDot + 1.0), (1.0 - smoothstep(0.0, 1.0, dMech + 1.0)) * open);
  float bloom = max(exp(-max(dDot, 0.0) * 0.22), exp(-max(dMech, 0.0) * 0.22) * open) * 0.2
    + exp(-len * len * 0.012) * 0.1 * uPulse;

  // Smear: the instrument's light dragged along the path the pointer really took. Tapered capsules
  // between the recent positions (nearest first), thinner and dimmer with each sample's real age.
  // Each sample also sheds one short fleck that slides off the side of the stroke as it ages.
  float sLit = 0.0; float sInk = 0.0;
  vec2 pa = vec2(0.0);
  float k0 = 0.0;
  if (uStreak > 0.0) for (int i = 0; i < ${N}; i++) {
    vec2 pb = uTrail[i].xy;
    float k1 = uTrail[i].z;
    vec2 ba = pb - pa;
    float l2 = dot(ba, ba);
    float h = l2 > 1e-4 ? clamp(dot(vP - pa, ba) / l2, 0.0, 1.0) : 0.0;
    float k = mix(k0, k1, h);
    float dm = length(vP - (pa + ba * h)) - (2.6 * pow(max(1.0 - k, 0.0), 1.3) + 0.25);
    float vis = smoothstep(1.0, 7.0, length(pb)) * uStreak * (1.0 - k) * (1.0 - k);
    sLit = max(sLit, (1.0 - smoothstep(-aa, aa, dm)) * vis * 0.95);
    sInk = max(sInk, (1.0 - smoothstep(1.2 - aa, 1.2 + aa, dm)) * vis * 0.75);
    bloom += exp(-max(dm, 0.0) * 0.3) * 0.07 * vis;
    if (l2 > 1.0 && k1 < 1.0) {
      float id = mod(uSerial - float(i) + ${SERIALS}.0, ${SERIALS}.0);
      float h1 = fleckHash(id + 1.0);
      float h2 = fleckHash(id + 17.0);
      float life = 1.0 - k1;
      vec2 along = ba / sqrt(l2);
      vec2 off = vec2(-along.y, along.x) * (h1 < 0.5 ? -1.0 : 1.0);
      vec2 root = mix(pa, pb, h2) + off * (2.2 + k1 * (4.0 + 6.0 * h2));
      vec2 tip = root + (along + off * 0.35) * (1.5 + 5.0 * h1) * life;
      float df = segD(vP, root, tip) - (0.25 + 0.5 * life);
      float fv = smoothstep(4.0, 12.0, length(pb)) * uStreak * life * (0.5 + 0.5 * h2);
      sLit = max(sLit, (1.0 - smoothstep(-aa, aa, df)) * fv);
      sInk = max(sInk, (1.0 - smoothstep(1.0 - aa, 1.0 + aa, df)) * fv * 0.6);
    }
    k0 = k1;
    pa = pb;
  }

  // Key light from the upper left of the glass (y is down here), the same on the target's gear.
  float sheen = 1.0 + ${CLOCK_INK.sheen} * dot(q / max(len, 0.5), vec2(-0.6, -0.8)) * step(4.0, len);
  vec3 col = (uBlue + vec3(0.55, 0.75, 0.9) * hot * 0.55) * sheen;
  col = mix(col, vec3(1.0), (1.0 - smoothstep(-aa, 1.2, dDot)) * 0.85 * (0.85 + 0.15 * uPulse));
  float litA = max(lit, sLit);
  float inkA = max(ink, sInk);
  vec3 rgb = col * litA + uBlue * bloom * (1.0 - inkA);
  float alpha = inkA * uAmt;
  if (litA < 0.002 && bloom * uAmt < 0.003 && alpha < 0.003) discard;
  gl_FragColor = vec4(rgb * uAmt, alpha);
}
`;

export function createFreePointer() {
  const trail = [];
  for (let i = 0; i < N; i++) trail.push(new THREE.Vector3(0, 0, 1));
  const uniforms = {
    uRes: { value: new THREE.Vector2(1280, 800) },
    uDpr: { value: 1 },
    uAmt: { value: 1 },
    uFold: { value: 0 },
    uRot: { value: 0 },
    uPulse: { value: 1 },
    uVel: { value: new THREE.Vector2() },
    uTrail: { value: trail },
    uSerial: { value: 0 },
    uStreak: { value: 0 },
    uBlue: { value: new THREE.Color(0.2, 0.62, 1.0) },
  };
  let visible = false;
  // Screen-space history (CSS px): the last few places the pointer really was, and how long ago.
  const histX = new Float32Array(N); const histY = new Float32Array(N); const histAge = new Float32Array(N);
  let head = 0; let serial = 0; let acc = 0; let primed = false;
  let prevX = 0; let prevY = 0;
  let velX = 0; let velY = 0;

  function still() {
    primed = false;
    velX = velY = acc = 0;
    for (const sample of trail) sample.set(0, 0, 1);
    uniforms.uVel.value.set(0, 0);
    uniforms.uStreak.value = 0;
  }

  function hide() {
    if (!visible) return;
    visible = false;
    still();
  }

  return {
    uniforms, hide,
    get visible() { return visible; },
    /** sx, sy: the true pointer, CSS px. fold: 0 the whole instrument, 1 only its centre. */
    draw(sx, sy, step, clock, amt, fold, reduced, calm) {
      if (amt <= 0.003) { hide(); return; }
      visible = true;
      const u = uniforms;
      if (typeof window !== 'undefined' && window.innerWidth > 0 && window.innerHeight > 0) {
        u.uRes.value.set(window.innerWidth, window.innerHeight);
      }
      u.uAmt.value = amt;
      u.uFold.value = fold;
      u.uPulse.value = reduced || calm ? 1 : 0.88 + 0.12 * Math.sin(clock * 3.1);
      if (reduced) {
        u.uRot.value = 0;
        still();
        return;
      }
      u.uRot.value = escapementAngle(clock);
      // Motion: smoothed velocity and the sampled history. A stall as long as the streak's life
      // breaks it: no line is drawn across a gap nobody saw.
      if (!primed || step >= 0.1) {
        still();
        prevX = sx; prevY = sy;
        for (let i = 0; i < N; i++) { histX[i] = sx; histY[i] = sy; histAge[i] = 0; }
        primed = true;
      }
      if (step > 1e-4) {
        const f2 = 1 - Math.exp(-step / FREE_POINTER.velTauS);
        velX += ((sx - prevX) / step - velX) * f2;
        velY += ((sy - prevY) / step - velY) * f2;
      }
      prevX = sx; prevY = sy;
      for (let i = 0; i < N; i++) histAge[i] += step;
      acc += step;
      if (acc >= FREE_POINTER.sampleEveryS) {
        acc %= FREE_POINTER.sampleEveryS;
        serial = (serial + 1) % SERIALS;
        head = (head + 1) % N; histX[head] = sx; histY[head] = sy; histAge[head] = 0;
      }
      u.uSerial.value = serial;
      u.uVel.value.set(velX, velY);
      let streak = false;
      const cap = FREE_POINTER.streakMaxPx;
      const life = FREE_POINTER.trailS;
      let nearX = 0; let nearY = 0; let nearAge = 0; let ended = false;
      for (let i = 0; i < N; i++) {
        if (ended) { trail[i].set(nearX, nearY, 1); continue; }
        const h = (head - i + N) % N;
        let ox = histX[h] - sx; let oy = histY[h] - sy; let age = histAge[h];
        if (age >= life) {
          // End the stroke exactly where it turns trailS old, whatever the frame rate.
          const k = age > nearAge ? (life - nearAge) / (age - nearAge) : 0;
          ox = nearX + (ox - nearX) * k; oy = nearY + (oy - nearY) * k;
          age = life; ended = true;
        }
        const m = Math.hypot(ox, oy);
        if (m > 1) streak = true;
        if (m > cap) { ox *= cap / m; oy *= cap / m; }
        trail[i].set(ox, oy, age / life);
        nearX = ox; nearY = oy; nearAge = age;
      }
      u.uStreak.value = streak ? 1 - fold : 0;
    },
  };
}
