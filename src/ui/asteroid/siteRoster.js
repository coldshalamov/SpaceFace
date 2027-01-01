// The player's machines in words: the crest chip's count and the Site drawer's first list.
import { machineMark } from './machineMark.js';
import { pluralWord } from '../numberFormat.js';
import { industryReadout } from '../screens/industryReadout.js';
import { commodityName, machineLensModel } from './inspector.js';

// A machine in one of these states has stopped and wants the player. The renderer raises its
// want-chip for the same ones.
export const FAULT_STATES = new Set(['no-power', 'starved', 'backlogged', 'no-network', 'no-geology',
  'no-pods', 'overheat', 'stalled', 'raided']);

const hasStopped = (m) => !!m?.status && FAULT_STATES.has(m.status.state);

export function machineTally(machines) {
  const list = Array.isArray(machines) ? machines : [];
  return { total: list.length, stopped: list.filter(hasStopped).length };
}

// The header chip answers "is my site working?": how many machines, how many have stopped, what
// leaves the rock in a day, and how well the rock was dug in the words the rock report uses
// ("Dug: grade D"), never a bare letter beside "Dug".
export function industryChipText(projection) {
  if (!projection) return '';
  const { total, stopped } = machineTally(projection.machines);
  const perDay = industryReadout({ sites: [projection] }).lines[0]?.outputPerDay || 0;
  const grade = projection.seating && projection.seating.grade;
  return [
    stopped ? `${stopped} of ${total} machines stopped` : `${total} ${pluralWord(total, 'machine')}`,
    perDay > 0 ? `${perDay} units a day` : null,
    grade ? `Dug: grade ${grade}` : null,
  ].filter(Boolean).join(' · ');
}

/** One row per machine, the stopped ones first: its name, what it makes, and its one fault. The
 *  name, the numbers and the fault line are the board lens's own, so the two never disagree. */
export function siteRoster(machines) {
  return machines.map((m) => {
    const card = machineLensModel(m);
    const stopped = hasStopped(m);
    const rates = Object.entries(m.status?.ratePerMin || {}).filter(([, n]) => Number(n) > 0);
    return {
      id: m.id,
      defId: m.defId,
      name: card.name,
      tone: card.lamp,
      stopped,
      makes: rates.length
        ? rates.map(([id, n]) => `${Number(n).toFixed(1)} ${commodityName(id)} a minute`).join(', ')
        : (stopped ? '' : card.numerals),
      note: card.body || '',
      col: m.col,
      row: m.row,
    };
  }).sort((a, b) => Number(b.stopped) - Number(a.stopped));
}

/** Draw the list into ui.roster. Rebuilt only when a row changes, so the drawer's twice-a-second
 *  refresh never drops the focus. */
export function renderRoster(ui, roster, onPick) {
  const sig = roster.map((m) => `${m.id}|${m.defId}|${m.tone}|${m.makes}|${m.note}`).join('\n');
  if (ui.rosterSig === sig) return;
  ui.rosterSig = sig;
  const host = ui.roster;
  const active = document.activeElement;
  const focused = host.contains(active) ? active.dataset.machine : null;
  host.textContent = '';
  if (!roster.length) {
    const none = document.createElement('p');
    none.className = 'aw-site-reason';
    none.textContent = 'Nothing built here yet.';
    host.appendChild(none);
  }
  for (const m of roster) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `aw-roster-row${m.stopped ? ' stopped' : ''}`;
    btn.dataset.machine = m.id;
    btn.title = 'Show on the rock';
    const dot = document.createElement('i');
    dot.className = `aw-dot ${m.tone}`;
    dot.setAttribute('aria-hidden', 'true');
    const name = document.createElement('b');
    name.textContent = m.name;
    const makes = document.createElement('span');
    makes.className = 'aw-roster-makes';
    makes.textContent = m.makes;
    const note = document.createElement('span');
    note.className = 'aw-roster-note';
    note.textContent = m.note;
    // Only local, fixed SVG paths enter the icon. Machine text stays text.
    const mark = document.createElement('span');
    mark.className = 'aw-roster-icon';
    mark.innerHTML = machineMark(m.defId);
    mark.appendChild(dot);
    btn.append(mark, name, makes, note);
    btn.addEventListener('click', () => onPick(m));
    host.appendChild(btn);
    if (m.id === focused) btn.focus({ preventScroll: true });
  }
}
