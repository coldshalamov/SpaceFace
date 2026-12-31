import assert from 'node:assert/strict';
import test from 'node:test';
import { atSouthernJaw, checkCourse, courseControls, courses, flyCourse } from './helpers/swarmPlayground.mjs';

test('the comparison starts with the named flight and retains the original straight controls', () => {
  for (const [name, cut] of Object.entries({ foundry: 123, lagrange: 187, cryo: 85 })) {
    const controls = courseControls(name);
    assert.deepEqual(controls[0], courses[name].opening);
    assert.deepEqual(controls.slice(1, 9), [{ cut }, { cut: cut - 8 }, { cut: cut + 8 }, { cut: cut - 20 },
      { cut: cut + 20 }, { cut: cut - 36 }, { cut: cut - 55 }, { cut, boostAt: 18 }]);
    for (const other of controls.slice(1)) assert.notDeepEqual(other, controls[0]);
    assert.ok(controls.length > 8 && controls.length <= 30, name + ' has a bounded second comparison');
  }
});

test('a cut at the southern jaw needs a fast tangential approach near the opening', () => {
  const ready = (x, z, vx, vz) => atSouthernJaw({ pos: { x, z }, vel: { x: vx, z: vz } });
  assert.equal(ready(-1050, 460, -350, 0), true);
  assert.equal(ready(-1050, 460, 0, -350), false, 'radial');
  assert.equal(ready(-1050, 460, -250, 0), false, 'too slow');
  assert.equal(ready(-1050, -460, -350, 0), false, 'northern jaw');
  assert.equal(ready(-710, 460, -350, 0), false, 'still approaching');
});

for (const [name, route] of [
  ['foundry', 'Foundry · launch the gate rock beside the west bank and cut left of the central post'],
  ['lagrange', 'Lagrange · thread the broken keel, round the southern jaw and return the ore in one orbit'],
  ['cryo', 'Cryo · throw through the reactor and follow the rock back into warmth'],
]) {
  test(route, async t => {
    const row = await flyCourse(name);
    t.diagnostic(JSON.stringify({ ...row, path: undefined }));
    checkCourse(row);
  });
}
