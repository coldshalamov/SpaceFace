import { registerHooks } from 'node:module';
import { serveSimTestWorker } from '../../src/testing/simTestHost.js';

registerHooks({
  load(url, context, next) {
    if (url.endsWith('/swarmPlants.js')) throw new Error('missing Swarm plant chunk');
    return next(url, context);
  },
});
await serveSimTestWorker();
