// What holds the prison together, and what happens when it doesn't.
// Metres, tonnes, seconds, kilojoules. x and z lie in the flight plane, y is height. Resting things cost nothing:
// they are looked up by place when something moves there.
const CELL = 8, FALL = 9, MOST = 160, FLOOR = -84;

/** What each thing is made of. take: how much it stands before it goes. each: [name, mass, x, y, z, how far it flies].
 *  loose: pieces that can stay in your plane and be roped. */
export const MAKE = {
  front: { take: 260, each: [['frame', 7, 0, 3, 0.4, 0.5], ['glass', 0.6, 0, 2.7, 0.5, 1.6], ['door', 1.4, 4.6, 2.4, 0.5, 1.2],
    ['grating', 3.2, 0, -0.3, 2.6, 0.8], ['rail', 0.5, 0, 0.8, 4.2, 1.5], ['pipe', 0.8, 0, 5.5, 1.9, 1.1], ['rock', 4.2, -4.4, 4, -0.5, 0.35], ['rock', 3.3, 3.6, 5.6, -0.5, 0.35]], loose: ['door', 'rock'] },
  glass: { take: 5, each: [['glass', 0.6, 0, 0, 0, 1.4]] },
  bay: { take: 190, each: [['rail', 4.4, 0, 0.4, 0, 0.5], ['trolley', 1.6, 0, 0, 0, 0.8], ['jaw', 0.9, -1.2, -1.6, 0, 1.3], ['jaw', 0.9, 1.2, -1.6, 0, 1.3], ['cage', 0.7, 4, -0.4, 0, 1]], loose: ['trolley', 'jaw'] },
  girder: { take: 1500, each: [['length', 20, -20, 0, 0, 0.2], ['length', 20, 0, 0, 0, 0.3], ['length', 20, 20, 0, 0, 0.2], ['cabin', 4, 3, 0.6, 2, 0.6]], loose: ['cabin'] },
  drawer: { take: 210, each: [['box', 7, 0, 0, 0, 0.5], ['door', 1.5, -1.2, 0, 0, 1.3], ['tray', 1.3, -0.4, -1.6, 0, 0.9]], loose: ['door', 'tray'] },
  plate: { take: 5200, each: [['plate', 70, 0, 3, 0, 0.15], ['plate', 56, 0, -4, 0, 0.2], ['knee', 4, 4, 0, 2, 0.8]], loose: ['knee'] },
};

for (const m of Object.values(MAKE)) m.mass = m.each.reduce((a, e) => a + e[1], 0);

export function createBreakage(random, loose = () => {}) {
  const things = [], grid = new Map(), pieces = [], events = [], giving = [];
  let time = 0, turn = 0, tick = 0;
  const near = [];
  function cells(x, y, z, rx, ry, rz, visit) {
    for (let i = Math.floor((x - rx) / CELL); i <= Math.floor((x + rx) / CELL); i++)
      for (let j = Math.floor((z - rz) / CELL); j <= Math.floor((z + rz) / CELL); j++)
        for (let k = Math.floor((y - ry) / CELL); k <= Math.floor((y + ry) / CELL); k++) visit((i * 4096 + j) * 256 + k);
  }
  const look = k => { const list = grid.get(k); if (list) for (const t of list) if (t.at === null && t.seen !== turn) { t.seen = turn; near.push(t); } };
  function around(x, y, z, r) {
    near.length = 0;
    turn++;
    cells(x, y, z, r, r, r, look);
    return near;
  }
  /** turn is a quarter turn count about y. half is [x, y, z] before turning; y is its middle. */
  function add({ make, x, y, z, half, quarter = 0, held = 0, ...rest }) {
    const odd = quarter & 1, t = { id: things.length, make, x, y, z, hx: half[odd ? 2 : 0], hy: half[1], hz: half[odd ? 0 : 2],
      quarter, left: MAKE[make].take, at: null, held, holds: [], seen: 0, ...rest };
    things.push(t);
    cells(x, y, z, t.hx, t.hy, t.hz, k => { if (!grid.has(k)) grid.set(k, []); grid.get(k).push(t); });
    return t;
  }
  /** b comes down when the last thing that holds it is gone. */
  function holds(a, b) { a.holds.push(b); b.held++; }

  function burst(t, from, v) {
    if (t.at !== null) return;
    t.at = time;
    const spec = MAKE[t.make], c = [1, 0, -1, 0][t.quarter & 3], s = [0, 1, 0, -1][t.quarter & 3];
    events.push({ kind: 'break', make: t.make, id: t.id, x: from.x, y: from.y, z: from.z, hard: Math.hypot(v.x, v.y, v.z) });
    for (const [name, mass, px, py, pz, fly] of spec.each) {
      const x = t.x + px * c + pz * s, z = t.z - px * s + pz * c, y = t.y + py;
      let dx = x - from.x, dy = y - from.y, dz = z - from.z;
      const d = Math.hypot(dx, dy, dz) || 1, near = 1 / (1 + d * 0.12), kick = fly * near * Math.min(30, 2 + Math.hypot(v.x, v.z) * 0.22);
      const p = { name, make: t.make, of: t.id, mass, x, y, z, turn: t.quarter * Math.PI / 2, age: 0, hit: 0, rest: false,
        vx: v.x * 0.45 * near * fly + dx / d * kick, vy: v.y * 0.4 + dy / d * kick * 0.6 + random() * 2, vz: v.z * 0.45 * near * fly + dz / d * kick,
        ax: 0, ay: 0, az: 0, sx: (random() - 0.5) * 4 * fly, sy: (random() - 0.5) * 3 * fly, sz: (random() - 0.5) * 4 * fly };
      // A door or a claw that is thrown about level stays up with you, and is yours.
      if (spec.loose?.includes(name) && Math.abs(y) < 3.2) { loose(p); continue; }
      if (pieces.length >= MOST) pieces.shift();
      pieces.push(p);
    }
    for (const b of t.holds) if (--b.held === 0 && b.at === null) giving.push({ b, at: time + 0.18 + random() * 0.5 });
  }
  function hurt(t, energy, from, v) {
    t.left -= energy;
    if (t.left <= 0) burst(t, from, v);
    else if (energy > MAKE[t.make].take * 0.08) events.push({ kind: 'dent', make: t.make, id: t.id, x: from.x, y: from.y, z: from.z, left: t.left / MAKE[t.make].take });
    return t.at !== null;
  }

  return {
    things, pieces, events, add, holds, hurt,
    /** A body against whatever stands in its way. It pays for what it breaks with its own speed. */
    strike(b) {
      const v = Math.hypot(b.vel.x, b.vel.z);
      if (v < 1) return 0;
      let broke = 0;
      for (const t of around(b.pos.x, 0, b.pos.z, b.radius)) {
        if (Math.abs(t.y) > t.hy + b.radius * 0.8) continue;
        const qx = Math.max(t.x - t.hx, Math.min(t.x + t.hx, b.pos.x)), qz = Math.max(t.z - t.hz, Math.min(t.z + t.hz, b.pos.z));
        let nx = b.pos.x - qx, nz = b.pos.z - qz;
        const d = Math.hypot(nx, nz);
        if (d >= b.radius) continue;
        if (d > 0) { nx /= d; nz /= d; } else { const s = Math.hypot(b.vel.x, b.vel.z); nx = -b.vel.x / s; nz = -b.vel.z / s; }
        const into = -(b.vel.x * nx + b.vel.z * nz);
        if (into <= 0) continue;
        const energy = 0.5 * b.mass * into * into, need = Math.max(0, t.left);
        if (hurt(t, energy, { x: qx, y: 0, z: qz }, { x: b.vel.x, y: 0, z: b.vel.z })) {
          const after = Math.sqrt(Math.max(0, into * into - 2 * need / b.mass));
          b.vel.x += (into - after) * nx;
          b.vel.z += (into - after) * nz;
          broke++;
        } else {
          b.vel.x += into * 1.15 * nx;
          b.vel.z += into * 1.15 * nz;
          b.pos.x += (b.radius - d) * nx;
          b.pos.z += (b.radius - d) * nz;
        }
      }
      return broke;
    },
    step(dt) {
      time += dt;
      tick++;
      for (let i = giving.length - 1; i >= 0; i--) {
        if (giving[i].at > time) continue;
        const { b } = giving[i];
        giving.splice(i, 1);
        burst(b, { x: b.x, y: b.y + b.hy, z: b.z }, { x: 0, y: -3, z: 0 });
      }
      for (let i = pieces.length - 1; i >= 0; i--) {
        const p = pieces[i];
        p.age += dt;
        p.vy -= FALL * dt;
        p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
        p.ax += p.sx * dt; p.ay += p.sy * dt; p.az += p.sz * dt;
        if (p.y < FLOOR || p.age > 20) { pieces.splice(i, 1); continue; }
        // One look every fourth tick each: what is it falling onto?
        if ((i + tick) % 4 || p.mass < 1 || p.age < 0.25) continue;
        for (const t of around(p.x, p.y, p.z, 1.2)) {
          if (t.id === p.of || Math.abs(p.y - t.y) > t.hy + 1 || p.x < t.x - t.hx - 1 || p.x > t.x + t.hx + 1 || p.z < t.z - t.hz - 1 || p.z > t.z + t.hz + 1) continue;
          const v = { x: p.vx, y: p.vy, z: p.vz };
          hurt(t, 0.5 * p.mass * (v.x * v.x + v.y * v.y + v.z * v.z), p, v);
          p.hit++;
          p.of = t.id;
          p.vx *= 0.55; p.vz *= 0.55; p.vy = Math.abs(p.vy) * 0.22;
          p.sx *= -0.7; p.sz = -p.sz + (random() - 0.5) * 3;
          break;
        }
      }
    },
  };
}
