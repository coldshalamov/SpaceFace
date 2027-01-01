import * as T from 'three';
import {gatePart} from './gateParts.js';

// Keep the centred bow and stern templates compatible with moving() and
// spill(), which samples the indexed end caps to make the hot torn edges.
export async function gateBarges(){
  const parts=await gatePart(new T.Group(),'barges',0,0);
  function half(name,stern){
    const mesh=parts[name];
    mesh.material.transparent=false;
    const g=mesh.geometry;
    const {position:p,color,finishData}=g.attributes;
    g.setIndex(Array.from({length:p.count},(_,i)=>i));
    for(let i=0;i<p.count;i++){
      const y=p.getY(i);
      if(stern&&y>8&&color.getX(i)>.95){
        finishData.setXYZ(i,.18,1,4.2);
      }else if(y<0){
        finishData.setXYZ(i,.36,1,.034);
      }
    }
    return new T.Group().add(mesh);
  }
  function tier(tag){
    return {bow:half(tag+'Bow',false),stern:half(tag+'Stern',true)};
  }
  return [0,1,2].map(i=>({near:tier('near'+i),far:tier('far'+i)}));
}
