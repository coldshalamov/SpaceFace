// SIM-YARD-RAID-LOSS: a lost raid round takes a fifth of the stock and switches
// the best machine off for ten sim minutes. The ledger says exactly what it
// cost, the machine comes back on its own, and nothing is ever deleted.
import test from 'node:test';
import assert from 'node:assert/strict';

import { createSimulation } from '../src/core/sim.js';
import { DRILL_CONST } from '../src/systems/drill.js';
import { sectorLocalToGlobalForSector } from '../src/data/sectorCoordinates.js';
import { save } from '../src/save/saveSystem.js';
import { aftermathWrecks } from '../src/systems/aftermathWrecks.js';
import { asteroidSites, makeSiteRecord } from '../src/systems/asteroidSites.js';
import { claims } from '../src/systems/claims.js';
import { combat } from '../src/systems/combat.js';
import { encounterDirector } from '../src/systems/encounterDirector.js';
import { spawnBudget } from '../src/systems/spawnBudget.js';
import { startYardRaid } from '../src/systems/yardRaid.js';
import { ensureWinchHook } from '../src/systems/yardWinch.js';
import { computeSectorSupplyMatrix } from '../src/systems/beltEmpireSystem.js';
import { solveRadiatorThermal } from '../src/systems/siteRadiatorReadModel.js';
import { hash32 } from '../src/core/rng.js';
import { SITE_BALANCE } from '../src/data/sites.js';
import { storeTotal } from '../src/systems/siteLogistics.js';
import { machineLensModel } from '../src/ui/asteroid/inspector.js';
import { miningNextStep } from '../src/ui/asteroid/progressionGuide.js';

const REFINED = 'cmdty_refined_metals';
const LOSS_LINE = 'Jumpers took 38 Refined Metals. Smelter is off for now.';

function yardLoss({ sectorId = 'sector_io_reach', refined = 190, withDrill = true, withSmelter = true, withWinch = false, withGasTap = false, withMassDriver = false, withRobotFactory = false, withRelay = false, withPort = false, withSecondPort = false, withShuttleDock = false, smelterBesideSpike = false, powerCells = [] } = {}) {
  const sim = createSimulation({
    seed: 47,
    systems: [combat, spawnBudget, encounterDirector, aftermathWrecks, asteroidSites, claims, save],
  });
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
  if (withDrill) site.machines.push({ id: 'drill', defId: 'sm_extractor', col: 5, row: 5 });
  // Beside the Spike (col 14, row 1) so the Winch shares its power net.
  if (withWinch) site.machines.push({ id: 'winch', defId: 'sm_winch', col: 15, row: 1 });
  if (withSmelter) site.machines.push({ id: 'smelter', defId: 'sm_refinery', col: smelterBesideSpike ? 15 : 7, row: smelterBesideSpike ? 1 : 5, mode: 'sr_smelt_iron' });
  if (withGasTap) site.machines.push({ id: 'tap', defId: 'sm_gas_tap', col: 5, row: 5 });
  // Beside the Spike like the Winch, so each shares the Spike's power net.
  if (withMassDriver) site.machines.push({ id: 'driver', defId: 'sm_mass_driver', col: 15, row: 1 });
  if (withRobotFactory) site.machines.push({ id: 'bay', defId: 'sm_robot_factory', col: 15, row: 1, mode: 'sr_build_robot' });
  // Relay and ports sit beside the Spike (14,1) so each shares its power net.
  if (withRelay) site.machines.push({ id: 'relay', defId: 'sm_relay', col: 15, row: 1 });
  if (withPort) site.machines.push({ id: 'port', defId: 'sm_cargo_port', col: 15, row: 1 });
  if (withSecondPort) site.machines.push({ id: 'port2', defId: 'sm_cargo_port', col: 13, row: 1 });
  // Beside the Spike like the ports, so the dock shares its power net.
  if (withShuttleDock) site.machines.push({ id: 'dock', defId: 'sm_shuttle_dock', col: 15, row: 1 });
  if (powerCells.length) {
    site.overlays.power.push(...powerCells.map(([col, row]) => row * DRILL_CONST.COLS + col));
  }
  // One lane over the whole grid: every machine is on it and 190 units fit its
  // capacity, so a tick's reconcile has nothing to spill before the raid lands.
  const allCells = Array.from({ length: DRILL_CONST.COLS * DRILL_CONST.ROWS }, (_, i) => i);
  site.laneStores.push({ cells: allCells, store: refined > 0 ? { [REFINED]: refined } : {} });
  state.sites = { ...state.sites, byId: { [site.id]: site }, order: [site.id] };
  // Normalize through a real save round-trip, as a loaded claim would arrive.
  const saver = sim.registry.get('save');
  const snapshot = JSON.parse(JSON.stringify(saver.serialize('quick')));
  assert.equal(saver.loadEnvelope(snapshot), true, 'harness save loads');
  const loaded = state.sites.byId[site.id];
  const siteNow = () => state.sites.byId[site.id];
  return {
    sim, state, saver, site: loaded, siteNow,
    // The load rebuilt the entity set; hand back the live objects, not stale refs.
    rock: state.entities.get(loaded.asteroidId), player: state.entities.get(state.playerId),
    director: sim.registry.get('encounterDirector'),
    sites: sim.registry.get('asteroidSites'),
    machine: (defId) => siteNow().machines.find((m) => m.defId === defId),
    ledgerTexts: () => siteNow().ledger.map((e) => e.text),
  };
}

test('losing through the live bus takes a fifth, switches the Smelter off, and names the cost', (t) => {
  const h = yardLoss();
  t.after(() => h.sim.dispose());
  const { sim, state, site, sites } = h;
  const smelter = h.machine('sm_refinery');
  const drill = h.machine('sm_extractor');
  const spike = h.machine('sm_massline_core');
  const until0 = state.simTime + 600;

  sim.bus.emit('yard:raidLost', { siteId: site.id, roundId: 'yard_knock_knock' });

  assert.equal(site.laneStores[0].store[REFINED], 152, '190 - a fifth (38) = 152 left');
  assert.equal(smelter.raidDownUntil, until0, 'best machine (ladder 3) is off for 600 s');
  assert.equal('raidDownUntil' in drill, false, 'the Drill stays on');
  assert.equal('raidDownUntil' in spike, false, 'the Spike is never switched off');
  assert.equal(site.ledger[0].text, LOSS_LINE);
  assert.equal(site.ledger[0].kind, 'bad');

  sites._tickSite(site, 1, state);
  const rt = sites._runtime(site);
  assert.equal(rt.status[smelter.id].state, 'raided');
  assert.equal(rt.status[smelter.id].limit, 'raid');

  state.simTime += 600;
  sites._tickSite(site, 1, state);
  assert.equal('raidDownUntil' in smelter, false, 'the key clears when the time runs out');
  assert.notEqual(rt.status[smelter.id].state, 'raided', 'the Smelter works again');
  assert.ok(h.ledgerTexts().includes("Smelter's back on."), 'the ledger says it is back on');
});

test('an empty yard still loses the machine, and says so without inventing a take', (t) => {
  const h = yardLoss({ refined: 0 });
  t.after(() => h.sim.dispose());
  const smelter = h.machine('sm_refinery');

  h.sim.bus.emit('yard:raidLost', { siteId: h.site.id, roundId: 'yard_knock_knock' });

  assert.equal(smelter.raidDownUntil, h.state.simTime + 600);
  assert.equal(h.site.ledger[0].text, 'Jumpers hit the Smelter. It is off for now.');
  assert.equal(h.site.machines.length, 3, 'nothing is deleted');
});

test('a raid lost on the ground charges the yard once, through the real resolve', (t) => {
  // No Drill: nothing produces into the store while the raid runs, so the
  // fifth taken is exactly a fifth of the 190 waiting.
  const h = yardLoss({ withDrill: false });
  t.after(() => h.sim.dispose());
  const { sim, state, site, player } = h;
  const smelter = h.machine('sm_refinery');

  const started = startYardRaid(h, site.id);
  assert.equal(started.ok, true);
  sim.runTicks(240); // staging breath passes, the fight opens
  assert.equal(player.alive, true, 'the pilot survives the staging breath');
  player.pos.x += 10000; // leave the rock's ring and stay out
  sim.runTicks(60 * 14);

  const receipts = state.encounterDirector.receipts.filter((r) => r.shape === 'yard_knock_knock');
  assert.equal(receipts.length, 1);
  assert.equal(receipts[0].outcome, 'retreated');
  assert.equal(site.yardRaid, undefined, 'the raid is settled');
  const refinedLeft = site.laneStores.reduce((sum, l) => sum + (l.store[REFINED] || 0), 0)
    + (site.exportBuffer[REFINED] || 0);
  assert.equal(refinedLeft, 152, 'charged exactly once');
  assert.equal(smelter.raidDownUntil, site.lastRaidAt + 600);
  assert.ok(h.ledgerTexts().includes(LOSS_LINE), 'the ledger names the cost');
  assert.equal(h.ledgerTexts().filter((x) => x === LOSS_LINE).length, 1, 'no double charge');
});

test('old saves load unchanged, a switched-off machine rides the save, corruption drops the key', (t) => {
  const h = yardLoss();
  t.after(() => h.sim.dispose());
  const { sim, saver, machine } = h;
  const snapshot = () => JSON.parse(JSON.stringify(saver.serialize('quick')));
  const smelterOf = (machines) => machines.find((m) => m.defId === 'sm_refinery');

  const before = snapshot();
  assert.equal(saver.loadEnvelope(before), true);
  assert.equal('raidDownUntil' in smelterOf(h.siteNow().machines), false, 'no key is invented');

  sim.bus.emit('yard:raidLost', { siteId: h.site.id, roundId: 'yard_knock_knock' });
  const downUntil = machine('sm_refinery').raidDownUntil;
  assert.ok(Number.isFinite(downUntil) && downUntil > 0);
  assert.equal(saver.loadEnvelope(snapshot()), true);
  assert.equal(smelterOf(h.siteNow().machines).raidDownUntil, downUntil, 'the shutdown survives a load');

  // Corrupt the live records, then save and load: normalize on load is the
  // repair under test (tampering with the envelope itself fails its checksum).
  machine('sm_refinery').raidDownUntil = 'soon';
  machine('sm_extractor').raidDownUntil = -5;
  assert.equal(saver.loadEnvelope(snapshot()), true, 'a corrupt shutdown still loads');
  assert.equal('raidDownUntil' in smelterOf(h.siteNow().machines), false, 'corrupt value dropped');
  assert.equal('raidDownUntil' in h.machine('sm_extractor'), false, 'corrupt value dropped');
});

test('a raided Winch drops its load and stops reeling while it is down, then hauls again', (t) => {
  // No Smelter (ladder 3): the Winch (ladder 2) is the best machine on the rock,
  // so a lost round switches the Winch off — and the drum must actually stop.
  const h = yardLoss({ withDrill: false, withSmelter: false, withWinch: true });
  t.after(() => h.sim.dispose());
  const { sim, state, sites } = h;
  const site = h.siteNow();
  const winch = h.machine('sm_winch');
  assert.ok(winch, 'the yard has a Winch');
  const hook = ensureWinchHook(sites, site, winch);
  assert.ok(hook, 'the hook is live on the rock lip');
  sites.update(1, state); // let the power network settle before the load arrives

  const chunk = sim.spawn({
    type: 'asteroid', radius: 10, mass: 20,
    pos: { x: hook.pos.x + Math.cos(hook.rot) * 80, z: hook.pos.z + Math.sin(hook.rot) * 80 },
    data: { isChunk: true },
  });
  sim.runTicks(30);
  assert.equal(hook.data.yardWinch.reelTargetId, chunk.id, 'the powered Winch takes the load');
  assert.equal(chunk.data.yardReel?.machineId, winch.id);

  sim.bus.emit('yard:raidLost', { siteId: site.id, roundId: 'yard_knock_knock' });
  assert.equal(winch.raidDownUntil, state.simTime + 600, 'the Winch is the machine switched off');
  assert.ok(h.ledgerTexts().includes('Jumpers took 38 Refined Metals. Winch is off for now.'));

  sim.runTicks(120);
  assert.equal(hook.data.yardWinch.reelTargetId, null, 'the drum lets go while raided');
  assert.equal(chunk.data.yardReel, undefined, 'the load is released, not held');
  assert.ok(state.entities.get(chunk.id) === chunk, 'the load is left intact, not taken');
  assert.equal(h.ledgerTexts().some((x) => x.startsWith('Hook took')), false, 'nothing was hauled in');
  const refinedLeft = site.laneStores.reduce((sum, l) => sum + (l.store[REFINED] || 0), 0);
  assert.equal(refinedLeft, 152, 'only the raid fifth left the store');

  state.simTime += 600;
  sites._tickSite(site, 1, state);
  assert.equal('raidDownUntil' in winch, false, 'the shutdown runs out');
  sim.runTicks(30);
  assert.equal(hook.data.yardWinch.reelTargetId, chunk.id, 'the Winch hauls again once back on');
});

test('a raid lost by the pilot dying charges the yard once, through the real resolve', (t) => {
  const h = yardLoss({ withDrill: false });
  t.after(() => h.sim.dispose());
  const { sim, state, site, player } = h;
  const smelter = h.machine('sm_refinery');

  const started = startYardRaid(h, site.id);
  assert.equal(started.ok, true);
  sim.runTicks(240); // staging breath passes, the fight opens
  assert.equal(player.alive, true, 'the pilot survives the staging breath');

  player.alive = false;
  sim.bus.emit('player:death', { id: player.id });
  sim.runTicks(120);

  const receipts = state.encounterDirector.receipts.filter((r) => r.shape === 'yard_knock_knock');
  assert.equal(receipts.length, 1);
  assert.equal(receipts[0].outcome, 'destroyed');
  assert.equal(site.yardRaid, undefined, 'the raid is settled');
  const refinedLeft = site.laneStores.reduce((sum, l) => sum + (l.store[REFINED] || 0), 0)
    + (site.exportBuffer[REFINED] || 0);
  assert.equal(refinedLeft, 152, 'charged exactly once');
  assert.equal(smelter.raidDownUntil, site.lastRaidAt + 600);
  assert.equal(h.ledgerTexts().filter((x) => x === LOSS_LINE).length, 1, 'no double charge');
});

test('a defended raid charges nothing', (t) => {
  const h = yardLoss({ withDrill: false });
  t.after(() => h.sim.dispose());
  const { sim, state, site } = h;
  const smelter = h.machine('sm_refinery');

  const started = startYardRaid(h, site.id);
  assert.equal(started.ok, true);
  sim.runTicks(240); // staging breath passes, the fight opens

  const live = Object.values(state.encounterDirector.live).find((l) => l.script === 'yardRaid');
  assert.ok(live, 'the raid is live');
  assert.ok(live.ids.length > 0, 'the crew is on the field');
  for (const id of live.ids) {
    const ship = state.entities.get(id);
    if (ship) ship.alive = false;
  }
  sim.runTicks(240);

  const receipts = state.encounterDirector.receipts.filter((r) => r.shape === 'yard_knock_knock');
  assert.equal(receipts.length, 1);
  assert.equal(receipts[0].outcome, 'defended');
  assert.equal(site.yardRaid, undefined, 'the raid is settled');
  const refinedLeft = site.laneStores.reduce((sum, l) => sum + (l.store[REFINED] || 0), 0)
    + (site.exportBuffer[REFINED] || 0);
  assert.equal(refinedLeft, 190, 'a defended yard keeps its stock');
  assert.equal('raidDownUntil' in smelter, false, 'no machine is switched off');
  assert.equal(h.ledgerTexts().includes(LOSS_LINE), false, 'the ledger never names a loss');
});

test('jumping sector mid-raid loses the round like retreating in-sector', (t) => {
  const h = yardLoss({ withDrill: false });
  t.after(() => h.sim.dispose());
  const { sim, state, site } = h;
  const smelter = h.machine('sm_refinery');

  const started = startYardRaid(h, site.id);
  assert.equal(started.ok, true);
  sim.runTicks(240); // staging breath passes, the fight opens

  sim.bus.emit('sector:exit', { sectorId: site.sectorId });
  sim.runTicks(60);

  assert.equal(site.yardRaid, undefined, 'the raid is retired on the jump');
  const refinedLeft = site.laneStores.reduce((sum, l) => sum + (l.store[REFINED] || 0), 0)
    + (site.exportBuffer[REFINED] || 0);
  assert.equal(refinedLeft, 152, 'fleeing the sector still pays the fifth');
  assert.ok(Number.isFinite(smelter.raidDownUntil), 'the best machine is switched off');
  assert.equal(h.ledgerTexts().filter((x) => x === LOSS_LINE).length, 1, 'charged exactly once');
});

test('a raided Smelter draws no power, and draws again the moment it is back on', (t) => {
  const h = yardLoss();
  t.after(() => h.sim.dispose());
  const { state, sites } = h;
  const smelter = () => h.machine('sm_refinery');
  const totals = () => {
    const compPower = sites._runtime(h.siteNow()).compPower || {};
    return Object.values(compPower).reduce(
      (acc, c) => ({ gen: acc.gen + c.gen, draw: acc.draw + c.draw }),
      { gen: 0, draw: 0 },
    );
  };

  sites._tickSite(h.siteNow(), 1, state);
  const before = totals();
  assert.ok(before.draw >= 8, 'the Smelter is drawing before the raid');

  h.sim.bus.emit('yard:raidLost', { siteId: h.siteNow().id, roundId: 'yard_knock_knock' });
  assert.equal(smelter().raidDownUntil, state.simTime + 600, 'the Smelter is switched off');

  sites._tickSite(h.siteNow(), 1, state);
  const down = totals();
  assert.equal(down.draw, before.draw - 8, 'a switched-off machine draws nothing (Smelter: 8 MW)');
  assert.equal(down.gen, before.gen, 'generation is untouched by a raided consumer');
  assert.equal(sites._runtime(h.siteNow()).status[smelter().id].state, 'raided');

  state.simTime += 600; // exactly raidDownUntil: equality is back on
  sites._tickSite(h.siteNow(), 1, state);
  assert.equal('raidDownUntil' in smelter(), false, 'the shutdown runs out at expiry');
  assert.equal(totals().draw, before.draw, 'the Smelter draws again once back on');
});

test('a raided Gas Tap generates nothing, so its yard goes dark until it is back on', (t) => {
  // Tap (5,5) cabled to the Smelter (7,5) through (6,5): one net, and the tap
  // is its only supply. No Drill, so nothing else produces or draws.
  const h = yardLoss({ withDrill: false, withGasTap: true, powerCells: [[6, 5]] });
  t.after(() => h.sim.dispose());
  const { state, sites } = h;
  const tap = () => h.machine('sm_gas_tap');
  const smelter = () => h.machine('sm_refinery');
  assert.ok(tap(), 'the yard has a Gas Tap');

  // Deterministic seams: gas pockets seal the tap's whole ring, and every
  // vein becomes plain rock so no conductor run can join this net to the Spike.
  const rt0 = sites._runtime(h.siteNow());
  for (const column of rt0.field) {
    for (let r = 0; r < column.length; r++) {
      if (column[r]?.type === 'vein') column[r] = { type: 'rock' };
    }
  }
  for (let dc = -1; dc <= 1; dc++) {
    for (let dr = -1; dr <= 1; dr++) {
      if (!dc && !dr) continue;
      rt0.field[tap().col + dc][tap().row + dr] = { type: 'gas' };
    }
  }
  rt0.netDirty = true;
  rt0.geoDirty = true;

  sites._tickSite(h.siteNow(), 1, state);
  const rt = sites._runtime(h.siteNow());
  const tapKey = rt.powerCompByMachine[tap().id];
  assert.equal(tapKey, rt.powerCompByMachine[smelter().id], 'the cable puts tap and Smelter on one net');
  const before = rt.compPower[tapKey];
  assert.equal(before.draw, 8, 'the Smelter draws 8 MW on the tap net');
  assert.ok(before.gen >= 8, 'the tap generates before the raid');
  assert.equal(before.ratio, 1, 'the Smelter is fully served before the raid');
  const projBefore = sites.projection(h.siteNow().id).power.find((p) => p.key === tapKey);
  assert.ok(projBefore.gen > 0, 'the projection sees the tap generating before the raid');

  h.sim.bus.emit('yard:raidLost', { siteId: h.siteNow().id, roundId: 'yard_knock_knock' });
  const until = tap().raidDownUntil;
  assert.equal(until, state.simTime + 600, 'the Gas Tap (ladder 6) is the machine switched off');
  assert.equal('raidDownUntil' in smelter(), false, 'the Smelter stays on');

  sites._tickSite(h.siteNow(), 1, state);
  const rtDown = sites._runtime(h.siteNow());
  assert.equal(rtDown.compPower[tapKey].gen, 0, 'a switched-off tap generates nothing');
  assert.equal(rtDown.compPower[tapKey].draw, 8, 'the Smelter still draws; nothing supplies it');
  assert.equal(rtDown.compPower[tapKey].ratio, 0, 'the tap net is dark while the tap is off');
  assert.equal(rtDown.status[tap().id].state, 'raided');
  assert.equal(rtDown.status[smelter().id].powerRatio, 0, 'the yard is not powered by the raided tap');
  const projDown = sites.projection(h.siteNow().id).power.find((p) => p.key === tapKey);
  assert.equal(projDown.gen, 0, 'the projection agrees: the raided tap generates nothing');
  assert.equal(projDown.draw, 8, 'the projection still counts the Smelter drawing');

  state.simTime = until; // exactly expiry: equality is back on
  sites._tickSite(h.siteNow(), 1, state);
  assert.equal('raidDownUntil' in tap(), false, 'the shutdown runs out at expiry');
  assert.equal(sites._runtime(h.siteNow()).compPower[tapKey].gen, before.gen, 'the tap generates again once back on');
  assert.ok(h.ledgerTexts().includes("Gas Tap's back on."), 'the ledger says it is back on');
});

// --- repair-3: the switched-off machine must also stop in every consumer
// beyond the main power pass. Same strict-> semantics throughout: equality
// with raidDownUntil is back on.

test('a raided Gas Tap exports no shared power to its linked neighbour, and a raided consumer eats none of the surplus', (t) => {
  const h = yardLoss({ withDrill: false });
  t.after(() => h.sim.dispose());
  const { state, sites } = h;
  const dst = h.siteNow();

  // A second rock in the same sector whose only machine is a Gas Tap on a
  // sealed gas ring, linked to the yard by a power tether.
  const srcPos = sectorLocalToGlobalForSector({ x: 2600, z: -1200 }, dst.sectorId);
  const srcRock = h.sim.spawn({ type: 'asteroid', pos: srcPos, radius: 90, data: { siteId: 'claim_src' } });
  const src = makeSiteRecord({ id: 'claim_src', asteroidId: srcRock.id, sectorId: dst.sectorId, createdT: state.simTime });
  src.anchored = true;
  src.anchor = { x: srcPos.x - 1500, z: srcPos.z, radius: 90 };
  src.machines.push({ id: 'tap', defId: 'sm_gas_tap', col: 5, row: 5, mode: 'generate' });
  src.links.push({ id: 'link1', kind: 'power', targetSiteId: dst.id, active: true });
  state.sites.byId[src.id] = src;
  state.sites.order.push(src.id);
  const srcRt = sites._runtime(src);
  for (let dc = -1; dc <= 1; dc++) {
    for (let dr = -1; dr <= 1; dr++) {
      if (!dc && !dr) continue;
      srcRt.field[5 + dc][5 + dr] = { type: 'gas' };
    }
  }
  srcRt.geoDirty = true;
  srcRt.netDirty = true;

  sites._tickSite(dst, 1, state);
  const fullIn = dst.sharedPowerInMw;
  assert.ok(fullIn > 0, 'the tap surplus reaches the yard before the raid');

  // Live producer: losing a raid on the source rock switches its tap off.
  h.sim.bus.emit('yard:raidLost', { siteId: src.id, roundId: 'yard_knock_knock' });
  const tap = src.machines.find((m) => m.defId === 'sm_gas_tap');
  assert.equal(tap.raidDownUntil, state.simTime + 600, 'the tap is the machine switched off');
  sites._tickSite(dst, 1, state);
  assert.equal(dst.sharedPowerInMw, 0, 'a switched-off tap exports nothing');

  state.simTime = tap.raidDownUntil; // exactly expiry: equality is back on
  sites._tickSite(dst, 1, state);
  assert.equal(dst.sharedPowerInMw, fullIn, 'the tap exports again the moment it is back on');
  delete tap.raidDownUntil;

  // Draw side of the same sum: a switched-off consumer on the source rock does
  // not eat into the surplus it exports. (Field arranged directly: the loss
  // itself went through the bus above; this gate is the sum under test.)
  const srcSmelter = { id: 'srcsmelter', defId: 'sm_refinery', col: 7, row: 5, mode: 'sr_smelt_iron' };
  src.machines.push(srcSmelter);
  srcRt.netDirty = true;
  sites._tickSite(dst, 1, state);
  const withConsumerIn = dst.sharedPowerInMw;
  assert.ok(Math.abs(withConsumerIn - (fullIn - 8 * 0.85)) < 0.002, 'the live consumer eats 8 MW of surplus before the raid');
  srcSmelter.raidDownUntil = state.simTime + 600;
  sites._tickSite(dst, 1, state);
  assert.equal(dst.sharedPowerInMw, fullIn, 'the switched-off consumer eats nothing');
  delete srcSmelter.raidDownUntil;
  sites._tickSite(dst, 1, state);
  assert.equal(dst.sharedPowerInMw, withConsumerIn, 'back on, the consumer draws again');
});

test('the sector supply matrix counts a raided machine in neither generation nor draw, ticked or not', (t) => {
  // Smelter beside the Spike so it is powered (and producing) before the raid.
  const h = yardLoss({ smelterBesideSpike: true });
  t.after(() => h.sim.dispose());
  const { state, sites } = h;
  const site = h.siteNow();
  const smelter = () => h.machine('sm_refinery');
  const rowOf = () => computeSectorSupplyMatrix(sites, site.sectorId).sites.find((s) => s.siteId === site.id);

  sites._tickSite(site, 1, state);
  const before = rowOf();
  assert.ok(before.drawMw >= 8, 'the Smelter draws in the matrix before the raid');
  assert.ok((before.prodByGood[REFINED] || 0) > 0, 'the Smelter produces Refined Metals before the raid');

  h.sim.bus.emit('yard:raidLost', { siteId: site.id, roundId: 'yard_knock_knock' });
  const until = smelter().raidDownUntil;
  assert.equal(until, state.simTime + 600);

  // No tick yet: the stored status row is stale, so only the matrix's own
  // gate can keep the switched-off machine out of its sums.
  const unticked = rowOf();
  assert.equal(unticked.drawMw, before.drawMw - 8, 'the raided Smelter draws nothing in the matrix, unticked');
  assert.equal(unticked.prodByGood[REFINED] || 0, 0, 'the raided Smelter produces nothing in the matrix, unticked');

  sites._tickSite(site, 1, state);
  assert.equal(sites._runtime(site).status[smelter().id].powerRatio, 0, 'the ticked status row serves the Smelter nothing');
  const ticked = rowOf();
  assert.equal(ticked.drawMw, before.drawMw - 8, 'the raided Smelter draws nothing in the matrix, ticked');
  assert.equal(ticked.totalPowerGenMw, before.totalPowerGenMw, 'generation is untouched by a raided consumer');

  state.simTime = until; // exactly expiry: equality is back on, no tick needed for the sums
  const backOn = rowOf();
  assert.equal(backOn.drawMw, before.drawMw, 'at expiry the Smelter draws in the matrix again');
  sites._tickSite(site, 1, state); // the tick refreshes the stored status row
  assert.ok((rowOf().prodByGood[REFINED] || 0) > 0, 'at expiry the Smelter produces again');
});

test('projection rows serve a raided machine nothing, so its export rate reads zero', (t) => {
  // Smelter beside the Spike: fully served (ratio 1) before the raid.
  const h = yardLoss({ withDrill: false, smelterBesideSpike: true });
  t.after(() => h.sim.dispose());
  const { state, sites } = h;
  const smelterRow = () => sites.projection(h.siteNow().id).machines.find((m) => m.defId === 'sm_refinery');
  assert.equal(smelterRow().powerRatio, 1, 'the Smelter is fully served before the raid');

  h.sim.bus.emit('yard:raidLost', { siteId: h.siteNow().id, roundId: 'yard_knock_knock' });
  const until = h.machine('sm_refinery').raidDownUntil;
  assert.equal(smelterRow().powerRatio, 0, 'the raided Smelter row serves nothing');

  state.simTime = until; // exactly expiry: equality is back on
  assert.equal(smelterRow().powerRatio, 1, 'the Smelter row is served again at expiry');
});

test('a raid suspends power advice for the Drill until the exact restart time, even between ticks', (t) => {
  const h = yardLoss({ withSmelter: false });
  t.after(() => h.sim.dispose());
  const { site, sites, state } = h;
  const advice = projection => miningNextStep({ drill: {}, site, projection }).id;
  const before = advice(sites.projection(site.id));
  assert.equal(before, 'power', 'the disconnected Drill normally needs a cable');

  h.sim.bus.emit('yard:raidLost', { siteId: site.id, roundId: 'yard_knock_knock' });
  const down = sites.projection(site.id);
  const drill = down.machines.find(m => m.id === 'drill');
  assert.equal(drill.status.state, 'raided');
  assert.equal(drill.status.limit, 'raid');
  assert.equal(machineLensModel(drill).body, 'Raided — restarts in 600s');
  assert.ok(!['power', 'power-capacity'].includes(advice(down)));

  sites._tickSite(site, 1, state);
  state.simTime = h.machine('sm_extractor').raidDownUntil;
  const restored = sites.projection(site.id);
  assert.notEqual(restored.machines.find(m => m.id === 'drill').status.state, 'raided');
  assert.equal(advice(restored), before, 'the cached raid status no longer masks a real fault');
});

test('a raided Gas Tap contributes no export rate in the projection', (t) => {
  // Feedstock mode: the tap's sealed ring pays hydrogen into the export rate.
  const h = yardLoss({ withDrill: false, withSmelter: false, withGasTap: true });
  t.after(() => h.sim.dispose());
  const { state, sites } = h;
  const tap = h.machine('sm_gas_tap');
  tap.mode = 'feedstock';
  delete h.siteNow().exportOff.cmdty_gas_hydrogen; // hydrogen exports are off by default; turn them on
  const rt0 = sites._runtime(h.siteNow());
  for (let dc = -1; dc <= 1; dc++) {
    for (let dr = -1; dr <= 1; dr++) {
      if (!dc && !dr) continue;
      rt0.field[tap.col + dc][tap.row + dr] = { type: 'gas' };
    }
  }
  rt0.geoDirty = true;
  rt0.netDirty = true;

  const before = sites.projection(h.siteNow().id);
  assert.ok(before.exportRatePerMin > 0, 'the tap feeds the export rate before the raid');
  assert.equal(before.machines.find((m) => m.id === tap.id).powerRatio, 1, 'the tap row is served before the raid');

  h.sim.bus.emit('yard:raidLost', { siteId: h.siteNow().id, roundId: 'yard_knock_knock' });
  const until = tap.raidDownUntil;
  assert.equal(until, state.simTime + 600, 'the Gas Tap is the machine switched off');
  const down = sites.projection(h.siteNow().id);
  assert.equal(down.machines.find((m) => m.id === tap.id).powerRatio, 0, 'the raided tap row serves nothing');
  assert.equal(down.exportRatePerMin, 0, 'the raided tap exports nothing');

  state.simTime = until; // exactly expiry: equality is back on
  const backOn = sites.projection(h.siteNow().id);
  assert.equal(backOn.exportRatePerMin, before.exportRatePerMin, 'the tap exports again at expiry');
});

test('a raided Mass Driver adds no link boost until it is back on', (t) => {
  const h = yardLoss({ withDrill: false, withSmelter: false, withMassDriver: true });
  t.after(() => h.sim.dispose());
  const { state, sites } = h;
  const site = h.siteNow();
  const driver = () => h.machine('sm_mass_driver');

  sites._tickSite(site, 1, state);
  const before = sites._runtime(site).synergies.summary;
  assert.equal(before.massDrivers, 1, 'the powered driver counts before the raid');
  assert.ok(before.totalLinkRateBoostPerMin >= 36, 'the driver boost is in the link rate before the raid');

  h.sim.bus.emit('yard:raidLost', { siteId: site.id, roundId: 'yard_knock_knock' });
  const until = driver().raidDownUntil;
  assert.equal(until, state.simTime + 600, 'the Mass Driver is the machine switched off');

  sites._tickSite(site, 1, state);
  const down = sites._runtime(site).synergies.summary;
  assert.equal(down.massDrivers, 0, 'the raided driver does not count');
  assert.equal(down.totalLinkRateBoostPerMin, before.totalLinkRateBoostPerMin - 36, 'the link boost drops the driver term');

  state.simTime = until; // exactly expiry: equality is back on
  sites._tickSite(site, 1, state);
  const backOn = sites._runtime(site).synergies.summary;
  assert.equal(backOn.massDrivers, 1, 'the driver counts again at expiry');
  assert.equal(backOn.totalLinkRateBoostPerMin, before.totalLinkRateBoostPerMin, 'the link boost is whole again at expiry');
});

test('robots hold where they hang while the Robot Bay is raided, then dig again', (t) => {
  // refined: 0 so the lane store has room for dug ore (a full store holds the robot idle).
  const h = yardLoss({ refined: 0, withDrill: false, withSmelter: false, withRobotFactory: true });
  t.after(() => h.sim.dispose());
  const { state, sites } = h;
  const site = h.siteNow();
  const bay = () => h.machine('sm_robot_factory');

  const wild = h.sim.spawn({
    type: 'asteroid', radius: 10,
    pos: { x: site.anchor.x + 900, z: site.anchor.z + 300 },
    data: { yieldRemainingU: 500, yieldU: 500, oreType: 'cmdty_ore_iron' },
  });

  // The robot row and body come from the factory's own completion path; the
  // digging itself is driven by the live site tick below.
  const robot = sites._completeExcavationRobot(site, bay(), state);
  const ent = state.entities.get(robot.entityId);
  assert.ok(ent, 'the completed robot has a flying body');
  robot.targetAsteroidId = wild.id;
  robot.phase = 'digging';
  const ang = (hash32(robot.id, 'robot-dig') % 628) / 100;
  const standoff = (Number(wild.radius) || 9) + 16;
  ent.pos.x = wild.pos.x + Math.cos(ang) * standoff;
  ent.pos.z = wild.pos.z + Math.sin(ang) * standoff;
  ent.vel.x = 0; ent.vel.z = 0;

  sites._tickSite(site, 1, state);
  const dugBefore = robot.cargoU;
  assert.ok(dugBefore > 0, 'the robot digs before the raid');
  assert.equal(robot.phase, 'digging');

  h.sim.bus.emit('yard:raidLost', { siteId: site.id, roundId: 'yard_knock_knock' });
  const until = bay().raidDownUntil;
  assert.equal(until, state.simTime + 600, 'the Robot Bay is the machine switched off');
  const heldPos = { ...ent.pos };

  sites._tickSite(site, 1, state);
  sites._tickSite(site, 1, state);
  assert.equal(robot.cargoU, dugBefore, 'no digging while the bay is down');
  assert.equal(robot.phase, 'idle', 'the robot holds idle while the bay is down');
  assert.equal(ent.vel.x, 0);
  assert.equal(ent.vel.z, 0);
  assert.equal(ent.data.digging, false, 'the body stops digging while the bay is down');
  assert.equal(ent.pos.x, heldPos.x, 'the body hangs where it stopped');
  assert.equal(ent.pos.z, heldPos.z, 'the body hangs where it stopped');

  state.simTime = until; // exactly expiry: equality is back on (first tick re-acquires the face)
  sites._tickSite(site, 1, state);
  sites._tickSite(site, 1, state);
  assert.ok(robot.cargoU > dugBefore, 'the robot digs again once the bay is back on');
});

test('a raided machine makes no heat in the radiator projection until it is back on', (t) => {
  const h = yardLoss({ withDrill: false, smelterBesideSpike: true });
  t.after(() => h.sim.dispose());
  const { state, sites } = h;
  const site = h.siteNow();
  const smelter = () => h.machine('sm_refinery');
  const heatOf = (now) => solveRadiatorThermal(site, sites._runtime(site), 0, now)
    .machines.find((r) => r.id === smelter().id).heat;

  sites._tickSite(site, 1, state);
  assert.ok(heatOf(state.simTime) > 0, 'the served Smelter makes heat before the raid');

  h.sim.bus.emit('yard:raidLost', { siteId: site.id, roundId: 'yard_knock_knock' });
  const until = smelter().raidDownUntil;
  assert.equal(until, state.simTime + 600);
  sites._tickSite(site, 1, state);
  assert.equal(heatOf(state.simTime), 0, 'the raided Smelter makes no heat on its account');
  assert.ok(heatOf(until) > 0, 'at expiry the Smelter makes heat again');
});

// --- repair-4: three surviving consumers that still read a switched-off
// machine as live. Same strict-> semantics: equality is back on. Relay and
// Cargo Port sit outside the raid ladder (null), so their shutdowns are
// arranged on the record directly; the gates under test are the consumers.

test('a raided relay does not speed courier pods when its status row is absent, and is live again at expiry', (t) => {
  const h = yardLoss({ withRelay: true });
  t.after(() => h.sim.dispose());
  const { state, sites } = h;
  const relay = () => h.machine('sm_relay');
  assert.ok(relay(), 'the yard has a Relay');

  sites._tickSite(h.siteNow(), 1, state);
  const rt = sites._runtime(h.siteNow());
  assert.equal(rt.status[relay().id].state, 'running', 'the powered relay runs before the raid');

  h.siteNow().fleet.podsReady = 5;
  // Live _tryLaunch, with the relay's status row deleted: the mid-tick launch
  // case, where the rotation reaches the port before the relay and only the
  // no-row fallback in _tryLaunch can see the relay at all.
  const launchTravel = () => {
    const site = h.siteNow();
    site.exportBuffer = { [REFINED]: SITE_BALANCE.podCapacity };
    site.fleet.lastLaunchT = state.simTime - 9999;
    delete rt.status[relay().id];
    const before = site.fleet.inFlight.length;
    sites._tryLaunch(site, state, {});
    assert.equal(site.fleet.inFlight.length, before + 1, 'the pod launches');
    const pod = site.fleet.inFlight.at(-1);
    return pod.arriveT - pod.launchT;
  };

  const powered = launchTravel();
  relay().raidDownUntil = state.simTime + 600;
  const raided = launchTravel();
  assert.ok(
    Math.abs(raided - powered / SITE_BALANCE.relayPodTravelFactor) < 1e-9,
    'a switched-off relay gives the full travel time, not the sped-up one',
  );

  state.simTime = relay().raidDownUntil; // exactly expiry: equality is back on
  const backOn = launchTravel();
  assert.ok(Math.abs(backOn - powered) < 1e-9, 'at expiry the relay speeds pods again');
});

test('a raided cargo port adds no lane-throughput bonus to its network until it is back on', (t) => {
  const h = yardLoss({ withDrill: false, withSmelter: false, withPort: true, withSecondPort: true });
  t.after(() => h.sim.dispose());
  const { state, sites } = h;
  const site = h.siteNow();
  // Staging only: with no pods ready _tryLaunch leaves the buffer untouched,
  // so what a tick stages is exactly the lane budget the ports supplied.
  site.fleet.podsReady = 0;
  delete site.exportOff[REFINED]; // refined exports are off by default; turn them on
  const stagedInTick = () => {
    const s = h.siteNow();
    for (const key of Object.keys(s.exportBuffer)) delete s.exportBuffer[key];
    // Stock every store the runtime built, in place: the port's own network
    // store is the one that must be full, whichever comp reconcile picked.
    for (const ls of s.laneStores) ls.store[REFINED] = 190;
    const rt0 = sites._runtime(s);
    for (const st of Object.values(rt0.stores || {})) st[REFINED] = 190;
    sites._tickSite(s, 30, state);
    // 'no-pods' is the powered port's signature here: it staged a full load,
    // then _tryLaunch found no pods ready and left the buffer untouched.
    assert.equal(sites._runtime(s).status.port.state, 'no-pods', 'the powered port stages a full load');
    return storeTotal(s.exportBuffer);
  };

  const bothUp = stagedInTick();
  assert.equal(
    bothUp,
    (SITE_BALANCE.laneThroughputPerMin + 2 * SITE_BALANCE.laneThroughputPerPort) / 2,
    'two powered ports: the base plus two handling bonuses for half a minute',
  );

  const port2 = h.siteNow().machines.find((m) => m.id === 'port2');
  port2.raidDownUntil = state.simTime + 600;
  const oneDown = stagedInTick();
  assert.equal(
    oneDown,
    (SITE_BALANCE.laneThroughputPerMin + SITE_BALANCE.laneThroughputPerPort) / 2,
    'the switched-off port contributes no handling bonus',
  );

  state.simTime = port2.raidDownUntil; // exactly expiry: equality is back on
  assert.equal(stagedInTick(), bothUp, 'at expiry the bonus is whole again');
});

test('cell-swap preview promises no gain from a raided neighbour until it is back on', (t) => {
  // Spike + Drill only, so the live loss switches the Drill off.
  const h = yardLoss({ withSmelter: false });
  t.after(() => h.sim.dispose());
  const { state, sites } = h;
  const site = h.siteNow();
  const drill = () => h.machine('sm_extractor');
  const rt = sites._runtime(site);
  const c = drill().col + 1;
  const r = drill().row;
  // An empty cell in the Drill's ring, ready to become solid.
  rt.field[c][r] = { type: 'empty', hp: 0, maxHp: 0, ore: null, hazard: false, tierReq: 1, hardness: 0 };
  const solid = { type: 'rock', hp: 1, maxHp: 1, ore: null, hazard: false, tierReq: 1, hardness: 0 };

  const before = sites._previewCellSwap(site, rt.field, c, r, solid);
  assert.ok(before && before.gained.contacts > 0, 'the preview promises a contact gain before the raid');

  h.sim.bus.emit('yard:raidLost', { siteId: site.id, roundId: 'yard_knock_knock' });
  const until = drill().raidDownUntil;
  assert.equal(until, state.simTime + 600, 'the Drill is the machine switched off');
  assert.equal(
    sites._previewCellSwap(site, rt.field, c, r, solid),
    null,
    'no gain is promised from a switched-off neighbour',
  );

  state.simTime = until; // exactly expiry: equality is back on
  const backOn = sites._previewCellSwap(site, rt.field, c, r, solid);
  assert.ok(backOn && backOn.gained.contacts > 0, 'at expiry the gain is promised again');
});

// --- Astra batch-5: two consumers the raid shutdown had not reached.   ---
// A generating machine's heat does not follow the served-power ratio, and the
// Shuttle Pad's replacement purchase ran whatever its shutdown state.

test('a generating Gas Tap makes no heat while switched off, live and projected, and heats again at expiry', (t) => {
  const h = yardLoss({ withDrill: false, withGasTap: true, powerCells: [[6, 5]] });
  t.after(() => h.sim.dispose());
  const { state, sites } = h;
  const site = h.siteNow();
  const tap = () => h.machine('sm_gas_tap');
  assert.ok(tap(), 'the yard has a Gas Tap');

  // Sealed gas ring: the tap generates at full rate and sheds nothing.
  const rt0 = sites._runtime(site);
  for (const column of rt0.field) {
    for (let r = 0; r < column.length; r++) {
      if (column[r]?.type === 'vein') column[r] = { type: 'rock' };
    }
  }
  for (let dc = -1; dc <= 1; dc++) {
    for (let dr = -1; dr <= 1; dr++) {
      if (!dc && !dr) continue;
      rt0.field[tap().col + dc][tap().row + dr] = { type: 'gas' };
    }
  }
  rt0.netDirty = true;
  rt0.geoDirty = true;

  const thermalOf = () => sites._runtime(site).thermal.machines.find((r) => r.id === tap().id);
  const projOf = (now) => solveRadiatorThermal(site, sites._runtime(site), 60, now)
    .machines.find((r) => r.id === tap().id);

  sites._tickSite(site, 1, state);
  const before = thermalOf();
  assert.ok(before.heat > 0, 'the sealed tap makes generation heat before the raid');
  assert.equal(before.shutdown, false);
  assert.ok(projOf(state.simTime).heat > 0, 'the radiator projection agrees before the raid');
  assert.ok(projOf(state.simTime).step.generated > 0, 'the projection generates heat energy before the raid');

  h.sim.bus.emit('yard:raidLost', { siteId: site.id, roundId: 'yard_knock_knock' });
  const until = tap().raidDownUntil;
  assert.equal(until, state.simTime + 600, 'the Gas Tap (ladder 6) is the machine switched off');

  tap().storedHeat = 10;
  sites._tickSite(site, 60, state);
  const down = thermalOf();
  assert.equal(down.shutdown, true, 'the live tick carries the shutdown into the kernel');
  assert.equal(down.heat, 0, 'a switched-off generating tap makes no heat');
  assert.equal(down.step.generated, 0, 'no generation heat lands while off');
  assert.equal(down.band, 'nominal', 'no thermal fault is stranded while off');
  assert.ok(down.step.storedAfter <= 10, 'stored heat never grows while off: nothing is generated');

  const downProj = projOf(state.simTime);
  assert.equal(downProj.shutdown, true, 'the read model carries the shutdown too');
  assert.equal(downProj.heat, 0, 'the projected tap makes no heat while off');
  assert.equal(downProj.step.generated, 0, 'the projection generates no heat energy while off');

  // Stored heat still sheds into solid contact while the machine is off.
  const rt1 = sites._runtime(site);
  rt1.field[tap().col + 1][tap().row] = { type: 'rock' };
  rt1.geoDirty = true;
  tap().storedHeat = 1000;
  sites._tickSite(site, 60, state);
  const shedding = thermalOf();
  assert.equal(shedding.heat, 0, 'still generating nothing while off');
  assert.ok(shedding.sink > 0, 'the breached cell gives the ring a sink');
  assert.ok(shedding.step.storedAfter < 1000, 'stored heat sheds while off instead of stranding');

  state.simTime = until; // exactly expiry: equality is back on
  assert.ok(projOf(until).heat > 0, 'the projection heats again at expiry');
  sites._tickSite(site, 1, state);
  assert.equal('raidDownUntil' in tap(), false, 'the shutdown runs out at expiry');
  const backOn = thermalOf();
  assert.equal(backOn.shutdown, false);
  assert.ok(backOn.heat > 0, 'the tap makes heat again once back on');
  assert.ok(backOn.step.generated > 0, 'generation heat resumes once back on');
});

test('a Shuttle Pad switched off by a lost raid buys no replacement hull until it is back on', (t) => {
  const h = yardLoss({ withDrill: false, withSmelter: false, withShuttleDock: true });
  t.after(() => h.sim.dispose());
  const { state, sites } = h;
  const site = h.siteNow();
  const dock = () => h.machine('sm_shuttle_dock');
  const shuttle = () => h.siteNow().shuttle;
  assert.ok(dock(), 'the yard has a Shuttle Pad');

  state.player.credits = 100000;
  const charges = [];
  h.sim.bus.on('economy:chargeCredits', (p) => {
    charges.push(p);
    state.player.credits -= Math.max(0, Number(p.amount) || 0);
  });

  // A full hold in the buffer: the dock launches through the real tick.
  site.exportBuffer[REFINED] = SITE_BALANCE.shuttleCapacity;
  sites._tickSite(site, 1, state);
  assert.ok(shuttle().flight, 'the dock launched a shuttle through the real tick');
  const flight = shuttle().flight;

  // The lost raid switches the Pad off (ladder 5, the only ladder machine here).
  h.sim.bus.emit('yard:raidLost', { siteId: site.id, roundId: 'yard_knock_knock' });
  const until = dock().raidDownUntil;
  assert.equal(until, state.simTime + 600, 'the Shuttle Pad is the machine switched off');

  // The shuttle is lost while the Pad is off: settlement runs, the purchase does not.
  flight.shotDown = true;
  sites._resolveShuttle(site, state);
  assert.equal(shuttle().flight, null, 'the lost flight is settled');
  assert.equal(shuttle().lost, 1, 'the loss is counted');
  assert.equal(shuttle().hullsReady, 0, 'no replacement hull while the Pad is off');
  assert.equal(shuttle().status, 'needs-replacement');
  assert.deepEqual(charges, [], 'no replacement charge lands while the Pad is off');
  assert.equal(state.player.credits, 100000, 'the wallet is untouched while the Pad is off');
  assert.ok(h.ledgerTexts().some((x) => x.startsWith('Shuttle shot down')), 'the loss still ledgers');
  const receipts = Object.values(h.siteNow().saleReceipts || {}).map((e) => e.receipt);
  assert.equal(receipts.length, 1, 'the lost load settles exactly once');
  assert.equal(receipts[0].credited, 0, 'the lost load banked nothing');

  // The periodic pass while still off still buys nothing.
  sites._tickSite(site, 1, state);
  sites._resolveShuttle(site, state);
  assert.equal(shuttle().hullsReady, 0, 'still no hull while the Pad is off');
  assert.deepEqual(charges, [], 'still no charge while the Pad is off');

  // At expiry (strict >) the next periodic pass buys the replacement.
  state.simTime = until;
  sites._resolveShuttle(site, state);
  assert.equal(shuttle().hullsReady, 1, 'the replacement is bought on the next pass after expiry');
  assert.equal(shuttle().status, 'docked');
  assert.equal(charges.length, 1, 'exactly one replacement charge');
  assert.equal(charges[0].amount, SITE_BALANCE.shuttleReplacementCostCr);
  assert.equal(charges[0].reason, 'site:shuttleReplacement');
  assert.equal(state.player.credits, 100000 - SITE_BALANCE.shuttleReplacementCostCr);
});
