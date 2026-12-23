import assert from 'node:assert/strict';
import test from 'node:test';
import { crucibleFittingDescription } from '../src/ui/crucibleCombatReadout.js';
import { crucibleFocus, CRUCIBLE_FOCUS_CLASS } from '../src/ui/crucibleFocus.js';
import { offerCardLines } from '../src/ui/screens/crucibleDraft.js';
import { resolveActionLabel } from '../src/data/inputBindingLabels.js';
import { SWARM_DRAFT_OFFERS } from '../src/data/swarmDraft.js';

function fixture() {
  const ship = { id: 1, alive: true, cap: 100, data: {
    weapons: [{ defId: 'wpn_snarl_s', _cooldown: 0, _heat: 0 }],
    impulseCharges: { throwCdT: 0 },
  } };
  return {
    simTime: 10, playerId: 1, entities: new Map([[1, ship]]), entityList: [ship],
    run: { kind: 'survival', phase: 'active', ruleset: 'swarm' },
    ui: { screenStack: [] }, camera: { zoom: 144 },
    settings: { gameplay: { controlScheme: 'pilot' }, controls: { bindings: {} } },
    player: { activeShipIndex: 0, ownedShips: [{ fittings: ['mod_bank_shot', 'wpn_snarl_s', 'mod_repulsion_trap_s'] }],
      cargo: { items: { cmdty_impulse_charge: 3 } } },
  };
}
test('Pilot, Classic and Helm use the live charge action, including remaps and unbinding', () => {
  const state = fixture();
  // G18-02 one-set-of-keys: the plate rides BOMB (Digit4) alone in every scheme.
  for (const [scheme, expected] of [['pilot', '4'], ['classic', '4'], ['helm-assist', '4']]) {
    state.settings.gameplay.controlScheme = scheme;
    assert.equal(resolveActionLabel(state, 'chargeThrow'), expected);
    const brake = resolveActionLabel(state, 'brake', { empty: 'unbound' });
    assert.equal(crucibleFittingDescription('mod_repulsion_trap_s', state), `Plate — ${expected} · Trap — ${brake}+${expected}`);
  }
  const brake = resolveActionLabel(state, 'brake', { empty: 'unbound' });
  state.settings.controls.bindings.chargeThrow = ['KeyK', 'ArrowUp'];
  assert.equal(crucibleFittingDescription('mod_repulsion_trap_s', state), `Plate — K/Up · Trap — ${brake}+K/Up`);
  state.settings.controls.bindings.chargeThrow = [];
  assert.equal(crucibleFittingDescription('mod_repulsion_trap_s', state), `Plate — unbound · Trap — ${brake}+unbound`);
});

test('fitting guidance explains primary fire and never invents a separate web key', () => {
  const state = fixture();
  assert.equal(crucibleFittingDescription('mod_bank_shot', state), 'Banking — primary fire (LMB)');
  assert.equal(crucibleFittingDescription('wpn_snarl_s', state), 'Snarl — fires with guns (LMB)');
  state.settings.controls.bindings.fire = ['KeyP'];
  assert.equal(crucibleFittingDescription('wpn_snarl_s', state), 'Snarl — fires with guns (P)');
  assert.equal(crucibleFittingDescription('mod_shield_booster_s', state), 'Always active while fitted');
  assert.equal(crucibleFittingDescription('missing', state), '');
  for (const offer of SWARM_DRAFT_OFFERS) {
    assert.ok(offerCardLines(offer, state).activation, `${offer.defId} has visible activation guidance`);
  }
});

// Minimal DOM with mutation accounting: these tests prove lifecycle and writes, not browser layout.
function installDocument(t) {
  const prior = globalThis.document;
  const doc = { writes: 0, activeElement: null };
  class Element {
    constructor(tag) {
      this.tagName = tag.toUpperCase(); this.children = []; this.parentNode = null;
      this.attributes = {}; this.listeners = {}; this._text = ''; this._hidden = false;
      this.dataset = new Proxy({}, { set: (target, key, value) => { doc.writes++; target[key] = value; return true; } });
      const classes = new Set();
      this.classList = {
        toggle(name, on) { doc.writes++; if (on) classes.add(name); else classes.delete(name); },
        remove(name) { doc.writes++; classes.delete(name); }, contains: name => classes.has(name),
      };
    }
    set textContent(value) { doc.writes++; this._text = value; }
    get textContent() { return this._text + this.children.map(child => child.textContent).join(''); }
    set hidden(value) { doc.writes++; this._hidden = value; }
    get hidden() { return this._hidden; }
    appendChild(child) { doc.writes++; child.parentNode = this; this.children.push(child); return child; }
    remove() { if (this.parentNode) { doc.writes++; this.parentNode.children.splice(this.parentNode.children.indexOf(this), 1); this.parentNode = null; } }
    setAttribute(name, value) { doc.writes++; this.attributes[name] = value; }
    removeAttribute(name) { doc.writes++; delete this.attributes[name]; }
    getAttribute(name) { return this.attributes[name] ?? null; }
    addEventListener(name, fn) { this.listeners[name] = fn; }
    focus() { doc.activeElement = this; }
    click() { if (!this.disabled) this.listeners.click?.(); }
  }
  doc.createElement = tag => new Element(tag);
  doc.body = doc.createElement('body'); doc.head = doc.createElement('head');
  doc.getElementById = id => doc.head.children.find(child => child.id === id) || null;
  globalThis.document = doc;
  t.after(() => { if (prior === undefined) delete globalThis.document; else globalThis.document = prior; });
  return doc;
}

test('focus dresses down the screen without moving the camera or adding a flight sentence card', t => {
  // ZERO_TO_HERO §3 HUD quiet: 0 persistent sentence cards in flight; the ordnance ring
  // carries the trap count, so crucibleFocus no longer mounts the readout.
  const doc = installDocument(t);
  const state = fixture();
  const focus = Object.create(crucibleFocus);
  const zooms = [];
  const ctx = { state, bus: { emit: (event, payload) => zooms.push([event, payload]) } };
  focus.init(ctx);
  focus.update(1 / 60, state);
  assert.equal(doc.body.classList.contains(CRUCIBLE_FOCUS_CLASS), true);
  assert.equal(focus._combatReadout, undefined, 'no flight sentence card is mounted');
  assert.equal(doc.body.children.length, 0, 'nothing is appended to the focus host');
  assert.equal(zooms.length, 0, 'the chase camera owns zoom');
  const count = doc.writes;
  focus.update(1 / 60, state);
  assert.equal(doc.writes, count, 'a steady run writes nothing');
  state.player.cargo.items.cmdty_impulse_charge = 0;
  focus.update(1 / 60, state);
  assert.equal(doc.writes, count, 'readiness churn is not a DOM write anymore');
  assert.equal(zooms.length, 0, 'readiness does not reapply the camera');
  focus.init(ctx);
  focus.update(1 / 60, state); focus.newGame();
  focus.update(1 / 60, state);
  state.run.phase = 'ended'; focus.update(1 / 60, state);
  assert.equal(doc.body.children.length, 0);
  assert.equal(doc.body.classList.contains(CRUCIBLE_FOCUS_CLASS), false);
  state.run.kind = 'adventure'; state.run.phase = 'active'; focus.update(1 / 60, state);
  assert.equal(doc.body.children.length, 0);
  focus.destroy(); focus.destroy();
});
