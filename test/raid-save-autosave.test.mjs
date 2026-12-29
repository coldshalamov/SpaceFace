// A raid through the automatic save and the save on exit.
import test from 'node:test';
import assert from 'node:assert/strict';
import { placeEntity } from '../src/sim/runtime/simScenarioDriver.js';
import {
  TIMEOUT, sleep, diskStore, facts, raidHost, freshLoad, finishLoaded, threat, story, shouldHold,
} from './helpers/raidSave.mjs';

const measured = {};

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
