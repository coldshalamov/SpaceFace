// A slot stays at its last position until the last group has swum away.
// The game uses x,z. The bell looks down on x,-z.
import { FLIGHT_GROUPS, FLIGHT_SLOTS } from './bell.js';
import { oneFeelPhaseTable } from '../../data/swarmFeelProfile.js';
import { CHARGE } from '../friendCharge.js';
import { GRIP } from '../friendGrip.js';
import { FIELD_DEFS } from '../../data/fields.js';
import { SHOVE } from '../friendShove.js';

const well = oneFeelPhaseTable('well');
const frontS = oneFeelPhaseTable('repulsor').punchS;
const unit = x => Math.min(1, Math.max(0, x));
const idle = { x: 0, y: 0, r: 1, light: 0 };
export function createPowers(rings, wants, crew) {
  const first = rings.length, slots = new Map(), live = new Set();
  while (rings.length < FLIGHT_SLOTS) rings.push(idle);
  const dents = Array.from({length:3}, () => new Uint8Array(128));
  function dent(row,at,width,strength) {
    const span = Math.max(2,Math.ceil(Math.min(.22,width)*row.length)), mid = Math.round(at*row.length);
    for (let i=-span;i<=span;i++) {
      const x = (mid+i+row.length)%row.length;
      row[x] = Math.max(row[x],255*strength*(1-(i/span)**2)**2);
    }
  }
  let family, press = 0, fade = 1;
  function put(key, n, point, r, light, shape = {}) {
    let i = slots.get(key);
    if (i == null) {
      i = rings.indexOf(idle, first);
      if (i < 0) return;
      slots.set(key, i);
    }
    rings[i] = { family, x: point.x, y: -point.z, high: point.y || 0, r, light: light * fade, arrive: .085, ...shape };
    wants[i] = n;
  }
  function shove(v, ship, lane) {
    const age = v.age, span = frontS;
    if (!v.on || age < 0 || age > span + .25) return;
    const key = 'wave' + v.fieldId, profile = dents[lane-1];
    profile.fill(0);
    press = Math.max(press, Math.min(age / .1, unit(1 - (age - .1) / .12)));
    if (age < span + .15) {
      const k = unit(age / span);
      put(key, 10 + Math.round(30*k), v.centre, Math.max(ship.r || 1, v.reach*k), (2.16-.74*k)*unit(1 - (age-span)/.15),
        { mode: 1, profile, lane, a:k, high: ship.y, hole: .88, ripple: .72, arrive: .001, lamp: 1.6+press*3 });
    }
    for (const h of v.impacts?.values() || []) {
      // Continuous-force samples can arrive at cast time. Keep them until
      // the pressure front actually reaches the moving hull.
      if (h.at == null && age <= span + 1/60) {
        const distance = Math.hypot(h.x-v.centre.x,h.z-v.centre.z);
        if (distance <= v.reach*unit(age/span)) h.at = age;
      }
      if (h.at == null) continue;
      if (!h.gone) {
        const bearing = Math.atan2(v.centre.z-h.z,h.x-v.centre.x);
        dent(profile,bearing/(2*Math.PI),.31*h.r/Math.max(1, v.reach*unit(h.at/span)),unit(1-(age-h.at)/.17));
      }
      const k = (age - h.at) / SHOVE.clingS;
      if (k < 0 || k >= 1 || h.gone) continue;
      put(key + '/' + h.id, 4, h, h.r*(1.38 - .31*k), 1.65 - .75*k,
        { mode: 2, a: h.side, rise: h.r*Math.sin(k*Math.PI)*(1-unit(h.at/span)), b: 4.7 - 1.8*k, hole: .78, arrive: .001 });
    }
  }
  function pin(p) {
    if (!p.on || p.cut >= 0 || p.age >= p.end) return;
    const key = 'pin' + p.id + '/' + p.born, { from, at, fix } = p;
    const angle = Math.atan2(from.z - fix.z, fix.x - from.x);
    if (p.land < 0) {
      const distance = Math.hypot(fix.x-from.x, fix.z-from.z);
      const k = unit(p.age / p.flight) * (p.post ? 1 : unit(1-p.r/Math.max(.01,distance)));
      const head = { x: from.x + k*(fix.x-from.x), z: from.z + k*(fix.z-from.z), y: from.y + k*(fix.y-from.y) };
      put(key, 7, head, 5, 1.12, { mode: 3, a: angle + Math.PI/2, b: .58, hole: .74, arrive: .001 });
      return;
    }
    const close = unit((p.age-p.land)/.085), left = unit((p.end-p.age)/Math.max(.001,p.end-p.land));
    const dx = fix.x-at.x, dy = at.z-fix.z, d = Math.hypot(dx,dy);
    const tension = unit(d/(p.r*2)), r = p.r*1.23;
    const strain = 1-left, phase = (p.age-p.land)*(5+7*strain);
    const clamp = (.5+.5*Math.sin(phase))**3;
    put(key, 11, at, r*(1.08 + .5*(1-close)**2 - .12*clamp), 1.12 + .36*tension + .2*clamp,
      { sx: .32*dx/(d+r), sy: .32*dy/(d+r), ripple: .45 + p.fight, arrive: .001, mode:8, a:phase, b:strain, rise:.42*r, lamp:1.5+clamp });
    put(key+'lock', 10, fix, r*1.65, 1.34, { mode: 3, a: angle, b: .49, whole: left, rise:.23*r, spin: -.56, arrive: .045 });
    if (d > r*.5) put(key+'line', 2, at, r, 1, { mode: 4, a: dx, b: dy, c: .16*(1-tension), d: fix.y-at.y });
  }
  function bomb(w) {
    for (const c of w.charges || []) {
      if (!c.on || c.boom >= 0 || c.gone >= 0) continue;
      const key = 'bomb' + c.id + '/', sink = c.held ? unit((c.age-c.stuck)/.19) : 0;
      // The plate is command-fired. Wind down on contact then breathe until the receipt.
      const seated = c.held ? Math.max(0,c.age-c.stuck) : 0;
      const wind = unit(seated/1.6), pulse = .5-.5*Math.cos(6*seated+6*seated*Math.min(1.6,seated));
      const turn = 2.8*Math.min(c.age, .5) + .63*c.age + pulse*.17;
      const radius = (8 + .42*c.r)*(1-.21*sink+.24*wind+.16*pulse);
      for (let j=0;j<3;j++) {
        put(key+j, 5, c, radius*(1-.14*j), .82 + .23*Math.sin(turn*4+j*2)+pulse*.23,
          { mode: 3, a: j*1.05 + turn*(j===1?-1:1), b: .51+.2*Math.sin(turn+j),
            whole: c.held ? .84 : 1, spin: j-1, hole: .73, arrive: .15, rise:radius*.35, fromHand:true, lamp:1.3+.8*pulse });
      }
      if (c.armed) put(key+'reach', 16, c, c.reach, .36, { mode: 1, hole:.984, ripple:.14, arrive:.09, lamp:0 });
    }
    for (let i=0;i<w.edgeN;i++) {
      const e = w.edges[i], c = e.by;
      if (!c) continue;
      put('edge'+e.id, 1, e, e.r*1.11, e.flash>=0 ? 1.65 : .73+.49*e.share,
        { mode:2, a:Math.atan2(e.z-c.z,c.x-e.x), b:1.4+e.share, arrive:.035 });
    }
    for (const b of w.bursts || []) {
      if (!b.on) continue;
      for (let j=0;j<3;j++) {
        const u = (b.age-j*.052)/CHARGE.flyS;
        if (u<0 || u>1.19) continue;
        const k = 1-(1-unit(u))**2;
        put('bomb'+b.id+'/'+j, 9+Math.round(k*16), b, Math.min(b.reach,4+k*(b.reach-4)),
          (2.12-j*.31)*unit((1.19-u)/.32), { mode:1, hole:.87+j*.024, ripple:.68, arrive:.001,
            lamp: 19*(1-unit(u))**2+1, flash: true, fromHand:true });
      }
    }
  }

  function pull(v, F) {
    if (!v.on || v.letGo>=0) return;
    const key = 'well'+v.fieldId+'/', c = v.centre;
    const grow = unit(v.age/.24), rim = Math.min(86,v.reach*.5,F.height*F.core.wpp*.23);
    const duration = v.duration > 0 ? v.duration : well.punchS + well.fadeS;
    const outer = unit((.5-v.age/duration)*6)/3;
    const mouth = 15*F.core.wpp;
    put(key+'mouth', 7, c, mouth*(1+.48*grow), 1.2, { hole:.62, rise:7, spin:-2.1, lamp:2.2 });
    for (let j=0;outer>0 && j<4;j++) {
      const k = (v.age*.57+j/4)%1;
      const radius = mouth + grow*rim*(1-k*k);
      put(key+j, 5, c, radius, outer*(.76+.46*k)*Math.sqrt(Math.max(0,Math.sin(k*Math.PI))),
        { spin: 1.6+3*k, ripple:1.35, hole:.79, high:6-13*k, rise:11, arrive:.072, mode:7, a:k });
    }
    for (let i=0;i<v.used.length;i++) {
      if (!v.used[i] || v.let[i]>=0) continue;
      const h = { x:v.x[i],y:v.y[i],z:v.z[i] }, dx = c.x-h.x, dy = h.z-c.z, d = Math.hypot(dx,dy);
      const strain = unit(v.taut[i]), heavy = v.heavy[i]*(1-unit(v.closing[i]/24));
      const name = key+'held'+v.id[i], r = v.r[i]*1.33;
      put(name, 3, h, r, 1.12-.32*heavy, { whole:1-.41*heavy, ripple:.5+heavy*1.5,
        sx:strain*.24*dx/(d+r), sy:strain*.24*dy/(d+r) });
      if (d>r) put(name+'thread', 2, h, r, .68, { mode:4, a:dx, b:dy, c:.24*(1-strain), d:(c.y||0)-h.y });
    }
  }
  function plow(w) {
    const j = w.jaws;
    if (!j?.on) return;
    if (j.shut<0 && j.fold<0) {
      // plowPlan takes centres up to originGap + reach from the pilot,
      // then adds originGap again when measuring the lateral allowance.
      const gap = FIELD_DEFS.cone.originGap, length = j.reach + 2*gap;
      const width = length*Math.tan(j.half), start = unit(j.age/.11);
      const full = j.full ?? j.load, profile = dents[2];
      profile.fill(0);
      for (const h of w.hands) if (h.on && h.lost<0 && h.thrown<0) {
        const lateral = (h.x-j.ax)*j.dz - (h.z-j.az)*j.dx;
        dent(profile,.5+.44*lateral/width,.045+h.r/width,.53+.47*h.press);
      }
      put('dish', 41, { x:j.ax-j.dx*2*gap, z:j.az-j.dz*2*gap, y:j.y }, width,
        1.15+.24*full, { mode:6, lane:3, profile, rise:13, lamp:3, a:j.dx, b:-j.dz, c:length, d:full, arrive:.1 });
      if (start<1) put('bow', 5, j, j.side*(1+start), 1-start, { arrive:.001 });
    }
    for (const h of w.hands) {
      if (!h.on || h.lost>=0 || h.thrown>.3) continue;
      const lean = h.thrown>=0 ? .44 : .08*h.press;
      put('scoop'+h.id, 3, h, 1.31*h.r, .9 + h.press*.21,
        { sx:j.dx*lean, sy:-j.dz*lean, hole:.94, arrive:.06 });
    }
  }
  // Roll a line around the selected hulls. Long tangents between
  // neighbours bow inward. Resample by length so both currents flow evenly.
  const loops = Array.from({length:GRIP.boxes},()=>new Float32Array(192));
  function band(g,i,x,z,a,b,hand) {
    const discs = [];
    for (let j=0;j<g.used.length;j++) {
      if (!g.used[j] || g.let[j]>=0 || Math.abs(g.x[j]-x)>a || Math.abs(g.z[j]-z)>b) continue;
      discs.push({x:g.x[j]-x,y:z-g.z[j],r:1.52*g.r[j]+3});
    }
    if (!discs.length) return null;
    if (g.drawing && i===g.boxes-1) discs.push({x:hand.x-x,y:z-hand.z,r:4});
    const path = [];
    let length = 0;
    for (let k=0;k<=48;k++) {
      const u = Math.cos(k*Math.PI/24), v = Math.sin(k*Math.PI/24);
      let best = -Infinity, h;
      for (const d of discs) {
        const reach = u*d.x+v*d.y+d.r;
        if (reach>best) { best=reach; h=d; }
      }
      const p = {x:h.x+h.r*u,y:h.y+h.r*v,u,v};
      const last = path[k-1];
      if (last) length += Math.hypot(p.x-last.x,p.y-last.y);
      p.at=length;
      path.push(p);
    }
    const out = loops[i];
    for (let k=0,j=1;k<96;k++) {
      const at = length*k/96;
      while (path[j].at<at) j++;
      const q = path[j], p = path[j-1], span = q.at-p.at;
      const t = (at-p.at)/Math.max(.001,span);
      let px=p.x+t*(q.x-p.x), py=p.y+t*(q.y-p.y);
      let sag = Math.min(12,span*.16)*Math.sin(t*Math.PI);
      for (const d of discs) sag=Math.min(sag,Math.max(0,Math.hypot(px-d.x,py-d.y)-d.r));
      out[2*k]=px-sag*q.u; out[2*k+1]=py-sag*q.v;
    }
    return out;
  }
  const drift = { x:0,z:0 };
  function lift(g,F) {
    const hand = F.core;
    const follow = !g?.aiming || F.reduced ? 1 : 1-Math.exp(-12*F.dt);
    drift.x += (hand.x-drift.x)*follow;
    drift.z += (hand.z-drift.z)*follow;
    const xLag = drift.x-hand.x, zLag = drift.z-hand.z;
    const lag = 1/Math.max(1,Math.hypot(xLag,zLag));
    if (!g?.on) return;
    if (g.aiming) for (let i=0;i<g.boxes;i++) {
      const x = (g.x0[i]+g.x1[i])/2, z = (g.z0[i]+g.z1[i])/2;
      const a = g.x1[i]-x, b = g.z1[i]-z;
      if (a>.05 && b>.05) put('box'+i, Math.min(19,4+Math.round((a+b)/10)), { x,z,y:GRIP.y }, a, 1,
        { mode:5, band:band(g,i,x,z,a,b,hand), lane:i+1, a,b, c:g.drawing ? hand.x-x : 0, d:g.drawing ? z-hand.z : 0, rise:5, arrive:.053 });
    }
    for (let i=0;i<g.used.length;i++) {
      if (!g.used[i] || g.let[i]>=0 || (!g.aiming && (!g.thrown[i] || g.since>GRIP.runS))) continue;
      const r = g.r[i], lean = g.aiming ? (g.aimed ? .24 : 0) : .53;
      const sx = g.ux*lean, sy = -g.uz*lean;
      const sway = g.aiming ? .22*r*lag*unit(Math.hypot(xLag,zLag)/12) : 0;
      const raised = unit(g.age[i]/.21);
      const h = { x:g.x[i]+sx*r*.72+xLag*sway, y:g.y[i]+raised*r*.4, z:g.z[i]-sy*r*.72+zLag*sway };
      put('lift'+g.id[i], 6, h, r*(1.39+.38*(1-unit(g.age[i]/GRIP.shutS))), g.heavy[i] ? .68 : 1.18,
        { sx,sy, rise:r*.55, spin:i%2 ? 1.44 : -1.44, ripple:1.2, whole:g.heavy[i] ? .72 : 1, arrive:.065 });
    }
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
      family = 'shove';
      let lane = 0;
      for (const v of swarm?.volleys || []) shove(v,F.ship,++lane);
      family = 'pin';
      for (const p of works?.pins || []) pin(p);
      family = 'bomb';
      if (works) bomb(works);
      family = 'pull';
      for (const v of swarm?.hauls || []) pull(v,F);
      family = 'plow';
      if (works) plow(works);
      family = 'lift';
      lift(swarm?.lift,F);
      // Everybody gets a rim before a big ring takes its second helping.
      let spare = FLIGHT_GROUPS - wants.reduce((a,b) => a+b,0);
      for (let n = 40; spare < 0 && n > 0; n--) {
        for (let i = first; i < wants.length && spare < 0; i++) if (wants[i] > n) { wants[i]--; spare++; }
      }
      // In overlapping crowds, let go of threads before losing the hulls.
      for (const threads of [true,false]) {
        for (let i=first; spare<0 && i<wants.length; i++) {
          if (wants[i] && (rings[i].mode===4)===threads) { wants[i]--; spare++; }
        }
      }
      return { press, spare };
    },
  };
}
