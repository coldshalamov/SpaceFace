import * as T from 'three';
import { standardMaterial, glowMaterial } from '../../ships/shipKit.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { machineGeometry } from '../../holdMachinery.js';
import { WRECK_VAULTS } from '../../../data/wreckVaults.js';

const models = {
  breaker: ['wholeships/ceres_breaker', 90],
  head: ['places/place_ceres_breaker_cutter_head', 20],

  guard: ['wholeships/wasp_scn_patrol', 22],
  cutter: ['wholeships/hornet_scn_customs_cutter', 10],
  bow: ['places/place_wasp_frag_bow', 11],
  aft: ['places/place_wasp_frag_aft', 11],
};

export async function hull(path, length) {
  const { scene } = await new GLTFLoader().loadAsync('./assets/ships/parts/' + path + '.glb');
  const meshes = [];
  scene.traverse(node => { if (node.isMesh && node.name.startsWith('LOD0')) meshes.push(node); });
  const root = new T.Group();
  for (const m of meshes) root.attach(m);
  const box = new T.Box3().setFromObject(root);
  const k = length / box.getSize(new T.Vector3()).x;
  root.scale.setScalar(k);
  root.position.copy(box.getCenter(new T.Vector3())).multiplyScalar(-k);
  return root;
}

export const paint = (color, map = null) => standardMaterial(color, 0.66, 0.35, { map });
export const lit = color => glowMaterial(color, 1, { toneMapped: false, blending: T.NormalBlending, transparent: false, depthWrite: true });
export function at(parent, child, x = 0, y = 0, z = 0) {
  child.position.set(x, y, z);
  parent.add(child);
  return child;
}
export function mesh(parent, geometry, material, ...xyz) {
  return at(parent, new T.Mesh(geometry, material), ...xyz);
}
export function block(parent, mat, x, y, z, w, h, d) {
  return mesh(parent, new T.BoxGeometry(w, h, d), mat, x, y, z);
}
export function drum(parent, mat, x, y, z, r, h, n = 32) {
  return mesh(parent, new T.CylinderGeometry(r, r, h, n), mat, x, y, z);
}
export function ring(parent, mat, x, y, z, r, tube) {
  const m = mesh(parent, new T.TorusGeometry(r, tube, 6, 72), mat, x, y, z);
  m.rotation.x = -Math.PI / 2;
  return m;
}
export function span(m, a, b) {
  const x = b.x - a.x, z = b.z - a.z;
  m.position.x = a.x + x / 2;
  m.position.z = a.z + z / 2;
  m.rotation.y = -Math.atan2(z, x);
  m.scale.x = Math.hypot(x, z);
}

async function sheet(name) {
  const tex = await new T.TextureLoader().loadAsync('./assets/background/foundry-' + name + '.webp');
  tex.colorSpace = T.SRGBColorSpace;
  tex.wrapS = tex.wrapT = T.RepeatWrapping;
  tex.anisotropy = 4;
  return tex;
}

export async function loadKit() {
  const [deck, trim, steel, ...parts] = await Promise.all([
    sheet('deck-x3'), sheet('machine-trim'), sheet('cold-rolled-v3'),
    ...Object.values(models).map(([path, size]) => hull(path, size)),
  ]);
  const library = Object.fromEntries(Object.keys(models).map((key, i) => [key, parts[i]]));
  const glow = new Uint8Array(128 * 128 * 4);
  for (let i = 0; i < glow.length; i += 4) {
    const r = Math.hypot(i / 4 % 128 - 64, Math.floor(i / 512) - 64) / 64;
    glow.set([255, 255, 255, 255 * Math.max(0, 1 - r) ** 3], i);
  }
  const map = new T.DataTexture(glow, 128, 128);
  map.needsUpdate = true;
  const kit = {
    hull(parent, kind) { parent.add(library[kind].clone()); },
    deck: paint(0x98a5b4, deck), wall: paint(0xb2c3cc, steel), iron: paint(0xc2d0d6, trim),
    yellow: paint(0xffac31, trim), dark: paint(0x303840, steel),
    white: lit(0xf4f7ff), blue: lit(0xa9e4ff), amber: lit(0xffa53a),
    pool(parent, color, x, y, z, size, opacity = 1) {
      const m = new T.Mesh(new T.PlaneGeometry(size, size), glowMaterial(color, opacity, { map, toneMapped: false }));
      m.rotation.x = -Math.PI / 2;
      return at(parent, m, x, y, z);
    },
  };
  kit.deck.map.repeat.setScalar(1 / 115);
  const machines = {};
  kit.machine = (parent, kind, x, y, z, w, h, d) => {
    if (!machines[kind]) {
      const vault = WRECK_VAULTS.find(v => v.bars.some(b => b[0] === kind));
      const { steel, lamps } = machineGeometry(vault, vault.bars.findIndex(b => b[0] === kind));
      const root = new T.Group();
      const material = kit.iron.clone();
      material.vertexColors = true;
      mesh(root, steel, material);
      mesh(root, lamps, glowMaterial(0xffffff, 1, { vertexColors: true }));
      const box = new T.Box3().setFromObject(root);
      const size = box.getSize(new T.Vector3());
      root.position.copy(box.getCenter(new T.Vector3())).negate().divide(size);
      root.scale.set(1, 1, 1).divide(size);
      machines[kind] = root;
    }
    const mount = at(parent, new T.Group(), x, y, z);
    mount.scale.set(w, h, d);
    mount.add(machines[kind].clone());
    return mount;
  };
  return kit;
}
