// The Rope never refuses a loose body, whatever its spawner calls it: weight decides who moves.
import assert from 'node:assert/strict';
import test from 'node:test';
import { scalarHitToDamagePacket } from '../src/combat/damage.js';
import { heliosRun } from './helpers/heliosHaulRun.mjs';

test('F ropes every kind of loose body the world spawns, and the line drags it', async t => {
  const h = await heliosRun(t);
  h.fly(h.at(-6000, -6000));
  const refused = [];
  for (const type of ['prop', 'cargo', 'debris', 'cargo_pod', 'pod', 'rock', 'container', 'machine', 'a_kind_nobody_has_written_yet']) {
    const p = h.pilot();
    const body = h.runtime.spawn({ type, pos: { x: p.pos.x + 90, z: p.pos.z + 10 }, vel: { x: 0, z: 0 }, radius: 7, mass: 20,
      physicsBody: { mass: 20 }, data: {} });
    h.step(3);
    h.rope(body);
    if (h.state.player.tether?.targetId !== body.id) { refused.push(type); continue; }
    h.put(p, p.pos, { x: -90, z: 0 });
    h.step(60);
    // What you tow stops shots meant for you. One of them must not end the tow.
    const shot = h.system('heldShield').helpers.routeCombatDamage({ attackerId: null, targetId: body.id,
      packet: { ...scalarHitToDamagePacket({ damage: 12, pos: body.pos }), flags: { allowAnyTarget: true } },
      origin: { kind: 'held_shield', id: body.id } });
    if (!(shot.hullDamage > 0) || body.alive === false) refused.push(`${type} broke on one shot (${shot.hullDamage})`);
    if (!(body.vel.x < -5)) refused.push(`${type} did not follow (${body.vel.x.toFixed(1)})`);
    h.rope(body);
    assert.ok(!h.state.player.tether?.active, `F lets the ${type} go`);
    h.put(p, p.pos);
    body.alive = false;
    h.step(20);
  }
  assert.deepEqual(refused, []);
});
