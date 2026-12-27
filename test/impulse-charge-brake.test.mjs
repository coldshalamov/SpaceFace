import assert from 'node:assert/strict';
import test from 'node:test';
import { projectSaucerControls } from '../src/core/flight/saucerControl.js';
import { chargeThrowPlan } from '../src/data/impulseChargeReadModel.js';
import { SAUCER_ID } from '../src/data/saucer.js';

function throwPlan(defId, fitting, command) {
  const ship = { id: 1, isPlayer: true, data: { defId }, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, rot: 0 };
  return chargeThrowPlan({
    playerId: ship.id, entities: new Map([[ship.id, ship]]),
    player: { ownedShips: [{ fittings: [fitting] }], researchedNodes: ['tech_impulse_ballistics'] },
    input: { aimWorld: { x: 0, z: 200 }, ...command },
  }, ship);
}

test('Saucer translation keeps the Bomb aimed while a deliberate brake selects the fitted deployment', () => {
  for (const [fitting, mode] of [['mod_repulsion_trap_s', 'trap'], ['mod_charge_vector_rack', 'aftDrop']]) {
    for (const controls of [
      { keys: { KeyS: true } },
      { source: 'gamepad', pad: { leftY: 1 } },
      { source: 'touch', touch: { leftX: 1, leftY: 1 } },
    ]) {
      const command = projectSaucerControls(controls);
      assert.ok(command.moveZ < -0.5 && !command.brake);
      const aimed = throwPlan(SAUCER_ID, fitting, command);
      assert.equal(aimed[mode], false);
      assert.ok(aimed.vel.z > 0 && Math.abs(aimed.vel.x) < 1e-6);
      const braked = projectSaucerControls({ ...controls, brake: true });
      assert.equal(throwPlan(SAUCER_ID, fitting, braked)[mode], true);
    }
    assert.equal(throwPlan(SAUCER_ID, fitting, { actions: { brake: true } })[mode], true);
    assert.equal(throwPlan('ship_kestrel', fitting, { moveZ: -1 })[mode], true);
    assert.equal(throwPlan('ship_kestrel', fitting, { moveZ: 0, pitchIntent: 1 })[mode], false);
  }
});
