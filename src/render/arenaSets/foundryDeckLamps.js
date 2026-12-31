// The staged Foundry's warning lamps: the lens they share, and the seats of the ones let into the deck, in the
// Weighbridge shutter's sill and along the crane's runway. foundryShutter.js and foundryCraneStory.js light them. The
// seats never move, so foundryInnerWallRows.js draws them with the level's own steel.
import * as THREE from 'three';
import { FOUNDRY_FLOOR_TOP_Y, FOUNDRY_WALL_HALF_DEPTH } from '../../data/foundryHall.js';
import { FOUNDRY_CRANE } from '../../data/foundryArenaPlan.js';
import { FOUNDRY_SAFE_ROOMS, FOUNDRY_WALLS } from '../../data/foundryStages.js';
import { LEVEL_COLORS } from './foundryLevelArchitecture.js';
import { STEEL } from './foundrySteelSheet.js';

const FLOOR = FOUNDRY_FLOOR_TOP_Y;
const SHUTTER_X = FOUNDRY_SAFE_ROOMS.weighbridge.shutter - FOUNDRY_WALL_HALF_DEPTH;
const { z: SHUTTER_Z } = FOUNDRY_WALLS.find(wall => wall.id === 'west_freight');

/** Where the two bars of a lamp's cage cross it, as shares of its length. Its middle stays clear. */
export const FOUNDRY_LAMP_CAGE = [0.27, 0.73];

/** Between the rails and the tape, and outside them: the pilot sees about 150 of the doorway at once. */
export const FOUNDRY_SILL_LAMPS = [[-65, 20], [-29, 13], [29, 13], [65, 20]].map(([along, wide]) => ({ x: SHUTTER_X, z: SHUTTER_Z + along, wide, long: 34, turned: true }));

const RUNWAY_LAMP_Z = [225, 335, 430];
/**
 * The runway's own, as a real one has to say that it is live: a pair either side of the first load's landing and one before
 * the second's. In the deck they cover nobody and are never cut away, and from between the rails the rails do not hide them.
 */
export const FOUNDRY_RUNWAY_LAMPS = [-44, 44].flatMap(side => RUNWAY_LAMP_Z.map(z => ({ x: FOUNDRY_CRANE.x + side, z, wide: 12, long: 26 })));

/** The lens of a lamp let into the deck: it lies along z, or along x when it is `turned`. */
export const foundryDeckLampRow = ({ x, z, wide, long, turned = false }) =>
  [x, FLOOR + 1.7, z, wide, 1.8, long, 0xffffff, turned ? Math.PI / 2 : 0];
/** What it sits in: a steel plate a little wider than it, and the two bars of its cage. */
function foundryDeckLampFrame({ x, z, wide, long, turned = false }) {
  const { wallDark, buttress } = LEVEL_COLORS;
  const box = (along, y, w, h, d, hex, top) => (turned ? [x + along, y, z, d, h, w, hex, 0, top, STEEL.rail] : [x, y, z + along, w, h, d, hex, 0, top, STEEL.rail]);
  return [
    box(0, FLOOR + 0.2, wide + 5, 1, long + 5, wallDark, STEEL.flange),
    ...FOUNDRY_LAMP_CAGE.map(share => box((share - 0.5) * long, FLOOR + 2.65, wide + 4, 0.7, 1.6, buttress, STEEL.rail)),
  ];
}
/** Every deck lamp's seat. */
export const foundryDeckLampFrames = () => [...FOUNDRY_SILL_LAMPS, ...FOUNDRY_RUNWAY_LAMPS].flatMap(foundryDeckLampFrame);

/**
 * A lamp that sits in something: a dark pan, its floor lit round the foot of the glass, and a rounded glass that is dark
 * at its edge and hottest along the tube inside it. It fills a unit box and lies along z. It is all in the vertices, so
 * the lamp stays in the hall's own lamp program, and one geometry does for the shutter, its sill and the crane.
 */
export function buildFoundrySeatedLamp() {
  const position = [], color = [], index = [];
  const ring = (points, y, gain) => {
    const first = position.length / 3;
    for (const [x, z] of points) { position.push(x, y, z); color.push(gain, gain, gain); }
    return Array.from(points, (_, i) => first + i);
  };
  const square = r => [[-r, -r], [-r, r], [r, r], [r, -r]];
  // Eight corners, two to each corner of the pan, in the same order.
  const oval = (x, z, cut) => [[-x + cut, -z], [-x, -z + cut], [-x, z - cut], [-x + cut, z], [x - cut, z], [x, z - cut], [x, -z + cut], [x - cut, -z]];
  const band = (outer, inner) => inner.forEach((v, i) => {
    const n = (i + 1) % inner.length, step = outer.length / inner.length;
    const a = outer[Math.floor(i * step)], b = outer[Math.floor(n * step)];
    if (a !== b) index.push(a, b, v);
    index.push(b, inner[n], v);
  });
  const lip = ring(square(0.5), 0.5, 0.02), corner = ring(square(0.47), -0.5, 0.1);
  band(lip, corner);
  band(corner, ring(oval(0.3, 0.4, 0.12), -0.42, 0.34));
  const shoulder = ring(oval(0.19, 0.32, 0.09), 0.3, 1.25);
  band(ring(oval(0.28, 0.385, 0.12), -0.4, 0.05), shoulder);
  const [near, far] = ring([[0, -0.2], [0, 0.2]], 0.5, 2.85);
  shoulder.forEach((v, i) => {
    const w = shoulder[(i + 1) % 8], ends = [near, near, far, far, far, far, near, near], a = ends[i], b = ends[(i + 1) % 8];
    index.push(v, w, a);
    if (a !== b) index.push(w, b, a);
  });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(color, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(position.length / 3 * 2), 2));
  geometry.setIndex(index);
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  geometry.name = 'sf-foundry-seated-lamp';
  return geometry;
}
