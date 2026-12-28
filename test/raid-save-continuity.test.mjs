// Adventure raid save continuity, setting on and off, through saveSystem's real entry
// points: manual saveAsync (saveSystem.js:334 bus route target, :1194), autosave
// requestAutosave (:1742) behind the calm gate in _flushAutosave (:1857), unload-home
// push _maybePushUnloadHome (:601, driven by update :588), exit save
// requestExitAutosave (:1720) / prepareForQuit (:485). Facts are logged as FACT lines;
// report tables in REPORT.md come from these numbers. raid() is reused from
// test/battle-core/lightPacks.test.mjs (same boot, stay, kill, slots helpers).
// Load-twice fresh hosts need the shared file store injected the way
// test/helpers/campaignStore.mjs does for createSimulation hosts.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { bootSimHost } from '../scripts/test-kit/simHost.mjs';
import { createSaveFileHost } from '../scripts/lib/saveFileHost.cjs';
import { createSaveFileStore } from '../src/save/store/saveFileStore.js';
import { scalarHitToDamagePacket } from '../src/combat/damage.js';
import { placeEntity } from '../src/sim/runtime/simScenarioDriver.js';
import * as L from '../src/core/battle/battleLayout.js';

const SECTOR = 'sector_sker_haven';
const RAID = 'r7_raid';
const HERE = dirname(fileURLToPath(import.meta.url));
const TIMEOUT = 15 * 60 * 1000;
const measured = {}; // filled by the measurement tests, read by the todo tests below
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function diskStore() {
  const root = await mkdtemp(join(HERE, '.raid-save-store-'));
  const { request } = createSaveFileHost(root);
  return { root, store: createSaveFileStore(request), cleanup: () => rm(root, { recursive: true, force: true }) };
}

function wireTally(h, s) {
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

function facts(h, s, helpers, tally, label) {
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

async function raidHost({ lightSwarm, store }) {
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

async function freshLoad(store, slot) {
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
    const { applyLaneMode } = await import('../src/core/simLaneCommands.js');
    applyLaneMode(h.state, h.bus, 'flight');
  }
  await h.step(2); // battle._publish lands rowsAlive=0 instead of null
  return { h, s: h.state, helpers, save, tally };
}

// Load an envelope object and save again with no sim step in between (for the double-save check).
async function loadNoStep(envelope) {
  const h = await bootSimHost({ seed: 4242 });
  await h.enterFlight({ steps: 30 });
  const save = h.registry.get('save');
  const tally = wireTally(h, h.state);
  assert.equal((await h.reload(envelope)).ok, true, 'no-step load');
  return { h, s: h.state, helpers: h.runtime.getHelpers(), save, tally };
}

async function finishLoaded(ctx, label) {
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

const threat = (f) => (f.rowsAlive || 0) + (f.queued || 0); // + pack.left, 0 by the plateau probe

async function story(r, { rows = true } = {}) {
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

test('ON manual route: raid story, saveAsync, two fresh loads, finish both', { timeout: TIMEOUT }, async () => {
  const disk = await diskStore();
  let a, b, c, g2, g3;
  try {
    a = await raidHost({ lightSwarm: true, store: disk.store });
    const log = await story(a);
    const saved = await a.save.saveAsync('quick', { reason: 'manual' });
    assert.equal(saved, true);
    const text = await a.save.exportSlotAsync('quick');
    assert.ok(text && !text.includes('lightRow'), 'held body is not in the envelope');
    const env = JSON.parse(text);
    const envSquad = (env.data.entities?.persistent || []).filter((e) => e.data?.ai?.squadId === RAID);
    console.log('FACT env encounterDirector keys', JSON.stringify(Object.keys(env.data.encounterDirector || {})),
      'entities nextEntityId', env.data.entities?.nextEntityId,
      'persistent total', env.data.entities?.persistent?.length, 'persistent squad rows', envSquad.length,
      envSquad.map((e) => e.id));
    a.h.dispose();

    b = await freshLoad(disk.store, 'latest');
    const load1 = facts(b.h, b.s, b.helpers, b.tally, 'manual-load1');
    assert.equal(b.tally.money + b.tally.xp + b.tally.credited, 0, 'loading pays nothing');
    const end1 = await finishLoaded(b, 'manual-load1-end');
    b.h.dispose();

    c = await freshLoad(disk.store, 'latest');
    const load2 = facts(c.h, c.s, c.helpers, c.tally, 'manual-load2');
    const end2 = await finishLoaded(c, 'manual-load2-end');
    c.h.dispose();

    for (const [name, after] of [['load1', load1], ['load2', load2]]) {
      assert.equal(after.credits, log.beforeSave.credits, `${name} credits carry`);
      assert.equal(after.repReach, log.beforeSave.repReach, `${name} standing carries`);
      assert.ok(after.squadAlive <= log.beforeSave.squadAlive, `${name} dead raider stays dead (squad ${log.beforeSave.squadAlive} -> ${after.squadAlive})`);
      assert.equal(after.cargo, log.beforeSave.cargo, `${name} cargo carries`);
      assert.equal(after.linesOnHeld, 0, `${name} no dangling line`);
    }
    assert.equal(end1.squadAlive + end2.squadAlive, 0, 'finished in both hosts');

    // Load of the first load's own save: load env, save again without a step, load that, save again
    // without a step. The two later sections are equal and alive + to come is unchanged.
    const sec1 = env.data.lightPacks;
    const p1 = sec1?.packs?.find((p) => p.id === RAID);
    assert.ok(p1, 'the raid pack is in the manual save');
    g2 = await loadNoStep(env);
    const env2 = g2.save.serialize('again');
    const sec2 = env2.data.lightPacks;
    const p2 = sec2?.packs?.find((p) => p.id === `saved:${RAID}`);
    assert.ok(p2, 'restored pack id gains one saved: prefix');
    assert.deepEqual(p2.rows, p1.rows, 'rows identical after load + save without a step');
    assert.equal(p2.left, p1.left, 'to-come unchanged');
    assert.equal(p2.wave, p1.wave);
    assert.ok(Math.abs(p2.wait - p1.wait) <= 0.02, 'wait carries across the load');
    g2.h.dispose(); g2 = null;
    g3 = await loadNoStep(env2);
    const sec3 = g3.save.serialize('again2').data.lightPacks;
    assert.deepEqual(sec3, sec2, 'the two sections are equal');
    await g3.h.step(2);
    const afterG3 = facts(g3.h, g3.h.state, g3.helpers, g3.tally, 'manual-load-of-load');
    assert.equal(threat(afterG3), threat(log.beforeSave), 'alive + to come unchanged through both loads');
    assert.equal(afterG3.held.length, 0, 'no row comes back held');
    assert.equal(g3.tally.money + g3.tally.xp + g3.tally.credited, 0, 'loading pays nothing');

    measured.manual = { before: log.beforeSave, load1, load2, end1, end2 };
  } finally {
    a?.h.dispose(); b?.h.dispose(); c?.h.dispose(); g2?.h.dispose(); g3?.h.dispose();
    await disk.cleanup();
  }
});

async function waitAutoSlot(save, seen) {
  for (let i = 0; i < 200; i++) {
    const keys = Object.keys(await save.listSlots()).filter((k) => /:auto(-2|-3)?$/.test(k) && !seen.has(k));
    if (keys.length) return keys[0];
    await sleep(150);
  }
  return null;
}

test('ON autosave and exit routes: calm refusal in the fight, then the allowed saves', { timeout: TIMEOUT }, async () => {
  const disk = await diskStore();
  let a, b, c;
  try {
    a = await raidHost({ lightSwarm: true, store: disk.store });
    // Calm baseline before the raid request would race the story; instead the
    // raid starts here, then the player steps out of hostile range for the
    // first allowed autosave below. Refusal proof uses the pre-fight slot:
    // manual-save one calm snapshot first by parking far from every ship.
    const lead0 = a.ships()[0];
    placeEntity(a.player, lead0.pos.x + 8000, lead0.pos.z + 8000, 0);
    await a.h.step(2);
    assert.equal(a.save.requestAutosave('probe', { force: true }), true);
    const baseKey = await waitAutoSlot(a.save, new Set());
    assert.ok(baseKey, 'calm baseline autosave landed');
    const baseText = await a.save.exportSlotAsync(baseKey);
    const baseKeys = Object.keys(await a.save.listSlots()).sort().join(',');
    console.log('FACT baseline auto slot', baseKey, 'bytes', baseText.length);

    const log = await story(a);
    const calmFight = a.save._autosaveCalm?.();
    console.log('FACT calm gate in fight', JSON.stringify(calmFight));
    assert.equal(a.save.requestAutosave('mission', { force: true }), true, 'autosave accepted, gated at flush');
    a.s.meta.playtimeS = (a.s.meta.playtimeS || 0) + 90; // unload-home push comes due
    a.save.update(1 / 60, a.s);
    await a.stay(3);
    await sleep(1500);
    const fightText = await a.save.exportSlotAsync(baseKey);
    const fightKeys = Object.keys(await a.save.listSlots()).sort().join(',');
    console.log('FACT auto slot after fight attempts bytes', fightText?.length, 'same bytes', fightText === baseText, 'keys same', fightKeys === baseKeys);
    assert.equal(fightText, baseText, 'refused autosave leaves the slot byte-for-byte');
    assert.equal(fightKeys, baseKeys, 'no new autosave slot during the fight');

    const lead = a.ships()[0];
    placeEntity(a.player, lead.pos.x + 8000, lead.pos.z + 8000, 0);
    await a.h.step(2);
    await sleep(1200);
    const autoKey = await waitAutoSlot(a.save, new Set([baseKey]));
    assert.ok(autoKey, 'first allowed autosave lands once calm');
    const autoFacts = facts(a.h, a.s, a.helpers, a.tally, 'at-allowed-autosave');
    console.log('FACT allowed auto slot', autoKey);

    await a.stay(1);
    const g2 = a.grab();
    const exitFacts = facts(a.h, a.s, a.helpers, a.tally, 'before-exit-save');
    const seen = new Set(Object.keys(await a.save.listSlots()));
    const exited = await a.save.requestExitAutosave({ paced: true });
    assert.equal(await exited, true, 'exit save bypasses the calm gate');
    const exitKey = (Object.keys(await a.save.listSlots()).filter((k) => !seen.has(k)))[0]
      || [...seen].filter((k) => k !== baseKey && k !== autoKey)[0];
    console.log('FACT exit slot', exitKey, 'regrabbed', g2 && g2.id);
    a.h.dispose();

    b = await freshLoad(disk.store, autoKey);
    const autoLoad = facts(b.h, b.s, b.helpers, b.tally, 'autosave-load');
    const autoEnd = await finishLoaded(b, 'autosave-end');
    b.h.dispose();
    c = await freshLoad(disk.store, exitKey);
    const exitLoad = facts(c.h, c.s, c.helpers, c.tally, 'exit-load');
    const exitEnd = await finishLoaded(c, 'exit-end');
    c.h.dispose();

    for (const [name, before, after] of [['autosave', autoFacts, autoLoad], ['exit', exitFacts, exitLoad]]) {
      assert.equal(after.credits, before.credits, `${name} credits carry`);
      assert.equal(after.repReach, before.repReach, `${name} standing carries`);
      assert.ok(after.squadAlive <= before.squadAlive, `${name} dead stays dead (squad ${before.squadAlive} -> ${after.squadAlive})`);
    }
    measured.autosave = { before: autoFacts, load: autoLoad, end: autoEnd, calmFight, heldDemoted: log.beforeSave.held };
    measured.exit = { before: exitFacts, load: exitLoad, end: exitEnd };
  } finally {
    a?.h.dispose(); b?.h.dispose(); c?.h.dispose();
    await disk.cleanup();
  }
});

test('OFF reference: same story with the setting off, manual route', { timeout: TIMEOUT }, async () => {
  const disk = await diskStore();
  let a, b, c;
  try {
    a = await raidHost({ lightSwarm: false, store: disk.store });
    const log = await story(a, { rows: false });
    assert.equal(threat(log.beforeSave), 0);
    assert.equal(log.beforeSave.packsActive, false);
    console.log('FACT off saving via saveAsync');
    assert.equal(await a.save.saveAsync('quick', { reason: 'manual' }), true);
    const text = await a.save.exportSlotAsync('quick');
    console.log('FACT off export len', text && text.length);
    const env = JSON.parse(text);
    const envSquad = (env.data.entities?.persistent || []).filter((e) => e.data?.ai?.squadId === RAID);
    console.log('FACT off env encounterDirector keys', JSON.stringify(Object.keys(env.data.encounterDirector || {})),
      'persistent squad rows', envSquad.length, envSquad.map((e) => e.id));
    a.h.dispose();
    b = await freshLoad(disk.store, 'latest');
    const load1 = facts(b.h, b.s, b.helpers, b.tally, 'off-load1');
    const end1 = await finishLoaded(b, 'off-load1-end');
    b.h.dispose();
    c = await freshLoad(disk.store, 'latest');
    const load2 = facts(c.h, c.s, c.helpers, c.tally, 'off-load2');
    const end2 = await finishLoaded(c, 'off-load2-end');
    c.h.dispose();
    for (const [name, after] of [['load1', load1], ['load2', load2]]) {
      assert.equal(after.credits, log.beforeSave.credits, `${name} credits carry`);
      assert.equal(after.repReach, log.beforeSave.repReach, `${name} standing carries`);
      assert.ok(after.squadAlive <= log.beforeSave.squadAlive, `${name} dead stays dead (squad ${log.beforeSave.squadAlive} -> ${after.squadAlive})`);
      assert.equal(threat(after), threat(log.beforeSave), `${name} threat carries`);
      assert.equal(after.held.length, 0, `${name} nothing held`);
      assert.equal(after.linesOnHeld, 0, `${name} no dangling line`);
    }
    assert.equal(end1.squadAlive + end2.squadAlive, 0, 'finished in both hosts');
    measured.off = { before: log.beforeSave, load1, load2, end1, end2 };
  } finally {
    a?.h.dispose(); b?.h.dispose(); c?.h.dispose();
    await disk.cleanup();
  }
});

test('corrupt load during a raid leaves it intact; a new world starts clean', { timeout: TIMEOUT }, async () => {
  const disk = await diskStore();
  let a;
  try {
    a = await raidHost({ lightSwarm: true, store: disk.store });
    await a.waitPlateau();
    const g = a.grab();
    assert.ok(g, 'held a row before the corrupt load');
    const battle = a.h.registry.get('battle');
    const oldTag = battle.packs.tagAt(g.slot, g.gen);
    const intact = facts(a.h, a.s, a.helpers, a.tally, 'corrupt-before');
    assert.equal(await a.save.saveAsync('quick', { reason: 'manual' }), true);
    const text = await a.save.exportSlotAsync('quick');
    const env = JSON.parse(text);
    env.data.player.credits = (env.data.player.credits || 0) + 1; // stale checksum
    const errors = [];
    a.h.bus.on('save:error', (p) => errors.push(p));
    const refused = await a.save.loadEnvelopeFromString(JSON.stringify(env), 'quick');
    const after = facts(a.h, a.s, a.helpers, a.tally, 'corrupt-after');
    console.log('FACT corrupt refused=', refused, 'errors', JSON.stringify(errors));
    assert.equal(refused, false);
    assert.equal(after.rowsAlive, intact.rowsAlive, 'rows intact after corrupt load');
    assert.equal(after.packsActive, true, 'pack intact after corrupt load');
    assert.equal(after.held.length, 1, 'held body intact after corrupt load');
    assert.equal(after.credits, intact.credits, 'no forged credit landed');

    console.log('FACT corrupt segment intact, rebooting');
    await a.h.reboot();
    console.log('FACT rebooted, entering flight');
    await a.h.enterFlight({ steps: 30 });
    const s2 = a.h.state, helpers2 = a.h.runtime.getHelpers();
    s2.settings.gameplay.lightSwarm = true;
    a.h.registry.get('world').enterSector(SECTOR);
    const tally2 = { money: 0, xp: 0, dead: 0, credited: 0 };
    a.h.bus.on('pilot:xpEarned', (p) => { tally2.xp += p.xp; });
    a.h.bus.on('light:killed', (p) => { tally2.dead += p.removedCount; tally2.credited += p.count; });
    await a.h.step(120);
    const clean = facts(a.h, s2, helpers2, tally2, 'new-world-clean');
    console.log('FACT old tag at reused slot', g.slot, g.gen, battle.packs.tagAt(g.slot, g.gen));
    assert.equal(threat(clean), 0);
    assert.equal(clean.squadAlive, 0);
    assert.equal(clean.held.length, 0);
    assert.equal(clean.packsActive, false, 'no pack or tag survives into the new world');
    assert.equal(battle.packs.tagAt(g.slot, g.gen), null, 'old tag gone with the table');
    assert.equal(tally2.credited + tally2.dead, 0, 'no late row event pays in the new world');

    const asked = a.h.registry.get('encounterDirector').requestAuthoredEncounter(
      { shapeId: 'ambush_snare', encounterId: RAID, sectorId: SECTOR, force: true });
    assert.equal(asked.ok, true);
    const player2 = s2.entities.get(s2.playerId);
    for (let sec = 0; sec < 60 && !(s2.battle?.enemies > 0); sec++) {
      const lead2 = (s2.encounterDirector.live[RAID]?.ids || []).map((id) => s2.entities.get(id)).filter((e) => e?.alive)[0];
      if (lead2) placeEntity(player2, lead2.pos.x + 150, lead2.pos.z, 0);
      await a.h.step(60);
    }
    assert.ok(s2.battle.enemies > 0, 'new raid rows born');
    const t2 = helpers2.lightTable();
    const slot = a.slots()[0], gen = t2.world.mark.GEN[slot];
    const newTag = battle.packs.tagAt(slot, gen);
    console.log('FACT slot reuse', slot, gen, 'oldTag==newTag', newTag === oldTag,
      'old xp/share', oldTag?.xp, oldTag?.share, 'new xp/share', newTag?.xp, newTag?.share);
    assert.notEqual(newTag, oldTag, 'a reused slot is tagged by the new raid, not the old');
    t2.hit(slot, 1e6, L.C_SHOT, true);
    await a.h.step(3);
    console.log('FACT new-world kill tally', JSON.stringify({ credited: tally2.credited, dead: tally2.dead, xp: tally2.xp }));
    assert.ok(tally2.credited >= 1, 'the new row pays its own raid once');
    measured.corrupt = { intact, after, clean };
  } finally {
    a?.h.dispose();
    await disk.cleanup();
  }
});

// Should-hold continuity, asserted on the facts measured above (tests run in
// file order). Rows still in the fight are saved and come back free; a held row
// is written from its body and is not held after the load (threat equality is
// what proves it survived: its count is inside rowsAlive).
function shouldHold(route, before, after) {
  assert.equal(threat(after), threat(before),
    `${route} threat: before save rows+queued+left=${threat(before)} (rows=${before.rowsAlive} queued=${before.queued}), after load=${threat(after)} (rows=${after.rowsAlive} queued=${after.queued})`);
  if (before.held.length) {
    assert.equal(after.held.length, 0,
      `${route} held row comes back free: before=${JSON.stringify(before.held)} after=${JSON.stringify(after.held)} rowsAlive=${after.rowsAlive}`);
  }
  assert.equal(after.credits, before.credits, `${route} no reward paid twice`);
  assert.equal(after.linesOnHeld, 0, `${route} no dangling rope`);
}

test('manual route keeps the raid threat and the held row', () => {
  const m = measured.manual;
  assert.ok(m, 'manual measurement above has not run');
  shouldHold('manual load1', m.before, m.load1);
  shouldHold('manual load2', m.before, m.load2);
});

test('autosave route keeps the raid threat after the allowed save', () => {
  const m = measured.autosave;
  assert.ok(m, 'autosave measurement above has not run');
  shouldHold('autosave', m.before, m.load);
});

test('exit route keeps the raid threat and the held row', () => {
  const m = measured.exit;
  assert.ok(m, 'exit measurement above has not run');
  shouldHold('exit', m.before, m.load);
});
