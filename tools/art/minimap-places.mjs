// Orthographic survey stamps from the actual place models. Run from the repo root.
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { Vector3, Matrix4 } from 'three';
import sharp from 'sharp';

const places = ['station_trade_hub', 'station_military', 'station_blackmarket',
  'station_fab', 'station_mining', 'station_refinery', 'station_research', 'gate_jump_ring'];
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const cell = 64;
const side = cell * 4;
const stamps = [];
for (const place of places) {
  const doc = await io.read('assets/ships/parts/places/place_' + place + '.glb');
  const faces = [];
  let radius = 0;
  doc.getRoot().listScenes()[0].traverse(node => {
    if (!node.getName().startsWith('LOD0_')) return;
    const matrix = new Matrix4().fromArray(node.getWorldMatrix());
    for (const mesh of node.getMesh()?.listPrimitives() || []) {
      const pos = mesh.getAttribute('POSITION');
      const indices = mesh.getIndices()?.getArray();
      const material = mesh.getMaterial()?.getName() || '';
      const points = Array.from({length: pos.getCount()}, (_,i) => {
        const v = new Vector3(...pos.getElement(i, [])).applyMatrix4(matrix);
        radius = Math.max(radius, Math.abs(v.x), Math.abs(v.z));
        return v;
      });
      for (let i=0; i<(indices?.length ?? points.length); i+=3) {
        const [a,b,c] = [i,i+1,i+2].map(j=>points[indices?.[j] ?? j]);
        const normal = b.clone().sub(a).cross(c.clone().sub(a)).normalize();
        if (Math.abs(normal.y) < .001) continue;
        const light = .42 + .5 * normal.y + .36 * normal.x + .32 * normal.z;
        const ink = /emissive|light|lamp/i.test(material) ? [255,214,117]
          : /mechan|graphite|dark/i.test(material) ? [63,116,146] : [176,226,244];
        faces.push({a,b,c, rgb:ink.map(channel=>Math.min(255,Math.round(channel * Math.max(.28,light))))});
      }
    }
  });
  // Match the chart's negative X, negative Z axes. Resolve depth before downsampling.
  const pixels = Buffer.alloc(side*side*4);
  const depth = new Float32Array(side*side).fill(-Infinity);
  const pixel = x=>side/2-x*(side/2-3)/radius;
  for (const {a,b,c,rgb} of faces) {
    const ax=pixel(a.x), ay=pixel(a.z), bx=pixel(b.x), by=pixel(b.z), cx=pixel(c.x), cy=pixel(c.z);
    const det=(by-cy)*(ax-cx)+(cx-bx)*(ay-cy);
    for(let y=Math.ceil(Math.min(ay,by,cy));y<=Math.max(ay,by,cy);y++) {
      for(let x=Math.ceil(Math.min(ax,bx,cx));x<=Math.max(ax,bx,cx);x++) {
        const u=((by-cy)*(x-cx)+(cx-bx)*(y-cy))/det;
        const v=((cy-ay)*(x-cx)+(ax-cx)*(y-cy))/det;
        if(u<0 || v<0 || u+v>1) continue;
        const h=u*a.y+v*b.y+(1-u-v)*c.y, i=y*side+x;
        if(h<=depth[i]) continue;
        depth[i]=h;
        pixels.set(rgb,i*4);
        pixels[i*4+3]=255;
      }
    }
  }
  if (!faces.length || !radius) throw Error(place);
  const input = await sharp(pixels,{raw:{width:side,height:side,channels:4}})
    .resize(cell).sharpen({sigma:.8}).png().toBuffer();
  stamps.push({input,top:0,left:cell*stamps.length});
}
await sharp({create:{width:cell*places.length,height:cell,channels:4,background:'#00000000'}})
  .composite(stamps).png({palette:true,colors:128}).toFile('assets/ui/renders/minimap-places.png');
