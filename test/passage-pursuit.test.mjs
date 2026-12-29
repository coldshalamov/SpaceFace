import test from 'node:test';
import assert from 'node:assert/strict';
import { createSimulation } from '../src/core/sim.js';
import { physics } from '../src/core/physics.js';
import { serializeCombatState } from '../src/combat/persistence.js';
import { npcCableAdmits } from '../src/render/combat/npcCableFx.js';
import { admitReceipt } from '../src/ui/hudAttention.js';
import { flightKeyDownDescriptor, flightKeyUpDescriptor } from '../src/core/inputCapture.js';
import { PASSAGE_BY_SECTOR, passagePoint } from '../src/data/flightPassages.js';
import { FIRST_TRADE_CONTRACT_SOURCE } from '../src/data/economyContractTemplates.js';
import { NEW_GAME } from '../src/data/newGameDefaults.js';
import { sectorLocalToGlobalForSector } from '../src/data/sectorCoordinates.js';
import { SECTORS } from '../src/data/sectors.js';
import { VAULT_BY_SECTOR } from '../src/data/wreckVaults.js';
import { actions } from '../src/systems/actions.js';
import { aiPorts } from '../src/systems/aiPorts.js';
import { combat } from '../src/systems/combat.js';
import { encounterDirector } from '../src/systems/encounterDirector.js';
import { flightV3 } from '../src/systems/flightV3.js';
import { input } from '../src/systems/input.js';
import { missions } from '../src/systems/missions.js';
import { scanner } from '../src/systems/scanner.js';
import { makeShipEntitySpec, fittingsFromDefaultModules } from '../src/systems/ships.js';
import { spawnBudget } from '../src/systems/spawnBudget.js';
import { createTacticalAISystem } from '../src/systems/tacticalAI.js';
import { tetherGameplay } from '../src/systems/tetherGameplay.js';
import { weapons } from '../src/systems/weapons.js';
import { world } from '../src/systems/world.js';
import { passageLoadRead } from '../src/ui/passageLoadGuidance.js';
import { materializePassage } from '../src/world/flightPassageLayout.js';

const kepler = PASSAGE_BY_SECTOR.sector_kepler_scar;
const nyx = PASSAGE_BY_SECTOR.sector_nyx_march;
const sker = VAULT_BY_SECTOR.sector_sker_haven;

async function visit(t, site, atAisle = false) {
  const flight = [input, scanner, createTacticalAISystem(), aiPorts, actions, flightV3, physics,
    combat, tetherGameplay, weapons, encounterDirector];
  const sim = createSimulation({ seed: 4242, systems: [...flight, spawnBudget, world, missions],
    updateOrder: flight });
  const { registry, state, bus } = sim;
  t.after(() => { registry.get('physics')._disableSg02DynamicAuthority(); sim.dispose(); });
  state.mode = 'flight';
  state.settings.gameplay.controlScheme = 'pilot';
  state.settings.gameplay.physicsBackend = 'rapier-dynamic';
  state.world.currentSectorId = site.sectorId;
  state.world.sectors = Object.fromEntries(SECTORS.map(s => [s.id, s]));
  const owner = registry.get('world');
  const active = state.world.activeSector = owner._emptySectorBag();
  const [, x, z] = site.load;
  const near = atAisle ? passagePoint(site, 26, -8) : passagePoint(site, x - 30, z);
  const pilot = sim.spawn(makeShipEntitySpec(NEW_GAME.shipId, {
    isPlayer: true, team: 0, player: state.player, factionId: 'faction_free',
    pos: sectorLocalToGlobalForSector(near, site.sectorId),
    rot: site.rot + (atAisle ? -Math.PI/2 : site === kepler ? 1.5 : site === nyx ? Math.PI : -2),
    fittings: fittingsFromDefaultModules(NEW_GAME.shipId, NEW_GAME.fittedModules.slice()),
  }));
  state.playerId = pilot.id;
  materializePassage(owner, state.world.sectors[site.sectorId], active);
  bus.emit('sector:enter', { sectorId: site.sectorId });
  bus.flush();
  const load = state.entityList.find(e => e.data?.oneOffId === site.id + '_load');
  assert.ok(load);
  // A pilot can also call for trouble after bringing Lot 31 out of its
  // blind pocket. Stage that location before the first native physics step.
  if (atAisle) Object.assign(load.pos, sectorLocalToGlobalForSector(passagePoint(site, -12, -8), site.sectorId));
  assert.equal(await registry.get('physics').prepareBackend(state, {}), true);
  const toasts = [], pulses = [], threats = [], shots = [];
  bus.on('toast', e => toasts.push(e.text));
  bus.on('scan:pulse', e => pulses.push(e));
  bus.on('ai:telegraph', e => threats.push({ id: e.entityId, tick: state.tick }));
  bus.on('combat:fire', e => shots.push({ id: e.ownerId, tick: state.tick }));
  const send = e => registry.get('input').ingestLaneDomEvent(e);
  const tap = code => {
    const point = { ...load.pos, active: true, screenX: 960, screenY: 320 };
    send({ type: 'pointermove', clientX: 960, clientY: 320 });
    send({ type: 'cursorProjection', ...load.pos, tetherPointer: point });
    sim.step();
    send(flightKeyDownDescriptor(state, { code }, () => point));
    sim.step();
    send(flightKeyUpDescriptor({ code }));
    sim.step();
  };
  const raiders = () => state.entityList.filter(e => e.alive && e.data?.lootTableId === 'corsair_raider');
  return { sim, state, pilot, load, tap, send, toasts, pulses, threats, shots, raiders };
}

for (const site of [kepler, nyx, sker]) test(site.name + ' offers a quiet tow or one deliberate pirate reply', async t => {
  const { sim, state, pilot, load, tap, send, toasts, pulses, threats, shots, raiders } = await visit(t, site);
  tap('KeyC');
  assert.equal(pulses.length, 1);
  assert.equal(load.data.scanned, true);
  assert.match(passageLoadRead(state, load).note, /C again while towing calls a Corsair/);
  tap('KeyF');
  assert.equal(state.player.tether?.targetId, load.id);
  assert.ok(toasts.some(s => s.includes('Quiet tow')), JSON.stringify(toasts));
  sim.runTicks(480);
  assert.equal(raiders().length, 0);
  assert.equal(state.player.tether?.targetId, load.id);
  const budget = sim.helpers.spawnBudget;
  const pressure = state.encounterDirector.pressure.combat, before = budget.current();
  tap('KeyC');
  assert.equal(pulses.length, 2);
  assert.equal(raiders().length, 1, JSON.stringify(toasts));
  const [pirate] = raiders();
  assert.equal(budget.current(), before + 1);
  assert.ok(Math.abs(state.encounterDirector.pressure.combat - pressure + 6) < 0.01);
  assert.equal(pirate.data.combat.targetId, pilot.id);
  assert.ok(threats.some(e => e.id === pirate.id));
  assert.equal(budget.ownerForEntity(pirate.id), site.id + '_broadcast');
  assert.ok(toasts.some(s => s.includes('Signal answered')));
  assert.doesNotMatch(passageLoadRead(state, load).note, /Corsair/);
  const saved = JSON.parse(JSON.stringify(sim.registry.get('missions').serialize()));
  assert.equal(saved.story.flags[site.id + '_broadcast'], true);
  const warning = threats.find(e => e.id === pirate.id);
  const distance = () => Math.hypot(pirate.pos.x - pilot.pos.x, pirate.pos.z - pilot.pos.z);
  const start = distance();
  sim.runTicks(170);
  assert.ok(!shots.some(e => e.id === pirate.id), 'the warning owns its response window');
  assert.ok(distance() < start - 40, 'the pirate closes on the tow');
  tap('KeyF');
  assert.ok(!state.player.tether?.active);
  const origin = { ...pilot.pos };
  send(flightKeyDownDescriptor(state, { code: 'KeyW' }));
  if (site === sker) {
    // Leave the innermost stack, then turn left across the gap in both screens.
    sim.runTicks(36);
    send(flightKeyDownDescriptor(state, { code: 'KeyA' }));
    sim.runTicks(26);
    send(flightKeyUpDescriptor({ code: 'KeyA' }));
    sim.runTicks(46);
  } else sim.runTicks(108);
  send(flightKeyUpDescriptor({ code: 'KeyW' }));
  sim.runTicks(220);
  assert.ok(Math.hypot(pilot.pos.x - origin.x, pilot.pos.z - origin.z) > 60, 'a piloted path out of cover');
  const salvo = shots.filter(e => e.id === pirate.id);
  assert.ok(salvo.length > 0 && salvo[0].tick >= warning.tick + 180, 'a real incoming shot after three seconds');
  tap('KeyC');
  assert.equal(raiders().length, 1);
  assert.equal(budget.current(), before + 1);
  sim.helpers.removeEntity(pirate.id, { immediate: true });
  sim.bus.flush();
  assert.equal(budget.current(), before, 'the slot returns on retirement');
  t.diagnostic(site.name + ' · ' + salvo.length + ' Corsair shots');
});

for (const dive of [true, false]) test('Lot 31 · ' + (dive ? 'dive with the prize' : 'leave it on the enemy cable'), async t => {
  const { sim, state, pilot, load, tap, send, toasts, shots, raiders } = await visit(t, sker, true);
  const lines = sim.registry.get('combat').kernel.attachments;
  tap('KeyC');
  tap('KeyF');
  sim.runTicks(480);
  const mine = state.player.tether.attachmentId;
  assert.equal(lines.get(mine)?.targetId, load.id);
  tap('KeyC');
  const [pirate] = raiders();
  assert.ok(pirate);
  const reply = () => lines.listForEntity(load.id).find(a => a.ownerId === pirate.id);
  sim.runTicks(165);
  assert.equal(reply(), undefined);
  for (let i = 0; i < 70 && !reply(); i++) sim.step();
  const theirs = reply();
  assert.ok(theirs && npcCableAdmits(theirs, pilot.id), toasts.join(' / '));
  assert.equal(theirs.controlMode, 'bonded_lot');
  assert.equal(lines.get(mine).state, 'active');
  assert.ok(toasts.includes('Corsair hooked cargo'));
  assert.ok(admitReceipt({ state, text:'Corsair hooked cargo', kind:'stunt', channel:'stunt', combat:true }).admit);
  const distance = theirs.restLength;
  let taut = 0;
  for (let i = 0; i < 42; i++) {
    sim.step();
    if (theirs.lastTension > 0) taut++;
  }
  assert.ok(theirs.restLength < distance && taut > 0, 'the Corsair physically reels against the player');
  assert.equal(shots.some(e => e.id === pirate.id), false);
  const saved = serializeCombatState(state);
  assert.equal(saved.attachments.byId[theirs.id], undefined);
  assert.equal(theirs.state, 'active');
  if (dive) {
    Object.assign(state.settings.gameplay, { steeringView:'racing', steeringViewChosen:true });
    send(flightKeyDownDescriptor(state, { code:'KeyW' }));
    for (let i = 0; i < 155 && reply(); i++) sim.step();
    send(flightKeyUpDescriptor({ code:'KeyW' }));
    assert.ok(load.pos.y <= -31, load.pos.y);
    assert.equal(state.player.tether.attachmentId, mine);
    assert.ok(toasts.includes('Freight slipped free'));
  } else {
    tap('KeyF');
    assert.ok(!state.player.tether.active);
    assert.equal(reply(), theirs);
    sim.runTicks(365);
  }
  assert.equal(reply(), undefined);
  assert.ok(!load.data._salvaged);
  assert.equal(load.data.salvagePool.cmdty_stolen_goods, 4);
});

test('an unscanned tow needs a warning, and releasing before the next pulse stays quiet', async t => {
  const { sim, state, load, tap, toasts, pulses, raiders } = await visit(t, kepler);
  tap('KeyF');
  assert.equal(state.player.tether.targetId, load.id);
  assert.ok(!toasts.some(s => s.includes('Corsair')));
  tap('KeyC');
  assert.equal(pulses.length, 1);
  assert.ok(toasts.some(s => s.includes('Quiet tow')));
  sim.bus.emit('scan:pulse', { ...pulses[0] });
  sim.bus.flush();
  tap('KeyF');
  sim.runTicks(480);
  tap('KeyC');
  assert.deepEqual(pulses.map(p => p.seq), [1, 1, 2], 'one duplicate event, only two actual pulses');
  assert.equal(raiders().length, 0);
});

test('a scanner job in Ward Nine never advertises or launches an outlaw pursuit', async t => {
  const { sim, state, load, tap, pulses, raiders, toasts } = await visit(t, VAULT_BY_SECTOR.sector_io_reach);
  tap('KeyC');
  tap('KeyF');
  assert.equal(state.player.tether.targetId, load.id);
  sim.runTicks(480);
  tap('KeyC');
  assert.equal(pulses.length, 2);
  assert.doesNotMatch(passageLoadRead(state, load).note, /Corsair/);
  assert.ok(!toasts.some(s => s.includes('Corsair')));
  assert.equal(raiders().length, 0);
});

for (const guard of ['first haul', 'full roster', 'active fight', 'restored reply']) {
  test('a real reply respects ' + guard, async t => {
    const { sim, state, load, tap, pulses, raiders } = await visit(t, nyx);
    const key = nyx.id + '_broadcast';
    if (guard === 'restored reply') {
      const owner = sim.registry.get('missions');
      const save = JSON.parse(JSON.stringify(owner.serialize()));
      save.story.flags[key] = true;
      owner.deserialize(save);
    }
    tap('KeyC');
    tap('KeyF');
    assert.equal(state.player.tether.targetId, load.id);
    sim.runTicks(480);
    const budget = sim.helpers.spawnBudget, dir = state.encounterDirector;
    if (guard === 'full roster') budget.request(budget.available(), 'busy');
    if (guard === 'first haul') state.missions.active = [{ source: FIRST_TRADE_CONTRACT_SOURCE }];
    if (guard === 'active fight') dir.live.duel = { deck: 'combat', tier: 'minor', phase: 'conflict' };
    const pressure = dir.pressure.combat, slots = budget.current();
    tap('KeyC');
    assert.equal(pulses.length, 2);
    assert.equal(raiders().length, 0);
    assert.equal(dir.pressure.combat, pressure);
    assert.equal(budget.current(), slots);
    assert.equal(!!state.story.flags[key], guard === 'restored reply');
  });
}
