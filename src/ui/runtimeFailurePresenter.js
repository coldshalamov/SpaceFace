import { dataState } from './uiPrimitives.js';
import { canQuit, requestQuit } from './quitGame.js';
import { buildDiagnosticsReport, copyTextToClipboard, primeDiagnosticsReport } from './diagnosticsReport.js';

const BACKGROUND_IDS = ['hud', 'modal-backdrop', 'screens', 'toasts', 'alerts', 'gl-canvas'];
// Keys a read-only report box needs natively (caret/selection moves and select-all / copy). The
// pane blocks every other key so a dead game's shortcuts cannot fire behind it.
const REPORT_BOX_KEYS = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End', 'PageUp', 'PageDown']);
const COPIED_TEXT = 'Copied — paste it into your report.';
const COPY_FAILED_TEXT = 'Could not copy — select the text below.';
const RECONNECT_ID = 'runtime-reconnecting';

// The compositor may be rebuilding the whole world. Draw the receiver and
// hard-dock approach from local paths, without a renderer, atlas or fetch.
function drawReceiver(document) {
  const receiver = document.createElement('div');
  receiver.setAttribute('aria-hidden', 'true');
  Object.assign(receiver.style, { position:'relative', width:'min(72vw, 82vh, 460px)', margin:'0 auto' });
  const graduations = Array.from({ length:60 }, (_, i) =>
    `<path transform="rotate(${i*6} 230 101)" d="M230 16v${i%5 ? 4 : 9}" stroke="${i%5 ? '#526471' : '#b8c9cb'}"/>`).join('');
  receiver.innerHTML = `<svg viewBox="0 0 460 206" style="display:block;width:100%" fill="none">
    <g stroke="#374a57">
      <path d="M8 101h444M230 4v194" stroke-dasharray="6 4"/>
      <circle cx="230" cy="101" r="88"/><circle cx="230" cy="101" r="67"/>
      <circle cx="230" cy="101" r="51" stroke-dasharray="1 5" stroke-width="3"/>
    </g>
    ${graduations}
    <g stroke="#ffbf45" stroke-width="4">
      <path d="M162 85q-4 16 0 32m136-32q4 16 0 32M205 35q25-10 50 0M205 167q25 10 50 0"/>
    </g>
    <g fill="#f7b742"><path d="m230 41 6 8h-12zM230 161l6-8h-12zM154 101l-21-6v12zM306 101l21-6v12z"/></g>
    <g stroke="#06121a" stroke-width="2" stroke-linejoin="round">
      <path fill="#638298" d="m230 54 13 24 4 14 18 20v17l-19-7-5 15h-22l-5-15-19 7v-17l18-20 4-14z"/>
      <path fill="#fff1c9" d="m230 54 10 25-3 28h-14l-3-28z"/>
      <path fill="#1c4054" d="m230 70 6 12-2 9h-8l-2-9z"/>
      <path fill="#8fdef0" d="m230 70 5 10-8 6-2-5z"/>
      <path fill="#ef9c32" d="M209 85h10v47h-12v-29zm42 0h-10v47h12v-29z"/>
      <path fill="#263948" d="M208 113h10v10h-10zm34 0h10v10h-10zm-20-4h16v19h-16z"/>
      <path stroke="#e7f4f3" d="m198 114 7-8m57 8-7-8m-30 9h10m-10 5h10"/>
    </g>
    <path stroke="#8ce5ff" stroke-width="3" d="M209 135h8m26 0h8m-28 5h14"/>
    <path stroke="#7a99ac" d="M8 95h90l10-9h22m322 9h-90l-10-9h-22"/>
  </svg>`;
  if (!document.documentElement?.matches?.('.sf-reduce-motion, .sf-reduce-flash')
      && !document.defaultView?.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
    // A travelling signal conveys activity without inventing a percentage.
    for (const side of ['left','right']) {
      const pulse = document.createElement('div');
      Object.assign(pulse.style, { position:'absolute', top:'49%', [side]:'2%', width:'7%', height:'2px', background:'#ffca68' });
      receiver.appendChild(pulse);
      pulse.animate?.([{ opacity:0 }, { opacity:1, offset:.27 }, { transform:`translateX(${side === 'left' ? '' : '-'}290%)`, opacity:0 }],
        { duration:1500, easing:'ease-in-out', iterations:6 });
    }
  }
  return receiver;
}

// One modal covers both outages, including a GPU loss during a worker restart. The native modal
// keeps the title and flight controls inert while the renderer and worker settle their own holds.
export function setRuntimeReconnecting(document, source, active) {
  if (!document?.body) return;
  let plate = document.getElementById(RECONNECT_ID);
  if (!plate && active) {
    plate = document.createElement('dialog');
    plate.id = RECONNECT_ID;
    plate.setAttribute('aria-label', 'Reconnecting the ship');
    Object.assign(plate.style, {
      position: 'fixed', inset: '0', margin: '0', width: '100%', height: '100%',
      maxWidth: 'none', maxHeight: 'none', boxSizing: 'border-box', border: '0',
      display: 'grid', placeItems: 'center', padding: '24px', textAlign: 'center',
      background: 'radial-gradient(ellipse at 50% 44%, #132533, #070d14 62%, #04080d)', color: '#fff2d9',
      alignContent: 'center', gap: 'clamp(8px, 3vh, 32px)',
      fontWeight: '700', fontSize: 'clamp(18px, 3vw, 32px)', lineHeight: 1.1,
      fontFamily: 'var(--dp-face-display, "Archivo", "SpaceFace Symbols", system-ui, sans-serif)',
    });
    const status = document.createElement('div');
    status.setAttribute('role', 'status');
    status.textContent = 'Reconnecting the ship';
    plate.appendChild(drawReceiver(document));
    plate.appendChild(status);
    plate.addEventListener('cancel', (event) => event.preventDefault());
    const blockKey = (event) => { event.preventDefault(); event.stopImmediatePropagation(); };
    document.defaultView?.addEventListener('keydown', blockKey, true);
    plate.addEventListener('close', () => document.defaultView?.removeEventListener('keydown', blockKey, true), { once: true });
    document.body.appendChild(plate);
    plate.showModal?.();
  }
  if (!plate) return;
  if (active) plate.setAttribute(`data-${source}`, '');
  else {
    plate.removeAttribute(`data-${source}`);
    if (!plate.hasAttribute('data-graphics') && !plate.hasAttribute('data-worker')) {
      plate.close?.();
      plate.remove();
    }
  }
}

// The one recovery pane owner, shared by both dead-end classes:
//  - a quarantined simulation step mid-flight (loop.js onSimulationFailure), and
//  - a boot-stage failure before any menu exists (main.js showBootError).
// SFQ-B228: boot failures were a raw stack in #boot-overlay — a cause, but no exit. The pane
// spec below is parameterized so the same alertdialog carries a named cause and a Retry verb
// for boot, while the flight-interrupted defaults stay byte-identical for the loop path.
const FLIGHT_FAILURE_DEFAULTS = Object.freeze({
  code: 'FLIGHT_INTERRUPTED',
  headline: 'Flight interrupted',
  fills: 'Unsaved progress may be lost.',
  detail: 'Restart from the main menu.',
  verbLabel: 'Restart to main menu',
});

/**
 * Name a boot-stage failure as a player-facing recovery spec. Model data and the opening
 * scenario each have a specific message. The renderer's exact context-creation error
 * identifies unavailable graphics. Other failures use the generic startup recovery.
 * These specs cannot touch stored saves: no save write happens before the main menu.
 * @returns {code,headline,fills,detail,verbLabel,message} — pass straight to show().
 */
export function describeBootFailure(err) {
  const raw = err && err.message != null ? String(err.message) : String(err || 'unknown boot failure');
  const firstLine = raw.split('\n', 1)[0].trim() || 'unknown boot failure';
  // Match the renderer's creation error, not unrelated shader/texture or context-loss faults.
  if (/^(?:THREE\.WebGLRenderer: )?Error creating WebGL context(?: with your selected attributes)?\.$/.test(firstLine)) {
    return {
      code: 'BOOT_GRAPHICS_UNAVAILABLE',
      headline: 'Graphics could not start',
      fills: 'This browser could not create a WebGL graphics context for SpaceFace.',
      detail: 'Your saved games are unaffected. Try again. If it keeps failing, restart your browser or try another WebGL-capable browser.',
      verbLabel: 'Try again',
      message: firstLine,
    };
  }
  if (/^model truth census\b/i.test(firstLine)) {
    return {
      code: 'BOOT_MODEL_DATA_UNAVAILABLE',
      headline: 'Model data could not load',
      fills: 'SpaceFace needs its ship and object measurements to start.',
      detail: 'Your saved games are unaffected. Try again. If it keeps failing, check the game files or connection.',
      verbLabel: 'Try again',
      message: firstLine,
    };
  }
  // R27: the page thread no longer runs the simulation and the only lane needs a worker over
  // SharedArrayBuffer plus WebGL2 to draw. A machine missing one of those cannot start at all;
  // name it plainly and point at the builds that can run. Nothing has loaded, so saves are safe.
  if (err && err.name === 'BootCapabilityError') {
    const blocking = Array.isArray(err.blocking) ? err.blocking : [];
    const reasons = [];
    if (blocking.includes('webgl2')) reasons.push('This browser has no WebGL2 graphics, which the game needs.');
    if (blocking.includes('cross-origin-isolation') || blocking.includes('shared-array-buffer')) {
      reasons.push('This browser is not giving the game the shared memory it needs.');
    }
    return {
      code: 'BOOT_CANNOT_START',
      headline: 'This machine cannot start SpaceFace',
      fills: reasons.join(' ') || 'This browser is missing something the game needs to start.',
      detail: 'Your saved games are unaffected. Try the SpaceFace desktop app or an up-to-date Chrome, Edge or Firefox.',
      verbLabel: 'Try again',
      hideVerb: true,
      message: firstLine,
      offerQuit: true,
    };
  }
  // A second browser tab booted while the first owns the save lock (src/runtime/tabLock.js).
  // Nothing has started and no save was touched. There is deliberately no Quit here: a browser
  // tab cannot quit itself, so Retry rechecks the lock — the owner tab may have closed — and the
  // presenter restarts into a fresh boot only once this page holds it.
  if (err && err.name === 'SecondTabError') {
    return {
      code: 'SECOND_TAB',
      headline: 'SpaceFace is already open',
      fills: 'SpaceFace is already open in another tab — close that one first.',
      detail: 'Your saved games are unaffected. Close the other tab, then try again.',
      verbLabel: 'Try again',
      message: firstLine,
      onActivate: typeof err.recheck === 'function' ? () => err.recheck() : undefined,
    };
  }
  // The simulation worker never became ready. The page thread never runs the simulation, so the one
  // recovery is a fresh start: Restart reloads and builds a new worker.
  if (/^sim worker took too long/i.test(firstLine)) {
    return {
      code: 'BOOT_SIM_WORKER_TIMEOUT',
      headline: 'The simulation is taking too long to start',
      fills: 'The background simulation has not answered in three minutes.',
      detail: 'Your saved games are unaffected. Restart to try again, or quit and relaunch SpaceFace.',
      verbLabel: 'Restart',
      message: firstLine,
      offerQuit: true,
    };
  }
  if (/^sim worker/i.test(firstLine)) {
    return {
      code: 'BOOT_SIM_WORKER_UNAVAILABLE',
      headline: 'The flight simulation could not start',
      fills: 'SpaceFace could not start its simulation in a background worker in this browser.',
      detail: 'Your saved games are unaffected. Try again. If it keeps failing, restart your browser.',
      verbLabel: 'Try again',
      message: firstLine,
      offerQuit: true,
    };
  }
  const name = (err && err.name) || '';
  const contractMissing = /scenario contract/i.test(raw);
  const fetchShaped = name === 'TimeoutError' || name === 'AbortError'
    || /failed to fetch|networkerror|load failed|err_|timed? ?out|abort/i.test(raw);
  if (contractMissing || fetchShaped) {
    return {
      code: contractMissing ? 'BOOT_SCENARIO_UNAVAILABLE' : 'BOOT_SERVICE_UNAVAILABLE',
      headline: 'The opening scenario could not be loaded',
      fills: 'SpaceFace could not read its scenario data — the file is missing or the network path failed.',
      detail: 'Your saved games are unaffected. Try again. If it keeps failing, check the game files or connection.',
      verbLabel: 'Try again',
      message: firstLine,
    };
  }
  return {
    code: 'BOOT_FAILED',
    headline: 'SpaceFace could not finish starting',
    fills: 'An error stopped startup before the main menu appeared.',
    detail: 'Your saved games are unaffected. Try again. Details are in the console.',
    verbLabel: 'Try again',
    message: firstLine,
  };
}

/**
 * `getDiagnosticsState` (optional) returns the live GameState for the "Copy details" report; it may
 * return null (a boot failure happens before the state exists). `copyText` (optional) replaces the
 * clipboard helper, so tests never touch a real clipboard.
 */
export function createRuntimeFailurePresenter({ document, host, onRestart, getDiagnosticsState, copyText } = {}) {
  const view = host || (document && document.defaultView) || globalThis;
  const restart = typeof onRestart === 'function'
    ? onRestart
    : () => view.location?.reload?.();
  const overlay = document && typeof document.getElementById === 'function'
    ? document.getElementById('boot-overlay')
    : null;
  let pane = null;
  let destroyed = false;
  let listening = false;
  let overlaySnapshot = null;
  let childSnapshots = null;
  let backgroundSnapshots = null;

  function stopEvent(event) {
    if (typeof event.stopImmediatePropagation === 'function') event.stopImmediatePropagation();
    else if (typeof event.stopPropagation === 'function') event.stopPropagation();
  }

  // A hidden control (the capability pane hides Retry where Quit can act) is not in the ring.
  function isHidden(node) {
    return !!node && typeof node.hasAttribute === 'function' && node.hasAttribute('hidden');
  }

  // The pane's tab ring: Retry, Copy details, and the report box once it is showing.
  function paneButtons() {
    const list = [];
    if (pane && pane.sfStateVerb && !isHidden(pane.sfStateVerb)) list.push(pane.sfStateVerb);
    if (pane && pane.sfCopyButton) list.push(pane.sfCopyButton);
    if (pane && pane.sfQuitButton) list.push(pane.sfQuitButton);
    return list;
  }

  function onKeydown(event) {
    if (!event) return;
    const key = event.key;
    const target = event.target;
    const buttons = paneButtons();
    const box = pane && pane.sfReportShown ? pane.sfReportBox : null;
    // Native activation on a pane button is allowed through (the default action runs); the event
    // itself still never reaches gameplay or save listeners.
    if (buttons.includes(target) && (key === 'Enter' || key === ' ' || key === 'Spacebar')) {
      stopEvent(event);
      return;
    }
    if (key === 'Tab') {
      event.preventDefault?.();
      const ring = box ? [...buttons, box] : buttons;
      if (ring.length) {
        const at = ring.indexOf(target);
        const step = event.shiftKey ? -1 : 1;
        const next = at < 0 ? (step > 0 ? 0 : ring.length - 1) : (at + step + ring.length) % ring.length;
        ring[next].focus?.();
      }
      stopEvent(event);
      return;
    }
    // The read-only report box keeps caret moves, select-all and copy so the text can be taken by hand.
    if (box && target === box
      && (REPORT_BOX_KEYS.has(key) || ((event.ctrlKey || event.metaKey) && /^[acAC]$/.test(key || '')))) {
      stopEvent(event);
      return;
    }
    event.preventDefault?.();
    stopEvent(event);
  }

  // "Copy details": a second control beside Retry that puts the diagnostics report + the failure's
  // code and wording on the clipboard, and answers in words. If the clipboard refuses, the report
  // appears in a read-only box so it can still be selected by hand.
  function mountCopyControls(node, failureRecord, copyLabel = 'Copy details') {
    const verb = node.sfStateVerb;
    const body = verb && verb.parentNode;
    if (!body || typeof document.createElement !== 'function') return;
    const copyBtn = document.createElement('button');
    copyBtn.className = 'sf-state__verb sf-state__verb--quiet';
    copyBtn.setAttribute('type', 'button');
    copyBtn.setAttribute('data-sf-verb', 'copy-details');
    const label = document.createElement('span');
    label.textContent = copyLabel;
    copyBtn.appendChild(label);
    const status = document.createElement('p');
    status.className = 'sf-state__copy-status';
    status.setAttribute('role', 'status');
    status.setAttribute('aria-live', 'polite');
    const box = document.createElement('textarea');
    box.className = 'sf-state__report';
    box.setAttribute('readonly', '');
    box.readOnly = true;
    box.setAttribute('rows', '8');
    box.setAttribute('spellcheck', 'false');
    box.setAttribute('aria-label', 'Diagnostic details to copy');
    box.setAttribute('hidden', '');
    // Retry and Copy sit in one row; hosts that cannot re-parent (stub DOMs) just stack them.
    if (typeof body.removeChild === 'function') {
      const row = document.createElement('div');
      row.className = 'sf-state__actions';
      body.removeChild(verb);
      row.appendChild(verb);
      row.appendChild(copyBtn);
      body.appendChild(row);
    } else {
      body.appendChild(copyBtn);
    }
    body.appendChild(status);
    body.appendChild(box);
    node.sfCopyButton = copyBtn;
    node.sfReportBox = box;
    node.sfReportShown = false;

    let copying = false;
    copyBtn.addEventListener('click', () => {
      if (copying || destroyed || pane !== node) return;
      copying = true;
      let text;
      try {
        text = buildDiagnosticsReport(typeof getDiagnosticsState === 'function' ? getDiagnosticsState() : null,
          { failure: failureRecord, document });
      } catch (_) {
        text = 'SpaceFace diagnostics\nFailure code: ' + failureRecord.code;
      }
      status.textContent = '';
      const finish = (ok) => {
        copying = false;
        if (destroyed || pane !== node) return;
        if (ok) {
          status.textContent = COPIED_TEXT;
          return;
        }
        status.textContent = COPY_FAILED_TEXT;
        box.value = text;
        box.removeAttribute?.('hidden');
        node.sfReportShown = true;
        // Focus without the browser's jump (it would scroll the headline off a short screen), then
        // bring the box into view by the least amount. select() leaves it scrolled to its end.
        box.focus?.({ preventScroll: true });
        box.select?.();
        box.scrollTop = 0;
        box.scrollIntoView?.({ block: 'nearest' });
      };
      let attempt;
      try {
        attempt = Promise.resolve((typeof copyText === 'function' ? copyText : copyTextToClipboard)(text,
          { navigator: view && view.navigator, document }));
      } catch (_) {
        attempt = Promise.resolve(false);
      }
      attempt.then((ok) => finish(ok === true), () => finish(false));
    });
  }

  function show(failure) {
    if (destroyed || !overlay) return false;
    if (pane) return true;
    setRuntimeReconnecting(document, 'graphics', false);
    setRuntimeReconnecting(document, 'worker', false);

    overlaySnapshot = {
      hadHidden: overlay.classList.contains('hidden'),
      display: overlay.style ? (overlay.style.display || '') : '',
      ariaBusy: overlay.getAttribute('aria-busy'),
    };
    childSnapshots = [];
    for (const child of Array.from(overlay.children || [])) {
      childSnapshots.push({ node: child, display: child.style ? (child.style.display || '') : '' });
      if (child.style) child.style.display = 'none';
    }
    backgroundSnapshots = [];
    for (const id of BACKGROUND_IDS) {
      const node = document.getElementById(id);
      if (!node || node === overlay || (overlay.contains && overlay.contains(node))) continue;
      backgroundSnapshots.push({
        node,
        inert: node.hasAttribute?.('inert') === true,
        ariaHidden: node.getAttribute ? node.getAttribute('aria-hidden') : null,
      });
      node.setAttribute?.('inert', '');
      node.setAttribute?.('aria-hidden', 'true');
    }

    overlay.classList.remove('hidden');
    if (overlay.style) overlay.style.display = 'flex';
    overlay.setAttribute('aria-busy', 'false');

    const spec = failure && typeof failure === 'object' ? failure : {};
    // A spec may recheck its own dead end before restarting (second tab: the owner may have
    // closed). Its onActivate resolves true only when the way is clear; the presenter then
    // restarts into a fresh boot, which re-attempts whatever failed. Any other result — or a
    // refusal — stays on the pane, and a second click while a recheck is in flight is ignored.
    let rechecking = false;
    const verbActivate = typeof spec.onActivate === 'function'
      ? (event) => {
          if (rechecking || destroyed) return;
          rechecking = true;
          let outcome;
          try { outcome = spec.onActivate(event); } catch (_) { rechecking = false; return; }
          Promise.resolve(outcome).then((clear) => {
            rechecking = false;
            if (clear === true && !destroyed && pane) restart();
          }, () => { rechecking = false; });
        }
      : restart;
    pane = dataState('error', {
      code: spec.code || FLIGHT_FAILURE_DEFAULTS.code,
      headline: spec.headline || FLIGHT_FAILURE_DEFAULTS.headline,
      fills: spec.fills || FLIGHT_FAILURE_DEFAULTS.fills,
      detail: spec.detail || FLIGHT_FAILURE_DEFAULTS.detail,
      verb: {
        label: spec.verbLabel || FLIGHT_FAILURE_DEFAULTS.verbLabel,
        onActivate: verbActivate,
      },
    });
    pane.classList.add('boot-error');
    pane.classList.add('sf-launch-failed');
    mountCopyControls(pane, {
      code: spec.code || FLIGHT_FAILURE_DEFAULTS.code,
      headline: spec.headline || FLIGHT_FAILURE_DEFAULTS.headline,
      fills: spec.fills || FLIGHT_FAILURE_DEFAULTS.fills,
      detail: spec.detail || FLIGHT_FAILURE_DEFAULTS.detail,
      message: spec.message,
      site: spec.site,
      tick: spec.tick,
      simTime: spec.simTime,
    }, spec.copyLabel);
    // A dead worker leaves nothing to retry into on some machines: the desktop shell also offers Quit.
    const quitOffered = spec.offerQuit === true && canQuit();
    if (quitOffered) {
      const quitBtn = document.createElement('button');
      quitBtn.className = 'sf-state__verb sf-state__verb--quiet';
      quitBtn.setAttribute('type', 'button');
      quitBtn.setAttribute('data-sf-verb', 'quit');
      const quitLabel = document.createElement('span');
      quitLabel.textContent = 'Quit';
      quitBtn.appendChild(quitLabel);
      quitBtn.addEventListener('click', () => { try { requestQuit(); } catch (_) { /* shell owns it */ } });
      const actions = pane.querySelector('.sf-state__actions');
      (actions || pane.sfStateVerb?.parentNode)?.appendChild(quitBtn);
      pane.sfQuitButton = quitBtn;
    }
    // A capability dead end has nothing to retry into: where the shell can quit, Quit is the one
    // exit and Retry is hidden (still mounted — the tab ring reads it). A browser tab cannot quit,
    // so Retry stays visible there and the pane never has zero actions.
    if (spec.hideVerb === true && quitOffered && pane.sfStateVerb) {
      pane.sfStateVerb.setAttribute('hidden', '');
      pane.sfStateVerb.setAttribute('tabindex', '-1');
    }
    pane.setAttribute('role', 'alertdialog');
    pane.setAttribute('aria-modal', 'true');
    const head = pane.querySelector('.sf-state__head');
    const detail = pane.querySelector('.sf-state__detail');
    if (head) {
      head.id = 'runtime-failure-headline';
      pane.setAttribute('aria-labelledby', head.id);
    }
    if (detail) {
      detail.id = 'runtime-failure-detail';
      pane.setAttribute('aria-describedby', detail.id);
    }
    if (failure && failure.message != null) {
      pane.setAttribute('data-failure-message', String(failure.message));
    }
    overlay.appendChild(pane);
    // Resolve the build hash now so the Copy click never waits on it.
    try { primeDiagnosticsReport(); } catch (_) { /* the report falls back to the bundled version */ }

    if (view && typeof view.addEventListener === 'function') {
      view.addEventListener('keydown', onKeydown, true);
      listening = true;
    }
    if (isHidden(pane.sfStateVerb)) pane.sfQuitButton?.focus?.();
    else pane.sfStateVerb?.focus?.();
    return true;
  }

  function destroy() {
    if (destroyed) return;
    destroyed = true;
    if (listening && view && typeof view.removeEventListener === 'function') {
      view.removeEventListener('keydown', onKeydown, true);
      listening = false;
    }
    if (pane) {
      pane.parentNode?.removeChild(pane);
      pane = null;
    }
    if (backgroundSnapshots) {
      for (const snap of backgroundSnapshots) {
        if (!snap.inert) snap.node.removeAttribute?.('inert');
        if (snap.ariaHidden === null) snap.node.removeAttribute?.('aria-hidden');
        else snap.node.setAttribute?.('aria-hidden', snap.ariaHidden);
      }
      backgroundSnapshots = null;
    }
    if (childSnapshots) {
      for (const snap of childSnapshots) {
        if (snap.node.style) snap.node.style.display = snap.display;
      }
      childSnapshots = null;
    }
    if (overlaySnapshot && overlay) {
      if (overlay.style) overlay.style.display = overlaySnapshot.display;
      if (overlaySnapshot.hadHidden) overlay.classList.add('hidden');
      else overlay.classList.remove('hidden');
      if (overlaySnapshot.ariaBusy === null) overlay.removeAttribute('aria-busy');
      else overlay.setAttribute('aria-busy', overlaySnapshot.ariaBusy);
      overlaySnapshot = null;
    }
  }

  return {
    show,
    destroy,
    setReconnecting(source, active) { setRuntimeReconnecting(document, source, active); },
  };
}
