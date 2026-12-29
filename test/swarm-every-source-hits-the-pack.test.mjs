// Everything the pilot can hurt with, tried on a mite and on an ordinary hull.
//
// The Swarm's mites are not entities: they live in the Brood's own table. A source that walks
// entities misses them without a word, which is how beams, fire, splash, call-ins and half the card
// guns came to do nothing to most of a room. One production host, one row per source, and each row
// must take something off both. A gun on a card is a row by itself, so a new card is tried too.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { bootSimHost } from '../scripts/test-kit/simHost.mjs';
import { createBus } from '../src/core/eventBus.js';
import { SWARM_RULESET } from '../src/data/swarmMode.js';
import { SWARM_CALLIN_RECORD_KIND, SWARM_DRAFT_OFFERS } from '../src/data/swarmDraft.js';
import { createSwarmFortifyEffects } from '../src/systems/swarmFortifyEffects.js';
import { SURVIVAL_DRAFT_OFFERS } from '../src/data/survivalDraft.js';
import { WEAPONS } from '../src/data/weapons.js';
import { SHIPS } from '../src/data/ships.js';
import { swarmStartAtRound } from '../src/data/swarmLadder.js';
import { crucibleSetupFor, requestCrucibleRun, CRUCIBLE_ARENA_ID, CRUCIBLE_DEFAULT_STARTER_ID } from '../src/ui/crucibleLaunch.js';
import { buildSlotList, fits, makeShipEntitySpec } from '../src/systems/ships.js';
import { deliverPhysicalImpulse, schedulePhysicalBlast } from '../src/combat/physicalEffects.js';
import { noteSwarmPilotAction } from '../src/systems/swarmSafety.js';
import { recordImpulseProvenance } from '../src/combat/impulseKernel.js';
import { queuePhysicsImpulse, resolvePhysicsBodySpec } from '../src/core/physicsAuthority.js';
import { broodRows } from './helpers/broodRows.mjs';

const MITE_HP = 400;
let h, state, brood, helpers, slot, target, seat;

const player = () => state.entities.get(state.playerId);
const key = (type, code) => ({ kind: 'domEvent', d: { type, code, pressed: type === 'keydown' } });
const cursor = (p) => ({ kind: 'domEvent', d: { type: 'cursorProjection', x: p.x, z: p.z } });
const mouse = (type) => ({ kind: 'domEvent', d: { type, button: 0 } });

function swarmOptions(round) {
  const bus = createBus();
  let opts = null;
  bus.on('game:new', (payload) => { opts = structuredClone(payload); });
  const setup = crucibleSetupFor({ starterId: CRUCIBLE_DEFAULT_STARTER_ID, arenaId: CRUCIBLE_ARENA_ID,
    ruleset: SWARM_RULESET, seed: 73311, startWave: swarmStartAtRound(String(round)).startWave });
  assert.ok(setup?.ok && requestCrucibleRun(bus, setup, SWARM_RULESET));
  return opts;
}

const life = (e) => (e.hull || 0) + (e.armorHp || 0) + (e.shield || 0);

/** An ordinary ship of this round. */
function raider(pos) {
  const spec = makeShipEntitySpec('ship_wasp', { team: 1, pos: { ...pos }, ai: { archetype: 'pirate', forcePlayerTarget: true } });
  spec.data = { ...spec.data, runCohort: 'survival', runWave: state.run.wave };
  return spec;
}

/** Clear the room to one pilot, one mite at `at`, and (optionally) one hull there instead. */
function stage(kind, at) {
  for (const e of [...state.entityList]) {
    if (e.id !== state.playerId && e.alive !== false && Math.hypot(e.pos.x - player().pos.x, e.pos.z - player().pos.z) < 900) {
      helpers.despawnEntity ? helpers.despawnEntity(e.id) : (e.alive = false);
    }
  }
  const body = brood.census().body;
  if (kind === 'mite') {
    slot = body.alive.findIndex((v, i) => v === 1 && i !== slot);
    if (slot < 0) slot = body.alive.findIndex((v) => v === 1);
    assert.ok(slot >= 0, 'the round still has a mite to try things on');
    body.family[slot] = body.liveFamilyId.indexOf('mite') >= 0 ? body.liveFamilyId.indexOf('mite') : body.family[slot];
    body.affix[slot] = 0; body.shielded[slot] = 0; body.hp[slot] = MITE_HP;
    target = null;
  } else {
    target = helpers.spawnEntity(raider(at));
    target.hull = target.hullMax = 5000;
    slot = -1;
  }
}

/** Hold the pack still, step once. */
async function tick(at, row, ...commands) {
  const body = brood.census().body;
  for (let i = 0; i < body.alive.length; i++) {
    if (!body.alive[i]) continue;
    const spot = i === slot ? at : row.line?.get(i);
    if (spot && row.loose) continue;
    body.px[i] = spot ? spot.x : seat.x + 4000 + i * 40;
    body.pz[i] = spot ? spot.z : seat.z + 4000;
    body.vx[i] = body.vz[i] = 0;
  }
  const p = player();
  p.flags.invuln = true;
  p.hull = p.hullMax;
  // Recoil must not carry the gun off its mark, nor its own engine the ship.
  for (const body of [!row.free && p, !row.loose && target]) {
    if (!body || body.alive === false || Math.hypot(body.vel.x, body.vel.z) < 0.5) continue;
    const mass = resolvePhysicsBodySpec(body).mass;
    queuePhysicsImpulse(body, { x: -body.vel.x * mass, y: 0, z: -body.vel.z * mass }, { tick: state.tick, kind: 'test_hold' });
  }
  await h.send(1, ...commands);
}

async function hurt(kind, row) {
  const at = { x: 0, z: 0 };
  const follow = () => { at.x = player().pos.x + (row.reach ?? 70); at.z = player().pos.z; };
  follow();
  stage(kind, at);
  await tick(at, {});
  const before = kind === 'mite' ? MITE_HP : life(target);
  const now = () => {
    if (kind !== 'mite') return target.alive === false ? 0 : life(target);
    const body = brood.census().body;
    return body.alive[slot] === 1 ? body.hp[slot] : 0;
  };
  const scene = { at, kind };
  await row.begin?.(scene);
  let lost = 0;
  for (let i = 0; i < (row.ticks ?? 150) && !(lost > 0); i++) {
    if (!row.loose) follow();
    const commands = row.step ? row.step(scene, i) || [] : [];
    await tick(at, row, ...commands);
    lost = before - now();
  }
  await row.end?.(scene);
  return lost;
}

before(async () => {
  h = await bootSimHost({ seed: 73311, boot: { kind: 'swarm', opts: swarmOptions(6), beforeCommands: [] } });
  state = h.state;
  helpers = h.runtime.getHelpers();
  await h.send(0, { kind: 'busEmit', emit: 'run:draftPickRequested', payload: { offerId: null } });
  await h.enterFlight({ steps: 1 });
  for (let i = 0; i < 40; i++) { await new Promise((ok) => setImmediate(ok)); await h.send(1); }
  await h.send(0, key('keydown', 'KeyW'));
  brood = broodRows(h.runtime);
  for (let i = 0; i < 400 && !(state.run.phase === 'active' && brood.census().alive > 4); i++) await h.send(4);
  // A hand on the mouse: without it the guns fire down the nose, not at the pointer.
  await h.send(1, key('keyup', 'KeyW'), { kind: 'domEvent', d: { type: 'mousemove', x: 900, y: 500, clientX: 900, clientY: 500 } });
  assert.equal(state.run.phase, 'active');
  assert.ok(brood.census().alive > 4, 'mites are in the room');
  h.registry.get('survivalRun')._onWaveCleared = () => {};
  noteSwarmPilotAction(state); // nothing may be hurt before the pilot's first move of the round
  seat = { x: player().pos.x, z: player().pos.z };
});

after(() => h?.dispose());

// ---- the guns: the one every ship starts with, and each one a card can hand over ----------------

const cardGuns = [...new Set([...SWARM_DRAFT_OFFERS, ...SURVIVAL_DRAFT_OFFERS]
  .map((offer) => offer.defId).filter((id) => /^wpn_/.test(id || '')))];

/** Cards that move, mark or heat a hull instead of hurting it, and what they do in place of damage. */
const NO_HULL_DAMAGE = {
  wpn_mass_driver: 'throws the hull', wpn_conductive_primer: 'coats it for the next arc',
  wpn_gravity_marker_s: 'ties two hulls together', wpn_momentum_sink_s: 'takes its speed',
  wpn_thermal_cooker: 'heats it until its fuel goes',
};
/** Guns that will not fire at a bare mite: they need a hull locked. The round still hits one in its way. */
const NEEDS_LOCK = new Set(['wpn_missile_rack_m', 'wpn_micro_barrage_m']);

function fitGun(id) {
  const def = WEAPONS.find((row) => row.id === id);
  const ships = h.registry.get('ships');
  const hull = SHIPS.find((row) => row.id === ships.ownedShip().defId);
  const mount = def && buildSlotList(hull).find((row) => fits(row, def));
  assert.ok(mount && ships.fitModule({ slotIndex: mount.index, defId: id, swarmGrant: true }), `${id} fits the ship`);
}

const guns = ['wpn_pulse_laser_s', ...cardGuns].map((id) => ({
  name: `gun ${id}`, ticks: 200, noHullDamage: NO_HULL_DAMAGE[id],
  begin: async ({ at, kind }) => {
    fitGun(id);
    if (NEEDS_LOCK.has(id)) {
      const locked = kind === 'hull' ? target : helpers.spawnEntity(raider({ x: at.x + 90, z: at.z }));
      player().data.combat.targetId = locked.id;
    }
    await h.send(0, cursor(at), mouse('mousedown'));
  },
  step: ({ at }, i) => {
    const commands = [cursor(target && target.alive !== false ? target.pos : at)];
    if (i > 20 && i % 30 === 0 && state.emergent?.stickies?.length) commands.push(key('keydown', 'Digit4'));
    if (i % 30 === 5) commands.push(key('keyup', 'Digit4'));
    return commands;
  },
  end: async () => {
    player().data.combat.targetId = null; await h.send(0, mouse('mouseup'), key('keyup', 'Digit4'));
    h.registry.get('input').acknowledgeFlightActions(Infinity); // as the game does with every reply
  },
}));

// ---- everything else --------------------------------------------------------------------------

const callins = () => h.registry.get('survivalArena')._callins;
/** The one door every throw goes through: rope, telekinesis and Shove all push a body as the player. */
function throwAt(type, spec) {
  return {
    name: `thrown ${type}`, loose: true,
    begin: ({ at }) => {
      const body = helpers.spawnEntity({ ...(typeof spec === 'function' ? spec(at) : spec), pos: { x: at.x - 30, z: at.z }, vel: { x: 0, z: 0 } });
      const push = { actorId: state.playerId, tag: 'telekinesis', tick: state.tick };
      deliverPhysicalImpulse(state, body, { x: 160 * resolvePhysicsBodySpec(body).mass, z: 0 },
        { kind: 'telekinesis', ...push, provenance: { ...push, throwAim: { ...at } } }, { scaleEnvironment: false });
      recordImpulseProvenance(body, { actorId: state.playerId, tag: 'telekinesis', appliedTick: state.tick, magnitude: 100 });
    },
  };
}
const fortify = (deviceId, bodies) => ({
  name: `bought ${deviceId}`, ticks: 200,
  begin: (scene) => {
    scene.structures = bodies.map(([dx, dz], endpointIndex) => {
      const marker = { deviceId, requestId: 1, socketId: 'front-near', runToken: 11, ordinal: 1 };
      const entity = helpers.spawnEntity({ type: 'beacon', ownerId: state.playerId, team: 0, factionId: 'faction_player',
        pos: { x: scene.at.x + dx, z: scene.at.z + dz }, vel: { x: 0, z: 0 }, rot: 0, radius: 8, mass: 300, hull: 90,
        hullMax: 90, collides: true, data: { swarmFortify: { schemaVersion: 1, ...marker, runWave: state.run.wave,
          operational: true, ammo: 20, ...(bodies.length > 1 ? { pairId: 'pair', endpointIndex } : {}) } } });
      return { entityId: entity.id, entity, pairId: bodies.length > 1 ? 'pair' : undefined, endpointIndex, ...marker };
    });
    scene.effects = createSwarmFortifyEffects({ state, bus: h.bus, helpers, registry: h.registry });
  },
  step: ({ effects, structures }) => { effects.update(1 / 60, structures); },
  end: ({ effects, structures }) => { for (const row of structures) effects.remove(row.entityId); },
});
const legendary = (id, fire) => ({ name: `legendary ${id}`,
  begin: ({ at }) => { fire(h.registry.get('survivalArena')._legendaries, at); } });
const callIn = (callinId) => {
  state.run.modifiers.push({ kind: SWARM_CALLIN_RECORD_KIND, callinId, count: 1 });
  assert.equal(callins().callIn(state, state.run, callinId), true, 'the charge is spent');
};
const strike = (callinId) => ({ name: `call-in ${callinId}`, reach: callinId === 'orbital_lance' ? 320 : 70,
  begin: () => { state.input.aimAngle = 0; callIn(callinId); } });

const rest = [
  { name: 'drift bomb', reach: 25, ticks: 240,
    begin: () => {
      const rack = state.bombs.rack;
      rack.cells[0] = { id: 'bomb_frag', count: 3 };
      assert.ok(h.registry.get('bombs').drop(player(), 'bomb_frag', state), 'the bay lets one go');
    },
    step: (_, i) => { if (i > 60) h.registry.get('bombs').commandDetonate(state.playerId, state); } },
  throwAt('rock', { type: 'asteroid', radius: 8, mass: 60, hull: 900, hullMax: 900, collides: true,
    physicsBody: { radius: 8, mass: 60 }, data: { typeId: 'ast_rock' } }),
  throwAt('wreck', { type: 'wreck', radius: 7, mass: 40, hull: 900, hullMax: 900, collides: true, data: { kind: 'wreck' } }),
  throwAt('ship', raider),
  { name: 'boost ram', reach: 160, ticks: 240, loose: true, free: true,
    begin: ({ at }) => h.send(0, cursor(at), key('keydown', 'KeyW'), key('keydown', 'ShiftLeft')),
    step: ({ at }) => [cursor(target ? target.pos : at)],
    end: () => h.send(0, key('keyup', 'ShiftLeft'), key('keyup', 'KeyW')) },
  { name: 'any blast', begin: ({ at }) => {
    schedulePhysicalBlast(state, { center: { x: at.x + 6, z: at.z }, radius: 40, helpers,
      payload: { kind: 'test_blast', sourceId: state.playerId, damage: 20, baseImpulse: 100 },
      onBody: (body) => helpers.routeCombatDamage({ attackerId: state.playerId, targetId: body.id,
        packet: { channels: { kinetic: 20 }, statuses: [], hit: { pos: { x: body.pos.x, z: body.pos.z } } },
        origin: { kind: 'weapon', id: 'test_blast' } }) });
  } },
  fortify('kinetic_turret', [[-60, 0]]),
  fortify('tesla_pair', [[0, -50], [0, 50]]),
  ...['turret_drop', 'drone_wing'].map((callinId) => ({ name: `call-in ${callinId}`, ticks: 400,
    begin: () => callIn(callinId),
    end: () => callins().teardown() })),
  strike('smart_bomb'), strike('orbital_lance'),
  legendary('second_sun', (powers, at) => powers._secondSun(state, { x: at.x + 5, z: at.z })),
  legendary('volatile_hulls', (powers, at) => powers._volatileHulls(state, { otherId: `vh-${state.tick}`, x: at.x + 5, z: at.z })),
];

for (const row of [...guns, ...rest]) {
  test(`${row.name} hurts a mite and a hull`, async () => {
    const mite = await hurt('mite', row);
    const hull = await hurt('hull', row);
    assert.ok(mite > 0, 'a mite in its way loses something');
    if (!row.noHullDamage) assert.ok(hull > 0, 'a ship in its way loses something');
  });
}

test('a vector mine throws both a mite and a hull without needing a collision', async () => {
  // A mine has zero direct damage. Observe both recipients at detonation, before
  // another gun, a collision or our next hold impulse can change their motion.
  const at = { x: player().pos.x, z: player().pos.z + 40 };
  stage('mite', at);
  target = helpers.spawnEntity(raider({ x: player().pos.x + 40, z: player().pos.z }));
  await tick(at, {});
  const def = WEAPONS.find(w => w.id === 'wpn_vector_mine_m');
  fitGun(def.id);
  let blast;
  const offBlast = h.bus.on('weapons:mineDetonated', p => {
    if (p.ownerId !== state.playerId || p.weaponId !== def.id) return;
    const body = brood.census().body;
    blast = { hits: p.hits, vz: body.vz[slot], alive: body.alive[slot] };
  });
  try {
    await tick(at, {}, cursor(at), mouse('mousedown'));
    await h.send(0, mouse('mouseup'));
    for (let i = 0; i < 200 && !blast; i++) await tick(at, {});
    assert.ok(blast, 'the armed mine detected a target');
    assert.ok(blast.hits.includes(target.id), 'the ship received the mine impulse');
    assert.ok(blast.alive && blast.vz > 0, 'the mite was thrown away from the mine');
  } finally {
    offBlast();
  }
});
test('a beam cuts a whole line at once, and is the slower gun on one big ship', async () => {
  const at = { x: player().pos.x + 45, z: player().pos.z };
  /** Hold fire on one ship for two seconds; what it lost per second. */
  const onOneShip = async (id) => {
    fitGun(id);
    stage('hull', at);
    target.shield = 0;
    await h.send(0, cursor(at), mouse('mousedown'));
    for (let i = 0; i < 120; i++) await tick(at, {}, cursor(target.pos));
    await h.send(0, mouse('mouseup'));
    return (5000 - target.hull) / 2;
  };
  const starter = await onOneShip('wpn_pulse_laser_s');
  const beam = await onOneShip('wpn_beam_laser_m');
  assert.ok(beam > starter * 0.4 && beam < starter * 0.8, `beam ${beam}/s against the starter gun's ${starter}/s`);

  stage('mite', at);
  const body = brood.census().body;
  const line = new Map();
  for (let i = 0; i < body.alive.length && line.size < 4; i++) {
    if (!body.alive[i] || i === slot) continue;
    body.hp[i] = MITE_HP; body.shielded[i] = 0; body.affix[i] = 0; body.family[i] = body.family[slot];
    line.set(i, { x: at.x, z: at.z + 2000 });
  }
  assert.ok(line.size >= 3, 'enough of the pack for a line');
  const far = { x: at.x + 90, z: at.z };
  fitGun('wpn_beam_laser_m');
  await h.send(0, cursor(far), mouse('mousedown'));
  // The gun sits off the ship's centreline, so the line is laid along the ray it really fires.
  let ray;
  for (let i = 0; i < 300 && !ray; i++) {
    await tick({ x: at.x, z: at.z + 2000 }, { line }, cursor(far));
    ray = state.combat.beams.find((one) => one.ownerId === state.playerId);
  }
  assert.ok(ray, 'the beam fires');
  const { from } = ray;
  const along = (share) => ({ x: from.x + (far.x - from.x) * share, z: from.z + (far.z - from.z) * share });
  Object.assign(at, along(0.3));
  [...line.values()].forEach((spot, n) => Object.assign(spot, along(0.45 + 0.15 * n)));
  for (let i = 0; i < 30; i++) await tick(at, { line }, cursor(far));
  await h.send(0, mouse('mouseup'));
  for (const i of [slot, ...line.keys()]) assert.ok(body.hp[i] < MITE_HP, 'every mite on the line is cut in the same half second');
});
