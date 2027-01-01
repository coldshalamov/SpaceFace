// Static beds take the weight of the moving assemblies. Keep every animated
// hook (including its copies in the distance models) off the welded parts.
function argument(get, level) {
  const hull = get('Hull'), steel = get('Mechanical');
  // Hull colour is a multiplier against the amber primer in this export.
  const slate = [.051, .18, 1], oxblood = [.141, .082, .404], graphite = [.012, .039, .255];
  const close = level === 0;
  for (const side of [-1, 1]) {
    // The two runs of inspection plates float .45 above the deck. A
    // continuous coaming seats both rows, following the taper of the belt.
    if (level < 2) {
      const bed = (x, width) => {
        const z = (40.25 - x / 4) * side;
        return [x, [[2.5, z - width], [4.13, z - width], [4.13, z + width], [2.5, z + width]]];
      };
      hull.sweep(0, [0, 0, 0], [bed(-134, 7), bed(-124, 9.5), bed(83, 9.5), bed(96, 7)], graphite);
    }
    // Three independent recoil slides. The end of each shoe projects over
    // the stepped armour belt, with the barrel pair clear above it.
    for (const [x, z] of [[-69, 73], [-23, 67], [23, 58]]) {
      const station = [x, 0, side * z];
      if (level === 2) {
        hull.section(1, station, [[-2, 10, 13], [6.4, 8, 9]], oxblood);
        continue;
      }
      hull.section(1, station, [[-2, 10, 14, 4], [4.3, 9, 11, 3]], oxblood);
      steel.radial(1, station, [[3.9, 8.6], [6.4, 7.4]], close ? 10 : 6);
      if (close) {
        for (const d of [-1, 1]) {
          hull.section(2, [x + 10.4 * d, 3.7, side * (z - 1)], [[-9, 1.2, 1.7], [9, 1.2, 1.7]], graphite);
        }
      }
    }

    // Carry the outboard bells into the stern on sloping shoulders.
    for (const z of [36, 60]) {
      hull.section(0, [0, -.7, side * z], level === 2
        ? [[-152, 5, 6], [-144, 7, 8], [-125, 3.8, 7]]
        : [[-154, 5.9, 6, 2], [-145, 8, 9, 3], [-125, 3.8, 7, 1.6]], slate);
      if (close) steel.section(0, [0, 0, side * z], [[-149, 7, 9, 2], [-144, 7.9, 10, 2.5]]);
    }
    if (level < 2) {
      // Support the two exposed stern marker lenses from underneath.
      hull.section(0, [0, -1, side * 78], [[-137, 1.8, 3.8, 1], [-130, 3.2, 7, 1.6],
        [-121, 2.7, 5.5, 1], [-113, 1.5, 3, 1]], oxblood);
      // Pitched buttresses brace the command trunk below the bridge.
      for (const x of [-114, -86]) {
        hull.section(1, [x, 0, side * 28], [[2, 14, 6, 2], [12, 13, 5, 2], [30, 6, 3, 1]], slate);
      }
    }
    // A low pair of bearings under the swivelling rangefinder.
    steel.section(1, [-112, 0, side * 8], [[32, 4, 5], [35.6, 2.6, 2.4]]);
  }
}

// The tug has to take lateral knocks when pushing a larger hull. Stand the
// sponson fenders proud of the pipes, with bare end ferrules and a tired
// yellow crown at each end. Keep the ram, fairlead and hook travel free.
function yardTug(get, level) {
  const hull = get('Hull'), metal = get('Mechanical');
  const rubber = [.035, .082, 1], ochre = [1, 1, .455], gunmetal = [.18, .188, .208];
  for (const side of [-1, 1]) {
    if (level < 2) {
      const lamp = [-9.3, 0, side];
      metal.section(1, lamp, [[1.18, .3, .46, .09], [1.55, .27, .33, .08],
        [1.97, .14, .16, .05], [2.08, .14, .16, .05]], gunmetal);
      // A fixed bearing under the rotating drum. The sacrificial cheek
      // still has its own damage hook, clear of the fixed foot.
      metal.section(1, [-7.6, 0, side * 1.44], [[.8, .42, 1.28, .16],
        [1.42, .36, 1.16, .15], [1.73, .22, .88, .12]], gunmetal);
    }
    for (const x of [-8.65, 1.55]) {
      const p = [x, 0, side * 3.47];
      hull.section(1, p, [[-.83, .22, .35, .12], [-.54, .43, .54, .21],
        [.76, .43, .54, .21], [1.16, .26, .44, .16]], rubber);
      if (level < 2) {
        metal.section(1, p, [[.84, .405, .53, .15], [.98, .37, .51, .18]]);
        hull.section(1, p, [[1.04, .34, .48, .16], [1.19, .25, .41, .14]], ochre);
      }
    }
    if (!level) {
      const z = side * 3.16;
      metal.beam([-6.48, .68, z], [-6.14, 1.54, z], .09, gunmetal);
      metal.beam([-6.14, 1.54, z], [-.83, 1.54, z], .09, gunmetal);
      metal.beam([-.83, 1.54, z], [-.45, .68, z], .09, gunmetal);
      for (const x of [-5.84, -3.5, -1.14]) metal.beam([x, .91, z], [x, 1.54, z], .065);
    }
  }
}

export const heavyCradles = [
  ['SF_WHOLESHIP_YARD_TUG', yardTug],
  ['SF_SHIP_LAST_ARGUMENT', argument],
];
