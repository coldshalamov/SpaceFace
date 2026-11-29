// Fleet look: render authored ships through the live renderer and material path.
//   node scripts/fleet-look.mjs --file=wholeships/hornet_production_v1.glb --views=chase,close,inspect
//   node scripts/fleet-look.mjs --def=ship_kestrel --views=close,inspect
//   node scripts/fleet-look.mjs --bombs=bomb_frag,bomb_goo --views=chase,close
//   node scripts/fleet-look.mjs --fauna=archive_crab,black_sail --views=chase,close
//   node scripts/fleet-look.mjs --conduit-network=lane,power --views=work,site
//   node scripts/fleet-look.mjs --machines=witness,debris_sorter,pylon --views=close,inspect
//   node scripts/fleet-look.mjs --character=ruckus --views=chase,close,inspect   # per-LOD body shots
//     (--character-parts=body,core --character-lods=0,1,2 narrow the matrix; characters build
//      through the live visual-factory route, not the ship/place GLB part contract)
//   node scripts/fleet-look.mjs --proc-preview=character:bracket,optic-cell:stone:variant2,kestrel-hero \
//     --views=chase,close,inspect   # procedural presentation route (story characters via their
//     system entity specs, optic cells via the asteroid optic skin, kestrel-hero via
//     buildKestrelHero — the Shipworks preview body)
//   node scripts/fleet-look.mjs --fleet            # every live wholeship, contact sheet per view
//   node scripts/fleet-look.mjs --fleet --sector=sector_vesta_forge   # under that sector's light rig
//   --dist=<multiplier> pulls every view's camera back along its view ray (oversized hulls).
// Output: .devshots/fleet-look/<name>_<view>.png (+ report.json). Crops chase/close to the ship.
import { spawn } from 'node:child_process';
import { createServer as createNetServer } from 'node:net';
import { existsSync, mkdirSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { loadPlaywright } from './lib/load-playwright.mjs';
import { navigateToFleetLookReady } from './lib/fleetLookReadiness.mjs';
import { killProcessTree } from './lib/validationProcessControl.mjs';
import { inheritedOwnerHoldsLock } from './lib/gameLockOwnership.mjs';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const args = Object.fromEntries(process.argv.slice(2).map((a) => {
  const [k, ...v] = a.replace(/^--/, '').split('=');
  return [k, v.length ? v.join('=') : true];
}));
const OUT = ROOT + (args.out || '.devshots/fleet-look') + '/';
const views = String(args.views || (args['conduit-network'] ? 'work,site' : 'chase,close,inspect')).split(',');
const SHOT_TIMEOUT_MS = Number(args.timeout || 600) * 1000;
// --dist=<multiplier>: camera-distance override passed to the shot's camera math (oversized
// hulls/structures whose auto-framing would otherwise sit inside the bounding radius). A scalar
// applies to every view; 'view:mult' pairs (comma-separated) override per view, e.g.
// --dist=chase:0.2 pulls only the chase camera in.
const DIST_SPEC = args.dist != null && args.dist !== true ? String(args.dist) : undefined;
let DIST_MULT;
const DIST_BY_VIEW = {};
if (DIST_SPEC != null) {
  if (/^\d*\.?\d+$/.test(DIST_SPEC)) {
    DIST_MULT = Number(DIST_SPEC);
  } else {
    for (const pair of DIST_SPEC.split(',')) {
      const [view, raw] = pair.split(':');
      const value = Number(raw);
      if (!view || !Number.isFinite(value) || value <= 0) {
        throw new Error(`--dist pair requires <view>:<positive number>, got '${pair}'`);
      }
      DIST_BY_VIEW[view] = value;
    }
  }
}
if (DIST_MULT !== undefined && (!Number.isFinite(DIST_MULT) || DIST_MULT <= 0)) {
  throw new Error('--dist=<multiplier> requires a positive number');
}
const RUN_STARTED_AT_UTC = new Date().toISOString();
const RUN_ID = `${process.pid}-${RUN_STARTED_AT_UTC.replace(/[:.]/g, '-')}`;
const PARTIAL_REPORT_PATH = `${OUT}report.partial-${RUN_ID}.json`;

// Every forge body (tools/blender/forge/fleet.json), from its live release file.
const FORGE_FLEET = JSON.parse((await import('node:fs')).readFileSync(new URL('../tools/blender/forge/fleet.json', import.meta.url), 'utf8')).ships;
// Places release under their own parts directory (publish.mjs uses the same rule).
export const forgeReleaseFile = (entry) => `${entry.layout === 'place' ? (entry.parts_dir || 'places') : 'wholeships'}/${entry.file}.glb`;
export const LIVE_FLEET = Object.entries(FORGE_FLEET).map(([name, entry]) => [name, { file: forgeReleaseFile(entry) }]);

async function findFreePort(start) {
  for (let port = start; port < start + 80; port++) {
    const free = await new Promise((resolve) => {
      const s = createNetServer();
      s.once('error', () => resolve(false));
      s.once('listening', () => s.close(() => resolve(true)));
      s.listen(port, '127.0.0.1');
    });
    if (free) return port;
  }
  throw new Error('no free port');
}

async function startServer() {
  const port = await findFreePort(8420 + Math.floor(Math.random() * 600));
  const url = `http://127.0.0.1:${port}/`;
  const child = spawn(process.execPath, ['server.js', String(port)], {
    cwd: ROOT, stdio: ['ignore', 'pipe', 'inherit'], windowsHide: true,
    detached: process.platform !== 'win32',
    env: { ...process.env, SPACEFACE_PLAYER_STORE_DIR: '' },
  });
  const closed = new Promise((resolve) => child.once('close', resolve));
  let onData;
  const ready = new Promise((resolve, reject) => {
    let stdout = '';
    onData = (chunk) => {
      stdout = (stdout + chunk).slice(-4096);
      if (stdout.includes(`SpaceFace dev server running -> ${url}`)) resolve();
    };
    child.stdout.on('data', onData);
    child.on('error', reject);
    child.once('exit', (code, signal) => reject(new Error(`fleet-look server exited at startup (${signal || code})`)));
  });
  const server = {
    url,
    async close() {
      if (child.pid && child.exitCode === null && child.signalCode === null) {
        await within(() => killProcessTree(child.pid), 5000, 'server process tree termination');
      }
      await within(() => closed, 5000, 'server exit');
    },
  };
  try {
    await within(() => ready, 30_000, 'server startup');
    return server;
  } catch (error) {
    try { await server.close(); }
    catch (cleanupError) { throw new AggregateError([error, cleanupError], error.message); }
    throw error;
  } finally {
    child.stdout.off('data', onData);
    child.stdout.resume();
  }
}

async function within(operation, timeoutMs, label) {
  const controller = new AbortController();
  try {
    return await Promise.race([
      Promise.resolve().then(operation),
      delay(timeoutMs, undefined, { signal: controller.signal })
        .then(() => { throw new Error(`fleet-look ${label} timed out after ${timeoutMs}ms`); }),
    ]);
  } finally {
    controller.abort();
  }
}

function cropBox(buf, PNG, pad = 24) {
  const img = PNG.sync.read(buf);
  const { width, height, data } = img;
  // background = the corner pixel luminance; find pixels meaningfully brighter / different
  let minX = width, minY = height, maxX = -1, maxY = -1;
  const bg = [data[0], data[1], data[2]];
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const i = (y * width + x) * 4;
    const d = Math.abs(data[i] - bg[0]) + Math.abs(data[i + 1] - bg[1]) + Math.abs(data[i + 2] - bg[2]);
    if (d > 60) { if (x < minX) minX = x; if (x > maxX) maxX = x; if (y < minY) minY = y; if (y > maxY) maxY = y; }
  }
  return { width, height, minX, minY, maxX, maxY };
}

const CROPS = { chase: [480, 300], close: [1000, 620] };
const sharp = (await import('sharp')).default;

async function contactSheet(view, entries) {
  const tiles = entries.filter((e) => e.view === view && e.file);
  if (!tiles.length) return;
  const meta = await sharp(tiles[0].file).metadata();
  const tw = Math.min(meta.width, 640), th = Math.round(meta.height * tw / meta.width);
  const cols = Math.min(4, tiles.length), rows = Math.ceil(tiles.length / cols);
  const composites = [];
  for (let i = 0; i < tiles.length; i++) {
    const x = (i % cols) * tw, y = Math.floor(i / cols) * th;
    composites.push({ input: await sharp(tiles[i].file).resize(tw, th).png().toBuffer(), left: x, top: y });
    const svg = `<svg width="${tw}" height="28"><rect width="100%" height="28" fill="black" fill-opacity="0.55"/><text x="8" y="20" font-family="sans-serif" font-size="18" fill="white">${tiles[i].name}</text></svg>`;
    composites.push({ input: Buffer.from(svg), left: x, top: y });
  }
  await sharp({ create: { width: cols * tw, height: rows * th, channels: 3, background: '#000' } })
    .composite(composites).png().toFile(`${OUT}_sheet_${view}.png`);
}

export async function runFleetLookPreview({ chromium, start = startServer, env = process.env, lifecycleMs = 30_000, closeMs = 5000 }, capture) {
  let server;
  let browserServer;
  let operationError;
  try {
    server = await start();
    // BrowserServer owns this Chromium process even if connecting or creating the page fails.
    browserServer = await chromium.launchServer({
      headless: true,
      host: '127.0.0.1',
      timeout: lifecycleMs,
      executablePath: env.SF_CHROMIUM || (existsSync('/opt/pw-browsers/chromium') ? '/opt/pw-browsers/chromium' : undefined),
      args: ['--mute-audio', '--disable-background-timer-throttling',
        ...(env.SF_GL === 'd3d11'
          ? ['--use-angle=d3d11', '--enable-gpu']
          : ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'])],
    });
    const browser = await chromium.connect(browserServer.wsEndpoint(), { timeout: lifecycleMs });
    const page = await within(
      () => browser.newPage({ viewport: { width: 1600, height: 1000 }, deviceScaleFactor: 1 }),
      lifecycleMs, 'page creation',
    );
    return await capture(page, server);
  } catch (error) {
    operationError = error;
    throw error;
  } finally {
    const cleanup = [];
    if (browserServer) {
      try { await within(() => browserServer.close(), closeMs, 'browser shutdown'); }
      catch (closeError) {
        try { await within(() => browserServer.kill(), closeMs, 'browser termination'); }
        catch (killError) { cleanup.push(closeError, killError); }
      }
    }
    if (server) {
      try { await server.close(); }
      catch (error) { cleanup.push(error); }
    }
    if (cleanup.length) {
      if (operationError) cleanup.unshift(operationError);
      throw new AggregateError(cleanup, operationError?.message || 'fleet-look cleanup failed');
    }
  }
}

export function withFleetLookShotDeadline(operation, { timeoutMs, name, view, state, onTimeout } = {}) {
  if (typeof operation !== 'function') throw new TypeError('fleet-look shot operation must be a function');
  if (!Number.isFinite(timeoutMs) || timeoutMs < 1) throw new RangeError('fleet-look shot timeout must be a positive finite number');
  let timer = null;
  const work = Promise.resolve().then(operation);
  const deadline = new Promise((_, reject) => {
    timer = setTimeout(() => {
      const stage = String(state?.stage || 'unknown');
      const error = new Error(`fleet-look shot timed out after ${timeoutMs}ms: ${name}/${view} at ${stage}`);
      error.code = 'FLEET_LOOK_SHOT_TIMEOUT';
      error.shot = { name: String(name || ''), view: String(view || ''), stage };
      if (state && typeof state === 'object') {
        state.expired = true;
        state.timeoutError = error;
      }
      try { onTimeout?.(error); }
      catch (reportError) { error.partialReportError = String(reportError?.message || reportError).slice(0, 300); }
      reject(error);
    }, timeoutMs);
  });
  return Promise.race([work, deadline]).finally(() => {
    if (timer != null) clearTimeout(timer);
  });
}

async function captureFleetLook(page, server) {
  mkdirSync(OUT, { recursive: true });
  const report = [];
  const logs = [];
  page.on('console', (m) => {
    if (logs.length < 80 && (m.type() === 'error' || m.type() === 'warning')) logs.push(m.text().slice(0, 300));
  });
  page.on('pageerror', (e) => {
    if (logs.length < 80) logs.push('PAGEERROR ' + String(e).slice(0, 300));
  });
  if (args.illustrated === '0') {
    await within(() => page.addInitScript(() => { globalThis.__SF_FORGE_ILLUSTRATED__ = false; }), 30_000, 'illustrated preset');
  }
  if (args.init) await within(() => page.addInitScript(String(args.init)), 30_000, 'init script');
  // 'commit' not 'load': the game's asset preload can hold the load event for minutes under
  // SwiftShader; scripts run fine once navigation commits (same workaround as flight-look).
  try {
    await navigateToFleetLookReady(page, server.url + '?dev=fleetlook', { timeoutMs: SHOT_TIMEOUT_MS });
  } catch (error) {
    writeFileSync(PARTIAL_REPORT_PATH, `${JSON.stringify({
      runId: RUN_ID, startedAtUtc: RUN_STARTED_AT_UTC,
      error: String(error), code: error?.code || null, stage: 'startup', logs,
    }, null, 2)}\n`);
    throw error;
  }
  // --sector=<id> applies that sector's authored light rig (sectorVisualProfiles) to the live
  // lights so bodies can be judged under e.g. Vesta's hot key or Pallas's cold one.
  if (args.sector) {
    const ok = await within(() => page.evaluate((id) => window.SF_fleetLook.setSector(id), String(args.sector)), SHOT_TIMEOUT_MS, 'sector setup');
    console.log('sector', args.sector, ok ? 'rig applied' : 'UNKNOWN SECTOR — Helios rig kept');
  }
  // let env map bake
  await delay(3000);
  // Look bench switches. They apply on the first shot's isolate(), so prime one frame first.
  //   --mood=<id>            snap to a mood from src/data/lookMoods.js
  //   --tune='{"surface":{"coat":1.4},"post":{"ink":0}}'   overwrite single Look values
  //   --post='{"bloomStrength":0.8}'  --lights='{"key":3.0}'   raw composite / rig intensities
  const lookSwitches = async () => {
    if (args.mood) await page.evaluate((id) => window.SF_fleetLook.setMood(id), String(args.mood));
    if (args.tune) await page.evaluate((p) => window.SF_fleetLook.tune(p), JSON.parse(String(args.tune)));
    if (args.post) await page.evaluate((p) => window.SF_fleetLook.post(p), JSON.parse(String(args.post)));
    if (args.lights) await page.evaluate((p) => window.SF_fleetLook.lights(p), JSON.parse(String(args.lights)));
  };

  let targets;
  if (args.asteroids) {
    const types = String(args.asteroids).split(',');
    const variants = String(args.variants || '0,1,2,3,4').split(',').map(Number);
    const lods = String(args.lods || 'lod0,lod1,lod2').split(',');
    if (args.asteroids === true || types.some((id) => !/^ast_[a-z_]+$/.test(id)) || variants.some((v) => !Number.isInteger(v) || v < 0 || v > 4) || lods.some((lod) => !/^lod[012]$/.test(lod))) throw new Error('invalid asteroid types, variants or lods');
    targets = types.flatMap((type) => variants.flatMap((variant) => lods.map((lod) => [`${type}_variant${variant}_${lod}`, { asteroidType: type, asteroidVariant: variant, asteroidLod: lod }])));
  }
  else if (args.fauna) {
    const ids = String(args.fauna).split(',');
    if (args.fauna === true || ids.some((id) => !/^[a-z0-9_]+$/.test(id))) throw new Error('--fauna requires comma-separated species IDs');
    if (args['fauna-aggregate'] && (ids.length !== 1 || ids[0] !== 'veil_ray')) throw new Error('--fauna-aggregate requires only veil_ray');
    targets = ids.map((id) => [id, { faunaId: id,
      ...(args['fauna-site'] ? { faunaSite: String(args['fauna-site']) } : {}),
      ...(args['fauna-aggregate'] ? { faunaAggregate: true } : {}) }]);
  }
  else if (args.bombs) targets = String(args.bombs).split(',').map((id) => [id, { bombId: id }]);
  else if (args['conduit-network']) {
    const families = String(args['conduit-network']).split(',');
    if (args['conduit-network'] === true || families.some((f) => f !== 'lane' && f !== 'power')) {
      throw new Error('--conduit-network requires comma-separated family IDs (lane, power)');
    }
    targets = families.map((family) => [`conduit_network_${family}`, { conduitNetworkFamily: family }]);
  }
  else if (args.machines) {
    const ids = String(args.machines).split(',');
    if (args.machines === true || ids.some((id) => !/^[a-z0-9_]+$/.test(id))) {
      throw new Error('--machines requires comma-separated machine or prop IDs');
    }
    const rawStates = args['machine-states'] || args['machine-state'];
    const states = rawStates ? String(rawStates).split(',') : [null];
    if (states.some((s) => s !== null && s !== 'idle' && s !== 'working')) {
      throw new Error('--machine-state(s) must be idle or working');
    }
    const machineTime = args['machine-time'] != null ? Number(args['machine-time']) : undefined;
    const machineRadius = args['machine-radius'] != null ? Number(args['machine-radius']) : undefined;
    if (machineTime !== undefined && !Number.isFinite(machineTime)) throw new Error('--machine-time must be a finite number');
    if (machineRadius !== undefined && (!Number.isFinite(machineRadius) || machineRadius <= 0)) throw new Error('--machine-radius must be a positive number');
    const multiState = states.length > 1;
    targets = ids.flatMap((id) => states.map((st) => [
      multiState && st ? `${id}_${st}` : id,
      {
        machineId: id,
        ...(st ? { machineState: st } : {}),
        ...(machineTime !== undefined ? { machineTime } : {}),
        ...(machineRadius !== undefined ? { machineRadius } : {}),
      },
    ]));
  }
  else if (args.character) {
    const ids = String(args.character).split(',');
    const parts = String(args['character-parts'] || 'body').split(',');
    const lods = String(args['character-lods'] || '0,1,2').split(',').map(Number);
    if (args.character === true || ids.some((id) => !/^[a-z0-9_]+$/.test(id))
      || parts.some((p) => !/^[a-z0-9_]+$/.test(p))
      || lods.some((l) => !Number.isInteger(l) || l < 0 || l > 2)) {
      throw new Error('--character requires comma-separated character IDs '
        + '(--character-parts, --character-lods=0..2 optional)');
    }
    targets = ids.flatMap((id) => parts.flatMap((part) => lods.map((lod) => [
      `${id}-${part}-lod${lod}`,
      { characterId: id, characterPart: part, characterLod: lod },
    ])));
  }
  else if (args['proc-preview']) {
    const PROC_CHARACTERS = ['bracket', 'morrow', 'ravel', 'rubric', 'ruud', 'solstice', 'vesper'];
    const PROC_OPTIC_KINDS = ['stone', 'metal', 'diamond', 'spent'];
    const specs = String(args['proc-preview']).split(',');
    if (args['proc-preview'] === true) throw new Error('--proc-preview requires comma-separated specs');
    targets = specs.map((raw) => {
      const seg = raw.split(':');
      const family = seg[0];
      if (family === 'kestrel-hero' || (family === 'presentation' && seg[1] === 'kestrel-hero')) {
        return ['procpreview-kestrel-hero', { procPreview: { kestrelHero: true } }];
      }
      if (family === 'character' && PROC_CHARACTERS.includes(seg[1])) {
        const name = seg[1];
        const part = seg[2] || undefined;
        if (part && !/^[a-z0-9]+$/.test(part)) throw new Error(`bad character part in --proc-preview=${raw}`);
        const label = part && part !== ({ bracket: 'keeper', ravel: 'core', rubric: 'body', ruud: 'suit', solstice: 'core', vesper: 'hub' }[name] || 'hub')
          ? `${name}-${part}` : name;
        return [`procpreview-character-${label}`, { procPreview: { character: name, ...(part ? { part } : {}) } }];
      }
      if (family === 'optic-cell' && PROC_OPTIC_KINDS.includes(seg[1])) {
        const kind = seg[1];
        let variant = 0;
        if (seg[2] !== undefined) {
          const m = /^variant([0-4])$/.exec(seg[2]);
          if (!m) throw new Error(`bad optic variant in --proc-preview=${raw} (want variant0..4)`);
          variant = Number(m[1]);
        }
        return [`procpreview-optic-cell-${kind}-variant${variant}`, { procPreview: { optic: kind, variant } }];
      }
      throw new Error(`unknown --proc-preview spec '${raw}' (want character:<name>[:part], optic-cell:<kind>[:variantN], kestrel-hero)`);
    });
  }
  else if (args.fleet) targets = LIVE_FLEET.filter(([n]) => !args.only || String(args.only).split(',').includes(n));
  else if (args.files) targets = String(args.files).split(',').map((f) => [f.split('/').pop().replace('.glb', ''), { file: f }]);
  else if (args.file) targets = [[args.name || String(args.file).split('/').pop().replace('.glb', ''), { file: args.file }]];
  else if (args.def) targets = [[args.name || String(args.def).replace('ship_', ''), { defId: args.def }]];
  else throw new Error('pass --fauna, --bombs, --conduit-network, --machines, --character, --proc-preview, --file, --def or --fleet');

  for (const [name, spec] of targets) {
    for (const view of views) {
      const t0 = Date.now();
      const shotState = { stage: 'prepare', expired: false, timeoutError: null };
      try {
        const shot = await withFleetLookShotDeadline(async () => {
          let res;
          for (let attempt = 0; attempt < 4; attempt++) {
            const attemptLabel = attempt + 1;
            shotState.stage = `prepare-shot-${attemptLabel}`;
            const shotSpec = { ...spec, view, heading: Number(args.heading || 0), yaw: Number(args.yaw || 0), ...(args.ab ? { ab: JSON.parse(String(args.ab)) } : {}),
              ...(DIST_MULT !== undefined || DIST_BY_VIEW[view] !== undefined
                ? { dist: DIST_BY_VIEW[view] ?? DIST_MULT } : {}),
              // --appearance='{"decalId":"concord"}' poses the hull with that paint record;
              // --factionId=<id> poses it as that faction's NPC (palette + default stencils).
              ...(args.appearance ? { appearance: JSON.parse(String(args.appearance)) } : {}),
              ...(args.factionId ? { factionId: String(args.factionId) } : {}) };
            if (args.mood || args.tune || args.post || args.lights) {
              // isolate() re-applies the sector rig and mood on the first shot; shoot once to settle
              // it, apply the switches over the settled state, then take the real frame.
              if (!lookSwitches.primed) {
                shotState.stage = `prime-render-${attemptLabel}`;
                await page.evaluate((o) => window.SF_fleetLook.shoot(o), shotSpec);
                if (shotState.expired) throw shotState.timeoutError;
                lookSwitches.primed = true;
              }
              shotState.stage = `apply-look-${attemptLabel}`;
              await lookSwitches();
              if (shotState.expired) throw shotState.timeoutError;
            }
            shotState.stage = `render-${attemptLabel}`;
            res = await page.evaluate(async (o) => {
              const r = await window.SF_fleetLook.shoot(o);
              return r;
            }, shotSpec);
            if (shotState.expired) throw shotState.timeoutError;
            // Under a busy CPU the first frames can present before shaders finish linking: a blank
            // frame has almost no bright pixels. Re-shoot instead of reporting an empty ship.
            // Measure the region the file actually keeps — chase/close crop the center, and a
            // starfield passes any full-frame threshold, which is how the first cold body of a
            // fleet run once shipped an empty chase frame (hornet, 2026-10-24: zero warm pixels).
            shotState.stage = `inspect-render-${attemptLabel}`;
            let frame = sharp(Buffer.from(res.url.split(',')[1], 'base64'));
            if (CROPS[view]) {
              const [cw, ch] = CROPS[view];
              frame = frame.extract({ left: Math.round((1600 - cw) / 2), top: Math.round((1000 - ch) / 2), width: cw, height: ch });
            }
            const stats = await frame.stats();
            if (shotState.expired) throw shotState.timeoutError;
            const lit = stats.channels.slice(0, 3).reduce((a, c) => a + c.max, 0);
            const spread = stats.channels.slice(0, 3).reduce((a, c) => a + c.stdev, 0);
            if (res.drawObservation?.draws > 0 && lit > 300 && spread > 6) break;
            console.log('  blank frame, re-shooting', name, view);
            shotState.stage = `blank-frame-retry-wait-${attemptLabel}`;
            await page.waitForTimeout(4000);
            if (shotState.expired) throw shotState.timeoutError;
          }
          if (shotState.expired) throw shotState.timeoutError;
          if (!(res?.drawObservation?.draws > 0)) {
            throw new Error(`fleet-look produced no target draws after retries: ${name}/${view} `
              + JSON.stringify({ authored: res?.authoredVerdict ?? null, draws: res?.drawObservation?.draws ?? null }));
          }
          const buf = Buffer.from(res.url.split(',')[1], 'base64');
          const file = `${OUT}${name}_${view}.png`;
          const crop = CROPS[view];
          if (crop) {
            shotState.stage = 'write-cropped-image';
            const left = Math.round((1600 - crop[0]) / 2), top = Math.round((1000 - crop[1]) / 2);
            const pendingFile = `${file}.pending-${RUN_ID}`;
            try {
              await sharp(buf).extract({ left, top, width: crop[0], height: crop[1] }).png().toFile(pendingFile);
              if (shotState.expired) throw shotState.timeoutError;
              renameSync(pendingFile, file);
            } catch (error) {
              try { unlinkSync(pendingFile); } catch (_) { /* no temporary image was created */ }
              throw error;
            }
          } else {
            shotState.stage = 'write-image';
            if (shotState.expired) throw shotState.timeoutError;
            writeFileSync(file, buf);
          }
          return { res, file };
        }, {
          timeoutMs: SHOT_TIMEOUT_MS,
          name,
          view,
          state: shotState,
          onTimeout(error) {
            const failure = {
              name,
              view,
              timeoutMs: SHOT_TIMEOUT_MS,
              stage: shotState.stage,
              error: String(error?.message || error).slice(0, 500),
            };
            const completed = new Set(report.filter((entry) => entry.file).map((entry) => `${entry.name}\0${entry.view}`));
            const pendingShots = targets.flatMap(([targetName]) => views
              .filter((targetView) => !completed.has(`${targetName}\0${targetView}`))
              .map((targetView) => ({ name: targetName, view: targetView })));
            const partial = {
              schema: 'spaceface.fleetLookPartial.v1',
              status: 'aborted',
              runId: RUN_ID,
              startedAtUtc: RUN_STARTED_AT_UTC,
              abortedAtUtc: new Date().toISOString(),
              outputRoot: OUT,
              shotTimeoutMs: SHOT_TIMEOUT_MS,
              currentFailure: failure,
              completedShotCount: completed.size,
              pendingShots,
              report: [...report, failure],
              logs,
            };
            try { writeFileSync(PARTIAL_REPORT_PATH, `${JSON.stringify(partial, null, 2)}\n`); }
            catch (writeError) { error.partialReportError = String(writeError?.message || writeError).slice(0, 300); }
          },
        });
        const { res, file } = shot;
        report.push({ name, view, file, ok: res.ok, size: res.size, radius: res.radius, identity: res.identity, drawObservation: res.drawObservation, ...(res.lodObservation ? { lodObservation: res.lodObservation } : {}), materials: view === views[0] ? res.materials : undefined, ms: Date.now() - t0 });
        const lodNote = res.lodObservation ? ` lod=${res.lodObservation.activeLods.join(',')} px=${res.lodObservation.projectedCellPx} dist=${res.lodObservation.cameraDistance}` : '';
        console.log('shot', name, view, `${Date.now() - t0}ms${lodNote}`, res.ok ? '' : '(authored swap not confirmed)');
      } catch (err) {
        let innerStage = null;
        if (err?.code === 'FLEET_LOOK_SHOT_TIMEOUT') {
          try {
            innerStage = await within(() => page.evaluate(() => window.__SF_fleetLookStage || null), 1000, 'shot stage diagnostic');
          } catch (_) {}
        }
        report.push({ name, view, error: String(err).slice(0, 500), ...(err?.code === 'FLEET_LOOK_SHOT_TIMEOUT' ? { timedOut: true, stage: shotState.stage, innerStage, timeoutMs: SHOT_TIMEOUT_MS } : {}) });
        console.log('FAIL', name, view, String(err).slice(0, 200), innerStage ? `(innerStage=${innerStage})` : '');
        if (err?.code === 'FLEET_LOOK_SHOT_TIMEOUT') throw err;
        continue;
      }
    }
  }
  if (targets.length > 1) for (const v of views) await contactSheet(v, report);
  let assetRuntime = null;
  try { assetRuntime = await within(() => page.evaluate(() => window.SF_fleetLook.assetDiagnostics()), 5000, 'asset diagnostics'); }
  catch (error) { assetRuntime = { error: String(error) }; }
  writeFileSync(OUT + 'report.json', JSON.stringify({ report, logs, assetRuntime }, null, 2));
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  if (inheritedOwnerHoldsLock()) {
    const { chromium } = await loadPlaywright({ disposableScratch: true });
    await runFleetLookPreview({ chromium }, captureFleetLook);
  } else {
    const lock = fileURLToPath(new URL('./fleet/game-lock.mjs', import.meta.url));
    const child = spawn(process.execPath, [lock, 'run', '--', 'node', ...process.execArgv, ...process.argv.slice(1)], {
      cwd: ROOT, stdio: 'inherit', windowsHide: true,
    });
    const windows = process.platform === 'win32';
    const signals = windows ? ['SIGINT', 'SIGBREAK'] : ['SIGINT', 'SIGTERM'];
    const forward = signal => { if (!windows) child.kill(signal); };
    for (const signal of signals) process.on(signal, forward);
    try {
      process.exitCode = await new Promise((resolve, reject) => {
        child.once('error', reject);
        child.once('close', code => resolve(code ?? 1));
      });
    } finally {
      for (const signal of signals) process.off(signal, forward);
    }
  }
}
