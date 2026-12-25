// Physical work orders. Cargo is a body with custody, never a counter in a second inventory.
import { physicsBodyNativeReady } from '../../core/physicsAuthority.js';
import { markDirty, DIRTY } from '../../core/dirtyJournal.js';
import { jsonClone } from '../../core/jsonTree.js';

export const RIG_JOB_DEFS = Object.freeze([
  Object.freeze({ id: 'needle', title: 'The Needle Orchard', rig: 'cradle',
    description: 'Three survey cores wedged in dead freight, through a narrow throat to the gantry.',
    lesson: 'A wide cradle catches the gate too; try a collector or a bumper.',
    count: 3, mass: 36, radius: 7, hull: 180, pay: 180, asset: 'place_cargo_pod_standard',
    pickup: { x: 670, z: -240 }, destination: { x: 300, z: 480 } }),
  Object.freeze({ id: 'kiln', title: 'A Very Bad Centre of Gravity', rig: 'sled',
    description: 'Two dense thermal stores to a coolant tender; their mass pulls the tow off line.',
    lesson: 'Mover behind the load; brake early and let it settle.',
    count: 2, mass: 190, radius: 5.5, hull: 320, pay: 300, asset: 'place_cargo_pod_hazmat',
    pickup: { x: -760, z: 250 }, destination: { x: -350, z: -480 } }),
  Object.freeze({ id: 'relay', title: 'The Quiet Relay', rig: 'cradle', requires: Object.freeze(['needle', 'kiln']),
    description: 'Coil and housing, to the night gantry.',
    lesson: 'Shock cuts the receipt; keep both packs clear of the frames.',
    count: 2, mass: 18, radius: 6, hull: 90, pay: 220, asset: 'place_cargo_pod_standard',
    loads: Object.freeze([
      Object.freeze({ label: 'Signal coil', mass: 18, hull: 90 }),
      Object.freeze({ label: 'Protective relay housing', mass: 36, hull: 180 }),
    ]),
    pickupRadius: 145, throatHalfWidth: 48, frameRadius: 24, westbound: true,
    pickup: { x: 780, z: 650 }, destination: { x: -620, z: 680 } }),
]);
export const RIG_JOB_LIMITS = Object.freeze({ receiverRadius: 75, speed: 6, spin: 0.4, minimumTravel: 180, maxBodies: 24 });
const deliveryTransactions = new WeakSet();
const distance = (a, b) => Math.hypot((a?.x || 0) - (b?.x || 0), (a?.z || 0) - (b?.z || 0));
const speed = e => Math.hypot(e?.vel?.x || 0, e?.vel?.z || 0);
const definition = id => RIG_JOB_DEFS.find(d => d.id === id);
const worldPoint = (w, offset) => ({ x: w.bench.pos.x + offset.x, z: w.bench.pos.z + offset.z });
const entity = (state, id) => state.entities?.get(id);

/** Earned work is based on delivered originals, never merely closing an abandoned ticket. */
export function rigJobAvailability(w, id) {
  const def = definition(id);
  if (!def) return { ok: false, reason: 'Unknown work order.' };
  const missing = (def.requires || []).filter(key => {
    const prior = w.jobs?.[key];
    return !prior?.settled || !(prior.delivered?.length > 0);
  });
  return missing.length ? { ok: false, reason: 'Settle the needle and kiln orders first.' } : { ok: true };
}

export function createWorkshopJobs({ state, bus, physics, feedback = () => {} }) {

  function bodySpec(w, job, role, at, { radius = 10, mass = 50, hull = 300, placeId, dynamic = true, token, label } = {}) {
    return {
      type: 'payload', pos: { ...at }, vel: { x: 0, z: 0 }, rot: 0, angVel: 0,
      radius, mass, hull, hullMax: hull, collides: true, team: 0, ownerId: state.playerId,
      flags: { persistent: true, invuln: !dynamic },
      physicsBody: { schemaVersion: 1, dynamic, shape: 'ball', radius, mass,
        inertiaY: mass * radius * radius * 0.5, material: dynamic ? 'cargo' : 'wreck', ccd: true, revision: 0 },
      data: { rigWorkshopOwner: w.ownerId, rigWorkshopJob: job.id, rigWorkshopRole: role,
        persistenceOwner: 'rigWorkshop', transientSector: false, sectorId: w.bench.sectorId,
        homeSectorId: w.bench.sectorId, name: role === 'cargo' ? `${job.title} · ${label || token}` : `${job.title} · ${role}`,
        placeId, placeTargetRadius: radius, poi: true, playerOwned: dynamic,
        salvagePool: {}, payloadType: 'rig_workshop',
        ...(role === 'cargo' ? { rigWorkshopCargo: { jobId: job.id, token, ownerId: w.ownerId, delivered: false } } : {}),
      },
    };
  }

  function accept(w, id) {
    const def = definition(id);
    if (!def) return { ok: false, reason: 'Unknown work order.' };
    const availability = rigJobAvailability(w, id);
    if (!availability.ok) return availability;
    const existing = w.jobs?.[id];
    if (existing) return { ok: false, reason: existing.settled ? 'This contract has already been settled.' : 'This order is already aboard.' };
    if (w.activeJobId && !w.jobs[w.activeJobId]?.settled) return { ok: false, reason: 'One order at a time.' };
    if (!w.rigs?.length) return { ok: false, reason: 'Inspect a rig at the bench first.' };
    // One enumeration serves the body-limit count and both clear-patch collider
    // lists. Nothing spawns between these checks, so the snapshot stays exact.
    let workshopBodies = 0;
    const colliders = [];
    for (const e of state.entityList || []) {
      if (e.data?.rigWorkshopOwner === w.ownerId && e.data?.rigWorkshopJob) workshopBodies += 1;
      if (e.alive !== false && e.collides !== false && e.type !== 'projectile' && e.type !== 'pickup'
        && e.pos && Number.isFinite(e.radius)) colliders.push(e);
    }
    if (workshopBodies + 5 + def.count > RIG_JOB_LIMITS.maxBodies) return { ok: false, reason: 'Workshop body limit reached.' };
    if (!w.bench?.pos || state.world?.currentSectorId !== w.bench.sectorId) return { ok: false, reason: 'Accept this order at the workshop in its home sector.' };
    const pickup = clearPatch(w, worldPoint(w, def.pickup), def.pickupRadius ?? (id === 'needle' ? 145 : 165), null, colliders);
    const destination = pickup && clearPatch(w, worldPoint(w, def.destination), 110, pickup, colliders);
    if (!pickup || !destination) return { ok: false, reason: 'The work site is obstructed; nothing was spent.' };
    const job = { id, title: def.title, stage: 'pickup', acceptedAt: state.simTime || 0,
      sectorId: w.bench.sectorId, pickup, destination,
      cargoIds: [], cargo: [], obstacleIds: [], receiverId: null, deliveryRadius: RIG_JOB_LIMITS.receiverRadius, delivered: [], paid: 0, settled: false,
      signatureAwarded: false, lastReject: null };
    const spawned = [];
    const spawn = spec => { const e = physics.spawnBody(spec); if (e) spawned.push(e); return e; };
    try {
      const receiver = spawn(bodySpec(w, job, 'receiver', { x: job.destination.x + (def.westbound ? 0 : 65), z: job.destination.z + (def.westbound ? 65 : 0) },
        { radius: 19, mass: 100000, dynamic: false, placeId: 'place_maintenance_gantry' }));
      if (!receiver) throw new Error('Receiver could not enter the world.');
      job.receiverId = receiver.id;
      for (let i = 0; i < def.count; i += 1) {
        const token = `${w.ownerId}:${id}:${i + 1}`;
        const across = (i - (def.count - 1) / 2) * 39, behind = 55 + (i % 2) * 28;
        const at = def.westbound ? { x: job.pickup.x + behind, z: job.pickup.z + across }
          : { x: job.pickup.x + across, z: job.pickup.z + behind };
        const load = def.loads?.[i];
        const e = spawn(bodySpec(w, job, 'cargo', at, { radius: def.radius,
          mass: load?.mass ?? def.mass * (id === 'kiln' && i === 1 ? 1.4 : 1),
          hull: load?.hull ?? def.hull, placeId: def.asset, token, label: load?.label }));
        if (!e) throw new Error('A cargo body could not enter the world.');
        job.cargoIds.push(e.id);
        job.cargo.push({ id: e.id, token, origin: { ...at }, collectedByRig: null, travelled: 0, paid: false, lost: false });
      }
      // Two rows make a physical throat. The alternate wide route stays open around them.
      for (const side of [-1, 1]) for (let row = 0; row < 2; row += 1) {
        const across = side * (def.throatHalfWidth ?? (id === 'needle' ? 48 : 92)), along = -65 + row * 52;
        const at = def.westbound ? { x: job.pickup.x + along, z: job.pickup.z + across }
          : { x: job.pickup.x + across, z: job.pickup.z + along };
        const e = spawn(bodySpec(w, job, 'freight frame', at,
          { radius: def.frameRadius ?? (id === 'needle' ? 24 : 30), mass: 100000, dynamic: false, placeId: 'place_construction_frame' }));
        if (!e) throw new Error('The route could not enter the world.');
        job.obstacleIds.push(e.id);
      }
    } catch (error) {
      for (const e of spawned) physics.removeBody?.(e);
      return { ok: false, reason: error.message };
    }
    w.jobs ||= {};
    w.jobs[id] = job;
    w.activeJobId = id;
    feedback('edit', `${def.title} accepted. ${def.lesson}`, job.pickup);
    guide(w);
    return { ok: true, job };
  }

  function clearPatch(w, desired, radius, other = null, colliders = null) {
    // Find room once, before spawning any job body. Existing world obstacles
    // remain real: a contract may not bury its originals inside a station or
    // asteroid. The authored narrow throat is then built inside this pocket.
    const candidates = [{ ...desired }];
    for (const ring of [180, 360]) for (let step = 0; step < 12; step += 1) {
      const angle = step * Math.PI / 6;
      candidates.push({ x: desired.x + Math.cos(angle) * ring, z: desired.z + Math.sin(angle) * ring });
    }
    const blockers = colliders || (state.entityList || []).filter(e => e.alive !== false && e.collides !== false
      && e.type !== 'projectile' && e.type !== 'pickup' && e.pos && Number.isFinite(e.radius));
    return candidates.find(p => distance(p, w.bench.pos) >= 350 && (!other || distance(p, other) >= 400)
      && blockers.every(e => distance(p, e.pos) > radius + e.radius + 10)) || null;
  }

  function original(w, job, record) {
    const e = entity(state, record.id), tag = e?.data?.rigWorkshopCargo;
    return e && tag?.jobId === job.id && tag.token === record.token && tag.ownerId === w.ownerId
      && e.data.rigWorkshopOwner === w.ownerId ? e : null;
  }

  function update(w) {
    // First rig in w.rigs order holding each cargo id, built once per call and
    // discarded on return: capture, release and the physics lost-parts sweep
    // mutate cargoIds between calls, and the next call must re-read them.
    const rigByCargo = new Map();
    for (const rig of w.rigs || []) for (const id of rig.cargoIds || []) if (!rigByCargo.has(id)) rigByCargo.set(id, rig);
    for (const job of Object.values(w.jobs || {})) {
      if (job.settled) continue;
      for (const record of job.cargo) {
        if (record.paid) continue;
        const e = original(w, job, record);
        // Do not declare a missing off-sector body destroyed. The same saved IDs return.
        if (e && (e.alive === false || e.hull <= 0)) record.lost = true;
        if (!e || e.alive === false) { record.lastSecuredPos = null; continue; }
        const rig = rigByCargo.get(e.id);
        if (rig && physics.isCargoSecured?.(w, rig.id, e.id) === true && physicsBodyNativeReady(e)) {
          const now = state.simTime || 0;
          const prior = record.lastSecuredPos;
          // Count continuous transport while held, not distance moved before capture.
          if (prior && prior.rigId === rig.id && now >= prior.time && now - prior.time <= 0.2) {
            const step = distance(prior, e.pos);
            const plausibleStep = Math.max(6, (speed(e) + (prior.speed || 0)) * Math.max(1 / 60, now - prior.time) * 1.5);
            if (step <= plausibleStep) {
              record.travelled = (record.travelled || 0) + step;
              if (rig.modified) record.modifiedTravel = (record.modifiedTravel || 0) + step;
            }
          }
          record.lastSecuredPos = { x: e.pos.x, z: e.pos.z, rigId: rig.id, time: now, speed: speed(e) };
          record.collectedByRig = rig.id;
          record.modified = (record.modifiedTravel || 0) >= RIG_JOB_LIMITS.minimumTravel;
          if (job.stage === 'pickup') { job.stage = 'delivery'; guide(w); }
        } else record.lastSecuredPos = null;
      }
    }
  }

  function recordLoss(w, receipt) {
    const id = receipt?.id;
    for (const job of Object.values(w.jobs || {})) {
      // Settled cargo is all paid or lost, so its scan can never win; skip it
      // before the find. The per-job find stays: every open job with a match
      // is considered, first unpaid/unlost record in each.
      if (job.settled) continue;
      const record = job.cargo.find(c => c.id === id && !c.paid && !c.lost);
      if (!record) continue;
      // The combat kill receipt arrives before the canonical entity sweep. A
      // residency removal does not emit this death and must never count as loss.
      const body = original(w, job, record);
      if (body && (body.alive === false || body.hull <= 0)) {
        record.lost = true; record.lastSecuredPos = null;
        feedback('warning', 'An original was lost; the survivors still pay.');
      }
    }
  }

  function deliveryQuote(w, id = w.activeJobId) {
    const job = w.jobs?.[id], def = definition(id);
    if (!job || !def) return { ok: false, reason: 'No work order is active.', accepted: [], rejected: [] };
    if (job.settled) return { ok: false, reason: 'The receipt is closed; cargo cannot pay twice.', accepted: [], rejected: [] };
    if (state.world?.currentSectorId !== job.sectorId) return { ok: false, reason: 'Return to the receiver in the workshop sector.', accepted: [], rejected: [] };
    const player = entity(state, state.playerId), receiver = entity(state, job.receiverId);
    if (!receiver || receiver.alive === false || receiver.hull <= 0) return { ok: false, reason: 'The receiver is unavailable; receipts are kept.', accepted: [], rejected: [] };
    if (!player || distance(player.pos, job.destination) > 170) return { ok: false, reason: 'Travel to the receiving gantry first.', accepted: [], rejected: [] };
    const accepted = [], rejected = [];
    for (const record of job.cargo) {
      if (record.paid) continue;
      const e = original(w, job, record);
      let reason = null;
      if (!e) reason = 'Original missing; a replacement does not satisfy the manifest.';
      else if (e.alive === false || e.hull <= 0) reason = 'Cargo destroyed; the pieces still pay partially.';
      else if (!physicsBodyNativeReady(e)) reason = 'Cargo awaits physical admission; hold position.';
      else if (!record.collectedByRig || (record.travelled || 0) < RIG_JOB_LIMITS.minimumTravel) reason = 'A rig must carry it out of the field.';
      else if (distance(e.pos, job.destination) > RIG_JOB_LIMITS.receiverRadius) reason = 'Cargo is outside the receiving circle.';
      else if (speed(e) > RIG_JOB_LIMITS.speed || Math.abs(e.angVel || 0) > RIG_JOB_LIMITS.spin) reason = 'Cargo is moving too fast; let it settle.';
      else if (e.data.rigWorkshopCargo.delivered) reason = 'This body already has a delivery receipt.';
      if (reason) rejected.push({ id: record.id, reason });
      else accepted.push({ id: record.id, token: record.token, integrity: Math.max(0, Math.min(1, e.hull / e.hullMax)),
        amount: Math.round(def.pay * (0.3 + 0.7 * Math.max(0, Math.min(1, e.hull / e.hullMax)))) });
    }
    return { ok: accepted.length > 0, reason: accepted.length ? null : rejected[0]?.reason || 'No unpaid cargo remains.', accepted, rejected };
  }

  function deliver(w, id = w.activeJobId, selection = null) {
    if (deliveryTransactions.has(state)) return { ok: false, reason: 'A handover is already in progress.' };
    deliveryTransactions.add(state);
    try { return commitDelivery(w, id, selection); }
    finally { deliveryTransactions.delete(state); }
  }

  function commitDelivery(w, id, selection) {
    update(w);
    const quote = deliveryQuote(w, id), job = w.jobs?.[id];
    if (!quote.ok) { if (job) job.lastReject = quote.reason; return quote; }
    if (selection) {
      const line = quote.accepted.find(c => c.id === selection.id);
      const body = entity(state, selection.id);
      if (!line || !Number.isInteger(selection.generation) || selection.generation <= 0
        || body?.occupantGeneration !== selection.generation || body.ownerId !== state.playerId
        || body.data?.playerOwned !== true || line.token !== selection.token
        || line.amount !== selection.amount) {
        return { ok: false, reason: 'That original or receipt changed; inspect again.' };
      }
      quote.accepted = [line];
    }
    // Native release emits tether:broken synchronously. Reserve the transaction
    // before release, then verify every original again before any receipt/credit.
    // A callback may save the unpaid released load or replace its life; neither
    // authorizes a receipt for the replacement. Failed validation leaves it loose.
    const recordById = new Map();
    for (const record of job.cargo) if (!recordById.has(record.id)) recordById.set(record.id, record);
    const plans = quote.accepted.map(line => {
      const record = recordById.get(line.id), body = original(w, job, record);
      return { line, record, body, generation: body?.occupantGeneration,
        ownerId: body?.ownerId, playerOwned: body?.data?.playerOwned };
    });
    const rigsByCargo = new Map();
    for (const rig of w.rigs || []) for (const id of rig.cargoIds || []) {
      const held = rigsByCargo.get(id);
      if (held) held.push(rig); else rigsByCargo.set(id, [rig]);
    }
    for (const { body } of plans) {
      for (const rig of rigsByCargo.get(body.id) || []) physics.releaseCargo(w, rig.id, body.id);
    }
    // Rebuilt after the releases: a synchronous tether listener that replaced
    // a record during release must still fail the validation below.
    const recordByIdAfterRelease = new Map();
    for (const record of job.cargo) if (!recordByIdAfterRelease.has(record.id)) recordByIdAfterRelease.set(record.id, record);
    const current = deliveryQuote(w, id);
    if (state.rigWorkshop !== w || w.jobs?.[id] !== job || job.settled || !current.ok
      || plans.some(p => original(w, job, p.record) !== p.body
        || p.body.occupantGeneration !== p.generation || p.body.ownerId !== p.ownerId
        || p.body.data?.playerOwned !== p.playerOwned || p.record.paid
        || recordByIdAfterRelease.get(p.line.id) !== p.record
        || !current.accepted.some(c => c.id === p.line.id && c.token === p.line.token && c.amount === p.line.amount))) {
      return { ok: false, reason: 'The handover changed mid-release; nothing was paid or transferred.' };
    }
    // Commit custody and payout receipt before publishing to economy. Its writer remains sole owner of credits.
    let amount = 0;
    for (const line of quote.accepted) {
      const record = recordByIdAfterRelease.get(line.id), e = original(w, job, record);
      if (record.paid || !e) continue;
      record.paid = true;
      e.data.rigWorkshopCargo.delivered = true;
      e.data.rigWorkshopCargo.receiverId = job.receiverId;
      e.data.playerOwned = false;
      e.ownerId = job.receiverId;
      markDirty(state, e.id, DIRTY.CARGO | DIRTY.COMBAT);
      physics.markBodyChanged?.(e);
      job.delivered.push(e.id);
      amount += line.amount;
    }
    const firstModified = !w.signatureDone && job.cargo.some(c => c.paid && c.modified);
    if (firstModified) { w.signatureDone = true; job.signatureAwarded = true; amount += 100; }
    job.paid += amount;
    // Useful work supplies repair material as well as money. The same paid flags
    // guard both grants, so damaged rigs can return to service without a grind.
    w.stock = Math.min(32, w.stock + quote.accepted.length);
    job.lastReject = null;
    job.stage = job.cargo.every(c => c.paid || c.lost) ? 'settled' : 'partial';
    job.settled = job.stage === 'settled';
    const receipt = { id: `${w.ownerId}:${id}:receipt:${job.delivered.length}`, jobId: id, amount,
      cargoIds: quote.accepted.map(c => c.id), time: state.simTime || 0 };
    w.receipts ||= [];
    w.receipts.push(receipt);
    bus.emit('economy:grantCredits', { amount, reason: `rigWorkshop:${receipt.id}` });
    bus.emit('rigWorkshop:delivered', jsonClone(receipt));
    feedback(firstModified ? 'signature' : job.settled ? 'delivery' : 'partial',
      firstModified ? `Your machine did real work: ${amount} cr, 100 for your mod.`
        : `${job.delivered.length}/${job.cargo.length} originals delivered · ${amount} cr paid${job.settled ? ' · settled' : ' · the rest is yours'}`, job.destination);
    if (job.settled) { w.activeJobId = null; guide(w, 'bench'); }
    return { ...quote, amount, receipt, settled: job.settled };
  }

  function settlePartial(w) {
    if (deliveryTransactions.has(state)) return { ok: false, reason: 'A handover is already in progress.' };
    const job = w.jobs?.[w.activeJobId];
    if (!job || job.settled) return { ok: false, reason: 'No open work order.' };
    if (state.world?.currentSectorId !== job.sectorId) return { ok: false, reason: 'Return to the workshop sector to settle.' };
    const player = entity(state, state.playerId);
    if (distance(player?.pos, job.destination) > 170 && distance(player?.pos, w.bench.pos) > 170)
      return { ok: false, reason: 'Report to the bench or gantry to close.' };
    job.settled = true; job.stage = 'settled'; job.closedPartial = true;
    w.activeJobId = null;
    feedback('partial', `Order closed with ${job.delivered.length}/${job.cargo.length} delivered · ${job.paid} cr kept.`);
    guide(w, 'bench');
    return { ok: true, paid: job.paid };
  }

  function remainingCourses(w) {
    const job = w.jobs?.[w.activeJobId];
    if (!job || job.settled || state.world?.currentSectorId !== job.sectorId) return [];
    const player = entity(state, state.playerId);
    return job.cargo.filter(c => !c.paid && !c.lost).map(record => ({ record, body: original(w, job, record) }))
      .filter(({ body }) => body?.alive !== false && body?.hull > 0 && body?.pos
        && body.ownerId === state.playerId && body.data?.playerOwned === true
        && Number.isInteger(body.occupantGeneration) && body.occupantGeneration > 0
        && !w.rigs.some(r => physics.isCargoSecured?.(w, r.id, body.id)))
      .map(({ record, body }) => ({ jobId: job.id, id: body.id, generation: body.occupantGeneration,
        token: record.token, name: body.data?.name || 'Original cargo', mass: body.mass,
        integrity: Math.round(100 * Math.max(0, Math.min(1, body.hull / body.hullMax))),
        distance: Math.round(distance(player?.pos, body.pos)) }));
  }

  function guide(w, target, selection = null) {
    if (!w.bench) return { ok: false, reason: 'The workshop has not been charted yet.' };
    const job = w.jobs?.[w.activeJobId];
    if (selection) {
      const line = remainingCourses(w).find(c => c.id === selection.id && c.jobId === selection.jobId
        && c.generation === selection.generation && c.token === selection.token);
      if (target !== 'pickup' || !line) return { ok: false, reason: 'That original is no longer loose.' };
      const body = entity(state, line.id);
      bus.emit('ui:setCourse', { pos: { ...body.pos }, sectorId: job.sectorId, autopilot: false,
        targetEntityId: body.id, waypointKind: 'local', arrivalRadius: 65,
        label: line.name, reason: 'Approach slowly; the marker follows your pick.' });
      return { ok: true };
    }
    const useBench = target === 'bench' || !job;
    if (useBench && w.bench.sectorId !== state.world?.currentSectorId) {
      // A position is always interpreted locally by the world course owner.
      bus.emit('ui:setCourse', { sectorId: w.bench.sectorId });
      return { ok: true };
    }
    const usePickup = target === 'pickup' || (!target && job && job.stage === 'pickup');
    const remaining = usePickup ? (job?.cargo || []).filter(c => !c.paid && !c.lost
      && !w.rigs.some(r => physics.isCargoSecured?.(w, r.id, c.id))) : [];
    const player = entity(state, state.playerId);
    remaining.sort((a, b) => distance(original(w, job, a)?.pos || a.origin, player?.pos)
      - distance(original(w, job, b)?.pos || b.origin, player?.pos));
    const cargo = remaining[0] && original(w, job, remaining[0]);
    if (!useBench && usePickup && !remaining.length) return { ok: false,
      reason: 'No loose unpaid originals left; mark the receiver or settle.' };
    const pos = useBench ? w.bench.pos : usePickup ? cargo?.pos || remaining[0]?.origin || job.pickup : job.destination;
    bus.emit('ui:setCourse', { pos: { ...pos }, sectorId: w.bench.sectorId, autopilot: false,
      ...(cargo ? { targetEntityId: cargo.id } : {}),
      waypointKind: 'local', arrivalRadius: useBench ? 90 : 65,
      label: useBench ? 'RATCHET · RIG WORKSHOP' : usePickup ? `${job.title} · ORIGINAL CARGO` : `${job.title} · RECEIVING GANTRY`,
      reason: useBench ? 'Inspect, change, repair, or recover your machine.' : usePickup ? 'Fly to the cargo, then secure the nearest original.' : 'Deliver the cargo inside the gantry circle, slow.' });
    return { ok: true };
  }
  return { accept, update, recordLoss, deliveryQuote, deliver, settlePartial, guide, remainingCourses };
}
