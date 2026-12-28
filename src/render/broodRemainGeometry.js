// Brood ammunition. Coordinates are in units of the payload radius, centred
// on its existing tumble pivot. Shapes bake once into the factory cache.
import * as THREE from 'three';

const TAU = Math.PI * 2;
const seam = [.085, .044, .14], cut = [1.62, 1.76, 2.35], bone = [1.25, 1.34, 1.64];
const shade = (c, s) => Array.isArray(c) ? c.map(x => x * s) : [c * s, c * s, c * s];

// Duplicate the boundary of each plate for a hard highlight. Share vertices
// within each face. All colors are linear multipliers on the family finish.
class Carapace {
  points = [];
  colors = [];
  indices = [];

  face(points, paint, next = paint) {
    const start = this.points.length / 3;
    const rgb = shade(paint, 1), end = shade(next, 1);
    for (let i = 0; i < points.length; i++) {
      this.points.push(...points[i]);
      this.colors.push(...(i < 2 ? rgb : end));
    }
    for (let i = 2; i < points.length; i++) this.indices.push(start, start + i - 1, start + i);
  }

  // Rows are [distance, height radius, width radius, color to next row].
  // Sweep counter-clockwise in the YZ plane, including the broken end caps.
  tube(rows, sides, bend = (x,y,z) => [x,y,z], finish = null) {
    const rings = rows.map(([x,h,w], j) => Array.from({length:sides}, (_, i) => {
      const a = TAU * i / sides;
      return bend(x, h * Math.cos(a), w * Math.sin(a), i, j);
    }));
    this.face([...rings[0]].reverse(), rows[0][3] ?? seam);
    for (let j = 0; j < rings.length - 1; j++) {
      const a = rings[j], b = rings[j + 1], color = rows[j][3] ?? 1;
      for (let i = 0; i < sides; i++) {
        const k = (i + 1) % sides;
        const paint = finish ? finish(color, i, j) : color;
        // A dark root under each new growth band, with a brighter leading lip.
        this.face([a[i], a[k], b[k], b[i]], shade(paint, .58), shade(paint, 1.21));
      }
    }
    this.face(rings.at(-1), rows.at(-1)[3] ?? seam);
    return this;
  }

  geometry(blend = .64) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.points, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.colors, 3));
    g.setIndex(this.indices);
    g.computeVertexNormals();
    // Round the highlight over adjoining plates, stopping at hard cuts. Bake
    // this while the recipe is built so tumble needs no shader or normal pass.
    if (blend) {
      const normal = g.attributes.normal;
      const adjacent = new Map();
      for (let i = 0; i < normal.count; i++) {
        const key = this.points.slice(i*3, i*3+3).join(',');
        if (!adjacent.has(key)) adjacent.set(key, []);
        adjacent.get(key).push(i);
      }
      const sum = new THREE.Vector3();
      for (const group of adjacent.values()) {
        const faces = group.map(i => new THREE.Vector3().fromBufferAttribute(normal, i));
        faces.forEach((face, j) => {
          sum.set(0,0,0);
          for (const other of faces) if (face.dot(other) > .14) sum.add(other);
          sum.normalize().lerp(face, 1-blend).normalize();
          normal.setXYZ(group[j], sum.x, sum.y, sum.z);
        });
      }
    }
    return g;
  }
}

const upright = (x,y,z) => [z,x,y];
const stripe = (c,i) => shade(c, [1,.66,.35,.48,.71,1][i]);

// A serrated flake of mite shell with the darker underside still attached.
function flake() {
  return new Carapace().tube([
    [-.41,.048,.14,cut],[-.31,.084,.24,.54],[-.12,.116,.29,1],
    [.31,.056,.14,bone],[.56,.015,.028,seam],
  ], 5, (x,y,z,i,j) => [x + (j === 0 && i === 1 ? -.07 : 0), y + .08 - .73*x*x + .19*z, z + .11*x],
  (c,i) => shade(c,[1,.21,.1,.56,.78][i])).geometry();
}

function horn() {
  return new Carapace().tube([
    [-.48,.23,.47,.55],[-.19,.26,.45,1],[-.14,.21,.39,.24],
    [-.105,.23,.405,.95],[.15,.16,.31,.74],[.19,.128,.24,.23],
    [.22,.139,.25,1],[.49,.072,.13,bone],[.74,.01,.012,cut],
  ], 6, (x,y,z) => [x, y + .36*x*x - .038, z + .07*x*x], stripe).geometry();
}

// Split ridge at the root of the horn. The sunken end is its exposed marrow.
function boss() {
  return new Carapace().tube([
    [-.625,.125,.245,seam],[-.738,.165,.33,cut],[-.703,.24,.5,.44],
    [-.55,.297,.622,1],[-.34,.276,.54,.48],[-.25,.194,.41,seam],
  ], 8, (x,y,z,i,j) => [x + (j === 1 && i % 2 ? .085 : 0), y + .035, z],
  (c,i,j) => j > 1 ? shade(c,[1,.52,.27,.19,.25,.59,.9,1][i]) : c).geometry();
}

// Seven elastic lobes pulled toward the torn duct. The inner acid reservoir
// peeks through a narrowing gap at the root of each lobe.
function bladder() {
  return new Carapace().tube([
    [-.386,.12,.13,.21],[-.315,.369,.39,.46],[-.14,.5,.54,.75],
    [.105,.55,.58,.82],[.31,.426,.45,.62],[.428,.215,.23,.35],[.5,.09,.09,seam],
  ], 21, (x,y,z,i,j) => {
    // Lobes close into a round duct so neither end cap folds over a crease.
    const r = j === 0 || j === 6 ? 1 : (i % 3 ? 1.08 : .77) * (1 + .049 * Math.sin(i * 2 + j * .7));
    return [z*r + .23*x*x, x + y*.084, y*r];
  }, (c,i) => shade(c, i%3 === 1 ? 1.03 : .51)).geometry(.94);
}

function neck() {
  return new Carapace().tube([
    [-.18,.15,.15,.33],[-.09,.124,.124,.12],[-.035,.161,.161,bone],
    [.018,.139,.139,.29],[.071,.094,.094,.42],[.143,.127,.127,.12],
  ], 6, upright).geometry();
}

function crystal() {
  // Lean the cleavage plane across the crown. A narrow white edge catches
  // light on both sides while the smoky base remains visible through it.
  return new Carapace().tube([
    [-.51,.058,.078,.29],[-.24,.153,.137,.62],[.22,.131,.125,1],
    [.36,.12,.108,cut],[.585,.019,.021,bone],
  ], 5, (x,y,z,i,j) => [z + .057*x, x + (j === 3 ? .95*z : 0), y + .16*x*x],
  (c,i) => shade(c,[.18,1.44,.51,2.05,.32][i])).geometry(0);
}

function curl() {
  const rows = [];
  for (let i=0;i<=18;i++) {
    const t = i/18, r=(.172 - .088*t*t) * (i%2 ? 1 : .77);
    rows.push([t * 4.48, r, r*.93, i%2 ? .37 : 1]);
  }
  return new Carapace().tube(rows, 6, (a,y,z) => [
    Math.cos(a)*(.425+y), z + .047*Math.sin(a * 3), Math.sin(a)*(.425+y),
  ], (c,i) => shade(c,[.72,1.28,.71,.39,.27,.42][i])).geometry();
}

function sucker() {
  // Tilt the cup towards the open end of the curl. The rim frames a
  // genuinely recessed socket, even from a grazing camera.
  return new Carapace().tube([
    [-.15,.127,.143,.45],[-.054,.179,.2,.83],[.059,.19,.219,bone],
    [.116,.17,.191,cut],[.121,.121,.141,.19],[.018,.068,.084,seam],
  ], 9, (x,y,z) => [-z + .046*x,.85*x - .527*y,-.527*x - .85*y]).geometry();
}

const coil = x => .205 * Math.sin((x + 1.08) * 2.9);
function eel() {
  const rows = [];
  for (let i=0;i<=21;i++) {
    const t=i/21, joint=i%3, r=(.238 - .157*t)*[.74,1.13,.98][joint];
    rows.push([-1.1+2.2*t, r, r*.94, [seam,.89,.49][joint]]);
  }
  const body = new Carapace().tube(rows, 6, (x,y,z) => [x,y,z+coil(x)], stripe);
  for (const side of [-1,1]) {
    body.tube([[.96,.061,.07,.55],[1.15,.084,.119,1],[1.49,.019,.027,bone]], 5,
      (x,y,z) => [x,y+.14*(x-1),z+coil(1.1)+side*(x-.96)*.48]);
  }
  return body.geometry();
}

function eelHead() {
  const head = new Carapace().tube([
    [-1.405,.047,.104,cut],[-1.33,.117,.172,.42],[-1.19,.204,.222,1],
    [-1.07,.186,.23,.39],[-.994,.167,.207,bone],[-.93,.137,.18,.23],
  ], 6,(x,y,z) => [x,y,z+.21*(x+1.08)],stripe);
  for (const s of [-1,1]) head.tube([
    [-1.31,.032,.032,seam],[-1.22,.066,.057,.12],[-1.13,.041,.036,cut],
  ],5,(x,y,z)=>[x,y+.091,z+.151*s-.02]);
  return head.geometry();
}

function lamps() {
  const line = new Carapace();
  for (let i=0;i<7;i++) {
    const x=-.963+i*.314, r=.25-.17*(x+1.1)/2.2;
    line.tube([[-.57,.1,.12,.6],[0,.245,.293,1],[.48,.094,.122,bone]],4,
      (u,y,z)=>[x+u*r,(y+.91)*r,z*r+coil(x+u*r)]);
  }
  return line.geometry();
}

// Split a hollow shell down a jagged fault. Both halves have a dark lining
// and closed, pale cut edges so the underside survives a full tumble.
function dish() {
  const shell = new Carapace();
  const fault = [.04,.16,-.046,.093,-.073,.11,.02];
  const strips = [];
  for (let i=0;i<fault.length;i++) {
    const t = i/3-1, width = Math.sqrt(1-.92*t*t);
    const outer = [0,.48,.86,1].map((s,j) => [
      (1-s)*fault[i] + s*.61*width,
      (.37-.29*s*s)*width + .034*(i%2) + (j===2 ? .043 : 0),
      .579*t,
    ]);
    strips.push([...outer,...outer.map(([x,y,z])=>[x-.014,y-.079,z]).reverse()]);
  }
  for (let i=1;i<strips.length;i++) {
    const a=strips[i-1],b=strips[i];
    // The contour runs clockwise in XY, seen from the +Z end.
    for (let j=0;j<8;j++) {
      const k=(j+1)%8, paint = [1,.67,.34,bone,.27,.13,.18,cut][j];
      shell.face([a[j],b[j],b[k],a[k]],shade(paint,i%2 ? .84 : 1));
    }
  }
  for (let i=0;i<3;i++) {
    const a=strips[0], b=strips.at(-1);
    shell.face([a[i],a[i+1],a[6-i],a[7-i]],bone);
    shell.face([b[i],b[7-i],b[6-i],b[i+1]],bone);
  }
  return shell.geometry();
}

function charge() {
  return new Carapace().tube([
    [-.4,.203,.203,.38],[-.32,.265,.265,bone],[-.25,.263,.263,.29],
    [-.206,.222,.222,.8],[.087,.238,.238,.23],[.13,.204,.204,.52],
    [.24,.209,.209,.29],[.364,.16,.16,cut],[.384,.116,.116,seam],[.266,.085,.085,seam],
  ], 8, undefined, (c,i) => shade(c,[1,.67,.45,.22,.24,.51,.8,1][i])).geometry();
}

function fin() {
  return new Carapace().tube([
    [.015,.035,.086,.22],[.15,.039,.196,1],[.413,.018,.138,.57],[.5,.012,.08,cut],
  ], 4, (x,y,z)=>[x,y+.11+.31*x,z]).geometry();
}

export const remainShape = {
  flake, horn, boss, bladder, neck, crystal, curl, sucker, eel, eelHead, lamps, dish, charge, fin,
  splinter: () => new Carapace().tube([[-.31,.03,.05,.18],[-.18,.067,.093,1],[.35,.009,.02,cut]],4).geometry(),
  acid: () => new Carapace().tube([
    [-.324,.16,.16,.51],[-.16,.433,.456,.87],[.099,.497,.524,1],
    [.299,.378,.39,1],[.44,.155,.171,.67],
  ], 10,(x,y,z)=>[z+.23*x*x,x+y*.084,y]).geometry(),
  bead: () => new Carapace().tube([[-.115,.057,.067,.75],[.012,.122,.13,1],[.117,.062,.072,1]],7,upright).geometry(),
  tail: () => new Carapace().tube([[-.109,.077,.069,.66],[0,.091,.086,.43],[.19,.011,.011,cut]],5).geometry(),
  nose: () => new Carapace().tube([
    [-.681,.037,.049,cut],[-.607,.141,.159,.45],[-.469,.225,.231,.9],[-.351,.189,.184,seam],
  ], 7).geometry(),
  ember: () => new Carapace().tube([[.298,.058,.062,.42],[.436,.098,.086,1],[.542,.03,.038,bone]],6).geometry(),
};
