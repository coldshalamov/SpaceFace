// Swarm pays each earned kill in one transaction. Older scored rooms and saved pickups
// still settle their historical entitlements through the same run wallet.
import { killRewardOrigin } from '../combat/killPayout.js';
import { HAUL } from '../data/haul.js';
import { isPlayerCreditedKill, readRecentImpulseProvenance } from '../combat/impulseKernel.js';
import { haulKillTag, returnedDartBlast } from '../combat/killCausality.js';
import { claimLightKills, isRunCombatant } from '../combat/rewardEligibility.js';
import { admitStuntThreat, threatReward } from '../combat/stuntScoring.js';
import { WEAPONS } from '../data/weapons.js';
import { MODULES } from '../data/modules.js';
import { bodyLife } from '../combat/stuntEvidence.js';
import { ROUND1_CLEAR_FLOOR_XP, liveSurvivalRun } from '../core/runState.js';
import { CREDIT_CHIP_KIND } from '../data/killRewards.js';
import { swarmRoundSheet } from '../data/swarmCourse.js';
import { swarmDepth, swarmDepthPay } from '../data/swarmScrap.js';
import { swarmStakeFor } from '../data/swarmStakes.js';
import { bankActive, resetRound, settleCrash } from './stuntCombo.js';
import { circuitRoundFor } from './survivalCircuit.js';
import { swarmKillPayMultiplier } from './swarmChain.js';
import { isSwarmRuleset } from './survivalSwarm.js';
import { lightThreatClass } from '../data/lightKinds.js';
import { SWARM_PHYSICAL_CAUSE_WORDS, SWARM_PHYSICAL_WEAPON_CAUSES, SWARM_ROOM_KILL_PAY } from '../data/swarmJuice.js';

export const KILL_XP_BASE = 2;
export const WAVE_CLEAR_SCORE = 0;
export const RUN_WALLET = 'run';
/**
 * A light wave's base pay, as a share of what the ships it replaced would have paid at base rate. The chain meter counts
 * bodies, so a crowd runs it about 2.2 times higher than those ships did: 0.7 lands a wave near 1.5 times the old pay.
 */
export const LIGHT_PAY_SHARE = 0.7;
export const killXpFor = level => KILL_XP_BASE + (Number.isInteger(level) && level >= 1 ? level : 1);
export const killScoreFor = (_level, threatClass = 'fodder') => threatReward(threatClass).baseScore;
export const chipValueForPlan = () => 10; // cohort lives use the threat table, never an infinite per-spawn purse
const SWARM_CLEAR_SCRAP_PER_DEPTH = 50;
const SWARM_SWEEP_CUE_LIMIT = 40;

export function estimateBoardScore({ gunKills = 0, physicsKills = 0, stuntPoints = 0, playerPhysics = true, threatClass = 'fodder' } = {}) {
  return (Math.max(0, Math.trunc(gunKills)) + (playerPhysics ? Math.max(0, Math.trunc(physicsKills)) : 0)) * threatReward(threatClass).baseScore + Math.max(0, Math.floor(stuntPoints));
}
const WEAPON_NAME_BY_ID = new Map([
  ...WEAPONS.filter((def) => def && def.id && def.name).map((def) => [def.id, def.name]),
  ...MODULES.filter((def) => def && def.id && def.name).map((def) => [def.id, def.name]),
]);

// THE ROOM PAYS (04_SWARM.md §5, release list 2026-11-19): a Swarm kill by the room — a throw,
// a ram, a wall, the furnace, a chain blast — pays 2.5x the Scrap and experience of a gun kill.
// A boss round holds one champion purse: one champion takes it, a wing of five shares it.
export { SWARM_ROOM_KILL_PAY };
export const SWARM_CHAMPION_PURSE = 300;
export const SWARM_BOSS_KILL_XP = 100;

function provenanceTag(receipt) {
  if (!receipt) return '';
  if (typeof receipt.tag === 'string' && receipt.tag) return receipt.tag;
  if (typeof receipt.cause === 'string' && receipt.cause) return receipt.cause;
  return '';
}

function physicalTag(tag) {
  return tag && Object.hasOwn(SWARM_PHYSICAL_CAUSE_WORDS, tag) ? tag : null;
}

function physicalCause(tag) {
  return { physicalTag: tag, phrase: SWARM_PHYSICAL_CAUSE_WORDS[tag] };
}

// A kill's cause: `physicalTag` names a physical end (a room kill) and decides pay;
// `phrase` is only what the earn line shows. Contact and environment are the physical
// cause even when a weapon id rode along on the same receipt.
function rewardCause(payload, victim, tick, observeOnly = false) {
  // The pilot's own ball names itself: ahead of a shot or a shove the ship took before it, and of the
  // surface it read as, which for a rock is a wall.
  if (returnedDartBlast(payload)) return physicalCause('returned_dart');
  const ball = haulKillTag(payload);
  if (ball) return physicalCause(ball);
  if (payload?.presentation?.cause === 'body_collision') return physicalCause('body_collision');
  const onBody = victim ? readRecentImpulseProvenance(victim, tick, undefined, observeOnly) : null;
  const onEvent = payload && payload.provenance && typeof payload.provenance === 'object'
    ? payload.provenance : null;
  const receipt = onBody || onEvent || payload;
  if (!receipt) return null;
  const physical = physicalTag(provenanceTag(onBody)) || physicalTag(provenanceTag(onEvent))
    || physicalTag(provenanceTag(receipt));
  if (physical) return physicalCause(physical);
  // A machine emits a terrain death without a native contact surface.
  // The prior weapon push establishes credit, while the machine sets the bounty.
  const presentation = payload?.presentation;
  if (presentation?.cause === 'terrain_collision' && presentation.surface === null) {
    return physicalCause('terrain_collision');
  }
  const weaponId = typeof receipt.weaponId === 'string' ? receipt.weaponId
    : (typeof payload?.weaponId === 'string' ? payload.weaponId : '');
  const physicalKit = Object.hasOwn(SWARM_PHYSICAL_WEAPON_CAUSES, weaponId)
    ? SWARM_PHYSICAL_WEAPON_CAUSES[weaponId] : null;
  if (physicalKit) return physicalCause(physicalKit);
  const name = WEAPON_NAME_BY_ID.get(weaponId);
  if (name) return { physicalTag: null, phrase: name };
  const directTag = typeof payload?.tag === 'string' ? payload.tag : '';
  const directCause = typeof payload?.cause === 'string' ? payload.cause : '';
  const impactTag = typeof presentation?.impactLink?.tag === 'string'
    ? presentation.impactLink.tag : '';
  const presentationCause = typeof presentation?.cause === 'string' ? presentation.cause : '';
  const fallbackPhysical = physicalTag(directTag) || physicalTag(directCause)
    || physicalTag(impactTag) || physicalTag(presentationCause);
  if (fallbackPhysical) return physicalCause(fallbackPhysical);
  return (provenanceTag(receipt) || directTag || directCause) ? { physicalTag: null, phrase: 'A weapon' } : null;
}

function isPlayerAttributedKill(state, payload, victim) {
  return isPlayerCreditedKill(state, payload, victim);
}

/**
 * The one room-pay verdict. A Swarm kill the player owns pays the room multiplier exactly
 * when its cause is a physical end. Everything that shows or counts room kills reads this.
 */
function swarmRoomVerdict(state, payload, victim, observeOnly) {
  const owned = isPlayerAttributedKill(state, payload, victim);
  const cause = rewardCause(payload, victim, state && state.tick, observeOnly);
  return { owned, cause, room: owned && cause?.physicalTag != null };
}

/**
 * R13-1 — the one class a Swarm kill has, read the way the run pays it: 'room' for a player-owned
 * physical end (a throw, a ram, a wall, a chain blast — the 2.5x room pay), 'gun' for any other
 * player-owned kill, 'unowned' otherwise. Observe-only: it never prunes the victim's impulse
 * record, so a harness may call it without moving the simulation.
 */
export function swarmKillClass(payload, victim, state) {
  const verdict = swarmRoomVerdict(state, payload, victim, true);
  if (!verdict.owned) return 'unowned';
  return verdict.room ? 'room' : 'gun';
}

/** A crowd collision includes a bank off a wall. The row alone does
 * not prove the pilot grabbed the body, even when how says 'thrown'. */
export function swarmLightKillClass(row) {
  if (!row.credited) return 'unowned';
  return row.cause === 'terrain' ? 'room' : 'gun';
}

function liveRun(state) {
  const run = liveSurvivalRun(state);
  return run?.phase === 'ended' || run?.phase === 'victory' ? null : run;
}
function freshRewards() {
  return { version: 2, wave: 0, deaths: {}, entitlements: {}, chips: {}, lastBankId: 0,
    baseCash: 0, roundStyle: 0, stipendPaid: 0, clearedWaves: {}, admissionCounter: 0,
    waveTotalKills: 0, waveCreditedKills: 0, waveSelfKills: 0 };
}
export const survivalRewards = {
  name: 'survivalRewards',
  init(ctx) {
    this.destroy(); this.state = ctx.state; this.bus = ctx.bus; this.helpers = ctx.helpers;
    this.registry = ctx.registry;
    this._unsubs = []; this._plan = null; this._planWave = 0; this._purse = null;
    this._ensure();
    const handlers = {
      'run:wavePlanned': p => this._onWavePlanned(p),
      'entity:killed': p => this._onEntityKilled(p), 'combat:kill': p => this._onEntityKilled(p),
      'light:killed': p => this._onLightKilled(p), 'light:planned': p => this._onLightPlanned(p),
      'stunt:trickDetected': () => this._syncBanks(), 'stunt:styleBanked': () => this._syncBanks(),
      'run:waveCleared': p => this._onWaveCleared(p), 'entity:spawned': p => this._onEntitySpawned(p),
      'entity:destroyed': p => this._onEntityDestroyed(p), 'pickup:collected': p => this._onPickupCollected(p),
      'run:transitioned': p => this._onTransitioned(p), 'run:started': () => this._reset(),
      'player:death': () => this._onDeath(), 'run:ended': () => this._closeRound(),
      // A course twist pays a bonus chip and a magnetic elite may steal one.
      'swarm:roundFacts': p => {
        if (p?.wave !== this._planWave || !this._trick || p.arenaId !== this.state.run?.arenaId) return;
        this._trick.earned = this._trick.rule.test(p.facts);
        this._payTrick();
      },
      'swarm:bonusChip': p => this._onBonusChip(p),
      'swarm:chipStolen': p => this._onChipStolen(p),
      'haul:paid': p => this._onHaulPaid(p),
      'survivalArena:plateTheft': p => this._onPlateTheft(p),
    };
    for (const [event, fn] of Object.entries(handlers)) if (this.bus?.on) this._unsubs.push(this.bus.on(event, fn));
    // Rehydrated actors retain their original immutable admission; missing old-save metadata is
    // admitted conservatively, without claiming that old money or provenance has been recovered.
    for (const entity of this.state?.entities?.values?.() || []) if (entity.alive && isRunCombatant(entity)) this._admit(entity);
  },
  destroy() { for (const off of this._unsubs || []) if (typeof off === 'function') off(); this._unsubs = []; },
  newGame() { this._reset(); },
  _ensure() {
    this.state.stunts ||= {};
    if (this.state.stunts.rewards?.version !== 2) this.state.stunts.rewards = freshRewards();
    return this.state.stunts.rewards;
  },
  _reset() {
    // A dead run's wave plan must never pay into a new run — drop it with the ledgers.
    this._plan = null; this._planWave = 0; this._purse = null;
    if (this.state) { this.state.stunts ||= {}; this.state.stunts.rewards = freshRewards(); }
  },
  serialize() { return JSON.parse(JSON.stringify(this._ensure())); },
  deserialize(data) {
    if (data?.version === 2 && data.deaths && data.entitlements && data.chips) this.state.stunts.rewards = JSON.parse(JSON.stringify(data));
    else this._reset();
  },
  _admit(entity) {
    const run = liveRun(this.state);
    const r = this._ensure();
    const life = bodyLife(entity, this.state);
    if (life && entity?.data) entity.data.bodyLifeId = life.id;
    if (!entity?.data?.stuntThreat && entity?.id != null) r.admissionCounter++;
    return admitStuntThreat(entity, `${run?.seed ?? 'legacy'}:${entity?.data?.runWave ?? run?.wave ?? 0}:${r.admissionCounter}`);
  },
  _onWavePlanned(payload) {
    if (!payload?.plan || payload.plan.ok === false) return;
    if (payload.runToken != null && payload.runToken !== liveRun(this.state)?.retireToken) return;
    this._plan = payload.plan; this._planWave = payload.wave || 0;
    this._ships = 0; this._champions = 0;
    for (const entry of payload.plan.schedule || []) {
      const count = Math.max(0, Math.trunc(entry?.count) || 0);
      this._ships += count;
      if (entry?.champion || entry?.characterScoreId) this._champions += count;
    }
    const rule = isSwarmRuleset(this.state.run?.ruleset)
      && swarmRoundSheet(this.state.run, payload, this.state.settings)?.flourish;
    this._trick = rule ? { rule, earned: false, bonus: 0 } : null;
    const r = this._ensure();
    if (r.wave !== this._planWave) {
      r.wave = this._planWave; r.baseCash = 0; r.roundStyle = 0; r.stipendPaid = 0;
      r.plateKeptWave = 0; r.championsPaid = 0;
      r.waveTotalKills = 0; r.waveCreditedKills = 0; r.waveSelfKills = 0;
      // Old pickups are rendered harmless at clear before these bounded per-round ledgers reset.
      r.deaths = {}; r.entitlements = {}; r.chips = {};
    }
  },
  // PRI-05 — the wave-20 stake: keeping the contested bank is worth half the wave's
  // authored purse. The verdict arrives during wave-clear teardown while this wave's
  // plan is still current; the run wallet stays the single writer via the usual intent.
  _onPlateTheft(payload) {
    if (payload?.status !== 'secured' || payload.wave !== this._planWave) return;
    const run = liveRun(this.state);
    if (!run || run.retireToken !== payload.runToken) return;
    const purse = this._plan?.rewards?.credits;
    if (!Number.isInteger(purse) || purse <= 0) return;
    const r = this._ensure();
    if (r.plateKeptWave === payload.wave) return;
    r.plateKeptWave = payload.wave;
    this._emit('run:awardRequested', { credits: Math.floor(purse / 2), reason: 'plate_kept', wave: payload.wave });
  },

  _onEntityKilled(payload) {
    const run = liveRun(this.state);
    if (!run) return;
    const id = payload?.id ?? payload?.targetId ?? payload?.victimId;
    const victim = this._entity(id);
    if (!isRunCombatant(victim) || victim.alive !== false) return;
    const threat = victim.data?.stuntThreat || this._admit(victim);
    if (!threat) return;
    // Delayed duplicate receipts must not reopen payment after the wave ledger rolls over.
    if (isSwarmRuleset(run.ruleset) && victim.data?.runWave != null && run.wave > 0 && victim.data.runWave < run.wave) return;
    // A body worth no Scrap (a brood spawn) still pays its experience in Swarm.
    if (!threat.credits && (!isSwarmRuleset(run.ruleset) || victim.type !== 'ship')) return;
    const r = this._ensure();
    const lifeId = threat.lifeId;
    if (r.deaths[lifeId]) return;
    r.deaths[lifeId] = true;
    // The late ships of a staged Foundry door stage: nothing for them, and nothing off the share of the clear.
    if (victim.data.paysNothing === true) { r.waveSelfKills = (r.waveSelfKills || 0) + 1; return; }
    const verdict = swarmRoomVerdict(this.state, payload, victim, false);
    const playerOwned = verdict.owned;
    const causePhrase = verdict.cause?.phrase || null;
    const swarm = isSwarmRuleset(run.ruleset);
    // A kamikaze that spent itself on its own fuse (a proximity dart pop names itself as killer)
    // was the wave's attack, not a kill anyone else earned: it stays out of the wave-clear share,
    // so surviving a dart run does not cut the clear purse. A dart the player primed is credited.
    const selfKill = !playerOwned && payload?.killerId != null && payload.killerId === id;
    if (selfKill) r.waveSelfKills = (r.waveSelfKills || 0) + 1;
    else r.waveTotalKills = (r.waveTotalKills || 0) + 1;
    if (playerOwned) r.waveCreditedKills = (r.waveCreditedKills || 0) + 1;
    // SWARM-TRUTH-1: in Swarm, pay XP, Scrap, bonuses and chain ONLY when the root is the
    // player (deliberate verb or assist chain within 3 hops / 4 s + 2 s tumbling).
    if (swarm && !playerOwned) return;
    // Only player-caused room kills earn the 2.5x room-pay bonus and chain multiplier;
    // unowned accidents or self-destructs never grant unearned level-up XP in Swarm.
    const roomKill = swarm && verdict.room;
    const bossKill = swarm && (victim.data?.boss != null || threat.threatClass === 'boss');
    // The chain meter multiplies this kill's base Scrap and XP (04_SWARM §4). The tier is the
    // one already showing — swarmChain steps this kill afterwards. Room pay (2.5×) stacks with
    // that tier only up to ×6. A champion's purse and flat XP sit outside that cap. Adventure
    // and a chain owned by some other state pay ×1.
    const chain = swarm && playerOwned ? this.registry?.get?.('swarmChain') : null;
    const chainMult = chain?.state === this.state ? chain.livePayMultiplier(payload.simTime) : 1;
    const roomPay = roomKill ? SWARM_ROOM_KILL_PAY : 1;
    const payMult = swarmKillPayMultiplier(chainMult, roomPay);
    const xp = Math.round(killXpFor(victim.data?.level) * payMult) + (bossKill ? SWARM_BOSS_KILL_XP : 0);
    const score = playerOwned ? threat.baseScore : 0;
    let base = threat.credits || 0;
    const champions = Math.max(1, this._champions || 0);
    if (bossKill && (r.championsPaid || 0) < champions) {
      r.championsPaid = (r.championsPaid || 0) + 1;
      base = SWARM_CHAMPION_PURSE / champions;
    }
    const credits = Math.max(0, Math.round(base * this._creditScale(run) * swarmDepthPay(run) * payMult));
    r.baseCash += credits;
    if (xp > 0 || score > 0 || (swarm && credits > 0)) {
      this._emit('run:awardRequested', {
        xp, score, reason: 'kill', wave: run.wave,
        ...(causePhrase ? { causePhrase } : {}),
        ...(swarm ? {
          roomPay, credits,
          killReward: killRewardOrigin(victim, victim.pos || payload.pos, 1, bossKill ? 4 : null),
        } : {}),
      });
    }
    if (!swarm && credits > 0) {
      r.entitlements[lifeId] = { credits, settled: false, wave: run.wave };
      this._dropRunChip(victim, payload, threat, credits);
    }
    this._payStipend();
  },
  // The light wave's purse: what the replaced ships would have paid (XP, Scrap, stake), times LIGHT_PAY_SHARE.
  // Each death's slice is then multiplied by the chain tier on the meter and by room pay, as a ship's pay is.
  // Held here, not in state.stunts.rewards: that bag is rebuilt on game:started, after the first round is planned.
  // It is never saved, because a Swarm resume replays its round and plans it again.
  _onLightPlanned(payload) {
    const run = liveRun(this.state);
    if (!run || !(payload?.total > 0)) return;
    const mix = payload.mix || [];
    const weight = mix.reduce((n, e) => n + e.weight, 0) || 1;
    const scrap = mix.reduce((n, e) => n + e.weight * threatReward(lightThreatClass(e.role)).credits, 0) / weight;
    const ships = Math.max(0, payload.replaced || 0) * LIGHT_PAY_SHARE;
    this._purse = { wave: payload.wave, total: payload.total, extra: payload.total - (payload.replaced || 0),
      dead: 0, owed: { xp: 0, credits: 0 },
      credits: Math.round(ships * scrap * this._creditScale(run)),
      xp: Math.round(ships * killXpFor(payload.level)) };
  },
  // Light enemies have no body to look up. In a planned wave every death takes the next slice of the purse,
  // paid if the pilot owns it and forfeit if not, so the slices add to the purse exactly. Score counts every
  // body. A row with no purse (spawned outside a plan) is paid like the hull it stands for.
  _onLightKilled(payload) {
    const run = liveRun(this.state);
    if (!run || !claimLightKills(this.state, payload, 'survival')) return;
    const r = this._ensure();
    const swarm = isSwarmRuleset(run.ruleset);
    const chain = swarm ? this.registry?.get?.('swarmChain') : null;
    const chainMult = chain?.state === this.state ? chain.livePayMultiplier() : 1;
    const purse = swarm && this._purse?.wave === run.wave ? this._purse : null;
    // Slices are fractions of a coin: the purse keeps what it owes and hands over whole coins, so none is lost.
    const slice = (pot, mult) => {
      if (purse.dead > purse.total) return 0;
      const before = Math.floor(purse.owed[pot] + 1e-6);
      purse.owed[pot] += purse[pot] * mult / purse.total;
      return Math.floor(purse.owed[pot] + 1e-6) - before;
    };
    const depthPay = swarmDepthPay(run);
    let xp = 0, score = 0, credits = 0, paid = 0, last = null, roomPaid = 1;
    for (const row of payload.rows) {
      if (purse) purse.dead++;
      // A dart that spent itself is the wave's own attack: out of the clear share, as for a ship.
      if (!row.credited && row.cause === 'self') r.waveSelfKills = (r.waveSelfKills || 0) + 1;
      else r.waveTotalKills = (r.waveTotalKills || 0) + 1;
      if (row.credited) r.waveCreditedKills = (r.waveCreditedKills || 0) + 1;
      if (swarm && !row.credited) continue;
      score += row.credited ? row.threat.baseScore : 0;
      // The room did it: rock, wall, wreck or another body.
      const roomPay = swarm && swarmLightKillClass(row) === 'room' ? SWARM_ROOM_KILL_PAY : 1;
      const payMult = swarmKillPayMultiplier(chainMult, roomPay);
      roomPaid = Math.max(roomPaid, roomPay);
      if (purse) {
        xp += slice('xp', payMult);
        credits += slice('credits', payMult * depthPay);
      } else {
        xp += Math.round(killXpFor(row.level) * payMult);
        credits += row.threat.credits * this._creditScale(run) * depthPay * payMult;
      }
      paid++;
      last = row;
    }
    if (!paid) return;
    const cash = Math.max(0, Math.round(credits));
    r.baseCash += cash;
    this._emit('run:awardRequested', {
      xp, score, reason: 'kill', wave: run.wave,
      ...(swarm ? { roomPay: roomPaid, credits: cash, killReward: killRewardOrigin(null, { x: last.x, z: last.z }, paid, 1) } : {}),
    });
    this._payStipend();
  },

  _dropRunChip(victim, payload, threat, credits) {
    const pos = victim.pos || payload.pos;
    if (!pos || !Number.isFinite(pos.x) || !Number.isFinite(pos.z)) return; // entitlement remains collectible at clear
    const vel = victim.vel || {};
    this._emit('loot:drop', { pos: { x: pos.x, z: pos.z }, vel: { x: Number(vel.x) || 0, z: Number(vel.z) || 0 }, source: 'kill_burst', items: [{
      kind: CREDIT_CHIP_KIND, credits, amount: credits, wallet: RUN_WALLET,
      entitlementId: threat.lifeId, grantReason: `crucible:wave${this._planWave}:chip`,
    }] });
  },
  // Stake and Circuit scaling both precede automatic payment and the style stipend.
  _creditScale(run) {
    const stake = run && isSwarmRuleset(run.ruleset)
      ? swarmStakeFor(run.telemetry && run.telemetry.swarmStake).earn
      : 1;
    if (!run || !isSwarmRuleset(run.ruleset)) return stake;
    const round = circuitRoundFor(run, run.wave);
    const purse = round && Number(round.earnMul) > 0 ? round.earnMul : 1;
    return stake * purse;
  },
  _onEntitySpawned(payload) {
    const entity = payload?.entity ?? this._entity(payload?.id);
    if (!entity) return;
    if (entity.alive && isRunCombatant(entity)) this._admit(entity);
    if (entity.type !== 'pickup' || entity.data?.wallet !== RUN_WALLET) return;
    const r = this._ensure();
    let entitlementId = entity.data.entitlementId;
    // Older pickup producers may not yet copy the optional receipt field. Match only one
    // outstanding equal-value entitlement, then stamp the binding on the actual pickup.
    if (entitlementId == null) {
      const bound = new Set(Object.values(r.chips));
      entitlementId = Object.keys(r.entitlements).find(id => !r.entitlements[id].settled
        && r.entitlements[id].credits === entity.data.credits && !bound.has(id));
    }
    if (entitlementId == null) return;
    entity.data.entitlementId = entitlementId;
    if (isSwarmRuleset(this.state?.run?.ruleset)) entity.data.playerCollectOnly = true;
    if (r.entitlements[entitlementId]?.settled) { entity.data.creditGranted = true; return; }
    r.chips[String(entity.id)] = entitlementId;
  },
  _settleEntitlement(entitlementId, reason) {
    const r = this._ensure();
    const row = r.entitlements[entitlementId];
    const run = liveRun(this.state);
    if (!row || row.settled || !run) return 0;
    row.settled = true;
    this._emit('run:awardRequested', { credits: row.credits, reason, wave: row.wave });
    return row.credits;
  },
  _settleChip(id, reason) {
    const r = this._ensure();
    const entitlementId = r.chips[String(id)];
    if (entitlementId == null) return 0;
    delete r.chips[String(id)];
    const entity = this._entity(id);
    if (entity?.data) entity.data.creditGranted = true;
    return this._settleEntitlement(entitlementId, reason);
  },
  _onPickupCollected(payload) {
    if (payload?.pickupId == null) return;
    if (isSwarmRuleset(this.state?.run?.ruleset) && payload.collectorId !== this.state.playerId) return;
    this._settleChip(payload.pickupId, 'chip_scooped');
  },
  // Recovery and stunt bonuses arrive once from their own per-life or per-run ledgers.
  _onBonusChip(payload) {
    const run = liveRun(this.state);
    if (!run || !isSwarmRuleset(run.ruleset) || (payload?.wave != null && payload.wave !== run.wave)) return;
    const credits = Math.round(payload?.credits);
    if (!Number.isSafeInteger(credits) || credits <= 0) return;
    this._emit('run:awardRequested', {
      credits, reason: payload.reason || 'swarm:recovered', wave: run.wave,
      killReward: killRewardOrigin(this._entity(payload.victimId), payload.pos, 1, 2),
    });
  },
  /** A thrown haul hit: the square of the dead ships aboard, so that six pay four times what three do. */
  _onHaulPaid({ count, x, z }) {
    const run = liveRun(this.state);
    if (!run || !isSwarmRuleset(run.ruleset)) return;
    const square = count * count;
    this._emit('run:awardRequested', {
      credits: Math.round(HAUL.payPerSquare * square * this._creditScale(run)), score: HAUL.scorePerSquare * square,
      reason: 'swarm:haul', wave: run.wave, killReward: killRewardOrigin(null, { x, z }, count, Math.min(count, 4)),
    });
  },
  /**
   * SWARM-06 — a magnet elite ate the chip. Void its entitlement so the round-clear sweep can
   * never resurrect the payment: the steal is real, not a delay. The chip body is already dead.
   */
  _onChipStolen(payload) {
    const id = payload?.pickupId;
    if (id == null) return;
    const r = this._ensure();
    const entitlementId = r.chips[String(id)];
    if (entitlementId == null) return;
    delete r.chips[String(id)];
    const row = r.entitlements[entitlementId];
    if (row && !row.settled) { row.settled = true; row.voided = 'stolen'; }
  },
  _onEntityDestroyed(payload) {
    // Despawn is not collection. Preserve earned entitlement until a real round clear.
    if (payload?.id != null) delete this._ensure().chips[String(payload.id)];
  },
  sweepChips(reason = 'round_clear') {
    const r = this._ensure();
    const run = liveRun(this.state);
    const paidForCue = isSwarmRuleset(run?.ruleset) ? new Set() : null;
    let paid = 0;
    for (const id of Object.keys(r.entitlements)) {
      const credits = this._settleEntitlement(id, `sweep:${reason}`);
      paid += credits;
      if (credits > 0) paidForCue?.add(id);
    }
    const chips = [];
    for (const entity of this.state?.entities?.values?.() || []) if (entity.type === 'pickup' && entity.data?.wallet === RUN_WALLET && entity.data?.entitlementId != null) {
      const row = r.entitlements[entity.data.entitlementId];
      if (paidForCue?.has(String(entity.data.entitlementId)) && entity.alive !== false
          && entity.data.kind === CREDIT_CHIP_KIND && Number.isFinite(entity.pos?.x) && Number.isFinite(entity.pos.z)) {
        chips.push({ entityId: entity.id, occupantGeneration: entity.occupantGeneration ?? null, credits: row.credits,
          x: entity.pos.x, z: entity.pos.z, radius: entity.radius ?? 2.2 });
      }
      if (row?.settled) { entity.data.creditGranted = true; entity.alive = false; }
    }
    r.chips = {};
    if (chips.length > SWARM_SWEEP_CUE_LIMIT) {
      const { x = 0, z = 0 } = this._entity(this.state.playerId)?.pos || {};
      const distanceSq = chip => (chip.x - x) ** 2 + (chip.z - z) ** 2;
      chips.sort((a, b) => distanceSq(a) - distanceSq(b));
      chips.length = SWARM_SWEEP_CUE_LIMIT;
    }
    if (chips.length) this._emit('swarm:scrapSwept', { wave: run.wave, runToken: run.retireToken, reason, credits: paid, chips });
    return paid;
  },
  _closeRound() {
    this._plan = null;
    this._planWave = 0;
    const r = this._ensure();
    for (const row of Object.values(r.entitlements)) row.settled = true;
    for (const entity of this.state?.entities?.values?.() || []) if (entity.type === 'pickup' && entity.data?.wallet === RUN_WALLET) {
      entity.data.creditGranted = true; entity.alive = false;
    }
    r.chips = {};
  },
  _syncBanks() {
    const run = liveRun(this.state);
    if (!run) return;
    const r = this._ensure();
    for (const bank of this.state.stunts?.combo?.banks || []) if (bank.bankId > r.lastBankId) {
      r.lastBankId = bank.bankId;
      r.roundStyle += bank.points;
      // The settlement names what it paid for: the bank's acts in order,
      // deduplicated — the receipt teaches which moves the purse likes.
      const names = [];
      for (const act of bank.acts || []) {
        const name = typeof act?.name === 'string' ? act.name.trim() : '';
        if (name && !names.includes(name)) names.push(name);
      }
      this._emit('run:awardRequested', { score: bank.points, reason: 'stunt_bank', wave: run.wave, bankActs: names });
    }
    this._payStipend();
  },
  _payStipend() {
    const r = this._ensure(); const run = liveRun(this.state);
    if (!run) return;
    const entitled = Math.min(Math.floor(.02 * r.roundStyle), Math.floor(.20 * r.baseCash));
    const delta = Math.max(0, entitled - r.stipendPaid);
    if (delta) { r.stipendPaid += delta; this._emit('run:awardRequested', { credits: delta, reason: 'style_stipend', wave: run.wave }); }
  },
  // The twist ledger and the clear purse answer the same event in either listener order.
  _payTrick() {
    const trick = this._trick;
    if (!trick?.earned || !trick.bonus) return;
    this._trick = null;
    this._emit('run:awardRequested', { wave: this._planWave, reason: 'swarm:flourish',
      credits: trick.bonus, causePhrase: trick.rule.line });
  },
  _onWaveCleared(payload) {
    const run = liveRun(this.state); if (!run) return;
    if (payload?.runToken != null && payload.runToken !== run.retireToken) return;
    const r = this._ensure(); const wave = payload?.wave ?? run.wave;
    const planned = wave === this._planWave;
    const swarmClearPays = isSwarmRuleset(run.ruleset) && run.telemetry?.circuit == null;
    if (swarmClearPays && (!planned || run.phase !== 'active' || wave !== run.wave || payload?.runWave !== wave)) return;
    if (r.clearedWaves[wave]) return;
    r.clearedWaves[wave] = true;
    if (this.state.stunts?.combo) resetRound(this.state.stunts.combo, this.state.tick);
    this._syncBanks(); this.sweepChips('round_clear');
    // The XP purse belongs to exactly the planned wave — a cleared receipt for a wave we
    // hold no live plan for still scores but invents no XP (CRU-014).
    const baseXp = planned ? (this._plan?.rewards?.xp || 0) : 0;
    // Every Swarm run outside the Circuit earns Scrap for clearing a round (04_SWARM §5). A clocked
    // round ends whether anything died or not, so it pays by the ships the pilot sank of those due. So does a
    // Foundry stage that ends with the pilot through its door, experience and all.
    const flownThrough = payload?.completionKind === 'fly_through';
    const clocked = payload?.completionKind === 'duration' || flownThrough;
    let baseCredits = swarmClearPays && (clocked || payload.completionKind === 'cohort') && payload.starved === false && payload.admitted > 0
      ? Math.round(SWARM_CLEAR_SCRAP_PER_DEPTH * swarmDepth(run) * this._creditScale(run)) : 0;
    const due = clocked ? this._ships + (this._purse?.wave === wave ? this._purse.extra : 0) : 0;
    const sunk = Math.min(1, (r.waveCreditedKills || 0) / Math.max(1, due));
    if (clocked && baseCredits) baseCredits = Math.round(baseCredits * sunk);
    if (this._trick && baseCredits) {
      this._trick.bonus = Math.round(baseCredits / 10);
      this._payTrick();
    }
    let xp = baseXp;
    let credits = baseCredits;
    if (isSwarmRuleset(run.ruleset)) {
      // Scale clear XP and Scrap by credited kills. The first hand's XP floor applies below.
      const objectiveClear = payload && (payload.completionKind === 'defend' || payload.completionKind === 'escort'
        || payload.completionKind === 'nodes' || payload.completionKind === 'hold'
        || payload.completionKind === 'collect' || payload.completionKind === 'reach')
        && Number(payload.found) > 0;
      if (!objectiveClear) {
        const totalKills = Math.max(r.waveTotalKills || 0, (Number(payload?.killed) || 0) - (r.waveSelfKills || 0));
        const creditedKills = Math.min(totalKills, r.waveCreditedKills || 0);
        const creditShare = flownThrough ? sunk : totalKills > 0 ? creditedKills / totalKills : 0;
        xp = Math.round(baseXp * creditShare);
        // A pack that ran when its champion fell was not killed by anyone else, so it costs no Scrap.
        const fought = Math.max(creditedKills, r.waveTotalKills || 0, totalKills - (Number(payload?.left) || 0));
        if (!clocked) credits = fought > 0 ? Math.round(baseCredits * creditedKills / fought) : 0;
      }
      if (planned && wave === 1) xp = Math.max(xp, ROUND1_CLEAR_FLOOR_XP);
      if (xp <= 0 && credits <= 0) return;
    }
    this._emit('run:awardRequested', { xp, reason: 'wave_cleared', wave, ...(credits > 0 ? { credits } : {}) });
  },
  _onDeath() {
    if (!liveRun(this.state)) return;
    if (this.state.stunts?.combo) settleCrash(this.state.stunts.combo, { tick: this.state.tick, playerDeath: true });
    this._syncBanks();
  },
  _onTransitioned(payload) {
    const phase = payload?.phase ?? payload?.nextPhase;
    if (phase === 'victory') return this._closeRound();
    if (phase === 'active' && this.state.stunts?.combo) resetRound(this.state.stunts.combo, this.state.tick, { begin: true });
    if (phase === 'draft' || phase === 'refit') {
      if (this.state.stunts?.combo) bankActive(this.state.stunts.combo, { tick: this.state.tick, reason: 'shop' });
      this._syncBanks();
    }
    if (payload?.previousPhase === 'cleanup') this.sweepChips('cleanup');
  },
  _onStuntTrick() { this._syncBanks(); },
  _entity(id) { return this.state?.entities?.get?.(id) || null; },
  _emit(event, payload) { this.bus?.emit?.(event, payload); },
};
