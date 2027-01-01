import { customs, drives } from './drives.js';
import * as T from 'three';
import { at, mesh } from '../well/kit.js';
import { moving } from '../well/moving.js';

export function craneView(root,kit,parts) {
  const crane = at(root,new T.Group(),-32,-24,-1850);
  const mast = at(crane,parts.mast);
  const boom = at(mast,parts.boom,0,42,0);
  const jib = at(root,parts.jib);
  const cable = new T.CylinderGeometry(.105,.105,1,6);
  const hangers = [-12,12].map(x => mesh(boom,cable,kit.dark,32+x,-9,0));
  for (const wire of hangers) wire.scale.y=18;
  const line = mesh(root,cable,new T.MeshBasicMaterial({ color:0x55cbff }));
  const y = new T.Vector3(0,1,0), axis = new T.Vector3();
  const template = new T.Group();
  kit.hull(template,'cutter');
  customs(template);
  const plume=drives(root,kit), axisDrive=new T.Matrix4().makeRotationY(-Math.PI/2), drive=new T.Matrix4();
  const ships = moving(root,template,6);
  const capsule=new T.Group();
  mesh(capsule,new T.CapsuleGeometry(.51,.63,3,8),kit.iron);
  mesh(capsule,new T.SphereGeometry(.116,6,4),kit.amber,0,.82,0);
  const pods=moving(root,capsule,6);
  const scrap = moving(root,new T.Mesh(kit.carriers.rack.geometry,kit.carriers.rack.material),160);
  const pose = new T.Object3D();
  return (c,p,now,camera) => {
    plume.begin();
    const j=c.jib, age=now-c.start;
    crane.visible = p.z > -1935 && p.z < -1400;
    const fall=c.foot.at===null ? 0 : T.MathUtils.smoothstep(age-c.foot.at,0,3);
    mast.rotation.z=-1.48*fall;
    boom.rotation.z=1.35*fall+Math.sin(fall*Math.PI)*.36;
    for (const wire of hangers) wire.visible=c.bridle.at===null;
    jib.position.set(j.x,0,j.z);
    jib.rotation.y=j.angle;
    jib.visible=j.z < p.z+90;
    line.visible=!!j.taken && !j.released;
    if (line.visible) {
      axis.subVectors(jib.position,p);
      line.scale.y=axis.length();
      line.position.lerpVectors(jib.position,p,.5);
      line.quaternion.setFromUnitVectors(y,axis.normalize());
    }
    for (const b of c.cutters) {
      const t=b.at===null ? 0 : age-b.at;
      if (t>6 || b.z>p.z+90) continue;
      pose.position.set(b.x+b.side*t*9,t*9,b.z-t*11);
      pose.rotation.set(0,-Math.atan2(b.vz,b.vx),-.016*b.vx);
      pose.updateMatrix();
      if(b.at===null) {
        drive.multiplyMatrices(pose.matrix,axisDrive);
        for(const x of [-.48,.48]) plume.put(drive,camera,x,.04,5,1.6,.82+.18*Math.sin(now*34+b.i));
      }
      (b.at===null ? ships : pods).put(pose.matrix);
    }
    for (const b of c.w.pieces) {
      if (b.make==='oreHold') continue;
      pose.position.set(b.x,b.y,b.z);
      pose.rotation.set(b.ax,b.ay,b.az);
      pose.updateMatrix();
      scrap.put(pose.matrix);
    }
    plume.finish();
    ships.publish();
    pods.publish();
    scrap.publish();
  };
}
