import { getBootVisualizer } from './bootVisualizer.js';
import { matchesLaunchGeneration } from '../core/gameStartRecovery.js';
import { runtimeAssetUrl } from '../core/runtimeAssetUrl.js';
import { cancelUiFrame, requestUiFrame, supportsUiFrames } from './uiFrameClock.js';
import { getSharedLoadingDriver } from './loadingProgressDriver.js';
import { observeBootWork, createBootWorkAccumulator } from '../core/bootWork.js';
import { dataState } from './uiPrimitives.js';
import { NEW_GAME } from '../data/newGameDefaults.js';
import { SWARM_RULESET } from '../data/swarmRuleset.js';
import { COMBAT_LAB_ARENAS } from '../data/combatLabSetups.js';
import { createVeilPreroll } from './veilPreroll.js';
import { playLaunchWave } from './launchWave.js';
import { bootLedger, getLoadSession, noteLoadTimerExpired, watchOpeningHandles } from '../core/loadSession.js';
import {
  FLIGHT_CARD_FOOTER,
  FLIGHT_CARD_TITLE,
  FLIGHT_CARD_TOUCH_FOOTER,
  FLIGHT_CARD_TOUCH_TITLE,
  flightCardRows,
  flightCardRowText,
  flightCardTouchRows,
  releaseDocket,
} from './loadingFlightCard.js';

const RELEASE_ART = runtimeAssetUrl('assets/ui/generated/codex/entries/47a-release-x3.webp', import.meta.url);

// The words follow the load reason (launchStage below): only Continue reads the restore line; a Swarm
// run enters the Foundry; every other load, and a load with no reason at all, reads the plain launch line.
const RESTORE_STAGE = Object.freeze({ id: 'restoring-save', progress: .05,
  label: 'Opening your save', detail: 'Putting you back where you left off' });
const FOUNDRY_STAGE = Object.freeze({ id: 'entering-foundry', progress: .05, label: 'Entering the Foundry' });
const LAUNCH_STAGE = Object.freeze({ id: 'launching', progress: .05, label: 'Launching' });
// HITCH-HUNT-3: the first frame of a launch. The door has been pressed and the sim has not answered
// yet, so the shell says what it already knows (the destination slate latched from the same event)
// and covers the press. Everything the launch does next — the reply's run-start event replay, the
// ship rebuild, the first loading frame — lands behind the picture instead of freezing the door.
const NO_ART = { updateProgress() {}, start() {}, stop() {}, destroy() {} };
// The opening armory that has not shown is skipped for the player, never failed: the run starts on
// the current loadout. Time with no presented frame means the machine is busy and is not counted;
// time with frames advancing and no dialog means the dialog should have appeared, and counts, but only after 10 s: a normal slow mount on a weak laptop with frames still
// flowing takes 4-6 s, and a false skip costs the armory on every launch. An
// absolute ceiling bounds the whole wait whatever the renderer does.
const OPENING_ARMORY_LIVE_LIMIT_MS = 10000;
const OPENING_ARMORY_CEILING_MS = 30000;
export const AGAIN_PREROLL = Object.freeze({ frames: 2, capMs: 300 });
const NOOP = { show() {}, hide() {}, setWorkerWait() {}, reviewOpeningArmory: () => Promise.resolve(false), destroy() {} };
// Row 473 — the loading shell names where the player is going. Boot stages are not a destination:
// the cold boot is headed for the title, which the wordmark already names, so it prints nothing
// ("Command deck" sat jammed under the wordmark on the desktop build and meant nothing to a stranger).
const BOOT_DESTINATION = '';
// A sector we cannot name still gets friendly words rather than a raw id.
const UNKNOWN_DESTINATION = 'Uncharted destination';
// The ordinary Adventure route before its sector is named: the route is known, the place is not yet.
const ADVENTURE_DESTINATION = 'Adventure';
// A Continue before its save names the sector: the verb the player pressed, never 'Restoring destination'.
const RESTORE_DESTINATION = 'Continue';
// An Adventure embark carries the pilot's picks (name / hull / starter / difficulty). A bare
// payload is a toy or sandbox launch with no named route, so it gets the generic slate instead of
// borrowing the Adventure opening's sector name.
const ADVENTURE_EMBARKS = ['name', 'shipId', 'starter', 'difficulty'];
// Launch marks that are NOT the Adventure world. `crucibleLaunch` is the one
// `gameNewOptionsForSandboxConfig` writes for a survival/sparring launch (the setup nests at
// `crucibleSetup.survivalSetup`); racing and physics ride top-level booleans of their own.
const SPECIALIZED_ROUTES = Object.freeze({
  crucibleLaunch: 'Crucible',
  racingSession: 'Circuits',
  physicsVenueSession: 'Physics challenges',
});
// Route keys stay internal; the player reads the mode's own name (design/overhaul/08_INTERFACE.md §5:
// "Crucible" never reaches a player-facing string — the mode is "Swarm" everywhere the player sees it).
const ROUTE_DISPLAY_NAMES = Object.freeze({ Crucible: 'Swarm' });
// The Crucible route itself splits by selected ruleset: the swarm floor and the scored gauntlet are
// two different runs, so the slate names the one launching. 'scored' is the Gauntlet's internal id
// and stays internal exactly the way "Crucible" does.
const CRUCIBLE_RULESET_DISPLAY_NAMES = Object.freeze({ [SWARM_RULESET]: 'Swarm', scored: 'Gauntlet' });
// LOADING-02 (design/overhaul/08_INTERFACE.md §3, ledger A6): a launch shows a progress line and one
// controls card, never the boot film's wireframe sweep on top of nothing. The film itself is the
// screen: the owner's boot movie plays full-screen behind the card from the moment the veil rises
// (owner, 2026-12-14: the video belongs on every loading screen, not only the cold boot).
export const LOADING_SCENE_LINE = Object.freeze({
  // The launch's own words (setScene) win over these kind defaults; the swarm entry is the
  // fallback for a launch that names no room (the caption falls back to the Foundry with it).
  swarm: 'Round 1 · Madame Kiln’s Foundry',
  adventure: 'The Helios harbor',
  restore: 'Back where you left off',
  space: '',
});
/** The caption follows the launch, the way the picture already does: a Swarm run names the room it
 *  is entering, and a Gauntlet names itself — never a Foundry round. The default room keeps its
 *  authored fiction name (the title's Swarm door already says it); every other room says the arena
 *  row's own display name. An unknown room falls back to the Foundry pair. */
const SWARM_ARENA_LINE_NAMES = Object.freeze({ helios_core: 'Madame Kiln’s Foundry' });
/** `startWave` is the setup's entry round: a resumed or checkpoint run names its own round, not Round 1. */
export function swarmSceneLine(ruleset, arenaId, startWave = 1) {
  if (ruleset === 'scored') return CRUCIBLE_RULESET_DISPLAY_NAMES.scored;
  const named = SWARM_ARENA_LINE_NAMES[arenaId] || (COMBAT_LAB_ARENAS.find((entry) => entry.id === arenaId) || {}).label;
  const round = Number.isInteger(startWave) && startWave > 1 ? startWave : 1;
  return `Round ${round} · ${named || SWARM_ARENA_LINE_NAMES.helios_core}`;
}
/** The one controls card the loading screen teaches with. Its words live in
 *  `loadingFlightCard.js`; the presenter paints the rows from the live binding map. */
export {
  FLIGHT_CARD_FOOTER,
  FLIGHT_CARD_TITLE,
  flightCardRows,
  flightCardRowText,
} from './loadingFlightCard.js';
export const FIRST_DRAW_STAGE_LABEL_MS = 3000;
// UI-VEIL-1: how long one printed percent may stand before the row trades it for a moving light.
export const PCT_STALL_MS = 1500;
export const ADMISSION_QUIET_MS = 400;
export const ADMISSION_DRAIN_CAP_MS = 3000;
export const SWARM_ADMISSION_DRAIN_CAP_MS = 500;
// Needle settle before the shell starts its fade.
export const REVEAL_FINISH_MS = 200;

// LAUNCH-4: a resident lift. A later Again often presents a picture that compiled no shader
// program and admitted nothing: the finished picture then sat under the veil 0.6-0.7 s on fixed
// timers (the 1200 ms settle floor, the 400 ms quiet window or the Swarm 500 ms drain, the 200 ms
// needle). The census is renderer.info.programs (three.js's live program list; ids only grow), taken
// when the launch's veil rises. Same census and no pending admissions at first draw = resident: the
// veil lifts once the settle's idle periods have run (garbage still collects behind it) and the
// pre-roll's smooth frames are in. Any program created, or any admission pending, on any poll
// before the lift latches back to today's timing; first launches always create programs.
export function programCensus(renderer) {
  const programs = renderer && renderer.info && renderer.info.programs;
  if (!Array.isArray(programs)) return null;
  let maxId = -1;
  for (const program of programs) {
    const id = program && Number(program.id);
    if (Number.isFinite(id) && id > maxId) maxId = id;
  }
  return { count: programs.length, maxId };
}

export function sameProgramCensus(before, after) {
  return !!before && !!after && before.count === after.count && before.maxId === after.maxId;
}

/** The admission gauge with its drain cap and quiet window. The presenter does NOT reveal on it: the
 *  active LoadSession's first-picture requirement is the only "work is done" answer (LOAD-16), and no
 *  clock promotes pending work to ready. Kept as a pure helper for the gate tests.
 *  Off the resident path it is: drain cap since the first poll, then pending
 *  admissions quiet for ADMISSION_QUIET_MS. `readPending` returns pendingPipelineAdmissions() (or
 *  null when there is no gauge); `settleTerm` the veil-readiness share of it. */
export function createRevealAdmission({
  drainCapMs = ADMISSION_DRAIN_CAP_MS,
  now = () => Date.now(),
  baseline = null,
  census = () => null,
  readPending = () => null,
  // Named hard gates (the Foundry hall's flight-rig compile, the title dwell's hand-over): while any
  // is open the drain cap does not apply and the reveal waits with no clock: it opens when the gate's
  // work finishes, and a gate that fails ends the launch (GATE_FAILED), never the veil.
  readHardPending = () => 0,
  settleTerm = () => null,
  onResident = () => {},
} = {}) {
  let firstSeenAt = null;
  let quietSince = null;
  let drainReported = false;
  let residency = baseline ? 'unknown' : 'no';
  const evaluate = (total) => {
    if (residency === 'no') return;
    const term = Number(settleTerm());
    const admissions = Number.isFinite(term) ? total - term : NaN;
    let sameCensus = false;
    try { sameCensus = sameProgramCensus(baseline, census()); } catch (_) { sameCensus = false; }
    const next = admissions === 0 && sameCensus ? 'resident' : 'no';
    if (next === residency) return;
    residency = next;
    onResident(next === 'resident');
  };
  return {
    settled() {
      const t = now();
      // The drain has its own short cap past the first draw: smooth-from-the-first-second must
      // not cost a long load. Whatever is still pending then links after the lift.
      if (firstSeenAt === null) firstSeenAt = t;
      let hard = 0;
      try { hard = Number(readHardPending()) || 0; } catch (_) { hard = 0; }
      if (hard > 0) { quietSince = null; return false; }
      let pending = null;
      try { pending = readPending(); } catch (_) { pending = null; }
      // The drain cap opens the veil with admissions still running (the Swarm 500 ms cap and the
      // 3 s cap are one stage): report the units it gave up waiting for once per admission, and
      // only when work is still pending, then lift as today.
      if (t - firstSeenAt >= drainCapMs) {
        // The optional idle allowance can outlast the short Swarm drain.
        // Only outstanding GPU work is a failed admission at the deadline.
        const unfinished = pending - (settleTerm() === 1 ? 1 : 0);
        if (!drainReported && unfinished > 0) {
          drainReported = true;
          noteLoadTimerExpired('reveal-drain', unfinished, drainCapMs);
        }
        return true;
      }
      const total = pending;
      if (total === null) return true;
      evaluate(total);
      if (total > 0) { quietSince = null; return false; }
      if (residency === 'resident') return true;
      if (quietSince === null) quietSince = t;
      return t - quietSince >= ADMISSION_QUIET_MS;
    },
    resident: () => residency === 'resident',
    /** The needle's finish before the shell fades; a resident lift has nothing left to finish. */
    finishMs: () => (residency === 'resident' ? 0 : REVEAL_FINISH_MS),
  };
}

/** One presenter for browser/Electron, boot/New Game/Continue; rendering never authorizes flight. */
// Sets the flight-veil sim hold and tells the presentation runner at once, so a worker-owned sim
// clock stops when the veil arms instead of at the next (possibly seconds-late) rAF.
function setFlightVeilHold(render, held) {
  if (!render) return;
  const veil = getLoadSession(render).veil;
  if (veil.holdsSim === held) return;
  veil.holdsSim = held;
  try { render.onFlightVeilHoldChanged?.(held); } catch (_) { /* the frame loop re-syncs */ }
}

// design/game/20_THE_FIRST_HOUR.md, Loading: no tech words on the screen. The stage ids keep their detailed
// labels for tools and the journal; the player reads one short plain phrase per phase.
const PLAIN_STAGE_LABELS = Object.freeze({
  'entering-foundry': 'Entering the Foundry',
  launching: 'Launching',
  'restoring-save': 'Opening your save',
  'preparing-run': 'Getting the ship ready',
  'authored-library': 'Getting the ship ready',
  'authored-visuals': 'Setting the stage',
  'render-pipelines': 'Warming the lights',
  'gpu-resources': 'Almost there',
  'physics-authority': 'Almost there',
  'entering-flight': 'Taking the controls',
  'rendering-sector': 'Rendering the sector',
});
export function plainStageLabel(stage) {
  const id = String((stage && stage.id) || '');
  if (id === 'opening-screen' && typeof stage?.label === 'string' && stage.label.trim()) return stage.label.trim();
  if (PLAIN_STAGE_LABELS[id]) return PLAIN_STAGE_LABELS[id];
  return id.startsWith('boot-') ? 'Getting ready' : 'Getting the ship ready';
}

/** Boot systems count. A finished count is a verdict, not "11 of 11" beside a 90 % bar: the bar
 *  is still easing into its stage band, and the count must not claim a completion the bar denies. */
export function systemsOnlineDetail(completed, total) {
  const done = Math.max(0, Math.floor(Number(completed) || 0));
  const all = Math.max(0, Math.floor(Number(total) || 0));
  if (all > 0 && done >= all) return 'All systems online';
  if (all > 0) return `${done} of ${all} online`;
  return 'Starting flight systems';
}
// Counted sub-work in player words: the detail line names the pass running and how much of it is
// done, so a long gate reads as progress rather than a hang (packet DEMO-LOAD-1). cook-step
// receipts carry no total — they arrive as warm-up milestones instead.
const WORK_KIND_WORDS = Object.freeze({
  geometry: 'Pieces placed',
  textures: 'Hanging the floodlights',
  programs: 'Lights warmed',
  'first-draws': 'Lining up the first view',
  meshes: 'Raising the arena',
  actors: 'Preparing ships',
});
// POLISH-2: a finished pass is a verdict, never "11 of 11" under a bar still short of 100%. The
// bar fills this stage's share and then waits for the next stage, so a completed fraction beside
// it read as "done but not done" on every load (FRAME-QA-2 row 3). Same rule as the boot systems
// count above: when the last unit lands, the line says so.
const WORK_KIND_DONE_WORDS = Object.freeze({
  geometry: 'Every piece is placed',
  textures: 'The floodlights are hung',
  programs: 'The lights are warm',
  'first-draws': 'The first view is lined up',
  meshes: 'The arena is up',
  actors: 'Ships ready',
});
/** FIRST-PICTURE-1: warm-up milestones in player words. The cook ledger
 *  names its steps after the work it just finished (mesh staging, the
 *  sector cook, the pipeline drain, GPU residency) — the player reads
 *  what is happening in league of "Preparing ships" / "Lighting the
 *  arena", never a step count. */
export const COOK_STEP_WORDS = Object.freeze([
  ['mesh', 'Preparing ships'],
  ['library', 'Preparing ships'],
  ['pipeline', 'Lights nearly warm'],
  ['drain', 'Lights nearly warm'],
  ['residency', 'Hanging the floodlights'],
  ['gpu', 'Hanging the floodlights'],
  ['sector', 'Placing the last pieces'],
  ['seal', 'Preparing the first look'],
  ['capture', 'Preparing the first look'],
  ['submission', 'Preparing the first look'],
  ['composition', 'Preparing the first look'],
  ['first-picture', 'Preparing the first look'],
]);
export function plainCookWords(step) {
  const name = String(step || '').toLowerCase();
  for (const [needle, words] of COOK_STEP_WORDS) {
    if (name.includes(needle)) return words;
  }
  // No second stage label. An unknown cook step used to print "Preparing the scene" under a
  // stage that already said "Warming the lights"; two vague sentences read as two stages.
  return '';
}
// One overall count that only rises. The per-pass "19 of 35" restarts when the next pass begins
// ("1 of 2"), which read as the load going backwards. The count is the sum over every pass seen so
// far; `floor` (one object per launch) remembers the highest figure shown, and a figure below it
// is left off, so the words stay and the numbers never fall.
function countedWords(words, completed, total, floor) {
  const done = Math.floor(Number(completed));
  const all = Math.floor(Number(total));
  if (!(all > 0) || !(done >= 0)) return words;
  if (floor) {
    if (done < floor.max) return words;
    floor.max = done;
  }
  return `${words} — ${done} of ${all}`;
}
export function plainWorkDetail(receipt, work, floor = null) {
  if (!receipt) return '';
  if (receipt.kind === 'cook-step') {
    return plainCookWords(receipt.step);
  }
  // The pass still being worked is the line. Two counted passes can share one stage band, and a
  // verdict on the pass that just finished must not take the line from the one still landing —
  // the flip between two finished verdicts read as a stuck load (FRAME-QA-4 row 12).
  const pending = work && work.pending;
  if (pending && Number.isFinite(pending.total) && pending.total > 0) {
    const words = WORK_KIND_WORDS[pending.kind] || 'Preparing';
    const overall = work && Number.isFinite(work.completed) && Number.isFinite(work.total) && work.total > 0;
    return overall
      ? countedWords(words, work.completed, work.total, floor)
      : countedWords(words, pending.completed, pending.total, floor);
  }
  // Every counted pass is in: one verdict holds, named by the pass that finished last, so a
  // repeating completion report cannot alternate the words.
  const kind = (work && work.lastCompletedKind) || receipt.kind;
  const words = WORK_KIND_WORDS[kind] || 'Preparing';
  const done = Number(receipt.completed);
  const total = Number(receipt.total);
  if (Number.isFinite(done) && Number.isFinite(total) && total > 0) {
    if (done >= total) return WORK_KIND_DONE_WORDS[kind] || 'Preparing the scene';
    return countedWords(words, done, total, floor);
  }
  return words;
}

// The render graph's readiness module, handed over by the game runtime once it is loaded (the title
// chunk imports no render code, so the presenter cannot import it statically). Presenters read it lazily.
let installedReadiness = null;
const readinessWaiters = new Set();
export function installLoadingReadiness(mod) {
  installedReadiness = mod || null;
  for (const wake of Array.from(readinessWaiters)) { try { wake(); } catch (_) { /* a presenter's own problem */ } }
}

export function createLoadingPresenter({ document, bus, state, stall = {} } = {}) {
  if (!document || !bus || typeof bus.on !== 'function') return NOOP;
  const overlay = document.getElementById?.('boot-overlay');
  if (!overlay) return NOOP;
  const label = document.querySelector?.('[data-loading-label]');
  const detail = document.querySelector?.('[data-loading-detail]');
  const progress = document.querySelector?.('[data-loading-progress]');
  const pctEl = document.querySelector?.('[data-loading-pct]');
  const progressRow = pctEl?.closest?.('.boot-progress-row') || pctEl?.parentNode || null;
  const host = document.defaultView || globalThis;
  const animated = supportsUiFrames(host);
  const now = () => host.performance?.now?.() ?? Date.now();
  // FIRST-PICTURE-1: one linear progress track everywhere — the ring
  // instrument is gone (the owner bans rings), so the boot, the title
  // handoff and every launch paint the same bar. Shared per document so
  // the entry shell's boot progress carries into this presenter.
  const ring = getSharedLoadingDriver(document, host);
  // Only phase sentences are live. Numeric progress is a queryable progressbar, not 10 spoken
  // announcements per second; the existing hidden span hooks remain available to tools.
  overlay.setAttribute('aria-live', 'off');
  label?.setAttribute?.('role', 'status'); label?.setAttribute?.('aria-live', 'polite');
  let terminalArt = null, retainWorkerArt = false, retainedCanvas = null;
  let retainedPointerMove = null, needsPointerBridge = false;
  let activeStage = null, revealRaf = null, revealPollTimer = null, revealStageTimer = null;
  let workTimer = null, pendingWork = null, pendingWorkReceipt = null, accumulator = null, disposed = false;
  let startupFailure = null, failurePane = null;
  let newGamePending = false;
  let openingArmoryReview = null;
  // Run Over's Again is the same room with the same fit, already resident: its veil keeps the
  // smooth-frame check but with a shorter run and cap. A run that ended and was not left (no
  // exit to the menu) makes the next Crucible launch an Again.
  let endedRunWaiting = false, againLaunch = false;
  // Mode edges arrive in command order. A launch pressed from inside a live world (Run over's Again)
  // can have that world's flight edge queued ahead of its own loading edge (the plate resumes the
  // finished arena as it closes): that edge must not lift the launch veil onto the finished arena.
  let launchLoadingEdge = true;
  // LAUNCH-4: renderer program census when this launch's veil rose (see programCensus).
  let veilProgramBaseline = null;
  const clearResidentLift = (render) => {
    if (render && typeof render === 'object' && getLoadSession(render).veil.residentLift === true) getLoadSession(render).veil.residentLift = false;
  };
  const lockup = overlay.querySelector?.('.boot-lockup') || null;
  const priorLockupDisplay = lockup?.style?.display || '';
  let session = 0;
  // --- destination slate (row 473) -----------------------------------------------------------------
  // A separate, transient value: stage label/detail are rewritten by every progress receipt, the
  // destination is not. `destinationRoute` latches WHAT this launch is (null = the ordinary
  // Adventure world); once latched, sector/scene refreshes cannot rename it.
  let destinationText = '';
  let destinationRoute = null;
  let ordinaryAdventureLaunch = false;
  let destinationEl = null;
  let ordinarySectorName = '';
  let ordinarySectorUnnamed = false;
  let loadPending = false;
  let restoredNamed = false;
  let loadingSlot = null;
  // LOADING-02: the route this launch is going ('swarm' | 'adventure' | 'restore' | 'space') and its
  // own caption. The backdrop is the owner's boot film under every loading screen; null = the cold
  // boot (same film, no launch slate).
  let scene = null;
  let stopLaunchWave;
  function clearLaunchWave() {
    stopLaunchWave?.();
    stopLaunchWave = null;
  }
  let sceneLine = '';
  let sceneNodes = null;
  const visible = () => overlay.style.display !== 'none' && !overlay.classList.contains('hidden');
  // BOOT-STAGE-LEDGER: while a stage is still running, the card names the wait itself rather than
  // the last coarse phase; when it ends the card falls back to the phase word it already shows.
  // The label is a polite live region: rewriting it with the words it already shows makes some
  // screen readers announce it again, so every repeat report only writes text that changed.
  const setText = (node, text) => { if (node && node.textContent !== text) node.textContent = text; };
  const offLedger = bootLedger.onChange(() => {
    if (visible() && !startupFailure && !requirementWatch) setText(label, bootLedger.label() || plainStageLabel(activeStage));
  });
  // HITCH-HUNT-3: the moment the shell lifts is a player-visible frame. Work the shell still does
  // after it lifted is a frame the player feels, so the true lift instant, the click-to-veil
  // delay and the lift's own phases are recorded on state.render (where veilPreroll already lives)
  // for a soak to read instead of guessing from a stack. Timings are passive: two clock reads.
  const renderOwner = () => (state && state.render && typeof state.render === 'object' ? state.render : null);
  function coverWorld(opaque) {
    const render = renderOwner();
    if (!render) return;
    const veil = getLoadSession(render).veil;
    veil.opaque = opaque;
    veil.openingSubmitted = false;
    veil.reveal = null;
  }
  const ms = (value) => Math.round(value * 10) / 10;
  /** Record where this veil came from and when it reached the screen. */
  function stampVeilShown(source) {
    const render = renderOwner();
    if (!render) return;
    const at = Math.round(now());
    const veil = getLoadSession(render).veil;
    veil.shownAt = at;
    veil.shownSource = source;
    // A launch can raise the shell more than once (the press, then the re-cover after the opening
    // armory). The last few are kept so a soak can time the press from its own click.
    const shows = Array.isArray(veil.shows) ? veil.shows : (veil.shows = []);
    shows.push({ at, source });
    if (shows.length > 4) shows.splice(0, shows.length - 4);
    veil.liftAt = null;
    veil.liftReason = null;
    veil.stage = null;
    veil.liftCost = null;
    veil.hideCost = null;
    veil.pollCost = null;
  }

  /** The launch's own caption, in the lockup under the destination title. The place picture that
   *  used to sit behind it is gone: the boot film is the launch backdrop now (owner, 2026-12-14). */
  function ensureSceneNodes() {
    if (sceneNodes) return sceneNodes;
    if (!document || typeof document.createElement !== 'function') return null;
    // Decoration: a shim document without full DOM methods simply gets no caption.
    try {
      const line = make('span', 'boot-dest__line');
      line.setAttribute('data-loading-scene-line', '');
      const host = lockup || overlay;
      const dest = destinationNode();
      if (dest && dest.parentNode === host && typeof host.insertBefore === 'function') host.insertBefore(line, dest.nextSibling);
      else host?.appendChild?.(line);
      sceneNodes = { line };
      return sceneNodes;
    } catch (_) { return null; }
  }
  const make = (tag, cls, text) => {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text != null) node.textContent = text;
    return node;
  };
  const add = (parent, ...kids) => { for (const kid of kids) parent.appendChild(kid); return parent; };
  // --- the one teaching card (WEB-FIRST-RUN-1) -------------------------------------------------
  // It belongs to every loading screen — the cold boot a stranger sees first and each launch
  // afterwards. The rows are resolved from the live binding map, so a rebind is taught honestly.
  let flightCard = null, flightCardList = null, flightCardPainted = null;
  function ensureFlightCard() {
    if (flightCard) return flightCard;
    if (!document || typeof document.createElement !== 'function') return null;
    try {
      // index.html ships the card from parse time; adopt its nodes and repaint the rows with the
      // live map. Only a shell without the markup creates its own.
      const shipped = overlay.querySelector?.('[data-boot-teach]');
      const shippedList = shipped && shipped.querySelector?.('.boot-flt__list');
      if (shipped && shippedList) {
        flightCard = shipped; flightCardList = shippedList; flightCardPainted = null;
        return shipped;
      }
      const card = make('aside', 'boot-flt');
      card.setAttribute('data-boot-teach', '');
      card.setAttribute('aria-label', FLIGHT_CARD_TITLE);
      const title = make('p', 'boot-flt__title', FLIGHT_CARD_TITLE);
      const list = make('ul', 'boot-flt__list');
      const foot = make('p', 'boot-flt__foot', FLIGHT_CARD_FOOTER);
      add(card, title, list, foot);
      overlay.appendChild(card);
      flightCard = card; flightCardList = list;
      return card;
    } catch (_) { return null; }
  }
  function paintFlightCard() {
    const card = ensureFlightCard();
    if (!card || !flightCardList) return;
    let rows;
    // A touch phone is taught with its thumbs: the same card space, touch words (data-sf-mobile="1").
    let touch = false;
    try { touch = document.documentElement.getAttribute('data-sf-mobile') === '1'; } catch (_) { touch = false; }
    if (touch) rows = flightCardTouchRows();
    else {
      try { rows = flightCardRows(state || { settings: {} }, { scene }); }
      catch (_) { rows = flightCardRows({ settings: {} }, { scene }); }
    }
    const painted = `${touch ? 'touch:' : ''}${rows.map(flightCardRowText).join('|')}`;
    if (flightCardPainted === painted) return;
    flightCardPainted = painted;
    try {
      const title = card.querySelector?.('.boot-flt__title'), foot = card.querySelector?.('.boot-flt__foot');
      if (title) title.textContent = touch ? FLIGHT_CARD_TOUCH_TITLE : FLIGHT_CARD_TITLE;
      if (foot) foot.textContent = touch ? FLIGHT_CARD_TOUCH_FOOTER : FLIGHT_CARD_FOOTER;
    } catch (_) { /* the rows still paint */ }
    while (flightCardList.firstChild) flightCardList.removeChild(flightCardList.firstChild);
    for (const row of rows) {
      if (row.lead) {
        // UI-VEIL-1: the Line leads the card as one sentence; the live key stays its own span.
        const lead = make('li', 'boot-flt__row boot-flt__row--lead');
        lead.appendChild(make('span', 'boot-flt__keys', row.keys));
        lead.appendChild(make('span', 'boot-flt__lead-words', `: ${row.note}`));
        flightCardList.appendChild(lead);
        continue;
      }
      const li = make('li', 'boot-flt__row');
      li.appendChild(make('span', 'boot-flt__verb', row.verb));
      li.appendChild(make('span', 'boot-flt__dash', '—'));
      li.appendChild(make('span', 'boot-flt__keys', row.note ? `${row.keys} · ${row.note}` : row.keys));
      flightCardList.appendChild(li);
    }
  }
  /** Latch where this launch is going; `line` is this launch's own caption and overrides the kind's
   *  default words. The backdrop itself is the owner's boot film (see show()). */
  function setScene(kind, line) {
    scene = kind || null;
    sceneLine = scene && typeof line === 'string' && line ? line : '';
    if (scene) paintScene();
  }
  function paintScene() {
    const nodes = ensureSceneNodes();
    if (!nodes) return;
    const words = sceneLine || LOADING_SCENE_LINE[scene] || '';
    if (nodes.caption !== words) {
      nodes.caption = words;
      nodes.line.textContent = '';
      if (scene === 'adventure' && sceneLine) {
        const release = make('img', 'boot-dest__release');
        release.alt = '';
        release.setAttribute('aria-hidden', 'true');
        release.decoding = 'async';
        release.src = RELEASE_ART;
        const fee = make('s', '', 'Impound fee');
        fee.setAttribute('aria-label', 'Impound fee waived');
        add(nodes.line, release, make('strong', '', words + ' · '), fee, make('br'),
          make('span', '', 'Smuggling. Time served. One ship issued. Try to bring this one back.'));
      } else nodes.line.textContent = words;
    }
    paintFlightCard();
  }
  /** Mark the overlay as a launch (the film is its backdrop) or give it back to the cold boot. */
  function applyScene(on) {
    if (on && scene) {
      paintScene();
      if (overlay.dataset.loadingScene !== scene) overlay.dataset.loadingScene = scene;
    } else if (overlay.dataset && overlay.dataset.loadingScene != null) {
      delete overlay.dataset.loadingScene;
    }
  }

  /** The one destination span, found in the authored lockup or created beside its label. Reuses the
   *  shell's own type (`.boot-detail`); no inline layout and no new stylesheet. */
  function destinationNode() {
    if (destinationEl) return destinationEl;
    if (!document || typeof document.createElement !== 'function') return null;
    const existing = lockup?.querySelector?.('[data-loading-destination]') || null;
    if (existing) { destinationEl = existing; return destinationEl; }
    const host = lockup || overlay;
    if (!host) return null;
    const node = document.createElement('span');
    node.className = 'boot-detail';
    node.setAttribute('data-loading-destination', '');
    const before = lockup?.querySelector?.('[data-loading-label]') || null;
    if (before && before.parentNode === host && typeof host.insertBefore === 'function') host.insertBefore(node, before);
    else host.appendChild(node);
    destinationEl = node;
    return destinationEl;
  }
  function paintDestination() {
    const node = destinationNode();
    if (!node) return;
    if (node.textContent !== destinationText) node.textContent = destinationText;
  }
  function setDestination(route, text) {
    destinationRoute = route;
    destinationText = typeof text === 'string' ? (ROUTE_DISPLAY_NAMES[text] || text) : '';
    paintDestination();
  }
  /** A sector's display name from the live world, tolerating a lane facade / headless state. */
  function sectorNameFromWorld(sectorId) {
    if (!sectorId) return '';
    let sector = null;
    try { sector = state && state.world && state.world.sectors ? state.world.sectors[sectorId] : null; }
    catch (_) { sector = null; }
    const name = sector && (sector.name || sector.label);
    return typeof name === 'string' && name.trim() ? name.trim() : '';
  }
  /** The envelope names its own sector — the slotCardFromEnvelopeData convention, which still reads
   *  ids the live catalogue no longer knows. Falls back to the current world catalogue. */
  function sectorNameFromEnvelope(payload) {
    const data = payload && (payload.data || (payload.envelope && payload.envelope.data));
    const world = data && data.world && typeof data.world === 'object' ? data.world : null;
    if (!world) return '';
    const sectorId = typeof world.currentSectorId === 'string' ? world.currentSectorId : '';
    if (!sectorId) return '';
    const sector = world.sectors && typeof world.sectors === 'object' ? world.sectors[sectorId] : null;
    const name = sector && (sector.name || sector.label);
    if (typeof name === 'string' && name.trim()) return name.trim();
    return sectorNameFromWorld(sectorId);
  }
  function ordinaryDestinationText() {
    if (ordinarySectorName) return `Adventure · ${ordinarySectorName}`;
    return ordinarySectorUnnamed ? UNKNOWN_DESTINATION : ADVENTURE_DESTINATION;
  }
  /** Only an ordinary (Adventure) destination is allowed to follow the world. */
  function refreshOrdinaryDestination(preferredSectorId) {
    if (destinationRoute !== null) return;
    const id = preferredSectorId || NEW_GAME.startingSectorId || NEW_GAME.startSectorId;
    const named = sectorNameFromWorld(id);
    if (named) { ordinarySectorName = named; ordinarySectorUnnamed = false; }
    setDestination(null, ordinaryDestinationText());
  }
  function resetDestination() {
    destinationRoute = null;
    destinationText = '';
    ordinarySectorName = '';
    ordinarySectorUnnamed = false;
    loadPending = false;
    restoredNamed = false;
    loadingSlot = null;
    paintDestination();
    scene = null; sceneLine = '';
    applyScene(false);
  }
  /** An Adventure embark names the pilot's picks; a bare payload is a toy/sandbox launch. */
  function looksLikeAdventureEmbark(opts) {
    if (!opts || typeof opts !== 'object') return false;
    return ADVENTURE_EMBARKS.some((key) => opts[key] != null);
  }
  function beginNewGame(opts = {}) {
    // A new launch clears the previous destination: the slate describes THIS run only.
    ordinarySectorName = '';
    ordinarySectorUnnamed = false;
    loadPending = false;
    restoredNamed = false;
    loadingSlot = null;
    destinationRoute = null;
    ordinaryAdventureLaunch = false;
    const launchRender = renderOwner();
    if (launchRender) launchRender.adventureOpeningControlWindow = false;
    const mark = Object.keys(SPECIALIZED_ROUTES).find((key) => opts[key] === true);
    if (mark) {
      // A Crucible launch names its ruleset, not just its route: both modes ride the same
      // internal `Crucible` route, and the slate must say which one is loading.
      const routeName = SPECIALIZED_ROUTES[mark];
      const setup = opts.crucibleSetup && typeof opts.crucibleSetup === 'object' ? opts.crucibleSetup : null;
      const rulesetName = mark === 'crucibleLaunch' && setup
        ? CRUCIBLE_RULESET_DISPLAY_NAMES[setup.survivalRuleset] || null : null;
      setDestination(routeName, rulesetName || routeName);
      if (mark === 'crucibleLaunch') {
        const arenaId = setup && setup.survivalSetup && setup.survivalSetup.arenaId;
        // The caption follows the launch: a Swarm run names the room it is entering, a
        // Gauntlet names itself — the slate must never promise a Foundry round to a run that
        // happens somewhere (or as something) else.
        setScene('swarm', swarmSceneLine(setup && setup.survivalRuleset, arenaId,
          setup && setup.survivalSetup && setup.survivalSetup.wave));
      } else setScene('space');
      return;
    }
    // A plain Sandbox/toy launch (pendingConfig without a route mark) rides game:new with no
    // embark picks: it is not the Adventure opening and not one of the named modes, so it reads
    // the friendly generic slate.
    if (!looksLikeAdventureEmbark(opts)) { setDestination(null, UNKNOWN_DESTINATION); setScene('space'); return; }
    ordinaryAdventureLaunch = true;
    if (launchRender) launchRender.adventureOpeningControlWindow = true;
    refreshOrdinaryDestination();
    setScene('adventure', releaseDocket(opts));
  }
  function beginRestore(payload = {}) {
    const restoreRender = renderOwner();
    if (restoreRender) restoreRender.adventureOpeningControlWindow = false;
    ordinarySectorName = '';
    ordinarySectorUnnamed = false;
    loadPending = true;
    loadingSlot = payload && payload.slot != null ? String(payload.slot) : null;
    setDestination('restore', RESTORE_DESTINATION);
    setScene('restore');
  }
  function nameRestore(payload = {}) {
    // Correlate to the most recent game:load: the receipt carries no generation, so the slot is the
    // only handle that can refuse an envelope prepared for some other restore.
    if (!loadPending) return;
    const slot = payload && payload.slot != null ? String(payload.slot) : null;
    if (loadingSlot != null && slot != null && slot !== loadingSlot) return;
    loadPending = false;
    const name = sectorNameFromEnvelope(payload);
    setDestination('restore', name ? `Continue · ${name}` : RESTORE_DESTINATION);
    restoredNamed = true;
  }
  /** game:scenePrepared and loading-time sector:enter refresh ONLY the ordinary Adventure slate. */
  function refreshSceneDestination(payload = {}) {
    if (destinationRoute !== null) return;   // a latched mode owns its words
    if (!visible()) return;
    if (!eventMatchesCurrentGeneration(payload)) return;
    refreshOrdinaryDestination();
  }
  function nameSectorFromEnter(payload = {}) {
    if (destinationRoute !== null) return;
    if (!visible()) return;                  // a background enter must never light the loader
    const sector = payload && payload.sector;
    const name = sector && typeof sector.name === 'string' ? sector.name.trim() : '';
    const id = payload && typeof payload.sectorId === 'string' ? payload.sectorId : '';
    const resolved = name || sectorNameFromWorld(id);
    if (resolved) { ordinarySectorName = resolved; ordinarySectorUnnamed = false; }
    else if (id) { ordinarySectorUnnamed = true; }
    setDestination(null, ordinaryDestinationText());
  }

  function artwork() {
    if (terminalArt) return terminalArt;
    try {
      terminalArt = getBootVisualizer(document) || NO_ART;
      // Native playback and its fallback are owned together, on every host.
      // Retain the paused owner across New Game / Continue, not just on hosts
      // with Worker support. Its start() never seeks back to the first frame.
      retainWorkerArt = terminalArt !== NO_ART;
      retainedCanvas = null;
    } catch (error) {
      console.warn('[boot] loading artwork failed; continuing without it', error);
      retainWorkerArt = false; retainedCanvas = null; terminalArt = NO_ART;
    }
    return terminalArt;
  }
  function detachPointer() {
    if (retainedPointerMove) overlay.removeEventListener?.('pointermove', retainedPointerMove);
    retainedPointerMove = null;
  }
  function attachPointer() {
    if (!needsPointerBridge || retainedPointerMove || !retainWorkerArt || !retainedCanvas) return;
    const receive = terminalArt?.__engine?.receive;
    if (typeof receive !== 'function') return;
    retainedPointerMove = (event) => {
      const rect = retainedCanvas.getBoundingClientRect?.();
      if (!rect || rect.width <= 0 || rect.height <= 0) return;
      receive.call(terminalArt.__engine, { type: 'pointer',
        x: ((event.clientX - rect.left) / rect.width) * 2 - 1,
        y: ((event.clientY - rect.top) / rect.height) * 2 - 1 });
    };
    overlay.addEventListener?.('pointermove', retainedPointerMove, { passive: true });
    needsPointerBridge = false;
  }
  // Highest work count shown this launch; a count below it is dropped, never shown backwards.
  const countFloor = { max: 0 };
  function clearWork() {
    if (workTimer !== null) clearTimeout(workTimer);
    workTimer = null; pendingWork = null; pendingWorkReceipt = null;
  }
  function cancelRevealWait() {
    if (revealRaf !== null) cancelUiFrame(revealRaf);
    revealRaf = null;
    if (revealPollTimer !== null) clearTimeout(revealPollTimer);
    revealPollTimer = null;
    if (revealStageTimer !== null) clearTimeout(revealStageTimer);
    revealStageTimer = null;
  }
  // UI-VEIL-1: a numeral that has stood still for PCT_STALL_MS reads as a hung game. The row is
  // marked data-stalled; the stylesheet then dims the numeral (never hides it) and runs a light along the filled
  // bar (none under reduced motion, where the numeral stays). The next numeral change clears it.
  // The bands and the stage reports are untouched: this only changes how a held value is shown.
  let pctShown = null, pctSince = 0;
  function markStalled(on) {
    if (!progressRow || !progressRow.dataset) return;
    const classes = document.documentElement?.classList;
    if (on && visible() && !document.hidden && !startupFailure
        && !classes?.contains('sf-reduce-motion') && !classes?.contains('sf-reduce-flash')) {
      if (progressRow.dataset.stalled == null) progressRow.dataset.stalled = '';
    } else if (progressRow.dataset.stalled != null) delete progressRow.dataset.stalled;
  }
  function resetStall() { pctShown = null; pctSince = 0; markStalled(false); }
  function trackStall(formatted) {
    const t = now();
    if (formatted !== pctShown) { pctShown = formatted; pctSince = t; markStalled(false); return; }
    if (t - pctSince >= PCT_STALL_MS) markStalled(true);
  }
  function onVisibility() { if (document.hidden) resetStall(); }
  document.addEventListener?.('visibilitychange', onVisibility);
  const track = progress?.parentNode;
  if (track && progressRow) {
    progressRow.removeAttribute?.('aria-hidden');
    pctEl.setAttribute?.('aria-hidden', 'true');
    track.setAttribute?.('role', 'progressbar');
    track.setAttribute?.('aria-label', 'Loading');
  }
  function paintBar(fraction, formatted) {
    const percent = String(parseInt(formatted, 10));
    if (track && track.getAttribute?.('aria-valuenow') !== percent) {
      track.setAttribute?.('aria-valuenow', percent);
    }
    if (progress) {
      const pose = `scaleX(${fraction})`;
      if (progress.style.transform !== pose) progress.style.transform = pose;
    }
    setText(pctEl, formatted);
    trackStall(formatted);
  }
  function paint(fraction, formatted) {
    // The host pumps the shell throughout a launch. Start a span for
    // every admission handle as soon as its owner publishes it, not after the wait has ended.
    if (state) watchOpeningHandles(getLoadSession(state));
    if (!visible() || disposed || startupFailure) return;
    // The launch's session can be replaced at any point, so its requirement is read live here.
    if (!syncRequirement() || requirementWatch?.total > 0) return;
    const precision = animated ? 10000 : 100;
    paintBar(Math.round(fraction * precision) / precision, formatted);
  }
  function onWork(receipt) {
    if (!visible() || !accumulator || disposed || !activeStage || startupFailure) return;
    const render = state?.render;
    if (!receipt.owner || (receipt.owner !== render && receipt.owner !== render?.renderer)) return;
    const launch = getLoadSession(render);
    if (launch.aborted || !launch.veil.work.accept(receipt)) return;
    if (!['authored-library', 'authored-visuals', 'render-pipelines', 'gpu-resources'].includes(activeStage.id)) return;
    // The compile job already includes driver links in the display tally.
    if (receipt.kind === 'shader-links') return;
    const work = accumulator.accept(receipt);
    if (!work) return;
    pendingWork = work;
    pendingWorkReceipt = receipt;
    if (workTimer !== null) return;
    const ownerSession = session;
    // Coalesce receipts, not progress animation: 100 texture completions do not post 100 UI writes.
    workTimer = setTimeout(() => {
      workTimer = null;
      if (ownerSession !== session || launch.aborted || launch !== getLoadSession(renderOwner())
          || !visible() || !pendingWork || disposed) return;
      const current = pendingWork; pendingWork = null;
      const latest = pendingWorkReceipt; pendingWorkReceipt = null;
      // The required-unit count owns the bar and its detail line while the session has one.
      if (requirementWatch && requirementView(requirementWatch.requirement).total > 0) return;
      ring?.report({ ...activeStage, progress: current.progress });
      if (detail && (current.total > 0 || current.milestones > 0)) {
        let launchDone = 0, launchAll = 0;
        for (const job of launch.veil.work.jobs.values()) {
          if (job.kind === 'shader-links') continue;
          launchDone += job.completed; launchAll += job.total;
        }
        const overall = launchAll > 0 ? { ...current, completed: launchDone, total: launchAll } : current;
        const words = plainWorkDetail(latest, overall, countFloor);
        if (words) {
          if (detail.textContent !== words) detail.textContent = words;
        } else {
          // An unnamed step says nothing rather than a second vague stage under the bar. Only a
          // line this path owns is cleared; an authored stage detail stays.
          const currentLine = String(detail.textContent || '');
          const workOwned = currentLine === 'Preparing the scene'
            || COOK_STEP_WORDS.some(([, wordsForStep]) => wordsForStep === currentLine)
            || Object.values(WORK_KIND_WORDS).some((wordsForKind) => currentLine.startsWith(wordsForKind))
            || Object.values(WORK_KIND_DONE_WORDS).some((wordsForDone) => currentLine === wordsForDone);
          if (workOwned) detail.textContent = '';
        }
      }
    }, 80);
  }
  let unsubscribePaint, unsubscribeWork;
  function startUpdates() {
    const veil = getLoadSession(renderOwner())?.veil;
    if (veil) veil.onRequirement = syncRequirement;
    unsubscribePaint ??= ring?.subscribe(paint);
    unsubscribeWork ??= observeBootWork(onWork);
  }
  function stopUpdates() {
    const veil = getLoadSession(renderOwner())?.veil;
    if (veil?.onRequirement === syncRequirement) veil.onRequirement = null;
    unsubscribePaint?.(); unsubscribeWork?.();
    unsubscribePaint = unsubscribeWork = null;
    ring?.stop();
  }

  // FIRST-PICTURE REQUIREMENT (LOAD-16). The active LoadSession owns one requirement for the picture
  // this launch must show; its verdict is the only thing that says the work is done. The presenter
  // joins it, paints its count, and acts on its verdict. It never creates one: with no requirement
  // the answer is "still pending", never "ready".
  let requirementWatch = null;
  // B5: the failed requirement the player is looking at. It is RETAINED (never
  // cancelled) until the player chooses: Retry reopens it via `retry()` and
  // the replayed launch re-runs its owning wait under the same requirement;
  // Back releases it explicitly.
  let retainedFailedRequirement = null;
  // The failure this presenter raised through Continue's own `fail` door, which cannot carry words.
  let requirementFailure = null;
  // Once this launch let go of a requirement, a late verdict from it means nothing here.
  const endedRequirements = new WeakSet();
  const trimmed = (value) => (typeof value === 'string' ? value.trim() : '');
  /** The live requirement of the launch on screen, or null (absent, aborted, superseded, let go). */
  function readRequirement() {
    const render = renderOwner();
    const launch = render ? getLoadSession(render) : null;
    const requirement = launch?.requirement;
    if (!requirement || typeof requirement !== 'object' || launch.aborted || endedRequirements.has(requirement)) return null;
    // A verdict only counts for the run, arrival and GPU context epoch it was made for
    // (LOAD-16 contract): a replaced fit, a different sector or a restored context each
    // stale the requirement. I3: identification is strict on both sides — a
    // field missing on EITHER side stales the requirement whenever the other
    // side names it. An incompletely identified ready verdict never uncovers.
    const key = requirement.key || {};
    const live = {
      generation: render.admissionRunGeneration ?? null,
      arrival: state?.world?.currentSectorId ?? null,
      contextEpoch: state?.contextRestoreSeq ?? null,
    };
    for (const part of ['generation', 'arrival', 'contextEpoch']) {
      const named = key[part] ?? null;
      const current = live[part] ?? null;
      if ((named != null || current != null) && named !== current) return null;
    }
    return requirement;
  }
  /** The ONE requirement surface (LOAD-16): `snapshot()` from src/core/loadSession.js.
   *  Plain-field stand-ins are not a second shape — a requirement without a readable
   *  snapshot reads as pending with no units, never as ready. */
  function requirementView(requirement, from = null) {
    if (!from && requirement && typeof requirement.snapshot === 'function') {
      try { from = requirement.snapshot() || {}; } catch (_) { from = {}; }
    }
    from ??= {};
    return {
      verdict: from.kind ?? from.verdict, failure: from.failure, stage: trimmed(from.stage), label: trimmed(from.label),
      superseded: from.superseded === true,
      completed: Math.floor(Number(from.completedUnits)) || 0,
      total: Math.floor(Number(from.requiredUnits)) || 0,
    };
  }
  const requirementReady = () => !!requirementWatch && readRequirement() === requirementWatch.requirement
    && requirementView(requirementWatch.requirement).verdict === 'ready';
  // B4: a still-PENDING fatal hard gate (flight programs, the Foundry hall,
  // post-opening pipelines) holds the veil exactly like a pending unit — the
  // recorded-failure check alone let a prepared verdict uncover early.
  const pendingFatalGates = () => {
    try {
      return takeInstalledReadiness()?.pendingFatalHardAdmissionGates?.(
        renderOwner(), state?.render?.admissionRunGeneration,
      ) || 0;
    } catch (_) { return 0; }
  };
  /** What the player reads for the running stage; a bare stage id never reaches the screen. */
  const requirementWords = ({ label: words, stage }) => {
    if (words && words !== stage) return words;
    if (stage === 'submission') return 'Presenting the first frame';
    return PLAIN_STAGE_LABELS[stage] || stage.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[-_]/g, ' ')
      || bootLedger.label() || 'Preparing the first picture';
  };
  const requirementStage = ({ label: words, stage }) => words || stage || bootLedger.label() || 'first-picture';
  /** B5: let go of the retained failed requirement (Back, a new launch, disposal). */
  function releaseRetainedRequirement(reason) {
    const requirement = retainedFailedRequirement;
    retainedFailedRequirement = null;
    if (!requirement) return;
    try { requirement.cancel?.(reason); } catch (error) { console.warn('[boot] requirement cancel failed', error); }
  }
  /** B5: drop the retained pointer without cancelling a requirement the new
   *  launch has already reopened and now owns (`retry()` cleared its failure). */
  function dropRetainedRequirement(reason) {
    const requirement = retainedFailedRequirement;
    retainedFailedRequirement = null;
    if (!requirement) return;
    let stillFailed = false;
    try { stillFailed = !!requirement.snapshot?.()?.failure; } catch (_) { stillFailed = false; }
    if (!stillFailed) return;
    try { requirement.cancel?.(reason); } catch (error) { console.warn('[boot] requirement cancel failed', error); }
  }
  /** Stop listening. `cancel` also gives up this launch's interest in the work. */
  function releaseRequirement(reason, { cancel = true } = {}) {
    const watch = requirementWatch;
    if (!watch) return;
    requirementWatch = null;
    if (progressRow?.dataset) delete progressRow.dataset.step;
    resetStall();
    try { watch.unsubscribe?.(); } catch (_) { /* the owner already dropped it */ }
    try { watch.offAbort?.(); } catch (_) { /* the session already aborted */ }
    if (!cancel) return;
    // B5: compare against the JOINING session captured at subscribe time.
    // Transfer order (install -> rebind -> abort previous) makes any
    // live-session comparison read equal-by-then; the joining identity is
    // the only correct baseline. A rebound requirement detaches only —
    // never cancelled, never blacklisted in endedRequirements.
    try {
      const view = watch.requirement.snapshot?.();
      if (view && !view.cancelled && watch.joiningSession && view.ownerSession
          && view.ownerSession !== watch.joiningSession) return;
    } catch (_) { /* fall through to the cancel below */ }
    endedRequirements.add(watch.requirement);
    try { watch.requirement.cancel?.(reason); } catch (error) { console.warn('[boot] requirement cancel failed', error); }
  }
  function joinRequirement(requirement) {
    const joiningSession = getLoadSession(renderOwner());
    const watch = { requirement, unsubscribe: null, offAbort: null, done: -1, total: 0, joiningSession, max: 0 };
    requirementWatch = watch;
    // Every callback checks it still belongs to the joined requirement: one can arrive late.
    const live = () => requirementWatch === watch;
    try {
      watch.offAbort = joiningSession.onAbort?.(() => {
        if (!live()) return;
        cancelRevealWait();
        clearWork();
        releaseRequirement('session-replaced');
      }) || null;
      const off = requirement.subscribe?.(snapshot => { if (live()) syncRequirement(watch, snapshot); });
      if (typeof off === 'function') { if (live()) watch.unsubscribe = off; else off(); }
    } catch (error) { console.warn('[boot] requirement subscription failed; polling it instead', error); }
    return live();
  }
  function paintRequirement(watch, view) {
    const { total } = view;
    const words = watch.joiningSession.veil.stage === 'rendering-sector' && view.verdict === 'ready'
      && !Number.isFinite(watch.joiningSession.paint.firstPlayableFrameAt)
      ? 'Rendering the sector' : requirementWords(view);
    setText(label, words);
    if (!(total > 0)) {
      if (watch.total) {
        watch.total = 0;
        if (progressRow?.dataset) delete progressRow.dataset.step;
        setText(detail, '');
      }
      return;
    }
    const done = Math.max(0, Math.min(total, view.completed));
    setText(detail, done === total ? words : countedWords(words, done, total, watch));
    const changed = done !== watch.done || total !== watch.total;
    watch.done = done;
    watch.total = total;
    const fraction = done / total;
    if (changed) resetStall();
    paintBar(fraction, `${Math.floor(100 * done / total)}%`);
    if (!changed) return;
    // The bar is the instrument. Step to the actual unit index, without
    // queuing intermediate animation frames or chasing the shell clock.
    if (progressRow?.dataset) progressRow.dataset.step = String(done);
    artwork().updateProgress({ id: view.stage, progress: fraction, step: done, total });
  }
  /** Follow the active session's requirement. False when its verdict just ended this launch. */
  function syncRequirement(source, snapshot) {
    if (disposed || startupFailure || !visible()) return true;
    const requirement = readRequirement();
    if (requirementWatch && requirementWatch.requirement !== requirement) {
      // During replay the guard advances before mode-loading transfers and
      // rekeys the reopened owner. A key mismatch withdraws this listener
      // only. The session itself retires superseded requirements.
      releaseRequirement('superseded', { cancel: false });
    }
    if (!requirement) return true;
    if (!requirementWatch && !joinRequirement(requirement)) return false;
    const view = requirementView(requirement, source === requirementWatch ? snapshot : null);
    if (view.verdict === 'retry' || view.verdict === 'back') {
      endLaunchFromRequirement(view);
      return false;
    }
    paintRequirement(requirementWatch, view);
    return true;
  }
  function endLaunchFromRequirement(view) {
    const failure = view.failure && typeof view.failure === 'object' ? view.failure : {};
    const stage = requirementStage(view);
    const actor = state?.render && getLoadSession(state.render).opening?.currentActor;
    const stageLabel = [requirementWords(view), actor?.id, actor?.leg].filter(Boolean).join(' / ');
    const back = view.verdict === 'back';
    // B1: supersession is not a player departure. A silently retired
    // requirement (flagged in its snapshot) detaches without exiting to menu;
    // the replacement requirement is joined by the next sync.
    if (view.superseded) {
      cancelRevealWait();
      releaseRequirement('superseded', { cancel: false });
      return;
    }
    cancelRevealWait();
    if (back) {
      releaseRequirement('back');
    } else {
      // B5: retain the failed requirement for the player's Retry/Back choice.
      // Retry reopens it (`retry()`); nothing is cancelled here.
      retainedFailedRequirement = requirementWatch?.requirement || retainedFailedRequirement;
      releaseRequirement('failed', { cancel: false });
    }
    if (back) {
      exitToMenu('first-picture-back', { stage });
      activeStage = null;
      // A launch that never left menu mode gets no mode edge to lift the shell.
      if (visible() && !startupFailure) hide({ completed: false });
      bus.emit('toast', { text: stageLabel ? `Launch stopped at “${stageLabel}”.` : 'The launch could not finish.', kind: 'warn', ttl: 5 });
      return;
    }
    // The plumbing plumbs the failed work's real code through snapshot().failure.code;
    // work that carried no code defaults here, the one documented default for this pane.
    const code = trimmed(failure.code) || 'FIRST_PICTURE_FAILED';
    const error = trimmed(failure.message) || `${stageLabel || 'Loading'} could not finish.`;
    const bytes = failure.bytes ?? null;
    requirementFailure = { generation: state?.render?.admissionRunGeneration, code, stage, stageLabel, error, bytes };
    raiseLoadFailure(code, stage, error, stageLabel, bytes);
  }
  function exitToMenu(source, extra = {}) {
    bus.emit('game:exitToMenu', { source, ...extra });
    bus.emit('ui:closeAll', {});
    bus.emit('ui:pushScreen', { id: 'mainMenu', source });
  }

  // LOAD STALL WATCH (I18): the one exit for a load that can never finish. It never lifts or
  // releases anything; when nothing has moved for LOAD_STALL_MS of watched time it raises the one
  // startup-failure screen (Retry / Back to menu), through the Continue `fail` path when that owns
  // the launch and through game:startFailed otherwise. Labels, polls, gate
  // churn, unrelated renderers and changing GPU memory do not reset it.
  // The readiness module (the render graph's gate registry, gauge and stall detector) is NOT a static
  // import: the title chunk imports no render code. The game runtime installs it
  // (installLoadingReadiness) once the render graph has loaded. Until then there are no hard gates
  // (the renderer registers them, and it imports that module), so null means "no gates", and a stall
  // watch that was asked for starts the moment the module arrives.
  let readiness = null;
  const takeInstalledReadiness = () => { if (!readiness && installedReadiness) readiness = installedReadiness; return readiness; };
  const stallProgressMark = () => readiness.renderWorkProgressMark(state?.render);
  let foregroundGauge = null;
  let realStallWatch = null;
  let stallWanted = false;
  const buildStallWatch = (mod) => {
    if (realStallWatch || disposed) return;
    foregroundGauge = mod.createLoadForegroundGauge();
    const stallCanCount = () => visible() && !disposed && !startupFailure && !openingArmoryReview?.mounted
      // Starting and posted operations already have a worker progress deadline.
      && !state?.render?.laneLoading && foregroundGauge.foreground() && !mod.loadContextRecovering(state);
    realStallWatch = mod.createLoadStallWatch({
      now,
      ...stall,
      canCount: stallCanCount,
      progress: stallProgressMark,
      onStall: () => {
        const launch = state?.render && getLoadSession(state.render);
        const actor = launch?.opening?.currentActor;
        if (actor) console.warn('[boot] Flight preparation stalled', actor.type, actor.id, actor.leg);
        const waiting = launch?.veil.work.pending();
        const problem = actor ? 'A ship could not finish loading.'
          : waiting ? 'The ship stopped preparing resources (' + waiting.completed + ' of ' + waiting.total + ').'
          : 'Loading made no progress.';
        if (!syncRequirement()) return;
        const required = requirementWatch && requirementView(requirementWatch.requirement);
        const drawing = launch?.veil.stage === 'rendering-sector' && !Number.isFinite(launch.paint.firstPlayableFrameAt)
          && (!required || required.verdict === 'ready');
        const stage = drawing ? 'rendering-sector' : required?.stage || activeStage?.id || 'startup';
        // B3/B5: the stall verdicts the requirement itself (`noteStall`), whose
        // subscription raises this same pane with the real LOAD_STALLED code —
        // and leaves the failed requirement retained for the player's Retry.
        if (required && requirementWatch.requirement?.noteStall?.(stage) === true) return;
        const words = drawing ? plainStageLabel({ id: stage }) : required ? requirementWords(required)
          : bootLedger.label() || (activeStage ? plainStageLabel(activeStage) : '');
        raiseLoadFailure('LOADING_STALLED', stage, problem + ' Retry the launch or go back to the menu.',
          [words, actor?.id, actor?.leg].filter(Boolean).join(' / '));
      },
    });
  };
  // The session owns the running watch: a retired session stops it, and the loading-mode swap
  // carries it to the launch it begins.
  const ownStallWatch = () => { if (realStallWatch && state?.render) getLoadSession(state.render).veil.stallWatch = realStallWatch; };
  const stallWatch = {
    start() {
      stallWanted = true;
      if (realStallWatch) { ownStallWatch(); realStallWatch.start(); return; }
      if (takeInstalledReadiness()) { buildStallWatch(readiness); ownStallWatch(); realStallWatch?.start(); }
    },
    stop() { stallWanted = false; realStallWatch?.stop(); },
  };
  const onReadinessInstalled = () => {
    if (disposed || !stallWanted || realStallWatch || !takeInstalledReadiness()) return;
    buildStallWatch(readiness);
    ownStallWatch();
    realStallWatch?.start();
  };
  readinessWaiters.add(onReadinessInstalled);
  // The one door to the existing "Startup could not finish" screen from inside the presenter: the
  // Continue launch's own `fail` path when it owns the launch, `game:startFailed` otherwise. Never both.
  function raiseLoadFailure(code, stage, message, stageLabel = '', bytes = null) {
    if (disposed || startupFailure) return;
    const continueAdmission = currentContinueAdmission();
    if (continueAdmission && typeof continueAdmission.fail === 'function') { continueAdmission.fail(); return; }
    bus.emit('game:startFailed', { code, stage, error: message, ...(stageLabel ? { stageLabel } : {}), bytes });
  }

  /** The stage a load shows before any progress event names one, chosen by why we are loading. */
  function launchStage() {
    if (destinationRoute === 'restore') return RESTORE_STAGE;
    if (destinationRoute === 'Crucible' && destinationText === 'Swarm') return FOUNDRY_STAGE;
    return LAUNCH_STAGE;
  }
  function show(stage = launchStage(), source = 'progress') {
    clearLaunchWave();
    // A new load must never inherit a held sim from the previous reveal's fade.
    if (pendingRelease) releaseHoldNow();
    if (disposed || startupFailure) return;
    cancelRevealWait();
    const wasHidden = !visible();
    // New run/restore restarts a completed/retiring session. Late progress inside one session
    // cannot rewind it. The first presenter inherits the entry worker's existing boot progress.
    const replacing = source === 'launch-press' || stage.reset === true;
    if (replacing) {
      if (openingArmoryReview) finishOpeningArmoryReview(false);
      stopUpdates(); terminalArt?.stop(); detachPointer();
      if (requirementWatch) releaseRequirement('superseded');
    }
    startUpdates();
    const fresh = wasHidden || replacing;
    const changed = !activeStage || activeStage.id !== stage.id || fresh;
    if (changed) { session++; clearWork(); accumulator = createBootWorkAccumulator(stage); }
    if (fresh) { resetStall(); countFloor.max = 0; }
    activeStage = stage;
    // A launch that starts a new veil gives the HUD and the screens back to the shell (bootEntry
    // mirrors this into body.sf-boot-open); the pre-roll raises it again for flight.
    if (overlay.dataset) {
      delete overlay.dataset.veilScene;
      delete overlay.dataset.firstPlayableFrameAt;
    }
    if (fresh && !openingArmoryReview?.mounted) {
      // The re-cover after the opening armory is the same launch: it keeps the press's census.
      veilProgramBaseline = programCensus(state?.render?.renderer);
      clearResidentLift(state?.render);
    }
    overlay.style.display = 'flex'; overlay.classList.remove('hidden');
    if (fresh) stampVeilShown(source);
    if (overlay.getAttribute?.('aria-busy') !== 'true') overlay.setAttribute('aria-busy', 'true');
    const stageKey = String(stage.id || 'loading');
    if (overlay.dataset.loadingStage !== stageKey) overlay.dataset.loadingStage = stageKey;
    if (!requirementWatch) setText(label, bootLedger.label() || plainStageLabel(stage));
    // Stage detail is authored plain language ('3 still staging'); show it — the gate pulse's
    // heartbeat re-emits the same stage with new words while a long gate runs.
    if (!requirementWatch?.total) setText(detail, typeof stage.detail === 'string' ? stage.detail : '');
    // Row 473: the initial boot stages are the command deck coming up, not a place in the world.
    // The discriminator is the same one the mode:changed handler uses for boot stages.
    const bootStage = String(stage.id || '').startsWith('boot-');
    const openingScreenStage = String(stage.id || '') === 'opening-screen';
    coverWorld(!bootStage && !openingScreenStage);
    if (bootStage || openingScreenStage) stallWatch.stop(); else stallWatch.start();
    if (bootStage || openingScreenStage) {
      ordinarySectorName = '';
      ordinarySectorUnnamed = false;
      setDestination(null, openingScreenStage ? (stage.destination || '') : BOOT_DESTINATION);
      scene = null; sceneLine = '';
    }
    // LOADING-02 / UI-VEIL-1 (08_INTERFACE section 2): a launch names its place and keeps its card;
    // the backdrop under both the cold boot and every launch is the owner's boot film.
    const placeShown = !bootStage && !openingScreenStage && !!scene;
    applyScene(placeShown);
    ring?.report(stage, { reset: fresh });
    // That paint reads the requirement; a failed one already swapped this shell for Retry or the menu.
    if (startupFailure || activeStage !== stage) return;
    ring?.start();
    if (!ring || !animated) {
      const amount = Math.max(0, Math.min(.997, Number(stage.progress) || 0));
      paint(amount, `${Math.min(99, Math.floor(amount * 100))}%`);
    }
    // The film plays under the card on every screen. A launch resumes the retained player where the
    // last one left it (no seek, no reload) instead of jumping to a new part of the loop.
    const needsStart = fresh || !terminalArt || source === 'mode-changed';
    const art = artwork(); if (needsStart) art.start({ resume: placeShown }); attachPointer();
    if (!requirementWatch?.total && changed) art.updateProgress(stage);
  }
  /** completed=false on error/timeout/menu cancellation: never celebrate a failed load as 100%. */
  // Hosts without the world-loop reveal callback still owe an uncovered submit.
  let pendingRelease = null;
  function currentContinueAdmission() {
    const render = state?.render;
    const admission = render?.continueAdmission;
    return admission && !admission.uncoveredFrame && admission.admission === render.admissionRunGeneration ? admission : null;
  }
  function releaseHoldNow() {
    if (pendingRelease) {
      if (pendingRelease.raf !== null) cancelUiFrame(pendingRelease.raf);
      pendingRelease = null;
    }
    setFlightVeilHold(state?.render, false);
  }
  function releaseHoldAfterWorldSubmit() {
    if (pendingRelease) return;
    let continueAdmission = currentContinueAdmission();
    let render = renderOwner();
    let owner = getLoadSession(render);
    let base = render.worldSubmittedFrames ?? 0;
    const release = { raf: null };
    pendingRelease = release;
    const check = () => {
      if (pendingRelease !== release) return;
      const current = renderOwner();
      const load = current && getLoadSession(current);
      if (!load || load.aborted || load.veil.opaque || !load.veil.holdsSim || visible()) {
        pendingRelease = null;
        return;
      }
      const admission = currentContinueAdmission();
      if (render !== current || owner !== load || continueAdmission !== admission) {
        // Keep a matching submit that arrived after hide but before this poll on the same counter.
        if (render !== current || owner !== load || !(admission?.submittedFrame > base)) {
          base = current.worldSubmittedFrames ?? 0;
        }
        render = current;
        owner = load;
        continueAdmission = admission;
      }
      const frame = continueAdmission ? continueAdmission.submittedFrame : render.worldSubmittedFrames;
      if (frame > base) {
        if (continueAdmission) continueAdmission.uncoveredFrame = frame;
        releaseHoldNow();
        bus.emit('ui:loadingHoldReleased');
      } else release.raf = requestUiFrame(check);
    };
    release.raf = requestUiFrame(check);
  }
  function hide({ completed = true, releaseAfterReveal = false, submitted = false, launchContinues = false } = {}) {
    const tStart = now();
    // The opening armory uncovers the room in the middle of a launch: that launch still needs its
    // required picture, so only the listener goes and the re-cover joins again.
    const flipped = visible();
    if (releaseAfterReveal && requirementWatch) endedRequirements.add(requirementWatch.requirement);
    releaseRequirement('hidden', { cancel: !launchContinues && !releaseAfterReveal });
    // B5: a hide that is not the armory mid-launch view ends the retained
    // failure's lifetime too — but a requirement Retry already reopened
    // belongs to the new launch and is never cancelled here.
    if (!launchContinues) dropRetainedRequirement('superseded');
    clearResidentLift(renderOwner());
    if (!releaseAfterReveal || disposed) releaseHoldNow();
    if (disposed) return;
    stallWatch.stop();
    if (startupFailure) return;
    const tHold = now();
    coverWorld(false);
    // The lift uncovers the flight picture: the HUD and the screens own the frame again.
    if (overlay.dataset) delete overlay.dataset.veilScene;
    cancelRevealWait(); clearWork(); accumulator = null; session++;
    if (completed) ring?.finish();
    overlay.classList.add('hidden'); overlay.setAttribute('aria-busy', 'false');
    overlay.style.display = 'none';
    const tClass = now();
    stopUpdates();
    const retiring = terminalArt || NO_ART; retiring.stop(); detachPointer();
    resetStall();
    const tArt = now();
    if (retiring === terminalArt && !retainWorkerArt) {
      retiring.destroy(); terminalArt = null; retainedCanvas = null;
    } else if (retiring === terminalArt) needsPointerBridge = true;
    // presentationRunner invokes reveal only on a submitted world frame,
    // including the matching restored pilot when Continue owns the launch.
    if (submitted) {
      const restore = currentContinueAdmission();
      if (restore) restore.uncoveredFrame = restore.submittedFrame;
      releaseHoldNow();
    } else if (releaseAfterReveal && renderOwner() && getLoadSession(renderOwner()).veil.holdsSim) {
      releaseHoldAfterWorldSubmit();
    }
    const tRelease = now();
    const render = renderOwner();
    if (render) {
      getLoadSession(render).veil.liftCost = {
        at: Math.round(tStart), release: releaseAfterReveal,
        holdMs: ms(tHold - tStart), classMs: ms(tClass - tHold),
        artMs: ms(tArt - tClass), releaseMs: ms(tRelease - tArt),
        hideMs: ms(tRelease - tStart),
      };
    }
    // A cancellation can precede the worker's menu edge. It never reports
    // flight to the recovery, teaching or HUD listeners.
    if (flipped && (state?.mode !== 'flight' || releaseAfterReveal)) {
      bus.emit('ui:loadingHidden', { mode: state?.mode });
    }
  }
  const windowFrameNow = () => {
    const count = state?.render?.renderer?.info?.render?.frame;
    return Number.isFinite(count) ? count : null;
  };

  function openingArmoryPresented() {
    const run = state?.run;
    if (destinationRoute !== 'Crucible' || run?.kind !== 'survival'
        || run.ruleset !== SWARM_RULESET || run.phase !== 'draft') return false;
    const startWave = Number.isInteger(run.telemetry?.startWave) ? run.telemetry.startWave : 1;
    if (run.wave !== startWave - 1) return false;
    const dialog = document.querySelector?.(
      '#screens > [data-screen="crucibleDraft"][aria-modal="true"][data-k-ready="1"].sf-crucible-armory',
    );
    return !!dialog?.getClientRects?.().length;
  }

  function finishOpeningArmoryReview(value) {
    const review = openingArmoryReview;
    if (!review) return;
    openingArmoryReview = null;
    clearTimeout(review.mountTimer);
    review.resolve(value);
  }

  function reviewOpeningArmory({ wave, isCurrent }) {
    if (disposed || !isCurrent() || state?.mode !== 'loading') return Promise.resolve(false);
    finishOpeningArmoryReview(false);
    return new Promise((resolve) => {
      const review = { wave, isCurrent, resolve, mounted: false, mountTimer: null };
      openingArmoryReview = review;
      // Skip = the same request as the Keep current loadout key, so round 1 launches without a pick.
      const reviewStart = Date.now();
      let lastPoll = reviewStart;
      let responsiveMs = 0;
      let lastFrame = windowFrameNow();
      let skipRequested = false;
      let lastSkipAt = 0;
      const checkMount = () => {
        if (openingArmoryReview !== review) return;
        if (!isCurrent() || state?.mode !== 'loading') { finishOpeningArmoryReview(false); return; }
        if (openingArmoryPresented()) {
          review.mounted = true;
          if (state.render) getLoadSession(state.render).veil.liftReason = 'opening-armory';
          hide({ completed: false, launchContinues: true });
        } else {
          const at = Date.now();
          const frame = windowFrameNow();
          // A stall credits at most one poll's worth: a long gap with one frame is a busy machine.
          if (frame !== lastFrame) { responsiveMs += Math.min(at - lastPoll, 100); lastFrame = frame; }
          lastPoll = at;
          if (at - reviewStart >= OPENING_ARMORY_CEILING_MS) {
            // The ceiling always ends the review: round 1 starts on the current loadout.
            bus.emit('run:draftPickRequested', { offerId: null });
            finishOpeningArmoryReview(true);
            return;
          }
          if (responsiveMs >= OPENING_ARMORY_LIVE_LIMIT_MS
              && (!skipRequested || at - lastSkipAt >= 500)) {
            skipRequested = true;
            lastSkipAt = at;
            bus.emit('run:draftPickRequested', { offerId: null });
          }
          review.mountTimer = setTimeout(checkMount, 50);
        }
      };
      // The boot reply settles the shelf before this call. Re-mount its existing real screen
      // after the worker's New Game UI reset, and keep the loading clock held during fitting.
      bus.emit('ui:pushScreen', { id: 'crucibleDraft', source: 'opening-armory' });
      checkMount();
    });
  }

  function hideAfterFirstFlightFrame() {
    if (startupFailure || pendingRelease) return;
    cancelRevealWait(); clearWork(); accumulator = null;
    const continueAdmission = currentContinueAdmission();
    const windowBaseline = windowFrameNow();
    if (!syncRequirement()) return;
    if (!visible() || !state?.render) return;
    // Reserve the final arc until the active presentation path submits its opening picture.
    ring?.report({ id: 'entering-flight', progress: .96, ceiling: .997, label: 'Presenting the first frame' });
    // Pair rAF with a timer for a throttled tab. A renderer tick can be an empty canvas;
    // firstPlayableFrameAt is the renderer's evidence that the world actually drew.
    // The pre-roll keeps its own smoothness cap; the first draw has no clock (the stall watch owns a dead one).
    const render = state?.render;
    const revealGeneration = render.admissionRunGeneration;
    const owner = getLoadSession(render);
    const launchId = session;
    const current = () => !disposed && !startupFailure && launchId === session && visible()
      && renderOwner() === render && getLoadSession(render) === owner && !owner.aborted
      && render.admissionRunGeneration === revealGeneration;
    const tracksFirstDraw = !!render && getLoadSession(render).paint.tracked === true;
    const firstDrawSubmitted = () => (!continueAdmission || continueAdmission.submittedFrame > 0)
      && (!tracksFirstDraw || Number.isFinite(getLoadSession(render).paint.firstPlayableFrameAt));
    // After the first submitted picture the veil stays (sim still held) until the session's required
    // first picture is ready and the pre-roll has settled. No clock here turns pending into ready:
    // the stall watch owns a load that stops moving.
    const clockNow = () => (typeof performance !== 'undefined' && typeof performance.now === 'function'
      ? performance.now() : Date.now());
    clearResidentLift(render);
    const exactAdventureOpening = ordinaryAdventureLaunch || state?.run?.kind === 'adventure';
    const programBaseline = veilProgramBaseline;
    const residentPrograms = () => sameProgramCensus(programBaseline, programCensus(state?.render?.renderer));
    // A long first-draw wait (≈15–17 s on software GPUs) with the needle parked near 96% reads as
    // a hang: past a short grace, name the stage the shell is actually waiting on.
    revealStageTimer = setTimeout(() => {
      revealStageTimer = null;
      if (!current() || firstDrawSubmitted()) return;
      owner.veil.stage = 'rendering-sector';
      if (!requirementWatch) setText(label, plainStageLabel({ id: owner.veil.stage }));
      ring?.report({ id: 'rendering-sector', progress: .96, ceiling: .997, label: 'Rendering the sector…' });
    }, FIRST_DRAW_STAGE_LABEL_MS);
    // Hold the sim at spawn while the veil waits (presentationRunner reads this); every hide clears it.
    if (tracksFirstDraw) setFlightVeilHold(render, true);
    // Allow layout again before the opening submission. The final reveal
    // frame will paint the instruments with the world they describe.
    if (overlay.dataset) overlay.dataset.veilScene = '1';
    // Keep the submitted picture while required work finishes and the compositor
    // settles. Replaying the entire flight frame here competes with the load.
    const preroll = againLaunch ? createVeilPreroll(AGAIN_PREROLL) : createVeilPreroll();
    // The poll watches frames and the pre-roll, which nothing announces. The verdict is pushed by
    // `subscribe` and also read here, for an owner that offers no subscription.
    const waitAgain = () => {
      if (revealRaf === null) revealRaf = requestUiFrame(pollFrame);
      if (revealPollTimer === null) revealPollTimer = setTimeout(() => poll('timer'), 200);
    };
    // Each channel clears only its own handle: the cap must not orphan a live poll timer.
    const poll = (source, frameTime) => {
      const tPoll = clockNow();
      if (source === 'timer') revealPollTimer = null; else if (source === 'raf') revealRaf = null;
      if (!current()) return;
      // A fatal hard gate (the Foundry hall) that failed ends the launch loud: the veil never lifts
      // on work that did not finish. Checked before the lift test, every poll.
      const gateFailure = takeInstalledReadiness() ? readiness.takeHardAdmissionGateFailure(render, render?.admissionRunGeneration) : null;
      if (gateFailure) {
        cancelRevealWait();
        const reason = gateFailure.error && gateFailure.error.message ? gateFailure.error.message : String(gateFailure.error || 'unknown');
        raiseLoadFailure('GATE_FAILED', gateFailure.name, reason);
        return;
      }
      if (!syncRequirement()) return;
      const armoryPresented = (state?.mode === 'flight' || state?.mode === 'paused') && openingArmoryPresented();
      const paintAdvanced = windowFrameNow() > windowBaseline;
      // On the exact Adventure opening, `firstPlayableFrameAt` is itself the renderer's receipt that
      // a complete world canvas was submitted. Its mode change can arrive after that frame, making the
      // frame counter baseline equal to the opening paint; requiring a later counter there holds the
      // veil for frames the held sim may never produce. Every other launch still wants a new frame.
      const firstDrawReady = firstDrawSubmitted()
        && (paintAdvanced || (exactAdventureOpening && Number.isFinite(render ? getLoadSession(render).paint.firstPlayableFrameAt : undefined)));
      const resident = firstDrawReady && residentPrograms();
      // The renderer's veil-settle term still reads this to skip its floor on a resident Again.
      if (render && firstDrawReady) getLoadSession(render).veil.residentLift = resident;
      // B4: pending fatal membership, not just a recorded failure, holds reveal.
      const sceneReady = firstDrawReady && requirementReady() && pendingFatalGates() === 0;
      const tScene = clockNow();
      const now = frameTime ?? clockNow();
      if (source === 'raf') preroll.frame(now, sceneReady);
      if (armoryPresented || (sceneReady && preroll.settled(now))) {
        if (render) getLoadSession(render).veil.preroll = { ...preroll.snapshot(now), capped: preroll.capped(now), resident };
        cancelRevealWait();
        const expected = requirementWatch;
        const reveal = (submitted = false) => {
          if (!current()) return;
          // The world draw may arrive later. Recheck the exact owner and
          // fatal gates before spending that submission.
          if (!armoryPresented && takeInstalledReadiness()) {
            const lateGateFailure = readiness.takeHardAdmissionGateFailure?.(render, render?.admissionRunGeneration);
            if (lateGateFailure) {
              if (render) getLoadSession(render).veil.reveal = null;
              const reason = lateGateFailure.error && lateGateFailure.error.message
                ? lateGateFailure.error.message : String(lateGateFailure.error || 'unknown');
              raiseLoadFailure('GATE_FAILED', lateGateFailure.name, reason);
              return;
            }
          }
          if (!armoryPresented && (expected !== requirementWatch || !requirementReady() || pendingFatalGates() > 0)) {
            if (render) getLoadSession(render).veil.reveal = null;
            waitAgain();
            return;
          }
          owner.veil.liftReason = armoryPresented ? 'opening-armory' : 'first-draw';
          owner.veil.liftAt = Math.round(clockNow());
          const firstPictureAt = render ? getLoadSession(render).paint.firstPlayableFrameAt : undefined;
          if (!armoryPresented && !openingArmoryReview?.mounted && !disposed && !startupFailure && visible()
              && state?.mode === 'flight' && state.render === render && render.admissionRunGeneration === revealGeneration
              && render.contextLost !== true && Number.isFinite(firstPictureAt)) {
            // The overlay belongs to this document and this launch. Retail checks can read
            // the revealed picture time without enabling the development startup journal.
            overlay.dataset.firstPlayableFrameAt = String(firstPictureAt);
            if (!continueAdmission && destinationRoute !== 'restore'
                && (scene === 'adventure' || (scene === 'swarm' && launchStage() === FOUNDRY_STAGE))) {
              stopLaunchWave = playLaunchWave(document, scene);
            }
          }
          hide({ completed: !armoryPresented, releaseAfterReveal: !armoryPresented, submitted, launchContinues: armoryPresented });
        };
        if (!armoryPresented && owner.veil.openingSubmitted) {
          const onSubmit = () => { if (owner.veil.reveal === onSubmit) reveal(true); };
          owner.veil.reveal = onSubmit;
        } else reveal();
        if (render) getLoadSession(render).veil.pollCost = { source, calls: 1, worstMs: ms(clockNow() - tPoll),
          lastMs: ms(clockNow() - tPoll), sceneMs: ms(tScene - tPoll) };
        return;
      }
      waitAgain();
      if (render) {
        const veil = getLoadSession(render).veil;
        const cost = veil.pollCost || (veil.pollCost = { calls: 0, worstMs: 0, lastMs: 0, sceneMs: 0 });
        const total = clockNow() - tPoll;
        cost.calls += 1; cost.lastMs = ms(total); cost.sceneMs = ms(tScene - tPoll);
        if (total > cost.worstMs) cost.worstMs = ms(total);
      }
    };
    const pollFrame = (time) => poll('raf', time);
    waitAgain();
  }
  // Escape on the pane is Back to menu. It listens on the window so it answers before the title's own Escape.
  const failureKeys = document?.defaultView?.addEventListener ? document.defaultView : document;
  function onFailureKey(event) {
    if (event.key !== 'Escape' || !failurePane) return;
    event.preventDefault?.();
    event.stopImmediatePropagation?.();
    failurePane.querySelector('[data-pad-back]')?.click();
  }
  function removeFailurePane() {
    if (failurePane) {
      failureKeys?.removeEventListener?.('keydown', onFailureKey, true);
      failurePane.parentNode?.removeChild(failurePane);
      failurePane = null;
    }
    if (lockup?.style) lockup.style.display = priorLockupDisplay;
    delete overlay.dataset.startupFailure;
  }
  function clearStartupFailure({ dismiss = false } = {}) {
    if (!startupFailure) return false;
    startupFailure = null;
    removeFailurePane();
    activeStage = null;
    if (dismiss) hide({ completed: false });
    return true;
  }
  function eventMatchesCurrentGeneration(payload) {
    return matchesLaunchGeneration(payload, state?.render?.admissionRunGeneration);
  }
  /** What the player reads (headline, body) and what a report needs (everything else). Engine words never reach the glass. */
  function startupFailureCopy(payload = {}, { backOnly = false } = {}) {
    const failure = payload.failure && typeof payload.failure === 'object' ? payload.failure : {};
    const codeText = payload.code ?? failure.code ?? 'GAME_START_FAILED';
    const normalizedCode = String(codeText).trim().toUpperCase().replace(/[^A-Z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '').slice(0, 40);
    const code = /^[A-Z][A-Z0-9_]{1,39}$/.test(normalizedCode)
      ? normalizedCode : 'GAME_START_FAILED';
    const stageValue = payload.stage ?? failure.stage ?? 'startup';
    const stage = String(stageValue || 'startup');
    const messageValue = payload.originalMessage ?? payload.error ?? failure.originalMessage
      ?? failure.error ?? payload.message ?? failure.message ?? payload.causes?.[0];
    const message = messageValue && typeof messageValue === 'object' && 'message' in messageValue
      ? String(messageValue.message) : String(messageValue ?? 'No technical detail was provided.');
    const headline = code === 'SIM_WORKER_UNAVAILABLE' ? 'The ship stopped answering.' : "That launch didn't take.";
    const body = backOnly ? 'Go back to the menu and launch again.' : 'Try it again, or go back to the menu.';
    const stageLabel = trimmed(payload.stageLabel) || (code === 'LOAD_STALLED' ? requirementWords({ stage }) : '');
    // SF_TEXTURE_BUDGET carries { used, requested, limit }: keep it on the pane so the probe
    // log shows how far over the preset the ledger was, not just that it refused.
    let bytes = null;
    for (const source of [payload.bytes, failure.bytes, payload.error, failure.error,
      payload.originalMessage, failure.originalMessage, payload.causes?.[0]]) {
      // Direct shape first: payload.bytes (and the raised requirementFailure spread) IS
      // { used, requested, limit }; an Error object carries it on source.bytes.
      const candidate = source && typeof source === 'object' ? (source.bytes ?? source) : null;
      if (candidate && Number.isFinite(candidate.used) && Number.isFinite(candidate.requested)
        && Number.isFinite(candidate.limit)) {
        bytes = { used: candidate.used, requested: candidate.requested, limit: candidate.limit };
        break;
      }
    }
    return { code, stage, message, headline, body, stageLabel, bytes };
  }
  function showStartupFailure(payload = {}) {
    if (disposed || !eventMatchesCurrentGeneration(payload)) return false;
    const backOnly = payload.code === 'SIM_WORKER_UNAVAILABLE' && payload.retryable === false;
    if (backOnly) clearStartupFailure();
    if (startupFailure) return false;
    // Continue fails through its own door, which names every late failure the same way. Put back
    // the code and stage the requirement reported.
    const raised = requirementFailure;
    requirementFailure = null;
    if (raised && raised.generation === state?.render?.admissionRunGeneration && payload.code !== 'SIM_WORKER_UNAVAILABLE') {
      payload = { ...payload, ...raised, originalMessage: raised.error };
    }
    // B5: retain (do not cancel) the failed requirement until the player
    // chooses Try again or Back on this pane.
    if (requirementWatch && !requirementView(requirementWatch.requirement).superseded) {
      retainedFailedRequirement = requirementWatch.requirement;
    }
    releaseRequirement('failed', { cancel: false });
    finishOpeningArmoryReview(false);
    coverWorld(false);
    releaseHoldNow();
    cancelRevealWait(); clearWork(); accumulator = null; pendingWork = null; session++;

    startupFailure = startupFailureCopy(payload, { backOnly });
    removeWorkerEscape();
    stallWatch.stop();
    resetStall();
    activeStage = null;
    delete overlay.dataset.firstPlayableFrameAt;
    // Row 473: a failed launch has no destination to promise.
    resetDestination();
    if (overlay.dataset) delete overlay.dataset.veilScene;
    stopUpdates();
    (terminalArt || NO_ART).stop();
    detachPointer();
    if (lockup?.style) lockup.style.display = 'none';
    const pane = dataState('error', {
      // R: the pane's own code is the specific failure code, not a generic
      // interruption label (the same code `data-startup-code` carries).
      code: startupFailure.code,
      headline: startupFailure.headline,
      fills: startupFailure.body,
      verb: backOnly ? { label: 'Back to menu' } : { label: 'Try again', onActivate: () => {
        if (failurePane !== pane) return;
        // B5: reopen the retained failed requirement under the live key, then
        // replay the launch — its owning wait re-runs under this same
        // requirement, reusing every still-current completion.
        const requirement = retainedFailedRequirement;
        retainedFailedRequirement = null;
        try {
          requirement?.retry?.({
            generation: state?.render?.admissionRunGeneration ?? null,
            arrival: state?.world?.currentSectorId ?? null,
            contextEpoch: state?.contextRestoreSeq ?? null,
          });
        } catch (_) { /* a fresh launch below still owns recovery */ }
        // B5: the replay token travels ON the retry event itself — the
        // renderer binds it to this event instance, never to ambient
        // shared state a later unrelated reset could borrow.
        bus.emit('game:retryStart', {
          source: 'startup-failure-overlay',
          replayToken: requirement?.snapshot?.()?.replayToken ?? null,
        });
      } },
    });
    pane.setAttribute('data-startup-failure', 'true');
    // styles/intro.css owns the plate, and hides everything else on the overlay while it is up.
    pane.classList.add('sf-launch-failed');
    pane.setAttribute('data-startup-stage', startupFailure.stage);
    if (startupFailure.stageLabel) pane.setAttribute('data-startup-stage-label', startupFailure.stageLabel);
    pane.setAttribute('data-startup-code', startupFailure.code);
    pane.setAttribute('data-startup-diagnostic', startupFailure.message);
    if (startupFailure.bytes) {
      pane.setAttribute('data-startup-bytes-used', String(startupFailure.bytes.used));
      pane.setAttribute('data-startup-bytes-requested', String(startupFailure.bytes.requested));
      pane.setAttribute('data-startup-bytes-limit', String(startupFailure.bytes.limit));
    }
    const gpu = state?.render?.gpu;
    if (gpu?.tier) pane.setAttribute('data-gpu-tier', String(gpu.tier));
    if (gpu?.renderer) pane.setAttribute('data-gpu-renderer', String(gpu.renderer));
    const qualityPreset = state?.settings?.video?.qualityPreset;
    if (qualityPreset) pane.setAttribute('data-quality-preset', String(qualityPreset));
    const actions = make('div', 'sf-state__actions');
    actions.appendChild(pane.sfStateVerb);
    const back = backOnly ? pane.sfStateVerb : make('button', 'sf-state__verb sf-state__verb--quiet', 'Back to menu');
    if (!backOnly) {
      back.type = 'button';
      actions.appendChild(back);
    }
    const body = pane.querySelector('.sf-state__body');
    body.appendChild(actions);
    body.appendChild(make('p', 'sf-launch-failed__ref', `For a report: ${startupFailure.code}`));
    back.setAttribute('data-sf-verb', 'back-to-menu');
    back.setAttribute('data-pad-back', '');
    back.addEventListener('click', () => {
      if (failurePane !== pane) return;
      // B5: Back explicitly releases this launch's retained interest.
      releaseRetainedRequirement('back');
      exitToMenu('startup-failure-overlay');
    });
    failurePane = pane;
    failureKeys?.addEventListener?.('keydown', onFailureKey, true);
    overlay.appendChild(pane);
    overlay.style.display = 'flex'; overlay.classList.remove('hidden');
    overlay.setAttribute('aria-busy', 'false');
    overlay.dataset.startupFailure = startupFailure.code;
    pane.sfStateVerb?.focus?.();
    return true;
  }
  // While the simulation worker has not answered, the card carries its own way out from the first
  // second: Retry restarts the load, Quit leaves (offered only where the shell can quit). The row
  // is a child of the overlay, so it shows and hides with the card; main.js clears it on ready.
  let workerEscape = null;
  function removeWorkerEscape() {
    try { workerEscape?.parentNode?.removeChild(workerEscape); } catch (_) { /* gone with the overlay */ }
    workerEscape = null;
  }
  function setWorkerWait(handlers) {
    removeWorkerEscape();
    if (disposed || !handlers || !document || typeof document.createElement !== 'function') return;
    const row = make('div', 'boot-escape');
    row.setAttribute('data-loading-escape', '');
    row.setAttribute('role', 'group');
    row.setAttribute('aria-label', 'Loading options');
    Object.assign(row.style || {}, {
      position: 'absolute', left: '50%', bottom: '24px', transform: 'translateX(-50%)', zIndex: '2',
      display: 'flex', gap: '12px',
    });
    const button = (verb, text, fn) => {
      const b = make('button', 'sf-state__verb sf-state__verb--quiet', text);
      b.type = 'button';
      b.setAttribute('data-sf-verb', verb);
      b.addEventListener('click', () => { try { fn?.(); } catch (_) { /* the shell owns its failure */ } });
      return b;
    };
    row.appendChild(button('loading-retry', 'Retry', handlers.onRetry));
    if (typeof handlers.onQuit === 'function') row.appendChild(button('loading-quit', 'Quit', handlers.onQuit));
    overlay.appendChild(row);
    workerEscape = row;
  }
  function resetForNewSession() {
    finishOpeningArmoryReview(false);
    if (clearStartupFailure()) dropRetainedRequirement('superseded');
  }
  const unsubs = [
    // A rebind or a quality change while a later load is on screen must reach the teaching card
    // before the veil lifts.
    bus.on('settings:changed', ({ section } = {}) => {
      if (section === 'controls' || section === 'gameplay' || section === 'video') paintFlightCard();
    }),
    bus.on('game:loadingProgress', (stage) => {
      // Progress owns the loading shell only until the committed flight handoff. A queued or
      // generation-less receipt landing afterward must not re-show the veil and cancel the
      // bounded first-flight reveal (which also owns the worker sim hold).
      if (state?.mode === 'flight' || openingArmoryReview?.mounted) return;
      if (!startupFailure && eventMatchesCurrentGeneration(stage)) {
        if (stage?.destination === 'Crucible') {
          newGamePending = true;
          // The ruleset name latched at game:new owns the slate; this later receipt must not
          // flatten a Gauntlet launch back to the route default.
          if (destinationRoute === null) setDestination('Crucible', 'Crucible');
          if (scene !== 'swarm') setScene('swarm');
        }
        show(stage, 'progress');
      }
    }),
    bus.on('run:draftResolved', ({ wave, reason } = {}) => {
      const review = openingArmoryReview;
      // Whatever closed the armory (skip, a pick, no legal offer, circuit overtime) the round goes on:
      // an armory that ended any way at all is the same launch as Keep current loadout.
      if (!review || !review.isCurrent() || state?.mode !== 'loading' || wave !== review.wave) return;
      // Re-cover the room in the same reply that closed the Armory. Main can now
      // run the full opening picture gate for the equipment actually installed.
      show({ id: 'authored-library', progress: .25 }, 'progress');
      finishOpeningArmoryReview(true);
    }),
    bus.on('run:ended', () => { endedRunWaiting = true; finishOpeningArmoryReview(false); }),
    bus.on('mode:changed', ({ mode } = {}) => {
      if (state?.mode != null && state.mode !== mode) return;
      if (mode !== 'flight') clearLaunchWave();
      if (mode === 'loading') {
        launchLoadingEdge = true;
        if (openingArmoryReview?.mounted) return;
        clearStartupFailure();
        show(activeStage || launchStage(), 'mode-changed');
      }
      else if (mode === 'flight') {
        if (newGamePending && !launchLoadingEdge) return;
        newGamePending = false;
        if (!startupFailure) { activeStage = null; hideAfterFirstFlightFrame(); }
      }
      else if (mode === 'menu') {
        finishOpeningArmoryReview(false);
        newGamePending = false;
        if (startupFailure) return;
        if (activeStage?.id?.startsWith('boot-')) return; // initial menu is revealed by main after init
        activeStage = null; hide({ completed: false });
        // Row 473: a cancelled or aborted load leaves no destination slate behind.
        resetDestination();
      }
    }),
    bus.on('game:startFailed', (payload = {}) => { launchLoadingEdge = true; showStartupFailure(payload); }),
    bus.on('game:new', resetForNewSession),
    bus.on('game:load', resetForNewSession),
    bus.on('game:exitToMenu', () => {
      releaseRequirement('exit-to-menu');
      clearLaunchWave();
      endedRunWaiting = false; againLaunch = false; launchLoadingEdge = true;
      finishOpeningArmoryReview(false);
      newGamePending = false;
      if (clearStartupFailure()) hide({ completed: false });
      resetDestination();
    }),
    bus.on('ui:screenLoadingDone', () => {
      if (activeStage?.id !== 'opening-screen' || startupFailure) return;
      activeStage = null;
      hide({ completed: true });
      resetDestination();
    }),
    bus.on('save:error', (payload = {}) => {
      // Tagged worker restores settle through gameStartRecovery, which owns
      // the token and emits game:startFailed once for the matching attempt.
      if (payload.continueAdmission != null) return;
      if (startupFailure || !eventMatchesCurrentGeneration(payload)) return;
      const loadingRoute = state?.mode === 'loading'
        || (activeStage && !activeStage.id?.startsWith('boot-'));
      if ((payload.reason === 'load_failed' || payload.reason === 'restore_busy') && loadingRoute && visible()) {
        const failure = {
          ...payload,
          code: payload.code || 'SAVE_LOAD_FAILED',
          stage: payload.stage || 'save-restore',
          error: payload.originalMessage ?? payload.error ?? payload.message,
          source: 'startup-save-error',
        };
        showStartupFailure(failure);
        bus.emit('game:startFailed', failure);
        return;
      }
      // An unrelated save receipt does not own an in-progress New Game admission. Hiding here
      // exposes the menu while the launch continues and can release its presentation hold.
      if (newGamePending && loadingRoute) return;
      // Save-write receipts can arrive while Continue owns the veil, even after its envelope is ready.
      const saveWriteFailed = payload.reason === 'settings_write_failed'
        || (payload.ok === false && typeof payload.autosave === 'boolean' && typeof payload.failure === 'string');
      if (destinationRoute === 'restore' && saveWriteFailed && visible()) return;
      hide({ completed: false });
    }),
    // Row 473 — the destination slate. These are its own door: `resetForNewSession` above is a
    // no-op on the normal path (it only clears a startup failure), so the slate needs its own
    // listeners. `destroy` drains this same array.
    bus.on('game:new', (opts = {}) => {
      againLaunch = endedRunWaiting && !!(opts && opts.crucibleLaunch);
      endedRunWaiting = false;
      newGamePending = true;
      if (state?.mode === 'flight' || state?.mode === 'paused') launchLoadingEdge = false;
      beginNewGame(opts && typeof opts === 'object' ? opts : {});
      // HITCH-HUNT-3: the picture is up on the press, in the same task as the click, not ~0.8 s
      // later when the worker's mirrored mode comes back. See launchStage().
      show(launchStage(), 'launch-press');
    }),
    bus.on('game:load', (payload = {}) => {
      newGamePending = false;
      beginRestore(payload && typeof payload === 'object' ? payload : {});
      // Continue is the same door: the save words are already true at the click.
      show(RESTORE_STAGE, 'launch-press');
    }),
    bus.on('save:envelopePrepared', (payload = {}) => { nameRestore(payload && typeof payload === 'object' ? payload : {}); }),
    // A restore that never rode game:load — an envelope import, an in-flight rollback, a lane
    // sync — emits no envelopePrepared, so without these two the slate kept whatever a previous
    // session latched while mode:changed re-showed the overlay. Re-arm the generic words at
    // restore start and, once the world has applied, name the sector it actually resumed at.
    bus.on('save:restoring', () => {
      if (!restoredNamed) setDestination('restore', RESTORE_DESTINATION);
    }),
    bus.on('save:loaded', () => {
      if (destinationRoute === 'restore' && !restoredNamed) {
        const name = sectorNameFromWorld(state && state.world && state.world.currentSectorId);
        if (name) setDestination('restore', `Continue · ${name}`);
      }
      restoredNamed = false;
    }),
    bus.on('game:scenePrepared', (payload = {}) => { refreshSceneDestination(payload && typeof payload === 'object' ? payload : {}); }),
    bus.on('sector:enter', (payload = {}) => { nameSectorFromEnter(payload && typeof payload === 'object' ? payload : {}); }),
  ];
  paintFlightCard();
  if (visible()) {
    // Do not replace boot-modules with restoring-save at the entry -> main handoff.
    startUpdates(); ring?.start(); const art = artwork(); art.start();
    art.updateProgress({ id: 'boot-state', progress: ring?.snapshot().shown || .14 });
  }
  return { show, hide, setWorkerWait, reviewOpeningArmory, destroy() {
    releaseRequirement('disposed');
    releaseRetainedRequirement('disposed');
    clearLaunchWave();
    finishOpeningArmoryReview(false);
    coverWorld(false);
    releaseHoldNow();
    if (disposed) return;
    for (const unsub of unsubs) if (typeof unsub === 'function') unsub();
    offLedger();
    document.removeEventListener?.('visibilitychange', onVisibility);
    resetStall(); stopUpdates(); stallWatch.stop(); readinessWaiters.delete(onReadinessInstalled); foregroundGauge?.dispose(); cancelRevealWait(); clearWork();
    detachPointer(); removeFailurePane(); removeWorkerEscape(); (terminalArt || NO_ART).destroy();
    try { if (flightCard && flightCard.parentNode) flightCard.parentNode.removeChild(flightCard); } catch (_) { /* overlay owns the card */ }
    flightCard = null; flightCardList = null; flightCardPainted = null;
    terminalArt = null; retainedCanvas = null; ring?.destroy(); disposed = true;
  } };
}
