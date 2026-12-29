// Two optional drills at working machines. The world owns salvage, the field
// owner supplies all forces, and only a pilot's real Line can start a run.
import { getCombatKernel } from '../combat/kernel.js';
import { attachmentBindsOccupant } from '../combat/attachments.js';
import { distXZ } from '../core/math.js';
import { playerBearingLetter } from '../core/playerCompass.js';
import { killMachinePhase } from '../data/environmentalMachinery.js';
import { resolveActionLabel } from '../data/inputBindingLabels.js';
import { PRESS_TRIALS } from '../data/pressTrials.js';
import { sectorLocalToGlobalForSector } from '../data/sectorCoordinates.js';
import { getDressingRow, insertDressingRow } from '../world/dressingTable.js';
import { passageBarSpec, passageLoad } from '../world/flightPassageLayout.js';
import { isRacingCorridorSession } from '../world/racingCorridor.js';
import { solidDressingPlanFor } from '../world/solidDressing.js';
import { RECORD_KIND, stableRecordId } from '../world/worldRecordIdentity.js';
import { activeRaceMission } from './racingSteer.js';
import { spawnPointIsClear } from './spawnClearance.js';

const key = (state, action, empty) => resolveActionLabel(state, action, { empty });
const bearing = (from, to) => playerBearingLetter(to.x - from.x, to.z - from.z)
  + ' ' + Math.ceil(distXZ(from, to)) + ' m';

function pilotAt(state, site, range) {
  if (!site || state.mode !== 'flight' || state.world?.currentSectorId !== site.sectorId
    || state.run?.kind !== 'adventure' || isRacingCorridorSession(state)
    || state.nav?.autopilot?.active || state.player?.autopilot?.active
    || state.world.discovery?.[site.sectorId]?.machineShutdowns?.[site.machine.id]
    || state.ui?.docked || state.jump?.state === 'JUMPING' || activeRaceMission(state)) return null;
  const p = state.entities?.get(state.playerId);
  return p?.alive && !p.flags?.docked && distXZ(p.pos, site.machine.globalPos) <= range ? p : null;
}

function freeSeat(state, pos, radius, reserved) {
  return spawnPointIsClear(state, { ...pos, radius, clearance: radius + 8, horizon: .8,
    reserved: reserved ?? state.world.dressing?.rows?.filter(row => row.alive && row.collides) });
}

function mount(state, site, active) {
  const prior = active.dressing.find(row => row.pressTrial === site.id);
  if (prior && getDressingRow(state, prior.id)) return true;
  const specs = site.bars.map((_, i) => passageBarSpec(site, i));
  const solids = state.world.dressing?.rows?.filter(row => row.alive && row.collides);
  for (const [i, spec] of specs.entries()) {
    // The cage's draw reference reaches 72 m while its hull spans just
    // 54 m. Use its measured extent to keep the middle of the gap open
    // even on a Continue with the pilot parked between the two cages.
    const radius = spec.data.passageKeel ? site.bars[i][3] / 2
      : solidDressingPlanFor(spec.data.placeId, spec)?.silhouetteWu ?? spec.radius;
    if (!freeSeat(state, spec.pos, radius, solids)) return false;
  }
  for (const spec of specs) {
    const row = insertDressingRow(state, spec);
    active.dressing.push({ id: row.id, placeId: spec.data.placeId, pos: { ...row.pos }, pressTrial: site.id });
  }
  return true;
}

function cargoOwner(ctx, site, active) {
  const { state, registry } = ctx;
  const world = registry.get('world'), sector = state.world.sectors[site.sectorId], load = passageLoad(site);
  const recordId = stableRecordId(state.meta?.seed || 1, site.sectorId, RECORD_KIND.WRECK, 'worldOneOff:' + load.id);
  const original = () => state.entityList.find(e => e.alive && e.data?.worldRecordId === recordId);
  const record = () => state.world.records?.byId?.[recordId];

  // Continue restores a generic record shell. Refit that actor in place even
  // when the player towed it away or switched off the press before saving.
  // No actor means a dormant, spent or never-released load. Leave it alone.
  const restored = record() && original();
  if (restored && restored.data.oneOffId !== load.id) {
    world._decoratePhysicalOneOff(restored, load, sector, recordId, 'worldOneOff:' + load.id);
  }
  return { active, load, original, record, release() { world._spawnWorldOneOffs(sector, active, load); } };
}

function beginVisit(ctx, site, cargo, anvil) {
  const { state, bus, registry } = ctx;
  const { active, load, original, record } = cargo;
  const center = site.machine.globalPos;
  const present = () => state.world.activeSector === active && anvil.alive && state.entities.get(anvil.id) === anvil
    && anvil.data?.killMachineAnvilId === site.machine.anvil.id;
  const live = (range = 520) => present() && pilotAt(state, site, range);
  const say = text => bus.emit('toast', { text: site.name + ' · ' + text, ttl: 5, kind: 'info' });
  const lineKey = () => key(state, 'tether', 'Line');
  const bestKey = site.id + (site.gate ? '_cs' : '_speed');
  const format = site.gate ? n => (n / 100).toFixed(2) + ' s' : n => n + ' m/s';
  const goal = site.gate ? 'Pull north between the cages.' : 'Reel from NE of the plate. Cut early.';
  let invited = false, enabled = false, pending = false, lastSeq = 0, attempt = null;

  function offer(p) {
    pending = false;
    let body = original();
    if (!body && !record()) {
      const berth = sectorLocalToGlobalForSector(load.offsetLocal, site.sectorId);
      if (site.gate) {
        const phase = killMachinePhase(site.machine, state.simTime);
        if (phase.phase !== 'calm' || phase.remainingS < 3) {
          pending = true;
          say('Plate drops on the next calm. Wait north of the cages.');
          return;
        }
      }
      if (!freeSeat(state, berth, load.radius)) {
        say('Rack occupied. Move clear and scan again.');
        return;
      }
      cargo.release();
      body = original();
    }
    if (body && distXZ(body.pos, center) < 330) {
      say(lineKey() + ' line ' + body.data.name + ' ' + bearing(p.pos, body.pos) + '. ' + goal);
    } else say('Use another loose wreck. ' + goal);
  }

  function scan(e) {
    const p = live(680);
    if (!p || e?.source !== 'player-scanner' || e.scannerId !== p.id || e.scannerGeneration !== p.occupantGeneration
      || e.simTime !== state.simTime || e.pos?.x !== p.pos.x || e.pos.z !== p.pos.z
      || !Number.isSafeInteger(e.seq) || e.seq <= lastSeq || e.seq !== registry.get('scanner')?._pulseSeq) return;
    lastSeq = e.seq;
    const d = distXZ(p.pos, center);
    if (d > 345) {
      if (e.radius >= d) say(bearing(p.pos, center) + (site.gate
        ? ' · Dive under the east truss or approach the cages from the north.'
        : ' · Dive under the spar or line up NE of the plate for a sling.'));
      return;
    }
    enabled = true; invited = true;
    offer(p);
  }

  function latch(e) {
    if (!enabled) return;
    const p = live();
    if (!p || e?.sourceId !== p.id) return;
    attempt = null;
    const body = state.entities.get(e.targetId);
    if (!body?.alive || body.occupantGeneration !== e.targetGeneration || body.flags?.missionPinned || body.data?.missionId
      || !['wreck', 'payload'].includes(body.type) || !body.collides || body.physicsBody?.dynamic === false
      || distXZ(body.pos, center) > (site.gate ? 120 : 245)) return;
    const line = getCombatKernel(ctx).attachments.get(e.attachmentId);
    if (line?.state !== 'active' || line.ownerId !== p.id || line.targetId !== body.id
      || !attachmentBindsOccupant(line, body.id, body.occupantGeneration)) return;
    attempt = { line, body, generation: body.occupantGeneration, pilot: p, life: p.occupantGeneration, start: state.simTime,
      from: { x: body.pos.x, z: body.pos.z }, at: state.simTime };
    const wind = key(state, 'reelIn', 'reel in');
    say(site.gate ? 'Fly north. Hold ' + wind + ' until the load clears the cages.'
      : 'Hold ' + wind + ' to reel. ' + lineKey() + ' cuts the Line. A surge speeds the shot.');
  }

  function valid() {
    const a = attempt;
    return a && a.pilot === live() && a.pilot.occupantGeneration === a.life
      && a.body.alive && state.entities.get(a.body.id) === a.body
      && a.body.occupantGeneration === a.generation && state.simTime - a.start < 35
      && distXZ(a.body.pos, center) < 470;
  }

  function finish(score) {
    const flags = state.story?.flags;
    const prior = flags?.[bestKey];
    const best = !prior || (site.gate ? score < prior : score > prior);
    if (best && flags) flags[bestKey] = score;
    say((site.gate ? 'Pulled clear in ' : 'Plate struck at ') + format(score)
      + (best ? ' · New best' : ' · Best ' + format(prior)));
    attempt = null;
  }

  // The cargo, not the ship, must cross the gap on the same live Line.
  function crossed() {
    const { body, from, at, start } = attempt;
    const end = body.pos, z = center.z + site.gate.z;
    if (from.z < z && end.z >= z) {
      const f = (z - from.z) / (end.z - from.z);
      if (Math.abs(from.x + (end.x - from.x) * f - center.x) <= site.gate.halfWidth) {
        finish(Math.max(1, Math.round((at - start + (state.simTime - at) * f) * 100)));
        return;
      }
    }
    from.x = end.x; from.z = end.z; attempt.at = state.simTime;
  }

  function released(e) {
    if (!valid() || e?.targetId !== attempt.body.id || e.targetGeneration !== attempt.generation
      || attempt.line.breakReason !== 'tether_cut') return;
    if (site.gate) { crossed(); attempt = null; }
    else if (distXZ(attempt.from, attempt.body.pos) >= 10) attempt.cut = state.simTime;
  }

  function impact(e) {
    if (attempt?.cut == null || state.simTime - attempt.cut > 6 || !valid()) return;
    const left = e.aId === attempt.body.id;
    if ((!left && e.bId !== attempt.body.id) || (left ? e.aGeneration : e.bGeneration) !== attempt.generation) return;
    if ((left ? e.bId : e.aId) !== anvil.id || anvil.occupantGeneration !== (left ? e.bGeneration : e.aGeneration)
      || e.tick !== state.tick
      || !(e.preSolveClosingSpeed >= 10) || !Number.isFinite(e.preSolveClosingSpeed)) return;
    finish(Math.round(e.preSolveClosingSpeed));
  }

  const off = [bus.on('scan:pulse', scan), bus.on('tether:latched', latch), bus.on('tether:released', released)];
  if (!site.gate) off.push(bus.on('physics:impact', impact));
  return {
    present, dispose() { for (const unsubscribe of off) unsubscribe?.(); },
    update(p) {
      if (attempt && (!valid() || (attempt.cut == null && attempt.line.state !== 'active'))) attempt = null;
      if (site.gate && attempt) crossed();
      if (distXZ(p.pos, center) > 345) {
        pending = false; return;
      }
      if (!invited) {
        invited = true;
        const best = state.story?.flags?.[bestKey];
        const prompt = best ? ' try again · Best ' + format(best)
          : original() || record() ? ' start a run with loose wreckage' : ' release ' + load.name;
        say(key(state, 'scanPulse', 'Scan') + prompt + '. ' + goal);
      }
      if (pending) {
        const phase = killMachinePhase(site.machine, state.simTime);
        if (phase.phase === 'calm' && phase.remainingS >= 3) offer(p);
      }
    },
  };
}

export function createPressTrials(ctx) {
  let visit, cargo;
  function reset() { visit?.dispose(); visit = null; cargo = null; }
  return { reset, update() {
    const { state, registry } = ctx;
    const site = PRESS_TRIALS[state?.world?.currentSectorId];
    const active = state?.world?.activeSector;
    if (cargo && cargo.active !== active) reset();
    if (!site || !Array.isArray(active?.dressing) || state.run?.kind !== 'adventure'
      || !registry?.get('world')?._spawnWorldOneOffs) return;
    cargo ??= cargoOwner(ctx, site, active);
    const p = pilotAt(state, site, 680);
    if (visit && (!p || !visit.present())) { visit.dispose(); visit = null; }
    if (!p) return;
    if (!visit) {
      const anvil = state.entityList.find(e => e.alive && e.data?.killMachineAnvilId === site.machine.anvil.id);
      if (anvil && mount(state, site, active)) visit = beginVisit(ctx, site, cargo, anvil);
    }
    visit?.update(p);
  } };
}
