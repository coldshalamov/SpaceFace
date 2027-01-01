// The creature as the pointer of ordinary flight, over real hulls at the height the game is played from. No simulation.
// B.at(seconds) plays the little scene up to there; B.draw() draws it. Sixteen seconds: resting, sweeping, choosing,
// hurting, letting go of one for another, the Rope, a throw.
import * as T from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { createPointerFrame } from '../src/render/livingPointer.js';
import { createEverywhere } from '../src/render/alien/everywhere.js';

const q = new URLSearchParams(location.search), canvas = document.getElementById('view'), W = canvas.width, H = canvas.height;
const renderer = new T.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
renderer.toneMapping = T.ACESFilmicToneMapping;
const scene = new T.Scene(), camera = new T.PerspectiveCamera(50, W / H, 1, 4000), high = Number(q.get('h')) || 300, tilt = (Number(q.get('tilt')) || 90) * Math.PI / 180;
scene.background = new T.Color(0x060a11);
scene.add(new T.HemisphereLight(0x8fb2d8, 0x2a1d14, 0.9));
const sun = new T.DirectionalLight(0xffe3bd, 3.2); sun.position.set(-4, 5, 2); scene.add(sun);
const load = async (url, size, x, z, turn) => {
  const g = (await new GLTFLoader().loadAsync(url)).scene, b = new T.Box3().setFromObject(g), s = b.getSize(new T.Vector3());
  g.scale.setScalar(size * 2 / Math.max(s.x, s.z)); g.position.set(x, 0, z); g.rotation.y = turn; scene.add(g); return g;
};
const urls = (q.get('ships') || '').split(',').filter(Boolean);
const ship = await load(urls[0], 9, 0, 0, 0), foe = await load(urls[1], 8, 62, -48, 2), big = await load(urls[2] || urls[1], 22, -95, -40, 1);
const rock = new T.Mesh(new T.DodecahedronGeometry(9, 2), new T.MeshStandardMaterial({ color: 0x6b5a4c, roughness: 1 })); scene.add(rock);
const friend = createEverywhere(), F = createPointerFrame(); scene.add(friend.mesh);
F.width = W; F.height = H; F.t = 0;
const v = new T.Vector3(), ease = x => { x = Math.min(1, Math.max(0, x)); return x * x * (3 - 2 * x); };
const way = [[0, 60, 40], [1.5, 60, 40], [2.2, -60, 60], [2.9, 40, -70], [3.6, 62, -48], [7, 66, -44], [7.6, -95, -40], [9.5, -90, -36], [10.2, 20, 60], [16, 40, 40]];
let fired = false, t = 0;
function step(dt) {
  t += dt;
  const sx = Math.max(0, t - 10) * 22; // and then the ship flies, and the camera with it
  ship.position.x = sx;
  camera.position.set(sx, high * Math.sin(tilt), high * Math.cos(tilt)); camera.up.set(0, 0, -1); camera.lookAt(sx, 0, 0); camera.updateMatrixWorld();
  let i = 0; while (i < way.length - 2 && way[i + 1][0] < t) i++;
  const a = way[i], b = way[i + 1], k = ease((t - a[0]) / (b[0] - a[0])), x = a[1] + (b[1] - a[1]) * k + sx, z = a[2] + (b[2] - a[2]) * k;
  v.set(x, 0, z).project(camera);
  const wpp = 2 * high * Math.tan(25 * Math.PI / 180) / H;
  Object.assign(F, { dt, t, fade: 1 });
  Object.assign(F.core, { on: true, nx: v.x, ny: v.y, x, y: 0, z, wpp }); Object.assign(F.lens, { x: camera.position.x, y: camera.position.y, z: camera.position.z });
  Object.assign(F.ship, { on: true, x: sx, y: 0, z: 0, r: 9, wpp });
  const first = t > 3.4 && t < 7.3, second = t > 7.6 && t < 10.3, m = F.mark;
  m.on = first || second; m.wpp = wpp;
  if (first) Object.assign(m, { id: 1, klass: 'hostile', x: 62, y: 0, z: -48, r: 8, radius: 13, left: t < 4.6 ? 1 : t < 5.4 ? 0.7 : t < 6.2 ? 0.42 : 0.15, ready: false });
  if (second) Object.assign(m, { id: 2, klass: 'friendly', x: -95, y: 0, z: -40, r: 22, radius: 28, left: 1 });
  foe.visible = t < 7.2;
  const roped = t > 10.6 && t < 14.6, turn = (t - 10.6) * 1.7;
  rock.position.set(sx + 46 * Math.cos(turn), 0, 46 * Math.sin(turn) + (roped ? 0 : 400));
  F.load.on = F.grip.on = roped; Object.assign(F.load, { x: rock.position.x, y: 0, z: rock.position.z, r: 9 }); F.grip.load = roped ? 0.5 + 0.5 * Math.sin(t * 3) : 0;
  if (t > 15 && !fired) { fired = true; friend.wave(sx, 0, 110); }
  friend.update(F, camera);
}
globalThis.B = { at(s) { while (t < s) step(1 / 60); renderer.render(scene, camera); }, url: () => canvas.toDataURL('image/jpeg', 0.93), gl: renderer.getContext(), renderer, scene, camera };
B.at(0.5); document.title = 'ready';
