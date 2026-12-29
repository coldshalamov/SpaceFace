// swarmHandlers vfx event handlers, moved out of vfx.js (STRUCT-SPLIT-VFX-HANDLERS-WORLD).
// Zero behaviour change: bodies are the host methods verbatim with this. -> vfx.;
// vfx.js keeps one-line delegates; subscriptions dispatch through them.

import { BROOD_BURST_PRIORITY, broodBurstHue, broodBurstPlan, isBroodBurstMoment } from '../broodBurstRead.js';
import { SPR_FLASH, SPR_PUFF } from './shared.js';
export function onCallinStrike(vfx, kind, p) {
    if (kind !== 'paint') vfx._emitJuiceCue('combat.damage.charge', p, kind === 'bomb' ? 4 : 3);
    if (vfx._scene && p?.pos) vfx._ensurePowerFx()?.callin(kind, p);
  }

export function onBroodBurst(vfx, p) {
    if (!isBroodBurstMoment(p) || !vfx._scene) return;
    const pos = p.pos;
    const plan = broodBurstPlan(p.radius, broodBurstHue(p.familyId, p.strain));
    vfx._spawnSprite(SPR_FLASH, pos.x, 0.4, pos.z, plan.flash.life, plan.flash.size0,
      plan.flash.size1, plan.flash.op0, 0.0, plan.flash.color, 0, 0, 1, null,
      BROOD_BURST_PRIORITY);
    vfx._spawnSprite(SPR_PUFF, pos.x, 0.3, pos.z, plan.vent.life, plan.vent.size0,
      plan.vent.size1, plan.vent.op0, 0.0, plan.vent.color,
      (Math.random() - 0.5) * plan.vent.drift, (Math.random() - 0.5) * plan.vent.drift,
      1, null, BROOD_BURST_PRIORITY);
    vfx._spawnSprite(SPR_FLASH, pos.x, 0.5, pos.z, plan.star.life, plan.star.size0,
      plan.star.size1, plan.star.op0, 0.0, plan.star.color, 0, 0, 1, null,
      BROOD_BURST_PRIORITY);
    vfx._eventLight({ x: pos.x, z: pos.z }, 'explosion',
      { severity: plan.light.severity, color: plan.vent.color, distance: plan.light.distance });
  }

export function onBroodKills(vfx, p) {
    if (!p?.pos) return;
    if (p.positions) vfx._popKills(p.positions);
    else {
      const pops = Math.min(3, Math.max(1, Math.trunc(p.count || 0) || Math.trunc(p.removedCount || 0) || 1));
      for (let i = 0; i < pops; i++) vfx._popKills([p.pos]);
    }
  }
