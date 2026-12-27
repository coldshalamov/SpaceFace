// Two strips of cold glass above the pilot's battery feeds. The long
// blue run and the white bevel at its forward end show the heading even
// between shots. Cut each recess to the upper skin of its hull. Positions
// and lengths are thousandths of a radius, in the combat package's frame.
//                              x     y   beam  run  foot  roll  half-width
const pads = {
  ship_kestrel:             [-364,  57,  281, 348,  34,  0,    43],
  ship_wasp:                [-550,  82,  336, 309,  58,  0,    36],
  ship_mule:                [-222, 122,  219, 404,  86,  0,    41],
  ship_hornet:              [-289,  35,  285, 378,  12,  0,    35],
  ship_drifter:             [ -54, 110,  139, 315,  72, -.15,  24],
  ship_pelican:             [-137, 196,  122, 278, 148, -.38,  31],
  ship_bastion:             [-214,  81,  154, 384,  44, -.18,  31],
  ship_ironback:            [-261, 145,  133, 324,  98, -.22,  29],
  ship_ranger:              [-604,  72,  295, 276,  35,  0,    32],
  ship_warden:              [-310,  98,  145, 386,  55, -.71,  27],
  ship_atlas:               [ 295, 126,  145, 271,  89,  0,    29],
  ship_leviathan:           [-279,  36,  238, 410,  12,  0,    31],
  ship_colossus:            [  50, 109,   94, 324,  84,  0,    21],
  ship_hawser:              [-207,  69,  110, 331,  38,  0,    19],
};
// The Drifter has a curved port shoulder. Its starboard shoulder
// has a wider flat service bay with a different mounting height.
const drifterPort = [-54, 127, 104, 315, 62, -.42, 24];
const bezel = [0.63, 0.48, 1.04, 1.21];
const edge = [.43, .43, 1.07, 1.07];
const taper = [.46, .54, 1.16, 1.2];

export function stampBatteryFeed(body, glass, id, sign) {
  const pad = id === 'ship_drifter' && sign < 0 ? drifterPort : pads[id];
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
  // The small aft lens turns down the end of the casting into the chase view.
  const h = y + 1.2;
  face(glass, p(-.42, -29, h), p(-.40, 29, h), p(.064, 29, h), p(.155, -29, h), 0x008bff, 2.3, taper);
  face(glass, p(.221, -29, h), p(.13, 29, h), p(.34, 29, h), p(.432, -29, h), 0x75f5ff, 2.1);
  face(glass, p(-.498, -24, y - 13), p(-.481, 24, y - 13),
    p(-.481, 24, y - 2), p(-.498, -24, y - 2), 0x28caff, 1.7);
}

