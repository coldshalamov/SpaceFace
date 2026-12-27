import { resolveShot } from './uiBenchCatalog.mjs';

// runUiBenchBatch supplies a fresh browser context per cell. Each control must also start
// with a fresh document: BENCH.goto intentionally keeps state for in-screen navigation.
// Reuse the context (viewport, phone/touch and media preferences) and the exact fixture URL.
export async function createBenchArrival(page, url, { timeoutMs }) {
  const { origin, pathname, searchParams } = new URL(url);
  const shot = resolveShot(searchParams.get('screen'));
  const workedClaim = Boolean(shot?.drill);
  // A walk can persist settings or records. Clear the cell's private web storage before each
  // bench document seeds itself, including the first arrival. Never run this on another page.
  await page.addInitScript(({ origin, pathname }) => {
    if (window !== window.top || location.origin !== origin || location.pathname !== pathname) return;
    localStorage.clear();
    sessionStorage.clear();
  }, { origin, pathname });
  let navigationSequence = 0;
  return async () => {
    // Tool-side provenance only. The batch collector must distinguish our deliberate
    // document replacement from an asset abort inside the screen being measured.
    const marker = { url, sequence: ++navigationSequence };
    page.emit?.('spaceface:bench-navigation-start', marker);
    let committed = false;
    try {
      await page.goto(url, { waitUntil: 'domcontentloaded', timeout: timeoutMs });
      committed = true;
    } finally {
      page.emit?.('spaceface:bench-navigation-end', { ...marker, committed });
    }
    await page.waitForFunction(() => window.__BENCH_READY === true, null, { timeout: timeoutMs });
    // The dock mounts before the staggered contract rows are visible to hit testing.
    // Wait for the actual entry motion, leaving continuous sign effects alone.
    if (shot?.screen === 'station' && shot.tab === 'contracts') {
      await page.waitForFunction(() => {
        const board = document.querySelector('.sx-ct');
        return !!board && !board.getAnimations({ subtree: true }).some(animation =>
          animation.playState === 'running' && Number.isFinite(animation.effect?.getComputedTiming().endTime));
      }, null, { timeout: timeoutMs });
    }
    // Settings can take input before the lazy flight instruments are painted.
    if (shot?.screen === 'settings') {
      await page.waitForFunction(() => {
        const preview = document.querySelector('.orr-set-preview[data-mode="hud"]');
        return !preview?.offsetWidth || !!preview.querySelector('.orr-cluster__key');
      }, null, { timeout: timeoutMs });
    }
    if (!workedClaim) return;
    // A mounted Works shell can still be waiting on WebGL and the authored rig. Use the same
    // readiness signal that enables steering before handing the bench a board to photograph.
    const arrived = await page.waitForFunction(() => {
      const status = document.querySelector('.ast-canvas')?.__ast3d?.readiness();
      if (status?.ready || status?.failed) return status;
      if (document.getElementById('bench-broken')) return { failed: true };
      return null;
    }, null, { timeout: timeoutMs });
    const status = await arrived.jsonValue();
    await arrived.dispose();
    if (!status.ready) throw new Error(`Asteroid Works board failed to open: ${JSON.stringify(status)}`);
  };
}
