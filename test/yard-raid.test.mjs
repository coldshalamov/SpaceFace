import test from 'node:test';
import assert from 'node:assert/strict';

import { createSimulation } from '../src/core/sim.js';
import { sectorLocalToGlobalForSector } from '../src/data/sectorCoordinates.js';
import { save } from '../src/save/saveSystem.js';
import { aftermathForSector, aftermathWrecks } from '../src/systems/aftermathWrecks.js';
import { asteroidSites, makeSiteRecord } from '../src/systems/asteroidSites.js';
import { claims } from '../src/systems/claims.js';
import { combat } from '../src/systems/combat.js';
import { encounterDirector } from '../src/systems/encounterDirector.js';
import { spawnBudget } from '../src/systems/spawnBudget.js';
import { pickYardRound, startYardRaid, yardWorth } from '../src/systems/yardRaid.js';

function yard({ sectorId = 'sector_io_reach', withSave = false } = {}) {
  const systems = [combat, spawnBudget, encounterDirector, aftermathWrecks];
  if (withSave) systems.push(asteroidSites, claims, save);
  const sim = createSimulation({ seed: 47, systems });
  const { state } = sim;
  state.mode = 'flight';
  state.world.currentSectorId = sectorId;
  const pos = sectorLocalToGlobalForSector({ x: 2000, z: -1200 }, sectorId);
  const rock = sim.spawn({ type: 'asteroid', pos, radius: 90, data: { siteId: 'claim_7' } });
  const player = sim.spawn({
    type: 'ship', team: 0, pos: { x: pos.x + 300, z: pos.z }, radius: 8, hull: 200, hullMax: 200,
    data: { defId: 'ship_kestrel', fittings: [] },
  });
  state.playerId = player.id;
  const site = makeSiteRecord({ id: 'claim_7', asteroidId: rock.id, sectorId, createdT: state.simTime });
  site.anchored = true;
  site.anchor = { x: pos.x - 1500, z: pos.z, radius: 90 };
  site.machines.push({ id: 'core', defId: 'sm_massline_core', col: 14, row: 1 });
  site.laneStores.push(
    { cells: [1], store: { cmdty_ore_iron: 20 } },
    { cells: [3], store: { cmdty_ore_copper: 5 } },
  );
  site.exportBuffer.cmdty_ore_copper = 50;
  state.sites = { ...state.sites, byId: { [site.id]: site }, order: [site.id] };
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
  assert.equal(site.lastRaidAt, undefined, 'an unfinished fight has no cooldown');
  assert.deepEqual(startYardRaid(h, site.id), { ok: false, reason: 'in_progress' });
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
  assert.equal(site.lastRaidAt, receipts[0].t);
  assert.deepEqual(startYardRaid(h, site.id), { ok: false, reason: 'cooldown' });
  const wrecks = aftermathForSector(state, site.sectorId).filter(w => w.encounterId === live.id);
  assert.equal(wrecks.length, 4);
});

test('Continue retries a blocked raid once, with the original deadline and only surviving Jumpers', t => {
  const h = yard({ withSave: true });
  const { sim, state, site, director } = h;
  t.after(() => sim.dispose());
  const saver = sim.registry.get('save');
  const snapshot = () => JSON.parse(JSON.stringify(saver.serialize('quick')));
  const before = snapshot();
  const { encounterId } = startYardRaid(h, site.id);
  const first = state.encounterDirector.live[encounterId];
  sim.runTicks(240);
  sim.registry.get('combat').kill(state.entities.get(first.ids[0]), state.playerId);
  const mid = snapshot();
  const spawns = [];
  sim.bus.on('encounter:spawned', p => {
    if (p.encounterId === encounterId) spawns.push(p.count);
  });
  assert.equal(saver.loadEnvelope(mid), true);
  state.world.currentSectorId = 'sector_helios_prime';
  sim.runTicks(90);
  assert.deepEqual(spawns, [], 'the raid waits for the yard sector');
  state.world.currentSectorId = site.sectorId;
  const budget = director.helpers.spawnBudget;
  budget.request(budget.available() - 2, 'traffic');
  sim.runTicks(90);
  assert.equal(state.encounterDirector.live[encounterId], undefined);
  assert.equal(state.sites.byId[site.id].lastRaidAt, undefined);
  assert.equal(startYardRaid(h, site.id).reason, 'in_progress');
  budget.release('traffic');
  sim.runTicks(180);
  const resumed = state.encounterDirector.live[encounterId];
  assert.ok(resumed, 'Continue re-admits the same encounter');
  assert.deepEqual(spawns, [3]);
  assert.equal(resumed.phase, 'conflict');
  assert.equal(resumed.deadlineAt, first.deadlineAt);
  const crew = state.entityList.filter(e => e.alive && e.data?.ai?.encounterId === encounterId);
  assert.deepEqual(crew.map(e => e.data.lootTableId), ['wasp_swarmer', 'wasp_swarmer', 'wasp_swarmer']);
  for (const e of crew) sim.registry.get('combat').kill(e, state.playerId);
  sim.runTicks(90);
  assert.equal(state.encounterDirector.receipts.at(-1).outcome, 'defended');
  assert.equal(saver.loadEnvelope(snapshot()), true);
  sim.runTicks(90);
  assert.equal(state.encounterDirector.live[encounterId], undefined);
  assert.equal(startYardRaid(h, site.id).reason, 'cooldown');
  assert.equal(saver.loadEnvelope(before), true, 'older sites without a raid still load');
  sim.runTicks(90);
  assert.equal(state.encounterDirector.live[encounterId], undefined);
  assert.equal(state.sites.byId[site.id].lastRaidAt, undefined);
});

test('recoverable death settles the raid once before the pilot can recover between ticks', () => {
  const h = yard({ sectorId: 'sector_helios_prime' });
  const { sim, state, site, player } = h;
  const { encounterId } = startYardRaid(h, site.id);
  const outcomes = [];
  sim.bus.on('encounter:resolved', p => {
    if (p.encounterId === encounterId) outcomes.push(p.outcome);
  });
  sim.registry.get('combat').kill(player, state.encounterDirector.live[encounterId].ids[0]);
  assert.deepEqual(outcomes, ['destroyed']);
  assert.equal(site.lastRaidAt, 0, 'a completed raid at time zero counts');
  sim.bus.emit('player:recoveryRequested', { source: 'after_action' });
  assert.equal(player.alive, true);
  sim.runTicks(120);
  assert.deepEqual(outcomes, ['destroyed']);
  assert.equal(startYardRaid(h, site.id).reason, 'cooldown');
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
