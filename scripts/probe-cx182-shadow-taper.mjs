#!/usr/bin/env node
/**
 * CX-182 — the laid shadow's fade, measured on the live game.
 *
 * Finds the shadow that stands on the brightest patch of floor in view, brings the (frozen) camera
 * twice as close, photographs it, and reads the darkness along the shadow from under the body to
 * past its tip. The table says 55% at the body, falling to nothing at the tip.
 *
 *   node scripts/fleet/game-lock.mjs run -- node scripts/probe-cx182-shadow-taper.mjs
 *
 * Writes .devshots/codex/CX-182/09-shadow-taper.png and taper.json.
 */
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PNG } from 'pngjs';

import { requireGameLock } from './lib/gameLockOwnership.mjs';
import { loadPlaywright } from './lib/load-playwright.mjs';
import { acquireVisualProbeServer } from './lib/visualProbeServer.mjs';
import { bootToMenu } from './player-truth/routes.mjs';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
requireGameLock('node scripts/fleet/game-lock.mjs run -- node scripts/probe-cx182-shadow-taper.mjs');
const OUT = path.join(ROOT, '.devshots', 'codex', 'CX-182');
mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const log = (message) => console.log(`[taper] ${message}`);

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
  args: ['--ignore-gpu-blocklist', '--enable-webgl', '--disable-background-timer-throttling', '--disable-renderer-backgrounding'],
});
const report = { errors: [] };
const r3 = (v) => (Number.isFinite(v) ? Math.round(v * 1000) / 1000 : null);

try {
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
  const page = await context.newPage();
  page.on('pageerror', (e) => report.errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') report.errors.push(`console.error: ${m.text()}`); });
  await page.addInitScript(() => { try { sessionStorage.setItem('sf.cinematicSeen', '1'); } catch (_) {} });
  await bootToMenu(page, ownedServer.baseUrl, (n, ok, d) => log(`${ok ? 'ok' : 'XX'} ${n}: ${d}`));
  await page.locator('[data-screen="mainMenu"] [data-action="swarm"]').first().click({ timeout: 60_000 });
  await page.getByRole('button', { name: 'Launch round 1', exact: true }).click({ timeout: 60_000 });

  const waitStart = Date.now();
  const dismiss = async () => {
    const draft = page.locator('[data-screen="crucibleDraft"]');
    if (await draft.count() > 0 && await draft.first().isVisible().catch(() => false)) {
      const button = draft.locator('button:visible').filter({ hasText: /^(Launch|Continue|Next|Take the win|Keep going)\b/ }).first();
      if (await button.count() > 0) await button.click({ timeout: 3000 }).catch(() => {});
      else await page.keyboard.press('Enter').catch(() => {});
      await sleep(900);
    }
  };
  for (;;) {
    const diag = await page.evaluate(() => {
      const st = window.SF?.state;
      const fm = st?.render?.floorMarks;
      return { mode: st?.mode, active: fm?.stats.active, bodies: fm?.stats.shadowBodies, kinds: fm?.stats.shadowKinds };
    }).catch(() => null);
    await dismiss();
    if (diag && diag.mode === 'flight' && diag.active === true && diag.bodies > 0 && diag.kinds >= 4) break;
    if (Date.now() - waitStart > 280_000) throw new Error(`timed out: ${JSON.stringify(diag)}`);
    await sleep(700);
  }
  await sleep(3000);
  await dismiss();

  // Freeze the camera: Three composes its matrix from position.x and the quaternion's private fields.
  const base = await page.evaluate(() => {
    const sf = window.SF;
    const state = sf.state;
    const renderSys = sf.registry.get('render');
    const cam = renderSys.cam.obj;
    const pose = { x: cam.position.x, y: cam.position.y, z: cam.position.z, qx: cam.quaternion.x, qy: cam.quaternion.y, qz: cam.quaternion.z, qw: cam.quaternion.w };
    const forward = cam.position.clone().set(0, 0, -1).applyQuaternion(cam.quaternion);
    const basePose = { ...pose, fx: pose.x + forward.x * (-pose.y / forward.y), fz: pose.z + forward.z * (-pose.y / forward.y) };
    window.__TAPER__ = { pose, basePose, renderSys, cam };
    const pin = (object, key, get) => Object.defineProperty(object, key, { get, set() {}, configurable: true, enumerable: true });
    const origin = () => renderSys._frameMembrane?.origin || { x: 0, z: 0 };
    pin(cam.position, 'x', () => window.__TAPER__.pose.x - origin().x);
    pin(cam.position, 'y', () => window.__TAPER__.pose.y);
    pin(cam.position, 'z', () => window.__TAPER__.pose.z - origin().z);
    pin(cam.quaternion, '_x', () => window.__TAPER__.pose.qx);
    pin(cam.quaternion, '_y', () => window.__TAPER__.pose.qy);
    pin(cam.quaternion, '_z', () => window.__TAPER__.pose.qz);
    pin(cam.quaternion, '_w', () => window.__TAPER__.pose.qw);
    cam.updateMatrixWorld(true);
    return { pose, basePose };
  }).catch((error) => ({ error: String(error) }));
  if (base.error) throw base.error;

  await page.evaluate(() => {
    const state = window.SF.state;
    const settle = () => {
      const player = state.entities.get(state.playerId);
      if (!player) return;
      if (!player.flags) player.flags = {};
      player.flags.invuln = true;
      player.hullMax = Math.max(Number(player.hullMax) || 0, 100000);
      player.hull = player.hullMax;
    };
    settle();
    window.__TAPER_KEEPALIVE__ = setInterval(settle, 250);
    const style = document.createElement('style');
    style.textContent = '#ui-root{visibility:hidden!important}';
    document.head.appendChild(style);
  });

  // Every shadow on the deck, decoded (where its body sits, where its shadow runs), installed in
  // the page together with a grab: one animation frame, after the game has drawn it, giving the
  // canvas as presented and the shadows that same frame drew. A screenshot takes long enough for
  // a ship to move, which would put the numbers and the photograph on different frames.
  await page.evaluate(() => {
    const c = window.__TAPER__;
    c.list = () => {
      const renderSys = c.renderSys;
      const fm = window.SF.state.render.floorMarks;
      const origin = renderSys._frameMembrane?.origin || { x: 0, z: 0 };
      const floorY = fm.marksMaterial.uniforms.uFloorY.value;
      const project = (x, z) => {
        const v = c.cam.position.clone().set(x - origin.x, floorY, z - origin.z).project(c.cam);
        return { x: (v.x * 0.5 + 0.5) * window.innerWidth, y: (-v.y * 0.5 + 0.5) * window.innerHeight, inFront: v.z < 1 };
      };
      const out = [];
      for (const bucket of fm.bucketList) {
        const a = bucket.mesh.instanceMatrix.array;
        for (let i = 0; i < bucket.count; i++) {
          const o = i * 16;
          const sweepX = a[o + 4];
          const sweepZ = a[o + 5];
          const extX = 1 + Math.abs(sweepX) + 2 * a[o + 7];
          const extZ = 1 + Math.abs(sweepZ) + 2 * a[o + 7];
          // The tile's axes in world (x, z), exactly as the vertex shader uses them: the quad spans
          // `ext` tile units along each, and a copy of the footprint at `t` of the sweep sits at the
          // quad centre plus (t - 0.5) of the world sweep.
          const b0x = a[o];
          const b0z = a[o + 2];
          const b2x = a[o + 8];
          const b2z = a[o + 10];
          const wx = (b0x * sweepX) / extX + (b2x * sweepZ) / extZ;
          const wz = (b0z * sweepX) / extX + (b2z * sweepZ) / extZ;
          const len = Math.hypot(wx, wz);
          // The footprint's own half-extents in world units.
          const halfLen = Math.hypot(b0x, b0z) / (2 * extX);
          const halfWid = Math.hypot(b2x, b2z) / (2 * extZ);
          // Quad centre is the footprint centre plus half the sweep.
          const cx = a[o + 12] + origin.x;
          const cz = a[o + 14] + origin.z;
          const bodyX = cx - wx * 0.5;
          const bodyZ = cz - wz * 0.5;
          const dirX = len > 1e-6 ? wx / len : 1;
          const dirZ = len > 1e-6 ? wz / len : 0;
          const at = (along, across) => project(bodyX + dirX * along - dirZ * across, bodyZ + dirZ * along + dirX * across);
          out.push({
            key: bucket.key, strength: a[o + 11], span: a[o + 15], len,
            bodyWorld: { x: bodyX, z: bodyZ },
            midWorld: { x: bodyX + dirX * len * 0.5, z: bodyZ + dirZ * len * 0.5 },
            body: at(0, 0), tip: at(len, 0), lightSide: at(-(halfLen + 20), 0), side: at(len * 0.5, Math.max(halfWid, 8) + 14), side2: at(len * 0.5, -(Math.max(halfWid, 8) + 14)),
            halfLen, halfWid,
          });
        }
      }
      return out;
    };
    c.grab = () => new Promise((resolve) => requestAnimationFrame(() => {
      try {
        resolve({ dataUrl: c.renderSys.renderer.domElement.toDataURL("image/png"), list: c.list() });
      } catch (error) { resolve({ error: String(error) }); }
    }));
  });

  /** This frame's photograph and its shadows, from one frame. */
  const grab = async () => {
    const held = await page.evaluate(() => window.__TAPER__.grab());
    if (held.error) throw new Error(held.error);
    const png = PNG.sync.read(Buffer.from(held.dataUrl.split(",")[1], "base64"));
    if (png.data[(360 * png.width + 640) * 4 + 3] === 0) {
      // The drawing buffer had already been handed on: fall back to the composited page.
      return { png: PNG.sync.read(await page.screenshot()), list: await page.evaluate(() => window.__TAPER__.list()) };
    }
    return { png, list: held.list };
  };

  const luminance = (png, point, radius = 6) => {
    let sum = 0;
    let n = 0;
    for (let y = Math.round(point.y) - radius; y <= Math.round(point.y) + radius; y++) {
      for (let x = Math.round(point.x) - radius; x <= Math.round(point.x) + radius; x++) {
        if (x < 0 || y < 0 || x >= png.width || y >= png.height) continue;
        const p = (y * png.width + x) * 4;
        sum += 0.2126 * png.data[p] + 0.7152 * png.data[p + 1] + 0.0722 * png.data[p + 2];
        n += 1;
      }
    }
    return n > 0 ? sum / n : 0;
  };

  // Diagnostics for the measurement itself: the camera has no roll (a body sits straight above
  // the point on the deck under it), and a shadow decode agrees with where its body stands.
  report.geometry = await page.evaluate(() => {
    const c = window.__TAPER__;
    const cam = c.cam;
    const right = cam.position.clone().set(1, 0, 0).applyQuaternion(cam.quaternion);
    const up = cam.position.clone().set(0, 1, 0).applyQuaternion(cam.quaternion);
    const state = window.SF.state;
    const player = state.entities.get(state.playerId);
    const kestrel = c.list().find((s) => s.span > 30);
    const origin = c.renderSys._frameMembrane?.origin || { x: 0, z: 0 };
    const project3 = (x, y, z) => {
      const v = cam.position.clone().set(x - origin.x, y, z - origin.z).project(cam);
      return [Math.round((v.x * 0.5 + 0.5) * window.innerWidth), Math.round((-v.y * 0.5 + 0.5) * window.innerHeight)];
    };
    return {
      camRight: [right.x, right.y, right.z].map((v) => Math.round(v * 1000) / 1000),
      camUp: [up.x, up.y, up.z].map((v) => Math.round(v * 1000) / 1000),
      camPose: Object.fromEntries(Object.entries(c.pose).map(([k, v]) => [k, Math.round(v * 100) / 100])),
      origin,
      playerPos: player && player.pos ? [Math.round(player.pos.x), Math.round(player.pos.y), Math.round(player.pos.z)] : null,
      playerAtFloor: player && player.pos ? project3(player.pos.x, -24, player.pos.z) : null,
      playerAtPlane: player && player.pos ? project3(player.pos.x, 0, player.pos.z) : null,
      kestrel: kestrel ? { bodyWorld: [Math.round(kestrel.bodyWorld.x), Math.round(kestrel.bodyWorld.z)], body: kestrel.body, tip: kestrel.tip, len: kestrel.len } : null,
      canvas: [c.renderSys.renderer.domElement.width, c.renderSys.renderer.domElement.height],
    };
  });
  log(`geometry: ${JSON.stringify(report.geometry)}`);
  const inView = (p) => p.x > 150 && p.x < 1130 && p.y > 190 && p.y < 570;
  /** This frame's shadows with the floor's brightness beside each, best first. */
  const survey = async () => {
    const held = await grab();
    const png = held.png;
    const list = held.list.filter((s) => s.len > 24 && s.body.inFront && s.tip.inFront && inView(s.body) && inView(s.tip));
    for (const s of list) {
      const around = [luminance(png, s.lightSide, 4), luminance(png, s.side, 4), luminance(png, s.side2, 4)];
      s.floor = (around[0] + around[1] + around[2]) / 3;
      // A deck that differs around the body (stripes, a seam, another shadow) cannot be read against.
      s.spread = (Math.max(...around) - Math.min(...around)) / Math.max(1, s.floor);
      s.score = s.floor * s.strength * s.len;
    }
    list.sort((a, b) => b.score - a.score);
    return { png, list };
  };

  // A shadow on floor that has some light in it. Bodies move, so after the camera comes closer
  // the same body is found again by the place it stood. Wait for the hall's stored light field
  // first: until it is live the seam runs on its lamp fallback, and this measures the real thing.
  const lightSource = () => page.evaluate(() => window.SF.state.render.floorMarks.stats.lightSource).catch(() => null);
  for (let attempt = 0; attempt < 40 && (await lightSource()) !== 'field'; attempt++) await sleep(500);
  report.lightSource = await lightSource();
  log(`light source: ${report.lightSource}`);
  let chosen = null;
  for (let attempt = 0; attempt < 60 && !chosen; attempt++) {
    await sleep(400);
    await dismiss();
    const { list } = await survey();
    if (list.length && list[0].floor > 55 && list[0].strength > 0.4 && list[0].spread < 0.3) chosen = list[0];
  }
  if (!chosen) throw new Error('no shadow on lit floor stayed in view');
  log(`chosen: ${chosen.key} on floor ${r3(chosen.floor)} (spread ${r3(chosen.spread)}), strength ${r3(chosen.strength)}, length ${r3(chosen.len)} WU`);
  report.candidates = [chosen];

  await page.evaluate(({ x, z }) => {
    const c = window.__TAPER__;
    const b = c.basePose;
    const zoom = 0.5;
    c.pose = { x: x + (b.x - b.fx) * zoom, y: b.y * zoom, z: z + (b.z - b.fz) * zoom, qx: b.qx, qy: b.qy, qz: b.qz, qw: b.qw };
    c.cam.updateMatrixWorld(true);
  }, chosen.midWorld);

  let best = null;
  for (let attempt = 0; attempt < 30 && !best; attempt++) {
    await sleep(160);
    const held = await survey();
    // The body that stood there, or another on lit floor close by.
    const near = held.list.filter((s) => s.floor > 55 && s.spread < 0.3
      && Math.hypot(s.bodyWorld.x - chosen.bodyWorld.x, s.bodyWorld.z - chosen.bodyWorld.z) < 120);
    if (near.length) best = { png: held.png, shadow: near[0], all: held.list.slice(0, 6) };
  }
  if (!best) throw new Error('the chosen shadow left the close view');
  const s = best.shadow;
  log(`close view: ${s.key} on floor ${r3(s.floor)} (spread ${r3(s.spread)}), strength ${r3(s.strength)}, length ${r3(s.len)} WU, span ${r3(s.span)} WU`);

  // Darkness along the shadow from before the body (f < 0) to past its tip (f > 1). Each sample
  // is read against the floor just beside it, so the deck's own mottling cancels out.
  const lerp = (p, q, f) => ({ x: p.x + (q.x - p.x) * f, y: p.y + (q.y - p.y) * f });
  const mid = lerp(s.body, s.tip, 0.5);
  const across = { x: (s.side.x - mid.x) * 1.35, y: (s.side.y - mid.y) * 1.35 };
  const steps = 36;
  const along = [];
  for (let i = 0; i <= steps; i++) {
    const f = -0.3 + (1.8 * i) / steps;
    const p = lerp(s.body, s.tip, f);
    const lum = luminance(best.png, p, 2);
    const beside = (luminance(best.png, { x: p.x + across.x, y: p.y + across.y }, 4)
      + luminance(best.png, { x: p.x - across.x, y: p.y - across.y }, 4)) / 2;
    along.push({ f: r3(f), x: Math.round(p.x), y: Math.round(p.y), lum: r3(lum), beside: r3(beside), darkness: beside > 0 ? r3(1 - lum / beside) : null });
  }

  // The close photograph, kept at 2x for the eye.
  const K = 2;
  const cropW = 420;
  const cropH = 300;
  const cx = (s.body.x + s.tip.x) / 2;
  const cy = (s.body.y + s.tip.y) / 2;
  const x0 = Math.max(0, Math.min(best.png.width - cropW, Math.round(cx - cropW / 2)));
  const y0 = Math.max(0, Math.min(best.png.height - cropH, Math.round(cy - cropH / 2)));
  const img = new PNG({ width: cropW * K, height: cropH * K });
  for (let y = 0; y < cropH * K; y++) {
    for (let x = 0; x < cropW * K; x++) {
      const si = ((y0 + Math.floor(y / K)) * best.png.width + (x0 + Math.floor(x / K))) * 4;
      const di = (y * img.width + x) * 4;
      img.data[di] = best.png.data[si];
      img.data[di + 1] = best.png.data[si + 1];
      img.data[di + 2] = best.png.data[si + 2];
      img.data[di + 3] = 255;
    }
  }
  // Mark the sampled line so the crop and the numbers can be read together.
  for (let i = 0; i < along.length; i++) {
    const p = along[i];
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const x = (p.x - x0) * K + dx;
        const y = (p.y - y0) * K + dy;
        if (x < 0 || y < 0 || x >= img.width || y >= img.height) continue;
        const di = (y * img.width + x) * 4;
        img.data[di] = p.darkness > 0.2 ? 255 : 120;
        img.data[di + 1] = p.darkness > 0.2 ? 40 : 200;
        img.data[di + 2] = 40;
      }
    }
  }
  writeFileSync(path.join(OUT, '09-shadow-taper.png'), PNG.sync.write(img));
  writeFileSync(path.join(OUT, '09-shadow-taper-full.png'), PNG.sync.write(best.png));

  report.shadow = {
    key: s.key, floor: r3(s.floor), strength: r3(s.strength), sweepLenWu: r3(s.len), spanWu: r3(s.span),
    expectedMaxDarkness: r3(0.55 * s.strength), crop: { x0, y0, cropW, cropH, K },
    othersInView: best.all.map((o) => ({ key: o.key, floor: r3(o.floor), strength: r3(o.strength), len: r3(o.len) })),
  };
  report.along = along;
  report.stats = await page.evaluate(() => ({ ...window.SF.state.render.floorMarks.stats }));
  writeFileSync(path.join(OUT, 'taper.json'), `${JSON.stringify(report, null, 1)}\n`);
  log(`shadow: ${JSON.stringify(report.shadow)}`);
  log('darkness along the shadow (f = 0 under the body, f = 1 at the tip), read against the floor beside it:');
  log(along.map((p) => `${p.f}:${p.darkness}`).join('  '));
  log(`stats: ${JSON.stringify(report.stats)}`);
  log(`errors: ${JSON.stringify(report.errors.slice(0, 6))}`);
} finally {
  await browser.close().catch(() => {});
  await ownedServer.close().catch(() => {});
}
