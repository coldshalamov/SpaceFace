# fh2-look-bodies-civil-traffic-livery: Helios traders wear a clean livery band so you read the faction in the first Adventure minute

- **Player gets:** Flying into Helios, the traders and haulers around you are clean painted hulls with a stripe in their owner's colours (Concord blue-white, Meridian ledger grey and gold, Drift Miners hazard orange, Free Frontier green), so you know who is who before you hail anyone.
- **Feel / skill / environment:** Feel: a busy civil port, calm and orderly beside the raiders. Skill: read faction at a glance, tell a friendly hail from a threat. Environment: clean plate takes the harbour light.
- **Design call:**
  - Advisor call 2: "Helios civil hulls stay clean" (wear 0 from wear-by-class) plus "livery" on the station; the same rule gives civil hulls a livery so factions read. Never noise, never grime.
  - Civil trader class only (`wearClassFor` civil trader): a stencil style `livery`: one dorsal band u 0.20 to 0.80, v 0.47 to 0.53 in the faction primary from FACTION_PALETTES, plus a 0.03 wide accent line in the accent colour. The existing per-personality decal (concord, probate, industrial, frontier) still draws in its panel; Free Frontier gets the `frontier` decal instead of null for this class only.
  - Never on hostile, player or military hulls. Cost: reuses the per-class stencil sheet cache (one sheet per faction), built at admission.
- **Build:**
1. illustratedStencils.js: the `livery` style drawer.
2. palettes.js: a CIVIL_LIVERY table keyed by faction id (the four Helios factions first, then every faction that fields civil traders).
3. Extend test/faction-stencil-identity.test.mjs: distinct bands per faction, none on hostiles.
4. Open adv-helios-traffic-t800 and confirm at least three factions are distinguishable by stripe colour.
- **Files:** src/render/illustratedStencils.js, src/data/palettes.js, test/faction-stencil-identity.test.mjs. **Lane:** render
- **Deletes:** Nothing.
- **Done means on:** Always on for civil traders in every sector.
- **Check:** node --test test/faction-stencil-identity.test.mjs; world-stills adv-helios-traffic-t800 opened.
- **Lead amendment (12-09, verified at HEAD — overrides sheet/composite assumptions above):**
  1. **Seat: deepseek 3D route** (`opencode run -m opencode/deepseek-v4.1-flash-free`, iterate on adv-helios-traffic-t800 stills). Audit reprioritizes playerValue 3->2.
  2. **Per-faction sheets:** STYLE_DRAWERS is one drawer per style id and sheets keyed by decalId only (illustratedStencils.js:648-659,731ff) — a single `livery` drawer cannot vary colour. Use parameterized sheet id `livery:<factionId>` (one sheet per faction, built at admission), drawer reads faction primary/accent from FACTION_PALETTES.
  3. **Composite rule (decided):** installShipStencils uses ONE palette.decalId (partsLibrary.js:19995-20000; paletteFor :20844, resolvePalette visualFactory:199 via resolveShipDecal shipAppearance.js:100-110). Livery + personality decal must composite: precedence — explicit appearance selection / `none` / player-Kestrel starter decal still wins and suppresses livery; otherwise civil-trader class gets livery sheet AND existing personality decal both drawn (bake/composite in drawer or two-decal install — trace live path, smallest honest mechanism). Add wiring files `src/render/partsLibrary.js`, `src/render/visualFactory.js`, `src/core/shipAppearance.js` (precedence only) to Files as traced.
  4. **Frontier colour corrected:** faction_free primary is cyan #4ECBE0 (palettes.js:55-62), not green — accept cyan (report it; do not invent green). Frontier gating: PAINT_PROFILES.independent.decal=null (:175) — class-only gate via wearClass civil_trader checks in BOTH palette routes (paletteFor + resolvePalette), not a profile edit; existing test expectation (undefined for faction_free drifter) must be rewritten with new rule for civil_trader class only.
  5. Never on hostile/player/military (lawful/xenophobic military excluded by class gate). Station livery:true is a material program — unrelated, untouched.
- **Budget:** 55 minutes. **Seat:** deepseek (amended)
- **Depends on:** fh2-look-bodies-wear-by-class, fh2-look-bodies-raider-spray
- **Wave:** 3
