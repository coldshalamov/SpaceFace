// fh2-u-shield-bell — a towable Shield Bell on the ordinary route, under the pylon's shield rule.
// Driven through the real producers: the real survivalArena host (which runs the hazard director
// that stands the bubble), the real 'run:wavePlanned' install, the real SG-02 physics sweep that
// flies every round, the real attachment authority for the Line, and — for the comparison the brief
// asks for — a real pylon wall placed through the real deploy input.
import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';

import { createSimulation, SIM_DT } from '../src/core/sim.js';
import { createBus } from '../src/core/eventBus.js';
import { createRunState } from '../src/core/runState.js';
import { getCombatKernel } from '../src/combat/kernel.js';
import { physics } from '../src/core/physics.js';
import * as L from '../src/core/battle/battleLayout.js';
import { battle } from '../src/systems/battle.js';
import { combat } from '../src/systems/combat.js';
import { shieldPylons } from '../src/systems/shieldPylons.js';
import { survivalArena } from '../src/systems/survivalArena.js';
import { runSession } from '../src/systems/runSession.js';
import { planWave } from '../src/systems/survivalWavePlanner.js';
import { noteSwarmPilotAction } from '../src/systems/swarmSafety.js';
import { activeSwarmSpaceLevel } from '../src/systems/swarmSpaceLevelRuntime.js';
import { spaceFieldPullAt } from '../src/data/swarmSpaceLevels.js';
import { SHIELD_BELL } from '../src/data/hazardTotems.js';
import { PYLON_MODULE_ID, SHIELD_PYLON_DEF as DEF, PYLON_STATES as S } from '../src/data/shieldPylons.js';
import { bellMirror, pylonMirror, relationOfSource, blastOccluded, chainBlocked, interceptSegment, acceptIntercept } from '../src/combat/pylonShieldQuery.js';
import { PYLON_CONTACT, blocksContact } from '../src/combat/pylonShieldPolicy.js';
import { shieldCapacityForSpan } from '../src/combat/shieldSurface.js';
import { installHazardTotemVisuals, updateHazardTotemVisuals } from '../src/render/vfx/hazardArcVfx.js';

const ARENA = 'lagrange_crucible';
const COOLDOWN_TICKS = Math.ceil(DEF.deployCooldownS / SIM_DT) + 3;

const fields = { name: 'fields', init() { this.rows = new Map(); },
  registerEnvironmental(s) { this.rows.set(s.id, { ...s }); return this.rows.get(s.id); },
  registerExternal(s) { return this.registerEnvironmental(s); },
  updateExternal(id, patch) { const row = this.rows.get(id); if (row) Object.assign(row, patch); return row; },
  unregisterExternal(id) { return this.rows.delete(id); }, hasExternal(id) { return this.rows.has(id); } };

async function boot(t, big = false) {
  const sim = createSimulation({ seed: 11, bus: createBus(),
    systems: [fields, runSession, survivalArena, shieldPylons, physics, combat, ...(big ? [battle] : [])] });
  const { state, bus } = sim;
  state.mode = 'flight';
  state.input.actions = {};
  if (big) state.settings.gameplay.lightSwarm = true;
  state.player.credits = 5000;
  state.settings.gameplay.physicsBackend = 'rapier-dynamic';
  const physicsSys = sim.registry.get('physics');
  assert.equal(await physicsSys.prepareBackend(state), true, 'SG-02 rapier-dynamic backend should initialize headless');
  const player = sim.spawn({
    type: 'ship', team: 0, isPlayer: true, pos: { x: 0, z: 0 }, radius: 12, collides: true,
    vel: { x: 0, z: 0 }, rot: 0, angVel: 0, hull: 500, hullMax: 500, shield: 0, shieldMax: 0, armorHp: 0, armorMax: 0,
    flightModel: { inertia: 88 }, flags: {},
    physicsBody: { schemaVersion: 1, radius: 12, mass: 28, inertiaY: 88, dynamic: true, ccd: true, material: 'ship', revision: 0 },
    data: { combatProfileId: 'combat_profile_standard_ship', fittings: [PYLON_MODULE_ID] },
  });
  state.playerId = player.id;
  state.run = { ...createRunState({ kind: 'survival', ruleset: 'swarm', seed: 11 }), arenaId: ARENA, phase: 'wave_intro', wave: 1 };
  const events = [];
  for (const name of ['shieldPylon:contact', 'shieldPylon:intercepted', 'shieldPylon:overloaded', 'shieldPylon:recovered',
    'shieldPylon:strained', 'projectile:hit', 'hazard:totemMode', 'toast', 'swarm:teach']) {
    bus.on(name, (p) => events.push({ name, p, tick: state.tick, at: state.simTime }));
  }
  bus.emit('run:wavePlanned', { wave: 1, plan: planWave({ seed: 11, arenaId: ARENA, wave: 1 }), tick: state.tick });
  state.run.phase = 'active';
  noteSwarmPilotAction(state);
  const bell = state.entityList.find((e) => e.data?.hazardTotem === 'shield_bell');
  const h = { sim, state, bus, player, events, bell, physicsSys,
    kernel: getCombatKernel(sim.registry.ctx),
    at: (dx, dz) => ({ x: bell.pos.x + dx, z: bell.pos.z + dz }) };
  h.cleanup = () => { if (typeof physicsSys._disableSg02DynamicAuthority === 'function') physicsSys._disableSg02DynamicAuthority(); };
  t.after(() => { h.cleanup(); sim.dispose(); });
  return h;
}

function steps(h, n) { for (let i = 0; i < n; i++) h.sim.step(); }
function ship(h, x, z, { team = 1, hull = 400, radius = 10, vx = 0, data = {} } = {}) {
  return h.sim.spawn({
    type: 'ship', team, pos: { x, z }, radius, collides: true, vel: { x: vx, z: 0 }, rot: 0, angVel: 0,
    hull, hullMax: hull, shield: 0, shieldMax: 0, armorHp: 0, armorMax: 0, flightModel: { inertia: 40 }, flags: {},
    physicsBody: { schemaVersion: 1, radius, mass: 14, inertiaY: 40, dynamic: true, ccd: true, material: 'ship', revision: 0 },
    data: { combatProfileId: 'combat_profile_standard_ship', ...(team === 1 ? { encounter: true } : {}), ...data },
  });
}
function bolt(h, owner, x, z, vx, vz, { damage = 30, radius = 2 } = {}) {
  return h.sim.spawn({
    type: 'projectile', pos: { x, z }, vel: { x: vx, z: vz }, rot: Math.atan2(vz, vx), radius, mass: 0.1,
    team: owner.team, ownerId: owner.id, ttl: 20, collides: true,
    data: { damage, weaponId: 'wpn_test', damageType: 'kinetic' },
  });
}
const bubble = (h) => bellMirror(h.state).bells.find((s) => s.bellId === h.bell.id);
const contacts = (h, kind) => h.events.filter((e) => e.name === 'shieldPylon:contact' && e.p.pairId === `bell_${h.bell.id}`
  && (!kind || e.p.kind === kind));
const hitsOn = (h, id) => h.events.filter((e) => e.name === 'projectile:hit' && e.p.targetId === id);

// Send a real light-table round beside the bell's solid body, through its field.
// The body, shield, damage route and shot pass run in their normal owners.
function crowdBolt(h, x, z, dx, { team = 1, damage = 30, radius = 2 } = {}) {
  const table = h.sim.registry.get('battle')._ensureTable();
  table.follow(h.player.pos.x, h.player.pos.z);
  const { shot, h: head } = table.world;
  const i = head[L.H_QN]++;
  for (const column of Object.values(shot)) column[i] = 0;
  shot.Q_X[i] = x - table.origin.x;
  shot.Q_Z[i] = z - table.origin.z;
  shot.Q_VX[i] = dx / SIM_DT;
  shot.Q_R[i] = radius;
  shot.Q_LIFE[i] = 1;
  shot.Q_TEAM[i] = team;
  shot.Q_DAMAGE[i] = damage;
  return table.world;
}

test('a Big swarm round hits the same Shield Bell as an ordinary bolt', async (t) => {
  const h = await boot(t, true);
  const here = h.at(-25, 35), start = h.at(150, 35);
  const victim = ship(h, here.x, here.z, { team: 0 });
  const shield = bubble(h);
  const world = crowdBolt(h, start.x, start.z, -185);
  steps(h, 2);
  assert.equal(world.h[L.H_QN], 0, 'a blocked round retires once');
  assert.equal(victim.hull, 400, 'hostile fire cannot reach the friendly hull behind the field');
  const paid = contacts(h, 'projectile').map(e => e.p);
  assert.deepEqual(paid.map(row => row.requested), [30]);
  assert.ok(Math.abs(Math.hypot(paid[0].x - shield.panel.ax, paid[0].z - shield.panel.az) - shield.panel.h) < 0.1);
});

test('one Big swarm volley spends the last shield charge once and the next round gets through', async (t) => {
  const h = await boot(t, true);
  const here = h.at(-25, 35), start = h.at(150, 35);
  const victim = ship(h, here.x, here.z, { team: 0 });
  const shield = bubble(h);
  shield.energy = 4;
  crowdBolt(h, start.x, start.z, -185);
  crowdBolt(h, start.x, start.z, -185);
  steps(h, 2);
  assert.equal(contacts(h, 'projectile').length, 1, 'intercepts see pending debits within the same tick');
  assert.ok(victim.hull < 400 && victim.hull > 370, `one bolt reached the hull, now at ${victim.hull}`);
});

test('an intervening hull takes the Big swarm hit without charging the shield behind it', async (t) => {
  const h = await boot(t, true);
  const here = h.at(110, 35), start = h.at(150, 35);
  const outside = ship(h, here.x, here.z, { team: 0 });
  crowdBolt(h, start.x, start.z, -185);
  steps(h, 2);
  assert.ok(outside.hull < 400, 'closer ordinary body won the sweep');
  assert.equal(contacts(h, 'projectile').length, 0);
});

test('a returned Big swarm shot passes the owner’s bell and hits the other side', async (t) => {
  const h = await boot(t, true);
  const here = h.at(-120, 35), start = h.at(150, 35);
  const outside = ship(h, here.x, here.z, { team: 1 });
  crowdBolt(h, start.x, start.z, -290, { team: 0 });
  steps(h, 2);
  assert.ok(outside.hull < 400);
  assert.equal(contacts(h, 'projectile').length, 0);
});

test('the space totem director stands a Shield Bell on a field-free Lagrange stand, with its bubble already up', async (t) => {
  const h = await boot(t);
  assert.ok(h.bell, 'the bell spawns with the round, no switch touched');
  const level = activeSwarmSpaceLevel(h.state);
  assert.deepEqual({ x: h.bell.pos.x - level.at.x, z: h.bell.pos.z - level.at.z }, { x: -100, z: 640 });
  assert.ok(level.fieldSpot(h.bell.pos.x, h.bell.pos.z, SHIELD_BELL.radius));
  const local = { x: h.bell.pos.x - level.at.x, z: h.bell.pos.z - level.at.z };
  assert.equal(spaceFieldPullAt([level.ambient.core, level.ambient.planet], local).magnitude, 0);
  assert.equal(h.bell.data.masslineTetherable, true);
  assert.equal(h.bell.data.displayName, 'Shield Bell');
  assert.equal(SHIELD_BELL.shield.rule, 'pylon', 'the kind row points at the pylon shield rule');
  const surface = bubble(h);
  assert.ok(surface, 'the bubble is published for the one shield query');
  assert.equal(bellMirror(h.state).blocking, 1);
  assert.equal(surface.state, S.ACTIVE);
  assert.equal(surface.ownerId, h.player.id, 'the pilot owns the bubble');
  assert.ok(Math.abs(surface.panel.h - SHIELD_BELL.dormant.reachWu) < 1e-9, 'the footprint is the row\'s reach');
  assert.equal(surface.a.id, h.bell.id);
  assert.equal(surface.b, surface.a, 'both endpoints are the bell: the pylon capsule closed into a disc');
  assert.ok(Math.abs(surface.capacity - shieldCapacityForSpan(SHIELD_BELL.dormant.reachWu * 2)) < 1e-9, 'a wide bubble is a thin bubble');
  assert.equal(surface.energy, surface.capacity, 'the pool stands full');
});

test('a hostile shot into the bubble stops on its surface; the hull behind is untouched; the owner\'s and an ally\'s shots pass', async (t) => {
  const h = await boot(t);
  const surface = bubble(h);
  const reach = SHIELD_BELL.dormant.reachWu;
  const shooter = ship(h, h.at(220, 0).x, h.at(220, 0).z, { team: 1 });
  const victim = ship(h, h.at(-20, 0).x, h.at(-20, 0).z, { team: 0 });
  const round = bolt(h, shooter, h.at(200, 0).x, h.at(200, 0).z, -500, 0, { damage: 30 });
  steps(h, 20);
  assert.equal(round.alive, false, 'the hostile round ended');
  const face = h.bell.pos.x + reach + round.radius;
  assert.ok(round.pos.x >= face - 1e-6 && round.pos.x < face + 12, `the round ended on the bubble's surface, ${round.pos.x - face} WU short of the face`);
  assert.equal(victim.hull, 400, 'nothing behind the surface was touched');
  assert.equal(hitsOn(h, victim.id).length, 0);
  const receipts = contacts(h, 'projectile').filter((c) => c.p.sourceId === shooter.id);
  assert.equal(receipts.length, 1, 'one contact receipt');
  assert.deepEqual([receipts[0].p.kind, receipts[0].p.amount, receipts[0].p.requested], ['projectile', 30, 30], 'the pylon\'s price for a 30-point round');
  assert.equal(receipts[0].p.bellId, h.bell.id);
  assert.ok(Math.abs(Math.hypot(receipts[0].p.x - h.bell.pos.x, receipts[0].p.z - h.bell.pos.z) - reach) < 1e-6, 'the receipt sits on the surface');
  assert.ok(h.events.some((e) => e.name === 'shieldPylon:intercepted' && e.p.pairId === surface.id), 'the sweep published the intercept like a wall\'s');
  assert.ok(surface.energy < surface.capacity, 'the pool paid');

  // The pilot and an ally shoot the other way: their rounds cross the bubble and land.
  const targetA = ship(h, h.at(-20, -30).x, h.at(-20, -30).z, { team: 1 });
  const ally = ship(h, h.at(220, -60).x, h.at(220, -60).z, { team: 0 });
  const mark = h.events.length;
  h.player.pos.x = h.at(220, -30).x; h.player.pos.z = h.at(220, -30).z;
  bolt(h, h.player, h.at(200, -30).x, h.at(200, -30).z, -500, 0);
  bolt(h, ally, h.at(200, -60).x, h.at(200, -60).z, -500, 0);
  steps(h, 30);
  assert.equal(hitsOn(h, targetA.id).length, 1, 'the owner\'s round crossed the bubble and hit its target inside');
  assert.equal(h.events.slice(mark).filter((e) => e.name === 'shieldPylon:contact' && e.p.pairId === surface.id
    && (e.p.sourceId === h.player.id || e.p.sourceId === ally.id)).length, 0, 'the bubble stopped neither: it is the pilot\'s');
});

test('the same rule the pylon uses: one real wall and one bubble give identical verdicts and identical prices', async (t) => {
  const h = await boot(t);
  // A real wall along x=100 from z=-60 to z=+60, placed through the real deploy input.
  const press = (aim) => { h.state.input.aimWorld = aim; h.state.input.actions.deployShieldPylon = true; h.sim.step(); };
  const player = h.player;
  player.pos.x = 0; player.pos.z = 0; player.vel.x = 0; player.vel.z = 0;
  press({ x: 100, z: -60 });
  steps(h, COOLDOWN_TICKS);
  press({ x: 100, z: 60 });
  steps(h, Math.ceil(DEF.linkS / SIM_DT) + 8);
  const pair = pylonMirror(h.state).pairs.find((p) => p.panel && Math.abs(p.panel.ax - 100) < 1e-6);
  assert.ok(pair && pair.state === S.ACTIVE, 'the wall is up');
  player.pos.x = 0; player.pos.z = -400; // park the owner clear of both lanes

  const surface = bubble(h);
  const foe = ship(h, h.at(220, 0).x, h.at(220, 0).z, { team: 1 });
  const friend = ship(h, h.at(220, -90).x, h.at(220, -90).z, { team: 0 });
  // The rule itself, asked of both surfaces about the same shooters.
  for (const [who, blocked] of [[foe, true], [friend, false], [player, false]]) {
    const wall = blocksContact(PYLON_CONTACT.PROJECTILE, relationOfSource(h.state, pair, who.id));
    const disc = blocksContact(PYLON_CONTACT.PROJECTILE, relationOfSource(h.state, surface, who.id));
    assert.equal(wall, blocked, `the wall's verdict on ${who === foe ? 'a hostile' : who === friend ? 'an ally' : 'the pilot'}`);
    assert.equal(disc, wall, 'the bubble gives the same verdict');
  }
  // And in flight: the same hostile round pays the same price at the wall and at the bubble.
  const wallShooter = ship(h, 20, 0, { team: 1 });
  const mark = h.events.length;
  const atWall = bolt(h, wallShooter, 60, 0, 500, 0, { damage: 45 });
  const atBell = bolt(h, foe, h.at(200, 0).x, h.at(200, 0).z, -500, 0, { damage: 45 });
  steps(h, 20);
  assert.equal(atWall.alive, false);
  assert.equal(atBell.alive, false);
  const receipts = h.events.slice(mark).filter((e) => e.name === 'shieldPylon:contact' && e.p.kind === 'projectile');
  assert.deepEqual(receipts.map((e) => [e.p.pairId === pair.id ? 'wall' : 'bubble', e.p.amount, e.p.requested]).sort(),
    [['bubble', 45, 45], ['wall', 45, 45]], 'one price list for both surfaces');
});

test('sustained fire empties the pool: the bubble overloads offline, lets a round through, then recovers', async (t) => {
  const h = await boot(t);
  const surface = bubble(h);
  const shooter = ship(h, h.at(220, 30).x, h.at(220, 30).z, { team: 1 });
  const victim = ship(h, h.at(-20, 30).x, h.at(-20, 30).z, { team: 0, hull: 2000 });
  let fired = 0;
  // 60-point rounds, two a second: far faster than the pool regenerates.
  while (surface.state === S.ACTIVE || surface.state === S.STRAINED) {
    bolt(h, shooter, h.at(200, 30).x, h.at(200, 30).z, -500, 0, { damage: 60 });
    fired++;
    steps(h, 30);
    assert.ok(fired < 40, `the pool must run out (fired ${fired}, energy ${surface.energy})`);
  }
  assert.ok(fired >= 7 && fired <= 9, `about ${Math.floor(surface.capacity / 60)} rounds to overload (fired ${fired})`);
  assert.equal(surface.state, S.OVERLOADED);
  assert.equal(surface.energy, 0);
  assert.equal(bellMirror(h.state).blocking, 0, 'an offline bubble blocks nothing');
  const blown = h.events.find((e) => e.name === 'shieldPylon:overloaded' && e.p.pairId === surface.id);
  assert.ok(blown, 'the pylon\'s own overload voice');
  assert.ok(Math.abs(blown.p.until - (blown.at + DEF.overloadS)) < 1e-9, 'offline for the pylon\'s overload time');
  assert.ok(h.events.some((e) => e.name === 'toast' && /Shield Bell overloaded/.test(e.p.text)), 'and the pilot is told');
  assert.equal(hitsOn(h, victim.id).length, 0, 'nothing reached the hull while the bubble stood');
  // While it is offline a round goes straight through.
  steps(h, 30);
  bolt(h, shooter, h.at(200, 30).x, h.at(200, 30).z, -500, 0, { damage: 60 });
  steps(h, 30);
  assert.equal(hitsOn(h, victim.id).length, 1, 'a round reached the hull behind the dead bubble');
  // Then it comes back on the pylon's clock, at the pylon's recovery share.
  steps(h, Math.ceil((DEF.overloadS + DEF.recoverS) / SIM_DT) + 6);
  assert.equal(surface.state, S.ACTIVE);
  assert.ok(Math.abs(surface.energy - surface.capacity * DEF.recoverEnergyFrac) < DEF.regenPerS * 0.3, 'recovered to the pylon\'s share');
  assert.ok(h.events.some((e) => e.name === 'shieldPylon:recovered' && e.p.pairId === surface.id), 'the pylon\'s own restore voice');
  assert.equal(bellMirror(h.state).blocking, 1);
});

test('on the Line the bubble widens to the charged reach, and the pool that goes with it', (t) => {
  // The Line itself on the harness the other towable kinds latch through: the real attachment
  // authority over the real survivalArena host (the physics joint is the host's stub, as for them).
  const sim = createSimulation({ seed: 11, systems: [fields, runSession, survivalArena] });
  t.after(() => sim.dispose());
  const { state, bus, helpers } = sim;
  helpers.combatPhysics = { createAttachment: () => ({ id: 'joint' }), cutAttachment: () => true };
  state.mode = 'flight';
  const pilot = sim.spawn({ type: 'ship', team: 0, isPlayer: true, pos: { x: 0, z: 0 },
    vel: { x: 0, z: 0 }, radius: 14, mass: 36, hull: 300, hullMax: 300 });
  state.playerId = pilot.id;
  state.run = { ...createRunState({ kind: 'survival', ruleset: 'swarm', seed: 11 }), arenaId: ARENA, phase: 'wave_intro', wave: 1 };
  const events = [];
  for (const name of ['hazard:totemMode', 'swarm:teach']) bus.on(name, (p) => events.push({ name, p }));
  bus.emit('run:wavePlanned', { wave: 1, plan: planWave({ seed: 11, arenaId: ARENA, wave: 1 }), tick: state.tick });
  state.run.phase = 'active';
  noteSwarmPilotAction(state);
  const bell = state.entityList.find((e) => e.data?.hazardTotem === 'shield_bell');
  const surface = bellMirror(state).bells[0];
  const arena = sim.registry.get('survivalArena');
  const step = (ticks) => { for (let i = 0; i < ticks; i++) { state.tick++; state.simTime += SIM_DT; arena.update(SIM_DT, state); } };
  const dormantCapacity = surface.capacity;
  pilot.pos.x = bell.pos.x + 150; pilot.pos.z = bell.pos.z;   // the card waits for the approach
  const kernel = getCombatKernel(sim.registry.ctx);
  const line = kernel.attachments.create({ defId: 'tether_standard', ownerId: pilot.id, targetId: bell.id });
  assert.equal(line.ok, true, line.reason);
  step(3);
  assert.ok(Math.abs(surface.panel.h - SHIELD_BELL.charged.reachWu) < 1e-9, 'the bubble is the charged reach');
  assert.equal(surface.panel.len, 0, 'still one capsule with its axis closed: a disc');
  assert.ok(Math.abs(surface.capacity - shieldCapacityForSpan(SHIELD_BELL.charged.reachWu * 2)) < 1e-9, 'a wider bubble is a thinner one');
  assert.ok(surface.capacity < dormantCapacity, `thinner: ${surface.capacity.toFixed(0)} SP was ${dormantCapacity.toFixed(0)} SP`);
  assert.ok(surface.energy <= surface.capacity, 'the pool never stands above the thinner capacity');
  assert.ok(events.some((e) => e.name === 'hazard:totemMode' && e.p.kind === 'shield_bell' && e.p.mode === 'charged'
    && e.p.reachWu === SHIELD_BELL.charged.reachWu), 'the mode row the picture reads');
  assert.ok(events.some((e) => e.name === 'swarm:teach' && e.p.id === SHIELD_BELL.hint.id), 'the teaching card');
  kernel.attachments.cut(line.attachment.id, pilot.id, 'pilot');
  step(Math.round(2.2 / SIM_DT));
  assert.ok(Math.abs(surface.panel.h - SHIELD_BELL.dormant.reachWu) < 1e-9, 'released, back to the dormant pocket');
  assert.equal(bellMirror(state).blocking, 1, 'and still up');
  pilot.alive = false;
  step(1);
  assert.equal(bellMirror(state).bells.length, 0, 'a dead carrier leaves no orphan bubble');
  pilot.alive = true;
  step(1);
  assert.equal(bellMirror(state).bells.length, 1, 'a live owner restores the bubble');
  bus.emit('save:loaded', {});
  step(1);
  assert.equal(bellMirror(state).bells.length, 0, 'loading clears the old Swarm bubble');
});

test('identical runs strain the same bubble identically', async (t) => {
  const run = async () => {
    const h = await boot(t);
    const surface = bubble(h);
    const shooter = ship(h, h.at(220, 0).x, h.at(220, 0).z, { team: 1 });
    const digest = [];
    for (let i = 0; i < 120; i++) {
      if (i % 15 === 0) bolt(h, shooter, h.at(200, 0).x, h.at(200, 0).z, -500, 0, { damage: 40 });
      h.sim.step();
      digest.push(`${surface.state}|${surface.energy.toFixed(6)}|${surface.pending.toFixed(6)}`);
    }
    assert.ok(digest.some((row, i) => i > 0 && row !== digest[i - 1]), 'the pool is moving');
    h.cleanup();
    h.sim.dispose();
    return digest;
  };
  assert.deepEqual(await run(), await run());
});

test('the stopped shot reads as a sheet on the bubble, from the receipt the sim really sent', async (t) => {
  const h = await boot(t);
  const shooter = ship(h, h.at(220, 0).x, h.at(220, 0).z, { team: 1 });
  bolt(h, shooter, h.at(200, 0).x, h.at(200, 0).z, -500, 0, { damage: 30 });
  steps(h, 20);
  const receipt = contacts(h, 'projectile').find((c) => c.p.sourceId === shooter.id);
  assert.ok(receipt, 'a real contact receipt');
  const vf = installHazardTotemVisuals({ build: () => { throw new Error('the factory must not build a hazard'); } });
  const root = vf.build(h.bell);
  assert.equal(root.name, 'HazardShieldBell');
  assert.ok(root.getObjectByName('bell-shell') && root.getObjectByName('bell-core'), 'the bell and its lit core');
  const scene = new THREE.Scene();
  scene.add(root);
  const handlers = new Map();
  const bus = { on(e, f) { (handlers.get(e) || handlers.set(e, []).get(e)).push(f); return () => {}; },
    emit(e, p) { for (const f of handlers.get(e) || []) f(p); } };
  const host = { scene, bus, state: h.state };
  let now = 100;
  const run = (seconds) => { for (let i = 0; i < seconds * 60; i++) { now += 1 / 60; updateHazardTotemVisuals(host, now, 1 / 60, null); } };
  run(0.5);
  const sheets = root.getObjectByName('bell-sheets');
  assert.ok(sheets, 'a sheet pool rides the bell');
  const lit = () => {
    let n = 0; const color = new THREE.Color();
    for (let i = 0; i < sheets.count; i++) { sheets.getColorAt(i, color); if (color.r + color.g + color.b > 0.05) n++; }
    return n;
  };
  assert.equal(lit(), 0, 'nothing is lit before a shot lands');
  assert.equal(sheets.count, 0, 'an idle bell submits no contact patches');
  bus.emit('shieldPylon:contact', { ...receipt.p });
  run(0.08);
  assert.equal(lit(), 1, 'the stopped shot lit one sheet');
  assert.equal(sheets.count, 1, 'only that patch is submitted');
  // The sheet lies ON the bubble's surface at the contact, facing back along the shot.
  const matrix = new THREE.Matrix4(); const at = new THREE.Vector3(); const quat = new THREE.Quaternion(); const scale = new THREE.Vector3();
  let slot = -1; const color = new THREE.Color();
  for (let i = 0; i < sheets.count; i++) { sheets.getColorAt(i, color); if (color.r + color.g + color.b > 0.05) { slot = i; break; } }
  sheets.getMatrixAt(slot, matrix);
  const reach = SHIELD_BELL.dormant.reachWu;
  // The patch is centred on its own origin: the instance places that centre on the surface.
  const centre = new THREE.Vector3(0, 0, 0).applyMatrix4(matrix);
  const expectedX = (receipt.p.x - h.bell.pos.x) / reach;
  const expectedZ = (receipt.p.z - h.bell.pos.z) / reach;
  assert.ok(Math.abs(Math.hypot(centre.x, centre.z) - reach) < 0.5, 'the sheet sits on the bubble surface');
  assert.ok(Math.abs(centre.x / reach - expectedX) < 0.01 && Math.abs(centre.z / reach - expectedZ) < 0.01, 'at the contact');
  // (The sheet's facing is judged on the still: .devshots/world-stills/totem-bell-lagrange.png.)
  run(1);
  assert.equal(lit(), 0, 'and it fades');
  assert.equal(sheets.count, 0, 'expired patches leave the draw range');
});


test('bell-only blast, chain and beam use the shield query', async (t) => {
  const h = await boot(t);
  assert.equal(pylonMirror(h.state), null);
  const surface = bubble(h);
  const shooter = ship(h, h.at(220, 0).x, h.at(220, 0).z);
  const victim = ship(h, h.at(0, 20).x, h.at(0, 20).z, { team: 0 });
  const from = { ...shooter.pos };
  const initial = surface.energy;
  assert.equal(blastOccluded(h.state, { sourceTeam: shooter.team }, from, victim, shooter.id, 30), true);
  assert.ok(surface.pending > 0, 'blast pays the bubble');
  assert.equal(chainBlocked(h.state, from, victim.pos, shooter.id, victim.id, shooter.team), true);
  const hit = interceptSegment(h.state, PYLON_CONTACT.BEAM, shooter.id, from.x, from.z, victim.pos.x, victim.pos.z);
  assert.ok(hit);
  acceptIntercept(h.state, hit, PYLON_CONTACT.BEAM, { damage: 5 }, shooter.id);
  steps(h, 1);
  assert.ok(surface.energy < initial);
  assert.ok(contacts(h, 'blast').length && contacts(h, 'beam').length);
});
