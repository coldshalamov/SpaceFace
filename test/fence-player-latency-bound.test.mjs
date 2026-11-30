// CLOCK-2 — the player's ship is drawn close to now on the ONE presented clock.
//
// CLOCK-1 put the player's ship on the world's presented clock but left the playout reserve parked
// at ~50 ms, so the ship (and the camera that rides it) drew 33–60 ms behind the newest sim moment
// where the old player-only lead drew it at ~0–17 ms. The fence now prices its reserve from how late
// packs really arrive (a jitter buffer). This pins the latency the player feels on his own ship, on
// the three stream shapes the game actually sees, with the worker producing a tick every 1/60 s of
// wall time and the presented frame at 60 Hz:
//   clean    — one pack every frame;
//   doubled  — one frame in ten carries no pack, the next carries two ticks;
//   cb25     — replies land on ~2/3 of frames (a ~25 ms callback cadence), 1–3 ticks each.
// "Behind" is the true sim moment (every tick the worker has produced) minus the moment the player's
// ship is drawn at. The clock must also never hold a frame or run outside a sane rate while doing it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createSnapshotFence } from '../src/render/snapshotFence.js';

const PLAYER = 7;
const OTHER = 9;
const DT = 1 / 60;

function lcg(seed) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function measure(profile, { fps = 60, seconds = 12, seed = 12345 } = {}) {
  const fence = createSnapshotFence({ capacity: 4 });
  const rnd = lcg(seed);
  const wdt = 1 / fps;
  let sim = 0;
  let wall = 0;
  let nextTick = DT;
  let pending = 0;
  const behind = [];
  let held = 0;
  let minRate = Infinity;
  let maxRate = 0;
  let prev = NaN;
  for (let frame = 0; frame < fps * seconds; frame++) {
    wall += wdt;
    while (nextTick <= wall + 1e-9) { pending++; nextTick += DT; }
    const deliver = profile === 'clean' ? true
      : profile === 'doubled' ? rnd() > 0.1
        : rnd() < 0.66;
    if (deliver && pending > 0) {
      sim += pending * DT;
      pending = 0;
      const pack = fence.beginPack(2, sim, 0);
      pack.write(PLAYER, 0, sim * 100, 0, 0, 0, 0, 0, 1, 1, 1, 1, 0);
      pack.write(OTHER, 0, sim * 50, 0, 10, 0, 0, 0, 1, 1, 1, 1, 0);
      fence.commit();
    }
    fence.samplePresentationAlpha(wdt, 0, DT, 1, wdt);
    fence.beginBlendFrame();
    const drawnAt = fence.leadTimeS;
    assert.equal(drawnAt, fence.presentedTimeS, 'the player is drawn on the one presented moment');
    if (wall > 4) {
      behind.push((sim + pending * DT - drawnAt) * 1000);
      if (Number.isFinite(prev)) {
        const rate = (drawnAt - prev) / wdt;
        if (!(rate > 0)) held++;
        minRate = Math.min(minRate, rate);
        maxRate = Math.max(maxRate, rate);
      }
    }
    prev = drawnAt;
  }
  behind.sort((a, b) => a - b);
  const q = (p) => behind[Math.min(behind.length - 1, Math.floor(p * behind.length))];
  return { p50: q(0.5), p90: q(0.9), max: behind[behind.length - 1], held, minRate, maxRate };
}

function assertSmooth(label, r) {
  assert.equal(r.held, 0, `${label}: the drawn moment never holds a frame`);
  assert.ok(r.minRate >= 0.5 && r.maxRate <= 1.25,
    `${label}: the clock rate stays in [0.5, 1.25] (${r.minRate.toFixed(3)}..${r.maxRate.toFixed(3)})`);
}

test('clean 60 Hz stream: the player is drawn within 20 ms of now', () => {
  const r = measure('clean');
  assert.ok(r.max <= 20, `clean: worst ${r.max.toFixed(1)} ms behind (p50 ${r.p50.toFixed(1)})`);
  assertSmooth('clean', r);
});

test('occasional doubled packs: the player is drawn within 25 ms of now', () => {
  const r = measure('doubled');
  assert.ok(r.p90 <= 25, `doubled: p90 ${r.p90.toFixed(1)} ms behind (p50 ${r.p50.toFixed(1)}, max ${r.max.toFixed(1)})`);
  assertSmooth('doubled', r);
});

test('~25 ms reply cadence: the player is drawn p50 <= 30 ms and p90 <= 40 ms behind now', () => {
  const r = measure('cb25');
  assert.ok(r.p50 <= 30, `cb25: p50 ${r.p50.toFixed(1)} ms behind`);
  assert.ok(r.p90 <= 40, `cb25: p90 ${r.p90.toFixed(1)} ms behind (max ${r.max.toFixed(1)})`);
  assertSmooth('cb25', r);
});
