import { push } from './bodies.js';

// Fixed scrap positions in the lane. Sweep the two contacts even on fast ticks.
export function spoilField() {
  return Array.from({length:2250},(_,i)=>{
    const narrow=i%9===0, a=i*2.4, r=9+48*(i*.43819%1);
    const d=100+3850*(i/2250)**.76;
    if(i%37===1) return {x:1.7*Math.cos(i),y:8+Math.sin(i),d,type:6,size:.65};
    return {x:narrow ? 6*Math.sin(i) : r*Math.cos(a),
      y:narrow ? .9*Math.cos(i) : r*Math.sin(a), d,
      type:i%7, size:.4+1.6*(i*.7167%1)};
  });
}

export function scrape(b,p,now) {
  const travel=b.origin-p.pos.z;
  for(const q of b.spoil) {
    const ahead=q.d-travel;
    if(ahead>32) break;
    if(ahead<-4 || q.hit || Math.abs(q.y)>1.5) continue;
    const f=ahead/(p.pos.z-b.bus.pos.z);
    if(f>.1 && f<.95 && Math.abs(q.x-p.pos.x-f*(b.bus.pos.x-p.pos.x))<1.2) {
      b.ring=now;
    } else if(ahead<3 && Math.abs(q.x-p.pos.x)<3) {
      b.blow=now;
      push(p,Math.sign(p.pos.x-q.x)*p.mass*3,p.mass*6);
    } else continue;
    q.hit=now;
    q.side=q.x>p.pos.x?1:-1;
  }
}
