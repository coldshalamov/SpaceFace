// Shared castings in entity-radius units. The visual factory owns
// caching, surface lifetimes, interaction stamps and all moving pivots.
import * as THREE from 'three';
import { Surface } from './machinedSurface.js';

const TAU = 2 * Math.PI;
const iron = 0x536578, dark = 0x15202a, steel = 0x9baeba, paint = 0xe0e0d3;
const orange = 0xea5b19, rubber = 0x26303a;
const sides = [-1, 1];
const axial = (x,y,z) => [x,y,z];
const upright = (x,y,z) => [z,x,y];

// A turned profile can double back into a recessed hatch. Each shoulder
// has its own normal, while a machined rim can carry an unbroken highlight.
function lathe(m, profile, n, pose = axial, cap = true, smooth = false) {
  let prev, color;
  for (const [x, radius, finish] of profile) {
    const ring = Array.from({ length:n }, (_, i) => {
      const a = TAU*i/n;
      return pose(x, radius*Math.cos(a), radius*Math.sin(a), i);
    });
    if (!prev) {
      if (cap) m.face([...ring].reverse(), finish);
    } else if (smooth) m.sleeve(prev, ring, color, .77);
    else for (let i=0; i<n; i++) {
      const j=(i+1)%n;
      m.face([prev[i],prev[j],ring[j],ring[i]], color);
    }
    prev = ring;
    color = finish;
  }
  if (cap) m.face(prev, color);
}

// Horizontal top plate, clipped corners and an optional cast bevel.
function shoe(m,x,y,z,l,h,w,clip,finish,side,bevel=0) {
  const a=l/2,b=w/2,c=clip;
  const outline = c ? [[-a,b-c],[-a+c,b],[a-c,b],[a,b-c],[a,-b+c],[a-c,-b],[-a+c,-b],[-a,-b+c]]
    : [[-a,b],[a,b],[a,-b],[-a,-b]];
  const base = outline.map(([u,v])=>[x+u,y-h,z+v]);
  const rim = outline.map(([u,v])=>[x+u,y-bevel,z+v]);
  const lid = bevel ? outline.map(([u,v])=>[x+u*(1-bevel/a),y,z+v*(1-bevel/b)]) : rim;
  m.face([...base].reverse(),side);
  m.face(lid,finish);
  for(let i=0;i<base.length;i++) {
    const j=(i+1)%base.length;
    m.face([base[i],base[j],rim[j],rim[i]],side,1,[.49,.49,1,1]);
    if (bevel) m.face([rim[i],rim[j],lid[j],lid[i]],steel);
  }
}

// Split faces at the folds of the pressed sheet. The seals and shoulders
// otherwise share averaged normals with the full length of the barrel.
function press(g, paintAt) {
  const flat=g.toNonIndexed(), rgb=new Float32Array(g.index.count*3);
  for (let i=0;i<g.index.count;i++) rgb.fill(paintAt(i),i*3,i*3+3);
  g.setIndex(null);
  for (const [key,attr] of Object.entries(flat.attributes)) g.setAttribute(key,attr);
  g.setAttribute('color',new THREE.BufferAttribute(rgb,3));
  g.computeVertexNormals();
  g.computeBoundingSphere();
  return g;
}

// Keep the freight family's cylindrical shell and two annular seals. Press
// the ends inward and leave the raised lock ridges clear of the label.
function canister() {
  const rows = [
    [.552,.184,.46],[.625,.277,2.45],[.625,.383,1.08],[.544,.464,.52],
    [.354,.436,1.65],[-.354,.436,.52],
    [-.544,.464,1.08],[-.625,.383,2.45],[-.625,.277,.46],[-.552,.184,.22],
  ];
  const g = new THREE.CylinderGeometry(1,1,1,10,rows.length-1);
  const p=g.attributes.position;
  const wall=rows.length*11;
  for (let i=0;i<p.count;i++) {
    const row=i<wall ? Math.floor(i/11) : p.getY(i)>0 ? 0 : rows.length-1;
    const [x,r] = rows[row];
    const radius=(row===4 || row===5) && (i%11)%5===0 ? r*.89 : r;
    p.setXYZ(i,p.getX(i)*radius,x,p.getZ(i)*radius);
  }
  g.rotateZ(-Math.PI/2);
  // The longitudinal runners leave a recessed channel along both flanks.
  return press(g,i=>{
    const row=Math.floor(i/60), facet=Math.floor(i/6)%5;
    if (row===4 && facet===0) return .27;
    if (row===4 && facet===4) return 2.35;
    return rows[row][2];
  });
}

function band() {
  const g = new THREE.TorusGeometry(.473,.054,4,10);
  const p = g.attributes.position;
  for (let i=0;i<p.count;i++) {
    const a=TAU*(i%11)/10;
    const b=TAU*Math.floor(i/11)/4+Math.PI/4;
    const r=.463+.087*Math.cos(b);
    p.setXYZ(i,r*Math.cos(a),r*Math.sin(a),.074*Math.sin(b));
  }
  return press(g.rotateY(Math.PI/2), i => Math.floor(i/6)%5===3 ? .17 : 1);
}

function transponder() {
  const m=new Surface();
  lathe(m,[[-.059,.078,iron],[.064,.082,steel],[.101,.05,paint]],6,upright);
  return m.geometry(true);
}

function lifeboat() {
  const m=new Surface();
  lathe(m,[[-.46,.28,dark],[-.413,.346,orange],[-.329,.346,paint],[-.086,.35,iron],
    [.102,.35,paint],[.341,.35,orange],[.432,.35,steel],[.46,.334,paint]],10,axial,false);
  for (const s of sides) {
    // Emergency cross on the rigid shell, clear of the foam collar.
    const z=s*.335;
    shoe(m,.22,.033,z,.18,.066,.017,0,orange,orange);
    shoe(m,.22,.094,z+s*.004,.063,.188,.019,0,orange,orange);
  }
  return m.geometry(true);
}

function rescueNose() {
  const m=new Surface();
  lathe(m,[[0,.335,paint],[.125,.309,paint],[.211,.248,steel],[.235,.193,dark],[.169,.155,dark]],10,axial,false);
  return m.geometry(true);
}

function rescueCollar() {
  const m=new Surface();
  lathe(m,[[-.09,.338,rubber],[-.087,.427,iron],[-.06,.47,rubber],[.06,.47,iron],
    [.087,.427,rubber],[.09,.338,dark]],10,axial,false);
  return m.geometry(true);
}

function retroBlock() {
  const m=new Surface();
  lathe(m,[[-.07,.106,dark],[-.139,.142,steel],[-.136,.194,iron],[-.071,.231,dark],
    [-.035,.274,steel],[.078,.284,iron]],8);
  return m.geometry(true);
}

function mast() {
  const m=new Surface();
  lathe(m,[[-.169,.067,iron],[-.072,.054,steel],[.093,.024,dark],[.121,.091,iron],[.14,.083,dark]],6,upright);
  return m.geometry(true);
}

function glass() {
  const m=new Surface();
  lathe(m,[[.05,.133,iron],[.132,.14,steel],[.173,.106,paint],[.193,.045,paint]],10,axial,true,true);
  return m.geometry(true);
}

function bezel() {
  const m=new Surface();
  lathe(m,[[.042,.202,iron],[.094,.193,rubber],[.113,.148,dark],[.051,.129,dark]],10,axial,false);
  return m.geometry(true);
}

function light() {
  const m=new Surface();
  lathe(m,[[-.057,.078,dark],[.048,.078,orange],[.078,.05,orange]],8,upright);
  return m.geometry(true);
}

// Three load paths around the smooth pressure vessel. Raised saddles and
// valve collars remain within radius one. Keep just two hardware finishes
// plus the class paint applied by the factory to the indicated vertex spans.
function containment() {
  const m=new Surface(), alloy=0x73818b, seal=0x16232c;
  const warningRanges=[];
  const band=(pose,tint)=>{
    lathe(m,[[-.058,.864,tint],[-.058,.919,tint],[.058,.919,tint],
      [.058,.864,tint]],16,pose,false);
  };
  band(axial,alloy);
  band((x,y,z)=>[y,z,x],alloy);
  const start=m.positions.length/3;
  band(upright,alloy);
  warningRanges.push([start,m.positions.length/3]);
  for (const s of sides) {
    const pose=(x,y,z)=>[s*x,y,s*z];
    lathe(m,[[.828,.263,seal],[.887,.246,alloy],[.923,.201,seal],[.923,.139,seal],[.894,.105,seal]],10,pose);
    // Shoulder pads reinforce the strap crossings at the poles.
    lathe(m,[[.847,.195,seal],[.919,.16,alloy],[.945,.091,seal]],8,(x,y,z)=>[s*z,s*x,y]);
    lathe(m,[[.851,.168,alloy],[.926,.132,seal]],8,(x,y,z)=>[y,s*z,s*x]);
  }
  lathe(m,[[.887,.06,alloy],[.954,.084,seal]],8);
  const valve=m.positions.length/3;
  shoe(m,.954,.143,0,.046,.286,.085,0,alloy,alloy);
  warningRanges.push([valve,m.positions.length/3]);
  const g=m.geometry(true);
  g.userData.warningRanges=warningRanges;
  return g;
}

// The living Circuit node grows from a root crown. Six thick calyx leaves
// clasp a translucent-looking, deeply pleated orange bladder.
function bulb() {
  const m=new Surface();
  lathe(m,[[-.526,.191,0x502836],[-.337,.436,0xa4431d],[.018,.558,0xd65e1c],
    [.305,.486,0xf78c27],[.476,.294,0xf9bb45],[.52,.202,0x692123],
    [.437,.127,0xffd24d ]],18,(y,u,v,i)=>{
    const r=[.78,1.1,1.1][i%3];
    return [v*r,y+.061*v,u*r];
  },true,true);
  lathe(m,[[.426,.075,orange],[.54,.086,0xffc435],[.61,.036,0xffd879]],8,upright);
  return m.geometry(true);
}

function roots() {
  const m=new Surface();
  lathe(m,[[-.5,.435,0x471e23],[-.33,.354,0x8a3c21],[.27,.275,0x371421]],8,upright);
  for (let i=0;i<6;i++) {
    const a=TAU*i/6, c=Math.cos(a),s=Math.sin(a);
    const arc=[[.51,-.49,.101],[.348,-.29,.117],[.532,.21,.153],[.587,.61,.091],[.485,.97,.012]];
    const rings=arc.map(([r,y,w])=>[[r-.09,-w],[r+.039,0],[r-.09,w]].map(([d,t])=>[s*d+c*t,y,c*d-s*t]));
    for(let j=1;j<rings.length;j++) {
      const a=rings[j-1],b=rings[j];
      for(let k=0;k<3;k++) {
        const q=(k+1)%3;
        m.face([a[k],a[q],b[q],b[k]],k===2 ? 0x431a15 : k===0 ? 0x8c3521 : 0xc97738,1,[.45,.55,1,1]);
      }
    }
    m.face([...rings[0]].reverse(),dark);
    m.face(rings.at(-1),orange);
  }
  return m.geometry(true);
}

function chassis() {
  const m=new Surface();
  shoe(m,0,.253,0,1.35,.484,.921,.15,steel,iron,.071);
  shoe(m,-.393,.548,0,.461,.333,.653,.101,paint,steel,.063);
  // The existing team paint and normal map use local planar coordinates
  // so each cast face samples one continuous patch of the panel sheet.
  const g=m.geometry(true), {position:p,normal:n}=g.attributes;
  const uv=new Float32Array(p.count*2);
  for(let i=0;i<p.count;i++) {
    const x=Math.abs(n.getX(i)),y=Math.abs(n.getY(i)),z=Math.abs(n.getZ(i));
    uv[i*2]=.5+(x>z && x>y ? p.getZ(i) : p.getX(i))*.59;
    uv[i*2+1]=.45+(y>x && y>z ? p.getZ(i) : p.getY(i))*.74;
  }
  g.setAttribute('uv',new THREE.BufferAttribute(uv,2));
  g.deleteAttribute('color');
  return g;
}

function runningGear() {
  const m=new Surface(), tread=0x242d36;
  for (const sx of sides) for(const sz of sides) {
    const x=.549*sx, z=.526*sz;
    const profile=[[-.197,-.52],[.197,-.52],[.279,-.42],[.237,-.324],[-.237,-.324],[-.279,-.42]];
    const rim=dz=>profile.map(([u,v])=>[x+u,v,z+dz]);
    const back=rim(-.176), front=rim(.176);
    m.face(front,tread);
    m.face([...back].reverse(),tread);
    for (let i=0;i<6;i++) {
      const j=(i+1)%6;
      m.face([back[i],back[j],front[j],front[i]],i===3 ? iron : i===2 || i===4 ? steel : tread);
    }
    // A sloped clevis from each track unit to the hull, with the bearing
    // visible from the side. Both ends seat inside the attached assembly.
    lathe(m,[[-.368,.082,steel],[-.026,.132,dark]],5,
      (y,u,v)=>[x+v-.047*sx,y,z+u-.34*sz*(y+.34)],false);
    lathe(m,[[.064,.084,iron],[.166,.081,0xf59727]],5,(d,u,v)=>[x+u,-.073+sz*v,sz*(.391+d)]);
    for (const dx of [-.132,.132]) {
      const l=x+dx-.04, r=x+dx+.04, out=z+sz*.178;
      const mark=[[l,-.484,out],[r,-.484,out],[r,-.356,out],[l,-.356,out]];
      m.face(sz>0 ? mark : mark.reverse(),steel,.57);
    }
  }
  // Protected cab glass and a front tool socket.
  for (const s of sides) {
    const z=.329*s;
    const visor=[[-.532,.299,z],[-.178,.299,z],[-.214,.465,z],[-.5,.465,z]];
    m.face(s>0?visor:visor.reverse(),0x162832,1,[.24,.49,1.6,1.1]);
  }
  shoe(m,-.393,.569,0,.364,.049,.514,0,orange,iron);
  lathe(m,[[.637,.17,iron],[.711,.137,orange],[.711,.09,dark]],8,(x,y,z)=>[x,y-.05,z]);
  lathe(m,[[.237,.286,dark],[.314,.266,iron],[.389,.169,steel]],10,(y,u,v)=>[.25+v,y,u]);
  return m.geometry(true);
}

function pinion() {
  const m=new Surface();
  const ring=(r,y)=>Array.from({length:24},(_,i)=>{
    const a=TAU*i/24, radius=r+(r>.3 && i%3<2 ? .073 : 0);
    return [Math.sin(a)*radius,y,Math.cos(a)*radius];
  });
  const a=ring(.34,.038),b=ring(.234,.038),c=ring(.34,-.038),d=ring(.234,-.038);
  for(let i=0;i<a.length;i++) {
    const j=(i+1)%a.length;
    m.face([a[i],a[j],b[j],b[i]],orange);
    m.face([c[i],c[j],a[j],a[i]],iron);
    m.face([b[i],b[j],d[j],d[i]],dark);
    m.face([d[i],d[j],c[j],c[i]],iron);
  }
  return m.geometry(true);
}

function tool() {
  const m=new Surface();
  lathe(m,[[0,.108,iron],[.41,.108,orange],[.44,.081,steel],[.81,.081,dark],
    [.81,.111,orange],[.897,.111,iron],[.92,.073,steel],[1,.073,iron]],6);
  return m.geometry(true);
}

function cutter() {
  const m=new Surface();
  lathe(m,[[-.072,.113,orange],[.031,.139,orange],[.165,.038,steel]],7);
  return m.geometry(true);
}

export const payloadHardware = {
  canister, band, transponder, lifeboat, rescueNose, rescueCollar, retroBlock,
  mast, glass, bezel, light, containment, bulb, roots, chassis, runningGear, pinion, tool, cutter,
};
