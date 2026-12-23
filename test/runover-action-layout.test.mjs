import assert from 'node:assert/strict';
import { test } from 'node:test';
import { RUN_OVER_CSS } from '../src/ui/orrery/crucibleResultsLayouts.js';

test('the verdict and Again stay outside the flexible facts area on short glass', () => {
  const sheet = RUN_OVER_CSS.match(/\.sf-runover__plate \{[^}]+\}/)[0];
  assert.match(sheet, /flex-direction:column/);
  assert.doesNotMatch(sheet, /overflow:\s*(auto|scroll)/);
  assert.match(RUN_OVER_CSS, /\.sf-runover__facts \{[^}]*min-height:0[^}]*overflow:auto/);
  assert.match(RUN_OVER_CSS, /\.sf-runover__foot \{[^}]*order:5/);
});

test('initials, Save and the local scores share a single line at landscape widths', () => {
  assert.match(RUN_OVER_CSS, /\.sf-cabinet-entry,[^{]*\.sf-cabinet-board,[^{]*\.k-words \{[^}]*flex-wrap:nowrap/);
  assert.match(RUN_OVER_CSS, /\.sf-cabinet-board \{[^}]*margin-left:auto/);
});
