// UI-DECLUTTER-1: the visor layout's line-weight chip names its owner.
// A bare "Heavy" floating above an invisible tether read as a stray word; "Line · Heavy" reads
// as the tether's own instrument.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { weightReadoutText } from '../src/ui/orrery/flightCluster.js';

test('the weight chip names the Line in the visor layout', () => {
  assert.equal(weightReadoutText('Heavy', true), 'Line · Heavy');
  assert.equal(weightReadoutText('Light', true), 'Line · Light');
  assert.equal(weightReadoutText('Heavy', false), 'Heavy', 'the ORRERY layout keeps the bare word');
  assert.equal(weightReadoutText('', true), '', 'no tether weight prints nothing');
});
