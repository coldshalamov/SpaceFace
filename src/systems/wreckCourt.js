// Wreck Court session. Player verbs operate on a materialized incident.
// Money, heat, and world facts are intents on the ruling. This module does not
// write credits, law, reputation, or the save envelope.
//
// Offline reconstruction fixtures retain their historical verbs. The production
// host below observes the normal flight/physics owners and never replays motion.

import { DT, ageFromTemperature, temperatureFromAge, bodyVisible, backIntegratePoint } from '../data/wreckCourt/physics.js';
import { WRECK_COURT_PLACES } from '../data/wreckCourt/places.js';
import { hash32 } from '../core/rng.js';
import { WEAPONS } from '../data/weapons.js';
import { FACTION_BY_ID } from '../data/factions.js';
import { queuePhysicsImpulse } from '../core/physicsAuthority.js';
import {
  ballisticFit,
  closestApproach,
  deflagrationFit,
  ejectionFit,
  headingRateFit,
  mirrorFit,
  pointMassFit,
  tangentScore,
} from '../data/wreckCourt/reconstruct.js';
import { evaluateHypothesis, publicHypothesis } from '../data/wreckCourt/support.js';
import {
  WRECK_COURT_ENTRY_CASE,
  WRECK_COURT_FIELD_MANUAL,
  WRECK_COURT_SCHEMA_VERSION,
  materializeCase,
  caseDef,
  WRECK_COURT_CASE_IDS,
} from '../data/wreckCourt/index.js';

const GRAPPLE_RANGE = 280;
const TOW_FORCE = 16000;
const ASSAY_RANGE = 18;

function cloneBody(body) {
  return {
    ...body,
    scar: body.scar ? { ...body.scar, faces: (body.scar.faces || []).map((f) => ({ ...f })) } : null,
    cargo: body.cargo ? { ...body.cargo } : null,
    magazine: body.magazine ? { ...body.magazine } : null,
  };
}

function findBody(session, id) {
  return session.bodies.find((b) => b.id === id) || null;
}

function revealed(session, body) {
  return !!(body && (session.revealed[body.id] || bodyVisible(body, session.player, session.bodies)));
}

function refreshRevealed(session) {
  for (const body of session.bodies) {
    if (body.departed) continue;
    if (bodyVisible(body, session.player, session.bodies)) session.revealed[body.id] = true;
  }
}

function measurement(session, id, record) {
  if (session.live) record.sampleTime = session.simTime;
  session.notebook.measurements[id] = record;
  return record;
}

function publicBody(session, body) {
  const known = !!session.revealed[body.id];
  if (!known || body.departed) return null;
  return {
    id: body.id,
    entityId: body.entityId ?? null,
    variant: body.variant,
    x: body.x,
    z: body.z,
    heading: body.heading,
    radius: body.radius,
    destroyed: !!body.destroyed,
    historySpoiled: !!body.historySpoiled,
    role: body.role,
    stamp: body.stamp || null,
  };
}

function evidenceScene(session) {
  return {
    bodies: session.bodies.map((b) => publicBody(session, b)).filter(Boolean),
  };
}

function strippedHypothesis(h) {
  return { id: h.id, statement: h.statement, requires: h.requires, falsifiedBy: h.falsifiedBy };
}

export function listCourtCases() {
  return WRECK_COURT_CASE_IDS.slice();
}

export function openCourt({ caseId, seed }) {
  const scene = materializeCase(caseId, seed);
  const session = {
    schema: WRECK_COURT_SCHEMA_VERSION,
    caseId: scene.caseId,
    seed: scene.seed,
    title: scene.title,
    access: scene.access,
    briefing: scene.briefing,
    uncertainty: scene.uncertainty,
    presentTime: scene.presentTime,
    assayPoints: scene.assayPoints.map((p) => ({ ...p })),
    player: { ...scene.playerStart },
    bodies: scene.bodies.map(cloneBody),
    hypotheses: scene.hypotheses.slice(),
    revealed: Object.create(null),
    grappled: null,
    simTime: 0,
    notebook: { measurements: Object.create(null) },
    actionLog: [],
    ruling: null,
    _truth: scene.truth,
  };
  refreshRevealed(session);
  return session;
}

export function proofTruth(session) {
  return {
    caseId: session.caseId,
    seed: session.seed,
    cause: session._truth.cause,
    plausibleWrong: session._truth.plausibleWrong,
    uncertainty: session._truth.uncertainty,
    events: session._truth.events.map((e) => ({ ...e })),
    presentTime: session._truth.presentTime,
  };
}

export function publicView(session) {
  refreshRevealed(session);
  const bodies = [];
  const rumors = [];
  for (const body of session.bodies) {
    const row = publicBody(session, body);
    if (!row) continue;
    bodies.push(row);
    if (body.flavor) rumors.push({ bodyId: body.id, text: body.flavor });
  }
  return {
    caseId: session.caseId,
    seed: session.seed,
    title: session.title,
    access: session.access,
    briefing: session.briefing,
    uncertainty: session.uncertainty,
    fieldManual: WRECK_COURT_FIELD_MANUAL,
    verbs: session.live ? ['scan', 'compare', 'bringPod', 'reconstruct', 'file'] : ['scan', 'position', 'grapple', 'release', 'tow', 'compare', 'moveObstruction', 'bringPod', 'reconstruct', 'file'],
    player: { x: session.player.x, z: session.player.z },
    bodies,
    assayPoints: session.assayPoints.map((p) => ({ ...p })),
    hypotheses: session.hypotheses.map(publicHypothesis),
    grappled: session.grappled,
    simTime: session.simTime,
    ruling: session.ruling ? { ...session.ruling, intents: session.ruling.intents } : null,
    rumors,
  };
}

export function notebook(session) {
  return JSON.parse(JSON.stringify(session.notebook));
}

export function supportReport(session, hypothesisId) {
  const hypothesis = session.hypotheses.find((h) => h.id === hypothesisId);
  if (!hypothesis) return { id: hypothesisId, supported: false, contradicted: false, missing: ['unknown claim'] };
  return evaluateHypothesis(strippedHypothesis(hypothesis), session.notebook, evidenceScene(session));
}

export function supportedClaims(session) {
  return session.hypotheses
    .map((h) => evaluateHypothesis(strippedHypothesis(h), session.notebook, evidenceScene(session)))
    .filter((row) => row.supported)
    .map((row) => row.id);
}

function fail(error) {
  return { ok: false, error };
}

function scanVisual(body) {
  return {
    variant: body.variant,
    damaged: body.integrity < 0.9 || !!(body.scar),
    dead: body.integrity <= 0 || !!body.destroyed,
    heading: body.heading,
    group: body.transponderGroup,
    turrets: !!body.turrets,
    transponderHostile: !!body.transponderHostile,
    volatile: !!body.volatile,
    sealedCargo: !!(body.cargo && body.cargo.sealed),
    scar: body.scar ? { nx: body.scar.nx, nz: body.scar.nz } : null,
  };
}

function scanStructure(session, body) {
  const faces = [];
  const scar = body.scar;
  if (scar) {
    for (const face of scar.faces || []) {
      const dx = session.player.x - body.x;
      const dz = session.player.z - body.z;
      if (face.nx * dx + face.nz * dz > 0) faces.push({ kind: face.kind, nx: face.nx, nz: face.nz });
    }
  }
  const station = session.bodies.find((b) => b.variant === 'wc_station' && !b.destroyed);
  let facesStation = false;
  if (station && scar && station.id !== body.id) {
    const dx = station.x - body.x;
    const dz = station.z - body.z;
    const dl = Math.hypot(dx, dz) || 1;
    const nl = Math.hypot(scar.nx, scar.nz) || 1;
    facesStation = (scar.nx / nl) * (dx / dl) + (scar.nz / nl) * (dz / dl) > 0.65;
  }
  return {
    faces,
    hasGroove: faces.some((f) => f.kind === 'groove'),
    facesStation,
    hasPlate: body.variant === 'wc_plate',
    nx: scar ? scar.nx : null,
    nz: scar ? scar.nz : null,
  };
}

function rememberStructure(session, body, data) {
  const id = `scan:${body.id}:structure`;
  const prior = session.notebook.measurements[id];
  if (!prior) {
    return measurement(session, id, { id, kind: 'scan', mode: 'structure', targetId: body.id, spoiled: false, data });
  }
  const faces = prior.data.faces.slice();
  for (const face of data.faces) {
    if (!faces.some((f) => f.kind === face.kind && f.nx === face.nx && f.nz === face.nz)) faces.push(face);
  }
  prior.data = {
    ...prior.data,
    ...data,
    faces,
    hasGroove: prior.data.hasGroove || data.hasGroove,
    facesStation: prior.data.facesStation || data.facesStation,
  };
  return prior;
}

function doScan(session, targetId, mode) {
  const body = findBody(session, targetId);
  if (!body) return fail('missing_body');
  if (!revealed(session, body)) return fail('not_visible');
  if (body.destroyed && mode !== 'visual') return fail('destroyed');
  if (mode === 'spectro' && body.volatile && !body.destroyed) {
    if (session.live && !body.liveSpectroDamage) return fail('destructive_scan_requires_live_damage');
    body.destroyed = true;
    body.historySpoiled = true;
    body.cargo = null;
    const id = `scan:${body.id}:spectro`;
    const record = measurement(session, id, {
      id, kind: 'scan', mode, targetId: body.id, spoiled: true,
      data: { cooked: true, material: null },
    });
    return { ok: true, measurement: record, destroyed: body.id };
  }
  if (mode === 'trajectory') {
    const id = `scan:${body.id}:trajectory`;
    const prior = session.notebook.measurements[id];
    if (prior && !prior.spoiled) return { ok: true, measurement: prior };
    const rock = session.bodies.find((b) => b.variant === 'wc_rock' && !b.destroyed);
    const spoiled = !!body.historySpoiled;
    const data = spoiled
      ? { spoiled: true, vx: null, vz: null }
      : {
        spoiled: false,
        x: body.x,
        z: body.z,
        vx: body.vx,
        vz: body.vz,
        tangent: rock ? tangentScore(body, body, rock) : null,
      };
    if (!spoiled) body.trajectoryLocked = true;
    const record = measurement(session, id, { id, kind: 'scan', mode, targetId: body.id, spoiled, data });
    return { ok: true, measurement: record };
  }
  if (mode === 'structure') {
    const record = rememberStructure(session, body, scanStructure(session, body));
    return { ok: true, measurement: record };
  }
  const id = `scan:${body.id}:${mode}`;
  const prior = session.notebook.measurements[id];
  if (prior) return { ok: true, measurement: prior };
  let data = null;
  if (mode === 'visual') data = scanVisual(body);
  else if (mode === 'spectro') data = { material: body.scar ? body.scar.material : null, cooked: false,
    ...(body.claimShot ? { signature: `${body.claimShot.name}: ${body.claimShot.weaponName}`,
      sample: { x: body.x, z: body.z, vx: body.vx, vz: body.vz } } : {}) };
  else if (mode === 'mass') data = { mass: body.mass, mu: body.mu || 0 };
  else if (mode === 'thermal') data = { temperature: body.temperature, age: ageFromTemperature(body.temperature) };
  else if (mode === 'magazine') {
    if (!body.magazine) data = { present: false, remaining: null, capacity: null, unfired: false };
    else {
      data = {
        present: true,
        remaining: body.magazine.remaining,
        capacity: body.magazine.capacity,
        unfired: body.magazine.remaining === body.magazine.capacity,
      };
    }
  } else if (mode === 'signal') data = { group: body.transponderGroup, looped: false };
  else if (mode === 'fuel') data = { remaining: body.fuel, capacity: body.fuelCapacity };
  else return fail('bad_mode');
  const record = measurement(session, id, { id, kind: 'scan', mode, targetId: body.id, spoiled: false, data });
  return { ok: true, measurement: record };
}

function doPosition(session, x, z) {
  if (!Number.isFinite(x) || !Number.isFinite(z)) return fail('bad_position');
  const dist = Math.hypot(x - session.player.x, z - session.player.z);
  session.player.x = x;
  session.player.z = z;
  session.simTime += dist / 80;
  refreshRevealed(session);
  return { ok: true };
}

function crushCheck(session, mover) {
  const crushed = [];
  for (const other of session.bodies) {
    if (other.id === mover.id || other.destroyed || other.departed || other.fixed) continue;
    const dist = Math.hypot(other.x - mover.x, other.z - mover.z);
    if (dist > mover.radius + other.radius) continue;
    const rel = Math.hypot(mover.vx - other.vx, mover.vz - other.vz);
    if (rel > 8 && (other.crushable || other.fragile)) {
      other.destroyed = true;
      other.historySpoiled = true;
      crushed.push(other.id);
    }
  }
  return crushed;
}

function doTow(session, targetId, heading, seconds) {
  const body = findBody(session, targetId);
  if (!body) return fail('missing_body');
  if (body.destroyed) return fail('destroyed');
  if (body.fixed || body.mass > 20000) return fail('too_massive');
  if (!revealed(session, body)) return fail('not_visible');
  const dist = Math.hypot(body.x - session.player.x, body.z - session.player.z);
  if (session.grappled !== body.id && dist > GRAPPLE_RANGE) return fail('out_of_range');
  session.grappled = body.id;
  const accel = TOW_FORCE / body.mass;
  const steps = Math.max(1, Math.round((seconds || 1) / DT));
  const crushed = [];
  for (let i = 0; i < steps; i += 1) {
    body.vx += Math.cos(heading) * accel * DT;
    body.vz += Math.sin(heading) * accel * DT;
    body.x += body.vx * DT;
    body.z += body.vz * DT;
    crushed.push(...crushCheck(session, body));
  }
  session.simTime += steps * DT;
  if (!body.trajectoryLocked) body.historySpoiled = true;
  refreshRevealed(session);
  return { ok: true, crushed: [...new Set(crushed)], spoiled: body.historySpoiled };
}

function doCompare(session, aId, bId) {
  const a = session.notebook.measurements[`scan:${aId}:trajectory`];
  const b = session.notebook.measurements[`scan:${bId}:trajectory`];
  if (!a || !b) return fail('need_trajectory');
  const id = aId < bId ? `compare:${aId}:${bId}` : `compare:${bId}:${aId}`;
  if (a.spoiled || b.spoiled || a.data.spoiled || b.data.spoiled) {
    const record = measurement(session, id, { id, kind: 'compare', spoiled: true, data: { spoiled: true } });
    return { ok: true, measurement: record };
  }
  const left = session.live ? sampleOf(session, aId) : a.data;
  const right = session.live ? sampleOf(session, bId) : b.data;
  if (!left || !right) return fail('sampling_window_expired');
  const fit = closestApproach(left, right);
  const record = measurement(session, id, {
    id, kind: 'compare', spoiled: false,
    data: { ...fit, sigma: 2.5 },
  });
  return { ok: true, measurement: record };
}

function sampleOf(session, id) {
  const traj = session.notebook.measurements[`scan:${id}:trajectory`];
  const mass = session.notebook.measurements[`scan:${id}:mass`];
  const thermal = session.notebook.measurements[`scan:${id}:thermal`];
  if (!traj || traj.spoiled || traj.data.spoiled) return null;
  const sample = {
    id,
    x: traj.data.x,
    z: traj.data.z,
    vx: traj.data.vx,
    vz: traj.data.vz,
    mass: mass && Number.isFinite(mass.data.mass) ? mass.data.mass : null,
    age: thermal ? thermal.data.age : null,
  };
  if (session.live) {
    // A pilot samples moving debris at different times. Align recorded readings
    // to the opening epoch before comparing or fitting them; never move live bodies.
    const elapsed = Math.max(0, (traj.sampleTime ?? session.openedAt) - session.openedAt);
    if (elapsed > 360) return null;
    const grav = Object.values(session.notebook.measurements).find((m) => m.mode === 'mass' && m.data?.mu > 0);
    const source = grav && findBody(session, grav.targetId);
    if (source && source.fixed) {
      const aligned = backIntegratePoint(sample, elapsed, { x: source.x, z: source.z, mu: grav.data.mu, soft: Math.max(50, source.radius) });
      Object.assign(sample, { x: aligned.x, z: aligned.z, vx: aligned.vx, vz: aligned.vz });
    } else { sample.x -= sample.vx * elapsed; sample.z -= sample.vz * elapsed; }
    if (Number.isFinite(sample.age)) sample.age = Math.max(0, sample.age - ((thermal.sampleTime ?? session.openedAt) - session.openedAt));
  }
  return sample;
}

function doReconstruct(session, action) {
  const ids = action.targetIds || [];
  const samples = ids.map((id) => sampleOf(session, id)).filter(Boolean);
  const group = action.group || null;
  let data = null;
  if (action.model === 'ballistic') data = { ...ballisticFit(samples), group };
  else if (action.model === 'heading_rate') data = { ...headingRateFit(samples), group };
  else if (action.model === 'deflagration') data = { ...deflagrationFit(samples), group };
  else if (action.model === 'ejection') {
    const pod = sampleOf(session, action.podId);
    data = { ...ejectionFit(pod, samples), group };
  } else if (action.model === 'point_mass') {
    const gravScan = Object.values(session.notebook.measurements).find((m) => m.mode === 'mass' && m.data && m.data.mu > 0);
    const gravBody = gravScan ? findBody(session, gravScan.targetId) : null;
    const gravity = gravBody ? { mu: gravBody.mu, x: gravBody.x, z: gravBody.z, soft: Math.max(50, gravBody.radius) } : null;
    data = { ...pointMassFit(samples, gravity), group };
  } else if (action.model === 'mirror') {
    const plate = findBody(session, action.mirrorId);
    const struct = session.notebook.measurements[`scan:${action.mirrorId}:structure`];
    const frag = sampleOf(session, action.fragmentId);
    const shooter = sampleOf(session, action.shooterId);
    if (!frag || !struct || !struct.data || !plate) return fail('need_plate');
    data = {
      ...mirrorFit({ ...frag, shooter }, { x: plate.x, z: plate.z, nx: struct.data.nx, nz: struct.data.nz }),
      group,
    };
  } else return fail('bad_model');
  const id = `reconstruct:${action.model}:${group || action.fragmentId || action.podId || ids.slice().sort().join('+')}`;
  const record = measurement(session, id, { id, kind: 'reconstruct', spoiled: false, data });
  return { ok: true, measurement: record };
}

function doBringPod(session, targetId, assayId) {
  const body = findBody(session, targetId);
  const assay = session.assayPoints.find((p) => p.id === assayId);
  if (!body) return fail('missing_body');
  if (!assay) return fail('missing_assay');
  if (body.destroyed) return fail('destroyed');
  if (!body.cargo) return fail('not_cargo');
  if (!revealed(session, body)) return fail('not_visible');
  const near = Math.hypot(body.x - session.player.x, body.z - session.player.z);
  if (near > GRAPPLE_RANGE) return fail('out_of_range');
  if (session.live) {
    if (Math.hypot(assay.x - body.x, assay.z - body.z) > ASSAY_RANGE || Math.hypot(body.vx, body.vz) > 8 || (body.assayHold || 0) < 0.3) return fail('tow_to_assay');
    const id = `assay:${body.id}:${assay.id}`;
    if (session.notebook.measurements[id]) return { ok: true, measurement: session.notebook.measurements[id] };
    const data = { declared: body.cargo.declared, actual: body.cargo.actual, mismatch: body.cargo.declared !== body.cargo.actual };
    body.cargo = { ...body.cargo, sealed: false };
    return { ok: true, measurement: measurement(session, id, { id, kind: 'assay', targetId: body.id, spoiled: false, data }) };
  }
  session.grappled = body.id;
  const stepsCap = Math.round(45 / DT);
  for (let i = 0; i < stepsCap; i += 1) {
    const dx = assay.x - body.x;
    const dz = assay.z - body.z;
    const dist = Math.hypot(dx, dz) || 1;
    if (dist < ASSAY_RANGE) break;
    const heading = Math.atan2(dz, dx);
    const accel = TOW_FORCE / body.mass;
    body.vx += Math.cos(heading) * accel * DT;
    body.vz += Math.sin(heading) * accel * DT;
    // Damp so the pod arrives instead of orbiting the buoy.
    // The old 30 Hz step multiplied by 0.9; keep that rate on the sim clock.
    const damp = Math.pow(0.9, DT / (1 / 30));
    body.vx *= damp;
    body.vz *= damp;
    body.x += body.vx * DT;
    body.z += body.vz * DT;
    session.simTime += DT;
  }
  if (!body.trajectoryLocked) body.historySpoiled = true;
  const dist = Math.hypot(assay.x - body.x, assay.z - body.z);
  if (dist > ASSAY_RANGE) return fail('assay_not_reached');
  body.vx = 0;
  body.vz = 0;
  const data = {
    declared: body.cargo.declared,
    actual: body.cargo.actual,
    mismatch: body.cargo.declared !== body.cargo.actual,
  };
  body.cargo = { ...body.cargo, sealed: false };
  const id = `assay:${body.id}:${assay.id}`;
  const record = measurement(session, id, { id, kind: 'assay', targetId: body.id, spoiled: false, data });
  return { ok: true, measurement: record };
}

function applyEffects(session, effects) {
  for (const effect of effects || []) {
    if (effect.kind === 'stamp') {
      const body = findBody(session, effect.targetId);
      if (body && !body.destroyed) body.stamp = effect.stamp;
    } else if (effect.kind === 'depart') {
      const body = findBody(session, effect.targetId);
      if (!body || body.destroyed || body.fixed) continue;
      if (session.live) { body.departure = { heading: effect.heading, remaining: effect.seconds || 4 }; body.departedOrder = true; continue; }
      const accel = 6;
      const steps = Math.round((effect.seconds || 4) / DT);
      for (let i = 0; i < steps; i += 1) {
        body.vx += Math.cos(effect.heading) * accel * DT;
        body.vz += Math.sin(effect.heading) * accel * DT;
        body.x += body.vx * DT;
        body.z += body.vz * DT;
      }
      body.departedOrder = true;
    }
  }
}

function doFile(session, hypothesisId) {
  if (session.receipt || session.ruling && session.ruling.status === 'accepted') return fail('already_ruled');
  const hypothesis = session.hypotheses.find((h) => h.id === hypothesisId);
  if (!hypothesis) return fail('unknown_claim');
  const report = evaluateHypothesis(strippedHypothesis(hypothesis), session.notebook, evidenceScene(session));
  if (!report.supported) {
    session.ruling = {
      status: 'unaccepted',
      hypothesisId,
      statement: hypothesis.statement,
      situation: 'The filing does not close on the evidence in hand. The wrecks stay as they are.',
      intents: {
        economy: { type: 'credit', amount: 0, payee: 'none', reason: `${session.caseId}:unaccepted` },
        heat: null,
        worldFacts: [],
      },
    };
    if (hypothesis.insurance && session.notebook.measurements[`reconstruct:ballistic:${hypothesis.id}`]) {
      session.ruling.insurance = { ...hypothesis.insurance, fraud: true };
      session.ruling.situation = 'The shot path or cooling age conflicts with the claim. Insurance refuses payment and issues a fraud warrant against you.';
    }
    return { ok: true, ruling: session.ruling };
  }
  const cons = hypothesis.consequence;
  applyEffects(session, cons.effects);
  session.ruling = {
    status: 'accepted',
    ...(hypothesis.insurance ? { insurance: { ...hypothesis.insurance, fraud: false } } : {}),
    hypothesisId,
    statement: hypothesis.statement,
    situation: cons.situation,
    intents: {
      economy: { type: 'credit', amount: cons.payout_cr, payee: cons.payee, reason: `${session.caseId}:${hypothesisId}` },
      heat: cons.heat ? { ...cons.heat } : null,
      worldFacts: (cons.worldFacts || []).map((f) => ({ ...f })),
    },
  };
  refreshRevealed(session);
  return { ok: true, ruling: session.ruling };
}

export function act(session, action, opts = {}) {
  if (!action || !action.verb) return fail('bad_action');
  if (session.live && ['position', 'grapple', 'release', 'tow', 'moveObstruction'].includes(action.verb)) return fail('use_flight_controls');
  if (session.ruling && session.ruling.status === 'accepted' && action.verb !== 'file') {
    // The scene may still be read. Further tows after a ruling would be a second case.
  }
  let result;
  if (action.verb === 'scan') result = doScan(session, action.targetId, action.mode);
  else if (action.verb === 'position') result = doPosition(session, action.x, action.z);
  else if (action.verb === 'grapple') {
    const body = findBody(session, action.targetId);
    if (!body || !revealed(session, body)) result = fail('not_visible');
    else if (Math.hypot(body.x - session.player.x, body.z - session.player.z) > GRAPPLE_RANGE) result = fail('out_of_range');
    else {
      session.grappled = body.id;
      result = { ok: true, grappled: body.id };
    }
  } else if (action.verb === 'release') {
    session.grappled = null;
    result = { ok: true };
  } else if (action.verb === 'tow' || action.verb === 'moveObstruction') {
    result = doTow(session, action.targetId, action.heading, action.seconds || 4);
  } else if (action.verb === 'compare') result = doCompare(session, action.targetA, action.targetB);
  else if (action.verb === 'bringPod') result = doBringPod(session, action.targetId, action.assayId);
  else if (action.verb === 'reconstruct') result = doReconstruct(session, action);
  else if (action.verb === 'file') result = doFile(session, action.hypothesisId);
  else result = fail('bad_verb');
  if (result.ok && opts.record !== false) {
    session.actionLog.push(JSON.parse(JSON.stringify(action)));
  }
  return result;
}

export function serializeCourt(session) {
  if (session.live) return { v: 2, session: JSON.parse(JSON.stringify(session)) };
  return {
    v: WRECK_COURT_SCHEMA_VERSION,
    caseId: session.caseId,
    seed: session.seed,
    actions: session.actionLog.map((a) => ({ ...a })),
  };
}

export function restoreCourt(blob) {
  if (blob?.v === 2) {
    const raw = blob.session;
      if (!raw?.live || !caseDef(raw.caseId) || typeof raw.uid !== 'string' || !Number.isFinite(raw.simTime) || !Number.isFinite(raw.openedAt)
        || !Array.isArray(raw.bodies) || !Array.isArray(raw.assayPoints) || !Array.isArray(raw.actionLog) || !raw.notebook?.measurements || !raw.revealed) throw new Error('bad live wreck court save');
    const session = openCourt({ caseId: raw.caseId, seed: raw.seed });
    if (raw.bodies.length !== session.bodies.length || raw.bodies.some((b) => !session.bodies.some((s) => s.id === b.id)
      || ![b.x, b.z, b.vx, b.vz].every(Number.isFinite))) throw new Error('bad live wreck court bodies');
    Object.assign(session, JSON.parse(JSON.stringify(raw)), { hypotheses: session.hypotheses, _truth: session._truth });
    for (const body of session.bodies) if (body.claimShot) addInsuranceHypothesis(session, body);
    return session;
  }
  if (!blob || blob.v !== WRECK_COURT_SCHEMA_VERSION) throw new Error('bad wreck court save');
  const session = openCourt({ caseId: blob.caseId, seed: blob.seed });
  for (const action of blob.actions || []) act(session, action, { record: true });
  return session;
}

function ringPoints(session) {
  const points = [];
  for (const body of session.bodies) {
    if (body.departed || body.destroyed) continue;
    if (!body.occults && body.radius < 24) continue;
    const steps = body.occults ? 10 : 6;
    for (let i = 0; i < steps; i += 1) {
      const a = (i / steps) * Math.PI * 2;
      const dist = body.radius + 90;
      points.push({ x: body.x + Math.cos(a) * dist, z: body.z + Math.sin(a) * dist });
    }
  }
  return points;
}

const SCAN_MODES = ['visual', 'thermal', 'trajectory', 'mass', 'structure', 'magazine', 'signal', 'fuel'];

function scanVisible(session, modes, spectro) {
  refreshRevealed(session);
  for (const body of session.bodies) {
    if (!session.revealed[body.id] || body.destroyed) continue;
    for (const mode of modes) act(session, { verb: 'scan', targetId: body.id, mode });
    if (spectro && !body.volatile) act(session, { verb: 'scan', targetId: body.id, mode: 'spectro' });
  }
}

function reconstructFromNotebook(session) {
  for (const body of session.bodies) {
    const shot = body.claimShot;
    const scar = session.notebook.measurements[`scan:${body.id}:spectro`];
    const thermal = session.notebook.measurements[`scan:${body.id}:thermal`];
    if (!shot || !scar?.data.sample || !thermal) continue;
    const elapsed = scar.sampleTime - shot.at;
    const fit = ballisticFit([{ ...scar.data.sample, mass: body.mass },
      { x: shot.x + shot.vx * elapsed, z: shot.z + shot.vz * elapsed, vx: shot.vx, vz: shot.vz, mass: 1 }]);
    const thermalElapsed = thermal.sampleTime - shot.at;
    const id = `reconstruct:ballistic:insurance:${body.id}`;
    measurement(session, id, { id, kind: 'reconstruct', spoiled: false, data: { ...fit,
      group: `insurance:${body.id}`, originError: Math.abs(-fit.originT - elapsed),
      thermalError: Number.isFinite(thermal.data.age) ? Math.abs(thermal.data.age - thermalElapsed) : Infinity } });
  }
  const groups = new Map();
  for (const m of Object.values(session.notebook.measurements)) {
    if (m.kind !== 'scan' || m.mode !== 'signal' || !m.data || !m.data.group) continue;
    if (!groups.has(m.data.group)) groups.set(m.data.group, []);
    groups.get(m.data.group).push(m.targetId);
  }
  for (const [group, ids] of groups) {
    const unique = [...new Set(ids)];
    if (unique.length >= 2) {
      act(session, { verb: 'reconstruct', model: 'ballistic', targetIds: unique, group });
    }
    if (group === 'vent' && unique.length >= 4) {
      act(session, { verb: 'reconstruct', model: 'heading_rate', targetIds: unique, group });
      act(session, { verb: 'reconstruct', model: 'point_mass', targetIds: unique, group });
    }
    if (group === 'train' && unique.length >= 3) {
      act(session, { verb: 'reconstruct', model: 'deflagration', targetIds: unique, group });
    }
  }
  const pods = [];
  for (const m of Object.values(session.notebook.measurements)) {
    if (m.kind === 'scan' && m.mode === 'visual' && m.data && m.data.sealedCargo) pods.push(m.targetId);
  }
  for (const [group, ids] of groups) {
    if (ids.length < 3 || group === 'vent' || group === 'train' || group === 'decoy') continue;
    for (const podId of pods) {
      act(session, { verb: 'reconstruct', model: 'ejection', podId, targetIds: [...new Set(ids)], group });
    }
  }
  const trajIds = Object.values(session.notebook.measurements)
    .filter((m) => m.kind === 'scan' && m.mode === 'trajectory' && !m.spoiled)
    .map((m) => m.targetId);
  for (let i = 0; i < trajIds.length; i += 1) {
    for (let k = i + 1; k < trajIds.length; k += 1) {
      act(session, { verb: 'compare', targetA: trajIds[i], targetB: trajIds[k] });
    }
  }
  const plates = session.bodies.filter((b) => b.variant === 'wc_plate' && session.revealed[b.id]);
  const guns = session.bodies.filter((b) => b.turrets && session.revealed[b.id] && !b.destroyed);
  const rounds = session.bodies.filter((b) => b.variant === 'wc_round' && session.revealed[b.id]);
  for (const plate of plates) {
    for (const round of rounds) {
      for (const gun of guns) {
        act(session, {
          verb: 'reconstruct',
          model: 'mirror',
          mirrorId: plate.id,
          fragmentId: round.id,
          shooterId: gun.id,
          group: `${round.id}:${gun.id}`,
        });
      }
    }
  }
}

function bringSealedPods(session) {
  const assay = session.assayPoints[0];
  if (!assay) return;
  for (const m of Object.values(session.notebook.measurements)) {
    if (m.kind !== 'scan' || m.mode !== 'visual' || !m.data || !m.data.sealedCargo) continue;
    const body = findBody(session, m.targetId);
    if (!body || body.destroyed || !body.cargo) continue;
    act(session, { verb: 'position', x: body.x + body.radius + 30, z: body.z + 20 });
    act(session, { verb: 'bringPod', targetId: body.id, assayId: assay.id });
  }
}

/**
 * A player who only looks, from the published start, and files the one claim
 * those looks support. No per-case script.
 */
export function visualOnlyFiling(session) {
  scanVisible(session, ['visual'], false);
  const supported = supportedClaims(session);
  if (supported.length === 1) act(session, { verb: 'file', hypothesisId: supported[0] });
  return { supported, ruling: session.ruling };
}

/**
 * A player who walks the scene, samples every non-destructive instrument,
 * and files the one claim the notebook supports. Uses only act() and the
 * public notebook. No truth metadata.
 */
export function carefulInvestigation(session) {
  for (const point of ringPoints(session)) {
    act(session, { verb: 'position', x: point.x, z: point.z });
    scanVisible(session, SCAN_MODES, true);
  }
  scanVisible(session, SCAN_MODES, true);
  bringSealedPods(session);
  reconstructFromNotebook(session);
  const supported = supportedClaims(session);
  if (supported.length === 1) act(session, { verb: 'file', hypothesisId: supported[0] });
  return { supported, ruling: session.ruling };
}

/**
 * RC-22 — what a filed ruling on this case can disburse, as a min–max over the authored
 * hypothesis payouts. A filing that pays nothing is a declined claim, not a settlement, so the
 * range only counts positive payouts. This is presentation over the same consequence table
 * doFile settles from — it never changes what a ruling pays.
 */
export function settlementRangeForCase(caseIdOrDef) {
  const def = typeof caseIdOrDef === 'object' ? caseIdOrDef : caseDef(caseIdOrDef);
  const payouts = (def && Array.isArray(def.hypotheses) ? def.hypotheses : [])
    .map((h) => Number(h && h.consequence && h.consequence.payout_cr))
    .filter((n) => Number.isFinite(n) && n > 0);
  if (!payouts.length) return null;
  return { min: Math.min(...payouts), max: Math.max(...payouts) };
}

const COURT_OFFER_SUMMARY_BASE = 'Read the wreckage in place. File the claim the bodies support.';

/**
 * The settlement presentation the contracts card quotes for a case: the dossier sentence and the
 * risk-note fragment both name the same range so the card says what the court pays without
 * paying anything on acceptance (reward_cr stays 0; the ruling is the only writer of credits).
 */
export function courtOfferPresentation(caseIdOrDef) {
  const range = settlementRangeForCase(caseIdOrDef);
  const text = range
    ? `${range.min.toLocaleString('en-US')}–${range.max.toLocaleString('en-US')} cr`
    : null;
  return {
    range,
    text,
    summary: `${COURT_OFFER_SUMMARY_BASE}${text ? ` The court settles ${text} by ruling.` : ''}`,
    riskNote: text ? `the court disburses ${text} by ruling` : null,
  };
}

export function buildAdventureOffer(seed, { caseId = WRECK_COURT_ENTRY_CASE } = {}) {
  const def = caseDef(caseId);
  if (!def) throw new Error('unknown wreck court case');
  const numericSeed = (seed >>> 0) || 1;
  const presentation = courtOfferPresentation(def);
  return {
    id: `wreck_court_${def.id}_${numericSeed}`,
    offerId: `wreck_court_${def.id}_${numericSeed}`,
    source: 'wreckCourt',
    type: 'recon_scan',
    tag: 'wreck_court',
    choice: null,
    title: def.title,
    summary: presentation.summary,
    brief: def.briefing,
    giver: 'Loss investigation communicator',
    stationId: null,
    reward_cr: 0,
    reward_rep: 0,
    collateral_cr: 0,
    riskNote: presentation.riskNote,
    factionId: null,
    params: {
      wreckCourtCaseId: def.id,
      seed: numericSeed,
      scanTargets: 4,
      acceptsBy: 'physical_reconstruction',
      settlesExternally: true,
      ...(presentation.range ? { settlement_cr: presentation.range } : {}),
    },
  };
}

export function openCourtFromOffer(offer) {
  if (!offer || !offer.params || !offer.params.wreckCourtCaseId) throw new Error('not a wreck court offer');
  return openCourt({ caseId: offer.params.wreckCourtCaseId, seed: offer.params.seed });
}

export function evidenceFingerprint(session) {
  refreshRevealed(session);
  const bodies = session.bodies
    .filter((b) => session.revealed[b.id])
    .map((b) => ({
      id: b.id,
      destroyed: !!b.destroyed,
      spoiled: !!b.historySpoiled,
      x: Math.round(b.x * 1000) / 1000,
      z: Math.round(b.z * 1000) / 1000,
      stamp: b.stamp || null,
    }))
    .sort((a, b) => (a.id < b.id ? -1 : 1));
  const measurements = Object.keys(session.notebook.measurements).sort();
  return { bodies, measurements, ruling: session.ruling ? session.ruling.hypothesisId : null, status: session.ruling ? session.ruling.status : null };
}

/**
 * Library shape for a future registry row. update() does not tick unless a
 * session has been mounted by the adapter. Mounting is not done here.
 */
const LIVE_PLACES = WRECK_COURT_PLACES;
const liveAdventure = (s) => s.mode === 'flight' && !s.physicsVenueSession && !s.physicsVenue?.active
  && (!s.run || s.run.phase === 'inactive' || s.run.kind === 'adventure');
const jsonCopy = (v) => JSON.parse(JSON.stringify(v));

function addInsuranceHypothesis(session, body) {
  const shot = body.claimShot, id = `insurance:${body.id}`;
  const prior = session.hypotheses.findIndex(h => h.id === id);
  const hypothesis = { id, statement: `${shot.name} caused this hull loss. File an insurance recovery.`,
    insurance: { accusedId: shot.accusedId, factionId: shot.factionId, name: shot.name },
    requires: [
      { op: 'recon', model: 'ballistic', group: id, field: 'residual', lt: Math.max(2.5, body.radius / 2) },
      { op: 'recon', model: 'ballistic', group: id, field: 'originError', lt: 0.75 },
      { op: 'recon', model: 'ballistic', group: id, field: 'thermalError', lt: 0.75 },
    ], falsifiedBy: [], consequence: { payout_cr: 640, payee: 'player', effects: [], worldFacts: [],
      situation: `Insurance pays 640 credits. The shot path and cooling scar name ${shot.name}; warrant hunters have the claim.` } };
  if (prior < 0) session.hypotheses.push(hypothesis);
  else session.hypotheses[prior] = hypothesis;
}

export function createWreckCourtSystem() {
  return {
    name: 'wreckCourt',
    init(ctx) {
      this.ctx = ctx; this.destroying = false; this.session = null; this.pendingLoad = null; this.failures = {}; this.off = [];
      const on = (event, fn) => { const off = ctx.bus?.on?.(event, fn); if (typeof off === 'function') this.off.push(off); };
      on('mission:accepted', (p) => { const m = ctx.state.missions?.active?.find((m) => m.id === p?.missionId) || p;
        if (m?.params?.wreckCourtCaseId) this.open({ caseId: m.params.wreckCourtCaseId, seed: m.params.seed, origin: m.params.wreckCourtOrigin || m.params.wreckPos, missionId: m.id }); });
      on('wreckCourt:open', (p) => this.open(p));
      on('wreckCourt:action', (p) => { const result = this.action(p); ctx.bus.emit('wreckCourt:result', { ...result, requestId: p?.requestId }); });
      on('scan:pulse', (p) => { if (p?.source !== 'player-scanner' || !this.session) return;
        this.observe(); for (const b of this.session.bodies) for (const mode of SCAN_MODES) this.action({ verb: 'scan', targetId: b.id, mode }); });
      on('combat:damage', (p) => this.damage(p));
      on('save:restoring', () => {
        // Loading replaces the outgoing world, it isn't a failed rescue. The save
        // owner removes its entities and restores persistent ones after this slice.
        this.session = null; this.failures = {}; this.pendingLoad = { court: null };
        ctx.state.wreckCourt = ctx.state.wreckCourtPublic = this.report();
      });
      on('save:loaded', () => {
        const pending = this.pendingLoad;
        this.pendingLoad = null;
        if (pending?.court) this.bindCourt(pending.court);
      });
      on('sector:exit', () => this.leave()); on('game:newGame', () => this.newGame());
    },
    entity(body) {
      const e = this.ctx.state.entities.get(body.entityId), tag = e?.data?.wreckCourt;
      return e?.alive && tag?.uid === this.session?.uid && tag.bodyId === body.id ? e : null;
    },
    newGame() { this.pendingLoad = null; this.leave(); this.failures = {}; },
    damage(p) {
      const s = this.session, state = this.ctx.state;
      const body = s?.bodies.find(b => b.entityId === p?.targetId);
      if (!body) return;
      if (!body.trajectoryLocked) body.historySpoiled = true;
      if (s.receipt || !(p.applied > 0) || !(p.channels?.thermal > 0 || p.channels?.plasma > 0) || !p.weaponId) return;
      const target = this.entity(body), shooter = state.entities.get(p.attackerId);
      const weapon = WEAPONS.find(w => w.id === p.weaponId);
      if (!target || !shooter || !(weapon?.projSpeed > 0) || body.integrity >= 0.9) return;
      body.claimHeatAt = state.simTime;
      body.temperature = temperatureFromAge(0);
      for (const mode of ['thermal', 'spectro']) delete s.notebook.measurements[`scan:${body.id}:${mode}`];
      delete s.notebook.measurements[`reconstruct:ballistic:insurance:${body.id}`];
      if (shooter.id === state.playerId || shooter.type !== 'ship' || !shooter.factionId) return;
      const dx = p.approach?.x ?? target.pos.x - shooter.pos.x, dz = p.approach?.z ?? target.pos.z - shooter.pos.z;
      const length = Math.hypot(dx, dz);
      if (!(length > 0)) return;
      const faction = FACTION_BY_ID.get(shooter.factionId);
      const name = shooter.data?.name || shooter.data?.ai?.name || faction?.name || 'The rival ship';
      body.claimShot = { at: state.simTime, accusedId: shooter.id, factionId: shooter.factionId, name,
        weaponName: weapon.name, x: target.pos.x, z: target.pos.z, vx: dx / length * weapon.projSpeed, vz: dz / length * weapon.projSpeed };
      addInsuranceHypothesis(s, body);
    },
    open({ caseId = WRECK_COURT_ENTRY_CASE, seed, origin, missionId = null } = {}) {
      const { state } = this.ctx; const p = state.entities.get(state.playerId);
      if (!liveAdventure(state) || !p?.alive || !this.ctx.helpers?.spawnEntity) return fail('not_in_adventure');
      if (this.session && !this.session.ruling) return fail('court_active');
      let session; try { session = openCourt({ caseId, seed: (seed >>> 0) || hash32(state.meta.seed, state.world.currentSectorId, caseId) }); } catch { return fail('unknown_case'); }
      const requested = origin && Number.isFinite(origin.x) && Number.isFinite(origin.z) ? origin : { x: p.pos.x + 250, z: p.pos.z };
      let point = null;
      for (let i = 0; i < 24; i++) {
        const candidate = { x: requested.x + Math.cos(i * Math.PI / 4) * 180 * Math.ceil(i / 8), z: requested.z + Math.sin(i * Math.PI / 4) * 180 * Math.ceil(i / 8) };
        if (session.bodies.every((b) => b.noCollide || !(state.entityList || []).some((e) => e.alive && e.collides !== false && e.physicsBody !== false
          && Math.hypot(e.pos.x - (b.x + candidate.x - session.player.x), e.pos.z - (b.z + candidate.z - session.player.z)) < (e.radius || 0) + b.radius + 15))) { point = candidate; break; }
      }
      if (!point) return fail('no_clear_space');
      const dx = point.x - session.player.x, dz = point.z - session.player.z;
      for (const b of session.bodies) { b.x += dx; b.z += dz; b.initialAge = ageFromTemperature(b.temperature); b.assayHold = 0; }
      for (const a of session.assayPoints) { a.x += dx; a.z += dz; }
      Object.assign(session, { live: true, uid: `court:${caseId}:${session.seed}:${missionId || state.world.currentSectorId}`,
        missionId, sectorId: state.world.currentSectorId, openedAt: state.simTime, player: { x: p.pos.x, z: p.pos.z }, simTime: state.simTime });
      this.leave(); this.bindCourt(session);
      this.ctx.bus.emit('wreckCourt:opened', { caseId, missionId, title: session.title });
      this.ctx.bus.emit('toast', { text: `${session.title}. Use your scanner, fly around the scars, and record trajectories before towing.`, kind: 'info', ttl: 9 });
      return { ok: true, uid: session.uid };
    },
    spawn(b) {
      const { state, helpers } = this.ctx;
      const existing = (state.entityList || []).find((e) => e.alive && e.data?.wreckCourt?.uid === this.session.uid && e.data.wreckCourt.bodyId === b.id);
      if (existing) { existing.data.combatProfileId = 'combat_profile_tether_anchor'; b.entityId = existing.id; return existing; }
      const radius = Math.max(2.5, b.radius);
      const e = helpers.spawnEntity({ type: 'fx', ttl: Infinity, team: 2, alive: true, pos: { x: b.x, y: 0, z: b.z },
        vel: { x: b.vx, y: 0, z: b.vz }, rot: b.heading, angVel: b.omega, radius, mass: b.mass,
        hull: Math.max(1, Math.round(b.integrity * 100)), hullMax: 100, collides: !b.noCollide,
        physicsBody: b.noCollide ? false : { dynamic: !b.fixed, shape: 'ball', radius, mass: b.mass, ccd: true },
        data: { placeId: LIVE_PLACES[b.variant] || 'place_aftermath_frag_plate_curl', placeTargetRadius: radius, worldOneOff: true,
          combatProfileId: 'combat_profile_tether_anchor', salvageProtected: true, masslineTetherable: !b.noCollide, displayName: `${this.session.title}: ${b.id}`, scanLabel: `${this.session.title}: ${b.id}`, wreckCourt: { uid: this.session.uid, bodyId: b.id, variant: b.variant } },
        flags: { persistent: true } });
      b.entityId = e.id; return e;
    },
    spawnAssay(a) {
      const existing = (this.ctx.state.entityList || []).find((e) => e.alive && e.data?.wreckCourt?.uid === this.session.uid && e.data.wreckCourt.assayId === a.id);
      if (existing) { a.entityId = existing.id; return; }
      a.entityId = this.ctx.helpers.spawnEntity({ type: 'fx', ttl: Infinity, pos: { x: a.x, y: 0, z: a.z }, radius: 6,
        mass: 1000, collides: false, physicsBody: false, data: { placeId: 'place_nav_buoy', placeTargetRadius: 6, worldOneOff: true,
          scanLabel: 'Wreck Court assay buoy', wreckCourt: { uid: this.session.uid, assayId: a.id } }, flags: { persistent: true } }).id;
    },
    observe(dt = 0) {
      const s = this.session, state = this.ctx.state; if (!s) return;
      const p = state.entities.get(state.playerId); if (!p?.alive) return;
      s.player = { x: p.pos.x, z: p.pos.z }; s.simTime = state.simTime;
      const attachments = Object.values(state.combat?.attachments?.byId || {});
      s.grappled = null;
      for (const b of s.bodies) {
        const e = this.entity(b); if (!e) { b.destroyed = true; b.historySpoiled = true; continue; }
        Object.assign(b, { x: e.pos.x, z: e.pos.z, vx: e.vel.x, vz: e.vel.z, heading: e.rot, omega: e.angVel || 0 });
        const line = attachments.find((a) => a.state === 'active' && a.ownerId === p.id && a.targetId === e.id);
        if (line) { s.grappled = b.id; if (!b.trajectoryLocked) b.historySpoiled = true; }
        const contacts = this.ctx.helpers.combatPhysics?.sampleSolidContacts?.(e.id) || [];
        const contact = contacts.some((c) => c.normalImpulse > 0.1);
        if (contact && !b.trajectoryLocked) b.historySpoiled = true;
        for (const c of contacts) {
          if (!(b.crushable || b.fragile) || Math.hypot(c.relativeVelocity?.x || 0, c.relativeVelocity?.z || 0) <= 8 || c.normalImpulse <= 0) continue;
          const hit = this.ctx.registry?.get?.('combat')?.onHit?.({ targetId: e.id, ownerId: null, pos: e.pos,
            damagePacket: { channels: { kinetic: Math.max(1, e.hull) * 10 }, flags: { allowAnyTarget: true, ignoreFriendlyFire: true } }, origin: { kind: 'wreckCourt', id: 'solid-crush' } });
          if (hit?.ok && !e.alive) { b.destroyed = true; b.historySpoiled = true; b.cargo = null; }
        }
        if (!b.fixed && !b.destroyed && dt > 0) for (const rock of s.bodies) {
          if (!rock.mu || rock.id === b.id || rock.destroyed) continue;
          const dx = rock.x - b.x, dz = rock.z - b.z, distance = Math.max(Math.hypot(dx, dz), rock.radius, 50);
          const factor = Math.min(20, rock.mu / (distance * distance)) * b.mass * dt / distance;
          queuePhysicsImpulse(e, { x: dx * factor, y: 0, z: dz * factor });
        }
        if (b.claimHeatAt != null) b.temperature = temperatureFromAge(state.simTime - b.claimHeatAt);
        else if (b.initialAge != null && b.thermalLock == null) b.temperature = temperatureFromAge(b.initialAge + state.simTime - s.openedAt, b.shedTemp);
        const assay = s.assayPoints.some((a) => Math.hypot(a.x - b.x, a.z - b.z) <= ASSAY_RANGE);
        b.assayHold = assay && Math.hypot(b.vx, b.vz) <= 8 ? (b.assayHold || 0) + dt : 0;
        if (b.departure?.remaining > 0 && !b.fixed) { queuePhysicsImpulse(e, { x: Math.cos(b.departure.heading) * b.mass * 6 * dt, y: 0, z: Math.sin(b.departure.heading) * b.mass * 6 * dt }); b.departure.remaining -= dt; }
        if (b.stamp) e.data.wreckCourt.stamp = b.stamp;
      }
      refreshRevealed(s);
    },
    action(action) {
      if (!this.session || !liveAdventure(this.ctx.state)) return fail('no_live_court');
      this.observe(); const s = this.session;
      const b = action?.targetId && findBody(s, action.targetId);
      if (action?.verb === 'scan') {
        if (!b || Math.hypot(s.player.x - b.x, s.player.z - b.z) > 600) return fail('out_of_scanner_range');
        if (action.mode === 'spectro' && b.volatile && !b.destroyed) {
          const e = this.entity(b); const result = e && this.ctx.registry?.get?.('combat')?.onHit?.({ targetId: e.id, ownerId: null, pos: e.pos,
            damagePacket: { channels: { thermal: Math.max(1, e.hull) * 10 }, flags: { allowAnyTarget: true, ignoreFriendlyFire: true } }, origin: { kind: 'wreckCourt', id: 'destructive-spectro' } });
          if (!result?.ok || e.alive) return fail('destructive_scan_failed');
          b.liveSpectroDamage = true;
        }
      }
      let result;
      if (action?.verb === 'reconstructAll') { reconstructFromNotebook(s); result = { ok: true, support: s.hypotheses.map((h) => supportReport(s, h.id)) }; }
      else result = act(s, action, { record: false });
      if (result.ok && (s.ruling?.status === 'accepted' || s.ruling?.insurance?.fraud) && !s.receipt) {
        s.receipt = `${s.uid}:${s.ruling.hypothesisId}`;
        const intent = s.ruling.intents.economy;
        if (intent.payee === 'player' && intent.amount > 0) this.ctx.bus.emit('economy:grantCredits', { amount: intent.amount, reason: intent.reason, receiptId: s.receipt });
        for (const fact of s.ruling.intents.worldFacts || []) this.ctx.bus.emit('wreckCourt:worldFact', { ...fact, source: this.name, receiptId: s.receipt, caseId: s.caseId });
        if (s.ruling.intents.heat) this.ctx.bus.emit('wreckCourt:lawFact', { ...s.ruling.intents.heat, source: this.name, receiptId: s.receipt, caseId: s.caseId });
        this.ctx.bus.emit('wreckCourt:ruled', { missionId: s.missionId, receiptId: s.receipt, ruling: s.ruling });
        this.ctx.bus.emit('toast', { text: s.ruling.situation, kind: 'info', ttl: 9 });
        if (s.missionId && s.ruling.status === 'accepted') this.ctx.bus.emit('mission:venueProof', { missionId: s.missionId, source: this.name, receiptId: s.receipt, kind: 'court-ruled' });
      }
      this.ctx.state.wreckCourt = this.ctx.state.wreckCourtPublic = this.report(); return result;
    },
    update(dt, state) { if (!this.session || !liveAdventure(state)) return; this.observe(dt); state.wreckCourt = state.wreckCourtPublic = this.report(); },
    report() { return this.session ? { ...publicView(this.session), live: true, notebook: notebook(this.session),
      interventions: [{ verb: 'scan', label: 'Read a body' }, { verb: 'reconstructAll', label: 'Reconstruct recorded evidence' },
        { verb: 'bringPod', label: 'Assay a delivered pod' }, { verb: 'file', label: 'File a supported claim' }],
      support: this.session.hypotheses.map((h) => supportReport(this.session, h.id)) } : { live: true, phase: 'idle' }; },
    verifyMissionProof(p) { const s = this.session, m = this.ctx.state.missions?.active?.find((m) => m.id === p?.missionId);
      return { ok: !!(m?.params?.wreckCourtCaseId && s?.missionId === m.id && p.source === this.name && p.kind === 'court-ruled'
        && s.ruling?.status === 'accepted' && s.receipt === p.receiptId && s.caseId === m.params.wreckCourtCaseId) }; },
    verifyInsuranceRuling(p) { return !!(this.session?.receipt && p?.receiptId === this.session.receipt
      && p.ruling === this.session.ruling && p.ruling.insurance); },
    verifyMissionFailure(p) { const m = this.ctx.state.missions?.active?.find((m) => m.id === p?.missionId), saved = this.failures[p?.receiptId];
      return { ok: !!(m?.params?.wreckCourtCaseId && p.source === this.name && saved?.missionId === m.id && saved.kind === p.kind) }; },
    verifyRulingFact(p) {
      const s = this.session;
      if (!s?.receipt || p?.source !== this.name || p.receiptId !== s.receipt || p.caseId !== s.caseId || s.ruling?.status !== 'accepted') return { ok: false };
      const fact = s.ruling.intents.worldFacts.find((f) => f.id === p.id && f.value === p.value);
      const heat = s.ruling.intents.heat;
      return { ok: Object.hasOwn(p, 'delta') ? !!(heat && p.delta === heat.delta && p.factionId === heat.factionId) : !!fact, sectorId: s.sectorId };
    },
    serialize() { return { schema: 2, failures: jsonCopy(this.failures), court: this.session ? serializeCourt(this.session) : null }; },
    deserialize(raw) {
      if (!raw || raw.schema !== 2) return false;
      let next = null; try { if (raw.court) next = restoreCourt(raw.court); } catch { return false; }
      this.failures = jsonCopy(raw.failures || {});
      if (this.pendingLoad) this.pendingLoad.court = next;
      else this.bindCourt(next);
      return true;
    },
    bindCourt(next) {
      this.session = next;
      if (next) {
        // Adopt by stable court and object IDs. The envelope can renumber entities.
        for (const b of next.bodies) if (!b.destroyed && !b.departed) this.spawn(b);
        for (const a of next.assayPoints) this.spawnAssay(a);
        this.observe();
      }
      this.ctx.state.wreckCourt = this.ctx.state.wreckCourtPublic = this.report();
    },
    leave() {
      if (!this.session) return;
      const uid = this.session.uid;
      if (!this.destroying && this.session.missionId && this.session.ruling?.status !== 'accepted' && !this.failures[uid]) {
        const p = { missionId: this.session.missionId, source: this.name, receiptId: uid, kind: 'rescue-left' };
        this.failures[uid] = p; this.ctx.bus.emit('mission:venueFailure', p);
      }
      for (const e of [...(this.ctx.state.entityList || [])]) if (e.data?.wreckCourt?.uid === uid) this.ctx.helpers.removeEntity(e.id, { immediate: true });
      this.session = null; this.ctx.state.wreckCourt = this.ctx.state.wreckCourtPublic = { live: true, phase: 'idle' };
    },
    destroy() { this.destroying = true; this.pendingLoad = null; this.leave(); for (const off of this.off) off(); this.off = []; },
  };
}

export const wreckCourt = createWreckCourtSystem();
