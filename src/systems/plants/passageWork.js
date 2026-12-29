// Optional shift trials. A real pulse at a charted threshold starts one.
// The gold ring is a sight, never a collider, target, course or cargo owner.
import { beginEncounter, keep, kept, listen, unsubscribe } from '../plantSupport.js';
import { actor, spawnActor } from '../plantLane.js';
import { activeRaceMission, resolveSteeringView } from '../racingSteer.js';
import { MOORING_TUNING, mooringAlarmHit } from './mooringAlarms.js';
import { bellhopRings } from '../../characters/bellhopRules.js';
import { rookBoothEligible } from '../../characters/rookRules.js';
import { entityIndexLane } from '../../core/entityIndexRead.js';
import { finiteXZ, distXZ } from '../../core/math.js';
import { isDynamicPhysicsBodyEntity, queuePhysicsImpulse } from '../../core/physicsAuthority.js';
import { playerBearingLetter } from '../../core/playerCompass.js';
import { PASSAGE_BY_SECTOR, passagePoint } from '../../data/flightPassages.js';
import { resolveActionLabel } from '../../data/inputBindingLabels.js';
import { bodyMassT } from '../../data/lineProgression.js';
import { passageJobFor, passageTimeKey, SHIFT_START_RADIUS as HERE } from '../../data/passageJobs.js';
import { livePhoebeChimeFloor } from '../../data/phoebePracticeConnection.js';
import { sectorLocalToGlobalForSector } from '../../data/sectorCoordinates.js';
import { VAULT_BY_SECTOR } from '../../data/wreckVaults.js';
import { worldLoadRecovery } from '../../data/worldOneOffs.js';
import { freightClearance } from '../masslineControlLaw.js';
import { getDressingRow, isSolidDressingRow } from '../../world/dressingTable.js';
import { mountedPassageRows, swingQuarryArm } from '../../world/flightPassageRun.js';
import { stableRecordId } from '../../world/worldRecords.js';
import { blowhole, darkroom, exchange, exposePlate, iceSignal, orrery, postOffice,
  postOfficeHit, sampleIceGate, vaultSignalHint } from '../vaultSignals.js';

const RING = 84;
const mouth = site => sectorLocalToGlobalForSector(site.entry, site.sectorId);
const point = (site, x, z) => sectorLocalToGlobalForSector(passagePoint(site, x, z), site.sectorId);
const quay = PASSAGE_BY_SECTOR.sector_nereid_shoal;
const radio = VAULT_BY_SECTOR[quay.sectorId];
const auger = PASSAGE_BY_SECTOR.sector_hyperion_cut;
const garden = PASSAGE_BY_SECTOR.sector_charon_expanse;
const elbow = PASSAGE_BY_SECTOR.sector_eris_margin;
const cradle = PASSAGE_BY_SECTOR.sector_phoebe_echo;
const ward = VAULT_BY_SECTOR.sector_io_reach;
const quarry = VAULT_BY_SECTOR.sector_pallas_drift;
const pit = point(quarry, 0, 0);
const WEIGH_SPEED = 60;
const pitLine = run => Math.max(32, Math.ceil(freightClearance(run.p, run.load)));
// A separate practice record keeps the Drift Choir and CB-9 stories local to
// their authors. The clean threshold is checked against LAST_POD in the tests.
const PRACTICE_CUT_IMPULSE = 900;
export function softCut(impulse) {
  return Number.isFinite(impulse) && Math.abs(impulse) <= PRACTICE_CUT_IMPULSE;
}
const DRUMS = cradle.bars.flatMap(([kind, x, z], i) => kind === 'drum'
  ? [{ key: cradle.id + '/structure/' + i, pos: point(cradle, x, z) }] : []);
const STRUCK = cradle.id + '_drums';
const DECKS = ward.bars.filter(b => b[5]).map(([, x, z]) => point(ward, x < 0 ? 82 : -82, z));
const WARD_CENTER = point(ward, 0, 0);
const deckSample = p => ({ x: p.pos.x, z: p.pos.z, vx: p.vel.x, vz: p.vel.z });
const JOBS = {
  [exchange.sectorId]: { ...postOffice, ...passageJobFor(exchange) },
  [orrery.sectorId]: { ...darkroom, ...passageJobFor(orrery) },
  [blowhole.sectorId]: {
    site: blowhole, ...passageJobFor(blowhole), mouths: [mouth(blowhole)], radius: 40,
    factionId: 'faction_free',
    log: 'The research station has your pressure trace. The rays in the mineral crescent respond to silence. Give them twelve quiet seconds.',
  },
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
  [elbow.sectorId]: {
    site: elbow, ...passageJobFor(elbow), mouths: [mouth(elbow)], goal: point(elbow, 45, 235),
  },
  [cradle.sectorId]: {
    site: cradle, ...passageJobFor(cradle), mouths: [mouth(cradle)],
  },
  [ward.sectorId]: {
    site: ward, ...passageJobFor(ward), mouths: [mouth(ward)], goal: DECKS[0],
  },
  [quarry.sectorId]: {
    site: quarry, ...passageJobFor(quarry), mouths: [mouth(quarry)], goal: mouth(quarry),
    factionId: 'faction_mts', radius: 72,
    log: 'Drift Market accepts the weigh slip. Keep the load. RAVEL takes on pilots who can juggle three at once.',
  },
};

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
  const radius = run.job.radius ?? (run.job.site === ward ? 100 : run.job.site === cradle ? 35 : RING);
  return spawnActor(plant, {
    type: 'beacon', pos: { ...pos }, vel: { x: 0, z: 0 }, radius: 6, mass: 1e6, hull: 1, hullMax: 1,
    collides: false, physicsBody: false, homeSectorId: run.job.site.sectorId,
    data: { circuitMark: true, ringRadius: radius, visualRadius: radius, masslineTetherable: false, scanLabel: run.job.name,
      passageDeck: run.deck, vaultHint: vaultSignalHint(run),
      homeSectorId: run.job.site.sectorId, parentType: 'story_prop', passageShift: true,
      passagePilotId: run.p.id, passagePilotLife: run.life },
  });
}

function message(plant, run, text, kind = 'info') {
  run.remind = plant.state.simTime + 9;
  plant.bus.emit('toast', { kind, text: `${run.job.name} · ${text}`, ttl: 5 });
}

function finish(plant, run, word) {
  const { state, bus } = plant, { job } = run;
  const time = Math.max(1, Math.round((state.simTime - run.start) * 1000));
  const key = passageTimeKey(job.site, run.pace), best = kept(plant, key);
  plant._stop();
  if (!best || time < best) keep(plant, key, time);
  if (!best && job.factionId) {
    bus.emit('faction:repDelta', { factionId: job.factionId, delta: 2, reason: job.site.id + '_shift' });
    bus.emit('comms:log', { from: job.name, text: job.log, t: state.simTime });
  }
  // A completed manoeuvre can fall inside the opening throw lesson or a
  // firefight. Give it the same short finish as the flight through the beams.
  const result = word || (job.site === auger ? 'Caught' : job.site === garden ? 'Primed' : 'Resolved');
  const record = (!best || time < best) && job.site !== cradle ? ' best' : '';
  bus.emit('toast', { kind:'stunt', channel:'stunt', ttl:3.4,
    text:`${result} ${(time / 1000).toFixed(2)}s${record}` });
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
    if (job.site === ward) {
      run.deck = 1;
      run.last = deckSample(p);
    }
    if (job.site === blowhole) {
      sampleIceGate(run);
      run.goal = iceSignal(run, resolveSteeringView(state) === 'racing');
    } else if (job.site === cradle) {
      const mask = kept(plant, STRUCK) | 0;
      // Nearest unplayed drum to the crystal. Any physical drum counts.
      run.goal = (DRUMS.findLast((d, n) => !(mask & (1 << n))) || DRUMS.at(-1)).pos;
    } else run.goal = job.goal || job.fixes[i];
    run.light = ring(plant, run, job.site === quarry ? pit : run.goal);
    if (!run.light) return;
    plant.run = run;
    if (job.site === exchange) run.stopShot = plant.bus.on('projectile:hit', e => stamp(plant, e));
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
  const hint = vaultSignalHint(run);
  if (hint) {
    light.data.vaultHint = hint;
    return message(plant, run, `${hint} · ${aim}`);
  }
  if (job.site === ward) {
    if (!run.pace) {
      const dive = resolveActionLabel(state, 'forward'), boost = resolveActionLabel(state, 'boost');
      return message(plant, run, `all below 150 m/s or all 150+ · in Chase, ${dive} dive 1s before ${boost} boost`);
    }
    return message(plant, run, `deck ${run.deck}/3 · ${aim} · stay ${run.pace === 'quiet' ? 'below 150' : 'at 150+'} m/s`);
  }
  if (job.site === quay) {
    const goal = run.chaseAt != null ? 'catch the moving echo' : run.mouth ? 'far end of Sunken Quay' : 'far end of Signal House';
    return message(plant, run, `${goal} · ${aim} · pulse ${scanKey(state)} inside gold`);
  }
  const line = ropeKey(state);
  light.data.passagePickupId = null;
  light.data.passagePickupLife = null;
  if (job.site === quarry) {
    Object.assign(light.pos, run.load ? run.goal : pit);
    if (run.load && run.advice) {
      light.data.vaultHint = run.advice;
      return message(plant, run, run.advice);
    }
    light.data.vaultHint = run.load ? `Tow freight into gold · ≤${WEIGH_SPEED} m/s` : 'Bring a loose 15–94 t wreck inside';
    if (run.load) {
      const reel = resolveActionLabel(state, 'reelIn', { empty: 'Winch' });
      if (run.arm && !run.arm.open) {
        light.data.vaultHint = 'Conveyor turning · wait for the gap';
        return message(plant, run, light.data.vaultHint);
      }
      if (!run.arm && p.pos.y < -35 && distXZ(p.pos, pit) < 115) {
        light.data.vaultHint = `${reel} reel to ${pitLine(run)} m to open the chute`;
        return message(plant, run, light.data.vaultHint);
      }
      return message(plant, run, `${light.data.vaultHint} · ${reel} reel in for tight turns`);
    }
  }
  if (!run.load) {
    const rows = entityIndexLane(state, 'wrecks') || state.entities.values();
    for (const body of rows) {
      if (body.data?.scanned && body.data.oneOffId === job.site.id + '_load' && eligible(state, body, job.site)
          && inReach(run, body)) {
        light.data.passagePickupId = body.id;
        light.data.passagePickupLife = body.occupantGeneration;
        return message(plant, run, `${line} latch the ${job.site.load[4]} · ${direction(p.pos, body.pos)}`);
      }
    }
    return message(plant, run, job.site === quarry ? light.data.vaultHint : `${line} bring a loose 15–94 t wreck to the passage`);
  }
  const action = job.site === auger ? `clear the drum · ${line} release toward gold at 25 m/s or faster`
    : job.site === elbow ? `tow into gold · ease off, then ${line} cut`
    : job.site === cradle ? `swing into any drum or ${line} throw · gold marks one`
    : `tow into gold at 45 m/s or less · ${resolveActionLabel(state, 'brake')} brake for 2s`;
  message(plant, run, `${action} · ${aim}`);
}

// Use the Rope owner's live release receipt. A bare event, a slow drop,
// the cockpit or a different wreck crossing the light cannot sound the shaft.
function thrown(plant, event) {
  const { state } = plant;
  if (!event || (!plant.run && state.world.currentSectorId !== cradle.sectorId)) return;
  const shot = state.massline2?.throw?.lastThrow;
  const run = plant.run || freeStrike(plant, shot?.payloadId, shot?.cut?.attachmentId);
  if ((run?.job.site !== auger && run?.job.site !== cradle) || !run.load) return;
  if (!shot?.physicsEarned || !shot.cut?.accepted || shot.cut.reason !== 'tether_cut'
      || shot.releaseId !== event.releaseId || shot.tick !== state.tick
      || shot.cut?.attachmentId !== run.line || shot.payloadId !== run.load.id || shot.payloadGeneration !== run.gen
      || !live(state, run.load, run.gen) || (run.job.site === auger && distXZ(run.load.pos, run.goal) <= RING)) return;
  run.shot = shot;
  if (run.job.site === cradle) plant.cast = run;
}

function absorb(state, body, fraction, source) {
  const scale = bodyMassT(body) * fraction;
  queuePhysicsImpulse(body, { x: -body.vel.x * scale, z: -body.vel.z * scale }, { tick: state.tick, source });
}

function inReach(run, body) {
  if (run.job.site === quarry) {
    // The cargo must start behind the first conveyor. A spare hull outside
    // the quarry or a pile beside the weighing station cannot count.
    const dx = body.pos.x - pit.x, dz = body.pos.z - pit.z;
    const z = dz * quarry.cos - dx * quarry.sin;
    return z > -55 && z < 156 && Math.abs(dx * quarry.cos + dz * quarry.sin) < 155;
  }
  if (run.job.site === elbow || run.job.site === cradle) return distXZ(body.pos, run.job.mouths[0]) < 650;
  return distXZ(body.pos, run.job.mouths[0]) < 520 && distXZ(body.pos, run.goal) > RING + 90;
}

function scaleAdvice(state, run, distance, speed) {
  const { p, load, goal, job } = run;
  const along = (load.pos.z - goal.z) * quarry.cos - (load.pos.x - goal.x) * quarry.sin;
  if (along < -job.radius) return 'Past the scale · turn back into gold';
  // Leave time to react, then scrub excess approach speed while the load
  // catches up. Waiting for the cargo to arrive can squander the whole ring.
  const fast = Math.max(speed, Math.hypot(p.vel.x, p.vel.z));
  const lead = Math.min(196, job.radius + fast * .72 + (fast * fast - WEIGH_SPEED ** 2) / 210);
  if (fast > WEIGH_SPEED && distance <= lead) {
    const brake = resolveActionLabel(state, 'brake', { empty: 'Full stop' });
    return `${brake} brake · load ≤${WEIGH_SPEED} m/s`;
  }
  return distXZ(p.pos, goal) <= job.radius ? 'Keep pulling · freight still outside' : null;
}

function tow(plant, run) {
  const { state } = plant, { job, p } = run;
  const held = heldLoad(state, p, job.site);
  if (held && (!run.load || run.line !== state.player.tether.attachmentId)
      && inReach(run, held)) {
    run.load = held;
    run.gen = held.occupantGeneration;
    run.line = state.player.tether.attachmentId;
    run.still = run.shot = run.relaxed = null;
    run.advice = null;
    instruct(plant, run);
  }
  if (!run.load) return;
  const body = run.load, now = state.simTime;
  if (!live(state, body, run.gen) || (held !== body && !eligible(state, body, job.site))) {
    run.load = null;
    if (job.site === quarry) instruct(plant, run);
    return;
  }
  const distance = distXZ(body.pos, run.goal), speed = Math.hypot(body.vel.x, body.vel.z);
  if (run.shot && !held && now - run.shot.time <= 7) {
    if (job.site === cradle) return;
    if (distance <= RING && speed >= 25) {
      // The test head catches the bucket. It stays here for another throw or a salvage cut.
      absorb(state, body, 1, 'plants:passageWork:drill');
      finish(plant, run);
    }
    return;
  }
  if (held !== body || run.line !== state.player.tether.attachmentId) {
    run.load = null;
    if (job.site === quarry) return instruct(plant, run);
    message(plant, run, 'Line clear · bring a load back to the passage to retry');
    return;
  }
  if (job.site === quarry) {
    if (!run.arm && p.pos.y < -35 && distXZ(p.pos, pit) < 115 && inReach(run, body)) {
      const paidOut = state.combat.attachments.byId[run.line].restLength;
      if (paidOut > 0 && paidOut <= pitLine(run)) {
        run.arm = swingQuarryArm(state);
        if (run.arm) instruct(plant, run);
      }
    }
    if (run.arm?.open && !run.announced) {
      run.announced = true;
      actor(state, run.light).data.vaultHint = `Chute open · tow into gold ≤${WEIGH_SPEED} m/s`;
      plant.bus.emit('audio:cue', { id: 'sfx_rubric_clamp', position: { ...run.arm.row.pos }, gain: .7 });
      message(plant, run, 'Chute open · turn back between the blue lamps');
    }
    const atScale = distance <= job.radius;
    if (atScale && speed <= WEIGH_SPEED) return finish(plant, run, 'Weighed');
    const advice = scaleAdvice(state, run, distance, speed);
    if (run.advice !== advice) {
      run.advice = advice;
      instruct(plant, run);
    }
    return;
  }
  if (job.site === elbow && distance <= RING) {
    const relaxed = softCut(state.combat.attachments.byId[run.line].lastImpulse);
    if (run.relaxed !== relaxed || now >= run.remind) {
      run.relaxed = relaxed;
      message(plant, run, relaxed ? `Line slack · ${ropeKey(state)} cut now` : 'Line tight · coast alongside the load');
    }
  } else run.relaxed = null;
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

// The attachment is still in the combat roster during the break callback.
// Match both lives and this tick's recorded release before reading the load.
function cut(plant, e) {
  const { run, state } = plant;
  if (run?.job.site !== elbow || !run.load || e?.attachmentId !== run.line || e.reason !== 'tether_cut') return;
  const a = state.combat?.attachments?.byId?.[run.line];
  if (a?.state !== 'broken' || a.brokenTick !== state.tick || a.breakReason !== e.reason
      || a.lastImpulse !== e.impulse || !Number.isFinite(e.impulse) || a.id !== e.attachmentId
      || a.ownerId !== run.p.id || e.actorId !== a.ownerId || e.ownerId !== a.ownerId
      || a.ownerGeneration !== run.life || e.ownerGeneration !== run.life
      || a.targetId !== run.load.id || e.targetId !== run.load.id
      || a.targetGeneration !== run.gen || e.targetGeneration !== run.gen
      || pilotFor(state) !== run.p || run.p.occupantGeneration !== run.life
      || !live(state, run.load, run.gen) || !eligible(state, run.load, elbow)
      || distXZ(run.load.pos, run.goal) > RING) return;
  const load = Math.abs(e.impulse);
  if (softCut(load)) return finish(plant, run, 'Released');
  run.load = null;
  message(plant, run, `Hard yank · ${ropeKey(state)} latch again and coast with the load`);
}

// The first strike closes the timed shift. Keep playing the instrument
// with the Line or another throw, without a return trip or a new marker.
function freeStrike(plant, id, line) {
  const { state } = plant;
  if (line == null || !kept(plant, STRUCK)) return;
  const load = state.entities.get(id);
  if (!eligible(state, load, cradle)) return;
  const p = pilotFor(state);
  if (p) return { p, life: p.occupantGeneration, load, gen: load.occupantGeneration, line, job: JOBS[cradle.sectorId] };
}

function strike(plant, hit) {
  const { state } = plant;
  if (state.world.currentSectorId !== cradle.sectorId || hit?.contactAdmitted !== true
      || hit.backend !== 'rapier-dynamic' || hit.tick !== state.tick || !bellhopRings(hit.impulse)) return;
  const rope = state.player.tether;
  const run = plant.run || (rope?.active ? freeStrike(plant, rope.targetId, rope.attachmentId) : plant.cast);
  if (run?.job.site !== cradle || !run.load) return;
  const { load, p, gen } = run;
  const first = hit.aId === load.id;
  if ((!first && hit.bId !== load.id) || (first ? hit.aGeneration : hit.bGeneration) !== gen
      || pilotFor(state) !== p || p.occupantGeneration !== run.life || !live(state, load, gen)
      || !eligible(state, load, cradle)) return;
  const held = heldLoad(state, p, cradle);
  if (held ? held !== load || state.player.tether.attachmentId !== run.line
    : !run.shot || state.simTime < run.shot.time || state.simTime - run.shot.time > 7 || load.data.lastThrowerId !== p.id) return;
  const row = getDressingRow(state, first ? hit.bId : hit.aId);
  if (!isSolidDressingRow(row) || row.physicsBody?.dynamic !== false || row.homeSectorId !== cradle.sectorId
      || row.data?.passageId !== cradle.id || distXZ(row.pos, load.pos) > row.radius + load.radius + 12
      || !mountedPassageRows(state)?.some(d => d.id === row.id && d.passageId === cradle.id)) return;
  const n = DRUMS.findIndex(d => d.key === row.data.worldRecordId);
  if (n < 0 || state.tick - (plant.rung[n] ?? -Infinity) < 24) return;
  plant.rung[n] = state.tick;
  const previous = kept(plant, STRUCK) | 0;
  const mask = keep(plant, STRUCK, previous | (1 << n));
  const count = DRUMS.filter((_, i) => mask & (1 << i)).length;
  plant.bus.emit('audio:cue', { id: 'sfx_discovery_plate_note', position: { ...row.pos }, gain: 0.5, rate: 0.8 + n * 0.1 });
  if (plant.run) finish(plant, run, `Drums ${count}/5`);
  else if (mask !== previous) plant.bus.emit('toast', { kind: 'stunt', channel: 'stunt', ttl: 2.6, text: `Drums ${count}/5` });
  if (mask === previous) return;
  if (!previous) return message(plant, run, 'Keep swinging · ring the four pink drums');
  const tuner = count === DRUMS.length && livePhoebeChimeFloor(state);
  if (tuner) message(plant, run, `All five · try CB-9 · ${direction(p.pos, tuner.pos)}`);
}

// The middle deck is barely 100 m from the outer two. The alarm circles
// overlap, so only a forward crossing of each deck's own plane can count.
function checkDeck(plant, run, light, last) {
  const { p } = run;
  const { cos, sin } = ward;
  const along = pos => (pos.z - light.pos.z) * cos - (pos.x - light.pos.x) * sin;
  const a = along(last), b = along(p.pos);
  if (!(a < 0 && b >= 0)) return;
  const f = -a / (b - a);
  const x = last.x + (p.pos.x - last.x) * f, z = last.z + (p.pos.z - last.z) * f;
  if (Math.abs((x - WARD_CENTER.x) * cos + (z - WARD_CENTER.z) * sin) > 130
      || distXZ({ x, z }, light.pos) > MOORING_TUNING.alarmRadiusWu) {
    plant._stop();
    return message(plant, run, 'Missed a gate · scan at Ward Nine to retry');
  }
  // Ambient plants sample at 6 Hz. Judge the speed at the crossing, even
  // if the pilot brakes before the next sample arrives.
  const vel = { x: last.vx + (p.vel.x - last.vx) * f, z: last.vz + (p.vel.z - last.vz) * f };
  const hit = mooringAlarmHit({ pos: { x, z }, vel }, { pos: light.pos, radius: 0 });
  const pace = hit ? 'loud' : 'quiet';
  if (hit) plant.bus.emit('audio:cue', { id: 'warning', position: { ...light.pos }, gain: 0.42, rate: 1.6 });
  if (run.pace && pace !== run.pace) {
    plant._stop();
    return message(plant, run, 'Mixed speeds · cross all three below 150 m/s or all at 150+');
  }
  light.data.passagePace = run.pace = pace;
  if (run.deck === DECKS.length) return finish(plant, run, hit ? 'Loud' : 'Quiet');
  Object.assign(light.pos, DECKS[run.deck]);
  light.data.passageDeck = ++run.deck;
  // A tuned ship at full burn can cross two gates in one plant sample.
  if (along(p.pos) >= 0) checkDeck(plant, run, light, last);
}

function stamp(plant, e) {
  const { run, state } = plant;
  if (run?.job.site !== exchange || pilotFor(state) !== run.p || run.p.occupantGeneration !== run.life) return;
  const light = actor(state, run.light);
  const reply = postOfficeHit(state, run, e, light);
  if (!reply) return;
  if (reply === 'sent') return finish(plant, run, 'Delivered');
  if (reply === 'outside') return message(plant, run, 'Fly inside the sorting floor before the second shot');
  instruct(plant, run);
}

export const passageWork = {
  name: 'passageWork', modes: ['flight'], sectors: Object.freeze(Object.keys(JOBS)),
  init(ctx) {
    beginEncounter(this, ctx);
    this.registry = ctx.registry;
    this.sequence = 0;
    this.rung = [];
    this.cast = null;
    const on = listen(this);
    on('scan:pulse', e => onScan(this, e));
    on('massline:throw', e => thrown(this, e));
    on('tether:broken', e => cut(this, e));
    on('physics:impact', e => strike(this, e));
    const leave = () => { this._stop(); this.offered = false; this.rung.length = 0; this.cast = null; };
    on('sector:exit', leave);
    on('save:loaded', leave);
  },
  _stop() {
    if (!this.run) return;
    const light = actor(this.state, this.run.light);
    this.run.stopShot?.();
    this.run = null;
    if (light?.alive && light.data?.passageShift) this.helpers.removeEntity?.(light.id);
  },
  destroy() {
    unsubscribe(this);
    this._stop();
    this.cast = null;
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
        const best = kept(this, passageTimeKey(job.site));
        if (job.site === ward) {
          const records = ['quiet', 'loud'].map(pace => {
            const time = kept(this, passageTimeKey(job.site, pace));
            return time ? ` · ${pace} ${(time / 1000).toFixed(1)}s` : '';
          });
          return message(this, { job }, `pulse ${scanKey(state)} here to ${job.prompt}${records.join('')}`);
        }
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
    if (job.site === ward) {
      checkDeck(this, run, light, run.last);
      run.last = deckSample(p);
    }
    else if (job.site === blowhole) {
      const note = sampleIceGate(run);
      if (note === 'miss') {
        this._stop();
        return message(this, run, 'Missed the opening · scan at the violet lights to retry');
      }
      if (note && note !== 'next') {
        run.pace = note;
        return finish(this, run, note === 'rise' ? 'Breach' : note === 'weave' ? 'Weave' : 'Mixed');
      }
      const steep = resolveSteeringView(state) === 'racing';
      if (note || steep !== run.steep) {
        Object.assign(light.pos, iceSignal(run, steep));
        run.remind = state.simTime;
      }
    }
    else if (job.site === orrery) {
      if (exposePlate(state, run, light)) return finish(this, run, 'Developed');
      if (light.data.vaultHint !== vaultSignalHint(run)) run.remind = state.simTime;
    }
    else if (job.site !== quay && job.site !== exchange) tow(this, run);
    else if (run.chaseAt != null) Object.assign(light.pos, echoAt(state.simTime - run.chaseAt));
    if (this.run && !(run.load && run.shot) && state.simTime >= run.remind) instruct(this, run);
  },
};
