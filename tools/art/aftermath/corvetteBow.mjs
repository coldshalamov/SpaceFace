// The forward half of Bastion 13. Local +X is the ram and +Y is the
// weather deck. The exposed magazine runs back under the signal bridge.
import { V } from '../cathedral/yard.mjs';
import { HULL, VENT, STEEL, LIFT, OXIDE, ENAMEL, VOID, GLASS, CAUTION, CHALK, ARC, HOT, ALARM, NO13, MARK } from './paint.mjs';

const X=[1,0,0], Y=[0,1,0], up=V(...Y), full=[0,0,1,1], bone=[.02,.04,.78,.39];
const sides=[-1,1];
const mix=(a,b,t)=>a.clone().lerp(b,t);

// Each station describes one half of the hull, from the keel up to
// the gun deck. Forward of the last turret the stem rakes both ways.
function station(x,s) {
  const w=x<18 ? 18.55-(x+31)*.133 : 12.033-(x-18)*.444;
  const rise=Math.max(0,(x-36)/8.45);
  const fall=Math.max(0,(x-23)/21.45);
  const bottom=-9.15+2.45*rise, top=2.53-7.92*fall*fall;
  const at=(v,f)=>V(x,bottom+v*(top-bottom),s*w*f);
  return [at(0,0),at(0,.78),at(.22,1),at(.29,1),at(.58,.917),
    at(.63,.894),at(.823,.889),at(1,.676),at(1,0)];
}

// Relief armour on a ruled surface. The dark line between two courses
// is the pressure hull. Cut faces catch the sun as the pilot flies by.
function scute({quad},m,a,b,c,d,normal,depth,uv) {
  const rim=[a,b,c,d];
  const lid=rim.map(p=>p.clone().addScaledVector(normal,depth));
  quad(m,...lid,uv,normal);
  for(let i=0;i<4;i++) {
    const j=(i+1)%4;
    quad(i===0?STEEL:HULL,rim[i],rim[j],lid[j],lid[i],null,
      rim[i].clone().sub(rim[(i+3)%4]));
  }
}

function shell(g,s) {
  const {quad,beam}=g;
  const outside=V(0,0,s);
  const stations=[-31,-22,-12,-3,6,18,23,30,36,40,44.45];
  for(let j=1;j<stations.length;j++) {
    const x=stations[j-1], end=stations[j];
    const a=station(x,s), b=station(end,s);
    const finishes=[HULL,HULL,STEEL,VOID,VENT,HULL,VOID,HULL];
    for(let i=0;i<8;i++) {
      const out=i===0?V(0,-1,0):i>=6?up:outside;
      const m=i===3&&j===3&&s<0?VENT:finishes[i];
      quad(m,a[i],b[i],b[i+1],a[i+1],null,out);
    }
    if(j===1||j===stations.length-1) {
      const rim=j===1?a:b, normal=V(j===1?-1:1,0,0);
      for(let i=1;i<7;i++) {
        const p=rim[i], q=rim[i+1];
        quad(j===1?VOID:STEEL,V(p.x,p.y,0),p,q,V(q.x,q.y,0),null,normal);
      }
    }
    if(x>=40) continue;
    // Stagger the broadside seams and carry the identification bars
    // over the chine. A missing lower tile exposes the port feed lines.
    const tile=(i,from,to,m,lift,uv,skew=0)=>{
      const at=(k,t)=>mix(a[k],b[k],t);
      const norm=i===6?V(0,.86,s*.51):outside;
      scute(g,m,at(i+1,from+skew),at(i+1,to+skew),at(i,to),at(i,from),norm,lift,uv);
    };
    const offset=s>0?.07:0;
    if(j===5) {
      tile(3,.014,.3+offset,HULL,.37);
      tile(3,.32+offset,.64+offset,OXIDE,.37,full,.06);
      tile(3,.68+offset,.748+offset,CHALK,.37,null,.06);
      tile(3,.782+offset,.985,HULL,.37,null,.01);
    } else if(j!==3||s>0) tile(3,.016,.981,HULL,j===2?.51:.33);
    if(j===5||j===7) {
      const t=(j===5?.34:.28)+offset;
      tile(6,.017,t-.03,HULL,.21);
      tile(6,t,t+.38,OXIDE,.24,full,.03);
      tile(6,t+.42,t+.51,CHALK,.25,null,.03);
      tile(6,t+.55,.977,HULL,.21);
    } else tile(6,.014,.978,j===1&&s>0?OXIDE:HULL,.26,j%2?full:null);
    if(j<=8) {
      const p=mix(a[6],a[7],.85), q=mix(b[6],b[7],.85);
      beam(j===5?HULL:ENAMEL,p.add(V(0,.27,0)),q.add(V(0,.27,0)),.55,.24,
        {uv:bone,cap:HULL});
    }
    // Sacrificial rails running along the lower chine.
    beam(j===4?OXIDE:HULL,a[2],b[2],.65,.79,{edge:STEEL,cut:.22});
  }
  for(let i=0;i<2;i++) {
    const a=station(-12,s)[3], b=station(-3,s)[3];
    const delta=V(0,.97+i*1.13,s*(.12-.27*i));
    beam(i===0?STEEL:OXIDE,a.add(delta),b.add(delta),.38,.38);
  }
  if(s<0) {
    g.cable(VOID,[-12,-2.81,-14.96],[-3,-4.12,-13.9],[.49,-3.04,-2.57],.27,7);
    beam(HULL,[-11.88,-2.46,-15.05],[-8.1,-3.15,-18.59],.48,1.87,
      {endHeight:.34,endWidth:.17,cap:STEEL,edge:STEEL,cut:.22});
  }
}

// Tapered eight-sided castings, with separate bevels on the nose and
// back. Use the same tooling on both the gun shields and conning tower.
function casting({quad},rows,cap=HULL) {
  let prev;
  for(const [y,a,b,w,m] of rows) {
    const d=Math.min((b-a)*.26,w*.68);
    const ring=[V(a,y,-w*.67),V(a+d*.48,y,-w),V(b-d,y,-w),V(b,y,-w*.62),
      V(b,y,w*.62),V(b-d,y,w),V(a+d*.48,y,w),V(a,y,w*.67)];
    if(!prev) for(let i=0;i<3;i++) quad(VOID,ring[i],ring[i+1],ring[6-i],ring[7-i],null,V(0,-1,0));
    if(prev) for(let i=0;i<8;i++) {
      const k=(i+1)%8;
      quad(m,ring[i],ring[k],prev[k],prev[i],m===ENAMEL?bone:null,
        ring[i].clone().add(ring[k]).sub(V(a+b,2*y,0)));
    }
    prev=ring;
  }
  for(let i=0;i<3;i++) quad(cap,prev[i],prev[i+1],prev[6-i],prev[7-i],null,up);
}

function battery(g,x,y,upper) {
  const {lathe,beam,plate}=g;
  const hub=V(x,y,0);
  lathe(hub,Y,[[-.42,5.96],[.45,5.96,HULL],[.78,5.61,STEEL],
    [.78,5.19,OXIDE],[1.38,5.19,VENT],[1.54,5.42,HULL],[1.54,3.14,VOID]],16);
  casting(g,[
    [y+1.4,x-6.82,x+6.46,4.99],
    [y+1.72,x-7.12,x+6.6,5.07,STEEL],
    [y+3.14,x-7.12,x+6.6,5.07,HULL],
    [y+5.21,x-5.81,x+5.16,3.8,HULL],
    [y+5.41,x-5.52,x+4.92,3.6,STEEL],
  ]);
  plate(VENT,[x-3.68,y+5.46,0],2.23,.18,5.1);
  plate(upper?OXIDE:ENAMEL,[x-1.07,y+5.47,0],1.98,.23,7.16,{uv:bone});
  plate(CHALK,[x+.25,y+5.46,0],.34,.21,7.18);
  plate(upper?MARK:LIFT,[x+2.39,y+5.53,-.38],2.7,.28,2.46);
  beam(VOID,[x+4.14,y+3.12,0],[x+7.18,y+3.12,0],6.28,3.36,{cut:.27,edge:STEEL});
  for(const s of sides) {
    const z=1.47*s;
    beam(HULL,[x+1.36,y+3.29,s*4.49],[x+7.48,y+2.97,s*3.2],1.11,3.07,
      {cut:.26,edge:STEEL,cap:OXIDE,endHeight:1.72});
    beam(OXIDE,[x-1.11,y+3.11,s*4.98],[x-1.11,y+5.43,s*3.52],2,.37,
      {up:V(0,0,s),cap:STEEL});
    beam(HULL,[x+1.56,y+5.33,2.79*s],[x+5.68,y+5.06,2.79*s],.64,.57,
      {cut:.24,edge:STEEL,cap:upper&&s<0?ALARM:VOID});
    const start=V(x+6.68,y+3.11,z), split=upper&&s>0;
    const end=split?9.89:upper?14.07:14.94;
    lathe(start,X,[[.09,1.07],[1.27,1.07,HULL],[1.49,.9,STEEL],[4.2,.9,HULL],
      [4.77,.74,OXIDE],[4.77,.55,VOID],[end-.99,.53,STEEL],[end-.74,.68,HULL],
      [end,.68,split?OXIDE:HULL],[end,.36,STEEL],[end-1.36,.33,VOID]],10);
    beam(HULL,[x+7.81,y+4.05,z],[x+13.61,y+3.67,z],.56,.46,{endHeight:.18,cap:STEEL});
    if(split) for(let i=0;i<6;i++) {
      const angle=i*Math.PI/3, u=V(0,Math.cos(angle),Math.sin(angle));
      const root=start.clone().add(V(end-.22,0,0)).addScaledVector(u,.54);
      beam(i%2?STEEL:HULL,root,root.clone().add(V(1.08+.67*(i%3),0,0)).addScaledVector(u,.49+i*.13),
        .56,.19,{up:u,endWidth:.087,endHeight:.091,cap:STEEL});
    }
  }
}

// The two small beam guns sit in the thickest belt, on either side of
// the ammunition hoist. Their muzzles set the width of the whole wreck.
function broadside(g,s) {
  const {beam,lathe}=g;
  beam(VENT,[-31.43,-3.1,17.42*s],[-9.9,-3.1,15.24*s],5.34,5.48,
    {cut:.31,cap:VOID,edge:HULL});
  beam(HULL,[-31.71,-2.86,19.44*s],[-23.38,-2.86,19.44*s],2.98,6.18,
    {cut:.29,cap:VENT,edge:STEEL});
  beam(HULL,[-18.34,-2.78,19.44*s],[-9.41,-2.78,16.82*s],3.09,5.84,
    {endHeight:4.36,cut:.29,cap:STEEL,edge:STEEL});
  beam(OXIDE,[-29.9,-2.86,19.44*s],[-27.71,-2.86,19.44*s],3.24,6.43,
    {cut:.29,edge:OXIDE,cap:STEEL});
  beam(CHALK,[-27.36,-2.86,19.44*s],[-26.87,-2.86,19.44*s],3.22,6.38,{cut:.29});
  beam(HULL,[-20.78,-2.04,16.41*s],[-20.78,-2.04,22.57*s],8.94,5.61,
    {endWidth:6.42,endHeight:4.11,cut:.4,cap:VOID,edge:STEEL});
  lathe([-20.78,-1.91,22.35*s],[0,0,s],[[0,1.74],[.72,1.57,HULL],[.72,.94,STEEL],
    [1.64,.94,OXIDE],[1.85,.68,STEEL],[3.63,.68,HULL],[4.176,.77,STEEL],
    [4.176,.37,HULL],[3.38,.36,VOID]],10);
  beam(VENT,[-20.78,.62,16.6*s],[-20.78,.27,21.26*s],4.3,.58,{endWidth:3.51,cap:STEEL});
  const mark=(t,dy)=>V(-17.46+5.93*t,-2.62+dy,(20.69-1.745*t)*s);
  const l=s>0?0:1, r=1-l;
  scute(g,NO13,mark(l,1.39),mark(r,1.39),mark(r,-1.39),mark(l,-1.39),V(0,0,s),.23,full);
  // Oblique fasteners hook the belt over the weather deck.
  for(const x of [-30.4,-26.77,-16.58,-12.94]) {
    const w=station(x,s)[2].z;
    beam(HULL,[x,2.32,w*.59],[x+.92,-.51,w*1.098],1.21,1.49,
      {cut:.22,edge:STEEL,endHeight:.78,cap:STEEL});
  }
  // Flush hatches on the shoulder lead down to the broadside gun.
  beam(VOID,[-25.01,2.51,s*10.01],[-17.3,2.51,s*9.64],3.63,.39,{endWidth:2.89});
  beam(s<0?LIFT:VENT,[-24.58,2.68,s*10],[-21.22,2.68,s*9.84],2.98,.33);
  beam(VENT,[-20.96,2.68,s*9.77],[-17.64,2.68,s*9.63],2.54,.32);
  beam(HULL,[-10.93,2.65,8.48*s],[4.79,2.59,7.32*s],2.48,.96,
    {edge:STEEL,cut:.29,cap:VENT,endWidth:1.68,endHeight:.66});
  for(let i=0;i<3;i++) {
    const x=-9.12+i*4.3, z=(8.31-i*.31)*s;
    beam(i===1?VENT:HULL,[x,3.13,z],[x+3.73,3.07,z-.29*s],1.42,.25,{endWidth:1.08});
  }
  beam(HULL,[-28.48,-9.19,10.48*s],[15.86,-9.12,6.31*s],2.44,1.32,
    {cut:.34,edge:STEEL,cap:VENT,endWidth:1.76,endHeight:.72});
  // Belly doors in the shadow of the magazine. One is jammed on
  // its runner, so the feed grating is visible from below the breach.
  beam(VENT,[-28.21,-9.14,s*4.18],[-11.04,-9.14,s*3.39],7.58,.58,
    {endWidth:5.91,cap:STEEL});
  beam(HULL,[s<0?-23.22:-28.56,-9.51,s*4.13],[-10.41,-9.51,3.35*s],7.69,.8,
    {endWidth:6.37,cut:.29,edge:STEEL,cap:OXIDE});
  beam(OXIDE,[-15.53,-9.98,s*3.71],[-13.47,-9.98,s*3.58],6.16,.24);
  beam(CHALK,[-13.06,-9.98,s*3.56],[-12.63,-9.98,s*3.54],6.14,.21);
}

function citadel(g) {
  const {beam,plate,quad}=g;
  casting(g,[[2.22,-33.88,-2.84,8.66],[3.73,-34.18,-3.11,8.58,HULL],
    [4.15,-34.31,-3.55,8.56,STEEL],[6.25,-33.74,-4.6,6.83,HULL],
    [6.73,-33.39,-5.04,6.28,STEEL]]);
  // Under the bridge overhang, burnt-out rangefinding windows. Two
  // emergency strips still mark the flight recorder's escape route.
  casting(g,[[6.41,-34.12,-24.37,6.58],[8.27,-33.72,-25.11,5.51,HULL],
    [8.51,-33.88,-24.98,5.63,STEEL],[9.86,-34.05,-24.66,6.47,GLASS],
    [10.11,-34.43,-24.22,6.86,VOID],[10.64,-34.56,-24.16,6.98,HULL],
    [11.05,-34.02,-24.83,6.28,ENAMEL]]);
  for(const s of sides) {
    for(const x of [-32.2,-30.26,-28.48]) {
      beam(HULL,[x,8.37,5.55*s],[x-.3,10.27,6.76*s],.39,.39);
    }
    beam(HULL,[-31.94,7.41,6.27*s],[-25.37,7.25,5.38*s],1.36,.9,
      {edge:STEEL,cut:.26,cap:s<0?ALARM:VOID});
    beam(HULL,[-23.61,5.91,6.79*s],[-11.38,5.91,6.79*s],1.19,1.34,
      {cut:.24,edge:STEEL,cap:VENT});
    beam(ENAMEL,[-23.33,6.61,6.81*s],[-16.92,6.61,6.81*s],.68,.22,{uv:bone});
    beam(VENT,[-22.63,6.79,3.92*s],[-17.21,6.79,3.92*s],3.49,.44,{cap:HULL});
    const z=s*3.21;
    beam(HULL,[-24.91,8.46,z*.78],[-24.46,10.04,z],.36,.49);
    quad(s<0?HOT:ARC,V(-24.68,9.46,.28*s),V(-24.68,9.46,2.06*s),
      V(-24.79,9.11,2.06*s),V(-24.79,9.11,.28*s),full,V(...X));
  }
  plate(NO13,[-20.16,6.86,0],5.21,.32,2.65);
  beam(HULL,[-32.1,10.88,0],[-32.64,13.78,0],4.71,7.51,
    {up:V(0,0,1),cut:.29,edge:STEEL,cap:VENT,endWidth:3.58,endHeight:5.68});
  beam(OXIDE,[-33.41,13.49,-4.12],[-31.62,13.99,4.07],1.46,1.24,
    {edge:STEEL,cut:.27,cap:VOID});
  beam(STEEL,[-32.29,13.23,1.03],[-33.41,15.21,1.86],.51,.58,{endWidth:.3,cap:ALARM});
  beam(VOID,[-31.11,11.37,-3.54],[-28.31,11.37,-3.54],2.51,.87,{cut:.21,cap:STEEL});
  plate(LIFT,[-29.56,11.86,-3.53],2.06,.24,2.02);
}

// The after wall is several metres behind the skin. Torn decks, exposed
// wiring and two lengths of ladder establish the scale of the breach.
function magazine(g) {
  const {beam,plate,quad,cable}=g;
  beam(VENT,[-31.31,-3.03,0],[-29.99,-3.03,0],29.63,10.77,{cut:.27,edge:STEEL});
  beam(VOID,[-31.6,-3.25,0],[-31.21,-3.25,0],18.77,8.83,{cut:.27,edge:HULL});
  for(const s of sides) {
    beam(HULL,[-30.69,-8.26,8.61*s],[-36.03,-8.47,8.77*s],11.9,1.43,
      {cut:.28,edge:STEEL,cap:VENT,endWidth:9.28});
    for(const z of [5.36,11.19,14.42]) {
      beam(STEEL,[-31.33,-8.37,z*s],[-32.25,1.07,z*s],.86,1.23,{cut:.29,edge:HULL});
      const a=V(-31.24,-6.87,z*s), b=V(-35.43,-6.83,z*s);
      beam(OXIDE,a,b,1.13,1.31,{cut:.24,edge:HULL,cap:VOID});
      beam(STEEL,b,[-37.31-z*.28,-7.89-z*.33,(z+1.86)*s],.88,.94,
        {endHeight:.22,endWidth:.41,cap:OXIDE});
    }
    beam(HULL,[-30.54,-2.01,10.91*s],[-36.87,-2.04,10.86*s],11.78,.84,
      {endWidth:8.3,cut:.22,edge:STEEL,cap:VENT});
    beam(VENT,[-30.21,.83,10.74*s],[-34.42,.87,10.85*s],7.8,1.21,
      {cap:VOID,cut:.22,edge:OXIDE});
    beam(STEEL,[-30.51,-1.98,14.79*s],[-39.47,-.97,19.52*s],.89,.73,
      {endWidth:.41,endHeight:.49,cap:OXIDE});
    // Split side plating peels in opposite directions above and below
    // the casemate, leaving an open notch where the spine tore free.
    const peel=(a,b,c,width,h,m)=>{
      beam(m,a,b,width,h,{endWidth:width*.82,edge:STEEL,cut:.17,cap:STEEL});
      beam(m,b,c,width*.82,h,{endWidth:width*.14,endHeight:h*.29,cap:STEEL});
    };
    peel([-29.83,.13,15.93*s],[-34.52,2.13,16.33*s],
      [s>0?-38.6:-42.93,s>0?3.67:1.36,21.49*s],4.34,.64,HULL);
    peel([-29.98,-5.72,16.61*s],[-35.24,-5.98,17.51*s],
      [-40.03,-3.12,(s>0?20.9:14.88)*s],4.23,.79,OXIDE);
    peel([-30.91,2.11,8.55*s],[-34.51,4.36,10.31*s],
      [-38.59,s<0?9.68:6.13,13.86*s],5.36,.7,HULL);
    peel([-31.22,-8.52,5.1*s],[-37.63,-9.18,6.68*s],
      [s>0?-44.42:-39.32,s>0?-13.5:-11.39,7.94*s],5.53,.77,HULL);
    for(let i=0;i<3;i++) {
      const z=s*(6.81+1.19*i);
      cable(i===1?OXIDE:VOID,[-31.1,-.29,z],[-37.86+i,-6.82-i,z+3.4*s],
        [-2.63-i*.68,-1.42,1.35*s],.38-i*.061,7);
    }
  }
  plate(HULL,[-32.34,-6.84,0],3.42,.78,9.54,{edge:STEEL,cut:.19,cap:VENT});
  const door=(m,x,z,y,w,h)=>quad(m,V(x,y+h/2,z+w/2),V(x,y+h/2,z-w/2),
    V(x,y-h/2,z-w/2),V(x,y-h/2,z+w/2),full,V(-1,0,0));
  door(ENAMEL,-31.68,0,-3.84,5.42,5.37);
  door(VOID,-31.72,0,-3.87,3.15,5.26);
  beam(CAUTION,[-31.93,-1.11,-2.77],[-31.93,-1.11,2.77],.74,.82);
  beam(ALARM,[-31.93,-.42,-.82],[-31.93,-.42,.82],.61,.43);
  for(const z of [-3.79,-2.04]) beam(STEEL,[-33.29,-6.81,z],[-34.64,-10.52,z],.21,.27);
  for(let i=0;i<4;i++) {
    const x=-33.58-i*.32,y=-7.61-i*.88;
    beam(i===3?OXIDE:STEEL,[x,y,-3.79],[x,y,-2.04],.26,.21);
  }
  beam(HULL,[-31.64,-7.28,.31],[-35.06,-11.01,.31],3.01,1.61,{cut:.31,edge:STEEL,cap:VOID});
  beam(STEEL,[-34.76,-10.64,.41],[-37.1,-15.32,-2.52],.97,.87,
    {endWidth:.42,endHeight:.2,cap:OXIDE});
  cable(VOID,[-33.42,10.37,-3.09],[-32.31,-6.87,3.28],[-9.72,0,1.31],.34,10);
  cable(OXIDE,[-33.59,9.96,-2.44],[-32.21,1.12,7.74],[-7.34,1.47,.67],.31,8);
  beam(HULL,[-33.51,8.87,2.14],[-36.49,10.74,1.75],4.73,.67,{cap:VENT,cut:.24,edge:STEEL});
  beam(OXIDE,[-36.28,10.66,1.76],[-41.13,13.11,-.59],3.66,.52,
    {endWidth:.41,endHeight:.14,cap:STEEL});
}

export function corvetteBow(g) {
  for(const s of sides) {
    shell(g,s);
    broadside(g,s);
  }
  citadel(g);
  battery(g,12.45,2.51,false);
  battery(g,-9.73,6.57,true);
  magazine(g);
  // A final lamp sheltered by the ram. The plimsoll bars continue up
  // each ridge of the nose and are visible from above through the guns.
  for(const s of sides) {
    g.beam(HULL,[21,2.46,4.35*s],[32.84,1.31,1.76*s],1.62,1.12,
      {endWidth:.86,endHeight:.69,cut:.31,edge:STEEL,cap:OXIDE});
    g.beam(OXIDE,[24.68,2.86,3.58*s],[32.92,1.57,1.79*s],1.16,.38,{endWidth:.72});
    g.beam(HULL,[32.72,1.29,1.76*s],[40.71,-1.8,.51*s],.91,1.01,
      {endWidth:.54,endHeight:.51,cut:.27,edge:STEEL,cap:HULL});
  }
  g.beam(VENT,[34.22,.33,0],[40.59,-1.32,0],2.49,1.36,
    {cut:.32,edge:HULL,cap:HOT,endWidth:1.14,endHeight:.81});
  g.beam(HULL,[31.62,-8.93,0],[44.16,-6.13,0],3.61,1.42,
    {cut:.27,edge:STEEL,endHeight:.63,endWidth:.62,cap:STEEL});
}
