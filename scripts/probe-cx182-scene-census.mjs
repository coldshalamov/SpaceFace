#!/usr/bin/env node
/**
 * CX-182 scene census: what the renderer really holds for each body kind, so the laid-shadow
 * bake can be designed against facts (leaf counts, detached CPU arrays, adoption flags,
 * hull pivots) instead of guesses. Read-only observer.
 *
 *   node scripts/fleet/game-lock.mjs run -- node scripts/probe-cx182-scene-census.mjs
 */
import { writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { requireGameLock } from './lib/gameLockOwnership.mjs';
import { loadPlaywright } from './lib/load-playwright.mjs';
import { acquireVisualProbeServer } from './lib/visualProbeServer.mjs';
import { bootToMenu } from './player-truth/routes.mjs';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
requireGameLock('node scripts/fleet/game-lock.mjs run -- node scripts/probe-cx182-scene-census.mjs');
const OUT = path.join(ROOT, '.devshots', 'codex', 'CX-182');
await mkdir(OUT, { recursive: true });

const ownedServer = await acquireVisualProbeServer({ root: ROOT });
const { chromium } = await loadPlaywright();
import { existsSync } from 'node:fs';
const executablePath = [
  process.env.SF_BROWSER_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
].filter(Boolean).find((c) => existsSync(c));
if (!executablePath) throw new Error('Chrome or Edge required');
const browser = await chromium.launch({
  headless: true, executablePath,
  args: ['--ignore-gpu-blocklist', '--enable-webgl', '--disable-background-timer-throttling', '--disable-renderer-backgrounding'],
});
const report = { census: [], gpu: null, hooks: null, errors: [] };
try {
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
  const page = await context.newPage();
  page.on('pageerror', (e) => report.errors.push(`pageerror: ${e.message}`));
  await page.addInitScript(() => { try { sessionStorage.setItem('sf.cinematicSeen', '1'); } catch (_) {} });
  await bootToMenu(page, ownedServer.baseUrl, (n, ok, d) => console.log(`[census] ${ok ? 'ok' : 'XX'} ${n}: ${d}`));
  await page.locator('[data-screen="mainMenu"] [data-action="swarm"]').first().click({ timeout: 60_000 });
  await page.getByRole('button', { name: 'Launch round 1', exact: true }).click({ timeout: 60_000 });
  const waitStart = Date.now();
  let lastLog = 0;
  for (;;) {
    const diag = await page.evaluate(() => {
      const st = window.SF?.state;
      return { mode: st?.mode, phase: st?.run?.phase, arena: st?.run?.arenaId, fm: st?.render?.floorMarks ? { ...st.render.floorMarks.stats } : null };
    }).catch(() => null);
    if (diag && diag.mode === 'flight' && diag.fm?.active === true && Date.now() - waitStart > 8000) break;
    if (!diag && Date.now() - waitStart > 20_000) break;
    if (Date.now() - lastLog > 5000) { lastLog = Date.now(); console.log('[census] waiting:', JSON.stringify(diag)); }
    if (Date.now() - waitStart > 240_000) throw new Error(`census timed out: ${JSON.stringify(diag)} errors=${JSON.stringify(report.errors)}`);
    await new Promise((r) => setTimeout(r, 500));
  }
  // Give the fight ~12 s so Wasps are on screen with the player and rocks/pickups exist.
  await page.waitForFunction(() => (window.SF?.state?.entityList || []).filter((e) => e && e.alive && e.type === 'ship').length >= 4, null, { timeout: 60_000 }).catch(() => {});
  await new Promise((r) => setTimeout(r, 4000));

  const data = await page.evaluate(() => {
    const sf = window.SF;
    const st = sf.state;
    const renderSys = sf.registry.get('render');
    const fm = st.render.floorMarks;
    const gl = renderSys.renderer.getContext();
    const dbg = gl.getExtension('WEBGL_debug_renderer_info');
    const describeMesh = (mesh, entity) => {
      const leaves = [];
      mesh.traverse((node) => {
        if (!node.isMesh) return;
        const g = node.geometry;
        const pos = g && g.getAttribute && g.getAttribute('position');
        const mat = node.material;
        const mats = Array.isArray(mat) ? mat : [mat];
        const transparent = mats.some((m) => m && (m.transparent || m.blending === 2));
        leaves.push({
          name: String(node.name || '').slice(0, 40),
          visible: node.visible,
          type: node.type,
          tris: pos && g.index ? g.index.count / 3 : (pos ? pos.count / 3 : 0),
          cpuArray: !!(pos && pos.array),
          transparent,
          poolLeafVisible: node.userData ? node.userData.poolLeafVisible === true : false,
          adopted: node.userData ? node.userData.asteroidInstanceAdopted === true : false,
          udKeys: node.userData ? Object.keys(node.userData).slice(0, 6) : [],
        });
      });
      const opaque = leaves.filter((l) => !l.transparent);
      return {
        entityId: entity.id,
        type: entity.type,
        shipId: entity.shipId || entity.data?.shipId || null,
        radius: entity.radius,
        rootType: mesh.type,
        rootUdKeys: Object.keys(mesh.userData || {}),
        hasHullPivot: !!mesh.userData?.hull,
        rootVisible: mesh.visible,
        leafCount: leaves.length,
        opaqueLeafCount: opaque.length,
        opaqueWithCpu: opaque.filter((l) => l.cpuArray).length,
        opaqueVisible: opaque.filter((l) => l.visible || l.poolLeafVisible).length,
        opaqueTris: opaque.reduce((a, l) => a + l.tris, 0),
        sampleLeaves: leaves.slice(0, 8),
      };
    };
    const rows = [];
    const seenKinds = new Set();
    for (const e of st.entityList || []) {
      if (!e || e.alive === false) continue;
      const kind = e.type === 'ship' ? `ship:${e.shipId || e.data?.shipId || (e.id === st.playerId ? 'player' : 'other')}` : e.type;
      if (seenKinds.has(kind)) continue;
      seenKinds.add(kind);
      const mesh = renderSys._meshes?.get(e.id);
      rows.push({ kind, hasMesh: !!mesh, mesh: mesh ? describeMesh(mesh, e) : null });
    }
    const buckets = [];
    for (const [key, b] of fm.shadowBuckets) buckets.push({ key, count: b.count, silhouetteVerts: b.silhouetteGeo?.getAttribute('position')?.count ?? 0, capacity: b.capacity });
    for (const [pb, b] of fm.asteroidShadowBuckets) buckets.push({ key: `asteroid:${pb?.logicalKey || pb?.variant}`, isNull: !b, count: b ? b.count : 0, silhouetteVerts: b?.silhouetteGeo?.getAttribute('position')?.count ?? 0 });
    const hooks = {
      sfKeys: Object.keys(sf),
      registryNames: typeof sf.registry.list === 'function' ? sf.registry.list() : (sf.registry.names ? sf.registry.names() : Object.keys(sf.registry._systems || sf.registry.systems || {})),
      renderKeys: Object.keys(st.render || {}),
      playerKeys: st.player ? Object.keys(st.player) : null,
      playerTether: st.player?.tether ?? null,
      renderSysHooks: Object.getOwnPropertyNames(Object.getPrototypeOf(renderSys)).filter((k) => /pause|hold|freeze|step|present|render|prepare|photo/i.test(k)),
    };
    return {
      gpu: dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER),
      rows,
      buckets,
      stats: { ...fm.stats },
      hooks,
      looseTypes: [...new Set((st.entityList || []).filter((e) => e && e.alive).map((e) => e.type))],
    };
  });
  Object.assign(report, data);
  await writeFile(path.join(OUT, 'scene-census.json'), `${JSON.stringify(report, null, 1)}\n`);
  console.log('[census] gpu:', data.gpu);
  for (const r of data.rows) {
    const m = r.mesh;
    console.log(`[census] ${r.kind} hasMesh=${r.hasMesh}` + (m ? ` leaves=${m.leafCount} opaque=${m.opaqueLeafCount} opaqueCpu=${m.opaqueWithCpu} opaqueVis=${m.opaqueVisible} tris=${m.opaqueTris} hullPivot=${m.hasHullPivot} rootVis=${m.rootVisible} ud=${m.rootUdKeys.join('/')}` : ''));
    if (m) for (const l of m.sampleLeaves) console.log(`      ${l.visible ? 'V' : '-'}${l.poolLeafVisible ? 'P' : '-'} ${l.type} "${l.name}" tris=${l.tris} cpu=${l.cpuArray} transp=${l.transparent} ud=${l.udKeys.join(',')}`);
  }
  console.log('[census] buckets:', JSON.stringify(data.buckets));
  console.log('[census] stats:', JSON.stringify(data.stats));
  console.log('[census] looseTypes:', data.looseTypes.join(','));
  console.log('[census] hooks:', JSON.stringify(data.hooks));
} finally {
  await browser.close().catch(() => {});
  await ownedServer.close().catch(() => {});
}
