// FND-FX-HUD-NO-UNITS-GLASS: in a fight the glass shows range as pips, never units.
// These pin the pure helpers the HUD reads; the live-route pins (speed suppression,
// contact pips, radar labels) live in their own suites.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  RANGE_PIP_CLOSING_FAST, EDGE_ARROW_FAR_WU, fightGlassOn, gunRangeWu,
  ropeReachWu, rangePipCount, edgeArrowLengthPx, aimedGunWarning, gunRecoveryFraction, reticleScreenPoint,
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

test('the sight cue follows each live input and never projects through the camera', () => {
  const projection = { width: 800, height: 450, project: p => ({ x: p.x, y: p.z - p.y, behind: p.z < 0 }) };
  const at = input => reticleScreenPoint(input, projection, {}, {});
  assert.deepEqual(at({ autoFire: true }), { x: 400, y: 225 });
  assert.deepEqual(at({ pointerScreen: { active: true, x: 31, y: 52 } }), { x: 31, y: 52 });
  assert.deepEqual(at({ aimFromStick: true, aimWorld: { x: 820, z: 90 } }), { x: 800, y: 90, behind: false });
  assert.deepEqual(at({ viewAimHeld: true, aimWorld: { x: 30, y: -40, z: 20 } }), { x: 30, y: 60, behind: false });
  assert.equal(at({ viewAimHeld: true, aimWorld: { x: 30, z: -20 } }), null);
  assert.equal(at({}), null);
});

test('the firing warning follows the actual gun solution, never a free-aim selection', () => {
  const pilot = { pos: { x: 0, z: 0 }, data: { weapons: [{ range: 320 }] } };
  const target = { id: 9, pos: { x: 322, z: 0 }, radius: 5, alive: true };
  const truth = { effectiveGunTargetId: target.id, leadTargetId: target.id };
  const warning = by => aimedGunWarning(pilot, target, truth, by && { by });
  assert.equal(warning(), '', 'shot reaches the near hull');
  assert.equal(warning('shield-panel'), 'Shield wall');
  assert.equal(warning('body'), 'Shot blocked');
  target.pos.x += 10;
  assert.equal(warning(), 'Close in');
  truth.manualAimAuthoritative = true;
  assert.equal(warning('body'), '', 'stick points elsewhere');
  truth.manualAimAuthoritative = false;
  truth.effectiveGunTargetId = null;
  assert.equal(warning('body'), '', 'an old lead pip cannot own a warning');
});

test('Close in respects altitude and still includes near-hull tangency', () => {
  const pilot = { pos: { x: 0, y: -40, z: 0 }, data: { weapons: [{ range: 45 }] } };
  const target = { id: 9, pos: { x: 30, y: 0, z: 0 }, radius: 5, alive: true };
  const truth = { effectiveGunTargetId: target.id };
  assert.equal(aimedGunWarning(pilot, target, truth), '');
  target.pos.y = 1;
  assert.equal(aimedGunWarning(pilot, target, truth), 'Close in');
  assert.equal(aimedGunWarning(pilot, target, truth, { by: 'body' }), 'Shot blocked');
  truth.manualAimAuthoritative = true;
  assert.equal(aimedGunWarning(pilot, target, truth), '');
});

test('only a genuine pause across the whole gun bank shows recovery', () => {
  const slow = { defId: 'wpn_concussion_cannon_s', _shotInterval: 0.6, _cooldown: 0.3 };
  const pilot = { cap: 4, data: { weapons: [slow] } };
  assert.equal(gunRecoveryFraction(pilot), 0.5);
  pilot.data.weapons.push({ _shotInterval: 0.8, _cooldown: 0.2 });
  assert.equal(gunRecoveryFraction(pilot), 0.75, 'the earliest shot wins');
  pilot.data.weapons.push({ defId: 'wpn_pulse_laser_s', _shotInterval: 0.12, _cooldown: 0.1 });
  assert.equal(gunRecoveryFraction(pilot), null, 'no flickering meter on rapid guns');
  pilot.data.weapons = [{ defId: 'wpn_missile_rack_m', energyCost: 8 }];
  assert.equal(gunRecoveryFraction(pilot), null, 'a launcher still seeking is silent');
  pilot.data.combat = { lockProgress: 1 };
  assert.equal(gunRecoveryFraction(pilot), 0.5);
  pilot.cap = 8;
  assert.equal(gunRecoveryFraction(pilot), null);
  pilot.data.weapons = [slow, { defId: 'wpn_beam_laser_m' }];
  assert.equal(gunRecoveryFraction(pilot), null, 'the beam is still firing');
});

test('rope reach is the standard line effective length', () => {
  assert.equal(ropeReachWu({ id: 1, data: {} }, { playerId: 2 }), 390);
});
