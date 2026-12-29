// The original carrier's arresting wires still take a hull that asks for
// a landing. Player commands drive both maneuvers. No actor or cargo is
// pulled into a landing just by crossing the lane.
import { queuePhysicsImpulse } from '../core/physicsAuthority.js';
import { resolveDockDeny } from '../core/dockAccess.js';
import { playerBearingLetter } from '../core/playerCompass.js';
import { resolveActionLabel } from '../data/inputBindingLabels.js';
import { KEPLER_DECK as deck, keplerDeckPresent, keplerWireAt } from '../data/keplerDeck.js';
import { KEPLER_SURPLUS_MOVE, activeLandmarkProbe } from '../data/landmarkMissions.js';
import { activeSectorBag } from '../world/activeSectorBag.js';
import { isRacingCorridorSession } from '../world/racingCorridor.js';
import { activeRaceMission } from './racingSteer.js';

const label = (s, action, empty) => resolveActionLabel(s, action, { empty });

function message(host, text) {
  host.bus.emit('toast', { text: 'Flight Deck · ' + text, ttl: 6, kind: 'info' });
}

function release(rig) {
  if (rig.wire && rig.bag.keplerWire === rig.wire) delete rig.bag.keplerWire;
  rig.wire = null;
}

export function leaveKeplerDeck(host) {
  if (host._deck) release(host._deck);
  host._deck = null;
}

function helm(s, p) {
  return p?.alive && p.pos && p.vel && !p.flags?.docked && s.mode === 'flight'
    && s.world?.currentSectorId === deck.sectorId && !s.ui?.docked
    && (s.run?.kind === 'adventure' || s.run?.kind === 'campaign')
    && !s.nav?.autopilot?.active && !s.player?.autopilot?.active
    && s.jump?.state !== 'JUMPING' && s.jump?.state !== 'CHARGING'
    && !s.player?.tether?.active && !s.input?.boost && !activeRaceMission(s) && !isRacingCorridorSession(s);
}

function adjust(s, p, dx, dz, dt, provenance) {
  // This is the chosen brake or thrust maneuver, gated on the live input
  // each tick. Letting go instantly yields the helm. Physics owns the step.
  const m = p.physicsBody?.mass || p.mass;
  queuePhysicsImpulse(p, { x: dx * m, z: dz * m }, {
    tick: s.tick, dt, provenance, motionIntent: 'player_maneuver',
  });
}

function ready(host, s, wire, x, z) {
  wire.phase = 'ready';
  const probe = activeLandmarkProbe(s.missions?.active, deck.sectorId, deck.poiId);
  const record = s.world.discovery?.[deck.sectorId]?.pois?.[deck.poiId];
  const done = record?.landmarkArtifact?.id === KEPLER_SURPLUS_MOVE.artifact.id;
  const scan = label(s, 'scanPulse', 'Pulse');
  let tally = '';
  if (probe) tally = scan + ' file Surplus Move';
  else if (!done && !record?.identified) tally = scan + ' scan the stalls';
  else if (!done) {
    const denial = resolveDockDeny(s, KEPLER_SURPLUS_MOVE.stationId);
    if (!denial) tally = 'Surplus Move at Scar Bazaar';
    else if (denial.minRep === 1) tally = 'Scar Bazaar needs Reach +1';
  }
  const stop = Math.round(Math.hypot(x - wire.x, z - wire.z));
  message(host, wire.speed + ' m/s stopped in ' + stop + ' m · '
    + (tally ? tally + ' · ' : '') + 'Face east + hold ' + label(s, 'forward', 'forward') + ' to launch.');
}

function hint(host, s, x, z) {
  const apron = x < -430 && z > 32 && z < deck.offset - 40;
  const prior = host._deckAdvice;
  if (prior && prior.apron === apron && s.simTime >= prior.at && s.simTime - prior.at < 18) return;
  host._deckAdvice = { apron, at: s.simTime };
  const stop = label(s, 'brake', 'brake');
  if (apron) {
    message(host, 'Go north then west, or dive under the outbound traffic. Hold ' + stop + ' on a gold wire.');
    return;
  }
  const line = Math.abs(z - deck.offset) < 56 ? 'Gold wires' :
    'Gold wires ' + playerBearingLetter(-x, deck.offset - z) + ' ' + Math.round(Math.hypot(x, deck.offset - z)) + ' m';
  message(host, line + ' · fly east or west, hold ' + stop + ' to catch. Dive for a harder stop.');
}

export function updateKeplerDeck(host, s, dt) {
  const p = s.entities?.get(s.playerId), bag = activeSectorBag(s.world, deck.sectorId);
  if (!helm(s, p) || !(dt > 0 && dt <= .1)) return leaveKeplerDeck(host);
  const x = p.pos.x - deck.start.x, z = p.pos.z - deck.start.z, y = p.pos.y || 0;
  if (Math.abs(x) > 650 || Math.abs(z - deck.offset) > 425 || y < -90 || y > 28 || !keplerDeckPresent(bag)) {
    return leaveKeplerDeck(host);
  }
  let rig = host._deck;
  if (rig && (rig.bag !== bag || rig.pilot !== p || rig.life !== p.occupantGeneration
      || s.tick !== rig.tick + 1 || Math.hypot(x - rig.x, z - rig.z) > 80)) {
    leaveKeplerDeck(host);
    rig = null;
  }
  if (!rig) {
    host._deck = { bag, pilot: p, life: p.occupantGeneration, x, z, tick: s.tick, hint: false };
    return;
  }
  const fromX = rig.x, fromZ = rig.z;
  rig.x = x;
  rig.z = z;
  rig.tick = s.tick;
  if (!rig.hint && x > -600 && x < 480 && Math.abs(z - deck.offset) < 225) {
    hint(host, s, x, z);
    rig.hint = true;
  }
  const brake = s.input?.brake === true;
  const speed = Math.hypot(p.vel.x, p.vel.z);
  if (!rig.wire) {
    if (!brake || Math.abs(p.vel.x) < 40 || Math.abs(p.vel.z) > Math.abs(p.vel.x) * .55) return;
    let index = keplerWireAt(x, z, s.simTime);
    // A fast hull may span a whole catch band on a long tick.
    if (index < 0 && Math.abs(x - fromX) > deck.reach) {
      for (const wx of deck.wires) {
        const t = (wx - fromX) / (x - fromX);
        if (t < 0 || t > 1) continue;
        index = keplerWireAt(wx, fromZ + (z - fromZ) * t, s.simTime - (1 - t) * dt);
        if (index >= 0) break;
      }
    }
    if (index < 0) return;
    rig.wire = bag.keplerWire = { phase: 'catch', index, x, z, speed: Math.round(speed), low: y < deck.low,
      id: p.id, generation: p.occupantGeneration ?? null };
    host.bus.emit('audio:cue', { id: 'confirm', position: { ...p.pos }, gain: .42, rate: .72 });
  }
  const wire = rig.wire;
  if (Math.abs(z - deck.offset) > 76) return release(rig);
  if (wire.phase === 'catch') {
    if (!brake || Math.abs(x) > 190 || Math.hypot(x, z) > KEPLER_SURPLUS_MOVE.maxRangeWu) return release(rig);
    if (speed <= 12) return ready(host, s, wire, x, z);
    const f = Math.min(.35, (wire.low ? 335 : 240) * dt / speed);
    adjust(s, p, -p.vel.x * f, -p.vel.z * f, dt, 'kepler_brake');
    return;
  }
  const thrust = s.input?.moveZ > .35 || s.input?.pitchIntent < -.35;
  const east = Math.cos(p.rot) < -.92;
  if (wire.phase === 'ready') {
    if (speed > 30 || Math.abs(x) > 190) return release(rig);
    if (brake || !thrust || !east) return;
    wire.phase = 'launch';
    rig.until = s.simTime + 1.7;
  }
  if (brake || !thrust || !east || x < deck.end || s.simTime > rig.until || p.vel.x < -220) return release(rig);
  adjust(s, p, -Math.min(170 * dt, 220 + p.vel.x), 0, dt, 'kepler_launch');
}
