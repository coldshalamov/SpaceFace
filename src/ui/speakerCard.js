// src/ui/speakerCard.js — the story's people get faces (design/game/16 "The cast gets faces",
// design/game/20 rule 1 + 2). When a NAMED cast member speaks through comms, one compact card
// carries their portrait, their name and their one line, then leaves. Generic channel noise
// (traffic, barks, machine chatter) has no portrait and keeps the plain comms treatment.
//
// The sender -> portrait map is the existing registry (src/data/portraits.js).
// Comms schedules the lines. This card owns the Stage seat and its controls.
import { CANONICAL_PORTRAITS, NAMED_CONTACT_PORTRAITS, PORTRAIT_ASSET_ROOT } from '../data/portraits.js';
import { BINDINGS, getPromptDevice, promptLabel } from './bindings.js';
import { getStage } from './stage.js';
import { drawProceduralAvatar } from './portraitArt.js';
import { injectMenuSlip } from './orrery/menuSlip.js';

export const SPEAKER_SLOT = 'speaker';
// Cast speak in these channels; ambient/machine/ecology/alert traffic never wears a face.
const CAST_CATEGORIES = new Set(['story', 'personal', 'late']);
const HONORIFICS = new Set(['prof', 'professor', 'captain', 'capt', 'dr', 'doctor', 'boss', 'clerk', 'warrant', 'director']);
const FILLER = new Set(['and', 'the']);

// slug -> file, from the two registries the Codex and the bar already read.
const PORTRAIT_BY_SLUG = (() => {
  const map = new Map();
  for (const [key, file] of Object.entries(NAMED_CONTACT_PORTRAITS)) map.set(key.replace(/^contact_/, ''), file);
  for (const [key, file] of Object.entries(CANONICAL_PORTRAITS)) map.set(key, file);
  return map;
})();

function slugWords(sender) {
  return String(sender || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
}

/** Portrait URL for a speaker name ("KESSLER", "Coldburn Rey", "contact_halev_doss") or null. */
export function speakerPortrait(sender) {
  let words = slugWords(sender);
  if (words[0] === 'contact') words = words.slice(1);
  const tries = [];
  const push = (list) => { if (list.length) tries.push(list.join('_')); };
  push(words);
  const noFiller = words.filter((w) => !FILLER.has(w));
  push(noFiller);
  const noDesk = noFiller.filter((w) => w !== 'desk');
  push(noDesk);
  push(noDesk.filter((w, i) => !(i === 0 && HONORIFICS.has(w))));
  for (const slug of tries) {
    const file = PORTRAIT_BY_SLUG.get(slug);
    if (file) return PORTRAIT_ASSET_ROOT + file;
  }
  return null;
}

/** A payload is a cast line when its channel is spoken and its sender owns a face. */
export function castPortraitFor(payload) {
  if (!payload || typeof payload.text !== 'string' || !payload.text.trim()) return null;
  if (!CAST_CATEGORIES.has(payload.category || 'ambient')) return null;
  return speakerPortrait(payload.sender);
}

export function createSpeakerCard(ctx = {}) {
  const doc = ctx.document || globalThis.document;
  let handle = null;

  function clear() {
    handle?.clear();
    handle = null;
  }

  function show({ speaker, text, note }, { skip, replay, docked = false }) {
    const stage = ctx.stage || getStage();
    if (!doc || !stage || stage.has(SPEAKER_SLOT)) return false;
    const host = stage.slotEl(SPEAKER_SLOT);
    if (!host) return false;
    host.classList.toggle('sf-stage-speaker--docked', docked);
    if (!docked) {
      const column = doc.querySelector?.('.sf-leftcontext');
      const bottom = column?.getBoundingClientRect().bottom || 0;
      host.style.setProperty('--sf-speaker-top', `${Math.max(218, Math.round(bottom + 12))}px`);
    }

    // The card is printed on the slip's tokens (ui.css): they exist once the slip is in the document.
    injectMenuSlip(doc);
    const card = doc.createElement('div');
    card.className = 'sf-speaker';
    const identity = doc.createElement('div');
    identity.className = 'sf-speaker__portrait';
    identity.setAttribute('aria-hidden', 'true');
    const src = speakerPortrait(speaker);
    function drawFallback() {
      const canvas = doc.createElement('canvas');
      canvas.className = 'sf-speaker__face';
      canvas.width = canvas.height = 60;
      if (typeof canvas.getContext === 'function') drawProceduralAvatar(canvas, { name: speaker });
      identity.replaceChildren(canvas);
    }
    if (src) {
      const face = doc.createElement('img');
      face.className = 'sf-speaker__face';
      face.setAttribute('src', src);
      face.setAttribute('alt', '');
      face.draggable = false;
      face.addEventListener('error', drawFallback, { once: true });
      identity.appendChild(face);
    } else drawFallback();

    const body = doc.createElement('div');
    body.className = 'sf-speaker__text';
    const message = doc.createElement('div');
    message.setAttribute('role', 'status');
    const name = doc.createElement('div');
    name.className = 'sf-speaker__name';
    name.textContent = speaker;
    const line = doc.createElement('div');
    line.className = 'sf-speaker__line';
    line.textContent = text;
    message.append(name, line);
    if (note) {
      const detail = doc.createElement('div');
      detail.className = 'sf-speaker__note';
      detail.textContent = note;
      message.appendChild(detail);
    }

    const controls = doc.createElement('div');
    controls.className = 'sf-speaker__controls';
    for (const [label, action, act] of [['Skip', 'commsSkip', skip], ['Replay', 'commsReplay', replay]]) {
      const button = doc.createElement('button');
      button.type = 'button';
      button.textContent = label;
      button.setAttribute('aria-keyshortcuts', action === 'commsSkip' ? BINDINGS.commsSkip.code : BINDINGS.commsReplay.label);
      const hint = doc.createElement('kbd');
      hint.textContent = promptLabel(action).replace(/^\[\s*|\s*\]$/g, '');
      hint.setAttribute('aria-hidden', 'true');
      if (action === 'commsSkip' && getPromptDevice() === 'gamepad') {
        button.textContent = 'Skip · ' + promptLabel('commsReplay').replace(/^\[\s*|\s*\]$/g, '') + ' ×2';
        hint.hidden = true;
      }
      // In flight Space is the roll, so the card names no key for Skip there.
      if (action === 'commsSkip' && docked !== true && getPromptDevice() === 'kbm') {
        hint.hidden = true;
        button.removeAttribute('aria-keyshortcuts');
      }
      button.appendChild(hint);
      button.addEventListener('click', act);
      controls.appendChild(button);
    }
    body.append(message, controls);
    card.append(identity, body);
    handle = stage.show(SPEAKER_SLOT, card, { id: 'sf-speaker-line', bare: true });
    if (!handle?.visible) {
      clear();
      return false;
    }
    return true;
  }

  return { show, clear };
}
