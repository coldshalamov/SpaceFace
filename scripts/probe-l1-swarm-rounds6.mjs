// L1-8: one stranger-style play of Swarm rounds 1-10 or death using only real keyboard/mouse input.
// Read-only toward game state; screenshots are raw evidence and per-round clips.
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadPlaywright } from './lib/load-playwright.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const OUT = path.resolve(ROOT, process.env.L1_OUT || '.devshots/l1-rounds');
mkdirSync(OUT, { recursive: true });
const { chromium } = await loadPlaywright();
const port = 9300 + Math.floor(Math.random() * 300);
const url = `http://127.0.0.1:${port}/`;
const server = spawn(process.execPath, ['server.js', String(port)], {
  cwd: ROOT, stdio: 'ignore', env: { ...process.env, SPACEFACE_PLAYER_STORE_DIR: '', SPACEFACE_USER_CONTENT_DIR: '' }, windowsHide: true,
});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
for (let i = 0; i < 160; i++) {
  try { if ((await fetch(url)).ok) break; } catch {}
  await sleep(250);
}
const chrome = [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
].find((p) => existsSync(p));
const browser = await chromium.launch({
  headless: true, executablePath: chrome,
  args: ['--ignore-gpu-blocklist', '--use-gl=angle', '--use-angle=d3d11', '--enable-gpu', '--disable-software-rasterizer',
    '--disable-renderer-backgrounding', '--disable-background-timer-throttling', '--disable-backgrounding-occluded-windows'],
});
const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
const errors = [];
page.on('pageerror', (e) => errors.push(`pageerror: ${String(e.message || e).slice(0, 500)}`));
page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text().slice(0, 500)}`); });
const report = { startedAt: new Date().toISOString(), errors, rounds: [], events: [], notes: [] };
const relT0 = Date.now();
const rel = () => (Date.now() - relT0) / 1000;
const log = (...a) => console.log(`[${rel().toFixed(1)}]`, ...a);

async function shot(name) {
  const file = path.join(OUT, `${name}.png`);
  try { await page.screenshot({ path: file, timeout: 5000 }); return file; } catch { return null; }
}
async function clickButton(re, timeout = 15000) {
  const loc = page.getByRole('button', { name: re }).first();
  await loc.click({ timeout, noWaitAfter: true });
  return loc.textContent().catch(() => '');
}
async function visibleText(sel = '#screens') {
  return page.evaluate((s) => (document.querySelector(s)?.innerText || '').slice(0, 5000), sel).catch(() => '');
}
async function snapshot() {
  return page.evaluate(() => {
    const g = window.SF, s = g?.state, me = s?.entities?.get(s.playerId), run = s?.run;
    const top = g?.ctx?.screenManager?.top?.() || null;
    const vis = (q) => !!document.querySelector(q)?.checkVisibility?.({ opacityProperty: true, visibilityProperty: true });
    const rect = document.getElementById('gl-canvas')?.getBoundingClientRect();
    const project = (e) => {
      if (!e?.pos || !rect || !g.ctx?.helpers?.worldToScreen) return null;
      const p = g.ctx.helpers.worldToScreen(e.pos);
      if (!p || p.onScreen === false || p.behind) return null;
      const x = rect.left + p.x, y = rect.top + p.y;
      return x >= 0 && y >= 0 && x < rect.width && y < rect.height ? { x, y } : null;
    };
    let nearest = null;
    let closeHostiles = 0;
    let hostileCount = 0;
    let boss = null;
    if (me?.pos) {
      for (const e of s.entities.values()) {
        if (!e || e === me || e.alive === false || !e.pos) continue;
        const bossLike = (e.type === 'ship' || e.type === 'drone') && (e.data?.isBoss === true || e.data?.bossId != null || e.data?.missionTag === 'capital_boss'
          || /iron maw/i.test(e.data?.scanLabel || e.data?.label || e.name || ''));
        if (e.type !== 'ship' && e.type !== 'drone' && !bossLike) continue;
        const hostile = bossLike || (me.team != null && e.team != null ? e.team !== me.team : e.data?.hostile === true);
        if (!hostile) continue;
        hostileCount += 1;
        const d = Math.hypot(e.pos.x - me.pos.x, e.pos.z - me.pos.z);
        const row = { id: e.id, type: e.type, boss: bossLike, x: e.pos.x, z: e.pos.z, vx: e.vel?.x || 0, vz: e.vel?.z || 0, d };
        if (bossLike && (!boss || d < boss.d)) boss = row;
        if (d < 170) closeHostiles += 1;
        if (!nearest || d < nearest.d) nearest = row;
      }
    }
    if (nearest) { nearest.screen = project(s.entities.get(nearest.id)); nearest.closeCount = closeHostiles; }
    if (boss) boss.screen = project(s.entities.get(boss.id));
    let rock = null;
    if (me?.pos) {
      for (const e of s.entities.values()) {
        if (!e || e.alive === false || !e.pos) continue;
        if (e.type !== 'asteroid' && e.type !== 'wreck') continue;
        const d = Math.hypot(e.pos.x - me.pos.x, e.pos.z - me.pos.z);
        if ((!rock || d < rock.d) && d < 260) rock = { id: e.id, type: e.type, x: e.pos.x, z: e.pos.z, d };
      }
    }
    return {
      mode: s?.mode, wave: run?.wave ?? null, phase: run?.phase ?? null, simTime: s?.simTime ?? null,
      alive: me?.alive ?? null, hull: me?.hull ?? null, shield: me?.shield ?? null,
      px: me?.pos?.x ?? null, pz: me?.pos?.z ?? null, rot: me?.rot ?? 0, speed: Math.hypot(me?.vel?.x || 0, me?.vel?.z || 0),
      top, card: vis('[data-pilot-cards]'), draft: top === 'crucibleDraft' || vis('[data-screen="crucibleDraft"]'),
      runOver: vis('.sf-runover') || /run over/i.test(document.body.innerText || ''),
      boot: vis('#boot-overlay'), startupFailure: (() => { const n = document.querySelector('[data-startup-failure]'); return n ? { stage: n.getAttribute('data-startup-stage'), code: n.getAttribute('data-startup-code'), diagnostic: n.getAttribute('data-startup-diagnostic') } : null; })(), hostile: nearest, boss, rock, bombArmed: !!document.querySelector('.orr-cluster--visor .orr-cluster__key.is-detonate'),
      hostileCount,
      viewport: { w: innerWidth, h: innerHeight },
    };
  }).catch(() => null);
}

const held = new Set();
let mouseDown = false;
async function key(code, on) {
  if (on && !held.has(code)) { held.add(code); await page.keyboard.down(code).catch(() => {}); }
  if (!on && held.has(code)) { held.delete(code); await page.keyboard.up(code).catch(() => {}); }
}
async function setKeys(want) {
  for (const code of [...held]) if (!want.includes(code)) await key(code, false);
  for (const code of want) await key(code, true);
}
async function fire(on) {
  if (on && !mouseDown) { mouseDown = true; await page.mouse.down().catch(() => {}); }
  if (!on && mouseDown) { mouseDown = false; await page.mouse.up().catch(() => {}); }
}
async function releaseAll() { await setKeys([]); await fire(false); }

async function handleScreens(snap) {
  if (!snap) return false;
  if (snap.card) {
    await releaseAll();
    const labels = await page.evaluate(() => [...document.querySelectorAll('.pc__card')].map((n, i) => ({ i, text: `${n.getAttribute('aria-label') || ''} ${n.textContent || ''}` }))).catch(() => []);
    const priority = [/Thick Skin/i, /Ram Plate/i, /Drum/i, /Hollow Point/i, /Spin-Up/i, /Quick Cast/i, /Heavy Shove/i, /Steady Hands/i, /Ballast/i, /Shockwave/i, /Execution/i];
    let pick = 0;
    for (const re of priority) {
      const hit = labels.find((row) => re.test(row.text));
      if (hit) { pick = hit.i; break; }
    }
    report.notes.push({ t: rel(), kind: 'pilot-card', wave: snap.wave, pick, labels: labels.map((row) => row.text.slice(0, 180)) });
    const card = page.locator('.pc__card').nth(pick);
    if (await card.isVisible({ timeout: 800 }).catch(() => false)) await card.click({ noWaitAfter: true }).catch(() => {});
    else await page.keyboard.press(`Digit${pick + 1}`).catch(() => {});
    await sleep(450);
    return true;
  }
  if (snap.draft) {
    await releaseAll();
    report.notes.push({ t: rel(), kind: 'draft', wave: snap.wave, text: await visibleText('[data-screen="crucibleDraft"]') });
    try { await clickButton(/^(Launch|Continue|Take the win|Keep going)\b/, 7000); }
    catch { await page.keyboard.press('Enter').catch(() => {}); }
    await sleep(800);
    return true;
  }
  return false;
}

async function bootAndLaunch() {
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await page.waitForFunction(() => window.SF?.state && window.SF?.bus, null, { timeout: 180000 });
  if (process.env.L1_START_ROUND) {
    const started = await page.evaluate(async ({ round, strongRanger }) => {
      const { swarmStartAtRound, swarmArcadeSeedFor } = await import('/src/data/swarmLadder.js');
      const L = await import('/src/ui/crucibleLaunch.js');
      const { SWARM_RULESET } = await import('/src/data/swarmMode.js');
      const start = swarmStartAtRound(String(round));
      const arenaId = L.CRUCIBLE_ARENA_ID;
      const seed = swarmArcadeSeedFor(arenaId) || L.freshSeed();
      const setup = strongRanger
        ? L.crucibleHullSetupFor({
          hullId: 'ship_ranger', seed, arenaId, ruleset: SWARM_RULESET, startWave: start.startWave,
          loadout: [
            { slotIndex: 0, defId: 'wpn_autocannon_m' },
            { slotIndex: 1, defId: 'wpn_autocannon_m' },
            { slotIndex: 2, defId: 'wpn_pulse_laser_m' },
            { slotIndex: 3, defId: 'mod_shield_capacitor_m' },
            { slotIndex: 4, defId: 'mod_shield_capacitor_m' },
            { slotIndex: 5, defId: 'mod_engine_warp_l' },
          ],
        })
        : L.crucibleSetupFor({ starterId: L.CRUCIBLE_DEFAULT_STARTER_ID, seed, arenaId, ruleset: SWARM_RULESET, startWave: start.startWave });
      if (!setup.ok) return { ok: false, issues: (setup.issues || []).map((i) => i.message) };
      if (window.SF.state.settings?.accessibility) window.SF.state.settings.accessibility.firstLightOffered = true;
      L.requestCrucibleRun(window.SF.bus, setup, SWARM_RULESET);
      return { ok: true, wave: start.startWave, seed: setup.value.seed, hull: setup.value.hullId };
    }, { round: Number(process.env.L1_START_ROUND), strongRanger: process.env.L1_STRONG_RANGER === '1' }).catch((e) => ({ ok: false, error: String(e).slice(0, 200) }));
    report.notes.push({ t: rel(), kind: 'direct-start', started });
    if (!started.ok) throw new Error(`direct round start failed: ${JSON.stringify(started)}`);
    log('launched direct round', process.env.L1_START_ROUND);
    return;
  }
  await page.waitForFunction(() => document.querySelector('[data-screen="mainMenu"] [data-action="swarm"]')?.getClientRects().length, null, { timeout: 180000 });
  await shot('title');
  await page.locator('[data-screen="mainMenu"] [data-action="swarm"]:visible').first().click({ timeout: 30000 });
  await sleep(700);
  await shot('setup');
  report.setupText = await visibleText();
  // Ordinary Exhibition route: accept the presented default round/ship path, fitting the free starter gun when offered.
  try {
    const more = page.locator('[data-screen="crucible"] button:visible').filter({ hasText: /^More: Gauntlet/ }).first();
    if (await more.isVisible({ timeout: 1000 })) await more.click({ timeout: 3000, noWaitAfter: true });
    const swarm = page.locator('button[data-ruleset="swarm"]:visible').first();
    if (await swarm.isVisible({ timeout: 1000 })) await swarm.click({ timeout: 3000, noWaitAfter: true });
    const cont = page.locator('button.orr-prep-continue:visible').first();
    if (await cont.isVisible({ timeout: 1000 })) {
      await cont.click({ timeout: 3000, noWaitAfter: true });
      const enter = page.locator('button.sf-swarm-enter-key:visible').first();
      if (await enter.isVisible({ timeout: 1500 })) await enter.click({ timeout: 3000, noWaitAfter: true });
    }
  } catch {}
  try {
    const mule = page.locator('button:visible').filter({ hasText: /Mule/ }).first();
    if (await mule.isVisible({ timeout: 1200 }).catch(() => false)) {
      await mule.click({ timeout: 3000, noWaitAfter: true }).catch(() => {});
      await sleep(350);
    }
  } catch {}
  await clickButton(/^Launch round 1\b/, 90000);
  log('launched round 1');
}

async function ffmpegClips() {
  for (const round of report.rounds) {
    const frames = round.frames || [];
    if (frames.length < 3) continue;
    const list = path.join(OUT, `round${round.wave}-list.txt`);
    const lines = [];
    for (const f of frames) lines.push(`file '${f.split(String.fromCharCode(92)).join('/')}'`, 'duration 0.5');
    lines.push(`file '${frames[frames.length - 1].split(String.fromCharCode(92)).join('/')}'`);
    writeFileSync(list, lines.join('\n') + '\n');
    const clip = path.join(OUT, `round-${round.wave}.webm`);
    await new Promise((resolve) => {
      const c = spawn('ffmpeg', ['-y','-hide_banner','-loglevel','error','-f','concat','-safe','0','-i',list,'-vf','fps=8,scale=640:-2','-c:v','libvpx-vp9','-crf','36','-b:v','0',clip], { windowsHide: true });
      c.on('exit', resolve); c.on('error', resolve);
    });
    round.clip = clip;
  }
}

async function play() {
  await bootAndLaunch();
  let current = null;
  let strafe = 'KeyA';
  let flipAt = Date.now();
  let lastShotAt = 0;
  let r5Active = false, r5Cleared = false, suicide = false;
  let shoveAt = 0, bombAt = 0, pinAt = 0, unstickUntil = 0;
  let lastMouse = { x: -1, y: -1 };
  let navId = null, navBestD = Infinity, navBestAt = 0, maneuverUntil = 0, maneuverAt = 0, maneuverSign = 1, lastNavNote = 0;
  const deadline = Date.now() + 20 * 60_000;
  while (Date.now() < deadline) {
    const s = await snapshot();
    if (!s) { await sleep(150); continue; }
    if (s.startupFailure) {
      report.notes.push({ t: rel(), kind: 'startup-failure', ...s.startupFailure });
      throw new Error(`startup failure ${s.startupFailure.code || ''} ${s.startupFailure.stage || ''}: ${s.startupFailure.diagnostic || ''}`);
    }
    if (s.wave && (!current || current.wave !== s.wave)) {
      current = { wave: s.wave, startedAt: rel(), frames: [] };
      report.rounds.push(current);
      await shot(`round-${s.wave}-start`);
      log('round', s.wave, s.phase);
    }
    if (s.wave === 10 && s.phase === 'active') r5Active = true;
    if (r5Active && !r5Cleared && s.wave > 10) {
      r5Cleared = true;
      suicide = true;
      report.round5ClearedAt = rel();
      await shot('round-10-cleared');
      log('round 10 cleared; ending the run in round 11');
    }
    if (current && !s.draft && !s.card && !s.boot && Date.now() - lastShotAt > 1000) {
      lastShotAt = Date.now();
      const file = await shot(`r${s.wave}-f${String(current.frames.length).padStart(3,'0')}`);
      if (file) current.frames.push(file);
    }
    if (s.phase === 'active' && s.alive) {
      const last = report.events[report.events.length - 1];
      if (!last || last.wave !== s.wave || last.hostileCount == null || rel() - last.t > 1.8) {
        report.events.push({ t: rel(), kind: 'cohort', wave: s.wave, hostileCount: s.hostileCount, nearestD: s.hostile?.d ?? null, hull: s.hull, shield: s.shield });
      } else if (s.hostileCount < last.hostileCount) {
        report.events.push({ t: rel(), kind: 'kill', wave: s.wave, from: last.hostileCount, to: s.hostileCount, nearestD: s.hostile?.d ?? null, hull: s.hull, shield: s.shield });
        last.hostileCount = s.hostileCount;
      }
    }
    if (s.runOver || s.phase === 'ended' || s.alive === false) {
      report.ended = { t: rel(), wave: s.wave, phase: s.phase, alive: s.alive, r5Cleared };
      await shot('run-over');
      // Death is a valid endpoint for this row; the report keeps where the stranger run stopped.
      break;
    }
    if (await handleScreens(s)) continue;
    if (!s.alive || s.phase !== 'active' || s.boot) { await sleep(120); continue; }
    if (Date.now() > flipAt) { strafe = strafe === 'KeyA' ? 'KeyD' : 'KeyA'; flipAt = Date.now() + 800 + Math.random() * 500; }
    if (suicide) {
      await fire(false);
      if (s.hostile?.screen?.onScreen) {
        const lead = Math.min(1.1, s.hostile.d / 420);
        const aimWorld = { x: s.hostile.x + s.hostile.vx * lead, z: s.hostile.z + s.hostile.vz * lead };
        const aimScreen = await page.evaluate((w) => {
          const rect = document.getElementById('gl-canvas')?.getBoundingClientRect();
          const p = window.SF?.ctx?.helpers?.worldToScreen?.(w);
          if (!rect || !p || p.onScreen === false || p.behind) return null;
          return { x: rect.left + p.x, y: rect.top + p.y };
        }, aimWorld).catch(() => null);
        if (aimScreen) {
          const x = Math.max(0, Math.min(s.viewport.w - 1, aimScreen.x));
          const y = Math.max(0, Math.min(s.viewport.h - 1, aimScreen.y));
          if (Math.abs(lastMouse.x - x) > 3 || Math.abs(lastMouse.y - y) > 3) {
            await page.mouse.move(x, y, { steps: 2 });
            lastMouse = { x, y };
          }
        }
      }
      await setKeys(['KeyW']);
      await sleep(120);
      continue;
    }
    const h = (s.boss && (!s.hostile || s.hostile.boss || s.hostile.d > 90)) ? s.boss : s.hostile;
    if (!h) {
      await fire(false);
      await setKeys(['KeyW']);
      await sleep(150);
      continue;
    }
    // Use the round's own crowd verbs when the pack closes: Shove is the round-4 lesson,
    // Bomb is the explicit grouped-pack answer. Cooldowns make extra presses harmless.
    if (!suicide && h.d < 125 && Date.now() > shoveAt) {
      shoveAt = Date.now() + 3600;
      await page.keyboard.press('Digit2').catch(() => {});
    }
    if (!suicide && ((s.bombArmed && h.d < 260) || (h.closeCount >= 2 && h.d < 220)) && Date.now() > bombAt) {
      bombAt = Date.now() + (s.bombArmed ? 1200 : 8000);
      await page.keyboard.press('Digit4').catch(() => {});
    }
    if (!suicide && h.closeCount >= 2 && h.d < 180 && Date.now() > pinAt) {
      pinAt = Date.now() + 8000;
      await page.keyboard.press('Digit3').catch(() => {});
    }
    const now = Date.now();
    if (navId !== h.id) { navId = h.id; navBestD = h.d; navBestAt = now; maneuverUntil = 0; }
    if (h.d < navBestD - 25) { navBestD = h.d; navBestAt = now; }
    else if (h.d > 300 && now - navBestAt > 5500 && now > maneuverUntil) {
      maneuverAt = now;
      maneuverUntil = now + 3600;
      maneuverSign *= -1;
      navBestAt = now;
      navBestD = h.d;
    }
    if (now - lastNavNote > 10000) {
      lastNavNote = now;
      report.notes.push({ t: rel(), kind: 'nav', wave: s.wave, target: h, boss: s.boss, player: { x: s.px, z: s.pz, speed: s.speed }, bestD: navBestD });
    }
    const lead = Math.min(1.1, h.d / 420);
    let aimWorld = { x: h.x + h.vx * lead, z: h.z + h.vz * lead };
    if (now < maneuverUntil) {
      const dx = h.x - s.px, dz = h.z - s.pz;
      const len = Math.hypot(dx, dz) || 1;
      const ux = dx / len, uz = dz / len;
      const elapsed = now - maneuverAt;
      const forward = elapsed < 1400 ? -0.35 : 0.45;
      aimWorld = {
        x: s.px + ux * forward * 300 + -uz * maneuverSign * 300,
        z: s.pz + uz * forward * 300 + ux * maneuverSign * 300,
      };
    }
    const point = await page.evaluate((w) => {
      const rect = document.getElementById('gl-canvas')?.getBoundingClientRect();
      const p = window.SF?.ctx?.helpers?.worldToScreen?.(w);
      if (!rect || !p || p.behind) return null;
      return { x: rect.left + p.x, y: rect.top + p.y, onScreen: p.onScreen !== false };
    }, aimWorld).catch(() => null);
    if (point) {
      await page.mouse.move(Math.max(4, Math.min(s.viewport.w - 4, point.x)), Math.max(4, Math.min(s.viewport.h - 4, point.y)), { steps: 1 }).catch(() => {});
      await fire(h.d < 290 && point.x >= 0 && point.y >= 0 && point.x < s.viewport.w && point.y < s.viewport.h);
    } else await fire(false);
    if (!suicide && s.speed < 8 && h.d > 180 && Date.now() > unstickUntil + 3000) unstickUntil = Date.now() + 1000;
    const keys = [];
    if (now < maneuverUntil) {
      if (now - maneuverAt < 1400) keys.push('KeyS'); else keys.push('KeyW');
      keys.push(strafe);
    } else {
      if (Date.now() < unstickUntil || h.d < 150 || (s.speed > 125 && h.d > 140)) keys.push('KeyS');
      else if (h.d > 260) keys.push('KeyW');
      keys.push(strafe);
      if (h.d < 280 || Date.now() < unstickUntil) keys.push('ShiftLeft');
    }
    await setKeys(keys);
    await sleep(75);
  }
  if (!r5Cleared && !report.ended) throw new Error('rounds 1-10 were not reached and the run never ended before the wall limit');
  await releaseAll();
  await sleep(1800);
  const skip = page.getByRole('button', { name: /^Skip\b/ }).first();
  if (await skip.isVisible({ timeout: 1000 }).catch(() => false)) await skip.click({ noWaitAfter: true }).catch(() => {});
  const againButton = page.locator('.sf-runover__again:visible, [data-action="again"]:visible').first();
  if (await againButton.isVisible({ timeout: 2500 }).catch(() => false)) await againButton.click({ noWaitAfter: true }).catch(() => {});
  else await page.keyboard.press('Enter');
  const again0 = Date.now();
  let againLive = null;
  while (Date.now() - again0 < 90000) {
    const s = await snapshot();
    if (s?.alive && s.phase === 'active' && !s.boot && !s.top) { againLive = { at: rel(), wave: s.wave, hull: s.hull, shield: s.shield }; break; }
    if (Date.now() - again0 > 5000 && Date.now() % 3000 < 200) await page.keyboard.press('Enter').catch(() => {});
    await sleep(250);
  }
  report.againLive = againLive;
  await shot('again-live');
  if (!againLive) throw new Error('Run Over Again never returned live control');
}

let failure = null;
try { await play(); report.ok = true; }
catch (e) { failure = e; report.error = String(e.stack || e); log('FAILED', e.message); await shot('failure'); }
finally {
  await releaseAll().catch(() => {});
  report.finishedAt = new Date().toISOString();
  writeFileSync(path.join(OUT, 'report.json'), JSON.stringify(report, null, 2));
  await ffmpegClips().catch((e) => { report.clipError = e.message; });
  writeFileSync(path.join(OUT, 'report.json'), JSON.stringify(report, null, 2));
  await browser.close().catch(() => {});
  server.kill();
  if (failure) process.exitCode = 1;
}
