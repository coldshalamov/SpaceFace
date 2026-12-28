import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { createSaveFileHost } from '../scripts/lib/saveFileHost.cjs';
import { installCspSafePlaywrightPolling, installFrameKeepalive } from '../scripts/lib/playwrightCspPolling.mjs';
import { pressNewGame } from '../scripts/lib/titleRoute.mjs';

const require = createRequire(import.meta.url);
const { createGameServer } = require('../scripts/lib/gameServer.cjs');
const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));

test('headless real release-GLB traversal plateaus through sector rotations and preview leases on the flight renderer', {
  // Thirty live sector cycles each decode a real release GLB; on a software rasterizer a
  // first-touch decode runs ~20 s, so the honest floor is several minutes, not two.
  timeout: 600_000,
}, async (t) => {
  const store = mkdtempSync(join(tmpdir(), 'sf-asset-residency-'));
  t.after(() => rmSync(store, { recursive: true, force: true }));
  const server = createGameServer({ root: ROOT, async: true, devDiagnostics: false,
    extraRoutes: [createSaveFileHost(store).route] });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const address = server.address();
  const executablePath = [
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
  ].find(existsSync);
  let browser = null;
  try {
    browser = await chromium.launch({
      headless: true,
      ...(executablePath ? { executablePath } : {}),
      args: ['--no-sandbox', '--disable-extensions'],
    });
    const page = await browser.newPage({ viewport: { width: 800, height: 600 } });
    installCspSafePlaywrightPolling(page);
    await installFrameKeepalive(page);
    await page.addInitScript(() => sessionStorage.setItem('sf.cinematicSeen', '1'));
    const pageMessages = [];
    page.on('console', message => {
      if (pageMessages.length === 20) pageMessages.shift();
      pageMessages.push(message.type() + ': ' + message.text().slice(0, 800));
    });
    await page.goto(`http://127.0.0.1:${address.port}/?debug=flight`, { waitUntil: 'domcontentloaded' });
    // The title can warm a renderer indefinitely without admitting a world. Start a real
    // Adventure before sampling the renderer, sectors and leases that belong to that run.
    await pressNewGame(page);
    await page.locator('.sf-ng-launch').click({ timeout: 60_000 });
    await page.waitForFunction(() => {
      const state = window.SF?.state;
      return state?.mode === 'flight' && state.entities?.get(state.playerId)?.alive
        && state.render?.renderer && !!state.render.authoredPartLibraryReady
        && Object.keys(state.world?.sectors ?? {}).length >= 2;
    }, null, { timeout: 120_000 });
    await page.evaluate(() => window.SF.state.render.authoredPartLibraryReady);

    const proof = await page.evaluate(async () => {
      const loader = await import('/src/render/assetLoader.js');
      const { afterPresentStats } = await import('/src/core/pacedSlice.js');
      const { getLoadSession } = await import('/src/core/loadSession.js');
      const residencyModule = await import('/src/render/residencyManager.js');
      const renderer = window.SF.state.render.renderer;
      const residency = residencyModule.getAssetResidency(renderer);
      const presentationRoles = new Set([
        'bootstrap',
        'player',
        'player-shell',
        'opening-shell',
        'gameplay-shell',
        'shell',
        'current-sector',
        'runway',
        'glass',
        'whole-ship-lod-family',
        'save-restore-hold',
        'current-interaction',
        'interaction',
        'active-interaction',
        'live-boundary',
        'render-package-instance',
        'flight-render-package-instance',
        'sector-prewarm',
        'sector-prepared-boundary',
        'sector-prepared-live-boundary',
        'preview',
        'warm-previous-sector',
        'in-flight',
        'inflight',
      ]);
      const residencyBudgets = (snapshot) => {
        let cacheOnlyBytes = 0;
        let cacheOnlyResources = 0;
        let cacheOnlyAssets = 0;
        let unexplainedBytes = 0;
        let unexplainedResources = 0;
        let unexplainedAssets = 0;
        const cacheOnlyTop = [];
        const unexplainedTop = [];
        const presentationTop = [];
        const presentationRoleBytes = {};
        let previewBytes = 0;
        for (const asset of snapshot.assets || []) {
          const roles = new Set(asset.roles || []);
          const detail = {
            key: String(asset.key || '').slice(-48),
            bytes: Number(asset.bytes) || 0,
            roles: [...roles],
          };
          const cacheOnly = roles.size === 1 && roles.has('render-package-cache');
          if (cacheOnly) {
            cacheOnlyBytes += Number(asset.bytes) || 0;
            cacheOnlyResources += Number(asset.resourceCount) || 0;
            cacheOnlyAssets++;
            cacheOnlyTop.push(detail);
            continue;
          }
          const hasPresentationOwner = [...roles].some((role) => presentationRoles.has(role));
          if (!hasPresentationOwner) {
            unexplainedBytes += Number(asset.bytes) || 0;
            unexplainedResources += Number(asset.resourceCount) || 0;
            unexplainedAssets++;
            unexplainedTop.push(detail);
            continue;
          }
          presentationTop.push(detail);
          if (roles.has('preview')) previewBytes += detail.bytes;
          for (const role of roles) {
            if (presentationRoles.has(role)) {
              presentationRoleBytes[role] = (presentationRoleBytes[role] || 0) + detail.bytes;
            }
          }
        }
        cacheOnlyTop.sort((a, b) => b.bytes - a.bytes);
        unexplainedTop.sort((a, b) => b.bytes - a.bytes);
        presentationTop.sort((a, b) => b.bytes - a.bytes);
        return {
          cacheOnlyBytes,
          cacheOnlyResources,
          cacheOnlyAssets,
          cacheOnlyTop: cacheOnlyTop.slice(0, 6),
          unexplainedBytes,
          unexplainedResources,
          unexplainedAssets,
          unexplainedTop: unexplainedTop.slice(0, 6),
          presentationTop: presentationTop.slice(0, 8),
          presentationRoleBytes,
          previewBytes,
          activePresentationBytes: Math.max(
            0,
            (Number(snapshot.residentBytes) || 0) - cacheOnlyBytes - unexplainedBytes,
          ),
        };
      };
      const settleResidency = async (label, timeoutMs) => {
        const renderState = window.SF.state.render;
        const readiness = getLoadSession(renderState).promises.pipelinePrecompile;
        if (readiness && typeof readiness.then === 'function') await readiness.catch(() => {});
        // On software WebGL one frame can take several seconds. Give the
        // oldest request a stall deadline, not one deadline shared by every
        // fetch, decode and compile. A stream of new jobs still has a hard end.
        const started = performance.now();
        let lastProgress = started, previous;
        while (residency.pendingRequestCount) {
          const now = performance.now(), oldest = residency.oldestPendingRequest();
          if (oldest.key !== previous?.key || oldest.stage !== previous?.stage) lastProgress = now;
          previous = oldest;
          if (now - lastProgress >= timeoutMs || now - started >= 60_000) {
            throw new Error('residency did not quiesce: ' + JSON.stringify({
              label, pending: residency.pendingRequestCount, oldest, stalledMs: now - lastProgress,
              queue: afterPresentStats(),
            }));
          }
          await new Promise((resolve) => setTimeout(resolve, 20));
        }
      };
      // Flight mode can precede the first submitted player picture. Require
      // that picture before leaving the system that still owns its warm leases.
      const render = window.SF.state.render;
      const firstPictureDeadline = performance.now() + 60_000;
      while (!Number.isFinite(getLoadSession(render).paint.firstPlayableFrameAt)) {
        if (performance.now() >= firstPictureDeadline) throw new Error('no first playable picture');
        await new Promise(resolve => setTimeout(resolve, 20));
      }
      const files = [
        { url: 'assets/ships/release/parts/hulls/hull_frigate.glb', slot: 'hull' },
        { url: 'assets/ships/release/parts/places/place_debris_chunk.glb', slot: 'place' },
        { url: 'assets/ships/release/parts/hulls/hull_gunship.glb', slot: 'hull' },
        { url: 'assets/ships/release/parts/places/place_conveyor_barge.glb', slot: 'place' },
        { url: 'assets/ships/release/parts/hulls/hull_multirole.glb', slot: 'hull' },
        { url: 'assets/ships/release/parts/places/place_dead_hulk.glb', slot: 'place' },
        { url: 'assets/ships/release/parts/hulls/hull_capital.glb', slot: 'hull' },
        { url: 'assets/ships/release/parts/places/place_asteroid_seamed.glb', slot: 'place' },
      ];
      const liveSectors = Object.values(window.SF.state.world && window.SF.state.world.sectors || {})
        .filter((sector) => sector && sector.id);
      if (liveSectors.length < 2) throw new Error('live traversal requires at least two authored sectors');
      const samples = [];
      let previousLease = null;
      const bootSectorId = window.SF.state.world.currentSectorId;
      await settleResidency('baseline', 15_000);
      const baseline = residency.canonicalDiagnostics();
      if (baseline.currentSectorId !== bootSectorId) throw new Error('opening did not seat the live sector');
      // The game rejects synthetic sector:enter events for a sector the pilot never
      // entered. Drive the renderer's actual exit/rotation API and verify every change.
      function rotate(next) {
        const current = residency.canonicalDiagnostics().currentSectorId;
        residencyModule.applySectorExitResidency(residency, current);
        previousLease?.release('real-runtime-sector-departed');
        previousLease = null;
        residency.rotateSector(next);
        if (residency.canonicalDiagnostics().currentSectorId !== next) {
          throw new Error('sector rotation failed: ' + current + ' -> ' + next);
        }
      }
      const start = liveSectors.findIndex(sector => sector.id === bootSectorId);
      if (start < 0) throw new Error('boot sector missing from world');
      for (let index = 0; index < 30; index++) {
        const sectorId = liveSectors[(start + index + 1) % liveSectors.length].id;
        rotate(sectorId);
        // Flight can request another hull at any time. Between the two global
        // drains, await the lease itself and sample it while it is still live.
        const lease = loader.createAuthoredAssetLease(renderer, {
          role: 'preview',
          sectorId,
          ownerId: `sector-preview-${sectorId}-${index}`,
        });
        const file = files[index % files.length];
        const before = afterPresentStats();
        const record = await lease.load(file.url, { slot: file.slot, optional: false });
        if (!record || !record.primitives || record.primitives.length === 0) {
          const after = afterPresentStats();
          const failure = await loader.getAuthoredAssetDiagnostic(renderer, file.url, file.slot);
          throw new Error('release GLB failed to decode: ' + JSON.stringify({
            index, file, before, after, active: lease.isActive(),
            error: failure?.message, code: failure?.code,
          }));
        }
        const snapshot = residency.canonicalDiagnostics();
        if (!lease.isActive() || !snapshot.assets.some(asset => asset.roles.includes('preview'))) {
          throw new Error('missing live preview for ' + file.url);
        }
        const budget = residencyBudgets(snapshot);
        if (budget.unexplainedBytes > 64 * 1024 * 1024) {
          const owner = window.SF.registry.get('render');
          budget.retained = {
            roots: owner._rosterPrewarmRoots?.map(root => root.userData?.rosterPrewarm),
            disposing: (owner._warmDisposeQueue?.length ?? 0) - (owner._warmDisposeHead ?? 0),
            menuSwarm: !!owner._menuSwarmSceneWarm,
          };
        }
        samples.push({
          sectorId,
          residentBytes: snapshot.residentBytes,
          residentResources: snapshot.residentResources,
          residentAssets: snapshot.residentAssets,
          entityCount: window.SF.state.entities && window.SF.state.entities.size || 0,
          previewAssets: snapshot.assets.filter((asset) => asset.roles.includes('preview')).length,
          ...budget,
          assetSlot: file.slot,
        });
        previousLease = lease;
      }

      await settleResidency('last preview', 15_000);
      const evictionStartedAt = performance.now();
      // Retire the last preview, then rotate past the previous-sector hold.
      rotate(liveSectors[(start + 31) % liveSectors.length].id);
      rotate(bootSectorId);
      let final = residency.canonicalDiagnostics();
      while (performance.now() - evictionStartedAt <= 2000) {
        const previewAssets = final.assets.filter((asset) => asset.roles.includes('preview'));
        if (previewAssets.length === 0 && final.pendingRequests === 0) break;
        await new Promise((resolve) => setTimeout(resolve, 20));
        final = residency.canonicalDiagnostics();
      }
      return {
        baseline,
        baselineBudget: residencyBudgets(baseline),
        samples,
        final,
        finalBudget: residencyBudgets(final),
        evictionMs: performance.now() - evictionStartedAt,
      };
    }).catch((error) => {
      throw new Error(`${error.message}\npage console:\n${pageMessages.join('\n')}`);
    });

    const warmed = proof.samples.slice(3);
    assert.equal(proof.samples.length, 30, 'real traversal completes thirty live sector cycles');
    assert.ok(warmed.some((sample) => sample.assetSlot === 'hull')
      && warmed.some((sample) => sample.assetSlot === 'place'),
    'real traversal rotates both authored ship and place graphs');
    const cacheOnlyBytes = warmed.map((sample) => sample.cacheOnlyBytes);
    const unexplainedBytes = warmed.map((sample) => sample.unexplainedBytes);
    const worstCacheOnly = warmed.reduce((worst, sample) => (
      !worst || sample.cacheOnlyBytes > worst.cacheOnlyBytes ? sample : worst
    ), null);
    const worstUnexplained = warmed.reduce((worst, sample) => (
      !worst || sample.unexplainedBytes > worst.unexplainedBytes ? sample : worst
    ), null);
    assert.ok(Math.max(...cacheOnlyBytes) <= 64 * 1024 * 1024,
      `cache-only render-package residency stays inside the 64MiB residual budget`
      + ` (worst ${(worstCacheOnly.cacheOnlyBytes / 1048576).toFixed(1)}MiB at ${worstCacheOnly.sectorId}: `
      + `${JSON.stringify(worstCacheOnly.cacheOnlyTop)})`);
    assert.ok(Math.max(...unexplainedBytes) <= 64 * 1024 * 1024,
      `unexplained resident bytes stay inside the 64MiB residual budget`
      + ` (worst ${(worstUnexplained.unexplainedBytes / 1048576).toFixed(1)}MiB at ${worstUnexplained.sectorId}: `
      + `${JSON.stringify([worstUnexplained.retained, ...worstUnexplained.unexplainedTop])})`);
    assert.ok(warmed.every((sample) => sample.previewAssets <= 2),
      'only the current and one warm preview generation remain resident');
    assert.equal(proof.final.assets.some((asset) => asset.roles.includes('preview')), false);
    assert.equal(proof.final.pendingRequests, 0, 'final traversal has no pending decode requests');
    // Served and warm decode leases now earn deliberate idle-sweep immunity — a body drawn
    // once stays warm for the return visit under the byte cap. The drain's live contract is
    // the designed bound, not zero residue: no UNCLAIMED package may remain, so the residue
    // must sit inside the soft-held working-set budget the sweep itself enforces.
    assert.ok(
      proof.final.packageCacheOnlyBytes <= proof.final.packageCacheOnlyMaxBytes,
      `final cache-only residue stays inside the ${proof.final.packageCacheOnlyMaxBytes / 1048576}MiB`
      + ` soft-held budget (${proof.finalBudget.cacheOnlyAssets} pkgs,`
      + ` ${(proof.finalBudget.cacheOnlyBytes / 1048576).toFixed(1)}MiB)`,
    );
    assert.ok(proof.finalBudget.cacheOnlyBytes <= 64 * 1024 * 1024,
      'final cache-only render-package bytes stay inside the 64MiB residual budget');
    assert.ok(proof.finalBudget.unexplainedBytes <= 64 * 1024 * 1024,
      'final unexplained resident bytes stay inside the 64MiB residual budget');
    assert.ok(proof.evictionMs <= 2000, `preview eviction recovery took ${proof.evictionMs}ms`);
    // A real traversal churns live content: traffic spawns and despawns while the cycles run
    // (the entity series in the samples) and authored boundary upgrades mount lazily after
    // boot, so the boot snapshot understates the live set and is not a same-shape baseline.
    // The honest drain contract is the traversal's own envelope: caches swept, the warm hold
    // released, and preview leases gone, the live-owned mass left over must not exceed what
    // the settled cycles themselves held — residue past a drained drain would inflate it.
    const liveOwnedSeries = warmed.map((sample) => (
      sample.residentBytes - sample.cacheOnlyBytes - sample.unexplainedBytes - (sample.previewBytes || 0)
    ));
    const liveEnvelope = Math.max(...liveOwnedSeries);
    // Same measure on both sides: the final count includes the deliberately soft-held
    // cache-only residue, so subtract it before comparing to the live-owned envelope.
    const finalLiveOwnedBytes = proof.final.residentBytes
      - proof.finalBudget.cacheOnlyBytes - proof.finalBudget.unexplainedBytes;
    assert.ok(finalLiveOwnedBytes <= liveEnvelope + 8 * 1024 * 1024,
      `drained traversal leaves only the live working set`
      + ` (envelope ${(liveEnvelope / 1048576).toFixed(1)}MiB,`
      + ` final ${(proof.final.residentBytes / 1048576).toFixed(1)}MiB,`
      + ` baseline ${(proof.baseline.residentBytes / 1048576).toFixed(1)}MiB,`
      + ` finalBudget ${JSON.stringify({
        cacheOnly: proof.finalBudget.cacheOnlyBytes,
        unexplained: proof.finalBudget.unexplainedBytes,
        presentation: proof.finalBudget.activePresentationBytes,
      })},`
      + ` unexplainedTop ${JSON.stringify(proof.finalBudget.unexplainedTop)},`
      + ` cacheOnlyTop ${JSON.stringify(proof.finalBudget.cacheOnlyTop)},`
      + ` presentationRoles ${JSON.stringify(proof.finalBudget.presentationRoleBytes)},`
      + ` baselineRoles ${JSON.stringify(proof.baselineBudget.presentationRoleBytes)},`
      + ` sampleEntities ${JSON.stringify(proof.samples.map((sample) => sample.entityCount))},`
      + ` presentationTop ${JSON.stringify(proof.finalBudget.presentationTop)})`);
  } finally {
    if (browser) await browser.close();
    await new Promise((resolve) => server.close(resolve));
  }
});
