import { V, NAVY, CHAR, RUST, WHITE, AMBER, BONE, CABIN, PIPE } from './yard.mjs';

const frames = [-239, -182, -125, -68, 34, 91, 148, 205, 262];
const edge = s => s === -1 ? -106 : 30;
const width = s => s === -1 ? .46 : .56;

// The pressure frames remain readable end-on. The aft engine room has
// sheared away from the bridge. Only its two stretched cable looms connect.
function pressureFrame(yard, rib, i, s) {
  const { mid, close, beam, light, plate, facet } = yard;
  const x = frames[i], aft = x < 0, z = edge(s);
  const slope = aft ? -.135 : .095;
  const h = (i===3 && s===1) ? .55 : i===4 && s===-1 ? .76 : i===8 ? .85 : 1;
  function map(reach,y,offset=0) {
    return V(x+offset+slope*(y+15), y>39 ? 39+(y-39)*h : y, z-s*(width(s)*reach+Math.max(0,reach-25)*.36));
  }
  const paint = i===0 || i===4 || i===7 ? BONE : NAVY;
  if(mid) {
    const { vertices, indices } = rib;
    const points = [];
    for(let j=0;j<vertices.length;j+=3) points.push(map(vertices[j],-vertices[j+2],vertices[j+1]));
    for(let j=0;j<indices.length;j+=3) {
      const a=points[indices[j]], b=points[indices[j+1]], c=points[indices[j+2]];
      const skin = Math.abs(a.x-b.x - slope*(a.y-b.y)) < .01 && Math.abs(c.x-b.x - slope*(c.y-b.y)) < .01;
      facet(skin ? paint : CHAR, a, s===1 ? b : c, s===1 ? c : b);
    }
  } else {
    beam(paint,map(-3,-44),map(0,99),6,12,{endWidth:3,endHeight:1.6});
    beam(paint,map(0,48),map(58,67),7,10,{endWidth:2,endHeight:1.5});
  }
  // The narrow inner edge catches the headlamps far below the spire.
  if (mid) {
    beam(CHAR,map(6,-42),map(7,26),6.6,3);
    beam(PIPE,map(-3,38),map(32,57),4,5,{endWidth:3,endHeight:2});
    beam(BONE,map(9,26),map(20,48),5.8,2.6);
    const broken = (i===2 && s===-1) || i===3 || i===4 || (i===6 && s===1);
    if(!broken) {
      light(WHITE,map(14,30),map(23,42),1.4,1.6);
      light(WHITE,map(11,3,-2.45),map(11,16,-2.45),.89,.88,i%3 ? 0 : 3);
    } else if (s===1) light(AMBER,map(13,-22),map(13,-12),1.2,1.5,3);
    if (close) {
      beam(CHAR,map(12,35,-2.5),map(29,55,-2.5),1.2,1.4);
      beam(PIPE,map(-11,9),map(-2,43),5.6,1.6);
      beam(RUST,map(7,-39,-3.5),map(8,26,-3.5),.94,1.4);
      const heel=map(6,-30);
      plate(CHAR,heel.toArray(),9,13,6.5,{cut:.24,edge:PIPE});
      plate(NAVY,[heel.x,heel.y+6.5,heel.z-s*3],11,2.2,5.5,{cut:.31,edge:BONE});
      if(i%2) light(AMBER,map(14,-28,-2.7),map(14,-28,2.7),.85,.54,1);
    }
  }
  if(i===3 || i===4) return;
  const crown = map(44,61);
  beam(CHAR,map(20,53),crown,7,5,{endWidth:5.5,endHeight:3.2});
  if (s===1) {
    const reach=map(57,66);
    if (i===0 || i===6 || i===7) {
      // Keep the open launch well visible from the overhead camera.
      const far = V(reach.x,reach.y,z-103);
      beam(NAVY,reach,far,7,5.5,{cap:PIPE});
      if(i===6) return;
      beam(BONE,far,far.clone().add(V(0,-5,-22)),6,6,{endWidth:4,endHeight:3});
      if(close) {
        beam(RUST,reach.clone().add(V(4,0,0)),far.clone().add(V(4,0,0)),1.1,1.4);
        light(WHITE,reach.clone().add(V(0,-3,-4)),far.clone().add(V(0,-3,13)),1.5,1,1);
      }
    } else beam(PIPE,crown,map(68,69),2.4,2.8,{endWidth:.8,endHeight:.7});
  }
}

function sign(yard, x, y, z, w, h, s, warning=false) {
  // Faces the traffic lane on each side of the split.
  const a = V(x+s*w/2,y+h/2,z), b = V(x-s*w/2,y+h/2,z);
  const c = V(b.x,y-h/2,z), d = V(a.x,y-h/2,z);
  yard.plate(CHAR,[x,y,z+s*.86],w+1.55,h+1.4,1.6);
  if (yard.close) for (const end of [-1,1]) {
    yard.plate(PIPE,[x+end*(w*.5+.23),y,z],.72,h+1.7,1.7);
    yard.plate(NAVY,[x+end*w*.35,y-h*.5-.49,z],w*.27,1,1.64);
  }
  yard.quad(RUST,a,b,c,d,warning ? [.01,.430,.98,.254] : [.01,.71,.98,.284],V(0,0,-s));
  yard.light(WHITE,[x+s*w*.42,a.y+.77,z],[x+s*w*.10,a.y+.77,z],1,.54);
}

// Combat reads over the continuous charcoal lanes. The centre panels
// have been ripped away, exposing the keel and lower traffic conduits.
function deck(yard, a, b) {
  const { beam, close, mid, plate, light, cable } = yard;
  const x=(a+b)/2, dx=b-a;
  for(const s of [-1,1]) {
    const z=-39+s*43;
    beam(NAVY,[a,-47,z],[b,-47,z],39,11,{cut:.35,edge:CHAR,cap:PIPE});
    beam(PIPE,[a,-51,z-s*22],[b,-51,z-s*22],7,8,{cut:mid?.3:0});
    beam(CHAR,[a,-42,z-s*21],[b,-42,z-s*21],3.2,3.8);
    if(mid) {
      // Two 15.5 m freight tracks per surviving gallery. Line up the
      // pressed seams and scraped runners with the 18 m transverse ribs.
      beam(CHAR,[a,-41,z],[b,-41,z],31,2.2,{topUV:[-2.5/18,0,dx/18,2]});
      beam(BONE,[a,-40.05,z-s*13.5],[b,-40.05,z-s*13.5],.96,.74);
      for(let t=a+2.5,j=0;t<b-12;t+=18,j++) {
        if(j%4!==0 && (j+x>0 || s<0)) light(j%7 ? WHITE : AMBER,[t,-39.28,z-s*20.95],[t+7,-39.28,z-s*20.95],1.1,.92);
        if(!close) continue;
        plate(j%5 ? NAVY : CABIN,[t+4,-40,z+s*8],9.1,.85,5.6);
        plate(PIPE,[t+12.55,-40.02,z+s*8],6.8,.73,5.1);
        plate(PIPE,[t,-40,z-s*4],.68,.63,15);
      }
    }
  }
  for(let k=0; k<5; k++) {
    const t=a+dx*(k+.48)/5;
    beam(k===3 ? BONE : CHAR,[t,-55,-114],[t,-55,45],11,9,{edge:PIPE,cut:mid ? .27 : 0});
    beam(CHAR,[t-4,-54,36],[t+7,-19,103],11,11);
    if(mid) {
      beam(PIPE,[t,-48,-63],[t,-48,-15],6,9);
      if(k===3 || k===0) plate(NAVY,[t,-44,-39],13,1.6,42);
      else beam(NAVY,[t-17,-50,-63],[t+12,-50,-15],4,5);
    }
  }
  if(close) cable(RUST,[a,-52,-29],[b,-52,-29],[0,-11,18],1,12);
}

function cabins(yard,start,end,s) {
  const { mid,close,beam,plate,light } = yard;
  const z=edge(s)+s*3;
  for(const h of [-24,22]) {
    const w=h<0 ? 9.5 : 9;
    beam(NAVY,[start,h,z],[end,h,z],w,17,{cut:mid ? .26 : 0,edge:CHAR,cap:PIPE});
    if(mid) {
      const wallZ=z-s*5.1;
      // Crew galleries in vertical section, one tile to a four-storey bay.
      const p=V(start,h+6,wallZ), q=V(end,h+6,wallZ);
      yard.quad(CABIN,p,q,V(end,h-6,wallZ),V(start,h-6,wallZ),[0,0,Math.round((end-start)/24),1],V(0,0,-s));
      beam(PIPE,[start,h+6.9,wallZ],[end,h+6.9,wallZ],3.8,2.9);
      if (close) beam(RUST,[start,h-7,wallZ],[end,h-7,wallZ],2.5,1.5);
    }
  }
  for(let t=start+7,j=0;t<end-19;t+=28.5,j++) {
    if(!mid) break;
    if ((j+s+2)%3!==0) {
      const h=j%4 ? 22 : -24;
      light((j+(s<0?1:0))%5 ? WHITE : AMBER,[t,h+.9,z-s*5.36],[t+14,h+.9,z-s*5.36],.44,1.3,1);
    }
    if(!close) continue;
    beam(j%2?NAVY:CHAR,[t+8,-16,z+s],[t+18,18,z+s],4.5,6.5,{cap:PIPE});
    beam(PIPE,[t+16,-15,z],[t+14,18,z],2.6,1.6);
    plate(CABIN,[t+14,5,z],5.8,10,4);
  }
  if(s>0) beam(PIPE,[start,7,53],[end,7,53],17,25,{cut:.45});
}

// The break opens from the missing floor, through the service galleries
// and out of the deck. Each fork follows the original load direction.
function breakKeel(yard) {
  const { beam, light, cable, close, mid } = yard;
  for (const s of [-1,1]) {
    const x=s===1 ? -49 : 29;
    for(let j=0;j<10;j++) {
      const z=-99+j*13.5;
      const r= Math.sin(.86*j+s*.4);
      const d=10+Math.abs(28*r);
      beam(j%3===1 ? CHAR : j%2 ? PIPE : NAVY,[x,-49,z],[x+s*d,-52+14*r,z+6*r],
        j%3?6.3:9,7,{endWidth:1.1,endHeight:1.2,cap:PIPE});
    }
    for(const side of [-1,1]) {
      const z=edge(side);
      for(let j=0;j<(mid ? 7 : 3);j++) {
        const r=Math.cos(j*2+s);
        const t=10+8*Math.sin(1.4*j);
        const y=j*12-38;
        beam(j%3 ? CHAR : PIPE,[x,y,z+side*5],[x+s*(t+18),y+r*13,z+side*6+4*r],
          5.4,5,{endWidth:1.3,endHeight:1.7,cap:RUST});
        if(close) beam(RUST,[x,y,z],[x+s*(t+23),y-6+10*r,z+side*5],1.3,1.1);
      }
    }
  }
  beam(PIPE,[-78,-58,-5],[-12,-61,16],14,13,{endHeight:7,endWidth:9,cut:.3});
  beam(NAVY,[43,-56,6],[-17,-67,11],17,9,{endHeight:2,endWidth:4});
  if(!mid) return;
  sign(yard,-57,2,19,31,8,1,true);
  sign(yard,67,4,-97,41,12,-1);
  sign(yard,-139,3.1,-124.1,42,10,1);
  beam(CHAR,[-76,8,21],[-42,8,21],3,2);
  beam(PIPE,[-76,-9,22],[-76,14,22],3,3);
  light(AMBER,[-71,-6,19],[-47,-6,19],1,1.1,3);
  cable(PIPE,[-71,27,32],[38,22,36],[0,-49,-9],1.75,11);
  cable(CHAR,[-69,28,31],[31,23,35],[0,-57,-7],.84,13);
  cable(RUST,[-41,-42,-11],[42,-46,6],[0,-23,-18],1.44,10);
  if(close) {
    cable(RUST,[-54,27,-108],[47,20,-106],[0,-58,6],.86,14);
    cable(CHAR,[-60,23,-107],[43,23,-111],[0,-47,5],1.27,12);
    cable(PIPE,[-73,58,-79],[-46,10,-107],[0,-14,-24],.91,10);
    cable(RUST,[28,66,18],[45,18,34],[0,-3,19],1,11);
  }
}

export function nave(yard, rib) {
  frames.forEach((_,i)=>{for(const s of [-1,1]) pressureFrame(yard,rib,i,s);});
  for(const range of [[-260,-42],[20,273]]) {
    deck(yard,...range);
    for(const s of [-1,1]) cabins(yard,...range,s);
  }
  breakKeel(yard);
}
