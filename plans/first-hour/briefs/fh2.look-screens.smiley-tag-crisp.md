# fh2-look-screens-smiley-tag-crisp: The spray-smiley tag is sharp at every size

- **Player gets:** The X-eyed smiley on the title, the loading veil and Run Over is crisp at 720p, 1080p and on a phone.
- **Feel / skill / environment:** Feel: the tag is the attitude. Skill: none. Environment: a crew tag on the wall, never HUD chrome.
- **Design call:** Advisor call 2: "the punk mark is the crews' X-eyed tag". Add no placements and do not hand-trace the owner-approved logo. The mark is the raster `assets/ui/brand/punk-mark.webp` set in `styles/brand-mark.css` (the element comes from `src/ui/brandMark.js`). Fix by resolution: export the original source art (look in `assets/ui/brand` and the repo's brand source folder; if none exists, use the current webp) at 512 and 1024 px as `punk-mark-512.webp` and `punk-mark-1024.webp` and serve with `image-set()` so the browser picks by device pixel ratio, the current file kept as the 1x source. If only the 256 px webp exists, vectorise it with `potrace` to `punk-mark.svg` and verify by overlay in one still before using it. The Motion gating is already in the CSS (`html.sf-reduce-motion .sf-mark--spray`); nothing to do there. Display size in CSS px is unchanged.
- **Build:**
1. Produce the 512 and 1024 exports (or the SVG fallback) under `assets/ui/brand/`.
2. Update `styles/brand-mark.css` to `image-set()` with the sources.
3. Shoot `title,loading,crucible-results` at 1920x1080, 1280x720 and `--phone`; zoom into the mark and open the PNGs.
- **Files:** `assets/ui/brand/punk-mark-512.webp`, `assets/ui/brand/punk-mark-1024.webp`, `styles/brand-mark.css`. **Lane:** assets
- **Deletes:** The single low-resolution source.
- **Done means on:** Title, loading, Run Over.
- **Check:** `node scripts/ui-bench.mjs --shot=title,loading,crucible-results` at the three sizes (open the PNGs).
- **Lead correction (12-09, verified at HEAD — overrides source/potrace text above):**
  1. Current `punk-mark.webp` is already 512×512 (124 KB, VP8X) — there is no 256px source and no potrace fallback. The high-res source EXISTS: `assets/brand/punk-smiley-spray-white.png` 1254×1254. Export the 1024 webp directly from it (resize/re-encode only; do not hand-trace, do not use the untracked `punk-smiley-stencil.webp`).
  2. Resolve the contradiction: current file stays as the 1x source (no deletion); `punk-mark-512.webp` either copies it byte-identical or the image-set's 1x entry points at the existing file — pick one, list exactly the files you create, and align the Deletes line in your report (nothing is deleted).
  3. Exact check: `node scripts/ui-bench.mjs --shot=title,loading,crucible-results --viewports=1920x1080,1280x720` plus a `--phone` run; open/zoom PNGs. `image-set()` uses the existing `asset()`-relative URL form in brand-mark.css.
- **Budget:** 40 minutes. **Seat:** lane
- **Depends on:** none
- **Wave:** 1
