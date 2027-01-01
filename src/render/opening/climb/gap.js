import * as T from 'three';
import { at, mesh } from '../well/kit.js';

export function gap(root,kit) {
  const g=at(root,new T.Group());
  const shape=new T.IcosahedronGeometry(8,5);
  const v=shape.attributes.position;
  for(let i=0;i<v.count;i++) {
    const x=v.getX(i),y=v.getY(i),z=v.getZ(i);
    const r=1+.044*Math.sin(x*2+y)*Math.sin(z*2)+.09*Math.cos(x+z*.5);
    const s=r-.19*Math.exp(-y*y);
    v.setXYZ(i,x*s,y*r,z*s);
  }
  shape.computeVertexNormals();
  mesh(g,shape,kit.rock);
  mesh(g,new T.TorusGeometry(6.76,.085,6,60),kit.amber).rotation.x=Math.PI/2;
  const wire=mesh(g,new T.CylinderGeometry(.057,.057,1,6),kit.yellow);
  return (s,p)=>{
    g.visible=!!s && !s.arrival;
    if(!g.visible) return;
    g.position.set(s.x+14,0,s.z+345);
    wire.visible=!!s.cast && !s.release;
    wire.position.subVectors(p,g.position);
    wire.scale.y=wire.position.length();
    wire.position.multiplyScalar(.5);
    wire.rotation.z=Math.PI/2;
    wire.rotation.y=Math.atan2(-wire.position.z,wire.position.x);
    wire.rotation.order='YXZ';
  };
}
