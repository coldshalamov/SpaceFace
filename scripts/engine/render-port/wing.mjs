// A small, reproducible renderer input. No renderer, browser, saves or simulated AI.
// Snapshot the two accepted RTB2 slots before the reader can recycle them.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { registerEmbeddedKtx2Textures } from '../../../src/render/embeddedKtx2Textures.js';
import { SIM_DT } from '../../../src/core/clock.js';
import {
  createRenderTable, createRenderTableReader, createRenderTableWriter, sampleRenderPose,
  RENDER_ROW as R, RENDER_ROW_STRIDE as STRIDE, RENDER_FLAG,
} from '../../../src/core/renderTable.js';

export const SHIPS = 20;
const ORIGIN = { x: 2 ** 24, z: -(2 ** 24) };

// Exercise a branch cut, a replaced occupant, a warp, explicit discontinuity,
// changed membership/order and actual moving bodies. All twenty end on screen.
export function movingWing() {
  const table = createRenderTable({ capacity: SHIPS, shared: false });
  const reader = createRenderTableReader(table), writer = createRenderTableWriter(table);
  const entities = new Map();
  for (let i = 0; i < SHIPS; i++) {
    const id = i + 1;
    entities.set(id, {
      id, occupantGeneration: 1, hull: 100, hullMax: 100, scale: 1 + i % 3 / 16,
      pos: { x: ORIGIN.x + (i % 5 - 2) * 20, z: ORIGIN.z + (Math.floor(i / 5) - 1.5) * 15 },
      rot: i === 0 ? Math.PI - 0.25 : i * 0.3,
    });
  }
  entities.get(3).pos.x += 100;
  writer.writeTick({ entities }, 1, SIM_DT, 1000);
  entities.get(3).pos.x -= 100;
  entities.get(2).occupantGeneration++;
  entities.get(4).flags = { noInterp: true };
  entities.delete(5);
  entities.set(21, { ...entities.get(6), id: 21, pos: { x: ORIGIN.x + 40, z: ORIGIN.z - 22.5 } });
  for (const e of entities.values()) {
    e.pos.x += 2.125;
    e.pos.z += e.id % 2 ? 1.25 : -1.25;
    e.rot = e.id === 1 ? -Math.PI + 0.25 : e.rot + 0.4;
    if (e.id % 4 === 0) e.hull = 25;
  }
  writer.writeTick({ entities }, 2, 2 * SIM_DT, 1017);
  const pair = reader.bracket(1.5 * SIM_DT, {});
  if (pair?.slotA.tick !== 1 || pair.slotB.tick !== 2 || pair.slotB.count !== SHIPS) throw Error('Missing RTB2 pair');
  for (const e of entities.values()) {
    e.pos.x -= 1.5;
    e.pos.z += 0.625;
    e.rot -= 0.375;
    e.hull = e.id % 3 ? 100 : 40;
    e.flags = {};
  }
  writer.writeTick({ entities }, 3, 3 * SIM_DT, 1033);
  const nextPair = reader.bracket(2.5 * SIM_DT, {});
  if (nextPair?.slotA !== pair.slotB || nextPair.slotB.tick !== 3) throw Error('History did not advance');
  return { reader, pair, origin: ORIGIN, nextPair };
}

// Only planar, solid hulls qualify for this prototype. Never silently flatten a
// rolling wreck or drop an invisible actor when broadening the experiment.
function checkHull(rows, o) {
  const flags = rows[o + R.FLAGS];
  if (!(flags & RENDER_FLAG.ALIVE) || flags & (RENDER_FLAG.FREE_ATTITUDE | RENDER_FLAG.CLOAKED)
      || rows[o + R.BANK] || rows[o + R.PITCH] || rows[o + R.Y]
      || !(rows[o + R.HULL_MAX] > 0)) throw Error('Unsupported hull');
}

// Alternative to pair packing. Publish one new raw row and the index of its
// predecessor. The older slot can stay resident. No CPU pose, delta or trig.
// A negative link is a snap. Distance rejection runs on the GPU for this
// fixed-step fixture. A discontinuous pair needs a fresh seed.
export function packHistory({ reader, pair, origin }, dst, seed = false) {
  const { slotA: a, slotB: b } = pair;
  const { rows, count } = seed ? a : b;
  if (dst.length !== count * 6) throw RangeError('Wrong history storage');
  if (Math.abs(pair.spanS - SIM_DT) > 1e-8) throw Error('Expected adjacent ticks');
  const link = !seed && a.epoch === b.epoch && a.lifecycleGeneration === b.lifecycleGeneration;
  for (let i = 0; i < count; i++) {
    const o = i * STRIDE, t = i * 6;
    checkHull(rows, o);
    let previous = -1;
    if (link && !(rows[o + R.FLAGS] & RENDER_FLAG.NO_INTERPOLATION)) {
      const j = a.membership === b.membership ? i : reader.rowOf(a, rows[o]);
      const life = rows[o + R.OCCUPANT];
      if (j >= 0 && a.rows[j * STRIDE + R.OCCUPANT] === life
          && (life > 0 || a.rows[j * STRIDE + R.GENERATION] === rows[o + R.GENERATION])) previous = j;
    }
    dst[t] = rows[o + R.X] - origin.x;
    dst[t+1] = rows[o + R.Z] - origin.z;
    dst[t+2] = rows[o + R.ROT];
    dst[t+3] = rows[o + R.SCALE];
    dst[t+4] = rows[o + R.HULL_VALUE] / rows[o + R.HULL_MAX];
    dst[t+5] = previous;
  }
  return dst;
}

export function packWing({ reader, pair, origin }, dst) {
  const { rows, count } = pair.slotB;
  if (dst.length !== count * 8) throw RangeError('Wrong pair storage');
  const a = {};
  for (let i = 0; i < count; i++) {
    const o = i * STRIDE, t = i * 8;
    checkHull(rows, o);
    const id = rows[o], life = rows[o + R.OCCUPANT];
    if (!sampleRenderPose(reader, pair, id, life, a, true, o, 0)
        || a.y || a.bank || a.pitch) throw Error('Unsupported pose');
    let d = (rows[o + R.ROT] - a.rot) % (2 * Math.PI);
    if (d > Math.PI) d -= 2 * Math.PI;
    if (d < -Math.PI) d += 2 * Math.PI;
    dst[t] = a.x - origin.x;
    dst[t + 1] = a.z - origin.z;
    dst[t + 2] = a.rot;
    dst[t + 3] = rows[o + R.SCALE];
    dst[t + 4] = rows[o + R.X] - a.x;
    dst[t + 5] = rows[o + R.Z] - a.z;
    dst[t + 6] = d;
    dst[t + 7] = rows[o + R.HULL_VALUE] / rows[o + R.HULL_MAX];
  }
  return dst;
}

// Independent per-picture control. Read the real sampler directly for each
// displayed body, including its current occupant and its current damage.
export function sampleWing({ reader, pair, origin }, alpha, dst) {
  const { rows, count } = pair.slotB, pose = {};
  if (dst.length !== count * 5) throw RangeError('Wrong instance storage');
  for (let i = 0; i < count; i++) {
    const o = i * STRIDE, t = i * 5;
    if (!sampleRenderPose(reader, pair, rows[o], rows[o + R.OCCUPANT], pose, false, o, alpha)) throw Error('Missing body');
    dst[t] = pose.x - origin.x;
    dst[t + 1] = pose.z - origin.z;
    dst[t + 2] = Math.cos(pose.rot) * rows[o + R.SCALE];
    dst[t + 3] = Math.sin(pose.rot) * rows[o + R.SCALE];
    dst[t + 4] = rows[o + R.HULL_VALUE] / rows[o + R.HULL_MAX];
  }
  return dst;
}

// Bake just the seven rigid LOD0 sections. Both graphics APIs consume the same
// position and lit material color. Textures, post, attachments and shadows are
// intentionally outside this transport and submission experiment.
export async function loadWasp() {
  const url = new URL('../../../assets/ships/release/render-packages/ashline-dart/render.glb', import.meta.url);
  const bytes = readFileSync(url);
  const parser = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const texture = (_, done) => done(new THREE.CompressedTexture([], 4, 4));
  parser.setKTX2Loader({ parse: texture, load: texture });
  parser.register(registerEmbeddedKtx2Textures);
  const addSelf = !('self' in globalThis);
  if (addSelf) globalThis.self = globalThis;
  let scene;
  try {
    ({ scene } = await parser.parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), ''));
  } finally {
    if (addSelf) delete globalThis.self;
  }
  scene.updateMatrixWorld(true);
  const nodes = [], bounds = new THREE.Box3();
  scene.traverse(node => {
    if (node.isMesh && node.name.startsWith('LOD0_MOTION_HULL_CORE_')) {
      nodes.push(node);
      bounds.expandByObject(node, true);
    }
  });
  if (!nodes.length) throw Error('No rigid Wasp hull');
  const center = bounds.getCenter(new THREE.Vector3()), size = bounds.getSize(new THREE.Vector3());
  const unit = 11 / Math.max(size.x, size.y, size.z);
  const vertices = [], indices = [], parts = [];
  const p = new THREE.Vector3(), n = new THREE.Vector3(), light = new THREE.Vector3(1, 3, 2).normalize();
  for (const node of nodes) {
    const { index, attributes: { position, normal } } = node.geometry;
    const base = vertices.length / 6;
    const normals = new THREE.Matrix3().getNormalMatrix(node.matrixWorld);
    const color = node.material.color.clone().convertLinearToSRGB();
    for (let i = 0; i < position.count; i++) {
      p.fromBufferAttribute(position, i).applyMatrix4(node.matrixWorld).sub(center).multiplyScalar(unit);
      n.fromBufferAttribute(normal, i).applyNormalMatrix(normals);
      const shade = 0.45 + 0.55 * Math.max(0, n.dot(light));
      vertices.push(p.x, p.y, p.z, color.r * shade, color.g * shade, color.b * shade);
    }
    parts.push({ name: node.name, first: indices.length, count: index.count });
    for (let i = 0; i < index.count; i++) indices.push(base + index.getX(i));
  }
  return { hash: createHash('sha256').update(bytes).digest('hex'), parts,
    vertices: new Float32Array(vertices), indices: new Uint32Array(indices) };
}
