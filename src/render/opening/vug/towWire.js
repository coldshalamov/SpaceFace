import * as T from 'three';
import { trainWireMaterial } from '../trainWire.js';

export function towWire(root) {
  const mesh=new T.InstancedMesh(new T.CylinderGeometry(1,1,1,9,1,true),trainWireMaterial(),12);
  const pose=new T.Object3D(), up=new T.Vector3(0,1,0);
  const a=new T.Vector3(), b=new T.Vector3(), axis=new T.Vector3();
  const steel=new T.Color(0xa8a298);
  mesh.frustumCulled=false;
  for(let i=0;i<12;i++) mesh.setColorAt(i,steel);
  root.add(mesh);
  return (from,to,pull,now)=>{
    mesh.visible=!!to;
    if(!to) return;
    a.copy(from);
    const height=to.y || 1.25;
    const slack=Math.min(.84,Math.max(0,9-Math.hypot(to.x-from.x,to.z-from.z))*.16);
    for(let i=1;i<=12;i++){
      const u=i/12;
      b.set(to.x,height,to.z).lerp(from,1-u);
      b.y+=Math.sin(Math.PI*u)*(.046*Math.sin(53*now-10*u)-slack*(1-pull));
      pose.position.lerpVectors(a,b,.5);
      axis.subVectors(b,a);
      pose.scale.set(.041,axis.length()+.012,.041);
      pose.quaternion.setFromUnitVectors(up,axis.normalize());
      pose.updateMatrix();
      mesh.setMatrixAt(i-1,pose.matrix);
      a.copy(b);
    }
    mesh.instanceMatrix.needsUpdate=true;
  };
}
