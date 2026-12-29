import {
  DWELL_SPEED_WU_S, MIN_BASELINE_WU, MIN_BEARING_DELTA_DEG, PAYOFF_RADIUS_WU,
} from './constants.js';

// Only use information available on the pilot's scan. In particular, the case
// describes the *test* to try, never which track will pass it.
export function surveyHint(view) {
  if (view.resolved) return 'Survey complete.';
  if (view.reason === 'jammed') return `Jammed. Move ${view.jamWu} m out of the curtain and pulse again.`;
  if (view.reason === 'inaudible') return 'Too faint. Move back toward your last return and pulse again.';
  if (!view.revealed) {
    if (view.reason === 'baseline_short') return `Too close. Fly across the bearing, at least ${MIN_BASELINE_WU} m from your last good pulse.`;
    if (view.reason === 'bearing_too_similar') return `Same angle. Strafe until the bearing changes by ${MIN_BEARING_DELTA_DEG}° and pulse again.`;
  }

  const saw = reason => view.log.some(entry => entry.reason === reason);
  const drift = () => Math.round(Math.hypot(view.velocity?.x || 0, view.velocity?.z || 0));
  switch (view.caseId) {
    case 'spectrum_cold_parallax':
      return `Fly a triangle. Pulse at corners at least ${MIN_BASELINE_WU} m apart.`;
    case 'spectrum_echo_gallery':
      if (view.revealed) return 'Tow the loose relay into the fix with your Massline.';
      return view.reason === 'occluded' ? 'Blocked. Try the mirror side of the rock.'
        : 'Cross the rock’s edge. Compare the direct pulse with the reflected one.';
    case 'spectrum_drift_chord':
      return view.revealed ? `Match the estimated drift at ${drift()} m/s and tap brake while moving.`
        : 'Cross the bearings. Compare the buoys and focus the one that drifts.';
    case 'spectrum_courier_shear':
      return view.revealed ? `Match the estimated ${drift()} m/s course. Tap brake within ${PAYOFF_RADIUS_WU} m of the moving hull.`
        : 'Cross its path and pulse from both sides to measure the intercept.';
    case 'spectrum_skimming_wreck':
      return saw('occluded') ? 'Shadow logged. Pulse from clear angles to measure the drift.'
        : 'Pulse once as the rock hides the return, then again in clear space.';
    case 'spectrum_split_wake':
      if (view.revealed && view.tracks.some(track => track.contradiction)) {
        return `Match the estimated drift at ${drift()} m/s and tap brake while moving.`;
      }
      return 'Separate the overlapping returns. Compare the motion claims and focus the drift.';
    case 'spectrum_mirror_mine':
      if (!view.reversed) return 'Screen the stolen buoy with the slab. Tow your decoy into the raider’s view.';
      return view.revealed ? `Keep the slab in place. Brake to a stop within ${PAYOFF_RADIUS_WU} m of the estimated intercept.`
        : 'Lock reversed. Pulse from fresh angles and focus the drifting return.';
    case 'spectrum_jam_curtain':
      return saw('jammed') ? 'Curtain logged. Take bearings from outside the noise.'
        : 'Record a pulse in the interference as well as clear bearings outside it.';
    case 'spectrum_false_lantern':
      return view.revealed ? 'Brake where the rock hides only the false light.'
        : 'Pulse from behind the rock. Which return still comes through?';
    case 'spectrum_black_box': {
      const count = view.tracks.filter(track => track.decoded).length;
      return `Recorders read ${count}/3. Slow to ${DWELL_SPEED_WU_S} m/s or less and pulse from different angles.`;
    }
    case 'spectrum_vent_shadow':
      return saw('occluded') ? 'Sweep logged. Pulse between passes of the arm from different angles.'
        : 'Catch the arm blocking a pulse, then compare clear bearings.';
    case 'spectrum_lifeboat_lie':
      return saw('jammed') ? 'Compare the recording with the drifting return. Focus the live motion.'
        : 'Sample the interference, then separate the drifting signal from the recording.';
    default:
      return 'Move across the bearing and pulse again.';
  }
}
