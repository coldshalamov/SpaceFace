// Tidy 3 (C): the drill header says how well the rock was dug in words a player reads at a glance.
// It pairs the site's daily output with "Dug: grade X", the same label and wording as the rock report,
// never a bare letter next to "Dug".
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { industryChipText } from '../src/ui/asteroid/asteroidScreen.js';
import { industryReadout } from '../src/ui/screens/industryReadout.js';
import { asteroidSites } from '../src/systems/asteroidSites.js';
import { siteSeating } from '../src/systems/siteReport.js';
import { COMMODITIES } from '../src/data/commodities.js';

function makeWorks() {
  const handlers = new Map();
  const bus = {
    on(name, fn) { if (!handlers.has(name)) handlers.set(name, []); handlers.get(name).push(fn); return () => {}; },
    emit(name, payload) { for (const fn of handlers.get(name) || []) fn(payload); },
  };
  const entities = new Map();
  const state = {
    simTime: 0, tick: 0, meta: { seed: 73 }, entities, playerId: 1,
    player: { cargo: { items: { cmdty_regocrete: 80, cmdty_control_unit: 20, cmdty_refined_metals: 30, cmdty_electronics: 20, cmdty_alloys: 30 },
      usedVolume: 0, usedMass: 0, capVolume: 2000, capMass: 4000 } },
    world: { currentSectorId: 'sec_core_alpha' },
    content: { commodities: COMMODITIES },
  };
  const registry = { get: (name) => (name === 'automation' ? { creditPassive: (gross) => Math.round(gross) } : null) };
  const sys = Object.create(asteroidSites);
  sys.init({ state, bus, helpers: { spawnEntity(spec) { const e = { id: 9000 + entities.size, alive: true, ...spec, data: spec.data || {} }; entities.set(e.id, e); return e; } }, registry });
  return { sys, state, entities };
}

test('the drill header labels the dug grade in words through the live projection', () => {
  const h = makeWorks();
  h.entities.set(7001, { id: 7001, type: 'asteroid', alive: true, pos: { x: 0, z: 0 }, radius: 10,
    data: { typeId: 'ast_common_rock', yieldU: 28, drillCleared: [], fieldId: 'field_alpha' } });
  const res = h.sys.commissionFieldAsteroid(7001, 'extractor');
  assert.equal(res.ok, true);
  const projection = h.sys.projection(res.siteId);
  assert.ok(projection && projection.seating, 'the live projection carries seating');
  assert.ok(['A', 'B', 'C', 'D'].includes(projection.seating.grade));
  assert.equal(typeof projection.seating.share, 'number');

  const crest = industryReadout({ sites: [projection] }).crest;
  const chip = industryChipText(projection);
  assert.ok(chip.startsWith(crest), 'the output crest still leads the chip');
  assert.equal(chip, `${crest} · Dug: grade ${projection.seating.grade}`);
  assert.match(chip, / · Dug: grade [ABCD]$/);
  assert.doesNotMatch(chip, /\bDug [ABCD]\b/, 'never a bare letter beside "Dug"');
  assert.doesNotMatch(chip, /undefined|NaN|null/);
});

test('grade D, grade A and no grade all read clearly from production-shaped seating', () => {
  const base = { name: 'Cold Anchor', siteName: 'Cold Anchor', exportRatePerMin: 1.2, machines: [], lanes: [] };
  const withSeating = (seating) => ({ ...base, seating });

  // Real siteSeating output: plain rock only is a poor seat (D), vein on every side is a full seat (A).
  const poor = siteSeating(
    { machines: [{ id: 'm1', defId: 'sm_extractor' }] },
    { m1: { solid: 6, matrix: 4, basalt: 2, ores: {} } },
  );
  assert.equal(poor.grade, 'D');
  assert.equal(poor.share, 0.24);
  const dCrest = industryReadout({ sites: [withSeating(poor)] }).crest;
  const dChip = industryChipText(withSeating(poor));
  assert.equal(dChip, `${dCrest} · Dug: grade D`);
  assert.match(dChip, /Dug: grade D/);
  assert.doesNotMatch(dChip, /\bDug D\b/);

  const full = siteSeating(
    { machines: [{ id: 'm1', defId: 'sm_extractor' }] },
    { m1: { solid: 5, ores: { cmdty_ore_copper: 5 } } },
  );
  assert.equal(full.share, 1);
  assert.equal(full.grade, 'A');
  const aCrest = industryReadout({ sites: [withSeating(full)] }).crest;
  const aChip = industryChipText(withSeating(full));
  assert.equal(aChip, `${aCrest} · Dug: grade A`);
  assert.doesNotMatch(aChip, /\bDug A\b/);

  const none = siteSeating({ machines: [{ id: 'core', defId: 'sm_massline_core' }] }, {});
  assert.equal(none.share, null);
  assert.equal(none.grade, null);
  const noneProj = withSeating(none);
  const noneCrest = industryReadout({ sites: [noneProj] }).crest;
  const noneChip = industryChipText(noneProj);
  assert.equal(noneChip, noneCrest);
  assert.doesNotMatch(noneChip, /Dug|grade/);

  // A projection with no seating block at all, and an empty projection, are equally quiet.
  const bare = { ...base };
  assert.equal(industryChipText(bare), industryReadout({ sites: [bare] }).crest);
  assert.equal(industryChipText(null), '');
  assert.equal(industryChipText(undefined), '');
});
