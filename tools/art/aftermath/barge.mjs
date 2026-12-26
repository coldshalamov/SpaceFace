// Three torn sections of one civilian ore scow. Chalk ribs, ochre access
// covers, exposed red oxides. The bridge front and the drive deck have
// different reads even when the ships only occupy a few dozen pixels.
import { IcosahedronGeometry } from 'three';
import { V } from '../cathedral/yard.mjs';
import { HULL, VENT, STEEL, LIFT, OXIDE, ENAMEL, VOID, GLASS, CAUTION, CHALK, ARC, HOT, ALARM, MARK, ORE, faceMap } from './paint.mjs';

const Y=[0,1,0], Z=[0,0,1], face=[0,0,1,1];

function nozzle({lathe,beam},x,y,z,dead) {
  const p=V(x,y,z);
  lathe(p,Z,[[0,2.36],[.68,2.65,HULL],[1.29,2.65,OXIDE],[1.33,2.26,STEEL],[3.44,1.86,VENT],
    [3.67,1.9,HULL],[5.83,2.91,STEEL],[5.84,2.99,HULL],[6.66,2.99,HULL],
    [6.78,2.61,STEEL],[3.22,1.41,VOID],[3.28,.84,dead?OXIDE:HOT],[3.12,.84,VOID],[3.12,.06,VENT]],16);
  for(let i=0;i<12;i++) {
    const a=i*Math.PI/6, radial=V(Math.sin(a),Math.cos(a),0);
    const at=(l,r)=>p.clone().addScaledVector(radial,r).add(V(0,0,l));
    beam(i%3?HULL:STEEL,at(1.26,2.36),at(3.49,1.94),.48,.37,{up:radial,endWidth:.29});
    const crack=dead && (i===1||i===2||i===3);
    beam(dead&&i<4?OXIDE:HULL,at(3.41,1.91),at(crack?7.29:6.51,crack?4.21:3.11),
      .36,.32,{up:radial,endHeight:crack?.067:.41,endWidth:crack?.11:.67,cap:STEEL});
  }
}

export function engine(g) {
  const {beam,lathe,plate,cable}=g;
  beam(HULL,[0,0,-8.01],[0,0,6.29],11.82,7.67,{cut:.31,edge:STEEL,cap:VENT,uv:face});
  beam(VENT,[0,-.27,-10.51],[0,-.27,-6.38],7.61,5.87,{cut:.43,edge:STEEL,cap:VOID});
  beam(OXIDE,[0,0,-6.86],[0,0,-5.28],12.05,7.95,{cut:.32,edge:OXIDE,open:true});
  // The forward pressure wall is missing. Pipes and truncated strongbacks
  // lead into the dark opening, with an exposed orange core behind them.
  lathe([0,0,-10.63],Z,[[-.5,2.31],[-.56,1.97,STEEL],[-.31,1.77,VENT],
    [-.3,1.5,HOT],[-.22,.21,VOID]],16);
  for(let i=0;i<10;i++) {
    const a=i*Math.PI/5,w=V(Math.cos(a),Math.sin(a),0);
    beam(i%4===1?CHALK:HULL,[4.24*w.x,2.82*w.y,-6.86],[6.64*w.x,4.4*w.y,-12.43+1.78*(i%3)],
      1.22,.48,{up:w,endWidth:.22,endHeight:.21,cap:STEEL});
  }
  for(const s of [-1,1]) {
    nozzle(g,3.29*s,0,5.59,s===1);
    // The asymmetric cooling fins create a direction of travel. Their
    // chamfered leading edges and intervening slits remain actual geometry.
    beam(STEEL,[5.71*s,.36,-6.85],[5.71*s,.36,6.13],1.63,4.23,{cut:.31,edge:HULL});
    for(let i=0;i<8;i++) {
      const z=-5.32+i*1.37, folded=s===1&&i<4;
      const x=(folded?7.2+.64*i:8.76+.67*Math.sin(i*.51))*s;
      beam(folded?OXIDE:HULL,[6.15*s,-.22,z],[x,folded?-3.2-.72*i:-.38,z+1.12],
        .83,4.16,{endWidth:.38,endHeight:folded?1.91:3.19,cap:STEEL});
      if(!folded) beam(VENT,[6.18*s,1.76,z],[x,1.22,z+1.12],.76,.33);
    }
    beam(HULL,[2.16*s,-3.69,4.22],[2.16*s,-3.69,-8.41],1.9,2.21,{cut:.26,edge:STEEL,cap:VENT});
    beam(CAUTION,[2.16*s,-4.79,3.72],[2.16*s,-4.79,.04],1.49,.19);
    beam(VENT,[3.21*s,3.72,-4.92],[3.21*s,4.43,4.65],3.12,2.19,{cut:.22,edge:HULL});
    beam(HULL,[3.21*s,5.26,-6.23],[3.21*s,5.34,3.86],3,1.39,{cut:.28,edge:STEEL,cap:OXIDE});
    for(let i=0;i<3;i++) {
      plate(i===2&&s<0?LIFT:HULL,[s*3.18,6.12,-4.99+i*3.13],2.64,.28,2.87,{uv:face});
    }
    beam(s<0?CHALK:OXIDE,[1.78*s,5.29,-6.28],[1.78*s,5.97,3.21],.52,.62,{cap:s<0?ALARM:VOID});
    cable(VOID,[5.4*s,-1.22,-5.8],[5.64*s,-.19,4.37],[1.18*s,-5.93,.64],.29,8);
  }
  beam(STEEL,[0,4.16,-7.47],[0,4.27,5.63],1.33,1.36,{cut:.46,cap:HOT});
  beam(HULL,[.23,4.81,-6.07],[.57,7.47,-11.48],1.7,.91,{endWidth:.11,endHeight:.24,cap:STEEL});
}

function vein({facet},x,y,z,r,seed) {
  const rock=new IcosahedronGeometry(1,r>1?1:0);
  const points=rock.getAttribute('position'), center=V(x,y,z);
  const [u,v,w,h]=faceMap(ORE,1,1,center,[0,0,1,1]);
  const uv=(p,tangent,down)=>{
    const local=p.clone().sub(center).multiplyScalar(1/r);
    return [u+w*(.5+.31*tangent.dot(local)),v+h*(.5+.35*down.dot(local))];
  };
  // Flatten the load along two intersecting fault planes. All copies
  // of a given corner see the same cut, including the glancing edges.
  const corner=i=>{
    const v=V().fromBufferAttribute(points,i);
    const q=1+.137*Math.sin(13*v.x+17*v.y+2*v.z+seed*3.14);
    v.multiplyScalar(q);
    v.y=Math.min(.75+.41*v.x,v.y);
    v.x=Math.min(.72-.47*v.z,v.x);
    v.multiply(V(1.11,.91,.96)).applyAxisAngle(V(0,1,0),1.37*seed);
    return v.multiplyScalar(r).add(center);
  };
  for(let i=0;i<points.count;i+=3) {
    facet(ORE,corner(i),corner(i+1),corner(i+2),uv);
  }
  rock.dispose();
}

export function hopper(g) {
  const {plate,beam,cable}=g;
  beam(HULL,[0,-3.36,-6.4],[0,-3.36,6.42],8.84,3.57,{cut:.38,edge:STEEL,cap:VENT});
  plate(VOID,[0,-1.32,0],8.6,1.6,12.68);
  for(let j=0;j<4;j++) for(let i=0;i<3;i++) {
    const k=j*3+i;
    vein(g,-2.58+i*2.62+.37*Math.sin(j),1+1.19*Math.cos(k*8),-4.23+2.88*j+.3*Math.sin(k),
      1.85+.42*Math.sin(3*k),k);
  }
  // A ruptured cover and the last two turnbuckles retaining the load.
  vein(g,-.66,3.41,.74,2.22,22);
  vein(g,-2.28,3.14,-1.72,1.41,26);
  for(let i=0;i<14;i++) {
    const a=i*2.39996;
    vein(g,2.91*Math.sin(a),2.42+.6*Math.sin(i*1.5),4.68*Math.cos(a),.58+.34*Math.sin(i*3.4),31+i);
  }
  beam(OXIDE,[-4.22,4.27,-3.14],[1.48,6.07,-.84],.49,.19,{cap:STEEL,endWidth:.11});
  beam(STEEL,[-4.76,4.39,-3.13],[-4.17,4.52,-3.12],.84,.49,{cap:HULL});
  beam(HULL,[4.72,4.24,3.22],[3.52,4.09,1.88],.49,.2,{cap:STEEL});
  cable(VOID,[4.92,4.49,-6.34],[-4.84,4.7,-2.96],[0,-.21,-.5],.15,8);
  cable(VOID,[4.73,4.63,3.12],[-4.69,4.78,6.27],[0,-.44,-.26],.17,8);
  cable(STEEL,[4.73,4.72,3.24],[-4.73,4.81,6.39],[0,-.44,-.26],.061,8);
  for(const s of [-1,1]) {
    const x=4.48*s;
    for(let i=0;i<4;i++) {
      if(s===1&&i===2) continue;
      const z=-4.58+3.11*i;
      beam(i===1?LIFT:HULL,[x,-3.68,z],[x,3.83,z],2.9,.76,{up:V(s,0,0),cut:.18,cap:STEEL,uv:face});
      beam(VENT,[x*1.1,-3.51,z],[x*1.1,-1.04,z],2.72,.41,{up:V(s,0,0)});
    }
    for(let i=0;i<5;i++) {
      const z=-6.22+i*3.11;
      const top=s===1&&i===3 ? .68 : 4.37;
      beam(i===0||i===4?OXIDE:STEEL,[s*3.99,-6.69,z],[x*1.117,top,z],.59,.79,{cut:.28,cap:CHALK,edge:HULL});
      if(i===4) continue;
      if(s===1&&i===2) {
        beam(OXIDE,[s*5,4.14,z],[5.36,7.32,z+.87],1.04,.83,{endWidth:.09,endHeight:.29,cap:STEEL});
        cable(VOID,[4.52,-2.23,z],[4.73,3.74,z+3.52],[.55,-2.19,1.83],.174,6);
      } else beam(i===3?LIFT:HULL,[4.91*s,4.04,z-.19],[4.91*s,top,z+3.14],1,.93,{cut:.36,edge:STEEL});
    }
    for(const j of [-1,1]) {
      beam(HULL,[s*3.75,-5.13,5.11*j],[s*4.14,-7.34,6.85*j],.86,.98,
        {endWidth:.41,endHeight:.16,cap:STEEL});
    }
    const z=s*6.38;
    beam(VENT,[-4.34,-.42,z],[4.39,-.42,z],1.04,8.47,{cut:.11,edge:STEEL});
    for(let i=0;i<3;i++) {
      beam(i===0?HULL:LIFT,[-3.02+3.01*i,-3.69,z*1.093],[-3.02+3.01*i,3.32,z*1.093],2.78,.64,
        {up:V(0,0,s),cut:.23,edge:HULL,uv:face});
    }
    beam(HULL,[-4,3.63,z],[4,3.63,z],1.02,.91,{cap:STEEL,cut:.21});
    beam(CAUTION,[-3.58,2.71,z*1.139],[3.58,2.71,z*1.139],.17,.72);
    beam(MARK,[-1.33,-.13,z*1.139],[1.33,-.13,z*1.139],.173,1.19);
  }
}

// Someone dogged the weather door but left the signal alight. The deck
// still has one chair and a ladder behind the exploded observation bay.
export function pilotHouse(g) {
  const {beam,plate,lathe,cable}=g;
  beam(HULL,[0,-4.75,.53],[0,2.73,.54],7.9,8.02,{endWidth:9.24,endHeight:10,cut:.29,edge:STEEL,cap:VENT});
  beam(OXIDE,[0,-4.87,.53],[0,-3.66,.53],8.49,8.26,{cut:.29,edge:OXIDE,cap:VENT});
  plate(HULL,[0,2.31,0],11.56,1.09,13.2,{cut:.15,cap:STEEL});
  // Missing glazing on the starboard side. The other wall's mullions
  // and the aperture behind them cast separate shadows under the lip.
  beam(VOID,[0,2.62,.67],[0,6.6,.53],8.24,9.1,{endWidth:9.31,endHeight:10.02,cut:.31,edge:VENT});
  plate(HULL,[0,6.99,0],12.24,1.09,13.93,{cut:.33,edge:STEEL,cap:HULL,uv:face});
  for(const s of [-1,1]) {
    const z=s*5.12;
    beam(GLASS,[-4.31,4.69,z],[4.29,4.69,z],.72,3.17,{cut:.08,edge:STEEL,cap:VOID});
    beam(STEEL,[-4.41,4.32,s*5.78],[4.56,4.32,s*5.78],.42,.31);
    for(let j=0;j<=5;j++) {
      const x=-4.12+j*1.64;
      beam(j===0||j===5?ENAMEL:HULL,[x,2.66,s*5.41],[x,6.55,s*6.31],.38,.49,
        {endWidth:.53,cut:.22,edge:STEEL});
      if(j<5) {
        beam(HULL,[x+.11,5.74,s*5.83],[x+1.52,5.74,s*5.83],.675,1.24,{cut:.24,edge:STEEL});
        if(j%3===0) beam(j===0&&s<0?ARC:CHALK,[x+.3,5.69,s*6.15],[x+1.31,5.69,s*6.15],.15,.33);
      }
    }
    beam(ENAMEL,[-4.47,2.93,s*5.78],[4.42,2.93,s*5.78],.69,1.02,{uv:face,cap:OXIDE});
    beam(HULL,[-4.41,2.08,s*6.26],[4.41,2.08,s*6.26],.68,.56,{cut:.24,edge:STEEL});
    beam(CAUTION,[-3.66,2.1,s*6.62],[3.62,2.1,s*6.62],.126,.28);
    // Two sides of an open pressure lock.
    beam(STEEL,[4.38*s,2.66,-5.17],[5.41*s,6.58,-5.43],.79,.77,{cut:.37,edge:HULL});
    for(let j=0;j<4;j++) {
      const k=-4.39+2.34*j;
      if(s<0||j>1) {
        beam(GLASS,[4.59*s,4.56,k],[4.59*s,4.56,k+2.22],.63,3.14);
      } else {
        beam(ENAMEL,[4.25,3.21,k],[5.81,3.97+j*.95,k-1.34],1.19,.51,{endHeight:.13,endWidth:.28,cap:STEEL});
      }
      beam(HULL,[4.28*s,2.69,k+2.27],[5.44*s,6.47,k+2.27],.46,.39,{cut:.29,edge:STEEL});
    }
    beam(OXIDE,[5.04*s,2.82,-5.47],[5.04*s,2.82,5.33],.63,1.16);
    beam(VENT,[s*3.68,-3.49,-2.14],[s*4.48,2.07,-2.82],.82,2.54,{up:V(0,0,1)});
    beam(STEEL,[s*3.99,-3.49,3.01],[s*4.72,2.07,3.61],.72,1.36,{up:V(0,0,1)});
    beam(HULL,[s*4.64,7.81,-6.38],[s*4.64,7.81,4.74],1.48,1.16,{cut:.28,edge:STEEL,cap:VENT});
    for(let j=0;j<3;j++) plate(VENT,[s*4.67,8.398,-4.61+j*3.25],1.12,.106,2.89);
    beam(CHALK,[s*5.69,7.61,-6.31],[s*5.69,7.61,6.44],.17,.24);
    // A pair of frost-white work lights, one still functioning.
    beam(HULL,[s*3.51,7.26,-5.14],[s*3.51,8.51,-6.94],1.16,1.29,{cut:.24,edge:STEEL});
    beam(STEEL,[s*3.51,8.41,-6.61],[s*3.51,8.41,-7.78],1.35,1.21,{cut:.27,cap:s===1?ARC:GLASS});
  }
  plate(VOID,[0,7.59,.14],6.81,.57,11.07);
  plate(ENAMEL,[.02,7.87,1.34],6.63,.32,8.26,{uv:face});
  plate(MARK,[1.84,8.064,3.29],2.52,.066,1.26);
  plate(VENT,[-1.71,8.12,1.46],1.64,.32,5.47);
  plate(LIFT,[.96,8.186,-.83],3.11,.31,2.95,{uv:face});
  lathe([-1.82,7.94,-4.48],Y,[[0,1.21],[1.19,1.06,HULL],[1.26,.74,STEEL],
    [1.67,.74,ALARM],[1.92,.68,HULL],[1.92,.047,STEEL]],10);
  beam(HULL,[.47,7.85,-3.67],[1.67,10.43,-4.98],.38,.42,{endWidth:.124,cap:STEEL});
  // Crew scale. A broken crook, two orange locator tags and a rung
  // ladder to give an idea of the size of the empty room.
  plate(HULL,[4.31,3.42,-2.35],1.33,.36,1.4,{cut:.24,edge:STEEL});
  beam(ENAMEL,[3.87,3.31,-2.35],[3.44,5.09,-2.42],1.46,.34,{up:V(1,0,0),uv:face,cap:OXIDE});
  for(const x of [-.81,.81]) beam(CHALK,[x,-3.48,-3.63],[x,2.23,-4.52],.12,.17);
  for(let j=0;j<11;j++) beam(STEEL,[-.81,-3.38+j*.51,-3.69-j*.078],[.81,-3.38+j*.51,-3.69-j*.078],.137,.113);
  for(let j=0;j<12;j++) {
    const a=j*Math.PI/6,x=Math.cos(a),z=Math.sin(a);
    const l=-5.69-((7*j+1)%12)*.43;
    const w=V(x,0,z);
    beam(j%3?HULL:OXIDE,[3.61*x,-4.57,3.89*z+.53],[4.18*x,l+.28,4.67*z+.43],
      1.38,.82,{up:w,endWidth:.48,cut:.17,edge:STEEL,cap:VENT});
    beam(STEEL,[4.12*x,l+.58,4.58*z+.43],[4.82*x+.69,l-.32,5.48*z+.53],.5,.32,
      {up:w,endHeight:.12,endWidth:.047});
  }
  for(let i=0;i<3;i++) cable(i===1?OXIDE:VOID,[-3.24+i*.29,-3.64,-1],[1.9+i*.43,-4.47,2.91],
    [-1.84,-5.47+i*1.22,-1.48],.22-i*.03,8);
}
