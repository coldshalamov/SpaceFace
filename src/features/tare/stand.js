import { shoveHome } from './tessera.js';
import { advance, clamp, drive } from './bodies.js';

export function ringCount(mass,seconds) {
  return {
    lamps:clamp(Math.floor(mass),0,5),
    closed:mass<5 ? 0 : clamp(Math.floor(seconds/(mass>50 ? 2 : .125)),0,12),
  };
}

export function approach(site,b,input,dt) {
  const {pilot:p,state:{simTime:now}}=site;
  const s=b.stand ??= {start:now,x:p.pos.x,z:p.pos.z-400,misses:0};
  const age=now-s.start;
  const dx=s.x-p.pos.x, dz=s.z-p.pos.z;
  if(s.blind && now-s.blind>.6) return shoveHome(site,s,input,dt);
  p.mass=2;
  const travel=s.release ? now-s.release : 0;
  // The slow count is already eleven teeth in as we round the stone.
  s.load=travel<2.1 ? 180 : travel<4.15 ? b.alder.mass : p.mass;
  s.count=ringCount(s.load,22+travel);
  s.travel=travel;
  if(!s.cast) {
    // The groove is fourteen metres to starboard of the tangent.
    drive(p,dx*3+6*(input.moveX||0),clamp((dz+345)*3,-24,24),dt*8);
    if(input.rope && Math.abs(dz+345)<14) s.cast=now;
    if(age>3.3 && !s.retry) {
      s.retry=now;
      // Teague catches up and nudges the same socket back into reach.
      drive(p,4,8);
    }
    if(age>5.4) s.cast=now;
  } else if(!s.release) {
    const turn=now-s.cast;
    const a=Math.min(2*Math.PI,1.65*turn+.75*turn*turn);
    const targetX=s.x+14-14*Math.cos(a), targetZ=s.z+345-14*Math.sin(a);
    drive(p,(targetX-p.pos.x)/dt,(targetZ-p.pos.z)/dt);
    if((input.rope && turn>1) || a>=2*Math.PI) s.release=now;
  } else if(!s.arrival) {
    drive(p,clamp(dx*2+(input.moveX||0)*12,-28,28),-90,Math.min(1,dt*6));
    // The loose tag coasts alongside. At full extension one metre of
    // daylight remains between the hook and the eye.
    if(input.rope && !s.reach) s.reach=now;
    const t=now-s.reach;
    if(t>=0 && t<.38) p.vel.x+=dt*7;
    if(dz>=-36) {
      s.arrival=now;
      s.entryZ=p.pos.z;
      s.entryX=p.pos.x;
    }
  }
  if(!s.arrival) {
    advance(p,dt);
    return;
  }
  const ageAtLip=now-s.arrival;
  const f=Math.min(1,ageAtLip/.8);
  drive(p,0,0);
  p.pos.x=s.x+(s.entryX-s.x)*(1-f)**2;
  p.pos.z=s.z+(s.entryZ-s.z)*(1-f)**2;
  if(ageAtLip>9) s.blue ??= now;
  if(ageAtLip>14) s.blind ??= now;
}
