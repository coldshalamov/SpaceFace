import { stalls } from './face.js';
import { createBreakage } from './breakage.js';
import { advance, clamp, drive } from './bodies.js';

export function burstNine(site) {
  const people = stalls.filter(s => s.who !== 612 && s.who !== 588)
    .map(s => ({ number:s.who,x:s.x,z:-s.y,lit:true }));
  people.sort((a,b) => Math.hypot(a.x-6,a.z+21)-Math.hypot(b.x-6,b.z+21));
  const yard = createBreakage(site.state.rng,()=>false);
  const n = site.nine = { yard, people, wick:people.find(d=>d.number===611), from:site.state.simTime };
  for (let i=0;i<6;i++) {
    const x=6+9*Math.sin(i*2.4), z=-21+8*Math.cos(i*2.4);
    const slab=yard.add({make:'basalt',x,y:-4,z,half:[4,1,4]});
    yard.hurt(slab,9000,{x:6,y:-9,z:-21},{x:x-6,y:17+i*2,z:z+21});
  }
  for(const q of yard.pieces) {
    q.y+=3;
    q.vy+=7+q.index*.53;
  }
}

export function stepNine(site,dt,input) {
  const {nine:n,pilot:p}=site;
  const t=n.time=site.state.simTime-n.from;
  const aim=input.aimWorld;
  const k=56/Math.max(1,Math.hypot(input.moveX,input.moveZ));
  drive(p,k*input.moveX,k*input.moveZ,dt*12);
  advance(p,dt);
  p.pos.x=clamp(p.pos.x,-69,69);
  p.pos.z=clamp(p.pos.z,-118,-18);
  p.rot=Math.atan2(aim.z-p.pos.z,aim.x-p.pos.x);
  n.people.forEach((d,i)=>{
    d.lit=d===n.wick || t<3+.176*i;
    d.returning=clamp((t-7-i*.127)/.88,0,1);
    d.present=d.lit || d.returning===1;
  });
  n.yard.step(dt);
}
