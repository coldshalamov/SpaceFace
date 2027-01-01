// A slot stays at its last position until the last group has swum away.
// The game uses x,z. The bell looks down on x,-z.
import { FLIGHT_GROUPS, FLIGHT_SLOTS } from './bell.js';
import { oneFeelPhaseTable } from '../../data/swarmFeelProfile.js';
import { SHOVE } from '../friendShove.js';

const frontS = oneFeelPhaseTable('repulsor').punchS;
const unit = x => Math.min(1, Math.max(0, x));
const idle = { x: 0, y: 0, r: 1, light: 0 };
export function createPowers(rings, wants, crew) {
  const first = rings.length, slots = new Map(), live = new Set();
  while (rings.length < FLIGHT_SLOTS) rings.push(idle);
  let press = 0, fade = 1;
  function put(key, n, point, r, light, shape = {}) {
    let i = slots.get(key);
    if (i == null) {
      i = rings.indexOf(idle, first);
      if (i < 0) return;
      slots.set(key, i);
    }
    rings[i] = { x: point.x, y: -point.z, high: point.y || 0, r, light: light * fade, arrive: .085, ...shape };
    wants[i] = n;
  }
  function shove(v, ship) {
    const age = v.age, span = frontS;
    if (!v.on || age < 0 || age > span + .25) return;
    const key = 'wave' + v.fieldId;
    press = Math.max(press, Math.min(age / .1, unit(1 - (age - .1) / .12)));
    if (age < span + .08) {
      const k = unit(age / span);
      put(key, 12 + Math.round(22*k), v.centre, Math.max(.01, v.reach*k), (.55 + .84*k)*unit(1 - (age-span)/.08),
        { mode: 1, high: ship.y, hole: .96, ripple: .3, arrive: .001 });
    }
    for (const h of v.impacts?.values() || []) {
      const k = (age - h.at) / SHOVE.clingS;
      if (k < 0 || k >= 1 || h.gone) continue;
      put(key + '/' + h.id, 2, h, h.r*(1.18 - .21*k), 1.65 - .75*k,
        { mode: 2, a: h.side, b: 3.7 - 1.5*k, hole: .78, arrive: .001 });
    }
  }
  function pin(p) {
    if (!p.on || p.cut >= 0 || p.age >= p.end) return;
    const key = 'pin' + p.id + '/' + p.born, { from, at, fix } = p;
    const angle = Math.atan2(from.z - fix.z, fix.x - from.x);
    if (p.land < 0) {
      const k = unit(p.age / p.flight);
      const head = { x: from.x + k*(fix.x-from.x), z: from.z + k*(fix.z-from.z), y: from.y + k*(fix.y-from.y) };
      put(key, 7, head, 5, 1.12, { mode: 3, a: angle + Math.PI/2, b: .58, hole: .74, arrive: .001 });
      return;
    }
    const close = unit((p.age-p.land)/.085), left = unit((p.end-p.age)/Math.max(.001,p.end-p.land));
    const dx = fix.x-at.x, dy = at.z-fix.z, d = Math.hypot(dx,dy);
    const tension = unit(d/(p.r*2)), r = p.r*1.23;
    put(key, 8, at, r*(1 + .5*(1-close)**2), 1.15 + .36*tension,
      { sx: .32*dx/(d+r), sy: .32*dy/(d+r), ripple: .45 + p.fight, arrive: .001 });
    put(key+'lock', 10, fix, r*1.65, 1.34, { mode: 3, a: angle, b: .49, whole: left, spin: -.56, arrive: .045 });
    if (d > r*.5) put(key+'line', 2, at, r, 1, { mode: 4, a: dx, b: dy, c: .16*(1-tension), d: fix.y-at.y });
  }
  return {
    shift(dx,dz) {
      for (const i of slots.values()) { rings[i].x += dx; rings[i].y -= dz; }
    },
    update(F, swarm, works) {
      live.clear();
      for (const g of crew) { live.add(g.from); live.add(g.to); }
      for (const [key,i] of slots) if (!live.has(i) && !wants[i]) { slots.delete(key); rings[i] = idle; }
      wants.fill(0,first);
      press = 0; fade = F.fade * (F.calm ? .68 : 1);
      for (const v of swarm?.volleys || []) shove(v,F.ship);
      for (const p of works?.pins || []) pin(p);
      // Everybody gets a rim before a big ring takes its second helping.
      let spare = FLIGHT_GROUPS - wants.reduce((a,b) => a+b,0);
      for (let n = 30; spare < 0 && n >= 0; n--) {
        for (let i = first; i < wants.length && spare < 0; i++) if (wants[i] > n) { wants[i]--; spare++; }
      }
      return { press, spare };
    },
  };
}
