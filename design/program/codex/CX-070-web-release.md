# CX-070: The web release. Strangers open a link and play a smooth, complete game: fast, cached, honest about limits

Chunk: M/I · Wave 3 · Owners: `vercel.json`, `scripts/deploy-web.mjs` (`--preview`, `--prod`, `--snapshot`),
`npm run build:bundle` → `build/web`, and WEB-FIRST-RUN-1's receipt (2026-12-01: cold-path measure, audio unlock, the
preset at boot, the controls card, refusal pages)

## The truth
The owner's show is 2026-12-01. The lead deploys the verified show snapshot to Vercel production. The build ships about
606 MB, with COOP `same-origin` and COEP `credentialless` so the game runs cross-origin isolated. Git deploys are
disabled: the lead deploys by CLI. **Never deploy to production without the owner's or lead's instruction, and never
print tokens.**

## Build
1. **Caching:**
   - content-hashed filenames for every asset;
   - `Cache-Control: public, max-age=31536000, immutable` for hashed assets and `no-cache` for `index.html`, set in
     `vercel.json` headers;
   - a service worker that caches the title and first-run tiers (CX-002) for instant second visits, versioned by build
     hash, never serving a stale `index.html`.
2. **Payload:** CX-002's tiers on the web. Target ≤ 25 MB before the title, and stream the rest.
3. **A browser matrix,** each with a short Playwright smoke (title → Swarm → round 1 → Run Over): Chrome, Edge and
   Firefox on Windows and macOS (Safari if WebGL2 and isolation work; otherwise the honest refusal page).
4. **No accounts, no tracking, no analytics.** An error log goes to the console only.
5. **A preview-first flow:** `deploy-web.mjs --preview` then the smoke against the preview URL, and only then `--prod`,
   by a human instruction.

## Targets
| Target | Measure |
|---|---|
| A second visit reaches the title in ≤ 3 s on 50 Mbps | the measure script |
| A first visit reaches the title in ≤ 10 s on 50 Mbps | the same |
| The smoke passes on Chrome, Edge and Firefox | Playwright |
| Response headers are correct on the preview | `curl -I` checks in a script |

## Don'ts
- Never commit `.vercel/`. Never print a token. Never put the project's linked name in a file.
