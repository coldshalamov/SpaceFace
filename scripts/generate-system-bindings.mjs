// Regenerate the checked-in static ESM bindings used by raw source and release builds.
// Each emitted graph sees just its own lane's factories.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { plantOrder } from './lib/plantOrder.mjs';
import { plantDoorOf } from '../src/runtime/plantRuntime.js';
import {
  SYSTEM_DECLARATIONS, SYSTEM_ALIASES, validateSystemBindings, validateSystemOrder, validateSystemModeDeclarations,
  validateSystemClockDeclarations,
} from '../src/sim/schedule.js';

const begin = '// <generated:system-bindings>';
const end = '// </generated:system-bindings>';
const header = '// Generated from src/sim/schedule.js by scripts/generate-system-bindings.mjs.';

// Read actual singleton metadata, including factory-created children. The rank
// stays the same in both groups, even for children that only register listeners.
const plants = await Promise.all(plantOrder.map(async ([file, name], rank) => {
  const path = '../systems/plants/' + file + '.js';
  const child = (await import('../src/systems/plants/' + file + '.js'))[name];
  if (typeof child?.init !== 'function') throw new Error('Invalid plant binding: ' + name);
  return { path, name, rank, child };
}));

function plantBindings(door) {
  const imports = [], entries = [];
  for (const { path, name, rank, child } of plants) {
    const scope = plantDoorOf(child);
    if (scope !== door && scope !== 'all' && !child.setupDoors?.includes(door)) continue;
    imports.push(`import { ${name} } from '${path}';`);
    entries.push(`  ${rank}: ${name},`);
  }
  return [
    '// Generated from scripts/lib/plantOrder.mjs and plant modes by scripts/generate-system-bindings.mjs.',
    ...imports, '', 'export default Object.freeze({', ...entries, '});', '',
  ].join('\n');
}

// One static graph per door, shared by the async worker and synchronous Node.
// Re-export under the schedule id so renamed factories need no runtime adapter.
function doorBindings(door) {
  const lines = [header];
  for (const { lane, id, door: scope, binding } of SYSTEM_DECLARATIONS) {
    if (lane !== 'worker' || scope !== door) continue;
    const name = binding.exportName;
    lines.push(`export { ${name === id ? id : name + ' as ' + id} } from '${binding.module}';`);
  }
  return lines.join('\n') + '\n';
}

function bindings(lane) {
  const imports = [], entries = [];
  if (lane === 'node') {
    const deferred = SYSTEM_DECLARATIONS.filter(d => d.lane === 'worker' && d.binding.kind === 'deferred');
    return [
      begin, header,
      "import * as flight from './flightSystems.js';",
      "import * as swarm from './swarmSystems.js';",
      ...deferred.map(({ binding }) => `import { ${binding.exportName} } from '${binding.module}';`), '',
      'export function getNodeSystemFactoryTable(options = {}) {',
      '  return createSystemFactoryTable({ ...options, ...flight, ...swarm,',
      ...deferred.map(({ id, binding }) => `    ${id}: ${binding.exportName},`),
      '  });', '}', end,
    ].join('\n');
  }
  const declarations = SYSTEM_DECLARATIONS.filter(d => d.lane === lane);
  const ids = declarations.map(d => d.id);
  const aliases = SYSTEM_ALIASES.filter(([, id]) => ids.includes(id));
  validateSystemBindings(ids, aliases, declarations);
  for (const { id, cap, binding, platformRank, door } of declarations) {
    const { module, exportName, kind, args } = binding;
    if (kind === 'deferred') {
      entries.push(`    ['${id}', options.${id}],`);
      continue;
    }
    if (!door) imports.push({ rank: platformRank ?? Infinity, line: `import { ${exportName} } from '${module}';` });
    let value = door ? 'options.' + id : exportName;
    if (kind === 'factory') value = `${value}(${args || ''})`;
    if (kind === 'clone') value = `Object.create(${value})`;
    if (cap.slot) value = `options.${id} || ${value}`;
    const entry = `['${id}', ${value}]`;
    entries.push(door ? `    ${door} && ${entry},` : `    ${entry},`);
  }
  return [
    begin, header,
    // Keep the render graph ahead of its HUD consumers, as in the player load waves.
    ...imports.sort((a, b) => a.rank - b.rank).map(entry => entry.line), '',
    `function createLookup(${lane === 'worker' ? 'options' : ''}) {`,
    ...(lane === 'worker' ? [
      "  const flight = !options.door || options.door === 'flight';",
      "  const swarm = !options.door || options.door === 'swarm';",
      '  const tacticalOptions = { config: { enemyMind: PRODUCTION_ENEMY_MIND_CONFIG } };',
      '  const campaignOptions = { shouldObserve: state => !isRunSealed(state) };',
    ] : []),
    `  return bindSystemEntries('${lane}', [`, ...entries,
    lane === 'worker' ? '  ].filter(Boolean), [' : '  ], [', ...aliases.map(([name, id]) => `    ['${name}', '${id}'],`),
    lane === 'worker' ? '  ], options);' : '  ]);', '}', end,
  ].join('\n');
}

export function generateSystemBindings({ check = false } = {}) {
  const errors = [...validateSystemOrder(), ...validateSystemModeDeclarations(), ...validateSystemClockDeclarations()];
  if (errors.length) throw new Error(errors.join('\n'));
  for (const door of ['flight', 'swarm']) {
    for (const [suffix, generate] of [['Plants', plantBindings], ['Systems', doorBindings]]) {
      const file = door + suffix + '.js';
      const path = new URL('../src/runtime/' + file, import.meta.url);
      const next = generate(door);
      if (existsSync(path) && readFileSync(path, 'utf8').replaceAll('\r\n', '\n') === next) continue;
      if (check) throw new Error(file + ' is stale. Run node scripts/generate-system-bindings.mjs');
      writeFileSync(path, next);
    }
  }
  for (const [lane, file] of [['worker', 'workerSystemFactoryTable.js'], ['node', 'nodeSystemFactoryTable.js'], ['presentation', 'presentationRegistry.js']]) {
    const path = new URL('../src/runtime/' + file, import.meta.url);
    const source = readFileSync(path, 'utf8');
    const start = source.indexOf(begin), stop = source.indexOf(end);
    if (start < 0 || stop < start) throw new Error('Missing binding markers in ' + file);
    const block = bindings(lane).replaceAll('\n', source.includes('\r\n') ? '\r\n' : '\n');
    const next = source.slice(0, start) + block + source.slice(stop + end.length);
    if (source === next) continue;
    if (check) throw new Error(file + ' is stale. Run node scripts/generate-system-bindings.mjs');
    writeFileSync(path, next);
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  generateSystemBindings({ check: process.argv.includes('--check') });
}
