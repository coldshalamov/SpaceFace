// The Pitborn at the Vesta foundry: a crowd that pays for style, and Ballast against Clatter.
// Run: node --test test/weight-pitborn-519.test.mjs

import assert from 'node:assert/strict';
import test from 'node:test';

import { createSimulation } from '../src/core/sim.js';
import { createBus } from '../src/core/eventBus.js';
import { pitbornCull, ensurePitbornState, cullPurseFor } from '../src/systems/faction_pitborn.js';
import { PITBORN_BALLAST_MATCH, PITBORN_CULL } from '../src/data/factions/pitborn.js';

function boot(t) {
  const bus = createBus();
  const sim = createSimulation({ seed: 4242, bus, systems: [pitbornCull] });
  t.after(() => sim.dispose());
  const { state } = sim;
  state.mode = 'flight';
  const player = sim.spawn({
    type: 'ship', team: 0, pos: { x: 0, z: 0 }, radius: 12, mass: 24, hull: 100, hullMax: 100, collides: true,
  });
  state.playerId = player.id;
  const heard = [];
  for (const ev of ['comms:log', 'economy:grantCredits', 'faction:repDelta']) bus.on(ev, (p) => heard.push({ ev, ...p }));
  const paid = () => heard.filter((p) => p.ev === 'economy:grantCredits').map((p) => p.amount);
  return { sim, state, bus, player, heard, paid, sys: sim.registry.get('pitbornCull') };
}

test('style fills the crowd, it cools, and the desk pays the purse once', (t) => {
  const { sim, state, bus, player, sys, heard, paid } = boot(t);
  const { crowd } = ensurePitbornState(state);
  const points = PITBORN_CULL.stylePoints;
  bus.emit('entity:killed', { id: 1, killerId: player.id });
  bus.emit('entity:killed', { id: 2, killerId: player.id, styleCause: 'impact' });
  bus.emit('entity:killed', { id: 3, killerId: 'npc' });
  assert.equal(crowd.score, points.kill + points.impact, 'only your kills count, and impact reads louder');
  sys.awardCrowdStyle(state, points.multikill);
  assert.equal(heard.filter((p) => p.ev === 'comms:log').length, 1, 'the announcer calls the new tier');
  const before = crowd.score;
  sim.runTicks(120);
  assert.ok(Math.abs(crowd.score - (before - PITBORN_CULL.decayPerS * 2)) < 1e-6);

  crowd.score = 80;
  assert.equal(sys.berthDesk(state).action.id, 'cash');
  sys.berthAct(state, 'cash');
  sys.berthAct(state, 'cash');
  assert.deepEqual(paid(), [cullPurseFor(80)]);
  assert.equal(sys.berthDesk(state).action.id, 'ballast', 'a cold crowd offers the match instead');
});

function startMatch(f) {
  f.sys.berthAct(f.state, 'ballast');
  assert.equal(f.sys.berthDesk(f.state).action, undefined, 'one match at a time');
  f.bus.emit('dock:undocked', {});
  const { match } = ensurePitbornState(f.state);
  return { match, ball: f.state.entities.get(match.ballId) };
}

test('Ballast: scrap sticks to the ball, freight does not, and the heavier ball wins', (t) => {
  const f = boot(t);
  const { sim, state, sys, paid } = f;
  const { match, ball } = startMatch(f);
  assert.equal(ball.data.masslineTetherable, true, 'the ball takes a Rope');
  const scrap = state.entityList.filter((e) => e.data?.name === 'Yard scrap');
  assert.equal(scrap.length, PITBORN_BALLAST_MATCH.scrapCount);
  const freight = sim.spawn({
    type: 'wreck', pos: { ...ball.pos }, radius: 6, mass: 90, hull: 9, hullMax: 9, data: { missionId: 'job' },
  });
  const mass = ball.mass, radius = ball.radius;
  Object.assign(scrap[0].pos, ball.pos);
  sys.update(1 / 60, state);
  assert.equal(ball.mass, mass + scrap[0].mass);
  assert.ok(ball.radius > radius);
  assert.ok(!state.entities.get(scrap[0].id)?.alive);
  assert.equal(freight.alive, true);

  ball.mass = match.clatterMass * 3;
  match.hornAt = state.simTime;
  sys.update(1 / 60, state);
  sys.update(1 / 60, state);
  assert.deepEqual(paid(), [PITBORN_BALLAST_MATCH.winCr], 'the horn pays once');
  assert.match(ball.data.name, /^Ball of /);
  assert.equal(ball.alive, true, 'the ball stays yours to throw');
});

test('losing, jumping out and loading end the match without pay', (t) => {
  const f = boot(t);
  const { match } = startMatch(f);
  match.hornAt = f.state.simTime;
  f.sys.update(1 / 60, f.state);
  assert.equal(ensurePitbornState(f.state).match, null);
  for (const leave of ['sector:exit', 'save:loaded']) {
    startMatch(f);
    f.bus.emit(leave, {});
    assert.equal(ensurePitbornState(f.state).match, null, leave);
  }
  assert.deepEqual(f.paid(), []);
});
