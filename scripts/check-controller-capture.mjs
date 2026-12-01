// check-controller-capture.mjs — CONTROLLER-1's one lock turn: a real boot, a fake standard pad,
// and Swarm round 1 + one Again played with the pad only. Frames are written out for the lead to
// look at; the script also prints the facts it can read (prompt device, the glyph on the power
// tiles, the screen stack) so a passing run is not mistaken for a look.
//
// Run: node scripts/fleet/game-lock.mjs run -- node scripts/check-controller-capture.mjs \
//        --out=.devshots/fleet/runs/CONTROLLER-1/frames
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { createServer as createNetServer } from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadPlaywright } from './lib/load-playwright.mjs';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const argv = Object.fromEntries(process.argv.slice(2).map((a) => {
  const m = a.match(/^--([^=]+)(?:=(.*))?$/);
  return m ? [m[1], m[2] ?? true] : [a, true];
}));
const OUT = path.resolve(ROOT, String(argv.out || '.devshots/fleet/controller-1/frames'));
mkdirSync(OUT, { recursive: true });

const BTN = {
  accept: 0, cancel: 1, action: 2, alt: 3, l1: 4, r1: 5, l2: 6, r2: 7,
  view: 8, menu: 9, l3: 10, r3: 11, dUp: 12, dDown: 13, dLeft: 14, dRight: 15,
};
const T = (ms) => Math.round(ms * Math.max(1, Number(process.env.SF_CHECK_BUDGET_SCALE) || 1));
const frames = [];

async function shot(page, name) {
  const file = path.join(OUT, `${String(frames.length).padStart(2, '0')}-${name}.png`);
  await page.screenshot({ path: file });
  const facts = await page.evaluate(() => {
    const st = window.SF && window.SF.state;
    const stack = st && st.ui && st.ui.screenStack;
    const tiles = [...document.querySelectorAll('.orr-cluster [data-slot], .orr-cluster button, .sf-prail [data-slot]')]
      .map((el) => (el.querySelector('.sf-pslot__key') || el).textContent.trim())
      .filter(Boolean).slice(0, 10);
    return {
      mode: st && st.mode,
      top: stack && stack.length ? String(stack[stack.length - 1] && stack[stack.length - 1].id || stack[stack.length - 1]) : null,
      promptDevice: st && st.input && st.input.promptDevice || null,
      tiles,
      active: document.activeElement && (document.activeElement.textContent || '').trim().slice(0, 48),
    };
  });
  frames.push({ name, file, ...facts });
  console.log(`frame ${frames.length - 1} ${name}: ${JSON.stringify(facts)}`);
}

function freePort() {
  return new Promise((resolve) => {
    const s = createNetServer();
    s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); });
  });
}

const PAD_SHIM = `(() => {
  const st = { axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, touched: false, value: 0 })) };
  const pad = {
    id: 'CONTROLLER-1 virtual pad (standard)', index: 0, connected: true, mapping: 'standard',
    timestamp: 0, vibrationActuator: null,
    get axes() { return st.axes.slice(); },
    get buttons() { return st.buttons.map((b) => ({ pressed: b.pressed, touched: b.pressed, value: b.value })); },
  };
  window.__vpad = { st, pad };
  navigator.getGamepads = () => [pad, null, null, null];
})()`;

async function press(page, idx, holdMs = 160) {
  await page.evaluate((i) => { const b = window.__vpad.st.buttons[i]; b.pressed = true; b.value = 1; }, idx);
  await page.waitForTimeout(holdMs);
  await page.evaluate((i) => { const b = window.__vpad.st.buttons[i]; b.pressed = false; b.value = 0; }, idx);
  await page.waitForTimeout(90);
}

async function chord(page, mod, key, holdMs = 140) {
  await page.evaluate((i) => { const b = window.__vpad.st.buttons[i]; b.pressed = true; b.value = 1; }, mod);
  await page.waitForTimeout(70);
  await press(page, key, holdMs);
  await page.evaluate((i) => { const b = window.__vpad.st.buttons[i]; b.pressed = false; b.value = 0; }, mod);
  await page.waitForTimeout(90);
}

const topId = (page) => page.evaluate(() => {
  const st = window.SF && window.SF.state;
  const stack = st && st.ui && st.ui.screenStack;
  return stack && stack.length ? String(stack[stack.length - 1] && stack[stack.length - 1].id || stack[stack.length - 1]) : null;
});

const focusedAction = (page) => page.evaluate(() => {
  const el = document.activeElement;
  const b = el && el.closest ? el.closest('[data-action]') : null;
  return b ? b.getAttribute('data-action') : null;
});

async function focusAction(page, action, { max = 16 } = {}) {
  for (const dir of [BTN.dDown, BTN.dUp, BTN.dRight, BTN.dLeft]) {
    for (let i = 0; i < max; i++) {
      if (await focusedAction(page) === action) return true;
      await press(page, dir);
    }
  }
  return (await focusedAction(page)) === action;
}

const focusedLabel = (page) => page.evaluate(() => {
  const el = document.activeElement;
  if (!el || !el.closest || el === document.body || el === document.documentElement) return '';
  const b = el.closest('[data-action]');
  const host = b || (el.matches && el.matches('button, [role="button"], a[href], input, select') ? el : null);
  return host ? (host.textContent || '').trim() : '';
});

async function focusLabel(page, re, { max = 24, dirs = [BTN.dDown, BTN.dUp] } = {}) {
  for (const dir of dirs) {
    for (let i = 0; i < max; i++) {
      if (re.test(await focusedLabel(page))) return true;
      await press(page, dir);
    }
  }
  return re.test(await focusedLabel(page));
}

const server = await (async () => {
  const port = await freePort();
  const child = spawn(process.execPath, ['server.js', String(port)], {
    cwd: ROOT, env: { ...process.env, SPACEFACE_PLAYER_STORE_DIR: '' },
    stdio: ['ignore', 'ignore', 'ignore'], windowsHide: true,
  });
  const url = `http://127.0.0.1:${port}/`;
  for (let i = 0; i < 80; i++) {
    if (child.exitCode != null) throw new Error('dev server exited');
    try { if ((await fetch(url)).ok) return { url, kill: () => child.kill() }; } catch { /* retry */ }
    await new Promise((r) => setTimeout(r, 250));
  }
  child.kill();
  throw new Error('dev server never came up');
})();

const { chromium } = await loadPlaywright();
const browser = await chromium.launch({ headless: true });
const pageErrors = [];
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  page.on('pageerror', (e) => pageErrors.push(String(e && e.message || e).slice(0, 200)));
  await page.addInitScript(PAD_SHIM);
  await page.goto(server.url, { waitUntil: 'domcontentloaded', timeout: T(120_000) });
  await page.waitForSelector('[data-screen="mainMenu"]', { state: 'visible', timeout: T(120_000) });
  await page.evaluate(() => window.dispatchEvent(new Event('gamepadconnected')));
  await page.waitForFunction(() => !!(window.SF && window.SF.ctx && window.SF.ctx.gamepad
    && window.SF.ctx.gamepad.isConnected && window.SF.ctx.gamepad.isConnected()), null, { timeout: T(30_000) });
  await press(page, BTN.dDown);
  await shot(page, 'title-focus');

  // Swarm door → Launch, all pad. The sheet mounts asynchronously; wait for it, then walk to
  // its Launch verb (a door that auto-launched skips straight to the flight wait).
  if (!(await focusAction(page, 'swarm'))) throw new Error('pad nav never reached the Swarm door');
  await press(page, BTN.accept, 220);
  const doorTop = await page.waitForFunction(() => {
    const st = window.SF && window.SF.state;
    if (st && st.mode === 'flight') return 'flight';
    const stack = st && st.ui && st.ui.screenStack;
    if (!stack || !stack.length) return null;
    const top = String(stack[stack.length - 1] && stack[stack.length - 1].id || stack[stack.length - 1]);
    return /crucible|swarm|door/i.test(top) ? top : null;
  }, null, { timeout: T(90_000) }).then((h) => h.jsonValue()).catch(() => null);
  await shot(page, `swarm-door-${doorTop || 'none'}`);
  // The sheet can open on a mode choice, a hull tile or its Launch verb depending on the last
  // run. Walk to the Launch Swarm word and accept, up to a few beats, then let the boot wait.
  for (let beat = 0; doorTop && doorTop !== 'flight' && beat < 4; beat++) {
    const mode = await page.evaluate(() => window.SF && window.SF.state && window.SF.state.mode);
    if (mode === 'flight') break;
    const atLaunch = /launch swarm/i.test(await focusedLabel(page));
    if (!atLaunch) {
      await focusLabel(page, /launch swarm|embark|begin|start/i,
        { max: 12, dirs: [BTN.dDown, BTN.dRight, BTN.dUp, BTN.dLeft] });
    }
    await press(page, BTN.accept, 240);
    await page.waitForTimeout(900);
  }
  await page.waitForFunction(() => window.SF && window.SF.state && window.SF.state.mode === 'flight',
    null, { timeout: T(120_000) });
  await page.waitForTimeout(1200);
  await press(page, BTN.dDown, 160); // dismiss a banner, if one is up
  await shot(page, 'swarm-round-1');

  // Wake the lane pad through the transition, then fight with the pad only: LB+D-pad up
  // auto-target, RT held, a gentle drive, and periodic re-acquire as targets die.
  await page.evaluate(() => { window.__vpad.st.axes = [0.45, 0, 0, 0]; });
  await chord(page, BTN.l1, BTN.dUp);
  await page.evaluate(() => { const b = window.__vpad.st.buttons[7]; b.pressed = true; b.value = 1; });
  const started = Date.now();
  let ended = null;
  let lastShot = 0;
  while (Date.now() - started < T(150_000)) {
    const top = await topId(page);
    if (top && /result|gameover|crucible/i.test(top)) { ended = top; break; }
    const dead = await page.evaluate(() => {
      const st = window.SF && window.SF.state;
      const p = st && st.entities && st.entities.get(st.playerId);
      return !!(p && p.alive === false);
    });
    if (dead) { ended = 'dead'; break; }
    const elapsed = Date.now() - started;
    if (elapsed - lastShot > 15_000) {
      lastShot = elapsed;
      await shot(page, `round-1-${Math.round(elapsed / 1000)}s`);
    }
    await chord(page, BTN.l1, BTN.r3, 90); // LB+R3: next target as the pack dies
    await page.waitForTimeout(1200);
  }
  await page.evaluate(() => { const b = window.__vpad.st.buttons[7]; b.pressed = false; b.value = 0; window.__vpad.st.axes = [0, 0, 0, 0]; });
  await shot(page, ended ? `run-over-${ended}` : 'run-1-timeout');

  // Run Over → Again with the pad only. The plate's primary answers A even if focus missed it.
  await page.waitForTimeout(1200);
  for (let step = 0; step < 10; step++) {
    const top = await topId(page);
    if (!top || !/result|gameover|crucible/i.test(top)) break;
    await press(page, BTN.dRight, 140);
    await press(page, BTN.accept, 240);
    await page.waitForTimeout(900);
  }
  const again = await page.waitForFunction(() => window.SF && window.SF.state
    && window.SF.state.mode === 'flight', null, { timeout: T(30_000) }).then(() => true).catch(() => false);
  await page.waitForTimeout(1500);
  await shot(page, again ? 'again-round-1' : 'again-not-reached');
  writeFileSync(path.join(OUT, 'capture.json'), JSON.stringify({
    frames, pageErrors, again, ended,
  }, null, 2));
  if (!again) throw new Error('Again never reached flight on the pad');
  console.log(`\ncontroller capture OK — ${frames.length} frames in ${OUT}`);
} finally {
  try { await browser.close(); } catch { /* ok */ }
  try { server.kill(); } catch { /* ok */ }
}
