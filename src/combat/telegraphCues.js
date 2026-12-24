// Shared cue identity and timing for the flight HUD and death telemetry.
import { specialistPlanByDoctrine } from '../ai/specialistPlans.js';

/** Leftover doctrine / mine / snare kinds the halo may paint. One cue, then it expires. */
export const LEFTOVER_TELEGRAPH_KINDS = Object.freeze([
  'engine_flare',
  'weapon_charge',
  'attach_spool',
  'wake_mines',
  'detonator_fuse',
  'field_spool',
  'pd_curtain',
  'sensor_ghost',
  'broadside_charge',
  'swarmer_vent',
  'broadside_desperation',
  'shield_lance',
  'pirate_stalk',
  'scan_sweep',
  'return_fire_warning',
  'pd_curtain_closing',
  'warden_screen_closing',
  'furnace_preheat',
  'mothlight_iris',
]);

// CW-TELLS: the halo's cue clock reads the same 0.6 s tell floor as the doctrine beat
// (DOCTRINE_TELEGRAPH_TICKS in src/ai/combatDoctrine.js — pq-161-01 pins the two equal, so
// the painted ring never expires before the telegraph it answers).
export const TELEGRAPH_CUE_TICKS = 36;
// CW-TELLS: the pairing window's MAX tracks the tell floor (a volley now lands up to the
// 0.6 s cue + its fire window after the announcement); the MIN stays the anti-coincidence
// floor — a death mid-cue (a mine that arms in 0.5 s) is still genuinely preceded.
export const TELEGRAPH_PAIR_MIN_TICKS = 30;
export const TELEGRAPH_PAIR_MAX_TICKS = 66;

// Continuous hazards (mines, snares, a lit fuse) stay lit from announcement to resolution
// instead of pulsing once. Their event rows may declare durationTicks so death correlation
// can tell "still lit" from a stale row no one can see anymore. The detonator's fuse announces
// its whole armed window (cue + commit), so a dart that kills anywhere inside its own declared
// run pairs instead of falling outside the one-shot window.
export const CONTINUOUS_TELEGRAPH_KINDS = new Set(['wake_mines', 'attach_spool', 'detonator_fuse']);

const TELEGRAPH_KIND_SET = new Set(LEFTOVER_TELEGRAPH_KINDS);
const COMPAT_ATTACK_KINDS = new Set(['attackRun', 'alphaStrike']);

export function leftoverTelegraphKind(payload) {
  if (!payload) return null;
  const raw = String(payload.kind || payload.cue || '');
  if (TELEGRAPH_KIND_SET.has(raw)) return raw;
  if (raw === 'mine') return 'wake_mines';
  if (raw === 'transverse_snare') return 'attach_spool';
  if (COMPAT_ATTACK_KINDS.has(raw)) return 'engine_flare';
  const doctrineId = String(payload.doctrineId || '');
  if (doctrineId === 'interceptor_flyby' || doctrineId === 'brawler_commit' || doctrineId === 'escort_screen'
      || doctrineId === 'pack_pursuit' || doctrineId === 'swarm_pack') {
    return 'engine_flare';
  }
  if (doctrineId === 'capital_broadside' || doctrineId === 'capital_broadside_tollman'
      || doctrineId === 'capital_broadside_ala') {
    return 'broadside_charge';
  }
  if (doctrineId === 'tether_control_raider') return 'attach_spool';
  if (doctrineId === 'field_anchor_controller') return 'field_spool';
  if (doctrineId === 'ranged_disengager' || doctrineId === 'shield_breaker') return 'weapon_charge';
  if (doctrineId === 'ranged_stalker') return 'sensor_ghost';
  if (doctrineId === 'mine_layer_wake') return 'wake_mines';
  if (doctrineId === 'detonator_run') return 'detonator_fuse';
  // A specialist omitted from the hand list still publishes a telegraph on its plan.
  // Read that kind. Do not invent a glyph, and do not key the mark off the hull name.
  const plan = specialistPlanByDoctrine(doctrineId);
  if (plan && TELEGRAPH_KIND_SET.has(plan.telegraphKind)) return plan.telegraphKind;
  return null;
}

function telegraphIdsOf(payload) {
  if (!payload) return [];
  const ids = [];
  if (payload.entityId != null) ids.push(payload.entityId);
  if (payload.mineId != null) ids.push(payload.mineId);
  if (payload.actorId != null) ids.push(payload.actorId);
  if (payload.sourceId != null) ids.push(payload.sourceId);
  if (payload.ownerId != null) ids.push(payload.ownerId);
  return ids;
}

/**
 * Pair a leftover player death with a leftover ai:telegraph 30–60 ticks earlier
 * whose entityId / mineId matches the killer. Same-breath inject does not pair.
 * Continuous hazards (wake_mines / attach_spool) may declare durationTicks: they pair when the
 * announcement led the death by ≥ minLead and the cue was still lit inside the final
 * maxLead window — a mine telegraphed 2 s ahead counts, a stale unlit placement does not.
 */
export function pairLeftoverDeathTelegraph(death, telegraphs, opts = {}) {
  if (!death || !Array.isArray(telegraphs) || telegraphs.length === 0) return null;
  const minLead = Number.isFinite(opts.minLeadTicks) ? opts.minLeadTicks : TELEGRAPH_PAIR_MIN_TICKS;
  const maxLead = Number.isFinite(opts.maxLeadTicks) ? opts.maxLeadTicks : TELEGRAPH_PAIR_MAX_TICKS;
  const deathTick = Number.isInteger(death.tick) ? death.tick : (death.tick | 0);
  const killerId = death.killerId != null ? death.killerId
    : (death.attackerId != null ? death.attackerId : null);
  const mineId = death.mineId != null ? death.mineId
    : (death.origin && death.origin.kind === 'mine' ? death.origin.id : null);
  if (killerId == null && mineId == null) return null;

  let best = null;
  for (let i = 0; i < telegraphs.length; i++) {
    const tg = telegraphs[i];
    if (!tg) continue;
    const tgTick = Number.isInteger(tg.tick) ? tg.tick : (Number.isFinite(tg.tick) ? (tg.tick | 0) : NaN);
    if (!Number.isInteger(tgTick)) continue;
    const kind = leftoverTelegraphKind(tg);
    const lead = deathTick - tgTick;
    if (CONTINUOUS_TELEGRAPH_KINDS.has(kind)) {
      const duration = Number(tg.durationTicks);
      const liveUntil = Number.isFinite(duration) && duration > 0 ? tgTick + duration : tgTick;
      if (lead < minLead || tgTick > deathTick) continue;
      if (liveUntil < deathTick - maxLead) continue;
    } else if (lead < minLead || lead > maxLead) {
      continue;
    }
    const ids = telegraphIdsOf(tg);
    const matched = (killerId != null && ids.includes(killerId))
      || (mineId != null && ids.includes(mineId));
    if (!matched) continue;
    if (!best || tgTick > best.tick) {
      best = {
        kind,
        tick: tgTick,
        leadTicks: lead,
        entityId: tg.entityId != null ? tg.entityId : null,
        mineId: tg.mineId != null ? tg.mineId : null,
      };
    }
  }
  return best;
}
