// Production-host checks for the lightPacks save section: real birth, hold, reload and pay paths.
// Unit checks over a fake battle live in test/light-pack-save.test.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { bootSimHost } from '../scripts/test-kit/simHost.mjs';
import * as L from '../src/core/battle/battleLayout.js';

const enemySlots = (t) => {
  const out = [];
  for (let i = 0; i < t.world.h[L.H_BHIGH]; i++) if (t.world.mark.CLASS[i] === L.ENEMY && !t.dead(i)) out.push(i);
  return out;
};
const r2 = (v) => Math.round(v * 100) / 100;

test('host: queued births save, held row saves from its body intact, reload twice restores free, pay follows the saved tag, a reused slot pays no old pack', { timeout: 240000 }, async () => {
  const h = await bootSimHost({ seed: 4242 });
  try {
    await h.enterFlight({ steps: 30 });
    const s = h.state, helpers = h.runtime.getHelpers(), battle = h.registry.get('battle'), save = h.registry.get('save');
    s.settings.gameplay.lightSwarm = true;
    const player = s.entities.get(s.playerId);
    player.flags = { ...player.flags, invuln: true };
    const killed = [];
    h.bus.on('light:killed', (p) => { for (const r of p.rows) killed.push(r); });
    const kinds = battle.kinds();
    const wi = kinds.indexOf('wasp_swarmer', true);
    const maxHull = kinds.rows[wi].HULL, maxShield = kinds.rows[wi].SHIELD;
    const px = player.pos.x, pz = player.pos.z;
    const section = { v: 1, packs: [{ id: 'testraid', factionId: 'faction_reach', share: 0.02, xp: 3.25, cleared: true,
      left: 0, next: 3, wave: 2, wait: 30, rows: [
        ['wasp_swarmer', px + 500, pz + 10, 5, 2, 1, 0, maxHull, maxShield, 0, 0, 0],
        ['wasp_swarmer', px + 600, pz + 20, 0, 0, 0, 1, maxHull / 2, 0, 1.5, 3, 1],
        ['reaver_pirate', px + 700, pz - 30, -4, 1, 1, 0, 50, 0, 0, 0, 2],
      ] }] };
    battle.deserialize(section);
    battle.placePacks();
    assert.equal(battle._queue.length, 3, 'restored rows enter through the birth queue');
    const envQueued = save.serialize('queued');
    assert.equal(envQueued.data.lightPacks.packs[0].rows.length, 3, 'queued births are saved before any step');
    assert.equal(envQueued.data.lightPacks.packs[0].rows[1][7], Math.round(maxHull / 2 * 10) / 10);

    await h.step(2);
    let t = helpers.lightTable();
    let slots = enemySlots(t);
    assert.equal(slots.length, 3, 'restored rows are born');
    const tag = battle.packs.tagAt(slots[0], t.world.mark.GEN[slots[0]]);
    assert.equal(tag.packId, 'saved:testraid');
    assert.equal(tag.share, 0.02);
    const hurt = slots.find((i) => Math.abs(t.world.body.HULL[i] - maxHull / 2) < 1);
    assert.ok(hurt !== undefined, 'saved hull applied at birth');
    assert.ok(t.world.body.BURN[hurt] > 0, 'saved burn applied at birth');
    assert.ok(t.world.body.CREDIT[hurt] > 0, 'saved credit applied at birth');

    // Held row: written from its body, hold undisturbed by the save.
    const slotA = slots[0], genA = t.world.mark.GEN[slotA];
    const body = battle.bodies.take(`light:${slotA}:${genA}`);
    assert.ok(body, 'row taken by the grip');
    body.pos.x = px + 999; body.pos.z = pz + 888;
    body.hull = Math.max(1, (body.hull || maxHull) - 10);
    const heldHull = body.hull;
    const envHeld = save.serialize('held');
    const heldRow = envHeld.data.lightPacks.packs[0].rows.find((r) => r[1] === r2(px + 999) && r[2] === r2(pz + 888));
    assert.ok(heldRow, 'held row saved at its body position');
    assert.ok(JSON.parse(JSON.stringify(heldRow)).slice(1).every(Number.isFinite), 'every number of the held row survives the file');
    assert.equal(heldRow[7], Math.round(heldHull * 10) / 10, 'held row hull is the body hull');
    assert.equal(JSON.stringify(envHeld).includes('lightRow'), false, 'no held body entity in the envelope');
    assert.equal(battle.bodies.isHeld(body.id), true, 'the save did not disturb the live hold');
    assert.equal(s.entities.get(body.id), body);
    battle.bodies.giveBack(body.id);

    // Reload twice from the held-era envelope: rows come back free, at the body's saved hull.
    for (let round = 1; round <= 2; round++) {
      assert.equal((await h.reload(JSON.parse(JSON.stringify(envHeld)))).ok, true, `reload ${round}`);
      await h.step(2);
      t = helpers.lightTable();
      slots = enemySlots(t);
      assert.equal(slots.length, 3, `reload ${round}: all rows restored`);
      assert.equal(s.entityList.filter((e) => e.data?.lightRow).length, 0, `reload ${round}: rows free, none held`);
      assert.ok(slots.some((i) => Math.abs(t.world.body.HULL[i] - heldHull) < 0.11),
        `reload ${round}: the held row is back at its body hull`);
      for (const i of slots) assert.equal(battle.packs.tagAt(i, t.world.mark.GEN[i])?.packId, 'saved:testraid');
    }

    // Pay: finishing the restored pack pays exactly the saved tag's rates.
    for (const i of slots) t.hit(i, 1e6, L.C_SHOT, true);
    await h.step(3);
    const paid = killed.filter((r) => r.share != null);
    assert.equal(paid.length, 3, 'all three restored rows paid');
    for (const r of paid) {
      assert.equal(r.share, 0.02); assert.equal(r.xp, 3.25);
      assert.equal(r.cleared, true); assert.equal(r.factionId, 'faction_reach');
    }

    // A slot reused after the load is not credited to the old pack.
    const beforeReuse = killed.length;
    helpers.pack.spawn({ enemyId: 'wasp_swarmer', x: px + 400, z: pz, swarm: true });
    await h.step(2);
    t = helpers.lightTable();
    const reuseSlots = enemySlots(t);
    assert.equal(reuseSlots.length, 1, 'one new row born');
    assert.equal(battle.packs.tagAt(reuseSlots[0], t.world.mark.GEN[reuseSlots[0]]), null, 'new row has no pack tag');
    t.hit(reuseSlots[0], 1e6, L.C_SHOT, true);
    await h.step(3);
    const reuse = killed.slice(beforeReuse);
    assert.equal(reuse.length, 1);
    assert.equal(reuse[0].share, undefined, 'reused slot pays no old-pack share');

    // Old save (no section) and a failed restore followed by another world.
    battle.reset();
    const envOld = save.serialize('old');
    assert.equal(envOld.data.lightPacks, undefined);
    assert.ok(!JSON.stringify(envOld.data).includes('lightPacks'), 'pack-less save has no lightPacks key');
    battle.deserialize(section);
    assert.ok(battle._pendingPacks?.length, 'validated packs stashed');
    const tampered = JSON.parse(JSON.stringify(envHeld));
    tampered.data.player.credits = (tampered.data.player.credits || 0) + 1;
    assert.equal(await save.loadEnvelopeFromString(JSON.stringify(tampered), 'latest'), false, 'corrupt load refused');
    assert.equal((await h.reload(envOld)).ok, true, 'another world loads');
    await h.step(2);
    assert.equal(battle._pendingPacks, null, 'the stash does not leak into the next world');
    assert.equal(battle.packs.active, false);
    assert.equal(enemySlots(helpers.lightTable()).length, 0);
  } finally {
    h.dispose();
  }
});

test('host: save, load, save again without a step, load: the two sections are equal and alive + to come is unchanged', { timeout: 240000 }, async () => {
  const h = await bootSimHost({ seed: 4242 });
  try {
    await h.enterFlight({ steps: 30 });
    const s = h.state, helpers = h.runtime.getHelpers(), battle = h.registry.get('battle'), save = h.registry.get('save');
    s.settings.gameplay.lightSwarm = true;
    const player = s.entities.get(s.playerId);
    player.flags = { ...player.flags, invuln: true };
    const kinds = battle.kinds();
    const wi = kinds.indexOf('wasp_swarmer', true);
    const section = { v: 1, packs: [{ id: 'testraid2', factionId: 'faction_reach', share: 0.02, xp: 3.25, cleared: true,
      left: 30, next: 3, wave: 1, wait: 2, rows: [
        ['wasp_swarmer', player.pos.x + 500, player.pos.z + 10, 5, 2, 1, 0, kinds.rows[wi].HULL, kinds.rows[wi].SHIELD, 0, 0, 0],
        ['wasp_swarmer', player.pos.x + 600, player.pos.z + 20, 0, 0, 0, 1, kinds.rows[wi].HULL / 2, 0, 0, 0, 1],
        ['reaver_pirate', player.pos.x + 700, player.pos.z - 30, -4, 1, 1, 0, 50, 0, 0, 0, 2],
      ] }] };
    battle.deserialize(section);
    battle.placePacks();
    const env1 = save.serialize('s1');
    const sec1 = JSON.parse(JSON.stringify(env1.data.lightPacks));
    assert.equal(sec1.packs[0].left, 30);

    assert.equal((await h.reload(env1)).ok, true, 'first load');
    const env2 = save.serialize('s2'); // no step since the load
    const sec2 = JSON.parse(JSON.stringify(env2.data.lightPacks));
    assert.equal(sec2.packs[0].id, 'saved:testraid2');
    assert.deepEqual(sec2.packs[0].rows, sec1.packs[0].rows, 'rows identical after load + save without a step');
    assert.equal(sec2.packs[0].left, sec1.packs[0].left);
    assert.equal(sec2.packs[0].wave, sec1.packs[0].wave);

    assert.equal((await h.reload(env2)).ok, true, 'load of the first load’s own save');
    const sec3 = JSON.parse(JSON.stringify(save.serialize('s3').data.lightPacks));
    assert.deepEqual(sec3, sec2, 'the two sections are equal');

    await h.step(2);
    const t = helpers.lightTable();
    const alive = enemySlots(t).length;
    const sec4 = battle.packs.serialize();
    assert.equal(alive + sec4.packs[0].left, sec1.packs[0].rows.length + sec1.packs[0].left,
      'rows alive + to come unchanged');
  } finally {
    h.dispose();
  }
});

test('host: finishing a raid after a save pays the saved rates to the coin, whichever slot each enemy sits in', { timeout: 240000 }, async () => {
  const run = async (withSave) => {
    const h = await bootSimHost({ seed: 4242 });
    try {
      await h.enterFlight({ steps: 30 });
      const s = h.state, helpers = h.runtime.getHelpers(), battle = h.registry.get('battle');
      s.settings.gameplay.lightSwarm = true;
      const player = s.entities.get(s.playerId);
      player.flags = { ...player.flags, invuln: true };
      const kinds = battle.kinds();
      const wi = kinds.indexOf('wasp_swarmer', true);
      const section = { v: 1, packs: [{ id: 'payraid', factionId: 'faction_reach', share: 0.02, xp: 3.25, cleared: true,
        left: 0, next: 3, wave: 1, wait: 30, rows: [
          ['wasp_swarmer', player.pos.x + 500, player.pos.z + 10, 0, 0, 1, 0, kinds.rows[wi].HULL, kinds.rows[wi].SHIELD, 0, 0, 0],
          ['wasp_swarmer', player.pos.x + 600, player.pos.z + 20, 0, 0, 0, 1, kinds.rows[wi].HULL, 0, 0, 0, 1],
          ['reaver_pirate', player.pos.x + 700, player.pos.z - 30, 0, 0, 1, 0, 50, 0, 0, 0, 2],
        ] }] };
      battle.deserialize(section);
      battle.placePacks();
      await h.step(2);
      if (withSave) {
        const env = h.registry.get('save').serialize('pay');
        assert.equal((await h.reload(env)).ok, true);
        await h.step(2);
      }
      const tally = { money: 0, xp: 0, rep: 0 };
      h.bus.on('economy:grantCredits', (p) => { if (/^(kill|bounty|loot)/.test(p.reason)) tally.money += p.amount; });
      h.bus.on('pilot:xpEarned', (p) => { tally.xp += p.xp; });
      h.bus.on('faction:repChanged', (p) => { if (p.factionId === 'faction_reach') tally.rep += p.delta; });
      const t = helpers.lightTable();
      const tagged = (i) => battle.packs.tagAt(i, t.world.mark.GEN[i]);
      const slots = enemySlots(t).filter(tagged);
      assert.equal(slots.length, 3);
      const seats = Object.fromEntries(slots.map((i) => [tagged(i).identity, `${i}:${t.world.mark.GEN[i]}`]));
      for (const i of slots) t.hit(i, 1e6, L.C_SHOT, true);
      await h.step(3);
      return { ...tally, seats };
    } finally {
      h.dispose();
    }
  };
  const direct = await run(false);
  const viaSave = await run(true);
  console.log('PAY direct', JSON.stringify(direct), 'viaSave', JSON.stringify(viaSave));
  assert.deepEqual(Object.keys(viaSave.seats).sort(), Object.keys(direct.seats).sort(), 'the same three enemies');
  assert.notDeepEqual(viaSave.seats, direct.seats, 'sitting in other slots or lives');
  assert.equal(viaSave.xp, direct.xp, 'xp total unchanged by the save');
  assert.equal(viaSave.rep, direct.rep, 'standing unchanged by the save');
  assert.equal(viaSave.money, direct.money, 'coins unchanged by the save');
  assert.ok(direct.money > 0);
});
