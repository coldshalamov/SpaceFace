import { advance, body, drive } from './bodies.js';
import { approach } from './stand.js';
import { loseTools } from './climbLoss.js';
import { scrape, spoilField } from './spoil.js';
import { cast, rope } from './rope.js';

export function startTow(site) {
  const {pilot:p,climb:c,state}=site;
  const bus=body(site,'bus',p.pos.x-16,-p.pos.z-94,60,7,{hook:true});
  drive(bus,0,-38);
  const alder=body(site,'alder',p.pos.x+4,-p.pos.z-12,1.9,2);
  drive(alder,p.vel.x,p.vel.z);
  c.tow={spoil:spoilField(),start:state.simTime,origin:p.pos.z,height:-p.pos.z-1335,bus,alder,armed:{},spent:{},next:{}};
}

export function tow(site,dt,input) {
  const {pilot:p,climb:c,state}=site;
  const b=c.tow, now=state.simTime;
  const age=now-b.start, {bus,alder}=b;
  if(b.end) return approach(site,b,input,dt);
  c.now=now;
  if(b.parted) {
    // Nothing can touch the drawer during this crossing. Only we brake.
    drive(p,0,-24,dt*2.5);
    advance(p,dt);
    advance(bus,dt);
    advance(alder,dt);
    if(now-b.parted>=1-1e-8) b.end=now;
    return;
  }
  b.height=-p.pos.z-1335;
  const scale=10**(-b.height/1500);
  p.mass=1.9+1809*scale;
  b.grains=Math.round(12+8754*scale);
  if (!b.caught && age>=3.85) {
    cast(site,bus.pos);
    b.caught=now;
    site.lines[0].tow=true;
  }
  const steer=input.moveX||0;
  if(!b.caught) {
    drive(p,steer*9,-8,dt*5);
    drive(bus,(p.pos.x-14-bus.pos.x)*2,-36,dt*4);
  } else {
    scrape(b,p,now);
    loseTools(site,b,input);
    if(b.spent.hold) {
      site.lines.length=0;
      b.parted=now;
      b.cloakUntil=now;
      drive(bus,-75,bus.vel.z);
      return;
    }
    const lead=now-b.caught;
    const speed=b.height<2000 ? 91 : b.height<3400 ? 147 : 247;
    const cruise=speed*(now<b.dragUntil ? .58 : 1);
    const peel=Math.min(1,Math.max(0,(b.height-4200)/350));
    const lane=(-10+8*Math.sin(lead*.36))*(1-peel)-22*peel;
    drive(bus,(lane-bus.pos.x)*1.2,-cruise,dt*5);
    drive(p,steer*16-p.pos.x*.52,-cruise-7*(input.moveZ||0),dt*1.4);
    rope(site,dt,{rope:false,boost:false});
  }
  advance(bus,dt);
  advance(p,dt);
  // Alder rides in the same frame, just off the shoulder.
  drive(alder,p.vel.x,p.vel.z);
  advance(alder,dt);
}
