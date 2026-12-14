// Asteroid Works — the mine is the screen (design/ASTEROID_WORKS_DESIGN_LAW.md).
// Registered under screen id 'drill': same entry (massline tether → drill:approachRequested →
// completion), same pause semantics, superseding src/ui/screens/drill.js as the live module (that
// file stays for its exported input controller / particle / shake helpers and its checks).
//
// Chrome is law §6.1 + §6.2 + §6.3 + §6.4: a thin crest (name, claim, one alert slot, yield, hold
// gauge, leave), the rig cluster (heat + charge), the cursor lens that rides beside the pointer,
// and — once a Core is owned — the earned build palette on the bottom edge. The board owns ≥88% of
// the glass; events happen on the board, never as a permanently visible text log. There are no
// transitional containers left on this screen: the palette is either a real object or absent.
// A dismissible next-action guide teaches the first mine and follows actual factory needs.
// Styling lives in styles/asteroid-ops.css — this module owns structure and wiring only.
//
// Split per law: this shell owns lifecycle + DOM + events; asteroidRenderer3d owns pixels;
// asteroidController owns modes/input. Excavation sim stays in systems/drill.js; durable
// structures/production in systems/asteroidSites.js.
import { builderMachineLock } from '../../data/pilotWork.js';
import { DRILL_CONST, tileIndex, generateDrillField, chargeRefusalText, drillFacingCell } from '../../systems/drill.js';
import { BINDINGS } from '../bindings.js';
import { injectOrreryMobileScreens } from '../orrery/mobileScreenLayouts.js';
import { resolveDrillControlMap } from '../screens/drill.js';
import { prefersReducedMotion } from '../effects/effectRuntime.js';
import { machineName, createStrataCache } from './asteroidRenderer2d.js';
import { rockName } from './rockNames.js';
import { rockReportSentence, rockReportLines } from './rockReport.js';
import { rockAssayLine } from './rockAssay.js';
import { ROCK_GEOLOGY, resolveBoreFamily } from '../../systems/drillFieldModel.js';
import { worksObjectiveLine } from '../../data/worksContractWords.js';
import { commodityDisplayName } from '../commodityNames.js';
import { createAsteroidRenderer3d, readWorksDrillSession } from './asteroidRenderer3d.js';
import {
  createAsteroidController,
  MODES,
  routeAsteroidScreenKeyDown,
  chargeQuoteText,
} from './asteroidController.js';
import {
  createCursorLens, tileLensModel, machineLensModel, ghostLensModel, fillLensModel, seamSplits,
  placementReason, commodityName, formationLabel, sentenceCase,
} from './inspector.js';
import { createBuildPalette, PALETTE_ITEMS, CORE_ID } from './buildPalette.js';
import { SITE_BALANCE, SITE_MACHINE_BY_ID, SITE_RECIPE_BY_ID } from '../../data/sites.js';
import { SITE_DIRECTIVES, ASTEROID_BLUEPRINTS } from '../../data/beltEmpireData.js';
import { ensureSlots, slotFitFor, unitsPerSlotFor } from '../../systems/cargo.js';
import { spillConfirmWarning } from '../../systems/asteroidSites.js';
import { industryReadout } from '../screens/industryReadout.js';
import { findStarterBay, miningNextStep } from './progressionGuide.js';
import { findFactoryBay, findFactoryRoute } from './networkRoute.js';
import { firstTunnelControl } from './miningEntryFeedback.js';
import { pluralWord } from '../numberFormat.js';
import { requestUiFrame, cancelUiFrame } from '../uiFrameClock.js';


// PQ-130.06 — the cursor lens (law §6.4) landed and the context bay is gone (law §10). Timings
// here are law: the card appears after LENS_DELAY_S of hover while driving, instantly in build
// mode, and vanishes on pointer-leave, on any drive keypress, and whenever the pointer is over
// chrome (the crest/rig are siblings of the canvas, so leaving the canvas covers that).
const LENS_DELAY_S = 0.15;

const { COLS, ROWS } = DRILL_CONST;

// ORRERY Surface 1 (F1): the unclaimed rock is staged, not blank. One fixed seed, so the same
// rock always stages the same way; the 2D strata painter is the honest cross-section, dimmed.
const EMPTY_ROCK_SEED = 20260928;
let miningRequestSequence = 0;

// ORRERY Surface 1 (F5): the Arc Gauge pair. One semicircle, drawn once per gauge; the value
// snaps and the ghost trails it on a CSS transition, so a falling reading leaves a delta.
const ARC_CX = 60;
const ARC_CY = 58;
const ARC_R = 44;
const ARC_LEN = Math.PI * ARC_R;
const SVG_NS = 'http://www.w3.org/2000/svg';

function arcPoint(pct) {
  const a = Math.PI * Math.max(0, Math.min(1, pct));
  return { x: ARC_CX - ARC_R * Math.cos(a), y: ARC_CY - ARC_R * Math.sin(a) };
}

// The header chip pairs the site's daily output with how well its rock was dug, in the same
// words the rock report uses ("Dug: grade D"), never a bare letter beside "Dug".
export function industryChipText(projection) {
  if (!projection) return '';
  const grade = projection.seating && projection.seating.grade;
  return `${industryReadout({ sites: [projection] }).crest}${grade ? ` · Dug: grade ${grade}` : ''}`;
}

// Worker-backed controls can settle after a screen has been hidden.  Keep the lifecycle fence
// tiny and local to this screen: a token is invalidated on teardown/re-entry, while a settled
// value remains available to the caller without allowing stale UI feedback to run.
export function createSessionMutationGate(isOpen = () => true) {
  let epoch = 0;
  const normalize = (result) => result === undefined
    ? { ok: false, reason: 'worker-rpc-empty-result' }
    : (result && typeof result === 'object' ? result : { ok: result === true, result });
  const accepts = (token) => token === epoch && isOpen();
  const settle = (value, onResult, token = epoch) => {
    const apply = (result) => {
      const normalized = normalize(result);
      return accepts(token) ? onResult(normalized) : normalized;
    };
    if (value && typeof value.then === 'function') {
      return Promise.resolve(value).then(apply, () => apply({ ok: false, reason: 'worker-rpc-failed' }));
    }
    return apply(value);
  };
  return {
    begin() { epoch += 1; return epoch; },
    invalidate() { epoch += 1; return epoch; },
    current() { return epoch; },
    accepts,
    settle,
  };
}

export function createPublishedDrillBoardGate({ readDrill, readEntity, isOpen, begin }) {
  let expected = null, started = false, rejected = false, accepted = false;
  const matches = () => {
    if (!expected || !isOpen()) return null;
    const entity = readEntity(expected.id);
    if (entity !== expected.entity || entity?.alive === false
      || (entity?.occupantGeneration ?? null) !== expected.generation) return null;
    const drill = readWorksDrillSession(readDrill());
    if (!drill || drill.asteroidId !== expected.id
      || (drill.asteroidGeneration ?? null) !== expected.generation) return null;
    return drill;
  };
  const status = () => {
    if (!expected || !isOpen()) return 'closed';
    const entity = readEntity(expected.id);
    if (!entity || entity !== expected.entity || entity.alive === false
      || (entity.occupantGeneration ?? null) !== expected.generation) return 'target-lost';
    if (rejected) return 'rejected';
    if (!accepted) return 'pending';
    const drill = readDrill();
    if (started && (!drill || drill.active === false || drill.asteroidId !== expected.id
      || (drill.asteroidGeneration ?? null) !== expected.generation)) return 'session-lost';
    return matches() ? 'ready' : 'pending';
  };
  const ownsSession = () => {
    const drill = readDrill();
    return !!(expected && drill && drill.asteroidId === expected.id
      && (drill.asteroidGeneration ?? null) === expected.generation);
  };
  return {
    request(id, requestId = null) {
      const entity = readEntity(id);
      expected = { id, entity, generation: entity?.occupantGeneration ?? null, requestId };
      started = false;
      rejected = false;
      accepted = requestId == null;
    },
    poll() {
      if (rejected || !accepted) return false;
      const drill = matches();
      if (!drill) return false;
      if (!started) { begin(drill); started = true; }
      return true;
    },
    ready: () => started && !!matches(),
    status,
    ownsSession,
    requestIdentity: () => expected && ({ requestId: expected.requestId, asteroidGeneration: expected.generation }),
    accept(requestId) { if (expected && expected.requestId === requestId) accepted = true; },
    reject(requestId) { if (expected && expected.requestId === requestId) rejected = true; },
    invalidate() { expected = null; started = false; rejected = false; accepted = false; },
  };
}

export function syncAsteroidConsoleModeButtons(driveButton, buildButton, mode) {
  const buildSelected = mode === MODES.BUILD;
  driveButton?.classList?.toggle?.('active', !buildSelected);
  buildButton?.classList?.toggle?.('active', buildSelected);
  driveButton?.setAttribute?.('aria-pressed', String(!buildSelected));
  buildButton?.setAttribute?.('aria-pressed', String(buildSelected));
}

export function anchoredClaimAnnouncement(claim) {
  const survey = claim && claim.survey;
  const committed = survey && (survey.lifecycle === 'committed' || survey.lifecycle === 'producing');
  if (!committed) return 'Claim staked. This asteroid is now a permanent site.';
  const cells = Array.isArray(survey.cells)
    ? survey.cells.length : Math.max(0, Math.trunc(Number(survey.cells) || 0));
  const count = cells > 0 ? `${cells} formation ${pluralWord(cells, 'cell', 'cells')} are` : 'the formation is';
  return `Claim staked. Survey committed: ${count} now part of this permanent site.`;
}

// ---------------------------------------------------------------------------- §6.6 drawers
//
// Law §6.6: a bottom sheet (≤280px, 200ms ease, grabber handle) carrying three tabs — Ledger (the
// silent event history), Site (production totals, courier log, the operator verbs) and Help (the
// keys, taught once). It is bookkeeping ON DEMAND: closed it contributes nothing to the law §2.5
// word budget, and design/program/ASTEROID_WORKS_PLAYFIELD.md §3 is explicit that a permanently
// visible production report instead of the picture is a failure.
//
// The models below are pure and exported so they can be proven headlessly — the same reason
// syncAsteroidConsoleModeButtons and anchoredClaimAnnouncement are exported. There is no jsdom in
// this repo, so DOM-level facts (a closed drawer renders no text) are asserted by
// scripts/check-asteroid-theater.mjs instead.
export const DRAWER_TABS = Object.freeze(['ledger', 'site', 'help']);
const DRAWER_LABELS = Object.freeze({ ledger: 'Record', site: 'Site', help: 'Help' });
const LEDGER_TONE = Object.freeze({ good: 'mint', warn: 'gold', bad: 'coral', info: 'ink' });
const NO_SITE_REASON = 'No claim on this rock yet.';
// What the site reads as "dark" — the same set the renderer raises a want-chip for.
const DRAWER_FAULT_STATES = new Set(['no-power', 'starved', 'backlogged', 'no-network', 'no-geology', 'no-pods', 'overheat']);
const DRAWER_BUSY_STATES = new Set(['running', 'throttled', 'building', 'loading', 'unloading', 'staged']);

/** Ledger clock — mono mm:ss off sim time. A timestamp, never a sentence. */
export function drawerClock(t) {
  const total = Math.max(0, Math.floor(Number(t) || 0));
  const mm = Math.floor(total / 60);
  const ss = total % 60;
  return `${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}`;
}

/**
 * The Ledger feed (law §6.6 — "the old manifest tape lives here, silent"). `ledgerBuffer` is
 * already newest-first, so this only stamps a clock and a severity tone onto each line: it adds no
 * prose of its own, and nothing on this path announces.
 */
export function ledgerDrawerRows(buffer) {
  const rows = [];
  for (const entry of Array.isArray(buffer) ? buffer : []) {
    if (!entry || !entry.text) continue;
    rows.push({
      clock: drawerClock(entry.t),
      kind: entry.kind || 'info',
      tone: LEDGER_TONE[entry.kind] || LEDGER_TONE.info,
      text: String(entry.text),
    });
  }
  return rows;
}

/** The control map, taught ONCE — law §10 deleted the permanent keybind dump from the glass. */
export function helpDrawerRows(controlMap) {
  const map = controlMap || {};
  return [
    { keys: map.movementLabel || 'UNBOUND', label: 'Drive, and keep holding to bore' },
    { keys: map.scanLabel || 'UNBOUND', label: 'Survey pulse' },
    { keys: 'R', label: 'Bore charge — R again sets it, Q picks the payload, Esc backs off' },
    { keys: BINDINGS.drill.label, label: 'Build mode' },
    { keys: '1 - 9', label: 'Pick a structure' },
    { keys: 'Q / E', label: 'Cycle structures' },
    { keys: 'Enter', label: 'Place it' },
    { keys: 'X', label: 'Dismantle' },
    { keys: 'Z', label: 'Zoom between work and site' },
    { keys: 'Tab', label: 'Drawers' },
    { keys: 'Esc', label: 'Leave the rock' },
  ];
}

/** A machine mode is either a plain word ('generate') or a recipe id ('sr_smelt_iron'). */
export function machineModeLabel(mode) {
  const recipe = SITE_RECIPE_BY_ID.get(mode);
  return sentenceCase(recipe ? recipe.name : String(mode || '').replace(/_/g, ' '));
}

/** One sentence for a refused transfer, off the owner's own reason codes. */
export function transferRefusalText(res) {
  switch (res && res.reason) {
    case 'not-tethered': return 'The rover has to be tethered to this rock.';
    case 'no-network': return 'That machine is not on a material lane.';
    case 'no-room-or-cargo': return 'No room in the lane, or nothing of that in the hold.';
    case 'no-stock-or-hold': return 'No stock on site, or no room in the hold.';
    case 'zero': return 'Pick an amount first.';
    case 'no-site': return NO_SITE_REASON;
    default: return 'That transfer was refused.';
  }
}

/**
 * The Site drawer's whole model, INCLUDING the operator verbs bound to their owner APIs.
 *
 * The context bay carried these four affordances and was deleted by law §10; the PQ-130.06 receipt
 * recorded that the owner APIs survived untouched and that this drawer is where they re-bind. They
 * RE-BIND — they are not re-implemented: every `apply` is a direct call into asteroidSites, so no
 * economy or logistics rule is restated in the UI. Each verb carries its own `disabled` + `reason`
 * so a control that cannot act says why instead of failing silently.
 *
 * The totals read the last completed production tick. Local machinery continues in the
 * workbench; external courier travel stays on the paused galaxy clock.
 */
export function siteDrawerModel({
  siteSys = null, siteId = null, drillActive = false, now = 0, cargoItems = null,
  automationSys = null, bus = null,
} = {}) {
  const site = siteSys && siteId && typeof siteSys.getSite === 'function' ? siteSys.getSite(siteId) : null;
  const projection = site && typeof siteSys.projection === 'function' ? siteSys.projection(siteId) : null;
  const machines = (projection && projection.machines) || [];
  const lanes = (projection && projection.lanes) || [];

  const ratePerMin = {};
  for (const m of machines) {
    const rates = (m.status && m.status.ratePerMin) || {};
    for (const goodId of Object.keys(rates)) {
      ratePerMin[goodId] = (ratePerMin[goodId] || 0) + (Number(rates[goodId]) || 0);
    }
  }
  let stored = 0;
  let capacity = 0;
  for (const lane of lanes) { stored += Number(lane.stored) || 0; capacity += Number(lane.capacity) || 0; }

  const rt = siteSys && siteSys._rt && siteId ? siteSys._rt.get(siteId) : null;
  const rockEnt = siteSys && siteSys.state && siteSys.state.entities && site && site.asteroidId
    ? siteSys.state.entities.get(site.asteroidId) : null;
  // Band ids are machine words ('throttle', 'quiet'); the drawer prints the models' player
  // labels — read off the owning system's records, never by importing a sim kernel into UI.
  const signatureLabel = (rt && rt.signature && rt.signature.signatureLabel)
    || (site && site.signatureLabel)
    || (site && site.signatureClass ? sentenceCase(site.signatureClass) : 'Quiet');
  const thermalBand = (rt && rt.thermalLabel) || 'Nominal';
  const totals = {
    machines: machines.length,
    running: machines.filter((m) => m.status && DRAWER_BUSY_STATES.has(m.status.state)).length,
    dark: machines.filter((m) => m.status && DRAWER_FAULT_STATES.has(m.status.state)).length,
    generatedMw: projection?.totalPowerGenMw || 0,
    drawMw: projection?.totalPowerDrawMw || 0,
    stored: Math.round(stored),
    capacity: Math.round(capacity),
    signatureLabel,
    thermalBand,
    specializationLabel: (projection && projection.specialization && projection.specialization.label) || 'Anchored claim',
    directiveLabel: sentenceCase((projection && projection.directive && projection.directive.name) || 'Balanced shift'),
    capacitorMwS: Math.round((projection && projection.capacitorMwS) || 0),
    synergyCount: (projection && projection.synergies && Array.isArray(projection.synergies.activeSynergies))
      ? projection.synergies.activeSynergies.length
      : 0,
    activeLinks: (projection && Array.isArray(projection.links)) ? projection.links.length : 0,
    defenses: (projection && Array.isArray(projection.defenses)) ? projection.defenses.length : 0,
    dronesCount: (projection && Array.isArray(projection.drones)) ? projection.drones.length : 0,
    sharedPowerInMw: (projection && Number(projection.sharedPowerInMw)) || 0,
    chargeStock: (() => {
      // Same read order the sim's own rack check uses: a resident rock's data is the freshest
      // copy; the durable site.chargeStock mirror carries it while the rock is off-sector.
      const entRack = rockEnt && rockEnt.data ? Number(rockEnt.data.chargeStock) : NaN;
      return Math.max(0, Math.floor(Number.isFinite(entRack) ? entRack : (Number(site && site.chargeStock) || 0)));
    })(),
    exportRatePerMin: projection ? Number(projection.exportRatePerMin) || 0 : 0,
    rates: Object.keys(ratePerMin).sort().map((id) => ({
      id, name: sentenceCase(commodityName(id)), perMin: Math.round(ratePerMin[id] * 10) / 10,
    })),
    grossCr: site ? Math.round(site.stats.grossCr) : 0,
    creditedCr: site ? Math.round(site.stats.creditedCr) : 0,
    exportedU: site ? Math.round(site.stats.exportedU) : 0,
  };

  const fleet = (projection && projection.fleet) || (site && site.fleet) || null;
  const dest = (projection && projection.courier) || null;
  const courier = {
    podsReady: fleet ? Math.floor(fleet.podsReady) : 0,
    podCapacity: fleet?.podCapacity || SITE_BALANCE.podCapacity,
    stagedUnits: Math.floor((dest?.stagedUnits || 0) + 1e-9),
    readyUnits: dest?.readyUnits || 0,
    podTarget: fleet ? fleet.podTarget : 0,
    launches: fleet ? fleet.launches : 0,
    delivered: fleet ? fleet.delivered : 0,
    lost: fleet ? fleet.lost : 0,
    destinationId: dest ? dest.destinationId : null,
    stations: (dest && Array.isArray(dest.stations) ? dest.stations : [])
      .map((st) => ({ id: st.id, name: st.name })),
    inFlight: (fleet && Array.isArray(fleet.inFlight) ? fleet.inFlight : []).map((pod) => ({
      etaS: Math.max(0, Math.round((Number(pod.arriveT) || 0) - (Number(now) || 0))),
      units: Math.round(Object.values(pod.cargo || {}).reduce((a, b) => a + (Number(b) || 0), 0)),
      lost: !!pod.lost,
      dest: pod.stationName || null,
    })),
  };

  // --- verb 1: setExportFlag — ship or hold, per good ---
  const goodIds = new Set(Object.keys((site && site.exportBuffer) || {}));
  for (const m of machines) {
    for (const id of Object.keys((m.capability && m.capability.outputsPerMin) || {})) goodIds.add(id);
    const recipe = SITE_RECIPE_BY_ID.get(m.mode);
    for (const id of Object.keys(recipe?.output || {})) if (id !== 'pod') goodIds.add(id);
  }
  for (const lane of lanes) for (const id of Object.keys(lane.store || {})) goodIds.add(id);
  for (const id of Object.keys(ratePerMin)) goodIds.add(id);
  const exportGoods = [...goodIds].sort().map((id) => ({
    id,
    name: sentenceCase(commodityName(id)),
    shipped: !(site && site.exportOff && site.exportOff[id]),
  }));

  // --- verb 3: setMachineMode — only machines whose def declares modes ---
  const modeMachines = [];
  for (const m of machines) {
    const def = SITE_MACHINE_BY_ID.get(m.defId);
    const modes = def && Array.isArray(def.modes) ? def.modes.slice() : [];
    if (!modes.length) continue;
    modeMachines.push({
      id: m.id,
      name: sentenceCase((def && def.short) || m.defId),
      mode: m.mode,
      modes,
      modeLabels: modes.map(machineModeLabel),
    });
  }

  // --- verb 4: transferGoods — machines that actually sit on a lane network ---
  const cargo = cargoItems && typeof cargoItems === 'object' ? cargoItems : {};
  const transferMachines = [];
  for (const m of machines) {
    if (m.laneKey == null) continue;
    const def = SITE_MACHINE_BY_ID.get(m.defId);
    const lane = lanes.find((l) => l.key === m.laneKey) || null;
    const ids = new Set(Object.keys((lane && lane.store) || {}));
    for (const id of Object.keys(cargo)) if ((Number(cargo[id]) || 0) > 0) ids.add(id);
    transferMachines.push({
      id: m.id,
      name: sentenceCase((def && def.short) || m.defId),
      room: lane ? Math.max(0, Math.round(lane.intakeRoom)) : 0,
      goods: [...ids].sort().map((id) => ({
        id,
        name: sentenceCase(commodityName(id)),
        onSite: Math.floor(Number((lane && lane.store && lane.store[id]) || 0)),
        onShip: Math.floor(Number(cargo[id]) || 0),
      })),
    });
  }

  // --- excavation robots: same drawer, same assignment verb as every other drone ---
  const robotTargets = (projection && Array.isArray(projection.robotTargets)) ? projection.robotTargets : [];
  const robotTargetName = (t) => {
    if (!t) return 'Auto (nearest wild rock)';
    const base = typeof t.name === 'string' && t.name.startsWith('cmdty_')
      ? sentenceCase(commodityName(t.name)) : (t.name || 'Wild rock');
    return t.yieldU != null ? `${base} (${t.yieldU} units left)` : base;
  };
  const robots = ((projection && projection.excavationRobots) || []).map((r) => {
    const target = robotTargets.find((t) => t.id === r.targetAsteroidId) || null;
    const phaseLabel = r.stockFull ? 'Idle — stock full'
      : r.phase === 'digging' ? 'Digging' : r.phase === 'idle' ? 'Idle' : 'Seeking a rock';
    const durabilityU = Math.max(1, Number(r.durabilityU) || 120);
    const wearU = Math.max(0, Number(r.wearU) || 0);
    const filled = Math.max(0, Math.min(10, Math.round((1 - wearU / durabilityU) * 10)));
    return {
      id: r.id,
      callsign: r.callsign || 'Robot',
      phase: r.phase || 'seeking',
      phaseLabel,
      targetAsteroidId: r.targetAsteroidId != null ? r.targetAsteroidId : null,
      targetLabel: robotTargetName(target),
      wearU,
      durabilityU,
      durabilityBar: `${'█'.repeat(filled)}${'░'.repeat(10 - filled)} ${wearU}/${durabilityU}`,
      stateText: `${r.callsign || 'Robot'} — ${phaseLabel} · ${robotTargetName(target)} · hull wear ${wearU}/${durabilityU}`,
    };
  });

  const call = (fn, fallback) => (site ? fn() : fallback);
  return {
    robots,
    robotTargets: robotTargets.map((t) => ({ id: t.id, name: robotTargetName(t) })),
    hasSite: !!site,
    siteId: site ? site.id : null,
    totals,
    courier,
    verbs: {
      export: {
        owner: 'setExportFlag',
        goods: exportGoods,
        disabled: !site || !exportGoods.length,
        reason: !site ? NO_SITE_REASON : (exportGoods.length ? null : 'Nothing is produced here yet.'),
        apply: (goodId, shipped) => call(
          () => siteSys.setExportFlag(site.id, goodId, !!shipped), { ok: false, reason: 'no-site' },
        ),
      },
      podTarget: {
        owner: 'setPodTarget',
        value: courier.podTarget,
        min: 0,
        max: SITE_BALANCE.maxPodTarget,
        disabled: !site,
        reason: site ? null : NO_SITE_REASON,
        apply: (target) => call(
          () => siteSys.setPodTarget(site.id, target), { ok: false, reason: 'no-site' },
        ),
      },
      podDestination: {
        owner: 'setPodDestination',
        stations: courier.stations,
        value: courier.destinationId,
        disabled: !site || !courier.stations.length,
        reason: !site ? NO_SITE_REASON : (courier.stations.length ? null : 'This sector lists no station to sell to.'),
        apply: (stationId) => call(
          () => siteSys.setPodDestination(site.id, stationId), { ok: false, reason: 'no-site' },
        ),
      },
      machineMode: {
        owner: 'setMachineMode',
        machines: modeMachines,
        disabled: !site || !modeMachines.length,
        reason: !site ? NO_SITE_REASON : (modeMachines.length ? null : 'No machine here has a second mode.'),
        apply: (machineId, mode) => call(
          () => siteSys.setMachineMode(site.id, machineId, mode), { ok: false, reason: 'no-site' },
        ),
      },
      transfer: {
        owner: 'transferGoods',
        machines: transferMachines,
        disabled: !site || !drillActive || !transferMachines.length,
        reason: !site ? NO_SITE_REASON
          : (!drillActive ? 'The rover has to be tethered to this rock.'
            : (transferMachines.length ? null : 'No machine here is on a material lane.')),
        apply: (machineId, goodId, qty, dir) => call(
          () => siteSys.transferGoods(site.id, machineId, goodId, qty, dir),
          { ok: false, moved: 0, reason: 'no-site' },
        ),
      },
      reserveFloor: {
        owner: 'setReserveFloor',
        goods: exportGoods.map((g) => ({
          id: g.id,
          name: g.name,
          minUnits: Math.max(0, Math.trunc(Number(site && site.reserves && site.reserves[g.id]) || 0)),
        })),
        disabled: !site || !exportGoods.length,
        reason: !site ? NO_SITE_REASON : (exportGoods.length ? null : 'Nothing is stored here yet.'),
        apply: (goodId, minUnits) => call(
          () => (typeof siteSys.setReserveFloor === 'function'
            ? siteSys.setReserveFloor(site.id, goodId, minUnits)
            : { ok: false, reason: 'unavailable' }),
          { ok: false, reason: 'no-site' },
        ),
      },
      siteLink: {
        owner: 'setSiteLink',
        links: (projection && Array.isArray(projection.links)) ? projection.links : [],
        peers: (site && typeof siteSys.sectorNetworkProjection === 'function')
          ? (siteSys.sectorNetworkProjection(site.sectorId).sites || []).filter((s) => s.siteId !== site.id)
          : [],
        disabled: !site,
        reason: site ? null : NO_SITE_REASON,
        apply: (toSiteId, kind = 'material', goodId = null) => call(
          () => (typeof siteSys.setSiteLink === 'function'
            ? siteSys.setSiteLink(site.id, toSiteId, kind, goodId)
            : { ok: false, reason: 'unavailable' }),
          { ok: false, reason: 'no-site' },
        ),
      },
      directive: {
        owner: 'setSiteDirective',
        value: site ? ((projection && projection.directive && projection.directive.id) || 'standard') : null,
        options: SITE_DIRECTIVES.map((d) => ({
          id: d.id,
          name: sentenceCase(d.name),
          summary: d.summary,
        })),
        disabled: !site,
        reason: site ? null : NO_SITE_REASON,
        apply: (directiveId) => call(
          () => (typeof siteSys.setSiteDirective === 'function'
            ? siteSys.setSiteDirective(site.id, directiveId)
            : { ok: false, reason: 'unavailable' }),
          { ok: false, reason: 'no-site' },
        ),
      },
      blueprint: {
        owner: 'applySiteBlueprint',
        options: ASTEROID_BLUEPRINTS.map((bp) => ({
          id: bp.id,
          name: `${sentenceCase(bp.name)} (T${bp.tier})`,
        })),
        disabled: !site,
        reason: site ? null : NO_SITE_REASON,
        apply: (blueprintId, rotation = 0) => call(
          () => (typeof siteSys.applySiteBlueprint === 'function'
            ? siteSys.applySiteBlueprint(site.id, blueprintId, null, null, rotation)
            : { ok: false, reason: 'unavailable' }),
          { ok: false, reason: 'no-site' },
        ),
      },
      anomaly: {
        owner: 'tapOrScanSiteAnomalies',
        anomalies: ((projection && projection.anomalies) || [])
          .filter((a) => a.status !== 'breached')
          .map((a) => ({
            id: a.id,
            name: `${sentenceCase(a.name)} (${a.col},${a.row})`,
            status: a.status,
          })),
        disabled: !site || !((projection && projection.anomalies) || []).some((a) => a.status !== 'breached'),
        reason: !site ? NO_SITE_REASON
          : (((projection && projection.anomalies) || []).some((a) => a.status !== 'breached')
            ? null
            : 'No active anomalies remain inside this rock.'),
        apply: (action = 'breach', anomalyId = null) => call(
          () => (typeof siteSys.tapOrScanSiteAnomalies === 'function'
            ? siteSys.tapOrScanSiteAnomalies(site.id, action, anomalyId)
            : { ok: false, reason: 'unavailable' }),
          { ok: false, reason: 'no-site' },
        ),
      },
      robotAssign: {
        // The EXISTING drone assignment verb (automation.assignProgram, via ui:fleetOrder
        // across the worker boundary) — robots are site mining-group members, no second verb.
        owner: 'assignProgram',
        robots,
        targets: [{ id: 'auto', name: 'Auto (nearest wild rock)' },
          ...robotTargets.map((t) => ({ id: t.id, name: robotTargetName(t) }))],
        disabled: !site || !robots.length,
        reason: !site ? NO_SITE_REASON : (robots.length ? null : 'No excavation robot aloft yet — build a Robot Factory and feed it parts.'),
        apply: (robotId, targetRef) => {
          const target = targetRef === 'auto' || targetRef == null ? null : targetRef;
          if (automationSys && typeof automationSys.assignProgram === 'function') {
            return { ok: automationSys.assignProgram(robotId, target) === true };
          }
          if (bus && typeof bus.emit === 'function') {
            bus.emit('ui:fleetOrder', { shipId: robotId, order: 'assignProgram', targetRef: target, kind: 'robot' });
            return { ok: true };
          }
          return { ok: false, reason: 'unavailable' };
        },
      },
    },
  };
}

// Count occupied slots. At a vein, the remaining space in matching stacks
// still takes ore even when every slot is spoken for. Never pack a live hold here.
export function drillHoldReadout(state, refusal = null) {
  const cargo = state.player?.cargo;
  if (!cargo) return { pct: 0, full: false, banner: '' };
  const bag = Array.isArray(cargo.slots) && cargo.slotCount > 0
    ? cargo : ensureSlots(state, { ...cargo });
  const d = state.drill;
  const target = d?.avatar?.drillTarget || (d?.remainderHold > 0 && d.remainderAt);
  // Once the retry window ends, a past refusal must not veto a different ore.
  const ore = (target && d.field?.[target.col]?.[target.row]?.ore)
    || (d?.remainderHold > 0 && refusal?.commodityId);
  const pct = Math.min(100, Math.round(100 * bag.slots.length / bag.slotCount));
  const full = bag.slots.length >= bag.slotCount && (ore
    ? slotFitFor(state, ore) === 0
    : bag.slots.length > bag.slotCount || !bag.slots.some(s => s.qty < unitsPerSlotFor(state, s.commodityId)));
  // A bore leaves the unpaid cut in place. A charge destroys its cell.
  const banner = !full ? '' : refusal?.via === 'blast'
    ? 'Hold full. Excess blasted ore lost.'
    : 'Hold full. Ore stays in the vein. Leave to offload.';
  return { pct, full, banner };
}

export const asteroidScreen = {
  id: 'drill',

  mount(rootEl, ctx) {
    injectOrreryMobileScreens();
    rootEl.innerHTML = '';
    this._ctx = ctx;
    const screen = this;
    const state = ctx.state;
    const controlMap = resolveDrillControlMap(state);
    const drillSys = ctx.drill || (ctx.registry && ctx.registry.get('drill'));
    const siteSys = ctx.asteroidSites || (ctx.registry && ctx.registry.get('asteroidSites'));
    const automationSys = ctx.automation || (ctx.registry && ctx.registry.get('automation')) || null;
    const sessionGate = createSessionMutationGate(() => screen._active);

    // The in-process owner answers immediately; the worker facade answers after its correlated
    // RPC. Keep the screen's operator feedback on the settled native result in both lanes so a
    // Promise cannot be mistaken for a successful `{ ok: true }` receipt.
    function settleSiteMutation(value, onResult, token = sessionGate.current()) {
      // A worker reply can arrive after the screen was hidden and a new session may already own
      // the same DOM. The gate returns the normalized value to the caller but suppresses stale
      // screen callbacks.
      return sessionGate.settle(value, onResult, token);
    }

    function mutationSucceeded(result) {
      return result === true || !!(result && result.ok === true);
    }

    const wrap = document.createElement('div');
    wrap.className = 'ast-screen';
    wrap.setAttribute('role', 'region');
    wrap.setAttribute('aria-labelledby', 'ast-screen-title');
    // The public mode is published from the first frame, not from the first toggle. It used to be
    // written only inside onModeChanged, so a session that never left DRIVE reported `undefined`
    // to every reader — and the acceptance actors that ask "Build or Drive?" before pressing
    // Escape got neither answer.
    wrap.dataset.mode = 'drive';

    const hudEls = {};

    // ---------- crest (law §6.1): name · claim · one alert slot · yield · hold · leave ----------
    const crest = document.createElement('header');
    crest.className = 'aw-crest';

    const nameEl = document.createElement('div');
    nameEl.className = 'aw-crest-name';
    nameEl.id = 'ast-screen-title';
    nameEl.textContent = 'Asteroid Works';

    const claimChip = document.createElement('span');
    claimChip.className = 'aw-chip';
    claimChip.dataset.chip = 'claim';
    claimChip.textContent = 'No claim';
    // ORRERY Surface 1 (F3): the unclaimed state reads on the board + the Lamp Key, never as a
    // pill. The element stays (probes read its claimed text) but hides while there is no site.
    claimChip.style.display = 'none';
    hudEls.claim = claimChip;

    // FB-055: one crest chip for the claim the player is working.
    const industryChip = document.createElement('span');
    industryChip.className = 'aw-chip';
    industryChip.dataset.chip = 'industry';
    industryChip.style.display = 'none';
    hudEls.industry = industryChip;

    // Claim-survey assay chip (PQ-024): volatile cold-state progress beside the claim it threatens;
    // committed/producing read from the durable record.
    const assayChip = document.createElement('span');
    assayChip.className = 'aw-chip';
    assayChip.dataset.chip = 'assay';
    assayChip.style.display = 'none';
    hudEls.assay = assayChip;

    // One alert slot, sentence case, severity-colored; empty and invisible by default.
    const alertEl = document.createElement('div');
    alertEl.className = 'aw-alert';
    alertEl.setAttribute('role', 'status');
    alertEl.setAttribute('aria-live', 'polite');
    hudEls.alert = alertEl;

    const crestRight = document.createElement('div');
    crestRight.className = 'aw-crest-right';
    const creditsEl = document.createElement('span');
    creditsEl.className = 'aw-credits';
    creditsEl.textContent = '0 units';
    hudEls.yield = creditsEl;
    const hold = document.createElement('div');
    hold.className = 'aw-hold';
    hold.setAttribute('aria-hidden', 'true');
    const holdTrack = document.createElement('div');
    holdTrack.className = 'aw-hold-track';
    const holdTicks = document.createElement('div');
    holdTicks.className = 'ticks';
    const holdFill = document.createElement('div');
    holdFill.className = 'aw-hold-fill';
    holdTrack.append(holdTicks, holdFill);
    hold.appendChild(holdTrack);
    hudEls.holdFill = holdFill;
    const leaveBtn = document.createElement('button');
    leaveBtn.type = 'button';
    // ---- the `fh-*` classes on this screen are MARKERS, not painters ----
    // They record which produced kit part each element is, so the DOM and
    // styles/asteroid-ops.css name the same hardware. The paint itself is entirely in that
    // stylesheet, scoped under `.ast-screen`. Do NOT route these through
    // src/ui/station/screens/fhChrome.js: its `paintKey`/`paintLegend` pin
    // `text-transform: uppercase !important`, which law §3.3 bans on this screen and
    // scripts/check-asteroid-theater.mjs fails on every visible element.
    //
    // Leave wears the kit's SMALL key (assets/ui/kit/assets/keys/key.small.*) through its five
    // authored states: a nine-sliced render with real thickness, a lit top edge and an
    // under-shadow in the image. `aw-leave` keeps the law's geometry and sentence case.
    leaveBtn.className = 'aw-leave fh-key fh-key--small';
    const leaveLabel = document.createElement('span');
    leaveLabel.textContent = 'Leave';
    const leaveKey = document.createElement('span');
    leaveKey.className = 'aw-key';
    leaveKey.textContent = 'Esc';
    leaveBtn.append(leaveLabel, leaveKey);
    // Law §2.5 allows exactly ONE small icon affordance for the drawers: a 24px glyph with an
    // aria-label and no visible word, so the default drive view's word budget is untouched. It
    // is an inline SVG on `currentColor` — a background-image glyph is stripped in forced-colors
    // mode and would leave a blank square.
    const drawerBtn = document.createElement('button');
    drawerBtn.type = 'button';
    // The one icon on this screen sits on the kit's small key too, so the glyph reads as a
    // labelled cap rather than a bare SVG floating on the crest.
    drawerBtn.className = 'aw-drawer-key fh-key fh-key--small';
    drawerBtn.setAttribute('aria-label', 'Record, site and help drawers');
    drawerBtn.setAttribute('aria-expanded', 'false');
    drawerBtn.innerHTML = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">'
      + '<path d="M5 6.5h14"/><path d="M7 10.5h10"/>'
      + '<rect x="3.2" y="14.2" width="17.6" height="6.6" rx="2.2"/></svg>';
    crestRight.append(drawerBtn, creditsEl, hold, leaveBtn);
    // ORRERY Surface 1 (F8): the drawer key is labelled — an 18px mystery glyph fails first
    // sight. This sits OUTSIDE the drawerBtn slice the drawers test reads (that slice ends at
    // the crestRight.append line above), and the label is aria-hidden: the button's aria-label
    // already names it for assistive tech.
    const drawerLabel = document.createElement('span');
    drawerLabel.className = 'aw-drawer-label';
    drawerLabel.setAttribute('aria-hidden', 'true');
    drawerLabel.textContent = 'Log';
    drawerBtn.appendChild(drawerLabel);

    const guideToggle = document.createElement('button');
    guideToggle.type = 'button';
    guideToggle.className = drawerBtn.className;
    guideToggle.textContent = 'Guide';
    guideToggle.setAttribute('aria-label', 'Toggle mining guidance');
    // F6's rule for the crest: advice needs a session to teach, so the toggle stands down with
    // the hold scale and the yield on a sessionless screen instead of toggling nothing.
    guideToggle.hidden = true;
    crestRight.prepend(guideToggle);
    crest.append(nameEl, claimChip, assayChip, industryChip, alertEl, crestRight);
    wrap.appendChild(crest);

    // ---------- the board (law §4): sovereign stage + rig cluster ----------
    const stage = document.createElement('div');
    stage.className = 'aw-stage';
    // The landing card. Setting the rover down takes a few seconds (the rig and the rock face are
    // real models being loaded), and that used to be a black screen with one line in the bar. The
    // wait now shows what the pilot is about to need: which rock this is, what is in it and how
    // deep, and the job they came here to do.
    const landingEl = document.createElement('div');
    landingEl.className = 'aw-landing';
    landingEl.hidden = true;
    landingEl.setAttribute('aria-hidden', 'true');
    const landingName = document.createElement('div'); landingName.className = 'aw-landing__name';
    const landingKind = document.createElement('div'); landingKind.className = 'aw-landing__kind';
    const landingAssay = document.createElement('div'); landingAssay.className = 'aw-landing__assay';
    const landingJob = document.createElement('div'); landingJob.className = 'aw-landing__job';
    const landingStage = document.createElement('div'); landingStage.className = 'aw-landing__stage';
    landingEl.append(landingName, landingKind, landingAssay, landingJob, landingStage);
    let landingFor = null;
    // The works contract being worked from inside a rock, if there is one: a rover or building
    // job posted for this sector. The flight HUD is not on screen in here, so the board carries it.
    const worksJobTitles = new Map(); // mission id -> title, kept for the line said when it pays
    function activeWorksJob() {
      const job = (state.missions?.active || []).find((m) => m && m.status === 'active' && m.params?.works
        && m.destSectorId === state.world?.currentSectorId
        && ['cut', 'blast', 'install', 'installSet'].includes(m.params.works.goal?.kind)) || null;
      if (job) worksJobTitles.set(job.id, job.title);
      return job;
    }
    function showLanding(stageText) {
      const d = state.drill;
      const id = d ? d.asteroidId : state.ui?.pendingDrillAsteroidId;
      if (id == null) { hideLanding(); return; }
      if (landingFor !== id) {
        landingFor = id;
        const rock = state.entities && state.entities.get ? state.entities.get(id) : null;
        const family = ROCK_GEOLOGY[resolveBoreFamily(rock && rock.data)];
        landingName.textContent = rockName(id);
        landingKind.textContent = family ? family.label : 'Asteroid';
        landingAssay.textContent = (rock && rockAssayLine(rock, state, (oreId) => commodityDisplayName(oreId))) || '';
        const job = activeWorksJob();
        landingJob.textContent = job ? `${job.title}: ${worksObjectiveLine(job)}` : '';
        landingJob.hidden = !job;
      }
      landingStage.textContent = stageText;
      landingEl.hidden = false;
    }
    function hideLanding() {
      if (landingEl.hidden) return;
      landingEl.hidden = true;
      landingFor = null;
    }
    const canvas = document.createElement('canvas');
    canvas.className = 'ast-canvas';
    canvas.tabIndex = 0;
    canvas.setAttribute('role', 'img');
    canvas.setAttribute('aria-label',
      `Asteroid cross-section. Hold ${controlMap.movementLabel} to drive or bore. Press ${BINDINGS.drill.label} for build mode, ${controlMap.scanLabel} to inspect ahead.`);
    stage.appendChild(canvas);

    const rig = document.createElement('div');
    // ORRERY Surface 1 (F5): the rig is an instrument on glass, not a bench plate — one Arc
    // Gauge per reading (track + ghost delta + bloom head), bone at rest, red only for threat.
    // The fh-plate markers stay so the markup still names the hardware family; the paint is the
    // instrument's own.
    rig.className = 'aw-rig fh-plate fh-plate--sunk';
    rig.setAttribute('aria-label', 'Rig instruments');
    function arcEl(tag, cls, attrs) {
      const el = document.createElementNS(SVG_NS, tag);
      el.setAttribute('class', cls);
      for (const k of Object.keys(attrs || {})) el.setAttribute(k, attrs[k]);
      return el;
    }
    function buildGauge(kind, label) {
      const row = document.createElement('div');
      row.className = `aw-gauge aw-gauge-${kind}`;
      const lbl = document.createElement('span');
      lbl.className = 'aw-gauge-label';
      lbl.textContent = label;
      const track = document.createElement('div');
      track.className = 'aw-gauge-track';
      const svg = document.createElementNS(SVG_NS, 'svg');
      svg.setAttribute('class', 'aw-arc');
      svg.setAttribute('viewBox', '0 0 120 66');
      svg.setAttribute('aria-hidden', 'true');
      svg.setAttribute('focusable', 'false');
      const d = `M ${ARC_CX - ARC_R} ${ARC_CY} A ${ARC_R} ${ARC_R} 0 0 1 ${ARC_CX + ARC_R} ${ARC_CY}`;
      const dash = { 'stroke-dasharray': ARC_LEN.toFixed(2), 'stroke-dashoffset': ARC_LEN.toFixed(2) };
      svg.appendChild(arcEl('path', 'aw-arc-trackbloom', { d }));
      svg.appendChild(arcEl('path', 'aw-arc-track', { d }));
      for (const p of [0, 0.25, 0.5, 0.75, 1]) {
        const a = Math.PI * p;
        const x1 = ARC_CX - 47 * Math.cos(a);
        const y1 = ARC_CY - 47 * Math.sin(a);
        const x2 = ARC_CX - 51.5 * Math.cos(a);
        const y2 = ARC_CY - 51.5 * Math.sin(a);
        svg.appendChild(arcEl('line', 'aw-arc-tick', {
          x1: x1.toFixed(1), y1: y1.toFixed(1), x2: x2.toFixed(1), y2: y2.toFixed(1),
        }));
      }
      const ghost = arcEl('path', 'aw-arc-ghost', { d, ...dash });
      const value = arcEl('path', 'aw-arc-value', { d, ...dash });
      const p0 = arcPoint(0);
      const headBloom = arcEl('circle', 'aw-arc-headbloom', { cx: p0.x.toFixed(1), cy: p0.y.toFixed(1) });
      const head = arcEl('circle', 'aw-arc-head', { cx: p0.x.toFixed(1), cy: p0.y.toFixed(1) });
      svg.append(ghost, value, headBloom, head);
      track.appendChild(svg);
      const val = document.createElement('span');
      val.className = 'aw-gauge-val';
      val.textContent = '0%';
      row.append(lbl, track, val);
      rig.appendChild(row);
      return { arc: svg, value, ghost, head, headBloom, val };
    }
    const heat = buildGauge('heat', 'Heat');
    const charge = buildGauge('charge', 'Charge');
    hudEls.tempArc = heat;
    hudEls.temp = heat.val;
    hudEls.energyArc = charge;
    hudEls.energy = charge.val;
    stage.appendChild(rig);

    // The last transitional container is gone with PQ-130.09 — the build palette below is a real
    // object mounted onto the stage the moment it is earned, or it is not in the DOM at all.

    // ---------- §6.4 cursor lens: the only readout that ever names a cell ----------
    // Mounted on the stage (a positioned element) so the card places in stage coordinates and a
    // transformed screen stack cannot shift it. It is pointer-transparent by stylesheet.
    const lens = createCursorLens(stage);

    const srStatus = document.createElement('div');
    srStatus.className = 'ast-sr-status';
    srStatus.setAttribute('role', 'status');
    srStatus.setAttribute('aria-live', 'polite');
    srStatus.setAttribute('aria-atomic', 'true');
    stage.appendChild(srStatus);
    stage.appendChild(landingEl);
    wrap.appendChild(stage);
    rootEl.appendChild(wrap);

    function announce(text) {
      srStatus.textContent = '';
      requestUiFrame(() => { srStatus.textContent = text; });
    }

    // ---------- session + render state ----------
    let renderer3d = null;         // created lazily on first session (owns the WebGL context)
    const boardPublication = createPublishedDrillBoardGate({
      readDrill: () => state.drill,
      readEntity: id => state.entities?.get?.(id),
      isOpen: () => screen._active,
      begin() {
        ensureRenderer3d();
        renderer3d.begin({ motionReduce, flashReduce: !!state.settings?.accessibility?.flashReduce });
        projDirty = true;
        refreshProjection();
        seedLedgerFromSite();
        // begin() resets to work zoom; an existing factory opens at its site scale.
        armSiteZoom();
        const allowed = paletteSettleAllowed;
        paletteSettleAllowed = false;
        try { updateHud(); } finally { paletteSettleAllowed = allowed; }
        if ((state.drill?.tilesCleared || 0) <= 1) {
          announce('Rig tethered to the surface winch — hold a direction to drive, keep holding to bore through rock.');
        }
      },
    });
    const boardReady = () => boardPublication.ready()
      && (!renderer3d?.readiness || renderer3d.readiness().ready);
    let rafId = 0;
    let last = 0;
    let hudElapsed = 0;
    let inspElapsed = 0;           // seconds since the lens last rebuilt (handlers force it to 10)
    let hover = null;              // { col, row }
    let inspectFacing = false;
    let guidedRun = null;
    // ---- cursor lens state (law §6.4) ----
    let lensPointer = null;        // { x, y } client coords of the live pointer, null if keyboard
    let lensDelay = -1;            // seconds left before the card may appear; < 0 = disarmed
    let lensDirty = true;          // the subject changed, rebuild the model on the next tick
    let currentSiteId = null;
    let projection = null;
    let projDirty = true;
    let workbenchPending = false;
    let workbenchQueuedDt = 0;
    let workbenchSiteId = null;
    // Cheap identity probe for the projection cache: overlay arrays are replaced on paint, and
    // deserialize replaces the site object. Comparing references is free; rebuilding is not.
    // lastMachineCount catches in-place splices (removeMachine mutates the array, identity does not).
    let lastProjSite = null;
    let lastPowerOv = null;
    let lastLaneOv = null;
    let lastMachineCount = 0;
    // ---- §6.6 drawer state (declared with the rest of the session state so no handler can
    // ---- reach it in its temporal dead zone) ----
    let drawerTab = null;             // null = closed; otherwise one of DRAWER_TABS
    let drawerElapsed = 0;            // seconds since the open drawer last refreshed
    let drawerCloseTimer = 0;         // the 200ms ease-out that then sets display:none
    let drawerDismissedClick = false; // a board click that was spent dismissing a drawer
    let siteZoomHold = false;         // §9: opened at site zoom, waiting for the first input
    let motionReduce = prefersReducedMotion({
      motionReduce: !!(state.settings && state.settings.video && state.settings.video.motionReduce),
    });
    const hudCache = {};
    const unsubs = [];

    const asteroidId = () => (state.drill ? state.drill.asteroidId : null);
    const site = () => (currentSiteId && siteSys ? siteSys.getSite(currentSiteId) : null);

    // The worker owns the paused workbench clock. Serialize its bounded local-dt RPCs and carry
    // elapsed screen time forward while one reply is in flight; this preserves the old in-process
    // cadence without posting one worker command per rendered frame.
    function pumpWorkbench(dt = 0) {
      if (!screen._active) {
        workbenchQueuedDt = 0;
        return;
      }
      if (Number.isFinite(dt) && dt > 0) workbenchQueuedDt = Math.min(0.25, workbenchQueuedDt + dt);
      if (!siteSys?.tickWorkbench || !currentSiteId) {
        workbenchQueuedDt = 0;
        workbenchSiteId = currentSiteId;
        return;
      }
      if (workbenchSiteId !== currentSiteId) {
        workbenchSiteId = currentSiteId;
        workbenchQueuedDt = 0;
        return;
      }
      if (workbenchPending || workbenchQueuedDt <= 0) return;
      const siteId = currentSiteId;
      const localDt = workbenchQueuedDt;
      workbenchQueuedDt = 0;
      workbenchPending = true;
      const token = sessionGate.current();
      let request;
      try {
        request = siteSys.tickWorkbench(localDt, siteId);
      } catch (_) {
        // A synchronous facade failure is still a settled attempt. Leaving the pending bit set
        // here would stall every later workbench tick in this session.
        if (sessionGate.accepts(token)) workbenchPending = false;
        return;
      }
      settleSiteMutation(request, (result) => {
        workbenchPending = false;
        if (mutationSucceeded(result)) projDirty = true;
        if (sessionGate.accepts(token)
            && currentSiteId === siteId && workbenchQueuedDt > 0) pumpWorkbench();
        return result;
      }, token);
    }

    function refreshProjection() {
      if (!siteSys) {
        projection = null;
        lastProjSite = null;
        lastPowerOv = null;
        lastLaneOv = null;
        lastMachineCount = 0;
        projDirty = false;
        return;
      }
      const s = siteSys.siteForAsteroid(asteroidId());
      currentSiteId = s ? s.id : null;
      projection = currentSiteId ? siteSys.projection(currentSiteId) : null;
      lastProjSite = s || null;
      lastPowerOv = s && s.overlays ? s.overlays.power : null;
      lastLaneOv = s && s.overlays ? s.overlays.lane : null;
      lastMachineCount = s && s.machines ? s.machines.length : 0;
      projDirty = false;
      hudEls.industry.style.display = projection ? '' : 'none';
      // The grade for how well the rock is dug rides the header, so wasting a contact or
      // packing one back shows at once, here, and not only on the belt view afterwards.
      hudEls.industry.textContent = industryChipText(projection);
    }

    // Consume projDirty first (a tick can mutate rates/progress without replacing identity),
    // then the identity/length probe. projection() allocates — never call it unless one of these trips.
    function refreshProjectionIfIdentityShifted() {
      if (projDirty) {
        refreshProjection();
        return;
      }
      const s = site();
      const power = s && s.overlays ? s.overlays.power : null;
      const lane = s && s.overlays ? s.overlays.lane : null;
      const machineCount = s && s.machines ? s.machines.length : 0;
      if (s !== lastProjSite || power !== lastPowerOv || lane !== lastLaneOv
          || machineCount !== lastMachineCount) {
        refreshProjection();
      }
    }

    // ---------- controller + palette ----------
    const controller = createAsteroidController({
      drillSys,
      getDrillState: () => state.drill,
      controlMap,
      hooks: {
        onModeChanged(mode) {
          disarmReturn();
          if (mode !== MODES.BUILD) guidedRun = null;
          wrap.dataset.mode = mode === MODES.BUILD ? 'build' : 'drive';
          palette.setBuildActive(mode === MODES.BUILD);
          inspElapsed = 10;
          // Law §6.4: instant in build mode, 150ms of hover in drive. Leaving build closes the
          // card — the next hover re-earns it.
          if (mode === MODES.BUILD) armLens(0);
          else hideLens();
          announce(mode === MODES.BUILD
            ? 'Build mode. Arrows move the cursor, Enter places, X dismantles, Q and E cycle structures.'
            : 'Drive mode.');
        },
        onCursorMoved(cursor) {
          disarmReturn();
          // Publish the build cursor the same way data-mode is published: the cell the player is
          // aiming at is public truth, and it is the only way a headless check can measure the
          // §11.7 cadence (one press = one cell) on the build cursor rather than just the rig.
          wrap.dataset.cursor = `${cursor.col},${cursor.row}`;
          inspElapsed = 10;
          lensDirty = true;
          // A keyboard-driven cursor has no pointer to hang the card on: anchor it to the cell.
          lensPointer = null;
          armLens(0);
        },
        onDriveStep() {
          clearBanner('starter-bay');
          if (inspectFacing) hideLens();
        },
        onScan() {
          pulseSurvey();
          if (drawerTab !== null || !state.drill?.avatar) return;
          inspectFacing = true;
          lensPointer = null;
          armLens(0);
          const model = lensModel();
          if (model) announce([model.name, model.numerals, ...model.chips.map(chip => chip.text), model.body]
            .filter(Boolean).join('. '));
        },
        // The demolition verb's two presses: arm the charge, then set it once the board has
        // bracketed the whole cut. Refusals already speak through drill:warn.
        onCharge() {
          const d = state.drill;
          if (!d || !d.active) return;
          if (d.chargeArmed) drillSys.plantCharge();
          else if (drillSys.armCharge && drillSys.armCharge()) {
            const pv = drillSys.chargePreview && drillSys.chargePreview();
            announce(chargeQuoteText(pv)
              || 'Bore charge armed — face the cut, then R again to set it. Esc backs off.');
          }
          inspElapsed = 10;
          lensDirty = true;
        },
        onChargeCancel() {
          if (drillSys.disarmCharge && drillSys.disarmCharge()) announce('Bore charge put away.');
        },
        onChargePayload() {
          const next = drillSys.cycleChargePayload && drillSys.cycleChargePayload();
          if (next) {
            const p = drillSys.chargePreview ? drillSys.chargePreview() : null;
            announce(p && p.payloadLabel ? `${p.payloadLabel} on the rack — Q walks it again.` : 'Payload swapped.');
          }
          inspElapsed = 10;
          lensDirty = true;
        },
        onPlace: (cursor) => commitPlacement(cursor),
        onRemove: (cursor) => commitRemoval(cursor),
        onCyclePalette: (dir) => palette.cycle(dir),
        // Answers false when no key owns that index — before the first Core there is no palette,
        // so the digit is left to whatever else on the page wants it.
        onSelectPalette: (i) => palette.select(i),
      },
    });

    const palette = createBuildPalette(stage, {
      onPlan: () => controller.cancel(),
      getPlanContext: () => ({ machines: site()?.machines || [], cargo: state.player?.cargo?.items || {} }),
      onSelect(item) {
        disarmReturn();
        if (guidedRun && item?.id !== guidedRun.kind) guidedRun = null;
        inspElapsed = 10;
        lensDirty = true;
      },
      // A pressed key is an intent to build — arm BUILD from DRIVE (law §6.7).
      onUserSelect() {
        if (controller.state.mode !== MODES.BUILD) controller.setMode(MODES.BUILD);
      },
      motionReduce,
    });

    // ---------- ORRERY Surface 1 (F1/F2): the staged rock + the one verb ----------
    //
    // With no claim the screen is a place, not a null pointer: the unclaimed cross-section stages
    // dimly behind the one Lamp Key. The key is NOT an .aw-build-key — the earned palette owns
    // that class and the theater check demands its absence before a Core. Once a site exists the
    // layer hides; with a live session the 3D board is the rock, so only the dim staging canvas
    // stands down and the key stays until the claim lands.
    const emptyLayer = document.createElement('div');
    emptyLayer.className = 'aw-empty';
    const emptyRock = document.createElement('canvas');
    emptyRock.className = 'aw-empty-rock';
    emptyRock.setAttribute('aria-hidden', 'true');
    const stakeBtn = document.createElement('button');
    stakeBtn.type = 'button';
    stakeBtn.className = 'aw-stake-key';
    stakeBtn.textContent = 'Stake claim';
    stakeBtn.setAttribute('aria-label', 'Stake claim: open build mode to place the Line Core');
    emptyLayer.append(emptyRock, stakeBtn);
    stage.appendChild(emptyLayer);

    function paintEmptyRock() {
      const w = Math.max(2, Math.round(stage.clientWidth || 1280));
      const h = Math.max(2, Math.round(stage.clientHeight || 720));
      const dpr = Math.min(2, (typeof window !== 'undefined' && window.devicePixelRatio) || 1);
      emptyRock.width = Math.round(w * dpr);
      emptyRock.height = Math.round(h * dpr);
      const g = emptyRock.getContext('2d');
      if (!g) return;
      const cache = createStrataCache({ cols: COLS, rows: ROWS, isSurveyed: () => true, drillTier: () => 99 });
      cache.buildAll(generateDrillField(EMPTY_ROCK_SEED));
      const src = cache.canvas;
      const want = (w * dpr) / (h * dpr);
      const have = src.width / src.height;
      let sw; let sh; let sx; let sy;
      if (have > want) {
        sh = src.height; sw = sh * want; sx = (src.width - sw) / 2; sy = 0;
      } else {
        sw = src.width; sh = sw / want; sx = 0; sy = (src.height - sh) * 0.35;
      }
      g.drawImage(src, sx, sy, sw, sh, 0, 0, emptyRock.width, emptyRock.height);
      // Staged, not blank — but readable: the flat wash sits over the vignette (.aw-empty::after),
      // so the two stacked dims kept the honest cross-section under black. 0.45 keeps the
      // "dimly behind the one Lamp Key" staging while the strata and ore specks still read.
      g.fillStyle = 'rgba(5, 7, 10, 0.45)';
      g.fillRect(0, 0, emptyRock.width, emptyRock.height);
    }
    paintEmptyRock();
    const onEmptyResize = () => {
      if (!emptyLayer.hidden && !state.drill && stage.clientWidth > 0 && stage.clientHeight > 0) paintEmptyRock();
    };
    window.addEventListener('resize', onEmptyResize);

    function syncEmptyState(unclaimed) {
      const session = !!state.drill;
      if (hudCache.emptyUnclaimed === unclaimed && hudCache.emptySession === session) return;
      hudCache.emptyUnclaimed = unclaimed;
      hudCache.emptySession = session;
      // A live mine teaches the first action at the edge of the board. The large central
      // Stake key belongs only to the empty preview; it used to obscure a new player's rig.
      emptyLayer.hidden = !unclaimed || session;
      emptyRock.style.display = session ? 'none' : '';
    }

    stakeBtn.addEventListener('click', () => {
      if (controller.state.mode !== MODES.BUILD) controller.setMode(MODES.BUILD);
      announce('Build mode. Place the Massline Core to stake this rock.');
      canvas.focus({ preventScroll: true });
    });

    const guide = document.createElement('section');
    guide.className = 'aw-guide';
    guide.setAttribute('aria-label', 'Next mining step');
    const guideTitle = document.createElement('h2');
    const guideDetail = document.createElement('p');
    const guideAction = document.createElement('button');
    guideAction.type = 'button';
    guideAction.className = 'aw-verb-btn';
    guide.append(guideTitle, guideDetail, guideAction);
    // Cold screens carry no advice: updateGuide() only runs on a live session's HUD tick, so
    // without this the section mounts as an empty dark card on the staged rock (the bench's
    // asteroid-works still showed exactly that box). startSession() -> updateHud() re-opens it
    // the moment there is a step to teach.
    guide.hidden = true;
    stage.appendChild(guide);
    let guideDismissed = state.settings?.gameplay?.tutorialHints === false;
    let guideStep = null;
    let guideSignature = '';
    let entryFailure = null;
    let endRequested = false;
    guideToggle.addEventListener('click', () => {
      controller.cancel();
      guideDismissed = !guideDismissed;
      if (guideDismissed) guidedRun = null;
      updateGuide();
    });
    guideAction.addEventListener('click', () => {
      if (!guideStep || !boardReady()) return;
      controller.cancel();
      if (guideStep.action === 'site' || guideStep.action === 'help') {
        const { action, selection } = guideStep;
        openDrawer(action);
        if (action === 'site' && selection?.section) focusSiteGuide(selection);
      } else if (guideStep.action === 'plan') {
        controller.setMode(MODES.BUILD);
        palette.openPlan(guideStep.selection);
      } else if (guideStep.action === 'factory-bay') {
        const { selection: defId, kit } = guideStep;
        if (projDirty) refreshProjection();
        const seat = findFactoryBay({ drill: state.drill, projection, defId,
          canInstall: request => siteSys?.canInstall(request) });
        controller.setMode(MODES.BUILD);
        if (seat) {
          clearBanner('factory-bay');
          syncPalette();
          palette.selectId(defId);
          aimAtCell(seat);
          canvas.focus({ preventScroll: true });
        } else {
          showBanner('factory-bay', 'Find a hollow bay by a powered lane and check the materials list.');
          palette.openPlan(kit);
        }
      } else if (guideStep.action === 'route') {
        armFactoryRoute(guideStep.route);
      } else if (guideStep.action === 'clear-route') {
        guidedRun = null;
        updateGuide();
        canvas.focus({ preventScroll: true });
      } else if (guideStep.action === 'build') {
        const selection = guideStep.selection;
        const starter = selection === CORE_ID || (selection === 'sm_extractor' && guideStep.id === 'extractor');
        const bay = starter && findStarterBay({ drill: state.drill, site: site(), defId: selection,
          canInstall: (request) => siteSys?.canInstall(request) });
        if (starter && !bay) {
          const text = selection === CORE_ID
            ? 'Cut a side bay off the shaft.'
            : 'Cut a bay beside the Core.';
          showBanner('starter-bay', text);
          announce(text);
          return;
        }
        clearBanner('starter-bay');
        controller.setMode(MODES.BUILD);
        syncPalette();
        palette.selectId(selection);
        if (bay) aimAtCell(bay);
        canvas.focus({ preventScroll: true });
      } else if (guideStep.action === 'scan') {
        pulseSurvey();
        canvas.focus({ preventScroll: true });
      } else if (guideStep.action === 'leave') exit();
    });

    function aimAtCell({ col, row }) {
      const seat = cellRect(col, row);
      const bounds = canvas.getBoundingClientRect();
      if (seat && (seat.left < bounds.left || seat.top < bounds.top
          || seat.right > bounds.right || seat.bottom > bounds.bottom)) {
        releaseSiteZoom(false);
        renderer3d?.setZoomRegister('site');
      }
      const cursor = controller.state.cursor;
      controller.moveCursor(col - cursor.col, row - cursor.row);
    }

    function armFactoryRoute(route) {
      if (projDirty) refreshProjection();
      const cells = findFactoryRoute(state.drill?.field, projection, route);
      if (!cells.length) {
        const text = 'Cut a hollow corridor to connect these machines.';
        showBanner('factory-route', text);
        announce(text);
        return;
      }
      clearBanner('factory-route');
      controller.setMode(MODES.BUILD);
      syncPalette();
      palette.selectId(route.kind);
      if (palette.selected?.id !== route.kind) return;
      guidedRun = { kind: route.kind, cells };
      aimAtCell(cells[0]);
      updateGuide();
      canvas.focus({ preventScroll: true });
    }

    function recordRouteCell(run, kind, { col, row }, advance) {
      if (!run || guidedRun !== run || run.kind !== kind) return;
      const cells = guidedRun.cells.filter(cell => cell.col !== col || cell.row !== row);
      if (cells.length === guidedRun.cells.length) return;
      if (cells.length) {
        guidedRun.cells = cells;
        if (advance && controller.state.cursor.col === col && controller.state.cursor.row === row) aimAtCell(cells[0]);
      } else {
        guidedRun = null;
        const text = kind === 'power' ? 'Power cable laid.' : 'Material lane laid.';
        showBanner('factory-route', text, 'good');
        announce(text);
      }
    }

    function updateGuide() {
      guideToggle.setAttribute('aria-expanded', String(!guideDismissed));
      guide.hidden = guideDismissed || !boardReady() || drawerTab !== null;
      if (guide.hidden) return;
      if (guidedRun) {
        const n = guidedRun.cells.length;
        guideStep = { id: 'lay-route', title: guidedRun.kind === 'power' ? 'Lay the power cable' : 'Lay the material lane',
          detail: `${n} ${pluralWord(n, 'cell')} left. Press Enter to lay each highlighted cell, or paint the route with the pointer.`,
          action: 'clear-route', label: 'Clear route preview' };
      } else {
        const s = site();
        const missing = shortfallMap(s, [CORE_ID, 'sm_extractor']);
        guideStep = miningNextStep({ drill: state.drill, site: s, projection,
          cargo: state.player.cargo, coreMissing: missing[CORE_ID] || {},
          extractorMissing: missing.sm_extractor || {},
          build: controller.state.mode === MODES.BUILD,
          movementLabel: controlMap.movementLabel, scanLabel: controlMap.scanLabel,
          firstTunnel: firstTunnelControl(state.drill, controlMap, drillSys.getDrillTier?.() ?? 1) });
        // A job being worked here leads the card: its one objective line with the live count and
        // the state of each bonus (cells opened, gas breached). A rover job keeps Survey as its
        // one action, because finding the seam before cutting toward it IS the light dig. A
        // building job keeps the ordinary next building step underneath its own line.
        const job = activeWorksJob();
        const resting = state.drill && (state.drill.overheated || state.drill.energyDepleted);
        if (job && !resting) {
          const line = worksObjectiveLine(job);
          const kind = job.params.works.goal.kind;
          if (kind === 'cut' || kind === 'blast') {
            guideStep = { id: 'job', title: job.title,
              detail: kind === 'cut'
                ? `${line}. ${controlMap.scanLabel === 'UNBOUND' ? 'Survey' : `Press ${controlMap.scanLabel}`} to see where the seam runs before you cut toward it.`
                : `${line}. Press R to arm a charge, then step out of the pattern.`,
              action: kind === 'cut' ? 'scan' : null, label: kind === 'cut' ? 'Survey' : null };
          } else if (guideStep) {
            guideStep = { ...guideStep, id: `job-${guideStep.id}`, title: job.title, detail: `${line}. ${guideStep.detail}` };
          }
        }
      }
      if (!guideStep) { guide.hidden = true; return; }
      const signature = JSON.stringify(guideStep);
      if (guideSignature === signature) return;
      guideSignature = signature;
      guide.dataset.step = guideStep.id;
      guideTitle.textContent = guideStep.title;
      guideDetail.textContent = guideStep.detail;
      guideAction.textContent = guideStep.label || '';
      guideAction.hidden = !guideStep.action;
    }

    // ---------- §6.3 the earned palette: what exists, and what it costs ----------
    //
    // EXISTENCE, in two tiers:
    //   • the palette itself — only once this rock carries a Massline Core. Before that a rock has
    //     exactly one legal build, so BUILD arms it implicitly (palette.selected answers the Core
    //     while unmounted) and no chrome is spent on a choice that does not exist.
    //   • each key — a machine gets a key when it could be installed on this rock at all. A unique
    //     machine that already stands here is ABSENT, not disabled: law §6.3 bans the gray
    //     placeholder. Cable/Lane are meaningful once a Core exists; Dismantle once anything does.
    //     (`data/sites.js` carries no research/tier gate today; when one lands it filters here.)
    function coreOwned(s) {
      return !!(s && (s.machines.some((m) => m.defId === CORE_ID) || s.anchored));
    }

    /**
     * What `def.cost` cannot be paid from right now. The owner already answers this exactly —
     * eligible lane stores first, then the ship hold — so the palette asks it rather than
     * re-deriving an economy rule in the UI. `canInstall` is the public fallback, but it reports
     * materials only after the seat itself passes, which is why the private read is preferred:
     * a key's affordability must not depend on where the cursor happens to be sitting.
     */
    function shortfallMap(s, present) {
      const out = {};
      if (!siteSys) return out;
      const cur = controller.state.cursor;
      const canReadStores = typeof siteSys._missingMaterials === 'function'
        && typeof siteSys._fundingStoresFor === 'function';
      const stores = canReadStores ? siteSys._fundingStoresFor(s, cur.col, cur.row) : null;
      for (const id of present) {
        const item = PALETTE_ITEMS.find((it) => it.id === id);
        if (!item || !item.cost || (item.kind !== 'machine' && item.kind !== 'fill')) continue;
        if (canReadStores) {
          const miss = siteSys._missingMaterials(s, item.cost, stores);
          if (Object.keys(miss).length) out[id] = miss;
          continue;
        }
        if (item.kind !== 'machine') continue;
        const check = siteSys.canInstall({
          asteroidId: asteroidId(), defId: id, col: cur.col, row: cur.row,
        });
        if (check && check.reason === 'materials') out[id] = check.missing || {};
      }
      return out;
    }

    let paletteSettleAllowed = false; // a cold session start must not replay the §9 birth beat
    function syncPalette() {
      // Resolve the owner first, exactly as lensModel() does. Callers happen to refresh before
      // this today; a palette that only tells the truth when someone else refreshed first is one
      // reordering away from showing a stale row.
      if (projDirty) refreshProjection();
      const s = site();
      if (!coreOwned(s)) {
        palette.unmount({ keepPlanner: true });
        palette.setBuildActive(controller.state.mode === MODES.BUILD);
        return;
      }
      const present = [];
      for (const item of PALETTE_ITEMS) {
        if (item.kind === 'machine') {
          if (item.unique && s.machines.some((m) => m.defId === item.id)) continue;
          present.push(item.id);
        } else if (item.kind === 'overlay' || item.kind === 'fill') {
          present.push(item.id); // cable, lane and packed fill: claim work, from the first Core on
        } else if (s.machines.length) {
          present.push(item.id); // dismantle, once there is something to take apart
        }
      }
      // A machine kind a Building skill has not opened yet stays on the row, greyed, with the line
      // that names the skill (never hidden).
      const locked = {};
      for (const id of present) { const lock = builderMachineLock(state, id); if (lock) locked[id] = lock.line; }
      palette.sync({ present, shortfall: shortfallMap(s, present), locked, settle: paletteSettleAllowed });
      palette.setBuildActive(controller.state.mode === MODES.BUILD);
    }

    // The old context bay carried four operator affordances as buttons inside its cards — export
    // Hold/Ship per good, the courier pod target, a machine's recipe/mode switch, and rover bulk
    // transfer. All four went unreachable in .01 (the transitional container is
    // `display:none !important`, so no click ever landed on them) and the bay itself is deleted by
    // law §10. Their owner APIs are untouched — siteSys.setExportFlag / setPodTarget /
    // setMachineMode / transferGoods — and the §6.6 `Site` drawer (.07/.10) is where they re-bind.
    // The lens is hover-only and never hosts a control.

    // ---------- lens plumbing (law §6.4) ----------
    function armLens(delayS) {
      // Law §6.6: a drawer owns the bottom of the glass while it is open, and the lens stands
      // down rather than stacking a second card over the sheet.
      if (drawerTab !== null) return;
      lensDelay = Math.max(0, delayS);
      lensDirty = true;
    }

    function hideLens() {
      lensDelay = -1;
      inspectFacing = false;
      lens.hide();
    }

    // The subject cell's box in client space, straight off the renderer's own projection. The lens
    // treats it as a keep-out so the card can never sit on the cell it is naming — at work zoom a
    // cell is 120px wide, so a bare +18/+18 from a cursor in its middle lands right on top of it.
    function cellRect(col, row) {
      const hook = canvas.__ast3d;
      if (!hook || typeof hook.projectCell !== 'function') return null;
      const corners = hook.projectCell(col, row);
      if (!corners || !corners.length) return null;
      const r = canvas.getBoundingClientRect();
      const xs = corners.map((q) => q.x);
      const ys = corners.map((q) => q.y);
      return {
        left: r.left + Math.min(...xs), right: r.left + Math.max(...xs),
        top: r.top + Math.min(...ys), bottom: r.top + Math.max(...ys),
      };
    }

    // Where the card hangs: the pointer when there is one, otherwise the keyboard-driven build
    // cursor's own cell corner.
    function lensAnchor(subject) {
      if (lensPointer) return lensPointer;
      if (!subject) return null;
      return { x: subject.right, y: subject.bottom };
    }

    function inspectionCursor() {
      if (controller.state.mode === MODES.BUILD) return controller.state.cursor;
      const avatar = state.drill?.avatar;
      return inspectFacing && avatar ? drillFacingCell(avatar) : hover;
    }

    function lensSubject() {
      const cursor = inspectionCursor();
      return cursor ? cellRect(cursor.col, cursor.row) : null;
    }

    // A10 spill confirmation. The system REFUSES to clear a lane cell whose removal would spill
    // network stock; the first attempt announces the exact amount and ARMS the cell, and a second
    // clear on the same cell confirms the loss (the deterministic receipt lands in the site
    // ledger via site:laneSpilled). Arming resets on any other action.
    let armedSpill = null; // { kind, idx }
    let armedReturn = null;
    function disarmReturn() {
      if (armedReturn === null) return;
      armedReturn = null;
      clearBanner('return-tunnel');
    }

    function attemptOverlayChange(kind, cursor, on) {
      const idx = tileIndex(cursor.col, cursor.row);
      const confirmed = !on && armedSpill && armedSpill.kind === kind && armedSpill.idx === idx;
      return settleSiteMutation(siteSys.setOverlay(currentSiteId, kind, cursor.col, cursor.row, on,
        confirmed ? { confirmSpill: true } : undefined), (res) => {
        if (!res.ok && res.reason === 'would-spill') {
          armedSpill = { kind, idx };
          announce(res.warning || spillConfirmWarning(res.spill, 'lane'));
          return res;
        }
        armedSpill = null;
        return res;
      });
    }

    function commitPlacement(cursor) {
      if (!boardReady()) return;
      const item = palette.selected;
      const astId = asteroidId();
      if (!item || astId == null) return;
      if (item.kind === 'overlay') {
        if (!siteSys) return;
        if (!currentSiteId) {
          announce('Paint follows machines — install the first machine to open the claim.');
          return;
        }
        const cell = { col: cursor.col, row: cursor.row };
        const run = guidedRun;
        const inRun = run?.kind === item.id && run.cells.some(c => c.col === cell.col && c.row === cell.row);
        const on = inRun || !overlaySetFor(item.id).has(tileIndex(cell.col, cell.row));
        const advance = !controller.state.dragPaint;
        return settleSiteMutation(attemptOverlayChange(item.id, cell, on), (res) => {
          if (res.ok) {
            projDirty = true;
            announce(`${item.name} ${on ? 'laid' : 'cleared'} at ${cell.col},${cell.row}.`
              + (res.spilled > 0 ? ` Spilled ${Math.floor(res.spilled)} units.` : ''));
            if (on) recordRouteCell(run, item.id, cell, advance);
          } else if (res.reason !== 'would-spill') {
            const text = placementReason({ reason: res.reason });
            if (inRun && guidedRun === run) { guidedRun = null; showBanner('factory-route', text); }
            announce(text);
          }
          return res;
        });
      }
      if (item.kind === 'remove') { commitRemoval(cursor); return; }
      if (item.kind === 'fill') return commitFill(cursor, astId);
      if (!siteSys) return;
      armedSpill = null; // any non-overlay action disarms a pending spill confirmation
      const request = { asteroidId: astId, defId: item.id, col: cursor.col, row: cursor.row };
      const placement = siteSys.canInstall({ ...request, preview: true });
      request.source = 'player'; // the Building skill gate reads player installs only
      const seat = `${item.id}:${tileIndex(cursor.col, cursor.row)}`;
      if (placement?.sealsReturn && armedReturn !== seat) {
        armedReturn = seat;
        const warning = 'Seals the return tunnel. Press again to place.';
        showBanner('return-tunnel', warning);
        announce(warning);
        lensDirty = true;
        return;
      }
      disarmReturn();
      return settleSiteMutation(
        siteSys.installMachine(request),
        (res) => {
          if (res.ok) {
            if (renderer3d) renderer3d.notify('install', { col: cursor.col, row: cursor.row });
            projDirty = true;
            announce(`${item.name} installed at ${cursor.col},${cursor.row}.`);
            pushLedgerLine('good', `${item.name} installed at ${cursor.col},${cursor.row}.`);
            // Law §9 first-Core beat: the palette grows on the frame the site grew, not 150ms later
            // on the next HUD tick. A unique machine also drops its own key here.
            refreshProjection();
            syncPalette();
          } else {
            // Law §6.7: placement never fails silently. The key stays armed and the lens ghost card
            // is already showing `Blocked` + the enumerated reason for this exact cell — forcing a
            // rebuild keeps that card honest the instant the refusal happens.
            announce(placementReason(res));
            lensDirty = true;
          }
          inspElapsed = 10;
          return res;
        },
      );
    }

    // Pack one dug cell solid again. Same refuse-then-confirm arming as a machine that would
    // close the way back: the block can be bored again, so it is a warning and never a refusal.
    function commitFill(cursor, astId) {
      if (!siteSys || typeof siteSys.packFill !== 'function') return;
      armedSpill = null;
      const request = { asteroidId: astId, col: cursor.col, row: cursor.row };
      const quote = siteSys.canPackFill({ ...request, preview: true });
      const seat = `fill:${tileIndex(cursor.col, cursor.row)}`;
      if (quote?.ok && quote.sealsReturn && armedReturn !== seat) {
        armedReturn = seat;
        const warning = 'Seals the return tunnel. Press again to pack.';
        showBanner('return-tunnel', warning);
        announce(warning);
        lensDirty = true;
        return;
      }
      disarmReturn();
      return settleSiteMutation(siteSys.packFill(request), (res) => {
        if (res.ok) {
          projDirty = true;
          const line = `Packed fill set at ${cursor.col},${cursor.row}.`;
          announce(line);
          pushLedgerLine('good', line);
          refreshProjection();
          syncPalette();
        } else {
          announce(placementReason(res));
        }
        lensDirty = true;
        inspElapsed = 10;
        return res;
      });
    }

    function commitRemoval(cursor) {
      if (!boardReady()) return;
      disarmReturn();
      if (!siteSys || !currentSiteId) return;
      const s = site();
      const m = s && siteSys.machineAt(s, cursor.col, cursor.row);
      if (m) {
        // Same refuse-then-confirm arming as lane clears: machines conduct, so dismantling one
        // can orphan a loaded store. kind 'machine' keeps the two confirmations distinct.
        const idx = tileIndex(cursor.col, cursor.row);
        const confirmed = armedSpill && armedSpill.kind === 'machine' && armedSpill.idx === idx;
        return settleSiteMutation(siteSys.removeMachine(currentSiteId, m.id,
          confirmed ? { confirmSpill: true } : undefined), (res) => {
          if (!res.ok && res.reason === 'would-spill') {
            armedSpill = { kind: 'machine', idx };
            announce(res.warning || spillConfirmWarning(res.spill, 'machine'));
            return res;
          }
          armedSpill = null;
          announce(res.ok ? `${machineName(m.defId)} dismantled.` : placementReason(res));
          if (res.ok) projDirty = true;
          return res;
        });
      }
      // No machine: clear whichever overlay is present (lane first, then cable).
      for (const kind of ['lane', 'power']) {
        if (overlaySetFor(kind).has(tileIndex(cursor.col, cursor.row))) {
          return settleSiteMutation(attemptOverlayChange(kind, cursor, false), (res) => {
            if (res.ok) {
              announce(`${kind === 'lane' ? 'Material lane' : 'Power cable'} cleared.`
                + (res.spilled > 0 ? ` Spilled ${Math.floor(res.spilled)} units.` : ''));
              projDirty = true;
            }
            return res;
          });
        }
      }
      announce('Nothing to dismantle there.');
    }

    function overlaySetFor(kind) {
      const s = site();
      return new Set(s ? s.overlays[kind] : []);
    }

    const pulseSurvey = () => {
      if (!drillSys || !state.drill) return;
      if (drillSys.pulseScan()) return;
      const remain = Math.max(0, state.drill.scan?.cooldown || 0);
      announce(`Survey recharging. ${Math.ceil(remain)} seconds remaining.`);
    };

    // ---------- pointer input ----------
    // The renderer raycasts the same rock-face plane the cursor chrome draws on, so what the
    // mouse touches is what highlights.
    const canvasCell = (ev) => (renderer3d ? renderer3d.pickCell(ev.clientX, ev.clientY) : null);
    const onMouseMove = (ev) => {
      const cell = canvasCell(ev);
      const changed = inspectFacing || !!cell !== !!hover
        || (cell && hover && (cell.col !== hover.col || cell.row !== hover.row));
      inspectFacing = false;
      hover = cell;
      lensPointer = { x: ev.clientX, y: ev.clientY };
      if (changed) { inspElapsed = 10; lensDirty = true; }
      // Law §6.4: 150ms of hover while driving earns the card; build mode gets it instantly. An
      // already-open card follows the pointer without re-serving the delay.
      if (!cell) hideLens();
      else if (lens.visible) lens.showAt(ev.clientX, ev.clientY, lensSubject());
      else if (lensDelay < 0 || changed) armLens(controller.state.mode === MODES.BUILD ? 0 : LENS_DELAY_S);
      // A live charge follows the pointer when it names a face the boom can reach; the sim
      // validates the cell, so off-reach hovers simply fall back to the auger's own face.
      if (cell && controller.state.mode !== MODES.BUILD
          && state.drill && state.drill.chargeArmed && drillSys.setChargeAim) {
        drillSys.setChargeAim(cell.col, cell.row);
      }
      if (cell && controller.state.mode === MODES.BUILD) {
        if (controller.state.cursor.col !== cell.col || controller.state.cursor.row !== cell.row) disarmReturn();
        controller.state.cursor.col = cell.col;
        controller.state.cursor.row = cell.row;
        if (controller.state.dragPaint && palette.selected.kind === 'overlay' && siteSys && currentSiteId) {
          const kind = palette.selected.id;
          const on = controller.state.dragPaint === 'on';
          const run = guidedRun;
          settleSiteMutation(
            siteSys.setOverlay(currentSiteId, kind, cell.col, cell.row, on),
            (res) => {
              if (res.ok) {
                projDirty = true;
                if (on) recordRouteCell(run, kind, cell, false);
              }
              return res;
            },
          );
        }
      }
    };
    // Pointer off the board — including onto the crest or the rig cluster, which are siblings of
    // the canvas — closes the card (law §6.4: "hides when the pointer is over chrome").
    const onMouseLeave = () => { hover = null; lensPointer = null; hideLens(); };
    const onMouseDown = (ev) => {
      if (!boardReady()) return;
      if (ev.button !== 0) return; // a right-click is onContextMenu's business, not this one's
      // The board click that dismissed a drawer is spent on the dismissal: it must not also
      // place a machine under the sheet the player was still reading.
      if (consumeDrawerDismissal()) return;
      const cell = canvasCell(ev);
      if (!cell) return;
      releaseSiteZoom(true); // law §9: pointer-down on the board is the first work input
      canvas.focus({ preventScroll: true });
      // A click while the charge is armed is the same commitment as the second C press.
      if (state.drill && state.drill.chargeArmed && controller.state.mode !== MODES.BUILD) {
        drillSys.setChargeAim(cell.col, cell.row);
        drillSys.plantCharge();
        ev.preventDefault();
        return;
      }
      if (controller.state.mode !== MODES.BUILD) return;
      controller.state.cursor.col = cell.col;
      controller.state.cursor.row = cell.row;
      if (palette.selected.kind === 'overlay' && currentSiteId) {
        const kind = palette.selected.id;
        const inRun = guidedRun?.kind === kind && guidedRun.cells.some(c => c.col === cell.col && c.row === cell.row);
        const on = inRun || !overlaySetFor(kind).has(tileIndex(cell.col, cell.row));
        controller.state.dragPaint = on ? 'on' : 'off';
      }
      commitPlacement(cell);
      ev.preventDefault();
    };
    const onMouseUp = () => { controller.state.dragPaint = null; };
    const onContextMenu = (ev) => {
      // Same rule for the dismantle button: the gesture that closed a sheet does not also
      // take a machine apart underneath it.
      if (consumeDrawerDismissal()) { ev.preventDefault(); return; }
      if (controller.state.mode !== MODES.BUILD) return;
      const cell = canvasCell(ev);
      if (cell) { commitRemoval(cell); ev.preventDefault(); }
    };
    // Two zoom registers (law §4): wheel or Z snaps work ↔ site with a 180ms eased zoom.
    const onWheel = (ev) => {
      ev.preventDefault();
      hideLens(); // the board is about to move under a card pinned to the old projection
      releaseSiteZoom(false); // the wheel hands the register to the player; do not force work
      if (renderer3d) renderer3d.inputZoom(ev.deltaY);
    };
    const onKeyDown = (event) => {
      // Native controls must remain operable without firing a placement behind them.
      if ((guide.contains(event.target) || event.target === guideToggle)
          && (event.code === 'Enter' || event.code === 'Space')) {
        event.stopImmediatePropagation();
        return;
      }
      if (event.code === 'Tab' && drawerTab !== null && drawer.contains(event.target)) return;
      // ---- law §6.6: the drawers own Tab, and Escape while one is open ----
      // Tab MUST be swallowed. The sheet is the first thing on this screen with real focusable
      // controls, so a live Tab would walk focus off the canvas and hand the next movement key
      // to a button instead of the rig.
      if (event.code === 'Tab') {
        event.preventDefault();
        event.stopImmediatePropagation();
        if (!event.repeat) cycleDrawer(event.shiftKey ? -1 : 1);
        return;
      }
      // Escape changes exactly one layer: with a sheet up it closes the sheet, not the session.
      if (event.code === 'Escape' && drawerTab !== null) {
        event.preventDefault();
        event.stopImmediatePropagation();
        closeDrawer();
        return;
      }
      // Typing into a drawer control is not driving: while focus lives inside the sheet, the
      // rig keys belong to the sheet.
      if (drawerTab !== null && drawer.contains(event.target)) return;
      // While the board loads, rig keys wait — but the mode toggle is UI, not work: B may arm
      // BUILD (the palette's live ring is honest the moment it lights, and every acting verb is
      // still individually gated — commitPlacement/commitRemoval answer boardReady() themselves,
      // and the frame loop cancels held drive keys until the scene is up).
      if (!boardReady() && event.code !== 'Escape' && event.code !== 'KeyB') {
        event.preventDefault();
        event.stopImmediatePropagation();
        return;
      }
      // Law §9: the session opened at site zoom to be read. The first real work input drops it
      // to work zoom; Z hands the register to the player instead, and Escape is an exit.
      if (event.code === 'KeyZ' || event.code === 'Escape') releaseSiteZoom(false);
      else releaseSiteZoom(true);
      // Law §6.4: any DRIVE keypress closes the card. A zoom-register change closes it in EITHER
      // mode: the 180ms ease re-projects the whole board, and the card only re-places when its
      // subject changes — so a card left open would float away from the cell it names for the
      // whole ease. This sits above the KeyZ branch so it applies before the early return.
      if (controller.state.mode !== MODES.BUILD || event.code === 'KeyZ') hideLens();
      if (event.code === 'KeyZ' && !event.repeat && renderer3d) {
        renderer3d.toggleZoomRegister();
        event.preventDefault();
        event.stopImmediatePropagation();
        return;
      }
      routeAsteroidScreenKeyDown({ controller, event, exit });
    };
    const onKeyUp = (ev) => { controller.onKeyUp(ev); };
    const onWindowBlur = () => controller.cancel();
    leaveBtn.addEventListener('click', () => exit());

    // ---------- silent ledger buffer (law §2.6: events happen on the board, not a text log) ----------
    // The manifest tape is gone from the glass; history waits here for the ledger drawer (.07).
    const ledgerBuffer = [];
    let lastLedgerText = null;
    function pushLedgerLine(kind, text, t) {
      if (lastLedgerText === text) return;
      lastLedgerText = text;
      // §6.6 ledger rows carry a mono clock. A site receipt brings its own `t`, so a re-entered
      // site's history reads at the time it actually happened; everything else is stamped now.
      ledgerBuffer.unshift({ kind, text, t: Number.isFinite(t) ? t : (state.simTime || 0) });
      if (ledgerBuffer.length > 24) ledgerBuffer.length = 24;
      if (drawerTab === 'ledger') drawerElapsed = 10; // an open feed shows it next frame
    }

    // ---------- §6.6 drawers: a bottom sheet, on demand, never the default view ----------
    //
    // Anatomy (law §6.6 + §3.2/§3.4): a `--aw-surface` sheet pinned to the BOTTOM EDGE of the
    // stage — r10 on the top corners only, soft shadow, a grabber handle, at most 280px tall, a
    // 200ms ease in and out. It never covers the middle of the board, and it closes on Esc, on an
    // outside click, or on the crest affordance that opened it.
    //
    // CLOSED IT IS `display:none`, not merely translated off-screen. Law §2.5 counts the default
    // drive view, and scripts/check-asteroid-theater.mjs walks every visible element under
    // `.ast-screen`: an off-screen sheet still has client rects and would spend the whole 15-word
    // budget on bookkeeping. The stylesheet carries the `[hidden]` override at !important for the
    // same reason `.aw-lens[hidden]` does — a plain class rule outranks the UA sheet.
    const drawer = document.createElement('section');
    // The bottom sheet is the kit's RAISED bench plate — one step lighter, the surface the system
    // reserves for the active panel — not a rounded rectangle with a hand-rolled shadow. The law's
    // r10 top corners stay declared in the stylesheet as the fallback if the sprite never arrives.
    drawer.className = 'aw-drawer fh-plate fh-plate--raised';
    drawer.hidden = true;
    drawer.setAttribute('aria-label', 'Site drawers');
    const drawerGrab = document.createElement('div');
    drawerGrab.className = 'aw-drawer-grab';
    drawerGrab.setAttribute('aria-hidden', 'true');
    const drawerTabsEl = document.createElement('div');
    drawerTabsEl.className = 'aw-drawer-tabs';
    drawerTabsEl.setAttribute('role', 'tablist');
    drawerTabsEl.setAttribute('aria-label', 'Drawer');
    const drawerBody = document.createElement('div');
    drawerBody.className = 'aw-drawer-body';
    drawerBody.id = 'aw-drawer-body';
    drawerBody.setAttribute('role', 'tabpanel');
    const drawerTabBtns = new Map();
    for (const id of DRAWER_TABS) {
      const tabBtn = document.createElement('button');
      tabBtn.type = 'button';
      tabBtn.className = 'aw-drawer-tab fh-key fh-key--legend';
      tabBtn.dataset.tab = id;
      tabBtn.setAttribute('role', 'tab');
      tabBtn.setAttribute('aria-controls', 'aw-drawer-body');
      tabBtn.setAttribute('aria-selected', 'false');
      tabBtn.textContent = DRAWER_LABELS[id];
      tabBtn.addEventListener('click', () => openDrawer(id));
      drawerTabBtns.set(id, tabBtn);
      drawerTabsEl.appendChild(tabBtn);
    }
    const ledgerPanel = document.createElement('ol');
    ledgerPanel.className = 'aw-ledger';
    const sitePanel = document.createElement('div');
    sitePanel.className = 'aw-sitepanel';
    const helpPanel = document.createElement('dl');
    helpPanel.className = 'aw-helpmap';
    // All three panels start hidden too: only openDrawer() ever puts one on the glass, so a
    // half-mounted screen cannot leak a panel into the default view.
    ledgerPanel.hidden = true;
    sitePanel.hidden = true;
    helpPanel.hidden = true;
    drawerBody.append(ledgerPanel, sitePanel, helpPanel);
    drawer.append(drawerGrab, drawerTabsEl, drawerBody);
    stage.appendChild(drawer);
    drawerBtn.addEventListener('click', () => {
      if (drawerTab === null) openDrawer('ledger');
      else closeDrawer();
    });

    const setNodeText = (el, text) => { if (el && el.textContent !== text) el.textContent = text; };
    const unitText = (n) => `${Math.round(Number(n) || 0)} units`;

    // ---------- Ledger: the manifest tape, silent (law §6.6) ----------
    // Newest first, a mono clock, one line per event, severity as a small coloured dot. It NEVER
    // announces — the announcer is the live voice and this is history; re-reading history out loud
    // every time the sheet refreshes would be the deleted log rail with extra steps.
    function renderLedgerPanel() {
      const rows = ledgerDrawerRows(ledgerBuffer);
      ledgerPanel.textContent = '';
      if (!rows.length) {
        const empty = document.createElement('li');
        empty.className = 'aw-ledger-empty';
        empty.textContent = 'Nothing recorded on this rock yet.';
        ledgerPanel.appendChild(empty);
        return;
      }
      for (const row of rows) {
        const li = document.createElement('li');
        li.className = 'aw-ledger-row';
        const dot = document.createElement('i');
        dot.className = `aw-dot ${row.tone}`;
        dot.setAttribute('aria-hidden', 'true');
        const clock = document.createElement('span');
        clock.className = 'aw-ledger-clock';
        clock.textContent = row.clock;
        const text = document.createElement('span');
        text.className = 'aw-ledger-text';
        text.textContent = row.text;
        li.append(dot, clock, text);
        ledgerPanel.appendChild(li);
      }
    }

    // ---------- Help: the keys, taught once (law §6.6, §10) ----------
    let helpBuilt = false;
    function renderHelpPanel() {
      if (helpBuilt) return;
      helpBuilt = true;
      helpPanel.textContent = '';
      for (const row of helpDrawerRows(controlMap)) {
        const keys = document.createElement('dt');
        keys.className = 'aw-help-keys';
        keys.textContent = row.keys;
        const label = document.createElement('dd');
        label.className = 'aw-help-label';
        label.textContent = row.label;
        helpPanel.append(keys, label);
      }
    }

    // ---------- Site: production totals, courier log, the four operator verbs ----------
    const siteUi = { built: false, model: null, exportBtns: new Map(), exportSig: null, modeBtns: [], destBtns: [] };
    let transferQty = 5;

    function siteBlock(host, title, guideSection = null) {
      const sec = document.createElement('section');
      // A readout well is a sunk plate: the kit's recessed render, so numbers read out of a
      // machined recess rather than off a tinted div.
      sec.className = 'aw-site-block fh-plate fh-plate--sunk';
      if (guideSection) sec.dataset.guideSection = guideSection;
      const h = document.createElement('h3');
      h.className = 'aw-site-title';
      h.textContent = title;
      sec.appendChild(h);
      host.appendChild(sec);
      return sec;
    }
    function siteStat(host, label) {
      const row = document.createElement('div');
      row.className = 'aw-site-stat';
      const l = document.createElement('span');
      l.className = 'aw-site-stat-label';
      l.textContent = label;
      const v = document.createElement('span');
      v.className = 'aw-site-stat-val';
      v.textContent = '0';
      row.append(l, v);
      host.appendChild(row);
      return v;
    }
    function siteReason(host) {
      const why = document.createElement('p');
      why.className = 'aw-site-reason';
      why.hidden = true;
      host.appendChild(why);
      return why;
    }
    function verbRow(host) {
      const row = document.createElement('div');
      row.className = 'aw-verb-row';
      host.appendChild(row);
      return row;
    }
    function stepBtn(host, glyph, label) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'aw-verb-step fh-key fh-key--small';
      b.textContent = glyph;
      b.setAttribute('aria-label', label);
      host.appendChild(b);
      return b;
    }
    function actionBtn(host, label) {
      const b = document.createElement('button');
      b.type = 'button';
      // An acting verb ("To site" / "To rover") is a legend key; only the ± steppers beside it
      // are small caps, so the thing that MOVES cargo is visibly the larger control.
      b.className = 'aw-verb-btn fh-key fh-key--legend';
      b.textContent = label;
      host.appendChild(b);
      return b;
    }
    function verbSelect(host, label) {
      const sel = document.createElement('select');
      sel.className = 'aw-verb-select';
      sel.setAttribute('aria-label', label);
      host.appendChild(sel);
      return sel;
    }
    function monoValue(host, text) {
      const v = document.createElement('span');
      v.className = 'aw-verb-num';
      v.textContent = text;
      host.appendChild(v);
      return v;
    }

    function buildSitePanel() {
      sitePanel.textContent = '';
      const grid = document.createElement('div');
      grid.className = 'aw-site-grid';
      sitePanel.appendChild(grid);

      const prod = siteBlock(grid, 'Production');
      const clockNote = document.createElement('p');
      clockNote.className = 'aw-site-reason';
      clockNote.textContent = 'Factory live · courier routes resume in flight';
      prod.appendChild(clockNote);
      siteUi.machines = siteStat(prod, 'Machines');
      siteUi.running = siteStat(prod, 'Running');
      siteUi.dark = siteStat(prod, 'Needs attention');
      siteUi.powerBudget = siteStat(prod, 'Supply / demand');
      siteUi.stored = siteStat(prod, 'Held in lanes');
      siteUi.signature = siteStat(prod, 'Signature');
      siteUi.thermal = siteStat(prod, 'Thermal');
      siteUi.specialization = siteStat(prod, 'Specialization');
      siteUi.directiveStat = siteStat(prod, 'Shift directive');
      siteUi.capacitorStat = siteStat(prod, 'Capacitor');
      siteUi.synergiesStat = siteStat(prod, 'Synergies');
      siteUi.beltLinks = siteStat(prod, 'Belt links');
      siteUi.chargeStock = siteStat(prod, 'Charge stock');
      siteUi.exportRate = siteStat(prod, 'Export rate');
      siteUi.rates = document.createElement('div');
      siteUi.rates.className = 'aw-site-rates';
      prod.appendChild(siteUi.rates);

      const cour = siteBlock(grid, 'Couriers', 'couriers');
      siteUi.podsReady = siteStat(cour, 'Pods ready');
      siteUi.nextLoad = siteStat(cour, 'Cargo staged');
      siteUi.launches = siteStat(cour, 'Launched');
      siteUi.delivered = siteStat(cour, 'Delivered');
      siteUi.lost = siteStat(cour, 'Lost');
      siteUi.exportedU = siteStat(cour, 'Units shipped');
      siteUi.creditedCr = siteStat(cour, 'Credited');
      siteUi.flights = document.createElement('ol');
      siteUi.flights.className = 'aw-site-flights';
      cour.appendChild(siteUi.flights);

      // Excavation robots — the factory's mining group, assigned with the drone verb.
      const rob = siteBlock(grid, 'Excavation robots', 'robots');
      siteUi.robotList = document.createElement('ol');
      siteUi.robotList.className = 'aw-site-flights';
      rob.appendChild(siteUi.robotList);
      const robRow = verbRow(rob);
      siteUi.robotSelect = verbSelect(robRow, 'Excavation robot');
      siteUi.robotTargetSelect = verbSelect(robRow, 'Wild rock');
      siteUi.robotAssignBtn = actionBtn(robRow, 'Assign');
      siteUi.robotReason = siteReason(rob);
      siteUi.robotSelect.addEventListener('change', () => refreshDrawer());
      siteUi.robotAssignBtn.addEventListener('click', () => applyRobotAssign());

      // verb 1 — siteSys.setExportFlag
      const exp = siteBlock(grid, 'Ship or hold', 'exports');
      siteUi.exportRow = verbRow(exp);
      siteUi.exportReason = siteReason(exp);

      // verb 2 — siteSys.setPodTarget
      const pod = siteBlock(grid, 'Courier fleet target');
      const podRow = verbRow(pod);
      siteUi.podDown = stepBtn(podRow, '−', 'One fewer courier pod');
      siteUi.podValue = monoValue(podRow, '0');
      siteUi.podUp = stepBtn(podRow, '+', 'One more courier pod');
      siteUi.podReason = siteReason(pod);

      // verb 3 — siteSys.setMachineMode
      const mode = siteBlock(grid, 'Machine mode', 'modes');
      siteUi.modeSelect = verbSelect(verbRow(mode), 'Machine');
      siteUi.modeChips = verbRow(mode);
      siteUi.modeReason = siteReason(mode);

      // verb 5 — siteSys.setPodDestination
      const destBlock = siteBlock(grid, 'Pod destination');
      siteUi.destChips = verbRow(destBlock);
      siteUi.destReason = siteReason(destBlock);

      // verb 4 — siteSys.transferGoods
      const xfer = siteBlock(grid, 'Rover transfer', 'transfer');
      const pickRow = verbRow(xfer);
      siteUi.xferMachine = verbSelect(pickRow, 'Machine');
      siteUi.xferGood = verbSelect(pickRow, 'Material');
      const qtyRow = verbRow(xfer);
      siteUi.xferDown = stepBtn(qtyRow, '−', 'Fewer units');
      siteUi.xferQty = monoValue(qtyRow, '5');
      siteUi.xferUp = stepBtn(qtyRow, '+', 'More units');
      siteUi.xferLoad = actionBtn(qtyRow, 'To site');
      siteUi.xferTake = actionBtn(qtyRow, 'To rover');
      siteUi.xferAll = actionBtn(qtyRow, 'Take all');
      siteUi.xferAll.title = 'Take this material up to the available space in your hold';
      siteUi.xferReason = siteReason(xfer);

      // Reserve floor policy — minimum local units retained before export/links draw stock
      const resBlock = siteBlock(grid, 'Reserve floor');
      const resRow = verbRow(resBlock);
      siteUi.resGood = verbSelect(resRow, 'Reserved material');
      siteUi.resDown = stepBtn(resRow, '−', 'Decrease reserve floor by 5');
      siteUi.resVal = monoValue(resRow, '0 units');
      siteUi.resUp = stepBtn(resRow, '+', 'Increase reserve floor by 5');
      siteUi.resReason = siteReason(resBlock);
      siteUi.resGood.addEventListener('change', () => refreshDrawer());
      siteUi.resDown.addEventListener('click', () => stepReserveFloor(-5));
      siteUi.resUp.addEventListener('click', () => stepReserveFloor(5));

      // Shift directive policy
      const dirBlock = siteBlock(grid, 'Shift directive');
      siteUi.dirChips = verbRow(dirBlock);
      siteUi.dirBtns = [];
      siteUi.dirSig = '';
      siteUi.dirReason = siteReason(dirBlock);

      // Blueprint quick-stamper & Anomaly extraction
      const bpBlock = siteBlock(grid, 'Subterranean engineering');
      const bpRow = verbRow(bpBlock);
      siteUi.bpSelect = verbSelect(bpRow, 'Blueprint');
      siteUi.bpRotVal = 0;
      siteUi.bpRotBtn = stepBtn(bpRow, '0°', 'Rotate blueprint 90 degrees');
      siteUi.bpStampBtn = actionBtn(bpRow, 'Stamp');
      siteUi.bpReason = siteReason(bpBlock);
      const anomRow = verbRow(bpBlock);
      siteUi.anomSelect = verbSelect(anomRow, 'Anomaly');
      siteUi.anomBreachBtn = actionBtn(anomRow, 'Breach cache');
      siteUi.anomReason = siteReason(bpBlock);
      siteUi.bpRotBtn.addEventListener('click', () => {
        siteUi.bpRotVal = (siteUi.bpRotVal + 1) % 4;
        setNodeText(siteUi.bpRotBtn, `${siteUi.bpRotVal * 90}°`);
      });
      siteUi.bpStampBtn.addEventListener('click', () => applySiteBlueprint());
      siteUi.anomBreachBtn.addEventListener('click', () => breachSiteAnomaly());

      siteUi.podDown.addEventListener('click', () => stepPodTarget(-1));
      siteUi.podUp.addEventListener('click', () => stepPodTarget(1));
      siteUi.xferDown.addEventListener('click', () => { transferQty = Math.max(1, transferQty - 5); refreshDrawer(); });
      siteUi.xferUp.addEventListener('click', () => { transferQty = Math.min(200, transferQty + 5); refreshDrawer(); });
      siteUi.xferLoad.addEventListener('click', () => runTransfer('deposit'));
      siteUi.xferTake.addEventListener('click', () => runTransfer('withdraw'));
      siteUi.xferAll.addEventListener('click', () => {
        const machine = siteUi.model?.verbs.transfer.machines.find(m => m.id === siteUi.xferMachine.value);
        const good = machine?.goods.find(g => g.id === siteUi.xferGood.value);
        runTransfer('withdraw', good?.onSite || 0);
      });
      siteUi.modeSelect.addEventListener('change', () => refreshDrawer());
      siteUi.xferMachine.addEventListener('change', () => refreshDrawer());
      siteUi.built = true;
    }

    // Options are replaced only when the SET of ids changes, and the live value is preserved —
    // a select whose options are rebuilt under a 0.5s refresh would drop the player's pick (and
    // their focus) every half second.
    function syncSelect(sel, rows) {
      const sig = rows.map((r) => r.id).join(',');
      if (sel.dataset.sig !== sig) {
        const keep = sel.value;
        sel.dataset.sig = sig;
        sel.textContent = '';
        for (const row of rows) {
          const opt = document.createElement('option');
          opt.value = row.id;
          opt.textContent = row.name;
          sel.appendChild(opt);
        }
        if (rows.some((r) => r.id === keep)) sel.value = keep;
        else if (rows.length) sel.value = rows[0].id;
      } else {
        for (const opt of sel.options) {
          const row = rows.find((r) => r.id === opt.value);
          if (row) setNodeText(opt, row.name);
        }
      }
      sel.disabled = !rows.length;
      return sel.value;
    }

    function setDisabledWith(reasonEl, controls, reason) {
      const off = !!reason;
      for (const el of controls) if (el) el.disabled = off;
      if (reasonEl) {
        reasonEl.hidden = !off;
        if (off) setNodeText(reasonEl, reason);
      }
      return off;
    }

    function stepPodTarget(delta) {
      const verb = siteUi.model && siteUi.model.verbs.podTarget;
      if (!verb || verb.disabled) return;
      const next = Math.max(verb.min, Math.min(verb.max, verb.value + delta));
      if (next === verb.value) return;
      settleSiteMutation(verb.apply(next), (res) => {
        if (res.ok) {
          projDirty = true;
          pushLedgerLine('info', `Courier fleet target set to ${next}.`);
          announce(`Courier fleet target ${next}.`);
        }
        refreshDrawer();
        return res;
      });
    }

    function stepReserveFloor(delta) {
      const verb = siteUi.model && siteUi.model.verbs.reserveFloor;
      if (!verb || verb.disabled) return;
      const goodId = siteUi.resGood && siteUi.resGood.value;
      const row = verb.goods.find((g) => g.id === goodId);
      if (!row) return;
      const next = Math.max(0, Math.min(500, row.minUnits + delta));
      if (next === row.minUnits) return;
      settleSiteMutation(verb.apply(goodId, next), (res) => {
        if (res.ok) {
          projDirty = true;
          pushLedgerLine('info', `${row.name} reserve floor set to ${next} units.`);
          announce(`${row.name} reserve ${next} units.`);
        }
        refreshDrawer();
        return res;
      });
    }

    function applySiteDirective(directiveId) {
      const verb = siteUi.model && siteUi.model.verbs.directive;
      if (!verb || verb.disabled) return;
      const opt = verb.options.find((o) => o.id === directiveId);
      settleSiteMutation(verb.apply(directiveId), (res) => {
        if (res.ok) {
          projDirty = true;
          const label = opt ? opt.name : directiveId;
          pushLedgerLine('info', `Shift directive set to ${label}.`);
          announce(`Shift directive: ${label}.`);
        }
        refreshDrawer();
        return res;
      });
    }

    function applySiteBlueprint() {
      const verb = siteUi.model && siteUi.model.verbs.blueprint;
      if (!verb || verb.disabled) return;
      const bpId = siteUi.bpSelect && siteUi.bpSelect.value;
      if (!bpId) return;
      settleSiteMutation(verb.apply(bpId, siteUi.bpRotVal || 0), (res) => {
        if (res.ok) {
          projDirty = true;
          pushLedgerLine('good', `Stamped ${res.placedCount || 0} blueprint components into site.`);
          announce(`Blueprint stamped: ${res.placedCount || 0} components built.`);
          refreshProjection();
          syncPalette();
        } else {
          announce(placementReason(res));
        }
        refreshDrawer();
        return res;
      });
    }

    function breachSiteAnomaly() {
      const verb = siteUi.model && siteUi.model.verbs.anomaly;
      if (!verb || verb.disabled) return;
      const anomalyId = siteUi.anomSelect && siteUi.anomSelect.value;
      if (!anomalyId) return;
      settleSiteMutation(verb.apply('breach', anomalyId), (res) => {
        if (res.ok) {
          projDirty = true;
          pushLedgerLine('good', 'Geological anomaly breached for mineral cache.');
          announce('Geological anomaly breached — cache deposited to lanes.');
        } else {
          announce('Unable to breach anomaly right now.');
        }
        refreshDrawer();
        return res;
      });
    }

    function toggleExport(goodId) {
      const verb = siteUi.model && siteUi.model.verbs.export;
      if (!verb || verb.disabled) return;
      const row = verb.goods.find((g) => g.id === goodId);
      if (!row) return;
      settleSiteMutation(verb.apply(goodId, !row.shipped), (res) => {
        if (res.ok) {
          projDirty = true;
          pushLedgerLine('info', `${row.name} set to ${row.shipped ? 'hold' : 'ship'}.`);
          announce(`${row.name} ${row.shipped ? 'held on site' : 'cleared for export'}.`);
        }
        refreshDrawer();
        return res;
      });
    }

    function applyRobotAssign() {
      const verb = siteUi.model && siteUi.model.verbs.robotAssign;
      if (!verb || verb.disabled) return;
      const robotId = siteUi.robotSelect && siteUi.robotSelect.value;
      const targetRef = siteUi.robotTargetSelect && siteUi.robotTargetSelect.value;
      if (!robotId) return;
      settleSiteMutation(verb.apply(robotId, targetRef === 'auto' ? 'auto' : Number(targetRef)), (res) => {
        if (res.ok) {
          projDirty = true;
          const robot = verb.robots.find((r) => r.id === robotId);
          const label = robot ? robot.callsign : 'Robot';
          pushLedgerLine('info', `${label} assignment sent.`);
          announce(`${label} assigned.`);
        } else {
          announce('That robot cannot work that rock.');
        }
        refreshDrawer();
        return res;
      });
    }

    function applyMachineMode(machineId, mode) {
      const verb = siteUi.model && siteUi.model.verbs.machineMode;
      if (!verb || verb.disabled) return;
      settleSiteMutation(verb.apply(machineId, mode), (res) => {
        if (res.ok && res.reason !== 'no-change') {
          projDirty = true;
          pushLedgerLine('info', `Retooled to ${machineModeLabel(mode)}.`);
          announce(`Retooled to ${machineModeLabel(mode)}.`);
        }
        refreshDrawer();
        return res;
      });
    }

    function applyPodDestination(stationId) {
      const verb = siteUi.model && siteUi.model.verbs.podDestination;
      if (!verb || verb.disabled) return;
      const row = verb.stations.find((s) => s.id === stationId);
      if (!row) return;
      settleSiteMutation(verb.apply(stationId), (res) => {
        if (res.ok && res.reason !== 'no-change') {
          projDirty = true;
          pushLedgerLine('info', `Pods re-addressed to ${row.name}.`);
          announce(`Pods re-addressed to ${row.name}.`);
        }
        refreshDrawer();
        return res;
      });
    }

    function runTransfer(dir, quantity = transferQty) {
      const verb = siteUi.model && siteUi.model.verbs.transfer;
      if (!verb || verb.disabled) return;
      const machineId = siteUi.xferMachine.value;
      const goodId = siteUi.xferGood.value;
      if (!machineId || !goodId) return;
      const name = sentenceCase(commodityName(goodId));
      settleSiteMutation(verb.apply(machineId, goodId, quantity, dir), (res) => {
        if (res.ok) {
          projDirty = true;
          pushLedgerLine('info', `${dir === 'deposit' ? 'Loaded' : 'Recovered'} ${res.moved} units ${name}.`);
          // words-field-counts: the announcement can count to one (the ledger keeps its own u).
          announce(res.moved === 1
            ? `1 unit of ${name} moved to the ${dir === 'deposit' ? 'site' : 'rover'}.`
            : `${res.moved} units of ${name} moved to the ${dir === 'deposit' ? 'site' : 'rover'}.`);
        } else {
          announce(transferRefusalText(res));
        }
        refreshDrawer();
        return res;
      });
    }

    function renderSitePanel() {
      if (!siteUi.built) buildSitePanel();
      const model = siteDrawerModel({
        siteSys,
        siteId: currentSiteId,
        drillActive: !!(state.drill && state.drill.active),
        now: state.simTime,
        cargoItems: state.player && state.player.cargo ? state.player.cargo.items : null,
        automationSys,
        bus: ctx.bus || null,
      });
      siteUi.model = model;
      const t = model.totals;

      setNodeText(siteUi.machines, String(t.machines));
      setNodeText(siteUi.running, String(t.running));
      setNodeText(siteUi.dark, String(t.dark));
      setNodeText(siteUi.powerBudget, `${t.generatedMw.toFixed(1)} / ${t.drawMw.toFixed(1)} MW`);
      setNodeText(siteUi.stored, `${t.stored} / ${t.capacity} units`);
      setNodeText(siteUi.signature, t.signatureLabel);
      setNodeText(siteUi.thermal, t.thermalBand);
      setNodeText(siteUi.specialization, t.specializationLabel || 'Anchored claim');
      setNodeText(siteUi.directiveStat, t.directiveLabel || 'Balanced shift');
      setNodeText(siteUi.capacitorStat, `${t.capacitorMwS || 0} MwS`);
      setNodeText(siteUi.synergiesStat, `${t.synergyCount || 0} active`);
      setNodeText(siteUi.beltLinks, `${t.activeLinks || 0} active · ${t.defenses || 0} orb · ${t.dronesCount || 0} drn`);
      setNodeText(siteUi.chargeStock, `${t.chargeStock} racked`);
      setNodeText(siteUi.exportRate, `${t.exportRatePerMin.toFixed(1)}/min`);
      siteUi.rates.textContent = '';
      for (const rate of t.rates) {
        const chip = document.createElement('span');
        chip.className = 'aw-rate-chip';
        chip.textContent = `${rate.name} ${rate.perMin.toFixed(1)}/min`;
        siteUi.rates.appendChild(chip);
      }

      const c = model.courier;
      setNodeText(siteUi.podsReady, String(c.podsReady));
      setNodeText(siteUi.nextLoad, c.readyUnits > 0
        ? `${unitText(c.readyUnits)} ready · ${state.drill?.active ? 'return to flight' : 'dispatch queued'}`
        : `${Math.min(c.stagedUnits, c.podCapacity)} / ${unitText(c.podCapacity)}`);
      setNodeText(siteUi.launches, String(c.launches));
      setNodeText(siteUi.delivered, String(c.delivered));
      setNodeText(siteUi.lost, String(c.lost));
      setNodeText(siteUi.exportedU, unitText(t.exportedU));
      setNodeText(siteUi.creditedCr, `${t.creditedCr} cr`);
      siteUi.flights.textContent = '';
      for (const pod of c.inFlight) {
        const li = document.createElement('li');
        li.className = 'aw-site-flight';
        const dot = document.createElement('i');
        dot.className = `aw-dot ${pod.lost ? 'coral' : 'sky'}`;
        dot.setAttribute('aria-hidden', 'true');
        const text = document.createElement('span');
        text.textContent = pod.dest
          ? `${unitText(pod.units)} to ${pod.dest}`
          : `${unitText(pod.units)} in flight`;
        const eta = document.createElement('span');
        eta.className = 'aw-ledger-clock';
        eta.textContent = drawerClock(pod.etaS);
        li.append(dot, text, eta);
        siteUi.flights.appendChild(li);
      }

      // verb 1 — ship or hold, one chip per good
      const exportVerb = model.verbs.export;
      const sig = exportVerb.goods.map((g) => g.id).join(',');
      if (siteUi.exportSig !== sig) {
        siteUi.exportSig = sig;
        siteUi.exportRow.textContent = '';
        siteUi.exportBtns.clear();
        for (const good of exportVerb.goods) {
          const chip = document.createElement('button');
          chip.type = 'button';
          // A latching verb is the kit's legend key: `key.legend.rest` at rest, `key.legend.lit`
          // when it is on (the `.on` class, still the law's mint). Every verb keeps its handler.
          chip.className = 'aw-verb-chip fh-key fh-key--legend';
          chip.dataset.good = good.id;
          chip.addEventListener('click', () => toggleExport(good.id));
          siteUi.exportBtns.set(good.id, chip);
          siteUi.exportRow.appendChild(chip);
        }
      }
      for (const good of exportVerb.goods) {
        const chip = siteUi.exportBtns.get(good.id);
        if (!chip) continue;
        setNodeText(chip, `${good.name} ${good.shipped ? 'ships' : 'held'}`);
        chip.classList.toggle('on', good.shipped);
        chip.setAttribute('aria-pressed', String(good.shipped));
      }
      setDisabledWith(siteUi.exportReason, [...siteUi.exportBtns.values()], exportVerb.reason);

      // verb 2 — courier fleet target
      const podVerb = model.verbs.podTarget;
      setNodeText(siteUi.podValue, String(podVerb.value));
      setDisabledWith(siteUi.podReason, [siteUi.podDown, siteUi.podUp], podVerb.reason);

      // verb 3 — machine mode
      const modeVerb = model.verbs.machineMode;
      const modeId = syncSelect(siteUi.modeSelect, modeVerb.machines);
      const chosen = modeVerb.machines.find((m) => m.id === modeId) || null;
      const modeSig = chosen ? `${chosen.id}|${chosen.modes.join(',')}` : '';
      if (siteUi.modeSig !== modeSig) {
        siteUi.modeSig = modeSig;
        siteUi.modeChips.textContent = '';
        siteUi.modeBtns = [];
        if (chosen) {
          chosen.modes.forEach((mode, i) => {
            const chip = document.createElement('button');
            chip.type = 'button';
            chip.className = 'aw-verb-chip fh-key fh-key--legend';
            chip.dataset.mode = mode;
            chip.textContent = chosen.modeLabels[i];
            chip.addEventListener('click', () => applyMachineMode(chosen.id, mode));
            siteUi.modeChips.appendChild(chip);
            siteUi.modeBtns.push(chip);
          });
        }
      }
      for (const chip of siteUi.modeBtns) {
        const on = !!chosen && chip.dataset.mode === chosen.mode;
        chip.classList.toggle('on', on);
        chip.setAttribute('aria-pressed', String(on));
      }
      setDisabledWith(siteUi.modeReason, [siteUi.modeSelect, ...siteUi.modeBtns], modeVerb.reason);

      // verb 5 — pod destination (one chip per station; the lit chip is where pods sell)
      const destVerb = model.verbs.podDestination;
      const destSig = destVerb.stations.map((s) => s.id).join(',');
      if (siteUi.destSig !== destSig) {
        siteUi.destSig = destSig;
        siteUi.destChips.textContent = '';
        siteUi.destBtns = [];
        for (const st of destVerb.stations) {
          const chip = document.createElement('button');
          chip.type = 'button';
          chip.className = 'aw-verb-chip fh-key fh-key--legend';
          chip.dataset.station = st.id;
          chip.textContent = st.name;
          chip.addEventListener('click', () => applyPodDestination(st.id));
          siteUi.destChips.appendChild(chip);
          siteUi.destBtns.push(chip);
        }
      }
      // null means the auto lane — the sector's first station — so that chip reads as lit too.
      const destOn = destVerb.value || (destVerb.stations.length ? destVerb.stations[0].id : null);
      for (const chip of siteUi.destBtns) {
        const on = chip.dataset.station === destOn;
        chip.classList.toggle('on', on);
        chip.setAttribute('aria-pressed', String(on));
      }
      setDisabledWith(siteUi.destReason, siteUi.destBtns, destVerb.reason);

      // verb 4 — rover transfer
      const xferVerb = model.verbs.transfer;
      const xferId = syncSelect(siteUi.xferMachine, xferVerb.machines);
      const xferMachine = xferVerb.machines.find((m) => m.id === xferId) || null;
      const goodRows = xferMachine
        ? xferMachine.goods.map((g) => ({ id: g.id, name: `${g.name} — ${g.onSite} units here, ${g.onShip} units aboard` }))
        : [];
      syncSelect(siteUi.xferGood, goodRows);
      setNodeText(siteUi.xferQty, unitText(transferQty));
      setDisabledWith(
        siteUi.xferReason,
        [siteUi.xferMachine, siteUi.xferGood, siteUi.xferDown, siteUi.xferUp, siteUi.xferLoad, siteUi.xferTake, siteUi.xferAll],
        xferVerb.reason || (goodRows.length ? null : 'Nothing to move either way yet.'),
      );

      // Reserve floor controls
      const resVerb = model.verbs.reserveFloor;
      const resGoodId = syncSelect(siteUi.resGood, resVerb.goods.map((g) => ({ id: g.id, name: g.name })));
      const resRow = resVerb.goods.find((g) => g.id === resGoodId) || null;
      setNodeText(siteUi.resVal, resRow ? unitText(resRow.minUnits) : '0 units');
      setDisabledWith(
        siteUi.resReason,
        [siteUi.resGood, siteUi.resDown, siteUi.resUp],
        resVerb.reason,
      );

      // Shift directive controls
      const dirVerb = model.verbs.directive;
      const dirSig = dirVerb.options.map((o) => o.id).join(',');
      if (siteUi.dirSig !== dirSig) {
        siteUi.dirSig = dirSig;
        siteUi.dirChips.textContent = '';
        siteUi.dirBtns = [];
        for (const opt of dirVerb.options) {
          const chip = document.createElement('button');
          chip.type = 'button';
          chip.className = 'aw-verb-chip fh-key fh-key--legend';
          chip.dataset.directive = opt.id;
          chip.textContent = opt.name;
          chip.title = opt.summary || opt.name;
          chip.addEventListener('click', () => applySiteDirective(opt.id));
          siteUi.dirChips.appendChild(chip);
          siteUi.dirBtns.push(chip);
        }
      }
      for (const chip of siteUi.dirBtns) {
        const on = dirVerb.value === chip.dataset.directive;
        chip.classList.toggle('on', on);
        chip.setAttribute('aria-pressed', String(on));
      }
      setDisabledWith(siteUi.dirReason, siteUi.dirBtns, dirVerb.reason);

      // Blueprint & Anomaly controls
      const bpVerb = model.verbs.blueprint;
      syncSelect(siteUi.bpSelect, bpVerb.options);
      setDisabledWith(siteUi.bpReason, [siteUi.bpSelect, siteUi.bpRotBtn, siteUi.bpStampBtn], bpVerb.reason);
      const anomVerb = model.verbs.anomaly;
      syncSelect(siteUi.anomSelect, anomVerb.anomalies);
      setDisabledWith(siteUi.anomReason, [siteUi.anomSelect, siteUi.anomBreachBtn], anomVerb.reason);

      // Excavation robots: phase, target and hull-wear per robot, then the assign verb.
      const robVerb = model.verbs.robotAssign;
      if (siteUi.robotList) {
        const sig = robVerb.robots.map((r) => `${r.id}:${r.phaseLabel}:${r.targetLabel}:${r.durabilityBar}`).join('|');
        if (siteUi.robotSig !== sig) {
          siteUi.robotSig = sig;
          siteUi.robotList.textContent = '';
          for (const robot of robVerb.robots) {
            const li = document.createElement('li');
            li.className = 'aw-site-flight';
            const dot = document.createElement('i');
            dot.className = `aw-dot ${robot.phase === 'digging' ? 'sky' : 'coral'}`;
            dot.setAttribute('aria-hidden', 'true');
            const text = document.createElement('span');
            text.textContent = robot.stateText;
            const wear = document.createElement('span');
            wear.className = 'aw-ledger-clock';
            wear.textContent = robot.durabilityBar;
            li.append(dot, text, wear);
            siteUi.robotList.appendChild(li);
          }
        }
      }
      if (siteUi.robotSelect) {
        syncSelect(siteUi.robotSelect, robVerb.robots.map((r) => ({ id: r.id, name: r.callsign })));
        syncSelect(siteUi.robotTargetSelect, robVerb.targets);
        setDisabledWith(siteUi.robotReason, [siteUi.robotSelect, siteUi.robotTargetSelect, siteUi.robotAssignBtn], robVerb.reason);
      }
    }

    // ---------- drawer lifecycle ----------
    function syncDrawerTabs() {
      for (const [id, btn] of drawerTabBtns) {
        const on = id === drawerTab;
        btn.classList.toggle('on', on);
        btn.setAttribute('aria-selected', String(on));
      }
    }

    function refreshDrawer() {
      if (drawerTab === null) return;
      if (projDirty) refreshProjection();
      if (drawerTab === 'ledger') renderLedgerPanel();
      else if (drawerTab === 'site') renderSitePanel();
      else renderHelpPanel();
      drawerElapsed = 0;
    }

    function focusSiteGuide({ section, machineId, goodId }) {
      const block = sitePanel.querySelector(`[data-guide-section="${section}"]`);
      if (!block) return;
      const select = section === 'modes' ? siteUi.modeSelect : section === 'transfer' ? siteUi.xferMachine : null;
      if (select && Array.from(select.options).some(option => option.value === machineId)) {
        select.value = machineId;
        renderSitePanel();
      }
      if (section === 'transfer' && Array.from(siteUi.xferGood.options).some(option => option.value === goodId)) {
        siteUi.xferGood.value = goodId;
      }
      block.scrollIntoView({ block: 'nearest' });
      const focus = block.querySelector('select:not(:disabled), button:not(:disabled)');
      focus?.focus({ preventScroll: true });
    }

    function openDrawer(tab) {
      if (!DRAWER_TABS.includes(tab)) return;
      controller.cancel();
      if (drawerCloseTimer) { clearTimeout(drawerCloseTimer); drawerCloseTimer = 0; }
      const wasClosed = drawerTab === null;
      drawerTab = tab;
      drawer.hidden = false;
      drawer.dataset.tab = tab;
      wrap.dataset.drawer = tab;
      drawerBtn.setAttribute('aria-expanded', 'true');
      ledgerPanel.hidden = tab !== 'ledger';
      sitePanel.hidden = tab !== 'site';
      helpPanel.hidden = tab !== 'help';
      syncDrawerTabs();
      refreshDrawer();
      updateGuide();
      drawerTabBtns.get(tab)?.focus({ preventScroll: true });
      // Law §6.6: the lens does not compete with an open sheet for the bottom of the glass.
      hideLens();
      if (wasClosed) {
        // Force layout so the browser has a pre-transition computed style to ease FROM; without
        // this the sheet appears already-open (`hidden` and the transform flip in one frame).
        void drawer.offsetHeight;
        drawer.classList.add('open');
      }
    }

    function closeDrawer() {
      if (drawerTab === null) return;
      drawerTab = null;
      drawer.classList.remove('open');
      drawerBtn.setAttribute('aria-expanded', 'false');
      delete wrap.dataset.drawer;
      syncDrawerTabs();
      if (drawer.contains(document.activeElement)) canvas.focus({ preventScroll: true });
      updateGuide();
      if (drawerCloseTimer) clearTimeout(drawerCloseTimer);
      // display:none only AFTER the 200ms ease, so the sheet is seen leaving. Until then it is
      // already opacity:0 and translated out, which keeps it out of the word walker either way.
      drawerCloseTimer = setTimeout(() => {
        drawerCloseTimer = 0;
        if (drawerTab === null) drawer.hidden = true;
      }, 200);
    }

    // A session boundary is not an animation: the next session must start in the default view.
    function forceCloseDrawer() {
      if (drawerCloseTimer) { clearTimeout(drawerCloseTimer); drawerCloseTimer = 0; }
      drawerTab = null;
      drawer.classList.remove('open');
      drawer.hidden = true;
      delete drawer.dataset.tab;
      delete wrap.dataset.drawer;
      drawerBtn.setAttribute('aria-expanded', 'false');
      drawerDismissedClick = false;
      syncDrawerTabs();
    }

    // Tab walks the sheet open through its three tabs and then shut again: closed → Ledger → Site
    // → Help → closed. Shift+Tab walks it back the same way.
    function cycleDrawer(dir) {
      const at = drawerTab === null ? (dir > 0 ? -1 : DRAWER_TABS.length) : DRAWER_TABS.indexOf(drawerTab);
      const next = at + dir;
      if (next < 0 || next >= DRAWER_TABS.length) { closeDrawer(); return; }
      openDrawer(DRAWER_TABS[next]);
    }

    // Outside click. The crest affordance counts as INSIDE: without that, its own click would open
    // the sheet and this handler would shut it again inside the same gesture, and the button would
    // read as dead.
    const onDocMouseDown = (ev) => {
      if (drawerTab === null) return;
      const target = ev.target;
      if (drawer.contains(target) || drawerBtn.contains(target) || drawerBtn === target) return;
      // Only the two buttons that ACT on the board arm the swallow. A middle-click reaches
      // neither onMouseDown nor onContextMenu, so arming for it would strand the flag and eat
      // the player's next real click.
      drawerDismissedClick = (ev.button === 0 || ev.button === 2)
        && (canvas === target || canvas.contains(target));
      closeDrawer();
    };

    /** True exactly once, for the single gesture that dismissed a sheet. */
    function consumeDrawerDismissal() {
      const spent = drawerDismissedClick;
      drawerDismissedClick = false;
      return spent;
    }

    // ---------- law §9: a producing site opens at site zoom ----------
    // "Return to a producing site: the screen opens at site zoom so the first second reads status,
    // then drops to work zoom on first input." The hold is armed only where there is status to
    // read — a virgin rock never changes register, so nothing flickers where nothing is running.
    //
    // DEVIATION, recorded: renderer3d.begin() hard-resets the register to `work`, and the public
    // API exposes no way to seed the zoom scalar, so the screen EASES to site zoom over the
    // renderer's own 180ms detent rather than opening on it. Under reduced motion it snaps exactly.
    function armSiteZoom() {
      siteZoomHold = false;
      if (!renderer3d) return;
      const s = site();
      if (!s || !s.machines.length) return;
      siteZoomHold = true;
      renderer3d.setZoomRegister('site');
    }
    function releaseSiteZoom(toWork) {
      if (!siteZoomHold) return;
      siteZoomHold = false;
      if (toWork && renderer3d) renderer3d.setZoomRegister('work');
    }

    // ---------- crest alert slot (severity-colored) ----------
    let bannerKind = null;
    let lastRefusal = null;
    function showBanner(kind, text, severity = 'warn') {
      if (bannerKind === kind && hudCache.alertText === text) return;
      bannerKind = kind;
      hudCache.alertText = text;
      alertEl.textContent = text;
      alertEl.style.whiteSpace = kind === 'cargo' ? 'normal' : '';
      alertEl.className = `aw-alert live ${severity}`;
    }
    function clearBanner(kind) {
      if (bannerKind !== kind) return;
      bannerKind = null;
      hudCache.alertText = '';
      alertEl.textContent = '';
      alertEl.className = 'aw-alert';
    }

    // ---------- bus subscriptions ----------
    // The shell keeps the words (alert slot, screen-reader, ledger buffer); the renderer gets
    // the pictures.
    unsubs.push(ctx.bus.on('drill:beginRejected', (p) => {
      if (screen._active && p?.requestId != null) boardPublication.reject(p.requestId);
    }));
    unsubs.push(ctx.bus.on('drill:start', (p) => {
      if (screen._active && p?.requestId != null) boardPublication.accept(p.requestId);
    }));
    unsubs.push(ctx.bus.on('mission:completed', (p) => {
      // Paid on the spot, and said here: the flight toast is under this screen.
      if (!p || p.type !== 'works_contract') return;
      const title = worksJobTitles.get(p.missionId) || 'Job';
      const paid = Number(p.rewardCr);
      const text = Number.isFinite(paid) && paid > 0
        ? `${title} done. ${paid.toLocaleString('en-US')} cr paid.` : `${title} done.`;
      pushLedgerLine('good', text);
      announce(text);
      showBanner('job', text, 'good');
      setTimeout(() => clearBanner('job'), 5000);
      guideSignature = '';
    }));
    unsubs.push(ctx.bus.on('drill:yield', (p) => {
      const name = commodityName(p.commodityId);
      if (renderer3d) {
        renderer3d.notify('yield', { col: p.pos?.col ?? 0, row: p.pos?.row ?? 0, ore: p.commodityId, qty: p.qty });
      }
      pushLedgerLine('good', `+${p.qty} ${name} extracted.`);
      announce(`${p.qty} units of ${name} extracted.`);
    }));
    unsubs.push(ctx.bus.on('drill:gasHit', (p) => {
      if (renderer3d) renderer3d.notify('gasHit', { col: p.pos?.col ?? 0, row: p.pos?.row ?? 0 });
      pushLedgerLine('bad', 'Gas pocket breached — hull damaged.');
      announce(`Gas pocket breached. Hull damage ${p.dmg}.`);
      projDirty = true; // a breached pocket is a lost gas contact
    }));
    unsubs.push(ctx.bus.on('drill:warn', (p) => {
      pushLedgerLine(p.reason === 'cargoFull' ? 'bad' : 'warn', p.text);
      announce(p.text);
    }));
    unsubs.push(ctx.bus.on('drill:rockDepleted', (p) => {
      showBanner('depleted', 'Played out — no ore until it recovers', 'warn');
    }));
    unsubs.push(ctx.bus.on('drill:cargoFull', (p) => {
      if (renderer3d) renderer3d.notify('cargoFull');
      lastRefusal = p;
      const { banner } = drillHoldReadout(state, p);
      if (banner) showBanner('cargo', banner, 'bad');
    }));
    unsubs.push(ctx.bus.on('drill:chargePlanted', (p) => {
      if (renderer3d) renderer3d.notify('chargePlanted', { col: p.col, row: p.row });
      pushLedgerLine('warn', `Bore charge set at ${p.col},${p.row} — stand clear.`);
      announce('Charge set — stand clear.');
    }));
    unsubs.push(ctx.bus.on('drill:chargeBlast', (p) => {
      if (renderer3d) renderer3d.notify('chargeBlast', { col: p.col, row: p.row, cells: p.cells || [] });
      const cells = p.broken === 1 ? '1 cell' : `${p.broken || 0} cells`;
      const pockets = p.gasCount > 0 ? (p.gasCount === 1 ? ', 1 pocket vented' : `, ${p.gasCount} pockets vented`) : '';
      pushLedgerLine('info', `Charge cleared ${cells}${pockets}.`);
      projDirty = true;
    }));
    unsubs.push(ctx.bus.on('drill:backblast', (p) => {
      pushLedgerLine('bad', `Caught in your own blast — hull damage ${p.dmg}.`);
      announce(`Backblast. Hull damage ${p.dmg}.`);
    }));
    unsubs.push(ctx.bus.on('drill:rockCreak', (p) => {
      if (renderer3d) renderer3d.notify('rockCreak', { cells: p.cells || [] });
      pushLedgerLine('warn', `The roof is cracking — a ${p.span || 0}-cell span with open air above it. Leave a pillar.`);
      announce('The roof is cracking. Widen the hall again and it will fall.');
      projDirty = true;
    }));
    unsubs.push(ctx.bus.on('drill:caveIn', (p) => {
      if (renderer3d) renderer3d.notify('caveIn', { fell: p.fell || [], dropped: p.dropped || [] });
      pushLedgerLine('bad', `Cave-in — the roof dropped across the span. The rubble will have to be bored again.`);
      announce('Cave-in. The hall outgrew its roof.');
      projDirty = true;
    }));
    // A cell packed solid again. The event crosses with the field that already holds the block,
    // so the board re-reads that one cell.
    unsubs.push(ctx.bus.on('drill:fill', (p) => {
      if (!state.drill) return;
      if (renderer3d) renderer3d.notify('fill', { col: p.col, row: p.row });
      projDirty = true; // a new contact for the machines beside it
      lensDirty = true;
    }));
    unsubs.push(ctx.bus.on('drill:gasVent', (p) => {
      if (renderer3d) renderer3d.notify('gasVent', { col: p.col, row: p.row });
      pushLedgerLine('good', `Pocket vented open — a gas tap can still sip the seam.`);
      projDirty = true;
    }));
    unsubs.push(ctx.bus.on('drill:scanPulse', (p) => {
      if (renderer3d) renderer3d.notify('scanPulse');
      const result = p.contacts === 1 ? '1 contact' : `${p.contacts} contacts`;
      pushLedgerLine('info', `Survey resolved ${result}.`);
      announce(`Survey resolved ${result} within ${p.radius} cells.`);
    }));
    unsubs.push(ctx.bus.on('drill:break', (p) => {
      if (!state.drill) return;
      if (renderer3d) renderer3d.notify('break', { col: p.col, row: p.row });
      projDirty = true; // excavation changes contact rings
    }));
    unsubs.push(ctx.bus.on('drill:spark', (p) => {
      if (!state.drill) return;
      if (renderer3d) renderer3d.notify('spark', { col: p.col, row: p.row, type: p.type, ore: p.ore, bore: p.bore, bite: p.bite });
    }));
    for (const event of [
      'site:courierLaunched', 'site:courierDelivered',
      'site:courierLost', 'site:podBuilt', 'site:anchored',
    ]) {
      unsubs.push(ctx.bus.on(event, (p) => {
        // The claim can be created mid-session (first install) before a projection refresh has
        // resolved currentSiteId — re-resolve lazily so no receipt is dropped.
        if (!currentSiteId || p.siteId !== currentSiteId) refreshProjection();
        if (!currentSiteId || p.siteId !== currentSiteId) return;
        projDirty = true;
        inspElapsed = 10;
        syncLedgerFromSite();
        if (event === 'site:anchored') {
          clearBanner('unanchored');
          announce(anchoredClaimAnnouncement(site()));
        }
      }));
    }

    // Claim-survey milestones (PQ-024). Detection and completion warn about volatility BEFORE the
    // player commits; commitment and first real output are durable site receipts. One voice:
    // everything routes through the screen's single announcer + the ledger buffer.
    unsubs.push(ctx.bus.on('site:surveyDetected', (p) => {
      if (!p || p.asteroidId !== asteroidId()) return;
      const label = formationLabel(p.material);
      pushLedgerLine('info', `Survey: ${label} detected — assaying ${p.cellsTotal} cells.`);
      announce(`Survey detected a ${label}. Assay is volatile — stake a machine on this rock to keep it.`);
      inspElapsed = 10;
    }));
    unsubs.push(ctx.bus.on('site:surveyComplete', (p) => {
      if (!p || p.asteroidId !== asteroidId()) return;
      pushLedgerLine('good', `Survey complete — ${p.cellsTotal} cells assayed. Stake a machine to keep this record.`);
      announce('Formation fully assayed. Stake a machine to commit the survey record.');
      inspElapsed = 10;
    }));
    unsubs.push(ctx.bus.on('site:surveyCommitted', (p) => {
      if (!p) return;
      // A Core can be the first machine on this rock. In that path the owner emits the committed
      // survey before site:anchored, so currentSiteId has not been resolved by the screen yet.
      // Resolve through the live owner just like the general site event path above rather than
      // dropping the player-visible commitment receipt.
      if (!currentSiteId || p.siteId !== currentSiteId) refreshProjection();
      if (!currentSiteId || p.siteId !== currentSiteId) return;
      pushLedgerLine('good', `Survey committed — ${p.cellsTotal} formation cells recorded to the claim.`);
      projDirty = true;
      // Preserve the existing frame-batched DOM owners while forcing both surfaces on the next
      // screen frame instead of leaving the cold chips behind for their ordinary cadences.
      hudElapsed = 10;
      inspElapsed = 10;
    }));
    unsubs.push(ctx.bus.on('site:producing', (p) => {
      if (!p || p.siteId !== currentSiteId) return;
      pushLedgerLine('good', 'First real output — the site is producing. Exterior relay online.');
      announce('First real output recorded. The site is producing — exterior relay online.');
      projDirty = true;
      inspElapsed = 10;
    }));

    // The approach cam gives ~1.2 s between the commit and the push — spend it on the
    // WebGLRenderer instead of paying context creation inside the approachCompleted frame.
    // begin() still runs at onShow; a cancelled approach just leaves the context warm for the
    // next one (one renderer per mounted screen either way).
    unsubs.push(ctx.bus.on('drill:approachStarted', () => {
      try { ensureRenderer3d(); } catch (e) { console.error(e); }
    }));

    function syncLedgerFromSite() {
      const s = site();
      if (!s || !s.ledger.length) return;
      const latest = s.ledger[0];
      pushLedgerLine(latest.kind === 'bad' ? 'bad' : latest.kind === 'warn' ? 'warn' : latest.kind === 'good' ? 'good' : 'info', latest.text, latest.t);
    }

    // Re-entering an established site seeds its recent history for the ledger drawer (.07).
    function seedLedgerFromSite() {
      const s = site();
      if (!s || !s.ledger.length) return;
      for (const entry of s.ledger.slice(0, 8).reverse()) {
        pushLedgerLine(entry.kind === 'bad' ? 'bad' : entry.kind === 'warn' ? 'warn' : entry.kind === 'good' ? 'good' : 'info', entry.text, entry.t);
      }
    }

    // ---------- instruments ----------
    function setText(el, key, text) {
      if (!el || hudCache[key] === text) return;
      hudCache[key] = text;
      el.textContent = text;
    }
    function setCn(el, key, cn) {
      if (!el || hudCache[key] === cn) return;
      hudCache[key] = cn;
      el.className = cn;
    }
    function setBar(el, key, pct, cls) {
      if (!el) return;
      const v = `${Math.max(0, Math.min(100, pct)).toFixed(1)}|${cls}`;
      if (hudCache[key] === v) return;
      hudCache[key] = v;
      el.style.width = `${Math.max(0, Math.min(100, pct))}%`;
      el.className = `aw-gauge-fill ${cls}`.trim();
    }
    // ORRERY Surface 1 (F5): the value arc snaps to the reading and the ghost trails it on its
    // own slower CSS transition, so the delta between them is the recent direction of travel.
    function setArc(refs, key, pct, mode) {
      if (!refs) return;
      const v = Math.max(0, Math.min(100, pct));
      const sig = `${v.toFixed(1)}|${mode}`;
      if (hudCache[key] === sig) return;
      hudCache[key] = sig;
      const off = (ARC_LEN * (1 - v / 100)).toFixed(2);
      refs.value.style.strokeDashoffset = off;
      refs.ghost.style.strokeDashoffset = off;
      const p = arcPoint(v / 100);
      const cx = p.x.toFixed(1);
      const cy = p.y.toFixed(1);
      refs.head.setAttribute('cx', cx);
      refs.head.setAttribute('cy', cy);
      refs.headBloom.setAttribute('cx', cx);
      refs.headBloom.setAttribute('cy', cy);
      refs.arc.classList.toggle('warn', mode === 'warn');
      refs.arc.classList.toggle('bad', mode === 'bad');
    }

    function updateHud() {
      const d = state.drill;
      if (!d) return;
      let total = 0;
      for (const k in d.yieldLog) total += d.yieldLog[k] || 0;
      setText(hudEls.yield, 'y', `${total} units`);

      // hold gauge — mint → gold → coral as it fills (crest, law §6.1)
      const { pct, full, banner: holdBanner } = drillHoldReadout(state, lastRefusal);
      setBar(hudEls.holdFill, 'hb', pct, full ? 'full' : (pct >= 75 ? 'hot' : ''));
      if (!full) lastRefusal = null;
      if (holdBanner) showBanner('cargo', holdBanner, 'bad');
      else clearBanner('cargo');

      if (d.gasGuard && d.field?.[d.gasGuard.col]?.[d.gasGuard.row]?.type === 'gas') {
        if (bannerKind !== 'cargo') showBanner('gas', 'Gas ahead · press again to cut');
      } else clearBanner('gas');
      if (bannerKind == null && d.rockBudgetMax > 0 && d.rockBudget <= 0) {
        showBanner('depleted', 'Played out — no ore until it recovers');
      }

      // rig cluster — gauges confirm what the rover's body already shows (law §6.2)
      const temp = Math.round(d.drillTemp || 0);
      setText(hudEls.temp, 't', `${temp}%`);
      setArc(hudEls.tempArc, 'tb', temp, d.overheated ? 'bad' : (temp > 60 ? 'warn' : ''));
      setCn(hudEls.temp, 'tcn', d.overheated ? 'aw-gauge-val bad' : 'aw-gauge-val');
      const energy = Math.round(d.drillEnergy ?? 100);
      setText(hudEls.energy, 'e', `${energy}%`);
      setArc(hudEls.energyArc, 'eb', energy, d.energyDepleted || energy < 25 ? 'bad' : '');
      setCn(hudEls.energy, 'ecn', d.energyDepleted || energy < 25 ? 'aw-gauge-val bad' : 'aw-gauge-val');

      // claim-survey assay chip + claim chip (PQ-024): cold progress is volatile knowledge and
      // must be visible BEFORE the player commits; committed/producing read the durable record.
      const survey = siteSys ? siteSys.surveyStatusFor(asteroidId()) : null;
      let assayText = '';
      let assayCls = 'aw-chip';
      if (survey && survey.state === 'cold' && survey.material) {
        assayText = `Assay ${survey.revealed}/${survey.cells}`;
        assayCls = 'aw-chip bad'; // volatile — same risk voice as an unanchored claim
      } else if (survey && survey.state === 'cold') {
        assayText = 'No assay';
      } else if (survey && (survey.state === 'committed' || survey.state === 'producing')) {
        assayText = `Assay ${survey.cells} cells`;
        assayCls = 'aw-chip ok';
      }
      setText(hudEls.assay, 'as', assayText);
      setCn(hudEls.assay, 'ascn', assayCls);
      const assayHidden = !assayText;
      if (hudCache.assayHide !== assayHidden) {
        hudCache.assayHide = assayHidden;
        hudEls.assay.style.display = assayHidden ? 'none' : '';
      }

      // claim chip
      const s = site();
      const claimText = !s ? 'No claim'
        : (!s.anchored ? 'Unanchored' : (survey && survey.state === 'producing' ? 'Producing' : 'Anchored'));
      setText(hudEls.claim, 'dc', claimText);
      setCn(hudEls.claim, 'dccn', !s ? 'aw-chip' : (s.anchored ? 'aw-chip ok' : 'aw-chip bad'));
      // ORRERY Surface 1 (F3): no pill for the absence of a claim — the board + Lamp Key say it.
      const claimHidden = !s;
      if (hudCache.claimHide !== claimHidden) {
        hudCache.claimHide = claimHidden;
        hudEls.claim.style.display = claimHidden ? 'none' : '';
      }
      // An armed bore charge owns the alert slot: the live quote (cost, banked ore, spill,
      // hazards) re-quotes on the HUD cadence so the aim's verdict is visible before the
      // second R commits it — sighted players get the same numbers the announce line speaks.
      if (d.chargeArmed && typeof drillSys.chargePreview === 'function') {
        const pv = drillSys.chargePreview();
        const quote = pv && pv.ok
          ? chargeQuoteText(pv)
          : `Bore charge — ${chargeRefusalText(pv && pv.reason, pv && pv.cost)}`;
        const sev = !pv || !pv.ok ? 'bad' : ((pv.selfDanger || pv.gasCount > 0) ? 'warn' : 'good');
        if (quote) showBanner('charge', quote, sev);
      } else {
        clearBanner('charge');
      }

      // ORRERY Surface 1 (F1/F2): the staged rock + Lamp Key stand down once a site exists.
      syncEmptyState(!s);
      if (s && !s.anchored && bannerKind == null) {
        showBanner('unanchored', 'Unanchored — stake a machine before leaving', 'warn');
      } else if (s && s.anchored) {
        clearBanner('unanchored');
      }

      // §6.3: the palette earns, loses and re-prices its keys on the HUD's own cadence. Cheap —
      // the owner's runtime reconcile is dirty-flag guarded and the funding stores are read once.
      syncPalette();
      updateGuide();
    }

    // ---------- the lens model (law §6.4) ----------
    // An installed machine owns its cell's readout, followed by the placement ghost and tile.
    // Networks lost their card
    // with the context bay — a lane/cable is drawn ON the board (law §7), and naming it beside the
    // cursor would be the old bay in miniature.
    //
    // NOTE ON DATA: everything here is the plumbing the old inspector already used —
    // siteSys.machineAt / canInstall / surveyCellRole, drillSys.getTargetTelemetry /
    // getDrillTier, and the renderer's own cellAppearance so the swatch can never disagree with
    // the rock. Only the prose was deleted.
    function lensModel() {
      const d = state.drill;
      if (!d) return null;
      if (projDirty) refreshProjection();
      const build = controller.state.mode === MODES.BUILD;
      const cursor = inspectionCursor();
      if (!cursor) return null;
      const s = site();

      if (s && projection && siteSys) {
        const m = siteSys.machineAt(s, cursor.col, cursor.row);
        if (m) {
          const pm = projection.machines.find((x) => x.id === m.id);
          if (pm) return machineLensModel(pm);
        }
      }

      if (build && palette.selected && palette.selected.kind === 'machine') {
        const check = siteSys ? siteSys.canInstall({
          asteroidId: asteroidId(), defId: palette.selected.id,
          col: cursor.col, row: cursor.row, preview: true,
        }) : null;
        return ghostLensModel(palette.selected.id, check);
      }
      if (build && palette.selected && palette.selected.kind === 'fill' && siteSys
        && typeof siteSys.canPackFill === 'function') {
        return fillLensModel(siteSys.canPackFill({
          asteroidId: asteroidId(), col: cursor.col, row: cursor.row, preview: true,
        }));
      }

      if (!d.field) return null;
      const tile = d.field[cursor.col] && d.field[cursor.col][cursor.row];
      if (!tile) return null;
      const hook = canvas.__ast3d;
      // The renderer is the single source of truth for material identity and seam SIZE; the
      // articulation boolean it does not publish is probed against the live field with the
      // renderer's own body definition. No appearance hook (first frame) => classify from the tile.
      const appearance = hook && typeof hook.cellAppearance === 'function'
        ? hook.cellAppearance(cursor.col, cursor.row) : null;
      const splits = tile.type === 'vein' && tile.ore
        ? seamSplits(d.field, COLS, ROWS, cursor.col, cursor.row) : false;
      const cutPreview = s && siteSys && tile.type !== 'empty'
        ? siteSys.previewBreak(s.id, cursor.col, cursor.row)
        : null;
      const anomaly = projection && Array.isArray(projection.anomalies)
        ? projection.anomalies.find((a) => a.col === cursor.col && a.row === cursor.row) || null
        : null;
      return tileLensModel({
        tile,
        appearance,
        telemetry: tile.type !== 'empty' ? drillSys.getTargetTelemetry(cursor.col, cursor.row) : null,
        drillTier: drillSys.getDrillTier(),
        splits,
        // Claim-formation membership (PQ-024) survives the context bay as a ring on the swatch,
        // not as a sentence. This is the lens's only reader of the survey record.
        formation: siteSys
          ? siteSys.surveyCellRole(asteroidId(), tileIndex(cursor.col, cursor.row)) : null,
        cutPreview,
        anomaly,
      });
    }

    // Rebuild + place. Returns false when there is nothing to describe, which closes the card.
    // A not-yet-ready board also closes it: the card's anchor is the renderer's own cell
    // projection, and a half-up scene produced a clamped, clipped card in the walk.
    function renderLens() {
      if (!boardReady()) { hideLens(); return false; }
      const model = lensModel();
      if (!model) { hideLens(); return false; }
      const subject = lensSubject();
      const anchor = lensAnchor(subject);
      if (!anchor) { hideLens(); return false; }
      lens.render(model);
      lens.showAt(anchor.x, anchor.y, subject);
      lensDirty = false;
      return true;
    }

    // ---------- per-frame UI info handed to the 3D renderer ----------
    // Cursor + ghost validity are recomputed here (the shell owns siteSys) exactly as the 2D
    // render pass did per repaint; the renderer just draws what it is told.
    function buildUiFrame() {
      const mode = controller.state.mode;
      const cursor = inspectionCursor();
      let buildKind = null;
      let buildDefId = null;
      let canOk = false;
      let showMachineGhost = true;
      if (mode === MODES.BUILD && palette.selected) {
        buildKind = palette.selected.kind;
        if (buildKind === 'machine') {
          buildDefId = palette.selected.id;
          const check = siteSys ? siteSys.canInstall({
            asteroidId: asteroidId(), defId: buildDefId,
            col: controller.state.cursor.col, row: controller.state.cursor.row,
          }) : null;
          canOk = !!(check && check.ok);
          showMachineGhost = check?.reason !== 'occupied' && check?.reason !== 'rover-here';
        } else if (buildKind === 'fill') {
          const check = siteSys && typeof siteSys.canPackFill === 'function' ? siteSys.canPackFill({
            asteroidId: asteroidId(), col: controller.state.cursor.col, row: controller.state.cursor.row,
          }) : null;
          canOk = !!(check && check.ok);
        }
      }
      return { mode, cursor, buildKind, buildDefId, canOk, showMachineGhost, guidedRun };
    }

    // ---------- frame loop ----------
    // The 3D scene is continuously lit (emissive pulses, headlight, camera settle), so it renders
    // every frame while the screen is up.
    function frame(now) {
      rafId = requestUiFrame(frame);
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      if (!boardPublication.poll()) {
        controller.cancel();
        const status = boardPublication.status();
        const failure = status === 'target-lost'
          ? 'Mining target could not be confirmed — leave and select an asteroid again'
          : status === 'session-lost' ? 'Mining session ended — leave and try again'
            : status === 'rejected' ? 'Mining request declined — leave and try again' : null;
        showBanner('equipment', failure || 'Loading mining equipment…', failure ? 'bad' : 'warn');
        if (failure) hideLanding(); else showLanding('Opening the rock…');
        if (failure && entryFailure !== failure) announce(failure);
        entryFailure = failure;
        updateGuide();
        return;
      }
      entryFailure = null;
      const d = state.drill;
      if (!d) return;

      const readiness = renderer3d?.readiness?.();
      if (readiness && !readiness.ready) {
        controller.cancel();
        // Name the actual stage: once terrain is up the wait is the rig docking, not the rock.
        const stageText = readiness.failed
          ? 'Mining equipment unavailable — leave and reopen'
          : (readiness.terrain && !readiness.rover ? 'Docking the mining rig…' : 'Loading mining equipment…');
        showBanner('equipment', stageText, readiness.failed ? 'bad' : 'warn');
        if (readiness.failed) hideLanding();
        else showLanding(readiness.terrain && !readiness.rover ? 'Setting the rover down…' : 'Opening the rock…');
      } else { clearBanner('equipment'); hideLanding(); }
      controller.tick(dt);
      pumpWorkbench(dt);
      refreshProjectionIfIdentityShifted();
      if (renderer3d) renderer3d.render(dt, now / 1000, buildUiFrame());
      hudElapsed += dt;
      if (hudElapsed >= 0.15) {
        if (projDirty) refreshProjection();
        updateHud();
        hudElapsed = 0;
      }
      // ---- §6.6 drawers: an open sheet re-reads on a slow cadence ----
      // Half a second is bookkeeping speed. Faster would spend the frame budget rebuilding
      // rows nobody is watching change; it also rides the same clock as the screen, so it
      // cannot tick into a torn-down session.
      drawerElapsed += dt;
      if (drawerTab !== null && drawerElapsed >= 0.5) refreshDrawer();
      // ---- cursor lens (law §6.4) ----
      // The hover delay is spent here rather than on a timer, so it pauses with the screen and
      // cannot fire a card into a torn-down session.
      inspElapsed += dt;
      if (lensDelay >= 0 && !lens.visible) {
        lensDelay -= dt;
        if (lensDelay <= 0) { lensDelay = -1; renderLens(); }
      } else if (lens.visible && (lensDirty || inspElapsed >= 0.5)) {
        // Live values (bore progress, machine status) keep the open card honest.
        renderLens();
        inspElapsed = 0;
      }
    }

    // ---------- lifecycle ----------
    const ensureRenderer3d = () => {
      if (renderer3d) return;
      renderer3d = createAsteroidRenderer3d({
        canvas,
        wrapEl: stage,
        drillSys,
        getDrill: () => state.drill,
        getSite: site,
        getProjection: () => projection,
        canInstall: (request) => siteSys?.canInstall(request),
      });
    };
    const startSession = () => {
      const pendingId = (state.ui && state.ui.pendingDrillAsteroidId) || null;
      if (state.ui) state.ui.pendingDrillAsteroidId = null;
      if (!pendingId || !drillSys) return;

      // Every visible session owns a token. Replies from a prior worker session must not be
      // allowed to settle UI after this point, even when the same asteroid is reopened.
      sessionGate.begin();
      endRequested = false;
      workbenchPending = false;
      workbenchQueuedDt = 0;
      workbenchSiteId = null;
      currentSiteId = null;
      screen._active = true;

      guidedRun = null;
      disarmReturn();
      controller.cancel();
      controller.setMode(MODES.DRIVE);
      wrap.dataset.mode = 'drive'; // setMode is a no-op when it is already DRIVE
      wrap.dataset.session = 'live'; // the hold scale + yield only exist once a session does (F6)
      guideToggle.hidden = false;    // advice has a session to teach again
      delete wrap.dataset.cursor;    // a new session has aimed at nothing yet
      hudElapsed = 0;
      inspElapsed = 0;
      // A fresh session has no pointer on the board yet, and law §2.5 counts the default drive
      // view with no hover: the lens starts closed and stays closed until someone hovers.
      lensPointer = null;
      lensDelay = -1;
      lensDirty = true;
      lens.hide();
      for (const k of Object.keys(hudCache)) delete hudCache[k];
      motionReduce = prefersReducedMotion({
        motionReduce: !!(state.settings && state.settings.video && state.settings.video.motionReduce),
      });
      bannerKind = null;
      lastRefusal = null;
      entryFailure = null;
      alertEl.textContent = '';
      alertEl.className = 'aw-alert';
      lastLedgerText = null;
      ledgerBuffer.length = 0;
      // Law §2.5 counts the DEFAULT drive view: a session always starts with every drawer shut.
      forceCloseDrawer();
      drawerElapsed = 0;
      siteZoomHold = false;
      transferQty = 5;

      const requestId = `mining-screen-${++miningRequestSequence}`;
      boardPublication.request(pendingId, requestId);
      const beginResult = drillSys.begin(pendingId, boardPublication.requestIdentity());
      if (beginResult === false) boardPublication.reject(requestId);
      const astId = pendingId;
      hudEls.siteName = nameEl;
      nameEl.textContent = rockName(astId);
      projDirty = true;
      // INPUT FIRST, PIXELS SECOND. These used to be registered after the renderer was built, so
      // any throw inside scene construction left a screen with no keys at all — not even Escape,
      // which is the difference between "the mine looks wrong" and "the game is stuck". Every
      // handler below already null-guards `renderer3d`, so binding early is free.
      document.addEventListener('keydown', onKeyDown, true);
      window.addEventListener('keyup', onKeyUp);
      window.addEventListener('blur', onWindowBlur);
      canvas.addEventListener('mousemove', onMouseMove);
      canvas.addEventListener('mouseleave', onMouseLeave);
      canvas.addEventListener('mousedown', onMouseDown);
      window.addEventListener('mouseup', onMouseUp);
      canvas.addEventListener('contextmenu', onContextMenu);
      canvas.addEventListener('wheel', onWheel, { passive: false });
      document.addEventListener('mousedown', onDocMouseDown, true);

      // One renderer (one WebGL context) per mounted screen; each session rebuilds its scene
      // from the live field.
      ensureRenderer3d();
      boardPublication.poll();
      // Re-entering an already-built site must not replay the §9 first-Core settle: the palette is
      // simply there, the way it was when you left. Only a Core landing DURING a session animates.
      paletteSettleAllowed = false;
      palette.setMotionReduce(motionReduce);
      updateHud();
      paletteSettleAllowed = true;
      const s = site();
      if (s && !s.anchored) {
        showBanner('unanchored', 'Unanchored — stake a machine before leaving', 'warn');
      }

      last = performance.now();
      cancelUiFrame(rafId);
      rafId = requestUiFrame(frame);
      requestUiFrame(() => canvas.focus({ preventScroll: true }));
      this._active = true;
    };

    const stopSession = () => {
      // Invalidate first so a reply racing this teardown cannot run its screen callback. Clear
      // queued time as well: it belongs to the closed session and must never become a new-session
      // workbench RPC. The active check only gates the DOM/listener teardown below.
      sessionGate.invalidate();
      const request = boardPublication.requestIdentity();
      boardPublication.invalidate();
      workbenchPending = false;
      workbenchQueuedDt = 0;
      workbenchSiteId = null;
      currentSiteId = null;
      if (!screen._active) return;
      screen._active = false;
      cancelUiFrame(rafId);
      controller.cancel();
      delete wrap.dataset.session;
      guideToggle.hidden = true; // the cold screen teaches nothing (F6)
      emptyLayer.hidden = false;
      emptyRock.style.display = '';
      hideLens();
      forceCloseDrawer(); // never leave a sheet — or its close timer — running past the session
      siteZoomHold = false;
      palette.unmount();
      document.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onWindowBlur);
      canvas.removeEventListener('mousemove', onMouseMove);
      canvas.removeEventListener('mouseleave', onMouseLeave);
      canvas.removeEventListener('mousedown', onMouseDown);
      window.removeEventListener('mouseup', onMouseUp);
      canvas.removeEventListener('contextmenu', onContextMenu);
      canvas.removeEventListener('wheel', onWheel);
      document.removeEventListener('mousedown', onDocMouseDown, true);
      if (!endRequested && request && drillSys) {
        endRequested = true;
        drillSys.end({ requestId: request.requestId });
      }
    };

    function exit(reason = 'retracted') {
      const d = boardPublication.ownsSession() ? state.drill : null;
      const request = boardPublication.requestIdentity();
      // end() cooks a paid charge off against the live field before the session closes, so the
      // report must read the result it returns — a pre-detonation snapshot would drop blast ore.
      const result = !endRequested && request && drillSys
        ? drillSys.end({ reason, requestId: request.requestId }) : null;
      endRequested = true;
      const yields = result ? { ...result.yieldLog } : (d ? { ...d.yieldLog } : {});
      const total = Object.values(yields).reduce((a, b) => a + b, 0);
      // A claimed rock says what it amounts to as the rover lifts out: its trade, how well it
      // was dug and what it makes. The same summary heads its card in the belt view.
      let parting = null;
      let partingCard = null;
      // Read now: the session, and with it currentSiteId, is gone by the time the fade ends.
      const partingSiteId = currentSiteId;
      try {
        const site = currentSiteId && siteSys && typeof siteSys.getSite === 'function' ? siteSys.getSite(currentSiteId) : null;
        if (site && site.anchored && typeof siteSys.sectorNetworkProjection === 'function') {
          const node = (siteSys.sectorNetworkProjection(site.sectorId).sites || []).find((s) => s.siteId === site.id);
          if (node && node.report) {
            parting = `${rockName(site.asteroidId)}. ${rockReportSentence(node.report)}`;
            partingCard = { name: rockName(site.asteroidId), lines: rockReportLines(node.report, { nameOf: rockName }) };
          }
        }
      } catch (_) { parting = null; partingCard = null; }
      const fade = document.getElementById('sf-dock-overlay');
      if (fade) {
        fade.hidden = false;
        fade.setAttribute('aria-hidden', 'false');
        fade.style.pointerEvents = 'auto';
        requestUiFrame(() => fade.classList.add('active'));
      }
      const camCtrl = state.render && state.render.cameraCtrl;
      if (camCtrl && typeof camCtrl.pushZoom === 'function') camCtrl.pushZoom(0.18, 0.7);
      setTimeout(() => {
        if (ctx.screenManager) ctx.screenManager.popScreen();
        // The rock's line rides the haul card. It is not also a flight notice: the flight glass
        // keeps prose off the cockpit by rule, and the target card names a claim there instead.
        // With nothing hauled the card still shows, once, whenever the rock's summary has changed
        // since the pilot last read it: the work done inside is summed up at the door.
        const seen = state.ui ? (state.ui.rockPartings || (state.ui.rockPartings = {})) : {};
        const changed = !!parting && !!partingSiteId && seen[partingSiteId] !== parting;
        if (total > 0 || changed) showSummary(yields, partingCard);
        if (parting && partingSiteId) seen[partingSiteId] = parting;
        if (state.ui) state.ui.lastRockParting = parting;
        setTimeout(() => {
          if (fade) {
            fade.classList.remove('active');
            setTimeout(() => {
              if (!fade.classList.contains('active')) {
                fade.style.pointerEvents = 'none';
                fade.setAttribute('aria-hidden', 'true');
                fade.hidden = true;
              }
            }, 420);
          }
        }, 50);
      }, 400);
    }

    function showSummary(yields, claim = null) {
      const root = document.getElementById('ui-root');
      if (!root) return;
      // One card at a time: a second trip out of a rock replaces the first card, never stacks on it.
      for (const old of root.querySelectorAll('.ast-summary-modal')) old.remove();
      const modal = document.createElement('div');
      modal.className = 'ast-summary-modal';
      modal.setAttribute('role', 'dialog');
      modal.setAttribute('aria-modal', 'true');
      modal.setAttribute('aria-label', 'Extraction report');
      const box = document.createElement('div');
      box.className = 'ast-summary-box';
      const t = document.createElement('div');
      t.className = 'title';
      const hauled = Object.values(yields || {}).some((q) => q > 0);
      t.textContent = hauled ? 'Extraction report' : `Your claim: ${claim ? claim.name : 'this rock'}`;
      box.appendChild(t);
      for (const [goodId, qty] of Object.entries(yields).filter(([, q]) => q > 0)) {
        const row = document.createElement('div');
        row.className = 'row';
        const name = document.createElement('span');
        name.textContent = `${commodityName(goodId)} × ${qty}`;
        const val = document.createElement('span');
        val.className = 'val';
        val.textContent = `+${qty} units`;
        row.append(name, val);
        box.appendChild(row);
      }
      // What the rock amounts to now: the same lines its card shows in the belt view.
      if (claim) {
        if (hauled) {
          const head = document.createElement('div');
          head.className = 'row ast-summary-claim';
          head.style.marginTop = '0.6rem';
          head.textContent = `Your claim: ${claim.name}`;
          box.appendChild(head);
        }
        for (const line of claim.lines) {
          const row = document.createElement('div');
          row.className = 'row ast-summary-claim';
          row.style.alignItems = 'baseline';
          row.style.gap = '0.75rem';
          const name = document.createElement('span');
          name.textContent = line.label;
          name.style.flex = '0 0 5.5rem';
          name.style.opacity = '0.7';
          const val = document.createElement('span');
          val.className = 'val';
          val.style.flex = '1 1 auto';
          val.style.textAlign = 'left';
          val.style.whiteSpace = 'normal';
          val.textContent = line.value;
          row.append(name, val);
          box.appendChild(row);
        }
      }
      const closeBtn = document.createElement('button');
      closeBtn.type = 'button';
      // The report's one verb is the kit's primary key. It mounts on #ui-root, outside
      // `.ast-screen`, so the old summary chrome does not paint it.
      closeBtn.className = 'fh-key fh-key--primary';
      closeBtn.textContent = hauled ? 'Close extraction report' : 'Back to the ship';
      closeBtn.setAttribute('aria-label', hauled ? 'Close extraction report' : 'Close and return to the ship');
      closeBtn.style.alignSelf = 'center';
      closeBtn.style.minWidth = '10rem';
      let lapse = 0;
      // The card's own keys (Tab, Enter, Space, Escape) work it; any other key is the pilot moving on.
      const onAnyKey = (e) => { if (!['Tab', 'Enter', ' ', 'Escape', 'Shift', 'Control', 'Alt'].includes(e.key)) close(); };
      const close = () => {
        clearTimeout(lapse);
        window.removeEventListener('keydown', onAnyKey, true);
        modal.classList.remove('active');
        setTimeout(() => modal.remove(), 250);
      };
      // A card with nothing hauled is a note, not a gate: it goes when the pilot does anything
      // else (a key that is not aimed at the card), and on its own after a few seconds.
      if (!hauled) {
        lapse = setTimeout(close, 9000);
        setTimeout(() => window.addEventListener('keydown', onAnyKey, true), 600);
      }
      closeBtn.addEventListener('click', close);
      modal.addEventListener('click', (e) => { if (e.target === modal) close(); });
      modal.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); }
        if (e.key === 'Tab') { e.preventDefault(); closeBtn.focus(); }
      });
      box.appendChild(closeBtn);
      modal.appendChild(box);
      root.appendChild(modal);
      setTimeout(() => {
        modal.classList.add('active');
        try { closeBtn.focus(); } catch { /* the report still closes from the pointer */ }
      }, 20);
    }

    this._startSession = startSession;
    this._cleanup = () => {
      stopSession();
      window.removeEventListener('resize', onEmptyResize);
      lens.destroy();
      palette.destroy();
      if (renderer3d) {
        try { renderer3d.dispose(); } catch (_) { /* GL teardown is best-effort */ }
        renderer3d = null;
      }
      for (const un of unsubs.splice(0)) { try { un(); } catch (_) { /* listener already gone */ } }
    };
    this._stopOnly = stopSession;
    this._refresh = (opts) => {
      // uiRoot.frame() calls refresh() ~3x/sec on the open screen with { periodic: true }. The
      // frame loop already re-reads the HUD on its own 150ms cadence and the identity probe
      // catches real site changes, so a periodic pass only re-derives an unchanged projection.
      // Real mutations (install, dismantle, lane paint, session start) mark projDirty themselves.
      if (opts && opts.periodic) return;
      projDirty = true;
      updateHud();
      // The old inspector rebuilt its whole (invisible) card every time; the lens only marks
      // itself stale — the frame loop rebuilds it if and only if it is actually on the glass.
      lensDirty = true;
    };
  },

  onShow() {
    if (this._active) return;
    const st = this._ctx && this._ctx.state;
    const pending = st && st.ui && st.ui.pendingDrillAsteroidId;
    if (!pending && this._ctx && this._ctx.screenManager) {
      // Session torn down underneath us (death → gameOver over the top). Same recovery as the
      // shipped drill screen: pop back to flight rather than freezing on a dead frame.
      this._ctx.screenManager.popScreen();
      return;
    }
    if (this._startSession) this._startSession();
  },
  onHide() { if (this._stopOnly) this._stopOnly(); },
  refresh(ctx, opts) { if (this._refresh) this._refresh(opts); },
};
