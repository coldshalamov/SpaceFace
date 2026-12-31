// Sector wrecks, from Ceres' stalled rig to Nereid's ice boat. Distances are in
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

// Nyx. Both halves carry the same broken red racing stripe. The torn
// longerons face each other across the gap, with cold bells at the stern.
function runnerBow(part, mats) {
  const chalk = [[.22, PRIMER, .12], [.29, BONE, .19], [1, PRIMER]];
  part('forward_skin', g => {
    const rib = section(-.37, -.12, .14, .23, .048);
    const neck = section(.28, -.096, .126, .177, .041);
    const nose = section(.812, -.026, .056, .038, .015);
    beam(g, rib, neck, [chalk, STEEL, SOOT, SEAL, SOOT, STEEL], SOOT);
    beam(g, neck, nose, [PRIMER, BONE, IRON, SOOT, IRON, BONE], PRIMER, STEEL);
  });
  part('windscreen', g => {
    beam(g, section(-.082, .126, .215, .111, .031), section(.31, .112, .132, .069, .009),
      [[[.16, SEAL], [.68, GLASS, .52], [.72, SLATE, .56], [1, GLASS]],
        SLATE, SEAL, SEAL, SEAL, SLATE], IRON, SOOT);
  });
  part('brakes', g => {
    for (const s of [-1, 1]) {
      const brake = section(-.39, -.057, .041, .091, 0, .284*s);
      if (s < 0) {
        // Port brake caught on the cut. Fold it back past the racing stripe.
        brake[0] = [-.188,.168,-.423];
        brake[3] = [-.163,.142,-.415];
      }
      beam(g, brake, section(.23, -.047, .014, .016, 0, .182*s),
        [[[.09, OXIDE, .05],[.15, SOOT, .13],[1, BONE]], IRON, SOOT, IRON]);
    }
  });
  part('cut', g => tornSill(g, -.37, -1));
  part('hot_edge', g => cutLight(g, -.37, -1), mats.glowPale);
}

function runnerStern(part, mats) {
  part('aft_skin', g => {
    beam(g, section(-.43, -.13, .112, .263, .051), section(.398, -.126, .148, .232, .05),
      [[[.29, SOOT], [.38, STEEL], [.69, PRIMER, .79], [.76, BONE, .86], [1, PRIMER]],
        STEEL, IRON, SEAL, IRON, STEEL], SOOT, SOOT);
  });
  part('bells', g => {
    for (const z of [-.139, .139]) {
      const bell = (x, r) => ring(x, r).map(([u,v,w]) => [u,v-.12,w+z]);
      const rim = bell(-.666, .137), throat = bell(-.666, .103);
      g.strip(IRON, rim, bell(-.42, .114));
      g.strip(STEEL, throat, rim);
      g.strip(SEAL, bell(-.525, .078), throat);
      g.face(SOOT, bell(-.525, .078).reverse());
    }
  });
  part('skegs', g => {
    for (const s of [-1, 1]) {
      beam(g, section(-.49, -.046, .099, .079, 0, s*.31),
        section(.318, -.054, .053, .037, 0, s*.225), [OCHRE, IRON, SOOT, IRON]);
      const fin = section(-.48, .081, s > 0 ? .26 : .138, .022, 0, s*.29);
      if (s < 0) fin[0][2] -= .092;
      beam(g, fin,
        section(-.09, .057, .073, .021, 0, s*.228), [EDGE, PRIMER, SOOT, PRIMER]);
    }
  });
  part('cut', g => tornSill(g, .398, 1));
  part('hot_edge', g => cutLight(g, .398, 1), mats.glowPale);
}

function tornSill(g, x, dir) {
  const a = section(x - dir*.02, -.134, .155, .24, .047);
  const b = section(x + dir*.028, -.135, .158, .24, .047);
  beam(g, dir > 0 ? a : b, dir > 0 ? b : a, [OXIDE, EDGE, IRON, SOOT, IRON, EDGE], SEAL, SEAL);
  for (const [i, z] of [-.171, -.063, .083, .169].entries()) {
    const y = i === 2 ? -.075 : .041;
    const stub = section(x, y-.032, y+.034, .021, 0, z);
    const tip = section(x + dir*(.069 + .029*((i+1)%3)), y-.017, y+.019, .013, 0, z+.016*dir);
    beam(g, dir > 0 ? stub : tip, dir > 0 ? tip : stub, i === 1 ? OXIDE : STEEL);
  }
}

function cutLight(g, x, dir) {
  for (const [lo,hi] of [[-.188,-.091],[-.074,.032],[.071,.176]]) {
    const u = x - .009, v = x + .009;
    g.face(BONE, [[u,.16,lo],[u,.16,hi],[v,.16,hi],[v,.16,lo]]);
    const end = x + dir*.03;
    const rim = [[end,.15,lo],[end,.15,hi],[end,.114,hi],[end,.104,lo]];
    g.face(BONE, dir > 0 ? rim : rim.reverse());
  }
}

// Nereid. A pressure hull held in a shelf of glacier blue. A dark
// fissure separates two banks of floes, each with its own chipped lip.
function iceHull(part, mats) {
  const deep = 0x24455f, blue = 0x538fab, milk = 0xc4e6e3, frost = 0x8bbfc9;
  part('pressure_case', g => {
    const a = section(-.87, -.142, .255, .196, .055);
    const b = section(.56, -.144, .295, .241, .073);
    const nose = section(1.046, -.016, .15, .065, .04);
    beam(g, a, b, [[[.12, SOOT],[.22, OCHRE],[.26, SOOT],[.69, IRON],
      [.74, BONE],[.8, OCHRE],[1, IRON]], STEEL, SEAL, SOOT, SEAL, STEEL]);
    beam(g, b, nose, [OXIDE, OCHRE, IRON, SEAL, IRON, OCHRE], IRON, SEAL);
  });
  part('bridge', g => {
    beam(g, section(.164,.26,.475,.139,.038), section(.481,.26,.413,.142,.028),
      [[[.12, STEEL],[.65, EDGE],[.72, OCHRE],[1, GLASS]], STEEL, SEAL, IRON, SEAL, STEEL], IRON, GLASS);
  });
  part('last_windows', g => {
    for (const z of [-.095,-.023,.049]) {
      g.face(BONE, [[.483,.385,z],[.483,.385,z+.042],[.483,.353,z+.042],[.483,.353,z]]);
    }
  }, mats.glowAmber);
  part('deck_ribs', g => {
    for (const x of [-.71, -.43, -.28, -.13]) {
      const y = .269 + (x+.71)*.026;
      beam(g, section(x, .21, y, .205, .034),section(x+.048, .21, y+.017, .205, .034), STEEL);
    }
  });
  // x start/end, near/far banks, width, two roof heights. Each wedge
  // sinks into the pressure case, leaving the bridge and prow exposed.
  const ice = [
    [-1.03,-.46, .26, .34, .253,.19,.38],
    [-.62,.055, .43, .25, .294,.41,.285],
    [-.038,.796, .29, .35, .202,.309,.119],
    [-.92,-.184,-.297,-.37, .218,.335,.167],
    [-.32,.348,-.236,-.46, .294,.194,.421],
    [.188,.94,-.362,-.183, .218,.448,.044],
  ];
  ice.forEach(([x,u,z,v,w,h,k], i) => {
    part('floe_'+i, g => {
      const a = section(x, -.102, h, w*.69, .069, z);
      const b = section(u, -.067, k, w*.87, .072, v);
      const offset = i % 2 ? .072 : -.068;
      a[0][0] += offset; a[1][0] -= offset;
      b[0][0] -= offset; b[1][0] += offset;
      // The thin milky fault follows the actual cut through each slab.
      const fault = [[.30, i%2 ? frost : blue, .43],[.333,milk,.46],[1,i%2 ? blue : frost]];
      beam(g, a, b, [fault, milk, deep, deep, blue, frost], blue, deep);
    });
  });
}

export function fitWorkfleetWreck(shape, kit, shared, mats) {
  const build = { driller, freighter, cut_runner_fwd: runnerBow, cut_runner_aft: runnerStern, ice_hull: iceHull }[shape];
  build((name, draw, material = mats.enamel) => {
    kit.add(name, shared(shape + '_' + name, () => cast(draw)), material, 0, 0, 0);
  }, mats);
}
