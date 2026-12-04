// Instance layer CPU bench (Node, no WebGL): feed + commit for the Phase 0 worst fight shape.
//   60 ships (8 hull archetypes x 6 parts), 300 rocks (5 displacement variants), 2,000 bolts.
// Every body moves every frame (worst case: nothing sleeps). Prints ms/frame (median, p95, max),
// draw keys and bytes uploaded per frame.   node scripts/engine/instance-layer-bench.mjs [--frames=600]
import * as THREE from 'three';
import { createInstanceLayer } from '../../src/render/instanceLayer/instanceLayer.js';
import { createPoseFeed, FREE_ATTITUDE_FLAG } from '../../src/render/instanceLayer/feedFromPoseTable.js';

const frames = Number((process.argv.find(a => a.startsWith('--frames=')) || '--frames=600').split('=')[1]);
const SHIPS = 60; const ROCKS = 300; const BOLTS = 2000; const HULLS = 8; const PARTS = 6;
const N = SHIPS + ROCKS + BOLTS;

let seed = 12345;
const rand = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);

const layer = createInstanceLayer();
const archetypeOf = [];
const mats = Array.from({ length: 4 }, (_, i) => new THREE.MeshStandardMaterial({ color: 0x404050 + i * 0x101010 }));
for (let h = 0; h < HULLS; h++) {
  const parts = [];
  for (let p = 0; p < PARTS; p++) {
    parts.push({
      geometry: new THREE.BoxGeometry(1 + p * 0.1, 1, 1 + h * 0.1), material: mats[p % mats.length],
      localMatrix: new THREE.Matrix4().makeTranslation(p * 0.5, 0, 0), banks: p < PARTS - 1,
    });
  }
  layer.registerArchetype(`hull${h}`, parts, { budget: 12 });
  archetypeOf.push(`hull${h}`);
}
const rockMat = new THREE.MeshStandardMaterial({ color: 0x66605a });
for (let v = 0; v < 5; v++) {
  layer.registerArchetype(`rock${v}`, [{ geometry: new THREE.IcosahedronGeometry(1, 1 + (v % 2)), material: rockMat }], { budget: 80 });
}
layer.registerArchetype('bolt', [{
  geometry: new THREE.CapsuleGeometry(0.1, 1.2, 2, 6), material: new THREE.MeshBasicMaterial({ color: 0xffd060 }),
  castShadow: false, receiveShadow: false, banks: false,
}], { budget: BOLTS });
layer.freeze();

const names = [];
for (let i = 0; i < N; i++) {
  if (i < SHIPS) names.push(`hull${i % HULLS}`);
  else if (i < SHIPS + ROCKS) names.push(`rock${i % 5}`);
  else names.push('bolt');
}
const archetypeNames = names;

function makeSnap(t) {
  const columns = {
    entityId: new Uint32Array(N), generation: new Uint32Array(N).fill(1), archetype: new Uint32Array(N),
    position: new Float32Array(N * 3), quaternion: new Float32Array(N * 4), scale: new Float32Array(N * 3),
    bank: new Float32Array(N), pitch: new Float32Array(N), flags: new Uint32Array(N),
  };
  return { count: N, columns, simTime: t, sequence: 0 };
}
const snaps = [makeSnap(0), makeSnap(1 / 60)];
const state = Array.from({ length: N }, (_, i) => ({
  x: (rand() - 0.5) * 6000, z: (rand() - 0.5) * 6000, vx: (rand() - 0.5) * 8, vz: (rand() - 0.5) * 8,
  yaw: rand() * 6, w: (rand() - 0.5) * 0.1, s: i < SHIPS ? 4 : (i < SHIPS + ROCKS ? 6 : 1),
}));
function step(snap, tick) {
  const c = snap.columns;
  for (let i = 0; i < N; i++) {
    const s = state[i];
    s.x += s.vx; s.z += s.vz; s.yaw += s.w;
    c.entityId[i] = 1000 + i;
    c.archetype[i] = i;
    c.position[i * 3] = s.x; c.position[i * 3 + 1] = 0; c.position[i * 3 + 2] = s.z;
    c.quaternion[i * 4] = 0; c.quaternion[i * 4 + 1] = Math.sin(s.yaw / 2); c.quaternion[i * 4 + 2] = 0;
    c.quaternion[i * 4 + 3] = Math.cos(s.yaw / 2);
    c.scale[i * 3] = c.scale[i * 3 + 1] = c.scale[i * 3 + 2] = s.s;
    c.bank[i] = i < SHIPS ? Math.sin(tick * 0.05 + i) * 0.4 : 0;
    c.pitch[i] = i < SHIPS ? Math.cos(tick * 0.04 + i) * 0.2 : 0;
    c.flags[i] = i >= SHIPS && i < SHIPS + ROCKS && i % 6 === 0 ? FREE_ATTITUDE_FLAG : 0;
  }
  snap.simTime = tick / 60;
}
const feed = createPoseFeed(layer, { archetypeOf: (id, code) => archetypeNames[code], maxRows: N });
const clear = () => {
  for (const k of layer.keyList) { k.mesh.instanceMatrix.clearUpdateRanges(); k.mesh.instanceColor.clearUpdateRanges(); k.paramAttr.clearUpdateRanges(); }
};

let tick = 0;
step(snaps[0], tick++);
const samples = new Float64Array(frames);
let uploaded = 0;
for (let f = -120; f < frames; f++) {
  const cur = snaps[(tick) & 1]; const prev = snaps[(tick + 1) & 1];
  step(cur, tick++);
  const t0 = performance.now();
  feed.feedColumns(cur, prev, 0.5, null);
  layer.commit();
  const dt = performance.now() - t0;
  if (f >= 0) { samples[f] = dt; uploaded += layer.stats.instancesUploaded; }
  clear();
}
const sorted = [...samples].sort((a, b) => a - b);
const pct = q => sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))];
const live = layer.keyList.filter(k => k.count > 0).length;
console.log(JSON.stringify({
  bodies: { ships: SHIPS, rocks: ROCKS, bolts: BOLTS }, frames,
  feedPlusCommitMs: { median: +pct(0.5).toFixed(3), p95: +pct(0.95).toFixed(3), max: +sorted[sorted.length - 1].toFixed(3) },
  drawKeys: layer.drawKeyCount(), liveDrawKeys: live,
  perEntityPathDrawsForSame: SHIPS * PARTS + ROCKS + BOLTS,
  matrixInstancesUploadedPerFrame: Math.round(uploaded / frames),
  budgetMs: 1.0, pass: pct(0.5) <= 1.0 && live <= 60,
}, null, 2));
