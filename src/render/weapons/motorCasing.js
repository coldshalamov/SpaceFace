import { Surface } from '../machinedSurface.js';

// One machined shell per size and allegiance, local +X along flight.
// Keep the tail plane at -R where the presenter's motor meets the casing.
// The heavy end cap has its own arming lamp. The dart can close the nose
// in the same draw as the rest of the missile.
export function motorCasing(heavy, family) {
  const s = new Surface();
  const steel = 0x778697, iron = 0x343947, ceramic = 0xe0dcca;
  const hostile = family === 'warm';
  const signal = hostile ? 0xff5017 : 0x23c7ff;
  const n = heavy ? 8 : 6;
  function ring(x, r) {
    return Array.from({ length: n }, (_, j) => {
      // Match the eight flats of the separate armed warhead at x = 1.
      const angle = (j + (heavy ? 0 : .5)) * 2 * Math.PI / n;
      return [x, r * Math.cos(angle), r * Math.sin(angle)];
    });
  }
  let rim = ring(-1, .31);
  s.face(rim.slice().reverse(), 0x171b28);
  function turn(x, r, color, shade = .8) {
    const next = ring(x, r);
    s.sleeve(rim, next, color, shade);
    rim = next;
  }
  turn(-.81, .23, 0xc67642, 1.26);
  turn(-.70, heavy ? .49 : .34, steel, .4);
  turn(-.42, heavy ? .49 : .34, iron);
  turn(-.18, heavy ? .49 : .34, signal, .84);
  turn(heavy ? .52 : .86, heavy ? .49 : .34, ceramic, .53);
  if (heavy) {
    turn(.78, .49, signal);
    turn(1, .40, iron, 1.22);
    // The warhead base closes this joint.
  } else {
    turn(1.08, .34, iron);
    turn(1.61, .15, steel);
    turn(1.78, .07, signal);
    s.face(rim, ceramic, 1.2);
  }

  // Swept vanes on the dart, clipped square thrust paddles on the
  // torpedo. The roots disappear into the collar, so omit their backs.
  for (let i = 0; i < 4; i++) {
    const a = Math.PI * .5 * i;
    const c = Math.cos(a), z = Math.sin(a);
    const p = (x, r, w) => [x, c * r - z * w, z * r + c * w];
    // Friendly fins sweep back over the motor. The hostile racks throw
    // hooked blades ahead of the collar, readable even without team tint.
    const half = w => {
      if (hostile) return heavy
        ? [p(-.70, .38, w), p(.18, .38, w), p(.58, .71, w * .5), p(-.09, .71, w * .5)]
        : [p(-.70, .25, w), p(.12, .25, w), p(.46, .80, w * .33), p(.12, .80, w * .33)];
      return heavy
        ? [p(-.70, .38, w), p(.27, .38, w), p(-.20, .71, w * .6), p(-.94, .71, w * .6)]
        : [p(-.70, .25, w), p(.19, .25, w), p(-.77, .80, w * .33), p(-1.04, .80, w * .33)];
    };
    const b = half(heavy ? .087 : .051), t = half(heavy ? -.087 : -.051);
    const coat = heavy ? steel : signal;
    s.face(b, coat, 1, [.39, .58, 1, 1]);
    s.face([t[3], t[2], t[1], t[0]], coat, 1, [1, 1, .58, .39]);
    s.face([b[1], t[1], t[2], b[2]], ceramic);
    s.face([b[2], t[2], t[3], b[3]], heavy ? signal : ceramic);
    s.face([b[3], t[3], t[0], b[0]], iron);
  }
  return s.geometry(true);
}
