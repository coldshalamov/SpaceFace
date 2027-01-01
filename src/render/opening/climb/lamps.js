import * as T from 'three';
import { at } from '../well/kit.js';

export function freedFleet(root,kit,cans) {
  const crowd = at(root,new T.Group());
  const batch = (g,m,n) => {
    const b = at(crowd,new T.InstancedMesh(g,m,n));
    b.frustumCulled=false;
    return b;
  };
  // The closest ranks carry the actual Cabinet hulls. Past them the
  // lights alone resolve, rising in loose groups from below the rim.
  const hulls = cans.map(b => batch(b.geometry,b.material,54));
  const lamps = batch(new T.SphereGeometry(.55,6,4),kit.white,400);
  const glow = batch(new T.PlaneGeometry(6,6),new T.MeshBasicMaterial({
    map:kit.map,color:0xffbb62,transparent:true,depthWrite:false,blending:T.AdditiveBlending,
  }),400);
  const pose = new T.Object3D();
  return (c,p,now,camera) => {
    crowd.visible=!!c.lamps;
    if (!crowd.visible) return;
    for (let i=0; i<c.lamps; i++) {
      const t=now-c.quiet-2-i/30;
      const d=75+Math.sqrt(i)*18+17*Math.sin(i*73);
      const x=(i*.618034%1-.5)*d*1.24+12*Math.sin(i*.21+t*.15);
      const y=d*(.04+.32*(i*.75488%1)) - 72*Math.exp(-.6*t);
      pose.position.set(x,y,p.z+d);
      pose.rotation.set(0,Math.PI/2+.17*Math.sin(i+t),.13*Math.sin(i*3+t));
      pose.updateMatrix();
      if (i<54) for (const b of hulls) b.setMatrixAt(i,pose.matrix);
      pose.position.y+=1.2;
      pose.position.z-=2;
      pose.quaternion.copy(camera.quaternion);
      pose.updateMatrix();
      lamps.setMatrixAt(i,pose.matrix);
      glow.setMatrixAt(i,pose.matrix);
    }
    for (const b of [...hulls,lamps,glow]) {
      b.count=Math.min(b.instanceMatrix.count,c.lamps);
      b.instanceMatrix.needsUpdate=true;
    }
  };
}
