import assert from 'node:assert/strict';
import test from 'node:test';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { SURVIVAL_ARENAS } from '../src/data/survivalArenas.js';
import { encodeSwarmCourse, decodeSwarmCourse } from '../src/data/swarmQuickStart.js';
import { recordRulesFor, useCrucibleMetaStorage } from '../src/systems/survivalRecords.js';
import { buildSwarmCourseRequest, clearCrucibleSetup, lastCrucibleSetup } from '../src/ui/crucibleLaunch.js';
import { crucibleScreen, crucibleResultsScreen } from '../src/ui/screens/crucible.js';
import { dispatch, installDom } from './helpers/mini-dom.mjs';

const course = { arenaId: 'helios_core', seed: 47 };
const code = 'ROOM1-HELIOS_CORE-1B';

test('the short course carries exactly the arena and an unambiguous positive seed', () => {
  assert.equal(encodeSwarmCourse({ ...course, hullId: 'private', xp: 5000 }), code);
  assert.deepEqual(decodeSwarmCourse('  ' + code.toLowerCase() + '  '), course);
  for (const { id: arenaId } of SURVIVAL_ARENAS) {
    const room = { arenaId, seed: 0xffffffff };
    assert.deepEqual(decodeSwarmCourse(encodeSwarmCourse(room)), room);
  }
  for (const invalid of ['ROOM2-HELIOS_CORE-1B', 'ROOM1-MISSING-1', 'ROOM1-HELIOS_CORE-0',
    'ROOM1-HELIOS_CORE-01B', 'ROOM1-HELIOS_CORE-1Z141Z4', code + '-MORE', code + '.1', null]) {
    assert.equal(buildSwarmCourseRequest(invalid), null);
  }
});

function withScreen(t, definition, result = null) {
  clearCrucibleSetup();
  useCrucibleMetaStorage({ getItem: () => null, setItem() {}, removeItem() {} });
  const { document, restore } = installDom();
  const screen = Object.create(definition);
  t.after(() => {
    try { screen.dispose?.(); } finally {
      restore();
      useCrucibleMetaStorage(null);
      clearCrucibleSetup();
    }
  });
  document.addEventListener = (...args) => document.body.addEventListener(...args);
  document.removeEventListener = (...args) => document.body.removeEventListener(...args);
  const create = document.createElement.bind(document);
  document.createElement = tag => {
    const node = create(tag);
    node.append = (...children) => children.forEach(child => node.appendChild(
      typeof child === 'string' ? document.createTextNode(child) : child));
    node.prepend = child => node.insertBefore(child, node.firstChild);
    node.replaceChildren = (...children) => {
      for (const child of [...node.childNodes]) node.removeChild(child);
      node.append(...children);
    };
    return node;
  };
  const root = document.body.appendChild(document.createElement('div'));
  const bus = createBus();
  const launches = [];
  bus.on('game:new', p => launches.push(p.crucibleSetup));
  const state = createGameState(4242);
  if (result) {
    state.ui.screenStack = ['crucibleResults'];
    state.run = { kind: 'survival', phase: 'ended', ...result };
  }
  screen.mount(root, { state, bus, registry: { get: k => k === 'survivalResults' ? { lastResult: () => result } : null } });
  return { root, launches };
}

function checkCourse(launches) {
  assert.equal(launches.length, 1);
  const [config] = launches;
  assert.equal(config.practice, true);
  assert.equal(recordRulesFor({}, config).mode, 'practice');
  assert.equal(config.survivalSetup.seed, course.seed);
  assert.equal(config.survivalSetup.arenaId, course.arenaId);
  assert.equal(config.zeroScrapOpening, true);
  assert.equal(config.survivalSetup.wave, 1);
  assert.equal(config.dailyDateKey, undefined);
  assert.equal(config.ghostHash, undefined);
  assert.equal(config.pilot, undefined);
}

test('fresh profile rejects an unsupported course then launches practice through the share drawer', t => {
  const { root, launches } = withScreen(t, crucibleScreen);
  root.querySelector('.orr-door-drawer').click();
  const input = root.querySelector('.sf-crd-code');
  const use = input.parentNode.querySelector('button');
  input.value = code.replace('ROOM1', 'ROOM2');
  dispatch(input, 'input');
  use.click();
  assert.equal(lastCrucibleSetup(), null);
  assert.equal(launches.length, 0);
  input.value = code;
  dispatch(input, 'input');
  assert.equal(use.textContent, 'Play unranked');
  use.click();
  use.click();
  checkCourse(launches);
});

test('the finished Run Over plate lets a pilot play the room without inheriting a build', t => {
  const { root, launches } = withScreen(t, crucibleResultsScreen, {
    ruleset: 'swarm', outcome: 'defeat', wave: 5, ...course, pilot: { nodes: { shot: 3 } },
  });
  root.querySelector('.sf-runover__share-toggle').click();
  assert.equal(root.querySelector('[aria-label="Swarm course code"]').value, code);
  const play = root.querySelector('[aria-label="Rematch this course in unranked practice"]');
  play.click();
  play.click();
  checkCourse(launches);
});
