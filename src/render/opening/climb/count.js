import * as T from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { tally } from './stand.js';
import { at,mesh } from '../well/kit.js';

export async function countView(root,kit,parts) {
  const place=at(root,new T.Group());
  const wheel=at(place,new T.Group());
  wheel.rotation.x=-1.04;
  const enamel=kit.iron.clone();
  enamel.color.setHex(0x245487);
  const shell=kit.trim.clone();
  shell.color.setHex(0xffe1b0);
  const arc=Math.PI/6;
  const rim=(r,w,m)=>mesh(wheel,new T.TorusGeometry(r,w,8,144),m);
  rim(49,1.6,shell);
  rim(45,3,enamel);
  rim(41,.65,kit.yellow);
  const windows=[];
  for(let i=0;i<144;i++) {
    if(i%12===0) continue;
    const a=i*arc/12;
    for(const r of [44,46]) windows.push(new T.BoxGeometry(.7,.4,.12)
      .translate(0,r,2.93).rotateZ(a));
  }
  mesh(wheel,mergeGeometries(windows),kit.amber);
  const plate=new T.TorusGeometry(39,2.7,10,22,arc-.014).rotateZ(-arc/2);
  const sectors=at(wheel,new T.InstancedMesh(plate,shell,12));
  const shut=at(wheel,new T.InstancedMesh(new T.TorusGeometry(39,.98,8,24,arc)
    .rotateZ(-arc/2),kit.white,12));
  sectors.frustumCulled=shut.frustumCulled=false;
  const pose=new T.Object3D();
  const stand=await tally(wheel,kit);
  const barge=at(place,new T.Group());
  for(const part of [parts.bow,parts.stern]) at(barge,part.clone());
  barge.scale.setScalar(.72);
  return Object.assign((s,now)=>{
    place.visible=!!s && !(now-s.blind>3.5);
    if(!s) return;
    stand(s,now);
    place.position.set(s.x,0,s.z);
    barge.visible=s.load===180 && s.count.closed<12;
    const flash=s.travel>=2 && s.travel<2.1;
    barge.rotation.z=.1*Math.sin(now);
    shut.count=0;
    for(let i=0;i<12;i++) {
      const a=Math.PI/2-i*arc;
      const closed=i<s.count.closed || (s.travel>=2.1 && s.travel<2.1+.042*i);
      const gap=closed ? 0 : 5;
      pose.position.set(gap*Math.cos(a),gap*Math.sin(a),closed?1:3);
      pose.rotation.z=a;
      pose.updateMatrix();
      sectors.setMatrixAt(i,pose.matrix);
      if(closed) {
        pose.position.z=flash?5:3.6;
        pose.updateMatrix();
        shut.setMatrixAt(shut.count++,pose.matrix);
      }
    }
    sectors.instanceMatrix.needsUpdate=shut.instanceMatrix.needsUpdate=true;
  },{wheel});
}
