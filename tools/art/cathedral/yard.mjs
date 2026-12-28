// Static shipbuilding primitives. All dimensions are metres. Face-local
// normals and metric UVs keep the texel density of a girder as it tapers.
import { Vector3 } from 'three';

export const NAVY = 0, CHAR = 1, RUST = 2, WHITE = 3, AMBER = 4, BONE = 5, CABIN = 6, PIPE = 7;
export const V = (x, y, z) => new Vector3(x, y, z);
const Y = V(0, 1, 0), Z = V(0, 0, 1);
const metres = [22, 18, 14, 16, 12, 28, 16, 19];
export const CENTER_X = 16.00636548, CENTER_Z = -12.99468677;

function surface() {
  return { p: [], n: [], t: [], uv: [], ix: [] };
}
function axes(a, b, ref) {
  const u = b.clone().sub(a).normalize();
  const w = u.clone().cross(ref || (Math.abs(u.y) > .948 ? Z : Y)).normalize();
  return [w.clone().cross(u), w];
}
function from(p) {
  return p.isVector3 ? p : new Vector3(...p);
}

export function yard(lod, { originX = CENTER_X, originZ = CENTER_Z, slots = 8, faceMap, onClosedBeam } = {}) {
  const sections = Array.from({ length: slots }, surface);
  const close = lod === 0, mid = lod !== 2;
  // Give every broad panel a proper coordinate frame. Top and bottom
  // never share normals with the plate edge. The two small signal maps
  // use a register of lamp apertures instead of tiling as metal.
  function quad(m, a, b, c, d, uv, outward, cap = false) {
    const bucket = sections[m], base = bucket.p.length / 3;
    const t = b.clone().sub(a), bitangent = d.clone().sub(a);
    const n = t.clone().cross(bitangent).normalize();
    if (!n.lengthSq() || n.dot(c.clone().sub(b).cross(d.clone().sub(b))) <= .00001) {
      throw new Error('Folded facet in ' + m + ': ' + [a,b,c,d].map(v => v.toArray()).join('/'));
    }
    const flip = outward && n.dot(outward) < 0;
    if (flip) n.negate();
    const metric = !faceMap && !uv && m !== WHITE && m !== AMBER && m !== RUST;
    const [x, y, width, height] = faceMap ? faceMap(m,t.length(),bitangent.length(),a,uv)
      : uv || ((m === WHITE || m === AMBER)
      ? [.025, .04, .95, .21]
      : m===RUST ? [0,.023,t.length()/14,Math.min(.35, bitangent.length()/14)]
      : [0, 0, t.length()/metres[m], bitangent.length()/metres[m]]);
    t.normalize();
    // Fan-quad caps are trapezoids. Sending each through all four corners
    // of a UV rectangle stretched a cable loom over each narrow wedge.
    // Project through one common frame per cap, including its bevels.
    if (metric && cap) t.crossVectors(Math.abs(n.y) > .94 ? Z : Y, n).normalize();
    const down = metric ? n.clone().cross(t).multiplyScalar(flip ? -1 : 1) : null;
    if (width < 0) t.negate();
    const hand = (flip ? -1 : 1) * Math.sign(width * height);
    for (const p of [a, b, c, d]) {
      bucket.p.push(p.x + originX, p.y, p.z + originZ);
      bucket.n.push(n.x, n.y, n.z);
      bucket.t.push(t.x, t.y, t.z, hand);
      if (metric) bucket.uv.push(t.dot(p)/metres[m], down.dot(p)/metres[m]);
    }
    if (!metric) bucket.uv.push(x,y, x+width,y, x+width,y+height, x,y+height);
    if (flip) bucket.ix.push(base,base+2,base+1, base,base+3,base+2);
    else bucket.ix.push(base,base+1,base+2, base,base+2,base+3);
  }
  // Sculta cuts the windows through the load-bearing frames. Project in
  // the dominant plane so even hole reveals have a useable texel basis.
  function facet(m, a, b, c, project) {
    const normal = b.clone().sub(a).cross(c.clone().sub(a)).normalize();
    if (!normal.lengthSq()) throw new Error('Degenerate frame in material '+m);
    const reference = Math.abs(normal.y) < .84 ? Y : Z;
    const tangent = reference.clone().cross(normal).normalize();
    const down = tangent.clone().cross(normal);
    const bucket = sections[m], base = bucket.p.length / 3;
    for(const p of [a,b,c]) {
      bucket.p.push(p.x+originX, p.y, p.z+originZ);
      if (project) bucket.uv.push(...project(p,tangent,down));
      else bucket.uv.push(tangent.dot(p)/metres[m],down.dot(p)/metres[m]);
      bucket.n.push(normal.x,normal.y,normal.z);
      bucket.t.push(tangent.x,tangent.y,tangent.z,-1);
    }
    bucket.ix.push(base,base+1,base+2);
  }
  // Width is measured across the beam. Height is measured along the
  // projection of the chosen "up" direction (Y unless the beam is vertical).
  function beam(m, start, end, width, height = width, opts = {}) {
    const a = from(start), b = from(end), [v,w] = axes(a,b,opts.up);
    const width2 = opts.endWidth ?? width, height2 = opts.endHeight ?? height;
    const bevel = opts.cut || 0;
    const outline = bevel ? [[-1+bevel,-1],[1-bevel,-1],[1,-1+bevel],[1,1-bevel],
      [1-bevel,1],[-1+bevel,1],[-1,1-bevel],[-1,-1+bevel]] : [[-1,-1],[1,-1],[1,1],[-1,1]];
    const rim = (p,h,z) => outline.map(([u,r]) => p.clone().addScaledVector(v, u * h / 2).addScaledVector(w, r * z / 2));
    const left = rim(a,height,width), right = rim(b,height2,width2);
    for (let j = 0; j < left.length; j++) {
      const k = (j+1) % left.length;
      const edge = bevel && j % 2;
      const paint = opts.edge != null && edge ? opts.edge : m;
      quad(paint,left[j],right[j],right[k],left[k],edge ? opts.edgeUV : j===1 && opts.topUV ? opts.topUV : opts.uv,
        left[j].clone().add(left[k]).addScaledVector(a,-2));
    }
    if (opts.open) return;
    // Match the emitted vertices' local frame without moving the cap UVs.
    if (onClosedBeam) {
      const local = p => V(p.x + originX, p.y, p.z + originZ);
      onClosedBeam(left.map(local), right.map(local));
    }
    for (const [points, p, q] of [[left,a,b],[right,b,a]]) {
      const normal = p.clone().sub(q);
      for (let j = 1; j < points.length - 2; j += 2) {
        quad(opts.cap ?? m, points[0], points[j], points[j+1], points[j+2],opts.capUV,normal,true);
      }
    }
  }
  function plate(m,p,dx,dy,dz,opts) {
    const [x,y,z] = p;
    beam(m,[x-dx/2,y,z],[x+dx/2,y,z],dz,dy,opts);
  }
  // A spun section including the inside of a nozzle or its armoured
  // ferrule. Points are [axial distance, radius, material of previous span].
  function lathe(center, axis, profile, sides, { start=0, arc=2*Math.PI } = {}) {
    const origin = from(center), u = from(axis).clone().normalize();
    const [y,z] = axes(new Vector3(),u);
    let prev;
    for (const [x,r,m,uv] of profile) {
      const rim = [];
      for (let i = 0; i <= sides; i++) {
        const t = start + arc*i/sides;
        const p = origin.clone().addScaledVector(u,x).addScaledVector(y,Math.cos(t)*r).addScaledVector(z,Math.sin(t)*r);
        rim.push(p);
        // Increasing angle runs around the shaft. A negative axial step is
        // the return wall inside the nozzle and must light on the other side.
        if (i && prev) quad(m,prev[i-1],prev[i],p,rim[i-1],uv);
      }
      prev = rim;
    }
  }
  function cable(m, start, end, sag, r=.36, steps=9) {
    const a = from(start), b = from(end), down = from(sag);
    let prev = a;
    for (let i=1; i<=steps; i++) {
      const t = i/steps;
      const next = a.clone().lerp(b,t).addScaledVector(down,4*t*(1-t));
      beam(m,prev,next,r,r,{open:true});
      prev = next;
    }
  }
  function light(m,a,b,w,h=w,row=0) {
    const uv = [.03,.025+.25*row,.94,.20];
    beam(m,a,b,w,h,{uv,capUV:uv});
  }
  return { sections, close, mid, lod, beam, plate, light, cable, lathe, quad, facet };
}
