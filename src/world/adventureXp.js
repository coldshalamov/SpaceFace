// Adventure experience sources (FIRST HOUR, 2026-11-21; design/overhaul/06 §2.3).
//
// Adventure used to give no experience at all (runSession.award refuses the Adventure run).
// This module is the single place that turns what the pilot DOES in Adventure into experience:
// it listens to the existing sim receipts and emits one event,
//
//   pilot:xpEarned { xp, source, label }
//
// which the progression owner (runSession / the Pilot Tree) banks and levels. Nothing here
// writes player state. Deterministic: event-driven only, no wall time, no randomness.
//
// Scale (agreed with the progression lead): a fighter kill ~10, a job ~60, a sale ~1 per 100 cr
// of profit, a discovery ~40; hauling and mining pay small, steady amounts so the first mining
// loop visibly moves the bar.
import { claimLightKills, wholeShare } from '../combat/rewardEligibility.js';

export const XP = Object.freeze({
  killMin: 5,
  killPerHull: 1 / 15,      // a 150-hull fighter ≈ 10
  killMax: 80,
  bossKill: 150,
  jobBase: 40,
  jobPerCr: 1 / 200,        // a 4,000 cr job ≈ 60
  jobMax: 200,
  haulPerDelivery: 12,
  minePerUnits: 10,         // 1 XP per 10 units of ore that reach the hold…
  mineBatchXp: 3,           // …paid in batches of 3 XP so the bar ticks, not the toast feed
  salePerCr: 1 / 100,
  saleMax: 150,
  poiDiscovery: 15,
  poiSectorCap: 60,
  sectorDiscovery: 60,
});
export const ADVENTURE_XP = XP;

import { counted } from '../core/numberFormat.js';
import { traderSaleXpMult } from '../data/pilotWork.js';

function adventureLive(state) {
  if (!state || state.mode === 'menu') return false;
  const run = state.run;
  // Swarm and lab runs own their own XP path; Adventure is everything else.
  if (run && (run.kind === 'survival' || run.kind === 'lab') && run.phase !== 'inactive') return false;
  if (state.physicsVenueSession) return false;
  return true;
}

// The same world can reinstall its listeners while a dead hull awaits sweep.
// Keep the claim with that world and body, without retaining either after removal.
const creditedShips = new WeakMap();

export function installAdventureXp(owner) {
  const state = owner.state;
  const bus = owner.bus;
  if (!state || !bus || typeof bus.on !== 'function') return [];
  let paid = creditedShips.get(state);
  if (!paid) creditedShips.set(state, paid = new WeakSet());
  let mineUnits = 0;
  // W4: the per-sector scan cap persists on the save — the store lives in
  // state.world.discovery.poiXpBySector so a reload remembers a swept sector. Bare unit-test
  // mocks without state.world fall back to a closure store.
  const fallbackPoiXp = {};
  const fallbackCapNotified = {};
  function poiXpStore() {
    const world = state.world;
    if (world && typeof world === 'object') {
      if (!world.discovery || typeof world.discovery !== 'object') world.discovery = {};
      if (!world.discovery.poiXpBySector || typeof world.discovery.poiXpBySector !== 'object') {
        world.discovery.poiXpBySector = {};
      }
      return world.discovery.poiXpBySector;
    }
    return fallbackPoiXp;
  }
  function poiCapNotifiedStore() {
    const world = state.world;
    if (world && typeof world === 'object') {
      if (!world.discovery || typeof world.discovery !== 'object') world.discovery = {};
      if (!world.discovery.poiCapNotified || typeof world.discovery.poiCapNotified !== 'object') {
        world.discovery.poiCapNotified = {};
      }
      return world.discovery.poiCapNotified;
    }
    return fallbackCapNotified;
  }
  const earn = (xp, source, label) => {
    const amount = Math.max(0, Math.round(xp));
    if (amount <= 0 || !adventureLive(state)) return;
    bus.emit('pilot:xpEarned', { xp: amount, source, label });
  };
  const unsubs = [];
  unsubs.push(bus.on('entity:killed', (p) => {
    if (!p || p.killerId == null || p.killerId !== state.playerId || !adventureLive(state)) return;
    const e = state.entities && state.entities.get(p.id);
    if (!e || e.alive !== false || e.id === state.playerId || e.type !== 'ship' || paid.has(e)) return;
    if (e.team === 0 && !(e.data && e.data.ai && e.data.ai.hostile)) return; // no XP for killing your own side
    paid.add(e);
    const d = e.data || {};
    if (d.boss) return earn(XP.bossKill, 'kill', `Destroyed ${d.name || e.name || 'the boss'}`);
    const hull = Number(e.hullMax) || 150;
    const xp = Math.min(XP.killMax, Math.max(XP.killMin, hull * XP.killPerHull));
    earn(xp, 'kill', `Destroyed ${d.name || e.name || 'a hostile'}`);
  }));
  // Light bodies have no hull to read: each carries its share of the fighter it stands for.
  unsubs.push(bus.on('light:killed', (p) => {
    if (!claimLightKills(state, p, 'xp')) return;
    let xp = 0;
    for (const row of p?.rows || []) if (row.credited && row.xp > 0) xp += wholeShare(row.xp, row.turn);
    earn(xp, 'kill', 'Cut down a swarm');
  }));
  unsubs.push(bus.on('mission:completed', (p) => {
    if (!p) return;
    const reward = Number(p.rewardCr) || 0;
    const xp = Math.min(XP.jobMax, XP.jobBase + reward * XP.jobPerCr);
    earn(xp, 'job', 'Job done');
  }));
  unsubs.push(bus.on('cargo:delivered', (p) => {
    // A contract haul the pilot carried in (yard courier pods emit the same receipt without a job).
    if (!p || p.missionId == null) return;
    earn(XP.haulPerDelivery, 'haul', 'Cargo delivered');
  }));
  unsubs.push(bus.on('mining:yield', (p) => {
    if (!p || p.minerId == null || p.minerId !== state.playerId) return;
    const qty = Number.isFinite(p.acceptedAmount) ? p.acceptedAmount : Number(p.qty) || 0;
    if (qty <= 0) return;
    mineUnits += qty;
    const batchUnits = XP.minePerUnits * XP.mineBatchXp;
    if (mineUnits >= batchUnits) {
      const batches = Math.floor(mineUnits / batchUnits);
      mineUnits -= batches * batchUnits;
      earn(batches * XP.mineBatchXp, 'mine', `Mined ${counted(batches * batchUnits, 'unit')} of ore`);
    }
  }));
  unsubs.push(bus.on('economy:tradeCompleted', (p) => {
    if (!p || p.side !== 'sell') return;
    const profit = Number(p.profit);
    if (!(profit > 0)) return;
    const xp = Math.min(XP.saleMax, Math.max(1, profit * XP.salePerCr * traderSaleXpMult(state)));
    earn(xp, 'sale', `Sold ${counted(Number(p.qty) || 0, 'unit')} for ${Math.round(profit)} cr profit`);
  }));
  unsubs.push(bus.on('poi:discovered', (p) => {
    // Swarm owns no Adventure stores: no survey cap is created (or paid) outside Adventure.
    if (!adventureLive(state)) return;
    // W4-5: one sector's scan can never pay more than poiSectorCap — a blanket sweep is a
    // survey, not a level.
    const sectorId = (p && p.sectorId) || (state.world && state.world.currentSectorId) || '_unknown';
    const store = poiXpStore();
    const banked = Number(store[sectorId]) || 0;
    const remaining = Math.max(0, XP.poiSectorCap - banked);
    const grant = Math.min(XP.poiDiscovery, remaining);
    if (grant > 0) {
      store[sectorId] = banked + grant;
      earn(grant, 'discovery', 'New place found');
    } else if (remaining <= 0) {
      // W4: the first time a scan finds something new in a capped sector, say why nothing
      // paid — once per sector, never as spam.
      const notified = poiCapNotifiedStore();
      if (!notified[sectorId]) {
        notified[sectorId] = true;
        bus.emit('toast', {
          text: 'Sector fully surveyed — scan elsewhere for more survey XP.',
          kind: 'info', ttl: 4,
        });
      }
    }
  }));
  unsubs.push(bus.on('sector:discovered', () => earn(XP.sectorDiscovery, 'discovery', 'New sector charted')));
  unsubs.push(bus.on('game:newGame', () => {
    mineUnits = 0;
    // Clear only, never create: Swarm owns no Adventure stores, and this handler runs before
    // the Swarm run exists, so creation here cannot be mode-gated. The stores are created
    // lazily by the Adventure-gated poi handler on the first discovery.
    const discovery = state.world && state.world.discovery;
    if (discovery && typeof discovery === 'object') {
      for (const store of [discovery.poiXpBySector, discovery.poiCapNotified]) {
        if (store && typeof store === 'object') for (const key of Object.keys(store)) delete store[key];
      }
    }
  }));
  return unsubs;
}
