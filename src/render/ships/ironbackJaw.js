import { Section } from './muleRamGeometry.js';
import { crusherUv } from './ironbackFinish.js';

// Metres in the Forge core. +X is the cutting direction. Teeth, boar guards
// and ground irons all come out of the same five-sided carbide stock.
const X = [1, 0, 0], Y = [0, 1, 0], sides = [-1, 1];
const add = (a, b, k) => a.map((v, i) => v + k * b[i]);
const unit = a => a.map(v => v / Math.hypot(...a));
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const stock = [[-.84, -.73], [.18, -1], [1, .12], [.12, 1], [-.84, .48]];
const skirt = ['gunmetal', 'steel', 'iron', 'steel', 'gunmetal', 'ash', 'ash', 'iron'];

function fang(s, a, elbow, tip, height, width, skin) {
  const d = unit(add(tip, a, -1)), across = unit(cross(d, Math.abs(d[1]) > .94 ? X : Y));
  const rows = [[...a, height, width], [...elbow, height * .74, width * .68], [...tip, .019, .023]];
  s.sweep(rows, cross(across, d), across, stock, [skin, 'cut', skin, 'steel', 'ash'], [null, 'steel']);
}

function throat(s, lod) {
  // A recessed hot throat below the gun. The sides and two rows of interleaved
  // teeth project forward from it, leaving air around the moving lower comb.
  s.press([[7.12, -.03, 0, .53, 1.13], [7.76, -.02, 0, .55, 1.26]], skirt, [null, null]);
  s.face([[7.515, -.44, -1.10], [7.515, -.44, 1.10], [7.515, .46, 1.10], [7.515, .46, -1.10]], 'hearth', X);
  s.beam([7.70, .45, -1.19], [7.70, .45, 1.19], .49, .23, 'weld');
  for (const i of lod === 2 ? [-2, 0, 2] : [-2, -1, 0, 1, 2]) {
    const z = i * .435;
    fang(s, [7.82, .41, z], [8.03, .30, z], [8.13, i % 2 ? .02 : -.12, z * .89], .14, .22, 'bone');
    if (!lod) s.beam([7.54, -.4, z], [7.54, .42, z], .08, .095, 'ash');
  }
  for (const side of sides) {
    const z = m => m * side;
    // Three heavier hooked picks reach into the bite. Leave the middle
    // corridor clear for the bow tools and the turret's original firing line.
    for (const [x, reach] of [[7.67, .64], [8.36, .45], [9.10, .58]]) {
      fang(s, [x, .13, z(1.71)], [x + .30, .25, z(1.16)],
        [x + .13, x > 9 ? -.17 : -.05, z(reach)], .30, .32, 'bone');
    }
    if (lod === 2) continue;
    for (const x of [7.55, 8.44]) for (let i = 0; i < (lod ? 4 : 7); i++) {
      const angle = i * 2 * Math.PI / (lod ? 4 : 7) + x;
      const pick = (dx, r, d) => [x + dx, .05 + r * Math.sin(angle + d), z(1.95 + r * Math.cos(angle + d))];
      fang(s, pick(0, .52, 0), pick(.12, .71, .07), pick(.27, .83, .22), .099, .129, 'gunmetal');
    }
  }
}

// Replacing the Warning mesh with the crusher also removes the two flat
// hazard panels below its breakaway lids. Sink a feed chute into each cut.
// Keep the mouth inside the closed lid, the hot grate down by the inner hull.
function hopper(s, sign, lod) {
  const ring = (length, y, width) => [
    [2.6 - length, y, sign * (.78 - width)], [2.6 - length, y, sign * (.78 + width)],
    [2.6 + length, y, sign * (.78 + width)], [2.6 + length, y, sign * (.78 - width)],
  ];
  const lip = ring(.68, 1.665, .37), bed = ring(.42, 1.27, .16);
  // The rear brace lands on the armor below the feed, inside its shadow.
  s.face([bed[0], bed[1], [2.45, .94, sign * .90], [2.45, .94, sign * .66]], 'ash', [-1, 0, 0]);
  const walls = ['burn', 'ash', 'gunmetal', 'burn'];
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4;
    s.face([lip[i], lip[j], bed[j], bed[i]], walls[i], Y);
  }
  s.face(bed, 'gills', Y);
  // Two folded transverse grizzly bars stop oversized ore above the slots.
  if (lod === 2) return;
  for (const x of [2.38, 2.82]) {
    const rail = (dx, y, z) => [x + dx, y, sign * (.78 + z)];
    const a = rail(0, 1.49, -.30), b = rail(0, 1.49, .30);
    s.face([rail(-.072, 1.42, -.30), rail(-.072, 1.42, .30), b, a], 'cut', Y);
    s.face([a, b, rail(.072, 1.42, .30), rail(.072, 1.42, -.30)], 'iron', Y);
  }
}

function cutterHood(s, sign, lod) {
  const z = r => r * sign, cheek = sign < 0 ? 'bone' : 'tally';
  s.press([[4.16, .59, z(2.07), .30, .61], [4.83, .65, z(2.03), .34, .90],
    [7.09, .72, z(2.04), .35, .97], [7.59, .70, z(2.50), .23, .54]],
    ['iron', 'steel', cheek, 'steel', 'iron', 'ash', 'ash', 'ash'], ['grille', 'gills']);
  // The near hood was welded back together from a broken ivory punch. A
  // dragged stain ends at the grinder, away from the cab and hopper panels.
  s.face([[4.84, 1.01, z(1.39)], [7.04, 1.09, z(1.38)], [7.04, 1.09, z(2.70)],
    [4.84, 1.01, z(2.64)]], sign < 0 ? 'cheek' : 'tally', Y);
  const wall = (x, y) => [x, y, z(3.137 - .019 * (x - 8.61))];
  s.face([wall(8.57, -.52), wall(4.52, -.52), wall(4.52, .34), wall(8.57, .34)],
    sign < 0 ? 'days' : 'cheek', [0, 0, sign], sign < 0 ? undefined : [[1, 0], [0, 0], [0, 1], [1, 1]]);
  if (lod < 2) s.beam([4.54, -.55, z(3.11)], [8.59, -.58, z(3.05)], .14, .12, 'steel');
  // Inverted rake with a broken starboard point and daylight under the heel.
  const tall = sign < 0;
  s.press([[6.18, .71, z(2.74), .39, .35], [7.13, 1.04, z(2.79), .27, .34],
    [8.27, 1.17, z(2.84), .18, .26], [9.12, .72, z(2.86), .19, .23]],
    ['weld', 'steel', cheek, 'steel', 'iron', 'oxide', 'ash', 'iron'], ['iron', 'cut']);
  fang(s, [8.74, .35, z(2.80)], [9.55, .92, z(2.54)],
    [9.80, tall ? 2.18 : 1.47, z(tall ? 1.85 : 2.13)], .42, .35, tall ? 'bone' : 'gunmetal');
  fang(s, [8.18, -.30, z(2.90)], [9.07, -.36, z(2.82)], [9.72, .05, z(2.57)], .28, .24, 'steel');
  if (lod === 2) return;
  s.beam([7.03, .66, z(1.57)], [7.02, 1.16, z(2.90)], .17, .18, 'iron');
  s.beam([4.64, .76, z(1.51)], [6.92, .89, z(1.24)], .18, .23, 'gills');
  s.beam([4.38, 1.86, z(.85)], [6.32, 1.80, z(.75)], .20, .17, 'gunmetal');
  s.beam([4.25, .83, z(1.32)], [4.42, 1.87, z(.87)], .19, .21, 'weld');
  for (const x of [4.59, 8.63]) s.beam([x, -.48, z(3.07)], [x - .09, .53, z(3.07)], .13, .14, 'iron');
  if (lod !== 0) return;
  for (const x of [4.83, 6.94, 8.19]) {
    s.cylinder([x, .86, z(2.58)], [x, .86, z(3.12)], .15, 'gunmetal', 8, 'steel');
    s.cylinder([x, .86, z(3.12)], [x, .86, z(3.14)], .076, 'iron', 6, 'ash');
  }
}

// The spine rises out of alternating seams of the original pressure shell.
// The damaged side keeps a short pale stump and one long exposed brace.
const ribs = [[2.03, 1.57, 2.16, 2.72], [.28, 1.52, 2.27, 2.19],
  [-1.65, 1.43, 2.18, 2.76], [-3.63, 1.29, 1.98, 1.88], [-5.49, 1.14, 1.71, 2.13]];
function carapace(s, sign, lod) {
  const z = d => d * sign;
  for (let i = 0; i < ribs.length; i++) {
    const [x, y, w, height] = ribs[i];
    const broken = i === 2 && sign < 0, leading = i === 0;
    const back = broken ? .58 : leading ? 1.95 : i === 2 ? 2.90 : i === 3 ? .88 : 1.68;
    const tip = w + (i === 2 ? 1.03 : i % 2 ? .32 : .89);
    const skin = leading && sign > 0 ? 'tally' : broken ? 'bone' : 'iron';
    // A rolled lip on each raised scute frames exposed original paint.
    const ridge = [[x + .74, y - .05, z(w - .21), .24, .53],
      [x - .16, y + .09, z(w - .08), .36, .66],
      [x - back, broken ? y + .47 : height - .09, z(tip), .047, .074]];
    if (i === 2 && !broken) ridge.splice(2, 0, [x - 1.33, 2.17, z(2.62), .25, .42]);
    if (lod === 2) {
      fang(s, ridge[0].slice(0, 3), ridge[1].slice(0, 3), ridge.at(-1).slice(0, 3), .38, .61, skin);
      continue;
    }
    s.press(ridge, [skin, 'steel', skin, 'cut', skin, 'gunmetal', 'ash', 'iron'], ['grille', 'cut']);
    if (!lod) fang(s, [x + .26, y - .56, z(w + .43)], [x - .48, y - .21, z(w + .75)],
      [x - 1.42, y - .08, z(w + .98)], .33, .29, i === 1 ? 'oxide' : 'gunmetal');
    const base = leading ? 1.30 : .39;
    s.beam([x + .43, y + .13, z(base)], [x - .51, y + .20, z(w - .18)],
      .36, .16, ['gunmetal', i % 2 ? 'weld' : 'iron', 'steel', 'ash']);
    s.beam([x - .35, y - .40, z(w + .47)], [x - .28, y + .07, z(w + .49)], .21, .41, 'gills');
    if (lod || broken) continue;
    const root = [x + .36, y + .04, z(w - .07)];
    s.beam(root, [x - .43, y + .53, z(w + .10)], .16, .14, 'gunmetal');
    s.beam([x - .43, y + .53, z(w + .10)], [x - back * .92, height - .10, z(tip - .04)],
      .12, .12, i === 3 ? 'bone' : 'cut');
  }
  if (sign < 0) {
    // The broken root exposes a bent, split spar. Its severed cable keeps
    // hanging in a shallow bight beside the mast without touching the spine.
    fang(s, [-1.56, 1.38, -1.85], [-2.48, 2.22, -2.12], [-2.16, 2.74, -1.57], .25, .24, 'oxide');
    fang(s, [-2.32, 2.14, -2.07], [-2.68, 2.39, -2.15], [-2.75, 2.67, -2.27], .11, .12, 'bone');
    if (!lod) {
      const cable = [[-2.29, 2.54, -1.81], [-2.97, 2.03, -1.96], [-3.75, 1.84, -2.12],
        [-4.32, 1.92, -2.19], [-4.44, 2.01, -2.29]];
      for (let j = 1; j < cable.length; j++) s.beam(cable[j - 1], cable[j], .073, .067, 'cable');
      s.beam([-4.44, 2.01, -2.29], [-4.36, 1.63, -2.29], .096, .11, 'oxide');
    }
  }
  // Watch the rim lamps when viewed from behind. A short broken cage
  // shields each combustion can without crossing the trail socket.
  s.press([[-9.22, .88, z(1.25), .12, .60], [-8.29, .97, z(1.25), .32, .78],
    [-6.51, .85, z(1.37), .28, .78]], ['iron', 'steel', sign < 0 ? 'tally' : 'ash', 'steel',
    'gunmetal', 'iron', 'ash', 'iron'], ['gills', 'iron']);
  fang(s, [-7.12, .71, z(1.82)], [-8.29, .60, z(2.08)], [-9.66, .21, z(2.02)], .34, .21, 'gunmetal');
  if (lod === 2) return;
  s.beam([-8.61, 1.17, z(.84)], [-8.96, .88, z(1.84)], .18, .18, 'steel');
  s.beam([-8.96, .86, z(1.84)], [-8.79, -.23, z(2.12)], .22, .16, 'iron');
  s.beam([-9.19, .89, z(.88)], [-9.19, .89, z(1.57)], .14, .089, 'ember');
  // Keep the throttle emitter live. Only occlude its centre and fit a
  // broken tungsten register to the flared rim, just inside the trail origin.
  s.cylinder([-9.65, .10, z(1.25)], [-9.53, .10, z(1.25)], .21, 'steel', 12, 'ash');
  const seat = (i, r, x) => [x, .10 + r * Math.cos(i * Math.PI / 8), z(1.25 + r * Math.sin(i * Math.PI / 8))];
  for (let i = 0; i < 16; i++) {
    s.face([seat(i, .64, -9.968), seat(i + 1, .64, -9.968), seat(i + 1, .76, -9.95),
      seat(i, .76, -9.95)], i % 4 ? 'gunmetal' : 'steel', [-1, 0, 0]);
  }
}

function chain(s, sign, lod) {
  if (lod === 2) return;
  const at = t => [.13 - 5.46 * t, .31 - 3.08 * t * (1 - t), sign * 3.128];
  // Alternating half turns. Each forged link has a through-hole, a flat
  // working face and a narrow bevel that catches the rim light.
  if (sign > 0 || lod) {
    for (let i = 0; i < 5; i++) s.beam(at(i / 5), at((i + 1) / 5), .12, .13, 'cable');
    return;
  }
  const shape = [[-1, -.42], [-.74, -1], [.74, -1], [1, -.42], [1, .42], [.74, 1], [-.74, 1], [-1, .42]];
  for (let i = 0; i < 9; i++) {
    const t = (i + .5) / 9, centre = at(t), along = unit([5.46, 3.08 * (1 - 2 * t), 0]);
    const up = unit([-along[1], along[0], i % 2 ? 1.82 : -.23]), out = cross(up, along);
    const pin = (p, r, h) => add(add(add(centre, along, p[0] * (.314 + r)), up, p[1] * (.104 + r)), out, h);
    for (let j = 0; j < 8; j++) {
      const p = shape[j], q = shape[(j + 1) % 8];
      s.face([pin(p, .099, 0), pin(q, .099, 0), pin(q, .062, .064), pin(p, .062, .064)], 'steel', out);
      s.face([pin(p, .062, .064), pin(q, .062, .064), pin(q, -.006, 0), pin(p, -.006, 0)], 'gunmetal', out);
    }
  }
}

function anchors(s, lod) {
  s.press([[7.17, -.43, 0, .15, 1.07], [7.81, -.48, 0, .18, 1.22],
    [8.08, -.42, 0, .13, 1.08]], skirt, ['iron', 'weld']);
  if (lod === 2) return;
  for (const i of [-1.5, -.5, .5, 1.5]) {
    const z = i * .51;
    fang(s, [7.85, -.45, z], [8.15, -.30, z], [8.23, .037, z * .93], .125, .20, 'cut');
  }
  for (const sign of sides) {
    const z = r => sign * r;
    for (const x of [-.02, -2.82, -5.42]) {
      const k = [x, -.15, z(3.06)];
      s.beam([x + .19, .19, z(2.18)], k, .42, .39, 'weld');
      fang(s, [x + .31, .01, z(3.08)], [x - .33, -.29, z(3.15)],
        [x - .20, -.73, z(3.13)], .21, .16, 'steel');
      if (!lod) s.cylinder([x, -.09, z(2.87)], [x, -.09, z(3.31)], .165, 'iron', 8, 'oxide');
    }
  }
}

export function buildCrusher(warning, picks, lod) {
  const cage = new Section(crusherUv), shoe = picks ? new Section(crusherUv) : cage;
  throat(cage, lod);
  for (const side of sides) {
    hopper(cage, side, lod);
    cutterHood(cage, side, lod);
    carapace(cage, side, lod);
    chain(cage, side, lod);
  }
  anchors(shoe, lod);
  const build = (section, donor) => {
    const geometry = section.build(donor, 0, donor.name);
    geometry.name = 'Ironback_' + donor.name;
    geometry.userData.spacefaceBatchKey = 'Ironback_' + lod + '_' + donor.name;
    return geometry;
  };
  return [build(cage, warning), picks && build(shoe, picks)];
}
