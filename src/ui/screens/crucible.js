// The Crucible door (PQ-133 / CRU-018) and the run results surface.
//
// The door picks a hull and a seed and launches through the ordinary New Game route
// (src/ui/crucibleLaunch.js). The results surface explains how the run ended and offers the same
// seed again. Neither writes state.run, the phase, or a fitting.
//
// The door composes the shared ORRERY words, tiles, keys and stage selectors. Results tell the
// run's story through its score, consequences and build. The DOM uses `el` + appendChild so
// the results surface also mounts against the focused test document.

import { isTextEntryTarget } from '../../input/textEntry.js';
import { COMBAT_LAB_ARENAS, COMBAT_LAB_STARTER_PACKAGES } from '../../data/combatLabSetups.js';
import { FOUNDRY_LIGHT } from '../../data/lookMoods.js';
import { todayRankedRuns } from '../../chronicler/recordsWall.js';
import { SHIPS } from '../../data/ships.js';
import { WEAPONS } from '../../data/weapons.js';

import {
  CRUCIBLE_ARENA_ID,
  CRUCIBLE_DEFAULT_RULESET,
  buildCrucibleRetryRequest,
  buildSwarmAgainRequest,
  buildSwarmCourseRequest,
  crucibleHullChoices,
  crucibleHullSetupFor,
  crucibleSetupFor,
  crucibleStarterIdForSetup,
  freshSeed,
  lastCrucibleRuleset,
  lastCrucibleSetup,
  normalizeSeed,
  practiceLaunchFor,
  canChooseSwarmOpeningLesson,
  defaultSwarmStakeId,
  rememberSwarmStake,
  lastSwarmDoorPick,
  rememberSwarmDoorPick,
  swarmDoorGunFor,
  swarmDoorIsFirst,
  swarmOpeningGuns,
  swarmPlaySetup,
  swarmResumeSetup,
  SWARM_DEFAULT_HULL_ID,
} from '../crucibleLaunch.js';
import { hullPosterUrl } from '../hullPosters.js';
import { SWARM_ARENA_ART, swarmArenaArtUrl } from '../swarmArenaArt.js';
import {
  SWARM_STAKES,
  normalizeSwarmStake,
  swarmStakeFor,
  swarmStakePitch,
} from '../../data/swarmStakes.js';
import { SWARM_EVENT_BY_ID, SWARM_EVENT_TABLES } from '../../data/swarmEvents.js';
import {
  swarmArcadeSeedFor,
  swarmArenaIsUnlocked,
  applySwarmRoomFacts,
  SWARM_ROOM_EARN_LAW,
  swarmRoomEarnLine,
  SWARM_LADDER_ARENA_ORDER,
  swarmCheckpointPurseFor,
  swarmCheckpointStartWave,
  swarmLadderCheckpoint,
  swarmZoneChainTarget,
  swarmZoneFor,
  swarmZoneIndexFor,
} from '../../data/swarmLadder.js';
import { SPACE_LEVEL_ARENA_IDS } from '../../data/swarmSpaceLevels.js';
import { emptyHangar, hangarHullRackView } from '../../data/swarmHangar.js';
import {
  SWARM_THREATS,
  SWARM_THREAT_BY_ID,
  normalizeThreatIds,
  swarmThreatBountyMult,
} from '../../data/swarmThreats.js';
import { SWARM_CROSSOVER_CATALOG, adventureRigLead, swarmCrossoverEarned, swarmShopWindowEntries } from '../../data/swarmCrossover.js';
import { resolveAdventureRankRoute } from '../../data/pilotAdventure.js';
import { MODULES } from '../../data/modules.js';
import { STATION_BY_ID } from '../../data/sectors.js';
import { techDisplayName } from '../../data/tech.js';
import { SURVIVAL_UNLOCK_CATALOG, SURVIVAL_FIRST_EIGHT_UNLOCKS } from '../../data/survivalUnlocks.js';
import { createStationRow } from '../orrery/stopDial.js';
import { createCruciblePreparation, createSwarmPlayFront } from '../orrery/cruciblePreparation.js';
import { heldRankEntries } from '../pilotCards.js';
import { pickBuildName, SWARM_BUILD_NAMES } from '../../data/swarmRanks.js';
import { encodeSwarmCourse, decodeSwarmCourse } from '../../data/swarmQuickStart.js';
import { queueSwarmRetryCounter } from '../swarmTeaching.js';
import { masteryFeatById } from '../../data/achievements.js';
import { swarmDoorExotic, swarmDoorSheetForStarterId, swarmDoorStarterCards } from '../swarmDoorTraits.js';
import { reducedMotion as orreryMotionReduced } from '../orrery/motion.js';
import { cabinetDailySnapshot, createCabinetAttract, createCabinetEntryBand, renderCabinetBoard } from '../swarmCabinet.js';
import { SWARM_CABINET_ATTRACT_TAPE } from '../swarmCabinetAttractTape.js';
import { injectOrreryScreens } from '../orrery/screenLayouts.js';
import { injectCrucibleDoorLayouts } from '../orrery/crucible-doorLayouts.js';
import { createDeathDial, initials as deathDialInitials } from '../orrery/deathDial.js';
import { injectCrucibleResultsLayouts, injectRunOverLayouts, RUN_OVER_LIFT_SRC } from '../orrery/crucibleResultsLayouts.js';
import { injectRunOverSheetLayouts } from '../orrery/runOverSheetLayouts.js';
import { isPhone, mountPlace, seatPlace } from '../placeBackdrop.js';
import { PILOT_BRANCHES, PILOT_EVOLUTIONS } from '../../data/pilotTree.js';
import {
  buildCodeFor,
  buildNameFor,
  trickCountRows,
} from '../../systems/survivalResults.js';
import { ensureStuntCallout, releaseStuntCallout } from '../stuntCallout.js';
// FB-086: the killReplay ring import retired with the ring's results words — the killcam tape
// is the one results replay.
import {
  clearKillcamTape,
  killcamPlaybackTime,
  killcamStageRequestFor,
  playRelayTape,
  skipKillcamPlayback,
  takeKillcamTape,
} from '../../sim/killcamTape.js';
import {
  SWARM_DRAFT_EVERY,
  SWARM_REFIT_EVERY,
  SWARM_RULESET,
  SWARM_WAVE_MAX,
  isSwarmBossWave,
} from '../../data/swarmMode.js';
import { survivalArenaById } from '../../data/survivalArenas.js';
import { SURVIVAL_RUN_WAVE_COUNT, BLOCK_RULESET } from '../../systems/survivalRun.js';
import { CIRCUIT_TOTAL_ROUNDS } from '../../systems/survivalCircuit.js';
import { decorateEntityNode, entityLabel, entitySpanHtml } from '../entityResolver.js';
import { dpIcon } from '../deckplate/icons.js';
import {
  ghostRaceOffer,
  lastGhostRowByHash,
  loadCrucibleMeta, saveCrucibleMeta, pinSwarmRank,
  swarmResumeFor,
  weeklyMutatorForNow,
  bestLineRows,
  normalizeBestLine,
  OVERCONFIDENCE_STREAK_AT,
  roundProgress,
  buyCrucibleHangarHull,
  crucibleSwarmDepthView,
  SWARM_CHALLENGE_DAILY_WAVES,
  SWARM_CHALLENGE_DAILY_BOUNTY,
  SWARM_CHALLENGE_WEEKLY_WAVES,
  SWARM_CHALLENGE_WEEKLY_BOUNTY,
  overconfidenceStreak,
  runWhatKilledYouOffer,
  grudgeLedgerFor,
  caseFilesFor,
  trickBookFor,
} from '../../systems/survivalRecords.js';
import {
  applyRunShareCode,
  copyShareText,
  doorRunShareCode,
  ghostShareForRun,
  importGhostShareText,
  runShareCodeForRun,
  requestSharedCrucibleRun,
  runShareSummary,
  runCardModel,
  runCardSvg,
  runCardHref,
  shareTextHref,
} from './shareCode.js';
import {
  buildSandboxLaunchConfig,
  emitSandboxEmbarkSpeculation,
  requestSandboxGame,
  SCENARIO_PRESETS,
} from '../sandbox/sandboxSetup.js';
import { ensurePhysicsLabRoute, notePracticeLaunch } from './crucibleLabControls.js';
import { SURVIVAL_MUTATOR_BY_ID, SURVIVAL_TRIAL_BY_RULESET, POWERED_CONVEYOR_RULESET } from '../../data/survivalMutators.js';
import {
  availableOptions,
  isStarterAvailable,
  meetsUnlockCondition,
  starterUnlockEntry,
} from '../../systems/survivalUnlocks.js';
import { compileAttackSpec } from '../../combat/attackSpec.js';
import { STUNT_RULE_REVISIONS, recordSimulationAssistProfile } from '../../combat/stuntRunRules.js';
import { normalizeGameSpeed } from '../../core/timeEffects.js';
import { causalKindsFromSpec } from '../../systems/adventureMigration.js';
import { comboSummary } from '../../systems/stuntCombo.js';
import { el, settle, stamp, cue } from '../kit/index.js';
import { renderResultsSheet, resultsSheetModel } from './resultsSheet.js';
import { counted, pluralWord } from '../numberFormat.js';
import { KILN_WAGERS } from '../../data/swarmCourseCast.js';
import { pickWords } from '../controlPrompts.js';
import { runOverLine, PRACTICE_RUN_NOTE } from '../../data/barks.js';
import { createBrandMark } from '../brandMark.js';
import { requestUiFrame, onUiFrame } from '../uiFrameClock.js';


function kitUrl(rel) {
  try { return new URL('../../../assets/ui/kit/' + rel, import.meta.url).href; }
  catch { return 'assets/ui/kit/' + rel; }
}
function forcedColorsActive() {
  return typeof matchMedia === 'function' && matchMedia('(forced-colors: active)').matches;
}
/** True when focus sits on a control whose native Enter means something else (a pick, More, a link). */
export function isOtherEnterControl(node) {
  if (!node || typeof node !== 'object') return false;
  if (typeof document !== 'undefined' && (node === document.body || node === document.documentElement)) return false;
  const tag = String(node.tagName || '').toUpperCase();
  if (tag === 'BUTTON' || tag === 'A' || tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return true;
  if (node.isContentEditable) return true;
  const role = typeof node.getAttribute === 'function' ? node.getAttribute('role') : null;
  return role === 'button' || role === 'radio' || role === 'option' || role === 'link';
}
// Materials (sprite borders, fills) are the deckplate sheet's, bridged from the fh-* classes; a pin
// that set them inline would outrank the sheet. Forced colours keeps every pin (the system palette).
const DP_MATERIAL_PROP = /^(border-image|border-style$|border-width$|background)/;
function pin(node, props) {
  if (!node || !node.style || typeof node.style.setProperty !== 'function') return node;
  const materialsToBridge = !forcedColorsActive();
  for (const name of Object.keys(props)) {
    if (materialsToBridge && DP_MATERIAL_PROP.test(name)) continue;
    node.style.setProperty(name, props[name], 'important');
  }
  return node;
}
// ORRERY (design/frontend/ORRERY.md §6 Crucible): the paint helpers only mark nodes for the
// composition sheet (src/ui/orrery/screenLayouts.js, .orr-crucible) and pin nothing; ids, hooks,
// aria and handlers are untouched. The pre-ORRERY inline-pin branches are gone.
const mark = (node, ...cls) => { if (node && node.classList && typeof node.classList.add === 'function') node.classList.add(...cls); return node; };
function paintMarking(node) {
  if (!node) return node;
  return mark(node, 'fh-title', 'orr-mark');
}
function paintLegend(node, lit = false) {
  if (!node) return node;
  if (typeof node.setAttribute === 'function' && !node.getAttribute('data-fh-lit')) node.setAttribute('data-fh-lit', lit ? 'on' : 'off');
  return mark(node, 'fh-legend', 'orr-legend');
}
function paintWindow(node) {
  if (!node) return node;
  return mark(node, 'fh-window', 'orr-window');
}
function paintInput(input) {
  if (!input) return input;
  return mark(input, 'fh-input', 'orr-input');
}
function paintKey(button, kind = 'legend') {
  if (!button) return button;
  mark(button, 'k-word', 'orr-key', 'orr-key--' + kind); button._fhSync = () => {}; return button;
}
function paintTile(button, selected) {
  if (!button) return button;
  return mark(button, 'fh-tile', 'orr-tile');
}
function escapeHtml(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
function choiceTile(label, className, artSrc, iconName) {
  const button = el('button', 'fh-tile ' + className);
  button.type = 'button';
  const art = el('span', 'fh-tile-art');
  if (iconName) {
    // Inline, not <img>: kit SVGs are currentColor, and an external image paints black
    // on the glass — a blank square. Forced colours keeps inline SVG.
    const markup = dpIcon(iconName, 48, { className: 'sf-crd-glyph' });
    if (markup && typeof art.insertAdjacentHTML === 'function') art.insertAdjacentHTML('beforeend', markup);
  } else if (artSrc) {
    const img = el('img');
    img.src = artSrc;
    img.alt = '';
    if (typeof img.setAttribute === 'function') img.setAttribute('aria-hidden', 'true');
    pin(img, { width: 'calc(48px * var(--k-s, 1))', height: 'calc(48px * var(--k-s, 1))', 'object-fit': 'contain' });
    art.appendChild(img);
  }
  button.appendChild(art);
  button.appendChild(el('span', 'fh-tile-legend', label));
  paintTile(button, false);
  return button;
}
function syncChoice(button, on) {
  if (!button || typeof button.setAttribute !== 'function') return;
  button.setAttribute('aria-pressed', String(on));
  button.setAttribute('aria-selected', String(on));
  button.setAttribute('aria-checked', String(on));
  paintTile(button, on);
}

const MODE_TILE = Object.freeze({
  swarm: 'assets/tiles/tile.mode.swarm.png',
  // The bounded block — and the Boss Circuit, which has no tile of its own — play the same
  // authored Foundry material; this tile is their face. No new art for a ruleset.
  [BLOCK_RULESET]: 'assets/tiles/tile.mode.gauntlet.png',
});
const HULL_ICON = Object.freeze({
  web_weaver: 'line',
  ricochet_runner: 'boost',
  energy_baseline: 'energy',
  kinetic_baseline: 'weapon',
  physics_toolkit: 'well',
  massline_rig: 'tow',
  hornet_fast_clumsy: 'drive',
  hornet_nimble_slow: 'brake',
});
export const ARENA_TILE = Object.freeze({
  helios_core: 'assets/tiles/tile.arena.ricochet-foundry.png',
  lagrange_crucible: 'assets/tiles/tile.arena.lagrange-crucible.png',
  cryo_drift: 'assets/tiles/tile.arena.cryo-drift.png',
});

// Each arena card names the room's law AND its signature events — the signature names come
// off the swarm event table itself so the card never advertises a trick that cannot fire.
const signatureLine = (arenaId) =>
  ((SWARM_EVENT_TABLES[arenaId] || []).map((id) => SWARM_EVENT_BY_ID[id] && SWARM_EVENT_BY_ID[id].name)
    .filter(Boolean).join(' · '));
/**
 * THE PUBLIC DOORS. The Swarm door offers exactly the three finished rooms — the Foundry
 * plus the two authored space levels — each with its own law on its card. Rooms that are
 * not finished get no card and no tile here.
 */
export const ARENA_DESCRIPTIONS = Object.freeze({
  helios_core: Object.freeze(['Madame Kiln’s Foundry', 'Hard banks, tight gaps and moving machinery. Turn pursuit into a pile-up.', signatureLine('helios_core')]),
  lagrange_crucible: Object.freeze(['Lagrange Rift', 'A collapsed core and a burning planet pull the fight around the room. Sling round the core, throw enemies into its throat, and raid the vault on the far side.', signatureLine('lagrange_crucible')]),
  cryo_drift: Object.freeze(['Cryo Graveyard', 'Three heated hulks stand in a frozen channel. Bowl boulders down the ice, whip the spires, and knock frozen hulls into the reactor plume.', signatureLine('cryo_drift')]),
});

/**
 * The room earn law (swarmLadder SWARM_ROOM_EARN_LAW), minus the door's ruleset
 * bookkeeping. A room with no earn law is a side room — never locked by a climb it does
 * not belong to — so the lock copy can never promise an unlock that cannot be earned.
 */
export function crucibleArenaLadderLocked(ladder, arenaId) {
  return !!SWARM_ROOM_EARN_LAW[arenaId]
    && !swarmArenaIsUnlocked(ladder, arenaId);
}

// The door's room list is derived from one array — the Foundry id plus
// SPACE_LEVEL_ARENA_IDS — never retyped, and no flag reopens a room the door does not
// offer. A remembered pick or a pasted run code naming another room falls back to the
// Foundry at the door (see syncArena / the front's playArenaOpen).
export const CRUCIBLE_DOOR_ARENA_IDS = Object.freeze([CRUCIBLE_ARENA_ID, ...SPACE_LEVEL_ARENA_IDS]);

export function crucibleDoorArenaIds(arenas = COMBAT_LAB_ARENAS) {
  const offered = new Set((arenas || [])
    .map((entry) => (typeof entry === 'string' ? entry : entry && entry.id))
    .filter(Boolean));
  return CRUCIBLE_DOOR_ARENA_IDS.filter((id) => offered.has(id) && ARENA_DESCRIPTIONS[id]);
}

/** A kit word (`button.k-word`). The caller appends it. */
function word(label, className) {
  const button = el('button', 'k-word' + (className ? ' ' + className : ''), label);
  button.type = 'button';
  return button;
}

/** A kit hero block built without `append` (the results test's fake document has appendChild only). */
function heroBlock(number, text, className) {
  const block = el('div', 'k-hero' + (className ? ' ' + className : ''));
  block.appendChild(el('div', 'k-hero__n', number));
  if (text) block.appendChild(el('div', 'k-hero__w', text));
  return block;
}

/** A static kit row: a name (with an optional sub line) and a number. */
function staticRow(name, value, { sub = '', valueClass = '', className = '' } = {}) {
  const row = el('li', 'k-row k-row--static' + (className ? ' ' + className : ''));
  const left = el('div');
  left.appendChild(el('span', 'k-row__name', name));
  if (sub) left.appendChild(el('div', 'k-row__sub', sub));
  row.appendChild(left);
  row.appendChild(el('span', 'k-row__num' + (valueClass ? ' ' + valueClass : ''), value));
  return row;
}

/** Guarded kit motion: the unit tests mount these screens under a fake document with no frame clock. */
function canAnimate() {
  return typeof requestAnimationFrame === 'function' && typeof document !== 'undefined'
    && typeof document.createElement === 'function' && typeof HTMLElement === 'function';
}

function hullBlurb(starter) {
  if (starter.blurb) return starter.blurb;
  const count = Array.isArray(starter.loadout) ? starter.loadout.length : 0;
  return `${starter.hullId.replace(/^ship_/, '')} · ${counted(count, 'hardpoint', 'hardpoints')} fitted`;
}

// `freshSeed` lives in crucibleLaunch.js — the Crucible door's Launch uses the same roll the
// retry path does, so the two entries can never drift on what "a new run" means.

function arenaName() {
  const arena = survivalArenaById(CRUCIBLE_ARENA_ID);
  return arena && arena.label ? arena.label : CRUCIBLE_ARENA_ID;
}

/* --- THE RECORD BAND ------------------------------------------------------------------------
   The Crucible's answer to "why come back". The map's phase-10 exit gate asks for reasons to
   replay beyond raw score AND for a fresh account to stay competitive, and those two pull against
   each other unless the reward is possibility rather than power. Every unlock in the catalog is
   zero on all seven power axes, so this band shows the SHAPE of what is still closed and the exact
   condition that opens it. A returning player gets more ways to play and not one point of damage.
   ------------------------------------------------------------------------------------------- */

/**
 * Phrase the earn condition as the thing the player would go and do.
 *
 * Every kind the catalog actually uses gets a real sentence. The generic fallback exists only so a
 * kind added later still renders something, and a test fails if a live kind ever reaches it — a
 * player reading "pick and waves 10" has been told nothing.
 *
 * Note the two different keys: pick_and_waves carries minWaves, the rest carry min. Reading only
 * `min` printed "clear wave 0" for four of the five starters.
 */
export function unlockConditionText(entry) {
  if (!entry) return '';
  if (entry.defaultUnlocked) return 'open from the start';
  const earn = entry.earn;
  if (!earn || typeof earn !== 'object') return 'condition not yet set';
  const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
  switch (earn.kind) {
    case 'finished_run': return 'finish a run — one new thing opens after each run';
    case 'pick_and_waves': {
      const waves = num(earn.minWaves != null ? earn.minWaves : earn.min);
      return earn.verb ? `run ${earn.verb} to wave ${waves}` : `run it to wave ${waves}`;
    }
    case 'waves_cleared': return `clear wave ${num(earn.min)}`;
    case 'deepest_wave': return `reach wave ${num(earn.min)}`;
    case 'authored_victory': return 'win the authored run';
    case 'victory_and_physics_pick': return 'win with a physics verb';
    default: return `${String(earn.kind).replace(/_/g, ' ')} ${num(earn.min)}`;
  }
}

/** One row per catalog entry: is it open, and if not, what opens it. Stable, catalog-ordered. */
export function unlockLadderRows(profile) {
  const owned = (profile && profile.unlocks) || {};
  const stats = (profile && profile.records) || null;
  return SURVIVAL_UNLOCK_CATALOG.map((entry) => {
    let open = !!entry.defaultUnlocked || !!owned[entry.id];
    if (!open && stats) {
      // Ask the systems layer rather than re-deriving the rule here; a second copy would drift.
      try { open = !!meetsUnlockCondition(entry, profile); } catch { open = false; }
    }
    return {
      id: entry.id,
      kind: entry.kind,
      label: entry.label,
      blurb: entry.blurb,
      open,
      condition: open ? '' : unlockConditionText(entry),
    };
  });
}

/**
 * The door's reason for one more run, as quiet lines (max two): your best round and the next
 * thing you unlock, then a banked checkpoint. Pure over the landed seams only — the ladder
 * record's `bestWave`/`checkpoint` and the unlock catalog's open flags. The next unlock is the
 * lowest round threshold (`earn.min`) still shut; when several rows open at that round, the mode
 * names the chase. Rows with no round threshold follow, worded by `unlockConditionText`.
 */
export function doorGoalLines(profile, ladder) {
  const lad = ladder && typeof ladder === 'object' && !Array.isArray(ladder) ? ladder
    : (profile && profile.ladder && typeof profile.ladder === 'object' && !Array.isArray(profile.ladder)
      ? profile.ladder : null);
  const arenas = lad && lad.arenas && typeof lad.arenas === 'object' && !Array.isArray(lad.arenas)
    ? lad.arenas : {};
  let bestWave = 0;
  let checkpoint = 0;
  for (const rec of Object.values(arenas)) {
    if (!rec || typeof rec !== 'object') continue;
    if (Number.isInteger(rec.bestWave) && rec.bestWave > bestWave) bestWave = rec.bestWave;
    checkpoint = Math.max(checkpoint, swarmLadderCheckpoint(rec));
  }
  const openById = new Map(unlockLadderRows(profile).map((row) => [row.id, row.open]));
  // The between-runs queue is the chase while any of it is shut: the earliest unowned
  // first-eight row opens after the next finished run, ahead of every round threshold.
  let next = null;
  for (const id of SURVIVAL_FIRST_EIGHT_UNLOCKS) {
    if (openById.get(id)) continue;
    const entry = SURVIVAL_UNLOCK_CATALOG.find((row) => row.id === id);
    if (entry) { next = { entry, threshold: Number.POSITIVE_INFINITY, queue: true }; break; }
  }
  if (!next) {
    SURVIVAL_UNLOCK_CATALOG.forEach((entry) => {
      if (openById.get(entry.id)) return;
      const earn = entry.earn && typeof entry.earn === 'object' ? entry.earn : {};
      const threshold = Number.isInteger(earn.min) ? earn.min : Number.POSITIVE_INFINITY;
      if (!next || threshold < next.threshold) {
        next = { entry, threshold, queue: false };
      }
    });
  }
  const lines = [];
  if (next) {
    const chase = next.queue
      ? `${next.entry.label} opens after your next finished run`
      : Number.isFinite(next.threshold)
        ? `Round ${next.threshold} opens ${next.entry.label}`
        : `${next.entry.label} opens — ${unlockConditionText(next.entry)}`;
    lines.push(bestWave > 0 ? `Best round ${bestWave} — ${chase}` : chase);
  } else if (bestWave > 0) {
    lines.push(`Best round ${bestWave}`);
  }
  if (checkpoint > 0) {
    lines.push(`Checkpoint banked — Round ${swarmCheckpointStartWave(checkpoint)} is open`);
  }
  return lines.slice(0, 2);
}

/** The lifetime figures, each keeping its own word. */
export function lifetimeFigures(profile) {
  const life = (profile && profile.records && profile.records.lifetime) || {};
  const n = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
  return [
    { key: 'runs', label: 'Runs', value: n(life.runs) },
    { key: 'victories', label: 'Won', value: n(life.victories) },
    // C01-03 — the deep course's own record, beside the wins and the fastest win: the best
    // round a run ever reached, win-banked continues included.
    { key: 'deepestWave', label: 'Deepest round', value: n(life.deepestWave) },
    { key: 'bestWinTimeS', label: 'Best win', value: n(life.bestWinTimeS) },
    { key: 'bestScore', label: 'Best score', value: n(life.bestScore) },
    { key: 'bestKills', label: 'Best kills', value: n(life.bestKills) },
  ];
}

/** Today's daily board row as the band shows it. Missing row → null (the band omits it). */
export function todayBoardFigures(profile, dateKey) {
  const daily = profile && profile.daily && typeof profile.daily === 'object' ? profile.daily : null;
  const byDate = daily && daily.byDate && typeof daily.byDate === 'object' ? daily.byDate : null;
  const row = byDate && dateKey ? byDate[dateKey] : null;
  if (!row || typeof row !== 'object') return null;
  const n = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
  return {
    label: 'Today',
    score: n(row.bestScore),
    wave: n(row.deepestWave),
  };
}

const OUTCOME_WORD = Object.freeze({ victory: 'WON', defeat: 'LOST', aborted: 'LEFT' });

export function renderTodayBoard(profile, dateKey) {
  const board = el('section', 'sf-crd-today');
  board.setAttribute('aria-label', "Today's local daily board");
  board.appendChild(el('p', 'k-caps', `Today · ${dateKey} · local daily runs`));
  const ranked = todayRankedRuns(profile, dateKey);
  if (!ranked.length) board.appendChild(el('p', 'k-sentence', 'No daily result yet. Fly Today’s challenge to put a run on this board.'));
  const list = el('ol', 'k-rows');
  for (const run of ranked) list.appendChild(el('li', 'k-row k-row--static',
    `${run.rank}. ${run.score} points · wave ${run.wave} · seed ${run.seed}`));
  board.appendChild(list); return board;
}

/** The most recent runs, newest first. History is stored oldest→newest (settleCrucibleRun
 *  appends); the door reads the tail. Never re-sorted by score — the order is the record. */
export function recentRunRows(profile, limit = 5) {
  const hist = (profile && Array.isArray(profile.history)) ? profile.history : [];
  return hist.slice(-Math.max(0, limit)).reverse().map((run) => ({
    outcome: OUTCOME_WORD[run && run.outcome] || String((run && run.outcome) || '—').toUpperCase(),
    wave: Number(run && run.wave) || 0,
    score: Number(run && run.score) || 0,
    arena: (run && run.arenaId) || '',
  }));
}

/** The full run log behind the five-row teaser — every recorded run, newest first, with the
 *  context the results-history surface exists to show: where, how far, and what it was. */
export function historyRunRows(profile) {
  const hist = (profile && Array.isArray(profile.history)) ? profile.history : [];
  return hist.slice().reverse().map((run) => {
    const mutators = Array.isArray(run && run.mutators) ? run.mutators.length : 0;
    const ruleset = String((run && run.ruleset) || '').trim();
    // A folded Gauntlet row reads as what it now launches: Swarm, the one course.
    const shownRuleset = ruleset === 'scored' ? SWARM_RULESET : ruleset;
    const context = [
      run && run.arenaId ? String(run.arenaId).replace(/^arena_/, '').replace(/_/g, ' ') : '',
      shownRuleset ? shownRuleset.replace(/_/g, ' ') : '',
      run && run.trialId ? 'trial' : '',
      mutators > 0 ? `${counted(mutators, 'mutator', 'mutators')}` : '',
      run && run.dailyDateKey ? 'daily' : '',
      run && run.ghostHash ? 'ghost on file' : '',
      run && run.bestLineId ? 'best line' : '',
    ].filter(Boolean).join(' · ');
    const distance = Number(run && run.deepestWave) > Number(run && run.wave)
      ? `${run.wave}/${run.deepestWave}` : `${run.wave}`;
    const tally = [
      Number.isInteger(run && run.kills) && run.kills > 0 ? `${run.kills} kills` : '',
      Number.isInteger(run && run.wavesCleared) && run.wavesCleared > 0 ? `${run.wavesCleared} cleared` : '',
      Number.isInteger(run && run.credits) && run.credits > 0 ? `${run.credits} Scrap` : '',
    ].filter(Boolean).join(' · ');
    return {
      outcome: OUTCOME_WORD[run && run.outcome] || String((run && run.outcome) || '—').toUpperCase(),
      wave: Number(run && run.wave) || 0,
      distance,
      score: Number(run && run.score) || 0,
      context,
      tally,
    };
  });
}

/**
 * The record's figures for the door's corner: today's board when it exists, then the lifetime
 * figures, each a small hero (number over word).
 */
function renderRecordCorner(profile, dateKey) {
  const corner = el('aside', 'k-corner sf-crd-rec');
  corner.setAttribute('aria-label', 'Your record');
  const today = todayBoardFigures(profile, dateKey);
  if (today) {
    corner.appendChild(heroBlock(String(today.score), 'today · score', 'sf-crd-fig'));
    corner.appendChild(heroBlock(String(today.wave), 'today · wave', 'sf-crd-fig'));
  }
  const ranked = todayRankedRuns(profile, dateKey);
  if (ranked.length) {
    const board = el('ol', 'k-rows');
    board.setAttribute('aria-label', "Today's local daily board");
    for (const run of ranked) board.appendChild(el('li', 'k-row k-row--static',
      `${run.rank}. ${run.score} points · wave ${run.wave} · seed ${run.seed}`));
    corner.appendChild(board);
  }
  for (const f of lifetimeFigures(profile)) {
    corner.appendChild(heroBlock(String(f.value), f.label.toLowerCase(), 'sf-crd-fig'));
  }
  return corner;
}

/**
 * The unlock ladder and the recent runs, as kit rows under the three settings. Closed first — the
 * band exists to show what is still ahead, so the answer sits at the top.
 */
function renderRecordRows(profile, hooks = {}) {
  const band = el('div', 'sf-crd-rec__rows');
  const bests = Object.values(profile?.records?.byKey || {}).filter(row => row.bestResult?.recordRules?.complete).slice(-5);
  if (bests.length) {
    band.appendChild(el('p', 'k-caps', 'Survival records'));
    const records = el('ul', 'k-rows');
    for (const row of bests) {
      const best = row.bestResult, progress = roundProgress(best);
      const fraction = progress.roundThreatBudget != null && progress.roundThreatResolved != null
        ? `${Math.floor(progress.roundThreatResolved / progress.roundThreatBudget * 100)}% resolved` : 'progress unknown';
      records.appendChild(staticRow(`${best.recordRules?.mode || 'Unclassified'} · ${best.arenaId || 'arena unknown'}`,
        `Round ${progress.highestRoundEntered ?? '?'} · ${fraction} · ${best.score} points`,
        { sub: `Last cleared ${progress.lastRoundCleared ?? '?'} · ${progress.remainingEnemies ?? '?'} enemies remain${row.tieCount > 1 ? ` · ${row.tieCount} tied runs` : ''}` }));
    }
    band.appendChild(records);
  }
  for (const line of bestLineRows(profile)) band.appendChild(renderBestLineReview(line, hooks));
  const rows = unlockLadderRows(profile);
  const openCount = rows.filter((r) => r.open).length;
  // The heading and the figure must count the same thing. "Still to open" beside "1 / 14" read as
  // one-of-fourteen-remaining when it meant one-of-fourteen-open — the label and the number were
  // describing opposite sets.
  band.appendChild(el('p', 'k-caps', `Unlocks · ${openCount} of ${rows.length} open`));
  const ladder = el('ul', 'k-rows sf-crd-ladder');
  ladder.setAttribute('role', 'list');
  const ordered = [...rows.filter((r) => !r.open), ...rows.filter((r) => r.open)];
  for (const r of ordered) {
    // A glyph, not colour alone: forced-colors and colour-blind readers get the same answer.
    const row = staticRow(`${r.open ? '+' : '·'} ${r.label}`, r.open ? 'open' : r.condition, {
      sub: r.blurb || '',
      valueClass: 'k-t-fine ' + (r.open ? 'k-38' : 'k-62'),
      className: `sf-crd-lock ${r.open ? 'is-open' : 'is-shut'}`,
    });
    row.setAttribute('role', 'listitem');
    row.setAttribute('aria-label', `${r.label}. ${r.open ? 'Open.' : 'Closed — ' + r.condition + '.'}`);
    ladder.appendChild(row);
  }
  band.appendChild(ladder);

  const runs = recentRunRows(profile);
  band.appendChild(el('p', 'k-caps', 'Recent runs'));
  if (runs.length) {
    const list = el('ul', 'k-rows sf-crd-runs');
    for (const r of runs) {
      list.appendChild(staticRow(`${r.outcome.toLowerCase()} · wave ${r.wave}`, String(r.score), { className: 'sf-crd-run' }));
    }
    band.appendChild(list);
  } else {
    band.appendChild(el('p', 'k-sentence sf-crd-none', 'No runs recorded yet. The first one starts the record.'));
  }

  // The run log: the dedicated results-history surface behind the five-row teaser. Every recorded
  // run, newest first — outcome, arena, ruleset terms, distance, tally. Closed until asked; the
  // door's job stays starting a run.
  const log = historyRunRows(profile);
  if (log.length) {
    const drawer = el('details', 'sf-crd-log');
    const summary = el('summary', 'k-t-fine fh-legend', `Run log · ${counted(log.length, 'run', 'runs')} recorded`);
    paintLegend(summary, false);
    drawer.appendChild(summary);
    const list = el('ul', 'k-rows sf-crd-log__list');
    list.setAttribute('role', 'list');
    for (const r of log) {
      const row = staticRow(
        `${r.outcome.toLowerCase()} · wave ${r.distance}`,
        String(r.score),
        { sub: [r.context, r.tally].filter(Boolean).join(' · '), className: 'sf-crd-log__row' },
      );
      row.setAttribute('role', 'listitem');
      row.setAttribute('aria-label',
        `${r.outcome === 'WON' ? 'Won' : r.outcome === 'LOST' ? 'Lost' : 'Left'} at wave ${r.distance}, `
        + `${r.score} points${r.context ? ` — ${r.context}` : ''}${r.tally ? ` — ${r.tally}` : ''}.`);
      list.appendChild(row);
    }
    drawer.appendChild(list);
    band.appendChild(drawer);
  }
  return band;
}

/**
 * The one ruleset behind the door: Swarm, the single thirty-round course in the three rooms.
 * It is the fast game — the room never empties, the wave rolls on a kill count, and only the
 * Bench every tenth round stops for an upgrade. Daily and Ghost ride beside it as their own
 * controls, not as second courses.
 */
export const CRUCIBLE_MODE_CARDS = Object.freeze([
  {
    ruleset: SWARM_RULESET,
    label: 'Swarm',
    verb: 'Launch Swarm',
    blurb: 'Madame Kiln presents: thirty rounds, no refunds.',
    sub: 'Kills pay Scrap. Every level, a card.',
  },
]);

export const DAILY_CARD = Object.freeze({
  label: 'Daily',
  verb: 'Play today',
  blurb: 'The same seed for everyone, today.',
  sub: `Your score goes on the daily board. Clear ${SWARM_CHALLENGE_DAILY_WAVES} rounds for a one-time ${SWARM_CHALLENGE_DAILY_BOUNTY} cr bonus.`,
});

export const GHOST_CARD = Object.freeze({
  label: 'Ghost',
  blurbOn: 'Race the last recorded hull for this seed.',
  blurbOff: 'No ghost for this seed yet.',
});

/** What a run is, in the front's own words (04_SWARM.md §1-2). */
export const SWARM_FRONT_PITCH = 'Thirty rounds. One Rope. No refunds.';

/** The ship's weight in one line: what the Line does in a light hull and in a heavy one. */
export function swarmHullLine(ship) {
  const mass = ship && Number.isFinite(ship.mass) ? ship.mass : 0;
  if (mass < 40) return 'Light and quick. On the Line, you swing around what you catch.';
  if (mass < 120) return 'Middleweight. Swings light ships, tows heavy ones.';
  return 'Heavy and slow. On the Line, you drag whatever you catch.';
}

function weeklyDoorCard() {
  const id = weeklyMutatorForNow();
  const def = id ? SURVIVAL_MUTATOR_BY_ID[id] : null;
  const name = def && def.label ? def.label : 'Weekly';
  const blurb = def && def.blurb ? def.blurb : 'This week\'s twist is locked to UTC.';
  return {
    id,
    label: 'Weekly',
    name,
    blurb: `${name}. ${blurb}`,
    sub: `${name}. ${blurb} Locked for this UTC week. Your Adventure save stays separate.`,
    // Only the Swarm ruleset pays it (challengePayoutFor), so only the Swarm card may promise it.
    bonus: `Clear ${SWARM_CHALLENGE_WEEKLY_WAVES} rounds for a one-time ${SWARM_CHALLENGE_WEEKLY_BOUNTY} cr bonus.`,
  };
}

/** Run Over stands on the service lift; the Swarm door fetches it once, so the first death never
 *  waits on the picture (boot never pays for it: only a pilot at the Swarm door does). */
let runOverLiftWarm = null;
function warmRunOverLift() {
  if (runOverLiftWarm || typeof Image !== 'function') return;
  try {
    runOverLiftWarm = new Image();
    runOverLiftWarm.decoding = 'async';
    runOverLiftWarm.src = RUN_OVER_LIFT_SRC;
  } catch { /* decoration */ }
}

export const crucibleScreen = {
  id: 'crucible',

  // The foundry running hot behind the door (design/frontend/direction/approved/frames/
  // frame-crucible-door.png). ScreenManager turns this into state.ui.stageRequest while the door is
  // on top, and owns this root's data-k-ready with it — the door is ready when the arena is lit.
  stage: { scene: 'arena-foundry' },

  mount(rootEl, ctx) {
    this._embarkSpecActive = false;
    warmRunOverLift();
    const door = this;
    let enterButton = null;
    let preparation = null;
    let syncTrainingChoice = () => {};
    // syncMode also runs before the foot row mounts.
    let paintResumeFoot = () => {};
    ensurePhysicsLabRoute(ctx);
    // PQ-146 Phase 3: the Crucible play view's trick callouts mount with the door — this screen
    // family owns the layer (its own fixed overlay in src/ui/stuntCallout.js); the flight HUD is
    // never touched. The layer gates itself to a live survival run and stays hidden otherwise.
    try { ensureStuntCallout(ctx); } catch { /* presentation must never block the door */ }
    // Hear this run's feats from the door on: the Run Over build panel stamps what was earned
    // in the run that just ended, and a listener installed at the plate would arrive too late.
    runOverFeatTrackerFor(ctx?.bus);
    rootEl.innerHTML = '';
    rootEl.classList.add('k-screen', 'k-screen--stage', 'sf-crucible-door', 'of-crucible-door');
    rootEl.dataset.kReady = '0';
    rootEl.dataset.stamp = 'SWARM / SURVIVAL';
    rootEl.setAttribute('data-fh-register', 'poster');
    rootEl.setAttribute('role', 'dialog');
    rootEl.setAttribute('aria-labelledby', 'sf-crucible-title');
    pin(rootEl, { background: 'transparent' });
    injectOrreryScreens(); rootEl.classList.add('orr-crucible');

    const previous = lastCrucibleSetup();
    let starterId = crucibleStarterIdForSetup(previous);
    let arenaId = previous?.arenaId || CRUCIBLE_ARENA_ID;
    let ruleset = previous ? lastCrucibleRuleset() : CRUCIBLE_DEFAULT_RULESET;
    let daily = !!(previous && previous.dailyDateKey);
    let dailySnapshot = cabinetDailySnapshot();
    if (daily) ruleset = SWARM_RULESET;
    let weekly = !!(previous && previous.weeklyMutatorId);
    let freeSeed = previous && !previous.dailyDateKey ? String(previous.seed) : null;
    let doorProfile = null;
    try { doorProfile = loadCrucibleMeta(); } catch { doorProfile = null; }
    if (!isStarterAvailable(doorProfile, starterId)) starterId = 'ricochet_runner';
    // One Circuit only (FND-PLAY-BETWEEN-RUNS): the old boss_circuit ruleset has no door
    // card and no unlock; a remembered pick from an older profile falls back to Swarm.
    if (ruleset === 'boss_circuit') ruleset = CRUCIBLE_DEFAULT_RULESET;
    const selectedModifiers = new Set();
    let raceGhost = !!(previous && previous.ghostHash);
    // PQ-160.02: a pasted run code's challenge terms ride to launch through here.
    let pendingShare = null;
    let playGun = null;
    let launching = false;
    this._resetLaunching = () => { launching = false; };
    // PQ-146: a Best Line's "Practice this line" stages the same seed, the recorded ruleset and
    // your own ghost — flagged so the launch files under the 'practice' record mode.
    let practiceQueued = false;
    const hullChoices = crucibleHullChoices();
    const priorSwarmHull = previous && lastCrucibleRuleset() === SWARM_RULESET ? previous.hullId : null;
    let swarmShipId = (hullChoices.find(choice => choice.earned && choice.hullId === priorSwarmHull)
      || hullChoices.find(choice => choice.hullId === 'ship_hornet')).id;
    // A starter package picked on the ordinary Swarm door flies as picked: the kits the
    // between-runs queue deals ('New starting kit: Web Weaver') must be choosable on the
    // route they were dealt for, not only in the side modes.
    let kitPicked = false;
    const hullFirstSwarm = () => ruleset === SWARM_RULESET && !daily && !weekly && !practiceQueued
      && (!pendingShare || pendingShare.zeroScrapOpening);
    // A picked kit launches fitted (its own loadout, stake purse paid) — never the
    // zero-Scrap bare-hull opening, which would strip the kit it just chose.
    const zeroScrapOpening = () => hullFirstSwarm() && startWave === 1 && !raceGhost && !kitPicked;
    const currentStarterId = () => hullFirstSwarm()
      ? (kitPicked && isStarterAvailable(doorProfile, starterId) ? starterId : swarmShipId)
      : starterId;
    // S5: the swarm's difficulty contract, remembered with the rest of the launch. Contender is
    // the tuning baseline — an absent or unknown stake normalizes to it, never silently higher.
    // First-timers start on House Rules, the standard stake; after that, the stake last used.
    let stake = previous && previous.swarmStake ? normalizeSwarmStake(previous.swarmStake) : defaultSwarmStakeId();
    // SWARM-06 §6.4: the Threat wager — opt-in cards that stack, each paying a Bounty
    // multiplier for the honestly harder run. A retry restores the wager it flew; a daily
    // never carries one (shared challenge, shared purse — same law as the stake).
    const threatPicks = new Set(normalizeThreatIds(previous && previous.swarmThreats));
    let depthView = null;
    // SWARM-04: the ladder at the door. `startWave` is the picked checkpoint entry (1 = the
    // ladder's first round); `seedCustom` marks a seed the player typed, rolled, or staged —
    // the arena's authored ladder seed fills the field but never overwrites a deliberate
    // Custom run. A previous CUSTOM swarm seed restores its flag; a ladder or other-mode seed
    // does not (the last launch's number was not a side-door pick).
    let startWave = 1;
    let seedCustom = !!(previous && !previous.dailyDateKey
      && lastCrucibleRuleset() === SWARM_RULESET
      && Number.isInteger(previous.seed)
      && previous.seed !== swarmArcadeSeedFor(previous.arenaId));

    // .k-title — stencil marking and the live mode's blurb (syncMode writes it).
    const title = el('header', 'k-title');
    const h = el('h1', 'k-display k-t-name fh-hero', 'Swarm');
    h.id = 'sf-crucible-title';
    paintMarking(h);
    title.appendChild(h);
    const sub = el('p', 'k-t-emph k-62 sf-crd-sub fh-legend', '');
    paintLegend(sub, true);
    title.appendChild(sub);
    rootEl.appendChild(title);

    // ORRERY §6 door: the arena you are about to fight in stands at the right as its own produced
    // render, large, with its name engraved under it; choosing another arena cross-fades it. The
    // form keeps the left. For the eye only: the arena tiles carry the words and the choice.
    // r2: the arena row is an Orbit Carousel — Left/Right orbit through the three rooms (wrapping),
    // and each change cross-fades the key art plus its caption with a ~300ms settle.
    let paintHero = () => {};
    if (typeof document !== 'undefined' && typeof document.createElementNS === 'function') {
      const hero = el('div', 'orr-door-hero');
      hero.setAttribute('aria-hidden', 'true');
      const layers = [el('img', 'orr-door-hero__art'), el('img', 'orr-door-hero__art')];
      for (const img of layers) { img.alt = ''; img.decoding = 'async'; hero.appendChild(img); }
      const heroName = el('p', 'orr-door-hero__name', '');
      const heroLine = el('p', 'orr-door-hero__line', '');
      const heroWords = el('div', 'orr-door-hero__words');
      heroWords.append(heroName, heroLine);
      hero.appendChild(heroWords);
      rootEl.appendChild(hero);
      // Every room's art loads with the door, so orbiting never cross-fades to an empty frame.
      if (typeof Image === 'function') {
        for (const key of Object.keys(SWARM_ARENA_ART)) {
          const preload = new Image();
          preload.decoding = 'async';
          preload.src = swarmArenaArtUrl(key);
        }
      }
      let front = 0;
      let shown = null;
      let heroTurn = 0;
      paintHero = (id, name, line) => {
        const src = swarmArenaArtUrl(id)
          || kitUrl((MODE_TILE[ruleset] || MODE_TILE.swarm).replace(/\.png$/, '@2x.png'));
        const reduce = document.documentElement
          && document.documentElement.classList.contains('sf-reduce-motion');
        if (shown === src) {
          heroName.textContent = name || '';
          heroLine.textContent = line || '';
          return;
        }
        shown = src;
        const next = layers[1 - front];
        next.src = src;
        next.classList.add('is-on');
        layers[front].classList.remove('is-on');
        front = 1 - front;
        // The caption dips and returns on the new words inside the art's settle; reduced motion
        // swaps the words with no dip. A fast orbit never lands a stale caption (turn token).
        if (reduce) {
          heroName.textContent = name || '';
          heroLine.textContent = line || '';
          return;
        }
        const turn = ++heroTurn;
        heroWords.classList.add('is-turning');
        setTimeout(() => {
          if (turn !== heroTurn) return;
          heroName.textContent = name || '';
          heroLine.textContent = line || '';
          heroWords.classList.remove('is-turning');
        }, 150);
      };
    }

    // .k-stage — Mode, Hull and Seed as imaged tiles inside a smoked window.
    const stage = el('section', 'k-stage fh-window fh-window--deep');
    paintWindow(stage);
    const settings = el('ul', 'k-rows sf-crd-settings');
    // One column: the caption (MODE / STARTER BUILD) sits above its tile row, as the approved
    // frame composes it. A side caption column cost ~80 px and wrapped the six hull tiles onto a
    // second line inside the frame's 48 %-wide window at every default viewport.
    settings.style.setProperty('--k-row-cols', 'minmax(0, 1fr)');
    settings.setAttribute('aria-label', 'Run settings');
    stage.appendChild(settings);

    function settingRow(label, hook) {
      const row = el('li', 'k-row k-row--static ' + hook);
      const cap = el('span', 'k-row__name k-62 fh-legend', label);
      paintLegend(cap, true);
      row.appendChild(cap);
      const body = el('div');
      row.appendChild(body);
      settings.appendChild(row);
      return body;
    }

    // THE MODE COMES FIRST, because it is the biggest difference between two runs — bigger than
    // the hull and much bigger than the seed. Swarm is the one course: it is what the Crucible is.
    // Daily sits beside it as its own control (not a .sf-crd-mode), so the door check counts
    // Swarm alone as the ruleset. Weekly is the same kind of sibling: it locks this UTC week's
    // mutator without becoming another ruleset.
    const modeBody = settingRow('Mode', 'sf-crd-row--mode');
    const modes = el('ul', 'k-words k-words--row sf-crd-modes fh-cluster');
    modes.setAttribute('aria-label', 'Mode');
    pin(modes, { gap: '10px', 'align-items': 'stretch', 'flex-wrap': 'wrap' });
    const modeButtons = [];
    let dailyButton = null;
    // PQ-133.04 R4: the bounded block rides beside the pair like Daily does — its own control,
    // declared before the loop so every card's click can unpress it.
    let blockButton = null;
    const addWord = (list, button) => {
      const li = el('li');
      li.appendChild(button);
      list.appendChild(li);
      return button;
    };
    for (const entry of CRUCIBLE_MODE_CARDS) {
      const card = choiceTile(entry.label, 'sf-crd-mode', kitUrl(MODE_TILE[entry.ruleset] || MODE_TILE.swarm));
      card.dataset.ruleset = entry.ruleset;
      syncChoice(card, !daily && entry.ruleset === ruleset);
      card.addEventListener('click', () => {
        if (daily) {
          daily = false;
          if (freeSeed) seedInput.value = freeSeed;
        }
        practiceQueued = false;
        ruleset = entry.ruleset;
        for (const other of modeButtons) syncChoice(other, other.dataset.ruleset === ruleset);
        if (dailyButton) syncChoice(dailyButton, false);
        if (blockButton) syncChoice(blockButton, false);
        cue('confirm');
        syncMode();
      });
      modeButtons.push(card);
      addWord(modes, card);
    }
    // PQ-133.04 R4 — THE FOUNDRY BLOCK. The bounded public route: ten authored Foundry waves,
    // ending in victory at wave ten instead of a refit bench. It is deliberately NOT a
    // .sf-crd-mode — the door check counts Swarm alone, and a bounded block is a sibling
    // control in the Daily/Weekly family, not a new permanent door. Same seed field, same
    // starter row, public from a fresh profile.
    blockButton = choiceTile('Foundry Block', 'sf-crd-block', kitUrl(MODE_TILE[BLOCK_RULESET] || MODE_TILE.swarm));
    syncChoice(blockButton, !daily && ruleset === BLOCK_RULESET);
    blockButton.addEventListener('click', () => {
      if (daily) {
        daily = false;
        if (freeSeed) seedInput.value = freeSeed;
      }
      practiceQueued = false;
      ruleset = BLOCK_RULESET;
      for (const other of modeButtons) syncChoice(other, false);
      if (dailyButton) syncChoice(dailyButton, false);
      syncChoice(blockButton, true);
      cue('confirm');
      syncMode();
    });
    addWord(modes, blockButton);
    dailyButton = choiceTile(DAILY_CARD.label, 'sf-crd-daily', kitUrl('assets/tiles/tile.mode.daily.png'));
    syncChoice(dailyButton, daily);
    dailyButton.addEventListener('click', () => {
      if (!daily) freeSeed = seedInput.value;
      practiceQueued = false;
      daily = true;
      ruleset = SWARM_RULESET;
      for (const other of modeButtons) syncChoice(other, false);
      if (blockButton) syncChoice(blockButton, false);
      syncChoice(dailyButton, true);
      cue('confirm');
      syncMode();
    });
    addWord(modes, dailyButton);
    // PQ-169.02: weekly rotation is local. No live-ops feed.
    const weeklyCard = weeklyDoorCard();
    const weeklyButton = choiceTile(weeklyCard.label, 'sf-crd-weekly', kitUrl('assets/tiles/tile.mode.weekly.png'));
    syncChoice(weeklyButton, weekly);
    weeklyButton.addEventListener('click', () => {
      weekly = !weekly;
      if (weekly) practiceQueued = false;
      syncChoice(weeklyButton, weekly);
      cue('confirm');
      syncMode();
    });
    addWord(modes, weeklyButton);
    const ghostButton = choiceTile(GHOST_CARD.label, 'sf-crd-ghost', kitUrl('assets/tiles/tile.mode.ghost.png'));
    ghostButton.addEventListener('click', () => {
      const offer = currentGhostOffer();
      if (!offer.available) {
        raceGhost = false;
        cue('deny');
        syncGhost();
        return;
      }
      raceGhost = !raceGhost;
      cue('confirm');
      syncGhost();
      syncStake();
      syncThreat();
    });
    addWord(modes, ghostButton);
    modeBody.appendChild(modes);
    // The mode's sentence, and beneath it the ghost's one line.
    const modeSentence = el('p', 'k-sentence sf-crd-mode-sub', '');
    modeBody.appendChild(modeSentence);
    const ghostBlurb = el('p', 'k-t-fine k-38 sf-crd-ghost-sub', GHOST_CARD.blurbOff);
    modeBody.appendChild(ghostBlurb);

    // The challenge terms, computed once for the launch and the ghost offer alike, so the
    // compatibility check races the same configuration the Enter key will stamp. INF-037.
    function doorChallengeTerms() {
      const shareMutators = pendingShare ? pendingShare.mutators : [];
      const shareWeeklyId = pendingShare ? pendingShare.weeklyMutatorId : null;
      const weeklyMutatorId = weekly ? weeklyMutatorForNow() : shareWeeklyId;
      const challengeMutators = shareMutators.concat(
        weeklyMutatorId && !shareMutators.includes(weeklyMutatorId) ? [weeklyMutatorId] : [],
      );
      for (const id of selectedModifiers) {
        if (id && !challengeMutators.includes(id)) challengeMutators.push(id);
      }
      const shareDailyKey = pendingShare ? pendingShare.dailyDateKey : null;
      return { shareMutators, shareWeeklyId, weeklyMutatorId, challengeMutators, shareDailyKey };
    }

    // The pending run's launch config in record-rules shape — the same fields a settled run
    // stamps, minus difficulty, which varies wave by wave and the door never selects. INF-037.
    function currentGhostRules() {
      const terms = doorChallengeTerms();
      return {
        mode: practiceQueued ? 'practice' : (ruleset === SWARM_RULESET ? 'swarm' : (ruleset ?? 'arc')),
        arenaId: arenaId || null,
        ...STUNT_RULE_REVISIONS,
        loadoutRules: JSON.stringify({
          ruleset,
          mutators: terms.challengeMutators,
          starter: currentStarterId(),
          stake: daily || ruleset !== SWARM_RULESET ? null : normalizeSwarmStake(stake),
        }),
        simulationAssistProfile: recordSimulationAssistProfile(ctx.state, ruleset),
        ...(normalizeGameSpeed(ctx.state.settings?.gameplay?.gameSpeed) < 1
          ? { simulationSpeedAssist: normalizeGameSpeed(ctx.state.settings?.gameplay?.gameSpeed) }
          : {}),
      };
    }

    function currentGhostOffer() {
      return ghostRaceOffer(
        doorProfile,
        normalizeSeed(seedInput ? seedInput.value : (daily ? dailySnapshot.seed : 1)),
        currentGhostRules(),
      );
    }

    function syncGhost() {
      const offer = currentGhostOffer();
      if (!offer.available && raceGhost) {
        raceGhost = false;
        syncStake();
        syncThreat();
      }
      // The offer's own blurb names the compatibility — same rules, unknown stamp, or the
      // exact fields that differ — beside the ghost record. INF-037.
      ghostBlurb.textContent = offer.blurb || (offer.available ? GHOST_CARD.blurbOn : GHOST_CARD.blurbOff);
      syncChoice(ghostButton, !!(raceGhost && offer.available));
      ghostButton.setAttribute('aria-disabled', String(!offer.available));
      // r2: no ghost on file reads as a bone word with a dotted strike — never as dimmed text.
      if (ghostButton.classList && typeof ghostButton.classList.toggle === 'function') {
        ghostButton.classList.toggle('is-unavail', !offer.available);
      }
    }

    function practiceFromLine(line) {
      const launch = practiceLaunchFor(line);
      if (!launch) { cue('deny'); return; }
      daily = false; weekly = false; pendingShare = null;
      ruleset = launch.ruleset;
      if (launch.arenaId && arenaDescriptions[launch.arenaId]) arenaId = launch.arenaId;
      seedInput.value = String(launch.seed);
      freeSeed = seedInput.value;
      seedCustom = true;
      raceGhost = true;
      practiceQueued = true;
      syncMode();
      syncArena();
      syncGhost();
      const offer = currentGhostOffer();
      sub.textContent = `Practice — seed ${launch.seed}. ${offer.available ? 'Your ghost for this seed is loaded.' : 'No ghost was recorded for this seed.'}`;
      cue('confirm');
      if (preparation) preparation.focus();
      else if (enterButton && typeof enterButton.focus === 'function') {
        try { enterButton.focus({ preventScroll: true }); } catch { try { enterButton.focus(); } catch { /* best-effort */ } }
      }
    }

    function syncMode() {
      syncTrainingChoice();
      syncHull();
      // The presentation is refreshed after the mode's own labels have settled below.
      const week = weeklyDoorCard();
      // SWARM-05 §7.2: the hangar reads the mode before every early return — a Daily or a
      // mode switch must never leave a stale swarm workshop on the door.
      syncHangar();
      paintResumeFoot();
      if (daily) {
        sub.textContent = DAILY_CARD.blurb;
        // INF-038: the current daily challenge names itself — UTC date key and seed — so the
        // door shows WHICH shared run today is, not just that a daily exists.
        const challenge = `Today's challenge ${dailySnapshot.dateKey} · seed ${dailySnapshot.seed}.`;
        modeSentence.textContent = weekly
          ? `${DAILY_CARD.sub} This week: ${week.name}. ${week.blurb} ${challenge}`
          : `${DAILY_CARD.sub} ${challenge}`;
        if (enterButton) enterButton.textContent = weekly ? `Play ${week.name}` : DAILY_CARD.verb;
        seedInput.readOnly = true;
        seedInput.setAttribute('aria-readonly', 'true');
        seedInput.value = String(dailySnapshot.seed);
        reroll.disabled = true;
        reroll.setAttribute('aria-disabled', 'true');
        if (typeof reroll._fhSync === 'function') reroll._fhSync();
        for (const other of modeButtons) syncChoice(other, false);
        if (dailyButton) syncChoice(dailyButton, true);
        syncStake();
        syncThreat();
        syncLadder();
        syncGhost();
        return;
      }
      const entry = ruleset === POWERED_CONVEYOR_RULESET
        ? {
          blurb: SURVIVAL_TRIAL_BY_RULESET[POWERED_CONVEYOR_RULESET].label,
          sub: SURVIVAL_TRIAL_BY_RULESET[POWERED_CONVEYOR_RULESET].blurb,
          verb: 'Enter conveyor trial',
        }
        : (ruleset === BLOCK_RULESET
          ? {
            // PQ-133.04 R4 — the bounded block's own voice. Ten authored waves with an ending.
            blurb: 'One authored block. Ten waves. An ending.',
            sub: 'The Foundry teaches in one bounded block: ten authored waves, ending in '
              + 'victory at wave ten. Nothing you earn here follows you home.',
            verb: 'Fly the Block',
          }
          : (CRUCIBLE_MODE_CARDS.find((m) => m.ruleset === ruleset) || CRUCIBLE_MODE_CARDS[0]));
      sub.textContent = entry.blurb;
      modeSentence.textContent = weekly
        ? (ruleset === SWARM_RULESET ? `${week.sub} ${week.bonus}` : week.sub)
        : entry.sub;
      if (enterButton) enterButton.textContent = weekly ? `Play ${week.name}` : entry.verb;
      seedInput.readOnly = false;
      seedInput.removeAttribute('aria-readonly');
      reroll.disabled = false;
      reroll.removeAttribute('aria-disabled');
      if (typeof reroll._fhSync === 'function') reroll._fhSync();
      for (const other of modeButtons) syncChoice(other, !daily && other.dataset.ruleset === ruleset);
      if (dailyButton) syncChoice(dailyButton, false);
      if (blockButton) syncChoice(blockButton, !daily && ruleset === BLOCK_RULESET);
      syncStake();
      syncThreat();
      // The arena card's event line is a swarm sentence — it re-renders with the mode.
      syncArena();
      syncGhost();
    }

    // THE STAKE ROW (swarm only): the run's difficulty contract as four tiles, each naming its
    // purse, its pressure and its earn — the same numbers the results surface reads back. Daily
    // hides the row and rides Contender: a shared challenge cannot let the purse be a door choice.
    const stakeBody = settingRow('Difficulty', 'sf-crd-row--stake');
    const stakeLi = stakeBody.parentNode;
    const stakes = el('ul', 'k-words k-words--row sf-crd-stakes fh-cluster');
    stakes.setAttribute('aria-label', 'Difficulty');
    pin(stakes, { gap: '10px', 'align-items': 'stretch', 'flex-wrap': 'wrap' });
    const stakeButtons = [];
    const stakeSentence = el('p', 'k-sentence sf-crd-stake-sub', '');
    const STAKE_ICON = Object.freeze({
      exhibition: 'credits', contender: 'boost', veteran: 'weapon', ironbound: 'hull',
    });
    function syncStake() {
      if (preparation) preparation.update();
      const on = !daily && ruleset === SWARM_RULESET;
      if (stakeLi && stakeLi.style) { stakeLi.hidden = !on; stakeLi.style.display = on ? '' : 'none'; }
      const def = swarmStakeFor(stake);
      // The blurb only: purse, pressure, pay and score all read on the tiles themselves.
      const startsAtZero = zeroScrapOpening();
      stakeSentence.textContent = (startsAtZero && def.openingBlurb) || def.blurb;
      for (const other of stakeButtons) {
        syncChoice(other, other.dataset.stakeId === stake);
        const numbers = other.querySelector('.sf-crd-stake-nums');
        if (numbers) numbers.textContent = swarmStakePitch(other.dataset.stakeId, startsAtZero);
      }
    }
    for (const entry of SWARM_STAKES) {
      const card = choiceTile(entry.label, 'sf-crd-stake', '', STAKE_ICON[entry.id] || 'hull');
      card.dataset.tileFit = 'fill';
      card.dataset.stakeId = entry.id;
      card.appendChild(el('span', 'sf-crd-stake-nums', swarmStakePitch(entry.id)));
      syncChoice(card, entry.id === stake);
      card.addEventListener('click', () => {
        stake = entry.id;
        cue('confirm');
        syncStake();
        // The stake is part of the launch rules the ghost offer compares — re-resolve it.
        syncGhost();
      });
      stakeButtons.push(card);
      addWord(stakes, card);
    }
    stakeBody.appendChild(stakes);
    stakeBody.appendChild(stakeSentence);

    // THE THREAT ROW (SWARM-06 §6.4): the wager layer for a strong account — toggle cards
    // that stack, each paying its Bounty multiplier because the room it buys is honestly
    // harder. Same parity law as the stake: a daily is a shared challenge, so the row hides
    // and no wager rides. The sentence reads the stacked bounty the settle will apply.
    const threatBody = settingRow('Threat wager', 'sf-crd-row--threat');
    const threatLi = threatBody.parentNode;
    const threats = el('ul', 'k-words k-words--row sf-crd-threats fh-cluster');
    threats.setAttribute('aria-label', 'Threat wagers');
    pin(threats, { gap: '10px', 'align-items': 'stretch', 'flex-wrap': 'wrap' });
    const threatButtons = [];
    const threatSentence = el('p', 'k-sentence sf-crd-threat-sub', '');
    const activeThreatPicks = () => [...threatPicks].filter(id => id !== 'thin_purse' || !zeroScrapOpening());
    function syncThreat() {
      const on = !daily && ruleset === SWARM_RULESET;
      if (threatLi && threatLi.style) { threatLi.hidden = !on; threatLi.style.display = on ? '' : 'none'; }
      const picks = activeThreatPicks();
      for (const other of threatButtons) {
        const hidden = other.dataset.threatId === 'thin_purse' && zeroScrapOpening();
        other.hidden = hidden;
        other.disabled = hidden;
        if (other.parentElement?.tagName === 'LI') other.parentElement.style.display = hidden ? 'none' : '';
        syncChoice(other, picks.includes(other.dataset.threatId));
      }
      if (!picks.length) {
        threatSentence.textContent = 'No Threat wager. The run plays normally, with no extra Bounty credits.';
        return;
      }
      const names = picks.map(id => SWARM_THREAT_BY_ID[id].name).join(' + ');
      const mult = swarmThreatBountyMult(picks);
      const extraPct = Math.round((mult - 1) * 100);
      threatSentence.textContent = `${names} on. When the run ends, your banked Bounty is paid at ×${mult.toFixed(2)} — ${extraPct}% more hangar credits (the permanent money that buys bay hulls).`;
    }
    for (const threat of SWARM_THREATS) {
      const card = word(`${threat.name} · +${Math.round(threat.bounty * 100)}% Bounty`, 'k-word--fine sf-crd-threat');
      paintKey(card, 'small');
      card.dataset.threatId = threat.id;
      card.title = threat.blurb;
      card.addEventListener('click', () => {
        if (threatPicks.has(threat.id)) threatPicks.delete(threat.id);
        else threatPicks.add(threat.id);
        cue('confirm');
        syncThreat();
      });
      threatButtons.push(card);
      addWord(threats, card);
    }
    threatBody.appendChild(threats);
    threatBody.appendChild(threatSentence);
    threatLi.hidden = true;

    // Hull — the starter names as words, the live one bright, its blurb beneath.
    const hullBody = settingRow('Starter build', 'sf-crd-row--hull');
    const hulls = el('ul', 'k-words k-words--row sf-crd-hulls fh-cluster');
    hulls.setAttribute('aria-label', 'Starter build');
    pin(hulls, { gap: '10px', 'align-items': 'stretch', 'flex-wrap': 'wrap' });
    const buttons = [];
    const hullSentence = el('p', 'k-sentence sf-crd-hull-sub', '');
    // Hull words pressed the same as kit tiles but stay word-shaped — not `syncChoice` tiles.
    const hullButtons = [];
    const swarmShipButtons = [];
    function syncHull() {
      const starterId = currentStarterId();
      const shipsOnly = hullFirstSwarm();
      const heading = shipsOnly ? 'Ship or starting kit' : 'Starter build';
      hullBody.parentNode.firstChild.textContent = heading;
      hulls.setAttribute('aria-label', heading);
      anyHull.hidden = shipsOnly;
      for (const card of buttons) {
        // On ordinary Swarm the earned kits stand beside the ships — a dealt kit must
        // be flyable on the route it was dealt for. Locked kits stay with the side
        // modes that show their earn lines.
        const kitHidden = shipsOnly && card.dataset.locked === '1';
        card.parentNode.hidden = kitHidden;
        card.parentNode.style.setProperty('display', kitHidden ? 'none' : '', kitHidden ? 'important' : '');
      }
      for (const card of swarmShipButtons) {
        card.parentNode.hidden = !shipsOnly;
        card.parentNode.style.setProperty('display', shipsOnly ? '' : 'none', shipsOnly ? '' : 'important');
        syncChoice(card, shipsOnly && card.dataset.starterId === starterId);
      }
      const hullPick = typeof starterId === 'string' && starterId.startsWith('hull:')
        ? starterId.slice(5)
        : null;
      const hullShip = hullPick ? SHIPS.find((s) => s.id === hullPick) : null;
      if (hullShip) {
        delete hullSentence.dataset.kind;
        const name = entityLabel('hull:' + hullShip.id) || hullShip.name;
        hullSentence.innerHTML = `${entitySpanHtml('hull:' + hullShip.id, escapeHtml(name))}${escapeHtml(
          ruleset === SWARM_RULESET
            ? ' — choose equipment on the next screen.'
            : ' — bare hull. No fittings; the drafts decide.',
        )}`;
      } else {
      const starter = COMBAT_LAB_STARTER_PACKAGES.find((s) => s.id === starterId) || COMBAT_LAB_STARTER_PACKAGES[0];
      if (starter && starter.hullId) {
        const name = entityLabel('hull:' + starter.hullId) || starter.hullId.replace(/^ship_/, '');
        const blurb = hullBlurb(starter);
        hullSentence.innerHTML = blurb.startsWith(name)
          ? `${entitySpanHtml('hull:' + starter.hullId, escapeHtml(name))}${escapeHtml(blurb.slice(name.length))}`
          : `${entitySpanHtml('hull:' + starter.hullId, escapeHtml(name))} — ${escapeHtml(blurb)}`;
      } else {
        hullSentence.textContent = starter ? hullBlurb(starter) : '';
      }
      }
      if (preparation) preparation.update();
      for (const other of buttons) syncChoice(other, other.dataset.starterId === starterId);
      for (const other of hullButtons) {
        const on = other.dataset.starterId === starterId;
        other.setAttribute('aria-pressed', String(on));
        if (other.classList && typeof other.classList.toggle === 'function') other.classList.toggle('is-on', on);
      }
      armEmbarkSpec();
    }
    // Picker dwell is real warm lead: the launch's sector + hull are knowable the moment a
    // tile flips, so arm the same embark speculation the sandbox picker posts on hover. The
    // renderer latches by signature — repeat re-syncs of an unchanged pick are near-free.
    function armEmbarkSpec() {
      // Hidden screen prewarming calls syncArena too. It must not decode an entire sector
      // behind the title or compete with another screen's New Game preparation.
      if (!door._embarkSpecActive || !ctx || !ctx.bus) return;
      const arena = COMBAT_LAB_ARENAS.find((entry) => entry.id === arenaId) || COMBAT_LAB_ARENAS[0];
      const starterId = currentStarterId();
      const hullPick = typeof starterId === 'string' && starterId.startsWith('hull:')
        ? starterId.slice(5)
        : ((COMBAT_LAB_STARTER_PACKAGES.find((s) => s.id === starterId) || {}).hullId || null);
      // The seed row's const is declared after the first syncArena paint, so a TDZ read
      // there just means the input isn't mounted yet — freeSeed already covers restores.
      let seed = normalizeSeed(freeSeed);
      try { seed = normalizeSeed(seedInput && seedInput.value); } catch { /* pre-mount */ }
      emitSandboxEmbarkSpeculation(ctx.bus, {
        arenaId: arena && arena.id,
        sectorId: arena && arena.sectorId,
        shipId: hullPick,
        seed,
        survivalRuleset: ruleset,
      });
    }
    this._armEmbarkSpec = armEmbarkSpec;
    for (const starter of COMBAT_LAB_STARTER_PACKAGES) {
      const open = isStarterAvailable(doorProfile, starter.id);
      const face = starter.id === 'hornet_fast_clumsy' ? 'Bolt'
        : starter.id === 'hornet_nimble_slow' ? 'Hinge'
          : starter.label;
      const card = choiceTile(face, 'sf-crd-hull', '', HULL_ICON[starter.id] || 'hull');
      card.dataset.tileFit = 'fill';
      card.dataset.starterId = starter.id;
      // The tile clips its legend to the cut shape — a word wider than one column is clipped on
      // both ends ("DEMONSTRATOR" read "EMONSTRATO"), not wrapped. Give those kits two columns.
      if (face.split(' ').some((w) => w.length > 10)) card.classList.add('sf-crd-hull--wide');
      if (!open) {
        const row = starterUnlockEntry(starter.id);
        const earn = row ? unlockConditionText(row) : 'Closed.';
        card.dataset.locked = '1';
        card.dataset.earn = earn;
        card.title = earn;
        card.setAttribute('aria-label', `${starter.label}. ${earn}`);
        const badge = el('span', 'sf-crd-lock');
        const mark = dpIcon('lock', 18, { className: 'sf-crd-lock-glyph' });
        if (mark && typeof badge.insertAdjacentHTML === 'function') badge.insertAdjacentHTML('beforeend', mark);
        badge.setAttribute('aria-hidden', 'true');
        card.appendChild(badge);
      }
      syncChoice(card, starter.id === starterId);
      card.addEventListener('click', () => {
        if (!isStarterAvailable(doorProfile, starter.id)) {
          // A whole sentence: which kit, that it is locked, and what opens it. The bare condition
          // ("clear wave 10") read as a stray fragment where the build's description had been.
          const row = starterUnlockEntry(starter.id);
          const earn = row ? unlockConditionText(row) : '';
          hullSentence.dataset.kind = 'earn';
          hullSentence.textContent = earn
            ? `${face} is locked — ${earn} to open it.`
            : `${face} is locked.`;
          // The refusal reads in the body too: one horizontal shake, then it is over.
          // Re-adding on the next animation frame restarts it without a synchronous layout
          // read (`void offsetWidth`) inside the click handler.
          card.classList.remove('is-denied');
          const redenyCard = () => { if (card.isConnected !== false) card.classList.add('is-denied'); };
          if (typeof requestAnimationFrame === 'function') requestUiFrame(redenyCard);
          else setTimeout(redenyCard, 16);
          cue('deny');
          return;
        }
        delete hullSentence.dataset.kind;
        starterId = starter.id;
        kitPicked = true;
        cue('confirm');
        syncHull();
      });
      buttons.push(card);
      addWord(hulls, card);
    }
    for (const choice of hullChoices) {
      if (!choice.earned) continue;
      const card = choiceTile(choice.name, 'sf-crd-hull', '', 'hull');
      card.dataset.starterId = choice.id;
      card.dataset.tileFit = 'fill';
      card.addEventListener('click', () => {
        swarmShipId = choice.id;
        kitPicked = false;
        cue('confirm');
        syncHull();
        syncGhost();
      });
      swarmShipButtons.push(card);
      addWord(hulls, card);
    }
    hullBody.appendChild(hulls);
    // ANY HULL — every ship in the catalog, grouped by tier, launches bare. Under swarm the
    // purse buys the kit at the opening armory; elsewhere a bare hull is a wager. Hull picks
    // are never lock-gated — the lock story belongs to the authored kits.
    const anyHull = el('div', 'sf-crd-anyhull');
    const anyHullCap = el('p', 'k-t-fine k-38 sf-crd-anyhull-cap',
      'Any hull, bare — the armory fits the kit.');
    anyHull.appendChild(anyHullCap);
    const hullTiers = new Map();
    for (const choice of hullChoices) {
      if (!hullTiers.has(choice.tier)) hullTiers.set(choice.tier, []);
      hullTiers.get(choice.tier).push(choice);
    }
    const TIER_MARK = ['0', 'I', 'II', 'III', 'IV', 'V', 'VI'];
    for (const [tier, tierChoices] of [...hullTiers.entries()].sort((a, b) => a[0] - b[0])) {
      const group = el('div', 'sf-crd-anyhull-tier');
      group.appendChild(el('span', 'k-t-fine k-38 sf-crd-anyhull-mark', `T${TIER_MARK[tier] || tier}`));
      const tierWords = el('div', 'k-words k-words--row sf-crd-anyhull-ships');
      for (const choice of tierChoices) {
        const button = word(choice.name, 'k-word--fine sf-crd-anyhull-ship');
        button.dataset.starterId = `hull:${choice.hullId}`;
        // SWARM-06: a swarmEarned hull the crossover ledger has not proven stays visible as
        // the goal — name, earn line, lock — but refuses the pick, so a bare-hull launch can
        // never hand the earn away for free.
        const hullLocked = choice.swarmEarned && choice.earned === false;
        if (hullLocked) {
          button.dataset.locked = '1';
          button.title = `${choice.name} — ${choice.earnText || 'Earned in Swarm.'}`;
          button.setAttribute('aria-label', `${choice.name} — locked. ${choice.earnText || 'Earned in Swarm.'}`);
          const badge = el('span', 'sf-crd-lock');
          const mark = dpIcon('lock', 14, { className: 'sf-crd-lock-glyph' });
          if (mark && typeof badge.insertAdjacentHTML === 'function') badge.insertAdjacentHTML('beforeend', mark);
          badge.setAttribute('aria-hidden', 'true');
          button.appendChild(badge);
        } else {
          button.title = `${choice.name} — bare hull, ${counted(choice.slotCount, 'hardpoint', 'hardpoints')}`;
        }
        button.addEventListener('click', () => {
          if (choice.swarmEarned && !choice.earned) {
            hullSentence.dataset.kind = 'earn';
            hullSentence.textContent = `${choice.name} is earned, not picked — ${choice.earnText || 'a Swarm run proves it first.'}`;
            // The shake restarts on the next animation frame — no synchronous layout read.
            button.classList.remove('is-denied');
            const redenyButton = () => { if (button.isConnected !== false) button.classList.add('is-denied'); };
            if (typeof requestAnimationFrame === 'function') requestUiFrame(redenyButton);
            else setTimeout(redenyButton, 16);
            cue('deny');
            return;
          }
          starterId = `hull:${choice.hullId}`;
          kitPicked = false;
          delete hullSentence.dataset.kind;
          cue('confirm');
          syncHull();
        });
        hullButtons.push(button);
        tierWords.appendChild(button);
      }
      group.appendChild(tierWords);
      anyHull.appendChild(group);
    }
    hullBody.appendChild(anyHull);
    hullBody.appendChild(hullSentence);

    const earnedDoor = availableOptions(doorProfile);
    // The Pact row is reconciled on every entry (_refreshDoorState): a mutator earned
    // under another pilot must leave both the row and selectedModifiers — the set is
    // what doorChallengeTerms feeds the launch payload, with no downstream earned gate.
    let pactRowItem = null;
    let pactListEl = null;
    const pactChoicesFor = (earned) => {
      const choices = [];
      for (const id of earned.mutators) {
        const def = SURVIVAL_MUTATOR_BY_ID[id];
        choices.push({ id, label: def && def.label ? def.label : id });
      }
      if (earned.trials.includes('trial_one_hull')) choices.push({ id: 'one_hull', label: 'One hull' });
      if (earned.trials.includes('trial_one_weapon')) choices.push({ id: 'one_weapon', label: 'One weapon' });
      return choices;
    };
    const pactButtonFor = (choice) => {
      const button = word(choice.label, 'k-word--fine sf-crd-modifier');
      button.dataset.modifierId = choice.id;
      button.setAttribute('aria-pressed', String(selectedModifiers.has(choice.id)));
      button.addEventListener('click', () => {
        if (selectedModifiers.has(choice.id)) selectedModifiers.delete(choice.id);
        else selectedModifiers.add(choice.id);
        const on = selectedModifiers.has(choice.id);
        button.setAttribute('aria-pressed', String(on));
        if (button.classList && typeof button.classList.toggle === 'function') {
          button.classList.toggle('is-on', on);
        }
        // SWARM-04: a mutator contract is a side door — the Zone row and the authored
        // seed's meaning change the moment one is picked.
        syncLadder();
        cue('confirm');
      });
      return button;
    };
    const modifierChoices = pactChoicesFor(earnedDoor);
    if (modifierChoices.length) {
      const modBody = settingRow('Pact', 'sf-crd-row--modifiers');
      pactRowItem = modBody.parentNode;
      const modList = el('ul', 'k-words k-words--row sf-crd-modifiers');
      pactListEl = modList;
      modList.setAttribute('aria-label', 'Pact: stack earned rule changes');
      modBody.appendChild(el('p', 'k-sentence', 'Stack the rules you want to face. Copy code carries the whole pact.'));
      for (const choice of modifierChoices) addWord(modList, pactButtonFor(choice));
      modBody.appendChild(modList);
    }

    const arenaBody = settingRow('Arena', 'sf-crd-row--arena');
    const arenas = el('ul', 'k-words k-words--row sf-crd-arenas fh-cluster');
    arenas.setAttribute('aria-label', 'Arena');
    pin(arenas, { gap: '10px', 'align-items': 'stretch', 'flex-wrap': 'wrap' });
    // The catalog is module-owned now (ARENA_DESCRIPTIONS) — the door paints the same
    // public list the catalog test audits, so a room can never silently drop off the row.
    const arenaDescriptions = ARENA_DESCRIPTIONS;
    const doorArenaIds = crucibleDoorArenaIds();
    const arenaSentence = el('p', 'k-sentence sf-crd-arena', '');
    const syncArena = () => {
      if (preparation) preparation.update();
      // Rooms are earned (FND-PLAY-BETWEEN-RUNS): under the swarm ruleset Lagrange waits
      // on the first Iron Maw kill and Cryo on the first clear of round 15, each beside
      // its picture; the Daily is exempt — a shared challenge is a side door, not the
      // climb. Other modes keep the rooms open.
      if (arenaLockedFor(arenaId) || !doorArenaIds.includes(arenaId)) {
        const fallback = COMBAT_LAB_ARENAS.find((a) => doorArenaIds.includes(a.id) && arenaDescriptions[a.id] && !arenaLockedFor(a.id));
        arenaId = fallback ? fallback.id : 'helios_core';
      }
      const described = arenaDescriptions[arenaId] || arenaDescriptions.helios_core;
      delete arenaSentence.dataset.kind;
      arenaSentence.textContent = ruleset === SWARM_RULESET && described[2]
        ? `${described[1]} Signature events: ${described[2]}.`
        : described[1];
      paintHero(arenaId, described[0], described[1]);
      for (const button of arenas.querySelectorAll('button')) {
        const locked = arenaLockedFor(button.dataset.arenaId);
        button.classList.toggle('is-unavail', locked);
        button.setAttribute('aria-disabled', String(locked));
        // A locked room names its unlock WITHOUT being clicked: hover, touch-hold and screen
        // readers get the one-line law up front instead of discovering it through a denial.
        const roomName = (arenaDescriptions[button.dataset.arenaId] || [])[0] || button.dataset.arenaId;
        if (locked) {
          const law = swarmRoomEarnLine(button.dataset.arenaId) || 'Locked.';
          const earn = `${roomName} — locked. ${law}`;
          button.title = earn;
          button.setAttribute('aria-label', earn);
        } else {
          button.title = roomName;
          button.removeAttribute('aria-label');
        }
        let badge = button.querySelector && button.querySelector('.sf-crd-lock');
        if (locked && !badge) {
          badge = el('span', 'sf-crd-lock');
          const mark = dpIcon('lock', 18, { className: 'sf-crd-lock-glyph' });
          if (mark && typeof badge.insertAdjacentHTML === 'function') badge.insertAdjacentHTML('beforeend', mark);
          badge.setAttribute('aria-hidden', 'true');
          button.appendChild(badge);
        } else if (!locked && badge && typeof badge.remove === 'function') {
          badge.remove();
        }
        syncChoice(button, button.dataset.arenaId === arenaId);
      }
      syncLadder();
      armEmbarkSpec();
    };
    for (const arena of COMBAT_LAB_ARENAS.filter(entry => doorArenaIds.includes(entry.id))) {
      const button = choiceTile(arenaDescriptions[arena.id][0], 'sf-crd-arena-choice',
        ARENA_TILE[arena.id] ? kitUrl(ARENA_TILE[arena.id]) : null);
      button.dataset.arenaId = arena.id;
      button.addEventListener('click', () => {
        if (arenaLockedFor(arena.id)) {
          const law = swarmRoomEarnLine(arena.id) || 'Locked.';
          arenaSentence.dataset.kind = 'earn';
          arenaSentence.textContent = `${arenaDescriptions[arena.id][0]} is locked — ${law}`;
          cue('deny');
          return;
        }
        arenaId = arena.id;
        cue('confirm');
        syncArena();
      });
      addWord(arenas, button);
    }
    arenaBody.appendChild(arenas);
    arenaBody.appendChild(arenaSentence);
    syncArena();

    // SWARM-04 — THE ZONE ROW (the ladder's entry point). Round 1 is always open; each zone
    // boss cleared unlocks the next zone's checkpoint — "from Round 11" — and the star marks
    // ride the words. Only the ladder shows it: a Custom seed or another mode starts at the
    // top, so the row hides and startWave stays 1. syncLadder rebuilds it on every repaint.
    const zoneBody = settingRow('Zone', 'sf-crd-row--zone');
    const zoneLi = zoneBody.parentNode;
    const zoneWords = el('ul', 'k-words k-words--row sf-crd-zones fh-cluster');
    zoneWords.setAttribute('aria-label', 'Zone');
    pin(zoneWords, { gap: '10px', 'align-items': 'stretch', 'flex-wrap': 'wrap' });
    zoneBody.appendChild(zoneWords);
    const zoneSentence = el('p', 'k-sentence sf-crd-zone', '');
    zoneBody.appendChild(zoneSentence);
    zoneLi.hidden = true;

    // Only hulls carry over. This bay spends the profile’s banked Bounty.
    const hangarBody = settingRow('Hangar', 'sf-crd-row--hangar');
    const hangarLi = hangarBody.parentNode;
    const hangarNote = el('p', 'k-sentence sf-crd-hangar', '');
    hangarBody.appendChild(hangarNote);
    hangarBody.appendChild(el('p', 'k-t-fine k-38 sf-crd-hangar-note',
      'The rack — a bought hull rides the manifest of every run.'));
    const hangarHulls = el('ul', 'k-words k-words--row sf-crd-tracks fh-cluster');
    hangarHulls.setAttribute('aria-label', 'Hangar hull rack');
    pin(hangarHulls, { gap: '10px', 'align-items': 'stretch', 'flex-wrap': 'wrap' });
    hangarBody.appendChild(hangarHulls);
    const hangarHint = el('p', 'k-t-fine k-38 sf-crd-hangar-note', '');
    hangarBody.appendChild(hangarHint);
    hangarLi.hidden = true;

    // Seed — the number as an underlined input, "New seed" as a fine word, the arena in fine print.
    const seedBody = settingRow('Seed', 'sf-crd-row--seed');
    const seedRow = el('div', 'k-words k-words--row sf-crd-seed');
    // The well only holds the input: the input's own rail is the one rule under the number. A
    // well rail beneath it drew a second line, and its 14px frame pushed the number off the caption.
    const seedWell = el('div', 'fh-stepper-well');
    pin(seedWell, { display: 'inline-flex', 'align-items': 'center' });
    const seedInput = el('input', 'k-input k-input--num');
    seedInput.type = 'text';
    seedInput.inputMode = 'numeric';
    seedInput.spellcheck = false; seedInput.autocomplete = 'off';
    seedInput.setAttribute('aria-label', 'Run seed');
    seedInput.value = String(daily ? dailySnapshot.seed : (previous ? previous.seed : freshSeed()));
    paintInput(seedInput);
    seedWell.appendChild(seedInput);
    seedRow.appendChild(seedWell);
    const reroll = word('New seed', 'k-word--fine');
    paintKey(reroll, 'small');
    // r2: the seed is a mechanical Counter — its digits tumble and lock left to right on NEW
    // SEED. The value is filed immediately (a fast launch never races the display); reduced
    // motion (or no timers) sets it straight. A second press retires the first roll's timer.
    let seedRoll = 0;
    function rollSeed(finalSeed) {
      freeSeed = String(finalSeed);
      seedInput.value = freeSeed;
      cue('confirm');
      syncGhost();
      armEmbarkSpec();
      const reduce = typeof document !== 'undefined' && document.documentElement
        && document.documentElement.classList.contains('sf-reduce-motion');
      if (reduce) return;
      const digits = freeSeed.length;
      const started = Date.now();
      const dur = 420;
      const mine = ++seedRoll;
      // The roll runs on the UI frame clock while it lasts (420 ms), not a private interval.
      onUiFrame(() => {
        if (mine !== seedRoll) return false;
        const t = Date.now() - started;
        let shown = '';
        for (let i = 0; i < digits; i += 1) {
          const lockAt = ((i + 1) / digits) * dur * 0.8;
          shown += t >= lockAt ? freeSeed[i] : String(Math.floor(Math.random() * 10));
        }
        seedInput.value = shown;
        if (t >= dur) {
          seedInput.value = freeSeed;
          return false;
        }
        return true;
      });
    }
    reroll.addEventListener('click', () => {
      if (daily) { cue('deny'); return; }
      seedCustom = true;
      rollSeed(freshSeed());
      syncLadder();
    });
    seedInput.addEventListener('input', () => {
      if (!daily) { freeSeed = seedInput.value; seedCustom = true; }
      syncGhost();
      syncLadder();
      armEmbarkSpec();
    });
    seedRow.appendChild(reroll);
    seedBody.appendChild(seedRow);
    // SWARM-04: the seed's honesty line. On the arena's authored seed the run is the ladder;
    // on anything else it is a Custom run — the room still plays, stars and checkpoints do not.
    const seedNote = el('p', 'k-t-fine k-38 sf-crd-seed-note', '');
    seedBody.appendChild(seedNote);

    // SWARM-04 — THE LADDER AT THE DOOR. Swarm's Play is the arena's authored seed: the field
    // fills itself until the player types or rolls, and the Zone row offers every checkpoint
    // the profile's ladder has opened (deepest picked by default — a checkpoint exists to skip
    // what you mastered). Daily/weekly/practice/share/mutator doors never enter it: those
    // contracts are side doors exactly like a Custom seed (isSwarmLadderRun settles the same
    // list at run end).
    function ladderArenaRec() {
      const ladder = doorProfile && doorProfile.ladder;
      const rec = ladder && ladder.arenas ? ladder.arenas[arenaId] : null;
      return rec && typeof rec === 'object' && rec.zones && typeof rec.zones === 'object'
        ? rec : { zones: {}, checkpoint: 0, bestWave: 0 };
    }
    function ladderGateOn() {
      return ruleset === SWARM_RULESET && !daily;
    }
    function arenaLockedFor(id) {
      return ladderGateOn()
        && crucibleArenaLadderLocked(doorProfile && doorProfile.ladder, id);
    }
    function ladderPlayOn() {
      return ruleset === SWARM_RULESET && !daily && !weekly && !practiceQueued && !pendingShare
        && selectedModifiers.size === 0 && swarmArcadeSeedFor(arenaId) != null;
    }
    function syncLadder() {
      // The first arena paint runs before these rows exist (declared below it); the post-mount
      // syncMode re-runs this with every element in place.
      let els = null;
      try { els = { zoneLi, zoneWords, zoneSentence, seedNote, seedInput }; }
      catch { return; /* pre-mount */ }
      const arcadeSeed = swarmArcadeSeedFor(arenaId);
      const onPlay = ladderPlayOn();
      if (onPlay && !seedCustom) els.seedInput.value = String(arcadeSeed);
      const seedNow = normalizeSeed(els.seedInput.value);
      const onLadder = onPlay && seedNow === arcadeSeed;
      els.seedNote.textContent = !onPlay ? ''
        : onLadder
          ? 'The authored climb — this seed banks stars and checkpoints.'
          : 'Custom seed — the room still plays; the ladder does not count it.';
      els.zoneLi.hidden = !onLadder;
      if (!onLadder) {
        startWave = 1;
        syncTrainingChoice();
        syncStake();
        syncThreat();
        return;
      }
      const rec = ladderArenaRec();
      const zones = rec.zones;
      const checkpoint = swarmLadderCheckpoint(rec);
      if (!Number.isInteger(startWave) || startWave < 1
        || swarmZoneIndexFor(startWave) > checkpoint) {
        startWave = swarmCheckpointStartWave(checkpoint);
      }
      els.zoneWords.innerHTML = '';
      for (let z = 0; z <= checkpoint; z += 1) {
        const wave = swarmCheckpointStartWave(z);
        const zone = swarmZoneFor(wave);
        const zRec = zones[String(z)];
        const stars = zRec && Number.isInteger(zRec.stars)
          ? Math.max(0, Math.min(3, zRec.stars)) : 0;
        const label = z === 0 ? `Round 1 — ${zone.name}` : `${zone.name} — Round ${wave}`;
        const button = word(label, 'k-word--fine sf-crd-zone-pick');
        const mark = `${'★'.repeat(stars)}${'☆'.repeat(3 - stars)}`;
        // The banked marks finally name their price: a zone at one or two stars says what the
        // open asks still want — the chain target the marks never mentioned before.
        const open = swarmStarAsks({
          stars,
          bestChain: zRec && Number.isInteger(zRec.bestChain) ? zRec.bestChain : 0,
          zoneIndex: z,
        });
        const askText = open.length ? ` · still to earn: ${open.join(' and ')}` : '';
        button.title = z === 0
          ? `From the top — the whole ladder ahead.${open.length ? ` ${mark} banked${askText}.` : ''}`
          : `Checkpoint start — later rounds, 0 Scrap to start. ${mark} banked${askText}`;
        button.setAttribute('aria-label',
          `Zone ${zone.number}, ${zone.name}, from round ${wave}. ${stars} of 3 stars banked.`
          + `${open.length ? ` Still to earn: ${open.join(' and ')}.` : ''}`);
        button.addEventListener('click', () => {
          startWave = wave;
          cue('confirm');
          syncLadder();
        });
        syncChoice(button, startWave === wave);
        addWord(els.zoneWords, button);
      }
      // One zone is not a choice: a lone, already-picked button answered no press, so it reads as the
      // sentence alone until a checkpoint opens a second start.
      els.zoneWords.hidden = checkpoint === 0;
      const picked = swarmZoneFor(startWave);
      // The picked zone's own open asks ride the sentence — the read line, not just the hover.
      const pickedRec = zones[String(swarmZoneIndexFor(startWave))];
      const pickedOpen = swarmStarAsks({
        stars: pickedRec && Number.isInteger(pickedRec.stars) ? pickedRec.stars : 0,
        bestChain: pickedRec && Number.isInteger(pickedRec.bestChain) ? pickedRec.bestChain : 0,
        zoneIndex: swarmZoneIndexFor(startWave),
      });
      const pickedAsk = pickedOpen.length
        ? ` ${pluralWord(pickedOpen.length, 'The next star wants', 'The next stars want')} ${pickedOpen.join(' and ')}.`
        : '';
      els.zoneSentence.textContent = (startWave > 1
        ? `${picked.name} — checkpoint start at Round ${startWave}, with `
          + `${swarmCheckpointPurseFor(swarmZoneIndexFor(startWave))} Scrap like every run.`
        : `${picked.name} — from Round 1. Clear each zone's boss for stars and the next checkpoint.`)
        + pickedAsk;
      // The verb says where Play goes (§7.2): only on the ladder's own door — weekly, daily
      // and the other modes keep their own words.
      if (enterButton && ruleset === SWARM_RULESET && !daily && !weekly) {
        enterButton.textContent = startWave > 1
          ? `Play ${picked.name} — Round ${startWave}`
          : 'Launch Swarm';
      }
      syncTrainingChoice();
      syncStake();
      syncThreat();
    }

    // Reread hull ownership after every purchase. The records system owns the wallet.
    function syncHangar() {
      let els = null;
      try { els = { hangarLi, hangarNote, hangarHulls, hangarHint }; }
      catch { return; /* pre-mount */ }
      const on = ruleset === SWARM_RULESET;
      els.hangarLi.hidden = !on;
      if (!on) return;
      try { doorProfile = loadCrucibleMeta(); } catch { /* keep the prior read */ }
      const hangar = (doorProfile && doorProfile.hangar) || emptyHangar();
      const bounty = Math.max(0, Math.round(Number(hangar.bounty) || 0));
      const hulls = Array.isArray(hangar.ownedHulls) ? hangar.ownedHulls : [];
      els.hangarNote.textContent = `Bounty ${bounty} cr — banked across runs. Buys permanent bay hulls; every run starts on an even footing.`
        + (hulls.length ? ` ${counted(hulls.length, 'hull', 'hulls')} in the bay.` : '');
      els.hangarHulls.innerHTML = '';
      for (const row of hangarHullRackView(hangar)) {
        const button = word(row.owned
          ? `${row.name} · in the bay`
          : `${row.name} · ${row.price} cr`, 'k-word--fine');
        paintKey(button, 'small');
        button.disabled = !row.buyable;
        button.setAttribute('aria-disabled', String(!row.buyable));
        button.title = row.owned
          ? `${row.name} is in the bay — a free armory switch on every run.`
          : `Buy the ${row.name} outright — it rides the manifest of every later run.`;
        button.addEventListener('click', () => {
          const res = buyCrucibleHangarHull(row.hullId, row.price);
          if (res && res.ok) {
            els.hangarHint.textContent = `${row.name} is in the bay — the armory switches to it free, every run.`;
            try { doorProfile = loadCrucibleMeta(); } catch { /* keep the prior read */ }
            cue('confirm');
          } else {
            els.hangarHint.textContent = res && res.reason === 'short'
              ? 'The bounty cannot stand it yet — bank more in the arena.'
              : res && res.reason === 'owned'
                ? `${row.name} is already in the bay.`
                : 'That hull did not land.';
            cue('deny');
          }
          syncHangar();
        });
        addWord(els.hangarHulls, button);
      }
      // W3: Tried in the Pit — the read-only shop window catalog. Guns and hulls the pilot
      // has flown or met in Swarm, each with where Adventure hands it over.
      try {
        const entries = swarmShopWindowEntries((doorProfile && doorProfile.crossover) || null).slice(0, 6);
        const head = document.createElement('div');
        head.className = 'k-word k-word--fine';
        head.textContent = 'Tried in the Pit';
        head.setAttribute('aria-hidden', 'true');
        els.hangarHulls.appendChild(head);
        if (!entries.length) {
          const empty = document.createElement('div');
          empty.className = 'k-word k-word--fine';
          empty.textContent = 'Fly guns and hulls in Swarm to log where to find them in Adventure.';
          els.hangarHulls.appendChild(empty);
        }
        for (const row of entries) {
          const line = document.createElement('div');
          line.className = 'k-word k-word--fine';
          line.textContent = `${row.name} — ${row.clue}`;
          els.hangarHulls.appendChild(line);
        }
      } catch (_) { /* the drawer never breaks on a missing profile */ }
    }

    // Share (PQ-160.02): a run travels as a code, a ghost as a share block — files and codes,
    // never a service. Both fields are plain paste targets; a bad code fails closed with the
    // reason on the note line.
    const shareBody = settingRow('Share', 'sf-crd-row--share');
    // ORRERY: the share fields live in a drawer under their caption; the word opens it.
    if (shareBody.parentNode && typeof shareBody.parentNode.querySelector === 'function') {
      const shareRow = shareBody.parentNode;
      const cap = shareRow.querySelector('.k-row__name');
      const toggle = el('button', 'orr-door-drawer', 'Share codes');
      toggle.type = 'button';
      toggle.setAttribute('aria-expanded', 'false');
      toggle.addEventListener('click', () => {
        const open = !shareRow.classList.contains('is-open');
        shareRow.classList.toggle('is-open', open);
        toggle.setAttribute('aria-expanded', String(open));
      });
      // the drawer's word sits on the seed row, where the codes belong; the row itself shows only open
      if (cap) cap.remove();
      if (seedRow && typeof seedRow.appendChild === 'function') seedRow.appendChild(toggle);
      else shareRow.insertBefore(toggle, shareBody);
    }
    const shareHelp = 'A course uses your ship in unranked practice. A run sets the build and rules. A ghost adds a rival.';
    const shareNote = el('p', 'k-t-fine k-38 sf-crd-share-sub', shareHelp);
    shareNote.setAttribute('role', 'status');
    const codeRow = el('div', 'k-words k-words--row sf-crd-share');
    const codeInput = el('input', 'k-input sf-crd-code');
    codeInput.type = 'text';
    codeInput.inputMode = 'text';
    codeInput.spellcheck = false;
    codeInput.autocomplete = 'off';
    codeInput.setAttribute('aria-label', 'Run share code');
    codeInput.placeholder = 'ROOM1-… / SFC1-…';
    paintInput(codeInput);
    const useCode = word('Use code', 'k-word--fine');
    paintKey(useCode, 'small');
    const isCourse = () => /^ROOM/i.test(codeInput.value.trim());
    codeInput.addEventListener('input', () => {
      const course = isCourse() && decodeSwarmCourse(codeInput.value);
      useCode.textContent = course ? 'Play unranked' : 'Use code';
      shareNote.textContent = course
        ? `${survivalArenaById(course.arenaId).label} · Round 1 · Your ship and starting gun · No rewards`
        : shareHelp;
    });
    useCode.addEventListener('click', () => {
      if (launching) return;
      if (isCourse()) {
        const hullId = hullChoices.find(choice => choice.id === swarmShipId && choice.earned)?.hullId;
        const request = buildSwarmCourseRequest(codeInput.value, { hullId, gunDefId: playGun, stake });
        if (!request) {
          shareNote.textContent = 'Unknown course. Check the room and the ROOM1 code.';
          cue('deny');
          return;
        }
        launching = true;
        cue('confirm');
        if (!requestSharedCrucibleRun(ctx.bus, request.setup, request.ruleset)) {
          launching = false;
          shareNote.textContent = 'Course unavailable. Check the ship and try again.';
        }
        return;
      }
      const res = applyRunShareCode(codeInput.value);
      if (!res.ok) {
        pendingShare = null;
        syncHull();
        syncStake();
        syncThreat();
        shareNote.textContent = res.error;
        cue('deny');
        return;
      }
      if (res.zeroScrapOpening) {
        const hull = hullChoices.find(choice => choice.id === res.starterId);
        const arenaLocked = crucibleArenaLadderLocked(loadCrucibleMeta()?.ladder, res.arenaId);
        if (!hull?.earned || arenaLocked) {
          const locked = arenaLocked
            ? arenaDescriptions[res.arenaId]?.[0] || survivalArenaById(res.arenaId)?.label || 'this arena'
            : hull?.name || 'this hull';
          shareNote.textContent = `Unlock ${locked} to use this run code.`;
          cue('deny');
          return;
        }
      }
      pendingShare = {
        mutators: res.mutators,
        dailyDateKey: res.dailyDateKey,
        weeklyMutatorId: res.weeklyMutatorId,
        ghostHash: res.ghostHash,
        ...(res.zeroScrapOpening ? { zeroScrapOpening: true } : {}),
        ...(res.wreck ? { wreck: res.wreck } : {}),
      };
      starterId = res.starterId;
      if (res.zeroScrapOpening) {
        swarmShipId = res.starterId;
        startWave = 1;
        raceGhost = false;
        trainingOpening = res.openingLesson;
        threatPicks.clear();
        for (const id of res.swarmThreats) threatPicks.add(id);
        selectedModifiers.clear();
        for (const button of rootEl.querySelectorAll('.sf-crd-modifier')) syncChoice(button, false);
      } else {
        // A finished-run code may carry the wager/lesson without the zero-Scrap opening;
        // pasting it still restores the rules the run flew under.
        if (Array.isArray(res.swarmThreats)) {
          threatPicks.clear();
          for (const id of res.swarmThreats) threatPicks.add(id);
        }
        if (res.openingLesson) trainingOpening = true;
      }
      if (typeof res.stake === 'string' && res.stake) stake = normalizeSwarmStake(res.stake);
      if (COMBAT_LAB_ARENAS.some((a) => a.id === res.arenaId)) arenaId = res.arenaId;
      ruleset = res.ruleset;
      daily = false;
      weekly = false;
      practiceQueued = false;
      freeSeed = String(res.seed);
      seedInput.value = freeSeed;
      // A code's seed is a staged Custom — the ladder sync must not replace it.
      seedCustom = true;
      seedInput.readOnly = false;
      seedInput.removeAttribute('aria-readonly');
      reroll.disabled = false;
      reroll.removeAttribute('aria-disabled');
      for (const other of modeButtons) syncChoice(other, other.dataset.ruleset === ruleset);
      if (dailyButton) syncChoice(dailyButton, false);
      syncChoice(weeklyButton, false);
      // A code may name the exporter's ghost; it only races when the block was imported too.
      try { doorProfile = loadCrucibleMeta(); } catch { /* keep the prior read */ }
      if (res.ghostHash != null && lastGhostRowByHash(doorProfile, res.ghostHash)) raceGhost = true;
      shareNote.textContent = `Code loaded — seed ${res.seed}`
        + (res.mutators.length ? `, ${counted(res.mutators.length, 'mutator', 'mutators')}` : '')
        + (res.zeroScrapOpening ? ' · 0 Scrap. Choose your starting equipment next' : '')
        + '.';
      cue('confirm');
      syncHull();
      syncArena();
      syncMode();
      syncStake();
    });
    codeRow.appendChild(codeInput);
    codeRow.appendChild(useCode);
    // INF-038: the share-code action goes both ways. Copy encodes THIS door — starter, seed,
    // arena, ruleset, mutators, challenge keys — with the same envelope pasting decodes, so a
    // copied code reproduces the intended configuration. The code lands selected in the field
    // (manual copy always works); the clipboard write is a best-effort local convenience,
    // never a service.
    const copyCode = word('Copy code', 'k-word--fine');
    paintKey(copyCode, 'small');
    copyCode.addEventListener('click', () => {
      const terms = doorChallengeTerms();
      const dateKey = daily ? dailySnapshot.dateKey : terms.shareDailyKey;
      const startsAtZero = zeroScrapOpening();
      const res = doorRunShareCode({
        starterId: currentStarterId(),
        seed: normalizeSeed(seedInput.value),
        arenaId,
        ruleset,
        mutators: terms.challengeMutators,
        dailyDateKey: dateKey,
        weeklyMutatorId: terms.weeklyMutatorId,
        stake: daily || ruleset !== SWARM_RULESET ? null : stake,
        zeroScrapOpening: startsAtZero,
        swarmThreats: activeThreatPicks(),
        openingLesson: trainingOpening && trainingApplies(),
      });
      if (!res.ok) {
        shareNote.textContent = res.error || 'Code could not be written for this setup.';
        cue('deny');
        return;
      }
      codeInput.value = res.code;
      useCode.textContent = 'Use code';
      try { codeInput.focus(); codeInput.select(); } catch { /* manual copy stays available */ }
      let copied = false;
      try {
        const clipboard = typeof navigator !== 'undefined' ? navigator.clipboard : null;
        if (clipboard && typeof clipboard.writeText === 'function') {
          copied = true;
          clipboard.writeText(res.code).catch(() => { /* the selected field is the fallback */ });
        }
      } catch { /* the selected field is the fallback */ }
      const copiedMessage = startsAtZero ? 'Code copied — paste it to open this ship and starting rules.'
        : 'Code copied — pasting it elsewhere reproduces this seed, build, and rules.';
      shareNote.textContent = copied ? copiedMessage : 'Code ready in the field — copy it from there.';
      cue('confirm');
    });
    codeRow.appendChild(copyCode);
    const ghostRow = el('div', 'k-words k-words--row sf-crd-share');
    const ghostInput = el('input', 'k-input sf-crd-ghost-code');
    ghostInput.type = 'text';
    ghostInput.inputMode = 'text';
    ghostInput.spellcheck = false;
    ghostInput.autocomplete = 'off';
    ghostInput.setAttribute('aria-label', 'Ghost share code');
    ghostInput.placeholder = 'SFG1-…';
    paintInput(ghostInput);
    const addGhost = word('Add ghost', 'k-word--fine');
    paintKey(addGhost, 'small');
    addGhost.addEventListener('click', () => {
      const res = importGhostShareText(ghostInput.value);
      if (!res.ok) {
        shareNote.textContent = res.error;
        cue('deny');
        return;
      }
      try { doorProfile = loadCrucibleMeta(); } catch { /* keep the prior read */ }
      // Point the door at the ghost's seed so its race offer resolves immediately.
      freeSeed = String(res.seed);
      seedInput.value = freeSeed;
      seedCustom = true;
      ghostInput.value = '';
      shareNote.textContent = res.alreadyPresent
        ? `Ghost ${res.hash} was already on this machine.`
        : `Ghost ${res.hash} added — ${res.frameCount} frames on seed ${res.seed}.`;
      cue('confirm');
      syncMode();
    });
    ghostRow.appendChild(ghostInput);
    ghostRow.appendChild(addGhost);
    shareBody.appendChild(codeRow);
    shareBody.appendChild(ghostRow);
    shareBody.appendChild(shareNote);

    // INF-039: the practice room — a fixed sling arrangement on the door, not a setup. One
    // heavy anchor, two inert targets, the physics kit, one fixed seed. It launches into
    // live flight through the ordinary sandbox route, but the preset grants nothing, inert
    // targets pay nothing, and no survival run means no results settle and no records file.
    // Relaunching rebuilds the identical room, which is the reset.
    {
      const practicePreset = SCENARIO_PRESETS.find((preset) => preset && preset.id === 'sling_practice');
      if (practicePreset) {
        const practiceRow = el('div', 'k-row sf-crd-practice');
        const practiceWord = word('Practice room', 'k-word--emph');
        practiceWord.setAttribute('aria-label', 'Practice room: sling range. No records, no rewards. Rope, reel, and throw on screen. Relaunch to reset.');
        // Hover/focus dwell on the door is real warm lead — the preset's sector + hull are
        // fixed, so arm the same embark speculation the click re-arms at request time (the
        // renderer latches by signature, repeat arms are near-free).
        const armPracticeSpec = () => emitSandboxEmbarkSpeculation(ctx.bus, practicePreset.config);
        practiceWord.addEventListener('pointerenter', armPracticeSpec);
        practiceWord.addEventListener('focus', armPracticeSpec);
        practiceWord.addEventListener('click', () => {
          cue('confirm');
          notePracticeLaunch(ctx);
          requestSandboxGame(ctx.bus, buildSandboxLaunchConfig(practicePreset.config));
        });
        practiceRow.appendChild(practiceWord);
        practiceRow.appendChild(el('p', 'k-t-fine k-38', practicePreset.description));
        settings.appendChild(practiceRow);
      }
    }

    // M20 is an authored trial under the ordinary Crucible door, with the same build and seed.
    const conveyorTrial = SURVIVAL_TRIAL_BY_RULESET[POWERED_CONVEYOR_RULESET];
    const conveyorRow = el('div', 'k-row sf-crd-practice');
    const conveyorButton = word('Launch conveyor trial', 'k-word--emph');
    conveyorButton.setAttribute('aria-label', `${conveyorTrial.label}: launch the Foundry conveyor trial with this build and seed`);
    paintKey(conveyorButton, 'small');
    conveyorButton.addEventListener('click', () => launchCurrent(POWERED_CONVEYOR_RULESET));
    conveyorRow.appendChild(conveyorButton);
    conveyorRow.appendChild(el('p', 'k-t-fine k-38', `${conveyorTrial.label}. ${conveyorTrial.blurb}`));
    settings.appendChild(conveyorRow);

    // RC-CRUCIBLE-DOOR (row 481): the door opens both ways — the last Adventure death files a
    // note in the Crucible meta, and this row turns it into a seeded drill. It launches as a
    // practice run: no records, no rewards, nothing carried back. Same receipt, same seed.
    {
      const drill = doorProfile ? runWhatKilledYouOffer(doorProfile) : null;
      if (drill) {
        const drillRow = el('div', 'k-row sf-crd-practice');
        const drillWord = word('Run what killed you', 'k-word--emph');
        const who = drill.attacker || 'unidentified fire';
        drillWord.setAttribute('aria-label', `Run what killed you: a seeded drill of your last Adventure death (${who}). Practice — no records, no rewards.`);
        paintKey(drillWord, 'small');
        drillWord.addEventListener('click', () => {
          daily = false; weekly = false; pendingShare = null;
          ruleset = SWARM_RULESET;
          seedInput.value = String(drill.seed);
          freeSeed = seedInput.value;
          seedCustom = true;
          raceGhost = false;
          practiceQueued = true;
          syncMode();
          syncGhost();
          cue('confirm');
          launchCurrent();
        });
        drillRow.appendChild(drillWord);
        drillRow.appendChild(el('p', 'k-t-fine k-38',
          `${who}${drill.weapon ? ` · ${drill.weapon}` : ''} ended the last Adventure. Its seed waits in the room — a drill, so nothing carries back.`));
        settings.appendChild(drillRow);
      }
    }

    // The record goes last, below the three settings: the door's job is to start a run, and the
    // reason to start another one is context for that, not a competitor for it. Reading the
    // profile must never be able to stop the door opening, so a broken or absent profile just
    // omits the record.
    let corner = null;
    try {
      if (doorProfile) {
        const records = el('details', 'sf-crd-records');
        const recSum = el('summary', 'k-t-fine fh-legend', 'Records & challenges');
        paintLegend(recSum, false);
        records.appendChild(recSum);
        let todayBoard = renderTodayBoard(doorProfile, dailySnapshot.dateKey);
        records.appendChild(todayBoard);
        let recordRows = renderRecordRows(doorProfile, { onPractice: practiceFromLine });
        records.appendChild(recordRows);
        let localBoard = renderCabinetBoard(rootEl.ownerDocument || document, doorProfile);
        records.appendChild(localBoard);
        // RC-CRUCIBLE-DOOR (row 481): Case Files of beaten champions and the Grudge Ledger of
        // top causes of death — both read the same filed history the board above does.
        // Built through one builder each so the entry refresh below can swap them whole
        // when the authoritative profile changed while this door stayed cached.
        const buildCaseBlock = (profile) => {
          const cases = caseFilesFor(profile);
          if (!cases.length) return null;
          const block = el('div', 'sf-crd-casefiles');
          block.appendChild(el('p', 'k-t-fine fh-legend', 'Case Files'));
          for (const row of cases) {
            block.appendChild(el('p', 'k-t-fine k-38',
              `${row.label} — beaten ${row.count === 1 ? 'once' : `${row.count} times`}.`));
          }
          return block;
        };
        const buildGrudgeBlock = (profile) => {
          const grudges = grudgeLedgerFor(profile);
          if (!grudges.length) return null;
          const block = el('div', 'sf-crd-grudges');
          block.appendChild(el('p', 'k-t-fine fh-legend', 'Grudge Ledger'));
          for (const row of grudges) {
            block.appendChild(el('p', 'k-t-fine k-38',
              `${row.attacker}${row.weapon ? ` · ${row.weapon}` : ''} ×${row.count}`));
          }
          return block;
        };
        // Row 475 — the Trick Book: all seventeen named tricks, proven ones marked by the
        // filed Best Lines. The book always lists the full menu; proof is the margin note.
        const buildTrickBookBlock = (profile) => {
          const book = trickBookFor(profile);
          if (!book.length) return null;
          const block = el('div', 'sf-crd-trickbook');
          const provenCount = book.filter((row) => row.proven).length;
          block.appendChild(el('p', 'k-t-fine fh-legend',
            `Trick Book — ${provenCount} of ${book.length} proven`));
          for (const row of book) {
            const marks = row.variants.length ? ` · ${row.variants.join(', ')}` : '';
            block.appendChild(el('p', 'k-t-fine k-38',
              `${row.proven ? '✓' : '·'} ${row.name}${row.family ? ` (${row.family})` : ''}${marks}`));
          }
          return block;
        };
        let caseBlock = buildCaseBlock(doorProfile);
        if (caseBlock) records.appendChild(caseBlock);
        let grudgeBlock = buildGrudgeBlock(doorProfile);
        if (grudgeBlock) records.appendChild(grudgeBlock);
        let bookBlock = buildTrickBookBlock(doorProfile);
        if (bookBlock) records.appendChild(bookBlock);
        this._refreshCabinetBoard = () => {
          const profile = loadCrucibleMeta();
          const nextToday = renderTodayBoard(profile, dailySnapshot.dateKey);
          records.replaceChild(nextToday, todayBoard); todayBoard = nextToday;
          const nextRows = renderRecordRows(profile, { onPractice: practiceFromLine });
          records.replaceChild(nextRows, recordRows); recordRows = nextRows;
          const next = renderCabinetBoard(rootEl.ownerDocument || document, profile);
          records.removeChild(localBoard); localBoard = next; records.appendChild(localBoard);
          const swapBlock = (current, nextBlock) => {
            if (current && nextBlock) { records.replaceChild(nextBlock, current); return nextBlock; }
            if (current) { records.removeChild(current); return null; }
            if (nextBlock) { records.appendChild(nextBlock); return nextBlock; }
            return null;
          };
          caseBlock = swapBlock(caseBlock, buildCaseBlock(profile));
          grudgeBlock = swapBlock(grudgeBlock, buildGrudgeBlock(profile));
          bookBlock = swapBlock(bookBlock, buildTrickBookBlock(profile));
        };
        stage.appendChild(records);
        // r2: a short plate shortens the caption so the row stays above the fold.
        if (typeof matchMedia === 'function') {
          try {
            const shortMq = matchMedia('(max-height: 800px)');
            const applyRecSum = () => { recSum.textContent = shortMq.matches ? 'Records \u203a' : 'Records & challenges'; };
            applyRecSum();
            if (typeof shortMq.addEventListener === 'function') shortMq.addEventListener('change', applyRecSum);
          } catch { /* the full caption stands */ }
        }
      }
    } catch (err) {
      if (typeof console !== 'undefined' && console.warn) {
        console.warn('[crucible] record band skipped:', err && err.message ? err.message : err);
      }
    }
    rootEl.appendChild(stage);
    if (corner) rootEl.appendChild(corner);

    // r2: Left/Right orbit a tile row, wrapping at its ends. The arena carousel selects as
    // it orbits (each room cross-fades the hero); mode and build only move focus — their tiles
    // include toggles and locks that must never fire from passing through. The station scale's
    // needle follows aria-pressed on its spring (amber while the row holds focus, bone without).
    function orbitRow(row, { select = false } = {}) {
      if (!row || typeof row.addEventListener !== 'function') return;
      row.addEventListener('keydown', (event) => {
        if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
        if (typeof row.querySelectorAll !== 'function' || typeof document === 'undefined') return;
        const buttons = [...row.querySelectorAll('button')].filter((b) => !b.disabled);
        if (!buttons.length) return;
        const here = buttons.indexOf(document.activeElement);
        const step = event.key === 'ArrowRight' ? 1 : -1;
        const next = here < 0
          ? buttons[step > 0 ? 0 : buttons.length - 1]
          : buttons[(here + step + buttons.length) % buttons.length];
        if (!next) return;
        event.preventDefault();
        if (typeof next.focus === 'function') next.focus();
        if (select && typeof next.click === 'function') next.click();
      });
    }
    orbitRow(modes);
    orbitRow(hulls);
    orbitRow(arenas, { select: true });

    // .k-foot — Enter as one word (the mode's verb), Back.
    const foot = el('footer', 'k-foot sf-crd-foot');
    const footWords = el('ul', 'k-words k-words--row');
    footWords.setAttribute('aria-label', 'Swarm');
    let trainingOpening = false;
    let wagerPopupOpen = false;
    async function launchCurrent(trialRuleset = null) {
      if (launching) return;
      const conveyor = trialRuleset === POWERED_CONVEYOR_RULESET || ruleset === POWERED_CONVEYOR_RULESET;
      const chosenStarterId = conveyor ? starterId : currentStarterId();
      const launchRuleset = conveyor ? POWERED_CONVEYOR_RULESET : ruleset;
      const launchArenaId = conveyor ? CRUCIBLE_ARENA_ID : arenaId;
      const bareHull = typeof chosenStarterId === 'string' && chosenStarterId.startsWith('hull:');
      if (!bareHull && !isStarterAvailable(doorProfile, chosenStarterId)) {
        cue('deny');
        return;
      }
      // SWARM-06: a swarmEarned hull the ledger has not proven refuses at launch the same
      // way it refused the click — a restored or hand-staged starter can land here without
      // ever passing the locked word's deny.
      if (bareHull) {
        const pickDef = SHIPS.find((row) => row && row.id === chosenStarterId.slice(5));
        if (pickDef && pickDef.swarmEarned && !swarmCrossoverEarned(pickDef.swarmEarned)) {
          hullSentence.dataset.kind = 'earn';
          hullSentence.textContent = `${pickDef.name} is earned, not picked — a Swarm run proves it first.`;
          cue('deny');
          return;
        }
      }
      // The stake lands on the validated setup (requestCrucibleRun reads setup.swarmStake).
      // Daily rides Contender — a shared challenge does not get a purse choice; the same
      // shared-challenge law keeps a daily's Threat list empty.
      const launchStake = daily ? null : stake;
      const launchThreats = daily ? null : activeThreatPicks();
      const setup = bareHull
        ? crucibleHullSetupFor({
          hullId: chosenStarterId.slice(5),
          seed: normalizeSeed(seedInput.value),
          arenaId: launchArenaId,
          ruleset: launchRuleset,
          swarmStake: launchStake,
          swarmThreats: launchThreats,
          startWave: conveyor ? 1 : startWave,
        })
        : crucibleSetupFor({
          starterId: chosenStarterId,
          seed: normalizeSeed(seedInput.value),
          arenaId: launchArenaId,
          ruleset: launchRuleset,
          swarmStake: launchStake,
          swarmThreats: launchThreats,
          startWave: conveyor ? 1 : startWave,
        });
      if (!setup.ok || !setup.value) {
        cue('deny');
        ctx.bus.emit('toast', { text: 'Swarm setup invalid', kind: 'error', ttl: 4 });
        return;
      }
      // Owner 2026-12-11 flow: ship and room are picked HERE, then the Threat wager popup
      // shows right before the drop-in. Ordinary Swarm only — a daily, a shared challenge,
      // practice and the conveyor already carry their terms and fly as picked. The popup is
      // seeded with this screen's Threat picks; Back/Esc stays on the setup screen.
      // Single-fire from here: the setup is proven, so latch until the request lands
      // (or the player backs out of the wager). onShow unlatches on the next entry.
      launching = true;
      let wagerThreats = null;
      if (launchRuleset === SWARM_RULESET && !conveyor && !daily && !practiceQueued && !pendingShare) {
        const terms = doorChallengeTerms();
        const sharedTerms = !!(terms.weeklyMutatorId || terms.challengeMutators.length || terms.shareDailyKey);
        if (!sharedTerms) {
          if (wagerPopupOpen) { launching = false; return; }
          wagerPopupOpen = true;
          let answer = null;
          try {
            const { openSwarmRunCard } = await import('./mainMenu.js');
            answer = await openSwarmRunCard(SWARM_THREATS, launchThreats || []);
          } catch { answer = null; }
          wagerPopupOpen = false;
          if (!answer || !answer.play) { launching = false; return; }
          wagerThreats = Array.isArray(answer.threats) ? answer.threats : [];
        }
      }
      cue('confirm');
      if (launchRuleset === SWARM_RULESET && launchStake) rememberSwarmStake(launchStake);
      const payload = { ...setup.value };
      if (wagerThreats) payload.swarmThreats = wagerThreats;
      if (!conveyor && zeroScrapOpening()) payload.zeroScrapOpening = true;
      const offer = currentGhostOffer();
      let ghostHash = !conveyor && raceGhost && offer.available ? offer.hash : null;
      // PQ-160.02: a code-named ghost races when its block was imported to this machine.
      if (!conveyor && ghostHash == null && pendingShare && pendingShare.ghostHash != null
        && lastGhostRowByHash(doorProfile, pendingShare.ghostHash)) {
        ghostHash = pendingShare.ghostHash;
      }
      if (ghostHash != null) payload.ghostHash = ghostHash;
      payload.openingLesson = !conveyor && trainingOpening && trainingApplies();
      if (!conveyor && pendingShare?.wreck) payload.wreck = pendingShare.wreck;
      const { weeklyMutatorId, challengeMutators, shareDailyKey } = conveyor
        ? { challengeMutators: [] } : doorChallengeTerms();
      payload.challengeMutators = challengeMutators;
      if (!conveyor && practiceQueued) payload.practice = true;
      if (weeklyMutatorId) payload.weeklyMutatorId = weeklyMutatorId;
      if (!conveyor && (daily || weeklyMutatorId || challengeMutators.length || shareDailyKey)) {
        const dateKey = daily ? dailySnapshot.dateKey : shareDailyKey;
        if (dateKey) payload.dailyDateKey = dateKey;
        payload.challengeRuleset = daily ? SWARM_RULESET : ruleset;
      }
      if (!requestSharedCrucibleRun(ctx.bus, payload, launchRuleset)) launching = false;
    }
    const training = word('Start with one enemy · Off', 'k-word');
    paintKey(training, 'small');
    training.setAttribute('aria-label', 'Start with one enemy');
    const trainingApplies = () => startWave === 1 && doorChallengeTerms().challengeMutators.length === 0
      && canChooseSwarmOpeningLesson({
        ruleset, daily, weekly, raceGhost, practiceQueued,
        pendingShare: pendingShare?.zeroScrapOpening ? null : pendingShare,
      });
    syncTrainingChoice = () => {
      const enabled = trainingApplies();
      const on = enabled && trainingOpening;
      training.textContent = on ? 'Start with one enemy, then the wave · On'
        : startWave > 1 ? 'Start with one enemy · Round 1 only' : 'Start with one enemy · Off';
      training.disabled = !enabled;
      training.setAttribute('aria-pressed', String(on));
      training.setAttribute('aria-disabled', enabled ? 'false' : 'true');
      training.title = enabled
        ? 'The rest of Round 1 arrives when the first enemy is out of the fight or after 45 seconds.'
        : 'Available when starting at Round 1 in ordinary Swarm.';
      training.setAttribute('aria-description', training.title);
    };
    syncTrainingChoice();
    training.addEventListener('click', () => {
      if (!trainingApplies()) return;
      trainingOpening = !trainingOpening;
      syncTrainingChoice();
      cue('confirm');
    });
    addWord(footWords, training);
    const enter = word('Launch Swarm', 'k-word--emph k-word--primary sf-swarm-enter-key');
    enterButton = enter;
    paintKey(enter, 'hazard');
    enter.addEventListener('click', () => {
      launchCurrent();
    });
    addWord(footWords, enter);
    // SAVE-AND-SOAK-1 Part B — the interrupted run's word on the foot row. It appears only
    // while a Swarm record survives and only on Swarm's own door: the record replays the
    // round it names — seed, room, hull and kit, purse and pilot — through the ordinary
    // launch route, beside starting a fresh run.
    let resumeRec = (() => {
      try { return swarmResumeFor(loadCrucibleMeta()); } catch { return null; }
    })();
    let resumeFootWord = null;
    let backFootItem = null;
    // The slot is authoritative storage, not this mount's snapshot: every read below goes
    // back to it, so a checkpoint consumed, completed or replaced since mount can neither
    // be offered nor launched from a word built in an earlier entry.
    const readResumeNow = () => {
      let fresh = null;
      try { fresh = swarmResumeFor(loadCrucibleMeta()); } catch { fresh = null; }
      resumeRec = fresh;
      return fresh;
    };
    paintResumeFoot = () => {
      const show = !!resumeRec && ruleset === SWARM_RULESET;
      if (show && !resumeFootWord) {
        resumeFootWord = word(`Resume run — Round ${resumeRec.wave}`, 'k-word--emph k-word--primary');
        paintKey(resumeFootWord, 'legend');
        resumeFootWord.addEventListener('click', launchResume);
        addWord(footWords, resumeFootWord);
        const li = resumeFootWord.parentNode;
        if (li && backFootItem && backFootItem.parentNode === footWords) {
          try { footWords.insertBefore(li, backFootItem); } catch { /* append order stands */ }
        }
      }
      if (!show) {
        if (resumeFootWord) {
          const li = resumeFootWord.parentNode;
          if (li && li.parentNode) li.parentNode.removeChild(li);
          else if (resumeFootWord.parentNode) resumeFootWord.parentNode.removeChild(resumeFootWord);
          resumeFootWord = null;
        }
        return;
      }
      resumeFootWord.textContent = `Resume run — Round ${resumeRec.wave}`;
      resumeFootWord.title = `Pick the interrupted run back up at the start of Round ${resumeRec.wave}`
        + ' — your seed, room, hull, kit and Scrap as the round began.';
      resumeFootWord.setAttribute('aria-label',
        `Resume run — round ${resumeRec.wave}. Restarts the interrupted Swarm run at the beginning of round ${resumeRec.wave}.`);
    };
    const resumeOffer = () => resumeRec ? {
      label: `Resume round ${resumeRec.wave}`,
      title: `Pick the interrupted run back up at the start of round ${resumeRec.wave}.`,
      onClick: launchResume,
    } : null;
    const refreshFrontProfile = () => this._front?.refreshProfile({
      resume: resumeOffer(), exotic: swarmDoorExotic(),
    });
    const launchResume = () => {
      if (launching) return;
      const current = readResumeNow();
      const setup = current ? swarmResumeSetup(current) : null;
      if (!setup) {
        paintResumeFoot();
        refreshFrontProfile();
        cue('deny');
        ctx.bus.emit('toast', { text: 'The interrupted run cannot be rebuilt — start fresh.', kind: 'error', ttl: 5 });
        return;
      }
      launching = true;
      cue('confirm');
      if (!requestSharedCrucibleRun(ctx.bus, setup, SWARM_RULESET)) launching = false;
    };
    paintResumeFoot();
    // The one way back, drawn by the deckplate sheet like every screen's (keycap + ESC chip).
    const back = word('Back', 'k-word--emph sf-back');
    back.setAttribute('aria-label', back.textContent);
    // Behind More, Back returns to the front; on the front it leaves the screen.
    back.addEventListener('click', () => {
      cue('close');
      if (door._front && door._doorView === 'more') { door._showFront?.(); return; }
      ctx.bus.emit('ui:popScreen', {});
    });
    addWord(footWords, back);
    backFootItem = back.parentNode;
    foot.appendChild(footWords);
    // r2: the door documents its input — one quiet line under the keys.
    foot.appendChild(el('p', 'k-t-fine orr-door-hint', '\u2190 \u2192 choose \u00b7 Enter launch'));
    rootEl.appendChild(foot);

    syncMode();
    preparation = createCruciblePreparation({ root: rootEl, stage, title, foot, enter,
      onPreviewVisibility: visible => this._cabinetAttract?.setVisible(visible && door._doorView !== 'play'),
      read: () => ({ starterId: currentStarterId(), hullFirst: hullFirstSwarm(), zeroScrapOpening: zeroScrapOpening(), arenaId, arenaLabel: (arenaDescriptions[arenaId] || [])[0] || arenaId, ruleset, daily, dailySnapshot, weekly, stake, weeklyMutatorId: doorChallengeTerms().weeklyMutatorId, seed: seedInput.value }) });
    this._preparation = preparation;

    // THE FRONT (04_SWARM.md §7): the Foundry's key art, one PLAY, and three remembered picks —
    // room, difficulty, ship (with its free starting gun). PLAY reaches round 1 in one press:
    // zero Scrap, the gun fitted during the load, the room's Course seed. Everything else the
    // door holds stays whole behind More.
    this._front = null;
    this._doorView = 'more';
    if (preparation) {
      const doorPick = lastSwarmDoorPick();
      const playArenaOpen = (id) => doorArenaIds.includes(id)
        && !crucibleArenaLadderLocked(doorProfile && doorProfile.ladder, id);
      const playArenas = () => COMBAT_LAB_ARENAS.filter((a) => playArenaOpen(a.id));
      const playHulls = () => hullChoices.filter((choice) => choice.earned);
      // No Swarm launch yet this session: the picks the player last flew lead.
      if (!(previous && lastCrucibleRuleset() === SWARM_RULESET)) {
        if (doorPick.arenaId && playArenaOpen(doorPick.arenaId)) arenaId = doorPick.arenaId;
        if (doorPick.hullId && playHulls().some((c) => c.hullId === doorPick.hullId)) swarmShipId = `hull:${doorPick.hullId}`;
      }
      if (!playArenaOpen(arenaId)) arenaId = CRUCIBLE_ARENA_ID;
      const playHullId = () => (String(swarmShipId).startsWith('hull:') ? String(swarmShipId).slice(5) : SWARM_DEFAULT_HULL_ID);
      // TRAITS-UI-1: the front's ship choice is the three New Game starters, not the 14-hull
      // carousel. A remembered hull that is not in that trio (an older pick, or a hull bought from
      // the hangar) is not silently flown here: the door falls back to the first starter, and the
      // full hull list stays available behind More.
      const doorStarters = swarmDoorStarterCards();
      const doorStarterByHull = new Map(doorStarters.map((card) => [card.shipId, card]));
      if (!doorStarterByHull.has(playHullId())) {
        const remembered = doorStarters.find((card) => card.shipId === doorPick.hullId);
        swarmShipId = `hull:${(remembered || doorStarters[0]).shipId}`;
      }
      playGun = swarmDoorGunFor(playHullId(), doorPick)?.defId || null;
      const playSwarm = () => {
        if (launching) return;
        const hullId = playHullId();
        const setup = swarmPlaySetup({ arenaId, hullId, gunDefId: playGun, stake });
        if (!setup || !playHulls().some(choice => choice.hullId === hullId)
            || setup.hullId !== hullId || setup.arenaId !== arenaId || !playGun
            || setup.retryOpeningEquipment?.gun?.defId !== playGun) {
          cue('deny');
          ctx.bus.emit('toast', { text: 'That setup is unavailable. Choose another ship, arena or gun.', kind: 'error', ttl: 4 });
          return;
        }
        launching = true;
        cue('confirm');
        rememberSwarmStake(stake);
        rememberSwarmDoorPick({ arenaId: setup.arenaId, hullId, gunDefId: setup.retryOpeningEquipment?.gun?.defId || null });
        if (!requestSharedCrucibleRun(ctx.bus, setup, SWARM_RULESET)) launching = false;
      };
      const front = createSwarmPlayFront({
        root: rootEl,
        pitch: SWARM_FRONT_PITCH,
        // A pilot with no finished run meets a picture, one line and Launch. Read on every paint,
        // from the profile the door reloads on each visit, so the choices arrive after the first run.
        first: () => swarmDoorIsFirst(doorProfile) && !askedForChoices.has(ctx.bus),
        art: () => swarmArenaArtUrl(arenaId) || kitUrl(MODE_TILE.swarm.replace(/\.png$/, '@2x.png')),
        roomName: () => (arenaDescriptions[arenaId] || [])[0] || '',
        // TRAITS-UI-1: the ship choice is the New Game yard ring and the six-bar sheet, offering
        // exactly `NEW_GAME_STARTERS`. The trio comes from that one list, so a retuned starter or a
        // different heavy hull lands here with no second roster to update. The Saucer is the locked
        // goal below the bars; the full hull list still lives behind More.
        ship: {
          starters: doorStarters.map((card) => ({
            ...card,
            art: hullPosterUrl(card.shipId, 'hero') || hullPosterUrl(card.shipId, 'jig'),
          })),
          exotic: swarmDoorExotic(),
          chosen: () => (doorStarterByHull.get(playHullId()) || doorStarters[0]).starterId,
          sheetFor: (starterId) => swarmDoorSheetForStarterId(starterId, playGun),
          choose: (starterId) => {
            if (launching) return;
            const card = doorStarters.find((entry) => entry.starterId === starterId);
            if (!card) return;
            swarmShipId = `hull:${card.shipId}`;
            kitPicked = false;
            playGun = swarmDoorGunFor(card.shipId)?.defId || null;
            cue('confirm');
            syncHull();
            syncGhost();
          },
          rechoose: () => cue('confirm'),
        },
        picks: [
          {
            id: 'gun', label: 'Starting gun', sub: true,
            rig: () => ({
              hullId: playHullId(),
              sheetFor: id => swarmDoorSheetForStarterId((doorStarterByHull.get(playHullId()) || doorStarters[0]).starterId, id),
              setPilot: pilotId => { rememberSwarmDoorPick({ pilotId }); cue('confirm'); },
            }),
            options: () => swarmOpeningGuns(playHullId()).map(g => ({ ...g, value: g.defId })),
            value: () => playGun,
            choose: (id) => { playGun = id; cue('confirm'); },
          },
          {
            id: 'arena', label: 'Arena',
            options: () => playArenas().map((a) => ({ value: a.id, name: arenaDescriptions[a.id][0], line: arenaDescriptions[a.id][1] })),
            value: () => arenaId,
            choose: (id) => { arenaId = id; cue('confirm'); syncArena(); },
          },
          {
            id: 'difficulty', label: 'Difficulty',
            options: () => SWARM_STAKES.map((s) => ({ value: s.id, name: s.label, line: s.line })),
            value: () => stake,
            choose: (id) => { stake = id; cue('confirm'); syncStake(); syncGhost(); },
          },
        ],
        onPlay: playSwarm,
        onMore: () => { cue('open'); door._showMore?.(); },
        onBack: () => { cue('close'); ctx.bus.emit('ui:popScreen', {}); },
        resume: resumeOffer(),
      });
      if (front) {
        this._front = front;
        this._playSwarm = playSwarm;
        // The goal line under the Play key: best round, next unlock, banked checkpoint —
        // read fresh from the profile on every arrival at the front.
        const doorGoal = el('div', 'sf-door-goal');
        const paintDoorGoal = () => {
          try { doorProfile = loadCrucibleMeta(); } catch { /* keep the prior read */ }
          // Nothing to chase is named until a run is in the book.
          const lines = swarmDoorIsFirst(doorProfile) ? [] : doorGoalLines(doorProfile, doorProfile && doorProfile.ladder);
          doorGoal.textContent = '';
          doorGoal.hidden = !lines.length;
          for (const line of lines) doorGoal.appendChild(el('p', 'sf-door-goal__line', line));
        };
        if (front.play && front.play.parentNode) {
          front.play.parentNode.insertBefore(doorGoal, front.play.nextSibling);
        }
        paintDoorGoal();
        this._paintDoorGoal = paintDoorGoal;
        const setView = (view) => {
          door._doorView = view;
          rootEl.dataset.doorView = view;
          rootEl.setAttribute('aria-labelledby', view === 'play' ? 'sf-play-title' : 'sf-crucible-title');
          // The game builds this door ahead of time: nothing is hung or turned until it is on the glass.
          this._front?.setActive?.(this._embarkSpecActive && view === 'play');
          // More stands at the same wall: the bay hangs behind the setup pages while they are open.
          if (view === 'more' && !this._wall) this._wall = isPhone() ? null : mountPlace(rootEl, 'pit-bay', { drift: false });
          else if (view !== 'more') { this._wall?.dispose(); this._wall = null; }
          this._cabinetAttract?.setVisible(view !== 'play' && !!preparation.previewVisible);
        };
        this._showFront = () => {
          // The front always plays Swarm: coming back from More drops any other mode's pick.
          setView('play');
          paintDoorGoal();
          front.update();
          const repair = repairPick.get(ctx.bus);
          repairPick.delete(ctx.bus);
          front.focus(repair);
        };
        this._showMore = () => {
          setView('more');
          preparation.show(0);
          preparation.focus();
        };
        // Behind More, Esc comes back to the front before anything else can close the screen.
        rootEl.addEventListener('keydown', (event) => {
          if (event.key !== 'Escape' || door._doorView !== 'more' || event.repeat) return;
          event.preventDefault(); event.stopPropagation();
          cue('close');
          this._showFront();
        });
        setView('play');
        syncArena(); syncHull(); syncStake();
        front.update();
      }
    }
    // The door unit's composition sheet lands after the prep sheet so its fixes win the cascade
    // (crucible-doorLayouts.js documents what it carries).
    injectCrucibleDoorLayouts(rootEl.ownerDocument || document);
    this._cabinetAttract = createCabinetAttract({ host: preparation?.attractHost,
      tape: SWARM_CABINET_ATTRACT_TAPE, reducedMotion: () => !canAnimate() || orreryMotionReduced() });
    this._cabinetAttract.setVisible(!!preparation?.previewVisible && door._doorView !== 'play');
    this._refreshDaily = () => { dailySnapshot = cabinetDailySnapshot(); syncMode(); preparation?.update(); };
    // Every entry re-reads the authoritative profile: the door stays cached across menu
    // visits (Back, a save load, a prewarm), and none of those paths remounts it. A run
    // boundary still remounts fresh via releaseScreen on exit-to-menu; this covers the rest.
    this._refreshDoorState = () => {
      // Entry is a new authoritative context: a share code pasted under a previous
      // showing (previous pilot/session) must not ride this entry's launch terms.
      // The only non-null setter is the Use-code click handler, which runs after
      // entry, so same-showing paste→launch is unchanged.
      pendingShare = null;
      try {
        try { doorProfile = loadCrucibleMeta(); } catch { /* keep the prior read */ }
        for (const choice of hullChoices) {
          if (choice.swarmEarned) choice.earned = swarmCrossoverEarned(choice.swarmEarned);
        }
        if (!String(starterId).startsWith('hull:') && !isStarterAvailable(doorProfile, starterId)) {
          starterId = 'ricochet_runner';
          kitPicked = false;
        }
        if (ruleset === 'boss_circuit') ruleset = CRUCIBLE_DEFAULT_RULESET;
        const shipChoice = hullChoices.find((c) => c.id === swarmShipId);
        if (!shipChoice || !shipChoice.earned) {
          const fallback = hullChoices.find((c) => c.earned && c.hullId === 'ship_hornet')
            || hullChoices.find((c) => c.earned);
          if (fallback) {
            swarmShipId = fallback.id;
            playGun = swarmDoorGunFor(fallback.hullId)?.defId || null;
          }
        }
        // Hulls earned since mount join the ship row; the Any-hull locks repaint from the
        // live ledger (their clicks already re-read choice.earned).
        for (const choice of hullChoices) {
          if (!choice.earned) continue;
          if (swarmShipButtons.some((c) => c.dataset.starterId === choice.id)) continue;
          const card = choiceTile(choice.name, 'sf-crd-hull', '', 'hull');
          card.dataset.starterId = choice.id;
          card.dataset.tileFit = 'fill';
          card.addEventListener('click', () => {
            swarmShipId = choice.id;
            kitPicked = false;
            cue('confirm');
            syncHull();
            syncGhost();
          });
          swarmShipButtons.push(card);
          const nextChoice = hullChoices.slice(hullChoices.indexOf(choice) + 1).find((c) => c.earned);
          const nextCard = nextChoice && swarmShipButtons.find((c) => c.dataset.starterId === nextChoice.id);
          if (nextCard && nextCard.parentNode && nextCard.parentNode.parentNode) {
            const li = el('li');
            li.appendChild(card);
            nextCard.parentNode.parentNode.insertBefore(li, nextCard.parentNode);
          } else {
            addWord(hulls, card);
          }
        }
        for (const button of hullButtons) {
          const choice = hullChoices.find((c) => `hull:${c.hullId}` === button.dataset.starterId);
          if (!choice) continue;
          const locked = !!(choice.swarmEarned && !choice.earned);
          let badge = button.querySelector && button.querySelector('.sf-crd-lock');
          if (locked) {
            button.dataset.locked = '1';
            button.title = `${choice.name} — ${choice.earnText || 'Earned in Swarm.'}`;
            button.setAttribute('aria-label', `${choice.name} — locked. ${choice.earnText || 'Earned in Swarm.'}`);
            if (!badge) {
              badge = el('span', 'sf-crd-lock');
              const mark = dpIcon('lock', 14, { className: 'sf-crd-lock-glyph' });
              if (mark && typeof badge.insertAdjacentHTML === 'function') badge.insertAdjacentHTML('beforeend', mark);
              badge.setAttribute('aria-hidden', 'true');
              button.appendChild(badge);
            }
          } else {
            delete button.dataset.locked;
            button.title = `${choice.name} — bare hull, ${counted(choice.slotCount, 'hardpoint', 'hardpoints')}`;
            button.removeAttribute('aria-label');
            if (badge && badge.parentNode) badge.parentNode.removeChild(badge);
          }
        }
        // The Pact reconciles BEFORE syncLadder/syncMode read the selection: prune
        // unearned ids from the set the launch payload is built from, drop their
        // words, add newly earned ones, and repaint pressed state.
        const earnedNow = availableOptions(doorProfile);
        const earnedChoices = pactChoicesFor(earnedNow);
        const earnedIds = new Set(earnedChoices.map((c) => c.id));
        for (const id of [...selectedModifiers]) {
          if (!earnedIds.has(id)) selectedModifiers.delete(id);
        }
        if (pactListEl) {
          const present = new Set();
          for (const button of pactListEl.querySelectorAll('.sf-crd-modifier')) {
            const id = button.dataset.modifierId;
            present.add(id);
            if (!earnedIds.has(id)) {
              const li = button.parentNode;
              if (li && li.parentNode === pactListEl) pactListEl.removeChild(li);
              else if (button.parentNode) button.parentNode.removeChild(button);
              continue;
            }
            const on = selectedModifiers.has(id);
            button.setAttribute('aria-pressed', String(on));
            if (button.classList && typeof button.classList.toggle === 'function') {
              button.classList.toggle('is-on', on);
            }
          }
          for (const choice of earnedChoices) {
            if (!present.has(choice.id)) addWord(pactListEl, pactButtonFor(choice));
          }
          if (pactRowItem) {
            pactRowItem.hidden = earnedIds.size === 0;
            if (pactRowItem.style) pactRowItem.style.display = earnedIds.size === 0 ? 'none' : '';
          }
        } else if (earnedIds.size) {
          const modBody = settingRow('Pact', 'sf-crd-row--modifiers');
          pactRowItem = modBody.parentNode;
          pactListEl = el('ul', 'k-words k-words--row sf-crd-modifiers');
          pactListEl.setAttribute('aria-label', 'Pact: stack earned rule changes');
          modBody.appendChild(el('p', 'k-sentence', 'Stack the rules you want to face. Copy code carries the whole pact.'));
          for (const choice of earnedChoices) addWord(pactListEl, pactButtonFor(choice));
          modBody.appendChild(pactListEl);
          // settingRow() appended the row to the mount-time settings list, which the
          // preparation sheet has since emptied into its panels (stage.replaceChildren
          // detaches it) — anchoring there strands the row in detached DOM. Anchor on
          // the hull row in its LIVE parent instead (preparation keeps hull+pact in
          // panels[1]); the Pact row's mount position was right after Hull.
          let anchored = false;
          const hullLi = rootEl.querySelector && rootEl.querySelector('.sf-crd-row--hull');
          if (hullLi && hullLi.parentNode) {
            try {
              hullLi.parentNode.insertBefore(pactRowItem, hullLi.nextSibling);
              anchored = pactRowItem.parentNode === hullLi.parentNode;
            } catch { anchored = false; }
          }
          if (!anchored) {
            // Fail closed: no live anchor means the row would sit in the detached
            // settings list looking built but unreachable. Drop the refs so the next
            // entry retries creation; the selection prune above already ran, so no
            // unearned term can ride a payload meanwhile.
            pactListEl = null;
            pactRowItem = null;
          }
        }
        readResumeNow();
        refreshFrontProfile();
        syncLadder();
        syncMode();
      } catch (err) {
        if (typeof console !== 'undefined' && console.warn) {
          console.warn('[crucible] entry refresh skipped:', err && err.message ? err.message : err);
        }
      }
    };
    const cabinetDoc = rootEl.ownerDocument || document;
    this._dailyVisibility = () => { if (!cabinetDoc.hidden) this._refreshDaily?.(); };
    this._cabinetDoc = cabinetDoc;
    // ORRERY: each tile row loses its cards and runs on a ruled line with the amber index under the
    // chosen tile (the tiles keep their art, their words, aria-pressed and their handlers).
    if (!preparation) this._stations = [modes, hulls, arenas].map((row) => createStationRow({ row }));
    this._regions = { title, stage, foot, enter };
    // data-k-ready belongs to the ScreenManager on a screen that declares `stage`: the door is not
    // ready to photograph when its words are built, it is ready when the arena behind them is lit.
    // Writing '1' here raced the stage and produced a capture of a door with nothing behind it.

    if (this._front) this._front.focus();
    else if (preparation) preparation.focus();
    else if (typeof enter.focus === 'function') {
      try { enter.focus(); } catch { /* focus is best-effort */ }
    }
  },

  /** Launch says Enter, so Enter launches from anywhere on the front. Only another control that
   *  holds focus (the ship, a pick, More) keeps its own native Enter. Focus lost to the page after a
   *  wait or a click on the picture must not leave the advertised key dead. */
  onKey(ev) {
    if (!this._front || this._doorView !== 'play' || ev.key !== 'Enter' || this._front.rigOpen) return false;
    const active = typeof document !== 'undefined' ? document.activeElement : null;
    if (active !== this._front.play && isOtherEnterControl(active)) return false;
    if (!ev.repeat) this._playSwarm?.();
    return true;
  },

  /** Behind More, Esc returns to the front; on the front it leaves as every screen does. */
  onEscape() {
    if (this._front?.rigOpen) { this._front.closeRig(); return true; }
    if (this._front && this._doorView === 'more') { cue('close'); this._showFront?.(); return true; }
    return false;
  },

  onShow() {
    this._embarkSpecActive = true;
    this._refreshDaily?.();
    this._armEmbarkSpec?.();
    this._refreshCabinetBoard?.();
    this._cabinetDoc?.addEventListener?.('visibilitychange', this._dailyVisibility);
    this._cabinetAttract?.start();
    this._resetLaunching?.();
    this._refreshDoorState?.();
    if (this._front) this._showFront?.();
    const r = this._regions;
    if (!r || !canAnimate()) return;
    cue('open');
    try {
      if (this._front && this._doorView === 'play') {
        settle(this._front.el.querySelector('.sf-play__panel'), { from: 'left', state: 'crucible:open' });
      } else {
        settle(r.title, { from: 'top', state: 'crucible:open' });
        settle(r.stage, { from: 'left', delay: 60, state: 'crucible:open' });
        settle(r.foot, { from: 'bottom', delay: 120, state: 'crucible:open' });
      }
    } catch { /* motion is cosmetic */ }
    if (this._front && this._doorView === 'play') return; // _showFront already focused the right choice.
    if (this._preparation) this._preparation.focus();
    else if (r.enter && typeof r.enter.focus === 'function') {
      try { r.enter.focus({ preventScroll: true }); } catch { /* focus is best-effort */ }
    }
  },

  onHide() {
    this._embarkSpecActive = false;
    this._front?.setActive?.(false);
    this._wall?.dispose();
    this._wall = null;
    this._cabinetAttract?.stop();
    this._cabinetDoc?.removeEventListener?.('visibilitychange', this._dailyVisibility);
    if (canAnimate()) cue('close');
  },

  dispose() {
    this._embarkSpecActive = false;
    this._wall?.dispose();
    this._wall = null;
    this._armEmbarkSpec = null;
    this._cabinetAttract?.dispose();
    this._cabinetAttract = null;
    this._cabinetDoc?.removeEventListener?.('visibilitychange', this._dailyVisibility);
    this._cabinetDoc = null;
    this._refreshDaily = this._dailyVisibility = this._refreshCabinetBoard = this._refreshDoorState = null;
    this._preparation?.dispose();
    this._preparation = null;
    this._front?.dispose();
    this._front = null;
    this._playSwarm = this._showFront = this._showMore = this._resetLaunching = null;
    for (const station of this._stations || []) station?.dispose?.();
    this._stations = [];
    this._regions = null;
  },
};

function resultsOwner(ctx) {
  const registry = ctx && ctx.registry;
  if (!registry || typeof registry.get !== 'function') return null;
  return registry.get('survivalResults') || null;
}

/** Rows for the results grid. Exported so a check can assert them without a DOM. */
export function reachedRow(result) {
  const wave = (result && (result.deepestWave || result.wave)) || 0;
  // A swarm run has no last wave, so it has no denominator. The arc has thirty — it never had ten,
  // and printing "of 10" told every player of a thirty-wave run that they were two thirds done
  // when they died on wave 7.
  if (result && result.ruleset === SWARM_RULESET) return `Wave ${wave}`;
  return `Wave ${wave} of ${SURVIVAL_RUN_WAVE_COUNT}`;
}

export function resultRows(result) {
  if (!result) return [];
  const progress = roundProgress(result);
  return [
    ['Outcome', result.stopReason === 'player_retired' ? 'Retired · unranked' : (result.outcome === 'victory' ? 'Survived' : (result.outcome === 'extracted' ? 'Extracted' : (result.outcome === 'aborted' ? 'Abandoned' : 'Lost')))],
    ['Reached', reachedRow(result)],
    // C01-03 — the swarm record's own figure: the best round a run reached, including the
    // rounds a banked win's continue sailed past thirty.
    ...(result.ruleset === SWARM_RULESET
      ? [['Deepest round', String(progress.highestRoundEntered ?? result.deepestWave ?? result.wave ?? 0)]]
      : []),
    ['Last round cleared', progress.lastRoundCleared == null ? 'Not recorded' : String(progress.lastRoundCleared)],
    ['Enemies remaining', progress.remainingEnemies == null ? 'Not recorded' : String(progress.remainingEnemies)],
    ['Round threat resolved', progress.roundThreatBudget != null && progress.roundThreatResolved != null
      ? `${progress.roundThreatResolved} / ${progress.roundThreatBudget}` : 'Not recorded'],
    ['Kills', String(result.kills || 0)],
    // The swarm chain counts KILLS on a clock (swarmChain.js), not the combo band's chained
    // tricks — it gets its own honest word so the two never read as one figure. The chain only
    // exists in a swarm run, so the row only exists there — an arc plate must not carry a
    // figure that is always zero.
    ...(result.ruleset === SWARM_RULESET ? [['Best kill chain', String(result.bestChain || 0)]] : []),
    // The stake the run launched under — the swarm's purse/pressure contract — filed beside the
    // wallet it fed. Contender is the default: an unstaked run still names its contract.
    ...(result.ruleset === SWARM_RULESET
      ? [['Stake', `${swarmStakeFor(result.swarmStake).label} — ${swarmStakePitch(result.swarmStake)}`]]
      : []),
    ['Score', String(result.score || 0)],
    ['Scrap left', `${result.credits || 0} Scrap`],
    ['Level', `${result.level || 1} · ${result.xp || 0} xp`],
    ['Seed', String(result.seed || 0)],
    // The stamp stays on the record (pq-ids and all). The row is the same grammar as Seed:
    // a short label and plain words. An unstamped finish says so instead of omitting the row.
    ['Rules version', rulesVersionWords(result.recordRules)],
  ];
}

// Current stamps from stuntRunRules.js, written as words. Anything else is "recorded"
// so a future id cannot land in the sentence by accident.
function rulesVersionWords(rules) {
  if (!rules || typeof rules !== 'object') return 'Not recorded';
  const scoring = plainRevision(rules.scoringRevision, { 2: '2' });
  const balance = plainRevision(rules.balanceRevision, { 'pq146-threat-2': '2' });
  const physics = plainRevision(rules.physicsRevision, { 'rapier-dynamic-pq146-2': '2' });
  if (scoring == null && balance == null && physics == null) return 'Not recorded';
  const parts = [];
  if (scoring != null) parts.push(`Scoring ${scoring}`);
  if (balance != null) parts.push(`threat balance ${balance}`);
  if (physics != null) parts.push(`dynamic physics ${physics}`);
  return parts.join(', ');
}

function plainRevision(value, known) {
  if (value == null || value === '') return null;
  const key = String(value);
  if (Object.prototype.hasOwnProperty.call(known, key)) return known[key];
  if (/^[0-9]+$/.test(key)) return key;
  return 'recorded';
}

/* ------------------------------------------------------------------------------------------------
 * The flight record — pure text builders.
 *
 * PQ-133 review question 7 asks whether a player can explain every link of a kill from what is on
 * screen. survivalResults already publishes the whole causal receipt; until now the plate printed
 * one sentence of it and dropped the rest. Everything below turns that receipt into words.
 *
 * All of it is DOM-free and exported so the wording is assertable in a node test. Read-only: these
 * take the copy handed back by lastResult() and never touch a system.
 * --------------------------------------------------------------------------------------------- */

const WEAPON_NAME_BY_ID = new Map(WEAPONS.map((def) => [def.id, def.name]));

/**
 * The bearings a defeat receipt actually carries (impactDirection in src/combat/playerDefeat.js
 * publishes exactly these, uppercase). Anything else renders as "bearing unknown" rather than a
 * guess — the grammar's enumerated-bank rule: the UI never invents an explanatory phrase.
 */
export const BEARING_WORDS = Object.freeze({
  FRONT: 'Off the bow',
  AFT: 'Astern',
  PORT: 'To port',
  STARBOARD: 'To starboard',
  CONTACT: 'Point blank',
});

/** Which side it came from, as a phrase a person says. */
export function bearingWord(direction) {
  return BEARING_WORDS[String(direction || '').toUpperCase()] || 'Bearing unknown';
}

/** The layer the killing damage went through. Enumerated: `dominantLayer` has three live values. */
export const BREACH_PHRASES = Object.freeze({
  hull: 'Through the hull',
  armor: 'Through the armor',
  shield: 'Through the shield',
});

export function breachPhrase(layer) {
  return BREACH_PHRASES[String(layer || '').toLowerCase()] || 'Breach point unknown';
}

/**
 * A weapon id as a player reads it. The damage trail carries ids (`wpn_autocannon_m`), not labels,
 * and an id is frequently null — a hit whose weapon nothing recorded still has to name itself.
 */
export function weaponDisplayName(weaponId) {
  if (!weaponId) return 'Direct fire';
  const known = WEAPON_NAME_BY_ID.get(weaponId);
  if (known) return known;
  const words = String(weaponId).replace(/^(wpn|unique)_/, '').split('_').filter(Boolean);
  if (!words.length) return 'Direct fire';
  return words
    .map((word) => (word.length === 1 ? word.toUpperCase() : word[0].toUpperCase() + word.slice(1)))
    .join(' ');
}

// A hit with neither a weapon nor a recorded cause still names itself by what it did — the plate
// never prints "?" or "unknown" (04_SWARM.md §8). Older records predate the recorder's own naming.
const HIT_TYPE_WORDS = Object.freeze({
  kinetic: 'Impact', thermal: 'Heat', ion: 'Ion fire', plasma: 'Plasma', phase: 'Phase fire', collision: 'Collision',
});
function hitSourceName(entry) {
  if (typeof entry.causeLabel === 'string' && entry.causeLabel) return entry.causeLabel;
  if (typeof entry.weaponId === 'string' && entry.weaponId) return weaponDisplayName(entry.weaponId);
  return HIT_TYPE_WORDS[String(entry.type || '').toLowerCase()] || 'Impact';
}

/**
 * A weapon's short name for the abbreviated hit legend: the size token goes, a weight class
 * goes, and what is left names it ("Heavy Autocannon M" -> "Autocannon", "Pulse Laser M" ->
 * "Pulse", "Unidentified fire" -> "unknown").
 */
export function shortWeaponName(weaponId) {
  if (/^unidentified/i.test(String(weaponId || ''))) return 'unknown';
  const words = String(weaponId || '').split(/\s+/).filter(Boolean);
  if (words.length > 1 && /^[SMLX]+$/i.test(words[words.length - 1]) && words[words.length - 1].length <= 2) {
    words.pop();
  }
  if (!words.length) return 'unknown';
  if (words.length === 1) return words[0];
  if (/^(heavy|light)$/i.test(words[0])) return words.slice(1).join(' ');
  return words[0];
}

/**
 * The hit legend in one abbreviated line for short plates ("HA Autocannon · PL Pulse ·
 * ? unknown"): the same initials the dial prints under its ticks (deathDial.initials), the same
 * groups the dial legends, so an abbreviation never stands undefined. DOM-free.
 */
export function abbreviatedHitLegend(result) {
  const trail = result && Array.isArray(result.damageTrail) ? result.damageTrail : [];
  const groups = damageBreakdown(trail).rows.slice(0, 3);
  if (!groups.length) return '';
  return groups.map((g) => `${deathDialInitials(g.weapon)} ${shortWeaponName(g.weapon)}`).join(' \u00b7 ');
}

/**
 * What was actually taking the player apart, aggregated by weapon rather than dumped as eight rows.
 * Amounts are applied damage, so they are fractional — they round once, here, at display.
 * Sorted by damage done, heaviest first; ties settle by name so the order never wobbles.
 */
export function damageBreakdown(trail) {
  const entries = Array.isArray(trail) ? trail : [];
  const byWeapon = new Map();
  let rawTotal = 0;
  let hits = 0;
  for (const entry of entries) {
    if (!entry || typeof entry !== 'object') continue;
    const name = hitSourceName(entry);
    const rawAmount = typeof entry.amount === 'number' || typeof entry.amount === 'string'
      ? Number(entry.amount)
      : NaN;
    const amount = Number.isFinite(rawAmount) && rawAmount > 0 ? rawAmount : 0;
    const bucket = byWeapon.get(name) || { weapon: name, hits: 0, raw: 0, attackers: [] };
    bucket.hits += 1;
    bucket.raw += amount;
    // Who was holding the weapon, when the trail knows. Augments the weapon row; never
    // replaces it — a missile is still a missile whoever racked it.
    const label = typeof entry.attackerLabel === 'string' && entry.attackerLabel.length > 0
      ? entry.attackerLabel
      : null;
    if (label && !bucket.attackers.includes(label)) bucket.attackers.push(label);
    byWeapon.set(name, bucket);
    rawTotal += amount;
    hits += 1;
  }
  const rows = [...byWeapon.values()]
    .sort((a, b) => (b.raw - a.raw) || (a.weapon < b.weapon ? -1 : a.weapon > b.weapon ? 1 : 0))
    .map((bucket) => ({
      weapon: bucket.weapon,
      hits: bucket.hits,
      amount: Math.round(bucket.raw),
      share: rawTotal > 0 ? bucket.raw / rawTotal : 0,
      attackers: bucket.attackers.slice(),
    }));
  return { hits, total: Math.round(rawTotal), rows };
}

/** The sentence over the damage rows. Every figure keeps its word. */
export function lastSecondsLead(trail) {
  const { hits, total } = damageBreakdown(trail);
  if (!hits) return 'Nothing landed on you in the last seconds of the run.';
  if (hits === 1) return `The last hit took ${total} damage off you.`;
  return `The last ${hits} hits took ${total} damage off you.`;
}

/**
 * The draft, in the order it was taken. `picks` is the story of the run: a Crucible build is a
 * sequence of verbs, not a stat sheet. A pick with no verb still names itself from its weapon id.
 */
export function buildSteps(picks) {
  const entries = Array.isArray(picks) ? picks : [];
  const steps = [];
  for (const pick of entries) {
    if (!pick || typeof pick !== 'object') continue;
    const verb = typeof pick.verb === 'string' && pick.verb
      ? pick.verb
      : (pick.defId ? weaponDisplayName(pick.defId) : '');
    if (!verb) continue;
    const wave = Number.isInteger(pick.wave) && pick.wave > 0 ? pick.wave : null;
    steps.push({ wave, verb, text: wave ? `Wave ${wave} ${verb}` : verb });
  }
  return steps;
}

/** The sentence over the build chain. */
export function buildLead(picks) {
  const count = buildSteps(picks).length;
  if (!count) return 'You flew the loadout you launched with.';
  if (count === 1) return '1 draft changed what your guns do:';
  return `${count} drafts changed what your guns do:`;
}

/**
 * Who, with what, from which side, through which layer — plus, when the run recorded one, the
 * recorded tell or earlier damage with its timing. Empty when no defeat receipt was published
 * — which happens on a victory, on an abandoned run, AND on a defeat that carries no receipt
 * (`run:ended` defaults its outcome to 'defeat' whether or not anything killed the player).
 */
export function killChainRows(defeat, death = null) {
  if (!defeat) return [];
  const environmental = defeat.source?.kind === 'environment';
  const physicalName = typeof defeat.physicalLabel === 'string' && defeat.physicalLabel
    ? capFirst(defeat.physicalLabel) : null;
  const attacker = environmental ? defeat.source.label || 'Environmental hazard'
    : defeat.attacker || defeat.source?.label || physicalName || 'Enemy fire';
  const killer = !environmental && defeat.faction ? `${attacker} — ${defeat.faction}` : attacker;
  // Polish list: the death screen always names what killed you — never "Unidentified weapon" or
  // "?". With no recorded weapon the row says the hull itself did it (a ram or a blast is a body).
  const rows = [
    ['Killed by', killer],
    environmental || defeat.physicalLabel
      ? ['Damage cause', defeat.physicalLabel || 'Environmental damage']
      : ['Its weapon', defeat.weapon || 'Its own hull — a ram or a blast'],
    ['It came from', bearingWord(defeat.direction)],
    ['It got in', breachPhrase(defeat.dominantLayer)],
  ];
  const leadIn = deathLeadInRow(defeat, death);
  if (leadIn) rows.push(leadIn);
  return rows;
}

// Damage history is not an attack windup. The result's provenance outranks a richer old
// defeat receipt; missing provenance stays neutral rather than borrowing its tell claim.
function deathLeadInRow(receipt, death = null) {
  const record = death ? { ...receipt, ...death, telegraphSource: death.telegraphSource } : receipt;
  if (!record || record.source?.kind === 'environment'
    || typeof record.telegraphName !== 'string' || !record.telegraphName) return null;
  const label = record.telegraphSource === 'witnessed' ? 'Recorded tell'
    : record.telegraphSource === 'incoming-fire' ? 'Earlier damage' : 'Recorded event';
  const ms = record.telegraphLeadMs;
  const lead = typeof ms === 'number' && Number.isFinite(ms)
    ? ` — ${Math.max(0, Math.round(ms))} ms before the fatal hit` : '';
  return [label, `${record.telegraphName}${lead}`];
}

/**
 * What was left of the ship at the end. A vital the receipt did not measure is DROPPED, never
 * reported: `Number(null)` is 0, so coercing here would tell a player their armour was at 0% when
 * in fact nothing measured it. The test for that is the reason this reads the raw value.
 */
export function vitalsFigures(defeat) {
  const vitals = defeat && defeat.vitalsPct;
  if (!vitals || typeof vitals !== 'object') return [];
  return [['Shield', vitals.shield], ['Armor', vitals.armor], ['Hull', vitals.hull]]
    .filter(([, value]) => typeof value === 'number' && Number.isFinite(value))
    .map(([word, value]) => ({ word, text: `${Math.round(value)}%` }));
}

/**
 * The screen's identity word, and the stamp above it. A clear and a death are not one plate.
 *
 * `aborted` is deliberately NEUTRAL — "Run Ended", not "Run Abandoned". A plain abort is the
 * player leaving the arena, but the arena failing to build a wave publishes 'aborted' too with
 * stopReason 'wave_plan_failed' — and that one failed LOUDLY on purpose, so its title says so.
 * The results grid's 'Abandoned' row predates this and is pinned by its own test.
 */
export function resultTitle(result) {
  // C01-01 — clearing the Pit's own course is the design's win: the Pit is yours. A Circuit
  // journey clears a different contract and keeps its own title.
  if (result && result.outcome === 'victory' && result.ruleset === SWARM_RULESET && !result.circuit) {
    return 'The pit is yours';
  }
  if (result && result.outcome === 'victory') return 'Arena cleared';
  if (result && result.stopReason === 'player_retired') return 'Run retired';
  if (result && result.stopReason === 'wave_plan_failed') return 'Arena failed';
  if (result && result.outcome === 'extracted') return 'Extracted';
  if (result && result.outcome === 'aborted') return 'Run ended';
  return 'Run over';
}

export function resultStamp(result) {
  if (result && result.outcome === 'victory') return 'SWARM / ARENA CLEARED';
  return 'SWARM / FLIGHT RECORD';
}

/**
 * C01-03 — the round-30 Swarm win's offer: exactly two ways off the plate. `Take the win`
 * leaves the run through the ordinary hangar exit with the banked result; `Keep going`
 * hands the still-banked run back to the course past the win. Any other result — a death,
 * an earlier ending, a Circuit journey — keeps the ordinary foot and reads null here.
 */
export function resultWinOffers(result) {
  if (!result || result.ruleset !== SWARM_RULESET || result.circuit) return null;
  if (result.outcome !== 'victory') return null;
  const reached = Math.max(Number(result.deepestWave) || 0, Number(result.wave) || 0);
  if (reached < SWARM_WAVE_MAX) return null;
  return [
    { id: 'take_win', label: 'Take the win' },
    { id: 'keep_going', label: 'Keep going' },
  ];
}

/**
 * The run-identity signature refresh() compares against the mount's own stamp: the seed, where
 * the run stopped, how it ended, and its end mark. It is only a fallback — a same-seed retry
 * ending on the same tick CAN share every field, so the owner's monotonic result revision is
 * the primary key whenever it offers one.
 */
function resultSignature(result) {
  if (!result) return 'none';
  const mark = result.endedAt || {};
  return `${result.seed}|${result.wave}|${result.deepestWave}|${result.outcome}|${result.stopReason}`
    + `|${mark.tick}|${mark.simTime}`;
}

/**
 * The plate's freshness key: the owner's monotonic revision when it offers one — a retry can
 * repeat a signature, never a revision. lastResult deep-clones, so identity cannot serve.
 */
function resultVersion(owner) {
  if (owner && typeof owner.resultRevision === 'function') {
    return `rev:${owner.resultRevision()}`;
  }
  const result = owner && typeof owner.lastResult === 'function' ? owner.lastResult() : null;
  return resultSignature(result);
}

function isRunBuildPick(pick) {
  return pick?.startingEquipment !== true && Boolean(pick?.verb || pick?.defId);
}

function openingEquipmentOnly(result) {
  return result?.openingEquipment != null && !(Array.isArray(result.picks) && result.picks.some(isRunBuildPick));
}

/** The band name for a section. The damage band means something different after a clear. */
export function sectionTitle(id, outcome, result) {
  if (id === 'story') return 'The run';
  if (id === 'kill_chain') return 'How it ended';
  if (id === 'last_seconds') return outcome === 'defeat' ? 'The last seconds' : 'What you weathered';
  if (id === 'ledger') return 'Run ledger';
  if (id === 'build') return openingEquipmentOnly(result) ? 'Starting equipment' : 'What you built';
  return '';
}

/**
 * Which bands the plate carries and which one leads. This — not a restyle — is what makes a clear
 * and a death different screens: a clear leads with the build that got you there and has no kill
 * chain at all; a death leads with what killed you and ends on the build that failed to stop it.
 *
 * Branching is on `outcome`, never on "is there a defeat receipt": a defeat can publish none.
 */
export function resultSectionOrder(result) {
  if (!result) return [];
  const hasStory = !!(result.death
    || (Array.isArray(result.moments) && result.moments.length)
    || (!openingEquipmentOnly(result) && (result.buildName || result.buildCode)));
  if (result.outcome === 'victory') {
    return hasStory ? ['story', 'build', 'last_seconds', 'ledger'] : ['build', 'last_seconds', 'ledger'];
  }
  if (result.outcome === 'aborted') {
    return hasStory ? ['story', 'ledger', 'build', 'last_seconds'] : ['ledger', 'build', 'last_seconds'];
  }
  if (result.defeat) {
    return hasStory
      ? ['story', 'kill_chain', 'last_seconds', 'ledger', 'build']
      : ['kill_chain', 'last_seconds', 'ledger', 'build'];
  }
  return hasStory ? ['story', 'last_seconds', 'ledger', 'build'] : ['last_seconds', 'ledger', 'build'];
}

/**
 * Swarm is a farthest-round challenge. Tricks and score explain the run below this record.
 */
export function resultHero(result) {
  if (!result) return null;
  if (result.recordRules?.circuit === 'invalid') {
    return { number: '—', word: 'Circuit data invalid' };
  }
  if (result.ruleset === SWARM_RULESET && result.circuit) {
    // SWARM-08 B5 — a Circuit run's headline is the journey, not an endless round count.
    const circuit = result.circuit;
    const rounds = String(Math.max(Number(result.deepestWave) || 0, Number(result.wave) || 1));
    if (result.outcome === 'victory' && circuit.status === 'completed') {
      return { number: String(CIRCUIT_TOTAL_ROUNDS), word: 'rounds · Circuit cleared' };
    }
    if (circuit.status === 'overtime') {
      return { number: rounds, word: 'rounds · overtime' };
    }
    // A defeat reads the stages actually COMPLETED, not the one the pilot fell in: that is the
    // journey progress the Circuit owns.
    const cleared = Number.isInteger(circuit.clearedStages)
      ? Math.max(0, Math.min(4, circuit.clearedStages)) : 0;
    return { number: rounds, word: `${cleared} of 4 stages` };
  }
  if (result.ruleset === SWARM_RULESET) return {
    number: String(Math.max(Number(result.deepestWave) || 0, Number(result.wave) || 1)),
    word: 'round reached',
  };
  return { number: String(result.score || 0), word: 'score' };
}

/**
 * The run as sentences a player can tell, not a table of labels. Built from the telemetry
 * survivalResults already published: the death and its tell, the tracked moments, the build.
 * Empty when the result has none of those fields (legacy plates stay a table).
 */
export function storySentences(result) {
  if (!result) return [];
  const lines = [];
  const seen = new Set();
  // Every line ends as a sentence (survivalResults' moments arrive bare), and none repeats one the
  // plate already printed -- the headline above the band included.
  const say = (text) => {
    const line = sentence(text);
    const key = line.toLowerCase();
    if (!line || seen.has(key)) return;
    seen.add(key);
    lines.push(line);
  };
  if (typeof result.headline === 'string' && result.headline) seen.add(sentence(result.headline).toLowerCase());
  const death = result.death;
  const attacker = result.defeat && typeof result.defeat.attacker === 'string' && result.defeat.attacker
    ? result.defeat.attacker : null;
  if (death && typeof death === 'object') {
    // With a defeat receipt, the headline has already said who killed you, with what and from
    // where, and "How it ended" lists it row by row. causeText is that same receipt again in its
    // enum words ("Reaver Corsair · Heavy Autocannon M · AFT · hull breach"), so the story starts
    // at what the headline cannot say: the tell. causeText earns a line only without a receipt --
    // the trail-only "... fire took you apart" sentence, which the headline does not carry.
    if (!attacker && typeof death.causeText === 'string' && death.causeText) say(death.causeText);
    const leadIn = deathLeadInRow(result.defeat, death);
    if (leadIn) say(`${leadIn[0]}: ${leadIn[1]}`);
    if (typeof death.counterplay === 'string' && death.counterplay) say(death.counterplay);
  }
  const moments = Array.isArray(result.moments) ? result.moments : [];
  for (const moment of moments) {
    const text = typeof moment === 'string' ? moment : (moment && moment.text);
    if (typeof text === 'string' && text) say(text);
  }
  // The build name lives in its own band below (renderBuild's build-name line); the story no
  // longer repeats it as a sentence.
  if (!openingEquipmentOnly(result) && typeof result.buildCode === 'string' && result.buildCode) {
    lines.push(`Build code ${result.buildCode}`);
  }
  return lines;
}

/** A line as a sentence: trimmed, with its full stop when it has no closing mark. */
function sentence(text) {
  const line = String(text == null ? '' : text).trim();
  if (!line) return '';
  return /[.!?…:]$/.test(line) ? line : `${line}.`;
}

/* --- the stunt combo band. DOM-free builders over the stunt module's combo snapshot.
 *
 * PQ-146.01: the combo meter lives in the stunt module (state.stunts.combo, single writer
 * stuntGrammar) and this surface reads it IN PARALLEL with survivalResults — which it never
 * edits. Everything below takes the snapshot handed back by stuntComboFor() and never touches
 * a system. Null-safe: a run with no tricks and no kills shows no band at all.
 * ------------------------------------------------------------------------------------------ */

/**
 * The live combo snapshot for this run, or null when there is nothing to show. Reads
 * ctx.state only; a context without state (or a run that never scored) yields null and the
 * results plate renders exactly as before — existing plates are untouched.
 */
export function stuntComboFor(ctx) {
  const state = ctx && ctx.state;
  const combo = (state && state.stunts && state.stunts.combo) || (ctx && ctx.result && ctx.result.combo);
  if (!combo || typeof combo !== 'object') return null;
  try {
    return comboSummary(combo);
  } catch {
    return null;
  }
}

/** The sentence over the combo band. Every figure keeps its word. */
export function comboLead(summary, ruleset) {
  if (!summary || typeof summary !== 'object') return '';
  const n = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
  const best = n(summary.bestChain);
  const trickKills = n(summary.trickKills);
  const gun = n(summary.gunKills) + n(summary.pulseKills);
  if (best <= 0 && trickKills <= 0) {
    if (gun <= 0) return '';
    // SWARM-05 §7.4 — the swarm plate stays positive: a flat kill is honest work, never a
    // missed multiplier. The gauntlet keeps its forensic read.
    if (ruleset === SWARM_RULESET) {
      return gun === 1
        ? '1 clean kill — chains pay extra, but the gun did its work.'
        : `${gun} clean kills — chains pay extra, but the gun did its work.`;
    }
    return gun === 1
      ? 'No chained tricks — 1 flat kill, no multiplier.'
      : `No chained tricks — ${gun} flat kills, no multiplier.`;
  }
  const chainWord = best === 1 ? '1 trick' : `${best} tricks`;
  const pay = n(summary.bestChainPoints);
  if (trickKills > 0) return `Best chain ${chainWord} for ${pay} — physics paid, guns never multiply.`;
  return `Best chain ${chainWord} for ${pay} — chain it, bank it, run it again.`;
}

/** Rows for the combo grid. Gun rows appear only when that kind of kill happened. */
export function comboRows(summary) {
  if (!summary || typeof summary !== 'object') return [];
  const n = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
  const rows = [['Combo score', String(n(summary.totalScore))]];
  if (n(summary.bestChain) > 0) {
    rows.push(['Best chain', `${n(summary.bestChain)} tricks · ${n(summary.bestChainPoints)}`]);
  }
  if (n(summary.trickKills) > 0) rows.push(['Trick kills', String(n(summary.trickKills))]);
  if (n(summary.gunKills) > 0) rows.push(['Gun kills', String(n(summary.gunKills))]);
  if (n(summary.pulseKills) > 0) rows.push(['Pulse kills', String(n(summary.pulseKills))]);
  return rows;
}

/**
 * The run's confidence, read back as advice (INF-040). DOM-free: the story band renders
 * `text`. The estimate itself is settled facts (cleared waves); the streak answers repeated
 * destructive overconfidence by naming a real assist — assisted flight — never a wager,
 * never a staked reward. Null when the result carries no estimate, so older plates read
 * exactly as before.
 */
export function confidenceLine(result) {
  const confidence = result && typeof result.confidence === 'number' ? result.confidence : null;
  if (confidence == null) return null;
  const wave = Number.isInteger(result.wave) && result.wave > 0 ? result.wave : 0;
  const text = `Confidence ${confidence.toFixed(2)} — held to wave ${wave}.`;
  const streak = Number.isInteger(result.overconfidenceStreak) ? result.overconfidenceStreak : 0;
  if (streak >= OVERCONFIDENCE_STREAK_AT) {
    return `${text} Confident runs keep ending early — consider assisted flight (Settings → Flight mode) before the next one.`;
  }
  return text;
}

/** The recent chained tricks, newest last, as name/detail pairs for the chain list. */
export function comboTrickLines(summary) {
  const entries = summary && Array.isArray(summary.lastTricks) ? summary.lastTricks : [];
  const lines = [];
  for (const entry of entries) {
    if (!entry || typeof entry !== 'object') continue;
    const name = typeof entry.name === 'string' && entry.name ? entry.name : 'Unknown stunt';
    const points = Number.isFinite(Number(entry.points)) ? Number(entry.points) : 0;
    const rarity = typeof entry.rarity === 'string' && entry.rarity ? entry.rarity : 'common';
    lines.push({ name, detail: `${rarity} · ${points}` });
  }
  return lines;
}

/**
 * The run's one real achievement beside the score (INF-035). DOM-free: the ledger band
 * renders `text`, nothing else. The stunt branch names ONLY what the strongest bank's
 * normalized acts name — normalizeBestLine refuses acts without evidence, so a named
 * launch, collision, or victim is always traced to receipts, never timed into existence.
 * A run with no bank gets an honest alternative from its own figures, never a fake stunt;
 * a run with nothing at all gets null and the ledger reads exactly as before.
 */
export function featDiagram(result) {
  const line = normalizeBestLine({
    ...(result && result.bestLine),
    seed: result && result.seed,
    recordRules: result && result.recordRules,
  });
  if (line && line.acts.length) {
    return {
      kind: 'stunt',
      text: `Best stunt: ${line.acts.map((a) => a.name).join(' → ')} · ${line.points} banked`,
    };
  }
  const stuntKills = Array.isArray(result && result.stuntKills)
    ? result.stuntKills
    : (Array.isArray(result && result.stunts) ? result.stunts : []);
  if (stuntKills.length > 0) {
    const names = stuntKills.map((s) => (typeof s === 'string' ? s : s?.name || s?.trickId)).filter(Boolean);
    if (names.length > 0) {
      const distinct = [...new Set(names)];
      const pts = stuntKills.reduce((sum, s) => sum + (Number(s?.points) || 0), 0);
      return {
        kind: 'stunt',
        text: pts > 0
          ? `Stunt kills: ${distinct.join(', ')} · ${pts} banked`
          : `Stunt kills: ${distinct.join(', ')}`,
      };
    }
  }
  const n = (v) => (Number.isInteger(v) && v > 0 ? v : 0);
  const bestChain = n(result && result.bestChain);
  if (bestChain > 0) return { kind: 'chain', text: `No stunts banked — best kill chain ${bestChain}.` };
  const kills = n(result && result.kills);
  if (kills > 0) {
    return { kind: 'kills', text: kills === 1 ? 'No stunts banked — 1 kill.' : `No stunts banked — ${kills} kills.` };
  }
  return null;
}

/* --- band renderers. DOM assembly only; every word above them is already decided. --- */

/** Label/value pairs as static kit rows. `hook` is the inert class a route check reads. */
function pairRows(pairs, hook, valueClassFor) {
  const list = el('ul', 'k-rows' + (hook ? ' ' + hook : ''));
  for (const [label, value] of pairs) {
    list.appendChild(staticRow(label, value, { valueClass: valueClassFor ? valueClassFor(label) : '' }));
  }
  return list;
}

/** The streak, already settled by survivalRecords. A records miss is empty. */
function crucibleSheetReadings() {
  let history = [];
  try {
    const meta = loadCrucibleMeta();
    history = meta && Array.isArray(meta.history) ? meta.history : [];
  } catch {
    history = [];
  }
  let streak = 0;
  try { streak = overconfidenceStreak(history); } catch { streak = 0; }
  return { streak };
}

function renderStory(band, result) {
  const lines = storySentences(result);
  if (!lines.length) {
    band.appendChild(el('p', 'k-empty sf-crres__empty', 'The run left no story.'));
    return;
  }
  for (const line of lines) {
    band.appendChild(el('p', 'k-sentence sf-crres__story-line', line));
  }
  // INF-040: the estimate, read back as advice on the existing review surface — one line,
  // never a trait, never a wager.
  const confidence = confidenceLine(result);
  if (confidence) band.appendChild(el('p', 'k-sentence sf-crres__confidence', confidence));
}

function renderCombo(band, summary, ruleset) {
  const lead = comboLead(summary, ruleset);
  if (lead) band.appendChild(el('p', 'k-sentence sf-crres__lead', lead));
  // PQ-146 Phase 3: the round's top named tricks with counts, read from the same combo snapshot
  // survivalResults rows from — what the player DID, not only what it scored.
  const trickRows = trickCountRows(summary);
  if (trickRows.length) band.appendChild(pairRows(trickRows, 'sf-crres__tricks'));
  band.appendChild(pairRows(comboRows(summary), 'sf-crd-grid'));
  const lines = comboTrickLines(summary);
  if (lines.length) {
    const chain = el('ul', 'k-rows sf-crres__chain');
    for (const line of lines) chain.appendChild(staticRow(line.name, line.detail, { valueClass: 'k-t-fine k-62' }));
    band.appendChild(chain);
  }
}

/** A truthful causal account. A pose tape or unavailable video is never labelled replay. */
export function bestLineReviewRows(line) {
  const normalized = normalizeBestLine(line);
  if (!normalized) return [];
  const rules = normalized.recordRules;
  // The stake rides inside the loadout-rules JSON — surface it as its own row.
  let stakeLabel = 'Not recorded';
  try {
    const lo = JSON.parse(rules.loadoutRules || '{}');
    if (lo && typeof lo.stake === 'string' && lo.stake) stakeLabel = swarmStakeFor(lo.stake).label;
  } catch { /* the raw JSON row still prints below */ }
  return [
    ['Banked style', String(normalized.points)], ['Seed', String(normalized.seed)],
    ['Mode', rules.mode ?? 'Not recorded'], ['Arena', rules.arenaId ?? 'Not recorded'],
    ['Difficulty', rules.difficulty ?? 'Not recorded'], ['Stake', stakeLabel],
    ['Loadout rules', rules.loadoutRules ?? 'Not recorded'],
    ['Simulation assist', rules.simulationAssistProfile ?? 'Not recorded'],
    ['Game speed', rules.simulationSpeedAssist === 'mixed' ? 'assisted · mixed'
      : (Number(rules.simulationSpeedAssist) < 1 ? `assisted · ${Math.round(Number(rules.simulationSpeedAssist) * 100)}%` : '100%')],
    ['Physics revision', rules.physicsRevision ?? 'Not recorded'], ['Balance revision', rules.balanceRevision ?? 'Not recorded'],
    ['Scoring revision', rules.scoringRevision == null ? 'Not recorded' : String(rules.scoringRevision)],
    ['Video', 'Unavailable · causal account retained'],
  ];
}

function renderBestLineReview(line, hooks = {}) {
  const review = el('details', 'sf-crres__band');
  const summary = el('summary', 'k-caps', `Best Line · ${line.points} banked style`);
  review.appendChild(summary);
  review.appendChild(el('p', 'k-sentence', (line.acts || []).map(a => a.name || a.trickId).join(' → ')));
  review.appendChild(pairRows(bestLineReviewRows(line), 'sf-crd-grid'));
  const acts = el('ol', 'k-rows');
  for (const act of line.acts || []) {
    const evidence = (act.evidence || []).map(e => String(e.kind || e.type || e.step || 'physical transfer').replaceAll('_', ' '));
    acts.appendChild(staticRow(act.name || act.trickId,
      Number.isFinite(act.tick) ? `${(act.tick / 60).toFixed(2)} simulation seconds` : 'Time not recorded',
      { sub: evidence.join(' → ') }));
  }
  review.appendChild(acts);
  review.appendChild(el('p', 'k-sentence', 'This account preserves the observed force route. Video is unavailable.'));
  // Same-seed practice with your own ghost when the tape exists. Practice runs file under the
  // 'practice' record mode — they can never enter the Swarm/Gauntlet comparisons.
  if (hooks && typeof hooks.onPractice === 'function') {
    const practice = word('Practice this line', 'k-word--fine');
    practice.addEventListener('click', () => hooks.onPractice(line));
    review.appendChild(practice);
  }
  return review;
}

function renderKillChain(band, defeat, death = null) {
  // Emphasize the source and cause of the damage. Their labels also carry this in forced colors.
  const chain = pairRows(killChainRows(defeat, death), 'sf-crres__chain',
    (label) => (['Killed by', 'Its weapon', 'Damage cause'].includes(label) ? 'k-bad' : ''));
  band.appendChild(chain);

  const vitals = vitalsFigures(defeat);
  if (!vitals.length) return;
  band.appendChild(el('p', 'k-sentence sf-crres__lead', 'What was left of you when it landed:'));
  const row = el('ul', 'k-rows sf-crres__vitals');
  for (const vital of vitals) {
    row.appendChild(staticRow(vital.word, vital.text, { valueClass: 'k-bad' }));
  }
  band.appendChild(row);
}

function renderLastSeconds(band, trail) {
  band.appendChild(el('p', 'k-sentence sf-crres__lead', lastSecondsLead(trail)));
  const { rows } = damageBreakdown(trail);
  if (!rows.length) return;
  const list = el('ul', 'k-rows sf-crres__hits');
  for (const row of rows) {
    const line = el('li', 'k-row k-row--static sf-crres__hit');
    const left = el('div');
    left.appendChild(el('span', 'k-row__name sf-crres__hit-name', row.weapon));
    const track = el('div', 'k-bar sf-crres__hit-track');
    const fill = el('div', 'k-bar__fill sf-crres__hit-fill');
    fill.style.width = `${Math.round(row.share * 100)}%`;
    track.appendChild(fill);
    left.appendChild(track);
    line.appendChild(left);
    const fig = el('span', 'k-row__num');
    fig.appendChild(el('span', 'k-t-fine k-62 sf-crres__hit-fig', `${counted(row.hits, 'hit', 'hits')}`));
    fig.appendChild(el('span', 'sf-crres__hit-fig', ` ${row.amount} damage`));
    line.appendChild(fig);
    list.appendChild(line);
  }
  band.appendChild(list);
}

function renderLedger(band, result) {
  const ledger = el('ul', 'k-rows sf-crd-grid');
  for (const [label, value] of resultRows(result)) {
    if (label === 'Stake') {
      ledger.appendChild(staticRow(label, swarmStakeFor(result.swarmStake).label,
        { sub: swarmStakePitch(result.swarmStake) }));
    } else ledger.appendChild(staticRow(label, value));
  }
  band.appendChild(ledger);
  // INF-035: the one real achievement, small and beside the score — the strongest banked
  // stunt as a cause-to-consequence line, or an honest alternative when there is none.
  const feat = featDiagram(result);
  if (feat) band.appendChild(el('p', 'k-sentence sf-crres__feat', feat.text));
}

/**
 * HOW THIS BUILD LANDS ITS DAMAGE — the causal tags phase 5 deferred to the GPU lane.
 *
 * Read from the COMPILED SPEC, not from the run's hits. Nothing accumulates per-arrival counts
 * during a run yet, so any figure claiming "8 direct, 16 chained" would be a model presented as a
 * measurement. The kinds are exact and honest: this is what the fit you finished with actually
 * does with a shot. Damage that arrives by CHAIN is a different game from damage that arrives by
 * BANK, and until now the results screen could not say which one you had been playing.
 *
 * Picks mix weapons and modifiers in one list, so the weapon is whichever pick resolves to a known
 * weapon and everything else is treated as a modifier. No weapon, no band — a results screen must
 * never fail to open because a build could not be read.
 */
export function causalKindsFromPicks(picks) {
  const entries = Array.isArray(picks) ? picks : [];
  const ids = [];
  for (const pick of entries) {
    if (pick && typeof pick.defId === 'string' && pick.defId) ids.push(pick.defId);
  }
  if (!ids.length) return [];
  const weaponIds = new Set(WEAPONS.map((w) => w && w.id).filter(Boolean));
  const weaponId = ids.find((id) => weaponIds.has(id)) || null;
  if (!weaponId) return [];
  const modifiers = ids.filter((id) => id !== weaponId && !weaponIds.has(id));
  const compile = (mods) => {
    try {
      const out = compileAttackSpec({ weapon: weaponId, modifiers: mods });
      return out && out.ok === true && out.spec ? out : null;
    } catch (_) {
      return null;
    }
  };
  // One unknown modifier used to take the whole band down, even though the weapon read perfectly.
  // That happens for real: an old run whose trait has since been renamed or retired. Falling back
  // to the weapon alone says less than the truth but never says nothing, and never leaves a results
  // screen with a silently missing section that looks like a bug.
  const compiled = compile(modifiers) || compile([]);
  if (!compiled) return [];
  try {
    return causalKindsFromSpec(compiled.spec);
  } catch (_) {
    return [];
  }
}

/** One sentence over the tags, so the figures keep their word. */
export function causalKindsLead(kinds) {
  const list = Array.isArray(kinds) ? kinds : [];
  if (!list.length) return '';
  if (list.length === 1 && list[0] === 'DIRECT') {
    return 'Every shot arrived the plain way: straight into whatever you were pointing at.';
  }
  if (list.length === 1) return `This build put its damage in by one route: ${list[0].toLowerCase()}.`;
  return `This build had ${list.length} ways in: ${list.map((k) => k.toLowerCase()).join(', ')}.`;
}

/** The build as one fine-print line — the sheet's "build code". */
export function buildCodeLine(picks) {
  return buildSteps(picks).map((step) => step.text).join(' · ');
}

function renderBuild(band, result) {
  const picks = Array.isArray(result?.picks) ? result.picks.filter(isRunBuildPick) : [];
  if (result?.openingEquipment) {
    const { gun } = result.openingEquipment;
    const start = gun ? `You started with a free ${weaponDisplayName(gun.defId)}.` : 'You started without a gun.';
    band.appendChild(el('p', 'k-sentence sf-crres__lead', start));
    if (!picks.length) return;
  }
  band.appendChild(el('p', 'k-sentence sf-crres__lead', buildLead(picks)));
  if (result && typeof result.buildName === 'string' && result.buildName) {
    band.appendChild(el('p', 'k-sentence sf-crres__build-name', result.buildName));
  }
  const kinds = causalKindsFromPicks(picks);
  if (kinds.length) {
    band.appendChild(el('p', 'k-sentence sf-crres__causal-lead', causalKindsLead(kinds)));
    // The causal tags as fine static words, the plain route at 38 %.
    const tags = el('div', 'k-words k-words--row sf-crres__causal');
    for (const kind of kinds) {
      const tag = el('span', 'k-t-fine sf-crres__causal-tag' + (kind === 'DIRECT' ? ' k-38' : ' k-62'), kind.toLowerCase());
      tag.setAttribute('data-kind', kind.toLowerCase());
      tags.appendChild(tag);
    }
    band.appendChild(tags);
  }
  const steps = buildSteps(picks);
  if (steps.length) {
    const chain = el('ul', 'k-rows sf-crres__build');
    for (const step of steps) {
      const node = el('li', 'k-row k-row--static sf-crres__step');
      const left = el('div');
      if (step.wave != null) {
        const wave = el('span', 'k-row__sub');
        wave.appendChild(el('span', 'sf-crres__step-word', 'Wave'));
        wave.appendChild(el('span', 'sf-crres__step-fig', ` ${String(step.wave)}`));
        left.appendChild(wave);
      }
      left.appendChild(el('span', 'k-row__name sf-crres__step-verb', step.verb));
      node.appendChild(left);
      node.appendChild(el('span', 'k-row__num', ''));
      chain.appendChild(node);
    }
    band.appendChild(chain);
  }
  const code = (result && typeof result.buildCode === 'string' && result.buildCode)
    ? result.buildCode
    : buildCodeLine(picks);
  if (code) band.appendChild(el('p', 'k-t-fine k-38 sf-crres__build-code', code));
}

/* --- SHARE BAND (PQ-160.02) ------------------------------------------------------------------
   The run as a code and its ghost as a block — files and codes, never a service. The code carries
   the seed, the build the run launched with, and the rules; the ghost block carries the recorded
   pose tape. Both are selectable text and real download links on every host. The three ways out
   stay the plate's only actions; the band adds two fine words, Copy result and Copy ghost —
   ordinary buttons, so a pad reaches them — that put the finished run on the clipboard.
   ------------------------------------------------------------------------------------------- */

/** A kit-fine download link: a real anchor carrying a data URI, not a button. */
function shareLink(row, label, text, filename, ariaLabel) {
  const a = el('a', 'k-word k-word--fine sf-crres__share-link', label);
  const href = shareTextHref(text);
  if (!href) return;
  a.href = href;
  a.download = filename;
  a.setAttribute('aria-label', ariaLabel || label);
  row.appendChild(a);
}

function selectableText(row, className, value, ariaLabel) {
  // The field is one line that scrolls inside its own box — never wraps over a neighbour.
  const field = el('input', className);
  field.type = 'text';
  field.readOnly = true;
  field.value = value;
  field.setAttribute('aria-label', ariaLabel);
  field.addEventListener('focus', () => { try { field.select(); } catch { /* stub DOM */ } });
  field.addEventListener('click', () => { try { field.select(); } catch { /* stub DOM */ } });
  row.appendChild(field);
  return field;
}

/** One share item: a single aligned row — caption, field, save link. Returns the field. */
function shareItem(band, { caption, value, ariaLabel, linkLabel, filename, linkAria }) {
  const item = el('div', 'sf-crres__share-item');
  const row = el('div', 'sf-crres__share-row');
  row.appendChild(el('span', 'k-caps sf-crres__share-cap', caption));
  const field = selectableText(row, 'k-input sf-crres__share-code', value, ariaLabel);
  if (linkLabel) shareLink(row, linkLabel, value + '\n', filename, linkAria);
  item.appendChild(row);
  band.appendChild(item);
  return field;
}

/**
 * Select a field's text so a manual copy is one keystroke away. Best effort on any host. The
 * share band sits at the foot of the scrolling ledger, whose last 28px fade out: a field only
 * scrolled "nearest" lands inside that fade, so it is centred instead.
 */
function selectField(field) {
  try { field.focus({ preventScroll: true }); field.select(); } catch { /* manual selection stays available */ }
  revealInLedger(field);
}

/** Centre a node in the scrolling ledger so what just changed is read, not buried in the fade. */
function revealInLedger(node) {
  try { node.scrollIntoView({ block: 'center', inline: 'nearest' }); } catch { /* stub DOM */ }
}

/** Names and capped ranks come from the same catalogs as the live hand. Only public
 * labels enter this line, even when the full result also contains a wreck or ghost. */
export function swarmBuildReceipt(result) {
  if (result?.ruleset !== SWARM_RULESET || !result.outcome || !result.swarmBuild) return null;
  const { hullId, nodes } = result.swarmBuild;
  const hull = SHIPS.find(ship => ship.id === hullId)?.name;
  const room = survivalArenaById(result.arenaId)?.label;
  const round = runOverRound(result);
  if (!hull || !room || !Number.isInteger(round) || round < 1 || !Array.isArray(nodes)) return null;
  const ranks = heldRankEntries({ pilot: { nodes } }).map(({ label, rank }) => `${label} ${rank}`);
  return `Swarm · ${hull} · ${room} · Round ${round} · ${ranks.join(' + ') || 'No ranked cards'}`;
}

/**
 * Copy result, build or ghost from the finished run. The
 * clipboard is a convenience, never a service: when the host refuses, the text lands selected in
 * a field and the status line says so — the note follows what actually happened, not the click.
 */
function shareCopyRow(band, { summary, receipt, ghostText, ghostField }) {
  if (!summary && !receipt && !ghostText) return;
  const actions = el('div', 'sf-crres__share-actions');
  const status = el('p', 'k-t-fine k-62 sf-crres__share-status');
  status.setAttribute('role', 'status');
  status.setAttribute('aria-live', 'polite');
  const copyWord = (label, ariaLabel, onClick) => {
    const button = word(label, 'k-word--fine sf-crres__share-link sf-crres__share-copy');
    button.setAttribute('aria-label', ariaLabel);
    button.addEventListener('click', onClick);
    actions.appendChild(button);
    return button;
  };
  const addLine = (caption, value, description) => {
    if (!value) return;
    let field = null;
    copyWord(`Copy ${caption.toLowerCase()}`, description, () => {
      copyShareText(value).then((copied) => {
        if (copied) {
          status.textContent = `${caption} copied — paste it anywhere.`;
          revealInLedger(status);
          cue('confirm');
          return;
        }
        // No clipboard (or it refused): show the line itself, selected, in a field of its own.
        // The note goes first: its line grows the band, and the field is scrolled into view
        // against the finished height.
        status.textContent = `${caption} is selected in the field — copy it from there.`;
        field ??= shareItem(band, { caption, value, ariaLabel: `${caption} line` });
        selectField(field);
      });
    });
  };
  addLine('Result', summary, 'Copy the result as one line to post');
  addLine('Build', receipt, 'Copy the hull, room, round and card ranks');
  if (ghostText) {
    copyWord('Copy ghost', 'Copy the ghost block', () => {
      copyShareText(ghostText).then((copied) => {
        if (copied) {
          status.textContent = 'Ghost copied — paste it into another copy of the game.';
          revealInLedger(status);
          cue('confirm');
          return;
        }
        status.textContent = 'Ghost is selected in its field — copy it from there.';
        if (ghostField) selectField(ghostField);
      });
    });
  }
  band.appendChild(actions);
  band.appendChild(status);
}

export function buildShareBand(result, runRecord = null, { onRematch } = {}) {
  // Without a settled record there is nothing honest to share: the old plate printed a run code
  // beside 'No flight record was kept for that run.' (DEMO-SWARM-UX-2 contradiction).
  if (!result) return null;
  // A Swarm result that has not settled its outcome is an interim plate; the code waits for the
  // Run Over plate or the finished record. A left run (outcome 'aborted') still shares.
  if (result.ruleset === SWARM_RULESET && !result.outcome) return null;
  // SWARM-08 B5 — a Circuit run's route is not carried by the current run code, so the plate
  // makes no reproduction claim it cannot honour.
  if (result && (result.circuit || result.recordRules?.circuit)) return null;
  const setup = lastCrucibleSetup();
  let profile = null;
  try { profile = loadCrucibleMeta(); } catch { profile = null; }
  const ghost = ghostShareForRun(profile, {
    seed: result && Number.isInteger(result.seed) ? result.seed : null,
  });
  const code = runShareCodeForRun(setup, result, { ghostHash: ghost ? ghost.hash : null, run: runRecord });
  const hasCard = result?.ruleset === SWARM_RULESET;
  // Failed starts also publish an aborted result. Never invite another pilot
  // into a course that did not build. A deliberate End run is a played room.
  const course = hasCard && (result.outcome !== 'aborted' || result.stopReason === 'player_retired')
    && encodeSwarmCourse(result);
  const receipt = swarmBuildReceipt(result);
  if (!receipt && !course && !code && !ghost?.text) return null;

  const band = el('div', 'sf-crres__band sf-crres__share');
  band.dataset.band = 'share';
  const title = el('p', 'k-caps sf-crres__band-title', 'Share');
  title.setAttribute('role', 'heading');
  title.setAttribute('aria-level', '2');
  band.appendChild(title);

  if (course) {
    const field = shareItem(band, { caption: 'Course', value: course, ariaLabel: 'Swarm course code' });
    if (onRematch) {
      const play = word('Play unranked', 'k-word--fine sf-crres__share-link');
      play.dataset.action = 'rematch';
      play.setAttribute('aria-label', 'Rematch this course in unranked practice');
      play.addEventListener('click', () => onRematch(course, play));
      field.parentNode.appendChild(play);
    }
    band.appendChild(el('p', 'k-t-fine k-38 sf-crres__share-note',
      'Same room and seed, fresh build. Paste in Swarm → More → Share codes to practice without rewards.'));
  }

  if (hasCard) {
    const card = el('a', 'k-word', 'Save run card');
    card.setAttribute('download', `spaceface-swarm-${result.seed ?? 'run'}.svg`);
    band.refreshCard = initials => {
      const saved = loadCrucibleMeta().cabinet.entries.find(row => row.id === result.cabinetEntryId);
      const href = runCardHref(runCardSvg(runCardModel(result, { initials: initials || saved?.initials, code })));
      if (href) card.setAttribute('href', href);
    };
    band.refreshCard(); band.appendChild(card);
  }

  if (code || (ghost && ghost.text)) {
    // One explainer for the whole register — two per-item notes were what pushed the ghost row
    // under the ledger's clip edge. The sentence only claims a recorded hull when there is one
    // (DEMO-SWARM-UX-2: never contradict the fields that actually exist).
    const note = code && ghost && ghost.text
      ? 'Same seed, same build, same rules — another machine reproduces this run; the recorded hull races you there. A code selects itself when you touch it.'
      : code
        ? 'Same seed, same build, same rules — another machine reproduces this run. A code selects itself when you touch it.'
        : 'The recorded hull races you there. A code selects itself when you touch it.';
    band.appendChild(el('p', 'k-t-fine k-38 sf-crres__share-note', note));
  }

  if (code) {
    shareItem(band, {
      caption: 'Run code',
      value: code,
      ariaLabel: 'Run share code',
      linkLabel: 'Save run code',
      filename: `spaceface-run-${result && Number.isInteger(result.seed) ? result.seed : 'share'}.txt`,
      linkAria: 'Download the run code as a file',
    });
  }

  let ghostField = null;
  if (ghost && ghost.text) {
    ghostField = shareItem(band, {
      caption: 'Ghost file',
      value: ghost.text,
      ariaLabel: 'Ghost share code',
      linkLabel: 'Save ghost file',
      filename: `spaceface-ghost-${ghost.hash}.txt`,
      linkAria: 'Download the ghost as a file',
    });
  }
  shareCopyRow(band, {
    summary: runShareSummary(result, { code }),
    receipt,
    ghostText: ghost && ghost.text ? ghost.text : null,
    ghostField,
  });
  return band;
}

// A pilot who pressed a way back to the door from a results plate asked for its choices. A retired
// first run files no record, so without this "Change ship" would open a door with no ship to change.
const askedForChoices = new WeakSet();

function leaveCrucibleResults(ctx, openHangar = false) {
  if (openHangar) askedForChoices.add(ctx.bus);
  ctx.bus.emit('game:over:dismissed', {});
  ctx.bus.emit('game:exitToMenu', { source: 'crucible_results' });
  ctx.bus.emit('ui:closeAll', {});
  ctx.bus.emit('ui:pushScreen', { id: 'mainMenu' });
  if (openHangar) ctx.bus.emit('ui:pushScreen', { id: 'crucible' });
}

/**
 * DEMO-RUNOVER-1 — one Again press, guaranteed. Enter, Space or R is owned at the document
 * in capture so no focus state (an autofocus race, focus dropped to the body) and no root-path
 * dependency can silently drop the first Enter or Space. A focused quiet word (Hangar, Menu,
 * Same seed, Take the win) or download link keeps its own native activation; anything else the
 * key lands on is Again. A screen pushed above the plate re-owns the keys (the stack check). An empty or missing
 * stack still counts as top — that is the first-frame race that swallowed the demo's first
 * Enter. dispose/mount tear the listener down.
 */
function runOverPlateIsTop(ctx, screenDef) {
  if (screenDef && screenDef._plateOpen === false) return false;
  const stack = ctx && ctx.state && ctx.state.ui && ctx.state.ui.screenStack;
  if (Array.isArray(stack)) {
    // An active empty stack means gameplay or loading (no modal top) — never swallow Space/Enter.
    if (stack.length === 0) return false;
    return stack[stack.length - 1] === 'crucibleResults';
  }
  return true;
}

// Rule (owner, 2026-12): the killer screen is read, not skipped. SurvivalResults already holds 0.6 s
// for the explosion; a short 280 ms guard matches the spray-in entrance so a key held through death
// cannot skip the plate while avoiding any dead wait once the beat lands. Space never restarts.
const RUN_OVER_LOCKOUT_MS = 280;
// Only a defeat is preceded by the 0.6 s explosion hold; the win, retired, cashed-out and reading
// plates open cold (the reading plate is never the after-explosion beat), so a mash through the
// final kill needs the longer guard there.
const RUN_OVER_LOCKOUT_COLD_MS = 700;
const runOverLockoutMs = (screenDef) => (screenDef && screenDef._runOverKind && screenDef._runOverKind !== 'defeat' ? RUN_OVER_LOCKOUT_COLD_MS : RUN_OVER_LOCKOUT_MS);
const runOverClock = () => (typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now());
function runOverLocked(screenDef) {
  return screenDef && screenDef._runOverOpenedAt != null && runOverClock() - screenDef._runOverOpenedAt < runOverLockoutMs(screenDef);
}

export function mountRunOverKeys(screenDef, doc, isTop, confirm) {
  removeRunOverKeys(screenDef, doc);
  screenDef._runOverKeySpec = { isTop, confirm };
  screenDef._runOverOpenedAt = runOverClock();
  screenDef._runOverKey = (event) => {
    const spaceKey = event.key === ' ' || event.code === 'Space';
    const confirmKey = event.key === 'Enter' || event.key === 'r' || event.key === 'R' || event.code === 'KeyR';
    if (!confirmKey && !spaceKey) return;
    if (!isTop()) return; // a screen above the plate owns the keys
    if (event.repeat || spaceKey || runOverLocked(screenDef)) {
      // Swallow it so a focused Again word cannot be clicked natively by the mash; Space does nothing here.
      if (event.repeat || confirm.owns(event.target) || runOverLocked(screenDef)) {
        if (typeof event.preventDefault === 'function') event.preventDefault();
        if (typeof event.stopPropagation === 'function') event.stopPropagation();
      }
      return;
    }
    const target = event.target;
    if (target && target.tagName) {
      const tag = String(target.tagName).toUpperCase();
      // A focused word on the plate answers its own key natively; a text field never happens
      // on this plate, but the rule costs nothing and keeps the handler honest elsewhere.
      if (isTextEntryTarget(target)) return;
      // A focused download link (Save run card / Save run code) keeps its native Enter
      // activation, exactly as a focused quiet word does — Enter downloads, never Play again.
      if (tag === 'A' || (typeof target.closest === 'function' && target.closest('a'))) return;
      if (tag === 'BUTTON' && !confirm.owns(target)) return;
    }
    if (typeof event.preventDefault === 'function') event.preventDefault();
    if (typeof event.stopPropagation === 'function') event.stopPropagation();
    confirm.press();
  };
  // Store the handler even when this document cannot listen (the focused test stub): callers
  // still invoke it. Capture on a live document beats any child that would stop the bubble.
  if (doc && typeof doc.addEventListener === 'function') {
    doc.addEventListener('keydown', screenDef._runOverKey, true);
  }
}

function removeRunOverKeys(screenDef, doc) {
  if (!screenDef._runOverKey) return;
  if (doc && typeof doc.removeEventListener === 'function') {
    doc.removeEventListener('keydown', screenDef._runOverKey, true);
    doc.removeEventListener('keydown', screenDef._runOverKey);
  }
  const root = screenDef._root;
  if (root && typeof root.removeEventListener === 'function') {
    root.removeEventListener('keydown', screenDef._runOverKey);
  }
  screenDef._runOverKey = null;
}

/** Enter / R / pad A click the plate's declared primary (Space never does; see RUN_OVER_LOCKOUT_MS). */
function bindRunOverConfirm(screenDef, rootEl, ctx, button) {
  if (button && button.dataset) button.dataset.padPrimary = 'true';
  // A keyboard- or pad-made click (detail 0) inside the lockout is the mash, not a choice.
  if (button && typeof button.addEventListener === 'function') {
    button.addEventListener('click', (event) => {
      if (event && event.detail === 0 && runOverLocked(screenDef)) {
        if (typeof event.stopImmediatePropagation === 'function') event.stopImmediatePropagation();
        if (typeof event.preventDefault === 'function') event.preventDefault();
      }
    }, true);
  }
  const doc = (rootEl && rootEl.ownerDocument) || (typeof document !== 'undefined' ? document : null);
  mountRunOverKeys(screenDef, doc, () => runOverPlateIsTop(ctx, screenDef), {
    owns: (target) => target === button,
    press: () => { if (button && typeof button.click === 'function') button.click(); },
  });
}

/** Keep the action's name short. Read the loadout from the launch, never the
 * upgrades the pilot piled onto the ship during the run. */
function appendAgainFace(button, result) {
  const setup = lastCrucibleSetup();
  const arenaName = ARENA_DESCRIPTIONS[result?.arenaId]?.[0] || ARENA_DESCRIPTIONS[setup?.arenaId]?.[0];
  const hull = SHIPS.find(ship => ship.id === setup?.hullId)?.name;
  const difficulty = setup?.swarmStake && swarmStakeFor(setup.swarmStake).label;
  const threats = normalizeThreatIds(setup?.swarmThreats).map(id => SWARM_THREAT_BY_ID[id].name);
  const info = [arenaName, hull, difficulty, ...threats].filter(Boolean);
  button.appendChild(el('span', 'sf-runover__again-word', 'Play again'));
  if (info.length) {
    const readback = el('span', 'sf-runover__again-readback');
    readback.setAttribute('aria-hidden', 'true');
    if (arenaName) {
      const arena = el('span', 'sf-runover__again-arena', arenaName);
      arena.setAttribute('aria-hidden', 'true');
      readback.appendChild(arena);
    }
    const extra = [hull, difficulty, ...threats].filter(Boolean).join(' · ');
    if (extra) readback.appendChild(el('span', '', (arenaName ? ' · ' : '') + extra));
    button.appendChild(readback);
    button.setAttribute('aria-description', info.join(' · '));
  }
  const key = el('span', 'sf-runover__key', '');
  key.dataset.keycap = 'Enter';
  if (typeof key.setAttribute === 'function') key.setAttribute('aria-hidden', 'true');
  button.appendChild(key);
  if (typeof button.setAttribute === 'function') button.setAttribute('aria-label', 'Play again');
}

/**
 * DEMO-RUNOVER-2 — the loading veil covers #screens but does not remove it from layout, so a
 * plate left at display:flex still answers the probe (and a second Enter) for the whole load.
 * Hide the element itself, drop the class the probe looks for, and close the screen stack.
 * A later periodic refresh must not build the plate back over the veil (_runOverDismissed).
 */
function dismissRunOverPlate(screenDef, rootEl, ctx, doc) {
  screenDef._runOverDismissed = true;
  screenDef._plateOpen = false;
  screenDef._againQueued = false;
  removeRunOverKeys(screenDef, doc);
  if (rootEl) {
    if (typeof rootEl.classList?.remove === 'function') rootEl.classList.remove('sf-runover');
    else if (typeof rootEl.className === 'string') {
      rootEl.className = rootEl.className.split(/\s+/).filter((name) => name && name !== 'sf-runover').join(' ');
    }
    rootEl.hidden = true;
    if (typeof rootEl.setAttribute === 'function') rootEl.setAttribute('aria-hidden', 'true');
    try { rootEl.inert = true; } catch { /* the hidden flag is the contract */ }
    const style = rootEl.style;
    if (style && typeof style.setProperty === 'function') style.setProperty('display', 'none', 'important');
    else if (style) style.display = 'none';
  }
  ctx.bus.emit('ui:closeAll', {});
}

// A queued click on a detached button (or another exit during game:new)
// belongs to the old plate. Take ownership before calling into the launch bus.
function claimRunOver(screen, root, ctx, button) {
  if (screen._runOverDismissed || !runOverPlateIsTop(ctx, screen) || button?.disabled
    || (button && root.contains && !root.contains(button))) return false;
  screen._runOverDismissed = true;
  screen._againQueued = false;
  endRunOverFilm(root, ctx);
  try { clearKillcamTape(); } catch { /* the replay is optional */ }
  return true;
}

function exitRunOver(screen, root, ctx, button, hangar = false) {
  if (!claimRunOver(screen, root, ctx, button)) return;
  cue('close');
  removeRunOverKeys(screen, root.ownerDocument || globalThis.document);
  leaveCrucibleResults(ctx, hangar);
}

// One handoff to the next setup screen on this game's bus. A return to a
// changed catalog should land on the choice that needs fixing, never boot a
// different gun or replace a retired ship silently.
const repairPick = new WeakMap();
function unavailableSwarmPick(setup) {
  if (!setup?.zeroScrapOpening) return null;
  if (!crucibleHullChoices().some(hull => hull.hullId === setup.hullId && hull.earned)) return 'ship';
  if (!COMBAT_LAB_ARENAS.some(room => room.id === setup.arenaId)) return 'arena';
  const gun = setup.retryOpeningEquipment?.gun;
  if (gun && !swarmOpeningGuns(setup.hullId).some(row =>
    row.defId === gun.defId && row.offerId === gun.offerId && row.slotIndex === gun.slotIndex)) return 'gun';
  return null;
}

/** One Again press: end the film, start the next run, and take the plate off the screen. */
function startRunOverAgain(screenDef, rootEl, ctx, doc, retry, button, result = null) {
  if (!claimRunOver(screenDef, rootEl, ctx, button)) return;
  const repair = retry?.ruleset === SWARM_RULESET && unavailableSwarmPick(retry.setup);
  if (!retry || repair) {
    if (repair) repairPick.set(ctx.bus, repair);
    removeRunOverKeys(screenDef, doc);
    leaveCrucibleResults(ctx, true);
    if (repair) ctx.bus.emit('toast', { kind: 'error', text: 'Last ' + repair + ' unavailable. Choose another.', ttl: 4 });
    return;
  }
  if (button) button.disabled = true;
  const setup = retry.setup;
  cue('confirm');
  queueSwarmRetryCounter(result, setup);
  if (!requestSharedCrucibleRun(ctx.bus, setup, retry.ruleset)) {
    queueSwarmRetryCounter(null);
    if (button) button.disabled = false;
    screenDef._runOverDismissed = false;
    return;
  }
  dismissRunOverPlate(screenDef, rootEl, ctx, doc);
}

/** The Kill button's own film-end, shared by every launch word: the staged replay stops and the
 *  authored still is the picture, exactly as the visible Skip leaves it. */
function endRunOverFilm(rootEl, ctx) {
  try { skipKillcamPlayback(); } catch { /* the replay is optional */ }
  const ui = ctx && ctx.state && ctx.state.ui;
  if (ui && ui.stageRequest && ui.stageRequest.scene === 'crucible-killcam') ui.stageRequest = null;
  if (rootEl && rootEl.dataset) rootEl.dataset.kStage = 'plate';
  const skipWord = rootEl && typeof rootEl.querySelector === 'function'
    ? rootEl.querySelector('.sf-runover__skip') : null;
  if (skipWord) skipWord.hidden = true;
}

// The Run Over plate's hero words (headline, figures, labels, the keys) are set in capitals on
// purpose, in the stencil face; the type governor (orrery/typeGovernor.js) lifts sheet-forced
// capitals everywhere else on #screens, so these opt out of it.
function keepInk(node) {
  if (node && node.dataset) node.dataset.typeInk = 'keep';
  return node;
}

function finishRelayReplay(screen, root, ctx) {
  screen._showRelay.textContent = 'Replay';
  screen._showRelay = null;
  endRunOverFilm(root, ctx);
  root.classList.remove('is-replaying');
  (ctx.screenManager || ctx.screens)?.syncVisibility?.();
}

// Use the same voluntary cut on every results layout. While a named relay
// is on the plate, never stage the unrelated final seconds of the run.
function bindRelayReplay(screen, root, ctx, result, button) {
  button.dataset.action = 'replay';
  button.addEventListener('click', () => {
    if (screen._runOverDismissed || !screen._plateOpen || !root.contains(button)) return;
    if (screen._showRelay) return finishRelayReplay(screen, root, ctx);
    if (!ctx.state.settings?.video?.motionReduce && playRelayTape(result.highlight)) {
      screen._showRelay = button;
      button.textContent = 'Skip replay';
      root.classList.add('is-replaying');
      (ctx.screenManager || ctx.screens)?.syncVisibility?.();
    }
  });
}

export const crucibleResultsScreen = {
  id: 'crucibleResults',
  data: { locked: true },

  // THE INSTANT KILL-CAM (DEMO_READINESS_2026-09-20 §4, "The toy (swarm)"): the results
  // screen stands on the recorded round tail — the last ~5 s of the fight, played once
  // behind the plate. The manager asks this def for a stage spec while the screen is top;
  // the spec is plain data (no renderer import), and null is the designed fallback every
  // time: under reduced motion, after the visible SKIP, or when no tape was recorded.
  stage(ctx) {
    const last = resultsOwner(ctx)?.lastResult?.();
    if (last?.stopReason === 'player_retired') return null;
    if (last?.bestMoment?.kind === 'relay' && !this._showRelay) return null;
    // Run Over, Run ended and Cashed out read on a still plate: no film behind them. Only the
    // round-30 win and the Gauntlet plates keep their staged replay.
    const plate = swarmPlateKind(last);
    if (plate && plate !== 'win' && !this._showRelay) return null;
    return killcamStageRequestFor(ctx && ctx.state);
  },

  mount(rootEl, ctx) {
    rootEl.innerHTML = '';
    if (typeof rootEl.classList?.remove === 'function') rootEl.classList.remove('sf-runover', 'has-deathdial');
    removeRunOverKeys(this, rootEl.ownerDocument || (typeof document !== 'undefined' ? document : null));
    rootEl.classList.add('k-screen', 'k-screen--stage', 'sf-crucible-door', 'sf-crucible-results');
    injectOrreryScreens(); injectCrucibleResultsLayouts(); rootEl.classList.add('orr-crucible');
    // PQ-146 Phase 3: retry launches start here, so the callout layer re-ensures with the plate.
    // The dispose below releases it — a finished run has nothing more to name.
    try { ensureStuntCallout(ctx); } catch { /* presentation must never block the plate */ }
    // Same feat hearing as the door's, so a plate reached without the door (a retry, a direct
    // launch) still stamps the run it closes. One tracker per bus; installing twice is a no-op.
    runOverFeatTrackerFor(ctx?.bus);
    rootEl.dataset.kReady = '0';
    rootEl.setAttribute('role', 'dialog');
    rootEl.setAttribute('aria-modal', 'true');
    rootEl.setAttribute('aria-labelledby', 'sf-crucible-results-title');

    const owner = resultsOwner(ctx);
    const result = owner && typeof owner.lastResult === 'function' ? owner.lastResult() : null;
    // The screen manager mounts a screen once and re-shows the cached root on every later push.
    // The plate's signature is what refresh() compares — a new run always ends at a new mark.
    this._root = rootEl;
    this._plateOpen = true;
    this._runOverDismissed = false;
    if (this._showRelay) rootEl.classList.remove('is-replaying');
    this._showRelay = null;
    this._againQueued = false;
    this._runOverKeySpec = null;
    this._resultSig = resultVersion(owner);
    rootEl.hidden = false;
    try { rootEl.inert = false; } catch { /* optional */ }
    if (typeof rootEl.removeAttribute === 'function') rootEl.removeAttribute('aria-hidden');
    if (rootEl.style && typeof rootEl.style.removeProperty === 'function') rootEl.style.removeProperty('display');
    rootEl.dataset.stamp = resultStamp(result);

    rootEl.dataset.outcome = (result && result.outcome) || 'empty';

    // Seal the kill-cam tape once, engraved with the run's seed; the stage's own seal is
    // idempotent and gets exactly this tape. A seal failure must never take down the plate.
    const plateKind = swarmPlateKind(result);
    try {
      if (result?.bestMoment?.kind !== 'relay' && result?.stopReason !== 'player_retired' && (!plateKind || plateKind === 'win')) takeKillcamTape({ seed: result && result.seed });
    } catch { /* the replay is optional */ }

    // RUN OVER: a Swarm death reads as a short line, who killed you, your build, round, kills and
    // time, then Again under Enter. An ended run, a cash-out at the Bench and the round-30 win
    // read on the same plate.
    if (plateKind) {
      this._mountRunOver(rootEl, ctx, result, plateKind);
      return;
    }
    // The record is still settling. Again is live on this first frame — a press now starts the
    // next run, and a press that arrives before the launch setup is remembered until it is.
    if (!result && ctx?.state?.run?.kind === 'survival') {
      this._mountRunOverReading(rootEl, ctx);
      return;
    }

    // .k-title — the identity word, and the owner's sentence, verbatim. The structured chain below
    // re-states it in fielded form; it never rewrites it, because survivalResults owns the wording.
    const title = el('header', 'k-title');
    const h = el('h1', 'k-display k-t-title', resultTitle(result));
    h.id = 'sf-crucible-results-title';
    title.appendChild(h);
    title.appendChild(el('p', 'k-sentence k-sentence--emph sf-crd-headline',
      result && result.headline ? result.headline : 'The run ended.'));
    if (result?.recordRules?.mode === 'practice') {
      title.appendChild(el('p', 'k-sentence', PRACTICE_RUN_NOTE));
    } else if (result?.stopReason === 'player_retired' && result.bankLine) {
      title.appendChild(el('p', 'k-sentence', result.bankLine));
    } else if (result?.ruleset === 'scored' && Number.isSafeInteger(result.bankedBounty) && result.bankedBounty > 0) {
      title.appendChild(el('p', 'k-sentence', `${result.bankedBounty.toLocaleString()} cr added to the Swarm hangar.`));
    }
    rootEl.appendChild(title);

    // SWARM-05 §7.4 — celebrate FIRST, post-mortem second. The swarm plate leads with what
    // the run just paid: the stars it minted, the checkpoint it banked, the bounty into the
    // hangar total, any unlock it earned, the NEW BEST stamp, and the goal now ahead. Every
    // figure reads the settled result straight — the plate never re-derives eligibility.
    // A gauntlet (or recordless) plate reads exactly as before.
    if (result && result.ruleset === SWARM_RULESET) {
      const celebrate = resultCelebration(result);
      if (celebrate) rootEl.appendChild(celebrate);
    }

    // .k-stage — two columns: the story (the sections in their order) and the ledger. The story is
    // first in the DOM so a reader meets "How it ended" before the figures; the ledger column is
    // ordered to the left of it by the kit (`k-order-first`).
    const stage = el('section', 'k-stage k-panel sf-crres__stage');
    const story = el('div', 'k-stage k-stage--scroll sf-crres__story');
    const ledger = el('div', 'k-hang k-order-first sf-crres__ledger');
    stage.appendChild(story);
    stage.appendChild(ledger);

    if (!result) {
      // No record kept. Say so — a dead player must never be handed a blank plate — and still
      // offer every way out below. A live survival run never reaches this plate: it mounts the
      // Run Over reading plate above, with Again already live.
      story.appendChild(el('p', 'k-empty sf-crres__empty', 'No flight record was kept for that run.'));
    }

    for (const id of resultSectionOrder(result)) {
      const band = el('div', 'sf-crres__band');
      band.dataset.band = id;
      // A heading role rather than an <h2>, so the sections read as one column of sentences.
      const bandTitle = el('p', 'k-caps sf-crres__band-title', sectionTitle(id, result.outcome, result));
      bandTitle.setAttribute('role', 'heading');
      bandTitle.setAttribute('aria-level', '2');
      band.appendChild(bandTitle);
      if (id === 'story') renderStory(band, result);
      else if (id === 'kill_chain') renderKillChain(band, result.defeat, result.death);
      else if (id === 'last_seconds') renderLastSeconds(band, result.damageTrail);
      else if (id === 'ledger') renderLedger(band, result);
      else if (id === 'build') renderBuild(band, result);
      (id === 'ledger' ? ledger : story).appendChild(band);
    }

    // The stunt combo band reads the stunt module's combo snapshot in parallel with
    // survivalResults (PQ-146.01). Absent state or an empty meter renders nothing, so every
    // plate that predates the meter reads exactly as before.
    try {
      const combo = stuntComboFor(ctx);
      if (combo) {
        const band = el('div', 'sf-crres__band');
        const bandTitle = el('p', 'k-caps sf-crres__band-title', 'Stunt combo');
        bandTitle.setAttribute('role', 'heading');
        bandTitle.setAttribute('aria-level', '2');
        band.appendChild(bandTitle);
        renderCombo(band, combo, result && result.ruleset);
        ledger.appendChild(band);
      }
    } catch {
      // A combo read failure must never take down the results plate.
    }

    const bestLine = normalizeBestLine({ ...(result?.bestLine || ctx?.state?.stunts?.combo?.bestLine),
      seed: result?.seed, recordRules: result?.recordRules });
    if (bestLine) story.appendChild(renderBestLineReview(bestLine));

    // FB-028: the sheet prints the sim's stunt rows and the streak.
    // It does not score them. A sheet failure must never take the plate down.
    if (result) {
      try {
        const readings = crucibleSheetReadings();
        ledger.appendChild(renderResultsSheet(resultsSheetModel({
          result: { ...result, arenaLabel: result.arenaLabel || ARENA_DESCRIPTIONS[result.arenaId]?.[0] || survivalArenaById(result.arenaId)?.label },
          overconfidenceStreak: readings.streak,
        })));
      } catch {
        // The story and the ledger already stand.
      }
    }

    // PQ-160.02: the run as a code, its ghost as a block. Sharing must never take the plate down.
    try {
      const shareBand = buildShareBand(result, ctx?.state?.run ?? null);
      const cabinetBand = createCabinetEntryBand({ doc: rootEl.ownerDocument || document, result,
        onSaved: initials => shareBand?.refreshCard?.(initials) });
      if (cabinetBand) ledger.appendChild(cabinetBand);
      if (shareBand) ledger.appendChild(shareBand);
    } catch {
      // A share-surface failure must never take down the results plate.
    }
    rootEl.appendChild(stage);

    // ORRERY §6: a death is read off an instrument -- the ship, what was left of it, the blow from
    // its bearing, the last hits -- beside the story and the ledger. The kill-chain and last-seconds
    // rows stay in the plate for the ear (the dial is aria-hidden); the eye reads the dial.
    this._dial = null;
    if (result && result.defeat) {
      const dialHost = el('div', 'sf-crres__dial');
      dialHost.setAttribute('aria-hidden', 'true');
      // built detached; it joins the plate only where it can draw (a real layout, SVG). It stands in
      // the right of the whole plate, beside the title as well as the columns, so it has the height.
      this._dial = createDeathDial({ host: dialHost, ...deathDialSpec(result, ctx) });
      if (this._dial.active()) {
        rootEl.appendChild(dialHost);
        rootEl.classList.add('has-deathdial');
        // the run in four figures at the head of the left column; the full ledger stays for the ear
        ledger.insertBefore(resultFigures(result), ledger.firstChild);
        // r2: the abbreviated hit legend rides in the dial's caption, where the full legend sits;
        // the stylesheet shows it exactly where the dial hides its own (a short plate).
        const hitLegend = abbreviatedHitLegend(result);
        if (hitLegend && dialHost.querySelector) {
          const capEl = dialHost.querySelector('.orr-deathdial__caption');
          if (capEl) capEl.appendChild(el('p', 'orr-crres-hitlegend', hitLegend));
        }
      }
    }

    // .k-corner — the hero number: the best chain (swarm) or the score (gauntlet).
    const heroSpec = resultHero(result);
    if (heroSpec) {
      const corner = el('aside', 'k-corner sf-crres__hero');
      corner.appendChild(heroBlock(heroSpec.number, heroSpec.word, 'k-hero--hero k-hero--signal'));
      rootEl.appendChild(corner);
    }

    // .k-foot — the three ways out, as words.
    const foot = el('footer', 'k-foot sf-crd-foot');
    const footWords = el('ul', 'k-words k-words--row');
    footWords.setAttribute('aria-label', 'After the run');
    const addWord = (button) => {
      const li = el('li');
      li.appendChild(button);
      footWords.appendChild(li);
      return button;
    };

    // The kill-cam's visible SKIP: the fight is playing behind the plate right now, so the
    // word leads the ways out. After it, the authored still is the picture and stays so.
    if (result?.bestMoment?.kind === 'relay') {
      story.appendChild(el('p', 'sf-crres__band', runOverBestMomentLine(result)));
      if (result.highlight && !ctx.state.settings?.video?.motionReduce) {
        bindRelayReplay(this, rootEl, ctx, result, addWord(word('Replay', 'k-word--emph sf-crres__replay')));
      }
    } else if (result?.stopReason !== 'player_retired' && ctx && ctx.state && killcamStageRequestFor(ctx.state)) {
      const skipCam = addWord(word('Skip the kill-cam', 'k-word--emph'));
      skipCam.addEventListener('click', () => {
        skipKillcamPlayback();
        // The manager is the steady writer of stageRequest and re-syncs on screen moves;
        // this screen is the top staged screen naming its own request null, and the
        // manager re-owns the field on the next transition.
        const ui = ctx.state && ctx.state.ui;
        if (ui && ui.stageRequest && ui.stageRequest.scene === 'crucible-killcam') {
          ui.stageRequest = null;
        }
        rootEl.dataset.kStage = 'plate'; // the authored still fades back in
        if (skipCam.parentElement) skipCam.parentElement.hidden = true;
      });
    }

    // FB-086 — one kill recorder: the results replay IS the killcam tape (the staged film above
    // and its visible Skip). The two-body ring's words retired — the ring flattened the fight to
    // two dots while the tape played the same five seconds with every hull and round. The result
    // model no longer records a kill replay at all; the killcam tape is the one results replay.
    // C01-03 — the round-30 win offers exactly two ways off the plate, nothing else: bank it
    // and leave through the ordinary hangar exit, or keep going into the deep course with
    // the win already banked. The run's phase machine owns the resume; the plate only asks.
    const winOffers = resultWinOffers(result);
    if (winOffers) {
      let focusWord = null;
      for (const offer of winOffers) {
        const button = addWord(word(offer.label, 'k-word--emph'
          + (offer.id === 'keep_going' ? ' k-word--primary' : '')));
        if (offer.id === 'keep_going') focusWord = button;
        button.addEventListener('click', () => {
          if (offer.id === 'keep_going') {
            // Pop the plate first so the armory the resume lands on is never covered, then
            // let the owner walk the run back into the course.
            ctx.bus.emit('ui:popScreen', {});
            ctx.bus.emit('run:swarmDeepRequested', {});
            return;
          }
          try { clearKillcamTape(); } catch { /* the replay is optional */ }
          // Take the win banks it and leaves through the ordinary hangar exit: the menu sits
          // under the Swarm door so Back/Esc returns to the title, never to the finished arena.
          leaveCrucibleResults(ctx, true);
        });
      }
      foot.appendChild(footWords);
      rootEl.appendChild(foot);
      this._regions = { title: h, story, ledger, foot, again: focusWord };
      rootEl.dataset.kReady = '1';
      return;
    }

    // r2: the Lamp rule spans the verb's own words — the verb rides in a span of its own so
    // the key beside it never inherits the rule. The live text node moves into the span; a stub
    // DOM with no child text nodes keeps the button's own textContent either way.
    const againLabel = 'Play again';
    const againButton = word(againLabel, 'k-word--emph k-word--primary');
    const againVerb = el('span', 'sf-crres-verb', '');
    const againFirst = againButton.firstChild;
    if (againFirst && typeof againButton.removeChild === 'function') {
      againButton.removeChild(againFirst);
      againVerb.appendChild(againFirst);
    } else {
      againVerb.textContent = againLabel;
    }
    againButton.appendChild(againVerb);
    const again = addWord(againButton);
    again.addEventListener('click', () => {
      if (again.disabled) return;
      // INF-010: one explicit retry action — same seed and kit as the run began, deep-copied
      // so the challenge cannot silently change; replays through the ordinary New Game route.
      // The round boundary: the kill-cam stops and the last fight's tape goes now (the
      // run:started listener clears it too — this is the same boundary, named early).
      try { clearKillcamTape(); } catch { /* the replay is optional */ }
      const retry = buildCrucibleRetryRequest(lastCrucibleSetup(), lastCrucibleRuleset(), result);
      if (!retry) {
        leaveCrucibleResults(ctx, true);
        return;
      }
      again.disabled = true;
      const setup = retry.setup;
      // Restart is a real New Game: runSession.newGame resets the envelope to inactive, so the
      // begin below is accepted exactly as it was the first time.
      // Replay the run as it BEGAN, ruleset included — a swarm death must not restart as a gauntlet.
      if (!requestSharedCrucibleRun(ctx.bus, setup, retry.ruleset)) { again.disabled = false; return; }
      ctx.bus.emit('ui:closeAll', {});
    });

    // The ways out (FND-PLAY-BETWEEN-RUNS): Again (same seed above), Change ship (back to
    // the door to pick another hull), or the Main menu. No read-only tree, no dead rooms.
    const newSeed = addWord(word('Change ship', 'k-word--emph'));
    newSeed.addEventListener('click', () => leaveCrucibleResults(ctx, true));

    const menu = addWord(word('Main menu', 'k-word--emph k-word--danger'));
    menu.addEventListener('click', () => leaveCrucibleResults(ctx));

    foot.appendChild(footWords);
    rootEl.appendChild(foot);
    if (this._dial && this._dial.active() && result && result.seed != null && again.parentElement) {
      again.parentElement.appendChild(el('p', 'k-t-fine sf-crres__seed', `Seed ${result.seed}`));
    }
    const dialHost = this._dial && this._dial.active() && rootEl.querySelector
      ? rootEl.querySelector('.sf-crres__dial') : null;
    if (dialHost && typeof ResizeObserver === 'function') {
      this._dialSeat = new ResizeObserver(() => seatDialAboveFoot(dialHost, foot));
      for (const child of [...rootEl.children]) if (child !== dialHost) this._dialSeat.observe(child);
      this._dialSeat.observe(rootEl);
    }
    this._regions = { title: h, story, ledger, foot, again };
    rootEl.dataset.kReady = '1';
    if (typeof again.focus === 'function') {
      try { again.focus({ preventScroll: true }); } catch { /* focus is best-effort */ }
    }
  },

  /**
   * The record is still settling. The plate already says Run over, and Again is the same button
   * the settled plate uses: one Enter, Space, pad A or click starts the next run. A press that
   * arrives before the launch setup is remembered and acted on at the next refresh.
   * Not a death beat (the record is only settling), so it keeps the cold mash guard.
   */
  _mountRunOverReading(rootEl, ctx) {
    this._runOverKind = 'reading';
    rootEl.classList.add('sf-runover');
    rootEl.dataset.plate = 'reading';
    const doc = rootEl.ownerDocument || document;
    const plate = el('section', 'sf-runover__plate');
    const title = keepInk(el('h1', 'sf-runover__title', 'Run over'));
    plate.appendChild(title);
    const note = el('p', 'sf-runover__note', 'Reading the run back…');
    plate.appendChild(note);
    const foot = keepInk(el('div', 'sf-runover__foot'));
    const again = el('button', 'sf-runover__again');
    again.type = 'button';
    again.dataset.action = 'again';
    appendAgainFace(again);
    again.addEventListener('click', () => {
      const live = buildSwarmAgainRequest(null, lastCrucibleSetup(), lastCrucibleRuleset());
      if (!live) {
        this._againQueued = true;
        return;
      }
      this._againQueued = false;
      startRunOverAgain(this, rootEl, ctx, doc, live, again);
    });
    foot.appendChild(again);
    const hangar = el('button', 'sf-runover__quiet sf-runover__hangar', 'Change ship');
    hangar.type = 'button';
    hangar.dataset.action = 'hangar';
    hangar.addEventListener('click', () => exitRunOver(this, rootEl, ctx, hangar, true));
    const menu = el('button', 'sf-runover__quiet sf-runover__menu', 'Main menu');
    menu.type = 'button';
    menu.dataset.action = 'menu';
    menu.addEventListener('click', () => exitRunOver(this, rootEl, ctx, menu));
    foot.appendChild(hangar);
    foot.appendChild(menu);
    plate.appendChild(foot);
    rootEl.appendChild(plate);
    bindRunOverConfirm(this, rootEl, ctx, again);
    injectRunOverLayouts(doc);
    this._dial = null;
    this._regions = { title, story: note, ledger: null, impact: null, foot, again };
    rootEl.dataset.kReady = '1';
    if (typeof again.focus === 'function') {
      try { again.focus({ preventScroll: true }); } catch { /* focus is best-effort */ }
    }
  },

  /**
   * RUN OVER for a Swarm death (04_SWARM.md §8, FND-PLAY-BETWEEN-RUNS), in this order:
   * Kiln's verdict (eight words or fewer), what killed you (always named, bearing in its
   * detail, the death dial as the still), your best moment (replay on request in the foot),
   * your build as one sentence — then the figures, the one new thing the run opened, and
   * the ways out: Again under Enter (always wins over any replay), Change ship, Main menu.
   * The full ledger stays on the record.
   *
   * `kind` (swarmPlateKind): 'defeat' is the death above. 'retired' (End run from pause) and
   * 'extracted' (cashed out at the Bench) drop the Killed-by row and keep the same ways out.
   * 'win' (round 30) drops it too and offers exactly Keep going (Enter) and Take the win.
   */
  _mountRunOver(rootEl, ctx, result, kind = 'defeat') {
    this._runOverKind = kind;
    rootEl.classList.add('sf-runover');
    rootEl.dataset.plate = kind;
    injectRunOverSheetLayouts(rootEl.ownerDocument);
    this._lift?.dispose();
    this._lift = seatPlace(rootEl, 'service-lift', { drift: false });
    this._lift?.show();
    // The frame wears the hall's light: furnace warmth over its warm shadow, set once
    // at mount from the same FOUNDRY_LIGHT row that lights the deck.
    if (rootEl.style && typeof rootEl.style.setProperty === 'function') {
      const hall = runOverHallVars();
      rootEl.style.setProperty('--hall-warm', hall.warm);
      rootEl.style.setProperty('--hall-shadow', hall.shadow);
    }
    const doc = rootEl.ownerDocument || document;
    const plate = el('section', 'sf-runover__plate');
    const headWrap = el('header', 'sf-runover__head');
    // The punk smiley sprays onto every ending, win or lose: the game's own tag, never a portrait.
    headWrap.appendChild(createBrandMark(doc, 'death', { spray: true }));
    const headCopy = el('div', 'sf-runover__head-copy');
    const title = keepInk(el('h1', 'sf-runover__title', RUN_OVER_TITLES[kind] || RUN_OVER_TITLES.defeat));
    title.id = 'sf-crucible-results-title';
    // How wide the verdict reads, in stencil ems: "Cashed out" steps down to stay whole where "Run over" stands tall.
    title.style.setProperty?.('--ro-em', (title.textContent.replace(/\s/g, '').length * 0.83 + 0.32).toFixed(2));
    headCopy.appendChild(title);
    // First, Kiln's verdict in eight words or fewer (barks.js runOverLine). The receipt
    // rows below name the killer, the best moment and the build, in that order
    // (FND-PLAY-BETWEEN-RUNS); the best moment left this line for its own row.
    const lead = el('p', 'sf-runover__kiln');
    lead.appendChild(el('span', 'sf-runover__quote', runOverLine(result, kind)));
    const bestMomentLine = runOverBestMomentLine(result);
    // The best chain rides the same quiet line (it left the verdict, which stays four to six words).
    const chain = Number(result && result.bestChain) || 0;
    if (chain >= 2) lead.appendChild(el('span', 'sf-runover__chain', `Best chain ${chain}`));
    // Read the settled purse and extras. The run's spendable Scrap includes
    // opening credit and is not the amount that actually reached the hangar.
    if (result.bankedBounty != null && result.recordRules?.mode !== 'practice') {
      const paid = result.bankedBounty + (result.threatBountyBonus || 0)
        + (result.challengeRewards || []).reduce((sum, row) => sum + row.bounty, 0);
      lead.appendChild(el('span', 'sf-runover__best', `Banked +${paid.toLocaleString()} cr`));
    }
    const bet = result.kilnWager;
    const offer = bet && KILN_WAGERS.find(item => item.id === bet.id);
    if (offer) lead.appendChild(el('span', 'sf-runover__best sf-runover__wager',
      offer.label + (bet.status === 'won' ? ' · +' + bet.paid + ' Scrap' : ' · No payout')));
    if (result.cargoShattered > 0) lead.appendChild(el('span', 'sf-runover__best',
      'Cargo lost · ' + result.cargoShattered + (result.cargoShattered === 1 ? ' unit shattered' : ' units shattered')));
    headCopy.appendChild(lead);
    if (result.recordRules?.mode === 'practice') headCopy.appendChild(el('p', 'sf-runover__note', PRACTICE_RUN_NOTE));
    headWrap.appendChild(headCopy);
    plate.appendChild(headWrap);

    // The figures (round, kills, time) stand after the build row: the plate's order is
    // verdict, killer, best moment, build — the figures support them, never interrupt.
    let profile = null;
    try { profile = loadCrucibleMeta(); } catch { profile = null; }
    // Rooms earned by deed rather than cleared span — the Maw killed mid-round, round
    // 15 cleared by a run that then retired — stamp here off the live result, because
    // settlement never saw those runs whole. Idempotent: a stamped room saves nothing twice.
    const roomFacts = runOverRoomFacts(result);
    if (profile && (roomFacts.ironMawKilled || roomFacts.round15Cleared)) {
      try {
        const stamped = applySwarmRoomFacts(profile.ladder, roomFacts);
        if (stamped.newly.length && saveCrucibleMeta({ ...profile, ladder: stamped.ladder })) {
          profile = { ...profile, ladder: stamped.ladder };
        }
      } catch { /* the plate never breaks on a profile write */ }
    }

    const rows = el('div', 'sf-runover__rows');
    const row = (label, main, detail = '', teach = null, parent = null) => {
      const r = el('div', 'sf-runover__row');
      r.appendChild(keepInk(el('p', 'sf-runover__label', label)));
      const body = el('div', 'sf-runover__body');
      body.appendChild(el('p', 'sf-runover__main', main));
      if (detail) body.appendChild(el('p', 'sf-runover__detail', detail));
      if (teach?.killerAnswer) body.appendChild(el('p', 'sf-runover__detail sf-runover__answer', teach.killerAnswer));
      if (teach?.nextRound) body.appendChild(el('p', 'sf-runover__detail sf-runover__next', pickWords(teach.nextRound)));
      r.appendChild(body);
      (parent || rows).appendChild(r);
      return r;
    };
    let rowsAppended = false;
    if (kind === 'defeat') {
      const killer = runOverKiller(result);
      row('Killed by', killer.name, killer.detail, result.teach);
      plate.appendChild(rows);
      rowsAppended = true;
    }
    // Your best moment — the strongest reversal of the run, its own row (replay on
    // request in the foot; Again always wins over it). No moment, no row.
    if (bestMomentLine) {
      row('Best moment', bestMomentLine);
      if (!rowsAppended) { plate.appendChild(rows); rowsAppended = true; }
    }

    const pilot = ctx?.state?.run?.pilot || null;
    const lastHand = result.swarmBuild ? { pilot: result.swarmBuild } : ctx?.state?.run;
    const player = ctx?.state?.player;
    const ship = Array.isArray(player?.ownedShips) ? player.ownedShips[player.activeShipIndex || 0] : null;
    const hullId = result.swarmBuild?.hullId || result.openingEquipment?.hullId || ship?.defId || lastCrucibleSetup()?.hullId || null;
    const hullName = (SHIPS.find((s) => s.id === hullId) || {}).name || null;
    // The build, as ONE sentence (fh2-x-title-and-run-over): the ranked commitment's name,
    // when one is held, ahead of the hull, its gun and the branches — each said once. It is
    // a sentence to read, not a button (FND-PLAY-BETWEEN-RUNS deleted the read-only tree
    // opener). Under it, quiet: the feats this run earned.
    const gunId = runOverFinalGunId(result, ship);
    const buildText = runOverBuildLine(pilot, hullName, gunId ? weaponDisplayName(gunId) : null);
    const panelModel = runOverBuildPanelModel({
      run: lastHand,
      pilot,
      featsEarned: runOverFeatTrackerFor(ctx?.bus)?.feats() ?? null,
    });
    const buildLine = panelModel.name && !buildText.startsWith(panelModel.name)
      ? `${panelModel.name} · ${buildText}` : buildText;
    const buildRow = el('div', 'sf-runover__row sf-runover__row--build');
    buildRow.appendChild(keepInk(el('p', 'sf-runover__label', 'Your build')));
    const buildBody = el('div', 'sf-runover__body');
    buildBody.appendChild(el('p', 'sf-runover__main', buildLine));
    if (panelModel.feats.length) {
      buildBody.appendChild(el('p', 'sf-runover__feats',
        `Feats earned: ${panelModel.feats.map((feat) => feat.name).join(' · ')}`));
    }
    const rigLead = result.witnessedRank && profile?.crossover?.seenRanks?.includes(result.witnessedRank)
      ? heldRankEntries(lastHand).find(row => row.id === result.witnessedRank) : null;
    // This state is the Swarm run's, not the Adventure save: only the shared ledger is known here,
    // so a ticket or research gate reads as a condition, never as this pilot's progress.
    const sold = rigLead ? adventureRigLead(resolveAdventureRankRoute(rigLead.id, {
      crossoverEarnedIds: Object.keys(profile.crossover.earned),
    }), { modules: MODULES, stations: STATION_BY_ID, techName: techDisplayName }) : null;
    if (sold) {
      const pin = el('button', 'sf-runover__detail sf-runover__bridge k-word fh-key fh-key--small');
      pin.type = 'button';
      const paint = pinned => {
        pin.setAttribute('aria-pressed', String(pinned));
        pin.textContent = (pinned ? 'Unpin ' : 'Pin ') + rigLead.label + ' · Adventure Rig';
      };
      paint(profile.crossover.wantedRank === rigLead.id);
      pin.addEventListener('click', () => {
        const next = pin.getAttribute('aria-pressed') !== 'true';
        if (pinSwarmRank(next ? rigLead.id : null)) paint(next);
        else pin.textContent = 'Couldn’t save · Retry';
      });
      const seller = el('p', 'sf-runover__detail sf-runover__rig-lead', [
        sold.rig.name + (sold.seller ? ' at ' + sold.seller : ''),
        sold.price.toLocaleString('en-US') + ' cr', sold.gate].filter(Boolean).join(' · '));
      seller.id = 'sf-runover-rig-lead';
      pin.setAttribute('aria-describedby', seller.id);
      buildBody.appendChild(pin);
      buildBody.appendChild(seller);
    }
    buildRow.appendChild(buildBody);
    plate.appendChild(buildRow);
    // fh2-u-endless-twists — past round 30 Run Over reads the beaten-twist ledger back:
    // every named twist the run cleared, in order. After the build sentence, never
    // between the killer and the build. No ledger, no row.
    const twistsLine = runOverTwistsLine(result);
    if (twistsLine) row('Twists beaten', twistsLine.main, twistsLine.detail, null, plate);
    // The figures stand here, after the build sentence (see the profile read above).
    const figs = keepInk(el('div', 'sf-runover__figures'));
    const deltas = runOverFigureDeltas(result, profile);
    for (const [word, value] of runOverFigures(result)) {
      const fig = el('p', 'sf-runover__figure');
      const head = el('span', 'sf-runover__fig-head');
      head.appendChild(el('span', 'sf-runover__n', value));
      const delta = deltas[word];
      if (delta) {
        // The arrow and the amount are the sighted shorthand; the line below is the same fact
        // in words, so a screen reader never meets a bare glyph.
        const mark = el('span', `sf-runover__delta is-${delta.dir}`,
          `${delta.dir === 'up' ? '▲' : '▼'} ${delta.amount}`);
        mark.setAttribute('aria-hidden', 'true');
        head.appendChild(mark);
      }
      fig.appendChild(head);
      fig.appendChild(el('span', 'sf-runover__w', word));
      if (delta) {
        fig.appendChild(el('span', 'sr-only',
          `${delta.amount} ${delta.dir === 'up' ? 'better than' : 'short of'} your best`));
      }
      figs.appendChild(fig);
    }
    // How wide the three figures read, in stencil ems: a big run's numbers step down to stay on one line.
    const figureInk = runOverFigures(result).map(([, value]) => String(value)).join('');
    figs.style.setProperty?.('--ro-em', (figureInk.replace(/\D/g, '').length * 0.69 + figureInk.replace(/\d/g, '').length * 0.3).toFixed(2));
    plate.appendChild(figs);
    // One new thing waiting in the next run, shown as an object.
    const newThingLine = runOverNewThingLine(result);
    if (newThingLine) row('New in the next run', newThingLine, '', null, plate);
    // C01-03 — the round-30 win: exactly two ways off the plate. Keep going (Enter) hands the
    // still-banked run back to the deep course; Take the win leaves through the hangar exit.
    if (kind === 'win') {
      const foot = keepInk(el('div', 'sf-runover__foot'));
      const keep = el('button', 'sf-runover__again');
      keep.type = 'button';
      keep.dataset.action = 'keep-going';
      keep.appendChild(el('span', 'sf-runover__again-word', 'Keep going'));
      const keepKey = el('span', 'sf-runover__key', '');
      keepKey.dataset.keycap = 'Enter';
      if (typeof keepKey.setAttribute === 'function') keepKey.setAttribute('aria-hidden', 'true');
      keep.appendChild(keepKey);
      keep.setAttribute('aria-label', 'Keep going: round 31 and on, the win already counted');
      keep.addEventListener('click', () => {
        if (!claimRunOver(this, rootEl, ctx, keep)) return;
        cue('confirm');
        // Pop the plate first so whatever the resume lands on is never covered.
        ctx.bus.emit('ui:popScreen', {});
        ctx.bus.emit('run:swarmDeepRequested', {});
      });
      foot.appendChild(keep);
      const takeWin = el('button', 'sf-runover__quiet sf-runover__take-win', 'Take the win');
      takeWin.type = 'button';
      takeWin.dataset.action = 'take-win';
      takeWin.addEventListener('click', () => exitRunOver(this, rootEl, ctx, takeWin, true));
      foot.appendChild(takeWin);
      // The same quiet Skip the run-over plates carry: the win's staged film plays behind the
      // plate too, and the player may not want to sit through it to reach Keep going.
      if (result.highlight && !ctx.state.settings?.video?.motionReduce) {
        const replay = el('button', 'sf-runover__quiet sf-runover__replay', 'Replay');
        replay.type = 'button';
        foot.appendChild(replay);
        bindRelayReplay(this, rootEl, ctx, result, replay);
      } else if (result.bestMoment?.kind !== 'relay' && ctx && ctx.state && killcamStageRequestFor(ctx.state)) {
        const skip = el('button', 'sf-runover__quiet sf-runover__skip', 'Skip replay');
        skip.type = 'button';
        skip.dataset.action = 'skip';
        skip.addEventListener('click', () => {
          skipKillcamPlayback();
          const ui = ctx.state && ctx.state.ui;
          if (ui && ui.stageRequest && ui.stageRequest.scene === 'crucible-killcam') ui.stageRequest = null;
          rootEl.dataset.kStage = 'plate';
          skip.hidden = true;
        });
        foot.appendChild(skip);
      }
      plate.appendChild(foot);
      rootEl.appendChild(plate);
      const winSummary = keepInk(buildRunOverSummaryCard(result, hullId));
      rootEl.appendChild(winSummary);
      bindRunOverConfirm(this, rootEl, ctx, keep);
      this._dial = null;
      injectRunOverLayouts(doc);
      this._regions = { title: headWrap, story: figs, ledger: buildRow, impact: winSummary, foot, again: keep };
      rootEl.dataset.kReady = '1';
      try { keep.focus({ preventScroll: true }); } catch { /* focus is best-effort */ }
      return;
    }

    // The ways out. Again is the one primary: Enter presses it from anywhere on the plate.
    const foot = keepInk(el('div', 'sf-runover__foot'));
    const again = el('button', 'sf-runover__again');
    again.type = 'button';
    again.dataset.action = 'again';
    appendAgainFace(again, result);
    const request = buildSwarmAgainRequest(result, lastCrucibleSetup(), lastCrucibleRuleset());
    again.addEventListener('click', () => startRunOverAgain(this, rootEl, ctx, doc, request, again, result));
    foot.appendChild(again);
    const quiet = (label, cls) => {
      const b = el('button', `sf-runover__quiet ${cls}`, label);
      b.type = 'button';
      b.dataset.action = cls.replace('sf-runover__', '');
      foot.appendChild(b);
      return b;
    };
    const hangar = quiet('Change ship', 'sf-runover__hangar');
    hangar.addEventListener('click', () => exitRunOver(this, rootEl, ctx, hangar, true));
    // Again keeps the ordinary launch rules. A course rematch is a deliberate practice choice in Share.
    if (kind !== 'retired' && result.highlight && !ctx.state.settings?.video?.motionReduce) {
      bindRelayReplay(this, rootEl, ctx, result, quiet('Replay', 'sf-runover__replay'));
    }
    const menu = quiet('Main menu', 'sf-runover__menu');
    menu.addEventListener('click', () => exitRunOver(this, rootEl, ctx, menu));
    // DEMO-SWARM-UX-2: the share/debug register (run code, ghost file, copy links) is behind one
    // Share word on the plate, never on the ordinary route. Opening it hides the run's short rows so
    // the panel reads alone and the plate never grows past the frame.
    let shareBand = null;
    try {
      shareBand = buildShareBand(result, ctx?.state?.run ?? null, {
        onRematch: (code, button) => {
          const rematch = buildSwarmCourseRequest(code);
          if (!rematch) { cue('deny'); return; }
          startRunOverAgain(this, rootEl, ctx, doc, rematch, button, result);
        },
      });
    } catch { shareBand = null; }
    if (shareBand) {
      const share = quiet('Share', 'sf-runover__share-toggle');
      shareBand.hidden = true;
      if (typeof shareBand.classList?.add === 'function') shareBand.classList.add('sf-runover__share');
      share.addEventListener('click', () => {
        const open = !!shareBand.hidden;
        shareBand.hidden = !open;
        if (typeof plate.classList?.toggle === 'function') plate.classList.toggle('is-sharing', open);
        share.textContent = open ? 'Close share' : 'Share';
      });
    }
    // GOLD-453: the arcade initials prompt belongs to the Run Over plate. Its own try, so a share-band
    // failure can never hide it (and it can never hide the share band).
    let cabinetBand = null;
    try {
      cabinetBand = createCabinetEntryBand({ doc, result, onSaved: initials => shareBand?.refreshCard?.(initials) });
    } catch { cabinetBand = null; }
    plate.appendChild(foot);
    if (cabinetBand) {
      if (typeof plate.insertBefore === 'function') plate.insertBefore(cabinetBand, foot);
      else plate.appendChild(cabinetBand);
    }
    if (shareBand) {
      if (typeof plate.insertBefore === 'function') plate.insertBefore(shareBand, foot);
      else plate.appendChild(shareBand);
    }
    rootEl.appendChild(plate);
    bindRunOverConfirm(this, rootEl, ctx, again);

    // The still of the blow: ring-free ship diagram with ONE directional threat arc, flat vitals,
    // and the plain last-hits strip (no concentric circles or dashed radial gauges around the ship).
    this._dial = null;
    let sideCard = null;
    if (kind !== 'defeat') {
      sideCard = keepInk(buildRunOverSummaryCard(result, hullId));
      rootEl.appendChild(sideCard);
    } else if (result.defeat) {
      const spec = deathDialSpec(result, ctx);
      const impact = buildRunOverImpactCard(doc, spec);
      if (impact) {
        sideCard = keepInk(impact);
        rootEl.appendChild(impact);
      }
    }
    injectRunOverLayouts(doc);
    this._regions = { title: headWrap, story: figs, ledger: kind === 'defeat' ? rows : buildRow, impact: sideCard, foot, again };
    rootEl.dataset.kReady = '1';
    try { again.focus({ preventScroll: true }); } catch { /* focus is best-effort */ }
  },

  onShow() {
    this._plateOpen = true;
    this._lift?.show();
    // A plate closed by Again stays hidden through the load. The next time this screen is
    // actually shown, it is a new visit and may rebuild.
    if (this._runOverDismissed) {
      this._runOverDismissed = false;
      // The cached plate is the run we just left (Again already disabled). The refresh that
      // follows this onShow must rebuild, even when the record is still the unsettled null.
      this._resultSig = null;
      const root = this._root;
      if (root) {
        root.hidden = false;
        try { root.inert = false; } catch { /* optional */ }
        if (typeof root.removeAttribute === 'function') root.removeAttribute('aria-hidden');
        if (root.style && typeof root.style.removeProperty === 'function') root.style.removeProperty('display');
      }
    }
    if (this._runOverKeySpec) {
      const doc = this._root?.ownerDocument || (typeof document !== 'undefined' ? document : null);
      mountRunOverKeys(this, doc, this._runOverKeySpec.isTop, this._runOverKeySpec.confirm);
    }
    const r = this._regions;
    if (!r || !canAnimate()) return;
    cue('open');
    // Under reduced motion nothing settles (the kit's settle is a cut); otherwise one tight arcade
    // beat: the header/emblem stamps first, then the readout/figures/card, then the action bar.
    try {
      stamp([r.title], { state: 'crucibleResults:open' });
      if (r.ledger) settle(r.ledger, { from: 'left', delay: 30, state: 'crucibleResults:open' });
      if (r.story && r.story !== r.ledger) settle(r.story, { from: 'left', delay: 50, state: 'crucibleResults:open' });
      if (r.impact) settle(r.impact, { from: 'right', delay: 50, state: 'crucibleResults:open' });
      if (r.foot) settle(r.foot, { from: 'bottom', delay: 70, state: 'crucibleResults:open' });
    } catch { /* motion is cosmetic */ }
    if (r.again && typeof r.again.focus === 'function') {
      try { r.again.focus({ preventScroll: true }); } catch { /* focus is best-effort */ }
    }
  },

  onHide() {
    this._plateOpen = false;
    this._lift?.hide();
    removeRunOverKeys(this, this._root?.ownerDocument || (typeof document !== 'undefined' ? document : null));
    if (canAnimate()) cue('close');
  },

  settled() {
    const elapsed = this._runOverOpenedAt != null ? runOverClock() - this._runOverOpenedAt : runOverLockoutMs(this);
    const wait = Math.max(0, Math.ceil(runOverLockoutMs(this) - elapsed) + 20);
    return wait > 0 ? new Promise((resolve) => setTimeout(resolve, wait)) : Promise.resolve();
  },

  /**
   * The manager mounts a screen once and re-shows the cached root on every later push — so a
   * second results plate would stand on the previous run's DOM. When lastResult's signature has
   * moved, the plate tears down the same way its dispose() does and rebuilds on the fresh run.
   */
  refresh(ctx) {
    const root = this._root;
    if (!root) return;
    // Again already started the next run. Rebuilding here would put the plate back under the
    // loading veil, where it still has a box and still eats the next Enter.
    if (this._runOverDismissed) return;
    const version = resultVersion(resultsOwner(ctx));
    if (version === this._resultSig) {
      if (this._showRelay && this._plateOpen) {
        const tape = takeKillcamTape();
        if (!tape || killcamPlaybackTime() >= tape.samples / tape.sampleRate) {
          finishRelayReplay(this, root, ctx);
        }
      }
      if (!this._againQueued) return;
      const again = this._regions && this._regions.again;
      if (again && typeof again.click === 'function') again.click();
      return;
    }
    const queued = this._againQueued === true;
    this._againQueued = false;
    this.dispose();
    this.mount(root, ctx);
    if (queued && this._regions && this._regions.again && typeof this._regions.again.click === 'function') {
      this._regions.again.click();
    }
  },

  dispose() {
    this._plateOpen = false;
    this._runOverKeySpec = null;
    removeRunOverKeys(this, this._root?.ownerDocument || (typeof document !== 'undefined' ? document : null));
    if (this._dialSeat) this._dialSeat.disconnect();
    this._dialSeat = null;
    if (this._dial) this._dial.dispose();
    this._dial = null;
    this._lift?.dispose();
    this._lift = null;
    // PQ-146 Phase 3: the run is told — the trick callout layer goes with the plate. A retry
    // re-ensures it from the door or from the next results mount.
    try { releaseStuntCallout(); } catch { /* release is best-effort */ }
  },
};

export const DIAL_FOOT_MIN_INSET_PX = 112;
export const DIAL_FOOT_GAP_PX = 12;

export function seatDialAboveFoot(dialHost, foot, view = globalThis) {
  if (!dialHost || !dialHost.style || !foot) return null;
  const parent = dialHost.offsetParent;
  const laidOut = !!parent && foot.offsetParent === parent && parent.clientHeight > 0;
  const top = laidOut ? foot.offsetTop
    : (typeof foot.getBoundingClientRect === 'function' ? foot.getBoundingClientRect().top : 0);
  const height = laidOut ? parent.clientHeight : Number(view && view.innerHeight);
  if (!(top > 0) || !(height > 0)) return null;
  const bottom = Math.max(DIAL_FOOT_MIN_INSET_PX, Math.ceil(height - top + DIAL_FOOT_GAP_PX));
  dialHost.style.bottom = `${bottom}px`;
  return bottom;
}

/**
 * The star asks a zone still has open, as short phrases — 'a spotless zone', 'a chain of 18'.
 *
 * A cleared zone pays one star for the clear, one for never going down inside it, and one for
 * the zone's chain target. Until this existed the marks were shown and never priced: every
 * clean clear banks ★★☆, and neither the results band nor the door's zone row could say what
 * the third star wanted. Both surfaces now read the same list — the door's zone rec carries
 * only {stars, bestChain}, and the settle row's chainHit is already the all-time best chain
 * (prev.bestChain is maxed in by applySwarmLadderResult), so the clean star reads off the
 * banked count either way: clear + chain is 2, clear + spotless is 2, all three is 3.
 *
 * Open asks are only named for a zone that has banked at least the clear (stars 1–2): an
 * untouched zone already reads as the whole ladder ahead. Pure — same counts, same asks.
 */
export function swarmStarAsks({ stars = 0, bestChain = 0, zoneIndex = 0, chainHit = null, chainTarget = null } = {}) {
  const total = Number.isInteger(stars) ? Math.max(0, Math.min(3, stars)) : 0;
  if (total < 1 || total >= 3) return [];
  const target = Number.isFinite(Number(chainTarget)) && Number(chainTarget) > 0
    ? Math.round(Number(chainTarget))
    : swarmZoneChainTarget(zoneIndex);
  const chainBanked = chainHit === true
    || (Number.isFinite(bestChain) ? bestChain : 0) >= target;
  // A banked clean star is the middle mark: with the chain paid the count must read 3, without
  // it 2 — anything less and the spotless star is the open one.
  const cleanBanked = total >= (chainBanked ? 3 : 2);
  const asks = [];
  if (!cleanBanked) asks.push('a spotless zone');
  if (!chainBanked && target > 0) asks.push(`a chain of ${target}`);
  return asks;
}

/**
 * SWARM-05 §7.4 — the celebration band. Built once per plate from the settled result: the
 * stars each touched zone now carries (new marks named, the asks still open named too), the
 * checkpoint the run banked, the bounty into the hangar chest, every unlock the settlement
 * earned, the NEW BEST stamp, and the next arena's star gate as the goal ahead. Positive copy
 * only — a quiet run still says what the chest holds rather than what it missed. Null when the
 * run settled nothing worth a band; the plate then reads exactly as before.
 */
/**
 * The one new thing this run opened, shown as an object waiting in the next run
 * (FND-PLAY-BETWEEN-RUNS): a starter kit to choose from, a Pact rule, a trial — never a
 * bare id, never a stat. Settlement grants at most one per run; a hand-shaped result
 * carrying more still shows only the first, because the plate sells one next run.
 * Pure and DOM-free; null when the run opened nothing.
 */
export function runOverNewThingLine(result) {
  const earned = result && Array.isArray(result.unlocksEarned) ? result.unlocksEarned : [];
  if (!earned.length) return null;
  const row = earned[0];
  const id = typeof row === 'string' ? row : row && (row.id || row.defId);
  const entry = typeof id === 'string'
    ? SURVIVAL_UNLOCK_CATALOG.find((candidate) => candidate && candidate.id === id)
    : null;
  const label = (entry && entry.label)
    || (row && typeof row === 'object' ? (row.label || row.name || null) : null);
  if (!label) return null;
  switch (entry && entry.kind) {
    case 'starter': return `New starting kit: ${label}.`;
    case 'mutator': return `New rule in the Pact: ${label}.`;
    case 'trial': return `New trial: ${label}.`;
    default: return `New: ${label}.`;
  }
}

/**
 * The room facts this plate's run earned by deed, not by cleared span
 * (FND-PLAY-BETWEEN-RUNS): the Iron Maw killed before round 5 cleared — she is not
 * standing at the end, and a standing champion rides the result as `boss` — and
 * round 15 cleared by a run that then retired, which files no ladder rows at all.
 * Aborted runs and drills earn no rooms, same law as the unlock queue. Pure and
 * DOM-free; the plate stamps what this returns through applySwarmRoomFacts.
 */
export function runOverRoomFacts(result) {
  const facts = { ironMawKilled: false, round15Cleared: false };
  if (!result || typeof result !== 'object') return facts;
  if (result.ruleset != null && result.ruleset !== SWARM_RULESET) return facts;
  if (result.practice === true || (result.recordRules && result.recordRules.mode === 'practice')) return facts;
  const outcome = typeof result.outcome === 'string' ? result.outcome : null;
  const retired = result.stopReason === 'player_retired';
  if (!retired && outcome !== 'victory' && outcome !== 'defeat') return facts;
  const startWave = Number.isInteger(result.startWave) && result.startWave > 0 ? result.startWave : 1;
  const wavesCleared = Number.isInteger(result.wavesCleared) ? result.wavesCleared : 0;
  if (startWave + wavesCleared - 1 >= 15) facts.round15Cleared = true;
  const deepestWave = Number.isInteger(result.deepestWave) ? result.deepestWave : 0;
  const mawStanding = !!(result.boss && /iron\s*maw/i.test(String(result.boss.name || '')));
  if (!mawStanding && result.arenaId === 'helios_core' && startWave <= 5 && deepestWave >= 5) {
    facts.ironMawKilled = true;
  }
  return facts;
}

export function resultCelebration(result) {
  if (!result || result.ruleset !== SWARM_RULESET || result.recordRules?.mode === 'practice') return null;
  const lines = [];
  const delta = result.ladderDelta && typeof result.ladderDelta === 'object' ? result.ladderDelta : null;
  const zones = delta && delta.zones && typeof delta.zones === 'object' ? delta.zones : {};
  for (const key of Object.keys(zones).sort((a, b) => Number(a) - Number(b))) {
    const row = zones[key];
    const total = Math.max(0, Math.min(3, Number.isInteger(row && row.stars) ? row.stars : 0));
    const gained = Math.max(0, Number.isInteger(row && row.gained) ? row.gained : 0);
    const zoneIndex = Number(key) || 0;
    const zone = swarmZoneFor(swarmCheckpointStartWave(zoneIndex));
    const marks = '★'.repeat(total) + '☆'.repeat(3 - total);
    // The asks still open ride the marks: the settle row's chainHit is already the all-time
    // best chain, so a ★★☆ line can finally say the third star wants a chain of N.
    const open = swarmStarAsks({ stars: total, zoneIndex,
      chainHit: row && row.chainHit === true ? true : null, chainTarget: row && row.chainTarget });
    lines.push(`${zone.name} — ${marks}${gained > 0 ? ` · ${gained} new` : ''}`
      + `${open.length ? ` · still to earn: ${open.join(' and ')}` : ''}`);
  }
  if (delta && delta.newCheckpoint) {
    const cp = delta.newCheckpoint;
    lines.push(`Checkpoint banked — the next run can open at Round ${cp.startWave}`
      + (Number(cp.purse) > 0 ? ` with ${cp.purse} Scrap.` : '.'));
  }
  const banked = Number.isFinite(result.bankedBounty) ? result.bankedBounty : null;
  const chest = Number.isFinite(result.hangarBounty) ? result.hangarBounty : null;
  if (banked != null && chest != null) {
    lines.push(banked > 0
      ? `Banked +${banked} cr · ${chest} cr in all.`
      : `Banked: ${chest} cr.`);
    if (result.outcome === 'defeat' && result.stopReason !== 'player_retired') {
      lines.push(result.ruleset === SWARM_RULESET
        ? 'Defeat banks 50% of your remaining earned credits.'
        : 'Defeat banks 50% of the remaining run purse.');
    }
  }
  // One new thing per run, shown as an object (FND-PLAY-BETWEEN-RUNS).
  const newThing = runOverNewThingLine(result);
  if (newThing) lines.push(newThing);
  // SWARM-06 §8 — the crossover proof: the run just earned a hull Adventure can sell. It
  // reads beside the unlocks, in the crossover row's own words.
  const crossover = Array.isArray(result.crossoverEarned) ? result.crossoverEarned : [];
  for (const id of crossover) {
    const entry = SWARM_CROSSOVER_CATALOG.find((row) => row && row.id === id);
    lines.push(`Proven — ${entry ? entry.name : id}. ${entry ? entry.blurb : 'Adventure shipyards will sell it.'}`);
  }
  // W3: the shop window — what the run proved in the Pit and where Adventure sells it.
  try {
    const meta = loadCrucibleMeta();
    const window3 = swarmShopWindowEntries(meta && meta.crossover).slice(0, 3);
    for (const row of window3) {
      lines.push(`Adventure catalog — ${row.name}: ${row.clue}`);
    }
  } catch (_) { /* the plate never breaks on a missing profile */ }
  // SWARM-06 §6.4/§8 — the wager's payout and the challenge purses the run claimed, in
  // bounty the hangar actually banked.
  if (Number.isFinite(result.threatBountyBonus) && result.threatBountyBonus > 0) {
    const threatNames = Array.isArray(result.threats)
      ? result.threats.map((id) => (SWARM_THREAT_BY_ID[id] || {}).name || id).join(' + ')
      : '';
    lines.push(`Threat wager paid — ${threatNames ? `${threatNames} added ` : ''}+${result.threatBountyBonus} cr bounty.`);
  }
  const challenges = Array.isArray(result.challengeRewards) ? result.challengeRewards : [];
  for (const row of challenges) {
    const label = row && row.kind === 'weekly' ? 'Weekly challenge' : 'Daily challenge';
    const bounty = Number.isFinite(row && row.bounty) ? row.bounty : 0;
    if (bounty > 0) lines.push(`${label} claimed — +${bounty} cr bounty.`);
  }
  // The goal now ahead: the next locked room and its one-line earn law, off the settled
  // profile — a settled read, never the door's own guess. Only beside a run that settled
  // something: a plate with no take stays bandless, exactly as before.
  if (lines.length) {
    try {
      const profile = loadCrucibleMeta();
      for (const arenaId of SWARM_LADDER_ARENA_ORDER) {
        if (swarmArenaIsUnlocked(profile && profile.ladder, arenaId)) continue;
        const arena = survivalArenaById(arenaId);
        const name = arena && (arena.label || arena.name);
        const law = swarmRoomEarnLine(arenaId);
        if (typeof name === 'string' && name && law) lines.push(`${name} — ${law}`);
        break;
      }
    } catch { /* the profile read is optional */ }
  }
  if (!lines.length && !result.bestLineId) return null;
  const band = el('div', 'sf-crres__band sf-crres-celebrate');
  const bandTitle = el('p', 'k-caps sf-crres__band-title', 'The take');
  bandTitle.setAttribute('role', 'heading');
  bandTitle.setAttribute('aria-level', '2');
  band.appendChild(bandTitle);
  if (result.bestLineId) {
    band.appendChild(el('p', 'k-caps sf-crres-celebrate-stamp', 'NEW BEST'));
  }
  for (const line of lines) {
    band.appendChild(el('p', 'k-sentence sf-crres-celebrate-line', line));
  }
  return band;
}

/* ------------------------------------------------------------------------------------------------
 * RUN OVER — the Swarm death plate's words (04_SWARM.md §8). Pure and DOM-free so a node test can
 * read every line. Nothing here may print "?", "unknown", a faction or a ledger word.
 * --------------------------------------------------------------------------------------------- */

/** A Swarm death that gets the six-line plate with its Killed-by row. */
export function isSwarmRunOver(result) {
  return !!result && result.ruleset === SWARM_RULESET && result.outcome === 'defeat'
    && result.stopReason !== 'player_retired';
}

/**
 * Which six-line plate a Swarm result reads on: 'defeat' (a death), 'retired' (End run from
 * pause), 'extracted' (cashed out at the Bench) or 'win' (round 30 cleared). Null keeps the full
 * flight record: a Circuit clear, a failed room build, any Gauntlet run.
 */
export function swarmPlateKind(result) {
  if (!result || result.ruleset !== SWARM_RULESET) return null;
  if (result.stopReason === 'player_retired') return 'retired';
  if (isSwarmRunOver(result)) return 'defeat';
  if (result.outcome === 'extracted' && !result.circuit) return 'extracted';
  if (resultWinOffers(result)) return 'win';
  return null;
}

/** The hall's two colours for the Run Over frame: the furnace warmth, and a warm shadow
 *  mixed from it over near-black. Set on the plate root at mount (the stylesheet carries
 *  the same values as fallbacks) so the pause surface sits in the hall's own light. */
function runOverHallVars() {
  const hex = (r, g, b) => `#${[r, g, b].map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`;
  const warm = FOUNDRY_LIGHT.furnace.color;
  const wr = (warm >> 16) & 255, wg = (warm >> 8) & 255, wb = warm & 255;
  const mix = (fg, bg) => 0.12 * fg + 0.88 * bg;
  return {
    warm: hex(wr, wg, wb),
    shadow: hex(mix(wr, 13), mix(wg, 10), mix(wb, 7)),
  };
}

/** The plate's one title word per ending (the stylesheet sets the case). */
export const RUN_OVER_TITLES = Object.freeze({
  defeat: 'Run over', retired: 'Run ended', extracted: 'Cashed out', win: 'The Pit is yours',
});

function runOverRound(result) {
  return Math.max(Number(result && result.deepestWave) || 0, Number(result && result.wave) || 0);
}

/** The ship picture, the course strip and the picks: the hull stands in the service lift, the strip and
 *  the picks at the lift's foot. The hull and its gun are the plate's build line, said once there; the
 *  card never names them again. */
function buildRunOverSummaryCard(result, hullId) {
  const card = el('aside', 'sf-runover__impact sf-runover__summary');
  card.setAttribute('aria-label', 'Your run');
  const head = el('div', 'sf-runover__impact-head');
  head.appendChild(el('h2', 'sf-runover__impact-kicker', 'Your run'));
  card.appendChild(head);

  const stage = el('div', 'sf-runover__impact-stage');
  const jig = hullPosterUrl(hullId, 'jig');
  const poster = hullPosterUrl(hullId, 'top') || jig;
  if (poster) {
    const view = el('img', 'sf-runover__impact-hull');
    view.alt = '';
    view.decoding = 'async';
    view.draggable = false;
    view.src = poster;
    view.addEventListener('error', () => {
      if (jig && poster !== jig && view.dataset.fallback !== '1') {
        view.dataset.fallback = '1';
        view.src = jig;
      } else view.hidden = true;
    });
    stage.appendChild(view);
  }
  if (stage.children.length) card.appendChild(stage);

  // The course strip: the thirty rounds as pips, the ones this run flew lit. The round itself is the
  // plate's big figure, so the card never writes it a second time.
  const reached = Number.isInteger(result.highestRoundEntered) ? result.highestRoundEntered : runOverRound(result);
  const start = Math.max(1, Number.isInteger(result.startWave) ? result.startWave : 1);
  const rounds = el('div', 'sf-runover__summary-rounds');
  rounds.appendChild(el('h3', 'sf-runover__summary-label', 'Rounds'));
  const pips = el('ol', 'sf-runover__summary-pips');
  pips.setAttribute('aria-hidden', 'true');
  for (let round = 1; round <= 30; round++) {
    const pip = el('li', 'sf-runover__summary-pip');
    if (round >= start && round <= reached) pip.classList.add('is-entered');
    if (round % 5 === 0) pip.classList.add('is-boss');
    pips.appendChild(pip);
  }
  rounds.appendChild(pips);
  card.appendChild(rounds);

  const detail = el('div', 'sf-runover__summary-detail');
  const picks = buildSteps(Array.isArray(result.picks) ? result.picks.filter(isRunBuildPick) : []).slice(0, 6);
  if (picks.length) {
    detail.appendChild(el('h3', 'sf-runover__summary-label', 'Picks'));
    const chips = el('ul', 'sf-runover__summary-picks');
    for (const pick of picks) chips.appendChild(el('li', 'sf-runover__summary-pick', pick.verb));
    detail.appendChild(chips);
  }
  if (result.rematch?.prior && typeof result.rematch.line === 'string' && result.rematch.line.trim()) {
    detail.appendChild(el('p', 'sf-runover__summary-rematch', result.rematch.line));
  }
  if (detail.children.length) card.appendChild(detail);
  return card;
}

/** The champion's hull left at the death (0..1], or null when no champion was standing. */
function runOverBossFrac(result) {
  const frac = Number(result && result.boss && result.boss.frac);
  return Number.isFinite(frac) && frac > 0 ? Math.min(1, frac) : null;
}

/** The Killed-by detail's boss segment is labelled as progress, never mistaken for the killer. */
function runOverBossDetail(result, killerName) {
  const frac = runOverBossFrac(result);
  if (frac == null) return '';
  const raw = result.boss.name;
  const name = typeof raw === 'string' && raw.trim() ? raw.trim() : '';
  const left = `${Math.max(1, Math.round(frac * 100))}% left`;
  // The killer row already names the champion when it did the killing: just say what it had left.
  if (!name || (killerName && String(killerName).toLowerCase() === name.toLowerCase())) return left;
  return `Boss: ${name} · ${left}`;
}

const RUN_OVER_BEARING = Object.freeze({
  FRONT: 'head-on', AFT: 'from behind', PORT: 'from the left', STARBOARD: 'from the right', CONTACT: 'point blank',
});
const RUN_OVER_LAYER = Object.freeze({ hull: 'through the hull', armor: 'through the armor', shield: 'through the shields' });
const NAMELESS = /^(unknown contact|unidentified( attacker| fire)?|environmental hazard|own ship)$/i;
/** A death with no shooter names the thing that did it, as a player would say it. */
const RUN_OVER_CAUSE_NAMES = Object.freeze({
  'arena impact': 'The wall', 'hull ram': 'A ram', 'thrown mass': 'Something thrown', blast: 'A blast',
  crush: 'A crush', 'dart blast': 'A dart blast', collision: 'A collision', impact: 'An impact',
});
const capFirst = (text) => (text ? text[0].toUpperCase() + text.slice(1) : text);

/** What killed you: a name always (the attacker, else the weapon, else the room) and how. */
export function runOverKiller(result) {
  const defeat = result && result.defeat;
  const trail = Array.isArray(result && result.damageTrail) ? result.damageTrail : [];
  let last = null;
  for (let i = trail.length - 1; i >= 0 && !last; i -= 1) if (trail[i] && Number(trail[i].amount) > 0) last = trail[i];
  const lastSource = last ? hitSourceName(last) : null;
  if (!defeat) {
    const cause = result?.death?.causeText;
    const name = lastSource ? capFirst(lastSource) : 'The room';
    const detail = typeof cause === 'string' && !/unknown|\?/i.test(cause) ? [cause] : [];
    const boss = runOverBossDetail(result, name);
    if (boss) detail.push(boss);
    return { name, detail: detail.join(' · ') };
  }
  const environmental = defeat.source?.kind === 'environment';
  let name = environmental ? (defeat.source.label || null) : (defeat.attacker || defeat.source?.label || null);
  if (!name || NAMELESS.test(String(name))) name = null;
  // A killer the receipt cannot name is still a body: the last damaging hit's attacker kind.
  if (!name && last && typeof last.attackerLabel === 'string' && last.attackerLabel && !NAMELESS.test(last.attackerLabel)) {
    name = last.attackerLabel;
  }
  const how = defeat.physicalLabel || defeat.weapon || lastSource || null;
  const detail = [];
  if (!name) name = how ? (RUN_OVER_CAUSE_NAMES[String(how).toLowerCase()] || capFirst(how)) : 'The room';
  else if (how) detail.push(capFirst(how));
  const bearing = RUN_OVER_BEARING[String(defeat.direction || '').toUpperCase()];
  if (bearing) detail.push(bearing);
  const layer = RUN_OVER_LAYER[String(defeat.dominantLayer || '').toLowerCase()];
  if (layer) detail.push(layer);
  const boss = runOverBossDetail(result, name);
  if (boss) detail.push(boss);
  return { name, detail: detail.join(' · ') };
}

/** A run clock as m:ss (h:mm:ss past an hour); null when the run recorded none. */
export function runOverTime(seconds) {
  if (seconds == null) return null;
  const total = Math.floor(Number(seconds));
  if (!Number.isFinite(total) || total < 0) return null;
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const sec = String(total % 60).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`;
}

/**
 * Round, kills and time — the three big figures the Run over plate carries (owner's lead,
 * 2026-12-07). The best chain moved into the plate's one short line, where the killer is named.
 * A run with no clock, or under a second of one, reads two figures: never a fake 0:00.
 */
export function runOverFigures(result) {
  const figures = [
    ['Round', String(runOverRound(result))],
    ['Kills', String(Number(result && result.kills) || 0)],
  ];
  const seconds = result && result.durationS;
  const time = seconds != null && Number(seconds) >= 1 ? runOverTime(seconds) : null;
  if (time) figures.push(['Time', time]);
  return figures;
}

// runOverLine (the plate's one line) lives with the game's other spoken lines in src/data/barks.js.
export { runOverLine };

/**
 * fh2-u-endless-twists — Run Over's beaten-twist line, from the structured
 * `result.endlessTwistsBeaten` ledger (`survivalResults` banks one row per
 * twist per cleared endless round). The main line names each twist once, in
 * the order the run first beat it — a hundred-round run still reads as one
 * line — and the detail carries how many twists those rounds stacked in
 * total. No ledger (a run that never passed round 30), no line.
 */
export function runOverTwistsLine(result) {
  const rows = result && Array.isArray(result.endlessTwistsBeaten)
    ? result.endlessTwistsBeaten : [];
  const names = [];
  let lastWave = 0;
  for (const entry of rows) {
    if (!entry || typeof entry.name !== 'string' || !entry.name) continue;
    if (!names.includes(entry.name)) names.push(entry.name);
    if (Number.isInteger(entry.wave) && entry.wave > lastWave) lastWave = entry.wave;
  }
  if (names.length === 0) return null;
  const count = rows.length;
  const detail = lastWave > 31
    ? `${count} ${pluralWord(count, 'twist')} beaten, rounds 31–${lastWave}`
    : `${count} ${pluralWord(count, 'twist')} beaten past round 30`;
  return { main: names.join(' · '), detail };
}

/**
 * Run Over's best moment in words, from the structured `result.bestMoment`
 * (`bestMomentFor` in survivalResults): a stunt names the trick, the victim
 * and the round; a chain and a busiest round name their numbers. No moment,
 * no line — the plate simply carries Kiln's line alone.
 */
export function runOverBestMomentLine(result) {
  const moment = result && result.bestMoment;
  if (!moment || typeof moment !== 'object') return '';
  const round = Number.isInteger(moment.wave) && moment.wave > 0 ? `, round ${moment.wave}` : '';
  if (moment.kind === 'relay') return 'You → ' + moment.source + ' → ' + moment.victim + ' · ' + moment.line;
  if (moment.kind === 'stunt') {
    const name = typeof moment.name === 'string' && moment.name ? moment.name : null;
    const victim = typeof moment.victim === 'string' && moment.victim ? moment.victim : null;
    const who = victim && !/^(a|an|the)\s/i.test(victim) ? `a ${victim}` : victim;
    if (name && who) return `${name} on ${who}${round}`;
    if (name) return `${name}${round}`;
    if (who) return `${who}${round}`;
    return '';
  }
  if (moment.kind === 'chain') {
    const count = Number(moment.count) || 0;
    return count > 0 ? `${count}-kill chain${round}` : '';
  }
  if (moment.kind === 'round') {
    const kills = Number(moment.kills) || 0;
    if (kills <= 0) return '';
    return Number.isInteger(moment.wave) && moment.wave > 0
      ? `Busiest round: ${kills} down in round ${moment.wave}`
      : `Busiest round: ${kills} down`;
  }
  return '';
}

const RUN_OVER_FIGURE_VALUE = Object.freeze({
  Round: (run) => Math.max(Number(run && run.deepestWave) || 0, Number(run && run.wave) || 0),
  Kills: (run) => Number(run && run.kills) || 0,
  'Best chain': (run) => Number(run && run.bestChain) || 0,
});

/**
 * Each of the three figures against the player's prior best: `{ [word]: { dir, amount } }`
 * with `dir` 'up' or 'down'. Pure and DOM-free.
 *
 * "Your best" is the best earlier Swarm run for that same figure, read from the crucible
 * profile's own history. The settled record row keeps maxima, but settlement folds this run
 * in before the plate mounts, so the row can no longer say which mark was beaten; history is
 * the settled runs themselves. Settlement appends this run's row, so that one row is dropped
 * by identity — matching the seed, ending and all three figures, last match first. A retired
 * run files no row, so its prior bests stand untouched.
 *
 * Practice drills and Circuit journeys are a different contract and never count. A figure
 * with no earlier run, or one level with the best, carries no mark at all.
 */
export function runOverFigureDeltas(result, profile = null) {
  if (!result || result.recordRules?.mode === 'practice') return {};
  const history = Array.isArray(profile && profile.history) ? profile.history : [];
  const comparable = history.filter((row) => {
    if (!row || row.ruleset !== result.ruleset) return false;
    const mode = row.recordRules && row.recordRules.mode;
    return mode !== 'practice' && mode !== 'swarm_circuit';
  });
  const sameRun = (row) => row.seed === result.seed
    && row.outcome === result.outcome
    && Object.values(RUN_OVER_FIGURE_VALUE).every((value) => value(row) === value(result));
  // The newest identical row is the run just settled; an older twin is genuinely a prior run.
  const selfIndex = comparable.map(sameRun).lastIndexOf(true);
  const prior = selfIndex < 0 ? comparable : comparable.filter((_, index) => index !== selfIndex);
  const deltas = {};
  if (!prior.length) return deltas;
  for (const [word, value] of Object.entries(RUN_OVER_FIGURE_VALUE)) {
    const now = value(result);
    const best = Math.max(...prior.map(value));
    if (now !== best) deltas[word] = { dir: now > best ? 'up' : 'down', amount: Math.abs(now - best) };
  }
  return deltas;
}

/**
 * The gun Run Over names on the build line: the weapon in the final fit, never the round-one
 * snapshot alone. The opening mount keeps its slot — a gun swapped in the armory mid-run ends
 * the run in that slot, and the owned ship's fittings say what is fitted there now. A final
 * fit with no weapon fitted names no gun; only when there is no final fit to read does the
 * starting gun stand in.
 */
export function runOverFinalGunId(result, ship) {
  const opening = result?.openingEquipment?.gun;
  const fittings = Array.isArray(ship?.fittings) ? ship.fittings : null;
  if (fittings) {
    const slot = opening && Number.isInteger(opening.slotIndex) ? opening.slotIndex : null;
    const atSlot = slot != null ? fittings[slot] : null;
    if (atSlot && WEAPON_NAME_BY_ID.has(atSlot)) return atSlot;
    return fittings.find((defId) => defId && WEAPON_NAME_BY_ID.has(defId)) || null;
  }
  return (opening && opening.defId) || null;
}

/** The build in one line: an evolution if one was taken, the hull, then the branches by depth. */
export function runOverBuildLine(pilot, hullName = null, gunName = null) {
  if (hullName && gunName) hullName = `${hullName} + ${gunName}`;
  const points = pilot && pilot.points && typeof pilot.points === 'object' ? pilot.points : {};
  const branches = PILOT_BRANCHES
    .filter((branch) => Number.isInteger(points[branch.id]) && points[branch.id] > 0)
    .sort((a, b) => points[b.id] - points[a.id])
    .map((branch) => `${branch.name} ${points[branch.id]}`);
  const nodes = Array.isArray(pilot && pilot.nodes) ? pilot.nodes : [];
  const evolution = nodes.map((id) => PILOT_EVOLUTIONS.find((row) => row.id === id)).find(Boolean);
  const head = [evolution && evolution.name, hullName].filter(Boolean).join(' · ') || 'Your ship';
  // Telekinesis is owned from round 1 in Swarm, so only a level the build raised is worth a clause:
  // Each Strong Mind rank is one row up the rulebook's table (src/data/telekinesis.js).
  const tkLevel = 1 + nodes.filter((id) => id === 'conjurer_strong_mind').length;
  if (tkLevel > 1) branches.push(`Telekinesis ${tkLevel}`);
  // A pilot who took no branches reads only what they flew: no clause, no slogan for it.
  return branches.length ? `${head} — ${branches.join(' · ')}` : head;
}

/**
 * The feats THIS run earned, heard on the bus the run flew on. The achievements ledger is the
 * one writer (`feat:earned { id, wave }`, src/systems/achievements.js); this screen family is
 * only a listener, installed once per bus when the door or the results plate first sees it and
 * cleared at every `run:started`, so yesterday's feats never pose as today's. One tracker per
 * bus (WeakMap): the plate reads the same list the stamps announced.
 */
const runOverFeatTrackers = new WeakMap();

export function runOverFeatTrackerFor(bus) {
  if (!bus || typeof bus.on !== 'function') return null;
  const existing = runOverFeatTrackers.get(bus);
  if (existing) return existing;
  const earned = [];
  const seen = new Set();
  const offs = [];
  const listen = (event, handler) => {
    try {
      const off = bus.on(event, handler);
      if (typeof off === 'function') offs.push(off);
    } catch { /* a bus that cannot be heard earns no row, never a broken plate */ }
  };
  listen('feat:earned', (payload) => {
    const id = payload && payload.id;
    if (!masteryFeatById(id) || seen.has(id)) return;
    seen.add(id);
    earned.push({ id, wave: Number.isInteger(payload.wave) && payload.wave > 0 ? payload.wave : null });
  });
  listen('run:started', () => { earned.length = 0; seen.clear(); });
  const tracker = {
    feats: () => earned.map((feat) => ({ ...feat })),
    dispose() {
      for (const off of offs) { try { off(); } catch { /* already gone */ } }
      runOverFeatTrackers.delete(bus);
    },
  };
  runOverFeatTrackers.set(bus, tracker);
  return tracker;
}

/**
 * What the Run Over build row prints beside the hull and its gun, decided once and DOM-free: the
 * ranked commitment's sayable name (`pickBuildName`, only when ranked cards are held) and the feats
 * earned on this run (named from the mastery table; unknown ids never print). No ranked
 * commitment, no name: the draft's own build name always ends in a gun, and the line already says
 * the gun once. Absent data reads as an absent row, never as a fabricated one.
 */
export function runOverBuildPanelModel({ run = null, pilot = null, featsEarned = null } = {}) {
  const runForRanks = run && typeof run === 'object' ? run : (pilot ? { pilot } : null);
  let name = null;
  if (runForRanks && heldRankEntries(runForRanks).length) {
    const picked = pickBuildName(runForRanks);
    if (picked && picked !== SWARM_BUILD_NAMES.bare) name = picked;
  }
  const feats = [];
  const seenFeats = new Set();
  for (const entry of Array.isArray(featsEarned) ? featsEarned : []) {
    const id = typeof entry === 'string' ? entry : entry && entry.id;
    const def = masteryFeatById(id);
    if (!def || seenFeats.has(id)) continue;
    seenFeats.add(id);
    feats.push({
      id,
      name: def.name,
      wave: entry && Number.isInteger(entry.wave) && entry.wave > 0 ? entry.wave : null,
    });
  }
  return { name, feats };
}

/** The run in four figures, for the head of the plate beside the death dial. */
function resultFigures(result) {
  const swarm = result.ruleset === SWARM_RULESET;
  const reached = Math.max(Number(result.deepestWave) || 0, Number(result.wave) || 0);
  const figures = [
    ['Wave', String(reached || 0)],
    ['Kills', String(result.kills || 0)],
    swarm ? ['Best kill chain', String(result.bestChain || 0)] : ['Score', String(result.score || 0)],
    ['Run purse', `${result.credits || 0}`],
  ];
  const box = el('div', 'orr-crres-figures');
  for (const [word, value] of figures) {
    const fig = el('p', 'orr-crres-figure');
    fig.appendChild(el('span', 'orr-crres-figure__n', value));
    fig.appendChild(el('span', 'orr-crres-figure__w', word));
    box.appendChild(fig);
  }
  const rest = [swarm ? `Score ${result.score || 0}` : null, `Level ${result.level || 1}`, `${result.xp || 0} xp`]
    .filter(Boolean).join(' · ');
  box.appendChild(el('p', 'k-t-fine orr-crres-figures__rest', rest));
  return box;
}

/**
 * What the death dial draws, in the plate's own words: the kill chain, what was left, the last hits.
 * DOM-free; the dial only lays it out.
 */
export function deathDialSpec(result, ctx) {
  const defeat = result && result.defeat;
  if (!defeat) return {};
  const vitals = defeat.vitalsPct && typeof defeat.vitalsPct === 'object' ? defeat.vitalsPct : {};
  const trail = Array.isArray(result.damageTrail) ? result.damageTrail : [];
  const breakdown = damageBreakdown(trail);
  const death = result.death && typeof result.death === 'object' ? result.death : null;
  const rows = new Map(killChainRows(defeat, death));
  const leadIn = deathLeadInRow(defeat, death);
  const player = ctx && ctx.state && ctx.state.player;
  const ships = Array.isArray(player && player.ownedShips) ? player.ownedShips : [];
  const index = Number.isInteger(player && player.activeShipIndex) ? player.activeShipIndex : 0;
  return {
    hullId: result.hullId || (ships[index] && ships[index].defId) || null,
    direction: defeat.direction || null,
    vitals: [['Shield', vitals.shield], ['Armor', vitals.armor], ['Hull', vitals.hull]]
      .filter(([, v]) => typeof v === 'number' && Number.isFinite(v))
      .map(([word, value]) => ({ word, value })),
    hitAmounts: trail.map((e) => Number(e && e.amount)).filter((n) => Number.isFinite(n) && n > 0),
    hitWeapons: trail.filter((e) => Number.isFinite(Number(e && e.amount)) && Number(e.amount) > 0)
      .map(hitSourceName),
    hitGroups: breakdown.rows.map((r) => ({ weapon: r.weapon, hits: r.hits, amount: r.amount })),
    hitSummary: breakdown.hits ? `Last ${counted(breakdown.hits, 'hit', 'hits')} · ${breakdown.total} damage` : '',
    engraving: Number(result.deepestWave || result.wave) > 0 ? `${result.ruleset === SWARM_RULESET ? 'Round' : 'Wave'} ${Math.max(Number(result.deepestWave) || 0, Number(result.wave) || 0)}` : '',
    caption: {
      label: 'Killed by',
      name: rows.get('Killed by') || 'Enemy fire',
      detail: [rows.get('Damage cause') || rows.get('Its weapon'), rows.get('It came from'), rows.get('It got in')]
        .filter(Boolean).join(' · '),
      warn: leadIn ? `${leadIn[0]}: ${leadIn[1]}` : '',
    },
  };
}

const RUNOVER_BEARING_INFO = Object.freeze({
  FRONT: { label: 'Hit head-on', deg: 0 },
  STARBOARD: { label: 'Hit from starboard', deg: 90 },
  AFT: { label: 'Hit from behind', deg: 180 },
  PORT: { label: 'Hit from port', deg: 270 },
  CONTACT: { label: 'Point-blank impact', deg: null, contact: true },
});

/**
 * Ring-free fatal blow readout for Swarm Run Over: the ship picture with ONE directional threat
 * arc on the side the blow came from (never concentric circles) and three flat horizontal vital
 * bars. The card is the still of the blow; the plate's Killed-by row is the telling.
 */
function buildRunOverImpactCard(doc, spec) {
  if (!doc || typeof doc.createElement !== 'function' || !spec) return null;
  const vitals = Array.isArray(spec.vitals) ? spec.vitals : [];
  const dirKey = String(spec.direction || '').toUpperCase();
  const bearingInfo = RUNOVER_BEARING_INFO[dirKey] || null;
  const hullUrl = spec.hullId ? (hullPosterUrl(spec.hullId, 'top') || hullPosterUrl(spec.hullId, 'jig')) : null;
  if (!hullUrl && !vitals.length) return null;

  const card = el('aside', 'sf-runover__impact');
  card.setAttribute('aria-hidden', 'true');

  // Header: Fatal blow + plain bearing callout (no bearing, no callout: the round is the plate's figure)
  const head = el('div', 'sf-runover__impact-head');
  head.appendChild(el('span', 'sf-runover__impact-kicker', 'Fatal blow'));
  if (bearingInfo) head.appendChild(el('span', 'sf-runover__impact-dir', bearingInfo.label));
  card.appendChild(head);

  // Ship stage with ONE directional threat arc (no concentric rings around the ship)
  if (hullUrl) {
    const stage = el('div', 'sf-runover__impact-stage');
    const img = el('img', 'sf-runover__impact-hull');
    img.alt = '';
    img.decoding = 'async';
    img.draggable = false;
    img.src = hullUrl;
    img.addEventListener('error', () => {
      const alt = spec.hullId ? hullPosterUrl(spec.hullId, 'jig') : null;
      if (alt && img.src !== alt && img.dataset.fallback !== '1') {
        img.dataset.fallback = '1';
        img.src = alt;
      } else {
        img.hidden = true;
      }
    });
    stage.appendChild(img);

    if (typeof doc.createElementNS === 'function' && bearingInfo) {
      const NS = 'http://www.w3.org/2000/svg';
      const sNode = (tag, attrs) => {
        const n = doc.createElementNS(NS, tag);
        for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, String(v));
        return n;
      };
      const svgEl = sNode('svg', { class: 'sf-runover__arc-svg', viewBox: '0 0 240 190' });
      const cx = 120; const cy = 95; const R = 74;
      const pt = (r, deg) => {
        const rad = ((deg - 90) * Math.PI) / 180;
        return [cx + r * Math.cos(rad), cy + r * Math.sin(rad)];
      };
      if (bearingInfo.deg != null) {
        const d0 = bearingInfo.deg - 34;
        const d1 = bearingInfo.deg + 34;
        const [ax, ay] = pt(R, d0);
        const [bx, by] = pt(R, d1);
        const [ix, iy] = pt(40, d1);
        const [jx, jy] = pt(40, d0);
        // Subtle directional wash between arc and hull edge
        svgEl.appendChild(sNode('path', {
          d: `M ${ax.toFixed(1)} ${ay.toFixed(1)} A ${R} ${R} 0 0 1 ${bx.toFixed(1)} ${by.toFixed(1)} L ${ix.toFixed(1)} ${iy.toFixed(1)} A 40 40 0 0 0 ${jx.toFixed(1)} ${jy.toFixed(1)} Z`,
          fill: 'rgb(255 80 56 / .12)',
        }));
        // Single crisp threat arc on the side the fatal blow came from
        svgEl.appendChild(sNode('path', {
          d: `M ${ax.toFixed(1)} ${ay.toFixed(1)} A ${R} ${R} 0 0 1 ${bx.toFixed(1)} ${by.toFixed(1)}`,
          fill: 'none', stroke: '#ff5038', 'stroke-width': 3.5, 'stroke-linecap': 'round',
        }));
        // Incoming vector shaft + arrowhead pointing at the hull
        const [s0x, s0y] = pt(R + 12, bearingInfo.deg);
        const [tipX, tipY] = pt(50, bearingInfo.deg);
        const [w0x, w0y] = pt(60, bearingInfo.deg - 9);
        const [w1x, w1y] = pt(60, bearingInfo.deg + 9);
        svgEl.appendChild(sNode('path', {
          d: `M ${s0x.toFixed(1)} ${s0y.toFixed(1)} L ${tipX.toFixed(1)} ${tipY.toFixed(1)}`,
          fill: 'none', stroke: '#ff5038', 'stroke-width': 2.5, 'stroke-linecap': 'round',
        }));
        svgEl.appendChild(sNode('path', {
          d: `M ${w0x.toFixed(1)} ${w0y.toFixed(1)} L ${tipX.toFixed(1)} ${tipY.toFixed(1)} L ${w1x.toFixed(1)} ${w1y.toFixed(1)}`,
          fill: 'none', stroke: '#ff7a5c', 'stroke-width': 2.5, 'stroke-linecap': 'round', 'stroke-linejoin': 'round',
        }));
      } else if (bearingInfo.contact) {
        // Four short inward collision chevrons — zero circles or rings.
        for (const deg of [45, 135, 225, 315]) {
          const [p0x, p0y] = pt(46, deg);
          const [p1x, p1y] = pt(30, deg);
          svgEl.appendChild(sNode('path', {
            d: `M ${p0x.toFixed(1)} ${p0y.toFixed(1)} L ${p1x.toFixed(1)} ${p1y.toFixed(1)}`,
            fill: 'none', stroke: '#ff5038', 'stroke-width': 3, 'stroke-linecap': 'round',
          }));
        }
      }
      stage.appendChild(svgEl);
    }
    card.appendChild(stage);
  }

  // Flat horizontal vitals strip (Shield / Armor / Hull)
  if (vitals.length) {
    const vRow = el('div', 'sf-runover__vitals');
    for (const v of vitals.slice(0, 3)) {
      const pct = Math.round(Math.max(0, Math.min(100, Number(v.value) || 0)));
      const cell = el('div', `sf-runover__vital${pct === 0 ? ' is-empty' : ''}`);
      const top = el('div', 'sf-runover__vital-top');
      top.appendChild(el('span', 'sf-runover__vital-word', v.word));
      top.appendChild(el('span', 'sf-runover__vital-pct', `${pct}%`));
      const track = el('div', 'sf-runover__vital-track');
      const fill = el('div', 'sf-runover__vital-fill');
      fill.style.width = `${pct}%`;
      track.appendChild(fill);
      cell.appendChild(top);
      cell.appendChild(track);
      vRow.appendChild(cell);
    }
    card.appendChild(vRow);
  }

  return card;
}
