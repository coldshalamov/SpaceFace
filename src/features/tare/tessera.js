import { advance, clamp, drive, push } from './bodies.js';
import { SHIP_BY_ID } from '../../data/ships.js';
import { PROPULSION_PROFILES } from '../../core/flight/propulsionCatalog.js';
import { createPropulsionRuntime, stepPropulsion } from '../../core/flight/propulsionKernel.js';

const hull=SHIP_BY_ID.get('ship_kestrel');
const profile=PROPULSION_PROFILES[hull.driveId];

function flight(p,s,input,dt) {
  const dx=input.aimWorld?.x-p.pos.x, dz=input.aimWorld?.z-p.pos.z;
  const angle=Math.atan2(dz,dx)-p.rot;
  const turn=clamp(Math.atan2(Math.sin(angle),Math.cos(angle))*2,-1,1)||0;
  const a=Math.cos(p.rot), b=Math.sin(p.rot);
  const x=input.moveX||0,z=input.moveZ||0;
  const result=stepPropulsion({dt,profile,runtime:s.engine,body:p,
    input:{throttle:a*x+b*z,strafe:a*z-b*x,turn,boost:input.boost,brake:input.brake}});
  Object.assign(s.engine,result.runtime);
  push(p,result.force.x*dt,result.force.z*dt);
  p.angVel+=dt*result.telemetry.angularAcceleration;
  advance(p,dt);
}

export function shoveHome(site,s,input,dt) {
  const {pilot:p,state:{simTime:now}}=site;
  const age=now-s.blind;
  s.portX=s.x+66;
  s.portZ=s.z-54;
  if(input.horn && !s.pressed) s.horn=now;
  s.pressed=input.horn;
  const w=site.climb.w;
  if(s.ignition) {
    flight(p,s,input,dt);
    const bar=s.runner;
    if(!s.graze && p.pos.z-11<=bar.z+bar.hz && Math.abs(p.pos.x-bar.x)<bar.hx+6) {
      w.hurt(bar,5000,p.pos,p.vel);
      s.graze=now;
      p.angVel-=.38;
      drive(p,p.vel.x-4,p.vel.z*.68);
    }
    w.step(dt);
    if(now-s.graze>.86 || now-s.ignition>3) s.title ??= now;
    return;
  }
  if(!s.docked) {
    const dx=s.portX-p.pos.x, dz=s.portZ-p.pos.z;
    if(age<5) {
      drive(p,clamp(dx*2,-21,21),clamp((dz+11)*2,-14,14),dt*5);
    } else {
      // Eight metres back, then the same walking-speed shove as the rack.
      const cycle=(age-5)%5;
      const guided=age>=15;
      const steer=guided ? 0 : 6*(input.moveX||0);
      s.back=Math.max(0,8-4*Math.abs(cycle-2));
      drive(p,clamp(dx*2+steer,-6,6),cycle<2 ? (dz+10)*2 : -4);
      if(dz>=-.1 && Math.abs(dx)<1.65) {
        s.docked=now;
        s.runner=w.add({make:'runner',x:s.portX+11,y:1,z:s.portZ-32,half:[1,1,9],quarter:1,internal:true});
        s.tap=now+2.6;
        drive(p,0,0);
        p.pos.x=s.portX+4.35;
        p.pos.z=s.portZ-1.5;
        p.mass=hull.mass;
        p.radius=hull.collisionRadius;
        p.data.shipId=hull.id;
        p.rot=-Math.PI/2;
        p.hullMax=hull.hull;
        p.hull=hull.hull;
      }
    }
    advance(p,dt);
    return;
  }
  s.back=clamp((s.tap-now)*4,0,8);
  s.drill=input.fire || s.misses>=2;
  if(!s.cough && now>=s.tap) {
    if(s.drill) s.cough=now;
    else { s.misses++; s.tap=now+3; }
  }
  if(s.cough && now-s.cough>=1.65) {
    s.ignition=s.horn=now;
    s.engine=createPropulsionRuntime(profile);
    drive(p,-3,-20);
  }
}
