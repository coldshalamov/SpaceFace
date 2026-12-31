// Adventure's 90 second +1 Shot: earned through the real recovery-shard kill routes, read by the
// same attack compiler the guns use, and gone with the clock, the life or the session.
import test from 'node:test';
import assert from 'node:assert/strict';

import { collectAttackModifiers, compileFittedAttackSpec } from '../src/combat/adventureAttackReaders.js';
import { createBus } from '../src/core/eventBus.js';
import { physics } from '../src/core/physics.js';
import { createRunState } from '../src/core/runState.js';
import { createSimulation } from '../src/core/sim.js';
import { SWARM_RANK_SHOT_ID } from '../src/data/swarmRanks.js';
import { WEAPONS } from '../src/data/weapons.js';
import { battle } from '../src/systems/battle.js';
import { combat } from '../src/systems/combat.js';
import { lootShards } from '../src/systems/lootShards.js';
import { weapons } from '../src/systems/weapons.js';

const gun = WEAPONS.find((w) => w.id === 'wpn_pulse_laser_s');

function rig(t, fittings = []) {
  const bus = createBus();
  const player = { id: 1, type: 'ship', team: 0, alive: true, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 },
    radius: 12, mass: 100, hull: 200, hullMax: 200, data: { fittings, weapons: [{ defId: gun.id }] }, flags: {} };
  const state = { mode: 'flight', tick: 6000, simTime: 100, playerId: 1, meta: { seed: 4242 }, run: null,
    player: { pilot: { nodes: [], fitted: {} } }, world: { currentSectorId: 'sector_tethys_junction' },
    entities: new Map([[1, player]]), entityList: [player] };
  const toasts = [], paid = [];
  lootShards.init({ state, bus, helpers: {}, registry: null });
  t.after(() => lootShards.destroy());
  bus.on('toast', (p) => toasts.push(p));
  bus.on('economy:grantCredits', (p) => paid.push(p));
  let nextId = 100;
  const h = {
    bus, state, player, toasts, paid,
    shots: () => compileFittedAttackSpec(state, player, gun.id).spec.emitter.rootCount,
    /** One full hull through entity:killed. */
    kill({ data = {}, killerId = 1, hostile = true } = {}) {
      const victim = { id: nextId++, type: 'ship', team: 1, alive: false, factionId: 'faction_reach',
        pos: { x: 500, z: 0 }, vel: { x: 0, z: 0 }, radius: 10, mass: 12, hull: 0, hullMax: 50,
        data: { defId: 'wasp_fighter', ...data }, flags: {} };
      state.entities.set(victim.id, victim);
      const payload = { id: victim.id, killerId, type: 'ship', pos: { ...victim.pos },
        targetHostileToPlayer: hostile };
      bus.emit('entity:killed', payload);
      return payload;
    },
    kills(n) { for (let i = 0; i < n; i++) h.kill(); },
    /** Blood rows through the battle's own receipt, the only kind a reward owner accepts. */
    light(credited, wallet = 'campaign') {
      const rows = credited.map((c) => ({ credited: c, key: `light:${nextId++}:0`, shipClass: 'fighter',
        cause: 'direct', threat: { credits: 10, baseScore: 100 }, x: 1, z: 2 }));
      Object.assign(Object.create(battle), { state, bus })._tellKills(rows, null, wallet);
    },
  };
  return h;
}

test('a beam kill pays credits without promising an extra bolt until a bolt gun is fitted', (t) => {
  const h = rig(t);
  h.player.data.weapons = [{ defId: WEAPONS.find((w) => w.continuous).id }];
  h.kill();
  assert.equal(h.paid.length, 1);
  assert.equal(h.toasts.length, 0);
  h.player.data.weapons = [{ defId: gun.id }];
  assert.equal(h.shots(), 2);
  h.state.simTime += 90;
  assert.equal(h.shots(), 1);
});

test('the first hostile and every fifth after it add a shot up to the cap, then renew the oldest', (t) => {
  const h = rig(t);
  assert.equal(h.shots(), 1);
  const seen = [];
  for (let n = 1; n <= 16; n++) {
    h.state.simTime = 100 + n;
    h.kill();
    seen.push(h.shots());
  }
  assert.deepEqual(seen, [2, 2, 2, 2, 2, 3, 3, 3, 3, 3, 4, 4, 4, 4, 4, 4]);
  assert.deepEqual(h.toasts.flatMap(p => p.salvo).filter(r => r.id === SWARM_RANK_SHOT_ID)
    .map(r => r.status), ['added', 'added', 'added', 'refreshed']);
  assert.equal(h.toasts[0].text, '+1 Shot for 90 s');
  assert.equal(h.paid.length, 16, 'every kill still pays its one recovery shard');
  assert.ok(h.paid.every((p) => p.amount > 0 && Object.keys(p).join() === 'amount,reason,killReward'));

  // Kill 16 renewed kill 1's rank: the first to lapse is now kill 6's.
  h.state.simTime = 195.9;
  assert.equal(h.shots(), 4);
  h.state.simTime = 196;
  assert.equal(h.shots(), 3);
  h.state.simTime = 201;
  assert.equal(h.shots(), 2);
  h.state.simTime = 206;
  assert.equal(h.shots(), 1);
});

test('Blood rows and full hulls share one count, and a whole pack tells one toast', (t) => {
  const h = rig(t);
  h.light([true, false]);
  assert.equal(h.shots(), 2);
  h.kills(4);
  assert.equal(h.shots(), 2, 'the uncredited row did not count');
  h.light([true]);
  assert.equal(h.shots(), 3);

  const pack = rig(t);
  pack.light(Array(6).fill(true));
  assert.equal(pack.shots(), 3);
  assert.deepEqual(pack.toasts.map((p) => p.text), ['+2 Shots for 90 s · +1 Pierce for 90 s']);
  assert.equal(pack.paid.length, 6);
});

test('fitted rigs share the cap and a full rack is told the truth', (t) => {
  const twin = rig(t, ['mod_twin_mount']);
  assert.equal(twin.shots(), 3);
  twin.kills(6);
  assert.equal(twin.shots(), 4);
  assert.deepEqual(twin.toasts.flatMap(p => p.salvo).filter(r => r.id === SWARM_RANK_SHOT_ID)
    .map(r => r.status), ['added', 'refreshed']);

  const full = rig(t, ['mod_twin_mount', 'mod_twin_mount_mk1']);
  assert.equal(full.shots(), 4);
  full.kill();
  assert.equal(full.shots(), 4);
  assert.deepEqual(full.toasts.map((p) => p.text), ['Shots already at maximum']);
  full.player.data.fittings = [];
  assert.equal(full.shots(), 1, 'a capped reward was never banked');
});

test('kills that carry no hostile recovery shard earn nothing', (t) => {
  const h = rig(t);
  h.kill({ killerId: 99 });
  h.kill({ data: { missionId: 'm_1' } });
  h.kill({ data: { runCohort: 'survival' } });
  h.kill({ data: { practiceYardTarget: true } });
  h.kill({ hostile: false });
  h.light([false]);
  assert.equal(h.paid.length, 0);
  // A neutral wreck worker pays for its cut, and still is not a hostile.
  h.kill({ hostile: false, data: { wreckEcologyRole: 'scavenger', wreckFieldId: 'field_1',
    scavengerWork: { holdQty: 2 }, cargo: { items: { cmdty_scrap_metal: 2 } } } });
  assert.equal(h.paid.length, 1);
  assert.equal(h.shots(), 1);

  const first = h.kill();
  for (let i = 0; i < 6; i++) h.bus.emit('entity:killed', first);
  assert.equal(h.shots(), 2, 'a replayed death counts once');
  assert.deepEqual(collectAttackModifiers(h.state, { id: 2, data: { fittings: [] } }, gun), [],
    'enemy guns stay stock');
});

test('a sealed run neither earns nor carries the Adventure shot', (t) => {
  const runs = [Object.assign(createRunState({ kind: 'survival', ruleset: 'swarm', seed: 5 }), { phase: 'active', wave: 1 }),
    { kind: 'lab', phase: 'active' }];
  for (const run of runs) {
    const h = rig(t);
    h.state.run = run;
    h.kill();
    assert.equal(h.toasts.length, 0, `${run.kind}: ambient kills earn no shot`);
    h.state.run = null;
    h.kill();
    assert.equal(h.shots(), 2);
    h.state.run = run;
    assert.equal(h.shots(), 1, `${run.kind}: none carried in`);
    h.state.run = null;
    assert.equal(h.shots(), 1, `${run.kind}: none waiting after it`);
  }
});

test('death, load, a new game and a rewound clock end it; a jump and a skill change do not', (t) => {
  for (const event of ['player:death', 'player:respawn', 'save:restoring', 'save:loaded', 'game:new',
    'game:newGame', 'game:started', 'run:started', 'run:ended']) {
    const h = rig(t);
    h.kill();
    assert.equal(h.shots(), 2);
    h.bus.emit(event, {});
    assert.equal(h.shots(), 1, event);
    h.kill();
    assert.equal(h.shots(), 2, `${event}: the count starts over`);
  }
  const ends = {
    'dead hull': (h) => { h.player.alive = false; h.shots(); h.player.alive = true; },
    'replaced player': (h) => { h.state.player = { ...h.state.player }; },
    'rewound clock': (h) => { h.state.simTime = 50; h.shots(); h.state.simTime = 101; },
  };
  for (const [name, end] of Object.entries(ends)) {
    const h = rig(t);
    h.kill();
    end(h);
    assert.equal(h.shots(), 1, name);
  }

  const h = rig(t);
  const before = JSON.stringify([h.state.player, h.state.run, h.player.data]);
  h.kill();
  assert.equal(JSON.stringify([h.state.player, h.state.run, h.player.data]), before, 'nothing saved changes');
  h.bus.emit('sector:enter', {});
  h.state.player.pilot = { ...h.state.player.pilot };
  assert.equal(h.shots(), 2);
});

test('the gun fires the extra bolt at the same cadence and energy, and reuses its compiled volley', (t) => {
  const sim = createSimulation({ seed: 91, systems: [lootShards, weapons, physics, combat] });
  t.after(() => sim.dispose());
  const { state, bus, registry } = sim;
  state.mode = 'flight';
  const player = sim.spawn({ type: 'ship', team: 0, pos: { x: 0, z: 0 } });
  state.playerId = player.id;
  const guns = registry.get('weapons');
  const fire = () => {
    const mount = { ...gun, defId: gun.id };
    const count = state.entityIndex.projectiles.length;
    const cap = guns._serviceProjectileWeapon(player, mount, gun, true, 100, 1 / 60, state, 0, null);
    return { bolts: state.entityIndex.projectiles.length - count, cap, cooldown: mount._cooldown };
  };
  const plain = fire();
  assert.equal(plain.bolts, 1);

  const victim = sim.spawn({ type: 'ship', team: 1, pos: { x: 4000, z: 4000 }, data: { defId: 'wasp_fighter' } });
  victim.alive = false;
  bus.emit('entity:killed', { id: victim.id, killerId: player.id, type: 'ship', pos: { ...victim.pos },
    targetHostileToPlayer: true });
  assert.deepEqual(fire(), { ...plain, bolts: 2 });
  const compiled = guns._attackMetrics.specsCompiled;
  assert.deepEqual(fire(), { ...plain, bolts: 2 });
  assert.equal(guns._attackMetrics.specsCompiled, compiled, 'the second volley came from the cache');

  state.simTime += 90;
  assert.deepEqual(fire(), plain);
  assert.equal(guns._attackMetrics.specsCompiled, compiled, 'the plain volley was still cached');
});
