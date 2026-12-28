// Raid-save edges nobody had tested: Rope/telekinesis holds at save, queued births and the wave
// timer, two raids alive at once, the worker encode lane, damaged-primary recovery, post-load
// replan, the exact pay ledger across saves, and old/swarm-off loads. One fixture shape follows
// test/light-pack-save-host.test.mjs (battle.deserialize + placePacks, seed 4242); the real raid
// start in TWO RAIDS follows test/battle-core/lightPacks.test.mjs raid().
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readdir, writeFile } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { bootSimHost } from '../scripts/test-kit/simHost.mjs';
import { createSaveFileHost } from '../scripts/lib/saveFileHost.cjs';
import { createSaveFileStore } from '../src/save/store/saveFileStore.js';
import { scalarHitToDamagePacket } from '../src/combat/damage.js';
import { placeEntity } from '../src/sim/runtime/simScenarioDriver.js';
import { queryPhysicalBodies } from '../src/combat/physicalEffects.js';
import { handleSaveWorkerRequestAsync, decodeSaveEnvelopeText } from '../src/save/saveWorker.js';
import { fnv1a } from '../src/save/checksum.js';
import * as L from '../src/core/battle/battleLayout.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const SECTOR = 'sector_sker_haven';
const TIMEOUT = 240000;
const r2 = (v) => Math.round(v * 100) / 100;
const r1 = (v) => Math.round(v * 10) / 10;
const clone = (v) => JSON.parse(JSON.stringify(v));

function enemySlots(t) {
  const out = [];
  for (let i = 0; i < t.world.h[L.H_BHIGH]; i++) if (t.world.mark.CLASS[i] === L.ENEMY && !t.dead(i)) out.push(i);
  return out;
}

/** Tagged slots as permanent-number -> {slot, gen, tag}. */
function byNumber(battle, t) {
  const out = new Map();
  for (const i of enemySlots(t)) {
    const tag = battle.packs.tagAt(i, t.world.mark.GEN[i]);
    if (tag) out.set(tag.n, { slot: i, gen: t.world.mark.GEN[i], tag });
  }
  return out;
}

/** One pack's row by permanent number (two packs may both own an n=1). */
function findN(battle, t, packId, n) {
  for (const i of enemySlots(t)) {
    const tag = battle.packs.tagAt(i, t.world.mark.GEN[i]);
    if (tag?.packId === packId && tag.n === n) return { slot: i, gen: t.world.mark.GEN[i], tag };
  }
  return null;
}
const slotsOfPack = (battle, t, packId) => enemySlots(t).filter((i) => battle.packs.tagAt(i, t.world.mark.GEN[i])?.packId === packId);

function wirePay(h) {
  const pay = { grants: [], xp: [], rep: [], kills: [] };
  h.bus.on('economy:grantCredits', (p) => { if (/^(kill|bounty|loot)/.test(p.reason || '')) pay.grants.push({ amount: p.amount, reason: p.reason }); });
  h.bus.on('pilot:xpEarned', (p) => pay.xp.push({ xp: p.xp, source: p.source }));
  h.bus.on('faction:repChanged', (p) => pay.rep.push({ factionId: p.factionId, delta: p.delta, reason: p.reason }));
  h.bus.on('light:killed', (p) => { for (const row of p.rows) pay.kills.push(row); });
  pay.mark = () => ({ grants: pay.grants.length, xp: pay.xp.length, rep: pay.rep.length, kills: pay.kills.length });
  pay.since = (m) => ({
    grants: pay.grants.slice(m.grants), xp: pay.xp.slice(m.xp),
    rep: pay.rep.slice(m.rep), kills: pay.kills.slice(m.kills),
  });
  return pay;
}

async function bootPackless({ store = null } = {}) {
  const h = await bootSimHost({ seed: 4242 });
  await h.enterFlight({ steps: 30 });
  const s = h.state, helpers = h.runtime.getHelpers(), battle = h.registry.get('battle'), save = h.registry.get('save');
  if (store) save.helpers.saveFileStore = store;
  s.settings.gameplay.lightSwarm = true;
  const player = s.entities.get(s.playerId);
  player.flags = { ...player.flags, invuln: true };
  return { h, s, helpers, battle, save, player, px: player.pos.x, pz: player.pos.z };
}

/** Save-section builders (row = [enemyId,x,z,vx,vz,hx,hz,hull,shield,burn,credit,n]). */
function packSection(id, rows, over = {}) {
  return { v: 1, packs: [{ id, factionId: 'faction_reach', share: 0.05, xp: 3.25, cleared: true,
    left: 0, next: rows.length, wave: 1, wait: 30, rows, ...over }] };
}
const row = (enemyId, x, z, hull, n, over = {}) => [enemyId, x, z, over.vx ?? 0, over.vz ?? 0, over.hx ?? 1, over.hz ?? 0,
  hull, over.shield ?? 0, over.burn ?? 0, over.credit ?? 0, n];

function install(battle, section) {
  battle.deserialize(section);
  battle.placePacks();
}

async function reloadOk(h, envelope) {
  const res = await h.reload(clone(envelope));
  assert.equal(res.ok, true, 'reload ok');
  if (h.state.mode === 'loading') {
    const { applyLaneMode } = await import('../src/core/simLaneCommands.js');
    applyLaneMode(h.state, h.bus, 'flight');
  }
  return res;
}

async function findFile(root, name) {
  const found = [];
  const walk = async (dir) => {
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      const p = join(dir, entry.name);
      if (entry.isDirectory()) await walk(p);
      else if (entry.name === name) found.push(p);
    }
  };
  await walk(root);
  return found[0] || null;
}

const killBody = (helpers, s, body) => helpers.routeCombatDamage({ attackerId: s.playerId, targetId: body.id,
  origin: { kind: 'weapon', id: 'test' }, packet: scalarHitToDamagePacket({ damage: 1e6, damageType: 'kinetic',
    pos: body.pos, source: { kind: 'weapon', id: 'test' } }) });

test('1 ROPE: enemy held by the Rope at save returns free with hull/shield/fire/motion, re-ropes, kills pay once', { timeout: TIMEOUT }, async () => {
  const ctx = await bootPackless();
  const { h, s, helpers, battle, save, px, pz } = ctx;
  try {
    const pay = wirePay(h);
    const kinds = battle.kinds();
    const wi = kinds.indexOf('wasp_swarmer', true);
    const fullHull = kinds.rows[wi].HULL, fullShield = kinds.rows[wi].SHIELD;
    install(battle, packSection('roperaid', [
      row('wasp_swarmer', px + 500, pz + 10, fullHull, 0, { shield: fullShield }),
      row('wasp_swarmer', px + 600, pz + 20, fullHull / 2, 1, { shield: 0, burn: 2, credit: 3, vx: 5, vz: 2 }),
    ], { next: 2 }));
    await h.step(2);
    let t = helpers.lightTable();
    const held0 = byNumber(battle, t).get(1);
    assert.ok(held0, 'n=1 born');
    // Burn already on the row, so the take carries fire onto the body (lightBodies carryFire).
    t.world.body.BURN[held0.slot] = 2;
    // The Rope's own take call (tetherGameplay.js:680).
    const body = battle.bodies.take(`light:${held0.slot}:${held0.gen}`);
    assert.ok(body, 'Rope take made a body');
    assert.equal(battle.bodies.isHeld(body.id), true);
    body.pos.x = px + 999; body.pos.z = pz + 888;
    body.vel = { x: 7, z: -8 };
    body.rot = 0.9;
    body.hull = Math.max(1, fullHull / 2 - 2);
    body.shield = 4.2;
    const identity = held0.tag.identity;
    const before = pay.mark();
    const env = save.serialize('rope');
    assert.equal(JSON.stringify(env).includes('lightRow'), false, 'held body entity not in envelope');
    assert.equal(battle.bodies.isHeld(body.id), true, 'save did not disturb the live hold');
    const savedRow = env.data.lightPacks.packs[0].rows.find((r) => r[11] === 1);
    assert.ok(savedRow, 'held row saved from its body');
    assert.equal(savedRow[1], r2(px + 999)); assert.equal(savedRow[2], r2(pz + 888));
    assert.equal(savedRow[3], 7); assert.equal(savedRow[4], -8);
    assert.equal(savedRow[7], r1(body.hull), 'body hull saved');
    assert.equal(savedRow[8], r1(4.2), 'body shield saved');
    assert.ok(savedRow[9] > 0, 'fire saved from the body status');

    await reloadOk(h, env);
    const queuedRow = battle.packs.serialize().packs[0].rows.find((r) => r[11] === 1);
    assert.deepEqual(queuedRow, savedRow, 'place and motion carried into the birth queue');
    await h.step(2);
    t = helpers.lightTable();
    const paidOnLoad = pay.since(before);
    assert.equal(paidOnLoad.grants.length + paidOnLoad.xp.length + paidOnLoad.kills.length, 0, 'loading pays nothing');
    assert.equal(s.entityList.filter((e) => e.data?.lightRow).length, 0, 'row is free after load');
    const back = byNumber(battle, t).get(1);
    assert.ok(back, 'same permanent number after load');
    assert.equal(back.tag.identity, identity, 'same enemy identity');
    assert.equal(back.tag.packId, 'saved:roperaid');
    assert.ok(Math.abs(t.world.body.HULL[back.slot] - savedRow[7]) < 0.11, 'hull carried');
    assert.ok(Math.abs(t.world.body.SHIELD[back.slot] - savedRow[8]) < 0.11, 'shield carried');
    assert.ok(t.world.body.BURN[back.slot] > 0, 'fire carried');

    // Roped again through the same take, then killed as a held body: pays exactly once, as n=1.
    const body2 = battle.bodies.take(`light:${back.slot}:${back.gen}`);
    assert.ok(body2, 'roped again after load');
    const m = pay.mark();
    killBody(helpers, s, body2);
    await h.step(3);
    const got = pay.since(m);
    const paid = got.kills.filter((r) => r.identity === identity);
    assert.equal(paid.length, 1, 'killing the restored held row pays once');
    assert.equal(paid[0].credited, true);
    assert.equal(paid[0].share, 0.05); assert.equal(paid[0].xp, 3.25);
    assert.equal(paid[0].factionId, 'faction_reach'); assert.equal(paid[0].cleared, true);
    assert.equal(byNumber(battle, helpers.lightTable()).has(1), false, 'n=1 stays dead');
  } finally { h.dispose(); }
});

test('2 TELEKINESIS: enemy lifted by telekinesis at save returns free with hull/shield/fire/motion, re-lifts, kills pay once', { timeout: TIMEOUT }, async () => {
  const ctx = await bootPackless();
  const { h, s, helpers, battle, save, px, pz } = ctx;
  try {
    const pay = wirePay(h);
    const kinds = battle.kinds();
    const wi = kinds.indexOf('wasp_swarmer', true);
    const fullHull = kinds.rows[wi].HULL, fullShield = kinds.rows[wi].SHIELD;
    install(battle, packSection('tkraid', [
      row('wasp_swarmer', px + 500, pz + 10, fullHull, 0, { shield: 6, burn: 2, vx: 3, vz: -2 }),
      row('wasp_swarmer', px + 600, pz + 20, fullHull, 1, { shield: fullShield }),
    ], { next: 2 }));
    await h.step(2);
    let t = helpers.lightTable();
    const held0 = byNumber(battle, t).get(0);
    assert.ok(held0, 'n=0 born');
    t.world.body.BURN[held0.slot] = 2;
    // Telekinesis's lift query (telekinesis.js _catchBox passes lightRows; physicalEffects promotes via take).
    const bodies = queryPhysicalBodies(s, { x: t.x(held0.slot), z: t.z(held0.slot) }, 80, helpers, [], { lightRows: 4 });
    const body = bodies.find((b) => b.data?.lightRow && battle.bodies.isHeld(b.id));
    assert.ok(body, 'telekinesis lift held the row');
    body.pos.x = px + 777; body.pos.z = pz + 666;
    body.vel = { x: -6, z: 9 };
    body.rot = -0.4;
    body.hull = Math.max(1, fullHull - 4);
    body.shield = 2.5;
    const identity = held0.tag.identity;
    const env = save.serialize('tk');
    assert.equal(JSON.stringify(env).includes('lightRow'), false, 'held body entity not in envelope');
    assert.equal(battle.bodies.isHeld(body.id), true, 'save did not disturb the live hold');
    const savedRow = env.data.lightPacks.packs[0].rows.find((r) => r[11] === 0);
    assert.ok(savedRow, 'telekinesis-held row saved from its body');
    assert.equal(savedRow[1], r2(px + 777)); assert.equal(savedRow[2], r2(pz + 666));
    assert.equal(savedRow[3], -6); assert.equal(savedRow[4], 9);
    assert.equal(savedRow[7], r1(body.hull), 'body hull saved');
    assert.equal(savedRow[8], r1(2.5), 'body shield saved');
    assert.ok(savedRow[9] > 0, 'fire saved from the body status');

    const before = pay.mark();
    await reloadOk(h, env);
    await h.step(2);
    const paidOnLoad = pay.since(before);
    assert.equal(paidOnLoad.grants.length + paidOnLoad.xp.length + paidOnLoad.kills.length, 0, 'loading pays nothing');
    assert.equal(s.entityList.filter((e) => e.data?.lightRow).length, 0, 'row is free after load');
    t = helpers.lightTable();
    const back = byNumber(battle, t).get(0);
    assert.ok(back, 'same permanent number after load');
    assert.equal(back.tag.identity, identity, 'same enemy identity');
    assert.equal(back.tag.packId, 'saved:tkraid');
    assert.ok(Math.abs(t.world.body.HULL[back.slot] - savedRow[7]) < 0.11, 'hull carried');
    assert.ok(Math.abs(t.world.body.SHIELD[back.slot] - savedRow[8]) < 0.11, 'shield carried');
    assert.ok(t.world.body.BURN[back.slot] > 0, 'fire carried');

    // Lifted again by telekinesis, then killed as a held body: pays exactly once, as n=0.
    const lifted = queryPhysicalBodies(s, { x: t.x(back.slot), z: t.z(back.slot) }, 80, helpers, [], { lightRows: 4 });
    const body2 = lifted.find((b) => b.data?.lightRow && battle.bodies.isHeld(b.id));
    assert.ok(body2, 'telekinesis lifts it again after load');
    const m = pay.mark();
    killBody(helpers, s, body2);
    await h.step(3);
    const paid = pay.since(m).kills.filter((r) => r.identity === identity);
    assert.equal(paid.length, 1, 'killing the restored held row pays once');
    assert.equal(paid[0].share, 0.05); assert.equal(paid[0].xp, 3.25);
    assert.equal(byNumber(battle, helpers.lightTable()).has(0), false, 'n=0 stays dead');
  } finally { h.dispose(); }
});

test('3 WAITING: queued births and a running wave timer survive save/load whole (not at once, not never)', { timeout: TIMEOUT }, async () => {
  const ctx = await bootPackless();
  const { h, helpers, battle, save, px, pz } = ctx;
  try {
    const kinds = battle.kinds();
    const wi = kinds.indexOf('wasp_swarmer', true);
    const fullHull = kinds.rows[wi].HULL;
    const rows = Array.from({ length: 5 }, (_, n) => row('wasp_swarmer', px + 500 + n * 90, pz + 10 + n * 10, fullHull, n));
    install(battle, packSection('waitraid', rows, { left: 24, next: 5, wave: 1, wait: 2.5 }));
    assert.equal(battle._queue.length, 5, 'births queued, none placed yet (no step since install)');
    const env = save.serialize('waiting');
    const sec = env.data.lightPacks.packs[0];
    assert.equal(sec.rows.length, 5, 'queued births saved as rows');
    assert.deepEqual(sec.rows.map((r) => r[11]).sort(), [0, 1, 2, 3, 4], 'queued numbers saved');
    assert.equal(sec.left, 24, 'wave still to come saved');
    assert.equal(sec.wait, 2.5, 'wave timer running at save');
    const totalBefore = 0 + sec.rows.length + sec.left;

    await reloadOk(h, env);
    assert.equal(battle._queue.length, 5, 'queued births restored into the birth queue');
    let again = battle.packs.serialize();
    assert.equal(again.packs[0].left, 24, 'to-come unchanged by load');
    assert.equal(again.packs[0].rows.length, 5, 'queued rows unchanged by load');

    await h.step(60); // 1 s: births land, wave timer (2.5 s) not yet due
    let t = helpers.lightTable();
    assert.equal(byNumber(battle, t).size, 5, 'queued births placed, no wave yet');
    again = battle.packs.serialize();
    assert.equal(again.packs[0].left, 24, 'wave not sent early');
    assert.equal(again.packs[0].rows.length, 5);
    assert.ok(again.packs[0].wait > 1 && again.packs[0].wait < 2.5, `timer carried, wait=${again.packs[0].wait}`);

    await h.step(150); // past the timer: the wave comes beside the living rows
    await h.step(30);
    t = helpers.lightTable();
    again = battle.packs.serialize();
    assert.equal(again.packs[0].left, 0, 'wave sent at its time, not never');
    assert.equal(byNumber(battle, t).size + again.packs[0].left, totalBefore, 'alive + to come equal before and after');
    assert.equal(byNumber(battle, t).size, 29, '5 queued + 24 wave rows all born');
  } finally { h.dispose(); }
});

test('4 TWO RAIDS: restored raid alive while a new raid starts; numbers/pay never cross; saved: never doubles', { timeout: TIMEOUT }, async () => {
  const ctx = await bootPackless();
  const { h, s, helpers, battle, save, player, px, pz } = ctx;
  try {
    const pay = wirePay(h);
    h.registry.get('world').enterSector(SECTOR);
    await h.step(30);
    const kinds = battle.kinds();
    const wi = kinds.indexOf('wasp_swarmer', true);
    const fullHull = kinds.rows[wi].HULL;
    install(battle, packSection('raidA', [
      row('wasp_swarmer', px + 500, pz + 10, fullHull, 0),
      row('wasp_swarmer', px + 600, pz + 20, fullHull, 1),
      row('wasp_swarmer', px + 700, pz + 30, fullHull, 2),
    ], { factionId: 'faction_quiet', share: 0.11, xp: 9.5, next: 3 }));
    await h.step(2);
    const envA = save.serialize('twoA');
    await reloadOk(h, envA);
    await h.step(2);
    let t = helpers.lightTable();
    let aNow = byNumber(battle, t);
    assert.equal(aNow.size, 3, 'restored raid A alive after load');
    for (const { tag } of aNow.values()) assert.equal(tag.packId, 'saved:raidA');

    // A new raid starts for real beside the restored one.
    const asked = h.registry.get('encounterDirector').requestAuthoredEncounter(
      { shapeId: 'ambush_snare', encounterId: 'raidB', sectorId: SECTOR, force: true });
    assert.equal(asked.ok, true, 'new raid B accepted');
    const shipsB = () => (s.encounterDirector.live.raidB?.ids || []).map((id) => s.entities.get(id)).filter((e) => e?.alive);
    let planned = false;
    for (let sec = 0; sec < 30 && !planned; sec++) {
      const lead = shipsB()[0];
      if (lead) placeEntity(player, lead.pos.x + 150, lead.pos.z, 0);
      await h.step(60);
      planned = (battle.packs.serialize()?.packs || []).some((p) => p.id === 'raidB');
    }
    assert.ok(planned, 'raid B planned its pack beside restored A');
    t = helpers.lightTable();
    const bTags = enemySlots(t).map((i) => battle.packs.tagAt(i, t.world.mark.GEN[i])).filter((tag) => tag?.packId === 'raidB');
    assert.ok(bTags.length > 0, 'raid B rows born');

    // Saving with both alive keeps both.
    const both = save.serialize('both').data.lightPacks;
    assert.deepEqual(both.packs.map((p) => p.id).sort(), ['raidB', 'saved:raidA'].sort(), 'both packs in one save');
    for (const p of both.packs) assert.ok(!p.id.startsWith('saved:saved:'), 'no second saved: prefix');

    // Pay never crosses: one A kill pays A rates, one B kill pays B rates.
    const hit = async (slot) => { const m = pay.mark(); t.hit(slot, 1e6, L.C_SHOT, true); await h.step(3); return pay.since(m).kills; };
    t = helpers.lightTable();
    const a1 = findN(battle, t, 'saved:raidA', 1);
    assert.ok(a1, 'raid A n=1 found beside raid B');
    const aKills = await hit(a1.slot);
    assert.equal(aKills.filter((r) => r.identity === 'light:raidA#1').length, 1, 'A kill recorded once');
    const aRow = aKills.find((r) => r.identity === 'light:raidA#1');
    assert.equal(aRow.share, 0.11); assert.equal(aRow.xp, 9.5); assert.equal(aRow.factionId, 'faction_quiet');
    t = helpers.lightTable();
    const bSlot = enemySlots(t).find((i) => battle.packs.tagAt(i, t.world.mark.GEN[i])?.packId === 'raidB');
    const bTag = battle.packs.tagAt(bSlot, t.world.mark.GEN[bSlot]);
    const bKills = await hit(bSlot);
    const bRow = bKills.find((r) => r.identity === bTag.identity);
    assert.ok(bRow, 'B kill recorded');
    assert.notEqual(bRow.share, 0.11, 'B pay is not A pay');
    assert.equal(bRow.factionId, bTag.factionId);

    // Finishing A does not finish B.
    t = helpers.lightTable();
    for (const slot of slotsOfPack(battle, t, 'saved:raidA')) t.hit(slot, 1e6, L.C_SHOT, true);
    await h.step(60);
    t = helpers.lightTable();
    assert.equal(slotsOfPack(battle, t, 'saved:raidA').length, 0, 'raid A finished');
    const secAfter = battle.packs.serialize();
    assert.ok(!secAfter || !secAfter.packs.some((p) => p.id === 'saved:raidA'), 'finished A no longer saved');
    assert.ok(enemySlots(t).some((i) => battle.packs.tagAt(i, t.world.mark.GEN[i])?.packId === 'raidB'), 'raid B still alive');
    const again = save.serialize('both2').data.lightPacks;
    assert.ok(!again || !again.packs.some((p) => p.id === 'saved:raidA'), 'A stays finished in later saves');
    assert.ok(again?.packs?.some((p) => p.id === 'raidB'), 'B alone remains saved');
  } finally { h.dispose(); }
});

test('5 WORKER: save encoded off the main thread (encode_begin/part/finish) loads to the same section byte for byte', { timeout: TIMEOUT }, async () => {
  const ctx = await bootPackless();
  const { h, helpers, battle, save, px, pz } = ctx;
  try {
    const kinds = battle.kinds();
    const wi = kinds.indexOf('wasp_swarmer', true);
    const fullHull = kinds.rows[wi].HULL;
    install(battle, packSection('workraid', [
      row('wasp_swarmer', px + 500, pz + 10, fullHull, 0),
      row('wasp_swarmer', px + 600, pz + 20, fullHull / 2, 1, { burn: 1.5, credit: 3 }),
      row('reaver_pirate', px + 700, pz - 30, 50, 2),
    ], { left: 30, next: 3, wave: 1, wait: 2 }));
    await h.step(2);
    const direct = save.serialize('direct');
    const sectionJson = JSON.stringify(direct.data.lightPacks);
    const checksum = fnv1a(JSON.stringify(direct.data));
    assert.ok(sectionJson && sectionJson.length > 10, 'direct section present');

    // The worker lane, driven exactly as test/night-s05.test.mjs drives it inline:
    // one encode_part per section value, in capture-plan order, then finish.
    const id = 'edges-worker-1';
    const descriptor = { fmt: 'spaceface-save', version: direct.version, savedAt: '2026-01-01T00:00:00.000Z', playtimeS: direct.playtimeS || 0, slot: 'wkey' };
    assert.equal(await handleSaveWorkerRequestAsync({ id, type: 'encode_begin', payload: { descriptor } }), null);
    for (const key of Object.keys(direct.data)) {
      const value = direct.data[key];
      assert.equal(await handleSaveWorkerRequestAsync({
        id, type: 'encode_part',
        payload: { key, value: value === undefined ? undefined : clone(value) },
      }), null, `part ${key}`);
    }
    const encoded = await handleSaveWorkerRequestAsync({ id, type: 'encode_finish' });
    assert.equal(encoded.ok, true, encoded.reason || 'worker encode ok');
    assert.equal(encoded.checksum, checksum, 'worker checksum equals direct checksum');
    const decoded = await decodeSaveEnvelopeText(encoded.json);
    assert.equal(decoded.ok, true, 'worker bytes decode');
    const parsed = JSON.parse(decoded.text);
    assert.equal(JSON.stringify(parsed.data.lightPacks), sectionJson, 'lightPacks section byte for byte');
    assert.equal(fnv1a(JSON.stringify(parsed.data)), checksum, 'whole data checksum carries');

    // And it loads: the restored numbers are the direct path's numbers.
    assert.equal(await save.loadEnvelopeFromString(encoded.json, 'wkey'), true, 'worker save loads');
    if (h.state.mode === 'loading') {
      const { applyLaneMode } = await import('../src/core/simLaneCommands.js');
      applyLaneMode(h.state, h.bus, 'flight');
    }
    await h.step(2);
    const back = byNumber(battle, helpers.lightTable());
    assert.deepEqual([...back.keys()].sort(), [0, 1, 2], 'worker-loaded numbers');
    for (const { tag } of back.values()) assert.equal(tag.packId, 'saved:workraid');
  } finally { h.dispose(); }
});

test('6 RECOVERY: damaged newest generation falls back to the older raid whole, nothing of the damaged one leaks', { timeout: TIMEOUT }, async () => {
  const root = await mkdtemp(join(HERE, '.raid-save-edges-store-'));
  const { request } = createSaveFileHost(root);
  const store = createSaveFileStore(request);
  let a, b;
  try {
    a = await bootPackless({ store });
    const kinds = a.battle.kinds();
    const wi = kinds.indexOf('wasp_swarmer', true);
    const fullHull = kinds.rows[wi].HULL;
    install(a.battle, packSection('genA', [
      row('wasp_swarmer', a.px + 500, a.pz + 10, fullHull, 0),
      row('wasp_swarmer', a.px + 600, a.pz + 20, fullHull / 2, 1),
    ], { next: 2 }));
    await a.h.step(2);
    a.s.player.credits = 111000;
    assert.equal(await a.save.saveAsync('quick', { reason: 'manual' }), true, 'generation A saved');

    a.battle.reset();
    install(a.battle, packSection('genB', [
      row('wasp_swarmer', a.px + 900, a.pz + 90, fullHull, 0),
      row('wasp_swarmer', a.px + 950, a.pz + 95, fullHull, 1),
    ], { next: 2 }));
    await a.h.step(2);
    a.s.player.credits = 222000;
    assert.equal(await a.save.saveAsync('quick', { reason: 'manual' }), true, 'generation B saved');
    a.h.dispose(); a = null;

    const primary = await findFile(root, 'quick.sfs');
    const backup = await findFile(root, 'quick.bak');
    assert.ok(primary && backup, `both generations on disk (primary=${primary}, backup=${backup})`);
    await writeFile(primary, 'garbage-not-an-sfs-save');

    b = await bootPackless({ store });
    const recovered = [];
    b.h.bus.on('save:recovered', (p) => recovered.push(p));
    assert.equal(await b.save.loadAsync('latest'), true, 'fallback load succeeds');
    if (b.s.mode === 'loading') {
      const { applyLaneMode } = await import('../src/core/simLaneCommands.js');
      applyLaneMode(b.state, b.h.bus, 'flight');
    }
    await b.h.step(2);
    assert.equal(b.s.player.credits, 111000, 'older generation credits, not the damaged one');
    const sec = b.battle.packs.serialize();
    assert.deepEqual(sec?.packs?.map((p) => p.id), ['saved:genA'], 'older raid whole, damaged raid absent');
    assert.deepEqual(sec.packs[0].rows.map((r) => r[11]).sort(), [0, 1], 'older numbers whole');
    assert.ok(!JSON.stringify(sec).includes('genB'), 'nothing of the damaged generation leaks');
    const back = byNumber(b.battle, b.helpers.lightTable());
    assert.deepEqual([...back.keys()].sort(), [0, 1], 'older rows born after recovery');
    console.log('FACT recovery events', JSON.stringify(recovered));
  } finally {
    a?.h.dispose(); b?.h.dispose();
    await rm(root, { recursive: true, force: true });
  }
});

test('7 REPLAN: after Continue replans the sector, the restored raid is neither doubled nor removed for ten game-seconds', { timeout: TIMEOUT }, async () => {
  const ctx = await bootPackless();
  const { h, helpers, battle, save, px, pz } = ctx;
  try {
    const pay = wirePay(h);
    const kinds = battle.kinds();
    const wi = kinds.indexOf('wasp_swarmer', true);
    const fullHull = kinds.rows[wi].HULL;
    install(battle, packSection('replanraid', [
      row('wasp_swarmer', px + 500, pz + 10, fullHull, 0),
      row('wasp_swarmer', px + 600, pz + 20, fullHull / 2, 1),
      row('reaver_pirate', px + 700, pz - 30, 50, 2),
    ], { next: 3 }));
    await h.step(2);
    const env = save.serialize('replan');
    const before = pay.mark();
    await reloadOk(h, env); // Continue: enterSector replans encounters inside the load
    await h.step(2);
    for (let sec = 1; sec <= 10; sec++) {
      await h.step(60);
      const t = helpers.lightTable();
      const mine = (battle.packs.serialize()?.packs || []).filter((p) => p.id === 'saved:replanraid');
      assert.equal(mine.length, 1, `second ${sec}: exactly one restored raid`);
      assert.deepEqual(mine[0].rows.map((r) => r[11]).sort(), [0, 1, 2], `second ${sec}: numbers whole`);
      assert.equal(mine[0].left, 0, `second ${sec}: nothing to come`);
      const alive = enemySlots(t).filter((i) => battle.packs.tagAt(i, t.world.mark.GEN[i])?.packId === 'saved:replanraid');
      assert.equal(alive.length, 3, `second ${sec}: rows alive, not doubled or removed`);
    }
    const got = pay.since(before);
    assert.equal(got.kills.length + got.grants.length + got.xp.length, 0, 'replan pays nothing');
  } finally { h.dispose(); }
});

test('8 PAY LEDGER: six kills pay identically with no save, one save after two kills, and two saves', { timeout: TIMEOUT }, async () => {
  const SECTION6 = (px, pz, fullHull) => packSection('ledgerraid', [
    row('wasp_swarmer', px + 500, pz + 10, fullHull, 0),
    row('wasp_swarmer', px + 600, pz + 20, fullHull / 2, 1),
    row('reaver_pirate', px + 700, pz - 30, 50, 2),
    row('wasp_swarmer', px + 800, pz + 40, fullHull, 3),
    row('reaver_pirate', px + 900, pz - 50, 50, 4),
    row('wasp_swarmer', px + 1000, pz + 60, fullHull, 5, { burn: 1 }),
  ], { share: 0.05, xp: 3.25, cleared: false, next: 6 });

  const run = async (mode) => {
    const ctx = await bootPackless();
    const { h, s, helpers, battle, save, px, pz } = ctx;
    try {
      const factions = h.registry.get('factions');
      if (factions) factions._witnessed = () => true;
      const pay = wirePay(h);
      const kinds = battle.kinds();
      const wi = kinds.indexOf('wasp_swarmer', true);
      const startCredits = s.player.credits;
      install(battle, SECTION6(px, pz, kinds.rows[wi].HULL));
      await h.step(2);
      const entries = [];
      const saveLoad = async () => {
        const m = pay.mark();
        await reloadOk(h, save.serialize('ledger'));
        await h.step(2);
        const during = pay.since(m);
        assert.equal(during.grants.length + during.xp.length + during.rep.length + during.kills.length, 0, `mode ${mode}: load pays nothing`);
        if (factions) factions._witnessed = () => true;
      };
      for (let n = 0; n < 6; n++) {
        const t = helpers.lightTable();
        const hit = byNumber(battle, t).get(n);
        assert.ok(hit, `mode ${mode}: n=${n} alive`);
        const m = pay.mark();
        t.hit(hit.slot, 1e6, L.C_SHOT, true);
        await h.step(3);
        const got = pay.since(m);
        const kills = got.kills.filter((r) => r.identity === `light:ledgerraid#${n}`);
        assert.equal(kills.length, 1, `mode ${mode}: n=${n} dies once`);
        const k = kills[0];
        entries.push({
          n, kind: k.kind, cause: k.cause, credited: k.credited,
          share: k.share ?? null, xpShare: k.xp ?? null, cleared: k.cleared ?? null, factionId: k.factionId ?? null,
          grants: got.grants, xp: got.xp.map((e) => e.xp), rep: got.rep,
        });
        if (mode === 'one' && n === 1) await saveLoad();
        if (mode === 'two' && (n === 1 || n === 3)) await saveLoad();
      }
      return {
        entries, credits: s.player.credits, creditDelta: s.player.credits - startCredits,
        xpTotal: pay.xp.reduce((sum, e) => sum + e.xp, 0), repReach: s.factions?.faction_reach?.rep ?? null,
        repEvents: pay.rep,
      };
    } finally { h.dispose(); }
  };

  const direct = await run('none');
  const oneSave = await run('one');
  const twoSaves = await run('two');
  console.log('FACT ledger direct', JSON.stringify(direct));
  assert.deepEqual(oneSave.entries, direct.entries, 'one save: every reward event identical by permanent number');
  assert.deepEqual(twoSaves.entries, direct.entries, 'two saves: every reward event identical by permanent number');
  assert.equal(oneSave.credits, direct.credits, 'credits at end equal (one save)');
  assert.equal(twoSaves.credits, direct.credits, 'credits at end equal (two saves)');
  assert.equal(oneSave.creditDelta, direct.creditDelta);
  assert.equal(twoSaves.creditDelta, direct.creditDelta);
  assert.equal(oneSave.xpTotal, direct.xpTotal, 'xp at end equal');
  assert.equal(twoSaves.xpTotal, direct.xpTotal);
  assert.equal(oneSave.repReach, direct.repReach, 'standing at end equal');
  assert.equal(twoSaves.repReach, direct.repReach);
  assert.ok(direct.creditDelta > 0 && direct.xpTotal > 0, 'the raid actually paid');
});

test('9 OLD SAVE: no-section save loads; section save with big swarms switched off throws nothing, pays nothing, duplicates nothing', { timeout: TIMEOUT }, async () => {
  const ctx = await bootPackless();
  const { h, helpers, battle, save, px, pz } = ctx;
  try {
    const pay = wirePay(h);
    const kinds = battle.kinds();
    const wi = kinds.indexOf('wasp_swarmer', true);
    const fullHull = kinds.rows[wi].HULL;
    install(battle, packSection('oldraid', [
      row('wasp_swarmer', px + 500, pz + 10, fullHull, 0),
      row('wasp_swarmer', px + 600, pz + 20, fullHull, 1),
    ], { next: 2 }));
    await h.step(2);
    const withSection = save.serialize('withSection');

    const oldEnv = clone(withSection);
    delete oldEnv.data.lightPacks;
    oldEnv.checksum = fnv1a(JSON.stringify(oldEnv.data));
    let m = pay.mark();
    await reloadOk(h, oldEnv);
    await h.step(60);
    assert.equal(battle.packs.active, false, 'old save: no pack resurrected');
    assert.equal(battle.packs.serialize(), undefined, 'old save: nothing to save');
    assert.equal(enemySlots(helpers.lightTable() || { world: { h: [] } }).length, 0, 'old save: no rows');
    let got = pay.since(m);
    assert.equal(got.kills.length + got.grants.length + got.xp.length, 0, 'old save: nothing paid');

    m = pay.mark();
    await reloadOk(h, withSection);
    assert.ok(battle._queue.length > 0 || battle.packs.serialize(), 'section restored before the switch-off step');
    h.state.settings.gameplay.lightSwarm = false;
    h.state.settings.gameplay.bigSwarmLaunch = false;
    await h.step(120);
    got = pay.since(m);
    assert.equal(got.kills.length + got.grants.length + got.xp.length, 0, 'swarm-off load: nothing paid');
    assert.equal(battle.packs.serialize(), undefined, 'swarm-off pack is leaving; it saves nothing');
    const t = helpers.lightTable();
    const tagged = t ? enemySlots(t).filter((i) => battle.packs.tagAt(i, t.world.mark.GEN[i])) : [];
    assert.equal(tagged.length, 0, 'swarm-off: no row duplicated into the fight');
    assert.equal(battle._queue.length, 0, 'swarm-off: queued births dropped, none born twice');
  } finally { h.dispose(); }
});
