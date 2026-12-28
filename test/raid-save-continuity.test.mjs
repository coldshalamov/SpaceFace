// A raid saved by hand, loaded twice in fresh hosts and finished both times.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  RAID, TIMEOUT, diskStore, facts, raidHost, freshLoad, loadNoStep, finishLoaded, threat, story, shouldHold,
} from './helpers/raidSave.mjs';

const measured = {};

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

test('manual route keeps the raid threat and the held row', () => {
  const m = measured.manual;
  assert.ok(m, 'manual measurement above has not run');
  shouldHold('manual load1', m.before, m.load1);
  shouldHold('manual load2', m.before, m.load2);
});
