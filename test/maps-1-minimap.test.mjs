// MAPS-1 — unified tactical flight minimap contracts:
//   - one glyph per enemy JOB (03_COMBAT 9A: Rush, Burst, Reach, Wall, Skirmish, Deny, Seize, Source),
//     read from src/data/enemyJobs.js; kinds the table does not list classify from their own data
//   - labels fit whole or become a role word, never clipped, never an ellipsis
//   - breathing range (tightens in fight, eases wider with speed, tactical/survey toggle in both modes)
//   - live gun range and Line reach rings
//   - human m/km units only (no 'u')
//   - collision-free label solver (drops lower-priority label instead of overlapping)
//   - chamfered rim intersection for off-edge pins & objective bearing notch
//   - static & room offscreen layer caching (zero rebuilds at steady pose; rebuilds on range/sector change)
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  CONTACT_JOB_ORDER,
  CONTACT_JOB_PALETTE,
  CONTACT_ROLE_GLYPHS,
  TACTICAL_MAP_PALETTE,
  classifyContactRole,
  drawRoleGlyph,
  formatMinimapDistance,
  isBossContact,
  sanitizeMapLabel,
  solveMinimapLabelPlacement,
} from '../src/ui/map/tacticalMapGrammar.js';
import { ENEMY_JOBS } from '../src/data/enemyJobs.js';
import { contactDisplayName, createChartMinimap, intersectChamferRim, isRockRecord, resolveContactCaption } from '../src/ui/chart/chartMinimap.js';
import { gunRangeForEntity, resolveMinimapTargetRange } from '../src/ui/chart/chartMinimap.js';
import { lineReachForEntity } from '../src/ui/line/model.js';

test('every fighting kind draws by its job, with a distinct hue per job off the reserved channels', () => {
  for (const job of CONTACT_JOB_ORDER) {
    assert.ok(CONTACT_ROLE_GLYPHS[job], `missing glyph for job ${job}`);
    assert.match(CONTACT_JOB_PALETTE[job], /^#[0-9a-f]{6}$/i, `job ${job} has a hue`);
  }
  for (const role of ['civilian', 'station', 'gate', 'loot', 'wreck']) assert.ok(CONTACT_ROLE_GLYPHS[role]);
  const hues = CONTACT_JOB_ORDER.map((job) => CONTACT_JOB_PALETTE[job].toLowerCase());
  assert.equal(new Set(hues).size, hues.length, 'each job has its own hue');
  for (const reserved of ['objective', 'station', 'gate', 'friendly', 'wreck']) {
    assert.ok(!hues.includes(TACTICAL_MAP_PALETTE[reserved].toLowerCase()), `a job hue reuses the ${reserved} channel`);
  }

  // Every row of the job table resolves to that job (law ships and traders are traffic).
  for (const [enemyId, row] of Object.entries(ENEMY_JOBS)) {
    const role = classifyContactRole({ type: 'ship', data: { enemyTypeId: enemyId } });
    assert.equal(role, row.job || 'civilian', `${enemyId} should draw as ${row.job || 'civilian'}`);
  }

  // Kinds the table does not list still classify from their own data, never an id switch.
  assert.equal(classifyContactRole({ type: 'ship', data: { enemyTypeId: 'future_x', aiArchetype: 'sniper' } }), 'reach');
  assert.equal(classifyContactRole({ type: 'ship', data: { enemyTypeId: 'future_x', combatDoctrineId: 'escort_screen' } }), 'deny');
  assert.equal(classifyContactRole({ type: 'ship', data: { enemyTypeId: 'future_x', detonator: { blastRadius: 80 } } }), 'burst');
  assert.equal(classifyContactRole({ type: 'ship', data: { enemyTypeId: 'future_x', role: 'disruptor' } }), 'deny');
  assert.equal(classifyContactRole({ type: 'ship', data: { enemyTypeId: 'future_x', role: 'heavy' } }), 'wall');
  assert.equal(classifyContactRole({ type: 'ship', data: { enemyTypeId: 'future_x', combatJob: 'seize' } }), 'seize');
  assert.equal(classifyContactRole({ type: 'ship', data: { defId: 'ship_kestrel', trafficRole: 'raider' } }), 'skirmish');
  assert.equal(classifyContactRole({ type: 'ship', data: { trafficRole: 'hauler' } }), 'civilian');

  // A boss is its job drawn larger with brackets, not a ninth kind.
  assert.equal(classifyContactRole({ type: 'ship', data: { enemyTypeId: 'mirrorjaw_foreman' } }), 'wall');
  assert.equal(isBossContact({ type: 'ship', data: { enemyTypeId: 'mirrorjaw_foreman' } }), true);
  assert.equal(isBossContact({ type: 'ship', data: { enemyTypeId: 'wasp_swarmer' } }), false);
  assert.equal(isBossContact({ type: 'ship', data: { enemyTypeId: 'future_x', boss: { kind: 'sector' } } }), true);

  assert.equal(classifyContactRole({ type: 'station', data: {} }), 'station');
  assert.equal(classifyContactRole({ type: 'station', data: { isGate: true } }), 'gate');
  assert.equal(classifyContactRole({ type: 'pickup', data: {} }), 'loot');
  assert.equal(classifyContactRole({ type: 'wreck', data: {} }), 'wreck');
});

test('labels fit whole or become a plain role word; nothing is clipped or ends in an ellipsis', () => {
  const freighter = { type: 'ship', data: { callsign: 'Relief-Freighter Charon Nine', trafficRole: 'hauler' } };
  assert.equal(contactDisplayName(freighter, 'civilian'), 'Freighter');
  assert.equal(contactDisplayName({ type: 'ship', data: { callsign: 'Bruiser Brawler' } }, 'wall'), 'Bruiser Brawler');
  assert.equal(contactDisplayName({ type: 'ship', data: {} }, 'reach'), 'Sniper');
  assert.equal(contactDisplayName({ type: 'station', data: { name: 'Helios Station' } }, 'station'), 'Helios Station');
  for (const label of [contactDisplayName(freighter, 'civilian'), sanitizeMapLabel('Recover the mass sample from the marked rock', 22)]) {
    assert.doesNotMatch(label, /…|\.\.\./);
  }
  assert.equal(sanitizeMapLabel('Helios Trade Hub', 22), 'HELIOS TRADE HUB');
  assert.equal(sanitizeMapLabel('Recover the mass sample from the marked rock', 22), 'OBJECTIVE');
  assert.equal(sanitizeMapLabel('Tala Rook · Receiving cargo at the dock', 22), 'TALA ROOK');
});

test('the one contact caption names the nearest hostile in a fight, and still says Traffic in calm flight', async () => {
  const { formatDistance } = await import('../src/ui/units.js');
  const row = (id, words, distWorld, hostile = false) => ({ id, words, distWorld, hostile });
  const traffic = row(7, 'Traffic', 152);
  const hauler = row(8, 'Freighter', 640);
  const wasp = row(9, 'Wasp', 410, true);
  const sniper = row(10, 'Sniper', 980, true);

  // A fight: traffic is nearest, but the caption leads with the enemy's name and range in metres.
  const fight = resolveContactCaption([traffic, hauler, wasp, sniper]);
  assert.equal(fight.id, wasp.id, 'the nearest hostile takes the caption over closer traffic');
  assert.equal(formatDistance(fight.distWorld), '410 m', 'the caption prints the shared m/km distance');

  // Calm flight with no hostile on the scope: traffic still reads Traffic.
  assert.equal(resolveContactCaption([traffic, hauler]).id, traffic.id);

  // A named traffic contact does not outrank an enemy either: with nothing hovered or selected the
  // nearest hostile owns the caption. Only an explicit pick (cursor or lock) can take it back.
  assert.equal(resolveContactCaption([hauler, sniper]).id, sniper.id, 'the nearest hostile leads');

  // Cursor and selection lead when they name something other than bare traffic.
  assert.equal(resolveContactCaption([hauler, sniper], { hoverRow: hauler }).id, hauler.id);
  assert.equal(resolveContactCaption([traffic, sniper], { hoverRow: traffic }).id, sniper.id,
    'hovering bare traffic while an enemy is drawn still names the enemy');
  assert.equal(resolveContactCaption([traffic, sniper], { targetId: sniper.id }).id, sniper.id);

  // A Swarm traffic contact has no caption words at all, so it never becomes a row in the first place:
  // the minimap's own words for one are empty and the resolver ignores an empty row.
  assert.equal(contactDisplayName({ data: { trafficRole: 'hauler' } }, 'civilian', { isSwarm: true }), '');
  assert.equal(resolveContactCaption([row(11, '', 90), sniper]).id, sniper.id);

  // No contacts at all: no caption, never a placeholder word.
  assert.equal(resolveContactCaption([]), null);
});

test('the room only draws rocks: ships returned by a spatial query never become rock marks', () => {
  assert.equal(isRockRecord({ type: 'asteroid', alive: true, pos: { x: 1, z: 2 } }), true);
  assert.equal(isRockRecord({ fieldResident: true, pos: { x: 1, z: 2 } }), true);
  assert.equal(isRockRecord({ type: 'ship', alive: true, pos: { x: 1, z: 2 } }), false);
  assert.equal(isRockRecord({ type: 'asteroid', alive: false, pos: { x: 1, z: 2 } }), false);
});

test('minimap distances print strictly in m or km and never u', () => {
  assert.equal(formatMinimapDistance(0), '0 m');
  assert.equal(formatMinimapDistance(457.4), '457 m');
  assert.equal(formatMinimapDistance(999), '999 m');
  assert.equal(formatMinimapDistance(1000), '1.0 km');
  assert.equal(formatMinimapDistance(4620), '4.6 km');
  assert.equal(formatMinimapDistance(12400), '12 km');
  assert.equal(formatMinimapDistance(-10), '');
  for (const val of [50, 420, 999, 1000, 3600, 12000]) {
    assert.doesNotMatch(formatMinimapDistance(val), /\bu\b/i);
  }
});

test('minimap breathing range tightens in fight, widens with speed, and toggles survey in both modes', () => {
  const advState = { ui: { radarRange: 4000 }, run: { kind: 'adventure', phase: 'inactive' } };
  const advCalmSlow = resolveMinimapTargetRange(advState, { attention: 'calm', expanded: false, speed: 0, maxSpeed: 180 });
  const advCalmFast = resolveMinimapTargetRange(advState, { attention: 'calm', expanded: false, speed: 180, maxSpeed: 180 });
  const advFightSlow = resolveMinimapTargetRange(advState, { attention: 'fight', expanded: false, speed: 0, maxSpeed: 180 });
  const advFightFast = resolveMinimapTargetRange(advState, { attention: 'fight', expanded: false, speed: 180, maxSpeed: 180 });
  const advSurvey = resolveMinimapTargetRange(advState, { attention: 'fight', expanded: true, speed: 0, maxSpeed: 180 });

  assert.ok(advCalmFast > advCalmSlow, 'calm range widens with ship speed');
  assert.ok(advFightSlow < advCalmSlow, 'fight attention tightens the minimap');
  assert.ok(advFightFast > advFightSlow, 'fight range still breathes wider with speed');
  assert.ok(advSurvey > advCalmFast, 'survey toggle widens past standard range');

  // A fight is read at the ship's own gun range: the gun ring lands just inside the scope ring.
  for (const gunRange of [420, 650]) {
    const fight = resolveMinimapTargetRange(advState, { attention: 'fight', speed: 0, gunRange });
    assert.ok(gunRange / fight > 0.85 && gunRange / fight <= 1, `gun ring sits near the scope edge (gun ${gunRange}, range ${fight})`);
  }

  const swarmState = { ui: { radarRange: 4000 }, run: { kind: 'survival', ruleset: 'swarm', phase: 'active' } };
  const swarmTactical = resolveMinimapTargetRange(swarmState, { attention: 'fight', expanded: false, speed: 0, maxSpeed: 180, gunRange: 420 });
  const swarmFast = resolveMinimapTargetRange(swarmState, { attention: 'fight', expanded: false, speed: 180, maxSpeed: 180, gunRange: 420 });
  const swarmSurvey = resolveMinimapTargetRange(swarmState, { attention: 'fight', expanded: true, speed: 0, maxSpeed: 180 });

  // Swarm is always a fight: its tactical range is the gun range, so a 420 m gun reads under 600 m.
  assert.ok(swarmTactical <= 600, `Swarm tactical follows the gun range (${swarmTactical})`);
  assert.ok(swarmFast > swarmTactical, 'Swarm range eases wider with speed');
  assert.ok(swarmSurvey >= swarmTactical * 1.8, 'Swarm survey toggle expands cleanly');
});

test('live gun range and Line reach helpers follow fitted ship loadout', () => {
  const basePlayer = {
    data: {
      weapons: [{ range: 820 }],
      derived: { tetherSpoolMult: 1 },
    },
  };
  assert.equal(gunRangeForEntity(basePlayer), 820);
  assert.equal(lineReachForEntity({}, basePlayer), 390);

  basePlayer.data.derived.tetherSpoolMult = 1.5;
  assert.equal(lineReachForEntity({}, basePlayer), 585);
});

test('collision solver keeps labels inside the chamfered frame and drops colliding lower-priority labels', () => {
  const bounds = { width: 320, height: 190, margin: 8, chamfer: 14, markRadius: 10 };
  const occupied = [{ x: 145, y: 80, w: 30, h: 30 }];
  const first = solveMinimapLabelPlacement({ x: 100, y: 95 }, 92, 20, occupied, bounds);
  assert.ok(first, 'first priority label places cleanly');
  assert.ok(first.x >= 8 && first.y >= 8 && first.x + first.w <= 312 && first.y + first.h <= 182);

  // Fill every area around a crowded corner so a second label has nowhere to fit -> must drop (null)
  const crowded = [
    { x: 0, y: 0, w: 320, h: 190 },
  ];
  const dropped = solveMinimapLabelPlacement({ x: 100, y: 95 }, 80, 18, crowded, bounds);
  assert.equal(dropped, null, 'lower-priority label drops cleanly instead of overlapping');
});

test('chamfer rim intersection lands on the octagon perimeter including diagonal corners', () => {
  const w = 360;
  const h = 200;
  const cut = 15;
  const right = intersectChamferRim(w / 2, h / 2, 1, 0, w, h, 8, cut);
  assert.ok(Math.abs(right.x - (w - 8)) < 0.01 && Math.abs(right.y - h / 2) < 0.01);

  const corner = intersectChamferRim(w / 2, h / 2, 1, 1, w, h, 8, cut);
  assert.ok(corner.x <= w - 8 && corner.y <= h - 8);
  // Must respect the 45-degree chamfer bevel (not extend into the cut corner)
  assert.ok((w - corner.x) + (h - corner.y) >= cut - 0.5);
});

function minimapFixture(overrides = {}) {
  const noop = () => {};
  const fakeCtx = () => ({
    save: noop, restore: noop, clearRect: noop, fillRect: noop, strokeRect: noop,
    beginPath: noop, closePath: noop, moveTo: noop, lineTo: noop, arc: noop,
    quadraticCurveTo: noop, rect: noop, clip: noop, fill: noop, stroke: noop,
    translate: noop, rotate: noop, scale: noop, setTransform: noop, setLineDash: noop,
    drawImage: noop, strokeText: noop, fillText: noop,
    measureText: (t) => ({ width: String(t || '').length * 7 }),
    createRadialGradient: () => ({ addColorStop: noop }),
    createConicGradient: () => ({ addColorStop: noop }),
    createPattern: () => ({}),
    ...overrides,
  });
  const fakeDoc = {
    createElement() {
      return {
        width: 0, height: 0, className: '',
        setAttribute: noop, addEventListener: noop, removeEventListener: noop,
        getContext: fakeCtx,
        getBoundingClientRect: () => ({ left: 0, top: 0, width: 360, height: 204 }),
      };
    },
  };

  const mm = createChartMinimap(fakeDoc, 1, noop);
  return { mm, fakeCtx };
}

test('Adventure pins southern contacts on the glass rim, with no colour key painted over them', () => {
  const pins = [];
  const words = [];
  const { mm } = minimapFixture({
    fillText(text) { words.push(String(text)); },
    translate(x, y) { if (x === 180 && y > 120) pins.push(y); },
  });
  const south = { id: 2, type: 'ship', pos: { x: 0, z: -600 }, data: {} };
  mm.paint({
    player: { id: 1, pos: { x: 0, z: 0 } }, range: 600, nowMs: 1000,
    hostile: [{ entity: south, distanceSq: 600 ** 2 }],
    courses: [{ pos: south.pos }],
    reducedMotion: true, isSwarm: false,
  });
  assert.ok(pins.length, 'the off-edge hostile still has a bearing');
  assert.ok(Math.max(...pins) + 8 < 204, 'the pin stays inside the 204 px glass');
  // The hostile / friendly / cargo key lives on the range button's tip, not over the contacts.
  assert.equal(words.includes('HOSTILE'), false);
  mm.dispose();
});

test('flightMinimap caches static and room offscreen layers across steady draws and rebuilds on range/sector change', () => {
  const { mm, fakeCtx } = minimapFixture();
  const basePayload = {
    player: { id: 1, pos: { x: 0, z: 0 }, vel: { x: 20, z: 0 }, rot: 0 },
    range: 600,
    gunRange: 420,
    lineReach: 390,
    objective: { label: 'Beacon', waypointPos: { x: 900, z: 0 }, cueOwner: {} },
    infrastructure: [],
    neutral: [],
    hostile: [{ entity: { id: 2, type: 'ship', pos: { x: 140, z: 60 }, vel: { x: -30, z: 10 }, rot: 1, data: { enemyTypeId: 'lancer_sniper' } }, distanceSq: 23200 }],
    offRangeHostiles: [],
    ghosts: [],
    courses: [],
    rocks: [{ id: 10, type: 'asteroid', pos: { x: 80, z: -40 }, radius: 28, alive: true }],
    roomWalls: [],
    mines: [],
    activeFields: [],
    staticHazards: [],
    heatZone: null,
    targetId: 2,
    blind: false,
    reducedMotion: false,
    nowMs: 1000,
    sectorId: 'sector_helios_prime',
    asteroidVersion: 1,
    isSwarm: true,
    expanded: false,
  };

  mm.paint(basePayload);
  mm.paint({ ...basePayload, nowMs: 1050 });
  mm.paint({ ...basePayload, nowMs: 1100, player: { ...basePayload.player, pos: { x: 40, z: 25 } } });
  let stats = mm.getStats();
  assert.equal(stats.drawCalls, 3);
  assert.equal(stats.staticRebuilds, 1, 'static frame+rings layer stays cached across consecutive 20 Hz draws');
  assert.equal(stats.roomRebuilds, 1, 'oversized scrolling room cache avoids rebuilding during normal flight drift');

  // Changing range rebuilds static & room layers once
  mm.paint({ ...basePayload, range: 1120, nowMs: 1150 });
  stats = mm.getStats();
  assert.equal(stats.staticRebuilds, 2, 'range change rebuilds static layer');
  assert.equal(stats.roomRebuilds, 2, 'range change rebuilds room layer');

  // Changing sector rebuilds room layer without unnecessarily rebuilding static layer
  mm.paint({ ...basePayload, range: 1120, sectorId: 'sector_ceres_belt', nowMs: 1200 });
  stats = mm.getStats();
  assert.equal(stats.staticRebuilds, 2, 'same range keeps static layer cached');
  assert.equal(stats.roomRebuilds, 3, 'sector change rebuilds room layer');

  // Drawing every glyph across all 3 stances succeeds cleanly without throwing
  const g = fakeCtx();
  for (const role of Object.keys(CONTACT_ROLE_GLYPHS)) {
    for (const stance of ['hostile', 'friendly', 'neutral']) {
      drawRoleGlyph(g, role, stance, 40, 40, 0.5, { color: '#ff5038', alpha: 0.9 });
    }
  }
  mm.dispose();
});

test('solveMinimapLabelPlacement always places an off-edge rim objective near a top-right corner at 1280x720', () => {
  const occupied = [
    { x: 143, y: 78, w: 30, h: 30 }, // player center
    { x: 142, y: 2, w: 32, h: 24 },  // top-center N mark
    { x: 239, y: 161, w: 72, h: 22 }, // bottom-right range
  ];
  const placed = solveMinimapLabelPlacement({ x: 245, y: 6.5 }, 144, 20, occupied, {
    width: 317,
    height: 187,
    margin: 8,
    chamfer: 11,
    markRadius: 11,
  });
  assert.ok(placed, 'rim-pinned objective near top-right corner must still find a clean collision-free label slot');
  assert.ok(placed.x >= 8 && placed.x + placed.w <= 309, 'placed inside horizontal frame bounds');
  assert.ok(placed.y >= 8 && placed.y + placed.h <= 179, 'placed inside vertical frame bounds');
});
