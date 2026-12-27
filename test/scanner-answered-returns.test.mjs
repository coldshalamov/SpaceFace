import assert from 'node:assert/strict';
import test from 'node:test';

import { createSimulation, SIM_DT } from '../src/core/sim.js';
import { CERES_WRECK_CATHEDRAL_COURSE_POS } from '../src/data/worldSiteManifests.js';
import { scanReveal } from '../src/systems/scanReveal.js';
import {
  buildStepSpatialQuery,
  hasStepSpatialQuery,
  syncStepSpatialQuery,
} from '../src/core/spatialQuery.js';
import { scanner } from '../src/systems/scanner.js';
import { minimapPingCourses } from '../src/ui/chart/chartMinimap.js';
import { chartPingCourseTargets } from '../src/ui/chart/chartScreen.js';

function boot(sectorId = 'sector_ceres_belt') {
  const sim = createSimulation({ seed: 4701, systems: [scanner, scanReveal] });
  const { state, bus } = sim;
  state.mode = 'flight';
  state.input.actions = state.input.actions || {};
  state.world.currentSectorId = sectorId;
  state.world.activeSector = { id: sectorId, pois: [] };
  const player = sim.spawn({
    type: 'ship', team: 0, pos: { x: 0, z: 0 }, radius: 10, hull: 100, hullMax: 100, data: {},
  });
  state.playerId = player.id;
  const events = { results: [], courses: [], investigated: [] };
  bus.on('signal:scanResults', (batch) => events.results.push(batch));
  bus.on('ui:setCourse', (course) => events.courses.push(course));
  bus.on('signal:investigated', (receipt) => events.investigated.push(receipt));
  return { sim, state, bus, player, events };
}

function pulse(t) {
  t.state.input.actions.scanPulse = true;
  t.sim.runTicks(2);
}

function trackLesson(t, signalId) {
  const row = t.events.results.at(-1).signals.find(signal => signal.id === signalId);
  assert.equal(row.discovery.lesson, true);
  t.bus.emit('signal:track', { signalId, source: 'keyboard' });
  assert.equal(t.state.signalInvestigation.trackedId, signalId);
  assert.deepEqual(t.events.courses[0].pos, row.discovery.actionPos);
  assert.equal(t.events.courses[0].reason, row.discovery.sentence);
}

test('a tracked wreck with a buyer lesson survives another pulse and finishes once at the wreck', () => {
  const t = boot();
  const wreck = t.sim.spawn({
    type: 'wreck', team: 2, pos: { x: 400, z: 0 }, radius: 10, mass: 0, collides: false,
    data: { wreckClass: 'hauler', salvagePool: { cmdty_ore_iron: 4 } },
  });
  pulse(t);
  const signalId = `signal:entity:${wreck.id}`;
  assert.equal(wreck.data.scanRevealed.discovery.lesson, true);
  trackLesson(t, signalId);

  t.sim.runTicks(Math.ceil(8.1 / SIM_DT));
  pulse(t);
  assert.equal(t.events.investigated.length, 0);
  t.player.pos.x = wreck.pos.x - 100;
  t.sim.runTicks(2);
  assert.deepEqual(t.events.investigated.map(receipt => receipt.signalId), [signalId]);
  assert.equal(t.state.signalInvestigation.trackedId, null);
});

test('a tracked archive lesson remains repeatable on arrival at its course', () => {
  const t = boot();
  const { x, z } = CERES_WRECK_CATHEDRAL_COURSE_POS;
  t.player.pos = { x: x + 400, z };
  pulse(t);
  const signalId = 'signal:discovery:SF-179';
  trackLesson(t, signalId);

  t.player.pos = { ...t.events.courses[0].pos };
  t.sim.runTicks(Math.ceil(8.1 / SIM_DT));
  pulse(t);
  assert.equal(t.events.investigated.length, 0);
  assert.equal(t.state.signalInvestigation.completed[signalId], undefined);
  assert.ok(t.events.results[1].signals.some(row => row.id === signalId && row.trackable !== false));
});

test('the next pulse drops an identified anomaly from both maps but keeps a triangulated contact', () => {
  const sectorId = 'sector_test_signals';
  const t = boot(sectorId);
  const { state } = t;
  const pois = {};
  state.world.discovery[sectorId] = { pois };
  for (const [poiId, x] of [['poi_close', 400], ['poi_far', 900]]) {
    const anomaly = t.sim.spawn({
      type: 'fx', team: 2, pos: { x, z: 0 }, radius: 10, mass: 0, collides: false,
      data: { poi: true, poiId, poiType: 'anomaly', requiresTriangulation: true, anomalyTriangulated: true },
    });
    state.world.activeSector.pois.push({
      id: anomaly.id, poiId, type: 'anomaly', pos: { ...anomaly.pos },
      requiresTriangulation: true, anomalyTriangulated: true,
    });
    pois[poiId] = { discovered: true, triangulated: true, identified: false, type: 'anomaly' };
  }

  pulse(t);
  assert.deepEqual(state.world.scanPings[sectorId].map(ping => ping.id), ['poi_close', 'poi_far']);

  // world.js proximity identification at distSq <= sr * sr * 0.25:
  //   rec.identified = true;
  //   rec.identifiedAt = Number(state.simTime) || 0;
  pois.poi_close.identified = true;
  pois.poi_close.identifiedAt = state.simTime;
  t.sim.runTicks(Math.ceil(8.1 / SIM_DT));
  pulse(t);

  assert.deepEqual(state.world.scanPings[sectorId].map(ping => ping.id), ['poi_far']);
  assert.deepEqual(chartPingCourseTargets(state, sectorId).map(row => row.targetEntityId), ['poi_far']);
  assert.deepEqual(minimapPingCourses(state).map(row => row.targetEntityId), ['poi_far']);
});

test('published-grid pulse retains off-grid service POI once, dedups indexed wreck, and never appends to the roster', () => {
  const t = boot('sector_test_signals');
  const { state } = t;
  const wreck = t.sim.spawn({
    type: 'wreck', team: 2, pos: { x: 400, z: 0 }, radius: 10, mass: 0, collides: false,
    data: { wreckClass: 'hauler', salvagePool: { cmdty_ore_iron: 4 } },
  });
  // Noncolliding service POI: a wreck-site POI over an fx holder, binned far away
  // at publish time and brought into pulse range later in the same step.
  const servicePoi = t.sim.spawn({
    type: 'fx', team: 2, pos: { x: 5000, z: 0 }, radius: 10, mass: 0, collides: false,
    data: {
      poi: true, poiId: 'poi_service_q07', poiType: 'wreck', hidden: true,
      wreckClass: 'hauler', salvagePool: { cmdty_ore_iron: 2 },
    },
  });
  const poiEntry = {
    id: servicePoi.id, poiId: 'poi_service_q07', type: 'wreck',
    pos: { ...servicePoi.pos }, hidden: true,
  };
  state.world.activeSector.pois.push(poiEntry);
  const farContact = t.sim.spawn({
    type: 'ship', team: 2, pos: { x: 4000, z: 0 }, radius: 10, mass: 0, collides: false, data: {},
  });

  buildStepSpatialQuery(state);
  assert.equal(hasStepSpatialQuery(state), true, 'step grid published after the real roster is in place');

  farContact.pos.x = 5200;
  syncStepSpatialQuery(state, SIM_DT);

  // The service POI arrives in range after the sync: its grid row still bins at
  // 5000, so queryNearbyEntities misses it and the supplemental active-sector
  // POI lookup must retain it in the scanner-owned scratch instead.
  servicePoi.pos = { x: 600, z: 0 };
  poiEntry.pos = { x: 600, z: 0 };

  const rosterBefore = state.entityList.map((entity) => entity.id);
  const completed = [];
  t.bus.on('scan:completed', (payload) => completed.push(payload));
  state.input.actions.scanPulse = true;
  t.sim.registry.get('scanner').update(SIM_DT, state);

  assert.equal(completed.length, 1);
  assert.equal(completed[0].found.wrecks, 2,
    'indexed wreck counted once (grid + supplemental lane deduped) plus the off-grid service POI once');
  assert.equal(completed[0].found.anomalies, 0);
  assert.equal(wreck.data.scanned, true);
  assert.equal(servicePoi.data.scanned, true,
    'off-grid service POI reached the pulse loop via supplemental retention');
  assert.ok(servicePoi.data.pingedUntil > state.simTime);

  assert.equal(t.events.results.length, 1);
  const signalIds = t.events.results[0].signals.map((signal) => signal.id);
  assert.equal(signalIds.filter((id) => id === `signal:entity:${wreck.id}`).length, 1);
  assert.equal(signalIds.filter((id) => id === 'signal:poi:poi_service_q07').length, 1);
  assert.equal(signalIds.some((id) => id === `signal:entity:${farContact.id}`), false,
    'out-of-range contact stays out of the pulse');
  assert.notEqual(farContact.data.scanned, true);
  assert.deepEqual(state.entityList.map((entity) => entity.id), rosterBefore,
    'borrowed roster order and length are untouched by supplemental appends');
});

test('a recycled numeric id never inherits the dead holder scan or completed custody', () => {
  const t = boot();
  const first = t.sim.spawn({
    type: 'ship', team: 2, pos: { x: 400, z: 0 }, radius: 10, mass: 0, collides: false, data: {},
  });
  pulse(t);
  const signalId = `signal:entity:${first.id}`;
  assert.equal(t.state.signalInvestigation.records[signalId]?.scanCount, 1, 'fixture: first holder scanned once');
  t.bus.emit('signal:surveyFiled', { signalId });
  assert.ok(t.state.signalInvestigation.completed[signalId], 'fixture: first holder completed before dying');
  t.events.investigated.length = 0; // the staging completion itself legitimately filed once

  // Death hands the numeric id back to the allocator; the next spawn takes it (LIFO reuse).
  first.alive = false;
  t.sim.runTicks(2);
  const second = t.sim.spawn({
    type: 'ship', team: 2, pos: { x: 400, z: 0 }, radius: 10, mass: 0, collides: false, data: {},
  });
  assert.equal(second.id, first.id, 'fixture: allocator recycled the dead holder numeric id');
  assert.notEqual(second.occupantGeneration, first.occupantGeneration,
    'fixture: the recycled holder is a different body (fresh occupant generation)');

  t.sim.runTicks(Math.ceil(8.1 / SIM_DT));
  pulse(t);
  const record = t.state.signalInvestigation.records[signalId];
  assert.equal(record?.scanCount, 1, 'second holder earns its own first scan, not the dead holder count');
  assert.equal(record?.status, 'detected');
  assert.equal(t.state.signalInvestigation.completed[signalId], undefined,
    'dead holder completed custody does not suppress the new body');
  assert.equal(t.events.investigated.length, 0, 'no investigation receipt is replayed for the new body');
});

test('descriptor gain and a later durable binding never purge the same body custody', () => {
  const t = boot();
  const done = t.sim.spawn({
    type: 'ship', team: 2, pos: { x: 400, z: 0 }, radius: 10, mass: 0, collides: false, data: {},
  });
  const live = t.sim.spawn({
    type: 'ship', team: 2, pos: { x: 500, z: 0 }, radius: 10, mass: 0, collides: false, data: {},
  });
  pulse(t);
  const doneSig = `signal:entity:${done.id}`;
  const liveSig = `signal:entity:${live.id}`;
  assert.equal(t.state.signalInvestigation.records[liveSig]?.scanCount, 1, 'fixture: live holder scanned once');
  t.bus.emit('signal:surveyFiled', { signalId: doneSig });
  assert.ok(t.state.signalInvestigation.completed[doneSig], 'fixture: holder completed pre-mutation');
  t.events.investigated.length = 0;
  // Descriptors the mint-time stamp never captured appear on both live bodies.
  for (const ship of [done, live]) {
    ship.data.role = 'hauler';
    ship.data.displayName = 'MV Gain';
  }
  t.sim.runTicks(Math.ceil(8.1 / SIM_DT));
  pulse(t);
  assert.equal(t.state.signalInvestigation.records[liveSig]?.scanCount, 2,
    'descriptor gain carries the scan count instead of purging the same body');
  assert.ok(t.state.signalInvestigation.completed[doneSig], 'completed custody survives descriptor gain');
  assert.equal(t.events.investigated.length, 0, 'no second investigation for the completed holder');
  // A transient→durable flip (worldRecordId binds after minting) is the same body too.
  live.data.worldRecordId = 'record_gain_flip';
  t.sim.runTicks(Math.ceil(8.1 / SIM_DT));
  pulse(t);
  assert.equal(t.state.signalInvestigation.records[liveSig]?.scanCount, 3,
    'durable flip carries the scan count instead of purging');
  assert.equal(t.state.signalInvestigation.records[liveSig]?.entityStable?.durable, true,
    'fixture: the carried record now stamps durable');
});

test('a recycled-id purge clears receipts, clue, discovery and tracking together', () => {
  const t = boot();
  const rich = t.sim.spawn({
    type: 'ship', team: 2, pos: { x: 400, z: 0 }, radius: 10, mass: 0, collides: false,
    data: { role: 'hauler', name: 'MV Rich', destPos: { x: 900, z: 0 }, falseManifest: { cargoHint: 'declared bulk ore freight' } },
  });
  const plain = t.sim.spawn({
    type: 'ship', team: 2, pos: { x: 500, z: 0 }, radius: 10, mass: 0, collides: false, data: {},
  });
  pulse(t);
  const richSig = `signal:entity:${rich.id}`;
  const plainSig = `signal:entity:${plain.id}`;
  const own = () => t.state.signalInvestigation;
  assert.equal(own().records[richSig]?.scanCount, 1, 'fixture: rich holder scanned');
  assert.ok(own().clues.subjects[`manifest:${rich.id}`], 'fixture: shipment clue subject filed for rich holder');
  assert.ok(Object.values(own().discoveryMemory.subjects).some((row) => row.entityId === rich.id),
    'fixture: discovery subject filed for rich holder');
  t.bus.emit('signal:track', { signalId: plainSig, source: 'test' });
  assert.equal(own().trackedId, plainSig, 'fixture: plain holder tracked');
  t.bus.emit('signal:surveyFiled', { signalId: richSig });
  assert.ok(own().completed[richSig], 'fixture: rich holder completed');
  assert.ok(own().receipts.some((row) => row.signalId === richSig), 'fixture: rich receipt filed');
  t.events.investigated.length = 0;

  rich.alive = false;
  plain.alive = false;
  t.sim.runTicks(2);
  const richNext = t.sim.spawn({
    type: 'ship', team: 2, pos: { x: 400, z: 0 }, radius: 10, mass: 0, collides: false, data: {},
  });
  const plainNext = t.sim.spawn({
    type: 'ship', team: 2, pos: { x: 500, z: 0 }, radius: 10, mass: 0, collides: false, data: {},
  });
  assert.equal(richNext.id, rich.id, 'fixture: rich number recycled first (free pool order)');
  assert.equal(plainNext.id, plain.id, 'fixture: plain number recycled second (free pool order)');
  assert.notEqual(plainNext.occupantGeneration, plain.occupantGeneration, 'fixture: plain holder is a fresh body');
  assert.notEqual(richNext.occupantGeneration, rich.occupantGeneration, 'fixture: rich holder is a fresh body');

  t.sim.runTicks(Math.ceil(8.1 / SIM_DT));
  pulse(t);
  assert.equal(own().records[richSig]?.scanCount, 1, 'rich number starts its own first scan');
  assert.equal(own().records[richSig]?.status, 'detected');
  assert.equal(own().completed[richSig], undefined, 'dead holder completed custody purged');
  assert.equal(own().receipts.some((row) => row.signalId === richSig), false, 'dead holder receipt leaves the ledger');
  assert.equal(own().clues.subjects[`manifest:${rich.id}`], undefined, 'dead holder clue subject purged');
  assert.equal(Object.values(own().discoveryMemory.subjects).some((row) => row.entityId === rich.id), false,
    'dead holder discovery subjects purged');
  assert.equal(own().records[plainSig]?.scanCount, 1, 'plain number starts its own first scan');
  assert.equal(own().trackedId, null, 'tracked pointer purged with the dead holder, not aliased to the new body');
  assert.equal(t.events.investigated.length, 0, 'no investigation is replayed for recycled holders');
});

test('a legacy unstamped tracked record fails closed in deserialize instead of following the numeric holder', () => {
  const t = boot();
  const ship = t.sim.spawn({
    type: 'ship', team: 2, pos: { x: 400, z: 0 }, radius: 10, mass: 0, collides: false, data: {},
  });
  pulse(t);
  const signalId = `signal:entity:${ship.id}`;
  t.bus.emit('signal:track', { signalId, source: 'test' });
  assert.equal(t.state.signalInvestigation.trackedId, signalId, 'fixture: tracked pre-serialize');
  // Pre-stamp legacy bytes: the same saved slice with entityStable stripped, as a save
  // written before stamps existed would carry it, fed through the real owner restore.
  const slice = JSON.parse(JSON.stringify(t.sim.registry.get('scanner').serialize()));
  delete slice.records[signalId].entityStable;
  t.sim.registry.get('scanner').deserialize(slice);
  assert.equal(t.state.signalInvestigation.trackedId, null, 'unstamped tracked custody fails closed at deserialize');
  assert.equal(t.state.signalInvestigation.records[signalId]?.scanCount, 1, 'the legacy record itself still restores');
  t.player.pos.x = ship.pos.x - 50;
  t.sim.runTicks(3);
  assert.equal(t.events.investigated.length, 0, 'the bare numeric holder is never finished by legacy tracking');
});

test('a sparse-stamped transient record fails closed when Continue renumbers its body', () => {
  const first = boot();
  const rich = first.sim.spawn({
    type: 'ship', team: 2, pos: { x: 400, z: 0 }, radius: 10, hull: 100,
    flags: { persistent: true }, data: { role: 'hauler', name: 'MV Rich', destPos: { x: 900, z: 0 } },
  });
  const sparse = first.sim.spawn({
    type: 'ship', team: 2, pos: { x: 250, z: 0 }, radius: 10, hull: 100,
    flags: { persistent: true }, data: { fixtureTag: 'sparse' },
  });
  pulse(first);
  const richSig = `signal:entity:${rich.id}`;
  const sparseSig = `signal:entity:${sparse.id}`;
  const slice = JSON.parse(JSON.stringify(first.sim.registry.get('scanner').serialize()));
  assert.equal(slice.records[sparseSig]?.entityStable?.durable, false);
  assert.deepEqual(Object.keys(slice.records[sparseSig].entityStable.stamp).sort(),
    ['occupantGeneration', 'type'], 'sparse stamp carries no non-type descriptor');

  // Fresh realm: both bodies return under new numbers, with an explicit old -> new remap.
  const second = boot();
  const richMoved = second.sim.spawn({
    id: 501, type: 'ship', team: 2, pos: { x: 400, z: 0 }, radius: 10, hull: 100,
    flags: { persistent: true }, data: { role: 'hauler', name: 'MV Rich', destPos: { x: 900, z: 0 } },
  });
  const sparseMoved = second.sim.spawn({
    id: 502, type: 'ship', team: 2, pos: { x: 250, z: 0 }, radius: 10, hull: 100,
    flags: { persistent: true }, data: { fixtureTag: 'sparse' },
  });
  assert.notEqual(richMoved.id, rich.id); assert.notEqual(sparseMoved.id, sparse.id);
  second.state.sessionEntityIdRemap = new Map([
    [String(rich.id), richMoved.id], [String(sparse.id), sparseMoved.id],
  ]);
  second.sim.registry.get('scanner').deserialize(slice);
  second.bus.emit('save:loaded', { slot: 'quick' });
  const own = second.state.signalInvestigation;
  assert.equal(own.records[`signal:entity:${richMoved.id}`]?.scanCount, 1,
    'descriptor-stamped transient record rebinds through the remap');
  assert.equal(own.records[richSig], undefined, 'rich custody leaves the stale number');
  assert.equal(own.records[sparseSig], undefined,
    'sparse custody purges fail-closed instead of migrating to the renumbered body');
  assert.equal(own.records[`signal:entity:${sparseMoved.id}`], undefined,
    'the renumbered body starts unrecorded');
});

test('a descriptor-stamped transient record survives Continue when its saved id is kept', () => {
  const first = boot();
  const rich = first.sim.spawn({
    type: 'ship', team: 2, pos: { x: 400, z: 0 }, radius: 10, hull: 100,
    flags: { persistent: true }, data: { role: 'hauler', name: 'MV Rich', destPos: { x: 900, z: 0 } },
  });
  pulse(first);
  const signalId = `signal:entity:${rich.id}`;
  first.bus.emit('signal:track', { signalId, source: 'test' });
  const slice = JSON.parse(JSON.stringify(first.sim.registry.get('scanner').serialize()));

  const second = boot();
  second.sim.spawn({ id: 900, type: 'debris', team: 2, pos: { x: 0, z: 0 }, radius: 1, hull: 1, data: {} });
  const moved = second.sim.spawn({
    id: rich.id, type: 'ship', team: 2, pos: { x: 400, z: 0 }, radius: 10, hull: 100,
    flags: { persistent: true }, data: { role: 'hauler', name: 'MV Rich', destPos: { x: 900, z: 0 } },
  });
  assert.equal(moved.id, rich.id, 'the restored body keeps the saved number');
  assert.notEqual(moved.occupantGeneration, rich.occupantGeneration, 'a restore mints a fresh generation');
  second.state.sessionEntityIdRemap = new Map([[String(rich.id), rich.id]]);
  second.sim.registry.get('scanner').deserialize(slice);
  second.bus.emit('save:loaded', { slot: 'quick' });
  const own = second.state.signalInvestigation;
  assert.equal(own.records[signalId]?.scanCount, 1, 'custody stays on the saved id');
  assert.equal(own.trackedId, signalId, 'tracking stays on the saved id');
  assert.equal(own.records[signalId].entityStable.stamp.occupantGeneration, moved.occupantGeneration,
    'the refreshed stamp names the live occupant generation');
});

test('a renumber swap cycle keeps each body custody on its own hull', () => {
  const wreckSpec = (recordId, x, id) => ({
    type: 'wreck', team: 2, ...(id ? { id } : {}), pos: { x, z: 0 }, radius: 10, hull: 1, mass: 0,
    collides: false, data: { worldRecordId: recordId, wreckClass: 'hauler', salvagePool: { cmdty_ore_iron: 4 } },
  });
  const first = boot();
  const aBody = first.sim.spawn(wreckSpec('record_swap_a', 400));
  const bBody = first.sim.spawn(wreckSpec('record_swap_b', 300));
  pulse(first);
  const aSig = `signal:entity:${aBody.id}`;
  const bSig = `signal:entity:${bBody.id}`;
  first.bus.emit('signal:track', { signalId: aSig, source: 'test' });
  first.bus.emit('signal:surveyFiled', { signalId: bSig });
  assert.equal(first.state.signalInvestigation.trackedId, aSig, 'fixture: A tracked pre-save');
  assert.ok(first.state.signalInvestigation.completed[bSig], 'fixture: B completed pre-save');
  const slice = JSON.parse(JSON.stringify(first.sim.registry.get('scanner').serialize()));

  // Fresh realm: the A body now holds B's old number, the B body holds A's (id reservations).
  const second = boot();
  const aAtB = second.sim.spawn(wreckSpec('record_swap_a', 400, bBody.id));
  const bAtA = second.sim.spawn(wreckSpec('record_swap_b', 300, aBody.id));
  assert.equal(aAtB.id, bBody.id, 'fixture: A body now holds B old number');
  assert.equal(bAtA.id, aBody.id, 'fixture: B body now holds A old number');
  second.sim.registry.get('scanner').deserialize(slice);
  second.bus.emit('save:loaded', { slot: 'quick' });
  const own = second.state.signalInvestigation;
  assert.equal(own.records[bSig]?.entityStable?.key, 'record:record_swap_a', 'A custody lands on the A body at B old number');
  assert.equal(own.records[bSig]?.scanCount, 1, 'A scan count intact across the swap');
  assert.equal(own.trackedId, bSig, 'A tracking follows the swap');
  assert.equal(own.records[aSig]?.entityStable?.key, 'record:record_swap_b', 'B custody lands on the B body at A old number');
  assert.ok(own.completed[aSig], 'B completed custody intact across the swap');
  assert.equal(own.completed[aSig].entityId, aBody.id, 'B receipt repoints at the B body current number');
  assert.equal(own.receipts.some((row) => row.signalId === bSig), false, 'no receipt claims the wrong side of the swap');
  second.events.investigated.length = 0;
  pulse(second);
  assert.equal(own.records[bSig]?.scanCount, 2, 'A earns its carried second scan after the swap');
  assert.deepEqual(second.events.investigated, [], 'completed B is not re-earned after the swap');
});

test('Continue preserves both scanned manifests when the two haulers swap numeric IDs', () => {
  const ship = (record, x, id) => ({
    type: 'ship', team: 2, ...(id == null ? {} : { id }), pos: { x, z: 0 }, radius: 10,
    mass: 0, collides: false, data: { worldRecordId: record, role: 'hauler', name: record,
      destPos: { x: 900, z: 0 }, falseManifest: { cargoHint: 'declared bulk ore freight' } },
  });
  const first = boot();
  const a = first.sim.spawn(ship('a', 400));
  const b = first.sim.spawn(ship('b', 500));
  pulse(first);
  const before = first.state.signalInvestigation.clues.subjects;
  const saved = JSON.parse(JSON.stringify(first.sim.registry.get('scanner').serialize()));
  const next = boot();
  next.sim.spawn(ship('a', 400, b.id));
  next.sim.spawn(ship('b', 500, a.id));
  next.sim.registry.get('scanner').deserialize(saved);
  next.bus.emit('save:loaded', { slot: 'quick' });
  const own = next.state.signalInvestigation;
  for (const [from, to] of [[a.id, b.id], [b.id, a.id]]) {
    const original = before['manifest:' + from];
    assert.ok(original);
    const key = 'manifest:' + to;
    assert.deepEqual(own.clues.subjects[key], { ...original, subjectId: key });
    assert.equal(own.records['signal:entity:' + to].entityStable.key, 'record:' + (from === a.id ? 'a' : 'b'));
  }
});

test('Continue parks a displaced remote scan before another saved hull takes its number', () => {
  const ship = (record, x, id) => ({
    type: 'ship', team: 2, ...(id == null ? {} : { id }), pos: { x, z: 0 }, radius: 10,
    mass: 0, collides: false, data: { worldRecordId: record, role: 'hauler', name: record,
      destPos: { x: 900, z: 0 }, falseManifest: { cargoHint: 'declared bulk ore freight' } },
  });
  const first = boot('sector_ceres_belt');
  const remote = first.sim.spawn(ship('remote', 400));
  const mover = first.sim.spawn(ship('mover', 500));
  pulse(first);
  first.bus.emit('signal:surveyFiled', { signalId: 'signal:entity:' + remote.id });
  const saved = JSON.parse(JSON.stringify(first.sim.registry.get('scanner').serialize()));
  const second = boot('sector_life66_a');
  second.sim.spawn(ship('mover', 500, remote.id));
  second.sim.registry.get('scanner').deserialize(saved);
  second.bus.emit('save:loaded', { slot: 'quick' });
  const own = second.state.signalInvestigation;
  assert.equal(own.records['signal:entity:' + remote.id]?.entityStable.key, 'record:mover');
  assert.ok(own.completed['signal:record:remote'], 'displaced remote survey remains filed');
  assert.ok(own.records['signal:record:remote'].parkedManifest);
  const manifest = own.clues.subjects['manifest:' + remote.id];
  assert.ok(manifest);
  second.state.world.currentSectorId = 'sector_ceres_belt';
  second.bus.emit('sector:enter', { sectorId: 'sector_ceres_belt' });
  assert.equal(own.records['signal:record:remote'], undefined);
  assert.equal(own.clues.subjects['manifest:' + remote.id], manifest, 'retiring the remote preserves the live manifest');
});

test('dormant remote custody survives local numeric reuse, sector entry and a subsequent save', () => {
  const SECTOR_B = 'sector_ceres_belt';
  const SECTOR_A = 'sector_life66_a';
  const durableShip = (record, x, id, name) => ({
    type: 'ship', team: 2, ...(id == null ? {} : { id }), pos: { x, z: 0 }, radius: 10,
    mass: 0, collides: false,
    data: { worldRecordId: record, role: 'hauler', name, destPos: { x: 900, z: 0 },
      falseManifest: { cargoHint: 'declared bulk ore freight' } },
  });
  const localShip = (x, id, name) => ({
    type: 'ship', team: 2, id, pos: { x, z: 0 }, radius: 10, mass: 0, collides: false,
    data: { role: 'hauler', name, destPos: { x: 1200, z: 0 },
      falseManifest: { cargoHint: 'declared water freight' } },
  });
  const byStableKey = (own, key) =>
    Object.values(own.records).find((row) => row.entityStable?.key === key);

  const first = boot(SECTOR_B);
  const remote = first.sim.spawn(durableShip('rec_remote', 400, null, 'MV Remote'));
  const trackedRemote = first.sim.spawn(durableShip('rec_tracked', 500, null, 'MV Tracked'));
  pulse(first);
  const remoteSig = `signal:entity:${remote.id}`;
  const trackedSig = `signal:entity:${trackedRemote.id}`;
  const own1 = first.state.signalInvestigation;
  assert.equal(own1.records[remoteSig]?.scanCount, 1, 'fixture: remote scanned');
  assert.ok(own1.clues.subjects[`manifest:${remote.id}`], 'fixture: remote manifest filed');
  assert.ok(Object.values(own1.discoveryMemory.subjects).some((row) => row.entityId === remote.id),
    'fixture: remote discovery filed');
  first.bus.emit('signal:surveyFiled', { signalId: remoteSig });
  assert.ok(own1.completed[remoteSig], 'fixture: remote completed pre-save');
  first.bus.emit('signal:track', { signalId: trackedSig, source: 'test' });
  assert.equal(own1.trackedId, trackedSig, 'fixture: tracked remote tracked pre-save');
  const originalManifest = JSON.parse(JSON.stringify(own1.clues.subjects[`manifest:${remote.id}`]));
  const originalDiscovery = JSON.parse(JSON.stringify(
    Object.values(own1.discoveryMemory.subjects).find((row) => row.entityId === remote.id)));
  assert.ok(originalManifest && originalDiscovery, 'fixture: originals captured');
  const slice = JSON.parse(JSON.stringify(first.sim.registry.get('scanner').serialize()));
  first.events.investigated.length = 0;

  // Continue into sector A: both remote hulls absent, locals hold both numbers.
  const second = boot(SECTOR_A);
  const localRemote = second.sim.spawn(localShip(400, remote.id, 'MV Local A'));
  const localTracked = second.sim.spawn(localShip(500, trackedRemote.id, 'MV Local B'));
  assert.equal(localRemote.id, remote.id, 'fixture: local A reuses the remote number');
  assert.equal(localTracked.id, trackedRemote.id, 'fixture: local B reuses the tracked number');
  second.sim.registry.get('scanner').deserialize(slice);
  second.bus.emit('save:loaded', { slot: 'quick' });
  const own2 = second.state.signalInvestigation;
  const dormantRemote = byStableKey(own2, 'record:rec_remote');
  assert.equal(dormantRemote?.scanCount, 1, 'dormant remote record survives load in the other sector');
  assert.ok(dormantRemote && own2.completed[dormantRemote.id], 'dormant completed custody survives load');
  assert.equal(own2.trackedId, null, 'dormant tracking is parked, not aliased to a local number');

  pulse(second);
  const localSig = `signal:entity:${localRemote.id}`;
  assert.equal(own2.records[localSig]?.scanCount, 1, 'local reuser earns its own first scan');
  assert.equal(own2.records[localSig]?.entityStable?.key, `entity:${localRemote.id}`,
    'the reused number record belongs to the local transient');
  const dormantAfterPulse = byStableKey(own2, 'record:rec_remote');
  assert.equal(dormantAfterPulse?.scanCount, 1, 'local pulse does not consume the dormant record');
  assert.ok(dormantAfterPulse && own2.completed[dormantAfterPulse.id],
    'local pulse does not purge dormant completed custody');
  assert.deepEqual(dormantAfterPulse.parkedManifest, originalManifest,
    'dormant manifest preserved verbatim while a local holds its number');
  assert.equal(own2.clues.subjects[`manifest:${remote.id}`]?.claim, 'declared water freight',
    'local manifest owns the reused numeric subject');
  assert.equal(own2.discoveryMemory.subjects[`worker:${remote.id}`]?.pos?.x, 1200,
    'local discovery owns the reused worker subject');
  assert.equal(second.events.investigated.length, 0, 'locals earn no investigation in sector A');

  // A subsequent save while the remote hulls are still absent.
  const slice2 = JSON.parse(JSON.stringify(second.sim.registry.get('scanner').serialize()));

  // Later entry back into sector B under fresh runtime numbers.
  const third = boot(SECTOR_B);
  const remote2 = third.sim.spawn(durableShip('rec_remote', 400, remote.id + 1000, 'MV Remote'));
  const tracked2 = third.sim.spawn(durableShip('rec_tracked', 500, trackedRemote.id + 1000, 'MV Tracked'));
  third.sim.registry.get('scanner').deserialize(slice2);
  third.bus.emit('save:loaded', { slot: 'quick' });
  third.bus.emit('sector:enter', { sectorId: SECTOR_B });
  const own3 = third.state.signalInvestigation;
  const freshRemoteSig = `signal:entity:${remote2.id}`;
  const freshTrackedSig = `signal:entity:${tracked2.id}`;
  assert.equal(own3.records[freshRemoteSig]?.entityStable?.key, 'record:rec_remote',
    'remote custody lands on the recovered hull');
  assert.equal(own3.records[freshRemoteSig]?.scanCount, 1,
    'remote scan count carried through dormancy and renumbering');
  assert.ok(own3.completed[freshRemoteSig], 'remote completed custody recovered');
  assert.equal(own3.completed[freshRemoteSig].entityId, remote2.id,
    'remote receipt repoints at the recovered hull');
  assert.ok(own3.receipts.some((row) => row.signalId === freshRemoteSig && row.entityId === remote2.id),
    'remote receipt ledger row repoints too');
  assert.deepEqual(own3.clues.subjects[`manifest:${remote2.id}`],
    { ...originalManifest, subjectId: `manifest:${remote2.id}` },
    'manifest returns to the recovered hull');
  const workerRow = own3.discoveryMemory.subjects[`worker:${remote2.id}`];
  assert.ok(workerRow, 'discovery subject returns to the recovered hull');
  assert.equal(workerRow.entityId, remote2.id);
  assert.deepEqual(workerRow.pos, originalDiscovery.pos,
    'discovery fix is the original, not the local reuser');
  assert.equal(own3.trackedId, freshTrackedSig, 'dormant tracking reattaches to the recovered hull');
  third.bus.emit('signal:track', { signalId: freshTrackedSig, source: 'test' });
  assert.deepEqual(third.events.courses.at(-1).pos, { x: 900, z: 0 },
    're-tracked course aims at the recovered hull lesson fix');
  tracked2.pos = { x: 700, z: 0 };
  third.sim.runTicks(2);
  assert.equal(own3.records[freshTrackedSig]?.pos?.x, 700,
    'tracked record position follows the recovered hull, proving the live binding');

  third.events.investigated.length = 0;
  pulse(third);
  assert.deepEqual(third.events.investigated, [], 'completed remote earns no second investigation');
  assert.equal(own3.records[freshRemoteSig]?.scanCount, 1, 'completed remote is not rescanned');
  third.player.pos = { x: tracked2.pos.x, z: tracked2.pos.z };
  third.sim.runTicks(2);
  assert.deepEqual(third.events.investigated.map((row) => row.signalId), [freshTrackedSig],
    'tracked recovered hull finishes once on arrival');
  assert.equal(third.events.investigated[0].entityId, tracked2.id);
  third.sim.runTicks(120);
  assert.equal(third.events.investigated.length, 1, 'no second finish after arrival');
});

test('a durable hull unloaded to another sector stays dormant when its number is reused, then recovers on return', () => {
  const SECTOR_B = 'sector_ceres_belt';
  const SECTOR_A = 'sector_life66_live_a';
  const ship = (record, x, id, name, hint, destX) => ({
    type: 'ship', team: 2, ...(id == null ? {} : { id }), pos: { x, z: 0 }, radius: 10,
    mass: 0, collides: false,
    data: { ...(record ? { worldRecordId: record } : {}), role: 'hauler', name,
      destPos: { x: destX, z: 0 }, falseManifest: { cargoHint: hint } },
  });
  const t = boot(SECTOR_B);
  const hull = t.sim.spawn(ship('rec_live', 400, null, 'MV Live', 'declared bulk ore freight', 900));
  pulse(t);
  const sig = `signal:entity:${hull.id}`;
  t.bus.emit('signal:track', { signalId: sig, source: 'test' });
  assert.equal(t.state.signalInvestigation.trackedId, sig, 'fixture: hull tracked live');
  const originalManifest = JSON.parse(JSON.stringify(
    t.state.signalInvestigation.clues.subjects[`manifest:${hull.id}`]));
  assert.ok(originalManifest, 'fixture: manifest filed live');

  hull.alive = false;
  t.state.world.currentSectorId = SECTOR_A;
  t.state.world.activeSector = { id: SECTOR_A, pois: [] };
  t.sim.runTicks(2);
  const local = t.sim.spawn(ship(null, 400, null, 'MV Local', 'declared water freight', 1200));
  assert.equal(local.id, hull.id, 'fixture: allocator reuses the unloaded number');
  t.sim.runTicks(Math.ceil(8.1 / SIM_DT));
  pulse(t);
  const own = t.state.signalInvestigation;
  assert.equal(own.records[sig]?.scanCount, 1, 'local earns its own first scan on the reused number');
  assert.equal(own.records[sig]?.entityStable?.key, `entity:${hull.id}`,
    'the reused number record belongs to the local transient');
  const dormant = Object.values(own.records).find((row) => row.entityStable?.key === 'record:rec_live');
  assert.equal(dormant?.scanCount, 1, 'unloaded hull custody dormant, not purged by the local pulse');
  assert.deepEqual(dormant.parkedManifest, originalManifest,
    'unloaded hull manifest preserved while a local holds its number');
  assert.equal(own.trackedId, null, 'tracking parked with the absent hull');

  local.alive = false;
  t.state.world.currentSectorId = SECTOR_B;
  t.state.world.activeSector = { id: SECTOR_B, pois: [] };
  const back = t.sim.spawn(ship('rec_live', 400, null, 'MV Live', 'declared bulk ore freight', 900));
  t.bus.emit('sector:enter', { sectorId: SECTOR_B });
  const freshSig = `signal:entity:${back.id}`;
  assert.equal(own.records[freshSig]?.entityStable?.key, 'record:rec_live',
    'custody recovers onto the returned hull');
  assert.equal(own.records[freshSig]?.scanCount, 1, 'scan count carried through the unload');
  assert.equal(own.trackedId, freshSig, 'tracking follows the returned hull');
  assert.deepEqual(own.clues.subjects[`manifest:${back.id}`],
    { ...originalManifest, subjectId: `manifest:${back.id}` },
    'manifest returns to the returned hull');
  assert.equal(own.discoveryMemory.subjects[`worker:${back.id}`]?.pos?.x, 900,
    'discovery fix is the original hull, not the local reuser');
  t.events.investigated.length = 0;
  t.player.pos = { x: back.pos.x, z: back.pos.z };
  t.sim.runTicks(2);
  assert.deepEqual(t.events.investigated.map((row) => row.signalId), [freshSig],
    'returned hull finishes once on arrival');
});
