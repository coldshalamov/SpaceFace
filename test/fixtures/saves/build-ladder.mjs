// Recipe for the fixture-ladder saves whose schema version had no committed save in this
// folder (v2-v10, v13, v28, v30). Run: node test/fixtures/saves/build-ladder.mjs --write
// Without --write this does nothing, and with it any target that already exists is SKIPPED —
// delete a file first to rebuild it on purpose. The tests only ever READ the fixtures.
//
// Each ladder-vNN file is the nearest older committed save in this folder migrated forward
// through the real migration ladder up to NN and re-sealed (the build-continue.mjs recipe):
// v2-v10 walk forward from frozen-v01, v13 from frozen-v12, v28 from continue-v27-free and
// v30 from adventure-rig-v29. They are not fresh captures; they exist so the ladder test
// (test/save-fixture-ladder.test.mjs) covers every released schema version 1..CURRENT.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

if (!process.argv.includes('--write')) {
  console.log('build-ladder: nothing to do without --write (existing fixtures are never overwritten).');
  process.exit(0);
}

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..', '..', '..');
const load = (rel) => import(pathToFileURL(path.join(root, rel)).href);
const { fnv1a } = await load('src/save/checksum.js');
const { MIGRATIONS } = await load('src/save/migrations.js');

const JOBS = [
  { source: 'frozen-v01.json', targets: [2, 3, 4, 5, 6, 7, 8, 9, 10] },
  { source: 'frozen-v12.json', targets: [13] },
  { source: 'continue-v27-free.json', targets: [28] },
  { source: 'adventure-rig-v29.json', targets: [30] },
];

for (const { source, targets } of JOBS) {
  const sourceEnv = JSON.parse(fs.readFileSync(path.join(here, source), 'utf8'));
  const data = JSON.parse(JSON.stringify(sourceEnv.data));
  let version = sourceEnv.version;
  for (const target of targets) {
    while (version < target) {
      const step = MIGRATIONS.find((m) => m.from === version);
      if (!step) throw new Error(`migration chain gap at v${version} while building ladder-v${target}`);
      step.fn(data);
      version = step.to;
    }
    const name = `ladder-v${String(target).padStart(2, '0')}.json`;
    const targetPath = path.join(here, name);
    if (fs.existsSync(targetPath)) { console.log('exists, kept:', name); continue; }
    const envelope = {
      ...sourceEnv,
      version: target,
      checksum: fnv1a(JSON.stringify(data)),
      data: JSON.parse(JSON.stringify(data)),
    };
    fs.writeFileSync(targetPath, `${JSON.stringify(envelope, null, 1)}\n`);
    console.log(`wrote ${name} (from ${source} v${sourceEnv.version})`);
  }
}
