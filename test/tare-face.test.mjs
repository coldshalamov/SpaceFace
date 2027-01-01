// Nine Face. Four honest lumps and one that is going home.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createGameState } from '../src/core/gameState.js';
import { advance, body } from '../src/features/tare/bodies.js';
import { confine } from '../src/features/tare/rock.js';
import { doors } from '../src/features/tare/rooms.js';
import { buildFace, stepFace, LAMP, LIP, STALL, TUB } from '../src/features/tare/face.js';

const DT = 1 / 60;
function shift(hand, seconds = 130) {
  const state = createGameState(612);
  state.mode = 'flight';
  const site = { state, lines: [], bursts: [], doors: doors.map(d => ({ ...d })), damage() {} };
  const p = site.pilot = body(site, 'pilot', 0, 40, 1.9, 2.4, { hull: 20, maxHull: 20 });
  buildFace(site);
  const f = site.face;
  for (let i = 0; i < seconds * 60 && !f.done; i++) {
    state.simTime += DT;
    const input = { moveX: 0, moveZ: 0, aimWorld: { x: 0, z: -10 }, ...hand(site, f, p) };
    stepFace(site, DT, input);
    for (const b of state.entities.values()) if (!b.fixed && !b.gone) { advance(b, DT); if (b.kind !== 'guard') confine(site, b); }
  }
  return { site, f, p, t: state.simTime };
}
const go = (p, x, y) => ({ moveX: Math.abs(x - p.pos.x) < 0.5 ? 0 : clampTo((x - p.pos.x) / 4), moveZ: clampTo((-y - p.pos.z) / 4), brake: true });
const clampTo = v => Math.max(-1, Math.min(1, v));

// An ordinary pair of hands: cut, waggle, hook, tub, again. Then the light, and the last lump.
function hands(site, f, p) {
  const now = site.state.simTime;
  if (f.stuck) return { moveX: Math.floor(now * 4) % 2 ? 1 : -1, moveZ: 0 };
  if (f.last) {
    const aimWorld = { x: f.last.pos.x, z: f.last.pos.z };
    if (!f.held && !f.dropped) return { rope: true, aimWorld };
    return { aimWorld, moveZ: -1 };
  }
  if (f.held) {
    const over = Math.hypot(f.held.pos.x - TUB.x, f.held.pos.z + TUB.y) < 3.5;
    return { ...go(p, TUB.x + 1, TUB.y + 7), rope: over };
  }
  const lump = f.lumps.find(l => !l.inTub && !l.gone && l !== f.patrol?.load);
  if (lump) return { ...go(p, 0, 30), rope: Math.hypot(lump.pos.x - p.pos.x, lump.pos.z - p.pos.z) < 13, aimWorld: { ...lump.pos } };
  if (f.lamp) return { aimWorld: { x: LAMP.x, z: -LAMP.y }, ...go(p, 0, 28) };
  return -p.pos.z > STALL.seam + 6.5 ? { ...go(p, 0, STALL.seam + 4), fire: true } : { fire: true };
}

test('a shift: lumps in the tub, one taken, a lamp in the rock, and then backward over the lip', () => {
  let most = 0, top = -99;
  const { f, p, t } = shift((s, face, me) => {
    most = Math.max(most, face.dial);
    if (face.net > 1 && face.held) top = Math.max(top, -me.pos.z);
    return hands(s, face, me);
  });
  assert.ok(f.done, `over the lip (${t.toFixed(0)} s, freed ${f.freed}, net ${f.net})`);
  assert.ok(f.taken, 'the patrol had his lump');
  assert.ok(most >= 1.5 && most < 2, 'you never do make your quota');
  assert.ok(t > 45 && t < 100, `${t.toFixed(0)} seconds`);
  assert.ok(Math.hypot(p.pos.x - LIP.x, p.pos.z + LIP.y) < 14);
});

test('at 1.9 you are at full power and you have stopped', () => {
  let speed = null;
  shift((s, f, p) => {
    if (f.net > 1.9 && f.net < 1.97 && f.held === f.last && f.clock > 10) speed = Math.hypot(p.vel.x, p.vel.z);
    return hands(s, f, p);
  });
  assert.ok(speed !== null && speed < 3, `still doing ${speed}`);
});

test('let go of it, and it takes the boy, and then the floor', () => {
  const { f } = shift((s, face, p) => face.last && face.clock > 6 && !face.dropped ? { rope: true }
    : face.dropped ? {} : hands(s, face, p));
  assert.ok(f.wick.let, 'he is let go at the edge');
  assert.ok(f.done, 'it was always going to be you');
});

test('argue with the patrol and you are taken for a short ride', () => {
  const { f } = shift((s, face, p) => face.patrol?.load && !face.patrol.round
    ? { rope: !face.held, aimWorld: { ...face.patrol.load.pos }, ...go(p, face.patrol.load.pos.x, -face.patrol.load.pos.z) } : hands(s, face, p), 60);
  assert.ok(f.taken);
});
