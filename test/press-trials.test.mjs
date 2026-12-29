import test from 'node:test';
import assert from 'node:assert/strict';
import { createSimulation, SIM_DT } from '../src/core/sim.js';
import { createBus } from '../src/core/eventBus.js';
import { physics } from '../src/core/physics.js';
import { flightKeyDownDescriptor, flightKeyUpDescriptor } from '../src/core/inputCapture.js';
import { world } from '../src/systems/world.js';
import { input } from '../src/systems/input.js';
import { tetherGameplay } from '../src/systems/tetherGameplay.js';
import { flightV3 } from '../src/systems/flightV3.js';
import { combat } from '../src/systems/combat.js';
import { fields } from '../src/systems/fields.js';
import { environmentalMachinery } from '../src/systems/environmentalMachinery.js';
import { terrainAnchors } from '../src/systems/terrainAnchors.js';
import { scanner } from '../src/systems/scanner.js';
import { salvageActions } from '../src/systems/salvageActions.js';
import { mining } from '../src/systems/mining.js';
import { cargo as cargoSystem } from '../src/systems/cargo.js';
import { masslineThrow } from '../src/systems/masslineThrow.js';
import { collisionConsequences } from '../src/systems/collisionConsequences.js';
import { masslineImpacts } from '../src/systems/masslineImpacts.js';
import { NEW_GAME } from '../src/data/newGameDefaults.js';
import { makeShipEntitySpec, fittingsFromDefaultModules } from '../src/systems/ships.js';
import { PRESS_TRIALS } from '../src/data/pressTrials.js';
import { PASSAGE_BY_SECTOR } from '../src/data/flightPassages.js';
import { VAULT_BY_SECTOR } from '../src/data/wreckVaults.js';
import { getDressingRow } from '../src/world/dressingTable.js';
import { worldLoadRecovery } from '../src/data/worldOneOffs.js';
import { killMachinePhase } from '../src/data/environmentalMachinery.js';

const SYSTEMS = [input, physics, world, fields, environmentalMachinery, terrainAnchors,
  scanner, flightV3, tetherGameplay, combat, masslineThrow, collisionConsequences, masslineImpacts,
  mining, salvageActions, cargoSystem];
const { sector_sker_haven: sker, sector_veil_nebula: veil } = PRESS_TRIALS;

function local(site, pos) {
  const x = pos.x - site.machine.globalPos.x, z = pos.z - site.machine.globalPos.z;
  return { x: x * site.cos + z * site.sin, z: z * site.cos - x * site.sin };
}

async function visit(t, site, x, z, { saved, heading = Math.PI / 2, chase = false, at = 0 } = {}) {
  const bus = createBus();
  const sim = createSimulation({ seed: 47, bus, systems: SYSTEMS });
  let closed = false;
  const dispose = () => {
    if (closed) return;
    closed = true;
    sim.registry.get('physics')._disableSg02DynamicAuthority();
    sim.dispose();
  };
  t.after(dispose);
  const { state } = sim;
  state.simTime = at;
  state.mode = 'flight';
  state.ui.screenStack = [];
  state.player.cargo.capVolume = NEW_GAME.cargoCapacity;
  if (chase) state.settings.gameplay.steeringView = 'racing';
  state.settings.gameplay.physicsBackend = 'rapier-dynamic';
  assert.ok(await sim.registry.get('physics').prepareBackend(state));
  const player = sim.spawn(makeShipEntitySpec('ship_kestrel', {
    isPlayer: true, player: state.player, team: 0, pos: { x: 0, z: 0 },
    fittings: fittingsFromDefaultModules(NEW_GAME.shipId, NEW_GAME.fittedModules.slice()),
  }));
  state.playerId = player.id;
  const space = sim.registry.get('world');
  if (saved) space.deserialize(JSON.parse(JSON.stringify(saved)));
  space.enterSector(site.sectorId, { restoreDurableRecords: Boolean(saved) });
  const center = site.machine.globalPos;
  space.relocatePlayerInSector({
    x: center.x + site.cos * x - site.sin * z, z: center.z + site.sin * x + site.cos * z,
    heading: site.rot + heading,
  }, { reason: 'press-apron' });
  const send = event => sim.registry.get('input').ingestLaneDomEvent(event);
  const step = (n = 1) => { for (let i = 0; i < n; i++) sim.step(SIM_DT); };
  const down = (code, pt) => send(flightKeyDownDescriptor(state, { code }, () => pt));
  const up = code => send(flightKeyUpDescriptor({ code }));
  const tap = (code, pt) => { down(code, pt); step(); up(code); step(); };
  const latch = body => {
    const point = {
      ...body.pos, active: true,
      screenX: 640 + 2 * (body.pos.x - player.pos.x),
      screenY: 360 + 2 * (body.pos.z - player.pos.z),
    };
    send({ type: 'pointermove', clientX: point.screenX, clientY: point.screenY, overFlightCanvas: true });
    send({ type: 'cursorProjection', ...body.pos, tetherPointer: point });
    step();
    tap('KeyF', point);
    assert.equal(state.player.tether.active, true);
    assert.equal(state.player.tether.targetId, body.id);
  };
  const hints = [], contacts = [];
  bus.on('toast', e => { if (e.text?.includes(site.name)) hints.push(e.text); });
  bus.on('physics:impact', e => contacts.push({ ...e }));
  send({ type: 'viewport', width: 1280, height: 720 });
  step(32);
  const cargo = () => state.entityList.filter(e => e.alive && e.data?.oneOffId === site.id + '_load');
  const bars = state.world.activeSector.dressing.filter(d => d.pressTrial === site.id)
    .map(ref => getDressingRow(state, ref.id));
  return { sim, space, state, player, bus, step, down, up, tap, latch, hints, contacts, bars, cargo, dispose };
}

function drawThroughCages(run, body) {
  const { latch, down, state, step, up, contacts, hints } = run;
  latch(body);
  down('BracketLeft');
  down('KeyW');
  step(10);
  assert.equal(state.story.flags.press_sker_cs, undefined, 'the ship alone is already beyond the gate');
  for (let i = 0; i < 200 && !state.story.flags.press_sker_cs; i++) step();
  up('BracketLeft');
  up('KeyW');
  const q = local(sker, body.pos);
  assert.ok(q.z >= sker.gate.z && Math.abs(q.x) <= sker.gate.halfWidth);
  assert.ok(state.story.flags.press_sker_cs > 0 && state.story.flags.press_sker_cs < 400);
  assert.ok(hints.at(-1).includes('Pulled clear'));
  assert.equal(state.player.tether.targetId, body.id);
  assert.deepEqual(contacts.filter(e => e.playerInvolved || e.aId === body.id || e.bId === body.id), []);
}

test('an approach scan gives a bearing outside the apron without emptying the rack', async t => {
  const { hints, tap, cargo } = await visit(t, sker, 0, 480);
  assert.deepEqual(hints, []);
  tap('KeyC');
  assert.match(hints[0], /S 480 m .*east truss/);
  assert.equal(cargo().length, 0);
});

test('a shutdown cancels a pending release before the next calm', async t => {
  const { sim, state, tap, step, hints, cargo } = await visit(t, sker, 0, 232, { at: 10 });
  tap('KeyC');
  assert.ok(hints.at(-1).includes('next calm'));
  assert.ok(sim.registry.get('environmentalMachinery').shutdownKillMachine(sker.machine.id, 'player_shutdown'));
  step(72);
  assert.equal(killMachinePhase(sker.machine, state.simTime).phase, 'calm');
  assert.equal(cargo().length, 0);
  assert.equal(state.story.flags.press_sker_cs, undefined);
});

test('Sker waits out the bite, then a Kestrel pulls a real 36 t plate between the cages', async t => {
  const run = await visit(t, sker, 0, 232, { at: 10 });
  const { hints, cargo, tap, state, step, bars } = run;
  assert.equal(bars.length, 5);
  assert.ok(hints[0].includes('C release'));
  assert.equal(killMachinePhase(sker.machine, state.simTime).phase, 'surge');
  tap('KeyC');
  assert.equal(cargo().length, 0);
  step(72);
  assert.equal(hints.filter(h => h.includes('next calm')).length, 1);
  assert.equal(killMachinePhase(sker.machine, state.simTime).phase, 'calm');
  assert.equal(cargo().length, 1);
  const [body] = cargo();
  assert.equal(body.mass, 36);
  assert.ok(hints.at(-1).includes('F line'));
  assert.equal(state.story.flags.press_sker_cs, undefined);
  drawThroughCages(run, body);
});

async function shoot(t, at, cut) {
  const run = await visit(t, veil, 25, 115, { at });
  const { state, step, down, up, tap, latch, hints, cargo, contacts } = run;
  assert.equal(cargo().length, 0);
  tap('KeyC');
  assert.ok(hints.at(-1).includes('NE of the plate'));
  const [body] = cargo();
  assert.equal(body.mass, 26);
  const plate = state.entityList.find(e => e.data?.killMachineAnvilId === veil.machine.anvil.id);
  const hit = () => contacts.find(e => (e.aId === body.id && e.bId === plate.id)
    || (e.bId === body.id && e.aId === plate.id));
  latch(body);
  down('KeyW');
  down('BracketLeft');
  for (let i = 0; i < 90 && local(veil, body.pos).z < -75; i++) step();
  assert.equal(hit(), undefined);
  up('BracketLeft');
  if (cut) {
    tap('KeyF');
    assert.equal(state.player.tether.active, false);
  }
  assert.equal(state.story.flags.press_veil_speed, undefined);
  for (let i = 0; i < 70 && !hit(); i++) step();
  up('KeyW');
  assert.ok(hit()?.preSolveClosingSpeed > 30);
  const speed = Math.round(hit().preSolveClosingSpeed);
  assert.deepEqual(contacts.filter(e => e.playerInvolved), []);
  assert.equal(state.story.flags.press_veil_speed, cut ? speed : undefined);
  if (cut) assert.ok(hints.at(-1).includes(speed + ' m/s'));
  run.dispose();
  return speed;
}

test('Veil rewards a cut before impact, with extra closing speed from a timed surge', async t => {
  await shoot(t, 0, false);
  const calm = await shoot(t, 0, true);
  const surge = await shoot(t, 160 / 60, true);
  assert.ok(surge > calm + 20, 'the well supplies the extra acceleration');
  t.diagnostic('Plate impacts in calm / surge = ' + calm + ' / ' + surge + ' m/s');
});

for (const site of [sker, veil]) {
  test(site.name + ' has a solid flank at level and an open Chase dive from the same start', async t => {
    const [, u, v] = site.bars.find(b => b[5]);
    for (const other of [PASSAGE_BY_SECTOR[site.sectorId], VAULT_BY_SECTOR[site.sectorId]]) {
      assert.ok(Math.hypot(other.center[0] - site.center[0], other.center[1] - site.center[1]) > 2000);
    }
    for (const chase of [false, true]) {
      const run = await visit(t, site, u - 310, v, { heading: 0, chase });
      const { bars, player, contacts, down, step, cargo } = run;
      const beam = bars.find(b => b.data.passageKeel);
      assert.ok(beam?.collides);
      down('KeyW');
      if (chase) down('ShiftLeft');
      let dipped = false;
      for (let i = 0; i < 340; i++) {
        step();
        const q = local(site, player.pos);
        if (Math.abs(q.x - u) < 10 && player.pos.y < -35) dipped = true;
        if (q.x > u + 65 || contacts.some(e => e.playerInvolved)) break;
      }
      const first = contacts.find(e => e.playerInvolved);
      if (chase) {
        assert.ok(dipped && local(site, player.pos).x > u + 60);
        assert.equal(first, undefined);
      } else {
        assert.ok(first && [first.aId, first.bId].includes(beam.id));
      }
      assert.equal(cargo().length, 0, 'a flyby never releases salvage');
      run.dispose();
    }
  });

  test(site.name + ' keeps one manifest through interrupted recovery and a spent rack on return', async t => {
    const z = site === sker ? 245 : -214;
    const run = await visit(t, site, 0, z);
    run.tap('KeyC');
    const [body] = run.cargo();
    const id = body.data.worldRecordId;
    const pos = { ...body.pos };
    assert.equal(body.data.towLift, true);
    assert.deepEqual(worldLoadRecovery(body), site.recovery);
    const tool = { dps: 18, range: 180, directToCargo: false };
    run.state.player.targetId = body.id;
    run.sim.registry.get('mining')._runPlayerBeam(run.player, tool, 3, run.state);
    assert.equal(body.data.salvageTimeLeft, 3);
    const saved = run.space.serialize();
    run.dispose();

    const back = await visit(t, site, 0, z, { saved });
    back.tap('KeyC');
    assert.equal(back.cargo().length, 1);
    const [restored] = back.cargo();
    assert.equal(restored.data.worldRecordId, id);
    assert.equal(restored.data.towLift, true);
    assert.ok(restored.collides);
    assert.equal(restored.mass, site.load[3]);
    assert.ok(Math.hypot(restored.pos.x - pos.x, restored.pos.z - pos.z) < 1);
    const beam = back.sim.registry.get('mining');
    back.state.player.targetId = restored.id;
    beam._runPlayerBeam(back.player, tool, 6, back.state);
    const loot = back.state.entityList.filter(e => e.alive && e.data?.worldLoadSource?.recordId === id);
    assert.equal(loot.length, 1);
    const { commodityId, amount } = site.recovery;
    assert.equal(loot[0].data.commodityId, commodityId);
    assert.equal(beam._collectPickupViaEvent(loot[0], back.player).accepted, amount);
    assert.equal(back.state.player.cargo.items[commodityId], amount);
    const spent = back.space.serialize();
    assert.equal(spent.records.byId[id].alive, false);
    back.dispose();

    const revisit = await visit(t, site, 0, z, { saved: spent });
    revisit.tap('KeyC');
    assert.equal(revisit.cargo().length, 0);
    assert.ok(revisit.hints.at(-1).includes('another loose wreck'));
    if (site === sker) {
      // Bring a different loose hull to the now empty intake. The run
      // remains playable without replacing any of the original contents.
      const replacement = revisit.sim.spawn({ type: 'wreck', pos, radius: 12, mass: 42, hull: 1000,
        collides: true, physicsBody: { radius: 12, mass: 42 }, data: { masslineTetherable: true } });
      revisit.step(2);
      drawThroughCages(revisit, replacement);
      assert.equal(worldLoadRecovery(replacement), null);
    }
  });
}
