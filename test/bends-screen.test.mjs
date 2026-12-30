// Bends-screen (fh2-bends-screen): a slab the pilot catches with telekinesis and holds in
// a charging beam's path blocks the beam through lineOfSight — the beam stops at the slab
// and the hull behind it takes nothing. Release or destruction of the slab restores the
// beam the same tick: no invisible cover lingers.
//
// Run: node --test test/bends-screen.test.mjs
import assert from 'node:assert/strict';
import test from 'node:test';

import { createSimulation } from '../src/core/sim.js';
import { combat } from '../src/systems/combat.js';
import { telekinesis } from '../src/systems/telekinesis.js';
import { witnessLineOfSight, pitchedVolleyLineOfSight } from '../src/combat/lineOfSight.js';

function boot(t) {
  const sim = createSimulation({ seed: 4242, systems: [combat, telekinesis] });
  const { state, bus } = sim;
  state.mode = 'flight';
  const player = sim.spawn({ type: 'ship', pos: { x: 200, z: 0 }, radius: 10, team: 0,
    hull: 100, hullMax: 100, collides: true, data: { defId: 'ship_kestrel' } });
  state.playerId = player.id;
  const shooter = sim.spawn({ type: 'ship', pos: { x: -200, z: 0 }, radius: 10, team: 2,
    hull: 100, hullMax: 100, collides: true, data: {} });
  t.after(() => sim.dispose());
  const clear = () => witnessLineOfSight(state, shooter, player.pos, [player.id]);
  const fireBeam = () => {
    const beam = { from: { x: -200, z: 0 }, to: { x: 400, z: 0 }, ownerId: shooter.id,
      sourceTeam: 2, dpsThisTick: 2, dmgType: 'energy', weaponId: 'wpn_beam_laser_m' };
    state.combat.beams = [beam];
    const hits = [];
    combat._applyBeamDamage.call({ helpers: sim.helpers, bus: sim.bus,
      onHit: (h) => hits.push(h), playerIsDockProtected: () => false }, state);
    return { beam, hits };
  };
  return { sim, state, player, shooter, clear, fireBeam };
}

const payloadSlab = (sim) => sim.spawn({ type: 'payload', pos: { x: 0, z: 0 }, radius: 20,
  hull: 100, hullMax: 100, collides: true, data: { kind: 'payload', payloadType: 'cut_panel' } });

test('a loose payload slab does not screen the line; the caught slab does', (t) => {
  const h = boot(t);
  const slab = payloadSlab(h.sim);
  assert.equal(h.clear(), true, 'a loose payload is no line-of-sight cover');
  let r = h.fireBeam();
  assert.equal(r.hits.some((hit) => hit.targetId === slab.id), true,
    'the loose slab body still absorbs the beam contact itself (combat cover, predates this job)');
  assert.equal(r.hits.some((hit) => hit.targetId === h.player.id), false);

  h.state.player.telekinesis = { phase: 'aim', coldHeld: [slab.id] };
  assert.equal(h.clear(), false, 'the caught slab occludes the line');
  r = h.fireBeam();
  assert.equal(r.hits.some((hit) => hit.targetId === h.player.id), false, 'the hull behind the caught slab takes nothing');
  assert.equal(r.hits.some((hit) => hit.targetId === slab.id), true, 'the slab absorbs the first contact');
  assert.ok(r.beam.to.x < slab.pos.x + slab.radius, 'the beam stops at the slab');
});

test('release restores the line at once — no invisible cover next tick', (t) => {
  const h = boot(t);
  const slab = payloadSlab(h.sim);
  h.state.player.telekinesis = { phase: 'aim', coldHeld: [slab.id] };
  assert.equal(h.clear(), false);
  h.state.player.telekinesis = { phase: 'idle' };
  assert.equal(h.clear(), true, 'the released slab stops screening the line the same call');
  slab.pos.z += 200;
  const r = h.fireBeam();
  assert.equal(r.hits.some((hit) => hit.targetId === h.player.id), true,
    'with the slab gone from the path the beam reaches the hull again');
});

test('destroying the caught slab restores the beam at once', (t) => {
  const h = boot(t);
  const slab = payloadSlab(h.sim);
  h.state.player.telekinesis = { phase: 'aim', coldHeld: [slab.id] };
  assert.equal(h.clear(), false);
  slab.alive = false;
  assert.equal(h.clear(), true, 'a dead slab is no cover, held or not');
});

test('an orbiting plate screens the line until its stamp and slot are released', (t) => {
  const h = boot(t);
  const slab = payloadSlab(h.sim);
  h.state.player.telekinesis = { phase: 'idle', orbit: [{ id: slab.id, angle: 0, cast: 1 }] };
  slab.data.orbitHeld = true;
  slab.data.orbitHeldBy = h.state.playerId;
  assert.equal(h.clear(), false, 'the orbiting plate is cover');
  h.state.player.telekinesis.orbit = [];
  delete slab.data.orbitHeld;
  delete slab.data.orbitHeldBy;
  assert.equal(h.clear(), true, 'the released plate stops screening');
});

test('a stale orbit entry (recycled generation) grants no cover', (t) => {
  const h = boot(t);
  const slab = payloadSlab(h.sim);
  slab.data.orbitHeld = true;
  slab.data.orbitHeldBy = h.state.playerId;
  h.state.player.telekinesis = { phase: 'idle',
    orbit: [{ id: slab.id, generation: slab.occupantGeneration + 99, angle: 0, cast: 1 }] };
  assert.equal(h.clear(), true, 'the entry names a previous occupant of this id, not this slab');
  h.state.player.telekinesis.orbit = [{ id: slab.id, generation: slab.occupantGeneration, angle: 0, cast: 1 }];
  assert.equal(h.clear(), false, 'the matched generation is the held plate');
});

test('pitched volley: cover on a chord blocks the volley; cover on the center line alone does not', (t) => {
  const h = boot(t);
  const slab = payloadSlab(h.sim);
  h.state.player.telekinesis = { phase: 'aim', coldHeld: [slab.id] };
  const volley = [
    { from: { x: -200, z: -60 }, to: { x: 200, z: -60 }, radius: 4 },
    { from: { x: -200, z: 60 }, to: { x: 200, z: 60 }, radius: 4 },
  ];
  const volleyClear = () => pitchedVolleyLineOfSight(h.state, h.shooter, h.player.pos, [h.player.id], volley);
  assert.equal(h.clear(), false, 'the slab on the center line blocks the witness ray');
  assert.equal(volleyClear(), true, 'but no chord passes through it, so the volley is clear');
  slab.pos.z = 60;
  assert.equal(volleyClear(), false, 'moved onto a chord, the held slab blocks that shot');
});

test('control: a loose asteroid already occludes, held or not', (t) => {
  const h = boot(t);
  const rock = h.sim.spawn({ type: 'asteroid', pos: { x: 0, z: 0 }, radius: 20,
    hull: 100, hullMax: 100, collides: true });
  assert.equal(h.clear(), false, 'loose rock cover predates this job and still holds');
  h.state.player.telekinesis = { phase: 'aim', coldHeld: [rock.id] };
  assert.equal(h.clear(), false);
});
