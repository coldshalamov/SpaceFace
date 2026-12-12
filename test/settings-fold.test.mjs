// The Settings pane is a kit scrolling stack: the old JS fold (snapFold cutting the pane to a
// row bottom, nextFoldTop paging to row tops) is gone. FOLD_BAND remains only as the shared
// focus-clearance band. This test pins the deletion so the per-screen overflow patch cannot
// quietly return; paging and scrolling are covered by the live settings walk.
//
// Run: node --test test/settings-fold.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import * as layouts from '../src/ui/orrery/settingsLayouts.js';

test('no JS fold remains in the settings layouts', () => {
  assert.equal(layouts.snapFold, undefined);
  assert.equal(layouts.foldRows, undefined);
  assert.equal(layouts.foldHeight, undefined);
  assert.equal(layouts.nextFoldTop, undefined);
});

test('FOLD_BAND still names the focus-clearance band', () => {
  assert.equal(typeof layouts.FOLD_BAND, 'number');
  assert.ok(layouts.FOLD_BAND > 0);
});
