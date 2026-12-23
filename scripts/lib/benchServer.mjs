// In-process static server for the UI bench. Serves the repo the same way `server.js` does
// and mounts a disposable player save drawer for controls that exercise real save writes.
// It does not boot the game.

import { createRequire } from 'node:module';
import { createServer as createNetServer } from 'node:net';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const { createGameServer } = require('./gameServer.cjs');

const { createSaveFileHost } = require('./saveFileHost.cjs');

const ROOT = fileURLToPath(new URL('../../', import.meta.url));

function findFreePort() {
  return new Promise((resolve, reject) => {
    const socket = createNetServer();
    socket.once('error', reject);
    socket.listen(0, '127.0.0.1', () => {
      const address = socket.address();
      const port = typeof address === 'object' && address ? address.port : 0;
      socket.close(() => resolve(port));
    });
  });
}

/** `workerBundle` serves the simulation worker as the one file players get, for runs that do boot the game. */
export async function startBenchServer({ sourceOverlay = null, workerBundle = false } = {}) {
  const playerStoreDir = await mkdtemp(join(tmpdir(), 'spaceface-ui-bench-'));
  let server = null;
  try {
    const port = await findFreePort();
    let devSimWorkerBundleProvider = null;
    if (workerBundle) {
      const { createDevSimWorkerBundleProvider } = await import('./devSimWorkerBundle.mjs');
      devSimWorkerBundleProvider = createDevSimWorkerBundleProvider({ root: ROOT });
      await devSimWorkerBundleProvider.prewarm();
    }
    server = createGameServer({
      root: ROOT,
      async: true,
      devDiagnostics: false,
      extraRoutes: [createSaveFileHost(join(playerStoreDir, 'saves'), { temporary: true }).route],
      ...(sourceOverlay ? { sourceOverlay } : {}),
      ...(devSimWorkerBundleProvider ? { devSimWorkerBundleProvider } : {}),
    });
    await new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(port, '127.0.0.1', resolve);
    });
    const baseUrl = `http://127.0.0.1:${port}/`;
    let closePromise = null;
    return {
      baseUrl,
      close() {
        if (!closePromise) {
          closePromise = (async () => {
            try {
              await new Promise((resolve, reject) => {
                server.close((error) => error ? reject(error) : resolve());
                // The probe owns this server. A broken browser can leave an
                // active asset request behind even after its close rejected.
                server.closeAllConnections();
              });
            } finally {
              await rm(playerStoreDir, { recursive: true, force: true });
            }
          })();
        }
        return closePromise;
      },
    };
  } catch (error) {
    try { server?.close(); } catch { /* Startup failed before the listener was usable. */ }
    await rm(playerStoreDir, { recursive: true, force: true });
    throw error;
  }
}
