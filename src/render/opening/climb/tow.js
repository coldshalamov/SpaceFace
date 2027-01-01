import * as T from 'three';
import { at, hull, mesh } from '../well/kit.js';
import { teague } from '../cabinet/teague.js';

// One reeved cable. The bow straightens as the winch takes up slack.
function cable(parent,material,radius) {
  const count=24, up=new T.Vector3(0,1,0);
  const links=at(parent,new T.InstancedMesh(new T.CylinderGeometry(radius,radius,1,7,1,true),material,count));
  links.frustumCulled=false;
  const pose=new T.Object3D(), a=new T.Vector3(), b=a.clone(), axis=a.clone();
  return (start,finish,sag,reach=1)=>{
    links.visible=reach>0;
    if(!links.visible) return;
    a.copy(start);
    for(let i=1;i<=count;i++) {
      const f=i/count;
      b.lerpVectors(start,finish,reach*f);
      b.y-=4*sag*f*(1-f);
      pose.position.lerpVectors(a,b,.5);
      axis.subVectors(b,a);
      pose.scale.y=axis.length()+.018;
      pose.quaternion.setFromUnitVectors(up,axis.normalize());
      pose.updateMatrix();
      links.setMatrixAt(i-1,pose.matrix);
      a.copy(b);
    }
    links.instanceMatrix.needsUpdate=true;
  };
}

export async function towView(root,kit) {
  const scene=at(root,new T.Group());
  scene.visible=false;
  const [tug,drawer]=await Promise.all([
    teague(kit.carriers.crossing.material),hull('places/place_mining_drone',6.2,1),
  ]);
  // Fixed shot distance. Keep the selected casting in the rehearsal draw.
  const bus=at(scene,tug.root.levels[1].object);
  const alder=at(scene,new T.Group());
  alder.add(drawer);
  drawer.traverse(m=>{
    if(!m.isMesh) return;
    m.material=m.material.clone();
    m.material.emissiveIntensity=0;
    if(m.name.includes('Hull')) m.material.color.setHex(0x776551);
    if(m.name.includes('MOTION')) m.visible=false;
  });
  const wire=kit.yellow.clone();
  wire.emissive.setHex(0x693007);
  const tail=new T.CatmullRomCurve3([[1,.7,0],[.5,.9,1.6],[-.8,.5,2.4],[-1.4,-.4,2.7]].map(v=>new T.Vector3(...v)));
  mesh(alder,new T.TubeGeometry(tail,16,.045,6),wire);
  mesh(alder,new T.SphereGeometry(.15,8,5),kit.amber,-1.4,-.4,2.7);
  const winch=cable(scene,wire,.102), leash=cable(scene,kit.trim,.063);
  const eye=new T.Vector3(), hook=new T.Vector3(), lamp=new T.Vector3();
  const draw=(site,now,spots)=>{
    const s=site.climb.tow;
    scene.visible=!!s;
    if(!s) return;
    const p=site.pilot.pos,age=now-s.start;
    bus.position.copy(s.bus.pos);
    bus.rotation.y=Math.PI+.16*Math.sin(age*.7);
    bus.rotation.z=.014*s.bus.vel.x;
    alder.position.copy(s.alder.pos);
    alder.position.y=2.4;
    alder.rotation.set(.23,1.57,.48+.15*Math.sin(age));
    eye.set(0,1,-6).applyQuaternion(bus.quaternion).add(bus.position);
    hook.copy(p);
    hook.y=.68;
    hook.z+=1.1;
    winch(eye,hook,6*(1-T.MathUtils.smoothstep(age,3,4.45))+.14,T.MathUtils.smoothstep(age,1.1,3.5));
    leash(hook,alder.position,.55);
    tug.point(-.35,.21,age>3.6 && age<4.25);
    lamp.set(-3,5.87,2.51).applyQuaternion(bus.quaternion).add(bus.position);
    spots[0].position.copy(lamp);
    spots[0].target.position.copy(p);
    spots[0].intensity=age<4.25?12500:0;
    spots[1].intensity=0;
  };
  return Object.assign(draw,{dispose:tug.dispose});
}
