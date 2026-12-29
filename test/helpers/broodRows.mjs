// The Brood's rows read the way the room tests speak of bodies: by slot, with hull, place, speed and family.
import { battle } from '../../src/systems/battle.js';
import * as L from '../../src/core/battle/battleLayout.js';
import { BROOD_FAMILIES } from '../../src/data/broodKinds.js';

/** Stands where the engine handle stood: `census()` over the live table. */
export function broodRows(runtime) {
  const helpers = () => runtime.getHelpers();
  const table = () => helpers().lightTable();
  const world = () => table().world;
  const first = () => battle.kinds().broodFirst;
  const is = (i) => !!table() && world().mark.CLASS[i] === L.ENEMY && world().mark.KIND[i] >= first()
    && !(world().mark.FLAGS[i] & L.FLAG_DEAD);
  const column = (get, set) => new Proxy([], {
    get(_, key) {
      if (key === 'length') return table() ? world().h[L.H_BHIGH] : 0;
      if (typeof key === 'string' && /^\d+$/.test(key)) return get(Number(key));
      const list = Array.from({ length: table() ? world().h[L.H_BHIGH] : 0 }, (_, i) => get(i));
      return typeof list[key] === 'function' ? list[key].bind(list) : list[key];
    },
    has: (_, key) => Number(key) < (table() ? world().h[L.H_BHIGH] : 0),
    set(_, key, value) { set?.(Number(key), value); return true; },
  });
  // A moved body is filed again at once, so a blast in the same step finds it.
  const num = (name, shift = () => 0) => column((i) => world().body[name][i] + shift(),
    (i, v) => { world().body[name][i] = v - shift(); if (name === 'X' || name === 'Z') world().call.grid(); });
  const body = {
    alive: column((i) => (is(i) ? 1 : 0), (i, v) => { if (!v && is(i)) table().free(i); }),
    hp: num('HULL'),
    px: num('X', () => table().origin.x),
    pz: num('Z', () => table().origin.z),
    vx: num('VX'),
    vz: num('VZ'),
    phase: column((i) => world().mark.PHASE[i], (i, v) => { world().mark.PHASE[i] = v; }),
    // The wait before the next attack.
    timer: num('COOL'),
    family: column((i) => world().mark.KIND[i] - first(), (i, v) => {
      const row = battle.kinds().rows[first() + v];
      world().mark.KIND[i] = first() + v;
      world().mark.WARD[i] = row.WARD;
      world().body.RAD[i] = row.RADIUS;
    }),
    affix: column(() => 0),
    shielded: column((i) => (world().mark.FLAGS[i] & L.FLAG_SHIELDED ? 1 : 0),
      (i, v) => { if (!v) world().mark.FLAGS[i] &= ~L.FLAG_SHIELDED; }),
    liveFamilyId: BROOD_FAMILIES.map((def) => def.id),
  };
  /** The lobbed shots in the air, one entry a shot row: alive, flown seconds and landing place. */
  const shots = (get) => Array.from({ length: table() ? world().h[L.H_QN] : 0 }, (_, s) => get(s, world().shot));
  const lobLanes = {
    get alive() { return shots((s, q) => (q.Q_STYLE[s] === 2 && q.Q_LIFE[s] > 0 ? 1 : 0)); },
    get t() { return shots((s, q) => q.Q_SPAN[s] - q.Q_LIFE[s]); },
    get tx() { return shots((s, q) => q.Q_TX[s] + table().origin.x); },
    get tz() { return shots((s, q) => q.Q_TZ[s] + table().origin.z); },
  };
  return { census: () => ({ alive: helpers().broodRows.count(), body, lobLanes }) };
}

/** A stand-in for the table's Brood door, for rooms built without a battle system. */
export function fakeBroodRows() {
  const bodies = [];
  const living = () => bodies.filter((b) => !b.gone);
  return {
    bodies: living,
    spawn: (kindId, x, z) => { const b = { id: kindId, x, z, serial: bodies.length + 1, gone: false }; bodies.push(b); return b; },
    phase: (b) => (b && !b.gone ? 0 : -1),
    pos: (b) => (b && !b.gone ? { x: b.x, z: b.z } : null),
    holdFire: () => {}, aim: () => {}, steady: () => {}, chain: () => {}, kill: (b) => { if (b) b.gone = true; }, anger: () => {}, cull: () => {}, disc: () => {},
    shove: () => 0,
    live: () => living().map((b) => ({ alive: true, pos: { x: b.x, z: b.z }, radius: 3.4, vel: { x: 0, z: 0 } })),
    clear: () => { for (const b of bodies) b.gone = true; },
    count: () => living().length,
  };
}
