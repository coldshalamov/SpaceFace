// Switchboard for the Lane 2 (SIM CORE) hot-path package.
//
// Why a switchboard instead of just shipping the change: the owner's laptop is shared with other
// agents, so two probe runs minutes apart are not a matched comparison. Every optimisation this
// campaign lands can be turned off at boot through `globalThis.__SF_SIM_CORE_FLAGS__`, which lets
// ONE probe process boot the legacy shape, measure it, dispose, boot the optimised shape and
// measure again — same machine state, same scene, seconds apart.
//
// Defaults are the shipped behaviour, and each flag below states its own default: not every flag
// is ON (`telemetryDemand` is deliberately OFF until every shipped reader opts in). A flag is only
// read at a branch the step already takes (a boolean per body at most), never in a way that changes
// results. The flags exist for measurement and for a fail-open retreat if a platform misbehaves;
// they are not a feature system and nothing in the game sets them.

const DEFAULTS = Object.freeze({
  /**
   * Per-body physics telemetry only for bodies a gameplay owner inspects.
   * DEFAULT OFF: several shipped readers (the rig workshop's new-keel admission, the buoy
   * service, the SG-02/SG-06 checks) still read the receipt without opting in, so demand
   * publication silently removed a player feature. The flag stays implemented for a later
   * pull-based migration; every reader must call requestPhysicsTelemetry first before it can
   * default on. Three owners opt in today (Crucible shutters, Kilnback completion, rig seed).
   */
  telemetryDemand: false,
  /**
   * A due economy pass advances by a fixed quantum per fixed tick instead of one 130 ms step.
   * DEFAULT ON: the per-fixed-tick drain (`drainTick`), serialized pass cursor and 2100-tick/60 s
   * cadence tests are green, and mid-pass save/reload reproduces uninterrupted runs byte-equal.
   * Override with `SF_SIM_CORE='{"economySlicing":false}'` for matched A/B comparisons.
   */
  economySlicing: true,
  /** The quantized per-body SG-02 snapshot is built lazily at a checkpoint, not every tick. */
  lazySg02Snapshot: true,
  /**
   * Let resting rocks, wrecks, payloads, debris and pickups sleep in Rapier.
   * DEFAULT OFF (SIM-WASTE-1, 2026-11-30): the Lantern Ward route and the focused sleep tests pass
   * with the flag on, and the wake paths were hardened (a minted body with authored spin stays
   * awake for its first solve; a sleeping body's mirrored velocity is zeroed so a save no longer
   * wakes it with pre-sleep motion). It still cannot ship: `check:sim` reload-at 600 diverges at
   * tick 706 because Rapier's island/solver state is not part of the save, so a restored run
   * re-mints the two asleep bodies and drifts from the uninterrupted one. The 47-A golden is the
   * determinism contract; sleep needs saved solver/island state before it can be enabled. Off
   * keeps the always-awake island.
   */
  s0BodySleep: false,
  /**
   * Broken rock is debris with a budget (FREEZE lane, 2026-11-23): a rock too small to split
   * into throwable pieces crumbles to grit, and past ROCK_FRAGMENT_BUDGET live fragments the
   * oldest ones out of the player's sight crumble away. DEFAULT ON. Off restores unbounded
   * fragments (every break makes four pieces that live 90 s and can break again), which filled
   * a Swarm arena from 22 to 83 rocks by round 5.
   */
  fragmentBudget: true,
  /**
   * Resting contacts report once per consequence window (FREEZE lane, 2026-11-23): a non-player
   * pair closing under 5 WU/s that already reported in the last 12 steps is folded away before
   * the bus. DEFAULT ON. Off restores one receipt per pair per step.
   */
  impactCoalesce: true,
  /**
   * Entities are fast V8 objects (sim performance, 2026-11-23): makeEntity re-parents its default
   * literal instead of copying 45 fields onto an empty shell, which had put every entity in
   * dictionary mode (each property read a hash probe, in every system). DEFAULT ON. Same keys,
   * order, values and prototype; off restores the legacy construction for matched A/B runs.
   */
  fastEntityShape: true,
  /**
   * Leaner physics bookkeeping around the Rapier solve (sim performance, 2026-11-23): native body
   * records share one hidden class, and per-step work that cannot change the step's result is
   * skipped. DEFAULT ON. Result-identical (check:sim and the bench hash hold); off restores the
   * legacy path for matched A/B runs.
   */
  physicsBookkeeping: true,
  /**
   * Fewer per-body property reads in the physics owner's entity sync and fixed step (sim
   * performance, 2026-11-23, pass 2). Entity, data and body objects span dozens of hidden classes,
   * so every read of one is a megamorphic lookup; pure predicates now test their cheapest decisive
   * input first and the step reads a field it needs several times once per body. DEFAULT ON.
   * Result-identical (check:sim and the bench hash hold); off restores the legacy read order.
   */
  physicsLeanStep: true,
  /**
   * The force-field pass writes each body's impulse through one lean continuous-delivery call
   * (fields lane, 2026-11-23): same admission, player budget and queued command record as the
   * generic membrane, without its three evidence copies and result objects per body per step.
   * DEFAULT ON. Result-identical; off restores the generic delivery for matched A/B runs.
   */
  fieldLeanDelivery: true,
  /**
   * Live entities stay fast V8 objects through a fight (sim performance, 2026-11-23). Two things
   * were putting the bodies the physics reads into dictionary mode, where every property read is a
   * hash probe: bouncing and piercing rounds replaced `alive` with a per-body accessor, and the
   * shared entity map was deprecated by the fan of fields added after construction (stations all
   * migrated on the first read of a round). `alive` stays a data field — a pending continuation
   * swallows one death write at the physics retire — and every entity is born with the fields the
   * fight adds later, in one order, so those writes are stores. DEFAULT ON. Same values; off
   * restores the accessor and the legacy field-at-a-time shape for a matched A/B run.
   */
  fastLiveEntities: true,
  /**
   * The Swarm classify stride also covers static set pieces (Foundry hall, 2026-11-30): a level
   * of fixed `_noMesh` station solids is always physics-resident (`entityNeedsPhysics` is true for
   * every station), so a dormant set piece's tier cannot change its physics lane. The three-tick
   * reuse now counts only S3 bodies whose tier CAN move them (rocks, pods, wrecks…), instead of
   * suspending the stride for the whole round the moment one wall piece falls beyond the disc.
   * DEFAULT ON: the bank plates hold their physics and presentation is drawn by the Foundry set.
   * Off restores `counts.s3 === 0` for a matched A/B.
   */
  swarmClassifyStride: true,
  /**
   * Fixed `_noMesh` station solids carry no per-entity vital receiver (Foundry hall, 2026-11-30):
   * the level is drawn by one instanced set and never shows a hull bar, shield or throttle lamp,
   * and its fixed bodies never move or take vitals damage. Skipping them keeps ~200 unchanged rows
   * out of the per-tick vitals diff. DEFAULT ON. Off restores their rows for a matched A/B.
   */
  setPieceVitals: true,
  /**
   * The flying-rock classify retain also covers fixed `_noMesh` station solids (Foundry hall,
   * 2026-11-30): their stamp is republished from the proven pose/pin/tier answer instead of
   * re-running resolvePins + classifyActivity + applyStamp for every wall piece. DEFAULT ON.
   * Off restores the full per-piece path for a matched A/B.
   */
  setPieceClassifyRetain: true,
  /**
   * Projectile-sweep hull padding is maintained incrementally (physics lane, 2026-11-30): the
   * pad is a max over the collider roster, so membership churn (a spawn or death every few
   * ticks in a busy round) only admits the new object; a proxy/body-revision bump on an
   * existing hull still re-reads the whole roster through spatialStaticVersion. DEFAULT ON.
   * Off restores the full roster read on every membership move for a matched A/B.
   */
  projectilePadIncremental: true,
  /**
   * Combat trace events are recorded as canonical objects but not JSON-encoded and hashed on
   * append (SIM-WASTE-1, 2026-11-30). Gameplay reads the event ring; the cumulative digest is a
   * diagnostics/golden value. DEFAULT OFF: `readCombatTrace` derives a digest over the retained
   * ring on demand, and the differential tests set this flag to keep pinning the exact
   * cumulative vectors. Off removes one canonical JSON encode + FNV pass per event on the busy
   * path. Turn it on for golden/diagnostic runs.
   */
  combatTraceDigest: false,
  /**
   * A fixed body's collision-proxy cache is validated by `body.revision` plus the handful of data
   * fields authors rewrite in place (SIM-WASTE-1, 2026-11-30). The full 33-slot fingerprint still
   * guards dynamic hulls and every epoch's first static resolve that changed; a placed station,
   * gate or landmark no longer re-reads its whole data shell every step. DEFAULT ON. Off restores
   * the full fingerprint for a matched A/B.
   */
  collisionProxyRevisionFast: true,
  /**
   * Fixed dormant bodies do not suspend the Swarm classify stride (SIM-WASTE-1, 2026-11-30): a
   * body with no dynamic physics body (a Foundry wall piece, a gate, a landmark) cannot change its
   * own tier inside the two-step reuse. Dynamic S3 bodies still block reuse even at rest: a pod,
   * rock or wreck can be tethered, hit or thrown between passes and must be physics-admitted that
   * tick (measured: excluding at-rest payloads let tethered pods miss their physics admission and
   * 16 payloads vanished from the round). DEFAULT ON. Off restores station/projectile only.
   */
  swarmClassifyInertStride: true,
  /**
   * FLOOR-GRAVITY-1: the Foundry's floor law (src/data/arenaFloorLaw.js) — loose bodies fall to
   * a real floor collider with real rigid-body physics; ships hover. The law ships ON only when
   * every item of the packet's no-jank bar holds, measured (see the packet's receipt); until then
   * DEFAULT OFF and the Foundry runs zero-g exactly as before. Space arenas never have a law, so
   * this switch cannot change them.
   */
  floorGravity: false,
  /**
   * LEAN-SIM (2026-12-04): the simulation's gameplay-changing performance steps. DEFAULT OFF, so
   * the shipped path stays byte-identical; `SF_SIM_LEAN=1` in the environment turns it on unless
   * the active override source names `simLean` itself. Under it the tactical stack decides at
   * 10 Hz per hull (slot id % 6) with steering every step, hulls beyond 1200 WU of the pilot
   * decide at 5 Hz, and the call-paced thinkers (encounter director, squad commander, enemy mind)
   * keep their 20 Hz pace so the fight's tempo is unchanged. The lead flips it and re-records the
   * replays.
   */
  simLean: false,
});

let overrides = null;

function readOverrides() {
  if (overrides) return overrides;
  overrides = withLeanEnv(readOverrideSource());
  return overrides;
}

// SF_SIM_LEAN=1 switches simLean on for a headless run (behaviour-lock, the sim CLI) without
// writing an override set. An override source that names simLean (the bench --ab arms, an
// SF_SIM_CORE JSON) wins. The merge is a copy: the source object is never written.
function withLeanEnv(source) {
  const proc = typeof process !== 'undefined' ? process : null;
  const lean = proc && proc.env ? proc.env.SF_SIM_LEAN : null;
  if (lean !== '1' || typeof source.simLean === 'boolean') return source;
  const merged = Object.assign(Object.create(null), source);
  merged.simLean = true;
  return merged;
}

function readOverrideSource() {
  const raw = typeof globalThis !== 'undefined' ? globalThis.__SF_SIM_CORE_FLAGS__ : null;
  if (raw && typeof raw === 'object') return raw;
  // Headless harnesses (probes, sim CLI, lab) switch a flag through the environment so one build
  // can run the legacy shape for a matched comparison: SF_SIM_CORE='{"economySlicing":false}'.
  const proc = typeof process !== 'undefined' ? process : null;
  const envRaw = proc && proc.env ? proc.env.SF_SIM_CORE : null;
  if (typeof envRaw === 'string' && envRaw.trim().startsWith('{')) {
    try {
      const parsed = JSON.parse(envRaw);
      if (parsed && typeof parsed === 'object') return parsed;
    } catch (_) { /* fall through to defaults */ }
  }
  return Object.create(null);
}

/** Reset the memoised override read (a probe swaps the global between boots). */
export function resetSimCoreFlags() {
  overrides = null;
}

export function simCoreFlag(name) {
  const o = readOverrides();
  const v = o[name];
  if (typeof v === 'boolean') return v;
  return DEFAULTS[name] !== false;
}

/** LEAN-SIM switch (default off): see DEFAULTS.simLean. */
export function simLean() {
  return simCoreFlag('simLean');
}

export function simCoreFlagDefaults() {
  return { ...DEFAULTS };
}

/** Apply a flag set for the current boot context (probe/test use only). */
export function setSimCoreFlags(flags) {
  if (typeof globalThis === 'undefined') return;
  globalThis.__SF_SIM_CORE_FLAGS__ = flags && typeof flags === 'object' ? { ...flags } : {};
  overrides = null;
}
