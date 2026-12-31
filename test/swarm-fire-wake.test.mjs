import assert from 'node:assert/strict';
import test from 'node:test';
import * as L from '../src/core/battle/battleLayout.js';
import { INDUCTION_CRUCIBLE as POT } from '../src/data/hazardTotems.js';
import { openingFlight } from './helpers/swarmOpeningFlight.mjs';

test('a Wasp entering the live Crucible trail after the cut pays once, then the trail cools', async t => {
  const { sim, state, bus, tap, step, close } = await openingFlight({ production: true, big: true });
  t.after(close);
  const pot = state.entityList.find(b => b.alive && b.data?.hazardTotem === POT.id);
  assert.ok(pot);
  const deaths = [], awards = [];
  let trail = [], cut;
  bus.on('hazard:fireWake', e => { if (e.entityId === pot.id) trail = e.points; });
  bus.on('hazard:totemMode', e => { if (e.coilId === pot.id && e.mode === 'dormant') cut = state.tick; });
  bus.on('light:killed', e => {
    for (const row of e.rows) deaths.push({ key: row.key, cause: row.cause, paid: row.credited, tick: state.tick });
  });
  bus.on('run:awarded', e => { if (e.reason === 'kill') awards.push(state.tick); });
  const advance = until => { while (state.tick < until) step(); };
  advance(3);
  tap('KeyF', pot.pos);
  for (let n = 0; n < 20 && !trail.length; n++) step();
  assert.equal(state.player.tether.targetId, pot.id);
  const point = trail[0];
  assert.ok(point);
  tap('KeyF', pot.pos);
  for (let n = 0; n < 15 && !cut; n++) step();
  assert.ok(cut && !state.player.tether?.active);

  // Put an unclaimed Wasp on the outer edge of the fire on the next step.
  // Give only the first one a cracked hull so the first burn beat kills it.
  function enter(pos, cracked = false) {
    const table = sim.helpers.lightTable(), { h, body, mark } = table.world;
    const i = Array.from({ length: h[L.H_BHIGH] }, (_, j) => j).find(j => mark.CLASS[j] === L.ENEMY
      && !(mark.FLAGS[j] & L.FLAG_DEAD) && !table.claimed(j) && !body.BURN[j] && body.HULL[j] > 5);
    assert.notEqual(i, undefined);
    const key = `light:${i}:${mark.GEN[i]}`;
    body.X[i] = pos.x + POT.charged.reachWu - 2 - table.origin.x;
    body.Z[i] = pos.z - table.origin.z;
    body.VX[i] = body.VZ[i] = 0;
    if (cracked) body.HULL[i] = 4;
    step();
    return { key, burning: body.BURN[i] > 0, claimed: table.claimed(i) };
  }

  const beat = POT.charged.targetCooldownTicks;
  advance((Math.floor(cut / beat) + 1) * beat - 1);
  const victim = enter(point, true);
  assert.ok(victim.burning && victim.claimed);
  advance(Math.ceil((point.tick + POT.charged.pointLifetimeTicks) / beat) * beat - 1);
  const first = deaths.filter(row => row.key === victim.key);
  assert.equal(first.length, 1);
  assert.ok(first[0].cause === 'fire' && first[0].paid);
  assert.equal(awards.filter(tick => tick === first[0].tick).length, 1);
  assert.equal(trail.length, 0);
  const cold = enter(point);
  assert.ok(!cold.burning && !cold.claimed);
  advance(cut + POT.dormant.periodTicks - 1);
  const ambient = enter(pot.pos);
  assert.ok(ambient.burning && !ambient.claimed);
});
