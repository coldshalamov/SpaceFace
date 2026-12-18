// One owner-to-test selection for builders and the landing gate.
//
// One table owns every case: which changed paths select it, its risk, whether it is a
// boot-only release journey, and which CLI tier(s) contain it. agent-loop plan,
// finishFactory packets, the gate cases stage and the test:fast/route/reference CLI
// all read this module. There is no second lookup or tier manifest.
import { execFile, spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const TIER_NAMES = Object.freeze(['fast', 'route', 'reference']);
export const RISK_LEVELS = Object.freeze(['low', 'normal', 'high']);
const RISK_RANK = Object.freeze({ low: 0, normal: 1, high: 2 });
const MODULE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

const FAST_TIER = [
  { entry: 'test/event-bus-contract.test.mjs', owners: ['simulation'], risk: 'high' },
  { entry: 'test/ship-stats.test.mjs', owners: ['simulation','content'], risk: 'high' },
  { entry: 'test/pause-save-line.test.mjs', owners: ['save','ui'], risk: 'normal' },
  { entry: 'test/pause-freezes-ship-presentation.test.mjs', owners: ['renderer','ui'], risk: 'normal' },
  { entry: 'test/pause-ship-fit.test.mjs', owners: ['renderer','ui'], risk: 'normal' },
  { entry: 'test/new-game-embark-present.test.mjs', owners: ['save','input','ui'], risk: 'normal' },
  { entry: 'test/new-game-seed-input.test.mjs', owners: ['save','input'], risk: 'high' },
  { entry: 'test/title-continue-failure.test.mjs', owners: ['save','ui'], risk: 'high' },
  { entry: 'test/save-restore-atomicity.test.mjs', owners: ['save'], risk: 'high' },
  { entry: 'test/save-import-bounds.test.mjs', owners: ['save'], risk: 'high' },
  { entry: 'test/settings-slider-persistence.test.mjs', owners: ['input','ui','save'], risk: 'normal' },
  { entry: 'test/station-services.test.mjs', owners: ['station','economy'], risk: 'normal' },
  { entry: 'test/station-tabs-truthful.test.mjs', owners: ['station','ui'], risk: 'normal' },
  { entry: 'test/shipworks-dock-route.test.mjs', owners: ['station','travel'], risk: 'normal' },
  { entry: 'test/shipworks-fit-from-hold.test.mjs', owners: ['station','ui','renderer'], risk: 'normal' },
  { entry: 'test/shipworks-worker-fit.test.mjs', owners: ['station','simulation'], risk: 'normal' },
  { entry: 'test/swarm-round-boundary.test.mjs', owners: ['swarm','simulation'], risk: 'normal' },
  { entry: 'test/swarm-arena-hazards.test.mjs', owners: ['swarm','combat'], risk: 'normal' },
  { entry: 'test/swarm-first-throw-contact.test.mjs', owners: ['swarm','combat','simulation'], risk: 'high' },
  { entry: 'test/swarm-bank.test.mjs', owners: ['swarm','economy'], risk: 'normal' },
  { entry: 'test/swarm-ladder.test.mjs', owners: ['swarm','economy'], risk: 'normal' },
  { entry: 'test/swarm-playable-round.test.mjs', owners: ['swarm','simulation'], risk: 'high' },
  { entry: 'test/sector-geography.test.mjs', owners: ['world','travel'], risk: 'normal' },
  { entry: 'test/sector-membership-index.test.mjs', owners: ['world','travel'], risk: 'normal' },
  { entry: 'test/travel-drive.test.mjs', owners: ['travel','simulation','input'], risk: 'high' },
  { entry: 'test/travel-lanes.test.mjs', owners: ['travel','world'], risk: 'normal' },
  { entry: 'test/travel-latch.test.mjs', owners: ['travel','simulation','input'], risk: 'high' },
  { entry: 'test/travel-arrival-presentation.test.mjs', owners: ['travel','renderer'], risk: 'normal' },
  { entry: 'test/trade-settlement-invariants.test.mjs', owners: ['economy','save'], risk: 'high' },
  { entry: 'test/shield-restored-event.test.mjs', owners: ['combat','simulation'], risk: 'high' },
  { entry: 'test/ui-control-labels.test.mjs', owners: ['ui','input'], risk: 'normal' },
  { entry: 'test/ui-gamepad-slider-select-nav.test.mjs', owners: ['ui','input','renderer'], risk: 'normal' },
  { entry: 'test/ui-grammar-matrix.test.mjs', owners: ['ui','renderer'], risk: 'normal' },
  { entry: 'test/player-counts.test.mjs', owners: ['ui'], risk: 'normal' },
  { entry: 'test/player-money-format.test.mjs', owners: ['ui','economy'], risk: 'normal' },
  { entry: 'test/player-raw-ids.test.mjs', owners: ['ui','content'], risk: 'normal' },
  { entry: 'test/defined-content-census.test.mjs', owners: ['content','world'], risk: 'normal' },
  { entry: 'test/ovh-07-line-heads-and-orbit-fire.test.mjs', owners: ['combat','simulation'], risk: 'high' },
  { entry: 'test/ovh-02-all-arena-floor-shops.test.mjs', owners: ['world','content'], risk: 'normal' },
  { entry: 'test/ovh-12-08-automation-and-rock-cue.test.mjs', owners: ['content','world'], risk: 'normal' },
  { entry: 'test/inference-plants-batch6.test.mjs', owners: ['content','world'], risk: 'normal' },
  { entry: 'test/ui-panel-frame-contract.test.mjs', owners: ['ui','renderer'], risk: 'normal' },
  { entry: 'test/boss-armor-plates.test.mjs', owners: ['combat','simulation'], risk: 'high' },
  { entry: 'test/adventure-arena-sites.test.mjs', owners: ['world','content','travel'], risk: 'normal' },
  { entry: 'test/ledger-a12-c26-fixes.test.mjs', owners: ['content','economy'], risk: 'normal' },
  { entry: 'test/inference-plants-batch9.test.mjs', owners: ['content','world'], risk: 'normal' },
  { entry: 'test/inference-plants-batch10.test.mjs', owners: ['content','world'], risk: 'normal' },
  { entry: 'test/inference-plants-batch11.test.mjs', owners: ['content','world'], risk: 'normal' },
  { entry: 'test/inference-plants-batch12.test.mjs', owners: ['content','world'], risk: 'normal' },
  { entry: 'test/inference-plants-batch13.test.mjs', owners: ['content','world'], risk: 'normal' },
  { entry: 'test/inference-plants-batch14.test.mjs', owners: ['content','world'], risk: 'normal' },
  { entry: 'test/weapon-clips.test.mjs', owners: ['combat','simulation'], risk: 'high' },
  { entry: 'test/source-slice-eval-guard.test.mjs', owners: ['harness'], risk: 'low' },
  { entry: 'test/reference-append-only-safety.test.mjs', owners: ['harness'], risk: 'normal' },
  { entry: 'test/all-sectors-and-races-c24-c25.test.mjs', owners: ['world','travel'], risk: 'normal' },
  { entry: 'test/ovh-14-stage-killers-and-tumbler-heist.test.mjs', owners: ['content','world'], risk: 'normal' },
  { entry: 'test/town-jobs-heists-part1.test.mjs', owners: ['content','station'], risk: 'normal' },
  { entry: 'test/town-jobs-heists-part2.test.mjs', owners: ['content','station'], risk: 'normal' },
  { entry: 'test/pkg1-combat-feel-readability.test.mjs', owners: ['combat','renderer','ui'], risk: 'normal' },
  { entry: 'test/pkg2-adventure-first-hour.test.mjs', owners: ['content','world','travel'], risk: 'normal' },
  { entry: 'test/pkg3-swarm-shop-tree-pacing.test.mjs', owners: ['swarm','economy','ui'], risk: 'normal' },
  { entry: 'test/pkg4-adventure-progression-economy.test.mjs', owners: ['economy','content','ui'], risk: 'normal' },
  { entry: 'test/pkg5-polish-focus-audio.test.mjs', owners: ['ui','audio','input','renderer'], risk: 'normal' },
  { entry: 'test/ws1-combat-feel-polish.test.mjs', owners: ['combat','renderer','ui'], risk: 'normal' },
  { entry: 'test/ws2-adventure-senses-visible.test.mjs', owners: ['world','renderer','ui'], risk: 'normal' },
  { entry: 'test/ws3-swarm-shop-window-polish.test.mjs', owners: ['swarm','ui'], risk: 'normal' },
  { entry: 'test/ws4-adventure-discovery-receipts.test.mjs', owners: ['content','world','ui'], risk: 'normal' },
  { entry: 'test/ws5-combat-juice-audio-hud.test.mjs', owners: ['combat','audio','ui','renderer'], risk: 'normal' },
  { entry: 'test/wsa-heat-and-killfeed.test.mjs', owners: ['combat','ui','renderer'], risk: 'normal' },
  { entry: 'test/wsb-feel-responsiveness-pack.test.mjs', owners: ['input','ui','combat','simulation'], risk: 'normal' },
  { entry: 'test/wsd-swarm-arena-stages-and-bosses.test.mjs', owners: ['swarm','combat'], risk: 'normal' },
  { entry: 'test/wse-progression-unification-and-work-branches.test.mjs', owners: ['economy','content','world'], risk: 'normal' },
  { entry: 'test/wsf-customs-ladder-and-mining-mastery.test.mjs', owners: ['content','economy','station'], risk: 'normal' },
  { entry: 'npm run -s check:arch', owners: ['harness'], risk: 'normal', focus: false },
  { entry: 'test/no-new-off-switches.test.mjs', owners: ['harness'], risk: 'normal' },
  { entry: 'test/lane-reply-binary-vitals.test.mjs', owners: ['transport'], risk: 'high' },
  { entry: 'test/sim-gameplay-fact-channel.test.mjs', owners: ['transport'], risk: 'high' },
];

// The exact CI browser-group test files from the route tier, one case per file,
// so shared files deduplicate instead of running twice under two spellings.
const ROUTE_BROWSER_GROUP = [
  'test/opening-loading-admission.test.mjs',
  'test/opening-loading-entry-lifetime.test.mjs',
  'test/opening-gpu-admission.test.mjs',
  'test/opening-gpu-admission-submit.test.mjs',
  'test/opening-first-draw-observation.test.mjs',
  'test/sim-worker-local-clock.test.mjs',
  'test/sim-lane-stall-confirmation.test.mjs',
  'test/sim-lane-dom-interruptions.test.mjs',
  'test/continue-gpu-handover.test.mjs',
  'test/ui-screen-registration-lifecycle.test.mjs',
  'test/onboarding-roster-warm-scope.test.mjs',
  'test/feel-damage-player-involvement.test.mjs',
  'test/shipworks-fit-from-hold.test.mjs',
  'test/agent-loop.test.mjs',
  'test/source-baseline-closure.test.mjs',
  'test/source-overlay-server.test.mjs',
  'test/load-finalizer-bounded-waits.test.mjs',
  'test/weapon-clips.test.mjs',
  'test/renderer-owner-lifetime.test.mjs',
  'test/probe-main-thread-profile.test.mjs',
  'test/presented-canvas-content.test.mjs',
  'test/domain-mirror-profile.test.mjs',
  'test/domain-market-live-projection.test.mjs',
  'test/domain-differ-node-lifecycle.test.mjs',
  'test/mission-board-worker-publication.test.mjs',
  'test/mission-handoff-diagnostics.test.mjs',
  'test/shared-player-store-write-queue.test.mjs',
  'test/racing-hud-crucible-gate.test.mjs',
  'test/release-soak-evidence-contract.test.mjs',
  'test/browser-issues.test.mjs',
  'test/flight-footage.test.mjs',
  'test/flight-footage-webcodecs.test.mjs',
  'test/flight-footage-presented-canvas.test.mjs',
  'test/flight-footage-opening-delay.test.mjs',
  'test/flight-footage-viewer-lifecycle.test.mjs',
  'test/next-wave-nxi-098.test.mjs',
  'test/domain-combat-trace-watermark.test.mjs',
  'test/inference-pause-last-hit.test.mjs',
  'test/heap-snapshot-capture.test.mjs',
  'test/heap-snapshot-stream-loader.test.mjs',
  'test/ledger-tape-yield.test.mjs',
  'test/activity-runtime.test.mjs',
  'test/activity-classification.test.mjs',
  'test/rigid-opaque-batch-policy.test.mjs',
  'test/rigid-opaque-batch.test.mjs',
  'test/authored-live-probe-contract.test.mjs',
  'test/playwright-electron-startup-waiters.test.mjs',
  'test/tactical-ai-quiet-latch.test.mjs',
  'test/worker-api-bridge.test.mjs',
  'test/save-shared-continuation.test.mjs',
  'test/inf-092-mirror-status.test.mjs',
  'test/asteroid-site-drawers.test.mjs',
  'test/crucible-run-state.test.mjs',
  'test/crucible-results.test.mjs',
  'test/career-origin-first-contracts.test.mjs',
  'test/compile-present-slice.test.mjs',
  'test/save-slot-discovery.test.mjs',
  'test/title-continue-failure.test.mjs',
  'test/mobile-probe-startup.test.mjs',
  'test/render-package-slow-network.test.mjs',
  'test/mobile-draw-error-observer.test.mjs',
  'test/mobile-camera-witness.test.mjs',
  'test/worker-paused-save-completion.test.mjs',
  'test/worker-continue-finalizer.test.mjs',
  'test/new-game-embark-present.test.mjs',
  'test/ui-hot-frame-work.test.mjs',
  'test/shared-player-store-capability.test.mjs',
  'test/release-publish-retry.test.mjs',
  'test/vercel-deployment-branches.test.mjs',
  'test/vercel-release-base.test.mjs',
  'test/authored-assets-cdp-lifecycle.test.mjs',
  'test/bloom-contrast-lut.test.mjs',
  'test/ceres-reentry-residency.test.mjs',
  'test/player-truth-shader-pose.test.mjs',
  'test/player-truth-body-occlusion.test.mjs',
  'test/player-truth-fresh-target-chain.test.mjs',
  'test/bloom-unready-draw-guard.test.mjs',
  'test/planet-detail-library.test.mjs',
  'test/player-truth-radar-pursuit.test.mjs',
  'test/player-truth-native-steering.test.mjs',
  'test/weapon-ribbon-invariants.test.mjs',
  'test/rigid-opaque-ashline-retro-cohort.test.mjs',
  'test/rigid-motion-batch-ownership.test.mjs',
  'test/startup-failure-diagnostics.test.mjs',
  'test/opening-final-composition-window.test.mjs',
  'test/47a-camera-diagnostic.test.mjs'
];

const ROUTE_TIER = [
  'node scripts/check-depth-program-k1-ui-runtime.mjs',
  'npm run check:title-continue-runtime',
  'node scripts/check-new-game-layout.mjs --headless',
  'npm run check:confirm-dialog',
  'npm run check:bar:mission-readiness',
  'npm run check:station-egress',
  'npm run check:station-tabs',
  'node scripts/check-mission-accept-handoff-runtime.mjs',
  'npm run check:mission-cargo-loading',
  'npm run check:first-15-runtime',
  'npm run check:market-first-loop',
  'node scripts/check-trail-streak-instancing-webgl.mjs',
  'npm run check:47a:live-cold-open',
  'node scripts/probe-flight-visual.mjs --clean-runs 5 --strict-warnings --no-write',
  'npm run check:shader-compile',
  'npm run check:assets:live',
  'node scripts/probe-ship-visual-stability.mjs',
  'npm run check:lab-chromium-parity',
  'test/check-retail-boot.test.mjs',
  'test/real-path-boot.test.mjs',
  'test/boot-startup-failure.test.mjs',
  'test/loading-boot-resilience.test.mjs',
  'test/playable-flight-readiness.test.mjs',
  'test/alpha-live-baseline-route-contract.test.mjs',
  'test/alpha-live-baseline-electron-contract.test.mjs',
  'test/playwright-csp-polling.test.mjs',
  'test/playwright-electron-startup-waiters.test.mjs',
  'test/h1-electron-e2e.test.mjs',
  'test/electron-shell-lifecycle.test.mjs',
  'test/electron-launcher-reliability.test.mjs',
  'test/electron-packaged-startup-contract.test.mjs',
  'test/startup-route-cancellation.test.mjs',
  'test/probe-continue-route.test.mjs',
  'test/world-site-public-route-contract.test.mjs',
  'test/professional-travel-public-route-contract.test.mjs',
  'test/m4-living-galaxy-player-route-contract.test.mjs',
  'test/station-walk-route-coverage.test.mjs',
  'test/plants-wiring.test.mjs',
  'test/plants-world-reacts-core.test.mjs',
  'test/plants-world-reacts-life.test.mjs',
  'test/plants-chance-meetings.test.mjs',
  'test/plants-pit.test.mjs',
  'test/plants-yard-secrets.test.mjs',
  'test/plants-outposts-1.test.mjs',
  'test/plants-outposts-2.test.mjs',
  'test/plants-street-life-1.test.mjs',
  'test/plants-street-life-2.test.mjs',
  'test/plants-radio.test.mjs',
  'test/mercies-world.test.mjs',
  'test/mercies-street.test.mjs',
  'test/mercies-chance.test.mjs',
  'test/mercies-outposts.test.mjs',
  'test/mercies-pit.test.mjs',
  'test/mercies-yard-secrets.test.mjs',
  'test/mercies-radio.test.mjs',
  'npm run check:playable',
  'node scripts/ui-bench.mjs --shot=station,station-dock,station-hub,station-market,station-shipworks,rig-adventure,station-shipworks-fit,station-shipworks-impound,station-shipworks-ransom,station-industry,station-contracts,station-contracts-routine,station-contracts-first-dock,station-contracts-episode,station-contracts-episode-sluice,station-hub-first-dock,station-factions,station-bar,station-bar-coreborn,station-bar-beltborn,station-bar-story-buyer,station-factions-treaty,station-ledger,station-law-desk --viewports=960x540,1920x1080 --walk'
];

const REFERENCE_TIER = [
  { entry: 'npm run check:sim', owners: ['simulation'], risk: 'high' },
  { entry: 'npm run check:sim:compare', owners: ['simulation'], risk: 'high' },
  { entry: 'npm run check:sim:v3', owners: ['simulation'], risk: 'high' },
  { entry: 'npm run check:47a:tactics', owners: ['simulation','combat'], risk: 'high' },
  { entry: 'npm run check:47a:live-branch', owners: ['simulation','combat'], risk: 'high' },
  { entry: 'npm run check:47a:live-cold-open', owners: ['simulation','journey'], risk: 'high' },
  { entry: 'npm run check:47a:counterplay', owners: ['simulation','combat'], risk: 'high' },
  { entry: 'npm run check:47a:death-retry', owners: ['simulation','combat'], risk: 'high' },
  { entry: 'npm run check:47a:visuals', owners: ['simulation','combat'], risk: 'high' },
  { entry: 'npm run check:47a:spindle', owners: ['simulation','combat'], risk: 'high' },
  { entry: 'npm run check:47a:scavenger-threat', owners: ['simulation','combat'], risk: 'high' },
  { entry: 'npm run check:47a:debris-sling', owners: ['simulation','combat'], risk: 'high' },
  { entry: 'npm run check:47a:recovery-contested', owners: ['simulation','combat'], risk: 'high' },
  { entry: 'npm run check:47a:civilian-priority', owners: ['simulation','combat'], risk: 'high' },
  { entry: 'npm run check:47a:physical-branches', owners: ['simulation','combat'], risk: 'high' },
  { entry: 'npm run check:replay', owners: ['simulation'], risk: 'high' },
  { entry: 'npm run check:save-schema', owners: ['save'], risk: 'high' },
  { entry: 'npm run check:save-fuzz', owners: ['save'], risk: 'high' },
  { entry: 'npm run check:baseline', owners: ['harness'], risk: 'high' },
  { entry: 'npm run sf -- validate test/47a.inputs.json test/47a.telemetry.expected.json src/data/scenarios/47a.scenario.json', owners: ['simulation'], risk: 'high' },
  { entry: 'node --test test/determinism-smoke-120-ticks.test.mjs', owners: ['simulation'], risk: 'high', focus: true },
  { entry: 'node --test test/hazard-totem-floor-law.test.mjs', owners: ['simulation'], risk: 'high' },
];

const DOCS_CASE = { entry: 'git diff --check', owners: ['docs'], risk: 'low', focus: true };

function normalizePath(value) {
  return String(value || '').replaceAll('\\', '/').replace(/^\.\//, '');
}

function parseEntry(raw) {
  const text = String(raw).trim();
  if (/^test\/[^\s]+\.(?:test|spec)\.[cm]?js$/i.test(text)) {
    return { path: text, command: `node --test ${text}`, kind: 'node-test' };
  }
  if (text.startsWith('node --test') || text.startsWith('node --test=')) {
    const tokens = text.match(/(?:[^\s"']+|"[^"]*"|'[^']*')+/g) || [];
    const paths = tokens.slice(2).filter((token) => !token.startsWith('-') && !token.includes('='));
    if (paths.length === 1 && /\.(?:test|spec)\.[cm]?js$/i.test(paths[0])) {
      return { path: paths[0], command: text, kind: 'node-test' };
    }
    return { command: text, kind: 'node' };
  }
  if (text.startsWith('npm ')) return { command: text, kind: 'npm' };
  if (text.startsWith('node ')) return { command: text, kind: 'node' };
  if (text.startsWith('git ')) return { command: text, kind: 'git' };
  return { command: text, kind: 'command' };
}

function buildCases() {
  const raw = [];
  for (const item of FAST_TIER) {
    const parsed = parseEntry(item.entry);
    raw.push({ ...parsed, tiers: ['fast'], owners: item.owners, risk: item.risk,
      focus: item.focus !== undefined ? item.focus : true, boot: false });
  }
  for (const entry of ROUTE_BROWSER_GROUP) {
    const parsed = parseEntry(entry);
    raw.push({ ...parsed, tiers: ['route'], owners: ['journey'], risk: 'high', focus: false, boot: true });
  }
  for (const entry of ROUTE_TIER) {
    const parsed = parseEntry(entry);
    raw.push({ ...parsed, tiers: ['route'], owners: ['journey'], risk: 'high', focus: false, boot: true });
  }
  for (const item of REFERENCE_TIER) {
    const parsed = parseEntry(item.entry);
    raw.push({ ...parsed, tiers: ['reference'], owners: item.owners, risk: item.risk,
      focus: item.focus === true, boot: false });
  }
  const docs = parseEntry(DOCS_CASE.entry);
  raw.push({ ...docs, tiers: [], owners: DOCS_CASE.owners, risk: DOCS_CASE.risk,
    focus: DOCS_CASE.focus, boot: false });

  const byKey = new Map();
  for (const item of raw) {
    const key = item.path ? `path:${item.path}` : `command:${item.command}`;
    let current = byKey.get(key);
    if (!current) {
      current = { id: item.path || item.command, command: item.command, kind: item.kind,
        path: item.path || null, tiers: [], owners: [], risk: item.risk,
        focus: false, boot: false, _boot: false };
      byKey.set(key, current);
    }
    for (const tier of item.tiers) if (!current.tiers.includes(tier)) current.tiers.push(tier);
    for (const owner of item.owners) if (!current.owners.includes(owner)) current.owners.push(owner);
    if (RISK_RANK[item.risk] > RISK_RANK[current.risk]) current.risk = item.risk;
    current.focus = current.focus || item.focus;
    current._boot = current._boot || item.boot;
  }
  return Object.freeze([...byKey.values()].map((entry) => {
    const tiers = TIER_NAMES.filter((tier) => entry.tiers.includes(tier));
    // A file in the fast tier is proven headless; a route-only journey stays isolated.
    const boot = tiers.includes('fast') ? false : entry._boot;
    delete entry._boot;
    entry.tiers = Object.freeze(tiers);
    entry.owners = Object.freeze([...entry.owners].sort());
    entry.tier = tiers[0] || null;
    entry.boot = boot;
    return Object.freeze(entry);
  }));
}

export const OWNER_CASES = buildCases();
export const ownerCases = OWNER_CASES;

// Ownership is a curated table, not a guess from imports. A path may have several owners.
// Transport is exact-path only (normalized): the lean worker lane files below.
const TRANSPORT_PATHS = new Set([
  'src/core/leanTransport.js',
  'src/core/leanTurnPublish.js',
  'src/core/simGameplayFactChannel.js',
  'src/core/simEventRing.js',
]);
const OWNER_RULES = Object.freeze([
  { id: 'docs', match: (f) => /^(docs\/|design\/)|\.(md|txt)$/.test(f) },
  { id: 'renderer', match: (f) => /^(src\/render\/|styles\/|src\/presentation\/|src\/ui\/|tools\/ui-bench|scripts\/ui-bench)/.test(f)
    || /^src\/.*(?:render|presentation|canvas|vfx|hud|camera)[^/]*\.js$/i.test(f) },
  { id: 'input', match: (f) => /^src\/input\//.test(f)
    || /^src\/.*(?:input|bindings|gamepad|pointer|controls)[^/]*\.js$/i.test(f) },
  { id: 'simulation', match: (f) => /^(src\/(?:sim|testing|ai|combat|systems)\/|src\/core\/(?:sim|authoritativeSimStep|flight|wholeSim))/.test(f)
    || (/^src\//.test(f) && /flight|massline|tether|physics|combat|weapons|sim/i.test(f)) },
  { id: 'ui', match: (f) => /^(src\/ui\/|styles\/|tools\/ui-bench|scripts\/ui-bench)/.test(f) },
  { id: 'save', match: (f) => /^src\/save\//.test(f) || /^src\/.*save[^/]*\.js$/i.test(f) },
  { id: 'station', match: (f) => /^src\/.*(?:station|shipworks|dock|berth|hangar)[^/]*\.js$/i.test(f) },
  { id: 'travel', match: (f) => /^src\/.*(?:travel|sector|jump|arrival|lane)[^/]*\.js$/i.test(f) },
  { id: 'combat', match: (f) => /^src\//.test(f) && /combat|weapon|projectile|tether|massline|shield|damage|boss/i.test(f) },
  { id: 'swarm', match: (f) => /^src\/.*swarm[^/]*\.js$/i.test(f) },
  { id: 'world', match: (f) => /^src\/world\//.test(f) || /^src\/.*(?:sector|arena|site)[^/]*\.js$/i.test(f) },
  { id: 'content', match: (f) => /^src\/systems\/plants\//.test(f)
    || /^src\/.*(?:content|plant|mission|contract|job)[^/]*\.js$/i.test(f) },
  { id: 'economy', match: (f) => /^src\/economy\//.test(f)
    || /^src\/.*(?:economy|market|trade|ledger|money|price)[^/]*\.js$/i.test(f) },
  { id: 'audio', match: (f) => /^src\/audio\//.test(f)
    || /^src\/.*(?:audio|sound|music|voice|sfx)[^/]*\.js$/i.test(f) },
  { id: 'harness', match: (f) => /^(scripts\/|test\/|tools\/)/.test(f) },
  { id: 'transport', match: (f) => TRANSPORT_PATHS.has(f) },
  { id: 'wiring', match: (f) => /^(src\/runtime\/|src\/core\/|electron\/)|(^|\/)(main|boot|loop)\.[cm]?js$|^assets\//.test(f) },
  // Boot-only release journeys are isolated in the route tier; no source path selects them.
  { id: 'journey', match: () => false },
]);

export function ownersForFile(file) {
  const normalized = normalizePath(file);
  return OWNER_RULES.filter((rule) => rule.match(normalized)).map((rule) => rule.id).sort();
}

function maxRisk(cases) {
  let risk = null;
  for (const item of cases) {
    if (!risk || RISK_RANK[item.risk] > RISK_RANK[risk]) risk = item.risk;
  }
  return risk;
}

export function selectOwnerCases(paths, { includeBoot = false } = {}) {
  const list = Array.isArray(paths) ? paths : paths ? [paths] : [];
  const files = [...new Set(list.map(normalizePath).filter(Boolean))].sort();
  const ownerSet = new Set();
  const unmapped = [];
  for (const file of files) {
    const owners = ownersForFile(file);
    if (!owners.length) { unmapped.push(file); continue; }
    for (const owner of owners) ownerSet.add(owner);
  }
  const matched = OWNER_CASES.filter((item) =>
    (includeBoot ? (item.focus || item.boot) : item.focus)
    && (includeBoot || !item.boot)
    && item.owners.some((owner) => ownerSet.has(owner)));
  const seen = new Set();
  const cases = [];
  for (const item of matched) {
    if (seen.has(item.id)) continue;
    seen.add(item.id);
    cases.push(item);
  }
  cases.sort((left, right) => (left.command < right.command ? -1 : left.command > right.command ? 1 : 0));
  return {
    schema: 'spaceface.ownerCasesSelection.v1',
    nonPromoting: true,
    files,
    owners: [...ownerSet].sort(),
    cases,
    tests: [...new Set(cases.filter((item) => item.path).map((item) => item.path))],
    commands: cases.map((item) => item.command),
    bootOnly: [],
    risk: maxRisk(cases),
    gameBoots: 0,
    unmapped,
    note: 'Owner-case selection only. No tests ran; no integration or player-acceptance claim.',
  };
}

export const casesForFiles = selectOwnerCases;

export function tierCases(tier) {
  if (tier === 'all') return OWNER_CASES.filter((item) => item.tiers.length > 0);
  if (!TIER_NAMES.includes(tier)) {
    throw new Error(`unknown tier: ${tier} (expected fast, route, reference or all)`);
  }
  return OWNER_CASES.filter((item) => item.tiers.includes(tier));
}

export function planForFiles(paths) {
  const list = Array.isArray(paths) ? paths : paths ? [paths] : [];
  const files = [...new Set(list.map(normalizePath).filter(Boolean))].sort();
  const selection = selectOwnerCases(files);
  const advice = [];
  const obligations = [];
  const unmapped = [];
  const ownerFiles = new Map();
  const add = (id, command, reason) => {
    if (!advice.some((item) => item.id === id)) advice.push({ id, command, reason });
  };
  const noteOwner = (owner, file) => {
    if (!ownerFiles.has(owner)) ownerFiles.set(owner, []);
    ownerFiles.get(owner).push(file);
  };
  for (const file of files) {
    let mapped = false;
    if (/^(docs\/|design\/)|\.(md|txt)$/.test(file)) {
      add('docs', 'git diff --check', 'Check edited links/metadata too; prose alone needs no browser.');
      mapped = true;
    } else if (/^(src\/ui\/|styles\/|tools\/ui-bench|scripts\/ui-bench)/.test(file)) {
      add('ui', 'node scripts/ui-bench.mjs --list', 'Select the real screen, then batch it with --shot and --viewports; inspect PNGs and walk changed controls.');
      obligations.push('UI fixture interactions do not prove live screen transitions, input routing, or persistence.');
      mapped = true;
    } else if (/flight|massline|tether|physics|combat|weapons/i.test(file) && file.startsWith('src/')) {
      add('sim', 'node scripts/agent-loop.mjs sim flight-fixed-input', 'Example only: select or author a scenario that exercises the changed owner; this is not universal gameplay coverage.');
      obligations.push('Simulation changes: builders run npm run -s check:sim:quick directly, no game-lock; the lead plays the landed batch once.');
      mapped = true;
    } else if (/^(src\/runtime\/|src\/core\/|electron\/)|(^|\/)(main|boot|loop)\.[cm]?js$|^assets\//.test(file)) {
      add('wiring', 'Read docs/VALIDATION_WORKFLOW.md', 'Focused owner/import checks through own-tree; startup, registration, asset and shell changes are tested through the live producer in Node.');
      obligations.push('Test startup, registration and asset wiring through the live producer; builders boot nothing, the lead boots the landed batch once.');
      mapped = true;
    } else if (/^(scripts\/|test\/|tools\/)/.test(file)) {
      add('harness', 'Read scripts/AGENTS.md and test/AGENTS.md', 'Run the exact owner regression; a test filename does not imply it is browser-free.');
      mapped = true;
    }
    const owners = ownersForFile(file);
    if (owners.length) {
      mapped = true;
      for (const owner of owners) {
        if (owner === 'renderer' || owner === 'input') noteOwner(owner, file);
        else if (owner === 'simulation' && !advice.some((item) => item.id === 'sim')) noteOwner(owner, file);
        else if (!['docs', 'harness', 'wiring', 'ui', 'journey', 'simulation'].includes(owner)) noteOwner(owner, file);
      }
    }
    if (!mapped) unmapped.push(file);
  }
  for (const owner of [...ownerFiles.keys()].sort()) {
    const owned = [...new Set(ownerFiles.get(owner))];
    add(owner, `node scripts/test-kit/ownerCases.mjs select --files=${owned.join(',')}`,
      `Focused ${owner} owner cases are listed in cases[]; run them through own-tree. Never boot the game.`);
  }
  if (!files.length) obligations.push('No changed paths were supplied or detected; no coverage claim was made.');
  if (unmapped.length) obligations.push('Unmapped paths need an explicit owner test/scenario; they are not silently covered.');
  return {
    schema: 'spaceface.agentLoopPlan.v1',
    nonPromoting: true,
    files,
    advice,
    unresolved: [...new Set(obligations)],
    unmapped,
    gameBoots: 0,
    owners: selection.owners,
    cases: selection.cases,
    testFiles: selection.tests,
    risk: selection.risk,
    note: 'Routing suggestions only. No tests ran; no integration or player-acceptance claim.',
  };
}

export function validateOwnerCases(root = MODULE_ROOT) {
  const errors = [];
  let scripts = {};
  try { scripts = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8')).scripts || {}; }
  catch (error) { errors.push(`package.json unreadable: ${error.message}`); }
  const ids = new Set();
  const commands = new Set();
  for (const item of OWNER_CASES) {
    if (ids.has(item.id)) errors.push(`duplicate case id: ${item.id}`);
    ids.add(item.id);
    if (commands.has(item.command)) errors.push(`duplicate case command: ${item.command}`);
    commands.add(item.command);
    if (item.boot && item.focus) errors.push(`boot-only journey cannot be a focused case: ${item.id}`);
    if (item.tiers.includes('fast') && item.boot) errors.push(`fast-tier case cannot boot: ${item.id}`);
    if (item.kind === 'node-test') {
      if (!existsSync(resolve(root, item.path))) errors.push(`missing test file in owner cases: ${item.path}`);
    } else if (item.kind === 'node') {
      const tokens = item.command.match(/(?:[^\s"']+|"[^"]*"|'[^']*')+/g) || [];
      if ((tokens[1] || '').startsWith('--test')) {
        const paths = tokens.slice(2).filter((token) => !token.startsWith('-') && !token.includes('='));
        if (!paths.length) errors.push(`node --test entry names no test file: ${item.command}`);
        for (const testPath of paths) {
          if (!existsSync(resolve(root, testPath))) errors.push(`missing test file in owner cases: ${testPath}`);
        }
      } else {
        const script = tokens[1];
        if (script && !script.startsWith('-') && !existsSync(resolve(root, script))) {
          errors.push(`missing node script in owner cases: ${script}`);
        }
      }
    } else if (item.kind === 'npm' && item.command.startsWith('npm run ')) {
      const name = item.command.slice('npm run '.length).trim().split(/\s+/).find((word) => !word.startsWith('-'));
      if (!name || !scripts[name]) errors.push(`unknown npm script in owner cases: ${name}`);
    }
  }
  return { ok: errors.length === 0, errors, cases: OWNER_CASES.length,
    tiers: Object.fromEntries(TIER_NAMES.map((tier) => [tier, tierCases(tier).length])) };
}

// ---- Runner CLI: preserves test:fast/route/reference (shard, json, timeout, fail-fast, list) ----

export const DEFAULT_TIMEOUT_MS = 120_000;
const OUTPUT_TAIL_BYTES = 16 * 1024;
const FAILURE_TAIL_LINES = 40;
const WINDOWS_CLEANUP_TIMEOUT_MS = 15_000;
const windows = process.platform === 'win32';
const THREE_RESOLVE_REGISTER_URL = new URL('./register.mjs', import.meta.url).href;
const WINDOWS_SHELL_RELAY = `
  const { spawn } = require('node:child_process');
  const shell = spawn(process.argv[1], { shell: true, windowsHide: true, stdio: 'inherit' });
  shell.once('error', error => { console.error(error); process.exitCode = 1; });
  shell.once('close', code => { process.exitCode ??= code ?? 1; });
`;

function packageScripts(root) {
  return JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8')).scripts || {};
}

function splitCommand(line) {
  return line.match(/(?:[^\s"']+|"[^"]*"|'[^']*')+/g) || [];
}

function classifyCase(item, { root, scripts }) {
  const tokens = splitCommand(item.command);
  if (item.kind === 'node-test') {
    if (!existsSync(resolve(root, item.path))) throw new Error(`missing test file in owner cases: ${item.path}`);
  } else if (item.kind === 'npm') {
    if (item.command.startsWith('npm run ')) {
      const name = item.command.slice('npm run '.length).trim().split(/\s+/).find((word) => !word.startsWith('-'));
      if (!name || !scripts[name]) throw new Error(`unknown npm script in owner cases: ${name}`);
    }
  } else if (item.kind === 'node') {
    if ((tokens[1] || '').startsWith('--test')) {
      const paths = tokens.slice(2).filter((token) => !token.startsWith('-') && !token.includes('='));
      if (!paths.length) throw new Error(`node --test entry names no test file: ${item.command}`);
      for (const testPath of paths) {
        if (!existsSync(resolve(root, testPath))) throw new Error(`missing test file in owner cases: ${testPath}`);
      }
    } else {
      const script = tokens[1];
      if (script && !script.startsWith('-') && !existsSync(resolve(root, script))) {
        throw new Error(`missing node script in owner cases: ${script}`);
      }
    }
  }
  return { ...item, line: item.command };
}

export function shardEntries(entries, index, count) {
  const n = Number(count);
  const i = Number(index);
  if (!Number.isInteger(n) || n < 1) throw new Error('--shard count must be a positive integer');
  if (!Number.isInteger(i) || i < 1 || i > n) throw new Error('--shard index must be 1..N');
  if (n === 1) return entries.slice();
  return entries.filter((_, position) => position % n === i - 1);
}

function parseShard(value) {
  if (value == null) return null;
  const match = /^(\d+)\/(\d+)$/.exec(String(value));
  if (!match) throw new Error('--shard must look like i/N (1-based)');
  return { index: Number(match[1]), count: Number(match[2]) };
}

function readTimeout(value) {
  const seconds = Number(value);
  if (!Number.isFinite(seconds) || seconds <= 0) throw new Error('--timeout must be a positive number of seconds');
  return Math.round(seconds * 1000);
}

export function parseRunnerArgs(argv) {
  const options = { tier: null, shard: null, json: false, timeoutMs: DEFAULT_TIMEOUT_MS, list: false, failFast: false };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--json') options.json = true;
    else if (arg === '--list') options.list = true;
    else if (arg === '--fail-fast') options.failFast = true;
    else if (arg === '--shard') options.shard = parseShard(argv[++i]);
    else if (arg.startsWith('--shard=')) options.shard = parseShard(arg.slice('--shard='.length));
    else if (arg === '--timeout') options.timeoutMs = readTimeout(argv[++i]);
    else if (arg.startsWith('--timeout=')) options.timeoutMs = readTimeout(arg.slice('--timeout='.length));
    else if (arg.startsWith('-')) throw new Error(`unknown option: ${arg}`);
    else if (!options.tier) options.tier = arg;
    else throw new Error(`unexpected argument: ${arg}`);
  }
  if (!options.tier) throw new Error('usage: node scripts/test-kit/ownerCases.mjs <fast|route|reference|all> [--shard=i/N] [--json] [--timeout=seconds]');
  if (options.tier !== 'all' && !TIER_NAMES.includes(options.tier)) {
    throw new Error(`unknown tier: ${options.tier} (expected fast, route, reference or all)`);
  }
  return options;
}

async function stopWindowsChild(child, closed) {
  if (!child.pid || child.exitCode !== null || child.signalCode !== null) {
    throw new Error('the entry exited before tree termination could be confirmed');
  }
  const taskkill = resolve(process.env.SystemRoot || 'C:\\Windows', 'System32', 'taskkill.exe');
  await new Promise((resolveKill, reject) => {
    execFile(taskkill, ['/PID', String(child.pid), '/T', '/F'], {
      windowsHide: true, timeout: WINDOWS_CLEANUP_TIMEOUT_MS,
    }, (error) => {
      if (error) reject(error);
      else resolveKill();
    });
  });
  let timer;
  try {
    return await Promise.race([
      closed,
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error('the entry did not close after taskkill')), WINDOWS_CLEANUP_TIMEOUT_MS);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

function createOutputTail() {
  const buffer = Buffer.allocUnsafe(OUTPUT_TAIL_BYTES);
  let size = 0;
  let cursor = 0;
  return {
    append(chunk) {
      if (chunk.length >= buffer.length) {
        chunk.copy(buffer, 0, chunk.length - buffer.length);
        size = buffer.length;
        cursor = 0;
        return;
      }
      const first = Math.min(chunk.length, buffer.length - cursor);
      chunk.copy(buffer, cursor, 0, first);
      if (first < chunk.length) chunk.copy(buffer, 0, first);
      cursor = (cursor + chunk.length) % buffer.length;
      size = Math.min(size + chunk.length, buffer.length);
    },
    read() {
      if (size < buffer.length || cursor === 0) return buffer.toString('utf8', 0, size);
      return Buffer.concat([buffer.subarray(cursor), buffer.subarray(0, cursor)], size).toString('utf8');
    },
  };
}

async function runChild(command, { cwd, timeoutMs, cancellation }) {
  const started = Date.now();
  const env = {
    ...process.env,
    NODE_OPTIONS: `${process.env.NODE_OPTIONS || ''} --import=${THREE_RESOLVE_REGISTER_URL}`.trim(),
  };
  const options = { cwd, windowsHide: true, env };
  const child = windows
    ? spawn(process.execPath, ['--input-type=commonjs', '-e', WINDOWS_SHELL_RELAY, '--', command], { ...options, detached: true })
    : spawn(command, { ...options, shell: true });
  const stdout = createOutputTail();
  const stderr = createOutputTail();
  child.stdout?.on('data', (chunk) => stdout.append(chunk));
  child.stderr?.on('data', (chunk) => stderr.append(chunk));
  child.on('error', (error) => stderr.append(Buffer.from(String(error.stack || error))));
  const closed = new Promise((resolveClose) => {
    child.once('close', (code, signal) => resolveClose({ code, signal }));
  });
  let timer;
  let cancel;
  const stopRequested = new Promise((resolveStop) => {
    timer = setTimeout(() => resolveStop({ timedOut: true }), timeoutMs);
    cancel = () => resolveStop({ interruptedBy: cancellation.reason });
    cancellation.addEventListener('abort', cancel, { once: true });
    if (cancellation.aborted) cancel();
  });
  const outcome = await Promise.race([closed, stopRequested]);
  clearTimeout(timer);
  cancellation.removeEventListener('abort', cancel);
  let exit = outcome;
  let cleanupError;
  if (outcome.timedOut || outcome.interruptedBy) {
    try {
      if (windows) {
        exit = await stopWindowsChild(child, closed);
      } else {
        child.kill('SIGKILL');
        exit = await closed;
      }
    } catch (error) {
      exit = { code: child.exitCode, signal: child.signalCode };
      cleanupError = `could not confirm cleanup for entry PID ${child.pid}: ${error.message.trim()}`;
      child.stdin?.destroy();
      child.stdout?.destroy();
      child.stderr?.destroy();
      child.unref();
    }
  }
  return {
    ...exit, timedOut: Boolean(outcome.timedOut), durationMs: Date.now() - started,
    stdout: stdout.read(), stderr: stderr.read(),
    ...(cancellation.aborted ? { interruptedBy: cancellation.reason } : {}),
    ...(cleanupError ? { cleanupError } : {}),
  };
}

export async function runEntries(entries, {
  root = process.cwd(), timeoutMs = DEFAULT_TIMEOUT_MS, json = false, failFast = false,
  log = (line) => process.stderr.write(`${line}\n`),
} = {}) {
  const results = [];
  const cancellation = new AbortController();
  const signals = windows ? ['SIGINT', 'SIGTERM', 'SIGBREAK'] : [];
  const interrupt = (signal) => cancellation.abort(signal);
  for (const signal of signals) process.on(signal, interrupt);
  try {
    for (const entry of entries) {
      const command = entry.command;
      if (!json) log(`\n$ ${command}`);
      else log(`run ${command}`);
      const run = await runChild(command, { cwd: root, timeoutMs, cancellation: cancellation.signal });
      const ok = !run.timedOut && !run.interruptedBy && !run.cleanupError && run.code === 0;
      results.push({ ...entry, ...run, ok });
      if (!json) {
        log(`${ok ? 'PASS' : 'FAIL'}  ${(run.durationMs / 1000).toFixed(1)}s  ${command}`);
        if (!ok) printFailureTail(log, run);
      }
      if (run.interruptedBy || run.cleanupError || (!ok && failFast)) break;
    }
    return results;
  } finally {
    for (const signal of signals) process.off(signal, interrupt);
  }
}

function printFailureTail(log, run) {
  const stdout = run.stdout?.trim();
  const stderr = run.stderr?.trim();
  if (!stdout && !stderr) return;
  const outLines = stdout ? stdout.split(/\r?\n/) : [];
  const errLines = stderr ? stderr.split(/\r?\n/) : [];
  const streamShare = FAILURE_TAIL_LINES / 2;
  const outBudget = FAILURE_TAIL_LINES - Math.min(streamShare, errLines.length);
  const errBudget = FAILURE_TAIL_LINES - Math.min(streamShare, outLines.length);
  log('  --- failure tail ---');
  for (const line of outLines.slice(-outBudget)) log(`  ${line}`);
  for (const line of errLines.slice(-errBudget)) log(`  ${line}`);
  log('  --- end failure tail ---');
}

export function summarize(results) {
  const failures = results.filter((result) => !result.ok);
  return {
    schema: 'spaceface.testTierResult.v1',
    ok: failures.length === 0,
    total: results.length,
    passed: results.length - failures.length,
    failed: failures.length,
    durationMs: results.reduce((sum, result) => sum + result.durationMs, 0),
    failures: failures.map((result) => ({
      line: result.line, command: result.command, timedOut: result.timedOut,
      code: result.code, signal: result.signal, durationMs: result.durationMs,
      ...(result.interruptedBy ? { interruptedBy: result.interruptedBy } : {}),
      ...(result.cleanupError ? { cleanupError: result.cleanupError } : {}),
    })),
  };
}

export function formatSummary(summary, { tier = null, shard = null } = {}) {
  const scope = [tier, shard ? `shard ${shard.index}/${shard.count}` : null].filter(Boolean).join(' ');
  const lines = [
    '',
    `test tier${scope ? ` (${scope})` : ''}`,
    `  ${summary.passed}/${summary.total} passed in ${(summary.durationMs / 1000).toFixed(1)}s`,
  ];
  if (summary.failed) {
    lines.push(`  ${summary.failed} failed:`);
    for (const failure of summary.failures) {
      const status = failure.timedOut ? 'timeout' : failure.interruptedBy || `exit ${failure.code}`;
      lines.push(`    - ${failure.command} (${status})`);
      if (failure.cleanupError) lines.push(`      ${failure.cleanupError}`);
    }
  }
  return lines.join('\n');
}

function selectCli(argv) {
  let files = [];
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg.startsWith('--files=')) files.push(...arg.slice('--files='.length).split(','));
    else if (arg === '--files') files.push(...String(argv[++i] || '').split(','));
    else if (!arg.startsWith('-')) files.push(...arg.split(','));
    else throw new Error(`unknown option: ${arg}`);
  }
  if (!files.length) throw new Error('select requires --files=<path>[,<path>...]');
  console.log(JSON.stringify(selectOwnerCases(files), null, 2));
  return 0;
}

async function runTierCli(argv) {
  const ROOT = MODULE_ROOT;
  let options;
  try { options = parseRunnerArgs(argv); }
  catch (error) { console.error(error.message); return 2; }
  const tiers = options.tier === 'all' ? TIER_NAMES : [options.tier];
  const scripts = packageScripts(ROOT);
  const selected = [];
  const seen = new Set();
  const drift = [];
  for (const tier of tiers) {
    for (const item of tierCases(tier)) {
      if (seen.has(item.id)) continue;
      seen.add(item.id);
      try {
        selected.push({ tier, ...classifyCase(item, { root: ROOT, scripts }) });
      } catch (error) {
        drift.push({ tier, line: item.command, error: error.message });
      }
    }
  }
  if (drift.length) {
    if (options.json) process.stdout.write(`${JSON.stringify({ schema: 'spaceface.testTierResult.v1', ok: false, drift }, null, 2)}\n`);
    else {
      console.error('owner cases drift — fix the table or the missing target:');
      for (const item of drift) console.error(`  [${item.tier}] ${item.line || ''} ${item.error}`.trim());
    }
    return 2;
  }
  let sharded = selected;
  if (options.shard) {
    const perTier = new Map();
    for (const entry of sharded) {
      if (!perTier.has(entry.tier)) perTier.set(entry.tier, []);
      perTier.get(entry.tier).push(entry);
    }
    sharded = [];
    for (const tier of tiers) sharded.push(...shardEntries(perTier.get(tier) || [], options.shard.index, options.shard.count));
  }
  if (options.list) {
    for (const entry of sharded) console.log(`[${entry.tier}] ${entry.command}`);
    return 0;
  }
  if (!sharded.length) {
    console.error('test tier selection is empty');
    return 2;
  }
  const results = await runEntries(sharded, {
    root: ROOT, timeoutMs: options.timeoutMs, json: options.json, failFast: options.failFast,
  });
  const summary = summarize(results);
  summary.tier = options.tier;
  summary.shard = options.shard;
  summary.entries = results.map((result) => ({
    tier: result.tier, command: result.command, ok: result.ok,
    durationMs: result.durationMs, timedOut: result.timedOut, code: result.code,
  }));
  if (options.json) process.stdout.write(`${JSON.stringify(summary, null, 2)}\n`);
  else console.log(formatSummary(summary, { tier: options.tier, shard: options.shard }));
  return summary.ok ? 0 : 1;
}

const invokedPath = process.argv[1] ? resolve(process.argv[1]) : '';
if (invokedPath && invokedPath === fileURLToPath(import.meta.url)) {
  const argv = process.argv.slice(2);
  try {
    if (argv[0] === 'select') process.exitCode = selectCli(argv.slice(1));
    else if (argv[0] === 'validate') {
      const report = validateOwnerCases(MODULE_ROOT);
      console.log(JSON.stringify(report, null, 2));
      process.exitCode = report.ok ? 0 : 1;
    } else process.exitCode = await runTierCli(argv);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 2;
  }
}
