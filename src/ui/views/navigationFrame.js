// Native chart chrome. All controls, IDs, hidden states, and route/engage boundaries are retained.
// HTML parameters are trusted, already-escaped fragments constructed by galaxyMap's own models.
const scaleMark = paths => `<svg class="gm-scale-mark" aria-hidden="true" focusable="false" viewBox="0 0 24 24"
  fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round">${paths}</svg>`;
const localMark = scaleMark('<path d="M3 9V3h6m6 0h6v6m0 6v6h-6M9 21H3v-6"/><path fill="currentColor" d="M12 7l4 10-4-2-4 2z"/>');
const systemMark = scaleMark('<circle cx="12" cy="12" r="3" fill="currentColor"/><ellipse cx="12" cy="12" rx="11" ry="6" transform="rotate(-36 12 12)"/><circle cx="19" cy="5" r="2" fill="currentColor"/>');
const galaxyMark = scaleMark('<path d="M3 15C2 7 11 2 16 6s-2 11-6 7M21 9c1 8-8 13-13 9s2-11 6-7"/><circle cx="12" cy="12" r="1.7" fill="currentColor"/>');

// The five chart commands share a stroke grid with the scale selector.
// Keep the words in the buttons for keyboard navigation and translation.
const railMark = paths => `<svg class="gm-command-mark" aria-hidden="true" focusable="false"
  width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor"
  stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${paths}</svg>`;
const bearing = railMark('<path d="M3 9V5l2-2h4m6 0h4l2 2v4m0 6v4l-2 2h-4m-6 0H5l-2-2v-4"/><path fill="currentColor" stroke="none" d="m12 5 5 7-5 7-5-7z"/>');
const record = railMark('<path d="M4 4h11l4 4v12H4zM14 4v5h5M8 12h7m-7 4h4"/><path d="M2 8h4M2 16h4"/>');
const exchange = railMark('<path d="M3 7h13m-4-4 4 4-4 4M21 17H8m4-4-4 4 4 4"/><path fill="currentColor" stroke="none" d="m21 4 2 3-2 3-2-3zM3 14l2 3-2 3-2-3z"/>');
const legend = railMark('<path d="m2 6 6-3 8 3 6-3v15l-6 3-8-3-6 3zM8 3v15m8-12v15"/><path d="m11 10 2 3m0-3-2 3"/>');
const divider = railMark('<circle cx="12" cy="6" r="3"/><path d="M12 1v2m-2 6L4 22M14 9l6 13M3 12q9 8 18 0M12 14v4"/>');

export function navigationFrameHtml({ lensChipsHtml = '', hintRowsHtml = '', layerButtonsHtml = '', legendHtml = '', markLegendHtml = '' } = {}) {
  return `
      <div class="gm-head k-title">
        <div class="gm-title-lockup">
          <h1 class="gm-title k-display k-t-title">Star Chart</h1>
          <p class="gm-stamp k-t-emph k-62"></p>
        </div>
        <div class="gm-search-container" role="search" aria-label="Chart places and services">
          <input type="text" class="gm-search-input k-input" placeholder="Find a place or service" aria-label="Find a place or service" aria-controls="gm-place-results" spellcheck="false" autocomplete="off" />
          <button class="gm-places-btn" type="button" aria-controls="gm-place-finder" aria-expanded="false">Browse</button>
          <div class="gm-search-results k-rows" id="gm-place-finder" aria-label="Places and services" hidden>
            <div class="gm-place-filters" role="group" aria-label="Flight sites and station services"></div>
            <div class="gm-place-list-title" role="status"></div>
            <div id="gm-place-results"></div>
          </div>
        </div>
        <div class="gm-rail">
          <span class="gm-rail-track" aria-hidden="true"><span class="gm-rail-marker"></span></span>
          <div class="gm-scale-buttons k-words k-words--row" role="group" aria-label="Map scale">
            <button class="gm-scale-btn k-word k-word--body" type="button" data-focus="local" aria-pressed="false">${localMark}Local</button>
            <button class="gm-scale-btn k-word k-word--body" type="button" data-focus="system" aria-pressed="false">${systemMark}System</button>
            <button class="gm-scale-btn k-word k-word--body" type="button" data-focus="galaxy" aria-pressed="false">${galaxyMark}Galaxy</button>
          </div>
          <span class="gm-level k-t-fine k-38">Scale <b data-level>GALAXY</b></span>
        </div>
        <div class="gm-weather k-t-fine k-38" id="gm-crest-weather" role="status" aria-live="polite"></div>
        <button class="gm-hint-btn k-word k-word--fine" type="button" aria-label="Map controls" aria-expanded="false">Controls</button>
        <button class="gm-close k-word k-word--fine" type="button" aria-label="Close Map">Close</button>
        <div class="gm-hints" hidden>
          <div class="gm-hints-title k-caps">Chart controls</div>
          ${hintRowsHtml}
          <div class="gm-hints-note k-t-fine k-38">Select an edge marker to inspect a station, gate, claim or hostile beyond the chart.</div>
        </div>
      </div>
      <div class="gm-body-container">
        <!-- ═══ LEFT RAIL ═══════════════════════════════════════════════════════════════════════
             SLICE C — PROGRESSIVE DISCLOSURE (ADR D9.9). This rail used to be four always-open
             stacked blocks (overlays, market intel, two legends) plus a footer. Every one of them
             was on glass at all times, including two pure reference legends the player consults
             perhaps twice — which is the reported density paradox exactly: "too little useful
             information, yet crowded".

             They are now disclosure sections and only ONE (Lenses, the primary tool) is open by
             default. Native details/summary elements are deliberate over a hand-rolled accordion:
             they are keyboard-operable, expose expanded/collapsed state to screen readers, and
             survive forced-colors without any JavaScript of ours. The information did not shrink;
             the default view did. -->
        <div class="gm-left-rail k-hang">
          <button class="gm-locate-goal" type="button" hidden>
            ${bearing}<span class="gm-locate-action">Find goal</span>
          </button>
          <button class="gm-details-toggle" type="button" aria-controls="gm-details" aria-expanded="false">${record}Details</button>
          <button class="gm-trade-toggle" type="button" aria-controls="gm-cargo-deck" aria-expanded="false">${exchange}Trade routes</button>
          <details class="gm-rail-sec" data-rail-sec="key">
            <summary class="gm-rail-sum k-caps">${legend}<span class="gm-rail-sum-t">Map key</span></summary>
            <div class="gm-rail-body">
              <div class="gm-rail-legend k-rows">
                <div class="gm-rail-title k-caps">Service marks</div>${legendHtml}
              </div>
              <div class="gm-rail-legend k-rows">
                <div class="gm-rail-title k-caps">Chart marks</div>${markLegendHtml}
              </div>
            </div>
          </details>
          <details class="gm-tools">
            <summary>${divider}Tools</summary>
          <div class="gm-lens-chips" role="group" aria-label="Chart layers">${lensChipsHtml}</div>
          <details class="gm-rail-sec" data-rail-sec="lenses">
            <summary class="gm-rail-sum k-caps"><span class="gm-rail-sum-t">Map layers</span></summary>
            <div class="gm-rail-body">
              <div class="gm-layer-buttons">${layerButtonsHtml}
              </div>
              <div class="gm-rail-commodity">
                <label for="gm-commodity-select" class="k-caps">Compare prices</label>
                <select id="gm-commodity-select" aria-label="Select Commodity"></select>
              </div>
            </div>
          </details>

          <details class="gm-rail-sec" data-rail-sec="missions">
            <summary class="gm-rail-sum k-caps"><span class="gm-rail-sum-t">Missions</span><span class="gm-rail-sum-n" data-mission-count></span></summary>
            <div class="gm-rail-body k-rows" id="gm-rail-missions"></div>
          </details>

          <details class="gm-rail-sec" data-rail-sec="bookmarks">
            <summary class="gm-rail-sum k-caps"><span class="gm-rail-sum-t">Bookmarks</span><span class="gm-rail-sum-n" data-bookmark-count></span></summary>
            <div class="gm-rail-body k-rows" id="gm-rail-bookmarks"></div>
          </details>

          <details class="gm-rail-sec" data-rail-sec="alternatives">
            <summary class="gm-rail-sum k-caps"><span class="gm-rail-sum-t">Route alternatives</span></summary>
            <div class="gm-rail-body k-rows" id="gm-rail-alternatives"></div>
          </details>

          </details>
        </div>

        <!-- Viewport -->
        <div class="gm-viewport">
          <canvas aria-label="Galaxy navigation map"></canvas>
        </div>

        <!-- ═══ RIGHT INSPECTOR ═════════════════════════════════════════════════════════════════
             SLICE C — DEPTH ON DEMAND. The inspector previously rendered its whole no-selection
             payload at once (command status + trade lanes + best-known quotes + a note). Now one
             tab is visible at a time and Overview is the default, so the panel answers the
             navigation questions first and everything else is one keystroke away rather than
             permanently stacked underneath.

             The tablist is a real ARIA tablist with roving tabindex and arrow-key traversal — see
             the _onTabKey handler. Tabs are NOT links and NOT divs-with-click. -->
        <div class="gm-right-inspector" id="gm-details" hidden>
          <div class="gm-tabs k-words k-words--row" id="gm-tabs" role="tablist" aria-label="Inspector detail"></div>
          <div class="gm-inspector-content k-rows">
            <!-- Slice A: the two "never lost" framing controls. They live ABOVE the target actions
                 and are never hidden, because their whole job is to be reachable at the moment the
                 pilot has lost the thread — which is exactly when nothing is selected. Both follow
                 the shipped engage-button contract: visibly disabled plus a spoken reason, never a
                 silent no-op. -->
            <div class="gm-frame-group" role="group" aria-label="Chart framing">
              <button class="gm-ins-btn gm-frame-btn k-word k-word--body" id="gm-return-ship-btn" type="button" data-framing="return-to-ship" disabled aria-disabled="true">Return to ship</button>
              <button class="gm-ins-btn gm-frame-btn k-word k-word--body" id="gm-frame-both-btn" type="button" data-framing="frame-both" disabled aria-disabled="true">Zoom: ship and destination</button>
              <div class="gm-frame-reason k-t-fine k-38" id="gm-frame-reason" aria-live="polite"></div>
            </div>
            <div class="gm-inspector-details" id="gm-tabpanel" role="tabpanel" tabindex="0">
              <div class="gm-inspector-empty">Select a place to see what’s there and set a course.</div>
            </div>
          </div>
          <!-- The action cluster is a pinned band under the scrollable detail, never part of its
               overflow: the whole point of the inspector is that "Set Waypoint" / "Engage Route"
               stays on the glass no matter how tall the tab strip or the selection body runs. -->
          <div class="gm-inspector-actions">
            <div class="gm-ins-note" id="gm-jump-customs" aria-live="polite" hidden></div>
            <button class="gm-ins-btn k-word k-word--primary" id="gm-set-course-btn" type="button" aria-describedby="gm-jump-customs" hidden disabled>Set Waypoint</button>
            <!-- SECONDARY PLOT (ADR D6). Contextual, never permanent: it reveals ONLY when the
                 primary action is a commitment — "Set Course & Jump" for an adjacent sector — and
                 stays hidden whenever the primary already IS "Plot Course", so the chart never
                 shows two buttons that do the same thing. Without it, plot-without-committing was
                 unreachable for every neighbouring destination, which is most of them. -->
            <button class="gm-ins-btn gm-plot-btn k-word k-word--emph k-word--primary" id="gm-plot-course-btn" type="button" hidden disabled>Plot Course</button>
            <div class="gm-plot-reason k-t-fine k-38" id="gm-plot-reason" aria-live="polite"></div>
            <!-- W1-8: engage is a SEPARATE control from plot, never the same button. -->
            <button class="gm-ins-btn k-word k-word--emph" id="gm-engage-route-btn" type="button" aria-describedby="gm-jump-customs" hidden disabled>Engage Route</button>
            <div class="gm-engage-reason k-t-fine k-38" id="gm-engage-reason" aria-live="polite"></div>
            <!-- Place context actions for the current selection. Each one is resolved from real
                 state and ships disabled-with-a-reason when it has no consumer. -->
            <div class="gm-place-actions" id="gm-place-actions" role="group" aria-label="Place actions"></div>
            <!-- PQ-183.02 chart notes: the player's own line on a selected mark. Lives in the
                 action band (not the scrollable detail) so it is always reachable; renders the
                 saved text or the edit field, never a fake placeholder note. -->
            <div class="gm-note-slot" id="gm-note-slot"></div>
          </div>
        </div>
      </div>
      <div class="gm-apron k-foot" id="gm-apron">
        <div class="gm-apron-ribbon">
          <div class="gm-ribbon" id="gm-route-ribbon" role="region" aria-label="Route" hidden>
            <div class="gm-ribbon-main">
              <p class="gm-ribbon-head k-sentence k-sentence--emph">
                <span class="gm-ribbon-status" id="gm-ribbon-status"></span>
                <span class="gm-ribbon-arrival" id="gm-ribbon-arrival"></span>
              </p>
              <ol class="gm-ribbon-legs" id="gm-ribbon-legs"></ol>
              <div class="gm-ribbon-meta k-t-fine k-38" id="gm-ribbon-meta"></div>
            </div>
            <div class="gm-ribbon-actions k-words k-words--row" id="gm-ribbon-actions" role="group" aria-label="Route control"></div>
            <div class="gm-ribbon-reason k-t-fine k-38" id="gm-ribbon-reason" aria-live="polite"></div>
          </div>
        </div>
        <div class="gm-deck" id="gm-cargo-deck" role="region" aria-label="Trade routes" hidden>
          <div class="gm-deck-head">
            <div class="gm-deck-title k-caps">Trade routes</div>
            <p class="gm-deck-note">Profit is estimated, less for risk and old prices.</p>
            <button class="gm-deck-sort k-word k-word--fine" id="gm-deck-sort" type="button" ></button>
          </div>
          <div class="gm-deck-table k-table" id="gm-deck-table"></div>
        </div>
      </div>
    `;
}
