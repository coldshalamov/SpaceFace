// Adventure's light packs in the production sim host: a raid brings a swarm beside its ships, the swarm fights
// and is fought, pays its share, leaves, and is never saved.
import test from 'node:test';
import assert from 'node:assert/strict';
import { bootSimHost } from '../../scripts/test-kit/simHost.mjs';
import { scalarHitToDamagePacket } from '../../src/combat/damage.js';
import { placeEntity } from '../../src/sim/runtime/simScenarioDriver.js';
import { makeEnemySpawnSpec } from '../../src/systems/enemySpawnSpec.js';
import { LIGHT_PACK } from '../../src/data/lightPacks.js';
import * as L from '../../src/core/battle/battleLayout.js';

const SECTOR = 'sector_sker_haven';
const RAID = 'r7_raid';

/** Did it fly into standing rock? A volatile rock going off throws the whole field about, and what a flying rock mows
 * down says nothing of how the swarm steers. */
function flewIntoRock(s, row) {
  let near = null, gap = Infinity;
  for (const e of s.entityList) {
    if (e.alive === false || (e.type !== 'asteroid' && e.type !== 'station' && e.type !== 'wreck')) continue;
    const d = Math.hypot(e.pos.x - row.x, e.pos.z - row.z) - (e.radius || 0);
    if (d < gap) { gap = d; near = e; }
  }
  return gap < 20 && Math.hypot(near.vel?.x || 0, near.vel?.z || 0) < 20;
}

async function raid(ctx) {
  const h = await bootSimHost({ seed: 4242 });
  ctx.after(() => h.dispose());
  await h.enterFlight({ steps: 30 });
  const s = h.state, helpers = h.runtime.getHelpers();
  s.settings.gameplay.lightSwarm = true;
  h.registry.get('world').enterSector(SECTOR);
  await h.step(30);
  const player = s.entities.get(s.playerId);
  player.flags = { ...player.flags, invuln: true };
  const tally = { money: 0, xp: 0, dead: 0, credited: 0, causes: {}, intoRock: 0 };
  h.bus.on('economy:grantCredits', (p) => { if (/^(kill|bounty|loot)/.test(p.reason)) tally.money += p.amount; });
  h.bus.on('pilot:xpEarned', (p) => { tally.xp += p.xp; });
  h.bus.on('light:killed', (p) => {
    tally.dead += p.removedCount;
    tally.credited += p.count;
    for (const r of p.rows) {
      tally.causes[r.cause] = (tally.causes[r.cause] || 0) + 1;
      if (r.cause === 'terrain' && flewIntoRock(s, r)) tally.intoRock++;
    }
  });
  const asked = h.registry.get('encounterDirector').requestAuthoredEncounter(
    { shapeId: 'ambush_snare', encounterId: RAID, sectorId: SECTOR, force: true });
  assert.equal(asked.ok, true);
  const ships = () => (s.encounterDirector.live[RAID]?.ids || []).map((id) => s.entities.get(id)).filter((e) => e?.alive);
  /** Enemy rows, without mines and wreck pieces. */
  const enemies = () => s.battle?.enemies || 0;
  /** The pilot stays with the fight, or the ambush counts him as escaped. */
  const stay = async (seconds, each, pilotOffset = 150) => {
    for (let i = 0; i < seconds; i++) {
      const lead = ships()[0];
      if (lead) placeEntity(player, lead.pos.x + pilotOffset, lead.pos.z, 0);
      await h.step(60);
      each?.();
    }
  };
  const kill = (target) => helpers.routeCombatDamage({ attackerId: s.playerId, targetId: target.id,
    origin: { kind: 'weapon', id: 'test' }, packet: scalarHitToDamagePacket({ damage: 1e6, damageType: 'kinetic',
      pos: target.pos, source: { kind: 'weapon', id: 'test' } }) });
  const rows = () => helpers.lightTable()?.rows() || 0;
  const slots = () => {
    const t = helpers.lightTable(), out = [];
    for (let i = 0; t && i < t.world.h[L.H_BHIGH]; i++) if (t.world.mark.CLASS[i] === L.ENEMY) out.push(i);
    return out;
  };
  return { h, s, helpers, player, tally, ships, stay, kill, rows, enemies, slots };
}

test('a raid brings at least 150 rows, fights 60 seconds, pays its share, clears and reloads clean', async (ctx) => {
  const { h, s, helpers, tally, ships, stay, kill, rows, enemies, slots } = await raid(ctx);
  let peak = 0, shipsAtPeak = 0, roster = 0;
  const most = { shots: 0, outside: 0 };
  await stay(60, () => {
    roster = Math.max(roster, ships().length);
    const head = helpers.lightTable()?.world.h;
    if (head) { most.shots = Math.max(most.shots, head[L.H_QN]); most.outside = Math.max(most.outside, head[L.H_ON]); }
    if (enemies() > peak) { peak = enemies(); shipsAtPeak = ships().length; }
  });
  console.log('peak enemy rows', peak, 'with ships', shipsAtPeak, 'of', roster, 'left at 60 s', enemies(), JSON.stringify(tally.causes), 'into rock', tally.intoRock);
  // The swarm steers round the rocks: a steering change once flew 364 of 370 into them inside this minute.
  assert.ok(tally.intoRock < peak * 0.15, `${tally.intoRock} of ${peak} flew into rock`);
  // Table room, sampled once a second.
  console.log('refused', helpers.lightTable().world.h[L.H_REFUSED], 'most shots', most.shots, 'most outside', most.outside);
  assert.equal(helpers.lightTable().world.h[L.H_REFUSED], 0);
  assert.ok(peak >= 150, `peak ${peak}`);
  assert.ok(shipsAtPeak > 0);
  assert.ok(peak <= LIGHT_PACK.max);

  const before = { money: tally.money, xp: tally.xp, credited: tally.credited, dead: tally.dead };
  let lost = 0;
  h.bus.on('faction:repChanged', (p) => { if (p.factionId === 'faction_reach' && p.reason === 'kill_faction_ship') lost -= p.delta; });
  const rep = () => s.factions?.faction_reach?.rep;
  const repBefore = rep();
  let rival = 0;
  h.bus.on('faction:repChanged', (p) => { if (p.reason === 'kill_faction_enemy_ship') rival += p.delta; });
  const t = helpers.lightTable();
  const standing = slots().length;
  for (const i of slots()) t.hit(i, 1e6, L.C_SHOT, true);
  await h.step(2);
  const rowPay = tally.money - before.money;
  console.log('rows cut', standing, 'credited', tally.credited - before.credited, 'money', rowPay, 'xp', tally.xp - before.xp,
    'reach', repBefore, '->', rep());
  assert.ok(tally.credited - before.credited >= standing * 0.9);

  // The rows are reported to the faction owner: its enemies notice, at the rows' share.
  console.log('rival standing from the rows', rival);
  assert.ok(rival > 0, 'rivals hear of the rows');
  const rowsLost = lost;
  lost = 0;
  const shipMoneyBefore = tally.money, shipCount = ships().length, shipRep = rep();
  for (const e of ships()) { kill(e); await h.step(2); }
  const shipPay = tally.money - shipMoneyBefore;
  console.log('ships killed', shipCount, 'money', shipPay, 'reach', shipRep, '->', rep());
  // The whole pack is worth payGrowth of the roster. Set against the ships killed just now, per head.
  // Standing with their own faction: the rows never cost more than their share of what the ships cost.
  console.log('own-faction standing: rows', rowsLost, 'ships', lost);
  assert.ok(rowsLost <= LIGHT_PACK.payGrowth * lost, `rows ${rowsLost}, ships ${lost}`);
  const perShip = shipPay / shipCount;
  const wholePack = rowPay / standing * (tally.dead);
  console.log('a whole pack is worth', Math.round(wholePack), 'against', Math.round(perShip * roster), 'for the roster');
  // The aim is half. A ship's pay is rolled (six paid 1,041 in one run and 1,742 in another), so the band is wide:
  // the pack is worth cutting down and never worth more than the ships it came with.
  assert.ok(wholePack > 0.3 * perShip * roster && wholePack < perShip * roster);

  await h.step(60 * 30);
  assert.equal(rows(), 0);
  assert.equal(s.battle.enemies + s.battle.queued, 0);
  const reloaded = await h.reload();
  assert.equal(reloaded.ok, true);
  assert.equal(JSON.stringify(reloaded.envelope).includes('lightRow'), false);
  await h.step(120);
  assert.equal(rows(), 0);
  assert.equal(s.entityList.filter((e) => e.data?.lightRow).length, 0);
});

// The pilot's own side of the law: a raid that was not plainly after him is judged per kill, at the rows' share.
test('rows of a fighter that could not be lawfully killed cost their share of standing, once', async (ctx) => {
  const h = await bootSimHost({ seed: 7 });
  ctx.after(() => h.dispose());
  await h.enterFlight({ steps: 5 });
  const factions = h.registry.get('factions'), s = h.state;
  factions._witnessed = () => true;
  const moved = { own: 0, rival: 0 }, rivals = new Set();
  h.bus.on('faction:repChanged', (p) => {
    if (p.reason === 'kill_faction_ship' && p.factionId === 'faction_reach') moved.own += p.delta;
    if (p.reason === 'kill_faction_enemy_ship') { moved.rival += p.delta; rivals.add(p.factionId); }
  });
  // One full fighter first, told the same way, to set the measure.
  let told = 0;
  const battle = h.registry.get('battle');
  const tell = (count, share) => battle._tellKills(Array.from({ length: count }, () => ({
    credited: true, factionId: 'faction_reach', share, cleared: false, shipClass: 'fighter',
    cause: 'direct', threat: { credits: 0, baseScore: 0 }, x: 0, z: 0, xp: 0,
    key: `light:${told}:0`, turn: (told++ * 0.6180339887498949) % 1,
  })), s.world.currentSectorId, 'campaign');
  assert.ok(s.factions.faction_reach);
  tell(4, 1);
  const full = { ...moved };
  moved.own = moved.rival = 0;
  for (let i = 0; i < 100; i++) tell(4, 0.01); // 400 rows worth four fighters, in small batches
  console.log('four fighters', JSON.stringify(full), 'four fighters of rows', JSON.stringify(moved));
  assert.ok(full.own < 0 && full.rival > 0);
  assert.ok(Math.abs(moved.own - full.own) <= 1, 'own standing');
  assert.ok(Math.abs(moved.rival - full.rival) <= rivals.size, 'a point either way with each rival');
});

// A raid can be under way across the sector (a yard raid starts on a timer): no swarm drops on a pilot who is away.
test('no rows while the encounter is far from the pilot, rows once he is there', async (ctx) => {
  const { h, s, player, ships, stay, rows } = await raid(ctx);
  // Let the demand run out into a fight with the switch off, so no pack exists yet.
  s.settings.gameplay.lightSwarm = false;
  await stay(12);
  assert.equal(s.encounterDirector.live[RAID]?.phase, 'conflict');
  assert.equal(rows(), 0);
  s.settings.gameplay.lightSwarm = true;
  const packs = h.registry.get('battle').packs;
  const queued = () => h.registry.get('battle')._queue.length;
  const lead = ships()[0];
  placeEntity(player, lead.pos.x + LIGHT_PACK.joinWu + 1500, lead.pos.z, 0);
  packs.update();
  assert.equal(queued() + rows(), 0);
  placeEntity(player, lead.pos.x + 150, lead.pos.z, 0);
  packs.update();
  assert.ok(queued() > 0);
});

test('an ally shoots the swarm and the swarm shoots back; a finished raid leaves instead of vanishing', async (ctx) => {
  const { h, s, helpers, player, tally, ships, stay, rows, slots } = await raid(ctx);
  await stay(20);
  const lead = ships()[0];
  const spec = makeEnemySpawnSpec('corsair_raider', 1, { x: lead.pos.x + 150, z: lead.pos.z + 120 });
  Object.assign(spec, { team: player.team, factionId: 'faction_player', hull: 5000, hullMax: 5000 });
  const ally = helpers.spawnEntity(spec);
  const shot = tally.causes.direct || 0, credited = tally.credited, shield = ally.shield + ally.hull;
  let prey = 0;
  // Follow from the edge of the defence range. Dropping the pilot into the
  // melee can ram a raider and earn a real cook-off in the ally-only window.
  await stay(20, () => {
    const t = helpers.lightTable();
    prey = Math.max(prey, slots().filter((i) => t.world.mark.OWNERID[i]).length);
  }, LIGHT_PACK.defendWu);
  console.log('rows shot by others', (tally.causes.direct || 0) - shot, 'rows hunting others', prey,
    'ally lost', shield - ally.shield - ally.hull);
  assert.ok((tally.causes.direct || 0) > shot, 'an ally kills rows');
  assert.equal(tally.credited, credited, 'and the pilot is not paid for them');
  assert.ok(prey > 0, 'gunner rows are given other targets');
  assert.ok(ally.shield + ally.hull < shield, 'rows hurt it');

  // A row in the Rope's hands is a real ship: saving writes it from its body, never as an entity.
  const bodies = h.registry.get('battle').bodies, t = helpers.lightTable();
  const held = bodies.take(`light:${slots()[0]}:${t.world.mark.GEN[slots()[0]]}`);
  assert.ok(held && held.factionId === 'faction_reach', 'a held row is its encounter faction');
  const envelope = h.registry.get('save').serialize('held');
  assert.equal(JSON.stringify(envelope).includes('lightRow'), false);

  const out = rows();
  assert.ok(out > 0);
  h.registry.get('encounterDirector').abort(s.encounterDirector.live[RAID], 'test');
  await h.step(2);
  assert.ok(rows() > out * 0.5, 'nothing vanishes at once');
  await h.step(60 * 20);
  assert.equal(rows(), 0);
  assert.equal((await h.reload(envelope)).ok, true);
  await h.step(120);
  assert.ok(rows() > 0, 'pack rows restored free after the load');
  assert.equal(s.entityList.filter((e) => e.data?.lightRow).length, 0, 'rows come back free, not held bodies');
});
