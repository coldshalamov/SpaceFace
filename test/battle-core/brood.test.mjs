// The Brood's families as rows: the rules the table keeps for them.
import test from 'node:test';
import assert from 'node:assert/strict';
import { FAMILIES, family, DT, newRoom, rowOf, kinds, FIRST, L } from './broodNew.mjs';
import { BROOD_AGGRESSION } from '../../src/data/broodKinds.js';
import { SWARM_BROOD_STRAINS } from '../../src/data/swarmBroodLate.js';

const near = (a, b, slack) => Math.abs(a - b) <= slack;
const num = (v) => (v === Infinity ? 'never' : v === undefined ? '-' : Number.isInteger(v) ? String(v) : v.toFixed(2));
const data = (id, what, said, now) => console.log(`${id.padEnd(16)} ${what.padEnd(34)} data ${String(said).padEnd(11)} new ${now}`);

test('what kills each family, one wound at a time', () => {
  for (const def of FAMILIES) {
    for (const [name, cause] of [['shot', L.C_SHOT], ['blast', L.C_BLAST], ['ram or rock', L.C_CRASH]]) {
      // A swelling body waits for its fuse; the fuse has its own tests.
      if (def.swells && name !== 'blast') continue;
      const r = newRoom(def.id);
      r.step();
      // Underground nothing reaches it: up first.
      if (r.phase() === L.BURIED) r.w.mark.PHASE[r.slots[0]] = L.IDLE;
      r.kill(cause);
      r.step();
      const refused = (def.massOnly && name !== 'ram or rock') || (def.blastOnly && name !== 'blast');
      assert.equal(r.alive(), !!refused, `${def.id} by ${name}`);
    }
  }
});

test('a drifting husk crushes by impact, never just by being fast while moving away', () => {
  function meet(vx, vz, targetVx, thrown = false, targetCredit = 0, targetFlung = 0) {
    const r = newRoom('sawblade'), i = r.slots[0], { body, mark, call } = r.w;
    body.VX[i] = targetVx;
    body.CREDIT[i] = targetCredit;
    body.FLUNG[i] = targetFlung;
    const piece = r.spawn('remain:husk_shards', 195, 0);
    call.push(piece, vx, vz, thrown ? 1 : 0, thrown ? 5 : 0);
    call.grid(); call.collide();
    return [!!(mark.FLAGS[i] & L.FLAG_DEAD), body.CREDIT[i] > 0];
  }
  assert.deepEqual(meet(-32, 0, -60), [false, false], 'blade overtaking the husk');
  assert.deepEqual(meet(0, 39, 0), [false, false], 'sliding past');
  assert.deepEqual(meet(39, 0, 100), [false, false], 'target escaping');
  assert.deepEqual(meet(39, 0, 0), [true, false], 'incoming husk');
  assert.deepEqual(meet(0, 39, 0, false, 1), [false, true], 'credit on the blade cannot arm a passing husk');
  assert.deepEqual(meet(39, 0, 100, false, 1, 1), [false, true], 'thrown blade is pulling away');
  assert.deepEqual(meet(39, 0, 0, false, 1), [true, true], 'real impact carries the existing claim');
  assert.deepEqual(meet(39, 0, 0, true), [true, true], 'a player throw still pays');
});

test('a blade cuts, a thrown remain splashes or sticks, acid finds his own ships', () => {
  // The saw flies through two mites.
  const saw = newRoom('sawblade', { at: [[200, 0]] });
  const a = saw.spawn('mite', 180, 0), b = saw.spawn('mite', 160, 0);
  saw.w.body.VX[saw.slots[0]] = -60;
  saw.step(1.5);
  assert.ok(!saw.alive(a) && !saw.alive(b), 'the blade cuts what it crosses');
  assert.ok(saw.alive(), 'and flies on');
  // Glass thrown into three mites takes the ones in its splash; a leech thrown into one pins it.
  const glass = newRoom(null);
  const hit = glass.spawn('mite', 300, 0), beside = glass.spawn('mite', 320, 20), far = glass.spawn('mite', 300, 90);
  const shard = glass.spawn('remain:glass_shards', 270, 0);
  glass.w.call.push(shard, 120, 0, 1, 5);
  glass.step(0.5);
  assert.ok(!glass.alive(hit) && !glass.alive(beside), 'splash');
  assert.ok(glass.alive(far) && !glass.alive(shard), 'only in its radius, and it is spent');
  const glue = newRoom(null);
  const caught = glue.spawn('mite', 300, 0);
  const leech = glue.spawn('remain:leech_glue', 270, 0);
  glue.w.call.push(leech, 120, 0, 1, 5);
  glue.step(1.5);
  assert.ok(glue.alive(caught) && !glue.alive(leech), 'stuck, not killed; the glue is spent');
  console.log(`glue: caught mite moves at ${num(glue.speed(caught))} wu/s 1.3 s later`);
  assert.ok(glue.speed(caught) < 2);
  // A ship of the pilot's side standing in a pool is bitten too.
  const acid = newRoom('spitter', { at: [[150, 0]] });
  const n = acid.w.h[L.H_ON];
  acid.w.out.O_X[n] = 8; acid.w.out.O_Z[n] = 0; acid.w.out.O_R[n] = 6; acid.w.out.O_KIND[n] = 2; acid.w.out.O_TEAM[n] = 0; acid.w.out.O_INVM[n] = 0.01;
  acid.w.h[L.H_ON] = n + 1;
  acid.step(10);
  assert.ok(acid.said(L.E_STRIKE).some((e) => e.a === n && near(e.b, 3.5, 0.01)), 'the ally is bitten');
});

test('a swollen body under a linker waits for the shield to drop, as today', () => {
  const now = newRoom('shield_linker', { at: [[150, 0]] });
  const bag = now.spawn('bellows', 200, 0);
  now.kill(L.C_SHOT, bag); now.step(0.1);
  assert.ok(now.w.mark.FLAGS[bag] & L.FLAG_SHIELDED, 'shield up over a lit fuse');
  now.events.length = 0;
  now.step(family('bellows').swellS + 1);
  assert.ok(now.alive(bag), 'the shield holds the burst');
  assert.equal(now.said(L.E_WARDED).length, 0, 'and it waits without saying so every step');
  now.kill(L.C_BLAST); now.step(2 * DT);
  assert.ok(!now.alive(bag), 'and it goes off once the shield drops');
});

test('an assembler robbed of a plate during the weld builds nothing and spends nothing', () => {
  const now = newRoom('assembler', { at: [[100, 0]] });
  const plates = [now.spawn('remain:scrap_plate', 108, 0), now.spawn('remain:scrap_plate', 108, 12)];
  now.until(() => now.phase() === L.WINDUP, 10);
  const target = now.w.body.CHAN[now.slots[0]] - 1;
  now.kill(L.C_BLAST, plates.find((i) => i !== target));
  now.step(family('assembler').assembleS + 0.5);
  assert.equal(now.enemies().length, 1, 'nothing built from one plate');
  assert.ok(now.alive(target), 'the other plate is left lying');
});

test("a dying linker's charge flinches away", () => {
  const now = newRoom('shield_linker', { at: [[150, 0]] });
  const mite = now.spawn('mite', 200, 0);
  now.step(0.1);
  const before = now.w.body.VX[mite];
  now.kill(L.C_BLAST); now.step();
  const gain = now.w.body.VX[mite] - before;
  data('shield_linker', 'flinch on its charge, wu/s', rowOf('shield_linker').PUSH, num(gain));
  assert.ok(gain > rowOf('shield_linker').PUSH * 0.6, 'pushed away from the linker');
});

test('every death is told once, and pays as the old engine did', () => {
  const run = (name, set, wantPaid, bodies) => {
    const now = newRoom(null);
    set(now);
    now.step(5);
    const died = now.said(L.E_DIED).filter((e) => !kinds.meta[e.c - FIRST].id.startsWith('remain:') && e.a !== L.C_CLEAR);
    const paid = died.filter((e) => e.b > 0).length;
    console.log(`pay: ${name.padEnd(36)} told ${died.length}, paid ${paid}`);
    assert.equal(died.length, bodies, `${name}: each body told once`);
    assert.equal(paid, wantPaid, `${name}: paid`);
  };
  const hit = (now, i, credit) => now.w.call.hit(i, now.w.mark.GEN[i], 999, L.C_BLAST, credit);
  run('splitter and its three young, shot', (r) => {
    hit(r, r.spawn('splitter', 300, 0), 1);
    r.step();
    for (const i of r.enemies()) hit(r, i, 1);
  }, 4, 4);
  run('a swell lit by nobody, own fuse', (r) => { const i = r.spawn('bellows', 300, 0); r.w.call.hit(i, r.w.mark.GEN[i], 999, L.C_SHOT, 0); }, 1, 1);
  run('a fuse near the pilot', (r) => r.spawn('lantern_cyst', 30, 0), 1, 1);
  run("shards of the pilot's kill", (r) => { const g = r.spawn('glassback', 300, 0); r.spawn('mite', 310, 0); r.w.call.hit(g, r.w.mark.GEN[g], 999, L.C_CRASH, 1); }, 2, 2);
  run('a turret sweeping a mite nobody touched', (r) => { r.spawn('beam_turret', 80, 0); r.spawn('mite', 40, 2); }, 0, 1);
});


test('stone between a turret and the pilot stops its beam', () => {
  const bitten = (rocks) => {
    const r = newRoom('beam_turret', { at: [[80, 0]], rocks });
    r.step(8);
    return r.hurts().length;
  };
  assert.ok(bitten([]) > 0, 'in the open it hurts');
  assert.equal(bitten([[40, 0, 14]]), 0);
});

test('two welders finishing together use one wreck once', () => {
  const now = newRoom('repair_drone', { at: [[100, 0], [100, 16]] });
  const w = now.w, n = w.h[L.H_ON];
  w.out.O_X[n] = 108; w.out.O_Z[n] = 8; w.out.O_R[n] = 2; w.out.O_KIND[n] = 3; w.out.O_SALVAGE[n] = 77;
  w.h[L.H_ON] = n + 1;
  for (const i of now.slots) w.body.COOL[i] = 0;
  now.step(DT);
  assert.ok(now.slots.every((i) => now.phase(i) === L.WINDUP), 'both took up the same wreck');
  now.step(family('repair_drone').repairS + 2 * DT);
  assert.equal(now.said(L.E_SPENT).length, 1, 'one wreck, taken once');
  assert.equal(now.enemies().length, 3, 'and one body built from it');
});
