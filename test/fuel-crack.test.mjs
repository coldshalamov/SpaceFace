// Crack one fuel cell from the cargo hold into the tank.
// The click is the hold's own Crack control. A burning hull cooks the cell
// against shield or hull. A short tank and a sealed cell write nothing.
//
// Run: node --test test/fuel-crack.test.mjs

import assert from 'node:assert/strict';
import test from 'node:test';

import { createBus } from '../src/core/eventBus.js';
import { createSimulation } from '../src/core/sim.js';
import { physics } from '../src/core/physics.js';
import { world } from '../src/systems/world.js';
import { economy } from '../src/systems/economy.js';
import { cargo as cargoSystem, addCargo } from '../src/systems/cargo.js';
import { combat } from '../src/systems/combat.js';
import { createHud } from '../src/ui/hud.js';
import { installDom } from './helpers/hud-fake-dom.mjs';

const SEED = 4242;
const CERES = 'sector_ceres_belt';
const CELL = 'cmdty_fuel_cells';
const ORE = 'cmdty_ore_iron';


function boot({ withCombat = true } = {}) {
  const bus = createBus();
  const systems = [physics, world, cargoSystem, economy];
  if (withCombat) systems.push(combat);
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
  state.player.credits = 500;
  state.player.debt = 0;
  delete state.player.emergencyFuelDay;
  state.fuel.current = 10;
  state.fuel.max = 100;
  state.tick = 10;
  state.simTime = 10;
  return { sim, state, player, bus, world: worldSystem };
}

function holdCells(state, qty) {
  const added = addCargo(state, CELL, qty);
  assert.equal(added, qty, 'the hold accepted the fuel cells');
}

function mountHold(hosted) {
  const dom = installDom();
  const hud = createHud({
    bus: hosted.bus,
    state: hosted.state,
    registry: hosted.sim.registry,
    helpers: { worldToScreen: (_point, out = {}) => { out.x = 0; out.y = 0; out.onScreen = true; return out; } },
  });
  hosted.bus.emit('ui:toggleCargo');
  return {
    doc: dom.doc,
    hud,
    restore() {
      if (hud && typeof hud.destroy === 'function') hud.destroy();
      dom.restore();
    },
  };
}

// CARGO-BAG-UI: the cargo key opens the bag (cargoBag.js); a fuel cell is picked from its slot
// grid and cracked with the bag's own "Crack cell" action (the old manifest inspector is retired).
function selectLot(doc, commodityId) {
  const block = doc.querySelector(`.sf-bag__slot[data-id="${commodityId}"]`);
  assert.ok(block, `the bag paints ${commodityId}`);
  const clicks = block._listeners.get('click') || [];
  assert.ok(clicks.length > 0, 'the slot has the bag\'s own click');
  clicks[0]({ stopPropagation() {} });
}

function crackControl(doc) {
  const button = doc.querySelector('.sf-bag__act--crack');
  return button && !button.hidden ? button : null;
}

function clickCrack(doc) {
  const button = crackControl(doc);
  assert.ok(button, 'Crack is painted');
  assert.equal(button.textContent, 'Crack cell');
  const clicks = button._listeners.get('click') || [];
  assert.ok(clicks.length > 0, 'Crack uses the bag\'s own click');
  clicks[0]({ stopPropagation() {} });
  return button;
}

function cellCount(state) {
  return (state.player.cargo.items && state.player.cargo.items[CELL]) || 0;
}

function pods(state, commodityId) {
  return (state.entityList || []).filter((entity) => entity
    && entity.alive !== false
    && entity.data
    && entity.data.jettisonedCargo === true
    && (!commodityId || entity.data.commodityId === commodityId));
}

function sealCells(state, qty) {
  state.missions = state.missions || { active: [] };
  state.missions.active = [{
    id: 'ceres-cell-run',
    status: 'active',
    preloadedCargo: true,
    params: { cmdtyId: CELL, qty },
  }];
}

function burn(state, player) {
  state.combat = state.combat || {};
  state.combat.entities = state.combat.entities || {};
  state.tick = 10;
  state.combat.entities[String(player.id)] = {
    statuses: { status_burning: { stacks: 1, expiresTick: state.tick + 50 } },
  };
}

test('the cargo hold paints Crack and one click pours a sip', () => {
  const hosted = boot();
  holdCells(hosted.state, 2);
  const ui = mountHold(hosted);
  try {
    selectLot(ui.doc, CELL);
    const beforePods = pods(hosted.state, CELL).length;
    assert.equal(crackControl(ui.doc).disabled, false, 'Crack is enabled when a cell can pour');
    clickCrack(ui.doc);
    assert.equal(cellCount(hosted.state), 1);
    assert.equal(hosted.state.fuel.current, 18);
    assert.equal(hosted.state.player.credits, 500);
    assert.equal(hosted.state.player.debt, 0);
    assert.equal(hosted.state.player.emergencyFuelDay, undefined);
    assert.equal(pods(hosted.state, CELL).length, beforePods);
    selectLot(ui.doc, CELL);
    clickCrack(ui.doc);
    assert.equal(cellCount(hosted.state), 0);
    assert.equal(hosted.state.fuel.current, 26);
  } finally {
    ui.restore();
  }
});

test('a tank that cannot take the sip paints Crack and the click writes nothing', () => {
  const hosted = boot();
  holdCells(hosted.state, 1);
  hosted.state.fuel.current = 95;
  const ui = mountHold(hosted);
  try {
    selectLot(ui.doc, CELL);
    const button = clickCrack(ui.doc);
    assert.equal(button.disabled, true);
    assert.equal(cellCount(hosted.state), 1);
    assert.equal(hosted.state.fuel.current, 95);
  } finally {
    ui.restore();
  }
});

test('a sealed delivery cell is painted and the click leaves it aboard', () => {
  const hosted = boot();
  holdCells(hosted.state, 2);
  sealCells(hosted.state, 2);
  const ui = mountHold(hosted);
  try {
    selectLot(ui.doc, CELL);
    const button = clickCrack(ui.doc);
    assert.equal(button.disabled, true);
    assert.equal(cellCount(hosted.state), 2);
    assert.equal(hosted.state.fuel.current, 10);
  } finally {
    ui.restore();
  }
});

test('one free cell beside a seal cracks once and the sealed cell stays', () => {
  const hosted = boot();
  holdCells(hosted.state, 2);
  sealCells(hosted.state, 1);
  const ui = mountHold(hosted);
  try {
    selectLot(ui.doc, CELL);
    assert.equal(crackControl(ui.doc).disabled, false, 'the free cell beside a seal can crack');
    clickCrack(ui.doc);
    assert.equal(cellCount(hosted.state), 1);
    assert.equal(hosted.state.fuel.current, 18);
    selectLot(ui.doc, CELL);
    const button = clickCrack(ui.doc);
    assert.equal(button.disabled, true);
    assert.equal(cellCount(hosted.state), 1);
    assert.equal(hosted.state.fuel.current, 18);
  } finally {
    ui.restore();
  }
});

test('iron ore has no Crack control', () => {
  const hosted = boot();
  holdCells(hosted.state, 1);
  assert.equal(addCargo(hosted.state, ORE, 1), 1);
  const ui = mountHold(hosted);
  try {
    selectLot(ui.doc, ORE);
    assert.equal(crackControl(ui.doc), null);
  } finally {
    ui.restore();
  }
});

test('a burning hull with shield up spends shield and not the tank', () => {
  const hosted = boot();
  holdCells(hosted.state, 1);
  hosted.player.shield = 40;
  hosted.player.hull = 100;
  burn(hosted.state, hosted.player);
  const ui = mountHold(hosted);
  try {
    selectLot(ui.doc, CELL);
    assert.equal(crackControl(ui.doc).disabled, false, 'a burning hull keeps Crack enabled');
    clickCrack(ui.doc);
    assert.equal(hosted.state.fuel.current, 10);
    assert.equal(cellCount(hosted.state), 0);
    assert.equal(hosted.player.hull, 100);
    assert.ok(hosted.player.shield < 40, 'the shield fell');
    assert.equal(pods(hosted.state, CELL).length, 0);
  } finally {
    ui.restore();
  }
});

test('a burning hull with no shield spends hull', () => {
  const hosted = boot();
  holdCells(hosted.state, 1);
  hosted.player.shield = 0;
  hosted.player.hull = 100;
  hosted.player.armorFlat = 0;
  burn(hosted.state, hosted.player);
  const ui = mountHold(hosted);
  try {
    selectLot(ui.doc, CELL);
    assert.equal(crackControl(ui.doc).disabled, false, 'a burning hull with no shield keeps Crack enabled');
    clickCrack(ui.doc);
    assert.equal(hosted.state.fuel.current, 10);
    assert.equal(cellCount(hosted.state), 0);
    assert.ok(hosted.player.hull < 100, 'the hull fell');
  } finally {
    ui.restore();
  }
});

test('a rejected cook leaves the cell aboard', () => {
  const hosted = boot();
  holdCells(hosted.state, 1);
  hosted.player.shield = 40;
  hosted.player.hull = 100;
  hosted.player.flags = { ...(hosted.player.flags || {}), invuln: true };
  burn(hosted.state, hosted.player);
  const ui = mountHold(hosted);
  try {
    selectLot(ui.doc, CELL);
    assert.equal(crackControl(ui.doc).disabled, false, 'a burning hull keeps Crack enabled');
    clickCrack(ui.doc);
    assert.equal(cellCount(hosted.state), 1);
    assert.equal(hosted.state.fuel.current, 10);
    assert.equal(hosted.player.shield, 40);
    assert.equal(hosted.player.hull, 100);
  } finally {
    ui.restore();
  }
});

test('a cook that moves neither shield nor hull leaves the cell aboard', () => {
  const hosted = boot();
  holdCells(hosted.state, 1);
  hosted.player.shield = 0;
  hosted.player.hull = 100;
  hosted.player.armorFlat = 10000;
  burn(hosted.state, hosted.player);
  const ui = mountHold(hosted);
  try {
    selectLot(ui.doc, CELL);
    assert.equal(crackControl(ui.doc).disabled, false, 'a burning hull keeps Crack enabled');
    clickCrack(ui.doc);
    assert.equal(cellCount(hosted.state), 1);
    assert.equal(hosted.state.fuel.current, 10);
    assert.equal(hosted.player.shield, 0);
    assert.equal(hosted.player.hull, 100);
  } finally {
    ui.restore();
  }
});

test('a burning hull with no damage route keeps the cell', () => {
  const hosted = boot({ withCombat: false });
  holdCells(hosted.state, 1);
  hosted.player.shield = 40;
  hosted.player.hull = 100;
  burn(hosted.state, hosted.player);
  const ui = mountHold(hosted);
  try {
    selectLot(ui.doc, CELL);
    assert.equal(crackControl(ui.doc).disabled, false, 'a missing damage route still paints Crack enabled');
    clickCrack(ui.doc);
    assert.equal(cellCount(hosted.state), 1);
    assert.equal(hosted.state.fuel.current, 10);
    assert.equal(hosted.player.shield, 40);
    assert.equal(hosted.player.hull, 100);
  } finally {
    ui.restore();
  }
});

test('jettison still drops a fuel-cell pod and crack does not', () => {
  const hosted = boot();
  holdCells(hosted.state, 2);
  const ui = mountHold(hosted);
  try {
    selectLot(ui.doc, CELL);
    clickCrack(ui.doc);
    assert.equal(pods(hosted.state, CELL).length, 0);
    const slotIndex = hosted.state.player.cargo.slots.findIndex((s) => s && s.commodityId === CELL);
    assert.ok(slotIndex >= 0, 'the cell stack sits in a slot');
    hosted.bus.emit('cargo:jettisonStack', { slotIndex, qty: 1 });
    assert.equal(pods(hosted.state, CELL).length, 1);
    assert.equal(cellCount(hosted.state), 0);
  } finally {
    ui.restore();
  }
});
