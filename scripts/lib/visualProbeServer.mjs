import { mkdtemp, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const require = createRequire(import.meta.url);
const { createGameServer } = require('./gameServer.cjs');
const { createSaveFileHost } = require('./saveFileHost.cjs');

export async function acquireVisualProbeServer({ explicitUrl = '', root, sourceOverlay = null, seedDrawer } = {}) {
  if (explicitUrl) {
    if (seedDrawer) throw new Error('Only an isolated probe server can seed saves');
    return {
      baseUrl: explicitUrl,
      ownsServer: false,
      server: null,
      async close() {},
    };
  }
  if (!root) throw new TypeError('visual probe server root is required');

  // A throwaway save drawer, as the launchers mount one. Without it the title cannot list saves, and the
  // Adventure door asks which campaign instead of opening New Game.
  const drawer = await mkdtemp(join(tmpdir(), 'spaceface-probe-saves-'));
  // A save may still be landing as the drawer is removed; that is not the probe's failure.
  const dropDrawer = () => rm(drawer, { recursive: true, force: true }).catch(() => {});
  const server = createGameServer({
    root,
    async: true,
    extraRoutes: [createSaveFileHost(join(drawer, 'saves'), { temporary: true }).route],
    ...(sourceOverlay ? { sourceOverlay } : {}),
  });
  try {
    if (seedDrawer) await seedDrawer(drawer);
    await listenOnEphemeralLoopback(server);
  } catch (error) {
    if (server.listening) await closeServer(server).catch(() => {});
    await dropDrawer();
    throw error;
  }

  const address = server.address();
  if (!address || typeof address === 'string' || !Number.isInteger(address.port)) {
    await closeServer(server).catch(() => {});
    await dropDrawer();
    throw new Error('visual probe server did not report an assigned TCP port');
  }

  let closePromise = null;
  return {
    baseUrl: `http://127.0.0.1:${address.port}`,
    ownsServer: true,
    server,
    close() {
      if (!closePromise) closePromise = closeServer(server).finally(dropDrawer);
      return closePromise;
    },
  };
}

function listenOnEphemeralLoopback(server) {
  return new Promise((resolve, reject) => {
    const onError = (error) => {
      server.off('listening', onListening);
      reject(error);
    };
    const onListening = () => {
      server.off('error', onError);
      resolve();
    };
    server.once('error', onError);
    server.once('listening', onListening);
    server.listen(0, '127.0.0.1');
  });
}

function closeServer(server) {
  if (!server.listening) return Promise.resolve();
  // Chromium keep-alive sockets outlive the page that opened them; without destroying them
  // server.close waits for a drain that never comes and the probe hangs to the command timeout.
  if (typeof server.closeAllConnections === 'function') server.closeAllConnections();
  return new Promise((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve());
  });
}
