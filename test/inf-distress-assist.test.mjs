// Answering a mayday used to dismiss the card and leave the sky unchanged.
// Assist now puts the existing nav mark on the broadcasting hull and the hull
// answers. Scan reads the signal inside the old tell radius and, past it,
// names the range and puts the card back. Ignore still drops the call.
import test from 'node:test';
import assert from 'node:assert/strict';

import { createSimulation } from '../src/core/sim.js';
import { actions } from '../src/systems/actions.js';
import { combat } from '../src/systems/combat.js';
import { encounterDirector } from '../src/systems/encounterDirector.js';
import { spawnBudget } from '../src/systems/spawnBudget.js';
import { barkText } from '../src/data/encounters.js';
import { save } from '../src/save/saveSystem.js';

const SECTOR_ID = 'sector_tethys_junction';
const ANCHOR = Object.freeze({ x: 6200, z: 4800 });
const SEED = 4242;
const ASSIST_LINES = new Set([
  'Answer heard. Hold on. Come in on the bearing.',
  'Copy that hail. We are still here. The mark is live.',
  'Someone answered. Keep coming. We cannot move.',
]);

function boot(seed = SEED) {
  const sim = createSimulation({
    seed,
    systems: [combat, spawnBudget, encounterDirector, actions],
  });
  const { state, bus } = sim;
  state.mode = 'flight';
  state.world.currentSectorId = SECTOR_ID;
  state.story.beatIndex = 7;
  state.world.activeSector = { stations: [] };
  const player = sim.spawn({
    type: 'ship', team: 0, pos: { x: ANCHOR.x - 700, z: ANCHOR.z },
    vel: { x: 0, z: 0 }, radius: 8, hull: 600, hullMax: 600,
    data: { intent: {}, ai: {} },
  });
  state.playerId = player.id;
  const voice = [];
  const offered = [];
  const waypoints = [];
  bus.on('encounter:voice', (p) => voice.push(p));
  bus.on('encounter:choiceOffered', (p) => offered.push(p));
  bus.on('nav:waypoint', (p) => waypoints.push(p));
  return {
    sim, state, bus, player, voice, offered, waypoints,
    director: sim.registry.get('encounterDirector'),
  };
}

function fire(h, suffix) {
  const encounterId = `inf-distress-assist${suffix}`;
  assert.deepEqual(h.director.requestAuthoredEncounter({
    shapeId: 'distress_call', encounterId, sectorId: SECTOR_ID,
    anchor: { ...ANCHOR }, zoneType: 'trade_lane', zoneRadius: 800, force: true,
  }), { ok: true, encounterId });
  const live = h.state.encounterDirector.live[encounterId];
  assert.ok(live, 'the distress call was admitted');
  assert.equal(live.phase, 'offer');
  return live;
}

function broadcaster(h, live) {
  const role = live.plan.variantKind === 'distress_genuine' ? 'victim' : 'bait';
  const hull = h.director.entsOf(live, role)[0];
  assert.ok(hull && hull.pos, 'a broadcasting hull is in the sky');
  return hull;
}

test('seed 4242: Assist marks the broadcasting hull and the hull answers, still waiting', () => {
  const h = boot();
  const live = fire(h, '-assist');
  const hull = broadcaster(h, live);
  h.state.nav = { waypoint: { kind: 'mission', encounterId: 'other-job', label: 'YARD', pos: { x: 1, z: 2 } } };

  h.bus.emit('encounter:choose', { encounterId: live.id, choiceId: 'assist' });

  assert.equal(live.phase, 'offer', 'answering does not start the fight');
  assert.equal(live.data.assisting, true);
  assert.equal(hull.alive !== false, true, 'the hull is still there');
  const mark = h.state.nav.waypoint;
  assert.equal(mark.kind, 'distress_assist');
  assert.equal(mark.encounterId, live.id);
  assert.equal(mark.label, 'MAYDAY');
  assert.equal(mark.pos.x, hull.pos.x);
  assert.equal(mark.pos.z, hull.pos.z);
  assert.match(mark.reason, /Fly the mark/);
  assert.equal(h.waypoints.at(-1), mark);
  const ack = h.voice.find((row) => row.encounterId === live.id && ASSIST_LINES.has(row.text));
  assert.ok(ack, 'the hull answers on the voice line');
  assert.equal(ack.channel, 'info');
  assert.equal(barkText('distress_assist_ack', null, live.id), ack.text);
  assert.deepEqual(live.data.previousWaypoint, { kind: 'mission', encounterId: 'other-job', label: 'YARD', pos: { x: 1, z: 2 } });

  h.player.pos.x = ANCHOR.x;
  h.player.pos.z = ANCHOR.z;
  h.sim.runTicks(130);
  assert.equal(live.phase, 'conflict', 'arriving still starts the fight');
  assert.equal(h.state.nav.waypoint && h.state.nav.waypoint.kind, 'mission', 'the earlier mark comes back once you are on scene');
  assert.equal(h.state.nav.waypoint.encounterId, 'other-job');
  h.sim.dispose();
});

test('seed 4242: Scan inside the tell radius reads the hull once and leaves the offer up in the sky', () => {
  const h = boot();
  const live = fire(h, '-scan');
  h.bus.emit('encounter:choose', { encounterId: live.id, choiceId: 'scan' });
  assert.equal(live.phase, 'offer');
  assert.equal(live.data.toldTell, true);
  assert.equal(live.offerConsumed, false, 'the read returns control to the pilot');
  assert.deepEqual(h.offered.at(-1).options.map((option) => option.id), ['assist', 'scan', 'ignore']);
  const tells = h.voice.filter((row) => row.encounterId === live.id && /Signal reads wrong|heartbeat aboard/.test(row.text));
  assert.equal(tells.length, 1);
  assert.equal(tells[0].channel, 'info');

  h.bus.emit('scan:pulse', {});
  h.sim.runTicks(2);
  const tellsAfter = h.voice.filter((row) => row.encounterId === live.id && /Signal reads wrong|heartbeat aboard/.test(row.text));
  assert.equal(tellsAfter.length, 1, 'a second pulse does not read it again');
  h.bus.emit('encounter:choose', { encounterId: live.id, choiceId: 'assist' });
  assert.equal(live.data.assisting, true, 'the pilot can still answer after learning what the scan found');
  assert.equal(h.state.nav.waypoint.encounterId, live.id);
  h.sim.dispose();
});

test('seed 4242: Scan past the tell radius names the range and puts the card back', () => {
  const h = boot();
  const live = fire(h, '-far');
  h.player.pos.x = ANCHOR.x + 2200;
  h.player.pos.z = ANCHOR.z;
  const offersBefore = h.offered.length;
  h.bus.emit('encounter:choose', { encounterId: live.id, choiceId: 'scan' });
  assert.equal(live.phase, 'offer');
  assert.notEqual(live.data.toldTell, true);
  assert.equal(live.offerConsumed, false, 'a far scan does not burn the card');
  // Distances read m since df01ea648d (plain units everywhere).
  const line = h.voice.find((row) => row.encounterId === live.id && /m out/.test(row.text || ''));
  assert.ok(line, 'the refusal names the range');
  const hull = broadcaster(h, live);
  const range = Math.round(Math.hypot(h.player.pos.x - hull.pos.x, h.player.pos.z - hull.pos.z));
  assert.ok(line.text.includes(`${range} m out`), 'the refusal measures from the broadcasting hull');
  assert.ok(h.offered.length > offersBefore, 'the card is offered again');
  const card = h.offered.at(-1);
  assert.equal(card.encounterId, live.id);
  assert.deepEqual(card.options.map((option) => option.id), ['assist', 'scan', 'ignore']);

  h.bus.emit('encounter:choose', { encounterId: live.id, choiceId: 'assist' });
  assert.equal(live.data.assisting, true);
  assert.equal(h.state.nav.waypoint.kind, 'distress_assist');
  h.sim.dispose();
});


test('Assist follows a drifting signal; the old spawn site neither scans nor starts combat', () => {
  const h = boot();
  const live = fire(h, '-drift');
  const hull = broadcaster(h, live);
  const previous = { kind: 'mission', encounterId: 'other-job', label: 'YARD', pos: { x: 1, z: 2 } };
  h.state.nav = { waypoint: previous };
  h.bus.emit('encounter:choose', { encounterId: live.id, choiceId: 'assist' });
  hull.pos.x = ANCHOR.x + 3600;
  hull.pos.z = ANCHOR.z + 1800;
  h.player.pos.x = ANCHOR.x;
  h.player.pos.z = ANCHOR.z;

  h.bus.emit('scan:pulse', {});
  h.sim.runTicks(130);
  assert.equal(live.data.toldTell, false, 'the old site is not a readable signal');
  assert.equal(live.phase, 'offer', 'visiting the old site does not spring the fight');
  assert.deepEqual(h.state.nav.waypoint.pos, { x: hull.pos.x, z: hull.pos.z });
  assert.deepEqual(live.data.previousWaypoint, previous, 'following does not overwrite the borrowed mark');
  const updates = h.waypoints.length;
  h.sim.runTicks(130);
  assert.equal(h.waypoints.length, updates, 'a stationary mark does not emit redundant navigation updates');

  h.player.pos.x = hull.pos.x - 1200;
  h.player.pos.z = hull.pos.z;
  h.bus.emit('scan:pulse', {});
  h.sim.runTicks(2);
  assert.equal(live.data.toldTell, true, 'the actual hull is readable before entering combat range');
  h.player.pos.x = hull.pos.x;
  h.sim.runTicks(130);
  assert.equal(live.phase, 'conflict', 'arrival at the hull starts the encounter');
  assert.deepEqual(h.state.nav.waypoint, previous, 'arrival returns the borrowed navigation');
  h.sim.dispose();
});

test('a moving distress hull cannot reclaim a different waypoint selected after Assist', () => {
  const h = boot();
  const live = fire(h, '-yield-nav');
  const hull = broadcaster(h, live);
  h.bus.emit('encounter:choose', { encounterId: live.id, choiceId: 'assist' });
  const chosen = { kind: 'mission', encounterId: 'new-job', label: 'NEW JOB', pos: { x: 44, z: 55 } };
  h.state.nav.waypoint = chosen;
  hull.pos.x = ANCHOR.x + 3600;
  hull.pos.z = ANCHOR.z;
  h.sim.runTicks(130);
  assert.equal(h.state.nav.waypoint, chosen, 'refresh respects the new navigation owner');
  h.bus.emit('sector:exit', { sectorId: SECTOR_ID });
  assert.equal(h.state.nav.waypoint, chosen, 'retirement also respects the new navigation owner');
  h.sim.dispose();
});

for (const previous of [null, { kind: 'mission', label: 'HOME', pos: { x: 20, z: 30 } }]) {
  test(`leaving an answered distress call restores ${previous ? 'the earlier mark' : 'an empty nav slot'}`, () => {
    const h = boot();
    const live = fire(h, previous ? '-exit-prior' : '-exit-empty');
    h.state.nav = { waypoint: previous };
    h.bus.emit('encounter:choose', { encounterId: live.id, choiceId: 'assist' });
    assert.equal(h.state.nav.waypoint.encounterId, live.id);
    h.bus.emit('sector:exit', { sectorId: SECTOR_ID });
    assert.equal(live.phase, 'done');
    assert.equal(live.outcome, 'aborted:sector_exit');
    assert.deepEqual(h.state.nav.waypoint, previous);
    assert.equal(live.data.markSaved, false);
    h.sim.dispose();
  });
}

test('a broadcaster lost before arrival retires its mark without starting a fight or paying rescue credit', () => {
  const h = boot();
  const live = fire(h, '-lost-before-arrival');
  const hull = broadcaster(h, live);
  h.player.pos.x = ANCHOR.x + 4000;
  h.state.nav = { waypoint: null };
  const grants = [];
  h.bus.on('economy:grantCredits', (payload) => grants.push(payload));
  h.bus.emit('encounter:choose', { encounterId: live.id, choiceId: 'assist' });
  hull.alive = false;
  h.sim.runTicks(130);
  assert.equal(live.phase, 'done');
  assert.equal(live.outcome, 'lost');
  assert.equal(h.state.nav.waypoint, null);
  assert.equal(live.data.onScene, false);
  assert.equal(grants.length, 0);
  h.sim.dispose();
});


for (const previous of [null, { kind: 'mission', missionId: 'homeward', label: 'HOME', pos: { x: 20, z: 30 } }]) {
  test(`Continue during distress Assist retains ${previous ? 'the prior destination' : 'an empty nav slot'} without an ownerless signal`, () => {
    const h = boot();
    try {
      const live = fire(h, previous ? '-save-prior' : '-save-empty');
      h.state.nav = { waypoint: previous };
      h.bus.emit('encounter:choose', { encounterId: live.id, choiceId: 'assist' });
      const liveMark = h.state.nav.waypoint;
      const owner = { state: h.state, bus: h.bus };
      const savedNav = JSON.parse(JSON.stringify(save._serializeNav.call(owner)));
      const savedDirector = JSON.parse(JSON.stringify(save._serializeEncounterDirector.call(owner)));
      assert.equal(savedDirector.live, undefined, 'distress actors retain their existing transient lifetime');
      assert.deepEqual(savedNav.waypoint, previous, 'the envelope retains the destination that can still be resumed');
      assert.equal(h.state.nav.waypoint, liveMark, 'saving does not seize the live navigation slot');
      assert.equal(live.data.markSaved, true, 'saving does not retire the active encounter');
      assert.equal(live.phase, 'offer');
      // The real restore owner installs the incoming durable director bag before save:loaded.
      h.state.encounterDirector = savedDirector;
      save._restoreNav.call(owner, savedNav);
      h.bus.emit('save:loaded', {});
      assert.deepEqual(h.state.nav.waypoint, previous);
      assert.equal(h.state.encounterDirector.live[live.id], undefined);
    } finally { h.sim.dispose(); }
  });
}

test('saving after replacing a distress mark preserves the new navigation owner', () => {
  const h = boot();
  try {
    const live = fire(h, '-save-new-owner');
    h.state.nav = { waypoint: { kind: 'mission', missionId: 'old', label: 'OLD' } };
    h.bus.emit('encounter:choose', { encounterId: live.id, choiceId: 'assist' });
    const selected = { kind: 'mission', missionId: 'new', label: 'NEW', pos: { x: 70, z: 80 } };
    h.state.nav.waypoint = selected;
    assert.deepEqual(save._serializeNav.call({ state: h.state }).waypoint, selected);
    assert.equal(h.state.nav.waypoint, selected);
  } finally { h.sim.dispose(); }
});

test('legacy and nested ownerless distress markers are discarded at the save boundary', () => {
  const h = boot();
  try {
    const owner = { state: h.state, bus: h.bus };
    const legacy = { kind: 'distress_assist', label: 'Distress signal', pos: { x: 6200, z: 4800 } };
    save._restoreNav.call(owner, { waypoint: legacy });
    assert.equal(h.state.nav.waypoint, null, 'an old envelope cannot revive a position without its broadcasting hull');
    const live = fire(h, '-save-nested');
    h.state.nav.waypoint = legacy;
    h.bus.emit('encounter:choose', { encounterId: live.id, choiceId: 'assist' });
    assert.equal(save._serializeNav.call(owner).waypoint, null, 'only one prior lease is considered; a transient predecessor is not persisted');
    h.state.nav.waypoint = { ...legacy, encounterId: 'missing-owner' };
    assert.equal(save._serializeNav.call(owner).waypoint, null);
  } finally { h.sim.dispose(); }
});
