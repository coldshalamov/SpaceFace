// Stock Hornet. Call once before each step, from the first
// active tick. The caller can still press a power or let go on that tick.
export function waspSweep({ state, pilot, aimAt, send, hold, up, tap }, rock = { x: -60, z: 85 }) {
  const start = state.tick, origin = { ...pilot.pos };
  const held = new Set();
  let firing = false;
  function key(name, down) {
    if (held.has(name) === down) return;
    if (down) { hold(name); held.add(name); }
    else { up(name); held.delete(name); }
  }
  return function sweep({ target, chase, center, letGo = false, fire } = {}) {
    const t = state.tick - start;
    if (target === undefined || fire === undefined) {
      let nearest, distance = Infinity, bruiser = false;
      for (const e of state.entityList) {
        if (!e?.alive || e.type !== 'ship' || e.data?.runCohort !== 'survival') continue;
        if (e.data.lootTableId === 'bruiser_brawler') bruiser = true;
        const d = Math.hypot(e.pos.x - pilot.pos.x, e.pos.z - pilot.pos.z);
        if (d < distance) { nearest = e; distance = d; }
      }
      target ??= nearest;
      fire ??= !bruiser;
    }
    const aim = aimAt(target?.pos ?? { x: pilot.pos.x - 300, z: pilot.pos.z });
    if (!t) tap('KeyF', { x: origin.x + rock.x, z: origin.z + rock.z });
    if (t === 360) hold('KeyA');
    if (letGo) tap('KeyF', aim);
    // Circle near the press and lift off the throttle when inertia alone
    // would carry the pilot out of the ring of loose Wasp wrecks.
    if (t >= 360 && t % 6 === 0) {
      const x = pilot.pos.x - (center?.x ?? (chase ? chase.pos.x + 100 : origin.x));
      const z = pilot.pos.z - (center?.z ?? (chase ? chase.pos.z + 40 : origin.z));
      const { x: vx, z: vz } = pilot.vel;
      const x1 = x + 0.4 * vx, z1 = z + 0.4 * vz;
      const radius = Math.hypot(x1, z1);
      const brake = radius > 90 && x * vx + z * vz > 0 && Math.round(Math.hypot(vx, vz)) > 35;
      key('KeyX', brake);
      key('KeyW', !brake && (radius < 55 || x1 * Math.cos(pilot.rot) + z1 * Math.sin(pilot.rot) < 8));
    }
    if (firing !== fire) {
      send({ type: fire ? 'mousedown' : 'mouseup', button: 0, cursorWorld: aim });
      firing = fire;
    }
  };
}
