// node tools/art/aftermath/linerHulls.mjs <wreck_aftermath_pack directory>
// Axis X runs from the broken drum towards the nose. The two halves do
// different jobs but share the Express liner's gallery, deck and pressure
// sections. The old source files provide only world bounds and sockets.
import { Document, NodeIO, getBounds } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { Box3, Triangle } from 'three';
import { join } from 'node:path';
import { mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { V, yard } from '../cathedral/yard.mjs';
import { sealedInteriors } from './structure.mjs';
import { faceMap, paint, coat, HULL, VENT, STEEL, LIFT, OXIDE, ENAMEL,
  GLASS, VOID, CAUTION, CHALK, ARC, HOT, NO13, MARK } from './paint.mjs';

const X=V(1,0,0), Z=V(0,0,1);
const brass=[.19,.24,.55,.42];
const ivory=[.016,.016,.95,.63];
const frame={cut:.28,edge:STEEL,cap:HULL};
const tau=Math.PI*2;
const power=(s,e)=>Math.sign(s)*Math.abs(s)**e;

// Stations sampled from the original wedge and gallery drum. The last
// column changes the passenger section's broad shoulders into a finer,
// near-elliptical prow. Width and height here are half extents.
const bow=[
  [-19.45,-.28,-1.79,32.12,19.23,.58],
  [-16.1,-.28,-1.79,32.08,19.18,.58],
  [-13.9,-.28,-1.79,31.82,19.05,.58],
  [-11.4,-.28,-1.79,30.98,18.55,.59],
  [-7.6,-.35,-1.79,29.32,17.67,.61],
  [-6.9,-.4,-1.79,28.96,17.48,.62],
  [-1.6,-1.04,-1.79,25.71,15.3,.69],
  [6.95,-1.47,-1.79,21.77,13.05,.72],
  [10.64,-1.65,-1.79,20.14,12.11,.75],
  [20.69,-2.55,-1.79,13.62,8.83,.79],
  [22.86,-2.73,-1.79,11.99,8.07,.83],
  [27,-2.91,-1.79,8.88,6.35,.87],
  [28.25,-2.95,-1.79,7.41,5.65,.93],
  [31.96,-3.09,-1.79,4.55,3.94,.97],
  [34.5,-2.85,-1.79,.9,1,1],
];
const bay=[
  [-14.1,.56,-.95,25.07,15.19,.57],
  [-11.94,.56,-.95,25.07,15.19,.57],
  [-5.45,.56,-.95,25.07,15.19,.57],
  [-4.51,.56,-.95,25.18,15.29,.57],
  [-3.95,.56,-.95,25.18,15.29,.57],
  [4.97,.56,-.95,25.18,15.29,.57],
  [6.12,.56,-.95,25.07,15.19,.57],
  [7.42,.56,-.95,24.97,15.11,.57],
  [10.79,.53,-.95,22.94,13.8,.61],
  [14.29,.28,-.95,21.19,12.75,.65],
];

function along([x,y,z,w,h,e],turn,scale=1,dx=0) {
  return V(x+dx,y+h*scale*power(Math.sin(turn*tau),e),z+w*scale*power(Math.cos(turn*tau),e));
}
const radial=t=>V(0,Math.sin(t*tau),Math.cos(t*tau));
const sides=({close,mid})=>close?40:mid?28:20;

// For fine trim take the chord between real vertices of this level.
// Sampling the mathematical curve leaves flat marks suspended above
// the longer, lower-detail facets.
function onSkin(station,t,n) {
  const i=Math.floor(t*n);
  return along(station,i/n).lerp(along(station,(i+1)/n),t*n-i);
}

// Use continuous UV strips across the two or three plates that make a
// panel. Do not repeat the same corner scorch around the whole drum.
function skin({quad,mid,close},stations,isBay) {
  const count=sides({close,mid});
  const bands=isBay ? [HULL,ENAMEL,HULL,STEEL,ENAMEL,HULL,ENAMEL,HULL,ENAMEL]
    : [ENAMEL,STEEL,ENAMEL,HULL,LIFT,ENAMEL,ENAMEL,STEEL,ENAMEL,HULL,ENAMEL,HULL,ENAMEL,HULL];
  const deck=(i,j)=>{
    const q=Math.floor(20*(j+.5)/count);
    if (isBay && q>=13 && q<=16) return i===4 ? VENT : HULL;
    if (!isBay && i===8 && q>=3 && q<=6) return GLASS;
    if (!isBay && i>=6 && (q===0 || q===9 || q===10 || q===19)) return HULL;
    if (!isBay && i>=6 && q>=13 && q<=16) return i===8?STEEL:HULL;
    if (isBay && i===1 && (q===12 || q===13)) return OXIDE;
    if (!isBay && i===0 && q>=10 && q<14) return OXIDE;
    return bands[i];
  };
  for (let i=0;i<stations.length-1;i++) {
    const a=stations[i], b=stations[i+1];
    for (let j=0;j<count;j++) {
      const u=j/count, v=(j+1)/count, m=deck(i,j);
      const slice=(j+2*i)%3;
      const uv=m===ENAMEL ? [i%2?.96:.03,.03+slice*.21,i%2?-.91:.91,.21]
        : m===LIFT ? brass : null;
      quad(m,along(a,u),along(b,u),along(b,v),along(a,v),uv,radial((u+v)/2));
    }
  }
  if (!isBay) {
    const tip=stations.at(-1);
    for (let j=1;j<count-2;j+=2) {
      quad(STEEL,along(tip,0),along(tip,j/count),along(tip,(j+1)/count),along(tip,(j+2)/count),null,X);
    }
  }
}

// Clipped lengths of rolled pressure skin remain bolted to the lower
// flange. Each tooth narrows and twists outwards along the old shear.
function fracture({beam,mid,close,cable},station,sign,isBay) {
  const lengths=isBay ? (sign>0 ? [10.85,4.7,8.66,3.21,6.55,4.4,8.13,5.5,11.62]
    : [5.23,9.14,5.24,8.43,10.15,6.7,11.95,7.41,3.5])
    : [6.7,8.5,14.54,9.19,4.18,10.93,6.75,12.67,5.98];
  for (let i=0;i<lengths.length;i++) {
    const a=(i+(isBay?sign*.27:.14))/9, da=(i%3-1)*.025;
    const len=lengths[i], out=radial(a), w=(isBay?3.9:5.2)+i%3*.75;
    const start=along(station,a,.934,-sign*.62);
    const end=along(station,a+da,.74+.057*(i%4),sign*len);
    const foil=[STEEL,HULL,ENAMEL,OXIDE,HULL,STEEL,ENAMEL,HULL,STEEL][i];
    beam(foil,start,end,w,.65,{up:out,endWidth:w*.24,endHeight:.28,cap:STEEL,uv:foil===ENAMEL?ivory:null});
    if (!mid) continue;
    const rib=along(station,a+.032,.87,sign*(1.9+i%3*.71));
    beam(STEEL,along(station,a+.032,.89,-sign*1.54),rib,.89,1.62,{up:out,cap:OXIDE});
    if (i%2===1) {
      const pin=along(station,a-.036,.89,sign*(len*.49));
      beam(HULL,along(station,a-.02,.926),pin,1.46,1.1,{up:out,endWidth:.55,cap:STEEL});
      if (close) cable(OXIDE,pin,rib,[sign*1.44,-2.1,.27],.19,5);
    }
  }
}

// The wound is a recessed, backed bay. A ship cannot fly through it.
// Ring lips project out of the skin, decks and pipes run back into the
// pressure partition, and metal returns close off the inside of the cut.
function cut(geo,station,sign,isBay) {
  const {mid,close,quad,beam,plate,lathe}=geo;
  const [x,y,z,w,h]=station, axis=V(sign,0,0), n=sides(geo);
  const back=isBay?6.8:8.3;
  const edge=(dx,r,i)=>along(station,i/n,r,dx*sign);
  const profile=mid ? [[0,1],[.26,.97,STEEL],[.26,.919,HULL],[-.47,.901,STEEL],[-1.07,.86,OXIDE],[-back,.86,HULL]]
    : [[0,1],[.22,.93,STEEL],[0,.856,HULL],[-back,.856,HULL]];
  for (let i=0;i<n;i++) {
    for (let k=1;k<profile.length;k++) {
      const [a,r]=profile[k-1], [b,s,m]=profile[k];
      const normal=k===profile.length-1?radial((i+.5)/n).negate():axis;
      quad(m,edge(a,r,i),edge(a,r,i+1),edge(b,s,i+1),edge(b,s,i),null,normal);
    }
    // A dark radial web behind the machine rooms, seen through the braces.
    const inner=(r,j)=>edge(-back,r,j);
    quad(i%4===2?VENT:HULL,inner(.861,i),inner(.861,i+1),inner(.08,i+1),inner(.08,i),null,axis);
  }
  const stationX=offset=>x+sign*offset;
  const p=(offset,v,u)=>V(stationX(offset),y+h*v,z+w*u);
  plate(VOID,p(-back,0,0).toArray(),.42,h*.22,w*.22);
  for (const level of [-.43,.22]) {
    const r=level>0?.82:.785;
    plate(HULL,p(-back/2,level,0).toArray(),back+.73,1.17,w*2*r);
    beam(STEEL,p(.31,level,-r),p(.31,level,r),.7,1.26,{cap:OXIDE});
    if (mid) {
      for (const side of [-1,1]) {
        const u=side*.55;
        beam(HULL,p(-.26,level,u),p(-.26,level+.18,u+side*.131),1.07,1.07);
        beam(HULL,p(-.26,level,u),p(-.26,level-.18,u+side*.131),1.07,1.07);
        if (close) beam(OXIDE,p(.62,level,side*.51),p(.62,level,side*.75),.24,.65);
      }
      beam(CAUTION,p(.66,level,-.17),p(.66,level,.17),.18,.54);
    }
  }
  // A pair of exposed split columns either side of the central hatch.
  for (const side of [-1,1]) {
    const u=side*.32;
    beam(HULL,p(-.58,-.806,u),p(-.58,.806,u),1.76,1.59,{cut:close?.25:0,edge:STEEL});
    if (mid) {
      beam(STEEL,p(-.21,.21,u),p(-.21,.71,side*.54),.88,.96);
      beam(STEEL,p(-.21,-.42,u),p(-.21,-.709,side*.56),1.21,.91);
      if (close) for (const v of [-.43,.22]) plate(OXIDE,p(.43,v,u).toArray(),.72,2.25,2.1,frame);
    }
  }
  const hatch=sign>0?LIFT:OXIDE;
  plate(STEEL,p(-back+.65,-.11,0).toArray(),1.64,h*.54,w*.51,frame);
  plate(hatch,p(-back+1.6,-.12,0).toArray(),.48,h*.48,w*.26);
  if (mid) {
    plate(VENT,p(-back+1.73,.48,.015).toArray(),3.68,h*.29,w*.47);
    plate(NO13,p(-back+1.69,-.105,.204).toArray(),.58,1.88,3.21);
    if (close) {
      plate(VOID,p(-back+1.9,-.084,0).toArray(),.54,1.63,w*.2);
      plate(HOT,p(-back+2.21,-.084,0).toArray(),.1,.41,w*.16);
    }
  }
  // Broken service headers are open tubes. A narrow inner wall turns back
  // far enough to hide the bore from all but an axial view.
  const lines=sign>0 ? [[-.53,-.07,2.31,3.3],[.52,-.109,1.79,1.73],[.13,-.62,1.25,3.5],[-.12,-.67,1.06,.55]]
    : [[.5,-.086,2.16,3.6],[-.51,-.11,1.96,.82],[.52,.52,1.57,3.05],[-.53,.51,1.39,1.68]];
  for (const [i,[u,v,radius,length]] of lines.entries()) {
    if (!mid && i>=2) break;
    const r=radius*(isBay?1:1.22), skin=i%2?STEEL:OXIDE;
    const steps=[[-back-.21,r],[length-1.25,r,skin]];
    if (mid) steps.push([length-1.13,r*1.19,STEEL],[length-.38,r*1.19,HULL],[length-.24,r,STEEL]);
    steps.push([length,r,skin],[length,r*.77,STEEL],[length-3.82,r*.77,VOID]);
    lathe(p(0,v,u),axis,steps,close?12:mid?8:6);
    if (close) {
      const c=p(-.52,v,u);
      beam(STEEL,c,p(-.52,v>.28?.22:-.43,u),r*.86,r*.75);
    }
  }
  fracture(geo,station,sign,isBay);
}

// The x-facing glazing sits in the upper surface of the wedge. The glass
// is part of the body, with the mullions and sill laid along the same bows.
function bridge({beam,plate,mid,close,quad}) {
  const rear=bow[8], front=bow[9];
  const n=sides({close,mid});
  for (const t of [.15,.193,.228,.272,.307,.35]) {
    const outside=t===.15 || t===.35;
    if (!mid && !outside) continue;
    beam(outside?HULL:STEEL,along(rear,t,1.003,-.17),along(front,t,1.012,.13),
      outside?1.16:.45,outside?.78:.48,{endWidth:outside?.69:.31,cap:STEEL});
  }
  for (const [station,finish] of [[rear,HULL],[front,STEEL]]) {
    for (let i=0;i<6;i++) {
      const a=along(station,.15+i/30,1.015), b=along(station,.15+(i+1)/30,1.015);
      beam(finish,a,b,.83,.56);
    }
  }
  if (mid) {
    // Glare shield above the bridge and the black-box inspection panel
    // picked out on the port shoulder, directly beneath the salvage socket.
    beam(HULL,[8.94,11.08,-1.79],[10.82,10.72,-1.79],12.68,.58,
      {endWidth:11.21,edge:STEEL,cut:.31});
    plate(HULL,[-9.9,17.31,-12.97],4.78,1.49,4.24,frame);
    plate(LIFT,[-9.9,18.081,-12.97],3.55,.24,3.1);
    if (close) {
      plate(VOID,[-10.13,18.227,-12.91],1.72,.11,1.82);
      plate(MARK,[-10.13,18.297,-12.91],1.39,.06,.78);
    }
  }
  for (const s of [-1,1]) {
    // Bands turn around the nose. The seams, windows and engine ports all
    // use the same tapered stations, so no plates hover beyond the wedge.
    const side=s>0?0:.5;
    for (const i of [6,7,8,9,10]) {
      const a=bow[i],b=bow[i+1], t=side+s*.027, v=side+s*.036;
      const seat=(station,turn)=>onSkin(station,turn,n).addScaledVector(Z,s*.061);
      quad(i===7?LIFT:STEEL,seat(a,t),seat(b,t),seat(b,v),seat(a,v),
        i===7?brass:null,V(0,0,s));
    }
    if (mid) {
      const z=-1.79+s*25.96;
      plate(HULL,[-1.68,1.57,z],4.23,3.72,3.42,frame);
      for (const x of [-2.55,-.79]) {
        plate(VENT,[x,1.57,z+s*1.73],1.36,2.49,.26);
        if (close) for (const y of [.92,2.28]) {
          plate(VOID,[x,y,z+s*1.87],.72,.76,.21,frame);
        }
      }
    }
  }
}

// A split piece of the yellow docking ring stayed with the bow. The bay
// retains the complete collar, its dark pressure shutter and the grab keys.
function airlock({plate,lathe,beam,mid,close},isBay) {
  const x=isBay?.624:-18.31, y=isBay?.825:0, z=isBay?26.95:34.01;
  const origin=[x,y,z], r=isBay?3.78:4.52;
  const arc=isBay?{}:{start:Math.PI,arc:Math.PI};
  const sections=close ? 24 : mid ? 16 : 12;
  const skin=[[-4.94,r*.94],[-1.72,r*.94,HULL],[-1.39,r,STEEL],[-.39,r,HULL],
    [0,r*.93,LIFT,brass],[0,r*.76,LIFT,brass],[-.53,r*.71,STEEL],[-3.67,r*.71,VOID]];
  lathe(origin,Z,skin,isBay?sections:sections/2,arc);
  if (!isBay) {
    // The retained half-ring faces along the gash and has two closed ends.
    for (const t of [-1,1]) plate(STEEL,[x+.18,y+t*r*.83,z-1.84],.48,r*.31,3.56);
    plate(HULL,[x+1.41,y,z-3.34],2.96,6.67,.62);
    return;
  }
  plate(HULL,[x,y,z-2.76],5.75,5.73,.51);
  for (const s of [-1,1]) {
    plate(STEEL,[x+s*1.23,y,z-2.44],2.37,4.92,.22);
    plate(HULL,[x+s*1.19,y,z-2.17],1.89,4.31,.36,frame);
    if (mid) {
      plate(CAUTION,[x+s*1.17,y-1.39,z-1.94],1.69,.49,.17);
      plate(GLASS,[x+s*1.17,y+.42,z-1.93],1.19,1.09,.21);
    }
    const anchor=x+s*4.47;
    beam(HULL,[anchor,y-3.95,z-3.56],[anchor,y+3.95,z-3.56],2.17,1.66,
      {up:Z,cut:mid?.29:0,edge:STEEL});
  }
  if (!mid) return;
  for (let i=0;i<8;i++) {
    const a=tau*(i+.5)/8, dx=Math.sin(a), dy=Math.cos(a);
    beam(i===1 || i===5?OXIDE:STEEL,[x+dx*3.42,y+dy*3.42,z-.88],
      [x+dx*4.47,y+dy*4.47,z-2.78],.69,.63,{up:Z,cap:HULL});
  }
  plate(HULL,[x,5.05,24.63],2.98,1.12,1.17,frame);
  plate(HOT,[x,5.07,25.26],1.83,.37,.14);
}

function cabins({quad,plate,mid,close}) {
  const angle=tau/sides({close,mid});
  function shellWidth([,cy,,w,h,e],y) {
    return w*(1-(1-Math.cos(angle)**e)*Math.abs(y-cy)/(h*Math.sin(angle)**e));
  }
  // A deck of broken windows disappears behind the docking collar. Leave
  // the opposite hatch at the service end clear on both passenger decks.
  for (const s of [-1,1]) {
    for (const [row,y] of [[0,-2.16],[1,3.59]]) {
      for (let i=0;i<11;i++) {
        const x=-12.83+1.786*i;
        if ((s>0 && Math.abs(x-.624)<5.9) || (s<0 && i===0)) continue;
        const pane=(m,w,h,offset)=>{
          const v=(u,j)=>{
            const px=x+u*w/2,py=y+j*h/2;
            const k=bay.findIndex(station=>station[0]>=px);
            const a=bay[k-1],b=bay[k],t=(px-a[0])/(b[0]-a[0]);
            const width=(1-t)*shellWidth(a,py)+t*shellWidth(b,py);
            return V(px,py,-.95+s*(width+offset));
          };
          quad(m,v(-1,1),v(1,1),v(1,-1),v(-1,-1),null,V(0,0,s));
        };
        pane(HULL,1.58,1.84,.043);
        const lit=(row && i===3) || (!row && i===8);
        if (mid) pane(GLASS,1.22,1.43,.078);
        if (lit) pane(HOT,1.13,.29,.116);
      }
    }
    if (close) for (const x of [-8.92,7.76]) {
      plate(HULL,[x,.59,-.95+24.71*s],3.59,1.34,1.25,frame);
      plate(x<0?NO13:MARK,[x,.59,-.95+25.37*s],3.12,1.09,.14);
    }
  }
  plate(HULL,[-12.32,.88,-26.17],3.59,6.12,1.15,frame);
  plate(LIFT,[-12.32,.88,-26.82],2.78,5.23,.33);
  // Access gallery and the evidence locker against the raised shoulder.
  plate(HULL,[-10.8,9.29,22.01],5.12,3.22,3.11,frame);
  plate(STEEL,[-10.8,9.65,23.63],4.26,2.57,.46);
  plate(OXIDE,[-10.8,9.65,23.92],3.3,2.03,.19);
  if (mid) plate(MARK,[-10.8,9.75,24.09],1.86,.8,.19);
}

function galleries({beam,plate,close,mid},isBay) {
  const top=isBay?16.12:19.41, z=isBay?-.95:-1.79;
  const start=isBay?-14:-19.51, end=isBay?4.54:-15.85;
  const finish=isBay?14.43:.88;
  // The lower service keel balances the height of the roof gallery. Keep
  // both vertical extremes in every level so the dock stays on its socket.
  const keel=isBay?-15.4:-19.3;
  beam(HULL,[start,keel,z],[isBay?6.8:-13.02,keel,z],5.26,isBay?2.25:1.06,frame);
  plate(VENT,[isBay?-3.61:-16.33,keel-(isBay?1.12:.51),z],isBay?11.2:5.31,.18,2.43);
  beam(HULL,[start,top-.74,z],[finish,top-.74,z],isBay?4.65:5.62,1.74,
    {cut:mid?.45:0,edge:STEEL,cap:OXIDE});
  for (const s of [-1,1]) {
    const offset=z+s*(isBay?9.15:11.44), center=(start+end)/2;
    plate(HULL,[center,top-1.56,offset],end-start,2.89,5.62,frame);
    plate(GLASS,[center,top-.15,offset],end-start-.31,.31,4.29);
    if (!mid) continue;
    const panes=isBay?6:1;
    for (let i=0;i<=panes;i++) {
      const x=start+.17+(end-start-.34)*i/panes;
      plate(STEEL,[x,top+.05,offset],.38,.37,4.52);
      if (i<panes) {
        plate(i===2 && s===1?ARC:GLASS,[x+1.37,top-1.24,offset+s*2.8],1.99,.78,.16);
      }
    }
    if (close) {
      beam(STEEL,[start,top-.41,offset+s*2.14],[end,top-.41,offset+s*2.14],.37,.69);
      beam(HULL,[start,top-1.11,z+s*2.77],[finish-.47,top-1.11,z+s*2.77],.41,.78,{cap:STEEL});
    }
  }
  for (const x of isBay?[-10.77,-4.96,.84,6.63,12.44]:[-13.53,-6.29]) {
    plate(STEEL,[x,top+.11,z],3.08,.29,2.21);
    plate(GLASS,[x,top+.24,z],2.45,.34,1.58);
    plate(x<0?CHALK:VENT,[x,top+.43,z],1.82,.12,.54);
  }
}

function buildHull(lod,isBay) {
  const buried=sealedInteriors();
  const geo=yard(lod,{originX:0,originZ:0,slots:16,faceMap,onClosedBeam:buried.onClosedBeam});
  const stations=isBay?bay:bow;
  skin(geo,stations,isBay);
  cut(geo,stations[0],-1,isBay);
  if (isBay) {
    cut(geo,stations.at(-1),1,true);
    cabins(geo);
  } else bridge(geo);
  airlock(geo,isBay);
  galleries(geo,isBay);
  buried.trim(geo.sections);
  const p=[],n=[],uv=[],t=[],ix=[];
  for (const part of geo.sections) {
    const base=p.length/3;
    for (const index of part.ix) ix.push(base+index);
    p.push(...part.p); n.push(...part.n); uv.push(...part.uv); t.push(...part.t);
  }
  if (!uv.every(u=>Number.isFinite(u)&&u>=0&&u<=1) || p.length>=65536*3) throw Error('Invalid liner layout');
  return {p,n,t,uv,ix};
}

function fitHull({p,n,t,ix},target) {
  const box=new Box3().setFromArray(p), center=box.getCenter(V());
  const size=box.getSize(V()), scale=target.getSize(V()).divide(size), offset=target.getCenter(V());
  if (scale.toArray().some(k=>Math.abs(1-k)>.06)) throw Error('Check liner extent: '+size.toArray());
  const v=V();
  for (let i=0;i<p.length/3;i++) {
    v.fromArray(p,i*3).sub(center).multiply(scale).add(offset).toArray(p,i*3);
    v.fromArray(n,i*3).divide(scale).normalize().toArray(n,i*3);
    v.fromArray(t,i*4).multiply(scale).normalize().toArray(t,i*4);
  }
  const tri=new Triangle(), surface=V();
  for (let i=0;i<ix.length;i+=3) {
    tri.a.fromArray(p,3*ix[i]); tri.b.fromArray(p,3*ix[i+1]); tri.c.fromArray(p,3*ix[i+2]);
    if (!(tri.getArea()>.000001) || tri.getNormal(surface).dot(v.fromArray(n,3*ix[i]))<.55) {
      throw Error('Invalid face '+i/3+' at '+tri.a.toArray());
    }
  }
}

const output=process.argv[2];
if (!output) throw Error('Supply the destination wreck_aftermath_pack directory');
const source=fileURLToPath(new URL('../../../assets/incubator/wreck_aftermath_pack/',import.meta.url));
const io=new NodeIO().registerExtensions(ALL_EXTENSIONS), maps=await paint();
for (const name of ['wreck_liner_bow','wreck_liner_boatbay']) {
  for (const folder of ['source','authored_down']) {
    const down=folder==='authored_down';
    const old=(await io.read(join(source,folder,name+'.glb'))).getRoot();
    if (old.listSkins().length || old.listAnimations().length) throw Error('Liner is no longer a static prop');
    const bounds=getBounds(old.listScenes()[0]), target=new Box3(V(...bounds.min),V(...bounds.max));
    const doc=new Document(), buffer=doc.createBuffer(), finish=coat(doc,maps);
    const root=doc.createNode(name);
    doc.createScene('Scene').addChild(root);
    // The down assets have their own centring offsets. Taking the original
    // sockets in world space keeps the boarding collar and salvage seats.
    for (const node of old.listNodes().filter(n=>n.getName().startsWith('SOCKET_'))) {
      root.addChild(doc.createNode(node.getName()).setTranslation(node.getWorldTranslation())
        .setRotation(node.getWorldRotation()).setScale(node.getWorldScale()).setExtras(node.getExtras()));
    }
    const put=(arr,type)=>doc.createAccessor().setArray(arr).setType(type).setBuffer(buffer);
    for (const lod of down?[0,1,2]:[0]) {
      const data=buildHull(lod,name==='wreck_liner_boatbay');
      fitHull(data,target);
      const { p,n,uv,t,ix }=data, id=down?'LOD'+lod+'_'+name:name;
      const primitive=doc.createPrimitive().setMaterial(finish).setIndices(put(new Uint16Array(ix),'SCALAR'));
      for (const [key,values,format] of [['POSITION',p,'VEC3'],['NORMAL',n,'VEC3'],['TEXCOORD_0',uv,'VEC2'],['TANGENT',t,'VEC4']]) {
        primitive.setAttribute(key,put(new Float32Array(values),format));
      }
      const group=down?doc.createNode(id):root;
      if (down) root.addChild(group);
      group.addChild(doc.createNode(id+'_PressureHull').setMesh(doc.createMesh(id+'_Shell').addPrimitive(primitive)));
      console.log(folder,id,ix.length/3,'triangles');
    }
    await mkdir(join(output,folder),{recursive:true});
    await io.write(join(output,folder,name+'.glb'),doc);
  }
}
