import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { PlasmaStreamSystem } from '../src/render/thruster/systems/plasmaStream.js';
import { PLAYER_PLASMA_STREAM_RECIPE } from '../src/render/thruster/recipes/plasmaStreamRecipe.js';
import { plumeAchievedPicture } from '../src/render/vfx/effectsCause.js';
import { resolveShipHullLengthWU } from '../src/render/thruster/thrusterAllocator.js';

// Measure the retained path independently of inspect().visibleSpanWU, which
// reports a history limit and cannot tell whether the ribbon was hidden.
function checkTurn(stream, bells, minimumSpan) {
  assert.ok(stream.group.visible);
  return bells.map((bell, i) => {
    const trail = stream._trails[i];
    assert.ok(trail.mesh.visible && trail.mesh.geometry.drawRange.count > 0);
    const points = trail.samplePositions();
    assert.ok(points.length > 2);
    assert.ok(Math.hypot(points[0].x - bell.x, points[0].z - bell.z) < .1);
    let arc = 0;
    for (const [j, point] of points.entries()) {
      assert.equal(point.segment, points[0].segment, 'smooth turn must not split a stroke');
      assert.ok(Math.abs(Math.hypot(point.x, point.z) - bell.radius) < .1, 'each bell keeps its own arc');
      if (!j) continue;
      const newer = points[j - 1];
      const step = Math.atan2(point.x * newer.z - point.z * newer.x, point.x * newer.x + point.z * newer.z);
      assert.ok(step >= 0 && step <= .151, 'no reversal or gap larger than one 15 Hz step');
      arc += step * bell.radius;
    }
    assert.ok(arc > minimumSpan, 'long tracer survives independently of the compact flame');
    return points;
  });
}

for (const hz of [15, 30, 60]) {
  test(`player twin tracers keep the flown turn through boost release and sustained coast at ${hz} Hz`, t => {
    const stream = new PlasmaStreamSystem(THREE, PLAYER_PLASMA_STREAM_RECIPE);
    stream.attach(new THREE.Scene());
    t.after(() => stream.dispose());
    const pilot = { id: 1, radius: 14, isPlayer: true, data: { defId: 'ship_kestrel' } };
    const hull = resolveShipHullLengthWU(pilot);
    const bells = [100, 108].map(radius => ({ radius, y: 0, ay: 0 }));
    const boost = { drive: 1.35, throttle: 1, boost: 1, speed: 234 };
    const coast = { drive: 0, throttle: 0, boost: 0, speed: 234 };
    let frame = 0;
    function fly(input) {
      const time = frame++ / hz;
      const x = Math.cos(time * 2.25), z = Math.sin(time * 2.25);
      for (const bell of bells) {
        bell.x = bell.radius * x;
        bell.z = bell.radius * z;
        bell.ax = -z;
        bell.az = x;
      }
      stream.setCameraPosition(bells[0].x, 100, bells[0].z);
      stream.update(1 / hz, bells, input, {}, pilot, time, 'engine_ion_small');
    }
    for (let i = 0; i <= Math.floor(1.5 * hz); i++) fly(boost);
    const burning = checkTurn(stream, bells, 4 * hull);
    fly(coast);
    const released = checkTurn(stream, bells, 3 * hull);
    for (const [i, points] of released.entries()) {
      assert.equal(points[0].drive, 0);
      const prior = burning[i][0];
      assert.ok(points.some(p => p.drive > 0 && p.x === prior.x && p.z === prior.z),
        'release must retain the last powered point at its original world position');
    }
    for (let i = 0; i < hz; i++) fly(coast);
    assert.equal(stream._ribbons.mesh.visible, false, 'hot jet has stopped');
    for (const points of checkTurn(stream, bells, 3 * hull)) {
      assert.ok(points.every(p => p.drive === 0 && p.boost === 0), 'moving coast writes its own cold wake');
    }
    // Third-person cruise holds the throttle with no key down. At top speed the motor
    // has nothing left to push, and the jet and its trail stay lit all the same.
    const cruise = plumeAchievedPicture({ ...coast, throttle: .68, drive: .68 }, { main: 0 });
    assert.equal(cruise.drive, .68);
    for (let i = 0; i < hz * 2; i++) fly(cruise);
    assert.ok(stream._ribbons.mesh.visible, 'the jet is lit through the cruise');
    for (const points of checkTurn(stream, bells, 3 * hull)) assert.ok(points[0].drive > 0);
  });
}
