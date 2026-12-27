// Two strips of cold glass above the pilot's battery feeds. The long
// blue run and the white bevel at its forward end show the heading even
// between shots. Cut each recess to the upper skin of its hull. Positions
// and lengths are thousandths of a radius, in the combat package's frame.
//                              x     y   beam  run  foot  roll  half-width
const pads = {
  ship_kestrel:             [-364,  57,  281, 348,  34,  0,    43],
  ship_wasp:                [-583,  83,  307, 290,  36,  .24,  30],
  ship_mule:                [-107, 137,  165, 326,  84,  0,    33],
  ship_hornet:              [-435,  37,  385, 278,   1,  0,    29],
  ship_drifter:             [ -54, 110,  139, 315,  72, -.15,  24],
  ship_pelican:             [-137, 196,  122, 278, 148, -.38,  31],
  ship_bastion:             [-214,  81,  154, 384,  44, -.18,  31],
  ship_ironback:            [-261, 145,  133, 324,  98, -.22,  29],
  ship_ranger:              [-639,  72,  295, 246,  32,  0,    32],
  ship_warden:              [-244, 104,  142, 332,  53, -.62,  25],
  ship_atlas:               [ 295, 126,  145, 271,  89,  0,    29],
  ship_leviathan:           [-279,  36,  238, 410,  12,  0,    31],
  ship_colossus:            [  50, 109,   94, 324,  84,  0,    21],
  // Inboard of the tug's painted motor covers, clear of the winch drum.
  ship_hawser:              [  15, 124,   59, 292,  76, -.08,  30],
};
// On the Mule ride the high inboard sill of the remaining crew coach,
// leaving the escape hatch clear. The Drifter has a curved port shoulder.
const portPads = {
  ship_mule:                [-107, 251,  145, 326, 188,  .38,  22],
  ship_drifter:             [ -54, 127,  104, 315,  62, -.42,  24],
};
const bezel = [0.63, 0.48, 1.04, 1.21];
const edge = [.43, .43, 1.07, 1.07];
const taper = [.46, .46, 1.15, 1.15];
const pearl = [.72, .72, 1.14, 1.14];

export function stampBatteryFeed(body, glass, id, sign) {
  const pad = (sign < 0 && portPads[id]) || pads[id];
  if (!pad) return;
  const [x, y, z, length, heel, roll, width] = pad;
  function p(station, side, h) {
    const offset = side * (width / 43);
    return [(x + station * length) * .001, (h + roll * offset) * .001, sign * (z + offset) * .001];
  }
  const face = (s, a, b, c, d, color, gain, shading) => {
    s.face(sign > 0 ? [a, b, c, d] : [b, a, d, c], color, gain, shading);
  };

  // The shoe sits on the plate, with a scuffed nickel edge on the outside.
  const A = p(-.5, -43, y), B = p(-.47, 43, y), C = p(.36, 43, y), D = p(.5, -43, y);
  const a = p(-.5, -43, heel), b = p(-.47, 43, heel), c = p(.36, 43, heel), d = p(.5, -43, heel);
  face(body, A, B, C, D, 0x12212c, 1, bezel);
  face(body, a, b, B, A, 0xa36d41, 1, edge);
  face(body, b, c, C, B, 0x748793, 1, edge);
  face(body, c, d, D, C, 0xa3adac, 1, edge);
  face(body, d, a, A, D, 0x233544, 1, edge);
  face(body, p(-.34, 32, y + .8), p(-.34, 42, y + 2.5),
    p(.31, 42, y + 2.5), p(.31, 32, y + .8), 0x9dafab, 1, bezel);
  // The staggered break in the glass sweeps in towards the bow. Leave
  // more aperture for the pearl head so it resolves at combat distance.
  const h = y + 1.2;
  // A capped Shiv probe wears the same enamel but has no live contacts.
  face(glass || body, p(-.45, -20, h), p(-.43, 20, h), p(-.062, 31, h), p(.07, -35, h),
    glass ? 0x008bff : 0x547283, glass ? 2.3 : 1, taper);
  face(glass || body, p(.135, -35, h), p(.003, 31, h), p(.311, 31, h), p(.451, -35, h),
    glass ? 0x9dfbff : 0xe7ecde, glass ? 2.1 : 1.2, pearl);
  if (!glass) return;
  // The small aft lens turns down the end of the casting into the chase view.
  face(glass, p(-.498, -24, y - 13), p(-.481, 24, y - 13),
    p(-.481, 24, y - 2), p(-.498, -24, y - 2), 0x28caff, 1.7);
}

