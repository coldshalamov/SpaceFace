// Regenerate the checked-in static ESM bindings used by raw source and release builds.
// The generator imports data only. Each emitted graph sees just its own lane's factories.
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  SYSTEM_DECLARATIONS, SYSTEM_ALIASES, validateSystemBindings, validateSystemOrder, validateSystemModeDeclarations,
  validateSystemClockDeclarations,
} from '../src/sim/schedule.js';

const begin = '// <generated:system-bindings>';
const end = '// </generated:system-bindings>';

function bindings(lane) {
  const imports = [], entries = [];
  const declarations = SYSTEM_DECLARATIONS.filter(d => d.lane === lane);
  const ids = declarations.map(d => d.id);
  const aliases = SYSTEM_ALIASES.filter(([, id]) => ids.includes(id));
  validateSystemBindings(ids, aliases, declarations);
  for (const { id, cap, binding, platformRank } of declarations) {
    const { module, exportName, kind, args } = binding;
    imports.push({ rank: platformRank ?? Infinity, line: `import { ${exportName} } from '${module}';` });
    let value = exportName;
    if (kind === 'factory') value = `${exportName}(${args || ''})`;
    if (kind === 'clone') value = `Object.create(${exportName})`;
    if (cap.slot) value = `options.${id} || ${value}`;
    entries.push(`    ['${id}', ${value}],`);
  }
  return [
    begin, '// Generated from src/sim/schedule.js by scripts/generate-system-bindings.mjs.',
    // Keep the render graph ahead of its HUD consumers, as in the player load waves.
    ...imports.sort((a, b) => a.rank - b.rank).map(entry => entry.line), '',
    `function createLookup(${lane === 'worker' ? 'options' : ''}) {`,
    ...(lane === 'worker' ? [
      '  const tacticalOptions = { config: { enemyMind: PRODUCTION_ENEMY_MIND_CONFIG } };',
      '  const campaignOptions = { shouldObserve: state => !isRunSealed(state) };',
    ] : []),
    `  return bindSystemEntries('${lane}', [`, ...entries,
    '  ], [', ...aliases.map(([name, id]) => `    ['${name}', '${id}'],`),
    lane === 'worker' ? '  ], options);' : '  ]);', '}', end,
  ].join('\n');
}

export function generateSystemBindings({ check = false } = {}) {
  const errors = [...validateSystemOrder(), ...validateSystemModeDeclarations(), ...validateSystemClockDeclarations()];
  if (errors.length) throw new Error(errors.join('\n'));
  for (const [lane, file] of [['worker', 'nodeSystemFactoryTable.js'], ['presentation', 'presentationRegistry.js']]) {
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
