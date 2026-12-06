// One change-only DOM binder for the flight HUD's per-frame writers (uiflight.hud-binder).
//
// Every write is compared against the last value this module wrote for that node and skipped when
// the value held still, so a settled flight frame mutates no DOM at all: no style, attribute,
// class or text write reaches the browser unless something changed, and the browser stops
// re-laying-out the HUD for writes that change nothing. Numeric writers quantise first (px
// tenths/hundredths, percent tenths, scale thousandths, opacity hundredths), compare the integer
// key, and format the string only on a miss — same rounding, same picture.
//
// Rules (pinned by test/ui-kit-bind.test.mjs):
//   - Nodes only: this module never touches the global object, never creates or destroys nodes,
//     writes no markup strings, and performs no DOM reads of any kind (no style/class/attribute
//     reads, no layout reads). A writer that needs a reading keeps its own JS-side value; the one
//     layout reader in the flight HUD is the geometry owner in hudGeometry.js.
//   - One cache per property: every inline-style write on a node goes through the single
//     el._sfStyle entry for that CSS property — including `transform` and `opacity`, which used to
//     be owned by several private caches that disagreed. The specialised transform writers
//     (setHudScreenTransform, setScaleX, setLagTranslate) keep their quantised numeric keys as a
//     fast pre-check and also store the string they wrote in _sfStyle.transform; any OTHER writer
//     of `transform` (or `opacity`) clears those numeric keys, so a specialised writer can never
//     skip on a stale key after the property changed underneath it.
//   - Sole-writer contract: a class the binder owns has no other writer on that node. The first
//     write of a (node, class) pair is an unconditional toggle (idempotent, no live read); after
//     that, writes happen only on change. A call site whose class has a known second writer keeps
//     a direct classList.toggle with a comment naming the other writer.
//
// Published slots — read-back contract, kept EXACTLY, because markerCanvas.js draws the canvas
// marks from them and the tests seed them (job uiflight.bind-adopt replaces the reads with a
// function):
//   el._sfStyle          one inline-style cache, one entry per CSS property (incl. transform/opacity)
//   el._sfAttr           last value written per attribute name (clearAttr poisons the entry)
//   el._sfText           last text written, coerced (null/undefined become '')
//   el._sfClass          last boolean written per class
//   el._sfHidden         last boolean written to el.hidden
//   el._sfCssVar         last value written per CSS custom property
//   el._sfDataEdge       last data-edge string ('' = cleared)
//   el._sfTitle          last title string ('' = cleared)
//   el._sfHudTx/_sfHudTy/_sfHudTr      setHudScreenTransform keys (tenths of px / deg)
//   el._sfHudTc/_sfHudTo/_sfHudTransform  its centring flag, offset suffix and transform string
//   el._sfLagQx/_sfLagQy/_sfLagActive/_sfLagSuf/_sfLagPlain  setLagTranslate keys (hundredths)
//   el._sfScaleX         setScaleX key (thousandths)
//   el._sfOpq            setOpacity key (hundredths)

// Rival numeric keys of the other specialised transform writers. A writer clears these when it
// takes the property over, so its own key cannot say "already written" while the node shows
// someone else's transform.
function clearHudTransformKeys(el) {
  el._sfHudTx = undefined;
  el._sfHudTy = undefined;
  el._sfHudTr = undefined;
  el._sfHudTc = undefined;
  el._sfHudTo = undefined;
  el._sfHudTransform = undefined;
}
function clearLagKeys(el) {
  el._sfLagQx = undefined;
  el._sfLagQy = undefined;
  el._sfLagActive = undefined;
  el._sfLagSuf = undefined;
  el._sfLagPlain = undefined;
}
function styleCache(el) {
  return el._sfStyle || (el._sfStyle = Object.create(null));
}

export function setText(el, text) {
  if (!el) return;
  const next = text == null ? '' : String(text);
  if (el._sfText === next) return;
  el._sfText = next;
  const node = el.firstChild;
  if (next && node && node.nodeType === 3 && node === el.lastChild) node.data = next;
  else el.textContent = next;
}

export function setAttr(el, name, value) {
  if (!el) return;
  const text = String(value);
  const cache = el._sfAttr || (el._sfAttr = Object.create(null));
  if (cache[name] === text) return;
  cache[name] = text;
  el.setAttribute(name, text);
}

// Not part of setAttr's cache: poison the slot so the next setAttr writes even when the text
// matches the pre-clear value, and skip the DOM call once cleared.
export function clearAttr(el, name) {
  if (!el) return;
  const cache = el._sfAttr || (el._sfAttr = Object.create(null));
  // `hasAttribute` is only consulted to catch an attribute written outside this cache; the
  // minimal element doubles the HUD tests mount expose set/removeAttribute alone, and a missing
  // probe must not turn a no-op clear into a throw.
  const needsClear = cache[name] !== undefined
    || (typeof el.hasAttribute === 'function' && el.hasAttribute(name));
  cache[name] = undefined;
  if (needsClear) el.removeAttribute(name);
}

export function setStyle(el, prop, value) {
  if (!el) return;
  const cache = styleCache(el);
  if (cache[prop] === value) return;
  cache[prop] = value;
  // Taking a property over invalidates the specialised writers' fast-pre-check keys for it.
  if (prop === 'transform') {
    clearHudTransformKeys(el);
    clearLagKeys(el);
    el._sfScaleX = undefined;
  } else if (prop === 'opacity') {
    el._sfOpq = undefined;
  }
  el.style[prop] = value;
}

export function setCssVar(el, name, value) {
  if (!el) return;
  const cache = el._sfCssVar || (el._sfCssVar = Object.create(null));
  if (cache[name] === value) return;
  cache[name] = value;
  el.style.setProperty(name, value);
}

export function setClass(el, cls, active) {
  if (!el) return;
  const want = !!active;
  const cache = el._sfClass || (el._sfClass = Object.create(null));
  if (cache[cls] === want) return;
  cache[cls] = want;
  // First write for this (node, class) pair is unconditional: toggle with an explicit state is
  // idempotent, so the class the markup or a builder applied is corrected without a live read.
  el.classList.toggle(cls, want);
}

export function setHidden(el, hidden) {
  if (!el) return;
  const next = !!hidden;
  if (el._sfHidden === next) return;
  el._sfHidden = next;
  el.hidden = next;
}

export function setDisplay(el, visible, mode = 'block') {
  setStyle(el, 'display', visible ? mode : 'none');
}

export function setOpacity(el, value) {
  if (!el) return;
  const n = Number(value);
  const q = Math.round((Number.isFinite(n) ? n : 0) * 100);
  if (el._sfOpq === q) return;
  setStyle(el, 'opacity', (q / 100).toFixed(2));
  el._sfOpq = q; // armed after the write: setStyle taking the property over clears stale keys
}

export function setScaleX(el, value, opts = null) {
  if (!el) return;
  const min = opts && Number.isFinite(opts.min) ? opts.min : 0;
  const max = opts && Number.isFinite(opts.max) ? opts.max : 1;
  const raw = Number.isFinite(value) ? value : 0;
  const bounded = raw < min ? min : raw > max ? max : raw;
  const next = Math.round(bounded * 1000) / 1000;
  if (el._sfScaleX === next) return;
  el._sfScaleX = next;
  clearHudTransformKeys(el);
  clearLagKeys(el);
  styleCache(el).transform = `scaleX(${next})`;
  el.style.transform = `scaleX(${next})`;
}

// Optical G-lag / bloom translate3d writes. Quantised hundredths-of-a-px keys so a still offset
// skips the formatting and the DOM write entirely. Same rounding → same picture.
export function setLagTranslate(el, x, y, opts = null) {
  if (!el) return;
  const suffix = (opts && opts.suffix) || '';
  const plain = (opts && Object.prototype.hasOwnProperty.call(opts, 'plain'))
    ? opts.plain
    : 'none';
  const cache = styleCache(el);
  const settleZero = () => {
    if (el._sfLagActive === false && el._sfLagPlain === plain) return;
    el._sfLagActive = false;
    el._sfLagQx = 0;
    el._sfLagQy = 0;
    el._sfLagSuf = '';
    el._sfLagPlain = plain;
    if (cache.transform === plain) return;
    clearHudTransformKeys(el);
    el._sfScaleX = undefined;
    cache.transform = plain;
    el.style.transform = plain;
  };
  // Exact-zero fast path matches the old call-site gate: no formatting, and settled frames are
  // two property reads.
  if (x === 0 && y === 0) {
    settleZero();
    return;
  }
  const nx = Number(x);
  const ny = Number(y);
  const ox = Number.isFinite(nx) ? nx : 0;
  const oy = Number.isFinite(ny) ? ny : 0;
  if (ox === 0 && oy === 0) {
    settleZero();
    return;
  }
  const qx = Math.round(ox * 100);
  const qy = Math.round(oy * 100);
  if (
    el._sfLagActive === true
    && el._sfLagQx === qx
    && el._sfLagQy === qy
    && el._sfLagSuf === suffix
  ) return;
  el._sfLagActive = true;
  el._sfLagQx = qx;
  el._sfLagQy = qy;
  el._sfLagSuf = suffix;
  el._sfLagPlain = null;
  const next = `translate3d(${(qx / 100).toFixed(2)}px,${(qy / 100).toFixed(2)}px,0)${suffix}`;
  clearHudTransformKeys(el);
  el._sfScaleX = undefined;
  cache.transform = next;
  el.style.transform = next;
}

// Screen-space HUD overlays: position with translate3d only (never per-frame left/top layout).
// Quantised tenths-of-a-px / tenths-of-a-deg keys so a still overlay skips formatting and the
// write entirely. Picture unchanged (same rounding).
export function setHudScreenTransform(el, x, y, opts = null) {
  if (!el) return;
  const nx = Number(x);
  const ny = Number(y);
  if (!Number.isFinite(nx) || !Number.isFinite(ny)) return;
  const center = !opts || opts.center !== false;
  const hasRotate = !!(opts && Number.isFinite(opts.rotate));
  const customOffset = (opts && opts.offset) || '';
  const qx = Math.round(nx * 10);
  const qy = Math.round(ny * 10);
  const qr = hasRotate ? Math.round(opts.rotate * 10) : 0;
  if (
    el._sfHudTx === qx
    && el._sfHudTy === qy
    && el._sfHudTr === qr
    && el._sfHudTc === center
    && el._sfHudTo === customOffset
  ) return;
  el._sfHudTx = qx;
  el._sfHudTy = qy;
  el._sfHudTr = qr;
  el._sfHudTc = center;
  el._sfHudTo = customOffset;
  const rotate = hasRotate ? ` rotate(${(qr / 10).toFixed(1)}deg)` : '';
  const offset = customOffset || (center ? 'translate(-50%,-50%)' : '');
  const next = `translate3d(${(qx / 10).toFixed(1)}px,${(qy / 10).toFixed(1)}px,0) ${offset}${rotate}`.trim();
  el._sfHudTransform = next;
  clearLagKeys(el);
  el._sfScaleX = undefined;
  styleCache(el).transform = next;
  el.style.transform = next;
}

export function setDataEdge(el, edge) {
  if (!el) return;
  const next = edge == null ? '' : String(edge);
  if (el._sfDataEdge === next) return;
  el._sfDataEdge = next;
  if (next) el.setAttribute('data-edge', next);
  else el.removeAttribute('data-edge');
}

export function setTitle(el, title) {
  if (!el) return;
  const next = title == null ? '' : String(title);
  if (el._sfTitle === next) return;
  el._sfTitle = next;
  el.title = next;
}
