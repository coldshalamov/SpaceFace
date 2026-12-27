import assert from 'node:assert/strict';
import test from 'node:test';
import { createGameState } from '../src/core/gameState.js';
import { createBus } from '../src/core/eventBus.js';
import { NEW_GAME_STARTERS } from '../src/data/newGameDefaults.js';
import { SHIPS, SHIP_BY_ID } from '../src/data/ships.js';
import { WEAPON_BY_ID } from '../src/data/weapons.js';
import { SAUCER_ID, SAUCER_WEAPON_SLOTS } from '../src/data/saucer.js';
import { ships as owner } from '../src/systems/ships.js';
import { quoteModuleSale } from '../src/shipjack/componentProvenance.js';
import { buildWeaponList, fittingsFromDefaultModules, outfitBudgetBlocker } from '../src/systems/shipSpec.js';
import { swarmDoorGunFor, swarmPlaySetup } from '../src/ui/crucibleLaunch.js';
import { swarmDoorFittings } from '../src/ui/swarmDoorTraits.js';

test('every stock battery fits in order, without granting restricted weapons or inventing saucer inventory', () => {
  const guns = new Set();
  for (const ship of SHIPS) {
    const starter = NEW_GAME_STARTERS.find(row => row.shipId === ship.id);
    const fit = fittingsFromDefaultModules(ship.id, starter?.fittedModules || ship.stockGuns);
    assert.ok(!outfitBudgetBlocker(ship, fit), ship.name);
    const runtime = buildWeaponList(ship, fit, true, null, false);
    assert.equal(runtime.length, ship.slots.weapon.length, ship.name);
    assert.deepEqual(runtime.map(w => w.defId), ship.id === SAUCER_ID ? SAUCER_WEAPON_SLOTS : ship.stockGuns);
    for (const [slot, id] of ship.stockGuns.entries()) {
      const def = WEAPON_BY_ID.get(id);
      assert.equal(fit[slot], id);
      assert.ok(!def.intrinsicHull && !id.startsWith('unique_'));
      assert.ok(!def.requiresTech || def.requiresTech === ship.requiresTech, id);
    }
    if (starter) {
      guns.add(ship.stockGuns[0]);
      const opening = swarmDoorGunFor(ship.id, null);
      assert.equal(opening.defId, ship.stockGuns[0]);
      assert.equal(swarmDoorFittings(starter)[opening.slotIndex], opening.defId);
    }
  }
  assert.equal(guns.size, 3);
});

test('a Swarm pilot can override the factory choice without paying or filling the second hardpoint', () => {
  const hullId = 'ship_wasp', gunDefId = 'wpn_pulse_laser_s';
  const choice = swarmDoorGunFor(hullId, { guns: { [hullId]: gunDefId } });
  assert.equal(choice.defId, gunDefId);
  const setup = swarmPlaySetup({ hullId, gunDefId });
  assert.deepEqual(setup.loadout, [{ defId: gunDefId, slotIndex: choice.slotIndex }]);
  assert.equal(setup.zeroScrapOpening, true);
});

test('the shipyard issues actual swappable guns, retaining their identity and sale protection', () => {
  const state = createGameState(47), bus = createBus();
  Object.assign(state.ui, { docked: true, dockedStationId: 'station_helios' });
  const ships = Object.create(owner);
  ships.init({ state, bus, helpers: {} });
  ships.newGame();
  state.player.credits = 50000;
  const defId = 'ship_wasp';
  assert.equal(ships.buyShip({ defId }), true);
  const shipIndex = state.player.ownedShips.length - 1;
  const bought = state.player.ownedShips[shipIndex];
  assert.deepEqual(bought.fittings.slice(0, 2), SHIP_BY_ID.get(defId).stockGuns);
  const first = bought.fittedInstances[0], second = bought.fittedInstances[1];
  assert.notEqual(first.instanceId, second.instanceId);
  assert.equal(ships.unfitModule({ shipIndex, slotIndex: 0 }), true);
  const issued = state.player.moduleInventory.find(item => item.instanceId === first.instanceId);
  assert.equal(issued.provenance.source, 'issued');
  const appraisal = quoteModuleSale(state, { instanceId: first.instanceId });
  assert.equal(appraisal.ok, false);
  assert.match(appraisal.reason, /Issued by Shipyard/);
  assert.equal(ships.fitModule({ shipIndex, slotIndex: 0, instanceId: first.instanceId }), true);
  assert.deepEqual(bought.fittedInstances[0], first);
  assert.equal(ships.buyShip({ defId, grant: true }), true);
  assert.ok(state.player.ownedShips.at(-1).fittings.every(id => !id), 'a Swarm grant gets its own draft loadout');
});
