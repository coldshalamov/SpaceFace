import assert from 'node:assert/strict';
import test from 'node:test';
import { createBus } from '../src/core/eventBus.js';
import { createLoadingPresenter } from '../src/ui/loadingPresenter.js';
import { NEW_GAME_STARTERS } from '../src/data/newGameDefaults.js';
import { LOADING_SCENE_ART } from '../src/ui/loadingPresenter.js';
import { fakeDom } from './helpers/fake-dom.mjs';

test('only a new Adventure shows the 47-A release, the chosen ignition key and cancelled impound fee', t => {
  const bus = createBus();
  const doc = fakeDom();
  const overlay = doc._make('div');
  const percent = doc._make('span');
  const document = { ...doc, getElementById: key => key === 'boot-overlay' ? overlay : null,
    createElement: tag => Object.assign(doc._make(tag), {
      removeChild(child) { this.children.splice(this.children.indexOf(child), 1); child.parentNode = null; },
    }),
    querySelector: key => key === '[data-loading-pct]' ? percent : null };
  const presenter = createLoadingPresenter({ bus, document, state: { mode: 'loading', settings: {} } });
  t.after(() => presenter.destroy());
  const caption = () => overlay.children.find(el => el.className === 'boot-dest__line');
  const picture = () => overlay.children.find(el => el.className === 'boot-dest')
    .children.find(el => el.className.split(' ').includes('boot-dest__art')).src;
  for (const ship of NEW_GAME_STARTERS) {
    bus.emit('game:new', { starter: ship.id, shipId: ship.shipId });
    assert.ok(caption().textContent.includes(ship.name));
    assert.equal(caption().children.find(el => el.tagName.toLowerCase() === 's').textContent, 'Impound fee');
    assert.match(caption().textContent, /Time served/);
    assert.ok(picture().endsWith(LOADING_SCENE_ART.release), 'a new Adventure opens on the 47-A release');
    bus.emit('game:loadingProgress', { id: 'authored-visuals', progress: .5 });
    assert.equal(percent.textContent, '50%');
    assert.equal(caption().textContent.split('Time served').length, 2);
    bus.emit('game:load', { slot: 0 });
    assert.doesNotMatch(caption().textContent, /Impound|Time served|Ignition key/);
    assert.ok(picture().endsWith(LOADING_SCENE_ART.adventure), 'Continue keeps the harbor it returns to');
  }
});
