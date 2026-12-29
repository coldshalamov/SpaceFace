import test from 'node:test';
import assert from 'node:assert/strict';
import scenarioContract from '../src/data/scenarios/47a.scenario.json' with { type: 'json' };
import { solveAimLeadPoint } from '../src/combat/aimAssist.js';
import { readRecentImpulseProvenance } from '../src/combat/impulseKernel.js';
import { createBus } from '../src/core/eventBus.js';
import { flightKeyDownDescriptor, flightKeyUpDescriptor } from '../src/core/inputCapture.js';
import { physics } from '../src/core/physics.js';
import { createSimulation } from '../src/core/sim.js';
import { PASSAGE_BY_SECTOR, passagePoint } from '../src/data/flightPassages.js';
import { NEW_GAME } from '../src/data/newGameDefaults.js';
import { sectorLocalToGlobalForSector } from '../src/data/sectorCoordinates.js';
import { SECTORS } from '../src/data/sectors.js';
import { projectBridgeEvent } from '../src/sim/runtime/simEventBridge.js';
import { actions } from '../src/systems/actions.js';
import { aiPorts } from '../src/systems/aiPorts.js';
import { bossOf, stampBoss } from '../src/systems/capitalBossRecord.js';
import { collisionConsequences } from '../src/systems/collisionConsequences.js';
import { combat } from '../src/systems/combat.js';
import { encounterDirector } from '../src/systems/encounterDirector.js';
import { makeEnemySpawnSpec } from '../src/systems/enemySpawnSpec.js';
import { flightV3 } from '../src/systems/flightV3.js';
import { input } from '../src/systems/input.js';
import { missions } from '../src/systems/missions.js';
import { scanner } from '../src/systems/scanner.js';
import { scenarioRuntime } from '../src/systems/scenarioRuntime.js';
import { fittingsFromDefaultModules, makeShipEntitySpec } from '../src/systems/ships.js';
import { spawnBudget } from '../src/systems/spawnBudget.js';
import { createTacticalAISystem } from '../src/systems/tacticalAI.js';
import { tetherGameplay } from '../src/systems/tetherGameplay.js';
import { tumbleStates } from '../src/systems/tumbleStates.js';
import { weapons } from '../src/systems/weapons.js';
import { world } from '../src/systems/world.js';
import { passageLoadRead } from '../src/ui/passageLoadGuidance.js';
import { createToasts } from '../src/ui/toasts.js';
import { materializePassage } from '../src/world/flightPassageLayout.js';
import { bindPassageActivity, canFightInPassage } from '../src/world/passageActivity.js';
import { installDom, textOf } from './helpers/arenaCommsDocument.mjs';

const ash = PASSAGE_BY_SECTOR.sector_ashfall_reach;
const nyx = PASSAGE_BY_SECTOR.sector_nyx_march;
const range = (a, b) => Math.hypot(a.pos.x - b.pos.x, a.pos.z - b.pos.z);

// Exercise the fight-mode filter, event transport and real receipt renderer.
// "warn" alone can disappear as soon as the opponent takes aim.
function assertFlightText(state, receipts, match) {
  const packet = receipts.find(e => match.test(e.text));
  assert.ok(packet, String(match));
  const { doc, restore } = installDom();
  const root = doc.createElement('section');
  root.id = 'toasts';
  doc.body.appendChild(root);
  doc.body.dataset.hudAttention = 'fight';
  const bus = createBus();
  const display = createToasts({ state, bus });
  try {
    const { flat, dropped } = projectBridgeEvent('toast', packet);
    assert.equal(dropped, false);
    bus.emit('toast', flat);
    bus.flush();
    assert.match(textOf(root), match);
  } finally { display.destroy(); restore(); }
}

// Nyx starts with just the pilot and a loose load. At Ashfall the fixture
// places an inbound sector-level raider. Neither fixture creates a shot,
// moves a body after spawn or writes an impact.
async function visit(t, site, { east = false, enemy, foes, still = false, from } = {}) {
  const flight = [input, scanner, ...(still ? [] : [createTacticalAISystem(), aiPorts]), actions, flightV3, physics,
    combat, tetherGameplay, collisionConsequences, tumbleStates, weapons, encounterDirector, scenarioRuntime];
  const sim = createSimulation({ seed: 4242, systems: [...flight, spawnBudget, world, missions],
    updateOrder: flight, helpers: { scenarioContract } });
  const { registry, state, bus } = sim;
  t.after(() => { registry.get('physics')._disableSg02DynamicAuthority(); sim.dispose(); });
  state.mode = 'flight';
  state.settings.gameplay.controlScheme = 'pilot';
  state.settings.gameplay.physicsBackend = 'rapier-dynamic';
  state.world.currentSectorId = site.sectorId;
  state.world.sectors = Object.fromEntries(SECTORS.map(s => [s.id, s]));
  const owner = registry.get('world');
  const active = state.world.activeSector = owner._emptySectorBag();
  const at = (x, z) => sectorLocalToGlobalForSector(passagePoint(site, x, z), site.sectorId);
  const pilot = sim.spawn(makeShipEntitySpec(NEW_GAME.shipId, {
    isPlayer: true, team: 0, player: state.player, factionId: 'faction_free',
    pos: from ? at(...from) : site === nyx ? at(76, -65) : east ? at(139, 6) : at(-147, -100),
    rot: site.rot + (site === nyx ? Math.PI : -Math.PI / 2),
    fittings: fittingsFromDefaultModules(NEW_GAME.shipId, NEW_GAME.fittedModules.slice()),
  }));
  state.playerId = pilot.id;
  materializePassage(owner, state.world.sectors[site.sectorId], active);
  bus.emit('sector:enter', { sectorId: site.sectorId });
  bus.flush();
  const load = state.entityList.find(e => e.data?.oneOffId === site.id + '_load');
  const bar = i => state.world.dressing.rows.find(e => e.data?.worldRecordId === site.id + '/structure/' + i);
  const ships = (foes || (enemy ? [east ? [140, -282] : [-148, 156]] : [])).map(([x, z, tweak]) => {
    const spec = makeEnemySpawnSpec(enemy || 'corsair_raider', 10, at(x, z), {
      startedTick: state.tick, zoneId: 'zone_' + site.id, noFireResponseWindowS: .6,
    });
    spec.rot = Math.atan2(pilot.pos.z - spec.pos.z, pilot.pos.x - spec.pos.x);
    Object.assign(spec.data.ai, { squadId: 'pursuer', sectorId: site.sectorId, hostileTeams: [pilot.team], forcePlayerTarget: true });
    spec.data.combat.targetId = pilot.id;
    tweak?.(spec);
    return sim.spawn(spec);
  });
  assert.equal(await registry.get('physics').prepareBackend(state, {}), true);
  const hits = [], damage = [], cues = [], toasts = [], impacts = [], kills = [];
  bus.on('projectile:hit', e => hits.push({ by: e.ownerId, to: e.targetId, tick: state.tick, point: e.receipt?.point }));
  bus.on('combat:damage', e => damage.push({ ...e, tick: state.tick }));
  bus.on('entity:killed', e => kills.push({ id: e.id, by: e.killerId, tick: state.tick }));
  bus.on('physics:impact', e => {
    if (e.preSolveClosingSpeed > 15) impacts.push({ a: e.aId, b: e.bId, tick: state.tick, speed: e.preSolveClosingSpeed });
  });
  bus.on('toast', e => toasts.push({ ...e }));
  bus.on('presentation:vfxCue', e => {
    if (e.id?.startsWith('passage.')) cues.push(projectBridgeEvent('presentation:vfxCue', e).flat);
  });
  const send = e => registry.get('input').ingestLaneDomEvent(e);
  const key = (code, down, pointer) => send(down ? flightKeyDownDescriptor(state, { code }, () => pointer)
    : flightKeyUpDescriptor({ code }));
  const tap = code => {
    const pointer = { ...load.pos, active: true, screenX: 960, screenY: 320 };
    send({ type: 'pointermove', clientX: 960, clientY: 320 });
    send({ type: 'cursorProjection', ...load.pos, tetherPointer: pointer });
    sim.step();
    key(code, true, pointer);
    sim.step();
    key(code, false);
    sim.step();
  };
  function fire(i, target) {
    const cursorWorld = { ...(target ? solveAimLeadPoint(pilot, target, 480) : bar(i).pos), active: true };
    const point = { clientX: 530 + i * 20, clientY: 320, overFlightCanvas: true };
    send({ type: 'pointermove', ...point });
    send({ type: 'cursorProjection', ...cursorWorld });
    send({ type: 'mousedown', ...point, button: 0, cursorWorld });
    sim.step();
    send({ type: 'mouseup', ...point, button: 0, cursorWorld });
  }
  return { sim, state, pilot, load, bar, ships, key, tap, fire, hits, damage, cues, toasts, impacts, kills };
}

test('Blackglass Stays · draw a real broadcast Corsair behind the drum, drain it and shoot around cover', async t => {
  const { sim, state, pilot, load, bar, key, tap, fire, hits, damage, cues, toasts } = await visit(t, nyx);
  tap('KeyC');
  assert.equal(state.scenario.active.id, scenarioContract.id, 'the regular Adventure worker installs 47-A too');
  tap('KeyF');
  assert.equal(state.player.tether?.targetId, load.id);
  sim.runTicks(480);
  tap('KeyC');
  const foe = state.entityList.find(e => e.alive && e.data?.lootTableId === 'corsair_raider');
  assert.equal(foe.data.combat.targetId, pilot.id);
  const shield = foe.shield, hull = foe.hull, drum = bar(2);
  assert.ok(shield > 0 && range(foe, drum) > nyx.trap.radius);
  sim.runTicks(8);
  tap('KeyF');
  sim.runTicks(2);
  key('KeyW', true);
  sim.runTicks(90);
  fire(2);
  sim.runTicks(31);
  key('KeyW', false);
  key('KeyX', true);
  const charge = nyx.id + '_trap_2_ready';
  assert.ok(hits.some(e => e.by === pilot.id && e.to === drum.id));
  assertFlightText(state, toasts, /Draw a shielded attacker/);
  assert.equal(state.story.flags[charge], undefined, 'a premature shot does not spend the drum');
  sim.runTicks(323);
  assert.ok(range(foe, drum) < nyx.trap.radius);
  fire(2);
  sim.runTicks(24);
  assert.equal(foe.shield, 0);
  assert.equal(foe.hull, hull);
  assert.equal(damage[0]?.shieldDamage, shield);
  assert.equal(damage[0].origin.id, nyx.id);
  assert.equal(damage[0].attackerId, pilot.id);
  assert.equal(cues[0]?.id, 'passage.blackglass');
  assertFlightText(state, toasts, /Quiet tow · C again calls a Corsair/);
  assertFlightText(state, toasts, /Signal answered · Corsair .* shoot a blue drum/);
  assertFlightText(state, toasts, /Shields drained/);
  assert.equal(cues[0].targetId, foe.id);
  fire(-1, foe);
  sim.runTicks(61);
  assert.ok(hits.some(e => e.by === foe.id && e.to === drum.id), 'the spent drum is still physical cover');
  assert.ok(damage.some(e => e.origin.kind === 'weapon' && e.targetId === foe.id && e.shieldDamage === 0 && e.applied > 0));
  assert.equal(cues.length, 1);
  const missions = sim.registry.get('missions');
  const save = JSON.parse(JSON.stringify(missions.serialize()));
  assert.ok(save.story.flags[charge] > state.simTime + 14);
  missions.deserialize(save);
  assert.equal(state.story.flags[charge], save.story.flags[charge]);
  assert.equal(state.story.flags[nyx.id + '_trap_3_ready'], undefined, 'other drums still have their charge');
});

test('Cracked Moon · a well timed pulse vents the slag and the actual next rib strike kills a chasing Wasp', async t => {
  const { sim, state, pilot, bar, ships: [foe], fire, hits, damage, cues, impacts, kills } =
    await visit(t, ash, { enemy: 'wasp_swarmer' });
  sim.runTicks(82);
  fire(4);
  sim.runTicks(19);
  const shot = hits.find(e => e.by === pilot.id && e.to === bar(4).id);
  assert.ok(shot && foe.alive);
  const cause = readRecentImpulseProvenance(foe, state.tick, 75, true);
  assert.equal(cause?.tag, 'slag_vent');
  assert.equal(cause.actorId, pilot.id);
  assert.equal(cause.appliedTick, shot.tick);
  assert.equal(cues[0]?.id, 'passage.slagVent');
  assert.deepEqual(cues[0].position, { x: shot.point.x, z: shot.point.z });
  assert.ok(cues[0].lights && cues[0].particles > 0);
  assert.ok(!damage.some(e => e.targetId === foe.id), 'the shot and resulting shove do no direct damage');
  sim.runTicks(80);
  const wall = impacts.find(e => [e.a, e.b].includes(foe.id) && [e.a, e.b].includes(bar(0).id));
  assert.ok(wall?.speed > 100 && wall.tick > shot.tick);
  const injuries = damage.filter(e => e.targetId === foe.id);
  assert.equal(injuries.length, 1);
  assert.deepEqual([injuries[0].tick, injuries[0].origin.kind, injuries[0].origin.id], [wall.tick, 'collision', 'structure']);
  assert.deepEqual(kills, [{ by: pilot.id, id: foe.id, tick: wall.tick }]);
  t.diagnostic('Pulse at ' + shot.tick + ', Wasp hit the hulk at ' + wall.tick + ' at ' + wall.speed.toFixed(2));
});

test('Cracked Moon · the same pulse a little earlier pushes the Wasp clear without a kill', async t => {
  const { sim, ships: [foe], fire, damage, cues, kills } = await visit(t, ash, { enemy: 'wasp_swarmer' });
  sim.runTicks(58);
  fire(4);
  sim.runTicks(123);
  assert.equal(cues[0]?.id, 'passage.slagVent');
  assert.ok(foe.alive && !damage.some(e => e.targetId === foe.id));
  assert.equal(kills.length, 0);
});

test('Cracked Moon · the east vent buys space while the Reaver keeps its shields', async t => {
  const { sim, pilot, bar, ships: [foe], fire, damage, cues, hits } = await visit(t, ash, { east: true, enemy: 'reaver_pirate' });
  const shield = foe.shield;
  sim.runTicks(87);
  const near = range(pilot, foe);
  fire(7);
  sim.runTicks(130);
  assert.ok(hits.some(e => e.by === pilot.id && e.to === bar(7).id));
  assert.equal(cues[0]?.id, 'passage.slagVent');
  assert.ok(range(pilot, foe) > near + 175);
  assert.equal(foe.shield, shield);
  assert.ok(!damage.some(e => e.targetId === foe.id));
});

test('Cracked Moon · a warned switchgear broadcast tempts one Wasp across the truss with the cargo still on the line', async t => {
  const { sim, state, pilot, bar, load, tap, fire, toasts, hits, cues, impacts, kills } = await visit(t, ash, { east: true });
  const enemies = () => state.entityList.filter(e => e.alive && e.data?.lootTableId === 'wasp_swarmer');
  const budget = sim.helpers.spawnBudget;
  const count = budget.current(), startHull = load.hull;
  tap('KeyC');
  assert.equal(state.scenario.active.id, scenarioContract.id);
  assert.match(passageLoadRead(state, load).note, /C again while towing calls a Wasp/);
  tap('KeyF');
  assertFlightText(state, toasts, /Quiet tow · C again calls a Wasp/);
  sim.runTicks(480);
  assert.equal(state.player.tether?.targetId, load.id);
  assert.equal(enemies().length, 0, 'the initial scan and normal tow stay quiet');
  assert.equal(budget.current(), count);
  const warning = [];
  sim.bus.on('ai:telegraph', e => warning.push(e.entityId));
  tap('KeyC');
  assert.equal(enemies().length, 1);
  const [foe] = enemies();
  assert.ok(warning.includes(foe.id));
  assert.equal(budget.current(), count + 1);
  assert.equal(budget.ownerForEntity(foe.id), ash.id + '_broadcast');
  assert.equal(state.story.flags[ash.id + '_broadcast'], true);
  assert.doesNotMatch(passageLoadRead(state, load).note, /Wasp/);
  assertFlightText(state, toasts, /Signal answered · Wasp .* Shoot slag as it passes the truss/);
  const truss = bar(1);
  const distanceToTruss = () => (truss.pos.z - foe.pos.z) * ash.cos - (truss.pos.x - foe.pos.x) * ash.sin;
  for (let i = 0; i < 300 && distanceToTruss() > 3; i++) sim.step();
  assert.ok(foe.alive && Math.abs(distanceToTruss()) < 4);
  fire(7);
  sim.runTicks(60);
  const shot = hits.find(e => e.by === pilot.id && e.to === bar(7).id);
  assert.equal(cues.length, 1);
  assert.deepEqual(cues[0].position, { x: shot.point.x, z: shot.point.z });
  assertFlightText(state, toasts, /Attacker launched/);
  const impact = impacts.find(e => [e.a, e.b].includes(truss.id) && [e.a, e.b].includes(foe.id));
  assert.ok(impact?.speed > 100 && impact.tick > shot.tick);
  assert.deepEqual(kills, [{ by: pilot.id, id: foe.id, tick: impact.tick }]);
  assert.equal(load.hull, startHull);
  assert.equal(state.player.tether?.targetId, load.id);
  t.diagnostic('Wasp into truss at ' + impact.speed.toFixed(2) + ', cargo hull ' + load.hull);
});

test('Blackglass Stays · only the nearest shield arcs and the three drums charge independently', async t => {
  const { sim, state, pilot, ships, bar, fire, hits, damage, cues, toasts } = await visit(t, nyx, {
    still: true, from: [-313, -65],
    foes: [[-219, -150], [-138, -122], [-161, 52], [-131, 209]],
  });
  const [near, spare, middle, far] = ships;
  const start = near.shield;
  const recharge = nyx.id + '_trap_2_ready';
  const pulse = i => {
    fire(i);
    sim.runTicks(60);
    assert.ok(hits.some(e => e.by === pilot.id && e.to === bar(i).id));
  };
  // A duplicate delivery on the same tick must not spend a second charge.
  sim.bus.on('projectile:hit', e => {
    if (e.ownerId === pilot.id) sim.registry.get('combat').onHit(e);
  });
  pulse(2);
  assert.deepEqual(damage.map(e => e.targetId), [near.id]);
  assert.ok(near.shield < start && start - near.shield <= 120.01);
  const next = state.story.flags[recharge];
  assert.ok(next > state.simTime + 14 && next <= state.simTime + 16);
  const owner = sim.registry.get('missions');
  owner.deserialize(JSON.parse(JSON.stringify(owner.serialize())));
  pulse(3);
  pulse(4);
  assert.deepEqual(damage.map(e => e.targetId), [near.id, middle.id, far.id]);
  assert.equal(cues.length, 3);
  sim.runTicks(240);
  pulse(2);
  assert.equal(cues.length, 3, 'the spent drum stays cold after restoring its story record');
  assertFlightText(state, toasts, /Drum recharging/);
  assert.equal(state.story.flags[recharge], next);
  assert.ok(!damage.some(e => e.targetId === spare.id));
  sim.runTicks(Math.ceil((next - state.simTime) * 60));
  pulse(2);
  assert.equal(cues.length, 4, 'the original drum can discharge again after sixteen seconds');
  assert.ok(state.story.flags[recharge] > next);
});

test('Cracked Moon · the same shot leaves the sector Dreadnought in place', async t => {
  const { sim, state, pilot, bar, ships: [boss], fire, hits, cues } = await visit(t, ash, {
    still: true, enemy: 'dreadnought_boss',
    foes: [[-330, 8, spec => stampBoss(spec, { kind: 'sector', name: spec.name, mode: 'adventure' })]],
  });
  assert.equal(bossOf(boss).kind, 'sector');
  assert.equal(boss.data.combat.targetId, pilot.id);
  assert.ok(Math.hypot(boss.pos.x - bar(4).pos.x, boss.pos.z - bar(4).pos.z) < ash.trap.radius);
  fire(4);
  sim.runTicks(48);
  assert.ok(hits.some(e => e.by === pilot.id && e.to === bar(4).id));
  assert.equal(cues.length, 0);
  assert.equal(state.story.flags[ash.id + '_trap_4_ready'], undefined);
  assert.equal(readRecentImpulseProvenance(boss, state.tick, 75, true), null);
});

test('Cracked Moon · a vent ignores screened, low, disengaged, surrendered, friendly and named encounter hulls', async t => {
  const { sim, state, pilot, bar, ships, fire, hits, cues, toasts } = await visit(t, ash, {
    still: true,
    foes: [
      [-274, -24, e => { e.data.encounterBoss = true; }],
      [-274, 40, e => { e.data.ai.fsm = 'surrender'; }],
      [-313, 8, e => { e.data.combat.targetId = null; }],
      [-173, -52, e => { e.pos.y = -46; }],
      [-179, 8, e => { e.team = 2; }],
      [-135, 8], // headed for the player, but a friendly ship screens the pulse
    ],
  });
  fire(4);
  sim.runTicks(48);
  assert.ok(hits.some(e => e.by === pilot.id && e.to === bar(4).id));
  assert.equal(cues.length, 0);
  assert.ok(ships[3].pos.y < -25);
  assert.equal(state.story.flags[ash.id + '_trap_4_ready'], undefined);
  assertFlightText(state, toasts, /Lure an attacker/);
  for (const foe of ships) assert.equal(readRecentImpulseProvenance(foe, state.tick, 75, true), null);
  assert.equal(ships.at(-1).data.combat.targetId, pilot.id);
});

test('Cracked Moon · ordinary rock keeps its cover role, a vent pushes two visible pursuers', async t => {
  const { sim, state, pilot, bar, ships, fire, hits, cues, toasts } = await visit(t, ash, {
    still: true, foes: [[-153, -23], [-169, 52]],
  });
  fire(3);
  sim.runTicks(45);
  assert.ok(hits.some(e => e.by === pilot.id && e.to === bar(3).id));
  assert.equal(cues.length, 0, 'ordinary stone absorbs the pulse');
  fire(4);
  sim.runTicks(19);
  assert.equal(cues.length, 1);
  assertFlightText(state, toasts, /Attackers launched/);
  for (const foe of ships) assert.equal(readRecentImpulseProvenance(foe, state.tick, 75, true)?.tag, 'slag_vent');
});

test('Cracked Moon · the Reaver can skip across two ribs, only its first driven strike pays', async t => {
  const { sim, pilot, ships: [foe], bar, fire, damage, impacts } = await visit(t, ash, { enemy: 'reaver_pirate' });
  sim.runTicks(45);
  fire(4);
  sim.runTicks(140);
  const ribs = impacts.filter(e => [e.a, e.b].includes(foe.id) && e.speed > 90);
  assert.deepEqual(ribs.map(e => e.a === foe.id ? e.b : e.a), [bar(2).id, bar(0).id]);
  const paid = damage.filter(e => e.targetId === foe.id);
  assert.equal(paid.length, 1);
  assert.equal(paid[0].attackerId, pilot.id);
  assert.equal(paid[0].tick, ribs[0].tick);
  assert.ok(paid[0].shieldDamage > 90 && foe.shield > 0);
});

test('an authored launch reserves its cast, while normal New Game and Continue can both use the scenery', () => {
  const state = { mode: 'flight', run: { kind: 'adventure' }, story: { flags: {} },
    world: { activeSector: {} }, scenario: { active: { id: scenarioContract.id } } };
  const bus = createBus();
  bindPassageActivity({ state, bus });
  const check = (event, payload, expected) => {
    bus.emit(event, payload);
    bus.flush();
    assert.equal(canFightInPassage(state), expected);
  };
  check('game:started', { scenario: scenarioContract.id }, false);
  check('game:started', { newGamePlus: false }, true);
  check('game:started', { harness: true }, false);
  check('save:loaded', {}, true);
  state.run.kind = 'survival';
  assert.equal(canFightInPassage(state), false);
});
