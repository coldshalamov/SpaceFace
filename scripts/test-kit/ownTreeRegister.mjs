import * as nodeModule from 'node:module';
import fs from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as hooks from './ownTreeHooks.mjs';

if (process.env.OWNTREE_DIR && process.env.OWNTREE_ROOT) {
  if (process.env.OWNTREE_PHYSICS) pinNativeReads(JSON.parse(process.env.OWNTREE_PHYSICS));
  if (nodeModule.registerHooks) {
    hooks.initialize();
    nodeModule.registerHooks(hooks);
  } else {
    // Node 22.12 predates synchronous hooks.
    nodeModule.register('./ownTreeHooks.mjs', import.meta.url);
  }
}

// The game reads its hull census with readFileSync. It loads WASM with getBuiltinModule('node:fs').promises and battle
// fixtures import readFileSync. Both bypass module hooks. Redirect only reads
// of the exact selected paths in this test process. Asset URLs, writes and
// verification still go through their original owners.
function pinNativeReads(pinned) {
  const key = path => process.platform === 'win32' ? path.toLowerCase() : path;
  const files = new Map(pinned.map(([source, file]) => [key(source), file]));
  const redirect = read => function (file, ...args) {
    const path = file instanceof URL && file.protocol === 'file:' ? fileURLToPath(file) : file;
    const selected = typeof path === 'string' && /\.(?:wasm|json)$/i.test(path) && files.get(key(resolve(path)));
    return read.call(this, selected || file, ...args);
  };
  fs.readFileSync = redirect(fs.readFileSync);
  fs.promises.readFile = redirect(fs.promises.readFile);
  nodeModule.syncBuiltinESMExports();
}
