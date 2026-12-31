import { getLoadSession } from '../../core/loadSession.js';
import { arcadeEffectsLevel } from '../../data/swarmJuice.js';
import { PL66_DETONATED_EVENT, PL66_TUNING } from '../../systems/plants/pl66RedBarrels.js';
import { PL67_RING_EVENT, PL67_TUNING } from '../../systems/plants/pl67TheGong.js';
import { PL68_SNAPPED_EVENT } from '../../systems/plants/pl68Leftovers.js';
import { explosionPattern01 } from '../combat/phasedExplosions.js';
import { motionReducedFromSettings, resolveVfxAccessibilityProfile } from '../vfxAccessibility.js';

// Only the two physical receipts own a travelling front. The collision
// receipt also reaches the normal contact renderer, and a nearby kill can
// earn the crowd response even when no one actually struck the gong.
export function bindFoundryPropImpacts(owner, on, { SPR_PRESSURE, SPR_FLASH, SPR_COMBUSTION }) {
  function canDraw(pos) {
    return owner._scene && Number.isFinite(pos?.x) && Number.isFinite(pos?.z)
      && getLoadSession(owner.state?.render)?.holds.vfxFrozen !== true
      && !owner._tableVfxCulled(pos.x, pos.z);
  }

  function pressure(pos, radius, reach, life, color, angle, y = 0) {
    const settings = owner.state.settings;
    const level = arcadeEffectsLevel(settings);
    if (motionReducedFromSettings(settings) || level === 'off') return;
    const gain = resolveVfxAccessibilityProfile(settings).flashOpacityScale;
    const opacity = level === 'full' ? .66 : .4;
    owner._spawnSprite(SPR_PRESSURE, pos.x, y + .7, pos.z, life,
      radius * 1.45, reach * 2, opacity * gain, 0, color, 0, 0, 1, angle, 1);
  }

  on(PL66_DETONATED_EVENT, p => {
    // The barrel can be gone or its id reused before this frame. Its
    // detonation carries the actual origin, even on delayed chain hits.
    if (!canDraw(p?.pos)) return;
    const { x, z } = p.pos;
    // Older receipts carry only x/z. A matching live tank can supply
    // missing attributes, but never replace a pose measured at detonation.
    const sized = Number.isFinite(p.radius) && p.radius > 0;
    const source = Number.isFinite(p.pos.y) && Number.isFinite(p.rot) && sized
      ? null : owner.state.entities.get(p.barrelId);
    const tank = source?.data?.volatileBarrel && source.pos?.x === x && source.pos?.z === z ? source : null;
    const radius = sized ? p.radius : tank?.radius || PL66_TUNING.barrelRadius;
    const y = Number.isFinite(p.pos.y) ? p.pos.y : Number.isFinite(tank?.pos.y) ? tank.pos.y : 0;
    const yaw = Number.isFinite(p.rot) ? p.rot : Number.isFinite(tank?.rot) ? tank.rot : 0;
    // The two caps lie on local +/-Z.
    const end = explosionPattern01(p.barrelId, 'rupture') > .5 ? 1 : -1;
    const axis = yaw + end * Math.PI / 2;
    const settings = owner.state.settings;
    const motion = motionReducedFromSettings(settings);
    const full = !motion && arcadeEffectsLevel(settings) === 'full'
      && resolveVfxAccessibilityProfile(settings).id === 'full';
    // The crucible rolls outward from the broken collar. The tank instead
    // sheds its two caps. Both send one pressure front to the actual hit radius.
    const pot = p.crucible === true;
    owner._explosions.start({
      x, y, z, radius, rot: yaw, angle: axis, power: full ? 1.35 : .9, priority: .9,
      classId: pot ? 'heavy' : 'small', sourceType: pot ? 'inductionCrucible' : 'volatileBarrel',
      materialId: pot ? 'reactor' : 'fuel', cause: 'explosive', killFlash: !full || p.cause === 'chain',
    });
    pressure(p.pos, radius, p.blastRadius ?? PL66_TUNING.blastRadiusWu, .39, '#ff7325', axis, y);
    if (pot) return;
    const fragments = owner._leanEffects?.fragments;
    if (fragments?.spawnTankCasing && arcadeEffectsLevel(settings) !== 'off') {
      const local = owner._toLocalXZ(x, z, owner._spawnLocalXZ);
      fragments.spawnTankCasing(local.x, y, local.z, radius, axis, p.barrelId, motion, full);
    }
    if (!full) return;
    // The valve vents through one end before the two shell halves fall away.
    const dx = Math.cos(axis), dz = Math.sin(axis);
    owner._spawnSprite(SPR_COMBUSTION, x + dx * radius * .6, y + 1.5, z + dz * radius * .6,
      .33, 3.5, 8, .86, 0, '#ff4b16', dx * 25, dz * 25, 2.6, axis, .9);
  });

  function strike(p, lampsOnly) {
    // PL67 names the striker alone. There is one hanging plate in the
    // active hall. PL189 supplies an exact id which may already be retired.
    if (!p) return;
    const state = owner.state;
    const gong = lampsOnly ? state.entities.get(p.gongId)
      : state.entityList?.find(e => e?.data?.isTheGong && e.alive !== false);
    if (!gong?.data?.isTheGong || gong.alive === false || !canDraw(gong.pos)) return;
    const settings = state.settings;
    const profile = resolveVfxAccessibilityProfile(settings);
    const reducedFlash = profile.id === 'reduced-flash' || profile.id === 'reduced-motion-and-flash';
    const reducedMotion = motionReducedFromSettings(settings);
    const striker = lampsOnly ? null : state.entities.get(p.strikerId);
    const dx = (striker?.pos?.x ?? gong.pos.x) - gong.pos.x;
    const dz = (striker?.pos?.z ?? gong.pos.z) - gong.pos.z;
    const distance = Math.hypot(dx, dz);
    const dirX = distance > .001 ? dx / distance : 0;
    const dirZ = distance > .001 ? dz / distance : 1;
    const root = state.render?.meshes?.get(gong.id) ?? gong.mesh;
    root?.userData?.onGongStrike?.({ t: p.t, dirX, dirZ, reducedFlash, reducedMotion, lampsOnly });
    if (lampsOnly) return;
    // The plate radiates from its centre. Filings and key light belong on
    // the struck rim. A retired striker leaves no reliable side, so light
    // the raised central boss instead.
    const angle = Math.atan2(dirZ, dirX);
    const offset = distance > .001 ? gong.radius * .82 : 0;
    const x = gong.pos.x + dirX * offset, z = gong.pos.z + dirZ * offset;
    const y = gong.radius * (offset ? .19 : .42);
    pressure(gong.pos, gong.radius, PL67_TUNING.stunRadiusWu, .57, '#ffdf90', angle);
    owner._spawnSprite(SPR_FLASH, x, y, z, .14, 4.2, 7.6, .82, 0,
      '#fff0bc', 0, 0, 1.54, angle + Math.PI / 2, 1);
    owner._eventLight({ x, z }, 'collision', { color: '#ffca72', height: y + 3, distance: 58, ttl: .24, priority: 1 });
    if (reducedMotion || reducedFlash || arcadeEffectsLevel(settings) !== 'full') return;
    for (let i = 0; i < 8; i++) {
      const jitter = explosionPattern01(p.strikerId, 'collision-shear', i);
      const a = angle + (i % 2 ? -1 : 1) * (.8 + jitter * 1.07);
      const ux = Math.cos(a), uz = Math.sin(a);
      const speed = 32 + jitter * 54;
      owner._spawnLeanStreak(x, y, z, .18 + jitter * .18, .42, 2 + jitter * 5,
        .84, i % 3 ? '#ffb662' : '#fff2c7',
        ux * speed, uz * speed, ux, uz, .85);
    }
  }
  // Patched steel letting go. Torn weld seams fly with the slabs, grit hangs where the wall stood,
  // and a blast lights the hole it made. The two slabs themselves are real bodies drawn by the hall.
  on('survivalArena:breach', p => {
    if (!canDraw(p?.pos)) return;
    const { x, z } = p.pos;
    const settings = owner.state.settings;
    const level = arcadeEffectsLevel(settings);
    const radius = Math.max(8, Number(p.radius) || 16);
    const way = Math.atan2(p.dirZ || 0, p.dirX || 0);
    const hard = p.blasted || p.rammed;
    const seed = explosionPattern01(Math.round(x * 7 + z * 13), 'rupture');
    owner._gas?.emitFractureDust?.({ x, y: 1, z, heading: way, severity: hard ? 1 : .6,
      scale: radius * (hard ? 1.7 : 1.15), seed, occluderX: x, occluderY: 0, occluderZ: z, occluderRadius: 1 });
    if (level === 'off') return;
    const local = owner._toLocalXZ(x, z, owner._spawnLocalXZ);
    owner._leanEffects?.fragments?.spawnShearedMetal?.(local.x, local.z,
      p.alongX ? 0 : Math.PI / 2, Math.floor(seed * 0x7fffffff), hard);
    if (!p.blasted) return;
    owner._eventLight({ x, z }, 'collision', { color: '#ffb070', height: 12, distance: 90, ttl: .22, priority: 1 });
    pressure(p.pos, radius * .6, radius * 2.4, .3, '#ffb27a', way);
  });
  on(PL67_RING_EVENT, p => strike(p, false));
  on('plants:rung', p => strike(p, true));
  on(PL68_SNAPPED_EVENT, p => {
    const state = owner.state;
    const jaw = state.entities?.get(p?.jawId);
    if (!jaw?.data?.pl68IronMawJaw || jaw.alive === false || !Number.isFinite(p.snap)) return;
    // The third bite empties the spring even if it happens off camera.
    const root = state.render?.meshes?.get(jaw.id) ?? jaw.mesh;
    root?.userData?.onJawSnap?.(p.snap, motionReducedFromSettings(state.settings));
  });
}
