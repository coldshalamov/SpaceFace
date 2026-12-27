// The broken hoist over Cryo's surgery floor. It still holds the circular
// pressure lock in its jaws. All dimensions here are local to the wreck.
// The right-hand half of the existing ward sheet occupies U [1, 2].
const SUN = [1.004, .506, 1.496, .996];
const HATCH = [1.505, .506, 1.995, .996];
const DRAIN = [1.005, .005, 1.495, .494];
const IRON = [1.510, .012, 1.658, .485];
const TUSK = [1.673, .014, 1.818, .489];
const GRILL = [1.842, .055, 1.990, .481];
const CABLE = [1.944, .025, 1.977, .481];
const WELD = [1.642, .056, 1.664, .446];
const TAU = Math.PI * 2;

export function hangBlackSun(mesh, block, span, opening, deck) {
  // Walk counterclockwise from the right of the lock, looking in from
  // the negative X side. Keep the front, return and sheared edge split.
  const emit = (p, tile, u, v, light, circuit, overhead) => {
    mesh.vertex(...p, tile[0] + u * (tile[2] - tile[0]), tile[1] + v * (tile[3] - tile[1]),
      light, circuit, overhead);
  };
  function sheet(a, b, c, d, tile, light, circuit = 0, overhead = 1) {
    const j = mesh.offset;
    emit(a, tile, 0, 0, light, circuit, overhead);
    emit(b, tile, 1, 0, light, circuit, overhead);
    emit(c, tile, 1, 1, light, circuit, overhead);
    emit(d, tile, 0, 1, light, circuit, overhead);
    mesh.index.push(j, j+1, j+2, j, j+2, j+3);
  }

  // Loft a creased, double-edged beam around the points of a hooked
  // silhouette. Each rib has a bright contact edge and a dark return.
  // A station holds [depth, lateral position, height, half-width].
  function prong(points, gauge, tile, brightness, hot = 0) {
    let previous;
    for (let i = 0; i < points.length; i++) {
      const [x, z, y, w] = points[i];
      const a = points[Math.max(0, i-1)], b = points[Math.min(points.length-1, i+1)];
      const dy = b[2] - a[2], dz = b[1] - a[1];
      const k = w / Math.hypot(dy, dz);
      const side = k * dy, up = -k * dz;
      const section = [
        [x, y + up, z + side], [x - gauge*w, y - up*.21, z - side*.21],
        [x, y - up, z - side], [x + gauge*w, y - up*.21, z - side*.21],
      ];
      if (previous) {
        for (let j = 0; j < 4; j++) {
          const n = (j + 1) % 4;
          const broad = j === 0 || j === 3;
          sheet(previous[n], previous[j], section[j], section[n],
            broad ? tile : WELD, brightness * (broad ? 1 : 1.62), broad ? 0 : hot);
        }
      }
      previous = section;
    }
  }

  const x = 19, y = 61;
  const point = (depth, angle, r) => [x + depth, y + r * Math.sin(angle), r * Math.cos(angle)];
  // The pressure lock has been welded into a blind pupil. An eccentric
  // old bearing, interrupted red coils, and a toothed outside rim.
  const n = 36;
  for (let i = 0; i < n; i++) {
    const a = TAU * i / n, b = TAU * (i+1) / n;
    const tooth = i % 3 === 0;
    for (const sign of [-1, 1]) {
      function fillet(ra, rb, da, db, tile, value, heat) {
        const t = sign > 0 ? a : b, s = sign > 0 ? b : a;
        sheet(point(da*sign, t, ra), point(da*sign, s, ra),
          point(db*sign, s, rb), point(db*sign, t, rb), tile, value, heat);
      }
      fillet(15.1, 17.7, 6.8, 4.3, IRON, 2.6, 0);
      fillet(14.5, 15.2, 6.5, 6.8, WELD, 1, tooth ? 0 : -8.62);
      fillet(11.4, 14.5, 4, 6.5, tooth ? TUSK : GRILL, 1.65, 0);
      fillet(10.9, 11.5, 4.1, 4.2, IRON, 1, -8.28);
      if (tooth) fillet(17.5, 20.3, 4.4, 1.7, TUSK, 1.38, 0);
    }
    sheet(point(-4.3, b, 17.7), point(-4.3, a, 17.7),
      point(4.3, a, 17.7), point(4.3, b, 17.7), GRILL, .95);
  }
  for (const s of [-1, 1]) {
    const p = x - 4.02*s;
    sheet([p, y-13.3, -13.3*s], [p, y-13.3, 13.3*s],
      [p, y+13.3, 13.3*s], [p, y+13.3, -13.3*s], SUN, 2.36);
    const u = p - s*.18;
    sheet([u, y-1.3, 0], [u, y+3.8, .71*s], [u, y+6.6, 0], [u, y+3.8, -.71*s], IRON, .1, -10.4);

    // False ribs travel from the wall shoes through three survivors of
    // the roof. Recurve the spurs, and leave a raw gap where one snapped.
    const rib = (stations, gauge, skin, value, hot) =>
      prong(stations.map(([d, z, h, r]) => [x+d, s*z, y+h, r]), gauge, skin, value, hot);
    rib([[0,13,3,4],[-1,39,11,6],[1,69,13,4.6],[0,86,6,5],[2,opening+8,-12,8]], 1.1, IRON, 2.05);
    rib([[1,14,6,2],[1,34,11,3],[1,48,18,2],[4,60,32,1.4],[7,64,51,.08]], .91, TUSK, 1.60);
    rib([[-2,17,-4,3],[-4,32,-13,2.6],[-3,47,-14,1.7],[0,69,-6,.09]], 1.01, TUSK, 1.81, -.055);
    rib([[-2,30,8,3],[2,52,3,3.2],[4,69,-8,3.1],[3,80,-16,1.7],[2,89,-32,.08]], .86, GRILL, 2.48);
    rib([[1,7,-13,2],[2,15,-20,1.35],[1,17,-26,1],[0,15,-31,.06]], .72, TUSK, 1.6);
    for (let j = 0; j < 4; j++) {
      const h = 10 + j*2;
      const base = 33 + 13*j;
      rib([[3,base,h-4,2.9],[4,base+5,h+4,2.4],[6,base+11,h+11,1.1],
        [8,base+18,h+14+6*Math.sin(1.5*j+s),.06]], 1.31, WELD, 1.78);
    }
    // Catch hooks are wider than the hoop only near the two walls.
    for (const d of [-1, 1]) {
      const base = d*(span-39);
      for (let j = 0; j < 4; j++) {
        const tip = s > 0 && j === 2 && d === -1 ? 67 : 32 + j * 5;
        prong([
          [base, s*(opening+14), 13, 7], [base, s*100, 34, 5.3], [base-d*3, s*85, 47, 4.2],
          [base-d*8, s*68, 56, 2.8], [base-d*14, s*tip, 67+j*6, .07],
        ].map(([a,b,c,w]) => [a - j*d*13, b, c+j*5, w]), .79, j === 1 ? TUSK : IRON, j === 1 ? 1.32 : 1.8);
      }
    }
    // Displaced lift wires. One carries a broken grapple over each
    // service rail, far enough above the fighting plane for a pilot.
    for (let j = 0; j < 3; j++) {
      const z = 50+j*8;
      const p = 2 + (j-1)*3;
      const bottom = j === 1 ? 26 + 9*s : 36+4*Math.sin(2*j+s);
      prong([[p+6, s*(z-2), 70, .7], [p, s*z, bottom+8, .68],
        [p, s*(z+3), bottom+2, 1.72], [p, s*z, bottom, 1.25],
        [p, s*(z-3), bottom+1, .89], [p+1, s*(z-2), bottom+6, .08]], .93, CABLE, 2.1);
    }
  }

  prong([[x, 0, y-15, 3.8], [x, 0, y-21, 2.1], [x, 0, y-34, .09]], 1, TUSK, 1.95);
  block(x, y+31, 0, 6.8, 37, 8, GRILL, 2.6, 0, 0, 0, 1);
  block(x, y+46, 0, 4, 21, 3, TUSK, 1.4, 0, 0, 0, 1);

  // The sign and the drain occur exactly once. The chip in the varnish
  // at this loading station picks up a red glint as the bow beam moves.
  const door = -174, z = opening + .14;
  block(door, 18.2, z+1.74, 36, 36.2, 3, IRON, 1.46);
  sheet([door+16, 2.3, z], [door-16, 2.3, z], [door-16, 34.3, z], [door+16, 34.3, z], HATCH, 1.28, 0, 0);
  block(door, 36.3, z+1.94, 37, 2.6, 3, GRILL, 2.3);
  block(door, 35, z+.16, 21, .75, .42, WELD, 1, 0, 0, 1.7);
  // Replace a bay in the grating between the guide stripe and the curb.
  // The raised lip continues as twin runners under the old jet bridge.
  const floor = deck + .46;
  sheet([door-20, floor, 59], [door+20, floor, 59],
    [door+20, floor, 19], [door-20, floor, 19], DRAIN, 1.28, 0, 0);
  block(door, deck+.22, 39, 43, .44, 42, GRILL, .35);
  for (const side of [-1, 1]) {
    block(door, deck+.48, 39+20*side, 43, 1.15, 1.24, WELD, 1.42);
    block(door+20*side, deck+.59, 39, 1.72, 1.37, 41, WELD, 1.19);
    block(door+20*side, deck+1.9, 85, 1.8, 3.8, 51, IRON, 1.19);
    block(door+20*side, deck+4, 85, .72, .67, 51, WELD, 1.89);
    for (const z of [22, 56, 78, 107]) {
      block(door+20*side, deck+(z < 60 ? 1.2 : 4), z, 2.8, 1.6, 2.9, GRILL, 1.79);
    }
  }
  // Notice the motif at the entrance, then meet its source in the dark.
  const face = -span - .36;
  const post = -opening - 19;
  sheet([face, -9, post-17], [face, -9, post+17], [face, 25, post+17], [face, 25, post-17], SUN, 3.5, 0, 0);
  for (const side of [-1, 1]) {
    block(face+.9, 8, post + side*17.6, 3.8, 37, 1.6, WELD, 2.2);
    block(face+.5, 8+side*17.6, post, 2.4, 1.6, 35, IRON, 2.7);
  }
}
