#!/usr/bin/env node
// scripts/probe-gl-draw-errors.mjs — catch the draw call the GPU refuses and name its program.
//
// GL-ERROR-1: the playable run logged `GL_INVALID_OPERATION: glDrawArrays: Two textures of
// different types use the same sampler location`. Chromium drops that draw, so a mesh goes missing
// or renders with the wrong texture, and a console warning is the only trace: it names neither the
// program nor the material. This probe boots the real game through the ordinary playable route with
// scripts/lib/glDrawErrorObserver.mjs installed before the first canvas exists, holds thrust for a
// short flight, then reports every refused draw with the program's active samplers, the unit the
// driver assigned each one, the shader's declarations and the material's textures.
//
// Report-only: it changes no game code and makes no frame-time claim (getError per draw is a
// pipeline stall; runs with this installed are diagnostics, never performance evidence).
//
// Run through the one-game lock:
//   node scripts/fleet/game-lock.mjs run -- node scripts/probe-gl-draw-errors.mjs --out=<dir>
//   ... --route=swarm --seconds=20
//
// Exit codes: 0 no refused draw, 1 a refused draw was witnessed, 2 the probe itself failed.
import { spawn } from 'node:child_process';
import { createServer as createNetServer } from 'node:net';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { installGlDrawErrorObserver } from './lib/glDrawErrorObserver.mjs';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const argv = Object.fromEntries(process.argv.slice(2).map((arg) => {
  const match = arg.match(/^--([^=]+)(?:=(.*))?$/);
  return match ? [match[1], match[2] ?? true] : [arg, true];
}));
if (argv.help) {
  console.log('node scripts/probe-gl-draw-errors.mjs [--route=playable|swarm] [--seconds=10] [--out=DIR]');
  console.log('       [--mode=frame|perdraw|passive|minimal] [--roundtrip] [--plain]');
  console.log('Report-only capture of WebGL draws the driver refuses; names program, samplers and material.');
  console.log('  frame    one getError drain per renderer.render, with a ring of that render\'s draws (default)');
  console.log('  perdraw  getError around every draw: exact attribution, slow');
  console.log('  passive  observe draws, never query GL (the console warning alone names nothing)');
  console.log('  plain    no instrumentation at all; diff a sampler census taken at launch vs at the warning');
  process.exit(0);
}
const { requireGameLock } = await import('./lib/gameLockOwnership.mjs');
requireGameLock('node scripts/fleet/game-lock.mjs run -- node scripts/probe-gl-draw-errors.mjs');
const { loadPlaywright } = await import('./lib/load-playwright.mjs');

const ROUTE = String(argv.route || 'playable');
if (!['playable', 'swarm'].includes(ROUTE)) throw new Error(`unknown --route=${ROUTE}`);
const FLIGHT_SECONDS = Math.max(2, Number(argv.seconds || 10));
const ROUNDTRIP = argv.roundtrip === true || argv.roundtrip === 'true';
const PLAIN = argv.plain === true || argv.plain === 'true';
const MODE = ['frame', 'perdraw', 'passive', 'minimal'].includes(String(argv.mode)) ? String(argv.mode) : 'frame';
const LABEL = String(argv.label || `gl-draw-errors-${new Date().toISOString().replace(/[:.]/g, '-')}`);
const OUT = path.resolve(ROOT, String(argv.out || `.devshots/gl-draw-errors/${LABEL}`));
mkdirSync(OUT, { recursive: true });

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const log = (line) => console.log(`[gl-draw-errors] ${line}`);
const consoleLines = [];
let glRingPromise = null;
let phase = 'boot';
const phases = [];
function markPhase(next) {
  phase = next;
  phases.push({ phase, at: new Date().toISOString() });
  log(`phase ${phase}`);
}

async function startServer() {
  const port = await (async () => {
    for (let candidate = 8380; candidate < 8460; candidate++) {
      const free = await new Promise((resolve) => {
        const server = createNetServer();
        server.once('error', () => resolve(false));
        server.once('listening', () => server.close(() => resolve(true)));
        server.listen(candidate, '127.0.0.1');
      });
      if (free) return candidate;
    }
    throw new Error('no free port');
  })();
  const url = `http://127.0.0.1:${port}/`;
  const child = spawn(process.execPath, ['server.js', String(port)], {
    cwd: ROOT,
    env: { ...process.env, SPACEFACE_PLAYER_STORE_DIR: '' },
    stdio: ['ignore', 'ignore', 'ignore'],
    windowsHide: true,
  });
  for (let i = 0; i < 120; i++) {
    if (child.exitCode != null) throw new Error('dev server exited before it was reachable');
    try { if ((await fetch(url)).ok) return { baseUrl: url, kill: () => child.kill() }; } catch (_) { /* not up yet */ }
    await sleep(250);
  }
  child.kill();
  throw new Error('dev server never became reachable');
}

const SAMPLER_TYPE_NAMES = {
  0x8b5e: 'sampler2D', 0x8b5f: 'sampler3D', 0x8b60: 'samplerCube', 0x8b62: 'sampler2DShadow',
  0x8dc1: 'sampler2DArray', 0x8dc4: 'sampler2DArrayShadow', 0x8dc5: 'samplerCubeShadow',
  0x8dca: 'isampler2D', 0x8dcb: 'isampler3D', 0x8dcc: 'isamplerCube', 0x8dcf: 'isampler2DArray',
  0x8dd2: 'usampler2D', 0x8dd3: 'usampler3D', 0x8dd4: 'usamplerCube', 0x8dd7: 'usampler2DArray',
};

// Runs IN PAGE with no observer installed. Every linked program's active samplers and the
// unit the driver currently has each one on. Called before launch and again the moment the
// driver warning reaches Node; the difference is the set of programs that actually drew in
// between, so a never-drawn precompiled variant cannot masquerade as the culprit.
const SCAN_PROGRAMS = () => {
  const renderer = window.SF && window.SF.state && window.SF.state.render && window.SF.state.render.renderer;
  if (!renderer || !renderer.info || !renderer.info.programs) return null;
  const gl = renderer.getContext();
  const rows = [];
  for (const entry of renderer.info.programs) {
    const program = entry && entry.program;
    if (!program) continue;
    let count = 0;
    try { count = gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS) | 0; } catch (error) { continue; }
    const samplers = [];
    for (let i = 0; i < count; i++) {
      const uniform = gl.getActiveUniform(program, i);
      if (!uniform) continue;
      const type = uniform.type;
      const known = type === gl.SAMPLER_2D || type === gl.SAMPLER_3D || type === gl.SAMPLER_CUBE
        || type === gl.SAMPLER_2D_SHADOW || type === gl.SAMPLER_2D_ARRAY || type === gl.SAMPLER_2D_ARRAY_SHADOW
        || type === gl.SAMPLER_CUBE_SHADOW || type === gl.INT_SAMPLER_2D || type === gl.INT_SAMPLER_3D
        || type === gl.INT_SAMPLER_CUBE || type === gl.INT_SAMPLER_2D_ARRAY || type === gl.UNSIGNED_INT_SAMPLER_2D
        || type === gl.UNSIGNED_INT_SAMPLER_3D || type === gl.UNSIGNED_INT_SAMPLER_CUBE
        || type === gl.UNSIGNED_INT_SAMPLER_2D_ARRAY;
      if (!known) continue;
      let unit = null;
      try {
        const location = gl.getUniformLocation(program, uniform.name);
        if (location) unit = gl.getUniform(program, location);
      } catch (error) { /* a deleted program is not a candidate */ }
      samplers.push({ name: uniform.name, type, unit });
    }
    if (samplers.length) rows.push({
      name: entry.name || '',
      cacheKey: String(entry.cacheKey || '').slice(0, 160),
      usedTimes: entry.usedTimes,
      samplers,
    });
  }
  return { rows, frame: renderer.info.render ? renderer.info.render.frame : null };
};

function typeName(gl, type) {
  void gl;
  return SAMPLER_TYPE_NAMES[type] || ('0x' + Number(type).toString(16));
}

function scanCollisions(scan) {
  const collisions = [];
  for (const row of scan && scan.rows || []) {
    const byUnit = new Map();
    for (const sampler of row.samplers) {
      if (sampler.unit == null) continue;
      const type = typeName(null, sampler.type);
      const previous = byUnit.get(sampler.unit);
      if (previous && previous.type !== type) {
        collisions.push({ program: row.name || row.cacheKey, unit: sampler.unit, a: previous.name, aType: previous.type, b: sampler.name, bType: type });
      } else if (!previous) byUnit.set(sampler.unit, { name: sampler.name, type });
    }
  }
  return collisions;
}

async function clickButton(page, label) {  return page.evaluate((wanted) => {
    const norm = (value) => String(value || '').replace(/\s+/g, ' ').trim();
    const nameOf = (node) => norm(node.getAttribute('aria-label')) || norm(node.textContent);
    const all = [...document.querySelectorAll('button')].filter((node) =>
      node.getClientRects().length && getComputedStyle(node).visibility !== 'hidden'
      && !node.disabled && node.getAttribute('aria-disabled') !== 'true');
    const button = all.find((node) => nameOf(node) === norm(wanted))
      || all.find((node) => nameOf(node).includes(norm(wanted)))
      || all.find((node) => norm(node.textContent).includes(norm(wanted)));
    if (!button || button.disabled) return false;
    button.click();
    return true;
  }, label);
}

const report = {
  schema: 'spaceface.gl-draw-error-probe.v1',
  label: LABEL,
  route: ROUTE,
  flightSeconds: FLIGHT_SECONDS,
  roundTrip: ROUNDTRIP,
  plain: PLAIN,
  startedAt: new Date().toISOString(),
  source: { head: null, dirty: null },
  phases,
  console: consoleLines,
  observer: null,
  glRing: null,
  flight: null,
  completed: false,
  error: null,
};

let server = null;
let browser = null;
let exitCode = 2;
try {
  report.source.head = (await import('node:child_process')).execFileSync('git', ['rev-parse', 'HEAD'], { cwd: ROOT, encoding: 'utf8' }).trim();
  const pw = await loadPlaywright();
  server = await startServer();
  browser = await pw.chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
  page.on('console', (message) => {
    const textValue = message.text();
    if (!/GL_INVALID|INVALID_OPERATION|sampler location|WebGL|GPU stall|shader/i.test(textValue)) return;
    if (consoleLines.length >= 120) return;
    consoleLines.push({ type: message.type(), phase, text: textValue.slice(0, 400) });
    if (/GL_INVALID_[A-Z0-9_]+/.test(textValue) && !report.glRing) {
      if (PLAIN) {
        glRingPromise = page.evaluate(SCAN_PROGRAMS)
          .then((scan) => {
            report.postScan = scan;
            report.postScanCollisions = scanCollisions(scan);
            report.glRing = { phase, text: textValue.slice(0, 400), plain: true };
          })
          .catch(() => { /* census is diagnostic */ });
      } else {
        // Passive attribution: the ring of the last few render calls is queried while the
        // warning is fresh, before the next frames overwrite the program unit assignments.
        glRingPromise = page.evaluate(() => globalThis.__SF_GL_DRAW_ERRORS__?.snapshotRenders?.() ?? null)
          .then((ring) => { report.glRing = { phase, text: textValue.slice(0, 400), ring }; })
          .catch(() => { /* ring is diagnostic */ });
      }
    }
  });
  page.on('pageerror', (error) => {
    if (consoleLines.length < 120) consoleLines.push({ type: 'pageerror', phase, text: String((error && error.message) || error).slice(0, 400) });
  });
  // Installed before the first page script: the boot artwork's canvas and the game's renderer are
  // both instrumented from their first draw, not from whenever the harness gets around to asking.
  // --plain leaves the game completely untouched and instead diffs a sampler census taken before
  // launch against one taken the instant the driver warning arrives.
  // frame: one error drain per render, with a ring of that render's draws (cheap, default).
  // perdraw: getError around every draw — exact, and the only mode that names the draw itself.
  if (!PLAIN) await page.addInitScript({ content: `(${installGlDrawErrorObserver.toString()})({ mode: '${MODE}' });` });
  // Route parity with scripts/check-game-playable.mjs: the acceptance run marks the opening
  // cinematic as seen, so it boots straight to the menu. A probe that watches the cinematic
  // instead boots into a different state and cannot claim it covers that route.
  await page.addInitScript(() => { try { sessionStorage.setItem('sf.cinematicSeen', '1'); } catch (_) {} });
  markPhase('load');
  await page.goto(server.baseUrl, { waitUntil: 'domcontentloaded', timeout: 180_000 });
  await page.waitForFunction(() => window.SF && window.SF.state && window.SF.bus, null, { timeout: 90_000 });
  await page.waitForFunction(() => {
    const element = document.querySelector('[data-screen="mainMenu"]');
    return element && getComputedStyle(element).display !== 'none';
  }, null, { timeout: 90_000 });
  report.observer = await page.evaluate(() => globalThis.__SF_GL_DRAW_ERRORS__ ? globalThis.__SF_GL_DRAW_ERRORS__.snapshot() : null);
  if (PLAIN) {
    report.preScan = await page.evaluate(SCAN_PROGRAMS);
    report.preScanCollisions = scanCollisions(report.preScan);
    // waitForRunningFlight requires the sim clock to actually move, not merely mode==='flight'.
    report.preLaunchTick = await page.evaluate(() => {
      const state = window.SF.state;
      return { tick: state.tick, simTime: state.simTime };
    });
  }
  markPhase('launch');
  if (ROUTE === 'swarm') {
    if (!(await clickButton(page, 'Swarm'))) throw new Error('no Swarm door');
    await page.waitForTimeout(500);
  } else if (!(await clickButton(page, 'New Game'))) {
    throw new Error('no New Game button');
  } else {
    await page.waitForTimeout(400);
  }
  if (!(await clickButton(page, 'Launch'))) throw new Error('no Launch button');
  const preFlight = await page.evaluate(() => {
    const state = window.SF.state;
    return { tick: state.tick, simTime: state.simTime };
  });
  await page.waitForFunction(() => window.SF.state && window.SF.state.mode === 'flight', null, { timeout: 180_000 });
  await page.waitForFunction(({ tick, simTime }) => {
    const state = window.SF.state;
    return state && Number(state.timeScale) > 0
      && typeof state.render?.releaseOpeningPresentationHold !== 'function'
      && Number(state.tick) > tick && Number(state.simTime) > simTime;
  }, preFlight, { timeout: 60_000 });
  markPhase('flight');
  await page.evaluate(() => globalThis.__SF_GL_DRAW_ERRORS__?.setPhase('flight'));
  // Fly a little: the opening hover is not the fight the owner's capture saw. Hold thrust,
  // weave, and fire so transient VFX and every light-shadowed material have work to do.
  const started = Date.now();
  await page.mouse.move(720, 450);
  let volley = 0;
  while (Date.now() - started < FLIGHT_SECONDS * 1000) {
    await page.keyboard.down('KeyW');
    await page.mouse.move(720 + Math.round(Math.sin(volley * 0.7) * 140), 450);
    await page.mouse.down();
    await sleep(350);
    await page.mouse.up();
    await sleep(400);
    await page.keyboard.up('KeyW');
    await sleep(150);
    volley += 1;
  }
  await page.keyboard.up('KeyW');
  await sleep(500);
  report.flight = await page.evaluate(() => {
    const state = window.SF.state;
    const player = state.entities.get(state.playerId);
    return {
      mode: state.mode,
      simTime: state.simTime,
      tick: state.tick,
      entities: state.entityList.length,
      playerVisible: !!player,
      programs: state.render?.renderer?.info?.programs?.length ?? null,
      draws: state.render?.renderer?.info?.render?.calls ?? null,
    };
  });
  // The acceptance check also routes a course and writes a settings receipt through the live
  // bridge. Those summon the nav waypoint/route visuals, a material family the plain flight
  // never mounts; the GL-ERROR-1 warning appears in every full playable capture, so replay them.
  markPhase('lane-forward');
  await page.evaluate(() => {
    const state = window.SF.state;
    const player = state.entities.get(state.playerId);
    const pos = { x: (player ? player.pos.x : 0) + 4000, y: 0, z: (player ? player.pos.z : 0) + 4000 };
    window.SF.bus.emit('ui:setCourse', { pos, label: 'LANEPROBE', reason: 'laneFwdCheck' });
  });
  await page.waitForTimeout(1200);
  await page.evaluate(() => window.SF.bus.emit('settings:changed', { section: 'playable', key: 'laneProbe' }));
  await page.waitForTimeout(1200);
  markPhase('report');
  await page.evaluate(() => globalThis.__SF_GL_DRAW_ERRORS__?.attachKnownRenderer?.());
  report.observer = await page.evaluate(() => globalThis.__SF_GL_DRAW_ERRORS__ ? globalThis.__SF_GL_DRAW_ERRORS__.snapshot() : null);
  report.programScan = await page.evaluate(() => globalThis.__SF_GL_DRAW_ERRORS__ ? globalThis.__SF_GL_DRAW_ERRORS__.scanPrograms() : null);
  if (ROUNDTRIP) {
    // The playable check also saves, reloads the whole page and continues; a refused draw in the
    // load path is a different program set (boot + restore), so capture it instead of assuming
    // the first flight covered it.
    report.beforeReload = report.observer;
    report.save = { ok: false, error: null };
    try {
      markPhase('save');
      await page.keyboard.press('Escape');
      const pause = page.locator('[data-screen="pause"]');
      await pause.waitFor({ state: 'visible', timeout: 20_000 });
      await pause.getByRole('button', { name: /^Save\b/ }).click();
      const saves = page.locator('[data-screen="saveLoad"]');
      await saves.waitFor({ state: 'visible', timeout: 20_000 });
      await saves.locator('.sf-slot[data-id="quick"]').click();
      const overwrite = await page.evaluate(() => !!localStorage.getItem('sf.save.quick'));
      await saves.locator('button[data-action="save"]').click();
      if (overwrite) {
        await page.getByRole('dialog', { name: 'Overwrite save?', exact: true })
          .getByRole('button', { name: 'Overwrite', exact: true }).click().catch(() => {});
      }
      await page.waitForFunction(() => !!localStorage.getItem('sf.save.quick'), null, { timeout: 30_000 });
      await page.waitForTimeout(500);
      report.save = { ok: true, error: null };
    } catch (error) {
      report.save = { ok: false, error: String((error && error.message) || error) };
      log(`save step failed: ${report.save.error}`);
    }
    if (report.save.ok) {
      markPhase('reload');
      await page.reload({ waitUntil: 'domcontentloaded', timeout: 180_000 });
      await page.waitForFunction(() => window.SF && window.SF.state && window.SF.bus, null, { timeout: 90_000 });
      await page.waitForFunction(() => {
        const element = document.querySelector('[data-screen="mainMenu"]');
        return element && getComputedStyle(element).display !== 'none';
      }, null, { timeout: 90_000 });
      markPhase('continue');
      const clicked = await clickButton(page, 'Continue');
      if (!clicked) throw new Error('Continue button absent after saving');
      await page.waitForFunction(() => {
        const state = window.SF.state;
        const player = state && state.entities && state.entities.get(state.playerId);
        return !!(state && state.mode === 'flight' && player && player.alive);
      }, null, { timeout: 120_000 });
      await page.waitForFunction(() => {
        const state = window.SF.state;
        return state && Number(state.timeScale) > 0 && typeof state.render?.releaseOpeningPresentationHold !== 'function';
      }, null, { timeout: 60_000 });
      markPhase('loaded-flight');
      await page.evaluate(() => globalThis.__SF_GL_DRAW_ERRORS__?.setPhase('loaded-flight'));
      await page.keyboard.down('KeyW');
      await page.waitForTimeout(Math.min(FLIGHT_SECONDS, 6) * 1000);
      await page.keyboard.up('KeyW');
      // The loaded leg re-runs the same bridge receipt in the acceptance check.
      await page.evaluate(() => {
        const state = window.SF.state;
        const player = state.entities.get(state.playerId);
        const pos = { x: (player ? player.pos.x : 0) + 4000, y: 0, z: (player ? player.pos.z : 0) + 4000 };
        window.SF.bus.emit('ui:setCourse', { pos, label: 'LANEPROBE', reason: 'laneFwdCheck' });
      });
      await page.waitForTimeout(1200);
      await page.evaluate(() => window.SF.bus.emit('settings:changed', { section: 'playable', key: 'laneProbe' }));
      await page.waitForTimeout(1200);
      markPhase('report-loaded');
      await page.evaluate(() => globalThis.__SF_GL_DRAW_ERRORS__?.attachKnownRenderer?.());
      report.afterReload = await page.evaluate(() => globalThis.__SF_GL_DRAW_ERRORS__ ? globalThis.__SF_GL_DRAW_ERRORS__.snapshot() : null);
      report.programScanLoaded = await page.evaluate(() => globalThis.__SF_GL_DRAW_ERRORS__ ? globalThis.__SF_GL_DRAW_ERRORS__.scanPrograms() : null);
    }
  }
  markPhase('report');
  if (glRingPromise) await glRingPromise;
  report.completed = true;
  const invalid = (report.observer?.invalidDraws || 0)
    + (report.afterReload?.invalidDraws || 0)
    + (report.glRing ? 1 : 0);
  exitCode = invalid > 0 ? 1 : 0;
} catch (error) {
  report.error = error && error.stack ? error.stack : String(error);
  log(`FAILED: ${error && error.message || error}`);
} finally {
  try { if (browser) await browser.close(); } catch (_) { /* best effort */ }
  try { if (server) server.kill(); } catch (_) { /* best effort */ }
  report.finishedAt = new Date().toISOString();
  writeFileSync(path.join(OUT, 'report.json'), JSON.stringify(report, null, 1));
  writeFileSync(path.join(OUT, 'report.md'), markdown(report));
}

function markdown(value) {
  const lines = [];
  lines.push('# GL draw-error probe', '');
  lines.push(`Route: ${value.route} · flight ${value.flightSeconds}s · head ${value.source.head || '?'}`, '');
  lines.push(`Result: ${value.completed ? 'completed' : 'NOT completed'}${value.error ? ' — ' + value.error.split('\n')[0] : ''}`, '');
  const observer = value.observer;
  if (!observer) {
    lines.push('Observer did not install.');
  } else {
    lines.push('## Counts', '');
    lines.push('```json');
    lines.push(JSON.stringify({
      available: observer.available, contexts: observer.contexts, renderers: observer.renderers,
      drawsChecked: observer.drawsChecked, preDrawErrors: observer.preDrawErrors,
      errorsTotal: observer.errorsTotal, invalidDraws: observer.invalidDraws,
      errorsByMethod: observer.errorsByMethod, framesWithErrors: observer.framesWithErrors.length,
      notes: observer.notes,
    }, null, 1));
    lines.push('```', '');
    if (observer.witnesses.length) {
      lines.push('## Refused draws', '');
      for (const witness of observer.witnesses) {
        lines.push(`### ${witness.method} ${JSON.stringify(witness.args)} at ${witness.phase}`, '');
        lines.push('```json');
        lines.push(JSON.stringify(witness, null, 1));
        lines.push('```', '');
      }
    } else {
      lines.push('No per-draw witness was recorded.', '');
    }
    if (observer.frameWitnesses?.length) {
      lines.push('## Refused render calls', '');
      for (const frame of observer.frameWitnesses) {
        lines.push(`### ${frame.boundary} frame ${frame.frame} at ${frame.phase}: ${frame.draws} draws, errors ${JSON.stringify(frame.errors)}`, '');
        if (frame.colliding.length) {
          lines.push('Cross-type sampler units in this render:', '');
          for (const program of frame.colliding) {
            lines.push(`- ${program.name || `program#${program.program}`}: ${JSON.stringify(program.collisions)}`, '');
            lines.push('```json');
            lines.push(JSON.stringify(program.samplers, null, 1));
            lines.push('```', '');
          }
        } else {
          lines.push('No cross-type unit collision among the programs of this render; last draw:', '');
          lines.push('```json');
          lines.push(JSON.stringify(frame.lastDraw, null, 1));
          lines.push('```', '');
          lines.push('Materials in this render:', '');
          lines.push('```json');
          lines.push(JSON.stringify(frame.materials, null, 1));
          lines.push('```', '');
        }
        const others = frame.programs.filter((program) => program.collisions.length === 0);
        if (others.length) {
          lines.push(`Other programs in the render: ${others.map((p) => p.name || `#${p.program}`).join(', ')}`, '');
        }
      }
    }
  }
  if (value.observer?.drawnPrograms?.length) {
    const collisions = value.observer.drawnPrograms.filter((program) => program.collisions && program.collisions.length);
    lines.push('## Samplers of programs that actually drew', '');
    lines.push(`${value.observer.drawnPrograms.length} programs drew; ${collisions.length} had a cross-type unit collision.`, '');
    for (const program of collisions) {
      lines.push(`- program ${program.program} at ${program.phase}: ${JSON.stringify(program.collisions)}`, '');
    }
    if (!collisions.length) lines.push('(none)', '');
  }
  if (value.observer?.materialAudits?.length) {
    lines.push('## Custom materials missing a declared sampler', '');
    for (const audit of value.observer.materialAudits) {
      lines.push(`- ${audit.type} "${audit.material || '(unnamed)'}" at ${audit.phase}: ${audit.missing.join(', ')}`, '');
    }
  }
  if (value.afterReload) {
    lines.push('## Loaded-save flight', '');
    lines.push('```json');
    lines.push(JSON.stringify({
      drawsChecked: value.afterReload.drawsChecked,
      errorsTotal: value.afterReload.errorsTotal,
      invalidDraws: value.afterReload.invalidDraws,
      preDrawErrors: value.afterReload.preDrawErrors,
      framesWithErrors: value.afterReload.framesWithErrors,
      witnesses: value.afterReload.witnesses,
      materialAudits: value.afterReload.materialAudits || [],
      programCollisions: (value.afterReload.drawnPrograms || []).filter((program) => program.collisions?.length),
    }, null, 1));
    lines.push('```', '');
  }
  const glConsole = (value.console || []).filter((line) => /GL_INVALID|INVALID_OPERATION|sampler location/i.test(line.text));
  lines.push('## GL messages on the page console', '');
  if (!glConsole.length) lines.push('(none)', '');
  else for (const line of glConsole) lines.push(`- [${line.phase}] ${line.type}: ${line.text}`);
  if (value.glRing) {
    lines.push('', '## Passive ring at the refused draw', '');
    lines.push(`At ${value.glRing.phase}: ${value.glRing.text}`, '');
    if (value.glRing.plain) {
      lines.push(`Post-warning collision candidates: ${JSON.stringify(value.postScanCollisions)}`, '');
      if (value.preScan && value.postScan) {
        const before = new Map((value.preScan.rows || []).map((row) => [row.name + '|' + row.cacheKey + '|' + row.usedTimes, row]));
        const changed = [];
        for (const row of value.postScan.rows || []) {
          const key = row.name + '|' + row.cacheKey + '|' + row.usedTimes;
          const previous = before.get(key);
          const prevUnits = previous ? previous.samplers.map((s) => s.unit).join(',') : '(absent)';
          const nowUnits = row.samplers.map((s) => s.unit).join(',');
          if (!previous || prevUnits !== nowUnits) changed.push({ name: row.name || row.cacheKey, before: prevUnits, after: nowUnits, samplers: row.samplers });
        }
        lines.push('Programs whose sampler units changed between the pre-launch census and the warning:', '');
        lines.push('```json');
        lines.push(JSON.stringify(changed.slice(0, 40), null, 1));
        lines.push('```', '');
      }
    } else {
      lines.push('```json');
      lines.push(JSON.stringify(value.glRing.ring, null, 1));
      lines.push('```', '');
    }
  }
  return lines.join('\n') + '\n';
}

const observer = report.observer;
console.log(JSON.stringify({
  out: OUT,
  completed: report.completed,
  error: report.error ? report.error.split('\n')[0] : null,
  drawsChecked: observer?.drawsChecked ?? null,
  invalidDraws: observer?.invalidDraws ?? null,
  errorsTotal: observer?.errorsTotal ?? null,
  witnesses: observer?.witnesses?.map((witness) => ({
    method: witness.method,
    program: witness.program?.three?.name || witness.program?.name || null,
    samplers: witness.program?.samplers,
    collisions: witness.program?.collisions,
    missingFromMaterial: witness.program?.missingFromMaterial,
    material: witness.material && `${witness.material.name || witness.material.type}`,
  })) ?? [],
  programCollisions: (observer?.drawnPrograms || []).filter((program) => program.collisions?.length).map((program) => ({
    program: program.program,
    phase: program.phase,
    collisions: program.collisions,
    samplers: program.samplers,
  })),
  materialAudits: observer?.materialAudits ?? [],
  postScanCollisions: report.postScanCollisions ?? null,
  preScanCollisions: report.preScanCollisions ?? null,
  frameWitnesses: (observer?.frameWitnesses || []).map((frame) => ({
    boundary: frame.boundary,
    phase: frame.phase,
    frame: frame.frame,
    errors: frame.errors,
    draws: frame.draws,
    colliding: frame.colliding,
    lastDraw: frame.lastDraw,
  })),
  loaded: report.afterReload ? {
    drawsChecked: report.afterReload.drawsChecked,
    invalidDraws: report.afterReload.invalidDraws,
    errorsTotal: report.afterReload.errorsTotal,
    programCollisions: (report.afterReload.drawnPrograms || []).filter((program) => program.collisions?.length).map((program) => ({
      program: program.program,
      phase: program.phase,
      collisions: program.collisions,
      samplers: program.samplers,
    })),
    materialAudits: report.afterReload.materialAudits ?? [],
  } : null,
}, null, 2));
process.exit(exitCode);
