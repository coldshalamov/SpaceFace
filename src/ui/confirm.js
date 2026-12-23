// Shared confirmation dialog (UX-2). A lightweight modal that gates irreversible actions — ship
// sell, module unfit, mission abandon, save-overwrite, load (discards current), Pause→Main Menu,
// market Max-then-Buy. Returns a Promise<boolean>: resolve(true) on confirm, false on dismiss.
//
// The shared clearance plate pairs a distinct seal and flag word with each disposition. Focus
// moves to the safe default on open, and restores to the opener on close. Accessible (role=dialog,
// aria-modal, labelled/described). Honors the existing body.ui-modal-open class so the HUD hides
// underneath. `#sf-confirm-root`, `.sf-confirm`, `.sf-confirm__ok/__cancel`, `#sf-confirm-title/-body`
// and `sf-confirm__title--danger` are inert hooks the checks and probes query — keep them.
//
// Usage:
//   import { confirm } from './confirm.js';
//   if (await confirm({ title: 'Sell ship?', body: 'Refund: 12,500 CR (50%).', confirmLabel: 'Sell', danger: true })) { ... }
// `body` may contain \n for a second line (rendered pre-line); `note` renders as the standalone
// danger line (the loss statement) when a call site wants it out of the reading flow.

import { planConfirmCopy } from './kit/motion.js';
import { bindDestructiveHold, DESTRUCTIVE_HOLD_MS } from './kit/holdVerb.js';
import { injectMenuSlip } from './orrery/menuSlip.js';
import { getStage } from './stage.js';
import { requestUiFrame } from './uiFrameClock.js';

let _openResolver = null;   // tracks the currently-open dialog's resolver so only one is live at a time
// The value a live dialog resolves on an "away" dismiss (dismissConfirm/Esc/backdrop when a
// call site overrides dismissValue) — stored beside the resolver so dismissConfirm can honor it.
let _openDismissValue = false;
// True while the live confirm chain owns body.ui-modal-open (vs. a screen/dock session).
// Inherited across supersession so B does not steal teardown rights from a screen-owned class.
let _confirmOwnsModalOpen = false;

function getRoot() {
  injectMenuSlip();
  let root = document.getElementById('sf-confirm-root');
  if (!root) {
    root = document.createElement('div');
    root.id = 'sf-confirm-root';
    // G16-02: the modal mounts inside the Stage's dialog slot (its z 5000 seat above every
    // screen stays the kit.css contract) — falls back to ui-root/body where no Stage ran.
    const stage = getStage();
    const slot = stage && typeof stage.slotEl === 'function' ? stage.slotEl('dialog') : null;
    (slot || document.getElementById('ui-root') || document.body).appendChild(root);
  }
  return root;
}

/** Opener is restorable only when still connected, visible, and not inert/disabled. */
function isRestorableTarget(el) {
  if (!el || el === document.body || el === document.documentElement) return false;
  if (!el.isConnected || typeof el.focus !== 'function') return false;
  if (el.disabled) return false;
  if (el.hidden) return false;
  if (el.getAttribute && el.getAttribute('aria-hidden') === 'true') return false;
  if (el.style && (el.style.display === 'none' || el.style.visibility === 'hidden')) return false;
  let p = el.parentNode;
  while (p && p !== document && p !== document.documentElement && p !== document.body) {
    if (p.hidden) return false;
    if (p.getAttribute && p.getAttribute('aria-hidden') === 'true') return false;
    if (p.style && (p.style.display === 'none' || p.style.visibility === 'hidden')) return false;
    p = p.parentNode;
  }
  return true;
}

function tryFocus(el) {
  if (!isRestorableTarget(el)) return false;
  try {
    el.focus({ preventScroll: true });
  } catch (e) {
    try { el.focus(); } catch (_) { return false; }
  }
  return document.activeElement === el;
}

/** First focusable control in the visible active #screens child (toast/screenManager parity). */
function tryFocusActiveScreen() {
  const screens = document.getElementById('screens');
  if (!screens || screens.style.display === 'none') return false;
  const kids = screens.children || [];
  for (let i = 0; i < kids.length; i++) {
    const screenEl = kids[i];
    if (!screenEl || screenEl.style.display === 'none') continue;
    const items = screenEl.querySelectorAll
      ? screenEl.querySelectorAll('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])')
      : [];
    for (let j = 0; j < items.length; j++) {
      if (tryFocus(items[j])) return true;
    }
  }
  return false;
}

/**
 * Show a confirmation dialog. Resolves true on confirm, false on cancel/Esc/backdrop.
 * @param {object} opts
 * @param {string} opts.title     - dialog heading
 * @param {string} [opts.body]    - explanatory text (may contain <b> via text, but we use textContent so it's literal)
 * @param {string} [opts.confirmLabel='Confirm']
 * @param {string} [opts.cancelLabel='Cancel']
 * @param {boolean} [opts.holdToConfirm=false] require an uninterrupted hold on the confirmation key
 * @param {boolean} [opts.danger=false] - renders the confirm button + title in the danger color
 * @param {*}      [opts.cancelValue=false] — resolved on the cancel key (Esc keeps dismissValue)
 * @param {(close:function(*):void)=>HTMLElement} [opts.render] — builds extra controls shown under the body;
 *   any `.sf-confirm__key` inside joins the Tab/arrow/pad focus walk, and `close(value)` resolves the dialog
 * @param {boolean} [opts.escHint=true] — print the Esc badge on the cancel key
 * @param {*}      [opts.dismissValue]      — resolved on Esc/backdrop/external dismiss; defaults to cancelValue
 * @returns {Promise<boolean>}
 */
export function confirm(opts) {
  opts = opts || {};
  // If a dialog is already open, reject it as cancelled (only one live at a time — avoids stacking).
  // Capture pre-supersession so a second confirm inherits modal-open ownership from the first
  // when the first still holds ui-modal-open during its delayed close cleanup.
  const wasConfirmOpen = !!_openResolver;
  // A superseded dialog is an away-dismiss: it resolves its own dismissValue, not a fabricated
  // false — a dialog whose calm path is the cancel key must not read the boot as a refusal.
  if (_openResolver) { const r = _openResolver; _openResolver = null; r(_openDismissValue); }
  // A call site may flip which verb is "the offer": First Light's safe path is Play, so the calm
  // preset rides the cancel key and an away-dismiss means "keep my settings", not "calm me down".
  const cancelValue = opts.cancelValue === undefined ? false : opts.cancelValue;
  const dismissValue = opts.dismissValue === undefined ? cancelValue : opts.dismissValue;

  const root = getRoot();
  const token = Symbol('sf-confirm');
  let settled = false;
  root._sfConfirmToken = token;
  // A dismissed root keeps pointer-events:none until the next dialog reclaims it.
  root.style.pointerEvents = '';
  // capture the element that had focus before opening so we can restore it on close
  const opener = document.activeElement;
  // Screen-owned modal: leave body class alone. Confirm-owned (including supersession transfer):
  // remove on our final delayed cleanup only. Inherit chain ownership on supersession —
  // do not treat every supersession as confirm-owned (would strip a screen/dock class).
  const hadModalOpen = wasConfirmOpen
    ? !_confirmOwnsModalOpen
    : document.body.classList.contains('ui-modal-open');
  _confirmOwnsModalOpen = !hadModalOpen;

  const titleCls = 'sf-confirm__title' + (opts.danger ? ' sf-confirm__title--danger' : '');
  const dialog = document.createElement('div');
  dialog.className = 'sf-confirm' + (opts.danger ? ' sf-confirm--danger' : '');
  // The printed slip's masthead is the one capital on the dialog; it lives outside the type governor.
  dialog.setAttribute('data-type-ink', 'keep');
  dialog.setAttribute('role', 'dialog');
  dialog.setAttribute('aria-modal', 'true');
  dialog.innerHTML =
    `<div class="sf-confirm__head"><span class="sf-confirm__flag` + (opts.danger ? ' sf-confirm__flag--danger' : '') +
      `"></span></div>` +
    `<h2 class="${titleCls}" id="sf-confirm-title"></h2>` +
    `<p class="sf-confirm__body" id="sf-confirm-body"></p>` +
    `<p class="sf-confirm__note" id="sf-confirm-note" hidden></p>` +
    `<div class="sf-confirm__keys">` +
      `<button class="sf-confirm__key sf-confirm__cancel" type="button"></button>` +
      `<button class="sf-confirm__key sf-confirm__ok" type="button"></button>` +
    `</div>`;
  dialog.setAttribute('aria-labelledby', 'sf-confirm-title');
  dialog.setAttribute('aria-describedby', 'sf-confirm-body');
  // Demo-prep: copy runs through the pure plan so blank titles/labels can
  // never ship blank chrome — the helper owns the safe defaults in one place.
  const copy = planConfirmCopy(opts);
  dialog.querySelector('#sf-confirm-title').textContent = copy.title;
  dialog.querySelector('#sf-confirm-body').textContent = copy.body;
  const noteEl = dialog.querySelector('#sf-confirm-note');
  const note = String(opts.note == null ? '' : opts.note).replace(/[^\S\n]+/g, ' ').replace(/\s*\n\s*/g, '\n').trim();
  if (note) {
    noteEl.textContent = note;
    noteEl.hidden = false;
    dialog.setAttribute('aria-describedby', 'sf-confirm-body sf-confirm-note');
  }
  dialog.querySelector('.sf-confirm__flag').textContent = opts.danger ? 'Irreversible' : 'Confirm';
  const cancelBtn = dialog.querySelector('.sf-confirm__cancel');
  const okBtn = dialog.querySelector('.sf-confirm__ok');
  // same whitespace discipline as the plan, with Cancel as the safe default label
  cancelBtn.textContent = String(opts.cancelLabel == null ? '' : opts.cancelLabel).replace(/\s+/g, ' ').trim() || 'Cancel';
  const needsHold = opts.holdToConfirm === true;
  okBtn.textContent = needsHold ? `Hold ${DESTRUCTIVE_HOLD_MS / 1000}s · ${copy.confirmLabel}` : copy.confirmLabel;
  // the destructive verb keeps a red rule at rest and only floods red on intent (hover/focus);
  // a non-danger affirmative is the screen's one lamp key
  okBtn.className = 'sf-confirm__key sf-confirm__ok ' + (opts.danger ? 'sf-confirm__key--hazard' : 'sf-confirm__key--lamp');
  // Esc always cancels this dialog — printed on the safe key, not guessed. (createElement +
  // appendChild, not insertAdjacentHTML: headless DOM shims in the checks implement only those.)
  const kbd = document.createElement('span');
  kbd.className = 'sf-confirm__kbd';
  kbd.setAttribute('aria-hidden', 'true');
  kbd.textContent = 'Esc';
  if (opts.escHint !== false) cancelBtn.appendChild(kbd);

  root.innerHTML = '';
  root.appendChild(dialog);
  document.body.classList.add('ui-modal-open');
  if (typeof opts.render === 'function') {
    let extraNode;
    try { extraNode = opts.render((v) => close(v)); } catch (_) { extraNode = null; }
    if (extraNode) dialog.insertBefore(extraNode, dialog.querySelector('#sf-confirm-note'));
  }
  // Danger dialogs default to Cancel so a stray Enter never commits an irreversible action.
  let initialFocus = opts.danger ? cancelBtn : okBtn;
  // A keyboard hold in flight on the confirm key (fresh press on okBtn, key still down):
  // arrival focus recovery must not move focus away mid-hold, or the blur cancels the hold
  // the player is still pressing. Repeats never set this — a hold starts from a key press.
  let holdKeyHeld = false;
  let onHoldKeyUp = null;
  if (Array.isArray(opts.choices) && opts.choices.length) {
    const keys = dialog.querySelector('.sf-confirm__keys');
    keys.textContent = '';
    keys.classList.add('sf-confirm__keys--choices');
    for (const choice of opts.choices) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'sf-confirm__key';
      button.textContent = choice.label;
      button.disabled = !!choice.disabled;
      button.addEventListener('click', (ev) => { ev.stopPropagation(); close(choice.value); });
      keys.appendChild(button);
    }
    initialFocus = keys.querySelector('.sf-confirm__key:not(:disabled)');
  }
  // Keep the covered screen out of the tab order and assistive navigation. A
  // superseding confirm inherits the same set until the last dialog closes.
  if (!root._sfCovered) {
    root._sfCovered = [];
    for (const screen of document.getElementById('screens')?.children || []) {
      if (screen.inert || screen.contains?.(root)) continue;
      screen.inert = true;
      root._sfCovered.push(screen);
    }
  }
  const focusInitial = () => {
    if (root._sfConfirmToken !== token) return;
    if (holdKeyHeld) return;
    // A long run card should open at its question, with a reachable first
    // choice. Focusing Fly would otherwise scroll past the stakes.
    const firstWager = opts.render && dialog.scrollHeight > dialog.clientHeight
      ? dialog.querySelector('.sf-confirm__key[role="checkbox"]') : null;
    try { (firstWager || initialFocus).focus({ preventScroll: !!firstWager }); }
    catch (_) { initialFocus?.focus?.(); }
  };
  const onFocusIn = (ev) => {
    if (settled || root._sfConfirmToken !== token || dialog.contains(ev.target)) return;
    if (holdKeyHeld) return;
    ev.stopPropagation();
    focusInitial();
  };
  document.addEventListener('focusin', onFocusIn, true);
  focusInitial();
  // Recover focus if late shell setup moved it outside, but never undo the user's
  // deliberate Tab/click choice between Cancel and Confirm inside this dialog.
  const recoverInitialFocus = () => {
    if (settled || root._sfConfirmToken !== token) return;
    if (!dialog.contains(document.activeElement)) focusInitial();
  };
  requestUiFrame(() => {
    if (settled || root._sfConfirmToken !== token) return;
    root.classList.add('sf-confirm--in');
    recoverInitialFocus();
  });
  setTimeout(recoverInitialFocus, 30);

  // G16-03 the Stage enforces: the centre dialog rides the dialog slot's queue — while a
  // station/menu screen holds the seat (screenManager) this waits below it and mounts when the
  // screen closes; onMount re-runs the initial focus then, so a deferred dialog still lands on
  // its safe default. Bare: the root's own fixed overlay and .sf-confirm chrome are the frame.
  const stage = getStage();
  let stageHandle = null;
  if (stage && typeof stage.show === 'function') {
    stageHandle = stage.show('dialog', root, {
      id: 'sf-confirm',
      severity: opts.danger ? 'danger' : 'warn',
      bare: true,
      // A confirm is the player's own action on the screen in front of them: it shows above the screen that
      // holds the dialog seat (background dialogs — comms choices, the recap — still wait for screens to close).
      overHold: true,
      onMount: () => { if (!settled && root._sfConfirmToken === token) focusInitial(); },
    });
  }

  // build the promise + a settle closure that tears down the dialog, restores focus, and resolves.
  let _resolve;
  const promise = new Promise((res) => { _resolve = res; });
  function onBackdropClick(ev) {
    if (ev.target === root) close(dismissValue);
  }
  let confirmationHold;
  const close = (v) => {
    if (settled) return;
    settled = true;
    holdKeyHeld = false;
    if (onHoldKeyUp) { document.removeEventListener('keyup', onHoldKeyUp, true); onHoldKeyUp = null; }
    confirmationHold?.dispose();
    // Release the Stage seat first — keepEl leaves the root mounted for its exit beat; the
    // emptied root is :empty (display:none) once teardown clears it, and a queued prompt that
    // never mounted just leaves the queue.
    if (stageHandle) { stageHandle.clear({ keepEl: true }); stageHandle = null; }
    // Keep modal/input-fence ownership until delayed cleanup. Retire the
    // buttons during the fade while the root still intercepts clicks and
    // the router owns keys. Only the current token may restore the opener.
    dialog.inert = true;
    root.classList.remove('sf-confirm--in');
    setTimeout(() => {
      const sameDialog = root._sfConfirmToken === token;
      root.removeEventListener('click', onBackdropClick);
      document.removeEventListener('focusin', onFocusIn, true);
      if (sameDialog) {
        for (const screen of root._sfCovered) {
          if (!screen.hidden && screen.getAttribute('aria-hidden') !== 'true') screen.inert = false;
        }
        root._sfCovered = null;
        // Validate opener restorability; fall back to first valid control in visible active screen.
        let restored = false;
        if (isRestorableTarget(opener)) {
          try { opener.focus({ preventScroll: true }); }
          catch (e) {
            try { opener.focus(); } catch (_) {}
          }
          restored = document.activeElement === opener;
        }
        if (!restored) tryFocusActiveScreen();
        // Avoid leaving focus inside the dialog about to be removed.
        const active = document.activeElement;
        if (active && root.contains && root.contains(active) && typeof active.blur === 'function') {
          try { active.blur(); } catch (e) {}
        }
        if (root.parentNode) root.innerHTML = '';
        root._sfConfirmToken = null;
        if (!hadModalOpen) document.body.classList.remove('ui-modal-open');
        // Final sameDialog cleanup ends the chain; clear ownership flag either way.
        _confirmOwnsModalOpen = false;
      }
      if (_openResolver === close) _openResolver = null;
      _resolve(v);
    }, 160);
  };
  _openResolver = close;
  _openDismissValue = dismissValue;

  if (needsHold) {
    const confirmKeys = (ev) => ev.key === 'Enter' || ev.key === ' ' || ev.key === 'Spacebar';
    okBtn.addEventListener('keydown', (ev) => { if (confirmKeys(ev) && !ev.repeat) holdKeyHeld = true; });
    onHoldKeyUp = (ev) => { if (confirmKeys(ev)) holdKeyHeld = false; };
    okBtn.addEventListener('keyup', onHoldKeyUp);
    document.addEventListener('keyup', onHoldKeyUp, true);
    confirmationHold = bindDestructiveHold(okBtn, { onFire: () => close(true) });
  }
  else okBtn.addEventListener('click', (ev) => { ev.stopPropagation(); close(true); });
  cancelBtn.addEventListener('click', (ev) => {
    // cancelValue stays overridable (First Light's calm preset rides the cancel key); the
    // default contract is the literal close(false) the a11y gate pins on this dialog.
    if (cancelValue === false) { ev.stopPropagation(); close(false); }
    else { ev.stopPropagation(); close(cancelValue); }
  });
  // backdrop click (on the root, not the dialog) cancels
  root.addEventListener('click', onBackdropClick);
  // The UI router prevents native presses while the dialog is up. Send
  // keyboard and pad through the same click handler as mouse and touch.
  dialog.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); close(dismissValue); }
    else if (ev.key === 'Enter' || ev.key === ' ') {
      const active = document.activeElement;
      if (!active || !dialog.contains(active) || !active.classList.contains('sf-confirm__key')) return;
      ev.preventDefault();
      ev.stopPropagation();
      if (needsHold && active === okBtn) return;
      if (!ev.repeat) active.click();
    }
    else if (ev.key === 'Tab' || ev.key === 'ArrowLeft' || ev.key === 'ArrowRight' || ev.key === 'ArrowUp' || ev.key === 'ArrowDown') {
      ev.preventDefault();
      ev.stopPropagation();
      const back = ev.key === 'ArrowLeft' || ev.key === 'ArrowUp' || (ev.key === 'Tab' && ev.shiftKey);
      moveConfirmFocus(root, back ? -1 : 1);
    }
  });

  return promise;
}

/** Synchronous check whether a confirm dialog is currently open (for input routers). */
export function isConfirmOpen() {
  return !!_openResolver;
}

/**
 * Dismiss a live confirm from outside the dialog — the session the prompt belongs to is
 * over (death, game over, exit to menu). Resolves the pending promise with `false`
 * (cancel semantics, so the gated action can never fire into the next run), drops pointer
 * capture immediately so the surface underneath is clickable while the fade runs, then
 * takes the normal delayed teardown. Returns true when a dialog was open.
 */
export function dismissConfirm() {
  const close = _openResolver;
  if (!close) return false;
  const root = confirmRoot();
  if (root && root.style) root.style.pointerEvents = 'none';
  close(_openDismissValue);
  return true;
}

/**
 * Session-lifecycle binding for the shared dialog. `#sf-confirm-root` mounts inside the Stage's
 * dialog slot at the top of the UI stack (z 5000, above every screen and alert) with a
 * document-level focus trap — a pending prompt left over a Game Over or title screen eats
 * the first click and every focus move underneath it (F-START-04). Any event that ends or
 * replaces the run must release it. Returns an unsubscribe function.
 */
export function bindConfirmBus(bus) {
  if (!bus || typeof bus.on !== 'function') return () => {};
  const dismiss = () => dismissConfirm();
  const offs = [
    bus.on('player:death', dismiss),
    bus.on('game:over', dismiss),
    bus.on('game:exitToMenu', dismiss),
  ];
  return () => {
    for (const off of offs) {
      try { if (typeof off === 'function') off(); } catch (_) { /* best-effort unbind */ }
    }
  };
}

function confirmRoot() {
  return typeof document !== 'undefined' ? document.getElementById('sf-confirm-root') : null;
}

/** Gamepad A/Cross: activate the focused confirm control, else Confirm. */
export function confirmGamepadAccept() {
  if (!_openResolver) return false;
  const root = confirmRoot();
  if (!root) return false;
  const active = typeof document !== 'undefined' ? document.activeElement : null;
  if (active && root.contains(active) && typeof active.click === 'function') {
    active.click();
    return true;
  }
  const ok = root.querySelector('.sf-confirm__ok');
  if (ok && typeof ok.click === 'function') { ok.click(); return true; }
  return false;
}

/** Keyboard and pad walk the same enabled controls, including scrollable wagers. */
function moveConfirmFocus(root, delta) {
  const keys = Array.from(root.querySelectorAll('.sf-confirm__key'))
    .filter((el) => !el.disabled);
  if (!keys.length) return false;
  const idx = keys.indexOf(document.activeElement);
  const next = idx < 0 ? keys[delta > 0 ? 0 : keys.length - 1]
    : keys[(idx + delta + keys.length) % keys.length];
  next.focus();
  return true;
}

export function confirmGamepadNav(dir) {
  const root = _openResolver && confirmRoot();
  return !!root && moveConfirmFocus(root, dir === 'left' || dir === 'up' ? -1 : 1);
}

/** Gamepad B/Circle: Cancel. */
export function confirmGamepadCancel() {
  if (!_openResolver) return false;
  const root = confirmRoot();
  const cancel = root && root.querySelector('.sf-confirm__cancel');
  if (cancel && typeof cancel.click === 'function') { cancel.click(); return true; }
  return dismissConfirm();
}
