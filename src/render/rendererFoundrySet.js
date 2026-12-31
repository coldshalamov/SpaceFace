// Foundry machinery and stage lifetime for all Swarm arenas. Installed on render.
import { updateIronMawFirebox } from './ironMawFirebox.js';
import { foundryHallAnchorForStart } from '../data/foundryHall.js';
import { foundryLevelOf } from '../data/foundryStages.js';
import { createFoundrySet, isFoundrySetEntry } from './arenaSets/foundrySet.js';
import { foundryWallLook } from './foundryWallLook.js';
import { createArenaStageSet, isArenaStageEntry } from './arenaSets/arenaStageSet.js';
import { SWARM_RULESET } from '../data/swarmMode.js';
import { isSpaceLevelArena } from '../data/swarmSpaceLevels.js';
import { lagrangeStarFill, lagrangeStarSwell } from '../systems/lagrangeCrucible.js';
import { registerHardAdmissionGate } from './pipelineReadiness.js';
import { arenaSectorForEntry, stormWarn } from './rendererShared.js';

function arenaStageFrameOptions(owner) {
  const options = owner._arenaStageFrameOptionsScratch || (owner._arenaStageFrameOptionsScratch = {});
  const settings = owner.state?.settings;
  options.simTime = owner.state?.simTime;
  // The sim time the frame's bodies are drawn at (NaN without a snapshot fence): set pieces that
  // carry a live body, such as the Foundry crane's trolley, ride on it.
  options.presentedTimeS = owner.state?.render?.frameRecord?.display?.presentedTimeS;
  options.motionReduce = !!settings?.video?.motionReduce || !!settings?.accessibility?.motionReduce;
  options.flashReduce = !!settings?.accessibility?.flashReduce;
  options.membrane = owner._frameMembrane;
  options.camera = owner.cam?.obj || null;
  options.entities = owner.state?.entityList;
  options.starFill = lagrangeStarFill(owner.state);
  options.starSwell = lagrangeStarSwell(owner.state);
  return options;
}

export const rendererFoundrySet = {
  _onFoundryMachineClock(p) {
    if (!Number.isFinite(p?.startedAt)) return false;
    // R13-6: a trap receipt carries the trap's short tell/surge and the hall's untouched
    // machine epoch. The press's cycle restarts at the trap stamp; the epoch does not move.
    if (Number.isFinite(p?.trapTellS) && Number.isFinite(p?.machineStartedAt)) {
      this._foundrySet?.trapMachineClock(p.startedAt, p.trapTellS, p.trapSurgeS, p.machineStartedAt, p.pressId);
      return true;
    }
    if (this._foundryArenaToyInstall) this._foundryArenaToyInstall.foundryMachineStartedAt = p.startedAt;
    this._foundrySet?.startMachines(p.startedAt);
    return true;
  },

  // The sim speaks for a press (`audio:foundryPress`, one edge per phase) only on ticks it runs it.
  // The install record remembers who has spoken, so a set built later starts in the same state.
  _onFoundryPressCue(p) {
    const install = this._foundryArenaToyInstall;
    if (!install || typeof p?.id !== 'string') return;
    (install.spoken || (install.spoken = new Set())).add(p.id);
    this._foundrySet?.pressSpoke?.(p.id);
  },

  _replayFoundryPressCues(set) {
    for (const id of this._foundryArenaToyInstall?.spoken ?? []) set.pressSpoke?.(id);
  },

  // The staged Foundry's walls, kept so a set built after the hall opens starts where the hall stands.
  _onFoundryHallBuilt(p) {
    this._foundryWalls = p.walls ? { walls: p.walls, changes: [] } : null;
    this._foundrySet?.setInnerWalls?.(p.walls ?? null);
  },

  _onFoundryWall(p) {
    this._foundryWalls?.changes.push(p);
    this._foundrySet?.changeInnerWall?.(p);
    // Only here, as it happens. A set that is built later is told of the same walls and looks at none of them.
    const { state } = this;
    const pilot = state?.entities?.get(state.playerId);
    if (state?.mode !== 'flight' || state.ui?.docked || state.ui?.screenStack?.length || !pilot || pilot.alive === false) return;
    const look = foundryWallLook(p, pilot.pos);
    if (look) state.render?.cameraCtrl?.requestLook?.(look);
  },

  _onFoundryStrap(p) {
    this._foundryWalls?.changes.push(p);
    this._foundrySet?.snapDoorStrap?.(p);
  },

  // What the staged train is doing: its lamp flares before it moves, and the crane driver's lamp turns when it is out.
  _onFoundryTrain(p) {
    this._foundryWalls?.changes.push(p);
    this._foundrySet?.trainTold?.(p);
  },

  _replayFoundryWalls(set) {
    if (!this._foundryWalls) return;
    set.setInnerWalls?.(this._foundryWalls.walls);
    for (const p of this._foundryWalls.changes) {
      if (p.phase) set.trainTold?.(p);
      else if (p.left == null) set.changeInnerWall?.(p);
      else set.snapDoorStrap?.(p);
    }
  },

  _syncFoundrySet(event, run) {
    // Reconciled first and unconditionally: the non-Foundry stage arenas exist exactly where
    // the Foundry early-out below would otherwise return before ever reaching them. Optional
    // call: foundry-render-set tests drive this method on a partial receiver.
    const arenaStageChanged = this._syncArenaStageSet?.(event, run) === true;
    const active = isFoundrySetEntry(event, run?.arenaId, run?.kind);
    if (!active) this._foundryArenaToyInstall = null;
    const previous = this._foundrySet;
    if (active ? previous?.root?.parent === this.scene : !previous) return arenaStageChanged;
    if (previous) {
      this._foundrySet = null;
      previous.dispose();
      this._keyLightOffset = null;
    }
    if (active) {
      // The title builds no Foundry any more (its picture is the authored plate), so the hall is
      // always built here, behind the loading veil.
      const set = createFoundrySet(this.scene, {
        renderer: this.renderer,
        nocturne: this._nocturne,
        gpu: this.state?.render?.gpu || null,
        shadows: this.state.settings?.video?.shadows !== false,
        // The entry event names only the arena. The run beside it carries the level's stamp.
        stagedWalls: !!(foundryLevelOf(run) || foundryLevelOf(this.state?.run)),
      });
      this._foundrySet = set;
      // R27: the hall's programs for the flight rig must be linked before the veil lifts. The title
      // no longer warms them, so the launch's own compile is a named hard gate the reveal waits on.
      // Only device or allocation failures of this warm-up can interrupt the launch.
      registerHardAdmissionGate(this.state.render, 'foundry-hall', this._admitFoundryHallForFlight(set), {
        generation: this.state?.render?.admissionRunGeneration, fatal: true,
      });
      const pos = this.state.entities.get(this.state.playerId)?.pos;
      const anchor = this._foundryHallAnchor;
      if (anchor) set.anchorHall(anchor);
      else if (pos) Object.assign(set.center, foundryHallAnchorForStart(pos));
      const install = this._foundryArenaToyInstall;
      if (install) set.installArenaToys?.(install.toySpecs, install.installedAtSim, install.foundryMachineStartedAt, install.fieldSpecs);
      this._replayFoundryPressCues?.(set);
      this._replayFoundryWalls?.(set);
      if (this._foundryTally) set.updateTally(this._foundryTally.wave, this._foundryTally.remaining);
      set.frame(0, this._frameMembrane, arenaStageFrameOptions(this));
      set.ready.then(() => {
        if (this._foundrySet === set) {
          this._markShadowReceiversDirty();
          if (this.state?.render && typeof this.state.render.compileObjectPipelines === 'function') {
            void this.state.render.compileObjectPipelines(set.root, { debugBy: 'foundry-set-ready' });
          }
        }
      }).catch(error => stormWarn('foundry-set-assets', '[render] Foundry scenery asset admission failed', error));
    }
    // Admit materials against the new room's light census before sector warm-up begins.
    this.spaceBg?.syncBackdropVisibility();
    // Entering the Foundry used to force the sun shadow on over a Shadows Off setting. The set is
    // lit by its own practicals; the shadow map follows the player's choice like every sector.
    this._shadowSettingOn = this.state.settings?.video?.shadows !== false;
    this._markShadowReceiversDirty();
    this._ensureKeyLightShadows();
    this._syncShadowMapEnabled();
    this._updateShadowFollow(true);
    return true;
  },

  // The non-Foundry arenas own a presentation stage, either open space or a legacy deck.
  _syncArenaStageSet(event, run) {
    const active = isArenaStageEntry(event, run?.arenaId, run?.kind);
    const previous = this._arenaStageSet;
    const sameArena = previous?.arenaId === run?.arenaId;
    const spaceRun = active && isSpaceLevelArena(run.arenaId) && (run.ruleset === SWARM_RULESET
      || (run.ruleset == null && sameArena && previous?.spaceLevel === true));
    const installedSpace = this._arenaStageSpace;
    const space = spaceRun && installedSpace?.arenaId === run.arenaId
      && (run.retireToken == null || run.retireToken === installedSpace.token) ? installedSpace : null;
    const spaceToken = spaceRun ? (space?.token ?? run.retireToken ?? null) : null;
    if (active && sameArena && previous?.root?.parent === this.scene
      && (previous.spaceLevel === true) === spaceRun
      && (spaceToken == null || previous.spaceToken == null || previous.spaceToken === spaceToken)) {
      if (space && (previous.spaceToken !== space.token
        || previous.center.x !== space.at.x || previous.center.z !== space.at.z)) {
        previous.center.x = space.at.x;
        previous.center.z = space.at.z;
        previous.spaceToken = space.token;
        previous.frame(0, { membrane: this._frameMembrane });
      }
      return false;
    }
    if (!active || (installedSpace && installedSpace.arenaId !== run?.arenaId)) this._arenaStageSpace = null;
    if (!active && !previous) return false;
    if (previous) {
      this._arenaStageSet = null;
      previous.dispose();
    }
    if (active) {
      const set = createArenaStageSet(this.scene, run.arenaId, {
        renderer: this.renderer,
        nocturne: this._nocturne,
        gpu: this.state?.render?.gpu || null,
        shadows: this.state?.settings?.video?.shadows !== false,
        // Open-space sets belong to the Swarm run that builds their static hulls and fixed
        // anchor. Other rulesets keep the shipped deck stage and pilot-anchored law.
        spaceRun,
      });
      this._arenaStageSet = set;
      set.spaceToken = space?.token ?? null;
      // A zero-g level's anchor is fixed once per run; otherwise the stage follows the pilot's
      // entry position exactly as the closed arenas always have.
      const pos = space?.at || this.state.entities.get(this.state.playerId)?.pos;
      if (pos) { set.center.x = pos.x; set.center.z = pos.z; }
      set.frame(0, { membrane: this._frameMembrane });
      set.ready.then(() => {
        if (this._arenaStageSet === set) {
          this._markShadowReceiversDirty?.();
          if (this.state?.render && typeof this.state.render.compileObjectPipelines === 'function') {
            void this.state.render.compileObjectPipelines(set.root, { debugBy: 'arena-stage-ready' });
          }
        }
      }).catch(error => stormWarn('arena-stage-assets', '[render] Arena stage scenery asset admission failed', error));
    }
    this._markShadowReceiversDirty?.();
    return true;
  },

  // The arena notice can arrive before the run mirror. Once the run names its arena,
  // keep the actual scene attachment in agreement through subsequent sector events.
  _reconcileFoundrySetWithRun() {
    const state = this.state;
    const run = state?.run;
    if (state?.mode !== 'flight' || run?.kind !== 'survival' || !run.arenaId) return false;
    const previousSpaceArena = this._arenaStageSet?.spaceLevel === true;
    const changed = this._syncFoundrySet('swarm:arenaEntered', run);
    // Circuit room changes can mount a different arena without a sector-entry event.
    if (changed && (previousSpaceArena || this._arenaStageSet?.spaceLevel === true)) {
      this._applySectorLook?.(arenaSectorForEntry(state, state.world?.currentSectorId));
    }
    return changed;
  },

  _advanceFoundrySet(dt) {
    // The arena stage advance must not hide behind the Foundry early-out: the eight stage
    // arenas exist exactly where there IS no Foundry set.
    const set = this._foundrySet;
    if (!set && !this._arenaStageSet) return;
    const options = arenaStageFrameOptions(this);
    this._arenaStageSet?.frame(dt, options);
    if (!set) return;
    // An install event can precede publication of the worker's entity rows. Use
    // the current room's actual collision poses, including any spawn relocation.
    if (set.installBanks(this.state.entityList, this.state.run?.wave)) this._shadowMapDirty = true;
    set.tintBodies(this._entityFrame?.shipAux, this._asteroidInstancePool, this.scene);
    const flight = this.state.run?.telemetry;
    options.saucerFlight = flight?.saucerFlight === true && flight.discharge !== true && this.state.mode === 'flight';
    set.frame(dt, this._frameMembrane, options);
    updateIronMawFirebox(this, dt);
  },
};
