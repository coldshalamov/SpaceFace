import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FLIGHT_PASSAGES } from '../src/data/flightPassages.js';
import { WRECK_VAULTS } from '../src/data/wreckVaults.js';
import { chartedFlights, fitFlightBrief, flightBrief } from '../src/ui/chart/flightBrief.js';
import { installDom } from './helpers/mini-dom.mjs';

const zone = site => ({ kind:'zone', sectorId:site.sectorId, id:'zone_' + site.id });

test('every approach drawing follows its actual bends and keel permission, without marking undiscovered cargo', () => {
  const plans = new Set();
  for (const site of [...FLIGHT_PASSAGES, ...WRECK_VAULTS]) {
    const html = flightBrief({}, zone(site));
    const low = site.spans?.length ?? site.walls.filter(w => w[5]).length;
    assert.equal(html.match(/class="gm-fb-bridge"/g)?.length, low, site.name);
    assert.equal(html.match(/class="gm-fb-(wall|bridge|bank)"/g).length, site.bars.length);
    assert.equal(!!site.bank, html.includes('pink plate'));
    assert.ok(!html.includes(site.load[4]) && !html.includes(site.load[5]));
    assert.doesNotMatch(html, /undefined|NaN|Infinity/);
    assert.match(html, /3D Chase/);
    assert.match(html, /Overhead/);
    const drawing = html.match(/<svg[\s\S]*?<\/svg>/)[0];
    if (site.flank) {
      assert.ok(drawing.includes(site.flank.map(([x,z]) => [-x,-z].join(' ')).join(' ')));
      assert.match(html, /20%.*35%/s);
    } else {
      assert.doesNotMatch(html, /% |gm-fb-outer/);
    }
    assert.ok(!plans.has(drawing), site.name);
    plans.add(drawing);
  }
});

test('the ice survey labels both level openings and distinguishes the rise from the dive', () => {
  const site = WRECK_VAULTS.find(s => s.vents);
  const html = flightBrief({}, zone(site));
  for (const { index, side } of site.vents) {
    assert.ok(html.includes(`cx="${-side}" cy="${-site.bars[index][2]}"`));
  }
  assert.match(html, /both gold gaps/);
  assert.match(html, /Start climbing/);
  const flags = { vault_veil_nebula_rise_best_ms: 5230, vault_veil_nebula_mixed_best_ms: 7890 };
  assert.match(flightBrief({ story:{ flags } }, zone(site)), /breach 5\.23s · mixed 7\.89s/);
});

test('a signalling tow shows the optional pursuer until answered, without revealing the cargo', () => {
  const flags = {}, state = { story:{ flags } };
  const offered = [];
  for (const site of [...FLIGHT_PASSAGES, ...WRECK_VAULTS]) {
    const html = flightBrief(state, zone(site));
    if (!html.includes('Optional pursuit')) continue;
    offered.push(site.id);
    assert.match(html, /Scan \(C\) again on a signalling tow/);
    if (site.trap) {
      for (const i of site.trap.bars) {
        const [, x, z] = site.bars[i];
        assert.ok(html.includes(`transform="translate(${-x} ${-z})"`));
      }
    }
    flags[site.id + '_broadcast'] = true;
    assert.doesNotMatch(flightBrief(state, zone(site)), /Optional pursuit/);
  }
  assert.deepEqual(offered.sort(), ['passage_ashfall_reach', 'passage_kepler_scar', 'passage_nyx_march', 'vault_sker_haven']);
});

test('brief respects live steering controls and ignores other targets with similar names', () => {
  const target = zone(FLIGHT_PASSAGES[0]);
  const bindings = { forward:['KeyI'], reverse:['KeyK'], brake:['KeyZ'] };
  const html = flightBrief({ settings:{ controls:{ bindings } } }, target);
  assert.match(html, /I dive.*K climb.*Z brake/);
  assert.equal(flightBrief({}, { ...target, sectorId:'sector_nyx_march' }), '');
  assert.equal(flightBrief({}, { ...target, kind:'station' }), '');
  assert.equal(flightBrief({}, { ...target, id:'zone_hangar' }), '');
});

test('green hoop elevations show the real change of height and keep a separate best', () => {
  for (const site of FLIGHT_PASSAGES) {
    const html = flightBrief({ story: { flags: { [site.id + '_crest_cs']: 314 } } }, zone(site));
    assert.equal(html.includes('Green hoops'), !!site.crest);
    if (!site.crest) continue;
    assert.match(html, /Green hoops · \+50% .*<br>Best 3\.14s/);
    assert.ok(html.includes(site.crestCue));
    for (const [z, y, r] of site.crest) {
      assert.ok(html.includes(`<ellipse cx="${z}" cy="${-y}" rx="11" ry="${r}"`));
    }
  }
});

test('the next visit shows only earned times for this passage and this route', () => {
  const site = FLIGHT_PASSAGES[0], flags = { [site.id + '_flank_cs']:385 };
  const state = { story:{ flags } };
  assert.match(flightBrief(state, zone(site)), /Overhead[\s\S]*Best 3.85s[\s\S]*3D Chase/);
  assert.doesNotMatch(flightBrief(state, zone(FLIGHT_PASSAGES[1])), /Best/);
  flags[site.id + '_dive_cs'] = '<svg>';
  assert.equal(flightBrief(state, zone(site)).match(/Best/g)?.length, 1);
});

test('the first finish reveals a return challenge and each light line keeps its own freight record', () => {
  const site = FLIGHT_PASSAGES[0], flags = {}, state = { story:{ flags } };
  assert.doesNotMatch(flightBrief(state, zone(site)), /Tow trial/);
  flags[site.id + '_dive_cs'] = 497;
  assert.match(flightBrief(state, zone(site)), /Tow trial.*15 t.*mint.*lights half/);
  flags[site.id + '_dive_tow_t'] = 24;
  flags[site.id + '_dive_tow_cs'] = 523;
  flags[site.id + '_flank_tow_t'] = '<svg>';
  flags[site.id + '_flank_tow_cs'] = 93;
  const html = flightBrief(state, zone(site));
  assert.match(html, /3D Chase[\s\S]*Best 4\.97s<br>Tow 24 t · 5\.23s/);
  assert.doesNotMatch(html, /0\.93s/);
  const target = chartedFlights(state, [{ id: site.sectorId }], z => ({ id:z.id }))[0];
  assert.match(target.detail, /1\/2 flown · 24 t tow/);
});

test('the eleven shift entrances offer work and name the bound scanner control', () => {
  const state = { settings:{ controls:{ bindings:{ scanPulse:['KeyP'] } } } };
  const jobs = [...FLIGHT_PASSAGES, ...WRECK_VAULTS]
    .map(site => flightBrief(state, zone(site))).filter(html => html.includes('gm-fb-job'));
  assert.deepEqual(jobs.map(html => /gm-fb-job"><b>([^<]+)/.exec(html)[1]).sort(),
    ['Afterimage', 'Knock Test', 'Night Dispatch', 'Night Dispatch', 'Prime the Beds',
      'Quiet Ward', 'Return to Sender', 'Second Wind', 'Soft Cut', 'Sound Check', 'Thread the Jaw']);
  for (const html of jobs) assert.match(html, /Scan \(P\) at the entrance/);
});

test('the chart remembers both paces, both ends of Night Dispatch and the actual drums struck', () => {
  const state = { story:{ flags:{
    vault_pallas_drift_shift_best_ms: 29324,
    vault_io_reach_quiet_best_ms: 6350, vault_io_reach_loud_best_ms: 2240,
    passage_nereid_shoal_shift_best_ms: 7501,
    passage_phoebe_echo_drums: 0b01001, passage_phoebe_echo_shift_best_ms: 5100,
    passage_eris_margin_shift_best_ms: '<img>',
  } } };
  const list = chartedFlights(state, FLIGHT_PASSAGES.map(s => ({ id:s.sectorId })), (z, sectorId) => ({ id:z.id, sectorId }));
  const byId = id => list.find(r => r.id === 'zone_' + id)?.detail;
  for (const [id, mark] of [
    ['vault_pallas_drift', 'Best 29.32s'], ['vault_io_reach', 'quiet 6.35s · loud 2.24s'],
    ['passage_nereid_shoal', 'Best 7.50s'], ['vault_nereid_shoal', 'Best 7.50s'],
    ['passage_phoebe_echo', '2/5 rung · Best 5.10s'],
  ]) {
    const site = [...FLIGHT_PASSAGES, ...WRECK_VAULTS].find(s => s.id === id);
    assert.ok(flightBrief(state, zone(site)).includes(mark), id);
    assert.ok(byId(id).includes(mark), id);
  }
  assert.doesNotMatch(byId('passage_eris_margin'), /Best|<img>/);
  const cradle = FLIGHT_PASSAGES.find(s => s.id === 'passage_phoebe_echo');
  const drawing = flightBrief(state, zone(cradle));
  assert.deepEqual([...drawing.matchAll(/<circle cx="(\d+)" cy="(-?\d+)" r="15" fill="#ffe085"/g)]
    .map(m => m.slice(1)), [['202', '129'], ['180', '-120']]);
});

test('selecting a flight plan keeps the same working symbol key and restores it when browsing ordinary stations', t => {
  const dom = installDom();
  t.after(() => dom.restore());
  const root = dom.document.createElement('div');
  root.innerHTML = '<div class="gm-right-inspector"><div class="gm-inspector-content"></div><div class="gm-parity-key"></div></div>';
  const key = root.querySelector('.gm-parity-key');
  const content = root.querySelector('.gm-inspector-content');
  content.scrollTop = 340;
  fitFlightBrief(root, true);
  assert.ok(key.parentNode === content);
  assert.equal(content.scrollTop, 0);
  fitFlightBrief(root, false);
  assert.ok(key.parentNode === root.querySelector('.gm-right-inspector'));
  assert.equal(root.querySelectorAll('.gm-parity-key').length, 1);
});
