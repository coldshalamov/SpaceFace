// §22 A6 — the default route runs the slice (build_map.md §22.3 row A6):
// raid, a throw that kills, cargo in the hold, patrol in frame, dock,
// Swing Drive bought from the first-haul offer, undock with it fitted.
// Two seeds, no debug spawns, no mission-fail — the pilot drives the
// production system set through the player input contract and the live dock/economy seams.

import assert from 'node:assert/strict';
import test from 'node:test';

import { MODULES } from '../src/data/modules.js';
import { NEW_GAME } from '../src/data/newGameDefaults.js';
import { firstHitScan, runOpeningSliceA6 } from '../tools/agentic/a6OpeningSlice.mjs';
import { raidThrowReadout } from './helpers/adventureRaidThrow.mjs';

const BEAT_ORDER = ['raid', 'throw_kill', 'collect', 'patrol_in_frame', 'dock', 'buy_fit', 'undock_fitted'];

test('A6 release waits for a clear throw past a scout drone', () => {
  // The opening Wasp would cross the drone in 1.27 s and reach the rock in 1.91 s.
  const wasp = { id: 2, radius: 8, pos: { x: 0, z: 0 }, vel: { x: 200, z: 0 } };
  const rock = { id: 3, type: 'asteroid', radius: 9, pos: { x: 399, z: 0 } };
  const drone = { id: 4, type: 'drone', radius: 15, pos: { x: 277, z: 0 }, collides: true };
  const scan = (...entities) => firstHitScan(wasp, entities, 1)?.e;
  assert.equal(scan({ ...rock, pos: { x: 18, z: 0 } }), undefined, 'one unit to contact is too late to cut');
  assert.equal(scan({ ...rock, pos: { x: 21, z: 0 } })?.id, rock.id, 'four units leaves a full tick to cut');
  assert.equal(scan(rock, drone), undefined);
  assert.equal(scan(drone, rock), undefined);
  assert.equal(scan({ ...drone, pos: { x: 65, z: 0 } }), undefined, 'a nearby drone is never the aim');
  assert.equal(scan({ ...drone, pos: { x: 430, z: 0 } }, rock), rock);
  assert.equal(scan({ ...drone, collides: false }, rock), rock);
  assert.equal(scan({ ...drone, activity: { simTier: 'S3_DORMANT' } }, rock), rock);
  const ship = { ...drone, type: 'ship', pos: { x: 65, z: 0 } };
  assert.equal(firstHitScan(wasp, [rock, ship], 1, () => false), null, 'do not fire through a friendly');
  assert.equal(firstHitScan(wasp, [ship, rock], 1, e => e === ship)?.e, ship);
});

test('the raid readout distinguishes aiming, contact and a credited ricochet', () => {
  const result = {
    phase: 'collect', playerId: 1,
    throws: [{ payload: 2, latchS: 2, peakWUPerS: 220, peakLineWU: 90,
      cut: { atS: 3, type: 'ship', target: 3 }, release: { atS: 3 },
      contact: { atS: 4, id: 4 } }],
    beats: [{ name: 'raid', t: 1 }, { name: 'throw_kill', t: 5, payload: 2, killerId: 1, victim: 5 }],
    events: [{ ev: 'entity:killed', t: 5, p: { id: 5, killerId: 1, provenance: { weaponId: 'massline' } } }],
  };
  const row = raidThrowReadout(4242, result);
  assert.match(row.summary, /toward ship #3, hit #4 .*killed #5/);
  assert.equal(row.kill.weaponId, 'massline');
  result.beats.pop();
  assert.equal(raidThrowReadout(4242, result).kill, null, 'a nearby death alone does not count');
});

for (const seed of [4242, 8008]) test(`A6 opening slice plays all seven beats in order on seed ${seed}`, { timeout: 900_000 }, async () => {
  const result = await runOpeningSliceA6({ seed });
  const names = result.beats.map(b => b.name);
  const throwRow = raidThrowReadout(seed, result);
  console.log(JSON.stringify(throwRow));
  console.log('beats:', result.beats.map(b => `${b.name}@${b.t.toFixed(1)}`).join(' -> '));
  console.log('final phase:', result.phase, 'credits:', result.credits);

  for (const required of BEAT_ORDER) {
    assert.ok(names.includes(required), `missing beat ${required} (phase ${result.phase}, saw ${names.join(',')})\n${throwRow.summary}`);
  }
  // strict order: each required beat lands after the previous one
  let at = -1;
  for (const required of BEAT_ORDER) {
    const idx = names.indexOf(required);
    assert.ok(idx > at, `beat ${required} out of order`);
    at = idx;
  }
  assert.equal(result.phase, 'done', `scenario ended in ${result.phase}`);
  assert.ok(result.ordered, 'runOpeningSliceA6 did not certify the ordered slice');

  const collected = result.beats.find(b => b.name === 'collect');
  assert.ok(collected.gained > 0, 'the hold must be fuller than it was when the throw landed');
  // An honest opening breaks no law: nobody neutral rammed or shot, no patrol called on the pilot.
  const charges = result.events.filter(e => e.ev === 'law:incidentOpened' && e.p?.attackerId === result.playerId);
  assert.deepEqual(charges.map(e => `${e.p.cause} @${e.t.toFixed(1)}`), [], 'the pilot is charged with nothing');

  const hurt = result.events.filter(e => e.ev === 'combat:damage' && e.p?.attackerId === result.playerId
    && e.p.targetHostileToPlayer === false && e.p.applied > 20 && result.shipIds.has(e.p.targetId));
  assert.deepEqual(hurt.map(e => `#${e.p.targetId} ${e.p.applied.toFixed(0)} @${e.t.toFixed(1)}`), [],
    'nobody who is not in the fight gets hurt');

  // the throw really killed, and the Drive really came off the first-haul rack
  const kill = result.beats.find(b => b.name === 'throw_kill');
  assert.ok(kill && kill.victim != null, 'throw_kill has no victim');
  const buy = result.beats.find(b => b.name === 'buy_fit');
  assert.equal(buy.defId, 'mod_swing_drive_s');
  const purchase = result.events.find(e => e.ev === 'module:purchased' && e.p && e.p.defId === 'mod_swing_drive_s');
  assert.ok(purchase, 'no module:purchased event for the Swing Drive');
  const swing = MODULES.find(d => d.id === 'mod_swing_drive_s');
  assert.equal(purchase.p.price, swing.shopOffers.station_helios.price,
    'purchase must be the Helios first-haul offer, not the catalog price');
  assert.ok(purchase.p.price < swing.price, 'the first-haul rack undercuts the catalog');
  assert.ok(purchase.p.price > NEW_GAME.credits, 'the starting stake alone must not buy it: the slice earns the difference');
  const equipped = result.events.find(e => e.ev === 'module:equipped' && e.p && e.p.defId === 'mod_swing_drive_s');
  assert.ok(equipped, 'Swing Drive was bought but never fitted');
});
