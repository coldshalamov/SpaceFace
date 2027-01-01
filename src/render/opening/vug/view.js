import * as T from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { VUG } from '../../../features/tare/vug.js';
import { at } from '../well/kit.js';
import { roomStage } from '../well/stage.js';
import { towWire } from './towWire.js';
import { box612 } from '../thing/box612.js';
import { garden } from './garden.js';
import { lampBeam } from '../lampBeam.js';
import { crystal, lampDust } from './crystal.js';
import { lastShift } from './shift.js';
import { rise } from './rise.js';
import { answer } from './answer.js';
import { windows } from './rows.js';
import { dip } from '../../../features/tare/roll.js';
import { hollow } from './rock.js';

const ease = T.MathUtils.smoothstep, pi = Math.PI;

// The pointer strikes the floor or the inside of the elliptical wall, whichever comes first.
export function strike(origin, ray, out) {
  const x = (origin.x-VUG.x)/VUG.a, z = (origin.z+VUG.y)/VUG.b;
  const u = ray.x/VUG.a, w = ray.z/VUG.b;
  const a = u*u+w*w, b = x*u+z*w;
  const wall = (Math.sqrt(Math.max(0,b*b-a*(x*x+z*z-1)))-b)/Math.max(1e-7,a);
  const floor = ray.y < 0 ? -origin.y/ray.y : Infinity;
  out.copy(origin).addScaledVector(ray,Math.min(wall,floor));
  out.y = T.MathUtils.clamp(out.y,0,19);
  return out;
}

export async function vugView(site, canvas, flight) {
  const v = site.vug, pilot = site.pilot;
  const [stage,player,pell,stall] = await Promise.all([roomStage(site.state,canvas,flight,true,false),
    box612(), box612({far:true,twin:true,side:true,numbered:false}),
    new GLTFLoader().loadAsync('./assets/opening/face/stall.glb')]);
  // Only the local 612 catches the cold wash from the room. Keep Pell's
  // materials and the other rooms' copies of the machine independent.
  const hull=player.root.getObjectByName('Hull').material;
  const wash=hull.uniforms.vugWash={value:0};
  hull.fragmentShader='uniform float vugWash;\n'+hull.fragmentShader.replace('#include <opaque_fragment>',`
    float roof=smoothstep(.12,.68,casting.y);
    float aft=1.-smoothstep(-2.2,-1.23,casting.x);
    float grazing=pow(1.-clamp(dot(normal,normalize(vViewPosition)),0.,1.),2.);
    outgoingLight+=vec3(.16,.48,.88)*vugWash*max(roof,aft)*wear.r*
      (.062+.105*rim+.37*grazing);
    #include <opaque_fragment>
  `);
  const {scene} = stage;
  scene.background.setHex(0);
  scene.environmentIntensity = .018;
  const root = at(scene,new T.Group());
  const warm = new T.PointLight(0xffdf9e,90,5.15,1.7);
  const [rock,heads] = await Promise.all([hollow(root,v),garden(root,v,warm.position)]);
  const shift=await lastShift(rock,stall.scene,warm);
  const ascend=await rise(root,rock,v,stall.scene);
  const birth=answer(stage.renderer);
  const rows=await windows(rock.cave,v,rock);
  const facets = crystal(rock.cave,warm,rock.lump.material), beam = lampBeam(root);
  const blue = new T.PointLight(0x479dff,25,5);
  const wick = new T.Mesh(new T.SphereGeometry(.19,16,10),new T.MeshBasicMaterial({color:new T.Color(.4,1.9,5)}));
  const axis = new T.Vector3(0,0,1).applyQuaternion(rock.passage.quaternion);
  wick.position.copy(rock.passage.position).addScaledVector(axis,27.8);
  root.add(player.root,pell.root,blue,warm,wick);
  const camera = new T.PerspectiveCamera(64,1,.08,110);
  const target = new T.Vector3(), ray = new T.Vector3(), hit = new T.Vector3();
  const rope = towWire(root);
  function resize() {
    stage.resize();
    camera.aspect = innerWidth/innerHeight;
    camera.updateProjectionMatrix();
  }
  const toPell = new T.Vector3();
  function aim(x,y) {
    ray.set(2*x/innerWidth-1,1-2*y/innerHeight,.5).unproject(camera).sub(camera.position).normalize();
    if (v.phase === 'pell') {
      const b = v.pell.pos;
      toPell.set(b.x,1.2,b.z).sub(camera.position);
      const depth = toPell.dot(ray);
      if (depth > 0 && toPell.lengthSq()-depth*depth < 2.56) {
        return hit.copy(camera.position).addScaledVector(ray,depth);
      }
    }
    return strike(camera.position,ray,hit);
  }
  const motes=lampDust(root,blue);
  const call=new T.Vector3();
  const rolling=new T.Vector3(36,16,40);
  function pose(now,x,y,frameTime=0) {
    const p = pilot.pos, b = v.pell.pos;
    const swing = ease(now,4.75,6.6), drift = ease(now,6,8.35);
    camera.position.copy(rock.passage.position).addScaledVector(axis,24-26*Math.min(1,now/5));
    camera.position.lerp(target.set(p.x,9.5,p.z-11.4),swing);
    target.copy(wick.position).lerp(ray.set(p.x,1,p.z+5),swing);
    const close=v.phase==='roll' ? ease(now-v.at,0,10) : v.answer ? 1-ease(now-v.answer,0,2.38) : 0;
    camera.position.lerp(ray.set(p.x,3.24,p.z-3.55),close);
    if(v.phase==='roll') target.y+=5.8*ease(now-v.at,0,1.3)*(1-close);
    target.lerp(ray.set(p.x,1.5,p.z+.82),close);
    camera.lookAt(target);
    camera.rotateZ(.16*Math.sin(now*1.25)*(1-swing));
    camera.updateMatrixWorld();
    rock.passage.visible = now < 6.6;
    rock.cave.visible = now > 4.8;
    wick.visible = now < 6;
    warm.position.copy(camera.position).addScaledVector(axis,1.3);
    warm.position.lerp(target.set(6,2.7,31),swing);
    const spot = aim(x,y);
    target.copy(spot);
    if (spot.y < .1) target.y = 2.2;
    else {
      target.lerp(camera.position, .065);
      target.y = Math.max(2.2,target.y);
    }
    warm.position.lerp(target,ease(now,7.2,8));
    warm.intensity = 14+78*swing;
    blue.position.copy(wick.position);
    blue.intensity = 28*(1-swing);
    rock.lump.visible = now>4.9 && now<8.35;
    rock.lump.position.set(3+13*drift,2.15-1.3*drift,32-drift);
    rock.lump.rotation.set(now*.45,drift*2,now*.22);
    player.root.visible = now>5.25;
    player.root.position.set(p.x,1.2+1.2*(1-swing),p.z);
    player.root.rotation.y = -pi/2 + (1-swing)*pi + ease(now,7.2,8)*Math.atan2(spot.x-p.x,spot.z-p.z);
    wash.value=ease(now,6.5,8)*(1-ease(now,45,49));
    player.update(now,0);
    const silent=v.phase==='roll'||v.phase==='out';
    warm.distance=5.15;
    if(silent){
      warm.intensity=0;
      if(v.roll && v.roll.waited===null){
        const l=v.lamps[v.roll.order[Math.max(0,v.roll.i-1)]];
        if(l) {
          const wall=l.id<210;
          call.set(l.x,l.h,-l.y);
          if(wall) call.lerp(ray.set(6,l.h,40),.09);
          else call.y+=2.1;
          warm.position.lerpVectors(rolling,call,1-Math.exp(-frameTime*19));
          rolling.copy(warm.position);
          warm.intensity=wall ? 420 : 128;
          warm.distance=wall ? 14 : 8;
        }
      }
    }
    const on=!silent && !(v.answer && now-v.answer>=2.4);
    player.light(.19,on?2.1:0);
    beam(player.lamp,spot,now,on && now>5.8);
    pell.root.visible = v.phase !== 'dark' && !v.pell.gone;
    rock.shade.visible = pell.root.visible;
    if (pell.root.visible) {
      const age = now-v.at;
      const nod = now-(v.nodded ?? -10);
      const bow = v.pulled && now-v.pulled<.55 ? .64*Math.sin((now-v.pulled)*pi/.55) : silent ? dip(v.roll,588,now) : nod<.78 ? Math.sin(nod*pi/.39)**2 : 0;
      pell.light(.075,!silent || bow>0 ? 2.1 : 0);
      const since=v.answer ? now-v.answer : 0;
      const depart=ease(since,13.6,17.8);
      const lastNod=since>=12 && since<12.9 ? Math.sin((since-12)*Math.PI/.45)**2 : 0;
      pell.root.position.set(b.x,(since>12 ? b.y : 1.25)-.15*bow,b.z);
      pell.root.scale.setScalar(1-.99*depart);
      rock.shade.visible=since<12;
      pell.root.rotation.set(0,-pi/2,.23-.52*bow-.46*lastNod,'YXZ');
      pell.update(now,1,-bow);
      blue.position.set(b.x,1.9-.42*bow,b.z+.76);
      blue.intensity = silent ? 28*bow : 27*ease(age,0,.7);
    }
    if(v.phase==='dark' && now>=6.6){
      player.lamp.getWorldPosition(blue.position);
      blue.position.z+=1.3;
      blue.intensity=14*ease(now,6.6,8);
    }
    if(silent){
      blue.position.set(p.x+1.6,2.35,p.z+1.4);
      blue.intensity=18;
    }
    const end=v.line ? b : rock.lump.visible ? rock.lump.position : null;
    rope(player.root.position,end,v.line ? Math.min(1,v.tug) : 1-ease(now,5.92,6.2),now);
    heads.update(camera.position,now);
    heads.visible(now>4.8 && (!v.answer || now-v.answer<9.55));
  }
  resize();
  // Use the actual render targets. The glass and bell live outside the
  // stage graph and an empty instance range does not upload their buffers.
  const midX=innerWidth/2, midY=innerHeight/2;
  pose(8,midX,midY);
  ascend.update(pilot.pos,19,warm,camera,true);
  await stage.rehearse(camera);
  birth.draw(camera,v,pilot.pos,4.5,1/60,midX,midY);
  birth.draw(camera,v,pilot.pos,7.6,1/60,midX,midY);
  birth.draw(camera,v,pilot.pos,10,1/60,midX,midY);
  ascend.update(pilot.pos,-1,warm,camera);
  warm.color.setHex(0xffdf9e);
  pose(0,midX,midY);
  stage.draw(camera);
  return {
    resize, aim,
    draw(dt,now,x,y) {
      pose(now,x,y,dt);
      const t=v.answer ? now-v.answer : -1;
      rows.update(now,t,dt);
      if(t>=1.7){
        const drain=ease(t,1.7,2.4);
        warm.position.lerp(v.pell.pos,drain);
        warm.intensity*=1-drain;
        blue.intensity*=1-drain;
        player.light(.19,0);
        if(t>=7.38){
          blue.position.copy(player.root.position);
          // Spill below the red deck onto the inward-facing broken rock.
          const spill=ease(v.up,4,30);
          blue.position.y+=1.7-2.18*spill;
          blue.position.z+=1.85*spill;
          blue.distance=5+5.5*spill;
          blue.intensity=(58+84*spill)*ease(t,7.38,8.24);
        }
      }
      shift(now);
      ascend.update(pilot.pos,t,warm,camera);
      motes(now);
      facets(dt);
      if(t<2.4 || t>=7.38) stage.draw(camera);
      birth.draw(camera,v,pilot.pos,t,dt,x,y);
    },
    dispose() {
      ascend.dispose();
      birth.dispose();
      rows.dispose();
      heads.dispose();
      player.dispose();
      pell.dispose();
      const resources = new Set();
      root.traverse(o => {
        if (o.isInstancedMesh) resources.add(o);
        if (!o.geometry) return;
        resources.add(o.geometry);
        resources.add(o.material);
        for (const t of Object.values(o.material)) if (t?.isTexture) resources.add(t);
      });
      for (const r of resources) r.dispose();
      root.removeFromParent();
      stage.dispose();
    },
  };
}
