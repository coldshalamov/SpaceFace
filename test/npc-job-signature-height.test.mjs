import test from 'node:test';
import assert from 'node:assert/strict';
import { createNpcJobSignatureMethods } from '../src/render/vfx/npcJobSignatureMethods.js';
import { NPC_JOB_SIGNATURE_PROFILES, NPC_JOB_REACTION } from '../src/render/npcJobSignatureVfx.js';

function fixture() {
  const lines = [], actor = { id: 1, pos: { x: 0, z: 0 }, radius: 10 };
  const target = { id: 2, pos: { x: 50, z: 0 }, radius: 6 };
  const slot = { elapsed: .52, reactionT: .8, frame: { dirX: 1, dirZ: 0, normalX: 0, normalZ: 1,
    sweepAngle: .7, chatter: .1, beat: 0 } };
  const owner = {
    ...createNpcJobSignatureMethods({ SPR_FLASH: 0, SPR_RING: 2, SPR_PUFF: 1 }),
    state: { playerId: 2 }, _ent: () => target, _npcJobWorkTarget: () => target,
    _npcJobContactTarget: () => target, _npcPirateInterceptTarget: () => target,
    _spawnStationSideEventStreak(...args) { lines.push(args); return 1; },
    _spawnSprite(sprite, ...args) { lines.push(args); return true; },
  };
  return { lines, actor, target, slot, owner };
}

test('every working light and stranger reaction translates with the ship without changing its cadence', () => {
  const { lines, actor, target, slot, owner } = fixture();
  for (const reduced of [false, true]) {
    function sample(y) {
      actor.pos.y = target.pos.y = y;
      lines.length = 0;
      for (const profile of Object.values(NPC_JOB_SIGNATURE_PROFILES)) {
        owner._emitNpcJobSignature(slot, profile, actor, { phase: 'work' }, reduced);
      }
      for (const reaction of Object.values(NPC_JOB_REACTION)) {
        slot.reaction = reaction;
        owner._emitNpcJobReaction(slot, actor, reduced);
      }
      return lines.slice();
    }
    const flat = sample(undefined);
    assert.ok(flat.length > 20);
    assert.deepEqual(sample(0), flat);
    for (const height of [-12, 18]) {
      const raised = sample(height);
      assert.equal(raised.length, flat.length);
      raised.forEach((a,i) => assert.ok(Math.abs(a[1] - flat[i][1] - height) < 1e-9));
    }
  }
});

test('angled job streaks meet their real return marks and the cutter sheds spall at the far end', () => {
  const { lines, actor, target, slot, owner } = fixture();
  actor.pos.y = -12;
  target.pos.y = 8;
  function endpoints(start, end) {
    const [, y,,,, length,,,,,,, axisY] = lines[0];
    assert.ok(Math.abs(y - length * axisY / 2 - start) < 1e-9);
    assert.ok(Math.abs(y + length * axisY / 2 - end) < 1e-9);
  }
  for (const [kind, count] of [['pirate',4], ['patrol',2], ['miner',3], ['salvor',3]]) {
    lines.length = 0;
    owner._emitNpcJobContact(slot, { cadenceHz: 1 }, actor, { kind, phase: kind === 'patrol' ? 'hold' : 'work' }, false);
    assert.equal(lines.length, count);
    endpoints(-8.2, 11.8);
    assert.equal(lines[1][1], 11.8);
  }
  lines.length = 0;
  owner._emitNpcJobSignature(slot, NPC_JOB_SIGNATURE_PROFILES.blind_cone, actor, { kind: 'miner', phase: 'work' }, false);
  endpoints(-11.6, 8.4);
  assert.deepEqual(lines.slice(1).map(row => row[1]), [8.36, 8.42, -11.5]);
});
