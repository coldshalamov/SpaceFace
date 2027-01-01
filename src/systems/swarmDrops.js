// Every twelfth credited kill immediately activates its seeded bonus. Only authored
// floor offers (Black Friday) and old saves need the pickup ledger and collection path.
//
// Every effect goes through the owner of the thing it changes:
//   full_rack     weapons' own mount fields (_cooldown/_heat/vent latch); fields/massSeed/bombs own
//                 their cooldown clocks. Limited charges stay finite.
//   heavy_hands   the player's impulse multiplier at weapon launch
//   dead_weight   the Massline's own impact receipts (tether:whipImpact / physics:impact), then the
//                 combat kernel's routeCombatDamage (never a direct hull write)
//   magnet        mining's field vacuum and an earnings multiplier for fresh kills
//   big_bang      fields.deployOneOffShove (the Shove deploy at a one-off radius)
//   double_scrap  runSession prices kills in place, other earnings use a supplemental award
//   loose_cannon  a tetherable body that fires through the weapons owner's _spawnProjectile
//   free_forge    run.telemetry.freeForge (run keys are closed: an unknown key invalidates the run)
//
// Heavy Hands, Dead Weight, Double Scrap and Loose Cannon count fighting time. Between rounds they
// neither run down nor work. Magnet keeps running, because it pulls in the loot a fight leaves.

import { mulberry32 } from '../core/rng.js';
import { WEAPON_BY_ID } from '../data/weapons.js';
import { liveSwarmRun, swarmLuckSeed } from '../core/runState.js';
import { bindSwarmDropOwner, isSwarmBreakPhase, swarmHeavyHandsActive } from './runModifierReads.js';
import { scalarHitToDamagePacket } from '../combat/damage.js';
import { HEAVY_AS_TERRAIN_MASS, isPlayerCreditedKill } from '../combat/impulseKernel.js';
import { combatEventPosition } from '../combat/combatEventPosition.js';
import { isPayingRunCombatant, createRewardDeathLedger } from '../combat/rewardEligibility.js';
import { isHostileToPlayer } from './scanner.js';
import { queryTypes } from '../core/entityQuery.js';
import {
  SWARM_DROP_KIND,
  SWARM_DROP_INTERVAL,
  SWARM_MAGNET_KILL_MULT,
  SWARM_DROP_TTL_S,
  SWARM_DROP_BY_ID,
  SWARM_DROP_HEAVY_HANDS_S,
  SWARM_DROP_DEAD_WEIGHT_S,
  SWARM_DROP_DOUBLE_SCRAP_S,
  SWARM_DROP_LOOSE_CANNON_S,
  SWARM_DROP_MAGNET_S,
  SWARM_DROP_ARENA_RADIUS,
  SWARM_DROP_HEAVY_FRACTION,
  SWARM_DROP_CANNON,
  SWARM_DROP_EARNING_REASON,
  selectSwarmDrop,
} from '../data/swarmDrops.js';

const THROWN_WINDOW_S = 8;
const HULLS = Object.freeze(['ship', 'drone']), hullScratch = [];
const CONTACT_REPEAT_S = 1;
const _kernelFlags = Object.freeze({ allowAnyTarget: true, ignoreFriendlyFire: true });

function restoreHeavyHands(w) {
  const saved = w && w._heavyHandsSaved;
  if (!saved) return;
  if (saved.own) w.impulsePerHit = saved.value;
  else delete w.impulsePerHit;
  delete w._heavyHandsSaved;
}

function simNow(state) {
  return Number.isFinite(state && state.simTime) ? state.simTime : 0;
}

export const swarmDrops = {
  name: 'swarmDrops',
  id: 'swarmDrops',

  init(ctx) {
    this.destroy();
    this.state = ctx.state;
    bindSwarmDropOwner(this.state, this);
    this.bus = ctx.bus || null;
    this.helpers = ctx.helpers || null;
    this.registry = ctx.registry || null;
    this._unsubs = [];
    this._reset();
    if (!this.bus || typeof this.bus.on !== 'function') return;

    this._unsubs.push(this.bus.on('entity:killed', (p) => this._onKilled(p)));
    this._unsubs.push(this.bus.on('swarm:broodKills', (p) => this._onBroodKills(p)));
    this._unsubs.push(this.bus.on('light:killed', (p) => { for (const b of p.batches) this._onLightKills(b); }));
    // A light wave stands in for a few dozen ships and earns as many power-ups as they would, however many bodies it has.
    this._lightShare = 1;
    this._unsubs.push(this.bus.on('light:planned', (p) => { this._lightShare = p?.total > 0 ? Math.min(1, (p.replaced || 0) / p.total) : 1; }));
    // C01-05 — Black Friday's deal: the twist names the drop id and the spot; the
    // drop owner still owns the spawn, the ledger and the receipt.
    this._unsubs.push(this.bus.on('swarm:dropRequested', (p) => this._onDropRequested(p)));
    this._unsubs.push(this.bus.on('entity:spawned', (p) => this._onSpawned(p)));
    this._unsubs.push(this.bus.on('pickup:collected', (p) => this._onCollected(p)));
    this._unsubs.push(this.bus.on('entity:destroyed', (p) => this._onDestroyed(p)));
    this._unsubs.push(this.bus.on('massline:throw', (p) => this._onThrow(p)));
    this._unsubs.push(this.bus.on('tether:whipImpact', (p) => this._onWhipImpact(p)));
    this._unsubs.push(this.bus.on('physics:impact', (p) => this._onImpact(p)));
    this._unsubs.push(this.bus.on('run:awardRequested', (p) => this._onAwardRequested(p)));
    // Timed effects and turrets never carry over on reload.
    this._unsubs.push(this.bus.on('save:loaded', () => this._reset()));
    this._unsubs.push(this.bus.on('run:ended', () => this._reset()));
    // Victory reaches the next run via run:started with no run:ended — drop state, placed
    // turrets, and the seeded drop index must reset there too (siblings already do).
    this._unsubs.push(this.bus.on('run:started', () => this._reset()));
    // survivalRewards hears this first, so the round's last chip sweep is still doubled.
    this._unsubs.push(this.bus.on('run:transitioned', (p) => this._onTransitioned(p)));
  },

  destroy() {
    for (const off of this._unsubs || []) if (typeof off === 'function') off();
    this._unsubs = [];
    this._resetTimedEffects();
  },

  newGame() {
    this._reset();
  },

  update() {
    const state = this.state;
    if (!state) return;
    const now = simNow(state);
    const fightNow = this._fightNow();
    if (state.swarmDropHeavyHandsUntil != null && fightNow >= state.swarmDropHeavyHandsUntil)
      state.swarmDropHeavyHandsUntil = null;
    if (this._deadWeightActive && fightNow >= this._deadWeightUntil) {
      this._deadWeightActive = false;
      this._deadWeightUntil = null;
    }
    if (this._doubleScrapActive && fightNow >= this._doubleScrapUntil) {
      this._doubleScrapActive = false;
      this._doubleScrapUntil = null;
    }
    if (this._thrown.size > 0) this._pruneThrown(now);
    if (this._turrets.size > 0) this._tickTurrets(fightNow);
    if (this._live.size > 0) this._cleanExpiredDrops(now);
  },

  killsSinceDrop() {
    return this._sinceDrop;
  },

  liveDropCount() {
    return this._live.size;
  },

  liveDropIds() {
    return Array.from(this._live);
  },

  isHeavyHandsActive() {
    return swarmHeavyHandsActive(this.state);
  },

  isDeadWeightActive() {
    return Boolean(this._deadWeightActive && this._heldAt == null && simNow(this.state) < this._deadWeightUntil);
  },

  isDoubleScrapActive() {
    return Boolean(this._doubleScrapActive && this._heldAt == null && simNow(this.state) < this._doubleScrapUntil);
  },

  killScrap(base) {
    const magnet = simNow(this.state) < this.state.swarmDropMagnetUntil;
    const rate = (magnet ? SWARM_MAGNET_KILL_MULT : 1) * (this.isDoubleScrapActive() ? 2 : 1);
    return Math.round(base * rate);
  },

  activeTurretCount() {
    return this._turrets.size;
  },

  // For swarmDropClocks (runModifierReads.js). Reads only. End times, never seconds left: a worker
  // then has nothing to send while they run or wait.
  dropClocks() {
    const state = this.state;
    const heavy = state.swarmDropHeavyHandsUntil ?? null;
    // Nothing clears Magnet's deadline when it passes.
    const magnet = simNow(state) < state.swarmDropMagnetUntil ? state.swarmDropMagnetUntil : null;
    let cannon = null;
    if (this._turrets.size > 0) {
      for (const [id, rec] of this._turrets) {
        // A wrecked cannon stays listed until the next _tickTurrets.
        const turret = state.entities?.get?.(id);
        if (turret && turret.alive !== false && (cannon == null || rec.until > cannon)) cannon = rec.until;
      }
    }
    if (heavy == null && magnet == null && cannon == null && !this._deadWeightActive && !this._doubleScrapActive) return null;
    if (!liveSwarmRun(state)) return null;
    return {
      heldAt: this._heldAt,
      heavy_hands: heavy,
      dead_weight: this._deadWeightUntil,
      double_scrap: this._doubleScrapUntil,
      loose_cannon: cannon,
      magnet,
    };
  },

  _reset() {
    this._sinceDrop = 0;
    this._dropIndex = 0;
    this._live = new Set();
    this._spent = new Set();
    this._liveDrops = new Map();
    this._deathLedger = createRewardDeathLedger();
    this._thrown = new Map();
    this._contactAt = new Map();
    this._resetTimedEffects();
  },

  // The clock the four fighting effects are set and expired by. It stands still during a break.
  _fightNow() {
    return this._heldAt ?? simNow(this.state);
  },

  _onTransitioned(payload) {
    if (isSwarmBreakPhase(payload?.phase)) {
      this._heldAt ??= simNow(this.state);
      return;
    }
    if (this._heldAt == null) return;
    const heldS = simNow(this.state) - this._heldAt;
    this._heldAt = null;
    if (this.state.swarmDropHeavyHandsUntil != null) this.state.swarmDropHeavyHandsUntil += heldS;
    if (this._deadWeightActive) this._deadWeightUntil += heldS;
    if (this._doubleScrapActive) this._doubleScrapUntil += heldS;
    for (const rec of this._turrets.values()) {
      rec.until += heldS;
      rec.nextFire += heldS;
    }
  },

  _resetTimedEffects() {
    this._heldAt = null;
    // Older saves baked the doubled value into each mount and left a
    // _heavyHandsSaved marker. New pickups never edit the weapon.
    const player = this.state ? this._player() : null;
    if (player && player.data && Array.isArray(player.data.weapons)) {
      for (const w of player.data.weapons) restoreHeavyHands(w);
    }
    this._deadWeightActive = false;
    this._deadWeightUntil = null;
    this._doubleScrapActive = false;
    this._doubleScrapUntil = null;
    if (this.state) {
      this.state.swarmDropHeavyHandsUntil = null;
      this.state.swarmDropMagnetUntil = null;
    }
    // Turrets belong to the run: retire them with it.
    if (this._turrets && this.helpers && typeof this.helpers.removeEntity === 'function') {
      for (const id of this._turrets.keys()) this.helpers.removeEntity(id);
    }
    this._turrets = new Map();
  },

  _player() {
    const state = this.state;
    if (!state || state.playerId == null || !state.entities) return null;
    return typeof state.entities.get === 'function' ? state.entities.get(state.playerId) : null;
  },

  _onKilled(payload) {
    const run = liveSwarmRun(this.state);
    if (!run) return;
    const id = payload && payload.id;
    if (id == null) return;
    const victim = this.state.entities && typeof this.state.entities.get === 'function'
      ? this.state.entities.get(id)
      : null;
    if (victim?.alive !== false || !isPayingRunCombatant(victim) || !this._deathLedger.claim(victim)) return;
    // SWARM-TRUTH-1: drops only accrue when the kill's assist-chain root is the player
    // (deliberate verb within 3 hops / 4 s + 2 s tumbling, or player-owned turret/mine).
    if (!isPlayerCreditedKill(this.state, payload, victim)) return;

    this._advanceDrops(run, 1, victim, payload);
  },

  _onBroodKills(payload) {
    const run = liveSwarmRun(this.state);
    if (!run || run.phase !== 'active' || this.state.mode !== 'flight' || !payload) return;
    if (payload.wave !== run.wave) return;
    const count = Number(payload.count);
    if (!Number.isInteger(count) || count < 1) return;
    this._advanceDrops(run, count, null, payload);
  },

  _onLightKills(batch) {
    const run = liveSwarmRun(this.state);
    if (!run || run.phase !== 'active' || this.state.mode !== 'flight' || batch.wave !== run.wave || !(batch.count > 0)) return;
    this._advanceDrops(run, batch.count * this._lightShare, null, batch);
  },

  _advanceDrops(run, count, victim, payload) {
    const tally = this._sinceDrop + count;
    const earned = Math.floor(tally / SWARM_DROP_INTERVAL);
    this._sinceDrop = tally % SWARM_DROP_INTERVAL;
    if (!earned) return;

    const player = this._player();
    if (!player || player.alive === false) return;
    const pos = victim?.pos || payload?.pos || player.pos;
    for (let i = 0; i < earned; i++) {
      // Match the former seed and ordinal without ejecting or waiting for a pickup.
      const index = this._dropIndex++;
      const rng = mulberry32((((swarmLuckSeed(run) >>> 0) ^ Math.imul(index + 1, 0x9e3779b9) ^ 0x5d0b5) >>> 0) || 1);
      this._applyDrop(selectSwarmDrop(rng), player, null, run, pos);
    }
  },

  // Physical offers are an authored part of the course, separate from kill rewards.
  _spawnDrop(run, dropDef, pos, { vel = null, reason = null } = {}) {
    const helpers = this.helpers;
    if (!helpers || typeof helpers.spawnEntity !== 'function') return;
    const state = this.state;
    const now = simNow(state);
    const index = this._dropIndex++;
    const spawned = helpers.spawnEntity({
      type: 'pickup',
      name: dropDef.name,
      pos: combatEventPosition(pos),
      vel: vel || { x: 0, z: 0 },
      radius: 5,
      mass: 0.1,
      collides: true,
      data: {
        kind: SWARM_DROP_KIND,
        dropId: dropDef.id,
        dropName: dropDef.name,
        label: dropDef.name,
        amount: 1,
        swarmDrop: true,
        swarmDropIndex: index,
        despawnAt: now + SWARM_DROP_TTL_S,
      },
    });
    const id = spawned && typeof spawned === 'object' ? spawned.id : spawned;
    if (id == null) return;
    this._live.add(id);
    this._liveDrops.set(id, dropDef);
    this._emit('swarm:dropDropped', {
      id,
      wave: run.wave,
      dropId: dropDef.id,
      name: dropDef.name,
      pos: combatEventPosition(pos),
      ttl: SWARM_DROP_TTL_S,
      ...(reason ? { reason } : {}),
    });
    this._emit('audio:cue', {
      id: 'sfx_vent_chime',
      position: combatEventPosition(pos),
      gain: 0.35,
      rate: 1.1,
    });
  },

  /**
   * C01-05 — a twist names its drop: id and floor spot in, the owner's own spawn
   * out. Unknown ids and off-map spots are refused; the requester gets nothing it
   * could mistake for a deal.
   */
  _onDropRequested(payload) {
    const run = liveSwarmRun(this.state);
    if (!run || !payload || typeof payload.dropId !== 'string') return;
    const dropDef = SWARM_DROP_BY_ID.get(payload.dropId);
    if (!dropDef) return;
    const pos = payload.pos;
    if (!pos || !Number.isFinite(pos.x) || !Number.isFinite(pos.z)) return;
    // The deal lands soft — the goods scatter a few WU off the named spot so the
    // ring the twist authored reads as scattered merchandise, not a queue.
    const index = this._dropIndex;
    const rng = mulberry32((((swarmLuckSeed(run) >>> 0) ^ Math.imul(index + 1, 0x9e3779b9) ^ 0x5d0b5) >>> 0) || 1);
    const angle = rng() * Math.PI * 2;
    const eject = 6 + rng() * 6;
    this._spawnDrop(run, dropDef, pos, {
      vel: { x: Math.cos(angle) * eject, z: Math.sin(angle) * eject },
      reason: typeof payload.reason === 'string' ? payload.reason : 'swarm:twist',
    });
  },

  _onSpawned(payload) {
    const entity = payload && payload.entity;
    if (!entity || entity.type !== 'pickup') return;
    if (!entity.data || entity.data.kind !== SWARM_DROP_KIND) return;
    const dropIndex = entity.data.swarmDropIndex;
    if (dropIndex != null && this._spent && this._spent.has(dropIndex)) return;
    this._live.add(entity.id);
    if (entity.data.dropId && SWARM_DROP_BY_ID.has(entity.data.dropId)) {
      this._liveDrops.set(entity.id, SWARM_DROP_BY_ID.get(entity.data.dropId));
    }
  },

  _onCollected(payload) {
    const id = payload && payload.pickupId;
    if (id == null || !this._live.has(id)) return;
    const entity = this.state.entities?.get?.(id);
    if (entity?.type !== 'pickup' || entity.data?.kind !== SWARM_DROP_KIND) return;

    // An absent acceptance receipt makes both collectors consume the pickup by default.
    payload.acceptedAmount = 0;
    payload.rejectedAmount = 1;
    if (entity.alive === false) return;
    const run = liveSwarmRun(this.state);
    if (!run) return;
    if (payload.collectorId != null && payload.collectorId !== this.state.playerId) return;
    const player = this._player();
    if (!player || player.alive === false) return;
    const dropDef = (entity.data.dropId && SWARM_DROP_BY_ID.get(entity.data.dropId))
      || this._liveDrops.get(id) || null;
    if (!dropDef) return;

    this._live.delete(id);
    this._liveDrops.delete(id);
    const dropIndex = entity.data.swarmDropIndex;
    if (dropIndex != null) this._spent.add(dropIndex);
    payload.acceptedAmount = 1;
    payload.rejectedAmount = 0;
    // Mining retires a collected pickup itself; do it here too so a path that does not (the
    // physics contact collect) can never leave a second copy to claim.
    if (typeof this.helpers?.removeEntity === 'function') this.helpers.removeEntity(id);
    this._applyDrop(dropDef, player, entity, run);
  },

  _applyDrop(dropDef, player, entity, run, pos = entity?.pos) {
    switch (dropDef.id) {
      case 'full_rack': this._applyFullRack(player); break;
      case 'heavy_hands': this.state.swarmDropHeavyHandsUntil = this._fightNow() + SWARM_DROP_HEAVY_HANDS_S; break;
      case 'dead_weight': this._applyDeadWeight(); break;
      case 'magnet': this._applyMagnet(); break;
      case 'big_bang': this._applyBigBang(); break;
      case 'double_scrap': this._applyDoubleScrap(); break;
      case 'loose_cannon': this._applyLooseCannon(player); break;
      case 'free_forge': this._applyFreeForge(run); break;
      default: break;
    }

    this._emit('swarm:dropCollected', {
      id: entity?.id ?? null,
      automatic: !entity,
      durationS: dropDef.durationS,
      pos: pos && combatEventPosition(pos),
      dropId: dropDef.id,
      name: dropDef.name,
      wave: run.wave,
    });
    if (entity) {
      this._emit('toast', { text: dropDef.line, kind: 'good', quip: true, ttl: 2.5 });
    } else {
      this._emit('toast', { text: dropDef.name + ' · ' + dropDef.effect, kind: 'good', ttl: 3 });
      this._emit('audio:cue', { id: 'sfx_vent_chime', gain: 0.35, rate: 1.1 });
    }
  },

  // ---- Full Rack --------------------------------------------------------------------------
  _applyFullRack(player) {
    const state = this.state;
    if (player && player.data) {
      if (Array.isArray(player.data.weapons)) {
        for (const w of player.data.weapons) {
          w._cooldown = 0;
          w._heat = 0;
          w._lockUntil = 0;
        }
      }
      player.data._weaponVenting = false;
    }
    // Pull / Shove: fields' runtime clock (state.fields.cooldowns).
    const fields = state.fields;
    if (fields && fields.cooldowns && typeof fields.cooldowns === 'object') {
      for (const k of Object.keys(fields.cooldowns)) fields.cooldowns[k] = 0;
    }
    // Pin: the player-blob latch massSeed reads.
    if (player && player.massSeed) player.massSeed.cooldownUntil = 0;
    else if (state.player && state.player.massSeed) state.player.massSeed.cooldownUntil = 0;
    // The starter's Bomb throws an impulse charge. It and the box throw
    // recharge independently of fields and the drift bomb rack.
    this.registry?.get?.('impulseCharges')?.finishRecharge?.();
    this.registry?.get?.('telekinesis')?.finishRecharge?.();
    // Drift bombs: the shared release latch and every per-payload clock.
    const bombs = state.bombs;
    if (bombs) {
      bombs.cooldownUntil = 0;
      if (bombs.cooldowns && typeof bombs.cooldowns === 'object') {
        for (const k of Object.keys(bombs.cooldowns)) bombs.cooldowns[k] = 0;
      }
    }
  },

  // ---- Dead Weight ------------------------------------------------------------------------
  _applyDeadWeight() {
    this._deadWeightActive = true;
    this._deadWeightUntil = this._fightNow() + SWARM_DROP_DEAD_WEIGHT_S;
  },

  // massline:throw payload (masslineThrow.js runtime.lastThrow): { payloadId, tick, time, ... }.
  _onThrow(payload) {
    const id = payload && payload.payloadId;
    if (id == null || id === this.state.playerId) return; // a self-sling is not a thrown body
    this._thrown.set(id, simNow(this.state) + THROWN_WINDOW_S);
  },

  _pruneThrown(now) {
    for (const [id, until] of this._thrown) {
      if (now >= until) this._thrown.delete(id);
    }
    for (const [key, until] of this._contactAt) {
      if (now >= until) this._contactAt.delete(key);
    }
  },

  // tether:whipImpact (masslineImpacts.js): { targetId: the whipped/thrown mass, victimId, slung, rating }.
  _onWhipImpact(payload) {
    if (!payload || !this.isDeadWeightActive()) return;
    const massId = payload.targetId;
    if (!this._thrown.has(massId) && payload.slung !== true) return;
    this._deadWeightContact(massId, payload.victimId);
  },

  // physics:impact (physics.js): { aId, bId, dp, ... }. Catches the touches a whip receipt is too
  // slow for; the thrown side is whichever id the Massline released.
  _onImpact(payload) {
    if (!payload || !this.isDeadWeightActive()) return;
    const a = payload.aId;
    const b = payload.bId;
    if (a == null || b == null) return;
    if (this._thrown.has(a)) this._deadWeightContact(a, b);
    else if (this._thrown.has(b)) this._deadWeightContact(b, a);
  },

  _deadWeightContact(massId, victimId) {
    const state = this.state;
    if (massId == null || victimId == null || victimId === state.playerId || victimId === massId) return;
    const victim = state.entities && state.entities.get ? state.entities.get(victimId) : null;
    if (!victim || victim.alive === false || !victim.pos) return;
    if (victim.type !== 'ship' && victim.type !== 'drone') return;
    const player = this._player();
    if (!player || !isHostileToPlayer(victim, player.team, state)) return;

    const now = simNow(state);
    // One touch is several receipts (whip + impact, repeated while bodies overlap): a heavy must
    // take its 60 % once per touch, not once per receipt.
    const key = `${massId}:${victimId}`;
    const gate = this._contactAt.get(key);
    if (gate != null && now < gate) return;
    this._contactAt.set(key, now + CONTACT_REPEAT_S);

    const route = this.helpers && this.helpers.routeCombatDamage;
    if (typeof route !== 'function') return;
    const hullMax = Number.isFinite(victim.hullMax) && victim.hullMax > 0 ? victim.hullMax : 100;
    const hull = Number.isFinite(victim.hull) ? victim.hull : hullMax;
    const shield = Number.isFinite(victim.shield) ? victim.shield : 0;
    const mass = Number(victim.physicsBody && victim.physicsBody.mass) || Number(victim.mass) || 0;
    const heavy = mass >= HEAVY_AS_TERRAIN_MASS;
    // Light and medium die; a heavy loses 60 % of its full hull. Overkill margin on the kill so
    // armor and shield layers in the kernel cannot leave a sliver alive.
    const damage = heavy
      ? hullMax * SWARM_DROP_HEAVY_FRACTION
      : (hull + shield + 1) * 4;
    const packet = scalarHitToDamagePacket({
      damage,
      damageType: 'kinetic',
      pos: { x: victim.pos.x, z: victim.pos.z },
      source: { kind: 'dead_weight', massId },
    });
    packet.flags = _kernelFlags;
    route({
      attackerId: state.playerId,
      targetId: victim.id,
      packet,
      origin: { kind: 'dead_weight', id: massId },
    });
  },

  // ---- Magnet -----------------------------------------------------------------------------
  // Opens the window mining's pickup vacuum reads (mining.js swarmDropMagnetRange).
  _applyMagnet() {
    this.state.swarmDropMagnetUntil = simNow(this.state) + SWARM_DROP_MAGNET_S;
  },

  // ---- Big Bang ---------------------------------------------------------------------------
  _applyBigBang() {
    const fields = this.registry && typeof this.registry.get === 'function' ? this.registry.get('fields') : null;
    if (fields && typeof fields.deployOneOffShove === 'function') {
      fields.deployOneOffShove(SWARM_DROP_ARENA_RADIUS);
    }
  },

  // ---- Double Scrap -----------------------------------------------------------------------
  _applyDoubleScrap() {
    this._doubleScrapActive = true;
    this._doubleScrapUntil = this._fightNow() + SWARM_DROP_DOUBLE_SCRAP_S;
  },

  // Earnings only (scrap chips, round sweeps, brood pay, stipend, mill ore). The extra award goes
  // through the same event, so runSession.award stays the one writer of the purse.
  _onAwardRequested(payload) {
    // Direct kills were already priced by killScrap before runSession's commit.
    if (!this.isDoubleScrapActive() || !payload || (payload.killReward && payload.reason !== 'swarm:haul')) return;
    const credits = Number(payload.credits);
    if (!Number.isFinite(credits) || credits <= 0) return;
    const reason = payload.reason;
    if (typeof reason !== 'string' || !SWARM_DROP_EARNING_REASON.test(reason)) return;
    this._emit('run:awardRequested', {
      credits,
      reason: 'swarm:doubleScrapBonus',
      wave: payload.wave,
    });
  },

  // ---- Loose Cannon -----------------------------------------------------------------------
  // Closest existing turret spec: the Fortify kinetic turret's weapon (wpn_autocannon_s) fired
  // through the weapons owner's _spawnProjectile. The body is a dynamic, tetherable payload-class
  // prop (the encounter props' recipe), so the Line can tow it.
  _applyLooseCannon(player) {
    const helpers = this.helpers;
    if (!helpers || typeof helpers.spawnEntity !== 'function' || !player) return;
    const now = this._fightNow();
    const mass = 40;
    const turret = helpers.spawnEntity({
      type: 'payload',
      name: 'Loose Cannon',
      pos: { x: player.pos.x + 25, z: player.pos.z + 25 },
      vel: { x: (player.vel?.x || 0) * 0.5, z: (player.vel?.z || 0) * 0.5 },
      radius: 12,
      mass,
      tetherable: true,
      collides: true,
      physicsBody: { shape: 'ball', mass, dynamic: true },
      team: player.team,
      ownerId: player.id,
      data: {
        kind: 'loose_cannon',
        looseCannon: true,
        masslineTetherable: true,
        scanLabel: 'LOOSE CANNON',
        // No despawnAt: core would remove the body at that time, even in the middle of a break.
        // _tickTurrets owns its one deadline.
        spawnedAt: simNow(this.state),
      },
    });
    const id = turret && typeof turret === 'object' ? turret.id : turret;
    if (id != null) this._turrets.set(id, { until: now + SWARM_DROP_LOOSE_CANNON_S, nextFire: now });
  },

  _tickTurrets(now) {
    const state = this.state;
    const weaponOwner = this.registry && typeof this.registry.get === 'function'
      ? this.registry.get('weapons') : null;
    const definition = WEAPON_BY_ID.get(SWARM_DROP_CANNON.weaponId);
    const player = this._player();
    for (const [id, rec] of this._turrets) {
      const turret = state.entities && state.entities.get ? state.entities.get(id) : null;
      if (!turret || turret.alive === false) {
        this._turrets.delete(id);
        continue;
      }
      if (now >= rec.until) {
        this._turrets.delete(id);
        if (typeof this.helpers?.removeEntity === 'function') this.helpers.removeEntity(id);
        continue;
      }
      if (this._heldAt != null || now < rec.nextFire || !player || !definition
        || !weaponOwner || typeof weaponOwner._spawnProjectile !== 'function') continue;

      const range = SWARM_DROP_CANNON.range;
      let nearest = null;
      let nearestSq = range * range;
      for (const e of queryTypes(state, HULLS, hullScratch)) {
        if (e.id === id || e.id === player.id || !e.pos) continue;
        const dx = e.pos.x - turret.pos.x;
        const dz = e.pos.z - turret.pos.z;
        const d2 = dx * dx + dz * dz;
        if (d2 >= nearestSq) continue;
        if (!isHostileToPlayer(e, player.team, state)) continue;
        nearestSq = d2;
        nearest = e;
      }
      if (!nearest) continue;

      rec.nextFire = now + SWARM_DROP_CANNON.intervalS;
      const angle = Math.atan2(nearest.pos.z - turret.pos.z, nearest.pos.x - turret.pos.x);
      const mount = {
        defId: SWARM_DROP_CANNON.weaponId, slotIndex: 0,
        dmg: SWARM_DROP_CANNON.damage, damageType: 'kinetic',
        projSpeed: definition.projSpeed, range,
      };
      weaponOwner._spawnProjectile(turret, mount, definition, angle, nearest, false, state, {});
      this._emit('combat:fire', {
        ownerId: id, weaponId: SWARM_DROP_CANNON.weaponId, hardpointIdx: 0,
        origin: { x: turret.pos.x, z: turret.pos.z }, dir: angle,
      });
    }
  },

  // ---- Free Forge -------------------------------------------------------------------------
  // state.run's key set is closed (runState.js flags an unknown key and the whole run goes
  // invalid), so the flag lives in the run's own telemetry bag, which the clone carries forward.
  _applyFreeForge(run) {
    if (!run.telemetry || typeof run.telemetry !== 'object') return;
    run.telemetry.freeForge = true;
  },

  _cleanExpiredDrops(now) {
    for (const id of this._live) {
      const drop = this.state.entities?.get ? this.state.entities.get(id) : null;
      if (!drop || drop.alive === false || (drop.data?.despawnAt != null && now >= drop.data.despawnAt)) {
        this._live.delete(id);
        this._liveDrops.delete(id);
        if (drop && drop.alive !== false && typeof this.helpers?.removeEntity === 'function') {
          this.helpers.removeEntity(id);
        }
      }
    }
  },

  _onDestroyed(payload) {
    const id = payload && payload.id;
    if (id == null) return;
    this._live.delete(id);
    this._liveDrops.delete(id);
  },

  _emit(event, payload) {
    if (this.bus && typeof this.bus.emit === 'function') this.bus.emit(event, payload);
  },
};
