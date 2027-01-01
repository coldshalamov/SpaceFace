// src/ui/screens/automationPanel.js — Automation / passive-fleet screen (ARCHITECTURE §5, spec 09).
// Tabs: Drones / Traders / Outposts / Fleet. Reads the automation read model (+ static defs for the
// purchasable catalog). Buy / assign / order buttons emit ui:fleetOrder{shipId,order,targetRef}
// (the automation system is the sole handler — §4.4). Shows passive-income rate + a passive-cap
// bar derived from the active-income reference curve. READ-ONLY on state; emits intents only.
//
// Export: automationScreen  (id 'automation'). No 'three' import.

import { automationArt } from '../orrery/automationArt.js';
import { injectAutomationLayout } from '../orrery/automationLayouts.js';
import { DRONES, TRADERS, BUILDABLE_OUTPOSTS as OUTPOSTS, AUTO_BALANCE } from '../../data/automation.js';
import { MODULES } from '../../data/modules.js';
import { CLAIM_REFINERY_RECIPES } from '../../data/sites.js';
import { COMMODITIES , COMMODITY_BY_ID } from '../../data/commodities.js';
import { TECH_NODES } from '../../data/tech.js';
import {
  automationReadProjection, droneBayCapacityForState, droneRecoveryCost,
  normalizeAutomationRecordId,
} from '../../systems/automationReadModel.js';
import { claimBodies } from '../../systems/claimsReadModel.js';
import { seedCharterOffer, seedCharterRecord, SEED_CHARTER_STATION, SEED_CHARTER_SECTOR } from '../../systems/seedCharter.js';
import { describeProgrammedMinerOperation } from '../../systems/automationOperations.js';
import { outpostInputCapacity, outpostInputIds, outpostInputUsed, outpostLevel, outpostSaleExplanation,
  outpostTransferAccess, outpostUpgradeCost } from '../../systems/outpostOperations.js';
import { sellableCargoQuantity, slotFitFor } from '../../systems/cargo.js';
import { freeSlotCount } from '../../data/cargoSlots.js';
import { shipworksStationAccess } from '../../systems/shipworksAccess.js';
import { pluralWord, counted, formatCredits } from '../../core/numberFormat.js';
import { entitySpanHtml } from '../entityResolver.js';
import { enhanceSelects } from '../uiPrimitives.js';
import { MAP_FOCUS, openGalaxyMap } from '../mapAuthority.js';
import { laneInputWrite } from '../../core/simLaneCommands.js';
import { traderCycleLine } from './industryReadout.js';
import { paintLostAssets } from '../automationSummary.js';
import { injectOrrery } from '../orrery/tokens.js';
import { stagger, reducedMotion } from '../orrery/motion.js';
import { SECTORS } from '../../data/sectors.js';
import { MAX_PROGRAM_STEPS, MAX_PROGRAM_NAME_LENGTH, validateProgram } from '../../systems/alphabet.js';
import { escapeHtml } from '../views/identity.js';

const DRONE_DISPLAY_ORE_ID = 'cmdty_ore_iron';
const DRONE_DISPLAY_ORE_VALUE = (COMMODITY_BY_ID.get(DRONE_DISPLAY_ORE_ID) || {}).basePrice || 28;
const TECH_BY_ID = new Map(TECH_NODES.map((t) => [t.id, t]));
const STATION_NAMES = new Map(SECTORS.flatMap((sector) => (sector.stations || []).map((station) => [station.id, station.name])));

function fleetAssignmentForShip(ship, fleet) {
  return ship?.fleetAssignmentId == null ? null
    : (fleet || []).find((row) => row && row.id === ship.fleetAssignmentId) || null;
}

function trackedVesselAtBerth(state, ship) {
  const sj = state?.player?.shipjack || state?.shipjack;
  const v = ship?.vesselId && sj?.vesselsById?.[ship.vesselId];
  return !!(v && v.custodian === 'player' && v.defId === ship.defId && v.condition?.hull > 0
    && state.ui?.docked && v.location?.kind === 'berth' && v.location.stationId === state.ui.dockedStationId
    && !sj.yards?.[ship.vesselId] && !sj.fleetOperations?.[ship.vesselId]);
}

/** What a drone's ore is worth before upkeep; a depot program is paid by its own sale receipts. */
export function describeDroneEarnings(state, assetOrDef = {}) {
  const def = DRONES.find((d) => d.id === (assetOrDef.defId || assetOrDef.id)) || assetOrDef;
  const grossPerMin = (def.mineRate || 0) * 60 * DRONE_DISPLAY_ORE_VALUE * Math.max(1, assetOrDef.count || 1);
  if (assetOrDef.program?.kind === 'custom') return { settlement: 'throughput', grossPerMin: 0,
    text: 'Shipment sales · settled at the actual sale receipt' };
  if (assetOrDef.program?.templateId === 'mine_to_depot') {
    return { settlement: 'throughput', grossPerMin, text: 'Depot sales · settled at the actual sale receipt' };
  }
  // OVH-12: the shared ceiling is retired — output value is the honest figure.
  return { settlement: 'passive', grossPerMin,
    text: `Up to ${compactCr(Math.round(grossPerMin))} cr per minute before upkeep` };
}

function droneRecoveryText(state, drone) {
  if (!drone.recovery) return '';
  const station = STATION_NAMES.get(drone.recovery.stationId);
  if (drone.recovery.delivered) {
    return `Stranded Drone — delivered${station ? ` to ${station}` : ''}. Waiting for payment: ${droneRecoveryCost(state, drone).totalCr} cr for fuel and unpaid upkeep.`;
  }
  return station
    ? `Stranded Drone — tow to ${station}. Fuel and unpaid upkeep are charged on recovery.`
    : 'Stranded Drone — Tow to a station. Fuel and unpaid upkeep are charged on recovery.';
}

/** Escape a restored automation identity before placing it in an HTML data-ref attribute. */
export function automationRecordRefAttr(value, fallback = '') {
  return escapeHtml(normalizeAutomationRecordId(value, fallback) || '');
}

const PROGRAM_OPTIONS = Object.freeze([
  { value: '', label: 'Manual (mine → bank)', meta: 'Banks ore in the drone buffer; recall to cash out. The buffer ledger calls this "dead rock."' },
  { value: 'mine_to_depot', label: 'Mine → Haul → Sell', meta: 'Loops field mining into depot sales. The board names the stage that is actually stopping work — margin lives on whichever leg stalls.' },
  { value: 'patrol_guard', label: 'Guard Player', meta: 'Keeps the drone close as a defensive escort. It files every interdiction in the shift log, whether or not you read it.' },
  { value: 'scout_report', label: 'Scout → Report', meta: 'Tests beacon movement and a short overwatch loop.' },
]);

const TABS = [
  { id: 'drones',   label: 'Drones'   },
  { id: 'traders',  label: 'Traders'  },
  { id: 'outposts', label: 'Outposts' },
  { id: 'fleet',    label: 'Fleet'    },
];

export function describeAutomationPurchase(kind, def, state = {}) {
  if (!def) {
    return {
      state: 'missing',
      disabled: true,
      label: 'Unavailable',
      title: 'Select an automation asset to inspect purchase options.',
    };
  }
  const player = (state && state.player) || {};
  const researched = new Set(player.researchedNodes || []);
  const credits = Math.max(0, Number(player.credits) || 0);
  const assetName = prettyLabel(def.id);
  const cost = automationPurchaseCost(kind, def);

  if (kind === 'drone') {
    const tier = playerTierFromState(state);
    if ((def.tier || 1) > tier) {
      const req = techName(droneTierTechId(def.tier));
      return {
        state: 'tier',
        disabled: true,
        label: 'Research ' + req,
        title: assetName + ' requires drone tier ' + def.tier + ', unlocked by ' + req + '.',
      };
    }
    const bay = droneBayCapacityForState(state);
    if (bay.compatibleSlotCount <= 0) {
      return {
        state: 'drone_hull',
        disabled: true,
        label: bay.droneControlResearched ? 'Need L-utility hull' : 'Research + L-utility hull',
        title: bay.droneControlResearched
          ? 'Acquire or switch to a hull with an L utility slot, then fit Drone Bay L before deploying ' + assetName + '.'
          : 'Research Drone Control, then acquire or switch to a hull with an L utility slot and fit Drone Bay L before deploying ' + assetName + '.',
      };
    }
    if (!bay.droneControlResearched) {
      return {
        state: 'drone_tech',
        disabled: true,
        label: 'Research Drone Control',
        title: 'Research Drone Control before fitting Drone Bay L and deploying ' + assetName + '.',
      };
    }
    if (bay.capacity <= 0) {
      return {
        state: 'drone_bay',
        disabled: true,
        label: 'Fit Drone Bay L',
        title: 'Fit a Drone Bay L on the active ship before deploying ' + assetName + '.',
      };
    }
    if (bay.used >= bay.capacity) {
      return {
        state: 'drone_capacity',
        disabled: true,
        label: `Bay full ${bay.used}/${bay.capacity}`,
        title: `Active-ship Drone Bay capacity is full (${bay.used}/${bay.capacity}). Recall a drone or fit more capacity.`,
      };
    }
  } else if (kind === 'trader' && !researched.has('tech_autonomous_fleets')) {
    const req = techName('tech_autonomous_fleets');
    return {
      state: 'tech',
      disabled: true,
      label: 'Research ' + req,
      title: assetName + ' hiring requires ' + req + '.',
    };
  } else if (kind === 'outpost' && !researched.has('tech_outpost_charter')) {
    const req = techName('tech_outpost_charter');
    return {
      state: 'tech',
      disabled: true,
      label: 'Research ' + req,
      title: assetName + ' construction requires ' + req + '.',
    };
  }

  if (credits < cost) {
    const missing = Math.ceil(cost - credits);
    return {
      state: 'funding',
      disabled: true,
      label: 'Need ' + formatCredits(missing),
      title: assetName + ' costs ' + formatCredits(cost) + '. You need ' + formatCredits(missing, null, BARE) + ' more credits.',
    };
  }

  const verb = kind === 'trader' ? 'Hire' : kind === 'outpost' ? 'Build' : 'Buy';
  return {
    state: 'available',
    disabled: false,
    label: verb + ' ' + formatCredits(cost),
    title: verb + ' ' + assetName + ' for ' + formatCredits(cost) + '.',
  };
}

// Pure view model for the outpost flow strip. Production telemetry is authoritative for live
// throughput; authored recipes only explain its ratios. A legacy save with no telemetry stays
// explicitly pending instead of presenting the theoretical rate as observed output.
export function describeOutpostOperation(outpost = {}, def = {}) {
  const production = outpost.production && typeof outpost.production === 'object'
    ? outpost.production
    : null;
  const recipe = (def && def.recipe) || outpost.recipe || null;
  const book = recipe && recipe.book === 'claim_refinery' ? CLAIM_REFINERY_RECIPES : null;
  // Book-driven refineries report the recipe they actually ran on the production ledger; a
  // legacy ledger without that stamp shows the goods it consumed, and a cold one shows the
  // book's first recipe as the line's shape.
  const activeBookRecipe = book
    ? (book.find((r) => production && r.id === production.recipeId) || null)
    : null;
  let recipeInputs;
  if (activeBookRecipe) {
    recipeInputs = Object.entries(activeBookRecipe.inputs);
  } else if (book) {
    const flowed = new Set([
      ...Object.keys((production && production.consumedByGood) || {}),
      ...Object.keys((production && production.missingByGood) || {}),
    ]);
    if (flowed.size) {
      const outRecipe = book.find((r) => Object.keys(r.output)[0] === (production && production.outputGoodId));
      recipeInputs = [...flowed].map((id) => [id, (outRecipe && outRecipe.inputs[id]) || 1]);
    } else {
      recipeInputs = Object.entries(book[0].inputs);
    }
  } else {
    recipeInputs = recipe && recipe.inputs && typeof recipe.inputs === 'object'
      ? Object.entries(recipe.inputs)
        .filter(([, amount]) => Number(amount) > 0)
        .sort(([left], [right]) => String(left).localeCompare(String(right)))
      : [];
  }
  const recipeOutput = (activeBookRecipe || recipe) && (activeBookRecipe || recipe).output
    && typeof (activeBookRecipe || recipe).output === 'object'
    ? Object.entries((activeBookRecipe || recipe).output).find(([, amount]) => Number(amount) > 0)
    : null;
  const outputPerBatch = recipeOutput ? Number(recipeOutput[1]) : 1;
  const outputGoodId = (production && production.outputGoodId)
    || (recipeOutput && recipeOutput[0])
    || (recipe && recipe.passive ? 'credits' : null);
  const observedActualRate = finiteNumber(production && production.actualRate);
  const requestedRate = finiteNumber(production && production.requestedRate);
  const hasTelemetry = observedActualRate != null && requestedRate != null;
  const rawStatus = String(outpost.status || (production && production.status) || '').toLowerCase();

  let state = 'pending';
  if (rawStatus === 'distressed') state = 'distressed';
  else if (rawStatus === 'raided') state = 'raided';
  else if (rawStatus === 'storage_full') state = 'storage_full';
  else if (rawStatus === 'starved') state = 'starved';
  else if (hasTelemetry && (rawStatus === 'producing' || (production && production.status === 'producing'))) state = 'producing';

  // Distress, raids, and a full output bay stop the line even if their last telemetry sample was
  // recorded while producing. The status is newer authority than that stale sample.
  const lineStopped = state === 'distressed' || state === 'raided' || state === 'storage_full';
  const actualRate = lineStopped ? 0 : hasTelemetry ? observedActualRate : null;
  const limitingGoodId = (production && production.limitingGoodId)
    || firstPositiveKey(production && production.missingByGood);
  const limitingLabel = limitingGoodId ? commodityName(limitingGoodId) : null;

  let statusLabel = 'Awaiting telemetry';
  let detail = 'Production telemetry will appear after the next simulation update.';
  let tone = 'neutral';
  if (state === 'producing') {
    statusLabel = 'Producing';
    detail = recipe && recipe.passive
      ? 'Passive output is flowing into local storage.'
      : 'Feedstock is reaching the line and output is accumulating.';
    tone = 'ok';
  } else if (state === 'starved') {
    statusLabel = limitingLabel ? `Starved: ${limitingLabel}` : 'Starved';
    detail = limitingLabel
      ? `${limitingLabel} feed is short. Bring it within 450 m.`
      : 'Inputs are not arriving. Bring feedstock within 450 m.';
    tone = 'warn';
  } else if (state === 'storage_full') {
    statusLabel = 'Storage full';
    detail = `Output bay is full. ${outpostSaleExplanation(outpost)}`;
    tone = 'warn';
  } else if (state === 'raided') {
    statusLabel = 'Raided';
    detail = 'Production is paused during raid recovery.';
    tone = 'bad';
  } else if (state === 'distressed') {
    statusLabel = 'Distressed';
    detail = 'Production halted while upkeep is unpaid.';
    tone = 'bad';
  }

  const inputs = recipeInputs.map(([goodId, amountPerBatchRaw]) => {
    const amountPerBatch = Number(amountPerBatchRaw);
    const perMinute = actualRate != null && outputPerBatch > 0
      ? roundFlow((actualRate * amountPerBatch / outputPerBatch) * 60)
      : null;
    return {
      goodId,
      label: commodityName(goodId),
      actualPerMin: perMinute,
      stored: Math.max(0, Number(outpost.inputStock?.[goodId]) || 0),
      short: !!(production && Number(production.missingByGood && production.missingByGood[goodId]) > 0),
    };
  });
  const output = {
    goodId: outputGoodId,
    label: outputGoodId === 'credits' ? 'Credits' : commodityName(outputGoodId),
    actualPerMin: actualRate == null ? null : roundFlow(actualRate * 60),
    targetPerMin: requestedRate == null ? null : roundFlow(requestedRate * 60),
    unit: outputGoodId === 'credits' ? 'cr per minute' : 'units per minute',
  };
  const capacity = Math.max(0, Number(outpost.storageCap != null ? outpost.storageCap : def.storageCap) || 0);
  const stored = Math.max(0, Number(outpost.storage) || 0);
  const storage = {
    stored: Math.round(stored),
    capacity: Math.round(capacity),
    unit: outputGoodId === 'credits' ? 'cr' : 'u',
    fill: capacity > 0 ? Math.max(0, Math.min(1, stored / capacity)) : 0,
  };

  let feeders;
  if (recipe && recipe.passive) {
    feeders = { state: 'not-needed', count: 0, label: 'No feedstock required', availability: 'Self-contained' };
  } else {
    const feederCount = finiteNumber(production && production.localFeeders);
    if (feederCount == null) {
      feeders = { state: 'pending', count: null, label: 'Feeder telemetry pending', availability: 'Availability pending' };
    } else {
      const count = Math.max(0, Math.floor(feederCount));
      const storedInputs = outpostInputUsed(outpost);
      const feederState = state === 'starved' ? 'short' : count > 0 || storedInputs > 0 ? 'linked' : 'none';
      feeders = {
        state: feederState,
        count,
        label: storedInputs > 0 ? `${displayFlowNumber(storedInputs)} input units stored`
          : count === 1 ? '1 local feeder detected' : `${count || 'No'} local feeders detected`,
        availability: feederState === 'short' ? 'Feed unavailable' : feederState === 'linked' ? 'Feed linked' : 'No feed linked',
      };
    }
  }

  const inputSummary = inputs.length
    ? inputs.map((entry) => `${entry.label} ${spokenRate(entry.actualPerMin, 'units per minute')}`).join(', ')
    : 'no feedstock required';
  const outputSummary = `${output.label} ${spokenComparisonRate(output.actualPerMin, output.targetPerMin, outputGoodId === 'credits' ? 'credits per minute' : 'units per minute')}`;
  const accessibleSummary = `${statusLabel}. Input draw: ${inputSummary}. Output: ${outputSummary}. Storage ${storage.stored} of ${storage.capacity} ${outputGoodId === 'credits' ? 'credits' : 'units'}. ${feeders.label}; ${feeders.availability}. ${detail}`;

  return { state, tone, statusLabel, detail, inputs, output, storage, feeders, accessibleSummary };
}

/** The bare figure, for a line that words its own unit. */
const BARE = Object.freeze({ bare: true });

export const automationScreen = {
  id: 'automation',
  _ctx: null,
  _root: null,
  _tab: 'drones',
  _els: null,
  _bodySig: '',

  mount(rootEl, ctx) {
    injectAutomationLayout();
    injectOrrery(); // the arrival rise (.orr-rise) rides the orrery token sheet
    this._ctx = ctx;
    this._root = rootEl;
    rootEl.id = 'sf-automation';
    rootEl.innerHTML = `
      <div class="au-head">
        <div class="au-top">
          <div class="au-title">Automation</div>
          <div class="au-top-right">
            <div class="au-credits"><span data-cr>0</span> cr</div>
            <button class="au-close" type="button" data-close aria-label="Close operations board">Close</button>
          </div>
        </div>
        <div class="au-income">
          <svg class="au-gauge" data-gauge viewBox="0 0 64 40" aria-hidden="true" focusable="false">
            <path class="au-gauge__track" d="M 6 34 A 26 26 0 0 1 58 34" pathLength="100" />
            <path class="au-gauge__ghost" data-gaugeghost d="M 6 34 A 26 26 0 0 1 58 34" pathLength="100" />
            <path class="au-gauge__fill" data-gaugefill d="M 6 34 A 26 26 0 0 1 58 34" pathLength="100" />
            <g class="au-gauge__ticks">
              <line class="au-gauge__tick" x1="11" y1="18.7" x2="13.8" y2="20.8" />
              <line class="au-gauge__tick" x1="24" y1="9.3" x2="25.1" y2="12.6" />
              <line class="au-gauge__tick" x1="40" y1="9.3" x2="39" y2="12.6" />
              <line class="au-gauge__tick" x1="53" y1="18.7" x2="50.2" y2="20.8" />
              <line class="au-gauge__tick au-gauge__tick--ghost" x1="58" y1="34" x2="53" y2="34" />
            </g>
            <path class="au-gauge__needle" data-needle d="M32 34H12"/>
            <circle cx="32" cy="34" r="4" fill="#ffbf42" stroke="#08111b" stroke-width="1.5"/>
            <circle class="au-gauge__bead" data-gaugebead r="3" cx="6" cy="34" />
          </svg>
          <div class="au-meter">
            <span class="lbl">Estimated, after upkeep</span>
            <span class="val" data-rate>0 cr a minute</span>
            <span class="au-captxt" data-captxt></span>
          </div>
          <div class="au-flow" data-flow></div>
        </div>
        <div class="au-tabs" data-tabs>
          ${TABS.map((t) => `<button class="au-tab" data-tab="${t.id}">${t.label}<span class="au-tab__n" data-tab-n></span></button>`).join('')}
        </div>
      </div>
      <div class="au-body" data-body></div>`;
    const body = rootEl.querySelector('[data-body]');
    this._els = {
      cr: rootEl.querySelector('[data-cr]'),
      rate: rootEl.querySelector('[data-rate]'),
      gaugefill: rootEl.querySelector('[data-gaugefill]'),
      gaugeghost: rootEl.querySelector('[data-gaugeghost]'),
      needle: rootEl.querySelector('[data-needle]'),
      gaugebead: rootEl.querySelector('[data-gaugebead]'),
      captxt: rootEl.querySelector('[data-captxt]'),
      flow: rootEl.querySelector('[data-flow]'),
      body,
      tabs: Array.from(rootEl.querySelectorAll('[data-tab]')),
    };

    rootEl.querySelector('[data-tabs]').addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-tab]');
      if (btn && btn.dataset.tab !== this._tab) { this._tab = btn.dataset.tab; this.refresh(this._ctx, { forceBody: true }); }
    });

    const closeBtn = rootEl.querySelector('[data-close]');
    if (closeBtn) closeBtn.addEventListener('click', () => this._close());

    // one delegated listener for all action buttons in the body
    body.addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-act]');
      if (btn) this._onAction(btn.dataset.act, btn.dataset.ref, btn.dataset.kind);
    });
    // V2 §4 / cut-list #28: program dropdown change handler. Selector is tag-agnostic: since the
    // native select was replaced by the sf-select widget the element is a div carrying the same
    // data-act/data-ref/data-kind attributes and a .value property.
    body.addEventListener('change', (e) => {
      if (this._onLoopInput(e.target)) return;
      const sel = e.target.closest('[data-act="assignProgram"]');
      if (!sel) return;
      this._onAction('assignProgram', sel.dataset.ref, sel.dataset.kind, sel.value);
    });
    body.addEventListener('input', (e) => this._onLoopInput(e.target, false));
    this._listenProgramRejections();

    // Worker replies apply the fleet mirror before replaying this owner event.
    // Refresh the open panel from that mirror, not from the click's optimistic state.
    if (this._offFleetChanged) this._offFleetChanged();
    this._offFleetChanged = ctx?.bus?.on?.('automation:fleetChanged', (event) => {
      if (this._root && this._tab === 'fleet') this.refresh(this._ctx);
      const messages = {
        assigned: 'Wingman assigned. The hull remains yours and will deploy on sector entry.',
        released: 'Wingman returned to the hangar.',
        releaseRejected: 'Cannot return this wingman: its owned hull link is missing or ambiguous.',
        hullSaleRejected: 'Return the wingman to the hangar before selling its hull.',
        hullSwitchRejected: 'Return the wingman to the hangar before flying its hull.',
      };
      const refusal = { active: 'Your active hull cannot be assigned.', assigned: 'That hull is already assigned to the wing.',
        capacity: 'Fleet is at capacity.', missing: 'That owned hull is no longer available.', unavailable: 'Fleet assignment is unavailable.',
        tracked_vessel: 'Bring this tracked hull to this berth and finish any yard or recovery work before assigning it.',
        destroyed: 'This hull has no integrity. Switch to it at a berth and repair it before deploying.' };
      const text = event?.reason === 'destroyed' && event.action === 'released'
        ? 'Wingman lost; its owned hull remains with zero integrity.'
        : event?.reason === 'tracked_not_berthed' && event.action === 'releaseRejected'
          ? 'Bring this wingman to the receiving berth and stop before returning it.'
        : event?.action === 'assignmentRejected' ? (refusal[event.reason] || 'Fleet assignment was not accepted.') : messages[event?.action];
      if (text) ctx.bus.emit('toast', { text, kind: /Rejected$/.test(event.action) || event.reason === 'destroyed' ? 'warn' : 'good', ttl: 4000 });
    });

    // A finished trader cycle had no reader. The strip says what the receipt paid.
    if (this._offCycle) this._offCycle();
    this._cycleNote = '';
    if (ctx && ctx.bus && typeof ctx.bus.on === 'function') {
      const off = ctx.bus.on('automation:traderCycleCompleted', (payload) => {
        this._cycleNote = traderCycleLine(payload);
        const node = this._root && this._root.querySelector('[data-industry-cycle]');
        if (!node) return;
        node.hidden = !this._cycleNote;
        node.textContent = this._cycleNote;
      });
      if (typeof off === 'function') this._offCycle = off;
    }
  },

  onShow(ctx) {
    if (ctx) this._ctx = ctx;
    // Arrival pass (ORRERY §3.5): only an open choreographs; a signature-change re-render
    // while the board is open stays silent.
    this._arriving = true;
    this._tab = openingTab(this._auto(), this._tab);
    this.refresh(this._ctx, { forceBody: true });
    this._arriving = false;
  },
  onHide() { /* cached DOM retained */ },
  dispose() {
    if (this._offFleetChanged) this._offFleetChanged();
    this._offFleetChanged = null;
    if (this._offProgramRejected) this._offProgramRejected();
    if (this._offProgramAssigned) this._offProgramAssigned();
    this._offProgramRejected = this._offProgramAssigned = null;
    this._loopDraft = null;
    if (this._offCycle) this._offCycle();
    this._offCycle = null;
    this._root = null;
    this._ctx = null;
    this._els = null;
    this._bodySig = '';
    this._cycleNote = '';
  },

  // Pop back to whatever pushed us (pause menu in normal play). Mirrors codex.js's Close; ESC also
  // pops (input.js), but a visible exit keeps the screen self-explanatory (taste bar §7).
  _close() {
    const ctx = this._ctx;
    const ui = ctx && ctx.registry && ctx.registry.get && ctx.registry.get('ui');
    const mgr = (ctx && ctx.screenManager) || (ui && ui.screenManager) || null;
    if (mgr && typeof mgr.popScreen === 'function') { mgr.popScreen(); return; }
    if (ctx && ctx.bus) ctx.bus.emit('ui:popScreen', {});
  },

  refresh(ctx, opts = {}) {
    if (ctx) this._ctx = ctx;
    if (!this._root) return;
    this._syncHeader();
    this._syncTabs();
    const sig = this._bodySignature();
    if (opts.forceBody || sig !== this._bodySig) {
      this._bodySig = sig;
      this._renderBody();
    }
    // The persistent lost-assets list rides every refresh (the loss toast expires; this does not).
    const body = this._els && this._els.body;
    if (body && this._ctx && this._ctx.state) paintLostAssets(body, this._ctx.state);
  },

  // ---- internals ----------------------------------------------------------
  _auto() {
    return automationReadProjection(this._ctx.state);
  },

  _balance() {
    const a = this._auto();
    return a.balance || AUTO_BALANCE;
  },

  // Player progression tier — used to bound the passive cap and gate higher-tier assets.
  // Derived from droneTierCap (set by tech) so the panel matches what the player has unlocked.
  _playerTier() {
    const st = this._ctx.state;
    const cap = (st.player && st.player.droneTierCap) || 1;
    return Math.max(1, Math.min(5, cap));
  },

  // current passive rate: sum of net (income - upkeep) across deployed assets.
  _currentRatePerMin() {
    return summarizeAutomationOperations(this._ctx.state).netRatePerMin;
  },

  _syncHeader() {
    const st = this._ctx.state;
    const cr = this._els && this._els.cr;
    if (cr) cr.textContent = formatCredits(st.player && st.player.credits, null, BARE);

    const { grossRatePerMin: gross, upkeepPerMin: upkeep, netRatePerMin: rate } = summarizeAutomationOperations(this._ctx.state);
    const rateEl = this._els && this._els.rate;
    if (rateEl) {
      setRollingCounter(rateEl, `${formatCredits(Math.round(rate), null, BARE)} cr a minute`);
      rateEl.dataset.tone = Math.round(rate) < 0 ? 'bad' : '';
    }
    // The dial is the fleet's own income: gold is the share you keep, red the share upkeep takes.
    const kept = gross > 0 ? Math.max(0, Math.min(1, rate / gross)) * 100 : 0;
    const spent = upkeep > 0.5 ? 100 - kept : 0;
    const fill = this._els && this._els.gaugefill;
    if (fill) {
      fill.style.strokeDasharray = '100';
      fill.style.strokeDashoffset = String(100 - kept);
    }
    const ghost = this._els && this._els.gaugeghost;
    if (ghost) {
      ghost.style.strokeDasharray = `${spent.toFixed(1)} 100`;
      ghost.style.strokeDashoffset = String(-kept);
    }
    const bead = this._els && this._els.gaugebead;
    if (bead) {
      this._els.needle?.setAttribute('transform', `rotate(${(kept * 1.8).toFixed(2)} 32 34)`);
      const theta = (180 - kept * 1.8) * Math.PI / 180;
      bead.setAttribute('cx', (32 + 26 * Math.cos(theta)).toFixed(1));
      bead.setAttribute('cy', (34 - 26 * Math.sin(theta)).toFixed(1));
    }
    const captxt = this._els && this._els.captxt;
    if (captxt) captxt.textContent = upkeep > 0.5 ? `upkeep takes ${compactCr(upkeep)}` : 'no upkeep due';
    this._syncFlow();
  },

  // What each kind of machine earns before upkeep, and how many of it are out. Built once, updated
  // by value. Wingmen guard the others and earn nothing, so they have no place in it.
  _syncFlow() {
    const el = this._els && this._els.flow;
    if (!el) return;
    if (!el.dataset.built) {
      el.dataset.built = '1';
      el.setAttribute('role', 'img');
      el.innerHTML = [...EARNING_KINDS, 'purse'].map((kind) => `
        <div class="au-node" data-node="${kind}"><span class="au-node__t"><b data-n></b><i data-n-sub></i></span></div>`).join('');
    }
    const a = automationReadProjection(this._ctx.state);
    const rates = grossRatesByType(a);
    const gross = grossRatePerMinFromAutomation(a);
    const words = {
      drones: counted((a.drones || []).length, 'drone'), traders: counted((a.traders || []).length, 'trader'),
      outposts: counted((a.outposts || []).length, 'outpost'), purse: 'before upkeep',
    };
    for (const kind of [...EARNING_KINDS, 'purse']) {
      const node = el.querySelector(`[data-node="${kind}"]`);
      const rate = kind === 'purse' ? gross : rates[kind];
      node.dataset.live = rate ? '1' : '0';
      node.querySelector('[data-n]').textContent = compactCr(rate);
      node.querySelector('[data-n-sub]').textContent = words[kind];
    }
    el.setAttribute('aria-label', `Credits a minute before upkeep: ${EARNING_KINDS
      .map((kind) => `${Math.round(rates[kind])} from ${words[kind]}`).join(', ')}, ${Math.round(gross)} in all.`);
  },

  _syncTabs() {
    const tabs = (this._els && this._els.tabs) || [];
    for (const b of tabs) {
      b.classList.toggle('active', b.dataset.tab === this._tab);
      // The .active class is the only pressed-state channel otherwise; expose it to assistive tech.
      b.setAttribute('aria-pressed', String(b.dataset.tab === this._tab));
      const list = this._auto()[b.dataset.tab] || [];
      const n = b.querySelector('[data-tab-n]');
      if (n) n.textContent = list.length ? String(list.length) : '';
      if (list.some(hasStopped)) b.dataset.trouble = '1'; else delete b.dataset.trouble;
    }
  },

  _bodySignature() {
    const a = this._auto();
    const st = this._ctx.state;
    const player = st.player || {};
    const summary = summarizeAutomationOperations(st);
    const next = automationNextAction(st);
    const droneBay = droneBayCapacityForState(st);
    const parts = [
      this._tab,
      this._playerTier(),
      player.activeShipIndex || 0,
      Math.round(player.credits || 0),
      Math.round(summary.grossRatePerMin || 0),
      Math.round(summary.netRatePerMin || 0),
      Math.round(summary.upkeepPerMin || 0),
      Math.round(summary.totalPassiveEarnedLifetime || 0),
      next && next.tab,
      next && next.title,
      next && next.action,
      next && next.targetRef,
      seedCharterRecord(st)?.body || '',
      seedCharterOffer(st)?.atDesk || '',
      droneBay.bayCount,
      droneBay.compatibleSlotCount,
      droneBay.droneControlResearched,
      droneBay.capacity,
      droneBay.used,
    ];
    if (this._tab === 'drones') {
      for (const d of a.drones || []) {
        const program = d.program?.kind === 'custom' ? JSON.stringify(d.program) : d.program?.templateId;
        if (d.program?.kind === 'custom') parts.push(JSON.stringify(d.programState), JSON.stringify(d.shipment?.items), st.world?.currentSectorId);
        parts.push(d.id, d.defId, d.status, Math.round(d.buffer || 0), Math.round(d.fuel || 0), program || '',
          d.recovery?.reason, d.recovery?.sectorId, d.recovery?.stationId, d.recovery?.delivered,
          d.recovery ? droneRecoveryCost(st, d).totalCr : '',
          d.operation && d.operation.limitStage || '', d.operation && d.operation.operatingState || '',
          d.operation?.grossUnits, d.operation?.storedUnits, d.operation?.storedCap,
          d.operation?.lastSale?.credited, d.operation?.lastSale?.quantity,
          d.operation?.operatingCostPerMin, d.operation?.netThroughputPerMin,
          d.operation?.lastCycle && [
            d.operation.lastCycle.credited, d.operation.lastCycle.netCr,
            d.operation.lastCycle.minedUnits, d.operation.lastCycle.quantity,
            d.operation.lastCycle.heldUnits, d.operation.lastCycle.withdrawnUnits,
            d.operation.lastCycle.fuelUsed, d.operation.lastCycle.upkeepAccrued,
          ].join('|'));
      }
    } else if (this._tab === 'traders') {
      const hireUnlocked = (player.researchedNodes || []).includes('tech_autonomous_fleets');
      parts.push(hireUnlocked ? 1 : 0);
      parts.push(Math.floor((a.accumulators && a.accumulators.upkeepDebt) || 0));
      for (const t of a.traders || []) {
        const route = t.route ? `${t.route.from || ''}>${t.route.to || ''}` : '';
        parts.push(t.id, t.defId, t.status, route, Math.round(t.ratePerMin || 0),
          t.lastReceipt ? `${t.lastReceipt.n}:${Math.round(t.lastReceipt.credited || 0)}` : '');
      }
    } else if (this._tab === 'outposts') {
      const buildUnlocked = (player.researchedNodes || []).includes('tech_outpost_charter');
      parts.push(buildUnlocked ? 1 : 0);
      parts.push(Math.floor(a.accumulators?.upkeepDebt || 0));
      for (const o of a.outposts || []) {
        const production = o.production || {};
        parts.push(
          o.id,
          o.defId,
          o.status,
          o.sectorId || '',
          Math.round(o.storage || 0),
          Math.round(o.storageCap || 0),
          Math.round((o.ratePerMin || 0) * 100) / 100,
          production.status || '',
          production.outputGoodId || '',
          production.actualRate != null ? Math.round(production.actualRate * 1000) / 1000 : '',
          production.requestedRate != null ? Math.round(production.requestedRate * 1000) / 1000 : '',
          production.limitingGoodId || '',
          production.localFeeders != null ? production.localFeeders : '',
          Object.keys(production.missingByGood || {}).sort().join(','),
          o.autoSell ? 1 : 0,
          o.level || 1,
          o.saleStationId || '', o.saleBlock || '', o.lastSale?.id || '',
          outpostTransferAccess(st, o),
          Object.entries(o.inputStock || {}).sort().map(([good, qty]) => `${good}:${Math.floor(qty)}`).join(','),
        );
      }
    } else {
      const owned = player.ownedShips || [];
      parts.push(a.fleetCap || 0, owned.length);
      for (const fs of a.fleet || []) {
        parts.push(fs.id, fs.defId, fs.name || '', fs.status, fs.order || '', fs._liveId || '', fs.hullPct != null ? Math.round(fs.hullPct * 100) : '');
      }
      parts.push(player.activeShipIndex);
      for (let i = 0; i < owned.length; i++) parts.push(i, owned[i]?.defId, owned[i]?.name, owned[i]?.customName, owned[i]?.vesselId, owned[i]?.fleetAssignmentId);
    }
    return parts.join('|');
  },

  _renderBody() {
    const body = this._els && this._els.body;
    if (!body) return;
    const focusSnapshot = captureAutomationBodyFocus(body);
    const openOutpostDetails = this._tab === 'outposts'
      ? new Set(Array.from(body.querySelectorAll('details[data-outpost-detail][open], details[data-outpost-more][open]'),
          (d) => (d.dataset.outpostDetail ? 'detail:' : 'more:') + (d.dataset.outpostDetail || d.dataset.outpostMore)))
      : new Set();
    const frag = document.createDocumentFragment();
    this._renderOperationsBoard(frag);
    if (this._tab === 'drones') this._renderDrones(frag);
    else if (this._tab === 'traders') this._renderTraders(frag);
    else if (this._tab === 'outposts') this._renderOutposts(frag);
    else this._renderFleet(frag);
    body.replaceChildren(frag);
    // Arrival (ORRERY §3.5): the board's sections rise in turn on open; a later refresh
    // (no arriving pass) keeps the still so the entrance never replays.
    if (this._arriving && !reducedMotion()) {
      const units = Array.from(body.children);
      stagger(units, { base: 60, step: 45 });
      for (const unit of units) unit.classList.add('orr-rise');
    }
    // Swap any native <select> (drone program dropdowns) for the styled sf-select widget before
    // focus restore, so the restored focus lands on the live control.
    enhanceSelects(body);
    if (this._tab === 'outposts' && openOutpostDetails.size) {
      for (const details of body.querySelectorAll('details[data-outpost-detail], details[data-outpost-more]')) {
        const key = (details.dataset.outpostDetail ? 'detail:' : 'more:')
          + (details.dataset.outpostDetail || details.dataset.outpostMore);
        if (openOutpostDetails.has(key)) details.open = true;
      }
    }
    restoreAutomationBodyFocus(body, focusSnapshot);
  },

  _section(title) {
    const h = document.createElement('div');
    h.className = 'au-section-h';
    h.textContent = title;
    return h;
  },

  // The Operations Board's one line: what most wants the player, and the key that does it.
  _renderOperationsBoard(frag) {
    const next = automationNextAction(this._ctx.state);
    const action = next.action || 'switchTab';
    const actionTarget = next.targetRef != null ? next.targetRef : next.tab;
    const actionTitle = next.actionTitle || next.cta;
    const kindAttr = next.kind ? ` data-kind="${escapeHtml(next.kind)}"` : '';
    // A key that opens the tab already open would do nothing, so it is not offered.
    const button = action === 'switchTab' && next.tab === this._tab ? ''
      : `<button class="au-cta" data-focus-key="operations-next:${escapeHtml(action)}:${escapeHtml(actionTarget)}" data-act="${escapeHtml(action)}" data-ref="${escapeHtml(actionTarget)}"${kindAttr} data-why="${escapeHtml(actionTitle)}" aria-label="${escapeHtml(actionTitle)}">${escapeHtml(next.cta)}</button>`;
    const bar = document.createElement('div');
    bar.className = 'au-next';
    bar.dataset.tone = next.tone;
    bar.setAttribute('aria-label', 'Operations Board');
    bar.innerHTML = `
      <div class="au-next__words">
        <div class="au-next-title">${escapeHtml(next.title)}</div>
        <div class="au-next-body">${escapeHtml(next.body)}</div>
      </div>
      ${button}`;
    frag.appendChild(bar);
    const cycle = document.createElement('p');
    cycle.className = 'au-note';
    cycle.dataset.industryCycle = '1';
    cycle.textContent = this._cycleNote || '';
    cycle.hidden = !this._cycleNote;
    frag.appendChild(cycle);
  },

  _renderDrones(frag) {
    const a = this._auto();
    const owned = a.drones || [];
    const tier = this._playerTier();
    const droneBay = droneBayCapacityForState(this._ctx.state);

    frag.appendChild(this._section(`Deployed Drones (${droneBay.capacity ? `${owned.length}/${droneBay.capacity}` : owned.length})`));
    if (!owned.length) {
      frag.appendChild(emptyEl('No drones deployed. Buy a Mk1 near an asteroid field. If it runs dry it waits for fuel — the machine stays.'));
    } else {
      for (const d of owned) {
        const def = DRONES.find((x) => x.id === d.defId) || d;
        const buf = d.buffer != null ? d.buffer : 0;
        const bufCap = def.bufferCap || 1;
        const fuelPct = d.fuelMax ? (d.fuel || 0) / d.fuelMax : (def.fuelMax ? (d.fuel || 0) / def.fuelMax : 1);
        // V2 §4 / cut-list #28: program dropdown. Shows the drone's current alphabet template (or
        // Manual for the legacy mine-to-buffer loop). Switching emits assignProgram.
        const curTpl = (d.program && d.program.templateId) || '';
        const programOpts = PROGRAM_OPTIONS
          .map((opt) => `<option value="${escapeHtml(opt.value)}" ${d.program?.kind !== 'custom' && curTpl === opt.value ? 'selected' : ''}>${escapeHtml(opt.label)}</option>`)
          .join('');
        const custom = d.program?.kind === 'custom';
        const programBadge = custom ? ` <span class="au-program-badge">${escapeHtml(d.program.name)}</span>` : curTpl ? ` <span class="au-program-badge">${escapeHtml(programLabel(curTpl))}</span>` : '';
        const programMeta = custom ? 'Written loop · physical shipment handoffs and sales.' : curTpl ? programMetaText(curTpl) : PROGRAM_OPTIONS[0].meta;
        const earnings = describeDroneEarnings(this._ctx.state, d);
        const recoveryText = droneRecoveryText(this._ctx.state, d);
        const readout = curTpl === 'mine_to_depot' ? describeProgrammedMinerOperation(d, def) : null;
        const opsHtml = readout ? `
            <div class="au-miner-ops" data-state="${escapeHtml(readout.state)}" role="img" aria-label="${escapeHtml(readout.accessibleSummary)}">
              <div><span class="au-flow-k">Gross cut</span><strong>${escapeHtml(String(readout.grossUnits))} ${pluralWord(Number(readout.grossUnits), 'unit', 'units')}</strong></div>
              <div><span class="au-flow-k">Stored</span><strong>${escapeHtml(String(readout.stored))}/${escapeHtml(String(readout.cap))} ${pluralWord(Number(readout.cap), 'unit', 'units')}</strong></div>
              <div><span class="au-flow-k">Limit</span><strong class="au-operation-status ${escapeHtml(readout.tone)}">${escapeHtml(readout.statusLabel)}</strong></div>
              <div><span class="au-flow-k">Last sale</span><strong>${escapeHtml(readout.lastText)}</strong></div>
            </div>
            <div class="au-note">Operating cost ${escapeHtml(String(readout.operatingCostPerMin))} cr per minute · estimated net ${compactCr(readout.netThroughputPerMin)} per minute. ${escapeHtml(readout.reason)}</div>
            ${readout.cycleText ? `<div class="au-note">${escapeHtml(readout.cycleText)}</div>` : ''}`
          : curTpl || custom ? `<div class="au-note">${escapeHtml(programMeta)}</div>` : '';
        const stranded = d.status === 'stranded';
        const refuelBtn = stranded
          ? `<button class="au-refuel" data-act="refuel" data-ref="${automationRecordRefAttr(d.id, def.id)}" data-kind="drone">Refuel</button>`
          : '';
        const card = document.createElement('div');
        card.className = 'au-card';
        card.innerHTML = `
          ${automationArt(def.id)}
          <div class="grow">
            <div class="nm">${prettyId(def.id)} ${statusPill(d.status)}${programBadge}</div>
            <div class="meta">
              <span>tier ${def.tier}</span>
              <span>mine ${def.mineRate}/s</span>
              <span>${escapeHtml(earnings.text)}</span>
              <span>buffer ${Math.round(buf)}/${bufCap} ${miniBar(buf / bufCap)}</span>
              <span>fuel ${miniBar(fuelPct, true)}</span>
              <span>upkeep ${def.upkeepPerMin} per minute</span>
            </div>
            <div class="au-program-row">
              <span class="au-program-label">Program:</span>
              <select class="au-program" aria-label="Drone program" data-act="assignProgram" data-ref="${automationRecordRefAttr(d.id, def.id)}" data-kind="drone">${custom ? '<option value="custom" selected>Written loop</option>' : ''}${programOpts}</select>
              <button class="au-order" data-act="writeLoop" data-ref="${automationRecordRefAttr(d.id)}">${custom ? 'Edit loop' : 'Write loop'}</button>
            </div>
            ${opsHtml}
            ${custom ? `<div class="au-note" role="status">${escapeHtml(this._customProgramStatus(d))}</div>` : ''}
            ${!curTpl && !custom ? '<div class="au-note">Bank stored ore on Recall</div>' : ''}
            ${recoveryText ? `<div class="au-note">${escapeHtml(recoveryText)}</div>` : ''}
          </div>
          ${refuelBtn}
          ${d.recovery ? `<button class="au-order" data-act="locateDrone" data-ref="${automationRecordRefAttr(d.id, def.id)}" data-kind="drone">Locate drone</button>` : ''}
          <button class="au-order" data-act="recall" data-ref="${automationRecordRefAttr(d.id, def.id)}" data-kind="drone">Recall</button>`;
        frag.appendChild(card);
        if (this._loopDraft?.id === d.id) frag.appendChild(this._renderComposer(d));
      }
    }

    frag.appendChild(this._section('Buy a Drone'));
    for (const def of DRONES) {
      const locked = def.tier > tier;
      const purchase = describeAutomationPurchase('drone', def, this._ctx.state);
      const card = document.createElement('div');
      card.className = 'au-card au-shop au-shop--drones';
      card.innerHTML = `
        ${automationArt(def.id)}
        <div class="grow">
          <div class="nm">${prettyId(def.id)}${locked ? `<span class="au-locked au-locked--mark" data-why="Locked — requires drone tier ${def.tier}" aria-hidden="true"></span>` : ''}</div>
          <div class="meta">
            <span>mine ${def.mineRate}/s</span>
            <span>${escapeHtml(describeDroneEarnings(this._ctx.state, def).text)}</span>
            <span>buffer ${def.bufferCap}</span>
            <span>range ${def.deployRange}</span>
            <span>upkeep ${def.upkeepPerMin} per minute</span>
          </div>
          ${locked ? `<div class="au-note">Research logistics upgrades to unlock this heavier drone tier.</div>` : `<div class="au-note">${escapeHtml(def.id === DRONES[0].id && !owned.length ? 'Best first asset: low upkeep, visible in the field, recallable.' : def.note)}</div>`}
        </div>
        <button class="au-buy" data-act="buyDrone" data-ref="${automationRecordRefAttr(def.id)}" data-why="${escapeHtml(purchase.title)}" aria-label="${escapeHtml(purchase.title)}"${purchase.disabled ? ' disabled' : ''}>${escapeHtml(purchase.label)}</button>`;
      frag.appendChild(card);
    }
  },

  _renderTraders(frag) {
    const a = this._auto();
    const owned = a.traders || [];
    const st = this._ctx.state;
    const hireUnlocked = (st.player && st.player.researchedNodes || []).includes('tech_autonomous_fleets');

    const charterRecord = seedCharterRecord(st);
    if (charterRecord) {
      const card = document.createElement('div');
      card.className = 'au-card';
      card.innerHTML = `
        <div class="grow">
          <div class="nm">${escapeHtml(charterRecord.title)}</div>
          <div class="au-note">${escapeHtml(charterRecord.body)}</div>
        </div>`;
      frag.appendChild(card);
    }
    frag.appendChild(this._section(`Active Traders (${owned.length})`));
    if (!owned.length) {
      frag.appendChild(emptyEl(hireUnlocked
        ? 'No NPC traders hired. Hire one to buy low and sell high for you.'
        : 'No NPC traders hired. Research Autonomous Fleets, then hire haulers for managed trade routes.'));
    } else {
      for (const t of owned) {
        const def = TRADERS.find((x) => x.id === t.defId) || t;
        const card = document.createElement('div');
        card.className = 'au-card';
        const route = t.route ? escapeHtml(traderPortLine(t.route.from, t.route.to)) : 'idle (assign route)';
        const hot = Math.round((t.hotness || 0) * 100);
        const distressed = t.status === 'distressed';
        const arrears = Math.floor((a.accumulators && a.accumulators.upkeepDebt) || 0);
        const stallNote = distressed
          ? `Frozen: upkeep underpaid${arrears >= 1 ? ` (${arrears} cr arrears)` : ''}. Resume settles it now; otherwise the trader recovers on its own once credits cover upkeep.`
          : (t.route ? 'Reroute when heat rises or spreads collapse; escorts lower loss risk on dangerous lanes.' : 'Use Route to assign a profitable two-station lane.');
        const resumeBtn = distressed
          ? `<button class="au-refuel" data-act="resumeTrader" data-ref="${automationRecordRefAttr(t.id, def.id)}" data-kind="trader">Resume</button>`
          : '';
        const receiptLine = formatTraderReceipt(t);
        card.innerHTML = `
          ${automationArt(def.id)}
          <div class="grow">
            <div class="nm">${prettyId(def.id)} ${statusPill(t.status)}</div>
            <div class="meta">
              <span>cargo ${def.cargoVol} units</span>
              <span>cycle ${def.cycleTime}s</span>
              <span>route ${route}</span>
              <span>route heat ${hot}%</span>
              <span>upkeep ${def.upkeepPerMin} per minute</span>
            </div>
            <div class="au-note">${stallNote}</div>
            ${receiptLine ? `<div class="au-note">${receiptLine}</div>` : ''}
          </div>
          ${resumeBtn}
          <button class="au-order" data-act="assignRoute" data-ref="${automationRecordRefAttr(t.id, def.id)}" data-kind="trader">Route</button>
          <button class="au-recall" data-act="dismiss" data-ref="${automationRecordRefAttr(t.id, def.id)}" data-kind="trader">Dismiss</button>`;
        frag.appendChild(card);
      }
    }

    frag.appendChild(this._section('Hire a Trader'));
    if (!hireUnlocked) {
      frag.appendChild(lockedEl('NPC trader hiring requires Autonomous Fleets in the logistics tech branch.'));
    }
    const charter = seedCharterOffer(st);
    if (charter) {
      const credits = Math.max(0, Number(st.player && st.player.credits) || 0);
      const missing = Math.max(0, Math.ceil(charter.costCr - credits));
      const terms = `One fully crewed Hauler: ${formatCredits(charter.costCr)} once, ${charter.upkeepPerMin} cr per minute upkeep; ${charter.cycleTime}s per run. No fleet research needed or unlocked. The crew trades on live prices; a run can pay nothing, and the ship can be lost. Reroute or dismiss it from Traders.`;
      const why = !charter.atDesk ? 'One first-run charter is held at the Belt Outpost berth in Ceres — dock there to commission it.'
        : !charter.affordable ? `The crewed charter costs ${formatCredits(charter.costCr)}. You need ${formatCredits(missing, null, BARE)} more credits.`
        : 'Commission the one crewed Hauler charter held at this berth.';
      const card = document.createElement('div');
      card.className = 'au-card au-shop au-shop--traders';
      card.innerHTML = `
        <div class="grow">
          <div class="nm">Crewed Hauler Charter</div>
          <div class="meta">
            <span>cargo ${charter.cargoVol} units</span>
            <span>cycle ${charter.cycleTime}s</span>
            <span>upkeep ${charter.upkeepPerMin} per minute</span>
            <span>crewed · one offer</span>
          </div>
          <div class="au-note">${escapeHtml(terms)}</div>
        </div>
        ${!charter.atDesk
          ? `<button class="au-buy" data-act="openSeedCharterRoute" data-ref="traders" data-kind="trader" data-why="${escapeHtml(why)}" aria-label="${escapeHtml(why)}">Plot Belt Outpost</button>`
          : charter.affordable
            ? `<button class="au-buy" data-act="commissionSeedCharter" data-ref="traders" data-kind="trader" data-why="${escapeHtml(why)}" aria-label="${escapeHtml(why)}">Commission · ${formatCredits(charter.costCr)}</button>`
            : `<button class="au-buy" data-act="commissionSeedCharter" data-ref="traders" data-kind="trader" data-why="${escapeHtml(why)}" aria-label="${escapeHtml(why)}" disabled>Need ${formatCredits(missing)}</button>`}`;
      frag.appendChild(card);
    }
    for (const def of TRADERS) {
      const purchase = describeAutomationPurchase('trader', def, this._ctx.state);
      const card = document.createElement('div');
      card.className = 'au-card au-shop au-shop--traders';
      card.innerHTML = `
        ${automationArt(def.id)}
        <div class="grow">
          <div class="nm">${prettyId(def.id)}</div>
          <div class="meta">
            <span>cargo ${def.cargoVol} units</span>
            <span>cycle ${def.cycleTime}s</span>
            <span>eff ${Math.round(def.tradeEff * 100)}%</span>
            <span>loss/cycle ${Math.round(def.baseLossPerCycle * 100)}%</span>
            <span>upkeep ${def.upkeepPerMin} per minute</span>
          </div>
          <div class="au-note">${hireUnlocked ? 'Auto-picks a profitable route now; use Route later to reset heat and find a fresh spread.' : 'Unlocks after Autonomous Fleets research.'}</div>
        </div>
        <button class="au-buy" data-act="hireTrader" data-ref="${automationRecordRefAttr(def.id)}" data-why="${escapeHtml(purchase.title)}" aria-label="${escapeHtml(purchase.title)}"${purchase.disabled ? ' disabled' : ''}>${escapeHtml(purchase.label)}</button>`;
      frag.appendChild(card);
    }
  },

  _renderOutposts(frag) {
    const a = this._auto();
    const owned = a.outposts || [];
    const st = this._ctx.state;
    const buildUnlocked = (st.player && st.player.researchedNodes || []).includes('tech_outpost_charter');

    frag.appendChild(this._section(`Outposts (${owned.length})`));
    if (!owned.length) {
      frag.appendChild(emptyEl(buildUnlocked
        ? 'No outposts established. Build one in a sector you can defend to anchor long-term income.'
        : 'No outposts established. Research Outpost Charter after Autonomous Fleets to start sector ownership.'));
    } else {
      for (const o of [...owned].sort((x, y) => Number(hasStopped(y)) - Number(hasStopped(x)))) {
        const def = OUTPOSTS.find((x) => x.id === o.defId) || o;
        const operation = describeOutpostOperation(o, def);
        const level = outpostLevel(o), near = outpostTransferAccess(st, o);
        const passive = !!def.recipe?.passive;
        const upgradeCost = outpostUpgradeCost(o, def);
        const stopped = o.status === 'raided' || o.status === 'distressed';
        const ref = automationRecordRefAttr(o.id, def.id);
        const buyer = STATION_NAMES.get(o.saleStationId) || 'No buyer assigned';
        const saleText = o.lastSale
          ? `Last paid ${formatCredits(o.lastSale.credited)} · ${formatCredits(o.totalSaleCredits || 0)} so far`
          : o.totalSaleCredits > 0 ? `${formatCredits(o.totalSaleCredits)} so far` : 'Nothing sold yet';
        const accessHint = near || passive ? '' : 'Fly within 450 m to load or unload.';
        const inputGoods = outpostInputIds(o, def);
        const inputUsed = outpostInputUsed(o);
        const inputCap = outpostInputCapacity(o, def);
        const cargo = st.player?.cargo || {};
        const hasFeedstock = inputGoods.some((good) => sellableCargoQuantity(st, good) > 0);
        const outputGood = operation.output.goodId && operation.output.goodId !== 'credits' ? operation.output.goodId : null;
        const holdFitsOutput = !outputGood || slotFitFor(st, outputGood) >= 1;
        const arrears = Math.floor(a.accumulators?.upkeepDebt || 0);
        const supplyWhy = !near ? 'Fly within 450 m'
          : inputUsed >= inputCap ? 'Inputs full'
          : !hasFeedstock ? 'No feedstock in hold' : '';
        const collectWhy = !near ? 'Fly within 450 m'
          : o.storage < 1 ? 'Nothing stored'
          : !holdFitsOutput ? 'Hold is full' : '';
        const settleWhy = o.storage < 1 ? 'Nothing stored'
          : o.status === 'distressed' ? 'Pay arrears first'
          : o.status === 'raided' ? 'Raided' : '';
        const holdFreeSlots = freeSlotCount(cargo.slots, cargo.slotCount);
        const recoverWhy = !near ? 'Fly within 450 m'
          : inputUsed < 1 ? 'Nothing stored'
          : holdFreeSlots <= 0 ? 'Hold is full' : '';
        const upgradeWhy = stopped ? 'Facility stopped'
          : (st.player?.credits || 0) < upgradeCost ? 'Not enough credits' : '';
        const retireWhy = o.storage >= 1 || inputUsed >= 1 ? 'Collect and recover first' : '';
        const inputHtml = operation.inputs.length
          ? operation.inputs.map((input) => `
              <span class="au-flow-v">${entitySpanHtml('commodity:' + input.goodId, escapeHtml(input.label))} ${escapeHtml(rateText(input.actualPerMin, 'a minute'))}${input.short ? ' · short' : ''} · ${escapeHtml(displayFlowNumber(input.stored))} stored</span>`).join('')
          : '<span class="au-flow-v">Nothing, it runs by itself</span>';
        const outputRate = comparisonRateText(operation.output.actualPerMin, operation.output.targetPerMin, operation.output.unit);
        const storageText = `${displayFlowNumber(operation.storage.stored)}/${displayFlowNumber(operation.storage.capacity)} ${operation.output.goodId === 'credits' ? 'cr' : pluralWord(operation.storage.capacity, 'unit', 'units')} stored`;
        const card = document.createElement('div');
        card.className = 'au-card au-outpost';
        card.innerHTML = `
          ${automationArt(def.id)}
          <div class="grow">
            <div class="nm">${outpostDisplayName(def.id)} <span class="au-pill au-operation-status ${escapeHtml(operation.tone)}">${escapeHtml(operation.statusLabel)}</span> <span class="au-pill">${o.sectorId ? entitySpanHtml('sector:' + o.sectorId, escapeHtml(prettyId(o.sectorId))) : 'unsited'} · level ${level}</span></div>
            ${operation.tone === 'ok' ? '' : `<div class="au-operation-reason">${escapeHtml(operation.detail)}</div>`}
            <div class="au-outpost-flow" data-state="${escapeHtml(operation.state)}" role="img" aria-label="${escapeHtml(operation.accessibleSummary)}">
              <div class="au-flow-node">
                <span class="au-flow-k">Takes in</span>
                ${inputHtml}
              </div>
              <div class="au-flow-node">
                <span class="au-flow-k">Makes</span>
                <span class="au-flow-v">${operation.output.goodId && operation.output.goodId !== 'credits' ? entitySpanHtml('commodity:' + operation.output.goodId, escapeHtml(operation.output.label)) : escapeHtml(operation.output.label)} ${escapeHtml(outputRate)}</span>
                <span class="au-flow-v">${escapeHtml(storageText)} ${storageBar(operation.storage.fill)}</span>
              </div>
              <div class="au-flow-node">
                <span class="au-flow-k">Sales</span>
                <span class="au-flow-v">${escapeHtml(saleText)}</span>
                ${hasStopped(o) ? '' : `<span class="au-flow-v">${escapeHtml(outpostSaleExplanation(o))}</span>`}
              </div>
            </div>
            <div class="au-outpost-actions">
              ${o.status === 'distressed' ? `<button class="au-refuel" data-act="resumeOutpost" data-ref="${ref}" data-kind="outpost">${arrears ? `Pay ${formatCredits(arrears)} and restart` : 'Restart'}</button>` : ''}
              ${!passive ? `<button class="au-order" data-act="supplyOutpost" data-ref="${ref}" data-kind="outpost" data-why="${escapeHtml(supplyWhy || 'Move recipe inputs from your hold')}" aria-label="Supply — ${escapeHtml(supplyWhy || 'move recipe inputs from your hold')}"${supplyWhy ? ' disabled' : ''}>Supply</button>
              <button class="au-order" data-act="collectOutpost" data-ref="${ref}" data-kind="outpost" data-why="${escapeHtml(collectWhy || 'Take stored output into your hold')}" aria-label="Collect — ${escapeHtml(collectWhy || 'take stored output into your hold')}"${collectWhy ? ' disabled' : ''}>Collect</button>` : ''}
              <button class="au-order" data-act="sellOutpost" data-ref="${ref}" data-kind="outpost" data-why="${escapeHtml(settleWhy || 'Sell stored output at the buyer')}" aria-label="Settle — ${escapeHtml(settleWhy || 'sell stored output at the buyer')}"${settleWhy ? ' disabled' : ''}>Settle</button>
            </div>
            ${accessHint ? `<div class="au-note">${escapeHtml(accessHint)}</div>` : ''}
            <details class="au-outpost-more" data-outpost-more="${ref}">
              <summary>More</summary>
              <div class="au-outpost-actions">
                <button class="au-order" data-act="toggleOutpostSales" data-ref="${ref}" data-kind="outpost">${o.autoSell ? 'Pause sales' : 'Resume sales'}</button>
                ${!passive ? `<button class="au-order" data-act="routeOutpost" data-ref="${ref}" data-kind="outpost" data-why="Next local buyer" aria-label="Change buyer — next local buyer">Change buyer</button>
                <button class="au-order" data-act="recoverOutpostInputs" data-ref="${ref}" data-kind="outpost" data-why="${escapeHtml(recoverWhy || 'Take stored inputs back into your hold')}" aria-label="Recover — ${escapeHtml(recoverWhy || 'take stored inputs back into your hold')}"${recoverWhy ? ' disabled' : ''}>Recover</button>` : ''}
                ${upgradeCost != null ? `<button class="au-buy" data-act="upgradeOutpost" data-ref="${ref}" data-kind="outpost" data-why="${escapeHtml(upgradeWhy || 'Bigger storage; upkeep up 50%')}" aria-label="Expand — ${escapeHtml(upgradeWhy || 'bigger storage; upkeep up 50%')}"${upgradeWhy ? ' disabled' : ''}>Expand · ${formatCredits(upgradeCost)}</button>` : ''}
                <button class="au-order" data-act="locateOutpost" data-ref="${ref}" data-kind="outpost">Locate</button>
                <button class="au-recall" data-act="decommission" data-ref="${ref}" data-kind="outpost" data-why="${escapeHtml(retireWhy || 'Remove the facility')}" aria-label="Decommission — ${escapeHtml(retireWhy || 'remove the facility')}"${retireWhy ? ' disabled' : ''}>Decommission</button>
              </div>
            </details>
            <details class="au-outpost-detail" data-outpost-detail="${ref}">
              <summary>Facility details</summary>
              <div class="au-detail-row">
                <span>${escapeHtml(recipeText(def.recipe))}</span>
                <span>defense ${escapeHtml((def.defense || 0) + 15 * (level - 1))}</span>
                <span>upkeep ${escapeHtml(displayFlowNumber((def.upkeepPerMin || 0) * Math.pow(1.5, level - 1)))} cr per minute</span>
                ${!passive ? `<span>input storage ${displayFlowNumber(inputUsed)}/${inputCap} units</span><span>buyer: ${escapeHtml(buyer)}</span>` : ''}
              </div>
            </details>
          </div>`;
        frag.appendChild(card);
      }
    }

    frag.appendChild(this._section('Build an Outpost'));
    if (!buildUnlocked) {
      frag.appendChild(lockedEl('Outpost construction requires Outpost Charter in the logistics tech branch.'));
    }
    for (const def of OUTPOSTS) {
      const purchase = describeAutomationPurchase('outpost', def, this._ctx.state);
      const card = document.createElement('div');
      card.className = 'au-card au-shop au-shop--outposts';
      card.innerHTML = `
        ${automationArt(def.id)}
        <div class="grow">
          <div class="nm">${prettyId(def.id)}</div>
          <div class="meta">
            <span>${escapeHtml(recipeText(def.recipe))}</span>
            <span>out ${def.outRate}/s</span>
            <span>storage ${def.storageCap}</span>
            <span>defense ${def.defense}</span>
            <span>upkeep ${def.upkeepPerMin} per minute</span>
          </div>
          <div class="au-note">${buildUnlocked ? 'High upkeep, high commitment: best after you can protect the sector or fund losses.' : 'This is the empire layer; reach it after traders prove the route economy.'}</div>
        </div>
        <button class="au-buy" data-act="buildOutpost" data-ref="${automationRecordRefAttr(def.id)}" data-why="${escapeHtml(purchase.title)}" aria-label="${escapeHtml(purchase.title)}"${purchase.disabled ? ' disabled' : ''}>${escapeHtml(purchase.label)}</button>`;
      frag.appendChild(card);
    }
  },

  _renderFleet(frag) {
    const a = this._auto();
    const fleet = a.fleet || [];
    const st = this._ctx.state;
    const owned = (st.player && st.player.ownedShips) || [];
    const cap = a.fleetCap || (this._balance().fleetCapByTier || AUTO_BALANCE.fleetCapByTier || [2])[this._playerTier() - 1] || 0;

    const h = this._section(`Escort / Wingmen Fleet (${fleet.length}/${cap})`);
    frag.appendChild(h);

    if (!fleet.length) {
      frag.appendChild(emptyEl('No wingmen assigned. Spare owned ships can launch as escorts and reduce automation loss risk.'));
    } else {
      for (const fs of fleet) {
        const card = document.createElement('div');
        card.className = 'au-card';
        const order = fs.order === 'idle' ? 'regroup' : (fs.order || 'escort');
        const deployment = describeWingmanDeployment(fs);
        const links = owned.filter((ship) => ship?.fleetAssignmentId === fs.id);
        const hasMiningBeam = links.length === 1 && (links[0].fittings || []).some((id) => MODULES.some((mod) => mod.id === id && mod.slotType === 'mining'));
        card.innerHTML = `
          <div class="grow">
            <div class="nm">${fs.defId ? entitySpanHtml('hull:' + fs.defId, escapeHtml(fs.name) || prettyId(fs.defId)) : (escapeHtml(fs.name) || prettyId('wingman'))} ${statusPill(fs.status)}</div>
            <div class="meta">
              <span>order ${escapeHtml(order)}</span>
              <span>deploy ${deploymentPill(deployment)}</span>
              ${fs.hullPct != null ? `<span>hull ${Math.round(fs.hullPct * 100)}% ${miniBar(fs.hullPct, true)}</span>` : ''}
            </div>
            <div class="au-note">${escapeHtml(deployment.detail)} ${fs.order === 'mine' ? (links.length === 1 && !hasMiningBeam ? 'No mining beam fitted; return to hangar to refit.' : 'Mines nearby rock; scoop the ore it drops.') : 'Escort guards you; Regroup returns to formation.'} ${links.length === 1 ? (links[0].vesselId ? 'Registry vessel on fleet duty. Bring it to a receiving berth and stop before returning it to the hangar.' : 'Owned hull assigned to wing with its fitted equipment. Return it before flying, selling or refitting it; its stored cargo remains aboard.') : 'Legacy wingman: owned hull link unavailable; retained in fleet.'}</div>
          </div>
          <button class="au-order" data-act="orderEscort" data-ref="${automationRecordRefAttr(fs.id, fs.defId)}" data-kind="fleet">Escort</button>
          <button class="au-order" data-act="orderMine" data-ref="${automationRecordRefAttr(fs.id, fs.defId)}" data-kind="fleet">Mine</button>
          <button class="au-recall" data-act="orderRecall" data-ref="${automationRecordRefAttr(fs.id, fs.defId)}" data-kind="fleet">Regroup</button>
          ${links.length === 1 ? `<button class="au-order" data-act="releaseFleet" data-ref="${automationRecordRefAttr(fs.id)}" data-kind="fleet">Return to hangar</button>` : ''}`;
        frag.appendChild(card);
      }
    }

    // assignable owned ships (anything beyond the active hull can be tasked)
    const activeIdx = (st.player && st.player.activeShipIndex) || 0;
    frag.appendChild(this._section('Assign Owned Ship'));
    const spare = owned.map((s, i) => ({ s, i })).filter(({ s, i }) => s && i !== activeIdx);
    const assignable = spare.filter(({ s }) => (!s.vesselId || trackedVesselAtBerth(st, s)) && !fleetAssignmentForShip(s, fleet));
    const tracked = spare.some(({ s }) => s.vesselId && !fleetAssignmentForShip(s, fleet));
    if (!assignable.length) {
      frag.appendChild(emptyEl(tracked ? 'Bring a tracked vessel to this berth and finish its yard or recovery work before assigning it.' : spare.length ? 'Your spare ships are already assigned to the wing.' : 'No spare ships to assign. Buy a second hull at a shipyard, then return here to crew it as a wingman.'));
    } else if (fleet.length >= cap) {
      frag.appendChild(lockedEl(`Fleet at capacity (${cap}). Research higher Drone/Fleet tiers to expand.`));
    } else {
      for (const { s, i } of assignable) {
        const card = document.createElement('div');
        card.className = 'au-card au-shop au-shop--fleet';
        card.innerHTML = `
          <div class="grow">
            <div class="nm">${s.defId ? entitySpanHtml('hull:' + s.defId, escapeHtml(s.customName) || prettyId(s.defId)) : (escapeHtml(s.customName) || '')}</div>
            <div class="meta"><span>${s.defId ? entitySpanHtml('hull:' + s.defId, escapeHtml(prettyId(s.defId))) : ''}</span><span>starts on escort</span></div>
            <div class="au-note">Assigned ships remain in the automation ledger and spawn as live wingmen in-sector.</div>
          </div>
          <button class="au-buy" data-act="assignFleet" data-ref="${i}" data-kind="ownedShip">Assign as Wingman</button>`;
        frag.appendChild(card);
      }
    }
  },

  // ---- intent dispatch ----------------------------------------------------
  // `extra` carries the selected value for <select>-driven actions (e.g. assignProgram templateId).
  _listenProgramRejections() {
    if (this._offProgramRejected) this._offProgramRejected();
    if (this._offProgramAssigned) this._offProgramAssigned();
    this._offProgramRejected = this._ctx.bus.on('automation:programRejected', (p) => {
      if (this._loopDraft?.id !== p.id) return;
      this._loopDraft.error = p.message;
      this.refresh(this._ctx, { forceBody: true });
    });
    this._offProgramAssigned = this._ctx.bus.on('automation:programAssigned', (p) => {
      if (this._loopDraft?.id !== p.id) return;
      this._loopDraft = null;
      this.refresh(this._ctx, { forceBody: true });
    });
  },

  _customProgramStatus(d) {
    const ps = d.programState || {};
    const freight = Object.entries(d.shipment?.items || {}).map(([id, qty]) => `${qty} ${commodityName(id)}`).join(', ') || 'empty';
    const paused = d.sectorId !== this._ctx.state.world?.currentSectorId ? 'Paused outside active sector. ' : '';
    return `${paused}Step ${(ps.pc || 0) + 1}/${d.program.steps.length} · ${ps.cycles || 0} completed cycles · Carried: ${freight}${ps.blockedReason ? ` · ${ps.blockedReason}` : ''}`;
  },

  _onLoopInput(target, structural = true) {
    const field = target?.dataset?.loopField;
    const draft = this._loopDraft;
    if (!field || !draft) return false;
    const i = Number(target.dataset.step);
    if (field === 'name') draft.program.name = target.value;
    else if (field === 'op') {
      const op = target.value;
      draft.program.steps[i] = op === 'mine' ? { op, target: 'field', until: 'cargoFull' }
        : op === 'wait' ? { op, until: 'timer', seconds: 2 }
          : op === 'interact' ? { op, verb: 'collect', target: this._loopTargets(draft.id, 'claim')[0]?.value || '', good: 'cmdty_refined_metals', qty: 2 }
            : { op: 'move', target: 'field' };
    } else {
      const step = draft.program.steps[i];
      step[field] = ['qty', 'seconds'].includes(field) ? Number(target.value) : target.value;
      if (field === 'verb') {
        step.target = step.verb === 'sell' ? 'depot' : this._loopTargets(draft.id, 'claim')[0]?.value || '';
        if (step.verb === 'sell') delete step.qty;
        else step.qty = step.qty || 2;
      }
    }
    draft.error = '';
    if (structural && ['op', 'verb'].includes(field)) this.refresh(this._ctx, { forceBody: true });
    return true;
  },

  _loopTargets(groupId, type = 'all') {
    const st = this._ctx.state;
    const group = automationReadProjection(st).drones?.find((g) => g.id === groupId);
    const options = type === 'all' ? [{ value: 'field', label: 'Asteroid field' }, { value: 'depot', label: 'Nearest depot' }, { value: 'player', label: 'Player' }] : [];
    if (type !== 'station') for (const b of claimBodies(st)) {
      if (b.owned === true && b.spec?.status === 'active' && b.sectorId === group?.sectorId) options.push({ value: `claim:${b.id}`, label: b.name });
    }
    if (type !== 'claim' && group?.sectorId === st.world?.currentSectorId) for (const e of st.entities?.values() || []) {
      if (e.alive !== false && e.type === 'station' && !e.data?.isGate && e.data?.stationId) options.push({ value: `station:${e.data.stationId}`, label: e.name || STATION_NAMES.get(e.data.stationId) || 'Station' });
    }
    if (type === 'station') options.unshift({ value: 'depot', label: 'Nearest depot' });
    return options;
  },

  _renderComposer(group) {
    const draft = this._loopDraft;
    const root = document.createElement('div');
    root.className = 'au-loop';
    root.setAttribute('role', 'group');
    root.setAttribute('aria-label', 'Write drone loop');
    const control = (parent, label, field, value, index, choices = null, bounds = {}) => {
      const wrap = document.createElement('label');
      wrap.className = 'au-program-row';
      const text = document.createElement('span'); text.textContent = label; wrap.appendChild(text);
      const input = document.createElement(choices ? 'select' : 'input');
      input.className = 'au-program';
      input.dataset.loopField = field;
      input.dataset.step = String(index);
      input.dataset.focusKey = `loop:${group.id}:${index}:${field}`;
      input.setAttribute('aria-label', label);
      if (choices && value && !choices.some((c) => c.value === value)) choices = [...choices, { value, label: 'Unavailable target' }];
      if (choices) for (const choice of choices) {
        const option = document.createElement('option'); option.value = choice.value; option.textContent = choice.label;
        option.selected = choice.value === value; input.appendChild(option);
      }
      else { input.type = field === 'name' ? 'text' : 'number'; Object.assign(input, bounds); }
      input.value = String(value ?? ''); wrap.appendChild(input); parent.appendChild(wrap);
    };
    const button = (parent, text, act, index, disabled = false) => {
      const b = document.createElement('button'); b.className = 'au-order'; b.textContent = text;
      b.dataset.act = act; b.dataset.ref = String(index); b.dataset.focusKey = `loop:${group.id}:${index}:${act}`;
      b.disabled = disabled; b.setAttribute('aria-label', index >= 0 ? `${text} step ${index + 1}` : text); parent.appendChild(b);
    };
    control(root, 'Loop name', 'name', draft.program.name, -1, null, { maxLength: MAX_PROGRAM_NAME_LENGTH });
    const ladder = document.createElement('ol'); root.appendChild(ladder);
    draft.program.steps.forEach((s, i) => {
      const row = document.createElement('li'); ladder.appendChild(row);
      control(row, `Step ${i + 1} operation`, 'op', s.op, i, ['move', 'mine', 'interact', 'wait'].map((value) => ({ value, label: value.toUpperCase() })));
      if (s.op === 'interact') control(row, 'Handoff', 'verb', s.verb, i, ['collect', 'unload', 'sell'].map((value) => ({ value, label: value })));
      if (s.op === 'move' || s.op === 'interact') control(row, 'Target', 'target', s.target, i, this._loopTargets(group.id, s.op === 'move' ? 'all' : s.verb === 'sell' ? 'station' : 'claim'));
      if (s.op === 'interact') {
        control(row, 'Commodity', 'good', s.good, i, COMMODITIES.map((c) => ({ value: c.id, label: c.name })));
        if (s.verb !== 'sell') control(row, 'Quantity', 'qty', s.qty, i, null, { min: 1, max: group.bufferCap, step: 1 });
      }
      if (s.op === 'mine') { const note = document.createElement('span'); note.textContent = 'Field · until shipment full'; row.appendChild(note); }
      if (s.op === 'wait') control(row, 'Wait seconds', 'seconds', s.seconds, i, null, { min: 1, max: 600 });
      button(row, 'Move up', 'loopUp', i, i === 0); button(row, 'Move down', 'loopDown', i, i === draft.program.steps.length - 1);
      button(row, 'Remove', 'loopRemove', i);
    });
    button(root, 'Add step', 'loopAdd', -1, draft.program.steps.length >= MAX_PROGRAM_STEPS);
    button(root, 'Apply', 'loopApply', -1); button(root, 'Cancel', 'loopCancel', -1);
    const error = document.createElement('div'); error.className = 'au-note'; error.setAttribute('role', 'alert');
    error.setAttribute('aria-live', 'polite'); error.textContent = draft.error || ''; root.appendChild(error);
    return root;
  },

  _onAction(act, ref, kind, extra) {
    if (act === 'writeLoop') {
      const d = this._auto().drones.find((d) => String(d.id) === String(ref));
      if (!d) return;
      this._loopDraft = { id: d.id, error: '', program: d.program?.kind === 'custom' && !d.program.blocked
        ? JSON.parse(JSON.stringify(d.program)) : { kind: 'custom', version: 1, name: 'My loop', steps: [{ op: 'move', target: 'field' }] } };
      // Existing reactions stay with their separate protocol controls: the draft never
      // carries the slot (assigned tokens fail authored validation) and assignProgram
      // re-attaches the live program's reaction on Apply.
      delete this._loopDraft.program.reaction;
      this.refresh(this._ctx, { forceBody: true });
      const editor = this._els?.body?.querySelector?.('.au-loop');
      editor?.scrollIntoView?.({ block: 'nearest' });
      editor?.querySelector?.('input[data-loop-field="name"]')?.focus?.({ preventScroll: true });
      return;
    }
    if (act.startsWith('loop')) {
      const draft = this._loopDraft;
      if (!draft) return;
      const steps = draft.program.steps, i = Number(ref);
      if (act === 'loopCancel') this._loopDraft = null;
      else if (act === 'loopAdd' && steps.length < MAX_PROGRAM_STEPS) steps.push({ op: 'move', target: 'field' });
      else if (act === 'loopRemove' && i >= 0 && i < steps.length) steps.splice(i, 1);
      else if (act === 'loopUp' && i > 0 && i < steps.length) [steps[i - 1], steps[i]] = [steps[i], steps[i - 1]];
      else if (act === 'loopDown' && i >= 0 && i < steps.length - 1) [steps[i + 1], steps[i]] = [steps[i], steps[i + 1]];
      else if (act === 'loopApply') {
        const group = this._auto().drones.find((g) => g.id === draft.id);
        const result = validateProgram(draft.program, { state: this._ctx.state, group });
        if (!result.ok) draft.error = result.message;
        else this._onAction('assignProgram', draft.id, 'drone', result.program);
      }
      this.refresh(this._ctx, { forceBody: true }); return;
    }
    if (act === 'assignProgram' && extra === 'custom') return;
    if (act === 'locateOutpost') {
      const ctx = this._ctx;
      const outpost = (automationReadProjection(ctx.state).outposts || []).find(row => String(row.id) === String(ref));
      if (!outpost) return;
      this._close();
      openGalaxyMap(ctx, { focus: outpost.sectorId === ctx.state.world?.currentSectorId ? MAP_FOCUS.LOCAL : MAP_FOCUS.GALAXY,
        sectorId: outpost.sectorId, pos: outpost.pos, label: prettyLabel(outpost.defId), source: 'automation:outpost' });
      return;
    }
    if (act === 'locateDrone') {
      const ctx = this._ctx;
      const drone = (automationReadProjection(ctx.state).drones || []).find((d) => String(d.id) === String(ref));
      if (!drone?.recovery) return;
      const local = drone.recovery.sectorId === ctx.state.world?.currentSectorId
        ? (drone.entityIds || []).map((id) => ctx.state.entities?.get(id))
          .find((e) => e && e.alive !== false && e.type === 'drone' && e.data?.groupId === drone.id)
        : null;
      if (local) { laneInputWrite(ctx.state, 'player.targetId', local.id); this._close(); }
      else openGalaxyMap(ctx, { focus: MAP_FOCUS.GALAXY, sectorId: drone.recovery.sectorId,
        label: 'Stranded Drone', source: 'automation:drone-recovery' });
      return;
    }
    if (act === 'openShipworksRoute') {
      const ctx = this._ctx;
      const access = shipworksStationAccess(ctx && ctx.state);
      if (access.hull) {
        this._close();
        if (ctx && ctx.bus) ctx.bus.emit('station:navigate', { destination: 'shipworks' });
      } else {
        openGalaxyMap(ctx, {
          focus: MAP_FOCUS.GALAXY,
          sectorId: 'sector_helios_prime',
          stationId: 'station_helios',
          label: 'Helios Station · Shipworks',
          source: 'automation:drone-bay-hull',
        });
      }
      return;
    }
    if (act === 'openResearch') {
      this._ctx.bus.emit('ui:pushScreen', { id: 'techTree' });
      return;
    }
    if (act === 'openSeedCharterRoute') {
      openGalaxyMap(this._ctx, { focus: MAP_FOCUS.GALAXY, sectorId: SEED_CHARTER_SECTOR,
        stationId: SEED_CHARTER_STATION, label: 'Belt Outpost · crewed charter', source: 'automation:seed-charter' });
      return;
    }
    if (act === 'switchTab') {
      if (TABS.some((t) => t.id === ref)) {
        this._tab = ref;
        this.refresh(this._ctx, { forceBody: true });
      }
      return;
    }

    const bus = this._ctx.bus;
    // single intent channel into automation: ui:fleetOrder {shipId, order, targetRef} (§4.4).
    // shipId carries the instance id for existing assets; targetRef carries the catalog defId or
    // owned-ship index for purchase/assign orders. order is the verb the automation system switches on.
    const toastFor = {
      buyDrone: 'Deploying mining drone…',
      recall: 'Recalling asset…',
      refuel: 'Refueling drone…',
      hireTrader: 'Hiring NPC trader…',
      commissionSeedCharter: 'Commissioning crewed charter…',
      assignRoute: 'Assigning trade route…',
      dismiss: 'Dismissing trader…',
      resumeTrader: 'Resuming trader…',
      buildOutpost: 'Constructing outpost…',
      decommission: 'Decommissioning outpost…',
      orderEscort: 'Sending escort order…',
      orderMine: 'Sending mining order…',
      orderRecall: 'Sending regroup order…',
      assignProgram: 'Assigning drone program…',
    };

    // For purchases/assigns the instance does not exist yet → shipId null, targetRef = defId/index.
    const purchaseLike = ['buyDrone', 'hireTrader', 'commissionSeedCharter', 'buildOutpost', 'assignFleet'];
    const isPurchase = purchaseLike.includes(act);
    // assignProgram targets an EXISTING drone (shipId = ref) with the templateId as targetRef.
    const isProgram = act === 'assignProgram';

    bus.emit('ui:fleetOrder', {
      shipId: (isPurchase) ? null : numOr(ref),
      order: act,
      targetRef: isProgram ? (extra || null) : ref,
      kind: kind || null,
    });

    if (toastFor[act]) bus.emit('toast', { text: toastFor[act], kind: 'info', ttl: 2500 });

    // refresh in case automation handled synchronously; otherwise it re-emits change events the
    // uiRoot will route back to refresh() anyway.
    this.refresh(this._ctx, { forceBody: true });
  },
};

const AUTOMATION_BODY_FOCUSABLES = 'button, input, select, textarea, summary, [tabindex]';

function captureAutomationBodyFocus(body) {
  const active = typeof document !== 'undefined' ? document.activeElement : null;
  if (!active || !body.contains(active)) return null;
  const key = automationFocusKey(active);
  if (!key) return null;

  const tag = String(active.tagName || '').toUpperCase();
  const inputType = String(active.type || '').toLowerCase();
  const preservesTypedValue = tag === 'TEXTAREA'
    || (tag === 'INPUT' && (!inputType || inputType === 'text' || inputType === 'search' || inputType === 'number'));
  return {
    key,
    typedValue: preservesTypedValue ? String(active.value || '') : null,
    selectionStart: preservesTypedValue && Number.isFinite(active.selectionStart) ? active.selectionStart : null,
    selectionEnd: preservesTypedValue && Number.isFinite(active.selectionEnd) ? active.selectionEnd : null,
    selectionDirection: preservesTypedValue ? active.selectionDirection : null,
  };
}

function restoreAutomationBodyFocus(body, snapshot) {
  if (!snapshot) return;
  const target = Array.from(body.querySelectorAll(AUTOMATION_BODY_FOCUSABLES))
    .find((candidate) => automationFocusKey(candidate) === snapshot.key);
  if (!target || target.disabled || target.hidden || target.isConnected === false) return;

  if (snapshot.typedValue != null) target.value = snapshot.typedValue;
  target.focus({ preventScroll: true });
  if (snapshot.selectionStart != null && typeof target.setSelectionRange === 'function') {
    try {
      target.setSelectionRange(snapshot.selectionStart, snapshot.selectionEnd, snapshot.selectionDirection || 'none');
    } catch (_) { /* unsupported input types retain focus without selection restoration */ }
  }
}

function automationFocusKey(element) {
  if (!element) return null;
  const dataset = element.dataset || {};
  if (dataset.focusKey) return `explicit:${dataset.focusKey}`;
  // sf-select focuses its inner button; the draft identity lives on the enhanced root.
  const loopControl = element.closest?.('[data-loop-field]');
  if (loopControl?.dataset.focusKey) return `explicit:${loopControl.dataset.focusKey}`;
  if (element.id) return `id:${element.id}`;

  const tag = String(element.tagName || '').toLowerCase();
  if (dataset.act) {
    return `action:${tag}:${dataset.act}:${dataset.ref || ''}:${dataset.kind || ''}`;
  }
  if (element.name) return `name:${tag}:${element.name}`;
  if (dataset.search != null) return `search:${tag}:${dataset.search}`;
  if (dataset.filter != null) return `filter:${tag}:${dataset.filter}`;

  const details = typeof element.closest === 'function'
    ? element.closest('details[data-outpost-detail], details[data-outpost-more]')
    : null;
  if (details && tag === 'summary') {
    return `outpost-details:${details.dataset.outpostDetail || 'more:' + details.dataset.outpostMore}:summary`;
  }
  return null;
}

// ---- helpers ----------------------------------------------------------------
export function summarizeAutomationOperations(state) {
  const a = automationReadProjection(state);
  const drones = (a.drones || []).length;
  const traders = (a.traders || []).length;
  const outposts = (a.outposts || []).length;
  const fleet = (a.fleet || []).length;
  const grossRatePerMin = grossRatePerMinFromAutomation(a);
  const upkeepPerMin = estimateUpkeepPerMin(a);
  const netRatePerMin = grossRatePerMin - upkeepPerMin;
  const distressedAssets = countDistressedAssets(a);
  return {
    drones,
    traders,
    outposts,
    fleet,
    activeAssets: drones + traders + outposts + fleet,
    grossRatePerMin,
    upkeepPerMin,
    netRatePerMin,
    totalPassiveEarnedLifetime: (a.meta && a.meta.totalPassiveEarnedLifetime) || 0,
    distressedAssets,
  };
}

export function describeWingmanDeployment(fs = {}) {
  const status = String(fs.status || fs.order || '').toLowerCase();
  if (fs._liveId != null) {
    return {
      state: 'live',
      label: 'LIVE',
      className: 'ok',
      detail: 'Deployed in the current sector; hull updates from live combat.',
    };
  }
  if (status === 'lost' || status === 'destroyed') {
    return {
      state: 'lost',
      label: 'LOST',
      className: 'bad',
      detail: 'Removed from the active wing; replace it from an owned spare hull.',
    };
  }
  if (status === 'idle') {
    return {
      state: 'standby',
      label: 'STANDBY',
      className: 'warn',
      detail: 'Recalled to the ledger; order Escort to redeploy on the next sector entry.',
    };
  }
  return {
    state: 'ready',
    label: 'READY',
    className: '',
    detail: 'Ready in the fleet ledger; deploys beside you on the next sector entry.',
  };
}

export function automationNextAction(state) {
  const a = automationReadProjection(state);
  const player = (state && state.player) || {};
  const credits = player.credits || 0;
  const researched = player.researchedNodes || [];
  const hasTraderTech = researched.includes('tech_autonomous_fleets');
  const hasOutpostTech = researched.includes('tech_outpost_charter');
  const droneMk1 = DRONES[0] || {};
  const ownedShips = player.ownedShips || [];
  const activeShipIndex = player.activeShipIndex || 0;
  const spareShipIndex = ownedShips.findIndex((ship, index) => ship && (!ship.vesselId || trackedVesselAtBerth(state, ship)) && index !== activeShipIndex && !fleetAssignmentForShip(ship, a.fleet));
  const spareShips = spareShipIndex >= 0;
  const trouble = troubleAction(a, credits);
  if (trouble) return trouble;
  const stranded = (a.drones || []).find((d) => d && d.status === 'stranded');
  if (stranded) {
    return nextAction('drones', 'Refuel the waiting drone',
      'It ran out of fuel and stopped. The machine is still there. Refuel to start it again.',
      'Refuel',
      {
        action: 'refuel',
        targetRef: stranded.id,
        kind: 'drone',
        actionTitle: 'Refuel waiting drone',
      });
  }
  const charter = seedCharterOffer(state);
  if (charter) {
    const terms = `One fully crewed Hauler: ${formatCredits(charter.costCr)} once, ${charter.upkeepPerMin} cr per minute upkeep; ${charter.cycleTime}s per run. No fleet research needed or unlocked. The crew trades on live prices; a run can pay nothing, and the ship can be lost. Reroute or dismiss it from Traders.`;
    const action = !charter.atDesk ? 'openSeedCharterRoute' : charter.affordable ? 'commissionSeedCharter' : 'switchTab';
    return nextAction('traders', 'A crew for your first run',
      (!charter.atDesk ? 'Belt Outpost has one first-run charter after Book 5. ' : 'Dispatch leaves the receipt face down. “Pay the crew. Read the clearing line when it comes back.” ') + terms
        + (charter.affordable ? '' : ` ${formatCredits(Math.ceil(charter.costCr - credits))} still needed.`),
      !charter.atDesk ? 'Plot Belt Outpost' : charter.affordable ? `Commission · ${formatCredits(charter.costCr)}` : 'Review Traders',
      { action, targetRef: 'traders', kind: 'trader', actionTitle: terms });
  }
  const charterRecord = seedCharterRecord(state);
  if (charterRecord && state.story?.beatIndex === 7 && !state.story.flags?.deep_reach_operation_complete) {
    return nextAction('traders', charterRecord.title, charterRecord.body, 'View Traders');
  }
  if (!(a.drones || []).length) {
    const purchase = describeAutomationPurchase('drone', droneMk1, state);
    const prerequisite = purchase.state === 'drone_hull'
      || purchase.state === 'drone_tech'
      || purchase.state === 'drone_bay';
    const starterBody = prerequisite
      ? purchase.title
      : purchase.state === 'drone_capacity'
        ? 'The active ship has no free drone slot. Recall a deployed drone or fit more Drone Bay capacity.'
        : credits >= (droneMk1.cost || 0)
          ? 'Start passive income with a Mk1 drone. It is cheap, visible in the field, and you can recall it any time.'
          : 'Earn enough credits for a Mk1 mining drone. It is cheap to run and easy to recall.';
    const shipworksReady = purchase.state === 'drone_hull' && shipworksStationAccess(state).hull;
    const cta = purchase.state === 'available'
      ? 'Deploy Mk1'
      : purchase.state === 'drone_hull'
        ? (shipworksReady ? 'Open Shipworks' : 'Plot Helios Shipworks')
        : 'Open Drone Bay';
    const options = purchase.state === 'available'
      ? {
        action: 'buyDrone',
        targetRef: droneMk1.id,
        kind: 'drone',
        actionTitle: purchase.title,
      }
      : purchase.state === 'drone_hull'
        ? { action: 'openShipworksRoute', targetRef: 'shipworks', actionTitle: purchase.title }
        : { actionTitle: purchase.title };
    return nextAction('drones', 'Deploy a mining drone',
      starterBody,
      cta,
      options);
  }
  if (!(a.traders || []).length) {
    const trader = TRADERS[0] || {};
    const purchase = describeAutomationPurchase('trader', trader, state);
    if (hasTraderTech) {
      return nextAction('traders', 'Hire a route trader',
        'Turn market spreads into managed income. Reroute when heat climbs so the lane keeps paying.',
        purchase.state === 'available' ? 'Hire Hauler' : 'Open Traders',
        purchase.state === 'available' ? {
          action: 'hireTrader',
          targetRef: trader.id,
          kind: 'trader',
          actionTitle: purchase.title,
        } : { actionTitle: purchase.title });
    }
    return nextAction('traders', 'Research Autonomous Fleets',
      'Then you can hire a trader to haul and sell on a route of its own.',
      'Open Research', { action: 'openResearch' });
  }
  if (!(a.outposts || []).length) {
    if (hasOutpostTech) {
      const outpost = cheapestOutpost();
      const purchase = describeAutomationPurchase('outpost', outpost, state);
      return nextAction('outposts', 'Found a sector outpost',
        'Outposts convert money into territory. Build one where your fleet can absorb raids and upkeep.',
        purchase.state === 'available' ? 'Build Outpost' : 'Open Outposts',
        purchase.state === 'available' ? {
          action: 'buildOutpost',
          targetRef: outpost.id,
          kind: 'outpost',
          actionTitle: purchase.title,
        } : { actionTitle: purchase.title });
    }
    return nextAction('outposts', 'Work toward Outpost Charter',
      'Research it to found an outpost that makes goods for you. It pays once you can cover the upkeep.',
      'Open Research', { action: 'openResearch' });
  }
  if (!(a.fleet || []).length && spareShips) {
    return nextAction('fleet', 'Assign a spare hull',
      'Crew a spare ship as a wingman to guard your automation.',
      'Assign Wingman', {
        action: 'assignFleet',
        targetRef: spareShipIndex,
        kind: 'ownedShip',
        actionTitle: 'Assign spare hull as a wingman.',
      });
  }
  return nextAction('fleet', 'Keep routes defended',
    'Everything you own is working. A wingman lowers the odds of losing a drone or a trader.', 'Review Fleet');
}

/** A machine that has stopped comes before any advice to grow: its name, why, and the act that fixes it. */
function troubleAction(a, credits) {
  const arrears = Math.floor((a.accumulators && a.accumulators.upkeepDebt) || 0);
  const all = [['outposts', a.outposts], ['traders', a.traders], ['drones', a.drones]]
    .flatMap(([tab, list]) => (list || []).filter(hasStopped).map((asset) => ({ tab, asset })));
  const unpaid = all.find(({ asset }) => asset.status === 'distressed');
  const { tab, asset } = unpaid || all[0] || {};
  if (!asset) return null;
  const name = prettyAssetName(asset);
  const others = all.length > 1 ? ` ${all.length - 1} more ${all.length === 2 ? 'has' : 'have'} stopped too.` : '';
  const tone = { tone: 'bad' };
  if (asset.status === 'raided') {
    return nextAction(tab, `${name} was raided`, `It starts again by itself once the damage is patched.${others}`, 'Show on the chart',
      { ...tone, action: 'locateOutpost', targetRef: asset.id, kind: 'outpost' });
  }
  const title = `${name} has stopped: upkeep unpaid`;
  if (tab === 'drones') {
    return nextAction(tab, title, `It starts again once your credits cover its upkeep.${others}`, 'Show Drones', tone);
  }
  if (credits < arrears) {
    return nextAction(tab, title, `It owes ${formatCredits(arrears)}. You need ${formatCredits(Math.ceil(arrears - credits))} more.${others}`,
      tab === 'outposts' ? 'Show Outposts' : 'Show Traders', tone);
  }
  return nextAction(tab, title, `Pay what is owed and it starts again.${others}`, arrears ? `Pay ${formatCredits(arrears)}` : 'Restart it',
    { ...tone, action: tab === 'outposts' ? 'resumeOutpost' : 'resumeTrader', targetRef: asset.id, kind: tab === 'outposts' ? 'outpost' : 'trader' });
}

/** The board opens where something has stopped, else where you were, else on the first kind you own. */
function openingTab(a, current) {
  const ids = TABS.map((tab) => tab.id);
  return ids.find((id) => (a[id] || []).some(hasStopped))
    || ((a[current] || []).length ? current : ids.find((id) => (a[id] || []).length)) || current;
}

function nextAction(tab, title, body, cta, options = {}) {
  return {
    tab,
    title,
    body,
    cta,
    tone: options.tone || '',
    action: options.action || 'switchTab',
    targetRef: options.targetRef != null ? options.targetRef : tab,
    kind: options.kind || null,
    actionTitle: options.actionTitle || cta,
  };
}

function cheapestOutpost() {
  return OUTPOSTS
    .slice()
    .sort((a, b) => automationPurchaseCost('outpost', a) - automationPurchaseCost('outpost', b))[0] || {};
}

function playerTierFromState(state) {
  const player = (state && state.player) || {};
  const cap = player.droneTierCap || 1;
  return Math.max(1, Math.min(5, Math.round(cap) || 1));
}

function automationPurchaseCost(kind, def) {
  if (kind === 'trader') return Math.max(0, Number(def.hireCost) || 0);
  if (kind === 'outpost') return Math.max(0, Number(def.buildCost) || 0);
  return Math.max(0, Number(def.cost) || 0);
}

function droneTierTechId(tier) {
  const want = Math.max(1, Math.round(tier || 1));
  const match = TECH_NODES
    .filter((node) => node.unlocks && node.unlocks.droneTierCap >= want)
    .sort((a, b) => (a.unlocks.droneTierCap || 0) - (b.unlocks.droneTierCap || 0))[0];
  return match ? match.id : 'tech_drone_control';
}

function techName(id) {
  const node = TECH_BY_ID.get(id);
  return (node && node.name) || String(id || 'required tech').replace(/^tech_/, '').replace(/_/g, ' ');
}

const EARNING_KINDS = Object.freeze(['drones', 'traders', 'outposts']);

const hasStopped = (asset) => !!asset && ['distressed', 'raided', 'lowfuel'].includes(asset.status);

/** What each earning class makes a minute before upkeep. */
function grossRatesByType(a) {
  // A machine that has stopped keeps its last rate on file; it earns nothing until it starts again.
  const sum = (list, estimate) => (list || []).filter((asset) => !hasStopped(asset))
    .reduce((total, asset) => total + (asset.ratePerMin != null ? asset.ratePerMin : estimate(asset)), 0);
  return { drones: sum(a.drones, estDroneRate), traders: sum(a.traders, () => 0), outposts: sum(a.outposts, () => 0) };
}

function grossRatePerMinFromAutomation(a) {
  const { drones, traders, outposts } = grossRatesByType(a);
  return drones + traders + outposts;
}

function estimateUpkeepPerMin(a) {
  let sum = 0;
  for (const d of a.drones || []) sum += defUpkeep(DRONES, d);
  for (const t of a.traders || []) sum += defUpkeep(TRADERS, t);
  for (const o of a.outposts || []) {
    const def = OUTPOSTS.find((x) => x.id === o.defId) || o;
    sum += (def.upkeepPerMin || 0) * Math.pow(1.5, (o.level || 1) - 1);
  }
  return sum;
}

function defUpkeep(defs, inst) {
  if (defs === DRONES && inst?.status === 'stranded') return 0;
  const def = defs.find((x) => x.id === inst.defId) || inst;
  if (defs === DRONES && inst?.status !== 'distressed' && inst?.program?.templateId === 'mine_to_depot' && inst?.operation) {
    return inst.operation.operatingCostPerMin || 0;
  }
  return def.upkeepPerMin || 0;
}

function countDistressedAssets(a) {
  let n = 0;
  for (const list of [a.drones, a.traders, a.outposts, a.fleet]) n += (list || []).filter(hasStopped).length;
  return n;
}

function estDroneRate(d) {
  // Display-only fallback when an asset has not reported ratePerMin yet; automation owns payouts.
  const def = DRONES.find((x) => x.id === d.defId) || d;
  return (def.mineRate || 0) * 60 * DRONE_DISPLAY_ORE_VALUE;
}

function programLabel(id) {
  const opt = PROGRAM_OPTIONS.find((x) => x.value === id);
  return opt ? opt.label : prettyId(id);
}

function programMetaText(id) {
  const opt = PROGRAM_OPTIONS.find((x) => x.value === id);
  return opt ? opt.meta : 'Custom program assigned.';
}

function recipeText(r) {
  if (!r) return 'idle';
  if (r.passive) return `passive ${r.creditGen || 0} cr/s`;
  if (r.book) return 'shared refinery book (by feedstock)';
  const ins = r.inputs ? Object.entries(r.inputs).map(([k, v]) => `${v}× ${commodityName(k)}`).join(' + ') : '?';
  const out = r.output ? Object.entries(r.output).map(([k, v]) => `${v}× ${commodityName(k)}`).join(' + ') : '?';
  return `${ins} → ${out}`;
}

// INF-088: one-line financial telling of the trader's last completed delivery, rendered
// from the job record's own receipt (no second ledger). Pure for testability.
export function formatTraderReceipt(t) {
  const r = t && t.lastReceipt;
  if (!r) return '';
  const legs = `${escapeHtml(String(r.qty))} units ${escapeHtml(traderPortLine(r.from, r.to))} · bought @${formatCredits(r.buyUnit, null, BARE)} · sold @${formatCredits(r.sellUnit, null, BARE)} · fuel ${formatCredits(r.fuelCost, null, BARE)}`;
  // OVH-12: the passive income cap is retired — 'capped' and cap-withholding can no longer
  // occur; the wallet credit limit remains a real bound.
  if (r.result === 'paid') return `Last delivery #${r.n}: ${legs} · net +${formatCredits(r.credited)}${r.walletWithheld > 0 ? ` · ${formatCredits(r.walletWithheld)} above the credit limit` : ''}`;
  if (r.result === 'wallet_full') return `Last delivery #${r.n}: ${legs} · no payout — credit limit reached`;
  return `Last delivery #${r.n}: ${legs} · no payout — spread covered no costs`;
}

function statusPill(status) {
  if (!status || status === 'active' || status === 'working' || status === 'deployed') return `<span class="au-pill ok">active</span>`;
  if (status === 'distressed' || status === 'lowfuel' || status === 'idle' || status === 'waiting') return `<span class="au-pill warn">${escapeHtml(status)}</span>`;
  if (status === 'lost' || status === 'raided' || status === 'destroyed' || status === 'stranded' || status === 'stalled') return `<span class="au-pill bad">${escapeHtml(status)}</span>`;
  return `<span class="au-pill">${escapeHtml(status)}</span>`;
}

function deploymentPill(deployment) {
  const cls = deployment.className ? ' ' + deployment.className : '';
  return `<span class="au-pill${cls}">${escapeHtml(deployment.label)}</span>`;
}

function miniBar(frac, lowIsBad = false) {
  const pct = Math.max(0, Math.min(1, frac || 0)) * 100;
  // Bone carries every level; red is for a tank or a hull running out, never for an empty hold.
  const col = lowIsBad && pct < 25 ? 'var(--danger)' : 'rgb(236 230 216 / .85)';
  return `<span class="au-minibar"><i style="width:${pct.toFixed(0)}%;background:${col}"></i></span>`;
}

function storageBar(frac) {
  const pct = Math.max(0, Math.min(1, frac || 0)) * 100;
  const color = pct >= 90 ? 'rgb(236 230 216 / .95)' : 'rgb(236 230 216 / .55)';
  return `<span class="au-storebar" aria-hidden="true"><i style="width:${pct.toFixed(0)}%;background:${color}"></i></span>`;
}

function emptyEl(text) {
  const d = document.createElement('div');
  d.className = 'au-empty';
  d.textContent = text;
  return d;
}
function lockedEl(text) {
  const d = document.createElement('div');
  d.className = 'au-locked';
  // \uFE0E keeps ⛔ monochrome (it defaults to color emoji on emoji-font platforms).
  d.textContent = '\u26D4\uFE0E ' + text;
  return d;
}

// A card's name reads as a name: "Mk1", "Hauler L", "Helios Prime" (the pills un-cap, so raw ids
// printed "mk1" beside a sentence that says "Buy a Mk1", and the outpost's sector as "helios prime").
function prettyId(id) {
  return escapeHtml(prettyLabel(id).replace(/\b\w/g, (char) => char.toUpperCase()));
}

const prettyAssetName = (asset) => OUTPOST_KIND_LABELS[asset.defId]
  || prettyLabel(asset.defId).replace(/\b\w/g, (char) => char.toUpperCase());

// Display-only outpost kind names: the underlying ids never change.
const OUTPOST_KIND_LABELS = Object.freeze({
  outpost_fuelsynth: 'Fuel Synth',
  outpost_habhub: 'Hab Hub',
  outpost_refinery: 'Refinery',
});
function outpostDisplayName(id) {
  if (OUTPOST_KIND_LABELS[id]) return escapeHtml(OUTPOST_KIND_LABELS[id]);
  return prettyId(id);
}

function prettyLabel(id) {
  return String(id || '')
    .replace(/^(drone_|trader_|outpost_|cmdty_|ship_|sector_|mod_)/, '')
    .replace(/_/g, ' ');
}

// The hire toast already names ports. The card and the delivery line use the same names.
// Stored route ids stay ids; this is display only.
export function stationDisplayName(id) {
  if (!id) return '?';
  const named = STATION_NAMES.get(id);
  if (named) return named;
  return String(id).replace(/^station_/, '').replace(/_/g, ' ').replace(/\b\w/g, (char) => char.toUpperCase());
}

export function traderPortLine(fromId, toId) {
  return `${stationDisplayName(fromId)} → ${stationDisplayName(toId)}`;
}

function commodityName(id) {
  if (id === 'credits') return 'Credits';
  const commodity = COMMODITY_BY_ID.get(id);
  if (commodity && commodity.name) return commodity.name;
  const label = prettyLabel(id);
  return label.replace(/\b\w/g, (char) => char.toUpperCase());
}

function finiteNumber(value) {
  const number = Number(value);
  return Number.isFinite(number) && value !== null && value !== '' ? number : null;
}

function firstPositiveKey(record) {
  return Object.keys(record || {}).sort().find((key) => Number(record[key]) > 0) || null;
}

function roundFlow(value) {
  return Math.round((Number(value) || 0) * 100) / 100;
}

function displayFlowNumber(value) {
  if (value == null) return '—';
  const number = Number(value) || 0;
  return Number.isInteger(number) ? String(number) : number.toFixed(number < 10 ? 2 : 1).replace(/\.0$/, '');
}

function rateText(value, unit) {
  return value == null ? 'awaiting telemetry' : `${displayFlowNumber(value)} ${unit}`;
}

function comparisonRateText(actual, target, unit) {
  if (actual == null) return 'awaiting telemetry';
  if (target == null) return `${displayFlowNumber(actual)} ${unit}`;
  return `${displayFlowNumber(actual)} / ${displayFlowNumber(target)} ${unit}`;
}

function spokenRate(value, unit) {
  return value == null ? 'awaiting telemetry' : `${displayFlowNumber(value)} ${unit}`;
}

function spokenComparisonRate(actual, target, unit) {
  if (actual == null) return 'awaiting telemetry';
  if (target == null) return `${displayFlowNumber(actual)} ${unit}`;
  return `${displayFlowNumber(actual)} of ${displayFlowNumber(target)} ${unit}`;
}

function numOr(v) {
  const n = Number(v);
  return Number.isFinite(n) && String(v).trim() !== '' && !/^[a-z]/i.test(String(v)) ? n : v;
}

// A4 Counter: per-character columns that roll on change (CSS animates .is-new;
// reduced-motion resolves instantly with the same text). Rebuilds only on change.
function setRollingCounter(el, text) {
  const next = String(text);
  if (el.textContent === next) return;
  el.textContent = '';
  const frag = document.createDocumentFragment();
  for (const ch of next) {
    const s = document.createElement('span');
    s.className = ch === ' ' ? 'au-digit au-digit--sp' : 'au-digit is-new';
    s.textContent = ch === ' ' ? '\u00A0' : ch;
    frag.appendChild(s);
  }
  el.appendChild(frag);
}

/** Rates and lifetime totals only. A price, a shortfall or a receipt prints whole, through formatCredits. */
function compactCr(v) {
  v = Math.round(v || 0);
  if (v >= 1e6) return (v / 1e6).toFixed(1) + 'M';
  if (v >= 1e4) return (v / 1e3).toFixed(0) + 'k';
  return formatCredits(v, null, BARE);
}
