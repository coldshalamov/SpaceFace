import assert from 'node:assert/strict';
import test from 'node:test';

import { createGameState } from '../src/core/gameState.js';
import { createBus } from '../src/core/eventBus.js';
import { core } from '../src/core/coreSystem.js';
import { applyAftermathChoice } from '../src/combat/aftermathChoices.js';
import { combatOutcome } from '../src/systems/combatOutcome.js';

// SHIFT-60: the salvage verb names the wreck's top pool commodity; a generic
// wreck keeps the generic verb. Choices, targets and effects never change.

const SECTOR = 'sector_tethys_junction';

function makeHarness() {
  const state = createGameState(4242);
  state.mode = 'flight';
  state.tick = 40;
  state.simTime = 1;
  state.ui = {};
  state.world = { currentSectorId: SECTOR, sectors: {} };
  const bus = createBus();
  const helpers = {};
  const said = [];
  helpers.voice = { say(line) { said.push(line); return true; } };
  core.init({ state, bus, helpers, registry: null });
  const player = helpers.spawnEntity({
    type: 'ship', pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, team: 0,
    hull: 100, hullMax: 100, data: { ai: { passive: true } },
  });
  state.playerId = player.id;
  player.isPlayer = true;
  const ships = [player];
  Object.assign(state.entityIndex, {
    ready: true, __spacefaceEntityIndexV1: true, ships, shipLike: ships, version: 1,
  });
  const published = [];
  bus.on('combat:aftermathChoices', (payload) => published.push(payload));
  const sys = Object.create(combatOutcome);
  sys.init({ state, bus, helpers, registry: null });
  return { state, bus, sys, helpers, ships, said, published };
}

function spawnHostile(h, x) {
  const ship = h.helpers.spawnEntity({
    type: 'ship', pos: { x, z: 20 }, vel: { x: 0, z: 0 }, team: 1,
    hull: 80, hullMax: 80,
    data: { ai: { passive: true, hostileTeams: [0] }, name: 'Bandit' },
  });
  h.ships.push(ship);
  h.state.entityIndex.ships = h.ships;
  h.state.entityIndex.shipLike = h.ships;
  return ship;
}

function idsOf(offer) {
  return (offer && offer.choices || []).map((choice) => choice.id);
}

function labelOf(offer, id) {
  return offer.choices.find((choice) => choice.id === id)?.label;
}

// Kill through the live bus, install the wreck marker in its owner, then settle
// the body so combatOutcome republishes against the marker (shape of
// test/sfq-b119-aftermath-choices.test.mjs).
function killAndSettle(h, markerExtra) {
  const victim = spawnHostile(h, 400);
  h.bus.emit('entity:killed', { id: victim.id, killerId: h.state.playerId });
  h.state.aftermathWrecks = {
    bySector: {
      [SECTOR]: [{
        markerId: 'bandit-hull', victimId: victim.id, kind: 'battle-aftermath', ...markerExtra,
      }],
    },
  };
  victim.alive = false;
  h.state.entities.delete(victim.id);
  h.bus.emit('entity:destroyed', { id: victim.id, entity: victim, reason: 'killed' });
  return victim;
}

test('a pooled wreck names its top commodity in the salvage verb', () => {
  const h = makeHarness();
  // Scrap (3u) is the top line even though iron ore is listed first.
  killAndSettle(h, { salvagePool: { cmdty_ore_iron: 1, cmdty_scrap_metal: 3 } });
  const offer = h.state.combatOutcome.aftermath;
  assert.deepEqual(idsOf(offer), ['salvage', 'escape']);
  assert.equal(offer.targets.salvage, 'bandit-hull');
  assert.equal(offer.targets.escape, null);
  assert.equal(labelOf(offer, 'salvage'), 'Salvage scrap metal from the wreck.');
  assert.equal(labelOf(offer, 'escape'), 'Leave the field.');
  assert.ok(offer.choices.every((choice) => choice.viable === true));
  // The published card carries the same named label.
  const presented = h.published.flatMap((row) => row.choices || [])
    .filter((choice) => choice.id === 'salvage');
  assert.ok(presented.length > 0);
  assert.equal(presented[presented.length - 1].label, 'Salvage scrap metal from the wreck.');
  // Effects are identical to the generic wreck: same pick, same target, no pause.
  const chosen = applyAftermathChoice(h.state, 'salvage');
  assert.equal(chosen.id, 'salvage');
  assert.equal(chosen.entityId, 'bandit-hull');
  assert.equal(chosen.paused, false);
  assert.equal(h.state.paused, undefined);
});

test('a generic wreck without a pool keeps the generic salvage verb', () => {
  const h = makeHarness();
  killAndSettle(h, {});
  const offer = h.state.combatOutcome.aftermath;
  assert.deepEqual(idsOf(offer), ['salvage', 'escape']);
  assert.equal(offer.targets.salvage, 'bandit-hull');
  assert.equal(labelOf(offer, 'salvage'), 'Salvage the wreck.');
  assert.equal(labelOf(offer, 'escape'), 'Leave the field.');
  const chosen = applyAftermathChoice(h.state, 'salvage');
  assert.equal(chosen.id, 'salvage');
  assert.equal(chosen.entityId, 'bandit-hull');
  assert.equal(chosen.paused, false);
  assert.equal(h.state.paused, undefined);
});

test('the pooled name arrives when the marker becomes the salvage target', () => {
  const h = makeHarness();
  const victim = spawnHostile(h, 400);
  h.bus.emit('entity:killed', { id: victim.id, killerId: h.state.playerId });
  h.state.aftermathWrecks = {
    bySector: {
      [SECTOR]: [{
        markerId: 'bandit-hull', victimId: victim.id, kind: 'battle-aftermath',
        salvagePool: { cmdty_salvage_electronics: 2, cmdty_ore_iron: 5 },
      }],
    },
  };
  // While the target is still the numeric victim id the verb stays generic; the
  // marker pool is named once the body settles and the marker is the target.
  h.bus.emit('sector:enter', { sectorId: SECTOR });
  assert.equal(h.state.combatOutcome.aftermath.targets.salvage, victim.id);
  assert.equal(labelOf(h.state.combatOutcome.aftermath, 'salvage'), 'Salvage the wreck.');
  victim.alive = false;
  h.state.entities.delete(victim.id);
  h.bus.emit('entity:destroyed', { id: victim.id, entity: victim, reason: 'killed' });
  const offer = h.state.combatOutcome.aftermath;
  assert.equal(offer.targets.salvage, 'bandit-hull');
  assert.equal(labelOf(offer, 'salvage'), 'Salvage iron ore from the wreck.');
});

test('an empty or zeroed pool keeps the generic salvage verb', () => {
  for (const salvagePool of [{}, { cmdty_scrap_metal: 0 }]) {
    const h = makeHarness();
    const victim = spawnHostile(h, 400);
    h.bus.emit('entity:killed', { id: victim.id, killerId: h.state.playerId });
    h.state.aftermathWrecks = {
      bySector: {
        [SECTOR]: [{
          markerId: 'bandit-hull', victimId: victim.id, kind: 'battle-aftermath', salvagePool,
        }],
      },
    };
    h.bus.emit('sector:enter', { sectorId: SECTOR });
    const offer = h.state.combatOutcome.aftermath;
    assert.equal(offer.targets.salvage, victim.id);
    assert.equal(labelOf(offer, 'salvage'), 'Salvage the wreck.');
  }
});

test('the named verb still carries the custody freight suffix when custody is open', () => {
  const h = makeHarness();
  h.state.player = {
    custodyLedger: {
      raidAftermath: {
        row1: {
          key: 'row1', fingerprint: 'fp1', sectorId: SECTOR, status: 'open',
          lines: [{ qty: 2, returnedQty: 0 }], survivors: {},
        },
      },
    },
  };
  killAndSettle(h, { salvagePool: { cmdty_scrap_metal: 3 } });
  const offer = h.state.combatOutcome.aftermath;
  assert.equal(offer.custody.length, 1);
  assert.equal(offer.custody[0].freightRemaining, 2);
  assert.equal(labelOf(offer, 'salvage'), 'Salvage scrap metal from the wreck. (2u freight unreturned)');
  assert.equal(labelOf(offer, 'escape'), 'Leave the field. (custody stays open)');
  assert.equal(offer.targets.salvage, 'bandit-hull');
});
