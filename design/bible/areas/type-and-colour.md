# Type and colour

### TYPE-01 Which typefaces?

**Decision.** Four. SpaceFace Stencil for official words and haul words. Archivo, wide, for titles. Instrument Sans for reading. Spline Sans Mono for money, weight and years. Spray is drawn, never typed.

**Why.** Four voices: the law, the poster, the person, the machine.

**Check.** Any text on screen belongs to exactly one.

**Now.** Partly — row STRUCT-LAND-TYPE open.

**Picture.** No

### TYPE-02 How small may text be?

**Decision.** At 1080p: 14 for anything that must be read, 16 for sentences, 18 for anything in a fight. On a small handheld screen, nothing under 12 real pixels.

**Why.** A phone at arm's length and a sofa both count.

**Check.** Text size at its largest still fits.

**Now.** Partly — `uiScale` in `src/core/defaultSettings.js`. The floors are not enforced; no row yet.

**Picture.** Yes: P18

### TYPE-03 How are other languages set?

**Decision.** Fall back by script with the same weight, never a mixed line. Leave 35 % growth for German and Russian. Stencil has Latin only, so other scripts use the heaviest reading face in stencil amber.

**Why.** A broken line tells a buyer they were an afterthought.

**Check.** One screen in each language offered, by a reader of it.

**Now.** Partly — `src/localization/fonts.js`. Row STRUCT-LANGUAGES-HONEST open.

**Picture.** No

### TYPE-04 What does each colour mean?

**Decision.** Pale cool white: you. Hot orange-red: this will hurt. Amber: press this. Blue: the Rope and the pointer. Violet: powers. Bone and phosphor: information. A colour never has two jobs in one picture. Good news is not green.

**Why.** Colour is a language only if words keep their meaning.

**Check.** Point at any coloured thing in a still and say its meaning.

**Now.** Partly — true of the glass (`src/ui/deckplate/tokens.js`), not of every room light.

**Picture.** Yes: P1

### TYPE-05 What are the branch inks?

**Decision.** Guns #F2B030, Bruiser #FF6240, Rope #3FCDE6, Powers #A77BFF, Ram #7FD65F, Ghost #9DB6E0, legendary #FF901A. Used on cards and builds only, never on live threats. Each branch also has a shape, so the ink is never the only sign.

**Why.** Your build has a colour the way a band has one.

**Check.** Greyscale a hand of three. Still sortable.

**Now.** Partly — the inks are live on card posters (bd4a0cddc6). A shape for each branch was not confirmed; row FX-CARD-FACE open.

**Picture.** Yes: P13
