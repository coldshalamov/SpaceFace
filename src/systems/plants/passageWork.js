// Optional shift trials. A real pulse at a charted threshold starts one.
// The gold ring is a sight, never a collider, target, course or cargo owner.
import { beginEncounter, keep, kept, listen, unsubscribe } from '../plantSupport.js';
import { actor, spawnActor } from '../plantLane.js';
import { activeRaceMission } from '../racingSteer.js';
import { rookBoothEligible } from '../../characters/rookRules.js';
import { entityIndexLane } from '../../core/entityIndexRead.js';
import { finiteXZ, distXZ } from '../../core/math.js';
import { isDynamicPhysicsBodyEntity, queuePhysicsImpulse } from '../../core/physicsAuthority.js';
import { playerBearingLetter } from '../../core/playerCompass.js';
import { PASSAGE_BY_SECTOR, passagePoint } from '../../data/flightPassages.js';
import { resolveActionLabel } from '../../data/inputBindingLabels.js';
import { bodyMassT } from '../../data/lineProgression.js';
import { passageJobFor } from '../../data/passageJobs.js';
import { sectorLocalToGlobalForSector } from '../../data/sectorCoordinates.js';
import { VAULT_BY_SECTOR } from '../../data/wreckVaults.js';
import { worldLoadRecovery } from '../../data/worldOneOffs.js';
import { mountedPassageRows } from '../../world/flightPassageRun.js';
import { stableRecordId } from '../../world/worldRecords.js';

const HERE = 105, RING = 84;
const mouth = site => sectorLocalToGlobalForSector(site.entry, site.sectorId);
const point = (site, x, z) => sectorLocalToGlobalForSector(passagePoint(site, x, z), site.sectorId);
const quay = PASSAGE_BY_SECTOR.sector_nereid_shoal;
const radio = VAULT_BY_SECTOR[quay.sectorId];
const auger = PASSAGE_BY_SECTOR.sector_hyperion_cut;
const garden = PASSAGE_BY_SECTOR.sector_charon_expanse;
const JOBS = {
  [quay.sectorId]: {
    site: quay, ...passageJobFor(quay), factionId: 'faction_free',
    mouths: [mouth(quay), mouth(radio)],
    // The other structure's far receiver, reachable around the wall or under its beams.
    fixes: [point(radio, 67, 167), point(quay, 0, 235)],
    log: 'Two Ferro names, then a third voice with no number. The waystation weighs readings from the Ice-Hull Wreck.',
  },
  [auger.sectorId]: {
    site: auger, ...passageJobFor(auger), factionId: 'faction_dmc',
    mouths: [mouth(auger)], goal: point(auger, -330, -86),
    log: 'The echo went twice the length of the drill. There’s a void under the Caved Shaft. Try a hardened probe.',
  },
  [garden.sectorId]: {
    site: garden, ...passageJobFor(garden), factionId: 'faction_free',
    mouths: [mouth(garden)], goal: point(garden, -36, -431),
    log: 'The pump still holds pressure. Salvors near the colony barge may need a hand with their sealed scrubber kits.',
  },
};

const timingKey = job => `${job.site.id}_shift_best_ms`;
const scanKey = state => resolveActionLabel(state, 'scanPulse', { empty: 'Scanner pulse' });
const ropeKey = state => resolveActionLabel(state, 'tether', { empty: 'Line' });
const live = (state, body, life) => body?.alive === true && state.entities.get(body.id) === body
  && life > 0 && body.occupantGeneration === life && finiteXZ(body.pos);

function pilotFor(state) {
  const p = state.entities?.get(state.playerId);
  return p && live(state, p, p.occupantGeneration) && state.mode === 'flight' && !p.flags?.docked
    && !state.ui?.docked && state.jump?.state !== 'JUMPING' && !state.nav?.autopilot?.active
    && !activeRaceMission(state) && mountedPassageRows(state) ? p : null;
}

function direction(from, to) {
  return `${playerBearingLetter(to.x - from.x, to.z - from.z)} ${Math.ceil(distXZ(from, to))} m`;
}

// The echo crosses the clear shoulder above the Ice-Hull Wreck and comes
// back. Its path uses simulation time, so pausing never loses the return.
function echoAt(seconds) {
  const t = 1 - Math.abs((seconds % 40) / 20 - 1);
  return sectorLocalToGlobalForSector({ x: 923 + 565 * t, z: 1120 - 144 * t }, quay.sectorId);
}

// A salvaged original stays salvaged. Players can bring ordinary loose
// wreckage back for another run, but no marked or entrusted cargo qualifies.
function eligible(state, body, site) {
  if (body?.type !== 'wreck' || !finiteXZ(body.vel) || !live(state, body, body.occupantGeneration)
      || !isDynamicPhysicsBodyEntity(body)) return false;
  const mass = bodyMassT(body);
  if (mass < 15 || mass > 94) return false;
  const d = body.data;
  if (!d || d.physicalCustodyOnly || d._salvaged || d.protected || d.ownerId || d.claimId
      || d.npcTowedByJobId != null || body.flags?.protected || d.encounterId || d.salvorClaimedBy
      || d.claimedBy || d.custodyOwner || d.playerWreck || d.contractSeals?.length || d.siteId
      || d.missionId || d.missionTag || d.missionPinned || body.flags?.missionPinned || d.wreckMissionId) return false;
  if (!d.oneOffId) return rookBoothEligible(body);
  if (worldLoadRecovery(body) !== site.recovery || d.homeSectorId !== site.sectorId || d.sectorId !== site.sectorId
      || !d.masslineTetherable || d.salvagePool?.[site.recovery.commodityId] !== site.recovery.amount) return false;
  const id = stableRecordId(state.meta.seed, site.sectorId, 'wreck', d.identityKey);
  const rec = state.world.records?.byId?.[id];
  return d.worldRecordId === id && (!rec || (rec.recordId === id && rec.identityKey === d.identityKey && rec.kind === 'wreck'
    && rec.alive !== false && rec.outcome !== 'destroyed' && rec.outcome !== 'defeated'));
}

function heldLoad(state, p, site) {
  const t = state.player.tether;
  if (!t?.active || t.attachmentId == null) return null;
  const a = state.combat?.attachments?.byId?.[t.attachmentId];
  const body = state.entities.get(t.targetId);
  return a && a.state === 'active' && a.id === t.attachmentId && a.ownerId === p.id
    && a.ownerGeneration === p.occupantGeneration && a.targetId === body?.id
    && a.targetGeneration === body?.occupantGeneration && eligible(state, body, site) ? body : null;
}

function ring(plant, run, pos) {
  return spawnActor(plant, {
    type: 'beacon', pos: { ...pos }, vel: { x: 0, z: 0 }, radius: 6, mass: 1e6, hull: 1, hullMax: 1,
    collides: false, physicsBody: false, homeSectorId: run.job.site.sectorId,
    data: { circuitMark: true, ringRadius: RING, visualRadius: RING, masslineTetherable: false, scanLabel: run.job.name,
      homeSectorId: run.job.site.sectorId, parentType: 'story_prop', passageShift: true,
      passagePilotId: run.p.id, passagePilotLife: run.life },
  });
}

function message(plant, run, text, kind = 'info') {
  run.remind = plant.state.simTime + 9;
  plant.bus.emit('toast', { kind, text: `${run.job.name} · ${text}`, ttl: 5 });
}

function finish(plant, run) {
  const { state, bus } = plant, { job } = run;
  const time = Math.max(1, Math.round((state.simTime - run.start) * 1000));
  const key = timingKey(job), best = kept(plant, key);
  plant._stop();
  if (!best || time < best) keep(plant, key, time);
  if (!best) {
    bus.emit('faction:repDelta', { factionId: job.factionId, delta: 2, reason: job.site.id + '_shift' });
    bus.emit('comms:log', { from: job.name, text: job.log, t: state.simTime });
  }
  const result = !best ? 'report filed' : time < best ? 'new best' : `best ${(best / 1000).toFixed(1)}s`;
  const outcome = job.site === auger ? 'weight caught' : job.site === garden ? 'beds primed' : 'echo resolved';
  message(plant, run, `${outcome} · ${(time / 1000).toFixed(1)}s · ${result}`, 'good');
}

function onScan(plant, pulse) {
  const { state } = plant, job = JOBS[state.world?.currentSectorId];
  if (!job || pulse?.source !== 'player-scanner' || !Number.isSafeInteger(pulse.seq)
      || pulse.seq !== plant.registry?.get?.('scanner')?._pulseSeq || pulse.seq <= plant.sequence
      || pulse.simTime !== state.simTime) return;
  const p = pilotFor(state);
  if (!p || pulse.scannerId !== p.id || pulse.scannerGeneration !== p.occupantGeneration
      || pulse.pos?.x !== p.pos.x || pulse.pos?.z !== p.pos.z) return;
  plant.sequence = pulse.seq;
  let run = plant.run;
  if (!run) {
    const i = job.mouths.findIndex(pt => distXZ(pt, p.pos) <= HERE);
    if (i < 0) return;
    run = { job, p, life: p.occupantGeneration, start: state.simTime, mouth: i };
    run.light = ring(plant, run, job.goal || job.fixes[i]);
    if (!run.light) return;
    plant.run = run;
    plant.offered = true;
    // Let the scanner finish resolving wrecks before naming a load.
    run.remind = state.simTime;
    return;
  }
  if (job !== run.job || job.site !== quay || run.p !== p || run.life !== p.occupantGeneration) return;
  const light = actor(state, run.light);
  if (!light?.alive || distXZ(light.pos, p.pos) > RING) return;
  if (run.chaseAt != null) return finish(plant, run);
  run.chaseAt = state.simTime;
  Object.assign(light.pos, echoAt(0));
  instruct(plant, run);
}

function instruct(plant, run) {
  const { state } = plant, { job, p } = run;
  const light = actor(state, run.light);
  const aim = direction(p.pos, light.pos);
  if (job.site === quay) {
    const goal = run.chaseAt != null ? 'catch the moving echo' : run.mouth ? 'far end of Sunken Quay' : 'far end of Signal House';
    return message(plant, run, `${goal} · ${aim} · pulse ${scanKey(state)} inside gold`);
  }
  const line = ropeKey(state);
  light.data.passagePickupId = null;
  light.data.passagePickupLife = null;
  if (!run.load) {
    const rows = entityIndexLane(state, 'wrecks') || state.entities.values();
    for (const body of rows) {
      if (body.data?.scanned && body.data.oneOffId === job.site.id + '_load' && eligible(state, body, job.site)
          && distXZ(body.pos, job.mouths[0]) < 520 && distXZ(body.pos, job.goal) > RING + 90) {
        light.data.passagePickupId = body.id;
        light.data.passagePickupLife = body.occupantGeneration;
        return message(plant, run, `${line} latch the ${job.site.load[4]} · ${direction(p.pos, body.pos)}`);
      }
    }
    return message(plant, run, `${line} bring a loose 15–94 t wreck to the passage`);
  }
  const action = job.site === auger ? `clear the drum · ${line} release toward gold at 25 m/s or faster`
    : `tow into gold at 45 m/s or less · ${resolveActionLabel(state, 'brake')} brake for 2s`;
  message(plant, run, `${action} · ${aim}`);
}

// Use the Rope owner's live release receipt. A bare event, a slow drop,
// the cockpit or a different wreck crossing the light cannot sound the shaft.
function thrown(plant, event) {
  const { run, state } = plant;
  if (run?.job.site !== auger || !run.load || !event) return;
  const shot = state.massline2?.throw?.lastThrow;
  if (!shot?.physicsEarned || !shot.cut?.accepted || shot.cut.reason !== 'tether_cut'
      || shot.releaseId !== event.releaseId || shot.tick !== state.tick
      || shot.cut?.attachmentId !== run.line || shot.payloadId !== run.load.id || shot.payloadGeneration !== run.gen
      || !live(state, run.load, run.gen) || distXZ(run.load.pos, run.job.goal) <= RING) return;
  run.shot = shot;
}

function absorb(state, body, fraction, source) {
  const scale = bodyMassT(body) * fraction;
  queuePhysicsImpulse(body, { x: -body.vel.x * scale, z: -body.vel.z * scale }, { tick: state.tick, source });
}

function tow(plant, run) {
  const { state } = plant, { job, p } = run;
  const held = heldLoad(state, p, job.site);
  if (held && (!run.load || run.line !== state.player.tether.attachmentId)
      && distXZ(held.pos, job.goal) > RING + 90 && distXZ(held.pos, job.mouths[0]) < 520) {
    run.load = held;
    run.gen = held.occupantGeneration;
    run.line = state.player.tether.attachmentId;
    run.still = run.shot = null;
    instruct(plant, run);
  }
  if (!run.load) return;
  const body = run.load, now = state.simTime;
  if (!live(state, body, run.gen) || (held !== body && !eligible(state, body, job.site))) {
    run.load = null;
    return;
  }
  const distance = distXZ(body.pos, job.goal), speed = Math.hypot(body.vel.x, body.vel.z);
  if (job.site === auger && run.shot && !held && now - run.shot.time <= 7) {
    if (distance <= RING && speed >= 25) {
      // The test head catches the bucket. It stays here for another throw or a salvage cut.
      absorb(state, body, 1, 'plants:passageWork:drill');
      finish(plant, run);
    }
    return;
  }
  if (held !== body || run.line !== state.player.tether.attachmentId) {
    run.load = null;
    message(plant, run, 'Line clear · bring a load back to the passage to retry');
    return;
  }
  if (job.site !== garden) return;
  if (distance > RING || speed > 45) { run.still = null; return; }
  // A slack line lets the arm orbit indefinitely, even with a stopped ship.
  // The inlet resists only a gently towed load inside its own field. A fast
  // fly-through, a cut line or a pilot towing away loses pressure.
  if (speed > 0.5) absorb(state, body, Math.min(0.4, 10 / speed), 'plants:passageWork:intake');
  if (speed > 8) { run.still = null; return; }
  if (run.still == null) {
    run.still = now;
    message(plant, run, 'Pressure rising · hold the load steady for 2s');
  } else if (now - run.still >= 2) finish(plant, run);
}

export const passageWork = {
  name: 'passageWork', modes: ['flight'], sectors: Object.freeze(Object.keys(JOBS)),
  init(ctx) {
    beginEncounter(this, ctx);
    this.registry = ctx.registry;
    this.sequence = 0;
    const on = listen(this);
    on('scan:pulse', e => onScan(this, e));
    on('massline:throw', e => thrown(this, e));
    on('sector:exit', () => { this._stop(); this.offered = false; });
  },
  _stop() {
    if (!this.run) return;
    const light = actor(this.state, this.run.light);
    this.run = null;
    if (light?.alive && light.data?.passageShift) this.helpers.removeEntity?.(light.id);
  },
  destroy() {
    unsubscribe(this);
    this._stop();
    this.offered = false;
    this.registry = null;
  },
  update(_dt, state) {
    const job = JOBS[state.world?.currentSectorId];
    if (!job) return;
    const p = pilotFor(state), run = this.run;
    if (!run) {
      if (this.offered && p && job.mouths.every(pt => distXZ(p.pos, pt) > 200)) this.offered = false;
      if (!this.offered && p && job.mouths.some(pt => distXZ(p.pos, pt) <= HERE)) {
        this.offered = true;
        const best = kept(this, timingKey(job));
        message(this, { job }, `pulse ${scanKey(state)} here to ${job.prompt}${best ? ' · best ' + (best / 1000).toFixed(1) + 's' : ''}`);
      }
      return;
    }
    const light = actor(state, run.light);
    if (!p || p !== run.p || p.occupantGeneration !== run.life || run.job !== job
        || !light?.alive || state.simTime < run.start || distXZ(p.pos, light.pos) > 1800) return this._stop();
    if (state.simTime - run.start > 180) {
      this._stop();
      return message(this, run, 'Shift over · pulse at the entrance to retry');
    }
    if (job.site !== quay) tow(this, run);
    else if (run.chaseAt != null) Object.assign(light.pos, echoAt(state.simTime - run.chaseAt));
    if (this.run && !(run.load && run.shot) && state.simTime >= run.remind) instruct(this, run);
  },
};
