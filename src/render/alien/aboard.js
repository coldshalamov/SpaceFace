// The creature when it carries you: the bell round your machine, the ring at your hand, a ring round each thing that
// is on your line, and the ring it throws. One body. What it is doing comes from the room; nothing here decides anything.
import * as T from 'three';
import { AT_HAND, AT_HULL, createBell } from './bell.js';

const ease = v => { v = Math.min(1, Math.max(0, v)); return v * v * (3 - 2 * v); };
export const BELL = 15, RISE = 9;

/** A ring lies in the flight plane. To look round on the glass it has to be stretched away from the camera. */
export function roundOnGlass(camera, hand, r, high = 0) {
  const e = camera.matrixWorld.elements, x = hand.x - e[12], y = hand.y + e[14], n = Math.hypot(x, y), up = Math.max(1, e[13] - high);
  const k = Math.min(6, Math.hypot(n, up) / up), l = (k - 1) / (1 + 0.45 * k);
  return n < 0.01 ? { r } : { r: r / (1 - 0.45 * l), sx: l * x / n, sy: l * y / n };
}

export function createCreature() {
  const bell = createBell(), a = new T.Vector3(), b = new T.Vector3();
  const body = { grade: 1, centre: { x: 0, y: 0 }, tips: [], spine: new Float32Array(65 * 4 * 4) };
  const grip = [0, 0], held = [null, null];
  let beat = 0, push = 0, lit = 1;
  // Pixels a metre, across, at a place in the plane.
  function scale(camera, x, y, width) {
    const e = camera.matrixWorld.elements;
    a.set(x, 0, -y).project(camera);
    b.set(x + e[0], e[1], -y + e[2]).project(camera);
    return Math.max(0.2, Math.hypot(b.x - a.x, 0) * width / 2);
  }
  // It is a lamp. What is near it is lit by it, and by nothing else that is blue.
  const light = new T.PointLight(0x3a8cff, 0, 62, 1.6);
  return {
    mesh: bell.mesh, body, light, learn: bell.learn, write: bell.write,
    /** lines: [{ x, y, r, load }]. span: how wide the bell is, metres from the middle. wave: seconds since it threw a ring. dark: 0..1, the fires are out. */
    update({ t, dt, hand, hull, lines, wave = 99, thrust = 0, dark = 0, span = BELL, tight = false, work = 0, strength = 1 }, camera, width, height) {
      push = T.MathUtils.damp(push, thrust, 6, dt);
      beat = (beat + dt / (2.7 - 1.75 * push)) % 1;
      lit = T.MathUtils.damp(lit, 1 - 0.55 * dark, 3, dt);
      const pulse = beat < 0.22 ? ease(beat / 0.22) : 1 - ease((beat - 0.22) / 0.78);
      const press = wave < 0.11 ? ease(wave / 0.11) : wave < 0.5 ? 1 - ease((wave - 0.11) / 0.3) : 0;
      const home = scale(camera, hull.x, hull.y, width), px = 1 / scale(camera, hand.x, hand.y, width);
      const out = wave > 0.11 && wave < 0.95, far = (wave - 0.11) / 0.84, v = Math.hypot(hull.vx, hull.vy);
      const lean = Math.min(0.3, v * 0.0018) / (v || 1);
      const rings = [
        { x: hand.x, y: hand.y, ...roundOnGlass(camera, hand, 15 * px), hole: 0.8, light: .38+.62*strength, at: AT_HAND, spin: 0.5, draw: press * 0.9 },
        { x: hull.x, y: hull.y, r: span, rise: RISE * span / BELL, hole: tight ? .84 : .42, at: AT_HULL, light: tight ? .5*lit*strength : lit, draw: tight ? work*.24 : pulse * (0.45 + 0.4 * push) + press * 0.8,
          spin: 0.07*strength, whole: strength, sx: hull.vx * lean, sy: hull.vy * lean },
        { x: hull.x, y: hull.y, r: 14 + 150 * (1 - (1 - Math.min(1, Math.max(0, far))) ** 2), hole: 0.93, spin: 0.4, ripple: 1.2,
          grow: out ? 260 * (1 - far) : 0, light: out ? 1.5 * (1 - ease((far - 0.45) / 0.55)) : 0 },
      ];
      const wants = [2, 0, out ? 14 : 0];
      for (let i = 0; i < 2; i++) {
        const q = lines[i];
        if (q) held[i] = q;
        grip[i] = T.MathUtils.damp(grip[i], q ? 1 : 0, q ? 9 : 5, dt);
        const h = held[i] || hull, load = q?.load || 0;
        rings.push({ x: h.x, y: h.y, r: (h.r || 3) + 2 + 5 * (1 - grip[i]) - load, hole: 0.95, light: grip[i] * (1 + 0.5 * load) / 3, spin: i ? 0.4 : -0.35,
          ripple: 0.7 + 1.6 * load, rise: 0.8 });
        wants.push(q ? 5 : 0);
      }
      wants[1] = 40 - wants.reduce((x, y) => x + y, 0);
      if (strength < 1) {
        const gone = Math.round(wants[1]*(1-strength));
        wants[1] -= gone;
        rings.push({x:hull.x,y:hull.y,r:0,hole:0,light:0});
        wants.push(gone);
      }
      light.position.set(hull.x, 9, -hull.y);
      light.intensity = (tight ? 450*strength : 900) * lit * (0.8 + 0.5 * pulse + 1.4 * press);
      // What it touches goes grey, and dark close by.
      body.centre.x = hull.x; body.centre.y = hull.y;
      body.tips.length = 0;
      lines.forEach((q, i) => {
        body.tips.push(q);
        for (let k = 0; k < 65; k++) { body.spine[(i * 65 + k) * 4] = q.x; body.spine[(i * 65 + k) * 4 + 1] = q.y; }
      });
      bell.update({ t, dt, hand, hull, rings, wants, ppm: home, size: T.MathUtils.clamp(home * 0.16, 1.1, 2.1) }, width, height);
    },
    dispose: bell.dispose,
  };
}
