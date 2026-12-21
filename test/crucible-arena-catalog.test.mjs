// The arena row's completeness contract — EC-G14, PR #981.
//
// The Swarm door now offers exactly three finished rooms (the Foundry plus the two
// authored space levels). The four law-only rooms cut from the door by
// fh2-feel-environment-delete-law-only-rooms-door are still in COMBAT_LAB_ARENAS until
// the data-delete job; they must be named in the unreachability table below, never
// silently dropped. (Ceres Belt and Tethys Exchange already left the catalog.)
// The tests pin the contract that keeps this honest:
//
//   • every catalog arena is described on the door, OR is named in the unreachability
//     table with its reason — silence in BOTH lists fails;
//   • the door lists exactly the three finished rooms, derived from
//     SPACE_LEVEL_ARENA_IDS plus the Foundry id;
//   • every described card is complete (name, pitch, real signature names) and has a face;
//   • every described arena's launch mapping resolves (real sector, finite spawn);
//   • a room with no authored star gate is never locked by the ladder — the lock copy can
//     never promise an unlock that cannot be earned.
//
// Headless; data-level only; no wall clock.

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { COMBAT_LAB_ARENAS } from '../src/data/combatLabSetups.js';
import { SECTORS } from '../src/data/sectors.js';
import { survivalArenaSpawn } from '../src/data/survivalArenas.js';
import { SWARM_EVENT_BY_ID, SWARM_EVENT_TABLES } from '../src/data/swarmEvents.js';
import { SWARM_ROOM_EARN_LAW } from '../src/data/swarmLadder.js';
import {
  ARENA_DESCRIPTIONS,
  ARENA_TILE,
  crucibleArenaLadderLocked,
  crucibleDoorArenaIds,
} from '../src/ui/screens/crucible.js';

const CATALOG_IDS = COMBAT_LAB_ARENAS.map((arena) => arena.id);
const SECTOR_IDS = new Set(SECTORS.map((sector) => sector.id));

// A catalog room the door does not offer must be named here WITH its reason — never left
// out of both lists. These four law-only rooms left Swarm (fh2-x-swarm-rooms-cut): no seed,
// no waves, no law; old saves fold onto the Foundry. Their catalog rows stay so stored
// records and history still name the room they were flown in.
const PROVABLY_UNREACHABLE = new Map([
  ['cinder_sluice', 'law-only room retired from Swarm (fh2-x-swarm-rooms-cut); its catalog row stays for stored records'],
  ['storm_lattice', 'law-only room retired from Swarm (fh2-x-swarm-rooms-cut); its catalog row stays for stored records'],
  ['asteroid_mill', 'law-only room retired from Swarm (fh2-x-swarm-rooms-cut); its catalog row stays for stored records'],
  ['the_hive', 'law-only room retired from Swarm (fh2-x-swarm-rooms-cut); its catalog row stays for stored records'],
]);

// ---------------------------------------------------------------------------------------------
// 1. The filter the door paints is the whole catalog — no silent gaps.
// ---------------------------------------------------------------------------------------------

test('every catalog arena is offered on the door or provably unreachable', () => {
  for (const arena of COMBAT_LAB_ARENAS) {
    const described = ARENA_DESCRIPTIONS[arena.id];
    if (described) {
      assert.ok(!PROVABLY_UNREACHABLE.has(arena.id),
        `${arena.id} is both described and declared unreachable`);
      continue;
    }
    assert.ok(PROVABLY_UNREACHABLE.has(arena.id),
      `${arena.id} is missing from the door's catalog with no unreachability proof`);
  }
});

test('the door paints exactly three rooms — nothing silently dropped', () => {
  const offered = crucibleDoorArenaIds(COMBAT_LAB_ARENAS);
  assert.deepEqual(offered, ['helios_core', 'lagrange_crucible', 'cryo_drift'],
    'three rooms replace the room row');
  for (const id of offered) {
    assert.ok(ARENA_DESCRIPTIONS[id], `${id} is painted but has no card`);
    assert.ok(PROVABLY_UNREACHABLE.has(id) === false, `${id} is both offered and unreachable`);
  }
  const dropped = CATALOG_IDS.filter((id) => !offered.includes(id));
  assert.deepEqual(dropped,
    ['cinder_sluice', 'storm_lattice', 'asteroid_mill', 'the_hive'],
    'the row drops only the four named rooms');
  // A dropped room is named in the unreachability table and has no door card — cut by
  // decision, not by accident.
  for (const id of dropped) {
    assert.ok(PROVABLY_UNREACHABLE.has(id), `${id} dropped with no named reason`);
    assert.equal(ARENA_DESCRIPTIONS[id], undefined, `${id} left the row but kept its card`);
  }
});

test('no orphan cards — every described arena exists in the catalog', () => {
  for (const id of Object.keys(ARENA_DESCRIPTIONS)) {
    assert.ok(CATALOG_IDS.includes(id),
      `${id} is described on the door but is not a Combat Lab arena`);
  }
});

// ---------------------------------------------------------------------------------------------
// 2. Every card is a complete, honest card.
// ---------------------------------------------------------------------------------------------

test('every described card names the room and its law in real words', () => {
  for (const [id, card] of Object.entries(ARENA_DESCRIPTIONS)) {
    assert.ok(Array.isArray(card) && card.length === 3, `${id} is not a [name, pitch, signatures] card`);
    const [name, pitch, signatures] = card;
    assert.ok(typeof name === 'string' && name.length > 0, `${id} has no room name`);
    assert.ok(typeof pitch === 'string' && pitch.length > 0, `${id} has no authored pitch`);
    assert.ok(typeof signatures === 'string', `${id} signatures is not a string`);
    for (const text of [name, pitch, signatures]) {
      assert.ok(!/undefined|NaN|\[object/.test(text), `${id} renders badly: ${text}`);
    }
  }
});

test('signature names come only from events that exist and have authored names', () => {
  // The card assembles signature text straight off the event table; an id without a def
  // would render a gap, an id without a name would render nothing.
  for (const [arenaId, table] of Object.entries(SWARM_EVENT_TABLES)) {
    for (const eventId of table) {
      const def = SWARM_EVENT_BY_ID[eventId];
      assert.ok(def && typeof def.name === 'string' && def.name.length > 0,
        `${arenaId} advertises event ${eventId} with no authored name`);
    }
  }
});

test('every described arena has a face — its authored tile', () => {
  // A described room with no tile is a card that renders nothing.
  for (const id of Object.keys(ARENA_DESCRIPTIONS)) {
    assert.ok(ARENA_TILE[id],
      `${id} has no authored tile — the card would render blank`);
  }
});

// ---------------------------------------------------------------------------------------------
// 3. Every door leads somewhere real.
// ---------------------------------------------------------------------------------------------

test('every catalog arena resolves a real sector and a finite spawn', () => {
  for (const arena of COMBAT_LAB_ARENAS) {
    assert.ok(SECTOR_IDS.has(arena.sectorId),
      `${arena.id} names sector ${arena.sectorId} which does not exist`);
    const spawn = survivalArenaSpawn(arena.id);
    assert.ok(spawn && spawn.pos, `${arena.id} has no launchable spawn mapping`);
    assert.ok(Number.isFinite(spawn.pos.x) && Number.isFinite(spawn.pos.z),
      `${arena.id} spawn is not finite: ${JSON.stringify(spawn.pos)}`);
  }
});

// ---------------------------------------------------------------------------------------------
// 4. The ladder gate never lies.
// ---------------------------------------------------------------------------------------------

test('a room with no authored star gate is never locked by the climb', () => {
  // The side rooms have no gate and no ladder seed: locking them would paint "opens at 0
  // ladder stars" on a door that could never open. SWARM-FIRST-RUN-1: they also wait off
  // the first-run row until they are real rooms — but reachable by code, they never wear
  // a ladder lock.
  for (const id of ['ceres_belt', 'tethys_hub']) {
    assert.equal(SWARM_ROOM_EARN_LAW[id], undefined, `${id} grew an earn law — re-aim this test`);
    assert.equal(crucibleArenaLadderLocked(null, id), false, `${id} locked on an empty profile`);
    assert.equal(crucibleArenaLadderLocked({ arenas: {} }, id), false, `${id} locked on a real profile`);
  }
});

test('the Foundry is open from the first run, the other two rooms are earned; retired rooms carry no law', () => {
  // FND-PLAY-BETWEEN-RUNS: Lagrange opens on the first Iron Maw kill, Cryo on the first
  // clear of round 15. The Foundry is open on an empty profile.
  const broke = { arenas: {} };
  assert.equal(crucibleArenaLadderLocked(broke, 'helios_core'), false, 'the Foundry locked on an empty profile');
  for (const id of ['lagrange_crucible', 'cryo_drift']) {
    assert.ok(SWARM_ROOM_EARN_LAW[id], `${id} has an earn law`);
    assert.equal(crucibleArenaLadderLocked(broke, id), true, `${id} open on an empty profile`);
  }
  for (const id of PROVABLY_UNREACHABLE.keys()) {
    assert.equal(SWARM_ROOM_EARN_LAW[id], undefined, `${id} still carries an earn law`);
  }
  // A profile that cleared every zone everywhere opens the whole climb.
  const rich = {
    arenas: Object.fromEntries(
      Object.keys(SWARM_ROOM_EARN_LAW)
        .map((id) => [id, { zones: { 0: { stars: 3 }, 1: { stars: 3 }, 2: { stars: 3 } } }]),
    ),
  };
  for (const id of Object.keys(SWARM_ROOM_EARN_LAW)) {
    assert.equal(crucibleArenaLadderLocked(rich, id), false, `${id} still locked on a full climb`);
  }
});
