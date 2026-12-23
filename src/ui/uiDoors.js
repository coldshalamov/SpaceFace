// src/ui/uiDoors.js — which interface pieces exist in which game (FND-STRUCT-DOOR-UI).
//
// Every piece that belongs to one game is a row here, and a row is the only thing that builds it:
// uiRoot owns the pieces both games share and this owns the rest. A Swarm run never builds an
// Adventure piece, Adventure never builds a Swarm one, and the title builds neither. A row with no
// door is Adventure's, so a new prompt cannot reach a Swarm run by omission.

import { inSwarmRun } from './swarmGlass.js';
import { survivalHud } from './survivalHud.js';
import { createSwarmRunHud } from './swarmHudLayer.js';
import { createSwarmWagerPrompt } from './swarmWagerPrompt.js';
import { createMarketNews } from './marketNews.js';
import { createPhysicalJobsPrompt } from './physicalJobsPrompt.js';
import { createBlackFlagPrompt } from './blackFlag.js';
import { createLogbookRecap } from './logbookRecap.js';
import { mountNemesisComms } from './nemesisComms.js';
import { createEncounterChoicePrompt } from './encounterChoicePrompt.js';
import { createAftermathChoicePrompt } from './aftermathChoicePrompt.js';
import { createLongBerthPrompt } from './longBerthPrompt.js';
import { createCrewPrompt } from './crewPrompt.js';
import { createLawfulInspectionPrompt } from './lawfulInspectionPrompt.js';
import { mountProExperiencesBrowser } from '../features/proExperiencesBrowser.js';
import { createWingmanRadial } from './wingmanRadial.js';
import { createFieldBuildMode } from './fieldBuild/fieldBuildMode.js';

export const DOOR_SWARM = 'swarm';
export const DOOR_ADVENTURE = 'adventure';

const uiLayer = () => document.getElementById('ui-root');

/** A piece uiRoot keeps under `id`: built when its door opens, destroyed when it shuts. */
const piece = (id, create, door) => ({
  id,
  door,
  mount(ui) { ui[id] = create(ui.ctx, ui); },
  unmount(ui) {
    const live = ui[id];
    ui[id] = null;
    if (live) (live.destroy || live.dispose).call(live);
  },
});

/** The half of a shared piece that only Adventure has. */
const adventureHalf = (id) => ({
  id: `${id}:adventure`,
  mount(ui) { ui[id]?.mountAdventure?.(); },
  unmount(ui) { ui[id]?.unmountAdventure?.(); },
});

export const UI_DOOR_ROWS = Object.freeze([
  piece('swarmRunHud', (ctx) => createSwarmRunHud({ bus: ctx.bus, readView: (st) => survivalHud.swarmRunView(st) }), DOOR_SWARM),
  piece('swarmWagerPrompt', createSwarmWagerPrompt, DOOR_SWARM),

  adventureHalf('comms'), // hail chip and deck, law tape, radio log, parley, signal, recovery, endings
  adventureHalf('hud'), // the hold line and the cargo bag
  piece('marketNews', createMarketNews),
  piece('physicalJobsPrompt', createPhysicalJobsPrompt),
  piece('blackFlagPrompt', createBlackFlagPrompt),
  piece('logbookRecap', createLogbookRecap),
  // The flight keys ignore anything inside #ui-root and the flight mouse binds to the canvas, so the
  // panel cannot fire the ship; claimInput only has to free a locked pointer to make it clickable.
  piece('nemesisComms', ({ bus, state }) => mountNemesisComms({
    root: uiLayer(), bus, state,
    claimInput: () => {
      if (document.pointerLockElement) document.exitPointerLock?.();
      return () => {};
    },
  })),
  piece('encounterChoicePrompt', createEncounterChoicePrompt),
  piece('aftermathChoicePrompt', createAftermathChoicePrompt),
  piece('longBerthPrompt', createLongBerthPrompt),
  piece('crewPrompt', createCrewPrompt),
  piece('lawfulInspectionPrompt', createLawfulInspectionPrompt),
  piece('proExperiences', (ctx) => mountProExperiencesBrowser({ ...ctx, root: uiLayer() })),
  piece('wingmanRadial', createWingmanRadial),
  piece('fieldBuild', createFieldBuildMode),
]);

export const rowDoor = (row) => (row.door === DOOR_SWARM ? DOOR_SWARM : DOOR_ADVENTURE);

/** The door the live state stands behind; `held` while neither flight nor the menu says. */
export function doorOfState(state, held = null) {
  if (state?.mode === 'flight') return inSwarmRun(state) ? DOOR_SWARM : DOOR_ADVENTURE;
  return state?.mode === 'menu' ? null : held;
}

/**
 * Opens and shuts the doors for one uiRoot. A launch or an accepted load picks its door behind the
 * veil, before any system announces the new world; `sync` then holds the glass to the live state.
 */
export function createUiDoors(ui, rows = UI_DOOR_ROWS) {
  const { bus } = ui.ctx;
  const mounted = new Set();
  let door = null;
  // The door of the launch or load under way, and whether its world has been announced. Until the
  // live state agrees with it, that state is still the old game's (or, for Swarm, a run not begun).
  let arriving = null;
  let landed = false;

  function open(next) {
    if (next === door) return;
    door = next;
    for (const row of rows) {
      if (rowDoor(row) === door || !mounted.delete(row)) continue;
      try { row.unmount(ui); } catch (e) { console.error('[ui] could not unmount', row.id, e); }
    }
    for (const row of rows) {
      if (rowDoor(row) !== door || mounted.has(row)) continue;
      mounted.add(row);
      try { row.mount(ui); } catch (e) { console.error('[ui] could not mount', row.id, e); }
    }
  }
  function arrive(next) { arriving = next; landed = false; open(next); }
  function settle() { arriving = null; open(doorOfState(ui.state, door)); }
  let intent = null;

  const offs = [
    bus.on('game:new', (opts) => arrive(intent = opts?.crucibleLaunch === true ? DOOR_SWARM : DOOR_ADVENTURE)),
    // A load can still be refused, so a live game keeps its door until the restore begins.
    bus.on('game:load', () => { intent = DOOR_ADVENTURE; if (door === null) arrive(intent); }),
    bus.on('save:restoring', () => arrive(intent = DOOR_ADVENTURE)),
    bus.on('game:retryStart', () => { if (intent) arrive(intent); }),
    bus.on('game:started', () => { landed = true; }),
    bus.on('save:loaded', () => { landed = true; }),
    bus.on('save:error', () => { if (arriving === DOOR_ADVENTURE) settle(); }),
    bus.on('game:startFailed', settle),
    bus.on('game:exitToMenu', () => { arriving = null; open(null); }),
  ];
  settle();

  return {
    get door() { return door; },
    mountedIds: () => rows.filter((row) => mounted.has(row)).map((row) => row.id),
    /** Per frame: hold the glass to the live state once the world it was opened for is here. */
    sync() {
      if (arriving && (!landed || doorOfState(ui.state) !== arriving)) return;
      settle();
    },
    destroy() {
      for (const off of offs.splice(0)) off?.();
      open(null);
    },
  };
}
