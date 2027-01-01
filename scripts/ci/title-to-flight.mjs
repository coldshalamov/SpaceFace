#!/usr/bin/env node
// Proof that the game starts: both title doors reach flight on software graphics, driven by real
// keyboard and pointer input, and a saved Adventure comes back through Continue after a reload. Any page
// error fails, and so does a shader the graphics driver refused or one of the game's own files the server
// could not give. No frame-rate or response-time bar: a slow runner is not a broken game. Run on every
// push by .github/workflows/boot.yml, which also keeps pictures from those same visits.
// On the laptop:
//   node scripts/fleet/game-lock.mjs run -- node scripts/ci/title-to-flight.mjs [adventure|swarm|continue]
// TITLE_TO_FLIGHT_REPORT=<file> writes timings. TITLE_TO_FLIGHT_OVERLAY pins a create-source-baseline manifest.
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

import { loadPlaywright } from '../lib/load-playwright.mjs';
import { traceSwarmInput } from '../measure-input-latency.mjs';
import { describeStop, readBodiesNear, readTitleFlight, takeFirstSwarmPerk } from '../lib/titleRoute.mjs';
import { clickMenu, readHeldFlight, titleEvidence } from './title-evidence.mjs';
import { liveMoments } from './evidence/live-moments.mjs';
import { installFilmClock } from './evidence/live-powers.mjs';
import { consumePageConditionValue, installCspSafePlaywrightPolling, installFrameKeepalive } from '../lib/playwrightCspPolling.mjs';
// The server that answers the save route as the launchers do. A bare static server does not: the title
// then cannot list saves, and Adventure asks which campaign instead of opening the ship picker.
import { startBenchServer } from '../lib/benchServer.mjs';

const OUT = fileURLToPath(new URL('../../.devshots/title-to-flight/', import.meta.url));
const SLOW = 180_000; // one software-graphics step (boot, setup, launch)
const door = (action) => `[data-screen="mainMenu"] [data-action="${action}"]`;

// The keyboard route a player takes: Tab until the door has focus, then Enter.
async function enterDoor(page, action, evidence) {
  const selector = door(action);
  // The title can be laid out while the loading overlay still covers it and owns the keys.
  await page.waitForFunction(() => {
    const veil = document.getElementById('boot-overlay');
    return !veil || veil.classList.contains('hidden') || getComputedStyle(veil).display === 'none';
  }, null, { timeout: SLOW });
  await page.waitForSelector(`${selector}:not([disabled]):not([aria-disabled="true"])`, { state: 'visible', timeout: SLOW });
  const focused = () => page.evaluate((sel) => document.activeElement?.matches(sel) === true, selector);
  for (let presses = 0; !(await focused()); presses++) {
    assert.ok(presses < 12, `Tab never reached the ${action} door`);
    await page.keyboard.press('Tab');
  }
  await evidence?.shot(page, 'title');
  await page.keyboard.press('Enter');
}

const MODES = {
  async adventure(page, { evidence }) {
    // A fresh profile has no save, so Enter opens the ship picker with no chooser in between.
    await enterDoor(page, 'newGame', evidence);
    evidence?.at('ship-picker');
    await page.waitForSelector('.sf-ng-launch', { state: 'visible', timeout: SLOW });
    // Launch is there before the ship is. Without this wait 30 of 31 pictures showed an empty stage.
    if (evidence) {
      await page.waitForFunction(() => {
        const ship = document.querySelector('.k-stage__poster');
        return ship?.complete && ship.naturalWidth > 0;
      }, null, { timeout: 20_000 }).catch(() => {});
      await page.waitForTimeout(1500); // the yard behind it fades in
    }
    await evidence?.shot(page, 'ship-picker');
    await page.locator('.sf-ng-launch').click({ timeout: SLOW });
  },
  async swarm(page, { evidence }) {
    await enterDoor(page, 'swarm', evidence);
    const launch = page.getByRole('button', { name: 'Launch round 1', exact: true });
    await clickMenu(page, launch, 'launch', SLOW, evidence);
    // The wager card stands between Launch and the drop-in; its Fly key takes the run as offered.
    const fly = '#sf-confirm-root.sf-confirm--in .sf-confirm__ok';
    const next = await page.waitForFunction((ok) => {
      if (document.querySelector(ok)) return 'card';
      const mode = window.SF?.state?.mode;
      return mode && mode !== 'menu' ? 'launched' : false;
    }, fly, { timeout: SLOW }).then(consumePageConditionValue);
    if (next === 'card') await page.locator(fly).click({ timeout: SLOW });
  },
  // The save has to outlive the page: New Game, fly, quicksave, reload, and back in by the same door.
  async continue(page, { readShaders, evidence, stopped }) {
    await MODES.adventure(page, { evidence });
    evidence?.at('initial-flight');
    await fly(page, 'adventure', null, stopped);
    evidence?.at('quicksave');
    await page.evaluate(() => { window.SF.bus.on('save:completed', () => { window.__sfSaved = true; }); });
    await page.keyboard.press('F5');
    await page.waitForFunction(() => window.__sfSaved === true, null, { timeout: SLOW });
    await readShaders(); // the reload starts the program counters again
    evidence?.at('reload');
    // The leave guard asks before a flight is unloaded; this player says yes.
    page.once('dialog', (dialog) => { dialog.accept().catch(() => {}); });
    await page.reload({ waitUntil: 'domcontentloaded', timeout: SLOW });
    await page.waitForFunction(() => !!(window.SF?.state && window.SF?.ctx), null, { timeout: SLOW });
    // Only an isolated page gives the loaded ships to combat packet actors, the path that once stalled.
    assert.equal(await page.evaluate(() => window.crossOriginIsolated), true, 'the page is not cross-origin isolated');
    await enterDoor(page, 'newGame');
    const choice = page.locator('#sf-confirm-root.sf-confirm--in').getByRole('button', { name: /^Continue\b/ });
    await clickMenu(page, choice, 'continue-choice', SLOW, evidence);
  },
};

async function fly(page, mode, evidence, stopped) {
  const swarm = mode === 'swarm';
  await page.evaluate(() => {
    window.SF.bus.on('save:error', ({ slot, reason, trigger, localSaved }) => {
      window.__sfLastSaveError = { slot, reason, trigger, localSaved };
    });
  });
  async function wait(from, moving = false, deadline = Date.now() + (from ? SLOW : 2 * SLOW)) {
    let backing = false;
    for (;;) {
      const timeout = deadline - Date.now();
      assert.ok(timeout > 0, 'flight wait expired during the first Swarm draft');
      const key = backing ? 'KeyS' : 'KeyW';
      if (moving) {
        await page.keyboard.down(key);
        if (swarm && !backing) evidence?.beginFlight(page);
      }
      let result;
      try {
        const proof = moving
          ? page.waitForFunction(readHeldFlight, key, { timeout })
          : page.waitForFunction(readTitleFlight, { swarm, from, moving, backing }, { timeout });
        result = await proof.then(consumePageConditionValue);
        assert.ok(!result.failed, `flight check failed: ${result.failed}`);
      } catch (error) {
        // Collect the actual held command before finally releasing the key.
        const flight = await page.evaluate(() => {
          const s = window.SF?.state;
          const pilot = s?.entities?.get(s.playerId);
          const lane = window.SF?.simLaneDiag?.();
          const table = lane?.poseTable;
          return { saveError: window.__sfLastSaveError, suspended: window.SF?.loop?.isSuspended?.(),
            lane: lane?.lane, frozen: lane?.candidateFrozen, combatTick: lane?.combatDrawPackets?.tick,
            expansion: lane?.lean?.renderTableExpansion, mismatches: table?.generationMismatchLiveFrames,
            tick: s?.tick, time: s?.simTime, wave: s?.run?.wave, phase: s?.run?.phase,
            poseMode: table?.mode, poseActive: table?.active, poseFrames: table?.frames,
            poseTick: table?.tick, poseTime: table?.simTime, workerPose: table?.playerPose,
            poseAgeMs: table?.ageMs, pilotLife: pilot?.occupantGeneration,
            screensHidden: document.getElementById('screens')?.getAttribute('aria-hidden'),
            ships: [...(s?.entities?.values() ?? [])].filter(e => e !== pilot && e.alive && e.type === 'ship').length,
            hull: pilot?.hull, x: pilot?.pos?.x, z: pilot?.pos?.z, moveZ: s?.input?.moveZ,
            blocked: s?.input?.blocked, autoFire: s?.input?.autoFire, manual: s?.input?.manualFlightInput,
            throttle: s?.input?.throttle, pitch: s?.input?.pitchIntent, held: window.__sfTitleKey };
        }).catch(() => null);
        if (flight && moving) flight.near = await page.evaluate(readBodiesNear).catch(() => null);
        const stage = backing ? 'reversing clear' : moving ? 'W movement' : from ? 'simulation advance' : 'uncovered flight';
        evidence?.interrupted(stage, flight);
        console.error(`  ${mode} waiting for ${stage}: ${JSON.stringify({ from, flight })}`);
        throw error;
      } finally {
        if (moving) await page.keyboard.up(key);
      }
      if (result.backAway || result.stop) {
        // Swarm's gatehouse is a wall the first rush can meet. Nothing should stand in Adventure's first
        // burn, so a stop there is a fault even though S clears it. Finish the flight, then fail on it.
        if (result.backAway && !swarm) {
          stopped(await page.evaluate(readBodiesNear).catch(() => null) || { x: result.x, z: result.z });
        }
        backing = !!result.backAway;
        from = result;
        continue;
      }
      if (!result.pick) return result;
      backing = false;
      // Only at a real round break with the key released and time to spare for the click.
      if (deadline - Date.now() > 30_000) await evidence?.shot(page, 'draft');
      await takeFirstSwarmPerk(page, deadline);
      // The modal owns the keys. Resume from an uncovered ship before pressing W again.
      if (moving) from = await wait(null, false, deadline);
    }
  }
  const reached = await wait();
  // Start flying Swarm immediately. Its held-key witness also requires a
  // full simulation second in open combat, starting at the actual keydown.
  const advanced = swarm ? reached : await wait(reached);
  const movement = await wait(advanced, true);
  return { ...movement, uncoveredAt: reached.simTime };
}

// three may be told not to report shader failures (shaderLinkReporter.js), and a shader that failed to
// link draws black without throwing. So ask the driver about every program the page linked.
function watchWebGl() {
  const proto = window.WebGL2RenderingContext?.prototype;
  if (!proto) return;
  const programs = new Map(); // live program -> its context
  const textures = new Set();
  const failures = [];
  let linked = 0;
  const inspect = (gl, program) => {
    if (gl.getProgramParameter(program, gl.LINK_STATUS) !== false) return; // null: the context is gone
    const logs = [gl.getProgramInfoLog(program), ...(gl.getAttachedShaders(program) || []).map((s) => gl.getShaderInfoLog(s))];
    failures.push(logs.filter((log) => log && log.trim()).join(' | ').slice(0, 800) || 'link failed with no log');
  };
  const wrap = (name, before) => {
    const original = proto[name];
    proto[name] = function (...args) {
      before.call(this, ...args);
      return original.apply(this, args);
    };
  };
  wrap('linkProgram', function (program) { linked++; programs.set(program, this); });
  wrap('deleteProgram', function (program) {
    if (!programs.has(program)) return;
    inspect(this, program);
    programs.delete(program);
  });
  wrap('deleteTexture', function (texture) { textures.delete(texture); });
  const createTexture = proto.createTexture;
  proto.createTexture = function (...args) {
    const texture = createTexture.apply(this, args);
    if (texture) textures.add(texture);
    return texture;
  };
  window.__sfWebGl = {
    read() {
      const before = failures.length;
      for (const [program, gl] of programs) inspect(gl, program);
      const found = failures.slice();
      failures.length = before; // live programs are asked again on the next read
      return { linked, programs: programs.size, textures: textures.size, failures: found };
    },
  };
}

const SHADER_ERROR = /Shader Error|failed to link|VALIDATE_STATUS:? false|shader failed to (compile|link)/i;
// The game's own loading warnings say what a stalled load was waiting on; no error is raised for that.
const GAME_WARNING = /^\[(SpaceFace|boot|startup|render|load)\]/;
// The loading screen's own account of what it was still waiting on when it gave up: kept whole, and
// printed however much was logged after it.
const STALL_WARNING = /^\[boot\] stall /;

// What the page was showing when a step gave up, so the log alone says where the door led.
function describePage() {
  const state = window.SF?.state;
  const shown = (el) => !!el && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden';
  const veil = document.getElementById('boot-overlay');
  const focus = document.activeElement;
  return {
    mode: state?.mode ?? null,
    streaming: window.SF?.ctx?.gameStreaming ?? null,
    dialog: document.querySelector('#sf-confirm-root.sf-confirm--in')?.textContent.replace(/\s+/g, ' ').trim().slice(0, 300) ?? null,
    screens: [...document.querySelectorAll('#screens [data-screen]')].filter(shown).map((el) => el.dataset.screen),
    overlay: shown(veil) && !veil.classList.contains('hidden') ? veil.textContent.replace(/\s+/g, ' ').trim().slice(0, 300) : null,
    focus: focus ? `${focus.tagName} ${focus.className} ${focus.dataset?.action || ''}`.trim() : null,
    launchButtons: [...document.querySelectorAll('.sf-ng-launch')].map((el) => (shown(el) ? 'visible' : 'hidden')),
  };
}

// What a load was still holding when it gave up. drawing-proof runs this file against older commits, so
// every part is optional and read on its own.
function describeLoad() {
  const load = window.SF?.state?.render?.loadSession;
  const read = (get) => {
    try { return JSON.stringify(get() ?? null).slice(0, 600); } catch (error) { return `unreadable: ${error.message}`; }
  };
  return {
    requirement: read(() => {
      const need = load?.requirement?.snapshot?.();
      return need && { stage: need.stage, units: `${need.completedUnits}/${need.requiredUnits}`, failure: need.failure };
    }),
    actor: read(() => {
      const actor = load?.opening?.currentActor;
      return actor && { type: actor.type, id: actor.id, leg: actor.leg };
    }),
    picture: read(() => load?.picture?.pendingStep?.()),
    work: read(() => load?.veil?.work?.pending?.()),
    gaveUp: read(() => load?.report?.timedOutStages),
  };
}

const wanted = process.argv.slice(2);
const modes = wanted.length ? wanted : Object.keys(MODES);
assert.ok(modes.every((mode) => Object.hasOwn(MODES, mode)), `modes are ${Object.keys(MODES).join(', ')}`);

await mkdir(OUT, { recursive: true });
const visits = titleEvidence(OUT, modes);
const report = [];
const { chromium } = await loadPlaywright();
let browser;
let failed = false;
try {
  browser = await chromium.launch({
    headless: true,
    args: ['--disable-gpu', '--use-gl=angle', '--use-angle=swiftshader-webgl', '--enable-unsafe-swiftshader'],
  });
  for (const [index, mode] of modes.entries()) {
    const evidence = visits?.[index];
    evidence?.at('title');
    const startedAt = Date.now();
    // An empty, throwaway save drawer and a context per mode: a fresh profile, as a first-time player has.
    const server = await startBenchServer({ sourceOverlay: process.env.TITLE_TO_FLIGHT_OVERLAY });
    const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
    const page = await context.newPage();
    const pageErrors = [];
    const consoleLines = []; // errors, and the game's own warnings
    // Chromium's console line for a missing file does not name it; these do.
    const badRequests = new Set();
    let cancelled = 0;
    // The game's own files that did not arrive. Its save and diagnostic routes are not files, and a
    // request the page itself called off (ERR_ABORTED) was not refused by anyone.
    const missingFiles = new Set();
    const shaderErrors = [];
    let requests = 0;
    const ownFile = (url) => url.startsWith(server.baseUrl) && !new URL(url).pathname.startsWith('/__spaceface');
    const bad = (url, why) => {
      if (why === 'net::ERR_ABORTED') { cancelled++; return; }
      (ownFile(url) ? missingFiles : badRequests).add(`${why} ${url}`);
    };
    context.on('request', (request) => { if (ownFile(request.url())) requests++; });
    context.on('response', (response) => { if (response.status() >= 400) bad(response.url(), String(response.status())); });
    context.on('requestfailed', (request) => bad(request.url(), request.failure()?.errorText || 'failed'));
    page.on('pageerror', (error) => pageErrors.push(String(error.stack || error.message || error)));
    page.on('crash', () => pageErrors.push('the page crashed'));
    page.on('console', (message) => {
      if (SHADER_ERROR.test(message.text()) && message.type() === 'error') shaderErrors.push(message.text().slice(0, 800));
      if (message.type() === 'error' || (message.type() === 'warning' && GAME_WARNING.test(message.text()))) {
        const kept = STALL_WARNING.test(message.text()) ? 3000 : 500;
        consoleLines.push(`${message.type()}: ${message.text().slice(0, kept)}`);
      }
    });
    const cost = { mode, ok: false };
    const stops = [];
    const stopped = (stop) => {
      stops.push(stop);
      evidence?.stopped(stop);
      console.error(`  ${mode}: ${describeStop(stop)}`);
    };
    let proof;
    report.push(cost);
    try {
      installCspSafePlaywrightPolling(page);
      await installFrameKeepalive(page);
      await page.addInitScript(() => { try { sessionStorage.setItem('sf.cinematicSeen', '1'); } catch (_) {} });
      await page.addInitScript(watchWebGl);
      // Passes the real time through until the films after the verdict.
      if (evidence && mode === 'swarm') await page.addInitScript(installFilmClock);
      // Observe the actual key edge on both sides of Continue's full page reload.
      await page.addInitScript(readTitleFlight, { swarm: mode === 'swarm', watchKeys: true });
      await page.goto(server.baseUrl, { waitUntil: 'domcontentloaded', timeout: SLOW });
      await page.waitForFunction(() => !!(window.SF?.state && window.SF?.ctx), null, { timeout: SLOW });
      // A door that reloads hands in its shader verdicts first: the page forgets them.
      const readShaders = async () => shaderErrors.push(...(await page.evaluate(() => window.__sfWebGl.read())).failures);
      await MODES[mode](page, { readShaders, evidence, stopped });
      evidence?.at('flight');
      proof = await fly(page, mode, evidence, stopped);
      // Never wait for a neutral baseline before the player's first input.
      // Trace one subsequent edge on the same boot, outside the launch clock.
      const seconds = Math.round((Date.now() - startedAt - (evidence?.captureMs ?? 0)) / 1000);
      if (mode === 'swarm' && process.env.GITHUB_WORKFLOW === 'boot') {
        cost.input = await traceSwarmInput(page);
        console.log('Swarm input (software graphics): ' + JSON.stringify(cost.input));
      }
      const gl = await page.evaluate(() => window.__sfWebGl.read());
      shaderErrors.push(...gl.failures);
      Object.assign(cost, { seconds, requests, programs: gl.programs, textures: gl.textures });
      assert.equal(pageErrors.length, 0, 'the page reported errors');
      // A check that saw nothing would pass for ever.
      assert.ok(gl.linked > 0, 'the shader check saw no shader programs');
      assert.equal(shaderErrors.length, 0, 'the graphics driver refused a shader');
      assert.equal(missingFiles.size, 0, 'the game asked for its own files and did not get them');
      assert.equal(stops.length, 0, stops.map(describeStop).join(' | '));
      cost.ok = true;
      evidence?.finish(cost, proof);
      await evidence?.shot(page, 'flight');
      console.log(`ok   ${mode}: title to flight in ${cost.seconds} s, no page errors, ${gl.programs} shader programs, ${gl.textures} textures, ${requests} requests`);
      if (evidence) {
        // The door has passed. These pictures can go missing, never fail it.
        const before = pageErrors.length;
        const started = Date.now();
        await liveMoments(page, mode, evidence).catch((error) => console.warn(`  ${mode}: ${error.message}`));
        if (pageErrors.length > before) evidence.later(pageErrors.length - before);
        for (const line of pageErrors.slice(before)) console.warn(`  page error after the pass: ${line}`);
        console.log(`  ${mode}: further pictures took ${Math.round((Date.now() - started) / 1000)} s`);
      }
    } catch (error) {
      failed = true;
      evidence?.finish(cost, proof, missingFiles);
      console.error(`FAIL ${mode}: ${error.message}`);
      for (const line of pageErrors) console.error(`  page error: ${line}`);
      const earlier = consoleLines.slice(0, -30).filter((line) => line.includes('[boot] stall '));
      for (const line of [...earlier, ...consoleLines.slice(-30)]) console.error(`  console ${line}`);
      // A shader failure can be what stopped the flight, so ask even when the assert was never reached.
      const gl = await page.evaluate(() => window.__sfWebGl.read()).catch(() => null);
      for (const line of new Set([...shaderErrors, ...(gl?.failures || [])])) console.error(`  shader error: ${line}`);
      for (const line of missingFiles) console.error(`  missing file: ${line}`);
      cost.why = error.message;
      const shown = await page.evaluate(describePage).catch((why) => `unreadable: ${why.message}`);
      console.error(`  page showed: ${JSON.stringify(shown)}`);
      const held = await page.evaluate(describeLoad).catch((why) => `unreadable: ${why.message}`);
      console.error(`  load held: ${JSON.stringify(held)}`);
      if (evidence) await evidence.shot(page, 'failure');
      else await page.screenshot({ path: `${OUT}${mode}.png`, timeout: 60_000 }).catch(() => {});
    } finally {
      if (cancelled) console.log(`  ${mode} cancelled ${cancelled} requests during navigation`);
      for (const line of badRequests) console.log(`  bad request (${mode}): ${line}`);
      await context.close().catch(() => {});
      // A save may still be landing as the drawer is removed; that is not a failed boot.
      await server.close().catch(() => {});
    }
  }
} finally {
  await browser?.close().catch(() => {});
  if (process.env.TITLE_TO_FLIGHT_REPORT) await writeFile(process.env.TITLE_TO_FLIGHT_REPORT, JSON.stringify(report, null, 1));
}
process.exit(failed ? 1 : 0);
