// entityLinks.js — J5 "Everything is a link", the delivery half (build_map §11.12).
//
// ONE delegated handler turns every `[data-entity="<type>:<id>"]` in any screen into a door, opening
// that entity's dossier in a tier-3 DRAWER. entityResolver.js owns what a dossier SAYS; this owns
// where it appears, how it is dismissed, and where focus goes.
//
// THREE PLACEMENT FACTS THAT ARE NOT NEGOTIABLE HERE, each a real trap in this codebase:
//
//  1. The listener goes on `#screens`, NEVER on `document`. screenManager binds
//     `shieldModalPointerEvent` to #screens in the BUBBLE phase and calls stopPropagation() whenever
//     a modal is open, so a document-level delegate would never fire. Same node is fine — it is
//     stopPropagation, not stopImmediatePropagation, and same-node listeners still run.
//
//  2. The drawer mounts INSIDE the active screen's root. screenManager's Tab trap cycles focus only
//     within `rec.el` and tests `!rec.el.contains(active)`; a drawer parented to <body> gets yanked
//     back into the screen behind it on every Tab, and `screensRoot.inert` would not cover it either.
//     Mounted inside, it inherits the trap, `inert`, `aria-hidden` and display:none for free.
//
//  3. It is positioned ABSOLUTE, not fixed. `.screen` carries `transform: translateY(0)` for its
//     enter/exit transition, and ANY transform value other than `none` makes that element the
//     containing block for `position: fixed` descendants. #screens flex-centres its children, so a
//     screen root can be content-sized — a "fixed" drawer would then anchor to a small box rather
//     than the viewport. The layer therefore stretches its host (`.sf-drawerhost`) while open, and
//     that class is removed on close so no screen is left relaid-out.
//
// Desktop dossiers sit beside their host. The narrow-screen sheet and a dossier opened above Find
// own focus while they obscure the original controls. Following a link replaces the same sheet. An unknown ref does NOTHING — the causeLedger discipline, so a stale tag is inert rather
// than a door into an empty room.

import { resolveEntity } from './entityResolver.js';
import { pinKindForRef, isWatched, toggleWatchPin, watchlistPins } from './watchlist.js';
import { ensurePopupsLayout } from './orrery/popupsLayouts.js';
import { requestUiFrame } from './uiFrameClock.js';
import { openGalaxyMap, MAP_FOCUS } from './mapAuthority.js';
import { STATION_SECTOR_BY_ID } from '../data/sectors.js';

const MAX_BACK = 12;   // capped: the trail is a convenience, not a history feature (J6 owns history)

// A dossier `route` names a SCREEN, not a module. Routes resolve against what is actually
// registered, and a verb whose screen is not registered is not rendered at all — an inert button is
// the exact "correct-but-does-nothing" failure J3 exists to remove.
const ROUTE_SCREENS = { chart: 'galaxyMap', ship: 'ship' };
const ROUTE_VERBS = { chart: 'Open on the Chart', ship: 'Open in the Ship' };
const ROUTE_FOCUS_VERBS = { chart: 'Focus on the Chart', ship: 'Focus in the Ship' };

// Group headings for the link stage. Naming the KIND of thing is what turns a run of underlined
// words into navigation — the player knows what door they are opening before they open it.
const GROUP_LABELS = {
  faction: 'Powers', sector: 'Places', station: 'Docks', commodity: 'Goods',
  hull: 'Hulls', module: 'Modules', captain: 'People', contract: 'Contracts',
};

// Translate a dossier route's focus (`sector:<id>` / `station:<id>`, as entityResolver writes
// it) into the map authority's named-place intent — the same same-sector/off-sector call the
// Mission Log handoff makes: here → LOCAL on the station (SYSTEM for the sector itself, so the
// frame is the sector, not the ship), elsewhere → GALAXY centred on that sector's node. A focus
// with no place (a commodity) carries no target and the chart's plain-open objective framing
// applies, exactly as a bare M/N open does.
function chartIntentForRoute(state, route) {
  const focusStr = route && typeof route.focus === 'string' ? route.focus : '';
  const colon = focusStr.indexOf(':');
  const kind = colon > 0 ? focusStr.slice(0, colon) : '';
  const id = colon > 0 ? focusStr.slice(colon + 1) : '';
  const currentSectorId = (state && state.world && state.world.currentSectorId) || null;
  if (kind === 'sector' && id) {
    const here = currentSectorId && id === currentSectorId;
    return {
      focus: here ? MAP_FOCUS.SYSTEM : MAP_FOCUS.GALAXY,
      sectorId: id,
      source: 'entityLinks',
    };
  }
  if (kind === 'station' && id) {
    const sector = STATION_SECTOR_BY_ID.get(id);
    const sectorId = (sector && sector.id) || null;
    const here = sectorId && currentSectorId && sectorId === currentSectorId;
    return {
      focus: here ? MAP_FOCUS.LOCAL : MAP_FOCUS.GALAXY,
      stationId: id,
      sectorId,
      source: 'entityLinks',
    };
  }
  return { focus: MAP_FOCUS.SYSTEM, source: 'entityLinks' };
}

function el(tag, className, opts = {}) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (opts.text != null) node.textContent = opts.text;
  if (opts.attrs) for (const k in opts.attrs) node.setAttribute(k, opts.attrs[k]);
  if (opts.children) for (const c of opts.children) if (c) node.appendChild(c);
  return node;
}

const CLOSE_GLYPH = '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" '
  + 'stroke-width="1.8" stroke-linecap="round"><path d="M6.5 6.5l11 11M17.5 6.5l-11 11"/></svg>';

export function createEntityLinks(ctx) {
  ensurePopupsLayout(); // the sheet's content-hug, rung chevrons and disabled-verb look (orrery/popupsLayouts.js)
  const state = ctx && ctx.state;
  const bus = ctx && ctx.bus;
  const screenManager = ctx && ctx.screenManager;
  const screensRoot = typeof document !== 'undefined' ? document.getElementById('screens') : null;
  if (!screensRoot) return { open() {}, close() {}, isOpen: () => false, destroy() {} };

  let layer = null;        // .sf-drawerlayer, parented to the ACTIVE screen root
  let host = null;         // the screen root currently carrying .sf-drawerhost
  let opener = null;       // element that opened the drawer, for focus restore
  const back = [];         // ref trail within one drawer session
  let destroyed = false;
  const compact = typeof window !== 'undefined' ? window.matchMedia?.('(max-width: 640px)') : null;
  const covered = new Set();

  function uncoverHost() {
    for (const sibling of covered) sibling.inert = false;
    covered.clear();
  }

  function syncModality() {
    const drawer = layer?.firstElementChild;
    if (!drawer) return;
    const modal = compact?.matches || host.matches('.sf-find--host') || !!host.querySelector('.sf-find');
    drawer.setAttribute('role', modal ? 'dialog' : 'region');
    if (!modal) {
      drawer.removeAttribute('aria-modal');
      uncoverHost();
      return;
    }
    drawer.setAttribute('aria-modal', 'true');
    for (const sibling of host.children) {
      if (sibling === layer || sibling.inert) continue;
      covered.add(sibling);
      sibling.inert = true;
    }
    if (!drawer.contains(document.activeElement)) drawer.focus({ preventScroll: true });
  }

  /** The screen that owns the stack right now. screenManager marks it aria-modal; reading the DOM
   *  keeps this decoupled from the manager's internals. */
  function activeScreenRoot() {
    return screensRoot.querySelector('.screen[aria-modal="true"]')
      || screensRoot.querySelector('.screen.sf-screen--visible');
  }

  function ensureLayer() {
    const root = activeScreenRoot();
    if (!root) return null;
    if (layer && host === root) return layer;
    teardownLayer();
    host = root;
    host.classList.add('sf-drawerhost');
    layer = el('div', 'sf-drawerlayer');
    host.appendChild(layer);
    return layer;
  }

  function teardownLayer() {
    uncoverHost();
    if (layer && layer.parentNode) layer.parentNode.removeChild(layer);
    if (host) host.classList.remove('sf-drawerhost');
    layer = null;
    host = null;
  }

  function renderDossier(d) {
    const kids = [];

    // CREST-equivalent: what this is, then its name.
    const headId = 'sf-entity-head';
    const crest = el('div', 'sf-drawer__crest', {
      children: [
        el('span', 'sf-drawer__kicker', { text: d.kicker }),
        el('h2', 'sf-drawer__title', { text: d.label, attrs: { id: headId, 'data-sf-text': '' } }),
      ],
    });
    // NOTE: a dossier's `accent` is deliberately NOT painted onto the crest rail. The 14 faction
    // hexes are lore colours, not roles, and several collide with the grammar's meaning-only
    // palette — faction_free #4ECBE0 is the banned cyan, faction_vael #2FCFA0 reads as `--sf-you`
    // ("a gain") for a hostile power, faction_reach #D8334A reads as `--sf-foe` even when you are
    // allied, faction_archive #3A2A5A vanishes on `--sf-surface`, and faction_fulfillment #F0F0E8
    // out-luminates the title. The structural rail must mean ONE thing on every dossier or it
    // cannot be learned (grammar §1, §4).
    kids.push(crest);

    // Tier 1 — the facts you need to decide.
    if (d.facts.length) {
      const deck = el('div', 'sf-drawer__facts');
      for (const f of d.facts) {
        // `num` renders a figure in the DATA face with tabular numerals. The Chart directly behind
        // this drawer already sets its numbers in mono; matching it is most of what stops the
        // drawer reading as a web panel bolted onto a game. Per-fact rather than on .sf-tile__v
        // wholesale, because that selector also carries prose values (Patrolled, lawful, Concord).
        deck.appendChild(el('div', 'sf-tile sf-tile--' + (f.tone || 'calm') + (f.num ? ' sf-tile--data' : ''), {
          children: [
            el('span', 'sf-tile__k', { text: f.k }),
            el('span', 'sf-tile__v', { text: String(f.v), attrs: { 'data-sf-text': '' } }),
          ],
        }));
      }
      kids.push(deck);
    }

    // Tier 2 — engineering readings behind a disclosure. A dossier can carry them without making
    // the decision deck a spec sheet; the same fact row styling is reused inside the fold.
    if (Array.isArray(d.details) && d.details.length) {
      const deck = el('div', 'sf-drawer__facts');
      for (const f of d.details) {
        deck.appendChild(el('div', 'sf-tile sf-tile--' + (f.tone || 'calm') + (f.num ? ' sf-tile--data' : ''), {
          children: [
            el('span', 'sf-tile__k', { text: f.k }),
            el('span', 'sf-tile__v', { text: String(f.v), attrs: { 'data-sf-text': '' } }),
          ],
        }));
      }
      kids.push(el('details', 'sf-drawer__details', {
        children: [
          el('summary', 'sf-drawer__details-summary', { text: 'Details' }),
          deck,
        ],
      }));
    }

    // Tier 3 — the record.
    for (const line of d.lines) {
      kids.push(el('div', 'sf-deck', {
        children: [
          el('div', 'sf-deck__label', { text: line.label }),
          el('p', 'sf-drawer__prose' + (line.tone === 'foe' ? ' sf-drawer__prose--foe' : ''), {
            text: line.text, attrs: { 'data-sf-text': '' },
          }),
        ],
      }));
    }

    // The graph — and the drawer's STAGE. A CREST and an APRON with nothing between them is why
    // this failed the silhouette test and read as a void; the graph is the centerpiece, so it is
    // built as one: GROUPED BY TYPE, one full-width row each, hairline separated. Ungrouped it was
    // a wrapped paragraph of underlined words mixing factions, stations and sectors, where the
    // player could not tell what kind of thing they were about to open.
    if (d.links.length) {
      const seen = new Set();
      const byType = new Map();
      for (const l of d.links) {
        if (seen.has(l.ref) || l.ref === d.ref) continue;
        seen.add(l.ref);
        const type = String(l.ref).slice(0, String(l.ref).indexOf(':')) || 'other';
        if (!byType.has(type)) byType.set(type, []);
        byType.get(type).push(l);
      }
      if (byType.size) {
        const stage = el('div', 'sf-drawer__stage');
        for (const [type, list] of byType) {
          const rows = el('div', 'sf-drawer__links');
          for (const l of list) {
            rows.appendChild(el('button', 'sf-entity-link sf-entity-link--row', {
              text: l.label,
              attrs: { type: 'button', role: 'link', 'data-entity': l.ref, 'data-sf-text': '' },
            }));
          }
          stage.appendChild(el('div', 'sf-deck', {
            children: [el('div', 'sf-deck__label', { text: GROUP_LABELS[type] || type }), rows],
          }));
        }
        kids.push(stage);
      }
    }

    // The APRON always holds at least one verb (grammar §6). Back is a verb; the route is the real
    // one, and it renders only when its screen is actually registered.
    const verbs = [];
    const routeScreen = d.route && ROUTE_SCREENS[d.route.screen];
    if (routeScreen && screenManager && screenManager.hasScreen && screenManager.hasScreen(routeScreen)) {
      // Label honestly: "Open on the Chart" while already on the Chart is a lie about what will
      // happen. Standing on the target screen, the verb FOCUSES rather than opens.
      const onTarget = screenManager.top && screenManager.top() === routeScreen;
      const label = onTarget
        ? (ROUTE_FOCUS_VERBS[d.route.screen] || 'Focus')
        : (ROUTE_VERBS[d.route.screen] || 'Open');
      const btn = el('button', 'sf-drawer__verb', { text: label, attrs: { type: 'button' } });
      btn.addEventListener('click', () => {
        // The emit stays: routeFollower consumes chart routes whose focus is the destination
        // of a plotted route and engages it. What changes below is only how the Chart opens.
        if (bus && bus.emit) bus.emit('ui:entityRoute', { ref: d.ref, route: d.route });
        close();
        if (d.route.screen === 'chart') {
          // Through the one map authority, framed on the entity's place — never a bare push.
          // openGalaxyMap also owns the already-on-the-Chart case (re-show with the new
          // framing instead of pushing a second copy), so "Focus on the Chart" focuses.
          openGalaxyMap({ state, bus, screenManager }, chartIntentForRoute(state, d.route));
          return;
        }
        // Do NOT push a screen that already owns the stack. screenManager.pushScreen has no
        // duplicate guard — it runs onHide, then pushes unconditionally — so opening the Ship
        // FROM the Ship would tear it down, replay its enter transition, and leave it on the
        // stack twice, costing the player two Escapes to get back to flight. When we are already
        // there, the emitted route event is the whole action.
        const already = screenManager.top && screenManager.top() === routeScreen;
        if (already) return;
        try { screenManager.pushScreen(routeScreen); } catch (_) { /* screen refused the push */ }
      });
      verbs.push(btn);
    }
    if (back.length > 1) {
      const btn = el('button', 'sf-drawer__verb sf-drawer__verb--quiet', { text: 'Back', attrs: { type: 'button' } });
      btn.addEventListener('click', () => {
        // Pop only if the previous dossier still resolves. Contracts are LIVE records, so a step in
        // the trail can stop existing while the drawer is open; popping first would lose the step
        // AND leave stale content on screen.
        const prevRef = back[back.length - 2];
        if (show(prevRef, { push: false })) back.pop();
      });
      verbs.push(btn);
    }
    // PQ-183.01 the watch list: a pinnable dossier offers Watch/Unwatch as a quiet apron verb.
    // Pinning is a toggle on state.ui.watchlist; the pins themselves render in the HUD receipts
    // lane (watchlistHud.js), never on the drawer.
    const watchKind = pinKindForRef(d.ref);
    if (watchKind) {
      const watched = isWatched(state, d.ref);
      const btn = el('button', 'sf-drawer__verb sf-drawer__verb--quiet', {
        text: watched ? 'Unwatch' : 'Watch',
        attrs: { type: 'button' },
      });
      btn.addEventListener('click', () => {
        const result = toggleWatchPin(state, d.ref, {
          label: d.label,
          stationId: state && state.ui && state.ui.dockedStationId || null,
        });
        if (bus && bus.emit) {
          bus.emit('watch:changed', { ref: d.ref, pinned: result.pinned });
          if (result.pinned) {
            bus.emit('toast', { text: `Watching ${d.label || d.ref} — pinned to the HUD.`, kind: 'info', ttl: 2200 });
            btn.textContent = 'Unwatch';
          } else if (result.reason === 'removed') {
            bus.emit('toast', { text: `Watch removed — ${d.label || d.ref} is off the HUD.`, kind: 'info', ttl: 2000 });
            btn.textContent = 'Watch';
          } else if (result.reason === 'full') {
            bus.emit('toast', { text: 'Watch list is full — unpin something first.', kind: 'warn', ttl: 2600 });
          }
        }
      });
      verbs.push(btn);
      // FB-050: a watching price pin can arm an alert at the quote it was pinned at — 'tell me
      // when this moves past what I saw'. Cycle above → below → off; the pin persists the arm.
      if (watched && watchKind === 'price') {
        const pin = watchlistPins(state).find((p) => p.ref === d.ref);
        // A flight-pinned price carries no station quote to arm against — the verb would be inert.
        const canArm = !!(pin && pin.stationId && Number(pin.priceAt) > 0);
        const alertBtn = el('button', 'sf-drawer__verb sf-drawer__verb--quiet', {
          text: !canArm
            ? 'Price alert needs a docked quote'
            : (pin && pin.target != null
              ? `Alert ${pin.direction === 'below' ? '≤' : '≥'} ${pin.target} cr — tap to ${pin.direction === 'below' ? 'disarm' : 'reverse'}`
              : 'Alert me when the price moves'),
          attrs: { type: 'button', ...(canArm ? {} : { disabled: 'disabled' }) },
        });
        alertBtn.addEventListener('click', () => {
          const live = watchlistPins(state).find((p) => p.ref === d.ref);
          if (!live || !canArm) return;
          if (live.target == null) {
            const base = Number(live.priceAt) || 0;
            if (!(base > 0)) return;
            live.target = Math.round(base);
            live.direction = 'above';
            live.alertFired = false;
          } else if (live.direction === 'above') {
            live.direction = 'below';
            live.alertFired = false;
          } else {
            delete live.target;
            delete live.direction;
            delete live.alertFired;
          }
          if (bus && bus.emit) bus.emit('watch:changed', { ref: d.ref, pinned: true });
          show(d.ref, { push: false });
        });
        verbs.push(alertBtn);
      }
    }
    const closeBtn = el('button', 'sf-drawer__verb sf-drawer__verb--quiet', { text: 'Close', attrs: { type: 'button' } });
    closeBtn.addEventListener('click', () => close());
    verbs.push(closeBtn);
    const apron = el('div', 'sf-drawer__apron', { children: verbs });

    return { kids, headId, apron };
  }

  function show(ref, { push = true } = {}) {
    const d = resolveEntity(state, ref);
    if (!d) return false;                     // unknown ref renders NOTHING
    const host2 = ensureLayer();
    if (!host2) return false;
    if (push) {
      back.push(ref);
      if (back.length > MAX_BACK) back.shift();
    }

    const { kids, headId, apron } = renderDossier(d);
    layer.textContent = '';
    const closeX = el('button', 'sf-drawer__x', { attrs: { type: 'button', 'aria-label': 'Close ' + d.label } });
    closeX.innerHTML = CLOSE_GLYPH;
    closeX.addEventListener('click', () => close());
    // The record scrolls independently of the variable-height action rail. Back and price
    // alerts can add rows, so the rail must participate in layout instead of covering text.
    const deck = el('div', 'sf-drawer__deck', { children: kids, attrs: { tabindex: '0' } });
    const drawer = el('aside', 'sf-drawer sf-drawer--entity', {
      children: [closeX, deck, apron],
      attrs: { role: 'region', 'aria-labelledby': headId, tabindex: '-1' },
    });
    layer.appendChild(drawer);
    syncModality();
    // Announce the drawer so overlays that outrank it can step back — the find palette (which
    // paints at z 4500 over this layer's z 40) recedes while a dossier is up, making "the palette
    // waits behind the drawer" true at the pixels, not just in the Esc order.
    if (bus && bus.emit) bus.emit('ui:entityDrawer', { open: true, ref });
    // One frame before `is-open` so the slide transition actually runs (adding both at once gives
    // the element no start value to transition from).
    requestUiFrame(() => { if (drawer.isConnected) drawer.classList.add('is-open'); });
    try { drawer.focus({ preventScroll: true }); } catch (_) { try { drawer.focus(); } catch (__) {} }
    return true;
  }

  function open(ref, fromEl) {
    if (destroyed) return false;
    if (!back.length) opener = fromEl || (typeof document !== 'undefined' ? document.activeElement : null);
    return show(ref, { push: true });
  }

  function close() {
    if (!layer) return;
    teardownLayer();
    back.length = 0;
    if (bus && bus.emit) bus.emit('ui:entityDrawer', { open: false });
    const target = opener;
    opener = null;
    if (target && target.isConnected && typeof target.focus === 'function') {
      const destination = target.closest?.('.sf-find__pane')?.querySelector('.sf-find__input') || target;
      try { destination.focus({ preventScroll: true }); } catch (_) { try { destination.focus(); } catch (__) {} }
    }
  }

  // ── delegation ───────────────────────────────────────────────────────────────────────────────
  const onClick = (ev) => {
    const t = ev && ev.target;
    if (!t || typeof t.closest !== 'function') return;
    const link = t.closest('[data-entity]');
    if (!link) return;
    const ref = link.getAttribute('data-entity');
    if (!ref) return;
    // Only swallow the click when a dossier actually opens. A stale tag stays inert and whatever the
    // element normally does still happens.
    if (open(ref, link)) { ev.preventDefault(); ev.stopPropagation(); }
  };

  // Escape must close the DRAWER without also popping the screen behind it. Capture phase beats the
  // screen-level handlers, and stopPropagation there is what keeps one Esc from doing two things.
  const onKeydown = (ev) => {
    if (!layer) return;
    const drawer = layer.firstElementChild;
    if (ev.key === 'Tab' && drawer?.getAttribute('aria-modal') === 'true') {
      const stops = Array.from(drawer.querySelectorAll('button:not([disabled]), summary, [tabindex="0"]'))
        .filter(node => node.getClientRects().length);
      const index = stops.indexOf(document.activeElement);
      const edge = ev.shiftKey ? index <= 0 : index < 0 || index === stops.length - 1;
      if (edge) {
        ev.preventDefault();
        ev.stopPropagation();
        (stops[ev.shiftKey ? stops.length - 1 : 0] || drawer).focus();
      }
      return;
    }
    if (ev.key !== 'Escape') return;
    ev.preventDefault();
    ev.stopPropagation();
    close();
  };
  // A non-button element carrying data-entity still has to work from the keyboard.
  const onActivateKey = (ev) => {
    if (ev.key !== 'Enter' && ev.key !== ' ') return;
    const t = ev.target;
    if (!t || typeof t.closest !== 'function') return;
    const link = t.closest('[data-entity]');
    if (!link || link.tagName === 'BUTTON' || link.tagName === 'A') return;
    const ref = link.getAttribute('data-entity');
    if (ref && open(ref, link)) { ev.preventDefault(); ev.stopPropagation(); }
  };

  compact?.addEventListener?.('change', syncModality);
  screensRoot.addEventListener('click', onClick);
  screensRoot.addEventListener('keydown', onKeydown, true);
  screensRoot.addEventListener('keydown', onActivateKey);

  // The drawer belongs to the screen it was opened from; a stack change must not strand it.
  const unsubs = [];
  if (bus && bus.on) {
    for (const evt of ['screen:changed', 'sim:pause', 'sim:resume']) {
      try { unsubs.push(bus.on(evt, () => { if (layer && activeScreenRoot() !== host) close(); })); } catch (_) {}
    }
  }

  function destroy() {
    if (destroyed) return;
    destroyed = true;
    if (layer && bus && bus.emit) bus.emit('ui:entityDrawer', { open: false });
    compact?.removeEventListener?.('change', syncModality);
    screensRoot.removeEventListener('click', onClick);
    screensRoot.removeEventListener('keydown', onKeydown, true);
    screensRoot.removeEventListener('keydown', onActivateKey);
    for (const u of unsubs.splice(0)) { try { u(); } catch (_) {} }
    teardownLayer();
    back.length = 0;
    opener = null;
  }

  return { open, close, isOpen: () => !!layer, destroy };
}

export default createEntityLinks;
