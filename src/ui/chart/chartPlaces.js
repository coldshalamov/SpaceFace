import { glyphSvg } from '../glyphs.js';
import { counted } from '../numberFormat.js';
import { mapControlAttrs } from './chartInput.js';

const SERVICE_ICON_PATHS = Object.freeze({
  flight: '<path d="M4 18V7h4M20 18V7h-4M9 15l3-7 3 7-3-1-3 1Z"/>',
  trade: '<path d="M7 8h10l-3-3M17 16H7l3 3"/>',
  shipyard: '<path d="M4 20V9l8-5 8 5v11"/><path d="M9 20v-6h6v6"/>',
  repair: '<path d="M15.5 5.5a4.2 4.2 0 0 0-5.7 5L5 15.3 8.7 19l4.8-4.8a4.2 4.2 0 0 0 5-5.7l-3 3-2.6-2.6Z"/>',
  refuel: '<path d="M12 3 C8 9 6 12 6 15 a6 6 0 0 0 12 0 C18 12 16 9 12 3Z"/>',
  refine: '<path d="M4 8h16l-6 12h-4Z"/><path d="M12 8V3"/>',
  missions: '<path d="M12 3 L20 12 L12 21 L4 12 Z"/><path d="M9 12l2 2 4-4"/>',
  ore_buy: '<path d="M12 3 L20 7.5 V16.5 L12 21 L4 16.5 V7.5 Z"/>',
  black_market: '<path d="M3 5h18l-9 14Z"/>',
  module_craft: '<rect x="4" y="4" width="16" height="16"/><path d="M12 8v8M8 12h8"/>',
  toll: '<path d="M5 5h14M12 5v15"/>',
  scan: '<circle cx="12" cy="12" r="7"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/>',
});

function strokeSvg(paths) {
  return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;
}

// Unknown service keys keep the question-mark pictogram.
const UNKNOWN_SERVICE_PATHS =
  '<circle cx="12" cy="12" r="8.2" stroke-dasharray="2.6 2.8"/>'
  + '<path d="M9.9 9.6a2.2 2.2 0 1 1 2.6 2.9v1.2M12.5 17v.2"/>';

/** DOM service chip icon: keyed pictogram, always paired with its label beside it. */
export function serviceIconSvg(service) {
  const key = String(service || '').toLowerCase();
  const paths = SERVICE_ICON_PATHS[key];
  return strokeSvg(paths || UNKNOWN_SERVICE_PATHS);
}

export const SERVICE_WORDS = Object.freeze({ trade: 'Market', shipyard: 'Shipyard', repair: 'Repair', refuel: 'Fuel',
  refine: 'Refinery', missions: 'Jobs', ore_buy: 'Ore buyer' });
export const PLACE_SERVICES = Object.freeze(['trade', 'refuel', 'repair', 'shipyard', 'refine', 'ore_buy', 'missions']);
const PLACE_SERVICE_TERMS = Object.freeze({
  trade: 'market trader trade buy sell shop cargo', refuel: 'fuel refuel', repair: 'repair service hull',
  shipyard: 'shipyard ships outfit upgrades', refine: 'refine refinery smelter',
  ore_buy: 'ore buyer sell ore mining', missions: 'jobs missions contracts bounty',
});

export function escapeMapHtml(value) {
  return String(value == null ? '' : value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// Search and the nearby rail must commit the same station or site. A system
// point carries global navigation coordinates plus its local camera position.
export function systemPlace(point, sectorId, detail) {
  return {
    id: point.id, kind: point.kind, name: point.name,
    x: point.x, z: point.z, drawPos: point.drawPos, sectorId,
    entityId: point.entityId || null, stable: point.stable || null,
    stationId: point.stationId, targetSectorId: point.targetSectorId || null,
    factionId: point.factionId, mapKind: point.mapKind,
    stageId: point.stageId, stageLabel: point.stageLabel,
    coursePos: point.coursePos, courseLabel: point.courseLabel,
    courseArrivalRadius: point.courseArrivalRadius, statusLine: point.statusLine,
    closed: point.closed === true, ledger: point.ledger, history: point.history, detail,
  };
}

const placeAttrs = mapControlAttrs('place');
const symbols = new Map();

/** Safe HTML for one dynamic map-search row, including imported-save claim names. */
export function mapSearchItemHtml(target, index = 0) {
  const t = target || {};
  const symbol = t.objective ? 'guns_lock' : t.kind === 'station' ? 'station'
    : t.kind === 'sector' ? 'iff_target' : t.kind === 'gate' ? 'component' : 'info';
  const services = t.services || [];
  if (!symbols.has(symbol)) symbols.set(symbol, glyphSvg(symbol, 21));
  return `
    <button ${placeAttrs} class="gm-search-item k-row ${index === 0 ? 'selected' : ''}" type="button" data-idx="${index}">
      <span class="gm-search-symbol" aria-hidden="true">${symbols.get(symbol)}</span>
      <span class="gm-search-place">
        <strong class="gm-search-item-name k-row__name">${escapeMapHtml(t.name)}</strong>
        <span class="gm-search-item-detail k-row__sub">${escapeMapHtml(t.detail)}</span>
        ${services.length ? `<span class="gm-search-services">${services.map((id) => escapeMapHtml(SERVICE_WORDS[id])).join(' · ')}</span>` : ''}
      </span>
    </button>
  `;
}

function queryWords(query) {
  return String(query || '').trim().toLowerCase().split(/\s+/).filter(Boolean);
}

export function mapSearchMatches(target, query) {
  return containsWords(target, queryWords(query));
}

function containsWords(target, words) {
  const terms = [target.name, target.searchText, target.detail,
    ...(target.services || []).map((id) => PLACE_SERVICE_TERMS[id])].filter(Boolean).join(' ').toLowerCase();
  return words.every((word) => terms.includes(word));
}

// Rank each matching row once. A sector has no world z, so comparisons
// against it still fall through to the name tie-break, never a fake distance.
export function rankPlaces(targets, query, service, sectorId, anchor, priorityOf) {
  const words = query && queryWords(query);
  const hits = [];
  for (const target of targets) {
    if (words ? !containsWords(target, words)
      : target.kind !== 'station' || (service && !target.services?.includes(service))) continue;
    const priority = words ? priorityOf(target) : Number(target.sectorId === sectorId);
    const distance = anchor && Number.isFinite(target.x) && Number.isFinite(target.z)
      ? Math.hypot(target.x - anchor.x, target.z - anchor.z) : NaN;
    hits.push({ target, priority, distance });
  }
  hits.sort((a, b) => b.priority - a.priority
    || (Number.isFinite(a.distance) && Number.isFinite(b.distance) ? a.distance - b.distance : 0)
    || a.target.name.localeCompare(b.target.name));
  return hits.map((hit) => hit.target);
}

/** The palette, station directory and typed matches occupy the same list.
 * Publish one set of rows and give only that set the arrows and Enter. */
export function mountPlaceFinder(rootEl, screen, findPlaces) {
  const searchInput = rootEl.querySelector('.gm-search-input');
  const container = rootEl.querySelector('.gm-search-container');
  const browse = rootEl.querySelector('.gm-places-btn');
  const popup = rootEl.querySelector('.gm-search-results');
  const filters = rootEl.querySelector('.gm-place-filters');
  const title = rootEl.querySelector('.gm-place-list-title');
  const results = rootEl.querySelector('#gm-place-results') || popup;
  if (filters) {
    filters.innerHTML = ['', 'flight', ...PLACE_SERVICES].map((id) => {
      const label = id === 'flight' ? 'Flight sites' : id ? SERVICE_WORDS[id] : 'All stations';
      return `<button type="button" class="gm-place-filter" data-place-service="${id}" aria-pressed="${!id}">${id ? serviceIconSvg(id) : ''}${label}</button>`;
    }).join('');
  }
  const buttons = filters?.querySelectorAll('[data-place-service]') || [];
  let service = '';
  let palette = null;
  let rows = null;
  let readPalette = null;
  const query = () => searchInput.value.trim().toLowerCase();
  const paletteOpen = () => !!palette && !popup.hidden;

  function clear() {
    if (palette) delete popup.dataset.palette;
    palette = rows = null;
    screen._searchResultsList = [];
    screen._searchSelectedIdx = 0;
    screen._searchResultsQuery = null;
  }

  function dismiss(restoreFocus = false) {
    if (popup.hidden) return false;
    clear();
    popup.hidden = true;
    browse?.setAttribute('aria-expanded', 'false');
    results.innerHTML = '';
    if (restoreFocus) (browse || searchInput).focus();
    return true;
  }
  screen._dismissPlaceFinder = dismiss;

  function showPlaces(directory = false) {
    const q = query();
    // Clearing text must never leave Enter pointing at the nearest station.
    if (!q && !directory) return dismiss();
    const list = findPlaces(q, service);
    clear();
    if (!list) return;
    for (const button of buttons) {
      button.setAttribute('aria-pressed', String(!q && button.dataset.placeService === service));
    }
    if (title) {
      title.textContent = q ? counted(list.length, 'match', 'matches')
        : service === 'flight' ? counted(list.length, 'flight site', 'flight sites') + ' · local first'
        : service ? `${SERVICE_WORDS[service]} · ${counted(list.length, 'station', 'stations')}`
          : 'Charted stations · nearest first';
    }
    results.innerHTML = list.length ? list.map(mapSearchItemHtml).join('')
      : `<p class="gm-search-empty">${q ? 'No results found. Try a station name or a service like fuel.'
        : service === 'flight' ? 'No flight sites in this mode.' : 'No charted stations offer this service.'}</p>`;
    results.scrollTop = 0;
    popup.hidden = false;
    browse?.setAttribute('aria-expanded', 'true');
    rows = results.children;
    screen._searchResultsList = list;
    screen._searchResultsQuery = q;
  }

  function openPalette() {
    if (!readPalette || query() || paletteOpen()) return;
    let items;
    try { items = readPalette(); } catch (_) { return; }
    if (!items?.length) return;
    clear();
    palette = items;
    let group = null;
    results.innerHTML = items.map((it, i) => {
      const header = it.group === group ? '' : `<div class="gmh-pal-group">${escapeMapHtml(it.group)}</div>`;
      group = it.group;
      return `${header}<div class="gm-search-item k-row" data-pal="${i}"><span class="gm-search-item-name">${escapeMapHtml(it.label)}</span><span class="gm-search-item-detail">${escapeMapHtml(it.sub || '')}</span>${it.key ? `<span class="gmh-pal-key">${escapeMapHtml(it.key)}</span>` : ''}</div>`;
    }).join('');
    popup.dataset.palette = '1';
    popup.hidden = false;
    // Palette groups insert headings, so only the command rows are selectable.
    rows = results.querySelectorAll('[data-pal]');
    highlight(0);
  }

  function highlight(index) {
    const prior = rows?.[screen._searchSelectedIdx];
    prior?.classList.remove('selected');
    if (palette) prior?.removeAttribute('aria-selected');
    screen._searchSelectedIdx = index;
    const next = rows?.[index];
    next?.classList.add('selected');
    if (palette) next?.setAttribute('aria-selected', 'true');
    else next?.scrollIntoView({ block: 'nearest' });
  }

  // Recheck the field even when a direct value write fired no input event.
  function currentRows() {
    if (popup.hidden !== false) return null;
    if (palette) return query() ? null : palette;
    return query() === screen._searchResultsQuery ? screen._searchResultsList : null;
  }

  function select(index) {
    const item = currentRows()?.[index];
    if (!item) return;
    const command = !!palette;
    if (!command) searchInput.value = '';
    dismiss();
    if (!command) return screen._selectSearchTarget(item);
    searchInput.blur?.();
    try { item.run(); } catch (_) { /* refused */ }
  }

  searchInput.addEventListener('focus', openPalette);
  searchInput.addEventListener('click', openPalette);
  searchInput.addEventListener('input', () => showPlaces());
  searchInput.addEventListener('blur', () => {
    if (paletteOpen()) setTimeout(() => {
      if (paletteOpen() && rootEl.ownerDocument.activeElement !== searchInput) dismiss();
    }, 160);
  });
  browse?.addEventListener('click', () => {
    if (dismiss()) return;
    searchInput.value = service = '';
    showPlaces(true);
  });
  container?.addEventListener('focusout', (ev) => {
    if (ev.relatedTarget && !container.contains(ev.relatedTarget)) dismiss();
  });
  screen._canvas.addEventListener('pointerdown', () => dismiss());
  searchInput.addEventListener('keydown', (ev) => {
    const delta = ev.key === 'ArrowDown' ? 1 : ev.key === 'ArrowUp' ? -1 : 0;
    if (!delta && ev.key !== 'Enter') return;
    const list = currentRows();
    if (!list?.length) return;
    ev.preventDefault();
    const index = screen._searchSelectedIdx;
    if (delta) highlight((index + delta + list.length) % list.length);
    else select(index);
  });
  popup.addEventListener('mousedown', (ev) => { if (paletteOpen()) ev.preventDefault(); });
  popup.addEventListener('click', (ev) => {
    const filter = ev.target.closest('[data-place-service]');
    if (filter) {
      service = filter.dataset.placeService;
      searchInput.value = '';
      showPlaces(true);
      return;
    }
    const row = ev.target.closest('.gm-search-item');
    if (row) select(Number(palette ? row.dataset.pal : row.dataset.idx));
  });

  return {
    searchInput,
    paletteOpen,
    closePalette: () => paletteOpen() && dismiss(),
    bindPalette(read) { readPalette = read; },
  };
}
