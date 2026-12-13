// fh2-x-hud-rope-and-radar-tidy — the Line Ratchet's arrival plays on the live mount.
//
// The flight HUD mounts the cluster and calls arrive() before the first frame that carries the
// progression bag (hudAdapter: cluster.arrive() at mount, then cluster.update(model) per frame,
// and the worker view mirrors state.lineProgression a frame or two later). The pawl's run-up must
// still play once the real reading lands, the first real reading must seat without a class-up
// ring, and reduced motion seats it still.
//
// Run: node --test test/line-ratchet-arrival.test.mjs

import assert from 'node:assert/strict';
import test from 'node:test';

import { installDom } from './helpers/hud-fake-dom.mjs';
import { pumpUiFrame } from '../src/ui/uiFrameClock.js';
import { createLineRatchet, LINE_RATCHET, lineRatchetRead } from '../src/ui/orrery/lineRatchet.js';

const BAG_II = Object.freeze({ classIndex: 2, tonnageLoggedT: 7_500 });

function find(node, cls) {
  if (!node) return null;
  if (node.classList && node.classList.contains(cls)) return node;
  for (const child of node.children || []) {
    const hit = find(child, cls);
    if (hit) return hit;
  }
  return null;
}

function pawlAngle(el) {
  const m = /rotate\((-?[\d.]+)/.exec(find(el, 'orr-ratchet__pawlg').getAttribute('transform') || '');
  return m ? Number(m[1]) : null;
}

const toothAngle = (n) => -LINE_RATCHET.sweep / 2 + n * (LINE_RATCHET.sweep / LINE_RATCHET.teeth);

function mount() {
  const dom = installDom();
  const ratchet = createLineRatchet({ visor: true });
  const clicks = [];
  const rings = [];
  find(ratchet.el, 'orr-ratchet__pawl').animate = () => { clicks.push(1); return {}; };
  find(ratchet.el, 'orr-ratchet__pulse').animate = () => { rings.push(1); return {}; };
  find(ratchet.el, 'orr-ratchet__numeral').animate = () => ({});
  let now = 1000;
  const pump = (frames) => { for (let i = 0; i < frames; i += 1) { now += 1000 / 60; pumpUiFrame(now); } };
  return { dom, ratchet, clicks, rings, pump };
}

test('the arrival run-up waits for the first real reading, then clicks the pawl up onto it', () => {
  const m = mount();
  try {
    const teeth = lineRatchetRead(BAG_II).teeth;
    assert.ok(teeth > 1, 'the seeded class has teeth to wind');
    // Live order: arrive at mount, a first frame without the bag, then the bag.
    m.ratchet.arrive();
    m.ratchet.update({ line: null });
    m.pump(2);
    assert.equal(m.clicks.length, 0, 'nothing runs up before a real reading');
    m.ratchet.update({ line: BAG_II });
    m.pump(1);
    const early = pawlAngle(m.ratchet.el);
    assert.ok(early < toothAngle(teeth) - 1, `the pawl starts its run from the first tooth (at ${early}°)`);
    m.pump(240);
    assert.ok(Math.abs(pawlAngle(m.ratchet.el) - toothAngle(teeth)) < 0.2, 'and settles on the real reading');
    assert.ok(m.clicks.length >= teeth - 1, `one escapement click per tooth passed (${m.clicks.length})`);
    assert.equal(m.rings.length, 0, 'seating the first real reading throws no class-up ring');
  } finally {
    m.ratchet.dispose();
    m.dom.restore();
  }
});

test('a later class-up between two real readings still throws its ring', () => {
  const m = mount();
  try {
    m.ratchet.update({ line: null });
    m.ratchet.update({ line: BAG_II });
    assert.equal(m.rings.length, 0, 'class I placeholder then the real class II: no ring at spawn');
    m.ratchet.update({ line: { classIndex: 3, tonnageLoggedT: 13_000 } });
    assert.equal(m.rings.length, 1, 'a real class-up rings once');
  } finally {
    m.ratchet.dispose();
    m.dom.restore();
  }
});

test('reduced motion seats the reading with no run-up', () => {
  const m = mount();
  try {
    globalThis.document.documentElement.classList.add('sf-reduce-motion');
    m.ratchet.arrive();
    m.ratchet.update({ line: BAG_II });
    m.pump(5);
    assert.equal(m.clicks.length, 0);
    assert.ok(Math.abs(pawlAngle(m.ratchet.el) - toothAngle(lineRatchetRead(BAG_II).teeth)) < 0.2);
  } finally {
    m.ratchet.dispose();
    m.dom.restore();
  }
});
