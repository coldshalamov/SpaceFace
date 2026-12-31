import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { barRumourFor } from '../src/data/barRumours.js';
import { escapeHtml } from './fixtures/authored-contact-labels.mjs';

test('the room offers a chart before the first question, even without an expedition', () => {
  const source = readFileSync(new URL('../src/ui/station/screens/bar.js', import.meta.url), 'utf8');
  const start = source.indexOf('  function barRumourHtml(');
  const stage = source.slice(source.indexOf('  function renderStage('), source.indexOf('  /** A fresh line is typed'));
  assert.match(stage, /barRumourHtml\(state\)[\s\S]*sx-talk__choices/);
  const room = {
    barRumourFor, escapeHtml, saidText: null, pendingBarRumour: null,
    sid: () => 'station_helios', stationControlAttrs: () => '', stationControlLabel: () => 'Chart',
  };
  const render = runInNewContext(source.slice(start, source.indexOf('\n  }', start) + 4) + '\nbarRumourHtml', room);
  const rumour = barRumourFor(room.sid(), 0);
  const html = render({ simTime: 0 });
  assert.ok(html.includes(escapeHtml(rumour.line)));
  assert.ok(html.includes(`data-expedition-sector="${rumour.sectorId}"`));
  assert.ok(html.includes(`aria-label="Chart ${escapeHtml(rumour.placeName)}"`));
  room.saidText = rumour.line;
  room.pendingBarRumour = rumour;
  assert.ok(!render({}).includes(escapeHtml(rumour.line)));
  room.saidText = null;
  room.sid = () => 'station_nowhere';
  assert.equal(render({}), '');
});
