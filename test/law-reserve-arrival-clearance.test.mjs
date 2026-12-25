// Security reserves launch into a clear frame, never stacked into one firing lane (ledger row D197).
//
// pullIntoFrame (src/law/authorityResponse.js) projects every reserve's station launch onto a 63 WU ring about the
// offender so the answering patrol is on camera. Three reserves 5-19 WU apart overlap (hull radius 18): two sat on top
// of each other and fired into allied hulls, so a sustained assault on Coalition HQ never produced a kill in 240 s of
// sim time (the lethal response in test/law-assault-player-death.test.mjs). _respondersFor now finds a clear slot in the
// frame, defers (retryable, reservations released) while the frame is occupied, and after a bounded number of retries
// launches at the authored slot anyway: a late stacked response beats none.
//
// The fixture is the production system stack at 60 Hz: the trigger is the combat:damage a real landed round emits.

import test from 'node:test';
import assert from 'node:assert/strict';
import { boot, sustainedFireOn } from './helpers/lawAssaultScenario.mjs';

// f5a06207f0 (OUTLAW-HOUR) + bc60494e27 (one law ladder): in this 0.98 sector a first
// priced offence only draws the hail/fine rung, and the dispatch countdown runs only
// while heat holds the intercept tier. Seed two prior priced offences (the assault
// prices the third, full rung) and keep firing every half second so heat stays hot
// through dispatch and any arrival-crowded retries.
function seededBoot() {
  const h = boot();
  h.state.player.heatOffenceCount = 2;
  return h;
}
function assaultFor(h, ticks) {
  for (let left = ticks; left > 0; left -= 60) {
    sustainedFireOn(h.bus, h.player.id, h.station.id);
    h.sim.runTicks(Math.min(60, left));
  }
}

test('reserves arrive on separate hulls: no two overlap at the first dispatch', async () => {
  const h = seededBoot();
  const { sim, state, log } = h;
  await sim.registry.get('physics').prepareBackend(state);
  assaultFor(h, 60 * 12); // heat climbs to intercept ~9 s in; the delay lands the dispatch ~10.3 s
  assert.equal(log.dispatches.length, 1, 'the response launches');
  const arrivals = log.dispatches[0].arrivals;
  assert.equal(arrivals.length, 3);
  for (let a = 0; a < arrivals.length; a++) {
    for (let b = a + 1; b < arrivals.length; b++) {
      const gap = Math.hypot(arrivals[a].pos.x - arrivals[b].pos.x, arrivals[a].pos.z - arrivals[b].pos.z);
      assert.ok(gap >= arrivals[a].radius + arrivals[b].radius,
        `responders ${a} and ${b} start ${gap.toFixed(1)} WU apart, inside their hulls`);
    }
  }
});

test('a crowded arrival frame defers, releases its reservations, and retries once the frame clears', async () => {
  const h = seededBoot();
  const { sim, state, bus, station, player, log } = h;
  await sim.registry.get('physics').prepareBackend(state);
  const blocker = sim.spawn({ type: 'ship', team: 2, pos: { x: player.pos.x + 500, z: player.pos.z }, radius: 700, hull: 100, hullMax: 100, mass: 1e6, data: { ai: { passive: true, lawful: false } } });
  assaultFor(h, 60 * 11); // first dispatch attempt ~10.3 s in (heat-bought delay); retries follow every 0.25 s
  const incident = Object.values(state.lawSecurity.incidents)[0];
  assert.ok(incident);
  assert.equal(incident.spawnBudgetDeferred, 'arrival_crowded');
  assert.equal(log.dispatches.length, 0);
  assert.equal(state.spawnBudget.used, 0, 'unlaunched reservations must be released');
  blocker.alive = false;
  assaultFor(h, 60);
  assert.equal(log.dispatches.length, 1, 'the incident must retry instead of abandoning the response');
  assert.equal(log.dispatches[0].responders.length, 3);
  assert.equal(state.spawnBudget.used, 3, 'only actual launched responders retain slots');
});

test('a frame that never clears still gets its response after the bounded retries', async () => {
  const h = seededBoot();
  const { sim, state, player, log } = h;
  await sim.registry.get('physics').prepareBackend(state);
  sim.spawn({ type: 'ship', team: 2, pos: { x: player.pos.x + 500, z: player.pos.z }, radius: 700, hull: 100, hullMax: 100, mass: 1e6, data: { ai: { passive: true, lawful: false } } });
  assaultFor(h, 60);
  assert.equal(log.dispatches.length, 0, 'still deferring early in the retry window');
  assaultFor(h, 60 * 14); // bounded retries exhaust and launch ~15 s in
  const incident = Object.values(state.lawSecurity.incidents)[0];
  assert.ok(incident.arrivalCrowdedTries >= 8, `the retries were spent (${incident.arrivalCrowdedTries})`);
  assert.equal(log.dispatches.length, 1, 'crime is never left unanswered by a permanently parked crowd');
  assert.equal(log.dispatches[0].responders.length, 3);
  // The incident's own reservation holds exactly its three launched responders;
  // other law claimants (wanted warrant/sweep) may legitimately hold slots by now.
  const own = state.spawnBudget.reservations.get(`law:${log.dispatches[0].incidentId}`);
  assert.equal(own?.count, 3);
  assert.equal(own?.ids.size, 3);
});

test('a field rock on the authored arrival slot moves the launch instead of starting a patrol inside it', async () => {
  // Baseline: where do the three reserves arrive with open space?
  const open = seededBoot();
  await open.sim.registry.get('physics').prepareBackend(open.state);
  assaultFor(open, 60 * 12);
  assert.equal(open.log.dispatches.length, 1);
  const authored = open.log.dispatches[0].arrivals.map((row) => ({ ...row.pos }));

  // Same world, but a 40 WU rock sits exactly on the first reserve's authored slot.
  const rocky = seededBoot();
  await rocky.sim.registry.get('physics').prepareBackend(rocky.state);
  rocky.sim.spawn({ type: 'asteroid', team: 0, pos: { x: authored[0].x, z: authored[0].z }, radius: 40, hull: 1e6, hullMax: 1e6, mass: 1e6, data: {} });
  assaultFor(rocky, 60 * 12);
  assert.equal(rocky.log.dispatches.length, 1, 'the response still launches');
  const arrivals = rocky.log.dispatches[0].arrivals;
  for (const arrival of arrivals) {
    assert.ok(Math.hypot(arrival.pos.x - authored[0].x, arrival.pos.z - authored[0].z) >= 40 + arrival.radius,
      `responder ${arrival.id} starts at ${JSON.stringify(arrival.pos)}, inside the rock at ${JSON.stringify(authored[0])}`);
  }
});

test('a tow payload on the authored arrival slot moves the launch too', async () => {
  const open = seededBoot();
  await open.sim.registry.get('physics').prepareBackend(open.state);
  assaultFor(open, 60 * 12);
  const authored = open.log.dispatches[0].arrivals.map((row) => ({ ...row.pos }));

  const loaded = seededBoot();
  await loaded.sim.registry.get('physics').prepareBackend(loaded.state);
  loaded.sim.spawn({ type: 'payload', team: 0, pos: { x: authored[0].x, z: authored[0].z }, radius: 30, hull: 1e6, hullMax: 1e6, mass: 1e6, data: {} });
  assaultFor(loaded, 60 * 12);
  assert.equal(loaded.log.dispatches.length, 1, 'the response still launches');
  for (const arrival of loaded.log.dispatches[0].arrivals) {
    assert.ok(Math.hypot(arrival.pos.x - authored[0].x, arrival.pos.z - authored[0].z) >= 30 + arrival.radius,
      `responder ${arrival.id} starts inside the payload`);
  }
});
