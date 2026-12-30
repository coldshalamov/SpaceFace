// Two roadside stories told with nothing but the real Rope and the ship's own thrust, across one gate.
import assert from 'node:assert/strict';
import test from 'node:test';
import { scalarHitToDamagePacket } from '../src/combat/damage.js';
import { flightKeyDownDescriptor } from '../src/core/inputCapture.js';
import { J13_BORROWED_SETTLED, J13_BORROWED_TUNING as BORROWED } from '../src/systems/plants/jobBorrowedAccordingToYou.js';
import { PL57_FRIDGE_MOVED_EVENT, fridgeSpawnPos } from '../src/systems/plants/pl11TheFridge.js';
import { heliosRun } from './helpers/heliosHaulRun.mjs';

async function found(h, mark) {
  for (let i = 0; i < 200; i++) {
    const body = h.state.entityList.find(e => e.alive !== false && e.data?.[mark] === true);
    if (body) return body;
    h.step(5);
    await new Promise(done => setTimeout(done, 5));
  }
  assert.fail(`${mark} never turned up`);
}

test('the fridge follows you through a gate, and the cradle comes home on your line', async t => {
  const h = await heliosRun(t);
  const { state, bus } = h;
  const moved = [], settled = [];
  bus.on(PL57_FRIDGE_MOVED_EVENT, p => moved.push(p.sectorId));
  bus.on(J13_BORROWED_SETTLED, p => settled.push(p.method));

  h.system('world').enterSector('sector_ceres_belt', {});
  const near = fridgeSpawnPos(state.meta.seed, 'sector_ceres_belt');
  h.fly({ x: near.x + 80, z: near.z });
  const fridge = await found(h, 'isTheFridge');
  h.fly({ x: fridge.pos.x + 70, z: fridge.pos.z });
  h.rope(fridge);
  assert.equal(state.player.tether?.targetId, fridge.id, 'F ropes the fridge');
  h.system('heldShield').helpers.routeCombatDamage({ attackerId: null, targetId: fridge.id,
    packet: { ...scalarHitToDamagePacket({ damage: 5000, pos: fridge.pos }), flags: { allowAnyTarget: true } },
    origin: { kind: 'held_shield', id: fridge.id } });
  assert.equal(fridge.alive, true, 'nothing breaks the fridge');
  h.system('world').enterSector('sector_helios_prime', { fromJump: true, via: 'gate', placePlayer: true });
  h.step(10);
  assert.deepEqual(moved, ['sector_helios_prime']);
  h.rope(fridge); // let it go

  h.fly({ x: BORROWED.anchor.x - 100, z: BORROWED.anchor.z - 60 });
  const cradle = await found(h, 'jobCradle');
  const home = Math.atan2(BORROWED.crescent.z - cradle.pos.z, BORROWED.crescent.x - cradle.pos.x);
  h.system('world').relocatePlayerInSector({ x: cradle.pos.x + Math.cos(home) * 70, z: cradle.pos.z + Math.sin(home) * 70,
    heading: home }, { reason: 'test' });
  h.step(2);
  h.rope(cradle);
  assert.equal(state.player.tether?.targetId, cradle.id, 'F ropes the cradle while Tolliver still tows it');
  h.system('input').ingestLaneDomEvent(flightKeyDownDescriptor(state, { code: 'KeyW' }, () => ({})));
  for (let i = 0; i < 60 * 20 && !settled.length; i++) h.step();
  assert.deepEqual(settled, ['cut_and_caught'], 'pulled off his line and home');
});
