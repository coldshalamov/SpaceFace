import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import * as hud from '../src/ui/hud.js';
import { createFlightProjectionCache } from '../src/ui/flightViewProjection.js';
import { createBus } from '../src/core/eventBus.js';
import { createPromptDeck } from '../src/ui/promptDeck.js';
import { createRecoveryEncounterPrompt } from '../src/ui/recoveryEncounterPrompt.js';

function hudMarkerSource(fixture) {
  return fixture.hud.getWorldMarkerState().source;
}

function overlaps(a, b) {
  return a.x < b.x + b.width
    && a.x + a.width > b.x
    && a.y < b.y + b.height
    && a.y + a.height > b.y;
}

test('the contacts list waits for a lock or an explicit populated pin', () => {
  assert.equal(typeof hud.contactRosterVisible, 'function',
    'HUD must expose the contact-roster visibility contract');
  assert.equal(hud.contactRosterVisible({
    locked: false,
    eligibleContactCount: 1,
    pinned: false,
    nearbyHostile: true,
    revealActive: true,
  }), false, 'a hostile or a scan does not mount the unpinned list');
  assert.equal(hud.contactRosterVisible({ pinned: true, eligibleContactCount: 1 }), true,
    'a deliberate pin opens a populated list without a lock');
  assert.equal(hud.contactRosterVisible({ pinned: true }), false, 'an empty pin does not mount a plate');
  assert.equal(hud.contactRosterVisible({ locked: true }), true, 'a lock mounts the list');
  // 08 §4: scanner lists are off during a fight; only the player's own pin holds one up.
  assert.equal(hud.contactRosterVisible({ locked: true, fight: true, eligibleContactCount: 3 }), false,
    'in a fight a lock no longer mounts the list (the target card and radar carry it)');
  assert.equal(hud.contactRosterVisible({ pinned: true, fight: true, eligibleContactCount: 3 }), true,
    'a deliberate pin still holds the list in a fight');

  const parent = { children: [], insertBefore(node, before) {
    const at = this.children.indexOf(before);
    if (node.parentNode) node.parentNode.removeChild(node);
    node.parentNode = this;
    if (at < 0) this.children.push(node);
    else this.children.splice(at, 0, node);
  }, appendChild(node) {
    if (node.parentNode) node.parentNode.removeChild(node);
    node.parentNode = this;
    this.children.push(node);
  }, removeChild(node) {
    const i = this.children.indexOf(node);
    if (i >= 0) this.children.splice(i, 1);
    if (node.parentNode === this) node.parentNode = null;
  } };
  const roster = { parentNode: null };
  const radar = { parentNode: parent };
  parent.children.push(radar);
  assert.equal(hud.mountContactRoster(parent, roster, radar, false), false);
  assert.equal(roster.parentNode, null);
  assert.equal(hud.mountContactRoster(parent, roster, radar, true), true);
  assert.equal(roster.parentNode, parent);
  assert.equal(parent.children[0], roster);
  assert.equal(parent.children[1], radar);
});

test('persistent roster stays in the reserved right stack at target resolutions', () => {
  for (const [width, height] of [[1920, 1080], [2560, 1440]]) {
    const layout = hud.resolveObjectiveHudLayout(width, height);
    assert.equal(overlaps(layout.objective, layout.rightDock), false,
      `${width}x${height}: roster/radar stack must not overlap the objective tracker`);
    assert.ok(layout.rightDock.x >= 0 && layout.rightDock.y >= 0
      && layout.rightDock.x + layout.rightDock.width <= width
      && layout.rightDock.y + layout.rightDock.height <= height,
    `${width}x${height}: roster/radar stack stays inside the viewport`);
    assert.ok(hud.contactDisplayLimit(width, height) <= 5,
      `${width}x${height}: compact overflow cap remains active`);
  }

  const hudStyles = readFileSync(new URL('../src/ui/views/hudStyles.js', import.meta.url), 'utf8');
  assert.match(hudStyles, /\.sf-rightdock\s*\{[^}]*flex-direction:column/s,
    'roster, selected-target detail, and radar must remain one non-overlapping vertical stack');
});

test('the live HUD mounts only its active ORRERY instruments and retains flight feedback', () => {
  const fixture = mountHudFixture();
  try {
    assert.ok(fixture.document.querySelector('.orr-hud-cluster'), 'the active flight instrument mounts');
    for (const selector of ['.sf-leftstack', '.sf-cluster-chassis', '.sf-prail', '.sf-command-deck', '.sf-wpn-heats', '.sf-vtape']) {
      assert.equal(fixture.document.querySelector(selector), null, `${selector} has retired from the live HUD`);
    }
    fixture.state.player.tether = { active: true, length: 120, restLength: 120, load: 0.4 };
    fixture.hud.frame(0.2);
    assert.equal(fixture.document.getElementById('hud').dataset.tether, 'latched', 'tether feedback survives retirement');
    assert.equal(fixture.document.getElementById('hud').dataset.threat, 'contact', 'hostile contact feedback survives retirement');
    const hostile = fixture.contacts.find((entity) => entity.id === 'threat-1');
    hostile.pos.x = 2000;
    fixture.hud.frame(0.2);
    assert.equal(fixture.document.getElementById('hud').dataset.threat, 'near', 'approaching hostiles still raise the threat channel');
    const ring = hudMarkerSource(fixture).threatRing;
    assert.equal(ring.tether, 'latched');
    assert.equal(ring.threat, 'near');
    assert.ok(ring.count > 0);
    assert.equal(ring.arcs[0].bearing, Math.atan2(-(hostile.pos.z - fixture.player.pos.z),
      -(hostile.pos.x - fixture.player.pos.x)), 'the visible threat ring still points at the hostile');
    hostile.pos.x = 3100;
    fixture.hud.frame(.2);
    assert.equal(ring.count, 0, 'departed bearings cannot remain in the retained arc seats');
    fixture.state.player.tether.active = false;
    // HUD-RATE-1: the tether block is one of the packet's 4-5 Hz readout families, not a 10 Hz
    // one, so a release shows on the next readout tick rather than the very next frame. Half a
    // second is well inside what a pilot reads as immediate (the owner's band is 5 updates a
    // second), and it is the price of the HUD costing a fraction of what it did.
    fixture.hud.frame(1 / 5);
    assert.equal(fixture.document.getElementById('hud').dataset.tether, 'idle', 'release clears tether feedback');
  } finally {
    fixture.restore();
  }
});

test('mounted HUD roster stays visible, capped, clickable, and rebuild-free at high refresh', () => {
  for (const fps of [60, 144, 240]) {
    const fixture = mountHudFixture();
    try {
      const seconds = 2;
      for (let frame = 0; frame < fps * seconds; frame += 1) {
        fixture.state.simTime += 1 / fps;
        fixture.state.tick += 1;
        for (const contact of fixture.contacts) contact.pos.x += contact.vel.x / fps;
        fixture.hud.frame(1 / fps);
      }

      const overview = fixture.document.querySelector('.sf-overview');
      const rows = overview.querySelectorAll('.sf-overview-row');
      assert.equal(globalThis.getComputedStyle(overview).display, 'flex',
        `${fps} FPS keeps a populated real roster visible`);
      assert.equal(rows.length, 5, `${fps} FPS mounts the responsive five-row cap`);
      assert.deepEqual(rows.map((row) => row.querySelector('.sf-overview-row__name')?.textContent),
        ['Selected Wreck', 'Threat One', 'Threat Two', 'Wing Ally', 'Other Wreck'],
        `${fps} FPS keeps selected/threat/ally/wreck ordering in the mounted DOM`);
      assert.equal(overview.querySelector('.sf-overview-footer')?.textContent, '+2 OTHERS',
        `${fps} FPS mounts truthful compact overflow`);
      // The roster is reconciled by entity id, so a moving contact never tears the subtree down.
      // The 5 Hz cadence itself is covered by hud-contact-roster-keyed-rows.test.mjs, which counts
      // the text writes the reconcile performs instead of the rebuilds it no longer performs.
      assert.equal(overview.rebuildCount, 0,
        `${fps} FPS never rebuilds the roster subtree (retained keyed rows)`);

      let toast = null;
      fixture.bus.on('toast', (payload) => { toast = payload; });
      rows[1].click();
      assert.equal(fixture.state.player.targetId, 'threat-1', `${fps} FPS real row click selects target`);
      assert.match(toast?.text || '', /Selected target: Threat One/,
        `${fps} FPS real row click emits selection feedback`);
    } finally {
      fixture.restore();
    }
  }
});

test('a live prompt-deck decision card makes the contacts roster yield the right column and give it back', () => {
  const fixture = mountHudFixture();
  let deck = null;
  let prompt = null;
  try {
    for (let i = 0; i < 12; i += 1) {
      fixture.state.simTime += 1 / 30;
      fixture.state.tick += 1;
      fixture.hud.frame(1 / 30);
    }
    const roster = fixture.document.querySelector('.sf-overview');
    assert.ok(roster && roster.parentNode, 'a lock mounts the live contacts roster');
    assert.equal(fixture.document.body.getAttribute('data-sf-voice-yields') || '', '',
      'no decision card: the roster is not yielded');

    // Instant close path so the live card leaves without waiting on its exit timer.
    fixture.document.documentElement.classList.add('sf-reduce-motion');
    deck = createPromptDeck({ document: fixture.document, state: fixture.state, bus: fixture.bus });
    prompt = createRecoveryEncounterPrompt({ document: fixture.document, state: fixture.state, bus: fixture.bus });
    // The live derelict-recovery producer emits this event; its adapter offers the deck card.
    fixture.bus.emit('recovery:decisionReady', {
      recoveryId: 'recovery:bench-wreck', phase: 'decision', sectorId: 'helios',
      entityId: 2, pos: { x: 0, z: 0 }, classification: 'freighter', condition: 'no_life_signs',
      conditionLabel: 'DISABLED FREIGHTER', ownership: 'unclaimed', legalStatus: 'salvage',
      hasSurvivor: false, poweredSurprise: null, hazard: null, hazardRemaining_s: null,
      stabilization: 1, stabilizationMode: 'station_keeping', stabilizeRequired_s: 6,
      retryReason: null, committedChoice: null, towClear_wu: 260,
    });
    assert.equal(fixture.document.body.classList.contains('sf-flight-decision-open'), true,
      'the live recovery offer opens the prompt deck');
    assert.ok(fixture.document.querySelector('.sf-prompt'), 'the decision card is drawn');
    for (let i = 0; i < 12; i += 1) {
      fixture.state.simTime += 1 / 30;
      fixture.state.tick += 1;
      fixture.hud.frame(1 / 30);
    }
    const openYields = (fixture.document.body.getAttribute('data-sf-voice-yields') || '').split(/\s+/);
    assert.ok(openYields.includes('roster'),
      'the one-voice seat publishes the roster yield while the card holds the right column');
    assert.equal(fixture.document.body.getAttribute('data-sf-voice-seat'), 'deck');
    assert.ok(fixture.document.querySelector('.sf-overview'), 'the roster stays mounted so it can fade back');
    const css = readFileSync(new URL('../styles/hud-flight.generated.css', import.meta.url), 'utf8');
    assert.match(css, /body\[data-sf-voice-yields~="roster"\] #hud \.sf-overview\s*\{[^}]*opacity:0 !important;[^}]*visibility:hidden !important;[^}]*transition:opacity 140ms ease-out/,
      'the yielded roster hides with the HUD\'s existing fade');

    fixture.bus.emit('recovery:completed', {
      recoveryId: 'recovery:bench-wreck', outcome: 'blackbox', credits: 0, repDelta: 0,
    });
    assert.equal(fixture.document.body.classList.contains('sf-flight-decision-open'), false,
      'the recovered card closes the prompt deck');
    for (let i = 0; i < 12; i += 1) {
      fixture.state.simTime += 1 / 30;
      fixture.state.tick += 1;
      fixture.hud.frame(1 / 30);
    }
    const closedYields = fixture.document.body.getAttribute('data-sf-voice-yields') || '';
    assert.equal(/\broster\b/.test(closedYields), false,
      'closing the decision card returns the right column to the contacts roster');
    assert.ok(fixture.document.querySelector('.sf-overview'), 'the roster is still the mounted live list');
  } finally {
    try { prompt?.destroy(); } catch (_) {}
    try { deck?.destroy(); } catch (_) {}
    fixture.restore();
  }
});

// FX-18: every HUD reader projects through the one per-presented-frame cache. The projector sees
// each distinct world point once per frame, always into the cache's own retained record (owned by
// this HUD instance), and each reader gets its own copy of the answer.
test('moving prograde projection retains exact per-HUD records at high refresh', () => {
  let expectedPresentation = null;
  const identitiesFromPriorHud = new Set();
  for (const fps of [60, 144, 240]) {
    const calls = [];
    let frameNo = -1;
    const worldToScreen = (point, out) => {
      assert.ok(out && typeof out === 'object', `${fps} FPS supplies a retained projection output`);
      out.x = 960 + point.x;
      out.y = 540 + point.z;
      out.onScreen = true;
      calls.push({
        frame: frameNo,
        src: point,
        dst: out,
        input: { x: point.x, y: point.y, z: point.z },
        output: { x: out.x, y: out.y, onScreen: out.onScreen },
      });
      return out;
    };
    const fixture = mountHudFixture({ worldToScreen, targetId: null });
    try {
      const frames = fps * 2;
      for (let frame = 0; frame < frames; frame += 1) {
        frameNo = frame;
        fixture.state.simTime += 1 / fps;
        fixture.state.tick += 1;
        if (frame < fps) {
          fixture.player.pos.x = 20 * ((frame + 1) / fps);
          fixture.player.pos.z = 0;
          fixture.player.vel.x = 20;
          fixture.player.vel.z = 0;
        } else {
          fixture.player.pos.x = 100;
          fixture.player.pos.z = 200 + 20 * ((frame - fps + 1) / fps);
          fixture.player.vel.x = 0;
          fixture.player.vel.z = 20;
        }
        fixture.hud.frame(1 / fps);
      }

      // Other HUD consumers share the projection on their own cadences (the threat halo scans
      // hostiles at 30 Hz, and the crescent's ship-under probe in orrery/hudAdapter.js reads the
      // hull position every frame — the same point as prograde A, which is anchored at the ship).
      // A is the ship point and B the endpoint 36 units along the velocity; each is projected exactly once
      // per frame however many readers ask for it.
      const shipAt = (frame) => (frame < fps
        ? { x: 20 * ((frame + 1) / fps), z: 0 }
        : { x: 100, z: 200 + 20 * ((frame - fps + 1) / fps) });
      const forwardAt = (frame) => {
        const ship = shipAt(frame);
        return frame < fps ? { x: ship.x + 36, z: ship.z } : { x: ship.x, z: ship.z + 36 };
      };
      const at = (c, point) => c.input.x === point.x && c.input.z === point.z && c.input.y === 0;
      let bRecord = null;
      for (let frame = 0; frame < frames; frame += 1) {
        const frameCalls = calls.filter((c) => c.frame === frame);
        assert.equal(frameCalls.filter((c) => at(c, shipAt(frame))).length, 1,
          `${fps} FPS frame ${frame} projects the ship point once for every reader`);
        const bCalls = frameCalls.filter((c) => at(c, forwardAt(frame)));
        assert.equal(bCalls.length, 1, `${fps} FPS frame ${frame} projects the prograde endpoint once`);
        if (bRecord === null) bRecord = bCalls[0].src;
        assert.equal(bCalls[0].src, bRecord, `${fps} FPS prograde B keeps one retained world record`);
      }
      const outputIdentities = new Set(calls.map((c) => c.dst));
      assert.equal(outputIdentities.size, 1,
        `${fps} FPS projects into the frame cache's one retained screen record`);
      for (const identity of [bRecord, ...outputIdentities]) {
        assert.equal(identitiesFromPriorHud.has(identity), false,
          `${fps} FPS projection scratch belongs only to its mounted HUD instance`);
        identitiesFromPriorHud.add(identity);
      }
      const last = calls.filter((c) => c.frame === frames - 1);
      assert.deepEqual([shipAt(frames - 1), forwardAt(frames - 1)].map((point) => {
        const c = last.find((call) => at(call, point));
        return { input: c.input, output: c.output };
      }), [
        {
          input: { x: 100, y: 0, z: 220 },
          output: { x: 1060, y: 760, onScreen: true },
        },
        {
          input: { x: 100, y: 0, z: 256 },
          output: { x: 1060, y: 796, onScreen: true },
        },
      ], `${fps} FPS republishes the moved/turned A and B scalar coordinates`);
      const presentation = { ...hudMarkerSource(fixture).proTick };
      assert.deepEqual(presentation, { x: 1060, y: 800, rotateDeg: 90, opacity: .9 },
        `${fps} FPS preserves the exact moved/turned prograde placement, heading and opacity`);
      if (expectedPresentation == null) expectedPresentation = presentation;
      else assert.deepEqual(presentation, expectedPresentation,
        `${fps} FPS preserves the same final prograde placement and visibility`);
      // Field Hardware: the heat reading is its bar (no percentage), so the bar's fill is what repaints.
      const heatFill = fixture.document.querySelector('[data-meter="heat"]')?.querySelector('.orr-visor__meter-fill');
      assert.ok(heatFill, 'the active visor mounts its weapon-heat bar');
      fixture.player.data.weapons.push({ _heat: 87, heatMax: 100 });
      for (let i = 0; i < Math.ceil(fps * 0.5); i += 1) fixture.hud.frame(1 / fps);
      assert.equal(heatFill?.style.transform, 'translateX(-13.0%)',
        `${fps} FPS active heat instrument repaints a newly armed mount every frame`);
      fixture.player.data.weapons.length = 0;
      for (let i = 0; i < Math.ceil(fps * 0.5); i += 1) fixture.hud.frame(1 / fps);
      assert.equal(heatFill?.style.transform, 'translateX(-100.0%)',
        `${fps} FPS active heat instrument clears after the last mount is removed`);
    } finally {
      fixture.restore();
    }
  }
});

test('selected-target projections retain exact per-HUD center and radius records at high refresh', () => {
  const identitiesFromPriorHud = new Set();
  for (const fps of [60, 144, 240]) {
    const calls = [];
    let frameNo = -1;
    const worldToScreen = (point, out) => {
      assert.ok(out && typeof out === 'object', `${fps} FPS supplies a retained target projection output`);
      out.x = 100 + point.x;
      out.y = 200 + point.z;
      out.onScreen = true;
      calls.push({
        frame: frameNo,
        src: point,
        dst: out,
        input: { x: point.x, y: point.y, z: point.z },
        output: { x: out.x, y: out.y, onScreen: out.onScreen },
      });
      return out;
    };
    const fixture = mountHudFixture({ worldToScreen });
    try {
      const target = fixture.contacts[0];
      fixture.player.vel.x = 0;
      fixture.player.vel.z = 0;
      const frames = fps;
      for (let frame = 0; frame < frames; frame += 1) {
        frameNo = frame;
        const progress = (frame + 1) / frames;
        fixture.state.simTime += 1 / fps;
        fixture.state.tick += 1;
        target.pos.x = 300 + 20 * progress;
        target.pos.z = 40 * progress;
        target.radius = 10 + 4 * progress;
        fixture.hud.frame(1 / fps);
      }

      // The threat halo shares the frame's projection on a slower 30 Hz cadence; the
      // selected-target contract is one center and one hull edge projected per frame, the
      // center shared by the lock, its bars and any other reader of the same point (FX-18).
      const targetCalls = [];
      for (let frame = 0; frame < frames; frame += 1) {
        const progress = (frame + 1) / frames;
        const cx = 300 + 20 * progress, cz = 40 * progress, edgeX = cx + (10 + 4 * progress) + 6;
        const frameCalls = calls.filter((c) => c.frame === frame && c.input.z === cz);
        const center = frameCalls.filter((c) => c.input.x === cx);
        const edge = frameCalls.filter((c) => Math.abs(c.input.x - edgeX) < 1e-9);
        assert.equal(center.length, 1, `${fps} FPS frame ${frame} projects the selection center once for every reader`);
        assert.equal(edge.length, 1, `${fps} FPS frame ${frame} projects the hull edge once`);
        targetCalls.push(center[0], edge[0]);
      }
      const outputIdentities = new Set(calls.map((c) => c.dst));
      assert.equal(outputIdentities.size, 1, `${fps} FPS projects into the frame cache's one retained screen record`);
      for (const identity of outputIdentities) {
        assert.equal(identitiesFromPriorHud.has(identity), false,
          `${fps} FPS target scratch belongs only to its mounted HUD instance`);
        identitiesFromPriorHud.add(identity);
      }
      assert.deepEqual(targetCalls.slice(-2).map(({ input, output }) => ({ input, output })), [
        { input: { x: 320, y: 0, z: 40 }, output: { x: 420, y: 240, onScreen: true } },
        { input: { x: 340, y: 0, z: 40 }, output: { x: 440, y: 240, onScreen: true } },
      ], `${fps} FPS publishes the moved center and resized hull edge`);

      const { lockDiamond, targetBars } = hudMarkerSource(fixture);
      assert.equal(lockDiamond.classList.contains('visible'), false,
        'the world selection circle remains the only on-screen bracket');
      assert.deepEqual([targetBars.visible, targetBars.x, targetBars.y, targetBars.width,
        targetBars.shield, targetBars.armor, targetBars.hull], [true, 420, 272, 29, 0, 0, 0]);
    } finally {
      fixture.restore();
    }
  }

  let calls = 0;
  const fixture = mountHudFixture({
    worldToScreen(point) {
      // The threat halo scans hostiles on the overlay cadence through the same helper, and the
      // crescent's ship-under probe (orrery/hudAdapter.js) projects the hull (x=0 in this
      // fixture) every frame — count only the selected-target projections (selected wreck at
      // x=3000 + radius ring; hostile contacts sit at x>=3100).
      if (point.x >= 2900 && point.x < 3050) calls += 1;
      return { x: 100 + point.x, y: 200 + point.z, onScreen: true };
    },
  });
  try {
    fixture.player.vel.x = 0;
    fixture.player.vel.z = 0;
    fixture.hud.frame(1 / 60);
    assert.equal(calls, 2, 'legacy helpers that ignore the output record remain supported');
    assert.equal(hudMarkerSource(fixture).targetBars.visible, true);
  } finally {
    fixture.restore();
  }
});

test('the retained target bars track health, camera changes and a brief frustum crossing', () => {
  let offset = 0;
  let onScreen = true;
  const fixture = mountHudFixture({
    worldToScreen(point) {
      return { x: 100 + point.x + offset, y: 200 + point.z, onScreen };
    },
  });
  try {
    const target = fixture.contacts[0];
    fixture.player.vel.x = fixture.player.vel.z = 0;
    Object.assign(target, { radius: 14, shieldMax: 80, shield: 40, armorMax: 40, armorHp: 10, hullMax: 100, hull: 100 });
    fixture.hud.frame(.02);
    const bars = hudMarkerSource(fixture).targetBars;
    assert.deepEqual([bars.visible, bars.width, bars.shield, bars.armor, bars.hull], [true, 29, 14.5, 7.25, 29]);
    const firstX = bars.x;
    target.shield = 0;
    offset = 10;
    fixture.hud.frame(.02);
    assert.equal(hudMarkerSource(fixture).targetBars, bars);
    assert.equal(bars.x, firstX + 10, 'a stationary target is reprojected when the camera moves');
    assert.equal(bars.shield, 0);
    onScreen = false;
    fixture.hud.frame(.04);
    assert.equal(bars.visible, true, 'an edge flicker holds the previous placement');
    fixture.hud.frame(.15);
    assert.equal(bars.visible, false, 'a sustained exit retires the mark');
    onScreen = true;
    fixture.hud.frame(.02);
    assert.equal(bars.visible, true);
    fixture.state.player.targetId = null;
    fixture.hud.frame(.02);
    assert.equal(bars.visible, false, 'clearing selection has no frustum grace');
  } finally {
    fixture.restore();
  }
});

test('FX-18: the UI root\'s frame cache serves the HUD, which never closes a frame it did not open', () => {
  let cache = null;
  const fixture = mountHudFixture({
    worldToScreen: (point, out) => Object.assign(out, { x: 100 + point.x, y: 200 + point.z, onScreen: true, behind: false }),
    flightProjection: (helpers, state) => (cache = createFlightProjectionCache({ helpers, state })),
  });
  try {
    fixture.player.vel.x = 0;
    fixture.player.vel.z = 0;
    // uiRoot.frame opens the presented frame around the HUD and the rest of the UI pass.
    assert.equal(cache.beginFrame(), true);
    fixture.hud.frame(1 / 60);
    assert.equal(cache.isOpen(), true, 'the HUD shares the owner\'s frame and leaves it open');
    const { frameProjections, frameHits } = cache.stats;
    assert.ok(frameProjections > 0, 'HUD readers project through the shared cache');
    assert.ok(frameHits > 0, 'repeat readers of one displayed point are served from the frame');
    cache.endFrame();
    // A bench or test mount with no owner opens and closes its own frame.
    fixture.hud.frame(1 / 60);
    assert.equal(cache.isOpen(), false);
    assert.equal(hudMarkerSource(fixture).targetBars.visible, true, 'the lock and its bars still read the shared answer');
  } finally {
    fixture.restore();
  }
});

test('moving waypoint marker retains its projection record and exact edge presentation at high refresh', () => {
  let expectedPresentation = null;
  const identitiesFromPriorHud = new Set();
  for (const fps of [60, 144, 240]) {
    const calls = [];
    let frameNo = -1;
    const worldToScreen = (point, out) => {
      assert.ok(out && typeof out === 'object', `${fps} FPS supplies the retained waypoint projection output`);
      out.x = 960 + point.x;
      out.y = 540 + point.z;
      out.onScreen = point.z >= 0;
      calls.push({ frame: frameNo, src: point, dst: out, x: point.x, y: point.y, z: point.z, onScreen: out.onScreen });
      return out;
    };
    const fixture = mountHudFixture({ worldToScreen, targetId: null });
    try {
      fixture.player.vel.x = 0;
      fixture.player.vel.z = 0;
      fixture.state.nav.waypoint = {
        kind: 'navigation',
        label: 'Test Vector',
        pos: { x: 0, z: 1000 },
      };
      const frames = fps;
      const waypointZ = [];
      for (let frame = 0; frame < frames; frame += 1) {
        frameNo = frame;
        const progress = (frame + 1) / frames;
        fixture.state.simTime += 1 / fps;
        fixture.state.tick += 1;
        fixture.state.nav.waypoint.pos.z = 1000 - 2000 * progress;
        waypointZ.push(fixture.state.nav.waypoint.pos.z);
        fixture.hud.frame(1 / fps);
      }
      frameNo = frames;
      waypointZ.push(fixture.state.nav.waypoint.pos.z);
      fixture.hud.forceRefresh();
      fixture.hud.frame(1 / fps);

      // The objective arrow and the threat halo's reservation both read the waypoint on the
      // overlay cadence; FX-18's frame cache projects it once for both (hostile projections share
      // the same cache on the same cadence).
      const waypointCalls = calls.filter((c) => c.x === 0 && c.z === waypointZ[c.frame]);
      const waypointFrames = new Set(waypointCalls.map((c) => c.frame));
      assert.equal(waypointCalls.length, waypointFrames.size,
        `${fps} FPS projects the waypoint at most once per frame for every reader`);
      assert.ok(waypointCalls.length >= 29 && waypointCalls.length <= 40,
        `${fps} FPS waypoint projection remains on the retained overlay-or-slow cadence (got ${waypointCalls.length})`);
      const outputIdentities = new Set(calls.map((c) => c.dst));
      assert.equal(outputIdentities.size, 1, `${fps} FPS projects into the frame cache's one retained screen record`);
      for (const identity of outputIdentities) {
        assert.equal(identitiesFromPriorHud.has(identity), false,
          `${fps} FPS waypoint scratch belongs only to its mounted HUD instance`);
        identitiesFromPriorHud.add(identity);
      }
      assert.deepEqual(waypointCalls.at(-1) && (({ frame, src, dst, ...rest }) => rest)(waypointCalls.at(-1)), { x: 0, y: 0, z: -1000, onScreen: false });

      const arrow = hudMarkerSource(fixture).arrow;
      const presentation = {
        transform: arrow.style.transform,
        edge: arrow.dataset.edge,
        edgeClass: arrow.classList.contains('sf-objarrow--edge'),
        onScreenClass: arrow.classList.contains('sf-objarrow--onscreen'),
        label: arrow.querySelector('.sf-objarrow__label').textContent,
        aria: arrow.getAttribute('aria-label'),
      };
      assert.deepEqual(presentation, {
        transform: 'translate3d(960px,1046px,0)',
        edge: 'bottom',
        edgeClass: true,
        onScreenClass: false,
        // Tests follow df01ea648d: plain units — the goal line prints km, not the "k u" shorthand.
        // TIDY-3: an unknown ETA is hidden instead of printing the placeholder dash.
        label: 'GOAL · TEST VECTOR · 1.0 km',
        aria: 'Current objective: TEST VECTOR, 1.0 km',
      });
      if (expectedPresentation == null) expectedPresentation = presentation;
      else assert.deepEqual(presentation, expectedPresentation,
        `${fps} FPS preserves identical final waypoint edge presentation`);
    } finally {
      fixture.restore();
    }
  }
});

test('selected offscreen cue survives mesh culling without borrowing an unseen hull or recycled identity', () => {
  let onscreen = false, behind = false;
  const worldToScreen = (_point, out = {}) => Object.assign(out, onscreen
    ? { x: 800, y: 450, onScreen: true, behind: false }
    : { x: 2600, y: 300, onScreen: false, behind });
  const fixture = mountHudFixture({ worldToScreen, targetId: 'threat-1' });
  try {
    const target = fixture.contacts.find((e) => e.id === 'threat-1');
    target.occupantGeneration = 101;
    fixture.state.render = { meshes: new Map() };
    const dock = fixture.document.querySelector('.sf-rightdock');
    dock.getBoundingClientRect = () => ({ left: 1700, right: 1920, top: 200, bottom: 900, width: 220, height: 700 });
    fixture.hud.frame(0.2);
    const edge = hudMarkerSource(fixture).targetEdge;
    const bracket = hudMarkerSource(fixture).lockDiamond;
    assert.equal(edge.style.display, 'block', 'culled selected target keeps its offscreen cue');
    assert.match(edge.getAttribute('aria-label'), /TARGET.*Threat One/);
    assert.match(edge.style.transform, /^translate3d\(1682px,/, 'right HUD dock does not cover the cue');
    assert.equal(bracket.classList.contains('visible'), false, 'no hull bracket without a presented mesh');
    behind = true;
    fixture.hud.frame(0.2);
    assert.equal(edge.dataset.edge, 'left', 'behind-camera projection is corrected before choosing an edge');
    behind = false;
    target.data.cloak = { active: true, radius: 100 };
    fixture.hud.frame(0.2);
    assert.equal(edge.style.display, 'none', 'concealed selection cannot reveal a live bearing');
    target.data.cloak.active = false;

    onscreen = true;
    fixture.hud.frame(0.2);
    assert.equal(edge.style.display, 'none', 'onscreen missing hull does not become an edge cue');
    assert.equal(bracket.classList.contains('visible'), false, 'onscreen missing hull is not invented');

    fixture.state.render.meshes.set(target.id, { visible: true, position: { x: 3100, y: 0, z: 0 } });
    fixture.hud.frame(0.2);
    assert.equal(bracket.classList.contains('visible'), false,
      'an on-screen hull has no DOM bracket: the world selection circle (render/targetReticle.js) is the one marker, and the HUD only draws the off-screen arrow');
    assert.equal(edge.style.display, 'none');
    onscreen = false;
    target.occupantGeneration = 102;
    fixture.hud.frame(0.2);
    assert.equal(edge.style.display, 'none', 'recycled selection cannot inherit the old cue');
    assert.equal(bracket.classList.contains('visible'), false);
  } finally { fixture.restore(); }
});

test('the bottom selected bearing keeps its whole label and glyph clear of the minimap', () => {
  const fixture = mountHudFixture({
    worldToScreen: (_point, out = {}) => Object.assign(out, { x: 875, y: 600, onScreen: false }),
    targetId: 'threat-1',
  });
  try {
    window.innerWidth = 1024;
    window.innerHeight = 576;
    fixture.state.entities.get(fixture.state.playerId).rot = Math.PI;
    const radar = { left: 736, right: 1011, top: 394, bottom: 557, width: 275, height: 163 };
    fixture.document.querySelector('.sf-rightdock').getBoundingClientRect = () => radar;
    fixture.hud.frame(0.2);
    const cue = hudMarkerSource(fixture).targetEdge;
    assert.equal(cue.dataset.edge, 'bottom');
    assert.match(cue.getAttribute('aria-label'), /TARGET AFT · Threat One/);
    const [, x, y] = /^translate3d\(([-.\d]+)px,([-.\d]+)px,0\)$/.exec(cue.style.transform) ?? [];
    assert.equal(Number(x), radar.left - 18, 'keep the same horizontal bearing beside the minimap');
    assert.ok(Number(y) + 26 < radar.top, 'raise the whole cue and its glyph above the minimap');
  } finally { fixture.restore(); }
});

test('a selected Wasp caption clears the 720p instrument island even when the chevron already clears it', () => {
  const projection = { x: 646, y: 844, onScreen: false };
  const fixture = mountHudFixture({
    worldToScreen: (_point, out = {}) => Object.assign(out, projection),
    targetId: 'threat-1',
  });
  try {
    window.innerWidth = 1280;
    window.innerHeight = 720;
    fixture.player.rot = 0;
    const wasp = fixture.state.entities.get('threat-1');
    wasp.pos.x = 2175;
    wasp.data.callsign = 'Wasp';
    const island = { left: 18, right: 620, top: 469, bottom: 692, width: 602, height: 223 };
    fixture.document.querySelector('.orr-cluster').getBoundingClientRect = () => island;
    fixture.hud.frame(0.2);
    const cue = hudMarkerSource(fixture).targetEdge;
    const [, rawX, rawY] = /^translate3d\(([-.\d]+)px,([-.\d]+)px,0\)$/.exec(cue.style.transform) ?? [];
    const x = Number(rawX), y = Number(rawY);
    assert.equal(cue.dataset.edge, 'bottom');
    // fh2-feel-frame-26: the arrow distance is the shared formatDistance reading, so 2175 wu
    // prints as kilometres (2.2 km), never raw metres — the same grammar as every other surface.
    assert.equal(cue.getAttribute('aria-label'), 'TARGET · Wasp · 2.2 km');
    assert.ok(x > island.right, 'the bare chevron already clears the island');
    assert.ok(x + 8 - 76 >= island.right || y + 26 < island.top, 'the whole label clears the island');
    const angle = Math.atan2(projection.y - 360, projection.x - 640);
    assert.equal(cue.querySelector('.sf-objarrow__glyph').style.transform, `translate(-50%,-50%) rotate(${angle}rad)`);
  } finally { fixture.restore(); }
});

test('selected bearing clears cached portrait touch controls without changing its direction', () => {
  const marker = { x: 248, y: 778, edge: 'bottom', angleRad: 1.42 };
  const touch = [
    { owner: 'touch-control', left: 182, right: 378, top: 670, bottom: 826 },
    { owner: 'touch-control', left: 5, right: 175, top: 635, bottom: 805 },
  ];
  assert.equal(hud.avoidSelectedTargetObstacles(marker, 'TARGET · Wasp · 707 u', touch, 844), marker);
  assert.equal(marker.x, 248);
  assert.ok(marker.y + 26 <= 635, 'glyph clears both overlapping touch regions');
  assert.equal(marker.edge, 'bottom');
  assert.equal(marker.angleRad, 1.42);
  const unblocked = { x: 600, y: 250, edge: 'right', angleRad: .1 };
  hud.avoidSelectedTargetObstacles(unblocked, 'TARGET · Wasp · 707 u', touch, 390);
  assert.equal(unblocked.y, 250, 'a clear cue is not needlessly moved');
});

function mountHudFixture({
  worldToScreen = () => ({ x: 960, y: 540, onScreen: true }),
  targetId = 'selected',
  flightProjection = undefined,
} = {}) {
  const globals = {
    document: globalThis.document,
    window: globalThis.window,
    performance: globalThis.performance,
    getComputedStyle: globalThis.getComputedStyle,
  };
  const document = new HudDocument();
  const root = document.createElement('div');
  root.id = 'hud';
  document.body.appendChild(root);
  globalThis.document = document;
  globalThis.window = {
    innerWidth: 1920,
    innerHeight: 1080,
    devicePixelRatio: 1,
    addEventListener() {},
    removeEventListener() {},
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
  };
  let nowMs = 1000;
  globalThis.performance = { now: () => nowMs };
  globalThis.getComputedStyle = (element) => ({
    display: element?.style?.display === 'none'
      ? 'none'
      : (element?.classList?.contains('sf-overview') ? 'flex' : (element?.style?.display || 'block')),
    getPropertyValue: () => '',
  });

  const player = ship('player', 1, 0, 'Player');
  player.hull = player.hullMax = 140;
  player.shield = player.shieldMax = 55;
  player.armorHp = player.armorMax = 30;
  player.energy = player.energyMax = 80;
  player.fuel = player.fuelMax = 100;
  player.maxSpeed = 140;
  player.data.defId = 'hitch';
  player.data.weapons = [];
  const selected = wreck('selected', 3000, 'Selected Wreck');
  const threat1 = ship('threat-1', 3, 3100, 'Threat One', { forcePlayerTarget: true });
  const threat2 = ship('threat-2', 3, 3200, 'Threat Two', { forcePlayerTarget: true });
  const ally = ship('ally', 1, 3300, 'Wing Ally');
  const otherWreck = wreck('wreck', 3400, 'Other Wreck');
  const ambient1 = ship('ambient-1', 0, 3500, 'Ambient One');
  const ambient2 = ship('ambient-2', 0, 3600, 'Ambient Two');
  const contacts = [selected, threat1, threat2, ally, otherWreck, ambient1, ambient2];
  const entityList = [player, ...contacts];
  const state = {
    mode: 'flight', playerId: player.id, entities: new Map(entityList.map((e) => [e.id, e])), entityList,
    player: {
      targetId: targetId === 'selected' ? selected.id : targetId,
      credits: 0,
      cargo: { items: {}, usedVolume: 0, capVolume: 40 },
      weaponRange: 900,
      heat: 0,
    },
    settings: {
      ui: { overviewOpen: false },
      accessibility: { colorblindMode: 'none', reducedMotion: true, reducedFlash: true },
      gameplay: {}, controls: {}, audio: {}, graphics: {},
    },
    ui: { radarRange: 4000, trackedMissionId: null },
    input: { actions: {}, autoFire: false },
    missions: { active: [] },
    story: { beatIndex: -1 },
    nav: {}, world: { currentSectorId: 'helios', scanPings: {} },
    simTime: 0, tick: 0,
  };
  const bus = createBus();
  const mounted = hud.createHud({
    state,
    bus,
    helpers: { worldToScreen },
    ...(flightProjection ? { flightProjection: flightProjection({ worldToScreen }, () => state) } : {}),
  }, null);
  const rawFrame = mounted.frame;
  const wrappedHud = {
    ...mounted,
    frame(dt, deferReceiptPlacement = false) {
      const stepDt = Number.isFinite(dt) && dt > 0 ? Math.min(dt, 0.25) : 1 / 60;
      nowMs += stepDt * 1000;
      return rawFrame(dt, deferReceiptPlacement);
    },
  };
  return {
    state, player, bus, hud: wrappedHud, document, contacts,
    restore() {
      mounted.destroy();
      globalThis.document = globals.document;
      globalThis.window = globals.window;
      globalThis.performance = globals.performance;
      globalThis.getComputedStyle = globals.getComputedStyle;
    },
  };
}

function ship(id, team, x, callsign, ai = {}) {
  return {
    id, type: 'ship', alive: true, team, factionId: team === 3 ? 'faction_vael' : null,
    pos: { x, y: 0, z: 0 }, vel: { x: 20, z: 0 }, radius: 12,
    hull: 100, hullMax: 100, shield: 30, shieldMax: 30, armorHp: 20, armorMax: 20,
    data: { callsign, ai: { lawful: false, ...ai }, weapons: [] },
  };
}

function wreck(id, x, callsign) {
  return {
    id, type: 'wreck', alive: true, team: 0,
    pos: { x, y: 0, z: 0 }, vel: { x: 20, z: 0 }, radius: 10,
    data: { callsign, scanned: false },
  };
}

class HudClassList {
  constructor(owner) { this.owner = owner; this.values = new Set(); }
  reset(value) { this.values = new Set(String(value || '').split(/\s+/).filter(Boolean)); }
  add(...values) { values.forEach((value) => this.values.add(value)); }
  remove(...values) { values.forEach((value) => this.values.delete(value)); }
  contains(value) { return this.values.has(value); }
  toggle(value, force) {
    const active = force === undefined ? !this.values.has(value) : !!force;
    if (active) this.values.add(value); else this.values.delete(value);
    return active;
  }
}

class HudStyle {
  setProperty(name, value) { this[name] = String(value); }
  removeProperty(name) { delete this[name]; }
}

class HudText {
  constructor(text) { this.nodeType = 3; this._text = text; this.parentNode = null; }
  get textContent() { return this._text; }
  set textContent(value) { this._text = String(value); }
  // Fidelity: real DOM Text.data mirrors textContent, and instrument readouts repaint digits
  // through it (orrery/flightCluster.js).
  get data() { return this._text; }
  set data(value) { this._text = String(value); }
}

class HudElement {
  constructor(document, tagName) {
    this.ownerDocument = document;
    this.tagName = String(tagName).toUpperCase();
    this.nodeType = 1;
    this.children = [];
    this.childNodes = this.children;
    this.parentNode = null;
    this.style = new HudStyle();
    this.attributes = new Map();
    this.dataset = datasetProxy(this);
    this.classList = new HudClassList(this);
    this._className = '';
    this._innerHTML = '';
    this._listeners = new Map();
    this.id = '';
    this.hidden = false;
    this.rebuildCount = 0;
    this.isConnected = true;
    this.offsetWidth = 1;
  }
  get className() { return this._className; }
  set className(value) { this._className = String(value || ''); this.classList.reset(this._className); }
  get childElementCount() { return this.children.filter((child) => child.nodeType === 1).length; }
  get firstElementChild() { return this.children.find((child) => child.nodeType === 1) || null; }
  get nextElementSibling() {
    if (!this.parentNode) return null;
    const siblings = this.parentNode.children || [];
    for (let i = siblings.indexOf(this) + 1; i < siblings.length; i += 1) {
      if (siblings[i].nodeType === 1) return siblings[i];
    }
    return null;
  }
  get innerHTML() { return this._innerHTML; }
  set innerHTML(value) {
    this._innerHTML = String(value || '');
    if (this.classList.contains('sf-overview') && this._innerHTML === '') this.rebuildCount += 1;
    this.children.length = 0;
    parseMarkup(this, this._innerHTML);
  }
  get textContent() { return this.children.map((child) => child.textContent).join(''); }
  set textContent(value) {
    this._innerHTML = '';
    this.children.length = 0;
    if (value != null && String(value) !== '') this.appendChild(new HudText(String(value)));
  }
  // Fidelity: real appendChild DETACHES first, so appending a live node MOVES it. Without this the
  // shim duplicates any node a reconciler reorders.
  appendChild(child) {
    // A fragment hands over its children (real DOM semantics) and stays empty.
    if (child && child.isFragment) { for (const kid of [...child.children]) this.appendChild(kid); return child; }
    if (child.parentNode) child.parentNode.removeChild(child);
    child.parentNode = this; this.children.push(child); return child;
  }
  insertBefore(child, before) {
    if (child.parentNode) child.parentNode.removeChild(child);
    const index = this.children.indexOf(before);
    child.parentNode = this;
    if (index < 0) this.children.push(child); else this.children.splice(index, 0, child);
    return child;
  }
  replaceChildren(...nodes) {
    for (const kid of [...this.children]) this.removeChild(kid);
    nodes.forEach((node) => this.appendChild(node));
  }
  append(...children) { children.forEach((child) => this.appendChild(child)); }
  prepend(child) { child.parentNode = this; this.children.unshift(child); return child; }
  removeChild(child) {
    const i = this.children.indexOf(child);
    if (i >= 0) this.children.splice(i, 1);
    if (child.parentNode === this) child.parentNode = null;
    return child;
  }
  remove() { if (this.parentNode) this.parentNode.removeChild(this); }
  setAttribute(name, value) {
    const text = String(value);
    this.attributes.set(name, text);
    if (name === 'id') this.id = text;
    if (name === 'class') this.className = text;
    if (name === 'style') parseStyle(this.style, text);
  }
  getAttribute(name) { return this.attributes.get(name) ?? null; }
  removeAttribute(name) { this.attributes.delete(name); }
  addEventListener(type, fn) {
    if (!this._listeners.has(type)) this._listeners.set(type, []);
    this._listeners.get(type).push(fn);
  }
  removeEventListener(type, fn) {
    const list = this._listeners.get(type) || [];
    const i = list.indexOf(fn);
    if (i >= 0) list.splice(i, 1);
  }
  click() { for (const fn of this._listeners.get('click') || []) fn({ type: 'click', currentTarget: this, preventDefault() {} }); }
  querySelector(selector) { return this.querySelectorAll(selector)[0] || null; }
  querySelectorAll(selector) {
    const result = [];
    const token = String(selector).trim().split(/\s+/).at(-1);
    const visit = (node) => {
      for (const child of node.children || []) {
        if (child.nodeType === 1 && matchesSelector(child, token)) result.push(child);
        if (child.nodeType === 1) visit(child);
      }
    };
    visit(this);
    return result;
  }
  getBoundingClientRect() { return { x: 0, y: 0, top: 0, left: 0, right: 220, bottom: 180, width: 220, height: 180 }; }
  getTotalLength() { return 2 * Math.PI * 44; }
  focus() { this.ownerDocument.activeElement = this; }
  contains(node) { for (let p = node; p; p = p.parentNode) if (p === this) return true; return false; }
  closest(selector) {
    for (let node = this; node && node.nodeType === 1; node = node.parentNode) {
      if (matchesSelector(node, selector)) return node;
    }
    return null;
  }
  getContext() { return canvasContext(); }
}

class HudDocument {
  constructor() {
    this.head = new HudElement(this, 'head');
    this.body = new HudElement(this, 'body');
    this.documentElement = this.body;
    this.activeElement = this.body;
  }
  createElement(tagName) { return new HudElement(this, tagName); }
  createElementNS(_ns, tagName) { return this.createElement(tagName); }
  createDocumentFragment() { const fragment = this.createElement('#document-fragment'); fragment.isFragment = true; return fragment; }
  createTextNode(value) { return new HudText(String(value)); }
  getElementById(id) { return findElement([this.head, this.body], (node) => node.id === id); }
  querySelector(selector) { return this.head.querySelector(selector) || this.body.querySelector(selector); }
  querySelectorAll(selector) { return [...this.head.querySelectorAll(selector), ...this.body.querySelectorAll(selector)]; }
  addEventListener() {}
  removeEventListener() {}
}

function parseMarkup(parent, markup) {
  if (!markup) return;
  const stack = [parent];
  for (const token of markup.match(/<[^>]+>|[^<]+/g) || []) {
    if (token.startsWith('</')) { if (stack.length > 1) stack.pop(); continue; }
    if (!token.startsWith('<')) {
      if (token) stack.at(-1).appendChild(new HudText(token.replace(/&times;/g, '×')));
      continue;
    }
    if (token.startsWith('<!--') || token.startsWith('<!')) continue;
    const match = token.match(/^<\s*([\w:-]+)/);
    if (!match) continue;
    const element = parent.ownerDocument.createElement(match[1]);
    const attrs = token.slice(match[0].length, token.length - (token.endsWith('/>') ? 2 : 1));
    for (const attr of attrs.matchAll(/([\w:-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g)) {
      element.setAttribute(attr[1], attr[2] ?? attr[3] ?? attr[4] ?? '');
    }
    stack.at(-1).appendChild(element);
    if (!token.endsWith('/>') && !['BR', 'HR', 'IMG', 'INPUT'].includes(element.tagName)) stack.push(element);
  }
}

function parseStyle(style, value) {
  for (const entry of String(value || '').split(';')) {
    const i = entry.indexOf(':');
    if (i > 0) style[entry.slice(0, i).trim()] = entry.slice(i + 1).trim();
  }
}

function dataKey(value) { return value.replace(/-([a-z])/g, (_m, c) => c.toUpperCase()); }
function datasetAttr(key) { return String(key).replace(/[A-Z]/g, (char) => `-${char.toLowerCase()}`); }

// Fidelity: a real element's dataset IS its data-* attributes. A plain object here diverged —
// `heat.dataset.meter = 'heat'` never became a `data-meter` attribute, so selectors missed it.
function datasetProxy(element) {
  return new Proxy({}, {
    get(_target, key) {
      if (typeof key !== 'string') return undefined;
      return element.attributes.get(`data-${datasetAttr(key)}`);
    },
    set(_target, key, value) {
      if (typeof key !== 'string') return true;
      element.attributes.set(`data-${datasetAttr(key)}`, String(value));
      return true;
    },
    deleteProperty(_target, key) {
      if (typeof key !== 'string') return true;
      element.attributes.delete(`data-${datasetAttr(key)}`);
      return true;
    },
    has(_target, key) {
      return typeof key === 'string' && element.attributes.has(`data-${datasetAttr(key)}`);
    },
  });
}

function matchesSelector(element, selector) {
  if (!selector) return false;
  if (selector.startsWith('.')) return element.classList.contains(selector.slice(1));
  if (selector.startsWith('#')) return element.id === selector.slice(1);
  if (selector.startsWith('[')) {
    const match = selector.match(/^\[([^=\]]+)(?:=([^\]]+))?\]$/);
    if (!match) return false;
    const expected = match[2]?.replace(/^['"]|['"]$/g, '');
    const actual = element.getAttribute(match[1]);
    return expected === undefined ? actual != null : actual === expected;
  }
  return element.tagName.toLowerCase() === selector.toLowerCase();
}

function findElement(roots, predicate) {
  const stack = [...roots];
  while (stack.length) {
    const node = stack.shift();
    if (predicate(node)) return node;
    stack.unshift(...(node.children || []).filter((child) => child.nodeType === 1));
  }
  return null;
}

function canvasContext() {
  const gradient = () => ({ addColorStop() {} });
  const target = {
    measureText: (text) => ({ width: String(text).length * 5 }),
    createLinearGradient: gradient,
    createRadialGradient: gradient,
  };
  return new Proxy(target, {
    get(obj, key) { return key in obj ? obj[key] : () => {}; },
    set(obj, key, value) { obj[key] = value; return true; },
  });
}
