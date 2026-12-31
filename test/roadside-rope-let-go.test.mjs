// A Rope that was let go stays in the book for a while, marked broken. Roadside scenes used to read that as still held:
// a ship you had roped once never flew again, and a bus stop counted you aboard after you had let go.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import test from 'node:test';
import { inPilotsHands, playerAttached } from '../src/systems/plantSupport.js';

const held = (state) => {
  const body = { id: 7, data: {}, pos: { x: 0, z: 0 } };
  const world = { playerId: 1, simTime: 50, combat: { attachments: { byId: { a: { ownerId: 1, targetId: 7, state } } } } };
  return { body, world };
};

test('a body is in the pilot’s hands while the Rope is on it, and not after', () => {
  const on = held('active');
  assert.equal(playerAttached(on.world, on.body), true);
  assert.equal(inPilotsHands(on.world, on.body, 50), true);
  const off = held('broken');
  assert.equal(playerAttached(off.world, off.body), false);
  assert.equal(inPilotsHands(off.world, off.body, 50), false);
});

test('no roadside scene reads the Rope book without asking whether the Rope is live', () => {
  const dir = new URL('../src/systems/plants/', import.meta.url);
  const careless = [];
  for (const file of readdirSync(dir)) {
    if (!file.endsWith('.js')) continue;
    const source = readFileSync(new URL(file, dir), 'utf8');
    if (!/attachments\??\.byId/.test(source)) continue;
    // passageWork reads its own line by its id, for its length.
    if (!/liveLink\(|\.state === 'active'/.test(source) && file !== 'passageWork.js') careless.push(file);
  }
  assert.deepEqual(careless, []);
});
