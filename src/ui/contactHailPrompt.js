// Compact target hail beside the comms log. Simulation validation lives in scanner.js; this module
// only consumes scanner receipts, emits intents, and renders compact scanner-owned actions.

import {
  CONTACT_HAIL_RECEIPT_TTL_S,
  CONTACT_HAIL_REQUEST_TTL_S,
} from '../data/contactHail.js';
import { firstIronContactIdentity, firstIronCourseCurrent } from '../data/heliosFirstIronContact.js';
import { markTold } from '../systems/deedRecord.js';
import { trapOverlayTab, focusFirstControl } from './overlayFocusTrap.js';
import { isUiInteractionFenced } from './input.js';
import { createMorphLabel } from './effects/morphLabel.js';
import { icon as stationIcon } from './station/icons.js';
import { crestSvg } from './orrery/crests.js';
import {
  buildHailRibbonPath,
  hailCaseLine,
  hailCaseWord,
  hailFrequencyText,
  resolveHailVisual,
} from './commsRadial.js';
import { getPromptDeck } from './promptDeck.js';
import { promptAnswerKey, promptAnswerSlot } from '../data/inputContexts.js';
import { registerScreenHandler } from '../core/inputCapture.js';
import { hailFallbackAvailability, selectHailTarget } from './hailTarget.js';
import { inSwarmRun } from './swarmGlass.js';

const ROUTE_READING_GRACE_S = 30;
// The chip's nearest-contact watch: four reads a second of simulation time, the same bounded
// cadence the scanner polls range/classification at — never a per-frame scan.
const FALLBACK_PROBE_S = 0.25;

function clamp01(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return 0;
  if (n <= 0) return 0;
  if (n >= 1) return 1;
  return n;
}

export function createContactHailPrompt(ctx) {
  const { state, bus } = ctx;
  // G16-02: the detail panel rides the Stage's prompt slot inside the shared .dp-glass frame —
  // the injected sheet retired to styles/ui.css, where the panel's face and anchored seat stay
  // scoped to the legacy #ui-root mount this file keeps for a host with no live Stage.
  const stage = ctx && ctx.stage && typeof ctx.stage.show === 'function' ? ctx.stage : null;

  const root = document.createElement('div');
  root.id = 'sf-contact-hail';
  root.hidden = true;
  root.innerHTML = `
    <button type="button" class="sf-contact-hail__button" data-k="hail" disabled
      aria-label="Hail selected contact">HAIL</button>
    <aside class="sf-contact-hail__panel" data-k="panel" role="region" aria-live="polite"
      aria-atomic="true" hidden>
      <button type="button" class="sf-contact-hail__deck" data-k="deck"
        aria-label="Open tactical hail deck">
        <span class="sf-contact-hail__crest" data-k="crest"></span>
        <span class="sf-contact-hail__who">
          <span class="sf-contact-hail__pilot" data-k="pilot">No contact</span>
          <span class="sf-contact-hail__class" data-k="classword">Channel idle</span>
        </span>
        <span class="sf-contact-hail__freq" data-k="freq"></span>
        <svg class="sf-contact-hail__ribbon" viewBox="0 0 152 24" aria-hidden="true" focusable="false">
          <path data-k="ribbon"></path>
        </svg>
      </button>
      <div class="sf-contact-hail__lines" data-k="lines"></div>
      <div class="sf-contact-hail__actions" data-k="actions"></div>
      <button type="button" class="sf-contact-hail__close" data-k="close" hidden aria-label="Close route details">Close details</button>
    </aside>`;
  const uiRoot = document.getElementById('ui-root');
  // The hail chip flows with the tracker column beside its COMMS chip (comms.js adopts the same
  // way). hud.js's adoptCommsChrome re-parents it into the comms tape on the real route; the
  // self-adoption covers mounts that land after that pass — the fixed corner seat painted over
  // the tracker heading whenever both were up (bench flight-speaker 2026-11-14).
  const backlogChip = typeof document.getElementById === 'function' ? document.getElementById('sf-comm-backlog-btn') : null;
  const trackerColumn = typeof document.querySelector === 'function' ? document.querySelector('.sf-leftcontext') : null;
  if (backlogChip && trackerColumn && trackerColumn.contains(backlogChip)) backlogChip.after(root);
  else if (trackerColumn) trackerColumn.appendChild(root);
  else uiRoot.appendChild(root);

  const hailButton = root.querySelector('[data-k="hail"]');
  const panel = root.querySelector('[data-k="panel"]');
  // hud.js re-seats #sf-contact-hail into the comms tape inside .sf-leftcontext, and that column
  // clips every descendant outside its box — the absolute panel would paint nowhere. The panel is
  // an overlay, not tape content: the Stage's prompt slot hosts it (fallback: #ui-root, anchored
  // to the button's rect as before).
  if (!stage) uiRoot.appendChild(panel);
  const linesEl = panel.querySelector('[data-k="lines"]');
  const actionsEl = panel.querySelector('[data-k="actions"]');
  const closeBtn = panel.querySelector('[data-k="close"]');
  const deckBtn = panel.querySelector('[data-k="deck"]');
  const crestEl = panel.querySelector('[data-k="crest"]');
  const pilotEl = panel.querySelector('[data-k="pilot"]');
  const classEl = panel.querySelector('[data-k="classword"]');
  const ribbonPath = panel.querySelector('[data-k="ribbon"]');
  const freqHost = panel.querySelector('[data-k="freq"]');
  const freqMorph = createMorphLabel(freqHost, { text: 'Freq idle' });

  let active = null;
  let routeReadUntil = null;
  let availability = { enabled: false, targetId: null, kind: null, label: 'HAIL' };
  let fallback = null;
  let nextFallbackProbeAt = 0;
  let nextTicketCheckAt = 0;
  let ticketPainted = false;
  let destroyed = false;
  let previousFreq = '';
  let nextRibbonUpdateAt = 0;
  let toldRequestId = null;
  let panelHandle = null;
  let firstIronOffer = null;
  let courseRevision = 0;

  // Keep the authored relationship on the fallback mount: the panel hangs 71px left and 38px
  // below the channel button. The staged panel takes the prompt slot's seat instead.
  function syncPanelPosition() {
    if (panel.hidden || panelHandle) return;
    const r = root.getBoundingClientRect();
    if (!r.width && !r.height) return;
    panel.style.left = `${Math.max(8, Math.round(r.left) - 71)}px`;
    panel.style.top = `${Math.round(r.top) + 38}px`;
  }

  function activePayload() {
    if (active) return active;
    if (!availability.enabled || availability.targetId == null) return null;
    return {
      targetId: availability.targetId,
      kind: availability.kind || null,
      lines: [availability.label || 'CONTACT'],
      expiresAt: (Number(state.simTime) || 0) + CONTACT_HAIL_REQUEST_TTL_S,
    };
  }

  function updateDeckVisual(force = false) {
    if (panel.hidden && !force) return;
    syncPanelPosition();
    const payload = activePayload();
    if (!payload) {
      deckBtn.hidden = true;
      return;
    }
    const visual = resolveHailVisual(state, payload, availability);
    if (!visual) {
      deckBtn.hidden = true;
      return;
    }
    deckBtn.hidden = false;
    crestEl.innerHTML = crestSvg(visual.factionId, 22) || stationIcon('target', 22);
    pilotEl.textContent = visual.pilot;
    // A selected route can contain actionable prose, not a ship-class word.
    classEl.textContent = payload?.choice === 'route' ? 'Route details · snapshot' : hailCaseWord(visual.classWord);
    const now = Number(state.simTime) || 0;
    const ttl = active && active.choice ? CONTACT_HAIL_RECEIPT_TTL_S : CONTACT_HAIL_REQUEST_TTL_S;
    const amplitude = active
      ? clamp01((Number(active.expiresAt) - now) / Math.max(1, ttl))
      : 0.22;
    ribbonPath.setAttribute('d', buildHailRibbonPath(visual.seed, amplitude, visual.density));
    const freq = hailFrequencyText(amplitude, visual.density);
    const dir = previousFreq && freq > previousFreq ? 'up' : previousFreq && freq < previousFreq ? 'down' : 'flat';
    freqMorph.set(freq.replace(/^FREQ /, 'Freq '), { dir });
    previousFreq = freq;
  }

  function hidePanel() {
    firstIronOffer = null;
    active = null;
    routeReadUntil = null;
    fallback = null;
    nextFallbackProbeAt = 0;
    nextTicketCheckAt = 0;
    if (panel.contains(document.activeElement)) hailButton.focus?.();
    closeBtn.hidden = true;
    if (panelHandle) { panelHandle.clear(); panelHandle = null; }
    panel.hidden = true;
    root.classList.remove('sf-contact-hail--offer');
    panel.classList.remove('sf-contact-hail__panel--detail', 'sf-contact-hail__panel--resident');
    panel.removeAttribute('tabindex');
    linesEl.replaceChildren();
    actionsEl.replaceChildren();
    paintChip();
    updateDeckVisual(true);
  }

  function closeChannel() {
    const closed = active;
    hidePanel();
    if (closed?.residentChannel) bus.emit('contactHail:cancel', {
      requestId: closed.requestId, targetId: closed.targetId,
    });
  }

  function clearReceipt(payload) {
    // Scanner still expires its receipt at four seconds. Only its exact expiry notice
    // may leave this zero-action route snapshot on screen for reading.
    if (active && routeReadUntil != null && payload?.reason === 'expired'
      && active.requestId != null && payload.requestId === active.requestId
      && payload.targetId === active.targetId) return;
    hidePanel();
  }

  function receiveOffer(payload) {
    firstIronOffer = payload?.firstIronHail && payload.targetId === state.player.targetId
      ? { payload, courseRevision } : null;
    return render(payload);
  }

  function receiveResponse(payload) {
    const pending = firstIronOffer, course = payload?.firstIronCourse;
    const offered = pending?.payload, identity = offered?.firstIronHail;
    const matching = offered && payload?.requestId === offered.requestId && payload.targetId === offered.targetId;
    if (course && !matching) return false; // A duplicate/older reply cannot replace newer contact detail.
    if (matching) firstIronOffer = null;
    const target = state.entities?.get(payload?.targetId), player = state.entities?.get(state.playerId);
    const liveIdentity = course && firstIronContactIdentity(state, target);
    const valid = course && identity && payload.choice === 'route'
      && payload.requestId === offered.requestId && payload.targetId === offered.targetId
      && offered.actions?.some(a => a.id === 'route') && offered.expiresAt > state.simTime
      && pending.courseRevision === courseRevision && !isUiInteractionFenced(state)
      && state.mode === 'flight' && !state.ui?.docked && !state.player?.flags?.docked && !state.save?.restoring
      && state.player.targetId === target?.id && target?.alive && player?.alive
      && target.occupantGeneration === identity.generation && player.id === identity.playerId
      && player.occupantGeneration === identity.playerGeneration
      && state.world?.currentSectorId === course.sectorId && course.sectorId === 'sector_helios_prime'
      && (state.world.enterSerial ?? 0) === identity.enterSerial
      && Object.keys(identity).every(k => course[k] === identity[k])
      && liveIdentity && Object.keys(liveIdentity).every(k => identity[k] === liveIdentity[k])
      && (identity.phase !== 'homebound' || course.targetEntityId === identity.buyerId)
      && Number.isFinite(course.pos?.x) && Number.isFinite(course.pos?.z)
      && firstIronCourseCurrent(state, target, course);
    if (valid) bus.emit('ui:setCourse', { pos: { ...course.pos }, sectorId: course.sectorId,
      ...(identity.phase === 'homebound' ? { targetEntityId: identity.buyerId } : {}),
      label: course.label, reason: course.reason, autopilot: false });
    else if (course) return render({ ...payload, lines: ['COURSE NOT MARKED · Your current course is unchanged.',
      'Hail the cutter again if you still want directions for your first iron.'] });
    return render(payload);
  }

  function render(payload) {
    if (!payload || payload.targetId !== state.player.targetId) return false;
    active = { ...payload };
    const detail = payload.choice === 'route';
    // Retain a read-only reply for reading, never extend simulation receipts or actions.
    routeReadUntil = detail && !(payload.actions?.length)
      ? (Number(state.simTime) || 0) + ROUTE_READING_GRACE_S : null;
    closeBtn.hidden = !detail && payload.residentChannel !== true;
    closeBtn.setAttribute('aria-label', payload.residentChannel ? 'Close resident conversation' : 'Close route details');
    closeBtn.textContent = payload.residentChannel ? 'Close channel' : 'Close details';
    panel.classList.toggle('sf-contact-hail__panel--detail', detail);
    panel.classList.toggle('sf-contact-hail__panel--resident', payload.residentChannel === true);
    // Keyboard users can focus and scroll a long chosen route.
    if (detail) panel.setAttribute('tabindex', '0');
    else panel.removeAttribute('tabindex');
    const lines = Array.isArray(payload.lines) ? payload.lines : [];
    const actions = Array.isArray(payload.actions) ? payload.actions : [];
    // Scanner deliberately caps normal lines at two; advice has its own bounded
    // transport field and one visible wrapped row. Never extend receipt lifetime.
    const towAdvice=payload.kind==='tally_three'&&typeof payload.towAdvice==='string'
      ?payload.towAdvice.trim().slice(0,240):'';
    const shown = lines.slice(0, 2).map(hailCaseLine);
    linesEl.replaceChildren(...shown.map((line) => {
      const row = document.createElement('div');
      row.className = 'sf-contact-hail__line';
      row.textContent = line;
      return row;
    }));
    if(towAdvice){
      const row=document.createElement('div');
      row.className='sf-contact-hail__line sf-contact-hail__tow-advice';
      row.textContent=towAdvice;linesEl.appendChild(row);
    }
    actionsEl.replaceChildren(...actions.slice(0, 3).map((action, index) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.dataset.choice = action.id;
      const label = hailCaseWord(action.label);
      button.textContent = `${promptAnswerKey(index) || '·'} · ${label}`;
      button.setAttribute('aria-label', `${label}. Key ${promptAnswerKey(index)}.`);
      return button;
    }));
    panel.hidden = false;
    root.classList.add('sf-contact-hail--offer');
    // WS6: keyboard/pad users land inside the panel and get their focus back when it closes.
    if (!panel.contains(document.activeElement)) openerEl = document.activeElement;
    focusFirstControl(panel);
    if (stage && !panelHandle) {
      panelHandle = stage.show('prompt', panel, { id: 'contact-hail', severity: 'info' });
    }
    // THE WORLD REMEMBERS (U-E): a patrol that opened with a deed has now actually said it, once.
    if (payload.deedId && payload.requestId !== toldRequestId) {
      toldRequestId = payload.requestId;
      markTold(state, payload.deedId, { by: `hail:${payload.targetId}` });
    }
    panel.setAttribute('aria-label', [...shown,...(towAdvice?[towAdvice]:[])].join(' '));
    nextRibbonUpdateAt = Number(state.simTime) || 0;
    updateDeckVisual(true);
    // The header already names the contact ("CUTTER TERN" over "Civilian freight"); a body line that only
    // repeats it ("CUTTER TERN · Civilian freight") says nothing new.
    const headerText = `${pilotEl.textContent} · ${classEl.textContent}`.trim().toLowerCase();
    for (const row of [...linesEl.children]) {
      if (String(row.textContent || '').trim().toLowerCase() === headerText) row.remove();
    }
    return true;
  }

  // The chip answers for the scanner-published contact when it has one; otherwise for the
  // nearest answering contact the fallback watch found (the same contact Hold Alt would hail).
  function chipAvailability() {
    if (availability.enabled) return availability;
    return fallback && fallback.enabled ? fallback : null;
  }

  function ticketNow() {
    const shown = chipAvailability();
    return !!shown && (shown.firstIron === true
      || !!firstIronContactIdentity(state, state.entities && state.entities.get(shown.targetId)));
  }

  // A contact moving out of reach disables Hail in the desktop toolbar.
  // The standalone chip still appears only when there's a contact to hail.
  function chipHidden(shown) {
    return !shown && !active && root.parentNode?.id !== 'sf-visor-utility-row';
  }

  function paintChip() {
    const shown = chipAvailability();
    hailButton.disabled = !shown;
    hailButton.textContent = shown && shown.workGlyph ? `${shown.workGlyph} HAIL` : 'HAIL';
    hailButton.setAttribute('aria-label', shown
      ? [shown.label, shown.workLabel].filter(Boolean).join('. ')
      : 'Hail unavailable for selected contact');
    // A ticket that names this contact (the seam cutter's Mark first iron) keeps the chip painted
    // through the teach/fight hide rule: the ticket tells the pilot to tap it.
    const ticket = ticketNow();
    ticketPainted = ticket;
    if (ticket) root.setAttribute('data-ticket', '1'); else root.removeAttribute('data-ticket');
    root.classList.toggle('sf-contact-hail--ready', !!shown);
    // Adventure door only (FND-STRUCT-DOOR-UI): no hail chip or deck in a Swarm run,
    // not even the disabled toolbar seat.
    root.hidden = inSwarmRun(state) || chipHidden(shown);
  }

  function applyAvailability(payload) {
    availability = payload || { enabled: false, targetId: null, kind: null, label: 'HAIL' };
    // The scanner just spoke about the selection: any nearest-contact guess is stale until the
    // next fallback probe reads the current world.
    fallback = null;
    nextFallbackProbeAt = 0;
    paintChip();
    if (active && (!availability.enabled || availability.targetId !== active.targetId)) hidePanel();
    updateDeckVisual(true);
  }

  function watchNearestHail() {
    if (availability.enabled) return false;
    if (state.mode !== 'flight' || state.ui && state.ui.docked) return false;
    // A live Swarm round is a fight: the chip never lights beside whichever raider is nearest, and
    // no offer is built four times a second over the crowd. Holding Alt still hails there on demand.
    if (inSwarmRun(state)) return false;
    return !isUiInteractionFenced(state);
  }

  function request(source = 'pointer') {
    if (isUiInteractionFenced(state)) return false;
    const shown = chipAvailability();
    if (!shown || !shown.enabled) return false;
    // The radial writes the selection before the request; the chip does the same so the scanner
    // validates the offer against the contact the player actually tapped.
    if (!availability.enabled) selectHailTarget(state, shown.targetId);
    bus.emit('contactHail:request', { targetId: shown.targetId, source });
    return true;
  }

  function choose(choice, source = 'pointer') {
    if (isUiInteractionFenced(state) || !active || !choice) return false;
    bus.emit('contactHail:choice', {
      requestId: active.requestId,
      targetId: active.targetId,
      choice,
      source,
    });
    return true;
  }

  function onPanelClick(event) {
    if (isUiInteractionFenced(state)) return;
    const button = event.target && event.target.closest && event.target.closest('[data-choice]');
    if (!button || !panel.contains(button)) return;
    choose(button.dataset.choice, 'pointer');
  }

  function onDeckClick(event) {
    event.preventDefault();
    if (isUiInteractionFenced(state)) return;
    const targetId = active && active.targetId != null
      ? active.targetId
      : availability && availability.targetId != null
        ? availability.targetId
        : null;
    if (targetId == null) return;
    bus.emit('contactHail:deck:open', { targetId, source: 'prompt' });
  }

  function onKeyDown(event) {
    // WS6: while the details panel is open it owns Escape and Tab — Escape closes and restores
    // focus without popping Pause underneath; Tab cycles inside the panel instead of leaking.
    if (!panel.hidden) {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        hidePanel();
        if (openerEl && openerEl.isConnected) { try { openerEl.focus(); } catch (_) {} }
        openerEl = null;
        return true;
      }
      if (event.key === 'Tab') return trapOverlayTab(panel, event);
    }
    if (isUiInteractionFenced(state) || !active || event.altKey || event.ctrlKey || event.metaKey) return;
    // The decision deck owns the digits while any decision is live — the hail panel's numbered
    // choices step aside rather than race it (pre-deck, both capture listeners fired).
    const deck = getPromptDeck();
    if (deck && deck.size > 0) return;
    // R17: the hail answers on 6/7/8 — keys 1–5 stay the powers in flight.
    const index = promptAnswerSlot(event.code);
    if (index < 0) return;
    const action = active.actions && active.actions[index];
    if (!action) return;
    event.preventDefault();
    event.stopPropagation();
    choose(action.id, 'keyboard');
    return true;
  }

  function tick() {
    if (destroyed) return;
    // The ticket (the seam cutter's Mark first iron) can start or end without any availability event;
    // re-read it at the fallback cadence so the chip's data-ticket flag never goes stale.
    const ticketClock = Number(state.simTime) || 0;
    if (ticketClock >= nextTicketCheckAt) {
      nextTicketCheckAt = ticketClock + FALLBACK_PROBE_S;
      if (ticketNow() !== ticketPainted || root.hidden !== chipHidden(chipAvailability())) paintChip();
    }
    if (inSwarmRun(state)) {
      if (active || !panel.hidden) hidePanel();
      if (!root.hidden) root.hidden = true;
    }
    if (active) {
      const now = Number(state.simTime) || 0;
      if (active.targetId !== state.player.targetId
        || state.mode !== 'flight' || state.ui && state.ui.docked
        || (routeReadUntil == null ? Number(active.expiresAt) <= now
          : routeReadUntil <= now && !panel.contains(document.activeElement))) hidePanel();
    }
    if (!panel.hidden) {
      const now = Number(state.simTime) || 0;
      if (now >= nextRibbonUpdateAt) {
        updateDeckVisual();
        nextRibbonUpdateAt = now + 0.12;
      }
    }
    if (!watchNearestHail() || !panel.hidden) {
      if (fallback) {
        fallback = null;
        paintChip();
      }
      return;
    }
    const now = Number(state.simTime) || 0;
    if (now < nextFallbackProbeAt) return;
    nextFallbackProbeAt = now + FALLBACK_PROBE_S;
    const next = hailFallbackAvailability(state);
    const previousTarget = fallback && fallback.enabled ? fallback.targetId : null;
    const previousTicket = !!(fallback && fallback.firstIron);
    fallback = next && next.enabled ? next : null;
    if ((fallback ? fallback.targetId : null) !== previousTarget || !!(fallback && fallback.firstIron) !== previousTicket) paintChip();
  }

  function destroy() {
    destroyed = true;
    for (const [event, handler] of busBindings) bus.off(event, handler);
    disposeKeyDown();
    deckBtn.removeEventListener('click', onDeckClick);
    closeBtn.removeEventListener('click', closeChannel);
    try { freqMorph.dispose(); } catch (_) {}
    if (panelHandle) { panelHandle.clear(); panelHandle = null; }
    panel.remove();
    root.remove();
  }

  let openerEl = null;
  closeBtn.addEventListener('click', closeChannel);
  hailButton.addEventListener('click', () => request('pointer'));
  panel.addEventListener('click', onPanelClick);
  deckBtn.addEventListener('click', onDeckClick);
  const disposeKeyDown = registerScreenHandler({ shortcut: 'flight', onKeyCapture: onKeyDown });
  const busBindings = [
    ['contactHail:availability', applyAvailability],
    ['contactHail:offer', receiveOffer],
    ['contactHail:response', receiveResponse],
    ['ui:setCourse', () => { courseRevision++; }],
    ['nav:waypoint', () => { courseRevision++; }],
    ['contactHail:clear', clearReceipt],
    ['contactHail:handoff', hidePanel],
    ['game:new', hidePanel],
    ['game:load', hidePanel],
    ['save:loaded', hidePanel],
    ['dock:docked', hidePanel],
    ['mode:changed', hidePanel],
  ];
  for (const [event, handler] of busBindings) bus.on(event, handler);

  return { el: root, tick, request, choose, hide: hidePanel, destroy,
    // tick() works while an offer lives, the panel still shows (ribbon refresh), or the chip is
    // watching for a contact the player can hail without choosing one first.
    get isActive() { return !destroyed && (active != null || !panel.hidden || availability.enabled || watchNearestHail()); } };
}


export default createContactHailPrompt;
