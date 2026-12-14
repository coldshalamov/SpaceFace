// Pure native settings controls. The screen controller remains the only settings state owner.
// Shared by production and isolated browser tests, including preview-versus-commit semantics.
import { el, words } from '../kit/dom.js';
import { cue } from '../kit/sound.js';

let controlId = 0;

function nextControlId() { controlId += 1; return `sf-settings-control-${controlId}`; }

export function bindCommittedRange(input, valueLabel, fmt, onValue) {
  // Track fill: a range's CSS may read --sf-range-fill so the value is visible at a glance,
  // not just in the numeric readout.
  const paint = () => {
    const min = Number(input.min) || 0;
    const max = Number(input.max);
    const span = Number.isFinite(max) && max > min ? max - min : 100;
    const pct = ((parseFloat(input.value) - min) / span) * 100;
    input.style.setProperty('--sf-range-fill', `${Math.max(0, Math.min(100, pct)).toFixed(1)}%`);
  };
  const publish = (persist) => {
    paint();
    const value = parseFloat(input.value);
    onValue(value, persist);
    input.setAttribute('aria-valuenow', String(value));
    input.setAttribute('aria-valuetext', fmt(value));
    valueLabel.textContent = fmt(value);
  };
  input.addEventListener('input', () => publish(false));
  input.addEventListener('change', () => publish(true));
  paint();
}

/**
 * The stable name of a control row: `data-sf-row` on the row (or on the word itself). The screen
 * reads it before it rebuilds the pane and puts focus back on the same row afterwards. Derived from
 * the label, unique within the pane (a repeat gets -2, -3 ... in build order).
 */
export function settingsRowKey(pane, text) {
  const base = String(text || 'row').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'row';
  let key = base;
  for (let n = 2; rowKeyTaken(pane, key); n += 1) key = `${base}-${n}`;
  return key;
}

function rowKeyTaken(node, key) {
  for (const child of node.children || []) {
    if (typeof child.getAttribute === 'function' && child.getAttribute('data-sf-row') === key) return true;
    if (rowKeyTaken(child, key)) return true;
  }
  return false;
}

/** One segmented choice is a radiogroup named by its row label; each word is a radio (the list items are plain wrappers). */
function asRadioGroup(ctl) {
  ctl.setAttribute('role', 'radiogroup');
  for (const b of ctl.querySelectorAll('.k-word')) {
    b.setAttribute('role', 'radio');
    if (b.parentElement && b.parentElement !== ctl) b.parentElement.setAttribute('role', 'none');
  }
}

/** The live word is the checked radio. aria-pressed stays as the paint hook the deckplate and orrery sheets
 *  key their lit state on (assistive tech ignores it on a radio); aria-checked is what is announced. */
function markChoice(b, on) {
  b.setAttribute('aria-checked', String(!!on));
  b.setAttribute('aria-pressed', String(!!on));
}

export function syncChecklistBead(bead, ok) {
  const state = ok ? 'ready' : 'off';
  if (bead.dataset.state === state) return;
  bead.textContent = state;
  bead.dataset.state = state;
}

export function paneBuilder(pane) {
  let list = null;
  const rowsList = () => {
    if (!list) { list = el('ul', 'k-rows'); pane.appendChild(list); }
    return list;
  };
  const row = () => {
    const li = el('li', 'k-row k-row--static');
    rowsList().appendChild(li);
    return li;
  };
  const labelled = (labelText, forId) => {
    const li = row();
    li.setAttribute('data-sf-row', settingsRowKey(pane, labelText));
    const label = el(forId ? 'label' : 'span', 'k-t-body k-62', labelText);
    if (forId) label.htmlFor = forId;
    li.appendChild(label);
    return { li, label };
  };
  return {
    /** A range and its value: the only control that is a slider, because the value is a number. */
    slider(labelText, get, min, max, step, fmt, onInput) {
      const id = nextControlId();
      const { li, label: labelEl } = labelled(labelText, id);
      labelEl.htmlFor = id;
      labelEl.id = nextControlId();
      const ctl = el('div', 'k-words k-words--row');
      const r = el('input', 'k-range'); r.id = id; r.type = 'range'; r.min = min; r.max = max; r.step = step; r.value = get();
      r.setAttribute('role', 'slider');
      r.setAttribute('aria-valuemin', String(min));
      r.setAttribute('aria-valuemax', String(max));
      r.setAttribute('aria-valuenow', String(get()));
      r.setAttribute('aria-valuetext', fmt(get()));
      r.setAttribute('aria-labelledby', labelEl.id);
      const v = el('span', 'k-t-emph', fmt(get()));
      bindCommittedRange(r, v, fmt, onInput);
      ctl.appendChild(r); ctl.appendChild(v); li.appendChild(ctl);
      return li;
    },
    /** Two words, Off · On, the live one pressed. A named radiogroup: a screen reader says "High contrast, Off, 1 of 2". */
    toggle(labelText, get, onChange) {
      const { li, label } = labelled(labelText, null);
      label.id = nextControlId();
      const sync = (on) => {
        for (const b of ctl.querySelectorAll('.k-word')) markChoice(b, (b.dataset.action === 'on') === !!on);
      };
      const ctl = words([{ action: 'off', label: 'Off' }, { action: 'on', label: 'On' }], {
        row: true, size: 'body', ariaLabel: labelText,
        onPick: (action) => { const nv = action === 'on'; if (nv === !!get()) { sync(nv); return; } onChange(nv); sync(nv); },
      });
      ctl.setAttribute('aria-labelledby', label.id);
      asRadioGroup(ctl);
      sync(get());
      li.appendChild(ctl);
      return li;
    },
    /** A tri-state as three words (touch controls: Auto · On · Off). */
    choice(labelText, options, get, onPick) {
      const { li, label } = labelled(labelText, null);
      label.id = nextControlId();
      const sync = (value) => {
        for (const b of ctl.querySelectorAll('.k-word')) markChoice(b, b.dataset.action === 'choice:' + value);
      };
      const ctl = words(options.map(([val, txt]) => ({ action: 'choice:' + val, label: txt })), {
        row: true, size: 'body', ariaLabel: labelText,
        onPick: (action) => { const val = action.slice('choice:'.length); onPick(val); sync(get()); },
      });
      ctl.setAttribute('aria-labelledby', label.id);
      asRadioGroup(ctl);
      sync(get());
      li.appendChild(ctl);
      return li;
    },
    select(labelText, get, options, onChange) {
      const id = nextControlId();
      const { li, label: labelEl } = labelled(labelText, id);
      labelEl.htmlFor = id;
      labelEl.id = nextControlId();
      const sel = el('select', 'k-select'); sel.id = id;
      sel.setAttribute('aria-labelledby', labelEl.id);
      options.forEach(([val, txt]) => { const o = el('option', '', txt); o.value = val; if (val === get()) o.selected = true; sel.appendChild(o); });
      // The closed box shows the chosen option through its own face, so a long choice ends in "…"
      // inside the frame with the arrow still showing. The built-in face of a customizable select
      // ran the words over the arrow and cut them mid-letter (Gameplay: Camera view at 960x540 with
      // large text). Engines without customizable select ignore the face and draw the plain box.
      if (typeof globalThis.HTMLSelectedContentElement === 'function' && typeof document !== 'undefined') {
        const face = el('button', 'k-select__face');
        // The select is the one Tab stop; its face is only how the chosen option is drawn.
        face.type = 'button'; face.tabIndex = -1; face.setAttribute('aria-hidden', 'true');
        face.appendChild(document.createElement('selectedcontent'));
        sel.insertBefore(face, sel.firstChild);
      }
      sel.addEventListener('change', () => { cue('confirm'); onChange(sel.value); });
      li.appendChild(sel);
      return li;
    },
    /** An action label and its key as a word; pressing the word enters capture. */
    key(labelText, keyText, onPress, { digit = false } = {}) {
      const { li, label } = labelled(labelText, null);
      label.id = nextControlId();
      const btn = el('button', 'k-word k-word--body sf-bind-btn' + (digit ? ' sf-bind-btn--digit' : ''), keyText);
      btn.type = 'button';
      // "<action>, <key>": the row label first, then the button's own key text.
      btn.id = nextControlId();
      btn.setAttribute('aria-labelledby', label.id + ' ' + btn.id);
      btn.addEventListener('click', () => onPress(btn));
      li.appendChild(btn);
      return btn;
    },
    /** A fixed shortcut: its label with the note beneath, the key on the right. */
    shortcut(labelText, keyText, note) {
      const li = row();
      const cell = el('div');
      cell.appendChild(el('span', 'k-row__name', labelText));
      if (note) cell.appendChild(el('div', 'k-row__sub', note));
      li.appendChild(cell);
      li.appendChild(el('span', 'k-t-emph', keyText));
      return li;
    },
    /** A section header inside the rows. */
    header(text) {
      const li = row();
      li.appendChild(el('div', 'k-caps', text));
      return li;
    },
    /**
     * One accessibility-checklist row: the item's label left, its beaded ready/off state right —
     * the .orr-set-check instrument the ORRERY settings layout dresses (settingsLayouts.js), not a
     * flat sentence. `ok` lights the bead (data-state="ready"); the hidden separator keeps the
     * spoken reading "Label: ready" for a screen reader.
     */
    checklistRow(labelText, ok) {
      list = null;
      const p = el('p', 'k-sentence orr-set-check');
      p.appendChild(el('span', 'orr-set-check__label', labelText));
      p.appendChild(el('span', 'orr-set-check__sep', ': '));
      const bead = el('span', 'orr-set-check__state');
      syncChecklistBead(bead, ok);
      p.appendChild(bead);
      pane.appendChild(p);
      return bead;
    },
    /** A quiet sentence between lists. */
    note(text) {
      list = null;
      const p = el('p', 'k-sentence k-38 sf-muted', text);
      pane.appendChild(p);
      return p;
    },
    /** A word that acts (Reset to defaults). */
    word(labelText, onClick, note, { key } = {}) {
      list = null;
      const wrap = el('div', 'k-words k-words--row');
      const b = el('button', 'k-word k-word--body', labelText);
      b.type = 'button';
      b.setAttribute('data-sf-row', settingsRowKey(pane, key || labelText));
      b.addEventListener('click', () => { cue('confirm'); onClick(); });
      wrap.appendChild(b);
      if (note) wrap.appendChild(el('span', 'k-t-fine k-38', note));
      pane.appendChild(wrap);
      return b;
    },
    /** Start a fresh list (after a note or header block). */
    break() { list = null; },
  };
}
