// Adventure's two borrowed ranks together: +1 Shot on paid kills 1, 6, 11... and +1 Pierce on 3, 8, 13...
// Each keeps its own 90 seconds, its own cap and its own list of guns that can really fire it.
import { createPlayerWakeReader } from '../src/render/weapons/flightInk.js';
import test from 'node:test';
import assert from 'node:assert/strict';

import { installDom } from './helpers/hud-fake-dom.mjs';
import { collectAttackModifiers, compileFittedAttackSpec } from '../src/combat/adventureAttackReaders.js';
import { creditAdventureSalvo, resetAdventureSalvo } from '../src/combat/adventureSalvo.js';
import { adventurePierceEnds, adventureSalvoEnds, shownPierceEnds, shownSalvoEnds } from '../src/combat/adventureSalvoView.js';
import { createBus } from '../src/core/eventBus.js';
import { physics } from '../src/core/physics.js';
import { createRunState } from '../src/core/runState.js';
import { createSimulation, SIM_DT } from '../src/core/sim.js';
import { WEAPONS } from '../src/data/weapons.js';
import { applyDomainPathUpdate } from '../src/sim/runtime/simFacade.js';
import { createDomainDiffer } from '../src/sim/runtime/simReadModel.js';
import { battle } from '../src/systems/battle.js';
import { combat } from '../src/systems/combat.js';
import { lootShards } from '../src/systems/lootShards.js';
import { weapons } from '../src/systems/weapons.js';
import { createFlightCluster, paintFlightClusterSalvo } from '../src/ui/orrery/flightCluster.js';

const gun = WEAPONS.find((w) => w.id === 'wpn_pulse_laser_s');
const FAN = 'wpn_plasma_cone_s';
const swarmRun = () => Object.assign(createRunState({ kind: 'survival', ruleset: 'swarm', seed: 5 }), { phase: 'active', wave: 1 });

function rig(t, { fittings = [], guns = [gun.id] } = {}) {
  const bus = createBus();
  const player = { id: 1, type: 'ship', team: 0, alive: true, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 },
    radius: 12, mass: 100, hull: 200, hullMax: 200, data: { fittings, weapons: guns.map((defId) => ({ defId })) }, flags: {} };
  const state = { mode: 'flight', tick: 6000, simTime: 100, playerId: 1, meta: { seed: 4242 }, run: null,
    player: { pilot: { nodes: [], fitted: {} } }, world: { currentSectorId: 'sector_tethys_junction' },
    entities: new Map([[1, player]]), entityList: [player] };
  const toasts = [], paid = [];
  lootShards.init({ state, bus, helpers: {}, registry: null });
  t.after(() => lootShards.destroy());
  bus.on('toast', (p) => toasts.push(p));
  bus.on('economy:grantCredits', (p) => paid.push(p));
  let nextId = 100;
  const spec = (id = gun.id) => compileFittedAttackSpec(state, player, id).spec;
  return { bus, state, player, toasts, paid, spec,
    ranks: () => [spec().emitter.rootCount - 1, spec().propagation.pierce],
    kills(n) {
      for (let i = 0; i < n; i++) {
        const victim = { id: nextId++, type: 'ship', team: 1, alive: false, factionId: 'faction_reach',
          pos: { x: 500, z: 0 }, vel: { x: 0, z: 0 }, radius: 10, mass: 12, hull: 0, hullMax: 50,
          data: { defId: 'wasp_fighter' }, flags: {} };
        state.entities.set(victim.id, victim);
        bus.emit('entity:killed', { id: victim.id, killerId: 1, type: 'ship', pos: { ...victim.pos }, targetHostileToPlayer: true });
      }
    } };
}

test('Shot keeps its kills, Pierce comes on the third and every fifth after, and one gun compiles both', (t) => {
  const h = rig(t);
  const seen = [];
  for (let n = 1; n <= 18; n++) {
    h.state.simTime = 100 + n;
    h.kills(1);
    seen.push(h.ranks().join(' '));
  }
  assert.deepEqual(seen, ['1 0', '1 0', '1 1', '1 1', '1 1', '2 1', '2 1', '2 2', '2 2', '2 2', '3 2', '3 2',
    '3 3', '3 3', '3 3', '3 3', '3 3', '3 3']);
  assert.deepEqual(h.toasts.map((p) => p.text), ['+1 Shot for 90 s', '+1 Pierce for 90 s', '+1 Shot for 90 s',
    '+1 Pierce for 90 s', '+1 Shot for 90 s', '+1 Pierce for 90 s', '+1 Shot renewed for 90 s', '+1 Pierce renewed for 90 s']);
  assert.equal(h.paid.length, 18, 'every kill still pays its one recovery shard');

  // Kills 16 and 18 renewed the oldest of each. From here every rank leaves on its own clock.
  for (const [at, left] of [[195.9, [3, 3]], [196, [2, 3]], [198, [2, 2]], [201, [1, 2]], [203, [1, 1]],
    [206, [0, 1]], [208, [0, 0]]]) {
    h.state.simTime = at;
    assert.deepEqual(h.ranks(), left, `at ${at}`);
    assert.deepEqual([adventureSalvoEnds(h.state)?.length ?? 0, adventurePierceEnds(h.state)?.length ?? 0], left, `the HUD agrees at ${at}`);
  }
});

test('three kills in one credit lend both and tell one toast', (t) => {
  const h = rig(t);
  // Blood rows through the battle's own receipt: a whole pack is credited at once.
  const rows = [1, 2, 3].map((n) => ({ credited: true, key: `light:${n}:0`, shipClass: 'fighter', cause: 'direct',
    threat: { credits: 10, baseScore: 100 }, x: 1, z: 2 }));
  Object.assign(Object.create(battle), { state: h.state, bus: h.bus })._tellKills(rows, null, 'campaign');
  assert.equal(h.paid.length, 3);
  assert.deepEqual(h.toasts.map((p) => p.text), ['+1 Shot for 90 s · +1 Pierce for 90 s']);
  assert.deepEqual(h.toasts[0].salvo.map(({ status, gained, rank }) => [status, gained, rank]), [['added', 1, 1], ['added', 1, 1]]);
  assert.deepEqual(h.ranks(), [1, 1]);
});

test('hull gear shares the Pierce cap, and a full one is told the truth without touching pay', (t) => {
  const amounts = (h) => h.paid.map((p) => p.amount);
  const plain = rig(t);
  plain.kills(8);

  const rail = rig(t, { fittings: ['wpn_railgun_m'] });
  assert.deepEqual(rail.ranks(), [0, 2]);
  rail.kills(8);
  assert.deepEqual(rail.ranks(), [2, 3]);
  assert.deepEqual(rail.toasts.map((p) => p.text), ['+1 Shot for 90 s', '+1 Pierce for 90 s', '+1 Shot for 90 s', '+1 Pierce renewed for 90 s']);
  assert.equal(adventurePierceEnds(rail.state).length, 1);

  const full = rig(t, { fittings: ['wpn_railgun_m', 'mod_piercing_core'] });
  full.kills(8);
  assert.deepEqual(full.ranks(), [2, 3]);
  assert.equal(full.toasts[1].text, 'Pierce already at maximum');
  assert.equal(adventurePierceEnds(full.state), null);
  full.player.data.fittings = [];
  assert.deepEqual(full.ranks(), [2, 0], 'a capped reward was never banked');

  assert.deepEqual(amounts(rail), amounts(plain));
  assert.deepEqual(amounts(full), amounts(plain));
});

test('a fan is promised only the Pierce it can fire, and a beam neither', (t) => {
  const fan = rig(t, { guns: [FAN] });
  const { emitter } = fan.spec(FAN);
  fan.kills(3);
  assert.deepEqual(fan.spec(FAN).emitter, emitter, 'the unspoken Shot leaves the fan’s shape alone');
  assert.deepEqual(fan.toasts.map((p) => p.text), ['+1 Pierce for 90 s']);
  assert.equal(fan.spec(FAN).propagation.pierce, 1);
  assert.equal(adventureSalvoEnds(fan.state), null);
  assert.deepEqual(adventurePierceEnds(fan.state), [190]);

  const beamId = WEAPONS.find((w) => w.continuous).id;
  const beam = rig(t, { guns: [beamId] });
  beam.kills(3);
  assert.equal(beam.paid.length, 3);
  assert.equal(beam.toasts.length, 0);
  assert.equal(beam.spec(beamId).propagation.pierce, 0);
  assert.equal(adventurePierceEnds(beam.state), null);
  beam.player.data.weapons = [{ defId: gun.id }];
  assert.deepEqual(beam.ranks(), [1, 1], 'a gun fitted in time uses what is left');
});

test('Pierce is lent to the pilot’s guns, not to a thrown hull or an enemy', (t) => {
  const h = rig(t);
  h.kills(3);
  const ids = (entity, weapon) => collectAttackModifiers(h.state, entity, weapon).map(([id]) => id).sort();
  assert.deepEqual(ids(h.player, gun), ['mod_piercing_core', 'mod_twin_mount']);
  assert.deepEqual(ids(h.player), ['mod_twin_mount']);
  assert.deepEqual(ids({ id: 2, data: { fittings: [] } }, gun), []);
});

test('both end with the life, the session, the clock or a run, and neither is saved', (t) => {
  const ends = Object.fromEntries(['player:death', 'player:respawn', 'save:restoring', 'save:loaded', 'game:new',
    'game:newGame', 'game:started', 'run:started', 'run:ended'].map((event) => [event, (h) => h.bus.emit(event, {})]));
  ends['rewound clock'] = (h) => { h.state.simTime = 50; h.ranks(); h.state.simTime = 101; };
  ends['Swarm run'] = (h) => {
    h.state.run = swarmRun();
    assert.equal(adventurePierceEnds(h.state), null);
    assert.deepEqual(h.ranks(), [0, 0], 'none carried in');
    h.state.run = null;
  };
  for (const [name, end] of Object.entries(ends)) {
    const h = rig(t);
    const saved = () => JSON.stringify([h.state.player, h.state.run, h.player.data]);
    const before = saved();
    h.kills(3);
    assert.deepEqual(h.ranks(), [1, 1]);
    assert.equal(saved(), before, 'nothing saved changes');
    end(h);
    assert.deepEqual(h.ranks(), [0, 0], name);
    h.kills(2);
    assert.deepEqual(h.ranks(), [1, 0], `${name}: the count starts over`);
    h.kills(1);
    assert.deepEqual(h.ranks(), [1, 1], name);
  }
});

// Real rounds through three real hulls in a row. Returns the hits each hull took from one trigger pull.
function volley(earn) {
  const sim = createSimulation({ seed: 91, systems: [lootShards, weapons, physics, combat] });
  try { return fly(sim, earn); } finally { sim.dispose(); }
}

function fly(sim, earn) {
  const { state, bus, registry } = sim;
  state.mode = 'flight';
  const player = sim.spawn({ type: 'ship', isPlayer: true, team: 0, pos: { x: 0, z: 0 }, radius: 8, hull: 200, mass: 20 });
  state.playerId = player.id;
  earn(state, (n) => {
    for (let i = 0; i < n; i++) {
      const victim = sim.spawn({ type: 'ship', team: 1, pos: { x: 4000, z: 4000 }, data: { defId: 'wasp_fighter' } });
      victim.alive = false;
      bus.emit('entity:killed', { id: victim.id, killerId: player.id, type: 'ship', pos: { ...victim.pos }, targetHostileToPlayer: true });
    }
  });
  const line = [70, 140, 210].map((x) => sim.spawn({ type: 'ship', team: 1, pos: { x, z: 0 }, radius: 20, mass: 16,
    collides: true, hull: 500, hullMax: 500 }));
  const hits = [];
  bus.on('projectile:hit', (p) => hits.push(p.targetId));
  const old = new Set(state.entityIndex.projectiles);
  registry.get('weapons')._serviceProjectileWeapon(player, { ...gun, defId: gun.id, slotIndex: 0 }, gun, true, 200, SIM_DT, state, 0, null);
  const bolts = state.entityIndex.projectiles.filter((p) => !old.has(p));
  const lane = registry.get('physics');
  const clock = { fixedDt: SIM_DT, world: { integrationParameters: { numSolverIterations: 4 } } };
  for (let i = 0; i < 60 && bolts.some((b) => b.alive); i++) {
    state.tick++;
    state.simTime += SIM_DT;
    for (const b of bolts) b.prevPos.copy(b.pos);
    lane._integrateProjectiles(state, clock, 1);
    lane.sweepProjectiles(SIM_DT, state);
  }
  return line.map((ship) => hits.filter((id) => id === ship.id).length);
}

test('in flight the loans multiply: two bolts, each through the first hull into the second', () => {
  assert.deepEqual(volley(() => {}), [1, 0, 0]);
  assert.deepEqual(volley((_state, kill) => kill(1)), [2, 0, 0]);
  assert.deepEqual(volley((_state, kill) => kill(3)), [2, 2, 0]);
  assert.deepEqual(volley((state, kill) => { kill(1); state.simTime += 50; kill(2); state.simTime += 45; }), [1, 1, 0],
    'Pierce outlives the older Shot');
  assert.deepEqual(volley((state, kill) => { kill(3); state.simTime += 90; }), [1, 0, 0]);
});

test('the worker sends both lists in one update and a reload clears both', () => {
  const ship = { id: 1, type: 'ship', alive: true, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, flags: {},
    data: { fittings: [], weapons: [{ defId: gun.id }] } };
  const state = { mode: 'flight', tick: 6000, simTime: 100, playerId: 1, run: null, fields: {}, input: {},
    player: { pilot: { nodes: [], fitted: {} } }, entities: new Map([[1, ship]]), entityList: [ship] };
  const differ = createDomainDiffer(), domains = new Map(), page = { playerId: 1, entities: state.entities };
  const wake = createPlayerWakeReader();
  const publish = () => {
    page.simTime = state.simTime;
    state.tick++;
    const sent = differ.diff(state, state.tick).updates.filter((u) => u.segs[0] === 'fields');
    for (const u of sent) applyDomainPathUpdate(domains, structuredClone(u));
    page.fields = domains.get('fields');
    return sent.length;
  };
  publish();
  assert.equal(wake(page, ship), null);
  creditAdventureSalvo(state, ship, 0, 1);
  state.simTime = 120;
  creditAdventureSalvo(state, ship, 0, 2);
  assert.equal(publish(), 1);
  assert.deepEqual([shownSalvoEnds(page), shownPierceEnds(page)], [[190], [210]]);
  const streak = wake(page, ship);
  assert.equal(streak?.head, 0x65fff4);
  assert.equal(wake(state, ship), streak, 'same mint wake in the worker and in process');
  state.simTime = 150;
  assert.equal(publish(), 0, 'running loans are silent');
  assert.equal(wake(page, ship), streak);
  page.simTime = 190;
  assert.deepEqual([shownSalvoEnds(page), shownPierceEnds(page)], [null, [210]]);
  assert.equal(wake(page, ship), streak, 'Pierce remains after Shot runs out');
  page.simTime = 210;
  assert.equal(wake(page, ship), null, 'expires before the next fields packet');
  state.simTime = 210;
  resetAdventureSalvo(state);
  assert.equal(publish(), 1);
  assert.deepEqual([shownSalvoEnds(page), shownPierceEnds(page)], [null, null]);
  assert.equal(wake(page, ship), null);
});

test('the plate reads Shot then Pierce, each on its own clock, and leaves nothing behind', () => {
  const dom = installDom({ countWrites: true });
  let cluster;
  try {
    cluster = createFlightCluster();
    const strip = () => cluster.el.querySelector('.orr-cluster__loans');
    const read = () => strip().children.map((n) => ['count', 'time'].map((part) => n.querySelector(`.orr-cluster__salvo-${part}`).textContent).join(' '));
    const paint = (shot, pierce, now) => { dom.resetWrites(); paintFlightClusterSalvo(cluster.el, shot, now, pierce); return dom.writes.length; };

    assert.equal(paint(null, null, 100), 0, 'idle writes nothing');
    paint(null, [190], 100);
    assert.deepEqual(read(), ['+1 Pierce 90s']);
    assert.equal(strip().classList.contains('is-pair'), false);

    paint([145, 195], [190], 140);
    assert.deepEqual(read(), ['+2 Shots 5s', '+1 Pierce 50s'], 'Shot leads even when it came second');
    assert.ok(strip().classList.contains('is-pair'));
    assert.deepEqual(strip().children.map((n) => n.classList.contains('is-ending')), [true, false]);
    assert.equal(paint([145, 195], [190], 140), 0, 'a paused clock writes nothing');

    assert.equal(paint([145, 195], [190], 140.2), 0, 'advancing within the same second stays quiet');
    const bars = () => strip().children[0].querySelector('.orr-cluster__salvo-bolts').children;
    assert.equal(bars()[1].style['--left'], '61%');
    assert.equal(paint([145, 194], [190], 140.2), 1, 'only the second bolt changes while the first clock holds');
    assert.equal(bars()[1].style['--left'], '60%');
    assert.deepEqual(read(), ['+2 Shots 5s', '+1 Pierce 50s']);
    assert.equal(paint([145, 194, 300], [190], 140.2), 0, 'a prior world clock cannot add a rank');

    paint([145], [190], 145);
    assert.deepEqual(read(), ['+1 Pierce 45s']);
    assert.equal(strip().classList.contains('is-pair'), false);
    paint(null, [190], 190);
    assert.equal(strip(), null);
  } finally {
    cluster?.dispose();
    dom.restore();
  }
});
