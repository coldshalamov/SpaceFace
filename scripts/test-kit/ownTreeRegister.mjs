import * as nodeModule from 'node:module';
import * as hooks from './ownTreeHooks.mjs';

if (process.env.OWNTREE_DIR && process.env.OWNTREE_ROOT) {
  if (nodeModule.registerHooks) {
    hooks.initialize();
    nodeModule.registerHooks(hooks);
  } else {
    // Node 22.12 predates synchronous hooks.
    nodeModule.register('./ownTreeHooks.mjs', import.meta.url);
  }
}
