// node tools/art/aftermath/linerPanel.mjs <wreck_aftermath_pack directory>
// A cut out of the passenger drum. The single-level donor and all three
// flight levels come from the same frames, without decimating a prior bake.
import { Document, NodeIO } from '@gltf-transform/core';
import { KHRMaterialsEmissiveStrength } from '@gltf-transform/extensions';
import { Box3, Triangle } from 'three';
import { join } from 'node:path';
import { mkdir } from 'node:fs/promises';
import { yard, V } from '../cathedral/yard.mjs';
import { sealedInteriors } from './structure.mjs';
import { faceMap, paint, coat, HULL, VENT, STEEL, LIFT, OXIDE, ENAMEL,
  GLASS, VOID, CAUTION, HOT, NO13, MARK } from './paint.mjs';

const name = 'deb_liner_hull_panel';
// Original centred envelope in glTF axes. This debris has no salvage sockets.
const half = V(8.070877075195312, 14.5, 13.558158);
const X = V(1, 0, 0);
const radial = a => V(0, Math.sin(a * Math.PI / 180), Math.cos(a * Math.PI / 180));
const at = (x, a, r) => radial(a).multiplyScalar(r).addScaledVector(X, x);

function passengerDrum({ quad, beam, plate, cable, lathe, close, mid }) {
  // Each pair is a real section through a rolled plate, with inner liner,
  // end grain and returns. Vary the torn edge independently of the ribs.
  const angles = [-90, -68, -46, -26, -12, 0, 12, 26, 45, 68, 90, 112, 135, 158, 180, 201];
  const fracture = [2.7, 4.8, 1.9, 5.3, 3.7, 3.5, 1.6, 2.3, -.9, 1.1, 4.9, 4.2, .6, 2.5, 5.3, 3.6];
  function sweep(start, end, left, right, radius, depth, coat, inside = HULL, edge = STEEL) {
    const point = (i, side, outer) => {
      const x = side ? right : left;
      return at(typeof x === 'function' ? x(i) : x, angles[i], radius - (outer ? 0 : depth));
    };
    const rim = i => [point(i, 0, 1), point(i, 1, 1), point(i, 1, 0), point(i, 0, 0)];
    let [a,b,c,d] = rim(start);
    quad(edge, a,b,c,d, null, radial(angles[start]-90));
    for (let i = start; i < end; i++) {
      const [e,f,g,h] = rim(i+1), out = radial((angles[i]+angles[i+1])/2);
      const m = typeof coat === 'function' ? coat(i) : coat;
      // Continuous runs of paint instead of stamping the same scrape at
      // each bend. The far edge of the ivory field has the ragged break.
      const uv = m === ENAMEL ? [.03, .03 + .19 * (i%3), .92, .19] : null;
      quad(m, a,b,f,e, uv, out);
      quad(inside, d,c,g,h, null, out.clone().negate());
      quad(edge, a,e,h,d, null, V(-1,0,0));
      quad(edge, b,f,g,c, null, X);
      [a,b,c,d] = [e,f,g,h];
    }
    quad(edge, a,b,c,d, null, radial(angles[end]+90));
  }
  const jacket = i => [1, 5, 9, 10, 14].includes(i) ? HULL : ENAMEL;
  sweep(0, 15, -7.32, i=>fracture[i], 13.72, .54, jacket);
  // A heavy pressure flange on the surviving cut and a sprung half-hoop
  // at the opposite end. Two stringers still carry the hanging upper jaw.
  sweep(0, 15, -8, -7.15, 14.03, 2.12, HULL, STEEL, HULL);
  sweep(0, 4, 4.22, 5.05, 13.13, 1.72, STEEL, HULL);
  sweep(8, 14, i=>4.31+(i===8 ? 2.2 : 0), i=>5.17+(i===8 ? 2.2 : 0), 13.13, 1.72, STEEL);
  if (mid) {
    sweep(0, 15, -2.66, -1.98, 13.93, 2.05, HULL, STEEL, HULL);
    if (close) sweep(0, 15, -7.15, -6.87, 13.99, .42, STEEL);
  }
  const longeron = (a,x,r,w) => beam(HULL, at(-7.65,a,r), at(x,a,r), w,w,
    {up:radial(a), edge:STEEL, cut:close?.21:0, cap:OXIDE});
  longeron(-68, 5.65, 11.79, 1.05);
  longeron(90, 5.64, 11.74, 1.1);
  longeron(158, 5.24, 11.63, 1.24);
  if (mid) longeron(-26, 5.32, 11.72, .86);

  // Two staggered rows of dead saloon windows on the facets closest to
  // the equator. A single emergency blind has power left behind the glass.
  for (const a of [-6,19]) {
    const normal = radial(a), across = radial(a+90);
    const outside = 13.72 * Math.cos((a < 0 ? 6 : 7)*Math.PI/180);
    for (const x of (a < 0 ? [-5.8,-3.99,-.85,.93,2.63] : [-5.8,-3.99,-.85,.93])) {
      const live = a < 0 && x === -3.99;
      const frame = (m,r,w,h) => {
        const center = at(x,a,r);
        const corner = (u,v) => center.clone().addScaledVector(X,u*w/2).addScaledVector(across,v*h/2);
        quad(m, corner(-1,1),corner(1,1),corner(1,-1),corner(-1,-1),null,normal);
      };
      frame(HULL,outside+.045,1.54,1.74);
      if (mid) frame(GLASS,outside+.08,1.2,1.37);
      if (live) frame(HOT,outside+.1,1.12,.24);
    }
  }

  // The lower deck has been peeled off the ring. Pressure and return
  // headers continue past the break, each with a ferrule and a dark bore.
  const barrel = (y,z,x,r,metal) => {
    const profile = [[-7.46,r], [x-.72,r,metal]];
    if (mid) profile.push([x-.67,r*1.25,STEEL],[x-.28,r*1.25,HULL],[x-.23,r,STEEL]);
    profile.push([x,r,metal],[x,.73*r,STEEL],[x-1.27,.73*r,VOID]);
    lathe([0,y,z],X,profile,close?10:mid?7:5);
    if (close) for (const u of [-3.25,1.85]) {
      lathe([0,y,z],X,[[u-.22,r*.98],[u-.16,r*1.17,STEEL],[u+.16,r*1.17,HULL],[u+.22,r*.98,STEEL]],8);
    }
  };
  barrel(7.96,5.35,7.84,1.02,OXIDE);
  barrel(9.24,3.28,5.77,.82,STEEL);
  barrel(-7.71,6.99,5.83,.71,OXIDE);
  for (const x of [-7.33,1.84]) {
    beam(HULL,[x,11.77,.36],[x,6.89,7.37],.71,1.1,{cap:STEEL});
    beam(STEEL,[x,-7.28,8.94],[x,-8.82,4.6],.57,.61);
  }
  // Two interrupted decks block the centre of the section. Leave room to
  // see the services, rails and fractures through the severed end.
  for (const [y,end] of [[-4.38,3.16],[2.06,5.87]]) {
    const high = y > 0;
    plate(HULL,[(end-7.84)/2,y,-2.3],end+7.84,.72,19.66,{cap:STEEL});
    beam(STEEL,[-7.75,y,7.54],[end+.52,y,7.54],.82,.88,{cap:OXIDE});
    plate(HULL,[-4.79,y,-12.05],5.97,.83,1.82);
    if (mid) {
      beam(HULL,[end-.15,y,7.85],[end-.15,y,-11.54],.88,1.09,{cap:STEEL});
      for (const z of [-8.41,-2.23,4.38]) {
        plate(high ? VENT : STEEL,[end+.325,y,z],.12,.83,4.18);
        if (close) plate(STEEL,[-1.45,y-.52,z],11.94,.49,.52);
      }
    }
  }
  // A dark cabin wall with an inset pressure door and two loading rails.
  plate(ENAMEL,[-3.11,-1.18,-6.2],8.43,5.86,.92);
  plate(HULL,[-4.68,-1.12,-5.68],3.81,5.38,.31);
  plate(LIFT,[-4.68,-1.43,-5.41],2.82,4.36,.25);
  if (mid) {
    plate(VENT,[-.7,-1.6,-5.58],2.99,2.04,.51);
    plate(NO13,[-.7,.28,-5.68],2.73,1.29,.32);
    beam(HULL,[-7.08,-4.45,6.05],[-7.08,7.42,6.05],.79,.88);
    beam(STEEL,[.51,-4.47,-6.16],[.51,8.76,-6.16],.65,.74);
    beam(HULL,[.51,8.66,-6.16],[.51,11.87,-1.21],.65,.74);
  }

  // A deep web takes the upper deck down to the surviving floor joist.
  // The pressure-door jamb and the two knees seat it across the torn bay.
  // Its heel closes the sight line through the core at flight height.
  beam(HULL, [-2.32,-.13,-6.43],[-2.32,-.13,7.44],1.05,1.16,
    {cut:close?.2:0,edge:STEEL,cap:OXIDE});
  beam(STEEL,[-2.32,-4.42,5.74],[-2.32,-.32,.24],.98,.9);
  beam(HULL, [-2.32,-4.39,-4.34],[-2.32,-.23,-.14],1.04,.75);
  beam(HULL, [-2.32,-.2,6.8],[-2.32,2.18,6.8],1.22,1.03,{cap:STEEL});
  beam(STEEL,[-2.46,-.14,.07],[2.66,-.14,.07],.91,.86,{cap:OXIDE});
  beam(HULL, [2.49,-4.4,.07],[2.49,2.12,.07],1.02,1.11,{cap:STEEL});
  if (mid) {
    plate(STEEL,[2.49,-.17,.07],1.24,1.38,1.38);
    plate(CAUTION,[3.13,-.17,.07],.07,.63,1.19);
    beam(STEEL,[-2.32,1.99,-3.8],[-2.32,.19,-.12],.74,.6);
  }

  // The drum buckled sideways. Two folded straps pulled loose at the
  // shoulders retain its original spread well clear of the flight plane.
  // Their torn returns lie over the compression ring, away from the lights.
  for (const side of [-1,1]) {
    const outer=side>0, x=outer?-1.51:-.89, y=outer?-6.64:7.72;
    const knee=[x-.64,y,side*15.46], heel=[x-1.16,y*1.03,side*10.39];
    const end=[x+.47,y*.86,outer?21.46:-19.95];
    beam(HULL,heel,knee,3.57,.95,{endWidth:3.17,cap:STEEL});
    beam(outer?STEEL:ENAMEL,[knee[0]-.06,knee[1],knee[2]-.24*side],end,
      3.18,.87,{endWidth:2.4,endHeight:.46,cap:OXIDE});
    if (mid) {
      beam(STEEL,[x-2.38,y+.28,side*11.3],[x-1.03,y*.86+.31,outer?21.06:-19.55],
        .48,.67,{endWidth:.24,endHeight:.33,cap:OXIDE});
      beam(OXIDE,[x+.06,y*1.06,side*11.67],[x+1.4,y*.87,outer?18.86:-17.84],
        .42,.62,{endWidth:.18,endHeight:.35});
    }
  }

  // Impact ran diagonally up the rim. Roll the slivers away from the
  // undamaged skin and taper the torn edges, leaving gaps between them.
  const lip = (a,dx,da,dr,w,m) => {
    const i=angles.indexOf(a), x=fracture[i]-.54;
    beam(m,at(x,a,13.42),at(x+dx,a+da,13.42+dr),w,.41,
      {up:radial(a),endWidth:w*.24,endHeight:.16,cap:STEEL});
  };
  lip(26,5.9,5,1.59,2.77,ENAMEL);
  lip(45,6.13,11,1.84,3.4,STEEL);
  lip(112,4.18,-8,1.33,2.56,HULL);
  lip(-68,2.97,-7,.55,3.33,ENAMEL);
  if (mid) {
    lip(12,4.66,3,1.15,1.55,HULL);
    lip(-26,2.96,10,-1.2,2.06,OXIDE);
    lip(135,5.67,8,.85,2.43,ENAMEL);
    lip(180,2.37,4,.32,1.89,STEEL);
    beam(STEEL,[3.32,-4.33,7.37],[7.6,-5.84,9.98],.57,.68,{endWidth:.21});
    beam(HULL,[3.12,-4.34,2.22],[6.36,-6.41,1.1],1.91,.45,{endWidth:.8,cap:STEEL});
    cable(OXIDE, [6.87,8.94,8.68],[5.79,2.06,6.92], [1.14,-.6,1.17],.25,4);
  }
  if (close) {
    cable(STEEL, [4.57,-3.13,11.64],[5.92,-5.11,8.61], [1.1,-2,.32],.17,4);
    cable(HULL, [5.81,2.14,7.52],[2.91,-4.14,7.31], [2.15,-1,-.62],.29,5);
    plate(CAUTION,[4.51,2.1,7.99],2.23,.53,.14);
    plate(MARK,[-4.84,-4.39,8],3.66,.59,.13);
    for (const x of [-6.35,-3.08,.34,3.72]) {
      plate(STEEL,[x,13.63,-1.48],.46,.49,2.25);
      if (x<3) plate(HULL,[x,13.1,3.37],.41,.29,1.96);
    }
  }
}

function geometry(lod) {
  const cover = sealedInteriors();
  const geo = yard(lod, { originX:0, originZ:0, slots:16, faceMap, onClosedBeam:cover.onClosedBeam });
  passengerDrum(geo);
  cover.trim(geo.sections);
  const p=[], n=[], uv=[], t=[], ix=[];
  for (const part of geo.sections) {
    const base=p.length/3;
    for (const index of part.ix) ix.push(base+index);
    p.push(...part.p); n.push(...part.n); uv.push(...part.uv); t.push(...part.t);
  }
  const box=new Box3().setFromArray(p), center=box.getCenter(V());
  const size=box.getSize(V()), scale=half.clone().multiplyScalar(2).divide(size);
  // The long axis of the collapsed cross-section is vertical. Fit the
  // extended steel straps, compressing the old equator by about one third.
  const nominal = V(1,1,.65);
  if (scale.clone().divide(nominal).toArray().some(k=>Math.abs(k-1)>.1)) throw Error('Check drum extent: '+size.toArray());
  const v=V();
  for (let i=0;i<p.length/3;i++) {
    v.fromArray(p,i*3).sub(center).multiply(scale).toArray(p,i*3);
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
  if (!uv.every(u=>Number.isFinite(u)&&u>=0&&u<=1) || p.length>=65536*3) throw Error('Invalid drum layout');
  return { p,n,uv,t,ix };
}

const output=process.argv[2];
if (!output) throw Error('Supply the destination wreck_aftermath_pack directory');
const levels=[0,1,2].map(geometry);
const io=new NodeIO().registerExtensions([KHRMaterialsEmissiveStrength]), maps=await paint();
for (const folder of ['source','authored_down']) {
  const down=folder==='authored_down';
  const doc=new Document(), buffer=doc.createBuffer(), finish=coat(doc,maps);
  doc.getRoot().getAsset().extras={linerBay:1};
  const scene=doc.createScene('Scene'), root=doc.createNode(name);
  scene.addChild(root);
  const put=(arr,type)=>doc.createAccessor().setArray(arr).setType(type).setBuffer(buffer);
  for (const [lod,{ p,n,uv,t,ix }] of levels.entries()) {
    if (lod && !down) break;
    const id=down?'LOD'+lod+'_'+name:name;
    const primitive=doc.createPrimitive().setMaterial(finish).setIndices(put(new Uint16Array(ix),'SCALAR'));
    for (const [key,values,format] of [['POSITION',p,'VEC3'],['NORMAL',n,'VEC3'],['TEXCOORD_0',uv,'VEC2'],['TANGENT',t,'VEC4']]) {
      primitive.setAttribute(key,put(new Float32Array(values),format));
    }
    const group=down?doc.createNode(id):root;
    if (down) root.addChild(group);
    group.addChild(doc.createNode(id+'_LinerBay').setMesh(doc.createMesh(id+'_Bay').addPrimitive(primitive)));
    console.log(folder,id,ix.length/3,'triangles');
  }
  await mkdir(join(output,folder),{recursive:true});
  await io.write(join(output,folder,name+'.glb'),doc);
}
