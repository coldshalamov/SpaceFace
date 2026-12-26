// src/ui/lawfulInspectionPrompt.js — adapter from lawSecurity's inspection case events to the
// flight decision deck (src/ui/promptDeck.js).
//
// offered → a decision with choices from the current hold; scanning → the same
// decision switches to a status frame; resolved → the frame resolves and a receipt line goes to
// the reserved receipt lane (HUD_FLIGHT_ATTENTION: results are facts, not cards).
//
// The deck owns placement, digits, gamepad, announcements and the input fence; with no live deck
// (node probes) the adapter is inert.

import { getPromptDeck } from './promptDeck.js';

const RESULT_TTL_S = 6;

export function createLawfulInspectionPrompt(ctx = {}) {
  const state = ctx.state || {};
  const bus = ctx.bus;
  if (!bus || typeof bus.on !== 'function') return inertPrompt();

  const CASE_ID = 'lawfulInspection';
  let caseId = null;

  const offered = (payload) => {
    if (!isCase(payload)) return false;
    const deck = getPromptDeck();
    if (!deck) return false;
    caseId = payload.id;
    return deck.offerDecision({
      id: CASE_ID,
      kind: 'warn',
      sender: 'Concord Traffic Control',
      headline: 'Lawful cargo inspection',
      detail: payload.sideLotId ? 'Freight wage paid. Surrender the crate and patrol scans only the rest of your hold.'
        : offerDetail(payload.deadlineAt, payload.hasIllicit === true),
      deadlineAt: finiteOrNull(payload.deadlineAt),
      choices: offerChoices(payload),
      onChoose: (choiceId, source) => {
        if (caseId == null) return;
        deck.updateDecision(CASE_ID, {
          statusFlag: 'TRANSMITTING COMPLIANCE…',
          choices: offerChoices(payload).map((row) => ({ ...row, disabled: true })),
        });
        bus.emit('lawfulInspection:choose', { caseId, choice: choiceId, source,
          ...(choiceId === 'surrender_lot' ? { sideLotId: payload.sideLotId } : {}) });
      },
    });
  };

  const scanning = (payload) => {
    if (!isCase(payload)) return false;
    const deck = getPromptDeck();
    if (!deck) return false;
    caseId = payload.id;
    return deck.updateDecision(CASE_ID, {
      statusFlag: 'SCAN AUTHORIZED — HOLD POSITION',
      headline: 'Cargo scan in progress',
      detail: 'Hold position while Concord reads the manifest.',
      deadlineAt: finiteOrNull(payload.deadlineAt),
      // The owner scan is synchronous once compliance is transmitted; never advertise an escape
      // action after the player has already chosen to submit.
      choices: [],
    });
  };

  const resolved = (payload) => {
    if (!payload || typeof payload.outcome !== 'string') return false;
    const deck = getPromptDeck();
    caseId = null;
    if (!deck) return false;
    deck.resolveDecision(CASE_ID);
    return !!bus.emit('toast', {
      text: `INSPECTION RESULT — ${resultText(payload.outcome)}`,
      kind: receiptKind(payload.outcome),
      ttl: RESULT_TTL_S,
    });
  };

  bus.on('lawfulInspection:offered', offered);
  bus.on('lawfulInspection:scanning', scanning);
  bus.on('lawfulInspection:resolved', resolved);
  // Other law lines are shown by a card or a receipt. These two have neither: a spoof the
  // patrol saw through (the scan simply starts), and a weir read the hold slipped past.
  const spoken = (payload) => {
    const id = String(payload?.id || '');
    const spoofFailed = id.startsWith('lawful-inspection:spoof-fail:');
    if (!payload?.text || (!spoofFailed && !id.startsWith('law:weir-evaded:'))) return;
    bus.emit('toast', { text: payload.text, kind: spoofFailed ? 'warn' : 'info', ttl: RESULT_TTL_S });
  };
  bus.on('law:voice', spoken);
  // sector:exit / game:new / game:load are deck-owned transitions now.

  return {
    el: null,
    offered, scanning, resolved,
    hide: () => !!(getPromptDeck() && getPromptDeck().resolveDecision(CASE_ID)),
    choose: () => false,
    tick: () => {},
    destroy: () => {
      for (const [event, handler] of [['lawfulInspection:offered', offered], ['lawfulInspection:scanning', scanning], ['lawfulInspection:resolved', resolved], ['law:voice', spoken]]) {
        try { bus.off && bus.off(event, handler); } catch (_) {}
      }
    },
  };
}

function isCase(payload) {
  return !!(payload && typeof payload.id === 'string' && payload.id
    && typeof payload.patrolWorldRecordId === 'string' && payload.patrolWorldRecordId);
}

function finiteOrNull(value) {
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function offerChoices(payload) {
  const choices = [{
    id: 'comply',
    label: 'Comply — hold for scan',
    title: 'Comply. Hold for cargo scan.',
  }];
  if (payload && payload.hasIllicit === true) {
    if (payload.sideLotId) choices.push({
      id: 'surrender_lot',
      label: 'Surrender crate · lose 480 cr bonus',
      title: 'Give up the side job. Your legal freight wage stays paid. The rest of your hold will be scanned.',
    });
    const bribe = Math.max(0, Math.round(Number(payload.bribeCost) || 0)).toLocaleString('en-US');
    const pct = Math.round((Number(payload.spoofChance) || 0.35) * 100);
    choices.push({
      id: 'bribe',
      label: `Bribe (${bribe} cr)`,
      title: 'Pay off the patrol officer to wave your hold through.',
    });
    choices.push({
      id: 'spoof',
      label: `Spoof manifest (${pct}%)`,
      title: 'Transmit forged manifest papers. Fails into a full scan if caught.',
    });
    choices.push({
      id: 'dump',
      label: 'Dump contraband',
      title: 'Jettison illicit cargo before the scan starts. Draws suspicion but avoids seizure fines.',
    });
  }
  return choices;
}

function offerDetail(deadlineAt, hasIllicit) {
  if (!Number.isFinite(deadlineAt)) return 'Patrol requests a manifest scan. Flight remains active.';
  if (hasIllicit === true) return 'Comply, bribe, spoof, dump, or burn out of range.';
  return 'Comply, or break range to escape.';
}

function resultText(outcome) {
  switch (outcome) {
    case 'cleared': return 'HOLD CLEAR — Concord releases your ship.';
    case 'contraband_discovered': return 'CONTRABAND SEIZED — cargo and penalty recorded.';
    case 'escaped': return 'INSPECTION ESCAPED — Concord records the refusal.';
    case 'collateral_assault': return 'INSPECTION ABORTED — firing on patrol is a lawful assault.';
    case 'collateral_patrol_destroyed': return 'PATROL DESTROYED — Concord records the attack.';
    case 'cloak_evaded': return 'PATROL LOST THE TRACE — inspection aborted.';
    case 'bribed': return 'WAVED THROUGH — the patrol credits your cooperation.';
    case 'spoofed': return 'PAPERS ACCEPTED — the forged manifest holds.';
    case 'dumped': return 'CONTRABAND DUMPED — jettison logged, suspicion noted.';
    default: return 'INSPECTION INTERRUPTED — no scan result recorded.';
  }
}

function receiptKind(outcome) {
  if (outcome === 'cleared' || outcome === 'bribed' || outcome === 'spoofed') return 'success';
  if (outcome === 'dumped') return 'warn';
  if (String(outcome).startsWith('collateral') || outcome === 'contraband_discovered') return 'danger';
  return 'info';
}

function inertPrompt() {
  return {
    el: null, offered: () => false, scanning: () => false, resolved: () => false,
    hide: () => false, choose: () => false, tick: () => {}, destroy: () => {},
  };
}

export default createLawfulInspectionPrompt;
