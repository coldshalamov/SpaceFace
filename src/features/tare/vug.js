// The Vug. Three hundred lamps, one roll, and a question that your own hand answers.
// Nothing in this room attacks. Nothing jumps.
import { body, clamp, distance, drive, push } from './bodies.js';
import { createBreakage } from './breakage.js';
import { makeRoll, stepRoll } from './roll.js';
import { wire } from './ridein.js';

export const VUG = { x: 6, y: -40, a: 35, b: 25, pool: 4.5 };
const PELL = { x: VUG.x + 4, y: VUG.y + 7.3 }, TIN = 1.9, YOU = 'you', HEADS = 288;
// How it goes after you have said that you are here. Seconds from the hand moving.
export const ANSWER = { turn: 0.2, breaks: 1.7, black: 2.4, moths: 4, run: 7, whole: 8.6, arms: 9, pell: 12, shut: 18, ready: 19 };

const hash = i => { const v = Math.sin(i * 127.1 + 11.7) * 43758.5453; return v - Math.floor(v); };

export function buildVug(site) {
  const lamps = Array.from({ length: HEADS }, (_, i) => {
    const wall = i < 210, u = wall ? i / 210 : hash(i), a = u * Math.PI * 2 * (wall ? 5 : 1) + hash(i + 9) * 0.12;
    const r = wall ? 0.97 - 0.03 * hash(i + 3) : 0.3 + 0.55 * hash(i + 5);
    return { id: i, x: VUG.x + VUG.a * r * Math.cos(a), y: VUG.y + VUG.b * r * Math.sin(a),
      h: wall ? 2 + 15 * (1 - u) + 2 * hash(i + 1) : 0.6 + 1.6 * hash(i + 2), neck: i % 6, woke: null, lit: 0, yaw: a, lean: 0,
      // If they tracked perfectly they would look like turrets.
      lag: 0.08 + 0.08 * hash(i + 4), error: (hash(i + 6) - 0.5) * 0.16, x0: 0, y0: 0 };
  });
  // The last little colony has rooted in the gravel under his skids.
  for (let i = 0; i < 8; i++) {
    const a = i * Math.PI / 4;
    Object.assign(lamps[280+i], { x: PELL.x + 2*Math.cos(a), y: PELL.y + 1.55*Math.sin(a), h: .52 + .28*hash(i) });
  }
  const p = site.pilot, now = site.state.simTime;
  Object.assign(p.pos, { x: VUG.x, z: -(VUG.y + 14) });
  for (const [i,dx,dz] of [[277,-3,1],[278,2.9,2],[279,-1.9,3.3]]) {
    Object.assign(lamps[i], { x:p.pos.x+dx, y:-p.pos.z-dz, h:1.55 });
  }
  p.vel.x = p.vel.z = 0;
  const pell = body(site, 'drone', PELL.x, PELL.y, TIN, 2.4, { number: 588, rot: 0.6, fixed: true });
  site.vug = { phase: 'dark', at: now, from: now, lamps, pell, seen: 0, line: false, tug: 0, slack: 0, pulls: 0, net: 0, crack: 0,
    roll: null, trail: [], me: { x: p.pos.x, y: -p.pos.z }, aim: { x: p.pos.x, y: -p.pos.z }, hand: null, shake: 0, answer: null, up: 0, done: false };
}

const to = (v, phase, now) => { v.phase = phase; v.at = now; };

export function stepVug(site, dt, input) {
  const v = site.vug, p = site.pilot, now = site.state.simTime, t = now - v.at, hand = { ...input.pointer };
  const travel = v.hand ? Math.hypot(hand.x - v.hand.x, hand.y - v.hand.y) : 0;
  v.hand = hand;
  v.aim = { x: input.aimWorld.x, y: -input.aimWorld.z };
  v.trail.push({ at: now, ...v.aim });
  while (v.trail.length > 1 && now - v.trail[1].at > 0.2) v.trail.shift();
  if (v.phase === 'dark' || v.phase === 'pell') {
    if (now-v.from >= 2) wake(v, now);
    // Leave it alone while anybody is playing with it. In the end a light comes on that does not follow you.
    if (v.phase === 'dark' && (v.woken > HEADS * 0.55 && t > 15 || t > 22)) to(v, 'pell', now);
    if (v.phase === 'pell') pell(v, p, now, dt, input);
    if (v.phase === 'pell' && !v.line && now-v.at > 15 && !v.pulls && !v.knock) v.knock = now;
    if (v.phase === 'pell' && !v.pulls && now-v.at > 22) out(v, now);
  } else if (v.phase === 'out') {
    if (t >= 2) {
      to(v, 'roll', now);
      // Down the walls in a long slow spiral, drawing in, and it ends on you.
      const distance2 = l => (l.x-p.pos.x)**2+(l.y+p.pos.z)**2;
      const order = [...v.lamps].sort((a,b) => a.id<210 || b.id<210 ?
        a.id-b.id : distance2(b)-distance2(a)).map(l=>l.id);
      v.roll = makeRoll({ order: [...order, 588, YOU], hand: YOU, step: 10 / (HEADS + 1), cover: 8, last: 'copy', after: 0.02 });
    }
  } else if (v.phase === 'roll') {
    const rate = v.roll.waited === null ? .55+.9*clamp(t/10,0,1) : 1;
    stepRoll(v.roll, now, dt*rate, travel);
    // You hold quite still. A stalk grows up in front of your window, and it is your lamp, and it nods for you.
    if (v.roll.waited !== null && v.roll.answered === null && now - v.roll.waited > 7) v.copy ??= now;
    if (v.roll.answered !== null) { v.answer = now; to(v, 'answer', now); }
  } else if (v.phase === 'answer') answer(v, p, now, dt, input, t, site.state.rng);
  look(v, now, dt);
  fly(v, p, dt, input);
}

function wake(v, now) {
  v.woken = 0;
  for (const l of v.lamps) {
    const d = Math.hypot(l.x - v.aim.x, l.y - v.aim.y);
    if (d < VUG.pool + 2) { l.woke ??= now; l.saw = now; }
    if (l.woke !== null) v.woken++;
  }
}

// Every head turns to your light, each a moment late and a few degrees wrong.
function look(v, now, dt) {
  const age = now - v.from;
  const all = v.phase === 'dark' || v.phase === 'pell', late = now - v.at;
  for (const l of v.lamps) {
    const s = v.trail.find(q => now - q.at <= l.lag) || v.trail.at(-1);
    const want = Math.atan2(s.y - l.y, s.x - l.x) + l.error, off = want - l.yaw;
    if (l.woke !== null || age >= 18 || v.answer) l.yaw += Math.atan2(Math.sin(off), Math.cos(off)) * Math.min(1, dt / l.lag);
    // First you can erase a stroke. Then the whole hollow remembers.
    const gathered = age > 18 + 1.2 * hash(l.id);
    const trace = l.woke === null ? 0 : clamp((l.saw + 2 - now) * 3, 0, 1);
    let lit = all && gathered ? 1 : all ? trace : 0;
    if (v.phase === 'roll') { const at = v.roll.nods.get(l.id); lit = at !== undefined && now - at < 0.42 ? 1 : 0; }
    if (v.phase === 'answer') lit = late < ANSWER.breaks ? 1 : 0;
    l.lit += clamp(lit - l.lit, -dt * 9, dt * 7);
    // The ones on your way lean aside to let you by, and lean back behind you.
    const d = Math.hypot(l.x - v.me.x, l.y - v.me.y);
    l.lean += clamp((d < 7 ? 1 - d / 7 : 0) - l.lean, -dt * 1.5, dt * 3);
  }
}

// Pull, ease, pull. He rocks; the lamps round him rock with him; then something gives in the floor.
function pell(v, p, now, dt, input) {
  const b = v.pell, near = distance(p.pos, b.pos);
  if (Math.hypot(v.aim.x - PELL.x, v.aim.y - PELL.y) < 4) v.nodded ??= now;
  if (input.rope) v.line = v.line ? false : near < 14 && Math.hypot(v.aim.x - PELL.x, v.aim.y - PELL.y) < 7;
  if (!v.line) return;
  const x = (p.pos.x - b.pos.x) / (near || 1), z = (p.pos.z - b.pos.z) / (near || 1);
  const away = input.moveX * x + input.moveZ * z > 0.35, tight = near > 8;
  if (away && tight) v.tug += dt; else if (!away) { v.slack += dt; v.rest = true; }
  // Somebody who just leans on the key is counted too, more slowly.
  const ready = v.pulls === 0 || v.rest || v.tug > 2.5;
  if (v.tug > 0.55 && ready) {
    v.pulls++;
    v.pulled = now;
    v.tug = 0;
    v.rest = false;
    v.net = [1.9, 6, 40][v.pulls - 1];
    v.crack = v.pulls / 3;
    if (v.pulls === 3) return out(v, now);
  }
  wire(p, b, 9, dt);
}

function out(v, now) { v.line = false; v.crack = 1; to(v, 'out', now); }

function answer(v, p, now, dt, input, t, random) {
  if (t > ANSWER.pell && !v.pell.gone) {
    const b = v.pell;
    b.fixed = false;
    b.pos.y = 1.25 + Math.min(1,t-ANSWER.pell)*1.65;
    b.pos.z = -PELL.y + clamp((t-13.6)/3.9,0,1)*1.17;
    if (t > ANSWER.shut) b.gone = true;
  }
  if (t < ANSWER.ready) return;
  const push = input.moveX || input.moveZ || input.boost;
  if (!v.ceiling) {
    v.ceiling = createBreakage(random);
    for (let i=0;i<9;i++) v.ceiling.add({make:i===8?'grate':'basalt',
      x:p.pos.x,y:2+i*4,z:p.pos.z,half:[5,1.9,5]});
  }
  v.breath = push ? 1 : .5;
  if (v.going===undefined) {
    v.going=v.answer+ANSWER.ready;
    v.alone=true;
  }
  if (push) v.alone=false;
  if (v.done) return;
  const u=clamp((now-v.going)/6,0,1);
  v.up=9*u*u+25*u**4;
  for (const slab of v.ceiling.things) {
    if (slab.y > v.up+(slab.make==='grate'?3:1) || slab.at !== null) continue;
    v.ceiling.hurt(slab,9000,{x:p.pos.x,y:v.up-1,z:p.pos.z},{x:0,y:12+18*u,z:0});
  }
  v.ceiling.step(dt);
  for(const q of v.ceiling.pieces){
    if(q.name!=='rock') continue;
    const x=q.x-p.pos.x,z=q.z-p.pos.z,r=Math.hypot(x,z);
    if(r<6.92) continue;
    const out=(x*q.vx+z*q.vz)/r;
    if(out<=0) continue;
    q.vx-=1.54*out*x/r;
    q.vz-=1.54*out*z/r;
    q.sy+=out;
  }
  if (u===1) v.done=true;
}

function fly(v, p, dt, input) {
  v.me = { x: p.pos.x, y: -p.pos.z };
  if (v.phase === 'answer') return drive(p, 0, 0, dt * 2);
  const n = Math.max(1, Math.hypot(input.moveX, input.moveZ));
  push(p, clamp(input.moveX / n * 12 - p.vel.x, -1, 1) * 30 * p.mass * dt, clamp(input.moveZ / n * 12 - p.vel.z, -1, 1) * 30 * p.mass * dt);
  // The walls are polite. They only ever push you back.
  const ex = (p.pos.x - VUG.x) / (VUG.a - 4), ey = (-p.pos.z - VUG.y) / (VUG.b - 4), e = Math.hypot(ex, ey);
  if (e > 1) push(p, -ex * (e - 1) * 400 * p.mass * dt, ey * (e - 1) * 400 * p.mass * dt);
}
