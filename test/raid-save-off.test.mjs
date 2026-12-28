// The same raid with the big swarm off, and a damaged load in the middle of one.
import test from 'node:test';
import assert from 'node:assert/strict';
import { placeEntity } from '../src/sim/runtime/simScenarioDriver.js';
import * as L from '../src/core/battle/battleLayout.js';
import {
  SECTOR, RAID, TIMEOUT, diskStore, facts, raidHost, freshLoad, finishLoaded, threat, story,
} from './helpers/raidSave.mjs';

const measured = {};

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
