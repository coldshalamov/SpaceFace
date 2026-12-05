import assert from 'node:assert/strict';
import { test } from 'node:test';

import { RUN_OVER_CSS } from '../src/ui/orrery/crucibleResultsLayouts.js';

test('the Run Over actions stay docked while the report scrolls', () => {
  assert.match(RUN_OVER_CSS,
    /\.sf-runover__foot \{ position:sticky; bottom:0; z-index:1; flex-shrink:0;/,
    'Again stays visible when the arcade board makes the plate scroll');
});

test('the initials actions share the input row instead of falling under the sticky foot', () => {
  assert.match(RUN_OVER_CSS,
    /\.sf-cabinet-entry \{[^}]*display:flex; flex-wrap:wrap; align-items:center;/,
    'the cabinet band lays its first line out horizontally');
  assert.match(RUN_OVER_CSS,
    /\.sf-cabinet-entry label \{ flex:1 1 auto;[^}]*margin:0;/,
    'the input helper shares the action row');
  assert.match(RUN_OVER_CSS,
    /\.sf-cabinet-entry \.k-words \{ flex:0 0 auto;[^}]*margin:0;/,
    'Save initials and Skip do not spend a second row below the input');
});
