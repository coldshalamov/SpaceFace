// Frame bench selection (fh2-perf-frame-bench): the `time` command's fixed stills and the
// brief's swarm-r1-t900 name for the round-1 still. The bench itself is proven by running the
// live command; this pins only the id plumbing that needs no browser.
import test from 'node:test';
import assert from 'node:assert/strict';
import { TIME_IDS, TIME_ID_ALIASES, stillForTimeId, stillViewConfig, timeStillsFor } from '../scripts/engine/world-stills.mjs';
import { configureStillVideo } from '../scripts/engine/world-stills/flight.mjs';

test('art previews keep the requested scene pixels through flight configuration', () => {
  for (const [options, env, target] of [[{}, {}, 1080], [{ resolution: '900' }, {}, 900],
    [{}, { WS_RESOLUTION: '720' }, 720], [{ resolution: 'native' }, { WS_RESOLUTION: '720' }, 'native']]) {
    const { viewport, flags } = stillViewConfig('show', {}, options, env);
    assert.deepEqual(viewport, { width: 1920, height: 1080 });
    const settings = { video: {} };
    configureStillVideo(settings, flags);
    assert.equal(settings.video.resolution, target);
  }
  assert.deepEqual(stillViewConfig('check', {}), { flags: {}, viewport: { width: 1280, height: 720 } });
  assert.deepEqual(stillViewConfig('show', { resolution: '720' }, {}, { WS_VIEWPORT: '1440x810' }),
    { flags: { resolution: '720' }, viewport: { width: 1440, height: 810 } });
  assert.throws(() => stillViewConfig('show', {}, { resolution: '960' }), /resolution/);
});

test('the fixed bench ids are the brief four, in run order', () => {
  assert.deepEqual([...TIME_IDS], ['foundry-r12-t300', 'foundry-r12-t700', 'foundry-r1-t900', 'adv-helios-traffic-t800']);
  assert.deepEqual(timeStillsFor(null).map((s) => s.id), [...TIME_IDS]);
});

test('the brief swarm-r1-t900 name resolves to the round-1 still', () => {
  assert.equal(TIME_ID_ALIASES['swarm-r1-t900'], 'foundry-r1-t900');
  assert.equal(stillForTimeId('swarm-r1-t900').id, 'foundry-r1-t900');
  assert.equal(stillForTimeId('foundry-r12-t700').id, 'foundry-r12-t700');
  assert.equal(stillForTimeId('no-such-still'), null);
});

test('an unknown bench id fails loudly instead of benching nothing', () => {
  assert.throws(() => timeStillsFor('no-such-still'), /unknown still id/);
  assert.deepEqual(timeStillsFor('foundry-r12-t700').map((s) => s.id), ['foundry-r12-t700']);
});
