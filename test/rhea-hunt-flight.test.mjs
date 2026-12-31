import assert from 'node:assert/strict';
import test from 'node:test';
import { flightMouseDownDescriptor, flightMouseUpDescriptor } from '../src/core/inputCapture.js';
import { sectorLocalToGlobalForSector } from '../src/data/sectorCoordinates.js';
import { playerAimLeadSpeed } from '../src/combat/aimAssist.js';
import { TALLYHO } from '../src/data/tallyho.js';
import { aiPorts } from '../src/systems/aiPorts.js';
import { factions } from '../src/systems/factions.js';
import { economy } from '../src/systems/economy.js';
import { createTacticalAISystem, PRODUCTION_ENEMY_MIND_CONFIG } from '../src/systems/tacticalAI.js';
import { tallyho, TALLYHO_HUNT } from '../src/systems/tallyho.js';
import { weapons } from '../src/systems/weapons.js';
import { distance, fly } from './helpers/frontierLandmarkPilot.mjs';

const sid = 'sector_rhea_cinder';
const at = (x, z) => sectorLocalToGlobalForSector({ x, z }, sid);

for (const view of ['overhead', 'racing']) test('Rhea · ' + view + ' · bait the Sker pack inside the rail', async t => {
  // Roll the normal roster from Cinder Claim. Stage the Kestrel off Slag
  // Catch's west end. Only input descriptors move the pilot after that.
  const ai = createTacticalAISystem({ config: { enemyMind: PRODUCTION_ENEMY_MIND_CONFIG } });
  const chase = view === 'racing';
  const f = await fly(t, sid, view, at(chase ? -478 : -613, -1926), chase ? 1.417 : 1.136, 4242,
    chase ? [economy, factions] : [economy], { ai, ports: aiPorts, weapons, board: tallyho, arrival: at(-640, 520) });
  const { state, pilot, sim, step, hold, snap, notes } = f;
  const pack = state.world.activeSector.enemies.map(id => state.entities.get(id))
    .filter(e => e?.data?.ai?.zoneId === 'zone_rhea_ambush');
  assert.ok(pack.length);
  const gate = state.world.activeSector.gates.find(g => g.to === 'sector_sker_haven');
  const body = state.entities.get(gate.id), cash = state.player.credits;
  const [enemy] = pack, rewards = [];
  sim.bus.on('economy:grantCredits', e => rewards.push([e.reason, e.amount]));
  let closest = Infinity, height, shots = 0, called;
  const send = e => sim.registry.get('input').ingestLaneDomEvent(e);
  sim.bus.on('combat:fire', e => { if (e.ownerId === pilot.id || e.sourceId === pilot.id) shots++; });
  hold('KeyX', true);
  for (let i = 0; i < 1260 && pilot.alive && enemy.alive; ++i) {
    if (i === (chase ? 62 : 110)) { hold('KeyX', false); hold('KeyW', true); }
    if (distance(pilot.pos, TALLYHO.post) < 748) {
      hold('KeyW', false);
      hold('KeyX', true);
    }

    const m = distance(pilot.pos, gate.pos);
    if (m < closest) { closest = m; height = pilot.pos.y || 0; }
    const hunt = state.tallyho.hunts.find(h => h.quarryId === enemy.id);
    if (hunt && !called) {
      called = hunt;
      assert.ok(state.world.activeSector.tallyhoRail.calls.some(c => c.id === enemy.id));
      // Inject the aim projection at the actual moving quarry. Simulate
      // mouse fire here, with the marker projection tested separately.
      send(flightMouseDownDescriptor({ button: 0, timeStamp: i * 16 }, null,
        { overFlightCanvas: true, clientX: 820, clientY: 380, cursorWorld: { ...enemy.pos, active: true } }));
    }
    if (called) {
      send({ type: 'pointermove', clientX: 820, clientY: 380, overFlightCanvas: true });
      // With nothing locked a shot goes exactly where the pointer is, so lead a crossing ship as a pilot
      // would. Aimed at its middle, the last bolts all fall behind it.
      const lead = distance(pilot.pos, enemy.pos) / playerAimLeadSpeed(state);
      send({ type: 'cursorProjection', x: enemy.pos.x + enemy.vel.x * lead, y: enemy.pos.y,
        z: enemy.pos.z + enemy.vel.z * lead });
    }
    step();
  }
  send(flightMouseUpDescriptor({ button: 0, timeStamp: state.simTime * 1000 }));
  t.diagnostic(JSON.stringify({ closest, height, shots, rewards, end: snap(enemy), pilot: snap(pilot) }));
  assert.ok(called && shots > 0 && !enemy.alive);
  assert.ok(chase ? closest < body.radius && height < -45 : closest > body.radius + 45);
  assert.ok(notes.some(n => n.includes('White brackets')));
  assert.deepEqual(rewards, [['tallyho_hunt:' + called.id, TALLYHO_HUNT.bountyBaseCr]]);
  assert.equal(state.player.credits - cash, TALLYHO_HUNT.bountyBaseCr);
  if (chase) {
    assert.equal(state.factions.faction_pitborn.lastDelta.reason, 'tallyho_hunt_paid');
    assert.equal(state.factions.faction_pitborn.lastDelta.value, TALLYHO_HUNT.huntRep);
  }
  assert.equal(state.story.flags[TALLYHO.scoreFlag], 1);
  assert.equal(state.world.activeSector.tallyhoRail.calls.length, 0);
  assert.deepEqual(f.impacts, []);
  assert.equal(pilot.hull, pilot.hullMax);
});
