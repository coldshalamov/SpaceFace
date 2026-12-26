import { V, NAVY, CHAR, RUST, WHITE, AMBER, BONE, CABIN, PIPE } from './yard.mjs';

const NINE = Math.PI*2/9;
const bevel = { cut:.34, edge:CHAR, cap:PIPE };

// Five dead magnetic nozzles. The red pilot is still on in the one
// with the fractured shroud. Most of the light comes from the bay.
function nozzles(yard) {
  const { lathe, beam, light, mid, close } = yard;
  const engines = [
    [-50,-109,15], [52,-108,15.5], [38,80,30], [-27,81,31], [71,-35,23],
  ];
  engines.forEach(([y,z,r],index)=>{
    const damaged=index===2, scale=r/30, x=index===3 ? -304 : damaged ? -277 : -293;
    const sides=close ? 24 : mid ? 15 : 9;
    const c=[x+scale*40,y,z];
    const spin = (profile,n=sides,options) => lathe(c,[-1,0,0],profile.map(([h,r,m])=>[h*scale,r*scale,m]),n,options);
    const radial = (d,h,t) => [c[0]-d*scale,y+Math.cos(t)*h*scale,z-Math.sin(t)*h*scale];
    const steel=index%2 ? NAVY : BONE;
    beam(CHAR,[x+44*scale,y,z],[-207,y*.88,z],1.53*r,1.4*r,{cut:.62,edge:steel,cap:PIPE});
    if(!mid) {
      spin([[-18,19],[0,24,CHAR],[37,30,steel],[40,28,PIPE],[40,24,CHAR],[3,10,PIPE],[2,1,CHAR]]);
      return;
    }
    // Open nozzle, nested carbon liner, throat and a recessed coil set.
    spin([[-18,21],[0,25,PIPE],[3,21,NAVY],[36,26,CHAR],[36,24,PIPE],
      [26,21,CHAR],[13,13.7,PIPE],[10,12,RUST],[7,12,CHAR],[7,5,PIPE],[10,4,NAVY],[10,.9,CHAR]]);
    const split = damaged ? {start:.3,arc:4.77} : undefined;
    spin([[0,24],[8,25.5,CHAR],[28,27.4,steel],[31,30,CHAR],[38,30,PIPE],[40,29,steel],
      [40,24.5,steel],[37,23.8,CHAR],[36,25.4,PIPE]],sides,split);
    if(index===1 || damaged) {
      // Two straggling indicator arcs are inside the liner, not an active jet.
      spin([[17,15.3],[18.44,15.66,damaged ? AMBER : WHITE]],sides,{start:1.38,arc:damaged ? 1.93 : .73});
    }
    if (close) {
      spin([[-11,24],[-9,27,CHAR],[-7,27,steel],[-4,24,PIPE]]);
      spin([[11,12],[12,10,CHAR],[13,10,RUST],[13.2,8,PIPE],[10,7,CHAR]]);
      spin([[9,2.2],[21,2.8,CHAR],[23,2.6,PIPE],[23,.68,NAVY]]);
      for(let k=0;k<9;k++) {
        beam(PIPE,radial(8,8.8,NINE*k),radial(13,3.2,NINE*k+.4),scale*1.58,scale*1.38);
      }
    }
    const teeth = close ? 18 : 9;
    for(let j=0;j<teeth;j++) {
      const t=j*2*Math.PI/teeth;
      if(damaged && (t<.27 || t>5.04)) {
        beam(PIPE,radial(3,23,t),radial(28+12*Math.sin(j),35,t+.15),2.7,3.5,{endWidth:.86,endHeight:1.3});
        continue;
      }
      const w=(j%3===0 ? 4.15 : 2.4)*scale;
      beam(j%3===0 ? NAVY : CHAR,radial(3,24.3,t),radial(34,29.1,t),w,w,{endWidth:w*1.3,endHeight:w*1.32,cap:PIPE});
      if(close) {
        beam(j===5 ? RUST : PIPE,radial(14,14.6,t),radial(33,23,t+.16),1.4*scale,1.37*scale);
        if (j%3===0) beam(CHAR,radial(39,29,t),radial(39,23.7,t),1.3*scale,2.27*scale);
      }
    }
  });
  // Shielding around the crew arch. Keep it clear above the navigation axis.
  beam(CHAR,[-247,53,-111],[-247,67,-39],23,15,{cut:.34,edge:PIPE});
  beam(NAVY,[-248,67,-39],[-248,59,69],25,12,bevel);
  for(const z of [-105,42]) {
    beam(NAVY,[-247,-40,z],[-246,50,z],18,17,bevel);
    const n=z<0 ? 1 : -1;
    light(WHITE,[-258,6,z+n*4],[-258,30,z+n*4],1.7,2);
    if(mid) {
      beam(PIPE,[-255,-34,z+n*7],[-255,47,z+n*7],4,4);
      beam(BONE,[-259,34,z+n*6],[-259,48,z+n*6],3,3);
      light(AMBER,[-258,-34,z+n*5],[-258,-25,z+n*5],2,2,3);
    }
  }
  if(close) {
    for(const z of [-68,-45,-22,1]) {
      beam(CHAR,[-253,60,z],[-253,51,z],5,4);
      light(WHITE,[-256,49,z-5],[-256,49,z+5],3,2);
    }
    yard.cable(PIPE,[-255,51,-57],[-246,48,-95],[0,-8,0],1.2);
  }
}

// Armour follows the two halves of the sheared spine. The narrow flank
// shows the exposed service galleries against vacuum. The broad flank
// carries the magazines and the long tripartite lance.
function strakes(yard) {
  const { beam,plate,light,cable,mid,close } = yard;
  for (const [a,b] of [[-245,-51],[32,257]]) {
    const aft=a<0, x=(a+b)/2, dx=b-a;
    beam(PIPE,[a,-9,78],[b,-6,78],73,54,bevel);
    beam(CHAR,[a,12,70],[b,20,73],62,42,{cut:.51,edge:NAVY});
    beam(CHAR,[a,-24,-118],[b,-24,-118],16,26,{cut:.42,edge:PIPE});
    beam(NAVY,[a,30,-116],[b,36,-116],16,21,{cut:.45,edge:CHAR});
    beam(PIPE,[a,-1,-116],[b,3,-116],12,28);
    beam(NAVY,[a,-55,-74],[b,-59,-72],31,16,{cut:.33,edge:PIPE});
    beam(CHAR,[a,-62,4],[b,-62,28],36,21,{cut:.6,edge:PIPE});
    // A stepped chine, armour skirt and two longitudinal water jackets.
    beam(CHAR,[a,34,57],[b,44,57],43,16,bevel);
    beam(NAVY,[a,9,117],[b,13,117],18,26,bevel);
    beam(PIPE,[a,-16,112],[b,-15,112],14,19);
    beam(NAVY,[a,-36,88],[b,-35,72],57,17,bevel);
    beam(PIPE,[a,-50,49],[b,-52,49],32,23,bevel);
    if(!mid) {
      beam(BONE,[a,-8,54],[b,-4,54],34,61,bevel);
      beam(BONE,[a,22,-116],[b,28,-116],18,16);
      beam(CHAR,[a,32,78],[b,42,93],32,29);
      continue;
    }
    beam(CHAR,[a,8,-121],[b,8,-121],3.6,26);
    beam(RUST,[a,-14,-123],[b,-14,-123],3.5,4);
    beam(PIPE,[a,14,98],[b,23,97],13,28,bevel);
    beam(PIPE,[a,-51,17],[b,-51,19],17,16,bevel);
    beam(PIPE,[a,-18,40],[b,-18,40],8,32);
    if(close) {
      for(const y of [-33,-19,14]) {
        beam(RUST,[a,y,38],[b,y+2,38],2.9,3.4);
        beam(PIPE,[a,y,-120],[b,y,-121],4.2,3.5);
      }
      for(const k of [0,1,2,3]) {
        const z=37+k*17;
        cable(k%2 ? CHAR : PIPE,[a,-38,z],[b,-35,z],[0,-(12+4*k),k*4],2.5,12);
      }
    }
    // Offset the side armour as overlapping, tapered shields.
    for(let j=0;j<6;j++) {
      const left=a+j*dx/6, right=left+dx/6-.7;
      const t=(left+right)/2, w=right-left, h=(j===2?11:0)+(aft ? 0 : 9);
      const m=(j===1 || j===4) ? BONE : NAVY;
      if(!(aft && j===5)) {
        beam(m,[left,27+h,68],[right,35+h,69],28,17,{cut:.29,edge:CHAR,endWidth:21,endHeight:20,cap:PIPE});
        beam(j===2 ? BONE : CHAR,[left,26+h,87],[right+6,42+h,93],14,12,{endWidth:4,endHeight:5,cap:PIPE});
        beam(CHAR,[left,14,97],[right,34+h,86],9,12,{cut:.25,edge:PIPE});
        beam(m,[left,-28,109],[right,-14,117],12,18,{endWidth:8,endHeight:14,cut:.32,edge:NAVY});
      }
      beam(m,[left,-32,-119],[right,-27,-119],11,18,{cut:.28,endHeight:14,edge:CHAR});
      if(!(j===0 && !aft)) {
        plate(j===1?BONE:NAVY,[t,33,-118],w,17,14,{cut:.23,cap:PIPE,edge:CHAR});
        beam(PIPE,[left+2,25,-120],[right,45,-120],9,7);
        beam(m,[left+1,1,-114],[left+9,40,-116],7,12,{cut:.26,edge:PIPE});
      }
      if (j===2 || j===4 || !aft && j===0) {
        light(WHITE,[t-9,45+h,69],[t+7,47+h,69],1.8,1.3,1);
        light(AMBER,[t-14,-7,120],[t+5,-7,120],1.6,1.2,1);
      }
      if(!close) continue;
      plate(NAVY,[left+6,22,114],6.2,19,16,bevel);
      beam(CABIN,[left,7,125.4],[right,11,125.4],.97,9);
      beam(PIPE,[left,-27,112],[left+9,15,106],6,12,bevel);
      beam(PIPE,[left,35,57],[right,47,57],6,6);
      beam(RUST,[left+6,33+h,58],[left+6,39+h,75],2.6,3.5);
      beam(CHAR,[left+4,40+h,77],[left+6,54+h,94],4,6,{endWidth:1,endHeight:1});
      if(j!==3) beam(NAVY,[t,34,-115],[t-7,58,-118],5,5,{endWidth:1.24,endHeight:1.1});
      light(j===2 ? AMBER : WHITE,[left+3,6,-123.2],[right-9,6,-123.2],.98,1.2,1);
    }
    if(aft) {
      beam(CHAR,[x,8,94],[b+11,37,117],13,29,{endWidth:2,endHeight:4,cap:RUST});
      beam(PIPE,[x,-4,76],[b+24,3,99],19,19,{endWidth:3,endHeight:8,cut:.34});
      beam(BONE,[x,39,55],[b+15,54,44],11,16,{endWidth:1.8,endHeight:4.1});
    } else {
      beam(NAVY,[a-22,-37,81],[x,-32,83],4,9,{endWidth:29,endHeight:13,cut:.3,edge:PIPE});
      beam(PIPE,[a-17,23,58],[x-17,22,66],3.6,7.4,{endWidth:17,endHeight:21});
    }
  }
  // Three stepped tines run past the prow. Each resolves at every LOD.
  beam(NAVY,[226,13,77],[301.5,0,61],62,67,{cut:.55,edge:CHAR,endWidth:9,endHeight:16,cap:PIPE});
  plate(CABIN,[301.5,0,61],5,14,7);
  beam(BONE,[232,30,53],[298,23,44],18,38,{cut:.33,edge:NAVY,endWidth:8,endHeight:3,cap:PIPE});
  beam(CHAR,[249,-30,66],[288,-31,51],31,31,{cut:.21,endWidth:10,endHeight:3});
  beam(CHAR,[214,-21,-114],[289,-6,-110],17,33,{cut:.2,endWidth:5,endHeight:4,edge:PIPE});
  beam(NAVY,[226,37,-113],[301,12,-115],22,27,{cut:.38,edge:BONE,endWidth:6,endHeight:3});
  light(WHITE,[284,16,-111],[296,13,-111],1.5,1.8);
  if(mid) {
    beam(PIPE,[244,27,74],[286,9,70],13,20,bevel);
    beam(BONE,[258,16,73],[288,4,65],6,13,{cut:.3,edge:CHAR,endHeight:6});
    beam(CHAR,[214,25,78],[283,55,76],15,22,{cut:.38,edge:PIPE,endHeight:3,endWidth:4});
    beam(NAVY,[221,36,94],[266,65,106],12,19,{cut:.31,endHeight:2,endWidth:6});
    beam(PIPE,[219,-13,95],[291,14,98],15,13,{endWidth:3,endHeight:4});
    light(AMBER,[281,25,44],[293,24,44],2.2,2.6,2);
  }
}

// Nine hours of distress pings rendered as a broken chronometer above the bridge.
function bridge(yard) {
  const { beam,light,lathe,mid,close,plate,cable }=yard;
  const z=-14;
  const spindle=[124.27,122,-5.74];
  beam(CHAR,[120,45,48],[169,80,z],44,27,bevel);
  beam(NAVY,[133,45,-111],[192,79,z],36,17,{cut:.32,edge:PIPE});
  beam(NAVY,[144,55,52],[202,83,-3],31,22,bevel);
  beam(PIPE,[118,74,z],[212,84,z],49,13,bevel);
  beam(NAVY,[108,85,z],[233,95,z],31,16,{cut:.33,edge:CHAR,endWidth:13,endHeight:5});
  beam(CHAR,[143,84,z],[197,90,z],71,9,bevel);
  beam(BONE,[133,91,z],[189,97,z],61,7,{cut:.47,edge:CHAR,endWidth:78,endHeight:5});
  beam(CHAR,[110,89,z],[139,100,z],30,14,bevel);
  beam(CHAR,[124,95,-6],[124,104,-6],9,10,{cut:.32,edge:PIPE});
  light(AMBER,[144,91,-49],[177,95,-49],1.25,1.32,1);
  if(mid) {
    for (const s of [-1,1]) {
      beam(CABIN,[144,89,z+s*33],[191,94,z+s*35],4,6,{cut:.4,edge:CHAR});
      beam(CHAR,[146,98,z+s*22],[218,114,z+s*16],11,7,{cut:.35,endWidth:2,endHeight:2});
      beam(PIPE,[143,99,z+s*21],[149,131,z+s*29],4.4,5,{endWidth:1.1,endHeight:1.7});
      beam(CHAR,[153,96,z+s*19],[166,140,z+s*26],7,8,{endWidth:.9,endHeight:2});
      beam(BONE,[173,98,z+s*13],[177,114,z+s*16],6,4,{cut:.25});
      light(WHITE,[172,90,z+s*36],[190,92,z+s*36],1.6,1.7,1);
      light(WHITE,[205,95,z+s*11],[220,96,z+s*8],1.9,1.3);
    }
    beam(PIPE,[141,97,z],[177,108,z],24,9,bevel);
    plate(CHAR,[165,109,z],13,8,16,bevel);
    light(AMBER,[163,139.6,z+26],[166,140,z+26],1.4,1.5,3);
  }
  const clock = (t,r,x=0)=>[spindle[0]+x,spindle[1]+Math.cos(t)*r,spindle[2]+Math.sin(t)*r];
  lathe(spindle,[1,0,0],[[-3,17],[-3,20,BONE],[2,20,PIPE],[3,19,NAVY],[3,17,BONE],[-3,17,CHAR]],mid ? 27 : 14);
  for(let i=0;i<9;i++) {
    const angle=i*NINE;
    if (mid) beam(CHAR,clock(angle,14.3),clock(angle,i===0 ? 26 : 23),9,4.4,{endWidth:4.8,endHeight:2});
    light(AMBER,clock(angle,16.2,-4.8),clock(angle,19.2,-4.8),2.35,2.2);
    if (close) {
      beam(PIPE,clock(angle,16.2),clock(angle+.31,8.6),2.6,1.4,{endWidth:1.6,endHeight:1});
      light(AMBER,clock(angle,16.3,4.7),clock(angle,19,4.7),1.45,1.7);
    }
  }
  if(!close) return;
  lathe(spindle,[1,0,0],[[-3,10],[-3,11.7,RUST],[2,11.7,CHAR],[2,10,PIPE],[-3,10,NAVY]],24);
  beam(BONE,[124,122,-5.74],[120,137,-5.74],2.1,1.4);
  beam(NAVY,[124,122,-5.74],[120,118,-17],2.4,1.8);
  lathe(spindle,[1,0,0],[[-5.9,.5],[-5.9,3.9,PIPE],[-3,5.6,BONE],[3,5.6,NAVY],[3,.6,PIPE]],15);
  beam(RUST,[124,104,-7],[124,117,-7],1.76,1.44);
  beam(PIPE,[124,104,-4],[124,119,-4],1.23,1.41);
  for(const s of [-1,1]) {
    beam(PIPE,[108,88,z+s*13],[119,88,z+s*17],5,12,{cut:.23,edge:CHAR});
    beam(BONE,[97,88,z+s*9],[142,82,z+s*34],6,7,{cut:.32,edge:NAVY});
    beam(CHAR,[103,78,z+s*5],[152,77,z+s*24],4,9);
    light(WHITE,[102.8,91,z+s*2],[102.8,91,z+s*12],1.42,1.55,1);
    plate(CABIN,[105.9,86,z+s*6.5],8,11,11,bevel);
  }
  for(const s of [-1,1]) {
    cable(CHAR,[143,130,z+s*29],[85,51,z+s*62],[0,-21,0],.66,12);
    cable(PIPE,[166,138,z+s*26],[228,55,z+s*58],[0,-17,0],.8,12);
    cable(RUST,[166,134,z+s*26],[128,122,-5.7],[0,-9,0],.55,8);
    beam(CHAR,[154,105,z+s*22],[170,119,z+s*24],3,3);
    beam(PIPE,[175,112,z+s*15],[196,107,z+s*23],2.8,2.7);
  }
}

export function cruiser(yard) {
  nozzles(yard);
  strakes(yard);
  bridge(yard);
}
