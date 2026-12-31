import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { flightKeyDownDescriptor, flightKeyUpDescriptor } from '../../src/core/inputCapture.js';
import { NEW_GAME_STARTERS } from '../../src/data/newGameDefaults.js';
import { swarmDoorFittings } from '../../src/ui/swarmDoorTraits.js';
import { swarmLessonSubject } from '../../src/ui/swarmTeaching.js';
import { createSimTestHost } from '../../src/testing/simTestHost.js';
import { swarmLaunchConfig } from '../../src/testing/bots/harness.js';

// The same four pilots as swarm-hot-potato.test.mjs. One line per trip.
// node --import=./scripts/test-kit/register.mjs test/helpers/swarmHotPotato.mjs
const plays = {
  direct: { seed: 73311, shoveAt: 90, until: 165 },
  double: { seed: 1229, shoveAt: 116, until: 192 },
  cookoff: { seed: 73311, shoveAt: 118, until: 196 },
  gun: { seed: 73311, fireAt: 0, until: 175 },
};
const dom = d => ({ kind: 'domEvent', d });

// Use the production command ring. Let the real gates, clock, crew and kills
// run without moving a body, writing an input flag or injecting a damage event.
export async function hotPotato(play) {
  assert.ok(Object.hasOwn(plays, play), 'Unknown Hot Potato play ' + play);
  const { seed, shoveAt = Infinity, fireAt = Infinity, until } = plays[play];
  const hullId = 'ship_kestrel';
  const loadout = swarmDoorFittings(NEW_GAME_STARTERS.find(row => row.shipId === hullId))
    .map((defId, slotIndex) => ({ defId, slotIndex })).filter(row => row.defId);
  const setup = swarmLaunchConfig({ seed, wave: 3, hullId, loadout });
  const host = await createSimTestHost({ seed, boot: { kind: 'swarm', opts: {
    seed, crucibleLaunch: true, crucibleSetup: setup,
  } } });
  try {
    await host.send(0, { kind: 'mode', mode: 'flight' });
    const { state, bus } = host;
    const playerId = state.playerId, pilot = state.entities.get(playerId);
    const dart = state.entityList.find(e => e.alive && e.data?.dartLessonUntilTick > state.tick);
    assert.ok(dart?.data.detonator);
    const lead = dart.id, generation = dart.occupantGeneration;
    const start = state.tick, flight = [];
    const liveDart = () => dart.alive && dart.occupantGeneration === generation;
    const offset = e => [Math.round(e.pos.x - pilot.pos.x), Math.round(e.pos.z - pilot.pos.z)];
    let cue = null, nextSample = 0;
    const kills = [], awards = [], events = [], blasts = [];
    const note = (name, p) => {
      const entry = { ...p, tick: state.tick, order: events.length, name };
      events.push(entry);
      return entry;
    };
    bus.on('fields:deployed', p => { if (p.kind === 'repulsor') note('shove', p); });
    bus.on('physics:impact', p => {
      if (p.aId === lead || p.bId === lead) note('impact', p);
    });
    bus.on('combat:damage', p => {
      if (p.origin?.chargeId === 'detonator_dart') note('damage', { targetId: p.targetId, sourceId: p.origin.id });
    });
    bus.on('entity:killed', p => { if (p.lootTableId) kills.push(note('kill', p)); });
    bus.on('run:awardRequested', p => { if (p.killReward) awards.push(note('award', p)); });
    bus.on('detonator:detonated', p => { if (p.entityId === lead) blasts.push(note('Dart', p)); });
    bus.on('charge:detonated', p => {
      if (p.trigger === 'detonator_dart' && p.hostId === lead) note('blast', p);
    });
    let reversed = false;
    for (let t = 0; t < until;) {
      const distance = e => Math.hypot(e.pos.x - pilot.pos.x, e.pos.z - pilot.pos.z);
      const target = t < fireAt ? dart : state.entityList.filter(e => e.alive && e.type === 'ship' && e.data?.runCohort === 'survival')
        .sort((a, b) => distance(a) - distance(b))[0];
      const cmds = [], aim = target && { x: target.pos.x, z: target.pos.z };
      if (liveDart() && (t === shoveAt || t === fireAt || t >= nextSample)) {
        nextSample = t + 20;
        const gap = e => Math.hypot(e.pos.x - dart.pos.x, e.pos.z - dart.pos.z);
        const wing = state.entityList.filter(e => e.alive && e.type === 'ship' && e.data?.lootTableId === 'wasp_swarmer')
          .sort((a, b) => gap(a) - gap(b))[0];
        flight.push({ t, dart: offset(dart), vx: Math.round(dart.vel.x), vz: Math.round(dart.vel.z),
          ...(wing && { wasp: wing.id, at: offset(wing) }) });
      }
      if (t === shoveAt) {
        cue = swarmLessonSubject(state, { subject: 'dart' });
        cmds.push(dom({ type: 'cursorProjection', ...aim }),
          dom(flightKeyDownDescriptor(state, { type: 'keydown', code: 'Digit2' }, () => aim)));
      }
      if (t === shoveAt + 2) cmds.push(dom(flightKeyUpDescriptor({ type: 'keyup', code: 'Digit2' })));
      if (t >= fireAt && aim) {
        cmds.push(dom({ type: 'cursorProjection', ...aim }));
        if (t === fireAt) cmds.push(dom({ type: 'mousedown', button: 0, cursorWorld: aim }));
      }
      const boundaries = [shoveAt, shoveAt + 2, fireAt, until].filter(tick => tick > t);
      const n = Math.min(5, Math.min(...boundaries) - t);
      await host.send(n, ...cmds);
      t += n;
      if (liveDart() && dart.vel.x < -50) reversed = true;
    }
    return { lead, playerId, kills, awards, blasts, events, reversed, start, cue, flight };
  } finally {
    host.dispose();
  }
}

export async function observeHotPotato(play) {
  const { lead, playerId, kills, awards, blasts, events, reversed, start, cue, flight } = await hotPotato(play);
  const relevant = kills.filter(p => p.id === lead || p.impactorId === lead || p.provenance?.chargeId === 'detonator_dart');
  return {
    play, wave: 3, hz: 60, setup: 'Foundry checkpoint, starter Kestrel. Flight samples in WU from the pilot.',
    ...plays[play], start, playerId, lead, cue, flight, reversed,
    shoveTicks: events.filter(p => p.name === 'shove').map(p => p.tick),
    impacts: events.filter(p => p.name === 'impact').map(p => ({ tick: p.tick, other: p.aId === lead ? p.bId : p.aId })),
    blasts: blasts.map(({ tick, hits, trigger }) => ({ tick, hits, trigger })),
    kills: relevant.map(p => ({
      tick: p.tick, id: p.id, killer: p.killerId, struckBy: p.impactorId, kind: p.provenance?.kind,
      source: p.provenance?.id, charge: p.provenance?.chargeId, root: p.provenance?.rootVerb,
      tag: p.presentation?.impactLink?.tag,
      awards: awards.filter(a => a.tick === p.tick && a.killReward.victimId === p.id)
        .map(a => ({ cause: a.causePhrase, roomPay: a.roomPay })),
    })),
  };
}

if (!process.env.NODE_TEST_CONTEXT && process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const names = process.argv.slice(2);
  for (const play of names.length ? names : Object.keys(plays)) console.log(JSON.stringify(await observeHotPotato(play)));
}
