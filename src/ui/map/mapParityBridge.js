// The full chart's symbol key and live-objective bracket. The chart (chart/chartScreen.js) renders the
// map; this bridge mounts the key that names the five flight identities the minimap draws, plus
// the chart-only marks, and brackets the chart's own active objective target on the one UI frame
// clock. It watches for the chart root and re-enhances a remounted chart. The flight HUD installs
// it once (hud.js) and tears it down with the HUD.

import {
  CHART_KEY_MARKS,
  MAP_LEGEND_ORDER,
  symbolDescriptor,
} from './tacticalMapGrammar.js';
import { requestUiFrame, cancelUiFrame } from '../uiFrameClock.js';

const STYLE_ID = 'sf-map-parity-bridge-style';
const rootStates = new WeakMap();
let observer = null;
let observerDocument = null;
let registrations = 0;

const GLYPH_SVG = Object.freeze({
  player: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M21 12 12 5 4 8.4 7.5 12 4 15.6 12 19Z"/><path class="ink" d="m21 12-5-2v4Z"/></svg>',
  objective: '<svg viewBox="0 0 24 24" aria-hidden="true"><path class="open" d="M3 9V3h6M15 3h6v6M21 15v6h-6M9 21H3v-6"/><path d="m12 7 5 5-5 5-5-5Z"/></svg>',
  hostile: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3 5 15l1 2 4-3 2 4 2-4 4 3 1-2Z"/></svg>',
  station: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle class="open" cx="12" cy="12" r="7"/><circle class="open" cx="12" cy="12" r="2.8"/><path class="open" d="M1 10h4m-4 4h4m14-4h4m-4 4h4"/></svg>',
  gate: '<svg viewBox="0 0 24 24" aria-hidden="true"><path class="open" d="M9 4C4 6 4 18 9 20m6-16c5 2 5 14 0 16M10 12h4"/></svg>',
});

export function mapParityLegendModel() {
  return MAP_LEGEND_ORDER.map((kind) => Object.freeze({
    ...symbolDescriptor(kind),
    svg: GLYPH_SVG[kind],
  }));
}

/** Resolve a chart objective in one pass while retaining the legacy fallback priority. */
export function resolveMapObjectiveTarget(targets) {
  let missionObjective = null;
  let genericObjective = null;
  for (const target of targets) {
    if (!target) continue;
    if (target.id === 'active-waypoint') return target;
    if (!missionObjective && target.markerKind === 'mission-objective') {
      missionObjective = target;
    }
    if (!genericObjective && target.objective === true) genericObjective = target;
  }
  return missionObjective || genericObjective;
}

/** The key's two groups: the five flight identities, then the chart-only marks. */
export function mapKeyGroups() {
  return Object.freeze([
    Object.freeze({ id: 'flight', items: mapParityLegendModel() }),
    Object.freeze({
      id: 'chart',
      items: CHART_KEY_MARKS.map((mark) => Object.freeze({
        id: mark.id, label: mark.label, meaning: mark.meaning, colour: mark.colour, svg: mark.svg,
      })),
    }),
  ]);
}

function liveStateFor(root) {
  const state = rootStates.get(root);
  if (!state) return null;
  if (!state.key || !state.key.isConnected || !state.overlay || !state.overlay.isConnected) {
    state.dispose();
    rootStates.delete(root);
    return null;
  }
  return state;
}

export function enhanceMapParityRoot(root) {
  if (!root || typeof document === 'undefined') return false;
  if (liveStateFor(root)) return true;

  const inspector = root.querySelector && (
    root.querySelector('.gm-right-inspector')
    || root.querySelector('.gm-left-rail')
  );
  const viewport = root.querySelector && root.querySelector('.gm-viewport');
  const canvas = root.querySelector && root.querySelector('.gm-viewport canvas, canvas');
  if (!inspector || !viewport || !canvas) return false;

  const key = root.querySelector('[data-map-parity-key="v2"]') || createLegendKey(document);
  if (!key.isConnected) inspector.appendChild(key);

  const overlay = createObjectiveOverlay(document);
  viewport.appendChild(overlay);

  const state = createRootState(root, key, overlay, viewport, canvas);
  rootStates.set(root, state);
  state.startIfVisible();

  const existingLabel = canvas.getAttribute('aria-label');
  const parityLabel = 'The symbol key identifies your ship, objectives, hostile ships, stations, and jump gates.';
  if (!existingLabel || !existingLabel.includes(parityLabel)) {
    canvas.setAttribute(
      'aria-label',
      existingLabel ? `${existingLabel} ${parityLabel}` : `Navigation chart. ${parityLabel}`,
    );
  }
  root.dataset.semanticMapGrammar = 'v2';
  return true;
}

function createLegendKey(documentRef) {
  const section = documentRef.createElement('section');
  section.className = 'gm-parity-key';
  section.dataset.mapParityKey = 'v2';
  section.setAttribute('aria-label', 'Map symbols');
  const groups = mapKeyGroups();
  section.innerHTML = [
    '<div class="gm-parity-key__title">MAP SYMBOLS</div>',
    ...groups.map((group) => `
      <div class="gm-parity-key__group" data-key-group="${group.id}">
        <div class="gm-parity-key__grid">
          ${group.items.map((item) => (
            `<span class="gm-parity-key__item" data-kind="${item.id}" style="--gm-key:${item.colour}" tabindex="0">`
              + `<span class="gm-parity-key__glyph">${item.svg}</span>`
              + `<span class="gm-parity-key__label">${item.label}</span>`
              + '</span>'
          )).join('')}
        </div>
      </div>`).join(''),
    '<div class="gm-parity-key__detail" role="status">Select a symbol for its meaning.</div>',
  ].join('');
  // Hover/focus a row -> its meaning speaks in the detail line (plain words, not shape talk).
  const meaningById = new Map();
  for (const group of groups) for (const item of group.items) meaningById.set(item.id, item.meaning || '');
  const detail = section.querySelector('.gm-parity-key__detail');
  const show = (ev) => {
    const item = ev.target && ev.target.closest && ev.target.closest('.gm-parity-key__item');
    if (!item || !detail) return;
    const meaning = meaningById.get(item.dataset.kind) || '';
    if (detail.textContent !== meaning) detail.textContent = meaning;
  };
  section.addEventListener('mouseover', show);
  section.addEventListener('focusin', show);
  section.addEventListener('click', show);
  return section;
}

function createObjectiveOverlay(documentRef) {
  const svg = documentRef.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.classList.add('gm-parity-overlay');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  svg.innerHTML = `
    <g class="gm-parity-overlay__objective" visibility="hidden">
      <path d="M-13-6V-13H-6 M6-13H13V-6 M13 6V13H6 M-6 13H-13V6"></path>
    </g>`;
  return svg;
}

function createRootState(root, key, overlay, viewport, canvas) {
  const screen = root.closest && root.closest('.screen');
  const visibilityOwner = screen || root;
  const objective = overlay.querySelector('.gm-parity-overlay__objective');
  let frame = 0;
  let disposed = false;
  let screenModule = null;
  let modulePending = false;
  let viewBox = '';

  const isVisible = () => {
    if (!root.isConnected || !overlay.isConnected) return false;
    if (visibilityOwner.hidden || visibilityOwner.inert) return false;
    if (visibilityOwner.getAttribute && visibilityOwner.getAttribute('aria-hidden') === 'true') return false;
    return !(visibilityOwner.style && visibilityOwner.style.display === 'none');
  };

  const ensureModule = () => {
    if (screenModule || modulePending) return;
    modulePending = true;
    import('../chart/chartScreen.js')
      .then((mod) => { screenModule = mod && mod.chartScreen; })
      .catch(() => { screenModule = null; })
      .finally(() => { modulePending = false; });
  };

  const hideObjective = () => {
    if (objective) objective.setAttribute('visibility', 'hidden');
  };

  const draw = () => {
    frame = 0;
    if (disposed || !isVisible()) {
      hideObjective();
      return;
    }

    ensureModule();
    const width = Math.max(1, Number(canvas.clientWidth) || Number(viewport.clientWidth) || 1);
    const height = Math.max(1, Number(canvas.clientHeight) || Number(viewport.clientHeight) || 1);
    const nextViewBox = `0 0 ${width} ${height}`;
    if (nextViewBox !== viewBox) {
      overlay.setAttribute('viewBox', nextViewBox);
      viewBox = nextViewBox;
    }

    const targets = screenModule && Array.isArray(screenModule._clickTargets)
      ? screenModule._clickTargets
      : [];
    // `active-waypoint` is canonical; the resolver retains legacy fallback priority in one scan.
    const active = resolveMapObjectiveTarget(targets);
    const x = active && Number(active.sx);
    const y = active && Number(active.sy);
    const onCanvas = Number.isFinite(x) && Number.isFinite(y)
      && x >= 0 && x <= width && y >= 0 && y <= height;
    if (objective && onCanvas) {
      objective.setAttribute('transform', `translate(${x} ${y})`);
      objective.setAttribute('visibility', 'visible');
    } else {
      // Off-canvas destinations already own the chart's edge-tick affordance. Do not draw a second
      // clipped bracket at an invented coordinate.
      hideObjective();
    }
    frame = requestUiFrame(draw);
  };

  const startIfVisible = () => {
    if (disposed || frame || !isVisible()) return;
    frame = requestUiFrame(draw);
  };

  const stop = () => {
    if (frame) cancelUiFrame(frame);
    frame = 0;
    hideObjective();
  };

  const visibilityObserver = typeof MutationObserver === 'undefined'
    ? null
    : new MutationObserver(() => {
      if (isVisible()) startIfVisible();
      else stop();
    });
  if (visibilityObserver) {
    visibilityObserver.observe(visibilityOwner, {
      attributes: true,
      attributeFilter: ['style', 'class', 'hidden', 'inert', 'aria-hidden'],
    });
  }

  return {
    key,
    overlay,
    startIfVisible,
    dispose() {
      if (disposed) return;
      disposed = true;
      stop();
      if (visibilityObserver) visibilityObserver.disconnect();
      if (overlay.parentNode) overlay.parentNode.removeChild(overlay);
    },
  };
}

function enhanceCurrentRoot(documentRef) {
  const root = documentRef && documentRef.getElementById
    ? documentRef.getElementById('sf-galaxymap')
    : null;
  return enhanceMapParityRoot(root);
}

export function installMapParityBridge() {
  if (typeof document === 'undefined') return () => {};
  const documentRef = document;
  registrations += 1;
  injectStyle(documentRef);
  enhanceCurrentRoot(documentRef);

  if (
    typeof MutationObserver !== 'undefined'
    && (!observer || observerDocument !== documentRef)
  ) {
    if (observer) observer.disconnect();
    observerDocument = documentRef;
    observer = new MutationObserver((records) => {
      // The map root is only re-enhanced when a mutation could have added it or changed its
      // internals — unrelated HUD childList churn must not run a document lookup per batch.
      for (let i = 0; i < records.length; i++) {
        const record = records[i];
        if (record.type !== 'childList') continue;
        const target = record.target;
        if (target && target.nodeType === 1 && target.closest
          && target.closest('#sf-galaxymap')) {
          enhanceCurrentRoot(documentRef);
          return;
        }
        const added = record.addedNodes;
        for (let j = 0; j < added.length; j++) {
          const node = added[j];
          if (node.nodeType !== 1) continue;
          if (node.id === 'sf-galaxymap'
            || (node.querySelector && node.querySelector('#sf-galaxymap'))) {
            enhanceCurrentRoot(documentRef);
            return;
          }
        }
      }
    });
    observer.observe(documentRef.body || documentRef.documentElement, {
      childList: true,
      subtree: true,
    });
  }

  let disposed = false;
  return () => {
    if (disposed) return;
    disposed = true;
    registrations = Math.max(0, registrations - 1);
    if (registrations === 0 && observer) {
      observer.disconnect();
      observer = null;
      observerDocument = null;
    }
  };
}

function injectStyle(documentRef) {
  if (documentRef.getElementById(STYLE_ID)) return;
  const style = documentRef.createElement('style');
  style.id = STYLE_ID;
  style.textContent = `
#sf-galaxymap .gm-parity-key {
  flex:0 0 auto;
  width:100%;
  box-sizing:border-box;
  margin-top:auto;
  padding:10px 0 0;
  background:linear-gradient(180deg, rgb(0 0 0 / .55) 0 1px, rgb(255 236 204 / .06) 1px 2px) left top / 100% 2px no-repeat;
  color:var(--dp-ink-dim,#b7b4a6);
  font-family:var(--dp-face-read,"Instrument Sans",system-ui,sans-serif);
}
#sf-galaxymap .gm-parity-key__title {
  margin-bottom:8px;
  color:var(--dp-ink-mute,#96948e);
  font-family:var(--dp-face-etch,"Archivo",system-ui,sans-serif);
  font-variation-settings:"wght" 720, "wdth" 74;
  font-size:14px;
  letter-spacing:.14em;
  text-transform:uppercase;
}
#sf-galaxymap .gm-parity-key__group + .gm-parity-key__group { margin-top:8px; }
#sf-galaxymap .gm-parity-key__grid {
  display:grid;
  grid-template-columns:repeat(2,minmax(0,1fr));
  gap:8px 10px;
}
#sf-galaxymap .gm-parity-key__item { cursor:default; }
#sf-galaxymap .gm-parity-key__item:focus-visible { outline:1px solid rgb(255 236 204 / .5); outline-offset:2px; }
#sf-galaxymap .gm-parity-key__detail {
  min-height:16px;
  margin-top:8px;
  color:var(--dp-ink,#e8e2d4);
  font-size:14px;
  line-height:1.35;
}
/* At 720p two separate grids leave a half-empty row in each group and crowd
   the active goal out of the inspector. Keep the groups in DOM reading order. */
@media (max-height:820px) {
  #sf-galaxymap .gm-parity-key {
    display:grid;
    grid-template-columns:repeat(2,minmax(0,1fr));
    gap:3px 10px;
    padding-top:6px;
  }
  #sf-galaxymap .gm-parity-key__group,
  #sf-galaxymap .gm-parity-key__grid { display:contents; }
  #sf-galaxymap .gm-parity-key__title,
  #sf-galaxymap .gm-parity-key__detail { grid-column:1 / -1; margin:0; }
}
#sf-galaxymap .gm-parity-key__item {
  display:flex;
  align-items:center;
  min-width:0;
  gap:7px;
  font-size:14px;
  line-height:1.25;
  letter-spacing:.035em;
  white-space:nowrap;
}
#sf-galaxymap .gm-parity-key__label {
  min-width:0;
  overflow:hidden;
  text-overflow:ellipsis;
}
#sf-galaxymap .gm-parity-key__glyph {
  width:20px;
  height:20px;
  flex:0 0 20px;
}
#sf-galaxymap .gm-parity-key__glyph svg {
  width:100%;
  height:100%;
  overflow:visible;
}
#sf-galaxymap .gm-parity-key__glyph path,
#sf-galaxymap .gm-parity-key__glyph circle,
#sf-galaxymap .gm-parity-key__glyph rect {
  fill:currentColor;
  stroke:currentColor;
  stroke-width:1.7;
  stroke-linejoin:round;
}
#sf-galaxymap .gm-parity-key__glyph .open { fill:none; }
/* The glyph's cut-outs are the chart's ground, as the scope draws them. */
#sf-galaxymap .gm-parity-key__glyph .ink { fill:#0b0d10; stroke:none; }
#sf-galaxymap .gm-parity-key__glyph { color:var(--gm-key, currentColor); }
#sf-galaxymap .gm-parity-key__item[data-kind="hostile"] .gm-parity-key__glyph { color:#da735e; }
#sf-galaxymap .gm-parity-key__item[data-kind="station"] .gm-parity-key__glyph { color:#b9d9cc; }
#sf-galaxymap .gm-parity-key__item[data-kind="gate"] .gm-parity-key__glyph { color:#bcb7d9; }
#sf-galaxymap .gm-parity-key__label { color:var(--dp-ink,#e8e2d4); }
#sf-galaxymap .gm-viewport { position:relative; }
#sf-galaxymap .gm-parity-overlay {
  position:absolute;
  inset:0;
  z-index:4;
  width:100%;
  height:100%;
  overflow:hidden;
  pointer-events:none;
}
#sf-galaxymap .gm-parity-overlay__objective {
  fill:none;
  stroke:#f2b950;
  stroke-width:2;
  stroke-linecap:square;
  stroke-linejoin:miter;
  vector-effect:non-scaling-stroke;
}
#sf-galaxymap[data-layout="narrow"] .gm-parity-key {
  margin-top:0;
  padding-top:8px;
}
#sf-galaxymap[data-layout="narrow"] .gm-parity-key__title { margin-bottom:6px; }
#sf-galaxymap[data-layout="narrow"] .gm-parity-key__grid { gap:6px 12px; }
`;
  documentRef.head.appendChild(style);
}
