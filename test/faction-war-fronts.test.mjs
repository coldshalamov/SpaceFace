import test from 'node:test';
import assert from 'node:assert/strict';

import { FACTION_META } from '../src/data/factions.js';
import { SECTORS } from '../src/data/sectors.js';
import { factions as factionsBase } from '../src/systems/factions.js';

const PAIR_KEY = 'faction_reach:faction_scn';
const FRONT_SECTOR = 'sector_helios_prime'; // contested sector for reach:scn
const QUIET_SECTOR = 'sector_vesta_forge'; // Helios neighbour contested by no pair
const PLAYER_ID = 'player_ship';

// PQ-170.00 — "fronts you can tilt": a physical player action inside a contested sector must
// feed the war ledger through factions (the sole conflict/owner writer), bank momentum, and be
// able to flip the sector's runtime owner — with a player-facing receipt.

test('a player kill on the contested front banks momentum and lean; a remote kill does not', () => {
  const onFront = harness({ sectorId: FRONT_SECTOR });
  kill(onFront, { factionId: 'faction_scn', victimClass: 'fighter' });

  const c = onFront.state.conflicts[PAIR_KEY];
  assert.ok(c, 'front kill opens the conflict ledger through factions');
  assert.ok(c.playerLean < 0, 'killing side B hulls leans the player toward side A');
  assert.ok(c.momentum < 0, 'front kill banks momentum toward the favored side');
  assert.equal(c.front.frontKills, 1);
  assert.equal(c.front.blockade, 0);
  assert.equal(c.front.siege, 0);
  assert.ok(onFront.events.some((e) => e.event === 'conflict:frontAction'
    && e.payload.pairKey === PAIR_KEY && e.payload.sectorId === FRONT_SECTOR),
    'front actions emit a receipt for downstream presentation');

  const remote = harness({ sectorId: 'sector_vesper_drift' }); // not contested by this pair
  kill(remote, { factionId: 'faction_scn', victimClass: 'fighter' });
  const rc = remote.state.conflicts[PAIR_KEY];
  assert.ok(!rc || !rc.front || rc.front.frontKills === 0,
    'a kill off the front never banks front momentum');
});

test('blockade and siege verbs bank extra momentum inside the front ledger', () => {
  const h = harness({ sectorId: FRONT_SECTOR });
  kill(h, { factionId: 'faction_scn', victimClass: 'hauler' }); // lane blockade
  kill(h, { factionId: 'faction_scn', victimClass: 'capital' }); // siege target

  const front = h.state.conflicts[PAIR_KEY].front;
  assert.equal(front.blockade, 1, 'a logistics kill on the front reads as blockade work');
  assert.equal(front.siege, 1, 'a capital kill on the front reads as siege work');
  assert.equal(front.frontKills, 2);
});

test('a wrecking-ball kill with no killerId still counts when the receipt says playerCaused', () => {
  const h = harness({ sectorId: FRONT_SECTOR });
  // Massline provenance: presentation carries playerCaused even when killerId is absent.
  h.bus.emit('entity:killed', {
    id: 'npc_1',
    type: 'ship',
    factionId: 'faction_scn',
    victimClass: 'capital',
    killerId: null,
    pos: { x: 0, z: 0 },
    presentation: { cause: 'terrain_collision', playerCaused: true, surface: 'terrain' },
  });

  const c = h.state.conflicts[PAIR_KEY];
  assert.ok(c, 'a slung-rock kill on the front still reaches the conflict ledger');
  assert.equal(c.front.thrown, 1, 'thrown-mass kills record the wrecking-ball verb');
  assert.equal(c.front.siege, 1);
  assert.ok(c.momentum < -(10 + 6 + 5 - 1), 'wrecking-ball siege banks the largest kick');
});

test('front momentum flips the sector owner mid-war and announces the change', () => {
  const h = harness({ sectorId: FRONT_SECTOR });
  h.state.world.sectors[FRONT_SECTOR].owner = 'faction_scn';
  h.state.conflicts[PAIR_KEY] = {
    tension: 90, state: 'war', playerLean: 0.4, momentum: -95,
    front: { frontKills: 0, blockade: 0, siege: 0, thrown: 0 },
  };

  kill(h, { factionId: 'faction_scn', victimClass: 'capital' }); // lean = -1, kick = 6+10
  assert.equal(h.state.world.sectors[FRONT_SECTOR].owner, 'faction_reach',
    'one player action on a hot front flips the runtime sector owner');
  assert.ok(h.events.some((e) => e.event === 'conflict:flip'
    && e.payload.sectorId === FRONT_SECTOR && e.payload.newOwner === 'faction_reach'),
    'the flip still emits the authoritative conflict:flip receipt');
  assert.ok(h.events.some((e) => e.event === 'toast'
    && /HELIOS PRIME/i.test(e.payload.text) && /REACH/i.test(e.payload.text)),
    'the flip announces itself to the player in plain language');
});

test('the front ledger survives save/load inside the serialized conflict record', () => {
  const h = harness({ sectorId: FRONT_SECTOR });
  kill(h, { factionId: 'faction_scn', victimClass: 'hauler' });
  const saved = structuredClone(h.sys.serialize());

  const resumed = harness({ sectorId: FRONT_SECTOR });
  resumed.sys.deserialize(saved);
  const c = resumed.state.conflicts[PAIR_KEY];
  assert.ok(c.front, 'deserialize preserves the front ledger');
  assert.equal(c.front.blockade, 1);
  assert.equal(c.front.frontKills, 1);
});

// ── P3 — one incident belongs to the right front ──────────────────────────────────────────
// One adjudicated incident (law truth + entity:killed, the shape lawSecurity publishes and
// factions-restore-dedupe replays) is followed through the faction owner: the standing delta
// and the front momentum must land on the front of the sector the incident originated in,
// exactly once, however often or from wherever it is replayed.

test('P3-A: an adjudicated incident in its contested origin sector lands standing and momentum on that front only', () => {
  const h = harness({ sectorId: FRONT_SECTOR });
  assert.equal(h.state.factions.faction_scn.rep, 0, 'fixture: Concord starts neutral');

  adjudicatedIncident(h);

  // Standing: the charged cause books -25 durably; rival approval for the kill spills
  // back onto Concord (reach/vael/pitborn at +6, relations -0.6/-0.5/-0.6), netting -36.
  assert.deepEqual(h.state.factions.faction_scn.causeLosses,
    [{ causeId: 'kill:wr_p3_origin', applied: -25, settled: false }]);
  assert.equal(h.state.factions.faction_scn.rep, -36);
  // Front: tension feed (+1.5) plus the front feed (+0.5 tension, -0.15 lean, -6 momentum).
  assert.deepEqual(Object.keys(h.state.conflicts), [PAIR_KEY],
    'no unrelated front is opened by the incident');
  const c = h.state.conflicts[PAIR_KEY];
  assert.equal(c.front.frontKills, 1);
  assert.equal(c.momentum, -6);
  assert.equal(c.tension, 2);
  assert.equal(c.playerLean, -0.25);
  const actions = h.events.filter((e) => e.event === 'conflict:frontAction');
  assert.equal(actions.length, 1);
  assert.equal(actions[0].payload.sectorId, FRONT_SECTOR);
  assert.equal(actions[0].payload.pairKey, PAIR_KEY);
});

test('P3-B: the same incident presented from quiet neighbouring Vesta still banks on its Helios origin front', () => {
  const h = harness({ sectorId: QUIET_SECTOR });

  // The receipt carries its originating sector; the player has since moved on to Vesta.
  // A later position must not move an earlier incident.
  adjudicatedIncident(h, { originSectorId: FRONT_SECTOR });

  assert.deepEqual(h.state.factions.faction_scn.causeLosses,
    [{ causeId: 'kill:wr_p3_origin', applied: -25, settled: false }],
    'standing still lands from the adjudicated cause');
  const c = h.state.conflicts[PAIR_KEY];
  assert.ok(c, 'the origin front record exists');
  assert.equal(c.front.frontKills, 1, 'the origin front banks the kill, not the quiet sector');
  assert.equal(c.momentum, -6);
  assert.equal(c.tension, 2);
  assert.equal(c.playerLean, -0.25);
  assert.deepEqual(Object.keys(h.state.conflicts), [PAIR_KEY],
    'the quiet sector gains no front of its own');
  const actions = h.events.filter((e) => e.event === 'conflict:frontAction');
  assert.equal(actions.length, 1);
  assert.equal(actions[0].payload.sectorId, FRONT_SECTOR);
});

test('P3-C: duplicating the adjudicated incident exactly replays no second standing or momentum', () => {
  const h = harness({ sectorId: FRONT_SECTOR });
  adjudicatedIncident(h);
  const before = structuredClone(h.state.conflicts[PAIR_KEY]);
  assert.equal(h.state.factions.faction_scn.rep, -36, 'fixture: first adjudication landed');

  adjudicatedIncident(h); // exact replay: same truth, same kill, same reportId

  assert.equal(h.state.factions.faction_scn.rep, -36, 'no second standing delta');
  assert.deepEqual(h.state.factions.faction_scn.causeLosses,
    [{ causeId: 'kill:wr_p3_origin', applied: -25, settled: false }],
    'the durable cause receipt (P2) still holds one row');
  assert.deepEqual(h.state.conflicts[PAIR_KEY], before, 'no second momentum, tension or lean');
  assert.equal(h.events.filter((e) => e.event === 'conflict:frontAction').length, 1);
});

test('P3-C wrecking-ball: duplicating a caused-slam receipt banks the front tilt once', () => {
  const h = harness({ sectorId: FRONT_SECTOR });
  // Existing massline shape (see the wrecking-ball test above): no killerId, playerCaused.
  const wreckingBall = () => h.bus.emit('entity:killed', {
    id: 'npc_1',
    type: 'ship',
    factionId: 'faction_scn',
    victimClass: 'capital',
    killerId: null,
    pos: { x: 0, z: 0 },
    presentation: { cause: 'terrain_collision', playerCaused: true, surface: 'terrain' },
  });

  wreckingBall();
  const c = h.state.conflicts[PAIR_KEY];
  assert.equal(c.momentum, -21, 'fixture: 6 base + 10 siege + 5 thrown, leaning away from Concord');

  wreckingBall(); // exact replay of the same receipt

  assert.equal(c.front.frontKills, 1, 'one receipt, one front kill');
  assert.equal(c.front.thrown, 1);
  assert.equal(c.front.siege, 1);
  assert.equal(c.momentum, -21, 'no second momentum bank');
  assert.equal(c.tension, 2);
  assert.equal(c.playerLean, -0.25);
  assert.equal(h.events.filter((e) => e.event === 'conflict:frontAction').length, 1);
});

test('P3-D: after a day away and a revisit to Helios the incident is neither re-attributed nor re-applied', () => {
  const h = harness({ sectorId: FRONT_SECTOR });
  adjudicatedIncident(h);
  assert.equal(h.state.factions.faction_scn.rep, -36, 'fixture: adjudication landed at origin');

  h.state.world.currentSectorId = QUIET_SECTOR;
  h.bus.emit('day:tick', { elapsed: 1 });
  h.state.world.currentSectorId = FRONT_SECTOR; // revisit the origin sector

  // The day tick only decays standing toward neutral (factions.js day decay: -36 -> -34);
  // the cold front accrues no war momentum and the revisit itself moves nothing.
  assert.equal(h.state.factions.faction_scn.rep, -34);
  assert.deepEqual(Object.keys(h.state.conflicts), [PAIR_KEY]);
  const c = h.state.conflicts[PAIR_KEY];
  assert.equal(c.front.frontKills, 1);
  assert.equal(c.momentum, -6, 'momentum still reflects exactly one adjudication');
  assert.equal(c.tension, 2);
  assert.equal(c.playerLean, -0.25);

  // Even replaying the receipt on the revisit cannot re-apply it: the durable cause
  // receipt outlives the day boundary.
  adjudicatedIncident(h);
  assert.equal(h.state.factions.faction_scn.rep, -34);
  assert.equal(c.front.frontKills, 1);
  assert.equal(c.momentum, -6);
  assert.deepEqual(h.state.factions.faction_scn.causeLosses,
    [{ causeId: 'kill:wr_p3_origin', applied: -25, settled: false }]);
  assert.equal(h.events.filter((e) => e.event === 'conflict:frontAction').length, 1);
});

// ── harness ────────────────────────────────────────────────────────────────────────────────

// One adjudicated incident: the law's witness truth (`law:killedAdjudicated`, the shape
// lawSecurity publishes in publishTruth and factions-restore-dedupe replays), then the kill
// it adjudicates in the same dispatch. Charged/direct with a durable reportId, so standing
// books through the P2 cause-loss ledger. `originSectorId` stamps the sector the incident
// originated in onto both receipts.
function adjudicatedIncident(h, { originSectorId } = {}) {
  h.state.tick = 11;
  h.bus.emit('law:killedAdjudicated', {
    victimEntityId: 'npc_p3',
    victimStableId: 'wr_p3_origin',
    outcome: 'charged',
    witnessed: true,
    witnessCount: 1,
    witnessStableIds: ['witness_p3'],
    evidenceClass: 'direct',
    kind: 'unlawful_kill',
    reportId: 'kill:wr_p3_origin',
    victimClass: 'fighter',
    factionId: 'faction_scn',
    cause: 'kinetic',
    playerCaused: true,
    ...(originSectorId ? { sectorId: originSectorId } : {}),
    tick: 11,
  });
  h.bus.emit('entity:killed', {
    id: 'npc_p3',
    type: 'ship',
    factionId: 'faction_scn',
    victimClass: 'fighter',
    killerId: PLAYER_ID,
    witnessed: true,
    pos: { x: 0, z: 0 },
    presentation: { cause: 'kinetic', surface: null, playerCaused: true },
    ...(originSectorId ? { sectorId: originSectorId } : {}),
  });
}

function kill(h, { factionId, victimClass }) {
  h.bus.emit('entity:killed', {
    id: `npc_${factionId}_${victimClass}`,
    type: 'ship',
    factionId,
    victimClass,
    killerId: PLAYER_ID,
    witnessed: false,
    pos: { x: 0, z: 0 },
  });
}

function harness({ sectorId }) {
  const factions = {};
  for (const f of FACTION_META) {
    factions[f.id] = {
      rep: f.startingRep || 0,
      tier: 'Neutral',
      aggro: false,
      bribesPaid: 0,
      lastDelta: { value: 0, reason: 'init', t: 0 },
      knownContrabandStrikes: 0,
      discoveredHostileBy: 0,
      power: 10,
      powerNonce: 0,
    };
  }
  const state = {
    playerId: PLAYER_ID,
    simTime: 123,
    meta: { seed: 'war-fronts' },
    world: {
      currentSectorId: sectorId,
      sectors: Object.fromEntries(SECTORS.map((s) => [s.id, { owner: s.factionId || null }])),
    },
    factions,
    conflicts: {},
    entityList: [],
    entities: new Map(),
  };
  const events = [];
  const handlers = new Map();
  const bus = {
    on(event, fn) {
      const list = handlers.get(event) || [];
      list.push(fn);
      handlers.set(event, list);
    },
    emit(event, payload) {
      events.push({ event, payload });
      for (const fn of handlers.get(event) || []) fn(payload);
    },
  };
  const sys = { ...factionsBase };
  sys.init({ state, bus, helpers: { queryRadius: () => [] } });
  sys.newGame();
  return { state, events, bus, sys };
}
