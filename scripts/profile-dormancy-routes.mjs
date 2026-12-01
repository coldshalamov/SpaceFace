#!/usr/bin/env node
// Deterministic headless counter routes. These are fixtures, not graphics or
// public-input travel acceptance. The multi-sector path is the existing galaxy
// route's exact pure graph walk; this adapter calls the world owner's entry API.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from '@babel/parser';
import { installSystemWorkInstrumentation } from './lib/systemWorkInstrumentation.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const args = Object.fromEntries(process.argv.slice(2).map(arg => {
  const match = arg.match(/^--([^=]+)(?:=(.*))?$/);
  return match ? [match[1], match[2] ?? true] : [arg, true];
}));
const mode = args.mode || 'multi';
assert.ok(['multi', 'empty'].includes(mode));
const steps = Math.max(1, Number(args.steps || 720));
const output = resolve(ROOT, args.out || `.devshots/pro-sim-dormancy/${mode}-route-work.json`);
process.env.SPACEFACE_PLAYER_STORE_DIR = '';
const counter = installSystemWorkInstrumentation({ outputPath: output, sourceRef: args['source-ref'] || null });
const { createSimHost } = await import('./lib/simWorkerHost.mjs');
const { createSimCommandRing, pushLaneCommand } = await import('./lib/simCommandChannel.mjs');
const { SECTORS } = await import('../src/data/sectors.js');
const { makeShipEntitySpec, fittingsFromDefaultModules } = await import('../src/systems/ships.js');
const { NEW_GAME } = await import('../src/data/newGameDefaults.js');

function existingGalaxyTour() {
  const sourcePath = 'scripts/check-m2b-galaxy-live.mjs';
  const source = readFileSync(resolve(ROOT, sourcePath), 'utf8');
  const names = new Set(['analyzeSectorGraph', 'buildDirectedEdgeCoveringTour']);
  // The existing file starts the graphical route on import. Extract only its
  // two pure exported function declarations, without changing that entrypoint.
  const nodes = parse(source, { sourceType: 'module' }).program.body
    .filter(node => node.type === 'ExportNamedDeclaration' && names.has(node.declaration?.id?.name));
  assert.equal(nodes.length, 2);
  const declarations = nodes.map(node => source.slice(node.declaration.start, node.declaration.end)).join('\n');
  const makeTour = new Function(`${declarations}\nreturn buildDirectedEdgeCoveringTour;`)();
  return { sourcePath, sourceSha256: createHash('sha256').update(source).digest('hex'),
    ...makeTour(SECTORS, 'sector_helios_prime') };
}

const tour = mode === 'multi' ? existingGalaxyTour() : null;
const lane = createSimHost();
const ready = await lane.init({ profile: 'production', seed: 4242,
  scenarioContract: JSON.parse(readFileSync(resolve(ROOT, 'src/data/scenarios/47a.scenario.json'), 'utf8')) });
const ring = createSimCommandRing();
let sequence = 0;
let ackEnd = ready?.initRebuild?.end || 0;
async function send(count, ...commands) {
  for (const command of commands) pushLaneCommand(ring, command);
  const reply = await lane.tick({ tick: ++sequence, steps: count, ackEnd, commands: ring.drain() });
  ackEnd = reply?.journal?.end ?? reply?.rebuild?.end ?? ackEnd;
  return reply;
}

try {
  if (mode === 'multi') {
    const boot = await send(0, { kind: 'mode', mode: 'loading' },
      { kind: 'rpc', id: 'work-route-boot', op: 'newGameBoot', args: { opts: { seed: 4242 } } });
    assert.equal(boot.rpcAcks.find(row => row.id === 'work-route-boot')?.result?.ok, true);
  } else {
    // An explicitly unpopulated registry fixture, retaining one real player and
    // the full production system set. No populated game is cleared or modified.
    const state = lane.host.state;
    const sectorId = 'sector_work_counter_empty';
    state.world.currentSectorId = sectorId;
    state.world.sectors[sectorId] = { id: sectorId, name: 'Empty counter fixture',
      tier: 0, security: 1, factionId: 'faction_free', worldRadius: 5000,
      trafficPerMin: 0, enemyDensity: 0, neighbors: [],
      stations: [], fields: [], hazards: [], pois: [], gates: [] };
    const spec = makeShipEntitySpec(NEW_GAME.shipId, { isPlayer: true, player: state.player,
      fittings: fittingsFromDefaultModules(NEW_GAME.shipId, NEW_GAME.fittedModules), pos: { x: 0, z: 0 } });
    state.playerId = lane.host.sim.helpers.spawnEntity(spec).id;
  }
  await send(1, { kind: 'mode', mode: 'flight' });
  for (let i = 0; i < 40; i++) { await new Promise(resolve => setImmediate(resolve)); await send(1); }
  const state = lane.host.state;
  const world = lane.host.registry.get('world');
  const entryReceipts = [];
  counter.reset();
  const sectors = tour ? tour.path : [state.world.currentSectorId];
  const ticksPerStop = Math.max(1, Math.floor(steps / sectors.length));
  for (let stop = 0; stop < sectors.length; stop++) {
    const sectorId = sectors[stop];
    if (tour && state.world.currentSectorId !== sectorId) {
      world.enterSector(sectorId, { fromJump: true });
      assert.equal(state.world.currentSectorId, sectorId);
    }
    const count = stop === sectors.length - 1 ? Math.max(1, steps - ticksPerStop * stop) : ticksPerStop;
    entryReceipts.push({ stop, sectorId, tick: state.tick, entities: state.entityList.length, steps: count });
    for (let tick = 0; tick < count; tick++) await send(1);
    if (tour) process.stderr.write(`sector ${stop + 1}/${sectors.length}: ${sectorId}\n`);
  }
  const snapshot = counter.snapshot();
  const result = { ...snapshot, coverage: counter.coverage(), route: {
    mode, seed: 4242, evidenceClass: 'headless-sector-entry-fixture',
    adapterSha256: createHash('sha256').update(readFileSync(fileURLToPath(import.meta.url))).digest('hex'),
    initialEntities: entryReceipts[0]?.entities, finalEntities: state.entityList.length,
    finalCensus: state.entityList.reduce((counts, entity) => {
      const kind = entity.type || 'unknown'; counts[kind] = (counts[kind] || 0) + 1; return counts;
    }, {}),
    sourcePath: tour?.sourcePath || null, sourceSha256: tour?.sourceSha256 || null,
    path: sectors, coveredEdges: tour?.coveredEdges || [], entryReceipts,
  } };
  mkdirSync(dirname(output), { recursive: true });
  writeFileSync(output, JSON.stringify(result, null, 2) + '\n');
  counter.writeOutput = () => {};
  console.log(JSON.stringify({ mode, ticks: result.ticksMeasured, totalRecords: result.totalRecords,
    sectors: new Set(sectors).size, initialEntities: result.route.initialEntities, finalEntities: result.route.finalEntities }));
} finally {
  lane.host.registry.get('save')._suppressUnloadExitSave = true;
  lane.shutdown();
  counter.dispose();
}
process.exit(0);
