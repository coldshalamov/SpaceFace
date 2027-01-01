import test from 'node:test';
import assert from 'node:assert/strict';
import { automationArt } from '../src/ui/orrery/automationArt.js';
import { DRONES, TRADERS, BUILDABLE_OUTPOSTS } from '../src/data/automation.js';

test('operating and purchasing screens share one scalable silhouette per machine', () => {
  const shapes = new Set();
  for (const { id } of [...DRONES, ...TRADERS, ...BUILDABLE_OUTPOSTS]) {
    const image = automationArt(id);
    assert.match(image, /^<img class="au-machine" alt=""/);
    const markup = decodeURIComponent(image.split('xml,')[1].split('"')[0]);
    assert.match(markup, /viewBox="-50 -50 100 100"/);
    assert.doesNotMatch(markup, /<text|<script|href=/);
    assert.ok(!shapes.has(markup), id);
    shapes.add(markup);
  }
  assert.equal(automationArt('toString'), '');
  assert.equal(automationArt('unknown'), '');
});
