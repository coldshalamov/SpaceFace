// Presentation only: readiness, cargo, consequences and route policy are supplied by the native
// missionPreflight/controller. *Html values are trusted renderer fragments, never raw user text.
import { escapeHtml } from './identity.js';

export function termRow(k, v, sub, { cls = '' } = {}) {
  return (
    `<li class="k-row k-row--static${cls ? ` ${cls}` : ''}">` +
      `<span class="k-62">${k}</span>` +
      `<span class="k-row__num sx-term__v">${v}${sub ? `<span class="k-row__sub sx-term__sub">${sub}</span>` : ''}</span>` +
    `</li>`
  );
}

/** The Accept word (or its final-disposition variant); disabled with its reason while blocked. */
export function commitWordHtml({ id, ready, readyLabel, blockedLabel, aria, focus, reason, blockedActionable = false }) {
  return (
    `<ul class="k-words k-words--row sx-dossier__foot">` +
      `<li><button type="button" class="k-word k-word--emph k-word--primary sx-ct-commit${focus ? ' is-attention' : ''}"` +
        ` data-accept="${escapeHtml(String(id))}"${ready || blockedActionable ? '' : ' disabled'} aria-label="${escapeHtml(aria)}">` +
        `<span>${ready ? readyLabel : blockedLabel}</span>` +
      `</button>` +
      (ready ? '' : `<span class="k-word-sub">${escapeHtml(reason)}</span>`) +
      `</li>` +
    `</ul>`
  );
}


/** INF-065: one mission's physical situation as a compact schematic strip — origin, span,
 *  destination, known lane danger, and the concrete approach. Pure data in, escaped HTML out. */
export function briefingDiagramHtml(diagram) {
  if (!diagram) return '';
  const span = diagram.span ? ` · ${escapeHtml(diagram.span)}` : '';
  const danger = diagram.dangerLabel != null
    ? ` · lane ${escapeHtml(diagram.dangerLabel)}`
    : ' · lane uncharted';
  return `<p class="k-sentence sx-dossier__briefing" aria-label="Mission briefing diagram">` +
    `${escapeHtml(diagram.origin)} → ${escapeHtml(diagram.destination)}${span}${danger}` +
    `${diagram.convoyGate ? ' · convoy must dock' : ''}` +
    `<br><span class="sx-dossier__approach">Approach: ${escapeHtml(diagram.approach.line)}</span></p>`;
}

export function contractDossierView({ typeName, titleHtml, clientHtml, reward, summary, routeHtml,
  riskHtml, termsHtml, readiness = {}, clausesHtml = '', focusAccept = false, action, briefingHtml = '' }) {
  return `<div class="sx-dossier${focusAccept ? ' is-attention' : ''}">
    <div class="sx-dossier__head">
    <p class="k-caps">${escapeHtml(typeName)}</p>
    <h2 class="k-display k-t-title sx-dossier__title">${titleHtml}</h2>
    <p class="k-sentence k-sentence--emph sx-dossier__client">${clientHtml}</p>
    </div>
    <div class="sx-dossier__body">
    <div class="k-hero k-hero--hero k-hero--signal sx-dossier__reward"><span class="k-hero__n">${escapeHtml(reward)}</span><span class="k-hero__w">cr on delivery</span></div>
    ${summary ? `<p class="k-sentence sx-dossier__summary">${escapeHtml(summary)}</p>` : ''}
    <p class="k-sentence sx-dossier__route" aria-label="Mission operation route">${routeHtml}</p>
    ${briefingHtml}
    <p class="k-sentence sx-dossier__risk">${riskHtml}</p>
    <ul class="k-rows sx-dossier__terms">${termsHtml}</ul>
    ${readiness.blocker ? `<p class="k-sentence k-bad sx-dossier__gate">${escapeHtml(readiness.blocker)}</p>`
      : readiness.warning ? `<p class="k-sentence sx-dossier__gate">${escapeHtml(readiness.warning)}</p>` : ''}
    ${clausesHtml ? `<ul class="k-words k-words--row sx-dossier__clauses" aria-label="Contract clauses">${clausesHtml}</ul>` : ''}
    </div>
    ${commitWordHtml(action)}
  </div>`;
}
