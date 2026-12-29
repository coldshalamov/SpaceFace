// shipDeathHandlers vfx event handlers, moved out of vfx.js (STRUCT-SPLIT-VFX-HANDLERS-WORLD).
// Zero behaviour change: bodies are the host methods verbatim with this. -> vfx.;
// vfx.js keeps one-line delegates; subscriptions dispatch through them.

import { ARRIVAL_BRAKE_LIFE_S, ARRIVAL_FLASH_LIFE_S, ARRIVAL_SHEET_LIFE_S, ARRIVAL_STREAK_LIFE_S, arrivalReadForSpawn } from '../../arrivalRead.js';
import { SAUCER_ID } from '../../../data/saucer.js';
import { BOOST_BURST_NOZZLE_CLEARANCE, EMPTY_TRAIL_SOCKETS, SHIP_MANEUVER_VFX_HELPERS, SPR_COMBUSTION, SPR_FLASH, SPR_PUFF } from './shared.js';
import { SURVIVOR_EJECT_CUE_ID, SURVIVOR_EJECT_FLARE_PLAN, SURVIVOR_EJECT_PRIORITY, isSurvivorEjectMoment } from '../survivorEjectRead.js';
import { ignitionPose, presentShipBoost, presentShipDash, presentShipRcsPulse } from '../shipManeuverVfx.js';
import { ironKrakenDeathProfile } from '../../ironKrakenDebris.js';
import { ironKrakenProfileFor } from '../../../data/ironKraken.js';
import { masslineChainBindWreckEntity } from '../../masslineChainReadout.js';
import { occupantGenerationOf } from '../../../core/entity.js';
import { presentBurn } from '../shipTrickVfx.js';
import { resolveKillBeat, scaleDeathExplosionRadius } from '../../../data/killBeat.js';
import { worldNowFor } from '../../worldFrame.js';
export function onShipDropIn(vfx, p) {
    const entity = p && p.entity;
    // A light enemy taken by the Rope was already on screen: no arrival flash.
    if (entity?.data?.lightRow) return;
    const plan = arrivalReadForSpawn(entity, {
      simTime: vfx._causeNow(),
      sectorEnteredAtT: vfx._dropInEnteredAtT,
      playerPos: vfx._playerPos(),
      playerId: vfx.state && vfx.state.playerId,
      reducedMotion: vfx._isReduced(),
    });
    if (!plan) return;
    const pal = vfx._factionPalette(entity.factionId || (entity.data && entity.data.factionId));
    const primary = (pal && pal.primary) || '#39d0ff';
    const secondary = (pal && pal.secondary) || '#d7e6ff';
    const dx = Math.cos(plan.headingRad);
    const dz = Math.sin(plan.headingRad);
    const r = plan.radius;
    // The arrival flash: one hard punch at the drop point, faction-tinted. No ring — the
    // travel grammar keeps arrival a single readable world-space beat.
    vfx._spawnSprite(SPR_FLASH, plan.x, 0.4, plan.z, ARRIVAL_FLASH_LIFE_S,
      r * 1.6, r * 4.2, 0.9, 0, primary, 0, 0, 1, plan.headingRad);
    // The door it came through: thin sheets perpendicular to the lane, at the drop point.
    for (let i = 0; i < plan.sheets; i++) {
      const along = (i - (plan.sheets - 1) / 2) * r * 1.3;
      vfx._spawnSprite(SPR_COMBUSTION, plan.x + dx * along, 0.1, plan.z + dz * along,
        ARRIVAL_SHEET_LIFE_S, r * 0.9, r * 2.6, 0.3, 0, secondary, 0, 0, 0.38,
        plan.headingRad + Math.PI / 2);
    }
    // The lane it flew in on: a wake still streaming behind the hull down its inbound heading.
    vfx._spawnTravelVectorWake({ x: plan.x, z: plan.z }, dx, dz,
      plan.wakeCount, secondary, primary, plan.wakeSpeed, ARRIVAL_STREAK_LIFE_S);
    // The brake: one flare at the tail washing against travel while the drive kills ingress speed.
    vfx._spawnSprite(SPR_COMBUSTION, plan.x - dx * r * 1.1, 0.2, plan.z - dz * r * 1.1,
      ARRIVAL_BRAKE_LIFE_S, r * 0.5, r * 1.8, plan.brakeOpacity, 0, primary,
      -dx * 8, -dz * 8, 0.4, plan.headingRad);
    // The picture lights its surroundings for the one moment the hull is still slow.
    vfx._eventLight({ x: plan.x, z: plan.z }, 'impact', { color: primary, peak: 3.4, decay: 7, distance: 190 });
  }

export function onKilled(vfx, p) {
    // A ship a wall or a machine took off the haul: haul:lost draws its end, and only the sound comes from here.
    if (p?.provenance?.kind === 'haul_lost') {
      vfx.bus.emit('audio:cue', { id: 'combat.damage.kill', kill: p, mass: p.mass });
      return;
    }
    const receiptRecord = vfx._ironKrakenDeathReceipts?.get(p);
    if (receiptRecord && (receiptRecord.stale || receiptRecord.epoch !== (vfx._ironKrakenDeathEpoch || 0))) return;
    const entities = vfx.state && vfx.state.entities;
    let live = entities && typeof entities.get === 'function' && p && p.id != null
      ? entities.get(p.id)
      : null;
    if ((p?.reason === 'save_restore' || p?.reason === 'reset' || p?.reason === 'game_reset')
        && ironKrakenProfileFor(p?.lootTableId || p?.enemyTypeId || live)) return;
    if (receiptRecord) {
      live = receiptRecord.entity;
      if (occupantGenerationOf(live) !== receiptRecord.generation) live = null;
    }
    const life = p?.cueTargetGeneration ?? p?.occupantGeneration;
    if (life != null && live?.occupantGeneration != null && life !== live.occupantGeneration) live = null;
    // The one real kill receipt owns the parts. Do not repeat its ordinary boom on a duplicate
    // Kraken receipt either. lootTableId still identifies a victim removed before this drain.
    const kraken = ironKrakenDeathProfile(p, live);
    if (vfx._scene && kraken && !vfx._spawnIronKrakenDebris(p, live, receiptRecord)) return;
    vfx._emitJuiceCue('combat.damage.kill', p, 2);
    const { death, victim } = resolveKillBeat(p, live, kraken ? { mass: kraken.mass, radius: kraken.coreRadius } : null);
    const scaledRadius = scaleDeathExplosionRadius(victim.radius, death.tier);
    vfx._fireKillBeat(p, death.classId, scaledRadius, death.cause, death.mass, live, !!kraken);
  }

export function onDyingHullBegin(vfx, p) {
    if (!p || p.wreckId == null) return;
    // Medium and up only: a light hull burst on the kill beat and gets no staged trail.
    if ((p.tier || 'light') === 'light') return;
    const list = vfx._dyingHulls || (vfx._dyingHulls = []);
    if (list.length >= DYING_TRAIL_CAP) list.shift();
    const now = Number.isFinite(vfx.state && worldNowFor(vfx.state)) ? worldNowFor(vfx.state) : (vfx._t || 0);
    list.push({
      wreckId: p.wreckId,
      victimId: p.victimId,
      generation: vfx._ent(p.wreckId)?.occupantGeneration,
      startedAt: Number.isFinite(p.killedAt) ? p.killedAt : now,
      ruptureAt: Number.isFinite(p.ruptureAt) ? p.ruptureAt : now + DYING_TRAIL_FALLBACK_S,
      windowS: Math.max(0.1, Number(p.windowS) || DYING_TRAIL_FALLBACK_S),
      tier: p.tier || 'light',
      acc: 0,
      ventIndex: 0,
    });
  }

export function onDyingHullRuptured(vfx, p) {
    if (p) vfx._removeDyingTrail(p.wreckId);
  }

export function onDyingHullLost(vfx, p) {
    if (p) vfx._removeDyingTrail(p.wreckId);
  }

export function onChainEntitySpawned(vfx, p) {
    const chain = vfx._masslineChainReadout;
    const record = chain && chain.record;
    if (!record || !record.active || record.aftermathMarkerId == null) return false;
    const entity = p && (p.entity || (p.id != null ? vfx._ent(p.id) : null));
    return masslineChainBindWreckEntity(record, entity);
  }

export function onSurvivorPodEjected(vfx, p) {
    if (!isSurvivorEjectMoment(p)) return;
    const pod = p.entityId != null ? vfx._ent(p.entityId) : null;
    const pos = pod && pod.pos;
    if (!vfx._scene || !pos) return;
    const plan = SURVIVOR_EJECT_FLARE_PLAN;
    vfx._spawnSprite(SPR_FLASH, pos.x, 0.4, pos.z, plan.flash.life, plan.flash.size0,
      plan.flash.size1, plan.flash.op0, plan.flash.op1, plan.flash.color, 0, 0, 1, null,
      SURVIVOR_EJECT_PRIORITY);
    vfx._spawnSprite(SPR_PUFF, pos.x, 0.3, pos.z, plan.vent.life, plan.vent.size0,
      plan.vent.size1, plan.vent.op0, plan.vent.op1, plan.vent.color,
      (Math.random() - 0.5) * plan.vent.drift, (Math.random() - 0.5) * plan.vent.drift);
    vfx._spawnSprite(SPR_FLASH, pos.x, 0.5, pos.z, plan.star.life, plan.star.size0,
      plan.star.size1, plan.star.op0, plan.star.op1, plan.star.color, 0, 0, 1, null,
      SURVIVOR_EJECT_PRIORITY);
    vfx._eventLight({ x: pos.x, z: pos.z }, 'tell', { severity: 'mayday' });
    vfx._emitJuiceCue(SURVIVOR_EJECT_CUE_ID, { pos }, 0.9);
  }

export function onBossPieceTorn(vfx, p) {
    const piece = vfx._ent(p?.id ?? p?.entityId);
    if (!piece?.pos || !(piece.data?.swarmBossChunk === true || piece.data?.mawHalf === true)) return;
    const size = Math.min(60, (Number(piece.radius) || 12) * 1.2);
    vfx._spawnSprite(SPR_COMBUSTION, piece.pos.x, 0.5, piece.pos.z, 0.9, size, size * 0.55,
      0.7, 0, '#ffb35c', (piece.vel?.x || 0) * 0.9, (piece.vel?.z || 0) * 0.9, 1.6, null, 0.9);
  }

export function onThrust(vfx, p) {
    // Authoritative trail is the per-frame velocity-driven emitter in update(); this handler simply
    // gives an extra burst when an explicit ship:thrust event arrives (most ships drive it per-frame).
    const id = p && (p.id != null ? p.id : p.shipId);
    const e = vfx._ent(id);
    if (!e) return;
    if (vfx._usesProductionThruster(e)) return;
    const reverse = p && Number.isFinite(p.reverse) ? Math.max(0, Math.min(1, p.reverse)) : 0;
    const nozzles = p && Array.isArray(p.nozzles) ? p.nozzles : EMPTY_TRAIL_SOCKETS;
    if (reverse > 0) {
      for (let i = 0; i < nozzles.length; i++) {
        const n = nozzles[i];
        if (n && (n.role === 'reverse-left' || n.role === 'reverse-right')) {
          vfx._emitReverseNozzleTrail(e, n.role, reverse * Math.max(0.25, Math.min(1, Number.isFinite(n.strength) ? n.strength : 1)));
        }
      }
    }
    const explicit = p && Number.isFinite(p.throttle) ? p.throttle : null;
    const drive = explicit != null ? explicit : (vfx._engineDriveFor(e).drive || 1);
    if (drive > 0.03) vfx._emitEngineTrail(e, drive, 1 / 60);
  }

export function onBoost(vfx, p, on) {
    const presented = presentShipBoost(vfx, p, on, SHIP_MANEUVER_VFX_HELPERS);
    // Only conventional player engines need the extra aft ignition kick.
    if (!on || !vfx._scene || !p || p.shipId !== vfx.state.playerId) return presented;
    const entity = vfx._ent(p.shipId);
    if (!entity || entity.data?.defId === SAUCER_ID || !vfx._usesProductionThruster(entity)) return presented;
    const burn = Number.isFinite(p.burnDir) ? vfx._trickView('Burn') : null;
    if (burn) presentBurn(vfx, burn, entity, p.burnDir);
    const row = vfx._presentedRowFor(entity);
    const kick = ignitionPose(vfx._bellPose ||= {}, entity, row?.wake.present ? row.wake : null,
      (entity.radius || 6) + 2, BOOST_BURST_NOZZLE_CLEARANCE);
    const reduced = vfx._isReduced();
    vfx._spawnSprite(SPR_FLASH, kick.x, kick.y, kick.z, 0.22, 2.4, 12,
      reduced ? 0.28 : 0.55, 0.0, vfx._engineColorForRow(entity),
      kick.dx * 12, kick.dz * 12, 2.6, Math.atan2(kick.dz, kick.dx));
    return presented;
  }

export function onDash(vfx, p) {
    if (vfx._ent(p?.shipId)?.data?.defId === SAUCER_ID) return;
    return presentShipDash(vfx, p, SHIP_MANEUVER_VFX_HELPERS);
  }

export function onShipRcsPulse(vfx, p) {
    return presentShipRcsPulse(vfx, p, SHIP_MANEUVER_VFX_HELPERS);
  }

export function onShipDeathPop(vfx, p) {
    if (!vfx._scene || !p) return;
    if (!Number.isFinite(p.x) || !Number.isFinite(p.z)) return;
    const r = Math.max(2, Number(p.radius) || 6);
    const reduced = vfx._isReduced();
    const burst = vfx._burst || 1;
    const scale = Math.max(0.5, Math.min(1.6, r / 9)) * (reduced ? 0.75 : 1);
    // Armor-seam breach: white-hot crack slit, orange combustion tongue, ember cone.
    const seam = Number.isFinite(p.seam) ? p.seam : Math.random() * Math.PI * 2;
    vfx._spawnSprite(SPR_FLASH, p.x, 0.24, p.z, 0.12, 2.6 * scale, 1.0 * scale,
      reduced ? 0.7 : 0.95, 0, '#ffffff', 0, 0, 3.0, seam);
    vfx._spawnSprite(SPR_COMBUSTION, p.x, 0.2, p.z, 0.34, 1.1 * scale, 3.4 * scale,
      reduced ? 0.5 : 0.72, 0, '#ff7a2e',
      Math.cos(seam) * 5, Math.sin(seam) * 5, 2.1, seam);
    vfx._c0.set('#ffd9a0'); vfx._c1.set('#5a1c08');
    const count = Math.max(3, Math.round(6 * burst * (reduced ? 0.5 : 1)));
    for (let k = 0; k < count; k++) {
      const a = seam + (Math.random() - 0.5) * 1.6;
      const sp = 14 + Math.random() * 30;
      vfx._spawnParticle(p.x, p.z, Math.cos(a) * sp, Math.sin(a) * sp,
        0.4 + Math.random() * 0.3, 1.3, 0.1, vfx._c0, vfx._c1, 1.8, 0.15, 0);
    }
    vfx._eventLight({ x: p.x, z: p.z }, 'explosion', { severity: 'breach', sizeMul: scale });
  }


const DYING_TRAIL_CAP = 12;

const DYING_TRAIL_FALLBACK_S = 0.4;

export function emitJuiceCue(vfx, id, p, magnitude = 1) {
    const pos = vfx._posFrom(p, p && (p.targetId ?? p.entityId ?? p.sourceId ?? p.id));
    const reduced = vfx._isReduced();
    vfx.bus.emit('presentation:vfxCue', {
      id,
      lane: id.split('.')[0],
      pos: pos || (p && p.pos) || null,
      magnitude,
      flashReduced: reduced,
    });
    // entity:killed already has a positioned death voice on the impact timeline.
    if (id !== 'combat.damage.kill') vfx.bus.emit('audio:cue', { id });
  }
