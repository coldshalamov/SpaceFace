#!/usr/bin/env node
// Measure the production chunks evaluated before the title in worker mode.
// The boot entry dynamically imports src/main.js, which dynamically imports
// presentationRegistry before the title; only static output-chunk edges are
// counted because every module in a reached chunk is evaluated with that chunk.
import { readFile } from 'node:fs/promises';

const [metafilePath] = process.argv.slice(2);
if (!metafilePath) throw new Error('usage: node scripts/check-pre-title-modules.mjs <esbuild-metafile.json> [--json]');
const metafile = JSON.parse(await readFile(metafilePath, 'utf8'));
const outputs = metafile.outputs || {};
const entryFor = (entryPoint) => Object.entries(outputs).find(([, out]) => out.entryPoint === entryPoint)?.[0];
const roots = ['src/ui/bootEntry.js', 'src/main.js', 'src/runtime/presentationRegistry.js'].map(entryFor).filter(Boolean);
if (roots.length !== 3) throw new Error('metafile is missing the boot, main, or presentation registry entry');

const chunks = new Set();
const pending = [...roots];
while (pending.length) {
  const file = pending.pop();
  if (!file || chunks.has(file) || !outputs[file]) continue;
  chunks.add(file);
  for (const edge of outputs[file].imports || []) {
    if (edge.kind === 'import-statement') pending.push(edge.path);
  }
}

const inputs = new Set();
let bytes = 0;
for (const file of chunks) {
  bytes += outputs[file].bytes || 0;
  for (const input of Object.keys(outputs[file].inputs || {})) inputs.add(input);
}
const simInputs = [...inputs].filter((input) => /^src\/(systems|sim|ai|combat)\//.test(input)).sort();
const result = {
  evaluatedBytesBeforeTitle: bytes,
  evaluatedChunksBeforeTitle: chunks.size,
  inputModules: inputs.size,
  simPathInputModules: simInputs.length,
  simInputs,
};
if (process.argv.includes('--json')) console.log(JSON.stringify(result, null, 2));
else {
  console.log(`pre-title evaluated JS: ${(bytes / 1e6).toFixed(3)} MB in ${chunks.size} chunks`);
  console.log(`pre-title input modules: ${inputs.size}; sim/ai/combat/systems inputs: ${simInputs.length}`);
}
