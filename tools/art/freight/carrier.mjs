// Cut the production hull offline. Preserve the shared origin across the tear.
import * as T from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {readFile} from 'node:fs/promises';
const bytes=await readFile('assets/ships/parts/wholeships/ore_barge_production_v1_lod1.glb');
const {scene}=await new GLTFLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.length),'');
scene.updateMatrixWorld(true);

const bounds=new T.Box3();
scene.traverse(o=>{if(o.isMesh && o.name.startsWith('LOD1_'))bounds.expandByObject(o,true);});
const extent=bounds.getSize(new T.Vector3()), center=bounds.getCenter(new T.Vector3());
function clip(poly, plane) {
  const result=[];
  for(let i=0;i<poly.length;i++){
    const a=poly[i],b=poly[(i+1)%poly.length],u=plane(a),v=plane(b);
    if(u>=0)result.push(a);
    if(u*v<0)result.push(a.clone().lerp(b,u/(u-v)));
  }
  return result;
}
export function carrier(s,obj){
  let count=(obj.match(/^v /gm)||[]).length;
  const lines=[obj,''];
  scene.traverse(o=>{
    if(!o.isMesh || !o.name.startsWith('LOD1_'))return;
    const g=o.geometry;
    const tile=({Armor:0,Hull:6,Mechanical:0,Ceramic:7,Warning:2,Accent:2})[o.name.slice(5)]??3;
    lines.push('o hullm'+tile+'_skin');
    const points=[];
    for(let i=0;i<g.attributes.position.count;i++){
      const v=new T.Vector3().fromBufferAttribute(g.attributes.position,i).applyMatrix4(o.matrixWorld).sub(center).divide(extent);
      const x=v.z*24;
      points.push(new T.Vector3(Math.abs(x)>10 ? Math.sign(x)*(10+.57*(Math.abs(x)-10)) : x,v.y*18,-v.x*84));
    }
    function emit(poly){
      if(poly.length<3)return;
      const ids=poly.map(p=>{
        lines.push('v '+p.x+' '+(-p.z)+' '+p.y);
        return ++count;
      });
      lines.push('f '+ids.join(' '));
    }
    for(let i=0;i<g.index.count;i+=3){
      let p=clip([0,1,2].map(j=>points[g.index.getX(i+j)]),v=>s*v.z);
      // Subtract open top of the ore well, keeping the hull under its floor.
      for(const outside of [v=>s*v.z-13,v=>v.x-6,v=>-v.x-6,v=>-v.y-3]){
        if(!p.length)break;
        emit(clip(p,outside));
        p=clip(p,v=>-outside(v));
      }
    }
  });
  return lines.join('\n');
}
