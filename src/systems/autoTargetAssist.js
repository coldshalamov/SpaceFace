// Registry shell for auto-target combat mode (runs immediately after input).
//
// The simulation lane owns only the deterministic assist: target selection, aim lead and the
// combat-stick mode state. Keyboard and pointer-lock handling live on the page: input turns a
// bound G press or a pad press into state.input.actions.autoTargetToggle, and the page pointer
// watchdog owns the OS cursor lease (src/ui/uiRoot.js).
import {
  createAutoTargetRuntime,
  toggleAutoTarget,
  tickAutoTarget,
} from '../combat/autoTargetMode.js';
import { tickSelection } from '../combat/targetSelect.js';
import { publishAimLead, resetAimLead } from '../combat/aimPoint.js';
import { occupantGenerationOf } from '../core/entity.js';
import { recordFirstHourVerb } from './survivalRecords.js';
import { inPureFlightForLock } from './input.js';
import { bodyOf } from '../core/battle/lightGrab.js';

export const autoTargetAssist = {
  name: 'autoTargetAssist',

  init(ctx) {
    if (this._initialized) this.destroy();
    this._initialized = true;
    this.state = ctx.state;
    this.bus = ctx.bus;
    this._runtime = createAutoTargetRuntime();
    this._unsubMode = this.bus && this.bus.on
      ? this.bus.on('mode:changed', ({ mode } = {}) => {
        if (mode !== 'flight') this.reset();
      })
      : null;
    this._unsubDock = this.bus && this.bus.on
      ? this.bus.on('dock:docked', () => this.reset())
      : null;
    // INF-093: a save transition rebuilds entities with remapped ids. A stale autoAim lock or
    // in-progress draw path would aim — and mark — the wrong ship after Continue, on routes
    // where no mode detour disarms the mode first. Release at restore start and again on
    // loaded (idempotent), mirroring bulletTime's lease-safety set.
    this._unsubSaveRestoring = this.bus && this.bus.on
      ? this.bus.on('save:restoring', () => this.reset())
      : null;
    this._unsubSaveLoaded = this.bus && this.bus.on
      ? this.bus.on('save:loaded', () => this.reset())
      : null;
  },

  reset({ toast = false } = {}) {
    const inp = this.state && this.state.input;
    const wasEnabled = !!(inp && inp.autoFire);
    if (inp) {
      inp.autoFire = false;
      if (inp.autoAim) inp.autoAim = null;
    }
    resetAimLead(this.state);
    this._runtime = createAutoTargetRuntime();
    if (toast && wasEnabled && this.bus) {
      this.bus.emit('toast', { text: 'Auto-target OFF', kind: 'info', ttl: 2 });
    }
  },

  destroy() {
    this.reset();
    if (this._unsubMode) this._unsubMode();
    if (this._unsubDock) this._unsubDock();
    if (this._unsubSaveRestoring) this._unsubSaveRestoring();
    if (this._unsubSaveLoaded) this._unsubSaveLoaded();
    this._unsubMode = null;
    this._unsubDock = null;
    this._unsubSaveRestoring = null;
    this._unsubSaveLoaded = null;
    this._initialized = false;
  },

  update(dt, state) {
    const live = state || this.state;
    const pureFlight = inPureFlightForLock(live);
    // One selection: Tab / Shift-Tab / break / clear edges, hostile auto-advance on death. Selection
    // is sim truth: it must not wait on window focus (an unfocused or automated page never locks),
    // but modal/screen/dock/pause neutralization still keeps Tab out of overlays while dead/recycled
    // locks continue to release cleanly.
    if (live && (!live.mode || live.mode === 'flight')) {
      if (!pureFlight && Array.isArray(live.input?.selectEdges) && live.input.selectEdges.length) {
        live.input.selectEdges.length = 0;
      }
      // A Tab (or Shift-Tab) with nothing of its kind in sensor range is said on the HUD, never a
      // silent no-op: the bus carries the miss to the presenting lane (src/ui/hud.js).
      tickSelection(live, () => recordFirstHourVerb('tab'),
        (kind) => this.bus?.emit?.('target:noneInReach', { kind }));
      publishAimLead(live);
    }
    if (!pureFlight) {
      if (live?.input?.autoAim) live.input.autoAim = null;
      this._runtime = createAutoTargetRuntime();
      return;
    }
    const autoTargetToggle = live && live.input && live.input.actions
      && live.input.actions.autoTargetToggle === true;
    if (autoTargetToggle) {
      toggleAutoTarget(live, this.bus, this._runtime);
    }
    tickAutoTarget(live, dt, this.bus, this._runtime);
    const autoAim = live?.input?.autoAim;
    if (autoAim && autoAim.targetId != null) {
      const target = bodyOf(live, autoAim.targetId) || null;
      const gen = target ? (occupantGenerationOf(target) ?? null) : null;
      Object.defineProperty(autoAim, 'targetGeneration', {
        value: gen, writable: true, configurable: true, enumerable: false,
      });
    }
  },
};
