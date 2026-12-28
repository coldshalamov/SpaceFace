// The new rows in a bare room: one pilot of the same size and mass, parked at 0,0.
import { open, room, L, DT, step as passes, enemies } from './sim.mjs';
import { buildBroodKinds, BROOD_FAMILIES, BROOD_SETTINGS, BROOD_BITS } from '../../src/data/broodKinds.js';

export { L, DT, BROOD_BITS };
export const FAMILIES = BROOD_FAMILIES;
export const family = (id) => FAMILIES.find((f) => f.id === id);
export const FIRST = 16;
export const kinds = buildBroodKinds({ first: FIRST });
let shared = null;

/** Kind rows and mood settings, as the game's table will write them. */
export function load(w) {
  kinds.rows.forEach((row, i) => {
    for (const [name, v] of Object.entries(row)) w.k[(FIRST + i) * L.K_W + L[`K_${name}`]] = name === 'PATTERN' ? L[`P_${v}`] : v;
  });
  for (const [name, v] of Object.entries(BROOD_SETTINGS)) w.f[L[`F_${name}`]] = v;
}

export const kindOf = (id) => kinds.indexOf(id);
export const rowOf = (id) => kinds.rows[kindOf(id) - FIRST];

/**
 * @param {string|null} id family id (null: an empty room)
 * @param {object} [opt] at: [[x, z], ...] | rocks: [[x, z, r, vx, vz]] | pilot mass and radius
 */
export function newRoom(id, { at = [[200, 0]], rocks = [], seed = 4242, pilotMass = 400, pilotRadius = 6, world } = {}) {
  const w = world || (shared ||= open());
  room(w, { at: [0, 0], seed });
  load(w);
  w.out.O_R[0] = pilotRadius; w.out.O_INVM[0] = 1 / pilotMass; w.f[L.F_AIMR] = pilotRadius;
  let n = 1;
  for (const [x, z, r, vx = 0, vz = 0] of rocks) {
    w.out.O_X[n] = x; w.out.O_Z[n] = z; w.out.O_R[n] = r; w.out.O_VX[n] = vx; w.out.O_VZ[n] = vz;
    w.out.O_INVM[n] = 0; w.out.O_KIND[n] = 4; w.out.O_BEAM[n] = 1; w.out.O_PLOUGH[n] = vx || vz ? 26 : 0; w.out.O_PLOUGHHULL[n] = 20; n++;
  }
  w.h[L.H_ON] = n;
  const pilot = { x: 0, z: 0, vx: 0, vz: 0 };
  const events = [];
  const born = new Map();   // slot -> the serial spawned here, so a slot born again does not read as alive
  const spawn = (id2, x, z, vx = 0, vz = 0) => {
    const slot = w.call.spawn(kindOf(id2), id2.startsWith('remain:') ? L.PIECE : L.ENEMY, x, z, vx, vz, -1, 0);
    born.set(slot, w.mark.SERIAL[slot]);
    return slot;
  };
  const slots = id ? at.map(([x, z]) => spawn(id, x, z)) : [];
  w.drain(() => {});
  const r = {
    w, slots, events, pilot, spawn, time: 0,
    step(seconds = DT) {
      for (let s = Math.max(1, Math.round(seconds / DT)); s > 0; s--) {
        r.time += DT;
        w.out.O_X[0] = w.f[L.F_AIMX] = pilot.x; w.out.O_Z[0] = w.f[L.F_AIMZ] = pilot.z;
        w.out.O_VX[0] = w.f[L.F_AIMVX] = pilot.vx; w.out.O_VZ[0] = w.f[L.F_AIMVZ] = pilot.vz;
        passes(w, (type, slot, gen, x, z, a, b, c, kind, dx, dz, team) => events.push({ t: r.time, type, slot, x, z, a, b, c, kind, dx, dz, team }));
      }
    },
    until(test, limit = 30) {
      for (let s = 0; s < limit / DT; s++) { r.step(); if (test()) return (s + 1) * DT; }
      return Infinity;
    },
    alive: (i = slots[0]) => w.mark.CLASS[i] !== 0 && (!born.has(i) || w.mark.SERIAL[i] === born.get(i)) && !(w.mark.FLAGS[i] & L.FLAG_DEAD),
    dist: (i = slots[0]) => Math.hypot(w.body.X[i] - pilot.x, w.body.Z[i] - pilot.z),
    speed: (i = slots[0]) => Math.hypot(w.body.VX[i], w.body.VZ[i]),
    phase: (i = slots[0]) => w.mark.PHASE[i],
    said: (type) => events.filter((e) => e.type === type),
    enemies: () => enemies(w),
    /** What JavaScript would take off the pilot's hull: strikes on him, and blasts that reach him. */
    hurts: () => events.filter((e) => (e.type === L.E_STRIKE && e.a === 0 && e.b > 0)
      || (e.type === L.E_BLAST && e.b > 0 && Math.hypot(e.x - pilot.x, e.z - pilot.z) <= e.a + pilotRadius))
      .map((e) => ({ t: e.t, damage: e.b })),
    /** Speed the step's shoves would give the pilot, summed over the events seen. */
    shoved: () => r.said(L.E_SHOVE).reduce((s, e) => s + Math.hypot(e.b, e.c), 0) / pilotMass,
    /** A lethal wound of one cause, as a gun, a blast or a crash would deal it. */
    kill(cause, i = slots[0], amount = w.body.HULL[i] + w.body.SHIELD[i]) {
      w.call.hit(i, w.mark.GEN[i], amount, cause, 1);
    },
  };
  return r;
}
