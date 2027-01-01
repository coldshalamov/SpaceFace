import * as T from 'three';
import { at, mesh } from '../well/kit.js';
import { floorAt, stock } from './pit.js';

export function crossings(root,kit,parts) {
  const approach=at(root,new T.Group());
  const posts=stock(approach,kit.fragments.length1,20);
  const lip=stock(approach,kit.carriers.rail,30);
  const casing=stock(approach,kit.carriers.rack,30);
  const runs=stock(approach,{geometry:new T.CylinderGeometry(.1,.1,1,6),material:kit.dark},90);
  for (const side of [-1,1]) {
    let prior;
    for (const d of [65,155,288,345,402,452,568,675]) {
      const x=side*(d<300 ? 15 : d<500 ? 12-(d-300)*.022 : 19+(d-568)*.21);
      const z=-1340-d, floor=floorAt(d), h=6-floor;
      posts(x,floor+h/2,z,h/21,.53,.53,0,Math.PI/2);
      lip(x,-6,z,.95,1.8,1.6,Math.PI/2);
      casing(x,5,z,.75,.8,.78,Math.PI/2);
      if(prior && d!==568) {
        const length=Math.hypot(z-prior.z,x-prior.x);
        const yaw=Math.atan2(x-prior.x,z-prior.z);
        for(let k=0;k<3;k++) {
          const a=k/3,b=(k+1)/3;
          const drop=t=>4-3.8*t*(1-t)*4;
          const pitch=Math.atan2(length/3,drop(b)-drop(a));
          for(const offset of [0,.46]) runs(T.MathUtils.lerp(prior.x,x,(a+b)/2),
            (drop(a)+drop(b))/2+offset,T.MathUtils.lerp(prior.z,z,(a+b)/2),
            1,Math.hypot(length/3,drop(b)-drop(a)),1,yaw,0,pitch);
        }
      }
      prior={x,z};
    }
  }
  const crossings=[[-1495,14],[-1685,11]].map(([z,height])=>{
    const bridge=at(root,new T.Group(),0,height,z);
    const beam=at(bridge,parts.jib.clone());
    beam.scale.set(.86,.56,.58);
    const pipes=new T.CylinderGeometry(.55,.55,39,16);
    const pair=stock(bridge,{geometry:pipes,material:kit.trim},2);
    for(const dz of [-1.4,1.4]) pair(0,.3,dz,1,1,1,0,Math.PI/2);
    mesh(bridge,pipes,kit.yellow,0,.3,0).rotation.z=Math.PI/2;
    const hoops=stock(bridge,{geometry:new T.TorusGeometry(.6,.09,6,16),material:kit.dark},33);
    for(let x=-18;x<=18;x+=3.6) for(const dz of [-1.4,0,1.4]) hoops(x,.3,dz,1,1,1,Math.PI/2);
    const feet=stock(bridge,parts.mast,2);
    const length=height-floorAt(-z-1340);
    for(const side of [-1,1]) feet(side*15,-length,0,.6,length/42,.6);
    return bridge;
  });
  // Clear the sight line to the pilot before the following eye reaches steel.
  return p=>{
    approach.visible=p.z>-2100;
    for(const b of crossings) b.visible=p.z>b.position.z-1.5*b.position.y && p.z<b.position.z+205;
  };
}
