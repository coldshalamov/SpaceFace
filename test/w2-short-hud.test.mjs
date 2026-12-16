// W-2 2026-12-06: below 600 px of window height the desktop flight HUD switches to one compact layout
// (hudSize.js HUD_SIZE_STEPS -> visorHudSkin.js / visorInstruments.js CSS). No label ellipsizes anywhere in
// that stylesheet, the verb rail drops its words but every verb button keeps an accessible name, and text
// keeps the 14 px floor.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  HUD_SIZE_STEPS, HUD_COMPACT_MAX_HEIGHT, HUD_COMPACT_TIGHT_MAX_HEIGHT, HUD_TEXT_FLOOR_PX, hudCompactLevel,
} from '../src/ui/hudSize.js';
import { VISOR_HUD_CSS } from '../src/ui/orrery/visorHudSkin.js';
import { VISOR_INSTRUMENTS_CSS } from '../src/ui/orrery/visorInstruments.js';
import { mountOrreryCluster } from '../src/ui/orrery/hudAdapter.js';
import { previewOrdnanceState } from './fixtures/previewOrdnanceState.mjs';
import { fakeDom, findAll } from './helpers/fake-dom.mjs';
import { enableHtmlMarkup } from './helpers/fake-dom-markup.mjs';

test('W-2 2026-12-06: the compact step exists below 600 px tall, and only there', () => {
  assert.equal(HUD_COMPACT_MAX_HEIGHT, 599);
  assert.ok(HUD_SIZE_STEPS.some((step) => step.compact === 1 && step.maxHeight === 599), 'one step switches the compact layout on');
  assert.equal(hudCompactLevel(1280, 720), 0, '720p is unchanged');
  assert.equal(hudCompactLevel(1920, 1080), 0, '1080p is unchanged');
  assert.equal(hudCompactLevel(1024, 600), 0);
  assert.equal(hudCompactLevel(1024, 599), 1);
  assert.equal(hudCompactLevel(1280, 460), 1);
  assert.equal(hudCompactLevel(844, 390), 2);
  assert.equal(hudCompactLevel(844, HUD_COMPACT_TIGHT_MAX_HEIGHT + 1), 1);
  assert.match(VISOR_HUD_CSS, /@media \(max-height:599px\) \{ body\[data-hud-skin="orrery"\] #hud \{ --sf-hud-compact:1; \}/, 'the generated step table emits the compact level');
  assert.match(VISOR_HUD_CSS, /@media \(max-height:419px\) \{ body\[data-hud-skin="orrery"\] #hud \{ --sf-hud-compact:2; \}/);
});

test('W-2 2026-12-06: no ellipsis anywhere in the generated flight HUD stylesheet', () => {
  assert.doesNotMatch(VISOR_HUD_CSS, /ellipsis/);
  assert.doesNotMatch(VISOR_INSTRUMENTS_CSS, /ellipsis/);
});

test('W-2 2026-12-06: the compact rail hides the verb words by rule and keeps the 14 px text floor', () => {
  const compact = VISOR_INSTRUMENTS_CSS.slice(VISOR_INSTRUMENTS_CSS.indexOf(`@media (max-height:${HUD_COMPACT_MAX_HEIGHT}px)`));
  assert.match(compact, /\.orr-cluster__key \.orr-cluster__keyword \{ display:none; \}/);
  // every font-size the compact block sets is at the floor or above
  const sizes = [...compact.matchAll(/font-size:\s*(\d+(?:\.\d+)?)px/g)].map((m) => Number(m[1]));
  assert.ok(sizes.every((px) => px >= HUD_TEXT_FLOOR_PX), `compact font sizes ${sizes}`);
  // The rail's type is the HUD text tier (hudSize floors it at 14 px and grows it for large text);
  // compacting shrinks geometry and never overrides the type.
  assert.match(VISOR_INSTRUMENTS_CSS, /--visor-type:var\(--sf-hud-fs-label,14px\)/);
  assert.doesNotMatch(compact, /--visor-type\s*:/);
});

function installDom() {
  const previous = globalThis.document;
  const doc = enableHtmlMarkup(fakeDom());
  const create = doc.createElement;
  doc.createElement = (tag) => {
    const node = create(tag);
    node.remove = () => {
      if (node.parentNode) node.parentNode.children = node.parentNode.children.filter((child) => child !== node);
      node.parentNode = null;
    };
    return node;
  };
  doc.createElementNS = (_, tag) => doc.createElement(tag);
  doc.documentElement = doc.createElement('html');
  doc.body = doc.createElement('body');
  globalThis.document = doc;
  return { doc, restore() { globalThis.document = previous; } };
}

test('W-2 2026-12-06: every verb button keeps an accessible name and a tip when its words are hidden', () => {
  const t = installDom();
  let mounted;
  try {
    const state = previewOrdnanceState();
    state.entities.get(1).data.defId = 'ship_kestrel';
    const root = t.doc.createElement('div');
    mounted = mountOrreryCluster(root, state, {});
    mounted.update(state, state.entities.get(state.playerId), true);
    const buttons = findAll(root, (n) => n.getAttribute && n.getAttribute('role') === 'button' && /\borr-cluster__key\b/.test(n.className));
    assert.ok(buttons.length >= 5, 'the five powers are on the rail');
    for (const button of buttons) {
      const name = button.getAttribute('aria-label');
      assert.ok(name && name.trim().length > 2, `socket ${button.getAttribute('data-group') || button.getAttribute('data-slot')} has an accessible name`);
      assert.ok(button.getAttribute('data-why'), 'and its tip');
    }
  } finally { mounted?.dispose(); t.restore(); }
});
