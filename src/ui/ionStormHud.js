import { ionStormBlackout, rockStreamRead } from '../data/environmentalMachinery.js';

// Only instrument groups go dark. Comms, captions, prompts, menus and flight input remain live.
export function mountIonStormHud(root, state) {
  const doc = root.ownerDocument || document;
  const style = doc.createElement('style');
  style.textContent = '#hud.sf-ion-blackout .sf-rightdock,#hud.sf-ion-blackout .orr-hud-cluster,#hud.sf-ion-blackout .sf-vtape{visibility:hidden!important}';
  root.appendChild(style);
  const caption = doc.createElement('div');
  caption.className = 'k-text';
  caption.setAttribute('role', 'status');
  caption.textContent = 'ION FRONT — scope offline. Follow your engine and the radio.';
  caption.hidden = true;
  const rail = root.querySelector('.sf-leftcontext') || root;
  rail.appendChild(caption);
  // The rock-stream front rides the same announcer: one caption line, same rail, live while
  // the front is inbound or crossing. In the world its leading edge is the warning sheet
  // sweeping in ahead of the rocks; the countdowns here measure lane arrival and clearing.
  const frontCaption = doc.createElement('div');
  frontCaption.className = 'k-text';
  frontCaption.setAttribute('role', 'status');
  frontCaption.hidden = true;
  rail.appendChild(frontCaption);
  let previous = null;
  let previousFrontText = null;
  return {
    update() {
      const player = state.entities?.get(state.playerId);
      const active = state.mode === 'flight' && !state.ui?.docked && !player?.flags?.docked && ionStormBlackout(state, player);
      if (active !== previous) {
        previous = active;
        root.classList.toggle('sf-ion-blackout', active);
        caption.hidden = !active;
      }
      const front = state.mode === 'flight' && !state.ui?.docked && !player?.flags?.docked
        ? rockStreamRead(state.world?.currentSectorId, state.simTime)
        : null;
      const frontText = !front ? null : front.phase === 'warning'
        ? `ROCK STREAM — inbound heading ${front.heading.toUpperCase()}, reaches the ${front.laneName.toUpperCase()} in ${Math.ceil(front.laneInS)} s.`
        : front.crossingLane
          ? `ROCK STREAM — crossing the ${front.laneName.toUpperCase()} heading ${front.heading.toUpperCase()}, clears in ${Math.ceil(front.clearsInS)} s.`
          : `ROCK STREAM — arriving heading ${front.heading.toUpperCase()}, reaches the ${front.laneName.toUpperCase()} in ${Math.ceil(front.laneInS)} s.`;
      if (frontText !== previousFrontText) {
        previousFrontText = frontText;
        frontCaption.hidden = !frontText;
        if (frontText) frontCaption.textContent = frontText;
      }
    },
    destroy() { root.classList.remove('sf-ion-blackout'); caption.remove(); frontCaption.remove(); style.remove(); },
  };
}
