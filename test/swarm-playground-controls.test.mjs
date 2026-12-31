import test from 'node:test';
import { checkCourse, flyCourse } from './helpers/swarmPlayground.mjs';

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
