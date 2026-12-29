import assert from 'node:assert/strict';
import test from 'node:test';
import { readExternalPhysicsFeedback } from '../src/core/physicsAuthority.js';
import { sectorLocalToGlobalForSector } from '../src/data/sectorCoordinates.js';
import { TRITON_WAKE as wake } from '../src/data/tritonWake.js';
import { makeRescueCastSpecs } from '../src/onboarding/rescueOpening.js';
import { updateTritonWake } from '../src/systems/tritonWake.js';
import { getSearchTargets, resolveGalaxyMapPrimaryAction } from '../src/ui/chart/chartScreen.js';
import { distance, fly, speed } from './helpers/frontierLandmarkPilot.mjs';

const start = () => ({ x: wake.start.x - 95, z: wake.start.z });

for (const view of ['overhead', 'racing']) {
  test('Wake Marker · ' + view + ' · request one foil, tow around the bend and cut toward Wake Lab', async t => {
    const f = await fly(t, wake.sectorId, view, start(), 0, view === 'racing' ? 73311 : 4242);
    const { pilot, step, hold, tap, snap, find, state, sim, notes, impacts } = f;
    const machinery = sim.registry.get('environmentalMachinery');
    assert.ok(notes.some(v => v?.includes('C pulse for a tow')));
    assert.ok(!find(d => d.tritonFoil));
    tap('KeyC');
    const foil = find(d => d.tritonFoil);
    assert.ok(foil?.physicsBody?.dynamic);
    assert.equal(foil.mass, 88);
    hold('KeyX', true);
    tap('KeyF', foil);
    assert.equal(state.player.tether?.targetId, foil.id);
    step(30);
    assert.ok(speed(foil) < 1, 'the brake keeps the foil furled');
    hold('KeyX', false);
    let riding = false, deepest = 0, margin = Infinity;
    for (let j = 0; j < 45 && pilot.pos.x < wake.start.x + 1015; ++j) {
      // Coast. In Chase, dive on the last blue crest.
      hold('KeyW', view === 'racing' && pilot.pos.x > wake.start.x + 655);
      step(10);
      riding ||= machinery._wakeRig.riding;
      deepest = Math.min(deepest, pilot.pos.z - wake.start.z);
      margin = Math.min(margin, distance(pilot.pos, foil.pos));
      assert.equal(state.player.tether?.targetId, foil.id);
    }
    assert.ok(riding && deepest < -115 && margin > pilot.radius + foil.radius + 6, JSON.stringify([riding, deepest, margin]));
    assert.ok(pilot.pos.x > wake.start.x + wake.cut && pilot.pos.x < wake.start.x + wake.length);
    assert.ok(speed(pilot) > 300, JSON.stringify(snap(pilot)));
    if (view === 'racing') assert.ok(pilot.pos.y < wake.deep);
    tap('KeyF', foil);
    hold('KeyW', false);
    assert.ok(!state.player.tether?.active);
    assert.ok(notes.some(v => v?.includes('X brake for Wake Lab')), JSON.stringify(notes));
    step(20);
    assert.ok(speed(pilot) > 350);
    hold('KeyX', true);
    step(160);
    assert.ok(pilot.alive && speed(pilot) < 24);
    const lab = sectorLocalToGlobalForSector({ x: 480, z: -980 }, wake.sectorId);
    assert.ok(distance(lab, pilot.pos) > 220 && distance(lab, pilot.pos) < 720);
    assert.deepEqual(impacts, []);
    if (view === 'overhead') {
      hold('KeyX', false);
      hold('KeyS', true);
      for (let i = 0; i < 720 && pilot.pos.x > wake.start.x + 780; ++i) step();
      hold('KeyS', false);
      hold('KeyX', true);
      for (let n = 0; n < 12 && machinery._wakeRig?.hauled; ++n) step(60);
      assert.ok(distance(foil.pos, wake.start) < 3 && speed(foil) < 1, JSON.stringify(snap(foil)));
      assert.deepEqual(impacts, []);
    }
    sim.bus.emit('sector:exit', { sectorId: wake.sectorId });
    sim.bus.flush();
    assert.equal(machinery._wakeRig, null);
    assert.ok(!find(d => d.tritonFoil));
  });
}

test('Wake Marker · solo coast across the mouth is a protected current, no tow needed', async t => {
  const { pilot, hold, step, sim, state, find } = await fly(t, wake.sectorId, 'overhead', start(), 0);
  const machinery = sim.registry.get('environmentalMachinery');
  hold('KeyW', true);
  for (let i = 0; i < 170 && !machinery._wakeRig?.riding; ++i) step();
  assert.equal(machinery._wakeRig?.riding, true);
  hold('KeyW', false);
  step(40);
  const flow = readExternalPhysicsFeedback(pilot);
  assert.ok(state.tick - flow?.tick <= 1);
  assert.ok(flow?.deltaX > 0 && flow?.deltaV < .14);
  assert.ok(flow?.deltaZ < 0);
  hold('KeyX', true);
  step(3);
  assert.equal(machinery._wakeRig.riding, false);
  assert.ok(!find(d => d.tritonFoil));
});

test('a scan from the charted Wake Marker calls a single reachable foil with remapped guidance', async t => {
  const origin = sectorLocalToGlobalForSector({ x: -1298, z: -535 }, wake.sectorId);
  const goal = start();
  const f = await fly(t, wake.sectorId, 'overhead', origin, Math.PI);
  const { pilot, state, tap, hold, step, notes, impacts, find } = f;
  state.settings.controls = { bindings: { scanPulse: ['KeyK'], tether: ['KeyL'] } };
  tap('KeyK');
  const foil = find(d => d.tritonFoil);
  assert.ok(foil);
  assert.ok(notes.some(v => v?.includes('SE') && v.includes('L rope the foil')), JSON.stringify(notes));
  const hits = getSearchTargets(state, 'local', wake.sectorId).filter(v => v.name?.includes('Wake Marker'));
  assert.equal(hits[0]?.id, wake.poiId);
  const course = resolveGalaxyMapPrimaryAction(state, hits[0]).coursePayload;
  assert.ok(distance(course.pos, origin) < course.arrivalRadius);
  // Skirt the debris field off the marker, then turn down the white arrows.
  for (const mark of [{ x: goal.x + 225, z: origin.z }, goal]) {
    for (let i = 0; i < 630 && distance(mark, pilot.pos) > 6; i++) {
      const dx = mark.x - pilot.pos.x, dz = mark.z - pilot.pos.z;
      const k = Math.min(2.2, 125 / distance(mark, pilot.pos));
      const x = dx * k - pilot.vel.x, z = dz * k - pilot.vel.z;
      const forward = x * Math.cos(pilot.rot) + z * Math.sin(pilot.rot);
      const side = z * Math.cos(pilot.rot) - x * Math.sin(pilot.rot);
      hold('KeyW', forward > 4);
      hold('KeyS', forward < -4);
      hold('Period', side > 4);
      hold('Comma', side < -4);
      step();
    }
    for (const code of ['KeyW', 'KeyS', 'Period', 'Comma']) hold(code, false);
  }
  hold('KeyX', true);
  step(40);
  assert.deepEqual(impacts, []);
  assert.ok(distance(pilot.pos, goal) < 12);
  // Stunt-linked loads may already be present at the save:loaded seam.
  f.sim.bus.emit('save:loaded', {});
  f.sim.bus.flush();
  step(2);
  assert.equal(f.sim.registry.get('environmentalMachinery')._wakeRig?.foil, foil);
  tap('KeyK');
  assert.equal(state.entityList.filter(e => e.alive && e.data?.tritonFoil).length, 1);
  tap('KeyL', foil);
  assert.equal(state.player.tether?.targetId, foil.id);
});

test('the cradle refuses a replayed pulse and never inserts a foil into another hull', async t => {
  const { pilot, state, sim, tap, notes, find, hold, step } = await fly(t, wake.sectorId, 'overhead', { ...wake.start }, 0);
  let pulse;
  sim.bus.on('scan:pulse', e => { pulse = e; });
  tap('KeyC');
  assert.ok(notes.some(v => v?.includes('Back up to white')));
  assert.equal(find(d => d.tritonFoil), undefined);
  hold('KeyS', true);
  for (let i = 0; i < 150 && pilot.pos.x > wake.start.x - 65; ++i) step();
  hold('KeyS', false);
  hold('KeyX', true);
  step(35);
  assert.ok(distance(pilot.pos, start()) < 45);
  sim.bus.emit('scan:pulse', { ...pulse, simTime: state.simTime, pos: { ...pilot.pos } });
  sim.bus.flush();
  assert.equal(find(d => d.tritonFoil), undefined);
  step(480);
  // A fresh sandbox can offer its training rock off the port arrow.
  const { rock } = makeRescueCastSpecs(pilot.pos, () => .5);
  rock.pos = { x: wake.start.x - 12, z: wake.start.z - 35 };
  const body = sim.spawn(rock);
  tap('KeyC');
  const foil = find(d => d.tritonFoil);
  assert.ok(foil && body.alive);
  assert.ok(foil.pos.z > wake.start.z);
  assert.ok(distance(foil.pos, body.pos) > body.radius + 24);
});

test('no gust on an autopilot, teleport, race, reverse approach or crossing high above the wake', () => {
  for (const kind of ['auto', 'jump', 'race', 'reverse', 'altitude', 'outside', 'clean']) {
    const backwards = kind === 'reverse';
    const p = { id: 1, alive: true, mass: 20, type: 'ship', isPlayer: true, vel: { x: backwards ? -240 : 240, z: 0 },
      pos: { ...wake.start, y: kind === 'altitude' ? 65 : 0 } };
    p.pos.x += backwards ? 2 : kind === 'jump' ? -211 : -2;
    if (kind === 'outside') p.pos.z += 120;
    const state = { mode: 'flight', run: { kind: 'adventure' }, tick: 1, playerId: 1, entities: new Map([[1,p]]),
      world: { currentSectorId: wake.sectorId, activeSector: { pois: [{ poiId: wake.poiId, pos: wake.start }] } },
      missions: { active: kind === 'race' ? [{ status: 'active', type: 'race' }] : [] },
      nav: { autopilot: { active: kind === 'auto' } } };
    const host = { state, bus: { emit() {} } };
    updateTritonWake(host, state, 1 / 60);
    state.tick++;
    p.pos.x = wake.start.x + (backwards ? -2 : 2);
    updateTritonWake(host, state, 1 / 60);
    assert.equal(!!host._wakeRig?.riding, kind === 'clean', kind);
  }
});
