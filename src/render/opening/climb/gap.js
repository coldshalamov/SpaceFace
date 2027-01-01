import { seamRock } from '../seamRock.js';
import * as T from 'three';
import { at, mesh } from '../well/kit.js';

export async function gap(root,kit) {
  const g=at(root,new T.Group());
  const ore=await seamRock();
  g.add(ore.group);
  const wire=mesh(g,new T.CylinderGeometry(.057,.057,1,6),kit.yellow);
  const draw=(s,p)=>{
    g.visible=!!s && !s.arrival;
    if(!g.visible) return;
    g.position.set(s.x+14,0,s.z+345);
    ore.split(T.MathUtils.smoothstep(s.travel,0,1.15));
    wire.visible=!!s.cast && !s.release;
    wire.position.subVectors(p,g.position);
    wire.scale.y=wire.position.length();
    wire.position.multiplyScalar(.5);
    wire.rotation.z=Math.PI/2;
    wire.rotation.y=Math.atan2(-wire.position.z,wire.position.x);
    wire.rotation.order='YXZ';
  };
  return Object.assign(draw,{fragment:ore.pieces[1],dispose:ore.dispose});
}
