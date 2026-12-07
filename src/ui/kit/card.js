// The kit's card and pill. The factory owns the padding, so a screen cannot ship a card whose
// text touches its edge: 16 on every side (12 compact), from the token scale in
// src/ui/deckplate/tokens.js. Selected is the edge and an 8 percent tint; the text tones never move.
// No global listener, network request or game-state write occurs here. Styles: styles/kit.css.

export const CARD_VARIANTS = Object.freeze(['plain', 'raised', 'selected', 'compact', 'media', 'stat-box']);
export const PILL_TONES = Object.freeze(['quiet', 'plain', 'money']);

const same = (a, b) => {
  if (a === b) return true;
  if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) if (a[i] !== b[i]) return false;
  return true;
};
const isNode = (v) => v != null && typeof v === 'object' && typeof v.appendChild === 'function';

/** Replace a region's children with a string or nodes, only when the value changed. */
function writeRegion(region, cache, key, value) {
  const next = value == null || value === false ? [] : Array.isArray(value) ? value.filter(Boolean) : [value];
  if (same(cache[key], next)) return;
  cache[key] = next;
  while (region.firstChild) region.removeChild(region.firstChild);
  const doc = region.ownerDocument || globalThis.document;
  for (const part of next) {
    if (isNode(part)) region.appendChild(part);
    else if (String(part) !== '') {
      const span = doc.createElement('span');
      span.textContent = String(part);
      region.appendChild(span);
    }
  }
  region.hidden = next.length === 0;
}

function writeAttr(node, cache, name, value) {
  const next = value == null || value === false ? null : String(value);
  if (cache[name] === next) return;
  cache[name] = next;
  if (next === null) node.removeAttribute(name); else node.setAttribute(name, next);
}

/**
 * kit.card({ variant, selected, onPick }) -> { root, head, body, foot, update(model), dispose }
 *
 * onPick makes the card a button (44 px tall at least, with its own hover and focus ring).
 * update(model): { icon, head, body, foot, selected, disabled, label, hint, id }
 *   icon        a node that stands left of the text (a 56 px thumb); the card lays out as icon + text
 *   head/body/foot   a string, a node, or an array of them
 *   label       aria-label;   hint  the hover title;   id  data-card-id
 */
export function card({ variant = 'plain', selected = false, onPick = null, doc = globalThis.document } = {}) {
  const kind = CARD_VARIANTS.includes(variant) ? variant : 'plain';
  const root = doc.createElement(typeof onPick === 'function' ? 'button' : 'div');
  root.className = `k-card k-card--${kind}`;
  if (typeof onPick === 'function') { root.type = 'button'; root.classList.add('k-card--button'); }
  const icon = doc.createElement('div'); icon.className = 'k-card__icon'; icon.hidden = true;
  const head = doc.createElement('div'); head.className = 'k-card__head'; head.hidden = true;
  const body = doc.createElement('div'); body.className = 'k-card__body'; body.hidden = true;
  const foot = doc.createElement('div'); foot.className = 'k-card__foot'; foot.hidden = true;
  const text = doc.createElement('div'); text.className = 'k-card__text';
  text.append(head, body, foot);
  root.append(icon, text);

  const cache = {};
  let isSelected = null;
  let isDisabled = null;
  const setSelected = (value) => {
    const next = !!value;
    if (next === isSelected) return;
    isSelected = next;
    root.classList.toggle('is-selected', next);
    if (root.tagName === 'BUTTON') root.setAttribute('aria-pressed', String(next));
  };
  const click = (event) => { if (!isDisabled && typeof onPick === 'function') onPick(event); };
  if (typeof onPick === 'function') root.addEventListener('click', click);
  setSelected(selected);

  return {
    root, head, body, foot,
    update(model = {}) {
      if ('icon' in model) writeRegion(icon, cache, 'icon', model.icon);
      if ('head' in model) writeRegion(head, cache, 'head', model.head);
      if ('body' in model) writeRegion(body, cache, 'body', model.body);
      if ('foot' in model) writeRegion(foot, cache, 'foot', model.foot);
      if ('selected' in model) setSelected(model.selected);
      if ('disabled' in model) {
        const next = !!model.disabled;
        if (next !== isDisabled) {
          isDisabled = next;
          root.classList.toggle('is-disabled', next);
          if (root.tagName === 'BUTTON') root.setAttribute('aria-disabled', String(next));
        }
      }
      if ('label' in model) writeAttr(root, cache, 'aria-label', model.label);
      if ('hint' in model) writeAttr(root, cache, 'title', model.hint);
      if ('id' in model) writeAttr(root, cache, 'data-card-id', model.id);
      root.classList.toggle('k-card--icon', !icon.hidden);
    },
    dispose() {
      root.removeEventListener?.('click', click);
    },
  };
}

/**
 * kit.pill({ label, tone }) -> { root, update({ label, tone }), dispose }
 * A wallet or stat pill. Tone 'money' is the only one that may take the amber lamp for its text.
 */
export function pill({ label = '', tone = 'plain', doc = globalThis.document } = {}) {
  const root = doc.createElement('span');
  let shownLabel = null;
  let shownTone = null;
  const api = {
    root,
    update(model = {}) {
      if ('label' in model && model.label !== shownLabel) {
        shownLabel = model.label;
        root.textContent = shownLabel == null ? '' : String(shownLabel);
        root.hidden = !root.textContent;
      }
      if ('tone' in model) {
        const next = PILL_TONES.includes(model.tone) ? model.tone : 'plain';
        if (next !== shownTone) { shownTone = next; root.className = `k-pill k-pill--${next}`; }
      }
    },
    dispose() {},
  };
  api.update({ label, tone });
  return api;
}
