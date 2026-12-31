import assert from 'node:assert/strict';
import test from 'node:test';
import { createBus } from '../src/core/eventBus.js';
import * as L from '../src/core/battle/battleLayout.js';
import { flightKeyDownDescriptor, flightKeyUpDescriptor } from '../src/core/inputCapture.js';
import { runNewGameSimBoot } from '../src/core/newGameBoot.js';
import { physics } from '../src/core/physics.js';
import { createSimulation, SIM_DT } from '../src/core/sim.js';
import { getPilotCard } from '../src/data/pilotTree.js';
import { swarmParXpForRound } from '../src/data/swarmCourseCast.js';
import { SWARM_FEEL_PROFILE } from '../src/data/swarmFeelProfile.js';
import { canonicalSystemId, PRODUCTION_INIT_ORDER, PRODUCTION_UPDATE_ORDER } from '../src/sim/schedule.js';
import { actions } from '../src/systems/actions.js';
import { battle } from '../src/systems/battle.js';
import { collisionConsequences } from '../src/systems/collisionConsequences.js';
import { combat } from '../src/systems/combat.js';
import { makeEnemySpawnSpec } from '../src/systems/enemySpawnSpec.js';
import { fields } from '../src/systems/fields.js';
import { impulseCharges } from '../src/systems/impulseCharges.js';
import { input } from '../src/systems/input.js';
import { masslineThrow } from '../src/systems/masslineThrow.js';
import { runSession } from '../src/systems/runSession.js';
import { makeShipEntitySpec } from '../src/systems/ships.js';
import { resetCrucibleMetaForTests } from '../src/systems/survivalRecords.js';
import { survivalRun, WAVE_CLEARED_SEAM } from '../src/systems/survivalRun.js';
import { swarmDrops } from '../src/systems/swarmDrops.js';
import { noteSwarmPilotAction } from '../src/systems/swarmSafety.js';
import { swarmSupply } from '../src/systems/swarmSupply.js';
import { telekinesis } from '../src/systems/telekinesis.js';
import { tetherGameplay } from '../src/systems/tetherGameplay.js';
import { tumbleStates } from '../src/systems/tumbleStates.js';
import { applySwarmFeelSpec } from '../src/systems/waveMaterialization.js';
import { weapons } from '../src/systems/weapons.js';
import { buildSwarmAgainRequest, clearCrucibleSetup, requestCrucibleRun, swarmPlaySetup } from '../src/ui/crucibleLaunch.js';

// Give the round owner its real clear/hand/breath sequence, advancing only its
// clock between fights. Run actual input, weapons and contacts in the fight.
async function seat(t, collisions = true, light = false, { seed = 1, also = [] } = {}) {
  resetCrucibleMetaForTests();
  const hardware = collisions ? [actions, tumbleStates, collisionConsequences, masslineThrow, physics, tetherGameplay] : [];
  const systems = [input, runSession, survivalRun, telekinesis, fields,
    ...hardware, weapons, combat, ...(light ? [battle] : []), ...also];
  const byId = new Map(systems.map(s => [canonicalSystemId(s.name), s]));
  const ordered = ids => ids.map(id => byId.get(id)).filter(Boolean);
  const sim = createSimulation({ seed, systems: ordered(PRODUCTION_INIT_ORDER), updateOrder: ordered(PRODUCTION_UPDATE_ORDER) });
  const { state, bus, registry } = sim;
  const host = registry.get('input'), machine = registry.get('survivalRun');
  t.after(() => {
    registry.get('physics')?._disableSg02DynamicAuthority();
    sim.dispose();
    clearCrucibleSetup();
    resetCrucibleMetaForTests();
  });
  const setup = swarmPlaySetup({ seed, hullId: 'ship_hornet', gunDefId: 'wpn_autocannon_s' });
  const advance = phase => {
    for (let i = 0; i < 300 && state.run.phase !== phase; i++) machine.update(SIM_DT);
    assert.equal(state.run.phase, phase);
  };
  const fight = () => {
    if (state.run.phase === 'draft') {
      bus.emit('run:breathEndRequested', { wave: state.run.wave, runToken: state.run.retireToken });
      bus.emit('run:draftResolved', {});
    }
    advance('wave_intro');
    bus.emit('run:waveIntroComplete', {});
    advance('active');
  };
  const begin = kit => {
    state.mode = 'flight';
    bus.emit('run:beginRequested', { ...kit, kind: 'survival', ruleset: 'swarm' });
    bus.emit('run:loadoutReady', {});
    bus.emit('run:openingPrepareRequested', {});
    fight();
  };
  Object.assign(state.settings.gameplay, { controlScheme: 'pilot', powerFire: 'press', physicsBackend: 'rapier-dynamic', lightSwarm: light });
  const pilot = sim.spawn(makeShipEntitySpec(setup.hullId, { isPlayer: true, team: 0, player: state.player,
    pos: { x: 0, z: 0 }, rot: 0, fittings: setup.loadout.map(e => e.defId) }));
  state.playerId = pilot.id;
  begin(setup);
  registry.get('combat').ensureKernel();
  if (collisions) assert.ok(await registry.get('physics').prepareBackend(state, { reset: true }));
  const key = (code, x = 185, z = 0) => {
    host.ingestLaneDomEvent({ type: 'cursorProjection', x, z, active: true });
    host.ingestLaneDomEvent(flightKeyDownDescriptor(state, { code }, () => ({ x, z, active: true })));
    host.ingestLaneDomEvent(flightKeyUpDescriptor({ code }));
  };
  const mouse = (type, button, x, z) => {
    host.ingestLaneDomEvent({ type: 'cursorProjection', x, z, active: true });
    host.ingestLaneDomEvent({ type, button, cursorWorld: { x, z, active: true } });
  };
  const fling = () => {
    mouse('mousedown', 2, 44, -37); mouse('mouseup', 2, 94, 37);
    mouse('mousedown', 0, 70, 0); mouse('mouseup', 0, 345, 0);
  };
  const foe = (name, x, z = 0) => {
    const spec = makeEnemySpawnSpec(name, 1, { x, z });
    spec.data.ai.huntPlayer = true;
    return sim.spawn(spec);
  };
  return { sim, state, bus, pilot, key, mouse, fling, foe, setup, begin, advance, fight };
}

test('Full Rack on kill twelve readies the starter Bomb and box throw without creating ammo', async t => {
  const { sim, state, bus, pilot, key, mouse, foe, advance, fight } = await seat(t, true, false, {
    seed: 4, also: [impulseCharges, swarmDrops, swarmSupply],
  });
  const drops = [];
  bus.on('swarm:dropCollected', e => drops.push(e.dropId));
  const shoot = i => {
    noteSwarmPilotAction(state);
    const spec = makeEnemySpawnSpec('wasp_swarmer', 1, { x: 600, z: 35 * i });
    spec.rot = Math.PI;
    spec.data.ai.huntPlayer = true;
    Object.assign(spec.data, { runCohort: 'survival', runWave: state.run.wave });
    const target = sim.spawn(applySwarmFeelSpec(spec, 'wasp_swarmer', SWARM_FEEL_PROFILE));
    bus.emit('projectile:hit', { targetId: target.id, ownerId: pilot.id, pos: target.pos, weaponId: 'wpn_autocannon_s',
      damagePacket: { channels: { kinetic: 1e6 }, subsystemShare: 0, flags: {} } });
    assert.equal(target.alive, false, 'kill ' + (i + 1));
  };
  for (let i = 0; i < 10; i++) { shoot(i); sim.step(); }
  bus.emit(WAVE_CLEARED_SEAM, { wave: 1 });
  advance('draft');
  fight();
  assert.equal(state.run.wave, 2);
  shoot(10);
  sim.step();

  const cast = (x, z) => {
    const body = foe('wasp_swarmer', x, z);
    mouse('mousedown', 2, x - 16, z - 16); mouse('mouseup', 2, x + 16, z + 16);
    mouse('mousedown', 0, x, z); mouse('mouseup', 0, 4 * x, 4 * z);
    sim.step();
    assert.deepEqual(state.player.telekinesis.lastCast.ids, [body.id]);
  };
  const stock = () => state.player.cargo.items.cmdty_impulse_charge;
  assert.equal(stock(), 6);
  cast(0, 100);
  key('Digit4', 230, 0); sim.step();
  assert.equal(stock(), 5);
  assert.ok(pilot.data.impulseCharges.throwCdT > 0 && state.player.telekinesis.readyAt > state.simTime);
  assert.deepEqual(drops, []);
  shoot(11);
  assert.deepEqual(drops, ['full_rack']);
  assert.equal(stock(), 5);
  cast(-100, 0);
  key('Digit4', 230, 0); sim.step();
  assert.equal(stock(), 4);
  assert.equal(state.entityList.filter(e => e.alive && e.type === 'charge').length, 2);
});

// Same prior hands and round income in the control. Only the last choice changes.
function earn(h, id, take, beforeClear) {
  const { state, bus, advance, fight } = h, build = getPilotCard(id);
  for (let round = 1; round <= 10; round++) {
    assert.equal(state.run.wave, round);
    beforeClear?.(round);
    bus.emit('run:awardRequested', { xp: swarmParXpForRound(round), reason: 'kill' });
    if (round === 5) bus.emit('swarm:bossDown', { name: 'Iron Maw', wave: round });
    bus.emit(WAVE_CLEARED_SEAM, { wave: round });
    advance('draft');
    bus.emit('sim:pause');
    let offered = false;
    for (let n = 0; state.run.pilot.offer; n++) {
      assert.ok(n < 3, 'hand settled');
      const { offer, points } = state.run.pilot;
      const cards = offer.cards.map(getPilotCard);
      const steps = cards.filter(c => c && build.requires.includes(c.branch))
        .sort((a, b) => (points[a.branch] || 0) - (points[b.branch] || 0));
      offered = offer.cards.includes(id);
      const picked = offered ? (take ? build : cards.find(c => c && c.id !== id)) : steps[0] || cards.find(Boolean);
      bus.emit('run:pilotCardRequested', { index: offer.cards.indexOf(picked.id) });
      assert.equal(state.run.pilot.nodes.at(-1), picked.id);
      if (offered) break;
    }
    bus.emit('sim:resume');
    fight();
    if (offered) {
      assert.equal(state.run.wave, round + 1);
      assert.equal(state.run.pilot.nodes.includes(id), take);
      return;
    }
  }
  assert.fail('no hand offered ' + id);
}

for (const light of [false, true]) for (const grip of ['Rope', 'box']) {
  test(`earn Turncoat and ${grip} a ${light ? 'light' : 'full'} Wasp facing the pilot`, async t => {
    const h = await seat(t, true, light);
    const { sim, state, bus, pilot, key, mouse } = h;
    earn(h, 'evolution_turncoat', true);
    assert.equal(state.run.wave, 6);
    noteSwarmPilotAction(state);
    const host = sim.registry.get('battle'), table = host?._ensureTable();
    table?.follow(0, 0);
    const wasp = x => {
      if (light) return table.spawn(host.kinds().indexOf('wasp_swarmer', true), L.ENEMY, x, 0, 0, 0, -1, 0);
      const spec = makeEnemySpawnSpec('wasp_swarmer', 1, { x, z: 0 });
      applySwarmFeelSpec(spec, 'wasp_swarmer', SWARM_FEEL_PROFILE);
      spec.data.ai.huntPlayer = true;
      spec.data.runCohort = 'survival';
      spec.rot = Math.PI;
      const body = sim.spawn(spec);
      body.data.combat.targetId = pilot.id;
      return body;
    };
    const source = wasp(102), target = wasp(208);
    if (light) { table.world.call.grid(); table.tumble(target, 3); }
    const kills = [], shots = [];
    const targetKey = light ? `light:${target}:${table.world.mark.GEN[target]}` : target.id;
    bus.on('entity:killed', e => kills.push([e.id, e.killerId === pilot.id]));
    bus.on('light:killed', e => { for (const row of e.rows) kills.push([row.key, row.credited]); });
    bus.on('entity:spawned', ({ entity: e }) => {
      if (e.type === 'projectile') shots.push({ tick: state.tick, owner: e.ownerId, team: e.team,
        source: e.data.attackSource, weapon: e.data.weaponId, damage: e.data.damage, x: e.pos.x, vx: e.vel.x });
    });
    const hull = pilot.hull;
    if (grip === 'Rope') key('KeyF', 102, 0);
    else { mouse('mousedown', 2, 75, -25); mouse('mouseup', 2, 125, 25); }
    sim.step();
    const held = light ? state.entityList.find(e => e.data?.lightRow?.slot === source) : source;
    assert.ok(held?.alive && held.team === 1);
    // The Rope closes after the gun step. TK closes before it.
    const first = grip === 'Rope' ? 2 : 1;
    if (grip === 'Rope') sim.step();
    assert.equal(shots.length, 1, 'first gun step after capture');
    assert.equal(shots[0].weapon, held.data.weapons[0].defId);
    assert.equal(shots[0].damage, 6);
    assert.ok(shots[0].x > 80 && shots[0].vx > 370, 'the actual rear-facing socket shot back through the firing hull');
    assert.deepEqual(shots[0].source, { id: pilot.id, team: pilot.team, life: pilot.occupantGeneration });
    sim.runTicks(60);
    assert.deepEqual(shots.slice(0, 3).map(s => s.tick), [first, first + 8, first + 16], 'the Wasp keeps its own cadence');
    assert.ok(shots.every(s => s.owner === pilot.id && s.team === pilot.team));
    assert.deepEqual(kills, [[targetKey, true]]);
    assert.equal(pilot.hull, hull);
    assert.equal(held.hull, 16);
    assert.equal(held.team, 1);
    if (light) assert.equal(table.world.mark.TEAM[source], 1);
    else assert.equal(held.data.combat.targetId, pilot.id);
    assert.equal(state.run.phase, 'active');
  });
}

async function gunner(t) {
  const h = await seat(t);
  const { state, bus, pilot, foe, mouse } = h;
  state.run.pilot.nodes.push('evolution_turncoat');
  noteSwarmPilotAction(state);
  const source = foe('wasp_swarmer', 102);
  source.rot = Math.PI;
  source.data.combat.targetId = pilot.id;
  const box = () => { mouse('mousedown', 2, 75, -25); mouse('mouseup', 2, 125, 25); };
  const shots = [];
  bus.on('entity:spawned', ({ entity: e }) => {
    if (e.type === 'projectile') shots.push({ tick: state.tick, owner: e.ownerId, vx: e.vel.x, vz: e.vel.z,
      source: e.data.turncoatEmitter, weapon: e.data.weaponId });
  });
  return { ...h, source, shots, box };
}

test('cut restores the untouched enemy trigger after half a second even across a kill award', async t => {
  const { sim, state, bus, pilot, source, key, shots, foe } = await gunner(t);
  const target = foe('reaver_pirate', 208);
  key('KeyF', 102, 0);
  sim.step();
  source.data.intent = { fire: true, aimAngle: Math.PI };
  sim.runTicks(2);
  key('KeyF', 102, 0);
  sim.step();
  assert.equal(state.player.tether.active, false);
  const cut = state.tick;
  const before = state.run;
  bus.emit('run:awardRequested', { xp: 3, credits: 10, reason: 'kill', wave: state.run.wave });
  assert.notEqual(state.run, before);
  assert.equal(state.run.retireToken, before.retireToken);
  sim.runTicks(22);
  assert.deepEqual(shots.map(s => [s.tick, s.owner]), [2, 10, 18, 26].map(tick => [tick, pilot.id]));
  assert.ok(shots.every(s => s.vx > 0));
  sim.helpers.removeEntity(target.id, { immediate: true });
  sim.runTicks(8);
  assert.equal(state.tick - cut, 30);
  assert.equal(shots.at(-1).tick, cut + 30);
  assert.equal(shots.at(-1).owner, source.id);
  assert.ok(shots.at(-1).vx < 0);
  assert.equal(source.data.combat.targetId, pilot.id);
});

test('a same-step grab and throw earns the grace shot and leaves the pilot gun alone', async t => {
  const { sim, state, pilot, source, shots, box, mouse, foe } = await gunner(t);
  foe('wasp_swarmer', 208);
  box();
  mouse('mousedown', 0, 105, 0);
  mouse('mouseup', 0, 140, 244);
  sim.step();
  assert.deepEqual(state.player.telekinesis.lastCast.ids, [source.id]);
  assert.equal(state.input.fire, false);
  assert.equal(shots.length, 1);
  assert.equal(shots[0].owner, pilot.id);
  assert.deepEqual(shots[0].source, { id: source.id, life: source.occupantGeneration });
  assert.equal(shots[0].weapon, source.data.weapons[0].defId);
});

test('a captured gun waits for an in-range hostile, turns to the nearer one, and cannot fire through a rock', async t => {
  const { sim, bus, source, pilot, shots, key, foe } = await gunner(t);
  foe('wasp_swarmer', 630);
  const ally = foe('wasp_swarmer', 136, -36);
  ally.team = pilot.team;
  key('KeyF', 102, 0);
  sim.step();
  source.data.intent = { fire: true, aimAngle: Math.PI };
  sim.runTicks(10);
  assert.equal(shots.length, 0, 'no friendly or stale pilot target');
  foe('wasp_swarmer', 105, 160);
  const close = foe('wasp_swarmer', 210);
  const rock = sim.spawn({ type: 'asteroid', collides: true, radius: 24, mass: 1000, hull: 2000, hullMax: 2000,
    pos: { x: 158, z: 0 }, vel: { x: 0, z: 0 }, data: { typeId: 'ast_common_rock' },
    physicsBody: { radius: 24, dynamic: true, mass: 1000, revision: 1 } });
  const untouched = close.hull, contacts = [];
  bus.on('projectile:hit', e => contacts.push([e.ownerId, e.targetId]));
  sim.runTicks(30);
  assert.ok(shots.length > 2 && shots.every(s => s.vx > 0 && Math.abs(s.vx) > Math.abs(s.vz)));
  assert.ok(contacts.length > 0);
  assert.deepEqual(contacts[0], [pilot.id, rock.id]);
  assert.equal(close.hull, untouched);
});

test('losing a run while a released fighter is still shooting clears the borrowed gun', async t => {
  const { sim, state, bus, pilot, source, key, shots, foe } = await gunner(t);
  const target = foe('reaver_pirate', 208);
  key('KeyF', 102, 0);
  sim.runTicks(2);
  key('KeyF', 102, 0);
  sim.step();
  assert.equal(state.player.tether.active, false);
  assert.equal(shots.length, 1);
  assert.equal(shots[0].owner, pilot.id);
  bus.emit('player:death', { id: pilot.id });
  sim.runTicks(15);
  assert.equal(shots.length, 1);
  assert.ok(source.alive && target.alive);
});

test('a killed capture cannot arm the next occupant of its id', async t => {
  const { sim, source, pilot, shots, box, foe } = await gunner(t);
  box();
  sim.step();
  sim.registry.get('combat').kill(source, pilot.id, { origin: { kind: 'collision' } });
  sim.helpers.removeEntity(source.id, { immediate: true, reason: 'combat_killed' });
  const next = foe('wasp_swarmer', 102);
  assert.equal(next.id, source.id);
  assert.notEqual(next.occupantGeneration, source.occupantGeneration);
  foe('wasp_swarmer', 208);
  sim.runTicks(8);
  assert.deepEqual(shots, []);
});

for (const kind of ['boss', 'ally', 'Gauntlet', 'Adventure', 'no card']) {
  test(`a boxed ${kind} case never lends the pilot its gun`, async t => {
    const { state, sim, source, pilot, shots, box, foe } = await gunner(t);
    if (kind === 'boss') source.data.boss = { kind: 'swarm' };
    if (kind === 'ally') source.team = pilot.team;
    if (kind === 'Gauntlet') state.run.ruleset = 'scored';
    if (kind === 'Adventure') state.run.kind = 'adventure';
    if (kind === 'no card') state.run.pilot.nodes.length = 0;
    foe('wasp_swarmer', 208);
    box();
    sim.runTicks(10);
    assert.deepEqual(shots, []);
  });
}

for (const meteor of [true, false]) for (const take of [true, false]) {
  const id = meteor ? 'evolution_meteor_shower' : 'evolution_wrecking_ball';
  test(`${take ? 'take' : 'pass'} ${getPilotCard(id).name} and throw into the next round`, async t => {
    const h = await seat(t);
    const { sim, state, bus, pilot, key, fling, foe } = h;
    let rock, readyAt;
    earn(h, id, take, round => {
      if (!meteor || round !== 5) return;
      const pos = { x: Math.cos(pilot.rot) * 70, z: Math.sin(pilot.rot) * 70 };
      rock = sim.spawn({ type: 'asteroid', collides: true, radius: 6, mass: 30, hull: 5000, hullMax: 5000, pos,
        rot: 0, vel: { x: 0, z: 0 }, data: {}, physicsBody: { radius: 6, dynamic: true, mass: 30, revision: 1 } });
      key('Digit1', 0, 360); key('Digit5'); sim.step();
      assert.equal(state.fields.plow.held[0].id, rock.id);
      readyAt = state.fields.cooldowns.well;
      assert.ok(readyAt > state.simTime);
    });
    noteSwarmPilotAction(state);
    const stone = meteor ? rock : foe('wasp_swarmer', 70);
    const angle = meteor ? pilot.rot : 0;
    const row = (x, z = 0) => foe('reaver_pirate', x * Math.cos(angle) - z * Math.sin(angle),
      x * Math.sin(angle) + z * Math.cos(angle));
    const front = row(140), rear = row(213), flank = row(152, 80), untouched = flank.hull;
    const kills = [];
    bus.on('entity:killed', e => { if (e.id === front.id || e.id === rear.id) kills.push([e.id, e.killerId]); });
    if (meteor) {
      assert.equal(state.fields.plow.held[0].id, stone.id);
      assert.equal(state.fields.cooldowns.well, readyAt);
      key('Digit5');
    } else fling();
    sim.step();
    assert.equal(state.input.fire, false);
    if (meteor) assert.deepEqual(state.fields.plow.ejectedIds, [stone.id]);
    else assert.deepEqual(state.player.telekinesis.lastCast.ids, [stone.id]);
    sim.runTicks(85);
    assert.equal(flank.hull, untouched);
    if (take) assert.deepEqual(kills, [[front.id, pilot.id], [rear.id, pilot.id]]);
    else assert.ok(rear.hull > 0, 'passing the evolution leaves the second ship alive');
  });
}

test('a held F carries its rock through the first hand and the next F releases that same line', async t => {
  const { sim, state, bus, advance, fight } = await seat(t);
  const host = sim.registry.get('input');
  const rock = sim.spawn({ type: 'asteroid', collides: true, radius: 8, mass: 35, hull: 500, hullMax: 500,
    pos: { x: 110, z: 30 }, vel: { x: 0, z: 0 }, data: { typeId: 'ast_common_rock' },
    physicsBody: { radius: 8, dynamic: true, mass: 35, revision: 1 } });
  const press = () => {
    const point = { ...rock.pos, active: true, screenX: 750, screenY: 390 };
    host.ingestLaneDomEvent({ type: 'pointermove', clientX: point.screenX, clientY: point.screenY });
    host.ingestLaneDomEvent({ type: 'cursorProjection', ...point, tetherPointer: point });
    host.ingestLaneDomEvent(flightKeyDownDescriptor(state, { code: 'KeyF' }, () => point));
    sim.step();
  };
  press();
  assert.equal(state.player.tether.targetId, rock.id);
  const attachment = state.player.tether.attachmentId;
  bus.emit('run:awardRequested', { xp: swarmParXpForRound(1), reason: 'kill' });
  bus.emit(WAVE_CLEARED_SEAM, { wave: 1 });
  advance('draft');
  bus.emit('sim:pause');
  bus.emit('run:pilotCardRequested', { index: 0 });
  bus.emit('sim:resume');
  fight();
  host.ingestLaneDomEvent(flightKeyUpDescriptor({ code: 'KeyF' }));
  sim.step();
  assert.equal(state.player.tether.attachmentId, attachment);
  assert.equal(state.player.tether.targetId, rock.id);
  press();
  assert.equal(state.player.tether.active, false);
});

test('Again cannot cast the old box or select a replacement Wasp on its first tick', async t => {
  const h = await seat(t, false);
  const { state, bus, sim, foe, key, mouse, fling, setup, begin } = h;
  earn(h, 'evolution_wrecking_ball', true);
  const oldToken = state.run.retireToken;
  key('Digit1');
  mouse('mousedown', 0, 160, 50); mouse('mouseup', 0, 160, 50);
  sim.step();
  assert.equal(state.entityIndex.projectiles.length, 1, 'the first shot after the hand left the Autocannon');
  assert.ok(state.fields.cooldowns.well > state.simTime);
  sim.step();
  // Delivered to the old input owner but not yet sampled when the pilot leaves.
  fling(); key('Tab'); key('KeyF'); key('Digit2');
  bus.emit('run:retireRequested', { token: oldToken });
  const page = createBus();
  let opts;
  page.on('game:new', p => { opts = structuredClone(p); });
  const again = buildSwarmAgainRequest(null, setup, 'swarm');
  assert.ok(requestCrucibleRun(page, again.setup, again.ruleset));
  bus.emit('game:new', opts);
  assert.ok((await runNewGameSimBoot({ state, helpers: sim.helpers, bus, registry: sim.registry, opts })).ok);
  begin(opts.crucibleSetup.survivalSetup);
  assert.notEqual(state.run.retireToken, oldToken);
  assert.deepEqual(state.run.pilot.nodes, []);
  const target = foe('wasp_swarmer', 70);
  sim.step();
  assert.deepEqual(state.input.telekinesisEdges, []);
  assert.deepEqual(state.input.selectEdges, []);
  assert.equal(state.player.telekinesis.lastCast, null);
  assert.equal(state.input.actions.tetherFire, false);
  assert.equal(state.input.fire, false);
  assert.deepEqual(state.fields.cooldowns, { well: 0, repulsor: 0 });
  assert.notEqual(state.input.aimWorld.x, 185);
  fling();
  sim.step();
  assert.deepEqual(state.player.telekinesis.lastCast.ids, [target.id], 'a fresh grip reaches the new fight');
});
