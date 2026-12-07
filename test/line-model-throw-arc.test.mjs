/**
 * Line glass model: the throw arc the HUD draws ends where the real simulation puts the body.
 * The predicted endpoint comes from line/model.js throwArcRead over the real release solver;
 * the body position comes from stepping the real simulation and physics for the same ticks.
 */
import assert from 'node:assert/strict';
import test from 'node:test';

import { createSimulation, SIM_DT } from '../src/core/sim.js';
import { createBus } from '../src/core/eventBus.js';
import { physics } from '../src/core/physics.js';
import { solveThrowSolution } from '../src/combat/tetherFireControl.js';
import { throwArcRead } from '../src/ui/line/model.js';
import { resolveLineLoadWarning, strainBarRead } from '../src/ui/line/model.js';

test('the predicted throw arc endpoint equals the simulated body after N fixed ticks', async () => {
  const sim = createSimulation({ seed: 4141, bus: createBus(), systems: [physics] });
  const { state } = sim;
  state.mode = 'flight';
  state.settings.gameplay.physicsBackend = 'rapier-dynamic';
  const physicsSys = sim.registry.get('physics');
  assert.equal(await physicsSys.prepareBackend(state), true);

  const body = sim.spawn({
    type: 'wreck', team: 9, pos: { x: 0, z: 0 }, vel: { x: 60, z: 8 }, rot: 0, angVel: 0, radius: 4, collides: true,
    hull: 40, hullMax: 40, data: { majorDebris: true },
    physicsBody: { schemaVersion: 1, radius: 4, mass: 2, inertiaY: 4, dynamic: true, ccd: false, material: 'debris', revision: 0 },
  });
  const payload = { pos: { x: body.pos.x, z: body.pos.z }, vel: { x: body.vel.x, z: body.vel.z }, radius: 4 };
  const aim = { pos: { x: 80, z: 10.7 }, vel: { x: 0, z: 0 }, radius: 4 };
  const solution = solveThrowSolution(payload, aim, {});
  assert.equal(solution.valid, true);
  assert.ok(solution.onSolution, 'the fixture flies at the aim');

  const arc = throwArcRead(solution, payload.pos);
  assert.ok(arc, 'a trusted solution has an arc');
  const ticks = Math.round(solution.timeOfFlight / SIM_DT);
  assert.ok(ticks > 10, `a real flight (${ticks} ticks)`);
  for (let i = 0; i < ticks; i++) sim.step();
  const err = Math.hypot(body.pos.x - arc.endpoint.x, body.pos.z - arc.endpoint.z);
  assert.ok(err < 1.5, `arc endpoint is within 1.5 wu of the simulated body after ${ticks} ticks (err ${err.toFixed(3)})`);
  if (typeof physicsSys._disableSg02DynamicAuthority === 'function') physicsSys._disableSg02DynamicAuthority();
});

test('a degraded or stale solution draws no arc, and a field-aware one ends at its contact sample', () => {
  assert.equal(throwArcRead({ degraded: true, predicted: { x: 1, z: 1 } }, { x: 0, z: 0 }), null);
  assert.equal(throwArcRead({ decisionStale: true, predicted: { x: 1, z: 1 } }, { x: 0, z: 0 }), null);
  const path = [{ x: 0, z: 0 }, { x: 10, z: 0 }, { x: 20, z: 0 }, { x: 30, z: 0 }];
  const arc = throwArcRead({ projectedPath: path, onSolution: true, impactPathIndex: 2, predicted: { x: 19, z: 0 } }, null);
  assert.equal(arc.last, 2);
  assert.deepEqual(arc.endpoint, { x: 19, z: 0 });
});

test('strain warning is the model\'s: on at high load, held until the line relaxes', () => {
  assert.equal(resolveLineLoadWarning(0.8, 0, false), true);
  assert.equal(resolveLineLoadWarning(0.6, 0, true), true);
  assert.equal(resolveLineLoadWarning(0.4, 0, true), false);
});

test('the strain bar width follows load and the warn colour follows the warning', () => {
  assert.deepEqual(strainBarRead(0.4, null, false), { fill: 0.4, warn: false });
  assert.deepEqual(strainBarRead(0.9, null, true), { fill: 0.9, warn: true });
  assert.deepEqual(strainBarRead(0, { source: 0.3, target: 0.7 }, true), { fill: 0.7, warn: false });
});
