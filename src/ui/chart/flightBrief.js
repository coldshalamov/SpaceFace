import { PASSAGE_BY_SECTOR, PASSAGE_ENTRY, PASSAGE_EXIT, PASSAGE_REFILL, PASSAGE_ZONES, passageBest, passageFreight } from '../../data/flightPassages.js';
import { VAULT_BY_SECTOR, VAULT_ZONES } from '../../data/wreckVaults.js';
import { passageBroadcast } from '../../data/passageBroadcast.js';
import { passageJobFor, passageTimeKey } from '../../data/passageJobs.js';
import { isFlightZone } from '../../data/sectorZones.js';
import { getPromptDevice, promptLabel, VIEW_CLICK_LABEL } from '../bindings.js';
import { chaseIntro, verbChipKey } from '../controlPrompts.js';
import { escapeHtml } from '../views/identity.js';

// A passage or vault keeps its sector's encounter type. Index its activity
// separately so a pilot needn't guess its name or wait for a hazard report.
const PASSAGE_CHART = { label: 'Flight passage', terms: 'passages overhead dive' };
const VAULT_CHART = { label: 'Wreck vault', terms: 'vaults maze' };
export function flightSite(zone) {
  if (!isFlightZone(zone?.id)) return null;
  return zone.id.startsWith('zone_passage_') ? PASSAGE_CHART : VAULT_CHART;
}

function siteFor(id, sid) {
  if (typeof id !== 'string') return null;
  const site = id.startsWith('zone_passage_') ? PASSAGE_BY_SECTOR[sid] : VAULT_BY_SECTOR[sid];
  return site && 'zone_' + site.id === id ? site : null;
}

export function flightSearch(zone, sid, activity) {
  const site = siteFor(zone.id, sid), job = passageJobFor(site);
  return [activity.terms, zone.reason, zone.name?.replaceAll('’', "'"), zone.name?.replaceAll('’', ''),
    site?.crest && 'crest climb green hoops', site?.bank && 'bank pink ricochet', job?.name, job?.prompt,
    site?.trap && ('trap ambush ' + (site.trap.kind === 'drain' ? 'lightning drum' : 'orange vent'))]
    .filter(Boolean).join(' ');
}

function jobRecord(state, site) {
  const flags = state.story?.flags;
  const pace = site.vents ? ['weave', 'rise', 'mixed'] : site.id === 'vault_io_reach' ? ['quiet', 'loud'] : [''];
  const marks = [];
  for (const key of pace) {
    const time = flags?.[passageTimeKey(site, key)];
    if (Number.isSafeInteger(time) && time > 0) {
      marks.push((key === 'rise' ? 'breach' : key || 'Best') + ' ' + (time / 1000).toFixed(2) + 's');
    }
  }
  if (site.id === 'passage_phoebe_echo') {
    const mask = flags?.[site.id + '_drums'];
    const drums = site.bars.filter(([key]) => key === 'drum');
    const rung = drums.filter((_, i) => mask & (1 << i)).length;
    if (rung) marks.unshift(rung + '/' + drums.length + ' rung');
  }
  return marks.join(' · ');
}

// Reuse the exact selectable entrance. Browsing another sector must not touch
// its residents or teach the pilot the identity of an unscanned cargo contact.
export function chartedFlights(state, sectors, makeTarget) {
  const here = state.world?.currentSectorId;
  const targets = [];
  for (const sector of sectors) {
    for (const zones of [PASSAGE_ZONES, VAULT_ZONES]) {
      const z = zones[sector.id]?.[0];
      if (!z) continue;
      const site = siteFor(z.id, sector.id);
      const remote = sector.id !== here;
      const destination = sector.name || sector.id;
      const target = makeTarget({ ...z, ...z.center, typeLabel:destination }, sector.id);
      if (remote) target.destinationName = destination;
      const job = passageJobFor(site);
      const details = [remote ? destination : 'Here', flightSite(z).label];
      if (job) {
        details.push(job.name);
        const record = jobRecord(state, site);
        if (record) details.push(record);
      }
      else if (site.crest) details.push('Green hoops');
      else if (site.bank) details.push(site.bank.kind === 'shot' ? 'Bank Shot' : 'Bank a load');
      if (site.trap) details.push(site.trap.kind === 'drain' ? 'Shield trap' : 'Slag vents');
      if (site.flank) {
        const lines = site.crest ? ['flank', 'dive', 'crest'] : ['flank', 'dive'];
        const flown = lines.filter(route => passageBest(state, site, route)).length;
        if (flown) details.push(flown + '/' + lines.length + ' flown');
        const tons = Math.max(...lines.map(route => passageFreight(state, site, route)?.tons || 0));
        if (tons) details.push(tons + ' t tow');
      }
      target.detail = details.join(' · ');
      targets.push(target);
    }
  }
  return targets.sort((a, b) => Number(b.sectorId === here) - Number(a.sectorId === here));
}

// Through the entrance looking forward, +Z is up the paper and +X to port.
// Read the actual beams and bends. A cargo contact is the scanner's to reveal.
function plan(state, site) {
  const strokes = site.bars.map(([, x, z, length, yaw, low], index) => {
    const kind = site.bank?.index === index ? 'bank' : (site.flank ? x === 0 : low) ? 'bridge' : 'wall';
    return `<path class="gm-fb-${kind}" transform="translate(${-x} ${-z}) rotate(${yaw})" d="M${-length/2} 0h${length}"/>`;
  });
  for (const { index, side, y } of site.vents || []) {
    const z = site.bars[index][2];
    strokes.push(`<circle class="gm-fb-stud" cx="${-side}" cy="${-z}" r="13"/>`,
      `<path transform="translate(0 ${-z}) scale(1 ${y < 0 ? -1 : 1})" d="M-22 15L0 -10L22 15" stroke="${y < 0 ? '#53ccff' : '#98ffde'}" stroke-width="10"/>`);
  }
  if (site.id === 'passage_phoebe_echo') {
    const mask = state.story?.flags?.[site.id + '_drums'];
    let n = 0;
    for (const [kind, x, z] of site.bars) {
      if (kind !== 'drum') continue;
      const rung = mask & (1 << n++);
      strokes.push(`<circle cx="${-x}" cy="${-z}" r="15" fill="${rung ? '#ffe085' : '#152237'}" stroke="#ffe085" stroke-width="6"/>`);
    }
  }
  for (const i of site.trap?.bars || []) {
    const [, x, z] = site.bars[i];
    const arc = site.trap.kind === 'drain';
    const mark = arc ? 'M11 -25L-15 2H13L-11 25' : `M${-Math.sign(x) * 14} -16L${Math.sign(x) * 14} 0L${-Math.sign(x) * 14} 16`;
    strokes.push(`<path transform="translate(${-x} ${-z})" d="${mark}" stroke="${arc ? '#24eaff' : '#ff7436'}" stroke-width="12"/>`);
  }
  if (site.flank) {
    const turns = site.flank.map(([x, z]) => `${-x} ${-z}`).join(' ');
    strokes.push(`<path class="gm-fb-outer" d="M0 ${-PASSAGE_ENTRY} L${turns} 0 ${-PASSAGE_EXIT}"/>`,
      ...site.flank.map(([x, z]) => `<circle cx="${-x}" cy="${-z}" r="8" class="gm-fb-stud"/>`),
      `<path class="gm-fb-inner" d="M-10 ${-PASSAGE_ENTRY} V${-PASSAGE_EXIT} M10 ${-PASSAGE_ENTRY} V${-PASSAGE_EXIT}"/>`,
      `<path d="M-28 -216 L0 -252 L28 -216" stroke="currentColor" stroke-width="8"/>`);
  }
  return `<svg viewBox="-316 -286 632 610" fill="none" aria-hidden="true" focusable="false">
    <path d="M-300 0H300M0 -255V260" stroke="currentColor" opacity=".24" stroke-width="3" stroke-dasharray="5 17"/>
    ${strokes.join('')}
    <path d="M-31 302 L0 236 L31 302 0 289Z" fill="currentColor"/></svg>`;
}

const power = { charge:'capacitor', boost:'boost', shield:'shields' };
const bank = { shot:'Bank a shot off the pink plate.', load:'Bounce freight off the pink plate.' };

function split(state, site, route) {
  const best = passageBest(state, site, route);
  const tow = passageFreight(state, site, route);
  const label = Math.round(PASSAGE_REFILL[route] * 100) + '% ' + power[site.tactic];
  return label + (best ? `<br>Best ${(best / 100).toFixed(2)}s` : '')
    + (tow ? `<br>Tow ${tow.tons} t · ${(tow.cs / 100).toFixed(2)}s` : '');
}

// A top view would stack both Chase lines on top of one another. This side
// elevation reads left to right and shows where to start the descent.
function crestBrief(state, site) {
  if (!site.crest) return '';
  const path = site.crest.map(([z, y]) => `${z} ${-y}`).join(' ');
  return `<div class="gm-fb-crest">
    <svg viewBox="-305 -175 580 242" fill="none" aria-hidden="true">
      <path d="M-290 0H255" stroke="currentColor" opacity=".45" stroke-width="4" stroke-dasharray="12 10"/>
      ${site.spans.map(([, , z]) => `<path d="M${z} -17v34" stroke="#75dfff" stroke-width="20"/>`).join('')}
      <path d="M-297 0L${path} 245 0" stroke="currentColor" opacity=".6" stroke-width="6"/>
      ${site.crest.map(([z, y, r]) => `<ellipse cx="${z}" cy="${-y}" rx="11" ry="${r}" stroke="currentColor" stroke-width="8"/>`).join('')}
    </svg>
    <div><b>Green hoops · +${split(state, site, 'crest')}</b><br>${escapeHtml(site.crestCue)}</div>
  </div>`;
}

export function flightBrief(state, target) {
  if (target?.kind !== 'zone') return '';
  const site = siteFor(target.id, target.sectorId);
  if (!site) return '';
  const device = getPromptDevice();
  const view = device === 'kbm' ? VIEW_CLICK_LABEL + ' or ' + promptLabel('steeringView') : promptLabel('steeringView');
  const job = passageJobFor(site);
  const record = job && jobRecord(state, site);
  const flown = site.flank && ['flank', 'dive', 'crest'].some(r => passageBest(state, site, r));
  const remote = target.destinationName && target.sectorId !== state.world?.currentSectorId;
  const scan = device === 'touch' ? '' : verbChipKey(state, 'scanPulse');
  const pulse = scan ? 'Scan (' + escapeHtml(scan) + ')' : 'Scan';
  const reply = passageBroadcast(state, site.id);
  const outside = site.flank ? 'Gold turns · +' + split(state, site, 'flank')
    : site.vents ? 'Weave through both gold gaps.' : 'Weave around the ends of the walls.';
  const inside = site.flank ? 'Dive on blue · +' + split(state, site, 'dive')
    : site.vents ? 'Dive on blue. Start climbing as you reach the spar.' : 'Only the blue beams have room below.';
  return `<div class="gm-flight-preview">
    <div class="gm-ins-target-name">${escapeHtml(site.name)}</div>
    ${remote ? `<div class="gm-fb-lead"><b>${escapeHtml(target.destinationName)}</b> · Plot Course, then Engage Route to fly to the ${site.flank ? 'white' : 'violet'} entrance lights.</div>` : ''}
    <div class="gm-fb-lead">${escapeHtml(site.reason)}</div>
    ${job ? `<div class="gm-fb-job"><b>${escapeHtml(job.name)}</b> · ${pulse} at the entrance to ${escapeHtml(job.prompt)}.${record ? '<br>' + record : ''}</div>` : ''}
    <div class="gm-fb-plan">
      ${plan(state, site)}
      <div>
        <b class="gm-fb-high">Overhead</b>${outside}
        <b class="gm-fb-low">3D Chase</b>${inside}
      </div>
    </div>
    ${site.bank ? `<div class="gm-fb-bank-note">${bank[site.bank.kind]}</div>` : ''}
    ${crestBrief(state, site)}
    ${reply ? `<div class="gm-fb-lead"><b>Optional pursuit</b> · ${pulse} again on a signalling tow to call a ${escapeHtml(reply.name)}.</div>` : ''}
    <div class="gm-fb-keys"><b>${escapeHtml(view)}</b> switch view<br>${escapeHtml(chaseIntro(state, device))}
      ${!site.flank && !job ? `<br>${pulse} for a cargo contact.` : ''}</div>
    ${flown ? '<div class="gm-fb-lead"><b>Tow trial</b> · Tow 15 t or more into the white lights until they turn mint. Take both through every gate. Each body lights half. Stay attached. Heaviest wins, then fastest.</div>' : ''}
  </div>`;
}

// The symbol key normally sits under the action band. On a flight plan put
// it at the end of the scroll instead, so short windows still show the plan.
export function fitFlightBrief(root, active) {
  const content = root.querySelector('.gm-inspector-content');
  if (!content) return;
  const key = root.querySelector('.gm-parity-key');
  const destination = active ? content : root.querySelector('.gm-right-inspector');
  if (key && destination && key.parentNode !== destination) destination.appendChild(key);
  if (active) content.scrollTop = 0;
}
