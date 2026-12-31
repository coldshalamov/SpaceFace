import assert from 'node:assert/strict';
import test from 'node:test';
import { createBus } from '../src/core/eventBus.js';
import { flightKeyDownDescriptor, flightKeyUpDescriptor } from '../src/core/inputCapture.js';
import { runNewGameSimBoot } from '../src/core/newGameBoot.js';
import { physics } from '../src/core/physics.js';
import { createSimulation, SIM_DT } from '../src/core/sim.js';
import { getPilotCard } from '../src/data/pilotTree.js';
import { swarmParXpForRound } from '../src/data/swarmCourseCast.js';
import { actions } from '../src/systems/actions.js';
import { collisionConsequences } from '../src/systems/collisionConsequences.js';
import { combat } from '../src/systems/combat.js';
import { makeEnemySpawnSpec } from '../src/systems/enemySpawnSpec.js';
import { fields } from '../src/systems/fields.js';
import { input } from '../src/systems/input.js';
import { masslineThrow } from '../src/systems/masslineThrow.js';
import { runSession } from '../src/systems/runSession.js';
import { makeShipEntitySpec } from '../src/systems/ships.js';
import { resetCrucibleMetaForTests } from '../src/systems/survivalRecords.js';
import { survivalRun, WAVE_CLEARED_SEAM } from '../src/systems/survivalRun.js';
import { noteSwarmPilotAction } from '../src/systems/swarmSafety.js';
import { telekinesis } from '../src/systems/telekinesis.js';
import { tetherGameplay } from '../src/systems/tetherGameplay.js';
import { tumbleStates } from '../src/systems/tumbleStates.js';
import { weapons } from '../src/systems/weapons.js';
import { buildSwarmAgainRequest, clearCrucibleSetup, requestCrucibleRun, swarmPlaySetup } from '../src/ui/crucibleLaunch.js';

// Give the round owner its real clear/hand/breath sequence, advancing only its
// clock between fights. Run actual input, weapons and contacts in the fight.
async function seat(t, collisions = true) {
  resetCrucibleMetaForTests();
  const seed = 1;
  const hardware = collisions ? [actions, tumbleStates, collisionConsequences, masslineThrow, physics, tetherGameplay] : [];
  const sim = createSimulation({ seed, systems: [input, runSession, survivalRun, telekinesis, fields,
    ...hardware, weapons, combat] });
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
  Object.assign(state.settings.gameplay, { controlScheme: 'pilot', powerFire: 'press', physicsBackend: 'rapier-dynamic' });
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
