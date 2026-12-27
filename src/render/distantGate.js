// Distance cuts of the Massline gate, in the forge model's local metres.
// The package owns the axle, fit and orientation, and all twelve moving pivots.
import * as THREE from 'three';
import { Surface } from './machinedSurface.js';
import { gunSteelMaterial, gunLensMaterial } from './fittedGuns.js';
import { getGeometry } from './visualResources.js';

const IVORY = 0x8c8573, DARK = 0x252e38, STEEL = 0x4d5a63, TEAL = 0x195165, HAZARD = 0xbd782a;
const CYAN = 0x63eaff, AMBER = 0xffb14f, RED = 0xff4434, GREEN = 0x51ff86;
const STEP = Math.PI / 6, GAP = 3.5 * Math.PI / 180;
const polar = (x, r, a) => [x, r * Math.sin(a), -r * Math.cos(a)];

function box(out, x, y, z, w, h, d, color, value = 1) {
  const section = side => [[-1,-1], [1,-1], [1,1], [-1,1]].map(([u,v]) =>
    [x + side*w*.5, y + u*h*.5, z + v*d*.5]);
  const a = section(-1), b = section(1);
  for (let i = 0; i < 4; ++i) {
    const j = (i+1) % 4;
    out.face([a[i], a[j], b[j], b[i]], color, value);
  }
  out.face(a.reverse(), color, value);
  out.face(b, color, value);
}

function arc(out, x, inner, outer, a, b, color, intensity = 1) {
  const points = [polar(x,inner,a), polar(x,outer,a), polar(x,outer,b), polar(x,inner,b)];
  out.face(x < 0 ? points.reverse() : points, color, intensity);
}

// Adjacent armour and winding segments share their radial ends. Only the
// thicker coils need closing plates where they stand proud of the ring.
function housing(out, a, b, width, inner, outer, paint, coil) {
  for (const side of [-1, 1]) arc(out, side*width, inner, outer, a, b, paint);
  out.face([polar(-width,outer,a), polar(-width,outer,b), polar(width,outer,b), polar(width,outer,a)], paint);
  out.face([polar(width,inner,a), polar(width,inner,b), polar(-width,inner,b), polar(-width,inner,a)], DARK);
  if (coil) for (const angle of [a,b]) {
    const wall = [polar(-width,inner,angle), polar(-width,outer,angle),
      polar(width,outer,angle), polar(width,inner,angle)];
    out.face(angle === a ? wall : wall.reverse(), STEEL);
  }
}

function ring(lit) {
  const out = new Surface();
  for (let i = 0; i < 12; ++i) {
    const coil = i*STEP, a = coil+GAP, mid = coil+STEP*.5, b = coil+STEP-GAP;
    if (lit) {
      housing(out, coil-GAP, a, 7.6, 32, i%3 ? 42.2 : 43, DARK, true);
      housing(out, a, mid, 6, 32.45, 41.3, IVORY, false);
      housing(out, mid, b, 6, 32.45, 41.3, IVORY, false);
      housing(out, mid-.048, mid+.048, 1.6, 28.5, 32.6, STEEL, true);
      for (const x of [-6.15,6.15]) arc(out,x,34.5,35.6,mid+.012,b-.04,TEAL);
    } else {
      for (const side of [-1,1]) {
        arc(out,side*6.16,34.5,35.55,a+.04,mid,CYAN,1.8);
        arc(out,side*7.66,33,41,coil-.018,coil+.018,CYAN,1.65);
        arc(out,side*6.15,39,39.7,a+.06,a+.16,AMBER,1.55);
      }
      // The winding continues across the spine, visible edge-on.
      const r = i%3 ? 42.3 : 43.1;
      out.face([polar(-7.6,r,coil-.018), polar(-7.6,r,coil+.018),
        polar(7.6,r,coil+.018), polar(7.6,r,coil-.018)], CYAN, 1.65);
    }
  }
  // Crown control room, its mast and the counterweight under the opening.
  if (lit) {
    box(out,0,44.5,0,15,7,11,DARK);
    box(out,0,49.8,0,17.6,3.6,14,IVORY);
    box(out,2.5,54,1,.55,5,.55,STEEL);
    box(out,0,-44.1,0,14,7.8,12,DARK);
    box(out,0,-47,0,16,1.1,12.3,HAZARD);
  } else {
    box(out,0,49.6,0,17.8,1,14.2,AMBER,1.85);
    box(out,2.5,56.35,1,.66,.65,.66,RED,3);
    box(out,0,-48.28,0,1.1,.6,1.1,RED,3);
  }
  for (const side of [-1,1]) {
    if (lit) {
      box(out,0,0,45*side,19,2,10.4,STEEL);
      box(out,5.2,2.4,44.5*side,5,3.6,6.5,IVORY);
      box(out,-7,3.5,47.5*side,1,5,1,HAZARD);
      box(out,-4.5,6,47.5*side,6.5,.8,.8,HAZARD);
    } else {
      box(out,0,.3,50.28*side,.74,.74,.74,side < 0 ? RED : GREEN,3);
      box(out,5.2,2.6,44.5*side,5.2,.7,6.65,AMBER,1.45);
    }
  }
  const geometry = out.geometry(lit);
  geometry.userData.spacefaceSharedAsset = true;
  return geometry;
}

// The motion bank parks pivots whose children are hidden. Keep their original
// visibility as the signal to that bank, and combine their lit carriages in
// one position stream after the original controller has sampled its pose.
function carriages(pivots) {
  const out = new Surface();
  // Unlit corners can be shared across all three faces. Only sixteen
  // positions per pivot change, even during a full charge or reset.
  function block(y, xSpan, span, color, brightness) {
    const base = out.positions.length / 3;
    const paint = out.paint.setHex(color).multiplyScalar(brightness);
    for (const x of [-xSpan, xSpan]) for (const [u,v] of [[-1,-1],[1,-1],[1,1],[-1,1]]) {
      out.positions.push(x*.5,y + u*span*.5,v*span*.5);
      out.colors.push(paint.r, paint.g, paint.b);
    }
    for (let i = 0; i < 4; ++i) {
      const j = base+i, k = base+(i+1)%4;
      out.indices.push(j,k,k+4,j,k+4,j+4);
    }
    out.indices.push(base,base+2,base+1,base,base+3,base+2,
      base+4,base+5,base+6,base+4,base+6,base+7);
  }
  for (let i = 0; i < pivots.length; ++i) {
    const start = out.positions.length;
    block(0,1.5,1.05,IVORY,.8);
    block(-.63,.95,.72,CYAN,2.05);
    const angle = (i+.5)*STEP - Math.PI*.5, c = Math.cos(angle), s = Math.sin(angle);
    for (let j = start; j < out.positions.length; j += 3) {
      const y = out.positions[j+1], z = out.positions[j+2];
      out.positions[j+1] = y*c - z*s;
      out.positions[j+2] = y*s + z*c;
    }
  }
  const geometry = out.geometry(false);
  const local = new Float32Array(out.positions);
  const xyz = geometry.attributes.position.setUsage(THREE.DynamicDrawUsage);
  const stride = xyz.count / pivots.length;
  const matrix = new THREE.Matrix4(), point = new THREE.Vector3();
  const update = () => {
    for (let i = 0; i < pivots.length; ++i) {
      const node = pivots[i];
      matrix.compose(node.position, node.quaternion, node.scale);
      for (let v = i * stride; v < (i+1) * stride; ++v) {
        point.fromArray(local, v*3).applyMatrix4(matrix).toArray(xyz.array, v*3);
      }
    }
    xyz.needsUpdate = true;
  };
  update();
  geometry.computeBoundingBox();
  geometry.boundingBox.expandByScalar(2);
  geometry.boundingSphere.set(new THREE.Vector3(), 32);
  return { geometry, update };
}

export function installDistantGate(root) {
  const pivots = new Array(12);
  const sources = [];
  root.traverse(node => {
    const pivot = /^MOTION_GATE_TIP_(\d+)$/.exec(node.name);
    if (pivot) pivots[Number(pivot[1])] = node;
    const tags = node.userData.spacefaceTags;
    if (!node.isMesh || node.userData.spacefaceDepthPrepass) return;
    if (tags?.lod === 'lod2' || (tags?.lod === 'lod1' && node.name.includes('MOTION_GATE_TIP_'))) sources.push(node);
  });
  const axle = pivots[0]?.parent;
  if (!axle || pivots.length !== 12 || pivots.filter(p => p?.parent === axle).length !== 12
      || !sources.length || typeof root.userData.updateLod !== 'function') return null;
  const moving = carriages(pivots);
  function add(name, geometry, material) {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = name;
    mesh.matrixAutoUpdate = false;
    mesh.visible = false;
    mesh.userData.spacefaceNoShadow = true;
    axle.add(mesh);
    return mesh;
  }
  const steel = add('Gate_DistantArmour', getGeometry('gate:armour', () => ring(true)), gunSteelMaterial);
  const lamps = add('Gate_DistantLamps', getGeometry('gate:lamps', () => ring(false)), gunLensMaterial);
  const tips = add('Gate_EmitterCarriages', moving.geometry, gunLensMaterial);
  for (const source of sources) source.layers.disableAll();
  const select = root.userData.updateLod;
  root.userData.updateLod = level => {
    select(level);
    steel.visible = lamps.visible = level === 'lod2';
    tips.visible = level === 'lod2' || level === 'lod1';
    if (tips.visible) moving.update();
  };
  root.userData.gateDistanceCut = true;
  return () => { if (tips.visible) moving.update(); };
}
