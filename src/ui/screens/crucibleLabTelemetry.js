// Combat Lab telemetry overlay. Pure reads of owners that already count; never a second tally.
//
// Live hostiles are a fold of state.entityList through scanner.isHostileToPlayer — not spawn-budget
// current(), which is reserved slots (including never-hostile team-2 patrols and unbound reservations).
//
// Deferred (verified: no honest live owner, or a disabled counter whose 0 would be a vacuous zero):
// - queryCandidates / collisionPairs / vfxEmissions: src/core/perfCounters.js totals gated by
//   perfCountersRequested(); this overlay does not enable them.
// Spatial queries ship from state.perfRuntime's always-on cumulative step-query counter total.
//
// The DOM layer is kit rows (styles/kit.css, src/ui/kit/) — Frontend Task D §1.4: static rows at
// data size, 62 %, no plate. The block's own presentation (air, the live tick's weight) lives in
// the layout home src/ui/orrery/crucible-labLayouts.js. It is an instrument, not a debug dump.

import { isHostileToPlayer } from '../../systems/scannerReadModel.js';
import { el, stamp } from '../kit/index.js';
import { injectCrucibleLabLayouts } from '../orrery/crucible-labLayouts.js';

export const CRUCIBLE_LAB_TELEMETRY_REFRESH_MS = 250;

export const CRUCIBLE_LAB_TELEMETRY_KEYS = Object.freeze([
  'tick',
  'frameTimeMs',
  'renderTimeMs',
  'entityCount',
  'liveHostiles',
  'liveProjectiles',
  'activeFields',
  'contacts',
  'spatialQueries',
  'orbitNodes',
  'spawnBudgetCurrent',
  'spawnBudgetMax',
]);

function nullSnapshot() {
  const snapshot = {};
  for (let i = 0; i < CRUCIBLE_LAB_TELEMETRY_KEYS.length; i++) {
    snapshot[CRUCIBLE_LAB_TELEMETRY_KEYS[i]] = null;
  }
  return snapshot;
}

const MISSING = Object.freeze(nullSnapshot());

const ROWS = Object.freeze([
  { key: 'tick', label: 'Tick', sampled: false, format: 'int' },
  { key: 'frameTimeMs', label: 'Frame ms (sampled)', sampled: true, format: 'ms' },
  { key: 'renderTimeMs', label: 'Render ms (sampled)', sampled: true, format: 'ms' },
  { key: 'entityCount', label: 'Entities', sampled: false, format: 'int' },
  { key: 'liveHostiles', label: 'Live hostiles', sampled: false, format: 'int' },
  { key: 'liveProjectiles', label: 'Projectiles', sampled: false, format: 'int' },
  { key: 'activeFields', label: 'Fields', sampled: false, format: 'int' },
  { key: 'contacts', label: 'Contacts', sampled: false, format: 'int' },
  { key: 'spatialQueries', label: 'Spatial-hash queries (cumulative)', sampled: false, format: 'int' },
  { key: 'orbitNodes', label: 'Orbit nodes', sampled: false, format: 'int' },
  { key: 'spawnBudget', label: 'Spawn budget', sampled: false, format: 'budget' },
]);

const UNAVAILABLE_MARK = '—';

function numericOrNull(value) {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function positiveMsOrNull(value) {
  const ms = numericOrNull(value);
  return ms !== null && ms > 0 ? ms : null;
}

function hasLiveGame(ctx) {
  if (!ctx || ctx.registry == null) return false;
  const state = ctx.state;
  if (!state || typeof state !== 'object') return false;
  const entities = state.entities;
  if (!entities || typeof entities.get !== 'function') return false;
  return entities.get(state.playerId) != null;
}

function readBudgetMethod(budget, method) {
  if (!budget || typeof budget[method] !== 'function') return null;
  try {
    return numericOrNull(budget[method]());
  } catch {
    return null;
  }
}

function readFrameSample(state) {
  const perf = state && state.perfRuntime;
  if (!perf || typeof perf.readFrameSample !== 'function') return null;
  try {
    return perf.readFrameSample({});
  } catch {
    return null;
  }
}

function readSpatialQueries(state, sample) {
  const perf = state && state.perfRuntime;
  if (perf && typeof perf.readSpatialCounters === 'function') {
    try {
      const counters = perf.readSpatialCounters({});
      return numericOrNull(counters && counters.queries);
    } catch {
      return null;
    }
  }
  if (sample && Object.prototype.hasOwnProperty.call(sample, 'spatialQueries')) {
    return numericOrNull(sample.spatialQueries);
  }
  return null;
}

function readLiveHostiles(state) {
  const list = state.entityList;
  if (!Array.isArray(list)) return null;
  const entities = state.entities;
  const player = entities && typeof entities.get === 'function'
    ? entities.get(state.playerId)
    : null;
  const playerTeam = player ? player.team : undefined;
  let count = 0;
  for (let i = 0; i < list.length; i++) {
    if (isHostileToPlayer(list[i], playerTeam, state)) count += 1;
  }
  return count;
}

/**
 * Pure snapshot of Combat Lab telemetry. Never writes, never emits, never enables counters.
 *
 * No live game (no registry, or playerId not present in state.entities) returns the full key
 * set with every value null — menu-state zeros are not measurements.
 *
 * `perfCountersRequested()` gates Tier-1 session totals (queryCandidates, collisionPairs,
 * vfxEmissions, …). Those are not live Combat Lab occupancy rows, and this reader does not
 * enable them. Vacuous zeros from a disabled counter set are not shown.
 */
export function readCrucibleLabTelemetry(ctx) {
  if (!hasLiveGame(ctx)) return nullSnapshot();

  const snapshot = nullSnapshot();

  try {
    const state = ctx.state;

    // tick: src/core/gameState.js state.tick (incremented by src/core/coreSystem.js)
    snapshot.tick = numericOrNull(state.tick);

    // frameTimeMs: src/core/perfRuntime.js readFrameSample().frameDtMs (sampled last frame interval)
    // renderTimeMs: src/core/perfRuntime.js readFrameSample().renderMs (sampled presentation phase)
    // Zero is the uninitialized default, not a measured frame.
    const sample = readFrameSample(state);
    snapshot.frameTimeMs = positiveMsOrNull(sample && sample.frameDtMs);
    snapshot.renderTimeMs = positiveMsOrNull(sample && sample.renderMs);

    // entityCount: src/core/gameState.js state.entityList.length (the list's own length)
    snapshot.entityCount = Array.isArray(state.entityList)
      ? numericOrNull(state.entityList.length)
      : null;

    // liveHostiles: src/systems/scanner.js isHostileToPlayer over state.entityList
    snapshot.liveHostiles = readLiveHostiles(state);

    // spawnBudgetCurrent / spawnBudgetMax: src/systems/spawnBudget.js current()/max()
    const budget = ctx.helpers && ctx.helpers.spawnBudget;
    snapshot.spawnBudgetCurrent = readBudgetMethod(budget, 'current');
    snapshot.spawnBudgetMax = readBudgetMethod(budget, 'max');

    // liveProjectiles: src/core/coreSystem.js state.entityIndex.projectiles.length
    const projectiles = state.entityIndex && state.entityIndex.projectiles;
    snapshot.liveProjectiles = Array.isArray(projectiles)
      ? numericOrNull(projectiles.length)
      : null;

    // activeFields: src/systems/fields.js activeFieldSnapshot → state.fields.snapshot.length
    const fields = state.fields && state.fields.snapshot;
    snapshot.activeFields = Array.isArray(fields) ? numericOrNull(fields.length) : null;

    // contacts: src/core/physics.js _publishRuntime → state.physicsRuntime.diagnostics.rapierContacts
    const contacts = state.physicsRuntime
      && state.physicsRuntime.diagnostics
      && state.physicsRuntime.diagnostics.rapierContacts;
    snapshot.contacts = numericOrNull(contacts);

    // spatialQueries: src/core/perfRuntime.js published step-query counters (cumulative)
    snapshot.spatialQueries = readSpatialQueries(state, sample);

    // orbitNodes: src/systems/orbitNodeRuntime.js publishOrbitRuntime → state.fields.telemetry.orbitNodes
    const orbitNodes = state.fields
      && state.fields.telemetry
      && state.fields.telemetry.orbitNodes;
    snapshot.orbitNodes = numericOrNull(orbitNodes);
  } catch {
    return nullSnapshot();
  }

  return snapshot;
}

function formatInt(value) {
  return value === null ? UNAVAILABLE_MARK : String(value | 0);
}

function formatMs(value) {
  if (value === null || !(value > 0)) return UNAVAILABLE_MARK;
  return value.toFixed(1);
}

function formatBudget(current, max) {
  if (current === null && max === null) return UNAVAILABLE_MARK;
  return `${current === null ? UNAVAILABLE_MARK : String(current | 0)}/${max === null ? UNAVAILABLE_MARK : String(max | 0)}`;
}

function formatRow(row, snapshot) {
  if (row.format === 'budget') {
    return formatBudget(snapshot.spawnBudgetCurrent, snapshot.spawnBudgetMax);
  }
  if (row.format === 'ms') return formatMs(snapshot[row.key]);
  return formatInt(snapshot[row.key]);
}

/** The hostiles figure's meaning role: any live hostile is "foe"; none is calm. */
export function telemetryHostilesRole(count) {
  return count > 0 ? 'foe' : 'calm';
}

function emptyDispose() {
  function dispose() {}
  dispose.resume = function resume() {};
  return dispose;
}

/**
 * Thin DOM overlay. Refreshes every 250 ms — enough to read a live fight without a rAF tax
 * or digit jitter from per-frame layout. Returns a disposer that clears the interval.
 */
export function mountCrucibleLabTelemetry(ctx, hostEl) {
  if (!hostEl || typeof hostEl.appendChild !== 'function') return emptyDispose();
  if (typeof document === 'undefined' || typeof document.createElement !== 'function') {
    return emptyDispose();
  }
  // The block's own presentation (air above the readings, the live tick's weight) — idempotent,
  // and a no-op under the tests' fake documents.
  injectCrucibleLabLayouts();

  // A column of static kit rows: the first is the caps label, then one row per figure. The kit's
  // `k-span` fills the host's grid; `.sf-lab-tel` is the hook that sizes the rows to data size.
  const root = el('ul', 'k-rows k-span sf-lab-tel');
  root.setAttribute('role', 'group');
  root.setAttribute('aria-label', 'Combat Lab telemetry');

  const heading = el('li', 'k-row k-row--static sf-lab-tel__head');
  heading.appendChild(el('span', 'k-caps', 'Telemetry'));
  const detailsBtn = el('button', 'k-word k-word--fine', 'Show details');
  detailsBtn.type = 'button';
  detailsBtn.setAttribute('aria-expanded', 'false');
  detailsBtn.setAttribute('aria-label', 'Show detailed telemetry');
  heading.appendChild(detailsBtn);
  root.appendChild(heading);

  const valueEls = [];
  for (const row of ROWS) {
    const rowEl = el('li', 'k-row k-row--static sf-lab-tel-row');
    rowEl.hidden = true;
    rowEl.appendChild(el('span', 'k-row__name k-62 sf-lab-tel-k', row.label));
    const valueEl = el('span', row.key === 'tick'
      ? 'k-row__num sf-lab-tel-tick sf-fig'
      : 'k-row__num sf-lab-tel-v sf-fig', UNAVAILABLE_MARK);
    rowEl.appendChild(valueEl);
    root.appendChild(rowEl);
    valueEls.push({ row, rowEl, valueEl });
  }

  let detailsOpen = false;
  // Arrival choreography only on real DOM: the kit's stamp needs classList/dataset/style and
  // transitionend, which the tests' fake nodes do not carry. Without them the rows still reveal.
  const choreograph = valueEls.length > 0 && valueEls[0].rowEl
    && typeof valueEls[0].rowEl.addEventListener === 'function'
    && typeof valueEls[0].rowEl.classList?.add === 'function'
    && !!valueEls[0].rowEl.dataset
    && typeof valueEls[0].rowEl.style?.setProperty === 'function';
  function applyDetails() {
    for (const { rowEl } of valueEls) rowEl.hidden = !detailsOpen;
    detailsBtn.textContent = detailsOpen ? 'Hide details' : 'Show details';
    detailsBtn.setAttribute('aria-expanded', detailsOpen ? 'true' : 'false');
    detailsBtn.setAttribute('aria-label', detailsOpen ? 'Hide detailed telemetry' : 'Show detailed telemetry');
    // The readings tick in staggered (28 ms, the scales' rhythm) instead of just appearing;
    // under reduced motion the kit's stamp resolves every row at once.
    if (detailsOpen && choreograph) {
      stamp(valueEls.map(({ rowEl }) => rowEl), { gap: 28, state: 'lab-telemetry' });
    }
  }
  if (typeof detailsBtn.addEventListener === 'function') {
    detailsBtn.addEventListener('click', () => {
      detailsOpen = !detailsOpen;
      applyDetails();
    });
  }

  hostEl.appendChild(root);

  // The instrument writes DOM only on change: a 250 ms cadence that re-writes eleven unchanged
  // strings is layout churn for nothing. The cache keys each row's painted text.
  const painted = new Map();
  function paint() {
    let snapshot = MISSING;
    try {
      snapshot = readCrucibleLabTelemetry(ctx);
    } catch {
      snapshot = MISSING;
    }
    for (const { row, valueEl } of valueEls) {
      const text = formatRow(row, snapshot);
      if (painted.get(valueEl) !== text) {
        painted.set(valueEl, text);
        valueEl.textContent = text;
      }
      if (row.key === 'liveHostiles') {
        const foe = telemetryHostilesRole(snapshot.liveHostiles) === 'foe';
        const className = 'k-row__num sf-lab-tel-v sf-fig' + (foe ? ' is-foe k-bad' : '');
        if (valueEl.className !== className) valueEl.className = className;
      }
    }
  }

  let timer = null;
  function stop() {
    if (timer == null) return;
    clearInterval(timer);
    timer = null;
  }
  function start() {
    if (timer != null) return;
    timer = setInterval(paint, CRUCIBLE_LAB_TELEMETRY_REFRESH_MS);
    paint();
  }

  start();
  function dispose() { stop(); }
  dispose.resume = start;
  return dispose;
}
