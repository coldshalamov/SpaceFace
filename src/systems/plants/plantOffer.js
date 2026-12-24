// A job step the pilot answers on the prompt deck. Call every update with whether the step is open:
// the card goes up when it opens and comes down when it closes. src/ui/physicalJobsPrompt.js owns
// the glass and turns each choice id into the job's own event.
const LAPSED_S = 2; // no call for this long means the pilot left the sector or started over

export function holdPlantOffer(plant, id, open, spec = null) {
  const now = Number(plant.state && plant.state.simTime) || 0;
  const up = plant._offerUp === true && now >= plant._offerT && now - plant._offerT <= LAPSED_S;
  plant._offerT = now;
  plant._offerUp = open;
  if (up === open || !plant.bus) return;
  if (open) plant.bus.emit('jobs13:offer', { id, ...spec });
  else plant.bus.emit('jobs13:offerClosed', { id });
}

export function shortOfCredits(plant, state, costCr) {
  const short = costCr - Number(state.player && state.player.credits);
  if (!(short > 0)) return false;
  plant.bus?.emit('toast', { text: `You are ${Math.ceil(short)} cr short.`, kind: 'warn', ttl: 3 });
  return true;
}
