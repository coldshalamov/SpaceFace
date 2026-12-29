// A free current for a hand-flown approach and one survey foil available
// on request. A real tether transmits the pull. It may slacken or break.
import { distXZ, finiteXZ } from '../core/math.js';
import { queuePhysicsImpulse } from '../core/physicsAuthority.js';
import { playerBearingLetter } from '../core/playerCompass.js';
import { resolveActionLabel } from '../data/inputBindingLabels.js';
import { TRITON_WAKE as wake, wakeSlope, wakeWidth, wakeZ } from '../data/tritonWake.js';
import { SIM_TIER } from '../world/activityClassification.js';
import { activeRaceMission } from './racingSteer.js';
import { queuePlayerImpulse } from './plants/playerImpulse.js';

function pilot(state) {
  if (state.mode !== 'flight' || state.world?.currentSectorId !== wake.sectorId
      || (state.run?.kind !== 'adventure' && state.run?.kind !== 'campaign') || state.ui?.docked
      || state.nav?.autopilot?.active || state.player?.autopilot?.active || state.jump?.state === 'JUMPING') return null;
  const p = state.entities?.get(state.playerId);
  return p?.alive && !p.flags?.docked && finiteXZ(p.pos) ? p : null;
}

const mooring = Object.freeze({ x: wake.start.x - 95, z: wake.start.z });
const key = (state, action) => resolveActionLabel(state, action, { empty: action === 'brake' ? 'Brake' : 'Line' });

function foilOf(host) {
  const rig = host._wakeRig;
  const e = rig?.foil;
  return e?.alive && e.occupantGeneration === rig.life && e.data?.tritonFoil
    && host.state.entities.get(e.id) === e ? e : null;
}

export function retireWake(host) {
  const e = foilOf(host);
  host._wakeRig = null;
  if (e) host._weatherHelpers.removeEntity?.(e.id);
}

function message(host, text) {
  host.bus.emit('toast', { text: 'Wake Marker · ' + text, ttl: 5, kind: 'info' });
}

function bearing(from, to) {
  return playerBearingLetter(to.x - from.x, to.z - from.z) + ' ' + Math.ceil(distXZ(from, to)) + ' m';
}

export function offerWakeFoil(host, event) {
  const { state, _wakeRig: rig } = host;
  if (!rig || !event || event.source !== 'player-scanner' || !Number.isSafeInteger(event.seq)
      || event.seq <= rig.seq || event.seq !== host.registry.get('scanner')?._pulseSeq
      || event.simTime !== state.simTime) return;
  const p = pilot(state);
  if (!p || event.scannerId !== p.id || event.scannerGeneration !== p.occupantGeneration
      || event.pos?.x !== p.pos.x || event.pos.z !== p.pos.z || activeRaceMission(state)
      || (distXZ(p.pos, wake.start) > 330 && distXZ(p.pos, rig.marker.pos) > 320)) return;
  rig.seq = event.seq;
  if (!foilOf(host)) {
    const berth = { ...wake.start };
    const obstruction = () => state.entityList.find(e => e.alive && e.collides !== false && finiteXZ(e.pos)
      && distXZ(e.pos, berth) < 24 + (e.radius || 0));
    const blocker = obstruction();
    // A swing rock or a stray can brush a white arrow. Use the opposite
    // lip only if the central line is open and the other berth is clear.
    if (blocker && blocker !== p && distXZ(blocker.pos, berth) > 14 + (blocker.radius || 0)) {
      berth.z += blocker.pos.z < berth.z ? 16 : -16;
    }
    if (blocker && obstruction()) {
      message(host, blocker === p ? 'Back up to white ' + bearing(p.pos, mooring) + ' · pulse again.'
        : 'Cradle blocked ' + bearing(p.pos, blocker.pos) + ' · clear it and pulse again.');
      return;
    }
    const e = host._weatherHelpers.spawnEntity({
      type: 'payload', name: 'Wake foil', pos: berth, vel: { x: 0, z: 0 },
      radius: 11, mass: 88, hull: 320, hullMax: 320, collides: true, homeSectorId: wake.sectorId,
      physicsBody: { dynamic: true, radius: 11, mass: 88, ccd: true },
      data: { physicalCustodyOnly: true, masslineTetherable: true, tritonFoil: true,
        runtimeOwner: 'tritonWake', homeSectorId: wake.sectorId, displayName: 'Wake foil',
        authoredPayloadAssetId: 'pod_cargo_container', scanLabel: 'Wake foil · 88 t · ride the tow and cut at gold' },
    });
    if (!e?.alive) return;
    rig.foil = e;
    rig.life = e.occupantGeneration;
    rig.hauled = false;
  }
  const approach = distXZ(p.pos, rig.marker.pos) <= 320;
  const aim = approach ? 'Skirt the ice east · white arrows ' + bearing(p.pos, mooring)
    : distXZ(p.pos, mooring) < 85 ? 'Aim at the white fins' : 'Start at white ' + bearing(p.pos, mooring);
  message(host, aim + ' · ' + key(state, 'tether') + ' rope the foil' + (approach ? '.' : ' · cut at gold.'));
}

function foilImpulse(e, state, vx, vz, dt) {
  const dx = vx - e.vel.x, dz = vz - e.vel.z;
  const step = e.mass * Math.min(1, 150 * dt / Math.max(.01, Math.hypot(dx, dz)));
  queuePhysicsImpulse(e, { x: dx * step, z: dz * step }, { tick: state.tick, provenance: 'wake foil' });
}

function sail(host, rig, e, p, state, dt) {
  const line = state.player?.tether;
  const x = e.pos.x, z = e.pos.z;
  if (line?.active && line.targetId === e.id) {
    rig.hauled = true;
    if (!rig.drawing) {
      if (p.pos.x > x - 36 || Math.abs(p.pos.z - z) > 90 || distXZ(e.pos, wake.start) > 100) {
        if (!rig.warned) {
          rig.warned = true;
          message(host, 'Start behind the foil · ' + bearing(p.pos, mooring));
        }
        return;
      }
      rig.drawing = true;
      message(host, 'Let the foil pull · ' + key(state, 'tether') + ' cut as you reach gold.');
    }
    if (state.input?.brake) return;
    if (x < wake.start.x - 45 || x > wake.start.x + wake.length || Math.abs(z - wakeZ(x)) > wake.width) return;
    const slope = wakeSlope(x);
    const speed = (237 + (x - wake.start.x) * .12 + (p.pos.y < wake.deep ? 25 : 0)) / Math.hypot(1, slope);
    foilImpulse(e, state, speed, speed * slope + (wakeZ(x) - z) * 1.8, dt);
  } else if (rig.hauled) {
    // Return outside the main flow. Never pull an attached pilot home.
    rig.warned = rig.drawing = false;
    // A distant foil resumes when approached. Don't queue missed forces
    // or keep a remote hull hot while the pilot is at the Lab.
    const tier = e.activity?.simTier;
    if (tier && tier !== SIM_TIER.S0_EXACT && tier !== SIM_TIER.S1_NEAR) return;
    const dx = wake.start.x - x;
    const dz = wake.start.z - z - 340 * Math.min(1, Math.max(0, -dx / 300));
    if (Math.hypot(dx, dz, e.vel.x, e.vel.z) < .5) {
      foilImpulse(e, state, 0, 0, dt);
      rig.hauled = false;
      return;
    }
    const factor = Math.min(1.5, 130 / Math.max(1, Math.hypot(dx, dz)));
    foilImpulse(e, state, dx * factor, dz * factor, dt);
  }
}

export function releaseWakeFoil(host, event) {
  const { state, _wakeRig: rig } = host;
  if (!rig?.drawing || event?.targetId == null || event.targetId !== foilOf(host)?.id) return;
  const p = pilot(state);
  if (p && rig.riding && p.pos.x >= wake.start.x + wake.cut && p.pos.x <= wake.start.x + wake.length
      && !activeRaceMission(state)) {
    const speed = Math.round(Math.hypot(p.vel.x, p.vel.z));
    message(host, speed + ' m/s · ' + key(state, 'brake') + ' brake for Wake Lab.');
  }
}

export function updateTritonWake(host, state, dt) {
  const p = pilot(state);
  let rig = host._wakeRig;
  if (!p || (!rig?.hauled && distXZ(p.pos, wake.start) > 1550) || activeRaceMission(state)) {
    if (rig) { rig.pilot = null; rig.riding = false; }
    return;
  }
  if (!rig) {
    // The chart record remains while the beacon's render body is culled.
    const marker = state.world.activeSector?.pois?.find(row => row.poiId === wake.poiId);
    if (!finiteXZ(marker?.pos)) return;
    rig = host._wakeRig = { marker, seq: 0 };
    // A Continue can restore a body still cited by an active stunt. Adopt
    // that life once, before a scan can create a second foil.
    const e = state.entityList?.find(e => e.alive && e.type === 'payload' && e.data?.tritonFoil
      && e.data.runtimeOwner === 'tritonWake' && e.data.homeSectorId === wake.sectorId);
    if (e) {
      rig.foil = e;
      rig.life = e.occupantGeneration;
      rig.hauled = true;
      rig.drawing = state.player?.tether?.active && state.player.tether.targetId === e.id && e.vel.x > 28;
    }
  }
  const foil = foilOf(host);
  if (!foil && rig.foil) {
    rig.foil = null;
    rig.hint = rig.hauled = rig.drawing = false;
  }
  if (foil) sail(host, rig, foil, p, state, dt);
  else if (!rig.hint && (distXZ(p.pos, rig.marker.pos) < 290 || distXZ(p.pos, wake.start) < 290)) {
    rig.hint = true;
    const scan = resolveActionLabel(state, 'scanPulse', { empty: 'Scan' });
    const direction = distXZ(p.pos, mooring) < 75 ? 'coast into blue' : 'enter at white ' + bearing(p.pos, mooring);
    message(host, scan + ' pulse for a tow · ' + direction);
  }
  const { x, z } = p.pos;
  if (rig.pilot !== p || rig.generation !== p.occupantGeneration || state.tick !== rig.tick + 1
      || (x - rig.x) ** 2 + (z - rig.z) ** 2 > 90 ** 2) {
    rig.riding = false;
  } else if (rig.x < wake.start.x && x >= wake.start.x) {
    const at = rig.z + (z - rig.z) * (wake.start.x - rig.x) / (x - rig.x);
    rig.riding = Math.abs(at - wake.start.z) < wake.width && p.vel.x > 28;
  }
  rig.pilot = p;
  rig.generation = p.occupantGeneration;
  rig.tick = state.tick;
  rig.x = x;
  rig.z = z;
  if (!rig.riding) return;
  const off = wakeZ(x) - z;
  if (state.input?.brake || p.vel.x <= 5 || Math.abs(off) > wakeWidth(x)
      || p.pos.y > 28 || p.pos.y < -90 || x > wake.start.x + wake.length) {
    rig.riding = false;
    return;
  }
  const slope = wakeSlope(x) + off / wake.width;
  const push = (p.pos.y < wake.deep ? 80 : 60) * dt / Math.hypot(1, slope);
  queuePlayerImpulse(state, p, push, push * slope, 'triton_wake', { continuous: true, dt });
}
