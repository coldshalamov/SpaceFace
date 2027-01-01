// The Bench reads live ship and wallet receipts. Foundry Block retains the small rearm hand.
import { FITTING_BY_ID } from '../../data/fittings.js';
import { weaponProfile } from '../orrery/weaponProfiles.js';
import { arsenalIcon } from '../orrery/arsenalGlyphs.js';
import { arsenalIdentity } from '../../data/arsenalIdentity.js';
import { swarmSellPrice } from '../../data/survivalDraft.js';
import { catalogBlurbFor } from '../../data/swarmCatalog.js';
import { WEAPON_BY_ID } from '../../data/weapons.js';
import { formatWeaponShopFigures } from '../../data/gunFamilies.js';
import { runScrapEarned, scrapKept } from '../../data/swarmScrap.js';
import { canExtract, requestSurvivalExtraction } from '../../systems/survivalExtraction.js';
import {
  circuitArenaLine,
  circuitChoicesFor,
  CIRCUIT_EVENT,
  CIRCUIT_SERVICES,
} from '../../systems/survivalCircuit.js';
import { isLastSurvivalWave } from '../../systems/survivalRun.js';
import { el, cue, attachHoldVerb, bindHoldActivation } from '../kit/index.js';
export { bindHoldActivation } from '../kit/holdVerb.js';
import { crucibleFittingDescription } from '../crucibleCombatReadout.js';
import { decorateEntityNode } from '../entityResolver.js';
import { hullPosterUrl } from '../hullPosters.js';
import { injectCrucibleRefitLayouts } from '../orrery/crucible-refitLayouts.js';
import { gamepadGlyphForAction, getGamepadGlyphSet, getPromptDevice, onPromptControlsChanged } from '../bindings.js';
import { binding as bindingCodes, formatBindingCode, gamepadGlyphForName } from '../../data/inputBindingLabels.js';


export function refitEndHoldCodes(state) {
  let codes = [];
  try { codes = state ? bindingCodes(state, 'tether') : []; } catch { codes = []; }
  return (Array.isArray(codes) ? codes : [])
    .filter((code) => typeof code === 'string' && code && code !== 'Space' && !/^mouse/i.test(code));
}

/** The printed name of that key ('F'), or '' when the Line has no keyboard key. */
export function refitEndHoldKey(state) {
  const codes = refitEndHoldCodes(state);
  return codes.length ? formatBindingCode(codes[0]) : '';
}

function endHoldLabel(state) {
  const device = getPromptDevice();
  // The modal reads physical button 2 directly, independent of flight remaps.
  if (device === 'gamepad') return gamepadGlyphForName('action', getGamepadGlyphSet());
  return device === 'touch' ? '' : refitEndHoldKey(state);
}

function draftOwner(ctx) {
  const registry = ctx && ctx.registry;
  if (!registry || typeof registry.get !== 'function') return null;
  return registry.get('survivalDraft') || null;
}

function activeLoadout(ctx) {
  const player = ctx && ctx.state && ctx.state.player;
  const ships = Array.isArray(player && player.ownedShips) ? player.ownedShips : [];
  const index = Number.isInteger(player && player.activeShipIndex) ? player.activeShipIndex : 0;
  const owned = ships[index] || null;
  return {
    hullId: owned && owned.defId ? owned.defId : null,
    fittings: Array.isArray(owned && owned.fittings) ? owned.fittings : [],
  };
}

function prettyDefId(defId) {
  if (!defId) return 'empty';
  return String(defId).replace(/^(wpn|mod)_/, '').replace(/_/g, ' ');
}


/** A fitting as the player reads it: its authored name, never its id. */
function fittingName(defId) {
  if (!defId) return 'empty';
  return FITTING_BY_ID.get(defId)?.name || prettyDefId(defId);
}

/** Card text for one offer. Exported so a check can assert the wording without a DOM. */
export function offerCardLines(offer, state) {
  if (!offer) return null;
  let slot = typeof offer.slotLabel === 'string' && offer.slotLabel
    // Non-fitting offers (a hull, a weld) carry their own "where it lands" line; fittings
    // derive theirs from the hardpoint the legality pass picked. The line always answers the
    // buyer's two questions — WHICH hardpoint, and what happens to what's there (a swap keeps
    // the old part as a spare; ships.fitModule is the authority).
    ? offer.slotLabel
    : offer.replaces
      ? offer.replacesTrial
        ? `Replaces borrowed ${offer.replacesName || fittingName(offer.replaces)} in slot ${offer.slotIndex + 1}. The loan ends.`
        : `Replaces ${offer.replacesName || fittingName(offer.replaces)} in slot ${offer.slotIndex + 1}. The old part goes to your spares.`
      : Number.isInteger(offer.slotIndex) ? `Installs in empty slot ${offer.slotIndex + 1}.` : '';
  const innate = state?.entities?.get?.(state.playerId)?.data?.weapons
    ?.find(w => w.intrinsic && w.slotIndex === offer.slotIndex);
  if (innate && !offer.replaces && offer.kind !== 'hull' && offer.kind !== 'service') {
    slot = `Overrides built-in ${innate.name} in slot ${offer.slotIndex + 1}. Remove this part to restore it.`;
  }
  if (offer.purchaseStatus) {
    slot = offer.purchaseStatus === 'In spares' ? 'Fit it again at the Bench.' : '';
  }
  const figures = formatWeaponShopFigures(WEAPON_BY_ID.get(offer.defId));
  return {
    verb: offer.verb || offer.id || '',
    name: offer.name || offer.defId || '',
    blurb: arsenalIdentity(offer.defId)?.sentence || offer.blurb || '',
    activation: crucibleFittingDescription(offer.defId, state),
    slot,
    figures: figures ? figures.summary : null,
  };
}

/**
 * The re-roll control, in words. Exported for the same reason offerCardLines is: a check can
 * assert that an unaffordable re-roll reads as unavailable, with the price and the balance on
 * screen, without standing up a DOM.
 *
 * The refusal sentence comes from the owner (`state.note`) rather than being written again here,
 * so the line a player reads before pressing is the line they read after pressing.
 */
export function rerollControlLines(state, notice = null) {
  const s = state && typeof state === 'object' ? state : {};
  const price = Number.isFinite(s.price) ? s.price : 0;
  const credits = Number.isFinite(s.credits) ? s.credits : 0;
  if (!s.open) {
    return { visible: false, label: '', wallet: '', draw: '', disabled: true, notice: notice || '' };
  }
  const exhausted = s.reason === 'pool_exhausted';
  return {
    visible: true,
    label: exhausted ? 'Re-roll' : `Re-roll · ${Number(price).toLocaleString('en-US')} Scrap`,
    wallet: `${credits} Scrap`,
    draw: s.rerolls > 0 ? `Draw ${s.rerolls + 1}` : '',
    disabled: !s.available,
    notice: notice || s.note || '',
  };
}


const SLOT_LABEL_WORD = Object.freeze({
  weapon: 'Gun', shield: 'Shield', engine: 'Engine', utility: 'Utility', thruster: 'Thruster',
});
function slotLabel(row, slotIndex) {
  return `${SLOT_LABEL_WORD[row && row.slotType] || 'Slot'} ${slotIndex + 1}`;
}

/**
 * The extraction settlement preview (INF-033). DOM-free so a check can assert the wording
 * without a screen: what leaving pays, what dying pays, and what the shop spends.
 * Null when there is no survival run to settle.
 */
export function extractionPreviewLines(run) {
  if (!run || typeof run !== 'object' || run.kind !== 'survival') return null;
  const score = Number.isInteger(run.score) && run.score > 0 ? run.score : 0;
  const earned = runScrapEarned(run);
  const amount = n => n.toLocaleString('en-US') + ' Scrap';
  const wave = Number.isInteger(run.wave) && run.wave > 0 ? run.wave : 0;
  if (run.ruleset === 'swarm') return null;
  const unit = 'wave';
  return {
    secured: `Records score ${score} and ${unit} ${wave}. Leave now and keep ${amount(scrapKept(earned, { bonus: true }))}.`,
    risk: `Fly on to ${unit} ${wave + 1}: die there and keep ${amount(scrapKept(earned))}.`,
    amounts: 'You keep the Scrap you earned, spent or not. It never becomes Adventure credits.',
  };
}

/**
 * What each refit key does, in words, for the run as it stands. DOM-free so a check can pin it.
 *
 * The close key goes where the run machine sends it, not where its label says: on the arc's last
 * wave (the Gauntlet's wave 30) a closed refit is VICTORY. That key used to read "Launch next
 * round" beside "Continue — keep going", so the key promising a round ended the run, and the one
 * that did launch wave 31 sounded like its twin. The label and phase machine use the same last-wave rule.
 *
 * On that last wave Extract is withdrawn: it would end the same run as "extracted", which is the
 * win with a worse name. Extraction stays legal on the bus; it is just not offered as a third way
 * to stop.
 */
export function walkOrStayLines(run) {
  if (run?.ruleset !== 'swarm' || run.phase !== 'refit' || !canExtract(run)
    || ![10, 20].includes(run.wave) || run.telemetry?.circuit || isLastSurvivalWave(run)) return null;
  const earned = runScrapEarned(run);
  const threats = run.telemetry?.threats;
  const amount = n => n.toLocaleString('en-US') + ' Scrap';
  const practice = run.practice || run.telemetry?.practice || run.recordRules?.mode === 'practice';
  return {
    round: run.wave === 10 ? 'Ten rounds.' : 'Twenty rounds.',
    stay: practice ? 'Practice. Nothing at stake.' : `Die on the floor, keep ${amount(scrapKept(earned, { threats }))}.`,
    walk: practice ? 'Practice. Nothing kept.' : `Walk out, keep ${amount(scrapKept(earned, { bonus: true, threats }))}.`,
  };
}

export function refitFootLines(run, { holdKey = '' } = {}) {
  const r = run && typeof run === 'object' && !Array.isArray(run) ? run : {};
  const wave = Number.isInteger(r.wave) && r.wave > 0 ? r.wave : 0;
  const finishes = r.phase === 'refit' && isLastSurvivalWave(r);
  const swarm = r.ruleset === 'swarm';
  const unit = swarm ? 'round' : 'wave';
  const extractOk = !swarm && !finishes && canExtract(r);
  const preview = extractOk ? extractionPreviewLines(r) : null;
  return {
    primary: finishes ? 'Take the win' : `Launch ${unit} ${wave + 1}`,
    primaryNote: finishes
      ? `Ends the run here as a clear — wave ${wave}, score ${Number.isInteger(r.score) ? r.score : 0}.`
      : (preview ? preview.risk : ''),
    finishes,
    extract: !extractOk ? '' : holdKey ? `Hold ${holdKey} to extract` : 'Extract',
    extractNote: preview ? `${preview.secured} ${preview.amounts}` : '',
  };
}

const REFIT_RESULT_REFRESH_EVENTS = Object.freeze([
  'run:refitChanged',
  'run:refitOffered',
  'run:shopPurchased',
  'run:draftPickRejected',
  ['run:spendRejected', p => p?.reason === 'crucible:purchase'],
  ['run:awarded', p => p?.reason === 'crucible:purchaseRefund'],
]);

const REFIT_PENDING_LINES = Object.freeze({
  'run:refitFitRequested': 'Fitting the selected spare…',
  'run:refitStripRequested': 'Moving the fitting to spares…',
  'run:refitSellRequested': 'Selling the selected part…',
});
let refitRequestSequence = 0;

function unbindScreenResultRefresh(screen) {
  screen._resultRefreshVersion = (screen._resultRefreshVersion || 0) + 1;
  for (const off of screen._resultRefreshUnsubs || []) {
    try { off(); } catch { /* an already-released bus is a closed screen */ }
  }
  screen._resultRefreshUnsubs = [];
  screen._resultRefreshBus = null;
  screen._resultRefreshQueued = null;
}

/** Bind one visible screen to canonical worker receipts; the read model lands before replay. */
function bindScreenResultRefresh(screen, ctx, subscriptions) {
  unbindScreenResultRefresh(screen);
  const bus = ctx && ctx.bus;
  if (!bus || typeof bus.on !== 'function') return;
  const version = screen._resultRefreshVersion;
  screen._resultRefreshBus = bus;
  screen._resultRefreshUnsubs = [];
  const defer = typeof queueMicrotask === 'function'
    ? queueMicrotask
    : (callback) => Promise.resolve().then(callback);
  const queueRefresh = () => {
    if (screen._suppressIntentResultRefresh > 0) return;
    if (screen._resultRefreshQueued && screen._resultRefreshQueued.version === version) return;
    const ticket = { version };
    screen._resultRefreshQueued = ticket;
    defer(() => {
      if (screen._resultRefreshQueued !== ticket) return;
      screen._resultRefreshQueued = null;
      if (screen._resultRefreshVersion !== version || screen._resultRefreshBus !== bus) return;
      const current = screen._ctx;
      if (!current || current.bus !== bus) return;
      screen.refresh(current);
    });
  };
  for (const entry of subscriptions) {
    const [type, accepts] = Array.isArray(entry) ? entry : [entry, null];
    const off = bus.on(type, (payload) => {
      if (typeof accepts === 'function' && !accepts(payload)) return;
      queueRefresh();
    });
    if (typeof off === 'function') screen._resultRefreshUnsubs.push(off);
  }
}

/** Preserve the immediate main-thread read while allowing a later worker receipt to repaint. */
function emitIntentAndRefresh(screen, ctx, event, payload) {
  const bus = ctx && ctx.bus;
  if (!bus || typeof bus.emit !== 'function') return;
  screen._suppressIntentResultRefresh = (screen._suppressIntentResultRefresh || 0) + 1;
  try { bus.emit(event, payload); }
  finally { screen._suppressIntentResultRefresh -= 1; }
  screen.refresh(ctx);
}

export function bindRefitExtractWord(wordEl, bus, { ms = 600, now } = {}) {
  const hold = attachHoldVerb(wordEl, {
    ms,
    onFire: () => requestSurvivalExtraction(bus),
  });
  const activation = bindHoldActivation(wordEl, now ? { hold, now } : { hold });
  return { hold, activation };
}

// Foundry Block still deals free fittings. Swarm never pushes this screen.
export const crucibleDraftScreen = {
  id: 'crucibleDraft',
  data: { locked: true },

  mount(rootEl, ctx) {
    injectCrucibleRefitLayouts(rootEl.ownerDocument || document);
    this._root = rootEl;
    this._ctx = ctx;
    rootEl.classList.add('k-screen', 'block-hand');
    rootEl.setAttribute('role', 'dialog');
    rootEl.setAttribute('aria-modal', 'true');
    rootEl.setAttribute('aria-label', 'Rearm');
    rootEl.addEventListener('keydown', event => {
      if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.repeat) return;
      // The row by position; the number pad by what it types, since Num Lock off makes 2 an arrow.
      const digit = /^Digit([1-3])$/.exec(event.code || '') || /^([1-3])$/.exec(event.key || '');
      if (event.key === 'Escape') this._skip.click();
      else if (digit) this._cards[digit[1] - 1]?.click();
      else if (event.key === 'r' || event.key === 'R') this._reroll?.click();
      else if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) {
        const all = [...rootEl.querySelectorAll('button:not(:disabled)')];
        const step = ['ArrowRight', 'ArrowDown'].includes(event.key) ? 1 : -1;
        all[(all.indexOf(document.activeElement) + step + all.length) % all.length]?.focus();
      } else return;
      event.preventDefault();
      event.stopPropagation();
    });
    rootEl.dataset.kReady = '1';
    this.refresh(ctx);
  },

  _requestReroll(ctx) { emitIntentAndRefresh(this, ctx, 'run:draftRerollRequested', {}); },
  onShow(ctx) {
    bindScreenResultRefresh(this, ctx, ['run:draftOffered', 'run:draftRerolled', 'run:draftRerollRejected', 'run:draftPickRejected']);
    this.refresh(ctx);
    (this._cards[0] || this._skip)?.focus();
  },
  onHide() { unbindScreenResultRefresh(this); },
  dispose() { this.onHide(); },

  refresh(ctx) {
    if (arguments[1]?.periodic) return;
    this._ctx = ctx;
    const owner = draftOwner(ctx);
    const root = this._root;
    const selected = this._cards?.indexOf(document.activeElement);
    const rerollFocused = this._reroll && this._reroll === document.activeElement;
    root.textContent = '';
    const hand = el('div', 'block-picks');
    const foot = el('div', 'block-actions');
    const pick = offerId => {
      cue('confirm');
      ctx.bus.emit('run:draftPickRequested', { offerId });
    };
    this._cards = (owner?.currentOffers() || []).map((offer, i) => {
      const face = offerCardLines(offer, ctx.state);
      const card = el('button', 'block-pick');
      const label = el('b', '', (i + 1) + ' \u00b7 ' + face.verb);
      const art = arsenalIcon(offer.defId, 56);
      if (art) {
        const stamp = el('span', 'block-pick__stamp');
        stamp.innerHTML = art;
        label.appendChild(stamp);
      }
      card.appendChild(label);
      const drawing = weaponProfile(offer.defId);
      if (drawing) {
        const profile = el('span', 'block-pick__profile');
        profile.innerHTML = drawing;
        card.appendChild(profile);
      }
      card.append(el('strong', '', face.name), el('span', 'block-pick__copy', face.blurb));
      if (face.slot) card.appendChild(el('small', '', face.slot));
      card.addEventListener('click', () => pick(offer.id));
      hand.appendChild(card);
      return card;
    });
    const lines = rerollControlLines(owner && owner.rerollState(), owner?.lastNotice());
    this._reroll = null;
    if (lines.visible) {
      this._reroll = el('button', '', lines.label);
      this._reroll.disabled = lines.disabled;
      this._reroll.addEventListener('click', () => this._requestReroll(ctx));
      foot.append(el('span', '', lines.wallet), this._reroll);
    }
    this._skip = el('button', '', 'Keep loadout');
    this._skip.addEventListener('click', () => pick(null));
    foot.appendChild(this._skip);
    const note = el('div', '', lines.notice);
    note.setAttribute('role', 'status');
    root.append(el('h1', '', 'Rearm'), hand, foot, note);
    if (rerollFocused || selected >= 0) (rerollFocused && !this._reroll?.disabled ? this._reroll : this._cards[selected] || this._cards[0])?.focus();
  },
};

export const crucibleRefitScreen = {
  id: 'crucibleRefit',
  data: { locked: true },

  mount(rootEl, ctx) {
    this._root = rootEl;
    this._ctx = ctx;
    this._pendingRefit = null;
    this._selection = {};
    this._ackOff?.forEach(off => off());
    const answer = (receipt) => {
      if (this._pendingRefit?.offerId && (!receipt.offerId || receipt.offerId === this._pendingRefit.offerId)) {
        this._pendingRefit = null;
      }
    };
    // Keep listening across Help / Settings. A paused worker can answer under either.
    this._ackOff = [
      ctx.bus.on('run:refitChanged', receipt => {
        if (receipt?.requestId && receipt.requestId === this._pendingRefit?.requestId) this._pendingRefit = null;
      }),
      ctx.bus.on('run:shopPurchased', answer),
      ctx.bus.on('run:draftPickRejected', answer),
      ctx.bus.on('run:spendRejected', p => { if (p.reason === 'crucible:purchase') answer(p); }),
    ];
    injectCrucibleRefitLayouts(rootEl.ownerDocument || document);
    rootEl.textContent = '';
    rootEl.classList.add('k-screen', 'sf-workshop');
    rootEl.setAttribute('role', 'dialog');
    rootEl.setAttribute('aria-modal', 'true');
    rootEl.setAttribute('aria-label', 'Bench');
    this._ship = el('img', 'lift-ship');
    this._ship.alt = '';
    this._panel = el('div', 'bench-deck');
    const head = el('header', 'bench-head');
    this._wallet = el('strong', 'bench-wallet');
    head.append(el('h1', 'bench-title', 'Bench'), this._wallet);
    this._rows = el('div', 'bench-rows');
    this._note = el('div', 'bench-note');
    this._note.setAttribute('role', 'status');
    this._note.setAttribute('aria-live', 'polite');
    this._done = el('button', 'bench-launch');
    this._doneName = el('span');
    const keycap = el('span', 'bench-key');
    keycap.setAttribute('aria-hidden', 'true');
    this._doneKey = keycap;
    this._offKey?.();
    this._offKey = onPromptControlsChanged(() => {
      this._syncFoot(this._ctx);
      if (this._doorShowing) this._syncDoor(this._ctx.state.run);
    });
    this._done.append(this._doneName, keycap);
    this._extract = el('button', 'bench-extract');
    this._extractName = el('span');
    this._extract.appendChild(this._extractName);
    // Launch is first in tab order. The layout pins it under the moving inventory.
    this._panel.append(head, this._done, this._rows, this._note);
    if (ctx.state.run?.ruleset !== 'swarm') this._panel.appendChild(this._extract);
    if (ctx.state.run?.ruleset === 'swarm') this._buildDoor();
    rootEl.append(this._ship, this._panel);
    this._bindDoneWord(ctx);
    this._bindExtractWord(ctx);
    rootEl.addEventListener('keydown', ev => {
      if (ev.defaultPrevented || ev.ctrlKey || ev.altKey || ev.metaKey) return;
      const active = document.activeElement;
      // The key that answered the door is often still down. It must not launch from the Bench too.
      if (ev.repeat && ev.key === 'Enter' && !this._doorShowing) { ev.preventDefault(); ev.stopPropagation(); return; }
      if (this._doorShowing) {
        if (ev.key === 'Escape' || ev.key === 'ArrowLeft' || ev.key === 'ArrowUp') {
          this._feedEndHold(false);
          this._stay.focus();
        } else if (ev.key === 'ArrowRight' || ev.key === 'ArrowDown') this._extract.focus();
        else if (refitEndHoldCodes(this._ctx.state).includes(ev.code)) this._feedEndHold(true);
        else if ((ev.key === 'Enter' || ev.key === ' ') && active !== this._extract) {
          if (!ev.repeat) this._stay.click();
        } else return;
      } else if (ev.key === 'Escape') this._done.focus();
      else if (ev.key === 'ArrowUp' || ev.key === 'ArrowDown') {
        const list = [this._done, ...this._controls, this._extract].filter(b => !b.hidden && !b.disabled);
        const i = list.indexOf(active);
        list[(i + list.length + (ev.key === 'ArrowDown' ? 1 : -1)) % list.length]?.focus();
      } else if ((ev.key === 'ArrowLeft' || ev.key === 'ArrowRight') && active?._step) {
        active._step(ev.key === 'ArrowRight' ? 1 : -1);
      } else if (refitEndHoldCodes(this._ctx.state).includes(ev.code)) this._feedEndHold(true);
      else if (ev.key === 'Enter' && (active === rootEl || !rootEl.contains?.(active))) this._done.click();
      else return;
      ev.preventDefault();
      ev.stopPropagation();
    });
    rootEl.addEventListener('keyup', ev => {
      if (refitEndHoldCodes(this._ctx.state).includes(ev.code)) this._feedEndHold(false);
    });
    this._rows.addEventListener('focusin', ev => ev.target.scrollIntoView?.({ block: 'nearest' }));
    rootEl.dataset.kReady = '1';
    this.refresh(ctx);
  },

  onShow(ctx) {
    this._ctx = ctx || this._ctx;
    bindScreenResultRefresh(this, this._ctx, REFIT_RESULT_REFRESH_EVENTS);
    this.refresh(this._ctx);
    (this._doorShowing ? this._stay : this._done.hidden ? this._controls[0] : this._done)?.focus();
    this._cancelOff?.();
    this._cancelOff = this._ctx.bus.on('ui:cancel', () => {
      this._feedEndHold(false);
      (this._doorShowing ? this._stay : this._done.hidden ? this._controls[0] : this._done)?.focus();
    });
  },

  onHide() {
    this._cancelOff?.();
    this._feedEndHold(false);
    unbindScreenResultRefresh(this);
  },

  /** The Extract word's one activation path: build the shared hold and bind the press grammar to
   *  it. A method rather than inline wiring so the focused test drives the exact binding mount
   *  uses, not a copy of it. */
  _bindExtractWord(ctx, options = {}) {
    if (this._extractHold) this._extractHold.dispose();
    if (this._extractActivation) this._extractActivation.dispose();
    const bound = bindRefitExtractWord(this._extract, ctx && ctx.bus, options);
    this._extractHold = bound.hold;
    this._extractActivation = bound.activation;
    return bound;
  },

  /** The done word's one activation path, mirroring _bindExtractWord: the shared 0.6 s hold plus
   *  the gesture binder, and the single gated click door. The binder is enabled only while the
   *  foot finishes the run ("Take the win"), so mid-run Launch keeps its instant tap; while
   *  finishing, the click handler ignores every click except the one a completed hold fires
   *  through _doneHoldFired — pointer, touch, Enter/Space, pad A, F and pad X all commit there
   *  and nowhere else. */
  _bindDoneWord(ctx, options = {}) {
    if (this._doneHold) this._doneHold.dispose();
    if (this._doneActivation) this._doneActivation.dispose();
    if (this._doneClickHandler && this._done && typeof this._done.removeEventListener === 'function') {
      this._done.removeEventListener('click', this._doneClickHandler);
    }
    const { ms = 600, now } = options;
    const doneEl = this._done;
    this._doneHoldFired = false;
    const hold = attachHoldVerb(doneEl, {
      ms,
      onFire: () => { this._doneHoldFired = true; if (doneEl) doneEl.click(); },
    });
    const clickHandler = () => {
      if (this._doorShowing || this._pendingRefit) return;
      const context = this._ctx || ctx;
      const run = context && context.state ? context.state.run : null;
      const bus = context && context.bus;
      if (!bus || typeof bus.emit !== 'function') return;
      if (refitFootLines(run).finishes) {
        // The binder's click swallow cannot stop this earlier-registered listener, so the gate
        // is the door: only a click the completed hold just fired (flag set in onFire) commits.
        if (!this._doneHoldFired) return;
        this._doneHoldFired = false;
        bus.emit('run:refitCloseRequested', {});
        return;
      }
      bus.emit('run:refitCloseRequested', {});
    };
    this._doneClickHandler = clickHandler;
    if (doneEl && typeof doneEl.addEventListener === 'function') doneEl.addEventListener('click', clickHandler);
    const activation = bindHoldActivation(doneEl, {
      hold,
      ...(now ? { now } : {}),
      enabled: () => refitFootLines((this._ctx || ctx)?.state?.run).finishes,
    });
    this._doneHold = hold;
    this._doneActivation = activation;
    return { hold, activation };
  },

  /** Route the hold to the word that ends the run right now: Take-the-win on the last wave,
   *  Extract otherwise. An ineligible target is fed `false`, so a shown→hidden switch mid-hold
   *  can never leave a stale arming ring on the wrong word. */
  _feedEndHold(held, heldForSec) {
    const lines = refitFootLines(this._ctx && this._ctx.state && this._ctx.state.run);
    if (this._doneHold) this._doneHold.feed(held && !!lines.finishes, heldForSec);
    if (this._extractHold) this._extractHold.feed(held && !lines.finishes && (!!this._doorShowing || !!lines.extract), heldForSec);
  },

  /** D30 pad verb (the shared layer feeds raw X here per frame while this modal owns
   *  input): X holds to end the run — same grammar as F. */
  onPadButton(name, st, ctx) {
    if (ctx && ctx.state) this._ctx = ctx;
    if (name === 'x') this._feedEndHold(!!(st && st.held), st && st.heldFor);
  },

  dispose() {
    this.onHide();
    this._ackOff?.forEach(off => off());
    this._offKey?.();
    this._ackOff = [];
    for (const control of [this._doneActivation, this._doneHold, this._extractActivation, this._extractHold]) control?.dispose();
    this._pendingRefit = null;
  },

  onKey(ev) {
    if (!this._doorShowing || ev.defaultPrevented || ev.altKey || ev.ctrlKey || ev.metaKey) return false;
    if (ev.key === 'Escape') {
      this._feedEndHold(false);
      this._stay.focus();
      return true;
    }
    if ((ev.key === 'Enter' || ev.key === ' ') && !this._door.contains(document.activeElement)) {
      if (!ev.repeat) this._stay.click();
      return true;
    }
    return false;
  },

  _buildDoor() {
    this._door = el('div', 'sf-cru-door');
    this._round = el('h2');
    const kiln = el('p', 'sf-cru-door__kiln');
    kiln.append(el('b', '', 'Kiln'), el('span', '', "The door's open."));
    this._stay = el('button', 'door-stay');
    this._stayNote = el('span');
    this._walkNote = el('span');
    this._stay.append(el('strong', '', 'Stay on the floor'), this._stayNote);
    this._extract.appendChild(this._walkNote);
    this._stay.addEventListener('click', () => {
      if (!this._doorShowing) return;
      this._doorAnswered = this._doorKey;
      this._feedEndHold(false);
      this.refresh(this._ctx);
      this._done.focus();
    });
    const plates = el('div', 'door-plates');
    plates.append(this._stay, this._extract);
    this._door.append(this._round, kiln, plates);
    this._root.appendChild(this._door);
    this._doorAnswered = null;
    this._doorShowing = false;
  },

  _syncDoor(run) {
    const lines = walkOrStayLines(run);
    this._doorKey = `${run.retireToken ?? run.seed}:${run.wave}:${this._generation}`;
    const show = !!lines && this._doorAnswered !== this._doorKey;
    const opening = show && !this._doorShowing;
    this._doorShowing = show;
    this._door.hidden = !show;
    this._panel.hidden = show;
    this._root.classList.toggle('is-door', show);
    if (!show) return;
    this._ship.hidden = true;
    this._round.textContent = lines.round;
    this._stayNote.textContent = lines.stay;
    this._walkNote.textContent = lines.walk;
    const key = endHoldLabel(this._ctx.state);
    this._extractName.textContent = key ? `Hold ${key} to walk out` : 'Hold to walk out';
    this._extract.hidden = false;
    if (opening) this._stay.focus();
  },

  _syncFoot(context) {
    const run = context.state.run;
    const holdKey = endHoldLabel(context.state);
    const lines = refitFootLines(run, { holdKey });
    const device = getPromptDevice();
    this._doneKey.hidden = lines.finishes || device === 'touch';
    this._doneKey.dataset.keycap = device === 'gamepad' ? gamepadGlyphForAction('accept') : 'Enter';
    this._doneName.textContent = !lines.finishes ? lines.primary
      : holdKey ? `Hold ${holdKey} · ${lines.primary}` : 'Hold to take the win';
    const owed = circuitChoicesFor(run).length > 0;
    this._done.disabled = owed || !!this._pendingRefit;
    this._done.hidden = owed;
    this._extract.hidden = !lines.extract;
    this._extractName.textContent = lines.extract && !holdKey ? 'Hold to extract' : lines.extract;
    this._extract.title = lines.extractNote;
  },

  _emitIntentAndRefresh(context, event, payload, offer) {
    if (this._pendingRefit) return;
    const generation = draftOwner(context)?.preparationGeneration?.();
    if (offer) {
      const line = offer.kind === 'hull' ? 'Changing ship…' : offer.service === 'hull_patch' ? 'Patching…' : 'Loading…';
      this._pendingRefit = { generation, line, offerId: offer.id };
    } else if (REFIT_PENDING_LINES[event]) {
      const requestId = `crucible-refit:${++refitRequestSequence}`;
      this._pendingRefit = { generation, line: REFIT_PENDING_LINES[event], requestId };
      payload = { ...payload, requestId };
    }
    emitIntentAndRefresh(this, context, event, payload);
  },

  _action(id, name, detail, act) {
    const button = el('button', 'bench-action');
    button.dataset.control = id;
    button.appendChild(el('strong', '', name));
    if (detail) button.appendChild(el('span', '', detail));
    button.setAttribute('aria-disabled', String(!act || !!this._pendingRefit));
    button.addEventListener('click', () => { if (!this._pendingRefit) act?.(); });
    this._controls.push(button);
    return button;
  },

  // One live choice between two large tap targets. Stepping never spends.
  _picker(key, label, entries, initial, draw) {
    if (!entries.length) return null;
    const selectionKey = key === 'part' ? 'part:' + this._mountIndex : key;
    const current = entries.find(e => e.id === this._selection[selectionKey]) || initial || entries[0];
    const row = el('div', 'bench-line');
    row.appendChild(el('div', 'bench-label', label));
    const main = draw(current);
    main.setAttribute('aria-label', [label, ...Array.from(main.children, n => n.textContent)].join(' '));
    const step = delta => {
      if (this._doorShowing || this._pendingRefit || entries.length < 2) return;
      const i = entries.indexOf(current);
      this._selection[selectionKey] = entries[(i + entries.length + delta) % entries.length].id;
      this.refresh(this._ctx);
      this._controls.find(b => b.dataset.control === key)?.focus();
    };
    const arrow = delta => {
      const b = el('button', 'bench-arrow', delta < 0 ? '‹' : '›');
      b.setAttribute('aria-label', (delta < 0 ? 'Previous ' : 'Next ') + label);
      b.disabled = entries.length < 2 || !!this._pendingRefit;
      b.addEventListener('click', () => step(delta));
      b._step = step;
      return b;
    };
    if (entries.length > 1) main._step = step;
    row.append(arrow(-1), main, arrow(1));
    this._rows.appendChild(row);
    return current;
  },

  _shop(offers) {
    const buy = offer => {
      if (!offer.available) return null;
      return () => this._emitIntentAndRefresh(this._ctx, 'run:draftPickRequested', {
        offerId: offer.id, quote: { price: offer.price, slotIndex: null, replaces: null, replacesTrial: false },
      }, offer);
    };
    const price = o => `${o.price} Scrap`;
    const choices = circuitChoicesFor(this._ctx.state.run);
    this._picker('route', 'Circuit', choices, null, choice => {
      const service = CIRCUIT_SERVICES.find(entry => entry.id === choice.serviceId);
      const price = choice.kind === 'salvage' ? CIRCUIT_EVENT.salvageCost : service?.cost;
      const label = choice.label;
      const detail = price ? price + ' Scrap' : choice.kind === 'route' && !choice.node ? circuitArenaLine(choice.arenaId) : '';
      return this._action('route', label, detail, () =>
        this._emitIntentAndRefresh(this._ctx, 'run:draftPickRequested', { offerId: choice.id }));
    });
    const box = offers.find(o => o.service === 'mystery' && !o.purchased);
    if (box) this._rows.appendChild(this._action('box', box.name, price(box), buy(box)));
    const ships = offers.filter(o => o.kind === 'hull');
    const ship = this._picker('ship', 'Ship', ships, ships.find(o => o._flying), o => {
      const detail = o._flying ? 'Flying' : o._locked ? o._earnText : o._cargoBlocked ? 'Hold too small'
        : Number.isInteger(o._ownedIndex) ? 'Yours' : price(o);
      return this._action('ship', o.name, detail, buy(o));
    });
    const poster = hullPosterUrl(ship?.defId || activeLoadout(this._ctx).hullId, 'top');
    this._ship.hidden = !poster;
    if (poster && this._ship.src !== poster) this._ship.src = poster;
    const patch = offers.find(o => o.service === 'hull_patch' && o._patchRestored > 0 && !o.purchased);
    if (patch) {
      const button = this._action('patch', 'Patch hull', `+${patch._patchRestored} · ${price(patch)}`, buy(patch));
      button.classList.add('bench-patch');
      this._rows.appendChild(button);
    }
    const stores = offers.filter(o => ['payload', 'callin', 'ordnance'].includes(o.service));
    this._picker('stores', 'Stores', stores, stores.find(o => o.available), o => {
      const held = o._callinHeld ?? o._payloadHeld ?? o._serviceCharges;
      const cost = o.purchased ? 'Loaded' : o._payloadBlocked || (o.available || o.price > this._ctx.state.run.credits ? price(o) : o.unavailableReason);
      return this._action('stores', o.name, `${held} held · ${cost}`, buy(o));
    });
  },

  _mounts(rows) {
    const slots = rows.map(row => ({ ...row, id: row.slotIndex }));
    const mount = this._picker('mount', 'Mount', slots, slots.find(r => r.defId), row =>
      this._action('mount', slotLabel(row, row.slotIndex), row.name || row.intrinsicName || 'Empty',
        () => this._controls.find(b => b.dataset.control === 'part')?.focus()));
    if (!mount) return;
    const { slotIndex, spares, defId } = mount;
    const control = this._controls.find(b => b.dataset.control === 'mount');
    if (control) {
      control.title = arsenalIdentity(defId)?.sentence
        || catalogBlurbFor(FITTING_BY_ID.get(defId)) || '';
      if (defId?.startsWith('mod_')) decorateEntityNode(control.lastElementChild, 'module:' + defId);
    }
    // Stay on this mount once it is stripped: the next press fits it, not the next gun along.
    this._selection.mount = this._mountIndex = slotIndex;
    const parts = defId ? [mount] : spares.map(s => ({ ...s, id: s.instanceId }));
    const part = this._picker('part', defId ? 'Fitted' : 'Spares', parts, null, item =>
      this._action('part', defId ? 'Strip' : 'Fit', item.name, () => {
        this._emitIntentAndRefresh(this._ctx, defId ? 'run:refitStripRequested' : 'run:refitFitRequested',
          defId ? { slotIndex } : { slotIndex, instanceId: item.instanceId });
      }));
    const resale = part && !part.startingEquipment && swarmSellPrice(part.defId);
    if (resale > 0 && this._ctx.state.run.ruleset === 'swarm') {
      const sell = this._action('sell', 'Sell', resale + ' Scrap', () =>
        this._emitIntentAndRefresh(this._ctx, 'run:refitSellRequested', defId ? { slotIndex } : { instanceId: part.instanceId }));
      sell.classList.add('bench-sale');
      this._rows.appendChild(sell);
    }
    // The elevation follows the selected spare as well as the live mount.
    // Keep it below the controls so swapping parts never moves an action.
    if (part) {
      const drawing = weaponProfile(part.defId);
      const description = arsenalIdentity(part.defId)?.sentence || catalogBlurbFor(FITTING_BY_ID.get(part.defId));
      if (drawing || description) {
        const proof = el('div', 'bench-profile');
        if (drawing) {
          const art = el('div', 'bench-profile__art');
          art.innerHTML = drawing;
          proof.appendChild(art);
        }
        if (description) proof.appendChild(el('p', '', description));
        this._rows.appendChild(proof);
      }
    }
  },

  refresh(ctx) {
    if (!this._rows) return;
    if (arguments[1]?.periodic) {
      if (this._doorShowing) this._syncDoor(this._ctx.state.run);
      return;
    }
    this._ctx = ctx || this._ctx;
    const owner = draftOwner(this._ctx);
    const generation = owner?.preparationGeneration?.();
    if (this._generation !== generation) {
      this._selection = {};
      if (this._pendingRefit?.generation !== generation) this._pendingRefit = null;
      this._generation = generation;
    }
    const run = this._ctx.state.run;
    this._syncFoot(this._ctx);
    if (this._door) this._syncDoor(run);
    if (this._doorShowing) return;
    this._wallet.textContent = run.ruleset === 'swarm' ? `${run.credits.toLocaleString('en-US')} Scrap` : '';
    const focused = document.activeElement?.dataset?.control;
    this._controls = [];
    this._rows.textContent = '';
    this._rows.setAttribute('aria-busy', String(!!this._pendingRefit));
    this._shop(run.phase === 'refit' ? owner?.currentOffers?.() || [] : []);
    this._mounts(owner ? owner.refitRows() : []);
    this._note.textContent = this._pendingRefit?.line || (owner && owner.lastNotice()) || '';
    if (focused) {
      const fallback = focused === 'route' && !this._done.hidden ? this._done : this._controls[0];
      (this._controls.find(b => b.dataset.control === focused) || fallback || this._done).focus();
    }
  },
};
