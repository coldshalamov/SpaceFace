import assert from 'node:assert/strict';
import test from 'node:test';
import { createBus } from '../src/core/eventBus.js';
import { createLoadingPresenter } from '../src/ui/loadingPresenter.js';
import { NEW_GAME_STARTERS } from '../src/data/newGameDefaults.js';
import { fakeDom } from './helpers/fake-dom.mjs';

test('only a new Adventure shows the 47-A release docket, the chosen ignition key and cancelled impound fee', t => {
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
  const images = () => caption().children.filter(el => el.tagName.toLowerCase() === 'img');
  const pictures = () => overlay.children.filter(el => el.className === 'boot-dest'
    || /boot-dest__(art|shade)/.test(el.className));
  for (const ship of NEW_GAME_STARTERS) {
    bus.emit('game:new', { starter: ship.id, shipId: ship.shipId });
    assert.ok(caption().textContent.includes(ship.name));
    assert.equal(caption().children.find(el => el.tagName.toLowerCase() === 's').textContent, 'Impound fee');
    assert.match(caption().textContent, /Time served/);
    assert.equal(pictures().length, 0, 'the film stays behind the release docket');
    assert.equal(images().length, 1);
    assert.ok(caption().children[0] === images()[0], 'release art precedes the docket text');
    assert.match(images()[0].src, /47a-release-x3\.webp$/);
    bus.emit('game:loadingProgress', { id: 'authored-visuals', progress: .5 });
    assert.equal(percent.textContent, '16%');
    assert.equal(caption().textContent.split('Time served').length, 2);
    bus.emit('game:load', { slot: 0 });
    assert.equal(images().length, 0, 'Continue clears the release art');
    assert.doesNotMatch(caption().textContent, /Impound|Time served|Ignition key/);
    assert.equal(pictures().length, 0, 'Continue keeps the film too');
  }
});
