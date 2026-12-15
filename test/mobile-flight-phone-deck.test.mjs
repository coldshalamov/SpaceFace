// Phone flight deck geometry (fh2-look-screens-sizes-flight-phone): every control >= 44px,
// >= 12px gaps, and the invisible DETAILS stretch whole inside its card. At 844x390 landscape
// the bench rects were: power arc gaps 4px, BOMB touching ROPE, MORE 10px from BOMB, the
// pinned wheel nodes 6px apart, the Gear tab 41px wide, and DETAILS (44px) clipped by the
// 29px-tall overflow-hidden tracker card (bench: OFF FRAME, INSET 5px floor 12px).
import test from 'node:test';
import assert from 'node:assert/strict';
import { MOBILE_CSS } from '../src/systems/mobile/mobileCssSource.js';
import { MOBILE_FLIGHT_LAYOUT_CSS } from '../src/ui/orrery/mobileFlightLayouts.js';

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

test('phone flight: compact never scales the powers arc or MORE below the 44px touch floor', () => {
  assert.doesNotMatch(MOBILE_CSS,
    /#sf-touch-overlay\[data-layout="compact"\] \.mf-arc\s*\{[^}]*transform:\s*scale/,
    'compact scales the action cluster, not the powers arc: scaling the arc put MORE at 70x40 and could shrink arc keys under 44');
  const edge = rule('#sf-touch-overlay .mf-edge');
  assert.match(edge, /height:\s*44px/, 'MORE stays 44px tall in every layout');
  assert.match(edge, /min-height:\s*44px/);
  const power = rule('#sf-touch-overlay .mf-power');
  assert.match(power, /min-width:\s*44px/, 'arc keys keep the 44px floor');
  assert.match(power, /min-height:\s*44px/);
});

test('phone flight: the open objective DETAILS sheet makes the doctrine tells yield until it closes', () => {
  assert.match(MOBILE_FLIGHT_LAYOUT_CSS,
    /#hud:has\(\.sf-mt-details:not\(\[hidden\]\)\) \.sf-tells\s*\{[^}]*visibility:\s*hidden!important/,
    'an open details sheet owns its corner; the FLYBY tell never paints over the sheet or Close');
});

test('phone flight: the pinned wheel panel keeps 12px node gaps and 44px tabs', () => {
  assert.match(rule('#sf-touch-overlay .mf-wheel[data-pinned="1"] .mf-nodes'), /gap:\s*12px/,
    'pinned wheel nodes are 12px apart, not 6px');
  assert.match(MOBILE_CSS, /\.mf-wheel\[data-pinned="1"\]\s+\.mf-tab\s*\{[^}]*min-width:\s*44px/,
    'every pinned tab is at least 44px wide (Gear measured 41px)');
  assert.match(MOBILE_CSS, /\.mf-wheel\[data-pinned="1"\]\s+\.mf-tab\s*\{[^}]*min-height:\s*44px/);
});

test('phone flight: in lefty MORE and DOCK ride the arc\'s inboard shoulder, clear of the objective card', () => {
  // In lefty the arc mirrors under the top-left objective card; pinning MORE/DOCK to the arc's
  // left edge sat them on the card (1950 px^2 at 844x390, 2663 px^2 at 667x375).
  const edge = MOBILE_CSS.match(/#sf-touch-overlay\[data-lefty="1"\] \.mf-edge\s*\{([^}]+)\}/)?.[1] || '';
  assert.match(edge, /left:\s*auto/, 'lefty MORE no longer pins to the arc left/card side');
  assert.match(edge, /right:\s*0/, 'lefty MORE anchors to the arc right (card\'s free) side');
  assert.match(edge, /top:\s*calc\(-44px \* var\(--mf-scale\)\)/, 'lefty MORE drops onto the shoulder clear of the centred top tell');
  assert.doesNotMatch(edge, /left:\s*0/, 'lefty MORE never sits over the objective card');
  const dock = MOBILE_CSS.match(/#sf-touch-overlay\[data-lefty="1"\] \.mf-dock\s*\{([^}]+)\}/)?.[1] || '';
  assert.match(dock, /left:\s*auto/);
  assert.match(dock, /right:\s*0/);
});

test('phone objective DETAILS: Close sits whole inside the sheet with a 12px inset and is not clipped by the tracker', () => {
  const panel = MOBILE_FLIGHT_LAYOUT_CSS.match(/#hud \.sf-mt-details:not\(\[hidden\]\)\s*\{([^}]+)\}/)?.[1] || '';
  assert.match(panel, /padding:\s*12px/, 'the details sheet keeps a 12px edge margin around Close');
  const close = [...MOBILE_FLIGHT_LAYOUT_CSS.matchAll(/#hud \.sf-mt-details-close\s*\{([^}]+)\}/g)].map((m) => m[1]).at(-1) || '';
  assert.match(close, /padding:\s*6px 12px/, 'Close text keeps a full 12px inset inside its button');
  assert.match(MOBILE_FLIGHT_LAYOUT_CSS,
    /\.sf-mission-tracker:has\(\.sf-mt-details:not\(\[hidden\]\)\)\s*\{[^}]*overflow:\s*visible/,
    'the open fixed details sheet is not clipped by the tracker card');
});

test('phone flight: every deck key wears one two-tone focus ring (bright Hand-hot inner ring over a dark void halo)', () => {
  const focus = rule('#sf-touch-overlay button:focus-visible');
  assert.match(focus, /outline:\s*2px solid var\(--mf-hand-hot\)!important/, 'bright inner ring uses the deck Hand-hot token');
  assert.match(focus, /outline-offset:\s*2px!important/);
  assert.match(focus, /box-shadow:\s*0 0 0 7px var\(--mf-void,#05070a\)!important/, 'dark void halo sits outside the bright ring');
  assert.match(MOBILE_CSS,
    /:is\(\.mf-power,\.mf-boost,\.mf-reverse,\.mf-mine,\.mf-node\):focus-visible::before\s*\{[^}]*border:7px solid var\(--mf-void/,
    'round keys paint the same dark halo as a square frame so the band corners clear 3:1');
  assert.doesNotMatch(MOBILE_CSS, /\.mf-power:focus-visible\s*\{/, 'no per-key focus colours');
});
