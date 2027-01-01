// The alien on its own, over a real picture of the game. /tools/bell-bench.html
// Move the mouse. 1 chooses the thing in the middle, 2 throws a ring, 3 hooks, 4 whole or small.
import * as T from 'three';
import { AT_HAND, AT_HULL, createBell } from '../src/render/alien/bell.js';

const canvas = document.getElementById('view'), renderer = new T.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
renderer.autoClear = false;
const params = new URLSearchParams(location.search), H = +(params.get('height') || 150), FOV = 50;
const scene = new T.Scene(), camera = new T.PerspectiveCamera(FOV, 1, 1, 900), back = new T.Scene();
camera.up.set(0, 0, -1); camera.position.set(0, H, 0); camera.lookAt(0, 0, 0);
const bell = createBell();
scene.add(bell.mesh);
const plate = new T.Mesh(new T.PlaneGeometry(2, 2), new T.MeshBasicMaterial({ color: 0x0b0d10, depthTest: false }));
back.add(plate);
const flat = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1);
if (params.get('back')) new T.TextureLoader().load(params.get('back'), x => { x.colorSpace = T.SRGBColorSpace; plate.material.map = x; plate.material.color.set(0xffffff); plate.material.needsUpdate = true; });
let W, V, ppm;
function size() {
  W = innerWidth; V = innerHeight;
  renderer.setSize(W, V, false);
  camera.aspect = W / V; camera.updateProjectionMatrix(); camera.updateMatrixWorld();
  ppm = V / (2 * H * Math.tan(FOV * Math.PI / 360));
}
addEventListener('resize', size); size();
const ease = v => { v = Math.min(1, Math.max(0, v)); return v * v * (3 - 2 * v); };
const s = { hand: { x: 0, y: 0 }, hull: { x: -20, y: 0, vx: 0, vy: 0 }, prey: { x: 34, y: 10, r: 9 }, chosen: false, hooked: false, whole: 0, big: false, thrust: 0, draw: 0, drawn: 0, wave: -9, t: 0 };
globalThis.S = s;
// One step of the whole animal from what the game knows.
export function step(dt) {
  s.t += dt;
  s.whole += Math.max(-dt * 1.4, Math.min(dt * 1.1, (s.big ? 1 : 0) - s.whole));
  const w = ease(s.whole);
  // A jellyfish: draws in fast, lets go slowly.
  const beat = s.t % (s.thrust ? 0.9 : 2.6) / (s.thrust ? 0.9 : 2.6), pulse = beat < .22 ? ease(beat / .22) : 1 - ease((beat - .22) / .78);
  const held = s.t - s.wave, press = held < .11 ? ease(held / .11) : held < .6 ? 1 - ease((held - .11) / .25) : 0;
  const px = 1 / ppm, { hand, hull, prey } = s;
  const rings = [
    { x: hand.x, y: hand.y, r: 17 * px, hole: .80, at: AT_HAND, spin: .5, draw: press * .9 },
    { x: hull.x, y: hull.y, r: 4 + 30 * w, hole: .24, at: AT_HULL, light: w, draw: pulse * (s.thrust ? .9 : .45) + press, spin: .07, sx: hull.vx * .004, sy: hull.vy * .004 },
    { x: prey.x, y: prey.y, r: prey.r + 2 + 2 * px * Math.sin(s.t * 5), hole: .86, light: 1, spin: -.35, whole: s.health ?? 1, ripple: .8 },
    { x: hull.x, y: hull.y, r: 12 + 130 * (1 - (1 - Math.min(1, Math.max(0, (held - .11) / .7))) ** 2), grow: held > .11 && held < .8 ? 260 * (1 - (held - .11) / .7) : 0, hole: .93, light: held > .11 && held < .8 ? 1.5 * (1 - ease((held - .4) / .4)) : 0, spin: .4, ripple: 1.2 },
  ];
  const big = Math.round(20 * w), wave = held > .02 && held < .75;
  const wants = [2, big, s.chosen || s.hooked ? 4 : 0, wave ? 18 : 0];
  wants[0] += Math.max(0, 2 - (wants[2] ? 1 : 0));
  const spare = 40 - wants.reduce((a, b) => a + b, 0);
  if (w > .5) wants[1] += spare; else { rings.push({ x: hand.x, y: hand.y, r: 30 * px, hole: .9, light: 0, at: AT_HAND }); wants.push(Math.max(0, spare)); }
  bell.update({ t: s.t, dt, hand: { ...hand, nx: hand.x * ppm * 2 / W, ny: hand.y * ppm * 2 / V }, hull, rings, wants, ppm, size: s.size ?? 1.15 }, W, V);
}
export function draw() { renderer.clear(); renderer.render(back, flat); renderer.render(scene, camera); }
globalThis.B = { s, step, draw, canvas, size };
let last, live = !params.has('script');
addEventListener('pointermove', e => { s.hand.x = (e.clientX - W / 2) / ppm; s.hand.y = (V / 2 - e.clientY) / ppm; });
addEventListener('keydown', e => { if (e.key === '1') s.chosen = !s.chosen; if (e.key === '2') s.wave = s.t; if (e.key === '3') s.hooked = !s.hooked; if (e.key === '4') s.big = !s.big; });
(function frame(ms) { const dt = Math.min(.05, (ms - (last ?? ms)) / 1000); last = ms; if (live) { step(dt); draw(); } requestAnimationFrame(frame); })();
globalThis.B.live = v => { live = v; };
