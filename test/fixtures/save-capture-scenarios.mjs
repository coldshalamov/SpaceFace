// Shared by test/save-capture-bytes-identical.test.mjs and its generator: boots the production save
// owner on fixed seeds and reports the exact serialized bytes of every capture lane.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createSimulation } from '../../src/core/sim.js';
import { spawnBudget } from '../../src/systems/spawnBudget.js';
import { cargo, addCargo } from '../../src/systems/cargo.js';
import { economy } from '../../src/systems/economy.js';
import { factions } from '../../src/systems/factions.js';
import { heat } from '../../src/systems/heat.js';
import { encounterDirector } from '../../src/systems/encounterDirector.js';
import { salvage } from '../../src/systems/salvage.js';
import { missions } from '../../src/systems/missions.js';
import { world } from '../../src/systems/world.js';
import { save } from '../../src/save/saveSystem.js';

const SYSTEMS = [spawnBudget, cargo, economy, factions, heat, encounterDirector, salvage, missions, world, save];

export function boot(seed) {
  const sim = createSimulation({ seed, systems: SYSTEMS });
  const { state } = sim;
  state.mode = 'flight';
  sim.registry.get('world').enterSector('sector_helios_prime');
  const player = sim.spawn({ type: 'ship', team: 0, pos: { x: 120, z: -80 }, vel: { x: 10, z: 0 }, hull: 140, hullMax: 140, radius: 6 });
  state.playerId = player.id;
  if (state.player) {
    state.player.credits = 4200;
    addCargo(state, 'ferrite', 6);
    addCargo(state, 'water_ice', 3);
  }
  sim.runTicks(120);
  state.simTime = Math.max(state.simTime, 599.5);
  sim.runTicks(60);
  return sim;
}

const sha = (text) => createHash('sha256').update(text).digest('hex');
// The only wall-clock field in the data bag; everything else is a pure function of the seed.
const WALL = /"lastSavedAt":"[^"]*"/g;
const text = (value) => JSON.stringify(value).replace(WALL, '"lastSavedAt":""');

function describe(saver) {
  const sync = saver.serializeData();
  const syncText = text(sync);
  // The chunked/worker lane assembles the same envelope row by row.
  const planData = {};
  for (const [key, read] of saver._saveCapturePlan()) planData[key] = read();
  const planText = text(planData);
  // The time-sliced lane: every yielded label, in order.
  const it = saver._serializeDataSteps();
  const labels = [];
  let r;
  while (!(r = it.next()).done) labels.push(r.value);
  const stepText = text(r.value);
  return {
    keys: Object.keys(sync), length: syncText.length, sha256: sha(syncText),
    planSha256: sha(planText), stepsSha256: sha(stepText), yieldLabels: labels,
  };
}

export function captureScenarios() {
  const out = {};
  const a = boot(4747);
  out.seed4747 = describe(a.registry.get('save'));
  const b = boot(31);
  out.seed31 = describe(b.registry.get('save'));
  const data = JSON.parse(JSON.stringify(a.registry.get('save').serializeData()));
  const c = boot(999);
  assert.equal(c.registry.get('save').loadEnvelope({fmt:'spaceface-save',version:c.state.meta.version,data:data}, 'quick'), true);
  out.restoredFrom4747 = describe(c.registry.get('save'));
  for (const sim of [a, b, c]) sim.dispose();
  return out;
}
