import test from 'node:test';
import assert from 'node:assert/strict';
import { updateSwarmWarden } from '../src/ai/swarmSpecialistRuntime.js';
import { movementForActivity } from '../src/ai/doctrine.js';
import { openRound } from './helpers/swarm-pressure.mjs';

for (const last of ['warden_escort', 'lancer_sniper']) {
  test('the last pair fights to resolution with ' + last + ' surviving', t => {
    const h = openRound({ wave: 11, prepare(plan) {
      // Exercise the last two seats with the real battery's arrival spec.
      // 6dd106df89: round eleven also schedules a held-back closer Warden on the
      // front gate at tick 0 (atOwedLeft) — it is not part of this last pair.
      plan.schedule = plan.schedule.filter(e => e.gateGroup === 'front' && e.atTick === 0 && e.atOwedLeft == null)
        .map(e => ({ ...e, count: 1 }));
      plan.swarm.killTarget = 2;
    } });
    t.after(h.dispose);
    const guard = h.live().find(e => e.data.lootTableId === 'warden_escort');
    const gun = h.live().find(e => e.data.lootTableId === 'lancer_sniper');
    assert.equal(updateSwarmWarden(h.state, guard, 'screen_hold', 0, 0, false)?.targetId, gun.id);
    const survivor = last === 'warden_escort' ? guard : gun;
    h.kill(survivor === gun ? guard : gun);
    const start = { ...survivor.pos };
    h.step();
    assert.equal(h.clears.length, 0);
    if (survivor === guard) {
      const { ai, swarmSpecialist } = guard.data;
      assert.equal(swarmSpecialist.targetId, null);
      assert.equal(swarmSpecialist.wardCandidateId, null);
      assert.equal(ai.activity.targetId, h.pilot.id);
      assert.equal(ai.combatDoctrineId, 'brawler_commit');
      const move = movementForActivity({ kind: 'hold' }, ai.activity,
        { formation: {}, objective: { kind: 'focus', targetId: h.pilot.id } }, v => v);
      assert.equal(move.hunt, true);
      assert.deepEqual({ ...guard.pos }, start, 'the pass starts from its actual position');
    }
    h.kill(survivor);
    h.step();
    assert.equal(h.clears.length, 1);
    assert.equal(h.clears[0].killed, 2);
  });
}
