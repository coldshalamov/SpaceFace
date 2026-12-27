import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';

import { ContrailTrail, TRAIL_SECONDS } from '../src/render/thruster/ribbon/contrailTrail.js';
import { DriveForge } from '../src/render/thruster/ribbon/driveForge.js';
import { PlasmaStreamSystem } from '../src/render/thruster/systems/plasmaStream.js';
import { createPathSampler } from '../src/render/thruster/systems/pathSampler.js';
import { PLAYER_PLASMA_STREAM_RECIPE } from '../src/render/thruster/recipes/plasmaStreamRecipe.js';

const BURN = { drive: 1, emitFloor: 0.02, emitting: true, boost: 0, dash: 0, reel: 0 };
const COLD_WITH_LEGACY_REEL = {
  drive: 0,
  emitFloor: 0.02,
  emitting: false,
  boost: 0,
  dash: 0,
  reel: 1,
};

function close(a, b, eps = 1e-5) {
  return Math.abs(a - b) <= eps;
}

test('the live forge follows the current nozzle axis, never the recorded-history tangent', () => {
  const forge = new DriveForge(THREE, {});
  const nozzle = {
    x: 5,
    y: 2,
    z: 3,
    aftX: 0,
    aftY: 0,
    aftZ: -2,
  };

  // Deliberately point the legacy/history-derived argument 90 degrees away from the real bell axis.
  forge.update(nozzle, { x: 1, y: 0, z: 0 }, {
    drive: 1,
    boost: 0,
    throatRadius: 1.3,
  });

  assert.ok(close(forge._aim.x, 5));
  assert.ok(close(forge._aim.y, 2));
  assert.ok(close(forge._aim.z, 2));
  assert.equal(forge.inspect().aimSource, 'current-nozzle-axis');
  assert.equal(forge.inspect().temporalModulation, false);
  forge.dispose();
});

test('a legacy reel hint has zero authority over recorded world-space history', () => {
  const trail = new ContrailTrail(THREE, {});
  const nozzle = { x: 0, y: 0, z: 0, aftX: -1, aftY: 0, aftZ: 0 };

  for (let i = 0; i < 30; i++) {
    nozzle.x += 2;
    nozzle.z = Math.sin(i * 0.17) * 5;
    trail.update(1 / 60, nozzle, BURN);
  }
  const before = trail.samplePositions().map((sample) => ({ ...sample }));
  assert.ok(before.length > 20);

  for (let i = 0; i < 12; i++) {
    nozzle.x += 9;
    nozzle.z -= 7;
    trail.update(1 / 60, nozzle, COLD_WITH_LEGACY_REEL);
  }

  const after = trail.samplePositions();
  assert.equal(after.length, before.length);
  for (let i = 0; i < before.length; i++) {
    assert.ok(close(after[i].x, before[i].x), `sample ${i} moved in x`);
    assert.ok(close(after[i].y, before[i].y), `sample ${i} moved in y`);
    assert.ok(close(after[i].z, before[i].z), `sample ${i} moved in z`);
    assert.ok(close(after[i].age, before[i].age + 0.2, 2e-4), `sample ${i} did not age normally`);
  }

  for (let i = 0; i < Math.ceil(TRAIL_SECONDS * 60) + 4; i++) {
    trail.update(1 / 60, nozzle, COLD_WITH_LEGACY_REEL);
  }
  assert.equal(trail.liveSampleCount(), 0);
  trail.dispose();
});

// ── The player stream end to end (FX-44): what the wake keeps while the ship does something else ──

const DT = 1 / 60;
const A11Y = { reducedMotion: false, reducedFlash: false };

/** One player stream, flown by moving its bell. `fly` takes a velocity in WU/s and a command. */
function makeFlight(a11y = A11Y) {
  const stream = new PlasmaStreamSystem(THREE, PLAYER_PLASMA_STREAM_RECIPE);
  stream.attach(new THREE.Scene());
  const bell = { x: 0, y: 0, z: 0, ax: 1, ay: 0, az: 0 };
  const flight = {
    stream,
    bell,
    owner: { id: 1, radius: 14 },
    fly(ticks, vx, vz, throttle, boost = 0, dt = DT) {
      const speed = Math.hypot(vx, vz);
      for (let i = 0; i < ticks; i++) {
        bell.x += vx * dt;
        bell.z += vz * dt;
        stream.update(dt, [bell], {
          drive: throttle, throttle, boost, speed, speedDrive: Math.min(1, speed / 150),
        }, a11y, flight.owner);
      }
    },
    samples: () => stream._trails[0].samplePositions(),
    throat: () => stream._throat,
  };
  return flight;
}

const place = (s) => `${s.x},${s.y},${s.z}`;

test('releasing boost into a slide dims the collar first and leaves the old trail where it was laid', () => {
  const f = makeFlight();
  f.fly(60, 200, 0, 1, 1);
  const before = f.samples();
  const burnt = new Set(before.map(place));
  const heldBoost = f.throat().material.uniforms.uBoost.value;
  assert.ok(before.length > 10 && heldBoost > 0.95, 'a held boost has a white collar and a wake');

  // The nose stays where it was; the ship slides off sideways with nothing commanded.
  f.fly(12, 120, 160, 0);
  assert.ok(f.throat().material.uniforms.uBoost.value < heldBoost * 0.25, 'the white collar is gone in 0.2 s');

  const burnLeft = f.samples().filter((s) => s.drive > 0);
  assert.ok(burnLeft.length > 5, 'the burn is still in the sky after the collar has died');
  for (const s of burnLeft) assert.ok(burnt.has(place(s)), 'no recorded burn sample moved with the hull');
  for (const s of burnLeft) assert.ok(close(s.z, 0), 'and none was dragged into the slide');
  f.stream.dispose();
});

test('a teleport never joins the two places', () => {
  const f = makeFlight();
  f.fly(30, 200, 0, 1);
  const burnt = new Set(f.samples().map(place));
  const oldSegment = f.samples()[0].segment;
  f.bell.x += 5000;
  f.fly(12, 200, 0, 1);

  const far = f.samples().filter((s) => s.x > 4000);
  const near = f.samples().filter((s) => s.x <= 4000);
  assert.ok(far.length > 2, 'the wake restarts at the new place');
  for (const s of far) assert.notEqual(s.segment, oldSegment, 'the new wake is its own segment');
  for (const s of near) {
    assert.equal(s.segment, oldSegment);
    assert.ok(burnt.has(place(s)), 'anything left behind is still where it was burnt');
  }
  f.stream.dispose();
});

test('a new hull at the same nozzle starts its own wake instead of continuing the last one', () => {
  const f = makeFlight();
  f.fly(30, 200, 0, 1);
  const count = f.samples().length;
  const oldSegment = f.samples()[0].segment;
  f.owner = { id: 2, radius: 14 };
  f.fly(1, 200, 0, 1);
  const after = f.samples();
  assert.notEqual(after[0].segment, oldSegment, 'the line breaks where the ship changed');
  assert.ok(count > 3 && after.some((s) => s.segment === oldSegment), 'the old wake is left to age out');
  f.stream.dispose();
});

test('an origin shift moves the whole record together: same shape, same age, no break', () => {
  const f = makeFlight();
  f.fly(30, 200, 40, 1);
  const before = f.samples();
  f.stream.reproject(-8192, 4096);
  f.bell.x -= 8192;
  f.bell.z += 4096;
  const after = f.samples();
  assert.equal(after.length, before.length);
  for (let i = 0; i < before.length; i++) {
    assert.ok(close(after[i].x, before[i].x - 8192, 0.01) && close(after[i].z, before[i].z + 4096, 0.01));
    assert.equal(after[i].age, before[i].age, 'a rebase does not rejuvenate the wake');
  }
  f.fly(1, 200, 40, 1);
  assert.equal(f.samples()[0].segment, before[0].segment, 'the burn carries straight on');
  f.stream.dispose();
});

test('a paused frame neither ages nor adds to the wake', () => {
  const f = makeFlight();
  f.fly(30, 200, 0, 1);
  const before = f.samples();
  f.fly(30, 200, 0, 1, 0, 0);
  assert.deepEqual(f.samples(), before);
  f.stream.dispose();
});

test('turning almost in place records the bell as a curve, not as beads or a chord', () => {
  const f = makeFlight();
  const r = 4;
  const rate = 3;
  for (let i = 0; i < 45; i++) {
    const a = i * rate * DT;
    f.bell.x = Math.cos(a) * r;
    f.bell.z = Math.sin(a) * r;
    f.bell.ax = -Math.cos(a);
    f.bell.az = -Math.sin(a);
    f.fly(1, 0, 0, 1);
  }
  const s = f.samples();
  assert.ok(s.length > 20, `a slow pivot still records (${s.length} samples)`);
  for (let i = 0; i < s.length; i++) {
    assert.ok(close(Math.hypot(s[i].x, s[i].z), r, 1e-3), 'every sample is a place the bell really was');
    if (i > 0) {
      assert.equal(s[i].segment, s[0].segment, 'one unbroken line');
      assert.ok(Math.hypot(s[i].x - s[i - 1].x, s[i].z - s[i - 1].z) < 0.5, 'with no gap to bridge');
    }
  }
  f.stream.dispose();
});

test('a glide cools to a dark bell, and speed alone never lights one', () => {
  const burned = makeFlight();
  burned.fly(60, 150, 0, 1);
  burned.fly(36, 150, 0, 0);
  const warm = burned.throat().material.uniforms.uDrive.value;
  assert.ok(burned.throat().visible && warm < 0.3, 'just after release the bell still holds a little heat');
  burned.fly(120, 150, 0, 0);
  assert.equal(burned.throat().visible, false, 'the ember goes out however fast the ship is still moving');
  assert.ok(burned.samples().length > 2, 'the drift line carries on');
  assert.ok(burned.samples().every((s) => s.drive === 0), 'as residue, with no thrust in it');
  burned.stream.dispose();

  const never = makeFlight();
  never.fly(60, 150, 0, 0);
  assert.equal(never.throat().visible, false, 'a ship that never fired has no glow to show');
  assert.equal(never.stream.isDrawingJet(), false);
  assert.ok(never.samples().length > 2);
  never.stream.dispose();
});

test('once the jet, the lamp and the wake are spent the stream stops working', () => {
  const f = makeFlight();
  f.fly(60, 200, 0, 1, 1);
  f.fly(240, 0, 0, 0);
  assert.equal(f.stream.group.visible, false);
  assert.equal(f.samples().length, 0);
  const clock = f.stream._time;
  f.fly(30, 0, 0, 0);
  assert.equal(f.stream._time, clock, 'a cold stream does not tick');
  f.stream.dispose();
});

test('Low keeps the throat, the reach and the direction and sheds the outer picture', () => {
  const full = makeFlight();
  const low = makeFlight({ ...A11Y, lowQuality: true, qualityTier: 'low' });
  for (const f of [full, low]) f.fly(60, 200, 0, 1);
  const a = full.stream;
  const b = low.stream;
  assert.equal(b._throat.visible, true);
  assert.equal(b._throat.material.uniforms.uDrive.value, a._throat.material.uniforms.uDrive.value);
  assert.equal(b._plumeShape.jetLength, a._plumeShape.jetLength, 'the jet is as long');
  assert.deepEqual(low.samples(), full.samples(), 'the flown line is the same line');
  assert.ok(b._plumeShape.spread < a._plumeShape.spread * 0.8, 'the outer folds billow less');
  assert.ok(b._ribbonShape.trailRadiance < a._ribbonShape.trailRadiance * 0.8, 'the old wake glows less');
  assert.ok(b._lightSource.ramp < a._lightSource.ramp * 0.8, 'and the hull is lit less');
  a.dispose();
  b.dispose();
});

test('a nozzle moving slower than the sample spacing is still recorded on the clock, where it is', () => {
  const sampler = createPathSampler(16);
  const owner = {};
  sampler.follow(0, 0, 0, DT, owner, 0.5, 160, 1 / 40);
  sampler.follow(0.04, 0, 0, DT, owner, 0.5, 160, 1 / 40);
  sampler.follow(0.08, 0, 0, DT, owner, 0.5, 160, 1 / 40);
  const x = new Float32Array(16);
  const z = new Float32Array(16);
  assert.equal(sampler.sampleInto(x, z, null, 16), 2);
  assert.ok(close(x[1], 0.08), `recorded at the nozzle, not at the sample before it (${x[1]})`);
});

test('at 20 pictures a second the wake is the curve the bell flew, not chords between pictures', () => {
  const radius = 60;
  const speed = 240;
  const at = (t) => ({ x: Math.cos(t * speed / radius) * radius, y: 0, z: Math.sin(t * speed / radius) * radius, aftX: -1, aftY: 0, aftZ: 0 });
  const trail = new ContrailTrail(THREE, {});
  for (let i = 0; i <= 16; i++) trail.update(1 / 20, at(i / 20), BURN);
  const line = trail.samplePositions();
  let bend = 0;
  for (let i = 1; i < line.length - 5; i++) {
    const [a, b, c] = [line[i - 1], line[i], line[i + 1]];
    const turn = Math.atan2(c.z - b.z, c.x - b.x) - Math.atan2(b.z - a.z, b.x - a.x);
    bend = Math.max(bend, Math.abs(Math.atan2(Math.sin(turn), Math.cos(turn))));
    assert.ok(line[i].age >= line[i - 1].age, 'age runs one way along the wake');
    assert.ok(Math.abs(Math.hypot(b.x, b.z) - radius) < 0.4, 'the wake lies on the flown circle');
  }
  // One 20 Hz step turns 0.2 rad. No single joint of the drawn line may show it.
  assert.ok(bend < 0.09, `sharpest joint ${bend.toFixed(3)} rad`);
  trail.dispose();
});

test('a yank on the Rope lifts the brush: two strokes that close at the corner, never one bent wire', () => {
  for (const fps of [15, 60]) {
    const trail = new ContrailTrail(THREE, {});
    const step = 200 / fps;
    let x = 0;
    let z = 0;
    for (let i = 0; i < fps * 0.8; i++) {
      const heading = i < fps * 0.4 ? 0 : 2.6;
      x += Math.cos(heading) * step;
      z += Math.sin(heading) * step;
      trail.update(1 / fps, { x, y: 0, z, aftX: -1, aftY: 0, aftZ: 0 }, BURN);
    }
    const line = trail.samplePositions();
    const cut = line.findIndex((p, i) => i > 0 && p.segment !== line[i - 1].segment);
    assert.ok(cut > 1 && cut < line.length - 2, `${fps}: the yank starts a new stroke`);
    assert.deepEqual([line[cut].x, line[cut].z], [line[cut - 1].x, line[cut - 1].z], 'both strokes meet at the corner');
    assert.equal(line[cut].drive, 0, 'the old stroke closes cold');
    assert.equal(line[cut - 1].drive, 0, 'the new one opens cold');
    assert.equal(line[0].drive, 1, 'and is back at full heat');
    assert.equal(new Set(line.map((p) => p.segment)).size, 2, 'one yank, one break');
    trail.dispose();
  }
});

test('a sideways boost leaves the fitted throat before it joins the unmodified flight track', () => {
  const trail = new ContrailTrail(THREE);
  const bell = { x: 0, y: 1, z: 4, aftX: 0, aftY: 0, aftZ: -1, bellRadiusWU: 2 };
  trail.update(0, bell, BURN);
  for (let i = 0; i < 8; ++i) {
    bell.x += 4;
    trail.update(1 / 60, bell, BURN);
  }
  const before = trail.samplePositions();
  const spine = new Float32Array(33 * 4);
  trail.writeSpine(spine, 0, 33, bell, 0, 32);
  assert.deepEqual(Array.from(spine.subarray(0, 3)), [32, 1, 4]);
  assert.ok(spine[4] > 31.9 && spine[6] < 3.1);
  for (let i = 8; i <= 32; i++) {
    assert.ok(close(spine[4 * i], 32 - i) && close(spine[4 * i + 2], 4));
  }
  assert.deepEqual(trail.samplePositions(), before);
  trail.dispose();
});

test('25° course corrections at pursuit speed never cut the wake or overshoot the bell', () => {
  for (const fps of [15, 20, 30]) {
    const trail = new ContrailTrail(THREE);
    const bell = { x: 0, y: 0, z: 0 };
    trail.update(0, bell, BURN);
    for (let step = 0; step < 9; ++step) {
      const heading = (step % 2 ? 25 : 0) * Math.PI / 180;
      const dx = Math.cos(heading), dz = Math.sin(heading);
      const before = trail.samplePositions();
      bell.x += dx * 194 / fps;
      bell.z += dz * 194 / fps;
      trail.update(1 / fps, bell, BURN);
      const line = trail.samplePositions();
      const added = line.length - before.length;
      assert.ok(added > (step ? 1 : 0), 'a long turning step gets intermediate stations');
      assert.deepEqual(line.slice(added).map(place), before.map(place), 'a bend cannot move older stations');
      assert.ok(close(line[0].x, bell.x) && close(line[0].z, bell.z), 'exact nozzle at every frame');
      assert.ok(line.every(p => p.segment === 0 && p.drive === 1), 'no cold needles on small corrections');
      for (let i = 0; i < added; ++i) {
        const a = line[i], b = line[i + 1];
        assert.ok((a.x - b.x) * dx + (a.z - b.z) * dz > 0, 'each station advances along the chord');
        const slip = (a.x - bell.x) * dz - (a.z - bell.z) * dx;
        assert.ok(Math.abs(slip) < 0.1 * 194 / fps, 'the interpolator cannot amplify the wobble');
      }
      trail.update(0, bell, BURN);
      assert.deepEqual(trail.samplePositions(), line, 'a duplicate presentation is inert');
    }
    trail.dispose();
  }
});

test('a stuttering turn follows the same arc through held poses, then settles on the new course', () => {
  const trail = new ContrailTrail(THREE);
  const bell = { x: 60, y: 0, z: 0, aftX: 0, aftY: 0, aftZ: -1 };
  trail.update(0, bell, BURN);
  let angle = 0;
  for (const dt of [1 / 20, 1 / 30, 1 / 15, 0.1, 1 / 30, 0, 0, 1 / 15, 1 / 20]) {
    angle += 194 * (dt || 1 / 20) / 60;
    bell.x = Math.cos(angle) * 60;
    bell.z = Math.sin(angle) * 60;
    const count = trail.liveSampleCount();
    trail.update(dt, bell, BURN);
    if (!dt) {
      const added = trail.samplePositions().slice(0, trail.liveSampleCount() - count);
      assert.ok(added.length > 1 && added.every(p => p.age < 1e-6), 'a changed held pose fills without aging');
    }
  }
  const spine = new Float32Array(24 * 4);
  trail.writeSpine(spine, 0, 24, bell, 0, 32);
  for (let i = 0; i < 24; ++i) {
    assert.ok(Math.abs(Math.hypot(spine[4 * i], spine[4 * i + 2]) - 60) < 0.22,
      'the hot jet follows the fitted bell around the same bend');
  }
  const endZ = bell.z;
  for (let i = 0; i < 4; ++i) {
    bell.x -= 9.7;
    trail.update(1 / 20, bell, BURN);
  }
  for (const p of trail.samplePositions()) {
    if (p.x <= bell.x + 19.4) assert.ok(close(p.z, endZ), 'no ringing after the helm steadies');
  }
  trail.dispose();
});

test('a tiny held correction cannot cause a false reversal or spend the last real sample slot', () => {
  const trail = new ContrailTrail(THREE, { samples: 5 });
  for (const [x, z, dt] of [[0, 0, 0], [10, 0, 0.05], [9.8, 0, 0], [19, 4, 0.05], [29, 5, 0.05]]) {
    trail.update(dt, { x, y: 0, z }, BURN);
  }
  const line = trail.samplePositions();
  assert.equal(line.length, 5);
  assert.ok(line.every(p => p.segment === 0 && p.drive === 1));
  assert.deepEqual([line[0].x, line[0].z], [29, 5]);
  trail.dispose();
});

test('a small oblique repose does not become a large sideways kick on the next long step', () => {
  const trail = new ContrailTrail(THREE);
  for (const [x, z, dt] of [[0, 0, 0], [10, 0, 0.05], [20, 0, 0.05], [20.15, 0.2, 0], [30, 0, 0.05], [40, 0, 0.05]]) {
    trail.update(dt, { x, y: 0, z }, BURN);
  }
  const line = trail.samplePositions();
  assert.ok(line.some(p => close(p.x, 20.15) && close(p.z, 0.2)), 'the correction itself is real');
  assert.ok(line.every(p => Math.abs(p.z) <= 0.25), 'no sideways throw wider than the correction');
  trail.dispose();
});
