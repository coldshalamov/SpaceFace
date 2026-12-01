// A draw the driver refuses is a dropped draw. Chromium reports it only as a console warning that
// names neither the program nor the material, so scripts/lib/glDrawErrorObserver.mjs reconstructs
// the cause from the program's LIVE sampler units.
//
// The distinction this pins is the one that made the first census useless: sampler units are live
// state that three rewrites per material. A program that has not drawn yet reads every sampler on
// its default unit 0, which looks exactly like a collision; caching that first read made never-used
// programs the "culprits" and hid the unit assignment of the program that actually drew.
import assert from 'node:assert/strict';
import test from 'node:test';

import { installGlDrawErrorObserver } from '../scripts/lib/glDrawErrorObserver.mjs';

const ACTIVE_UNIFORMS = 0x8b86;
const SAMPLER_2D = 0x8b5e;
const SAMPLER_CUBE = 0x8b60;
const SAMPLER_2D_SHADOW = 0x8b62;

function fakeProgram(uniforms) {
  return { uniforms, units: Object.fromEntries(uniforms.map((uniform) => [uniform.name, uniform.unit])) };
}

function fakeGl() {
  // CURRENT_PROGRAM + useProgram exist so the test can pin the other half of the census bug:
  // a program that is not current must still be read with its own units. (ANGLE returns the
  // default 0 for every sampler of a non-current program, which is what made every warm program
  // look like a collision.)
  const gl = {
    ACTIVE_UNIFORMS,
    CURRENT_PROGRAM: 0x8b8d,
    current: null,
    SAMPLER_2D, SAMPLER_CUBE, SAMPLER_2D_SHADOW,
    getParameter(parameter) { return parameter === this.CURRENT_PROGRAM ? this.current : null; },
    useProgram(program) { this.current = program; },
    getProgramParameter(program, parameter) {
      return parameter === ACTIVE_UNIFORMS ? program.uniforms.length : 0;
    },
    getActiveUniform(program, index) {
      const uniform = program.uniforms[index];
      return uniform ? { name: uniform.name, type: uniform.type, size: 1 } : null;
    },
    getUniformLocation(program, name) {
      return Object.hasOwn(program.units, name) ? { program, name } : null;
    },
    getUniform(program, location) {
      // ANGLE/SwiftShader answer the default 0 for a non-current program, which is exactly the
      // reading that made every warm, never-drawn program look like a collision.
      return this.current === program ? program.units[location.name] : 0;
    },
    getAttachedShaders() { return []; },
  };
  return gl;
}

test('the sampler census reports a cross-type unit collision from live program state', () => {
  const gl = fakeGl();
  const program = fakeProgram([
    { name: 'map', type: SAMPLER_2D, unit: 1 },
    { name: 'spotShadowMap[0]', type: SAMPLER_2D_SHADOW, unit: 0 },
  ]);
  const renderer = {
    info: {
      programs: [{ program, name: 'SF_TestHull', cacheKey: 'physical,test', usedTimes: 2 }],
      render: { frame: 10 },
    },
    getContext: () => gl,
  };
  installGlDrawErrorObserver();
  globalThis.__THREE_DEVTOOLS__.dispatchEvent(new CustomEvent('observe', { detail: renderer }));
  const api = globalThis.__SF_GL_DRAW_ERRORS__;
  assert.equal(typeof api, 'object', 'the observer installs its API');

  // Another program is the current one when the census runs, as it always is at a render boundary.
  const otherProgram = fakeProgram([{ name: 'map', type: SAMPLER_2D, unit: 7 }]);
  gl.current = otherProgram;

  const clean = api.scanPrograms();
  assert.equal(clean.collisions.length, 0, 'distinct units are not a collision');
  assert.deepEqual(
    clean.programs[0].samplers.map((sampler) => `${sampler.name}@${sampler.unit}`),
    ['map@1', 'spotShadowMap[0]@0'],
    'every active sampler and the unit the driver holds it on is reported',
  );

  // THE REGRESSION: the same program is read again after three reassigned its units. A cached read
  // would still say map@1, and a program that had never drawn would be frozen at its default 0.
  program.units.map = 0;
  const refused = api.scanPrograms();
  assert.equal(refused.collisions.length, 1, 'two sampler types on one unit is the refused draw');
  const [collision] = refused.collisions[0].collisions;
  assert.equal(collision.unit, 0);
  assert.equal(collision.a, 'map');
  assert.equal(collision.aType, 'sampler2D');
  assert.equal(collision.b, 'spotShadowMap[0]');
  assert.equal(collision.bType, 'sampler2DShadow');

  // And a program that was never drawn must show its default unit rather than a stale assignment.
  program.units['spotShadowMap[0]'] = 4;
  const fresh = api.scanPrograms();
  assert.equal(fresh.collisions.length, 0, 'the census follows the current assignment, not its first read');
});
