// SHIFT-40 — broken-shield glyph when shields are depleted.
//
// The words already existed: targetConditionReadout stamps SHIELD DOWN only on a shielded
// hull whose live shield is at/below zero, never on an unshielded one. What was missing was
// the mark. These tests drive that real reader into the real target panel (mounted through
// test/helpers/infInstrumentScenario.mjs, the shipped card over a minimal DOM) and read the
// glyph span back: filled with the broken-shield glyph only while condition.shieldDown
// holds, empty for a shielded-up hull and for an unshielded hull — no recharge promise,
// no stale mark after a recharge or a target switch.
import assert from 'node:assert/strict';
import test from 'node:test';

import { glyphSvg, hasGlyph } from '../src/ui/glyphs.js';
import { targetConditionReadout } from '../src/ui/targetCondition.js';
import { targetFrameHtml } from '../src/ui/views/targetFrame.js';
import { instrumentScenario, mountInstrumentCard } from './helpers/infInstrumentScenario.mjs';

test('SHIFT-40: the broken shield is in the shared glyph set and reads apart from its neighbours', () => {
  assert.equal(hasGlyph('shield_down'), true, 'shield_down is in the shared set');
  const paths = [...glyphSvg('shield_down', 11).matchAll(/<path [^>]*?d="([^"]+)"/g)].map((m) => m[1]);
  assert.equal(paths.length, 2, 'shield outline plus one crack stroke');
  assert.match(paths[0], /Z$/, 'the shield outline is closed');
  assert.doesNotMatch(paths[1], /Z$/, 'the crack is an open stroke, not a second outline');
  assert.ok((paths[1].match(/-?\d*\.?\d+/g) || []).length >= 8,
    'the crack zigzags through at least four points (three segments) down the shield face');
  assert.notEqual(glyphSvg('shield_down', 11), glyphSvg('rep', 11),
    'the crack reads apart from the intact reputation shield at panel size');
  assert.notEqual(glyphSvg('shield_down', 11), glyphSvg('unknown', 11),
    'not the missing-glyph fallback');
  assert.notEqual(glyphSvg('shield_down', 11), glyphSvg('component', 11),
    'not the hexagon component mark');
});

test('SHIFT-40: the frame gives the condition row a glyph span ahead of its text span', () => {
  const html = targetFrameHtml();
  const row = html.match(/<div class="sf-target__condition[^>]*>([\s\S]*?)<\/div>/);
  assert.ok(row, 'the condition row exists in the shipped frame');
  assert.match(row[1], /<span data-glyph aria-hidden="true"><\/span><span data-txt><\/span>/,
    'an empty glyph slot precedes the words, ready for the panel to fill');
});

function spawnHull(h, x, { shield, shieldMax }) {
  const hull = h.sim.spawn({
    type: 'ship', team: 1, factionId: 'faction_reach', pos: { x, z: 0 },
    hull: 100, hullMax: 100, mass: 80,
    data: { name: 'Reach Cutter', ai: {}, intent: {} },
  });
  hull.shield = shield;
  hull.shieldMax = shieldMax;
  return hull;
}

function conditionParts(card) {
  const row = card.el.querySelector('.sf-target__condition');
  assert.ok(row, 'mounted panel carries the condition row');
  const glyph = row.querySelector('[data-glyph]');
  const txt = row.querySelector('[data-txt]');
  assert.ok(glyph, 'condition row carries the glyph span');
  assert.ok(txt, 'condition row carries the text span');
  return { row, glyph, txt };
}

function drawnGlyphPaths(glyphSpan) {
  const svg = glyphSpan.firstChild;
  assert.ok(svg, 'glyph span is filled');
  assert.equal(String(svg.tagName).toLowerCase(), 'svg', 'the fill is glyph markup');
  return svg.children.map((child) => child.getAttribute('d'));
}

const expectedGlyphPaths = () =>
  [...glyphSvg('shield_down', 11).matchAll(/<path [^>]*?d="([^"]+)"/g)].map((m) => m[1]);

function refresh(card) {
  card.update({ slow: true });
}

test('SHIFT-40: a depleted shielded hull shows the broken-shield glyph beside SHIELD DOWN, and a recharge clears it', () => {
  const h = instrumentScenario();
  try {
    const hull = spawnHull(h, 120, { shield: 0, shieldMax: 40 });
    h.state.player.targetId = hull.id;
    const card = mountInstrumentCard(h);
    const { row, glyph, txt } = conditionParts(card);

    // The real reader derives the fact from the live shield fields.
    let readout = targetConditionReadout(h.state, hull);
    assert.equal(readout?.shieldDown, true, 'shieldMax 40 at shield 0 is shield-down');
    assert.match(readout.text, /SHIELD DOWN/);

    refresh(card);
    assert.deepEqual(drawnGlyphPaths(glyph), expectedGlyphPaths(),
      'the panel fills the glyph span with the broken-shield glyph');
    assert.match(txt.textContent, /SHIELD DOWN/, 'the existing words stay beside the glyph');
    assert.equal(row.style.display, 'block', 'the condition row shows');

    // Recharge: the reader lifts the fact and the panel must not leave a stale mark.
    hull.shield = 40;
    readout = targetConditionReadout(h.state, hull);
    assert.ok(!readout || readout.shieldDown !== true, 'a recharged bubble is not shield-down');
    refresh(card);
    assert.equal(glyph.firstChild, null, 'the glyph clears when the shield is back up');
    assert.doesNotMatch(txt.textContent, /SHIELD DOWN/);
    assert.equal(row.style.display, 'none', 'a clean hull hides the condition row again');

    // Deplete again on the same card: the mark returns.
    hull.shield = 0;
    refresh(card);
    assert.deepEqual(drawnGlyphPaths(glyph), expectedGlyphPaths(),
      'the glyph returns when the shield drops again');
    assert.match(txt.textContent, /SHIELD DOWN/);
  } finally {
    h.sim.dispose();
  }
});

test('SHIFT-40: a shielded-up hull and an unshielded hull never show the glyph or a recharge promise', () => {
  const h = instrumentScenario();
  try {
    const shielded = spawnHull(h, 120, { shield: 40, shieldMax: 40 });
    const unshielded = spawnHull(h, 260, { shield: 0, shieldMax: 0 });
    const card = mountInstrumentCard(h);
    const { row, glyph, txt } = conditionParts(card);

    // Shielded and up: no fact, no glyph.
    h.state.player.targetId = shielded.id;
    let readout = targetConditionReadout(h.state, shielded);
    assert.ok(!readout || readout.shieldDown !== true, 'shield at full is not shield-down');
    refresh(card);
    assert.equal(glyph.firstChild, null, 'no glyph while the bubble is up');
    assert.doesNotMatch(txt.textContent, /SHIELD DOWN/);

    // Drop this hull's shield so the card is carrying the glyph...
    shielded.shield = 0;
    refresh(card);
    assert.deepEqual(drawnGlyphPaths(glyph), expectedGlyphPaths(), 'glyph shows once down');

    // ...then switch to the unshielded hull: shield 0 of max 0 is not "down", it never had one.
    h.state.player.targetId = unshielded.id;
    readout = targetConditionReadout(h.state, unshielded);
    assert.ok(!readout || readout.shieldDown !== true,
      'an unshielded hull (max 0) is never shield-down');
    assert.doesNotMatch(readout?.text || '', /SHIELD DOWN/,
      'an unshielded target never shows a recharge promise');
    refresh(card);
    assert.equal(glyph.firstChild, null, 'switching to an unshielded hull clears the glyph');
    assert.doesNotMatch(txt.textContent, /SHIELD DOWN/);
    assert.equal(row.style.display, 'none', 'the clean unshielded hull hides the condition row');
  } finally {
    h.sim.dispose();
  }
});
