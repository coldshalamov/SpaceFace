import * as T from 'three';
import { hull, at } from '../well/kit.js';
import { moving } from '../well/moving.js';

// The production ore hull already carries its own armour, hold and drive.
async function splitHull() {
  const ship = await hull('wholeships/ore_barge_production_v1_lod2',84,2);
  ship.updateMatrixWorld(true);
  const halves = [new T.Group(),new T.Group()];
  ship.traverse(m => {
    if (!m.isMesh) return;
    const g = m.geometry.clone().applyMatrix4(m.matrixWorld).rotateY(Math.PI/2);
    const positions = g.attributes.position;
    const sides = [[],[]];
    const index = i => g.index ? g.index.getX(i) : i;
    for (let i=0; i<(g.index?.count ?? positions.count); i+=3) {
      const a=index(i), b=index(i+1), d=index(i+2);
      const z=positions.getZ(a)+positions.getZ(b)+positions.getZ(d);
      sides[Number(z>0)].push(a,b,d);
    }
    sides.forEach((indices,i) => {
      if (indices.length) halves[i].add(new T.Mesh(g.clone().setIndex(indices),m.material));
    });
    g.dispose();
  });
  return halves;
}

export async function bargeView(root,kit,parts) {
  const lane = at(root,new T.Group());
  const halves = parts ? [parts.bow,parts.stern] : await splitHull();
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
  return (c,p,now) => {
    lane.visible=c.distance>130 && c.distance<1510;
    if (!lane.visible) return;
    pose.scale.setScalar(1);
    for (const b of c.barges) {
      if (b.z>p.z+115 || b.z<p.z-730) continue;
      const t=b.at===null ? 0 : Math.min(7,now-c.start-b.at);
      batches.forEach((batch,i) => {
        const sign=i?1:-1;
        pose.position.set(b.x+sign*t*2,-t*t*.43,b.z+sign*t*6);
        pose.rotation.set(sign*t*.18,t*.12*Math.sign(b.x),sign*t*.11);
        pose.updateMatrix();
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
    ore.publish();
  };
}
