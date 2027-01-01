// A first visit opens setup directly. A saved game adds a chooser and confirmation.
//
//   await pressNewGame(page);                      // Playwright page
//   await pressTitleAction(page, 'circuits');      // a lab verb (hidden on a player's title)

/** Practice and test modes: kept off a player's title (dev switch `?titleLab=1` shows them), still in the
 *  DOM with their own click handlers, so tooling reaches them through the same button. */
const LAB_ACTIONS = new Set(['swarmSetup', 'crucible', 'archive', 'circuits', 'sandbox']);

// Executed in the browser by the keyboard route. Keep this function self-contained.
export function readTitleFlight({ swarm, from, moving, backing, watchKeys, held }) {
  // The worker can fly an entire round between two Playwright calls. Start at
  // the real key edge (not the last poll) and retain the first qualifying frame
  // while that key is still down. Only observe the game, never drive its clock.
  if (watchKeys) {
    window.addEventListener('keydown', (event) => {
      if (event.repeat || !['KeyW', 'KeyS'].includes(event.code)) return;
      const reverse = event.code === 'KeyS';
      const stop = window.__sfTitleKey?.result?.stop;
      const key = window.__sfTitleKey = { code: event.code, result: false, samples: 0, commanded: 0 };
      // The worker can deliver a committed pose between animation frames.
      // Let the driver's normal page polls sample that same held key too.
      // A second poll cannot earn a stop on the same worker tick.
      const sample = window.__sfSampleTitleKey = () => {
        if (window.__sfTitleKey !== key || key.released || key.result) return;
        if (!key.start) {
          const pose = readTitleFlight({ swarm });
          if (pose?.pick || pose?.failed) key.result = pose;
          else if (pose) key.start = { ...pose, stop };
        } else {
          key.result = readTitleFlight({ swarm, from: key.start, moving: true, backing: reverse, held: key });
          if (key.result === true) {
            const s = window.SF.state, p = s.entities.get(s.playerId);
            key.end = { x: p.pos.x, z: p.pos.z, simTime: s.simTime, wave: s.run?.wave, tick: s.tick };
          }
        }
      };
      function frame() {
        if (window.__sfTitleKey !== key || key.released || key.result) return;
        sample();
        if (!key.result) window.requestAnimationFrame(frame);
      }
      frame();
    }, true);
    window.addEventListener('keyup', (event) => {
      const held = window.__sfTitleKey;
      if (held?.code === event.code) {
        held.released = true;
        window.__sfSampleTitleKey = undefined;
      }
    }, true);
    return;
  }
  const failure = document.querySelector('#boot-overlay:not(.hidden) [data-startup-failure="true"]');
  if (failure) return { failed: failure.getAttribute('data-startup-diagnostic') || failure.textContent.trim().slice(0, 300) };
  const state = window.SF?.state;
  if (swarm && state?.run?.ruleset === 'swarm' && state.run.phase === 'ended') {
    return { failed: `Swarm ended before flight proof in wave ${state.run.wave} at ${state.simTime}s` };
  }
  // Round one can end between any two observations on a slow runner. Taking the
  // first perk launches round two. A stamped hand is waiting for its receipt.
  if (swarm && state?.run?.ruleset === 'swarm' && state.run.wave === 1 && state.run.phase === 'draft') {
    const hand = document.querySelector('#screens [data-screen="pilotCards"]');
    if (hand?.getClientRects().length && getComputedStyle(hand).visibility === 'visible') {
      if (hand.querySelector('[data-chosen]')) return false;
      return { pick: true };
    }
  }
  const player = state?.entities?.get(state.playerId);
  if (state?.mode !== 'flight' || !player?.alive || !(player.hull > 0)) return false;
  if (document.getElementById('screens')?.getAttribute('aria-hidden') !== 'true') return false;
  const veil = document.getElementById('boot-overlay');
  if (veil && !veil.classList.contains('hidden') && getComputedStyle(veil).display !== 'none') return false;
  // Swarm is combat: a live round with somebody else's ship in it.
  if (swarm && !(state.run?.ruleset === 'swarm' && state.run.phase === 'active'
    && [...state.entities.values()].some((e) => e !== player && e.alive && e.type === 'ship'))) return false;
  const { x, z } = player.pos;
  const simTime = state.simTime;
  if (!moving) return !from || simTime > from.simTime + 1 ? { simTime, x, z, rot: player.rot } : false;
  const dz = state.input?.moveZ || 0;
  const throttle = state.input?.throttle || 0;
  // Chase maps W to pitch down and starts cruise, leaving moveZ at zero.
  const pitch = state.input?.pitchIntent;
  const chase = Number.isFinite(pitch);
  const commanded = backing ? Math.min(dz, throttle) < -0.05
    : chase ? pitch < -0.05 : Math.max(dz, throttle) > 0.05;
  if (held) held.samples++;
  if (!commanded || state.input?.blocked || (state.input?.autoFire && !state.input.manualFlightInput)) {
    // Do not bank coasting or assisted motion while the key is still in transit.
    if (held) {
      held.start = { simTime, x, z, rot: player.rot, stop: from.stop };
      held.stopCheck = null;
      held.slide = null;
    }
    return false;
  }
  if (held) held.commanded++;
  const distance = Math.hypot(x - from.x, z - from.z);
  const forward = (x - from.x) * Math.cos(from.rot) + (z - from.z) * Math.sin(from.rot);
  if (backing) {
    // A sideways hit or continued forward travel while S arrives can move
    // the ship far from the stop without ever putting the wall ahead of it.
    return forward < -32 ? { simTime, x, z, rot: player.rot, stop: { x: from.x, z: from.z, distance } } : false;
  }
  if (swarm && !from.stop && simTime <= from.simTime + 1) return false;
  // A slow first draft can leave the bow at the gatehouse. Continue can
  // also restore it against the first rock. Back clear once, then require
  // fresh forward travel toward the stop under W.
  if (from.stop) {
    // S can remain held well past the first clear frame. Require the actual
    // W leg to close on the wall, measured from that leg's own starting pose.
    const atPress = Math.hypot(from.x - from.stop.x, from.z - from.stop.z);
    return forward > 1 && Math.hypot(x - from.stop.x, z - from.stop.z) < atPress - 1;
  }
  if (swarm ? forward > 1 : distance > 1) return true;
  if (!chase && simTime > from.simTime + 2 && dz > 0.05) {
    // A lean worker reply can advance simTime before the next draw applies
    // its pose. Keep W held until the same pilot's current picture agrees
    // with the stop. A worker-only displacement cannot pass the route.
    const table = window.SF.simLaneDiag?.()?.poseTable;
    if (table?.mode === 'shared' || table?.active) {
      const pose = table.playerPose;
      const prior = held?.stopCheck;
      if (held) held.stopCheck = null;
      if (!held || !table.active || !(table.simTime > from.simTime + 2) || !pose
        || pose.occupantGeneration !== (player.occupantGeneration ?? 0)
        || !(Math.hypot(pose.x - x, pose.z - z) <= 1)) {
        if (held) held.slide = null;
        return false;
      }
      // In run 52970984734 the pilot stayed at the same X against the
      // gatehouse and slid 63 WU sideways. Give S a chance to get clear
      // after a second pinned along the thrust axis, even while sliding.
      // This only orders a recovery. The pilot still has to make both legs.
      const slide = held.slide;
      if (!slide || slide.life !== pose.occupantGeneration || Math.abs(slide.forward - forward) > 1) {
        held.slide = { tick: table.tick, time: table.simTime, life: pose.occupantGeneration, forward };
      } else if (swarm && table.tick > slide.tick && table.simTime >= slide.time + 1) {
        return { backAway: true, simTime, x, z, rot: player.rot };
      }
      if (!(Math.hypot(pose.vx, pose.vz) <= 5)) return false;
      // Sliding along the gate can end somewhere other than the keydown
      // point. Require a second settled worker sample there, without
      // moving the origin used to prove forward travel.
      held.stopCheck = { tick: table.tick, pose };
      if (!prior || !(table.tick > prior.tick) || pose.occupantGeneration !== prior.pose.occupantGeneration
        || Math.hypot(pose.x - prior.pose.x, pose.z - prior.pose.z) > 1) return false;
    } else if (!swarm || distance > 1) return false;
    return { backAway: true, simTime, x, z, rot: player.rot };
  }
  return false;
}

// Executed in the browser. What stands around a ship that W cannot move, nearest first, with the side
// it is on (`ahead` of the nose, `right` of it on screen). Fixed scenery is kept apart from the entities.
export function readBodiesNear() {
  const s = window.SF?.state;
  const ship = s?.entities?.get(s.playerId);
  if (!ship?.pos) return null;
  const round = (n) => Number.isFinite(n) ? Math.round(n * 10) / 10 : null;
  const speed = (v) => round(Math.hypot(v?.x || 0, v?.z || 0));
  const c = Math.cos(ship.rot || 0), n = Math.sin(ship.rot || 0);
  const scenery = new Set(s.world?.dressing?.rows || []);
  const bodies = [];
  for (const e of new Set([...s.entities.values(), ...scenery])) {
    if (e === ship || !e?.pos || e.alive === false || e.collides === false) continue;
    const dx = e.pos.x - ship.pos.x, dz = e.pos.z - ship.pos.z;
    const distance = Math.hypot(dx, dz), gap = distance - (e.radius || 0) - (ship.radius || 0);
    if (gap > 40) continue;
    const d = e.data || {};
    bodies.push({
      what: String(d.placeId || d.rescueRole || d.trafficRole || d.shipId || d.defId || d.kind || e.type).slice(0, 48),
      type: e.type, id: e.id, distance: round(distance), gap: round(gap),
      ahead: round(dx * c + dz * n), right: round(dz * c - dx * n),
      mass: round(e.physicsBody?.mass ?? e.mass), speed: speed(e.vel),
      fixed: scenery.has(e) || e.type === 'station' || e.physicsBody?.dynamic === false,
    });
  }
  bodies.sort((a, b) => a.gap - b.gap);
  return { x: round(ship.pos.x), z: round(ship.pos.z), tick: s.tick, mass: round(ship.physicsBody?.mass ?? ship.mass),
    speed: speed(ship.vel), rope: !!s.player?.tether?.active, autoFire: s.input?.autoFire === true, bodies: bodies.slice(0, 6) };
}

/** One line for a log or a report. */
export function describeStop(stop) {
  const bodies = (stop.bodies || []).map((b) => `${b.what}${b.fixed ? ' (fixed)' : ` (${b.mass} t, ${b.speed} WU/s)`}`
    + ` ${b.distance} WU away, ${Math.abs(b.ahead)} ${b.ahead < 0 ? 'behind' : 'ahead'}, ${Math.abs(b.right)} ${b.right < 0 ? 'left' : 'right'}`);
  return `W held and the ship stopped at ${stop.x}, ${stop.z}${stop.rope ? ' with the Rope on' : ''}: `
    + (bodies.join('; ') || 'no body within 40 WU');
}

// The first Swarm break has no Later button. Only click a live hand, never its
// stamped receipt or a card illustration elsewhere on the screen.
export async function takeFirstSwarmPerk(page, deadline) {
  const hand = page.locator('#screens [data-screen="pilotCards"]:visible');
  const card = hand.locator('button.pc__card[data-index="0"]:not([data-chosen])');
  if (!await card.count()) throw new Error('pilotCards opened without a first perk');
  const timeout = deadline - Date.now();
  if (timeout <= 0) throw new Error('Flight wait expired during the first Swarm draft');
  await card.click({ timeout });
}

/** Press a title action by its data-action hook. A hidden lab verb is pressed through its own handler. */
export async function pressTitleAction(page, action, { timeout = 60000 } = {}) {
  const sel = `[data-screen="mainMenu"] [data-action="${action}"]`;
  const button = page.locator(sel).first();
  if (LAB_ACTIONS.has(action) && !(await button.isVisible().catch(() => false))) {
    await page.waitForSelector(sel, { state: 'attached', timeout });
    await button.evaluate((b) => b.click());
    return;
  }
  await button.click({ timeout });
}

/**
 * Press New Game and wait for the New Game screen. With a save on disk the title asks "Start a new game?"
 * first; this answers it (the same press a player makes), so a script runs the same in both states.
 */
export async function pressNewGame(page, { timeout = 60000 } = {}) {
  await pressTitleAction(page, 'newGame', { timeout });
  const choices = '#sf-confirm-root.sf-confirm--in .sf-confirm__keys--choices';
  await page.waitForSelector(`.sf-ng-launch:visible, ${choices}`, { state: 'visible', timeout });
  if (await page.locator(choices).isVisible()) {
    await page.locator(choices).getByRole('button', { name: 'New adventure', exact: true }).click({ timeout });
  }
  const confirmOk = '#sf-confirm-root.sf-confirm--in .sf-confirm__ok';
  // The setup is found by its Launch button (newGame.js keeps .sf-ng-launch as its stable hook). Waits go
  // through page.waitForSelector, which the probes route through timer polling: menus are event-rendered,
  // so a native locator wait (rAF-polled) can starve while the screen sits idle.
  await page.waitForSelector(`.sf-ng-launch:visible, ${confirmOk}`, { state: 'visible', timeout });
  const ask = page.locator(confirmOk).first();
  if (await ask.isVisible().catch(() => false)) await ask.click({ timeout });
  await page.waitForSelector('.sf-ng-launch', { state: 'visible', timeout });
}
