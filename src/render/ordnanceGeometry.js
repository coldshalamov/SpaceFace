// Combat hardware is forged at unit radius. Only independent actuators and
// different finishes need separate meshes. The rest share one index stream.
import * as THREE from 'three';
import { getGeometry } from './visualResources.js';
import { mergeCompatibleGeometries } from './geometryMerge.js';

const TAU = Math.PI * 2;

// The proximity mine's turned shell, arming lens and eight orbiting sensors
// keep their own transforms. Bake the nine rigid mounts into two finishes.
export function mineMountGeometry(finish) {
  return getGeometry('mine:mounts:' + finish, () => {
    const pieces = [], parts = [];
    let start = 0, vertex = 0;
    function add(name, shapes) {
      const part = { name, start, vertex, count: 0 };
      for (const shape of shapes) {
        pieces.push(shape);
        vertex += shape.attributes.position.count;
        part.count += shape.index.count;
      }
      parts.push(part);
      start += part.count;
    }
    if (finish === 'exposed') {
      add('MineArmorRing', [new THREE.TorusGeometry(.475,.042,8,24).rotateX(Math.PI / 2).translate(0,-.02,0)]);
      add('MineAccessCap', [new THREE.CylinderGeometry(.28,.33,.05,16).translate(0,.25,0)]);
    } else {
      add('MineAnchorSpike_1', Array.from({ length: 3 }, (_, i) => {
        const a = i * TAU / 3 + Math.PI / 6;
        return new THREE.ConeGeometry(.07,.2,4).rotateX(Math.PI)
          .translate(Math.cos(a) * .3,-.3,Math.sin(a) * .3);
      }));
      add('MineRingStud_1', Array.from({ length: 8 }, (_, i) => {
        const a = i * TAU / 8;
        return new THREE.CylinderGeometry(.026,.03,.075,6).rotateZ(Math.PI / 2)
          .rotateY(-a).translate(Math.cos(a) * .478,-.02,Math.sin(a) * .478);
      }));
      add('MineDataPanel', [new THREE.BoxGeometry(.16,.022,.11).rotateY(-.35).translate(.19,.272,.10)]);
      add('MineLensBezel', [new THREE.TorusGeometry(.155,.032,8,20).rotateX(Math.PI / 2).translate(0,.265,0)]);
      for (const [i, angle, tilt] of [[1,-.28,-.26], [2,.72,.32]]) {
        const a = angle * Math.PI;
        const whip = [
          new THREE.CylinderGeometry(.012,.02,.5,6).translate(0,.25,0),
          new THREE.SphereGeometry(.032,8,6).translate(0,.51,0),
        ];
        add('MineWhipAerial_' + i, whip.map(shape => shape.rotateZ(tilt).rotateY(-a)
          .translate(Math.cos(a) * .22,.27,Math.sin(a) * .22)));
      }
      add('MineSensorTrack', [new THREE.TorusGeometry(.72,.028,6,28).rotateX(Math.PI / 2).translate(0,-.055,0)]);
    }
    const g = mergeCompatibleGeometries(pieces);
    for (const piece of pieces) piece.dispose();
    if (!g) throw new Error('Could not merge mine mounts for ' + finish);
    g.userData.parts = parts;
    return g;
  });
}

const seam = .025, steel = .28, edge = .76, armor = .115;
const axial = (x, y, z) => [x, y, z];
const vertical = (x, y, z) => [y, x, -z];
const normal = (x, y, z) => [y, z, x];
const offset = (dx, dy, dz, axis = axial) => (x, y, z) => axis(x + dx, y + dy, z + dz);

function clock(angle) {
  const c = Math.cos(angle), s = Math.sin(angle);
  return (x, y, z) => [x, y * c - z * s, z * c + y * s];
}

function spoke(angle) {
  const c = Math.cos(angle), s = Math.sin(angle);
  return (x, y, z) => [x * c - z * s, y, z * c + x * s];
}

class Casting {
  positions = [];
  colors = [];
  indices = [];
  parts = [];

  // Retain the name and exact triangle range for each fixed fitting even
  // when multiple fittings share one draw. These aren't material groups.
  mark(name) {
    this.parts.push({ name, start: this.indices.length });
    return this;
  }

  face(points, finish) {
    const start = this.positions.length / 3;
    for (let i = 0; i < points.length; i++) {
      this.positions.push(...points[i]);
      const shade = Math.round(255 * finish * (i < 2 ? .75 : 1));
      this.colors.push(shade, shade, shade);
    }
    for (let i = 2; i < points.length; i++) this.indices.push(start, start + i - 1, start + i);
  }

  // Revolve [station, radius, finish to next station] about local X. A
  // closed section makes a hollow track, including stopped arcs with end faces.
  turn(rows, sides, at = axial, hollow = false, arc = TAU) {
    const count = sides + Number(arc !== TAU);
    const rings = rows.map(([x, r]) => Array.from({ length: count }, (_, i) => {
      const a = arc * i / sides;
      return at(x, Math.cos(a) * r, Math.sin(a) * r);
    }));
    if (!hollow) {
      this.face([...rings[0]].reverse(), rows[0][2]);
      this.face(rings.at(-1), rows.at(-1)[2]);
    }
    // Share normals around each turned wall, split them across the cuts.
    // This keeps the highlights continuous without extra radial segments.
    for (let j = 0; j < (hollow ? rows.length : rows.length - 1); j++) {
      const a = rings[j], b = rings[(j + 1) % rows.length];
      const start = this.positions.length / 3;
      const light = Math.round(255 * rows[j][2]), shade = Math.round(light * .66);
      for (let i = 0; i < count; i++) {
        this.positions.push(...a[i], ...b[i]);
        this.colors.push(shade, shade, shade, light, light, light);
      }
      for (let i = 0; i < sides; i++) {
        const p = start + i * 2, q = start + ((i + 1) % count) * 2;
        this.indices.push(p, q, q + 1, p, q + 1, p + 1);
      }
    }
    if (arc !== TAU) {
      this.face(rings.map(r => r[0]), steel);
      this.face(rings.map(r => r.at(-1)).reverse(), steel);
    }
  }

  // Stamped convex side profile. A bright leading cut and dark trailing cut
  // keep neighboring armor plates distinct at a small projected size.
  plate(path, halfWidth, paint, at = axial) {
    const [[x, y], [a, b], [u, v]] = path;
    if ((a - x) * (v - y) < (b - y) * (u - x)) path = [...path].reverse();
    const lo = path.map(([x, y]) => at(x, y, -halfWidth));
    const hi = path.map(([x, y]) => at(x, y, halfWidth));
    this.face([...lo].reverse(), paint);
    this.face(hi, paint);
    for (let i = 0; i < path.length; i++) {
      const k = (i + 1) % path.length;
      const dy = path[k][0] - path[i][0];
      this.face([lo[i], lo[k], hi[k], hi[i]], dy < 0 ? Math.min(1, paint * 1.85) : paint * .58);
    }
  }

  geometry(usePaint = true, scale = 1) {
    const g = new THREE.BufferGeometry();
    // All dimensions, including the travel hardware, are within unit range.
    // Pack at manufacture, keeping normal accumulation in floating point.
    const xyz = Int16Array.from(this.positions, x => Math.round(x * scale * 32767));
    g.setAttribute('position', new THREE.BufferAttribute(xyz, 3, true));
    if (usePaint) g.setAttribute('color', new THREE.Uint8BufferAttribute(this.colors, 3, true));
    g.setIndex(this.indices);
    g.computeVertexNormals();
    const normals = Int8Array.from(g.attributes.normal.array, n => Math.round(n * 127));
    g.setAttribute('normal', new THREE.BufferAttribute(normals, 3, true));
    g.userData.parts = this.parts.map(({ name, start }, i) => ({
      name, start, count: (this.parts[i + 1]?.start ?? this.indices.length) - start,
    }));
    return g;
  }
}

function frag(m, h) {
  m.mark('FragCassetteDrum').turn([
    [-.58,.16,steel],[-.49,.28,seam],[-.39,.28,edge],[-.35,.32,armor],
    [.31,.32,steel],[.35,.295,seam],[.41,.295,armor],
  ], 10);
  m.mark('FragCassetteNose').turn([
    [.4,.26,edge],[.45,.32,steel],[.54,.305,edge],[.73,.15,seam],[.76,.095,steel],[.81,.058,armor],
  ], 10);
  for (let i = 0; i < 4; i++) {
    m.mark('FragTailFin_' + (i + 1)).plate([[-.64,.16],[-.3,.24],[-.47,.41],[-.63,.43]], .035, steel, clock(i * TAU / 4));
  }
  // Interrupted fragmentation tiles leave the detonator rail exposed.
  for (let i = 0; i < 6; i++) {
    const at = clock((i + .5) * TAU / 6);
    m.mark('FragTile_' + (i + 1)).plate([[-.295,.285],[.26,.285],[.205,.35],[-.21,.35]], .108, i % 2 ? steel : .17, at);
    h.mark('FragStud_' + (i + 1)).plate([[-.115,.345],[.11,.345],[.06,.38],[-.115,.38]], .07, 1, at);
  }
  m.mark('FragFuse').turn([[.26,.15,armor],[.335,.13,edge],[.36,.11,seam]], 8, offset(0,-.3,0,vertical));
}

function concussion(m, h) {
  m.mark('ConcussionDrum').turn([
    [-.215,.34,steel],[-.19,.48,edge],[-.13,.56,armor],[.13,.56,edge],[.19,.48,steel],[.215,.34,armor],
  ], 12);
  m.mark('ConcussionRim').turn([[-.12,.52,armor],[-.09,.595,steel],[.09,.595,armor],[.12,.52,seam]], 12, axial, true);
  m.mark('ConcussionHub').turn([[-.26,.14,edge],[-.226,.235,seam],[.226,.235,edge],[.26,.14,armor]], 8);
  h.mark('ConcussionSeam').turn([[-.032,.64,1],[.032,.64,1]], 12);
  h.mark('ConcussionFaceRing').turn([[-.222,.31,1],[-.214,.37,1],[.214,.37,1],[.222,.31,1]], 12);
  for (let i = 0; i < 4; i++) {
    const at = clock((i + .5) * TAU / 4);
    m.mark('ConcussionLug_' + (i + 1)).plate([[-.235,.39],[.235,.39],[.235,.57],[.14,.65],[-.14,.65],[-.235,.57]], .09, steel, at);
  }
  m.mark('ConcussionFuse').turn([[.53,.17,armor],[.685,.14,edge],[.72,.105,seam]], 8, vertical);
}

function tarburst(m, h) {
  for (const sign of [-1, 1]) {
    const y = .16 * sign;
    m.mark('TarburstBand').turn([[y-.05,.375,edge],[y-.033,.454,steel],[y+.033,.454,edge],[y+.05,.375,seam]], 12, vertical, true);
  }
  m.mark('TarburstValve').turn([[.24,.245,steel],[.31,.2,armor],[.34,.115,edge],[.385,.125,seam]], 8, vertical);
  for (let i = 0; i < 3; i++) {
    const at = spoke(i * TAU / 3 + .5);
    m.mark('TarburstFeed_' + (i + 1)).plate([[.215,-.225],[.31,-.402],[.445,-.402],[.49,-.06],[.46,.19],[.395,.19]], .072, steel, at);
    h.mark('TarburstNozzle_' + (i + 1)).turn([
      [-.54,.052,1],[-.46,.11,1],[-.365,.085,1],
    ], 6, (x,y,z) => at(.38+y,x,-z));
    h.plate([[.417,-.28],[.436,-.108],[.496,-.108],[.476,-.28]], .044, 1, at);
  }
}

function emp(m, h) {
  m.mark('StaticBombSpool').turn([
    [-.51,.12,edge],[-.485,.19,armor],[-.46,.19,steel],[-.435,.32,edge],[-.365,.32,armor],
    [-.33,.235,seam],[.33,.235,armor],[.365,.32,edge],[.435,.32,steel],[.46,.19,armor],
    [.485,.19,edge],[.51,.12,seam],
  ], 10);
  for (const x of [-.26, 0, .26]) {
    h.mark('StaticBombCoil').turn([[x-.06,.22,1],[x-.035,.325,1],[x+.035,.325,1],[x+.06,.22,1]], 10, axial, true);
  }
  for (let i = 0; i < 3; i++) {
    const at = clock(i * TAU / 3);
    m.mark('StaticBombBridge_' + (i + 1)).plate([[-.44,.278],[.44,.278],[.36,.365],[-.36,.365]], .055, steel, at);
  }
  m.mark('StaticBombWhip').turn([[.315,.105,steel],[.41,.08,edge],[.455,.035,steel],[.69,.021,armor],[.72,.055,edge],[.774,.05,seam]], 6, vertical);
}

function thermite(m, h) {
  m.mark('ThermiteCanister').turn([
    [-.46,.18,steel],[-.42,.345,edge],[-.365,.345,armor],[-.33,.274,seam],
    [.33,.274,armor],[.365,.345,edge],[.42,.345,steel],[.46,.2,armor],[.505,.13,seam],
  ], 10);
  h.mark('ThermiteWarningBand').turn([[-.315,.278,1],[-.26,.313,1],[.26,.313,1],[.315,.278,1]], 10);
  for (let i = 0; i < 6; i++) {
    const at = clock(i * TAU / 6);
    m.mark('ThermiteVentFin_' + (i + 1)).plate([[-.39,.26],[.39,.26],[.27,.415],[-.26,.415]], .105, steel, at);
    h.mark('ThermiteGrate_' + (i + 1)).plate([[-.17,.411],[.17,.411],[.12,.429],[-.12,.429]], .04, 1, at);
  }
}

function scrambler(m, h) {
  m.mark('HavocPodBody').turn([
    [-.345,.075,edge],[-.24,.258,armor],[-.09,.34,steel],[.08,.31,armor],[.215,.265,edge],[.27,.165,seam],[.395,.08,steel],
  ], 6, vertical);
  // Three swept, out-of-plane signal forks with a hot leading blade.
  for (let i = 0; i < 3; i++) {
    const at = spoke(.4 + i * TAU / 3), slope = [.38,-.5,.16][i];
    const mount = (x,y,z) => at(x,y + slope * (x - .18),z + .42 * (x - .18));
    m.mark('HavocFork_' + (i + 1)).plate([[.19,-.09],[.52,-.165],[.638,-.095],[.45,.12],[.19,.14]], .074, steel, mount);
    h.mark('HavocVane_' + (i + 1)).plate([[.29,.076],[.675,-.04],[.635,.109],[.385,.172]], .092, 1, mount);
  }
}

function ballast(m, h) {
  m.mark('BallastSlug').turn([[-.3,.24,steel],[-.225,.38,armor],[.225,.38,steel],[.28,.255,edge],[.313,.15,seam]], 8, vertical);
  for (const y of [-.18,.18]) {
    m.mark('BallastCollar').turn([[y-.057,.339,steel],[y-.038,.45,edge],[y+.038,.45,armor],[y+.057,.339,seam]], 8, vertical, true);
  }
  for (let i = 0; i < 4; i++) {
    const at = spoke(i * TAU / 4);
    m.mark('BallastShoe_' + (i + 1)).plate([[.275,.21],[.38,-.315],[.585,-.315],[.546,.175],[.417,.26]], .108, steel, at);
    h.mark('BallastPylon_' + (i + 1)).plate([[.388,-.308],[.477,-.495],[.535,-.495],[.615,-.177],[.551,.1]], .069, 1, at);
  }
}

const recipes = {
  bomb_frag: frag, bomb_concussion: concussion, bomb_goo: tarburst, bomb_emp: emp,
  bomb_thermite: thermite, bomb_scrambler: scrambler, bomb_anchor: ballast,
};

export function fitBombCase(root, id, metal, signal) {
  // Manufacture the two streams together on a cache miss, including a
  // fallback for unlisted payloads using the standard frag cassette.
  const key = Object.hasOwn(recipes, id) ? id : 'bomb_frag';
  let pair;
  for (const [i, material] of [metal, signal].entries()) {
    const geometry = getGeometry('ordnance:' + key + ':' + i, () => {
      if (!pair) {
        pair = [new Casting(), new Casting()];
        recipes[key](...pair);
      }
      return pair[i].geometry(i === 0);
    });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = geometry.userData.parts[0].name;
    root.add(mesh);
  }
}

const parts = {
  neutron(m) {
    m.turn([
      [-.343,.055,edge],[-.24,.172,armor],[-.14,.267,.62],[-.085,.285,seam],
      [-.065,.219,1],[.065,.219,seam],[.085,.285,.62],[.14,.267,armor],[.24,.172,edge],[.343,.055,armor],
    ], 8, vertical);
    for (let i = 0; i < 4; i++) {
      m.plate([[.17,-.135],[.307,-.09],[.339,.03],[.261,.157],[.17,.139]], .046, steel, spoke(i * TAU / 4));
    }
  },
  neutronGyro(m) {
    m.turn([[-.036,.461,steel],[-.044,.528,edge],[.032,.55,steel],[.046,.461,seam]], 14, normal, true);
    for (let i = 0; i < 3; i++) {
      const c = Math.cos(i * TAU / 3), s = Math.sin(i * TAU / 3);
      m.plate([[.404,-.07],[.51,-.132],[.579,-.084],[.579,.084],[.51,.132],[.404,.07]], .071,
        steel, (x,y,z) => [x*c-y*s,y*c+x*s,z]);
    }
  },
  bladder(m) {
    // Alternating lobes under the straps expand with the original pulse.
    m.turn([
      [-.406,.127,.2],[-.31,.295,.39],[-.145,.367,.18],[0,.425,.77],
      [.145,.367,.18],[.31,.295,.51],[.389,.158,edge],
    ], 12, (x,y,z) => {
      const lobes = 1 + .068 * Math.sin(3 * Math.atan2(z,y));
      return [y*lobes,x,-z*lobes];
    });
  },
  fuse(m) {
    m.turn([[-.65,.9,steel],[.32,1,1],[.7,.69,edge]], 8, vertical);
  },
  axialFuse(m) {
    m.turn([[-.042,.091,steel],[.018,.091,1],[.054,.062,edge]], 8);
  },
  pressureBody(m) {
    m.turn([
      [-.579,.17,steel],[-.55,.21,armor],[-.55,.304,edge],[-.505,.365,armor],
      [-.356,.365,steel],[-.31,.312,armor],[.31,.312,steel],[.356,.365,armor],
      [.505,.365,edge],[.55,.304,armor],[.55,.21,steel],[.579,.17,seam],
    ], 10);
    for (let i = 0; i < 6; i++) {
      const at = clock(i * TAU / 6);
      m.plate([[-.35,.266],[.35,.266],[.29,.349],[-.29,.349]], .096, steel, at);
    }
  },
  collar(m) {
    m.turn([[-.062,.34,.48],[-.042,.425,1],[.042,.425,.48],[.062,.34,seam]], 10, axial, true);
    for (let i = 0; i < 3; i++) {
      m.plate([[-.094,.34],[.094,.34],[.066,.452],[-.066,.452]], .054, .38, clock(i * TAU / 3));
    }
  },
  strip(m) {
    m.plate([[-.28,-.034],[.28,-.034],[.24,.039],[-.24,.039]], .062, 1);
  },
  pad(m) {
    m.plate([[-.165,-.054],[.165,-.054],[.112,.069],[-.112,.069]], .141, armor);
    m.plate([[-.165,-.051],[.165,-.051],[.145,-.018],[-.145,-.018]], .156, edge);
  },
  seed(m) {
    m.turn([
      [-.244,.163,edge],[-.19,.302,steel],[-.086,.343,armor],[.11,.343,steel],
      [.21,.283,edge],[.235,.172,armor],[.296,.126,steel],[.391,.11,edge],[.433,.146,seam],
    ], 8, vertical);
  },
  lock(m) {
    m.turn([[-.051,.463,steel],[-.04,.564,edge],[.038,.564,steel],[.06,.463,seam]], 12, vertical, true);
    for (let i = 0; i < 4; i++) {
      m.plate([[.416,-.079],[.586,-.055],[.561,.087],[.43,.087]], .061, .47, spoke(i * TAU / 4));
    }
  },
  strut(m) {
    m.plate([[-.23,-.043],[.211,-.058],[.211,.049],[.095,.107],[-.23,.055]], .074, steel);
    m.plate([[.086,-.119],[.23,-.133],[.23,.112],[.146,.136],[.086,.075]], .097, .46);
  },
  pylon(m) {
    m.turn([[-.15,.028,steel],[-.023,.115,edge],[.052,.115,steel],[.131,.048,armor],[.342,.042,edge]], 5, vertical);
    m.plate([[-.211,.356],[.032,.237],[.051,.366],[-.173,.441]], .052, steel);
  },
  chevron(m) {
    m.plate([[-.156,-.039],[.071,-.067],[.139,.075],[.019,.075]], .049, 1);
  },
  snare(m) {
    m.turn([
      [-.151,.25,edge],[-.11,.415,armor],[.066,.452,steel],[.151,.347,edge],
      [.151,.228,seam],[.095,.173,steel],
    ], 8, vertical);
    for (const side of [0, Math.PI]) {
      const at = spoke(side);
      // Two broad crimp jaws establish the square/diamond read in plan.
      m.plate([[-.672,-.111],[.672,-.111],[.672,.047],[.585,.143],[-.585,.143],[-.672,.047]], .128, steel, offset(0,0,.432,at));
      for (const x of [-.487,.487]) {
        m.plate([[-.135,-.078],[.135,-.078],[.108,.204],[-.095,.204]], .126, .51, offset(x,0,.247,at));
      }
    }
  },
  signal(m) {
    for (let i = 0; i < 4; i++) {
      const at = spoke(i * TAU / 4);
      m.plate([[.413,.094],[.512,.094],[.492,.219],[.437,.219]], .363, 1, at);
    }
    m.turn([[.094,.104,1],[.183,.139,1],[.22,.098,1]], 6, vertical);
  },
  vectorCore(m) {
    m.turn([
      [-.309,.13,steel],[-.245,.233,edge],[-.117,.321,armor],[-.086,.293,seam],
      [.086,.293,armor],[.117,.321,edge],[.238,.234,steel],[.312,.122,seam],
    ], 8, vertical);
    for (let i = 0; i < 4; i++) {
      m.plate([[.21,-.19],[.35,-.073],[.35,.073],[.21,.19]], .086, steel, spoke(i * TAU / 4));
    }
  },
  gimbal(m) {
    m.turn([[-.051,.363,steel],[-.04,.45,edge],[.039,.45,steel],[.056,.363,seam]], 10, normal, true, Math.PI * .92);
  },
  keel(m) {
    m.turn([[-.425,.236,steel],[-.372,.258,edge],[-.334,.163,armor],[-.19,.131,seam]], 8, vertical);
  },
  mast(m) {
    m.turn([[-.11,.178,steel],[.012,.123,edge],[.075,.14,armor]], 8, vertical);
  },
  emitter(m) {
    m.plate([[-.276,-.049],[.071,-.101],[.181,-.084],[.181,.086],[.063,.098],[-.276,.049]], .074, steel);
    m.plate([[.065,-.125],[.185,-.132],[.223,.092],[.065,.119]], .127, armor);
    m.plate([[-.202,.041],[.112,.08],[.082,.129],[-.157,.092]], .043, .61);
    const cut = m.indices.length;
    m.turn([[.147,.081,1],[.244,.107,1],[.306,.056,1]], 6);
    return cut;
  },
};

export function ordnanceGeometry(id, scale = 1) {
  return getGeometry('ordnance:' + id + ':' + scale, () => {
    const m = new Casting();
    const cut = parts[id](m);
    const g = m.geometry(!['fuse', 'axialFuse', 'chevron', 'signal', 'strip'].includes(id), scale);
    if (['vectorCore', 'gimbal', 'keel', 'emitter', 'mast'].includes(id)) {
      // The mine's shared roughness map needs continuous coordinates across
      // the hard-normal splits. The projection includes all three axes.
      const uv = [];
      for (let i = 0; i < m.positions.length; i += 3) {
        const x = m.positions[i], y = m.positions[i + 1], z = m.positions[i + 2];
        uv.push(.5 + x + z * .47, .5 + y - z * .63);
      }
      g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    }
    if (cut) {
      // The mine's hardware stream reserves slot two for the arming lens.
      g.addGroup(0, cut, 0);
      g.addGroup(cut, g.index.count - cut, 2);
    }
    return g;
  });
}
