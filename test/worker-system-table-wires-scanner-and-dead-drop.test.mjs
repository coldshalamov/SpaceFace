import assert from 'node:assert/strict';
import test from 'node:test';

import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { getNodeSystemFactoryTable } from '../src/runtime/nodeSystemFactoryTable.js';
import { makeSiteRecord } from '../src/systems/asteroidSites.js';
import { addCargo } from '../src/systems/cargo.js';
import { tileIndex } from '../src/systems/drillFieldModel.js';

function claimWorld() {
  const table = getNodeSystemFactoryTable();
  const state = createGameState(4242);
  state.mode = 'flight';
  state.world.currentSectorId = 'sector_helios_prime';
  const ctx = { state, bus: createBus(), helpers: {}, registry: new Map() };
  for (const id of ['core', 'asteroidSites', 'scanner', 'cargo']) {
    const system = Object.create(table.get(id));
    ctx.registry.set(id, system);
    system.init(ctx);
  }
  const player = ctx.helpers.spawnEntity({
    type: 'ship', team: 0, pos: { x: 0, z: 0 }, radius: 8, hull: 100, hullMax: 100, data: {},
  });
  state.playerId = player.id;
  const rock = ctx.helpers.spawnEntity({
    type: 'asteroid', pos: { x: 40, z: 0 }, radius: 30, data: { drillCleared: [] },
  });
  const site = makeSiteRecord({
    id: 'site_claim', asteroidId: rock.id, sectorId: state.world.currentSectorId, createdT: 0,
  });
  site.anchored = true;
  site.anchor = { x: rock.pos.x, z: rock.pos.z, radius: rock.radius };
  site.boreSeed = 4242;
  state.sites.order.push(site.id);
  state.sites.byId[site.id] = site;
  return { ...ctx, rock, site };
}

test('a pulse on a working claim reports one Industrial site in place of the rock', () => {
  const { state, bus, registry, site, rock } = claimWorld();
  site.machines = [
    { id: 'core', defId: 'sm_massline_core', col: 10, row: 10 },
    { id: 'bay', defId: 'sm_fabricator', col: 11, row: 10, mode: 'sr_fab_courier' },
  ];
  for (let row = 9; row <= 11; row++) {
    for (let col = 9; col <= 12; col++) site.cleared.push(tileIndex(col, row));
  }
  registry.get('asteroidSites')._tickSite(site, 1, state);
  let signals;
  bus.on('signal:scanResults', (result) => { signals = result.signals; });
  state.input.actions = { scanPulse: true };
  registry.get('scanner').update(1 / 60, state);

  const returns = signals.filter((row) => row.entityId === rock.id);
  assert.equal(returns.length, 1);
  assert.equal(returns[0].sourceId, site.id);
  assert.equal(returns[0].classification, 'INDUSTRIAL SITE');
  assert.match(returns[0].detail, /signature/i);
});

test('a patrol at the bore mouth witnesses a stow on the same cargo update', () => {
  const { state, bus, helpers, registry, rock, site } = claimWorld();
  helpers.spawnEntity({
    type: 'ship', pos: { x: -80, z: 0 }, radius: 12, data: { ai: { lawful: true } },
  });
  // One straight passage: the miner, the mouth, then a single hollow cell.
  const field = Array.from({ length: 8 }, () => Array.from({ length: 6 },
    () => ({ type: 'rock', hp: 8, maxHp: 8, hardness: 1 })));
  for (const col of [2, 3, 4]) {
    field[col][2] = { type: 'empty' };
    site.cleared.push(tileIndex(col, 2));
  }
  rock.data.drillCleared = site.cleared.slice();
  state.drill = { active: true, asteroidId: rock.id, field, avatar: { col: 2, row: 2, faceDir: 'right' } };
  addCargo(state, 'cmdty_narcotics', 2);
  state.player.cargo.selectedId = 'cmdty_narcotics';
  const lines = [];
  bus.on('toast', ({ text }) => lines.push(text));
  state.input.actions = { jettisonLotAll: true };
  registry.get('cargo').update(1 / 60, state);

  assert.equal(site.deadDrop.sealed, true);
  assert.equal(site.deadDrop.stacks.cmdty_narcotics, 2);
  assert.equal(site.deadDrop.witnessed, true);
  assert.ok(lines.some((line) => line.includes('A patrol saw you at the mouth')));
});
