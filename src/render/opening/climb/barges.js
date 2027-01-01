import { spill } from './spill.js';
import { drives } from './drives.js';
import * as T from 'three';
import { at } from '../well/kit.js';
import { moving } from '../well/moving.js';

export async function bargeView(root,kit,parts) {
  const lane = at(root,new T.Group());
  const plume=drives(lane,kit);
  const halves = [parts.bow,parts.stern];
  const cloud=spill(lane,kit,halves);
  const batches = halves.map(h => moving(lane,h,5));
  const stone = new T.IcosahedronGeometry(1,1);
  const v = stone.attributes.position;
  for (let i=0; i<v.count; i++) {
    const x=v.getX(i), y=v.getY(i), z=v.getZ(i);
    const r=1+.21*Math.cos(x*13+z*4+y*7);
    v.setXYZ(i,x*r,y*r*.77,z*r*1.28);
  }
  stone.computeVertexNormals();
  const ore = moving(lane,new T.Mesh(stone,kit.rock),160);
  const pose = new T.Object3D();
  return (c,p,now,camera,spots) => {
    lane.visible=c.distance>130 && c.distance<1510;
    if (!lane.visible) return;
    plume.begin();
    cloud.begin();
    pose.scale.setScalar(1);
    for (const b of c.barges) {
      if (b.z>p.z+115 || b.z<p.z-730) continue;
      const t=b.at===null ? 0 : Math.min(7,now-c.start-b.at);
      cloud.dust(b,t,camera,spots);
      batches.forEach((batch,i) => {
        const sign=i?1:-1;
        pose.position.set(b.x+sign*t*2,-t*t*.43,b.z+sign*t*6);
        pose.rotation.set(sign*t*.18,t*.12*Math.sign(b.x),sign*t*.11);
        pose.updateMatrix();
        if(i && t<1) for(const x of [-4,4]) plume.put(pose.matrix,camera,x,.3,42,6,(1-t)*.7);
        cloud.rim(i,pose.matrix,t);
        batch.put(pose.matrix);
      });
    }
    for (const b of c.w.pieces) {
      if (b.make!=='oreHold' || b.z>p.z+90) continue;
      pose.position.set(b.x,b.y,b.z);
      pose.rotation.set(b.ax,b.ay,b.az);
      pose.scale.setScalar(b.size);
      pose.updateMatrix();
      ore.put(pose.matrix);
    }
    for (const batch of batches) batch.publish();
    plume.finish();
    cloud.finish();
    ore.publish();
  };
}
