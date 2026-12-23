// SIM-DARE-WATCH: the sim watches the run's one dare and says when it breaks or is kept.
// Read-only over the run. It emits swarm:dareBroken or swarm:dareKept, once a run, and nothing for a
// run that took no dare. survivalAnnounce owns it (and speaks the verdict in Kiln's words).
import { SWARM_DARE_BY_ID } from '../data/swarmDares.js';

/** Facts the round ledger publishes. A dare on any other sum cannot be judged, so it is not offered. */
const COUNTED = new Set(['freightKills', 'crusherKills', 'roomKills', 'timeS']);

/** A dare the slip may offer: watched or counted on facts this build publishes. Set dares are the
 *  Threat chips beside them. */
export function dareIsWatched(dare) {
  return dare.cls === 'watched'
    || (dare.cls === 'count' && (!!dare.rule.clear || COUNTED.has(dare.rule.sum)));
}

export function createDareWatch({ bus, state }) {
  let live = null;
  const offs = [];
  const on = (event, fn) => { const off = bus.on(event, (p) => fn(p || {})); if (off) offs.push(off); };
  const mine = (id) => id != null && id === state.playerId;
  const watches = (name) => live && [].concat(live.def.rule.on || []).includes(name);

  function verdict(kept, extra = null) {
    const { def } = live;
    live = null;
    bus.emit(kept ? 'swarm:dareKept' : 'swarm:dareBroken', { dareId: def.id, wave: state.run?.wave, ...extra });
  }
  const broke = () => verdict(false);

  on('run:started', () => {
    const def = SWARM_DARE_BY_ID[state.run?.telemetry?.swarmTerms?.dare];
    live = def && dareIsWatched(def) ? { def, sum: 0, taps: 0, lastBranch: null } : null;
  });
  on('run:ended', () => { live = null; });
  on('combat:fire', (p) => { if (watches('fire') && mine(p.ownerId)) broke(); });
  on('telekinesis:cast', () => { if (watches('cast')) broke(); });
  on('fields:deployed', (p) => { if (watches('field') && (p.isPlayer === true || mine(p.sourceId))) broke(); });
  on('tether:latched', (p) => { if (watches('latch') && (p.sourceId == null || mine(p.sourceId))) broke(); });
  // combat:damage hands out a reused record: read the number now and keep nothing. Only damage that
  // reached the hull counts; a shield hit does not.
  on('combat:damage', (p) => {
    if (watches('hullHit') && (p.isPlayer === true || mine(p.targetId)) && p.hullDamage > 0) broke();
  });
  on('swarm:floorPadBought', (p) => {
    if (!watches('buy')) return;
    const { kind, max } = live.def.rule;
    if (kind && p.kind !== kind) return;
    live.taps += 1;
    if (max == null || live.taps > max) broke();
  });
  on('run:pilotCardChosen', (p) => {
    if (watches('card')) return broke();
    if (!watches('sameBranch')) return undefined;
    const branch = typeof p.branch === 'string' && p.branch ? p.branch : null;
    if (branch && branch === live.lastBranch) return broke();
    live.lastBranch = branch;
    return undefined;
  });
  on('swarm:roundFacts', ({ wave, facts }) => {
    if (!live || !facts || !(wave <= live.def.wonAt)) return undefined;
    const { rule, wonAt } = live.def;
    const order = facts.killOrder || [];
    if (rule.on === 'facts'
      && (facts.gunKills > rule.gunKillsMax || facts.ordnanceKills > rule.ordnanceKillsMax)) return broke();
    if (wave === 5 && (rule.on === 'bossBy' || rule.on === 'bossLast')) {
      const at = order.findIndex((k) => k.boss === true);
      if (rule.on === 'bossBy' ? at < 0 || order[at].by === null : at >= 0 && at < order.length - 1) return broke();
    }
    if (rule.sum) live.sum += Number(facts[rule.sum]) || 0;
    if (wave !== wonAt) return undefined;
    const met = !rule.sum || (rule.atLeast != null ? live.sum >= rule.atLeast : live.sum <= rule.atMost);
    return verdict(met, met ? null : { missed: true });
  });

  return { destroy() { for (const off of offs) off(); offs.length = 0; live = null; } };
}
