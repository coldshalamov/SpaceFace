import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { flightKeyDownDescriptor, flightKeyUpDescriptor } from '../../src/core/inputCapture.js';
import { NEW_GAME_STARTERS } from '../../src/data/newGameDefaults.js';
import { swarmDoorFittings } from '../../src/ui/swarmDoorTraits.js';
import { swarmLessonSubject } from '../../src/ui/swarmTeaching.js';
import { createSimTestHost } from '../../src/testing/simTestHost.js';
import { swarmLaunchConfig } from '../../src/testing/bots/harness.js';

// The same four pilots as swarm-hot-potato.test.mjs. One line per trip.
// --compare also flies the approaches below. Only the four named cases decide success.
// node --import=./scripts/test-kit/register.mjs test/helpers/swarmHotPotato.mjs
const plays = {
  direct: { seed: 1229, shoveAt: 116, slide: -10, until: 206 },
  double: { seed: 73311, shoveAt: 121, slide: -10, until: 218 },
  cookoff: { seed: 73311, shoveAt: 128, slide: -5, until: 218 },
  gun: { seed: 73311, fireAt: 125, until: 265 },
};
// A signed slide holds the corresponding strafe key for that many ticks.
// Compare small changes around the Wasp file reaching the return line,
// then the explosion just before the Dart reaches the pilot.
const comparisons = {
  // Earlier reversals, before the first wingman clears the lift.
  edge: { seed: 73311, shoveAt: 89, slide: -12, until: 216 },
  rise: { seed: 73311, shoveAt: 96, slide: -10, until: 216 },
  turn: { seed: 73311, shoveAt: 104, slide: -6, until: 216 },
  narrow: { seed: 73311, shoveAt: 110, slide: -8, until: 216 },
  follow: { seed: 73311, shoveAt: 116, slide: -10, until: 216 },
  inside: { seed: 73311, shoveAt: 116, slide: -6, until: 216 },
  wide: { seed: 73311, shoveAt: 116, slide: -14, until: 216 },
  // The pack closes on the Dart. Try the same turn on both seeds.
  offset: { seed: 1229, shoveAt: 116, slide: -8, until: 216 },
  bank: { seed: 1229, shoveAt: 116, slide: -13, until: 216 },
  straight: { seed: 73311, shoveAt: 123, until: 218 },
  exit: { seed: 1229, shoveAt: 121, slide: -10, until: 218 },
  front: { seed: 73311, shoveAt: 125, slide: -7, until: 218 },
  wake: { seed: 73311, shoveAt: 127, slide: -10, until: 218 },
  late: { seed: 73311, shoveAt: 128, until: 218 },
  side: { seed: 1229, shoveAt: 128, slide: -5, until: 218 },
  swing: { seed: 73311, shoveAt: 130, slide: -12, until: 218 },
  over: { seed: 73311, shoveAt: 133, slide: -7, until: 218 },
  end: { seed: 73311, shoveAt: 136, until: 218 },
  // Same gun, different trigger decisions.
  onSight: { seed: 73311, fireAt: 0, until: 265 },
  wait: { seed: 73311, fireAt: 147, until: 265 },
};
const routes = { ...plays, ...comparisons };
const dom = d => ({ kind: 'domEvent', d });

// Use the production command ring. Let the real gates, clock, crew and kills
// run without moving a body, writing an input flag or injecting a damage event.
export async function hotPotato(play) {
  assert.ok(Object.hasOwn(routes, play), 'Unknown Hot Potato play ' + play);
  const { seed, shoveAt = Infinity, fireAt = Infinity, until, slide = 0 } = routes[play];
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
    const slideKey = Math.sign(slide) * Math.cos(pilot.rot) > 0 ? 'Period' : 'Comma';
    const start = state.tick, flight = [];
    const liveDart = () => dart.alive && dart.occupantGeneration === generation;
    const offset = e => [Math.round(e.pos.x - pilot.pos.x), Math.round(e.pos.z - pilot.pos.z)];
    const rocks = state.entityList.filter(e => e.alive && e.data?.lessonObject === 'heavy')
      .map(e => ({ id: e.id, at: offset(e), mass: e.mass }));
    let cue = null, nextSample = 0;
    const kills = [], awards = [], events = [], blasts = [];
    const note = (name, p) => {
      const entry = { ...p, tick: state.tick, order: events.length, name };
      events.push(entry);
      return entry;
    };
    bus.on('fields:deployed', p => { if (p.kind === 'repulsor') note('shove', p); });
    bus.on('physics:impact', p => {
      if (p.aId !== lead && p.bId !== lead) return;
      const other = state.entities.get(p.aId === lead ? p.bId : p.aId);
      note('impact', { ...p, body: other?.data?.lootTableId || other?.data?.lessonObject || other?.type });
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
    let reversed = false, closest;
    for (let t = 0; t < until;) {
      const distance = e => Math.hypot(e.pos.x - pilot.pos.x, e.pos.z - pilot.pos.z);
      const target = t < fireAt ? dart : state.entityList.filter(e => e.alive && e.type === 'ship' && e.data?.runCohort === 'survival')
        .sort((a, b) => distance(a) - distance(b))[0];
      const cmds = [], aim = target && { x: target.pos.x, z: target.pos.z };
      if (slide && !t) cmds.push(dom(flightKeyDownDescriptor(state, { type: 'keydown', code: slideKey }, () => aim)));
      if (slide && t === Math.abs(slide)) cmds.push(dom(flightKeyUpDescriptor({ type: 'keyup', code: slideKey })));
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
      const boundaries = [shoveAt, shoveAt + 2, fireAt, until, Math.abs(slide)].filter(tick => tick > t);
      // In close quarters the reversal and impact can be one step apart.
      const stride = t >= shoveAt && t < shoveAt + 46 && liveDart() ? 1 : 5;
      const n = Math.min(stride, Math.min(...boundaries) - t);
      await host.send(n, ...cmds);
      t += n;
      if (liveDart() && dart.vel.x < -50) reversed = true;
      if (liveDart()) {
        for (const wing of state.entityList) {
          if (!wing.alive || wing.type !== 'ship' || wing.data?.lootTableId !== 'wasp_swarmer') continue;
          const d = Math.hypot(wing.pos.x - dart.pos.x, wing.pos.z - dart.pos.z) - wing.radius - dart.radius;
          if (!closest || d < closest.gap) closest = { t, wasp: wing.id, gap: d, dart: offset(dart), at: offset(wing) };
        }
      }
    }
    return { lead, playerId, kills, awards, blasts, events, reversed, start, cue, flight, rocks, closest };
  } finally {
    host.dispose();
  }
}

export async function observeHotPotato(play, route) {
  route ??= await hotPotato(play);
  const { lead, playerId, kills, awards, blasts, events, reversed, start, cue, flight, rocks, closest } = route;
  const relevant = kills.filter(p => p.id === lead || p.impactorId === lead
    || p.lootTableId === 'detonator_dart' || p.provenance?.chargeId === 'detonator_dart');
  return {
    play, wave: 3, hz: 60, setup: 'Foundry checkpoint, starter Kestrel. Flight samples in WU from the pilot.',
    ...routes[play], start, playerId, lead, cue, flight, reversed,
    shoveTicks: events.filter(p => p.name === 'shove').map(p => p.tick),
    impacts: events.filter(p => p.name === 'impact').map(p => ({ tick: p.tick, other: p.aId === lead ? p.bId : p.aId, body: p.body })),
    blasts: blasts.map(({ tick, hits, trigger }) => ({ tick, hits, trigger })),
    kills: relevant.map(p => ({
      tick: p.tick, id: p.id, killer: p.killerId, struckBy: p.impactorId, kind: p.provenance?.kind,
      source: p.provenance?.id, charge: p.provenance?.chargeId, root: p.provenance?.rootVerb,
      tag: p.presentation?.impactLink?.tag, hull: p.lootTableId,
      awards: awards.filter(a => a.tick === p.tick && a.killReward.victimId === p.id)
        .map(a => ({ cause: a.causePhrase, roomPay: a.roomPay })),
    })),
    rocks,
    ...(closest && { closest: { ...closest, gap: Math.round(10 * closest.gap) / 10 } }),
  };
}

function checkReturn(route, kill) {
  const charge = route.events.find(e => e.name === 'damage' && e.targetId === kill.id
    && e.tick === kill.tick && e.sourceId === route.lead);
  const paid = route.awards.filter(e => e.tick === kill.tick && e.killReward.victimId === kill.id);
  assert.equal(paid.length, 1);
  assert.ok(charge && charge.order < paid[0].order, 'the real Dart hit earns its award on the lethal tick');
  assert.equal(paid[0].causePhrase, 'Returned Dart');
  assert.equal(paid[0].roomPay, 2.5);
}

function dartKills(route) {
  return route.kills.filter(p => p.provenance?.kind === 'impulse_charge' && p.provenance.chargeId === 'detonator_dart');
}

function directOutcome(route) {
  const { events, playerId, lead, kills, blasts } = route;
  assert.ok(route.reversed);
  const dart = kills.find(e => e.id === lead);
  const struck = kills.find(e => e.lootTableId === 'wasp_swarmer' && e.impactorId === lead);
  assert.ok(dart && struck && dart.impactorId === struck.id, 'the Dart and the Wasp must strike each other');
  for (const ship of [dart, struck]) {
    assert.equal(ship.provenance?.kind, 'collision');
    assert.equal(ship.presentation?.impactLink?.tag, 'field_repulsor');
    assert.equal(ship.killerId, playerId);
  }
  const [next] = dartKills(route);
  assert.ok(next, 'a second Wasp must die to that Dart’s explosion');
  assert.equal(next.lootTableId, 'wasp_swarmer');
  assert.notEqual(next.id, struck.id);
  assert.equal(next.killerId, playerId);
  assert.equal(next.provenance.id, lead);
  assert.equal(next.provenance.rootVerb, 'power_field');
  checkReturn(route, next);
  assert.equal(blasts.length, 1);
  assert.ok(blasts[0].trigger === 'death' && blasts[0].hits.includes(next.id));
  assert.ok(next.tick > dart.tick && next.order < blasts[0].order);
  assert.ok(events.find(e => e.name === 'blast')?.order > blasts[0].order);
}

function doubleOutcome(route) {
  const struck = route.kills.find(e => e.lootTableId === 'wasp_swarmer' && e.impactorId === route.lead);
  assert.ok(route.reversed && struck);
  assert.equal(struck.presentation?.impactLink?.actorId, route.playerId);
  assert.equal(struck.presentation?.impactLink?.tag, 'field_repulsor');
  const direct = route.awards.filter(p => p.tick === struck.tick && p.killReward.victimId === struck.id);
  assert.equal(direct.length, 1);
  assert.equal(direct[0].roomPay, 2.5);
  const blast = dartKills(route);
  assert.equal(blast.length, 2);
  for (const kill of blast) checkReturn(route, kill);
}

function cookoffOutcome(route) {
  assert.ok(route.reversed);
  assert.equal(route.kills.find(e => e.id === route.lead)?.provenance?.kind, 'light_cookoff');
  const [next] = dartKills(route);
  assert.ok(next, 'the redirected Dart must take a wingman with it');
  assert.equal(next.provenance.id, route.lead);
  assert.equal(next.provenance.rootVerb, 'power_field');
  checkReturn(route, next);
}

function gunOutcome(route) {
  assert.equal(route.events.some(e => e.name === 'shove'), false);
  assert.equal(route.kills.find(e => e.id === route.lead)?.provenance?.kind, 'weapon');
  const collateral = dartKills(route);
  assert.ok(collateral.some(kill => route.kills.some(dart => dart.id === kill.provenance.id
    && dart.provenance?.kind === 'weapon' && dart.killerId === route.playerId && dart.tick <= kill.tick)),
    'a Dart shot by this pilot actually took a wingman with it');
  assert.ok(collateral.every(p => p.provenance.rootVerb === 'weapon_hit'));
  assert.ok(route.awards.every(p => p.causePhrase !== 'Returned Dart'));
  for (const kill of collateral) {
    const sameLife = route.awards.find(p => p.tick === kill.tick && p.killReward.victimId === kill.id);
    assert.equal(sameLife?.roomPay, 1);
  }
}

const outcomes = { direct: directOutcome, double: doubleOutcome, cookoff: cookoffOutcome, gun: gunOutcome };

export function checkHotPotato(play, route) {
  if (play !== 'gun') {
    assert.deepEqual(route.cue, [route.lead]);
    assert.equal(route.events.filter(e => e.name === 'shove').length, 1);
  }
  outcomes[play](route);
}

if (!process.env.NODE_TEST_CONTEXT && process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  const names = args.filter(arg => arg !== '--compare');
  if (!names.length) names.push(...Object.keys(plays));
  if (args.includes('--compare')) names.push(...Object.keys(comparisons));
  const failed = [];
  for (const play of new Set(names)) {
    // Keep the tracks of the other pilots even when this one misses.
    try {
      const route = await hotPotato(play);
      const row = await observeHotPotato(play, route);
      if (Object.hasOwn(plays, play)) {
        console.log(JSON.stringify(row));
        checkHotPotato(play, route);
      } else {
        // A nearby success never substitutes for a failed named pilot.
        const matches = Object.keys(outcomes).filter(name => {
          try { checkHotPotato(name, route); return true; }
          catch (error) { if (error instanceof assert.AssertionError) return false; throw error; }
        });
        console.log(JSON.stringify({ ...row, comparison: true, matches }));
      }
    } catch (error) {
      failed.push(new Error(play, { cause: error }));
    }
  }
  if (failed.length) throw new AggregateError(failed, 'Hot Potato pilots failed');
}
