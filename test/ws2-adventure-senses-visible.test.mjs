import test from 'node:test';
import assert from 'node:assert/strict';

// WS2 — Adventure senses made visible: state machine records, driver, steering law,
// target-panel readouts, and audio tells.

import {
  evaluateAdventureSense, adventureSenseFor, updateAdventureSenses,
  adventureSenseSteeringOverride, resetAdventureSenses, isAdventureSensesActive,
  SENSE_STATE, SUSPICIOUS_ALERT_S,
} from '../src/ai/adventureSenses.js';
import { targetConditionReadout } from '../src/ui/targetCondition.js';
import { shapeAdventureSenseManeuverRequest } from '../src/systems/tacticalAI.js';
import { RECIPES } from '../src/data/audioRecipes.js';

function fixture(dist = 1100) {
  // The REAL live state shape: state.player is metadata without pos; the player ship entity
  // lives in state.entities under state.playerId (WS2 review fix 1).
  const state = {
    simTime: 0, tick: 0, playerId: 1,
    entityList: [],
    entities: new Map(),
    combat: { entities: {} },
  };
  const player = { id: 1, type: 'ship', alive: true, team: 0, pos: { x: 0, z: 0 } };
  const hostile = {
    id: 9, type: 'ship', alive: true, team: 1, hull: 100, hullMax: 100,
    // archetype 'pirate' is the realistic hostility marker a live Adventure raider carries —
    // a bare team-1 ship is correctly NOT hostile to the player under scannerReadModel law.
    pos: { x: dist, z: 0 }, data: { ai: { perceptionRange: 900, homePos: { x: dist, z: 0 }, archetype: 'pirate' } },
  };
  state.player = { credits: 100, tether: null, targetId: null };
  state.entities.set(1, player);
  state.entities.set(9, hostile);
  state.entityList.push(player, hostile);
  return { state, player, hostile };
}

test('sense machine: outer ring crosses to suspicious with a climbing progress fuse, then engages', () => {
  const { state, player, hostile } = fixture(1100);
  resetAdventureSenses(state);
  let r = evaluateAdventureSense(state, hostile, player, { nowS: 0 });
  assert.equal(r.state, SENSE_STATE.SUSPICIOUS, 'inside 1.35x perception ring but outside perception');
  assert.equal(r.suspiciousProgress, 0);
  r = evaluateAdventureSense(state, hostile, player, { nowS: SUSPICIOUS_ALERT_S / 2 });
  assert.equal(r.state, SENSE_STATE.SUSPICIOUS);
  assert.ok(Math.abs(r.suspiciousProgress - 0.5) < 1e-6, 'the fuse reads half full');
  r = evaluateAdventureSense(state, hostile, player, { nowS: SUSPICIOUS_ALERT_S });
  assert.equal(r.state, SENSE_STATE.ENGAGED, 'a loitering intruder is made');
  assert.equal(r.lastTransitionFrom, SENSE_STATE.SUSPICIOUS);
  assert.equal(r.lastTransitionS, SUSPICIOUS_ALERT_S);
});

test('backing off before the fuse drops the contact back to unaware', () => {
  const { state, player, hostile } = fixture(1100);
  resetAdventureSenses(state);
  evaluateAdventureSense(state, hostile, player, { nowS: 0 });
  hostile.pos.x = 1400; // outside the hysteresis ring
  const r = evaluateAdventureSense(state, hostile, player, { nowS: 1 });
  assert.equal(r.state, SENSE_STATE.UNAWARE);
});

test('adventureSenseFor is a pure read and carries post coordinates', () => {
  const { state, player, hostile } = fixture(1100);
  resetAdventureSenses(state);
  assert.equal(adventureSenseFor(state, hostile), null, 'no record before first evaluation');
  evaluateAdventureSense(state, hostile, player, { nowS: 0 });
  const read = adventureSenseFor(state, hostile);
  assert.equal(read.state, SENSE_STATE.SUSPICIOUS);
  assert.equal(read.postX, 1100);
  assert.equal(read.postZ, 0);
});

test('updateAdventureSenses advances hostile ships per tick and emits transitions on the bus', () => {
  const { state, player, hostile } = fixture(1100);
  resetAdventureSenses(state);
  const events = [];
  const bus = { emit: (n, p) => events.push([n, p]) };
  state.simTime = 0;
  const advanced = updateAdventureSenses(state, bus);
  assert.ok(advanced >= 1, 'the unaware->suspicious transition counts');
  const t = events.find(([n]) => n === 'ai:senseTransition');
  assert.ok(t, 'transition announced');
  assert.equal(t[1].entityId, 9);
  assert.equal(t[1].from, 'unaware');
  assert.equal(t[1].to, 'suspicious');
  assert.equal(t[1].x, 1100);

  // Swarm run active: driver early-outs entirely.
  state.run = { kind: 'survival', phase: 'active' };
  resetAdventureSenses(state);
  events.length = 0;
  assert.equal(updateAdventureSenses(state, bus), 0);
  assert.equal(events.length, 0);
  delete state.run;
});

test('peaceful same-team ships never grow suspicious', () => {
  const { state, player, hostile } = fixture(1100);
  resetAdventureSenses(state);
  hostile.team = 0; // same team as the player
  updateAdventureSenses(state, null);
  const read = adventureSenseFor(state, hostile);
  assert.ok(!read || read.state === SENSE_STATE.UNAWARE, 'friendlies sit calm');
});

test('steering law: suspicious investigates cautiously, returning flies home, engaged untouched', () => {
  const { state, player, hostile } = fixture(1100);
  resetAdventureSenses(state);
  evaluateAdventureSense(state, hostile, player, { nowS: 0 });
  const inv = adventureSenseSteeringOverride(state, hostile, player);
  assert.equal(inv.mode, 'investigate');
  assert.equal(inv.goalX, 0);
  assert.equal(inv.goalZ, 0);
  assert.equal(inv.speedScale, 0.45);
  assert.equal(inv.holdFire, true);

  // Force the returning state by direct evaluation: engaged, then leash-lost.
  evaluateAdventureSense(state, hostile, player, { nowS: SUSPICIOUS_ALERT_S }); // engaged
  player.pos.x = -5000; // player vanishes far; ship far from post beyond leash
  hostile.pos.x = 1100 + 1900;
  const r = evaluateAdventureSense(state, hostile, player, { nowS: SUSPICIOUS_ALERT_S + 9 });
  if (r.state === SENSE_STATE.RETURNING) {
    const ret = adventureSenseSteeringOverride(state, hostile, player);
    assert.equal(ret.mode, 'return_to_post');
    assert.equal(ret.goalX, 1100);
    assert.equal(ret.speedScale, 0.75);
  }
});

test('target panel surfaces SUSPICIOUS / RETURNING TO POST / brief SPOTTED', () => {
  const { state, player, hostile } = fixture(1100);
  resetAdventureSenses(state);
  state.simTime = 0;
  evaluateAdventureSense(state, hostile, player, { nowS: 0 });
  let out = targetConditionReadout(state, hostile);
  assert.ok(out && /SUSPICIOUS/.test(out.text), 'suspicion reads on the panel');

  state.simTime = SUSPICIOUS_ALERT_S;
  evaluateAdventureSense(state, hostile, player, { nowS: SUSPICIOUS_ALERT_S });
  out = targetConditionReadout(state, hostile);
  assert.ok(out && /SPOTTED/.test(out.text), 'the fresh spot flashes');

  state.simTime = SUSPICIOUS_ALERT_S + 3; // past the 2.5s flash window
  out = targetConditionReadout(state, hostile);
  assert.ok(!out || !/SPOTTED/.test(out.text || ''), 'steady combat stays uncluttered');
});

test('sense tell recipes exist with the tanh contract', () => {
  const suspicious = RECIPES.find((r) => r && r.id === 'sfx_sense_suspicious');
  const alert = RECIPES.find((r) => r && r.id === 'sfx_sense_alert');
  assert.ok(suspicious, 'sfx_sense_suspicious registered');
  assert.ok(alert, 'sfx_sense_alert registered');
  for (const r of [suspicious, alert]) {
    if (Number.isFinite(r.distortionAmount) && r.distortionAmount > 0) {
      assert.equal(r.distortionCurve, 'tanh');
    }
  }
});

test('shapeAdventureSenseManeuverRequest steers suspicious toward the player, returning toward post', () => {
  const { state, player, hostile } = fixture(1100);
  resetAdventureSenses(state);
  evaluateAdventureSense(state, hostile, player, { nowS: 0 }); // suspicious

  const req = Object.freeze({
    entityId: 9, kind: 'seek', targetHeading: 0, forceLocal: Object.freeze({ forward: 1, lateral: 0 }),
  });
  const shaped = shapeAdventureSenseManeuverRequest(req, state);
  assert.notEqual(shaped, req, 'a frozen request is cloned, never mutated');
  const desired = Math.atan2(player.pos.z - hostile.pos.z, player.pos.x - hostile.pos.x);
  assert.ok(Math.abs(shaped.targetHeading - desired) < 1e-9, 'nose turns onto the disturbance bearing');
  assert.equal(shaped.forceLocal.forward, 0.45, 'investigate closes cautiously');

  // Engaged ships keep their doctrine request untouched.
  evaluateAdventureSense(state, hostile, player, { nowS: SUSPICIOUS_ALERT_S });
  const engaged = shapeAdventureSenseManeuverRequest(req, state);
  assert.equal(engaged, req, 'engaged combat steering is untouched');

  // Returning ships steer home at 0.75x.
  resetAdventureSenses(state);
  evaluateAdventureSense(state, hostile, player, { nowS: 0 });
  evaluateAdventureSense(state, hostile, player, { nowS: SUSPICIOUS_ALERT_S }); // engaged
  player.pos.x = -5000;
  hostile.pos.x = 1100 + 1900; // beyond leash, player lost
  const r = evaluateAdventureSense(state, hostile, player, { nowS: SUSPICIOUS_ALERT_S + 9 });
  assert.equal(r.state, 'returning');
  const home = shapeAdventureSenseManeuverRequest(req, state);
  const homeBearing = Math.atan2(0 - hostile.pos.z, 1100 - hostile.pos.x);
  assert.ok(Math.abs(home.targetHeading - homeBearing) < 1e-9, 'slew back toward post');
  assert.equal(home.forceLocal.forward, 0.75);
});

test('earshot chain engages wingmen same tick in spawn order; removed caller cannot alert next tick', () => {
  const { state } = fixture(850); // id9 at (850,0): inside 900 perception of player at origin
  const mk = (id, team, x, z) => ({ id, type: 'ship', alive: true, team, hull: 100, hullMax: 100,
    pos: { x, z }, data: { ai: { perceptionRange: 900, homePos: { x, z }, archetype: 'pirate' } } });
  // 10: 400 from 9, 939 from player (earshot only); 11: 400 from 10, 1167 from player;
  // 12: 500 from 11 (too far); 13: team 2, 400 from 10 (wrong team).
  for (const e of [mk(10, 1, 850, 400), mk(11, 1, 850, 800), mk(12, 1, 850, 1300), mk(13, 2, 1250, 400)]) {
    state.entities.set(e.id, e); state.entityList.push(e);
  }
  resetAdventureSenses(state);
  const events = []; const bus = { emit: (n, p) => events.push([n, p]) };
  state.simTime = 0;
  updateAdventureSenses(state, bus);
  const engaged = events.filter(([n, p]) => n === 'ai:senseTransition' && p.to === 'engaged');
  assert.deepEqual(engaged.map(([, p]) => p.entityId), [9, 10, 11], 'A seen, B hears A, C hears B — one tick, spawn order');
  assert.ok(engaged.every(([, p]) => p.from === 'unaware'));
  assert.deepEqual(events.map(([, p]) => p.entityId), [9, 10, 11], 'far and other-team ships emit nothing');

  state.entityList.splice(state.entityList.findIndex((e) => e.id === 9), 1); // old caller gone
  const fresh = mk(14, 1, 1250, 0); // 400 from A's old post, >450 from engaged 10/11, outside player's rings
  state.entities.set(14, fresh); state.entityList.push(fresh);
  events.length = 0; state.simTime = 1 / 60;
  updateAdventureSenses(state, bus);
  assert.equal(adventureSenseFor(state, fresh).state, SENSE_STATE.UNAWARE, 'removed caller cannot alert the new teammate');
  assert.deepEqual(events, []);
});
