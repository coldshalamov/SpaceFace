#!/usr/bin/env node
// Far-LOD decimation for the props the Swarm Foundry draws by the hundreds (CX-001: the hall is
// half the frame's triangles). Rewrites each prop's LOD2 body in its SOURCE GLB (parts/places) so
// the release build, render packages and the census follow through `tools/blender/forge/publish.mjs
// <id> --skip-blender`. Individual kit finishes run after the far cut.
//
//   node scripts/engine/decimate-place-lods.mjs [--out=<dir>] [--only=place_container_rack,...]
//
// What it removes from LOD2 (the farthest body, drawn at 40-450 px by the gameplay camera):
//   1. faces that point down (a top-down camera above the floor never sees them);
//   2. whole kit-bash components smaller than MIN_PX on glass at PX_PER_WU (sub-pixel clutter);
//   3. what meshoptimizer can still collapse with normals and UVs weighted.
// Lamps, beacons, warning trim, livery (Band_/Patch_/Lamp_), hooks and moving parts are protected: the lit lines and sockets
// are what make the silhouette read. The step is idempotent (stamped in asset extras).
import { fileURLToPath } from 'node:url';
import { dirname, resolve, join } from 'node:path';
import { mkdirSync } from 'node:fs';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptSimplifier } from 'meshoptimizer';
import { applyCargoPodLivery, removeLivery } from './cargo-pod-livery.mjs';
import { formConveyorTruss } from './form-conveyor-truss.mjs';
import { formContainerRack } from './form-container-rack.mjs';
import { formTransferArm } from './form-transfer-arm.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const PX_PER_WU = 5; // 720p over the 144 WU gameplay framing
const PROTECTED = /Beacon|Lights|Warning|HOOK|MOTION|COLLISION|Band_|Patch_|Lamp_/i;
const STAMP = 'spacefaceFarLodDecimation';
const VERSION = 3;

// Foundry placements (foundrySet.js / foundryLevelArchitecture.js) fit each prop to this many WU
// on its longest axis; the per-prop budget is for the decimatable (non-protected) LOD2 triangles.
export const FAR_LOD_PLAN = Object.freeze({
  place_container_rack: { fitWu: 90, minPx: 4, maxPx: 9, targetTris: 800, finishNear: formContainerRack },
  place_transfer_arm: { preserveFar: true, finishNear: formTransferArm },
  place_maintenance_gantry: { fitWu: 94, minPx: 4, maxPx: 9, targetTris: 500 },
  place_conveyor_truss: { fitWu: 83, minPx: 4, maxPx: 9, targetTris: 200, finishNear: formConveyorTruss },
  place_cargo_pod_standard: { fitWu: 13, minPx: 3, maxPx: 8, targetTris: 300, livery: 'standard' },
});

function bboxOf(doc) {
  const min = [1e9, 1e9, 1e9], max = [-1e9, -1e9, -1e9];
  for (const node of doc.getRoot().listNodes()) {
    const mesh = node.getMesh();
    if (!mesh || !/^LOD0_/.test(node.getName())) continue;
    for (const prim of mesh.listPrimitives()) {
      const a = prim.getAttribute('POSITION');
      for (let i = 0; i < a.getCount(); i++) {
        const v = a.getElement(i, []);
        for (let k = 0; k < 3; k++) { min[k] = Math.min(min[k], v[k]); max[k] = Math.max(max[k], v[k]); }
      }
    }
  }
  return Math.max(max[0] - min[0], max[1] - min[1], max[2] - min[2]);
}

function decimatePrimitive(prim, { minWu, targetTris }) {
  const pos = prim.getAttribute('POSITION').getArray();
  const nor = prim.getAttribute('NORMAL')?.getArray();
  const uv = prim.getAttribute('TEXCOORD_0')?.getArray();
  const src = prim.getIndices().getArray();
  const verts = pos.length / 3;
  // components by shared position
  const parent = new Int32Array(verts).map((_, i) => i);
  const find = i => { while (parent[i] !== i) { parent[i] = parent[parent[i]]; i = parent[i]; } return i; };
  const keyed = new Map();
  for (let i = 0; i < verts; i++) {
    const key = `${Math.round(pos[i * 3] * 2e3)},${Math.round(pos[i * 3 + 1] * 2e3)},${Math.round(pos[i * 3 + 2] * 2e3)}`;
    const seen = keyed.get(key);
    if (seen === undefined) keyed.set(key, i); else parent[find(i)] = find(seen);
  }
  for (let t = 0; t < src.length; t += 3) { parent[find(src[t + 1])] = find(src[t]); parent[find(src[t + 2])] = find(src[t]); }
  const lo = new Map(), hi = new Map();
  for (let i = 0; i < verts; i++) {
    const r = find(i);
    if (!lo.has(r)) { lo.set(r, [1e9, 1e9, 1e9]); hi.set(r, [-1e9, -1e9, -1e9]); }
    for (let k = 0; k < 3; k++) { lo.get(r)[k] = Math.min(lo.get(r)[k], pos[i * 3 + k]); hi.get(r)[k] = Math.max(hi.get(r)[k], pos[i * 3 + k]); }
  }
  const keep = [];
  for (let t = 0; t < src.length; t += 3) {
    const [a, b, c] = [src[t], src[t + 1], src[t + 2]];
    const r = find(a);
    const size = Math.max(hi.get(r)[0] - lo.get(r)[0], hi.get(r)[1] - lo.get(r)[1], hi.get(r)[2] - lo.get(r)[2]);
    if (size < minWu) continue;
    const e1 = [pos[b * 3] - pos[a * 3], pos[b * 3 + 1] - pos[a * 3 + 1], pos[b * 3 + 2] - pos[a * 3 + 2]];
    const e2 = [pos[c * 3] - pos[a * 3], pos[c * 3 + 1] - pos[a * 3 + 1], pos[c * 3 + 2] - pos[a * 3 + 2]];
    const nx = e1[1] * e2[2] - e1[2] * e2[1], ny = e1[2] * e2[0] - e1[0] * e2[2], nz = e1[0] * e2[1] - e1[1] * e2[0];
    const len = Math.hypot(nx, ny, nz) || 1;
    if (ny / len < -0.5) continue;
    keep.push(a, b, c);
  }
  let idx = new Uint32Array(keep);
  const attrs = new Float32Array(verts * 5);
  for (let i = 0; i < verts; i++) {
    if (nor) attrs.set(nor.subarray(i * 3, i * 3 + 3), i * 5);
    if (uv) attrs.set(uv.subarray(i * 2, i * 2 + 2), i * 5 + 3);
  }
  if (idx.length > 0) {
    const [res] = MeshoptSimplifier.simplifyWithAttributes(idx, pos, 3, attrs, 5, [8, 8, 8, 0.1, 0.1], null, 12, 0.05, []);
    idx = res;
  }
  void targetTris;
  return idx;
}

function rewrite(prim, idx) {
  const used = new Map();
  for (const i of idx) if (!used.has(i)) used.set(i, used.size);
  for (const sem of prim.listSemantics()) {
    const acc = prim.getAttribute(sem);
    const size = acc.getElementSize();
    const old = acc.getArray();
    const next = new old.constructor(used.size * size);
    for (const [from, to] of used) for (let k = 0; k < size; k++) next[to * size + k] = old[from * size + k];
    acc.setArray(next);
  }
  const out = used.size < 65535 ? new Uint16Array(idx.length) : new Uint32Array(idx.length);
  for (let i = 0; i < idx.length; i++) out[i] = used.get(idx[i]);
  prim.getIndices().setArray(out);
}

export async function decimateFile(file, plan, outPath) {
  await MeshoptSimplifier.ready;
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
  const doc = await io.read(file);
  const stamp = doc.getRoot().getExtras()[STAMP];
  // A new finish on a previously cut source must never decimate its far tier twice.
  if ((stamp || plan.preserveFar) && plan.finishNear) {
    plan.finishNear(doc);
    await io.write(outPath || file, doc);
    return { lod2: 'preserved', finish: plan.finishNear.name };
  }
  if (stamp && stamp.version === VERSION && !outPath) return { skipped: true };
  removeLivery(doc); // the livery is re-authored below; bbox and decimation never see it
  const scale = plan.fitWu / bboxOf(doc);
  const targets = [];
  for (const node of doc.getRoot().listNodes()) {
    const mesh = node.getMesh();
    if (mesh && /^LOD2_/.test(node.getName()) && !PROTECTED.test(node.getName())) targets.push(...mesh.listPrimitives());
  }
  const before = targets.reduce((s, p) => s + p.getIndices().getCount() / 3, 0);
  // Raise the sub-pixel threshold until the budget is met (never past maxPx).
  const snapshots = targets.map(p => ({
    pos: p.getAttribute('POSITION').getArray().slice(), idx: p.getIndices().getArray().slice(),
    attrs: p.listSemantics().map(s => [s, p.getAttribute(s).getArray().slice()]),
  }));
  let px = plan.minPx, total = before;
  for (; px <= plan.maxPx + 1e-9; px += 0.5) {
    total = 0;
    targets.forEach((p, i) => {
      const s = snapshots[i];
      for (const [sem, arr] of s.attrs) p.getAttribute(sem).setArray(arr.slice());
      p.getIndices().setArray(s.idx.slice());
      const idx = decimatePrimitive(p, { minWu: px / PX_PER_WU / scale, targetTris: plan.targetTris });
      rewrite(p, idx);
      total += idx.length / 3;
    });
    if (total <= plan.targetTris) break;
  }
  // LOD1 (the 'over the wall' racks, gantries and trusses, a few hundred px): conservative, one pass.
  let lod1 = null;
  if (plan.lod1MinPx) {
    const mine = [];
    for (const node of doc.getRoot().listNodes()) {
      const mesh = node.getMesh();
      if (mesh && /^LOD1_/.test(node.getName()) && !PROTECTED.test(node.getName())) mine.push(...mesh.listPrimitives());
    }
    const was = mine.reduce((n, p) => n + p.getIndices().getCount() / 3, 0);
    let now = 0;
    for (const p of mine) {
      const idx = decimatePrimitive(p, { minWu: plan.lod1MinPx / PX_PER_WU / scale, targetTris: 0 });
      rewrite(p, idx);
      now += idx.length / 3;
    }
    lod1 = [was, now];
  }
  // The cargo pod's hazard band, lot patch and cage lamp: authored after the cut so LOD2 keeps them whole.
  if (plan.livery) applyCargoPodLivery(doc, plan.livery, ['LOD0_', 'LOD1_', 'LOD2_']);
  plan.finishNear?.(doc);
  doc.getRoot().setExtras({ ...doc.getRoot().getExtras(), [STAMP]: { version: VERSION, minPx: px, lod2Tris: [before, total], lod1Tris: lod1 } });
  await io.write(outPath || file, doc);
  return { before, after: total, minPx: px, scale, lod1 };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const arg = k => (process.argv.find(a => a.startsWith(`--${k}=`)) || '').split('=').slice(1).join('=');
  const only = arg('only') ? arg('only').split(',') : Object.keys(FAR_LOD_PLAN);
  const out = arg('out');
  if (out) mkdirSync(out, { recursive: true });
  for (const id of only) {
    const file = join(ROOT, 'assets/ships/parts/places', `${id}.glb`);
    const r = await decimateFile(file, FAR_LOD_PLAN[id], out ? join(out, `${id}.glb`) : null);
    console.log(id, JSON.stringify(r));
  }
}
