// SIM-ROUND-LEDGER — one facts object per Swarm round: how the round was won,
// counted from the live events as they land and published on round clear as
// `swarm:roundFacts { wave, arenaId, facts }` (brief dir.rounds-foundry.md A4).
// Kiln, the music and the flourish stamp answer from these facts; this module
// only remembers. The turn (A3) lives in swarmCourseTwists, which owns the bus.
//
// Pure listener bookkeeping: no state.rng, no wall time — every clock read is
// the sim clock (`state.simTime`, falling back to tick/60 the way the twist
// owner reads it). Never saved: the ledger is rebuilt per round and dropped
// at every boundary, so an old save simply has no ledger until its next round.

import { HAUL_THROW_TAG, haulKillTag, playerThrowKind, returnedDartBlast } from '../combat/killCausality.js';
import { readHaulStamp, thrownHaulBrokeWith } from '../combat/haulState.js';
import { swarmBossFor } from '../data/swarmMode.js';
import { occupantGenerationOf } from '../core/entity.js';

// A car stamps every body it pushes aside. Only the lane's own lethal
// collision has that same string as its origin. A later gunshot cannot claim it.
export function lethalFreight(p, body) {
  const string = body.data.freightHitString ?? body.data.freightCrushedBy;
  return string != null && p.provenance?.kind === 'collision' && p.provenance.id === string;
}

function gangMates(a, b) {
  return a.data?.swarmGangPartner === b.id && a.data.swarmGangPartnerGeneration === occupantGenerationOf(b);
}

function simSeconds(state, payload) {
  if (state && Number.isFinite(state.simTime)) return state.simTime;
  if (payload && Number.isFinite(payload.simTime)) return payload.simTime;
  return Math.max(0, Number(state && state.tick) || 0) / 60;
}

function entityById(state, id) {
  if (id == null || !state || !state.entities || typeof state.entities.get !== 'function') return null;
  return state.entities.get(id) || null;
}

// The victim's burning status, read exactly as survivalArena reads it: the
// combat runtime's status_burning record counts only while its expiry is ahead.
function burnActive(state, victimId) {
  const status = state && state.combat && state.combat.entities
    ? state.combat.entities[victimId]?.statuses?.status_burning : null;
  if (!status) return false;
  const tick = state && Number.isFinite(state.tick) ? state.tick : 0;
  return status.expiresTick > tick;
}

/**
 * Create the ledger for one round. `budget` is the round's owed-kill count and
 * `turnOn` the course row's turn id (`half`/`lastFive`/`bossHalf`/`twist`/null);
 * both read by swarmCourseTwists, which feeds this ledger from the bus.
 */
export function createRoundLedger({ wave, arenaId, budget, turnOn }) {
  const facts = {
    budget: Number.isFinite(budget) ? budget : 0,
    kills: 0, gunKills: 0, roomKills: 0, killOrder: [],
    pilotFired: false, creditedKills: 0, returnedDartKills: 0,
    hullHits: 0, freightStruck: 0, padsBought: 0,
    ordnanceKills: 0, crusherKills: 0, freightKills: 0,
    timeS: 0, turnAtS: null, module: {},
  };
  let startS = null;
  // An indirect hit can precede a lethal slam by one tick. An id can
  // already belong to a different fighter by then.
  const ordnanceHits = new WeakMap();
  let swept;
  // Victims a lethal combat:crushed named before their kill entry existed.
  const crushedLethal = new Set();
  // Freight kills already counted, whichever receipt landed first: the lane
  // stamps freightCrushedBy, routes the killing damage, then publishes the
  // contact — one kill must not count twice (brief A4's union).
  const freightKillIds = new Set();
  const entryByVictim = new Map();
  let answered, reinforcements;

  function elapsedS(state, payload) {
    if (startS == null) return 0;
    return Math.max(0, simSeconds(state, payload) - startS);
  }

  function byOf(payload, victim, impactor) {
    const impactorData = impactor && impactor.data ? impactor.data : null;
    if ((impactorData && impactorData.freightString != null) || lethalFreight(payload, victim)) return 'freight';
    if (impactorData && impactorData.propRole === 'billet') return 'billet';
    if (impactorData && impactorData.seeker === true) return 'missile';
    if (payload.cause === 'crusher' || crushedLethal.has(victim.id)) return 'crusher';
    if (impactor?.type === 'asteroid') return 'rock';
    // A dead fighter can still be the pilot's weapon. Its drop table is
    // gone, but the stamp identifies the original hull for this wreck life.
    const wreck = impactor?.type === 'wreck' && readHaulStamp(impactor);
    if (wreck?.victimKind) return wreck.victimKind;
    if (impactorData && typeof impactorData.lootTableId === 'string') return impactorData.lootTableId;
    return null;
  }

  function countClass(cls) {
    if (cls === 'gun') facts.gunKills += 1;
    else if (cls === 'room') facts.roomKills += 1;
  }

  return {
    wave, arenaId, turnOn, facts,

    /** Round start on the sim clock; killOrder `t`, timeS and turnAtS count from here. */
    setStartS(s) { startS = Number.isFinite(s) ? s : null; },
    elapsedS,

    // Light rows have no entity, no equipment and no stable entity id.
    // Keep their place in the order without retaining the battle receipt.
    onLightBatch(rows, classify, atS) {
      facts.kills += rows.length;
      for (const row of rows) {
        const cls = classify(row);
        countClass(cls);
        facts.killOrder.push({
          loot: row.kind ?? null, cls, t: atS,
          by: row.how === 'returned_missile' ? 'missile' : row.hitRock ? 'rock' : null,
        });
      }
    },

    /** One counted kill (the caller already checked cohort + hostile). Returns true when counted. */
    onKilled(payload, victim, cls, state) {
      if (!payload || !victim || !victim.data || victim.data.runCohort !== 'survival') return false;
      // Let go at the end of an earlier round (foundryEndings): no round's kill.
      if (victim.data.letGo) return false;
      facts.kills += 1;
      countClass(cls);
      const body = entityById(state, payload.impactorId);
      const impactor = payload.impactorGeneration == null || body?.occupantGeneration === payload.impactorGeneration
        ? body : null;
      const by = byOf(payload, victim, impactor);
      if (by === 'crusher') facts.crusherKills += 1;
      if (lethalFreight(payload, victim) && !freightKillIds.has(victim.id)) {
        freightKillIds.add(victim.id);
        facts.freightKills += 1;
      }
      const tick = state && Number.isFinite(state.tick) ? state.tick
        : (Number.isFinite(payload.tick) ? payload.tick : 0);
      // A Dart can kill on impact, then blow up a second ship before
      // charge:detonated is published. Use each hull's lethal cause.
      const origin = payload.provenance;
      const dartBlast = origin?.kind === 'impulse_charge' && origin.chargeId === 'detonator_dart';
      const hit = ordnanceHits.get(victim);
      if (hit) ordnanceHits.delete(victim);
      if (dartBlast || (hit && hit.life === victim.occupantGeneration && tick <= hit.until)) {
        facts.ordnanceKills += 1;
      }
      if (cls === 'room') {
        // A third ship can join an existing pair. Either end can remember the link.
        if (wave === 22 && impactor && impactor !== victim && (gangMates(victim, impactor) || gangMates(impactor, victim))) {
          facts.module.partnerHit = true;
        }
        const link = payload.presentation?.impactLink;
        const returnedImpact = by === 'detonator_dart'
          && ((link?.tag === 'field_repulsor' && link.actorId === state.playerId) || playerThrowKind(payload, state.playerId));
        if (returnedImpact || returnedDartBlast(payload)) facts.returnedDartKills += 1;
        if ((wave === 6 || wave === 9) && victim.data.lootTableId === 'bruiser_brawler') {
          const kind = wave === 6 ? 'bruiser_brawler' : 'tether_control_raider';
          // The lethal contact names the core. A former ship riding it contributes
          // its original weight only on a release. A lone throw can also land.
          const direct = by === kind && (haulKillTag(payload) === HAUL_THROW_TAG || playerThrowKind(payload, state.playerId)
            || (link?.tag === 'field_repulsor' && link.actorId === state.playerId));
          if (direct || thrownHaulBrokeWith(state, victim, kind)) {
            facts.module[wave === 6 ? 'bowledBruiser' : 'bowledWithRaider'] = true;
          }
        }
        // A wingman can hit a press with no help. Only the jaws' lethal
        // packet on a pilot-owned kill of this round's ace earns the line.
        if (victim.data.swarmBossWing === 'corsair_wing' && victim.data.swarmBossWingWave === wave
          && victim.data.lootTableId === 'corsair_raider' && swarmBossFor(wave)?.id === victim.data.swarmBossWing
          && payload.provenance?.kind === 'crusher_jaws' && payload.killerId === state.playerId) {
          facts.module.pressedAce = true;
        }
      }
      const entry = {
        loot: victim.data.lootTableId ?? null,
        cls: cls ?? null,
        elite: typeof victim.data.swarmAffix === 'string',
        singer: victim.data.swarmChoirSinger === true,
        boss: !!(victim.data.boss && victim.data.boss.kind === 'swarm' && victim.data.boss.wave === wave),
        by,
        sling: false, shock: false,
        shattered: payload.shattered === true,
        swallowed: false,
        burn: burnActive(state, victim.id),
        t: elapsedS(state, payload),
      };
      // Keep the actual impactor in by. The wreck inside a released haul
      // also counts, but only on the core's lethal contact with this life.
      if (cls === 'room' && impactor && impactor.id === state.haulFlying?.coreId) {
        if (wave === 17 && entry.loot === 'pd_screen_escort') {
          if (thrownHaulBrokeWith(state, victim, 'bruiser_brawler')) entry.carried = 'bruiser_brawler';
          else if (thrownHaulBrokeWith(state, victim, 'field_anchor_controller')) entry.carried = 'field_anchor_controller';
        } else if (wave === 21 && (entry.loot === 'field_anchor_controller' || entry.loot === 'bruiser_brawler')
            && thrownHaulBrokeWith(state, victim, 'wasp_swarmer')) entry.carried = 'wasp_swarmer';
      }
      facts.killOrder.push(entry);
      entryByVictim.set(victim.id, entry);
      return true;
    },

    onDamage(payload, state) {
      if (!payload) return;
      const playerId = state && state.playerId;
      if (playerId != null && payload.targetId === playerId) {
        if (payload.applied > 0) facts.hullHits += 1;
        return;
      }
      if (playerId != null && payload.attackerId === playerId) {
        const target = entityById(state, payload.targetId);
        if (target && target.data && target.data.freightString != null) facts.freightStruck += 1;
        // Only the admitted, pilot-assisted crown impact sets this origin.
        // Count the accepted hit, so an ordinary feed or a blocked packet cannot pay.
        if (wave === 30 && payload.applied > 0 && payload.origin?.kind === 'thrown_mass'
            && payload.origin.crownReturn === true && target?.data?.swarmBossTrick === 'forge_regent'
            && target.data.boss?.kind === 'swarm' && target.data.boss.wave === wave
            && (payload.targetGeneration == null || payload.targetGeneration === target.occupantGeneration)) {
          facts.module.crownReturned = true;
        }
      }
    },

    onFreightContact(p) {
      if (!p) return;
      if (p.player === true) facts.freightStruck += 1;
      if (p.killed === true) {
        if (p.targetId != null) {
          if (freightKillIds.has(p.targetId)) return;
          freightKillIds.add(p.targetId);
        }
        facts.freightKills += 1;
      }
    },

    onPadBought() { facts.padsBought += 1; },

    // Sweeping a mine with carried steel is safe. It spends the mine,
    // keeps the load and produces no kill or damage to count.
    onMineStruck(p) {
      if (!p?.sweptByHaul || p.mineId == null || (p.custody !== 'line' && p.custody !== 'throw')) return;
      const life = p.mineGeneration == null ? p.mineId : `mine:${p.mineId}:${p.mineGeneration}`;
      (swept ??= new Set()).add(life);
      facts.module.minesSwept = swept.size;
    },

    // A missile can be shot down or turned by Shove. Only a subsequent
    // lethal hit counts as an ordnance kill.
    onSeekerAnswered(p, fact) {
      if (p?.missileId == null) return;
      const life = `${p.missileId}:${p.missileGeneration ?? ''}`;
      if ((answered ??= new Set()).has(life)) return;
      answered.add(life);
      facts.module[fact] = (facts.module[fact] || 0) + 1;
    },

    // Count only ships that actually arrived. The same pool slot can fly
    // again on the next call to the door.
    onLateArrivals(p) {
      if (p?.wave !== wave || !Array.isArray(p.ids) || !p.ids.length) return;
      for (const id of p.ids) (reinforcements ??= new Set()).add(`${p.serial}:${id}`);
      facts.module.lateShips = reinforcements.size;
    },

    /** A redirected seeker killed for the pilot (SIM-SEEKERS-ANSWERED's event). */
    onReturnToSender(payload) {
      // Ordinary projectile kills name their owner, not the projectile as
      // impactor. The lethal hit confirms the missile after the kill event.
      const entry = entryByVictim.get(payload?.victimId);
      if (entry && entry.by == null) entry.by = 'missile';
      facts.ordnanceKills += 1;
    },

    /**
     * Enemy ordnance blast: remember its hits for this tick and the next, so a
     * hostile kill of one of those ids counts as an ordnance kill. Enemy means
     * the detonator dart's own blast, or a charge whose placing/credit owner
     * is a hostile survival ship. Mines report their own contacts.
     */
    onChargeDetonated(p, tick, state) {
      if (!p || !Array.isArray(p.hits) || !p.hits.length) return;
      let enemy = p.trigger === 'detonator_dart';
      if (!enemy && state) {
        const host = entityById(state, p.hostId);
        const ownerId = p.ownerId ?? (host && host.data ? (host.data.ownerId ?? host.data.placedById) : null);
        const owner = entityById(state, ownerId);
        enemy = !!(owner && owner.data && owner.data.runCohort === 'survival' && owner.id !== state.playerId);
      }
      if (!enemy) return;
      const at = Number.isFinite(tick) ? tick : 0;
      for (const id of p.hits) {
        const target = entityById(state, id);
        if (target?.alive !== false && target?.data?.runCohort === 'survival') {
          ordnanceHits.set(target, { life: target.occupantGeneration, until: at + 1 });
        }
      }
    },

    /** A lethal crush names its victim `by: 'crusher'` — before or after the kill entry lands. */
    onCrushed(p) {
      if (!p || p.lethal !== true || p.entityId == null) return;
      crushedLethal.add(p.entityId);
      const entry = entryByVictim.get(p.entityId);
      if (entry && entry.by == null) {
        entry.by = 'crusher';
        facts.crusherKills += 1;
      }
    },

    /** Lagrange's star took this hull. Its kill is on the record already: the bite that took it was the kill. */
    onSwallowed(p) {
      const entry = entryByVictim.get(p?.id);
      if (entry) entry.swallowed = true;
    },

    /** Twist-module facts (host.fact): riders carried, thefts, pairs together… */
    fact(name, value) {
      if (typeof name === 'string' && name) facts.module[name] = value;
    },
  };
}
