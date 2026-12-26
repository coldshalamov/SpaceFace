import test from 'node:test';
import assert from 'node:assert/strict';
import { createGameState } from '../src/core/gameState.js';
import { createBus } from '../src/core/eventBus.js';
import { save } from '../src/save/saveSystem.js';

// FND:SAVE-S2 (f736857731): export reads only the stored campaign envelope — there is
// no sync/live export seam anymore, so a temporary run can never fabricate one.
function host(kind) {
  const owner = Object.create(save);
  owner.state = createGameState(301);
  if (kind === 'racing') owner._ephemeralRacing = true;
  else owner.state.run = { kind, phase: 'active' };
  owner.bus = createBus();
  owner.errors = [];
  owner.bus.on('save:error', receipt => owner.errors.push(receipt));
  owner.serialized = 0;
  owner.serialize = () => { owner.serialized++; return { data: { arena: true } }; };
  owner._serializeDataFrozenAsync = async () => { owner.serialized++; return { arena: true }; };
  owner._attachProfileToExport = json => json;
  owner.listSlots = async () => ({});
  owner._readCampaign = async () => ({ ok: false });
  return owner;
}

for (const kind of ['survival', 'lab', 'racing']) {
  test(`${kind} export cannot fabricate an Adventure save when the named slot is missing`, async () => {
    const owner = host(kind);
    assert.equal(await owner.exportSlotAsync('quick'), null);
    assert.equal(owner.serialized, 0, 'export never serializes the live temporary run');
  });
}

test('an existing Adventure envelope can still be exported during a temporary run', async () => {
  const owner = host('survival');
  const raw = JSON.stringify({ data: { campaign: true } });
  owner.listSlots = async () => ({ quick: { integrity: 'ok' } });
  owner._readCampaign = async () => ({ ok: true, text: raw });
  assert.equal(await owner.exportSlotAsync('quick'), raw);
  assert.equal(owner.serialized, 0);
  assert.deepEqual(owner.errors, []);
});

// The old live-capture supersede guards retired with the seam (SAVE-S2): export has no
// capture to cross, so a run transition during export cannot leak arena bytes into a
// campaign envelope — the stored-slot read simply misses and stays unserialized.
test('export never captures live state across a run transition', async () => {
  const owner = host('adventure');
  owner._runEpoch = 1;
  owner._restoreSequence = 1;
  owner._serializeDataFrozenAsync = async () => {
    owner._runEpoch++;
    owner._restoreSequence++;
    owner.state.run = { kind: 'survival', phase: 'active' };
    owner.serialized++;
    return { arena: true };
  };
  assert.equal(await owner.exportSlotAsync('quick'), null);
  assert.equal(owner.serialized, 0);
});
