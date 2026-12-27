// Ceres' stalled rig and Vesta's stripped ore carrier. Distances are in
// landmark radii. The extrusion axis is +X, with +Y up as in the hull kit.
import * as THREE from 'three';

const SOOT = 0x191c24, SEAL = 0x29303b, IRON = 0x464e58, STEEL = 0x838e93;
const EDGE = 0xc7c7b9, BONE = 0xe0d7bb, OCHRE = 0xe1932f, OXIDE = 0x864327;
// Paint boundaries split the original skin. Stops can rake across a
// panel, e.g. the interrupted ivory service stripe on the driller.
const CHEEK = [[.63, IRON, .7], [.72, BONE, .79], [.76, IRON, .83], [.795, OCHRE, .865], [1, IRON]];
const PRIMER = 0xa34129, ROOF = 0x735044, GLASS = 0x163540, SLATE = 0x416679;

// Only the machined round faces share normals. Keep the paint breaks and
// plate edges hard. No decals, per-instance textures or hidden solid boxes.
function cast(draw) {
  const xyz = [], rgb = [], indices = [];
  const tint = new THREE.Color();
  function row(points, paint) {
    const start = xyz.length / 3;
    tint.setHex(paint);
    for (const point of points) {
      xyz.push(...point);
      // The belly sits in the reflected light beneath the working deck.
      const gain = 255 * (.53 + .47 * THREE.MathUtils.clamp((point[1] + .1) / .42, 0, 1));
      rgb.push(Math.round(gain * tint.r), Math.round(gain * tint.g), Math.round(gain * tint.b));
    }
    return start;
  }
  function face(paint, points) {
    const i = row(points, paint);
    for (let k = 2; k < points.length; k++) indices.push(i, i+k-1, i+k);
  }
  function strip(paint, a, b, loop = true) {
    const i = row(a, paint), j = row(b, paint);
    for (let k = 0; k < (loop ? a.length : a.length - 1); k++) {
      const l = (k + 1) % a.length;
      indices.push(i+k, i+l, j+l, i+k, j+l, j+k);
    }
  }
  // Each successive cross-section can carry a solid finish or individual
  // faces in roof, shoulder, wall, floor, wall, shoulder order.
  function join(a, b, paint) {
    for (let i = 0; i < a.length; i++) {
      const j = (i + 1) % a.length;
      const coat = Array.isArray(paint) ? paint[i] : paint;
      if (Array.isArray(coat)) {
        const at = (k, t) => a[k].map((v, axis) => v + t * (b[k][axis] - v));
        let left = a[i], right = a[j];
        for (const [t, color, opposite = t] of coat) {
          const l = at(i, t), r = at(j, opposite);
          face(color, [left, right, r, l]);
          left = l; right = r;
        }
      } else face(coat, [a[i], a[j], b[j], b[i]]);
    }
  }
  draw({ face, strip, join });
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(xyz, 3));
  geo.setAttribute('color', new THREE.Uint8BufferAttribute(rgb, 3, true));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function section(x, low, high, w, bevel = 0, z = 0) {
  return bevel ? [
    [x, high, z-w+bevel], [x, high, z+w-bevel], [x, high-bevel, z+w],
    [x, low, z+w], [x, low, z-w], [x, high-bevel, z-w],
  ] : [[x, high, z-w], [x, high, z+w], [x, low, z+w], [x, low, z-w]];
}

function beam(g, start, end, paint, tail = SEAL, head = IRON) {
  g.join(start, end, paint);
  g.face(tail, start.slice().reverse());
  g.face(head, end);
}

function ring(x, radius, count = 8) {
  return Array.from({ length: count }, (_, i) => {
    const a = i * 2 * Math.PI / count;
    return [x, .12 + radius * Math.cos(a), radius * Math.sin(a)];
  });
}

function driller(part, mats) {
  part('housing', g => {
    const stern = section(-1.02, -.068, .27, .217, .055);
    const shoulder = section(-.75, -.113, .35, .31, .068);
    const front = section(.12, -.113, .35, .31, .068);
    g.face(SOOT, stern.slice().reverse());
    g.join(stern, shoulder, [IRON, STEEL, SEAL, SOOT, SEAL, STEEL]);
    g.join(shoulder, front, [SLATE, OCHRE, CHEEK, SEAL, CHEEK, OCHRE]);
    g.face(SEAL, front);
  });
  part('cab', g => {
    const base = section(-.68, .337, .48, .172, .038);
    const brow = section(-.4, .337, .48, .172, .038);
    const nose = section(-.29, .337, .393, .136, .025);
    g.face(IRON, base.slice().reverse());
    const lid = [[.14, BONE], [.21, IRON], [.67, STEEL], [.75, SEAL], [1, BONE]];
    g.join(base, brow, [lid, EDGE, SLATE, SEAL, SLATE, EDGE]);
    g.join(brow, nose, [GLASS, IRON, GLASS, SEAL, GLASS, IRON]);
    g.face(OXIDE, nose);
  });
  part('compressor', g => {
    beam(g, section(-.24, .342, .4, .19), section(.078, .342, .4, .19), [SEAL, OXIDE, SOOT, OXIDE]);
    for (let i = 0; i < 4; i++) {
      const x = -.218 + i * .073;
      g.face(STEEL, [[x, .401, -.148], [x, .401, .148], [x+.034, .425, .148], [x+.034, .425, -.148]]);
    }
  });

  for (const side of [-1, 1]) {
    part('arm_' + side, g => {
      const socket = section(-.24, .026, .19, .115, 0, .25 * side);
      const elbow = section(-.57, .01, .15, .108, 0, .492 * side);
      const foot = section(-.827, .005, .102, .063, 0, .664 * side);
      g.join(foot, elbow, [STEEL, IRON, SEAL, IRON]);
      g.join(elbow, socket, [OCHRE, OXIDE, SEAL, OXIDE]);
      g.face(OXIDE, socket);
      g.face(SEAL, foot.reverse());
    });
    part('pad_' + side, g => {
      // One salvaged shoe still wears its old ivory paint. The jammed
      // dark shoe has slewed across its ram and sits down on its toe.
      const shoe = (x, y, z) => section(x, y-.109, y, .155, .046, z * side);
      const spare = side < 0;
      const a = shoe(-.977, spare ? .13 : .013, spare ? .683 : .62);
      const b = shoe(-.646, .127, spare ? .603 : .648);
      const enamel = spare ? BONE : OCHRE;
      const tread = [[.18, STEEL], [.31, SEAL], [1, enamel]];
      beam(g, a, b, [tread, IRON, SEAL, SOOT, IRON, STEEL], IRON, SEAL);
    });
  }
  part('mast', g => {
    const heel = ring(.102, .219), base = ring(.176, .353);
    const lock = ring(.233, .353), root = ring(.26, .24), neck = ring(1.117, .066);
    g.strip(IRON, heel, base);
    g.strip(OCHRE, base, lock);
    g.strip(IRON, lock, root);
    g.strip(SEAL, root, neck);
    for (let i = 0; i < neck.length; i++) g.face(i % 2 ? EDGE : STEEL, [neck[i], neck[(i+1)%neck.length], [1.244, .12, 0]]);
  });
  part('bore', g => {
    // A continuous flight winds down to the pilot bit. The outer lip is
    // polished through, except where the last turn lost a tooth.
    const steps = 24;
    const helix = (offset, height) => Array.from({ length: steps+1 }, (_, i) => {
      const t = i / steps, x = .224 + .788*t + offset, a = 4.72 * Math.PI * t;
      const tool = .24 - .203*(x-.26);
      const radius = tool + (i === 20 ? .12 : 1) * height * (1 - .55*t);
      return [x, .12 + radius*Math.cos(a), radius*Math.sin(a)];
    });
    const a = helix(0, -.026), b = helix(.043, .138);
    const c = helix(.094, .134), d = helix(.14, -.025);
    g.strip(IRON, a, b, false);
    g.strip(EDGE, b, c, false);
    g.strip(STEEL, c, d, false);
    g.face(IRON, [a[0], b[0], c[0], d[0]]);
    g.face(OXIDE, [d[steps], c[steps], b[steps], a[steps]]);
  });
  part('interlock', g => {
    for (const side of [-1, 1]) {
      for (let i = 0; i < (side < 0 ? 1 : 3); i++) {
        const a = section(-.662+i*.111, 0, .352, .021, 0, .218*side);
        const b = section(-.593+i*.111, 0, .352, .021, 0, .218*side);
        g.face(BONE, [a[0], a[1], b[1], b[0]]);
      }
    }
  }, mats.glowAmber);
}

function freighter(part, mats) {
  // Bell jacket, bright rolled rim, burnt throat and a blind chamber.
  part('bell', g => {
    const root = ring(-.898, .171), lip = ring(-1.137, .328);
    const back = ring(-1.19, .328), edge = ring(-1.19, .269), throat = ring(-1.006, .134);
    g.strip(IRON, lip, root);
    g.strip(OXIDE, back, lip);
    g.strip(STEEL, edge, back);
    g.strip(SEAL, throat, edge);
    g.face(SOOT, throat.reverse());
  });
  part('aft', g => {
    const tail = section(-.963, -.097, .268, .249, .068);
    const load = section(-.828, -.115, .318, .289, .058);
    const end = section(-.297, -.115, .318, .289, .058);
    g.face(SEAL, tail.slice().reverse());
    g.join(tail, load, [STEEL, EDGE, IRON, SEAL, IRON, EDGE]);
    const seam = [[.24, OXIDE], [1, ROOF]];
    g.join(load, end, [SEAL, IRON, seam, SEAL, seam, IRON]);
    g.face(SOOT, end);
  });
  part('hold', g => {
    // A strapped crate on one rail; its neighbour has gone, leaving the
    // bare steel runners and dark bed where it used to sit.
    const a = section(-.805, .316, .407, .114, .026, -.114);
    const b = section(-.354, .316, .407, .114, .026, -.114);
    const straps = [[.12, PRIMER], [.23, BONE], [.76, PRIMER], [.87, BONE], [1, OXIDE]];
    beam(g, a, b, [straps, STEEL, straps, SEAL, straps, STEEL]);
    for (const z of [.053, .185]) {
      beam(g, section(-.785, .314, .351, .019, 0, z), section(-.331, .314, .351, .019, 0, z),
        [STEEL, IRON, SOOT, IRON]);
    }
  });
  part('fwd', g => {
    const end = section(.171, -.111, .321, .279, .058);
    const base = section(.715, -.111, .321, .279, .058);
    const bow = section(1.005, -.041, .246, .183, .038);
    g.face(SOOT, end.slice().reverse());
    const livery = [[.22, SLATE], [.34, BONE], [.38, SLATE], [.43, BONE], [1, SLATE]];
    g.join(end, base, [livery, STEEL, livery, SEAL, livery, STEEL]);
    g.join(base, bow, [BONE, EDGE, IRON, SEAL, IRON, EDGE]);
    g.face(IRON, bow);
  });
  part('bridge', g => {
    const house = section(.582, .314, .491, .204, .045);
    const rake = section(.813, .285, .491, .204, .045);
    const nose = section(.913, .262, .366, .157, .02);
    g.face(IRON, house.slice().reverse());
    g.join(house, rake, [BONE, STEEL, SLATE, SEAL, SLATE, STEEL]);
    g.join(rake, nose, [GLASS, SEAL, GLASS, SEAL, GLASS, SEAL]);
    g.face(OXIDE, nose);
  });
  // At the snapped spine, a warped clamp hangs from the starboard
  // runner. Its opposite number has been stripped back to two stubs.
  part('rib_aft', g => {
    beam(g, section(-.37, -.127, .355, .308, .064), section(-.273, -.127, .355, .308, .064),
      [OCHRE, OXIDE, PRIMER, IRON, PRIMER, OXIDE], IRON, SEAL);
  });
  part('rib_bow', g => {
    beam(g, section(.132, -.119, .36, .302, .06), section(.232, -.119, .36, .302, .06),
      [OCHRE, OXIDE, PRIMER, IRON, PRIMER, OXIDE], SEAL, IRON);
  });
  part('spine', g => {
    beam(g, section(-.28, -.082, .082, .108), section(.145, -.046, .049, .084, 0, .082),
      [IRON, ROOF, SEAL, ROOF]);
    beam(g, section(-.276, .196, .273, .041, 0, .198), section(-.018, .327, .387, .033, 0, .345),
      [STEEL, IRON, SOOT, IRON], SEAL, OXIDE);
    beam(g, section(-.278, .088, .182, .051, 0, -.181), section(-.148, .108, .193, .04, 0, -.219),
      [IRON, SEAL, SOOT, SEAL], SOOT, STEEL);
  });
  part('rib_torn', g => {
    const a = section(-.084, -.098, .221, .035, 0, .297);
    const b = section(.148, .096, .271, .042, 0, .21);
    beam(g, a, b, [STEEL, PRIMER, SEAL, ROOF], IRON, SEAL);
    beam(g, section(-.024, .175, .244, .036, 0, -.131), section(.145, .159, .26, .049, 0, -.202),
      [IRON, SEAL, SOOT, SEAL], STEEL, SOOT);
  });
  part('windows', g => {
    for (const z of [-.127, -.042, .043]) {
      g.face(BONE, [[.846, .454, z], [.846, .454, z+.061], [.881, .41, z+.061], [.881, .41, z]]);
    }
  }, mats.glowCyan);
  part('freight_locks', g => {
    for (const z of [-.17, .102]) {
      g.face(BONE, [[.148,.361,z], [.148,.361,z+.068], [.184,.361,z+.068], [.184,.361,z]]);
    }
  }, mats.glowAmber);
}

export function fitWorkfleetWreck(shape, kit, shared, mats) {
  const build = shape === 'driller' ? driller : freighter;
  build((name, draw, material = mats.enamel) => {
    kit.add(name, shared(shape + '_' + name, () => cast(draw)), material, 0, 0, 0);
  }, mats);
}
