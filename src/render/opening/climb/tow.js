import * as T from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { at, hull, mesh } from '../well/kit.js';
import { shedding } from './shed.js';
import { looseBoot } from '../people.js';
import { teague } from '../cabinet/teague.js';

// Baked stencil bars on the back of Alder's drawer, 019.
function numberPlate(parent,kit) {
  const plate=at(parent,new T.Group());
  mesh(plate,new T.BoxGeometry(2.9,1.32,.09),kit.dark);
  const bars=[];
  ['abcdef','bc','abcdfg'].forEach((digits,i)=>{
    for(const k of digits) {
      const x='abcdefg'.indexOf(k);
      const across=x===0 || x===3 || x===6;
      const bar=new T.BoxGeometry(across?.51:.11,across?.11:.45,.04);
      bars.push(bar.translate(.81*(i-1)+[0,.25,.25,0,-.25,-.25,0][x],
        [.49,.25,-.25,-.49,-.25,.25,0][x],.06));
    }
  });
  mesh(plate,mergeGeometries(bars),kit.white);
  plate.position.set(0,.23,3.08);
  plate.rotation.x=-.23;
  return plate;
}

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
  const [boot,tug,drawer]=await Promise.all([
    looseBoot(),
    teague(kit.carriers.crossing.material),hull('places/place_mining_drone',6.2,1),
  ]);
  // Fixed shot distance. Keep the selected casting in the rehearsal draw.
  const bus=at(scene,tug.root.levels[1].object);
  const alder=at(scene,new T.Group());
  const badge=numberPlate(alder,kit);
  const tag=numberPlate(scene,kit);
  mesh(tag,new T.TorusGeometry(.21,.065,8,24),kit.amber,-1.63,0,0);
  const cast=cable(scene,kit.yellow,.105);
  const tip=mesh(scene,new T.TorusGeometry(.29,.085,8,24,5),kit.white);
  const socket=new T.Vector3();
  const casing=at(alder,new T.Group());
  casing.add(drawer);
  casing.rotation.y=1.57;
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
  const pendant=at(casing,new T.Group(),1,.7,0);
  for(const point of tail.points) point.sub(pendant.position);
  mesh(pendant,new T.TubeGeometry(tail,16,.045,6),wire);
  const bulb=mesh(pendant,new T.SphereGeometry(.23,32,20),kit.amber,-2.4,-1.1,2.7);
  mesh(bulb,new T.TorusGeometry(.226,.032,8,36),kit.trim);
  const flare=at(pendant,new T.Sprite(new T.SpriteMaterial({map:kit.map,color:0xffaf52,
    blending:T.AdditiveBlending,transparent:true,depthWrite:false})));
  flare.position.copy(bulb.position);
  at(scene,boot);
  boot.scale.setScalar(2.4);
  const core=mesh(scene,new T.SphereGeometry(.38,36,24),wire);
  const turns=[];
  for(let i=-2;i<=2;i++) turns.push(new T.TorusGeometry(.39,.035,8,36).translate(0,0,i*.115));
  mesh(core,mergeGeometries(turns),kit.amber);
  const shed=shedding(scene);
  const grip=new T.Vector3(), tooth=new T.Vector3();
  const drum=mesh(bus,new T.CylinderGeometry(1,1,4,12),wire,0,1,-7.7);
  drum.rotation.z=Math.PI/2;
  const winch=cable(scene,wire,.102), leash=cable(scene,kit.trim,.063);
  const eye=new T.Vector3(), hook=new T.Vector3(), lamp=new T.Vector3();
  const draw=(site,now,spots)=>{
    const s=site.climb.tow;
    scene.visible=!!s;
    if(!s) return;
    const p=site.pilot.pos,age=(s.end??now)-s.start;
    shed(s,p,now);
    bus.position.copy(s.bus.pos);
    const jerk=now-(s.caught??now);
    const load=Math.sin(10*jerk)*Math.exp(-jerk*3);
    bus.rotation.x=.23*load;
    bus.rotation.y=Math.PI+.36*Math.sin(age*.7)+.18*load;
    drum.rotation.x=jerk*5+load;
    wire.emissiveIntensity=.45+Math.abs(load);
    bus.rotation.z=.014*s.bus.vel.x;
    alder.position.copy(s.alder.pos);
    alder.position.y=2.4+2*T.MathUtils.smoothstep(s.height,4100,4500);
    const free=s.parted ? (s.end??now)-s.parted : 0;
    const far=T.MathUtils.smoothstep(free,.16,.72);
    alder.rotation.set(.12+free*.28,.14*Math.sin(age)+free*.6,.18*Math.sin(age)+free*.4);
    badge.visible=bulb.visible=flare.visible=free<.51;
    flare.scale.setScalar(2+5*Math.exp(-((free-.12)**2)/.004));
    alder.scale.setScalar(1+.18*T.MathUtils.smoothstep(s.height,4000,4500));
    bus.visible=free<.29;
    tag.visible=tip.visible=false;
    cast(p,p,0,0);
    if(s.stand) {
      const dt=now-s.stand.reach;
      const travel=s.stand.travel;
      tag.visible=travel>0 && !s.stand.arrival;
      if(tag.visible) {
        const offset=travel-1.85;
        const angle=.44*offset;
        const distance=15+5*offset*offset;
        tag.rotation.set(-1.05,.35*Math.sin(2*travel),.42*offset);
        socket.set(p.x+distance*Math.cos(angle),p.y,p.z+distance*Math.sin(angle));
        tag.position.set(1.63,0,0).applyQuaternion(tag.quaternion).add(socket);
        tip.visible=dt>=0 && dt<1.16;
        if(tip.visible) {
          const f=T.MathUtils.smoothstep(dt,0,.34)*(1-T.MathUtils.smoothstep(dt,.66,1.16));
          tip.position.lerpVectors(p,socket,14*f/distance);
          tip.rotation.set(-1.2,0,dt*3);
          cast(p,tip.position,.66*(1-f));
        }
      }
      const h=s.stand;
      alder.visible=h.travel<8;
      if(!h.release) {
        alder.position.copy(s.alder.pos);
        alder.position.z-=(now-h.start)*60;
        alder.position.y=4.4;
      }
      bus.visible=!!h.retry && !h.cast;
      if(bus.visible) bus.position.set(h.x-8,0,p.z+26-(now-h.retry)*7);
      if(h.portX!=null) {
        bus.visible=!h.ignition;
        bus.rotation.set(0,Math.PI,0);
        bus.position.set(h.docked?h.portX:p.x,0,(h.docked?h.portZ:p.z)+11+(h.back??8));
      }
      if(h.release && alder.visible) alder.position.set(h.x,0,h.z+Math.max(0,189-90*h.travel)-Math.max(0,h.travel-4.1)*2);
    }
    pendant.rotation.x=.18*Math.sin(age*3.1)+.32*Math.sin(5*Math.max(0,(s.end??now)-(s.parted??now)));
    const pull=T.MathUtils.smoothstep(now-(s.boot??now),0,.67);
    const send=T.MathUtils.smoothstep(now-(s.thrown??now),0,.62);
    boot.visible=!!s.boot && !s.parted;
    grip.set(p.x-5,3.6,p.z+3);
    tooth.set(-5.1,1.75,6.7).applyQuaternion(bus.quaternion).add(bus.position);
    boot.position.lerpVectors(alder.position,grip,pull).lerp(tooth,send);
    boot.position.y+=4*Math.sin(Math.PI*pull)+8*Math.sin(Math.PI*send);
    boot.rotation.set(1+6*pull+8*send,age*(1-send)+bus.rotation.y,.6);
    core.visible=s.height>=2950 && s.height<3400 && (!s.core || now-s.core<.45);
    core.position.copy(alder.position);
    core.position.y+=1.25;
    core.position.z-=4;
    core.rotation.set(now*1.5,.72,now);
    core.position.lerp(p,T.MathUtils.smoothstep(now-(s.core??now),0,.45));
    eye.set(0,1,-8.6).applyQuaternion(bus.quaternion).add(bus.position);
    hook.copy(p);
    hook.y=.68;
    hook.z+=1.1;
    const strike=now-(s.ring??-10);
    const ring=2*Math.exp(-strike*5)*Math.sin(48*strike);
    const seated=now-s.stand?.docked;
    if(seated>=0) {
      hook.set(p.x-6,2.4,p.z+2);
      eye.set(bus.position.x,1.6,bus.position.z-8);
      const reel=T.MathUtils.smoothstep(seated,1.45,2.22);
      winch(eye,hook,.16+Math.sin(reel*Math.PI)*1.7,1-reel);
    } else winch(eye,hook,ring+6*(1-T.MathUtils.smoothstep(age,2.9,3.85))+.14,s.parted ? 0 : T.MathUtils.smoothstep(age,1.1,3.5));
    leash(hook,alder.position,.55,s.parted ? 0 : 1);
    tug.point(-.35,.21,age>3.6 && age<3.85);
    lamp.set(-3,5.87,2.51).applyQuaternion(bus.quaternion).add(bus.position);
    spots[0].position.copy(lamp);
    spots[0].target.position.copy(p);
    spots[0].intensity=age<3.85?12500:0;
    spots[1].position.copy(alder.position);
    spots[1].position.y+=3;
    spots[1].target.position.copy(p);
    spots[1].intensity=free>0 ? 12000*(1-far) : 0;
  };
  return Object.assign(draw,{dispose:tug.dispose});
}
