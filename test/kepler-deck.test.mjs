import assert from 'node:assert/strict';
import test from 'node:test';
import { consumePhysicsCommand } from '../src/core/physicsAuthority.js';
import { KEPLER_DECK as deck, keplerWireZ } from '../src/data/keplerDeck.js';
import { leaveKeplerDeck, updateKeplerDeck } from '../src/systems/keplerDeck.js';

function lane(index = 1, y = 0) {
  const bag = { pois: [{ id: 77, poiId: deck.poiId, pos: { ...deck.start } }] };
  const p = {
    id: 1, type: 'player', alive: true, mass: 20, occupantGeneration: 7, rot: Math.PI,
    pos: { x: deck.start.x + deck.wires[index] + 2, z: deck.start.z + deck.offset, y },
    vel: { x: -190, z: 0 },
  };
  const s = {
    playerId: p.id, player: {}, mode: 'flight', run: { kind: 'adventure' },
    input: { brake: true }, entities: new Map([[p.id, p]]), entityList: [p], missions: { active: [] },
    settings: { controls: { bindings: { brake: ['KeyJ'], forward: ['KeyL'] } } },
    world: { currentSectorId: deck.sectorId, activeSector: bag, sectorContents: { [deck.sectorId]: bag } },
    tick: 0, simTime: 1,
  };
  const notes = [], host = { bus: { emit(kind, e) {
    assert.ok(kind === 'toast' || kind === 'audio:cue', kind);
    if (kind === 'toast') notes.push(e.text);
  } } };
  function tick(dt = 1 / 60) {
    s.tick++;
    s.simTime += dt;
    updateKeplerDeck(host, s, dt);
    return consumePhysicsCommand(p)?.impulses[0];
  }
  return { s, p, bag, host, tick, notes };
}

test('Kepler · all three moving mouths accept either direction and queue one stronger low brake', () => {
  for (let i = 0; i < 3; i++) for (const sign of [-1, 1]) {
    const brake = y => {
      const f = lane(i, y), { tick, p, s, bag } = f;
      p.vel.x = sign * 190;
      p.pos.x = deck.start.x + deck.wires[i];
      p.pos.z = deck.start.z + keplerWireZ(i, s.simTime) + 40;
      assert.equal(tick(), undefined);
      p.pos.x += sign * 3;
      const v = tick();
      assert.equal(bag.keplerWire.index, i);
      assert.equal(p.vel.x, sign * 190, 'physics owns integration');
      assert.ok(v.x * sign < 0 && v.z === 0);
      s.input.brake = false;
      assert.equal(tick(), undefined);
      assert.equal(bag.keplerWire, undefined);
      return Math.abs(v.x);
    };
    assert.ok(brake(-50) > brake(0));
  }
});

test('Kepler · swept wire needs an uninterrupted flight, a deliberate brake and a live landmark', () => {
  for (const change of [
    ({ s }) => { s.input.brake = false; }, ({ s }) => { s.input.boost = true; },
    ({ s }) => { s.nav = { autopilot: { active: true } }; },
    ({ s }) => { s.player.tether = { active: true }; },
    ({ s }) => { s.jump = { state: 'CHARGING' }; },
    ({ s }) => { s.ui = { docked: true }; }, ({ s }) => { s.run.kind = 'swarm'; },
    ({ s }) => { s.missions.active.push({ status: 'active', type: 'race', params: {} }); },
    ({ s }) => { s.world.currentSectorId = 'sector_helios'; }, ({ s }) => { s.tick++; },
    ({ s, bag }) => { s.world.activeSector = { ...bag, id: deck.sectorId }; },
    ({ bag }) => { bag.pois[0].pos.x++; }, ({ bag }) => { bag.pois.length = 0; },
    ({ p }) => { p.occupantGeneration++; }, ({ p }) => { p.alive = false; },
    ({ p }) => { p.pos.x -= 6; }, ({ p }) => { p.pos.y = -93; }, ({ p }) => { p.pos.y = 30; },
    ({ p }) => { p.vel.z = 500; }, ({ p }) => { p.vel.x = -39; }, null,
  ]) {
    const f = lane(), { p, bag, tick } = f;
    p.vel.x = -760;
    p.pos.x = deck.start.x + 38;
    tick(.1);
    p.pos.x -= 76;
    change?.(f);
    const v = tick(.1);
    assert.equal(!!v, !change, String(change));
    assert.equal(!!bag.keplerWire, !change, String(change));
  }
});

test('Kepler · a landed pilot sees the actual Reach gate and controls their departure', () => {
  for (const low of [false, true]) {
    const { s, p, bag, tick, host, notes } = lane(1, low ? -56 : 0);
    s.world.discovery = { [deck.sectorId]: { pois: { [deck.poiId]: { identified: true } } } };
    s.entityList.push({ id: 2, alive: true, type: 'station',
      data: { stationId: 'station_kepler_scar', factionId: 'faction_reach', repGated: true } });
    s.factions = { faction_reach: { rep: 0 } };
    tick();
    tick();
    p.vel.x = 0;
    assert.equal(tick(), undefined);
    assert.equal(bag.keplerWire.phase, 'ready');
    assert.match(notes[0], /hold J/);
    assert.match(notes.at(-1), /Scar Bazaar needs Reach \+1.*hold L/);
    s.input.brake = false;
    assert.equal(tick(), undefined, 'no launch without thrust');
    if (low) s.input.pitchIntent = -1;
    else s.input.moveZ = 1;
    p.rot = 0;
    assert.equal(tick(), undefined, 'west is clear to leave normally');
    p.rot = Math.PI;
    assert.ok(tick().x < 0);
    assert.equal(bag.keplerWire.phase, 'launch');
    if (low) s.input.pitchIntent = 0;
    else s.simTime += 2;
    assert.equal(tick(), undefined);
    assert.equal(bag.keplerWire, undefined);
    p.vel.x = -142;
    s.input = { brake: true };
    tick();
    assert.equal(bag.keplerWire.phase, 'catch');
    leaveKeplerDeck(host);
    assert.equal(bag.keplerWire, undefined);
    assert.equal(host._deck, null);
  }
});
