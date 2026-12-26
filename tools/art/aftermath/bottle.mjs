import { V } from '../cathedral/yard.mjs';
import { HULL, VENT, STEEL, VOID, OXIDE, ENAMEL, CAUTION, CHALK, ALARM, MARK } from './paint.mjs';

// A pressure vessel ripped along the weld line. The crown has gone and
// the wall has been everted like a tin flower. A witness of inside-out
// failure that reads even in the smallest debris grade.
export function tank({lathe,beam,cable,quad}) {
  const p=V(-.53,0,0), X=[1,0,0];
  lathe(p,X,[[-7.96,.35],[-7.88,1.39,STEEL],[-7.34,2.72,HULL],[-6.36,3.49,STEEL],
    [-5.4,3.84,OXIDE],[-4.92,3.86,OXIDE]],20);
  lathe(p,X,[[1.68,3.86],[1.89,3.87,OXIDE],
    [1.9,3.65,STEEL],[-3.36,3.65,VOID],[-5.3,.34,VOID]],20);
  for (const x of [-5.18,-1.75,.9]) {
    lathe(p,X,[[x,3.82],[x,4,STEEL],[x+.42,4.11,HULL],[x+.59,3.85,STEEL]],20);
  }
  function flank(a,x,r) { return p.clone().add(V(x,Math.cos(a)*r,Math.sin(a)*r)); }
  // Sweep one dented plate around each quarter instead of repeating
  // the same texture for every facet. Only the blown side is stained.
  for(let j=0;j<20;j++) {
    const x=-4.92, u=(j%5)*.2;
    const lo=Math.PI*(j-2)/10, hi=lo+Math.PI/10;
    const m=[ENAMEL,STEEL,HULL,ENAMEL][Math.floor(j/5)];
    quad(m,flank(lo,x,3.86),flank(hi,x,3.86),flank(hi,1.68,3.86),flank(lo,1.68,3.86),
      j>=15 ? [u,.08,.2,.49] : [u,0,.2,1]);
    if(j===1 || j===11) {
      lathe(p,X,[[-3.91,3.82],[-3.91,3.94,STEEL],[-3.51,3.94,OXIDE],[-3.51,3.8,STEEL]],8,
        {start:lo-.94,arc:1.88});
    }
  }
  for(let i=0;i<12;i++) {
    const a=i*Math.PI/6;
    const tilt=(i%2?1:-1)*.041;
    const l=5.26+(i*7%13)*.35;
    const r=4.08+(i*11%7)*.26+(i%6===0?1.15:0);
    // Each petal has an inner blackened face and an outer scarred face.
    const stations=[[1.77,3.75,.254,0],[3.16+(i%5)*.27,3.92,.224,0],[l,r,.054+(i%4)*.019,tilt]];
    let old;
    for(const [x,radius,span,t] of stations) {
      const hi=a+span+t, lo=a-span+t;
      const k=span<.16 ? (i%2?.13:-.16) : 0;
      const q=[flank(lo,x-k,radius+.14),flank(hi,x+k,radius+.14),
        flank(hi,x+k,radius-.1),flank(lo,x-k,radius-.1)];
      if(old) {
        for(let j=0;j<4;j++) {
          const w=(j+1)%4;
          const m=j===0?(i%3===1?HULL:STEEL):j===2?OXIDE:STEEL;
          quad(m,old[j],old[w],q[w],q[j]);
        }
      }
      old=q;
    }
    quad(STEEL,...old,undefined,V(1,0,0));
    const z=V(0,Math.cos(a),Math.sin(a));
    if(!(i%3)) {
      beam(HULL,flank(a,-6.31,3.7),flank(a,1.52,4.1),.46,.47,{up:z,cap:STEEL});
      beam(CAUTION,flank(a,-4.17,4.05),flank(a,-2.1,4.2),.5,.18,{up:z});
    }
    if(i%3===1) beam(MARK,flank(a,-3.91,3.83),flank(a,-2.14,3.83),1.18,.187,{up:z});
  }
  beam(VENT,[-7.78,0,0],[-8.52,0,0],1.86,1.67,{cap:ALARM,cut:.36,edge:STEEL});
  beam(HULL,[-8.27,-.64,0],[-8.27,-2.84,0],.53,.48,{cap:CHALK});
  cable(VOID,[-8.27,-2.65,0],[-4.53,-3.98,0],[-.46,-1.42,.48],.22,8);
  cable(STEEL,[-.33,3.6,-1],[4.09,3.61,.83],[-.07,2.05,-.54],.103,7);
}
