// Proteus runners empty the test case before feeding the current. The Lip
// drives it across the gap. A pilot who catches the return can take it back.
import { beginEncounter, keep, kept, listen, unsubscribe } from '../plantSupport.js';
import { actor, spawnActor } from '../plantLane.js';
import { activeRaceMission } from '../racingSteer.js';
import { distXZ, finiteXZ } from '../../core/math.js';
import { queuePhysicsImpulse } from '../../core/physicsAuthority.js';
import { playerBearingLetter } from '../../core/playerCompass.js';
import { ALL_KILL_MACHINE_BY_ID, killMachinePhase } from '../../data/environmentalMachinery.js';
import { resolveActionLabel } from '../../data/inputBindingLabels.js';
import { FUNNEL_RETURN } from '../../data/passageJobs.js';
import { getDressingRow } from '../../world/dressingTable.js';

const lip = ALL_KILL_MACHINE_BY_ID.proteus_funnel;
const { sectorId, globalPos: mouth, dir, perp } = lip;
const local = (along, across) => ({ x: mouth.x + dir.x * along + perp.x * across,
  z: mouth.z + dir.z * along + perp.z * across });
const rack = local(132, -204), receiver = local(448, 31);
const radius = 80, BEST = 'proteus_funnel_return_speed';
const across = playerBearingLetter(perp.x, perp.z);
const bearing = (p, to) => `${playerBearingLetter(to.x - p.pos.x, to.z - p.pos.z)} ${Math.ceil(distXZ(p.pos, to))} m`;
const lineKey = state => resolveActionLabel(state, 'tether', { empty: 'Line' });
const sail = v => v.x * dir.x + v.z * dir.z;

function pilot(state) {
  if (state.world?.currentSectorId !== sectorId || state.mode !== 'flight' || state.ui?.docked
    || state.nav?.autopilot?.active || state.run?.kind === 'survival' || activeRaceMission(state)
    || state.world.discovery?.[sectorId]?.machineShutdowns?.[lip.id]) return null;
  const player = state.entities?.get(state.playerId);
  if (!player?.alive || !finiteXZ(player.pos) || player.flags?.docked) return null;
  const slot = state.world.activeSector?.dressing?.find(r => r.environmentalMachineryId === lip.id);
  const body = slot && getDressingRow(state, slot.id);
  return body && body.alive !== false && body.data?.placeId === lip.placeId
    && body.data.sectorId === sectorId && distXZ(body.pos, mouth) < 1 ? player : null;
}

function advise(plant, text, kind = 'info') {
  plant.next = plant.state.simTime + 9;
  plant.bus.emit('toast', { text: `${FUNNEL_RETURN.name} · ${text}`, kind, ttl: 5 });
}

function launch(plant, e) {
  const { state, run } = plant;
  if (!run || e?.payloadId !== run.case.id) return;
  const shot = state.massline2?.throw?.lastThrow, box = actor(state, run.case);
  if (!box?.alive || !shot?.physicsEarned || !shot.cut?.accepted || shot.cut.reason !== 'tether_cut'
      || shot.releaseId !== e.releaseId || shot.tick !== state.tick || shot.payloadId !== box.id
      || shot.payloadGeneration !== box.occupantGeneration || shot.cut.attachmentId !== run.line
      || !shot.cut.attachmentId || pilot(state) !== run.p || run.p.occupantGeneration !== run.life) return;
  run.launch = { shot, velocity: sail(box.vel), previous: { ...box.pos } };
}

// Require the actual pass accepted by the field kernel for this occupant.
// A warning cone can have the correct shape but zero strength.
function carried(fields, box) {
  const pass = fields?._acceptedSampleIfCurrent?.(box, true);
  return pass && sail({ x: pass.ax, z: pass.az }) > 1 && pass.fields.some(f => f.sourceId === lip.id
    && f.id === lip.fields[0].id && f.kind === 'cone' && f.tag === 'environmental' && f.strength > 0);
}

function caught(a, b) {
  const x = b.x - a.x, z = b.z - a.z;
  const dx = receiver.x - a.x, dz = receiver.z - a.z;
  const t = Math.max(0, Math.min(1, (x * dx + z * dz) / (x * x + z * z || 1)));
  return Math.hypot(dx - t * x, dz - t * z) <= radius;
}

function returnKick(box, tick, speed) {
  const dx = rack.x - box.pos.x, dz = rack.z - box.pos.z;
  const v = speed / Math.max(1, Math.hypot(dx, dz));
  queuePhysicsImpulse(box, { x: box.mass * (v * dx - box.vel.x), z: box.mass * (v * dz - box.vel.z) },
    { tick, source: 'plants:funnelReturn:receiver' });
}

function pulse(plant, e) {
  const { state } = plant;
  if (plant.run || state.world?.currentSectorId !== sectorId || e?.source !== 'player-scanner'
      || !Number.isSafeInteger(e.seq) || e.seq <= plant.seq || e.seq !== plant.registry.get('scanner')?._pulseSeq
      || e.simTime !== state.simTime) return;
  const p = pilot(state);
  if (!p || e.scannerId !== p.id || e.scannerGeneration !== p.occupantGeneration
      || e.pos?.x !== p.pos.x || e.pos.z !== p.pos.z || distXZ(mouth, p.pos) > 420) return;
  plant.seq = e.seq;
  // Don't put a new body through a passing ship, tether or rock.
  if (state.entityList.some(b => b.alive && b.collides !== false && finiteXZ(b.pos)
    && distXZ(b.pos, rack) < 18 + (b.radius || 0))) {
    return advise(plant, 'Rack obstructed · scan again when the side lane clears');
  }
  const run = plant.run = { p, life: p.occupantGeneration, start: state.simTime };
  run.case = spawnActor(plant, {
    type: 'payload', name: 'Empty bearer case', pos: { ...rack }, vel: { x: 0, z: 0 },
    radius: 11, mass: 24, hull: 260, hullMax: 260, collides: true, homeSectorId: sectorId,
    physicsBody: { dynamic: true, radius: 11, mass: 24 },
    data: { physicalCustodyOnly: true, masslineTetherable: true, authoredPayloadAssetId: 'pod_cargo_container',
      homeSectorId: sectorId, runtimeOwner: plant.name, scanLabel: 'Bearer case · empty · 24 t' },
  });
  run.light = spawnActor(plant, {
    type: 'beacon', pos: { ...rack }, vel: { x: 0, z: 0 }, radius: 6, mass: 1e6,
    hull: 1, hullMax: 1, collides: false, physicsBody: false, homeSectorId: sectorId,
    data: { passageShift: true, passagePilotId: p.id, passagePilotLife: run.life, scanLabel: FUNNEL_RETURN.name,
      homeSectorId: sectorId, circuitMark: true, ringRadius: radius, visualRadius: radius, masslineTetherable: false,
      parentType: 'story_prop', runtimeOwner: plant.name, funnelHint: `${lineKey(state)} latch the empty case` },
  });
  advise(plant, `${lineKey(state)} latch the empty case · ${bearing(p, rack)}`);
}

export const funnelReturn = {
  name: 'funnelReturn', modes: ['flight'], sectors: Object.freeze([sectorId]),
  init(ctx) {
    beginEncounter(this, ctx);
    this.registry = ctx.registry;
    this.seq = this.next = 0;
    const on = listen(this);
    on('scan:pulse', e => pulse(this, e));
    on('massline:throw', e => launch(this, e));
    on('sector:exit', () => this._clear());
  },
  _clear() {
    if (this.run) {
      for (const ref of [this.run.light, this.run.case]) {
        const e = actor(this.state, ref);
        if (e?.alive && e.data?.runtimeOwner === this.name) this.helpers.removeEntity?.(e.id);
      }
    }
    this.run = null;
    this.offered = false;
  },
  destroy() {
    unsubscribe(this);
    this._clear();
    this.registry = null;
  },
  update(_dt, state) {
    if (state.world?.currentSectorId !== sectorId) return;
    const run = this.run, p = pilot(state), now = state.simTime;
    if (!run) {
      if (!p || distXZ(mouth, p.pos) > 520) this.offered = false;
      if (p && !this.offered && now >= this.next && distXZ(mouth, p.pos) <= 420) {
        this.offered = true;
        advise(this, `Funnel Lip · ${resolveActionLabel(state, 'scanPulse')} pulse for an empty case to throw across the surge`);
      }
      return;
    }
    const box = actor(state, run.case), light = actor(state, run.light);
    const rope = state.player.tether;
    const held = box?.alive && rope?.active && rope.targetId === box.id;
    if (!p || p !== run.p || p.occupantGeneration !== run.life || !light?.alive || !box?.alive
      || now < run.start || now - run.start > 150 || distXZ(box.pos, mouth) > 930 || distXZ(p.pos, mouth) > 1120) {
      // Never take a live tether away from the pilot. Withdraw its beacon
      // immediately and collect the empty practice case after release.
      if (held) {
        run.launch = null;
        if (light?.alive && light.data?.runtimeOwner === this.name) this.helpers.removeEntity?.(light.id);
        return;
      }
      return this._clear();
    }
    const d = light.data, line = lineKey(state);
    if (held) {
      if (run.line !== rope.attachmentId) {
        run.line = rope.attachmentId;
        run.launch = run.returning = null;
        Object.assign(light.pos, receiver);
        advise(this, `sling ${across} across the stream · ${line} let go on surge · gold ${bearing(p, receiver)}`);
      }
      const phase = killMachinePhase(lip, now);
      const delay = phase.phase === 'calm' ? phase.remainingS + lip.cycle.warningS : phase.remainingS;
      d.funnelHint = phase.phase === 'surge' ? `${line} throw ${across} across the surge` : `Surge in ${Math.ceil(delay)}s · swing ${across}`;
      return;
    }
    const flight = run.launch;
    if (flight && now - flight.shot.time < 7) {
      if (!flight.bent && carried(this.registry.get('fields'), box)) flight.bent = true;
      if (flight.bent && sail(box.vel) - flight.velocity > 10 && caught(flight.previous, box.pos)) {
        const speed = Math.round(Math.hypot(box.vel.x, box.vel.z));
        const best = kept(this, BEST) || 0;
        if (speed > best) keep(this, BEST, speed);
        this.bus.emit('audio:cue', { id: 'sfx_discovery_plate_note', position: { ...box.pos }, gain: 0.52 });
        advise(this, `caught at ${speed} m/s · best ${Math.max(speed, best)} · returns on calm`, 'good');
        returnKick(box, state.tick, 0);
        run.returning = 'waiting';
        run.launch = null;
      } else {
        d.funnelHint = flight.bent ? 'Case in the current' : 'Waiting for the surge';
        Object.assign(flight.previous, box.pos);
        return;
      }
    }
    run.line = run.launch = null;
    Object.assign(light.pos, box.pos);
    // Let the real surge subside before tossing the case back into it.
    // One launch and one catch. A pilot can intercept it anywhere in flight.
    if (run.returning === 'waiting') {
      d.funnelHint = 'Case returns on calm';
      const phase = killMachinePhase(lip, now);
      if (phase.phase !== 'calm' || phase.remainingS < 4) return;
      returnKick(box, state.tick, 80);
      run.returning = now;
    } else if (run.returning) {
      if (distXZ(box.pos, rack) < 14) {
        returnKick(box, state.tick, 0);
        run.returning = null;
      } else if (now - run.returning > 6.5) run.returning = null;
    }
    d.funnelHint = `${line} latch the empty case`;
    if (now >= this.next) advise(this, `${d.funnelHint} · ${bearing(p, box.pos)}`);
  },
};
