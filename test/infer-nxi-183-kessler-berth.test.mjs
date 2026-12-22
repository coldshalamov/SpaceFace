// NXI-183 — the freight line names Kessler at Helios, an existing contact, on every first-hour route.
import test from 'node:test';
import assert from 'node:assert/strict';
import { STORY_ENTRY_CONTACT } from '../src/data/narrative.js';
import { primaryCommsForBeat } from '../src/story/campaign47a/embodiedDialogue.js';
import { generateContacts } from '../src/ui/station/barContacts.js';

test('Contract 47-A is Kessler at the Helios cargo desk', () => {
  assert.equal(STORY_ENTRY_CONTACT.contactId, 'kessler');
  assert.equal(STORY_ENTRY_CONTACT.stationId, 'station_helios');
  assert.deepEqual([...STORY_ENTRY_CONTACT.routes], ['trade', 'combat', 'salvage']);
  // PLAY-ONE-OPENER: Kessler speaks for himself when the rail hands over at the first dock.
  const line = primaryCommsForBeat(0);
  assert.equal(line.sender, 'KESSLER');
  const kessler = generateContacts('station_helios').find((row) => row.canonicalKey === 'kessler');
  assert.ok(kessler);
});
