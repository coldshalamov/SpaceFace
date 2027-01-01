// Pressure freight and torn salvage use the same twist-lock grid. The eye
// sockets, spring plates and bent seams all go into the existing steel draws.
const oxide = [.12, .15, .19];
const edge = [.59, .63, .66];
const brass = [.92, .48, .12];

function frame(get, sealed) {
  const corners = get('pod_casts', true);
  for (const s of [-1, 1]) {
    const cage = get(s < 0 ? 'pod_railp' : 'pod_rails');
    for (const x of [-1, 1]) {
      // The cast shoe wraps both rails. A dark recessed lifting socket faces
      // the tug above; the bottom shoe has a solid skid in its place.
      const at = [x * 2.82, 0, 1.51 * s];
      corners.section(1, at, [
        [1.22, .145, .16, .05, oxide], [1.37, .19, .24, .07, .39],
        [1.565, .19, .24, .07, edge], [1.6, .155, .21, .05, .42],
        [1.6, .086, .145, .04, .13], [1.54, .072, .12, .035, .045],
      ]);
      corners.section(1, at, [
        [-1.6, .145, .2, .05, .48], [-1.55, .19, .24, .06, .27],
        [-1.34, .19, .24, .06, oxide], [-1.24, .13, .16, .04],
      ]);
      // Gussets double back to the posts, leaving room for the lot plate.
      for (const up of [-1, 1]) {
        cage.beam([x * 2.39, up * .94, s * 1.49], [x * 1.82, up * 1.5, s * 1.46], .085, .52, 5);
      }
      cage.section(0, [x * 1.78, 1.55, s * 1.43], [
        [-.21, .08, .1, .03, oxide], [-.15, .115, .13, .045, brass],
        [.15, .115, .13, .045, oxide], [.21, .08, .1, .03],
      ]);
    }
    if (sealed) {
      // Independently clipped pressure lines, routed clear of the relief caps.
      for (const side of [-1, 1]) {
        cage.beam([side * 1.24, 1.53, s * 1.41], [side * 1.24, 1.15, s * 1.15], .085, edge, 6);
      }
      cage.beam([-1.25, 1.36, s * 1.28], [1.25, 1.36, s * 1.28], .059, .46, 6);
    }
  }
}

function pressure(get) {
  frame(get, true);
  for (const side of [-1, 1]) {
    const valve = get(side < 0 ? 'relief_a' : 'relief_f');
    // Two raised jaws guard each cap, inside the original valve height.
    for (const s of [-1, 1]) {
      valve.section(1, [.8 * side, 0, s * .425], [
        [1.46, .09, .35, .04, oxide], [1.59, .09, .35, .04, .46],
        [1.85, .07, .23, .03, edge], [1.9, .05, .18, .02],
      ]);
    }
  }
}

// Thin folded strip with a torn tip. The three fragments retain their
// own tumbling pivots and the original extent on each axis.
function fragment(sheet, center, span, axis, flip) {
  const u = span[(axis + 1) % 3], v = span[(axis + 2) % 3];
  const strip = (t, lo, hi, near, far, tone) => {
    const lip = [[lo, near], [hi, far], [hi, far + .065], [lo, near + .065]];
    if (flip) lip.reverse();
    return [(t - .5) * span[axis], lip.map(([a, b]) => [
      (a - .5) * u, (b - .5) * v * (flip ? -1 : 1),
    ]), tone];
  };
  sheet.sweep(axis, center, [
    strip(0, .14, .64, 0, .13, .36),
    strip(.33, 0, .98, .42, .61, brass),
    strip(.4, .04, 1, .48, .69, edge),
    strip(.71, .28, .89, .26, .39, .26),
    strip(1, .56, .77, .83, .935, oxide),
  ]);
}

function torn(get) {
  fragment(get('spill0', true), [-.8, -.7, 3.3], [1.18, 1.354, 1.124], 0, false);
  fragment(get('spill1', true), [.7, .5, 3.9], [.714, .764, .742], 2, true);
  fragment(get('spill2', true), [-2.3, -1.5, 4.4], [.624, .558, .672], 1, false);
  frame(get, false);
  // Two leaves of peeled steel, with a cold return edge and a tear which
  // opens out towards the loose sheets. Keep the mouth clear of the stamp.
  const upper = get('flap_a', true);
  upper.sweep(2, [0, 0, 0], [
    [1.42, [[-2.22, -.36], [-1.99, -.34], [-1.79, .53], [-2, .56]], .31],
    [1.72, [[-2.34, -.33], [-2.16, -.32], [-1.89, .54], [-2.05, .56]], .97],
    [2.05, [[-1.86, -.28], [-1.72, -.24], [-1.42, .47], [-1.58, .52]], .62],
    [2.282, [[-1.4, -.14], [-1.32, -.12], [-1.058, .34], [-1.16, .42]], 1],
  ]);
  const lower = get('flap_b', true);
  lower.sweep(2, [0, 0, 0], [
    [1.44, [[-.143, -1.06], [.94, -.84], [.9, -.66], [-.1, -.92]], .16],
    [1.76, [[-.08, -1.068], [.92, -.82], [.88, -.68], [-.04, -.93]], edge],
    [2.08, [[.17, -.8], [.83, -.52], [.81, -.42], [.17, -.68]], .24],
    [2.25, [[.26, -.68], [.71, -.21], [.66, -.132], [.23, -.59]], brass],
  ]);
}

export const yardPods = [
  ['place_cargo_pod_hazmat', pressure],
  ['place_cargo_pod_standard_breached', torn],
];
