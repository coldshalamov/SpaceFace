import { stalls } from './face.js';
import { createBreakage } from './breakage.js';
import { advance, clamp, drive } from './bodies.js';

export function burstNine(site) {
  const people = stalls.filter(s => s.who !== 612 && s.who !== 588)
    .map(s => ({ number:s.who,x:s.x,z:-s.y,lit:true }));
  people.sort((a,b) => Math.hypot(a.x-6,a.z+21)-Math.hypot(b.x-6,b.z+21));
  const yard = createBreakage(site.state.rng,()=>false);
  const n = site.nine = { yard, people, wick:people.find(d=>d.number===611), from:site.state.simTime };
  n.items=[];
  function item(kind,x,z,r,make,id) {
    // Moving bodies use the explicit sweep below. Their parked bounds
    // must not absorb a floor impact before they enter the room.
    const joint=yard.add({make,x,y:0,z,half:[r,r,r],internal:kind==='guard'||kind==='slab'});
    const q={kind,x,z,r,id,joint,vx:0,vz:0};
    n.items.push(q);
    return q;
  }
  for (const [i,d] of people.entries()) {
    d.homeX=d.x;
    d.homeZ=d.z;
    d.post=item('post',d.x+5,d.z-3,1.5,'leg',i);
    d.tub=item('tub',d.x-4,d.z,2,'drawer',i);
    d.wall=item('terrace',d.x,d.z-7,5.7,'basalt',i);
    d.rocks=[-1,0,1].map(j=>item('rock',d.x+j*4.3,d.z-6,2.1,'basalt',i*3+j+1));
  }
  const trapped=people.filter(d=>d!==n.wick);
  const ines=trapped.find(d=>d.number===603);
  trapped.splice(trapped.indexOf(ines),1);
  trapped.unshift(ines);
  n.slabs=[7,6,4].map((count,i)=>{
    const slab=item('slab',(i-1)*33,-72,10,'plate',i);
    slab.people=trapped.splice(0,count);
    slab.mass=[90,60,40][i];
    return slab;
  });
  n.sides=[];
  for(const side of [-1,1]) for(let i=0;i<5;i++) {
    const x=side*16,z=-125-i*9;
    n.sides.push(yard.add({make:'mouth',x,y:2,z,half:[2,8,4],quarter:1}));
  }
  site.rescued=new Set();
  n.own=item('tub',-4.6,-27,2,'drawer',612);
  n.patrol=[4,9,12].map((id,i)=>item('guard',i===1?-13:i===2?15:0,-138,7,'bay',id));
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
  if(t<n.freeze)return;
  if(n.impact && t>=n.impact.fall && !n.impact.fallen){
    const impact=n.impact;
    impact.fallen=true;
    for(const d of n.people){
      const wall=d.wall;
      if(wall.joint.at===null && Math.hypot(wall.x-impact.x,wall.z-impact.z)<21)
        crack(n,wall,impact);
    }
  }
  const k=56/Math.max(1,Math.hypot(input.moveX,input.moveZ));
  drive(p,k*input.moveX,k*input.moveZ,dt*12);
  advance(p,dt);
  p.pos.x=clamp(p.pos.x,-69,69);
  p.pos.z=clamp(p.pos.z,t>=38 ? -145 : -116,-18);
  if (p.pos.z<-108 && t>=38) {
    p.pos.x*=Math.exp(-dt*6);
    for (const side of n.sides) if(side.at===null && side.z>p.pos.z-25) {
      n.yard.hurt(side,9000,p.pos,{x:Math.sign(side.x)*42,y:16,z:-14});
    }
    if (p.pos.z<=-143) n.done=true;
  }
  p.rot=Math.atan2(aim.z-p.pos.z,aim.x-p.pos.x);
  n.people.forEach((d,i)=>{
    // The shift crowds forward to see the breach, then scatters before patrol.
    if(t<13) {
      const crowd=clamp(t/2.45,0,1)*clamp((13-t)/1.55,0,1);
      const rank=i%2, side=Math.sign(d.homeX-6);
      const station=n.people.slice(0,i).filter(a=>Math.sign(a.homeX-6)===side).length;
      d.x=d.homeX+(6+side*(7+station*3.6)-d.homeX)*crowd;
      d.z=d.homeZ+(-34-rank*7-station*2-d.homeZ)*crowd;
    }
    d.lit=d===n.wick || t<3+.176*i;
    d.returning=clamp((t-7-i*.127)/.88,0,1);
    d.present=d.lit || d.returning===1;
  });
  for(const slab of n.slabs){
    if(t<25 || slab.lifted)continue;
    slab.people.forEach((d,i)=>{
      d.x=slab.x+2.7*(i-(slab.people.length-1)/2);
      d.z=slab.z+4;
      d.lit=true;
    });
  }
  patrol(n,p,t);
  for(const ship of n.patrol.slice(1))if(t>35 && !ship.thrown && ship!==n.held) {
    ship.z=Math.max(-163,ship.z-13*dt);
    ship.x*=Math.exp(-dt*.24);
  }
  if (t>=17.8) handle(n,p,t,aim,input.rope,site.rescued);
  // When no one gives an order, square up the rubble in two rows.
  if(t>21 && !n.threw) {
    for(const q of n.items) {
      if(q.kind!=='rock'||q===n.held||q.joint.at!==null||q.id>=10)continue;
      const tidy=clamp((t-21-q.id*.61)*dt*3,0,1);
      q.x+=(q.id%5*4.7-3.4-q.x)*tidy;
      q.z+=(-51+Math.floor(q.id/5)*5.4-q.z)*tidy;
    }
  }
  for (const slab of n.slabs) if (slab.lifted) {
    const dtFree=clamp(t-slab.lifted,0,2);
    slab.people.forEach((d,i)=>{
      d.z=slab.z+4-15*dtFree;
      d.x=slab.x+(i-3)*(2.7+1.7*dtFree);
      d.lit=dtFree<.75+i*.12;
    });
  }
  for(const q of n.items) {
    if(q.joint.at!==null || q===n.held || q.kind==='slab')continue;
    if(q.thrown) {
      q.x+=dt*q.vx;
      q.z+=dt*q.vz;
      const hit=n.items.find(b=>b!==q && b.kind!=='slab' && (!q.high || b.kind==='guard') && b.joint.at===null && b!==n.held &&
        Math.hypot(q.x-b.x,q.z-b.z)<q.r+b.r);
      if(hit || Math.abs(q.x)>72 || q.z<-130 || q.z>-13) {
        n.impact={x:q.x,z:q.z,y:q.high?5:2,at:t,fall:t+.34,vx:q.vx,vz:q.vz};
        if(hit) crack(n,hit,q);
        crack(n,q,q);
        n.freeze=t+.085;
      }
    } else if(t>=18 && q.kind!=='guard' && Math.hypot(q.x-p.pos.x,q.z-p.pos.z)<14 &&
      Math.hypot(p.vel.x,p.vel.z)>20) {
      crack(n,q,{vx:p.vel.x,vz:p.vel.z});
    }
  }
  n.yard.step(dt);
}

function crack(n,q,by) {
  const {joint}=q;
  Object.assign(joint,{x:q.x,z:q.z});
  n.yard.hurt(joint,10000,joint,{x:by.vx*.43,y:7,z:by.vz*.43});
  if (q.kind==='guard' && q.id===4) n.pod={x:q.x,z:q.z,at:n.time};
  if(q.kind==='rock' && !by.thrown) {
    const wall=n.people[Math.floor(q.id/3)].wall;
    if(wall.joint.at===null)crack(n,wall,by);
  }
}

function patrol(n,p,t) {
  const [four,nine,twelve]=n.patrol;
  const u=clamp((t-12)/3,0,1);
  if(t<15) {
    four.x=p.pos.x+8*Math.sin(Math.PI*u);
    four.z=-138+(p.pos.z+113)*u;
    nine.z=-136+54*u;
    twelve.z=-145+56*u;
  } else if (!n.read) {
    n.read=t;
    n.held=four;
  }
  n.hint=t>=17.8 && t<19.3 && n.held===four && !n.threw;
  if(n.held===four && t>30 && !n.threw) {
    n.held=null;
    four.x=36;
    four.z=-53;
  }
  if(n.held) {
    const q=n.held;
    q.x=p.pos.x;
    q.z=p.pos.z-23;
    q.turn=4*Math.PI*clamp((t-15)/2.8,0,1);
  }
}

function handle(n,p,t,aim,cast,rescued) {
  let best=Infinity;
  n.target=null;
  for(const q of n.items) {
    if(q.kind==='slab' && (t<25 || q.lifted))continue;
    if(q.joint.at!==null || q.thrown || q===n.held)continue;
    const d=Math.hypot(q.x-aim.x,q.z-aim.z)-q.r;
    if(d<best && d<9){best=d;n.target=q;}
  }
  if(!cast)return;
  if (n.target?.kind==='slab') {
    n.target.lifted=t;
    for (const d of n.target.people) rescued.add(d.number);
    return;
  }
  const q=n.held;
  if(!q) {
    n.held=n.target;
    return;
  }
  const x=aim.x-q.x,z=aim.z-q.z || -.01;
  const speed=105+Math.hypot(p.vel.x,p.vel.z);
  const scale=speed/(Math.hypot(x,z)||1);
  // A throw at a lamp flies over the tubs on the terrace below it.
  if(Math.hypot(x,z)>30)n.flight=t;
  q.high=n.target?.kind==='guard';
  Object.assign(q,{thrown:t,vx:x*scale,vz:z*scale});
  n.held=null;
  n.threw=true;
}
