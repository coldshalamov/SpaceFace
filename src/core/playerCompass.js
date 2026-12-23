// Player-facing compass. One convention for every bearing a pilot reads.
//
// The rule is the screen, read like a map: north is screen up, east is screen
// right, south is screen down, west is screen left. The chase camera sits on −z
// and looks toward +z, so world +z is screen up (src/ui/hud.js
// objectiveBearingGlyph, measured 2026-09-19) and north is +z. World −x is
// screen right, so east is −x — which means world +x is west, plainly. The
// world's x axis is an internal detail a player never sees; only these words
// reach them, and they follow the screen, not the axis.
//
// Cryo quadrant keys put nw/ne on +z, which is north here.

const HYPHEN = Object.freeze([
  'east', 'north-east', 'north', 'north-west', 'west', 'south-west', 'south', 'south-east',
]);
const LETTERS = Object.freeze(['E', 'NE', 'N', 'NW', 'W', 'SW', 'S', 'SE']);

/** Index 0 is east (world −x, screen right). −1 when the offset is not a finite vector. */
export function playerBearingIndex(dx, dz) {
  if (!Number.isFinite(dx) || !Number.isFinite(dz)) return -1;
  return (Math.round(Math.atan2(dz, -dx) / (Math.PI / 4)) + 8) % 8;
}

/** 'north', 'northeast', 'east', … Empty when the offset is not finite. */
export function playerBearingName(dx, dz) {
  const index = playerBearingIndex(dx, dz);
  return index < 0 ? '' : HYPHEN[index].replace('-', '');
}

/** 'north', 'north-east', 'east', … The scanner and kettle tells use the hyphen. */
export function playerBearingHyphen(dx, dz) {
  const index = playerBearingIndex(dx, dz);
  return index < 0 ? '' : HYPHEN[index];
}

/** 'N', 'NE', 'E', … Chart octants, rumor cards, and the scan compass. */
export function playerBearingLetter(dx, dz) {
  const index = playerBearingIndex(dx, dz);
  return index < 0 ? '' : LETTERS[index];
}
