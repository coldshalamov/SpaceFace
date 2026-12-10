// Phone flight deck geometry (fh2-look-screens-sizes-flight-phone): every control >= 44px,
// >= 12px gaps, and the invisible DETAILS stretch whole inside its card. At 844x390 landscape
// the bench rects were: power arc gaps 4px, BOMB touching ROPE, MORE 10px from BOMB, the
// pinned wheel nodes 6px apart, the Gear tab 41px wide, and DETAILS (44px) clipped by the
// 29px-tall overflow-hidden tracker card (bench: OFF FRAME, INSET 5px floor 12px).
import test from 'node:test';
import assert from 'node:assert/strict';
import { MOBILE_CSS } from '../src/systems/mobile/mobileCssSource.js';

const rule = (selector) => {
  const at = MOBILE_CSS.indexOf(selector);
  assert.ok(at >= 0, `mobile CSS must declare ${selector}`);
  return MOBILE_CSS.slice(at + selector.length).match(/^\s*\{([^}]+)\}/)?.[1] || '';
};

test('phone flight: the inert desktop-rail lead rule is gone (the rail is hidden on phones)', () => {
  assert.doesNotMatch(MOBILE_CSS, /\.sf-pslot\[data-rail-lead="1"\]\s*\{[^}]*min-width:\s*56px/,
    'no 56px .sf-pslot[data-rail-lead] rule may size a control the phone never shows');
});

test('phone flight: the powers arc keeps a 12px gap, also on short landscape screens', () => {
  assert.match(rule('#sf-touch-overlay .mf-arc'), /gap:\s*calc\(12px \* var\(--mf-scale\)\)/,
    'arc gap is the deck minimum, not 4px');
  const short = MOBILE_CSS.slice(MOBILE_CSS.indexOf('@media (max-height:400px) and (orientation:landscape)'));
  assert.match(short, /\.mf-arc\s*\{[^}]*gap:\s*calc\(12px/, 'the short-landscape arc keeps the 12px gap');
  assert.match(short, /\.mf-arc\s*\{[^}]*bottom:\s*calc\(208px/, 'the short arc rises so BOMB clears ROPE by 12px+');
  assert.match(short, /\.mf-edge\s*\{[^}]*top:\s*calc\(-52px/, 'MORE keeps its full offset from the arc row');
  assert.match(short, /\.mf-tether\s*\{[^}]*bottom:\s*calc\(88px/, 'ROPE drops 8px: clear of BOMB, still clear of GUN');
});

test('phone flight: the tracker card is 44px tall with 12px padding, so DETAILS is not clipped', () => {
  const tracker = rule('html:root[data-sf-mobile="1"][data-sf-mobile-flight="1"] body #hud#hud .sf-leftcontext > .sf-mission-tracker');
  assert.match(tracker, /padding:\s*12px!important/, 'objective text sits 12px inside its card');
  assert.match(tracker, /min-height:\s*46px!important/, 'the card (44px + its border) holds the 44px DETAILS stretch whole');
  assert.match(tracker, /margin-top:\s*11px!important/, 'the card clears the status strip by the 12px gap');
});

test('phone flight: the pinned wheel panel keeps 12px node gaps and 44px tabs', () => {
  assert.match(rule('#sf-touch-overlay .mf-wheel[data-pinned="1"] .mf-nodes'), /gap:\s*12px/,
    'pinned wheel nodes are 12px apart, not 6px');
  assert.match(MOBILE_CSS, /\.mf-wheel\[data-pinned="1"\]\s+\.mf-tab\s*\{[^}]*min-width:\s*44px/,
    'every pinned tab is at least 44px wide (Gear measured 41px)');
  assert.match(MOBILE_CSS, /\.mf-wheel\[data-pinned="1"\]\s+\.mf-tab\s*\{[^}]*min-height:\s*44px/);
});
