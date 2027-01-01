// Factory finish for the four original one-piece kit bodies. The separately
// rigged Forge freight pod is intentionally outside this release family.
import { Metal, tint } from './esk-metal.mjs';

const iron = [.12, .145, .17];
const steel = [.37, .41, .45];
const brass = [.83, .48, .16];

function pod(doc, volatile) {
  const shoulder = volatile ? .72 : .34;
  const skin = new Metal();
  // Press in the long flanks. Retain a flat shelf under each label and cage.
  const ribs = volatile ? [-1.2, 0, 1.2] : [-1.95, 0, 1.36];
  const rows = [[-2.84, 1.43, 1.43, shoulder, .34], [-2.62, 1.5, 1.5, shoulder]];
  for (const x of ribs) rows.push([x - .3, 1.5, 1.5, shoulder, .48],
    [x - .24, 1.39, 1.38, shoulder, .32], [x + .24, 1.39, 1.38, shoulder, .62],
    [x + .3, 1.5, 1.5, shoulder]);
  rows.push([2.62, 1.5, 1.5, shoulder, .34], [2.84, 1.43, 1.43, shoulder]);
  skin.section(0, [0, 0, 0], rows, volatile ? .84 : .57).replace(doc, 'pod_body');
  // Recessed inspection doors, return flange, double locking bars.
  for (const s of [-1, 1]) {
    const door = new Metal();
    const rim = [[2.76, 1.58, 1.58, .26], [3.01, 1.58, 1.58, .26],
      [3.01, 1.34, 1.34, .32], [2.91, 1.24, 1.24, .32]];
    if (s < 0) rim.reverse();
    door.section(0, [0, 0, 0], rim.map(([x, u, v, cut]) =>
      [s * x, u, v, cut, u === 1.58 ? iron : u === 1.34 ? steel : .52]), .52);
    for (const z of [-.59, .59]) {
      door.box([s * 2.965, 0, z], [.095, 2.58, .11], iron);
      door.box([s * 3.005, -.35, z], [.08, .15, .43], brass);
    }
    door.box([s * 2.92, 0, 0], [.05, 2.55, .055], .08);
    door.replace(doc, s > 0 ? 'pod_endf' : 'pod_enda');
  }
  tint(doc, 'pod_casts', steel);
  for (const s of [-1, 1]) {
    const cage = new Metal();
    for (const y of [-1.49, 1.56]) cage.box([0, y, s * 1.42], [5.76, .14, .16], iron);
    for (const x of [-2.39, 2.39]) {
      cage.box([x, 0, s * 1.5], [.14, 3.09, .14], iron);
      cage.box([x, 1.1, s * 1.57], [.2, .34, .11], brass);
    }
    cage.replace(doc, s > 0 ? 'pod_rails' : 'pod_railp');
  }
  tint(doc, 'pod_plate', .58);
  if (volatile) {
    for (const [suffix, s] of [['a', -1], ['f', 1]]) {
      new Metal().section(0, [s * 1.2, 0, 0], [
        [-.26, 1.52, 1.52, .7], [.26, 1.52, 1.52, .7],
      ]).replace(doc, 'band' + suffix);
      // Pressure relief cartridges retain the old dome extrema.
      new Metal().radial(1, [s * .8, 0, 0], [[1.4, .36, iron], [1.59, .36, steel],
        [1.64, .26, iron], [1.77, .24, brass], [1.8, .3, brass],
        [1.9, .3, steel], [1.95, .22, iron]], 8).replace(doc, 'relief_' + suffix);
    }
    tint(doc, 'placard');
  } else {
    // The rip runs out under the label. Fold two asymmetric lips out of
    // the dark cut. The tumbling debris keeps each original flight envelope.
    const hole = new Metal();
    const path = [[-1.84, -.83], [-.74, -1.06], [.41, -.97], [.69, -.16],
      [.44, .59], [-.88, .77], [-1.63, .61], [-1.98, .04]];
    const rim = path.map(([x, y], i) => [x, y, i % 2 ? 1.69 : 1.56]);
    const inside = path.map(([x, y]) => [x * .86 - .1, y * .8, 1.515]);
    // Return the torn edge into the pressed flank, below its deepest rib.
    const backing = path.map(([x, y]) => [x, y, 1.36]);
    hole.face(inside, .09);
    hole.face([...backing].reverse(), .09);
    for (let i = 0; i < rim.length; i++) {
      const j = (i + 1) % rim.length;
      hole.face([rim[i], rim[j], inside[j], inside[i]], i % 2 ? .97 : .54);
      hole.face([rim[j], rim[i], backing[i], backing[j]], iron);
    }
    hole.replace(doc, 'breach');
    for (const name of ['streak_a', 'streak_b', 'flap_a', 'flap_b']) tint(doc, name, .48);
    for (let i = 0; i < 3; ++i) {
      const name = 'spill' + i;
      const p = doc.getRoot().listNodes().find(n => n.getName() === name).getMesh()
        .listPrimitives()[0].getAttribute('POSITION');
      const lo = p.getMin([]), hi = p.getMax([]);
      const torn = new Metal();
      const edge = [[0, .22, .32], [.25, .04, .23], [.46, .21, .5], [.6, 0, .67],
        [.82, .17, .74], [1, .65, .29], [.78, .58, .26], [.62, .93, .34],
        [.44, .78, .49], [.23, 1, .86], [.18, .67, .67]];
      const fold = xyz => xyz.map((v, j) => lo[j] + v * (hi[j] - lo[j]));
      const lip = edge.map(q => fold([q[0], q[1], i === 1 ? 1 - q[2] : q[2]]));
      for (let k = 0; k < lip.length; k++) {
        const a = lip[k], b = lip[(k + 1) % lip.length];
        torn.face([a, b, fold([.45, .5, 1])], [steel, .71, iron, brass][(k + i) % 4]);
        torn.face([b, a, fold([.54, .44, 0])], steel);
      }
      torn.replace(doc, name);
    }
  }
}

function utility(doc) {
  const body = new Metal();
  body.section(0, [0, 0, 0], [[-2.96, 1.53, 1.78, .39, .37], [-2.7, 1.75, 2, .38, .76],
    [2.7, 1.75, 2, .38, .38], [3, 1.53, 1.78, .39, .61]], .61);
  new Metal().section(1, [0, 0, 0], [[.95, 2.03, 3.03, .33],
    [1.45, 2.03, 3.03, .33]], .61).replace(doc, 'band');
  for (const s of [-1, 1]) {
    // End bulkheads have a dark inset cooling grille below the service lamp.
    const xFace = s > 0 ? 3 : -2.942;
    body.section(0, [xFace, -.36, 0], [[-.052, .85, 1.26, .19],
      [.065, .85, 1.26, .19]], iron);
    for (let j = -2; j <= 2; j++) {
      body.box([xFace + .056 * s, -.36 + j * .263, 0], [.064, .145, 2.15], steel);
    }
    const frame = new Metal().section(0, [s * 2.4, 0, 0], [[-.15, 1.85, 2.1, .43],
      [.15, 1.85, 2.1, .43]], iron);
    // Return lines along the dark side, fed through the main end frames.
    frame.beam([s * 2.3, -1.31, -2], [s * .03, .73, -2], .098, steel);
    frame.box([s * 1.27, -1.23, -2.015], [1.94, .14, .12], iron);
    frame.replace(doc, s > 0 ? 'rib_f' : 'rib_a');
    // Slotted, lifted cooling fins stand on common rails over the deck.
    const fin = new Metal();
    const x = s < 0 ? -.6 : 1.2;
    fin.box([x, 1.81, 0], [1.79, .21, .46], iron);
    fin.section(2, [x, 2.39, 0], [[-.105, .85, .61, .18], [.105, .85, .61, .18]], steel);
    for (let i = -2; i <= 2; ++i) fin.box([x + i * .28, 2.39, 0], [.12, .93, .27], iron);
    fin.box([x, 2.95, 0], [1.42, .1, .26], brass);
    fin.replace(doc, s > 0 ? 'radfin_b' : 'radfin_a');
  }
  body.replace(doc, 'body');
  const grille = new Metal().box([.8, .6, 2.05], [1.4, 1, .15], iron);
  for (let i = -1; i <= 1; i++) grille.box([.8, .6 + i * .24, 2.13], [1.16, .13, .13], steel);
  grille.replace(doc, 'vent');
  for (const [name, x, y, w, h] of [['hatch_a', -1.4, -.6, .6, .8], ['hatch_b', 1.8, -.8, .5, .6]]) {
    new Metal().section(2, [x, y, 2], [[-.05, w, h, .13, iron], [.07, w, h, .13, iron],
      [.12, w - .09, h - .09, .09, .64]])
      .box([x - .16, y, .15 + 2], [.085, .56, .11], iron)
      .box([x + .18, y + .25, 2.14], [.22, .105, .09], brass).replace(doc, name);
  }
  tint(doc, 'lugs', steel);
  tint(doc, 'pipe_side', .27);
  tint(doc, 'pipe_top', brass);
}

function observatory(doc) {
  // Flared pressure pedestal. Stop the glass at the catwalk, where the
  // bottom half of the old sphere protruded below the occupied deck.
  new Metal().radial(1, [0, 0, 0], [[0, 1.6, iron], [.28, 1.6, steel],
    [.47, 1.36, iron], [.71, 1.36, brass], [.8, 1.18]], 12).replace(doc, 'base');
  new Metal().radial(1, [0, 0, 0], [[.78, 1.11, .65], [2.55, 1.11, iron],
    [2.65, 1.21, steel], [2.94, 1.21, iron], [3.07, 1.44, .51],
    [3.81, 2.48, iron], [4.12, 2.52]], 12).replace(doc, 'stalk');
  const crown = new Metal().radial(1, [0, 0, 0], [[3.95, 2.7, .8], [4.16, 2.9, iron],
    [4.4, 2.9, steel]], 16);
  const profile = [[4.4, 2.49], [5.17, 2.5], [6.28, 2.01], [7.14, 1.04], [7.38, .45]];
  const panes = new Metal().radial(1, [0, 0, 0], profile, 16);
  for (let i = 0; i < panes.positions.length; i += 3) {
    const [x, y, z] = panes.positions.slice(i, i + 3);
    const horizon = Math.max(0, 1 - Math.abs(y - 5.17) / 1.3);
    const glint = Math.max(0, Math.cos(3 * Math.atan2(z, x) + .38 * y)) ** 12;
    panes.colors[i] = 9 + 36 * horizon + 64 * glint;
    panes.colors[i + 1] = 23 + 75 * horizon + 105 * glint;
    panes.colors[i + 2] = 58 + 92 * horizon + 97 * glint;
  }
  panes.replace(doc, 'dome');
  // Fold a tapered steel sash over each second facet. The amber band
  // remains visible through eight windows around the gallery.
  for (let i = 0; i < 8; i++) {
    const a = i * Math.PI / 4;
    crown.beam([2.69 * Math.cos(a), 4.26, 2.69 * Math.sin(a)],
      [3.09 * Math.cos(a), 4.46, 3.09 * Math.sin(a)], .067, steel, 4);
    // A folded bead with a bright leading facet and a dark return against
    // the glass. Keep the underside visible through the gap over the pane.
    const sash = profile.map(([y, r]) => {
      const point = (d, radius) =>
        [Math.cos(a) * radius - Math.sin(a) * d, y, Math.sin(a) * radius + Math.cos(a) * d];
      return [point(-.089, r + .095), point(-.0534, (r + .095) * 1.008), point(.089, r + .095)];
    });
    crown.face(sash[0], iron);
    for (let j = 1; j < sash.length; ++j) {
      const [p, lip, q] = sash[j - 1], [r, nextLip, s] = sash[j];
      crown.face([p, r, nextLip, lip], .88);
      crown.face([lip, nextLip, s, q], [.024, .04, .063]);
      crown.face([q, s, r, p], [.024, .04, .063]);
    }
    crown.face([...sash.at(-1)].reverse(), iron);
  }
  crown.radial(1, [0, 0, 0], [[7.2, 1.02, iron], [7.38, 1.02, steel],
    [7.47, .49, brass]], 12).replace(doc, 'ring');
  tint(doc, 'balcony', .42);
}

export function finishPressureShells(doc, id) {
  if (id === 'cargo_pod_hazmat' || id === 'cargo_pod_standard_breached') pod(doc, id === 'cargo_pod_hazmat');
  else if (id === 'utility_module') utility(doc);
  else if (id === 'observation_blister') observatory(doc);
}
