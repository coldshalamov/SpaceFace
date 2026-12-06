import test from 'node:test';
import assert from 'node:assert/strict';

import { listGamepadFocusables } from '../src/ui/input.js';

// The settings dropdowns draw their closed box with a <button> inside the <select> (settingsControls.js).
// The pad stops on the dropdown; its face is part of it. Counted as a stop of its own the face sat on top
// of its select, took Down, refused focus, and the highlight stalled (2026-12-05).
test('a dropdown is one pad stop: the button it draws its face with is not another', () => {
  const root = { querySelectorAll: () => [select, face, word] };
  const node = (tagName, parentNode, inSelect) => ({
    tagName, parentNode, disabled: false, hidden: false, inert: false, style: {},
    getAttribute: () => null,
    closest: (q) => (q === 'select' ? inSelect : null),
  });
  const select = node('SELECT', root, null);
  select.closest = (q) => (q === 'select' ? select : null);
  const face = node('BUTTON', select, select);
  const word = node('BUTTON', root, null);
  assert.deepEqual(listGamepadFocusables(root), [select, word]);
});
