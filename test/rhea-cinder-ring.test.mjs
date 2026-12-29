import test from 'node:test';
import assert from 'node:assert/strict';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { core } from '../src/core/coreSystem.js';
import { sectorLocalToGlobalForSector, sectorMembershipAtGlobal } from '../src/data/sectorCoordinates.js';
import { NEW_GAME } from '../src/data/newGameDefaults.js';
import { TALLYHO } from '../src/data/tallyho.js';
import { makeShipEntitySpec } from '../src/systems/ships.js';
import { createTallyho, tallyhoOpenHunts } from '../src/systems/tallyho.js';
import { world } from '../src/systems/world.js';

const sid = 'sector_rhea_cinder';
const at = (x, z) => sectorLocalToGlobalForSector({ x, z }, sid);

function boot(t) {
  const state = createGameState(4242), bus = createBus(), helpers = {};
  state.mode = 'flight';
  state.meta.seed = 4242;
  state.run = { kind: 'adventure' };
  const ctx = { state, bus, helpers, registry: null };
  Object.create(core).init(ctx);
  const pilot = helpers.spawnEntity(makeShipEntitySpec(NEW_GAME.shipId, {
    isPlayer: true, team: 0, pos: { x: 0, z: 0 },
  }));
  state.playerId = pilot.id;
  const sys = Object.create(world), board = createTallyho();
  sys.init(ctx);
  board.init(ctx);
  sys.enterSector(sid);
  bus.flush();
  t.after(() => board.destroy());
  function beat(dt = 1) {
    state.tick += Math.round(60 * dt);
    state.simTime += dt;
    board.update(dt, state);
    bus.flush();
  }
  function enemy(pos, data = {}) {
    return helpers.spawnEntity({
      type: 'ship', team: 1, pos, radius: 14, mass: 36,
      hull: 120, hullMax: 120, collides: true,
      data: { name: 'Freebooter', ai: { pirate: true, hostile: true }, ...data },
    });
  }
  const owned = key => state.entityList.filter(e => e.alive && e.data?.[key] === true);
  return { state, sys, bus, board, pilot, beat, enemy, owned };
}

test('Rhea · Sker gate traffic reaches the real CN-2 ring and the old Helios spot stays quiet', t => {
  const { state, owned, beat, enemy } = boot(t);
  const [post] = owned('tallyho');
  const gate = state.world.activeSector.gates.find(g => g.to === 'sector_sker_haven');
  assert.ok(gate);
  const live = enemy(at(-308, -1040));
  const old = enemy({ x: 350, z: -600 });
  beat();
  const ids = tallyhoOpenHunts(state).map(h => h.quarryId);
  t.diagnostic(JSON.stringify({ board: post?.pos, gate: gate.pos, live: live.id, old: old.id, ids }));
  assert.equal(sectorMembershipAtGlobal(post.pos), sid);
  assert.ok(Math.hypot(post.pos.x - gate.pos.x, post.pos.z - gate.pos.z) <= TALLYHO.crowdRadius);
  assert.ok(ids.includes(live.id));
  assert.ok(!ids.includes(old.id));
  assert.deepEqual({ x: post.pos.x, z: post.pos.z }, at(350, -600));
});

test('Rhea · the existing Sker pack can be called, never stolen from a job', t => {
  const { state, enemy, beat } = boot(t);
  const pack = state.world.activeSector.enemies.map(id => state.entities.get(id))
    .filter(e => e?.data?.ai?.zoneId === 'zone_rhea_ambush');
  assert.ok(pack.length);
  const [pirate] = pack;
  const target = at(-296, -1042);
  for (const data of [
    { missionId: 'contract:7' }, { missionTag: 'capital_boss' }, { ai: { lawful: true } },
    { namedCaptainId: 'captain' }, { encounter: 'event:ambush' }, { authoredCharacter: 'resident' },
    { surrenderRecovery: { phase: 'transferred' } }, { ai: { surrendered: true } },
  ]) enemy({ ...target }, data);
  Object.assign(pirate.pos, target);
  beat();
  assert.deepEqual(tallyhoOpenHunts(state).map(h => h.quarryId), [pirate.id]);
  pirate.data.missionId = 'contract:8';
  beat(24);
  assert.equal(tallyhoOpenHunts(state).length, 0);
  assert.ok(!pirate.data.tallyhoBolt);
  assert.equal(state.tallyho.rivals.length, 0);
  assert.ok(pirate.alive);
});

test('Rhea · a hot rail and its audience stay in the Rhea frame through a reload and a gate hop', t => {
  const { state, sys, board, bus, pilot, owned, beat, enemy } = boot(t);
  const bag = state.world.activeSector;
  const [post] = owned('tallyho');
  assert.equal(bag.tallyhoRail.id, post.id);
  const awards = [];
  bus.on('economy:grantCredits', e => awards.push(e.amount));
  const shoot = e => {
    e.alive = false;
    bus.emit('entity:killed', { id: e.id, type: e.type, killerId: pilot.id, pos: { ...e.pos },
      targetHostileToPlayer: true, occupantGeneration: e.occupantGeneration });
  };
  const a = enemy(at(-301, -1027)), b = enemy(at(-313, -994));
  beat();
  shoot(a);
  shoot(b);
  const [seat] = owned('tallyhoSpectator');
  assert.equal(sectorMembershipAtGlobal(seat.pos), sid);
  assert.equal(state.story.flags.tallyho_score, 3);
  const q = enemy(at(-300, -1000));
  beat();
  const before = board.serialize();
  assert.equal(bag.tallyhoRail.calls[0].id, q.id);
  board.deserialize(JSON.parse(JSON.stringify(before)));
  bus.emit('save:loaded', {});
  beat(21);
  const [gun] = owned('tallyhoRival');
  assert.equal(owned('tallyho').length, 1);
  assert.equal(sectorMembershipAtGlobal(gun.pos), sid);
  assert.equal(bag.tallyhoRail.calls[0].rival, gun.id);
  assert.equal(awards.length, 2);
  sys.enterSector('sector_sker_haven');
  bus.flush();
  assert.equal(bag.tallyhoRail, undefined);
  assert.equal(tallyhoOpenHunts(state).length, 0);
  assert.equal(owned('tallyhoRival').length, 0);
  assert.equal(owned('tallyho').length, 0);
  sys.enterSector(sid);
  bus.flush();
  assert.equal(owned('tallyho').length, 1);
  assert.equal(state.story.flags.tallyho_score, 3);
  assert.deepEqual(board.serialize().hunts.map(h => h.state), ['paid', 'paid', 'cold']);
  assert.equal(awards.length, 2);
});
