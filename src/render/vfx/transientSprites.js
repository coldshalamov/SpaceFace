// One admission path for world-space flashes, rings, puffs, combustion and
// projectile streaks. The host owns scene lifetime and the effects clock.
// Publish sprites before GPU smoke so both spend the same cover budget.
import { getLoadSession } from '../../core/loadSession.js';
import { poolCoverBudgetForPreset } from '../../core/videoSettingsDefaults.js';
import { worldNowFor } from '../worldFrame.js';
import { DEFAULT_VFX_ADMISSION_PRIORITY, normalizeVfxAdmissionPriority } from '../../presentation/vfxAdmissionPriority.js';
import { applyFlashAccessibility, clampFlashToScreenCap, createFlashBudget, resolveVfxAccessibilityProfile } from '../vfxAccessibility.js';
import { beamViewDistance } from '../combat/persistentBeams.js';
import {
  commitInstancedSpriteBuckets, flipbookSheetTexture, resetInstancedSpriteBuckets, writeInstancedSpriteFields,
  popRows,
  closePopRows,
  LOD_SCREEN_FRACTION,
} from '../combat/instancedSpritePool.js';
import { createGpuParticlePool, hullSmokeOpacity, PuffOrder, spritePuffGrowth } from './gpuParticlePool.js';
import { indexMembershipEpoch } from './vfxWakeRegistry.js';
import { POOL_CAPS } from '../../core/poolCaps.js';
import { isVfxBudgetActive, VFX_BUDGET } from './vfxBudget.js';
import { easeOutCubic } from '../../core/math.js';

export const SPRITE_CAP = 256;

// Light-kill pops: a flash and a puff each, written straight into the flash and smoke batches. A ring of
// scalars, not sprite slots, so a step that buries 500 shows 500 and costs no sort, search or object.
export const POP_CAP = 1024;
const POP_STRIDE = 8; // x, z, born, roll, seed, vx, vz, heading
const PUFF_LIFE = 0.24;
const PUFF_SCALE_MAX = 1.7; // 0.6 born + 1.1 of growth
const NEAR_HULLS = 32; // hulls a pop is screened against before the exact opacity test
const POP_WARM_ROUNDS = 6;


export function createTransientSpriteMethods({
  SPR_FLASH, SPR_RING, SPR_PUFF, SPR_FRESNEL, SPR_COMBUSTION, SPR_PRESSURE, richEngineTrailsEnabled, random,
}) {
  return {
    _initSpriteSlots() {
      this._spr = [];
      this._lowestSpriteSlot = -1;
      for (let i = 0; i < SPRITE_CAP; i++) {
        this._spr.push({
          alive: false, kind: SPR_FLASH, age: 0, life: 1, size0: 1, size1: 1,
          op0: 1, op1: 0, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, roll: 0, aspect: 1, seed: 0, axis: 0,
          admissionPriority: DEFAULT_VFX_ADMISSION_PRIORITY, admissionSerial: -1,
          ceresJobActionOwner: false,
          r: 1, g: 1, b: 1,
        });
      }
      this._activeSprites = new Int32Array(SPRITE_CAP);
      this._activeSpritePos = new Int32Array(SPRITE_CAP);
      this._activeSpritePos.fill(-1);
      this._freeSprites = new Int32Array(SPRITE_CAP);
      for (let i = 0; i < SPRITE_CAP; i++) this._freeSprites[i] = SPRITE_CAP - 1 - i;
      this._freeSpriteCount = SPRITE_CAP;
      this._liveSpriteCount = 0;
      this._spritesPublishedIdle = false;
      this._pops = new Float64Array(POP_CAP * POP_STRIDE);
      this._popTail = 0;
      this._popCount = 0;
      this._popClock = 0;
      this._popSerial = 0;
      this._popHulls = new Float64Array(NEAR_HULLS * 3); // x, z, squared reach of its smoke cap
      // One kill's look. Every pop is the same but for where it is.
      this._popLook = { life: 0, size0: 0, size1: 0, op0: 0, op1: 0, flash: null, puff: null };
    },

    /** Pop every listed kill: `list` items carry world x and z. */
    _popKills(list) {
      if (!this._scene || !this._pops || getLoadSession(this.state?.render)?.holds.vfxFrozen === true) return;
      this._preparePops();
      this._pushPops(list);
    },

    // The ring's cursors are kept in locals: `this` is the whole effects system, too wide an object
    // to read five fields from for every one of 500 kills.
    _pushPops(list) {
      const pops = this._pops, born = this._popClock, scratch = this._spawnLocalXZ;
      let tail = this._popTail, count = this._popCount, serial = this._popSerial;
      for (let i = 0; i < list.length; i++) {
        const local = this._toLocalXZ(list[i].x, list[i].z, scratch);
        // Full only if more than POP_CAP die inside a pop's quarter second: the oldest gives way.
        if (count === POP_CAP) { tail = (tail + 1) % POP_CAP; count--; }
        const o = ((tail + count++) % POP_CAP) * POP_STRIDE;
        const vx = (random() - 0.5) * 2.5, vz = (random() - 0.5) * 2.5;
        pops[o] = local.x;
        pops[o + 1] = local.z;
        pops[o + 2] = born;
        pops[o + 3] = random() * Math.PI * 2;
        pops[o + 4] = (serial++ * 0.618033988749895) % 1;
        pops[o + 5] = vx;
        pops[o + 6] = vz;
        pops[o + 7] = Math.atan2(vz, vx);
      }
      this._popTail = tail;
      this._popCount = count;
      this._popSerial = serial;
      this._spritesPublishedIdle = false;
    },

    _preparePops() {
      const look = this._popLook;
      if (!look.flash) {
        this._ctmp.set('#c8ff70');
        look.flash = [this._ctmp.r, this._ctmp.g, this._ctmp.b];
        this._ctmp.set('#3f6b28');
        look.puff = [this._ctmp.r, this._ctmp.g, this._ctmp.b];
      }
      // The same accessibility softening any other flash gets, taken once for the whole batch.
      const authored = this._flashAccessibilityScratch
        || (this._flashAccessibilityScratch = { life: 0, size0: 0, size1: 0, opacity0: 0, opacity1: 0 });
      authored.life = 0.2;
      authored.size0 = 0.5;
      authored.size1 = 2.1;
      authored.opacity0 = 0.75;
      authored.opacity1 = 0;
      applyFlashAccessibility(authored, resolveVfxAccessibilityProfile(this.state?.settings), authored);
      clampFlashToScreenCap(authored, this.state?.camera?.liveZoom);
      look.life = authored.life;
      look.size0 = authored.size0;
      look.size1 = authored.size1;
      look.op0 = authored.opacity0;
      look.op1 = authored.opacity1;
    },

    _reprojectPops(dx, dz) {
      for (let n = 0; n < this._popCount; n++) {
        const o = ((this._popTail + n) % POP_CAP) * POP_STRIDE;
        this._pops[o] += dx;
        this._pops[o + 1] += dz;
      }
    },

    _integratePops(dt, batches) {
      this._popClock += dt;
      const look = this._popLook, pops = this._pops;
      const oldest = Math.max(look.life, PUFF_LIFE);
      let first = this._popTail, live = this._popCount;
      while (live && this._popClock - pops[first * POP_STRIDE + 2] >= oldest) {
        first = (first + 1) % POP_CAP;
        live--;
      }
      this._popTail = first;
      this._popCount = live;
      if (!live) return;
      const flip = !!batches.flip;
      const smoke = flip ? batches.flip.smoke : batches.smoke;
      const glow = batches.glow;
      // Small or distant flashes take the coarse carrier, by the same screen test as any glow.
      const cam = batches.lodCam;
      const lo = batches.lo && !batches.lodOff && cam.k > 0 ? batches.lo.glow : null;
      const glowRows = popRows(glow), loRows = lo && popRows(lo), smokeRows = popRows(smoke);
      let g = glow.writeCount, l = lo ? lo.writeCount : 0, m = smoke.writeCount;
      const g0 = g, l0 = l, m0 = m;
      // Only a puff near a protected hull is thinned. Each hull's furthest reach is worked out once,
      // so the exact test (and the numbers it boxes) is paid by the few puffs inside it.
      const hulls = this._smokeProtectedHulls();
      const reaches = this._popHulls, screened = Math.min(hulls.length, NEAR_HULLS);
      for (let i = 0; i < screened; i++) {
        const body = Math.max(2, Number(hulls[i].radius) || 2);
        const outer = PUFF_SCALE_MAX * 0.5 + body + Math.max(8, body * 2.4);
        reaches[i * 3] = hulls[i].pos.x || 0;
        reaches[i * 3 + 1] = hulls[i].pos.z || 0;
        reaches[i * 3 + 2] = outer * outer;
      }
      // Everything that dies in one step shares a birth time, so its ages are worked out once.
      let born = NaN, age = 0, ft = 1, pt = 1, size = 0, flashOp = 0, reach = 0, left = 0, fade = 0;
      const tail = this._popTail, count = this._popCount, clock = this._popClock;
      for (let n = 0; n < count; n++) {
        const o = ((tail + n) % POP_CAP) * POP_STRIDE;
        if (pops[o + 2] !== born) {
          born = pops[o + 2];
          age = clock - born;
          ft = age / look.life;
          pt = age / PUFF_LIFE;
          size = look.size0 + (look.size1 - look.size0) * easeOutCubic(Math.min(1, ft * 1.2));
          flashOp = look.op0 * (1 - ft * ft);
          if (lo) {
            const near = Math.max(0, size * cam.k / LOD_SCREEN_FRACTION - 1e-3);
            reach = near * near;
          }
          left = 1 - pt;
          fade = 0.42 * left;
        }
        const x = pops[o], z = pops[o + 1], roll = pops[o + 3], seed = pops[o + 4];
        if (ft < 1) {
          let coarse = false;
          if (lo) {
            const dx = x - cam.x, dy = 0.4 - cam.y, dz = z - cam.z;
            coarse = dx * dx + dy * dy + dz * dz > reach;
          }
          // A row: x y z, size size, roll, r g b, opacity, progress, seed, axis.
          const rows = coarse ? (l < lo.capacity ? loRows : null) : (g < glow.capacity ? glowRows : null);
          if (rows) {
            let w = (coarse ? l++ : g++) * 13;
            const rgb = look.flash;
            rows[w++] = x; rows[w++] = 0.4; rows[w++] = z; rows[w++] = size; rows[w++] = size; rows[w++] = roll;
            rows[w++] = rgb[0]; rows[w++] = rgb[1]; rows[w++] = rgb[2]; rows[w++] = flashOp; rows[w++] = ft;
            rows[w++] = seed; rows[w] = roll;
          }
        }
        if (pt < 1 && m < smoke.capacity) {
          const px = x + pops[o + 5] * age, pz = z + pops[o + 6] * age;
          const scale = 0.6 + 1.1 * (1 - Math.pow(left, 1.6 + seed)); // spritePuffGrowth
          let near = hulls.length > screened;
          for (let i = 0; !near && i < screened; i++) {
            const dx = reaches[i * 3] - px, dz = reaches[i * 3 + 1] - pz;
            near = dx * dx + dz * dz < reaches[i * 3 + 2];
          }
          const opacity = near ? fade * this._smokeOpacityCapNear(px, pz, scale) : fade;
          let w = m++ * 13;
          const rgb = look.puff, span = flip ? scale * 1.3 : scale;
          smokeRows[w++] = px; smokeRows[w++] = 0.3; smokeRows[w++] = pz; smokeRows[w++] = span; smokeRows[w++] = span;
          smokeRows[w++] = roll; smokeRows[w++] = rgb[0]; smokeRows[w++] = rgb[1]; smokeRows[w++] = rgb[2];
          smokeRows[w++] = opacity; smokeRows[w++] = pt; smokeRows[w++] = seed; smokeRows[w] = pops[o + 7];
        }
      }
      glow.writeCount = g;
      smoke.writeCount = m;
      closePopRows(glow, g0);
      closePopRows(smoke, m0);
      if (lo) {
        lo.writeCount = l;
        closePopRows(lo, l0);
      }
    },

    /**
     * Run full loads of throwaway pops through the real birth, draw and commit path while loading,
     * so the first big kill step meets compiled code and touched buffers. Nothing is left to draw.
     */
    _warmPops() {
      const batches = this._spriteBatches;
      if (!batches?.lodCam || !this._pops) return;
      const cam = batches.lodCam, saved = { x: cam.x, y: cam.y, z: cam.z, k: cam.k };
      cam.x = 0; cam.y = 60; cam.z = 0; cam.k = 1;
      this._preparePops();
      const grid = Array.from({ length: POP_CAP }, (_, i) => ({ x: (i % 32) * 6, z: (i >> 5) * 6 }));
      for (let round = 0; round < POP_WARM_ROUNDS; round++) {
        // Spread wide enough that both the near and the coarse flash carrier are written.
        this._pushPops(grid);
        // The frame's own sprite pass, so its reset, draw and commit are warmed with the pops.
        this._spritesPublishedIdle = false;
        this._integrateSprites(0.05);
        // Also through the camera cull the coarse carrier takes in play.
        const eye = this.state?.render?.camera;
        if (eye?.isPerspectiveCamera) batches.lo?.glow.commitView?.(eye);
        this._popTail = this._popCount = this._popClock = this._popSerial = 0;
      }
      resetInstancedSpriteBuckets(batches);
      commitInstancedSpriteBuckets(batches);
      Object.assign(cam, saved);
      this._spritesPublishedIdle = false;
    },

    // A smoke pass shares one census of the player and living champions. Only proximity to
    // those hulls attenuates smoke, so open-space billows retain their authored opacity.
    _smokeProtectedHulls() {
      if (this._smokeProtectedFrame === true) return this._smokeProtectedList;
      const state = this.state;
      const list = this._smokeProtectedList || (this._smokeProtectedList = []);
      list.length = 0;
      const player = state?.playerId != null && typeof state.entities?.get === 'function'
        ? state.entities.get(state.playerId) : null;
      if (player?.pos && player.alive !== false) list.push(player);
      // A hull is stamped a boss once, at spawn (capitalBossRecord.stampBoss), so the boss ids can
      // only change with the non-projectile membership. Walk the whole entity list on a membership
      // change only; every other frame resolves the few cached ids (alive is re-read each frame, so
      // a boss that dies mid-fight drops out on the very next frame). Unknown membership walks.
      const epoch = indexMembershipEpoch(state);
      const bossIds = this._smokeBossIds || (this._smokeBossIds = []);
      const index = state && state.entityIndex;
      if (epoch === null || epoch !== this._smokeBossEpoch || index !== this._smokeBossIndex) {
        bossIds.length = 0;
        const entities = state && state.entityList;
        if (Array.isArray(entities)) {
          for (let i = 0; i < entities.length; i++) {
            const e = entities[i];
            if (!e || e.id === state.playerId) continue;
            const data = e.data;
            if (!data || data.boss == null) continue;
            bossIds.push(e.id);
          }
        }
        this._smokeBossEpoch = epoch;
        this._smokeBossIndex = index;
      }
      const entities = state && state.entities;
      if (bossIds.length > 0 && entities && typeof entities.get === 'function') {
        for (let i = 0; i < bossIds.length; i++) {
          const e = entities.get(bossIds[i]);
          if (!e || e.alive === false || e.data == null || e.data.boss == null) continue;
          list.push(e);
        }
      }
      this._smokeProtectedFrame = true;
      return list;
    },

    _smokeOpacityCapNear(x, z, scale) {
      const hulls = this._smokeProtectedHulls();
      if (!hulls.length) return 1;
      const radius = Math.max(0.5, Number(scale) || 0);
      let cap = 1;
      for (let i = 0; i < hulls.length; i++) {
        const hull = hulls[i];
        cap = Math.min(cap, hullSmokeOpacity(
          (hull.pos.x || 0) - x, (hull.pos.z || 0) - z, radius, Number(hull.radius),
        ));
      }
      return cap;
    },

    _lowestPrioritySpriteSlot() {
      if (!(this._liveSpriteCount > 0)) return -1;
      // A refused admission doesn't change the order. During a full burst,
      // scan for its least important resident once until a slot actually changes.
      if (this._lowestSpriteSlot >= 0) return this._lowestSpriteSlot;
      const active = this._activeSprites;
      let lowest = active[0];
      for (let cursor = 1; cursor < this._liveSpriteCount; cursor++) {
        const candidate = active[cursor];
        const a = this._spr[candidate];
        const b = this._spr[lowest];
        if (a.admissionPriority < b.admissionPriority
          || (a.admissionPriority === b.admissionPriority
            && a.admissionSerial < b.admissionSerial)) lowest = candidate;
      }
      this._lowestSpriteSlot = lowest;
      return lowest;
    },

    _spawnParticle(
      x, z, vx, vz, life, size0, size1, c0, c1, drag, y, vy, trailAxis, trailStretch,
      admissionPriority,
    ) {
      if (getLoadSession(this.state?.render)?.holds.vfxFrozen === true) return null;
      if (!this._scene || !this._leanEffects) return null;
      const priority = normalizeVfxAdmissionPriority(admissionPriority, this._spawnAdmissionPriority);
      const local = this._toLocalXZ(x, z, this._spawnLocalXZ);
      const serial = this._admissionSerial++;
      let seed = (serial * 0.618033988749895) % 1;
      if (seed < 0) seed += 1;
      const spawnSpeed = Math.hypot(vx, vz);
      const axis = Number.isFinite(trailAxis) ? trailAxis
        : (spawnSpeed > 1e-4 ? Math.atan2(vz, vx) : 0);
      const stretch = Number.isFinite(trailStretch) ? trailStretch
        : (size0 || 1) * (1.6 + Math.min(spawnSpeed * 0.045, 3.2));
      const slot = this._leanEffects.spawnShard(
        local.x, y || 0, local.z, vx, vy || 0, vz, life, size0, size1,
        c0.r, c0.g, c0.b, c1.r, c1.g, c1.b, drag, axis, stretch, seed, priority,
      );
      if (slot < 0) return null;
      if (this._tier1Spawn) this._tier1Spawn.countVfxEmissions(1, 'particle');
      return slot;
    },
    _initLeanEffects(scene) {
      this._leanEffects?.dispose();
      this._leanEffects = null;
      if (!scene) return null;
      // A missing authored smoke sheet keeps the volume fallback until its payload is available.
      const smokeSheet = flipbookSheetTexture(this._spriteBatches, 'smoke');
      this._leanEffects = createGpuParticlePool(scene, {
        fragments: true,
        puffCapacity: smokeSheet ? POOL_CAPS.particles.families.puff : 0,
        smokeSheet, smokeFlow: this._spriteBatches.flip?.smoke.mesh.material.uniforms.uFlow.value,
        coverBudget: poolCoverBudgetForPreset(this.state?.settings?.video?.qualityPreset),
      });
      if (!this._leanReceipt) this._leanReceipt = { lean: true, slot: -1, life: 0, size0: 0, size1: 0, op0: 0 };
      return this._leanEffects;
    },

    _leanSpawnReceipt(slot, life, size0, size1, op0) {
      const receipt = this._leanReceipt
        || (this._leanReceipt = { lean: true, slot: -1, life: 0, size0: 0, size1: 0, op0: 0 });
      receipt.slot = slot;
      receipt.life = life;
      receipt.size0 = size0;
      receipt.size1 = size1;
      receipt.op0 = op0;
      return receipt;
    },

    _spawnLeanPuff(x, y, z, life, size0, size1, op0, op1, color, vx, vz, aspect, roll, admissionPriority, vy = 0) {
      const priority = normalizeVfxAdmissionPriority(admissionPriority, this._spawnAdmissionPriority);
      const local = this._toLocalXZ(x, z, this._spawnLocalXZ);
      const serial = this._admissionSerial++;
      const seed = (serial * 0.618033988749895) % 1;
      const spin = Number.isFinite(roll) ? roll : random() * Math.PI * 2;
      this._ctmp.set(color);
      const slot = this._leanEffects.spawnPuff(
        local.x, y || 0, local.z, vx || 0, vz || 0, life, size0, size1, op0, op1,
        this._ctmp.r, this._ctmp.g, this._ctmp.b, spin, seed,
        Math.max(0.35, Math.min(3.5, Number(aspect) || 1)), priority, vy,
      );
      if (slot < 0) return null;
      if (this._tier1Spawn) this._tier1Spawn.countVfxEmissions(1, 'sprite');
      return this._leanSpawnReceipt(slot, life, size0, size1, op0);
    },

    _spawnLeanStreak(x, y, z, life, width, length, op0, color, vx, vz, axisX, axisZ, admissionPriority, vy, axisY) {
      if (!this._scene || !this._leanEffects || getLoadSession(this.state?.render)?.holds.vfxFrozen === true) return null;
      const priority = normalizeVfxAdmissionPriority(admissionPriority, this._spawnAdmissionPriority);
      const w = Math.max(0.04, width);
      const len = Math.max(0.5, length);
      const baseSize = w / 0.42;
      const local = this._toLocalXZ(x, z, this._spawnLocalXZ);
      const svx = vx || 0;
      const svz = vz || 0;
      let ax = Number.isFinite(axisX) ? axisX : svx;
      let az = Number.isFinite(axisZ) ? axisZ : svz;
      if (Math.hypot(ax, az) < 1e-6) { ax = 1; az = 0; }
      this._trailStreakColor.set(color);
      // Legacy planar wisps use zero as an unset height. A climbing shot
      // crosses zero continuously and carries its own unit vertical axis.
      const height = axisY == null ? y || 0.4 : y ?? 0.4;
      const slot = this._leanEffects.spawnStreak(
        local.x, height, local.z, svx, svz, life, baseSize, len / baseSize, Math.atan2(az, ax),
        this._trailStreakColor.r, this._trailStreakColor.g, this._trailStreakColor.b, op0, priority, vy, axisY,
      );
      if (slot < 0) return null;
      // Streaks publish once per frame in _commitLeanEffects, which runs before the draw, so a
      // spawn still draws on its first frame. A spawn after that commit (the update tails)
      // publishes on the next frame instead of committing mid-frame once per spawn.
      return this._leanSpawnReceipt(slot, life, baseSize, baseSize, op0);
    },

    _updateGas(camera, profile) {
      const gas = this._gas;
      if (!gas) return;
      gas.setBudgetActive(isVfxBudgetActive(this.state));
      if (this._gasQuietEmpty && !(gas.liveCount > 0)) return;
      const now = worldNowFor(this.state);
      gas.setAccessibility(profile);
      gas.update(Number.isFinite(now) ? now : this._t, camera);
      this._gasQuietEmpty = !(gas.liveCount > 0);
    },

    _updateTransientMatter(dt, sub, camera, profile) {
      const budget = isVfxBudgetActive(this.state);
      if (this._spriteBatches) this._spriteBatches.budgetActive = budget;
      const pool = this._leanEffects;
      sub.particles = pool?.families.shard.highWater > 0 ? 1 : 0;
      if (pool?.fragments) {
        pool.fragments.budget = budget;
        pool.fragments.reduced = profile.id !== 'full';
      }
      pool?.advance(dt);
      const sprites = this._liveSpriteCount > 0 || this._popCount > 0;
      const halfFovTan = camera?.position && Number.isFinite(camera.fov)
        ? Math.tan(camera.fov * Math.PI / 360) : null;
      if (sprites) this._integrateSprites(dt, halfFovTan);
      sub.sprites = sprites ? 1 : 0;
      if (pool) {
        this._commitLeanEffects(budget, sprites, halfFovTan);
        // Commit already trimmed every expired tail. The top slot is now
        // live, so asking for presence needn't walk all the streak records.
        if (pool.families.shard.highWater > 0) sub.particles = 1;
        if (pool.families.streak.highWater > 0) sub.trails = 1;
      }
    },

    _commitLeanEffects(budgetActive, spriteChargeFresh = false, halfFovTan = null) {
      const pool = this._leanEffects;
      if (!pool) return;
      pool.setTrailUniforms(this._t || 0, ((this._t || 0) * 0.35) % 1);
      // Cover ledger camera scale, read once per frame (the pool's spawn gate uses the
      // previous frame's value for this frame's spawns, which is the same lag every
      // per-frame projection consumer here already runs on).
      const coverCam = this.state?.render?.camera;
      const coverView = this.state?.render?.viewport;
      if (coverCam?.position && Number.isFinite(coverCam.fov) && coverView?.width > 0 && coverView?.height > 0) {
        const coverPlayer = this.helpers?.player?.();
        const coverSource = coverPlayer?.pos
          ? this._toLocalXZ(coverPlayer.pos.x, coverPlayer.pos.z, this._spawnLocalXZ) : null;
        const coverDist = beamViewDistance(coverCam, coverSource, this.state.camera?.liveZoom || 144);
        halfFovTan ??= Math.tan(coverCam.fov * Math.PI / 360);
        const coverPpwu = coverView.height / (2 * coverDist * halfFovTan);
        pool.setCoverFrame(coverPpwu, coverView.width * coverView.height);
      }
      if (pool.hasPuffFamily()) {
        const puffsLive = pool.families.puff.highWater > 0;
        if (puffsLive) {
          // VFX-02 protected-hull census, fresh for this frame (the sprite pass rebuilds its own).
          this._smokeProtectedFrame = false;
          pool.setSmokeProtection(this._smokeProtectedHulls(),
            budgetActive ? VFX_BUDGET.spriteMaxSmokeScale : Infinity);
          this._smokeProtectedFrame = false;
        }
        // Once the cover ledger is placed, births already own their cover.
        // Clear any first-frame hidden flags without rebuilding the camera budget.
        const batches = this._spriteBatches;
        if (budgetActive && puffsLive && !spriteChargeFresh && batches) {
          batches.overdrawArea = 0;
          batches.budgetDropped = 0;
        }
        if (budgetActive && puffsLive && !pool.ledger.enforcing) {
          const budget = this._leanPuffBudget ||= {
            cam: { x: 0, y: 0, z: 0, k: 0 },
            cap: VFX_BUDGET.spriteBucketCaps.flipSmoke,
            maxArea: VFX_BUDGET.spriteMaxOverdrawArea,
            maxSmokeScale: VFX_BUDGET.spriteMaxSmokeScale,
            index: 0, area: 0,
          };
          const eye = coverCam?.position;
          const valid = eye && Number.isFinite(coverCam.fov);
          budget.cam.x = valid ? eye.x : 0;
          budget.cam.y = valid ? eye.y : 0;
          budget.cam.z = valid ? eye.z : 0;
          budget.cam.k = valid ? 1 / (2 * (halfFovTan ?? Math.tan(coverCam.fov * Math.PI / 360))) : 0;
          budget.area = batches?.overdrawArea || 0;
          budget.index = spriteChargeFresh ? batches?.flip?.smoke?.writeCount || 0 : 0;
          const charged = pool.applyPuffDrawBudget(budget);
          if (batches) {
            batches.overdrawArea = charged.area;
            batches.budgetDropped = (batches.budgetDropped || 0) + charged.hidden;
          }
        } else {
          pool.applyPuffDrawBudget(null);
        }
      }
      pool.commit();
    },

    _spawnSprite(
      kind, x, y, z, life, size0, size1, op0, op1, color, vx, vz, aspect = 1, roll = null,
      admissionPriority, vy = 0,
    ) {
      if (getLoadSession(this.state?.render)?.holds.vfxFrozen === true) return null;
      if (!this._scene) return null;
      if (kind === SPR_FLASH || kind === SPR_COMBUSTION) {
        // A reduced harness may construct this owner without init(); keep the first flash
        // from dereferencing a missing pooled scratch.
        const authored = this._flashAccessibilityScratch
          || (this._flashAccessibilityScratch = { life: 0, size0: 0, size1: 0, opacity0: 0, opacity1: 0 });
        authored.life = life;
        authored.size0 = size0;
        authored.size1 = size1;
        authored.opacity0 = op0;
        authored.opacity1 = op1;
        const profile = resolveVfxAccessibilityProfile(this.state?.settings);
        applyFlashAccessibility(authored, profile, authored);
        if (kind === SPR_FLASH) {
          clampFlashToScreenCap(authored, this.state?.camera?.liveZoom);
          const largest = Math.max(authored.size0, authored.size1);
          const allowed = largest > 0 ? this._flashSize(largest, profile) / largest : 1;
          authored.size0 *= allowed;
          authored.size1 *= allowed;
        }
        life = authored.life;
        size0 = authored.size0;
        size1 = authored.size1;
        op0 = authored.opacity0;
        op1 = authored.opacity1;
      }
      if (kind === SPR_PUFF && this._leanEffects && this._leanEffects.hasPuffFamily()) {
        return this._spawnLeanPuff(x, y, z, life, size0, size1, op0, op1, color, vx, vz, aspect, roll,
          admissionPriority, vy);
      }
      const priority = normalizeVfxAdmissionPriority(admissionPriority, this._spawnAdmissionPriority);
      let i;
      if (this._freeSpriteCount > 0) i = this._freeSprites[--this._freeSpriteCount];
      else {
        i = this._lowestPrioritySpriteSlot();
        if (i < 0 || priority < this._spr[i].admissionPriority) return null;
        this._retireSprite(i);
        i = this._freeSprites[--this._freeSpriteCount];
      }

      const local = this._toLocalXZ(x, z, this._spawnLocalXZ);
      const st = this._spr[i];
      st.alive = true; st.kind = kind; st.age = 0; st.life = life;
      st.ceresJobActionOwner = false;
      st.admissionPriority = priority;
      st.admissionSerial = this._admissionSerial++;
      st.size0 = size0; st.size1 = size1; st.op0 = op0; st.op1 = op1;
      st.x = local.x; st.y = y || 0; st.z = local.z; st.vx = vx || 0; st.vy = vy; st.vz = vz || 0;
      st.roll = Number.isFinite(roll) ? roll : random() * Math.PI * 2;
      // Preserve an explicit force direction. Isotropic calls retain a stable per-event heading;
      // neither camera motion nor changing alpha rotates an existing event.
      st.axis = Number.isFinite(roll) ? roll
        : (Math.hypot(st.vx, st.vz) > 1e-6 ? Math.atan2(st.vz, st.vx) : st.roll);
      st.seed = (st.admissionSerial * 0.618033988749895) % 1;
      st.aspect = Math.max(0.35, Math.min(3.5, Number(aspect) || 1));

      this._activateSprite(i);
      this._ctmp.set(color);
      st.r = this._ctmp.r;
      st.g = this._ctmp.g;
      st.b = this._ctmp.b;
      if (this._tier1Spawn) this._tier1Spawn.countVfxEmissions(1, 'sprite');
      return st;
    },

    // The picture's one flash budget: what size may this flash have now?
    _flashSize(size, profile = resolveVfxAccessibilityProfile(this.state?.settings)) {
      return (this._flashBudget ||= createFlashBudget()).take(size, this.state?.camera?.liveZoom, this._t || 0,
        profile.flashOpacityScale < 0.5);
    },

    _spawnTrailStreak(x, y, z, life, size0, size1, op0, color, vx, vz, admissionPriority) {
      if (!richEngineTrailsEnabled(this.state?.settings?.video)) return null;
      const receipt = this._spawnLeanStreak(x, y, z, life, size0, size1, op0, color, vx, vz,
        null, null, admissionPriority);
      if (receipt && this._tier1Spawn) this._tier1Spawn.countVfxEmissions(1, 'trail-streak');
      return receipt;
    },

    // Projectile rail wisps — thin constant-width streak; not gated on engineTrails setting.
    _spawnProjectileTrailStreak(
      x, y, z, life, width, length, op0, color, vx, vz, axisX = null, axisZ = null,
      admissionPriority, vy = 0, axisY,
    ) {
      return this._spawnLeanStreak(x, y, z, life, width, length, op0, color, vx, vz,
        axisX, axisZ, admissionPriority, vy, axisY);
    },

    _activateSprite(i) {
      this._lowestSpriteSlot = -1;
      this._activeSpritePos[i] = this._liveSpriteCount;
      this._activeSprites[this._liveSpriteCount++] = i;
      this._spritesPublishedIdle = false;
    },

    _retireSprite(i) {
      const st = this._spr[i];
      if (!st || !st.alive) return;
      this._lowestSpriteSlot = -1;
      st.alive = false;
      st.ceresJobActionOwner = false;
      const pos = this._activeSpritePos[i];
      if (pos >= 0) {
        const lastPos = --this._liveSpriteCount;
        const moved = this._activeSprites[lastPos];
        if (pos !== lastPos) {
          this._activeSprites[pos] = moved;
          this._activeSpritePos[moved] = pos;
        }
        this._activeSpritePos[i] = -1;
      }
      st.admissionPriority = DEFAULT_VFX_ADMISSION_PRIORITY;
      st.admissionSerial = -1;
      this._freeSprites[this._freeSpriteCount++] = i;
    },

    _integrateSprites(dt, halfFovTan = null) {
      const idle = this._liveSpriteCount <= 0 && !(this._popCount > 0);
      if (idle && this._spritesPublishedIdle) return;
      const batches = this._spriteBatches;
      this._spritesPublishedIdle = idle;
      resetInstancedSpriteBuckets(batches);
      if (idle) {
        commitInstancedSpriteBuckets(batches);
        return;
      }
      const camera = this.state?.render?.camera;
      const eye = camera?.position;
      const camX = eye?.x ?? 0, camY = eye?.y ?? 0, camZ = eye?.z ?? 0;
      if (eye && Number.isFinite(camera.fov) && batches.lodCam) {
        const lc = batches.lodCam;
        lc.x = camX; lc.y = camY; lc.z = camZ;
        lc.k = 1 / (2 * (halfFovTan ?? Math.tan(camera.fov * Math.PI / 360)));
      }
      const st = this._spr, active = this._activeSprites;
      let smoke = this._smokeOrder;
      let smokeCount = 0;
      let cursor = 0;
      while (cursor < this._liveSpriteCount) {
        const i = active[cursor];
        const s = st[i];
        s.age += dt;
        const t = s.age / s.life;
        if (t >= 1) { this._retireSprite(i); continue; }
        let scale, op;
        const pressure = s.kind === SPR_PRESSURE;
        if (pressure) {
          // A bomb sweeps from radius zero at its authored speed. The cut
          // born across a ship's seam races out early, then loses energy.
          const travel = s.size0 === 0 ? t : t * (2 - t);
          scale = s.size0 + (s.size1 - s.size0) * travel;
          op = s.op0 * (1 - t * t) * (1 - t * t * t);
        } else if (s.kind === SPR_RING) {
          // A shock front arrives early, then cools in place: it reaches its radius while
          // radiance is still falling, instead of expanding at full brightness to a uniform
          // fade that dies exactly at maximum extent. Per-seed timing desynchronizes
          // simultaneous rings so they never share one terminal beat.
          const e = easeOutCubic(Math.min(1, t * (1.25 + 0.5 * s.seed)));
          scale = s.size0 + (s.size1 - s.size0) * e;
          op = s.op0 * Math.pow(1 - t, 1.15 + 0.5 * s.seed);
        } else if (s.kind === SPR_FRESNEL) {
          // shield ripple: snap out to full radius fast (rim feel), then a short bright pulse fade
          const e = easeOutCubic(Math.min(1, t * 2.2));
          scale = s.size0 + (s.size1 - s.size0) * e;
          // pulse: bright spike near impact then quadratic fade-out
          op = s.op0 * (1 - t) * (0.6 + 0.4 * Math.cos(t * Math.PI * 3));
          if (op < 0) op = 0;
        } else if (s.kind === SPR_PUFF) {
          // Normal blending requires back-to-front writes. Defer growth and opacity until then.
          s.x += s.vx * dt; s.y += s.vy * dt; s.z += s.vz * dt;
          if (!smoke) smoke = this._smokeOrder = new PuffOrder(SPRITE_CAP);
          smoke.add(smokeCount++, i, s.x - camX, s.y - camY, s.z - camZ);
          cursor++;
          continue;
        } else if (s.kind === SPR_COMBUSTION) {
          // The expanding support contains an advected 3D density/temperature film. Age selects
          // the simulation frame; optical energy remains independently accessibility-adjusted.
          const develop = easeOutCubic(Math.min(1, t * 2.4));
          scale = s.size0 + (s.size1 - s.size0) * develop;
          op = s.op0 * Math.max(0, 1 - t * (0.75 + t * 0.25));
          s.x += s.vx * dt; s.z += s.vz * dt;
        } else { // SPR_FLASH — quick punch
          const e = easeOutCubic(Math.min(1, t * 1.2));
          scale = s.size0 + (s.size1 - s.size0) * e;
          op = s.op0 * (1 - t * t);
          s.x += s.vx * dt; s.z += s.vz * dt;
        }
        const fire = s.kind === SPR_COMBUSTION;
        const ring = s.kind === SPR_RING || s.kind === SPR_FRESNEL;
        let bucket = fire ? 'combustion' : ring || pressure;
        let width, height;
        if (batches.flip && (fire || ring)) {
          // Restore the authored jet aspect while preserving its projected area.
          bucket = fire ? 'flipFire' : 'flipRing';
          scale *= fire ? 1.35 : 1.2;
          const aspect = fire ? Math.sqrt(s.aspect) : 1;
          width = scale * aspect;
          height = scale / aspect;
        } else if (batches.flip && s.kind === SPR_FLASH && scale >= 6) {
          bucket = 'flipSpark';
          scale *= 1.15;
          width = height = scale;
        } else {
          width = scale * s.aspect;
          height = scale / Math.sqrt(s.aspect);
        }
        writeInstancedSpriteFields(
          batches, bucket, s.x, s.y, s.z, scale, width, height,
          s.roll, s.r, s.g, s.b, op, t, s.seed, s.axis, s.admissionPriority,
        );
        cursor++;
      }

      this._smokeProtectedFrame = false;
      if (this._popCount) this._integratePops(dt, batches);
      const smokeOrder = smokeCount ? smoke.sorted(smokeCount) : null;
      for (let orderIndex = 0; orderIndex < smokeCount; orderIndex++) {
        const s = st[smokeOrder[orderIndex]];
        const t = s.age / s.life;
        const scale = s.size0 + (s.size1 - s.size0) * spritePuffGrowth(t, s.seed);
        // VFX-02: a smoke body may not bury a boss or the player. The cap is measured where the
        // sprite is actually written, so every emitter (residue billows, pressure shears, dust
        // vents) obeys the same rule instead of each one re-deriving it.
        const cap = this._smokeOpacityCapNear(s.x, s.z, scale);
        const smokeOpacity = (s.op0 + (s.op1 - s.op0) * t) * cap;
        const span = batches.flip ? scale * 1.3 : scale;
        writeInstancedSpriteFields(
          batches, batches.flip ? 'flipSmoke' : 'smoke', s.x, s.y, s.z, span,
          batches.flip ? span : span * s.aspect, batches.flip ? span : span / Math.sqrt(s.aspect),
          s.roll, s.r, s.g, s.b, smokeOpacity, t, s.seed, s.axis, s.admissionPriority,
        );
      }
      commitInstancedSpriteBuckets(batches);
    },
  };
}
