// The creature round a machine, from the breakout's own camera. /tools/aboard-bench.html
// W A S D fly, 2 throws a ring, 3 hooks the crate. ?down=34&far=75
import * as T from 'three';
import { createCreature } from '../src/render/alien/aboard.js';

const canvas = document.getElementById('view'), renderer = new T.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
const q = new URLSearchParams(location.search), down = T.MathUtils.degToRad(+(q.get('down') || 34)), far = +(q.get('far') || 75);
const scene = new T.Scene(), over = new T.Scene(), camera = new T.PerspectiveCamera(50, 1, 1, 900), ray = new T.Vector3();
scene.background = new T.Color(0x0b0a09);
const steel = new T.MeshStandardMaterial({ color: 0x6a625a, roughness: 0.55, metalness: 0.6 });
const floor = new T.Mesh(new T.PlaneGeometry(900, 900), steel);
floor.rotation.x = -Math.PI / 2; floor.position.y = -14;
scene.add(floor, new T.HemisphereLight(0xffd2a0, 0x302018, 0.5));
for (let i = 0; i < 90; i++) {
  const m = new T.Mesh(new T.BoxGeometry(4 + i % 5 * 2, 4 + i % 7 * 3, 4 + i % 3 * 4), steel);
  m.position.set((i * 61 % 300) - 150, -12, -(i * 97 % 320) + 60);
  scene.add(m);
}
const ship = new T.Mesh(new T.CapsuleGeometry(1.5, 3, 4, 12), new T.MeshStandardMaterial({ color: 0xd08a3a, roughness: 0.5 }));
ship.rotation.z = Math.PI / 2;
const crate = new T.Mesh(new T.BoxGeometry(9, 9, 9), steel);
crate.position.set(34, 0, -48);
const friend = createCreature();
scene.add(ship, crate, friend.light);
over.add(friend.mesh);
const s = globalThis.S = { t: 0, x: 0, z: 0, vx: 0, vz: 0, mx: 0.6, my: 0.3, wave: -99, hook: false, keys: new Set() };
function size() { renderer.setSize(innerWidth, innerHeight, false); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); }
addEventListener('resize', size); size();
export function step(dt) {
  s.t += dt;
  const k = c => s.keys.has(c) ? 1 : 0, tx = (k('KeyD') - k('KeyA')) * 90, tz = (k('KeyS') - k('KeyW')) * 90, g = 1 - Math.exp(-4 * dt);
  s.vx += (tx - s.vx) * g; s.vz += (tz - s.vz) * g; s.x += s.vx * dt; s.z += s.vz * dt;
  if (s.z < -260) s.z = 60;
  ship.position.set(s.x, 0, s.z);
  camera.position.set(s.x, far * Math.sin(down), s.z + far * Math.cos(down) - 12);
  camera.rotation.set(-down, 0, 0); camera.updateMatrixWorld();
  ray.set(2 * s.mx - 1, 1 - 2 * s.my, 0.5).unproject(camera).sub(camera.position);
  const f = Math.min(6e3, -camera.position.y / Math.min(-1e-4, ray.y));
  const hand = { x: camera.position.x + ray.x * f, y: -(camera.position.z + ray.z * f), nx: 2 * s.mx - 1, ny: 1 - 2 * s.my };
  friend.update({ t: s.t, dt, hand, hull: { x: s.x, y: -s.z, vx: s.vx, vy: -s.vz }, wave: s.t - s.wave, thrust: tx || tz ? 1 : 0,
    lines: s.hook ? [{ x: 34, y: 48, r: 6, load: 0.4 }] : [] }, camera, innerWidth, innerHeight);
}
export function draw() { renderer.autoClear = true; renderer.render(scene, camera); renderer.autoClear = false; renderer.render(over, camera); }
addEventListener('pointermove', e => { s.mx = e.clientX / innerWidth; s.my = e.clientY / innerHeight; });
addEventListener('keydown', e => { s.keys.add(e.code); if (e.key === '2') s.wave = s.t; if (e.key === '3') s.hook = !s.hook; });
addEventListener('keyup', e => s.keys.delete(e.code));
globalThis.B = { s, step, draw, canvas };
let last, live = !q.has('script');
(function frame(ms) { const dt = Math.min(0.05, (ms - (last ?? ms)) / 1000); last = ms; if (live) { step(dt); draw(); } requestAnimationFrame(frame); })();
