// Ordinary R12 checkpoint, no injected tension, freight, damage or passenger.
import { pathToFileURL } from 'node:url';
import { swarmCourseFor } from '../../src/data/swarmCourse.js';
import { FREIGHT_HOLD_TICKS } from '../../src/systems/freightLane.js';
import { activeFoundryHall } from '../../src/systems/foundryHallRuntime.js';
import { foundryHallRoute } from '../../src/data/foundryHall.js';
import { gunLead } from './swarmGunPass.mjs';

const wave = 12, seed = 73311;
const rule = swarmCourseFor(wave, 'helios_core').flourish;

export function deliveryResult(row) {
  if (!row.seats.length) return 'no riders seen';
  if (!row.catches.some(c => c.seated)) return 'no occupied box caught';
  if (!row.cuts.length) return 'box stayed on train';
  if (!row.carried) return 'rider did not leave on the box';
  const delivered = row.cuts.some(cut =>
    row.catches.some(c => c.seated && c.target === cut.box && c.tick <= cut.tick)
    && row.seats.some(s => s.box === cut.box && s.rider === cut.rider
      && s.end === 'swarm_delivery_carried' && s.off >= cut.tick && s.exit?.riderAlive));
  if (!delivered) return 'no matching rider from catch to exit';
  if (row.phase !== 'cleanup' || !row.alive) return 'round not cleared';
  if (!row.credited) return 'missing carry credit';
  if (row.bonuses.length !== 1 || row.bonuses[0].credits !== 60 || row.bonuses[0].line !== rule.line) {
    return 'missing or incorrect payment';
  }
  return null;
}

async function run(reel) {
  const { openingFlight } = await import('./swarmOpeningFlight.mjs');
  const h = await openingFlight({ production: true, seed, wave });
  const { pilot, state, step, send, aimAt, hold, up, tap, bus } = h;
  try {
    const start = state.tick, tick = () => state.tick - start;
    const range = b => Math.hypot(b.pos.x - pilot.pos.x, b.pos.z - pilot.pos.z);
    const row = { wave, seed, play: reel ? 'reel' : 'tow', seats: [], attempts: [], catches: [], cuts: [],
      peakHold: 0, required: FREIGHT_HOLD_TICKS, carried: 0, credited: 0, bonuses: [] };
    const hall = activeFoundryHall(state);
    const live = [], waypoint = {};
    const lines = h.sim.registry.get('combat').ensureKernel().attachments;
    // Compact columns keep both control runs in the same GitHub readout.
    row.pullColumns = ['tick', 'box', 'range', 'tension', 'ropeRating', 'lastReelTick', 'pilotVz'];
    row.pull = [];
    row.approachColumns = ['tick', 'offsetX', 'offsetZ', 'vx', 'vz', 'routed'];
    row.approach = [];
    row.returnColumns = ['tick', 'laneX', 'laneZ', 'vx', 'vz', 'linedUp', 'pilotX', 'pilotZ'];
    row.returnPath = [];
    // The marked track is visible from the checkpoint. Get alongside it before the siren.
    const lane = hall?.freightLane?.at;
    // First clear the gatehouse, then travel along the empty track.
    // A diagonal to the far end leads back through the partition doors.
    let intercept = lane && { x: lane.x - 260, z: lane.z + 28 };
    let alongTrack = false;
    let nextTry = 0, shooting = false;
    bus.on('freight:warning', e => {
      if (e.wave === wave && !intercept) intercept = { x: (e.x0 + e.x1) / 2 - 465, z: e.z0 - 112 };
    });
    bus.on('swarm:freightRiders', e => {
      if (e.wave !== wave) return;
      for (const { id, memberId } of e.riders) {
        const rider = state.entities.get(id), box = state.entities.get(memberId);
        if (!rider || !box) continue;
        const seat = { rider: id, box: memberId, string: e.stringId, tick: tick(), closest: Math.round(range(box)) };
        row.seats.push(seat);
        live.push({ seat, rider, box });
      }
    });
    bus.on('tether:latchDenied', e => {
      const attempt = row.attempts.at(-1);
      if (attempt && tick() - attempt.tick <= 15) attempt.denied = e.reason;
    });
    bus.on('tether:latched', e => {
      if (e.sourceId !== pilot.id) return;
      const seated = live.some(s => s.box.id === e.targetId && s.rider.data.swarmFreightRider?.memberId === e.targetId);
      row.catches.push({ tick: tick(), target: e.targetId, matched: e.previewMatched, seated,
        context: e.context, receipt: e.selectionReceiptId ?? null });
    });
    bus.on('freight:released', e => {
      if (e.actorId !== pilot.id || e.reason !== 'line_tension') return;
      const load = live.find(s => s.box.id === e.entityId && s.seat.string === e.stringId
        && s.rider.data.swarmFreightRider?.memberId === e.entityId);
      if (load) row.cuts.push({ tick: tick(), box: e.entityId, rider: load.rider.id, x: Math.round(e.pos.x),
        vx: Math.round(load.box.vel.x), vz: Math.round(load.box.vel.z) });
    });
    bus.on('entity:killed', e => {
      const seat = live.find(s => s.rider.id === e.id && !s.seat.end)?.seat;
      if (seat) seat.killed = { tick: tick(), killer: e.killerId, cause: e.cause, kind: e.provenance?.kind,
        impactor: e.impactorId };
    });
    bus.on('swarm:roundFacts', e => {
      if (e.wave === wave) row.credited = e.facts.module?.ridersCarried ?? 0;
    });
    bus.on('run:awarded', e => {
      if (e.reason === 'swarm:flourish' && e.wave === wave) row.bonuses.push({ line: e.causePhrase, credits: e.credits });
    });

    const keys = new Set();
    function key(code, pressed) {
      if (keys.has(code) === pressed) return;
      if (pressed) { keys.add(code); hold(code); }
      else { keys.delete(code); up(code); }
    }
    function steer(point) {
      const x = point.x - pilot.pos.x, z = point.z - pilot.pos.z;
      const angle = Math.atan2(z, x) - pilot.rot;
      const error = Math.atan2(Math.sin(angle), Math.cos(angle));
      const speed = Math.hypot(pilot.vel.x, pilot.vel.z);
      const brake = Math.hypot(x, z) < 30 + speed * 0.5;
      key('KeyA', error < -0.2);
      key('KeyD', error > 0.2);
      key('KeyX', brake);
      key('KeyW', !brake && Math.abs(error) < 0.6);
    }
    function observe() {
      for (const { seat, rider, box } of live) {
        if (seat.end) continue;
        if (!rider.alive || !box.alive || rider.data.swarmFreightRider?.memberId !== box.id) {
          seat.end = rider.data.ai?.activity?.reason ?? 'lost seat';
          seat.off = tick();
          seat.exit = { riderAlive: rider.alive, boxAlive: box.alive, x: Math.round(box.pos.x), z: Math.round(box.pos.z),
            vx: Math.round(box.vel.x), vz: Math.round(box.vel.z) };
          if (seat.end === 'swarm_delivery_carried') row.carried++;
          continue;
        }
        seat.closest = Math.min(seat.closest, Math.round(range(box)));
        if (tick() % 10 === 0) {
          const line = lines.listForEntity(box.id, true).find(a => a.ownerId === pilot.id && a.state === 'active');
          if (line) row.pull.push([tick(), box.id, Math.round(range(box)), Math.round(line.lastTension),
            lines.breakPolicy(line.id)?.maxTension, line.lastReelTick, Math.round(pilot.vel.z)]);
        }
        row.peakHold = Math.max(row.peakHold, box.__freightHoldTicks || 0);
      }
    }
    tap('KeyD'); // Wake the checkpoint even if the first gate has not opened.
    for (let i = 0; i < 6000 && state.run.phase === 'active' && pilot.alive; i++) {
      const held = state.player.tether?.active ? state.player.tether.targetId : null;
      const waiting = live.filter(s => !s.seat.end && s.box.data.freightString === s.seat.string)
        .sort((a, b) => range(a.box) - range(b.box));
      const target = waiting.find(s => s.box.id === held) ?? waiting[0];
      const hunting = !!intercept && !row.cuts.length && (!live.length || !!target) && i < 2700;
      const hauling = hunting && !!target && held === target.box.id;
      const foe = state.entityList.filter(e => e.alive && e.type === 'ship' && e.data?.runCohort === 'survival'
        && !e.data.swarmFreightRider && !e.data.ai?.forceFlee).sort((a, b) => range(a) - range(b))[0];
      const catchable = hunting && !!target && range(target.box) < 260;
      // Let the loose load cross the line of fire before resuming the fight.
      const parcel = row.cuts.length && live.find(s => s.box.id === row.cuts[0].box && !s.seat.end);
      const fire = !!foe && !catchable && !hauling && (!parcel || range(parcel.box) > 440);
      const point = fire ? aimAt(gunLead(h, foe)) : hunting && target && aimAt(target.box.pos);
      if (fire !== shooting) {
        send({ type: fire ? 'mousedown' : 'mouseup', button: 0, cursorWorld: point || aimAt(pilot.pos) });
        shooting = fire;
      }
      if (i % 5 === 0) {
        if (hauling) steer({ x: pilot.pos.x - 300, z: lane ? lane.z : pilot.pos.z - 110 });
        else if (hunting) {
          if (lane && !alongTrack && Math.abs(pilot.pos.z - lane.z) < 28) {
            alongTrack = true;
            intercept = { x: lane.x - 2010, z: lane.z };
          }
          if (alongTrack && pilot.pos.x < lane.x - 1790) {
            intercept.z = lane.z - 82;
          }
          const routed = !alongTrack && foundryHallRoute(hall, pilot.pos.x, pilot.pos.z, intercept.x, intercept.z, waypoint);
          steer(routed ? waypoint : intercept);
          if (i % 120 === 0) row.approach.push([i, Math.round(pilot.pos.x - intercept.x), Math.round(pilot.pos.z - intercept.z),
            Math.round(pilot.vel.x), Math.round(pilot.vel.z), routed]);
        }
        else if (foe && !parcel) steer(foe.pos);
      }
      // Keep the box on the Rope through the turn. F preserves the current
      // velocity, so release only when its path leads to a tunnel mouth.
      const returning = parcel && held === parcel.box.id && hall?.freightLane;
      let linedUp = false;
      if (returning) {
        const { pos, vel } = parcel.box;
        const track = hall.freightLane;
        const mouthX = track.at.x + Math.sign(vel.x) * track.halfLength;
        const flight = (mouthX - pos.x) / vel.x;
        const miss = pos.z + vel.z * flight - track.at.z;
        // A loose car has to survive every crossing. Keep control until the final stretch.
        linedUp = vel.x <= -115 && flight > 0 && flight < 2 && Math.abs(miss) < 23;
        if (i % 5 === 0) steer({ x: track.at.x - track.halfLength, z: track.at.z });
        if (i % 30 === 0 || linedUp) row.returnPath.push([i, Math.round(pos.x - track.at.x), Math.round(pos.z - track.at.z),
          Math.round(vel.x), Math.round(vel.z), linedUp,
          Math.round(pilot.pos.x - track.at.x), Math.round(pilot.pos.z - track.at.z)]);
      }
      key('BracketLeft', hauling && reel);
      if (held != null && !hauling && (returning ? linedUp : i >= nextTry || row.cuts.at(-1)?.tick === tick())) {
        tap('KeyF', pilot.pos);
        nextTry = i + 22;
      } else if (held == null && catchable && i >= nextTry) {
        row.attempts.push({ tick: i, box: target.box.id, range: Math.round(range(target.box)),
          previousMark: state.masslineAcquisition?.selected?.targetId ?? null });
        tap('KeyF', target.box.pos);
        nextTry = i + 22;
      }
      step();
      observe();
    }
    Object.assign(row, { ticks: tick(), phase: state.run.phase, alive: !!pilot.alive && pilot.hull > 0, hull: Math.round(pilot.hull) });
    row.missed = deliveryResult(row);
    row.summary = ['R12 ' + row.play, row.phase, row.seats.length + ' riders', row.attempts.length + ' attempts',
      row.catches.filter(c => c.seated).length + ' catches', row.peakHold + '/' + row.required + ' pull ticks',
      row.cuts.length + ' cuts', row.carried + ' carried', row.missed ?? rule.line + ' +60 Scrap'].join(' · ');
    return row;
  } finally { h.close(); }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  for (const reel of process.argv.includes('--reel') ? [true] : [false, true]) console.log(JSON.stringify(await run(reel)));
}
