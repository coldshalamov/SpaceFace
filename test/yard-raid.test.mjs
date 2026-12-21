import test from 'node:test';
import assert from 'node:assert/strict';

import { createSimulation } from '../src/core/sim.js';
import { sectorLocalToGlobalForSector } from '../src/data/sectorCoordinates.js';
import { aftermathForSector, aftermathWrecks } from '../src/systems/aftermathWrecks.js';
import { makeSiteRecord } from '../src/systems/asteroidSites.js';
import { combat } from '../src/systems/combat.js';
import { encounterDirector } from '../src/systems/encounterDirector.js';
import { spawnBudget } from '../src/systems/spawnBudget.js';
import { pickYardRound, startYardRaid, yardWorth } from '../src/systems/yardRaid.js';

function yard() {
  const sim = createSimulation({ seed: 47, systems: [combat, spawnBudget, encounterDirector, aftermathWrecks] });
  const { state } = sim;
  state.mode = 'flight';
  const sectorId = 'sector_io_reach';
  state.world.currentSectorId = sectorId;
  const pos = sectorLocalToGlobalForSector({ x: 2000, z: -1200 }, sectorId);
  const rock = sim.spawn({ type: 'asteroid', pos, radius: 90 });
  const player = sim.spawn({
    type: 'ship', team: 0, pos: { x: pos.x + 300, z: pos.z }, radius: 8, hull: 200, hullMax: 200,
  });
  state.playerId = player.id;
  const site = makeSiteRecord({ id: 'claim_7', asteroidId: rock.id, sectorId, createdT: state.simTime });
  site.anchored = true;
  site.anchor = { x: pos.x - 1500, z: pos.z, radius: 90 };
  site.machines.push({ id: 'core', defId: 'sm_massline_core' });
  site.laneStores.push(
    { cells: [1], store: { cmdty_ore_iron: 20 } },
    { cells: [3], store: { cmdty_ore_copper: 5 } },
  );
  site.exportBuffer.cmdty_ore_copper = 50;
  state.sites = { byId: { [site.id]: site }, order: [site.id] };
  return { sim, state, director: sim.registry.get('encounterDirector'), site, rock, player };
}

test('Knock Knock stages an exact crew at the live rock and leaves their wrecks after defense', () => {
  const h = yard();
  const { sim, state, site, rock, player } = h;
  const alerts = [];
  sim.bus.on('encounter:voice', line => alerts.push(line));
  assert.equal(yardWorth(site), 2000);
  const result = startYardRaid(h, site.id);
  assert.deepEqual(result, { ok: true, encounterId: 'yard-raid:claim_7:0' });
  assert.equal(site.lastRaidAt, 0, 'a real start at time zero counts');
  assert.deepEqual(startYardRaid(h, site.id), { ok: false, reason: 'cooldown' });
  const live = state.encounterDirector.live[result.encounterId];
  assert.equal(live.shapeId, 'yard_knock_knock');
  assert.equal(live.deadlineAt, 240);
  const raiders = live.ids.map(id => state.entities.get(id));
  assert.deepEqual(raiders.map(e => e.data.lootTableId),
    ['reaver_pirate', 'wasp_swarmer', 'wasp_swarmer', 'wasp_swarmer']);
  for (const e of raiders) {
    const radius = Math.hypot(e.pos.x - rock.pos.x, e.pos.z - rock.pos.z);
    assert.ok(Math.abs(radius - 700) < 0.01, 'each raider starts 700 wu from the rock');
    assert.equal(e.data.ai.passive, true);
  }
  sim.runTicks(120);
  assert.equal(live.phase, 'staging');
  assert.deepEqual(alerts.filter(a => a.encounterId === live.id && a.primary).map(a => a.text),
    ['JUMPER: Nice rock. Somebody should mind it.']);
  sim.runTicks(120);
  assert.equal(live.phase, 'conflict');
  for (const e of raiders) {
    assert.equal(e.data.ai.passive, false);
    sim.registry.get('combat').kill(e, player.id);
  }
  sim.runTicks(60);
  const receipts = state.encounterDirector.receipts.filter(r => r.shape === live.shapeId);
  assert.equal(receipts.length, 1);
  assert.equal(receipts[0].outcome, 'defended');
  assert.equal(receipts[0].text, 'Rock held. Their wrecks are yours.');
  const wrecks = aftermathForSector(state, site.sectorId).filter(w => w.encounterId === live.id);
  assert.equal(wrecks.length, 4);
});

test('a 1,000 cr yard is too small and the first round opens at 1,500 cr even when wanted', () => {
  const h = yard();
  h.site.laneStores.length = 0;
  h.site.exportBuffer.cmdty_ore_copper = 25;
  assert.equal(yardWorth(h.site), 1000);
  assert.deepEqual(startYardRaid(h, h.site.id), { ok: false, reason: 'too_small' });
  assert.equal(h.site.lastRaidAt, undefined);
  assert.equal(pickYardRound(1499, { wanted: true }), null);
  assert.equal(pickYardRound(1500, { wanted: true }).id, 'yard_knock_knock');
});

test('a short spawn budget leaves the raid available for a full crew at the saved anchor', () => {
  const h = yard();
  const budget = h.director.helpers.spawnBudget;
  budget.request(budget.available() - 3, 'traffic');
  assert.deepEqual(startYardRaid(h, h.site.id), { ok: false, reason: 'spawn_cap' });
  assert.equal(h.site.lastRaidAt, undefined);
  budget.release('traffic');
  h.site.asteroidId = null;
  const result = startYardRaid(h, h.site.id);
  assert.equal(result.ok, true);
  const live = h.state.encounterDirector.live[result.encounterId];
  assert.deepEqual(live.anchor, { x: h.site.anchor.x, z: h.site.anchor.z });
  assert.equal(live.ids.length, 4);
});
