// ScenarioRuntime loads the 47-A document on every Adventure flight. The
// launch request, not the presence of that document, identifies a scripted
// cast. Keep that transient choice across sector changes, never across saves.
const scripted = new WeakSet();

export function bindPassageActivity(owner) {
  owner.bus.on('game:started', payload => {
    if (payload?.scenario != null || payload?.harness) scripted.add(owner.state);
    else scripted.delete(owner.state);
  });
  owner.bus.on('save:loaded', () => scripted.delete(owner.state));
}

export function canFightInPassage(state) {
  return state.mode === 'flight' && state.run?.kind === 'adventure' && !scripted.has(state)
    && !state.physicsVenue?.active && state.jump?.state !== 'JUMPING'
    && !!state.world?.activeSector && !!state.story?.flags;
}
