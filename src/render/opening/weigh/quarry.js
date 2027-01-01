import * as T from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { at } from '../well/kit.js';
import { stock, lights } from './stock.js';

export const floor = -2.2;

export function join(parts) {
  const pieces=parts.map(m=>{
    m.updateMatrix();
    return m.geometry.clone().applyMatrix4(m.matrix);
  });
  const g=mergeGeometries(pieces);
  for (const piece of pieces) piece.dispose();
  return g;
}

// Both shifts occupy the same excavation. Cut the broken collar only after the fall.
export function quarry(root,kit,s,broken) {
  const ground=new T.Shape();
  ground.moveTo(-76,-62);
  ground.lineTo(-76,55);
  ground.lineTo(-15,55);
  ground.lineTo(-15,97);
  ground.lineTo(15,97);
  ground.lineTo(15,55);
  ground.lineTo(76,55);
  ground.lineTo(76,-62);
  ground.closePath();
  if(broken){
    const hole=new T.Path();
    for(let j=0;j<36;j++){
      const u=j*Math.PI/18,r=6.2+Math.sin(j*21)*.79;
      const x=6+Math.cos(u)*r,y=-49+Math.sin(u)*r;
      if(!j)hole.moveTo(x,y);
      else hole.lineTo(x,y);
    }
    hole.closePath();
    ground.holes.push(hole);
  }
  const deck=at(root,new T.Mesh(new T.ShapeGeometry(ground),kit.deck),0,floor-.025,-70);
  deck.rotation.x=-Math.PI/2;
  const steel=stock(root,kit.iron), lamps=[];
  for(let z=-19;z>=-125;z-=17){
    steel.box(0,0,15,z,153,1.5,.78);
    steel.box(0,0,14.21,z,153,.18,1.42);
    for(const x of [-70,-42,-14,14,42,70]){
      steel.box(0,x,13.77,z,4.32,.63,1.45);
      lamps.push([x,13.4,z,3.85,.19,1.08]);
    }
  }
  steel.finish();
  lights(root,0xffb759,lamps);
  const wall=at(root,new T.InstancedMesh(s.lumps[7].geometry,s.lumps[7].material,44));
  const pose=new T.Object3D();
  wall.count=0;
  for(const side of [-1,1]){
    for(let i=0;i<11;i++){
      pose.position.set(side*78,7,-15-i*11);
      pose.rotation.set(0,side*Math.PI/2,.12*Math.sin(i));
      pose.scale.set(3.7,7,3);
      pose.updateMatrix();
      wall.setMatrixAt(wall.count++,pose.matrix);
    }
    for(let i=0;i<5;i++){
      pose.position.set(side*(23+i*13),7,-131);
      pose.rotation.set(0,Math.PI,.09*Math.cos(i));
      pose.updateMatrix();
      wall.setMatrixAt(wall.count++,pose.matrix);
    }
  }
  const roof=at(root,new T.Mesh(new T.PlaneGeometry(158,140),kit.rock),0,16.3,-70);
  roof.rotation.x=Math.PI/2;
  return deck;
}
