// The alien. It is the pointer, the ring round what you chose, the ring you throw and, when it is whole, the bell
// that carries you. One body of grains, always round, always moving: a jellyfish that learned to be a cursor.
//
// The grains are packed like a sunflower head. Turn the packing by a hair and every spiral in it flows into another
// one. All of that is worked out on the graphics chip: the caller only says which rings there are, and who goes where.
import * as T from 'three';

export const GROUP = 192, GROUPS = 40, SLOTS = 8, TRAIL = 32, TRAIL_DT = 1 / 60;
export const FREE = 0, AT_HAND = 1, AT_HULL = 2;

const grain = /* glsl */`
  precision highp float;
  attribute vec2 seat;   // group, place in the group
  attribute vec4 seed;
  uniform vec2 res;
  uniform float t, ppm;
  uniform vec4 shape[${SLOTS}]; // centre, radius, hole
  uniform vec4 mood[${SLOTS}];  // anchor, light, draw (how far the bell has drawn in), ripple
  uniform vec4 pull[${SLOTS}];  // which way it is stretched, whole (1: no gaps), spin
  uniform float grow[${SLOTS}]; // metres a second it opens with: a thrown ring
  uniform float rise[${SLOTS}]; // how high the bell stands over its rim
  uniform float high[${SLOTS}]; // and how high the rim itself hangs
  uniform vec4 crew[${GROUPS}]; // from, to, how far on the way, size
  uniform vec4 rank[${GROUPS}]; // place among those of its ring, and how many they are: before, after
  uniform vec4 trail[${TRAIL}]; // hand, hull: now, and every sixtieth of a second before
  varying vec2 q;
  varying vec4 tint;
  varying float stretch;
  const float TAU = 6.2831853;

  vec2 then(float s, float who){
    float k = clamp(s*60., 0., ${TRAIL - 2}.);
    int i = int(k);
    vec4 p = mix(trail[i], trail[i+1], k - float(i));
    return who > 1.5 ? p.zw : p.xy;
  }
  // xy where, z light, w how deep the blue
  vec4 place(int s, float at, float of, out vec2 run, out vec2 c, out float up){
    vec4 S = shape[s], M = mood[s], P = pull[s];
    float n = (at + .5)/of;
    float hole = S.w, body = 1. - smoothstep(.45, .8, hole);
    float r = sqrt(mix(hole*hole, 1., n));
    // The packing. Golden, and then off it by nearly nothing.
    float a = at*2.39996323 + at/of*(1.7*sin(t*.13) + .9*sin(t*.31 + 1.))*body + t*P.w*(1.2 - r);
    // Waves: rings that slide over each other, and one that runs round the rim.
    float e = (r - hole)/(1. - hole + .001);
    float slow = sin(3.*a + t*1.1 - r*4.), run3 = sin(5.*a - t*1.9 + r*7.);
    float bend = (.030*slow + .020*run3)*M.w*(.3 + e);
    float lap = .035*pow(r, 8.)*sin(14.*a + 2.*slow - t*3.1)*M.w*body;
    // It draws in from the rim, and lets go from the middle.
    float close = M.z*(.12 + .26*e*e);
    float R = S.z*(r + bend + lap)*(1. - close);
    vec2 dir = vec2(cos(a), sin(a));
    vec2 p = dir*R;
    up = rise[s]*(.9 - r*r*(1.05 + .25*M.z) + bend*2. + (.16*seed.w - .08))*(1. + .5*close) + high[s];
    // Loose ones: a few that never quite keep up.
    float loose = step(body > .5 ? .9 : .72, seed.z);
    p *= 1. + loose*(body > .5 ? 1. : .5 - 1.1*step(.5, seed.x))*(.10 + .25*seed.w)*(.6 + .4*sin(t*2. + seed.x*40.));
    float l = length(P.xy);
    if (l > .001) { vec2 h = P.xy/l; p += h*dot(p,h)*l - vec2(-h.y,h.x)*dot(p,vec2(-h.y,h.x))*l*.45; }
    float fling = clamp(grow[s]/90., 0., 1.);
    vec2 go = dir*grow[s]*(.35 + seed.w);
    p -= dir*grow[s]*.05*seed.w*seed.w;
    c = S.xy;
    if (M.x > .5) {
      // The middle is with you now. The rim hears of it a moment later, and the loose ones later still.
      float late = body > .5 ? .02 + .17*e*e + loose*(.12 + .3*seed.y) + .03*seed.x*e : loose*(.05 + .44*seed.y);
      // However fast you go, it is never torn off: its tail is as long as it is wide.
      vec2 home = then(0., M.x);
      c = then(late, M.x) - home;
      float behind = length(c), most = S.z*(body > .5 ? .9 : 6.);
      c = home + c*(most/(most + behind));
      go = (c - then(late + .034, M.x))/.034;
    }
    // Bands of light going out through it, bent as they go.
    float calm = rise[s] > 2. ? .38 : 1.;
    float band = .5 + .5*sin(r*19. - t*2.3 + calm*(1.6*sin(a*3. + t*.37) + 1.2*slow));
    float fine = .5 + .5*sin(r*47. + t*1.7 - a*2.);
    float crest = band*band*band*band;
    // Round a target it is a thin ring, and a light runs round it.
    float chase = pow(.5 + .5*cos(a - t*1.7), 6.) + .6*pow(.5 + .5*cos(a + t*1.1 + 2.), 10.);
    float lit = mix(.10 + .80*crest + .30*fine*band, .55 + .75*chase, 1. - body);
    lit += .30*smoothstep(.95, 1., r)*body*(.4 + .6*band);
    lit *= mix(1., .25 + 1.5*seed.x*seed.x, .75);
    lit = mix(lit, .22 + .85*seed.x*seed.x, fling);
    // At rest the tail is only a few motes. On the move they are all the way back along it.
    if (M.x > .5 && body < .5) lit = mix(lit*(1. - .35*loose), .75*(1. - seed.y), loose*clamp(length(c - S.xy)/(S.z*.8), 0., 1.));
    float gap = P.z >= 1. ? 1. : smoothstep(.0, .03, P.z - fract(.25 - a/TAU));
    lit *= mix(.1, 1., gap)*(1. - .45*loose*body);
    run = (vec2(-dir.y, dir.x)*.8 + dir*slow*.9)*(body > .5 ? 1.1 : .9)/ppm*(.5 + lit) + go*(body > .5 ? .006 : max(.012*loose, .026*fling));
    return vec4(p, M.y*lit, clamp(1. - band + .5*loose, 0., 1.));
  }
  void main(){
    int g = int(seat.x);
    vec4 C = crew[g], K = rank[g];
    // Asleep: nothing to draw, and nothing to work out.
    if (mood[int(C.x)].y + mood[int(C.y)].y <= 0.) { gl_Position = vec4(2., 2., 2., 1.); return; }
    vec2 ra, rb, ca, cb;
    float ua, ub;
    vec4 a = place(int(C.x), seat.y*K.y + K.x, K.y*${GROUP}., ra, ca, ua);
    if (C.z > 0.) {
      vec4 b = place(int(C.y), seat.y*K.w + K.z, K.w*${GROUP}., rb, cb, ub);
      // It turns into the new shape, it does not cut across itself: round the middle the short way, while the middle
      // moves. The side that faces the new place leaves first, so that the ring peels off and closes.
      vec2 way = cb - ca;
      float far = length(way), la = length(a.xy), lb = length(b.xy);
      float aa = atan(a.y, a.x), turn = atan(b.y, b.x) - aa;
      turn -= TAU*floor(turn/TAU + .5);
      float face = far > 1. ? .5 - .5*dot(a.xy, way)/(far*max(la, .01)) : .3*seed.x;
      float f = clamp(C.z*1.6 - .6*face, 0., 1.); f = f*f*(3. - 2.*f);
      float bow = sin(f*3.1416), n = aa + turn*f;
      vec2 d = vec2(cos(n), sin(n)), side = vec2(-d.y, d.x);
      float R = mix(la, lb, f)*(1. - .35*bow*step(1., far));
      ca += way*f + vec2(-way.y, way.x)*.10*bow;
      ra = mix(ra, rb, f) + bow*(way*.05 + side*turn*R*.05 + d*(lb - la)*.06);
      ua = mix(ua, ub, f);
      a = vec4(d*R, mix(a.zw, b.zw, f));
      a.z = mix(a.z, .75*max(mood[int(C.y)].y, .5), bow*.6);
    }
    a.xy += ca;
    vec4 p = projectionMatrix*modelViewMatrix*vec4(a.x, ua, -a.y, 1.);
    float wide = C.w*(.5 + .7*seed.y*seed.y)*(.7 + .5*a.z);
    vec2 run = ra*ppm;
    float len = min(length(run), 26.);
    vec2 h = len > .01 ? normalize(run) : vec2(1., 0.);
    stretch = len/wide;
    float soft = wide*2.1;
    vec2 o = h*position.x*(len + soft) + vec2(-h.y, h.x)*position.y*soft;
    q = vec2(position.x*(len + soft)/soft, position.y)*2.1;
    p.xy += o*2./res*p.w;
    gl_Position = p;
    vec3 deep = vec3(.15,.16,.92), blue = vec3(.07,.50,1.), pale = vec3(.55,.94,1.);
    vec3 c = mix(blue, deep, a.w*.85);
    c = mix(c, pale, smoothstep(.55, 1.2, a.z));
    tint = vec4(c, clamp(a.z*.85, 0., 1.25)/(1. + .05*len));
  }`;

const light = /* glsl */`
  precision highp float;
  varying vec2 q;
  varying vec4 tint;
  varying float stretch;
  void main(){
    float d = length(vec2(max(0., abs(q.x) - stretch), q.y));
    float core = 1. - smoothstep(.55, 1.05, d), halo = exp(-2.2*d*d)*.34*(1. - smoothstep(1.5, 2.1, d));
    float a = tint.a*(core + halo);
    if (a < .004) discard;
    gl_FragColor = vec4(tint.rgb*a + vec3(.25,.3,.3)*core*smoothstep(.95, 1.4, tint.a), a*.55);
  }`;

// The skin between the grains. Hardly there: enough to make them one animal, and to darken what is under it.
const skinAt = /* glsl */`
  attribute float slot;
  uniform vec4 shape[${SLOTS}], mood[${SLOTS}];
  uniform float rise[${SLOTS}], high[${SLOTS}];
  varying vec2 q; varying vec4 m; varying float hole, thin;
  void main(){
    int s = int(slot);
    vec4 S = shape[s], M = mood[s];
    q = position.xy*1.25; m = M; hole = S.w; thin = rise[s] > 2. ? .42 : 1.;
    if (M.y <= 0.) { gl_Position = vec4(2.,2.,2.,1.); return; }
    vec2 p = S.xy + q*S.z*(1. - M.z*.3);
    gl_Position = projectionMatrix*modelViewMatrix*vec4(p.x, high[s] + rise[s]*(.9 - min(1.1, dot(q,q))*(1.05 + .25*M.z)), -p.y, 1.);
  }`;
const skin = /* glsl */`
  precision highp float;
  uniform float t;
  varying vec2 q; varying vec4 m; varying float hole, thin;
  void main(){
    float r = length(q), a = atan(q.y, q.x), body = 1. - smoothstep(.45, .8, hole);
    float slow = sin(3.*a + t*1.1 - r*4.), rim = 1. + (.03*slow + .02*sin(5.*a - t*1.9 + r*7.))*m.w;
    float e = r/rim;
    float in1 = 1. - smoothstep(.96, 1.01, e), hollow = smoothstep(hole*.72, hole*1.15, e);
    float band = .5 + .5*sin(e*19. - t*2.3 + 1.6*sin(a*3. + t*.37) + 1.2*slow);
    float ribs = pow(.5 + .5*sin(a*18. + 1.5*slow + e*2.), 6.);
    float edge = exp(-(e - .975)*(e - .975)*3086.);
    vec3 c = mix(vec3(.05,.10,.55), vec3(.06,.42,.95), band);
    float glow = in1*hollow*(.04 + .26*band*band*band + .07*ribs*e*e)*body + edge*mix(.16, .30, body)*max(1., m.y*m.y)
      + exp(-7.*max(0., e - 1.))*step(1., e)*.10*(1. - smoothstep(1.1, 1.24, e));
    float shade = in1*hollow*.5*body*thin;
    gl_FragColor = vec4(c*glow*m.y, shade*m.y);
  }`;

// The heart: on the pixel of the hand, always, and the only white thing in it.
const heartAt = /* glsl */`
  uniform vec2 hand, res; uniform float heart; varying vec2 q;
  void main(){ q = position.xy*14.; gl_Position = vec4(hand + q*heart*2./res, -1., 1.); }`;
const heartOf = /* glsl */`
  precision highp float; varying vec2 q;
  void main(){ float d = length(q), c = 1. - smoothstep(2.5, 3.6, d), h = exp(-.16*d*d*.5)*.55*(1.-smoothstep(10.,14.,d));
    gl_FragColor = vec4(vec3(.93,.99,1.)*c + vec3(.2,.65,1.)*h*(1.-c), c); }`;

export function createBell() {
  const u = { res: { value: new T.Vector2() }, t: { value: 0 }, ppm: { value: 1 }, hand: { value: new T.Vector2() }, heart: { value: 1 } };
  for (const [name, n] of [['shape', SLOTS], ['mood', SLOTS], ['pull', SLOTS], ['crew', GROUPS], ['rank', GROUPS], ['trail', TRAIL]])
    u[name] = { value: Array.from({ length: n }, () => new T.Vector4()) };
  u.grow = { value: new Float32Array(SLOTS) };
  u.rise = { value: new Float32Array(SLOTS) };
  u.high = { value: new Float32Array(SLOTS) };
  const make = (vertexShader, fragmentShader) => new T.ShaderMaterial({ vertexShader, fragmentShader, uniforms: u, transparent: true,
    depthTest: false, depthWrite: false, toneMapped: false, blending: T.CustomBlending, blendSrc: T.OneFactor, blendDst: T.OneMinusSrcAlphaFactor });
  const quad = new T.PlaneGeometry(2, 2), sheet = new T.PlaneGeometry(2, 2, 18, 18), grains = new T.InstancedBufferGeometry().copy(quad), plates = new T.InstancedBufferGeometry().copy(sheet);
  const seat = new Float32Array(GROUPS * GROUP * 2), seed = new Float32Array(GROUPS * GROUP * 4);
  const hash = (i, k) => { const v = Math.sin(i * 12.9898 + k * 78.233) * 43758.5453; return v - Math.floor(v); };
  for (let i = 0; i < GROUPS * GROUP; i++) {
    seat[i * 2] = Math.floor(i / GROUP); seat[i * 2 + 1] = i % GROUP;
    for (let k = 0; k < 4; k++) seed[i * 4 + k] = hash(i, k + 1);
  }
  grains.setAttribute('seat', new T.InstancedBufferAttribute(seat, 2));
  grains.setAttribute('seed', new T.InstancedBufferAttribute(seed, 4));
  plates.setAttribute('slot', new T.InstancedBufferAttribute(Float32Array.from({ length: SLOTS }, (_, i) => i), 1));
  plates.instanceCount = SLOTS;
  grains.instanceCount = GROUPS * GROUP;
  const group = new T.Group();
  const parts = [[plates, skinAt, skin], [grains, grain, light], [quad, heartAt, heartOf]].map(([g, v, f], i) => {
    const m = new T.Mesh(g, make(v, f));
    m.frustumCulled = false; m.renderOrder = 900 + i;
    group.add(m);
    return m;
  });
  const crew = Array.from({ length: GROUPS }, () => ({ from: 0, to: 0, way: 0 }));
  let clock = 0, fresh = true;
  return {
    mesh: group, crew,
    /** The ground moved under the hand, or under the hull: where they have been moves with it. */
    shift(hx, hy, ux = hx, uy = hy) { for (const p of u.trail.value) { p.x += hx; p.y += hy; p.z += ux; p.w += uy; } },
    /**
     * rings: up to eight of { x, y, r, hole, at, light, draw, ripple, sx, sy, whole, spin, grow, rise, high } in metres.
     * parts: how many groups each ring wants, in the order of the rings. Whoever has to move swims there.
     */
    update({ t, dt, hand, hull, rings, wants, ppm, size = 1.25, swim = 0.34, heart = 1 }, width, height) {
      u.res.value.set(width, height); u.t.value = t; u.ppm.value = ppm; u.heart.value = heart;
      u.hand.value.set(hand.nx, hand.ny);
      const trail = u.trail.value;
      if (fresh) for (const p of trail) p.set(hand.x, hand.y, hull.x, hull.y);
      for (clock += dt; clock >= TRAIL_DT; clock -= TRAIL_DT) {
        const last = trail.pop();
        trail.unshift(last.copy(trail[0]));
      }
      trail[0].set(hand.x, hand.y, hull.x, hull.y);
      rings.forEach((q, i) => {
        u.shape.value[i].set(q.x, q.y, q.r, q.hole ?? 0.8);
        u.grow.value[i] = q.grow ?? 0;
        u.rise.value[i] = q.rise ?? 0;
        u.high.value[i] = q.high ?? 0;
        u.mood.value[i].set(q.at ?? FREE, q.light ?? 1, q.draw ?? 0, q.ripple ?? 1);
        u.pull.value[i].set(q.sx ?? 0, q.sy ?? 0, q.whole ?? 1, q.spin ?? 0.12);
      });
      for (let i = rings.length; i < SLOTS; i++) u.mood.value[i].set(0, 0, 0, 0);
      staff(crew, wants, fresh);
      const before = new Array(SLOTS).fill(0), after = new Array(SLOTS).fill(0);
      for (const c of crew) { before[c.from]++; after[c.to]++; }
      const a = new Array(SLOTS).fill(0), b = new Array(SLOTS).fill(0);
      crew.forEach((c, i) => {
        if (c.from !== c.to) { c.way += dt / swim; if (c.way >= 1) { c.from = c.to; c.way = 0; } }
        u.crew.value[i].set(c.from, c.to, c.way, size);
        u.rank.value[i].set(a[c.from]++, Math.max(1, before[c.from]), b[c.to]++, Math.max(1, after[c.to]));
      });
      fresh = false;
    },
    dispose() { for (const m of parts) { m.geometry.dispose(); m.material.dispose(); } },
  };
}

// Send as few as it takes. One that is under way finishes first.
export function staff(crew, wants, now = false) {
  const have = wants.map(() => 0);
  for (const c of crew) have[c.to] = (have[c.to] ?? 0) + 1;
  for (let s = 0; s < wants.length; s++) {
    for (const c of crew) {
      if (have[s] >= wants[s]) break;
      if (c.way || have[c.to] <= (wants[c.to] ?? 0)) continue;
      have[c.to]--; have[s]++;
      c.to = s;
      if (now) c.from = s;
    }
  }
}
