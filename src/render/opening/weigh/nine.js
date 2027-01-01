import * as T from 'three';
import { dust } from './fall.js';
import { shafts } from './shafts.js';
import { quarry, floor, join } from './quarry.js';
import { lampShapes } from '../vugLamps.js';
import { punches } from './type.js';
import { stallParts } from '../stallParts.js';
import { stalls, STALL, TUB } from '../../../features/tare/face.js';
import { at } from '../well/kit.js';


const cuts = [6,2,5,1];

// Keep the local cut in separate pieces. The other shifts can share a
// single casting per material while their machines work independently.
function copies(root, parts, places) {
  const batch = at(root,new T.InstancedMesh(join(parts),parts[0].material,places.length));
  const pose = new T.Matrix4().makeRotationY(Math.PI);
  batch.frustumCulled = false;
  return z => {
    batch.count = 0;
    for (const s of places) {
      if (z > -s.y+1 || z < -s.y-86) continue;
      batch.setMatrixAt(batch.count++,pose.setPosition(s.x,floor,6.5-s.y));
    }
    batch.instanceMatrix.needsUpdate = true;
  };
}

export async function nine(room, kit, site) {
  const [s, shapes] = await Promise.all([stallParts(kit),lampShapes()]);
  const root = at(room,new T.Group());
  const face = at(root,new T.Group(),0,floor,-STALL.seam);
  face.rotation.y = Math.PI;
  s.post.position.set(6,0,12);
  s.tub.position.set(-TUB.x,0,TUB.y-STALL.seam);
  s.rail.position.set(-4.5,0,3);
  s.bits.forEach(bit => bit.position.add(s.rail.position));
  s.carpet.position.set(-5,floor+.03,-57);
  const others = stalls.filter(a => a.who !== 612 && a.who !== 588);
  const rock = copies(root,s.lumps,others);
  const iron = copies(root,[s.post,s.rail,s.tub,s.chalk,...s.bits],others);
  s.post.add(s.flap);
  s.tub.add(s.needle);
  face.add(...s.lumps,s.post,s.tub,s.chalk,s.rail,...s.bits);
  root.add(s.carpet,s.patrol);
  const deck=quarry(root,kit,s,false);
  const find = at(root,new T.Group(),1.5,-.41,-17.96);
  const glass = new T.MeshStandardMaterial({ color:0x353630, roughness:.17 });
  at(find,new T.Mesh(shapes[0][0].stone,kit.rock));
  at(find,new T.Mesh(shapes[0][0].glass,glass));
  const cold = at(find,new T.PointLight(0x197bff,0,8),0,1.34,-.5);
  const back=at(root,new T.PointLight(0xffce88,235,14));
  const tag=at(root,new T.Group());
  at(tag,new T.Mesh(new T.BoxGeometry(1.62,.67,.13),kit.dark||kit.iron));
  const serial=punches(tag,48,0xffdda0);
  serial.stamp('612',0,0,.074,1.39,.53);
  serial.finish();
  const scale = at(root,new T.Group());
  const dial = punches(scale,76,0xffdda0);
  const label = new T.Matrix4().makeRotationY(Math.PI);
  at(scale,new T.Mesh(new T.BoxGeometry(2.87,1.18,.18),kit.iron));
  const lamps = stalls.filter(a => a.who !== 588).map(a =>
    at(root,new T.PointLight(0xffc278,96,10),a.x,4,-a.y));
  const beams=shafts(root);
  for(const lamp of lamps){
    const {x,z}=lamp.position;
    beams.cast(x,6.35,z+2,x,floor,z,6.1);
  }
  const plume=dust(root);
  const sparks=at(root,new T.InstancedMesh(new T.BoxGeometry(.026,.026,.33),
    new T.MeshBasicMaterial({color:0xffb237}),36));
  sparks.frustumCulled=false;
  const sockets=cuts.map(i=>s.lumps[i].position.clone());
  const chips = at(root,new T.InstancedMesh(new T.DodecahedronGeometry(1),kit.rock,96));
  chips.frustumCulled=false;
  const pose = new T.Object3D();
  const cables = at(root,new T.InstancedMesh(new T.CylinderGeometry(.065,.065,1,8),kit.iron,3));
  cables.frustumCulled=false;
  const up = new T.Vector3(0,1,0), dir = new T.Vector3();
  function tow(a,b) {
    if (!b || b.gone) return;
    dir.subVectors(b.pos,a.pos);
    pose.position.lerpVectors(a.pos,b.pos,.5);
    pose.scale.set(1,dir.length(),1);
    pose.quaternion.setFromUnitVectors(up,dir.normalize());
    pose.updateMatrix();
    cables.setMatrixAt(cables.count++,pose.matrix);
  }
  function step(now) {
    const f = site.face, p = site.pilot;
    root.visible = !!f || (!!site.ride && p.pos.z>-160);
    if (!root.visible) return;
    deck(p.pos,now);
    rock(p.pos.z);
    iron(p.pos.z);
    s.patrol.visible=!!f?.patrol;
    find.visible=!!f?.lamp;
    scale.visible=!!f?.held;
    tag.visible=!!f;
    back.intensity=f?235:0;
    if (!f) return;
    back.position.set(p.pos.x+1.7,4.35,p.pos.z-3.6);
    tag.rotation.y=-p.rot-Math.PI/2;
    tag.position.set(p.pos.x-2.54*Math.cos(p.rot),p.pos.y+.52,p.pos.z-2.54*Math.sin(p.rot));
    glass.emissive.setHex(f.lamp?.on ? 0x148bff : 0);
    glass.emissiveIntensity=3;
    cold.intensity=f.lamp?.on ? 52 : 0;
    if (f.held) {
      scale.position.copy(p.pos);
      scale.position.y+=1.48;
      scale.position.z-=1.2;
      const weight=f.held===f.last ? f.net : f.held.mass;
      dial.reset();
      dial.stamp(weight.toFixed(1),0,0,.106,2.38,.93,label);
      dial.finish();
    }
    s.setReadings(f.present || f.freed>0,f.dial);
    const g=f.patrol;
    if (g) {
      s.patrol.position.copy(g.pos);
      s.patrol.position.y=4.8;
      s.patrol.rotation.y=-Math.atan2(g.vel.z,g.vel.x);
      s.clawL.rotation.x= g.load ? .22 : -.55;
      s.clawR.rotation.x=-s.clawL.rotation.x;
    }
    cables.count=0;
    tow(p,f.held);
    tow(g,g?.load);
    tow(f.wick,f.wick.line);
    cables.instanceMatrix.needsUpdate=true;
    plume.clear();
    sparks.count=0;
    if(f.shaking||f.stuck){
      const x=p.pos.x, z=p.pos.z+2.94;
      for(let j=0;j<2;j++)plume(x,.35,z,(now*.8+j*.5)%1,1.34);
      for(let i=0;i<36;i++){
        const age=(now*2.3+i*.618)%1;
        pose.position.set(x+age*Math.sin(i*7)*2.5,.41+age*(i%6)-5*age*age,z-age*2);
        pose.rotation.set(age*3,i,0);
        pose.scale.setScalar(1-age);
        pose.updateMatrix();
        sparks.setMatrixAt(sparks.count++,pose.matrix);
      }
      sparks.instanceMatrix.needsUpdate=true;
    }
    if(f.shaking && f.freed<cuts.length){
      const m=s.lumps[cuts[f.freed]];
      m.position.copy(sockets[f.freed]);
      m.position.z+=.37*f.cut/4.7+.045*Math.sin(76*now);
      m.rotation.x=.06*Math.sin(now*24)*f.cut/4.7;
    }
    for (const [i,l] of f.lumps.entries()) {
      const m=s.lumps[cuts[i]];
      m.visible=!l.gone;
      if (!m.visible) continue;
      const x=l.inTub ? TUB.x+(i-1)*.64 : l.pos.x;
      const z=l.inTub ? -TUB.y : l.pos.z;
      m.position.set(-x,l.inTub ? 2.1 : 1.95+l.pos.y,-z-STALL.seam);
      const loose=T.MathUtils.smoothstep(now-(l.glitter??now-1),0,.41);
      m.position.lerp(sockets[i],1-loose);
      m.scale.setScalar(l.inTub ? .39 : 1-.31*loose);
      m.rotation.z=.18*l.vel.x;
    }
    chips.count=0;
    for (const d of [p,...f.miners]) {
      if (!(d===p ? f.shaking : d.shaking) || Math.abs(d.pos.z-p.pos.z)>38) continue;
      for (let i=0;i<(d===p ? 23 : 4);i++) {
        const t=(now*1.61+i*.379+d.id*.07)%1;
        pose.position.set(d.pos.x+Math.sin(41*i)*t*2.3,.35+t*2.1-t*t*4.6,d.pos.z+2.7-3*t);
        pose.scale.setScalar(.035+.13*(1-t));
        pose.rotation.set(t*15,i,t*9);
        pose.updateMatrix();
        chips.setMatrixAt(chips.count++,pose.matrix);
      }
    }
    chips.instanceMatrix.needsUpdate=true;
  }
  return {step,dispose() {
    s.dispose();
    glass.dispose();
    for (const tier of shapes) for (const part of tier) {
      part.stone.dispose();
      part.glass.dispose();
    }
  }};

}
