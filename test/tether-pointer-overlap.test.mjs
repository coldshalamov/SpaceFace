// The thing under the pointer wins, even when it is small and a bigger ship's circle covers it too.
// This is the rule for presses with no picked id (pad, touch, a canvas with no view pick).
import test from 'node:test';
import assert from 'node:assert/strict';
import { pickTetherPointerTarget } from '../src/systems/tetherAcquisition.js';

const body = (id, type, x, radius) => ({ id, type, alive: true, pos: { x, z: 0 }, radius, hull: 10, data: {} });
const player = { id: 1, pos: { x: 0, z: 0 }, radius: 14 };
// A camera that draws the world at two pixels a unit.
const screenProject = (p, out) => Object.assign(out, { x: p.x * 2, y: p.z * 2, behind: false });

for (const type of ['payload', 'pickup']) for (const [view, project] of [['world', null], ['screen', screenProject]]) {
  test(`${view}: a ${type} under the pointer beats a nearer ship whose circle also covers it`, () => {
    const ship = body(2, 'ship', 100, 30), small = body(3, type, 122, 6);
    const state = { entities: new Map([[1, player], [2, ship], [3, small]]) };
    const aimAt = (x) => pickTetherPointerTarget([ship, small], { x, z: 0 }, player, state, project)?.id;
    assert.equal(aimAt(small.pos.x), small.id);
    assert.equal(aimAt(ship.pos.x), ship.id, 'the ship is still the ship where the pointer sits on it');
  });
}
