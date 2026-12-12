import test from 'node:test';
import assert from 'node:assert/strict';
import { crusherPhase } from '../src/data/arenaModuleLibrary.js';
import { planFoundryToys } from '../src/data/foundryArenaPlan.js';
import { FOUNDRY_LEVEL_PLAN as hall } from '../src/render/arenaSets/foundryLevelArchitecture.js';
import { sampleFoundryStartPressMotion } from '../src/render/arenaSets/foundryStartPressMotion.js';
import { bindFoundryRamPaint, buildFoundryStencilGeometry, foundryStencilRows } from '../src/render/arenaSets/foundryStencils.js';

test('skipping to a safe return restores the actual height and a cool lip without a red warning', t => {
  const toy = planFoundryToys({ phase: 'idle', at: hall.at, hall, lane: { x: 1, z: 0 },
    across: { x: 0, z: 1 }, spin: 0, wave: 10, seed: 4242 }).find(r => r.pressId === 'foundry_crusher_press');
  const rows = foundryStencilRows(hall).filter(row => !row.wall);
  const geometry = buildFoundryStencilGeometry(rows);
  t.after(() => geometry.dispose());
  const paint = bindFoundryRamPaint(geometry, rows, toy.pressId, 36);
  const lip = rows.findIndex(row => row.pressId === toy.pressId && row.role === 'proofLoad') * 4;
  const { color, position } = geometry.attributes;
  const blue = color.getZ(lip);
  const frame = {};
  const at = (time, options) => {
    sampleFoundryStartPressMotion(toy, time, options, frame);
    frame.fullFace = true;
    paint(frame);
    assert.equal(frame.phase, crusherPhase(toy, time).phase);
  };
  const end = toy.cycle.warningS + toy.cycle.surgeS;
  at(end - 0.01);
  assert.equal(frame.lamp, 'red');
  assert.equal(position.getY(lip), 6);
  at(end + 0.3);
  assert.equal(frame.lamp, 'off');
  assert.equal(position.getY(lip), 21);
  assert.ok(color.getZ(lip) > blue);
  at(end + 1.2);
  assert.equal(position.getY(lip), 36);
  assert.equal(color.getZ(lip), blue);
  at(end + 0.3, { flashReduce: true });
  assert.equal(position.getY(lip), 21);
  assert.equal(color.getZ(lip), blue);
  at(end + 0.3, { motionReduce: true });
  assert.equal(position.getY(lip), 36);
  assert.equal(color.getZ(lip), blue);
});
