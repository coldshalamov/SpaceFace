// node tools/art/bake-frontier-landmarks.mjs <source places dir> <output places dir> [key ...]
// Recut the two surfaces in each frontier postcard. The source owns the maps,
// sockets, names and fit. Geometry is built from measured sections in metres.
// Input can be a previous bake. All dimensions and paint are absolute.
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { NodeIO } from '@gltf-transform/core';
import { Vector3 } from 'three';

// Linear paint multipliers for the existing albedos.
const SEAL = 0x10161c, IRON = 0x344452, STEEL = 0x768498, CUT = 0xd0d9df;
const BONE = 0xffeac3, BRASS = 0xf48926, RED = 0xb32e17, RUST = 0x80371e;
const TAU = 2 * Math.PI;
const X = ([x, y, z]) => [z, y, -x];
const Y = ([x, y, z]) => [x, z, -y];
const Z = p => p;
const radial = (r, y, a) => [r * Math.cos(a), y, r * Math.sin(a)];
const octagon = (w, h, cut) => [
  [-w + cut, -h], [w - cut, -h], [w, -h + cut], [w, h - cut],
  [w - cut, h], [-w + cut, h], [-w, h - cut], [-w, -h + cut],
];

class Skin {
  positions = [];
  normals = [];
  colors = [];
  uvs = [];
  indices = [];

  face(points, paint) {
    const [a,b,c] = points.map(v => new Vector3(...v));
    const n = b.sub(a).cross(c.sub(a));
    if (n.lengthSq() < 1e-16) throw Error('Collapsed face ' + JSON.stringify(points));
    n.normalize();
    const start = this.positions.length / 3;
    for (const [x,y,z] of points) {
      this.positions.push(x,y,z);
      this.normals.push(n.x,n.y,n.z);
      this.colors.push(paint >>> 16, paint >>> 8 & 255, paint & 255);
      const [u,v] = Math.abs(n.y) > .65 ? [x,z] : Math.abs(n.x) > .65 ? [z,y] : [x,y];
      this.uvs.push(u * 1.7, v * 1.7);
    }
    for (let i = 2; i < points.length; i++) this.indices.push(start, start + i - 1, start + i);
  }

  // Counterclockwise sections looking along -Z. A section may be
  // tapered, bent or sheared. Split a twisted facet along its short diagonal.
  loft(rows, paint, ends = true) {
    for (let i = 1; i < rows.length; i++) {
      const a = rows[i - 1], b = rows[i];
      for (let j = 0; j < a.length; j++) {
        const k = (j + 1) % a.length;
        const tint = typeof paint === 'function' ? paint(i - 1,j) : paint;
        const p = [a[j],a[k],b[k],b[j]];
        const [v,u,w,t] = p.map(q => new Vector3(...q));
        if (Math.abs(u.clone().sub(v).cross(w.clone().sub(v)).dot(t.clone().sub(v))) < 1e-9) {
          this.face(p, tint);
        } else {
          const [a,b,c,d] = v.distanceToSquared(w) < u.distanceToSquared(t) ? p : [p[1],p[2],p[3],p[0]];
          this.face([a,b,c], tint);
          this.face([c,d,a], tint);
        }
      }
    }
    if (ends) {
      const cap = typeof paint === 'function' ? paint(0,0) : paint;
      this.face(rows[0].slice().reverse(), cap);
      this.face(rows.at(-1), cap);
    }
  }

  bar(x,y,z,w,h,d,paint,cut = 0,axis = Z) {
    const [a,b,len] = axis === X ? [d,h,w] : axis === Y ? [w,d,h] : [w,h,d];
    const ring = cut ? octagon(a/2,b/2,cut) : [[-a/2,-b/2],[a/2,-b/2],[a/2,b/2],[-a/2,b/2]];
    this.loft([-len/2,len/2].map(s => ring.map(([u,v]) => {
      const p = axis([u,v,s]);
      return [p[0]+x,p[1]+y,p[2]+z];
    })), paint);
  }

  // A section through an annular casting, from inner foot out to the
  // outer wall, up and back. The last column paints the following face.
  turn(profile, count, start = 0, end = TAU, pose = Z) {
    const rows = Array.from({ length: count + 1 }, (_, i) => {
      const a = start + (end - start) * i / count;
      return profile.map(([r,y]) => pose(radial(r,y,a)));
    });
    this.loft(rows, (_,j) => profile[j][2], end - start < TAU - 1e-6);
  }

  fit(doc, primitive) {
    const buffer = doc.getRoot().listBuffers()[0];
    const pos = primitive.getAttribute('POSITION');
    const [min,max] = [pos.getMin([]),pos.getMax([])];
    pos.setArray(Float32Array.from(this.positions));
    // The two banks extend under the lip into a shared trough. Their
    // combined footprint is checked below, the join can move within it.
    if (!this.sharedTrough) for (const [i, bound] of [pos.getMin([]), pos.getMax([])].entries()) {
      const want = i === 0 ? min : max;
      if (bound.some((v,j) => Math.abs(v - want[j]) > .00001)) {
        throw Error(primitive.getMaterial().getName() + ' fit ' + bound + ' expected ' + want);
      }
    }
    primitive.getAttribute('NORMAL').setArray(Float32Array.from(this.normals));
    primitive.getAttribute('TEXCOORD_0')?.setArray(Float32Array.from(this.uvs));
    const color = primitive.getAttribute('COLOR_0') || doc.createAccessor().setType('VEC3').setBuffer(buffer);
    primitive.setAttribute('COLOR_0',color.setNormalized(true).setArray(Uint8Array.from(this.colors)));
    const index = primitive.getIndices() || doc.createAccessor().setType('SCALAR').setBuffer(buffer);
    primitive.setIndices(index.setArray(Uint16Array.from(this.indices)));
    primitive.getMaterial().setBaseColorFactor(this.factor || [1,1,1,1]);
  }
}

// The False Gate. Twenty-four armour shoes over an unbroken pressure
// ring. The old drive is empty in two stretches. A plated girder is welded
// through the opening, with the field splices still proud of the beam.
function nyx(ring, weld) {
  ring.turn([[.804,-.029,IRON],[.964,-.029,IRON],[.964,.018,SEAL],[.804,.018,STEEL]],36);
  const step = TAU/24;
  for (let i = 0; i < 24; i++) {
    const a = step*i;
    const paint = [2,10,14,22].includes(i) ? RED : [BONE,STEEL,CUT,STEEL][i%4];
    const failed = i === 4 || i === 16 || i === 17;
    if (!failed) {
      ring.turn([[.793,-.032,IRON],[.974,-.032,IRON],[1,-.015,STEEL],
        [1,.018,paint],[.966,.043,paint],[.832,.043,CUT],[.793,.016,IRON]],2,a-.118,a+.118);
    }
    ring.turn([[.773,-.045,SEAL],[.846,-.045,STEEL],[.846,.045,BRASS],[.773,.045,IRON]],
      1,a+.107,a+.156);
    if (failed || i % 3 === 1) {
      ring.turn([[.856,.012,RED],[.882,.012,BRASS],[.882,.044,BRASS],[.856,.044,RED]],
        2,a-.101,a+.101);
    }
  }
  for (const side of [-1,1]) {
    // The flanges carry the spine. Keep the pale scars of the torch
    // narrow so the gate reads as a barricade viewed from overhead.
    ring.bar(side*.495,0,0,.99,.09,.052,SEAL,.009,X);
    for (const y of [-.054,.054]) weld.bar(side*.518,y,0,1.036,.018,.077,RUST);
    for (const d of [.112,.36,.674,.797,.952]) {
      weld.bar(side*d,0,0,.037,.148,.08,d < .5 ? CUT : BRASS);
    }
    weld.bar(side*1.046,0,0,.088,.18,.08,IRON,.014,X);
    for (const z of [-1,1]) {
      ring.bar(side*.909,0,z*.069,.13,.071,.058,STEEL);
      ring.bar(side*.914,.038,z*.069,.062,.014,.047,BRASS);
    }
  }
  weld.bar(0,0,0,.078,.154,.08,BRASS,.012,X);
  // The seam took a cold weld. There is no power in this gate.
  weld.factor = [.32,.24,.19,1];
  weld.emission = [0,0,0];
  ring.factor = [.57,.58,.59,1];
}

// Hyperion. The bore is still circular below the shear, but the collar
// has collapsed in steps beneath the snapped rig. Its mast is a truss
// with a gearbox on shore and the broken head cantilevered over the hole.
function hyperion(rim, mast) {
  const crest = [.23,.24,.29,.3,.235,.26,.185,.135,.14,.1,.16,.24,
    .215,.275,.24,.25,.18,.14,.08,.065,.155,.2,.24,.21];
  const stations = crest.map((h,i) => {
    const r = i%6 === 0 ? 1 : .96 + .035*Math.sin(i*9.2);
    const a = i*TAU/24;
    return [[.484,.006],[r-.07,0],[r,.049],[r-.015,h*.7],
      [r-.094,h],[.706+.033*Math.cos(i),h*.87],[.543,h*.81],[.484,h*.59]]
      .map(([radius,y],k) => radial(radius,y,k===3 ? a+.087 : a));
  });
  rim.loft([...stations,stations[0]], (i,j) =>
    [SEAL,IRON,0x936152,0xe2ae8c,i%3 ? BONE : 0xdebda4,0x896454,IRON,SEAL][j],false);
  // Sunken steel casing and two rows of battered, staggered teeth.
  rim.turn([[.438,.015,SEAL],[.502,.015,IRON],[.502,.108,BRASS],[.438,.108,IRON]],32);
  for (let i=0; i<16; i++) {
    const a = i*TAU/16, high = crest[Math.round(i*1.5)%24];
    if (high < .16 || !i) continue;
    const h = high*.81;
    rim.turn([[.458,.093,IRON],[.595,.093,IRON],[.595,h,STEEL],[.568,h+.019,i%3 ? RUST : BRASS],
      [.479,h+.019,CUT],[.458,h,STEEL]],2,a-.168,a+.168);
    rim.turn([[.413,.035,IRON],[.476,.035,IRON],[.476,h,BRASS],[.413,h,STEEL]],1,a-.036,a+.036);
  }
  // The sheared side has only the embedded mounting bolts left.
  for (const i of [3,12,15,21]) {
    const [x,,z] = radial(.728,0,i*TAU/24);
    const h = crest[i];
    rim.bar(x,h*.68,z,.078,h*.64,.078,IRON);
    rim.bar(x,h+.01,z,.061,.02,.061,BRASS,.012,Y);
  }
  for (const side of [-1,1]) {
    mast.bar(.4,.2,side*.036,1.46,.02,.018,IRON);
    mast.bar(.4,.242,side*.036,1.46,.016,.018,side<0 ? RUST : STEEL);
    for (let i=0;i<12;i++) {
      const x = -.273+i*.115, d = i%2 ? 1 : -1;
      mast.loft([-1,1].map(k => [[-.008,-.006],[.008,-.006],[.008,.006],[-.008,.006]]
        .map(([u,v]) => [x+k*.051,.22+v+k*d*.021,side*.032-u])),STEEL);
    }
  }
  for (const x of [-.3,-.125,.26,.66,.98,1.105]) mast.bar(x,.22,0,.047,.06,.09,BRASS,.011,X);
  for (let i=0;i<10;i++) {
    const x = -.1+i*.098, dir = i%2 ? 1:-1;
    mast.loft([-1,1].map(k => [[-.006,-.005],[.006,-.005],[.006,.005],[-.006,.005]]
      .map(([u,v])=>[x+k*.049,.239+v,k*.032*dir-u])),i%4 ? IRON : RED);
  }
  mast.bar(.902,.224,0,.183,.049,.068,IRON,.012,X);
  mast.bar(-.257,.22,0,.112,.039,.045,RED);
  mast.factor = [.22,.19,.16,1];
}

// Shadow Plinth. Strapped stone courses, a recessed spine and two sloping
// buttresses carry a hooded optical drum. The signal always points along +X.
function orcus(stone, lamp) {
  function course(rows, paint) {
    stone.loft(rows.map(([y,w,d,c,x=0]) => octagon(w,d,c).map(([u,v])=>[u+x,y,-v])),paint);
  }
  course([[0,.392,.296,.074],[.038,.42,.32,.09],[.117,.42,.32,.09],
    [.158,.372,.284,.073],[.172,.372,.284,.073],[.193,.33,.25,.06]],
  i => [SEAL,STEEL,BONE,IRON,CUT][i]);
  course([[.193,.26,.212,.05],[.235,.237,.182,.04],[.262,.237,.182,.04],
    [.32,.185,.142,.03],[.905,.129,.11,.02],[1.215,.129,.11,.02],
    [1.258,.151,.143,.026],[1.327,.132,.12,.024],[1.4,.073,.068,.016]],
  (i,j) => [CUT,IRON,BONE,j%2 ? CUT : BONE,STEEL,BRASS,CUT,BONE][i]);
  for (const side of [-1,1]) {
    course([[.175,.061,.106,.023,side*.258],[.245,.061,.106,.023,side*.258],
      [.672,.037,.08,.016,side*.165],[.737,.023,.056,.012,side*.149]],i=>[IRON,STEEL,CUT][i]);
    for (const face of [-1,1]) {
      stone.bar(.265*side,.144,.205*face,.08,.102,.07,IRON,.014,Y);
      stone.bar(.265*side,.2,.205*face,.059,.014,.05,BRASS,.01,Y);
    }
    stone.bar(-.085,.765,side*.115,.06,.97,.034,IRON);
    stone.bar(-.085,.752,side*.137,.018,.827,.015,BRASS);
    stone.bar(.08,1.049,side*.12,.104,.335,.035,STEEL,.012,Y);
  }
  for (const [y,w,d] of [[.386,.204,.152],[.848,.158,.14],[1.239,.157,.148],[1.309,.144,.138]]) {
    course([[y-.021,w-.008,d-.008,.026],[y-.012,w,d,.026],[y+.012,w,d,.026],[y+.02,w-.008,d-.008,.026]],
      i=>[IRON,y>1.3 ? BRASS : STEEL,CUT][i]);
  }
  for (const side of [-1,1]) {
    stone.bar(.102,1.05+side*.129,0,.18,.032,.276,IRON,.012,X);
    stone.bar(.193,1.05+side*.129,0,.018,.032,.26,BRASS);
  }
  const lensAxis = ([u,v,w])=>[v,1.05-u,w];
  stone.turn([[.074,.113,SEAL],[.114,.113,IRON],[.114,.171,BRASS],
    [.101,.192,CUT],[.079,.192,IRON]],20,0,TAU,lensAxis);
  lamp.turn([[.021,.12,RUST],[.08,.12,BRASS],[.08,.181,BRASS],
    [.066,.193,BONE],[.021,.195,BRASS]],16,0,TAU,lensAxis);
  lamp.bar(.188,1.05,0,.024,.055,.055,BRASS,.014,X);
  for (const side of [-1,1]) lamp.bar(.154,1.05+side*.118,0,.059,.024,.095,BRASS);
  lamp.emission = [.8,.2,.012];
}

// The split glacier. The two lips follow the same fault at different
// heights. A layer of blue ice turns back under the fault. Survey shoes
// are pinned on both sides of it, leaving the dark open chord clear.
function haumea(ice, floor) {
  const cut = [
    // Z, lateral shear, slab extent, crest
    [-.85, .01,.59,.082],[-.785,-.027,.77,.13],[-.71,-.041,.83,.149],
    [-.524,.043,.936,.108],[-.408,.03,1,.138],[-.333,-.033,.94,.16],
    [-.168,-.058,1.04,.116],[-.122,-.017,1.008,.119],[.07,.04,1.022,.128],
    [.186,.028,.971,.146],[.221,-.011,.921,.124],[.396,-.038,.938,.134],
    [.494,-.017,.851,.145],[.624,.041,.865,.153],[.646,.025,.789,.108],
    [.745,-.036,.74,.13],[.85,-.025,.51,.097],
  ];
  const frost = 0xdcffff, blue = 0x4092bf, deep = 0x104671;
  for (const sign of [-1,1]) {
    const rows = cut.map(([z,bend,r,crest],i) => {
      const wobble = Math.sin(i*7.36+sign);
      const throat = .221 + sign*bend;
      const outside = r + (i===6 ? 0 : .017*wobble);
      const ridge = crest - .017 + .017*wobble;
      // Small dark veins divide the raised windward folds.
      const bank = throat + (outside-throat)*(.43+.075*wobble);
      const row = [[throat+.024,.01],[outside-.173,.01],[outside-.052,.026],
        [outside,.052],[outside-.025,.075],[outside-.105,ridge*.89],
        [bank+.026,ridge*.84],[bank,.072],[bank-.012,ridge*.86],
        [throat+.082,ridge],[throat+.012,ridge*.87],[throat,.057],
        [throat+.011,.049],[throat,.042]];
      return row.map(([x,y])=>[sign*x,y,z]);
    });
    const tones = [deep,blue,0x4f879c,0x96cce3,0xb6dff3,0xbce1f7,0x65afcc,
      0x3c809f,0xcdf6ff,frost,0x5ac4fb,0x225c79,0x62aac3,deep];
    if (sign < 0) rows.reverse();
    ice.loft(rows,(i,j)=>j===5 && (i+sign)%4===0 ? 0x8db6d2 : tones[j]);
    // Thin crystalline fins pushed up by the fault. The unsupported tips
    // lean outwards, following the length of the ice rather than the grid.
    for (let i=2;i<cut.length-2;i+=2) {
      const [z,bend,,h] = cut[i];
      const x = sign*.271+bend, top = i===4 ? .19 : h+.018;
      const span = Math.min(.118,(cut[i+1][0]-cut[i-1][0])*.34);
      const points = [[-.035,-span],[.041,-span*.53],[.029,span],[-.031,span*.65]];
      ice.loft([[.045,1,0],[top-.012,.59,sign*.029],[top,.336,sign*.042]]
        .map(([y,scale,shift])=>points.map(([u,v])=>[x+u*scale+shift,y,z-v*scale])),
      (k,j)=>k ? frost : [blue,0x88dbf0,0x5facdd,0xa9e7ff][j]);
    }
    for (const [i,z] of [-.52,-.038,.473].entries()) {
      const x = sign*(i===1 ? .461 : .418);
      ice.bar(x,.109,z,.281,.078,.102,SEAL);
      ice.bar(x,.147,z,.271,.022,.094,STEEL);
      ice.bar(x,.158,z,.114,.015,.053,BRASS);
      for (const d of [-.09,.09]) {
        ice.bar(x+d,.154,z,.059,.04,.072,IRON);
        ice.bar(x+d,.179,z,.039,.011,.039,BONE);
      }
      ice.bar(x-sign*.113,.166,z,.039,.031,.092,RED);
    }
  }
  // The old separate floor floated below the gap. Seat the broken channel
  // inside both banks, preserving the overall dimensions and open upper lip.
  ice.sharedTrough = floor.sharedTrough = true;
  floor.factor = [.105,.133,.174,1];
  const trough = cut.slice(2,-2).filter((_,i)=>i%2===0).map(([z,bend],i) => {
    const end = i===0 || i===6;
    const z0 = end ? Math.sign(z)*.725 : z;
    const low = -.091+.01*Math.sin(7*i);
    const toe = end ? .305 : .36;
    const gap = .054+.021*Math.cos(i*3.6);
    return [[-toe,.01],[-.113+bend,low-.026],[bend,-.13],[.11+bend,low-.02],
      [toe,.01],[toe,.03],[gap+bend,low*.56],[bend,low],[-gap+bend,low*.66],[-toe,.03]]
      .map(([x,y])=>[x,y,z0]);
  });
  // The old ice map continues into the break. Only the deep unlit slot
  // is untextured, with all vertices inside the throat below the surface.
  for (let i=1;i<trough.length;i++) {
    const a=trough[i-1], b=trough[i];
    for (let j=0;j<a.length;j++) {
      const k=(j+1)%a.length;
      const skin=j===6 || j===7 ? floor : ice;
      const tint=[deep,0x113754,0x0c2a41,deep,deep,i%2 ? 0x24638b : blue,
        0x061524,0x030b16,i%2 ? blue : 0x236792,deep][j];
      skin.face([a[j],a[k],b[k]],tint);
      skin.face([b[k],b[j],a[j]],tint);
    }
  }
  for (const row of [trough[0],trough.at(-1)]) {
    for (let j=0;j<4;j++) {
      const face = [row[j],row[j+1],row[8-j],row[9-j]];
      ice.face(row===trough[0] ? face.reverse() : face, deep);
    }
  }
  // Test the actual edge crossing at flight height as well as the vertices.
  for (const skin of [ice,floor]) {
    const xyz=skin.positions;
    for (let i=0;i<skin.indices.length;i++) {
      let a=3*skin.indices[i], b=3*skin.indices[i%3===2 ? i-2 : i+1];
      if (xyz[b+1]>xyz[a+1]) [a,b]=[b,a];
      if (xyz[a+1]<=0) continue;
      const t=xyz[b+1]>=0 ? 1 : xyz[a+1]/(xyz[a+1]-xyz[b+1]);
      if (Math.sign(xyz[a])*(xyz[a]+(xyz[b]-xyz[a])*t)<.15) throw Error('Obstructed fracture lip');
    }
  }
}

// The Io cruiser lost the whole aft crossing. One arm survives as a
// scorched radiator, the other has torn back to three unequal stringers.
// The frames remain open over the wreck's walkable-looking nave.
function ioWreck(hull, arms) {
  const frames = [
    // Z, half beam, left and right wall heights
    [-1.32,.088,.129,.14],[-1.14,.149,.222,.197],[-.954,.19,.257,.216],
    [-.859,.183,.192,.249],[-.72,.213,.369,.295],[-.495,.227,.439,.357],
    [-.326,.226,.418,.428],[-.122,.219,.459,.435],[.118,.211,.452,.449],
    [.26,.176,.424,.45],[.4,.13,.188,.244],
  ];
  hull.loft(frames.map(([z,w])=>[
    [-w*.7,0],[w*.7,0],[w,.058],[w,.12],[w*.86,.152],
    [-w*.86,.152],[-w,.12],[-w,.058],
  ].map(([x,y])=>[x,y,z])),(i,j)=>[IRON,STEEL,IRON,CUT,i%3===0 ? IRON : STEEL,CUT,IRON,STEEL][j]);
  hull.bar(0,.155,-.424,.145,.018,1.284,SEAL);
  for (const sign of [-1,1]) {
    const wall = frames.slice(2).map(([z,w,l,r])=>{
      const top = sign>0 ? r:l;
      return [[w-.062,.119],[w,.109],[w-.007,top-.03],[w-.039,top],[w-.068,top-.036]]
        .map(([x,y])=>[sign*x,y,z]);
    });
    if (sign<0) wall.reverse();
    hull.loft(wall,(i,j)=>[SEAL,i%3===0 ? STEEL : 0x53606a,CUT,BRASS,IRON][j]);
    for (const [i,[z,w,l,r]] of frames.entries()) {
      if (i<2 || i>9) continue;
      const top = sign>0 ? r:l;
      const x = sign*(w-.012);
      hull.bar(x,(top+.066)/2,z,.048,top-.066,.041,i===7 ? RUST : IRON,.009,Y);
      hull.bar(x,top,z,.049,.027,.045,i%3===0 ? BRASS : CUT);
      hull.bar(x,.126,z,.05,.058,.07,sign===1 ? RED : STEEL);
    }
    // Broken conduit protruding at the end of each wall.
    hull.loft([[-1.178,.133,.133],[-.954,.172,.217],[-.72,.173,.293]]
      .map(([z,x,y])=>[[-.012,-.014],[.012,-.014],[.012,.014],[-.012,.014]]
        .map(([u,v])=>[sign*x+u,y+v,z])),RUST);
    hull.bar(sign*.108,.17,-.433,.026,.046,1.021,STEEL);
    hull.bar(sign*.108,.198,-.433,.012,.011,1.01,BRASS);
  }
  for (let i=0;i<11;i++) {
    const z = -.987+i*.093;
    hull.bar(0,.17,z,.19,.019,.026,i%4 ? STEEL : RUST);
  }
  // Only two of the old pressure arches remain. The second spans
  // the empty engineering compartment, the first ends in a snapped rib.
  for (const [z,top] of [[-.311,.504],[.131,.56]]) {
    for (const side of [-1,1]) {
      const short = z<0 && side<0;
      const path = [[.202,.319],[.178,top-.077],[short ? .124:.088,top-.016]];
      hull.loft(path.map(([x,y])=>[[-.016,-.026],[.016,-.026],[.016,.026],[-.016,.026]]
        .map(([u,v])=>[side*x+u,y,z-v])),(i,j)=>j===2 ? BONE : IRON);
    }
    if (z>0) hull.bar(0,top-.02,z,.199,.04,.053,STEEL);
  }
  hull.bar(0,.272,.302,.303,.246,.049,IRON,.029);
  for (const x of [-.09,0,.09]) hull.bar(x,.284,.33,.054,.132,.014,SEAL);
  // Copper-red fins still hang from the surviving spar.
  arms.bar(-.467,.147,.13,.586,.118,.18,IRON,.024,X);
  arms.bar(-.462,.208,.122,.56,.012,.134,RUST);
  for (let i=0;i<7;i++) {
    const x = -.716+i*.067;
    arms.bar(x,.219,.124,.042,.025,.139,i%3===0 ? BRASS : RED);
  }
  for (const x of [-.73,-.445,-.255]) arms.bar(x,.16,.13,.039,.18,.18,STEEL,.016,X);
  arms.bar(.31,.157,-.19,.258,.156,.18,STEEL,.026,X);
  for (const [i,to] of [.533,.6,.477].entries()) {
    const z = -.251+i*.061;
    arms.bar((to+.37)/2,.149+i*.018,z,to-.37,.072,.043,IRON,.009,X);
    arms.bar(to-.014,.149+i*.018,z,.028,.073,.046,BRASS);
  }
  arms.bar(.347,.217,-.19,.097,.048,.18,RED);
}

const models = {
  'nyx-false-gate': nyx, 'hyperion-caved-shaft': hyperion, 'orcus-signal-plinth': orcus,
  'haumea-fracture-mouth': haumea, 'io-reach-wreck': ioWreck,
};

function footprint(parts) {
  const positions = parts.map(p => p.getAttribute('POSITION'));
  const bound = (read, choose) => [0,1,2].map(k => choose(...positions.map(p => p[read]([])[k])));
  return [...bound('getMin',Math.min), ...bound('getMax',Math.max)];
}

const [source, output, ...keys] = process.argv.slice(2);
if (!output) throw Error('Expected source and output places directories');
mkdirSync(output,{recursive:true});
const io = new NodeIO();
for (const key of keys.length ? keys : Object.keys(models)) {
  if (!Object.hasOwn(models, key)) throw Error('Unknown landmark: '+key);
  const name = 'place_'+key.replaceAll('-','_')+'.glb';
  const doc = await io.read(resolve(source,name));
  const parts = doc.getRoot().listMeshes().flatMap(m=>m.listPrimitives());
  if (parts.length !== 2) throw Error('Expected two surfaces: '+key);
  const bounds = footprint(parts);
  const skins = [new Skin(),new Skin()];
  models[key](...skins);
  for (const [i, skin] of skins.entries()) {
    skin.fit(doc,parts[i]);
    if (skin.emission) parts[i].getMaterial().setEmissiveFactor(skin.emission);
  }
  const tris = skins.reduce((sum,s)=>sum+s.indices.length/3,0);
  if (footprint(parts).some((v,i)=>Math.abs(v-bounds[i]) > .00001)) throw Error('Changed silhouette bounds: '+key);
  console.log(key, tris, 'triangles');
  await io.write(resolve(output,name),doc);
}
