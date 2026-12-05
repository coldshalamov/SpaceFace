import assert from 'node:assert/strict';
import { test } from 'node:test';

import { RUN_OVER_CSS } from '../src/ui/orrery/crucibleResultsLayouts.js';

test('the Run Over actions stay docked while the report scrolls', () => {
  assert.match(RUN_OVER_CSS,
    /\.sf-runover__foot \{ position:sticky; bottom:0; z-index:1; flex-shrink:0;/,
    'Again stays visible when the arcade board makes the plate scroll');
});
