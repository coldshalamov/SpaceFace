// node tools/art/bake-harbour-light.mjs
// Offline light transport for the Helios trade hub and its SCN wheel.
// Cast the solar projection at full resolution. The coarser, independent
// volume traces short rays to find occluding neighbours and working lamps.
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { Matrix4, Vector3 } from 'three';
import { gzipSync } from 'node:zlib';
import { writeFileSync } from 'node:fs';
import { HARBOUR_PATH, SIDE, ROOF_SIDE, DEPTH_SPAN, CELL, ORIGIN, SUN, UP, RIGHT } from '../../src/render/nocturne/harbourStamp.js';

const N = SIDE / 8, H = 64;
const solids = new Uint8Array(N * H * N);
const depth = new Float32Array(SIDE * SIDE);
const payload = new Uint8Array(SIDE * SIDE * 4);
const origin = new Vector3(...ORIGIN);
const roof = new Uint8Array(ROOF_SIDE * ROOF_SIDE);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);

function lightSpace(p) {
  return { x: (p.dot(RIGHT) / DEPTH_SPAN + .5) * SIDE - .5,
    y: (p.dot(UP) / DEPTH_SPAN + .5) * SIDE - .5,
    z: p.dot(SUN) / DEPTH_SPAN + .5 };
}

function project(a, b, c) {
  const x0 = Math.max(0, Math.ceil(Math.min(a.x,b.x,c.x)));
  const y0 = Math.max(0, Math.ceil(Math.min(a.y,b.y,c.y)));
  const x1 = Math.min(SIDE - 1, Math.floor(Math.max(a.x,b.x,c.x)));
  const y1 = Math.min(SIDE - 1, Math.floor(Math.max(a.y,b.y,c.y)));
  const ux = b.x-a.x, uy = b.y-a.y, vx = c.x-a.x, vy = c.y-a.y;
  const det = ux*vy - vx*uy;
  if (Math.abs(det) < 1e-9) return;
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    const u = ((x-a.x)*vy - (y-a.y)*vx) / det;
    const v = ((y-a.y)*ux - (x-a.x)*uy) / det;
    if (u < 0 || v < 0 || u+v > 1) continue;
    const z = a.z + u*(b.z-a.z) + v*(c.z-a.z);
    const i = x + y*SIDE;
    depth[i] = Math.max(depth[i], z);
  }
}

const index = (x,y,z) => (y*N + z)*N + x;
function stamp(a, b, c, value) {
  const n = Math.ceil(Math.max(a.distanceTo(b), b.distanceTo(c), a.distanceTo(c)) / (CELL*.55)) || 1;
  for (let i=0;i<=n;i++) for (let j=0;j<=n-i;j++) {
    const k = n-i-j, unit = 1/(CELL*n);
    // Keep the highest point on each vertical, in quarter metres above -8.
    // Gather before clipping to the indirect light volume. Even an unlit
    // antenna at the far end of the wheel can cross the pilot's sightline.
    const u = Math.floor((a.x*i+b.x*j+c.x*k)/n + ROOF_SIDE/2);
    const v = Math.floor((a.z*i+b.z*j+c.z*k)/n + ROOF_SIDE/2);
    const h = Math.ceil(((a.y*i+b.y*j+c.y*k)/n + ORIGIN[1]+8)*4);
    if (h > 255 || u<0 || v<0 || u>=ROOF_SIDE || v>=ROOF_SIDE) throw new Error('Helios envelope out of range');
    const tile = v*ROOF_SIDE + u;
    if (h>roof[tile]) roof[tile] = h;
    const x = Math.floor((a.x*i+b.x*j+c.x*k)*unit + N/2);
    const y = Math.floor((a.y*i+b.y*j+c.y*k)*unit + H/2);
    const z = Math.floor((a.z*i+b.z*j+c.z*k)*unit + N/2);
    if (x<0 || x>=N || y<0 || y>=H || z<0 || z>=N) continue;
    const at = index(x,y,z);
    solids[at] = Math.max(value, solids[at]);
  }
}

async function cast(part) {
  const doc = await io.read('assets/ships/parts/places/'+part+'.glb');
  let count = 0;
  for (const node of doc.getRoot().listNodes()) {
    if (!node.getMesh() || !node.getName().startsWith('LOD0_')) continue;
    const matrix = new Matrix4().fromArray(node.getWorldMatrix());
    for (const prim of node.getMesh().listPrimitives()) {
      const material = prim.getMaterial()?.getName() || '';
      if (/stencil|Canopy|Warning|livery/.test(material)) continue;
      const lamp = /Emissive_(Warm|Amber)/.test(material);
      if (!lamp && /Emissive/.test(material)) continue;
      const p = prim.getAttribute('POSITION'), points = [], projected = [];
      const a = [0,0,0];
      for (let i=0;i<p.getCount();i++) {
        const v = new Vector3().fromArray(p.getElement(i,a)).applyMatrix4(matrix).sub(origin);
        points.push(v);
        projected.push(lightSpace(v));
      }
      const ix = prim.getIndices()?.getArray();
      const n = ix?.length ?? points.length;
      for(let i=0;i<n;i+=3) {
        const u=ix?ix[i]:i, v=ix?ix[i+1]:i+1, w=ix?ix[i+2]:i+2;
        if (!lamp) project(projected[u],projected[v],projected[w]);
        stamp(points[u],points[v],points[w],lamp?2:1);
        count++;
      }
    }
  }
  if (!count) throw new Error('Missing structure '+part);
  console.log(part,count);
}
await cast('place_station_trade_hub');
await cast('var_station_trade_hub_scn_overlay_v01');

// Precompute the clearance for a pilot-sized corridor. A gradual skirt
// outside the protected area starts the lift before a sheer wall reaches
// the ship. It also avoids a one-cell camera step at the lip of the wheel.
function clearanceField() {
  const field = new Uint8Array(roof.length);
  for (let z=0;z<ROOF_SIDE;z++) for (let x=0;x<ROOF_SIDE;x++) {
    const h = roof[z*ROOF_SIDE+x];
    if (!h) continue;
    const reach = Math.ceil(6 + h / 20);
    for (let dz=-reach; dz<=reach; dz++) for (let dx=-reach; dx<=reach; dx++) {
      const u = x+dx, v = z+dz;
      if (u<0 || v<0 || u>=ROOF_SIDE || v>=ROOF_SIDE) continue;
      const i = v*ROOF_SIDE + u;
      const y = h - Math.max(0, Math.floor(20 * (Math.sqrt(dx*dx+dz*dz)-6)));
      if (y>field[i]) field[i] = y;
    }
  }
  return field;
}
const heights = clearanceField();
if (process.argv.includes('--roof-only')) {
  // Reuse an existing light bake when only corridor dimensions changed.
  const { gunzipSync } = await import('node:zlib');
  const { readFileSync } = await import('node:fs');
  const original = gunzipSync(readFileSync(HARBOUR_PATH)).subarray(0, payload.length);
  if (original.length !== payload.length) throw new Error('Missing Helios light bake');
  writeFileSync(HARBOUR_PATH, gzipSync(Buffer.concat([original, heights]), {level:9}));
  process.exit(0);
}

// Uniform sphere. All points use the same deterministic sequence, so
// neighbouring samples agree on thin trusses, ribs and gantry undersides.
const rays = [];
for (let i=0;i<72;i++) {
  const y = 2*(i+.5)/72-1, t = i*2.39996323, r = Math.sqrt(1-y*y);
  const x = Math.cos(t)*r, z = Math.sin(t)*r, path = [];
  let last=0;
  for (let k=1;k<=20;k++) {
    const d=k*.72;
    const a=Math.round(x*d), b=Math.round(y*d), c=Math.round(z*d);
    const step=index(a,b,c);
    if (step!==last) path.push({a,b,c,d});
    last=step;
  }
  rays.push(path);
}
function field(x,y,z,i) {
  let occlusion=0, amber=0;
  for(const path of rays) {
    for (let j=0;j<path.length;j++) {
      const {a,b,c,d} = path[j], xx=x+a, yy=y+b, zz=z+c;
      if (xx<0 || xx>=N || yy<0 || yy>=H || zz<0 || zz>=N) break;
      const m = solids[index(xx,yy,zz)];
      if (!m) continue;
      occlusion += 1/(1 + .024*d*d);
      if (m===2) amber += 1/(1 + .18*d*d);
      break;
    }
  }
  payload[i+2]=Math.round(255*occlusion/rays.length);
  payload[i+3]=Math.round(255*Math.min(1, 5*amber/rays.length));
}
for(let y=0;y<H;y++) for(let z=0;z<N;z++) for(let x=0;x<N;x++) {
  const i=((z+(y>>3)*N)*SIDE + x+(y&7)*N);
  const d=Math.round(65535*depth[i]);
  payload[4*i]=d>>8; payload[4*i+1]=d&255;
  const px=x-N/2,pz=z-N/2;
  if(px*px+pz*pz<68*68 && y>=4 && y<H-1) field(x,y,z,4*i);
}

// Indirect light diffuses across adjacent cells. Give window spill a
// smooth shoulder while leaving the sun projection and the vent edges crisp.
const indexInSheet = (x,y,z) => ((z+(y>>3)*N)*SIDE + x+(y&7)*N)*4 + 3;
const temp = new Uint8Array(payload.length/4);
for (const [u,v,w] of [[1,0,0],[0,1,0],[0,0,1]]) {
  for (let i=0;i<temp.length;i++) temp[i] = payload[4*i+3];
  for(let y=1;y<H-1;y++) for(let z=1;z<N-1;z++) for(let x=1;x<N-1;x++) {
    const i = indexInSheet(x,y,z);
    const lo = indexInSheet(x-u,y-v,z-w), hi = indexInSheet(x+u,y+v,z+w);
    payload[i] = (temp[lo>>2] + 2*temp[i>>2] + temp[hi>>2] + 2) >> 2;
  }
}

// Repeated planes make most neighbouring sun depths differ by a small
// constant. Delta-code the 16-bit word before compression. Five bits are
// sufficient for filtered ambient visibility and indirect spill.
for (let i=payload.length-4; i>=4; i-=4) {
  const high = payload[i]*256 + payload[i+1] - payload[i-4]*256 - payload[i-3];
  payload[i] = high >> 8;
  payload[i+1] = high;
  payload[i+2] &= 248;
  payload[i+3] &= 248;
}
const bytes = gzipSync(Buffer.concat([payload, heights]),{level:9});
writeFileSync(HARBOUR_PATH, bytes);
console.log('Harbour field', bytes.length,'bytes');
