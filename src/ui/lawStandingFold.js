// One incident, one receipt: the standing a charged collision moves is read on the law card,
// not as separate "+6 standing" toasts in the same second as the charge.
//
// The law card (sectorLawPresenter) opens a window when it prints a charge for a collision kill;
// the standing toast owner (floatingText) hands every faction:repChanged to `take()` first. A
// kill-caused standing change inside the window folds into the card; anything else (trade,
// missions, a change outside the window) is not taken and keeps its toast. Presentation only:
// what standing the kill moves is decided by factions.js, untouched.
import { FACTION_META } from '../data/factions.js';
import { shouldHideOwnRepDelta } from '../story/endings/publicIdentity.js';

/** Game seconds after a charge during which its own standing changes still belong to it. */
export const STANDING_FOLD_WINDOW_S = 1.0;

const FACTION_BY_ID = new Map(FACTION_META.map((f) => [f.id, f]));
const folds = new WeakMap();

/** The faction owner's reasons for standing a kill moves (own kill, rival approval, discovery). */
export function isKillStandingReason(reason) {
  return /^(spillover:)?kill_/.test(String(reason || ''));
}

function factionShortName(id) {
  const fac = FACTION_BY_ID.get(id);
  return fac ? fac.short : String(id || 'Unknown');
}

/** `Standing: +6 Pitborn, +6 Vael` — one line, deltas summed per faction in first-seen order. */
export function standingFoldLine(entries, hideDelta = false) {
  const sums = new Map();
  for (const entry of entries || []) {
    const delta = Math.round(Number(entry && entry.delta) || 0);
    if (!entry || !entry.factionId || !delta) continue;
    sums.set(entry.factionId, (sums.get(entry.factionId) || 0) + delta);
  }
  const parts = [];
  for (const [id, delta] of sums) {
    if (!delta) continue;
    const name = factionShortName(id);
    parts.push(hideDelta ? name : `${delta > 0 ? '+' : ''}${delta} ${name}`);
  }
  if (!parts.length) return '';
  return `${hideDelta ? 'Standing noted' : 'Standing'}: ${parts.join(', ')}`;
}

function createFold() {
  let openedAt = -Infinity;
  let entries = [];
  const listeners = new Set();
  const notify = () => { for (const fn of Array.from(listeners)) fn(); };
  return {
    /** A charge was printed at `simTime`: standing it causes inside the window folds into its card. */
    open(simTime) {
      openedAt = Number(simTime) || 0;
      entries = [];
    },
    reset() {
      openedAt = -Infinity;
      entries = [];
    },
    /** True when this standing change belongs to the open incident (the caller shows no toast). */
    take(simTime, payload) {
      if (!payload || !payload.delta || !isKillStandingReason(payload.reason)) return false;
      const now = Number(simTime) || 0;
      if (now < openedAt || now - openedAt > STANDING_FOLD_WINDOW_S) return false;
      entries.push({ factionId: payload.factionId, delta: payload.delta });
      notify();
      return true;
    },
    line(state) {
      return standingFoldLine(entries, shouldHideOwnRepDelta(state));
    },
    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
  };
}

/** The fold shared by everything on this bus; the card and the toast owner reach the same one. */
export function lawStandingFoldFor(bus) {
  if (!bus || (typeof bus !== 'object' && typeof bus !== 'function')) return createFold();
  let fold = folds.get(bus);
  if (!fold) {
    fold = createFold();
    folds.set(bus, fold);
  }
  return fold;
}
