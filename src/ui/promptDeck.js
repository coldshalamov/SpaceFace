// src/ui/promptDeck.js — the single owner of flight-mode DECISION surfaces.
//
// HUD_FLIGHT_ATTENTION.md routes transient presentations: decisions (timed, verbed, player must
// answer) live HERE as glass-register cards on one ladder; facts/receipts are thin lines in the
// reserved receipt lane (src/ui/toasts.js); continuous state stays on HUD instruments; alarms stay
// top-center (alerts.js). Before this module, seven hand-styled cards each owned their own
// placement, z-index, key router and gamepad poll from three different construction sites
// (uiRoot, comms, registry) — they overlapped, buried live decisions under stale receipts, raced
// for digits, and double-fired one gamepad press across two cards.
//
// ONE deck owns: placement (the ladder makes overlap unrepresentable), z-band (z 20, documented in
// ARCHITECTURE §1.2 — above the HUD, below the modal backdrop and screens), keyboard (one capture
// listener; Digit1-9 are "prompt answers" per systems/input.js's binding contract), gamepad
// (accept/cancel/nav hooked once beside isConfirmOpen in ui/input.js — no more cycleTarget
// hijack), lifecycle (one subscription set for sector/dock/.load transitions), and announcement
// (one polite live region, one announcement per offer).
//
// Producers (14 sim systems) keep emitting the same bus intents. The per-event adapters (the old
// card modules, now thin) normalize payloads and call offerDecision/updateDecision/resolveDecision;
// receipts go through the bus 'toast' event and are filtered by the receipt lane's admission.
//
// Styling: styles/prompt-deck.css consumes the Deckplate token root (--dp-*) — game faces, warm
// bone at rest, the lamp for act-on (ORRERY §3). A timed decision carries its countdown as a
// compact Arc Gauge beside the headline (ORRERY §3.2: a quantity is an arc; §6: decisions carry a
// countdown arc), fed the same deadline fraction the seconds text reads. No backdrop-filter —
// flight perf floor, FIELD_HARDWARE_PROGRAM §7. Motion goes through kit/motion settle (which
// itself honours sf-reduce-motion); no idle rAF: the deck is ticked once from uiRoot's existing
// frame, and the arc is a pure painter (settled values only).
//
// Sim clock only: deadlines, TTLs and countdowns read state.simTime. The deck NEVER pauses or
// fakes a producer's deadline — a decision whose producer is silent past its deadline is
// display-expired after a grace period, and the producer's own deterministic timeout remains
// authoritative (encounterDirector owns timeout choices).
//
// The pure helpers (planLadder, routeDigit, deadlineText) are exported for headless tests
// (test/prompt-deck.test.mjs); this module must stay importable without a DOM. kit/motion.js is
// DOM-free at module scope (every document/window read is inside the exported functions), so the
// static import keeps that contract while closing the async-import window below.

import { settle, reducedMotion } from './kit/motion.js';
import { confirm } from './confirm.js';
import { arcGauge } from './orrery/instruments.js';
import { injectOrrery } from './orrery/tokens.js';
import { setLocalizedTextTemplate } from '../localization/domBridge.js';
import { counted } from './numberFormat.js';
import { promptAnswerKey, promptAnswerSlot } from '../data/inputContexts.js';
import { getPromptDevice } from './bindings.js';


const FULL_SLOTS = 2;          // full glass frames on the ladder before collapse to chips
const EXPIRY_GRACE_S = 2.5;    // display-expire grace after a passed deadline (producer may still resolve)
const COUNTDOWN_URGENT_S = 5;  // suffix turns urgent below this

const KINDS = new Set(['info', 'warn', 'danger']);

// ── pure helpers (headless-testable) ─────────────────────────────────────────────────────────

/** Ladder order: soonest deadline first, then offer sequence. `entries` = iterable of
 *  { id, deadlineAt, ttlAt, seq }. Returns ids in display order (index 0 = raised). */
export function planLadder(entries) {
  return [...entries]
    .sort((a, b) => {
      const da = finiteOr(a.deadlineAt, finiteOr(a.ttlAt, Infinity));
      const db = finiteOr(b.deadlineAt, finiteOr(b.ttlAt, Infinity));
      if (da !== db) return da - db;
      // When equally urgent, put a live player choice ahead of passive information. The latter
      // remains reachable as a chip when responsive layouts reserve one full card for the action.
      const aActionable = (a.choices || []).some((choice) => !choice.disabled);
      const bActionable = (b.choices || []).some((choice) => !choice.disabled);
      if (aActionable !== bActionable) return aActionable ? -1 : 1;
      return a.seq - b.seq;
    })
    .map((e) => e.id);
}

/** Keep one full decision in flight; other offers remain keyboard- and pointer-reachable chips. */
export function fullSlotsForViewport(_width = Infinity, _height = Infinity) {
  return 1;
}

const ANSWER_SLOT_COUNT = 5;
const CANCEL_ANSWER_SLOT = 4; // the last answer key, '0'
const MORE_ANSWER_SLOT = 3;   // key 9 becomes MORE only when a card pages
const PAGE_CHOICE_COUNT = 3;  // TIDY-3F: paged cards show three keyed choices per page on 6-8

/** Answerable non-cancel choices in card order. Disabled choices take no key. */
function answerableChoices(choices) {
  const rows = [];
  (choices || []).forEach((choice, index) => {
    if (choice && !choice.disabled && !choice.cancel) rows.push(index);
  });
  return rows;
}

/** True when an enabled cancel choice owns key 0 and leaves four answer keys for the rest. */
function hasCancelChoice(choices) {
  return (choices || []).some((choice) => choice && !choice.disabled && choice.cancel === true);
}

/** TIDY-3F rule 1: a card stays unpaged while its answerable choices fit the five keys 6-9-0 —
 *  five without a cancel row, four with cancel on 0. Only beyond that does 9 become MORE. */
function cardPages(choices) {
  const limit = hasCancelChoice(choices) ? ANSWER_SLOT_COUNT - 1 : ANSWER_SLOT_COUNT;
  return answerableChoices(choices).length > limit;
}

function pageCountFor(choices) {
  if (!cardPages(choices)) return 1;
  return Math.max(1, Math.ceil(answerableChoices(choices).length / PAGE_CHOICE_COUNT));
}

/** The player's page on a card, clamped to its live page count. Deck entries carry `pageIndex`;
 *  the pure layout entries routeDigit()/assignDisplaySlots() build carry `page`. */
function pageIndexFor(entry, choices) {
  const count = pageCountFor(choices);
  const raw = Math.floor(Number(entry && (entry.pageIndex ?? entry.page)));
  if (!Number.isFinite(raw)) return 0;
  return Math.max(0, Math.min(count - 1, raw));
}

/** Indices (into the choice list) of the answerable non-cancel choices on `page`. */
function pageChoiceIndices(choices, page) {
  const answerable = answerableChoices(choices);
  const start = page * PAGE_CHOICE_COUNT;
  return answerable.slice(start, start + PAGE_CHOICE_COUNT);
}

/** TIDY-3F rule 5: a blocked row stays visible on paged cards, on the page of the answerable
 *  choice before it in authored order (page 0 if none precedes). */
function disabledChoicePage(choices, index) {
  const answerable = answerableChoices(choices);
  let page = 0;
  for (let ordinal = 0; ordinal < answerable.length; ordinal += 1) {
    if (answerable[ordinal] >= index) break;
    page = Math.floor(ordinal / PAGE_CHOICE_COUNT);
  }
  return page;
}

/** Indices of the rows drawn on `page`, in screen order. Unpaged cards draw every row; a paged
 *  card draws its page's answerable non-cancel choices, its enabled cancel choice on every page,
 *  and its blocked rows on the page rule 5 assigns them. TIDY-3G rule 3: the enabled cancel
 *  choice is always the card's last row, so printed keys read top-down 6, 7, 8, (9 MORE), 0. */
function shownChoiceIndices(choices, page) {
  const list = choices || [];
  const paged = cardPages(list);
  const onPage = paged ? new Set(pageChoiceIndices(list, page)) : null;
  const shown = [];
  const cancelRows = [];
  list.forEach((choice, i) => {
    if (!choice) return;
    if (choice.disabled) {
      if (!paged || disabledChoicePage(list, i) === page) shown.push(i);
    } else if (choice.cancel === true) {
      cancelRows.push(i);
    } else if (!paged || onPage.has(i)) {
      shown.push(i);
    }
  });
  return shown.concat(cancelRows);
}

/** The first drawn, answerable row of `page` — where the pad's highlight starts. */
function firstDrawnRow(choices, page) {
  if (cardPages(choices)) {
    const onPage = pageChoiceIndices(choices, page);
    if (onPage.length) return onPage[0];
  }
  const shown = shownChoiceIndices(choices, page);
  for (const i of shown) if (choices[i] && !choices[i].disabled) return i;
  return -1;
}

/** TIDY-3G rule 1: the drawn row the pad prints A on — the highlighted row when it is drawn and
 *  answerable on this page, otherwise the page's first drawn answerable row. */
function padAcceptRow(entry, choices, page, firstUsable) {
  const row = entry.highlightIndex;
  return row != null && drawnAnswerableRows(choices, page).includes(row) ? row : firstUsable;
}

/** Indices of every drawn, answerable row on `page` — the only rows the pad may highlight or fire. */
function drawnAnswerableRows(choices, page) {
  return shownChoiceIndices(choices, page)
    .filter((i) => choices[i] && !choices[i].disabled);
}

/** One keycap layout for the whole deck, shared by the printed keycaps and routeDigit().
 *  Keys are assigned straight down the line exactly as before TIDY-3B: a card's choices walk
 *  slots 0..4 (keys 6-9, 0) in order, and collapsed chips continue that walk. The one
 *  exception is a visible card's cancel choice: it always prints and answers 0 (slot 4), and
 *  its old slot stays empty, so every other choice and chip keeps the key it had before
 *  TIDY-3B. Overflow past the five answer keys prints no key. If another choice already owned
 *  key 0, the cancel choice keeps 0 and that choice overflows without a key: a printed key
 *  never means two things. Returns Map<entryId, { choiceSlots: number[], chipSlot: number }>. */
function assignDisplaySlots(line, fullSlots = FULL_SLOTS) {
  const visibleSlots = Math.max(1, Math.min(FULL_SLOTS, Math.floor(Number(fullSlots) || FULL_SLOTS)));
  const plan = new Map();
  const visible = line.slice(0, visibleSlots);
  const choicesByEntry = visible.map((entry) => (entry && Array.isArray(entry.choices) ? entry.choices : []));
  const pagedByEntry = choicesByEntry.map((choices) => cardPages(choices));
  const used = new Set();
  const reserved = new Set();
  const slotsByEntry = choicesByEntry.map((choices) => new Array(choices.length).fill(-1));
  // TIDY-3F: a card that outgrows the answer keys (five without cancel, four with cancel on 0)
  // pages: three answerable choices at a time on 6-8, MORE on 9, cancel still on 0. Its whole
  // answer row belongs to the page it is showing: no other card or chip borrows a key that moves
  // with the page.
  for (let f = 0; f < visible.length; f += 1) {
    if (!pagedByEntry[f]) continue;
    for (let slot = 0; slot < ANSWER_SLOT_COUNT; slot += 1) used.add(slot);
    const page = pageIndexFor(visible[f], choicesByEntry[f]);
    pageChoiceIndices(choicesByEntry[f], page).forEach((choiceIndex, slot) => {
      slotsByEntry[f][choiceIndex] = slot;
    });
    const cancelIndex = choicesByEntry[f]
      .findIndex((choice) => choice && !choice.disabled && choice.cancel === true);
    if (cancelIndex >= 0) slotsByEntry[f][cancelIndex] = CANCEL_ANSWER_SLOT;
  }
  // Pre-TIDY-3B walk (TIDY-3C/3D rules): every non-disabled choice on a non-paged visible card
  // takes the next slot in order.
  let ordinal = 0;
  const oldSlots = choicesByEntry.map((choices, f) => choices.map((choice) => {
    if (pagedByEntry[f] || !choice || choice.disabled) return -1;
    const slot = ordinal;
    ordinal += 1;
    return slot;
  }));
  let cancelTaken = used.has(CANCEL_ANSWER_SLOT);
  for (let f = 0; f < visible.length; f += 1) {
    if (pagedByEntry[f]) continue;
    const choices = choicesByEntry[f];
    const cancelIndex = choices.findIndex((choice) => choice && !choice.disabled && choice.cancel === true);
    if (cancelIndex >= 0 && !cancelTaken) {
      cancelTaken = true;
      used.add(CANCEL_ANSWER_SLOT);
      slotsByEntry[f][cancelIndex] = CANCEL_ANSWER_SLOT;
      const oldSlot = oldSlots[f][cancelIndex];
      if (oldSlot >= 0 && oldSlot < ANSWER_SLOT_COUNT && oldSlot !== CANCEL_ANSWER_SLOT) reserved.add(oldSlot);
    }
  }
  for (let f = 0; f < visible.length; f += 1) {
    if (pagedByEntry[f]) continue;
    const choices = choicesByEntry[f];
    for (let i = 0; i < choices.length; i += 1) {
      const choice = choices[i];
      if (!choice || choice.disabled) continue;
      if (slotsByEntry[f][i] === CANCEL_ANSWER_SLOT) continue;
      const oldSlot = oldSlots[f][i];
      if (choice.cancel === true) {
        // Only one visible card can hold key 0; a second cancel keeps its old key if still free.
        if (oldSlot >= 0 && oldSlot < ANSWER_SLOT_COUNT && !used.has(oldSlot) && !reserved.has(oldSlot)) {
          used.add(oldSlot);
          slotsByEntry[f][i] = oldSlot;
        }
        continue;
      }
      if (oldSlot < 0 || oldSlot >= ANSWER_SLOT_COUNT) continue;
      if (used.has(oldSlot) || reserved.has(oldSlot)) continue;
      used.add(oldSlot);
      slotsByEntry[f][i] = oldSlot;
    }
  }
  for (let f = 0; f < visible.length; f += 1) {
    plan.set(visible[f].id, { choiceSlots: slotsByEntry[f], chipSlot: -1 });
  }
  // Collapsed chips continue the old walk after the visible choices' count. They never take a
  // cancel choice's emptied old slot and never claim slot 0 while a cancel holds it. A paged card
  // owns the whole row, so chips print no key while it is raised.
  let nextOld = ordinal;
  for (let lineIndex = visibleSlots; lineIndex < line.length; lineIndex += 1) {
    const entry = line[lineIndex];
    const oldSlot = nextOld;
    nextOld += 1;
    let slot = -1;
    if (oldSlot >= 0 && oldSlot < ANSWER_SLOT_COUNT && !used.has(oldSlot) && !reserved.has(oldSlot)) {
      used.add(oldSlot);
      slot = oldSlot;
    }
    plan.set(entry.id, { choiceSlots: [], chipSlot: slot });
  }
  return plan;
}

/** Digit routing for the whole deck. Returns { type:'choose', id, choiceId } when the key maps to
 *  a visible choice of the raised entry, { type:'page', id } when it is the MORE key (9) of a card
 *  that pages, { type:'raise', id } when it maps to a collapsed chip's raise slot, or null. The
 *  keycap layout is assignDisplaySlots(), so what is printed is what fires and a key never means
 *  two things. Entries may carry `page` (0-based, TIDY-3F); an off-page choice prints no key. */
export function routeDigit(entries, raisedId, key, fullSlots = FULL_SLOTS) {
  const index = digitIndex(key);
  if (index < 0) return null;
  const order = planLadder(entries);
  if (!order.length) return null;
  const byId = new Map(entries.map((e) => [e.id, e]));
  // A player raise overrides ladder order; a stale raisedId falls back to the ladder head.
  const raised = byId.has(raisedId) ? raisedId : order[0];
  const line = [raised, ...order.filter((id) => id !== raised)];
  const visibleSlots = Math.max(1, Math.min(FULL_SLOTS, Math.floor(Number(fullSlots) || FULL_SLOTS)));
  const plan = assignDisplaySlots(line.map((id) => byId.get(id)), visibleSlots);
  for (const id of line.slice(0, visibleSlots)) {
    const entry = byId.get(id);
    const choices = entry?.choices || [];
    if (cardPages(choices) && index === MORE_ANSWER_SLOT) return { type: 'page', id };
    const choiceSlots = plan.get(id)?.choiceSlots || [];
    const choiceIndex = choiceSlots.indexOf(index);
    if (choiceIndex >= 0) return { type: 'choose', id, choiceId: choices[choiceIndex].id };
  }
  for (const id of line.slice(visibleSlots)) {
    if (plan.get(id)?.chipSlot === index) return { type: 'raise', id };
  }
  return null;
}

/** The countdown line under a headline. Producer-owned deadlines render a countdown; untimed
 *  decisions render their status flag or the standing "flight remains active" line. */
export function deadlineText(deadlineAt, simTime, statusFlag) {
  if (statusFlag) return statusFlag;
  if (!Number.isFinite(deadlineAt)) return 'Choose a response. Flight remains active.';
  const remaining = Math.max(0, Number(deadlineAt) - (Number(simTime) || 0));
  const seconds = Math.ceil(remaining);
  return `Choose a response · ${counted(seconds, 'second', 'seconds')}`;
}

// R17: answers ride 6–9 so a card that pops mid-fight can never eat a power key (1–5).
export function digitIndex(key) {
  return promptAnswerSlot(key);
}

/** The power-rail claim payload for the current display line: which digit slots the deck owns and
 *  what answer each borrowed socket should show, in the same order routeDigit() walks them —
 *  visible choices of the full frames first, then collapsed chips as raises. Returns null when no
 *  digit routes anywhere, so the caller releases rather than claims nothing. */
export function planSlotClaim(entries, raisedId, fullSlots = FULL_SLOTS) {
  const order = planLadder(entries);
  if (!order.length) return null;
  const raised = order.includes(raisedId) ? raisedId : order[0];
  const line = [raised, ...order.filter((id) => id !== raised)];
  const answers = [];
  const visibleSlots = Math.max(1, Math.min(FULL_SLOTS, Math.floor(Number(fullSlots) || FULL_SLOTS)));
  for (const id of line.slice(0, visibleSlots)) {
    const e = entries.find((x) => x.id === id);
    for (const c of (e && e.choices || [])) {
      if (!c.disabled) answers.push(c.label || c.id);
    }
  }
  for (const id of line.slice(visibleSlots)) {
    const e = entries.find((x) => x.id === id);
    answers.push('RAISE ' + ((e && e.headline) || id));
  }
  if (!answers.length) return null;
  const slots = answers.slice(0, 9).map((_, i) => i + 1);
  return { slots, answers: answers.slice(0, 9) };
}

function finiteOr(v, fallback) {
  if (v == null || v === '') return fallback;
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

// ── live instance registry (adapters across three construction sites share one deck) ─────────

let _deck = null;
export function getPromptDeck() { return _deck; }
export function setPromptDeck(deck) { _deck = deck || null; }

// ── the deck ─────────────────────────────────────────────────────────────────────────────────

export function createPromptDeck(ctx = {}) {
  const doc = ctx.document || (typeof document !== 'undefined' ? document : null);
  const state = ctx.state || {};
  const bus = ctx.bus;
  if (!doc || !doc.createElement) return inertDeck();
  // The countdown arc draws with the orrery library's stroke classes (.orr-core/.orr-phos/…);
  // injection is idempotent, so the deck can mount wherever uiRoot starts it.
  try { injectOrrery(doc); } catch (_) { /* the text countdown stays the honest fallback */ }

  // G16-01 the Stage: the deck mounts inside the prompt slot when the stage owns the transient
  // slots; bare #ui-root stays the fallback for host pages without the markup (ui-bench).
  const host = (ctx.stage && typeof ctx.stage.slotEl === 'function' ? ctx.stage.slotEl('prompt') : null)
    || doc.getElementById('ui-root') || doc.body;
  const root = doc.createElement('div');
  root.id = 'sf-prompt-deck';
  root.setAttribute('role', 'group');
  root.setAttribute('aria-label', 'Flight decisions');
  root.hidden = true;

  const live = doc.createElement('div');
  live.id = 'sf-prompt-deck-live';
  live.className = 'sf-prompt-deck__live';
  live.setAttribute('role', 'status');
  live.setAttribute('aria-live', 'polite');

  host.appendChild(root);
  host.appendChild(live);

  // G16-03 the Stage enforces: while the deck is on the table it claims the prompt slot through
  // the same door every rival (contact hail, nemesis channel) uses — one held sentinel so the
  // ladder keeps its seat and a hail queues behind it instead of drawing over a live decision.
  // The sentinel is a bare zero-size element; the deck root keeps its own authored position.
  const stage = ctx.stage && typeof ctx.stage.show === 'function' ? ctx.stage : null;
  let deckSeat = null;
  function syncDeckSeat() {
    if (!stage) return;
    if (!root.hidden && !deckSeat) {
      deckSeat = stage.show('prompt', doc.createElement('div'), {
        id: 'sf-prompt-deck-seat', severity: 'warn', bare: true, hold: true,
      });
    } else if (root.hidden && deckSeat) {
      deckSeat.clear();
      deckSeat = null;
    }
  }
  // The visor skin moves its utility row aside while a prompt card is up. <body> carries that as
  // one attribute, written here on the deck's own changes: the body-level :has() rule that used to
  // read it made the browser re-scan the whole document on every HUD text write.
  let promptOpenMirror = false;
  function syncPromptOpenMirror() {
    const open = !destroyed && !root.hidden && !!root.querySelector('.sf-prompt');
    if (open === promptOpenMirror) return;
    promptOpenMirror = open;
    const body = doc.body;
    if (!body || typeof body.setAttribute !== 'function') return;
    if (open) body.setAttribute('data-sf-prompt-open', '1'); else body.removeAttribute('data-sf-prompt-open');
  }
  /** Every hidden toggle funnels here so the seat claim tracks the deck's real visibility. */
  function setDeckHidden(v) {
    if (root.hidden !== v) {
      root.hidden = v;
      doc.body?.classList.toggle('sf-flight-decision-open', !v);
      bus?.emit?.('hud:receiptGeometryChanged');
    }
    syncPromptOpenMirror();
    syncDeckSeat();
  }

  /** id → entry { spec, seq, el, chipEl, lastCountdown, announced } */
  const entries = new Map();
  let seqCounter = 0;
  let destroyed = false;
  let raisedId = null;
  let raisedExplicit = false;
  let currentFullSlots = FULL_SLOTS;
  let lastLiveText = '';
  // Power-rail claim signature ('' = released). While the deck owns Digit1-N for answers/raises,
  // the rail is told so its sockets show the answers instead of powers that will not fire.
  let claimSig = '';
  let claimedDigits = null;
  // In-flight exits, id → { timer, nodes }: a leaving frame/chip unmounts on its own timer, and a
  // re-offer of the same id kills the pair synchronously — two cards for one id never coexist.
  const leaving = new Map();
  // Layout-pass measurement signature ('' = never). An unchanged ladder re-measures nothing, so a
  // per-second updateDecision forces no synchronous layout.
  let layoutSig = '';

  function fenced() {
    return !!(state && state.ui && state.ui.fulfillmentBlackoutActive === true);
  }
  function modalOpen() {
    return !!(doc.body && doc.body.classList && doc.body.classList.contains('ui-modal-open'));
  }
  function simNow() { return Number(state && state.simTime) || 0; }
  function inFlight() { return state && state.mode === 'flight' && !(state.ui && state.ui.docked); }
  function visibleEntries() { return [...entries.values()].filter(entry => !entry.spec.docked && entry.visible !== false); }

  // Tell the power rail which digit sockets the deck is borrowing, in the same order routeDigit()
  // walks them: visible choices of the full frames first, then collapsed chips as raises. The
  // claim releases whenever the deck cannot capture keys (hidden, fenced, modal, docked, dead), so
  // a prompt that vanishes without resolving can never leave the rail showing dead answers.
  function syncClaim() {
    // R17: the deck answers on 6–9 now, so it never borrows a power socket (1–5) — always release.
    const active = false;
    let payload = null;
    let sig = '';
    if (active) {
      const plan = planSlotClaim(
        visibleEntries().map((e) => ({
          id: e.spec.id, deadlineAt: e.spec.deadlineAt, ttlAt: e.spec.ttlAt, seq: e.seq,
          choices: e.spec.choices, headline: e.spec.headline,
        })),
        raisedId,
        currentFullSlots,
      );
      if (plan) {
        // Wall-clock expiry for the rail's stale-claim drop: the soonest producer deadline plus
        // display grace, converted from sim seconds. Undeadlined offers hold until release.
        const nowS = simNow();
        let soonest = Infinity;
        for (const e of entries.values()) {
          const d = finiteOr(e.spec.deadlineAt, finiteOr(e.spec.ttlAt, Infinity));
          if (d < soonest) soonest = d;
        }
        payload = {
          claimId: 'prompt-deck', mode: 'PARTIAL',
          slots: plan.slots, answers: plan.answers,
          expiresAt: Number.isFinite(soonest)
            ? Date.now() + Math.max(0, soonest - nowS + EXPIRY_GRACE_S) * 1000
            : undefined,
        };
        sig = plan.slots.join(',') + '|' + plan.answers.join('|');
      }
    }
    if (sig === claimSig) return;
    claimSig = sig;
    claimedDigits = payload?.slots ?? null;
    if (payload) bus?.emit?.('hud:slotClaim', payload);
    else bus?.emit?.('hud:slotRelease', { claimId: 'prompt-deck' });
  }

  // ── DOM builders ───────────────────────────────────────────────────────────────────────────
  function buildFrame(entry) {
    const spec = entry.spec;
    const frame = doc.createElement('section');
    frame.className = 'sf-prompt sf-prompt--' + (KINDS.has(spec.kind) ? spec.kind : 'info');
    frame.dataset.deckId = spec.id;
    // Entrance plays once: the keyframe needs [data-enter] (prompt-deck.css); animationend — or
    // the fallback, for reduced motion and missed events — drops the marker so later re-mounts
    // (order-preserving layout still moves nodes) never replay the slide.
    frame.setAttribute('data-enter', '');
    frame.addEventListener('animationend', function onEnterEnd(ev) {
      if (ev.target !== frame) return;
      frame.removeEventListener('animationend', onEnterEnd);
      frame.removeAttribute('data-enter');
    });
    setTimeout(() => frame.removeAttribute('data-enter'), 250);
    frame.setAttribute('role', 'dialog');
    frame.setAttribute('aria-modal', 'false');
    const senderId = 'sf-prompt-sender-' + cssId(spec.id);
    const titleId = 'sf-prompt-title-' + cssId(spec.id);
    const detailId = 'sf-prompt-detail-' + cssId(spec.id);
    // labelledby wins over aria-label in the accessible-name computation — an aria-label set
    // beside it is dead markup that reads authoritative but never reaches the user. The name is
    // sender + headline; the detail element stays the live description (countdown text included).
    frame.setAttribute('aria-labelledby', senderId + ' ' + titleId);
    frame.setAttribute('aria-describedby', detailId);

    const head = doc.createElement('header');
    head.className = 'sf-prompt__head';
    entry.senderEl = doc.createElement('span');
    entry.senderEl.className = 'sf-prompt__sender';
    entry.senderEl.id = senderId;
    entry.flagEl = doc.createElement('span');
    entry.flagEl.className = 'sf-prompt__flag';
    head.append(entry.senderEl, entry.flagEl);

    // The countdown is an arc, not a bar (ORRERY §3.2/§6): a compact 270° dial riding the head,
    // swept by the same deadline fraction the seconds text reads. Pure painter — settled values
    // only, so it adds no rAF of its own to the flight frame. Environments without SVG
    // construction (headless harnesses) keep the text countdown via the null gauge below.
    entry.clockEl = null;
    entry.clockGauge = null;
    try {
      const clockSvg = doc.createElementNS('http://www.w3.org/2000/svg', 'svg');
      clockSvg.setAttribute('class', 'orr-svg sf-prompt__clock');
      clockSvg.setAttribute('viewBox', '0 0 30 30');
      clockSvg.setAttribute('aria-hidden', 'true');
      // SVG elements do not reflect the `hidden` IDL property to the attribute — toggle the
      // attribute itself, the only thing the [hidden] CSS rule can see.
      clockSvg.setAttribute('hidden', '');
      const gauge = arcGauge({ cx: 15, cy: 15, r: 11.5, from: -135, to: 135, width: 3, tone: 'phos', ghost: false, head: true });
      clockSvg.appendChild(gauge.el);
      entry.clockEl = clockSvg;
      entry.clockGauge = gauge;
      head.appendChild(clockSvg);
    } catch (_) { entry.clockEl = null; entry.clockGauge = null; }

    entry.headlineEl = doc.createElement('h3');
    entry.headlineEl.className = 'sf-prompt__headline';
    entry.headlineEl.id = titleId;
    entry.detailEl = doc.createElement('p');
    entry.detailEl.className = 'sf-prompt__detail';
    entry.detailEl.id = detailId;

    entry.contentEl = doc.createElement('div');
    entry.contentEl.className = 'sf-prompt__content';

    entry.choicesEl = doc.createElement('div');
    entry.choicesEl.className = 'sf-prompt__choices';
    entry.choicesEl.setAttribute('role', 'group');
    entry.choicesEl.setAttribute('aria-label', 'Choices');

    frame.append(head, entry.headlineEl, entry.detailEl, entry.contentEl, entry.choicesEl);
    frame.addEventListener('click', (ev) => {
      const btn = ev.target && ev.target.closest && ev.target.closest('[data-choice-id]');
      if (!btn || btn.disabled || !frame.contains(btn)) return;
      choose(spec.id, btn.dataset.choiceId, 'click');
    });
    return frame;
  }

  function renderFrame(entry) {
    const spec = entry.spec;
    setText(entry.senderEl, spec.sender || '');
    setText(entry.flagEl, spec.statusFlag || '');
    entry.flagEl.hidden = !spec.statusFlag;
    setText(entry.headlineEl, spec.headline || spec.id);
    entry.lastCountdown = null;
    // A producer re-asserting with a moved deadline re-bases the arc's full sweep.
    entry.arcDeadlineAt = null;
    entry.arcSpan = 0;
    renderCountdown(entry);
    entry.contentEl.replaceChildren(...(spec.content ? [spec.content] : []));
    renderChoices(entry);
  }

  function renderChoices(entry) {
    const spec = entry.spec;
    const choices = spec.choices || [];
    const slots = entry.choiceSlots && entry.choiceSlots.length === choices.length
      ? entry.choiceSlots
      : (assignDisplaySlots([{ id: spec.id, choices, page: entry.pageIndex }], 1).get(spec.id)?.choiceSlots || []);
    // CONTROLLER-1: on a pad the deck answers to A (the highlighted choice) and B (the choice
    // flagged cancel). Print those glyphs instead of digits, and never a key the pad cannot press.
    // TIDY-3F: on a paged card A sits on the first drawn answerable choice of the page shown.
    const pad = getPromptDevice() === 'gamepad';
    const paged = cardPages(choices);
    const page = pageIndexFor(entry, choices);
    const firstUsable = firstDrawnRow(choices, page);
    const acceptRow = pad ? padAcceptRow(entry, choices, page, firstUsable) : -1;
    // TIDY-3F rules 4-5: a paged card shows its current page's three answerable choices, its
    // enabled cancel choice, and any blocked rows assigned to this page (greyed, no key). The
    // rebuild signature covers the drawn rows themselves — ids, disabled flags, page — so
    // updateDecision enabling a row draws its button and prints its key, and a row that moved off
    // the page loses its button and key together. Buttons persist while the drawn set holds: a
    // rebuilt button drops a resting :hover ring and a focused one takes keyboard focus to <body>.
    const shown = shownChoiceIndices(choices, page);
    const sig = (paged ? `page:${page}#` : 'flat#')
      + shown.map((i) => `${i}:${choices[i].id}:${choices[i].disabled ? 'd' : 'a'}`).join('|');
    if (sig !== entry.choiceSig) {
      entry.choiceSig = sig;
      entry.choicesEl.replaceChildren();
      entry.choiceButtons = new Array(choices.length).fill(null);
      for (const i of shown) {
        const choice = choices[i];
        const btn = doc.createElement('button');
        btn.type = 'button';
        btn.className = 'sf-prompt__choice';
        btn.dataset.choiceId = choice.id;
        const key = doc.createElement('b');
        key.className = 'sf-prompt__key';
        const label = doc.createElement('span');
        btn.append(key, label);
        entry.choicesEl.appendChild(btn);
        entry.choiceButtons[i] = btn;
      }
    }
    choices.forEach((choice, i) => {
      const btn = entry.choiceButtons[i];
      if (!btn) return;
      btn.classList.toggle('sf-prompt__choice--danger', !!choice.danger);
      btn.disabled = !!choice.disabled;
      if (choice.reason || choice.title) btn.title = choice.reason || choice.title || '';
      else btn.removeAttribute('title');
      const keyNum = choice.disabled ? ''
        : (pad ? (i === acceptRow ? 'A' : (choice.cancel ? 'B' : ''))
          : promptAnswerKey(slots[i] == null ? -1 : slots[i]));
      btn.setAttribute('aria-label', `${choice.label}.${choice.disabled ? ' Unavailable.' : ''}${keyNum ? ` Key ${keyNum}.` : ''}`);
      setText(btn.firstElementChild, keyNum);
      setText(btn.lastElementChild, choice.label);
    });
    renderMore(entry, { paged, page, pageCount: pageCountFor(choices), pad });
    entry.choicesEl.hidden = choices.length === 0;
    entry.frameEl && entry.frameEl.classList.toggle('sf-prompt--bare', choices.length === 0 && !spec.content);
  }

  /** TIDY-3F: the printed MORE row on a paged card. It is a real button (pointer and Tab+Enter page
   *  it too), sits just above the card's cancel choice, and prints 9 only where a keyboard answers. */
  function renderMore(entry, { paged, page, pageCount, pad }) {
    if (!paged) {
      if (entry.moreEl && entry.moreEl.parentNode) entry.moreEl.remove();
      return;
    }
    let more = entry.moreEl;
    if (!more) {
      more = doc.createElement('button');
      more.type = 'button';
      more.className = 'sf-prompt__choice sf-prompt__choice--more';
      more.dataset.more = '';
      const key = doc.createElement('b');
      key.className = 'sf-prompt__key';
      const label = doc.createElement('span');
      label.textContent = 'MORE';
      more.append(key, label);
      more.addEventListener('click', () => pageNext(entry.spec.id));
      entry.moreEl = more;
      entry.moreKeyEl = key;
      entry.moreLabelEl = label;
    }
    setText(entry.moreKeyEl, pad ? '' : promptAnswerKey(MORE_ANSWER_SLOT));
    setText(entry.moreLabelEl, 'MORE');
    const label = `MORE. Page ${page + 1} of ${pageCount}.${pad ? '' : ' Key 9.'}`;
    if (entry.choicesEl && entry.moreEl.getAttribute('aria-label') !== label) {
      more.setAttribute('aria-label', label);
      more.title = `Page ${page + 1} of ${pageCount}`;
    }
    const cancelIndex = (entry.spec.choices || []).findIndex((choice) => choice && choice.cancel === true);
    const before = cancelIndex >= 0 ? entry.choiceButtons?.[cancelIndex] || null : null;
    if (more.parentNode !== entry.choicesEl || more.nextElementSibling !== before) {
      entry.choicesEl.insertBefore(more, before);
    }
  }

  function renderCountdown(entry) {
    const spec = entry.spec;
    // The countdown grammar belongs to decisions; a status frame (no live choices) renders its
    // detail alone. With an authored detail line the countdown renders as a compact suffix —
    // one line, not two competing sentences.
    const hasLiveChoices = (spec.choices || []).some((c) => !c.disabled);
    let next = '';
    if (hasLiveChoices && Number.isFinite(spec.deadlineAt)) {
      const seconds = Math.max(0, Math.ceil(spec.deadlineAt - simNow()));
      next = spec.detail ? `— ${seconds}s` : deadlineText(spec.deadlineAt, simNow(), null);
    } else if (hasLiveChoices && !spec.detail) {
      next = deadlineText(null, simNow(), null);
    }
    const nextText = (spec.detail || '') + (next ? (spec.detail ? ' ' : '') + next : '');
    if (nextText !== entry.lastCountdown) {
      entry.lastCountdown = nextText;
      setText(entry.detailEl, nextText);
      setLocalizedTextTemplate(entry.detailEl, spec.detailCopy, next ? (spec.detail ? ' ' : '') + next : '');
      entry.detailEl.classList.toggle('sf-prompt__detail--urgent',
        hasLiveChoices && Number.isFinite(spec.deadlineAt) && spec.deadlineAt - simNow() <= COUNTDOWN_URGENT_S);
    }
    // The countdown arc (ORRERY §3.2/§6): visible only for timed decisions with live choices,
    // swept by the same deadline fraction the seconds text reads — arc and number can never
    // disagree. Urgent window turns the arc to the threat tone, matching the detail line.
    if (entry.clockEl && entry.clockGauge) {
      const timed = hasLiveChoices && Number.isFinite(spec.deadlineAt);
      // attribute, not the IDL property — SVGElement does not reflect `hidden` (see buildFrame).
      // Written only on change: the flight HUD writes DOM only when something differs.
      if (entry.clockShown !== timed) {
        entry.clockShown = timed;
        if (timed) entry.clockEl.removeAttribute('hidden');
        else entry.clockEl.setAttribute('hidden', '');
      }
      if (timed) {
        const now = simNow();
        if (entry.arcDeadlineAt !== spec.deadlineAt) {
          entry.arcDeadlineAt = spec.deadlineAt;
          entry.arcSpan = Math.max(0.5, spec.deadlineAt - now);
        }
        const frac = Math.max(0, Math.min(1, (spec.deadlineAt - now) / entry.arcSpan));
        entry.clockGauge.set(frac, { instant: true });
        entry.clockGauge.setTone(spec.deadlineAt - now <= COUNTDOWN_URGENT_S ? 'threat' : 'phos');
      }
    }
  }

  function buildChip(entry) {
    const chip = doc.createElement('button');
    chip.type = 'button';
    chip.className = 'sf-prompt-chip';
    chip.dataset.deckId = entry.spec.id;
    const key = doc.createElement('b');
    key.className = 'sf-prompt-chip__key';
    const label = doc.createElement('span');
    label.className = 'sf-prompt-chip__label';
    const time = doc.createElement('i');
    time.className = 'sf-prompt-chip__time';
    chip.append(key, label, time);
    chip.addEventListener('click', () => raise(entry.spec.id));
    entry.chipKeyEl = key;
    entry.chipLabelEl = label;
    entry.chipTimeEl = time;
    entry.chipCountdown = null;
    return chip;
  }

  // ── layout ─────────────────────────────────────────────────────────────────────────────────
  function layout() {
    if (destroyed) return;
    const view = doc.defaultView;
    currentFullSlots = fullSlotsForViewport(view?.innerWidth ?? Infinity, view?.innerHeight ?? Infinity);
    // This pass owns which key every entry prints. Clear the previous pass's reading before the
    // loops below reassign it, so an entry that is no longer rendered (hidden, or demoted to a
    // chip) can never announce a key that is not on its card.
    for (const entry of entries.values()) {
      entry.choiceSlots = undefined;
      entry.chipSlot = undefined;
    }
    const order = planLadder(visibleEntries().map((e) => ({
      id: e.spec.id, deadlineAt: e.spec.deadlineAt, ttlAt: e.spec.ttlAt, seq: e.seq,
      choices: e.spec.choices,
    })));
    if (!order.length) {
      raisedId = null;
      raisedExplicit = false;
      // Leaving nodes keep their exit window and unmount themselves; the root goes dark only when
      // the last one is out.
      reconcileMounted([]);
      setDeckHidden(root.childElementCount === 0);
      syncClaim();
      return;
    }
    // Deadline urgency owns the order unless the PLAYER explicitly raised an entry (chip click or
    // its digit); a stale explicit raise falls back to ladder order. The deck never lets the mere
    // fact of being first-offered keep a card above a more urgent one.
    const explicit = raisedExplicit && raisedId && order.includes(raisedId);
    if (!explicit) raisedExplicit = false;
    const raised = explicit ? raisedId : order[0];
    const line = [raised, ...order.filter((id) => id !== raised)];
    raisedId = raised;

    const full = line.slice(0, currentFullSlots);
    const chips = line.slice(currentFullSlots);

    // Measurement is reads-only and must run BEFORE the mount writes below; the signature skips it
    // entirely when line, deck visibility, law-panel presence/hiddenness and viewport are unchanged.
    const lawPanel = doc.getElementById('sf-sector-law');
    const sig = line.join('|') + '#' + (root.hidden ? 'h' : 'v')
      + '#' + (lawPanel ? (lawPanel.hidden ? 'x' : 'l') : '-')
      + '#' + (view ? view.innerWidth + 'x' + view.innerHeight : '');
    let clamp = null;
    if (sig !== layoutSig) {
      layoutSig = sig;
      clamp = measureClamp(lawPanel);
    }

    // Global keycap walk: visible choices claim digits in display order (a cancel choice always
    // takes '0'; its siblings take 6-9; an over-long card pages three at a time on 6-8 with MORE
    // on 9), chips claim the rest. routeDigit() reads this same layout, so what is printed is
    // what fires.
    const slotPlan = assignDisplaySlots(
      line.map((id) => ({
        id, choices: entries.get(id).spec.choices, page: entries.get(id).pageIndex,
      })),
      currentFullSlots,
    );
    const desired = [];
    for (const id of full) {
      const entry = entries.get(id);
      entry.choiceSlots = slotPlan.get(id)?.choiceSlots || [];
      entry.chipSlot = null;
      entry.chipEl = null;
      entry.frameEl.hidden = false;
      entry.frameEl.classList.toggle('sf-prompt--raised', id === raisedId);
      renderChoices(entry);
      desired.push(entry.frameEl);
    }
    for (const id of chips) {
      const entry = entries.get(id);
      if (!entry.chipEl) entry.chipEl = buildChip(entry);
      // A chip prints one key, the one that raises it — its choices' keys belong to the visible
      // card. Record that slot and drop any full-card plan so nothing reads the visible card's
      // answer keys off a chip (TIDY-3D).
      entry.chipSlot = slotPlan.get(id)?.chipSlot ?? -1;
      entry.choiceSlots = [];
      // CONTROLLER-1: the pad has no chip-raise gesture, so a chip prints no key on a pad
      // (never a blank cap — the whole cap is hidden) and the digit returns with the keyboard.
      const padDevice = getPromptDevice() === 'gamepad';
      const chipKey = padDevice ? '' : promptAnswerKey(entry.chipSlot);
      entry.chipKeyEl.hidden = padDevice;
      setText(entry.chipKeyEl, chipKey);
      setText(entry.chipLabelEl, entry.spec.headline || entry.spec.id);
      // The chip's children concatenate into a name with no separators ("5PIRATE DEMAND12s") —
      // give the button an explicit name that names the verb, the card, and the key.
      const chipName = entry.spec.headline || entry.spec.id;
      entry.chipEl.setAttribute('aria-label', padDevice || !chipKey
        ? `Raise ${chipName}`
        : `Raise ${chipName} — key ${chipKey}`);
      desired.push(entry.chipEl);
    }

    reconcileMounted(desired);
    setDeckHidden(root.childElementCount === 0);
    if (clamp != null) root.style.maxHeight = clamp;
    syncChoiceHighlight();
    syncClaim();
  }

  /** Clamp reads for the law panel — reads only, no DOM writes. Null leaves the previous clamp
   *  standing (panel off-screen or measurement unavailable). */
  function measureClamp(lawPanel) {
    // Clamp the ladder above the sector-law panel when it is on screen — the right column is the
    // HUD's reserved composition (approved resting frame) and the deck may not enter it.
    if (!lawPanel || !lawPanel.getBoundingClientRect) return null;
    const lawTop = lawPanel.getBoundingClientRect().top;
    if (!Number.isFinite(lawTop) || lawTop <= 0) return null;
    const deckTop = root.getBoundingClientRect().top;
    return `${Math.max(200, Math.floor(lawTop - deckTop - 10))}px`;
  }

  /** Order-preserving mount: a node moves only when it is not already the next expected child —
   *  detach+reattach restarts the entrance animation and drops a resting :hover/focus. Nodes whose
   *  entries are gone and that are not leaving unmount here; leaving nodes own their own removal. */
  function reconcileMounted(desired) {
    let cursor = null;
    for (const el of desired) {
      const expected = cursor ? cursor.nextElementSibling : root.firstElementChild;
      if (el !== expected) root.insertBefore(el, expected);
      cursor = el;
    }
    const keep = new Set(desired);
    for (const child of [...root.children]) {
      if (keep.has(child)) continue;
      if (child.classList.contains('sf-prompt--leaving')
        || child.classList.contains('sf-prompt-chip--leaving')) continue;
      child.remove();
    }
  }

  function syncChoiceHighlight() {
    for (const entry of entries.values()) {
      const raisedEntry = entry.spec.id === raisedId;
      (entry.choiceButtons || []).forEach((btn, i) => {
        if (!btn) return;
        // The highlight is the gamepad's cursor: it appears only once stick/d-pad navigation is
        // used, so mouse/keyboard users never see a stuck ring on the default choice.
        btn.classList.toggle('is-highlight', raisedEntry && entry.highlightIndex != null && i === entry.highlightIndex);
      });
    }
  }

  // ── countdown / expiry / status tick ───────────────────────────────────────────────────────
  let lastRenderDevice = 'kbm';
  function tick() {
    if (destroyed) { syncClaim(); return; }
    if (!entries.size) { syncClaim(); return; }
    // CONTROLLER-1: a device flip re-labels the live card's keycaps in place (A/B ↔ digits).
    const device = getPromptDevice();
    if (device !== lastRenderDevice) {
      lastRenderDevice = device;
      layout();
    }
    const now = simNow();
    for (const [id, entry] of [...entries]) {
      const spec = entry.spec;
      const deadline = finiteOr(spec.deadlineAt, finiteOr(spec.ttlAt, Infinity));
      const grace = Number.isFinite(spec.deadlineAt) ? EXPIRY_GRACE_S : 0;
      if (now >= deadline + grace) {
        if (typeof spec.onExpire === 'function') {
          try { spec.onExpire(); } catch (_) { /* adapter cleanup stays best-effort */ }
        }
        remove(id);
        continue;
      }
      if (typeof spec.onTick === 'function') spec.onTick(entry);
      if (entry.frameEl && !entry.frameEl.hidden) {
        renderCountdown(entry);
        if (entry.chipEl && entry.chipTimeEl) {
          const secs = Math.max(0, Math.ceil(deadline - now));
          const time = Number.isFinite(deadline) ? `${secs}s` : '';
          if (time !== entry.chipCountdown) {
            entry.chipCountdown = time;
            setText(entry.chipTimeEl, time);
          }
        }
      }
    }
    if (fenced() || !inFlight()) {
      // Suppressed, not cancelled: producers keep their deadlines and re-assert or resolve.
      setDeckHidden(true);
      syncClaim();
      return;
    }
    if (!visibleEntries().length) { setDeckHidden(true); syncClaim(); return; }
    if (entries.size && root.hidden) {
      if (modalOpen()) { syncClaim(); return; }
      layout();
      setDeckHidden(false);
    }
    syncClaim();
  }

  // ── input ──────────────────────────────────────────────────────────────────────────────────
  function onKeyDown(ev) {
    if (destroyed || ev.ctrlKey || ev.altKey || ev.metaKey) return;
    if (!entries.size || !root || root.hidden) return;
    if (fenced() || modalOpen() || !inFlight()) return;
    // Escape is never captured here: ui/input.js owns it for Pause and overlay close, even while a
    // decision with a cancel choice is live. The gamepad Back verb (gamepadCapture) still cancels.
    const route = routeDigit(
      visibleEntries().map((e) => ({
        id: e.spec.id, deadlineAt: e.spec.deadlineAt, ttlAt: e.spec.ttlAt, seq: e.seq,
        choices: e.spec.choices, page: e.pageIndex,
      })),
      raisedId, ev.code || ev.key, currentFullSlots,
    );
    if (!route) return;
    if (typeof ev.preventDefault === 'function') ev.preventDefault();
    if (typeof ev.stopImmediatePropagation === 'function') ev.stopImmediatePropagation();
    else if (typeof ev.stopPropagation === 'function') ev.stopPropagation();
    if (ev.repeat) return;
    if (route.type === 'choose') choose(route.id, route.choiceId, 'keyboard');
    else if (route.type === 'page') pageNext(route.id);
    else raise(route.id);
  }

  function onViewportResize() {
    layout();
  }

  /** Gamepad, polled once from ui/input.js beside the confirm handling. Returns true when the
   *  deck consumed the press. accept = highlighted choice; cancel = the choice flagged
   *  `cancel` (safe default), never a destructive one; nav up/down moves the highlight. */
  function gamepadCapture(actions) {
    if (destroyed || !entries.size || !root || root.hidden || fenced() || modalOpen() || !inFlight()) return false;
    const entry = entries.get(raisedId);
    if (!entry) return false;
    const spec = entry.spec;
    const choices = (spec.choices || []);
    const page = pageIndexFor(entry, choices);
    // TIDY-3F rule 3: the pad only highlights or fires a drawn, answerable row of the current
    // page — never usable[0] from another page or a row the current page paged away.
    const rows = drawnAnswerableRows(choices, page);
    if (!rows.length) return true; // status frame: swallow so flight menus don't react
    if (!rows.includes(entry.highlightIndex)) {
      const first = firstDrawnRow(choices, page);
      entry.highlightIndex = rows.includes(first) ? first : rows[0];
    }
    if (actions.accept && actions.accept.pressed) {
      const c = choices[entry.highlightIndex];
      if (c && !c.disabled) choose(spec.id, c.id, 'gamepad');
      return true;
    }
    if (actions.cancel && actions.cancel.pressed) {
      const cancelChoice = choices.find((c) => c && !c.disabled && c.cancel === true);
      if (cancelChoice) choose(spec.id, cancelChoice.id, 'gamepad');
      return true;
    }
    return false;
  }

  /** Nav edges, forwarded from ui/input.js when the deck captures input. */
  function gamepadNav(dir) {
    const entry = entries.get(raisedId);
    if (!entry) return false;
    const spec = entry.spec;
    const choices = (spec.choices || []);
    // TIDY-3G rule 3: nav walks the rows in drawn order — the cancel choice last, as it is drawn.
    const usable = choices.map((c, i) => ({ c, i }))
      .filter(({ c }) => c && !c.disabled)
      .sort((a, b) => (a.c.cancel === true ? 1 : 0) - (b.c.cancel === true ? 1 : 0));
    if (usable.length < 2) return false;
    const page = pageIndexFor(entry, choices);
    const rows = drawnAnswerableRows(choices, page);
    if (!rows.includes(entry.highlightIndex)) {
      const first = firstDrawnRow(choices, page);
      entry.highlightIndex = rows.includes(first) ? first : rows[0];
    }
    const at = usable.findIndex(({ i }) => i === entry.highlightIndex);
    if (at < 0) entry.highlightIndex = usable[0].i;
    const from = at < 0 ? 0 : at;
    const next = usable[(from + (dir === 'down' ? 1 : usable.length - 1)) % usable.length];
    entry.highlightIndex = next.i;
    // TIDY-3E/TIDY-3F: on a paged card the page follows the pad's cursor, so the printed A slot
    // and the screen-reader reading always describe the row the highlight is on. Nav still walks
    // every answerable choice, which is how a pad reaches choices a page does not key.
    if (!next.c.cancel && cardPages(choices)) {
      const position = answerableChoices(choices).indexOf(next.i);
      if (position >= 0) {
        const nextPage = Math.max(0, Math.floor(position / PAGE_CHOICE_COUNT));
        if (nextPage !== pageIndexFor(entry, choices)) entry.pageIndex = nextPage;
      }
    }
    // TIDY-3G rule 1: every move re-prints A on the highlighted row (layout keeps the existing
    // buttons — the drawn-set signature has no highlight in it) and reads the new row aloud.
    layout();
    announce(entry);
    syncChoiceHighlight();
    return true;
  }

  // ── verbs ──────────────────────────────────────────────────────────────────────────────────
  function choose(id, choiceId, source) {
    if (destroyed || fenced()) return false;
    const entry = entries.get(id);
    if (!entry || entry.visible === false) return false;
    const choice = (entry.spec.choices || []).find((c) => c.id === choiceId);
    if (!choice || choice.disabled) return false;
    if (typeof entry.spec.onChoose === 'function') entry.spec.onChoose(choiceId, source || 'deck');
    return true;
  }

  function raise(id) {
    if (!entries.has(id) || entries.get(id).visible === false) return false;
    raisedId = id;
    raisedExplicit = true;
    layout();
    // A raised chip is the full card now: read out its choices with the keys layout() just gave
    // them (TIDY-3D). Raising an already-full card repeats the same text and announce() dedupes.
    announce(entries.get(id));
    return true;
  }

  /** TIDY-3F: advance a paged card to its next page, wrapping back to the first. This is UI state
   *  only — it answers nothing and writes nothing the simulation owns. TIDY-3G rule 2: a page
   *  turn moves the highlight to the new page's first drawn answerable row only when a highlight
   *  already existed or the prompt device is a pad; mouse/keyboard paging leaves it null so no
   *  pad ring appears (gamepadCapture re-seats a null/off-page highlight before firing). */
  function pageNext(id) {
    if (destroyed || fenced()) return false;
    const entry = entries.get(id);
    if (!entry || entry.visible === false) return false;
    const choices = entry.spec.choices || [];
    if (!cardPages(choices)) return false;
    const hadHighlight = entry.highlightIndex != null;
    entry.pageIndex = (pageIndexFor(entry, choices) + 1) % pageCountFor(choices);
    if (hadHighlight || getPromptDevice() === 'gamepad') {
      const first = firstDrawnRow(choices, entry.pageIndex);
      entry.highlightIndex = first >= 0 ? first : null;
    } else {
      entry.highlightIndex = null;
    }
    layout();
    announce(entry);
    return true;
  }

  // ── public API ─────────────────────────────────────────────────────────────────────────────
  // A station screen owns the input floor and covers the flight ladder. Keep
  // one decision id, but let the station's shared dialog own focus and pad input.
  function offerDocked(spec) {
    const accept = spec.choices.find(c => !c.cancel);
    const cancel = spec.choices.find(c => c.cancel);
    if (!accept || !cancel || spec.choices.length !== 2) return false;
    const entry = { spec };
    entries.set(spec.id, entry);
    confirm({
      title: spec.headline, body: spec.sender, note: spec.detail,
      confirmLabel: accept.label, cancelLabel: cancel.label,
      render(close) { entry.closeDialog = close; },
    }).then(ok => {
      // An undock, replacement or death can retire this offer during the fade.
      if (entries.get(spec.id) === entry) choose(spec.id, ok ? accept.id : cancel.id, 'dialog');
    });
    return true;
  }

  /** TIDY-3F rule 2: remember the player's page and highlighted choice id before a same-id
   *  re-offer or update changes the spec. */
  function readPlayerPlace(entry) {
    const choices = entry.spec.choices || [];
    const row = entry.highlightIndex != null ? choices[entry.highlightIndex] : null;
    return {
      page: pageIndexFor(entry, choices),
      highlightedId: row ? row.id : null,
      hadHighlight: row != null,
    };
  }

  /** TIDY-3F rule 2: a same-id re-offer keeps the page (clamped to the new last page) and the
   *  highlighted choice when that choice id still exists and is answerable on the shown page;
   *  if the old highlight vanished or became unavailable, the pad cursor lands on the page's
   *  first drawn answerable row so it can never point at an undrawn or blocked row. */
  function restorePlayerPlace(entry, place) {
    const choices = entry.spec.choices || [];
    const count = pageCountFor(choices);
    entry.pageIndex = Math.max(0, Math.min(count - 1, place.page));
    const rows = drawnAnswerableRows(choices, entry.pageIndex);
    const next = place.highlightedId == null ? -1
      : choices.findIndex((c) => c && c.id === place.highlightedId && !c.disabled);
    if (next >= 0 && rows.includes(next)) {
      entry.highlightIndex = next;
    } else if (place.hadHighlight) {
      const first = firstDrawnRow(choices, entry.pageIndex);
      entry.highlightIndex = rows.includes(first) ? first : (rows[0] ?? null);
    } else {
      entry.highlightIndex = null;
    }
  }

  function offerDecision(spec) {
    if (destroyed || !spec || !spec.id) return false;
    const normalized = normalizeSpec(spec);
    if (normalized.docked) return offerDocked(normalized);
    let entry = entries.get(normalized.id);
    const isNew = !entry;
    // A deliberate raise survives ordinary refreshes. A newly arriving, earlier real deadline
    // may still interrupt it so the player has a chance to react to the new opportunity.
    if (isNew && raisedExplicit) {
      const currentDeadline = finiteOr(entries.get(raisedId)?.spec.deadlineAt, Infinity);
      const incomingDeadline = finiteOr(normalized.deadlineAt, Infinity);
      if (incomingDeadline < currentDeadline) raisedExplicit = false;
    }
    if (entry) {
      const place = readPlayerPlace(entry);
      entry.spec = { ...entry.spec, ...normalized };
      // TIDY-3F rule 2: a same-id re-offer keeps the player's page and highlighted choice; only
      // a new card id starts on page 1 (was TIDY-3E's snap-to-page-1 rule).
      restorePlayerPlace(entry, place);
      renderFrame(entry);
    } else {
      killLeaving(normalized.id); // a still-mounted exit frame for this id makes way synchronously
      entry = {
        spec: normalized, visible: true,
        seq: ++seqCounter,
        frameEl: null, chipEl: null, highlightIndex: null, lastCountdown: null,
        arcDeadlineAt: null, arcSpan: 0, clockShown: null, choiceSig: null,
        pageIndex: 0,
      };
      entry.frameEl = buildFrame(entry);
      renderFrame(entry);
      entries.set(normalized.id, entry);
    }
    if (fenced() || !inFlight()) { setDeckHidden(true); return true; }
    layout();
    if (!modalOpen()) setDeckHidden(false);
    // Entrance settles new cards only — a producer re-asserting a live offer must not replay the
    // slide, and a card mid-exit is already gone from the entries map so it never reaches here.
    if (isNew && !entry.frameEl.hidden) {
      try { settle(entry.frameEl, { from: 'right', state: 'deck-offer' }); } catch (_) {}
    }
    announce(entry);
    return true;
  }

  function normalizeSpec(spec) {
    const choices = Array.isArray(spec.choices)
      ? spec.choices.map((c) => ({
        id: String(c && c.id || ''),
        label: String(c && (c.label != null ? c.label : String(c.id || '').replace(/_/g, ' ')) || ''),
        disabled: !!(c && c.disabled),
        danger: !!(c && c.danger),
        cancel: !!(c && c.cancel),
        reason: c && (c.reason != null ? String(c.reason)
          : (c.title != null ? String(c.title) : undefined)),
      })).filter((c) => c.id)
      : [];
    return {
      id: String(spec.id),
      docked: spec.docked === true,
      kind: KINDS.has(spec.kind) ? spec.kind : 'info',
      sender: spec.sender != null ? String(spec.sender) : '',
      headline: spec.headline != null ? String(spec.headline) : '',
      detail: spec.detail != null ? String(spec.detail) : '',
      detailCopy: spec.detailCopy || null,
      statusFlag: spec.statusFlag != null ? String(spec.statusFlag) : null,
      choices,
      deadlineAt: finiteOr(spec.deadlineAt, null),
      ttlAt: finiteOr(spec.ttlAt, null),
      content: spec.content || null,
      onChoose: typeof spec.onChoose === 'function' ? spec.onChoose : null,
      onTick: typeof spec.onTick === 'function' ? spec.onTick : null,
      onExpire: typeof spec.onExpire === 'function' ? spec.onExpire : null,
      collapse: !!spec.collapse,
    };
  }

  function updateDecision(id, patch) {
    const entry = entries.get(String(id));
    if (!entry) return false;
    if (entry.spec.docked) return offerDecision({ ...entry.spec, ...patch, id: entry.spec.id });
    const place = readPlayerPlace(entry);
    entry.spec = { ...entry.spec, ...normalizeSpec({ ...entry.spec, ...patch, id: entry.spec.id }) };
    restorePlayerPlace(entry, place);
    renderFrame(entry);
    layout();
    return true;
  }

  function setDecisionVisible(id, visible) {
    const entry = entries.get(String(id));
    if (!entry || entry.visible === !!visible) return false;
    entry.visible = !!visible;
    layout();
    return true;
  }

  function resolveDecision(id) {
    return remove(String(id));
  }

  function hasDecision(id) {
    return id != null ? entries.has(String(id)) : entries.size > 0;
  }

  /** Synchronous unmount of a still-mounted exit pair for `id` — the re-offer path calls this so
   *  one id never shows two cards inside the exit window. */
  function killLeaving(id) {
    const rec = leaving.get(id);
    if (!rec) return;
    leaving.delete(id);
    clearTimeout(rec.timer);
    for (const node of rec.nodes) node.remove();
    syncPromptOpenMirror();
  }

  function remove(id) {
    const entry = entries.get(id);
    if (!entry) return false;
    entries.delete(id);
    if (entry.spec.docked) {
      entry.closeDialog(false);
      return true;
    }
    if (entry.clockGauge && typeof entry.clockGauge.dispose === 'function') entry.clockGauge.dispose();
    // Resolved/expired cards get a short exit slide instead of a pop-out: the frame stays mounted
    // for the transition window and unmounts on its own timer — layout() never detaches it.
    // Reduced motion removes instantly — the state change is already unambiguous via the card
    // disappearing.
    const frame = entry.frameEl;
    const chip = entry.chipEl;
    killLeaving(id);
    if (frame && frame.isConnected && !reducedMotion()) {
      frame.classList.add('sf-prompt--leaving');
      frame.style.pointerEvents = 'none';
      const nodes = [frame];
      if (chip && chip.isConnected) {
        chip.classList.add('sf-prompt-chip--leaving');
        nodes.push(chip);
      }
      const timer = setTimeout(() => {
        leaving.delete(id);
        for (const node of nodes) node.remove();
        // The last node out turns the root off; leaving nodes own the root's visibility tail.
        if (root.isConnected && !root.childElementCount) setDeckHidden(true);
        syncPromptOpenMirror();
      }, 170);
      leaving.set(id, { timer, nodes });
    } else {
      if (frame) frame.remove();
      if (chip) chip.remove();
      syncPromptOpenMirror();
    }
    if (raisedId === id) raisedId = null;
    layout();
    return true;
  }

  function clearAll() {
    for (const id of [...entries.keys()]) remove(id);
    setDeckHidden(true);
    lastLiveText = '';
    if (live.textContent !== '') live.textContent = '';
  }

  function announce(entry) {
    const spec = entry.spec;
    const pad = getPromptDevice() === 'gamepad';
    // A chip prints exactly one key — the one that raises it. Its choices are not on the card and
    // their keys belong to the visible card, so the live region must never read them out
    // (TIDY-3D). On a pad a chip prints no key at all (CONTROLLER-1), so it is announced by title.
    if (entry.chipSlot != null) {
      const title = spec.headline || spec.id;
      const key = pad ? '' : promptAnswerKey(entry.chipSlot);
      const text = key ? `${title} waiting, press ${key} to raise.` : `${title} waiting.`;
      if (text === lastLiveText) return;
      lastLiveText = text;
      live.textContent = text;
      return;
    }
    const choices = spec.choices || [];
    const slots = entry.choiceSlots && entry.choiceSlots.length === choices.length
      ? entry.choiceSlots
      : (assignDisplaySlots([{ id: spec.id, choices, page: entry.pageIndex }], 1).get(spec.id)?.choiceSlots || []);
    const paged = cardPages(choices);
    const page = pageIndexFor(entry, choices);
    const pageCount = pageCountFor(choices);
    const firstUsable = firstDrawnRow(choices, page);
    const acceptRow = pad ? padAcceptRow(entry, choices, page, firstUsable) : -1;
    const rowKey = (c, i) => (c.disabled ? ''
      : (pad ? (i === acceptRow ? 'A' : (c.cancel ? 'B' : ''))
        : promptAnswerKey(slots[i] == null ? -1 : slots[i])));
    let choiceText;
    if (paged) {
      // TIDY-3F/TIDY-3G: read the drawn rows of the page the card is showing in screen order —
      // keyed answerable choices, blocked rows with no key, MORE before cancel, then cancel last.
      const shown = shownChoiceIndices(choices, page);
      const parts = [];
      let moreAdded = false;
      const moreKey = pad ? '' : promptAnswerKey(MORE_ANSWER_SLOT);
      const moreText = `${moreKey ? `${moreKey} ` : ''}MORE · page ${page + 1} of ${pageCount}`;
      for (const i of shown) {
        const c = choices[i];
        if (!moreAdded && !c.disabled && c.cancel === true) {
          parts.push(moreText);
          moreAdded = true;
        }
        const key = rowKey(c, i);
        parts.push(`${key ? `${key} ` : ''}${c.label}`);
      }
      if (!moreAdded) parts.push(moreText);
      choiceText = parts.join(', ');
    } else {
      const shown = shownChoiceIndices(choices, page);
      choiceText = shown.map((i) => {
        const c = choices[i];
        const key = rowKey(c, i);
        return `${key ? `${key} ` : ''}${c.label}`;
      }).join(', ');
    }
    // Skip empty fields rather than punctuating them — a sender-less offer used to announce
    // ". HEADLINE. ..." with a leading dot.
    const text = [spec.sender, spec.headline, spec.detail].filter(Boolean).join('. ')
      + (spec.sender || spec.headline || spec.detail ? '. ' : '')
      + (choiceText ? 'Choices: ' + choiceText + '.' : '');
    if (text === lastLiveText) return;
    lastLiveText = text;
    live.textContent = text;
  }

  function destroy() {
    if (destroyed) return;
    destroyed = true;
    syncClaim(); // release the rail claim — layout() no-ops once destroyed, so it cannot reach it
    doc.removeEventListener('keydown', onKeyDown, true);
    doc.defaultView?.removeEventListener?.('resize', onViewportResize);
    for (const off of lifecycleOffs) { try { off(); } catch (_) { /* gone */ } }
    lifecycleOffs.length = 0;
    clearAll();
    root.remove();
    live.remove();
    syncPromptOpenMirror();
    if (_deck === api) setPromptDeck(null);
  }

  doc.addEventListener('keydown', onKeyDown, true);
  doc.defaultView?.addEventListener?.('resize', onViewportResize, { passive: true });

  // ONE lifecycle owner for the whole family. The old cards each subscribed to their own subset
  // of these and drifted; on any of these transitions every flight decision is void — producers
  // re-assert or resolve through their own events.
  const lifecycleOffs = [];
  if (bus && typeof bus.on === 'function') {
    const voidAll = () => clearAll();
    lifecycleOffs.push(bus.on('sector:exit', voidAll));
    lifecycleOffs.push(bus.on('game:new', voidAll));
    lifecycleOffs.push(bus.on('game:newGame', voidAll));
    lifecycleOffs.push(bus.on('game:load', voidAll));
    lifecycleOffs.push(bus.on('save:loaded', voidAll));
    lifecycleOffs.push(bus.on('dock:docked', () => {
      for (const [id, entry] of entries) if (!entry.spec.docked) remove(id);
      setDeckHidden(true);
    }));
  }

  const api = {
    el: root,
    offerDecision, updateDecision, setDecisionVisible, resolveDecision, hasDecision, clearAll,
    choose, raise, tick, gamepadCapture, gamepadNav,
    get size() { return entries.size; },
    get raisedId() { return raisedId; },
    get claimedDigits() { return claimedDigits; },
    destroy,
  };
  setPromptDeck(api);
  return api;
}

function inertDeck() {
  const noop = () => false;
  return {
    el: null, offerDecision: noop, updateDecision: noop, resolveDecision: noop,
    hasDecision: () => false, clearAll: noop, choose: noop, raise: noop, tick: noop,
    gamepadCapture: () => false, gamepadNav: () => false, size: 0, raisedId: null, destroy: noop,
  };
}

function cssId(id) {
  return String(id).replace(/[^a-zA-Z0-9_-]/g, '_');
}

function setText(node, value) {
  const text = String(value == null ? '' : value);
  if (node && node.textContent !== text) node.textContent = text;
}
