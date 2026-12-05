// Read-only Book 2/4 route classification shared by missions and presentation guidance.
import { STORY_BRANCH_INTROS, STORY_BRANCH_INTRO_TAG } from '../data/missions.js';

const BRANCH_INTRO_BY_FACTION = new Map(STORY_BRANCH_INTROS.map((intro) => [intro.factionId, intro]));

export function storyBranchIntroForOffer(offer) {
  if (!offer || !offer.factionId) return null;
  const intro = BRANCH_INTRO_BY_FACTION.get(offer.factionId);
  if (!intro) return null;
  if (offer.storyBranch && offer.storyBranch !== intro.branch) return null;
  return intro;
}

export function isStoryBranchIntroOffer(offer, state) {
  const intro = storyBranchIntroForOffer(offer);
  return !!(intro && state && state.story && state.story.beatIndex === 4
    && (offer.storyTag === STORY_BRANCH_INTRO_TAG || offer.storyTag === 4));
}

export function campaign47aEmbodiedEvidence(state) {
  const story = state && state.story;
  const flags = (story && story.flags) || {};
  if (flags.embodied_route || flags.pick_a_side_pending
    || flags.empire_seed_pending_id != null || flags.empire_seed_asset_id != null
    || flags.empire_seed_complete || flags.deep_reach_asset_lost
    || flags.deep_reach_operation_complete || flags.deep_reach_variant) return true;
  const steps = story && story.campaign47a && story.campaign47a.stepProgress;
  if (steps && typeof steps === 'object') {
    for (const key of ['1', '2', '3']) {
      const bucket = steps[key];
      if (bucket && Array.isArray(bucket.completed) && bucket.completed.length) return true;
    }
  }
  return false;
}

export function campaign47aRegisterResolved(state) {
  const steps = state && state.story && state.story.campaign47a && state.story.campaign47a.stepProgress;
  const bucket = steps && typeof steps === 'object' ? steps['2'] : null;
  return !!(bucket && Array.isArray(bucket.completed) && bucket.completed.includes('elroy'));
}

export function campaign47aRouteKind(state) {
  const flags = (state && state.story && state.story.flags) || {};
  if (flags.elroy_outcome_legacy) return 'legacy';
  if (flags.elroy_outcome) return campaign47aRegisterResolved(state) ? 'live' : 'pinned';
  return campaign47aEmbodiedEvidence(state) ? 'live' : 'legacy';
}
