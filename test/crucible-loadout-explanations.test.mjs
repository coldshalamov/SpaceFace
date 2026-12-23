import test from 'node:test';
import assert from 'node:assert/strict';
import { refitRowLines } from '../src/ui/screens/crucibleDraft.js';

for (const defId of ['wpn_bank_stream_m', 'wpn_concussion_cannon_m', 'mod_bank_shot', 'mod_repulsion_trap_s']) {
  test(`a fitted ${defId} keeps its authored explanation at the Bench`, () => {
    const row = refitRowLines({ slotIndex: 0, defId, spares: [] });
    assert.ok(row.description?.length >= 12, 'fitted name/Strip controls alone cannot explain this toy');
    assert.equal(row.contrast, null, 'the description does not invent a spare comparison');
  });
}
