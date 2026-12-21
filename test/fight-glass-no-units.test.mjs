// FND-FX-HUD-NO-UNITS-GLASS: in a fight the glass shows range as pips, never units.
// These pin the pure helpers the HUD reads; the live-route pins (speed suppression,
// contact pips, radar labels) live in their own suites.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  RANGE_PIP_CLOSING_FAST, EDGE_ARROW_FAR_WU, fightGlassOn, gunRangeWu,
  ropeReachWu, rangePipCount, edgeArrowLengthPx,
} from '../src/ui/fightGlass.js';

const attrEl = (value) => ({ getAttribute: (name) => (name === 'data-hud-attention' ? value : null) });
const swarmState = { run: { kind: 'survival', phase: 'active', ruleset: 'swarm' } };

test('fight glass is Swarm always, or the painted fight attention, never calm Adventure', () => {
  assert.equal(fightGlassOn(swarmState, attrEl('calm')), true, 'a live Swarm round is a fight');
  assert.equal(fightGlassOn({}, attrEl('fight')), true, 'Adventure under fight attention is a fight');
  assert.equal(fightGlassOn({}, attrEl('calm')), false, 'calm Adventure keeps its units');
  assert.equal(fightGlassOn({}, attrEl('teach')), false);
  assert.equal(fightGlassOn(null, null), false, 'no state and no element is never a fight');
  assert.equal(fightGlassOn({}, null), false);
});

test('range pips: guns reach it, twice the Rope, then far', () => {
  assert.equal(rangePipCount(200, 300, 390), 3);
  assert.equal(rangePipCount(300, 300, 390), 3, 'exactly at gun range still reaches');
  assert.equal(rangePipCount(700, 300, 390), 2);
  assert.equal(rangePipCount(780, 300, 390), 2, 'exactly twice the Rope still reaches');
  assert.equal(rangePipCount(900, 300, 390), 1);
  assert.equal(RANGE_PIP_CLOSING_FAST, 60);
});

test('edge arrow length runs 26px at gun range to 14px far, linear between', () => {
  assert.equal(edgeArrowLengthPx(250, 300), 26);
  assert.equal(edgeArrowLengthPx(300, 300), 26, 'at gun range');
  assert.equal(edgeArrowLengthPx(1600, 300), 14, 'at the far bound');
  assert.equal(edgeArrowLengthPx(2400, 300), 14, 'beyond the far bound');
  assert.equal(edgeArrowLengthPx(950, 300), 20, 'midway between gun range and far');
  assert.equal(edgeArrowLengthPx(625, 300), 23);
  assert.equal(edgeArrowLengthPx(1275, 300), 17);
  assert.equal(EDGE_ARROW_FAR_WU, 1600);
});

test('gun range is the fitted weapons reach, unclamped, else the 320 starter reach', () => {
  assert.equal(gunRangeWu({ data: { weapons: [] } }), 320);
  assert.equal(gunRangeWu({ data: {} }), 320);
  assert.equal(gunRangeWu(null), 320);
  assert.equal(gunRangeWu({ data: { weapons: [{ defId: 'wpn_snarl_s' }] } }), 240,
    'a fitted def with no stamped range resolves through the weapon table');
  assert.equal(gunRangeWu({ data: { weapons: [{ range: 220 }, { defId: 'wpn_snarl_s' }, { range: 999 }] } }), 999,
    'the largest positive stamped range wins');
  assert.equal(gunRangeWu({ data: { weapons: [{ range: 0 }, { range: -5 }] } }), 320,
    'a zero-range fitting (stuck rubble, not a gun) never drags the reach down');
});

test('rope reach is the standard line effective length', () => {
  assert.equal(ropeReachWu({ id: 1, data: {} }, { playerId: 2 }), 390);
});
