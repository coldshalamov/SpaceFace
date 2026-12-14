// FH2-U-HEAVY-HOLD-WARNING: when cargo mass makes the stop long, the flight HUD
// shows one plain line under the speed reading — your live stop distance in metres
// against the surface distance to the nearest gate or rock. Shown only while the
// stop no longer fits; a light ship (or a dumped load) stays quiet.
//
// The heavy/light states come from the real producers: the cargo system loads and
// unloads the hold, getDerivedStats folds usedMass into the propulsion profile the
// flight model resolves, and the line is painted by the HUD's real readouts job
// (hud-readouts) on a real createHud mount over a real sim state.
//
// Run: node --test test/u-heavy-hold-warning.test.mjs

import assert from 'node:assert/strict';
import test from 'node:test';

import { createBus } from '../src/core/eventBus.js';
import { createSimulation } from '../src/core/sim.js';
import { physics } from '../src/core/physics.js';
import { world } from '../src/systems/world.js';
import { cargo as cargoSystem, addCargo, removeCargo } from '../src/systems/cargo.js';
import { economy } from '../src/systems/economy.js';
import { getDerivedStats } from '../src/systems/ships.js';
import { createHud, nearestGateOrRock } from '../src/ui/hud.js';
import { heavyHoldWarningText, liveFlightStopDistance } from '../src/ui/panels/massDelta.js';
import { estimateBrakingSolution } from '../src/core/flight/flightTelemetry.js';
import { resolvePropulsionProfile } from '../src/core/flight/propulsionCatalog.js';
import { installDom } from './helpers/hud-fake-dom.mjs';

const SEED = 4242;
const CERES = 'sector_ceres_belt';
const SHIP = 'ship_kestrel';
const ORE = 'cmdty_ore_iron';
const SPEED = 150;
const FAR = { x: 500000, z: 500000 };

function boot() {
  const systems = [physics, world, cargoSystem, economy];
  const bus = createBus();
  const sim = createSimulation({ seed: SEED, bus, systems });
  const { state } = sim;
  state.mode = 'flight';
  state.meta = { ...(state.meta || {}), seed: SEED };
  const worldSystem = sim.registry.get('world');
  worldSystem.newGame();
  state.meta = { ...(state.meta || {}), seed: SEED };
  const player = sim.spawn({
    type: 'ship', team: 0, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, rot: 0,
    radius: 12, mass: 24, hull: 100, hullMax: 100, shield: 40, shieldMax: 40,
    armorFlat: 0, alive: true, collides: true, data: {},
  });
  state.playerId = player.id;
  worldSystem.enterSector(CERES);
  state.ui.docked = false;
  state.ui.dockedStationId = null;
  state.tick = 10;
  state.simTime = 10;
  // Park the fight far from sector dressing so the placed rock is honestly the
  // nearest solid, then run at a fixed speed toward it.
  player.pos = { ...FAR };
  player.vel = { x: SPEED, z: 0 };
  player.rot = 0;
  refreshDerived(state, player);
  return { sim, state, player, bus };
}

// The assignment the ships owner makes when cargo mass moves
// (flushCargoMassRefresh): derived stats for this hull with this hold, folded onto
// the entity the flight profile resolves from.
function refreshDerived(state, player) {
  player.data = player.data || {};
  player.data.defId = SHIP;
  player.data.derived = getDerivedStats(SHIP, [], state.player);
}

function mountHud(hosted) {
  const dom = installDom();
  const hud = createHud({
    bus: hosted.bus,
    state: hosted.state,
    registry: hosted.sim.registry,
    helpers: { worldToScreen: (_point, out = {}) => { out.x = 0; out.y = 0; out.onScreen = true; return out; } },
  });
  return {
    doc: dom.doc,
    hud,
    restore() {
      if (hud && typeof hud.destroy === 'function') hud.destroy();
      dom.restore();
    },
  };
}

// Drive the HUD's real readouts job — the job that paints the warning in flight.
function paint(hud) {
  hud.frameTasks.request('hud-readouts');
  hud.frameTasks.run(10000);
}

function warningEl(doc) {
  return doc.querySelector('.sf-heavy-stop');
}

function metresIn(text, pattern) {
  const m = String(text).match(pattern);
  assert.ok(m, `expected ${pattern} in "${text}"`);
  return Number(m[1].replace(/,/g, ''));
}

test('a heavy hold warns in flight with the live stop distance; a light ship and a dumped load stay quiet', () => {
  const hosted = boot();
  const { state, player, sim } = hosted;

  // Arrange the rock's surface gap between the light and loaded stops, both read
  // from the live braking solution (not hand-picked numbers).
  const lightStop = liveFlightStopDistance(player, state);
  assert.ok(lightStop > 0, 'light ship has a readable stop');
  const heavyDerived = getDerivedStats(SHIP, [], { isPlayer: true, cargo: { usedMass: 200 } });
  const heavyStopProbe = liveFlightStopDistance(
    { ...player, data: { ...player.data, derived: heavyDerived } }, state,
  );
  assert.ok(heavyStopProbe > lightStop * 1.5, `loaded stop (${heavyStopProbe}) stretches past light (${lightStop})`);
  const gap = Math.round((lightStop + heavyStopProbe) / 2);
  const rockRadius = 20;
  const rock = sim.spawn({
    type: 'asteroid', team: 0, pos: { x: FAR.x + gap + player.radius + rockRadius, z: FAR.z },
    vel: { x: 0, z: 0 }, rot: 0, radius: rockRadius, mass: 500,
    hull: 240, hullMax: 240, alive: true, collides: true, data: {},
  });
  assert.ok(rock, 'rock spawns ahead of the ship');

  const ui = mountHud(hosted);
  try {
    // Light and near: the stop fits before the rock, so the line stays hidden.
    paint(ui.hud);
    let el = warningEl(ui.doc);
    assert.ok(el, 'the warning line is mounted under the speed read');
    assert.equal(el.hidden, true, `light ship stays quiet (stop ${Math.round(lightStop)} m < rock ${gap} m)`);

    // Load the hold through the cargo producer; the derived profile stretches the stop.
    const added = addCargo(state, ORE, 250);
    assert.ok(added >= 200, `the hold takes the load (added ${added})`);
    assert.ok(state.player.cargo.usedMass >= 180, `hold is heavy (usedMass ${state.player.cargo.usedMass})`);
    refreshDerived(state, player);
    const heavyStop = liveFlightStopDistance(player, state);
    assert.ok(heavyStop > gap, `loaded stop (${Math.round(heavyStop)} m) exceeds the rock (${gap} m)`);

    paint(ui.hud);
    el = warningEl(ui.doc);
    assert.equal(el.hidden, false, 'heavy hold warns in flight');
    assert.equal(metresIn(el.textContent, /Stop ([\d,]+) m/), Math.round(heavyStop), 'line quotes the live stop distance');
    assert.equal(metresIn(el.textContent, /rock ([\d,]+) m/), gap, 'line quotes the distance to the rock');

    // Same load and speed. Only the relative motion changes.
    rock.vel.x = SPEED + 1;
    paint(ui.hud);
    assert.equal(el.hidden, true, 'a faster rock pulling away clears the warning');
    rock.vel.x = SPEED;
    paint(ui.hud);
    assert.equal(el.hidden, true, 'constant range is not closing');
    rock.vel.x = 0;
    rock.pos.x = FAR.x - gap - player.radius - rockRadius;
    paint(ui.hud);
    assert.equal(el.hidden, true, 'a rock just passed is no longer a braking hazard');
    rock.pos.x = FAR.x + gap + player.radius + rockRadius;
    paint(ui.hud);
    assert.equal(el.hidden, false, 'closing on the rock restores the warning');

    // Dump the load: the stop fits again and the line clears.
    removeCargo(state, ORE, added);
    refreshDerived(state, player);
    paint(ui.hud);
    el = warningEl(ui.doc);
    assert.equal(el.hidden, true, 'dumped load clears the warning');
  } finally {
    ui.restore();
  }
});

test('the reader is the braking solution on the resolved profile, and the tell only fires past the gap', () => {
  const bodyWith = (usedMass) => {
    const derived = getDerivedStats(SHIP, [], { isPlayer: true, cargo: { usedMass } });
    return { id: 'probe', pos: { x: 0, z: 0 }, vel: { x: SPEED, z: 0 }, rot: 0, angVel: 0, radius: 12, data: { derived } };
  };
  for (const usedMass of [0, 200]) {
    const body = bodyWith(usedMass);
    const solution = estimateBrakingSolution(body, resolvePropulsionProfile(body, null));
    const expected = Math.min(solution.directDistance, solution.flipBurnDistance);
    assert.ok(Math.abs(liveFlightStopDistance(body, null) - expected) < 1e-6, `usedMass ${usedMass}: reader matches the live braking solution`);
  }
  assert.ok(liveFlightStopDistance(bodyWith(200), null) > liveFlightStopDistance(bodyWith(0), null), 'a loaded hold stops longer at the same speed');
  assert.equal(liveFlightStopDistance({ pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 } }, null), 0, 'at rest the stop is zero');
  assert.equal(liveFlightStopDistance(null, null), null, 'no body, no number');

  assert.equal(heavyHoldWarningText(500, { label: 'rock', distance: 400 }), 'Stop 500 m · rock 400 m');
  assert.equal(heavyHoldWarningText(500, { label: 'gate', distance: 600 }), null, 'a stop that fits stays silent');
  assert.equal(heavyHoldWarningText(null, { label: 'rock', distance: 1 }), null, 'an unreadable stop stays silent');
  assert.equal(heavyHoldWarningText(500, null), null, 'no gate or rock, no warning');

  const player = { pos: { x: 0, z: 0 }, radius: 10 };
  const state = {
    entityList: [
      { type: 'asteroid', alive: true, pos: { x: 300, z: 0 }, radius: 20 },
      { type: 'gate', alive: true, pos: { x: 0, z: 200 }, radius: 30 },
      { type: 'ship', alive: true, pos: { x: 50, z: 0 }, radius: 10 },
    ],
  };
  assert.deepEqual(nearestGateOrRock(state, player), { label: 'gate', distance: 160 }, 'nearest solid wins by surface distance');
});
