# HEAD-LINK-CLOSURE-1 — the push gate checks every module the game actually loads, not just src/

Seat: fusion5 (Devin local, Gemini Neon + SWE-2.1). Build it, test it, commit by exact paths. Do not push.

Changes: `scripts/fleet/head-link-check.mjs` is the push gate's "HEAD loads" check (reads the committed tree from
git objects, lexes with es-module-lexer). An adversarial review confirmed two holes:
1. Names imported from modules OUTSIDE `src/` are never checked and those modules are never read (line ~95-97:
   "outside src: existence only"). Design call: replace "src/** only" with the closure of `src/**`: every repo
   `.js`/`.mjs` reachable from src through relative static imports and re-exports. Fetch those blobs too (grow the
   `cat-file --batch` input as the closure is discovered, a worklist), then check names exactly as for src files.
   Do NOT lex the whole repo (unrelated scripts must not be judged).
2. Dynamic imports are skipped (line ~92). Add an existence-only branch for `im.type === 'dynamic'` before the
   static branch: skip template-literal or non-string specifiers (`im.n` undefined), otherwise resolve and report
   `missing module` if the target is not in the tree at that revision. No named-export check for dynamic imports.
Keep: rev argument, exit codes, output format (`head-link-check <rev>: N files link` / `N broken link(s)`), the
byte-exact blob parsing (the header size is in bytes), and speed (it must stay well under a minute).

Number:
- Two planted defects caught: a test module outside src that imports a missing name, and a `import('./gone.js')`.
  Today 0 of 2 → 2 of 2.
- `node scripts/fleet/head-link-check.mjs HEAD` still passes on today's HEAD (or lists only real breaks; if it
  finds real ones, list them in the receipt and do not fix them).

Budget: 90 minutes.

## Files
`scripts/fleet/head-link-check.mjs` and a new `test/head-link-check.test.mjs` that builds a tiny throwaway git repo
in a temp folder (git init, commit planted files) and runs the script against it. Run `git diff --
scripts/fleet/head-link-check.mjs` first: if someone has uncommitted hunks there, keep them and commit only yours.

## Check
- `node --test test/head-link-check.test.mjs`
- `node scripts/fleet/head-link-check.mjs` on HEAD, and time it.
- No game boots.

## Do not touch
Anything else.
