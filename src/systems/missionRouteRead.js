// Shared by contract prompts and the mission writer. Reads durable evidence from both save routes.
import { STORY_BRANCH_INTROS, STORY_BRANCH_INTRO_TAG } from '../data/missions.js';

/**
 * INF-067: is an ordinary bounty contract void because its mark is gone? True when the killed
 * entity is a tagged target, the objective is still unmet, and every tagged target is dead or
 * gone (the just-killed id counts as gone unconditionally — the event IS its death). Authored
 * (storyTag) bounties own their own failure branches and never void here. Pure over the
 * instance plus a liveness predicate, so tests pin it without the system.
 */
export function bountyTargetLost(m, killedId, isGone) {
  if (!m || m.status !== 'active' || m.type !== 'bounty_hunt') return false;
  if (m.storyTag) return false;
  const ids = Array.isArray(m.targetEntityIds) ? m.targetEntityIds : [];
  if (!ids.includes(killedId)) return false;
  const target = Math.max(1, m.objectiveTarget || 1);
  if ((m.objectiveProgress || 0) >= target) return false;
  const gone = typeof isGone === 'function' ? isGone : () => true;
  return ids.every((id) => id === killedId || gone(id));
}

export const BRANCH_INTRO_BY_FACTION = new Map(STORY_BRANCH_INTROS.map((intro) => [intro.factionId, intro]));

export function isStoryBranchIntroOffer(offer, state) {
  const intro = storyBranchIntroForOffer(offer);
  return !!(
    intro &&
    state && state.story && state.story.beatIndex === 4 &&
    (offer.storyTag === STORY_BRANCH_INTRO_TAG || offer.storyTag === 4)
  );
}

export function storyBranchIntroForOffer(offer) {
  if (!offer || !offer.factionId) return null;
  const intro = BRANCH_INTRO_BY_FACTION.get(offer.factionId);
  if (!intro) return null;
  if (offer.storyBranch && offer.storyBranch !== intro.branch) return null;
  return intro;
}

// ── 47-A route classification (PQ-032.02) ────────────────────────────────────────
// The old bounty B2 stamped elroy_outcome; the live `rescue_under_fire` pod pull does
// not. A missing outcome is therefore NOT proof of a legacy save — classify only on
// positive marks each route actually writes:
//   'legacy' — explicit elroy_outcome_legacy, or no evidence of the embodied route at
//              all (pre-embodiment Continue saves). Keeps the old net-worth/rep endgame.
//   'pinned' — an outcome token exists (old-route resolve or a hand-set save) without the
//              legacy stamp: leftover stakes still pin B4's door and B6's program.
//   'live'   — no outcome, but durable authored-route evidence (embodied_route flag or
//              sidecar beat 1–3 step records — both written only by the real contracts).
export function campaign47aEmbodiedEvidence(state) {
  const story = state && state.story;
  const flags = (story && story.flags) || {};
  if (flags.embodied_route                       // stamped when authored B1–B3 complete
    || flags.pick_a_side_pending                 // live B4 door accepted, work pending
    || flags.empire_seed_pending_id != null      // live B6 drone awaiting its program
    || flags.empire_seed_asset_id != null        // live B6 seed bound
    || flags.empire_seed_complete                // live B6 settled
    || flags.deep_reach_asset_lost               // live B7 seed recovery in flight
    || flags.deep_reach_operation_complete       // live B7 operation already done
    || flags.deep_reach_variant) {
    return true;
  }
  // The sidecar's per-beat step log is save-durable. B1–B3 steps only land through the
  // authored campaign47a contracts; a legacy bounty B2 stamps elroy_outcome_legacy before
  // it records, so the flag check in campaign47aRouteKind still wins for those saves.
  const steps = story && story.campaign47a && story.campaign47a.stepProgress;
  if (steps && typeof steps === 'object') {
    for (const key of ['1', '2', '3']) {
      const bucket = steps[key];
      if (bucket && Array.isArray(bucket.completed) && bucket.completed.length) return true;
    }
  }
  return false;
}

/** The Book 2 register contract (`campaign47a:b2:elroy`) is the one live writer of
 * `elroy_outcome` that is not a legacy stamp. It records its `elroy` step in the sidecar
 * BEFORE it stamps the token, and a legacy bounty B2 stamps `elroy_outcome_legacy` instead —
 * so a token plus a beat-2 `elroy` step record is positive proof the token came from the
 * embodied register, not from a pinned old save. */
export function campaign47aRegisterResolved(state) {
  const steps = state && state.story && state.story.campaign47a && state.story.campaign47a.stepProgress;
  const bucket = steps && typeof steps === 'object' ? steps['2'] : null;
  return !!(bucket && Array.isArray(bucket.completed) && bucket.completed.includes('elroy'));
}

export function campaign47aRouteKind(state) {
  const flags = (state && state.story && state.story.flags) || {};
  if (flags.elroy_outcome_legacy) return 'legacy';
  // The live register stamps the token too; it must not pin Pick a Side to one door —
  // Beat 4 names all three and the player chooses (see campaign47aRegisterResolved).
  if (flags.elroy_outcome) return campaign47aRegisterResolved(state) ? 'live' : 'pinned';
  return campaign47aEmbodiedEvidence(state) ? 'live' : 'legacy';
}
