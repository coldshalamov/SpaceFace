// flight save section, moved out of saveSystem.js (STRUCT-SPLIT-SAVE-SECTIONS).
// Zero behaviour change: bodies are the host methods verbatim with this. -> save.;
// saveSystem.js keeps one-line delegates.

export function serializeFlight(save) {
    const flight = save.state.flight || {};
    const mode = flight.mode === 'cruise' || flight.mode === 'lane' ? flight.mode : 'manual';
    return {
      mode,
      previousMode: 'manual',
      modeReason: 'save',
      modeChangedTick: Number.isFinite(flight.modeChangedTick) ? flight.modeChangedTick : 0,
    };
  }

export function restoreFlight(save, flight) {
    const mode = flight && (flight.mode === 'cruise' || flight.mode === 'lane') ? flight.mode : 'manual';
    save.state.flight = {
      mode,
      previousMode: 'manual',
      modeReason: 'load',
      modeChangedTick: Number.isFinite(flight && flight.modeChangedTick) ? flight.modeChangedTick : 0,
    };
  }
