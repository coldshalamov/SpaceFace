// CX-138: the Swarm top-centre lane's measured foot, and the event plate that seats under it.
// The bench measures the live DOM; this pins the two contracts a refactor can silently undo:
// the foot is written only when its rounded value changes (no per-frame layout reads), and the
// plate's four top rules keep the max() seat. It also inventories the lane against the HUD content
// table: the Swarm layer owns these elements and no Adventure-only element is smuggled into it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { SWARM_HUD_LAYER_CSS, createSwarmHudLayer } from '../src/ui/swarmHudLayer.js';
import { takeSeat } from '../src/ui/hudSeat.js';
import { fakeDom } from './helpers/fake-dom.mjs';

const JUICE_SRC = readFileSync(new URL('../src/ui/swarmJuiceHud.js', import.meta.url), 'utf8');

const SEAT_114 = 'top:max(calc(114px + var(--sf-safe-inset-top, 0px)), calc(var(--sf-swhud-centre-foot, 0px) + 8px))';
const SEAT_118 = 'top:max(calc(118px + var(--sf-safe-inset-top, 0px)), calc(var(--sf-swhud-centre-foot, 0px) + 8px))';

function occurrences(haystack, needle) {
  let count = 0;
  for (let at = haystack.indexOf(needle); at !== -1; at = haystack.indexOf(needle, at + needle.length)) count += 1;
  return count;
}

function mountLayer() {
  const prevDoc = globalThis.document;
  const prevObserver = globalThis.ResizeObserver;
  const observers = [];
  globalThis.ResizeObserver = class {
    constructor(callback) { this.callback = callback; observers.push(this); }
    observe() {}
    disconnect() {}
  };
  const doc = fakeDom();
  doc.documentElement = doc.createElement('html');
  doc.body = doc.createElement('body');
  const hud = doc.createElement('div');
  hud.id = 'hud';
  hud.removeChild = (child) => { hud.children = (hud.children || []).filter((c) => c !== child); };
  doc.body.appendChild(hud);
  const getById = doc.getElementById;
  doc.getElementById = (id) => (id === 'hud' ? hud : getById(id));
  globalThis.document = doc;
  const writes = [];
  takeSeat('--sf-swhud-centre-foot', { style: { setProperty: (name, value) => writes.push(value), removeProperty() {} } });
  const layer = createSwarmHudLayer();
  return {
    layer, writes, observers,
    restore() {
      layer.destroy();
      globalThis.document = prevDoc;
      if (prevObserver === undefined) delete globalThis.ResizeObserver;
      else globalThis.ResizeObserver = prevObserver;
    },
  };
}

const VIEW = {
  visible: true, reduced: false, level: 3, xpFracQ: 0.4, xpFlashAt: -1, xpFlashing: false,
  levelRideText: '', banked: 0, pickText: '', pickPulsing: false, pickPulseAt: -1,
  bannerOwnsTop: false, subCallActive: false,
  bossVisible: false, bossKicker: '', bossName: '', bossPctText: '', bossFracQ: 1, bossAria: '', bossInst: '',
  roundKicker: 'ROUND 4', roundName: 'Mind the Gap', roundNum: '5', roundUnit: 'left', roundMode: 'fight',
  chainVisible: true, chainMult: '×2', chainCount: 18, chainLine: '', chainTier: 2,
  chainOverdrive: false, chainUrgency: '', chainDepleteQ: 0.8, chainAria: 'Chain ×2',
  scrapVal: 240, scrapText: '240', roomMultText: '', roomFlashAt: -1,
  castSig: '', guidanceText: '', guidanceWarn: false, twistText: '', heroCueText: '', heroCueState: '',
  modsText: '', deathText: '',
};

test('CX-138: the centre foot is published on change only, and a live event plate keeps its seat', () => {
  const fixture = mountLayer();
  const { layer, writes, observers } = fixture;
  try {
    layer.update({}, { ...VIEW });
    const centre = layer.dom.centre;
    let foot = 119;
    const brief = [];
    layer.dom.notes.style.setProperty = (name, value) => {
      if (name === '--sf-swhud-centre-foot') brief.push(value);
    };
    centre.getBoundingClientRect = () => ({ left: 524, top: 28, width: 233, height: 91, bottom: foot });

    assert.equal(observers.length, 1, 'the centre must be observed for resize/show/hide');
    observers[0].callback();
    assert.deepEqual(writes, ['119px'], 'first measure must publish the lane foot');
    assert.equal(layer.dom.chain.hidden, false, 'the chain chip is up in this view');

    observers[0].callback();
    assert.deepEqual(writes, ['119px'], 'an unchanged rounded foot must not write again');
    assert.deepEqual(brief, ['119px'], 'the tablet brief gets the same seat once, without relying on inheritance from a sibling');

    // A live plate or call freezes the seat: growing the lane must not shove it across the glass.
    layer.update({}, { ...VIEW, subCallActive: true, chainVisible: false });
    foot = 140;
    observers[0].callback();
    assert.deepEqual(writes, ['119px'], 'a resize under a live call must not move it');
    assert.equal(layer.dom.chain.hidden, true);

    // A live plate freezes the seat too.
    layer.update({}, { ...VIEW, bannerOwnsTop: true, chainVisible: false });
    observers[0].callback();
    assert.deepEqual(writes, ['119px'], 'a resize under a live plate must not move it');
    assert.equal(layer.dom.chain.hidden, true);

    // The plate leaves: the next plate seats on what is actually there.
    layer.update({}, { ...VIEW });
    assert.deepEqual(writes, ['119px', '140px'], 'the seat refreshes once the plate has left');
  } finally {
    fixture.restore();
  }
});

test('CX-138: every event-plate top rule seats below the measured lane foot, and the fallback holds', () => {
  assert.equal(occurrences(JUICE_SRC, SEAT_114), 2,
    'the two 114px plate seats must keep max(114px, centre foot + 8px)');
  assert.equal(occurrences(JUICE_SRC, SEAT_118), 2,
    'the two narrow-frame 118px plate seats must keep max(118px, centre foot + 8px)');
  assert.doesNotMatch(JUICE_SRC, /top:calc\(11[48]px \+ var\(--sf-safe-inset-top, 0px\)\);/,
    'no plate may go back to the fixed seat that landed on the chain chip');
  assert.match(SWARM_HUD_LAYER_CSS, /\.sf-swhud__centre \{/);
});

test('CX-138: the Swarm lane inventory is exactly the contract table, with no Adventure element', () => {
  const fixture = mountLayer();
  const { layer } = fixture;
  try {
    layer.update({}, { ...VIEW });
    const root = layer.dom.root;
    const classes = new Set();
    const walk = (node) => {
      for (const cls of String(node.className || '').split(/\s+/)) if (cls) classes.add(cls);
      for (const child of node.children || []) walk(child);
    };
    walk(root);
    // Top-centre: round plate + chain readout. Top-left: LV chip. Top-right: Scrap.
    for (const cls of ['sf-swhud__lv', 'sf-swhud__centre', 'sf-swhud__round', 'sf-swhud__chain',
      'sf-swhud__purse', 'sf-swhud__scrap-num']) {
      assert.ok(classes.has(cls), `the Swarm HUD must mount .${cls}`);
    }
    // Adventure's card lives in hud.js, not in the Swarm layer.
    for (const cls of ['sf-objectives', 'sf-nav-readout', 'orr-wallet']) {
      assert.ok(!classes.has(cls), `the Swarm layer must not own Adventure's .${cls}`);
    }
  } finally {
    fixture.restore();
  }
});
