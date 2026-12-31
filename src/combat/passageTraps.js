// The pilot brings the pursuer and chooses the shot. A marked drum or slag
// outcrop is still fixed cover. Neither a scan nor an approach can set it off.
import { isDynamicPhysicsBodyEntity } from '../core/physicsAuthority.js';
import { projectileAtContact } from '../core/projectileFlight.js';
import { queryNearbyEntities } from '../core/spatialQuery.js';
import { isSurfaceContactReceipt } from '../core/surfaceContact.js';
import { COMMODITY_MASS_BY_ID } from '../data/commodities.js';
import { PASSAGE_BY_SECTOR, passageTrapKey, passageTrapSpent } from '../data/flightPassages.js';
import { bossOf } from '../systems/capitalBossRecord.js';
import { spawnJettisonedCargoPod } from '../systems/lootShards.js';
import { getDressingRow, isSolidDressingRow } from '../world/dressingTable.js';
import { mountedPassageRows } from '../world/flightPassageRun.js';
import { canFightInPassage } from '../world/passageActivity.js';
import { publishBlastShove } from './blastShove.js';
import { AWARENESS, classifyContact, isSurrenderedContact, RELATION } from './contactClassifier.js';
import { readRecentImpulseProvenance, resolveCollisionLaw } from './impulseKernel.js';
import { LIFECYCLE } from './lifecycle.js';
import { pitchedVolleyLineOfSight } from './lineOfSight.js';
import { deliverPhysicalImpulseDetailed } from './physicalEffects.js';

const CHARGE_S = 16;
const DECK_BAND = 24;
const SLAM_TICKS = 75;
const LIFT_BARS = [0];
const FUEL = 'cmdty_fuel_cells';
const heard = new WeakSet();
const hints = new WeakMap();
const launched = new WeakMap();

function liveSite(state) {
  const site = PASSAGE_BY_SECTOR[state.world?.currentSectorId];
  if ((site?.trap || site?.freightLift) && canFightInPassage(state)) return site;
}

function pursuers(state, row, trap) {
  const nearby = queryNearbyEntities(state, row.pos, trap.radius, [], state.entityIndex?.shipLike);
  const out = [];
  for (const e of nearby) {
    if ((e.type !== 'ship' && e.type !== 'drone') || e.id === state.playerId || !e.alive || !e.collides
        || e.flags?.docked || !e.pos || e.data?.scenarioActorId || bossOf(e) || e.data?.encounterBoss
        || isSurrenderedContact(e) || !isDynamicPhysicsBodyEntity(e)) continue;
    const dx = e.pos.x - row.pos.x, dz = e.pos.z - row.pos.z, dy = (e.pos.y || 0) - (row.pos.y || 0);
    const distance = Math.hypot(dx, dz);
    if (!(distance > 0) || Math.abs(dy) > DECK_BAND || Math.hypot(distance, dy) > trap.radius) continue;
    if (trap.kind === 'drain' && !(e.shield > 0)) continue;
    const contact = classifyContact(state, e);
    if (contact.lifecycle !== LIFECYCLE.ALIVE || contact.awareness !== AWARENESS.ENGAGED || !contact.observed) continue;
    // The other rail, a loose wreck or an intervening ship screens the pulse.
    if (!pitchedVolleyLineOfSight(state, row, e.pos, [e.id], [{ from: row.pos, to: e.pos, radius: 0.5 }])) continue;
    out.push({ e, distance, nx: dx / distance, nz: dz / distance });
  }
  return out.sort((a, b) => a.distance - b.distance || a.e.id - b.e.id);
}

function drain(owner, target, site) {
  const kernel = owner.ensureKernel();
  const ion = Math.min(120, target.shield) / kernel.catalog.damageModel.shieldMultipliers.ion;
  const result = kernel.routeDamage({
    attackerId: owner.state.playerId, targetId: target.id, targetGeneration: target.occupantGeneration,
    packet: { channels: { ion }, flags: { shieldOnly: true } },
    origin: { kind: 'passage', id: site.id },
  });
  return result.ok && result.shieldDamage > 0 ? result.shieldDamage : 0;
}

function blast(owner, { e, nx, nz, distance }, trap, weaponId) {
  const { state, bus } = owner;
  // The vent pushes away from the rock. The slam, its cause and any damage
  // belong to native contact. A badly timed shot can simply throw a foe clear.
  const mass = e.physicsBody.mass;
  const force = Math.min(mass, 65) * (165 - 55 * distance / trap.radius);
  const tag = 'slag_vent';
  const delivered = deliverPhysicalImpulseDetailed(state, e, { x: nx * force, z: nz * force },
    { actorId: state.playerId, weaponId, tag, appliedTick: state.tick });
  if (!delivered.accepted || !(delivered.deltaV > 0)) return false;
  publishBlastShove(bus, state, e, { nx, nz, magnitude: delivered.deltaV * mass, ownerId: state.playerId, weaponId, tag });
  const pilot = state.entities.get(state.playerId);
  const room = state.world.activeSector;
  if (!launched.has(room)) launched.set(room, new WeakMap());
  launched.get(room).set(e, { pilotId: pilot.id, life: pilot.occupantGeneration,
    victim: e.occupantGeneration, tick: state.tick, nx, nz });
  return true;
}

// Ordinary static dressing never enters the two-craft consequence path. Only
// the first driven hit against a rib in this same mounted shell can pay a slam.
export function takeSlagImpact(owner, body, hit) {
  const { state } = owner;
  const pending = launched.get(state.world?.activeSector);
  const launch = pending?.get(body);
  if (!launch) return;
  const site = liveSite(state);
  const pilot = state.entities.get(state.playerId);
  if (site?.trap?.kind !== 'blast' || !pilot?.alive || pilot.flags?.docked
      || pilot.id !== launch.pilotId || pilot.occupantGeneration !== launch.life
      || !body.alive || body.occupantGeneration !== launch.victim || bossOf(body) || isSurrenderedContact(body)
      || state.tick - launch.tick > SLAM_TICKS) {
    pending.delete(body);
    return;
  }
  if (hit.tick !== state.tick || hit.tick <= launch.tick || hit.contactAdmitted !== true
      || hit.backend !== 'rapier-dynamic' || !(hit.impulse > 0)) return;
  const first = hit.aId === body.id;
  if ((!first && hit.bId !== body.id) || (first ? hit.aGeneration : hit.bGeneration) !== launch.victim) return;
  const rib = getDressingRow(state, first ? hit.bId : hit.aId);
  if (!isSolidDressingRow(rib) || !(rib.data?.passageKeel > 0) || rib.data.passageId !== site.id
      || !mountedPassageRows(state)?.some(d => d.id === rib.id && d.passageId === site.id)) return;
  const cause = readRecentImpulseProvenance(body, hit.tick, SLAM_TICKS, true);
  if (cause?.tag !== 'slag_vent' || cause.actorId !== state.playerId || cause.appliedTick !== launch.tick
      || classifyContact(state, body).relation !== RELATION.HOSTILE) return;
  const impact = owner.registry?.get?.('physics')?.snapshotNativePhysicsImpact?.(hit);
  if (!impact || !((impact.normal.x * launch.nx + impact.normal.z * launch.nz) * (first ? 1 : -1) > 0)) return;
  pending.delete(body);
  const mass = body.physicsBody.mass;
  const damage = resolveCollisionLaw({ closingSpeed: impact.preSolveClosingSpeed, mass }).damage;
  if (damage > 0) return { rib, receipt: {
    tick: impact.tick, surface: 'structure', pos: impact.pos, normal: impact.normal, provenance: cause,
    exchangedMomentum: impact.impulse, deltaV: impact.impulse / mass, impactDamage: damage,
  } };
}

function hint(owner, text) {
  const { state, bus } = owner;
  const room = state.world.activeSector;
  if (state.simTime < hints.get(room)) return;
  hints.set(room, state.simTime + 8);
  bus.emit('toast', { kind: 'warn', channel: 'combat', text, ttl: 2.5 });
}

// The fuel latch is flush with the underside of the same solid crane that
// catches high shots. A hit on a side, the roof or the rest of the keel
// can't trip it. Use the bolt's direction so a reverse pass works too.
function releaseLiftFuel(owner, site, row, receipt) {
  const { state, helpers, bus } = owner;
  const lift = site.freightLift, flags = state.story.flags;
  const { point, normal, velocity } = receipt;
  if (flags[lift.released] || !helpers?.spawnEntity
      || !(normal.y < -.9 && point.y <= -row.data.passageKeel + .001)) return;
  const dx = point.x - row.pos.x, dz = point.z - row.pos.z;
  if (Math.abs(dx * site.cos + dz * site.sin) > lift.latchHalfWidth
      || Math.abs(dz * site.cos - dx * site.sin) > lift.latchHalfDepth) return;
  // Feed it forward and off the pilot's nose. Straight down the middle a
  // cruising Kestrel can catch and detonate its own tow before the exit.
  const dir = velocity.z * site.cos - velocity.x * site.sin < 0 ? -1 : 1;
  // Reserve the only cartridge before publishing the physical pod. Its own
  // lift returns it to the deck once it has cleared the underside.
  flags[lift.released] = true;
  const pod = spawnJettisonedCargoPod(state, {
    commodityId: FUEL, amount: lift.fuelCells, unitMass: COMMODITY_MASS_BY_ID.get(FUEL), radius: 5,
    originId: site.id, pos: { ...row.pos, y: -row.data.passageKeel - 12 },
    vel: { x: dir * (site.cos * 14 - site.sin * 124), z: dir * (site.sin * 14 + site.cos * 124) },
  }, helpers);
  if (!pod) { delete flags[lift.released]; return; }
  pod.data.towLift = true;
  bus.emit('audio:cue', { id: 'sfx_cargo_jettison', position: point, gain: .8 });
}

export function hitPassageTrap(owner, hit) {
  const { state, bus } = owner;
  const site = liveSite(state);
  if (!site || hit.ownerId !== state.playerId) return;
  const { trap } = site;
  const r = hit.receipt;
  if (!isSurfaceContactReceipt(r) || heard.has(r) || r.tick !== state.tick || hit.tick !== state.tick
      || r.surfaceId !== hit.targetId || r.projectileId !== hit.projectileId) return;
  const row = getDressingRow(state, r.surfaceId);
  if (!isSolidDressingRow(row) || row.physicsBody?.dynamic !== false || row.homeSectorId !== site.sectorId
      || row.data?.passageId !== site.id || Math.hypot(row.pos.x - r.point.x, row.pos.z - r.point.z) > row.radius + 10) return;
  const index = (trap?.bars ?? LIFT_BARS).find(i => row.data.worldRecordId === site.id + '/structure/' + i);
  if (index == null || !mountedPassageRows(state)?.some(d => d.id === row.id && d.passageId === site.id)) return;
  const pilot = state.entities.get(state.playerId), shot = projectileAtContact(state, hit);
  if (!pilot?.alive || pilot.flags?.docked || shot?.type !== 'projectile' || shot.id !== hit.projectileId
      || shot.ownerId !== pilot.id || hit.bolt?.sourceLife !== pilot.occupantGeneration) return;
  heard.add(r);
  if (site.freightLift) return releaseLiftFuel(owner, site, row, r);
  const ready = passageTrapKey(site, index);
  const arc = trap.kind === 'drain';
  if (passageTrapSpent(state, ready)) {
    hint(owner, arc ? 'Drum recharging · try another' : 'Vent cooling · try the other side');
    return;
  }
  const targets = pursuers(state, row, trap);
  if (!targets.length) {
    hint(owner, arc ? 'Draw a shielded attacker close to the drum' : 'Lure an attacker between hot slag and the shell');
    return;
  }
  const result = arc ? drain(owner, targets[0].e, site)
    : targets.filter(target => blast(owner, target, trap, hit.weaponId)).length;
  if (!result) return;
  state.story.flags[ready] = state.simTime + CHARGE_S;
  hints.set(state.world.activeSector, state.simTime + 4);
  // The rock can be over 100 units wide. A flash at the centre stays buried.
  const position = { x: r.point.x, z: r.point.z };
  bus.emit('presentation:vfxCue', {
    id: arc ? 'passage.blackglass' : 'passage.slagVent', lane: 'combat', particles: 24, lights: 1, magnitude: 1,
    position, color: arc ? '#5ceeff' : '#ff9228', sourceId: pilot.id, targetId: targets[0].e.id, flashReduced: false,
  });
  bus.emit('audio:cue', { id: arc ? 'sfx_emergent_crackle' : 'sfx_wpn_concussion', position, gain: 0.65 });
  const text = arc ? 'Shields drained' : result === 1 ? 'Attacker launched' : 'Attackers launched';
  bus.emit('toast', { kind: 'stunt', channel: 'stunt', text, ttl: 2.5 });
}
