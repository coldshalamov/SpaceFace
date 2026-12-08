// Boot cost of the encounter catalogue: imports the index the way the sim worker's graph does
// (encounters.js -> index.generated.js) and prints wall ms and retained heap MB.
// Run: node --expose-gc scripts/engine/encounter-boot-bench.mjs   (one process = one sample)
import { performance } from 'node:perf_hooks';
const gc = globalThis.gc || (() => {});
// Preload the shared dependency so the number is the catalogue, not its imports.
await import('../../src/systems/vignetteInterpreter.js');
await import('../../src/data/encounters/shape.js');
gc(); gc();
const heap0 = process.memoryUsage().heapUsed;
const t0 = performance.now();
const mod = await import('../../src/data/encounters/index.generated.js');
const ms = performance.now() - t0;
gc(); gc();
const heapMb = (process.memoryUsage().heapUsed - heap0) / 1048576;
console.log(JSON.stringify({ modules: mod.ENCOUNTER_MODULES.length, ms: +ms.toFixed(1), heapMb: +heapMb.toFixed(1) }));
