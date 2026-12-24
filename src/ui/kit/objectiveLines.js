// The objective and next-step words: ONE reader of the mission record that the journal strip (concourse, Pause,
// the chart) and the Pause brief share. View-only: it reads the state and writes nothing.
import { worksNextStep } from '../../data/worksContractWords.js';
import { SECTOR_BY_ID } from '../../data/sectors.js';
import { MAP_FOCUS, mapHandoffAction } from '../mapAuthority.js';
import { localizeText } from '../../localization/sourceText.js';
import { BINDINGS } from '../bindings.js';
import { isPhoneLayout } from '../phoneLayout.js';
import { contract47aReadout, playerFacingContractTitle } from '../sim/missionRecap.js';
import { swarmCircuitClosingLine } from '../../systems/survivalAnnounce.js';
import { isSwarmGlass } from '../swarmGlass.js';
import { activeJobs, trackedJob } from '../trackedJob.js';
import { isUnassignedContract47a } from '../../missions/missionAttention.js';

function prettyId(id) {
  return String(id || '')
    .replace(/^(mission|station|sector|cmdty|ship)_/, '')
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

function missionTitle(m) {
  return playerFacingContractTitle(m);
}

function fmtTime(seconds) {
  const s = Math.max(0, Math.floor(Number(seconds) || 0));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (h > 0) return h + 'h ' + m + 'm';
  if (m > 0) return m + 'm';
  return s + 's';
}

function missionProgress(m) {
  const prog = Math.max(0, Number(m && m.objectiveProgress) || 0);
  const tgt = Math.max(1, Number(m && m.objectiveTarget) || 1);
  return Math.min(100, Math.round((prog / tgt) * 100)) + '% complete';
}

function deadlineText(state, mission) {
  const deadline = Number(mission && mission.deadline_s);
  const now = Number(state && state.simTime) || 0;
  if (!Number.isFinite(deadline) || deadline <= now) return '';
  return ' · ' + fmtTime(deadline - now) + ' left';
}

function missionDestination(m) {
  return (m && (m.destName || m.destStationName || m.stationName)) ||
    prettyId(m && (m.destStationId || m.destSectorId || m.dest)) || 'the objective';
}

function missionCommodity(m) {
  const id = m && m.params && m.params.cmdtyId;
  return id ? prettyId(id) : 'cargo';
}

function missionNextStep(m) {
  const dest = missionDestination(m);
  if (contract47aReadout(m)) return m.params.sampleRecovered === true
    ? 'Next: take the 47-A sample to Helios Station.'
    : 'Next: fetch the 47-A sample from the marked rock in Helios Prime.';
  switch (m && m.type) {
    case 'cargo_delivery':
    case 'passenger_transport':
    case 'escort':
    case 'smuggling_run':
    case 'salvage_retrieval':
      return 'Next: follow tracked nav to ' + dest + ', then dock.';
    case 'bulk_trade':
      return 'Next: buy or carry ' + missionCommodity(m) + ', then sell at the destination market.';
    case 'mining_quota':
      return 'Next: mine ' + missionCommodity(m) + ' and keep cargo room free.';
    case 'works_contract':
      return worksNextStep(m);
    case 'bounty_hunt':
    case 'patrol_clear':
      return 'Next: follow tracked nav. Expect a fight before the timer runs out.';
    case 'recon_scan':
      return 'Next: follow tracked nav and scan each marked site.';
    default:
      return 'Next: follow the tracked objective. Mission Log' + pauseKeyHint(BINDINGS.missionLog) + ' has the details.';
  }
}

function waypointText(wp) {
  if (!wp) return '';
  return wp.label || wp.reason || wp.stationName || prettyId(wp.stationId || wp.sectorId || wp.kind) || 'Nav marker set';
}

function sectorDisplayName(sectorId, fallback) {
  if (fallback) return String(fallback);
  const sector = sectorId ? SECTOR_BY_ID.get(sectorId) : null;
  return (sector && sector.name) || prettyId(sectorId);
}

function routeCommitment(state, wp) {
  const currentSectorId = state && state.world && state.world.currentSectorId || null;
  const targetSectorId = wp && wp.sectorId || null;
  const hasLocalFix = !!(wp && wp.pos);
  const targetSectorName = targetSectorId ? sectorDisplayName(targetSectorId, wp && wp.sectorName) : '';
  if (targetSectorId && !hasLocalFix && (!currentSectorId || targetSectorId !== currentSectorId)) {
    return { kind: 'inter-system', objectiveLabel: 'Inter-system route', targetSectorName };
  }
  if (hasLocalFix || (targetSectorId && currentSectorId && targetSectorId === currentSectorId)) {
    return { kind: 'local', objectiveLabel: 'Local route', targetSectorName };
  }
  return { kind: 'nav', objectiveLabel: 'Nav set', targetSectorName: '' };
}

/** PRO-05 — Local Map copy with placeholders. en-US matches the old concatenation. */
export function localMapPauseCopy(key, { place = '', inThisSystem = false } = {}) {
  if (isPhoneLayout()) {
    return {
      label: localizeText('Chart'),
      hint: inThisSystem
        ? localizeText('Open Chart for the live marker in this system.')
        : localizeText('Open Chart for the live marker{place}; no jump route is required.', { place }),
      title: 'Open Chart',
    };
  }
  const label = localizeText('Chart ({key})', { key });
  const hint = inThisSystem
    ? localizeText('Open Chart ({key}) for the live marker in this system.', { key })
    : localizeText('Open Chart ({key}) for the live marker{place}; no jump route is required.', { key, place });
  return { label, hint, title: 'Open Chart' };
}

export function pauseMapAction(state) {
  const wp = state && state.nav && state.nav.waypoint;
  if (!wp) return null;
  const commitment = routeCommitment(state, wp);
  const currentSectorId = state && state.world && state.world.currentSectorId || null;
  if (commitment.kind !== 'inter-system') {
    const place = commitment.targetSectorName ? ' in ' + commitment.targetSectorName : ' in this system';
    const copy = commitment.kind === 'local'
      ? localMapPauseCopy(BINDINGS.localmap.label, { place })
      : localMapPauseCopy(BINDINGS.localmap.label, { inThisSystem: true });
    const hint = copy.hint;
    // One public map surface: galaxyMap + LOCAL focus (not dual-primary localmap/starmap).
    const handoff = mapHandoffAction({
      focus: MAP_FOCUS.LOCAL,
      label: copy.label,
      title: copy.title,
      body: hint,
      sectorId: wp.sectorId || currentSectorId || null,
      stationId: wp.stationId || null,
      pos: wp.pos || null,
      missionId: wp.missionId || null,
      source: 'pause',
    });
    return {
      ...handoff,
      hint,
      commitment: commitment.kind,
      objectiveLabel: commitment.objectiveLabel,
    };
  }
  const target = commitment.targetSectorName ? ' to ' + commitment.targetSectorName : '';
  const mapLabel = 'Chart' + pauseKeyHint(BINDINGS.starmap);
  const hint = 'Open ' + mapLabel + ' to review the inter-system route' + target + ' before committing a jump.';
  // Inter-system review still uses the same galaxyMap surface with GALAXY focus.
  const handoff = mapHandoffAction({
    focus: MAP_FOCUS.GALAXY,
    label: mapLabel,
    title: 'Open Chart',
    body: hint,
    sectorId: wp.sectorId || null,
    stationId: wp.stationId || null,
    pos: null,
    missionId: wp.missionId || null,
    source: 'pause',
  });
  return {
    ...handoff,
    hint,
    commitment: commitment.kind,
    objectiveLabel: commitment.objectiveLabel,
  };
}

function routeNextText(mapAction) {
  if (!mapAction) return 'resume and follow the current marker; open the map if the route gets muddy.';
  if (mapAction.commitment === 'inter-system') {
    return mapAction.hint + ' Resume after the destination sector looks right.';
  }
  if (mapAction.commitment === 'local') {
    return mapAction.hint + ' Resume and fly the marker in-system.';
  }
  return 'resume and follow the current marker; ' + mapAction.hint;
}

function pauseKeyHint(binding) {
  return isPhoneLayout() ? '' : ' (' + binding.label + ')';
}

/** { objective, next } for the live state: a Swarm round, the tracked job, an unpinned job, a nav marker, or nothing. */
export function objectiveLines(state, { titleOnly = false } = {}) {
  // FIX-05: a live Swarm run owns no contract deck — its brief is the round itself, and
  // Adventure mission coaching (TRACKED · Contract 47-A …) must never paint over it. A
  // Circuit round names the rule that closes IT, not the pack (REVIEW-FIX05-BATCH finding 3).
  if (isSwarmGlass(state)) {
    const wave = Number.isInteger(state.run.wave) ? state.run.wave : null;
    const circuit = state.run.telemetry && typeof state.run.telemetry === 'object'
      ? state.run.telemetry.circuit : null;
    return {
      objective: 'Swarm' + (wave != null ? ' · Round ' + wave : ''),
      next: 'Next: ' + swarmCircuitClosingLine(circuit),
    };
  }
  const active = activeJobs(state);
  const tracked = trackedJob(state);
  // The tutorial rail owns the objective line while it is teaching: the HUD prints the lesson's
  // marker (resolveFlightObjectiveCommand gives a non-mission waypoint to navigation), so Pause
  // names the same current step first and the unassigned background contract sits under it.
  const lessonWp = state && state.nav && state.nav.waypoint;
  const onboarding = state && state.onboarding;
  const onboardingActive = !!(onboarding && onboarding.active && !onboarding.finished);
  const unassigned47a = (tracked && isUnassignedContract47a(state, tracked))
    ? tracked
    : active.find((m) => isUnassignedContract47a(state, m)) || null;
  if (onboardingActive && lessonWp && lessonWp.onboarding === true) {
    const wpLine = lessonWp.reason || waypointText(lessonWp);
    const next = tracked && isUnassignedContract47a(state, tracked)
      ? 'Background contract: ' + missionTitle(tracked)
      : tracked
        ? 'Job: ' + missionTitle(tracked)
        : unassigned47a
          ? 'Background contract: ' + missionTitle(unassigned47a)
          : 'Next: ' + routeNextText(pauseMapAction(state));
    return { objective: 'NOW · ' + wpLine, next };
  }
  if (tracked && isUnassignedContract47a(state, tracked)) {
    const bgLine = 'Background contract: ' + missionTitle(tracked);
    if (onboarding.beatAction) return { objective: 'NOW · ' + onboarding.beatAction, next: bgLine };
    if (lessonWp) {
      const mapAction = pauseMapAction(state);
      return {
        objective: ((mapAction && mapAction.objectiveLabel) || 'Nav set') + ' · ' + waypointText(lessonWp),
        next: bgLine,
      };
    }
    return {
      objective: 'Background contract · ' + missionTitle(tracked),
      next: 'Next: dock at a station, accept and track a job, then undock.',
    };
  }
  if (tracked) {
    if (titleOnly) return { objective: missionTitle(tracked), next: '' };
    return {
      objective: 'TRACKED · ' + missionTitle(tracked) + ' · ' + missionProgress(tracked) + deadlineText(state, tracked),
      next: missionNextStep(tracked),
    };
  }
  const assignedActive = active.filter((m) => !isUnassignedContract47a(state, m));
  if (assignedActive.length) {
    const candidate = assignedActive[0];
    if (titleOnly) return { objective: missionTitle(candidate), next: '' };
    return {
      objective: 'NOT PINNED · ' + missionTitle(candidate) + ' · ' + missionProgress(candidate) + deadlineText(state, candidate),
      next: 'Next: open Mission Log' + pauseKeyHint(BINDINGS.missionLog) + ' and track a job.',
    };
  }
  const wp = state && state.nav && state.nav.waypoint;
  if (wp) {
    const mapAction = pauseMapAction(state);
    return {
      objective: ((mapAction && mapAction.objectiveLabel) || 'Nav set') + ' · ' + waypointText(wp),
      next: unassigned47a
        ? 'Background contract: ' + missionTitle(unassigned47a)
        : 'Next: ' + routeNextText(mapAction),
    };
  }
  if (unassigned47a) {
    return {
      objective: 'Background contract · ' + missionTitle(unassigned47a),
      next: 'Next: dock at a station, accept and track a job, then undock.',
    };
  }
  return {
    objective: 'NO ACTIVE CONTRACT',
    next: 'Next: dock at a station, accept and track a job, then undock.',
  };
}
