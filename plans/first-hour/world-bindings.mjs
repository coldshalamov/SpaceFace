// Focused lifecycle probe. No game, save, worker, timer or network needed.
// Compare each owner's event counts against its own first registration.
import { createBus } from '../../src/core/eventBus.js';
import { createGameState } from '../../src/core/gameState.js';

const owners = ['world', 'survivorPod', 'recoveryEncounter', 'salvage', 'missions',
  'stationContacts', 'economyContracts', 'factions', 'traffic'];
const args = process.argv.slice(2);
const selected = args.length ? [...new Set(args)] : owners;
if (selected.some(name => !owners.includes(name))) {
  throw new Error('Choose from ' + owners.join(', '));
}

function fixture() {
  const bus = createBus();
  const witness = () => {};
  bus.on('sector:enter', witness);
  const counts = () => {
    const table = bus._listeners;
    if (!table.get('sector:enter')?.has(witness)) throw new Error('Lost unrelated sector:enter listener');
    const result = new Map();
    for (const [name, set] of table) {
      const n = set.size - Number(set.has(witness));
      if (n) result.set(name, n);
    }
    return result;
  };
  return { ctx: { state: createGameState(4242), helpers: {}, bus, registry: null }, counts };
}

const total = counts => [...counts.values()].reduce((sum, n) => sum + n, 0);
function standingDelta(sender, target) {
  const read = () => target.ctx.state.factions.faction_scn?.rep ?? 0;
  const before = read();
  sender.ctx.bus.emit('faction:repDelta', { factionId: 'faction_scn', delta: 2, reason: 'probe' });
  return read() - before;
}
function changes(a, b) {
  return [...new Set([...a.keys(), ...b.keys()])].filter(k => a.get(k) !== b.get(k));
}

console.log('owner | initial | third init | after destroy | old bus after switch | new bus after destroy');
for (const name of selected) {
  const module = await import('../../src/systems/' + name + '.js');
  const host = Object.create(module[name]);
  const a = fixture(), b = fixture();
  const deltas = [];
  const observe = (source, target = source) => {
    if (name === 'factions') deltas.push(standingDelta(source, target));
  };
  host.init(a.ctx);
  const first = a.counts();
  if (!first.size) throw new Error(name + ' did not register any listeners');
  observe(a);
  host.init(a.ctx);
  const second = a.counts();
  host.init(a.ctx);
  const third = a.counts();
  observe(a);
  host.destroy?.();
  const end = a.counts();
  observe(a);
  host.init(a.ctx);
  host.init(b.ctx);
  const old = a.counts(), next = b.counts();
  observe(a, b);
  host.destroy?.();
  const last = b.counts();
  observe(b);
  const bad = new Set([...changes(first, second), ...changes(first, third), ...changes(first, next),
    ...end.keys(), ...old.keys(), ...last.keys()]);
  console.log([name, ...[first, third, end, old, last].map(total)].join(' | '),
    bad.size ? 'FAIL ' + [...bad].slice(0, 4).join(', ') : 'PASS');
  if (bad.size) process.exitCode = 1;
  if (name === 'factions') {
    const expected = [2, 2, 0, 0, 0];
    console.log('  Standing deltas:', deltas.join(', '), 'expected', expected.join(', '));
    if (deltas.some((value, i) => value !== expected[i])) process.exitCode = 1;
  }
}
