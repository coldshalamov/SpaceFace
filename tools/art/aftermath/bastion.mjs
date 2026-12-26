// A pair of Bastion mounts from the same broadside. On the first,
// cartridge 13 cooked off inside the port tube. The other still grips
// its torn overhead rail, with a whole belt of unfired ammunition.
import { V } from '../cathedral/yard.mjs';
import { HULL, VENT, STEEL, LIFT, OXIDE, ENAMEL, VOID, CAUTION, CHALK, HOT, ALARM, NO13 } from './paint.mjs';

const X=[1,0,0], Y=[0,1,0], Z=[0,0,1];
const full=[0,0,1,1];
const profile=(end,m)=>[[0,.41],[.34,.48,STEEL],[.49,.52,HULL],[1.7,.52,m],
  [1.82,.45,STEEL],[1.82,.32,VOID],[end-.44,.29,STEEL],[end-.39,.36,OXIDE],[end,.36,HULL]];

function barrel(g,x,y,z,end,split) {
  const { beam, lathe }=g;
  const start=V(x,y,z);
  lathe(start,X,profile(end,split?OXIDE:HULL),10);
  for(const l of [.72,1.3]) lathe(start,X,[[l,.51],[l,.59,STEEL],[l+.12,.59,HULL],[l+.12,.51,STEEL]],10);
  beam(HULL,[x+.2,y+.44,z],[x+2.87,y+.37,z],.22,.22,{endHeight:.09,cap:STEEL});
  if(split) {
    // Strips peel out from the *inside*. Different lengths, bent
    // trajectories and a cold gap distinguish it from a hot muzzle.
    lathe(start,X,[[end,.36],[end,.17,STEEL],[end-1.1,.17,VOID]],10);
    for (let i=0;i<9;i++) {
      const a=i*2*Math.PI/9, dir=V(0,Math.cos(a),Math.sin(a));
      const p=(l,r)=>start.clone().add(V(l,0,0)).addScaledVector(dir,r);
      const root=p(end-.21,.3), bend=p(end+.29,.4+.16*(i%2)), tip=p(end+.48+.51*((i*7)%5)/2,.65+.14*(i%4));
      beam(i%2 ? STEEL:HULL,root,bend,.245,.112,{up:dir,open:true});
      beam(i%2 ? STEEL:OXIDE,bend,tip,.245,.112,{up:dir,endWidth:.018,endHeight:.023,cap:STEEL});
    }
  } else {
    lathe(start,X,[[end-.02,.35],[end+.16,.48,STEEL],[end+.76,.48,HULL],
      [end+.84,.4,STEEL],[end+.84,.265,VOID],[end-.24,.21,VOID]],10);
    for(const s of [-1,1]) for(let i=0;i<3;i++) {
      beam(VOID,[x+end+.23+.16*i,y-.14,z+s*.45],[x+end+.3+.16*i,y+.14,z+s*.45],.068,.085);
    }
  }
}

export function battery(g) {
  const {beam,plate,lathe,cable}=g;
  const ring=V(-4.12,0,0);
  lathe(ring,Y,[[.34,2.07],[.34,3.06,HULL],[.19,3.22,STEEL],[-.25,3.22,HULL],
    [-.45,3.07,OXIDE],[-.45,2.37,VENT],[.34,2.07,VOID]],20);
  for(let i=0;i<16;i++) {
    const a=Math.PI*i/8, w=V(Math.sin(a),0,Math.cos(a));
    const p=(r,y)=>V(-4.12,y,0).addScaledVector(w,r);
    if(i%5!==2) beam(i===7 ? CHALK:HULL,p(2.76,-.08),p(3.31,-.08),.64,.42,{edge:STEEL,cut:.35});
    if(i%4===3) continue;
    const y=-.82-(i*11%7)*.36;
    const elbow=p(2.7,-.77);
    beam(VENT,p(2.7,-.23),elbow,.36,.57,{up:w,open:true});
    beam(i%3===1?STEEL:OXIDE,elbow,p(3.23+.19*(i%3),y).add(V(.38,0,-.28)),.57,.19,
      {up:w,endHeight:.067,endWidth:i%3===0?.39:.042,cap:STEEL});
  }
  for(let j=0;j<3;j++) {
    cable(j===0?OXIDE:VOID,[-6.81,-.13,j*.19+.76],[-3.96,-.19,1.46+j*.34],
      [-.28,-2.61+j*.44,1.03],.108-j*.019,6);
  }
  // Splayed armour panels around an open chain bed. The external cheek
  // is peeled away on the hit side, revealing the trunnion behind it.
  beam(VENT,[-7.53,1.27,0],[-.87,1.27,0],4.08,2.16,{cut:.31,edge:HULL,cap:VOID});
  beam(HULL,[-7.96,1.62,0],[-3.46,1.62,0],4.67,2.31,
    {endWidth:5.03,endHeight:2.6,cut:.29,edge:STEEL,cap:VENT,uv:full});
  beam(OXIDE,[-7.43,1.62,0],[-6.94,1.62,0],4.86,2.46,{cut:.29,edge:OXIDE,open:true});
  beam(HULL,[-3.31,2.4,.64],[-.38,2.23,.64],3.28,.86,
    {endHeight:.34,cut:.28,edge:STEEL,cap:STEEL});
  plate(NO13,[-5.2,2.951,0],1.61,.086,.96,{uv:full});
  plate(VENT,[-7.14,2.84,.46],1.14,.126,2.75,{cut:.14});
  beam(HULL,[-6.28,3.03,1.41],[-3.39,3.03,1.41],.7,.54,{cut:.25,cap:ALARM,edge:STEEL});
  lathe([-1.68,1.29,-2.28],Z,[[-.21,.24],[-.21,.67,STEEL],[-.06,.89,HULL],[.39,.89,VENT]],14);
  for(const s of [-1,1]) {
    const z=2.36*s;
    beam(s===1?OXIDE:HULL,[-6.85,1.35,z],[-3.59,1.44,z],.34,1.91,{endHeight:2,cut:.21,edge:STEEL});
    beam(CHALK,[-6.34,1.35,1.04*z],[-5.96,1.35,1.04*z],.293,1.94,{open:true});
    if(s>0) {
      beam(HULL,[-3.41,1.42,z],[-.2,1.36,z-.39],.55,2,{endHeight:1.44,cut:.27,edge:STEEL});
      beam(CAUTION,[-3.37,.79,z+.262],[-.76,.76,z-.045],.104,.28);
    } else {
      for(let j=0;j<5;j++) {
        const x=-3.15+.58*j;
        beam(j%2?STEEL:HULL,[x,1.86,-1.55],[x+.21*j,2.6+.57*(j%2),-2.36-.28*(j%3)],
          .46,.17,{endWidth:.057,endHeight:.065,cap:STEEL});
      }
      beam(OXIDE,[-.82,.98,z],[-.07,.43,-3.28],.85,.27,{endHeight:.12,endWidth:.38});
      cable(VOID,[-3.42,2.05,z],[-.43,1.52,z],[.25,-.47,-1.11],.074,6);
    }
  }
  beam(HULL,[-1.36,1.43,0],[.14,1.43,0],3.14,1.62,{cut:.23,edge:STEEL,cap:VENT});
  barrel(g,-.12,1.48,.782,7.28,false);
  barrel(g,-.12,1.48,-.814,3.68,true);
}

export function truss(g) {
  const {beam,lathe,cable,plate}=g;
  // Two distinct planes of broken plating attach this gun to the parent.
  beam(VENT,[-12.02,-1.44,0],[9,-1.44,0],2.76,1.84,{cap:VOID,cut:.24,edge:HULL});
  for(const s of [-1,1]) {
    const z=s*1.7;
    for(const y of [-.5,-2.47]) {
      beam(HULL,[9.3,y,z],[-11.2,y,z],.48,.41,{cut:.24,edge:STEEL});
      beam(y> -1?OXIDE:STEEL,[-11.2,y,z],[-13.1+s*(y> -1?-.9:.51),y-.63,z*1.37],.48,.4,{endWidth:.092,endHeight:.08});
    }
    for(let j=0;j<7;j++) {
      const x=8.44-j*2.91;
      beam(j%3===0?STEEL:HULL,[x,-2.46,z],[x-2.83,-.5,z],.4,.21);
      beam(HULL,[x,-.46,z],[x,-2.48,z],.32,.34);
    }
    for(let j=0;j<3;j++) {
      const x=8.97-j*1.68;
      beam(OXIDE,[x,-.56,z],[x+2.22,-1.34-j*.49,z*1.5],.64,.36,{endWidth:.17,endHeight:.11});
    }
  }
  beam(HULL,[-10.75,-.27,0],[-2.91,-.27,0],3.68,.51,{cut:.28,edge:STEEL,cap:VENT});
  plate(CAUTION,[-7.08,.056,.9],6.81,.174,.66);
  plate(LIFT,[-4.2,.12,-.54],1.64,.24,1.65);
  cable(VOID,[-10.9,-1.8,-1.42],[-4.98,-2.47,-1.58],[.4,-1.32,-.57],.17,8);
  // An uninterrupted ammunition belt follows the track into the breech.
  for(let j=0;j<10;j++) {
    const x=-7.73+.79*j;
    beam(HULL,[x,.36,-1.61],[x,.41,.19],.65,.54,{cut:.48,endWidth:.4,endHeight:.36,cap:STEEL});
    beam(OXIDE,[x,.366,-1.51],[x,.37,-1.32],.68,.56);
  }
  lathe([3.47,-.43,0],Y,[[.96,1.43],[.96,2.43,HULL],[.77,2.57,STEEL],[0,2.57,VENT],[0,2.15,OXIDE]],16);
  beam(HULL,[-1.72,1.65,0],[5.17,1.65,0],3.8,2.55,{cut:.36,edge:STEEL,cap:VENT});
  beam(OXIDE,[.37,1.65,0],[1.06,1.65,0],3.86,2.63,{cut:.36,edge:OXIDE,open:true});
  plate(NO13,[2.78,2.959,0],2.3,.12,1.32);
  for(const s of [-1,1]) {
    beam(HULL,[1.24,1.52,2.02*s],[5.91,1.52,1.76*s],.47,2.06,
      {endHeight:1.28,cut:.23,edge:STEEL,cap:OXIDE});
    beam(STEEL,[.52,3,1.07*s],[3.92,3.23,1.07*s],.26,.41,{cap:s===1?HOT:VOID});
    barrel(g,5.06,1.67,.81*s,s>0?8.1:7.39,false);
  }
}
