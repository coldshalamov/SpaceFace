// OWNER BASELINE probe (measurement engineer, 2026-11-28). One honest capture of the desktop game as
// the owner plays it: Electron, the default window renderer, a 1920x1080 drawing buffer (1536x864 CSS
// px at 1.25), his saved video settings (copied read-only), a window that never takes focus, the
// player's one-file sim worker, and a focused player's scheduling applied by hand (an unfocused
// window never gets it from the shell).
//
//   node scripts/fleet/game-lock.mjs run -- node scripts/probe-owner-baseline.mjs \
//     --capture=swarm|adventure|arena --out=<dir> [--profile=<name>] [--rounds=10] [--max-min=30]
//     [--minutes=8] [--arenas=helios_core,asteroid_mill,...] [--no-invuln] [--analyze-only]
//     [--pin-reference]  swarm only: generate the deterministic round-N reference input tape,
//                       replay it in the production worker, and score sim seconds 10-120.
//                       The tape is cached under .devshots/perf; --refresh-reference-tape remakes it.
//     [--web-root=build/show-<sha>]  measure that frozen show build instead of the live tree;
//     [--print-web-root]            name the served root without booting (receipt evidence).
//
// swarm     title -> Swarm door -> Launch round 1 -> rounds 1..N through the ordinary screens. The
//           pilot is invulnerable (bus event debug:invulnerable {probe:true}, re-sent every second)
//           so the run measures flight. After round N the switch goes off, the ship dies, Run Over
//           is captured, Again is pressed and Again -> control is timed.
// adventure title -> New Game -> Launch -> the taught opening for --minutes.
// arena     the Swarm launch seam, one arena after another in one boot; programs linked at each entry.
//
// It never changes the frame cap, never pauses, never reads GPU timers. Everything is sampled in
// the page and drained to <out>/raw.ndjson every 20 s, so a killed run still reports. Screenshots
// and owner scans are stamped; the frame statistics are given with and without those windows.
import { appendFileSync, copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { describePlayerWebRoot, isolatedEvidencePlayerWebRootEnv, resolvePlayerWebRoot } from './lib/playerWebRoot.mjs';

const args = process.argv.slice(2);
if (args.includes('--help') || args.includes('-h')) {
  console.log([
    'Usage: node scripts/probe-owner-baseline.mjs --help | -h',
    '       node scripts/probe-owner-baseline.mjs --print-web-root [--web-root=<dir>]',
    '       node scripts/probe-owner-baseline.mjs --analyze-only --out=<dir> [--until-s=<seconds>]',
    '       node scripts/fleet/game-lock.mjs run -- node scripts/probe-owner-baseline.mjs [capture options]',
    '',
    'Help and --print-web-root exit without launching the game or writing capture files.',
    '--analyze-only reads raw.ndjson and updates report.json in an existing capture directory.',
    '',
    'Capture options',
    '  --capture=swarm|adventure|arena    Choose the route (default swarm).',
    '  --out=<dir>                       Write evidence here (default .devshots/director/polish/baseline/<capture>).',
    '  --web-root=<dir>                  Serve an existing player build (default live tree).',
    '  --profile=<name>                  Reuse a named isolated Electron profile.',
    '  --minutes=<n>, --max-min=<n>       Set the Swarm or Adventure flight window in minutes (default 30).',
    '  --rounds=<n>                      Set the Swarm round limit (default 10, or 99 with --minutes).',
    '  --skip-planned-death              Omit the additional Swarm Run Over and Again check.',
    '  --no-invuln                       Disable probe invulnerability.',
    '  --arenas=<name,name,...>          Choose the rooms for an arena capture.',
    '  --start-round=<n>, --hull=<id>     Start Swarm through its direct launch seam.',
    '  --boss-cap-s=<seconds>             Set the Swarm boss wait (default 480).',
    '  --title-dwell=<seconds>            Wait on the title before Launch (default 0).',
    '  --no-title-warm                   Disable the title preparation pass for comparison.',
    '  --shot-period=<seconds>            Set the screenshot interval (default 10).',
    '  --line-hold-s=<seconds>             Set how long the pilot keeps a latched body (default 1.8).',
    '  --texture-admission=off           Use the earlier texture admission behavior (alias --no-texture-admission).',
    '  --presented-hold=report            Record draw holds without enforcing them.',
    '  --page-hook=<file>                 Install a capture script in the game page.',
    '  --pin-reference                   Replay the reference input tape in Swarm starting at round 2 or later.',
    '  --refresh-reference-tape          Regenerate the pinned reference tape.',
    '  --reference-tape-steps=<n>         Set reference tape length (default 7200 ticks).',
    '  --reference-window-start=<s>      Set reference scoring start (default 10 sim seconds).',
    '  --reference-window-end=<s>        Set reference scoring end (default 120 sim seconds).',
    '  --until-s=<seconds>                Limit the analysis window.',
  ].join('\n'));
  process.exit(0);
}

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const argv = Object.fromEntries(args.map((a) => {
  const m = a.match(/^--([^=]+)(?:=(.*))?$/);
  return m ? [m[1], m[2] ?? true] : [a, true];
}));
// --web-root=<dir> measures a frozen show build (build/show-<shortsha>) instead of the live
// working tree, resolved by the same module scripts/launch.mjs uses. Resolution happens
// before the game lock and before any evidence directory exists, so a mistyped root fails at once.
let WEB_ROOT_DIR = null;
try {
  WEB_ROOT_DIR = resolvePlayerWebRoot({ root: ROOT, argv: process.argv });
} catch (error) {
  console.error(`probe-owner-baseline: ${error.message}`);
  process.exit(2);
}
const WEB_ROOT_LABEL = describePlayerWebRoot(WEB_ROOT_DIR, ROOT);
// --print-web-root answers "what would this capture measure?" without booting or locking.
if (argv['print-web-root'] === true) {
  console.log(`webRoot: ${WEB_ROOT_LABEL}`);
  if (WEB_ROOT_DIR) console.log(`webRootDir: ${WEB_ROOT_DIR}`);
  process.exit(0);
}
const CAPTURE = String(argv.capture || 'swarm');
const CAPTURE_HULL = argv.hull ? String(argv.hull) : '';
const OUT = path.resolve(ROOT, String(argv.out || `.devshots/director/polish/baseline/${CAPTURE}`));
// Lead 2026-11-30: --minutes is honoured by swarm captures too. Agents passed --minutes=2 expecting a short
// capture and got ten rounds under a 30-minute cap, holding the one game lock for 15-30 minutes. When --minutes is
// given without --rounds / --max-min, it caps the swarm play window and rounds run until it ends.
const MINUTES = Number(argv.minutes || 8);
const ROUNDS = Number(argv.rounds || (argv.minutes ? 99 : 10));
const MAX_MIN = Number(argv['max-min'] || (argv.minutes ? MINUTES : 30));
const INVULN = argv['no-invuln'] !== true;
const SKIP_PLANNED_DEATH = argv['skip-planned-death'] === true;
// TEXTURE-LATE-1 before/after: the "before" capture runs the same probe with the presented
// draw's texture admission switched off, so the measured lateness is the pre-fix behaviour.
const TEXTURE_ADMISSION = argv['texture-admission'] !== 'off' && argv['no-texture-admission'] !== true;
// VANISH-1 before/after: the same capture can run the pre-fix presented-hold rule ('report' =
// a presented drawable was hidden while its new variant uploaded) with the same episode ledger.
const PRESENTED_HOLD_REPORT = argv['presented-hold'] === 'report';
const START_ROUND = Number(argv['start-round'] || 1);
const PIN_REFERENCE = argv['pin-reference'] === true;
const REFERENCE_TAPE_STEPS = Number(argv['reference-tape-steps'] || 7200);
const REFERENCE_WINDOW_START_S = Number(argv['reference-window-start'] ?? 10);
const REFERENCE_WINDOW_END_S = Number(argv['reference-window-end'] ?? 120);
const BOSS_CAP_S = Number(argv['boss-cap-s'] || 480);
const UNTIL_S = argv['until-s'] ? Number(argv['until-s']) : null;
const PROFILE = argv.profile ? String(argv.profile) : '';
// LOAD-2: a real dwell on the title before the Swarm door. The title-dwell warm only earns
// back during real dwell; 0 keeps the honest instant-press floor.
const TITLE_DWELL_S = Math.max(0, Number(argv['title-dwell'] ?? 0));
// LOAD-2 A/B: disable the packet's title warms for a matched before capture. A fresh profile
// seeds the owner settings and reloads; the flag is written before that reload, so the measured
// title boots with the warms off and every other title behavior identical.
const NO_TITLE_WARM = argv['no-title-warm'] === true;
const ARENAS = String(argv.arenas || 'helios_core,asteroid_mill,cinder_sluice,the_hive,helios_core').split(',').filter(Boolean);
// --shot-period=<s>: the periodic frame cadence in flight (default 10 s; a look at fast events wants 2).
const SHOT_PERIOD_MS = Math.max(1000, Number(argv['shot-period'] || 10) * 1000);
// --line-hold-s=<s>: how long the pilot keeps a latched body on the Line before letting go (default 1.8 s;
// HAZARD-TOW-1 tows an Arc Coil through the pack for longer with scripts/hazard-tow-page-hook.js).
const LINE_HOLD_MS = Math.max(500, Number(argv['line-hold-s'] || 1.8) * 1000);
if (PIN_REFERENCE && (CAPTURE !== 'swarm' || START_ROUND < 2)) throw new Error('--pin-reference requires --capture=swarm --start-round=<round 2+>');
if (PIN_REFERENCE && !(REFERENCE_WINDOW_END_S > REFERENCE_WINDOW_START_S)) throw new Error('reference window end must be after its start');
if (PIN_REFERENCE && REFERENCE_WINDOW_END_S * 60 > REFERENCE_TAPE_STEPS) throw new Error('reference window extends beyond the generated input tape');
const WANT = { w: 1536, h: 864, dpr: 1.25 };
const FIXED_PORT = 41793; // a fixed origin so a named profile keeps its storage between boots
mkdirSync(OUT, { recursive: true });
const RAW = path.join(OUT, 'raw.ndjson');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (s) => console.log(`[baseline:${CAPTURE}] ${s}`);
const pct = (values, p) => {
  const a = values.filter(Number.isFinite).sort((x, y) => x - y);
  return a.length ? +a[Math.min(a.length - 1, Math.floor(p * (a.length - 1)))].toFixed(1) : null;
};

if (argv['analyze-only'] === true) {
  const report = JSON.parse(readFileSync(path.join(OUT, 'report.json'), 'utf8'));
  analyze(report);
  writeFileSync(path.join(OUT, 'report.json'), JSON.stringify(report, null, 1));
  console.log(summaryText(report));
  process.exit(0);
}

const { requireGameLock } = await import('./lib/gameLockOwnership.mjs');
requireGameLock('node scripts/fleet/game-lock.mjs run -- node scripts/probe-owner-baseline.mjs');
const { assertIsolatedElectronRootUrl, createIsolatedElectronLaunch, buildIsolatedElectronEnv } = await import('./lib/electronTestIsolation.mjs');
const launchProtocol = (await import('./lib/electronLaunchProtocol.cjs')).default;
const { closeOwnedElectronRuntime, createElectronCanonicalUrlTracker, createElectronProcessMonitor } = await import('./lib/alphaLiveBaselineElectronContracts.mjs');
const { loadPlaywright } = await import('./lib/load-playwright.mjs');
const { installCspSafePlaywrightPolling } = await import('./lib/playwrightCspPolling.mjs');
const { dismissCinematicIntro } = await import('./player-truth/routes.mjs');
const { TRAVEL_PUBLIC_HELPERS } = await import('./lib/professionalTravelPublicRoute.mjs');
const { createHand, HAND_KEYS } = await import('./lib/playHand.mjs');
const processScheduling = createRequire(import.meta.url)('./lib/processScheduling.cjs');
Object.assign(HAND_KEYS, { KeyF: { key: 'f', vk: 70 }, KeyE: { key: 'e', vk: 69 }, KeyX: { key: 'x', vk: 88 }, Enter: { key: 'Enter', vk: 13 } });

function readOwnerSettings() {
  try {
    const { resolvePlayerSaveDir } = createRequire(import.meta.url)('./lib/playerSaveStore.cjs');
    const text = readFileSync(path.join(resolvePlayerSaveDir(process.env), 'sf.settings.profile.v1.json'), 'utf8');
    return { text, parsed: JSON.parse(text) };
  } catch (_) { return null; }
}
const ownerSettings = readOwnerSettings();
function cpuTimes() {
  let idle = 0; let total = 0;
  for (const c of os.cpus()) { for (const v of Object.values(c.times)) total += v; idle += c.times.idle; }
  return { idle, total };
}
const git = (...a) => { try { return execFileSync('git', a, { cwd: ROOT, encoding: 'utf8' }).trim(); } catch (_) { return ''; } };

const baseEnv = {
  ...process.env,
  ...isolatedEvidencePlayerWebRootEnv(WEB_ROOT_DIR),
  SPACEFACE_EVIDENCE_SHOW_INACTIVE: '1',
  SPACEFACE_EVIDENCE_ALLOW_BACKGROUND_EXECUTION: '1',
  SPACEFACE_EVIDENCE_PLAYER_WORKER_BUNDLE: '1',
  SPACEFACE_EVIDENCE_CONTENT_SIZE: `${WANT.w}x${WANT.h}`,
};
let iso;
if (PROFILE) {
  const root = launchProtocol.electronEvidenceProfileRoot(os.tmpdir());
  mkdirSync(root, { recursive: true });
  const safe = PROFILE.replace(/[^a-z0-9_-]+/gi, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'baseline';
  let h = 2166136261;
  for (const c of `owner-baseline-${safe}`) { h = (h ^ c.charCodeAt(0)) * 16777619; h >>>= 0; }
  const userDataDir = path.resolve(path.join(root, `probe-owner-baseline-${safe}-${h.toString(36).padStart(6, '0').slice(-6)}`));
  const existed = existsSync(userDataDir);
  mkdirSync(userDataDir, { recursive: true });
  iso = { options: { args: ['.'], cwd: ROOT, timeout: 180_000, env: buildIsolatedElectronEnv({ baseEnv, userDataDir, port: FIXED_PORT }) },
    persistent: true, userDataDir, existed, cleanup() { return true; } };
} else {
  iso = createIsolatedElectronLaunch({ root: ROOT, taskId: `owner-baseline-${CAPTURE}`, timeout: 180_000, baseEnv });
}

const report = { schema: 'spaceface.ownerBaseline.v1', capture: CAPTURE, startedAt: new Date().toISOString(),
  webRoot: WEB_ROOT_LABEL, webRootDir: WEB_ROOT_DIR,
  commit: git('rev-parse', '--short=10', 'HEAD'), dirtyTrackedFiles: git('status', '--porcelain', '--untracked-files=no').split(/\r?\n/).filter(Boolean).length,
  profile: PROFILE ? { name: PROFILE, dir: path.basename(iso.userDataDir), existedBeforeThisBoot: iso.existed } : { name: null, cold: true },
  invulnerable: CAPTURE !== 'adventure' && INVULN, times: {}, notes: [], errors: [], frames: [], obs: [], marks: [], scheduling: [] };
writeFileSync(RAW, '');
let app = null; let page = null; let cdp = null; let hand = null; let ownedRuntime = null;
let pageClockOffset = 0; // page performance.now() = Date.now() + offset
const toPage = (dateMs) => dateMs + pageClockOffset;
const mark = (name, extra = {}) => { const m = { name, at: Date.now(), ...extra }; report.marks.push(m); log(`mark ${name} ${JSON.stringify(extra)}`); return m.at; };
let shotN = 0; let shotFailures = 0; const statusLag = [];
async function shot(label, extra = {}) {
  const file = `${String(shotN++).padStart(3, '0')}-${label.replace(/[^a-z0-9]+/gi, '-').slice(0, 40)}.png`;
  const a = Date.now();
  // The browser process copies the last composited frame: the page's own thread is not asked to draw.
  // (page.screenshot took 12-60 s in live flight and stalled every other call behind it.)
  const png = await Promise.race([
    app.evaluate(async ({ BrowserWindow }) => { const img = await BrowserWindow.getAllWindows()[0].webContents.capturePage(); return img.toPNG().toString('base64'); }),
    sleep(8000).then(() => null),
  ]).catch(() => null);
  const b = Date.now();
  if (png) writeFileSync(path.join(OUT, 'frames', file), Buffer.from(png, 'base64'));
  else { shotFailures++; if (shotFailures <= 5) report.notes.push(`screenshot ${label} failed or took over 8 s`); return; }
  report.obs.push({ kind: 'screenshot', from: toPage(a), to: toPage(b) });
  report.frames.push({ file, label, at: a, ms: b - a, ...extra });
}
mkdirSync(path.join(OUT, 'frames'), { recursive: true });

// ------------------------------------------------------------------ in-page recorder
function installRecorder(installOptions) {
  const opts = installOptions && typeof installOptions === 'object' ? installOptions : {};
  const invulnOn = opts.invuln !== false;
  const textureAdmission = opts.textureAdmission !== false;
  const S = window.SF.state;
  const renderOwner = window.SF.registry?.get('render');
  const helpers = window.SF.ctx?.helpers;
  const B = { rows: [], mirror: [], clock: [], loaf: [], tasks: [], samples: [], events: [], programs: [], obs: [], ships: {}, shipLife: {}, standIns: {}, censusMax: { onScreenStandIns: 0, solidUndrawn600: 0, solidUndrawn: [] },
    kills: [], zeroHolds: [], zeroOpen: null, keys: Object.create(null),
    reserveBuilds: [], reserveSeen: new Map(), cookLedgers: [], cookSeen: new Map(),
    on: true, seenPrograms: -1, sample: {}, last: {}, invuln: invulnOn, hullMin: null };
  // MEASURE-SPLIT-1 fix 3: the tier-1 frame sample carries the render split
  // (prepare/draw/post). Kept in its own flat array so the 7-wide B.rows rows
  // (and the analyze() parser keyed to them) never change width.
  B.renderSplit = [];
  // The post portion inside draw arrives through recordRenderWork, which is
  // opt-in and default-off. Arm it for the capture window only; the added cost
  // is two performance.now() clocks per bloom pass.
  try { if (S.perfRuntime && typeof S.perfRuntime.setRenderWorkEnabled === 'function') S.perfRuntime.setRenderWorkEnabled(true); } catch (_) { /* diagnostic only */ }
  try { globalThis.__SF_TASK_TRACE__ = true; } catch (_) { /* diagnostic only */ }
  window.__bl = B;
  // TEXTURE-LATE-1: the presented draw guard measures map lateness itself (the residency
  // snapshot carries the distinct bodies, worst frame, and the faulting material/slot rows).
  // The switch only decides whether that guard refuses the draw: 'report' is the before
  // capture (same measurement, pre-fix behaviour), off skips it, default enforces.
  try { if (S.render && S.render.renderer) S.render.renderer.__sfTextureAdmission = textureAdmission ? undefined : 'report'; } catch (_) { /* diagnostic only */ }
  // VANISH-1: report mode reproduces the pre-fix hide while the residency manager names every
  // episode (entity, drawable, material, geometry, reason, frames) exactly as the fix does.
  try { S.render?.renderer?.__sfResidencyManager?.setPresentedHoldReport?.(PRESENTED_HOLD_REPORT); } catch (_) { /* diagnostic only */ }
  // Companion census for the same owner report: an authored body drawn with a structural
  // material that samples no map at all (not late — absent) is the flat white / gold box
  // family. Legitimate factor-only materials (glass, lamps, forged trim) are excluded.
  const UM = B.unmapped = { bodies: 0, seen: new WeakSet(), rows: Object.create(null), samples: [], scans: 0 };
  const unmappedStructural = (m) => !!m && m.isMaterial === true && !m.transparent
    && !(m.emissive && m.emissive.getHex && m.emissive.getHex() !== 0)
    && m.color && m.color.getHex && m.color.getHex() !== 0
    && !m.map && !m.normalMap && !m.roughnessMap && !m.metalnessMap && !m.aoMap && !m.emissiveMap;
  B.sampleUnmapped = () => {
    UM.scans += 1;
    let map = null;
    try { map = S.render && S.render.meshes; } catch (_) { map = null; }
    if (!map || typeof map.forEach !== 'function') return;
    map.forEach((root) => {
      if (!root || root.visible === false) return;
      const ud = root.userData || {};
      if (!(ud.authoredAssetState || ud.authoredVisualRoot || ud.foundryPreparedRecipeKey != null || ud.authoredAssetId)) return;
      if (UM.seen.has(root)) return;
      let hit = null;
      try {
        root.traverse((node) => {
          if (hit) return;
          const list = node && node.material ? (Array.isArray(node.material) ? node.material : [node.material]) : [];
          for (const m of list) if (unmappedStructural(m)) { hit = { node, material: m }; break; }
        });
      } catch (_) { hit = null; }
      if (!hit) return;
      UM.seen.add(root);
      UM.bodies += 1;
      const tag = `${ud.authoredVisualRoot || ud.authoredAssetId || root.name || '?'}|${String(hit.material.name || hit.material.type || '?')}`;
      UM.rows[tag] = (UM.rows[tag] || 0) + 1;
      if (UM.samples.length < 16) UM.samples.push({ atS: +(performance.now() / 1000).toFixed(1), root: String(root.name || '').slice(0, 50),
        asset: ud.authoredAssetId || null, material: String(hit.material.name || hit.material.type || '').slice(0, 60),
        color: hit.material.color.getHexString(), metalness: hit.material.metalness, roughness: hit.material.roughness });
    });
  };
  B.unmappedReport = () => ({ bodies: UM.bodies, scans: UM.scans,
    rows: Object.entries(UM.rows).sort((x, y) => y[1] - x[1]).slice(0, 16).map(([tag, n]) => ({ tag, n })),
    samples: UM.samples });
  window.addEventListener('keydown', (e) => { if (e && e.code) B.keys[e.code] = true; }, true);
  window.addEventListener('keyup', (e) => { if (e && e.code) B.keys[e.code] = false; }, true);
  window.addEventListener('blur', () => { B.keys = Object.create(null); });
  const live = () => S.mode === 'flight' && S.timeScale > 0 && !(S.ui && S.ui.docked === true)
    && !(S.render && S.render.loadSession?.veil?.holdsSim === true);
  const playable = () => Number.isFinite(S.render && S.render.loadSession?.paint?.firstPlayableFrameAt);
  const wave = () => (S.run && Number.isInteger(S.run.wave) ? S.run.wave : null);
  const phase = () => (S.run ? S.run.phase || null : null);
  const ev = (kind, data) => { if (B.events.length < 20000) B.events.push({ t: +performance.now().toFixed(1), kind, wave: wave(), phase: phase(), ...data }); };
  const laneNow = () => { try { return window.SF.simLaneDiag() || null; } catch (_) { return null; } };
  window.SF.bus.on('entity:killed', (p) => {
    if (!p || p.id === S.playerId || B.kills.length >= 4096) return;
    const g = laneNow(); const c = g?.workerClockLastDiagnostics || {};
    const mirrorSim = Number.isFinite(S.simTime) ? S.simTime : null;
    const poseSim = Number.isFinite(g?.poseTable?.simTime) ? g.poseTable.simTime : null;
    const emitSim = Number.isFinite(p.simTime) ? p.simTime : null;
    // Events replay before the reliable mirror's simTime is advanced to this reply's end. The
    // latest-wins pose table carries the worker's freshest completed sim time independently, so
    // it is the closer authoritative clock at the instant the main thread can show the fact.
    const clockSim = poseSim ?? mirrorSim;
    const wallNow = Date.now();
    B.kills.push({ t: +performance.now().toFixed(1), id: p.id, killer: p.killerId ?? null, type: p.type ?? null,
      wave: wave(), phase: phase(), emitSim, mirrorSim, poseSim,
      latencyMs: emitSim != null && clockSim != null ? +Math.max(0, (clockSim - emitSim) * 1000).toFixed(1) : null,
      emitWallMs: Number.isFinite(p.emitWallMs) ? p.emitWallMs : null,
      wallLatencyMs: Number.isFinite(p.emitWallMs) ? Math.max(0, wallNow - p.emitWallMs) : null,
      reliableGameplayFact: p.reliableGameplayFact === true, earlyGameplayFact: p.earlyGameplayFact === true,
      pictureCaptured: p.pictureCaptured === true,
      gap: g?.msSinceLastAppliedReply ?? null, replyQueue: g?.replyQueue?.pending ?? null,
      unacked: c.unacked ?? null, awaitingAck: c.awaitingAck === true, backpressured: c.backpressured === true,
      retainedRows: c.retainedRows ?? null, shedEvents: c.shedEvents ?? null });
  });
  const shallowKeys = (o, keys) => { const out = {}; for (const k of keys) if (o && o[k] !== undefined) out[k] = o[k]; return out; };
  const attachmentRows = () => {
    const rows = []; const byId = S.combat && S.combat.attachments && S.combat.attachments.byId;
    try {
      const entries = byId instanceof Map ? byId.entries() : Object.entries(byId || {});
      for (const [id, a] of entries) {
        if (rows.length >= 12) break;
        rows.push({ id, ownerId: a?.ownerId ?? a?.actorId ?? null, targetId: a?.targetId ?? a?.entityId ?? null,
          kind: a?.kind ?? a?.type ?? null, state: a?.state ?? a?.phase ?? null, mass: a?.mass ?? null,
          attached: a?.attached !== false });
      }
    } catch (_) { /* diagnostic only */ }
    return rows;
  };
  const refreshWorkerTruth = () => {
    const now = performance.now();
    if (now - (B.workerTruthRequestedAt || 0) < 400 || B.workerTruthInFlight) return;
    if (typeof window.SF.laneRpc !== 'function') return;
    B.workerTruthRequestedAt = now; B.workerTruthInFlight = true;
    Promise.resolve(window.SF.laneRpc('probeState', { entityId: S.playerId })).then((r) => {
      if (r && r.ok !== false && r.result) B.workerTruth = r.result;
    }).catch(() => {}).finally(() => { B.workerTruthInFlight = false; });
  };
  const refreshSimDiagnostics = () => {
    const now = performance.now();
    if (now - (B.simDiagnosticsRequestedAt || 0) < 400 || B.simDiagnosticsInFlight) return;
    if (typeof window === 'undefined' || !window.SF || typeof window.SF.laneRpc !== 'function') return;
    B.simDiagnosticsRequestedAt = now; B.simDiagnosticsInFlight = true;
    Promise.resolve(window.SF.laneRpc('simDiagnostics', {})).then((r) => {
      if (r && r.ok !== false && r.result) B.simDiagnostics = r.result;
    }).catch(() => {}).finally(() => { B.simDiagnosticsInFlight = false; });
  };
  const truthSlice = () => {
    const wt = B.workerTruth;
    if (!wt) return null;
    const pl = wt.player || {};
    return { tick: wt.tick ?? null, simTime: wt.simTime ?? null,
      input: wt.input ? { ...wt.input } : null,
      ui: wt.ui ? { ...wt.ui } : null,
      player: { vx: pl.vx ?? null, vz: pl.vz ?? null, sleeping: pl.physicsSleeping === true,
        control: pl.control ? { ...pl.control } : null,
        native: pl.native ? { velocity: pl.native.velocity ? { ...pl.native.velocity } : null,
          sleeping: pl.native.sleeping === true, mass: pl.native.mass ?? null } : null },
      flight: wt.flight ? { name: wt.flight.name ?? null, diag: wt.flight.diag ? { ...wt.flight.diag } : null } : null };
  };
  const domSlice = () => {
    const body = document.body;
    const ae = document.activeElement;
    const visibleButtons = [...document.querySelectorAll('#screens button, #screens [role="button"], #ui-root button, #ui-root [role="button"]')]
      .filter((x) => x.offsetParent && !x.disabled).slice(0, 6)
      .map((x) => String(x.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 40));
    return { bodyClass: body ? body.className : null,
      activeElement: ae ? { tag: ae.tagName, role: ae.getAttribute?.('role') || null,
        id: ae.id || null, cls: String(ae.className || '').slice(0, 100), tabIndex: ae.getAttribute?.('tabindex') ?? null,
        text: String(ae.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 40) } : null,
      visibleButtons };
  };
  const zeroDiag = (me, speed) => {
    const g = laneNow(); const c = g?.workerClockLastDiagnostics || {}; const inp = S.input || {};
    return { input: shallowKeys(inp, ['moveX', 'moveZ', 'turnIntent', 'fire', 'boost', 'brake', 'blocked', 'aimIntentActive']),
      workerTruth: truthSlice(), dom: domSlice(),
      physicalW: B.keys.KeyW === true, physicalArrowUp: B.keys.ArrowUp === true,
      controlScheme: S.settings?.gameplay?.controlScheme ?? null,
      mode: S.mode, timeScale: S.timeScale, docked: S.ui?.docked === true, dockInRange: S.ui?.dockInRange === true,
      screenDepth: Array.isArray(S.ui?.screenStack) ? S.ui.screenStack.length : null,
      speed: +speed.toFixed(3), vel: me?.vel ? { x: +((me.vel.x || 0).toFixed(3)), z: +((me.vel.z || 0).toFixed(3)) } : null,
      workerVel: g?.poseTable?.playerPose ? { x: +(g.poseTable.playerPose.vx || 0).toFixed(3), z: +(g.poseTable.playerPose.vz || 0).toFixed(3),
        speed: +(g.poseTable.playerPose.speed || 0).toFixed(3) } : null,
      poseTick: g?.poseTable?.tick ?? null, poseSim: g?.poseTable?.simTime ?? null, poseAgeMs: g?.poseTable?.ageMs ?? null,
      tick: S.tick ?? null, sim: S.simTime ?? null,
      tether: shallowKeys(S.player?.tether, ['active', 'phase', 'mode', 'targetId', 'count', 'latched', 'attached', 'reeling']),
      attachments: attachmentRows(),
      drill: shallowKeys(S.drill || S.mining || {}, ['active', 'state', 'phase', 'asteroidId', 'engaged']),
      flightMode: shallowKeys(me?.flight || me?.data?.flight || {}, ['mode', 'state', 'capture', 'captured', 'disabled']),
      flightV3: B.simDiagnostics?.flightV3 ?? null,
      autopilot: shallowKeys(S.input?.autopilot === true ? {} : (S.input?.autopilot || {}), ['active', 'state', 'phase', 'targetId', 'arrived']),
      replyGap: g?.msSinceLastAppliedReply ?? null, replyQueue: g?.replyQueue?.pending ?? null,
      unacked: c.unacked ?? null, appliedCommandSequence: c.appliedCommandSequence ?? null,
      pendingCommands: c.pendingCommands ?? null, backpressured: c.backpressured === true };
  };
  const ownersOf = (wrappers) => {
    const set = new Set(wrappers); const rows = [];
    const scene = S.render.scene; const r = S.render.renderer;
    if (!scene) return rows;
    scene.traverse((o) => {
      if (rows.length >= 60 || !o.material) return;
      for (const m of (Array.isArray(o.material) ? o.material : [o.material])) {
        let rec = null;
        try { rec = r.properties.get(m); } catch (_) { continue; }
        if (!rec) continue;
        let hit = rec.currentProgram && set.has(rec.currentProgram) ? rec.currentProgram : null;
        if (!hit && rec.programs && rec.programs.values) for (const v of rec.programs.values()) if (set.has(v)) { hit = v; break; }
        if (!hit) continue;
        let root = o; while (root.parent && root.parent !== scene) root = root.parent;
        rows.push({ program: hit.id, object: String(o.name || o.type).slice(0, 48), root: String(root.name || root.type).slice(0, 60),
          material: String(m.name || m.type).slice(0, 40), type: m.type, inst: !!o.isInstancedMesh });
        break;
      }
    });
    return rows;
  };
  const loop = (now) => {
    if (!B.on) return;
    const isLive = live();
    const perf = S.perfRuntime; let cb = 0; let rnd = 0; let ui = 0; let rPrep = 0; let rDraw = 0; let rPost = 0;
    if (perf && perf.readFrameSample) { const s = perf.readFrameSample(B.sample); cb = s.callbackMs || 0; rnd = s.renderMs || 0; ui = s.uiMs || 0; rPrep = s.renderPrepareMs || 0; rDraw = s.renderDrawMs || 0; rPost = s.renderPostMs || 0; }
    const fence = renderOwner?._snapshotFence;
    const presented = fence?.packCount > 0 ? fence.presentedTimeS : NaN;
    B.rows.push(+now.toFixed(2), (S.render && S.render.worldSubmittedFrames) | 0, (isLive ? 1 : 0) | (playable() ? 2 : 0),
      +(Number.isFinite(presented) ? presented : (S.simTime || 0)).toFixed(4), +cb.toFixed(2), +rnd.toFixed(2), +ui.toFixed(2));
    // MEASURE-SPLIT-1 fix 3: 5-wide [t, prepare, draw, post, renderMs] at the
    // same cadence as B.rows. analyze() computes p50/p95 and the sum residual.
    if (B.renderSplit.length < 600000) B.renderSplit.push(+now.toFixed(2), +rPrep.toFixed(2), +rDraw.toFixed(2), +rPost.toFixed(2), +rnd.toFixed(2));
    // Mirror age: how far the main-thread state mirror (what reply-paced layers read) trails the
    // presented clock the ships are drawn at. A layer reading the mirror freezes for this long.
    if (isLive && Number.isFinite(presented) && Number.isFinite(S.simTime) && B.mirror.length < 400000) {
      B.mirror.push(+now.toFixed(1), +((presented - S.simTime) * 1000).toFixed(1));
    }
    // ONE WORLD CLOCK: the renderer publishes, per rendered frame, how far apart its world layers
    // advanced (max − min of the seconds each one integrated). One clock means 0. Sampled with the
    // fence's re-seat count and the worker's shed steps, so a pace dip can be told from a drift.
    if (isLive && S.render && Number.isFinite(S.render.worldClockSpreadMs) && B.clock.length < 600000) {
      B.clockN = (B.clockN | 0) + 1; if (B.clockN % 30 === 1) { try { B.clockShed = (laneNow()?.workerClockLastDiagnostics?.shedSteps) | 0; } catch (_) { /* diagnostic only */ } }
      const shed = Number.isFinite(B.clockShed) ? B.clockShed : -1;
      B.clock.push(+now.toFixed(1), +S.render.worldClockSpreadMs.toFixed(3), +(S.render.worldClockLeadDriftMs || 0).toFixed(2),
        (S.render.worldClockSpreadFrames | 0), (S.render.worldClockJumps | 0), shed);
      B.clockLast = { maxMs: S.render.worldClockSpreadMaxMs, worstLayer: S.render.worldClockSpreadWorstLayer, layers: S.render.worldClockSpreadLayers,
        offFrames: S.render.worldClockSpreadOffFrames, frames: S.render.worldClockSpreadFrames, jumps: S.render.worldClockJumps,
        leadDriftMaxMs: S.render.worldClockLeadDriftMaxMs, gapResets: fence && Number.isFinite(fence.gapResets) ? fence.gapResets : null, shedSteps: shed };
    }
    const r = S.render && S.render.renderer;
    const n = r && r.info && r.info.programs ? r.info.programs.length : -1;
    if (n >= 0) {
      if (B.seenPrograms < 0) B.seenPrograms = n;
      else if (n > B.seenPrograms) {
        const fresh = r.info.programs.slice(B.seenPrograms);
        B.seenPrograms = n;
        const t0 = performance.now();
        let owners = [];
        try { owners = ownersOf(fresh); } catch (_) { /* diagnostic only */ }
        const t1 = performance.now();
        B.obs.push({ kind: 'owner-scan', from: t0, to: t1 });
        B.programs.push({ t: +now.toFixed(1), live: isLive, playable: playable(), veil: S.render.loadSession?.veil?.holdsSim === true, mode: S.mode,
          wave: wave(), phase: phase(), arena: (S.run && S.run.arenaId) || null, total: n, count: fresh.length, scanMs: +(t1 - t0).toFixed(1),
          names: fresh.map((p) => `${String(p.name || '')}|${String(p.cacheKey || '').split(',').slice(0, 2).join(',')}`.slice(0, 90)).slice(0, 24), owners });
      } else if (n < B.seenPrograms) B.seenPrograms = n;
    }
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
  try {
    new PerformanceObserver((list) => {
      for (const e of list.getEntries()) {
        const end = e.startTime + e.duration;
        B.loaf.push({ at: +e.startTime.toFixed(1), ms: +e.duration.toFixed(1), blocking: Math.round(e.blockingDuration || 0),
          layoutMs: e.styleAndLayoutStart ? +(end - e.styleAndLayoutStart).toFixed(1) : 0, live: live(), wave: wave(),
          scripts: (e.scripts || []).map((x) => ({ ms: +x.duration.toFixed(1), invoker: String(x.invoker || '').slice(0, 80), type: x.invokerType,
            fn: x.sourceFunctionName || '', url: String(x.sourceURL || '').replace(/^.*\/(src|scripts|vendor)\//, '$1/').replace(/^https?:\/\/[^/]+\//, '').replace(/\?.*$/, ''),
            forcedLayoutMs: +(x.forcedStyleAndLayoutDuration || 0).toFixed(1) })).sort((a, b) => b.ms - a.ms).slice(0, 4) });
      }
    }).observe({ type: 'long-animation-frame', buffered: false });
    B.loafOk = true;
  } catch (err) { B.loafOk = String(err); }
  try {
    new PerformanceObserver((list) => { for (const e of list.getEntries()) B.tasks.push([+e.startTime.toFixed(1), +e.duration.toFixed(1), live() ? 1 : 0]); })
      .observe({ type: 'longtask', buffered: false });
  } catch (_) { /* optional */ }
  let k = 0;
  const shallow = (o) => { const out = {}; if (!o || typeof o !== 'object') return out; for (const [key, v] of Object.entries(o)) { if (v == null || typeof v === 'number' || typeof v === 'string' || typeof v === 'boolean') out[key] = v; else if (typeof v === 'object' && !Array.isArray(v)) { const ks = Object.keys(v); if (ks.length <= 16) out[key] = ks.filter((x) => v[x] != null && v[x] !== false).join(','); } } return out; };
  B.timer = setInterval(() => {
    let g = null; try { g = window.SF.simLaneDiag(); } catch (_) { /* no lane yet */ }
    const pt = g && g.poseTable; const c = (g && g.workerClockLastDiagnostics) || {}; const pw = c.perfWindow || null;
    const me = S.entities && S.entities.get ? S.entities.get(S.playerId) : null;
    const row = { t: +performance.now().toFixed(1), live: live(), sim: pt && pt.active ? pt.simTime : S.simTime, cap: (S.render && S.render.frameCap) || 0,
      pw: pw ? pw.index : null, stepP50: pw ? pw.stepMsP50 : null, stepP95: pw ? pw.stepMsP95 : null, workP95: pw ? pw.workMsP95 : null,
      cP50: pw ? pw.completeStepMsP50 ?? null : null, cP95: pw ? pw.completeStepMsP95 ?? null : null, cP99: pw ? pw.completeStepMsP99 ?? null : null, cMax: pw ? pw.completeStepMsMax ?? null : null,
      cN: pw ? pw.completeStepSamples ?? null : null, gap: g ? g.msSinceLastAppliedReply ?? null : null,
      applyMs: g ? g.workerApplyMs ?? null : null,
      // MEASURE-SPLIT-1 fix 9: per-reply apply split (fold / reconcile / events).
      applyFoldMs: g?.workerLastReplyWork?.applyFoldMs ?? null, applyReconcileMs: g?.workerLastReplyWork?.applyReconcileMs ?? null, applyEventsMs: g?.workerLastReplyWork?.applyEventsMs ?? null,
      replyEvents: g?.workerLastReplyWork?.events ?? null, replyDomain: g?.workerLastReplyWork?.domainUpdates ?? null,
      replyVitals: g?.workerLastReplyWork?.entityVitals ?? null, replyJournal: g?.workerLastReplyWork?.journalRecords ?? null,
      replySteps: g?.workerLastReplyWork?.stepsExecuted ?? null,
      sbgAdmit: S.render?.staticBatchGeometryCache?.admissions ?? null, sbgHit: S.render?.staticBatchGeometryCache?.hits ?? null,
      sbgMiss: S.render?.staticBatchGeometryCache?.misses ?? null, sbgEvict: S.render?.staticBatchGeometryCache?.evictions ?? null,
      smgBuild: S.render?.staticMergeGeometryCache?.builds ?? null, smgHit: S.render?.staticMergeGeometryCache?.hits ?? null,
      smgMiss: S.render?.staticMergeGeometryCache?.misses ?? null, smgEvict: S.render?.staticMergeGeometryCache?.evictions ?? null,
      queue: g?.replyQueue?.pending ?? null, workerUnacked: c.unacked ?? null, workerRetained: g?.poseTable?.workerRetained ?? null,
      batchedReplies: c.batchedEmptyReplies ?? null, shedEvents: c.shedEvents ?? null,
      fastFacts: g?.combatDrawPackets?.requiredGameplayFactsReceived ?? null,
      earlyKills: g?.combatDrawPackets?.earlyKillFactsEmitted ?? null,
      factRefusals: g?.combatDrawPackets?.requiredOutcomeAdmissionRefusals ?? null };
    if (me && Number.isFinite(me.hull)) { if (B.hullMin == null || me.hull < B.hullMin) B.hullMin = me.hull; }
    if (live() && me && me.vel) {
      const spd = Math.hypot(me.vel.x || 0, me.vel.z || 0);
      const wHeld = B.keys.KeyW === true || B.keys.ArrowUp === true;
      if (wHeld && spd < 0.5) {
        refreshWorkerTruth();
        refreshSimDiagnostics();
        const d = zeroDiag(me, spd);
        if (!B.zeroOpen) B.zeroOpen = { openedAt: row.t, first: d, last: d, ms: 0 };
        else { B.zeroOpen.last = d; B.zeroOpen.ms = row.t - B.zeroOpen.openedAt; }
      } else if (B.zeroOpen) {
        B.zeroOpen.ms = row.t - B.zeroOpen.openedAt;
        if (B.zeroOpen.ms >= 150 && B.zeroHolds.length < 128) B.zeroHolds.push(B.zeroOpen);
        B.zeroOpen = null;
      }
    }
    if (k % 10 === 0) {
      try { B.sampleUnmapped(); } catch (_) { /* diagnostic only */ }
      let ships = 0; try { for (const e of S.entities.values()) if (e && e.type === 'ship' && e.id !== S.playerId && e.alive !== false) ships++; } catch (_) { /* read model busy */ }
      const d = window.__THREE_GAME_DIAGNOSTICS__;
      Object.assign(row, { ships, ents: S.entities && S.entities.size, wave: wave(), phase: phase(), arena: (S.run && S.run.arenaId) || null, sector: (S.world && S.world.currentSectorId) || null,
        calls: d && d.info ? d.info.calls : null, tris: d && d.info ? d.info.triangles : null, hull: me && Number.isFinite(me.hull) ? Math.round(me.hull) : null,
        speed: me && me.vel ? +Math.hypot(me.vel.x || 0, me.vel.z || 0).toFixed(1) : null, dyn: S.render && Number.isFinite(S.render.dynResScale) ? S.render.dynResScale : null,
        focus: document.hasFocus(), vis: document.visibilityState, laneError: g?.error ?? null });
      // transitions worth a line
      const top = window.SF.ctx?.screenManager?.top?.() ?? null;
      const cur = { mode: S.mode, wave: wave(), phase: phase(), arena: (S.run && S.run.arenaId) || null, top, veil: S.render?.loadSession?.veil?.holdsSim === true,
        veilLiftReason: S.render?.loadSession?.veil.liftReason ?? null,
        docked: !!(S.ui && S.ui.docked), waypoint: S.nav?.waypoint?.label || null, sector: (S.world && S.world.currentSectorId) || null,
        freeze: (window.__SF_FREEZE_LOG__ || []).length, onboarding: JSON.stringify(shallow(S.onboarding)).slice(0, 600) };
      for (const key of Object.keys(cur)) if (cur[key] !== B.last[key]) { ev(key, { from: B.last[key] ?? null, to: cur[key] }); B.last[key] = cur[key]; }
      B.sampleReserve(row.t);
      // the game's own streaming census (it runs in the shipped frame; this only reads it)
      const census = S.render && S.render.streamingCensus;
      if (census && live()) {
        if ((census.onScreenStandIns | 0) > B.censusMax.onScreenStandIns) B.censusMax.onScreenStandIns = census.onScreenStandIns | 0;
        if ((census.solidUndrawn600 | 0) > B.censusMax.solidUndrawn600) {
          B.censusMax.solidUndrawn600 = census.solidUndrawn600 | 0;
          B.censusMax.solidUndrawn = Array.isArray(census.solidUndrawn)
            ? census.solidUndrawn.map((row) => ({ ...row }))
            : [];
        }
        for (const s of census.ships || []) {
          // One record per ship life. The census re-stamps a concealed rider's spawnS every
          // sample while it rides (PL-61 freight stowaways), so keying on spawnS minted a new
          // "ship" per sample for every rider — 300+ phantom ships on a long freight line. A life
          // is the id plus its occupant generation; a recycled id starts a new record.
          let life = null;
          try { const now = S.entities.get(s.id); life = now && now.occupantGeneration != null ? now.occupantGeneration : null; } catch (_) { /* read model busy */ }
          const seat = B.shipLife[s.id];
          if (!seat || (life != null && seat.life != null && seat.life !== life)) B.shipLife[s.id] = { life, key: `${s.id}:${s.spawnS}` };
          else if (seat.life == null && life != null) seat.life = life;
          const key = B.shipLife[s.id].key;
          const rec = B.ships[key] || (B.ships[key] = { id: s.id, def: s.def, spawnS: s.spawnS, wave: wave(), firstT: row.t, spawnToRealS: null, lastAgeS: 0, minD: null, lastSimS: null, goneS: null });
          rec.spawnToRealS = s.spawnToRealS; rec.lastAgeS = s.ageS; if (s.d != null && (rec.minD == null || s.d < rec.minD)) rec.minD = s.d;
          rec.lastSimS = Number.isFinite(census.atS) ? census.atS : row.sim;
          if (s.gone && rec.goneS == null) rec.goneS = rec.lastSimS;
          // who a late ship is: identity at first sight, and the pool/queue state the first time it is seen late
          if (!rec.who) { try { rec.who = B.shipWho(s.id); } catch (_) { rec.who = { err: 1 }; } }
          // the census tracks by id alone: a new life in a recycled id inherits the old record
          else if (!rec.reusedId && rec.who.gen != null) { try { const now = S.entities.get(s.id); if (now && now.occupantGeneration != null && now.occupantGeneration !== rec.who.gen) rec.reusedId = true; } catch (_) { /* read model busy */ } }
          if (!rec.lateAt && s.spawnToRealS == null && s.ageS > 0.5 && !s.gone) { try { rec.lateAt = B.shipLate(s.id, census); } catch (_) { rec.lateAt = { err: 1 }; } }
        }
        for (const s of census.standIns || []) {
          const key = `${s.id}:${s.occupantGeneration ?? 0}`;
          const rec = B.standIns[key] || (B.standIns[key] = { id: s.id, type: s.type, def: s.def, wave: wave(), firstT: row.t, maxAgeS: 0, minD: null, firstSimS: row.sim, lastSimS: row.sim });
          if (s.ageS > rec.maxAgeS) rec.maxAgeS = s.ageS; if (s.d != null && (rec.minD == null || s.d < rec.minD)) rec.minD = s.d; rec.lastSimS = row.sim;
        }
      }
      if (B.invuln) { try { window.SF.bus.emit('debug:invulnerable', { on: true, probe: true }); } catch (_) { /* dev switch */ } }
    }
    k++;
    B.samples.push(row);
  }, 50);
  // bodies: identity of a census ship (which spawner made it, which picture it wears)
  const meshOf = (id) => { try { const m = S.render && S.render.meshes; return m && m.get ? m.get(id) : null; } catch (_) { return null; } };
  const meshWho = (mesh) => mesh ? { name: String(mesh.name || '').slice(0, 40), visible: mesh.visible !== false, kids: mesh.children ? mesh.children.length : 0,
    asset: mesh.userData && mesh.userData.authoredAssetState || null, root: mesh.userData && mesh.userData.authoredVisualRoot || null,
    stockKey: mesh.userData && mesh.userData.foundryPreparedRecipeKey != null ? mesh.userData.foundryPreparedRecipeKey : null,
    reused: !!(mesh.userData && mesh.userData.flightStockReused), admitted: !!(mesh.userData && mesh.userData.sfAdmittedOnce), held: !!(mesh.userData && mesh.userData.sfResidencyHeld) } : null;
  B.shipWho = (id) => {
    const e = S.entities && S.entities.get ? S.entities.get(id) : null;
    if (!e) return { missing: true };
    const d = e.data || {};
    return { type: e.type, team: e.team ?? null, faction: e.factionId ?? null, radius: e.radius ?? null, gen: e.occupantGeneration ?? null,
      keys: Object.keys(e).slice(0, 40), dataKeys: Object.keys(d).slice(0, 40), defId: d.defId ?? null, typeId: d.typeId ?? null, loot: d.lootTableId ?? null,
      enemyId: d.enemyId ?? null, cohort: d.runCohort ?? null, role: d.runRole ?? null, runWave: d.runWave ?? null, champion: d.champion ?? (d.boss ? true : null),
      elite: d.swarmElite ?? d.eliteId ?? null, callin: d.swarmCallin ?? null, split: d.swarmSplit ?? null, kind: d.kind ?? null,
      recipe: e.visualRecipe ? e.visualRecipe.key : null, admission: e.presentationAdmission ?? null, mesh: meshWho(meshOf(id)) };
  };
  B.sampleReserve = (nowMs = +performance.now().toFixed(1)) => {
    const render = S.render;
    if (!render) return;
    const ledger = render.loadSession?.census?.cookLedger;
    if (Array.isArray(ledger) && ledger.length) {
      let rec = B.cookSeen.get(ledger);
      if (!rec) {
        rec = { seq: B.cookLedgers.length, firstAtS: +(nowMs / 1000).toFixed(1), kind: ledger[0]?.kind ?? null, steps: [] };
        B.cookSeen.set(ledger, rec);
        B.cookLedgers.push(rec);
      }
      rec.steps = ledger.filter((x) => x && x.step && x.step !== 'lane' && x.step !== 'begin')
        .map((x) => ({ ...x }));
      if (render.openingPlanCaptureFailure) rec.captureFailure = render.openingPlanCaptureFailure;
    }
    const res = render.foundryFlightReserve || render.adventureFlightReserve;
    if (res && typeof res === 'object') {
      let rec = B.reserveSeen.get(res);
      if (!rec) {
        rec = { seq: B.reserveBuilds.length, firstAtS: +(nowMs / 1000).toFixed(1), wave: res.wave ?? null,
          startedIn: res.startedIn ?? null, startedPhase: res.startedPhase ?? null };
        B.reserveSeen.set(res, rec);
        B.reserveBuilds.push(rec);
      }
      rec.finishedPhase = res.finishedPhase ?? null;
      rec.target = res.target ?? null;
      rec.staged = res.staged ?? null;
      rec.missing = res.missing ?? null;
      if (res.shipTarget != null) {
        rec.shipTarget = res.shipTarget;
        rec.shipStaged = res.shipStaged ?? null;
        rec.shipMissing = res.shipMissing ?? null;
      }
      if (res.retained != null) rec.retained = res.retained;
      rec.bound = res.bound ?? null;
      rec.parked = res.parked ?? null;
      rec.reused = res.reused ?? null;
      rec.lastAtS = +(nowMs / 1000).toFixed(1);
      const refusals = (res.rows || [])
        .filter((r) => r && ((r.staged ?? 0) < (r.target ?? 0) || r.stageRefusal || (r.lastStatus && r.lastStatus !== 'ready')))
        .slice(0, 12)
        .map((r) => ({ enemyId: r.enemyId || r.placeId || String(r.key), staged: r.staged, target: r.target,
          status: r.lastStatus ?? null, requestStatus: r.requestStatus ?? null, refusal: r.stageRefusal ?? null }));
      rec.incompleteRows = refusals.length ? refusals : undefined;
      if (Array.isArray(res.bodyTimings) && res.bodyTimings.length) rec.bodyTimings = res.bodyTimings.map((b) => ({ ...b }));
    }
  };
  B.shipLate = (id, census) => {
    const res = S.render && S.render.foundryFlightReserve;
    return { t: +performance.now().toFixed(0), phase: phase(), mesh: meshWho(meshOf(id)), queue: census && census.queue || null,
      reserve: res ? { wave: res.wave, target: res.target, staged: res.staged, missing: res.missing, bound: res.bound, parked: res.parked, reused: res.reused,
        startedPhase: res.startedPhase, finishedPhase: res.finishedPhase ?? null,
        rows: (res.rows || []).map((r) => ({ key: r.key, enemyId: r.enemyId || r.placeId || null, capacity: r.capacity, target: r.target, staged: r.staged, status: r.lastStatus })) } : null };
  };
  const visible = (el) => !!(el && el.offsetParent !== null && !el.disabled);
  const project = (pos) => { try { const p = helpers && helpers.worldToScreen ? helpers.worldToScreen({ x: pos.x, y: 0, z: pos.z }) : null; return p && Number.isFinite(p.x) && Number.isFinite(p.y) ? p : null; } catch (_) { return null; } };
  B.status = () => {
    const me = S.entities && S.entities.get ? S.entities.get(S.playerId) : null;
    const out = { t: performance.now(), mode: S.mode, live: live(), playable: playable(), wave: wave(), phase: phase(), arena: (S.run && S.run.arenaId) || null,
      top: window.SF.ctx?.screenManager?.top?.() ?? null, card: visible(document.querySelector('[data-pilot-cards]')),
      runOver: visible(document.querySelector('.sf-runover__again')), docked: !!(S.ui && S.ui.docked), dockInRange: !!(S.ui && S.ui.dockInRange),
      hull: me && Number.isFinite(me.hull) ? me.hull : null, hullMax: me ? me.hullMax ?? null : null, alive: me ? me.alive !== false : false,
      speed: me && me.vel ? Math.hypot(me.vel.x || 0, me.vel.z || 0) : 0,
      rot: me && Number.isFinite(me.rot) ? me.rot : 0,
      controlScheme: S.settings?.gameplay?.controlScheme || null,
      sim: (() => { const g = laneNow(); return g?.poseTable?.active && Number.isFinite(g.poseTable.simTime) ? g.poseTable.simTime : S.simTime; })(), programs: B.seenPrograms,
      tether: (() => { const t = S.player && S.player.tether; const byId = S.combat && S.combat.attachments && S.combat.attachments.byId; const n = byId ? (byId.size ?? Object.keys(byId).length) : 0; return (t && (t.count > 0 || t.phase === 'latched' || t.phase === 'carry')) || n > 0; })(),
      buttons: [...document.querySelectorAll('#screens button, #screens [role="button"]')].filter(visible).slice(0, 14).map((b) => String(b.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 40)),
      hostile: null, rock: null, nav: null, hostiles: 0 };
    if (!me || !me.pos) return out;
    const W = innerWidth; const H = innerHeight;
    const clampPoint = (p, pos) => {
      if (p && p.onScreen !== false && p.behind !== true && p.x > 30 && p.x < W - 30 && p.y > 30 && p.y < H - 30) return { x: p.x, y: p.y, on: true };
      const a = Math.atan2(pos.z - me.pos.z, pos.x - me.pos.x);
      const q = project({ x: me.pos.x + Math.cos(a) * 240, z: me.pos.z + Math.sin(a) * 240 });
      if (q) return { x: Math.max(40, Math.min(W - 40, q.x)), y: Math.max(40, Math.min(H - 40, q.y)), on: false };
      return { x: W / 2 + Math.cos(a) * 300, y: H / 2 + Math.sin(a) * 300, on: false };
    };
    let bestH = null; let bdH = Infinity; let bestHd = null; let bestR = null; let bdR = Infinity; let bestT = null; let bdT = Infinity; let bestTd = null; const bossWave = S.run && S.run.kind === 'survival' && Number.isInteger(S.run.wave) && S.run.wave % 5 === 0;
    try {
      for (const e of S.entities.values()) {
        if (!e || e.id === S.playerId || e.alive === false || !e.pos) continue;
        const d = Math.hypot(e.pos.x - me.pos.x, e.pos.z - me.pos.z);
        if (e.type === 'ship' || e.type === 'drone') {
          const data = e.data || {};
          const hostile = S.run && S.run.kind === 'survival' ? true : (data.runRole === 'enemy' || data.runRole === 'hostile' || !!(data.ai && (data.ai.huntPlayer || data.ai.forcePlayerTarget)) || (e.team !== me.team && e.team !== 0 && e.team !== 2));
          if (!hostile) continue;
          out.hostiles++;
          const mesh = S.render && S.render.meshes && S.render.meshes.get ? S.render.meshes.get(e.id) : null;
          if (!mesh) { out.undrawnShips = (out.undrawnShips || 0) + 1; continue; }
          const score = bossWave ? -(Number(e.radius) || 0) * 1000 + d : d;
          if (score < bdH) { bdH = score; bestH = e; bestHd = d; }
          if (bossWave && d < 430) {
            const enemyId = String(data.enemyId || data.archetypeId || data.lootTableId || '');
            const small = /detonator|dart/i.test(enemyId) || (Number(e.radius) || 99) <= 14;
            if (small) {
              const tScore = (/detonator|dart/i.test(enemyId) ? -1000 : 0) + d;
              if (tScore < bdT) { bdT = tScore; bestT = e; bestTd = d; }
            }
          }
        } else if ((e.type === 'asteroid' || e.type === 'wreck' || e.type === 'payload') && d < bdR && d < 520) { bdR = d; bestR = e; }
      }
    } catch (_) { /* read model busy */ }
    if (bestH) {
      const bearing = Math.atan2(bestH.pos.z - me.pos.z, bestH.pos.x - me.pos.x);
      const noseErr = Math.atan2(Math.sin(bearing - (me.rot || 0)), Math.cos(bearing - (me.rot || 0)));
      out.hostile = { ...clampPoint(project(bestH.pos), bestH.pos), d: bestHd, noseErr };
    }
    if (bestR) out.rock = { ...clampPoint(project(bestR.pos), bestR.pos), d: bdR, type: bestR.type };
    if (bestT) out.throwable = { ...clampPoint(project(bestT.pos), bestT.pos), d: bestTd, type: bestT.type };
    const w = S.nav && S.nav.waypoint;
    if (w) {
      let pos = null;
      try { pos = w.pos || w.position || (w.entityId != null && S.entities.get(w.entityId)?.pos) || (Number.isFinite(w.x) && Number.isFinite(w.z) ? { x: w.x, z: w.z } : null); } catch (_) { pos = null; }
      if (pos && Number.isFinite(pos.x) && Number.isFinite(pos.z)) out.nav = { ...clampPoint(project(pos), pos), d: Math.hypot(pos.x - me.pos.x, pos.z - me.pos.z), label: w.label || null };
      else out.nav = { label: w.label || null, d: null };
    }
    return out;
  };
  let drained = { rows: 0, loaf: 0, tasks: 0, samples: 0, events: 0, programs: 0, obs: 0 };
  B.drain = () => {
    const out = { rows: B.rows.splice(0), mirror: B.mirror.splice(0), clock: B.clock.splice(0), clockLast: B.clockLast || null, loaf: B.loaf.splice(0), tasks: B.tasks.splice(0), samples: B.samples.splice(0), events: B.events.splice(0),
      renderSplit: B.renderSplit.splice(0), programs: B.programs.splice(0), obs: B.obs.splice(0), kills: B.kills.splice(0), zeroHolds: B.zeroHolds.splice(0), hullMin: B.hullMin,
      bgTasks: globalThis.__SF_BG_TASKS__ ? globalThis.__SF_BG_TASKS__() : null };
    drained = null;
    return out;
  };
  B.final = () => {
    try { B.sampleReserve(); } catch (_) { /* diagnostic only */ }
    const out = { ships: Object.values(B.ships), standIns: Object.values(B.standIns), censusMax: B.censusMax, loafOk: B.loafOk, hullMin: B.hullMin,
      zeroOpen: B.zeroOpen, reserve: { cookLedgers: B.cookLedgers, builds: B.reserveBuilds },
      titleSwarmWarm: S.render?.titleSwarmWarm || null, titleFlightReserve: S.render?.titleFlightReserve || null,
      titleFoundryWarm: S.render?.titleFoundryWarm || null, menuSceneWarm: S.render?.menuSceneWarm || null,
      flightReserveRefusal: S.render?.flightReserveRefusal || null };
    try { out.freezeLog = JSON.parse(JSON.stringify(window.__SF_FREEZE_LOG__ || [])); } catch (_) { out.freezeLog = null; }
    // LOAD-1: the boot timeline's final table carries the title-dwell warm's start/done marks,
    // which analyze() uses to report the title's frame time while the warm runs.
    try { out.bootTimelineFinal = window.__SF_BOOT_TIMELINE__ ? window.__SF_BOOT_TIMELINE__.table() : null; } catch (_) { out.bootTimelineFinal = null; }
    try { out.poseAge = window.__SF_POSE_AGE__ ? window.__SF_POSE_AGE__.read() : null; } catch (_) { out.poseAge = null; }
    try { out.bgTasks = globalThis.__SF_BG_TASKS__ ? globalThis.__SF_BG_TASKS__() : null; } catch (_) { out.bgTasks = null; }
    try { out.geometryCaches = { staticBatch: S.render?.staticBatchGeometryCache ?? null, staticMerge: S.render?.staticMergeGeometryCache ?? null }; } catch (_) { out.geometryCaches = null; }
    try { out.onGlass = globalThis.__SF_LIVE_PROGRAMS__ ? globalThis.__SF_LIVE_PROGRAMS__() : null; } catch (_) { out.onGlass = null; }
    try { const m = S.render.renderer.__sfResidencyManager || renderOwner?._residencyManager; out.residency = m && m.snapshot ? m.snapshot() : null; } catch (_) { out.residency = null; }
    // TEXTURE-LATE-1: the drawn-with-unready-map line lives on the residency manager (the draw
    // guard that refuses the draw counts it). The unmapped-authored census is the companion.
    try {
      const R = out.residency || {};
      const U = B.unmappedReport ? B.unmappedReport() : null;
      out.texturesLate = {
        bodies: Number.isFinite(R.textureUnreadyBodies) ? R.textureUnreadyBodies : null,
        worstPerFrame: Number.isFinite(R.textureUnreadyWorstPerFrame) ? R.textureUnreadyWorstPerFrame : null,
        worstFrames: Number.isFinite(R.textureUnreadyWorstFrames) ? R.textureUnreadyWorstFrames : null,
        framesWithLate: Number.isFinite(R.textureUnreadyFrames) ? R.textureUnreadyFrames : null,
        unreadyDraws: Number.isFinite(R.textureUnreadyDraws) ? R.textureUnreadyDraws : null,
        uploadRequests: Number.isFinite(R.textureUploadRequests) ? R.textureUploadRequests : null,
        uploads: Number.isFinite(R.textureUploads) ? R.textureUploads : null,
        failOpen: Number.isFinite(R.textureFailOpen) ? R.textureFailOpen : null,
        rows: Array.isArray(R.textureFaults) ? R.textureFaults : [],
        unmappedBodies: U ? U.bodies : null, unmapped: U ? U.rows : [], unmappedSamples: U ? U.samples : [],
      };
    } catch (_) { out.texturesLate = null; }
    // VANISH-1: the presented-refusal ledger. `bodiesHidden` is the gate line: how many
    // drawables that had already been on screen were hidden again. `byCulprit` is the table:
    // entity kind/drawable/reason -> episodes -> mean and max frames.
    try {
      const R = out.residency || {};
      const episodes = Array.isArray(R.presentedRefusalEpisodes) ? R.presentedRefusalEpisodes : [];
      out.presentedRefusals = {
        bodiesHidden: Number.isFinite(R.visibleUnready) ? R.visibleUnready : null,
        presentedAdmits: Number.isFinite(R.presentedUnreadyAdmits) ? R.presentedUnreadyAdmits : null,
        holdRefusals: Number.isFinite(R.presentedHoldRefusals) ? R.presentedHoldRefusals : null,
        refusals: Number.isFinite(R.visibleUnreadyDraws) ? R.visibleUnreadyDraws : null,
        report: R.presentedHoldReport === true,
        episodes: episodes.slice(0, 48),
        byCulprit: Array.isArray(R.presentedRefusalByCulprit) ? R.presentedRefusalByCulprit : [],
      };
    } catch (_) { out.presentedRefusals = null; }
    try { const d = typeof globalThis.__sfPackageDetachDiagnostics === 'function' ? globalThis.__sfPackageDetachDiagnostics() : null; out.detachBlocks = d ? { total: d.presentedBlocks, byCause: d.presentedBlocksByCause } : null; } catch (_) { out.detachBlocks = null; }
    try { const r = S.render.renderer; out.compile = { refusals: r.__sfCompileRefusalCount | 0, fallbacks: r.__sfCompileFallbacks | 0, failOpen: r.__sfCompileFailOpen | 0, programs: r.info.programs.length, geometries: r.info.memory.geometries, textures: r.info.memory.textures }; } catch (_) { out.compile = null; }
    try { const g = window.SF.simLaneDiag();
      // MEASURE-SPLIT-1 fix 9: the >10 ms slow-apply ring, the per-event slow
      // listeners, and the per-reply apply split. analyze() ranks the top types.
      out.lane = { profile: g.workerSystemProfile || null, slowApplies: g.workerSlowApplies || null,
        slowEvents: g.workerSlowEvents || null, lastReplyWork: g.workerLastReplyWork || null,
        applyMaxMs: g.workerApplyMaxMs ?? null, applyOver100: g.workerApplyOver100 ?? null, applyMaxWork: g.workerApplyMaxWork || null,
        clock: g.workerClockLastDiagnostics || null, error: g.error || null }; } catch (_) { out.lane = null; }
    try { const ghosts = []; let n = 0; for (const e of S.entities.values()) { if (!e || e.type !== 'ship' || e.id === S.playerId || e.alive === false) continue; if (S.render.meshes.get(e.id)) continue; n++; if (ghosts.length < 8) ghosts.push({ id: e.id, keys: Object.keys(e).slice(0, 30), data: e.data ? Object.keys(e.data).slice(0, 20) : null, defId: e.data ? (e.data.defId || e.data.typeId || null) : null, name: e.name || (e.data && e.data.name) || null, team: e.team ?? null, hull: e.hull ?? null, radius: e.radius ?? null, pos: e.pos ? [Math.round(e.pos.x), Math.round(e.pos.z)] : null }); } out.undrawnShipEntities = { count: n, sample: ghosts }; } catch (_) { out.undrawnShipEntities = null; }
    try { let lights = 0; const stages = []; S.render.scene.traverse((o) => { if (o.isPointLight && o.visible !== false) lights++; if (/^arena-stage-/.test(o.name || '')) stages.push(o.name); }); out.scene = { pointLights: lights, arenaStages: stages }; } catch (_) { out.scene = null; }
    return out;
  };
  return true;
}

// ------------------------------------------------------------------ node helpers
async function drain() {
  const a = Date.now();
  const d = await page.evaluate(() => window.__bl.drain()).catch(() => null);
  const b = Date.now();
  if (!d) return;
  report.obs.push({ kind: 'drain', from: toPage(a), to: toPage(b) });
  appendFileSync(RAW, `${JSON.stringify(d)}\n`);
}
const status = async () => { const a = Date.now(); const st = await page.evaluate(() => window.__bl.status()).catch(() => null); statusLag.push(Date.now() - a); return st; };
const referenceTapeProgress = async () => page.evaluate(async () => {
  try {
    const reply = await window.SF.laneRpc('probeState', {});
    const result = reply && reply.result;
    if (!result || !result.referenceInputTape) return null;
    return { tick: result.tick, simTime: result.simTime, tape: result.referenceInputTape };
  } catch (_) { return null; }
}).catch(() => null);
const clickButton = (source) => page.evaluate((src) => {
  const re = new RegExp(src, 'i');
  const b = [...document.querySelectorAll('button, [role="button"]')].filter((x) => x.offsetParent !== null && !x.disabled)
    .find((x) => re.test(String(x.textContent || '').replace(/\s+/g, ' ').trim()));
  if (!b) return null;
  b.click();
  return String(b.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 40);
}, source).catch(() => null);
const gamePids = async () => app.evaluate(({ app: a }) => [{ pid: process.pid, type: 'Browser' }, ...a.getAppMetrics().map((m) => ({ pid: m.pid, type: m.type, cpu: m.cpu && m.cpu.percentCPUUsage, privMb: m.memory && Number.isFinite(m.memory.privateBytes) ? Math.round(m.memory.privateBytes / 1024) : null, wsMb: m.memory && Number.isFinite(m.memory.workingSetSize) ? Math.round(m.memory.workingSetSize / 1024) : null }))]).catch(() => []);
async function schedule(tag) {
  const procs = (await gamePids()).filter((x, i, all) => Number.isInteger(x.pid) && all.findIndex((y) => y.pid === x.pid) === i);
  const pids = procs.map((x) => x.pid);
  const renderer = procs.find((x) => x.type === 'Tab');
  const before = renderer ? processScheduling.readPriorityClass(renderer.pid) : null;
  const priorityApplied = processScheduling.setPriorityClass(pids, os.constants.priority.PRIORITY_ABOVE_NORMAL);
  const throttling = await processScheduling.setPowerThrottlingOptOut(pids, true);
  const row = { tag, at: Date.now(), processes: pids.length, priorityApplied, throttlingOptOut: throttling.applied, ok: throttling.ok && priorityApplied === pids.length,
    rendererPriorityBefore: before, rendererPriorityAfter: renderer ? processScheduling.readPriorityClass(renderer.pid) : null, detail: String(throttling.detail || '').slice(0, 160) };
  report.scheduling.push(row);
  log(`scheduling ${JSON.stringify(row)}`);
}
async function waitTitle(label) {
  await page.waitForLoadState('domcontentloaded', { timeout: 180_000 });
  await page.waitForFunction(() => !!(window.SF && window.SF.state && window.SF.bus), null, { timeout: 240_000 });
  const deadline = Date.now() + 240_000;
  for (;;) {
    const failure = await page.evaluate(() => document.querySelector('.sf-state[data-failure-message]')?.dataset.failureMessage || null).catch(() => null);
    if (failure) throw new Error(`boot failure: ${failure}`);
    const ready = await page.evaluate(() => { const el = document.querySelector('[data-screen="mainMenu"]'); if (!el) return false; const cs = getComputedStyle(el); return cs.display !== 'none' && cs.visibility !== 'hidden' && el.getClientRects().length > 0; }).catch(() => false);
    if (ready) break;
    if (Date.now() > deadline) throw new Error('main menu did not appear within 240 s');
    await sleep(250);
  }
  mark(`${label}-menu-in-dom`);
  const intro = await dismissCinematicIntro(page, () => {}, { timeout: 30_000 }).catch((e) => ({ error: String(e).slice(0, 120) }));
  await page.waitForFunction(() => { const b = document.querySelector('[data-screen="mainMenu"] [data-action="swarm"], [data-screen="mainMenu"] [data-action="newGame"]'); return !!b && !b.disabled && b.getAttribute('aria-disabled') !== 'true' && b.getClientRects().length > 0; }, null, { timeout: 90_000 });
  mark(`${label}-title-usable`, { intro });
}
const controlProbe = () => page.evaluate(() => { const S = window.SF.state; const me = S.entities?.get?.(S.playerId); return { live: S.mode === 'flight' && S.timeScale > 0 && S.render?.loadSession?.veil?.holdsSim !== true, playable: Number.isFinite(S.render?.loadSession?.paint?.firstPlayableFrameAt), phase: S.run?.phase ?? null, speed: me?.vel ? Math.hypot(me.vel.x || 0, me.vel.z || 0) : 0, wave: S.run?.wave ?? null, mode: S.mode }; }).catch(() => null);
/** From a press to control: first live+playable frame, and the first time held W actually moves the ship. */
async function timeToControl(label, pressedAt, { timeoutMs = 400_000, onPoll = null, holdKey = 'KeyW' } = {}) {
  const out = { pressedAt, liveS: null, movedS: null };
  if (holdKey) hand.down(holdKey);
  const end = Date.now() + timeoutMs;
  let speed0 = null;
  while (Date.now() < end) {
    const c = await controlProbe();
    if (c && c.live && c.playable) {
      if (out.liveS == null) { out.liveS = +((Date.now() - pressedAt) / 1000).toFixed(2); out.phaseAtLive = c.phase; speed0 = c.speed; mark(`${label}-live`, { s: out.liveS, phase: c.phase }); }
      if (!holdKey) { mark(`${label}-control`, { s: out.liveS, speed: +c.speed.toFixed(1), input: 'live frame' }); break; }
      if (speed0 > 8 || Math.abs(c.speed - speed0) > 6) { out.movedS = +((Date.now() - pressedAt) / 1000).toFixed(2); mark(`${label}-control`, { s: out.movedS, speed: +c.speed.toFixed(1) }); break; }
      if (out.liveS != null && (Date.now() - pressedAt) / 1000 - out.liveS > 25) { report.notes.push(`${label}: live for 25 s with W held and the ship's speed never changed`); break; }
    }
    if (onPoll) await onPoll(c);
    await sleep(100);
  }
  report.times[label] = out;
  return out;
}

// ------------------------------------------------------------------ the pilot
function createPilot(vp) {
  let aim = { x: vp.w * 0.7, y: vp.h * 0.45 };
  let aimGoal = { ...aim };
  hand.setAim(() => { // the cursor chases its goal like a wrist, not a teleport
    aim.x += (aimGoal.x - aim.x) * 0.12; aim.y += (aimGoal.y - aim.y) * 0.12;
    return aim;
  });
  let turnUntil = 0; let turnKey = 'KeyD'; let nextPower = Date.now() + 3000; let powerI = 0; let nextLine = Date.now() + 5000; let lineState = 0; let lineAt = 0;
  let fireOffUntil = 0; let nextFireBreak = Date.now() + 2600; let plowCleared = false; let nextDash = 0;
  return {
    counts: { powers: 0, lineTaps: 0, latched: 0, dashTaps: 0 },
    fly(st, { thrust = true, fire = true } = {}) {
      const now = Date.now();
      // HAZARD-TOW-1: while a towed coil is already biting (a foe in its reach), ease off so the
      // pack stays in the storm instead of being outrun. With nothing in reach, fly at the pack.
      // Reads the hazard page hook; without it this is the old pilot.
      const stormHold = st.towing === true && Number(st.coilInReach) >= 1 && Number(st.speed) > 95;
      if (stormHold) {
        hand.up('KeyW'); hand.up(turnKey);
        hand.down('KeyS');
        turnUntil = now + 400;
      } else {
        hand.up('KeyS');
        if (thrust) hand.down('KeyW'); else hand.up('KeyW');
        const ramCapture = CAPTURE_HULL === 'ship_mule' && st.hostile
          && Number.isFinite(st.hostile.noseErr) && Number.isFinite(st.hostile.d) && st.hostile.d < 320;
        if (ramCapture) {
          const err = st.hostile.noseErr;
          const ramKey = err > 0 ? 'KeyD' : 'KeyA';
          hand.up(ramKey === 'KeyD' ? 'KeyA' : 'KeyD');
          if (st.controlScheme === 'pilot' && Math.abs(err) > 0.16) { hand.down(ramKey); turnKey = ramKey; }
          else hand.up(ramKey);
          if (Math.abs(err) < 0.28 && st.hostile.d < 220 && now > nextDash) {
            hand.tap('ShiftLeft');
            this.counts.dashTaps++;
            nextDash = now + 1100;
          }
          turnUntil = now + 250;
        } else if (now > turnUntil) { // W held, A and D alternate in uneven holds with short gaps
          hand.up(turnKey);
          turnKey = turnKey === 'KeyD' ? 'KeyA' : 'KeyD';
          if ((now / 1000 | 0) % 5 !== 0) hand.down(turnKey);
          turnUntil = now + 700 + ((now * 7919) % 1500);
        }
      }
      // HAZARD-TOW-1: in helm-assist A/D are lateral STRAFE, so a towed coil flies where the cursor
      // points instead of crabbing off the line. Released after the turn block so the shared ram
      // pilot's presses cannot leak into the tow.
      if (st.towing === true) { hand.up('KeyA'); hand.up('KeyD'); }
      let goal = st.hostile || st.nav || null;
      const latchTarget = st.wave % 5 === 0 && st.throwable ? st.throwable : st.rock;
      if (lineState === 1 && latchTarget) goal = latchTarget;
      if (goal && Number.isFinite(goal.x)) aimGoal = { x: goal.x, y: goal.y };
      else { const a = now / 1000 * 1.3; aimGoal = { x: vp.w / 2 + Math.cos(a) * vp.w * 0.25, y: vp.h / 2 + Math.sin(a) * vp.h * 0.25 }; }
      if (fire && st.hostile) {
        if (now > nextFireBreak) { fireOffUntil = now + 260; nextFireBreak = now + 2200 + ((now * 31) % 1600); }
        hand.trigger(now > fireOffUntil);
      } else hand.trigger(false);
      if (fire && now > nextPower) { hand.tap(`Digit${1 + (powerI++ % 5)}`); this.counts.powers++; nextPower = now + 2600; }
      // HAZARD-TOW-1: drop a Plow that was left running before the latch, so its wide white sheet
      // does not sit on top of the coil's own arcs in the capture. One tap, once per tow.
      if (st.towing) {
        if (!plowCleared && Number(st.plowHeld) > 0) { hand.tap('Digit5'); this.counts.powers++; plowCleared = true; }
      } else plowCleared = false;
      // the Line: aim at a loose body, F to latch, carry it a beat, aim at the pack, F to let go
      if (lineState === 0 && now > nextLine && latchTarget && latchTarget.on && latchTarget.d < 420) { lineState = 1; lineAt = now; }
      else if (lineState === 1 && now - lineAt > 450) { hand.tap('KeyF'); this.counts.lineTaps++; lineState = 2; lineAt = now; }
      // HAZARD-TOW-1: a press that caught the wrong body (a rock) drops it at once and retries the
      // coil, so the carry window is not spent towing something that is not the hazard.
      else if (lineState === 2 && st.tether && st.coilId != null && st.tetherTargetId != null && st.tetherTargetId !== st.coilId) { hand.tap('KeyF'); this.counts.lineTaps++; lineState = 0; nextLine = now + 900; }
      // A press that caught nothing is retried soon, not held for the whole carry window.
      else if (lineState === 2 && !st.tether && now - lineAt > 1000 && LINE_HOLD_MS > 1800) { lineState = 0; nextLine = now + 1500; }
      else if (lineState === 2 && now - lineAt > LINE_HOLD_MS) { if (st.tether) { this.counts.latched++; hand.tap('KeyF'); this.counts.lineTaps++; } lineState = 0; nextLine = now + 6500; }
    },
    rest() { hand.releaseAll(); lineState = 0; },
  };
}

// ------------------------------------------------------------------ run
let cpu0 = null; let appCpuSamples = []; const memSamples = [];
// Per-process memory every 10 s (Electron app metrics; private bytes on Windows): peak per process type and total.
const sampleMemory = (p) => { const by = {}; let total = 0; for (const m of p) { if (!Number.isFinite(m.privMb)) continue; by[m.type] = (by[m.type] || 0) + m.privMb; total += m.privMb; } memSamples.push({ at: Date.now(), total, by }); };
let referenceTape = null;
try {
  if (PIN_REFERENCE) {
    const tapePath = path.join(OUT, 'reference-input-tape.json');
    const cachePath = path.join(ROOT, '.devshots', 'perf', `reference-input-tape-round${START_ROUND}-seed73311.json`);
    const refresh = argv['refresh-reference-tape'] === true;
    const tapeStarted = Date.now();
    let cacheHit = false;
    if (!refresh && existsSync(cachePath)) {
      copyFileSync(cachePath, tapePath);
      cacheHit = true;
    } else {
      const tapeArgs = [path.join(ROOT, 'scripts/runtime-engine-comparison/capture-tape.mjs'),
        '--input-only', `--round=${START_ROUND}`, `--steps=${REFERENCE_TAPE_STEPS}`, `--out=${tapePath}`];
      log(`generating deterministic round ${START_ROUND} reference input tape (${REFERENCE_TAPE_STEPS} authority steps)`);
      const generated = spawnSync(process.execPath, tapeArgs, { cwd: ROOT, encoding: 'utf8', timeout: 8 * 60_000, maxBuffer: 8 * 1024 * 1024 });
      report.referenceTape = {
        generator: 'scripts/runtime-engine-comparison/capture-tape.mjs --input-only',
        round: START_ROUND, steps: REFERENCE_TAPE_STEPS, path: tapePath,
        generationS: +((Date.now() - tapeStarted) / 1000).toFixed(2),
        status: generated.status, stdout: String(generated.stdout || '').trim().slice(-1200), stderr: String(generated.stderr || '').trim().slice(-1200),
      };
      if (generated.error) throw generated.error;
      if (generated.status !== 0) throw new Error(`reference tape generation failed (${generated.status}): ${report.referenceTape.stderr || report.referenceTape.stdout}`);
      copyFileSync(tapePath, cachePath);
    }
    referenceTape = JSON.parse(readFileSync(tapePath, 'utf8'));
    if (referenceTape.schema !== 'spaceface.reference-input-tape.v1' || !Array.isArray(referenceTape.commands) || !referenceTape.commands.length) {
      throw new Error('reference tape is missing the v1 command tape');
    }
    if (referenceTape.wave !== START_ROUND || referenceTape.seed !== 73311) throw new Error(`reference tape is for wave ${referenceTape.wave} seed ${referenceTape.seed}, not round ${START_ROUND} seed 73311`);
    const tapeBytes = readFileSync(tapePath);
    report.referenceTape = { ...(report.referenceTape || {}),
      generator: 'scripts/runtime-engine-comparison/capture-tape.mjs --input-only',
      round: START_ROUND, steps: REFERENCE_TAPE_STEPS, path: tapePath, cachePath, cacheHit,
      generationS: +((Date.now() - tapeStarted) / 1000).toFixed(2),
      schema: referenceTape.schema, arenaId: referenceTape.arenaId, seed: referenceTape.seed, wave: referenceTape.wave,
      commands: referenceTape.commands.length, lastTick: referenceTape.commands.at(-1)?.tick ?? null,
      sha256: createHash('sha256').update(tapeBytes).digest('hex'),
    };
    log(`reference input tape ${JSON.stringify({ wave: referenceTape.wave, seed: referenceTape.seed, commands: referenceTape.commands.length, cacheHit })}`);
  }
  const { _electron: electron } = await loadPlaywright({ disposableScratch: !PROFILE });
  const launchedAt = Date.now();
  report.times.launchedAt = launchedAt;
  app = await electron.launch(iso.options);
  ownedRuntime = { electronApp: app, childProcess: app.process() };
  ownedRuntime.processMonitor = createElectronProcessMonitor(ownedRuntime);
  page = await app.firstWindow({ timeout: 180_000 });
  ownedRuntime.page = page;
  mark('first-window', { s: +((Date.now() - launchedAt) / 1000).toFixed(2) });
  const tracker = createElectronCanonicalUrlTracker(page, { bootstrapTimeoutMs: 90_000, allowAnyLoopbackPort: true });
  ownedRuntime.canonicalUrlTracker = tracker;
  ownedRuntime.rootUrl = assertIsolatedElectronRootUrl(await tracker.waitForCanonicalRoot(90_000));
  installCspSafePlaywrightPolling(page);
  page.on('pageerror', (e) => { if (report.errors.length < 40) report.errors.push({ at: Date.now(), text: String(e.message || e).slice(0, 300) }); });
  page.on('console', (m) => { const t = m.text(); if (/GPU brick/.test(t) && (report.bricks ||= []).length < 80) report.bricks.push({ at: Date.now(), text: t.slice(0, 600) }); });
  if (referenceTape) {
    await page.addInitScript((tape) => {
      const originalPostMessage = Worker.prototype.postMessage;
      Worker.prototype.postMessage = function postMessage(message, ...options) {
        if (!globalThis.__sfReferenceTapeSent && message && message.kind === 'init'
          && message.profile === 'production' && message.clockMode === 'worker-local') {
          Worker.prototype.postMessage = originalPostMessage;
          globalThis.__sfReferenceTapeSent = true;
          return Reflect.apply(originalPostMessage, this, [{ ...message, referenceInputTape: tape }, ...options]);
        }
        return Reflect.apply(originalPostMessage, this, [message, ...options]);
      };
    }, referenceTape);
  }
  await waitTitle('boot1');
  report.times.launchToTitleS = +((Date.now() - launchedAt) / 1000).toFixed(2);
  // his settings: seeded into this profile's storage; a boot that already has them is not reloaded
  const have = await page.evaluate(() => { try { return localStorage.getItem('sf.settings.profile.v1'); } catch (_) { return null; } });
  const settingsNeedReload = !!(ownerSettings && have !== ownerSettings.text);
  if (settingsNeedReload) await page.evaluate((text) => { try { localStorage.setItem('sf.settings.profile.v1', text); } catch (_) { /* storage gated */ } }, ownerSettings.text);
  if (NO_TITLE_WARM) {
    await page.evaluate(() => { try { localStorage.setItem('sf.debug.noTitleSwarmWarm', '1'); } catch (_) { /* storage gated */ } });
    report.notes.push('LOAD-2 A/B: the title warms are disabled in this profile');
  }
  if (settingsNeedReload || referenceTape || NO_TITLE_WARM) {
    const reloadAt = mark(settingsNeedReload ? 'settings-reference-reload'
      : (referenceTape ? 'reference-tape-reload' : 'no-title-warm-reload'));
    await page.reload({ waitUntil: 'domcontentloaded' });
    await waitTitle('boot2');
    report.times.reloadToTitleS = +((Date.now() - reloadAt) / 1000).toFixed(2);
    report.times.settingsReload = settingsNeedReload;
    if (settingsNeedReload) report.notes.push('his settings were not in this profile: they were seeded and the page reloaded once, so launch -> title is split into a first boot on game defaults and a reload on his settings');
    if (referenceTape) report.notes.push('the pinned reference input tape was attached to the production worker after one controlled reload; live keyboard and mouse input are suppressed during the taped fight');
  } else report.times.settingsReload = false;
  if (referenceTape && !await page.evaluate(() => globalThis.__sfReferenceTapeSent === true)) {
    throw new Error('reference input tape was not delivered to the production sim worker');
  }
  if (!ownerSettings) report.notes.push('his settings file was not found: game defaults were used');
  if (!await page.evaluate(() => typeof window.SF.simLaneDiag === 'function')) {
    await page.waitForFunction(() => typeof window.SF.simLaneDiag === 'function', null, { timeout: 120_000 }).catch(() => { report.notes.push('no sim worker lane (simLaneDiag missing): the game fell back to the main-thread simulation'); });
  }
  cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setFocusEmulationEnabled', { enabled: true }).catch(() => {});
  let realm = await page.evaluate(() => ({ w: innerWidth, h: innerHeight, dpr: devicePixelRatio, coi: globalThis.crossOriginIsolated === true, search: location.search }));
  if (!(realm.w === WANT.w && realm.h === WANT.h && Math.abs(realm.dpr - WANT.dpr) < 0.01)) {
    report.notes.push(`window opened at ${realm.w}x${realm.h}@${realm.dpr}; forced to ${WANT.w}x${WANT.h}@${WANT.dpr} through a device-metrics override`);
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: WANT.w, height: WANT.h, deviceScaleFactor: WANT.dpr, mobile: false });
    await sleep(800);
    realm = { ...(await page.evaluate(() => ({ w: innerWidth, h: innerHeight, dpr: devicePixelRatio, coi: globalThis.crossOriginIsolated === true, search: location.search }))), sizedBy: 'device-metrics override' };
  }
  report.realm = realm;
  report.realm.workerBundleDigest = await page.evaluate(async () => { try { const res = await fetch('/src/core/wholeSimBrowserWorker.js', { method: 'HEAD', cache: 'no-store' }); return res.headers.get('X-SpaceFace-Dev-Sim-Worker-Digest') || null; } catch (_) { return null; } }).catch(() => null);
  const t1 = Date.now(); const pageNow = await page.evaluate(() => performance.now()); const t2 = Date.now();
  pageClockOffset = pageNow - (t1 + t2) / 2;
  await page.evaluate(installRecorder, { invuln: report.invulnerable, textureAdmission: TEXTURE_ADMISSION });
  // --page-hook=<file>: an extra measurement script evaluated in the page right after the recorder
  // (it may wrap window.__bl.drain to ride raw.ndjson). Measurement only; the default capture is unchanged.
  if (argv['page-hook']) { report.pageHook = { file: String(argv['page-hook']), result: await page.evaluate(readFileSync(path.resolve(ROOT, String(argv['page-hook'])), 'utf8')).catch((err) => `failed: ${err && err.message}`) }; log(`page hook ${JSON.stringify(report.pageHook)}`); }
  await page.evaluate(() => { try { window.__SF_POSE_AGE__ && window.__SF_POSE_AGE__.reset(); } catch (_) { /* optional */ } });
  report.bootTimeline = await page.evaluate(() => { try { return window.__SF_BOOT_TIMELINE__ && window.__SF_BOOT_TIMELINE__.table ? window.__SF_BOOT_TIMELINE__.table() : null; } catch (_) { return null; } }).catch(() => null);
  await schedule('title');
  cpu0 = cpuTimes();
  const vp = { w: WANT.w, h: WANT.h };
  hand = createHand(cdp, vp);
  if (!PIN_REFERENCE) hand.start();
  const pilot = createPilot(vp);
  await shot('title');
  if (TITLE_DWELL_S > 0) {
    report.notes.push(`title dwell ${TITLE_DWELL_S}s before the Swarm door (LOAD-2)`);
    await sleep(TITLE_DWELL_S * 1000);
  }
  const drainTimer = setInterval(() => { drain().catch(() => {}); }, 60_000);
  const schedTimer = setInterval(() => { schedule('recheck').catch(() => {}); }, 60_000);
  const memTimer = setInterval(() => { gamePids().then((p) => { appCpuSamples.push({ at: Date.now(), cpu: p.reduce((s, m) => s + (Number(m.cpu) || 0), 0) }); sampleMemory(p); }).catch(() => {}); }, 10_000);
  const readConfig = () => page.evaluate(() => {
    const S = window.SF.state; const v = (S.settings && S.settings.video) || {}; const r = S.render && S.render.renderer;
    return { gpu: S.render.gpu || null, canvas: r && r.domElement ? [r.domElement.width, r.domElement.height] : null, pixelRatio: r && r.getPixelRatio ? r.getPixelRatio() : null,
      frameCap: S.render.frameCap, displayHz: S.render.displayHz || null, focused: document.hasFocus(), visibility: document.visibilityState,
      simLane: window.SF.ctx?.simLane ?? null,
      renderGraphUnavailable: S.render.renderGraphUnavailable === true,
      video: { qualityMode: v.qualityMode, qualityPreset: v.qualityPreset, frameCap: v.frameCap, renderScale: v.renderScale, dynamicResolution: v.dynamicResolution, bloom: v.bloom, shadows: v.shadows,
        pixelRatioCap: v.pixelRatioCap, vsync: v.vsync, renderGraph: v.renderGraph, particleQuality: v.particleQuality, postFx: v.postFx, nocturne: v.nocturne },
      controlScheme: S.settings?.gameplay?.controlScheme ?? null };
  }).catch(() => null);
  report.configAtTitle = await readConfig();
  const t0 = Date.now();
  const wallCap = t0 + MAX_MIN * 60_000;
  let lastPeriodic = Date.now();
  const periodic = async (st) => { if (Date.now() - lastPeriodic >= SHOT_PERIOD_MS) { lastPeriodic = Date.now(); await shot(`t${String(Math.round((Date.now() - t0) / 1000)).padStart(4, '0')}`, { wave: st?.wave ?? null, phase: st?.phase ?? null }); } };

  if (CAPTURE === 'swarm') {
    let launchAt;
    if (START_ROUND > 1 || CAPTURE_HULL) {
      // Rounds past the first are entered on the game's own launch seam (the door only opens round 1).
      report.notes.push(`this capture starts at round ${START_ROUND} on the launch seam (crucibleLaunch.requestCrucibleRun), not through the door`);
      await page.waitForFunction(() => { const ui = window.SF.registry && window.SF.registry.get && window.SF.registry.get('ui'); const m = ui && (ui.screenManager || ui.manager); return !!(m && typeof m.hasScreen === 'function' && m.hasScreen('crucibleDraft')); }, null, { timeout: 120_000 }).catch(() => {});
      launchAt = mark('seam-launch', { round: START_ROUND });
      const res = await page.evaluate(async ({ round, hullId }) => {
        const { swarmStartAtRound, swarmArcadeSeedFor } = await import('/src/data/swarmLadder.js');
        const L = await import('/src/ui/crucibleLaunch.js');
        const { SWARM_RULESET } = await import('/src/data/swarmMode.js');
        const start = swarmStartAtRound(String(round));
        const arenaId = L.CRUCIBLE_ARENA_ID;
        const openingGun = hullId ? (L.swarmOpeningGuns(hullId).find((gun) => gun.defId === L.SWARM_DEFAULT_GUN_ID) || L.swarmOpeningGuns(hullId)[0] || null) : null;
        const setup = hullId
          ? L.crucibleHullSetupFor({ hullId, seed: swarmArcadeSeedFor(arenaId) || L.freshSeed(), arenaId, ruleset: SWARM_RULESET, startWave: start.startWave,
            loadout: openingGun ? [{ slotIndex: openingGun.slotIndex, defId: openingGun.defId }] : [] })
          : L.crucibleSetupFor({ starterId: L.CRUCIBLE_DEFAULT_STARTER_ID, seed: swarmArcadeSeedFor(arenaId) || L.freshSeed(), arenaId, ruleset: SWARM_RULESET, startWave: start.startWave });
        if (hullId && setup.ok) setup.value.openArmoryBeforeRound1 = false;
        if (!setup.ok) return { ok: false, issues: (setup.issues || []).map((x) => x.message) };
        const access = window.SF.state.settings && window.SF.state.settings.accessibility; if (access) access.firstLightOffered = true;
        L.requestCrucibleRun(window.SF.bus, setup, SWARM_RULESET);
        return { ok: true, arenaId, wave: start.startWave, hull: setup.value.hullId };
      }, { round: START_ROUND, hullId: CAPTURE_HULL }).catch((e) => ({ ok: false, error: String(e).slice(0, 200) }));
      report.seamLaunch = res;
      if (!res.ok) throw new Error(`seam launch failed: ${JSON.stringify(res)}`);
    } else {
      const pressAt = mark('swarm-door-press');
      await page.evaluate(() => { const b = document.querySelector('[data-screen="mainMenu"] [data-action="swarm"]'); if (b) b.click(); });
      const launchBtn = page.getByRole('button', { name: 'Launch round 1', exact: true });
      await launchBtn.waitFor({ state: 'visible', timeout: 60_000 });
      report.times.doorToSetupS = +((Date.now() - pressAt) / 1000).toFixed(2);
      await shot('swarm-setup');
      launchAt = mark('launch-round-1');
      await launchBtn.click({ timeout: 15_000 });
    }
    await timeToControl('playToControl', launchAt, { onPoll: async () => { if (START_ROUND > 1 || CAPTURE_HULL) { await clickButton('^Fit free'); await clickButton('^(Launch round \\d+|Launch|Keep current loadout|Continue|Start run|Retry)'); } if (Date.now() - lastPeriodic > 4000) { lastPeriodic = Date.now(); await shot('loading'); } } });
    report.times.launchToFirstControlS = +(((report.times.playToControl.movedS ?? report.times.playToControl.liveS ?? NaN) * 1000 + (launchAt - report.times.launchedAt)) / 1000).toFixed(2);
    report.configInFlight = await readConfig();
    let referenceWindow = null;
    if (PIN_REFERENCE) {
      for (let tries = 0; tries < 60 && !referenceWindow; tries++) {
        const progress = await referenceTapeProgress();
        if (progress?.tape?.firstAuthorityTick != null && Number.isFinite(progress.tick) && Number.isFinite(progress.simTime)) {
          const tapeStartSim = progress.simTime - ((progress.tick - progress.tape.firstAuthorityTick) / 60);
          referenceWindow = {
            startS: REFERENCE_WINDOW_START_S, endS: REFERENCE_WINDOW_END_S,
            tapeFirstAuthorityTick: progress.tape.firstAuthorityTick,
            tapeStartSim: +tapeStartSim.toFixed(6),
            startSim: +(tapeStartSim + REFERENCE_WINDOW_START_S).toFixed(6),
            endSim: +(tapeStartSim + REFERENCE_WINDOW_END_S).toFixed(6),
          };
        } else await sleep(250);
      }
      if (!referenceWindow) throw new Error('reference input tape never entered the pinned Swarm fight');
      report.referenceWindow = referenceWindow;
      mark('reference-window', referenceWindow);
    }
    await shot(`round-${START_ROUND}-start`, { wave: START_ROUND });
    const swarmControlAt = Date.now();
    let hitchCaptureRequested = false; let hitchCaptureResult = null;
    let waveSince = Date.now(); let lastWave = null; let lastPhase = null; let cards = 0; let ended = 'wall cap'; let runOvers = 0; let lastCardShot = 0; let lastDraftShot = 0;
    while (Date.now() < wallCap) {
      const st = await status();
      if (!st) { await sleep(200); continue; }
      if (st.wave !== lastWave) {
        mark('wave', { wave: st.wave, phase: st.phase, arena: st.arena });
        lastWave = st.wave; waveSince = Date.now();
        if (st.live) await shot(`round-${st.wave}-start${st.wave % 5 === 0 ? '-boss' : ''}`, { wave: st.wave });
      }
      if (st.phase !== lastPhase) { mark('phase', { wave: st.wave, phase: st.phase }); lastPhase = st.phase; }
      if (referenceWindow && Number.isFinite(st.sim) && st.sim >= referenceWindow.endSim + 0.5) { ended = `reference window ${referenceWindow.startS}-${referenceWindow.endS}s complete`; break; }
      if (st.wave != null && st.wave > ROUNDS && st.live) { ended = `round ${ROUNDS} cleared`; break; }
      if (st.wave != null && st.wave % 5 === 0 && Date.now() - waveSince > BOSS_CAP_S * 1000) { ended = `boss round ${st.wave} not cleared in ${BOSS_CAP_S} s`; await shot(`boss-${st.wave}-cap`, { wave: st.wave }); break; }
      if (st.runOver) {
        runOvers++;
        pilot.rest();
        await shot(`run-over-unplanned-${runOvers}`, { wave: st.wave });
        report.notes.push(`unplanned Run Over in round ${st.wave} at ${Math.round((Date.now() - t0) / 1000)} s (hull min ${st.hull}); Again pressed`);
        if (runOvers > 4) { ended = 'died five times'; break; }
        hand.tap('Enter'); await sleep(1500);
        if ((await status())?.runOver) await clickButton('^(Again|Retry|Run it again|Run again|Play again)');
        await sleep(3000);
        continue;
      }
      if (st.card) {
        pilot.rest();
        if (Date.now() - lastCardShot > 1500) { lastCardShot = Date.now(); cards++; await shot(`levelup-${cards}`, { wave: st.wave }); }
        hand.tap('Digit1');
        await sleep(350);
        continue;
      }
      if (!st.live) {
        pilot.rest();
        if (st.buttons.length && Date.now() - lastDraftShot > 4000) { lastDraftShot = Date.now(); await shot(`between-rounds-${st.wave}`, { wave: st.wave, buttons: st.buttons.slice(0, 6) }); }
        const clicked = await clickButton('^(Launch round \\d+|Launch|Keep going|Continue|Next|Keep current loadout|Start run|Resume)');
        if (clicked) mark('screen-button', { clicked, wave: st.wave });
        await sleep(400);
        continue;
      }
      // HAZARD-TOW-1: while the hazard hook reports a coil in tow, the pilot drags it and holds fire.
      if (!PIN_REFERENCE) pilot.fly(st, { fire: !st.towing });
      if (!hitchCaptureRequested && Date.now() - swarmControlAt > 8000) {
        hitchCaptureRequested = true;
        hitchCaptureResult = await page.evaluate(async () => {
          if (typeof window.SF?.hitchReportNow === 'function') return window.SF.hitchReportNow('probe-manual');
          if (window.__SF_HITCH_RECORDER__ && typeof window.__SF_HITCH_RECORDER__.capture === 'function') {
            return window.__SF_HITCH_RECORDER__.capture('probe-manual');
          }
          return { ok: false, error: 'hitch recorder missing' };
        }).catch((error) => ({ ok: false, error: String(error).slice(0, 200) }));
        if (hitchCaptureResult?.ok === true && typeof hitchCaptureResult.path === 'string') {
          try {
            const evidencePath = path.join(OUT, path.basename(hitchCaptureResult.path));
            copyFileSync(hitchCaptureResult.path, evidencePath);
            hitchCaptureResult.evidencePath = evidencePath;
          } catch (error) {
            hitchCaptureResult.copyError = String(error && error.message || error).slice(0, 160);
          }
        }
        report.hitchCapture = hitchCaptureResult;
        mark('hitch-capture', { ok: hitchCaptureResult?.ok === true, path: hitchCaptureResult?.path || null, backend: hitchCaptureResult?.backend || null });
      }
      await periodic(st);
      // Measurement page hooks may request a reaction-frame capture; the hook stays
      // observer-only and this Node side owns the actual compositor screenshot.
      const shotRequest = await page.evaluate(() => {
        const request = window.__sfShotRequest;
        window.__sfShotRequest = null;
        return request || null;
      }).catch(() => null);
      if (shotRequest && shotRequest.label) {
        await shot(String(shotRequest.label), { wave: st.wave, phase: st.phase, tumble: shotRequest.tumble || null });
      }
      await sleep(150);
    }
    report.hitchCapture = hitchCaptureResult;
    report.swarm = { ended, cards, runOversUnplanned: runOvers, reachedWave: lastWave, pilot: pilot.counts, playedS: Math.round((Date.now() - t0) / 1000) };
    // HAZARD-TOW-1: the hazard hook's summary (absent without --page-hook=scripts/hazard-tow-page-hook.js).
    report.hazardTow = await page.evaluate(() => window.__blHazard || null).catch(() => null);
    mark('swarm-main-ended', report.swarm);
    if (PIN_REFERENCE && report.referenceTape) report.referenceTape.finalProgress = await referenceTapeProgress();
    await drain();
    if (!PIN_REFERENCE && !SKIP_PLANNED_DEATH) {
    // ---- the planned death: switch off, stop fighting, Run Over, Again -> control
    await page.evaluate(() => { window.__bl.invuln = false; try { window.SF.bus.emit('debug:invulnerable', { on: false, probe: true }); } catch (_) { /* dev switch */ } });
    mark('invulnerability-off');
    const dieBy = Date.now() + 300_000; let over = false;
    while (Date.now() < dieBy) {
      const st = await status();
      if (st?.runOver) { over = true; break; }
      if (st?.card) { hand.tap('Digit1'); await sleep(350); continue; }
      if (st && !st.live) { await clickButton('^(Launch round \\d+|Launch|Keep going|Continue|Next|Keep current loadout)'); await sleep(400); continue; }
      pilot.rest();
      await periodic(st);
      await sleep(300);
    }
    pilot.rest();
    if (over) {
      mark('run-over');
      await sleep(1200);
      await shot('run-over');
      const againAt = mark('again-press');
      hand.tap('Enter');
      await sleep(600);
      if ((await status())?.runOver) { const c = await clickButton('^(Again|Retry|Run it again|Run again|Play again)'); mark('again-click-fallback', { c }); }
      await timeToControl('againToControl', againAt, { timeoutMs: 240_000 });
      await shot('again-round-1');
      const until = Date.now() + 12_000;
      await page.evaluate(() => { window.__bl.invuln = true; });
      while (Date.now() < until) { const st = await status(); if (st?.live) pilot.fly(st); await sleep(150); }
      await shot('again-round-1-12s');
    } else report.notes.push('the ship did not die within 300 s of switching invulnerability off: Run Over and Again -> control were not measured');
    pilot.rest();
    }
  } else if (CAPTURE === 'adventure') {
    // ADV-ROUTE-1: the actor performs the taught opening only: tap F latch, hold F reel,
    // tap F throw, press E for berth/dock, then use Jobs/Accept/Undock. No survival piloting.
    report.notes.push('adventure capture drives taught opening inputs only: tap F latch, hold F reel, tap F throw, E berth/dock, Jobs accept, undock');
    const pressAt = mark('new-game-press');
    await page.evaluate(() => { document.querySelector('[data-screen="mainMenu"] [data-action="newGame"]')?.click(); });
    await timeToControl('playToControl', pressAt, { holdKey: null,
      onPoll: async () => {
        await page.evaluate(() => {
          const ok = document.querySelector('#sf-confirm-root .sf-confirm__ok');
          if (ok && ok.getClientRects().length) { ok.click(); return; }
          const ng = document.querySelector('[data-screen="mainMenu"] [data-action="newGame"]');
          if (ng && ng.getClientRects().length) { ng.click(); return; }
          const launch = [...document.querySelectorAll('#screens button')].find((x) => x.offsetParent && !x.disabled && /^launch/i.test((x.textContent || '').trim()));
          if (launch) launch.click();
        }).catch(() => {});
        if (Date.now() - lastPeriodic > 4000) { lastPeriodic = Date.now(); await shot('loading'); }
      } });
    report.times.launchToFirstControlS = +(((report.times.playToControl.liveS ?? NaN) * 1000 + (pressAt - report.times.launchedAt)) / 1000).toFixed(2);
    report.configInFlight = await readConfig();
    await page.evaluate(() => {
      const q = window.__advRoute = { denials: [], latches: [], throws: [], reels: [] };
      const push = (a, p) => { if (a.length < 80) a.push({ ...(p || {}), sim: window.SF?.state?.simTime ?? null }); };
      window.SF.bus.on('tether:latchDenied', (p) => push(q.denials, p));
      window.SF.bus.on('tether:latched', (p) => push(q.latches, p));
      window.SF.bus.on('massline:throw', (p) => push(q.throws, p));
      window.SF.bus.on('tether:reel', (p) => push(q.reels, p));
    });
    const advStatus = () => page.evaluate(() => {
      const S = window.SF?.state, me = S?.entities?.get?.(S.playerId);
      if (!S || !me) return null;
      const ob = S.onboarding || {}, rs = ob.rescue || {}, ids = rs.ids || {};
      const ent = (id) => id != null ? S.entities.get(id) : null;
      const dist = (e) => e?.pos && me.pos ? +Math.hypot(e.pos.x - me.pos.x, e.pos.z - me.pos.z).toFixed(1) : null;
      const proj = window.SF.ctx?.helpers?.worldToScreen;
      const scr = (e) => {
        if (!e?.pos || typeof proj !== 'function') return null;
        try { const q = proj({ x: e.pos.x, y: 0, z: e.pos.z }, {}); return q && Number.isFinite(q.x) && Number.isFinite(q.y) ? { x: q.x, y: q.y } : null; } catch (_) { return null; }
      };
      const info = (e) => e ? { id: e.id, type: e.type, kind: e.data?.kind || null, role: e.data?.rescueRole || null, alive: e.alive !== false, d: dist(e), screen: scr(e) } : null;
      const wp = S.nav?.waypoint || null, wpD = wp?.pos && me.pos ? +Math.hypot(wp.pos.x - me.pos.x, wp.pos.z - me.pos.z).toFixed(1) : null;
      const txt = (el) => el?.innerText?.replace(/\s+/g, ' ').trim() || '';
      const accept = document.querySelector('.sx-ct-commit[data-accept]:not(:disabled)');
      const row = document.querySelector('.sx-ct-row.is-pick[data-mid], .sx-ct-row[data-mid]');
      const lineState = S.player?.tether || me.tether || {};
      return { sim: S.simTime || 0, mode: S.mode || '', top: S.ui?.topScreen || null, live: S.mode === 'flight', docked: !!(S.ui?.docked || me.flags?.docked), dockInRange: !!(S.ui?.dockInRange || S.player?.dockInRange),
        objective: wp?.reason || txt(document.querySelector('.sf-mission-tracker, [class*="mission-tracker"]')),
        waypoint: wp ? { label: wp.label || null, reason: wp.reason || null, markerId: wp.markerId || null, d: wpD } : null,
        onboarding: { beat: ob.currentBeat ?? null, done: Object.entries(ob.beatDoneAt || {}).filter(([, v]) => v != null).map(([k]) => k), rescueCurrent: rs.current ?? null, rescueDone: rs.done || null, fails: rs.fails || 0 },
        rock: info(ent(ids.rock)), wreck: info(ent(ids.derelict)), target: info(ent(lineState.targetId)),
        line: { active: !!lineState.active, targetId: lineState.targetId ?? null, restLength: Number.isFinite(lineState.restLength) ? +lineState.restLength.toFixed(1) : null },
        jobs: { mounted: !!document.querySelector('.sx-ct'), rows: document.querySelectorAll('.sx-ct-row[data-mid]').length, firstRow: txt(row), firstRowId: row?.getAttribute('data-mid') || null, acceptVisible: !!accept, acceptId: accept?.getAttribute('data-accept') || null, acceptText: txt(accept) },
        missions: { activeCount: Array.isArray(S.missions?.active) ? S.missions.active.length : 0, activeIds: Array.isArray(S.missions?.active) ? S.missions.active.map((m) => m?.id).slice(0, 12) : [] },
        sectorId: S.world?.currentSectorId || null,
        autopilot: S.nav?.autopilot ? { active: S.nav.autopilot.active === true, phase: S.nav.autopilot.phase || null } : null,
        travelLanes: S.travelLanes ? { laneId: S.travelLanes.laneId || null, inLane: S.travelLanes.inLane === true, segmentIndex: S.travelLanes.segmentIndex ?? null, segmentState: S.travelLanes.segmentState || null, disrupted: S.travelLanes.disrupted === true, boosted: S.travelLanes.boosted === true } : null,
        hints: { firstHaulMassAmbush: S.player?.hints?.firstHaulMassAmbush === true },
        routeLog: { denials: (window.__advRoute?.denials || []).slice(-6), latches: (window.__advRoute?.latches || []).slice(-4), throws: (window.__advRoute?.throws || []).length, reels: (window.__advRoute?.reels || []).slice(-4) } };
    }).catch(() => null);
    const advAim = { x: WANT.w / 2, y: WANT.h / 2 };
    hand.setAim(() => advAim);
    const aimAt = (e, fallbackX = null, fallbackY = null) => {
      const q = e?.screen;
      if (q && q.x > 0 && q.x < WANT.w && q.y > 0 && q.y < WANT.h) { advAim.x = q.x; advAim.y = q.y; }
      else if (fallbackX != null) { advAim.x = fallbackX; advAim.y = fallbackY; }
    };
    const clickPublic = async (selector) => {
      const box = await page.evaluate((sel) => {
        const el = document.querySelector(sel);
        if (!el || el.disabled) return null;
        const r = el.getBoundingClientRect();
        if (!r || r.width < 2 || r.height < 2) return null;
        return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
      }, selector).catch(() => null);
      if (!box) return false;
      advAim.x = box.x; advAim.y = box.y;
      await sleep(120);
      hand.trigger(true); await sleep(90); hand.trigger(false);
      await sleep(120);
      return true;
    };
    const controlAt = Date.now(), beatTimes = {};
    const beat = async (key, st, extra = {}) => {
      if (beatTimes[key]) return;
      beatTimes[key] = { wallS: +((Date.now() - controlAt) / 1000).toFixed(2), simS: +(st?.sim || 0).toFixed(2), objective: st?.objective || '', ...extra };
      mark(`adv-beat-${key}`, beatTimes[key]); await shot(`beat-${key}`, { beat: key });
    };
    const armCeresGate = async () => {
      pilot.rest();
      const gate = await TRAVEL_PUBLIC_HELPERS.readNearestGate(page, 'sector_ceres_belt').catch(() => null);
      if (!gate?.name) return false;
      await page.keyboard.press('KeyN').catch(() => {});
      if (!await TRAVEL_PUBLIC_HELPERS.waitVisibleSafe(page, '[data-screen="galaxyMap"]', 8000)) return false;
      await TRAVEL_PUBLIC_HELPERS.searchAndSelect(page, gate.name, /gate/i).catch(() => {});
      const setWaypoint = page.getByRole('button', { name: 'Set Waypoint', exact: true }).first();
      if (!await setWaypoint.isVisible().catch(() => false)) return false;
      await TRAVEL_PUBLIC_HELPERS.clickPersistentButton(page, setWaypoint).catch(() => {});
      const armed = await page.waitForFunction(() => {
        const ap = window.SF?.state?.nav?.autopilot;
        return !!(ap && ap.active === true && ap.target);
      }, null, { timeout: 8000 }).then(() => true).catch(() => false);
      await page.locator('[data-screen="galaxyMap"]').waitFor({ state: 'hidden', timeout: 6000 }).catch(() => {});
      await page.locator('#gl-canvas').focus().catch(() => {});
      return armed;
    };
    let phase = 'berth', phaseAt = Date.now(), actionAt = 0, dockAt = 0, ended = 'wall cap';
    let jobState = 'closed', initialMissionCount = null, linePresses = 0, dockPresses = 0, reelStartedAt = 0, lastStatus = null;
    let gateArmTried = false, clearSince = 0, combatSince = 0, jumpArmed = false, arrivalAt = 0;
    await shot('adventure-control');
    while (Date.now() < wallCap) {
      const st = await advStatus();
      if (!st) { await sleep(250); continue; }
      lastStatus = st;
      await periodic({ wave: null, phase });
      const now = Date.now();
      if (['latch', 'reel', 'throw-aim', 'throw-wait', 'swing-wait'].includes(phase)) {
        const openingFlight = await status();
        if (openingFlight?.live) pilot.fly(openingFlight);
      }
      if (phase === 'latch') {
        if (st.line.active && st.rock && st.line.targetId === st.rock.id) {
          phase = 'reel'; phaseAt = now; reelStartedAt = now; await hand.down('KeyF');
          await beat('latched-rock', st, { target: st.target, linePresses });
        } else {
          aimAt(st.rock, WANT.w / 2 - 120, WANT.h / 2 - 110);
          if (now - actionAt > 850) { await hand.tap('KeyF', 70); linePresses += 1; actionAt = now; }
          if (now - phaseAt > 35_000) { ended = 'first latch did not land within 35 s'; break; }
        }
      } else if (phase === 'reel') {
        if (!st.line.active) { await hand.up('KeyF'); phase = 'latch'; phaseAt = now; }
        else if ((st.line.restLength != null && st.line.restLength <= 62) || now - reelStartedAt > 4500) {
          await hand.up('KeyF'); await beat('reeled-rock', st, { restLength: st.line.restLength, reelWallS: +((now - reelStartedAt) / 1000).toFixed(2) });
          phase = 'throw-aim'; phaseAt = now;
        }
      } else if (phase === 'throw-aim') {
        aimAt(st.wreck, WANT.w / 2 + 150, WANT.h / 2 - 80);
        if (now - phaseAt > 450) { await hand.tap('KeyF', 70); linePresses += 1; phase = 'throw-wait'; phaseAt = now; }
      } else if (phase === 'throw-wait') {
        if (!st.line.active || st.routeLog.throws > 0 || now - phaseAt > 2500) {
          await beat('thrown-rock', st, { throws: st.routeLog.throws, lineActive: st.line.active }); phase = 'swing-wait'; phaseAt = now;
        }
      } else if (phase === 'swing-wait') {
        if (st.onboarding.done.includes('swing') || /dock at helios|berth|helios station/i.test(`${st.objective} ${st.waypoint?.reason || ''}`) || now - phaseAt > 7000) {
          await beat('swing-complete', st); phase = 'berth'; phaseAt = now; dockAt = 0;
        }
      } else if (phase === 'berth') {
        if (st.docked || st.mode === 'station') {
          hand.up('KeyW'); hand.up('KeyX');
          await beat('docked', st, { dockPresses }); phase = 'station'; phaseAt = now;
        } else {
          // ADV-SMOOTH-1: the old berth leg held W at full speed and alternated A/D, which
          // orbited the station at 371 WU for the whole 150 s window and never entered dock
          // range. Approach the painted waypoint on heading, then stop inside the approach with
          // the dedicated brake (X) so the capture reaches dock, undock and the first haul.
          if (st.nav && Number.isFinite(st.nav.x) && Number.isFinite(st.nav.y)) {
            advAim.x = st.nav.x; advAim.y = st.nav.y;
          }
          const approach = await status();
          const speed = Number(approach?.speed) || 0;
          const dist = Number.isFinite(st.waypoint?.d) ? st.waypoint.d : null;
          if (dist != null && dist < 520) {
            hand.up('KeyW');
            if (speed > 26) hand.down('KeyX'); else hand.up('KeyX');
          } else {
            hand.up('KeyX'); hand.down('KeyW');
          }
          const gap = st.dockInRange ? 1200 : 2500;
          if (now - dockAt > gap) { await hand.tap('KeyE', 90); dockPresses += 1; dockAt = now; }
          if (now - phaseAt > 150_000) { hand.up('KeyW'); hand.up('KeyX'); ended = 'did not dock within 150 s'; break; }
        }
      } else if (phase === 'station') {
        if (initialMissionCount == null) initialMissionCount = st.missions.activeCount;
        if (jobState === 'closed') {
          if (st.jobs.mounted) { await shot('station-jobs-board'); jobState = 'pick'; actionAt = 0; }
          else {
            const opened = await clickPublic('[data-cc-handoff="contracts"], [data-cc-door="contracts"]');
            jobState = opened ? 'opening' : 'closed'; if (opened) await shot('station-open-jobs'); actionAt = now;
          }
        } else if (jobState === 'opening' && st.jobs.mounted) { await shot('station-jobs-board'); jobState = 'pick'; actionAt = 0; }
        else if (jobState === 'pick' && st.jobs.rows > 0) {
          await clickPublic('.sx-ct-row.is-pick[data-mid], .sx-ct-row[data-mid]');
          await beat('obvious-job-read', st, { firstRow: st.jobs.firstRow, firstRowId: st.jobs.firstRowId }); jobState = 'accept'; actionAt = now;
        } else if (jobState === 'accept' && st.jobs.acceptVisible) {
          await clickPublic('.sx-ct-commit[data-accept]:not(:disabled)');
          await shot('station-job-accept-clicked'); jobState = 'accepted-wait'; actionAt = now;
        } else if (jobState === 'accepted-wait') {
          if (st.missions.activeCount > (initialMissionCount ?? 0)) { await beat('obvious-job-accepted', st, { activeIds: st.missions.activeIds }); phase = 'undock'; phaseAt = now; actionAt = 0; }
          else if (now - actionAt > 5000) { jobState = st.jobs.acceptVisible ? 'accept' : 'opening'; actionAt = now; }
        }
        if (now - phaseAt > 60_000 && phase === 'station') { ended = 'no obvious job accepted within 60 s docked'; break; }
      } else if (phase === 'undock') {
        if (!st.docked && st.mode === 'flight') {
          await beat('undocked', st);
          phase = 'first-haul'; phaseAt = now; actionAt = 0;
        } else if (now - actionAt > 1600) {
          const confirmed = await clickPublic('.sx-pop--dep [data-pop-launch]');
          if (!confirmed) await hand.tap('KeyE');
          actionAt = now;
        }
        if (now - phaseAt > 30_000 && phase === 'undock') { ended = 'undock control did not return to flight within 30 s'; break; }
      } else if (phase === 'first-haul') {
        // ADV-FIRST-FIGHT-1: the ordinary first job continues past undock. The public flight
        // computer flies the gate lane until the trap springs; then the combat pilot takes manual
        // helm so its ordinary fire/rock-throwing verbs answer the raiders.
        const flight = await status();
        if (!gateArmTried && now - actionAt > 5000) {
          actionAt = now;
          const armed = await armCeresGate();
          gateArmTried = armed;
          mark('first-haul-gate-autopilot-armed', { armed });
        }
        if (st.travelLanes?.laneId === 'lane_helios_ceres' && st.travelLanes.inLane && !beatTimes['entered-first-haul-lane']) {
          await beat('entered-first-haul-lane', st, { segmentIndex: st.travelLanes.segmentIndex, segmentState: st.travelLanes.segmentState });
        }
        if ((flight?.speed || 0) > 150 && !beatTimes['cruise-speed-read']) {
          await beat('cruise-speed-read', st, { speed: +flight.speed.toFixed(1), laneBoosted: st.travelLanes?.boosted === true });
        }
        if (st.travelLanes?.disrupted && !beatTimes['first-haul-dead-segment']) {
          await beat('first-haul-dead-segment', st, { segmentIndex: st.travelLanes.segmentIndex });
        }
        if ((flight?.hostiles || 0) > 0 && !beatTimes['first-haul-ambush-contact']) {
          await beat('first-haul-ambush-contact', st, { hostiles: flight.hostiles, hull: flight.hull });
          combatSince = now;
          pilot.rest();
        }
        if (st.hints?.firstHaulMassAmbush && !beatTimes['first-haul-mass-hint-shown']) {
          await beat('first-haul-mass-hint-shown', st);
        }
        if (beatTimes['first-haul-ambush-contact'] && flight?.live) {
          pilot.fly(flight);
        }
        if (beatTimes['first-haul-ambush-contact'] && (flight?.hostiles || 0) === 0) {
          if (!clearSince) clearSince = now;
          if (now - clearSince > 2500) {
            await beat('first-haul-ambush-cleared', st, { hull: flight?.hull ?? null });
            pilot.rest();
            gateArmTried = false;
            phase = 'gate-approach'; phaseAt = now; actionAt = 0;
          }
        } else clearSince = 0;
        // ADV-SMOOTH-1: the ambush is proven and filmed on contact; a public-input pilot that
        // cannot kill every raider must still reach the ordinary jump, or the arrival frame can
        // never be judged. Fight for a bounded window, then run for the gate with the raiders
        // still live (the frame still shows the ambush; the jump still shows the arrival).
        if (beatTimes['first-haul-ambush-contact'] && combatSince && now - combatSince > 12_000) {
          await beat('first-haul-ambush-disengaged', st, { hostiles: flight?.hostiles ?? null, hull: flight?.hull ?? null });
          combatSince = 0;
          pilot.rest();
          gateArmTried = false;
          phase = 'gate-approach'; phaseAt = now; actionAt = 0;
        }
        if (!beatTimes['first-haul-ambush-contact'] && now - phaseAt > 150_000) {
          ended = 'first haul ambush was not met within 150 s after undock'; break;
        }
        if (beatTimes['first-haul-ambush-contact'] && now - phaseAt > 230_000) {
          ended = 'first haul ambush was not cleared within the route window'; break;
        }
      } else if (phase === 'gate-approach') {
        const flight = await status();
        if (!gateArmTried && now - actionAt > 5000) {
          const armed = await armCeresGate();
          gateArmTried = armed;
          mark('first-haul-gate-autopilot-rearmed', { armed });
          actionAt = now;
        }
        if (st.hints?.firstHaulMassAmbush && !beatTimes['first-haul-mass-hint-shown']) {
          await beat('first-haul-mass-hint-shown', st);
        }
        if ((flight?.speed || 0) > 150 && !beatTimes['cruise-speed-read']) {
          await beat('cruise-speed-read', st, { speed: +flight.speed.toFixed(1), laneBoosted: st.travelLanes?.boosted === true });
        }
        const gate = await TRAVEL_PUBLIC_HELPERS.readNearestGate(page, 'sector_ceres_belt').catch(() => null);
        // ADV-SMOOTH-1: a bounded-fight disengage is also an ambush outcome. Without it the
        // route could sit 73.8 m from the Ceres waypoint and never open the jump because the
        // old condition demanded `ambush-cleared`, which a public-input pilot may never reach.
        const ambushDone = beatTimes['first-haul-ambush-cleared'] || beatTimes['first-haul-ambush-disengaged'];
        if (ambushDone && (gate?.inRange || (gate?.dist ?? Infinity) <= 130
            || (st.waypoint?.d ?? Infinity) <= 150)) {
          await beat('first-haul-gate-reached', st, { gateDistance: +(gate?.dist ?? st.waypoint?.d ?? 0).toFixed(1) });
          pilot.rest();
          phase = 'jump'; phaseAt = now; actionAt = 0;
        }
        if (now - actionAt > 25_000 && st.autopilot && st.autopilot.active !== true) {
          gateArmTried = false;
        }
        if (now - phaseAt > 150_000) { ended = 'did not reach the Ceres gate after the first haul fight'; break; }
      } else if (phase === 'jump') {
        if (!jumpArmed) {
          pilot.rest();
          await page.keyboard.press('KeyM').catch(() => {});
          if (await TRAVEL_PUBLIC_HELPERS.waitVisibleSafe(page, '[data-screen="galaxyMap"]', 8000)) {
            await TRAVEL_PUBLIC_HELPERS.searchAndSelect(page, 'Ceres Belt', /sector|ceres/i).catch(() => {});
            const jumpBtn = page.getByRole('button', { name: /Set Course & Jump|^Jump$/i }).first();
            if (await jumpBtn.isVisible().catch(() => false)) {
              await TRAVEL_PUBLIC_HELPERS.clickPersistentButton(page, jumpBtn).catch(() => {});
              jumpArmed = true;
              mark('first-jump-armed', { target: 'sector_ceres_belt' });
            }
          }
          actionAt = now;
        }
        if (st.sectorId === 'sector_ceres_belt' && !arrivalAt) {
          arrivalAt = now;
          mark('first-jump-arrived', { sectorId: st.sectorId });
        }
        if (arrivalAt && now - arrivalAt > 2200 && !beatTimes['first-jump-arrival-vista']) {
          await beat('first-jump-arrival-vista', st, { sectorId: st.sectorId });
          ended = 'adventure first haul, fight, cruise, and jump route complete';
          break;
        }
        if (now - phaseAt > 90_000) { ended = 'the first jump did not arrive at Ceres within 90 s'; break; }
      }
      await sleep(140);
    }
    try { await hand.up('KeyF'); await hand.up('KeyW'); } catch (_) {}
    report.adventureOpening = { ended, beatTimes, phase, linePresses, dockPresses, lastStatus,
      note: 'wallS is seconds after the first live flight frame; objective is the painted waypoint/tracker text at that beat' };
    report.ended = ended;
  } else if (CAPTURE === 'arena') {
    await page.waitForFunction(() => { const ui = window.SF.registry && window.SF.registry.get && window.SF.registry.get('ui'); const m = ui && (ui.screenManager || ui.manager); return !!(m && typeof m.hasScreen === 'function' && m.hasScreen('crucibleDraft')); }, null, { timeout: 120_000 }).catch(() => {});
    report.arenas = [];
    for (const [i, arena] of ARENAS.entries()) {
      const before = await status();
      const launchAt = mark('arena-launch', { arena, programsBefore: before?.programs ?? null });
      const res = await page.evaluate(async (name) => {
        const { swarmStartAtRound, swarmArcadeSeedFor } = await import('/src/data/swarmLadder.js');
        const L = await import('/src/ui/crucibleLaunch.js');
        const { SWARM_RULESET } = await import('/src/data/swarmMode.js');
        const start = swarmStartAtRound('1');
        const arenaId = L.crucibleArenaIdForName(name);
        if (!arenaId) return { ok: false, why: `no arena named ${name}` };
        const setup = L.crucibleSetupFor({ starterId: L.CRUCIBLE_DEFAULT_STARTER_ID, seed: swarmArcadeSeedFor(arenaId) || L.freshSeed(), arenaId, ruleset: SWARM_RULESET, startWave: start.startWave });
        if (!setup.ok) return { ok: false, issues: (setup.issues || []).map((x) => x.message) };
        const access = window.SF.state.settings && window.SF.state.settings.accessibility; if (access) access.firstLightOffered = true;
        L.requestCrucibleRun(window.SF.bus, setup, SWARM_RULESET);
        return { ok: true, arenaId };
      }, arena).catch((e) => ({ ok: false, error: String(e).slice(0, 200) }));
      if (!res.ok) { report.notes.push(`arena ${arena} did not launch: ${JSON.stringify(res)}`); continue; }
      await sleep(1500);
      const tc = await timeToControl(`arena-${i}-${arena}`, launchAt, { timeoutMs: 300_000, onPoll: async () => { await clickButton('^(Launch round \\d+|Launch|Keep current loadout|Continue|Start run)'); } });
      const atControl = await status();
      await shot(`arena-${arena}-entry`);
      const until = Date.now() + 25_000;
      while (Date.now() < until) { const st = await status(); if (st?.card) { hand.tap('Digit1'); await sleep(300); continue; } if (st?.live) pilot.fly(st); await sleep(150); }
      pilot.rest();
      const after = await status();
      const scene = await page.evaluate(() => { let lights = 0; const stages = []; const names = []; window.SF.state.render.scene.traverse((o) => { if (o.isPointLight && o.visible !== false) { lights++; if (names.length < 12) names.push(String(o.name || o.parent?.name || 'PointLight')); } if (/^arena-stage-/.test(o.name || '')) stages.push(o.name); }); return { pointLights: lights, lightNames: names, arenaStages: stages, arena: window.SF.state.run?.arenaId ?? null }; }).catch(() => null);
      await shot(`arena-${arena}-25s`);
      report.arenas.push({ arena, arenaId: res.arenaId, launchAtPage: toPage(launchAt), toControl: tc, programsBefore: before?.programs ?? null, programsAtControl: atControl?.programs ?? null, programsAfter25s: after?.programs ?? null, scene });
      mark('arena-done', { arena, programsBefore: before?.programs, atControl: atControl?.programs, after: after?.programs, scene });
      await drain();
    }
  }
  clearInterval(drainTimer); clearInterval(schedTimer); clearInterval(memTimer);
  report.statusLagMs = { n: statusLag.length, p50: pct(statusLag, 0.5), p95: pct(statusLag, 0.95), max: statusLag.length ? Math.max(...statusLag) : null };
  report.shotFailures = shotFailures;
  hand.releaseAll(); hand.stop();
  await drain();
  report.final = await page.evaluate(() => window.__bl.final()).catch((e) => ({ error: String(e).slice(0, 200) }));
  report.configAtEnd = await readConfig();
  const cpu1 = cpuTimes();
  const procs = await gamePids();
  appCpuSamples.push({ at: Date.now(), cpu: procs.reduce((s, m) => s + (Number(m.cpu) || 0), 0) });
  const total = cpu1.total - cpu0.total; const idle = cpu1.idle - cpu0.idle;
  const gameAvg = appCpuSamples.length ? appCpuSamples.reduce((s, x) => s + x.cpu, 0) / appCpuSamples.length : 0;
  report.machine = { cores: os.cpus().length, cpu: os.cpus()[0]?.model, busyFraction: total > 0 ? +(1 - idle / total).toFixed(3) : null,
    gameShareOfMachine: +(gameAvg / 100).toFixed(3), otherLoadFraction: total > 0 ? +Math.max(0, (1 - idle / total) - gameAvg / 100).toFixed(3) : null, gameCpuSamples: appCpuSamples.length };
  { const peak = memSamples.reduce((a, x) => (x.total > (a?.total ?? -1) ? x : a), null); const peakBy = {};
    for (const x of memSamples) for (const [k, v] of Object.entries(x.by)) peakBy[k] = Math.max(peakBy[k] || 0, v);
    const last = memSamples[memSamples.length - 1] || null;
    report.memory = { samples: memSamples.length, peakTotalMb: peak?.total ?? null, peakByTypeMb: peakBy, lastTotalMb: last?.total ?? null, lastByTypeMb: last?.by ?? null,
      series: memSamples.map((x) => [Math.round((x.at - memSamples[0].at) / 1000), x.total]),
      seriesAt: memSamples.map((x) => [x.at, x.total, x.by]) }; }
  report.ok = true;
} catch (e) {
  report.ok = false;
  report.failed = String(e && e.stack || e).slice(0, 900);
  log(`FAILED ${report.failed}`);
  try { if (page) await page.screenshot({ path: path.join(OUT, 'frames', 'failure.png') }); } catch (_) { /* evidence only */ }
  try { if (page) { await drain(); report.final = await page.evaluate(() => window.__bl && window.__bl.final()).catch(() => null); } } catch (_) { /* evidence only */ }
  process.exitCode = 1;
} finally {
  try { hand && hand.stop(); } catch (_) { /* already stopped */ }
  try { if (ownedRuntime) report.cleanup = await closeOwnedElectronRuntime(ownedRuntime); else if (app) await app.close(); } catch (e) { report.cleanup = { pass: false, error: String(e).slice(0, 200) }; try { await app.close(); } catch (_) { /* gone */ } }
  try { iso.cleanup({ runtimeClosed: true }); } catch (_) { /* evidence profile left for the OS */ }
}
report.endedAt = new Date().toISOString();
report.pageClockOffset = pageClockOffset;
try { analyze(report); } catch (e) { report.analysisError = String(e && e.stack || e).slice(0, 600); }
writeFileSync(path.join(OUT, 'report.json'), JSON.stringify(report, null, 1));
writeFileSync(path.join(OUT, 'summary.txt'), summaryText(report));
console.log(summaryText(report));

// ------------------------------------------------------------------ analysis (raw.ndjson -> report.analysis)
function analyze(rep) {
  const raw = { rows: [], mirror: [], clock: [], loaf: [], tasks: [], samples: [], events: [], programs: [], obs: [], kills: [], zeroHolds: [], renderSplit: [] };
  let clockLast = null;
  for (const line of readFileSync(RAW, 'utf8').split('\n')) {
    if (!line.trim()) continue;
    const d = JSON.parse(line);
    for (const k of Object.keys(raw)) if (Array.isArray(d[k])) for (const x of d[k]) raw[k].push(x);
    if (d.clockLast) clockLast = d.clockLast;
  }
  if (UNTIL_S != null) { const lim = UNTIL_S * 1000; rep.analysisUntilS = UNTIL_S; const keep = []; for (let i = 0; i < raw.rows.length; i += 7) { if (raw.rows[i] > lim) break; for (let j = 0; j < 7; j++) keep.push(raw.rows[i + j]); } raw.rows = keep; raw.loaf = raw.loaf.filter((x) => x.at <= lim); raw.tasks = raw.tasks.filter((x) => x[0] <= lim); raw.samples = raw.samples.filter((x) => x.t <= lim); raw.events = raw.events.filter((x) => x.t <= lim); raw.programs = raw.programs.filter((x) => x.t <= lim); raw.kills = raw.kills.filter((x) => x.t <= lim); const rs = []; for (let i = 0; i + 4 < raw.renderSplit.length; i += 5) { if (raw.renderSplit[i] > lim) break; for (let j = 0; j < 5; j++) rs.push(raw.renderSplit[i + j]); } raw.renderSplit = rs; }
  // LOAD-1: keep the title-window callbacks before the reference-window clip below throws them away.
  const titleRows = raw.rows.slice();
  const referenceWindow = rep.referenceWindow && Number.isFinite(rep.referenceWindow.startSim) && Number.isFinite(rep.referenceWindow.endSim) ? rep.referenceWindow : null;
  let referenceSimAtWall = null;
  if (referenceWindow && raw.rows.length >= 7) {
    const points = [];
    for (let i = 0; i + 3 < raw.rows.length; i += 7) points.push({ t: raw.rows[i], sim: raw.rows[i + 3] });
    const simAtWall = (t) => {
      if (!points.length || !Number.isFinite(t)) return null;
      if (t <= points[0].t) return points[0].sim;
      if (t >= points.at(-1).t) return points.at(-1).sim;
      let lo = 0; let hi = points.length - 1;
      while (lo + 1 < hi) { const mid = (lo + hi) >> 1; if (points[mid].t <= t) lo = mid; else hi = mid; }
      const a = points[lo]; const b = points[hi];
      return a.sim + ((b.sim - a.sim) * ((t - a.t) / Math.max(1e-6, b.t - a.t)));
    };
    referenceSimAtWall = simAtWall;
    const inWindowAt = (t) => { const sim = simAtWall(t); return sim != null && sim >= referenceWindow.startSim && sim <= referenceWindow.endSim; };
    const keptRows = [];
    for (let i = 0; i + 6 < raw.rows.length; i += 7) {
      const sim = raw.rows[i + 3];
      if (sim >= referenceWindow.startSim - 0.25 && sim <= referenceWindow.endSim + 0.25) for (let j = 0; j < 7; j++) keptRows.push(raw.rows[i + j]);
    }
    raw.rows = keptRows;
    raw.loaf = raw.loaf.filter((x) => inWindowAt(x.at));
    raw.tasks = raw.tasks.filter((x) => inWindowAt(x[0]));
    raw.samples = raw.samples.filter((x) => Number.isFinite(x.sim) ? x.sim >= referenceWindow.startSim && x.sim <= referenceWindow.endSim : inWindowAt(x.t));
    raw.events = raw.events.filter((x) => inWindowAt(x.t));
    raw.programs = raw.programs.filter((x) => inWindowAt(x.t));
    raw.kills = raw.kills.filter((x) => inWindowAt(x.t));
    raw.zeroHolds = raw.zeroHolds.filter((x) => inWindowAt(x.openedAt));
    const renderSplit = [];
    for (let i = 0; i + 4 < raw.renderSplit.length; i += 5) if (inWindowAt(raw.renderSplit[i])) for (let j = 0; j < 5; j++) renderSplit.push(raw.renderSplit[i + j]);
    raw.renderSplit = renderSplit;
    const mirror = [];
    for (let i = 0; i + 1 < raw.mirror.length; i += 2) if (inWindowAt(raw.mirror[i])) mirror.push(raw.mirror[i], raw.mirror[i + 1]);
    raw.mirror = mirror;
    const clock = [];
    for (let i = 0; i + 5 < raw.clock.length; i += 6) if (inWindowAt(raw.clock[i])) for (let j = 0; j < 6; j++) clock.push(raw.clock[i + j]);
    raw.clock = clock;
  }
  const obs = [...raw.obs, ...(rep.obs || [])].filter((o) => o.to > o.from).sort((a, b) => a.from - b.from);
  const inObs = (a, b) => obs.some((o) => o.from < b + 30 && o.to > a - 30);
  const n = raw.rows.length / 7;
  const R = (i, f) => raw.rows[i * 7 + f];
  // wave timeline from the 2 Hz sample rows
  const waveRows = raw.samples.filter((s) => s.wave !== undefined);
  const waveAt = (t) => { let w = null; for (const s of waveRows) { if (s.t > t) break; w = s.wave; } return w; };
  // submission intervals: consecutive callbacks at which the world submission counter moved, both live
  const sub = []; let prev = -1;
  for (let i = 0; i < n; i++) {
    if (i > 0 && R(i, 1) === R(i - 1, 1)) continue;
    if (prev >= 0) {
      const liveBoth = (R(i, 2) & 1) && (R(prev, 2) & 1) && (R(i, 2) & 2);
      if (liveBoth) sub.push({ t: R(i, 0), ms: R(i, 0) - R(prev, 0), obs: inObs(R(prev, 0), R(i, 0)), cb: R(i, 4), rnd: R(i, 5), ui: R(i, 6) });
    }
    prev = i;
  }
  const stats = (list) => {
    const ms = list.map((x) => x.ms); const secs = ms.reduce((s, v) => s + v, 0) / 1000;
    return { frames: ms.length, seconds: +secs.toFixed(1), fps: secs > 0 ? +(ms.length / secs).toFixed(1) : null, p50: pct(ms, 0.5), p95: pct(ms, 0.95), p99: pct(ms, 0.99), max: ms.length ? +Math.max(...ms).toFixed(1) : null,
      over50: ms.filter((v) => v > 50).length, over100: ms.filter((v) => v > 100).length, over250: ms.filter((v) => v > 250).length,
      cbP50: pct(list.map((x) => x.cb), 0.5), cbP95: pct(list.map((x) => x.cb), 0.95), renderP50: pct(list.map((x) => x.rnd), 0.5), uiP50: pct(list.map((x) => x.ui), 0.5) };
  };
  const clean = sub.filter((x) => !x.obs);
  const A = rep.analysis = { rafCallbacks: n, observerWindows: { count: obs.length, seconds: +(obs.reduce((s, o) => s + (o.to - o.from), 0) / 1000).toFixed(1), byKind: {} } };
  if (referenceWindow) A.window = { startS: referenceWindow.startS, endS: referenceWindow.endS, startSim: referenceWindow.startSim, endSim: referenceWindow.endSim, tapeFirstAuthorityTick: referenceWindow.tapeFirstAuthorityTick };
  for (const o of obs) { const b = A.observerWindows.byKind[o.kind] || (A.observerWindows.byKind[o.kind] = { n: 0, ms: 0 }); b.n++; b.ms = Math.round(b.ms + o.to - o.from); }
  A.frames = { allLive: stats(sub), cleanLive: stats(clean) };
  // LOAD-1: the title dwell is the load's idle window — the warm must spend it without hitching
  // the title. The recorder's callbacks are performance.now()-based, the same clock as the boot
  // timeline's marks, so the warm window is exact. Reported from the final timeline because the
  // warm usually finishes after the probe's title snapshot.
  { const timeline = (rep.final && rep.final.bootTimelineFinal) || rep.bootTimeline || [];
    const start = timeline.find((m) => m && m.name === 'title-pipeline-warm-start');
    const done = timeline.find((m) => m && m.name === 'title-pipeline-warm-done');
    if (start && Number.isFinite(start.ms)) {
      const a = start.ms; const b = Number.isFinite(done?.ms) ? done.ms : a + 15000;
      const inWin = [];
      for (let i = 0; i + 6 < titleRows.length; i += 7) {
        const t = titleRows[i];
        if (t >= a && t <= b) inWin.push({ t, cb: titleRows[i + 4], rnd: titleRows[i + 5] });
      }
      const iv = [];
      for (let i = 1; i < inWin.length; i++) iv.push(+(inWin[i].t - inWin[i - 1].t).toFixed(1));
      A.titleWarm = {
        fromS: +(a / 1000).toFixed(2), toS: Number.isFinite(done?.ms) ? +(done.ms / 1000).toFixed(2) : null,
        done: !!done, detail: done?.detail ?? null,
        frames: iv.length, p50: pct(iv, 0.5), p95: pct(iv, 0.95),
        max: iv.length ? +Math.max(...iv).toFixed(1) : null,
        cbP50: pct(inWin.map((x) => x.cb), 0.5), cbP95: pct(inWin.map((x) => x.cb), 0.95),
        renderP50: pct(inWin.map((x) => x.rnd), 0.5),
      };
    } else A.titleWarm = null;
    // LOAD-2: the stock warm's own window (the last offer in the boot — a menu re-entry
    // offers a fresh warm, and the launch met that one). Same frame rows as above.
    { const starts = timeline.filter((m) => m && m.name === 'title-swarm-warm-start');
      const start = starts.length ? starts[0] : null;
      const dones = timeline.filter((m) => m && m.name === 'title-swarm-warm-done'
        && (!start || m.ms >= start.ms));
      const done = dones.length ? dones[0] : null;
      if (start && Number.isFinite(start.ms)) {
        const a = start.ms;
        const b = Number.isFinite(done?.ms) ? done.ms : a + 30000;
        const inWin = [];
        for (let i = 0; i + 6 < titleRows.length; i += 7) {
          const t = titleRows[i];
          if (t >= a && t <= b) inWin.push({ t, cb: titleRows[i + 4], rnd: titleRows[i + 5] });
        }
        const iv = [];
        for (let i = 1; i < inWin.length; i++) iv.push(+(inWin[i].t - inWin[i - 1].t).toFixed(1));
        A.titleStockWarm = {
          fromS: +(a / 1000).toFixed(2), toS: Number.isFinite(done?.ms) ? +(done.ms / 1000).toFixed(2) : null,
          done: !!done, detail: done?.detail ?? null, startDetail: start.detail ?? null,
          offers: starts.length,
          frames: iv.length, p50: pct(iv, 0.5), p95: pct(iv, 0.95),
          max: iv.length ? +Math.max(...iv).toFixed(1) : null,
          cbP50: pct(inWin.map((x) => x.cb), 0.5), cbP95: pct(inWin.map((x) => x.cb), 0.95),
          renderP50: pct(inWin.map((x) => x.rnd), 0.5),
        };
      } else A.titleStockWarm = null;
    }
    // LOAD-2: the Foundry hall compiled against the flight light rig. Same frame rows.
    { const starts = timeline.filter((m) => m && m.name === 'title-foundry-warm-start');
      const start = starts.length ? starts[0] : null;
      const dones = timeline.filter((m) => m && m.name === 'title-foundry-warm-done'
        && (!start || m.ms >= start.ms));
      const done = dones.length ? dones[0] : null;
      if (start && Number.isFinite(start.ms)) {
        const a = start.ms;
        const b = Number.isFinite(done?.ms) ? done.ms : a + 30000;
        const inWin = [];
        for (let i = 0; i + 6 < titleRows.length; i += 7) {
          const t = titleRows[i];
          if (t >= a && t <= b) inWin.push({ t, cb: titleRows[i + 4], rnd: titleRows[i + 5] });
        }
        const iv = [];
        for (let i = 1; i < inWin.length; i++) iv.push(+(inWin[i].t - inWin[i - 1].t).toFixed(1));
        A.titleFoundryWarm = {
          fromS: +(a / 1000).toFixed(2), toS: Number.isFinite(done?.ms) ? +(done.ms / 1000).toFixed(2) : null,
          done: !!done, detail: done?.detail ?? null, offers: starts.length,
          frames: iv.length, p50: pct(iv, 0.5), p95: pct(iv, 0.95),
          max: iv.length ? +Math.max(...iv).toFixed(1) : null,
          cbP50: pct(inWin.map((x) => x.cb), 0.5), cbP95: pct(inWin.map((x) => x.cb), 0.95),
          renderP50: pct(inWin.map((x) => x.rnd), 0.5),
        };
      } else A.titleFoundryWarm = null;
    }
    // The boot's own largest stage-to-stage costs, so launch -> title has named parts.
    const deltas = timeline
      .filter((m) => m && Number.isFinite(m.deltaMs) && m.deltaMs > 0 && m.name !== 'electron-process-start')
      .map((m) => ({ name: m.name, ms: m.deltaMs, atS: +(m.ms / 1000).toFixed(2) }))
      .sort((x, y) => y.ms - x.ms).slice(0, 8);
    A.boot = { top: deltas };
  }
  // worst 10 s window by frame time (clean intervals only)
  { let worst = null; let j = 0;
    for (let i = 0; i < clean.length; i += 20) {
      while (j < clean.length && clean[j].t - clean[i].t < 10_000) j++;
      if (j >= clean.length) break;
      const win = clean.slice(i, j); const span = (clean[j - 1].t - clean[i].t) / 1000;
      const sum = win.reduce((s, x) => s + x.ms, 0) / 1000;
      if (sum < 8) continue; // a window that is mostly menus is not a flight window
      const p95 = pct(win.map((x) => x.ms), 0.95);
      if (!worst || p95 > worst.p95) worst = { atS: +(clean[i].t / 1000).toFixed(1), wave: waveAt(clean[i].t), fps: +(win.length / span).toFixed(1), p50: pct(win.map((x) => x.ms), 0.5), p95, p99: pct(win.map((x) => x.ms), 0.99), max: +Math.max(...win.map((x) => x.ms)).toFixed(1) };
    }
    A.frames.worst10s = worst; }
  // per round
  { const by = new Map();
    for (const x of clean) { const w = waveAt(x.t); const key = w == null ? 'none' : w; (by.get(key) || by.set(key, []).get(key)).push(x); }
    A.frames.byWave = [...by.entries()].map(([w, list]) => ({ wave: w, ...stats(list) })); }
  // world pace from the presented clock on live callbacks
  { const acc = [{ w: 0, sim: 0, t: 0 }]; let w = 0; let sim = 0; let holds = [];
    for (let i = 1; i < n; i++) {
      if (!(R(i, 2) & 1) || !(R(i - 1, 2) & 1) || !(R(i, 2) & 2)) continue;
      const dt = (R(i, 0) - R(i - 1, 0)) / 1000; const ds = R(i, 3) - R(i - 1, 3);
      if (!(dt > 0) || ds < 0 || ds > 8) continue;
      w += dt; sim += ds; acc.push({ w, sim, t: R(i, 0) });
    }
    // longest stretch of live callbacks over which the presented clock did not move
    { let start = -1;
      for (let i = 1; i < n; i++) {
        const liveBoth = (R(i, 2) & 1) && (R(i - 1, 2) & 1) && (R(i, 2) & 2);
        if (liveBoth && R(i, 3) === R(i - 1, 3)) { if (start < 0) start = i - 1; }
        else { if (start >= 0) { const ms = R(i - 1, 0) - R(start, 0); if (ms >= 250) holds.push({ atS: +(R(start, 0) / 1000).toFixed(1), ms: Math.round(ms), wave: waveAt(R(start, 0)), duringObserver: inObs(R(start, 0), R(i - 1, 0)) }); } start = -1; }
      } }
    let worst = null;
    for (let i = 0, j = 0; i < acc.length; i += 10) {
      while (j < acc.length && acc[j].w - acc[i].w < 10) j++;
      if (j >= acc.length) break;
      const v = (acc[j].sim - acc[i].sim) / (acc[j].w - acc[i].w);
      if (!worst || v < worst.pace) worst = { pace: +v.toFixed(3), atS: +(acc[i].t / 1000).toFixed(1), wave: waveAt(acc[i].t) };
    }
    A.world = { pace: w > 0 ? +(sim / w).toFixed(3) : null, liveSeconds: +w.toFixed(1), worst10s: worst, presentedClockHoldsOver250ms: holds.sort((a, b) => b.ms - a.ms).slice(0, 20), holdsCount: holds.length, holdsOver1000ms: holds.filter((h) => h.ms >= 1000).length }; }
  // mirror age: per live frame, presented clock minus the main mirror's simTime (ms). Episodes are
  // runs of consecutive frames over 250 ms: a mirror-paced layer is frozen for that long.
  if (raw.mirror.length) {
    const ages = []; const episodes = []; let open = null;
    for (let i = 0; i + 1 < raw.mirror.length; i += 2) {
      const t = raw.mirror[i]; const age = raw.mirror[i + 1]; ages.push(age);
      if (age > 250) { if (!open) open = { atS: +(t / 1000).toFixed(1), maxMs: age, frames: 0 }; open.frames++; open.maxMs = Math.max(open.maxMs, age); }
      else if (open) { episodes.push(open); open = null; }
    }
    if (open) episodes.push(open);
    const sorted = ages.slice().sort((x, y) => x - y);
    const q = (f) => sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(f * sorted.length))] : null;
    A.mirror = { frames: ages.length, p50: q(0.5), p95: q(0.95), p99: q(0.99), max: sorted.length ? sorted[sorted.length - 1] : null,
      over100: ages.filter((x) => x > 100).length, over250: ages.filter((x) => x > 250).length,
      episodes250: episodes.length, worstEpisodes: episodes.sort((x, y) => y.maxMs - x.maxMs).slice(0, 8) };
  }
  // world clock spread: per rendered frame, max − min of the seconds each world layer integrated.
  if (raw.clock.length) {
    const W = 6; const spreads = []; let lastFrame = -1; let shedFirst = null; let shedLast = null;
    for (let i = 0; i + W - 1 < raw.clock.length; i += W) {
      const frame = raw.clock[i + 3]; if (frame === lastFrame) continue; lastFrame = frame; // one sample per rendered frame
      spreads.push(raw.clock[i + 1]);
      const shed = raw.clock[i + 5]; if (shed >= 0) { if (shedFirst == null) shedFirst = shed; shedLast = shed; }
    }
    const sorted = spreads.slice().sort((x, y) => x - y);
    const q = (f) => sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(f * sorted.length))] : null;
    A.clock = { frames: spreads.length, spreadMs: { p50: q(0.5), p95: q(0.95), p99: q(0.99), max: sorted.length ? sorted[sorted.length - 1] : null },
      framesOver0: spreads.filter((x) => x > 0.01).length, runningMaxMs: clockLast ? +(+clockLast.maxMs).toFixed(3) : null,
      worstLayer: clockLast ? clockLast.worstLayer || null : null, layers: clockLast ? clockLast.layers : null,
      jumps: clockLast ? clockLast.jumps : null, leadDriftMaxMs: clockLast ? +(+clockLast.leadDriftMaxMs || 0).toFixed(2) : null,
      fenceGapResets: clockLast ? clockLast.gapResets : null,
      workerShedSteps: shedFirst != null ? shedLast - shedFirst : null };
  }
  // worker step windows
  { const windows = new Map();
    for (const s of raw.samples) if (s.live && s.pw != null && s.stepP50 != null) windows.set(s.pw, s);
    const ws = [...windows.values()];
    A.worker = { windows: ws.length, stepP50: pct(ws.map((s) => s.stepP50), 0.5), stepP95MedianWindow: pct(ws.map((s) => s.stepP95), 0.5), stepP95WorstWindow: ws.length ? +Math.max(...ws.map((s) => s.stepP95 || 0)).toFixed(1) : null,
      completeStepP50: pct(ws.map((s) => s.cP50), 0.5), completeStepP95MedianWindow: pct(ws.map((s) => s.cP95), 0.5), completeStepP99WorstWindow: ws.some((s) => Number.isFinite(s.cP99)) ? +Math.max(...ws.filter((s) => Number.isFinite(s.cP99)).map((s) => s.cP99)).toFixed(1) : null,
      completeStepMax: ws.some((s) => Number.isFinite(s.cMax)) ? +Math.max(...ws.filter((s) => Number.isFinite(s.cMax)).map((s) => s.cMax)).toFixed(1) : null,
      replyGapP99Ms: pct(raw.samples.filter((s) => s.live && Number.isFinite(s.gap)).map((s) => s.gap), 0.99),
      replyGapWorst: raw.samples.filter((s) => s.live && Number.isFinite(s.gap)).sort((a, b) => b.gap - a.gap).slice(0, 1).map((s) => ({ ms: Math.round(s.gap), atS: +(s.t / 1000).toFixed(1), wave: waveAt(s.t) }))[0] || null };
    const by = new Map();
    for (const s of ws) { const wv = waveAt(s.t); (by.get(wv) || by.set(wv, []).get(wv)).push(s); }
    A.worker.byWave = [...by.entries()].map(([wv, list]) => ({ wave: wv, windows: list.length, stepP50: pct(list.map((s) => s.stepP50), 0.5), stepP95Worst: +Math.max(...list.map((s) => s.stepP95 || 0)).toFixed(1), completeMax: list.some((s) => Number.isFinite(s.cMax)) ? +Math.max(...list.filter((s) => Number.isFinite(s.cMax)).map((s) => s.cMax)).toFixed(1) : null })); }
  // MEASURE-SPLIT-1 fix 3: render split p50/p95 (prepare/draw/post) + sum residual
  { const entries = [];
    for (let i = 0; i + 4 < raw.renderSplit.length; i += 5) {
      const t = raw.renderSplit[i]; const prep = raw.renderSplit[i + 1]; const draw = raw.renderSplit[i + 2]; const post = raw.renderSplit[i + 3]; const rnd = raw.renderSplit[i + 4];
      if (!inObs(t, t + 30)) entries.push({ prep, draw, post, rnd, residual: Math.abs(prep + draw + post - rnd) });
    }
    const stat = (key) => ({ p50: pct(entries.map((x) => x[key]), 0.5), p95: pct(entries.map((x) => x[key]), 0.95) });
    A.renderSplit = { frames: entries.length, prepare: stat('prep'), draw: stat('draw'), post: stat('post'),
      render: stat('rnd'), sumResidual: { p50: pct(entries.map((x) => x.residual), 0.5), p95: pct(entries.map((x) => x.residual), 0.95) } }; }
  // MEASURE-SPLIT-1 fix 9: top slow-apply types + per-event listeners + apply split
  { const lane = (rep.final && rep.final.lane) || {};
    const applies = Array.isArray(lane.slowApplies) ? lane.slowApplies : [];
    const byType = new Map();
    for (const e of applies) {
      const et = (e && e.eventTypes) || {};
      for (const [type, n] of Object.entries(et)) {
        const o = byType.get(type) || { type, count: 0, worstMs: 0 };
        o.count += Number(n) || 0;
        o.worstMs = Math.max(o.worstMs, +(Number(e.applyMs) || 0).toFixed(1));
        byType.set(type, o);
      }
    }
    const topTypes = [...byType.values()].sort((a, b) => (b.count - a.count) || (b.worstMs - a.worstMs)).slice(0, 5);
    const slowEvents = Array.isArray(lane.slowEvents) ? lane.slowEvents : [];
    const byListener = new Map();
    for (const e of slowEvents) {
      const o = byListener.get(e.t) || { type: e.t, count: 0, worstMs: 0 };
      o.count++; o.worstMs = Math.max(o.worstMs, +(Number(e.ms) || 0).toFixed(1));
      byListener.set(e.t, o);
    }
    const fold = raw.samples.filter((s) => Number.isFinite(s.applyFoldMs)).map((s) => s.applyFoldMs);
    const rec = raw.samples.filter((s) => Number.isFinite(s.applyReconcileMs)).map((s) => s.applyReconcileMs);
    const evts = raw.samples.filter((s) => Number.isFinite(s.applyEventsMs)).map((s) => s.applyEventsMs);
    // HITCH-HUNT-2: topTypes ranks by COUNT (the 80x ship:* run-start notices, which main already
    // coalesces to one replay per ship), so it never names what made a slow apply slow. The owner
    // is the slowest single listener emit inside that apply's own time span.
    const owners = applies.map((a) => {
      const end = Number(a.atMs); const applyMs = Number(a.applyMs) || 0;
      const inside = slowEvents.filter((e) => Number(e.atMs) >= end - applyMs - 1 && Number(e.atMs) <= end + 1)
        .sort((x, y) => (Number(y.ms) || 0) - (Number(x.ms) || 0));
      return inside.length ? { applyMs: +applyMs.toFixed(1), mode: a.mode || null, listener: inside[0].t, listenerMs: +(Number(inside[0].ms) || 0).toFixed(1) } : null;
    }).filter(Boolean).sort((x, y) => y.applyMs - x.applyMs).slice(0, 3);
    A.slowApply = { slowApplies: applies.length, over100: lane.applyOver100 ?? null, maxMs: lane.applyMaxMs ?? null,
      owners, topTypes, slowEvents: slowEvents.length,
      topListeners: [...byListener.values()].sort((a, b) => (b.worstMs - a.worstMs) || (b.count - a.count)).slice(0, 3),
      applySplit: { fold: { p50: pct(fold, 0.5), p95: pct(fold, 0.95), n: fold.length },
        reconcile: { p50: pct(rec, 0.5), p95: pct(rec, 0.95), n: rec.length },
        events: { p50: pct(evts, 0.5), p95: pct(evts, 0.95), n: evts.length } } }; }
  // long animation frames by owner (live, outside observer windows)
  { const liveLoaf = raw.loaf.filter((f) => f.live && f.ms >= 50);
    const mine = liveLoaf.filter((f) => !inObs(f.at, f.at + f.ms));
    const by = new Map();
    for (const f of mine) {
      const s = f.scripts && f.scripts[0];
      const key = s ? `${s.url || '(inline)'} ${s.fn || s.invoker || s.type || ''}`.trim().slice(0, 110) : (f.layoutMs > f.ms * 0.5 ? '(style and layout, no script)' : '(no script: browser, GPU or compositor work)');
      const o = by.get(key) || { owner: key, n: 0, totalMs: 0, worstMs: 0, over100: 0, waves: {} };
      o.n++; o.totalMs = Math.round(o.totalMs + f.ms); o.worstMs = Math.max(o.worstMs, f.ms); if (f.ms > 100) o.over100++; o.waves[f.wave ?? 'none'] = (o.waves[f.wave ?? 'none'] || 0) + 1;
      by.set(key, o);
    }
    const liveTasks = raw.tasks.filter((t) => t[2] === 1 && !inObs(t[0], t[0] + t[1]));
    A.longTasks = { loafOver50Live: mine.length, loafOver100Live: mine.filter((f) => f.ms > 100).length, loafDuringObserverWindows: liveLoaf.length - mine.length,
      longtaskEntriesLive: liveTasks.length, longestTaskMs: liveTasks.length ? Math.max(...liveTasks.map((t) => t[1])) : 0,
      byOwner: [...by.values()].sort((a, b) => b.totalMs - a.totalMs).slice(0, 25), worst: mine.slice().sort((a, b) => b.ms - a.ms).slice(0, 15).map((f) => ({ atS: +(f.at / 1000).toFixed(1), ms: f.ms, wave: f.wave, scripts: f.scripts })) }; }
  // programs linked after the veil lifted
  { const post = raw.programs.filter((p) => p.playable && !p.veil && p.mode === 'flight');
    const by = new Map();
    for (const p of post) { const key = p.wave ?? 'none'; const o = by.get(key) || { wave: key, events: 0, programs: 0, live: 0, names: {}, owners: {} };
      o.events++; o.programs += p.count; if (p.live) o.live += p.count;
      for (const nm of p.names) { const short = nm.split('|')[0] || nm; o.names[short] = (o.names[short] || 0) + 1; }
      for (const ow of p.owners || []) { const k = `${ow.root} / ${ow.object} / ${ow.material}${ow.inst ? ' (instanced)' : ''}`; o.owners[k] = (o.owners[k] || 0) + 1; }
      by.set(key, o); }
    A.programs = { totalEvents: raw.programs.length, totalCreated: raw.programs.reduce((s, p) => s + p.count, 0), afterVeil: post.reduce((s, p) => s + p.count, 0), afterVeilWhileLive: post.filter((p) => p.live).reduce((s, p) => s + p.count, 0),
      beforeOrBehindVeil: raw.programs.filter((p) => !(p.playable && !p.veil && p.mode === 'flight')).reduce((s, p) => s + p.count, 0),
      onGlass: rep.final && rep.final.onGlass ? { programs: rep.final.onGlass.programs, passes: rep.final.onGlass.passes, rows: rep.final.onGlass.rows } : null,
      byWave: [...by.values()], scanMsTotal: Math.round(raw.programs.reduce((s, p) => s + (p.scanMs || 0), 0)),
      timeline: post.map((p) => ({ atS: +(p.t / 1000).toFixed(1), wave: p.wave, phase: p.phase, arena: p.arena, live: p.live, count: p.count, names: p.names.slice(0, 6), owners: (p.owners || []).slice(0, 4).map((o) => `${o.root}/${o.object}/${o.material}`) })) }; }
  // bodies: the game's own streaming census
  { const f = rep.final || {};
    const ships = (f.ships || []);
    const overlapsWindow = (ship) => {
      if (!referenceWindow) return true;
      const spawn = Number(ship.spawnS);
      if (!Number.isFinite(spawn)) return true;
      const last = Number.isFinite(ship.goneS) ? ship.goneS : (Number.isFinite(ship.lastSimS) ? ship.lastSimS : Infinity);
      return spawn < referenceWindow.endSim && last > referenceWindow.startSim;
    };
    const shipsInWindow = ships.filter(overlapsWindow);
    const late = shipsInWindow.filter((s) => s.spawnToRealS == null ? s.lastAgeS > 0.5 : s.spawnToRealS > 0.25);
    const by = new Map();
    for (const s of late) { const key = `${s.def || '?'}|${s.wave ?? 'none'}`; const o = by.get(key) || { def: s.def, wave: s.wave, n: 0, neverReal: 0, worstS: 0 }; o.n++; if (s.spawnToRealS == null) { o.neverReal++; o.worstS = Math.max(o.worstS, s.lastAgeS); } else o.worstS = Math.max(o.worstS, s.spawnToRealS); by.set(key, o); }
    const standIns = (f.standIns || []).filter((standIn) => {
      if (!referenceWindow) return true;
      const first = Number(standIn.firstSimS);
      if (!Number.isFinite(first)) return true;
      const last = Number.isFinite(standIn.lastSimS) ? standIn.lastSimS : Infinity;
      return first < referenceWindow.endSim && last > referenceWindow.startSim;
    });
    const standBy = new Map();
    for (const s of standIns) { const key = `${s.type}:${s.def || '?'}|${s.wave ?? 'none'}`; const o = standBy.get(key) || { type: s.type, def: s.def, wave: s.wave, n: 0, worstS: 0 }; o.n++; o.worstS = Math.max(o.worstS, s.maxAgeS); standBy.set(key, o); }
    const lateWho = late.slice().sort((x, y) => (y.spawnToRealS ?? y.lastAgeS) - (x.spawnToRealS ?? x.lastAgeS)).slice(0, 40).map((x) => ({ id: x.id, def: x.def, wave: x.wave, spawnS: +(+x.spawnS).toFixed(1), toRealS: x.spawnToRealS, ageS: x.lastAgeS, minD: x.minD, reusedId: !!x.reusedId, who: x.who || null, lateAt: x.lateAt || null }));
    const cookLedgers = f.reserve?.cookLedgers || [];
    const openingReserveSteps = [];
    for (const l of cookLedgers) {
      for (const step of l.steps || []) {
        if (step.step === 'live.foundryFlightReserve' || step.step === 'live.sessionRecook') {
          openingReserveSteps.push({ ledgerSeq: l.seq, ledgerKind: l.kind, ...step });
        }
      }
    }
    A.bodies = { lateWho, censusIdsReused: ships.filter((x) => x.reusedId).length, shipsSeen: ships.length, shipsInWindow: shipsInWindow.length, shipsLateReal: late.length, lateByDefAndWave: [...by.values()].sort((a, b) => b.worstS - a.worstS).slice(0, 40),
      standInsOnScreen: standIns.length, standInsByDefAndWave: [...standBy.values()].sort((a, b) => b.worstS - a.worstS).slice(0, 40),
      censusMax: f.censusMax || null,
      reserve: f.reserve ? { openingSteps: openingReserveSteps, cookLedgers, builds: f.reserve.builds || [] } : null,
      residency: f.residency ? { visibleUnready: f.residency.visibleUnready, visibleUnreadyDraws: f.residency.visibleUnreadyDraws, preAdmittedHolds: f.residency.preAdmittedHolds, heldRoots: f.residency.heldRoots, failOpenReleases: f.residency.failOpenReleases, refusedDraws: f.residency.refusedDraws, refusedByReason: f.residency.refusedByReason, uploadMsMax: f.residency.uploadMsMax } : null,
      holdsByHolder: f.residency ? f.residency.holdsByHolder || null : null, detachBlocks: f.detachBlocks || null }; }
  // TEXTURE-LATE-1: presented flight draws whose material had a map the GPU could not sample
  // yet (no image / still decoding / still transcoding / not uploaded). Report-only.
  { const T = (rep.final && rep.final.texturesLate) || null;
    const n = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
    A.texturesLate = T ? {
      bodies: n(T.bodies), worstPerFrame: n(T.worstPerFrame), worstFrames: n(T.worstFrames),
      framesWithLate: n(T.framesWithLate), unreadyDraws: n(T.unreadyDraws),
      uploadRequests: n(T.uploadRequests), uploads: n(T.uploads), failOpen: n(T.failOpen),
      rows: Array.isArray(T.rows) ? T.rows : [],
      unmappedBodies: n(T.unmappedBodies), unmapped: Array.isArray(T.unmapped) ? T.unmapped : [],
      unmappedSamples: Array.isArray(T.unmappedSamples) ? T.unmappedSamples : [],
    } : null; }
  // VANISH-1: presented-refusal episodes, named. `bodiesHidden` is the measured gate line.
  { const P = (rep.final && rep.final.presentedRefusals) || null;
    const n = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
    A.presentedRefusals = P ? {
      bodiesHidden: n(P.bodiesHidden), presentedAdmits: n(P.presentedAdmits),
      holdRefusals: n(P.holdRefusals), refusals: n(P.refusals), report: P.report === true,
      episodes: Array.isArray(P.episodes) ? P.episodes : [],
      byCulprit: Array.isArray(P.byCulprit) ? P.byCulprit : [],
      hiddenEpisodes: (Array.isArray(P.episodes) ? P.episodes : []).filter((e) => e && e.held === true),
    } : null; }
  { const f = rep.final || {};
    A.freeze = { logEntries: f.freezeLog ? f.freezeLog.length : null, episodes: (f.freezeLog || []).slice(-12).map((e) => ({ ms: Math.round(e.durationMs || 0), gapAtOpenMs: Math.round(e.gapAtOpenMs || 0) })),
      poseAge: f.poseAge ? { worstPoseAgeMs: f.poseAge.worstPoseAgeMs, worstNetPoseAgeMs: f.poseAge.worstNetPoseAgeMs, worstDataAgeMs: f.poseAge.worstDataAgeMs, worstSilentHoldMs: f.poseAge.worstSilentHoldMs, worstFrameGapMs: f.poseAge.worstFrameGapMs, poseAgeOver100Frames: f.poseAge.poseAgeOver100Frames, frameGapOver100: f.poseAge.frameGapOver100, episodes: (f.poseAge.episodes || []).slice(0, 10) } : null }; }
  { const lat = raw.kills.map((k) => k.latencyMs).filter(Number.isFinite);
    const wallLat = raw.kills.map((k) => k.wallLatencyMs).filter(Number.isFinite);
    A.killFacts = { count: raw.kills.length, latencyMs: { p50: pct(lat, 0.5), p95: pct(lat, 0.95), max: lat.length ? +Math.max(...lat).toFixed(1) : null },
      wallLatencyMs: { p50: pct(wallLat, 0.5), p95: pct(wallLat, 0.95), max: wallLat.length ? +Math.max(...wallLat).toFixed(1) : null },
      over250ms: lat.filter((v) => v > 250).length, wallOver250ms: wallLat.filter((v) => v > 250).length,
      worst: raw.kills.slice().sort((a, b) => (b.latencyMs ?? -1) - (a.latencyMs ?? -1)).slice(0, 12),
      first: raw.kills.slice(0, 4) };
    const zh = raw.zeroHolds.slice().sort((a, b) => b.ms - a.ms);
    A.zeroSpeedHeldThrust = { episodes: zh.length, longestMs: zh.length ? Math.round(zh[0].ms) : 0,
      rows: zh.slice(0, 12).map((z) => ({ atS: +(z.openedAt / 1000).toFixed(1), ms: Math.round(z.ms), first: z.first, last: z.last })) }; }
  { const arenas = {}; const waves = [];
    for (const e of raw.events) { if (e.kind === 'arena' && e.to) arenas[e.to] = (arenas[e.to] || 0) + 1; if (e.kind === 'wave') waves.push({ atS: +(e.t / 1000).toFixed(1), from: e.from, to: e.to, arena: e.arena ?? null }); }
    const arenaByWave = {};
    for (const s of waveRows) if (s.wave != null && s.arena) (arenaByWave[s.wave] ||= new Set()).add(s.arena);
    A.rounds = { arenasSeen: arenas, arenaByWave: Object.fromEntries(Object.entries(arenaByWave).map(([w, set]) => [w, [...set]])), waves,
      fight: { shipsMedian: pct(waveRows.filter((s) => s.live).map((s) => s.ships), 0.5), shipsMax: Math.max(0, ...waveRows.map((s) => s.ships || 0)), entsMax: Math.max(0, ...waveRows.map((s) => s.ents || 0)), drawCallsMedian: pct(waveRows.filter((s) => s.live).map((s) => s.calls), 0.5), hullMin: rep.final ? rep.final.hullMin : null,
        frameCapSeen: [...new Set(raw.samples.map((s) => s.cap))], dynResMin: Math.min(1, ...waveRows.filter((s) => Number.isFinite(s.dyn)).map((s) => s.dyn)) } };
    A.events = raw.events.filter((e) => ['mode', 'top', 'veil', 'docked', 'waypoint', 'sector', 'freeze', 'phase', 'onboarding'].includes(e.kind)).slice(0, 400).map((e) => ({ atS: +(e.t / 1000).toFixed(1), kind: e.kind, from: e.from, to: e.to, wave: e.wave })); }
  if (referenceWindow && referenceSimAtWall && Array.isArray(rep.memory?.seriesAt)) {
    const rows = rep.memory.seriesAt.filter((row) => {
      const sim = referenceSimAtWall(row[0] + (rep.pageClockOffset || 0));
      return sim != null && sim >= referenceWindow.startSim && sim <= referenceWindow.endSim;
    });
    if (rows.length) {
      const peakBy = {}; let peak = null;
      for (const row of rows) {
        if (peak == null || row[1] > peak) peak = row[1];
        for (const [kind, value] of Object.entries(row[2] || {})) peakBy[kind] = Math.max(peakBy[kind] || 0, value);
      }
      A.memory = { samples: rows.length, peakTotalMb: peak, peakByTypeMb: peakBy, lastTotalMb: rows.at(-1)[1], lastByTypeMb: rows.at(-1)[2] || null };
    }
  }
  if (rep.arenas) {
    for (const a of rep.arenas) {
      const from = a.launchAtPage; const to = from + ((a.toControl.movedS ?? a.toControl.liveS ?? 60) + 25) * 1000;
      const mine = raw.programs.filter((p) => p.t >= from && p.t <= to);
      a.programsLinked = mine.reduce((s, p) => s + p.count, 0);
      a.programsLinkedAfterVeil = mine.filter((p) => p.playable && !p.veil && p.mode === 'flight').reduce((s, p) => s + p.count, 0);
      const names = {}; const owners = {};
      for (const p of mine) { for (const nm of p.names) { const short = nm.split('|')[0] || nm; names[short] = (names[short] || 0) + 1; } for (const ow of p.owners || []) { const k = `${ow.root} / ${ow.object} / ${ow.material}`; owners[k] = (owners[k] || 0) + 1; } }
      a.names = names; a.owners = Object.entries(owners).sort((x, y) => y[1] - x[1]).slice(0, 30);
    }
  }
}

function summaryText(rep) {
  const A = rep.analysis; const L = [];
  L.push(`OWNER BASELINE (${rep.capture})  commit ${rep.commit} (+${rep.dirtyTrackedFiles} tracked files modified)  ${rep.startedAt}  ok=${rep.ok}${rep.failed ? `  FAILED: ${rep.failed.split('\n')[0]}` : ''}`);
  L.push(`web root: ${rep.webRoot || 'live tree (not recorded)'}${rep.webRootDir ? ` (${rep.webRootDir})` : ''}`);
  L.push(`profile: ${rep.profile.name ? `${rep.profile.name} (${rep.profile.existedBeforeThisBoot ? 'WARM: used before' : 'COLD: first boot'})` : 'ephemeral (COLD)'}; realm ${JSON.stringify(rep.realm || {})}`);
  L.push(`times: ${JSON.stringify(rep.times)}`);
  L.push(`config in flight: ${JSON.stringify(rep.configInFlight || rep.configAtTitle || {})}`);
  L.push(`scheduling: ${JSON.stringify((rep.scheduling || []).map((s) => ({ tag: s.tag, ok: s.ok, before: s.rendererPriorityBefore, after: s.rendererPriorityAfter })))}`);
  L.push(`machine: ${JSON.stringify(rep.machine || {})}; probe status round trip ${JSON.stringify(rep.statusLagMs || {})}; screenshots ${(rep.frames || []).length} (median ${pct((rep.frames || []).map((f) => f.ms), 0.5)} ms), failed ${rep.shotFailures || 0}`);
  if (!A) { L.push(`no analysis: ${rep.analysisError || ''}`); return L.join('\n'); }
  L.push(`frames (live, clean): ${JSON.stringify(A.frames.cleanLive)}`);
  L.push(`frames (live, all):   ${JSON.stringify(A.frames.allLive)}`);
  L.push(`worst 10 s by frame time: ${JSON.stringify(A.frames.worst10s)}`);
  // MEASURE-SPLIT-1: one line each for the render split and the slow applies.
  if (A.renderSplit) { const R = A.renderSplit; const f = (x) => (x == null ? 'n/a' : String(x)); L.push(`render split p50/p95 ms of render: prepare ${f(R.prepare && R.prepare.p50)}/${f(R.prepare && R.prepare.p95)} draw ${f(R.draw && R.draw.p50)}/${f(R.draw && R.draw.p95)} post ${f(R.post && R.post.p50)}/${f(R.post && R.post.p95)} (render ${f(R.render && R.render.p50)}/${f(R.render && R.render.p95)}, sum residual p95 ${f(R.sumResidual && R.sumResidual.p95)} ms, frames ${R.frames})`); }
  else L.push('render split p50/p95 ms of render: n/a (no split samples)');
  if (A.slowApply && (A.slowApply.owners || []).length) L.push(`slow apply owners (slowest listener inside each): ${A.slowApply.owners.map((o) => `${o.listener} ${o.listenerMs} ms of a ${o.applyMs} ms apply (${o.mode || '?'})`).join('; ')}`);
  if (A.slowApply) { const S = A.slowApply; const types = (S.topTypes || []).map((x) => `${x.type} x${x.count} worst ${x.worstMs} ms`).join('; ') || 'none'; const listeners = (S.topListeners || []).map((x) => `${x.type} x${x.count} worst ${x.worstMs} ms`).join('; ') || 'none'; const max = S.maxMs == null ? 'n/a' : (+S.maxMs).toFixed(1); L.push(`slow applies >10 ms: ${S.slowApplies} in ring (over100 ${S.over100 ?? 'n/a'}, max ${max} ms); top types: ${types}; slow listeners >=8 ms: ${S.slowEvents} top: ${listeners}; apply split p50 fold/reconcile/events: ${JSON.stringify(S.applySplit || null)}`); }
  else L.push('slow applies >10 ms: n/a (no lane evidence)');
  if (A.mirror) L.push(`mirror age (presented minus main mirror): ${JSON.stringify(A.mirror)}`);
  if (A.clock) L.push(`world clock spread (max-min across layers, per frame; one clock = 0): ${JSON.stringify(A.clock)}`);
  L.push(`world: ${JSON.stringify({ pace: A.world.pace, liveSeconds: A.world.liveSeconds, worst10s: A.world.worst10s, holds250: A.world.holdsCount, holds1000: A.world.holdsOver1000ms })}`);
  L.push(`worker: ${JSON.stringify({ ...A.worker, byWave: undefined })}`);
  L.push(`memory (private MB, all game processes): ${JSON.stringify(rep.memory ? { peakTotalMb: rep.memory.peakTotalMb, peakByTypeMb: rep.memory.peakByTypeMb, lastTotalMb: rep.memory.lastTotalMb, samples: rep.memory.samples } : null)}`);
  L.push(`kill facts: ${JSON.stringify(A.killFacts ? { ...A.killFacts, worst: undefined, first: undefined } : null)}`);
  L.push(`zero-speed held thrust: ${JSON.stringify(A.zeroSpeedHeldThrust ? { episodes: A.zeroSpeedHeldThrust.episodes, longestMs: A.zeroSpeedHeldThrust.longestMs } : null)}`);
  L.push(`long frames: ${JSON.stringify({ over50: A.longTasks.loafOver50Live, over100: A.longTasks.loafOver100Live, duringObserver: A.longTasks.loafDuringObserverWindows, longestTask: A.longTasks.longestTaskMs })}`);
  for (const o of A.longTasks.byOwner.slice(0, 10)) L.push(`   x${o.n} total ${o.totalMs} ms worst ${o.worstMs} ms  ${o.owner}`);
  L.push(`programs: ${JSON.stringify({ created: A.programs.totalCreated, afterVeil: A.programs.afterVeil, afterVeilLive: A.programs.afterVeilWhileLive, onGlass: A.programs.onGlass && A.programs.onGlass.programs })}`);
  for (const w of A.programs.byWave) L.push(`   wave ${w.wave}: ${w.programs} programs in ${w.events} events; ${Object.entries(w.names).map(([k, v]) => `${k} x${v}`).join(', ').slice(0, 300)}`);
  L.push(`bodies: ${JSON.stringify({ shipsSeen: A.bodies.shipsSeen, late: A.bodies.shipsLateReal, standIns: A.bodies.standInsOnScreen, censusMax: A.bodies.censusMax, residency: A.bodies.residency })}`);
  if (A.texturesLate) L.push(`textures late: ${JSON.stringify({ bodies: A.texturesLate.bodies, worstPerFrame: A.texturesLate.worstPerFrame, worstFrames: A.texturesLate.worstFrames, framesWithLate: A.texturesLate.framesWithLate, unreadyDraws: A.texturesLate.unreadyDraws, uploadRequests: A.texturesLate.uploadRequests, uploads: A.texturesLate.uploads, failOpen: A.texturesLate.failOpen, unmappedBodies: A.texturesLate.unmappedBodies })}${
    (A.texturesLate.rows || []).length ? `; top: ${A.texturesLate.rows.slice(0, 6).map((r) => `${r.root}/${r.material}/${r.slot}(${r.reason}) drawn ${r.drawn || 0} refused ${r.refused || 0}`).join(', ')}` : ''}`);
  for (const b of (A.texturesLate && A.texturesLate.unmappedSamples || []).slice(0, 6)) L.push(`   unmapped authored ${b.root || '?'} asset=${b.asset || '-'} material=${b.material} color=#${b.color} metal=${b.metalness} rough=${b.roughness} at ${b.atS}s`);
  // VANISH-1: presented bodies hidden again (the gate line) and the culprit table.
  if (A.presentedRefusals) {
    const P = A.presentedRefusals;
    L.push(`presented bodies hidden again: ${P.bodiesHidden == null ? 'missing' : P.bodiesHidden} (mode ${P.report ? 'report/pre-fix' : 'never-hide'}; presented-unready admits ${P.presentedAdmits ?? 0}; refused episodes ${P.refusals ?? 0})`);
    for (const r of (P.byCulprit || []).slice(0, 10)) {
      L.push(`   culprit ${r.kind || '?'} / ${r.drawable} / ${r.reason} (${r.addedAfterPresentation ? 'new child' : 'presented body'}): ${r.episodes} episodes, mean ${r.meanFrames ?? 'open'} frames, max ${r.maxFrames} frames, hidden ${r.hiddenEpisodes || 0}`);
    }
    for (const e of (P.hiddenEpisodes || []).slice(0, 8)) {
      L.push(`   episode ${e.kind || '?'}#${e.entityId ?? '?'} ${e.drawable} ${e.reason} material=${e.material} geometry=${e.geometryId || '-'} ${e.frames} frames`);
    }
  }
  if (A.bodies.reserve) {
    const open = (A.bodies.reserve.openingSteps || []).map((s) => `${s.step}=${s.outcome}(${s.ms}ms${s.staged != null ? ` ${s.staged}/${s.target}` : ''}${s.shipTarget != null ? ` ships ${s.shipStaged}/${s.shipTarget}` : ''}${s.retained ? ` ret=${s.retained}` : ''}${s.refusals ? ` ref=${s.refusals}` : ''}${s.reason ? ` ${s.reason}` : ''})`).join(', ');
    const builds = (A.bodies.reserve.builds || []).map((b) => `w${b.wave ?? '?'} ${b.startedIn}/${b.startedPhase}->${b.finishedPhase ?? 'open'} ${b.staged}/${b.target}${b.shipTarget != null ? `(ships ${b.shipStaged}/${b.shipTarget})` : ''}`).join('; ');
    L.push(`   reserve: opening=[${open || 'none'}] builds=[${builds || 'none'}]`);
  }
  for (const h of (A.bodies.holdsByHolder || []).slice(0, 8)) L.push(`   held ${h.holder} (${h.reason}${h.instanced ? ', instanced' : ''}): x${h.holds} released ${h.released} fail-open ${h.failOpen} worst ${h.maxMs} ms`);
  for (const d of ((A.bodies.detachBlocks && A.bodies.detachBlocks.byCause) || []).slice(0, 8)) L.push(`   detach ${d.kind} ${d.cause} ${d.asset}: x${d.draws}`);
  for (const w of (A.bodies.lateWho || []).slice(0, 8)) L.push(`   late id ${w.id} ${w.def} ${w.toRealS ?? 'never'} s: ${w.who ? `${w.who.type} loot=${w.who.loot} role=${w.who.role} recipe=${w.who.recipe} name=${(w.who.mesh && w.who.mesh.name) || '-'} keys=${(w.who.dataKeys || []).slice(0, 8).join(',')}` : 'unknown'}${w.lateAt && w.lateAt.reserve ? ` reserve ${w.lateAt.reserve.staged}/${w.lateAt.reserve.target} (${w.lateAt.reserve.startedPhase}->${w.lateAt.reserve.finishedPhase})` : ''}`);
  for (const b of A.bodies.lateByDefAndWave.slice(0, 12)) L.push(`   late ${b.def} wave ${b.wave}: x${b.n} worst ${b.worstS} s${b.neverReal ? ` (${b.neverReal} never drew real)` : ''}`);
  L.push(`freeze: ${JSON.stringify(A.freeze)}`);
  if (A.titleWarm) L.push(`title dwell warm: ${JSON.stringify(A.titleWarm)}`);
  if (A.titleStockWarm) L.push(`title stock warm: ${JSON.stringify(A.titleStockWarm)}`);
  if (A.titleFoundryWarm) L.push(`title foundry warm: ${JSON.stringify(A.titleFoundryWarm)}`);
  if (rep.final && rep.final.titleSwarmWarm) L.push(`title stock warm report: ${JSON.stringify(rep.final.titleSwarmWarm)}`);
  if (rep.final && rep.final.titleFoundryWarm) L.push(`title foundry warm report: ${JSON.stringify(rep.final.titleFoundryWarm)}`);
  if (rep.final && rep.final.menuSceneWarm) L.push(`menu scene warm report: ${JSON.stringify(rep.final.menuSceneWarm)}`);
  if (rep.final && rep.final.flightReserveRefusal) L.push(`flight reserve refusal: ${JSON.stringify(rep.final.flightReserveRefusal)}`);
  if (A.boot && A.boot.top && A.boot.top.length) L.push(`boot top deltas: ${A.boot.top.map((d) => `${d.name} ${d.ms}ms@${d.atS}s`).join('; ')}`);
  L.push(`rounds: ${JSON.stringify({ arenaByWave: A.rounds.arenaByWave, fight: A.rounds.fight })}`);
  if (rep.swarm) L.push(`swarm: ${JSON.stringify(rep.swarm)}`);
  if (rep.adventure) L.push(`adventure: ${JSON.stringify(rep.adventure)}`);
  if (rep.arenas) for (const a of rep.arenas) L.push(`arena ${a.arena}: programs ${a.programsBefore} -> ${a.programsAtControl} at control -> ${a.programsAfter25s} after 25 s; linked ${a.programsLinked} (${a.programsLinkedAfterVeil} after veil); scene ${JSON.stringify(a.scene)}; ${Object.entries(a.names || {}).map(([k, v]) => `${k} x${v}`).join(', ').slice(0, 400)}`);
  for (const note of rep.notes || []) L.push(`note: ${note}`);
  L.push(`errors: ${(rep.errors || []).length}${(rep.errors || []).length ? ` first: ${rep.errors[0].text}` : ''}`);
  return L.join('\n');
}
