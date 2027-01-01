// Arena totems need distinct reads at the point where their fields overlap.
// Keep the shader-driven emitters, footprint and existing material layout.
const sides = [-1, 1];

function kiln(get) {
  // A single material for the entire stove. Each face lives inside one
  // of the original four-by-four trim cells. Only the hot seams use the
  // corresponding cells of the emissive map.
  const stove = get('heat-core', true, true);
  const [iron, blue, steel, rust, brass, bone, carbon, ash, copper, scale, enamel, ember] =
    [0, 1, 2, 3, 4, 5, 6, 10, 8, 9, 7, 13];
  function cast(cell, draw) {
    const from = stove.uvs.length;
    draw();
    for (let i = from; i < stove.uvs.length; i += 2) {
      stove.uvs[i] = ((cell % 4) + .5) / 4 + stove.uvs[i] * .011;
      stove.uvs[i + 1] = (Math.floor(cell / 4) + .5) / 4 + stove.uvs[i + 1] * .011;
    }
  }
  cast(iron, () => stove.section(1, [0, 0, 0], [
    [-13.5, 13.65, 16.8, 5.2], [-11.65, 16.6, 19.35, 6.8],
    [-8.35, 16.6, 19.35, 6.8], [-6.67, 14.16, 17.8, 5.2],
  ]));
  // Fluted central crucible. The broad hot slit is recessed under the
  // dark louvers and the flanks retain a cool enamel return.
  cast(scale, () => stove.radial(1, [0, 0, 0], [[-8, 12], [7.6, 13.44]], 12));
  cast(copper, () => stove.radial(1, [0, 0, 0], [[5.67, 13.68], [8.9, 13.68], [11.6, 11.23]], 12));
  cast(ember, () => stove.radial(1, [0, 0, 0], [[11.04, 10.99], [11.79, 10.84]], 12));
  for (const y of [-4.19, .664]) {
    cast(rust, () => stove.radial(1, [0, 0, 0], [[y, 13.69], [y + 1.31, 13.69]], 12));
  }
  for (const d of sides) {
    cast(blue, () => stove.section(1, [14.72 * d, 0, 0], [
      [-9.55, 11.82, 4.32, 2.61], [-3.6, 9.641, 3.116, 2.07],
      [5.59, 9.641, 3.116, 2.07], [9.58, 11.97, 4.35, 2.31],
    ]));
    cast(steel, () => stove.section(1, [14.72 * d, 0, 0], [
      [8.7, 12.96, 4.63, 2.34], [11.56, 12.96, 4.63, 2.34], [13.875, 10.83, 3.17, 1.79],
    ]));
    cast(carbon, () => stove.box([14.72 * d, 13.7, 0], [4.92, .84, 17.83]));
    for (let j = -1; j <= 1; j++) {
      cast(d < 0 ? bone : brass, () => stove.section(1, [14.72 * d, 0, j * 5.627], [
        [13.98, 2.386, 1.622, .44], [15.25, 2.118, 1.399, .41],
      ]));
    }
    cast(iron, () => stove.beam([-11.171, 9.979, 12.8 * d], [11.171, 9.979, 12.8 * d], 2.47, 1, 6));
    cast(ash, () => stove.box([0, 12.058, 12.8 * d], [12.733, 1.34, 2.637]));
    cast(ember, () => stove.box([0, 12.637, 12.8 * d], [6.17, .393, .948]));
    for (const side of sides) {
      cast(steel, () => stove.beam([side * 9.76, -9.11, d * 13.589],
        [side * 7.255, 9.772, d * 12.622], 1.541, 1, 5));
      cast(iron, () => stove.radial(1, [side * 9.62, 0, d * 12.8], [[10.1, 1.55], [13.12, 1.326]], 6));
      cast(ember, () => stove.beam([side * 5.49, -3.565, d * 11.384],
        [side * 4.86, 7.76, d * 12.523], .711, 1, 5));
    }
    cast(enamel, () => stove.box([d * 17.82, .76, 0], [.431, 6.97, 1.113]));
    // Boiler bands return to the check plates on the two shoulders.
    for (const side of sides) {
      cast(iron, () => stove.beam([d * 17.43, -7.18, side * 5.8],
        [d * 17.03, 8.46, side * 5.8], .987, 1, 5));
    }
  }
  for (let i = -2; i <= 2; i++) {
    const w = 10.991 - .721 * i * i;
    cast(scale, () => stove.section(1, [0, 0, i * 4.023], [
      [10.61, 1.312, w, .431], [12.267, 1.287, w, .431], [12.738, .948, w - .771, .394],
    ]));
  }
}

function crucible(get) {
  const jaw = get('BrushedMetal'), carbon = get('deadmetal_recess');
  // Eight inner lugs register the floating neon course against the crown.
  for (let i = 0; i < 8; i++) {
    const a = (i + .5) * Math.PI / 4;
    const at = (r, y) => [r * Math.cos(a), y, r * Math.sin(a)];
    carbon.beam(at(13.52, 10.26), at(19.72, 10.38), .79, 1, 4);
    jaw.beam(at(15.179, 11.186), at(20.87, 11.292), .62, 1, 4);
  }
}

function coil(get) {
  const lid = get('BrushedMetal'), copper = get('BrushedMetal_copper');
  // Short return straps from the four real insulated keepers. The
  // HIGH plate, the inspection stamp and the centre band stay exposed.
  for (const sx of sides) for (const sz of sides) {
    const corner = (r, y) => [r * sx, y, r * sz];
    lid.beam(corner(16.04, 5.7), corner(14.39, 9.26), 1.38, 1, 6);
    copper.beam(corner(14.71, 9.14), corner(10.31, 9.92), .859, 1, 5);
    lid.radial(1, corner(10.82, 0), [[9.17, 1.37], [10.91, 1.086]], 6);
  }
}

export const arenaHardware = [
  ['heat-core', kiln],
  ['induction-crucible', crucible],
  ['arc-coil', coil],
];
