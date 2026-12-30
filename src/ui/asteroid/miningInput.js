// The mine's one door for input. Keys, the pad and the touch buttons all come through press,
// release and command here, so the rules that hold for every device live in one place: nothing
// but Build and Back works before the board is ready, and Back undoes exactly one layer.
import { MODES } from './asteroidController.js';

export function createMiningInput({
  controller, ready, drawerOpen, inDrawer, isNativeControl,
  cycleDrawer, closeDrawer, releaseSiteZoom, hideLens, exit,
}) {
  // Build and Back are interface, not work. Every acting verb still checks the board itself.
  const allowed = (name) => name === 'build' || name === 'back' || ready();

  // Law §9: the session opened at site zoom to be read. The first work input drops it to work
  // zoom; the zoom control hands the register to the player, and Back is on the way out.
  // Law §6.4: any drive input closes the lens card, and so does a zoom in either mode, because
  // the board is about to move under a card pinned to the old projection.
  function settleView(name) {
    releaseSiteZoom(name !== 'zoom' && name !== 'back');
    if (controller.state.mode !== MODES.BUILD || name === 'zoom') hideLens();
  }

  function back() {
    if (drawerOpen()) { closeDrawer(); return; }
    settleView('back');
    if (!controller.command('back')) exit();
  }

  function command(name, arg) {
    if (name === 'back') { back(); return true; }
    if (!allowed(name)) return false;
    settleView(name);
    return controller.command(name, arg);
  }

  function press(source, direction) {
    if (!ready()) return false;
    settleView('move');
    controller.press(source, direction);
    return true;
  }

  function swallow(event) {
    event.preventDefault();
    event.stopImmediatePropagation();
  }

  function onKeyDown(event) {
    const { code, target } = event;
    if (isNativeControl(target) && (code === 'Enter' || code === 'Space')) {
      event.stopImmediatePropagation();
      return;
    }
    // Law §6.6: Tab turns the drawers. Left alone it would walk focus off the board and hand the
    // next movement key to a button. Inside an open drawer it walks that drawer's own controls.
    if (code === 'Tab') {
      if (drawerOpen() && inDrawer(target)) return;
      swallow(event);
      if (!event.repeat) cycleDrawer(event.shiftKey ? -1 : 1);
      return;
    }
    if (code === 'Escape') {
      swallow(event);
      if (!event.repeat) back();
      return;
    }
    // Typing into a drawer control is not driving.
    if (drawerOpen() && inDrawer(target)) return;
    const name = controller.controls.actionFor(code)?.name;
    if (!allowed(name)) { swallow(event); return; }
    settleView(name);
    if (controller.onKeyDown(event)) event.stopImmediatePropagation();
  }

  return {
    command, press, back, onKeyDown,
    release: (source) => controller.release(source),
    onKeyUp: (event) => { controller.onKeyUp(event); },
  };
}
