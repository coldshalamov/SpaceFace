// The works mule. Seven replaceable teeth ahead of an armoured cab, a pair
// of slag pots, a rack of blooms and the striped brake van. +X is the plow.
import * as THREE from 'three';
import { createKitSurfaceBatch } from './kitSurfaceBatch.js';
import { getGeometry, getMaterial } from './visualResources.js';

const pit = 0x121922, iron = 0x354151, rim = 0xaeb1a6, rust = 0x923e24;
const yellow = 0xee9228, paint = 0xbc521b, ivory = 0xead6a1;
const sides = [-1, 1];

// Shared mill plate. Bake the recesses, rolled bead, rivets and parallel
// gouges from a double-resolution height field once, at material creation.
function millPlate(material, cache) {
  const size = 128, high = size * 2;
  const height = new Float32Array(high * high);
  const normal = new Uint8Array(size * size * 4);
  const orm = new Uint8Array(normal.length), paint = new Uint8Array(normal.length);
  for (let y = 0; y < high; y++) {
    const groove = y === 69 || y === 73 || y === 178;
    for (let x = 0; x < high; x++) {
      const i = high*y+x;
      const grain = ((Math.imul(i ^ (i >>> 5), 0x9e3779b1) >>> 24) - 128) / 1400;
      const seam = Math.min(x, high-x, y, high-y);
      const dx = (x+16)%32-16, dy = Math.min(y, high-y)-13;
      const bolt = Math.max(0, 12-dx*dx-dy*dy);
      height[i] = grain + .15*bolt + (seam < 3 ? -1.5 : seam < 6 ? .6 : 0)
        - (groove && x > y/2 && x < 221 ? .85 : 0);
    }
  }
  const mask = high - 1;
  function sample(x,y) { return height[(x & mask) + high*(y & mask)]; }
  for (let y = 0; y < high; y += 2) for (let x = 0; x < high; x += 2) {
    const i = 2*(y*size+x);
    const dx = sample(x-1,y)-sample(x+2,y);
    const dy = sample(x,y-1)-sample(x,y+2);
    const h = (sample(x,y)+sample(x+1,y)+sample(x,y+1)+sample(x+1,y+1))*.25;
    const scale = 127/Math.sqrt(dx*dx+dy*dy+4);
    normal[i] = 128+dx*scale;
    normal[i+1] = 128+dy*scale;
    normal[i+2] = 128+2*scale;
    const exposed = Math.min(1, Math.abs(h));
    orm[i] = 255+Math.min(0,h)*60;
    orm[i+1] = 211-exposed*106;
    orm[i+2] = 94+exposed*145;
    const v = 221+Math.min(.6,h)*44;
    paint[i] = v;
    paint[i+1] = v-5;
    paint[i+2] = v-10;
    normal[i+3] = orm[i+3] = paint[i+3] = 255;
  }
  function map(key, data) {
    return cache('works:mill:'+key, () => {
      const t = new THREE.DataTexture(data, size, size);
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.generateMipmaps = true;
      t.minFilter = THREE.LinearMipmapLinearFilter;
      t.magFilter = THREE.LinearFilter;
      t.needsUpdate = true;
      return t;
    });
  }
  material.normalMap = map('normal',normal);
  material.map = map('paint',paint);
  material.aoMap = material.roughnessMap = material.metalnessMap = map('orm',orm);
  return material;
}

function casting(index, luminous) {
  const batch = createKitSurfaceBatch({ units: 1 });
  // Paint and hot glass are separate batches, one draw each.
  function plate(x, y, z, w, h, d, color, cut = 1, yaw = 0, hot = false) {
    if (luminous !== hot) return;
    const a = w / 2, b = d / 2, c = Math.min(cut, a * .9, b * .9);
    const cos = Math.cos(yaw), sin = Math.sin(yaw);
    const loop = (height, inset) => [
      [a-c,b], [a,b-c], [a,c-b], [a-c,-b], [c-a,-b], [-a,c-b], [-a,b-c], [c-a,b],
    ].map(([u,v]) => {
      u *= 1 - inset / a;
      v *= 1 - inset / b;
      return [x + u*cos - v*sin, height, z + u*sin + v*cos];
    });
    const lip = Math.min(h * .32, a * .22, b * .22, 1.2);
    const foot = loop(y, 0), edge = loop(y+h-lip, 0), cap = loop(y+h, lip);
    for (let i = 0; i < 8; i++) {
      const j = (i+1)%8;
      batch.face([foot[i], foot[j], edge[j], edge[i]], color, [.38,.38,.82,.82]);
      batch.face([edge[i], edge[j], cap[j], cap[i]], hot ? color : rim, i%2 ? .48 : .84);
    }
    batch.face(cap, color);
  }
  const lamp = (x,y,z,w,h,d,color) => plate(x,y,z,w,h,d,color,1,0,true);
  const engine = index === 0, tail = index === 4;
  batch.part('Shoes');
  plate(0,-14,0,84,12,60,pit,9);
  if (!tail) plate(-54,-9,0,30,9,12,iron);
  for (const s of sides) {
    plate(0,-11,30*s,78,11,9,rust,3);
    for (const x of [-27, 25]) {
      plate(x,-20,30*s,27,17,13,pit,5);
      plate(x,-8,33*s,21,9,10,iron,3);
      plate(x,1,33*s,11,2,6,yellow);
      lamp(x-8,-5,37*s,4,4,2,0xff6716);
    }
  }
  if (engine) {
    batch.part('Pilot');
    for (let i = -3; i <= 3; i++) {
      const x = 52 - Math.abs(i)*4;
      plate(x-7,-13,i*11,25,17,10,i === -2 ? iron : yellow,3,-i*.08);
      plate(x+3,1,i*11,5,5,9,ivory,1,-i*.08);
      plate(x-6,4,i*11,8,1,4,pit);
    }
    plate(6,-3,0,69,22,61,paint,13);
    plate(13,17,0,48,9,50,pit,10);
    for (const s of sides) {
      plate(6,0,31*s,51,15,16,yellow,6);
      for (const x of [-7,2,11]) plate(x,15,s*31,4,1,14,pit,1,.39*s);
      lamp(29,25,10*s,5,2,16,0xffb84a);
      plate(37,7,22*s,14,8,13,pit,4);
      lamp(40,15,22*s,6,2,8,0xffecae);
      plate(-28,0,20*s,26,23,18,iron,5);
      plate(-28,23,20*s,20,2,12,pit,3);
      for (const x of [-34,-28,-22]) lamp(x,25,20*s,3,1,9,0xff731a);
      // Trunnions tie the plow back to the shoes.
      plate(30,12,32*s,34,6,6,s < 0 ? rust : iron,2,-s*.23);
      plate(15,17,35*s,8,3,8,rim,3);
      plate(15,20,35*s,5,1,5,pit,2);
      plate(44,3,29*s,7,11,7,rust,2);
      plate(35,8,28*s,18,4,7,paint,2);
      plate(-24,3,9*s,11,10,11,rust,2);
    }
    plate(6,25,0,37,6,46,yellow,8);
    plate(3,31,5,27,2,25,pit,5);
    plate(3,33,5,24,2,22,iron,5);
    for (const s of sides) plate(1,35,5+8*s,5,7,5,rust);
    plate(1,42,5,5,3,21,rim);
    plate(21,28,0,10,5,42,rust,4);
    plate(-22,-3,0,15,36,16,pit,5);
    plate(-22,33,0,19,5,19,iron,6);
    plate(-22,38,0,15,1,15,pit,5);
    plate(-27,16,-8,5,10,5,ivory);
    plate(-27,16,8,5,10,5,rust);
    plate(41,5,0,17,13,19,iron,5);
    lamp(48,18,0,9,3,12,0xe4faff);
  } else if (index === 1 || index === 3) {
    batch.part('Ladle');
    plate(0,-3,0,72,12,59,rust,12);
    plate(0,9,0,60,13,56,iron,17);
    plate(0,22,0,51,3,48,pit,14);
    if (index === 1) {
      plate(0,25,0,43,1,40,0xff5010,12,0,true);
      plate(2,26,0,34,1,33,0xffbb36,10,0,true);
      lamp(6,27,3,21,1,23,0xffecad);
    } else {
      plate(0,25,0,48,3,45,paint,13);
      plate(0,28,0,8,4,52,iron);
    }
    for (const s of sides) plate(0,0,30*s,20,23,10,yellow,4);
  } else if (!tail) {
    batch.part('Blooms');
    for (let i = -2; i <= 2; i++) plate(i%2*3,-2,i*11,74,18,10,i%2 ? iron : rust,2);
    for (const x of [-22,22]) plate(x,16,0,6,4,63,yellow);
  } else {
    batch.part('Brake');
    plate(9,-3,0,58,19,48,iron,8);
    plate(10,16,0,48,5,39,ivory,6);
    for (const s of sides) {
      plate(-28,-3,21*s,23,11,13,paint,4);
      lamp(-35,8,21*s,8,2,10,0xff2010);
      for (let i = 0; i < 3; i++) plate(i*12-3,21,9*s,6,1,19,pit,1,-.47*s);
    }
  }
  const geometry = batch.finish();
  if (!luminous) {
    const { position: p, normal: n } = geometry.attributes;
    const uv = new THREE.BufferAttribute(new Float32Array(p.count * 2), 2);
    for (let i = 0; i < p.count; i++) {
      const top = Math.abs(n.getY(i)) > .6;
      const end = !top && Math.abs(n.getX(i)) > .7;
      uv.setXY(i, (end ? p.getZ(i) : p.getX(i))/38 + index*.23,
        (top ? p.getZ(i) : p.getY(i))/29 + .5);
    }
    geometry.setAttribute('uv', uv);
  }
  return geometry;
}

export function buildWorksTrain(entity, slagMaterial, emberMaterial, cache = (_, make) => make()) {
  const root = new THREE.Group();
  const index = entity.data.freightIndex;
  for (const hot of [false, true]) {
    const geometry = getGeometry('works:' + index + ':' + hot, () => casting(index, hot));
    const material = getMaterial('works:' + hot, () => {
      if (!hot) return millPlate(slagMaterial(0xffffff, .8, .64), cache);
      const glass = emberMaterial().clone();
      glass.vertexColors = true;
      glass.color.setRGB(3, 3, 3);
      return glass;
    });
    root.add(new THREE.Mesh(geometry, material));
  }
  if (entity.data.trainFacing === -1) for (const child of root.children) child.rotation.y = Math.PI;
  root.userData.kind = 'payload';
  return root;
}
