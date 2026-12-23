// How an Adventure pilot comes by the living pointer: through the real physics, Rope mirror and save path.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createAuthoritativeRuntime } from '../src/runtime/createAuthoritativeRuntime.js';
import { createSimulation } from '../src/core/sim.js';
import { createPointerBond, pointerIsOwed } from '../src/systems/pointerBond.js';
import { POINTER_FIND as FIND } from '../src/data/pointerFind.js';
import { save, runMigrations } from '../src/save/saveSystem.js';
import { pointerAsleep } from '../src/render/targetReticle.js';

function flying(at, systems = []) {
  const bond = createPointerBond();
  const sim = createSimulation({ seed: 127, systems: [bond, ...systems], updateOrder: [bond] });
  const s = sim.state;
  s.mode = 'flight'; s.run = { kind: 'adventure' }; s.world.currentSectorId = FIND.sectorId;
  const ship = sim.spawn({ type: 'ship', team: 0, pos: { ...at }, vel: { x: 0, z: 0 }, hull: 100, hullMax: 100, radius: 8, flags: { persistent: true } });
  s.playerId = ship.id;
  const step = (n = 1) => { for (let i = 0; i < n; i++) { s.simTime += 1 / 60; sim.registry.get('pointerBond').update(1 / 60, s); } };
  const coil = () => s.entityList.find((e) => e.alive !== false && e.data?.pointerCoil);
  return { sim, s, ship, step, coil };
}

test('the ordinary Adventure runs it, and only Adventure', async () => {
  const runtime = createAuthoritativeRuntime({ profileId: 'production', nodeSafeOnly: true, seed: 129 });
  try {
    const state = runtime.state; state.mode = 'flight';
    assert.equal(state.player.pointerBond.awake, false, 'a New Game starts with the plain dot');
    assert.equal(pointerAsleep(state), true);
    const ship = runtime.spawn({ type: 'ship', isPlayer: true, team: 0, pos: { x: FIND.center.x - 100, z: FIND.center.z }, vel: { x: 0, z: 0 }, hull: 100, hullMax: 100, radius: 8 });
    state.playerId = ship.id; state.world.currentSectorId = FIND.sectorId;
    assert.equal(await runtime.getSystem('physics').prepareBackend(state, { reset: true }), true);
    for (let i = 0; i < 30; i++) runtime.step(1 / 60);
    const coil = state.entityList.find((e) => e.alive && e.data?.pointerCoil);
    assert.ok(coil, 'the coil is there when the pilot comes near');
    assert.equal(state.player.pointerBond.coilId, coil.id);
    assert.equal(state.player.pointerBond.awake, false);
  } finally { runtime.dispose(); }
});

test('roped and dragged out of the hull it wakes; touching it or shoving it does not', () => {
  const { sim, s, step, coil } = flying({ x: FIND.center.x - 90, z: FIND.center.z });
  try {
    step(3);
    const c = coil();
    s.player.tether = { active: true, targetId: c.id };
    step(3);
    assert.equal(s.player.pointerBond.awake, false, 'still in the hull');
    c.pos.x = FIND.center.x - FIND.pullOut - 5;
    s.player.tether = { active: false, targetId: null };
    step();
    assert.equal(s.player.pointerBond.awake, false, 'moved, but not on the Rope');
    s.player.tether = { active: true, targetId: c.id };
    step();
    const b = s.player.pointerBond;
    assert.equal(b.awake, true);
    assert.equal(b.x, c.pos.x); assert.equal(b.at, s.simTime);
    assert.equal(pointerAsleep(s), false);
  } finally { sim.dispose(); }
});

test('shooting the coil open wakes it too, so it can never be lost', () => {
  const { sim, s, step, coil } = flying({ x: FIND.center.x - 90, z: FIND.center.z });
  try {
    step(3);
    sim.bus.emit('entity:killed', { id: coil().id });
    assert.equal(s.player.pointerBond.awake, true);
  } finally { sim.dispose(); }
});

test('a pilot who never goes there has it by the second job, and the first job is untouched', () => {
  const story = { id: 'a', source: 'storyInstalled', status: 'active' };
  const board = { id: 'b', source: 'board', status: 'active' };
  const { sim, s, ship, step, coil } = flying({ x: FIND.center.x - 4000, z: 0 });
  try {
    s.missions.active = [story]; s.missions.completedLog = [];
    step(3);
    assert.equal(coil(), undefined, 'nothing is spawned for a pilot who is far away');
    assert.equal(s.player.pointerBond.awake, false);
    assert.deepEqual(s.missions.active, [story]);
    s.missions.active = [board];
    assert.equal(pointerIsOwed(s), false, 'a first job is not the second');
    s.missions.completedLog = [{ success: 0 }, { success: 1 }];
    assert.equal(pointerIsOwed(s), true);
    s.ui.docked = true; step();
    assert.equal(s.player.pointerBond.awake, false, 'it waits until they are flying');
    s.ui.docked = false; step();
    assert.equal(s.player.pointerBond.awake, true);
    assert.equal(s.player.pointerBond.x, ship.pos.x);
  } finally { sim.dispose(); }
});

test('found stays found across a save, and an older pilot already has it', () => {
  const { sim, s, step } = flying({ x: FIND.center.x - 90, z: FIND.center.z }, [save]);
  try {
    step(2);
    s.player.pointerBond = { awake: true, x: 1, z: 2, at: 3, coilId: null };
    const owner = sim.registry.get('save'), envelope = JSON.parse(JSON.stringify(owner.serialize('pointer')));
    s.player.pointerBond = { awake: false };
    assert.equal(owner.loadEnvelope(envelope, 'pointer'), true);
    assert.equal(s.player.pointerBond.awake, true);
  } finally { sim.dispose(); }
  const old = { player: { credits: 5 } };
  assert.equal(runMigrations(old, 37), true);
  assert.deepEqual(old.player.pointerBond, { awake: true });
});

test('Swarm never has to find it', () => {
  assert.equal(pointerAsleep({ run: { kind: 'survival' }, player: { pointerBond: { awake: false } } }), false);
});
