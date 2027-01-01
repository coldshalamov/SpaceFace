// ui-bench.js — the 2D UI workbench: mount a real screen over a frozen still, click everything,
// read what each control asked for. No boot, no simulation, no renderer startup.
//
// Looking is `node scripts/ui-bench.mjs --shot=<id>` (docs/UI_VISUAL_ITERATION.md). The page
// mounts the same screen module the game mounts, with a real GameState, over one of the
// committed backdrops. `--walk` tries every control. Live behaviour for a screen this page
// cannot mount stays with `ui-look`.

import { createGameState } from '../src/core/gameState.js';
import { loadModelTruthCensus } from '../src/data/modelTruth.js';
import { ensureLocalizationReady } from '../src/localization/gameLocalization.js';
import { createScreenMemory } from '../src/ui/screenMemory.js';
import { isMapScreenId, openGalaxyMap } from '../src/ui/mapAuthority.js';
import { BENCH_HELIOS_BOARD } from './ui-bench-board.js';
import { missions, stationInfoFor } from '../src/systems/missions.js';
import { CAST } from '../src/data/cast/index.js';
import { NEW_GAME } from '../src/data/newGameDefaults.js';
import { lawSecurity } from '../src/systems/lawSecurity.js';
import { buildDefeatReceipt } from '../src/combat/playerDefeat.js';
import { createRunState } from '../src/core/runState.js';
import { createAdventurePilot } from '../src/data/pilotAdventure.js';
import { getPilotCard, isPilotCardEligible } from '../src/data/pilotTree.js';
import { runSession } from '../src/systems/runSession.js';
import { TECH_NODES } from '../src/data/tech.js';
import { COMBAT_LAB_STARTER_PACKAGES } from '../src/data/combatLabSetups.js';
import { survivalDraft } from '../src/systems/survivalDraft.js';
import { ships as shipsSystem } from '../src/systems/ships.js';
import { createKillcamRecorder, encodeKillcamTape } from '../src/sim/killcamTape.js';
import { economy as economySystem } from '../src/systems/economy.js';
import {
  bestMomentFor, buildCodeFor, buildNameFor, counterplayFor, deathCauseText, deathSentence, storyMomentsFor,
} from '../src/systems/survivalResults.js';
import { crucibleSetupFor, requestCrucibleRun } from '../src/ui/crucibleLaunch.js';
import { ghostHash, loadCrucibleMeta, saveCrucibleMeta, writeSwarmResume } from '../src/systems/survivalRecords.js';
import { createComboState } from '../src/systems/stuntCombo.js';
import { injectHudCss } from '../src/ui/views/hudStyles.js';
import { ensureStylesheet as ensureStationStylesheet } from '../src/ui/station/stationStyles.js';
import { BACKDROPS, resolveShot, UI_BENCH_SHOTS } from '../scripts/lib/uiBenchCatalog.mjs';
import { isOverlayKind, mountOverlay } from './ui-bench-overlays.js';
import { setRuntimeReconnecting } from '../src/ui/runtimeFailurePresenter.js';
import { createBenchSaveSystem } from './ui-bench-saves.js';
import {
  foldedAway, measureControlReachability, resolveBenchControl, snapshotBenchControls,
} from './ui-bench-controls.js';
import { benchWorldFor, loadBenchWorld, seedChartShot, unseedChartShot } from './ui-bench-chart.js';
import { seedFootprintShot, unseedFootprintShot } from './ui-bench-footprint.js';
import { seedRecordShot, unseedRecordShot } from './ui-bench-record.js';
import { seedReceiptsShot, unseedReceiptsShot } from './ui-bench-receipts.js';
import { seedImpoundShot } from './ui-bench-impound.js';
import { seedMarketHistoryShot } from './ui-bench-market.js';
import { MOBILE_CSS_PATH } from '../src/systems/mobile/styles.js';
import { loadCssSidecar } from '../src/ui/orrery/cssSidecar.js';
import { applyTextScaleFromSettings } from '../src/ui/accessibility.js';
import { startBrowserFrameHost } from '../src/ui/uiFrameClock.js';
import { installUiFeel, markArrival } from '../src/ui/uiFeel.js';
import { hangRoom } from '../src/ui/screenRooms.js';
import { screenShellDisplay } from '../src/ui/screenManager.js';
import { readFactionDesk } from '../src/systems/factionDesk.js';
import { pitbornCull } from '../src/systems/faction_pitborn.js';

// Exercise the same shell clock as cold boot without loading the game graph.
startBrowserFrameHost(window);
installUiFeel();

window.__BENCH_READY = false;
// This tool bypasses main.boot(), so it owns the same data-ready boundary before fixture mounts.
await Promise.all([loadModelTruthCensus(), ensureLocalizationReady()]);
window.__BENCH_OVERLAY = '';
// The element the bench deliberately opened over the screen, if any. Type it covers is covered on
// purpose -- a radial menu is supposed to sit on the deck while it is open.
window.__BENCH_OVERLAY_EL = null;
window.__BENCH_LAST_DISABLED = false;

/** Screens this bench can mount. A screen that needs a live run (docking, a Crucible run) is
 *  listed as unavailable on purpose: better an honest hole than a fake that looks finished. */
const SCREENS = Object.freeze({
  mainMenu: () => import('../src/ui/screens/mainMenu.js').then((m) => m.mainMenuScreen),
  newGame: () => import('../src/ui/screens/newGame.js').then((m) => m.newGameScreen),
  pause: () => import('../src/ui/screens/pause.js').then((m) => m.pauseScreen),
  settings: () => import('../src/ui/screens/settings.js').then((m) => m.settingsScreen),
  saveLoad: () => import('../src/ui/screens/saveLoad.js').then((m) => m.saveLoadScreen),
  help: () => import('../src/ui/screens/help.js').then((m) => m.helpScreen),
  codex: () => import('../src/ui/screens/codex.js').then((m) => m.codexScreen),
  missionLog: () => import('../src/ui/screens/missionLog.js').then((m) => m.missionLogScreen),
  credits: () => import('../src/ui/screens/credits.js').then((m) => m.creditsScreen),
  manifest: () => import('../src/ui/screens/manifest.js').then((m) => m.manifestScreen),
  achievements: () => import('../src/ui/screens/achievements.js').then((m) => m.achievementsScreen),
  statistics: () => import('../src/ui/screens/statistics.js').then((m) => m.statisticsScreen),
  gameOver: () => import('../src/ui/screens/gameOver.js').then((m) => m.gameOverScreen),
  techTree: () => import('../src/ui/screens/techTree.js').then((m) => m.techTreeScreen),
  pilotTree: () => import('../src/ui/screens/pilotTree.js').then((m) => m.pilotTreeScreen),
  range: () => import('../src/ui/screens/range.js').then((m) => m.rangeScreen),
  footprint: () => import('../src/ui/screens/footprint.js').then((m) => m.footprintScreen),
  automation: () => import('../src/ui/screens/automationPanel.js').then((m) => m.automationScreen),
  base: () => import('../src/ui/screens/base.js').then((m) => m.baseScreen),
  crucible: () => import('../src/ui/screens/crucible.js').then((m) => m.crucibleScreen),
  // TITLE-01: the Swarm entrance as the title's SWARM door lands on it (the one-button PLAY state).
  swarmPlay: () => import('../src/ui/screens/crucible.js').then((m) => m.crucibleScreen),
  crucibleDraft: () => import('../src/ui/screens/crucibleDraft.js').then((m) => m.crucibleDraftScreen),
  crucibleRefit: () => import('../src/ui/screens/crucibleDraft.js').then((m) => m.crucibleRefitScreen),
  pilotCards: () => import('../src/ui/pilotCards.js').then((m) => m.pilotCardsScreen),
  crucibleResults: () => import('../src/ui/screens/crucible.js').then((m) => m.crucibleResultsScreen),
  sandbox: () => import('../src/ui/screens/sandbox.js').then((m) => m.sandboxScreen),
  raceBoard: () => import('../src/ui/screens/raceBoard.js').then((m) => m.raceBoardScreen),
  station: () => import('../src/ui/station/stationScreen.js').then((m) => m.stationScreen),
  ship: () => import('../src/ui/ship/shipScreen.js').then((m) => m.shipScreen),
  galaxyMap: () => import('../src/ui/chart/chartScreen.js').then((m) => m.chartScreen),
  drill: () => import('../src/ui/asteroid/asteroidScreen.js').then((m) => m.asteroidScreen),
  // The loading shot's screen name; dispatch special-cases it (mountLoadingShot) and never calls this loader.
  bootOverlay: () => Promise.resolve(null),
});

/** The flight HUD is not a .mount() screen; it is the always-mounted overlay createHud() builds
 *  into #hud. The bench mounts it through the same module the game does, over the frozen still,
 *  with a real GameState and the real kit/deckplate sheets — so --shot=flight frames the true
 *  instrument, not a mock. */

const screensEl = document.getElementById('screens');
const hudEl = document.getElementById('hud');
const picker = document.getElementById('bench-picker');
const intentEl = document.getElementById('bench-intent');
const stillInput = document.getElementById('bench-still');
const bgEl = document.getElementById('bench-bg');

const params = new URLSearchParams(location.search);
// ?phone=1 (ui-bench --phone): the page is a touch phone — the deck's own CSS and root flag, exactly as
// the mobile layer stamps them in the game, so menus are judged against the cascade a phone gets.
const PHONE = params.get('phone') === '1';
// --worst-case: a deterministic worst-length text stress pass. Credits overflow their usual width,
// the station reads at its longest authored plausible length, the hull carries a long callsign.
const WORST_CASE = params.get('worstCase') === '1';
const HELIOS_STATION_NAME = WORST_CASE
  ? 'Helios Anchorage of the Outer Northern Reaches'
  : 'Helios Station';
if (PHONE) {
  (await import('../src/ui/bindings.js')).setPromptDevice('touch');
  document.documentElement.dataset.sfMobile = '1';
  document.documentElement.dataset.sfPhone = Math.min(window.innerWidth, window.innerHeight) <= 600 ? '1' : '0';
  await loadCssSidecar(document, { id: 'sf-mobile-style', path: MOBILE_CSS_PATH,
    fallback: async () => (await import('../src/systems/mobile/mobileCssSource.js')).MOBILE_CSS });
}
const log = [];
const stack = [];

function note(line) {
  log.push(line);
  if (log.length > 200) log.shift();
  intentEl.textContent = log.slice(-14).join('\n');
}

/** The state the screens read. A real GameState from the game's own factory, then seeded with the
 *  situation the screens have to draw (a tracked contract, a waypoint, a save, some cargo). */
/** `story: 'ledger'` holds an unsold Lost Ledger; `story: 'treaty'` sets the Cassandra Treaty flag.
 *  Any other shot clears both, so a story fixture never leaks into the next still. */
function seedStoryRewardShot(state, kind) {
  const player = state.player || (state.player = {});
  const flags = player.flags || (player.flags = {});
  let own = player.uniqueWrecks;
  if (own && own.storyRewards) {
    delete own.storyRewards.unique_lost_ledger;
    delete own.storyRewards.unique_cassandra_treaty;
  }
  delete flags['crossRep.choirVaelTreaty'];
  if (!kind) return;
  if (!own || typeof own !== 'object') own = player.uniqueWrecks = {};
  if (!own.storyRewards || typeof own.storyRewards !== 'object') own.storyRewards = {};
  if (kind === 'ledger') {
    own.storyRewards.unique_lost_ledger = {
      wreckId: 'wreck_mts_silver_draft', kind: 'story_commodity', flagKey: 'uniqueWreck.lostLedger',
      grantedAtS: 0, choices: ['sell_meridian', 'file_concord', 'publish_independent'],
    };
  } else if (kind === 'treaty') {
    own.storyRewards.unique_cassandra_treaty = {
      wreckId: 'wreck_choir_cassandra', kind: 'story_data', flagKey: 'uniqueWreck.cassandraTreaty',
      grantedAtS: 0, unlockFlag: 'crossRep.choirVaelTreaty',
    };
    flags['crossRep.choirVaelTreaty'] = true;
  }
}

/** POLISH-2: the risk gauge's end-stop shot needs a routine-tier offer; the board snapshot happens
 *  to post none. Rebuild the board's slots from the snapshot every shot so the override never leaks
 *  into another picture. */
/** fh2-gap-build-round-trip fix: the shipworks-fit shot mounts over a pilot who has flown Swarm —
 *  the profile carries a best build (Gunline: +1 Shot flown 2, Bounce flown 2), one Shot rank is
 *  already held in the pilot record, and the first starter ticket is settled so Helios stocks
 *  Bank Shot at the counter's price. Every other shot restores the baseline profile, so the
 *  fixture never leaks into another picture. */
let benchBestBuildSaved = null;
function seedBestBuildShot(state, kind) {
  if (!benchBestBuildSaved) {
    benchBestBuildSaved = {
      bestSwarmBuild: state.settings && state.settings.bestSwarmBuild != null
        ? structuredClone(state.settings.bestSwarmBuild) : null,
      starterJobStep: state.missions && state.missions.starterJobStep != null
        ? structuredClone(state.missions.starterJobStep) : null,
      pilotFitted: state.player && state.player.pilot && state.player.pilot.fitted != null
        ? structuredClone(state.player.pilot.fitted) : null,
    };
  }
  const saved = benchBestBuildSaved;
  if (!kind) {
    if (state.settings) {
      if (saved.bestSwarmBuild == null) delete state.settings.bestSwarmBuild;
      else state.settings.bestSwarmBuild = structuredClone(saved.bestSwarmBuild);
    }
    if (state.missions) {
      if (saved.starterJobStep == null) delete state.missions.starterJobStep;
      else state.missions.starterJobStep = structuredClone(saved.starterJobStep);
    }
    if (state.player && state.player.pilot) {
      if (saved.pilotFitted == null) delete state.player.pilot.fitted;
      else state.player.pilot.fitted = structuredClone(saved.pilotFitted);
    }
    return;
  }
  state.settings = state.settings || {};
  state.settings.bestSwarmBuild = {
    name: 'Gunline', score: 1840,
    ranks: { gunner_plus_shot: 2, gunner_bounce: 2 },
    pending: false,
  };
  state.missions = state.missions || {};
  state.missions.starterJobStep = { starter_hitch: 1 };
  state.player = state.player || {};
  state.player.pilot = state.player.pilot || {};
  state.player.pilot.fitted = { ...(state.player.pilot.fitted || {}), gunner_plus_shot: 1 };
}

function seedRiskScaleShot(state, kind) {
  const board = state.missions && state.missions.boards && state.missions.boards.station_helios;
  if (!board) return;
  const slots = structuredClone(BENCH_HELIOS_BOARD.slots);
  if (kind === 'routine' && slots[0]) {
    slots[0].riskTier = 0;
    if (slots[0].economyTerms) slots[0].economyTerms.riskTier = 0;
  }
  board.slots = slots;
  if (kind === 'firstDock') seedFirstDockBoard(state, board);
  else unseedFirstDockBoard(state);
  if (kind === 'episode' || kind === 'sluiceEpisode') seedEpisodeBoard(state, board, kind);
  else unseedEpisodeBoard(state);
}

/** fh2-content-first-hour-yard-raid-round: the Helios board after the Hitch's first ticket is
 *  settled — the game's own starter sync posts the yard-raid episode row from the shipped
 *  episode table, exactly as the ordinary route does. Nothing hand-shaped is added.
 *  fh2-content-first-hour-sluice-run-episode reuses the same seeder with the yard raid cleared
 *  in the save bag, so the real sync posts episode two instead. */
let benchEpisodeSaved = null;
function seedEpisodeBoard(state, board, kind = 'episode') {
  if (!benchEpisodeSaved) {
    benchEpisodeSaved = {
      starterJobStep: structuredClone(state.missions.starterJobStep ?? null),
      episodes: structuredClone(state.missions.episodes ?? null),
    };
  }
  state.missions.starterJobStep = { starter_hitch: 1 };
  if (kind === 'sluiceEpisode') {
    state.missions.episodes = {
      ...(state.missions.episodes || {}),
      episode_yard_raid: { clearedAt: 754 },
    };
  }
  const owner = benchMissionOwner;
  const info = owner && stationInfoFor(state, 'station_helios');
  if (!owner || !info) return;
  owner._syncStarterJobOffer(info, board);
}
function unseedEpisodeBoard(state) {
  if (!benchEpisodeSaved) return;
  if (benchEpisodeSaved.starterJobStep == null) delete state.missions.starterJobStep;
  else state.missions.starterJobStep = benchEpisodeSaved.starterJobStep;
  if (benchEpisodeSaved.episodes == null) delete state.missions.episodes;
  else state.missions.episodes = benchEpisodeSaved.episodes;
  benchEpisodeSaved = null;
}

/** FIRST-DOCK-BOARD-1: a New Game Hitch's first Helios dock. The onboarding is live, the hull wears
 *  the opening fit, and the game's own owner builds the board a pilot meets who docks before roping
 *  the rock: Kessler's 47-A leads and the hull's starter ticket hangs under it. */
let benchFirstDockSaved = null;
function seedFirstDockBoard(state, board) {
  if (!benchFirstDockSaved) benchFirstDockSaved = { onboarding: structuredClone(state.onboarding ?? null), board };
  state.onboarding = { ...(state.onboarding || {}), active: true, finished: false, choiceOfferIds: [] };
  // restoreBaseline() owns ownedShips: every shot after this one starts from the bench's own hull
  state.player.ownedShips = [{ defId: 'ship_kestrel', fittings: [...NEW_GAME.fittedModules] }];
  const owner = benchMissionOwner;
  const info = owner && stationInfoFor(state, 'station_helios');
  if (!owner || !info) return;
  delete state.missions.boards.station_helios;
  owner.ensureBoard('station_helios');
}
function unseedFirstDockBoard(state) {
  if (!benchFirstDockSaved) return;
  state.onboarding = benchFirstDockSaved.onboarding;
  state.missions.boards.station_helios = benchFirstDockSaved.board;
  benchFirstDockSaved = null;
}

/** `lawFine: 'offered'` docks a wanted pilot: a lawful Helios berth, a heat tier the law asks about,
 *  and the production law owner's own assessment on the real `dock:docked` payload. The desk is
 *  mounted by createStationApp from state.lawSecurity.fineOffer, so the fixture is state only. */
let benchLawFineOwner = null;
let benchLawFineBaseline = null;
function seedLawFineShot(state, bus) {
  unseedLawFineShot(state);
  const station = {
    id: 7701, type: 'station', alive: true, team: 0, factionId: 'faction_scn',
    radius: 90, hull: 4000, hullMax: 4000, pos: { x: 0, y: 0, z: 0 }, vel: { x: 0, y: 0, z: 0 },
    data: { stationId: 'station_helios', name: HELIOS_STATION_NAME, factionId: 'faction_scn' },
  };
  benchLawFineBaseline = { heat: state.player.heat, lawSecurity: state.lawSecurity };
  state.player.heat = 0.4;
  state.entities.set(station.id, station);
  if (!state.entityList.some((entity) => entity.id === station.id)) state.entityList.push(station);
  benchLawFineOwner = Object.create(lawSecurity);
  benchLawFineOwner.init({ state, bus, helpers: {}, registry: { get: () => null } });
  bus.emit('dock:docked', { stationId: 'station_helios' });
}
function unseedLawFineShot(state) {
  if (benchLawFineOwner) {
    try { benchLawFineOwner.destroy(); } catch { /* a fixture owner that never ticked */ }
    benchLawFineOwner = null;
  }
  if (!benchLawFineBaseline) return;
  state.lawSecurity = benchLawFineBaseline.lawSecurity;
  if (state.player) state.player.heat = benchLawFineBaseline.heat;
  benchLawFineBaseline = null;
  const at = state.entityList.findIndex((entity) => entity.id === 7701);
  if (at >= 0) state.entityList.splice(at, 1);
  state.entities.delete(7701);
}

let benchMissionOwner = null;
function seededState() {
  const state = createGameState(4242);
  state.mode = 'flight';
  state.meta.seed = 4242;
  state.meta.lastSavedAt = '2026-09-15T20:57:46.000Z';
  state.save.currentSlot = 'quick';
  // RC-48 / R479 — the tracked row is the real opening contract, installed by the game's own
  // cold-start path rather than a hand-shaped stand-in: `_installContract47aColdStart` builds the
  // instance through `_instanceFromOffer` (authored title/terms, pending payment, the mass note,
  // authorization and code) and sets `ui.trackedMissionId` itself. The real page `bus` does not
  // exist yet at this point in the module, so the owner init runs over an inert stub — the
  // installer only emits, which the stub swallows. Never append a second 47-A entry.
  const missionOwner = Object.create(missions);
  benchMissionOwner = missionOwner;
  missionOwner.init({
    state,
    bus: { on: () => () => {}, once: () => () => {}, off() {}, emit() {} },
    helpers: {},
    registry: { get: () => null },
  });
  missionOwner._installContract47aColdStart();
  // The board the docked station posts: the game's own offers, so the contracts tab is reviewed full.
  state.missions.boards = { station_helios: structuredClone(BENCH_HELIOS_BOARD) };
  state.nav.waypoint = {
    label: 'Beacon', pos: { x: 420, z: -180 }, sectorId: 'sector_helios_prime', stationId: 'station_helios',
  };
  // the real sector the bench's station stands in (a made-up id read as "Helios" beside saves filed in "Helios Prime")
  state.world.currentSectorId = 'sector_helios_prime';
  state.ui.docked = false;
  state.ui.dockedStationId = null;
  state.player.credits = WORST_CASE ? 999999999 : 18400;
  state.player.ownedShips = [{ defId: 'ship_kestrel' }];
  state.player.activeShipIndex = 0;
  // A hull the instruments can read. Empty GameState has playerId 0 and no entity, so the
  // cluster paints "NO DATA" and the power rail stays an empty div until the first frame.
  const hull = {
    id: 0, type: 'ship', alive: true, team: 1, radius: 12,
    pos: { x: 0, y: 0, z: 0 }, vel: { x: 46, y: 0, z: 18 }, angVel: 0,
    hull: 86, hullMax: 100, shield: 64, shieldMax: 100, armorHp: 20, armorMax: 30,
    cap: 80, capMax: 100, energy: 80, energyMax: 100, maxSpeed: 180, fuel: 62, fuelMax: 100,
    boost: { energy: 70, max: 100, dashImpulse: 0 },
    data: {
      defId: 'ship_kestrel', callsign: WORST_CASE ? 'KESTREL OF THE FAR NORTHERN REACHES' : 'KESTREL',
      weapons: [{ id: 'bench-cannon', _heat: 22, heatMax: 100 }],
    },
  };
  state.playerId = 0;
  state.entities.set(0, hull);
  state.entityList = [hull];
  return state;
}

const state = seededState();
const screenMemory = createScreenMemory(state);
// Probes drive live changes on a mounted screen (a repair, a sale) through the same state the screen reads.
window.__BENCH_STATE = state;

/** Move the seeded player hull to entity id `id` (0 is the seed; 1 reads as a live run). */
function rekeyPlayer(id) {
  if (state.playerId === id) return;
  const hull = state.entities.get(state.playerId);
  if (!hull) return;
  state.entities.delete(state.playerId);
  hull.id = id;
  state.entities.set(id, hull);
  state.playerId = id;
}

/** What a Crucible fixture overwrites, kept so every other shot mounts over the seeded state. */
const BASELINE = structuredClone({
  run: state.run,
  ownedShips: state.player.ownedShips,
  moduleInventory: state.player.moduleInventory,
});
function restoreBaseline() {
  const copy = structuredClone(BASELINE);
  state.run = copy.run;
  state.player.ownedShips = copy.ownedShips;
  state.player.moduleInventory = copy.moduleInventory;
  for (const off of benchOwnerUnsubs.splice(0)) off();
  benchDraftOwner = null;
  benchOwnerLive = false;
}

/** The survivalDraft owner a Crucible surface reads, when the shot is one. */
let benchDraftOwner = null;
const benchOwnerUnsubs = [];
/** Set once the Crucible screen is mounted, so a draft resolved while seeding closes nothing. */
let benchOwnerLive = false;

/**
 * The owner's own bus. Opening a draft emits ui:pushScreen, which on the bench bus would mount the
 * screen a second time, so the owner talks to this instead: every event is dropped except the
 * wallet charge, answered the way runSession answers it (spent when the run wallet covers it,
 * rejected when it does not), so a purchase or a re-roll on the bench lands or is refused honestly.
 * A resolved draft closes the draft screen, which is what survivalRun's next phase does in a run.
 */
function benchOwnerBus(gameState) {
  return {
    on: () => () => {},
    emit(event, payload) {
      const owner = benchDraftOwner;
      if (['run:shopPurchased', 'run:draftPickRejected', 'run:refitChanged'].includes(event)) {
        bus.emit(event, payload);
        return;
      }
      if (event === 'run:draftResolved' && benchOwnerLive) {
        bus.emit('ui:closeScreen', { id: 'crucibleDraft' });
        return;
      }
      if (event !== 'run:spendRequested' || !owner || !gameState.run) return;
      const run = gameState.run;
      const credits = Number(payload && payload.credits) || 0;
      if (Number.isInteger(run.credits) && run.credits >= credits) {
        run.credits -= credits;
        owner._onSpent({ credits, reason: payload.reason, totalCredits: run.credits });
      } else {
        owner._onSpendRejected({ credits, reason: payload.reason, available: run.credits || 0 });
      }
    },
  };
}

/**
 * A Crucible run the in-run surfaces can read: the door's default starter (Ricochet Runner on the
 * Hornet), a run envelope that passes validateRunState, and the REAL survivalDraft owner. The
 * owner draws the offers, prices the re-roll and lists the hardpoints exactly as it does in a run,
 * for the Block hand, walk-out and Bench.
 */
function seedCrucibleRun(gameState, { ruleset, phase, wave, credits, score, fittings = null, spares = [], telemetry = null }) {
  const starter = COMBAT_LAB_STARTER_PACKAGES.find((entry) => entry.id === 'ricochet_runner');
  const fitted = [];
  for (const slot of starter.loadout) fitted[slot.slotIndex] = slot.defId;
  for (const [slotIndex, defId] of Object.entries(fittings || {})) fitted[Number(slotIndex)] = defId;
  for (let i = 0; i < fitted.length; i++) if (!fitted[i]) fitted[i] = null;
  gameState.player.ownedShips = [{ defId: starter.hullId, fittings: fitted }];
  gameState.player.activeShipIndex = 0;
  // Crucible launch grants the ephemeral run its arsenal before a stop.
  gameState.player.researchedNodes = TECH_NODES.map(node => node.id);
  gameState.player.moduleInventory = spares.map((defId, index) => ({ instanceId: 9100 + index, defId }));
  // Mint the same process-local lifetime the live run owner gives each transaction.
  // A bare schema record intentionally cannot authorize a preparation receipt.
  gameState.run = createRunState();
  const runOwner = Object.create(runSession);
  Object.assign(runOwner, { state: gameState, bus: { emit() {} } });
  runOwner.begin({ kind: 'survival', ruleset, seed: 4242, arenaId: 'helios_core' });
  const run = gameState.run;
  Object.assign(run, { arenaId: 'helios_core', phase, wave, credits, score, xp: wave * 110 });
  if (telemetry) run.telemetry = { ...(run.telemetry || {}), ...telemetry };
  gameState.run = run;
  const ownerBus = benchOwnerBus(gameState);
  const shipsOwner = Object.create(shipsSystem);
  Object.assign(shipsOwner, { state: gameState, bus: ownerBus, helpers: null, registry: null });
  const owner = Object.create(survivalDraft);
  Object.assign(owner, {
    state: gameState, bus: ownerBus, helpers: null, _unsubs: [],
    registry: { get: (name) => (name === 'ships' ? shipsOwner : null) },
  });
  owner._reset();
  benchDraftOwner = owner;
  if (phase === 'draft') owner._openDraft();
  else if (phase === 'refit') {
    const pilot = gameState.entities.get(gameState.playerId);
    if (pilot) Object.assign(pilot, { hull: 60, hullMax: 100 });
    owner._openRefit();
  }
  benchOwnerUnsubs.push(
    bus.on('run:draftPickRequested', (p) => owner.resolvePick(p)),
    bus.on('run:draftRerollRequested', () => owner.requestReroll()),
    bus.on('run:refitFitRequested', (p) => owner.refitFit(p)),
    bus.on('run:refitSellRequested', (p) => owner.refitSell(p)),
    bus.on('run:refitStripRequested', (p) => owner.refitStrip(p)),
  );
}

/**
 * OVH-01b — the Pilot Tree cards over a Swarm run at the between-round draft. The run carries a
 * dealt hand in run.pilot.offer exactly as the run owner leaves it; the bench stands in for the
 * owner's two intents (take a card / re-roll) with plain state edits, so --walk answers honestly
 * without the live node list (src/data/pilotLive.js is empty until effects ship). A second banked
 * pick deals a second hand after the first choice, as the owner does.
 *   pilot: 'full' (capstone + evolution + a tier card) | 'short' (purse under the re-roll price) |
 *          'two' (a hand of two) | 'capstone' (the longest sentence in the tree) |
 *          'ranked' (fh2-feel-swarm-curve-05: three rank-2 picks that compose with each other) |
 *          'legendary' (a rare-framed room legendary in the hand, as job 12 will deal it) |
 *          'work' (one trading, one mining, one building card) |
 *          'kiln' (the full hand with Kiln's bet for round 4 standing, as the run owner offers it)
 */
function seedPilotCardsShot(shot) {
  const variant = shot.pilot || 'full';
  seedCrucibleRun(state, { ruleset: 'swarm', phase: 'draft', wave: variant === 'deal' ? 1 : 3, credits: variant === 'short' ? 40 : variant === 'deal' ? 0 : 640, score: 1180 });
  const run = state.run;
  const hands = {
    // The ranked primitives (2026-12-08): +1 Shot is held once (this pick is rank 2 of 3), Bounce is
    // new (rank 1), Strong Mind is held twice (its last rank).
    full: [['gunner_plus_shot', 'gunner_bounce', 'conjurer_strong_mind'],
      ['bruiser_knockback', 'juggernaut_plating', 'evolution_orbital_saw']],
    short: [['gunner_hollow_point', 'rigger_crane', 'bruiser_billiards'], ['gunner_drum', 'ghost_cloak']],
    two: [['rigger_cheese_wire', 'conjurer_shove_rank'], ['conjurer_pull_rank']],
    capstone: [['bruiser_newtons_cradle', 'conjurer_implode', 'ghost_phantom'], ['gunner_drum']],
    work: [['builder_tight_packing', 'trader_golden_route', 'prospector_deep_assay'], ['builder_foundations', 'trader_bulk_ledger', 'prospector_motherlode']],
    // Each composes with a held partner. Plating is on its last rank, whose line is the longest there is.
    ranked: [['gunner_plus_shot', 'juggernaut_plating', 'gunner_rapid_fire'],
      ['gunner_flame', 'bruiser_knockback', 'juggernaut_plating']],
    legendary: [['legendary_domino', 'gunner_bounce', 'juggernaut_plating'],
      ['legendary_second_sun', 'gunner_pierce', 'conjurer_strong_mind']],
    // fh2-x-god-deck: the first earned hand (the deal), then the rope x ram and ram x mind pairs.
    deal: [['gunner_plus_shot', 'rigger_long_reel_rank', 'conjurer_wide_mind_rank'],
      ['evolution_freight_train', 'evolution_pile_driver', 'juggernaut_plating']],
  };
  const sequence = (hands[variant] || hands.full).map((cards) => cards.slice());
  run.level = 4;
  run.pilot = {
    nodes: variant === 'ranked'
      ? ['gunner_plus_shot', 'gunner_bounce', 'juggernaut_plating', 'juggernaut_plating', 'juggernaut_shield']
      : variant === 'legendary'
        ? ['gunner_steady_hands', 'gunner_bounce', 'juggernaut_plating']
        : variant === 'deal' ? []
        : ['gunner_steady_hands', 'bruiser_heavy_slugs', 'gunner_plus_shot', 'conjurer_strong_mind', 'conjurer_strong_mind'],
    points: variant === 'ranked'
      ? { gunner: 6, bruiser: 2, rigger: 2 }
      : variant === 'legendary'
        ? { gunner: 5, bruiser: 2, juggernaut: 3 }
        : variant === 'deal' ? {}
        : variant === 'two'
          ? { gunner: 5, rigger: 3, bruiser: 1 }
          : { gunner: 5, bruiser: 5, rigger: 5, conjurer: 1 },
    banked: 2,
    offer: { cards: sequence.shift(), rerolls: 0 },
  };
  if (variant === 'kiln') run.telemetry = { ...(run.telemetry || {}), kilnOffer: { id: 'clean', forWave: run.wave + 1 } };
  state.run = run;
  state.ui.pilotBreathHold = true;
  const commit = (event, payload) => bus.emit(event, payload);
  benchOwnerUnsubs.push(
    () => { state.ui.pilotBreathHold = false; },
    bus.on('run:pilotCardRequested', ({ index }) => {
      const pilot = state.run.pilot;
      const id = pilot.offer && pilot.offer.cards[index];
      if (!id) return;
      const branch = id.split('_')[0];
      pilot.nodes.push(id);
      if (id.startsWith('evolution')) { /* evolutions grant no branch point */ } else pilot.points[branch] = (pilot.points[branch] || 0) + 1;
      pilot.banked = Math.max(0, pilot.banked - 1);
      pilot.offer = pilot.banked > 0 && sequence.length ? { cards: sequence.shift(), rerolls: 0 } : null;
      commit('run:pilotCardChosen', { nodeId: id, banked: pilot.banked });
    }),
    bus.on('run:pilotRerollRequested', () => {
      const pilot = state.run.pilot;
      if (!pilot.offer || state.run.credits < 150) return;
      state.run.credits -= 150;
      pilot.offer = { cards: ['bruiser_stagger', 'gunner_quick_vent', 'rigger_long_reel'], rerolls: pilot.offer.rerolls + 1 };
      commit('run:pilotOfferRerolled', { cards: pilot.offer.cards });
    }),
  );
}

const PILOT_TREE_BENCH_NODES = Object.freeze({
  adventure: ['gunner_steady_hands', 'gunner_hollow_point', 'gunner_drum', 'rigger_long_reel', 'rigger_quick_latch',
    'rigger_crane', 'juggernaut_ballast', 'prospector_deep_bite', 'ghost_cloak'],
  swarm: ['bruiser_heavy_slugs', 'bruiser_stagger', 'bruiser_billiards', 'conjurer_quick_cast'],
  'run-over': ['gunner_steady_hands', 'gunner_hollow_point', 'gunner_drum', 'gunner_spin_up', 'gunner_execution',
    'rigger_long_reel', 'rigger_quick_latch', 'rigger_hummingbird', 'rigger_crane', 'evolution_orbital_saw', 'gunner_gold_thread'],
});
let pilotTreeRunSaved = null;
let pilotTreeIntentBound = false;
/** The bench has no run owner. Apply the same spend the Adventure screen asks for, so Take it changes the picture. */
function bindPilotTreeBenchIntent() {
  if (pilotTreeIntentBound) return;
  pilotTreeIntentBound = true;
  bus.on('pilot:nodeRequested', (payload) => {
    const run = state.run;
    if (run && run.kind && run.kind !== 'adventure') return;
    const pilot = state.player && state.player.pilot;
    if (!pilot || !(pilot.banked > 0)) return;
    const card = getPilotCard(payload && payload.nodeId);
    if (!card || !isPilotCardEligible(card, pilot, 'adventure')) return;
    pilot.nodes = (pilot.nodes || []).concat(card.id);
    pilot.points = { ...(pilot.points || {}) };
    if (card.kind !== 'evolution') pilot.points[card.branch] = (pilot.points[card.branch] || 0) + 1;
    pilot.banked -= 1;
  });
}
function seedPilotTreeShot(shot) {
  const kind = shot && shot.pilotTree;
  if (!kind) {
    delete state.player.pilot;
    if (pilotTreeRunSaved) { Object.assign(state.run, pilotTreeRunSaved); delete state.run.pilot; pilotTreeRunSaved = null; }
    return;
  }
  if (kind === 'fresh') {
    if (!pilotTreeRunSaved) pilotTreeRunSaved = { kind: state.run.kind, phase: state.run.phase, level: state.run.level };
    delete state.run.pilot;
    state.run.kind = 'adventure';
    state.run.phase = 'inactive';
    state.player.pilot = createAdventurePilot();
    bindPilotTreeBenchIntent();
    return;
  }
  const nodes = PILOT_TREE_BENCH_NODES[kind] || [];
  const points = {};
  for (const id of nodes) if (!id.startsWith('evolution_')) { const b = id.split('_')[0]; points[b] = (points[b] || 0) + 1; }
  if (kind === 'adventure') {
    delete state.player.pilot;
    state.player.pilot = { schema: 1, xp: 5200, level: 12, points, nodes: nodes.slice(), banked: 2, respecs: 0 };
    bindPilotTreeBenchIntent();
    return;
  }
  delete state.player.pilot;
  if (!pilotTreeRunSaved) pilotTreeRunSaved = { kind: state.run.kind, phase: state.run.phase, level: state.run.level };
  state.run.kind = 'survival';
  state.run.phase = kind === 'run-over' ? 'ended' : 'active';
  state.run.level = nodes.length + 1;
  state.run.pilot = { points, nodes: nodes.slice(), banked: 0, offer: null };
}

// fh2-feel-swarm-curve-31: the brief's example build — Shot 3, Bounce 2, Pierce 1, Flame 2 —
// held in the run's pilot record the way the run owner leaves it, so the held-ranks strip
// (pause brief, Run Over plate) is in the photograph, not just in a unit test.
const BENCH_HELD_RANK_NODES = Object.freeze([
  'gunner_plus_shot', 'gunner_plus_shot', 'gunner_plus_shot',
  'gunner_bounce', 'gunner_bounce',
  'gunner_pierce',
  'gunner_flame', 'gunner_flame',
]);
function seedHeldRanksPilot() {
  state.run.pilot = {
    points: { gunner: 8 },
    nodes: [...BENCH_HELD_RANK_NODES],
    banked: 0,
    offer: null,
  };
  state.run.level = BENCH_HELD_RANK_NODES.length + 1;
}

function seedCrucibleShot(screenId, shot) {
  if (screenId === 'pilotTree') {
    seedPilotTreeShot(shot);
    return;
  }
  if (screenId === 'pause' && shot.heldRanks) {
    seedCrucibleRun(state, { ruleset: 'swarm', phase: 'active', wave: 4, credits: 640, score: 1180 });
    seedHeldRanksPilot();
    const { wave, seed, arenaId, ruleset, credits } = state.run;
    const starter = COMBAT_LAB_STARTER_PACKAGES.find(entry => entry.id === 'ricochet_runner');
    writeSwarmResume({ wave, seed, arenaId, ruleset, ship: { defId: starter.hullId, loadout: starter.loadout },
      run: { wave: wave - 1, credits, telemetry: {} } });
    if (shot.slowOffer) state.render.slowOffer = 'bench';
    return;
  }
  if (screenId === 'pilotCards') {
    seedPilotCardsShot(shot);
    return;
  }
  // The Swarm door is simple for a pilot with no finished run, which every fresh bench profile is.
  // These two shots are of the full door, so their pilot has one run behind it; swarm-play stays new.
  if (shot.id.startsWith('crucible-door') || shot.id === 'rig-swarm') {
    try {
      const meta = loadCrucibleMeta();
      if (shot.firstDoor) meta.history = [];
      meta.records.lifetime.runs = shot.firstDoor ? 0 : 1;
      meta.records.lifetime.deepestWave = shot.firstDoor ? 0 : 3;
      meta.scrap = shot.scrap || { earned: 473, paid: {}, settled: ['bench'] };
      // Every hull but the first three has to be earned before the door will show it.
      if (shot.demoHull) meta.unlocks[shot.demoHull.replace('ship_', 'unlock_hull_')] = { condition: 'finished_run' };
      if (shot.id === 'crucible-door-all-ships' || shot.sevenShips) {
        for (const name of ['hornet', 'drifter', 'hawser', 'ironback', 'atlas', 'pelican', 'ranger']) {
          if (shot.sevenShips && ['atlas', 'pelican', 'ranger'].includes(name)) continue;
          meta.unlocks['unlock_hull_' + name] = { condition: 'finished_run' };
        }
      }
      if (shot.id === 'crucible-door-saucer-outline') meta.crossover.saucerFlown = true;
      if (shot.id === 'crucible-door-saucer-owned') meta.crossover.earned['hull:ship_saucer'] = { wave: 10 };
      saveCrucibleMeta(meta);
    } catch { /* a bench host without storage shows the first door */ }
    return;
  }
  // The demo end card reads the same transient the undock trigger writes (state.ui.demoEnd) and
  // the per-save earnings counter; seed both so the shot is the card a player sees, not a stub.
  if (screenId === 'demoEnd') {
    state.ui.demoEnd = { moduleDefId: 'mod_engine_fusion_m' };
    state.player.stats = state.player.stats || {};
    state.player.stats.creditsEarned = 1840;
    // The card reaches back to the Crucible record for its first fact — a player arrives here
    // through a finished run, so the meta carries a best line like the live route writes it.
    try {
      const meta = loadCrucibleMeta();
      saveCrucibleMeta({
        ...meta,
        bestLines: [{
          id: 'line:bench-demo-end', version: 1, points: 960, multiplier: 1, raw: null,
          bankId: null, tick: 4180, seed: BENCH_CRUCIBLE_RESULT.seed,
          recordRules: { mode: 'swarm', arenaId: 'helios_core', mutators: [], complete: true },
          // normalizeBestLine keeps only acts with an episode, a trick and evidence — a bare name
          // is dropped on load and the card loses its first fact.
          acts: [
            { episodeId: 'ep-1', trickId: 'stunt_shove', name: 'Shove', family: 'contact',
              tick: 1200, rootTick: 1180, points: 320, evidence: [{ kind: 'contact' }] },
            { episodeId: 'ep-2', trickId: 'stunt_slam', name: 'Slam', family: 'contact',
              tick: 2400, rootTick: 2360, points: 300, evidence: [{ kind: 'contact' }] },
            { episodeId: 'ep-3', trickId: 'stunt_field_pop', name: 'Field pop', family: 'field',
              tick: 4180, rootTick: 4100, points: 340, evidence: [{ kind: 'field' }] },
          ],
          videoAvailable: false, replayKind: 'causal_account',
        }],
      });
    } catch { /* a bench host without storage shows two facts, like a fresh profile does */ }
    return;
  }
  if (screenId === 'crucibleResults') {
    // The share band only exists for a remembered launch plus a recorded ghost, and the combo
    // band must disagree with the swarm kill chain the way the live plate did — a best chain of
    // 24 over a meter that saw only flat gun kills and no chained tricks.
    try {
      const setup = crucibleSetupFor({ seed: BENCH_CRUCIBLE_RESULT.seed });
      if (setup.ok && setup.value) requestCrucibleRun(bus, setup.value, BENCH_CRUCIBLE_RESULT.ruleset);
    } catch { /* the share band is dressing; the plate still mounts without it */ }
    try {
      const tape = {
        seed: BENCH_CRUCIBLE_RESULT.seed, hullId: 'ship_kestrel',
        frames: [
          { t: 0, x: 0, z: 0, r: 0 },
          { t: 90, x: 14, z: 8, r: 0.7 },
          { t: 180, x: 26, z: 3, r: 1.3 },
          { t: 270, x: 31, z: -6, r: 1.9 },
          { t: 360, x: 22, z: -14, r: 2.6 },
        ],
      };
      const hash = ghostHash(tape);
      const meta = loadCrucibleMeta();
      if (shot.id === 'run-over-test-flight') meta.crossover.saucerOffered = true;
      // CX-024: the ▲/▼ marks read against a player's own prior run, so the bench profile carries
      // one Swarm run: a round and a kill count this death beat, and a chain it fell short of —
      // both directions of the mark show in the one frame.
      const prior = {
        outcome: 'defeat', seed: 9001, arenaId: 'helios_core', ruleset: 'swarm',
        wave: 4, deepestWave: 4, wavesCleared: 4, kills: 18, bestChain: 30, score: 620,
        recordRules: { mode: 'swarm', arenaId: 'helios_core', mutators: [], complete: true },
      };
      const entries = ['ACE', 'B12', null].map((initials, i) => ({
        id: 'bench-' + i, initials, recordedAt: '2026-09-24T21:05:00.000Z',
        result: { ...prior, score: [1680, 920, BENCH_CRUCIBLE_RESULT.score][i],
          highestRoundEntered: 4, lastRoundCleared: 3, roundThreatBudget: 24, roundThreatResolved: 18,
          recordRules: { ...prior.recordRules, difficulty: 'authored', balanceRevision: 'bench',
            physicsRevision: 'bench', scoringRevision: 'bench', loadoutRules: 'bench', simulationAssistProfile: 'assisted' } },
      }));
      saveCrucibleMeta({
        ...meta,
        ...(shot.heldRanks ? { cabinet: { nextId: 4, entries } } : {}),
        // The pilot's Scrap once this run has been paid in.
        scrap: shot.scrap || { earned: benchCrucibleResult(shot).scrapTotal || 0, paid: {}, settled: ['a', 'b', 'c', 'd'] },
        history: [...(Array.isArray(meta.history) ? meta.history : []), prior],
        ghosts: {
          byHash: {
            [String(hash)]: {
              hash, seed: tape.seed, hullId: tape.hullId, frameCount: tape.frames.length,
              frames: tape.frames, recordedAt: '2026-09-24T21:05:00.000Z',
            },
          },
          lastHash: hash,
        },
      });
    } catch { /* a bench host without storage skips the ghost item */ }
    const combo = createComboState();
    combo.gunKills = BENCH_CRUCIBLE_RESULT.kills;
    state.stunts = { ...(state.stunts || {}), schemaVersion: 2, combo };
    // fh2-feel-swarm-curve-31: the run-over shot ends holding ranked picks, so the plate's
    // held-ranks strip under the build line is what a player who built Shot/Bounce meets.
    if (shot.heldRanks && state.run) seedHeldRanksPilot();
    return;
  }
  const ruleset = params.get('ruleset') || shot.ruleset || null;
  if (screenId === 'crucibleDraft') {
    seedCrucibleRun(state, { ruleset: 'block', phase: 'draft', wave: 3, credits: 64, score: 1180 });
    return;
  }
  if (screenId === 'crucibleRefit') {
    // A refit is where swapped-out picks wait: two spare guns for the open weapon hardpoint (so
    // the picker and its fire/shove comparison show) and a drive for the empty engine slot.
    const loadout = {
      fittings: { 3: 'mod_shield_booster_s' },
      spares: ['wpn_railgun_m', 'wpn_autocannon_s', 'mod_engine_fusion_m'],
    };
    seedCrucibleRun(state, ruleset === 'swarm'
      ? { ruleset: 'swarm', phase: 'refit', wave: 10, credits: 1240, score: 3040, telemetry: { tally: { rounds: 10 } }, ...loadout }
      : { ruleset: 'scored', phase: 'refit', wave: 30, credits: 240, score: 4820, ...loadout });
  }
}

/**
 * A gameOver shot (catalog `defeat: 'populated' | 'empty'`). The populated plate is told from a
 * REAL defeat receipt — `buildDefeatReceipt` over the bench state, a Reach raider entity, and a
 * lethal hull breach — so the attacker, faction, weapon, direction, recovery berth, cost and
 * cargo-loss lines all resolve through the game's own catalogs instead of a hand-shaped copy.
 * The sortie tape and "this hull lasted" read the same session telemetry ring the live route
 * feeds (`window.__SF_TELEMETRY__`), so the shot mounts a real ring: a deathLog entry and the
 * events that sortie actually logged.
 *
 * `defeat: 'empty'` mounts the same screen over a state with nothing recorded — the honest
 * empty plate, not a receipt with its fields blanked.
 */
const BENCH_KILLER_ID = 9;
let gameOverRestore = null;

function unseedGameOverShot(gameState) {
  if (!gameOverRestore) return;
  const restore = gameOverRestore;
  gameOverRestore = null;
  if (restore.killer) gameState.entities.set(BENCH_KILLER_ID, restore.killer);
  else gameState.entities.delete(BENCH_KILLER_ID);
  gameState.player.cargo = restore.cargo;
  gameState.player.stats = restore.stats;
  gameState.meta.playtimeS = restore.playtimeS;
  if (restore.saveSlots === undefined) delete gameState.save.slots;
  else gameState.save.slots = restore.saveSlots;
  if (gameState.combat) gameState.combat.lastPlayerDefeat = restore.defeat;
  window.__SF_TELEMETRY__ = restore.telemetry;
}

function seedGameOverShot(gameState, shot) {
  unseedGameOverShot(gameState);
  gameState.combat = gameState.combat || { beams: [] };
  gameOverRestore = {
    killer: gameState.entities.get(BENCH_KILLER_ID) || null,
    cargo: structuredClone(gameState.player.cargo),
    stats: structuredClone(gameState.player.stats),
    playtimeS: gameState.meta && gameState.meta.playtimeS,
    saveSlots: gameState.save ? gameState.save.slots : undefined,
    defeat: gameState.combat.lastPlayerDefeat || null,
    telemetry: window.__SF_TELEMETRY__ || null,
  };
  if (shot.defeat === 'empty') {
    gameState.combat.lastPlayerDefeat = null;
    window.__SF_TELEMETRY__ = null;
    return;
  }
  // A career a couple of hours old, ended on this hull's eighth minute — the ring, the career
  // record and the "Load latest" verb all have something true to say.
  gameState.meta.playtimeS = 9420;
  Object.assign(gameState.player.stats, {
    missionsDone: 3, kills: 12, tradesCount: 9, lifetimeProfit: 18400, biggestSingleProfit: 2200,
  });
  gameState.save = gameState.save || {};
  gameState.save.slots = {
    auto: { savedAt: '2026-09-15T20:41:02.000Z', playtimeS: 8600, sectorName: 'Helios Prime' },
  };
  // The manifest the recovery plan halves: 6u iron ore + 3u consumer goods is 4u lost.
  gameState.player.cargo = {
    items: { cmdty_ore_iron: 6, cmdty_consumer_goods: 3 },
    usedVolume: 9, usedMass: 6.3, capVolume: 40, capMass: 60,
  };
  // A real Reach raider astern of the player hull, so impactDirection reads AFT through the
  // same math the live hit ran — never a direction string authored into the fixture.
  const killer = {
    id: BENCH_KILLER_ID, type: 'ship', alive: true, team: 2, radius: 14, rot: 0.4,
    pos: { x: -58, y: 0, z: 12 }, vel: { x: 30, y: 0, z: 6 }, angVel: 0,
    factionId: 'faction_reach',
    data: { enemyTypeId: 'corsair_raider', defId: 'ship_hornet', callsign: 'REACH KITE' },
  };
  gameState.entities.set(BENCH_KILLER_ID, killer);
  const player = gameState.entities.get(gameState.playerId);
  const receipt = buildDefeatReceipt(gameState, player, BENCH_KILLER_ID, {
    weaponId: 'wpn_autocannon_m',
    dominantLayer: 'hull',
    context: 'combat',
    result: { after: { shield: 0, shieldMax: 100, armor: 0, armorMax: 30, hull: 0, hullMax: 100 } },
    packet: { hit: { pos: { x: -30, z: 6 } } },
  });
  gameState.combat.lastPlayerDefeat = receipt;
  // The black-box ring the tape scrubs: launch-to-loss with the events a real sortie logs.
  const lossAt = 9_000_000;
  window.__SF_TELEMETRY__ = {
    getSessionStats: () => ({
      deathLog: [{
        cause: 'ship:corsair_raider', killerName: 'Corsair Raider', killerType: 'corsair_raider',
        killerFaction: 'faction_reach', lifespanMs: 504_000, atMs: lossAt,
        telegraphed: true, telegraphLeadTicks: 25,
      }],
    }),
    getRecentEvents: () => [
      { atMs: 8_505_000, type: 'dock:docked', data: { stationId: 'station_helios' } },
      { atMs: 8_520_000, type: 'mission:accepted', data: {} },
      { atMs: 8_640_000, type: 'jump:arrive', data: { sectorId: 'sector_io_reach' } },
      { atMs: 8_800_000, type: 'entity:killed', data: { victimClass: 'pirate' } },
      { atMs: 8_900_000, type: 'economy:tradeCompleted', data: { side: 'sell' } },
      { atMs: 8_960_000, type: 'entity:killed', data: { victimClass: 'pirate' } },
    ],
  };
}

/**
 * Populated drill shots (catalog `drill: 'claimed' | 'build'`). The drill screen reads the drill
 * and asteroid-site owners through the registry; the bench wired neither, so every drill shot was
 * the "No claim" shell. These owners are the game's own systems over the bench state and bus
 * (Object.create, the way the Crucible and economy owners are built), and the seed below works a
 * claim through their own intents: a session, a staked site with a committed survey, Core + 2
 * machines joined by one lane, staged gauges, a half-full hold, and one ledger event.
 */
let benchDrillOwner = null;
let benchSitesOwner = null;
let worksBoard = null; // the display canvas a Works board draws on, opened by the first claimed shot
let drillBaseline = null;
/** Bench rock id: nowhere near the seeded hull (0/1), the contacts, or the chart's traffic. */
const BENCH_DRILL_ASTEROID_ID = 5001;
/** The build row, just under the rover spawn (col 14, row 0): Core, lane, extractor, lane, refinery. */
const BENCH_DRILL_ROW = Object.freeze([[14, 1], [15, 1], [16, 1], [17, 1], [18, 1]]);
// A service tunnel keeps every installation physically reachable after the Core occupies the
// entrance to the machine row. Machines are solid, so a one-cell factory cannot be its own aisle.
const BENCH_DRILL_BYPASS = Object.freeze([[15, 0], [16, 0], [17, 0], [18, 0]]);

async function ensureDrillOwners() {
  if (benchDrillOwner && benchSitesOwner) return;
  const [{ drill }, { asteroidSites }] = await Promise.all([
    import('../src/systems/drill.js'),
    import('../src/systems/asteroidSites.js'),
  ]);
  benchDrillOwner = Object.create(drill);
  benchDrillOwner.init({ state, bus, registry });
  benchSitesOwner = Object.create(asteroidSites);
  benchSitesOwner.init({ state, bus, registry });
}

function unseedDrillShot(gameState) {
  if (!drillBaseline) return;
  const base = drillBaseline;
  drillBaseline = null;
  gameState.drill = base.drill;
  gameState.sites = base.sites;
  gameState.player.cargo = base.cargo;
  gameState.player.credits = base.credits;
  gameState.player.researchedNodes = base.researched;
  gameState.ui.pendingDrillAsteroidId = base.pendingDrill;
  gameState.entities.delete(BENCH_DRILL_ASTEROID_ID);
  gameState.entityList = gameState.entityList.filter((e) => e && e.id !== BENCH_DRILL_ASTEROID_ID);
  // The owners cache per-site runtimes by site id; a re-seed mints the same ids, so drop them.
  try { benchSitesOwner?._rt?.clear?.(); } catch { /* a bench without the owner has no cache */ }
  try { benchSitesOwner?._surveyByAsteroid?.clear?.(); } catch { /* same */ }
}

async function seedDrillShot(gameState, kind = 'claimed') {
  await ensureDrillOwners();
  // Idempotent: a walk re-mounts the same shot, and installs are not re-runnable (the Core is
  // unique, the first install needs the rover beside it, materials are consumed) — restore the
  // baseline, then seed fresh.
  unseedDrillShot(gameState);
  drillBaseline = {
    drill: gameState.drill,
    sites: structuredClone(gameState.sites),
    cargo: structuredClone(gameState.player.cargo),
    credits: gameState.player.credits,
    researched: (gameState.player.researchedNodes || []).slice(),
    pendingDrill: gameState.ui.pendingDrillAsteroidId || null,
  };
  const { tileIndex } = await import('../src/systems/drill.js');
  const asteroidId = BENCH_DRILL_ASTEROID_ID;
  const ent = {
    id: asteroidId, type: 'asteroid', alive: true, team: 0, radius: 26,
    pos: { x: 1200, y: 0, z: -600 }, vel: { x: 0, y: 0, z: 0 },
    data: { typeId: 'ast_common_rock', yieldU: 240 },
  };
  gameState.entities.set(asteroidId, ent);
  gameState.entityList.push(ent);
  // Fund the Core + extractor + refinery out of the hold, the way a prepared launch would.
  const items = gameState.player.cargo.items;
  items.cmdty_regocrete = (items.cmdty_regocrete || 0) + 40;
  items.cmdty_control_unit = (items.cmdty_control_unit || 0) + 10;
  items.cmdty_refined_metals = (items.cmdty_refined_metals || 0) + 20;
  // (a) open a drill session via the drill sys (tethered rover, approach complete).
  if (!benchDrillOwner.begin(asteroidId)) throw new Error('seedDrillShot: drill.begin refused the bench rock');
  // Hollow the build row — the bore the session's first minutes cut — and record it the way
  // drill.js does, so the durable runtime field agrees with the live one.
  const d = gameState.drill;
  const cleared = new Set(ent.data.drillCleared || []);
  for (const [col, row] of [...BENCH_DRILL_ROW, ...BENCH_DRILL_BYPASS]) {
    if (d.field[col] && d.field[col][row]) {
      d.field[col][row] = { type: 'empty', hp: 0, maxHp: 0, ore: null, hazard: false, tierReq: 1, hardness: 0 };
    }
    cleared.add(tileIndex(col, row));
  }
  ent.data.drillCleared = [...cleared].sort((a, b) => a - b);
  // The heat variant: dig the whole machine row's rings hollow (rows 0-2 across the seats below)
  // so the live thermal tick faults the seeded machines — the still must show the heat tick ring.
  if (kind === 'heat') {
    for (let col = 12; col <= 20; col++) {
      for (let row = 0; row <= 2; row++) {
        if (d.field[col] && d.field[col][row]) {
          d.field[col][row] = { type: 'empty', hp: 0, maxHp: 0, ore: null, hazard: false, tierReq: 1, hardness: 0 };
        }
        cleared.add(tileIndex(col, row));
      }
    }
    ent.data.drillCleared = [...cleared].sort((a, b) => a - b);
  }
  // (b)+(c) stake the claim — the first install anchors the site and commits the survey with its
  // formation cells — and raise Core + 2 machines, joined by one lane.
  const core = benchSitesOwner.installMachine({ asteroidId, defId: 'sm_massline_core', col: 14, row: 1 });
  if (!core.ok) throw new Error('seedDrillShot: Core refused (' + core.reason + ')');
  const ext = benchSitesOwner.installMachine({ asteroidId, defId: 'sm_extractor', col: 16, row: 1 });
  if (!ext.ok) throw new Error('seedDrillShot: extractor refused (' + ext.reason + ')');
  const ref = benchSitesOwner.installMachine({ asteroidId, defId: 'sm_refinery', col: 18, row: 1 });
  if (!ref.ok) throw new Error('seedDrillShot: refinery refused (' + ref.reason + ')');
  const site = benchSitesOwner.getSite(core.siteId);
  benchSitesOwner.setOverlay(site.id, 'lane', 15, 1, true);
  benchSitesOwner.setOverlay(site.id, 'lane', 17, 1, true);
  // Two real ticks, so each machine carries the status the game would give it. In the heat
  // variant this is also what makes the hollow-ringed machines fault.
  benchSitesOwner._tickSite(site, 1, gameState);
  benchSitesOwner._tickSite(site, 1, gameState);
  // (d) heat ~40%, charge ~65%, half-full hold, one ledger event. The build-row bore paid
  // ore — the crest yield reads it, and the ore sits in the half-full hold below.
  d.drillTemp = 40;
  d.drillEnergy = 65;
  d.yieldLog = { cmdty_ore_iron: 12 };
  items.cmdty_ore_iron = (items.cmdty_ore_iron || 0) + 24;
  gameState.player.cargo.usedVolume = Math.round((gameState.player.cargo.capVolume || 40) / 2);
  site.ledger = [{
    t: Math.round((gameState.simTime || 0) * 10) / 10,
    kind: 'good',
    text: 'Massline Core online — this asteroid is now a permanent site.',
  }];
  gameState.ui.pendingDrillAsteroidId = asteroidId;
  return kind;
}

/** After mount: the screen's own begin() re-opened the session, resetting gauges and yield —
 *  re-assert them, open the build palette for the -build variant, and refresh so the still is
 *  the state. */
function settleDrillShot(gameState, shot, screen, ctx) {
  if (gameState.drill) {
    gameState.drill.drillTemp = 40;
    gameState.drill.drillEnergy = 65;
    gameState.drill.yieldLog = { cmdty_ore_iron: 12 };
  }
  if (shot.drill === 'build') {
    // The console's own build toggle (asteroidController: KeyB), the way a player opens it.
    document.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyB', key: 'b', bubbles: true, cancelable: true }));
  }
  if (shot.drill === 'site') document.querySelector('.ast-screen .aw-drawer-tab[data-tab="site"]')?.click();
  screen.refresh?.(ctx);
}

/**
 * Populated base shots (catalog `base: 'claimed'`). The base screen reads the claims owner for
 * the body named by state.ui.pendingClaimBodyId; the bench wired neither, so every base shot was
 * the "No body selected" card. This stakes an authored L-class site through the owner's own
 * intents, builds 2 of 5 module slots, commissions a relay identity, stocks the store through
 * the hold, and puts a convoy mid-leg in the exact shape a dispatch writes.
 */
let benchClaimsOwner = null;
let baseBaseline = null;

async function ensureClaimsOwner() {
  if (benchClaimsOwner) return benchClaimsOwner;
  const { claims } = await import('../src/systems/claims.js');
  benchClaimsOwner = Object.create(claims);
  benchClaimsOwner.init({ state, bus, registry });
  return benchClaimsOwner;
}

function unseedBaseShot(gameState) {
  if (!baseBaseline) return;
  const base = baseBaseline;
  baseBaseline = null;
  gameState.claims = base.claims;
  gameState.player.credits = base.credits;
  gameState.player.cargo = base.cargo;
  gameState.player.researchedNodes = base.researched;
  gameState.ui.pendingClaimBodyId = base.pendingClaim;
  gameState.simTime = base.simTime;
}

async function seedBaseShot(gameState, kind = 'claimed') {
  const owner = await ensureClaimsOwner();
  // Idempotent (see seedDrillShot): claim() refuses an already-claimed POI.
  unseedBaseShot(gameState);
  baseBaseline = {
    claims: structuredClone(gameState.claims),
    credits: gameState.player.credits,
    cargo: structuredClone(gameState.player.cargo),
    researched: (gameState.player.researchedNodes || []).slice(),
    pendingClaim: gameState.ui.pendingClaimBodyId || null,
    simTime: gameState.simTime,
  };
  const { CLAIMABLE_BODY_SITES } = await import('../src/data/claimableBodies.js');
  const { stableRecordId, RECORD_KIND } = await import('../src/world/worldRecords.js');
  // The run is 72 minutes in (footprint precedent): receipts read minutes old, the convoy mid-leg.
  gameState.simTime = 4320;
  gameState.player.credits = 200000;
  const researched = new Set(gameState.player.researchedNodes || []);
  researched.add('tech_outpost_charter');
  gameState.player.researchedNodes = [...researched];
  const poi = CLAIMABLE_BODY_SITES.find((s) => s.id === 'poi_claim_lacuna');
  if (!poi || !owner.claim(poi)) throw new Error('seedBaseShot: claim refused');
  const body = gameState.claims.bodies[gameState.claims.bodies.length - 1];
  body.slots = 5;
  if (!owner.buildModule(body.id, 'mod_depot')) throw new Error('seedBaseShot: depot refused');
  if (!owner.buildModule(body.id, 'mod_defense')) throw new Error('seedBaseShot: defense refused');
  if (!owner.specialize(body.id, 'spec_relay')) throw new Error('seedBaseShot: specialize refused');
  // Stored goods travel the owner path (hold → site store).
  gameState.player.cargo.items.cmdty_ore_iron = (gameState.player.cargo.items.cmdty_ore_iron || 0) + 200;
  owner.deliverToClaim(body.id, 'cmdty_ore_iron', 150);
  // One convoy in flight, in the exact shape a relay dispatch writes (claims.js).
  const t = gameState.simTime || 0;
  const qty = 60;
  const dest = 'station_helios';
  body.spec.store.input.cmdty_ore_iron = Math.max(0, (body.spec.store.input.cmdty_ore_iron || 0) - qty);
  if (body.spec.store.input.cmdty_ore_iron <= 0) delete body.spec.store.input.cmdty_ore_iron;
  body.spec.convoySeq = 1;
  body.spec.convoy = {
    goodId: 'cmdty_ore_iron', qty, destStationId: dest, departedAt: t - 30, arriveAt: t + 60,
    convoyId: body.id + ':cv1',
    bodyId: body.id,
    worldRecordId: stableRecordId(
      (gameState.meta && gameState.meta.seed) || 1,
      body.sectorId || gameState.world.currentSectorId || 'sector',
      RECORD_KIND.CONVOY,
      'claim-convoy:' + body.id + ':1',
    ),
    manifested: false,
    entityId: null,
  };
  owner._receipt(body, 'convoy_dispatched', 'Convoy away — ' + qty + 'u to ' + (owner._stationName(dest) || dest),
    { goodId: 'cmdty_ore_iron', qty, destStationId: dest });
  gameState.ui.pendingClaimBodyId = body.id;
  return kind;
}

/**
 * Owned-outpost fixture for the automation shot (catalog `outposts: 'stocked'`): one in-range
 * fuelsynth with stock, inputs and a sale history, one distressed habhub in another sector.
 * Covers every outpost verb state — enabled primaries in range, range/tooltip-disabled verbs
 * and arrears-resume out of range.
 */
function seedAutomationShot(gameState) {
  const a = gameState.automation;
  const pilot = gameState.entities.get(gameState.playerId);
  const px = (pilot && pilot.pos && pilot.pos.x) || 0;
  const pz = (pilot && pilot.pos && pilot.pos.z) || 0;
  gameState.player.credits = Math.max(gameState.player.credits || 0, 200000);
  const cargo = gameState.player.cargo;
  Object.assign(cargo.items, { cmdty_gas_hydrogen: 30, cmdty_ore_iron: 20, cmdty_silicate: 10 });
  cargo.usedVolume = Math.max(cargo.usedVolume || 0, 20);
  a.outposts = [
    {
      id: 9001, defId: 'outpost_fuelsynth', level: 2,
      sectorId: gameState.world.currentSectorId,
      pos: { x: px + 140, y: 0, z: pz + 90 },
      recipeId: 'outpost_fuelsynth', storage: 120, storageGoodId: 'cmdty_fuel_cells',
      storageCap: 400, defense: 15, upkeepPerMin: 40, autoSell: true, raidCooldown: 0,
      status: 'producing', ratePerMin: 3259, // 42 fuel cells a minute at the local price less a fifth
      production: {
        status: 'producing', actualRate: 0.7, requestedRate: 0.7,
        outputGoodId: 'cmdty_fuel_cells', localFeeders: 0,
        consumedByGood: { cmdty_gas_hydrogen: 0.7, cmdty_ore_iron: 0.7, cmdty_silicate: 0.7 },
        missingByGood: {},
      },
      inputStock: { cmdty_gas_hydrogen: 60, cmdty_ore_iron: 45, cmdty_silicate: 30 },
      saleStationId: 'station_helios', saleBlock: null, saleSequence: 1,
      lastSale: { id: 'bench-sale-9001', sequence: 1, kind: 'goods', quantity: 60, credited: 5820 },
      totalSoldUnits: 210, totalSaleCredits: 18420,
    },
    {
      id: 9002, defId: 'outpost_habhub', level: 1,
      sectorId: 'sector_ceres_belt', pos: { x: 0, y: 0, z: 0 },
      recipeId: 'outpost_habhub', storage: 0, storageGoodId: null,
      storageCap: 1500, defense: 30, upkeepPerMin: 90, autoSell: false, raidCooldown: 0,
      status: 'distressed', ratePerMin: 0,
      inputStock: {}, saleStationId: null, saleBlock: null,
      totalSoldUnits: 0, totalSaleCredits: 2400,
    },
  ];
  a.accumulators = { ...(a.accumulators || {}), upkeepDebt: 540 };
}

/** The board of a player who has just bought his first drone, and owns nothing else. */
function seedFirstDroneShot(gameState) {
  const a = gameState.automation;
  a.outposts = [];
  a.traders = [];
  a.accumulators = { ...(a.accumulators || {}), upkeepDebt: 0 };
  a.drones = [{
    id: 'bench-drone-1', defId: 'drone_mk1', status: 'mining', ratePerMin: 336, buffer: 14, fuel: 62, fuelMax: 100,
    sectorId: gameState.world.currentSectorId, entityIds: [], count: 1,
  }];
}

// Match newGameStartTransition, saveSystem and the boot-menu handoff.
const BENCH_LOADING_STAGES = [
  { id: 'preparing-run', progress: .08, label: 'Preparing flight systems' },
  { id: 'authored-library', progress: .25, label: 'Loading the ships' },
  { id: 'authored-visuals', progress: .5, label: 'Building the opening scene' },
  { id: 'render-pipelines', progress: .78, label: 'Preparing the visuals' },
];

let benchLoadingPresenter = null;

async function ensureBenchLoadingDom() {
  // Parse inertly. The bench never runs the page's entry scripts.
  const response = await fetch('../index.html');
  const page = new DOMParser().parseFromString(await response.text(), 'text/html');
  const overlay = page.getElementById('boot-overlay');
  document.getElementById('boot-overlay')?.remove();
  document.body.appendChild(overlay);
  return overlay;
}

function hideBenchLoading() {
  try { benchLoadingPresenter?.destroy(); } catch { /* overlay teardown is best-effort */ }
  benchLoadingPresenter = null;
  const overlay = document.getElementById('boot-overlay');
  if (overlay) {
    overlay.classList.add('hidden');
    overlay.style.display = 'none';
  }
}

async function mountLoadingShot(shot = {}) {
  if (shot.loading === 'reconnecting') {
    setRuntimeReconnecting(document, 'graphics', true);
    return;
  }
  const overlay = await ensureBenchLoadingDom();
  overlay.classList.remove('hidden');
  overlay.style.display = 'flex';
  if (shot.loading === 'interrupted') {
    const { createRuntimeFailurePresenter } = await import('../src/ui/runtimeFailurePresenter.js');
    benchLoadingPresenter = createRuntimeFailurePresenter({ document });
    benchLoadingPresenter.show();
    return;
  }
  const { createLoadingPresenter } = await import('../src/ui/loadingPresenter.js');
  try { benchLoadingPresenter?.destroy(); } catch { /* a re-mounted shot replaces the presenter */ }
  benchLoadingPresenter = createLoadingPresenter({ document, bus, state });
  // LOADING-02: the launch names its place first, as the game's own game:new / game:load do.
  const kind = (shot && shot.loading) || 'restore';
  // The presenter follows the game's mode: a launch is 'loading' (the bench state otherwise flies).
  const benchPriorMode = state.mode;
  state.mode = kind === 'opening-screen' ? 'menu' : kind === 'boot' ? 'boot' : 'loading';
  if (kind === 'swarm' || kind === 'failed') bus.emit('game:new', { crucibleLaunch: true, crucibleSetup: { survivalRuleset: 'swarm', survivalSetup: { arenaId: 'helios_core' } } });
  else if (kind === 'adventure') bus.emit('game:new', { name: 'Wren', starter: 'starter_hitch', shipId: 'ship_kestrel', difficulty: 'standard' });
  else if (kind === 'restore') {
    bus.emit('game:load', { slot: 'quick' });
    bus.emit('save:envelopePrepared', { slot: 'quick', data: { player: { activeShipIndex: 0, ownedShips: [{ defId: 'ship_kestrel' }] } } });
  }
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const stages = kind === 'opening-screen'
    ? [{ id: 'opening-screen', progress: .35, label: 'Starting a new game.', reset: true }]
    : kind === 'boot' || kind === 'startup-failed'
      ? [{ id: 'boot-modules', progress: .1, ceiling: .14 }]
    : kind === 'restore'
      ? [{ id: 'restoring-save', progress: .17, label: 'Restoring flight state', detail: 'Opening your save', transition: 'continue' }]
      : BENCH_LOADING_STAGES;
  for (const stage of stages) {
    bus.emit('game:loadingProgress', { ...stage });
    await sleep(100);
  }
  // POLISH-2: the counted pass a real load runs (`Uploading the textures — n of m`). The still is
  // the state FRAME-QA-2 row 3 caught: the last texture landed while the bar held its stage share.
  if (shot && shot.counted) {
    const { beginBootWork } = await import('../src/core/bootWork.js');
    bus.emit('game:loadingProgress', {
      id: 'render-pipelines', progress: 0.86, ceiling: 0.90,
      label: 'Warming the lights', detail: '',
    });
    await sleep(120);
    const work = beginBootWork(state.render, 'textures', 11);
    for (let done = 1; done <= 11; done++) {
      work.update(done);
      await sleep(20);
    }
    await sleep(500);
  }
  // The bar chases each stage through the presenter's easing; hold the shot until it has settled.
  await sleep(1500);
  if (kind === 'startup-failed') {
    const { presentStartupFailure } = await import('../src/ui/bootStartupFailure.js');
    presentStartupFailure({ overlay, error: new Error('A flight system did not load.'), reload() {} });
  }
  if (kind === 'failed') bus.emit('game:startFailed', { code: 'SIM_WORKER_UNAVAILABLE', stage: 'render-pipelines', error: 'bench' });
  state.mode = benchPriorMode;
  note('— loading mounted: ' + kind);
}

function closeTopScreen(next) {
  screensEl.innerHTML = '';
  currentScreen = null;
  current = next;
  if (stack.length && stack[stack.length - 1] === 'crucibleRefit') stack.pop();
}

/** Bus + manager stubs: every intent a control emits is logged, and the ones the bench can honour
 *  (push/pop/replace a screen) actually navigate here, so the bench walks like the game does. */
const listeners = new Map();
const bus = {
  on(key, fn) {
    if (!listeners.has(key)) listeners.set(key, new Set());
    listeners.get(key).add(fn);
    return () => listeners.get(key)?.delete(fn);
  },
  off(key, fn) { listeners.get(key)?.delete(fn); },
  emit(key, payload = {}) {
    if (key === 'ui:pushScreen' && payload && payload.id) {
      if (isMapScreenId(payload.id)) {
        openGalaxyMap({ state, bus, screenManager: manager }, {
          ...payload, screenId: payload.id, source: payload.source || 'ui:pushScreen',
        });
      } else void goto(payload.id);
      return;
    }
    if (key === 'ui:popScreen') { void back(); return; }
    if (key === 'ui:replaceScreen' && payload && payload.id) { stack.length = 0; void goto(payload.id); return; }
    if (key === 'ui:closeScreen' && payload && payload.id && manager.top() === payload.id) {
      note('ui:closeScreen(' + payload.id + ')');
      closeTopScreen('closed');
      return;
    }
    if (key === 'run:refitCloseRequested' && current === 'crucibleRefit') {
      note('run:refitCloseRequested()');
      closeTopScreen('closed');
      return;
    }
    if (key === 'run:extractionRequested' && current === 'crucibleRefit') {
      note('run:extractionRequested()');
      if (state.run && state.run.kind === 'survival') state.run.phase = 'ended';
      closeTopScreen('ended');
      return;
    }
    const shape = payload && typeof payload === 'object' ? Object.keys(payload).slice(0, 4).join(', ') : '';
    note(`${key}(${shape})`);
    for (const fn of listeners.get(key) || []) fn(payload);
  },
};
window.__BENCH_BUS = bus;
/** Reseed a mounted Footprint with another record ('wanted' | 'marked' | 'clean' | 'empty' | 'loading') and refresh it. */
window.__benchFootprint = (kind) => {
  seedFootprintShot(state, kind);
  if (current === 'footprint' && currentScreen) currentScreen.refresh?.({ state, bus, screenManager: manager, registry, screenMemory });
  return kind;
};
/** Refresh the mounted screen once, the way uiRoot's cadence does in the game (a probe that moves state
 *  the screen reads — the heat system's escape clock, say — calls this to see the screen follow it). */
window.__benchRefresh = () => { currentScreen?.refresh?.({ state, bus, screenManager: manager, registry, screenMemory }); return current; };
const manager = {
  pushScreen(id) { void goto(id); },
  popScreen() { void back(); },
  replaceScreen(id) { stack.length = 0; void goto(id); },
  closeAll() { stack.length = 0; screensEl.innerHTML = ''; },
  // Match ScreenManager.hasScreen(id): availability belongs to the loader registry,
  // not the navigation stack (which is still empty during the first title mount).
  hasScreen(id) { return Object.hasOwn(SCREENS, id) && typeof SCREENS[id] === 'function'; },
  isOpen(id) { return stack.includes(id); },
  top() { return stack[stack.length - 1] || null; },
  getActiveScreenDef() { return currentScreen; },
};
/** The defeat receipt the fixture's death is told from. The sentences below come from the same
 *  survivalResults builders a live run uses, so the plate cannot drift from what a player reads. */
const BENCH_DEFEAT_RECEIPT = Object.freeze({
  attacker: 'Reaver Corsair', faction: 'Crimson Reach', weapon: 'Heavy Autocannon M',
  direction: 'AFT', dominantLayer: 'hull', closingHullsPerS: 1.4,
});

const BENCH_PICKS = Object.freeze([
  Object.freeze({ verb: 'Volume', defId: 'wpn_autocannon_m', wave: 2 }),
  Object.freeze({ verb: 'Pierce', defId: 'wpn_railgun_m', wave: 4 }),
  Object.freeze({ verb: 'Screen', defId: 'wpn_flak_turret_s', wave: 6 }),
]);

/** A filled flight record so --shot=crucibleResults is the plate a player sees, not the empty. */
import { ENEMY_JOB_WORDS } from '../src/data/enemyJobs.js';
import { swarmCourseFor } from '../src/data/swarmCourse.js';
const BENCH_CRUCIBLE_RESULT = Object.freeze({
  outcome: 'defeat', seed: 4242, arenaId: 'helios_core', ruleset: 'swarm',
  wave: 6, deepestWave: 6, wavesCleared: 5, kills: 31, durationS: 252, score: 1240, credits: 88, xp: 640, level: 4,
  bestChain: 24, bestChainPoints: 960, lastRoundCleared: 5, remainingEnemies: 6,
  roundThreatResolved: 18, roundThreatBudget: 24,
  picks: BENCH_PICKS,
  headline: deathSentence(BENCH_DEFEAT_RECEIPT, { wave: 6 }),
  buildName: buildNameFor(BENCH_PICKS),
  buildCode: buildCodeFor(BENCH_PICKS),
  death: {
    causeText: deathCauseText(BENCH_DEFEAT_RECEIPT),
    // A witnessed tell: telegraphWord() names it in sentence case.
    telegraphName: 'Weapon charge', telegraphLeadMs: 420, telegraphSource: 'witnessed',
    counterplay: counterplayFor(BENCH_DEFEAT_RECEIPT),
  },
  moments: storyMomentsFor({
    bestChain: 24, chainWave: 4,
    waveStats: [{ wave: 4, kills: 7 }, { wave: 6, kills: 11 }],
    heaviestHit: { amount: 18.4, weapon: 'Heavy Autocannon M' },
  }),
  bestMoment: bestMomentFor({
    stuntKills: [{ name: 'Rock Discovery', trickId: 'rock_discovery', points: 50, victim: 'Wasp', wave: 4 }],
    bestChain: 24, chainWave: 4,
    waveStats: [{ wave: 4, kills: 7 }, { wave: 6, kills: 11 }],
  }),
  defeat: {
    attacker: 'Reaver Corsair', faction: 'Crimson Reach', weapon: 'Heavy Autocannon M',
    direction: 'AFT', dominantLayer: 'hull', cause: 'Reaver Corsair · Crimson Reach · hull breach',
    fatalSummary: 'Final hit from Reaver Corsair · aft hull breach.',
    vitalsPct: { shield: 0, armor: 0, hull: 0 },
  },
  damageTrail: [
    ...Array.from({ length: 3 }, () => ({ attackerId: 11, weaponId: 'wpn_pulse_laser_s', amount: 3, type: 'energy' })),
    { attackerId: null, weaponId: null, amount: 7.1, type: 'collision' },
    { attackerId: 9, weaponId: 'wpn_autocannon_m', amount: 17.9, type: 'kinetic' },
  ],
});

/** The round-30 Swarm win (C01-03): the plate whose foot offers Take the win / Keep going. */
const BENCH_CRUCIBLE_WIN = Object.freeze({
  ...BENCH_CRUCIBLE_RESULT,
  outcome: 'victory', ruleset: 'swarm', wave: 30, deepestWave: 30, wavesCleared: 30, kills: 412,
  score: 48210, credits: 5200, xp: 9100, level: 11, lastRoundCleared: 30, remainingEnemies: 0,
  roundThreatResolved: 220, roundThreatBudget: 220, headline: 'The Pit is cleared.',
  death: null, defeat: null, damageTrail: [],
});

/** CX-024: the run ended early (End run from pause) — no death, so the plate's right half is
 *  the "Your run" panel. Retired is the live shape: outcome aborted, stopReason player_retired. */
const BENCH_CRUCIBLE_EARLY = Object.freeze({
  ...BENCH_CRUCIBLE_RESULT,
  outcome: 'aborted', stopReason: 'player_retired', headline: 'You retired at wave 6.',
  death: null, defeat: null, damageTrail: [],
});

/** The results plate the shot asks for: the death (default), the early end, or the round-30 win. */
function benchCrucibleResult(shot) {
  const result = benchRunResult(shot);
  return shot?.kept ? { ...result, cabinetEntryId: null, scrapKept: shot.kept, scrapTotal: 0 } : result;
}
function benchRunResult(shot) {
  if (shot?.walked) return { ...BENCH_CRUCIBLE_EARLY, outcome: 'extracted', stopReason: 'extracted',
    wave: 10, roundsCleared: 10, wavesCleared: 10, scrapKept: 212, scrapTotal: 212 };
  if (shot && shot.win) {
    // Exercise the three-action plate with a real encoded clip. The default
    // defeat shot still covers a result with no recorded relay.
    const recorder = createKillcamRecorder();
    const entityList = [0, 1, 2].map(id => ({
      id: id + 1, type: 'ship', team: id ? 2 : 0, alive: true, radius: 6,
      pos: { x: 0, z: 0 }, rot: 0, data: { silhouette: id ? 'dart' : 'kestrel' },
    }));
    for (let tick = 1; tick <= 120; tick++) {
      entityList[1].pos.x = 30 + tick;
      entityList[2].pos.x = 120;
      if (tick >= 90) entityList[2].alive = false;
      recorder.note({ tick, entityList, playerId: 1, run: { kind: 'survival', phase: 'active' } });
    }
    return { ...BENCH_CRUCIBLE_WIN, highlight: encodeKillcamTape(recorder), scrapKept: 14820, scrapTotal: 16240,
      bestMoment: { kind: 'relay', source: 'Reaver', victim: 'Wasp', line: 'Round 4' } };
  }
  if (shot && shot.early) return BENCH_CRUCIBLE_EARLY;
  if (shot?.id === 'run-over-flown') return { saucerFlight: true, ruleset: 'swarm', seed: BENCH_CRUCIBLE_RESULT.seed };
  const course = swarmCourseFor(7, BENCH_CRUCIBLE_RESULT.arenaId);
  return { ...BENCH_CRUCIBLE_RESULT, ...(shot?.heldRanks ? {
    cabinetEntryId: 'bench-2', scrapKept: 261, scrapTotal: 473, unlocksEarned: [{ label: 'Physics Toolkit' }],
    durationS: 4782, kills: 1248, bestChain: 112,
    bestMoment: { kind: 'relay', source: 'Wrecking Ball', victim: 'Wasp Swarmer', line: 'Round 4' },
  } : {}), teach: {
    killerAnswer: ENEMY_JOB_WORDS.skirmish.answer,
    nextRound: course ? 'Round 7, ' + course.name + ' · ' + (course.question || course.twist) : null,
  } };
}

/** The Market and the berth's Service strip quote through the game's own economy owner, over the
 *  bench state and bus (built on first ask, once per page): the docked station's exchange is real,
 *  so a commodity is buyable at rest and confirmed trades/services settle through the same ui:buy,
 *  ui:sell and ui:service intents the game handles. */
let benchEconomy = null;
function benchEconomyOwner() {
  if (!benchEconomy) {
    benchEconomy = Object.create(economySystem);
    benchEconomy.init({ state, bus, helpers: null, registry });
  }
  if (state.ui.dockedStationId) benchEconomy.ensureMarket(state.ui.dockedStationId);
  return benchEconomy;
}
const registry = {
  get(name) {
    if (name === 'economy') return benchEconomyOwner();
    if (name === 'ui') return { screenManager: manager, manager, hud: window.__benchHud || null };
    if (name === 'survivalResults') return { lastResult: () => benchCrucibleResult(currentShot) };
    if (name === 'survivalDraft') return benchDraftOwner;
    // Populated drill/base shots mount over real owners (seedDrillShot / seedBaseShot below).
    if (name === 'drill') return benchDrillOwner;
    if (name === 'asteroidSites') return benchSitesOwner;
    if (name === 'claims') return benchClaimsOwner;
    // A shot marked `saves: 'filed'` loads with two lives on file (tools/ui-bench-saves.js).
    if (name === 'save') return benchSaves;
    // A chart shot plans with the game's own route planner (tools/ui-bench-chart.js).
    if (name === 'world') return benchWorldFor(currentShot);
    return null;
  },
};

let current = null;
/** The shot being mounted (the chart reads its planner through the registry). */
let currentShot = null;
let currentScreen = null;
let releaseFlightPopup = null;
let benchRunHud = null;
let manifestFixture = null;
/** The save system the load screen reads: null (no saves) unless the shot files some. */
let benchSaves = null;

function applyBackdrop(shot) {
  const fromQuery = params.get('bg');
  if (fromQuery) {
    bgEl.src = fromQuery;
    stillInput.value = fromQuery;
    return;
  }
  bgEl.src = BACKDROPS[shot.backdrop] || BACKDROPS.title;
}

function clearOverlayHost() {
  const host = document.getElementById('ui-root');
  // Screens and HUD now live inside this host, as they do in the game. Preserve
  // their connected nodes; only transient overlay children belong to this cleanup.
  if (host) for (const child of [...host.children]) {
    // The banner slot is page furniture (index.html): keep it, empty it, and keep its #alerts lane.
    if (child.id === 'sf-stage-banner') {
      for (const kid of [...child.children]) if (kid.id !== 'alerts') kid.remove();
      continue;
    }
    if (child !== screensEl && child !== hudEl) child.remove();
  }
}

async function finishShot(shot) {
  try {
    if (!document.getElementById('bench-broken')) {
      if (shot.tab) {
        const tabId = String(shot.tab);
        // Industry, Factions and Ledger left the rail: clicking `[data-nav=tab]` is a no-op.
        // Move the way a player does — through the station app's own navigate.
        const nav = currentScreen && typeof currentScreen.navigate === 'function'
          ? currentScreen.navigate.bind(currentScreen)
          : null;
        if (!nav) {
          showBroken(shot.screen || shot.id, `station tab "${tabId}" cannot be reached: the mounted screen has no navigate`);
        } else {
          nav(tabId);
          const host = screensEl.querySelector('[data-operation]') || screensEl.querySelector('[data-view]');
          const landedOp = host && (host.dataset.operation || '');
          const landedView = host && (host.dataset.view || '');
          const landed = !!(host && (
            landedOp === tabId
            || landedView === tabId
            || (tabId === 'people' && landedOp === 'bar')
            || (tabId === 'concourse' && (landedOp === 'concourse' || landedView === 'concourse'))
          ));
          if (!landed) {
            showBroken(shot.screen || shot.id, `station tab "${tabId}" cannot be reached`);
          } else {
            const tabEl = document.querySelector(`#screens [data-nav="${tabId}"]`);
            // Mark it quiet (as the station marks its arrival focus): a real click's focus is not
            // :focus-visible, but this scripted one is, and would raise the wide-rail caption plate.
            if (tabEl) {
              tabEl.setAttribute('data-sx-quiet-focus', '');
              const clear = () => { tabEl.removeAttribute('data-sx-quiet-focus'); tabEl.removeEventListener('keydown', clear); tabEl.removeEventListener('blur', clear); };
              tabEl.addEventListener('keydown', clear);
              tabEl.addEventListener('blur', clear);
              tabEl.focus({ preventScroll: true });
            }
          }
        }
      }
      if (shot.rig === 'adventure') {
        // One gun in the hold, so the rack shows Fit and Sell beside a stored part.
        state.player.moduleInventory = [{ instanceId: 'bench-spare', defId: 'wpn_pulse_laser_s' }];
        const socket = screensEl.querySelector('.sx-hardpoint--weapon[data-spatial-slot]')
          || screensEl.querySelector('.orr-sw-node[data-slot="0"]');
        if (socket) socket.click();
        else showBroken(shot.id, 'Shipworks has no opening hardpoint');
      }
      // finishShot has reached the concourse. Let any arrival clear before
      // opening Market so a second press cannot skip the shutter.
      if (shot.shutterAt) {
        const arrival = screensEl.querySelector('.sx-shutter');
        if (arrival) {
          for (const half of arrival.getAnimations({ subtree: true })) half.finish();
          await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        }
        screensEl.querySelector('[data-cc-door="market"]').click();
        const shutter = screensEl.querySelector('.sx-shutter');
        if (screensEl.querySelector('[data-so-motion="on"]') && !matchMedia('(forced-colors: active)').matches) {
          const halves = shutter?.getAnimations({ subtree: true }) || [];
          if (!shutter?.offsetHeight || halves.length < 2) throw new Error('Station shutter is missing a moving plate');
          for (const half of halves) {
            half.pause();
            half.currentTime = shot.shutterAt;
          }
        }
      }
      if (shot.focus) {
        const want = String(shot.focus).toUpperCase();
        const button = [...screensEl.querySelectorAll('button')].find((el) => (el.textContent || '').toUpperCase().includes(want));
        button?.click();
        // A scripted click does not move focus the way a player's click or key press does, so the
        // old tab kept its focus ring in the photograph. Put focus where the player's would be.
        try { button?.focus({ preventScroll: true }); } catch { /* still only */ }
      }
      if (shot.row) {
        // A specific settings row: scroll it into the middle of the pane so the photograph is of the
        // row, not the top of the tab. Used by the CX-010 release-assist receipt.
        const want = String(shot.row).toUpperCase();
        const row = [...screensEl.querySelectorAll('.k-row')].find((el) => (el.textContent || '').toUpperCase().includes(want));
        if (row) {
          row.scrollIntoView({ block: 'center' });
          await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        }
      }
      if (shot.overlay) {
        await openOverlay(shot.overlay);
        // The live loop keeps ticking the HUD under an open radial (the travel tape yields to it).
        for (let i = 0; i < 24; i += 1) { try { window.__benchHud?.frame?.(1 / 30); } catch { /* still only */ } }
      }
    }
  } catch (error) {
    showBroken(shot.screen || shot.id, `mount threw: ${error && error.message ? error.message : String(error)}`);
  }
  try { await document.fonts.ready; } catch { /* fonts are best-effort */ }
  await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  window.__BENCH_READY = true;
}

function releaseCurrentBenchScreen() {
  const outgoing = currentScreen;
  const outgoingId = current;
  currentScreen = null;
  if (!outgoing) return;
  const ctx = { state, bus, screenManager: manager, registry, screenMemory, writeStorePage() {}, publishStoreStill() {} };
  // The bench replaces the root rather than caching it. Follow ScreenManager.releaseScreen:
  // stop visible work while the root still exists, then dispose its retained resources.
  try { outgoing.onHide?.(ctx); }
  finally {
    if (outgoingId === 'drill') outgoing._cleanup?.();
    outgoing.dispose?.();
  }
}

async function goto(rawId) {
  setRuntimeReconnecting(document, 'graphics', false);
  releaseFlightPopup?.();
  releaseFlightPopup = null;
  benchRunHud?.destroy();
  benchRunHud = null;
  window.__benchRunPlate = null;
  window.__BENCH_READY = false;
  releaseCurrentBenchScreen();
  if (manifestFixture) {
    manifestFixture.table.dispose();
    state.player.credits = manifestFixture.credits;
    state.ui.manifestOpponent = manifestFixture.opponent;
    manifestFixture = null;
  }
  window.__BENCH_OVERLAY = '';
  window.__BENCH_OVERLAY_EL = null;
  document.querySelector('#ui-root > .sf-save-retry')?.remove();
  if (window.__benchMobile) { try { window.__benchMobile.destroy(); } catch { /* already gone */ } window.__benchMobile = null; }
  const shot = resolveShot(rawId) || { id: rawId, screen: rawId, backdrop: 'title' };
  const id = shot.screen;
  // Reset mutable overrides between shots.
  applyBackdrop(shot);
  benchSaves = shot.saves === 'filed' ? createBenchSaveSystem() : null;
  currentShot = shot;
  // A chart shot (`chart: 'seeded'`) mounts over a real sector with traffic; every other shot over the baseline.
  if (shot.chart) { await loadBenchWorld(state); seedChartShot(state, shot); } else unseedChartShot(state);
  // A shot marked `live` is a run in progress, so the load screen offers Save here: the screen's
  // canSave() needs a non-zero player id, and the seeded hull sits at id 0.
  rekeyPlayer(shot.live ? 1 : 0);
  state.meta.playtimeS = shot.live ? 5260 : 0;
  // A shot can ask for its own run seed (`seed:` in the catalog) so populated and empty plates of
  // the same screen are provably different fixtures, not one shared seed re-dressed.
  state.meta.seed = Number.isFinite(shot.seed) ? shot.seed : 4242;
  // A shot with `research` mounts that career's researched nodes and a research-point balance.
  state.player.researchedNodes = Array.isArray(shot.research) ? shot.research.slice() : [];
  state.player.researchPoints = Array.isArray(shot.research) ? 30 : 0;
  // A shot can ask for the accessibility text scale (`textScale:` in the catalog) so the
  // handheld Large-text frame is photographed, not described.
  if (Number.isFinite(shot.textScale)) {
    state.settings.accessibility = state.settings.accessibility || {};
    state.settings.accessibility.textScale = shot.textScale;
    applyTextScaleFromSettings(state.settings);
  }
  // A shot with `pilotTree` mounts a pilot: 'fresh' (a new Adventure pilot), 'adventure'
  // (some hours in, two points to spend), 'swarm' (a run in progress) or 'run-over'
  // (the run's path, lit). Cleared on every other shot.
  seedPilotTreeShot(shot);
  clearOverlayHost();
  if (id !== 'bootOverlay' || shot.loading === 'reconnecting') hideBenchLoading();
  try {
    if (id === 'bootOverlay') {
      restoreBaseline();
      unseedFootprintShot(state);
      unseedDrillShot(state);
      unseedBaseShot(state);
      hudEl.innerHTML = ''; document.getElementById('alerts')?.remove();
      screensEl.innerHTML = '';
      document.body.classList.add('k-screen-top');
      document.body.dataset.kScreen = id;
      await mountLoadingShot(shot);
      current = id;
      currentScreen = null;
    } else if (id === 'flight' || id === 'crucibleHud' || id === 'mobileFlight') {
      restoreBaseline();
      unseedDrillShot(state);
      unseedBaseShot(state);
      screensEl.innerHTML = '';
      // #alerts lives beside #hud (as in index.html), so a HUD wipe no longer takes it along.
      document.getElementById('alerts')?.remove();
      state.ui.docked = false;
      state.ui.dockedStationId = null;
      document.body.classList.add('k-screen-top');
      document.body.dataset.kScreen = id;
      // The game marks <body> with its mode (screenManager) and the shell hides #hud outside
      // flight. A flight shot must carry the same mark or it photographs an empty frame.
      document.body.dataset.gameMode = 'flight';
      if (id === 'crucibleHud') await mountCrucibleHud({ crowd: String(shot.overlay || '').startsWith('swarm-crowd') });
      else await mountFlightHud({
        lineTarget: rawId === 'flight-line-target' || rawId === 'flight-line-blocked',
        blockedLine: rawId === 'flight-line-blocked',
        leadPip: rawId === 'flight-lead-pip',
        contactMarks: rawId === 'flight-contacts',
        tk: shot.tk,
        timestop: shot.timestop,
        boostTank: shot.boostTank,
        hudState: shot.overlay === 'speaker' ? 'calm' : null,
      });
      if (PHONE || id === 'mobileFlight') await mountMobileDeck(shot);
      current = id;
      currentScreen = null;
    } else {
      const loader = SCREENS[id];
      if (!loader) {
        showBroken(id, 'no bench loader for this surface');
        await finishShot(shot);
        return;
      }
      hudEl.innerHTML = ''; document.getElementById('alerts')?.remove();
      screensEl.innerHTML = '';
      document.body.classList.add('k-screen-top');
      document.body.dataset.kScreen = id;
      delete document.body.dataset.gameMode;
      const root = document.createElement('div');
      // The game's shell contract (screenManager.build): `.screen` + `data-screen` is what the
      // drill screen's `height:100vh` selector and the range's scrim rule key on. Mounting bare
      // divs left `.ast-screen` with nothing to size against — a 40px screen and a 0px stage.
      root.className = 'screen sf-screen--visible';
      markArrival(root);
      root.dataset.screen = shot.screen || id;
      root.setAttribute('role', 'dialog');
      root.setAttribute('aria-modal', 'true');
      if (shot.screen === 'station' || shot.screen === 'manifest') {
        state.ui.docked = true;
        state.ui.dockedStationId = shot.dock || 'station_helios';
      } else {
        state.ui.docked = false;
        state.ui.dockedStationId = null;
      }
      // Every station door can return to the hub's live Service strip. Mount the same economy
      // owner the game keeps registered so a bench click on Rearm/Refuel/Repair settles through
      // ui:service instead of only logging the intent.
      if (shot.screen === 'station') benchEconomyOwner();
      // Fixture: ?soldout=<cmdtyId> leaves the docked exchange with zero stock so the market
      // row and hero print the authored SOLD OUT state (economy.marketStockStatus sells out
      // under 2 units). Must run after the dock id is set: the table materializes on
      // benchEconomyOwner()'s ensureMarket, and the screen later reuses the same owner.
      if (params.get('soldout') && state.ui.dockedStationId) {
        benchEconomyOwner();
        const mkt = state.economy && state.economy.markets && state.economy.markets[state.ui.dockedStationId];
        const entry = mkt && mkt[params.get('soldout')];
        if (entry) entry.stock = 0;
      }
      screensEl.appendChild(root);
      restoreBaseline();
      seedCrucibleShot(id, shot);
      // Restore a previous gameOver fixture before the seeds below snapshot state it dirtied
      // (cargo, career stats, save slots, the killer entity, telemetry, the receipt itself).
      unseedGameOverShot(state);
      // A footprint shot mounts over a lived-in record (tools/ui-bench-footprint.js); every other shot over none.
      if (id === 'footprint') seedFootprintShot(state, shot.footprint || 'wanted'); else unseedFootprintShot(state);
      // Story-reward readers: a claimed Lost Ledger (bar buyer) or the Cassandra Treaty (faction link).
      seedStoryRewardShot(state, shot.story || null);
      // `noticed: <cast key>`: that person has a line waiting about what the pilot did.
      if (state.missions) {
        state.missions.castSeen = shot.noticed ? { [shot.noticed]: { pending: CAST[shot.noticed].notices.wanted[0] } } : {};
      }
      // Who runs the berth, read by the same code the simulation publishes it with.
      state.factionPresence = { ...state.factionPresence, desk: state.ui.docked
        ? readFactionDesk(state, new Map([['pitbornCull', pitbornCull]]), state.ui.dockedStationId) : null };
      // A `lawFine` station shot docks a wanted pilot over the law owner's own fine on the counter.
      if (shot.lawFine) seedLawFineShot(state, bus); else unseedLawFineShot(state);
      // POLISH-2: a routine-tier offer for the risk-gauge shot. The board snapshot happens to post
      // none, and a routine job is where the scale used to print its first stop twice.
      seedRiskScaleShot(state, shot.risk || null);
      // `impound: 'lot' | 'ransom'` opens Shipworks over the impound lot's attendant desk (tools/ui-bench-impound.js).
      seedImpoundShot(state, bus, screenMemory, shot.impound || null);
      // A `bestBuild` shot mounts over a pilot whose best Swarm build the rig screen lists priced.
      seedBestBuildShot(state, shot.bestBuild || null);
      // A market shot carries the trace the sim lane serves (tools/ui-bench-market.js), as a docked
      // player meets it. `marketHistory: 'none'` keeps the bare board.
      seedMarketHistoryShot(state, shot.tab === 'market' && shot.marketHistory !== 'none');
      // X-03 visual fixture: ?fitOfferDefId=<id> stamps the named-module hint so the yard row
      // wears its chip in the shot. Plain shots leave player.hints untouched.
      if (params.get('fitOfferDefId')) {
        state.player = state.player || {};
        state.player.hints = { ...(state.player.hints || {}), fitOfferDefId: params.get('fitOfferDefId') };
      }
      // A drill shot with `drill:` mounts over a worked claim, a base shot with `base:` over a
      // managed body; every other shot over the seeded state.
      if (id === 'drill' && shot.drill) {
        await seedDrillShot(state, shot.drill);
        worksBoard ||= await import('./ui-bench-works-board.js');
        await worksBoard.openWorksDisplay(state);
      } else { unseedDrillShot(state); worksBoard?.closeWorksDisplay(); }
      if (id === 'base' && shot.base) await seedBaseShot(state, shot.base);
      else unseedBaseShot(state);
      if (id === 'automation' && shot.outposts === 'stocked') seedAutomationShot(state);
      else if (id === 'automation' && shot.outposts === 'first-drone') seedFirstDroneShot(state);
      else if (state.automation && (state.automation.outposts || []).length) state.automation.outposts = [];
      // A codex shot with `record` opens the Figures tab over a lived-in Record (tools/ui-bench-record.js).
      if (shot.record) {
        seedRecordShot(state);
        (await import('../src/ui/screens/codex.js')).requestCodexTab('Figures');
      } else unseedRecordShot(state);
      // A mission log shot with `receipts` mounts over settled contracts (tools/ui-bench-receipts.js).
      if (shot.receipts) seedReceiptsShot(state); else unseedReceiptsShot(state);
      // A gameOver shot mounts over a real buildDefeatReceipt fixture (populated, the default)
      // or a clean slate (`defeat: 'empty'`); every other screen mounted over the baseline above.
      if (id === 'gameOver') seedGameOverShot(state, shot);
      const screen = await loader();
      const ctx = { state, bus, screenManager: manager, registry, screenMemory, writeStorePage() {}, publishStoreStill() {} };
      if (id === 'manifest') {
        const { createManifestTable } = await import('../src/systems/manifestGame.js');
        const { generateContacts } = await import('../src/ui/station/barContacts.js');
        benchEconomyOwner();
        manifestFixture = { table: createManifestTable(ctx), credits: state.player.credits, opponent: state.ui.manifestOpponent };
        const opponent = state.ui.manifestOpponent || generateContacts(state.ui.dockedStationId, state)[0];
        state.ui.manifestOpponent = { id: opponent.id, name: opponent.name };
        state.player.credits = 200;
      }
      if (shot.stopped) {
        const prior = window.spacefaceShell;
        window.spacefaceShell = {
          async crashNoteStatus() { return { pending: true }; },
          async crashNote() { return { ok: true, canceled: false }; },
        };
        try { screen.mount(root, ctx); }
        finally {
          if (prior === undefined) delete window.spacefaceShell;
          else window.spacefaceShell = prior;
        }
      } else screen.mount(root, ctx);
      // The game opens every screen with this inline display; a sheet that loses to it must lose here too.
      root.style.display = screenShellDisplay(root);
      hangRoom(root.dataset.screen, root)?.enter();
      screen.onShow?.(ctx);
      if (id === 'manifest' && Number.isFinite(shot.manifestStake)) {
        const opponent = state.ui.manifestOpponent;
        bus.emit('ui:manifestStart', { stake: shot.manifestStake, opponentId: opponent.id, opponentName: opponent.name });
      }
      if (shot.demoHull) {
        root.querySelector(`.sf-play-ship [data-hull="${shot.demoHull}"]`).click();
        screen._front.freezeDemo(shot.demoAt);
      }
      if (shot.bench) screen._stay.click();
      if (shot.rig === 'swarm') root.querySelector('[data-open-rig="swarm"]:not([hidden])').click();
      if (shot.record) screen._focus?.('record:deeds');
      // ...and opens the receipt list the way a player does, through its own Show toggle.
      if (shot.openUpgrades) root.querySelector('.sf-play__upgrades').click();
      if (shot.buy) {
        screen._runOverOpenedAt = -1e6;
        root.querySelector(`[data-upgrade="${shot.buy}"]`).click();
      }
      if (shot.receipts) root.querySelector('[aria-controls="sf-mlog-completed-list"]')?.click();
      // An ORRERY screen arrives with choreography (rings draw, springs settle); shoot it at rest.
      if (typeof screen.settled === 'function') await screen.settled();
      // Scrap on its way into the total, held at one moment: pieces already home have landed.
      if (shot.pourAt) {
        await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
        for (const piece of root.querySelectorAll('.sf-upg__fleck')) {
          for (const flight of piece.getAnimations()) {
            if (flight.effect.getComputedTiming().endTime <= shot.pourAt) flight.finish();
            else { flight.pause(); flight.currentTime = shot.pourAt; }
          }
        }
      }
      // A photo shot enters photo mode the way a player does: the real P keydown through the
      // pause screen's own capture-phase window listener (fh2-converge-photo-mode-way-in).
      if (shot.photo) {
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'p', code: 'KeyP', bubbles: true, cancelable: true }));
      }
      // Fixture: ?cmdk=1 opens the station command palette the way a player does — the real
      // Ctrl+K keystroke through stationCommands' window listener.
      if (params.get('cmdk') === '1') {
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', code: 'KeyK', ctrlKey: true, bubbles: true, cancelable: true }));
      }
      // A populated drill shot re-asserts its staged gauges (mount re-opened the session) and,
      // for -build, opens the palette the way a player does.
      if (id === 'drill' && shot.drill) settleDrillShot(state, shot, screen, ctx);
      benchOwnerLive = !!benchDraftOwner;
      currentScreen = screen;
      current = id;
      note(`— ${id} mounted`);
    }
    stack.push(id);
    if (stack.length > 6) stack.shift();
    if ([...picker.options].some((option) => option.value === rawId)) picker.value = rawId;
  } catch (error) {
    showBroken(id, `mount threw: ${error && error.message ? error.message : String(error)}`);
  }
  await finishShot(shot);
}

async function openOverlay(kind) {
  const ctx = { state, bus, screenManager: manager, registry, screenMemory, writeStorePage() {}, publishStoreStill() {} };
  // The in-flight overlays — teaching card, chain and round words, feeds, alert pills, postcards,
  // prompts, the hold plates, the station's trade strip — are mounted in ui-bench-overlays.js,
  // each through the module the game mounts.
  if (isOverlayKind(kind)) {
    window.__BENCH_OVERLAY = await mountOverlay(kind, {
      ctx, state, bus, benchHud: window.__benchHud, runHud: benchRunHud,
      release(fn) { releaseFlightPopup = fn; },
      el(node) { window.__BENCH_OVERLAY_EL = node; },
    });
    return;
  }
  if (kind === 'speaker') {
    // An authored line through the comms listener and the Stage seat during a flight lull.
    const { createStage } = await import('../src/ui/stage.js');
    const { createComms } = await import('../src/ui/comms.js');
    ctx.stage = createStage(ctx);
    if (!state.ui) state.ui = {};
    state.simTime = 400;
    state.tick = (Number.isInteger(state.tick) ? state.tick : 0) + 601;
    const comms = window.__benchAuxHud?.comms || createComms(ctx);
    releaseFlightPopup = () => comms.destroy();
    bus.emit('scenario:dialogueLine', {
      scenarioId: '47a', beatId: 'first_sample', lineId: 'variance',
      speakerActorId: 'kessler', speaker: 'Kessler', channel: 'comms',
      text: 'Sample the variance. Run the lane home. Dock Helios.', source: 'scenario-dialogue',
    });
    comms.tickLines();
    await new Promise((resolve) => setTimeout(resolve, 1500));
    const card = document.querySelector('.sf-speaker');
    window.__BENCH_OVERLAY = card ? 'speaker card up' : 'speaker card did not mount';
    if (card) window.__BENCH_OVERLAY_EL = card;
    return;
  }
  if (kind === 'hail-resident') {
    // PRI-06's resident radio channel: a station selected, the scanner's availability (work mark on the
    // HAIL key) and its offer (a named resident, two choices, CLOSE CHANNEL) through the real prompt.
    const { createStage } = await import('../src/ui/stage.js');
    const { createContactHailPrompt } = await import('../src/ui/contactHailPrompt.js');
    const { createStationResidentOffer, residentsForStation } = await import('../src/data/stationContactPresence.js');
    ctx.stage = createStage(ctx);
    if (!state.ui) state.ui = {};
    state.simTime = 400;
    if (state.onboarding) state.onboarding = { ...state.onboarding, active: false, finished: true };
    const stationEntity = {
      id: 7700, type: 'station', alive: true, team: 0, radius: 90, hull: 4000, hullMax: 4000,
      pos: { x: 260, y: 0, z: -140 }, vel: { x: 0, y: 0, z: 0 },
      data: { stationId: 'station_helios', name: HELIOS_STATION_NAME, factionId: 'faction_scn' },
    };
    state.entities.set(stationEntity.id, stationEntity);
    if (!state.entityList.some((entity) => entity.id === stationEntity.id)) state.entityList.push(stationEntity);
    state.player.targetId = stationEntity.id;
    createContactHailPrompt(ctx);
    const resident = residentsForStation(state, 'station_helios')[0];
    const offer = createStationResidentOffer(state, { entity: stationEntity, targetId: stationEntity.id }, 1, { contactId: resident?.id });
    bus.emit('contactHail:availability', { enabled: true, reason: null, targetId: stationEntity.id, kind: 'resident',
      label: 'HAIL', heaveToAvailable: false, workStatus: offer?.workStatus || 'available',
      workGlyph: offer?.workGlyph || '!', workLabel: offer?.workLabel || 'Work available' });
    if (offer) bus.emit('contactHail:offer', { ...offer, actions: offer.actions.slice(0, 2) });
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const panel = document.querySelector('.sf-contact-hail__panel--resident');
    window.__BENCH_OVERLAY = panel && !panel.hidden ? 'resident channel open' : 'resident channel did not open';
    // The staged card is the overlay, frame included: the panel fills a .sf-stage__item whose glass is
    // what actually covers the HUD behind it.
    if (panel && !panel.hidden) window.__BENCH_OVERLAY_EL = panel.closest('.sf-stage__item') || panel;
    return;
  }
  if (kind === 'comms') {
    const contact = {
      id: 7, type: 'ship', alive: true, team: 2, radius: 14,
      pos: { x: 80, y: 0, z: 40 }, vel: { x: 0, y: 0, z: 0 },
      data: {
        callsign: 'HAULER 12',
        trafficRole: 'hauler',
        jobId: 'job_hauler_12',
        cargoManifest: { lines: [{ commodityId: 'cmdty_fuel_cells', qty: 20 }], totalQty: 20 },
        ai: { passive: true, archetype: 'fleeing_trader' },
      },
    };
    state.player.targetId = 7;
    const activeShip = state.player.ownedShips?.[state.player.activeShipIndex || 0];
    if (activeShip) {
      activeShip.fittings = ['wpn_autocannon_s', null, null, null, null, 'mod_cargo_scanner_s', 'mod_thruster_stock_s'];
    }
    state.entities.set(7, contact);
    if (!state.entityList.some((entity) => entity.id === 7)) state.entityList.push(contact);
    const { createCommsRadial } = await import('../src/ui/commsRadial.js');
    createCommsRadial(ctx);
    // The fan's key listeners register synchronously in create (verified in commsRadial.js), but
    // the hail plate staged on the same tick won the race in the w3a stills — let one frame paint
    // between create and the hold-Alt that opens the fan.
    await new Promise((resolve) => requestAnimationFrame(() => resolve()));
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Alt', bubbles: true, cancelable: true }));
    const fan = document.getElementById('sf-commsfan');
    window.__BENCH_OVERLAY = fan && !fan.hidden ? 'comms open' : 'comms did not open (no hail on this still)';
    if (fan && !fan.hidden) window.__BENCH_OVERLAY_EL = fan;
    return;
  }
  if (kind === 'wingman') {
    state.automation = { fleet: [{ id: 2, name: 'WING 2' }, { id: 3, name: 'WING 3' }] };
    const { createWingmanRadial } = await import('../src/ui/wingmanRadial.js');
    const radial = createWingmanRadial(ctx);
    radial.open?.(2);
    const node = document.getElementById('sf-wingman-radial');
    window.__BENCH_OVERLAY = node && !node.hidden ? 'wingman open' : 'wingman did not open';
    if (node && !node.hidden) window.__BENCH_OVERLAY_EL = node;
    return;
  }
  if (kind === 'decision') {
    const { createPromptDeck } = await import('../src/ui/promptDeck.js');
    const deck = createPromptDeck(ctx);
    deck.offerDecision({
      id: 'bench-clearance', kind: 'warn', sender: 'Port Authority', statusFlag: 'Inspection',
      headline: 'The convoy requests clearance', detail: 'Read the manifest before the convoy departs.',
      deadlineAt: state.simTime + 50,
      choices: [{ id: 'inspect', label: 'Request the sealed manifest' }, { id: 'release', label: 'Release the convoy' }],
      onChoose: () => deck.resolveDecision('bench-clearance'),
    });
    releaseFlightPopup = () => deck.destroy();
    window.__BENCH_OVERLAY = document.querySelector('#sf-prompt-deck [data-choice-id]') ? 'decision open' : 'decision did not open';
    return;
  }
  if (kind === 'story-choice') {
    const { createComms } = await import('../src/ui/comms.js');
    const comms = createComms(ctx);
    bus.emit('endgame:promptChoiceD', {});
    releaseFlightPopup = () => comms.destroy();
    window.__BENCH_OVERLAY = document.querySelector('.sf-endgame') ? 'story choice open' : 'story choice did not open';
    return;
  }
  if (kind === 'cargo') {
    const cargo = state.player.cargo;
    const before = structuredClone(cargo);
    // The hold is stacks over slots (src/systems/cargo.js). Load it through the owner's own add, so
    // the bag's grid, its worth line and its mass all read one hold: the old hand-written items
    // mirror left the grid empty ("Slots 0/12 · Mass 0.0 t") beside a worth figure.
    const { addCargo } = await import('../src/systems/cargo.js');
    cargo.items = {}; cargo.slots = []; cargo.usedVolume = 0; cargo.usedMass = 0;
    // fh2-u-ore-purity (fix round): one pure lot and one mixed lot, so the bag's
    // purity tags ("Pure 100%" / "Mixed 62%") are in the still, not just in code.
    addCargo(state, 'cmdty_ore_iron', 4, { lotId: 'bench-pure-iron', purity: 1 });
    addCargo(state, 'cmdty_ore_copper', 6, { lotId: 'bench-mixed-copper', purity: 0.62 });
    addCargo(state, 'cmdty_fuel_cells', 3);
    bus.emit('ui:toggleCargo');
    releaseFlightPopup = () => { bus.emit('ui:closeCargo'); state.player.cargo = before; };
    // CARGO-BAG-UI: the cargo key opens the bag (hud.js createCargoBag) — the old full-screen
    // manifest no longer opens from flight, so verify the surface a player actually gets.
    const bag = document.querySelector('#hud .sf-bag.is-open');
    window.__BENCH_OVERLAY = bag ? 'cargo bag open' : 'cargo bag did not open';
    if (bag) window.__BENCH_OVERLAY_EL = bag;
    return;
  }
  if (kind === 'receipt') {
    let lane = document.getElementById('toasts');
    if (!lane) { lane = document.createElement('div'); lane.id = 'toasts'; hudEl.appendChild(lane); }
    const { createToasts } = await import('../src/ui/toasts.js');
    const receipts = createToasts(ctx);
    // As for the speaker card below: ten seconds after the fight frame's FLYBY tell has burned out,
    // and with the fight frame's SHIELDS DOWN danger card cleared. A live tell or a danger card
    // outranks a receipt on the one-voice seat (hudAttention.resolveVoiceSeat: both sit above feed),
    // so a still holding either hides the receipt — it is created, carries its "in" class, and
    // waits yielded with its clock held.
    state.tick = (Number.isInteger(state.tick) ? state.tick : 0) + 601;
    bus.emit('voice:clear', { id: 'alert:shield-down' });
    bus.emit('toast', { text: 'Port Authority requests a cargo inspection.', kind: 'warn', ttl: 30 });
    releaseFlightPopup = () => receipts.destroy();
    window.__BENCH_OVERLAY = lane.querySelector('.sf-toast') ? 'receipt visible' : 'receipt did not open';
    return;
  }
  if (kind === 'confirm-retire') {
    state.run.retireToken = 1;
    const end = [...document.querySelectorAll('[data-action]')].find(b => /End run/i.test(b.textContent));
    if (!end) throw new Error('Missing End run on Swarm pause');
    end.click();
    window.__BENCH_OVERLAY = document.querySelector('.sf-confirm') ? 'retire open' : 'retire did not open';
    return;
  }
  if (kind === 'confirm' || kind === 'confirm-danger') {
    const { confirm } = await import('../src/ui/confirm.js');
    const danger = kind === 'confirm-danger';
    confirm(danger
      ? { title: 'Sell ship?', body: 'The Kestrel leaves your fleet for good.\nRefund: 12,500 CR (50% of hull value).', note: 'Fitted modules are sold with the hull. This cannot be undone.', confirmLabel: 'Sell ship', danger: true }
      : { title: 'Leave the dock?', body: 'Undocking launches you into the sector. Unsold cargo stays in your hold.', confirmLabel: 'Undock' });
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    window.__BENCH_OVERLAY = document.querySelector('.sf-confirm') ? `${kind} open` : `${kind} did not open`;
    return;
  }
  if (kind === 'swarm-card') {
    const { openSwarmRunCard } = await import('../src/ui/screens/mainMenu.js');
    const { SWARM_THREATS } = await import('../src/data/swarmThreats.js');
    const { dareOffer, eligibleDares } = await import('../src/data/swarmDares.js');
    const { dareIsWatched } = await import('../src/systems/swarmDares.js');
    openSwarmRunCard(SWARM_THREATS, [], dareOffer(eligibleDares('helios_core', 'ship_kestrel').filter(dareIsWatched), 0));
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const first = document.querySelector('.sf-swarm-card__threat');
    if (first) first.click();
    window.__BENCH_OVERLAY = document.querySelector('.sf-swarm-card__body') ? 'swarm-card open' : 'swarm-card did not open';
    return;
  }
  if (kind === 'find') {
    const { createGlobalFind } = await import('../src/ui/globalFind.js');
    const find = createGlobalFind(ctx);
    find.open();
    const input = document.querySelector('.sf-find__input');
    if (input) { input.value = 'kes'; input.dispatchEvent(new Event('input', { bubbles: true })); }
    window.__BENCH_OVERLAY = document.querySelector('.sf-find') ? 'find open' : 'find did not open';
    return;
  }
  if (kind === 'tooltip') {
    const { showWhyTip } = await import('../src/ui/whyReveal.js');
    // Seat the tip at the first explained word inside the page (past the header row), the way a
    // pointer hovering a data-why word does. The first wide button of the screen was the header's
    // own Hold readout, so the tip always opened over the stage's top-right corner.
    const seat = (el) => { const r = el.getBoundingClientRect(); return r.width > 40 && r.height > 10 && r.top > 110; };
    const anchor = [...document.querySelectorAll('#screens [data-why]')].find(seat)
      || [...document.querySelectorAll('#screens button')].find(seat)
      || [...document.querySelectorAll('#screens button')].find((b) => b.getBoundingClientRect().width > 40) || document.body;
    const r = anchor.getBoundingClientRect();
    showWhyTip('Prices here run 8% over the sector average: the Ledger Compact is short on fuel cells and the last convoy was turned back at the border.', r.left + 24, r.bottom - 8, 'data-why');
    window.__BENCH_OVERLAY = document.getElementById('sf-why-tip') ? 'tooltip open' : 'tooltip did not open';
    window.__BENCH_OVERLAY_EL = anchor;
    return;
  }
  if (kind === 'dossier') {
    const { createEntityLinks } = await import('../src/ui/entityLinks.js');
    const links = createEntityLinks(ctx);
    const { searchEntities } = await import('../src/ui/entityResolver.js');
    const refs = searchEntities(state, 'a', { limit: 40 }).map((row) => row.ref);
    const pick = refs.find((ref) => ref.startsWith('station:')) || refs[0];
    const opened = !!pick && links.open(pick);
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    window.__BENCH_OVERLAY = opened ? 'dossier open' : 'dossier did not open';
  }
}

/** The phone deck over the flight HUD: the real mobile view with the real gesture model, its contacts
 *  driven through the view's own pointer handlers (synthetic touch PointerEvents on the HUD root and the
 *  powers handle), so the picture is what a thumb produces. shot.mobile picks the pose:
 *  idle | stick | boost | brake | wheel | wheel-pinned | mine | back | line (a thumb held on the Line key, slid up to reel
 *  in, so the reel ladder stands over the arc). ?layout=lefty mirrors the deck. */
async function mountMobileDeck(shot) {
  const [{ MobileGestures, stickRadius }, { mountMobileView }] = await Promise.all([
    import('../src/systems/mobile/model.js'),
    import('../src/systems/mobile/view.js'),
  ]);
  const model = new MobileGestures();
  const cfg = { layout: params.get('layout') || 'standard', scale: Number(params.get('scale')) || 1 };
  const view = mountMobileView({ state, model, activate() {}, reset() {}, config: () => cfg, saveConfig() {}, doc: document, win: window });
  window.__benchMobile = view;
  window.__benchModel = model;
  const w = window.innerWidth, h = window.innerHeight, radius = stickRadius(w, h, cfg.scale);
  const touch = (type, target, x, y, id) => target.dispatchEvent(new PointerEvent(type, {
    pointerId: id, pointerType: 'touch', isPrimary: true, clientX: x, clientY: y, bubbles: true, cancelable: true, composed: true,
  }));
  const field = document.getElementById('hud');
  const pose = shot.mobile || 'idle';
  if (pose === 'retry') {
    const { saveRetryNotice } = await import('../src/ui/saveFeedback.js');
    // A synthetic failure, never a write to the browser's actual save slots.
    const retry = saveRetryNotice({ emit: () => retry(null) }, field);
    retry({ slot: 'auto', trigger: 'autosave', reason: 'write_failed' });
  }
  const toward = Number(params.get('deg') || 38) * Math.PI / 180;   // 0 = up, clockwise
  const ox = w * 0.3, oy = h * 0.64;
  const reach = (k) => [ox + Math.sin(toward) * radius * k, oy - Math.cos(toward) * radius * k];
  if (pose === 'stick' || pose === 'boost' || pose === 'brake') {
    touch('pointerdown', field, ox, oy, 11);
    if (pose !== 'brake') {
      const [x, y] = reach(pose === 'boost' ? 1.62 : Number(params.get('push') || 0.72));
      touch('pointermove', field, x, y, 11);
    }
    // the fixed-step sampler is what latches boost dwell and brake dwell: run it the way the sim would
    for (let i = 0; i < 30; i += 1) model.sample(1 / 60);
    view.render({ flight: { brake: pose === 'brake' }, actions: {} });
  } else if (pose === 'wheel' || pose === 'wheel-pinned') {
    const edge = document.querySelector('.mf-edge');
    const r = edge.getBoundingClientRect();
    const ex = r.left + r.width / 2, ey = r.top + r.height / 2;
    touch('pointerdown', edge, ex, ey, 12);
    if (pose === 'wheel') {
      const g = document.querySelector('.mf-wheel-art').getBoundingClientRect();
      const cx = g.left + g.width / 2, cy = g.top + g.height / 2, rad = g.width / 2.7;
      const a = (Number(params.get('slot') || 2) + 0.5) * Math.PI / 6;
      const side = (cfg.layout === 'lefty') ? 1 : -1;
      touch('pointermove', edge, cx + side * Math.sin(a) * rad * 0.76, cy - Math.cos(a) * rad * 0.76, 12);
    } else {
      touch('pointerup', edge, ex, ey, 12);
    }
    view.render({ flight: { brake: false }, actions: {} });
  } else if (pose === 'line') {
    const key = document.querySelector('.mf-tether');
    const r = key.getBoundingClientRect();
    const kx = r.left + r.width / 2, ky = r.top + r.height / 2;
    touch('pointerdown', key, kx, ky, 13);
    touch('pointermove', key, kx, ky - 34, 13);
    for (let i = 0; i < 10; i += 1) model.sample(1 / 60);
    view.render({ flight: { brake: false }, actions: {} });
  } else if (pose === 'mine' || pose === 'back') {
    // mine: a thumb on the Mine key slid up-left to aim the beam, drawn from mid-screen along that aim;
    // back: a thumb held on the Back key beside Boost.
    const key = document.querySelector(pose === 'mine' ? '.mf-mine' : '.mf-reverse');
    const r = key.getBoundingClientRect();
    const kx = r.left + r.width / 2, ky = r.top + r.height / 2;
    touch('pointerdown', key, kx, ky, 14);
    if (pose === 'mine') touch('pointermove', key, kx - 30, ky - 40, 14);
    let frame = null;
    for (let i = 0; i < 10; i += 1) frame = model.sample(1 / 60);
    view.render({ flight: { brake: false }, actions: frame?.actions || {},
      ...(pose === 'mine' && frame?.aim && { aim: frame.aim, shipScreen: { x: w * 0.5, y: h * 0.55 } }) });
  } else {
    view.render({ flight: { brake: false }, actions: {} });
  }
  // The flight HUD ran its frames before the deck flagged the page as a phone; the live game draws
  // the next frame with the flag set, so give the HUD those frames too (phone-only text, seats).
  try {
    const hud = window.__benchHud;
    // Real frames between them: warnings seat around the thumb keys only once the page has measured the keys.
    if (hud && typeof hud.frame === 'function') for (let i = 0; i < 6; i++) {
      hud.frame(1 / 60);
      await new Promise((resolve) => requestAnimationFrame(resolve));
    }
  } catch (error) { note(`HUD phone frame: ${error && error.message ? error.message : String(error)}`); }
  note('— phone deck mounted (' + pose + ', ' + cfg.layout + ')');
}

/** Mount the always-on flight HUD into #hud (the bench page carries the node) over the held
 *  still. Runs the real createHud + createAlerts, ticks one frame, and proves the alert/annunc
 *  lane by raising one persistent status and one warn floor through the same events the sim uses. */
async function mountFlightHud(opts = {}) {
  // A held 'No shot' from the previous shot must not leak into this one.
  try { window.__benchDenialWatch?.disconnect(); } catch { /* none held */ }
  window.__benchDenialWatch = null;
  const hudRoot = document.getElementById('hud');
  const [{ createHud }, { createAlerts }, { createMarketNews }] = await Promise.all([
    import('../src/ui/hud.js'),
    import('../src/ui/alerts.js'),
    import('../src/ui/marketNews.js'),
  ]);
  const ctx = {
    state, bus, screenMemory,
    screenManager: manager, registry,
    // Top-down camera stand-in: the player sits just below screen centre, so a world offset
    // projects to a real screen position and a tell/hostile low in the field lands over the
    // bottom instruments — the overlap the live route showed — instead of always dead centre.
    helpers: {
      worldToScreen: (world) => ({
        x: window.innerWidth / 2 + ((world && world.x) || 0) * 0.4,
        y: window.innerHeight * 0.62 + ((world && world.z) || 0) * 0.4,
        onScreen: true,
      }),
    },
    writeStorePage() {}, publishStoreStill() {},
  };
  // The labels the live route was seen to break, held in the still so the shot proves them:
  // a cooling travel drive carrying its break reason, a live FLYBY doctrine tell low over the
  // command deck, a long news headline, and long contact names on a pinned roster.
  state.input.travelDrive = { state: 'cooldown', breakReason: 'disrupted', cap: 0, ceiling: 320 };
  const benchContacts = [
    { id: 11, callsign: 'Relief-Freighter Choir-Tender', team: 1, x: 60, z: -140 },
    { id: 12, callsign: 'FIELD COIL CRADLE', team: 2, x: 0, z: 450 },
    // One live threat on the roster, or the drawn tier segments only ever photograph unlit
    // (craft critic 2026-10-26 r2 finding R3). huntPlayer + armed + mass ≥1200 → HOSTILE, tier 2,
    // red lit pips — the state the pilot actually needs to read under fire.
    { id: 13, callsign: 'RAIDER VEE-TWO', team: 5, x: -220, z: 90, hostile: true, mass: 1500 },
  ];
  for (const bc of benchContacts) {
    if (state.entities.has(bc.id)) continue;
    const e = {
      id: bc.id, type: 'ship', alive: true, team: bc.team, radius: 14,
      pos: { x: bc.x, y: 0, z: bc.z }, vel: { x: 0, y: 0, z: 0 },
      data: {
        defId: 'ship_kestrel', callsign: bc.callsign,
        ...(bc.mass ? { mass: bc.mass } : {}),
        ...(bc.hostile ? { ai: { huntPlayer: true }, weapons: ['wpn_pulse_s'], trafficRole: 'raider' } : {}),
      },
    };
    state.entities.set(bc.id, e);
    state.entityList.push(e);
  }
  if (opts.tk) {
    // The lead power's recharge, as the sim leaves it: readyAt on the sim clock (ready = never fired).
    const left = { ready: 0, half: 0.5, cooling: 0.92 }[opts.tk] ?? 0;
    state.run = { ...(state.run || {}), ruleset: 'swarm' };
    state.player.telekinesis = left > 0 ? { phase: 'idle', readyAt: (Number(state.simTime) || 0) + left * 8 } : { phase: 'idle' };
    // fh2-u-plate-orbit D7: three held plates staged around the ship (hull 40/40, 24/40,
    // 14/40) so the TK socket's orbit pip row photographs filled at three heights.
    const pilot = state.entities.get(state.playerId);
    const pp = (pilot && pilot.pos) || { x: 0, z: 0 };
    const staged = [
      { id: 9101, hull: 40, angle: 0.6 },
      { id: 9102, hull: 24, angle: 2.7 },
      { id: 9103, hull: 14, angle: 4.8 },
    ];
    const orbit = [];
    for (const s of staged) {
      if (state.entities.has(s.id)) continue;
      const e = {
        id: s.id, type: 'wreck', alive: true, team: 0, radius: 11, mass: 18,
        hull: s.hull, hullMax: 40, collides: true,
        pos: { x: pp.x + Math.cos(s.angle) * 64, y: 0, z: pp.z + Math.sin(s.angle) * 64 },
        vel: { x: 0, y: 0, z: 0 },
        data: { fracturePiece: 'seam', orbitHeld: true, orbitHeldBy: state.playerId, label: 'Hull Plate' },
      };
      state.entities.set(e.id, e);
      state.entityList.push(e);
      orbit.push({ id: s.id, angle: s.angle, cast: 1 });
    }
    state.player.telekinesis.orbit = orbit;
  }
  if (opts.boostTank) {
    const { hull, energy, burner } = opts.boostTank, player = state.entities.get(state.playerId);
    player.data.defId = hull;
    Object.assign(player.boost, { max: 1, energy }, burner == null ? null
      : { burnDurS: 4, burnCdS: 12, _burnT: 0, _burnCdT: 12 * (1 - burner) });
  }
  if (opts.timestop) {
    // Keep the staged orbit and show a real aiming session alongside its slow clock.
    state.timeScale = 0.03;
    state.player.telekinesis = { ...state.player.telekinesis, phase: 'aim', boxes: [] };
  }
  state.player.targetId = 11;
  {
    // The sim publishes one lead each flight tick (combat/aimPoint.js); a still stands in for that tick with the
    // target's velocity times a flight time, so the pip, radar mark and red circle can be photographed together.
    const locked = state.entities.get(11);
    if (locked && locked.vel) state.player.aimLead = { targetId: 11, dx: locked.vel.x * 0.7, dz: locked.vel.z * 0.7, valid: true };
  }
  if (opts.leadPip) {
    // A locked fighter on screen, ahead and to the right of the player, flying along its heading, with a
    // stand-in for the sim's published lead (combat/aimPoint.js): the offset from the target runs ahead of it
    // along that heading. The pip, the radar's lead mark and the lock circle can be seen agreeing.
    const raider = state.entities.get(13);
    if (raider) {
      const heading = -0.5, speed = 70;
      raider.pos = { x: 300, y: 0, z: -110 };
      raider.rot = heading;
      raider.vel = { x: Math.cos(heading) * speed, y: 0, z: Math.sin(heading) * speed };
      state.player.targetId = 13;
      state.player.aimLead = { targetId: 13, dx: Math.cos(heading) * 120, dz: Math.sin(heading) * 120, valid: true };
    }
  }
  if (opts.contactMarks) {
    // Packet 02: living contacts too small on screen to read by silhouette get one mark in the
    // radar's IFF shapes; debris (the wreck) and the selected hull get none. Team 1 is the player's.
    const pid = state.playerId;
    const living = [
      { id: 21, team: 3, x: -120, z: -230, data: { ai: { huntPlayer: true }, callsign: 'RAIDER 21' } },
      { id: 22, team: 3, x: 210, z: -170, data: { combat: { targetId: pid }, intent: { fire: true }, callsign: 'RAIDER 22' } },
      { id: 23, team: 1, x: -260, z: 40, data: { callsign: 'WINGMAN 23', ownerId: pid } },
      { id: 24, team: 2, x: 150, z: 130, data: { trafficRole: 'miner', ai: { archetype: 'miner', passive: true }, callsign: 'MINER 24' } },
      { id: 25, team: 3, x: 330, z: 30, data: { ai: { huntPlayer: true }, callsign: 'RAIDER 25 (drive out)' } },
    ];
    for (const lc of living) {
      if (state.entities.has(lc.id)) continue;
      const e = { id: lc.id, type: 'ship', alive: true, team: lc.team, radius: 14, pos: { x: lc.x, y: 0, z: lc.z },
        vel: { x: 0, y: 0, z: 0 }, rot: 0, mass: 60, data: { defId: 'ship_kestrel', ...lc.data } };
      state.entities.set(lc.id, e); state.entityList.push(e);
    }
    if (!state.entities.has(26)) {
      const wreck = { id: 26, type: 'wreck', alive: true, team: 0, radius: 12, pos: { x: -40, y: 0, z: 170 }, vel: { x: 0, y: 0, z: 0 }, data: { callsign: 'DERELICT' } };
      state.entities.set(26, wreck); state.entityList.push(wreck);
    }
    state.combat = state.combat || {};
    state.combat.entities = { ...(state.combat.entities || {}), 25: { capabilities: { drive: false }, statuses: {} } };
    state.player.targetId = null;
  }
  if (opts.lineTarget) {
    // Packet 02 (target truth): a hostile is SELECTED (11, the hexagram bracket) while a second
    // hostile (13) hangs on the player's Massline. The line owns the guns, so the lead pip and the
    // LINE TARGET tag belong on 13 — a confident mark on the selected hull would lie.
    const selected = state.entities.get(11);
    // The player flies team 1; a hull is hostile only on another non-neutral team, so both are team 3.
    if (selected) { selected.team = 3; selected.data = { ...selected.data, ai: { huntPlayer: true } }; selected.vel = { x: 0, y: 0, z: 0 }; }
    const held = {
      id: 13, type: 'ship', alive: true, team: 3, radius: 14,
      pos: { x: -230, y: 0, z: -70 }, vel: { x: 0, y: 0, z: -70 },
      data: { defId: 'ship_kestrel', callsign: 'RAIDER 13', ai: { huntPlayer: true } },
    };
    if (!state.entities.has(13)) { state.entities.set(13, held); state.entityList.push(held); }
    state.player.tether = { active: true, targetId: 13, phase: 'slack', restLength: 0, strain: 0, attachmentId: null };
    // A pilot with a line out has hauled before: Line Class II, 5,500 of the 13,000 t to III wound
    // onto the Line Ratchet, so the shot shows lit teeth in the class's cable colour.
    state.lineProgression = { classIndex: 2, tonnageLoggedT: 7_500, benchSeeded: true };
    // A ballistic gun, or the lead pip (which only exists for projectile weapons) has nothing to draw.
    const shooter = state.entities.get(state.playerId);
    const mount = shooter && shooter.data && shooter.data.weapons && shooter.data.weapons[0];
    if (mount) mount.projSpeed = 320;
  } else {
    if (state.player.tether && state.player.tether.active) {
      state.player.tether = { active: false, targetId: null, phase: 'slack', restLength: 0 };
    }
    if (state.lineProgression && state.lineProgression.benchSeeded) delete state.lineProgression;
    const shooter = state.entities.get(state.playerId);
    const mount = shooter && shooter.data && shooter.data.weapons && shooter.data.weapons[0];
    if (mount && mount.projSpeed === 320) delete mount.projSpeed;
  }
  // HUD-POWER-BAR & MAPS-1 bench state selector:
  //   `?hudState=idle|cooldown|armed|plow|caption|calm|fight|teach|minimap-calm|minimap-fight|minimap-objective`
  //   `?minimap=calm|fight|objective` (alias so both `flight` and `crucibleHud` can shoot each minimap state)
  const hudState = params.get('hudState') || opts.hudState || '';
  const minimapPreset = params.get('minimap')
    || (hudState.startsWith('minimap-') ? hudState.slice('minimap-'.length) : '');
  const playerEnt = state.entities.get(state.playerId);
  if (playerEnt) {
    playerEnt.pos = playerEnt.pos || { x: 0, y: 0, z: 0 };
    playerEnt.data = playerEnt.data || {};
    playerEnt.data.weapons = playerEnt.data.weapons || [{ range: 640 }];
    if (playerEnt.data.weapons[0] && !Number.isFinite(playerEnt.data.weapons[0].range)) {
      playerEnt.data.weapons[0].range = 640;
    }
  }
  state.player.cargo = state.player.cargo || { items: {} };
  state.player.cargo.items = state.player.cargo.items || {};
  if (!Number.isFinite(state.player.cargo.items.cmdty_impulse_charge)) {
    state.player.cargo.items.cmdty_impulse_charge = 4;
  }
  state.fields = state.fields || { active: [], cooldowns: {}, snapshot: [] };
  state.fields.active = Array.isArray(state.fields.active) ? state.fields.active : [];
  state.fields.snapshot = Array.isArray(state.fields.snapshot) ? state.fields.snapshot : [];
  state.fields.cooldowns = state.fields.cooldowns || {};
  state.fields.coneActive = false;
  delete state.fields.plowRockCount;
  state.massSeed = { phase: 'idle' };
  state.player.massSeed = { cooldownUntil: 0 };
  delete state.player.armedChargeCount;
  delete state._uiBenchPowerCaption;
  delete state._uiBenchShipStatus;
  delete state.ui.minimapBenchHit;

  const seedMinimapScenario = (preset) => {
    if (!preset) return;
    const addEntity = (ent) => {
      if (state.entities.has(ent.id)) {
        const idx = state.entityList.findIndex((e) => e && e.id === ent.id);
        if (idx >= 0) state.entityList.splice(idx, 1);
      }
      state.entities.set(ent.id, ent);
      state.entityList.push(ent);
    };
    // Clear noisy default bench contacts so the scenario reads cleanly
    for (const oldId of [11, 12, 13, 21, 22, 23, 24, 25, 26]) {
      state.entities.delete(oldId);
      const idx = state.entityList.findIndex((e) => e && e.id === oldId);
      if (idx >= 0) state.entityList.splice(idx, 1);
    }
    state.player.targetId = null;
    state.fields.snapshot = [];
    state.world.activeSector = state.world.activeSector || { stations: [], fields: [], hazards: [], pois: [], gates: [] };
    state.world.activeSector.hazards = [];
    if (playerEnt) {
      playerEnt.rot = Math.PI * 0.42;
      playerEnt.vel = { x: -32, y: 0, z: 48 };
      playerEnt.data.weapons = [{ id: 'bench-cannon', range: preset === 'fight' ? 420 : 720, _heat: 22, heatMax: 100 }];
    }

    // Rock field (cover monoliths + throwable boulders) — present in every minimap scenario
    const rocks = [
      { id: 301, x: 240, z: 160, r: 34, isMonolith: true },
      { id: 302, x: 310, z: 120, r: 28, isMonolith: true },
      { id: 303, x: 270, z: 220, r: 16 },
      { id: 304, x: 205, z: 195, r: 14 },
      { id: 305, x: 340, z: 185, r: 15 },
      { id: 306, x: -260, z: -150, r: 32, isMonolith: true },
      { id: 307, x: -320, z: -115, r: 18 },
      { id: 308, x: -225, z: -210, r: 14 },
      { id: 309, x: -190, z: 190, r: 26, isMonolith: true },
      { id: 310, x: -140, z: 245, r: 13 },
      { id: 311, x: 160, z: -230, r: 17 },
      { id: 312, x: 220, z: -260, r: 29, isMonolith: true },
      { id: 313, x: 95, z: 280, r: 15 },
      { id: 314, x: -85, z: -290, r: 16 },
    ];
    const rockScale = preset === 'fight' ? 0.72 : 2.1;
    if (preset !== 'fight') {
      // Two dense belts (what a sector's field really looks like), deterministic.
      let seed = 1337;
      const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
      const belts = [
        { x: -620, z: -420, rx: 420, rz: 230, n: 46, id: 400 },
        { x: 720, z: -760, rx: 260, rz: 300, n: 30, id: 460 },
      ];
      for (const b of belts) {
        for (let i = 0; i < b.n; i += 1) {
          const a = rnd() * Math.PI * 2;
          const d = Math.sqrt(rnd());
          rocks.push({ id: b.id + i, x: (b.x + Math.cos(a) * b.rx * d) / rockScale, z: (b.z + Math.sin(a) * b.rz * d) / rockScale, r: 9 + rnd() * 16, isMonolith: rnd() < 0.08 });
        }
      }
    }
    for (const rk of rocks) {
      addEntity({
        id: rk.id, type: 'asteroid', alive: true, team: 0, radius: rk.r,
        pos: { x: rk.x * rockScale, y: 0, z: rk.z * rockScale }, vel: { x: 0, y: 0, z: 0 },
        data: { isMonolith: !!rk.isMonolith },
      });
    }

    if (preset === 'calm') {
      state.simTime = 240;
      state.nav.waypoint = {
        label: 'Helios Trade Hub', pos: { x: 980, z: 540 }, sectorId: 'sector_helios_prime', stationId: 'station_helios',
      };
      addEntity({
        id: 320, type: 'station', alive: true, team: 0, factionId: 'faction_scn', radius: 92,
        pos: { x: 980, y: 0, z: 540 }, vel: { x: 0, y: 0, z: 0 }, rot: 0.3,
        data: { stationId: 'station_helios', name: HELIOS_STATION_NAME, services: ['trade', 'repair'] },
      });
      addEntity({
        id: 321, type: 'station', alive: true, team: 0, factionId: 'faction_scn', radius: 70,
        pos: { x: -1450, y: 0, z: -680 }, vel: { x: 0, y: 0, z: 0 }, rot: 0,
        data: { isGate: true, name: 'Ceres Jump Gate' },
      });
      addEntity({
        id: 322, type: 'station', alive: true, team: 0, factionId: 'faction_mts', radius: 66,
        pos: { x: 460, y: 0, z: -1020 }, vel: { x: 0, y: 0, z: 0 }, rot: 0,
        data: { name: 'Depot Three', services: ['trade'] },
      });
      addEntity({
        id: 323, type: 'ship', alive: true, team: 1, factionId: 'faction_scn', radius: 16,
        pos: { x: 420, y: 0, z: 210 }, vel: { x: 52, y: 0, z: 26 }, rot: 0.45,
        data: { defId: 'ship_hornet', trafficRole: 'patrol', callsign: 'Concord Escort', namedLaneContactId: 'lane-escort' },
      });
      addEntity({
        id: 324, type: 'ship', alive: true, team: 0, factionId: 'faction_free', radius: 22,
        pos: { x: -480, y: 0, z: 360 }, vel: { x: -38, y: 0, z: 18 }, rot: 2.7,
        data: { defId: 'ship_mule', trafficRole: 'hauler', callsign: 'Ore Hauler', namedLaneContactId: 'lane-hauler' },
      });
      addEntity({
        id: 325, type: 'wreck', alive: true, team: 0, radius: 18,
        pos: { x: -640, y: 0, z: -260 }, vel: { x: 0, y: 0, z: 0 },
        data: { name: 'Split Hull' },
      });
      addEntity({
        id: 326, type: 'pickup', alive: true, team: 0, radius: 8,
        pos: { x: -420, y: 0, z: -180 }, vel: { x: 0, y: 0, z: 0 },
        data: { name: 'Salvage Crate' },
      });
      state.world.activeSector.hazards = [
        { type: 'nebula', center: { x: -1100, z: 860 }, radius: 520, intensity: 0.4 },
      ];
      state.player.targetId = 320;
    } else if (preset === 'fight') {
      state.simTime = 242.4;
      // 6 distinct enemy kinds so every role glyph reads at a glance:
      // light_fighter, heavy, support, sniper, rammer, minelayer (+ boss!)
      const enemies = [
        { id: 330, x: 165, z: 120, vx: -58, vz: -32, rot: -2.6, enemyTypeId: 'wasp_swarmer', name: 'Wasp Swarmer' },
        { id: 331, x: 205, z: 75, vx: -52, vz: -18, rot: -2.8, enemyTypeId: 'wasp_swarmer', name: 'Wasp Swarmer' },
        { id: 332, x: -210, z: 140, vx: 38, vz: -35, rot: -0.7, enemyTypeId: 'bruiser_brawler', name: 'Bruiser Brawler' },
        { id: 333, x: -135, z: 205, vx: 22, vz: -28, rot: -0.9, enemyTypeId: 'warden_escort', name: 'Warden Escort' },
        { id: 334, x: 340, z: -195, vx: -18, vz: 30, rot: 2.1, enemyTypeId: 'lancer_sniper', name: 'Lancer Sniper' },
        { id: 335, x: -95, z: -165, vx: 72, vz: 95, rot: 0.9, enemyTypeId: 'detonator_dart', name: 'Detonator Dart' },
        { id: 336, x: 115, z: -225, vx: -42, vz: 14, rot: 2.8, enemyTypeId: 'mine_layer_jackal', name: 'Mine-Layer Jackal' },
        { id: 337, x: -330, z: -90, vx: 20, vz: 14, rot: 0.6, enemyTypeId: 'mirrorjaw_foreman', name: 'Mirrorjaw Foreman', isBoss: true },
        { id: 347, x: 250, z: 210, vx: -30, vz: -40, rot: -2.2, enemyTypeId: 'tether_control_raider', name: 'Tether Raider' },
        { id: 348, x: -60, z: 300, vx: 6, vz: -10, rot: -1.6, enemyTypeId: 'nest_carrier', name: 'Nest Carrier' },
        { id: 349, x: 380, z: -40, vx: -48, vz: 30, rot: 2.6, enemyTypeId: 'corsair_raider', name: 'Corsair Raider' },
        // Off-edge reinforcements (proximity-sized rim pins)
        { id: 338, x: 860, z: 240, vx: -40, vz: -10, rot: 3.0, enemyTypeId: 'wasp_swarmer', name: 'Flanker' },
        { id: 339, x: -1450, z: 980, vx: 30, vz: -20, rot: -0.5, enemyTypeId: 'corsair_raider', name: 'Far Raider' },
      ];
      for (const en of enemies) {
        addEntity({
          id: en.id, type: 'ship', alive: true, team: 5, radius: en.isBoss ? 32 : 16,
          pos: { x: en.x, y: 0, z: en.z }, vel: { x: en.vx, y: 0, z: en.vz }, rot: en.rot,
          data: {
            enemyTypeId: en.enemyTypeId,
            callsign: en.name,
            ...(en.isBoss ? { boss: { kind: 'sector', name: en.name, wave: 0, fightId: null, scoreId: null, mode: 'adventure' } } : {}),
            ai: { huntPlayer: true, targetId: state.playerId, state: 'attack' },
          },
        });
      }
      // Friendly wingman & salvage in the arena
      addEntity({
        id: 340, type: 'ship', alive: true, team: 1, factionId: 'faction_scn', radius: 14,
        pos: { x: 85, y: 0, z: -65 }, vel: { x: -32, y: 0, z: 42 }, rot: 2.2,
        data: { defId: 'ship_hornet', trafficRole: 'escort', callsign: 'Wingman Alpha', ownerId: state.playerId },
      });
      addEntity({
        id: 341, type: 'pickup', alive: true, team: 0, radius: 8,
        pos: { x: -55, y: 0, z: 85 }, vel: { x: 0, y: 0, z: 0 }, data: { name: 'Scrap Core' },
      });
      // Solid arena bank plates + furnace + mines + active snare field (Room + Hazards!)
      addEntity({
        id: 342, type: 'station', alive: true, team: 0, radius: 48,
        pos: { x: 295, y: 0, z: 45 }, vel: { x: 0, y: 0, z: 0 }, rot: 1.48,
        data: { roomOwner: 'survival-arena', roomKind: 'plate', foundryPlate: { halfWidth: 68, halfDepth: 10 } },
      });
      addEntity({
        id: 343, type: 'station', alive: true, team: 0, radius: 48,
        pos: { x: -290, y: 0, z: 220 }, vel: { x: 0, y: 0, z: 0 }, rot: -0.65,
        data: { roomOwner: 'survival-arena', roomKind: 'plate', foundryPlate: { halfWidth: 64, halfDepth: 10 } },
      });
      addEntity({
        id: 344, type: 'station', alive: true, team: 0, radius: 42,
        pos: { x: 35, y: 0, z: -265 }, vel: { x: 0, y: 0, z: 0 }, rot: 0,
        data: { roomOwner: 'survival-arena', roomKind: 'furnace' },
      });
      addEntity({
        id: 345, type: 'mine', alive: true, team: 5, radius: 10,
        pos: { x: 145, y: 0, z: -155 }, vel: { x: 0, y: 0, z: 0 }, data: { triggerRadius: 52 },
      });
      addEntity({
        id: 346, type: 'mine', alive: true, team: 5, radius: 10,
        pos: { x: 205, y: 0, z: -195 }, vel: { x: 0, y: 0, z: 0 }, data: { triggerRadius: 52 },
      });
      state.fields.snapshot = [
        { id: 'bench-snare', kind: 'snare', tag: 'hostile', center: { x: -160, z: 165 }, radius: 95 },
      ];
      state.player.targetId = 332;
      // Directional hull-hit rim flash coming from the rammer's flank
      state.ui.minimapBenchHit = { fromPos: { x: -180, z: -165 }, ageMs: 120, layer: 'hull' };
      state.nav.waypoint = null;
    } else if (preset === 'objective') {
      state.simTime = 240;
      // Off-screen / off-range objective at 4.6 km NE -> bright rim bearing notch + distance
      state.nav.waypoint = {
        label: 'Helios Relay', pos: { x: -3400, z: 3100 }, sectorId: 'sector_helios_prime',
      };
      addEntity({
        id: 350, type: 'station', alive: true, team: 0, factionId: 'faction_scn', radius: 80,
        pos: { x: 4200, y: 0, z: -1400 }, vel: { x: 0, y: 0, z: 0 }, rot: 0,
        data: { name: 'Vesta Yard', services: ['trade'] },
      });
      addEntity({
        id: 351, type: 'station', alive: true, team: 0, factionId: 'faction_scn', radius: 70,
        pos: { x: -1200, y: 0, z: -3800 }, vel: { x: 0, y: 0, z: 0 }, rot: 0,
        data: { isGate: true, name: 'Io Gate' },
      });
      addEntity({
        id: 352, type: 'ship', alive: true, team: 5, radius: 16,
        pos: { x: 3100, y: 0, z: 1400 }, vel: { x: -24, y: 0, z: -12 }, rot: 2.9,
        data: { enemyTypeId: 'corsair_raider', callsign: 'Raider Patrol', ai: { state: 'patrol' } },
      });
      addEntity({
        id: 353, type: 'ship', alive: true, team: 5, radius: 16,
        pos: { x: 480, y: 0, z: 260 }, vel: { x: -22, y: 0, z: -16 }, rot: 2.6,
        data: { enemyTypeId: 'lancer_sniper', callsign: 'Outpost Scout', ai: { state: 'patrol' } },
      });
      addEntity({
        id: 354, type: 'wreck', alive: true, team: 0, radius: 16,
        pos: { x: -540, y: 0, z: 420 }, vel: { x: 0, y: 0, z: 0 }, data: { name: 'Relay Wreck' },
      });
      state.player.targetId = 353;
    }
  };
  if (minimapPreset) seedMinimapScenario(minimapPreset);

  // By default in calm/idle/teach/cooldown/armed/plow/caption, move the bench hostile outside
  // weapons range so Adventure isn't forced into `fight`; in `fight`, add live off-screen attackers.
  const calmBenchMode = hudState === 'calm' || hudState === 'idle' || hudState === 'teach'
    || hudState === 'cooldown' || hudState === 'armed' || hudState === 'plow' || hudState === 'caption'
    || hudState === 'world-prompt' || hudState === 'news-long'
    || hudState === 'berth-offer' || hudState === 'berth-offer-near' || hudState === 'berth-run'
    || minimapPreset === 'calm' || minimapPreset === 'objective';
  if (calmBenchMode) {
    state.simTime = hudState === 'teach' ? 30 : 240;
    const raider = state.entities.get(13);
    if (raider) {
      raider.pos = { x: 4200, y: 0, z: 4200 };
      if (raider.data?.ai) { delete raider.data.ai.targetId; raider.data.ai.state = 'patrol'; }
    }
    const cradle = state.entities.get(12);
    if (cradle) cradle.team = 0;
    if (hudState === 'calm' || hudState === 'world-prompt') {
      // Nearby claimable asteroid + cargo + hailable contact so calm controls prove zero overlap.
      if (!state.entities.has(77)) {
        const rock = { id: 77, type: 'asteroid', alive: true, team: 0, radius: 38, pos: { x: 260, y: 0, z: -180 }, vel: { x: 0, y: 0, z: 0 }, data: { claimable: true } };
        state.entities.set(77, rock);
        state.entityList.push(rock);
      }
      state.player.cargo.items.cmdty_iron_ore = 8;
    }
    if (hudState === 'berth-offer' || hudState === 'berth-offer-near' || hudState === 'berth-run') {
      // HUD-2 item 12: a dockable station out of dock range. Near = on screen (the offer sits beside
      // it); far = off screen (the offer rides the safe edge toward it); run = the berth autopilot
      // is flying there (mode chip + approach lane).
      const near = hudState === 'berth-offer-near';
      const st = {
        id: 78, type: 'station', alive: true, team: 0, factionId: 'faction_scn', radius: 64,
        pos: near ? { x: 520, y: 0, z: -560 } : { x: 2600, y: 0, z: -1900 }, vel: { x: 0, y: 0, z: 0 },
        name: HELIOS_STATION_NAME,
        data: { stationId: 'station_helios', name: HELIOS_STATION_NAME, services: ['trade', 'repair'] },
      };
      state.entities.set(78, st);
      if (!state.entityList.some((e) => e && e.id === 78)) state.entityList.push(st);
      if (hudState === 'berth-run') {
        st.pos = { x: 700, y: 0, z: -620 };
        state.nav = state.nav || {};
        state.nav.waypoint = { label: HELIOS_STATION_NAME, pos: { x: st.pos.x, z: st.pos.z }, targetEntityId: 78, waypointKind: 'local' };
        state.nav.autopilot = { active: true, target: { x: st.pos.x, z: st.pos.z }, targetEntityId: 78, label: HELIOS_STATION_NAME, arrivalRadius: 36, status: 'armed' };
        state.ui = state.ui || {};
        state.ui.berthAutopilotStationId = 78;
      }
    }
    if (hudState === 'world-prompt') {
      // Station projected cleanly in open upper-right sky so the unified Dock prompt anchors to it.
      const st = {
        id: 78, type: 'station', alive: true, team: 0, factionId: 'faction_scn', radius: 64,
        pos: { x: 320, y: 0, z: -320 }, vel: { x: 0, y: 0, z: 0 },
        data: { stationId: 'station_helios', name: HELIOS_STATION_NAME, services: ['trade', 'repair'] },
      };
      state.entities.set(78, st);
      if (!state.entityList.some((e) => e && e.id === 78)) state.entityList.push(st);
    }
  } else if (hudState === 'fight' || hudState === 'ship-status' || hudState === 'shield-collapse') {
    state.simTime = 240;
    const offscreenHostiles = [
      { id: 81, x: 2400, z: -1600, callsign: 'FLANKER NORTH-EAST' },
      { id: 82, x: -2200, z: 1700, callsign: 'FLANKER SOUTH-WEST' },
    ];
    for (const oh of offscreenHostiles) {
      if (state.entities.has(oh.id)) continue;
      const e = {
        id: oh.id, type: 'ship', alive: true, team: 5, radius: 14,
        pos: { x: oh.x, y: 0, z: oh.z }, vel: { x: -40, y: 0, z: 40 },
        data: { defId: 'ship_kestrel', callsign: oh.callsign, ai: { huntPlayer: true, targetId: state.playerId }, weapons: ['wpn_pulse_s'], trafficRole: 'raider' },
      };
      state.entities.set(oh.id, e);
      state.entityList.push(e);
    }
  }
  if (hudState === 'ship-status') {
    // HUD-2 Item 5: live ship-status bench state — bow/port hit flash, firing + hot weapon pips,
    // and taut Line holding a throwable boulder ("Boulder · Light").
    const rock = { id: 90, type: 'asteroid', alive: true, team: 0, radius: 16, mass: 18, pos: { x: -120, y: 0, z: -140 }, vel: { x: 0, y: 0, z: 0 }, data: { name: 'Iron Rock' } };
    state.entities.set(90, rock);
    if (!state.entityList.some((e) => e && e.id === 90)) state.entityList.push(rock);
    state.player.tether = { active: true, targetId: 90, phase: 'taut', restLength: 140, strain: 0.42 };
    state._uiBenchShipStatus = {
      hits: { bow: 0.92, starboard: 0, port: 0.68, stern: 0 },
      hardpoints: ['firing', 'hot', 'idle'],
      lineActive: true,
      lineStrain: 0.48,
      lineTag: 'Iron Rock · Light',
    };
  } else if (hudState === 'shield-collapse') {
    if (playerEnt) {
      playerEnt.shield = 0;
      playerEnt.hull = 74;
    }
  } else if (hudState === 'heavy-stop') {
    // The heavy-hold tell (hud.js heavyHoldWarningLine): the ship runs fast with a rock inside its
    // live stop distance, so the HUD's readouts job paints "Stop … m · rock … m" on the Line
    // Ratchet's foot. Both distances come from the live braking solution and the placed rock.
    if (playerEnt) {
      playerEnt.vel = { x: 0, y: 0, z: -1500 };
      const rock = {
        id: 91, type: 'asteroid', alive: true, team: 0, radius: 18, mass: 600,
        pos: { x: playerEnt.pos.x + 900, y: 0, z: playerEnt.pos.z - 1100 }, vel: { x: 0, y: 0, z: 0 },
        data: { name: 'Ore Rock' },
      };
      state.entities.set(91, rock);
      if (!state.entityList.some((e) => e && e.id === 91)) state.entityList.push(rock);
    }
  }
  if (hudState === 'cooldown') {
    state.fields.cooldowns = { well: state.simTime + 4.2, repulsor: state.simTime + 2.4 };
    state.player.massSeed = { cooldownUntil: state.simTime + 7.1 };
  } else if (hudState === 'armed') {
    state.player.armedChargeCount = 1;
    state.player.cargo.items.cmdty_impulse_charge = 4;
  } else if (hudState === 'plow') {
    state.fields.coneActive = true;
    state.fields.plowRockCount = 3;
    state.fields.active = [{ kind: 'well', tag: 'player', expireAt: state.simTime + 6 }];
  } else if (hudState === 'caption') {
    state._uiBenchPowerCaption = { name: 'Pull', text: 'Drags everything near the cursor together' };
  }

  // Override worldToScreen in fight mode so far off-screen attackers project off-screen for threatHalo.
  if (hudState === 'fight' || hudState === 'ship-status' || hudState === 'shield-collapse' || hudState === 'world-prompt'
    || hudState === 'berth-offer' || hudState === 'berth-offer-near' || hudState === 'berth-run') {
    ctx.helpers.worldToScreen = (world, out = {}) => {
      const x = window.innerWidth / 2 + ((world && world.x) || 0) * 0.4;
      const y = window.innerHeight * 0.62 + ((world && world.z) || 0) * 0.4;
      const onScreen = x >= 0 && x <= window.innerWidth && y >= 0 && y <= window.innerHeight;
      out.x = x; out.y = y; out.onScreen = onScreen; out.behind = false;
      return out;
    };
  }

  // The crowd states need the chase camera's handedness (world +X is screen left) and an honest off-screen
  // answer, or no arrow and no mark for an attack out of frame could show.
  if (opts.crowd) {
    ctx.helpers.worldToScreen = (world, out = {}) => {
      const pilot = state.entities.get(state.playerId)?.pos;
      const x = window.innerWidth / 2 - ((world?.x || 0) - (pilot?.x || 0)) * 0.5;
      const y = window.innerHeight / 2 - ((world?.z || 0) - (pilot?.z || 0)) * 0.5;
      out.x = x; out.y = y; out.onScreen = x >= 0 && x <= window.innerWidth && y >= 0 && y <= window.innerHeight;
      out.behind = false;
      return out;
    };
  }

  // Mount calm-state secondary controls in the exact uiRoot.js order: comms (+ its own hail prompt)
  // before createHud so hud.js adopts them into the top-right utility row, then bandHud, fieldBuild, and
  // racingHud AFTER createHud (since createHud resets #hud.innerHTML).
  // A Swarm run builds none of Adventure's pieces (src/ui/uiDoors.js), so its frames do not either.
  const adventure = opts.adventure !== false;
  let benchBand = null, benchFb = null, benchRace = null, benchComms = null;
  const mountAuxCalm = hudState === 'calm' || hudState === 'teach' || hudState === 'fight' || hudState === 'news-long' || hudState === 'world-prompt';
  let auxMods = null;
  if (mountAuxCalm) {
    auxMods = await Promise.all([
      import('../src/ui/comms.js'),
      import('../src/ui/bandHud.js'),
      import('../src/ui/fieldBuild/fieldBuildMode.js'),
      import('../src/ui/racingHud.js'),
    ]);
    document.getElementById('sf-comms')?.remove();
    document.getElementById('sf-comm-backlog-btn')?.remove();
    document.getElementById('sf-comm-backlog')?.remove();
    document.getElementById('sf-band-hud')?.remove();
    document.getElementById('sf-contact-hail')?.remove();
    document.querySelector('.fb-pill-btn')?.remove();
    document.getElementById('field-build-root')?.remove();
    document.getElementById('race-tape')?.remove();
    benchComms = auxMods[0].createComms(ctx, { adventure });
  }
  const hud = createHud(ctx, null, { adventure });
  // CARGO-BAG-UI: `?bag=empty|half|full|over|gear|salvage|picked|drag|split|sealed` opens the bag
  // in flight over a seeded hold (the real module, the real intents).
  const bagFixture = params.get('bag');
  if (bagFixture && hud.cargoBag) {
    const c = state.player.cargo;
    c.slotCount = 16;
    const S = (commodityId, qty) => ({ commodityId, qty });
    c.slots = bagFixture === 'empty' ? []
      : bagFixture === 'full' || bagFixture === 'over'
        ? Array.from({ length: bagFixture === 'over' ? 18 : 16 }, (_, i) => S(['cmdty_ore_iron', 'cmdty_ore_copper', 'cmdty_ice_water', 'cmdty_refined_metals'][i % 4], i % 4 === 2 ? 10 : 20))
        : [S('cmdty_ore_iron', 20), S('cmdty_ore_iron', 13), S('cmdty_ore_copper', 20), S('cmdty_ice_water', 7),
          S('cmdty_refined_metals', 4), S('cmdty_filament_sample', 1), S('cmdty_gem_ruby', 3)];
    c.items = {};
    for (const s of c.slots) c.items[s.commodityId] = (c.items[s.commodityId] || 0) + s.qty;
    c.usedMass = 41.6;
    state.player.moduleInventory = bagFixture === 'gear'
      ? [{ defId: 'mod_shield_booster_s', instanceId: 'g1' }, { defId: 'mod_shield_liner_s', instanceId: 'g2' }, { defId: 'mod_shield_capacitor_m', instanceId: 'g3' }]
      : [];
    state.player.marketMemory = { station_helios: { cmdty_ore_iron: { sell: 19, buy: 22, seenAt: 200 } } };
    hud.cargoBag.open();
    if (bagFixture === 'gear' || bagFixture === 'salvage') hud.cargoBag.setTab(bagFixture);
    if (bagFixture === 'picked' || bagFixture === 'split') hud.cargoBag.pick(1);
    if (bagFixture === 'sealed') bus.emit('cargo:jettisonSealed', { commodityId: 'cmdty_refined_metals', requested: 4, sellable: 0, reserved: 4, slotIndex: 4 });
    if (bagFixture === 'drag') {
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      const slot = document.querySelector('#sf-bag .sf-bag__slot[data-slot="1"]');
      const r = slot.getBoundingClientRect();
      const opts = (x, y) => ({ bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0, pointerId: 7, pointerType: 'mouse' });
      slot.dispatchEvent(new PointerEvent('pointerdown', opts(r.x + 20, r.y + 20)));
      document.dispatchEvent(new PointerEvent('pointermove', opts(r.x - 40, r.y + 30)));
      document.dispatchEvent(new PointerEvent('pointermove', opts(window.innerWidth * 0.58, window.innerHeight * 0.36)));
    }
  }
  if (mountAuxCalm && auxMods) {
    benchBand = auxMods[1].createBandHud(ctx);
    if (adventure) benchFb = auxMods[2].createFieldBuildMode({ state, bus, registry });
    benchRace = auxMods[3].mountRacingHud({ root: hudRoot, bus, state, screens: manager });
    if (hudState === 'calm') {
      bus.emit('contactHail:availability', { enabled: true, targetId: 11, kind: 'trader', label: 'Hail Relief-Freighter' });
    }
    window.__benchAuxHud = { comms: benchComms, band: benchBand, fb: benchFb, race: benchRace };
  }
  // index.html mounts #alerts as a #ui-root child beside #hud, where `#ui-root > div` makes it
  // absolute and the HUD sheet's `top` places the lane. Nested inside #hud it stayed static, every
  // `top` was inert, and the lane printed over the top-left waypoint card (D261). A fresh host per
  // mount keeps earlier createAlerts instances writing to their detached node, as the old wipe did.
  document.getElementById('alerts')?.remove();
  const alertsRoot = document.createElement('div');
  alertsRoot.id = 'alerts';
  // index.html seats it inside the Stage banner slot, so banner cards (postcard, tutorial card)
  // join the same lane the HUD places; the bench page carries the same slot.
  (document.getElementById('sf-stage-banner') || hudRoot.parentElement || hudRoot).appendChild(alertsRoot);
  // The game always runs its banners through the Stage: one seat, most urgent first.
  ctx.stage = (await import('../src/ui/stage.js')).createStage(ctx);
  const alerts = createAlerts(ctx);
  hudRoot.dataset.threat = hudRoot.dataset.threat || 'contact';
  document.body.classList.remove('sf-swarm-flight');
  // One persistent affordance + one warning through the live event path, so the annunciator is
  // lit in the frame rather than judged empty. In-run swarm is never in a berth — skip the dock cue.
  if (opts.dockCue !== false && !String(hudState).startsWith('berth-')) {
    bus.emit('dock:range', hudState === 'world-prompt'
      ? { inRange: true, stationId: 'station_helios' }
      : { inRange: true });
  }
  if (hudState === 'shield-collapse') {
    // HUD-2 item 10: hold the 180 ms collapse beat on the glass (the class the live path sets),
    // so the frame shows what the effect paints: the shield meter and a thin edge, nothing more.
    setTimeout(() => {
      hudRoot.classList.add('sf-hud--glitch');
      const glitch = hudRoot.querySelector('.sf-hud-glitch-overlay');
      if (glitch) { glitch.classList.add('active'); glitch.style.animation = 'none'; glitch.style.opacity = '1'; }
    }, 400);
    bus.emit('combat:damage', {
      targetId: state.playerId, isPlayer: true, brokeShield: true,
      shieldDamage: 48, hullDamage: 12, applied: 60,
      attackerId: 13, fromPos: { x: 240, z: -120 },
    });
  }
  // Mirror alerts.js' real announce path for a shield break: SHIELDS DOWN surfaces as a DANGER
  // voice (kind 'danger', priority 110). An ordinary hit says nothing (the rim's hit arc does).
  // Omit in calm/teach/idle bench modes so calm flight is genuinely calm.
  if (!calmBenchMode) {
    bus.emit('voice:surface', { id: 'alert:shield-down', channel: 'alert', priority: 110, kind: 'danger', text: 'SHIELDS DOWN', ttl: 30 });
  }
  // One marketNews instance per page (a --walk remount would otherwise stack subscriptions and
  // double-commit each headline). In a live Survival run its gate keeps the ticker silent —
  // the crucibleHud shot proves that suppression too.
  if (!window.__benchMarketNews) window.__benchMarketNews = createMarketNews(ctx);
  bus.emit('news:publish', {
    text: 'TRAGEDY AT HELIOS: RELIEF FREIGHTER LOST WITH ALL HANDS — CONVOY LANES CLOSED',
    kind: 'news', sourceRef: 'bench:helios-relief', stationId: 'station_helios',
  });
  // A live FLYBY telegraph aimed at the player, from the hostile projected over the command deck.
  // A Swarm fight never prints it, and the run is not marked Swarm until after this mount.
  if (!calmBenchMode && opts.adventure !== false) {
    bus.emit('ai:telegraph', {
      kind: 'engine_flare', entityId: 12, targetId: state.playerId, durationTicks: 600,
    });
  }
  // MAPS-1: `?minimapT=<seconds>` advances the clock so a short sequence of shots proves the
  // minimap's sensor ping moves (and, with --reduced-motion=reduce, that it does not).
  const minimapT = Number(params.get('minimapT'));
  if (Number.isFinite(minimapT) && minimapT !== 0) state.simTime += minimapT;
  // `?minimapCast=1`: a composed round announces its cast (the composer's event, through the bus).
  // `?minimapBerth=1` (with minimap=calm): the fly-to-berth autopilot is taking the ship to Helios.
  if (params.get('minimapBerth') && state.entities.has(320)) {
    state.nav.autopilot = { ...(state.nav.autopilot || {}), active: true, targetEntityId: 320 };
    state.ui.berthAutopilotStationId = 320;
    state.nav.waypoint = null; // the lane alone, not the objective course on the same path
  }
  if (params.get('minimapCast')) {
    bus.emit('encounter:castAnnounced', { wave: 4, recipeId: 'bench', line: 'A rushing pack, with a sniper on the rim', answer: 'Break its line with a rock', jobs: ['rush', 'reach', 'deny'], groups: [], tick: 0 });
  }
  try {
    if (typeof hud.forceRefresh === 'function') hud.forceRefresh();
    if (typeof hud.frame === 'function') {
      for (let i = 0; i < 8; i++) hud.frame(1 / 60);
    }
    if (window.__benchAuxHud) {
      window.__benchAuxHud.band?.update?.();
      window.__benchAuxHud.fb?.frame?.(1 / 60, { hudVisible: true });
      window.__benchAuxHud.race?.frame?.(state);
    }
    if (alerts && typeof alerts.tick === 'function') alerts.tick();
  } catch (error) {
    note(`HUD frame: ${error && error.message ? error.message : String(error)}`);
  }
  window.__benchHud = hud;
  if (opts.blockedLine) {
    // Composition proof for the blocked shot with the trigger held. The live query (line-of-sight
    // witness / shield intercept) needs native physics bodies a still does not have, so this shows
    // the same 'No shot' tag the HUD shows beside the sight when gunLineDenial answers while fire is
    // held (tested in test/gun-line-denial.test.mjs). The sight sits at the frame's centre.
    const pip = hudRoot.querySelector('.sf-leadpip');
    const noShot = hudRoot.querySelector('.sf-noshot');
    const seat = `translate3d(${Math.round(innerWidth / 2) + 26}px,${Math.round(innerHeight / 2)}px,0) translate(0,-50%)`;
    // The HUD keeps ticking and writes its own (unblocked) answer back every frame, which erased a
    // one-time write before the photograph. Hold the denial: re-apply it whenever the HUD rewrites.
    const hold = () => {
      if (pip && pip.getAttribute('data-denial') !== 'blocked') pip.setAttribute('data-denial', 'blocked');
      if (noShot && !noShot.classList.contains('visible')) noShot.classList.add('visible');
      if (noShot && noShot.style.transform !== seat) noShot.style.transform = seat;
    };
    hold();
    if (typeof MutationObserver === 'function') {
      const watch = new MutationObserver(hold);
      window.__benchDenialWatch = watch;
      if (pip) watch.observe(pip, { attributes: true, attributeFilter: ['data-denial'] });
      if (noShot) watch.observe(noShot, { attributes: true, attributeFilter: ['class', 'style'] });
    }
  }
    // A single frame renders the "now"; the instruments' reactive writes (lamina fill, bar
    // segments, gauge fraction) settle on the driven frames the live route runs. A bench still
    // proves composition, type, material and light; ui-look proves the reactions on the live route.
    note('— flight HUD mounted (createHud) + dock status + warn floor lit');
}

/** Flight HUD plus the Crucible run readout, in the swarm state the demo plays. */
async function mountCrucibleHud(options = {}) {
  await mountFlightHud({ dockCue: false, adventure: false, crowd: options.crowd === true });
  document.body.classList.add('sf-swarm-flight');
  const run = state.run || (state.run = {});
  run.kind = 'survival';
  run.phase = 'active';
  run.ruleset = 'swarm';
  run.arenaId = 'helios_core';
  run.wave = 4;
  run.score = 1860;
  run.credits = 240;
  run.xp = 920;
  run.level = 3;
  run.threatBudget = 12;
  run.spawnedThreat = 12;
  run.resolvedThreat = 7;
  const { survivalHud } = await import('../src/ui/survivalHud.js');
  survivalHud.init({ state, bus });
  survivalHud._waveProgress = { wave: 4, remainingTicks: 32 * 60, durationTicks: 60 * 60 };
  survivalHud._chain = 18;
  survivalHud._chainBest = 24;
  survivalHud._objective = 'ELITE';
  // OVH-01b: `?levelup=1` — a pick banked and the level-up beat on the glass (the bar's flash and "LEVEL n").
  if (params.get('levelup')) {
    run.level = 4;
    run.pilot = { nodes: [], points: {}, banked: Number(params.get('levelup')) || 1, offer: null };
    bus.emit('run:levelUp', { level: 4, previousLevel: 3, xp: run.xp, banked: run.pilot.banked });
  }
  // W-1: `?boss=1` — a live Iron Maw on the Swarm plate. Its hull is the bar (420 of 680) and
  // its authored plates ride as pips, one torn. The one boss record (capitalBossRecord) reads
  // this exactly as it reads a real fight: a marked champion body plus its capital fight row.
  if (params.get('boss')) {
    const { requireCapitalBossEncounter } = await import('../src/data/encounters/capital-boss.js');
    const spec = requireCapitalBossEncounter('capital_boss_hulk');
    const boss = state.entities.get(state.player.targetId)
      || [...state.entities.values()].find((e) => e && e.type === 'ship' && e.id !== state.playerId);
    if (boss) {
      boss.data = boss.data || {};
      boss.data.boss = { kind: 'swarm', name: 'Iron Maw', wave: 10, fightId: null, scoreId: null, mode: 'swarm' };
      boss.hullMax = 680;
      boss.hull = 420;
      const plates = (spec.plates || []).filter(Boolean).map((p, i) => ({ id: p.id, attached: i !== 1 }));
      state.capitalBossEncounters = { fights: { bench: {
        bossId: boss.id, encounterId: 'capital_boss_hulk', terminal: null, plates,
      } } };
      const plan = state.run;
      plan.wave = 5; // the Iron Maw's own round (swarmBossFor(5))
      survivalHud._waveProgress = { wave: 5, remainingTicks: 32 * 60, durationTicks: 60 * 60 };
      bus.emit('swarm:bossHp', { name: 'Iron Maw', frac: 420 / 680, alive: true, total: 1 });
    }
  }
  // MAPS-1: when shooting Swarm with `?hudState=minimap-*` or `?minimap=*`, align Swarm-native
  // objects cleanly (arena Bench/Station in calm, off-screen Extraction Gate in objective).
  const hudStateParam = params.get('hudState') || '';
  const minimapPreset = params.get('minimap')
    || (hudStateParam.startsWith('minimap-') ? hudStateParam.slice('minimap-'.length) : '');
  if (minimapPreset === 'calm') {
    const hub = state.entities.get(320);
    if (hub && hub.data) { hub.data.circuitMark = true; hub.data.name = 'Pit Bench'; hub.pos = { x: 260, y: 0, z: 160 }; }
    const depot = state.entities.get(322);
    if (depot && depot.data) { depot.data.circuitMark = true; depot.data.name = 'Supply Pad'; depot.pos = { x: -240, y: 0, z: -180 }; }
    const gate = state.entities.get(321);
    if (gate && gate.data) { gate.data.circuitMark = true; gate.data.name = 'Wave Gate'; gate.pos = { x: -340, y: 0, z: 220 }; }
    for (let id = 301; id <= 314; id += 1) {
      const rk = state.entities.get(id);
      if (rk && rk.pos) { rk.pos.x *= 0.36; rk.pos.z *= 0.36; }
    }
    const escort = state.entities.get(323);
    if (escort && escort.pos) { escort.pos.x = 140; escort.pos.z = -95; }
    const hauler = state.entities.get(324);
    if (hauler && hauler.pos) { hauler.pos.x = -140; hauler.pos.z = 110; }
    const wreck = state.entities.get(325);
    if (wreck && wreck.pos) { wreck.pos.x = 180; wreck.pos.z = -170; }
    const loot = state.entities.get(326);
    if (loot && loot.pos) { loot.pos.x = 95; loot.pos.z = -120; }
    state.nav.waypoint = null;
    state.player.targetId = 320;
  } else if (minimapPreset === 'objective') {
    state.nav.waypoint = {
      label: 'Extraction Gate', pos: { x: -1350, z: 1080 }, sectorId: 'sector_helios_prime', swarmObjective: true,
    };
    const yard = state.entities.get(350);
    if (yard && yard.data) { yard.data.circuitMark = true; yard.pos = { x: 960, y: 0, z: -320 }; }
    const gate = state.entities.get(351);
    if (gate && gate.data) { gate.data.circuitMark = true; gate.pos = { x: -340, y: 0, z: -980 }; }
    const scout = state.entities.get(353);
    if (scout && scout.pos) { scout.pos.x = 220; scout.pos.z = 140; }
    const raider = state.entities.get(352);
    if (raider && raider.pos) { raider.pos.x = 920; raider.pos.z = 420; }
    for (let id = 301; id <= 314; id += 1) {
      const rk = state.entities.get(id);
      if (rk && rk.pos) { rk.pos.x *= 0.36; rk.pos.z *= 0.36; }
    }
    state.player.targetId = 353;
  }
  if (hudStateParam === 'cast' || params.get('minimapCast')) {
    bus.emit('encounter:castAnnounced', {
      wave: 4, recipeId: 'bench',
      line: 'A rushing pack, with a sniper on the rim',
      answer: 'Break its line with a rock',
      jobs: ['rush', 'reach', 'deny'],
      groups: [], tick: 0,
    });
  }
  if (hudStateParam === 'headlines') {
    const { swarmJuiceHud } = await import('../src/ui/swarmJuiceHud.js');
    swarmJuiceHud.init({ state, bus, helpers: { worldToScreen: (w, o = {}) => { o.x = window.innerWidth / 2 + (w?.x || 0) * 0.4; o.y = window.innerHeight * 0.62 + (w?.z || 0) * 0.4; o.onScreen = true; return o; } } });
    // The announcer seats its line in its own DOM, which the first update builds (live, the
    // frame loop has long since run before any word is spoken).
    swarmJuiceHud.update(1 / 60, state);
    bus.emit('swarm:overdrive', { active: true });
    bus.emit('swarm:announce', { kind: 'multikill', text: 'SWARM WIPE', count: 5 });
    bus.emit('swarm:announce', { kind: 'collateral', text: 'COLLATERAL' });
    swarmJuiceHud.update(1 / 60, state);
    survivalHud._overdrive = true;
  }
  if (hudStateParam === 'slam') {
    // The round card as a player meets it: `?hudState=slam&hudWave=N` raises the real swarm:roundSlam
    // for round N, so the card (round name, the Kiln question, the answering verb) can be shot.
    const { swarmJuiceHud } = await import('../src/ui/swarmJuiceHud.js');
    swarmJuiceHud.init({ state, bus, helpers: { worldToScreen: (w, o = {}) => { o.x = window.innerWidth / 2 + (w?.x || 0) * 0.4; o.y = window.innerHeight * 0.62 + (w?.z || 0) * 0.4; o.onScreen = true; return o; } } });
    swarmJuiceHud.update(1 / 60, state);
    const slamWave = Math.max(1, Math.min(30, Number.parseInt(params.get('hudWave') || '2', 10) || 2));
    bus.emit('swarm:roundSlam', { wave: slamWave });
    swarmJuiceHud.update(1 / 60, state);
  }
  if (hudStateParam === 'floor-shop' || hudStateParam === 'floor-shop-fight') {
    const playerNow = state.entities.get(state.playerId);
    if (playerNow) playerNow.pos = { x: 0, y: 0, z: 0 };
    const padNear = {
      id: 910, type: 'pickup', alive: true, team: 0, radius: 18,
      pos: { x: 65, y: 0, z: -48 }, vel: { x: 0, y: 0, z: 0 },
      data: {
        kind: 'swarm_floor_pad',
        swarmFloorPad: {
          padId: 'foundry-tap-west', kind: 'tap', modId: 'stripped',
          price: 1500, label: 'LIGHT FRAME · 1,500',
        },
      },
    };
    const padFar = {
      id: 911, type: 'pickup', alive: true, team: 0, radius: 18,
      pos: { x: -340, y: 0, z: -180 }, vel: { x: 0, y: 0, z: 0 },
      data: {
        kind: 'swarm_floor_pad',
        swarmFloorPad: {
          padId: 'foundry-crate', kind: 'crate',
          price: 950, label: 'THE CRATE · 950', fitPreview: 'Fits empty slot 2',
        },
      },
    };
    for (const ent of [padNear, padFar]) {
      state.entities.set(ent.id, ent);
      if (!state.entityList.some((e) => e && e.id === ent.id)) state.entityList.push(ent);
    }
    if (hudStateParam === 'floor-shop') {
      // Calm between enemies: push hostiles far so the nearby pad opens cleanly right over itself.
      for (const id of [11, 12, 13]) {
        const e = state.entities.get(id);
        if (e && e.pos) { e.pos.x = 4200; e.pos.z = 4200; }
      }
    } else {
      // Under fire: nearby hostile shooting at the player suppresses the un-armed shop card.
      const h = state.entities.get(13);
      if (h && h.pos) { h.pos.x = 120; h.pos.z = -90; }
      bus.emit('combat:damage', { targetId: state.playerId, isPlayer: true, applied: 8, hullDamage: 8, attackerId: 13 });
    }
  }
  survivalHud.update(1 / 60, state);
  // Mount the Swarm door's one plate. Overlay events and the base shot update
  // the same owner, just as uiDoors and uiRoot.frame do in a live flight.
  const { createSwarmRunHud } = await import('../src/ui/swarmHudLayer.js');
  benchRunHud = createSwarmRunHud({ bus, readView: (st) => survivalHud.swarmRunView(st) });
  const frameRunPlate = () => benchRunHud.update(state);
  frameRunPlate();
  window.__benchRunPlate = frameRunPlate;
  const hudRoot = document.getElementById('hud');
  if (hudRoot) hudRoot.dataset.threat = 'near';
  try {
    for (let i = 0; i < 8; i++) { window.__benchHud?.frame?.(1 / 60); frameRunPlate(); }
    if (window.__benchAuxHud) {
      window.__benchAuxHud.band?.update?.();
      window.__benchAuxHud.fb?.frame?.(1 / 60, { hudVisible: true });
      window.__benchAuxHud.race?.frame?.(state);
    }
  } catch { /* composition still; live route owns reactions */ }
  // Chips measured by ResizeObserver (threat tells) seat on the frame after their text lands, as
  // they do live; one real animation frame later, re-run the HUD so the still shows the seat.
  await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  try { for (let i = 0; i < 2; i++) { window.__benchHud?.frame?.(1 / 60); frameRunPlate(); } } catch { /* still */ }
  const plate = document.querySelectorAll('.sf-swhud');
  note('— crucible HUD mounted (flight cluster + the Swarm run plate)'
    + ` · run plate ${plate.length === 1 ? (plate[0].hidden ? 'hidden' : 'live') : `${plate.length} mounted`}`
    + ` · run ${run.kind}/${run.phase}`);
}

async function back() {
  stack.pop();
  const previous = stack[stack.length - 1];
  if (current === 'manifest') {
    // Both direct table fixtures and the station's Play control return to the same docked Bar.
    if (previous === 'station') stack.pop();
    await goto('station-bar');
    return;
  }
  if (previous && previous !== current) { stack.pop(); await goto(previous); }
  else if (current) await goto(current);
}

function showBroken(id, why) {
  screensEl.innerHTML = '';
  hudEl.innerHTML = ''; document.getElementById('alerts')?.remove();
  const panel = document.createElement('div');
  panel.id = 'bench-broken';
  panel.innerHTML = `<strong>${id} is not mountable in the bench</strong>${why}. `
    + 'Live route: <code>node scripts/ui-look.mjs --only=' + id + '</code>.';
  screensEl.appendChild(panel);
  note(`— ${id}: NOT MOUNTABLE (${why})`);
}

for (const shot of UI_BENCH_SHOTS) {
  const option = document.createElement('option');
  option.value = shot.id;
  option.textContent = shot.id === shot.screen ? shot.id : `${shot.id} — ${shot.screen}`;
  picker.appendChild(option);
}
picker.addEventListener('change', () => { stack.length = 0; void goto(picker.value); });

stillInput.addEventListener('change', () => {
  const value = stillInput.value.trim();
  bgEl.src = value || BACKDROPS.title;
});

// Click intents: the bench listens at the capture phase, so every control on the screen reports
// what it asked for even if the screen navigates immediately afterwards.
document.addEventListener('click', (event) => {
  const control = event.target.closest?.('button, [data-action], .k-row, .k-tile');
  const host = document.getElementById('ui-root');
  if (!control || !(screensEl.contains(control) || hudEl.contains(control) || host?.contains(control))) return;
  const label = (control.getAttribute('aria-label') || control.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 40);
  const action = control.dataset.action || '';
  note(`${current || 'screen'} · click "${label}"${action ? ` [${action}]` : ''}`);
}, true);

// HUD stylesheet, so the bench can show HUD chrome over the still when a screen expects it.
injectHudCss();
// Game boot loads the station sheet set up front (main.js, ledger D15) — the bench does the same
// so a screen is judged against the cascade the player actually has from first paint.
ensureStationStylesheet();

void goto(params.get('screen') || 'pause');

function labelOf(el) {
  return (el.getAttribute('aria-label') || el.innerText || el.dataset.action || '')
    .trim().replace(/\s+/g, ' ').slice(0, 48);
}

function shownRect(el) {
  // a closed fold's content keeps its box but is neither drawn nor reachable
  if (foldedAway(el)) return null;
  const rect = el.getBoundingClientRect();
  if (rect.width < 8 || rect.height < 8) return null;
  const style = styleOf(el);
  if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0) return null;
  return rect;
}

function benchRoots() {
  return [screensEl, hudEl, document.getElementById('ui-root')].filter(Boolean);
}

function visibleControls() {
  const seen = new Set();
  const found = [];
  for (const root of benchRoots()) {
    // `[data-why]` rides along: a tier-2 hover/focus reveal is a picture change a reviewer must be
    // able to see (whyReveal.js carriers are readouts with a keyboard seat, not always buttons).
    for (const el of root.querySelectorAll('button, a, [role="tab"], [role="button"], input, select, summary, [data-action], [data-why]')) {
      if (seen.has(el) || el.closest('#bench-bar, #bench-broken, #bench-intent')) continue;
      // A control under an `inert` layer is covered and unreachable (a dossier sheet makes the screen behind it
      // inert on a phone): it is not a control the player has, so it cannot collide with the sheet's verbs.
      if (el.closest('[inert]')) continue;
      if (!shownRect(el)) continue;
      seen.add(el);
      found.push(el);
    }
  }
  return found;
}

function popupCount() {
  let count = 0;
  for (const el of document.querySelectorAll('[role="tooltip"], [role="dialog"], [role="menu"], [data-tooltip]')) {
    if (el.closest('#bench-bar, #bench-intent')) continue;
    if (el.hidden) continue;
    if (shownRect(el)) count += 1;
  }
  return count;
}

function scrollHold(el) {
  const rect = el.getBoundingClientRect();
  for (let node = el.parentElement; node && node !== document.body; node = node.parentElement) {
    const style = styleOf(node);
    if (style.display === 'contents') continue;
    const scrolls = /auto|scroll/.test(`${style.overflowY} ${style.overflowX}`);
    const clips = /hidden|clip/.test(`${style.overflowY} ${style.overflowX} ${style.overflow}`);
    if (!scrolls && !clips) continue;
    const host = node.getBoundingClientRect();
    const outside = rect.bottom > host.bottom + 4 || rect.top < host.top - 4
      || rect.right > host.right + 4 || rect.left < host.left - 4;
    if (!outside) continue;
    if (scrolls && (node.scrollHeight > node.clientHeight + 8 || node.scrollWidth > node.clientWidth + 8)) return { kind: 'scrolled', host: node };
    if (clips) return { kind: 'clipped', host: node };
  }
  return null;
}

/* ---------------------------------------------------------------------------
   The picture audit (2026-09-22). The control-only audit below reported "no
   overlapping controls" on station-market while "14 / YOU PAY / PER UNIT" sat
   on top of the body paragraph, and on chart while three panels of text were
   stacked illegibly in the bottom-left corner. It could not see either, because
   it only ever measured `visibleControls()` — buttons and inputs. Most of what
   a player reads is not a control.

   These four passes measure GLYPHS. A Range over each text node returns one
   rect per line box, tight to the type, so a wrapped paragraph is six small
   boxes rather than one tall one: a panel that only lands on its last line is
   caught, and a column standing beside it is not falsely accused.
   --------------------------------------------------------------------------- */

let styleCache = new WeakMap();
function styleOf(el) {
  let style = styleCache.get(el);
  if (!style) { style = getComputedStyle(el); styleCache.set(el, style); }
  return style;
}

function nameOf(el) {
  const id = el.id ? "#" + el.id : "";
  const cls = typeof el.className === "string" && el.className.trim()
    ? "." + el.className.trim().split(/[ \t]+/)[0] : "";
  return el.tagName.toLowerCase() + id + cls;
}

const AUDIT_CAP = 6;

function alphaOf(color) {
  const parts = String(color).match(/[\d.]+/g);
  if (!parts) return 0;
  if (parts.length < 4) return /transparent/i.test(color) ? 0 : 1;
  return Number(parts[3]);
}

// Text that is present for a screen reader and drawn for nobody. It still has a client rect, so
// without this an accessible name listing every tile on the Crucible door reads as five collisions.
function screenReaderOnly(style) {
  if (/inset\(\s*50%/.test(style.clipPath || '')) return true;
  if (/rect\(0(px)?[,\s]/.test(style.clip || '')) return true;
  return false;
}

function fadedOut(el) {
  for (let node = el; node && node !== document.body; node = node.parentElement) {
    const style = styleOf(node);
    if (style.display === 'none' || style.visibility === 'hidden') return true;
    if (Number(style.opacity) < 0.06) return true;
    if (screenReaderOnly(style)) return true;
    // A closed <details> still gives its content client rects in Chromium, so a collapsed "Quote
    // breakdown" read as six rows of type cut off by the panel below it. The reader sees a summary.
    if (node.parentElement && node.parentElement.tagName === 'DETAILS'
      && !node.parentElement.open && node.tagName !== 'SUMMARY') return true;
  }
  return false;
}

function unionRect(rects) {
  let left = Infinity; let top = Infinity; let right = -Infinity; let bottom = -Infinity;
  for (const r of rects) {
    left = Math.min(left, r.left); top = Math.min(top, r.top);
    right = Math.max(right, r.right); bottom = Math.max(bottom, r.bottom);
  }
  return { left, top, right, bottom, width: right - left, height: bottom - top };
}

// Every run of rendered type in the interface, with its per-line boxes.
function textRuns() {
  const runs = [];
  for (const root of benchRoots()) {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const text = (node.nodeValue || '').replace(/\s+/g, ' ').trim();
      if (text.length < 2) continue;
      const host = node.parentElement;
      if (!host || host.closest('#bench-bar, #bench-broken, #bench-intent')) continue;
      // SVG paint-server subtrees (defs/mask/clipPath/pattern/marker/symbol) never print type on
      // the page — the orrery's wordcut mask carries a copy of each label to punch a hole for it,
      // and a Range still hands that copy real boxes, so it must be skipped before it can accuse
      // the visible label it exists to protect.
      if (host.closest('defs, mask, clipPath, pattern, marker, symbol')) continue;
      if (fadedOut(host)) continue;
      const style = styleOf(host);
      if (alphaOf(style.color) < 0.06) continue;           // spacing tricks and sr-only labels
      const range = document.createRange();
      range.selectNodeContents(node);
      const rects = [];
      for (const rect of range.getClientRects()) {
        if (rect.width >= 4 && rect.height >= 4) rects.push(rect);
      }
      if (!rects.length) continue;
      const box = unionRect(rects);
      // A run scrolled out of the panel that holds it is not on screen, so it cannot collide with
      // anything that is. Its rect still exists, which is how an adventure prompt 250px below the
      // market's scroll viewport read as five collisions with the trade console drawn over it.
      // severedType still sees these -- being unreachable is its own finding.
      // A run straddling the edge of the panel that scrolls it is drawn only where the panel shows
      // it, so the collision test reads the visible part (`seen`): the clipped-away half of a help
      // row under the list's fade is not printed on top of the note set just below the list.
      const seen = clipToScrollers(host, rects);
      runs.push({ host, text, rects, box, seen, seenBox: seen.length ? unionRect(seen) : null, offstage: scrolledOutOfView(host, box) });
    }
  }
  return runs;
}

// Each line box cut to the visible rect of every ancestor that scrolls or clips; lines cut to a
// sliver are dropped. Only the collision test reads this; the other audits keep the full boxes.
function clipToScrollers(host, rects) {
  let out = rects.map((r) => ({ left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height }));
  for (let node = host.parentElement; node && node !== document.body && out.length; node = node.parentElement) {
    const style = styleOf(node);
    if (!/auto|scroll|hidden|clip/.test(`${style.overflow} ${style.overflowX} ${style.overflowY}`)) continue;
    const view = node.getBoundingClientRect();
    out = out.map((r) => {
      const left = Math.max(r.left, view.left); const right = Math.min(r.right, view.right);
      const top = Math.max(r.top, view.top); const bottom = Math.min(r.bottom, view.bottom);
      return { left, top, right, bottom, width: right - left, height: bottom - top };
    }).filter((r) => r.width >= 4 && r.height >= 4);
  }
  return out;
}

// True when the run sits outside the visible rect of the nearest ancestor that scrolls or clips.
function scrolledOutOfView(host, box) {
  for (let node = host.parentElement; node && node !== document.body; node = node.parentElement) {
    const style = styleOf(node);
    if (!/auto|scroll|hidden|clip/.test(`${style.overflow} ${style.overflowX} ${style.overflowY}`)) continue;
    const view = node.getBoundingClientRect();
    if (box.top >= view.bottom - 2 || box.bottom <= view.top + 2) return true;
    if (box.left >= view.right - 2 || box.right <= view.left + 2) return true;
  }
  return false;
}

function intersectArea(a, b) {
  const w = Math.min(a.right, b.right) - Math.max(a.left, b.left);
  const h = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
  return (w > 2 && h > 2) ? w * h : 0;
}

// A line box is taller than its ink: half the leading sits above the caps and half below the
// baseline. A 56px number stacked over its 10px legend therefore "overlaps" it by a few pixels of
// empty space, which accused every hero-and-label pair on shipworks. Shrink each box toward its
// ink before asking whether two runs collide.
function inkBox(rect) {
  // Proportional, with no ceiling. A 6px cap is right for body copy and useless for a 120px screen
  // title, whose leading alone is 20px -- the Crucible door's name "collided" with the blurb under
  // it on nothing but empty space.
  const trim = rect.height * 0.18;
  return {
    left: rect.left, right: rect.right,
    top: rect.top + trim, bottom: rect.bottom - trim,
    width: rect.width, height: Math.max(1, rect.height - trim * 2),
  };
}

function commonAncestor(a, b) {
  for (let node = a; node; node = node.parentElement) if (node.contains(b)) return node;
  return document.body;
}

// An opaque plate between two runs means the top one is a panel sitting over the other, not two
// lines of type fighting for the same pixels. A modal over a screen must not read as a defect.
function plateBetween(host, stopAt) {
  for (let node = host; node && node !== stopAt; node = node.parentElement) {
    const style = styleOf(node);
    // A rendered plate (a nine-slice PNG) hides what is behind it. A GRADIENT does not: almost
    // every panel in this tree paints a gradient, so treating background-image as a shield excused
    // every collision on the chart, where three semi-transparent panels sit on each other in the
    // bottom-left corner and the type smears together.
    if (/url\(/.test(style.backgroundImage)) return true;
    // 0.97, not 0.85: panels in this tree sit around 0.9, and type underneath a 0.9 plate still
    // shows through as a smear. That smear is the defect, not the exception to it.
    if (alphaOf(style.backgroundColor) >= 0.97) return true;
    if (style.backdropFilter && style.backdropFilter !== 'none') return true;
    if (node.matches('[role="dialog"], [aria-modal="true"]')) return true;
  }
  return false;
}

function shortText(text) {
  return text.length > 34 ? text.slice(0, 33) + '…' : text;
}

// 1. Type landing on type. Always a defect: nobody can read either one.
function tangledType(runs) {
  const found = [];
  // A 96px grid. A market with 47 commodities is ~400 runs, and comparing all of them pairwise
  // walked the DOM 80,000 times and timed the page out; only type sharing a cell can collide.
  const grid = new Map();
  const CELL = 96;
  runs.forEach((run, index) => {
    for (let cx = Math.floor(run.box.left / CELL); cx <= Math.floor(run.box.right / CELL); cx += 1) {
      for (let cy = Math.floor(run.box.top / CELL); cy <= Math.floor(run.box.bottom / CELL); cy += 1) {
        const key = cx + ":" + cy;
        const bucket = grid.get(key) || [];
        bucket.push(index);
        grid.set(key, bucket);
      }
    }
  });
  const tried = new Set();
  const pairs = [];
  for (const bucket of grid.values()) {
    for (let bi = 0; bi < bucket.length; bi += 1) {
      for (let bj = bi + 1; bj < bucket.length; bj += 1) {
        const key = bucket[bi] + ":" + bucket[bj];
        if (tried.has(key)) continue;
        tried.add(key);
        pairs.push([bucket[bi], bucket[bj]]);
      }
    }
  }
  for (const [i, j] of pairs) {
    if (found.length >= AUDIT_CAP) break;
    {
      const a = runs[i];
      const b = runs[j];
      if (a.offstage || b.offstage || !a.seenBox || !b.seenBox) continue;
      if (a.host === b.host || a.host.contains(b.host) || b.host.contains(a.host)) continue;
      // The same string twice in the same place is a drawing technique -- a stroke copy behind the
      // face for legibility over a bright scene, which is how alerts.js prints TAKING FIRE. You can
      // still read it, so it is not a collision.
      if (a.text === b.text) continue;
      if (!intersectArea(a.seenBox, b.seenBox)) continue;
      const shared = commonAncestor(a.host, b.host);
      if (plateBetween(a.host, shared) || plateBetween(b.host, shared)) continue;
      let worst = 0;
      let smallest = Infinity;
      for (const raw of a.seen) {
        const ra = inkBox(raw);
        for (const rawB of b.seen) {
          const rb = inkBox(rawB);
          const area = intersectArea(ra, rb);
          if (area <= worst) continue;
          worst = area;
          smallest = Math.min(ra.width * ra.height, rb.width * rb.height);
        }
      }
      if (!worst || worst < smallest * 0.22) continue;
      found.push('"' + shortText(a.text) + '" is printed on top of "' + shortText(b.text) + '"');
    }
  }
  return found;
}

// 2. Type nobody can see at all, because something opaque is drawn over it. elementsFromPoint
//    returns the whole stack, deepest first, so only what sits ABOVE the type can accuse it —
//    asking elementFromPoint for the single topmost element blamed the page wrapper for every
//    line in the HUD.
function buriedType(runs) {
  const found = [];
  for (const run of runs) {
    if (found.length >= AUDIT_CAP) break;
    if (run.offstage) continue;
    let samples = 0;
    let buried = 0;
    let culprit = null;
    const probe = run.rects.length > 2 ? [run.rects[0], run.rects[run.rects.length - 1]] : run.rects;
    for (const rect of probe) {
      for (const fx of [0.3, 0.7]) {
        const x = rect.left + rect.width * fx;
        const y = rect.top + rect.height * 0.5;
        if (x < 0 || y < 0 || x > window.innerWidth || y > window.innerHeight) continue;
        samples += 1;
        const stack = document.elementsFromPoint(x, y);
        const mine = stack.findIndex((el) => el === run.host || run.host.contains(el));
        if (mine < 0) continue;
        let cover = null;
        const frame = window.innerWidth * window.innerHeight;
        const opened = window.__BENCH_OVERLAY_EL;
        for (let k = 0; k < mine && !cover; k += 1) {
          const el = stack[k];
          if (el.contains(run.host)) continue;
          // A layer the size of the whole frame is atmosphere — a vignette, a scrim, a grade pass.
          // sf-gloc-vignette accused every line on the flight deck of being invisible.
          const box = el.getBoundingClientRect();
          if (box.width * box.height >= frame * 0.9) continue;
          // An overlay the bench opened on purpose is meant to sit over the deck while it is open.
          if (opened && (el === opened || opened.contains(el))) continue;
          const style = styleOf(el);
          if (style.backgroundImage !== "none" || alphaOf(style.backgroundColor) >= 0.85) cover = el;
        }
        if (!cover) continue;
        buried += 1;
        culprit = culprit || cover;
      }
    }
    if (samples < 2 || buried < samples * 0.8) continue;
    const name = labelOf(culprit) || nameOf(culprit);
    found.push(String.fromCharCode(34) + shortText(run.text) + String.fromCharCode(34) + " is buried under " + name);
  }
  return found;
}

// 3. Type running past the edge of the box that holds it, with no way to scroll to it. scrollHold
//    already separates a genuinely scrollable list from a panel that simply cuts its contents off;
//    a row below the fold of a scroller is reachable and is not a defect.
function severedType(runs) {
  const found = [];
  for (const run of runs) {
    if (found.length >= AUDIT_CAP) break;
    // Text truncated with an ellipsis is deliberately shortened and SAYS so; the reader can see
    // there is more. That is a content decision, not a panel eating its own copy.
    if (/ellipsis/.test(styleOf(run.host).textOverflow || '')) continue;
    // An animated continuous marquee ticker (e.g. .orr-mkt-tape) deliberately flows outside its bounds
    if (run.host.closest && run.host.closest('.orr-mkt-tape, [data-marquee], .marquee')) continue;
    const held = scrollHold(run.host);
    if (!held || held.kind !== "clipped") continue;
    found.push(String.fromCharCode(34) + shortText(run.text) + String.fromCharCode(34) + " is cut off by its own panel");
  }
  return found;
}

// 4. A painted box with nothing in it. The title screen's left rail, the flight deck's right bar
//    and the market's price chart were all holes of this shape — a plate that draws and says
//    nothing. Leaves only: a gauge track holds a fill, and that fill is content.
function deadBoxes() {
  const found = [];
  for (const root of benchRoots()) {
    for (const el of root.querySelectorAll('div, section, aside, figure, span, li')) {
      if (found.length >= AUDIT_CAP) break;
      if (el.closest('#bench-bar, #bench-broken, #bench-intent')) continue;
      const rect = shownRect(el);
      if (!rect || rect.width < 56 || rect.height < 28) continue;
      if (rect.width * rect.height < 5000) continue;
      if ((el.innerText || '').trim().length) continue;
      if (el.querySelector('img, svg, canvas, video, picture, input, button')) continue;
      if (el.childElementCount) continue;                  // a track with a fill is a drawn shape
      // A painted leaf beside drawn media in the same parent is that assembly's coat — the medal
      // face under a dial's svg — not a hole in the layout.
      const parent = el.parentElement;
      if (parent) {
        let siblingMedia = false;
        for (const sib of parent.children) {
          if (sib === el) continue;
          if ((sib.matches && sib.matches('img, svg, canvas, video, picture'))
            || (sib.querySelector && sib.querySelector('img, svg, canvas, video, picture'))) { siblingMedia = true; break; }
        }
        if (siblingMedia) continue;
      }
      const style = styleOf(el);
      if (style.backgroundImage !== 'none') continue;      // a plate with art on it is content
      const painted = alphaOf(style.backgroundColor) >= 0.2
        || (parseFloat(style.borderTopWidth) > 0 && alphaOf(style.borderTopColor) >= 0.2);
      if (!painted) continue;
      found.push(nameOf(el) + ' — a ' + Math.round(rect.width) + '×' + Math.round(rect.height)
        + 'px box at ' + Math.round(rect.left) + ',' + Math.round(rect.top) + ' is painted and empty');
    }
  }
  return found;
}

// Hit-testing has to follow paint order, and `#ui-root` is `pointer-events:none` by design
// (ARCHITECTURE §1.2), so without this shim every sample would fall straight through the
// interface to the canvas and every line of type would read as buried.
function pictureAudit() {
  styleCache = new WeakMap();
  const shim = document.createElement('style');
  shim.textContent = '#ui-root, #ui-root *, #screens, #screens *, #hud, #hud * { pointer-events: auto !important; }';
  document.head.appendChild(shim);
  try {
    const runs = textRuns();
    return {
      tangled: tangledType(runs),
      buried: buriedType(runs),
      severed: severedType(runs),
      dead: deadBoxes(),
    };
  } finally {
    shim.remove();
  }
}

// The shots that mount the always-on flight HUD. A flight picture without it is a bug in the
// fixture or the shell, never a pass: styles/ui.css hides #hud unless <body data-game-mode> is
// flight/paused, and before CX-138 Fault 0 the bench photographed that empty frame and said "ok".
const FLIGHT_SHOT_IDS = new Set(['flight', 'crucibleHud', 'mobileFlight']);

// The settled instrument boxes CX-138 counts as the HUD's footprint. Full-screen layers
// (`.sf-swhud`, `.sf-sj`) are skipped so the measure is the painted furniture, not the overlay.
const HUD_COVERAGE_BOXES = [
  '.orr-cluster', '.sf-rightdock',
  '.sf-swhud__lv', '.sf-swhud__picks', '.sf-swhud__centre', '.sf-swhud__purse',
  '.sf-sj__col',
  '#hud .sf-leftcontext > *', '#hud .sf-objectives', '#hud .sf-target',
  '#alerts .sf-alert', '#toasts .sf-toast',
];

function flightHudAudit() {
  const hidden = [];
  const findings = [];
  let coverage = null;
  if (!FLIGHT_SHOT_IDS.has(current)) return { hidden, findings, coverage };
  // A portrait touch session intentionally covers every flight control.
  // Check the orientation prompt itself, then inspect flight in landscape.
  const turn = document.querySelector('#sf-touch-overlay .mf-portrait');
  if (turn && shownRect(turn) && innerHeight > innerWidth) {
    const title = turn.querySelector('.mf-portrait-title');
    if (!title?.textContent?.trim() || !shownRect(title)) findings.push('portrait rotation prompt is missing');
    return { hidden, findings, coverage };
  }
  const hud = document.getElementById('hud');
  const hudStyle = hud ? styleOf(hud) : null;
  const painted = !!hud && hudStyle.display !== 'none' && hudStyle.visibility !== 'hidden';
  const opacityZero = !!hud && Number(hudStyle.opacity) === 0;
  // A confirm/dialog over the held frame deliberately dims the HUD (`body.ui-modal-open #hud`).
  // That is a picture of the dialog, not an empty frame; only an undimmed HUD is missing.
  const backdrop = document.getElementById('modal-backdrop');
  const dialogs = [...document.querySelectorAll('[role="dialog"]')];
  const modalUp = document.body.classList.contains('ui-modal-open')
    && (!!(backdrop && shownRect(backdrop)) || dialogs.some((el) => shownRect(el)));
  const yieldedToModal = painted && opacityZero && modalUp;
  if (!painted || (opacityZero && !yieldedToModal)) {
    hidden.push(`the flight HUD is not on screen (#hud ${hud
      ? `display:${hudStyle.display} visibility:${hudStyle.visibility} opacity:${hudStyle.opacity}`
      : 'is missing'})`);
    return { hidden, findings, coverage };
  }
  if (yieldedToModal) return { hidden, findings, coverage };
  // The contract inventory (CX-138): one owner per element the table admits, read from the same
  // DOM the player sees. Swarm adds its top-centre lane and purse; both modes keep the fight
  // cluster, its power row and the minimap dock.
  const swarm = current === 'crucibleHud';
  if (swarm && !hud.querySelector('.sf-swhud:not([hidden])')) findings.push('Swarm run plate is missing or hidden');
  const touch = document.documentElement.getAttribute('data-sf-mobile-flight') === '1';
  const required = [
    touch ? ['Rope', '.mf-tether', document] : ['line ratchet', '.orr-ratchet'],
    touch ? ['Boost', '.mf-boost', document] : ['power row', '.orr-cluster__keys'],
  ];
  // Opening Ship controls replaces the navigation instruments with a live panel.
  // Verify its controls instead, only while the panel is actually painted.
  const panel = touch && document.documentElement.dataset.sfMobileWheel === '1'
    && document.querySelector('#sf-touch-overlay .mf-wheel[data-pinned="1"]:not([hidden]) .mf-wheel-panel');
  const panelOpen = panel && shownRect(panel);
  if (panelOpen) {
    required.push(['ship controls close', '.mf-wheel-close', document], ['power choice', '.mf-node', document]);
  } else required.push(['minimap dock', '.sf-rightdock']);
  if (swarm) {
    required.push(
      ['LV chip', '.sf-swhud__lv'],
      ['round plate', '.sf-swhud__centre'],
      ['Scrap', '.sf-swhud__purse'],
    );
  } else if (!panelOpen) {
    required.push(['objective card', '.sf-mission-tracker']);
  }
  for (const [name, selector, scope = hud] of required) {
    const el = scope.querySelector(selector);
    if (!el || !shownRect(el)) {
      findings.push(`${name} (${selector}) is missing from the ${swarm ? 'Swarm' : 'Adventure'} HUD`);
    }
  }
  // The Swarm event plate seats below the top-centre lane, chain chip included (Fault 1). Any
  // visible child of the announcer column must clear the measured foot by the same 8 px.
  if (swarm) {
    const centreEl = hud.querySelector('.sf-swhud__centre');
    const centre = centreEl ? shownRect(centreEl) : null;
    const col = hud.querySelector('.sf-sj__col');
    if (centre && col) {
      for (const plate of col.children) {
        const r = shownRect(plate);
        if (!r) continue;
        if (r.top < centre.bottom + 8 - 0.5) {
          findings.push(`"${(plate.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 42) || 'event plate'}" starts at ${Math.round(r.top)} inside the top-centre lane's foot ${Math.round(centre.bottom)} (needs +8)`);
        }
      }
    }
  }
  // Coverage: the settled instrument boxes the contract inventory names (the full-screen overlay
  // layers are not boxes, so each region is measured at its own chunk), clipped to the frame, as a
  // share of the picture. Recorded per shot so a later HUD element can be compared with today.
  let area = 0;
  for (const selector of HUD_COVERAGE_BOXES) {
    for (const el of document.querySelectorAll(selector)) {
      const r = shownRect(el);
      if (!r) continue;
      const w = Math.max(0, Math.min(r.right, window.innerWidth) - Math.max(r.left, 0));
      const h = Math.max(0, Math.min(r.bottom, window.innerHeight) - Math.max(r.top, 0));
      area += w * h;
    }
  }
  coverage = Math.round((area / (window.innerWidth * window.innerHeight)) * 1000) / 10;
  return { hidden, findings, coverage };
}

function layoutAudit() {
  const controls = [];
  for (const el of visibleControls()) {
    controls.push({ el, rect: el.getBoundingClientRect(), label: labelOf(el) || el.tagName });
  }
  const overlaps = [];
  for (let i = 0; i < controls.length && overlaps.length < 6; i += 1) {
    for (let j = i + 1; j < controls.length && overlaps.length < 6; j += 1) {
      const a = controls[i];
      const b = controls[j];
      if (a.el.contains(b.el) || b.el.contains(a.el)) continue;
      // A control scrolled out of its own scroll column is not buried under whatever sits past
      // that column's edge; the column clips it, and a scroll brings it back.
      if (scrollHold(a.el)?.kind === 'scrolled' || scrollHold(b.el)?.kind === 'scrolled') continue;
      const menuA = a.el.closest('[role="menu"], #sf-commsfan, #sf-wingman-radial');
      if (menuA && menuA.contains(b.el)) continue;
      const width = Math.min(a.rect.right, b.rect.right) - Math.max(a.rect.left, b.rect.left);
      const height = Math.min(a.rect.bottom, b.rect.bottom) - Math.max(a.rect.top, b.rect.top);
      if (width <= 8 || height <= 8) continue;
      const smaller = (a.rect.width * a.rect.height) <= (b.rect.width * b.rect.height) ? a : b;
      const larger = smaller === a ? b : a;
      const cx = smaller.rect.left + smaller.rect.width / 2;
      const cy = smaller.rect.top + smaller.rect.height / 2;
      const centerInside = cx >= larger.rect.left && cx <= larger.rect.right && cy >= larger.rect.top && cy <= larger.rect.bottom;
      if (!centerInside) continue;
      if (width * height < smaller.rect.width * smaller.rect.height * 0.5) continue;
      const top = document.elementFromPoint(cx, cy);
      const topIsSmaller = top && (smaller.el === top || smaller.el.contains(top));
      if (topIsSmaller) continue;
      const topIsLarger = top && (larger.el === top || larger.el.contains(top));
      if (!topIsLarger) continue;
      overlaps.push(`"${a.label}" overlaps "${b.label}" (${Math.round(width)}×${Math.round(height)}px)`);
    }
  }
  const clipped = [];
  for (const root of benchRoots()) {
    for (const el of root.querySelectorAll('button, a, h1, h2, h3, label')) {
      if (clipped.length >= 6 || el.closest('#bench-bar, #bench-broken')) continue;
      const text = (el.innerText || '').trim().replace(/\s+/g, ' ');
      if (text.length < 2) continue;
      const style = styleOf(el);
      if (style.display === 'none' || style.visibility === 'hidden') continue;
      // a label kept for a screen reader and drawn for nobody is clipped on purpose
      if (screenReaderOnly(style)) continue;
      if (!/hidden|clip/.test(`${style.overflow} ${style.overflowX} ${style.overflowY}`)) continue;
      if (el.scrollWidth > el.clientWidth + 16 || el.scrollHeight > el.clientHeight + 16) clipped.push(`"${text.slice(0, 42)}" is cut off`);
    }
  }
  const offscreen = [];
  const scrolledGroups = new Map();
  for (const row of controls) {
    const held = scrollHold(row.el);
    const rect = row.rect;
    const outside = rect.top > window.innerHeight - 4 || rect.bottom < 4
      || rect.left > window.innerWidth - 4 || rect.right < 4;
    if (!outside && !(held && held.kind === 'clipped')) continue;
    if (held && held.kind === 'scrolled') {
      const bucket = scrolledGroups.get(held.host) || [];
      bucket.push(row.label);
      scrolledGroups.set(held.host, bucket);
      continue;
    }
    if (offscreen.length < 6) offscreen.push(`"${row.label}" is outside the frame`);
  }
  // A control below the fold of a list that genuinely scrolls is reachable, so it is not offscreen.
  // This used to report any scrolled group of four or fewer, which accused the factions dossier's
  // relations rail of losing its rows when they were one flick away. Text that is clipped with no
  // way to reach it is a different finding, and severedType makes it.
  scrolledGroups.clear();
  const flightHud = flightHudAudit();
  return {
    overlaps, clipped, offscreen,
    controlReachability: measureControlReachability(document, current),
    hudHidden: flightHud.hidden, hudInventory: flightHud.findings,
    hudCoverage: flightHud.coverage,
    ...pictureAudit(),
  };
}

function controlAction(reference, kind) {
  const row = resolveBenchControl(visibleControls(), reference);
  if (!row) return { found: false, identity: reference, label: '' };
  const el = row.element;
  window.__BENCH_LAST_DISABLED = !!(el.disabled || el.getAttribute('aria-disabled') === 'true');
  if (window.__BENCH_LAST_DISABLED) return { found: true, identity: row.identity, label: labelOf(el) };
  if (kind === 'hover') {
    // Seat the synthetic pointer at the control's centre: hover reveals position themselves at the
    // pointer (whyReveal.js), and a bare 0,0 event made every tip screenshot land in the corner.
    const r = el.getBoundingClientRect();
    const at = { bubbles: true, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 };
    el.dispatchEvent(new PointerEvent('pointerover', at));
    el.dispatchEvent(new MouseEvent('mouseover', at));
    el.dispatchEvent(new MouseEvent('mouseenter', at));
  } else {
    el.focus();
    el.click();
  }
  return { found: true, identity: row.identity, label: labelOf(el) };
}

// Probes and `scripts/ui-bench.mjs` read this. `report` is the layout pass; `controls` is the walk.
window.BENCH = {
  goto,
  state,
  get bus() { return bus; },
  get registry() { return registry; },
  get log() { return log.slice(); },
  get screen() { return current; },
  screens: Object.keys(SCREENS),
  controls() {
    return snapshotBenchControls(visibleControls()).map(({ index, label, identity }) => ({ index, label, identity }));
  },
  hover(reference) { return controlAction(reference, 'hover'); },
  click(reference) { return controlAction(reference, 'click'); },
  signature() {
    // The shared tier-2 tip (#sf-why-tip) is mounted on document.body, outside both roots — fold
    // its visible words into the signature or a hover reveal reads as "no visible change" and the
    // walk refuses to write the PNG that proves it.
    const tip = document.getElementById('sf-why-tip');
    const tipText = tip && tip.style.display !== 'none' ? `TIP:${tip.textContent}` : '';
    // The flight prompt deck mounts under #ui-root, outside #screens/#hud: fold its drawn rows
    // into the signature so a paged decision (MORE) reads as a changed picture in --walk.
    const deck = document.getElementById('sf-prompt-deck');
    const deckText = deck && !deck.hidden ? `DECK:${deck.innerText || ''}` : '';
    const text = `${screensEl.innerText || ''}\n${hudEl.innerText || ''}\n${tipText}\n${deckText}`.replace(/\s+/g, ' ').slice(0, 5000);
    return {
      screen: current,
      text,
      popup: popupCount(),
      log: log.slice(-4).join(' | '),
      disabled: window.__BENCH_LAST_DISABLED === true,
    };
  },
  reachability() { return measureControlReachability(document, current); },
  report() {
    const broken = document.getElementById('bench-broken');
    return {
      broken: broken ? broken.innerText.replace(/\s+/g, ' ').trim().slice(0, 240) : '',
      overlay: window.__BENCH_OVERLAY || '',
      // Present only when this screen loaded the visual factory: every build() throw that sank
      // to the generic fallback is counted here so a broken builder cannot hide as a quiet scene.
      visualFactoryFallbacks: globalThis.__SF_VISUAL_FALLBACK_COUNT__?.count ?? null,
      ...layoutAudit(),
    };
  },
};
