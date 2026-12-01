// ICE-ROCKS-1 look probe: what are the big pale rocks around the Helios -> Ceres gate, and what
// material do they actually wear in a live sector shot? Boots the sector-shot route, relocates the
// player to the gate field, then reports every nearby asteroid (entity data + render-root material
// truth, including the live triplanar uniform values) and saves full and zoomed frames.
//
//   node scripts/fleet/game-lock.mjs run -- node scripts/fleet/looks/ice-rocks-probe.mjs \
//     [--sector=sector_helios_prime] [--x=-2388] [--z=1592] [--radius=700] [--out=dir]
import { chromium as rawChromium } from 'playwright';
import { quietChromium } from '../../lib/quietLaunch.mjs';
const chromium = quietChromium(rawChromium);
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { sectorGlobalOrigin } from '../../../src/data/sectorCoordinates.js';

const args = Object.fromEntries(process.argv.slice(2).filter((a) => a.startsWith('--')).map((a) => {
  const [k, ...v] = a.slice(2).split('=');
  return [k, v.length ? v.join('=') : true];
}));
const SECTOR = String(args.sector || 'sector_helios_prime');
const LOCAL = {
  x: Number.isFinite(Number(args.x)) ? Number(args.x) : -2388,
  z: Number.isFinite(Number(args.z)) ? Number(args.z) : 1592,
};
const RADIUS = Number.isFinite(Number(args.radius)) ? Math.max(100, Number(args.radius)) : 700;
const OUT = String(args.out || '.devshots/fleet/looks/ice-rocks-1/probe');
const PORT = Number(args.port || 8183);
const [VPW, VPH] = String(args.viewport || '960x540').split('x').map((n) => Math.max(480, Number(n) || 960));
const ZOOM = args.zoom !== '0';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
mkdirSync(OUT, { recursive: true });

const server = spawn(process.execPath, ['server.js', String(PORT)], { cwd: process.cwd(), stdio: 'ignore' });
let browser = null;
try {
  await sleep(2500);
  browser = await chromium.launch({ headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
  const page = await browser.newPage({ viewport: { width: VPW, height: VPH } });
  const consoleRows = [];
  page.on('pageerror', (e) => console.log('pageerror', String(e.message).slice(0, 300)));
  page.on('console', (m) => {
    const t = m.text();
    if (/rock|triplanar|texture|shader/i.test(t) && consoleRows.length < 80) consoleRows.push(`${m.type()}: ${t.slice(0, 300)}`);
  });
  await page.addInitScript(() => { try { sessionStorage.setItem('sf.cinematicSeen', '1'); } catch (_) {} });
  await page.goto(`http://127.0.0.1:${PORT}/?sector=${encodeURIComponent(SECTOR)}&shot=1`, { waitUntil: 'commit', timeout: 120_000 });
  const splash = page.locator('#cinematic-splash');
  if (await splash.count().catch(() => 0)) {
    await splash.click({ timeout: 4000 }).catch(() => {});
    await page.waitForSelector('#cinematic-splash', { state: 'detached', timeout: 6000 }).catch(() => {});
  }
  const deadline = Date.now() + 180_000;
  let ready = false;
  while (!ready && Date.now() < deadline) {
    const ok = page.locator('.sf-confirm__ok');
    if (await ok.first().isVisible().catch(() => false)) {
      await ok.first().click().catch(() => {});
      await page.waitForSelector('.sf-confirm', { state: 'detached', timeout: 4000 }).catch(() => {});
    }
    ready = await page.evaluate(() => window.__sfShotReady === true).catch(() => false);
    if (!ready) await page.waitForTimeout(1000);
  }
  if (!ready) throw new Error('sector shot never became ready');

  const origin = sectorGlobalOrigin(SECTOR);
  const global = { x: LOCAL.x + origin.x, z: LOCAL.z + origin.z };
  const place = (freeze) => page.evaluate(async ({ g, f }) => {
    const sf = window.SF || {};
    const world = sf.registry && sf.registry.get('world');
    const state = sf.state;
    if (!world || typeof world.relocatePlayerInSector !== 'function' || !state) return { ok: false };
    const result = world.relocatePlayerInSector({ x: g.x, z: g.z }, { reason: 'ice-rocks-probe' });
    if (result && typeof result.then === 'function') await result;
    if (f && sf.timeEffects && typeof sf.timeEffects.set === 'function') sf.timeEffects.set('ice-rocks-probe:freeze', { scale: 0 });
    const p = state.entities && state.entities.get(state.playerId);
    return { ok: !!p && Math.hypot(p.pos.x - g.x, p.pos.z - g.z) < 64, x: p && p.pos.x, z: p && p.pos.z };
  }, { g: global, f: freeze });
  await place(false);
  for (let i = 0; i < 6; i++) { await sleep(900); await place(false).catch(() => {}); }
  await sleep(1500);
  await place(true);
  await sleep(800);

  const report = await page.evaluate(({ gx, gz, radius }) => {
    const sf = window.SF || {};
    const state = sf.state || {};
    const render = sf.registry && sf.registry.get('render');
    const rows = [];
    const matRows = (root) => {
      const seen = new Map();
      root.traverse((o) => {
        if (!o || !o.isMesh) return;
        const mats = Array.isArray(o.material) ? o.material : (o.material ? [o.material] : []);
        for (const m of mats) {
          if (!m || seen.has(m.uuid)) continue;
          let live = null;
          try {
            const props = render && render.renderer && render.renderer.properties.get(m);
            const u = props && props.uniforms;
            if (u) live = {
              sfTpOn: u.sfTpOn ? u.sfTpOn.value : null,
              albedoBound: !!(u.sfTpAlbedo && u.sfTpAlbedo.value && u.sfTpAlbedo.value.isTexture),
              albedoIsData: !!(u.sfTpAlbedo && u.sfTpAlbedo.value && u.sfTpAlbedo.value.isDataTexture),
              normalBound: !!(u.sfTpNormal && u.sfTpNormal.value && u.sfTpNormal.value.isTexture),
            };
          } catch (_) { /* property map may be absent before first draw */ }
          seen.set(m.uuid, {
            name: m.name || null, type: m.type || null,
            color: m.color ? `#${m.color.getHexString()}` : null,
            map: !!m.map, normalMap: !!m.normalMap, aoMap: !!m.aoMap,
            emissiveMap: !!m.emissiveMap, transparent: m.transparent === true,
            roughness: m.roughness, metalness: m.metalness,
            role: (m.userData && m.userData.spacefaceMaterialRole) || null,
            tpFamily: (m.userData && m.userData.spacefaceTriplanarRock) || null,
            illustrated: !!(m.userData && m.userData.spacefaceIllustratedSurface),
            live,
          });
        }
      });
      return [...seen.values()];
    };
    for (const e of state.entityList || []) {
      if (!e || e.alive === false || !e.pos || e.type !== 'asteroid') continue;
      const d = Math.hypot(e.pos.x - gx, e.pos.z - gz);
      if (d > radius) continue;
      const root = render && render._meshes && render._meshes.get(e.id);
      let tris = 0;
      if (root) root.traverse((o) => { if (o.isMesh && o.geometry && o.geometry.index) tris += o.geometry.index.count / 3; else if (o.isMesh && o.geometry) tris += (o.geometry.attributes.position ? o.geometry.attributes.position.count / 3 : 0); });
      rows.push({
        id: e.id, d: +d.toFixed(1), r: +(Number(e.radius) || 0).toFixed(1),
        typeId: e.data && e.data.typeId, substance: e.data && e.data.substance,
        material: e.data && e.data.material,
        tint: e.data && e.data.tint != null ? `#${Number(e.data.tint).toString(16).padStart(6, '0')}` : null,
        placeId: e.data && e.data.placeId || null,
        authored: !!(e.data && e.data.authoredGeologySkin),
        fieldId: e.data && e.data.fieldId || null,
        hasRoot: !!root, rootState: root && root.userData ? root.userData.authoredAssetState : null,
        tris: Math.round(tris), materials: root ? matRows(root) : [],
      });
    }
    rows.sort((a, b) => a.d - b.d);
    return { player: { x: gx, z: gz }, sector: state.world && state.world.currentSectorId, rocks: rows };
  }, { gx: global.x, gz: global.z, radius: RADIUS });

  writeFileSync(join(OUT, 'report.json'), `${JSON.stringify({ sector: SECTOR, local: LOCAL, aim: global, console: consoleRows, ...report }, null, 1)}\n`);
  console.log('rocks', report.rocks.length);
  for (const r of report.rocks.slice(0, 12)) console.log(JSON.stringify(r));
  await page.screenshot({ path: join(OUT, 'gate-frame.png') });
  if (ZOOM) {
    await page.evaluate(() => { const s = window.SF && window.SF.state; if (s && s.camera) { s.camera.zoomTarget = 60; s.camera.zoom = 60; } });
    await sleep(1200);
    await page.screenshot({ path: join(OUT, 'gate-zoom.png') });
  }
  console.log('wrote', OUT);
} finally {
  if (browser) await browser.close().catch(() => {});
  server.kill();
}
