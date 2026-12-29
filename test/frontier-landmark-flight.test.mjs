import assert from 'node:assert/strict';
import test from 'node:test';
import { HOLDFAST } from '../src/data/holdfast.js';
import { holdfastCatchSpeed, holdfastClampSpot, holdfastSpireSpot } from '../src/characters/holdfastRules.js';
import { distance, fly, speed } from './helpers/frontierLandmarkPilot.mjs';

for (const view of ['overhead', 'racing']) {
  test('Haumea · ' + view + ' · tow, cut and seat four spires, then rope the weighed fragment', async t => {
    const stock = holdfastSpireSpot(0);
    const f = await fly(t, HOLDFAST.sectorId, view, { x: stock.x, z: stock.z + 100 },
      -Math.PI / 2, view === 'racing' ? 73311 : 4242);
    const { state, pilot, step, hold, tap, snap, find, impacts, notes } = f;
    const drops = [];
    function face(yaw) {
      hold('KeyX', true);
      for (let i = 0; i < 175; i++) {
        const diff = yaw - pilot.rot;
        const turn = Math.atan2(Math.sin(diff), Math.cos(diff));
        if (Math.abs(turn) < .025) break;
        hold('KeyA', turn < 0);
        hold('KeyD', turn > 0);
        step();
        if (Math.abs(turn) < .25) {
          hold('KeyA', false);
          hold('KeyD', false);
          step(11);
        }
      }
      hold('KeyA', false);
      hold('KeyD', false);
      step(15);
    }
    for (let index = 0; index < 4; index++) {
      const pad = holdfastClampSpot(index);
      const yaw = index % 2 ? -Math.PI / 2 : Math.PI / 2;
      const spire = find(d => d.holdfastSpireIndex === index);
      if (index) {
        // Slide along the bank with the next load in front.
        hold('KeyX', false);
        const direction = Math.sin(-yaw);
        for (let i = 0; i < 300; i++) {
          const dx = pad.x - pilot.pos.x;
          const correction = (Math.max(-75, Math.min(75, 2.2 * dx)) - pilot.vel.x) * direction;
          hold('Period', correction < -4);
          hold('Comma', correction > 4);
          step();
          if (Math.abs(dx) < 4) break;
        }
        hold('Period', false);
        hold('Comma', false);
        hold('KeyX', true);
        step(30);
        hold('KeyX', false);
      }
      face(Math.atan2(spire.pos.z - pilot.pos.z, spire.pos.x - pilot.pos.x));
      assert.equal(spire.mass, 90);
      tap('KeyF', spire);
      assert.equal(state.player.tether?.targetId, spire.id);
      face(yaw);
      hold('KeyX', false);
      hold('KeyW', true);
      for (let i = 0; i < 400; i++) {
        step();
        if (distance(spire.pos, pad) < (index % 2 ? 78 : 59)) break;
      }
      drops.push({ pilot: snap(pilot), spire: snap(spire), tick: state.tick });
      assert.ok(speed(spire) > HOLDFAST.seatSpeed, 'an unbraked throw would miss');
      assert.ok(distance(spire.pos, pad) > HOLDFAST.seatRadius);
      assert.ok(holdfastCatchSpeed(spire, pad) > 0, JSON.stringify(drops));
      if (view === 'racing') assert.ok(pilot.pos.y < -55);
      hold('KeyW', false);
      tap('KeyF', spire);
      hold('KeyX', true);
      step(154);
      assert.equal(spire.data.holdfastClamp, index, JSON.stringify(drops));
      assert.ok(distance(spire.pos, pad) < HOLDFAST.seatRadius && speed(spire) < 1);
    }
    const fragment = find(d => d.holdfastFragment);
    assert.equal(state.story.flags[HOLDFAST.heldFlag], true);
    assert.equal(state.story.flags[HOLDFAST.waitingFlag], true);
    assert.equal(state.lineProgression.trialClassSteps, 0);
    assert.ok(notes.includes(HOLDFAST.heldLine));
    face(Math.atan2(fragment.pos.z - pilot.pos.z, fragment.pos.x - pilot.pos.x));
    tap('KeyF', fragment);
    assert.equal(state.player.tether?.targetId, fragment.id);
    assert.ok(fragment.data.trialConsumed);
    assert.equal(state.lineProgression.trialClassSteps, 1);
    assert.equal(state.story.flags[HOLDFAST.waitingFlag], undefined);
    assert.deepEqual(impacts, []);
  });
}
