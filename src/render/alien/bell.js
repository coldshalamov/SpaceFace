// The alien. It is the pointer, the ring round what you chose, the ring you throw and, when it is whole, the bell
// that carries you. One body of grains, always round, always moving: a jellyfish that learned to be a cursor.
//
// The grains are packed like a sunflower head. Turn the packing by a hair and every spiral in it flows into another
// one. All of that is worked out on the graphics chip: the caller only says which rings there are, and who goes where.
import * as T from 'three';
import { surface, skirtAt, skirt } from './mantle.js';

export const GROUP = 192, GROUPS = 40, SLOTS = 8, TRAIL = 32, TRAIL_DT = 1 / 60;
export const FREE = 0, AT_HAND = 1, AT_HULL = 2;

export const FLIGHT_GROUPS = 128, FLIGHT_SLOTS = 160;
const grain = batch => /* glsl */`
  precision highp float;
  attribute vec2 seat;   // group, place in the group
  attribute vec4 seed;
  attribute vec4 word;   // place in the word, which way its edge runs, how near the edge
  uniform vec4 page;     // the word: middle and half its width on the glass, seconds since it began
  uniform float hold;
  uniform vec2 res;
  uniform float t, ppm;
  #ifdef FLIGHT
  uniform highp sampler2D book;
  ${surface}
  vec4 readAt(int i, int j){ return texelFetch(book, ivec2(j,i), 0); }
  #else
  uniform vec4 shape[${SLOTS}]; // centre, radius, hole
  uniform vec4 mood[${SLOTS}];  // anchor, light, draw (how far the bell has drawn in), ripple
  uniform vec4 pull[${SLOTS}];  // which way it is stretched, whole (1: no gaps), spin
  uniform float grow[${SLOTS}]; // metres a second it opens with: a thrown ring
  uniform float rise[${SLOTS}]; // how high the bell stands over its rim
  uniform float high[${SLOTS}]; // and how high the rim itself hangs
  uniform vec4 crew[${GROUPS}]; // from, to, how far on the way, size
  uniform vec4 rank[${GROUPS}]; // place among those of its ring, and how many they are: before, after
  #endif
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
    #ifdef FLIGHT
    vec4 S = readAt(s,0), M = readAt(s,1), P = readAt(s,2), D = readAt(s,3), A = readAt(s,4);
    float height = D.y, base = D.z, speed = 0.;
    #else
    vec4 S = shape[s], M = mood[s], P = pull[s];
    float height = rise[s], base = high[s], speed = grow[s];
    #endif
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
    up = height*(.9 - r*r*(1.05 + .25*M.z) + bend*2. + (.16*seed.w - .08))*(1. + .5*close) + base;
    // Loose ones: a few that never quite keep up.
    float loose = step(body > .5 ? .9 : .72, seed.z);
    p *= 1. + loose*(body > .5 ? 1. : .5 - 1.1*step(.5, seed.x))*(.10 + .25*seed.w)*(.6 + .4*sin(t*2. + seed.x*40.));
    float l = length(P.xy);
    if (l > .001) { vec2 h = P.xy/l; p += h*dot(p,h)*l - vec2(-h.y,h.x)*dot(p,vec2(-h.y,h.x))*l*.45; }
    float fling = clamp(speed/90., 0., 1.);
    vec2 go = dir*speed*(.35 + seed.w);
    p -= dir*speed*.05*seed.w*seed.w;
    c = S.xy;
    if (M.x > .5) {
      // The middle is with you now. The rim hears of it a moment later, and the loose ones later still.
      float late = body > .5 ? .02 + .17*e*e + loose*(.12 + .3*seed.y) + .03*seed.x*e : loose*(.05 + .44*seed.y);
      // However fast you go, it is never torn off: its tail is as long as it is wide.
      vec2 home = then(0., M.x);
      c = then(late, M.x) - home;
      vec2 before = then(late + .034, M.x) - home;
      float most = S.z*(body > .5 ? .9 : 6.);
      c *= most/(most + length(c));
      before *= most/(most + length(before));
      // Its streak is how it moves within the animal: what flies along with you stands still.
      go = (c - before)/.034;
      c += home;
    }
    // Bands of light going out through it, bent as they go.
    float calm = height > 2. ? .38 : 1.;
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
    #ifdef FLIGHT
    lit *= gap;
    if (s >= 8 && D.w != 4.) {
      float angle = TAU*fract(a/TAU);
      if (D.w == 5.) angle = TAU*fract(n + (seed.y<.5 ? -1. : 1.)*t*.19);
      float depth = .095*(1.-e) + loose*(.045+.25*seed.w)*(.68+.32*sin(t*3.+seed.x*42.));
      float weight;
      p = mantle(angle,depth,S,M,P,D,A,up,weight);
      lit *= weight*(1.26-.82*loose);
      run = vec2(-dir.y,dir.x)*(.55+seed.y*1.5)/ppm;
      if (D.w == 7.) run -= dir*(.6 + 2.4*A.x)*seed.w/ppm;
      if (D.w == 1.) {
        run += dir*loose*seed.z*2.4/ppm;
        if (D.x > 0. && loose > .5) {
          // Torn grains hang above the plates as the front runs on.
          float lag = seed.w*seed.w;
          p *= 1.-.24*lag;
          up += 11.*sin(3.14159*lag);
          lit *= 1.3-lag;
        }
      }
    } else if (D.w == 4.) {
      float f = fract(n + t*.28), wave = sin(f*3.14159);
      vec2 side = vec2(-A.y,A.x)/max(.01,length(A.xy));
      p = A.xy*f + side*wave*(A.z*length(A.xy) + sin(f*17. - t*6.)*(seed.x-.5)*4./ppm);
      up += A.w*f;
      run = A.xy*.012;
      lit *= .35 + .65*wave;
    }
    #endif
    return vec4(p, M.y*lit, clamp(1. - band + .5*loose, 0., 1.));
  }
  void main(){
    int g = int(seat.x);
    #ifdef FLIGHT
    vec4 C = readAt(g,5), K = readAt(g,6);
    float dest = readAt(int(C.y),1).y;
    if (readAt(int(C.x),1).y + dest <= 0.) { gl_Position = vec4(2.,2.,2.,1.); return; }
    #else
    float dest = mood[int(crew[g].y)].y;
    vec4 C = crew[g], K = rank[g];
    // Asleep: nothing to draw, and nothing to work out.
    if (mood[int(C.x)].y + mood[int(C.y)].y <= 0.) { gl_Position = vec4(2., 2., 2., 1.); return; }
    #endif
    vec2 ra, rb, ca, cb;
    float ua, ub;
    vec4 a = place(int(C.x), seat.y*K.y + K.x, K.y*${batch}., ra, ca, ua);
    if (C.z > 0.) {
      vec4 b = place(int(C.y), seat.y*K.w + K.z, K.w*${batch}., rb, cb, ub);
      // It turns into the new shape, it does not cut across itself: round the middle the short way, while the middle
      // moves. The side that faces the new place leaves first, so that the ring peels off and closes.
      vec2 way = cb - ca;
      float far = length(way), la = length(a.xy), lb = length(b.xy);
      float aa = atan(a.y, a.x), turn = atan(b.y, b.x) - aa;
      turn -= TAU*floor(turn/TAU + .5);
      float face = far > 1. ? .5 - .5*dot(a.xy, way)/(far*max(la, .01)) : .3*seed.x;
      float progress = C.z;
      #ifdef FLIGHT
      bool home = C.x >= 8. && (C.y < 2. || C.y == 6.);
      bool last = C.w < 0. && seat.y < 3.;
      if (C.w < 0.) {
        float delay = .53+.069*seat.y;
        progress = last ? clamp((C.z-delay)/.32,0.,1.) : min(1.,C.z*1.75);
        C.w = abs(C.w);
      }
      #endif
      float f = clamp(progress*1.6 - .6*face, 0., 1.); f = f*f*(3. - 2.*f);
      #ifdef FLIGHT
      if (last) f = progress*progress;
      #endif
      float bow = sin(f*3.1416), n = aa + turn*f;
      vec2 d = vec2(cos(n), sin(n)), side = vec2(-d.y, d.x);
      float R = mix(la, lb, f)*(1. - .35*bow*step(1., far));
      ca += way*f + vec2(-way.y, way.x)*.10*bow;
      ra = mix(ra, rb, f) + bow*(way*.05 + side*turn*R*.05 + d*(lb - la)*.06);
      ua = mix(ua, ub, f);
      a = vec4(d*R, mix(a.zw, b.zw, f));
      a.z = mix(a.z, .75*max(dest, .5), bow*.6);
      #ifdef FLIGHT
      if (home) a.z = max(a.z,(last ? 1.65 : .48)*smoothstep(.01,.15,1.-f));
      if (last) { C.w *= 1.65; ra += way*.042*f; }
      #endif
    }
    a.xy += ca;
    vec4 p = projectionMatrix*modelViewMatrix*vec4(a.x, ua, -a.y, 1.);
    float wide = abs(C.w)*(.5 + .7*seed.y*seed.y)*(.7 + .5*a.z);
    #ifdef FLIGHT
    if (C.x >= 8. || C.y >= 8.) wide *= 1.03 + .52*seed.z;
    #endif
    vec2 run = ra*ppm;
    float len = min(length(run), 13.);
    vec2 h = len > .01 ? normalize(run) : vec2(1., 0.);
    stretch = len/wide;
    float soft = wide*2.1;
    vec2 o = h*position.x*(len + soft) + vec2(-h.y, h.x)*position.y*soft;
    q = vec2(position.x*(len + soft)/soft, position.y)*2.1;
    p.xy += o*2./res*p.w;
    // It writes. They leave from the left, fly as a shoal, and then run on along the edges of the letters.
    float spell = 0.;
    if (page.w > 0. && word.w >= 0.) {
      vec2 from = p.xy/p.w, to = page.xy + word.xy*page.z*vec2(1., res.x/res.y);
      float late = .28*(word.x + 1.) + .35*seed.x, s0 = (page.w - late)/1.05;
      float off = clamp((page.w - hold - .5*seed.y - .2*abs(word.x))/.8, 0., 1.);
      float f0 = clamp(s0, 0., 1.), f1 = clamp(s0 + .035, 0., 1.);
      f0 = f0*f0*(3. - 2.*f0); f1 = f1*f1*(3. - 2.*f1);
      vec2 way = to - from, bow = vec2(-way.y, way.x)*(.55*(seed.w - .5) + .22) + vec2(.05*sin(seed.z*40.), .06*cos(seed.x*40.));
      vec2 w0 = mix(from, to, f0) + bow*sin(f0*3.1416), w1 = mix(from, to, f1) + bow*sin(f1*3.1416);
      off = off*off*(3. - 2.*off);
      spell = smoothstep(0., .12, f0)*(1. - off);
      float there = smoothstep(.93, 1., f0), run0 = sin(word.x*9. + word.y*14. - t*2.6);
      vec2 along = vec2(cos(word.z), sin(word.z));
      w0 += along*(.9*sin(t*1.3 + seed.w*6.28))*1.6/res*there;
      vec2 fly = (w1 - w0)*res*.5*(1. - there) + along*(1.4 + 2.2*word.w)*there;
      float l = min(length(fly), 22.), fat = (1.25 + .8*seed.y)*(1. - .2*word.w)*res.y/1080.;
      vec2 hh = l > .01 ? normalize(fly) : vec2(1., 0.);
      float sft = fat*2.1;
      vec2 oo = hh*position.x*(l + sft) + vec2(-hh.y, hh.x)*position.y*sft;
      vec2 at = mix(from, w0, 1. - off);
      if (spell > .5) { q = vec2(position.x*(l + sft)/sft, position.y)*2.1; stretch = l/fat; o = oo; }
      p = vec4((at + o*2./res)*p.w, p.zw);
      a.z = mix(a.z, (.42 + .55*seed.x*seed.x)*(1. - word.w) + .74*word.w + .55*pow(.5 + .5*run0, 4.), spell);
      a.w = mix(a.w, .5*(1. - word.w)*seed.y, spell);
      len = mix(len, 0., spell);
    }
    gl_Position = p;
    vec3 deep = vec3(.15,.16,.92), blue = vec3(.07,.50,1.), pale = vec3(.55,.94,1.);
    #ifdef FLIGHT
    deep = vec3(.035,.24,.95);
    #endif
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
  #ifdef FLIGHT
  ${skirtAt}
  #endif
  attribute float slot;
  uniform vec4 shape[${SLOTS}], mood[${SLOTS}];
  uniform float rise[${SLOTS}], high[${SLOTS}];
  varying vec2 q; varying vec4 m; varying float hole, thin;
  void main(){
    int s = int(slot);
    #ifdef FLIGHT
    fold = vec4(0.);
    if (s >= 8) { spread(s); return; }
    #endif
    vec4 S = shape[s], M = mood[s];
    q = position.xy*1.25; m = M; hole = S.w; thin = rise[s] > 2. ? .42 : 1.;
    if (M.y <= 0.) { gl_Position = vec4(2.,2.,2.,1.); return; }
    vec2 p = S.xy + q*S.z*(1. - M.z*.3);
    gl_Position = projectionMatrix*modelViewMatrix*vec4(p.x, high[s] + rise[s]*(.9 - min(1.1, dot(q,q))*(1.05 + .25*M.z)), -p.y, 1.);
  }`;
const skin = /* glsl */`
  precision highp float;
  uniform float t;
  #ifdef FLIGHT
  ${skirt}
  #endif
  varying vec2 q; varying vec4 m; varying float hole, thin;
  void main(){
    #ifdef FLIGHT
    if (fold.w > .5) { gl_FragColor = film(); return; }
    #endif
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

export function createBell(flight = false) {
  const slots = flight ? FLIGHT_SLOTS : SLOTS, count = flight ? FLIGHT_GROUPS : GROUPS;
  const batch = GROUP * GROUPS / count;
  const u = { page: { value: new T.Vector4() }, hold: { value: 1e3 }, res: { value: new T.Vector2() }, t: { value: 0 }, ppm: { value: 1 }, hand: { value: new T.Vector2() }, heart: { value: 1 } };
  for (const [name, n] of [['shape', SLOTS], ['mood', SLOTS], ['pull', SLOTS], ['crew', GROUPS], ['rank', GROUPS], ['trail', TRAIL]])
    u[name] = { value: Array.from({ length: n }, () => new T.Vector4()) };
  // Five texels per ring and two per group, independent of vertex uniform limits.
  const data = flight ? new Float32Array(slots * 28) : null;
  if (flight) u.book = { value: new T.DataTexture(data, 7, slots, T.RGBAFormat, T.FloatType) };
  if (flight) {
    const dents = new T.DataTexture(new Uint8Array(128*3),128,3,T.RedFormat);
    dents.wrapS = T.RepeatWrapping;
    dents.minFilter = dents.magFilter = T.LinearFilter;
    dents.needsUpdate = true;
    u.dents = { value:dents };
    const loops = new T.DataTexture(new Float32Array(96*7*2),96,7,T.RGFormat,T.FloatType);
    loops.needsUpdate = true;
    u.loops = { value:loops };
  }
  u.grow = { value: new Float32Array(SLOTS) };
  u.rise = { value: new Float32Array(SLOTS) };
  u.high = { value: new Float32Array(SLOTS) };
  const make = (vertexShader, fragmentShader) => new T.ShaderMaterial({ vertexShader, fragmentShader, uniforms: u, transparent: true,
    depthTest: false, depthWrite: false, toneMapped: false, blending: T.CustomBlending, blendSrc: T.OneFactor, blendDst: T.OneMinusSrcAlphaFactor });
  const quad = new T.PlaneGeometry(2, 2), sheet = new T.PlaneGeometry(2, 2, flight ? 96 : 18, flight ? 3 : 18), grains = new T.InstancedBufferGeometry().copy(quad), plates = new T.InstancedBufferGeometry().copy(sheet);
  const seat = new Float32Array(GROUPS * GROUP * 2), seed = new Float32Array(GROUPS * GROUP * 4);
  const hash = (i, k) => { const v = Math.sin(i * 12.9898 + k * 78.233) * 43758.5453; return v - Math.floor(v); };
  for (let i = 0; i < GROUPS * GROUP; i++) {
    seat[i * 2] = Math.floor(i / batch); seat[i * 2 + 1] = i % batch;
    for (let k = 0; k < 4; k++) seed[i * 4 + k] = hash(i, k + 1);
  }
  grains.setAttribute('seat', new T.InstancedBufferAttribute(seat, 2));
  grains.setAttribute('seed', new T.InstancedBufferAttribute(seed, 4));
  const word = new T.InstancedBufferAttribute(new Float32Array(GROUPS * GROUP * 4).fill(-1), 4);
  grains.setAttribute('word', word);
  plates.setAttribute('slot', new T.InstancedBufferAttribute(Float32Array.from({ length: slots }, (_, i) => i), 1));
  plates.instanceCount = SLOTS;
  grains.instanceCount = GROUPS * GROUP;
  const group = new T.Group();
  const flag = flight ? '#define FLIGHT\n' : '';
  const parts = [[plates, flag + skinAt, flag + skin], [grains, flag + grain(batch), light], [quad, heartAt, heartOf]].map(([g, v, f], i) => {
    const m = new T.Mesh(g, make(v, f));
    if (flight) {
      // Ribbons turn back over themselves. One pass sees both faces.
      if (i === 0) { m.material.side = T.DoubleSide; m.material.forceSinglePass = true; }
      m.userData.presentationRole = 'target-instrument';
      m.userData.spacefaceOpeningImmediateFirstUse = true;
    }
    m.frustumCulled = false; m.renderOrder = 900 + i;
    group.add(m);
    return m;
  });
  const crew = Array.from({ length: count }, () => ({ from: 0, to: 0, way: 0 }));
  const returning = new Set();
  let clock = 0, fresh = true;
  return {
    mesh: group, crew,
    /** What it can write: a picture with a clear ground. One in nine stays behind with you. */
    learn(image) {
      const w = 1024, h = Math.round(w * image.naturalHeight / image.naturalWidth), c = document.createElement('canvas');
      c.width = w; c.height = h + 8;
      const g = c.getContext('2d', { willReadFrequently: true });
      g.drawImage(image, 0, 4, w, h);
      const sharp = g.getImageData(0, 0, w, h + 8).data;
      g.clearRect(0, 0, w, h + 8); g.filter = 'blur(5px)'; g.drawImage(image, 0, 4, w, h);
      const soft = g.getImageData(0, 0, w, h + 8).data, on = (d, x, y) => d[(y * w + x) * 4 + 3] || 0;
      const edge = [], body = [];
      for (let y = 1; y < h + 7; y++) for (let x = 1; x < w - 1; x++) if (on(sharp, x, y) > 127) (on(soft, x, y) < 205 ? edge : body).push(y * w + x);
      for (let i = 0; i < GROUPS * GROUP; i++) {
        if (i % 9 === 4) continue;
        const rim = i % 9 < 3, from = rim ? edge : body, k = from[Math.floor((i * 0.61803399 + 0.1 * seed[i * 4]) % 1 * from.length)];
        const x = k % w, y = (k - x) / w, dx = on(soft, x + 1, y) - on(soft, x - 1, y), dy = on(soft, x, y + 1) - on(soft, x, y - 1);
        word.setXYZW(i, (x + seed[i * 4 + 1]) / w * 2 - 1, (h / 2 + 4 - y - seed[i * 4 + 2]) / w * 2, rim ? Math.atan2(dx, dy) : 0, rim ? 1 : 0);
      }
      word.needsUpdate = true;
    },
    /** On the glass, -1..1: the middle and half the width. since: seconds since it began to write, 0 for not. */
    write(x, y, half, since, hold = 4) { u.page.value.set(x, y, half, since); u.hold.value = hold; },
    /** The ground moved under the hand, or under the hull: where they have been moves with it. */
    shift(hx, hy, ux = hx, uy = hy) { for (const p of u.trail.value) { p.x += hx; p.y += hy; p.z += ux; p.w += uy; } },
    /**
     * rings: eight skin slots plus flight grain slots of { x, y, r, hole, at, light, draw, ripple, sx, sy, whole, spin, grow, rise, high } in metres.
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
      if (flight) plates.instanceCount = SLOTS;
      rings.forEach((q, i) => {
        if (flight) {
          const j = i * 28;
          data[j] = q.x; data[j+1] = q.y; data[j+2] = q.r; data[j+3] = q.hole ?? .9;
          data[j+4] = q.at || 0; data[j+5] = q.light; data[j+6] = q.draw || 0; data[j+7] = q.ripple ?? .5;
          data[j+8] = q.sx || 0; data[j+9] = q.sy || 0; data[j+10] = q.whole ?? 1; data[j+11] = q.spin ?? .35;
          if (q.profile && wants[i]) {
            u.dents.value.image.data.set(q.profile,(q.lane-1)*128);
            u.dents.value.needsUpdate = true;
          }
          if (q.band && wants[i]) {
            u.loops.value.image.data.set(q.band,(q.lane-1)*192);
            u.loops.value.needsUpdate = true;
          }
          data[j+12] = q.mode===5 && !q.band ? 0 : q.lane || 0; data[j+13] = q.rise || 0; data[j+14] = q.high || 0; data[j+15] = q.mode || 0;
          data[j+16] = q.a || 0; data[j+17] = q.b || 0; data[j+18] = q.c || 0; data[j+19] = q.d || 0;
          if (i >= SLOTS) {
            if (wants[i] && q.mode !== 4) plates.attributes.slot.setX(plates.instanceCount++,i);
            return;
          }
        }
        u.shape.value[i].set(q.x, q.y, q.r, q.hole ?? 0.8);
        u.grow.value[i] = q.grow ?? 0;
        u.rise.value[i] = q.rise ?? 0;
        u.high.value[i] = q.high ?? 0;
        const skinLight = flight ? q.light * (q.whole < .999 ? .08 : 1) : q.light ?? 1;
        u.mood.value[i].set(q.at ?? FREE, skinLight, q.draw ?? 0, q.ripple ?? 1);
        u.pull.value[i].set(q.sx ?? 0, q.sy ?? 0, q.whole ?? 1, q.spin ?? 0.12);
      });
      for (let i = rings.length; i < SLOTS; i++) u.mood.value[i].set(0, 0, 0, 0);
      // Seed the thrown plate from the hand before the sleeping reserve
      // can take the entire job. The rest of the groups follow as usual.
      if (flight && !fresh) {
        const plate = rings.findIndex((q,i)=>q.fromHand && wants[i]);
        if (plate>=0 && !crew.some(c=>c.to===plate)) {
          let send = Math.min(wants[plate], crew.filter(c=>c.to===0).length-wants[0]);
          for (const c of crew) if (send>0 && c.to===0 && !c.way) { c.to=plate; send--; }
        }
      }
      staff(crew, wants, fresh);
      if (flight) {
        for (let i=8;i<slots;i++) if (wants[i]) returning.delete(rings[i].family);
      }
      if (flight) for (const c of crew) {
        if (c.from === c.to) continue;
        const family = rings[c.from].family;
        if (!c.way && family && c.to<8 && swim>.1 && !returning.has(family)
          && !rings.some((q,i)=>q.family===family && wants[i])) {
          returning.add(family);
          c.late = true;
        }
        c.way += dt / (c.late ? .49 : rings[c.to].arrive ?? swim);
        if (c.way >= 1) { c.from = c.to; c.way = 0; c.late = false; }
      }
      const before = new Array(slots).fill(0), after = new Array(slots).fill(0);
      for (const c of crew) { before[c.from]++; after[c.to]++; }
      const a = new Array(slots).fill(0), b = new Array(slots).fill(0);
      crew.forEach((c, i) => {
        if (flight) {
          const j = i * 28 + 20;
          data[j] = c.from; data[j+1] = c.to; data[j+2] = c.way; data[j+3] = c.late ? -size : size;
          data[j+4] = a[c.from]++; data[j+5] = before[c.from]; data[j+6] = b[c.to]++; data[j+7] = after[c.to];
          return;
        }
        if (c.from !== c.to) { c.way += dt / swim; if (c.way >= 1) { c.from = c.to; c.way = 0; } }
        u.crew.value[i].set(c.from, c.to, c.way, size);
        u.rank.value[i].set(a[c.from]++, Math.max(1, before[c.from]), b[c.to]++, Math.max(1, after[c.to]));
      });
      if (flight) { u.book.value.needsUpdate = true; plates.attributes.slot.needsUpdate = true; }
      fresh = false;
    },
    dispose() { u.book?.value.dispose(); u.dents?.value.dispose(); u.loops?.value.dispose(); for (const m of parts) { m.geometry.dispose(); m.material.dispose(); } },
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
