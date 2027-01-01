// What a kick, a sling and a ram look like: which side the bars come from, that they are there on the first frame,
// and that both the flash and the hold grow with what was hit.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createBus } from '../src/core/eventBus.js';
import { ramWeight } from '../src/presentation/ramPicture.js';
import { registerTimeBeats } from '../src/render/timeBeats.js';
import { presentRam, presentSling } from '../src/render/vfx/shipTrickVfx.js';
import { presentShipDash } from '../src/render/vfx/shipManeuverVfx.js';
import { engineCoughs, enginesDark } from '../src/render/vfx/effectsCause.js';
import { integrateRetroSpool, PlayerRetroJets, applyPlayerRetroVolume, RETRO_MIN_VISIBLE_WU } from '../src/render/thruster/systems/playerRetroVolume.js';
import { SlingWake } from '../src/render/vfx/slingWake.js';
import * as THREE from 'three';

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

// A rig that weighs the real burn, light and solid pieces. Nothing in a sling or a ram is a drawn bar any more, so
// the area of bars that these two tests used to add up is nought by design, and is held at nought.
function matterRig() {
  const g = rig(), seen = { flash: 0, light: 0, solids: [], sparks: 0 };
  const scene = new THREE.Scene(), at = (x, z, out) => { out.x = x; out.z = z; return out; };
  Object.assign(g.owner, {
    _slingWake: new SlingWake(scene, at), _toLocalXZ: at,
    _spawnSprite(kind, x, y, z, life, size0, size1) { seen.flash += life * size1 * size1; },
    _eventLight(pos, kind, o) { seen.light += o.peak * o.distance; },
    _leanEffects: { spawnSpark() { seen.sparks++; }, spawnShard() {}, fragments: {
      spawnShed(x, y, z, dx, dz, body, n) { seen.solids.push([dx, dz, n]); },
      spawnPlating(x, y, z, axis, seed, w) { seen.solids.push([Math.cos(axis), Math.sin(axis), w]); }, spawnShearedMetal() {} } },
  });
  return { ...g, seen, wake: g.owner._slingWake };
}

const LOAD = { id: 2, type: 'asteroid', alive: true, radius: 20, pos: { x: 90, y: 0, z: 0 }, vel: { x: 0, z: 200 }, data: { materialId: 'ice' } };
function sling(grade) {
  const g = matterRig(); g.ship.vel = { x: 0, z: -200 };
  presentSling(g.owner, g.view, { grade, heading: -Math.PI / 2, shipDv: 150 * grade, loadHeading: Math.PI / 2, loadDv: 150 * grade, targetId: 2 }, LOAD);
  g.wake.update(1 / 60, g.owner.state, null);
  const burns = [g.wake.ship, g.wake.load].map(b => ({ long: b.reach, wide: b.throat, hot: b.env.trailRadiance, points: b.trail.samplePositions() }));
  return { ...g, burns };
}

test('a sling burns along the line each body leaves on, and both burns are there on the first frame', () => {
  const g = sling(1), [ship, load] = g.burns;
  assert.equal(g.lines.length, 0, 'no drawn bars');
  for (const [burn, x, way] of [[ship, 0, -1], [load, 90, 1]]) {
    assert.ok(burn.points.length >= 5, String(burn.points.length));
    for (const p of burn.points) assert.ok(Math.abs(p.x - x) < 0.01 && p.z * way < 0, `${p.x},${p.z}`);
  }
  assert.ok(g.seen.solids[0][1] < -0.9, 'the load sheds back along the way it came');
  assert.equal(g.owner._plumeDashPending, true);
});

test('a sling dead on time is far brighter than a late one, for the load as much as for the ship', () => {
  const on = sling(1), late = sling(0.6);
  for (let i = 0; i < 2; i++) {
    const size = (b) => b.long * b.wide * b.hot;
    assert.ok(size(on.burns[i]) > size(late.burns[i]) * 4, `burn ${i}`);
  }
  assert.ok(on.seen.flash > late.seen.flash * 4);
  assert.ok(on.seen.light > 0 && late.seen.light === 0);
  assert.ok(on.seen.solids[0][2] > late.seen.solids[0][2] * 2 && on.seen.sparks > late.seen.sparks * 2);
});

test('light already laid down keeps its width while the burn eases off', () => {
  const g = sling(1), u = g.wake.ship.trail.material.uniforms, wide = u.uWidthHead.value;
  while (g.wake.ship.body) { g.ship.pos.z -= 4; g.wake.update(1 / 60, g.owner.state, null); assert.ok(Math.abs(u.uWidthHead.value - wide) < 1e-6, String(u.uWidthHead.value)); }
});

test('a sling burn goes out by itself', () => {
  const g = sling(1);
  let steps = 0;
  while (g.wake.update(1 / 60, g.owner.state, null) && steps < 200) { steps++; g.ship.pos.z -= 4; }
  assert.ok(steps > 20 && steps < 90, String(steps));
  assert.equal(g.wake.active, false);
});

test('the flash at the bow grows with what was hit, and the metal leaves the way of the blow', () => {
  const drawn = (weight, stopped = false) => { const g = matterRig();
    presentRam(g.owner, g.view, { pos: { x: 0, z: 0 }, dx: 1, dz: 0, side: 0, stopped, weight });
    assert.equal(g.lines.length, 0, 'no drawn bars');
    assert.ok(g.seen.solids[0][0] * (stopped ? -1 : 1) > 0.9);
    return g.seen; };
  const wasp = ramWeight(16, 380), reaver = ramWeight(60, 390);
  assert.ok(wasp < reaver && reaver < 1);
  for (const of of ['flash', 'light', 'sparks']) {
    assert.ok(drawn(reaver)[of] > drawn(wasp)[of] * 1.3, of);
    assert.ok(drawn(1, true)[of] > drawn(reaver, true)[of], of);
  }
  assert.ok(drawn(reaver).flash > drawn(wasp).flash * 1.5);
});

test('the metal of a ram flies on ahead of the ship that hit it', () => {
  const g = matterRig(), ahead = [];
  g.ship.vel = { x: 300, z: 0 };
  g.owner._leanEffects.spawnSpark = (x, y, z, vx) => ahead.push(vx);
  g.owner._leanEffects.fragments.spawnPlating = (x, y, z, axis, seed, w, motion) => ahead.push(motion.vx + 1);
  presentRam(g.owner, g.view, { pos: { x: 0, z: 0 }, dx: 1, dz: 0, side: 0, stopped: false, weight: 0.6 });
  assert.ok(ahead.length > 10 && ahead.every(v => v > 300), String(ahead));
});

test('a soft side jet held on lights and stays lit, and goes out when let go', () => {
  const jets = new PlayerRetroJets(THREE); jets.attach(new THREE.Scene()); jets.configure('engine_ion_small', 14);
  const sockets = [{ x: 0, y: 0, z: 0, ax: 1, ay: 0, az: 0 }], lit = [];
  for (let i = 0; i < 40; i++) lit.push(applyPlayerRetroVolume(jets, sockets, 0.2, 1 / 60, null, {}).live);
  const first = lit.indexOf(1);
  assert.ok(first > 0 && first < 20 && lit.slice(first).every(n => n === 1), lit.join(''));
  assert.ok(jets._shape.jetLength >= RETRO_MIN_VISIBLE_WU);
  for (let i = 0; i < 60; i++) applyPlayerRetroVolume(jets, sockets, 0, 1 / 60, null, {});
  assert.equal(jets.spool, 0); assert.equal(jets.group.visible, false);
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
