import { hash32, mulberry32 } from '../core/rng.js';
import { isRunSealed } from '../core/runSeal.js';
import { runLifetime } from '../core/runLifetime.js';

export const PLAYER_FIRST_HIT_TRUTH_FIELD = 'playerFirstHitTruth';

// Combat must only reserve a bounty for victims the shard listener handles.
export function isShardVictimType(type) {
  return type === 'ship' || type === 'drone';
}

const PLAYER_FIRST_HIT_TRUTH_VERSION = 1;

function normalizedRunSeed(seed) {
  return (Number(seed) >>> 0) || 1;
}

function durableIdentityValue(entity) {
  const data = entity && entity.data || {};
  if (data.worldRecordId != null) return `worldRecord:${String(data.worldRecordId)}`;
  if (data.identityKey != null) return `identity:${String(data.identityKey)}`;
  if (data.stableId != null) return `stable:${String(data.stableId)}`;
  if (data.spawnKey != null) return `spawn:${String(data.spawnKey)}`;
  return null;
}

/** Stable across a durable victim's live entity-id remaps; local-only actors fall back to live id. */
export function stableRewardVictimIdentity(entity) {
  const durable = durableIdentityValue(entity);
  // Durable ids are already globally namespaced and remain authoritative even if world-record
  // rematerialization normalizes a live subtype (for example, a durable drone shell) to `ship`.
  if (durable != null) return `durable:${durable}`;
  return `${entity && entity.type || 'unknown'}:entity:${String(entity && entity.id)}`;
}

/** Stateless reward stream: current run seed + durable victim identity + one named reward domain. */
export function createVictimRewardRng(seed, victim, salt) {
  return mulberry32(hash32(
    normalizedRunSeed(seed),
    String(salt || 'reward'),
    stableRewardVictimIdentity(victim),
  ));
}

/**
 * A share of a point as whole points. Each row brings its own rounding (`turn`, spread evenly over its pack), so
 * a pack's total comes out right with no running remainder that a save would have to carry.
 */
export function wholeShare(amount, turn = 0.5) {
  return Math.sign(amount) * Math.floor(Math.abs(amount) + turn);
}

// A light row has no dead hull to claim. Each reward owner can use the real
// battle receipt once, during its synchronous delivery to the issuing world.
const liveLightKills = new WeakMap();

export function lightKillWallet(state) {
  if (state.run?.kind === 'survival') return 'run';
  return isRunSealed(state) || state.physicsVenueSession ? 'sealed' : 'campaign';
}

export function openLightKillReceipt(battle, receipt) {
  const { state, _epoch: epoch } = battle;
  liveLightKills.set(receipt, { state, world: state.world, run: state.run, battle, epoch, paid: new Set() });
  return () => liveLightKills.delete(receipt);
}

export function claimLightKills(state, receipt, owner) {
  // The round sheet observes the same live batch once, independently of pay.
  const wallet = owner === 'survival' || owner === 'swarmRound' ? 'run' : 'campaign';
  if (!receipt?.rows?.length || lightKillWallet(state) !== wallet) return false;
  // Battle is the only issuer. Repackaged rows carry no claim, with or
  // without a copy of the wallet stamp.
  const live = liveLightKills.get(receipt);
  if (!live || receipt.rewardWallet !== wallet || state !== live.state || state.world !== live.world
      || live.battle._epoch !== live.epoch || live.paid.has(owner)) return false;
  if (state.run !== live.run) {
    // Paying a real batch can replace the envelope before the sheet sees
    // it. Only that observer can follow the award into the same live run.
    if (owner !== 'swarmRound' || !live.paid.has('survival')) return false;
    const lifetime = runLifetime(live.run);
    if (!lifetime || lifetime !== runLifetime(state.run)) return false;
  }
  live.paid.add(owner);
  return true;
}

/**
 * A Survival body pays into the RUN wallet, never the campaign one (PQ-133 ruling 2, CRU-014/015).
 *
 * The marker rides on the victim, written by the wave materializer, so this answers "did this kill
 * belong to a run?" instead of the much broader "is a run live?" — ambient traffic and anything the
 * player brought with them still settle through the ordinary campaign reward path.
 */
export function runOwnsReward(entity) {
  const data = entity && entity.data || {};
  return data.runCohort === 'survival';
}

// Wrecks, loose shards, charge cells and other physical props keep their run stamp
// for cleanup and Massline. Breaking them cannot mint another combat kill.
export function isRunCombatant(entity) {
  return isShardVictimType(entity?.type) && runOwnsReward(entity);
}

/** A run body whose kill earns something. The late ships of a staged Foundry door stage earn nothing at all. */
export function isPayingRunCombatant(entity) {
  return isRunCombatant(entity) && entity.data.paysNothing !== true;
}

/**
 * One authoritative death per body (INF-034). Reward consumers each listen to terminal
 * death events, and one physical kill can reach them as several observations — the damage
 * router's `entity:killed`, a later sweep or second routing for the same hull. The first
 * observation claims the body for payment; later ones for the SAME body object are
 * duplicates and pay nothing. A new body life under a reused entity id is a different
 * object, so it stays independently eligible. Bounded: the oldest claim falls off past
 * the limit, so a ledger never grows with a run.
 */
export function createRewardDeathLedger(limit = 512) {
  const cap = Number.isInteger(limit) && limit > 0 ? limit : 512;
  const claimed = new Map();
  const ledgerKey = (entity) => `${typeof entity.id}:${String(entity.id)}`;
  return {
    /**
     * Claim this death for payment. True on the first observation of a body, false when
     * the same body already paid. Bodies without an entity or id cannot be keyed and are
     * never claimed here — callers keep their existing no-victim behavior for those.
     */
    claim(entity) {
      if (!entity || entity.id == null) return false;
      const key = ledgerKey(entity);
      if (claimed.get(key) === entity) return false;
      claimed.set(key, entity);
      if (claimed.size > cap) {
        const oldest = claimed.keys().next();
        if (!oldest.done) claimed.delete(oldest.value);
      }
      return true;
    },
    clear() { claimed.clear(); },
    get size() { return claimed.size; },
  };
}

/** One mission marker is sufficient to reserve every generic kill-reward path for missions. */
export function missionOwnsReward(entity) {
  const data = entity && entity.data || {};
  const flags = entity && entity.flags || {};
  return data.missionId != null
    || data.missionTag != null
    || data.missionPinned === true
    || flags.missionPinned === true;
}

/**
 * Identity for the sole local player within a run. The run seed survives Continue while separating
 * New Game, and the live id separates an explicitly replaced player inside one still-live run.
 */
export function currentPlayerRewardIdentity(state, player) {
  if (!state || !player || player.id == null) return null;
  return `run:${normalizedRunSeed(state.meta && state.meta.seed)}:player:${String(player.id)}`;
}

/**
 * A kill the law clears is a kill that pays, and the other way round. Both sides ask here. A lawful
 * hull is never a prize, even while it is hunting the pilot.
 */
export function isLawfulPrize(targetHostileToPlayer, factionLawful) {
  return targetHostileToPlayer === true && factionLawful !== true;
}

// Shots already in the air when a crew yields are still part of the fight.
const YIELD_GRACE_S = 1.5;

/**
 * Read a durable first-hit receipt only when it belongs to the current player identity. A receipt
 * from before the target surrendered is void once `now` is past the grace.
 */
export function readPlayerFirstHitTruth(target, playerIdentity, now = Infinity) {
  if (!playerIdentity) return null;
  const ai = target && target.data && target.data.ai;
  const record = ai && typeof ai === 'object' && !Array.isArray(ai)
    ? ai[PLAYER_FIRST_HIT_TRUTH_FIELD]
    : null;
  if (!record || typeof record !== 'object' || Array.isArray(record)) return null;
  if (record.version !== PLAYER_FIRST_HIT_TRUTH_VERSION) return null;
  if (record.playerIdentity !== playerIdentity) return null;
  if (typeof record.factionLawful !== 'boolean'
    || typeof record.targetHostileToPlayer !== 'boolean') return null;
  if (Number.isFinite(ai.yieldedAt) && record.yieldedAt !== ai.yieldedAt
    && now - ai.yieldedAt > YIELD_GRACE_S) return null;
  return record;
}

/**
 * Persist on existing AI data so world-record capture/serialize/rematerialize carries the receipt.
 * Non-AI targets return false and let the damage router use its object-lifetime WeakMap fallback.
 */
export function writePlayerFirstHitTruth(target, playerIdentity, factionLawful, targetHostileToPlayer) {
  const ai = target && target.data && target.data.ai;
  if (!playerIdentity || !ai || typeof ai !== 'object' || Array.isArray(ai)) return null;
  const record = {
    version: PLAYER_FIRST_HIT_TRUTH_VERSION,
    playerIdentity,
    factionLawful: !!factionLawful,
    targetHostileToPlayer: !!targetHostileToPlayer,
    ...(Number.isFinite(ai.yieldedAt) ? { yieldedAt: ai.yieldedAt } : {}),
  };
  ai[PLAYER_FIRST_HIT_TRUTH_FIELD] = record;
  return record;
}
