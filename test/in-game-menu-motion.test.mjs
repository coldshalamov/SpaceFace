import test from 'node:test';
import assert from 'node:assert/strict';
import { installDom } from './helpers/mini-dom.mjs';
import { createStationEffects } from '../src/ui/station/stationEffects.js';
import { createUpgradeBoard } from '../src/ui/swarmUpgradeBoard.js';
import { installUiFeel } from '../src/ui/uiFeel.js';
import { loadCrucibleMeta, saveCrucibleMeta, useCrucibleMetaStorage } from '../src/systems/survivalRecords.js';

function stage(t) {
  const { document: doc, restore } = installDom();
  t.after(restore);
  doc.documentElement.classList.remove('sf-reduce-motion');
  doc.addEventListener = (...args) => doc.body.addEventListener(...args);
  const make = doc.createElement;
  const played = [];
  doc.createElement = tag => {
    const el = make(tag);
    el.animate = () => {
      const animation = { el, addEventListener() {}, cancel() { this.cancelled = true; } };
      played.push(animation);
      return animation;
    };
    return el;
  };
  return { doc, played };
}

test('station doors clear on rapid navigation, hide and reduced settings', t => {
  const { doc } = stage(t);
  const root = doc.body;
  const make = () => doc.createElement('div');
  const effects = createStationEffects({ root, app: make(), dock: make(), body: make(), credits: make(), getState: () => ({}) });
  t.after(() => effects.dispose());
  const shutter = () => root.querySelector('.sx-shutter');
  effects.navigate(false);
  assert.equal(shutter().getAttribute('aria-hidden'), 'true');
  assert.equal(shutter().hasAttribute('data-back'), false);
  effects.navigate(true);
  assert.equal(shutter(), null);
  effects.navigate(true);
  assert.equal(shutter().hasAttribute('data-back'), true);
  effects.hide();
  assert.equal(shutter(), null);
  effects.show();
  for (const pref of ['sf-reduce-motion', 'sf-reduce-flash']) {
    doc.documentElement.classList.add(pref);
    effects.navigate(false);
    assert.equal(shutter(), null);
    doc.documentElement.classList.remove(pref);
  }
  doc.defaultView = { matchMedia: () => ({ matches: true }) };
  effects.navigate(false);
  assert.equal(shutter(), null);
});

test('pilot card tilt uses the fixed hit area and only moves the print', t => {
  const { doc } = stage(t);
  const handlers = new Map();
  doc.addEventListener = (name, fn) => handlers.set(name, fn);
  doc.removeEventListener = name => handlers.delete(name);
  doc.body.innerHTML = '<div id="screens"><button class="pc__card"><span class="pc__plate"></span></button></div>';
  const button = doc.querySelector('.pc__card');
  const plate = button.querySelector('.pc__plate');
  button.getBoundingClientRect = () => ({ left: 100, top: 100, width: 200, height: 400 });
  plate.getBoundingClientRect = () => assert.fail('the tilted print cannot determine its own angle');
  t.after(installUiFeel({ doc }));
  const move = () => handlers.get('pointermove')({ pointerType: 'mouse', target: plate, clientX: 280, clientY: 300 });
  move();
  assert.equal(plate.getAttribute('data-sf-lean'), 'on');
  assert.equal(button.hasAttribute('data-sf-lean'), false);
  doc.documentElement.classList.add('sf-reduce-motion');
  move();
  assert.equal(plate.getAttribute('data-sf-lean'), 'off');
});

test('the stamp follows the paid step, refused purchases move only the price', t => {
  const { doc, played } = stage(t);
  const rows = new Map();
  useCrucibleMetaStorage({ getItem: key => rows.get(key) ?? null, setItem: (key, value) => rows.set(key, value), removeItem: key => rows.delete(key) });
  t.after(() => useCrucibleMetaStorage(null));
  const profile = loadCrucibleMeta();
  profile.scrap.earned = 1430;
  saveCrucibleMeta(profile);
  const board = createUpgradeBoard({ doc, motion: () => true });
  const tile = id => board.el.querySelectorAll('.sf-upg__tile').find(el => el.dataset.upgrade === id);
  const guns = tile('guns');
  guns.click();
  const stamp = played.at(-1);
  assert.equal(stamp.el, guns.querySelector('.sf-upg__pip'));
  assert.equal(stamp.el.dataset.on, 'true');
  const balance = () => board.el.querySelector('.sf-upg__n').textContent;
  assert.equal(balance(), '930');
  tile('card').click();
  assert.equal(stamp.cancelled, true);
  assert.equal(played.at(-1).el, tile('card').querySelector('.sf-upg__price'));
  assert.equal(balance(), '930');
  doc.documentElement.classList.add('sf-reduce-flash');
  const count = played.length;
  tile('repair').click();
  assert.equal(played.length, count);
  assert.equal(balance(), '630');
  board.dispose();
});
