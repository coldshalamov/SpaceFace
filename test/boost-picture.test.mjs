// What a kick, a sling and a ram look like: which side the bars come from, that they are there on the first frame,
// and that both the flash and the hold grow with what was hit.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createBus } from '../src/core/eventBus.js';
import { ramWeight } from '../src/presentation/ramPicture.js';
import { registerTimeBeats } from '../src/render/timeBeats.js';
import { presentBowl, presentSling } from '../src/render/vfx/shipTrickVfx.js';
import { presentShipDash } from '../src/render/vfx/shipManeuverVfx.js';
import { engineCoughs, enginesDark } from '../src/render/vfx/effectsCause.js';
import { integrateRetroSpool } from '../src/render/thruster/systems/playerRetroVolume.js';

function rig() {
  const lines = [], ship = { id: 1, alive: true, radius: 12, rot: 0, pos: { x: 0, y: 0, z: 0 }, vel: { x: 0, z: 0 } };
  const view = { ship, opacity: 1 };
  const owner = { _scene: {}, _plumeDashPending: false, _energy: { sideJets: { slam: 0 }, retroVolume: { slam: 0 } }, _trickView: () => view,
    state: { playerId: 1, render: {} }, _spawnProjectileTrailStreak(x, y, z, life, width, length) { lines.push({ x, z, life, width, length, area: width * length }); } };
  const dash = (heading, power = 1) => { lines.length = 0; presentShipDash(owner, { shipId: 1, heading, angle: heading, power }, { resolveEntity: () => ship }); return lines; };
  return { owner, view, ship, lines, dash };
}
const area = (lines) => lines.reduce((sum, l) => sum + l.area, 0);

test('a kick is drawn on the side opposite the way it throws the ship, whichever way that is', () => {
  const g = rig();
  for (const heading of [0, Math.PI / 4, Math.PI / 2, -Math.PI / 2, Math.PI]) {
    const lines = g.dash(heading);
    assert.ok(lines.length >= 5);
    for (const l of lines) assert.ok(l.x * Math.cos(heading) + l.z * Math.sin(heading) < -5, `heading ${heading}: ${l.x},${l.z}`);
  }
  assert.ok(area(g.dash(0, 0.3)) < area(g.dash(0, 1)) / 4, 'the last of the tank looks weak');
});

test('the jet on that side is asked for at once: side jets for a side kick, bow jets for S and Shift', () => {
  const asked = (heading, power) => { const g = rig(); g.dash(heading, power); return [g.owner._plumeDashPending, g.owner._energy.sideJets.slam > 0, g.owner._energy.retroVolume.slam > 0]; };
  assert.deepEqual(asked(0), [true, false, false]);
  assert.deepEqual(asked(Math.PI / 4), [true, true, false]);
  assert.deepEqual(asked(Math.PI / 2), [false, true, false]);
  assert.deepEqual(asked(Math.PI), [false, false, true]);
  assert.deepEqual(asked(Math.PI, 0.3), [false, false, false]);
});

test('a slammed jet is at full on its first frame, even if its command lands a frame late, and an ordinary one still spools', () => {
  const kicked = { spool: 0, bite: 0, slam: 0.12 }, held = { spool: 0, bite: 0, slam: 0 };
  integrateRetroSpool(kicked, 0.05, 1 / 60);
  assert.equal(integrateRetroSpool(kicked, 1.4, 1 / 60), 1.4);
  assert.equal(kicked.bite, 1);
  assert.ok(integrateRetroSpool(held, 1.4, 1 / 60) < 0.2);
  const late = { spool: 0, bite: 0, slam: 0.12 };
  for (let i = 0; i < 12; i++) integrateRetroSpool(late, 0, 1 / 60);
  assert.ok(integrateRetroSpool(late, 1.4, 1 / 60) < 0.2, 'a slam nobody used runs out');
});

test('a sling dead on time is far brighter than a late one', () => {
  const drawn = (grade) => { const g = rig(); presentSling(g.owner, g.view, g.ship, 0, grade, 150 * grade); return area(g.lines); };
  assert.ok(drawn(1) > drawn(0.6) * 2);
});

test('the flash at the bow grows with what was hit', () => {
  const drawn = (weight, stopped) => { const g = rig(); presentBowl(g.owner, g.view, g.ship.pos, -1, 0, 0, stopped, weight); return area(g.lines); };
  const wasp = ramWeight(16, 380), reaver = ramWeight(60, 390);
  assert.ok(wasp < reaver && reaver < 1);
  assert.ok(drawn(reaver) > drawn(wasp) * 1.5);
  assert.ok(drawn(1, true) > drawn(reaver, true));
});

test('dead engines cough twice, then catch, and are dark in between', () => {
  const out = [];
  for (let left = 1; left > 0; left -= 0.04) {
    const ship = { _flightFrame: { buildUp: -left } }, lit = engineCoughs(ship);
    assert.notEqual(lit, enginesDark(ship));
    assert.equal(enginesDark(ship, true), true, 'reduced motion: dark all the way');
    if (lit !== out.at(-1)) out.push(lit);
  }
  assert.deepEqual(out, [false, true, false, true, false, true]);
  assert.equal(engineCoughs({ _flightFrame: { buildUp: 0.5 } }), false);
});

function beats() {
  const holds = [], bus = createBus(), state = { playerId: 1, settings: { video: {}, accessibility: {} }, render: {} };
  const off = registerTimeBeats({ state, bus, timeEffects: { holdFor: (_, row) => holds.push(row.holdMs), clear() {} } });
  const blade = (tick, targetId, mass, speed, count = 1, stopped = false) => bus.emit('blade:struck', { tick, targetId, mass, speed, count, stopped });
  const bow = (tick, targetId, targetMass, feelDeltaV, otherId = 1) => bus.emit('combat:collisionConsequence', { tick, targetId, otherId, targetMass, feelDeltaV, surface: 'craft', provenance: { actorId: otherId }, normal: { x: 1, z: 0 } });
  return { holds, blade, bow, off };
}

test('the hold grows with what was hit, is short, and a row of light ships does not stutter', () => {
  const g = beats();
  g.blade(1, 2, 16, 380); g.blade(200, 3, 60, 390); g.blade(400, 4, 1e6, 0, 0, true);
  assert.ok(g.holds[0] < g.holds[1] && g.holds[1] < g.holds[2] && g.holds[2] <= 75, String(g.holds));
  g.holds.length = 0;
  for (let i = 0; i < 6; i++) g.blade(600 + i * 8, 10 + i, 16, 380, i + 1);
  assert.equal(g.holds.length, 1);
  g.holds.length = 0;
  for (let i = 0; i < 6; i++) g.blade(900 + i * 8, 20 + i, 60, 400, i + 1);
  assert.equal(g.holds.length, 6, 'heavy ones shudder');
  assert.ok(g.holds[1] < g.holds[0] * 0.6);
  g.off();
});

test('the starter bow holds too, once a hit, and never for a bump, a grind or somebody else', () => {
  const g = beats();
  g.bow(1, 2, 60, 390); g.bow(9, 2, 60, 200);
  assert.equal(g.holds.length, 1, 'one hull along the bow is one hit');
  g.bow(300, 3, 60, 80); g.bow(300, 4, 60, 390, 7);
  assert.equal(g.holds.length, 1);
  g.blade(600, 5, 60, 390); g.bow(600, 5, 60, 390);
  assert.equal(g.holds.length, 2, 'a blade hit is not counted again from the collision');
  g.off();
});
