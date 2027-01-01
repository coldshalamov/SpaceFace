import test from 'node:test';
import assert from 'node:assert/strict';
import { enterTare, tickTare } from '../src/features/tare/runtime.js';

const north = { moveX: 0, moveZ: -1, aimWorld: { x: 0, z: -1249 } };
function fly(initial = north, rest = north) {
  const site = enterTare('cabinet-out'), h = site.hall;
  assert.equal(site.lines[0].b, site.heads[0]);
  let peak = 0, worst = 0, stops = 0;
  let first, rebound = 0;
  const times = [];
  for (let i = 0; i < 4800 && !h.title; i++) {
    const start = performance.now();
    tickTare(site, i ? rest : initial);
    const ms = performance.now() - start;
    times.push(ms);
    if (ms > peak) { peak = ms; worst = i; }
    if (h.dent && !h.open) {
      first ??= site.pilot.pos.z;
      if (site.state.simTime - h.dent < .5) assert.equal(site.pilot.pos.z, first);
      rebound = Math.max(rebound, site.pilot.pos.z - first);
    }
    if (!h.open) for (const b of site.state.entities.values()) {
      if (b.kind === 'pod') assert.ok(b.pos.z > -1249);
    }
    if (h.pause === 3) stops++;
    assert.ok(h.breakage.pieces.length <= 160);
  }
  assert.ok(h.title && site.pilot.pos.z < -1335);
  assert.ok(h.open < h.white && h.white < h.outside);
  assert.ok(Math.abs(h.outside - h.white - .5) < 1e-8);
  assert.ok(h.drift - h.outside >= 1.45);
  assert.ok(h.title - h.drift >= 4 && h.title - h.drift < 4.02);
  assert.equal(h.tins.length, 54);
  assert.ok(h.tins.every(t => t.safe));
  assert.ok(h.fronts.every(b => b.occupant.safe && (!!b.occupant.out === (b.at !== null))));
  const pods = [...site.state.entities.values()].filter(b => b.kind === 'pod');
  assert.equal(pods.length, site.guards.filter(g => g.broken).length);
  times.sort((a, b) => b - a);
  console.log('title', h.title.toFixed(2), 'peak ms', peak.toFixed(3), 'tick', worst, 'p99.9', times[Math.floor(times.length / 1000)].toFixed(3));
  return { h, stops, site, rebound };
}

test('hold W through all nine rows, dent the gate, hit it again and ride the air out', () => {
  const { h, stops, site, rebound } = fly();
  assert.equal(site.guards.length, 6);
  const cutter = site.guards.find(g => g.cutter);
  assert.ok(cutter.clipped > 11 && cutter.clipped < 14, String(cutter.clipped));
  assert.ok(cutter.broken && cutter.pos.x > 10);
  assert.ok(h.tins.every(t => Math.abs(t.x) > 55));
  assert.ok(h.breakage.pieces.some(p => p.weightless && p.z < -1335));
  assert.ok(site.guards.some(b => b.broken));
  assert.ok(h.title > 24 && h.title < 30);
  assert.ok(h.release > 0 && h.bays.every(b => b.at > h.release));
  assert.ok(h.roof.every(t => t.at));
  assert.ok(stops >= 5);
  assert.ok(Math.abs(h.dent - 17.5) < .35 && Math.abs(h.open - 19.5) < .35);
  assert.equal(h.bank.length, 40);
  assert.ok(h.bank.every(({ t }) => t.occupant.out && t.at < h.dent));
  assert.ok(h.braced && h.glance && h.tins[51].escaped);
  assert.ok(Math.abs(rebound - 20) < .1);
  assert.equal(h.teeth.length, 9);
  assert.ok(h.teeth.every(b => b.at && b.at < h.open));
  assert.ok(h.teeth[4].at < h.teeth[0].at);
  assert.equal(h.teeth[0].at, h.teeth[8].at);
  assert.ok(h.bridges.every(b => b.at && b.held <= 1));
});

test('one F cast at the seam finishes with no thrust', () => {
  const rest = { ...north, moveZ: 0 };
  const { h } = fly({ ...rest, rope: true }, rest);
  assert.ok(!h.dent && h.open < 3);
});

test('one east throw frees the bank, with exactly the same wreck on replay', () => {
  function wreck() {
    const { h } = fly({ ...north, rope: true, aimWorld: { x: 126, z: -1200 } });
    const east = h.fronts.filter(b => b.quarter === -1);
    assert.equal(east.length, 136);
    assert.ok(east.every(b => b.occupant.out));
    return [h.breakage.things.map(t => t.at), h.breakage.pieces];
  }
  assert.deepEqual(wreck(), wreck());
});

test('the way out of the Well reaches the hall without a beat link', () => {
  const s = enterTare('haulway');
  // At the haulway's 39 m/s, 495 m takes 12.7 s before acceleration.
  for (let i = 0; i < 15 * 60 && !s.hall; i++) tickTare(s, north);
  assert.equal(s.beat.id, 'cabinet-out');
  assert.equal(s.lines[0].b.kind, 'head');
  assert.equal(s.pilot.mass, 1900);
});
