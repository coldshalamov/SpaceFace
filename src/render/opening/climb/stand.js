import * as T from 'three';
import { at,mesh } from '../well/kit.js';

export function tally(wheel,kit) {
  const box=(mat,x,y,z,width,height,depth)=>
    mesh(wheel,new T.BoxGeometry(width,height,depth),mat,x,y,z);
  const pane=kit.amber.clone();
  pane.color.setHex(0xffcb78);
  box(kit.iron,0,-42,6,17,9,3);
  box(kit.dark,0,-44,8,16,3.2,1);
  box(pane,0,-39.8,7.7,7,3,.4);
  box(kit.trim,0,-37.9,8.2,9,.45,2);
  mesh(wheel,new T.SphereGeometry(.55,12,8),kit.dark,.65,-39.4,8.3);
  box(kit.dark,.65,-40.7,8.3,1.45,1.7,.65);
  const blind=box(kit.yellow,0,-38,9,7.5,1,.32);
  const socket=new T.CylinderGeometry(1.19,1.24,.65,16).rotateX(Math.PI/2);
  const back=at(wheel,new T.InstancedMesh(socket,kit.trim,5));
  const lens=new T.SphereGeometry(.93,16,8).scale(1,1,.5);
  const glass=at(wheel,new T.InstancedMesh(lens,kit.white,5));
  const sparks=at(wheel,new T.InstancedMesh(new T.IcosahedronGeometry(.29,1),
    new T.MeshBasicMaterial({color:new T.Color(.09,1.45,5)}),12));
  sparks.frustumCulled=false;
  const pose=new T.Matrix4(),color=new T.Color();
  for(let i=0;i<5;i++) {
    back.setMatrixAt(i,pose.makeTranslation((i-2)*3,-44,8.7));
    glass.setMatrixAt(i,pose.makeTranslation((i-2)*3,-44,9.1));
    glass.setColorAt(i,color);
  }
  return (s,now)=>{
    const age=now-(s.arrival??now);
    const drop=T.MathUtils.smoothstep(now-(s.blind??now),0,.41);
    blind.scale.y=.26+3*drop;
    blind.position.y=-38.14-1.5*drop;
    const n=s.load===2 ? Math.min(s.count.lamps,1+Math.floor(age*1.2)) : s.count.lamps;
    for(let i=0;i<5;i++) {
      color.setHex(i<n ? 0xffbf58 : 0x181e22);
      if(i<n) color.multiplyScalar(3);
      glass.setColorAt(i,color);
    }
    glass.instanceColor.needsUpdate=true;
    sparks.visible=!!s.arrival && !s.blind;
    for(let i=0;i<12;i++) {
      const a=i*Math.PI/6;
      const fan=T.MathUtils.smoothstep(age,2,3.35)*(1-T.MathUtils.smoothstep(age,4,5.3));
      const r=4+fan*34;
      const land=T.MathUtils.smoothstep(age,7+i*.07,9+i*.03);
      const appeal=T.MathUtils.smoothstep(age,11.5,13+i*.05);
      const x=Math.cos(a),y=Math.sin(a);
      sparks.setMatrixAt(i,pose.makeTranslation(
        x*T.MathUtils.lerp(r,.68,land),y*T.MathUtils.lerp(r,.68,land)-44*land+4*appeal,
        2+7.7*land+.4*Math.sin(i+now*4)));
    }
    sparks.instanceMatrix.needsUpdate=true;
  };
}
