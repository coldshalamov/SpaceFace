// The battle table as the game speaks to it: world positions in f64, kinds by row, one handle per body.
// Only this file knows the origin and the step order, so the game never sees either.
import { laneBattle } from './battleCore.js';
import * as L from './battleLayout.js';

/** Shared blocks every export takes: a pointer and a length for each of the twelve. */
const SHARED_ARGS = 24;
const REQUIRED = Object.freeze({ reset: 1, shift: 2, begin: 0, spawn: 8, grid: 0, regrid: 0, disc: 3, picks: 8, nearest: 3, line: 5, linehit: 9, first: 8, think: 0, attack: 0,
  zones: 0, collide: 0, free: 1, anger: 4, move: 0, shots: 0, panel_shots: 6, status: 0, reap: 0, hit: 5, push: 5,
  hold: 1, release: 8, saucer: 8, whip: 10, strike: 28 });
/** Seconds a shove stays the pilot's: the same claim hurt() gives a wound (layout.blood). */
export const CREDIT_S = 5;

/** Takes the lane's one battle world: physics boot loads its wasm (initializePhysicsModules). */
export function createLightTable({ kinds, seed = 1 } = {}) {
  const world = laneBattle();
  if (!world) throw new Error('battle: the battle core was not loaded before the first light enemy');
  // Every pass and door is required, with exactly its numbers: a core that cannot do its job must stop the boot,
  // never run as a quieter game.
  for (const [name, own] of Object.entries(REQUIRED)) {
    const fn = world.exports[`bt_${name}`];
    if (!fn) throw new Error(`battle: the wasm has no bt_${name}`);
    if (fn.length !== SHARED_ARGS + own) throw new Error(`battle: bt_${name} takes ${fn.length - SHARED_ARGS} numbers, expected ${own}`);
  }
  // The contract's order.
  const passes = ['grid', 'think', 'attack', 'zones', 'collide', 'move', 'shots', 'status', 'reap', 'regrid'];
  const n = world.caps.bodies;
  const { body, mark, h, f } = world;
  const origin = { x: 0, z: 0, set: false };

  function loadKinds() {
    kinds.rows.forEach((row, at) => {
      if (!row) return;
      for (const [name, value] of Object.entries(row)) {
        world.k[at * L.K_W + L[`K_${name}`]] = name === 'PATTERN' ? L[`P_${value}`] : value;
      }
    });
  }

  function reset(nextSeed) {
    world.call.reset(nextSeed >>> 0 || 1);
    world.k.fill(0);
    loadKinds();
    h[L.H_EN] = 0;
    origin.x = origin.z = 0;
    origin.set = false;
  }
  reset(seed);

  const live = (slot, gen) => slot >= 0 && slot < h[L.H_BHIGH] && mark.CLASS[slot] !== 0 && mark.CLASS[slot] !== L.HELD
    && mark.GEN[slot] === gen && (mark.FLAGS[slot] & L.FLAG_DEAD) === 0;

  return {
    world,
    passes,
    origin,
    reset,
    live,
    /** Take a row away with no story told. */
    free: (slot) => world.call.free(slot),
    /** The Brood in reach of a point rushes the pilot for a while. */
    anger: (x, z, reach, seconds) => world.call.anger(x - origin.x, z - origin.z, reach, seconds),
    // The pass compares world positions in f64, including right on a wall or rope's edge.
    saucer: (x, z, speed, share, wall, beyond) =>
      world.call.saucer(origin.x, origin.z, x, z, speed, share, wall, beyond),
    whip: (x, z, sx, sz, half, dvx, dvz, kill) =>
      world.call.whip(origin.x, origin.z, x, z, sx, sz, half, dvx, dvz, kill ? 1 : 0),
    /** Enemies in the table, dead-but-unburied included: a wave is not clear until they are told. */
    enemies: () => h[L.H_ENEMIES],
    /** Rows of any class: a mine outlives the enemy that dropped it. */
    rows: () => h[L.H_BLIVE],
    idle: () => h[L.H_BLIVE] === 0 && h[L.H_EN] === 0 && h[L.H_QN] === 0,
    /** Keep f32 positions small: follow the anchor once it is 4096 away. */
    follow(x, z) {
      if (!origin.set) { origin.x = x; origin.z = z; origin.set = true; return; }
      const dx = x - origin.x, dz = z - origin.z;
      if (dx * dx + dz * dz <= 4096 * 4096) return;
      world.call.shift(-dx, -dz);
      origin.x = x;
      origin.z = z;
    },
    spawn(kind, cls, x, z, vx = 0, vz = 0, hx = 1, hz = 0) {
      return world.call.spawn(kind, cls, x - origin.x, z - origin.z, vx, vz, hx, hz);
    },
    /** A full body takes the row over: no pass sees it until release. */
    hold: (slot) => world.call.hold(slot),
    release: (slot, { x, z, vx, vz, hx, hz, hull }) => world.call.release(slot, x - origin.x, z - origin.z, vx, vz, hx, hz, hull),
    /** Slots of live rows touching a disc, as of the last grid. */
    disc(x, z, r) {
      const count = world.call.disc(x - origin.x, z - origin.z, r);
      return Array.from(world.found.subarray(0, count));
    },
    /** A short ordered list for a grab or lock. Borrowed until the next query. */
    picks(x, z, radius, limit, grab, shipsOnly) {
      const cap = Math.min(n, Math.max(0, Math.trunc(limit)));
      const count = world.call.picks(origin.x, origin.z, x, z, radius, cap, grab ? 1 : 0, shipsOnly ? 1 : 0);
      return world.found.subarray(0, count);
    },
    /** The killed slots are in world.found until the next query, in application order. */
    strikeDisc(x, z, radius, dv, fling, edge, damage, tangent, fullRadius, cause, credited, tumble,
      coneOn, dirX, dirZ, cosHalf, sinHalf, maxHits, fireSec, fireHeat, statusTumble, mire, excludeSlot = -1, chip = 0, minShare = 0) {
      const counts = world.call.strike(origin.x, origin.z, x, z, radius, dv, fling, edge, damage,
        tangent, Math.hypot(1, tangent), fullRadius, cause, credited ? CREDIT_S : 0, tumble,
        coneOn, dirX, dirZ, cosHalf, sinHalf, maxHits, fireSec, fireHeat, statusTumble, mire, excludeSlot + 1, chip, minShare);
      return { hits: counts >>> 16, killed: counts & 0xffff };
    },
    nearest(x, z, r) { return world.call.nearest(x - origin.x, z - origin.z, r); },
    /** Live enemy and mine rows a circle of radius r touches moving along the line, as of the last grid, first
     *  touched first. Returns how many: the i-th is world.found[i], met at world.times[i] (0..1 of the line). */
    line: (x0, z0, x1, z1, r) => world.call.line(x0 - origin.x, z0 - origin.z, x1 - origin.x, z1 - origin.z, r),
    /** bt_line's bodies in (time, slot) order, the first maxTargets hit in the same call. */
    lineHit: (x0, z0, x1, z1, r, damage, cause, credited, maxTargets) => {
      const counts = world.call.linehit(x0 - origin.x, z0 - origin.z, x1 - origin.x, z1 - origin.z, r,
        damage, cause, credited ? 1 : 0, maxTargets);
      return { hits: counts >>> 16, killed: counts & 0xffff };
    },
    /** Earliest bullet contact (catch radii counted), slot or -1. Time is world.times[0].
     *  Skips are explicit slots or a piercing shot's slot → generation map. This spends found. */
    first(x0, z0, x1, z1, r, skips = null, y0 = 0, y1 = 0) {
      let count = 0;
      if (skips instanceof Map) {
        for (const [i, gen] of skips) if (mark.GEN[i] === gen) world.found[count++] = i;
      } else if (skips?.length) {
        world.found.set(skips, 0);
        count = skips.length;
      }
      return world.call.first(x0 - origin.x, z0 - origin.z, x1 - origin.x, z1 - origin.z, r, count, y0, y1) - 1;
    },
    x: (i) => body.X[i] + origin.x,
    z: (i) => body.Z[i] + origin.z,
    /** Returns the hull lost. Death is only marked; `dead` says so. */
    hit: (slot, amount, cause, credited) => world.call.hit(slot, mark.GEN[slot], amount, cause, credited ? 1 : 0),
    dead: (slot) => (mark.FLAGS[slot] & L.FLAG_DEAD) !== 0,
    /** The game's own law ending a row (a thrown line, a wall of the disc), not a weapon: a shield ignores it in silence. */
    crush(slot, amount, cause, credited) {
      if (!(mark.FLAGS[slot] & L.FLAG_SHIELDED)) this.hit(slot, amount, cause, credited);
    },
    /** A hit that sets fire. The status pass starts the fire's own clock; ice, shields and wards refuse it. */
    burn(slot, seconds, heat, credited = false) {
      const flags = mark.FLAGS[slot];
      if (!(seconds > 0) || (flags & (L.FLAG_DEAD | L.FLAG_SHIELDED)) || (mark.WARD[slot] & (1 << L.C_FIRE))
        || body.COLD[slot] > 0 || !(world.k[mark.KIND[slot] * L.K_W + L.K_BURNS] > 0)) return false;
      body.BURN[slot] = Math.max(body.BURN[slot], seconds);
      body.HEAT[slot] = Math.max(body.HEAT[slot], heat);
      if (credited) body.CREDIT[slot] = Math.max(body.CREDIT[slot], CREDIT_S);
      return true;
    },
    /** Out of control: no steering, no attacks, and it hurts what it runs into. */
    tumble(slot, seconds, turnsPerSecond = (body.SEED[slot] - 0.5) * 4) {
      body.TUMBLE[slot] = Math.max(body.TUMBLE[slot], seconds);
      body.SPIN[slot] = turnsPerSecond;
    },
    /** A slow, 0..1, that bt_move wears off. */
    mire(slot, share) { if (share > 0) body.MIRE[slot] = Math.max(body.MIRE[slot], Math.min(1, share)); },
    /** True while the pilot owns what happens to this row. */
    claimed: (slot) => body.CREDIT[slot] > 0,
    push: (slot, dvx, dvz, fling = 0, credited = false) => world.call.push(slot, dvx, dvz, fling, credited ? CREDIT_S : 0),
    /** One step's passes, in the contract's order. The caller has written f, o, z and any spawns. */
    run(afterZones = null, panelShots = null) {
      for (const name of passes) {
        if (panelShots && name === 'shots') panelShots(this);
        else world.call[name]();
        if (afterZones && name === 'zones') afterZones();
      }
    },
    begin() { world.call.begin(); },
    F: f,
    N: n,
  };
}
