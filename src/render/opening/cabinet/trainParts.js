import * as T from 'three';
import { cloneMaterialPreservingShaderHooks } from '../../materialClone.js';

const stock = ['tractor','oreTub','hookCar','seamTank'];
const tiers = ['', 'Mid', 'Far'];

async function load(name) {
  const response = await fetch('./assets/opening/cabinet/' + name + '.bin');
  if (!response.ok) throw new Error('Freight casting unavailable: ' + name);
  const buffer = new T.InterleavedBuffer(new Float32Array(await response.arrayBuffer()), 8);
  const geometry = new T.BufferGeometry();
  geometry.setAttribute('position', new T.InterleavedBufferAttribute(buffer, 3, 0));
  geometry.setAttribute('normal', new T.InterleavedBufferAttribute(buffer, 3, 3));
  geometry.setAttribute('uv', new T.InterleavedBufferAttribute(buffer, 2, 6));
  const colour = new Uint8Array(3 * buffer.count);
  for (let i=0; i<buffer.count; i++) {
    const p=i*8, data=buffer.array;
    const brake=data[p+6]>=1280;
    if (brake) data[p+6]-=1280;
    const tread = Math.floor(data[p+6]/128) === 1;
    const oil = data[p+1]<-.55 && !tread ? .44 : 1;
    const dust = Math.max(0,data[p+4]) * .25;
    // Temper oxide on the shoes reads as dark claret under the haulway lamps.
    colour[3*i]=brake ? 67 : 245*oil;
    colour[3*i+1]=brake ? 46 : 233*oil*(1-dust*.46);
    colour[3*i+2]=brake ? 52 : 216*oil*(1-dust);
  }
  geometry.setAttribute('color',new T.BufferAttribute(colour,3,true));
  geometry.name=name;
  return geometry;
}

// One mesh per visible car. Choose the consist once, before rehearsal.
export async function trainParts(steel) {
  const castings = await Promise.all(stock.flatMap(name => tiers.map(tier => load(name+tier))));
  const material = cloneMaterialPreservingShaderHooks(steel);
  material.defines = { ...steel.defines };
  material.vertexColors = true;
  return {
    car(index, seed=0) {
      const lod = new T.LOD();
      // Shuffle triples so even a short consist carries all three loads.
      const group = Math.floor((index-1)/3);
      const hash = Math.imul((seed ^ group)+17, 0x45d9f3b) >>> 0;
      const type = index===0 ? 0 : 1 + ((hash%3 + (index-1)*(1+(hash>>>31)))%3);
      lod.name=stock[type];
      for (let i=0; i<3; i++) {
        lod.addLevel(new T.Mesh(castings[type*3+i],material),[0,31,67][i],.06);
      }
      return lod;
    },
    dispose() {
      for (const geometry of castings) geometry.dispose();
      material.dispose();
    },
  };
}
