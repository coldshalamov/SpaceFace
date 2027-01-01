// What holds the prison together, and what happens when it doesn't.
// Metres, tonnes, seconds, kilojoules. x and z lie in the flight plane, y is height. Resting things cost nothing:
// they are looked up by place when something moves there.
const CELL = 8, FALL = 9, MOST = 160, FLOOR = -84;

/** What each thing is made of. take: how much it stands before it goes. each: [name, mass, x, y, z, how far it flies].
 *  loose: pieces that can stay in your plane and be roped. */
export const MAKE = {
  basalt: { take: 2850, each: Array.from({length: 12}, (_,i) =>
    ['rock', 9+i%4, 3.6*Math.cos(i*2.4), .63*(i%3-1), 3.6*Math.sin(i*2.4), 1.7]) },
  oreHold: { take: 6200, each: Array.from({length: 48}, (_,i) =>
    ['ore', 6, 3*Math.sin(i*3), 4*Math.cos(i*2), (i%12-5.5)*2, 1]) },
  front: { take: 260, each: [['frame', 7, 0, 3, 0.4, 0.5], ['glass', 0.6, 0, 2.7, 0.5, 1.6], ['door', 1.4, 4.6, 2.4, 0.5, 1.2],
    ['grating', 3.2, 0, -0.3, 2.6, 0.8], ['rail', 0.5, 0, 0.8, 4.2, 1.5], ['pipe', 0.8, 0, 5.5, 1.9, 1.1], ['rock', 4.2, -4.4, 4, -0.5, 0.35], ['rock', 3.3, 3.6, 5.6, -0.5, 0.35]], loose: ['door', 'rock'] },
  truss: { take: 2000, each: [-1, 0, 1].map(side => ['length', 25, side * 21, 0, 0, .82]) },
  landing: { take: 180, each: [['grating', 3.2, 0, 0, 0, .8], ['rail', .5, 0, 1, 2, 1.4], ['pipe', .8, 0, -1, 0, 1]] },
  runner: { take: 470, each: [['rail', 4, 0, 0, -3, .6], ['rail', 4, 0, 0, 3, .6], ['grating', 2, 0, -.8, 0, .8]] },
  leg: { take: 1800, each: [-1, 0, 1].map(i => ['post', 22, 0, i * 16, 0, .55]) },
  grate: { take: 240, each: [['grating', 3.2, 0, 0, 0, .75]] },
  strap: { take: 80, each: [['strap', 0.8, 0, 17, 0, 1]] },
  mouth: { take: 900, each: [['lintel', 9, 0, 5, 0, 1], ['post', 4, -9, 0, 0, 1], ['post', 4, 9, 0, 0, 1], ['lamp', .6, -8, 4, 1, 2], ['lamp', .6, 8, 4, 1, 2]] },
  lid: { take: 40000, each: [], mass: 4000 },
  tooth: { take: 360, each: [['tooth', 8, 0, 0, 0, 1]] },
  glass: { take: 5, each: [['glass', 0.6, 0, 0, 0, 1.4]] },
  bay: { take: 190, each: [['rail', 4.4, 0, 0.4, 0, 0.5], ['trolley', 1.6, 0, 0, 0, 0.8], ['jaw', 0.9, -1.2, -1.6, 0, 1.3], ['jaw', 0.9, 1.2, -1.6, 0, 1.3], ['cage', 0.7, 4, -0.4, 0, 1], ['hose', .3, 0, -1, 0, 1.3]], loose: ['trolley', 'jaw'] },
  girder: { take: 1500, each: [['length', 20, -20, 0, 0, 0.2], ['length', 20, 0, 0, 0, 0.3], ['length', 20, 20, 0, 0, 0.2], ['cabin', 4, 3, 0.6, 2, 0.6], ['ladder', 1, -1.9, 1.25, 1.3, .9]], loose: ['cabin'] },
  drawer: { take: 210, each: [['box', 7, 0, 0, 0, 0.5], ['door', 1.5, -1.2, 0, 0, 1.3], ['tray', 1.3, -0.4, -1.6, 0, 0.9]], loose: ['door', 'tray'] },
  plate: { take: 5200, each: [['plate', 70, 0, 3, 0, 0.15], ['plate', 56, 0, -4, 0, 0.2], ['knee', 4, 4, 0, 2, 0.8]], loose: ['knee'] },
};

for (const m of Object.values(MAKE)) m.mass ??= m.each.reduce((a, e) => a + e[1], 0);

export function createBreakage(random, loose = () => {}) {
  const things = [], grid = new Map(), pieces = [], events = [], giving = [];
  let time = 0, turn = 0, tick = 0;
  const near = [], moving = [];
  function cells(x, y, z, rx, ry, rz, visit) {
    for (let i = Math.floor((x - rx) / CELL); i <= Math.floor((x + rx) / CELL); i++)
      for (let j = Math.floor((z - rz) / CELL); j <= Math.floor((z + rz) / CELL); j++)
        for (let k = Math.floor((y - ry) / CELL); k <= Math.floor((y + ry) / CELL); k++) visit((i * 4096 + j) * 256 + k);
  }
  const look = k => { const list = grid.get(k); if (list) for (const t of list) if (t.at === null && !t.failing && t.seen !== turn) { t.seen = turn; near.push(t); } };
  function around(x, y, z, r) {
    near.length = 0;
    turn++;
    cells(x, y, z, r, r, r, look);
    for (const t of moving) {
      if (t.at !== null || t.failing || t.seen === turn) continue;
      if (Math.abs(t.x - x) <= r + t.hx && Math.abs(t.y - y) <= r + t.hy && Math.abs(t.z - z) <= r + t.hz) near.push(t);
    }
    return near;
  }
  /** turn is a quarter turn count about y. half is [x, y, z] before turning; y is its middle. */
  function add({ make, x, y, z, half, quarter = 0, held = 0, ...rest }) {
    const odd = quarter & 1, t = { id: things.length, make, x, y, z, hx: half[odd ? 2 : 0], hy: half[1], hz: half[odd ? 0 : 2],
      quarter, left: MAKE[make].take, at: null, held, holds: [], seen: 0, ...rest };
    things.push(t);
    if (t.internal) return t;
    cells(x, y, z, t.hx, t.hy, t.hz, k => { if (!grid.has(k)) grid.set(k, []); grid.get(k).push(t); });
    return t;
  }
  /** b comes down when the last thing that holds it is gone. */
  function holds(a, b) { a.holds.push(b); b.held++; }

  function scatter(t, from, v, glassOnly = false) {
    const spec = MAKE[t.make], c = [1, 0, -1, 0][t.quarter & 3], s = [0, 1, 0, -1][t.quarter & 3];

    for (const [index, [name, mass, px, py, pz, fly]] of spec.each.entries()) {
      if (name === 'cage' && t.end) continue;
      if (t.occupant && (name === 'glass') !== glassOnly) continue;
      const arm = t.swing ? px - t.pivot : 0;
      const x = t.x + px * c * (t.size || 1) + pz * s + arm * (Math.cos(t.angle || 0) - 1);
      const z = t.z - px * s + pz * c, y = t.y + py + arm * Math.sin(t.angle || 0);
      let dx = x - from.x, dy = y - from.y, dz = z - from.z;
      const d = Math.hypot(dx, dy, dz) || 1, near = 1 / (1 + d * 0.12), kick = fly * near * Math.min(30, 2 + Math.hypot(v.x, v.z) * 0.22);
      const p = { name, index, source: t.id, make: t.make, of: t.id, mass, x, y, z, turn: t.quarter * Math.PI / 2, age: 0, hit: 0, rest: false,
        vx: v.x * 0.45 * near * fly + dx / d * kick, vy: v.y * 0.4 + dy / d * kick * 0.6 + random() * 2, vz: v.z * 0.45 * near * fly + dz / d * kick,
        ax: 0, ay: 0, az: 0, sx: (random() - 0.5) * 4 * fly, sy: (random() - 0.5) * 3 * fly, sz: (random() - 0.5) * 4 * fly };
      // A neighbouring hold can also open from falling cargo in step().
      if (name === 'ore') {
        p.weightless = true;
        p.vx = -Math.sign(t.x)*(6+16*(index*.618%1));
        p.vy = 4*Math.sin(index*11);
        p.vz = 13*Math.cos(index*7)-6;
        p.size = .16+3.45*(index*.37%1)**3;
      }
      if (name === 'tooth') {
        p.vz = -21;
        p.vx = (random() - .5) * 40;
      }
      if (t.size) {
        p.size = t.size;
        p.y = 5 + px * .18;
        p.vy = 6 + 10 * random();
        p.vz = 14 + 12 * random();
        p.vx = px * .76;
      } else if (t.delay && (t.make === 'bay' || t.make === 'mouth')) {
        p.vy += 9 + random() * 16;
        p.vz += 12 + random() * 19;
      }
      if (t.swing) {
        p.az = t.angle;
        p.vy -= Math.abs(arm) * .9;
      }
      // A door or a claw that is thrown about level stays up with you, and is yours.
      if (spec.loose?.includes(name) && (Math.abs(y) < 3.2 || t.swing && name === 'cabin') && loose(p) !== false) continue;
      if (pieces.length >= MOST) {
        // Keep the load on the bell and the nine locks through the rush of lighter scrap.
        const oldest = pieces.findIndex(q => !q.braced && q.name !== 'tooth');
        pieces.splice(Math.max(0, oldest), 1);
      }
      pieces.push(p);
    }
  }
  function burst(t, from, v) {
    if (t.at !== null) return;
    t.at = time;
    events.push({ kind: 'break', make: t.make, id: t.id, x: from.x, y: from.y, z: from.z, hard: Math.hypot(v.x, v.y, v.z) });
    scatter(t, from, v);
    for (const b of t.holds) if (--b.held === (b.spare ?? 0) && b.at === null) {
      giving.push({ b, at: time + 0.18 + random() * 0.5 });
    }
  }
  function hurt(t, energy, from, v) {
    if (t.at !== null || t.failing) return true;
    if (t.lock && (time < t.lock || energy < 1200)) return false;
    if (t.make === 'lid') {
      if (energy < 1200) return false;
      if (!t.lock && energy < t.left) {
        t.lock = time + .75;
        events.push({ kind: 'dent', make: t.make, id: t.id, x: from.x, y: from.y, z: from.z });
        return false;
      }
      energy = t.left;
    }
    t.left -= energy;
    if (t.left <= 0 && t.delay) {
      t.failing = time || Number.EPSILON;
      if (t.occupant) scatter(t, from, v, true);
      if (t.swing) {
        t.pivot = t.straps.find(s => !s.failing)?.x ?? 24;
        t.angle = 0;
      }
      giving.push({ b: t, at: time + t.delay, from: { x: from.x, y: from.y, z: from.z }, v });
      events.push({ kind: 'yield', make: t.make, id: t.id, x: from.x, y: from.y, z: from.z, energy });
      return true;
    }
    if (t.left <= 0) burst(t, from, v);
    else if (energy > MAKE[t.make].take * 0.08) events.push({ kind: 'dent', make: t.make, id: t.id, x: from.x, y: from.y, z: from.z, left: t.left / MAKE[t.make].take });
    return t.at !== null;
  }

  function recoil(b, impulse, dv, x, z) {
    if (impulse) return impulse(b, dv * x * b.mass, dv * z * b.mass);
    b.vel.x += dv * x;
    b.vel.z += dv * z;
  }

  return {
    things, pieces, events, add, holds, hurt,
    // A bank can still be struck while its anchor is swinging out of its socket.
    move(t, x, y, z) {
      if (!t.moving) { t.moving = true; moving.push(t); }
      t.x = x;
      t.y = y;
      t.z = z;
    },
    strain(b, delay, energy, v) {
      if (b.failing || b.at !== null || b.strained) return;
      b.strained = true;
      giving.push({ b, at: time + delay, energy, v });
    },
    /** A body against whatever stands in its way. It pays for what it breaks with its own speed. */
    strike(b, impulse, y = 0) {
      const v = Math.hypot(b.vel.x, b.vel.z);
      if (v < 1) return 0;
      let broke = 0;
      for (const t of around(b.pos.x, y, b.pos.z, b.radius)) {
        if (t.acceptsImpact && !t.acceptsImpact(b)) continue;
        if (Math.abs(t.y - y) > t.hy + b.radius * 0.8) continue;
        const qx = Math.max(t.x - t.hx, Math.min(t.x + t.hx, b.pos.x)), qz = Math.max(t.z - t.hz, Math.min(t.z + t.hz, b.pos.z));
        let nx = b.pos.x - qx, nz = b.pos.z - qz;
        const d = Math.hypot(nx, nz);
        if (d >= b.radius) continue;
        if (d > 0) { nx /= d; nz /= d; } else { const s = Math.hypot(b.vel.x, b.vel.z); nx = -b.vel.x / s; nz = -b.vel.z / s; }
        const into = -(b.vel.x * nx + b.vel.z * nz);
        if (into <= 0) continue;
        const raw = 0.5 * b.mass * into * into;
        const energy = t.make === 'lid' && !b.thrown ? Math.min(raw, 30000) : raw, need = Math.max(0, t.left);
        if (hurt(t, energy, { x: qx, y, z: qz }, { x: b.vel.x, y: 0, z: b.vel.z })) {
          const after = Math.sqrt(Math.max(0, into * into - 2 * need / b.mass));
          recoil(b, impulse, into - after, nx, nz);
          broke++;
        } else {
          recoil(b, impulse, into * 1.15, nx, nz);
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
        const { b, from, v, energy } = giving[i];
        if (b.swing && from) b.angle = Math.sign(b.pivot || 1) * (time - b.failing) ** 2 * .95;
        if (giving[i].at > time) continue;
        giving.splice(i, 1);
        if (energy) hurt(b, energy, b, v);
        else if (from) burst(b, from, v);
        else hurt(b, b.left, { x: b.x, y: b.y + b.hy, z: b.z }, { x: 0, y: -3, z: 0 });
      }
      for (let i = pieces.length - 1; i >= 0; i--) {
        const p = pieces[i];
        p.age += dt;
        if (p.braced) continue;
        if (!p.weightless) p.vy -= FALL * dt;
        p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
        p.ax += p.sx * dt; p.ay += p.sy * dt; p.az += p.sz * dt;
        if (p.y < FLOOR || p.age > 20) { pieces.splice(i, 1); continue; }
        // One look every fourth tick each: what is it falling onto?
        if ((i + tick) % 4 || p.mass < 1 || p.age < 0.25) continue;
        for (const t of around(p.x, p.y, p.z, 1.2)) {
          if (t.acceptsImpact && !t.acceptsImpact(p)) continue;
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
