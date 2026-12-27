// The one test world for the joined core: the real passes in the agreed order, loaded from the wasm next to this
// folder through the game's own loader. BATTLE_WASM points it at another build (planted bugs, before/after).
import { load as loadFile, crowd, testKinds, rng, digest, pct, step as fullStep, STEP, L } from './host.mjs';
export { L, crowd, testKinds, rng, digest, pct, STEP };
export const WASM = process.env.BATTLE_WASM || new URL('../../src/core/battle/battle.wasm', import.meta.url);
export const DT = 1 / 60;
export const open = (file = WASM) => loadFile(file);

/** The pilot, the hunt point and the grid window, the way JavaScript writes them each step. */
export function player(w, x, z, vx = 0, vz = 0) {
  w.out.O_X[0] = w.f[L.F_AIMX] = x; w.out.O_Z[0] = w.f[L.F_AIMZ] = z;
  w.out.O_VX[0] = w.f[L.F_AIMVX] = vx; w.out.O_VZ[0] = w.f[L.F_AIMVZ] = vz;
  w.f[L.F_GX] = (Math.floor(x / L.CELL) - w.caps.cols / 2) * L.CELL;
  w.f[L.F_GZ] = (Math.floor(z / L.CELL) - w.caps.cols / 2) * L.CELL;
}
export const walls = (w, half) => { w.f[L.F_MINX] = w.f[L.F_MINZ] = half ? -half : 0; w.f[L.F_MAXX] = w.f[L.F_MAXZ] = half || 0; };
/** An empty room: the pilot parked at `at`, no rocks, no walls, the usual settings, nothing in the event list. */
export function room(w, { at = [-3000, -3000], wall = 0, seed = 3 } = {}) {
  crowd(w, 0, { rocks: 0, seed }); w.q.fill(0); player(w, at[0], at[1]); walls(w, wall); w.drain(() => {});
  return w;
}
export const kindRow = (w, kind, o) => { for (const [n, v] of Object.entries(o)) w.k[kind * L.K_W + L[`K_${n}`]] = v; };
export const kv = (w, kind, name) => w.k[kind * L.K_W + L[`K_${name}`]];
export const spawn = (w, x, z, vx = 0, vz = 0, kind = 1, cls = L.ENEMY) => w.call.spawn(kind, cls, x, z, vx, vz, 1, 0);
/** One attacker with no first wait. */
export function enemy(w, kind, x, z, hx = 1, hz = 0) {
  const i = w.call.spawn(kind, L.ENEMY, x, z, 0, 0, hx, hz);
  w.body.COOL[i] = 0;
  return i;
}
export const alive = (w) => { const a = []; for (let i = 0; i < w.h[L.H_BHIGH]; i++) if (w.mark.CLASS[i]) a.push(i); return a; };
export const enemies = (w) => { const a = []; for (let i = 0; i < w.h[L.H_BHIGH]; i++) if (w.mark.CLASS[i] === L.ENEMY) a.push(i); return a; };
export function nan(w) {
  for (const i of alive(w)) for (const c of Object.values(w.body)) if (!Number.isFinite(c[i])) return true;
  return false;
}
/** The whole step with every real pass. Returns the events as rows of 12. */
export function step(w, visit) {
  const events = [];
  fullStep(w, undefined, (...row) => { events.push(row); visit?.(...row); });
  return events;
}
/** Put a straight or lobbed round in the table by hand. */
export function shoot(w, o) {
  const at = w.h[L.H_QN]++;
  for (let c = 0; c < L.Q_COLS; c++) w.q[c * w.caps.shots + at] = 0;
  for (const [n, v] of Object.entries(o)) w.shot[`Q_${n}`][at] = v;
  return at;
}
/** A check that reports every line and fails the node:test case with all the ones that missed. */
export function checker() {
  const bad = [];
  const check = (name, ok, note = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${note === '' ? '' : `: ${note}`}`); if (!ok) bad.push(`${name}: ${note}`); };
  check.bad = bad;
  return check;
}
