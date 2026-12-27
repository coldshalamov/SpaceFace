import * as THREE from 'three';

// The open cut lies between 5 and 0. The two centre pairs are mounted
// opposite ways up, exposing the other face of each split. Local +X is
// outboard. The contact normal to the next wheel is (-.471, 0, ±.882).
const order = [0, 1, 2, 1, 2, 3];
export function millstoneFor(data) {
  return data?.millId === 'ceres_the_mill' && Number.isInteger(data.millHalf)
    ? order[data.millHalf] ?? -1 : -1;
}

// Ridge height, keel depth, dip, direction of the main break, height of the
// displaced bed and which cheek is exposed at the entrance. The weight of a
// slab and the direction of its layers needn't follow the axis of the mill.
const stones = [
  { high:.82, low:.59, dip:.51, axis: .85, bed:-.23, entry:-1, color:[1.02,.90,.72] }, // split limestone
  { high:.54, low:.88, dip:-.37, axis:2.51, bed:.14, entry:0, color:[.52,.57,.64] }, // slate wedge
  { high:.91, low:.46, dip:.24, axis:-.61, bed:-.09, entry:0, color:[1.16,.74,.48] }, // ironstone
  { high:.61, low:.75, dip:-.65, axis:1.72, bed:.21, entry:1, color:[.76,.74,.65] }, // sheared chalk
];
const N = 24;
const levels = [-.95,-.79,-.61,-.435,-.26,-.14,-.056,0,.079,.18,.36,.54,.72,.92];
const clip = value => Math.max(0, Math.min(1, value));
const mix = (a, b, t) => a + (b - a) * t;

export function buildMillstone(shape) {
  const { high, low, dip, axis, bed, entry, color } = stones[shape];
  const ca = Math.cos(axis), sa = Math.sin(axis);
  const points = [];
  function sample(i, level, j) {
    // Stagger the vertices of the two broken caps. Preserve one complete
    // outline at radius 1 so the native 85 m disc matches even a torn cheek.
    const t = (i + (j % 2) * .43) * Math.PI * 2 / N;
    const c = Math.cos(t), s = Math.sin(t);
    const pressure = -.471*c + .882*Math.abs(s);
    const nip = entry*s > 0 ? 0 : clip((pressure - .37) * 2.1);
    const rake = .067*Math.sin(t*4 + axis) + .04*Math.cos(t*7 - axis);
    const chip = Math.sin(i*7.23 + axis*5.34 + j*2.74) * Math.cos(t*3 - j*1.25);
    const up = level > 0;
    const distance = Math.abs(level);
    const free = clip(distance*3);
    const r = Math.sqrt(1 - level*level);
    const along = r * (c*ca + s*sa);
    const across = r * (s*ca - c*sa);
    // A ragged slip cuts the crown in two. On the underside a different
    // fracture takes a whole corner with it, leaving a projecting heel.
    const split = along + (up ? .26 : -.24) + .16*across + .05*chip;
    const gap = clip(1 - Math.abs(split)*6);
    const shear = clip(split * 5 + .5);
    const tear = clip(((up ? across : -along) + .21*level - .27)*2.7);
    const lobe = up ? .32*tear + .17*gap : .24*tear + .11*gap;
    const edge = clip(1 - distance * 6) * nip;
    const broken = r * (1 + free*(rake + .063*chip - lobe));
    const nick = nip * clip(.55 + .8*chip + .31*Math.cos(5*t + axis));
    const gouge = distance > 0 && distance < .1 ? .049*nick : 0;
    const radius = Math.min(1, mix(broken, 1 - .06*distance, edge)) - gouge;
    const lean = distance*distance * (up ? .24 : -.31);
    const x = radius*c + lean*ca, z = radius*s + lean*sa;
    const limit = Math.max(1, Math.hypot(x,z));
    const strike = (up ? across : -along) * .32 + (shear - .5)*.22;
    const thickness = (up ? high : low) + strike - .25*gap - .16*tear + .075*chip;
    // A crushed seam only at a neighbour, not a metal belt around a rock.
    const roll = (.14*along + .10*across + rake + .03*chip) * (1 - .82*nip) * r;
    const h = level * Math.max(.30, thickness) + roll;
    const abrasion = nip * clip((.18 - distance + .089*chip)*10);
    const polished = abrasion * clip((.038 - Math.abs(level - .053*chip))*23 + .48);
    const rust = (abrasion - polished) * clip(.55 + .9*chip + .5*s);
    // Rejoin the dipping bed with a deliberate offset across the slip.
    // The pale quartz line frays into dark powder in the crevice.
    const strata = h + dip*across - bed + .23*(shear - .5) + .043*chip;
    const shelf = clip(.5 - strata*4);
    const quartz = clip(1 - Math.abs(strata)*7.5) * (1 - .60*gap);
    const vein = clip(1 - Math.abs(strata + .16)*8);
    const fault = gap * (.58 + .42*free);
    const shadow = (1 - .74*fault) * (1 - .60*vein) * (1 + .19*chip) * (1 - 12*gouge);
    const mark = entry*s > .50 && c < -.10 && level > .08 && level < .5 ? 1 : 0;
    const pale = 1.28*quartz + mark*clip(.95 - .65*chip) + 1.09*polished;
    const rock = (1 - .46*shelf) * (1 - .64*abrasion);
    points.push({
      x:x/limit, y:h, z:z/limit,
      color: [
        (color[0]*rock + 1.34*pale + 1.69*rust)*shadow,
        (color[1]*rock + 1.24*pale + .64*rust)*shadow,
        (color[2]*rock + 1.06*pale + .24*rust)*shadow,
      ],
      pbr: [.98 - .49*fault - .19*vein, .91 - .59*polished - .095*quartz,
        .02 + .56*polished + .22*rust, 1.13 + .34*fault - .69*polished - .34*quartz],
    });
  }
  for (let j = 0; j < levels.length; j++) {
    for (let i = 0; i < N; i++) sample(i, levels[j], j);
  }
  const base = points.length;
  sample(0, -1, 0);
  sample(0, 1, 0);

  // Project the rock scan on the dominant plane of each facet. Split the
  // index at real changes of projection, never stretch one strip over a
  // pole. The six sets of indices also give hard lips to the steep breaks.
  const positions = [], uv = [], colors = [], pbr = [], indices = [];
  const used = new Uint16Array(points.length * 6);
  function corner(id, plane) {
    const k = 6*id + plane;
    if (!used[k]) {
      const p = points[id];
      positions.push(p.x, p.y, p.z);
      colors.push(...p.color);
      pbr.push(...p.pbr);
      const u = plane < 2 ? -p.z : p.x;
      const v = plane === 2 || plane === 3 ? -p.z : p.y;
      uv.push((plane % 2 ? -u : u)*.96 + axis, v*.96 + bed);
      used[k] = positions.length / 3;
    }
    indices.push(used[k] - 1);
  }
  function facet(a, b, c) {
    const p = points[a], q = points[b], r = points[c];
    const ux = q.x-p.x, uy = q.y-p.y, uz = q.z-p.z;
    const vx = r.x-p.x, vy = r.y-p.y, vz = r.z-p.z;
    const x = uy*vz - uz*vy, y = uz*vx - ux*vz, z = ux*vy - uy*vx;
    const plane = Math.abs(y) > Math.max(Math.abs(x),Math.abs(z)) ? y > 0 ? 2 : 3
      : Math.abs(x) > Math.abs(z) ? x > 0 ? 0 : 1 : z > 0 ? 4 : 5;
    corner(a, plane); corner(b, plane); corner(c, plane);
  }
  for (let i = 0; i < N; i++) {
    const next = (i + 1) % N;
    facet(base, i, next);
    facet(base + 1, base - N + next, base - N + i);
    for (let j = 0; j < levels.length - 1; j++) {
      const a = j*N+i, b = j*N+next;
      if (j % 2) {
        facet(a, a+N, b+N);
        facet(a, b+N, b);
      } else {
        facet(a, a+N, b);
        facet(b, a+N, b+N);
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.name = 'Ceres_Millstone_' + shape;
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions,3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv,2));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors,3));
  geometry.setAttribute('sfGeologyPbr', new THREE.Float32BufferAttribute(pbr,4));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  return geometry;
}
