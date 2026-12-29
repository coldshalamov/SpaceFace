import assert from 'node:assert/strict';
import test from 'node:test';
import { createSimulation } from '../src/core/sim.js';
import { physics } from '../src/core/physics.js';
import { flightKeyDownDescriptor, flightKeyUpDescriptor } from '../src/core/inputCapture.js';
import { globalToSectorLocalForSector } from '../src/data/sectorCoordinates.js';
import { SECTORS } from '../src/data/sectors.js';
import { NEW_GAME } from '../src/data/newGameDefaults.js';
import { HOLDFAST } from '../src/data/holdfast.js';
import { holdfastCatchSpeed, holdfastClampSpot, holdfastSpireSpot } from '../src/characters/holdfastRules.js';
import { actions } from '../src/systems/actions.js';
import { asteroidSites } from '../src/systems/asteroidSites.js';
import { autoTargetAssist } from '../src/systems/autoTargetAssist.js';
import { combat } from '../src/systems/combat.js';
import { collisionConsequences } from '../src/systems/collisionConsequences.js';
import { environmentalMachinery } from '../src/systems/environmentalMachinery.js';
import { fields } from '../src/systems/fields.js';
import { flightV3 } from '../src/systems/flightV3.js';
import { holdfast } from '../src/systems/holdfast.js';
import { input } from '../src/systems/input.js';
import { lineProgression } from '../src/systems/lineProgression.js';
import { masslineImpacts } from '../src/systems/masslineImpacts.js';
import { masslineThrow } from '../src/systems/masslineThrow.js';
import { scanner } from '../src/systems/scanner.js';
import { fittingsFromDefaultModules, makeShipEntitySpec } from '../src/systems/ships.js';
import { terrainAnchors } from '../src/systems/terrainAnchors.js';
import { tetherGameplay } from '../src/systems/tetherGameplay.js';
import { world } from '../src/systems/world.js';

const speed = e => Math.hypot(e.vel.x, e.vel.z);
const distance = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

// Enter the actual sector, then stage one starting pose. Only input
// descriptors move the ship from here. Never reposition a spire.
async function fly(t, sectorId, view, start, rot, seed = 4242) {
  const play = [input, autoTargetAssist, actions, flightV3, environmentalMachinery, fields,
    physics, combat, tetherGameplay, masslineThrow, collisionConsequences, masslineImpacts,
    scanner, lineProgression, asteroidSites];
  const sim = createSimulation({ seed, systems: [...play, world, terrainAnchors, holdfast], updateOrder: play });
  const { state, bus, registry } = sim;
  t.after(() => { registry.get('physics')._disableSg02DynamicAuthority(); sim.dispose(); });
  state.mode = 'flight';
  state.run = { kind: 'adventure' };
  state.ui.corridorFirstDocked = true;
  state.world.currentSectorId = sectorId;
  state.world.sectors = Object.fromEntries(SECTORS.map(s => [s.id, s]));
  Object.assign(state.settings.gameplay, { controlScheme: 'pilot', physicsBackend: 'rapier-dynamic',
    steeringView: view, steeringViewChosen: true });
  const local = pos => globalToSectorLocalForSector(pos, sectorId);
  const pilot = sim.spawn(makeShipEntitySpec(NEW_GAME.shipId, {
    isPlayer: true, team: 0, factionId: 'faction_free', player: state.player, pos: start, rot,
    fittings: fittingsFromDefaultModules(NEW_GAME.shipId, NEW_GAME.fittedModules.slice()),
  }));
  state.playerId = pilot.id;
  registry.get('world').enterSector(sectorId);
  bus.flush();
  Object.assign(pilot.pos, start);
  pilot.rot = rot;
  const notes = [], impacts = [];
  bus.on('toast', e => notes.push(e.text));
  bus.on('comms:popup', e => notes.push(e.text));
  bus.on('physics:impact', e => {
    if (e.aId === pilot.id || e.bId === pilot.id) impacts.push([e.aId, e.bId]);
  });
  function step(ticks = 1) {
    for (let i = 0; i < ticks; i++) {
      sim.step();
      if (state.tick % 30 === 0) registry.get('holdfast').update(0.5, state);
    }
  }
  assert.ok(await registry.get('physics').prepareBackend(state, { reset: true }));
  step(12);
  const send = event => registry.get('input').ingestLaneDomEvent(event);
  const down = new Set();
  function hold(code, on) {
    if (down.has(code) === on) return;
    if (on) down.add(code); else down.delete(code);
    send(on ? flightKeyDownDescriptor(state, { code }) : flightKeyUpDescriptor({ code }));
  }
  function tap(code, target = pilot) {
    const point = { ...target.pos, active: true, screenX: 854, screenY: 380 };
    send({ type: 'pointermove', clientX: 854, clientY: 380 });
    send({ type: 'cursorProjection', ...target.pos, tetherPointer: point });
    step();
    send(flightKeyDownDescriptor(state, { code }, () => point));
    step();
    send(flightKeyUpDescriptor({ code }));
    step();
  }
  function snap(e) {
    const { x, z } = local(e.pos);
    return [x, z, e.pos.y || 0, speed(e)].map(Math.round);
  }
  const find = predicate => state.entityList.find(e => e.alive && predicate(e.data || {}));
  return { state, pilot, sim, step, hold, tap, local, snap, find, impacts, notes };
}

for (const view of ['overhead', 'racing']) {
  test('Haumea · ' + view + ' · tow, cut and seat four spires, then rope the weighed fragment', async t => {
    const stock = holdfastSpireSpot(0);
    const f = await fly(t, HOLDFAST.sectorId, view, { x: stock.x, z: stock.z + 100 }, -Math.PI / 2);
    const { state, pilot, step, hold, tap, snap, find, impacts, notes } = f;
    const drops = [];
    function face(yaw) {
      hold('KeyX', true);
      for (let i = 0; i < 175; i++) {
        const diff = yaw - pilot.rot;
        const turn = Math.atan2(Math.sin(diff), Math.cos(diff));
        if (Math.abs(turn) < .025) break;
        hold('KeyA', turn < 0);
        hold('KeyD', turn > 0);
        step();
        if (Math.abs(turn) < .25) {
          hold('KeyA', false);
          hold('KeyD', false);
          step(11);
        }
      }
      hold('KeyA', false);
      hold('KeyD', false);
      step(15);
    }
    for (let index = 0; index < 4; index++) {
      const pad = holdfastClampSpot(index);
      const yaw = index % 2 ? -Math.PI / 2 : Math.PI / 2;
      const spire = find(d => d.holdfastSpireIndex === index);
      if (index) {
        // Slide along the bank with the next load in front.
        hold('KeyX', false);
        const direction = Math.sin(-yaw);
        for (let i = 0; i < 300; i++) {
          const dx = pad.x - pilot.pos.x;
          const correction = (Math.max(-75, Math.min(75, 2.2 * dx)) - pilot.vel.x) * direction;
          hold('Period', correction < -4);
          hold('Comma', correction > 4);
          step();
          if (Math.abs(dx) < 4) break;
        }
        hold('Period', false);
        hold('Comma', false);
        hold('KeyX', true);
        step(30);
        hold('KeyX', false);
      }
      face(Math.atan2(spire.pos.z - pilot.pos.z, spire.pos.x - pilot.pos.x));
      assert.equal(spire.mass, 90);
      tap('KeyF', spire);
      assert.equal(state.player.tether?.targetId, spire.id);
      face(yaw);
      hold('KeyX', false);
      hold('KeyW', true);
      for (let i = 0; i < 400; i++) {
        step();
        if (distance(spire.pos, pad) < (index % 2 ? 78 : 59)) break;
      }
      drops.push({ pilot: snap(pilot), spire: snap(spire), tick: state.tick });
      assert.ok(speed(spire) > HOLDFAST.seatSpeed, 'an unbraked throw would miss');
      assert.ok(distance(spire.pos, pad) > HOLDFAST.seatRadius);
      assert.ok(holdfastCatchSpeed(spire, pad) > 0, JSON.stringify(drops));
      if (view === 'racing') assert.ok(pilot.pos.y < -55);
      hold('KeyW', false);
      tap('KeyF', spire);
      hold('KeyX', true);
      step(154);
      assert.equal(spire.data.holdfastClamp, index, JSON.stringify(drops));
      assert.ok(distance(spire.pos, pad) < HOLDFAST.seatRadius && speed(spire) < 1);
    }
    const fragment = find(d => d.holdfastFragment);
    assert.equal(state.story.flags[HOLDFAST.heldFlag], true);
    assert.equal(state.story.flags[HOLDFAST.waitingFlag], true);
    assert.equal(state.lineProgression.trialClassSteps, 0);
    assert.ok(notes.includes(HOLDFAST.heldLine));
    face(Math.atan2(fragment.pos.z - pilot.pos.z, fragment.pos.x - pilot.pos.x));
    tap('KeyF', fragment);
    assert.equal(state.player.tether?.targetId, fragment.id);
    assert.ok(fragment.data.trialConsumed);
    assert.equal(state.lineProgression.trialClassSteps, 1);
    assert.equal(state.story.flags[HOLDFAST.waitingFlag], undefined);
    assert.deepEqual(impacts, []);
  });
}
