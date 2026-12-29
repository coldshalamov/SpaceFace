#!/usr/bin/env node
// Launch policy: enforces ONE player-facing game route across browser + Electron + packaged builds,
// and that the two HTTP launchers share a single source of truth (scripts/lib/gameServer.cjs)
// so they cannot drift on MIME types, freshness, or static-serving semantics.
import assert from 'node:assert/strict';
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createGameState } from '../src/core/gameState.js';
import { createBus } from '../src/core/eventBus.js';
import { createRunTransitionGuard } from '../src/core/runTransitionGuard.js';
import { installGameStartRecovery } from '../src/core/gameStartRecovery.js';
import { auditTimeScaleWriters, formatTimeScaleFindings } from './lib/timeScaleWriterAudit.mjs';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));

function read(rel) {
  return readFileSync(join(ROOT, rel), 'utf8');
}

// ─────────────────────────────────────────────────────────────────────────────
// SHARED SERVER MODULE — the single source of truth both launchers must use.
// ─────────────────────────────────────────────────────────────────────────────
const sharedPath = 'scripts/lib/gameServer.cjs';
assert.ok(existsSync(join(ROOT, sharedPath)), `Shared server module ${sharedPath} must exist`);
const shared = read(sharedPath);

// Policy-relevant behavior MUST live in the shared module (not duplicated inline).
assert.match(shared, /'\.glb':\s*'model\/gltf-binary'/, 'Shared MIME table must serve release-authored GLB ship assets as model/gltf-binary');
assert.match(shared, /'\.gltf':\s*'model\/gltf\+json; charset=utf-8'/, 'Shared MIME table must serve GLTF JSON assets correctly');
assert.match(shared, /'\.ktx2':\s*'image\/ktx2'/, 'Shared MIME table must serve KTX2 textures');
assert.match(shared, /'Cache-Control':\s*'no-cache'/, 'Shared static server must keep no-cache semantics');
assert.match(shared, /function isInsideRoot/, 'Shared static server must resolve filesystem containment before serving files');
assert.match(shared, /if \(stats\.isDirectory\(\)\)\s*\{[\s\S]*?file = path\.join\(file, 'index\.html'\)/, 'Shared static server must support directory index fallback');
assert.match(shared, /const DEV_FRESHNESS_ROOTS = Object\.freeze\(\['index\.html', 'src', 'styles'\]\)/, 'Dev freshness should watch source/UI roots without scanning large asset/build directories');
assert.match(shared, /module\.exports\s*=\s*{[\s\S]*MIME[\s\S]*createGameServer/, 'Shared module must export MIME + createGameServer');
assert.match(shared, /__spaceface_health/, 'Shared server must expose the minimal shell liveness probe on both routes');
assert.match(shared, /devDiagnostics\s*=\s*opts\.devDiagnostics\s*!==\s*false/, 'Shared server must make dev diagnostics explicitly disableable');
assert.match(shared, /if \(devDiagnostics && method === 'GET' && url\.startsWith\('\/__dev_freshness'\)\)/,
  'Dev freshness must be gated off in packaged production');

// ─────────────────────────────────────────────────────────────────────────────
// ELECTRON MAIN — must wire the shared module, keep the fixed port + save-origin rules.
// ─────────────────────────────────────────────────────────────────────────────
const electronMain = read('electron/main.cjs');
assert.match(
  electronMain,
  /require\(['"]\.\.\/scripts\/lib\/gameServer\.cjs['"]\)/,
  'Electron main must require the shared gameServer module (single source of truth for serving)'
);
assert.match(electronMain, /const \{ createGameServer \}/, 'Electron main must destructure createGameServer from the shared module');
assert.match(
  electronMain,
  /createGameServer\(\s*\{\s*root,[\s\S]*?async:\s*true,\s*devDiagnostics:\s*!app\.isPackaged\s*&&\s*!playerWebRoot,[\s\S]*?staticHeaders:[\s\S]*?ELECTRON_CONTENT_SECURITY_POLICY[\s\S]*?\}\s*\)/,
  'Electron must use the shared server and keep debug routes off packaged and explicit player roots'
);
assert.match(electronMain, /const PORT = 41788;/, 'Electron must use the fixed packaged-app port so localStorage saves survive relaunches');
assert.match(
  electronMain,
  /const playerStoreDir = launchConfig\.isolatedEvidence \? null : resolvePlayerSaveDir\(process\.env\);/,
  'Player Electron must use the shared save directory; isolated evidence must not',
);
assert.match(
  electronMain,
  /const launchPort = launchConfig\.isolatedEvidence \? launchConfig\.port : PORT;/,
  'Only explicit isolated evidence may replace the fixed player port',
);
assert.match(
  electronMain,
  /resolveWebRoot\(\{\s*packaged:\s*app\.isPackaged,\s*projectRoot:\s*PROJECT_ROOT,\s*bundleRoot:\s*BUNDLE_ROOT\s*\}\)/,
  'Electron must resolve source in dev and fail closed if the packaged web root is incomplete'
);
assert.match(electronMain, /listenGameServer\(root, launchPort\)/,
  'Electron must pass the player port or explicit evidence port into its bounded listener');
assert.match(electronMain, /server\.listen\(requestedPort, '127\.0\.0\.1'/,
  'Electron listener must bind only the selected port on IPv4 loopback');
assert.match(electronMain, /EADDRINUSE/, 'Electron must classify fixed-port contention without changing the save origin');
assert.match(electronMain, /package-invalid/, 'Electron must publish an actionable receipt for an incomplete packaged bundle');
assert.match(electronMain, /probeSpaceFacePort/, 'Electron main must invoke probeSpaceFacePort on port conflict');
const electronProtocol = read('scripts/lib/electronLaunchProtocol.cjs');
assert.match(electronProtocol, /__spaceface_health/, 'Electron fixed-port ownership probe must work when dev diagnostics are stripped');
assert.doesNotMatch(electronProtocol, /path:\s*['"]\/__dev_freshness['"]/, 'Packaged instance detection must not depend on a dev-only endpoint');
assert.doesNotMatch(
  electronMain,
  /'\.glb'\s*:\s*'model|'\.ktx2'\s*:\s*'image|const MIME\s*=/,
  'Electron main must NOT inline its own MIME table — it must come from the shared module'
);
assert.doesNotMatch(
  electronMain,
  /function isInsideRoot|maxMtimeMsSync\(file\)\s*\{/,
  'Electron main must NOT inline serving/freshness logic — it must come from the shared module'
);
assert.doesNotMatch(electronMain, /location\.reload|webContents\.reload|__dev_auto_refresh/, 'Electron dev must not auto-reload the game while agents are editing files');
assert.match(electronMain, /const gameUrl = `http:\/\/127\.0\.0\.1:\$\{port\}\/`;/,
  'Electron must derive one canonical loopback root game URL from the owned listener');
const electronLoadUrlLine = electronMain.split(/\r?\n/).find((line) => line.includes('win.loadURL')) || '';
assert.match(electronLoadUrlLine, /win\.loadURL\(gameUrl\)/, 'Electron must load the canonical root game URL');
assert.doesNotMatch(electronMain.match(/const gameUrl[^\n]*/)?.[0] || '', /\?|prod=1|release=1|debug=|dev=/,
  'Electron must not inject mode/query flags into the normal game launch URL');

// ─────────────────────────────────────────────────────────────────────────────
// BROWSER SERVER — must also wire the shared module (ESM via createRequire).
// ─────────────────────────────────────────────────────────────────────────────
const devServer = read('server.js');
assert.match(devServer, /extraRoutes:\s*\[\s*createSaveFileHost\(saveRoot,\s*\{\s*temporary: !playerStoreDir,[^}]*\}\)\.route/,
  'Browser saves require the configured file host and a temporary store without a profile');
assert.match(electronMain, /createSaveFileHost\(path\.join\(saveHome, 'saves'\),\s*\{\s*temporary: launchConfig\.isolatedEvidence/,
  'Isolated Electron probes require a temporary save host');
assert.match(electronMain, /extraRoutes:\s*\[saveFiles\.route\]/, 'The Electron server must use its file host');

assert.match(
  devServer,
  /require\(['"]\.\/scripts\/lib\/gameServer\.cjs['"]\)/,
  'Browser server must require the shared gameServer module via createRequire (single source of truth)'
);
assert.match(devServer, /createGameServer\(\s*\{\s*root:\s*SERVE_ROOT,[\s\S]*async:\s*true/, 'Browser server must use the shared async server for the selected root');
assert.match(devServer, /devDiagnostics:\s*!playerWebRoot/, 'Browser debug routes must be available only on the source launch');
assert.match(devServer, /__dev_freshness|extraRoutes/, 'Browser server may keep its /__dev_freshness + /__shot routes via extraRoutes');
assert.doesNotMatch(
  devServer,
  /'\.glb'\s*:\s*'model|const MIME\s*=\s*\{|function maxMtimeMs/,
  'Browser server must NOT inline its own MIME table or freshness logic — it must come from the shared module'
);

// The four launchers are the whole set (owner, 2026-12-01): a player and a dev version of the
// desktop app and of the browser. Every .bat goes through the one launcher script so the four
// cannot drift, and the redundant launchers are gone rather than kept as aliases.
const LAUNCHERS = {
  'Play SpaceFace.bat': '--build=player --shell=desktop',
  'Play SpaceFace in Browser.bat': '--build=player --shell=browser',
  'SpaceFace Dev.bat': '--build=dev --shell=desktop',
  'SpaceFace Dev in Browser.bat': '--build=dev --shell=browser',
};
const rootBatches = readdirSync(ROOT).filter((name) => name.toLowerCase().endsWith('.bat')).sort();
assert.deepEqual(rootBatches, Object.keys(LAUNCHERS).sort(),
  'The repo root holds exactly these four launchers and no fifth');
for (const [file, flags] of Object.entries(LAUNCHERS)) {
  assert.ok(existsSync(join(ROOT, file)), `Launcher ${file} must exist`);
  const text = read(file);
  assert.ok(text.includes(`node scripts\\launch.mjs ${flags}`),
    `${file} must run the one launcher with ${flags}`);
  assert.doesNotMatch(text, /start\s+""\s+"http:\/\/localhost:8123\/"[\s\S]*node server\.js/,
    `${file} must not open the browser before proving the server is ready`);
}
for (const removed of [
  'Play SpaceFace - Show.bat',
  'SpaceFace-Desktop.bat',
  'SpaceFace.bat',
  'scripts/launch-player.mjs',
  'scripts/launch-electron.mjs',
  'scripts/launch-browser.mjs',
]) {
  assert.equal(existsSync(join(ROOT, removed)), false, `${removed} is a redundant launcher and must be gone`);
}

const packageJson = JSON.parse(read('package.json'));
for (const script of ['start', 'serve']) {
  assert.match(packageJson.scripts[script], /\bnode server\.js\b.*\s--player-saves(?:\s|$)/,
    'npm ' + script + ' must opt into player saves');
}
const launcherScript = read('scripts/launch.mjs');
assert.match(launcherScript, /export async function probeSpaceFace/, 'The launcher must probe the route before opening the browser');
assert.match(launcherScript, /SpaceFace is already running/, 'The launcher must reuse an existing healthy SpaceFace server');
assert.match(launcherScript, /waitForSpaceFace/, 'The launcher must wait for readiness after starting the server');
assert.match(launcherScript, /if \(!Object\.hasOwn\(env, 'SPACEFACE_PLAYER_STORE_DIR'\)\) args\.push\('--player-saves'\)/,
  'Only the ordinary player launch opts into shared saves. Smoke servers keep their custom store');
assert.match(launcherScript, /provisionElectronRuntime\(\{ root: pair\?\.hostRoot \?\? ROOT \}\)/, 'The desktop route must provision the declared Electron runtime');
assert.match(devServer, /browserSaveRoots\(process\.env, args\)/,
  'Both browser server roots must use the same opt-in save policy');

// ─────────────────────────────────────────────────────────────────────────────
// RUNTIME — backend defaults, asset mode, save canonicalization, no URL forks.
// ─────────────────────────────────────────────────────────────────────────────
const releaseMode = read('src/render/releaseMode.js');
assert.doesNotMatch(
  releaseMode,
  /URLSearchParams|location\.search|NODE_ENV|SPACEFACE_RELEASE|__SPACEFACE_RELEASE__/,
  'Player-facing asset mode must not depend on launcher URL, environment, or globals'
);
assert.match(
  releaseMode,
  /if \(typeof options\.releaseMode === 'boolean'\) return options\.releaseMode;\s*return true;/s,
  'Normal play must default to release-authored assets; source assets require an explicit tool/test option'
);

const main = read('src/main.js');
assert.doesNotMatch(main, /prod=1|get\('prod'\)|\?prod/, 'Boot/debug policy must not use a prod query flag to fork the runtime');
assert.match(main, /const SF_DEBUG\s*=\s*\(typeof __SPACEFACE_DEV__ === 'undefined' \|\| __SPACEFACE_DEV__\)/,
  'Boot debug mode must use the development flag that the release build compiles to false');
assert.match(main, /SF_DEBUG_ONLY:\s*if \(SF_DEBUG\)/,
  'Public debug handles and query tools must be explicitly removable from the production bundle');
assert.ok(
  main.indexOf('createTimeEffects(state)') < main.indexOf('createPresentationRegistry(ctx)'),
  'Boot must create the sole time-effects owner before registry initialization'
);
assert.match(main, /runtime:boot-menu/, 'Boot menu must use a named time-effects request');
assert.match(main, /runtime:loading/, 'Loading must use a named time-effects request');
assert.match(main, /runtime:start-failed/, 'Startup failure must use a named time-effects request');
assert.match(main, /const runTransitionGuard\s*=\s*createRunTransitionGuard\(\);/,
  'Browser/Electron must share one run-transition generation owner');
const loadedTransitionMatch = main.match(
  /helpers\.beginLoadedGameTransition\s*=\s*\(\)\s*=>\s*\{([\s\S]{0,1200}?)\n\s*\};/,
);
assert.ok(loadedTransitionMatch,
  'Save restore must define one bounded loaded-game transition helper');
const loadedTransition = loadedTransitionMatch[1];
const loadReservation = main.match(/const reserveLoadedGameTransition\s*=\s*\(\)\s*=>\s*\{([\s\S]{0,1300}?)\n\s*\};/)?.[1] || '';
assert.match(loadReservation, /runTransitionGuard\.begin\('load'\)/,
  'Both worker and main Continue must reserve from the same transition owner');
const loadTokenMatch = loadedTransition.match(
  /const\s+([A-Za-z_$][\w$]*)\s*=\s*reserveLoadedGameTransition\(\);/,
);
const loadReservationIndex = loadTokenMatch ? loadedTransition.indexOf(loadTokenMatch[0]) : -1;
const loadingProgressIndex = loadedTransition.indexOf("bus.emit('game:loadingProgress'");
const loadTokenReturnIndex = loadTokenMatch
  ? loadedTransition.search(new RegExp(`return\\s+${loadTokenMatch[1]}\\s*;`))
  : -1;
assert.ok(
  loadReservationIndex >= 0
    && loadingProgressIndex > loadReservationIndex
    && loadTokenReturnIndex > loadingProgressIndex,
  'Save restore must reserve and return async route ownership before lifecycle events can reenter',
);
assert.ok(loadingProgressIndex >= 0,
  'Save restore must publish a visible loading state before destructive restore work begins');
const newGameRoute = main.match(/^([ \t]*)bus\.on\('game:new',\s*\(opts\)\s*=>\s*\{([\s\S]*?)^\1\}\);/m)?.[2] ?? '';
assert.ok(newGameRoute, 'main.js must define the single game:new route');
// The live worker route claims a fresh generation before startup progress or dispatch, and the
// ready callback starts only from that claimed token. Focused tests also drive the real routes:
// test/sf-271-interleaved-route-wins.test.mjs (stale load finalizer resolve/reject and stale
// readiness failure cannot act on New Game), test/launch-abandon.test.mjs ("a failed wait
// releases its claim and a superseded failure cannot retry a second launch"), and
// test/launch-intent.test.mjs ("Back cancels a silent worker and its late reply cannot start
// the abandoned world").
assert.match(newGameRoute,
  /const startNewGameTransition\s*=\s*\([^)]*\)\s*=>\s*\{\s*if\s*\(!runTransitionGuard\.isCurrent\(\s*transitionToken\s*\)\)\s*return;/,
  'New Game startup must re-check the claimed generation before doing startup work');
assert.match(newGameRoute,
  /const startWhenSimLaneReady\s*=\s*\([^)]*\)\s*=>\s*\{[\s\S]*?runTransitionGuard\.claimNewGame\([\s\S]*?bus\.emit\('game:loadingProgress'[\s\S]*?observeSimLaneReady\(\{[\s\S]*?onReady:\s*\(\)\s*=>\s*startNewGameTransition\(\s*token\s*[,)]/,
  'New Game must claim its own run generation before publishing startup progress or waiting for the worker, and start from that claimed token');
assert.match(newGameRoute,
  /const saveSystem\s*=\s*registry\.get\(\s*'save'\s*\);[\s\S]*?if\s*\(\s*saveSystem\s*&&\s*typeof\s+saveSystem\.deferRunTransition\s*===\s*'function'\s*&&\s*saveSystem\.deferRunTransition\(\s*startWhenSimLaneReady\s*\)\s*\)\s*return;\s*startWhenSimLaneReady\(\);\s*$/,
  'New Game must defer the entire worker-readiness and startup operation while destructive save restore owns the route');
// Executable check for the property those shapes protect: New Game claims its own generation
// before startup work, so a late load or game:startFailed from an earlier attempt cannot commit,
// cancel, or arm Retry against the new run.
{
  const guard = createRunTransitionGuard();
  const earlierLoad = guard.begin('load');
  const newGameToken = guard.claimNewGame({ starter: 'kestrel' });
  assert.ok(newGameToken, 'New Game must claim a generation');
  assert.ok(newGameToken.generation > earlierLoad.generation,
    'New Game must reserve a fresh generation, not reuse an earlier attempt');
  assert.equal(guard.isCurrent(earlierLoad), false,
    'an earlier load token cannot act once New Game owns the route');
  assert.equal(guard.commit(earlierLoad, () => assert.fail('stale load published')), false,
    'a late load completion must not commit into the new run');
  assert.equal(guard.isCurrent(newGameToken), true);
  assert.equal(guard.commit(newGameToken, () => {}), true, 'the claimed run can commit once');
  assert.equal(guard.commit(newGameToken, () => assert.fail('committed twice')), false,
    'the claimed run commits at most once');

  const bus = createBus();
  const recoveryGuard = createRunTransitionGuard();
  const render = { admissionRunGeneration: 0 };
  const installRecovery = installGameStartRecovery(bus, {
    guard: recoveryGuard,
    currentGeneration: () => render.admissionRunGeneration,
  });
  let earlierAttempt = null;
  let currentAttempt = null;
  bus.on('game:new', (options = {}) => {
    const token = recoveryGuard.claimNewGame(options);
    if (!token) return;
    if (options.seed === 1) earlierAttempt = token;
    else currentAttempt = token;
    render.admissionRunGeneration = token.generation;
  });
  bus.emit('game:new', { seed: 1 });
  assert.ok(earlierAttempt, 'the first New Game claims a generation');
  bus.emit('game:new', { seed: 2 });
  assert.ok(currentAttempt && currentAttempt.generation > earlierAttempt.generation,
    'a newer New Game claims a newer generation while the first is pending');
  assert.equal(recoveryGuard.isCurrent(earlierAttempt), false);
  const generationBeforeLateFailure = recoveryGuard.generation;
  bus.emit('game:startFailed', {
    code: 'STALE_START_FAILURE', stage: 'authored-library', retryable: true,
    transitionGeneration: earlierAttempt.generation,
  });
  assert.equal(recoveryGuard.generation, generationBeforeLateFailure,
    'a late game:startFailed from an earlier attempt must not cancel or advance the new run');
  assert.equal(recoveryGuard.isCurrent(currentAttempt), true,
    'the new run stays current after the stale failure');
  let replays = 0;
  bus.on('game:new', () => { replays += 1; });
  bus.emit('game:retryStart', {});
  assert.equal(replays, 0, 'a stale failure must not arm Retry to relaunch over the new run');
  bus.emit('game:startFailed', {
    code: 'CURRENT_START_FAILURE', stage: 'authored-library', retryable: true,
    transitionGeneration: currentAttempt.generation,
  });
  assert.equal(recoveryGuard.isCurrent(currentAttempt), false,
    'a current failure must still cancel its launch');
  bus.emit('game:retryStart', {});
  assert.equal(replays, 1, 'a current failure must still arm Retry');
  installRecovery();
}
assert.match(
  main,
  // 2026-09-30 1c762988d (perf wave 4 restore guards) grew the helper body: it now inherits an
  // early-continue physics prep into the payload before delegating. The contract it must keep is
  // the same-authored-visual-gate delegation with state/bus/registry/runTransitionGuard intact.
  /helpers\.finalizeLoadedGame\s*=\s*\(payload\)\s*=>\s*\{[\s\S]{0,300}?finalizeLoadedGame\(\s*state,\s*bus,\s*registry,\s*runTransitionGuard,\s*\{[\s\S]{0,300}?\}\s*,?\s*\);/,
  'Browser/Electron save-load must use the same authored visual gate before returning to flight'
);
assert.match(
  main,
  /async function finalizeLoadedGame[\s\S]*waitForAuthoredPartLibrary[\s\S]*waitForInitialAuthoredVisuals[\s\S]*enterFlightMode/,
  'Loaded games must wait for release-authored assets and live authored visuals before entering flight'
);
assert.match(
  main,
  /catch \(error\)[\s\S]*failGameStart\([^;]+;[\s\S]*throw error;/,
  'Loaded visual-gate failures must surface to the player and rethrow so save can release its source'
);

const indexHtml = read('index.html');
assert.doesNotMatch(
  indexHtml,
  /setInterval\([\s\S]*location\.reload|\/__dev_freshness[\s\S]*location\.reload/,
  'Browser dev page must not auto-reload the game while agents are editing files'
);

const bundle = read('scripts/build-bundle.mjs');
assert.doesNotMatch(bundle, /\?prod=1/, 'Bundle policy must not refer to prod query flags');
assert.match(bundle, /await copyReleaseRuntimeTrees\(\{\s*root:\s*ROOT,\s*webRoot:\s*OUT\s*\}\)/,
  'Production bundle must invoke the deterministic release projection against the staging output');
assert.match(bundle, /acquireReleaseBuildLock\(\{\s*projectRoot:\s*ROOT,\s*buildRoot:\s*join\(ROOT, 'build'\)\s*\}\)/,
  'Production bundle must serialize the complete staged-build and publication transaction');
assert.match(bundle, /else\s+await\s+runLockedBuild\(\);/,
  'Production bundle entrypoint must execute through the serialized build transaction');
assert.match(bundle, /assertReleasePathSafe\(\{\s*root:\s*ROOT,\s*path:\s*actual,[\s\S]*?await rm\(actual/,
  'Production bundle must reject a symlinked build path before recursive staging cleanup');
assert.match(
  bundle,
  /await runNodeGate\('scripts\/check-render-package-instance-plan\.mjs', \[\s*'--package-dir',\s*join\(OUT, 'assets', 'ships', 'release', 'render-packages'\),\s*\]\)/,
  'Production bundle must validate the exact copied package plans/runtime tables before publication',
);
assert.match(bundle, /await validateReleaseBuildReceipt\(\{[\s\S]*webRoot:\s*OUT,[\s\S]*receipt:\s*releaseReceipt/,
  'Production bundle must validate its projected receipt before publishing build/web');
assert.ok(
  bundle.indexOf('const releaseValidation = await validateReleaseBuildReceipt')
    < bundle.indexOf('await publishOutputDir()'),
  'Production bundle must revalidate the exact staged output before its atomic publish',
);
assert.match(bundle, /writeReleaseBuildReceipt/, 'Production bundle must emit a deterministic hash-bound receipt');
assert.match(bundle, /__SPACEFACE_PRODUCTION__:\s*'true'/,
  'Production bundle must compile out public debug routes instead of relying on a launcher query flag');
assert.match(bundle, /__SPACEFACE_DEV__:\s*'false'/, 'Production bundle must disable the shared development flag');
assert.match(bundle, /dropLabels:\s*\['SF_DEBUG_ONLY'\]/,
  'Production bundle must remove labeled public debug statements and their dynamic imports');
assert.doesNotMatch(bundle, /copyDir\(join\(ROOT, 'assets', 'ships'\)/,
  'Production bundle must not ship Blender sources/evidence by copying the entire ship authoring tree');

const packageFiles = (((packageJson || {}).build || {}).files || []).map(normalizeRel);
for (const assetRoot of ['assets/cinematics', 'assets/ui', 'assets/ships']) {
  assert.ok(!isPackagedRoot(assetRoot, packageFiles),
    `Electron package must not duplicate ${assetRoot}/** outside the canonical build/web payload`);
}
assert.ok(isPackagedRoot('build/web', packageFiles), 'Electron package files must include the canonical build/web payload');

const { settings: { gameplay } } = createGameState(1);
assert.equal(gameplay.physicsBackend, 'rapier-dynamic', 'Default game state must boot canonical physics');
assert.equal(gameplay.aiBackend, 'sg06-tactical', 'Default game state must boot canonical AI');

const settingsScreen = read('src/ui/screens/settings.js');
for (const label of ['Physics backend', 'Flight controller', 'AI backend']) {
  assert.doesNotMatch(settingsScreen, new RegExp(label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')), `Settings must not expose player-facing ${label} runtime forks`);
}
for (const option of ['Custom Controller (legacy)', 'Legacy FSM', 'Rapier Observer']) {
  assert.doesNotMatch(settingsScreen, new RegExp(option.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')), `Settings must not expose ${option} as a normal play option`);
}

const saveSystem = read('src/save/saveSystem.js') + read('src/save/sanitize.js');
assert.match(
  saveSystem,
  /s\.gameplay\.physicsBackend\s*=\s*DEFAULT_PHYSICS_BACKEND;\s*s\.gameplay\.aiBackend\s*=\s*DEFAULT_AI_BACKEND;/s,
  'Save restore must canonicalize backend fields instead of preserving launcher/player forks'
);
assert.match(
  saveSystem,
  /flightAdmissionPending:\s*(?:admitting\s*&&\s*\(\s*)?!!finalizeLoadedGame\s*\|\|\s*this\.helpers\?\.deferFlightAdmission\s*===\s*true/s,
  'Save restore must derive flight admission from the authored visual finalizer'
);
assert.match(
  saveSystem,
  /state\.mode\s*=\s*flightAdmissionPending\s*\?\s*'loading'\s*:\s*'flight';/s,
  'Save restore must stay in loading while authored visual admission is pending'
);
assert.match(
  saveSystem,
  /finalizerResult\s*=\s*finalizeLoadedGame\(finalizerPayload\)/s,
  'Save restore must invoke the authored visual finalizer before releasing its loading gate'
);
assert.match(saveSystem, /save:restore:\$\{this\._restoreSequence\}/,
  'Each save restore must own a unique time-effects source');
const { save: saveOwner } = await import('../src/save/saveSystem.js');
const transitionQueue = Object.create(saveOwner);
const transitionCalls = [];
const firstTransition = () => transitionCalls.push('first');
const secondTransition = () => transitionCalls.push('second');
transitionQueue._restoring = false;
assert.equal(transitionQueue.deferRunTransition(firstTransition), false,
  'Callers must be free to start a route outside a restore');
transitionQueue._restoring = true;
assert.equal(transitionQueue.deferRunTransition(firstTransition, () => transitionCalls.push('first superseded')), true);
assert.equal(transitionQueue.deferRunTransition(secondTransition), true);
assert.deepEqual(transitionCalls, ['first superseded'], 'Only the displaced request should be cancelled while restoring');
transitionQueue._takePendingRunTransition()();
assert.deepEqual(transitionCalls, ['first superseded', 'second'], 'Only the latest deferred route may start');
assert.equal(transitionQueue._takePendingRunTransition(), null, 'Draining consumes the deferred route');
const restoreEntry = saveSystem.indexOf('_restore(data, slot, options = {})');
const nestedRestoreGuard = saveSystem.indexOf('if (this._restoring)', restoreEntry);
const loadTokenReservation = saveSystem.indexOf('beginLoadedGameTransition', restoreEntry);
assert.ok(restoreEntry >= 0 && nestedRestoreGuard > restoreEntry && nestedRestoreGuard < loadTokenReservation,
  'Nested restore must queue before reserving a token, emitting lifecycle events, or mutating state');
assert.match(saveSystem, /this\.bus\.emit\('save:restoring'/,
  'Validated destructive restore must announce its transient reset boundary');
assert.ok(
  saveSystem.indexOf('beginLoadedGameTransition') < saveSystem.indexOf("this.bus.emit('save:restoring'"),
  'Save restore must reserve its transition token before save:restoring can start a newer route',
);
assert.match(saveSystem, /transitionToken\s*\?\s*\{\s*slot,\s*transitionToken\s*\}\s*:\s*\{\s*slot\s*\}/,
  'Save restore must carry its reserved token into the authored-visual finalizer');
assert.ok(
  /const pendingRunTransition\s*=\s*this\._takePendingRunTransition\(\);[\s\S]*this\._restoring\s*=\s*false;[\s\S]*pendingRunTransition\(\)/.test(saveSystem),
  'Save restore must release synchronous ownership before draining exactly the latest route',
);
assert.match(
  saveSystem,
  /this\.bus\.emit\('save:loaded',\s*\{\s*slot,\s*visualGatePending:\s*flightAdmissionPending,/s,
  'save:loaded must expose whether playable flight is waiting on authored visual readiness'
);

const timeScaleWriters = auditTimeScaleWriters(ROOT);
assert.deepEqual(timeScaleWriters, [],
  `Only core/timeEffects.js may mutate timeScale:\n${formatTimeScaleFindings(timeScaleWriters)}`);

console.log('Launch policy OK: one player URL, one shared server module (browser + Electron), stable Electron save origin, release-authored default assets, canonical runtime backends, no prod query fork.');

function isPackagedRoot(root, patterns) {
  const relRoot = normalizeRel(root);
  return patterns.some((pattern) => {
    const p = normalizeRel(pattern);
    if (p === 'assets/**' || p === 'assets/**/*' || p === `${relRoot}/**` || p === `${relRoot}/**/*`) return true;
    if (p.endsWith('/**') && relRoot.startsWith(`${p.slice(0, -3)}/`)) return true;
    if (p.endsWith('/**/*') && relRoot.startsWith(`${p.slice(0, -5)}/`)) return true;
    return false;
  });
}

function normalizeRel(path) {
  return String(path || '').replace(/\\/g, '/').replace(/^\.\//, '');
}
