import * as T from 'three';
import { flipbookSheetPath } from '../../combat/flipbookSprites.js';
import { standardMaterial, glowMaterial } from '../../ships/shipKit.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { brokenSteel, cellFront, crossingGirder, rackSteel, suspension } from '../cabinet/rackParts.js';
import { machineGeometry } from '../../holdMachinery.js';
import { WRECK_VAULTS } from '../../../data/wreckVaults.js';

import { finishQuarriedStone, ROCK_SURFACE_ASSETS } from '../../rockSurfaceLibrary.js';
import { layBoxOnSheet, STEEL } from '../../arenaSets/foundrySteelSheet.js';
import { FOUNDRY_STENCIL_TEXTURE_PATH } from '../../arenaSets/foundryStencils.js';

const models = {
  breaker: ['wholeships/ceres_breaker', 90, 1],
  head: ['places/place_ceres_breaker_cutter_head', 20, 1],

  guard: ['wholeships/wasp_scn_patrol', 22, 2],
  cutter: ['wholeships/hornet_scn_customs_cutter', 10, 2],
  bow: ['places/place_wasp_frag_bow', 11, 2],
  aft: ['places/place_wasp_frag_aft', 11, 2],
};

export async function hull(path, length, lod = 0) {
  const { scene } = await new GLTFLoader().loadAsync('./assets/ships/parts/' + path + '.glb');
  const meshes = [];
  scene.traverse(node => { if (node.isMesh && node.name.startsWith('LOD' + lod)) meshes.push(node); });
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
const lenses = new WeakMap();
export function block(parent, mat, x, y, z, w, h, d) {
  const frame = lenses.get(mat);
  if (frame) {
    block(parent,frame,x-.26*w,y,z,w,h*1.55,d*1.23);
    for (const s of [-1,1]) block(parent,frame,x+.3*w,y,z+s*d*.49,w*.75,h*1.45,d*.13);
    return mesh(parent,new T.CylinderGeometry(h*.42,h*.42,d*.86,10).rotateX(Math.PI/2),mat,x+w*.42,y,z);
  }
  return mesh(parent, mat.userData.sheet ? layBoxOnSheet(new T.BoxGeometry(w, h, d), STEEL.flange, STEEL.rail) : new T.BoxGeometry(w, h, d), mat, x, y, z);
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

async function texture(url, data = false) {
  const tex = await new T.TextureLoader().loadAsync(url);
  if (!data) tex.colorSpace = T.SRGBColorSpace;
  tex.wrapS = tex.wrapT = T.RepeatWrapping;
  tex.anisotropy = 4;
  return tex;
}

const sheet = name => texture('./assets/background/foundry-' + name + '.webp');

async function galleryFronts() {
  const steel = await rackSteel(mat => mat);
  const [cells, crane, bridge, people, front, crossing, shards] = await Promise.all([
    Promise.all([0, 1, 2].map(i => cellFront(steel, i, true))),
    suspension(steel), crossingGirder(steel), texture('./assets/background/tare-people.webp'),
    brokenSteel(steel, 'cell'), brokenSteel(steel, 'crossing'), brokenSteel(steel, 'shards'),
  ]);
  return { cells, fragments: { ...front, ...crossing, glass: shards.whole }, carriers: { ...crane, ...bridge }, people, steel };
}

export async function loadKit(inbound = false) {
  const [deck, trim, steel, hatch, sinter, stencil, baseColor, normal, orm, smoke, fittings, ...parts] = await Promise.all([
    sheet('deck-x3'), sheet('machine-trim'), sheet('cold-rolled-v3'),
    sheet('hatch'), sheet('sinter'), texture(FOUNDRY_STENCIL_TEXTURE_PATH),
    texture(ROCK_SURFACE_ASSETS.baseColor), texture(ROCK_SURFACE_ASSETS.normal, true), texture(ROCK_SURFACE_ASSETS.orm, true),
    texture(flipbookSheetPath('smoke')), inbound ? null : galleryFronts(),
    ...Object.values(models).map(model => hull(...model)),
  ]);
  const library = Object.fromEntries(Object.keys(models).map((key, i) => [key, parts[i]]));
  const glow = new Uint8Array(128 * 128 * 4);
  for (let i = 0; i < glow.length; i += 4) {
    const r = Math.hypot(i / 4 % 128 - 64, Math.floor(i / 512) - 64) / 64;
    glow.set([255, 255, 255, 255 * Math.max(0, 1 - r) ** 3], i);
  }
  const map = new T.DataTexture(glow, 128, 128);
  map.needsUpdate = true;
  const rock = paint(0xffffff);
  rock.name = 'Material_Stone_quarry';
  finishQuarriedStone(rock, { baseColor, normal, orm }, false);
  rock.color.multiplyScalar(0.19);
  const kit = {
    rock, sinter, stencil, map, smoke, ...fittings, hatch: paint(0xe3d8c7, hatch),
    trim: paint(0xffffff, trim),
    hull(parent, kind) { parent.add(library[kind].clone()); },
    deck: paint(0x958e80, deck), wall: paint(0xb6ae9e, steel), iron: paint(0xc6bdaa, trim),
    yellow: paint(0xffac31, trim), dark: paint(0x35322e, steel),
    white: lit(0xffe8bc), blue: lit(0xffdfa0), amber: lit(0xffa53a),
    pool(parent, color, x, y, z, size, opacity = 1) {
      const m = new T.Mesh(new T.PlaneGeometry(size, size), glowMaterial(color, opacity, { map, toneMapped: false }));
      m.rotation.x = -Math.PI / 2;
      return at(parent, m, x, y, z);
    },
  };
  kit.iron.userData.sheet = kit.yellow.userData.sheet = true;
  kit.white.color.multiplyScalar(3);
  lenses.set(kit.white, kit.iron);
  kit.amber.color.multiplyScalar(2);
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
