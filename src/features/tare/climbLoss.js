import { push } from './bodies.js';

const losses = [
  ['close',2000], ['pull',2700], ['shove',3400], ['isolate',3900], ['hold',4600],
];

// Each tool gets its own grace period. A late pull can overlap the next loss.
export function loseTools(site,b,input) {
  const {pilot:p,state:{simTime:now}}=site;
  const {armed,spent,next}=b;
  if(input.rope && b.height>=2950 && b.height<3400 && !b.core) {
    b.core=now;
    b.reserve=true;
    b.attempt=now;
  }
  for(const [key,height] of losses) {
    if(b.height>=height) armed[key] ??= now;
    const automatic=key==='isolate' && armed[key] && !spent[key];
    const down=input[key] || (key==='close' && input.fire);
    if(!down) next[key]=0;
    const miss=!spent[key] && now-armed[key]>=2.25;
    if(!automatic && !miss && !(down && !(now<next[key]))) continue;
    next[key]=now+.46;
    b.attempt=now;
    if(miss) {
      // Only the outer plates can be crushed. Reserve the pilot's last point.
      const floor=p.data.hullPartEnd;
      p.data.hullPartEnd=Math.max(1,p.hull-2);
      try { if(p.hull>1) site.damage(p,3); }
      finally { p.data.hullPartEnd=floor; }
      b.dragUntil=now+1.45;
    }
    if(armed[key]) spent[key] ??= now;
    const full=!spent[key] || (key==='pull' && b.reserve);
    // After the big movement goes, the same muscle still twitches.
    const force=p.mass*(full?7:1.8);
    switch(key) {
      case 'close':
        push(p,-p.vel.x*p.mass*(full ? .8 : .24),force*.4);
        break;
      case 'pull':
        if(spent.pull) {
          b.boot ??= now;
          b.reserve=false;
        }
        push(p,0,-force);
        break;
      case 'shove':
        if(b.boot && now-b.boot>.7) b.thrown ??= now;
        push(p,-force*.45,force);
        break;
      case 'isolate':
        b.cloakUntil=Math.max(b.cloakUntil||0,now+(automatic?3:full?1:.22));
        break;
      case 'hold':
        push(p,0,force*.65);
        break;
    }
  }
}
