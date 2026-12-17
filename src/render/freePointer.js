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
// It answers the hand: the instrument leans (stretches) along the pointer's motion and drags one
// continuous tapered neon stroke through the last places the pointer really was (actual samples,
// time-stamped, never interpolated or predicted). Fine illuminated flecks shear off the stroke's
// leading edge as it is laid down and drift clear of it while they cool, so a fast flick reads as
// flowing metal dust, not as a row of beads. At rest the stroke cools away and the instrument only
// ticks. All motion is shader work from uniforms (centre, velocity, sample offsets and ages, time);
// the update writes a handful of numbers and allocates nothing.
//
// The escapement beat (escapementTicks) is shared with the selection sigil's vernier, so the free
// instrument and the mechanism it hands a selection to tick on the same beat. Both draw their bright
// edge on the same side (up-left on screen) over a dark keyline.
//
// Accessibility: `reduced` (motionReduce) draws the plain still instrument: no lean, no stroke, no
// flecks, no ticking. `calm` (flashReduce) keeps a steady centre point and the dark edge; the stroke
// stays but its flecks dim to a faint dust.

import * as THREE from 'three';

export const FREE_POINTER = Object.freeze({
  halfPx: 76,          // half the quad, CSS px: room for the stroke
  streakSamples: 8,
  sampleEveryS: 1 / 90, // closer samples than this overwrite the newest one (it stays the latest actual point)
  strokeLifeS: 0.14,    // a sample cools out of the stroke this long after the pointer left it
  streakMaxPx: 66,
  beatS: 0.9,          // one escapement step per beat
  snapFrac: 0.17,      // the step takes this much of the beat
  stepRad: Math.PI / 12,
  velTauS: 0.05,
});

/**
 * The escapement count at `clock` seconds: whole beats plus the eased snap of the current one. The
 * free pointer turns its ring by this many steps and the selection sigil steps its vernier by it, so
 * the two marks share one phase.
 */
export function escapementTicks(clock) {
  const beat = (Number(clock) || 0) / FREE_POINTER.beatS;
  const n = Math.floor(beat);
  const t = Math.min(1, (beat - n) / FREE_POINTER.snapFrac);
  return n + (1 - (1 - t) * (1 - t) * (1 - t));
}

const N = FREE_POINTER.streakSamples;

export const POINTER_INK = /* glsl */`
uniform float uAmt;
uniform float uScale;
uniform float uRot;
uniform float uPulse;
uniform float uDust;
uniform vec2 uVel;
uniform vec4 uTrail[${N}];
uniform float uStreak;
uniform vec3 uBlue;
const float CLOCK_PI = 3.14159265;
const float R_RING = 11.0;
const float STEP = CLOCK_PI / 12.0;
// Up-left on screen in this quad's CSS-px space (y down). The sigil uses the same screen direction.
const vec2 HIGHLIGHT = vec2(-0.70710678, -0.70710678);

float segD(vec2 p, vec2 a, vec2 b) {
  vec2 pa = p - a; vec2 ba = b - a;
  return length(pa - ba * clamp(dot(pa, ba) / max(dot(ba, ba), 1e-6), 0.0, 1.0));
}
float dustHash(float n) { return fract(sin(n * 12.9898) * 43758.5453); }

void drawPointer(vec2 vP) {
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
  float m = mod(a2 + CLOCK_PI * 0.25, CLOCK_PI * 0.5) - CLOCK_PI * 0.25;           // signed offset from the nearest arc centre
  float ex = max(abs(m) - 0.50, 0.0);                             // past the arc end, radians
  vec2 lp = len * vec2(cos(ex), sin(ex));
  float dArc = length(lp - vec2(R_RING, 0.0)) - 1.15;

  // Centre point.
  float dDot = len - 1.9;

  float dLit = min(min(dArc, dTick), dDot);
  float lit = 1.0 - smoothstep(-aa, aa, dLit);
  float ink = (1.0 - smoothstep(1.7 - aa, 1.7 + aa, dLit)) * 0.84;
  // The machined highlight sits on the up-left faces, as on the sigil's gear.
  float sun = 0.62 + 0.38 * max(dot(q / max(len, 1e-3), HIGHLIGHT), 0.0);
  float hot = (1.0 - smoothstep(0.0, 1.0, dLit + 1.0)) * sun;
  float bloom = exp(-max(dLit, 0.0) * 0.22) * 0.2 + exp(-len * len * 0.012) * 0.1 * uPulse;

  // The stroke: one continuous tapered capsule chain through the actual recent samples (newest
  // first). Width and light follow each sample's age, so the tail cools from the far end.
  float sLit = 0.0; float sInk = 0.0; float dLitF = 0.0;
  vec2 pa = vec2(0.0);
  float ka = 0.0;
  if (uStreak > 0.0) for (int i = 0; i < ${N}; i++) {
    vec4 smp = uTrail[i];
    vec2 pb = smp.xy;
    float kb = smp.z;                       // 0 just laid down .. 1 cooled out
    vec2 ba = pb - pa;
    float l2 = dot(ba, ba);
    float h = l2 > 1e-4 ? clamp(dot(vP - pa, ba) / l2, 0.0, 1.0) : 0.0;
    float k = clamp(mix(ka, kb, h), 0.0, 1.0);
    float dm = length(vP - (pa + ba * h)) - (2.5 * pow(1.0 - k, 1.7) + 0.2);
    float vis = smoothstep(1.0, 6.0, length(pb)) * uStreak * pow(1.0 - k, 1.6) * step(kb, 0.999);
    sLit = max(sLit, (1.0 - smoothstep(-aa, aa, dm)) * vis * 0.95);
    sInk = max(sInk, (1.0 - smoothstep(1.2 - aa, 1.2 + aa, dm)) * vis * 0.75);
    bloom += exp(-max(dm, 0.0) * 0.3) * 0.07 * vis;
    // Flecks: two per sample, sheared off the leading edge when the sample was laid down. Each keeps
    // its own seed (smp.w), so a fleck never jumps when a new sample arrives; it drifts clear of the
    // stroke and forward along the motion while it cools, with its own length and fade.
    float seg = sqrt(l2);
    if (seg > 1.5 && kb < 0.999) {
      vec2 fwd = -ba / seg;                 // toward the newer sample: the way the pointer went
      vec2 side = vec2(-fwd.y, fwd.x);
      for (int j = 0; j < 2; j++) {
        float sd = smp.w * 2.0 + float(j);
        float h1 = dustHash(sd * 1.37 + 0.11);
        float h2 = dustHash(sd * 2.71 + 0.53);
        float h3 = dustHash(sd * 4.19 + 0.97);
        float sgn = h1 < 0.5 ? -1.0 : 1.0;
        float drift = kb * (5.0 + 11.0 * h3);
        vec2 c = pb + fwd * seg * h2 + side * sgn * (2.6 + drift) + fwd * kb * 7.0 * h1;
        float flen = (1.2 + 4.2 * h3) * (1.0 - 0.6 * kb) * clamp(seg / 9.0, 0.35, 1.0);
        float df = segD(vP, c - fwd * flen, c + fwd * flen * 0.4) - 0.5;
        float fv = pow(1.0 - kb, 1.1 + 1.2 * h2) * uStreak * uDust * smoothstep(1.5, 6.0, seg);
        dLitF = max(dLitF, (1.0 - smoothstep(-aa, aa, df)) * fv);
        sInk = max(sInk, (1.0 - smoothstep(1.1 - aa, 1.1 + aa, df)) * fv * 0.4);
        bloom += exp(-max(df, 0.0) * 0.6) * 0.06 * fv;
      }
    }
    pa = pb; ka = kb;
  }

  vec3 col = uBlue + vec3(0.55, 0.75, 0.9) * hot * 0.55;
  col = mix(col, vec3(1.0), (1.0 - smoothstep(-aa, 1.2, dDot)) * 0.85 * (0.85 + 0.15 * uPulse));
  float litA = max(lit, sLit);
  float inkA = max(ink, sInk);
  // Flecks burn whiter than the stroke: lit metal, not more of the same neon.
  vec3 rgb = col * litA + mix(uBlue, vec3(0.92, 0.97, 1.0), 0.62) * 1.5 * dLitF * (1.0 - litA)
    + uBlue * bloom * (1.0 - inkA);
  float alpha = inkA * uAmt;
  if (litA < 0.002 && dLitF < 0.002 && bloom * uAmt < 0.003 && alpha < 0.003) discard;
  gl_FragColor = vec4(rgb * uAmt, alpha);
}
`;

export function createFreePointer() {
  const trail = [];
  for (let i = 0; i < N; i++) trail.push(new THREE.Vector4());
  const uniforms = {
    uRes: { value: new THREE.Vector2(1280, 800) },
    uDpr: { value: 1 },
    uAmt: { value: 1 },
    uScale: { value: 1 },
    uRot: { value: 0 },
    uPulse: { value: 1 },
    uDust: { value: 1 },
    uVel: { value: new THREE.Vector2() },
    uTrail: { value: trail },
    uStreak: { value: 1 },
    uBlue: { value: new THREE.Color(0.2, 0.62, 1.0) },
  };
  let visible = false;
  // Screen-space history (CSS px): the last places the pointer really was, each with the time it
  // was first seen there (the stroke's own wall clock) and a seed for its flecks.
  const histX = new Float32Array(N); const histY = new Float32Array(N);
  const histT = new Float64Array(N); const histSeed = new Float32Array(N);
  let head = 0; let primed = false; let now = 0; let serial = 0;
  let prevX = 0; let prevY = 0;
  let velX = 0; let velY = 0;

  function hide() {
    if (!visible) return;
    visible = primed = false;
    velX = velY = 0;
    for (const offset of trail) offset.set(0, 0, 1, 0);
    uniforms.uVel.value.set(0, 0);
    uniforms.uStreak.value = 0;
  }

  return {
    uniforms, hide,
    get visible() { return visible; },
    /** Newest-first stroke samples as {x, y, age} offsets (tests and the lab read this). */
    get stroke() { return trail; },
    draw(sx, sy, step, clock, amt, scale, reduced, calm) {
      if (amt <= 0.003) { hide(); return; }
      visible = true;
      const u = uniforms;
      if (typeof window !== 'undefined' && window.innerWidth > 0 && window.innerHeight > 0) {
        u.uRes.value.set(window.innerWidth, window.innerHeight);
      }
      u.uAmt.value = amt;
      u.uScale.value = scale;
      u.uPulse.value = reduced || calm ? 1 : 0.88 + 0.12 * Math.sin(clock * 3.1);
      u.uDust.value = calm ? 0.35 : 1;
      if (reduced) {
        u.uRot.value = 0; u.uStreak.value = 0; u.uVel.value.set(0, 0);
        primed = false;
        return;
      }
      // Escapement: one step per beat, a fast eased snap then rest (the sigil's vernier shares it).
      const ticks = escapementTicks(clock);
      const whole = Math.floor(ticks);
      u.uRot.value = ((whole % 24) + (ticks - whole)) * FREE_POINTER.stepRad;
      // Motion: smoothed velocity and the actual sample history.
      now += step > 0 ? step : 0;
      if (!primed) {
        prevX = sx; prevY = sy; velX = velY = 0;
        for (let i = 0; i < N; i++) { histX[i] = sx; histY[i] = sy; histT[i] = -1e3; histSeed[i] = 0; }
        histT[head] = now;
        primed = true;
      }
      if (step > 1e-4) {
        const f2 = 1 - Math.exp(-step / FREE_POINTER.velTauS);
        velX += ((sx - prevX) / step - velX) * f2;
        velY += ((sy - prevY) / step - velY) * f2;
      }
      prevX = sx; prevY = sy;
      // A new actual position: a new sample, unless the newest one is younger than the sample
      // spacing, in which case it moves to the latest actual position (keeping its birth time).
      if (Math.abs(sx - histX[head]) + Math.abs(sy - histY[head]) >= 0.5) {
        if (now - histT[head] >= FREE_POINTER.sampleEveryS) {
          head = (head + 1) % N;
          histT[head] = now;
          serial = (serial + 1) % 509;
          histSeed[head] = serial;
        }
        histX[head] = sx; histY[head] = sy;
      }
      u.uVel.value.set(velX, velY);
      let streak = false;
      const cap = FREE_POINTER.streakMaxPx;
      const life = FREE_POINTER.strokeLifeS;
      for (let i = 0; i < N; i++) {
        const h = (head - i + N * 2) % N;
        let ox = histX[h] - sx; let oy = histY[h] - sy;
        const age = Math.min(1, Math.max(0, (now - histT[h]) / life));
        const m = Math.hypot(ox, oy);
        if (m > 1 && age < 1) streak = true;
        if (m > cap) { ox *= cap / m; oy *= cap / m; }
        trail[i].set(ox, oy, age, histSeed[h]);
      }
      u.uStreak.value = streak ? 1 : 0;
    },
  };
}
