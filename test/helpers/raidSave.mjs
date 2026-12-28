// Adventure raid save continuity, setting on and off, through saveSystem's real entry
// points: manual saveAsync (saveSystem.js:334 bus route target, :1194), autosave
// requestAutosave (:1742) behind the calm gate in _flushAutosave (:1857), unload-home
// push _maybePushUnloadHome (:601, driven by update :588), exit save
// requestExitAutosave (:1720) / prepareForQuit (:485). Facts are logged as FACT lines;
// report tables in REPORT.md come from these numbers. raid() is reused from
// test/battle-core/lightPacks.test.mjs (same boot, stay, kill, slots helpers).
// Load-twice fresh hosts need the shared file store injected the way
// test/helpers/campaignStore.mjs does for createSimulation hosts.
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { bootSimHost } from '../../scripts/test-kit/simHost.mjs';
import { createSaveFileHost } from '../../scripts/lib/saveFileHost.cjs';
import { createSaveFileStore } from '../../src/save/store/saveFileStore.js';
import { scalarHitToDamagePacket } from '../../src/combat/damage.js';
import { placeEntity } from '../../src/sim/runtime/simScenarioDriver.js';
import * as L from '../../src/core/battle/battleLayout.js';

export const SECTOR = 'sector_sker_haven';
export const RAID = 'r7_raid';
export const HERE = dirname(fileURLToPath(import.meta.url));
export const TIMEOUT = 15 * 60 * 1000;
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function diskStore() {
  const root = await mkdtemp(join(HERE, '.raid-save-store-'));
  const { request } = createSaveFileHost(root);
  return { root, store: createSaveFileStore(request), cleanup: () => rm(root, { recursive: true, force: true }) };
}

export function wireTally(h, s) {
  const tally = { money: 0, xp: 0, dead: 0, credited: 0, shipKills: 0, causes: {} };
  h.bus.on('economy:grantCredits', (p) => { if (/^(kill|bounty|loot)/.test(p.reason)) tally.money += p.amount; });
  h.bus.on('pilot:xpEarned', (p) => { tally.xp += p.xp; });
  h.bus.on('light:killed', (p) => {
    tally.dead += p.removedCount; tally.credited += p.count;
    for (const r of p.rows) tally.causes[r.cause] = (tally.causes[r.cause] || 0) + 1;
  });
  h.bus.on('entity:killed', (p) => { if (p.killerId === s.playerId) tally.shipKills++; });
  return tally;
}

export function facts(h, s, helpers, tally, label) {
  const live = s.encounterDirector?.live?.[RAID] || null;
  const battle = h.registry.get('battle');
  const t = helpers.lightTable();
  const held = s.entityList.filter((e) => e.data?.lightRow)
    .map((e) => ({ id: e.id, slot: e.data.lightRow.slot, gen: e.data.lightRow.gen }));
  const heldId = held[0]?.id ?? null;
  const attachments = Object.values(s.combat?.attachments?.byId || {});
  const squad = s.entityList.filter((e) => e.alive && e.type === 'ship' && e.data?.ai?.squadId === RAID);
  const f = {
    label, credits: s.player?.credits, tallyMoney: tally.money, tallyXp: tally.xp,
    credited: tally.credited, deadRows: tally.dead, shipKills: tally.shipKills,
    repReach: s.factions?.faction_reach?.rep,
    phase: live?.phase ?? null, liveIds: live ? [...(live.ids || [])] : null,
    rowsAlive: s.battle?.enemies ?? null, queued: s.battle?.queued ?? null,
    packsActive: battle?.packs?.active ?? null,
    refused: t ? t.world.h[L.H_REFUSED] : null,
    squadAlive: squad.length, squadIds: squad.map((e) => e.id),
    held, tetherTarget: s.player?.tether?.targetId ?? null,
    linesOnHeld: heldId == null ? 0 : attachments.filter((a) => a.targetId === heldId || a.ownerId === heldId).length,
    cargo: s.player?.cargo?.items ? Object.keys(s.player.cargo.items).sort().join(',') : '',
    wrecks: s.entityList.filter((e) => e.alive && e.type === 'wreck').length,
    tick: s.tick,
  };
  console.log('FACT ' + JSON.stringify(f));
  return f;
}

export async function raidHost({ lightSwarm, store }) {
  const h = await bootSimHost({ seed: 4242 });
  await h.enterFlight({ steps: 30 });
  const s = h.state, helpers = h.runtime.getHelpers();
  const save = h.registry.get('save');
  save.helpers.saveFileStore = store;
  s.settings.gameplay.lightSwarm = lightSwarm;
  h.registry.get('world').enterSector(SECTOR);
  await h.step(30);
  const player = s.entities.get(s.playerId);
  player.flags = { ...player.flags, invuln: true };
  const tally = wireTally(h, s);
  const asked = h.registry.get('encounterDirector').requestAuthoredEncounter(
    { shapeId: 'ambush_snare', encounterId: RAID, sectorId: SECTOR, force: true });
  assert.equal(asked.ok, true);
  const ships = () => (s.encounterDirector.live[RAID]?.ids || []).map((id) => s.entities.get(id)).filter((e) => e?.alive);
  const stay = async (seconds, each) => {
    for (let i = 0; i < seconds; i++) {
      const lead = ships()[0];
      if (lead) placeEntity(player, lead.pos.x + 150, lead.pos.z, 0);
      await h.step(60);
      each?.();
    }
  };
  const kill = (target) => helpers.routeCombatDamage({ attackerId: s.playerId, targetId: target.id,
    origin: { kind: 'weapon', id: 'test' }, packet: scalarHitToDamagePacket({ damage: 1e6, damageType: 'kinetic',
      pos: target.pos, source: { kind: 'weapon', id: 'test' } }) });
  const slots = () => {
    const t = helpers.lightTable(), out = [];
    for (let i = 0; t && i < t.world.h[L.H_BHIGH]; i++) if (t.world.mark.CLASS[i] === L.ENEMY) out.push(i);
    return out;
  };
  // pack.left has no accessor (lightPacks.js:120): left==0 observed as flat row
  // count for 3 s with an empty queue and no refused births.
  const waitPlateau = async () => {
    let peak = 0, flat = 0, last = -1;
    for (let sec = 0; sec < 120; sec++) {
      await stay(1);
      const en = s.battle?.enemies || 0;
      peak = Math.max(peak, en);
      flat = en >= 100 && en === last && (s.battle?.queued || 0) === 0 ? flat + 1 : 0;
      last = en;
      if (flat >= 3) break;
    }
    return { peak, leftProbe: `rows flat=${flat} queued=${s.battle?.queued} refused=${helpers.lightTable()?.world.h[L.H_REFUSED]}` };
  };
  const grab = () => {
    const t = helpers.lightTable(), slot = slots()[0];
    if (slot == null) return null;
    const gen = t.world.mark.GEN[slot];
    const body = h.registry.get('battle').bodies.take(`light:${slot}:${gen}`);
    return body ? { body, slot, gen, id: body.id } : null;
  };
  return { h, s, helpers, save, player, tally, ships, stay, kill, slots, waitPlateau, grab };
}

export async function freshLoad(store, slot) {
  const h = await bootSimHost({ seed: 4242 });
  await h.enterFlight({ steps: 30 });
  const s = h.state, helpers = h.runtime.getHelpers();
  const save = h.registry.get('save');
  save.helpers.saveFileStore = store;
  const tally = wireTally(h, s);
  const ok = await save.loadAsync(slot);
  console.log('FACT freshLoad', slot, 'ok=', ok, 'mode=', h.state.mode);
  assert.equal(ok, true, `loadAsync(${slot})`);
  if (h.state.mode === 'loading') {
    const { applyLaneMode } = await import('../../src/core/simLaneCommands.js');
    applyLaneMode(h.state, h.bus, 'flight');
  }
  await h.step(2); // battle._publish lands rowsAlive=0 instead of null
  return { h, s: h.state, helpers, save, tally };
}

// Load an envelope object and save again with no sim step in between (for the double-save check).
export async function loadNoStep(envelope) {
  const h = await bootSimHost({ seed: 4242 });
  await h.enterFlight({ steps: 30 });
  const save = h.registry.get('save');
  const tally = wireTally(h, h.state);
  assert.equal((await h.reload(envelope)).ok, true, 'no-step load');
  return { h, s: h.state, helpers: h.runtime.getHelpers(), save, tally };
}

export async function finishLoaded(ctx, label) {
  const { h, s, helpers, tally } = ctx;
  const squad = s.entityList.filter((e) => e.alive && e.type === 'ship' && e.data?.ai?.squadId === RAID);
  for (const e of squad) {
    helpers.routeCombatDamage({ attackerId: s.playerId, targetId: e.id,
      origin: { kind: 'weapon', id: 'test' }, packet: scalarHitToDamagePacket({ damage: 1e6, damageType: 'kinetic',
        pos: e.pos, source: { kind: 'weapon', id: 'test' } }) });
    await h.step(2);
  }
  await h.step(60 * 15);
  return facts(h, s, helpers, tally, label);
}

export const threat = (f) => (f.rowsAlive || 0) + (f.queued || 0); // + pack.left, 0 by the plateau probe

export async function story(r, { rows = true } = {}) {
  const log = {};
  if (rows) {
    const w = await r.waitPlateau();
    assert.ok(w.peak >= 100, `peak rows ${w.peak}`);
    log.reached = facts(r.h, r.s, r.helpers, r.tally, 'reached-100-rows');
    const t = r.helpers.lightTable();
    for (const i of r.slots().slice(0, 40)) t.hit(i, 1e6, L.C_SHOT, true);
    await r.h.step(3);
    log.kill40 = facts(r.h, r.s, r.helpers, r.tally, 'killed-~40-rows');
  } else {
    await r.stay(15);
    log.reached = facts(r.h, r.s, r.helpers, r.tally, 'off-fighting');
  }
  const lead = r.ships()[0];
  assert.ok(lead, 'a full raider to kill');
  r.kill(lead);
  await r.h.step(3);
  log.killShip = facts(r.h, r.s, r.helpers, r.tally, 'killed-one-full-raider');
  assert.ok(r.tally.money > 0 || r.s.player.credits > 5000, 'the ship kill paid');
  if (rows) {
    const g = r.grab();
    assert.ok(g, 'grabbed a row');
    log.grabbed = g;
    log.held = facts(r.h, r.s, r.helpers, r.tally, 'holding-one-row');
  }
  log.beforeSave = facts(r.h, r.s, r.helpers, r.tally, 'before-save');
  return log;
}

// Should-hold continuity, asserted on the facts a route measured. Rows still in the fight are saved and come back free; a held row
// is written from its body and is not held after the load (threat equality is
// what proves it survived: its count is inside rowsAlive).
export function shouldHold(route, before, after) {
  assert.equal(threat(after), threat(before),
    `${route} threat: before save rows+queued+left=${threat(before)} (rows=${before.rowsAlive} queued=${before.queued}), after load=${threat(after)} (rows=${after.rowsAlive} queued=${after.queued})`);
  if (before.held.length) {
    assert.equal(after.held.length, 0,
      `${route} held row comes back free: before=${JSON.stringify(before.held)} after=${JSON.stringify(after.held)} rowsAlive=${after.rowsAlive}`);
  }
  assert.equal(after.credits, before.credits, `${route} no reward paid twice`);
  assert.equal(after.linesOnHeld, 0, `${route} no dangling rope`);
}
