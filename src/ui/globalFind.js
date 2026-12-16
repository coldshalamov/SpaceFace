// globalFind.js — PQ-183.02 "one key finds anything". A thin find palette that opens on `/`
// (BINDINGS.find), searches every entity class through entityResolver.searchEntities, and lets
// the results be DOORS: each row carries data-entity, so the same delegated handler that opens
// every other link opens the found thing's dossier. Find owns no second entity browser.
//
// TWO MOUNT CASES, one rule — the palette always lives inside #screens so the delegate reaches
// its rows:
//
//   • A screen is up: palette mounts INSIDE the active screen root. Picked results open the
//     dossier on that screen, the palette waits behind the drawer, Esc unwinds in order
//     (drawer first — entityLinks' capture handler — then the palette).
//   • Flight (no screen): the palette carries .screen + aria-modal itself, because the drawer's
//     activeScreenRoot() lookup needs a .screen host. The dossier then mounts INSIDE the palette.
//
// Keyboard contract: type to search, ↑/↓ moves the row, Enter opens the dossier, Esc closes.
// While the input has focus the global key router already ignores letter keys (textEntry); the
// palette's own Esc stops propagation so one keypress never also opens Pause.
//
// ONE PANE, not three loose parts: field, results and hint sit in a single .sf-find__pane
// (chrome: orrery/popupsLayouts.js) so the palette reads as one instrument — the shared sheet's
// per-slab glass and the floating hint were two unrelated boxes and a stray caption.

import { searchEntities, findRowOpens } from './entityResolver.js';
import { ensurePopupsLayout } from './orrery/popupsLayouts.js';
import { trapOverlayTab } from './overlayFocusTrap.js';
import { getPromptDevice } from './bindings.js';

const MAX_ROWS = 12;

function el(tag, className, opts = {}) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (opts.text != null) node.textContent = opts.text;
  if (opts.attrs) for (const k in opts.attrs) node.setAttribute(k, opts.attrs[k]);
  return node;
}

export function createGlobalFind(ctx) {
  ensurePopupsLayout();
  const state = ctx && ctx.state;
  const bus = ctx && ctx.bus;
  const screensRoot = typeof document !== 'undefined' ? document.getElementById('screens') : null;
  if (!screensRoot) return { open() {}, close() {}, isOpen: () => false, destroy() {} };

  let panel = null;
  let pane = null;         // .sf-find__pane — the one glass the field, results and hint share
  let input = null;
  let listEl = null;
  let opener = null;
  let rows = [];
  const covered = [];
  let padKeys = null;
  let dossierOnly = false;
  let selIdx = 0;
  let destroyed = false;

  // Same query entityLinks' activeScreenRoot runs: the visible/modal screen, else none.
  function activeScreenRoot() {
    return screensRoot.querySelector('.screen[aria-modal="true"]')
      || screensRoot.querySelector('.screen.sf-screen--visible');
  }

  function selectRow(index) {
    const old = listEl.children[selIdx];
    old.classList.remove('sf-find__row--sel');
    old.setAttribute('aria-selected', 'false');
    selIdx = index;
    const next = listEl.children[index];
    next.classList.add('sf-find__row--sel');
    next.setAttribute('aria-selected', 'true');
    input.setAttribute('aria-activedescendant', next.id);
    next.scrollIntoView({ block: 'nearest' });
  }

  function paintRows() {
    if (!listEl) return;
    listEl.textContent = '';
    if (!rows.length) {
      input.removeAttribute('aria-activedescendant');
      const q = input && input.value.trim();
      if (q) listEl.appendChild(el('div', 'sf-find__empty k-t-fine', { text: 'Nothing by that name — yet.' }));
      return;
    }
    rows.forEach((row, i) => {
      // A row is a door only while it still opens. A contract can complete or a captain can leave
      // between render and a POINTER click, which bypasses `activateSelected`; a stale row keeps
      // its text but loses the data-entity hook, so the delegate has nothing dead to open.
      const opens = findRowOpens(state, row.ref);
      // No kit row class on purpose: the palette is a guest inside the station's screen, and a
      // .k-row there takes the station's own row styling (orrery/menuSlip.js).
      const btn = el('button', 'sf-find__row' + (i === selIdx ? ' sf-find__row--sel' : ''), {
        attrs: {
          type: 'button',
          role: 'option',
          id: 'sf-find-option-' + i,
          ...(!opens ? { disabled: '' } : {}),
          ...(opens ? { 'data-entity': row.ref } : {}),
          'aria-selected': i === selIdx ? 'true' : 'false',
        },
      });
      btn.appendChild(el('span', 'sf-find__kind', { text: row.type }));
      btn.appendChild(el('span', 'sf-find__name', { text: row.label }));
      if (row.detail) btn.appendChild(el('span', 'sf-find__detail', { text: row.detail }));
      btn.addEventListener('focus', () => selectRow(i));
      // The same delegated data-entity activation handles every device.
      listEl.appendChild(btn);
    });
    input.setAttribute('aria-activedescendant', 'sf-find-option-' + selIdx);
  }

  function refresh() {
    const q = input ? input.value.trim() : '';
    rows = q ? searchEntities(state, q, { limit: MAX_ROWS }) : [];
    selIdx = 0;
    paintRows();
  }

  // The pad has no text entry of its own. Keep one query and result list for
  // every device, and only mount character keys when a pad uses the field.
  function showPadKeys() {
    if (!padKeys) {
      padKeys = el('div', 'sf-find__letters', { attrs: { role: 'group', 'aria-label': 'Type a search' } });
      for (const key of [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789', 'Space', 'Delete']) {
        const button = el('button', 'sf-find__letter', { text: key, attrs: { type: 'button' } });
        button.addEventListener('click', () => {
          input.value = key === 'Delete' ? input.value.slice(0, -1)
            : input.value + (key === 'Space' ? ' ' : key);
          refresh();
        });
        padKeys.appendChild(button);
      }
      pane.insertBefore(padKeys, listEl);
      pane.querySelector('.sf-find__hint').textContent = 'Move down to results · Select a name to open its dossier';
    }
    padKeys.firstElementChild.focus();
  }

  // A contact details link in flight needs the same temporary #screens host
  // as a search result. Skip the search UI and return straight to the link.
  function openDossier(ref, link) {
    if (destroyed || panel || !ctx.entityLinks) return false;
    if (activeScreenRoot()) return ctx.entityLinks.open(ref, link);
    dossierOnly = true;
    mountHost('Contact details');
    if (ctx.entityLinks.open(ref, link)) return true;
    close();
    return false;
  }

  function mountHost(label) {
    const host = activeScreenRoot();
    opener = document.activeElement;
    const bare = !host;
    panel = el('div', 'sf-find' + (bare ? ' screen sf-find--host' : ''), {
      attrs: { role: 'dialog', 'aria-label': label, 'aria-modal': 'true' },
    });
    if (host) {
      for (const child of host.children) {
        if (child.inert) continue;
        child.inert = true;
        covered.push(child);
      }
    }
    (host || screensRoot).appendChild(panel);
    if (bare) {
      // screenManager parks #screens at display:none + inert whenever the stack is empty, so a
      // bare palette mounted there would lay out but never paint — lift the lid while it's up
      // and put it back on close (close() restores only when still no stack screen).
      screensRoot.style.display = 'flex';
      screensRoot.inert = false;
      screensRoot.removeAttribute('aria-hidden');
    }
  }

  function open() {
    if (destroyed) return;
    if (panel) { input?.focus(); return; }
    mountHost('Find');
    input = el('input', 'sf-find__input', {
      attrs: {
        type: 'text', role: 'combobox', 'aria-expanded': 'true',
        'aria-controls': 'sf-find-results', 'aria-autocomplete': 'list',
        'aria-label': 'Find anything',
        placeholder: 'Find — a power, a price, a port, a name…',
        autocomplete: 'off',
        spellcheck: 'false',
        'data-sf-text': '',
      },
    });
    listEl = el('div', 'sf-find__results', { attrs: { id: 'sf-find-results', role: 'listbox', 'aria-label': 'Find results' } });
    const hint = el('div', 'sf-find__hint');
    for (const [key, does] of [['↑↓', 'pick'], ['Enter', 'opens the dossier'], ['Esc', 'closes']]) {
      hint.append(el('kbd', 'sf-find__kbd', { text: key }), el('span', '', { text: does }));
    }
    pane = el('div', 'sf-find__pane');
    const field = el('div', 'sf-find__field');
    const dismiss = el('button', 'sf-find__dismiss', { attrs: { type: 'button', 'aria-label': 'Close find' } });
    dismiss.addEventListener('click', close);
    field.append(input, dismiss);
    pane.append(field, listEl, hint);
    panel.appendChild(pane);
    input.addEventListener('input', refresh);
    input.addEventListener('click', () => {
      if (getPromptDevice() === 'gamepad') showPadKeys();
    });
    // Panel-level keys; Esc and Enter stop here so they never double-fire the screen behind.
    panel.addEventListener('keydown', onKey);
    // Click on the dimmed surround (not the field, not a row) dismisses — same muscle as Esc.
    panel.addEventListener('pointerdown', (ev) => {
      if (ev.target === panel) { ev.preventDefault(); close(); }
    });
    refresh();
    if (getPromptDevice() === 'gamepad') { showPadKeys(); return; }
    try { input.focus({ preventScroll: true }); } catch (_) { try { input.focus(); } catch (__) {} }
  }

  function activateSelected() {
    const row = rows[selIdx];
    if (!row || !listEl) return;
    // Re-check at the door: a contract can complete between render and Enter, and a dead door is
    // the one thing this palette is not allowed to have.
    if (!findRowOpens(state, row.ref)) { refresh(); return; }
    // Match the stored reference as data, never as CSS selector syntax.
    const btn = [...listEl.querySelectorAll('[data-entity]')]
      .find(node => node.getAttribute('data-entity') === row.ref);
    if (btn) btn.click(); // the delegate opens the dossier — one path, no second opener.
  }

  function onKey(ev) {
    // The flight-hosted drawer is a child of the palette. Its controls own their Enter and Tab.
    if (pane.inert || !pane.contains(ev.target)) return;
    // Keep the host's hotkeys and Tab ladder out of this dialog.
    ev.stopPropagation();
    if (ev.key === 'Tab') {
      trapOverlayTab(pane, ev);
      return;
    }
    if (ev.key === 'Escape') {
      ev.preventDefault();
      close();
      return;
    }
    if (!rows.length || ev.target !== input) return;
    if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') {
      ev.preventDefault();
      selectRow((selIdx + (ev.key === 'ArrowDown' ? 1 : -1) + rows.length) % rows.length);
      return;
    }
    if (ev.key === 'Enter') {
      ev.preventDefault();
      activateSelected();
    }
  }

  function close() {
    if (!panel) return;
    const p = panel;
    const restore = p.contains(document.activeElement) ? opener : null;
    opener = null;
    panel = null;
    padKeys = null;
    dossierOnly = false;
    for (const child of covered.splice(0)) child.inert = false;
    input = null;
    listEl = null;
    rows = [];
    selIdx = 0;
    p.removeEventListener('keydown', onKey);
    pane = null;                                     // the pane dies with its panel
    const wasBareHost = p.classList.contains('sf-find--host');
    if (p.parentNode) p.parentNode.removeChild(p);
    if (wasBareHost) {
      if (!activeScreenRoot()) {
        screensRoot.style.display = 'none';
        screensRoot.inert = true;
        screensRoot.setAttribute('aria-hidden', 'true');
      }
    }
    if (restore?.isConnected && !restore.closest('[inert]')) restore.focus?.({ preventScroll: true });
  }

  const off = bus && bus.on ? bus.on('ui:globalFind', () => open()) : null;
  // A dossier opened from a row (or anywhere) paints under this palette's z 4500 scrim; while it
  // is up the palette steps back so the drawer reads in front — "the palette waits behind the
  // drawer". entityLinks announces it (ui:entityDrawer); the class carries the recede look.
  // A route replaces the picker. Leaving a bare flight picker up would
  // keep intercepting the controls of the newly opened screen.
  const offRoute = bus?.on?.('ui:entityRoute', () => {
    if (panel?.classList.contains('sf-find--recede')) close();
  });
  const offDrawer = bus && bus.on ? bus.on('ui:entityDrawer', (ev) => {
    if (!panel) return;
    const open = !!ev?.open;
    if (!open && dossierOnly) { close(); return; }
    if (pane) pane.inert = open;
    panel.classList.toggle('sf-find--recede', open);
  }) : null;

  return {
    open,
    openDossier,
    close,
    isOpen: () => !!panel,
    get padDialog() { return pane; },
    // Test seam: pure search over live state, same as the palette's own query path.
    search: (q, opts) => searchEntities(state, q, opts),
    destroy() {
      destroyed = true;
      close();
      if (typeof off === 'function') off();
      if (typeof offDrawer === 'function') offDrawer();
      if (typeof offRoute === 'function') offRoute();
    },
  };
}
