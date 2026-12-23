import test from 'node:test';
import assert from 'node:assert/strict';
import { Matrix4, Scene } from 'three';
import { planFoundryToys } from '../src/data/foundryArenaPlan.js';
import { FOUNDRY_LEVEL_PLAN as hall } from '../src/render/arenaSets/foundryLevelArchitecture.js';
import { createFoundrySet } from '../src/render/arenaSets/foundrySet.js';
import { FOUNDRY_LIVE_PRESS_IDS, STENCIL_Y, foundryStencilRows } from '../src/render/arenaSets/foundryStencils.js';

test('all press lips travel on the steel and the fixed notch follows the column clearance', async t => {
  const set = createFoundrySet(new Scene());
  t.after(() => set.dispose());
  await set.ready;
  const toys = planFoundryToys({ phase: 'idle', at: hall.at, hall, lane: { x: 1, z: 0 },
    across: { x: 0, z: 1 }, spin: 0, wave: 10, seed: 4242 });
  set.installArenaToys(toys, 20, 20);
  const rows = foundryStencilRows(hall).filter(row => !row.wall);
  const mesh = set.root.getObjectByName('Foundry stencils');
  const rams = set.root.getObjectByName('Foundry press rams');
  const { position } = mesh.geometry.attributes;
  const pose = new Matrix4();
  assert.equal(position.count, rows.length * 4, 'one atlas batch, including both press faces');
  for (const toy of toys.filter(row => row.kind === 'crusher')) {
    const id = toy.pressId;
    const press = hall.presses.find(row => row.id === id);
    const stripe = rows.filter(row => row.pressId === id && row.role === 'proofLoad');
    const notch = rows.filter(row => row.pressId === id && row.role === 'receivingNotch');
    const hook = rows.find(row => row.pressId === id && row.role === 'hook');
    assert.equal(new Set(stripe.map(row => row.hex)).size, 2);
    assert.deepEqual([hook.ux, hook.uz], [toy.dir.x, toy.dir.z]);
    assert.equal(hook.x, toy.anvil.x - hall.at.x);
    assert.equal(hook.z, toy.anvil.z - hall.at.z);
    const extents = notch.flatMap(row => row.corners.map(([x, z]) =>
      toy.dir.x ? z - press.local.z : x - press.local.x));
    const half = toy.dir.x ? press.halfZ : press.halfX;
    assert.deepEqual([Math.min(...extents), Math.max(...extents)], [-half, half]);
    const fire = (toy.firstWarningDelayS || 0) + toy.cycle.warningS;
    for (const offset of [-0.02, 0.06, 0.2, toy.cycle.surgeS + 0.3]) {
      set.frame(0, null, { simTime: 20 + fire + offset });
      rams.getMatrixAt([...FOUNDRY_LIVE_PRESS_IDS].indexOf(id), pose);
      for (const row of [...stripe, hook]) {
        const y = position.getY(rows.indexOf(row) * 4);
        assert.ok(Math.abs(y - pose.elements[13] - 3.12) < 0.001, id + ' paint stayed on moving steel');
      }
      assert.ok(Math.abs(position.getY(rows.indexOf(notch[0]) * 4) - STENCIL_Y) < 0.001);
    }
  }
});
