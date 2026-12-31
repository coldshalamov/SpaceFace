// In-flight overlays for the UI bench: the small surfaces that rise over the flight HUD — and the
// two docked-station strips. Each is mounted through the module the game mounts, fed one event in
// the shape its emitter sends, and held still. tools/ui-bench.js openOverlay() hands over every
// kind named here; a shot picks one with `overlay:` in scripts/lib/uiBenchCatalog.mjs.


const KINDS = new Map();
export const isOverlayKind = (kind) => KINDS.has(kind);

const raf = (n = 2) => new Promise((resolve) => {
  let i = 0;
  const step = () => { if (i++ < n) requestAnimationFrame(step); else resolve(); };
  requestAnimationFrame(step);
});

/** The Stage, as the game has one: the banner, feed and prompt slots seat what mounts into them. */
async function stage(B) {
  if (B.ctx.stage) return B.ctx.stage;
  const { createStage } = await import('../src/ui/stage.js');
  B.ctx.stage = createStage(B.ctx);
  if (!B.state.ui) B.state.ui = {};
  return B.ctx.stage;
}

/** Past the opening rail: the one-voice window that holds arrival plates and cards until the first dock. */
function flownBefore(B) {
  B.state.simTime = 400;
  if (B.state.onboarding) B.state.onboarding = { ...B.state.onboarding, active: false, finished: true };
}

/** Ten seconds after the fight frame's FLYBY tell has burned out, and with its danger card cleared:
 *  either outranks a card on the one-voice seat and would hold the still's surface yielded. */
function quietVoice(B) {
  B.state.tick = (Number.isInteger(B.state.tick) ? B.state.tick : 0) + 601;
  B.bus.emit('voice:clear', { id: 'alert:shield-down' });
}

/** Let the clock run `seconds` so an entrance that animates on simTime lands mid-display. */
function advance(B, seconds) {
  B.state.simTime = (Number(B.state.simTime) || 0) + seconds;
  const steps = 8;
  for (let i = 0; i < steps; i++) {
    try { B.benchHud?.frame?.(seconds / steps); } catch { /* a still; the live route owns reactions */ }
  }
}

/** The Swarm announcer over the Crucible HUD, the way `?hudState=headlines` mounts it. */
async function juice(B, scale = 0.4) {
  const { swarmJuiceHud } = await import('../src/ui/swarmJuiceHud.js');
  swarmJuiceHud.init({
    state: B.state, bus: B.bus,
    registry: { get: (id) => (id === 'ui' ? { hud: B.benchHud } : null) },
    helpers: { worldToScreen: (w, o) => { o ||= {}; o.x = window.innerWidth / 2 + (w?.x || 0) * scale; o.y = window.innerHeight * 0.62 + (w?.z || 0) * scale; o.onScreen = true; return o; } },
  });
  swarmJuiceHud.update(1 / 60, B.state);
  B.release(() => swarmJuiceHud.destroy());
  return swarmJuiceHud;
}

// ── Swarm ─────────────────────────────────────────────────────────────────────────────────────

/** The run plate over the flight HUD, through the layer the game mounts. */
async function runPlate(B, run) {
  const hud = B.runHud;
  Object.assign(B.state, { mode: 'flight' });
  Object.assign(B.state.run, run);
  hud.update(B.state);
  return hud;
}

/** Practice: the ship's name on its plate and the button that brings the next one. */
KINDS.set('practice', async (B) => { await runPlate(B, { practice: true, phase: 'active', wave: 1 }); });

/**
 * PLAY-ROPE-FIRST-LESSON: a Rope line the way the game raises it. The lane mounts with the projection
 * seam uiRoot hands it, and the body the line names stands up-left of the ship, so the words clear the
 * HUD. A ring marks that body, because the still behind has none. `reach` is its size on the floor.
 */
const teachKind = ({ body, reach, raise }) => async (B) => {
  const { mountSwarmTeaching, LESSON_PIN_ID } = await import('../src/ui/swarmTeaching.js');
  const { pumpUiFrame } = await import('../src/ui/uiFrameClock.js');
  B.state.run = { ...(B.state.run || {}), kind: 'survival', ruleset: 'swarm', phase: 'active', wave: 1 };
  const player = B.state.entities.get(B.state.playerId);
  const ox = player?.pos?.x || 0, oz = player?.pos?.z || 0;
  const scale = 1.8;
  // A third of the way in from the top-left, whatever the viewport (desk or phone).
  const at = { x: window.innerWidth * 0.3, y: window.innerHeight * 0.34 };
  const thing = { id: 99100, alive: true, ...body,
    pos: { x: ox + (at.x - window.innerWidth / 2) / scale, z: oz + (at.y - window.innerHeight / 2) / scale } };
  B.state.entities.set(thing.id, thing);
  const helpers = { worldToScreen: (w, o = {}) => {
    o.x = window.innerWidth / 2 + ((w?.x || 0) - ox) * scale; o.y = window.innerHeight / 2 + ((w?.z || 0) - oz) * scale;
    o.onScreen = o.x >= 0 && o.x <= window.innerWidth && o.y >= 0 && o.y <= window.innerHeight; return o;
  } };
  const ring = document.createElement('div');
  const r = reach * scale;
  ring.style.cssText = `position:fixed;left:${at.x - r}px;top:${at.y - r}px;width:${2 * r}px;height:${2 * r}px;`
    + 'box-sizing:border-box;border:2px dashed rgb(120 220 255 / .8);border-radius:50%;pointer-events:none;z-index:13';
  document.body.appendChild(ring);
  const plate = await runPlate(B, { wave: 1, level: 1 });
  const lane = mountSwarmTeaching({ bus: B.bus, state: B.state, helpers, ttlMs: 120000 });
  let t = performance.now();
  const seconds = (n) => { for (let i = 0; i < n * 20; i++) { t += 50; B.state.simTime += 0.05; pumpUiFrame(t); } };
  raise(B.bus, thing);
  seconds(3);
  plate.update(B.state);
  await raf();
  const pin = document.getElementById(LESSON_PIN_ID);
  const up = pin && !pin.hidden;
  if (up) B.el(pin);
  B.release(() => { lane.destroy(); ring.remove(); B.state.entities.delete(thing.id); });
  return up ? `Rope line up: ${pin.getAttribute('aria-label')}` : 'Rope line did not show';
};
KINDS.set('teach', teachKind({
  body: { type: 'prop', radius: 18, data: { propRole: 'spill_crate' } }, reach: 18,
  raise(bus) { bus.emit('run:waveStarted', { wave: 1 }); },
}));
const threeAboard = (bus, core) => {
  for (const count of [1, 2, 3]) bus.emit('haul:grew', { count, coreId: core.id, memberId: count, x: core.pos.x, z: core.pos.z,
    dirX: 1, dirZ: 0, radius: 12, lumpRadius: 40, word: '', victimId: null });
};
KINDS.set('teach-haul', teachKind({
  body: { type: 'prop', radius: 18, data: { propRole: 'spill_crate' } }, reach: 40, raise: threeAboard,
}));
// PLAY-ROPE-SECOND-TRY: his first haul is gone, and here is a dead ship; and the ship his haul bounced off.
KINDS.set('teach-wreck', teachKind({
  body: { type: 'wreck', radius: 12, collides: true, data: { parentType: 'ship', fracturePiece: 'remainder', killedAt: 0 } }, reach: 12,
  raise(bus) {
    bus.emit('run:waveStarted', { wave: 2 });
    bus.emit('haul:dropped', { count: 1, coreId: 1 });
  },
}));
KINDS.set('teach-bounce', teachKind({
  body: { type: 'ship', team: 99, radius: 18, mass: 60, data: { lootTableId: 'reaver_pirate' } }, reach: 18,
  raise(bus, ship) {
    bus.emit('haul:shed', { count: 3, cause: 'ship', x: ship.pos.x, z: ship.pos.z, lumpRadius: 18 });
    threeAboard(bus, ship);
  },
}));

KINDS.set('swarm-level', async B => {
  const plate = await runPlate(B, { wave: 4, level: 2 });
  B.state.run.level = 3;
  B.bus.emit('run:levelUp', { level: 3, previousLevel: 2, banked: 1, xp: B.state.run.xp });
  advance(B, .15);
  plate.update(B.state);
});

KINDS.set('swarm-edges', async B => {
  await runPlate(B, { wave: 4 });
  const { createThreatHalo } = await import('../src/ui/threatHalo.js');
  const { createMarkerCanvas, paintFlightMarkers } = await import('../src/ui/markerCanvas.js');
  const { createFloatingText } = await import('../src/ui/floatingText.js');
  const { SWARM_FLOOR_PAD_KIND, SWARM_FLOOR_REPAIR_PRICE: price } = await import('../src/data/swarmFloor.js');
  const host = document.getElementById('hud');
  const me = { id: 1, type: 'ship', team: 0, alive: true, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, hull: 25, hullMax: 100, data: {} };
  const rack = { id: 2, alive: true, pos: { x: 1000, z: 0 },
    data: { kind: SWARM_FLOOR_PAD_KIND, swarmFloorPad: { kind: 'repair', price, stock: 1 } } };
  const entityList = [me, rack];
  for (let i = 0; i < 14; i++) entityList.push({
    id: i + 3, type: 'ship', team: 1, alive: true, role: 'wasp',
    pos: { x: i < 10 ? 930 : -950, z: (i - 5) * 8 }, vel: { x: 0, z: 0 },
    data: { encounter: true, weapons: ['wpn_pulse'], enemyTypeId: i % 2 ? 'reaver_pirate' : 'wasp_swarmer' },
  });
  const state = { mode: 'flight', run: B.state.run, playerId: me.id, tick: 1400, simTime: 0, entityList,
    entities: new Map(entityList.map(e => [e.id, e])) };
  const worldToScreen = (w, out = {}) => Object.assign(out, { x: innerWidth / 2 + w.x,
    y: innerHeight / 2 + w.z, onScreen: Math.abs(w.x) <= innerWidth / 2 });
  const pads = createFloatingText({ state, helpers: { worldToScreen }, bus: B.bus });
  const halo = createThreatHalo(host);
  const canvas = createMarkerCanvas(host);
  B.release(() => { pads.destroy(); halo.destroy(); canvas.destroy(); });
  state.simTime = 24;
  pads.update(1 / 60);
  halo.update(me, state, worldToScreen, B.benchHud?.getFlightTextObstacles?.(), true, null, null, null, pads.floorPadDots.shop);
  paintFlightMarkers(canvas, { threatHalo: halo.records });
  B.el(canvas.el);
});

/**
 * The light swarm on the real flight HUD: rows made by the same fixture the Node tests use and read by the
 * game's own reader, so the band, the group arrows, the counts, the scope's density and the damage totals in
 * the photograph are the ones the game would draw.
 */
const crowdKind = (rows) => async (B) => {
  const [{ createLightCrowd, readLightCrowd }, { crowdFixtureSlot }] = await Promise.all([
    import('../src/render/lightCrowd.js'), import('./lightCrowdFixture.js')]);
  const plate = await runPlate(B, { wave: 12, phase: 'active' });
  const player = B.state.entities.get(B.state.playerId);
  // The snipers stand past the corner of any bench viewport at its 0.5 px a wu, inside the reader's range.
  const slot = crowdFixtureSlot(rows, player.pos, 7, 2350);
  const render = B.state.render ||= {};
  const crowd = render.lightCrowd = createLightCrowd();
  readLightCrowd(crowd, slot, player);
  B.bus.emit('run:waveProgress', { wave: 12, remaining: rows, total: Math.round(rows * 1.4), completionKind: 'cohort' });
  // One frame measures the screen's reach, the next reading counts what lies past it.
  advance(B, .05);
  readLightCrowd(crowd, slot, player);
  const x = player.pos.x, z = player.pos.z;
  const groups = [[-90, 60, 84], [140, -40, 132], [10, 20, 46], [-220, -120, 57]]
    .map(([dx, dz, amount]) => ({ x: x + dx, z: z + dz, amount }));
  B.bus.emit('light:hurt', { groups });
  // A total lives under a second and the bench runs on past that before the shutter: keep feeding them, and
  // keep the reading fresh, as the game would.
  const hud = B.benchHud, frame = hud?.frame;
  let frames = 0;
  if (frame) {
    hud.frame = (dt) => {
      if (++frames % 8 === 0) B.bus.emit('light:hurt', { groups });
      readLightCrowd(crowd, slot, player);
      return frame.call(hud, dt);
    };
  }
  advance(B, .2);
  plate.update(B.state);
  B.release(() => { if (frame) hud.frame = frame; delete B.state.render.lightCrowd; });
  return `${crowd.total} light enemies, ${crowd.dangerCount} about to land`;
};
KINDS.set('swarm-crowd-100', crowdKind(100));
KINDS.set('swarm-crowd-500', crowdKind(500));

KINDS.set('swarm-roped-hit', async B => {
  await runPlate(B, { wave: 4 });
  const { swarmJuice } = await import('../src/systems/swarmJuice.js');
  const { HERO_BEAT_EVENT, HERO_BEAT_CAUSES } = await import('../src/systems/heroBeat.js');
  const hud = await juice(B, 1);
  const core = { id: 99101, alive: true, type: 'asteroid', pos: { x: -108, y: 0, z: -42 }, radius: 45, data: {} };
  B.state.entities.set(core.id, core);
  B.state.render.combatLine = { managed: true, tether: { targetId: core.id } };
  swarmJuice.init({ state: B.state, bus: B.bus, helpers: {} });
  B.release(() => swarmJuice.destroy());
  B.bus.emit('haul:grew', { count: 3, coreId: core.id, lumpRadius: 45 });
  B.bus.emit(HERO_BEAT_EVENT, { cause: HERO_BEAT_CAUSES.PLOUGH_KILL, pos: core.pos });
  B.state.tick++;
  swarmJuice.update(1 / 60, B.state);
  advance(B, .28);
  hud.update(.28, B.state);
  // Mark the projected load on the static backdrop, as the teaching stills do.
  const ring = document.createElement('div');
  ring.style.cssText = 'position:fixed;left:calc(50% - 153px);top:calc(62% - 87px);width:90px;height:90px;border:2px dashed #86e6ff;border-radius:50%;z-index:13';
  document.body.appendChild(ring);
  B.release(() => ring.remove());
});

KINDS.set('swarm-combo', async (B) => {
  // fh2-feel-swarm-curve-32b: a pair of cards doing its thing. Fed the way the game
  // feeds it — swarmCardTricks' `run:comboSeen { id, name, x, z }` (the row read from swarmRanks, never
  // retyped here) into the live swarmJuice detector, which stencils it through `swarm:word`
  // onto the one kill-word surface swarmJuiceHud draws.
  const hud = await juice(B);
  const { swarmJuice } = await import('../src/systems/swarmJuice.js');
  const { swarmPairById } = await import('../src/data/swarmRanks.js');
  const combo = swarmPairById('firestorm');
  swarmJuice.init({ state: B.state, bus: B.bus, helpers: {} });
  B.release(() => swarmJuice.destroy());
  B.bus.emit('run:comboSeen', { id: combo.id, name: combo.name });
  advance(B, 0.35);
  hud.update(0.35, B.state);
  const popup = [...document.querySelectorAll('#hud .sf-sj__pop')]
    .find((n) => !n.hidden && n.textContent === combo.name);
  if (popup) B.el(popup);
  return popup ? `combo stencil up (${combo.name})` : 'combo stencil did not show';
});

KINDS.set('swarm-chain', async (B) => {
  const hud = await juice(B);
  B.bus.emit('swarm:chain', { chain: 12, best: 24, cause: 'rock', step: 3, at: 1, wave: 4 });
  B.bus.emit('swarm:announce', { kind: 'overdrive', text: 'OVERDRIVE', count: 12 });
  advance(B, 0.35);
  hud.update(0.35, B.state);
  const col = document.querySelector('#hud .sf-sj');
  if (col) B.el(col);
  return col ? 'chain hero up' : 'announcer column missing';
});

// A pilot on the haul complains while a kill word is up: the strip sits by the lump, off the lane.
KINDS.set('swarm-freight', async (B) => {
  const hud = await juice(B);
  const me = B.state.entities.get(B.state.playerId);
  const core = { id: 'bench-core', alive: true, type: 'asteroid', radius: 9, data: {},
    pos: { x: me.pos.x - 70, y: 0, z: me.pos.z - 40 } };
  B.state.entities.set(core.id, core);
  B.bus.emit('swarm:announce', { kind: 'overdrive', text: 'OVERDRIVE', count: 12 });
  B.bus.emit('haul:grew', { count: 1, coreId: core.id, lumpRadius: 26 });
  advance(B, 0.35);
  hud.update(0.35, B.state);
  const strip = document.querySelector('#hud .sf-freight');
  if (strip) B.el(strip);
  return strip && !strip.hidden ? 'freight strip up' : 'freight strip missing';
});

// What the haul is charged with: beside a lump of eight as it grows, and stamped where a throw went off the glass.
const haulWordKind = (burst) => async (B) => {
  const hud = await juice(B, 1.8);
  const { haulWordFor } = await import('../src/data/haul.js');
  const me = B.state.entities.get(B.state.playerId);
  const core = { id: 'bench-core', alive: true, type: 'asteroid', radius: 9, data: {},
    pos: { x: me.pos.x - 85, y: 0, z: me.pos.z - 30 } };
  B.state.entities.set(core.id, core);
  const word = { count: 8, coreId: core.id, word: haulWordFor(8) };
  if (burst) B.bus.emit('haul:burst', { ...word, x: me.pos.x + 60, z: me.pos.z - 900, radius: 48, speed: 240, onBoss: false, reason: 'ship', struck: 1 });
  else B.bus.emit('haul:grew', { ...word, x: core.pos.x, z: core.pos.z, lumpRadius: 48 });
  advance(B, 0.35);
  hud.update(0.35, B.state);
  const node = document.querySelector('#hud .sf-sj__pop[data-kind="haul"]');
  if (node) B.el(node);
  return node && !node.hidden ? 'haul word up' : 'haul word missing';
};
KINDS.set('swarm-haul-word', haulWordKind(false));
KINDS.set('swarm-haul-burst', haulWordKind(true));

const slamKind = (wave, zone = null) => async (B) => {
  const plate = await runPlate(B, { wave });
  const hud = await juice(B);
  // A zone start carries the zone the sim puts on the payload (zone-plate-data)
  // beside the round's planned newcomer — round 11's real debut is the Warden Escort.
  const newcomer = wave === 11 ? { enemyId: 'warden_escort', name: 'Warden Escort', counter: null } : null;
  B.bus.emit('swarm:roundSlam', zone ? { wave, zone, newcomer } : { wave });
  advance(B, 0.4);
  hud.update(0.4, B.state);
  B.bus.emit('run:waveStarted', { wave });
  // The plate now holds its authored beat (SWARM-WORDS-1): 0.6 s after the wave starts is inside
  // it, so the shot photographs the card instead of the chain row that follows it.
  advance(B, 0.6);
  hud.update(0.4, B.state);
  plate.update(B.state);
  const col = document.querySelector('#hud .sf-sj');
  if (col) B.el(col);
  return col ? 'round slam up' : 'announcer column missing';
};
for (const wave of [1, 2, 5]) KINDS.set(`swarm-slam-${wave}`, slamKind(wave));
KINDS.set('swarm-slam-11', slamKind(11, { index: 1, name: 'The Wing', startWave: 11, starsEarned: 2 }));
KINDS.set('swarm-slam', slamKind(5));

KINDS.set('swarm-clear', async (B) => {
  const plate = await runPlate(B, { wave: 4 });
  const hud = await juice(B);
  B.bus.emit('swarm:roundClear', { wave: 4, tally: [
    { label: 'Kills', value: 31 }, { label: 'Best chain', value: 24 }, { label: 'Scrap', value: 640 }, { label: 'Time', value: '58s' },
  ] });
  advance(B, 0.5);
  hud.update(0.5, B.state);
  plate.update(B.state);
  const col = document.querySelector('#hud .sf-sj');
  if (col) B.el(col);
  return col ? 'round clear card up' : 'announcer column missing';
});

KINDS.set('swarm-floor', async (B) => {
  // The cards are taken and the cleared floor waits: the live controller raises its own prompt.
  const { createPromptDeck } = await import('../src/ui/promptDeck.js');
  const { createPilotBreathController } = await import('../src/ui/pilotCards.js');
  const run = B.state.run;
  Object.assign(run, { phase: 'draft', pilot: { ...run.pilot, offer: null } });
  run.telemetry = { ...run.telemetry, kilnOffer: { id: 'clean', forWave: run.wave + 1 } };
  createPromptDeck(B);
  createPilotBreathController(B).tick();
  const deck = document.querySelector('#sf-prompt-deck');
  if (deck) B.el(deck);
  return deck?.querySelector('[data-choice-id]') ? 'next-round prompt up' : 'next-round prompt missing';
});

KINDS.set('swarm-boss', async (B) => {
  const run = await runPlate(B, { phase: 'active', wave: 5 });
  const hud = await juice(B);
  const boss = { id: 99102, type: 'ship', alive: true, hull: 72, hullMax: 100,
    data: { boss: { kind: 'swarm', wave: 5, name: 'Iron Maw' } } };
  B.state.entities.set(boss.id, boss);
  B.state.capitalBossEncounters = { fights: { bench: { bossId: boss.id, encounterId: 'capital_boss_hulk', plates: [] } } };
  B.bus.emit('swarm:bossIntro', { name: 'Iron Maw', line: 'It eats. You cater.', bossId: 'iron_maw', wave: 5 });
  B.bus.emit('run:waveStarted', { wave: 5 });
  B.bus.emit('swarm:bossHp', { name: 'Iron Maw', frac: boss.hull / boss.hullMax, alive: 1, total: 1 });
  advance(B, 0.7);
  hud.update(0.7, B.state);
  run.update(B.state);
  const col = document.querySelector('#hud .sf-sj');
  if (col) B.el(col);
  return col ? 'boss card up' : 'announcer column missing';
});

KINDS.set('swarm-champion', async (B) => {
  // fh2-feel-swarm-curve-17: the round's one affixed champion. The body is shaped
  // exactly as the sim stamps it (swarmElites._stampAffix: data.swarmAffix +
  // data.boss + runCohort), seated in the entity bag the live juice HUD reads;
  // the boss intro/HP receipts ride the same events swarmJuice emits.
  const hud = await juice(B);
  const champion = {
    id: 9107, type: 'ship', alive: true, team: 1, radius: 20,
    hull: 420, hullMax: 680, shield: 60, shieldMax: 60,
    pos: { x: 190, y: 0, z: -150 }, vel: { x: 0, y: 0, z: 0 },
    data: {
      boss: { kind: 'swarm', name: 'Iron Maw', wave: 6 },
      swarmAffix: 'shielded', swarmAffixWave: 6,
      runCohort: 'survival', runRole: 'elite', runWave: 6,
      enemyTypeId: 'bruiser_brawler',
    },
  };
  B.state.entities.set(champion.id, champion);
  if (!B.state.entityList.some((entity) => entity && entity.id === champion.id)) {
    B.state.entityList.push(champion);
  }
  B.bus.emit('swarm:bossIntro', { name: 'Iron Maw', line: 'It eats. You cater.', wave: 6 });
  advance(B, 0.6);
  hud.update(0.6, B.state);
  B.bus.emit('swarm:bossHp', { name: 'Iron Maw', frac: 0.62, alive: true, total: 1 });
  advance(B, 0.1);
  hud.update(0.1, B.state);
  const plate = document.querySelector('#hud .sf-sj__champion');
  const col = document.querySelector('#hud .sf-sj');
  if (plate && !plate.hidden) B.el(plate);
  else if (col) B.el(col);
  return plate && !plate.hidden
    ? `champion plate up (${plate.textContent})`
    : 'champion plate did not show';
});

// The real Swarm kill sink needs the receipt owner. Without it the standalone
// HUD draws the four-row fallback, which never sees the game's voice priority.
async function receipts(B) {
  const { createToasts } = await import('../src/ui/toasts.js');
  const lane = document.createElement('div');
  lane.id = 'toasts';
  (await stage(B)).slotEl('feed').appendChild(lane);
  const owner = createToasts(B.ctx);
  B.release(() => { owner.destroy(); lane.remove(); });
  return { lane, owner };
}

KINDS.set('swarm-tally', async (B) => {
  const { lane, owner } = await receipts(B);
  quietVoice(B);
  // The still has no wall-clock frame loop to release the previous voice.
  B.benchHud.forceRefresh();
  for (let i = 0; i < 3; i++) B.bus.emit('toast', { text: 'Scrap +40', kind: 'credits', ttl: 30, channel: 'combat' });
  advance(B, 0.3);
  owner.tick();
  B.el(lane);
  return lane.querySelector('.sf-toast__count')?.textContent || 'missing scrap count';
});

KINDS.set('feed', async (B) => {
  const { lane, owner } = await receipts(B);
  const p = B.state.playerId;
  B.bus.emit('stunt:trickDetected', { trickId: 'razor_bolas', name: 'Razor Bolas', modifiers: ['collateral'], rarity: 'rare', actorId: p });
  B.bus.emit('entity:killed', { id: 9101, type: 'ship', victimClass: 'Corsair Raider', killerId: p, cause: 'thrown' });
  B.bus.emit('entity:killed', { id: 9102, type: 'ship', victimClass: 'Wasp Swarmer', killerId: p, cause: 'collision' });
  B.bus.emit('stunt:trickDetected', { trickId: 'well_cue', name: 'Well Cue', modifiers: [], rarity: 'common', actorId: p });
  B.bus.emit('entity:killed', { id: 9103, type: 'ship', victimClass: 'Kite', killerId: 55, cause: 'generic' });
  B.bus.emit('tether:latched', { sourceId: p, targetId: 9104 });
  B.bus.emit('entity:killed', { id: 9104, type: 'ship', victimClass: 'Hornet', killerId: p, cause: 'crush' });
  advance(B, 0.3);
  owner.tick();
  B.el(lane);
  const fallback = document.querySelectorAll('#hud .sf-killfeed__row').length;
  return `${lane.querySelectorAll('.sf-toast').length} receipts under danger · ${fallback} fallback rows`;
});

// ── Flight (either door) ──────────────────────────────────────────────────────────────────────

KINDS.set('alerts', async (B) => {
  // Standing lamps and one floor: the pills a first-hour pilot meets in a bad minute.
  B.bus.emit('alert', { key: 'shield-low', sev: 'warn', text: 'SHIELDS LOW', ttl: Infinity });
  B.bus.emit('alert', { key: 'wanted', sev: 'danger', text: 'WANTED', ttl: Infinity });
  B.bus.emit('alert', { key: 'lock', sev: 'warn', text: 'MISSILE LOCK', ttl: Infinity });
  quietVoice(B);
  B.bus.emit('voice:surface', { id: 'alert:taking-fire', channel: 'alert', priority: 2, kind: 'danger', text: 'TAKING FIRE', ttl: Infinity });
  advance(B, 0.2);
  // Give the raid a distinct arrival time so it wins the newest warning seat.
  await raf();
  B.bus.emit('alert', { key: 'yard-alarm', sev: 'warn', text: 'Raiders at Claim 7.', ttl: Infinity, barS: 45 });
  await raf();
  const pills = [...document.querySelectorAll('#alerts .sf-alert')];
  if (pills[0]) B.el(pills[0].parentElement);
  return `${pills.length} alert pill(s) up`;
});

KINDS.set('hud-overlaps', async (B) => {
  // DSK-B8: one frame holding the three Adventure-flight collisions the owner's save showed — the
  // BLACKBOX RUNS instrument over the mission card, the WANTED banner over the Field Build chip
  // (the utility row shifts left to clear the open prompt deck), and the kill feed under the
  // custody deck. Every panel is mounted through its real module and fed one event in the shape
  // its emitter sends; the still is the whole picture, not a crop.
  await stage(B);
  flownBefore(B);
  quietVoice(B);
  // The calm top-right chips mount after the HUD only when the flight seed asks for a calm frame.
  // This still needs them present, so mount them through their real factories and let the HUD's
  // own adoption pass seat them in the utility row (every tenth frame).
  if (!document.getElementById('sf-visor-utility-row')?.childElementCount) {
    const [{ createComms }, { createBandHud }, { createFieldBuildMode }] = await Promise.all([
      import('../src/ui/comms.js'),
      import('../src/ui/bandHud.js'),
      import('../src/ui/fieldBuild/fieldBuildMode.js'),
    ]);
    const comms = createComms(B.ctx);
    const band = createBandHud(B.ctx);
    const fieldBuild = createFieldBuildMode({ state: B.state, bus: B.bus, registry: B.ctx.registry });
    for (let i = 0; i < 12; i += 1) { try { B.benchHud?.frame?.(1 / 60); } catch { /* a still */ } }
    B.release(() => { fieldBuild?.destroy?.(); band?.destroy?.(); comms?.destroy?.(); });
  }
  const { createPromptDeck } = await import('../src/ui/promptDeck.js');
  const deck = createPromptDeck(B.ctx);
  deck.offerDecision({
    id: 'bench-custody', kind: 'warn', sender: 'NONLETHAL CUSTODY', statusFlag: 'ESCAPE 41 S',
    headline: 'SURRENDERED SHIP',
    detail: '204 CREDITS CUSTODY · LAWFUL STATION — Massline latch and reel inside 60 units before escape, then tow to protected station.',
    deadlineAt: B.state.simTime + 41,
    choices: [{ id: 'take', label: 'Take custody' }, { id: 'leave', label: 'Leave the hull' }],
    onChoose: () => deck.resolveDecision('bench-custody'),
  });
  B.release(() => deck.destroy());
  B.bus.emit('alert', { key: 'wanted', sev: 'danger', text: 'WANTED · settle at yard', ttl: Infinity });
  B.bus.emit('entity:killed', { id: 9101, type: 'ship', victimClass: 'Ship', killerId: B.state.playerId, cause: 'generic' });
  const { createDerelictExpeditionHud } = await import('../src/features/derelictExpedition/hud.js');
  // The offer projection buildExpeditionPresentation() returns for a fresh wreck (presentation.js).
  const projection = {
    schemaVersion: 1, siteId: 'bench_blackbox', title: 'BLACKBOX RUNS', siteName: 'BLACKBOX RUNS · Morrowglass',
    objective: { id: 'offer', title: 'BLACKBOX RUNS', detail: 'Enter the broken freighter, release its flight recorder, then physically tow it home.', target: 'entry' },
    hint: 'Enter the broken freighter, release its flight recorder, then physically tow it home. The deeper core is optional.',
    alternateHint: 'The exterior service lane stays open.', status: 'Recorder in cradle / Core sealed',
    pressure: { value: 0, stage: 0, label: 'QUIET' },
    markers: [], route: [],
    accessibility: { reducedMotion: false, reducedFlash: false, highContrast: false },
  };
  const blackbox = createDerelictExpeditionHud({
    root: document.getElementById('ui-root'),
    system: { presentation: () => projection },
    helpers: { worldToScreen: (world, out = {}) => { out.x = -1; out.y = -1; out.onScreen = false; return out; } },
  });
  blackbox.update({ visible: true });
  B.release(() => blackbox.dispose());
  advance(B, 0.2);
  await raf();
  return 'custody deck + WANTED + one kill row + blackbox instrument up';
});

KINDS.set('jettison', async (B) => {
  const cargo = B.state.player.cargo;
  const { addCargo } = await import('../src/systems/cargo.js');
  cargo.items = {}; cargo.slots = []; cargo.usedVolume = 0; cargo.usedMass = 0;
  addCargo(B.state, 'cmdty_ore_iron', 4);
  addCargo(B.state, 'cmdty_fuel_cells', 3);
  B.bus.emit('ui:toggleCargo');
  // The bag's Jettison key asks through the shared confirm (hud.js createCargoBag).
  const { confirm } = await import('../src/ui/confirm.js');
  confirm({ title: 'Confirm Jettison', body: 'Are you sure you want to jettison 4× Iron Ore?\nJettisoned cargo is lost.', confirmLabel: 'Jettison', danger: true });
  await raf();
  B.release(() => { B.bus.emit('ui:closeCargo'); });
  const dialog = document.querySelector('.sf-confirm');
  if (dialog) B.el(dialog);
  return dialog ? 'jettison confirm open' : 'jettison confirm did not open';
});

KINDS.set('postcard', async (B) => {
  await stage(B);
  flownBefore(B);
  quietVoice(B);
  const { sectorPostcard } = await import('../src/ui/sectorPostcard.js');
  const { sectorArrivalPlate } = await import('../src/ui/sectorArrivalPlate.js');
  // The game's postcard rides the Stage banner (the ui ctx carries the stage); the bench does too.
  sectorPostcard.init({ state: B.state, bus: B.bus, stage: B.ctx.stage, helpers: B.ctx.helpers });
  sectorArrivalPlate.init({ state: B.state, bus: B.bus });
  B.bus.emit('sector:enter', { sectorId: 'sector_helios_prime' });
  await raf();
  B.release(() => { sectorPostcard._hide?.(); sectorArrivalPlate.destroy?.(); });
  // One arrival card: the postcard carries the place's greeting line (sectorArrivalPlate owns it).
  const card = document.getElementById('sf-sector-postcard');
  const voice = card && card.querySelector('.sf-postcard__voice');
  if (card) B.el(card.closest('.sf-stage__item') || card);
  return `${card ? 'postcard up' : 'postcard did not open'} · ${voice ? 'with the greeting line' : 'no greeting line'}`;
});

KINDS.set('tutorial-card', async (B) => {
  await stage(B);
  quietVoice(B);
  // The first free flight of a new game: the opening's one-instruction window has closed.
  B.state.simTime = 400;
  B.state.onboarding = { ...(B.state.onboarding || {}), active: true, finished: false, pace: {} };
  B.state.world = { ...(B.state.world || {}), currentSectorId: 'sector_helios_prime' };
  B.state.player.hints = {};
  const { syncTutorialFlightCard } = await import('../src/ui/hudAttention.js');
  const card = syncTutorialFlightCard(B.state, document, null);
  await raf();
  const shown = document.getElementById('sf-tutorial-flight-card');
  if (shown) B.el(shown.closest('.sf-stage__item') || shown);
  return shown && !shown.hidden ? 'tutorial card up' : `tutorial card did not open (${card ? 'returned hidden' : 'not the moment'})`;
});

KINDS.set('prompt-inspection', async (B) => {
  await stage(B);
  flownBefore(B);
  const { createPromptDeck } = await import('../src/ui/promptDeck.js');
  const { createLawfulInspectionPrompt } = await import('../src/ui/lawfulInspectionPrompt.js');
  const deck = createPromptDeck(B.ctx);
  const prompt = createLawfulInspectionPrompt({ state: B.state, bus: B.bus });
  B.bus.emit('lawfulInspection:offered', { id: 'case-1', patrolWorldRecordId: 'rec-1', deadlineAt: B.state.simTime + 30, hasIllicit: true });
  await raf();
  B.release(() => { prompt.destroy(); deck.destroy(); });
  const card = document.querySelector('#sf-prompt-deck .sf-prompt');
  if (card) B.el(card);
  return card ? 'inspection prompt up' : 'inspection prompt did not open';
});

KINDS.set('prompt-tow', async (B) => {
  await stage(B);
  flownBefore(B);
  const { createPromptDeck } = await import('../src/ui/promptDeck.js');
  const { stuckTowPrompt } = await import('../src/ui/stuckTowPrompt.js');
  const deck = createPromptDeck(B.ctx);
  stuckTowPrompt.init({ state: B.state, bus: B.bus });
  B.bus.emit('world:stuckTowOffer', { quotedCr: 180, stationName: 'Helios Station', stuckS: 14 });
  await raf();
  B.release(() => deck.destroy());
  const card = document.querySelector('#sf-prompt-deck .sf-prompt');
  if (card) B.el(card);
  return card ? 'tow prompt up' : 'tow prompt did not open';
});

KINDS.set('prompt-recovery', async (B) => {
  await stage(B);
  flownBefore(B);
  const { createPromptDeck } = await import('../src/ui/promptDeck.js');
  const { createRecoveryEncounterPrompt } = await import('../src/ui/recoveryEncounterPrompt.js');
  const deck = createPromptDeck(B.ctx);
  const prompt = createRecoveryEncounterPrompt({ state: B.state, bus: B.bus });
  // The no-survivor decision readout recoveryEncounter emits (publicReadout): RESCUE is
  // disabled, cancel BLACK BOX must print/answer 0, and STRIP must keep its old key 7.
  B.bus.emit('recovery:decisionReady', {
    recoveryId: 'recovery:bench-wreck', phase: 'decision', sectorId: B.state.world?.currentSectorId || 'sector_ceres_belt',
    entityId: 2, pos: { x: 0, z: 0 }, classification: 'freighter', condition: 'no_life_signs',
    conditionLabel: 'DISABLED FREIGHTER', ownership: 'unclaimed', legalStatus: 'salvage',
    hasSurvivor: false, poweredSurprise: null, hazard: null, hazardRemaining_s: null,
    stabilization: 1, stabilizationMode: 'station_keeping', stabilizeRequired_s: 6,
    retryReason: null, committedChoice: null, towClear_wu: 260,
  });
  await raf();
  B.release(() => { prompt.destroy(); deck.destroy(); });
  const card = document.querySelector('#sf-prompt-deck .sf-prompt');
  if (card) B.el(card);
  return card ? 'wreck recovery prompt up' : 'wreck recovery prompt did not open';
});

for (const field of [false, true]) KINDS.set(field ? 'prompt-rig-field' : 'prompt-rig-bench', async (B) => {
  const { createPromptDeck } = await import('../src/ui/promptDeck.js');
  const { createRigWorkshopPresentation } = await import('../src/features/rigWorkshop/presentation.js');
  const deck = createPromptDeck(B.ctx);
  const presentation = createRigWorkshopPresentation({ state: B.state, bus: B.bus, getDeck: () => deck });
  B.release(() => { presentation.destroy(); deck.destroy(); });
  const { createRigWorkshopSystem } = await import('../src/features/rigWorkshop/runtime.js');
  const system = createRigWorkshopSystem();
  const partIds = [1, 2, 3, 4, 5, 6];
  const pos = { x: 0, z: 0 };
  const entities = new Map(partIds.map(id => [id, { pos, mass: 12, hull: 100, hullMax: 100 }]));
  entities.set(0, { pos });
  system.bus = B.bus;
  system._sequence = 0;
  system.state = { mode: 'flight', world: { currentSectorId: 'yard' }, playerId: 0, entities,
    rigWorkshop: { bench: { pos: field ? { x: 900, z: 0 } : pos, sectorId: 'yard' }, stock: 8, jobs: {},
      rigs: [{ id: 'loan', name: 'Tin Hand', partIds, connections: [] }] } };
  if (field) system._showField(); else system._showBench();
  await raf();
  if (field) {
    const face = document.querySelector('#sf-prompt-deck .sf-prompt');
    if (face) B.el(face);
    return face ? 'rig field card up' : 'rig field card did not open';
  }
  // Page 2 through the real keyboard route a player uses (MORE on 9), so the still photographs
  // what pressing 9 shows, not a hand-set UI field.
  document.dispatchEvent(new KeyboardEvent('keydown', { key: '9', code: 'Digit9', bubbles: true, cancelable: true }));
  await raf();
  const card = document.querySelector('#sf-prompt-deck .sf-prompt');
  if (card) B.el(card);
  const read = (id) => card?.querySelector(`[data-choice-id="${id}"] .sf-prompt__key`)?.textContent || '-';
  const more = card?.querySelector('.sf-prompt__choice--more .sf-prompt__key')?.textContent || '-';
  return card
    ? `rig bench page 2 (Power ${read('power')}, Repair ${read('care')}, Choose machine ${read('rigs')}, MORE ${more})`
    : 'rig bench card did not open';
});

KINDS.set('first-use', async (B) => {
  // A first-use hint anchored to a body in the world (one anchored only to the pilot is a receipt).
  B.bus.emit('hud:firstUse', { text: 'LATCH · F', verbId: 'latch', entityId: 14 });
  advance(B, 0.1);
  const hint = document.querySelector('#hud .sf-firstuse');
  if (hint) B.el(hint);
  return hint && !hint.hidden ? 'first-use hint up' : 'first-use hint hidden';
});

KINDS.set('focus-loss', async (B) => {
  const { setFocusPausePlate } = await import('../src/ui/focusPausePlate.js');
  setFocusPausePlate(true);
  await raf();
  B.release(() => setFocusPausePlate(false));
  const plate = document.getElementById('sf-focus-pause');
  if (plate) B.el(plate);
  return plate ? 'focus-loss plate up' : 'focus-loss plate did not open';
});

KINDS.set('world-hold', async (B) => {
  const { prepareWorldHoldPicture, clearWorldHoldPlate } = await import('../src/ui/focusPausePlate.js');
  prepareWorldHoldPicture(true);
  await raf();
  B.release(() => clearWorldHoldPlate());
  const plate = document.getElementById('sf-world-hold');
  if (plate) B.el(plate);
  return plate ? 'world hold plate up' : 'world hold plate did not open';
});

// ── Contact hail (the HAIL chip and its prompt) ───────────────────────────────────────────────
// The Hitch ticket's moment, photographed in two states. The chip state is the real one: nothing
// selected, one answering trader in range, and the chip lights through hailTarget.js's
// nearest-contact watch — the same code path the ticket's "tap HAIL" teaches. The offer state is
// the channel the tap opens: the scanner's own availability and offer builders answer, and the
// prompt seats in the Stage the way a tap does.

/** The answering trader in hail range: team 2 + passive + hauler, the shape contactKind() reads. */
function benchHailContact(state) {
  const contact = {
    id: 7702, type: 'ship', alive: true, team: 2, radius: 14,
    pos: { x: 260, y: 0, z: -140 }, vel: { x: 0, y: 0, z: 0 },
    data: {
      defId: 'ship_kestrel', callsign: 'CUTTER TERN', trafficRole: 'hauler',
      jobId: 'job_bench_salvor',
      cargoManifest: { lines: [{ commodityId: 'cmdty_ore_iron', qty: 6 }], totalQty: 6 },
      ai: { passive: true, archetype: 'fleeing_trader' },
    },
  };
  state.entities.set(contact.id, contact);
  if (!state.entityList.some((entity) => entity && entity.id === contact.id)) state.entityList.push(contact);
  // A cargo scanner on the player's ship, so the trader's manifest answer is real (same fit the
  // comms-radial still uses).
  const activeShip = state.player.ownedShips?.[state.player.activeShipIndex || 0];
  if (activeShip) {
    activeShip.fittings = ['wpn_autocannon_s', null, null, null, null, 'mod_cargo_scanner_s', 'mod_thruster_stock_s'];
  }
  return contact;
}

/** Calm attention for the hail stills: the bench flight seed parks hostile RAIDER VEE-TWO inside weapons
 *  range, the HUD flips to `fight`, and the fight rule hides the utility row unless the chip carries a
 *  ticket. Mirror tools/ui-bench.js calmBenchMode: raider far away, AI target cleared, a quiet clock. */
function benchCalmAttention(state) {
  state.simTime = 240;
  const raider = state.entities.get(13);
  if (raider) {
    raider.pos = { x: 4200, y: 0, z: 4200 };
    if (raider.data?.ai) { delete raider.data.ai.targetId; raider.data.ai.state = 'patrol'; }
  }
}

/** Proof the chip is on the glass: a non-empty rect and no display:none on it or any ancestor. A class
 *  or a parent alone proved nothing (the chip sat in a hidden row and the status still read "ready"). */
function chipPainted(chip) {
  if (!chip || typeof chip.getBoundingClientRect !== 'function') return false;
  const rect = chip.getBoundingClientRect();
  if (!(rect.width > 0 && rect.height > 0)) return false;
  for (let node = chip; node && node.nodeType === 1; node = node.parentElement) {
    if (getComputedStyle(node).display === 'none') return false;
  }
  return true;
}

/** Drive the HUD's frames across real seconds: chip adoption answers to the readouts metronome
 *  (5 Hz) inside the shared frame-task scheduler and fires on every TENTH of its ticks — the
 *  HUD's own mount burst already consumed tick one before this overlay's chip existed, so the
 *  drive must span at least ten more readouts intervals (~2 s) before adoption lands. Frames
 *  fired in one tight burst never let the wall clock advance, and the chip would stay unadopted. */
async function hailAdoptFrames(B, passes = 28) {
  for (let i = 0; i < passes; i++) {
    await new Promise((resolve) => setTimeout(resolve, 150));
    try { B.benchHud?.frame?.(1 / 60); } catch { /* a still */ }
  }
}

KINDS.set('hail-chip', async (B) => {
  flownBefore(B);
  quietVoice(B);
  const { createContactHailPrompt } = await import('../src/ui/contactHailPrompt.js');
  benchCalmAttention(B.state);
  benchHailContact(B.state);
  B.state.player.targetId = null;
  B.state.player.aimLead = null;
  const prompt = createContactHailPrompt(B.ctx);
  B.release(() => prompt.destroy());
  // The chip's watch probes the nearest contact on its own cadence; two ticks past one probe step
  // light it. Then the HUD's frames — spread over real time — adopt the chip into the utility row.
  B.state.simTime = (Number(B.state.simTime) || 0) + 0.3;
  prompt.tick();
  B.state.simTime = (Number(B.state.simTime) || 0) + 0.3;
  prompt.tick();
  await hailAdoptFrames(B);
  const chip = document.getElementById('sf-contact-hail');
  if (chip) B.el(chip);
  const ready = chip && !chip.hidden && chip.classList.contains('sf-contact-hail--ready');
  const painted = chipPainted(chip?.querySelector('.sf-contact-hail__button'));
  const inRow = !!chip?.closest('.sf-visor-utility-row, .sf-commtape');
  if (!ready) return 'hail chip did not light (no answering contact in range)';
  if (!painted) return 'hail chip is lit but NOT painted (zero rect or a display:none ancestor): the still would not show it';
  return inRow ? 'hail chip ready, adopted, painted' : 'hail chip ready, painted, NOT adopted (still in .sf-leftcontext)';
});

KINDS.set('hail-offer', async (B) => {
  await stage(B);
  flownBefore(B);
  quietVoice(B);
  const { createContactHailPrompt } = await import('../src/ui/contactHailPrompt.js');
  const { contactHailAvailability, createContactHailOffer, CONTACT_HAIL_REQUEST_TTL_S } =
    await import('../src/data/contactHail.js');
  benchCalmAttention(B.state);
  const contact = benchHailContact(B.state);
  // The chip's write before its request (selectHailTarget): the scanner reads the new selection.
  B.state.player.targetId = contact.id;
  B.state.player.aimLead = null;
  const prompt = createContactHailPrompt(B.ctx);
  B.release(() => prompt.destroy());
  const now = (Number(B.state.simTime) || 0) + 0.3;
  B.state.simTime = now;
  const availability = contactHailAvailability(B.state);
  B.bus.emit('contactHail:availability', availability);
  const offer = availability?.enabled
    ? createContactHailOffer(B.state, availability, 'bench-hail-1', now + CONTACT_HAIL_REQUEST_TTL_S) : null;
  if (offer) B.bus.emit('contactHail:offer', offer);
  await hailAdoptFrames(B);
  prompt.tick();
  const panel = document.querySelector('.sf-contact-hail__panel');
  const chip = document.getElementById('sf-contact-hail');
  const ready = chip && !chip.hidden && chip.classList.contains('sf-contact-hail--ready')
    && chipPainted(chip.querySelector('.sf-contact-hail__button'));
  if (panel && !panel.hidden) B.el(panel.closest('.sf-stage__item') || panel);
  else if (ready) B.el(chip);
  if (!availability?.enabled) return `contact did not answer (${availability?.reason || 'no availability'})`;
  if (!offer) return 'contact answered but the offer builder returned nothing';
  return panel && !panel.hidden
    ? (ready ? 'hail channel open, chip ready' : 'hail channel open, chip NOT ready')
    : 'hail offer did not open the panel';
});

// ── Docked ────────────────────────────────────────────────────────────────────────────────────

KINDS.set('trade-cleared', async (B) => {
  // The station's trade strip (stationApp showReceipt): a sale clears while the pilot stands at the counter.
  B.bus.emit('economy:tradeCompleted', { commodityId: 'cmdty_ore_iron', side: 'sell', qty: 12, total: 240, stationId: 'station_helios', receiptId: 'bench-trade-1' });
  await raf();
  const strip = document.querySelector('.sx-receipt');
  if (strip) B.el(strip);
  return strip && !strip.hidden ? `trade strip up (${strip.className})` : 'trade strip did not open';
});

/** Mount one overlay. `B` is the bench's live handles: ctx, state, bus, the HUD, and three hooks —
 *  release(fn) to tear the overlay down, el(node) to name what the still is of, done(status). */
export async function mountOverlay(kind, B) {
  const run = KINDS.get(kind);
  if (!run) return null;
  return run(B);
}
