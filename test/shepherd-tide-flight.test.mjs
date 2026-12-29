import assert from 'node:assert/strict';
import test from 'node:test';
import { SHEPHERD12 as tide } from '../src/data/shepherd12.js';
import { sectorLocalToGlobalForSector } from '../src/data/sectorCoordinates.js';
import { shepherd12MemberSpot, shepherd12Shy, shepherd12Cast } from '../src/characters/shepherd12Rules.js';
import { getSearchTargets, resolveGalaxyMapPrimaryAction } from '../src/ui/chart/chartScreen.js';
import { fly, distance, speed } from './helpers/frontierLandmarkPilot.mjs';

function steer(f) {
  const { pilot, step, hold } = f;
  function face(yaw) {
    hold('KeyX', true);
    for (let i = 0; i < 160; ++i) {
      const d = yaw - pilot.rot;
      const delta = Math.atan2(Math.sin(d), Math.cos(d));
      if (Math.abs(delta) < .025) break;
      hold('KeyA', delta < 0);
      hold('KeyD', delta > 0);
      step();
      if (Math.abs(delta) < .25) {
        hold('KeyA', false);
        hold('KeyD', false);
        step(11);
      }
    }
    hold('KeyA', false);
    hold('KeyD', false);
    step(14);
  }
  function go(pos, maxSpeed = 190) {
    const chase = f.state.settings.gameplay.steeringView === 'racing';
    if (chase) face(Math.atan2(pos.z - pilot.pos.z, pos.x - pilot.pos.x));
    hold('KeyX', false);
    for (let j = 0; j < 780 && pilot.alive && distance(pilot.pos, pos) > 8; ++j) {
      const theta = pilot.rot, c = Math.cos(theta), s = Math.sin(theta);
      const k = Math.min(1.75, maxSpeed / distance(pilot.pos, pos));
      const x = k * (pos.x - pilot.pos.x) - pilot.vel.x;
      const z = k * (pos.z - pilot.pos.z) - pilot.vel.z;
      const along = x * c + z * s, across = z * c - x * s;
      if (chase) {
        const brake = distance(pilot.pos, pos) < .43 * speed(pilot) || speed(pilot) > maxSpeed * 1.1;
        hold('KeyX', brake);
        hold('KeyW', along > 4 && !brake);
      } else {
        hold('KeyW', along > 4);
        hold('KeyS', along < -4);
      }
      hold('Period', across > 4);
      hold('Comma', across < -4);
      step();
    }
    for (const key of ['KeyW', 'KeyS', 'Period', 'Comma']) hold(key, false);
    hold('KeyX', true);
    step(28);
    assert.ok(pilot.alive && distance(pilot.pos, pos) < 30, JSON.stringify([f.snap(pilot), f.local(pos), f.impacts]));
  }
  return { face, go };
}

for (const view of ['overhead', 'racing']) test('The Tide · ' + view + ' · cast one strut, brake two and rope the counted fragment', async t => {
  const rock = shepherd12MemberSpot(0), yaw = tide.strayBearingStart;
  const start = { x: rock.x - 90 * Math.cos(yaw), z: rock.z - 90 * Math.sin(yaw) };
  const arrival = sectorLocalToGlobalForSector({ x: -39, z: 10 }, tide.sectorId);
  const heading = Math.atan2(start.z - arrival.z, start.x - arrival.x);
  const f = await fly(t, tide.sectorId, view, arrival, heading, view === 'overhead' ? 4242 : 73311);
  const { state, tap, hold, step, pilot, find, snap, notes, sim, impacts } = f;
  const signal = getSearchTargets(state, 'local', tide.sectorId).find(r => r.name === 'Orcus Signal');
  assert.ok(signal);
  const course = resolveGalaxyMapPrimaryAction(state, signal).coursePayload;
  assert.ok(distance(course.pos, pilot.pos) < course.arrivalRadius, JSON.stringify(course));
  const { face, go } = steer(f);
  go(start);
  face(yaw);
  assert.ok(notes.some(line => line.includes('F rope the amber strut')));
  const stray = find(d => d.shepherdMemberIndex === 0);
  const denied = [];
  sim.bus.on('tether:latchDenied', e => denied.push(e.reason));
  assert.ok(shepherd12Shy(stray));
  assert.equal(stray.mass, 26);
  tap('KeyF', stray);
  assert.equal(state.player.tether?.targetId, stray.id, JSON.stringify({ notes, denied, impacts }));
  face(yaw + Math.PI);
  hold('KeyX', false);
  hold('KeyW', true);
  for (let i = 0; i < 260 && distance(stray.pos, tide.flockCenter) > 539; ++i) step();
  hold('KeyW', false);
  const robot = find(d => d.shepherd12);
  assert.ok(shepherd12Cast(stray, robot));
  if (view === 'racing') assert.ok(pilot.pos.y < -40);
  assert.ok(speed(stray) > 65 && distance(stray.pos, tide.flockCenter) > tide.flockRadius);
  tap('KeyF', stray);
  assert.ok(!state.player.tether.active && shepherd12Shy(stray), 'release does not settle a flying strut');
  hold('KeyX', true);
  step(180);
  assert.ok(!shepherd12Shy(stray) && speed(stray) < 1);
  assert.ok(notes.includes('ONE HOME. 2 STILL OUT.'));
  for (const i of [1, 2]) {
    // Round the inside of the field. The two remaining returns are
    // outside the shelter, so hold X with the Line still attached.
    const e = find(d => d.shepherdMemberIndex === i);
    const theta = Math.atan2(e.pos.z - tide.flockCenter.z, e.pos.x - tide.flockCenter.x);
    if (i === 2) go({ x: tide.flockCenter.x, z: tide.flockCenter.z - 420 });
    go({ x: e.pos.x - 100 * Math.cos(theta), z: e.pos.z - 100 * Math.sin(theta) });
    face(theta);
    tap('KeyF', e);
    assert.equal(state.player.tether?.targetId, e.id, JSON.stringify({ notes, impacts, denied }));
    face(theta + Math.PI);
    hold('KeyX', false);
    hold('KeyW', true);
    for (let k = 0; k < 330 && distance(e.pos, tide.flockCenter) > 474; ++k) step();
    hold('KeyW', false);
    hold('KeyX', true);
    assert.ok(!shepherd12Cast(e, robot) && shepherd12Shy(e));
    if (view === 'racing') assert.ok(pilot.pos.y < -50);
    for (let k = 0; k < 270 && speed(e) > 26; ++k) step();
    assert.equal(state.player.tether?.targetId, e.id);
    assert.ok(!shepherd12Shy(e), JSON.stringify(snap(e)));
    tap('KeyF', e);
    step(70);
    assert.ok(!shepherd12Shy(e) && speed(e) < 1);
  }
  const prize = find(d => d.shepherdFragment);
  assert.equal(state.story.flags[tide.flocksFlag], 1);
  assert.equal(state.story.flags[tide.waitingFlag], true);
  assert.equal(state.lineProgression.trialClassSteps, 0);
  assert.ok(notes.some(line => line.includes('gold fragment for a Line Class')));
  assert.equal(prize.mass, 12);
  go({ x: prize.pos.x + 92, z: prize.pos.z });
  face(Math.PI);
  tap('KeyF', prize);
  assert.equal(state.player.tether?.targetId, prize.id);
  assert.equal(state.lineProgression.trialClassSteps, 1);
  assert.equal(state.story.flags[tide.waitingFlag], undefined);
  assert.ok(pilot.shield > 0 && pilot.alive);
  assert.deepEqual(denied, []);
  assert.deepEqual(impacts, []);
});
