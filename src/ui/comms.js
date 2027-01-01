// src/ui/comms.js — the narrative overlay layer.
//
// Four event-driven surfaces, three of them driven by the story system (src/systems/story.js):
//
//   1. COMMS LOG  — listens to `comms:popup`. A left-edge feed of channel noise. Most lines are
//                   ambient (not for the player). The ones that ARE for the player don't name them.
//                   Mirrors the alerts.js pattern (queue, raise, fade). Closable entries; the comms key
//                   opens a scrollable backlog so the player can re-read what they missed.
//   2. GRAFFITI   — listens to `graffiti:show{ line, where }`. 'bulkhead' = a line on
//                   the player's own ship: read once in the caption seat, then it stays on the hull. Any other place is scratched where the player can read
//                   it, including while the dock is open.
//   3. ENDGAME    — A/B live on the Ashfall board; C/D/E use short contextual confirmations.
//                   five choices (A–E). Emits `ui:endgameChoose{ choice }`.
//   4. EPILOGUE   — one restrained outcome card after a final disposition or sandbox continuation.
//
// Pure DOM + event listeners. Reads ctx.state only for the backlog; never mutates sim state (§0.6).
// CSS lives in styles/ui.css (G16-02 retired the injected sheet there).

import { finite } from '../core/math.js';
import { BINDINGS, onPromptControlsChanged, promptText } from './bindings.js';
import { registerScreenHandler } from '../core/inputCapture.js';
import { isTextEntryTarget } from '../input/textEntry.js';
import { setCommsReplayPadHandler } from '../systems/gamepad.js';
import { isUiInteractionFenced } from './input.js';
import { isConfirmOpen } from './confirm.js';
import { playCommsLine } from './calloutVoice.js';
import { createPirateParleyPrompt } from './pirateParleyPrompt.js';
import { createSpecial500InvoicePrompt } from './special500InvoicePrompt.js';
import { createSpecial500ConfessionalPrompt } from './special500ConfessionalPrompt.js';
import { createSectorLawPresenter } from './sectorLawPresenter.js';
import { createSignalInvestigationPrompt } from './signalInvestigationPrompt.js';
import { createRecoveryEncounterPrompt } from './recoveryEncounterPrompt.js';
import { createContactHailPrompt } from './contactHailPrompt.js';
import { createCommsRadial } from './commsRadial.js';
import { injectMenuSlip } from './orrery/menuSlip.js';
import { createContextWheel } from './contextWheel.js';
import { createEndingEpilogue } from './endingEpilogue.js';
import { createCommsTrace } from './effects/commsTrace.js';
import { openingInstructionSolo, VOICE_SEAT_ORDER } from './hudAttention.js';
import { isAdventureFlight } from './attentionGlass.js';
import { inSwarmRun, isSwarmGlass } from './swarmGlass.js';
import { createSpeakerCard, castPortraitFor } from './speakerCard.js';
import { requestUiFrame } from './uiFrameClock.js';
import { wallNowMs as nowMs } from '../core/wallNow.js';
import { escapeHtml } from './views/identity.js';

// G16-02: the injected sheet retired to styles/ui.css. The backlog log and the endgame
// choice scrim seat inside the Stage's dialog slot (the screens host — the same tier they
// always held); the feed, the COMMS button, the trace host and the place graffiti stay on
// their authored mounts — persistent HUD chrome and world-anchored lines, not popups.
const dialogHost = (ctx) =>
  (ctx && ctx.stage && typeof ctx.stage.slotEl === 'function' && ctx.stage.slotEl('dialog'))
  || document.getElementById('ui-root');
// G16-03: a transient centre dialog (endgame choice, scavenger claim) is admitted through the
// Stage's dialog seat — it queues behind an open station/menu screen or another dialog and
// mounts when the seat frees. Buttons keep their own click ownership; `open` lands on mount.
function seatDialog(ctx, wrap, id) {
  const stage = ctx && ctx.stage && typeof ctx.stage.show === 'function' ? ctx.stage : null;
  const open = () => requestUiFrame(() => {
    if (!wrap.isConnected || wrap.inert) return;
    const hud = document.getElementById('hud');
    if (hud && !hud.inert && !hud.contains(wrap)) {
      hud.inert = true;
      wrap._sfCoveredHud = hud;
    }
    wrap.classList.add('open');
    wrap.focus({ preventScroll: true });
  });
  if (!stage) { dialogHost(ctx).appendChild(wrap); open(); return null; }
  return stage.show('dialog', wrap, { id, severity: 'warn', bare: true, onMount: open });
}
const PLACE_GRAFFITI_HOLD_MS = 8000;
const PLACE_GRAFFITI_FADE_MS = 400;

/** Flight shows both lines. A dock keeps the place line and hides the ship's bulkhead. A menu hides both. */
export function placeGraffitiDisplay(visible, docked) {
  return {
    bulkhead: visible ? 'block' : 'none',
    airlock: (visible || docked) ? '' : 'none',
  };
}

/**
 * Bulkhead lines stay on the ship. Place lines use the station tape while docked,
 * the flight overlay otherwise, and are remembered on state.ui.graffiti for a later reader.
 * The two surfaces never share a node.
 */
/** Writing on a wall shares its seat with spoken words and waits behind them (hud.js seatCaptionSpeaker).
    Its reading time runs only while it can be read; after this long behind others it is let go. */
const PLACE_GRAFFITI_PATIENCE_MS = 24000;
function readFor(el, arm, done) {
  let polls = PLACE_GRAFFITI_PATIENCE_MS / 500;
  const waits = () => el.style?.visibility === 'hidden' && polls > 0;
  const read = () => {
    if (waits()) { polls -= 1; arm(setTimeout(read, 500)); }
    else arm(setTimeout(() => (waits() ? read() : done()), PLACE_GRAFFITI_HOLD_MS));
  };
  read();
}

export function mountPlaceGraffiti(bus, state, parent, resolveHud = null) {
  const homeParent = parent;
  const ownerDocument = parent && parent.ownerDocument ? parent.ownerDocument : globalThis.document;
  const bulkhead = ownerDocument.createElement('div');
  bulkhead.className = 'sf-bulkhead';
  bulkhead.id = 'sf-bulkhead';
  bulkhead.setAttribute('aria-hidden', 'true');
  const bulkheadLine = ownerDocument.createElement('div');
  bulkheadLine.className = 'sf-bulkhead__line';
  bulkhead.appendChild(bulkheadLine);

  const airlock = ownerDocument.createElement('div');
  airlock.className = 'sf-airlock';
  airlock.id = 'sf-airlock';
  airlock.setAttribute('aria-hidden', 'true');
  airlock.setAttribute('aria-live', 'polite');
  const airlockLine = ownerDocument.createElement('div');
  airlockLine.className = 'sf-airlock__line';
  airlock.appendChild(airlockLine);

  parent.appendChild(bulkhead);
  parent.appendChild(airlock);

  let bulkheadTimer = 0;
  let bulkheadHud = null;
  function clearBulkhead() {
    clearTimeout(bulkheadTimer);
    bulkheadTimer = 0;
    bulkhead.classList.remove('sf-bulkhead--visible');
    bulkhead.setAttribute('aria-hidden', 'true');
    bulkheadHud?.releaseExternalFlightCaption?.(bulkhead);
    bulkheadHud = null;
  }

  let hideTimer = 0;
  let fadeTimer = 0;
  let fadeGeneration = 0;
  let alive = true;
  let showing = null;
  let fadingOut = false;
  let registeredHud = null;
  const pending = [];

  function syncFlightCaptionRegistration(refresh = false) {
    const shouldRegister = alive && (showing || fadingOut) && state.mode === 'flight'
      && !(state.ui && state.ui.docked) && airlock.style.display !== 'none';
    const hud = typeof resolveHud === 'function' ? resolveHud() : null;
    if (!shouldRegister) {
      if (registeredHud && typeof registeredHud.releaseExternalFlightCaption === 'function') {
        registeredHud.releaseExternalFlightCaption(airlock);
      }
      if (hud && hud !== registeredHud && typeof hud.releaseExternalFlightCaption === 'function') {
        hud.releaseExternalFlightCaption(airlock);
      }
      registeredHud = null;
      airlock.classList.remove('sf-airlock--flight-safe');
      return;
    }
    airlock.classList.add('sf-airlock--flight-safe');
    if (registeredHud && registeredHud !== hud
      && typeof registeredHud.releaseExternalFlightCaption === 'function') {
      registeredHud.releaseExternalFlightCaption(airlock);
      registeredHud = null;
    }
    if (hud && typeof hud.registerExternalFlightCaption === 'function') {
      if (registeredHud !== hud) {
        hud.registerExternalFlightCaption(airlock);
        registeredHud = hud;
      } else if (refresh && typeof hud.refreshExternalFlightCaption === 'function') {
        hud.refreshExternalFlightCaption(airlock);
      }
    }
  }

  function syncAirlockPlacement(refreshFlightCaption = false) {
    if (!alive || !airlock) return;
    // The berth tape is the station's existing narrative lane. Keep a live place line in that
    // lane's normal flow while docked, rather than floating it over the dossier/footer.
    const dockedQuoteVisible = (showing || fadingOut) && state.ui && state.ui.docked === true
      && airlock.style.display !== 'none';
    const tape = dockedQuoteVisible
      ? ownerDocument?.querySelector?.('#screens > .sx-berth.orr-station:not([aria-hidden="true"]) .sxb-tape') || null
      : null;
    const destination = tape || homeParent;
    if (destination && airlock.parentNode !== destination) {
      if (tape && typeof tape.insertBefore === 'function') tape.insertBefore(airlock, tape.firstChild || null);
      else if (typeof destination.appendChild === 'function') destination.appendChild(airlock);
    }
    if (tape) airlock.classList.add('sf-airlock--station');
    else airlock.classList.remove('sf-airlock--station');
    syncFlightCaptionRegistration(refreshFlightCaption);
  }

  // Dock intent reaches this module before uiRoot commits `state.ui.docked`; the screen-top event
  // follows that writer and fires after the station root has been mounted and made visible.
  const onDockPlacement = () => syncAirlockPlacement();
  const offDocked = bus.on('dock:docked', onDockPlacement);
  const offUndocked = bus.on('dock:undocked', onDockPlacement);
  const offScreenTop = bus.on('ui:screenTop', onDockPlacement);

  function rememberPlace(p) {
    if (!state.ui) state.ui = {};
    if (!state.ui.graffiti) state.ui.graffiti = [];
    const key = p.where + ':' + p.line;
    if (state.ui.graffiti.some((g) => (g.where + ':' + g.line) === key)) return;
    state.ui.graffiti.push({ line: p.line, where: p.where, beat: p.beat, author: p.author });
    while (state.ui.graffiti.length > 8) state.ui.graffiti.shift();
  }

  function samePlace(a, b) {
    return !!a && !!b && a.line === b.line && a.where === b.where;
  }

  function pumpPlace() {
    if (!alive || showing || pending.length === 0) return;
    if (fadeTimer) clearTimeout(fadeTimer);
    fadeTimer = 0;
    fadeGeneration += 1;
    fadingOut = false;
    const next = pending.shift();
    showing = next;
    airlockLine.textContent = next.line;
    airlock.classList.add('sf-airlock--visible');
    airlock.setAttribute('aria-hidden', 'false');
    airlock.setAttribute('aria-label', next.where + ' graffiti: ' + next.line);
    syncAirlockPlacement(true);
    readFor(airlock, (timer) => { hideTimer = timer; }, () => {
      hideTimer = 0;
      if (!alive) return;
      showing = null;
      if (pending.length) {
        pumpPlace();
        return;
      }
      airlock.classList.remove('sf-airlock--visible');
      airlock.setAttribute('aria-hidden', 'true');
      fadingOut = true;
      const fadeToken = ++fadeGeneration;
      syncAirlockPlacement();
      fadeTimer = setTimeout(() => {
        fadeTimer = 0;
        if (!alive || fadeToken !== fadeGeneration || showing || pending.length) return;
        fadingOut = false;
        syncAirlockPlacement();
      }, PLACE_GRAFFITI_FADE_MS);
    });
  }

  function showPlace(p) {
    rememberPlace(p);
    const next = { line: p.line, where: p.where || 'airlock' };
    if (samePlace(showing, next) || samePlace(pending[pending.length - 1], next)) return;
    pending.push(next);
    pumpPlace();
  }

  const onShow = (p) => {
    if (!p || !p.line) return;
    if (p.where === 'bulkhead') {
      bulkheadLine.textContent = p.line;
      bulkhead.classList.add('sf-bulkhead--visible');
      bulkhead.setAttribute('aria-label', 'Bulkhead graffiti: ' + p.line);
      bulkhead.setAttribute('aria-hidden', 'false');
      clearTimeout(bulkheadTimer);
      bulkheadHud = typeof resolveHud === 'function' ? resolveHud() : null;
      bulkheadHud?.registerExternalFlightCaption?.(bulkhead);
      readFor(bulkhead, (timer) => { bulkheadTimer = timer; }, clearBulkhead);
      return;
    }
    showPlace(p);
  };
  const off = bus.on('graffiti:show', onShow);

  function destroy() {
    if (!alive) return;
    alive = false;
    clearBulkhead();
    if (hideTimer) clearTimeout(hideTimer);
    if (fadeTimer) clearTimeout(fadeTimer);
    hideTimer = 0;
    fadeTimer = 0;
    fadeGeneration += 1;
    showing = null;
    fadingOut = false;
    pending.length = 0;
    if (registeredHud && typeof registeredHud.releaseExternalFlightCaption === 'function') {
      registeredHud.releaseExternalFlightCaption(airlock);
    }
    registeredHud = null;
    airlock.classList.remove('sf-airlock--flight-safe');
    if (typeof offDocked === 'function') offDocked();
    else bus?.off?.('dock:docked', onDockPlacement);
    if (typeof offUndocked === 'function') offUndocked();
    else bus?.off?.('dock:undocked', onDockPlacement);
    if (typeof offScreenTop === 'function') offScreenTop();
    else bus?.off?.('ui:screenTop', onDockPlacement);
    if (typeof off === 'function') off();
    else if (bus && typeof bus.off === 'function') bus.off('graffiti:show', onShow);
    bulkhead.remove();
    airlock.remove();
  }

  return { bulkhead, airlock, bulkheadLine, airlockLine, syncPlacement: syncAirlockPlacement, destroy };
}

// category → accent color + label prefix. Most are NOT addressed to the player.
const CATEGORY_STYLE = {
  machine:  { color: 'var(--dp-ice)', tag: 'Automated' },
  ecology:  { color: 'var(--dp-hand)', tag: 'Field report' },
  ambient:  { color: 'var(--dp-ink-dim)' },
  trap:     { color: 'var(--dp-danger-hot)', tag: 'Alert' },
  personal: { color: 'var(--dp-hand-hot)', tag: 'To you' },
  late:     { color: 'var(--dp-ink-dim)' },
  story:    { color: 'var(--dp-ink)' },
};

const MAX_LIVE = 4;          // max simultaneous live comms entries on the feed
const MAX_BACKLOG = 80;      // retained history for the comms backlog view
const MAX_PENDING_LINES = 3;
const MAX_LINE_WAIT_MS = 8000;
const REPLAY_TAP_MS = 250;
const SPEAKER_SEAT_RANK = VOICE_SEAT_ORDER.indexOf('speaker');

function commsLine(speaker, text, priority, stinger = null, note = null) {
  const words = cleanLifecycleText(text);
  return {
    speaker: cleanLifecycleText(speaker) || 'Unknown sender',
    text: words,
    holdSec: Math.max(2.5, 0.045 * words.length),
    priority,
    stinger,
    note,
  };
}

export function discoveryCommsPayload(payload) {
  const category = payload?.kind || payload?.channel;
  if (!['machine', 'ecology', 'special500', 'chainKill'].includes(category) || typeof payload.text !== 'string' || !payload.text.trim()) return null;
  const sender = payload.from || payload.sender || payload.speaker || 'FIELD NOTES';
  if (category === 'chainKill') return { sender, text: payload.text, category: 'personal' };
  return category === 'special500'
    ? { sender, text: payload.text, category: 'ambient', logOnly: true }
    : { sender, text: payload.text, category };
}

export function branchLifecycleCommsPayload(payload) {
  const lifecycle = payload && payload.lifecycle && typeof payload.lifecycle === 'object' ? payload.lifecycle : {};
  const complete = cleanLifecycleText(lifecycle.complete || (payload && payload.summary));
  const aftermath = cleanLifecycleText(lifecycle.aftermath);
  if (!complete && !aftermath) return null;
  return {
    sender: 'CONTRACT 47-A',
    category: 'story',
    text: complete || aftermath,
    note: aftermath && aftermath !== complete ? aftermath : null,
    persist: true,
  };
}

export function scenarioDialogueCommsPayload(payload) {
  const text = cleanLifecycleText(payload && payload.text);
  if (!text) return null;
  return commsLine(payload.speaker || payload.speakerActorId, text, 2);
}

/** Open-world radio never draws in an arena (doc 20): any live survival run, whatever its ruleset.
 *  The same test hud.js uses to turn the radio strip off. Swarm-authored lines opt back in with `swarmAuthored`. */
export function arenaGatesComms(state, p) {
  const liveArena = inSwarmRun(state);
  // CX-061: a line tagged for one door never draws in the other. The bark director tags its own
  // popups; untagged legacy payloads keep the old swarmAuthored contract.
  if (!liveArena) return !!(p && p.mode === 'swarm');
  if (!p) return true;
  return !(p.swarmAuthored === true || p.mode === 'swarm' || p.mode === 'both');
}

export function isDurableStoryReceipt(p) {
  return !!(p && (p.storyReceipt === true || String(p.id || '').startsWith('act:')));
}

/** `adventure: false` leaves the Adventure half out until mountAdventure() (uiDoors.js). */
export function createComms(ctx, { adventure: startAdventure = true } = {}) {
  const { bus, state } = ctx;
  let choiceModalOpen = false;
  let destroyed = false;
  const unsubscribers = [];
  let storyDialog = null;
  function listen(event, handler) {
    const off = bus.on(event, handler);
    if (typeof off === 'function') unsubscribers.push(off);
    else if (bus && typeof bus.off === 'function') unsubscribers.push(() => bus.off(event, handler));
    return handler;
  }
  // Sheet retired to styles/ui.css (G16-02).
  // Everything on the radio that only Adventure has. Each actionable prompt lives in its own module so
  // the feed never becomes an interaction or state owner. null in a Swarm run and on the title.
  let adventure = null;
  // G18-02 "one set of keys": the overflow verbs live on the hold-Q / hold-Y context wheel.
  const contextWheel = createContextWheel(ctx);
  // ── 1. Comms feed (left edge) ────────────────────────────────────────────────────────────
  const feed = document.createElement('div');
  feed.id = 'sf-comms';
  feed.setAttribute('aria-live', 'polite');
  feed.setAttribute('aria-label', 'Comms channel');
  const flightContext = document.querySelector('.sf-leftcontext');
  if (flightContext) flightContext.prepend(feed);
  else document.getElementById('ui-root').appendChild(feed);
  const live = [];        // { el, rec, born, ttl, persist }
  const backlog = [];     // full history for the backlog view
  let nextSweepAt = Infinity;
  const traceHost = document.createElement('div');
  traceHost.id = 'sf-comm-trace-host';
  traceHost.className = 'sf-commtape__tracehost';
  traceHost.setAttribute('aria-hidden', 'true');
  (document.getElementById('ui-root') || feed).appendChild(traceHost);
  const commsTrace = createCommsTrace(traceHost);
  let traceFactionId = resolveCommsFactionId(null, state, 'faction_scn');
  let traceHoldUntilMs = 0;
  let traceAmpCarry = 0;

  // ── One-voice gate (GDD §8.1, minimal pass) ──────────────────────────────────────────────
  // While tutorial or an actionable route owns attention, non-critical chatter queues instead of
  // stacking a text wall. Once clear, held lines drip out one every few seconds. Alert-ish
  // categories bypass the gate; stale ambient lines (>60 s) drop silently — old small talk is
  // noise, not information.
  const held = [];
  const speakerCard = createSpeakerCard(ctx);
  const pendingLines = [];
  let activeLine = null;
  let lastLine = null;
  let padHeld = false;
  let padReplayAt = null;
  let replayedLine = null;
  let skipUntil = 0;
  let nextDripAt = 0;

  function lineSurfaceOpen() {
    const docked = state.ui?.docked === true && ctx.screenManager?.top?.() === 'station';
    return !arenaGatesComms(state) && !isSwarmGlass(state)
      && !isUiInteractionFenced(state) && !isConfirmOpen() && !isModalOpen()
      && (docked || (isAdventureFlight(state) && !ctx.screenManager?.isOpen?.()
        && state.timeScale !== 0 && state.entities?.get?.(state.playerId)?.alive !== false));
  }

  function lineLull() {
    if (!lineSurfaceOpen()) return false;
    if (state.ui?.docked) return true;
    const audio = ctx.registry?.get?.('audio');
    const seatRank = VOICE_SEAT_ORDER.indexOf(document.body.getAttribute?.('data-sf-voice-seat'));
    return !audio?.rt?._bossActive && document.body.getAttribute?.('data-hud-attention') !== 'fight'
      && (seatRank < 0 || seatRank >= SPEAKER_SEAT_RANK);
  }

  function clearLine() {
    if (!activeLine) return;
    activeLine = null;
    replayedLine = null;
    speakerCard.clear();
  }

  function interruptLine(now) {
    if (activeLine?.entry.line.stinger && now < activeLine.until) {
      pendingLines.unshift(activeLine.entry);
    }
    clearLine();
  }

  function showLine(entry, now) {
    const { line } = entry;
    if (!speakerCard.show(line, { skip: skipLine, replay: replayLine, docked: state.ui?.docked })) return false;
    lastLine = entry;
    activeLine = {
      entry,
      until: now + line.holdSec * 1000,
    };
    playCommsLine(ctx, line, entry.shown);
    entry.shown = true;
    return true;
  }

  function discardStaleLines(now) {
    for (let i = pendingLines.length - 1; i >= 0; i--) {
      if (now >= pendingLines[i].expiresAt) pendingLines.splice(i, 1);
    }
  }

  function tickLines() {
    if (backlogOpen && lastLine) backlogReplayBtn.disabled = !lineLull();
    if (!activeLine && !pendingLines.length) return;
    const now = nowMs();
    // The opening objective is the one instruction on screen (ff87322f3). A story line waits
    // the window out in the queue, so it keeps its full wait budget and never speaks over the
    // tutorial beat; a line already speaking is cut, exactly like the caption and law card.
    if (openingInstructionSolo(state)) {
      interruptLine(now);
      return;
    }
    discardStaleLines(now);
    if (!activeLine && !pendingLines.length) return;
    if (!lineLull()) {
      interruptLine(now);
      return;
    }
    if (activeLine && now >= activeLine.until) clearLine();
    if (!activeLine && !backlogOpen && pendingLines.length
      && showLine(pendingLines[0], now)) pendingLines.shift();
  }

  function queueLine(line) {
    if (!line?.text || arenaGatesComms(state) || isSwarmGlass(state)) return;
    appendBacklog({ sender: line.speaker, text: line.text, note: line.note }, 'story');
    const now = nowMs();
    discardStaleLines(now);
    const index = pendingLines.findIndex((entry) => entry.line.priority < line.priority);
    const expiresAt = line.stinger ? Infinity : now + MAX_LINE_WAIT_MS;
    pendingLines.splice(index < 0 ? pendingLines.length : index, 0, { line, expiresAt });
    // The chatter limit can evict dialogue, but every settled contract needs a turn.
    if (pendingLines.length > MAX_PENDING_LINES && !pendingLines.at(-1).line.stinger) pendingLines.pop();
  }

  function skipLine() {
    clearLine();
    tickLines();
  }

  function replayLine() {
    if (!lastLine || !lineLull()) return false;
    if (backlogOpen) closeBacklog();
    clearLine();
    if (!showLine(lastLine, nowMs())) return false;
    const index = pendingLines.indexOf(lastLine);
    if (index >= 0) pendingLines.splice(index, 1);
    return true;
  }

  function onLineKey(event) {
    if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey
      || isTextEntryTarget(event.target) || !lineSurfaceOpen()) return;
    // In flight Space rolls the ship, so it only skips the radio in a dock.
    const skip = event.code === BINDINGS.commsSkip.code && state.ui?.docked === true && !!activeLine && !backlogOpen
      && !event.target?.closest?.('button, a, [role="button"]');
    const replay = event.code === BINDINGS.commsReplay.code && !!lastLine && lineLull();
    if (!skip && !replay) return;
    event.preventDefault();
    event.stopPropagation();
    if (!event.repeat) {
      if (skip) skipLine();
      else replayLine();
    }
    return true;
  }

  // A tap replays immediately. A second tap skips that same replay without
  // taking another flight button. Holds, combat and bumper chords pass through.
  const offReplayPad = setCommsReplayPadHandler((buttons, capture) => {
    const down = buttons?.[3]?.pressed === true;
    if (capture || !buttons || state.settings?.controls?.gamepad?.enabled === false) {
      padHeld = down;
      padReplayAt = null;
      return false;
    }
    const now = nowMs();
    if (down && !padHeld && lastLine && !buttons[4]?.pressed && !buttons[5]?.pressed) {
      padReplayAt = now + REPLAY_TAP_MS;
    }
    padHeld = down;
    if (padReplayAt == null) return false;
    if (down && now < padReplayAt && lineLull()) return true;
    padReplayAt = null;
    if (!down && !buttons[4]?.pressed && !buttons[5]?.pressed && lineLull()) {
      if (activeLine && activeLine === replayedLine && now < skipUntil) {
        skipLine();
      } else if (replayLine()) {
        replayedLine = activeLine;
        skipUntil = now + 400;
      }
    }
    return false;
  });
  const disposeLineKey = registerScreenHandler({ shortcut: 'global', onKeyCapture: onLineKey });
  const GATE_BYPASS = /alert|danger|critical|warning/i;
  function attentionGateActive() {
    const ob = state && state.onboarding;
    if (ob && ob.active && !ob.finished) return true;
    if (state && state.nav && state.nav.waypoint) return true;
    const trackedId = state && state.ui && state.ui.trackedMissionId;
    return !!trackedId || !!document.querySelector('.sf-firstrun-splash');
  }
  function tickHeldComms() {
    if (!held.length) return;
    const now = performance.now();
    if (now < nextDripAt) return;
    if (attentionGateActive()) return;
    const q = held.shift();
    if ((now - q.heldAt) > 60000 && (q.payload.category || 'ambient') === 'ambient') return;
    nextDripAt = now + 3500;
    pushComms(q.payload, true);
  }

  // Feed rows are pooled like floatingText/swarmJuiceHud/damageIndicators nodes: a line's five
  // elements are created once and recycled by class/text swap. The drip is capped (~17 a minute)
  // but each used to pay five createElement + insert + remove per line inside the fight's DOM
  // churn. The free list is bounded at the live cap plus the 220 ms exit-beat margin.
  const commNodeFree = [];
  const COMM_NODE_POOL_MAX = MAX_LIVE + 4;
  function acquireCommNode() {
    const node = commNodeFree.pop();
    if (node) return node;
    const entry = document.createElement('div');
    const head = document.createElement('div');
    head.className = 'sf-comm__head';
    const tag = document.createElement('span');
    tag.className = 'sf-comm__tag mono';
    const sender = document.createElement('span');
    sender.className = 'sf-comm__sender mono';
    head.append(tag, sender);
    const body = document.createElement('div');
    body.className = 'sf-comm__body';
    entry.append(head, body);
    // dismiss on click (the player learns to clear the migraine). A player dismissal is the
    // attention stat SP2-188's channel reads — TTL sweeps and feed overflow are not attention.
    // One listener per pooled node: the live record is re-bound through _sfRec on each fill.
    entry.addEventListener('click', () => {
      const rec = entry._sfRec;
      if (rec && dismissLive(rec)) {
        if (!state.ui) state.ui = {};
        state.ui.commsDismissed = (state.ui.commsDismissed | 0) + 1;
      }
    });
    return { entry, tag, sender, body };
  }
  function releaseCommNode(node) {
    if (!node) return;
    node.entry._sfRec = null;
    node.entry.className = 'sf-comm';
    // The sweep's fade ramp owns inline opacity near end-of-life; a recycled row starts clear.
    node.entry.style.opacity = '';
    if (commNodeFree.length < COMM_NODE_POOL_MAX) commNodeFree.push(node);
  }

  function pushComms(p, fromQueue = false) {
    if (!p || !p.text) return;
    if (!p._viaVoice && p.logOnly !== true && !arenaGatesComms(state, p) && castPortraitFor(p)) {
      queueLine(commsLine(p.sender, p.text, p.category === 'story' ? 2 : 1));
      return;
    }
    const durableStory = isDurableStoryReceipt(p);
    const arenaLive = inSwarmRun(state);
    const glassed = arenaLive && p.swarmAuthored === true ? false
      : (isSwarmGlass(state) || arenaGatesComms(state, p) || isAdventureFlight(state));
    // Swarm glass (design/program/finish/swarm S2): a live Swarm round never shows the
    // comms feed — the whole channel is narrative chatter, not the fight.
    // X3 Adventure glass: ordinary flight is the same case. The left-edge feed is prose
    // texture; it belongs to the bar, codex or station, not over the action.
    // Explicit log-only atmosphere and durable story receipts still go to the
    // backlog during flight, with no feed or trace animation.
    if (glassed) {
      if (durableStory || p.logOnly === true) appendBacklog(p, durableStory ? 'story' : 'ambient');
      return;
    }
    traceHoldUntilMs = Math.max(traceHoldUntilMs, nowMs() + 320);
    traceFactionId = resolveCommsFactionId(p, state, traceFactionId);
    // One-voice (spec2/06): a player-addressed line already surfaced by the arbiter as the top-center
    // floor pill is logged to the BACKLOG only — re-stacking it on the live left-edge feed would show
    // the same voice twice. Explicit log-only atmosphere also lands immediately in that same history.
    // Ambient chatter (unmarked) still fills the feed as the channel texture.
    if (p._viaVoice || p.logOnly === true) {
      appendBacklog(p, 'ambient');
      return;
    }
    if (!durableStory && !fromQueue && attentionGateActive() && !GATE_BYPASS.test(p.category || '')) {
      held.push({ payload: p, heldAt: performance.now() });
      return;
    }
    const cat = CATEGORY_STYLE[p.category] || CATEGORY_STYLE.ambient;
    const node = acquireCommNode();
    const entry = node.entry;
    entry.className = `sf-comm sf-comm--${p.category || 'ambient'}`;
    entry.style.setProperty('--comm-color', cat.color);
    node.tag.textContent = cat.tag || '';
    node.tag.hidden = !cat.tag;
    node.sender.textContent = p.sender || 'UNKNOWN';
    node.body.textContent = p.text;

    feed.prepend(entry);

    const rec = {
      el: entry,
      _node: node,
      sender: p.sender || 'UNKNOWN', text: p.text, category: p.category || 'ambient',
      note: p.note || null, born: performance.now(),
      ttl: p.persist ? Infinity : normalizeTtlMs(p.ttl), persist: !!p.persist,
    };
    entry._sfRec = rec;
    live.unshift(rec);
    // The channel's own counter of what it actually surfaced: SP2-188's run-end read needs a
    // seen-count as well as the dismissal count, so "zero dismissed" cannot mean "nothing said".
    if (!state.ui) state.ui = {};
    state.ui.commsSeen = (state.ui.commsSeen | 0) + 1;
    recomputeNextSweep();
    backlog.unshift({ sender: rec.sender, text: rec.text, category: rec.category, note: rec.note, at: Date.now() });
    while (backlog.length > MAX_BACKLOG) backlog.pop();

    requestUiFrame(() => entry.classList.add('sf-comm--in'));
    // Persistent story receipts skip the TTL sweep, not the four-line live cap. The newest row
    // (index 0) was just admitted and is never evicted to make room for itself; older ordinary
    // rows go first, then the oldest persistent row when the rest are receipts. Either way the
    // full line stays in the backlog.
    while (live.length > MAX_LIVE) {
      let evict = -1;
      for (let i = live.length - 1; i > 0; i--) {
        if (!live[i].persist) { evict = i; break; }
      }
      if (evict < 0) evict = live.length - 1;
      dismissLive(live[evict]);
    }
    // pulse the backlog button when new content arrives while it's closed
    if (!backlogOpen) backlogBtn.classList.add('sf-comm-backlog-btn--pulse');
  }

  function dismissLive(rec) {
    if (!rec || rec._released) return false;
    const i = live.indexOf(rec);
    if (i >= 0) live.splice(i, 1);
    rec.el.classList.remove('sf-comm--in');
    rec.el.classList.add('sf-comm--out');
    setTimeout(() => {
      rec._released = true; // a recycled node must never re-enter the pool a second time
      if (rec.el.parentNode) rec.el.parentNode.removeChild(rec.el);
      releaseCommNode(rec._node);
      rec._node = null;
    }, 220);
    recomputeNextSweep();
    return i >= 0;
  }

  // Fade sweep called from tick(), but sleeps until a non-persistent line can fade or expire.
  function sweep() {
    if (!live.length) return;
    const now = performance.now();
    if (now < nextSweepAt) return;
    let next = Infinity;
    for (let i = live.length - 1; i >= 0; i--) {
      const rec = live[i];
      if (rec.persist) continue;
      const age = now - rec.born;
      if (age > rec.ttl) { dismissLive(rec); continue; }
      const left = rec.ttl - age;
      if (left < 400) {
        const nextOpacity = String(Math.max(0, left / 400));
        if (rec._sfOpacity !== nextOpacity) {
          rec._sfOpacity = nextOpacity;
          rec.el.style.opacity = nextOpacity;
        }
        next = Math.min(next, now);
      } else {
        next = Math.min(next, rec.born + Math.max(0, rec.ttl - 400));
      }
    }
    nextSweepAt = live.length ? next : Infinity;
  }

  function recomputeNextSweep() {
    nextSweepAt = Infinity;
    for (let i = 0; i < live.length; i++) {
      const rec = live[i];
      if (!rec.persist) nextSweepAt = Math.min(nextSweepAt, rec.born + Math.max(0, rec.ttl - 400));
    }
  }

  function updateCommsTrace() {
    const sample = sampleCommsTraceState({
      ctx,
      state,
      now: nowMs(),
      holdUntilMs: traceHoldUntilMs,
      ampCarry: traceAmpCarry,
      fallbackFactionId: traceFactionId,
    });
    traceAmpCarry = sample.ampCarry;
    if (sample.factionId) traceFactionId = sample.factionId;
    commsTrace.update({
      live: sample.live,
      amplitude: sample.amplitude,
      density: sample.density,
      factionId: traceFactionId,
      phaseStep: sample.phaseStep,
    });
  }

  listen('comms:popup', (payload) => {
    traceFactionId = resolveCommsFactionId(payload, state, traceFactionId);
    pushComms(payload);
  });
  // Traffic uses this event only after routing a message to the player. Keep it on the existing
  // capped/queued comms surface instead of mirroring it into transient HUD toasts.
  listen('comms:message', (payload) => {
    if (!payload || typeof payload.text !== 'string' || !payload.text.trim()) return;
    const category = ['machine', 'ecology'].includes(payload.channel) ? payload.channel : 'personal';
    pushComms({ sender: payload.sender || 'TRAFFIC', text: payload.text, category });
  });
  listen('comms:log', (payload) => {
    const comms = discoveryCommsPayload(payload);
    if (comms) pushComms(comms);
  });
  listen('scenario:dialogueLine', (payload) => queueLine(scenarioDialogueCommsPayload(payload)));
  listen('toast', (payload) => {
    if (payload?.commsOutcome) {
      if (payload.kilnLine) queueLine(commsLine('Kiln', payload.kilnLine, 3, payload.commsOutcome, payload.text));
      else queueLine(commsLine(payload.speaker, payload.text, 3, payload.commsOutcome));
      return;
    }
    // fh2-d-radio-town-callsigns: a bark the arbiter surfaces under a caller's
    // own speaker name (a town traffic hail) takes the same speaker plate as
    // every other named voice. Lines with no speaker name stay unplated.
    if (payload?._fromVoice === true && payload.speakerName && payload.text) {
      queueLine(commsLine(payload.speaker || payload.speakerName, payload.text, 1));
    }
  });
  // A new Adventure or a loaded save starts with an empty radio: the retained history, the
  // held chatter queue and the rows on the feed all belong to the run that just ended.
  function resetRadioHistory() {
    clearLine();
    pendingLines.length = 0;
    lastLine = null;
    held.length = 0;
    nextDripAt = 0;
    backlog.length = 0;
    while (live.length) {
      const rec = live.pop();
      rec._released = true;
      if (rec.el?.parentNode) rec.el.parentNode.removeChild(rec.el);
      releaseCommNode(rec._node);
      rec._node = null;
    }
    recomputeNextSweep();
    if (backlogOpen) closeBacklog();
    backlogList?.replaceChildren?.();
    backlogBtn.classList.remove('sf-comm-backlog-btn--pulse');
  }
  for (const event of ['game:started', 'save:restoreCommitted']) {
    listen(event, resetRadioHistory);
  }
  listen('scenario:branchResolved', (payload) => {
    const comms = branchLifecycleCommsPayload(payload || {});
    if (comms) pushComms(comms);
  });

  // ── 2. Backlog view (toggle with the comms binding) ──────────────────────────────────────
  const backlogBtn = document.createElement('button');
  backlogBtn.className = 'sf-comm-backlog-btn';
  backlogBtn.id = 'sf-comm-backlog-btn';
  backlogBtn.setAttribute('aria-label', 'Open radio log');
  backlogBtn.setAttribute('aria-expanded', 'false');
  backlogBtn.setAttribute('aria-controls', 'sf-comm-backlog');
  backlogBtn.textContent = 'COMMS';
  const backlogView = document.createElement('div');
  backlogView.className = 'sf-comm-backlog';
  backlogView.id = 'sf-comm-backlog';
  backlogView.setAttribute('role', 'dialog');
  backlogView.setAttribute('aria-labelledby', 'sf-comm-backlog-title');
  backlogView.setAttribute('aria-hidden', 'true');
  const replayKeyText = () => promptText('commsReplay');
  backlogView.innerHTML =
    '<div class="sf-comm-backlog__head"><h2 id="sf-comm-backlog-title" class="sf-comm-backlog__title">Radio log</h2>' +
    '<button class="sf-comm-backlog__replay sf-comm-backlog__close" type="button" hidden>Replay last line <kbd></kbd></button>' +
    '<button class="sf-comm-backlog__close sf-comm-backlog__dismiss" type="button" aria-label="Close radio log">Close <kbd>Esc</kbd></button></div>' +
    '<div class="sf-comm-backlog__list"></div>';
  const backlogList = backlogView.querySelector('.sf-comm-backlog__list');

  let backlogOpen = false;
  let backlogOpener = null;
  if (state.ui) state.ui.commsBacklogOpen = false;
  function appendBacklog(p, fallbackCategory) {
    const entry = { sender: p.sender || 'Unknown sender', text: String(p.text), category: p.category || fallbackCategory, note: p.note || null };
    backlog.unshift(entry);
    while (backlog.length > MAX_BACKLOG) backlog.pop();
    if (!backlogOpen) backlogBtn.classList.add('sf-comm-backlog-btn--pulse');
    else {
      if (backlog.length === 1) backlogList.replaceChildren();
      backlogList.prepend(renderBacklogEntry(entry));
      if (backlogList.childElementCount > MAX_BACKLOG) backlogList.lastElementChild.remove();
    }
  }
  function paintKeys() {
    const key = promptText('comms');
    backlogBtn.title = key ? `Radio log (${key})` : 'Radio log';
    backlogReplayBtn.setAttribute('aria-keyshortcuts', BINDINGS.commsReplay.label);
    const replayKbd = backlogReplayBtn.querySelector?.('kbd') || backlogReplayBtn.lastElementChild;
    if (replayKbd) replayKbd.textContent = replayKeyText();
  }

  function openBacklog() {
    backlogOpener = document.activeElement;
    backlogOpen = true;
    interruptLine(nowMs());
    if (state.ui) state.ui.commsBacklogOpen = true;
    backlogBtn.classList.remove('sf-comm-backlog-btn--pulse');
    backlogReplayBtn.hidden = !lastLine;
    backlogReplayBtn.disabled = !lineLull();
    paintKeys();
    rebuildBacklog();
    backlogView.classList.add('open');
    backlogView.setAttribute('aria-hidden', 'false');
    backlogBtn.setAttribute('aria-expanded', 'true');
    backlogCloseBtn?.focus?.({ preventScroll: true });
  }
  function closeBacklog() {
    const restoreFocus = backlogView.contains?.(document.activeElement);
    backlogOpen = false;
    if (state.ui) state.ui.commsBacklogOpen = false;
    backlogView.classList.remove('open');
    backlogView.setAttribute('aria-hidden', 'true');
    backlogBtn.setAttribute('aria-expanded', 'false');
    if (restoreFocus && backlogOpener?.isConnected) backlogOpener.focus?.({ preventScroll: true });
    backlogOpener = null;
  }
  function toggleBacklog() { if (adventure) backlogOpen ? closeBacklog() : openBacklog(); }

  // The chip flows with the tracker column, just above its comms feed — the old fixed corner
  // seat (ui-root, left 20 / top 20) painted over the tracker heading whenever both were up
  // (bench flight-speaker 2026-11-14). A page without the HUD keeps the corner fallback.
  function seatBacklog() {
    const backlogHost = document.querySelector('.sf-leftcontext');
    const commsFeed = document.getElementById('sf-comms');
    if (backlogHost && commsFeed && commsFeed.parentElement === backlogHost) commsFeed.before(backlogBtn);
    else if (backlogHost) backlogHost.appendChild(backlogBtn);
    else document.getElementById('ui-root').appendChild(backlogBtn);
    // The HAIL host may have mounted first and landed at the column's foot (under the speaker
    // card's lane); the two chips read as one cluster, so seat it beside this one.
    const hailHost = document.getElementById('sf-contact-hail');
    if (backlogHost && hailHost && backlogHost.contains(hailHost) && commsFeed && commsFeed.parentElement === backlogHost) {
      backlogBtn.after(hailHost);
    }
    dialogHost(ctx).appendChild(backlogView);
  }

  function renderBacklogEntry(entry) {
    const category = CATEGORY_STYLE[entry.category] || CATEGORY_STYLE.ambient;
    const collapsed = entry.text.length > 170 && entry.category !== 'personal' && entry.category !== 'trap';
    const row = document.createElement(collapsed ? 'details' : 'div');
    row.className = `sf-comm-backlog__row sf-comm-backlog__row--${entry.category}`;
    row.style.setProperty('--comm-color', category.color);
    const sender = document.createElement('span');
    sender.className = 'sf-comm-backlog__sender';
    sender.textContent = entry.sender;

    if (collapsed) {
      const summary = document.createElement('summary');
      const preview = document.createElement('span');
      preview.className = 'sf-comm-backlog__preview';
      const prefix = entry.text.slice(0, 113);
      const lastSpace = prefix.lastIndexOf(' ');
      const excerpt = prefix.slice(0, lastSpace > 70 ? lastSpace : 110).trimEnd();
      preview.textContent = /[.!?…]$/.test(excerpt) ? excerpt : `${excerpt}…`;
      summary.append(sender, preview);
      row.append(summary);
    } else row.append(sender);

    const body = document.createElement('div');
    body.className = 'sf-comm-backlog__text';
    body.textContent = entry.text;
    row.append(body);
    if (entry.note) {
      const note = document.createElement('div');
      note.className = 'sf-comm-backlog__note';
      note.textContent = entry.note;
      row.append(note);
    }
    return row;
  }

  function rebuildBacklog() {
    if (!backlog.length) {
      backlogList.innerHTML = '<div class="sf-comm-backlog__empty">No messages received.</div>';
      return;
    }
    backlogList.replaceChildren(...backlog.map(renderBacklogEntry));
  }

  const backlogCloseBtn = backlogView.querySelector('.sf-comm-backlog__dismiss');
  const backlogReplayBtn = backlogView.querySelector('.sf-comm-backlog__replay');
  paintKeys();
  unsubscribers.push(onPromptControlsChanged(paintKeys));
  backlogBtn.addEventListener('click', toggleBacklog);
  backlogCloseBtn.addEventListener('click', closeBacklog);
  backlogReplayBtn.addEventListener('click', replayLine);
  // Route L/ESC through the central UI input bus so overlays close before Pause can open.
  listen('ui:toggleComms', toggleBacklog);
  listen('ui:closeComms', closeBacklog);

  // Bulkhead stays on the ship. Place lines (airlock, yard, clearing) paint on their
  // own readout above the dock. Both mount on #ui-root, not #hud: createHud() wipes #hud.
  const placeGraffiti = mountPlaceGraffiti(bus, state, document.getElementById('ui-root'), () => {
    try { return ctx.registry?.get?.('ui')?.hud || ctx.ui?.hud || null; }
    catch (_) { return null; }
  });

  // ── 4. Contextual ending confirmations. Contract endings A/B remain board rows. ──────────
  function presentStoryChoice(title, hint, yes, no, canCancel = false) {
    if (choiceModalOpen) return;
    injectMenuSlip();
    const opener = document.activeElement;
    const wrap = document.createElement('div');
    choiceModalOpen = true;
    storyDialog = wrap;
    wrap.className = 'sf-endgame sf-endgame--c';
    wrap.tabIndex = -1;
    wrap.setAttribute('role', 'dialog');
    wrap.setAttribute('aria-modal', 'true');
    wrap.setAttribute('aria-label', title);
    wrap.innerHTML =
      '<div class="sf-endgame__panel sf-endgame__panel--c">' +
      '<div class="sf-confirm__head"><span class="sf-confirm__flag">Decide</span></div>' +
      '<h2 class="sf-endgame__c-prompt">' + escapeHtml(title) + '</h2>' +
      '<p class="sf-endgame__c-hint">' + escapeHtml(hint) + '</p>' +
      '<div class="sf-endgame__c-actions"><button type="button" class="sf-endgame__c-no"></button><button type="button" class="sf-endgame__c-yes"></button></div></div>';
    const buttons = [wrap.querySelector('.sf-endgame__c-no'), wrap.querySelector('.sf-endgame__c-yes')];
    if (canCancel) buttons[0].setAttribute('data-pad-back', '');
    for (const [i, action] of [no, yes].entries()) {
      const button = buttons[i];
      button.textContent = action.label;
      button.addEventListener('click', () => {
        if (storyDialog !== wrap) return;
        storyDialog = null;
        choiceModalOpen = false;
        wrap.inert = true;
        if (wrap._sfCoveredHud) wrap._sfCoveredHud.inert = false;
        if (seat) seat.clear({ keepEl: true });
        wrap.classList.remove('open');
        setTimeout(() => wrap.remove(), 220);
        if (opener?.isConnected) opener.focus?.({ preventScroll: true });
        action.run();
      });
    }
    // A held confirm cannot choose an ending. A claim with two consequences
    // requires an explicit selection, even when Back is pressed.
    wrap.addEventListener('keydown', ev => {
      ev.stopPropagation();
      if (ev.key === 'Escape') {
        ev.preventDefault();
        if (canCancel && !ev.repeat) buttons[0].click();
        return;
      }
      if (ev.key === 'Enter' || ev.key === ' ') {
        ev.preventDefault();
        if (!ev.repeat && buttons.includes(document.activeElement)) document.activeElement.click();
        return;
      }
      if (!['Tab', 'ArrowLeft', 'ArrowUp', 'ArrowRight', 'ArrowDown'].includes(ev.key)) return;
      ev.preventDefault();
      const back = ev.shiftKey || ev.key === 'ArrowLeft' || ev.key === 'ArrowUp';
      const active = document.activeElement;
      buttons[active === wrap ? Number(back) : Number(active === buttons[0])].focus();
    });
    const seat = seatDialog(ctx, wrap, 'comms-choice');
    wrap._sfSeat = seat;
  }

  function presentPhysicalChoice(
    choice,
    promptText,
    hint,
    declineEffect = null,
    intentEvent = 'ui:endgameChoose',
    decision = null,
  ) {
    const [accept, decline] = choice === 'C' ? ['Jump', 'Cancel jump']
      : choice === 'D' ? ['Depart', 'Stay']
        : choice === 'SANDBOX' ? ['Keep playing', 'Cancel'] : ['Confirm ending', 'Cancel'];
    presentStoryChoice(promptText, hint, {
      label: accept,
      run: () => {
        if (decision?.onYes) decision.onYes();
        else bus.emit(intentEvent, { choice, confirm: true });
      },
    }, {
      label: decline,
      run: () => {
        if (decision?.onNo) decision.onNo();
        else {
          bus.emit('ui:endgameDecline', { choice });
          if (declineEffect) declineEffect();
        }
      },
    }, true);
  }
  listen('endgame:promptChoiceC', ({ promptText }) => presentPhysicalChoice(
    'C', promptText || 'JUMP WITHOUT DESTINATION?',
    'This jump has no filed destination.',
    () => bus.emit('world:abortJumpCharge', { reason: 'choice_c_declined' }),
    'ui:endgameUnfiledJumpConfirm',
  ));
  listen('endgame:promptChoiceD', ({ promptText, targetSectorId, via }) => presentPhysicalChoice(
    'D', promptText || 'Depart Ashfall Reach?', 'Staying keeps your current record.',
    null,
    'ui:endgameChoose',
    {
      onYes: () => bus.emit('ui:endgameDepartAshfall', { targetSectorId, via }),
      onNo: () => bus.emit('ui:endgameStayAshfall', { targetSectorId, via }),
    },
  ));
  listen('endgame:promptSandbox', ({ promptText, confirmHint }) => presentPhysicalChoice(
    'SANDBOX',
    promptText || 'CONTINUE WITHOUT FINAL DISPOSITION?',
    confirmHint || 'The world stays open. Ending rewards stay locked.',
    null,
    'ui:endgameSandbox',
  ));
  // Irreversible confirmation for staged A/B (board) and any pending disposition.
  listen('endgame:confirmRequired', ({ choice, confirmPrompt, confirmHint, isSandbox }) => {
    if (!choice) return;
    presentPhysicalChoice(
      choice,
      confirmPrompt || (isSandbox ? 'CONTINUE WITHOUT FINAL DISPOSITION?' : 'CONFIRM FINAL DISPOSITION?'),
      confirmHint || 'Irreversible.',
    );
  });
  listen('scenario:safeOpeningDemand', () => {
    presentStoryChoice('Scavenger claim: sealed spindle',
      'Release the spindle, or keep it and escape within 12 seconds.',
      { label: 'Cut line', run: () => bus.emit('scenario:scavengerResponse', { choice: 'yield' }) },
      { label: 'Refuse', run: () => bus.emit('scenario:scavengerResponse', { choice: 'refuse' }) });
  });

  // ── tick: fade sweep (called by uiRoot.frame via the returned api) ────────────────────────
  function mountAdventure() {
    if (adventure || destroyed) return;
    adventure = {
      pirateParleyPrompt: createPirateParleyPrompt(ctx),
      sectorLawPresenter: createSectorLawPresenter(ctx),
      signalInvestigationPrompt: createSignalInvestigationPrompt(ctx),
      recoveryEncounterPrompt: createRecoveryEncounterPrompt(ctx),
      contactHailPrompt: createContactHailPrompt(ctx),
      // The special-500 invoice (SP2-044): the sim leg owns the bill, the deck renders it.
      special500InvoicePrompt: createSpecial500InvoicePrompt(ctx),
      special500ConfessionalPrompt: createSpecial500ConfessionalPrompt(ctx),
      commsRadial: createCommsRadial(ctx),
      endingEpilogue: createEndingEpilogue({ ...ctx, isBlocked: () => choiceModalOpen }),
    };
    seatBacklog();
  }
  function unmountAdventure() {
    if (!adventure) return;
    closeBacklog();
    backlogBtn.remove();
    backlogView.remove();
    const pieces = adventure;
    adventure = null;
    for (const child of Object.values(pieces)) {
      try { child.destroy?.(); } catch (_) {}
    }
  }
  if (startAdventure) mountAdventure();

  function tick() {
    tickLines();
    // Dormant children don't get a call: each live presenter exposes isActive — the same
    // condition its own tick() early-return checks — so an idle surface costs a flag read.
    if (adventure) {
      if (adventure.sectorLawPresenter.isActive) adventure.sectorLawPresenter.tick();
      if (adventure.contactHailPrompt.isActive) adventure.contactHailPrompt.tick();
      if (adventure.commsRadial.isActive) adventure.commsRadial.tick();
    }
    // The wheel must keep watching the held flag: the hold itself is the open edge.
    if (contextWheel && contextWheel.tick) contextWheel.tick();
    updateCommsTrace();
    tickHeldComms();
    sweep();
  }

  // Hide the flight feed on the menu. A dock keeps the place line up.
  function setFlightVisibility(visible) {
    feed.style.display = visible ? 'flex' : 'none';
    const docked = !!(state.ui && state.ui.docked);
    const graffitiDisplay = placeGraffitiDisplay(visible, docked);
    placeGraffiti.bulkhead.style.display = graffitiDisplay.bulkhead;
    placeGraffiti.airlock.style.display = graffitiDisplay.airlock;
    placeGraffiti.syncPlacement();
    traceHost.style.display = visible ? '' : 'none';
    if (!visible) commsTrace.update({ live: false });
    if (!visible) closeBacklog();
  }
  listen('mode:changed', () => {
    const flight = state.mode === 'flight' && !(state.ui && state.ui.docked);
    setFlightVisibility(flight);
  });
  // initial
  const initialVisibilityTimer = setTimeout(() => {
    if (destroyed) return;
    const flight = state.mode === 'flight' && !(state.ui && state.ui.docked);
    setFlightVisibility(flight);
  }, 60);

  function isModalOpen() {
    return choiceModalOpen || !!adventure && (adventure.endingEpilogue.isOpen() || adventure.endingEpilogue.hasPending());
  }

  function destroy() {
    if (destroyed) return;
    destroyed = true;
    clearTimeout(initialVisibilityTimer);
    clearLine();
    pendingLines.length = 0;
    lastLine = null;
    offReplayPad();
    disposeLineKey();
    for (const unsubscribe of unsubscribers.splice(0)) {
      try { unsubscribe(); } catch (_) {}
    }
    backlogBtn.removeEventListener('click', toggleBacklog);
    backlogCloseBtn.removeEventListener('click', closeBacklog);
    backlogReplayBtn.removeEventListener('click', replayLine);
    unmountAdventure();
    contextWheel?.destroy?.();
    if (storyDialog?._sfCoveredHud) storyDialog._sfCoveredHud.inert = false;
    storyDialog?._sfSeat?.clear();
    storyDialog?.remove();
    storyDialog = null;
    live.length = 0;
    held.length = 0;
    backlog.length = 0;
    choiceModalOpen = false;
    feed.remove();
    commsTrace.dispose();
    traceHost.remove();
    placeGraffiti.destroy();
  }

  return {
    get padDialog() {
      if (storyDialog?.classList.contains('open')) return storyDialog;
      return adventure?.commsRadial.padDialog ?? null;
    },
    tick, tickLines, pushComms, openBacklog, closeBacklog, isModalOpen, destroy, contextWheel,
    mountAdventure, unmountAdventure,
    get sectorLawPresenter() { return adventure?.sectorLawPresenter; },
    get contactHailPrompt() { return adventure?.contactHailPrompt; },
    get commsRadial() { return adventure?.commsRadial; },
  };
}

function normalizeTtlMs(ttl) {
  const n = Number(ttl);
  if (!Number.isFinite(n) || n <= 0) return 7000;
  return n > 60 ? n : n * 1000;
}

function cleanLifecycleText(value) {
  return String(value == null ? '' : value).replace(/\s+/g, ' ').trim();
}

function clamp01(value) {
  const n = finite(value, 0);
  return n < 0 ? 0 : n > 1 ? 1 : n;
}

function resolveCommsFactionId(payload, state, fallback = 'faction_scn') {
  const candidates = [
    payload && payload.factionId,
    payload && payload.faction,
    payload && payload.senderFactionId,
    payload && payload.senderFaction,
    state && state.player && state.player.factionId,
    fallback,
    'faction_scn',
  ];
  for (const value of candidates) {
    if (typeof value !== 'string') continue;
    const trimmed = value.trim();
    if (trimmed) return trimmed;
  }
  return 'faction_scn';
}

function isLiveCommsVoice(voice, audioNow) {
  if (!voice || voice._stopped) return false;
  if (Number.isFinite(voice.stopAt) && voice.stopAt <= audioNow) return false;
  if (voice.busName === 'comms') return true;
  const recipe = voice.recipe || null;
  const recipeId = recipe && recipe.id ? String(recipe.id) : '';
  if (recipeId.includes('comms') || recipeId.includes('squelch')) return true;
  return recipe && recipe.category === 'comms';
}

function sampleCommsTraceState({
  ctx,
  state,
  now,
  holdUntilMs,
  ampCarry,
  fallbackFactionId,
}) {
  const registry = ctx && ctx.registry;
  const audio = registry && typeof registry.get === 'function' ? registry.get('audio') : null;
  const rt = audio && audio.rt;
  const priorityBus = rt && rt._priorityBus;
  const envelope = priorityBus && typeof priorityBus.activeEnvelope === 'function'
    ? priorityBus.activeEnvelope(now)
    : null;
  const cueId = String(envelope && (envelope.cueId || envelope.id || '') || '');
  const envelopeIsComms = !!(envelope && /^comms\./.test(cueId));
  const durationMs = Math.max(1, finite(envelope && envelope.durationMs, 250));
  const envelopeAmp = envelopeIsComms
    ? clamp01((finite(envelope.endMs, now) - now) / durationMs)
    : 0;

  // Fully silent fast-path: no comms envelope, no event hold, no voices, and the
  // carried amplitude is already under the visible floor — same idle result
  // without the per-frame voice scan and faction resolve.
  const eventLive = now < holdUntilMs;
  if (!envelopeIsComms && !eventLive) {
    const idleVoices = rt && Array.isArray(rt.voices) ? rt.voices : [];
    const decayed = clamp01(ampCarry) * 0.7;
    if (idleVoices.length === 0 && decayed < 0.01) {
      return {
        live: false,
        amplitude: 0,
        density: 0,
        ampCarry: decayed,
        phaseStep: 0.42,
        factionId: resolveCommsFactionId(null, state, fallbackFactionId),
      };
    }
  }

  let voiceUnits = 0;
  const voices = rt && Array.isArray(rt.voices) ? rt.voices : [];
  const audioNow = rt && rt.ctx && Number.isFinite(rt.ctx.currentTime) ? rt.ctx.currentTime : 0;
  for (const voice of voices) {
    if (!isLiveCommsVoice(voice, audioNow)) continue;
    const units = Array.isArray(voice.subVoices) && voice.subVoices.length ? voice.subVoices.length : 1;
    voiceUnits += units;
  }
  const density = clamp01(voiceUnits / 6);

  let nextAmpCarry = clamp01(ampCarry);
  if (envelopeIsComms) nextAmpCarry = envelopeAmp;
  else if (voiceUnits > 0) nextAmpCarry = Math.max(nextAmpCarry * 0.82, Math.min(0.34, density * 0.56));
  else nextAmpCarry *= 0.7;

  const live = voiceUnits > 0 || envelopeIsComms || eventLive;
  if (!live || nextAmpCarry < 0.01) {
    return {
      live: false,
      amplitude: 0,
      density: 0,
      ampCarry: nextAmpCarry,
      phaseStep: 0.42,
      factionId: resolveCommsFactionId(null, state, fallbackFactionId),
    };
  }

  return {
    live: true,
    amplitude: clamp01(nextAmpCarry),
    density: clamp01(Math.max(density, eventLive ? 0.2 : 0.08)),
    ampCarry: nextAmpCarry,
    phaseStep: 0.34 + density * 0.48,
    factionId: resolveCommsFactionId(null, state, fallbackFactionId),
  };
}
