#!/usr/bin/env node
/**
 * CX-182 scene census: what the renderer really holds for each body kind, read off the live game,
 * and what the laid-shadow system makes of it. Read-only observer.
 *
 *   node scripts/fleet/game-lock.mjs run -- node scripts/probe-cx182-scene-census.mjs
 *
 * Writes .devshots/codex/CX-182/scene-census.json and footprints.png (every baked footprint slot,
 * read straight off the GPU).
 */
import { existsSync, writeFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PNG } from 'pngjs';

import { requireGameLock } from './lib/gameLockOwnership.mjs';
import { loadPlaywright } from './lib/load-playwright.mjs';
import { acquireVisualProbeServer } from './lib/visualProbeServer.mjs';
import { bootToMenu } from './player-truth/routes.mjs';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
requireGameLock('node scripts/fleet/game-lock.mjs run -- node scripts/probe-cx182-scene-census.mjs');
const OUT = path.join(ROOT, '.devshots', 'codex', 'CX-182');
mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const executablePath = [
  process.env.SF_BROWSER_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
].filter(Boolean).find((c) => existsSync(c));
if (!executablePath) throw new Error('Chrome or Edge required');

const ownedServer = await acquireVisualProbeServer({ root: ROOT });
const { chromium } = await loadPlaywright();
const browser = await chromium.launch({
  headless: true,
  executablePath,
  args: ['--ignore-gpu-blocklist', '--enable-webgl', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--enable-precise-memory-info'],
});
const report = { errors: [] };
try {
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
  const page = await context.newPage();
  page.on('pageerror', (e) => report.errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') report.errors.push(`console.error: ${m.text()}`); });
  await page.addInitScript(() => {
    try { sessionStorage.setItem('sf.cinematicSeen', '1'); } catch (_) {}
    // Garbage collections as timeline entries, so a slow call can be checked against them.
    window.__gcEntries = [];
    try {
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) window.__gcEntries.push({ start: entry.startTime, dur: entry.duration });
        if (window.__gcEntries.length > 4000) window.__gcEntries.splice(0, 2000);
      }).observe({ type: 'gc', buffered: false });
    } catch (_) { /* an engine without gc entries still gets the repeat-call check */ }
  });
  // SF_CENSUS_ROUND=3 opens the dev route straight into round 3 instead.
  const censusUrl = new URL(ownedServer.baseUrl);
  if (process.env.SF_CENSUS_ROUND) censusUrl.searchParams.set('swarmRound', process.env.SF_CENSUS_ROUND);
  await bootToMenu(page, censusUrl.toString(), (n, ok, d) => console.log(`[census] ${ok ? 'ok' : 'XX'} ${n}: ${d}`));
  // Every slow floor-marks update, with what the floor looked like when it happened, and the heap
  // either side of the call: a pause that collects garbage shows as the heap falling across it.
  let traced = false;
  const traceSlow = () => page.evaluate(() => {
    const fm = window.SF?.state?.render?.floorMarks;
    if (!fm) return false;
    if (!fm.__slowTraced) {
      const orig = fm.update;
      const slow = [];
      window.__fmSlow = slow;
      fm.__slowTraced = true;
      const heap = () => (performance.memory ? performance.memory.usedJSHeapSize : null);
      fm.update = function traced(dt, ctx) {
        const t0 = performance.now();
        const h0 = heap();
        const out = orig.call(this, dt, ctx);
        const ms = performance.now() - t0;
        const h1 = heap();
        if (ms > 1.2) {
          const atlas = this.marksMaterial.uniforms.uAtlas.value;
          const row = { ms: Math.round(ms * 100) / 100, at: Math.round(t0), dt, sim: ctx && ctx.state ? Math.round(ctx.state.simTime * 100) / 100 : null,
            mode: ctx && ctx.state ? ctx.state.mode : null, active: this.stats.active, pending: this.stats.shadowPending, kinds: this.stats.shadowKinds,
            bodies: this.stats.shadowBodies, marks: this.ring.activeCount, atlas: atlas && atlas.image ? atlas.image.width : 0,
            heapDelta: h0 != null && h1 != null ? h1 - h0 : null };
          if (ms > 5) {
            // The same call again at once, with no time passed: if the work itself were slow this
            // would be slow too. A pause (a collection, the thread taken away) would not repeat.
            const t1 = performance.now();
            orig.call(this, 0, ctx);
            row.againMs = Math.round((performance.now() - t1) * 100) / 100;
            setTimeout(() => {
              row.gcInsideMs = Math.round((window.__gcEntries || [])
                .filter((g) => g.start < t0 + ms && g.start + g.dur > t0)
                .reduce((sum, g) => sum + Math.min(g.start + g.dur, t0 + ms) - Math.max(g.start, t0), 0) * 100) / 100;
            }, 0);
          }
          slow.push(row);
        }
        return out;
      };
    }
    return true;
  }).catch(() => false);
  traced = await traceSlow();
  if (!process.env.SF_CENSUS_ROUND) {
    await page.locator('[data-screen="mainMenu"] [data-action="swarm"]').first().click({ timeout: 60_000 });
    await page.getByRole('button', { name: 'Launch round 1', exact: true }).click({ timeout: 60_000 });
  } else {
    // The dev round route boots straight into that round's armory: no Swarm door, and its launch
    // control mounts a beat later (or the round launches on its own).
    await page.waitForFunction(() => {
      const run = window.SF?.state?.run;
      return !!(run && run.kind === 'survival');
    }, null, { timeout: 180_000 });
    const launchDeadline = Date.now() + 180_000;
    while (Date.now() < launchDeadline) {
      const button = page.locator('#screens button:visible').filter({ hasText: /^(Launch round \d+|Keep current loadout|Continue)\b/ }).first();
      if (await button.count().catch(() => 0) > 0 && await button.isVisible().catch(() => false)) {
        await button.click({ timeout: 30_000 });
        console.log('[census] pressed the round\u2019s launch control');
        break;
      }
      const mode = await page.evaluate(() => window.SF?.state?.mode).catch(() => null);
      if (mode === 'flight') break;
      await sleep(500);
    }
  }
  const waitStart = Date.now();
  for (;;) {
    const diag = await page.evaluate(() => {
      const st = window.SF?.state;
      const fm = st?.render?.floorMarks;
      return { mode: st?.mode, active: fm?.stats.active, bodies: fm?.stats.shadowBodies };
    }).catch(() => null);
    const draft = page.locator('[data-screen="crucibleDraft"]');
    if (await draft.count() > 0 && await draft.first().isVisible().catch(() => false)) {
      const button = draft.locator('button:visible').filter({ hasText: /^(Launch|Continue|Next|Take the win|Keep going)\b/ }).first();
      if (await button.count() > 0) await button.click({ timeout: 3000 }).catch(() => {});
      else await page.keyboard.press('Enter').catch(() => {});
      await sleep(900);
    }
    if (diag && diag.mode === 'flight' && diag.active === true && diag.bodies > 0) break;
    if (!traced) traced = await traceSlow();
    if (Date.now() - waitStart > 280_000) throw new Error(`census timed out: ${JSON.stringify(diag)}`);
    await sleep(700);
  }
  // Let the fight bring rocks, chips and debris in, and give the idle bakes time to finish.
  for (let i = 0; i < 14; i++) {
    await sleep(1000);
    const draft = page.locator('[data-screen="crucibleDraft"]');
    if (await draft.count() > 0 && await draft.first().isVisible().catch(() => false)) await page.keyboard.press('Enter').catch(() => {});
  }

  const data = await page.evaluate(() => {
    const sf = window.SF;
    const state = sf.state;
    const renderSys = sf.registry.get('render');
    const fm = state.render.floorMarks;
    const r3 = (v) => (Number.isFinite(v) ? Math.round(v * 1000) / 1000 : null);
    const gl = renderSys.renderer.getContext();
    const dbg = gl.getExtension('WEBGL_debug_renderer_info');
    const worldVisible = (node) => { let o = node; while (o) { if (o.visible === false) return false; o = o.parent; } return true; };

    // The laid shadow's eligibility test, written out here so each row says why it does or does not cast.
    const CASTER_TYPES = new Set(['ship', 'drone', 'freighter', 'asteroid', 'wreck', 'debris', 'container', 'payload', 'pod', 'prop', 'pickup', 'scrap', 'ore']);
    const casterVerdict = (e) => {
      if (e._noShadow === true) return 'no: _noShadow';
      if (!CASTER_TYPES.has(e.type)) return `no: type ${e.type}`;
      const data = e.data;
      if (data) {
        if (data.foundryHallPiece) return 'no: foundryHallPiece';
        if (data.levelSolidBox) return 'no: levelSolidBox';
        if (data.isGate) return 'no: isGate';
        if (data.isWormhole) return 'no: isWormhole';
        if (data.staticObstacle === true && e.type === 'prop') return 'no: static prop';
      }
      if (e.physicsBody && e.physicsBody.dynamic === false && e.type !== 'pickup' && e.type !== 'scrap' && e.type !== 'ore') return 'no: static physics';
      if (e.type === 'debris') {
        const diameter = Number.isFinite(e.radius) ? e.radius * 2 : (Number.isFinite(e.size) ? e.size : 0);
        if (!(diameter > 3)) return `no: chunk ${r3(diameter)} WU`;
      }
      return 'yes';
    };

    const describeLeaf = (node, poseNode, depth) => {
      const g = node.geometry;
      const pos = g && g.getAttribute && g.getAttribute('position');
      const mats = Array.isArray(node.material) ? node.material : [node.material];
      let size = null;
      let rel = null;
      let worldScale = null;
      if (g && g.boundingBox) {
        const b = g.boundingBox;
        size = [r3(b.max.x - b.min.x), r3(b.max.y - b.min.y), r3(b.max.z - b.min.z)];
        const p = node.getWorldPosition(node.position.clone());
        const q = poseNode.worldToLocal(p.clone());
        rel = [r3(q.x), r3(q.y), r3(q.z)];
        const s = node.getWorldScale(node.scale.clone());
        worldScale = [r3(s.x), r3(s.y), r3(s.z)];
      } else if (g && g.boundingSphere) {
        size = ['sphere', r3(g.boundingSphere.radius * 2)];
        const s = node.getWorldScale(node.scale.clone());
        worldScale = [r3(s.x), r3(s.y), r3(s.z)];
      }
      return {
        depth,
        name: String(node.name || '').slice(0, 48),
        type: node.type,
        isMesh: node.isMesh === true,
        proxy: !!(node.userData && (node.userData.spacefaceInstanceProxy === true || node.userData.spacefaceStaticBatchProxy === true)),
        visible: node.visible,
        poolLeafVisible: node.userData ? node.userData.poolLeafVisible === true : false,
        worldVisible: worldVisible(node),
        tris: pos && g.index ? g.index.count / 3 : (pos ? pos.count / 3 : 0),
        cpuArray: !!(pos && pos.array && pos.array.length),
        hasBox: !!(g && g.boundingBox),
        hasSphere: !!(g && g.boundingSphere),
        size,
        worldScale,
        rel,
        material: mats.map((m) => m && ({
          type: m.type, transparent: m.transparent, opacity: m.opacity, blending: m.blending, alphaTest: m.alphaTest,
          colorWrite: m.colorWrite, depthWrite: m.depthWrite, visible: m.visible,
        })),
      };
    };
    const describeModel = (mesh) => {
      const poseNode = (mesh.userData && mesh.userData.hull) || mesh;
      poseNode.updateWorldMatrix(true, true);
      const leaves = [];
      const walk = (node, depth) => {
        if (node !== poseNode && node.visible === false && !(node.userData && node.userData.poolLeafVisible === true)) return;
        // A leaf a shared pool draws in its place keeps its geometry and transform here.
        if (node.isMesh || (node.userData && (node.userData.spacefaceInstanceProxy === true || node.userData.spacefaceStaticBatchProxy === true))) {
          leaves.push(describeLeaf(node, poseNode, depth));
        }
        for (const child of node.children) walk(child, depth + 1);
      };
      walk(poseNode, 0);
      // The leaves the laid shadow counts as solid (the same test, written out here).
      const solid = leaves.filter((leaf) => leaf.type === 'Mesh'
        && leaf.material.some((m) => m && m.visible !== false && m.blending !== 2 && (!m.transparent || m.alphaTest > 0)));
      const wide = solid.filter((leaf) => leaf.worldVisible || leaf.poolLeafVisible)
        .map((leaf) => ({ name: leaf.name, size: leaf.size, scale: leaf.worldScale, rel: leaf.rel }))
        .filter((leaf) => {
          if (!leaf.size || leaf.size[0] === 'sphere' || !leaf.scale) return false;
          const sx = leaf.size[0] * leaf.scale[0];
          const sz = leaf.size[2] * leaf.scale[2];
          return sx > 80 || sz > 80;
        });
      return {
        poseNodeType: poseNode.type,
        poseNodeName: String(poseNode.name || ''),
        poseIsRoot: poseNode === mesh,
        poseScale: [r3(poseNode.scale.x), r3(poseNode.scale.y), r3(poseNode.scale.z)],
        rootUdKeys: Object.keys(mesh.userData || {}),
        hullUdKeys: poseNode === mesh ? [] : Object.keys(poseNode.userData || {}),
        leafCount: leaves.length,
        solidCount: solid.length,
        solidVisible: solid.filter((leaf) => leaf.worldVisible || leaf.poolLeafVisible).length,
        wideSolidLeaves: wide,
        leaves: leaves.slice(0, 70),
      };
    };

    // One model of each shape of verdict on the field, and a tally of what every entity looks like to the system.
    const rows = [];
    const seen = new Set();
    const verdicts = {};
    const records = renderSys._entityFrame?.records || [];
    for (const e of state.entityList || []) {
      if (!e || e.alive === false) continue;
      const group = e.id === state.playerId ? 'player' : e.type;
      const mesh = renderSys._meshes?.get(e.id);
      const pooled = !!renderSys._asteroidInstancePool?.byEntity?.has(e.id);
      const record = records.find((rec) => rec.entity && rec.entity.id === e.id) || null;
      const key = `${group}|mesh=${mesh ? 1 : 0}|pooled=${pooled ? 1 : 0}|rec=${record ? `${record.visible ? 'v' : 'h'}${record.viewCulled ? 'c' : '-'}${record.asteroidInstance ? 'i' : '-'}` : 'none'}`;
      verdicts[key] = (verdicts[key] || 0) + 1;
      if (seen.has(key) || rows.length >= 24) continue;
      seen.add(key);
      rows.push({
        key,
        group,
        entityId: e.id,
        type: e.type,
        shipId: e.shipId || e.data?.shipId || null,
        caster: casterVerdict(e),
        dataFlags: e.data ? Object.fromEntries(Object.entries(e.data).filter(([, v]) => typeof v !== 'object' || v === null).map(([k, v]) => [k, typeof v === 'object' ? 'obj' : v])) : null,
        dataKeys: e.data ? Object.keys(e.data).slice(0, 14) : null,
        radius: e.radius,
        size: e.size,
        y: r3(e.pos?.y),
        physicsDynamic: e.physicsBody ? e.physicsBody.dynamic : null,
        pooled,
        record: record ? { visible: record.visible, viewCulled: record.viewCulled, asteroidInstance: record.asteroidInstance, hasMesh: !!record.mesh } : null,
        model: mesh ? describeModel(mesh) : null,
      });
    }

    const buckets = [...fm.buckets.values()].map((bucket) => ({
      key: bucket.key,
      slot: bucket.slot,
      ready: bucket.ready,
      failed: bucket.failed,
      used: bucket.used,
      count: bucket.count,
      span: r3(bucket.box.span),
      cx: r3(bucket.box.cx),
      cz: r3(bucket.box.cz),
      minY: r3(bucket.box.minY),
      leaves: bucket.box.leaves.length,
      leafSizes: bucket.box.leaves.slice(0, 10).map((leaf) => {
        const b = leaf.box;
        return [String(leaf.geometry.name || leaf.geometry.type).slice(0, 24), r3(b.max.x - b.min.x), r3(b.max.y - b.min.y), r3(b.max.z - b.min.z), r3(leaf.matrix.elements[0]), r3(leaf.matrix.elements[5]), r3(leaf.matrix.elements[10])];
      }),
    }));
    const pool = renderSys._asteroidInstancePool ? {
      variants: renderSys._asteroidInstancePool.variants.map((v) => ({ count: v.mesh?.count ?? null, visible: v.mesh?.visible ?? null, records: v.records?.length ?? null, submitted: v.submittedRecords?.length ?? null, capacity: v.capacity, geometry: v.geometry ? `${v.geometry.type}:${v.geometry.id}` : null })),
      keyed: [...renderSys._asteroidInstancePool.keyed.values()].map((v) => ({ key: String(v.logicalKey || v.key || '').slice(0, 44), count: v.mesh?.count ?? null, visible: v.mesh?.visible ?? null, records: v.records?.length ?? null, submitted: v.submittedRecords?.length ?? null, geometry: v.geometry ? `${v.geometry.type}:${v.geometry.id}` : null })),
      byEntity: [...renderSys._asteroidInstancePool.byEntity.entries()].map(([id, owned]) => {
        const leaf = owned.record && owned.record.leaf;
        return {
          id, bucket: owned.bucket.variant >= 0 ? `variant${owned.bucket.variant}` : 'keyed', records: owned.bucket.records.length,
          count: owned.bucket.mesh?.count ?? null, leafVisible: leaf ? leaf.visible : null, leafIsMesh: leaf ? leaf.isMesh === true : null,
          leafType: leaf ? leaf.type : null, geometry: leaf && leaf.geometry ? `${leaf.geometry.type}:${leaf.geometry.id}` : null,
        };
      }),
    } : null;
    // Bodies with no mesh of their own: what in the scene is bound to them?
    const bound = [];
    for (const row of rows) {
      if (row.model || bound.length >= 16) continue;
      renderSys.scene.traverse((o) => {
        const ud = o.userData;
        if (ud && (ud.sfBoundEntityId === row.entityId || ud.presentationEntityId === row.entityId) && bound.length < 16) {
          bound.push({ id: row.entityId, type: row.type, node: o.type, name: String(o.name || '').slice(0, 40), isMesh: o.isMesh === true, visible: o.visible, worldVisible: worldVisible(o), keys: Object.keys(ud).slice(0, 14) });
        }
      });
    }
    return {
      gpu: dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER),
      stats: { ...fm.stats },
      bakeTimings: fm.baker && fm.baker.timings ? JSON.parse(JSON.stringify(fm.baker.timings)) : null,
      slowFrames: window.__fmSlow || null,
      // Whether the engine reported collections at all: with none seen, "no collection inside a
      // slow call" says nothing.
      gcEntriesSeen: (window.__gcEntries || []).length,
      gcTotalMs: Math.round((window.__gcEntries || []).reduce((sum, g) => sum + g.dur, 0) * 100) / 100,
      verdictCounts: verdicts,
      rows,
      bound,
      buckets,
      pool,
    };
  });
  Object.assign(report, data);

  // Every baked footprint, read off the GPU and written as one image (dark where the body covers).
  const slots = data.buckets.map((b) => ({ slot: b.slot, key: b.key }));
  if (slots.length) {
    const raw = await page.evaluate((list) => {
      const renderSys = window.SF.registry.get('render');
      const fm = window.SF.state.render.floorMarks;
      const target = fm.baker.target;
      const size = 128;
      return list.map((item) => {
        if (item.slot < 0) return null;
        const out = new Uint8Array(size * size * 4);
        renderSys.renderer.readRenderTargetPixels(target, (item.slot % 8) * size, Math.floor(item.slot / 8) * size, size, size, out);
        return Array.from(out);
      });
    }, slots);
    const cols = Math.min(5, slots.length);
    const rows = Math.ceil(slots.length / cols);
    const K = 2;
    const img = new PNG({ width: cols * 128 * K, height: rows * 128 * K });
    for (let i = 0; i < img.data.length; i += 4) { img.data[i] = 236; img.data[i + 1] = 239; img.data[i + 2] = 243; img.data[i + 3] = 255; }
    slots.forEach((item, index) => {
      const bytes = raw[index];
      if (!bytes) return;
      const ox = (index % cols) * 128 * K;
      const oy = Math.floor(index / cols) * 128 * K;
      for (let y = 0; y < 128 * K; y++) {
        // Render-target rows run bottom-up; flip the image so +z is at the bottom.
        const sy = 127 - Math.floor(y / K);
        for (let x = 0; x < 128 * K; x++) {
          const v = bytes[(sy * 128 + Math.floor(x / K)) * 4];
          const di = ((oy + y) * img.width + (ox + x)) * 4;
          img.data[di] = 255 - v; img.data[di + 1] = 255 - v; img.data[di + 2] = 255 - v; img.data[di + 3] = 255;
        }
      }
    });
    writeFileSync(path.join(OUT, 'footprints.png'), PNG.sync.write(img));
    report.footprintSlots = slots;
  }

  writeFileSync(path.join(OUT, 'scene-census.json'), `${JSON.stringify(report, null, 1)}\n`);
  console.log('[census] gpu:', data.gpu);
  console.log('[census] stats:', JSON.stringify(data.stats));
  console.log('[census] slow frames (> 1.2 ms):', JSON.stringify(data.slowFrames));
  for (const b of data.bound) console.log(`[census] bound without a mesh: ${JSON.stringify(b)}`);
  console.log('[census] verdict counts:', JSON.stringify(data.verdictCounts, null, 0));
  for (const row of data.rows) {
    const m = row.model;
    console.log(`[census] ${row.key} x${data.verdictCounts[row.key]}: radius=${row.radius} size=${row.size} y=${row.y} dyn=${row.physicsDynamic} caster=${row.caster} dataFlags=${JSON.stringify(row.dataFlags)}`);
    console.log(`      mesh: ${m ? `leaves=${m.leafCount} solid=${m.solidCount} solidVisible=${m.solidVisible} pose=${m.poseNodeType}(${m.poseNodeName}) poseIsRoot=${m.poseIsRoot} poseScale=${JSON.stringify(m.poseScale)} rootUd=${m.rootUdKeys.join('/')} hullUd=${m.hullUdKeys.join('/')}` : 'none'}`);
    if (m && m.wideSolidLeaves.length) console.log(`      WIDE solid leaves: ${JSON.stringify(m.wideSolidLeaves)}`);
    if (m) m.leaves.slice(0, 18).forEach((leaf) => {
      console.log(`      ${leaf.worldVisible || leaf.poolLeafVisible ? ' ' : 'x'}${leaf.visible ? 'V' : '-'}${leaf.poolLeafVisible ? 'P' : '-'}${leaf.isMesh ? 'm' : '-'}${leaf.proxy ? 'x' : '-'} d${leaf.depth} ${leaf.type} "${leaf.name}" tris=${leaf.tris} cpu=${leaf.cpuArray} box=${leaf.hasBox} sph=${leaf.hasSphere} size=${JSON.stringify(leaf.size)} scale=${JSON.stringify(leaf.worldScale)} rel=${JSON.stringify(leaf.rel)} mat=${JSON.stringify(leaf.material)}`);
    });
  }
  console.log('[census] buckets:');
  for (const b of data.buckets) console.log(`      ${JSON.stringify(b)}`);
  console.log('[census] pool:', JSON.stringify(data.pool));
  console.log('[census] errors:', JSON.stringify(report.errors.slice(0, 8)));
} finally {
  await browser.close().catch(() => {});
  await ownedServer.close().catch(() => {});
}
