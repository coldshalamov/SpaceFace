// World-stills stage table (fh2-look-world-place-stills): the named stills every look job shoots.
// Pins the stage ids, their `covers` text, and that each row resolves to a bootable host spec:
// a behaviour-lock manifest replay, a hand-built arena-start (Lagrange/Cryo), or a named place sector.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createBus } from '../src/core/eventBus.js';
import { STILLS, specForStill, selectWorldStills } from '../scripts/engine/world-stills.mjs';
import { isSpaceLevelArena } from '../src/data/swarmSpaceLevels.js';
import { applyStage, STAGES, nearestBodies } from '../scripts/engine/world-stills/stages.mjs';
import { MOTION_STAGES } from '../scripts/engine/world-stills/motionStages.mjs';

const manifest = JSON.parse(readFileSync(new URL('../design/program/engine/replays/manifest.json', import.meta.url), 'utf8'));
const byId = new Map(STILLS.map((s) => [s.id, s]));

// The pre-existing stages keep working (regression list).
const EXISTING = [
  'foundry-r12-t300', 'foundry-r12-t700', 'foundry-r1-t100', 'foundry-r1-t900',
  'boss-iron-maw-t800', 'adv-helios-station-t500', 'adv-helios-traffic-t800',
];

// The place stages this table adds, with the exact covers text each still is judged against.
const PLACE_STILLS = {
  'foundry-r1-t000': 'Foundry round 1 reveal frame (start pocket)',
  'foundry-wall-t100': 'Foundry gatehouse wall tag, camera centred on the tag',
  'foundry-between-rounds': 'Foundry tally board on the gatehouse roof, camera centred on the board (round 1, lamps lit)',
  'boss-arena-iron-maw-entry': 'Iron Maw boss live in the hall, boss mouth lower-centre (tick 700)',
  'helios-apron-t300': 'Helios apron from Adventure flight (tick 300)',
  'helios-berth': 'Helios station berths, camera centred on the station',
  'yard-station': 'Ceres yard station, camera centred on the station',
  'lagrange-start': 'Lagrange Rift start: pilot at the start pocket, scorched planet limb sliver at frame edge',
  'cryo-start': 'Cryo Graveyard start: pilot at the start pocket, ice planet limb sliver at frame edge',
};

test('every pre-existing stage is still in the table', () => {
  for (const id of EXISTING) assert.ok(byId.has(id), `missing pre-existing still ${id}`);
});

test('place stages carry the covers text they are judged by', () => {
  for (const [id, covers] of Object.entries(PLACE_STILLS)) {
    const still = byId.get(id);
    assert.ok(still, `missing place still ${id}`);
    assert.equal(still.covers, covers, `${id} covers`);
  }
});

test('stage ids are unique and every row says what it covers', () => {
  assert.equal(byId.size, STILLS.length, 'duplicate still id');
  for (const s of STILLS) assert.ok(typeof s.covers === 'string' && s.covers.length > 0, `${s.id} covers`);
});

test('replay stages resolve inside the manifest and the tick fits the replay', () => {
  for (const s of STILLS) {
    if (!s.replay) continue;
    const spec = specForStill(s, manifest);
    assert.equal(spec.id, s.replay, `${s.id} boots ${s.replay}`);
    assert.ok(s.tick >= 0 && s.tick <= spec.ticks, `${s.id} tick ${s.tick} outside ${s.replay} (${spec.ticks})`);
  }
});

test('arena-start stages hand-build a space-level Swarm launch spec', () => {
  const cases = [['lagrange-start', 'lagrange_crucible'], ['cryo-start', 'cryo_drift']];
  for (const [id, arenaId] of cases) {
    const still = byId.get(id);
    assert.ok(isSpaceLevelArena(arenaId), `${arenaId} is a space level`);
    const spec = specForStill(still, manifest);
    assert.equal(spec.boot.kind, 'arena-start', `${id} boot kind`);
    assert.equal(spec.boot.arenaId, arenaId, `${id} arena`);
    assert.equal(spec.driver.kind, 'idle', `${id} driver holds the start pocket`);
  }
});

test('yard-station is a named Adventure place in the Ceres belt sector', () => {
  const spec = specForStill(byId.get('yard-station'), manifest);
  assert.equal(spec.boot.kind, 'adventure-place');
  assert.equal(spec.boot.sectorId, 'sector_ceres_belt');
  assert.equal(spec.driver.kind, 'idle');
});

test('camera-override stages name the host follow target they are centred on', () => {
  assert.equal(byId.get('foundry-wall-t100').look.follow, 'scene:Foundry wall tag');
  assert.equal(byId.get('foundry-between-rounds').look.follow, "scene:Kiln's tally board");
  assert.equal(byId.get('helios-berth').look.follow, 'station');
  assert.equal(byId.get('yard-station').look.follow, 'station');
  assert.equal(byId.get('boss-arena-iron-maw-entry').look.follow, 'boss');
});

// Verb stages (fh2-feel-verbs-verb-stills): a stage stages the moment a verb leaves behind and never moves a simulated body.
function deepFreeze(o) {
  if (o && typeof o === 'object' && !Object.isFrozen(o)) { Object.freeze(o); for (const k of Object.keys(o)) deepFreeze(o[k]); }
  return o;
}

function stageWorld({ rocks = true } = {}) {
  const mk = (id, type, team, x, z, extra = {}) => ({ id, type, team, alive: true, radius: 10, mass: 400, hull: 100,
    pos: deepFreeze({ x, z }), vel: deepFreeze({ x: 1, z: 0 }), rot: 0, data: {}, ...extra });
  const list = [mk(1, 'ship', 0, 0, 0), mk(2, 'ship', 1, 60, 20), mk(3, 'drone', 1, 90, -30)];
  if (rocks) list.push(mk(4, 'asteroid', 0, -50, 40), mk(5, 'asteroid', 0, 120, 120));
  const sim = { tick: 700, simTime: 11.6, rng: deepFreeze({ s: 7 }) };
  deepFreeze(sim);
  return { ...sim, playerId: 1, entities: new Map(list.map((e) => [e.id, e])), entityList: list,
    player: { telekinesis: { phase: 'idle', boxes: [], aimUntil: 0, lastCast: null }, targetId: null }, sim };
}

function stageCtx(state) {
  const spawned = [];
  const requests = [];
  return { state, spawned, requests,
    spawn: (spec) => { const e = { id: 100 + spawned.length, alive: true, ...spec }; spawned.push(e); return e; },
    timeEffects: { set: (source, req) => requests.push([source, req]), clear: () => {} },
    consts: { scale: 0.03, timeSource: 'player:bullet-time', weaponId: 'wpn_autocannon_m' } };
}

test('verb stills are in the table with their stage, replay and tick', () => {
  const rows = {
    'verb-slowtime-foundry': ['slowtime', 'swarm-r12-tape', 700],
    'verb-tumble-foundry': ['tumble', 'swarm-r12-tape', 700],
    'verb-herobeat-foundry': ['herobeat', 'swarm-r12-tape', 700],
    'verb-shatter-foundry': ['shatter', 'swarm-r12-tape', 700],
    'verb-bolts-r12': ['bolts', 'boss-iron_maw', 800],
  };
  for (const [id, [stage, replay, tick]] of Object.entries(rows)) {
    const still = byId.get(id);
    assert.ok(still, `missing verb still ${id}`);
    assert.equal(still.stage, stage, `${id} stage`);
    assert.equal(still.replay, replay, `${id} replay`);
    assert.equal(still.tick, tick, `${id} tick`);
    assert.ok(STAGES[stage], `${id} stage ${stage} exists`);
  }
});

test('the jaw picture follows the piece from this kill and stays out of replay checks', () => {
  const ids = new Set(['maw-jaw']);
  const [still] = selectWorldStills('show', ids);
  assert.equal(still.replay, 'boss-iron_maw');
  assert.equal(selectWorldStills('check', ids).length, 0);
  const boss = { id: 3, alive: true, data: { capitalBodyId: 'iron_maw' } };
  const jaw = { id: 8, alive: true, data: { fractureVisual: { partId: 'maw_jaw' } }, pos: { x: 30, z: 40 }, mass: 40 };
  const fight = { mode: 'swarm', bossId: boss.id };
  const state = { playerId: 2, capitalBossEncounters: { fights: { fight } },
    entities: new Map([[3, boss], [4, { ...jaw, id: 4, pos: { x: 0, z: 10 } }]]) };
  const bus = createBus();
  let blocked = true;
  const ctx = { state, handsOff() {}, system: id => {
    assert.equal(id, 'combat');
    return { bus, kill(ship, by) {
      assert.equal(ship, boss);
      assert.equal(by, state.playerId);
      if (blocked) {
        bus.emit('entity:killed', { id: boss.id, swarmBreak: { reason: 'no clear space' } });
        bus.emit('entity:killed', { id: 4, swarmBreak: { reason: 'step budget' } });
        return;
      }
      state.entities.set(jaw.id, jaw);
      fight.swarmAmmoChunks = [jaw.id];
    } };
  }, step(ticks) { jaw.pos.z += ticks; } };
  assert.throws(() => applyStage(still.stage, ctx), /No loose Maw jaw \(no clear space\)/);
  blocked = false;
  const result = applyStage(still.stage, ctx);
  assert.equal(result.jawId, 8);
  assert.deepEqual(result.focus, { x: 30, z: 70 });
  state.entities.delete(boss.id);
  assert.throws(() => applyStage(still.stage, ctx), /No live Iron Maw/);
});

test('every frozen-slice stage runs over a frozen simulation slice without writing it, and returns events plus holdFrames', () => {
  // 588d344c09 / 5d52d672e4 / 8d567514bf deliberately added live-capture stages (launch-*, star-*,
  // haul-swing, ship-halves*, ship-trick) that step live systems through the host ctx in
  // world-stills/host.mjs (step/handsOff/system) instead of running on a frozen slice, and
  // 8c746675a0 added rock-stream*/rock-stream-warning to fast-forward the capture tick to the
  // photographed moment; those are listed in LIVE_CTX_STAGES and exist-checked below rather
  // than run here. Every other stage still runs on the frozen fixture and is pinned here.
  const LIVE_CTX_STAGES = ['launch-lit', 'launch-spin', 'launch-shot',
    'star-quiet', 'star-half', 'star-brim', 'star-swell', 'star-burst',
    'haul-swing', 'ship-halves', 'ship-halves-late', 'ship-trick', 'maw-jaw',
    'rock-stream-warning', 'rock-stream',
    // Movement sheets fly the real simulation while they are drawn.
    ...Object.keys(MOTION_STAGES)];
  const holds = { slowtime: 3, tumble: 20, herobeat: 8, shatter: 3, bolts: 3,
    'bolts-rank0': 4, 'bolts-rank3': 4, 'bolts-rank12': 4,
    'godship-rank0': 3, 'godship-rank6': 3, 'godship-rank12': 3, 'wreck-pileup': 18,
    'rock-focus': 12, 'maw-feed': 4, 'cryo-frost': 220, 'cryo-melt': 215, 'cryo-heatcore': 4,
    'callin-bomb': 9, 'callin-lance-paint': 24, 'callin-lance': 6,
    'ship-lineup': 3, 'enemy-tells': 24, 'wasp-guns': 3, 'nest-baffle': 12, gunhit: 2,
    'rock-interior-bay': 12, 'rock-interior-baffle': 12,
    'sector-landmark-driller': 12, 'sector-landmark-freighter': 12,
    'sector-landmark-cut-runner': 12, 'sector-landmark-ice-hull': 12,
    'tethys-switchyard': 12, 'tethys-switchyard-derailed': 12,
    'station-fuel-tank': 12, 'station-fuel-tank-wreck': 12,
    'kelp-focus': 60, 'strange-cargo': 40,
    'totem-gravity': 4, 'totem-gravity-charged': 4, 'totem-heat': 4, 'totem-heat-charged': 4,
    'totem-crucible': 20, 'totem-crucible-charged': 8,
    'hull-accretion': 6,
    'totem-radiation': 4, 'totem-radiation-charged': 4, 'totem-bell': 4, 'totem-bell-charged': 4 };
  for (const name of LIVE_CTX_STAGES) assert.ok(STAGES[name], `${name} live-ctx stage exists`);
  for (const name of Object.keys(STAGES).filter((n) => !LIVE_CTX_STAGES.includes(n))) {
    assert.ok(name in holds, `${name} holdFrames pinned or classified live-ctx`);
    const state = stageWorld();
    const ctx = stageCtx(state);
    const out = applyStage(name, ctx);
    assert.ok(Array.isArray(out.events), `${name} events`);
    assert.equal(out.holdFrames, holds[name], `${name} holdFrames`);
    assert.equal(state.tick, 700); assert.equal(state.simTime, 11.6);
    for (const e of state.entityList) assert.equal(e.hull, 100, `${name} leaves hull ${e.id} alone`);
  }
});

test('slowtime puts the player aiming with one tight box over the three nearest bodies, a Tab target, and the slow request', () => {
  const state = stageWorld(); const ctx = stageCtx(state);
  applyStage('slowtime', ctx);
  const tk = state.player.telekinesis;
  assert.equal(tk.phase, 'aim');
  assert.equal(tk.boxes.length, 1);
  // Pad 6 round radius-10 bodies: bodies 2 (60,20), 3 (90,-30), 4 (-50,40) give exactly this box.
  assert.deepEqual(tk.boxes[0], { x0: -66, z0: -46, x1: 106, z1: 56 });
  assert.equal(state.player.targetId, 2);
  assert.deepEqual(ctx.requests[0], ['player:bullet-time', { scale: 0.03, easeMs: 0, releaseEaseMs: 0 }]);
});

test('tumble marks the nearest enemy and names combat:tumbled for it', () => {
  const state = stageWorld();
  const out = applyStage('tumble', stageCtx(state));
  assert.equal(state.entities.get(2).presentation.tumble.mode, 'tumbling');
  assert.equal(out.events[0][0], 'combat:tumbled');
  assert.equal(out.events[0][1].victimId, 2);
  assert.equal(out.holdFrames, 20);
});

test('herobeat carries the gates the collision handler reads: tumble control, real damage, slam momentum and closing speed', () => {
  const hb = applyStage('herobeat', stageCtx(stageWorld()));
  assert.deepEqual(hb.events.map((e) => e[0]), ['combat:collisionConsequence', 'hero:beat']);
  const p = hb.events[0][1];
  assert.equal(p.targetId, 2);
  assert.equal(p.control, 'tumble');
  assert.ok(p.impactDamage > 0, 'real damage');
  assert.equal(p.exchangedMomentum, 40000);
  assert.ok(p.feelDeltaV >= 150, 'closing speed at the reference slam');
  assert.ok(p.deltaV > 0, 'applied deltaV');
  assert.equal(p.targetKilled, true);
  assert.equal(p.hard, true);
  assert.equal(p.hero, true);
  assert.deepEqual(p.pos, { x: 60, z: 20 });
  assert.equal(hb.events[1][1].cause, 'throwKillHeavy');
  assert.equal(hb.holdFrames, 8);
});

test('shatter stages the live event over clear deck between the player and nearest enemy', () => {
  const ctx = stageCtx(stageWorld());
  const sh = applyStage('shatter', ctx);
  assert.deepEqual(sh.events, [['combat:shattered', { pos: { x: 30, z: 10 }, count: 6 }]]);
  assert.deepEqual(sh.focus, { x: 30, z: 10 });
  assert.equal(ctx.spawned.length, 0);
});

test('bolts spawn 400 player and 60 enemy projectiles through the entity feed', () => {
  const ctx = stageCtx(stageWorld());
  applyStage('bolts', ctx);
  assert.equal(ctx.spawned.length, 460);
  assert.equal(ctx.spawned.filter((e) => e.team === 0).length, 400);
  assert.equal(ctx.spawned.filter((e) => e.team === 1).length, 60);
  assert.ok(ctx.spawned.every((e) => e.type === 'projectile' && e.data.weaponId === 'wpn_autocannon_m'));
});

test('wreck-pileup drops two crushed hulls and a 60-chip spray ahead of the pilot (fh2-engine-sim-49b)', () => {
  const ctx = stageCtx(stageWorld());
  const out = applyStage('wreck-pileup', ctx);
  assert.equal(ctx.spawned.length, 62);
  assert.equal(out.hulls, 2);
  assert.equal(out.chips, 60);
  const chips = ctx.spawned.filter((e) => e.data && e.data.collisionTearOff === true && e.mass < 10);
  assert.equal(chips.length, 60);
  assert.ok(chips.every((e) => e.type === 'wreck' && e.physicsBody && e.physicsBody.dynamic === true));
  // The pile stands ahead of the pilot (player at origin, heading 0) and is the frame focus.
  assert.deepEqual(out.focus, { x: 190, z: 0 });
  const still = byId.get('wreck-pileup-foundry');
  assert.equal(still.stage, 'wreck-pileup');
  assert.equal(still.replay, 'swarm-r12-tape');
  assert.equal(still.tick, 700);
});

test('an unknown stage throws and nearestBodies orders by distance', () => {
  assert.throws(() => applyStage('nope', stageCtx(stageWorld())), /unknown still stage/);
  assert.deepEqual(nearestBodies(stageWorld(), ['ship', 'drone'], 5, { enemy: true }).map((e) => e.id), [2, 3]);
});
