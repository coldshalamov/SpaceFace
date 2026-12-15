// Authored mobile control sheets. Kept as a fallback source and generated sidecar input.
export const FLIGHT_CSS = `
:root[data-sf-mobile="1"] { --sf-safe-top:env(safe-area-inset-top,0px); --sf-safe-bottom:env(safe-area-inset-bottom,0px); --sf-safe-right:env(safe-area-inset-right,0px); --sf-safe-left:env(safe-area-inset-left,0px); --sf-z-deck:65; --sf-z-sheet:calc(var(--sf-z-deck) + 5); }
:root[data-sf-mobile-flight="1"], :root[data-sf-mobile-flight="1"] body { touch-action:none; overscroll-behavior:none; -webkit-user-select:none; user-select:none; -webkit-touch-callout:none; }
#sf-touch-overlay { position:fixed; inset:0; z-index:var(--sf-z-deck,65); pointer-events:none; --mf-scale:1; --mf-bone:232 226 212; --mf-ice:143 203 255;
  --mf-void:var(--dp-void,#05070a);
  --mf-hand:var(--dp-hand,#f2b950); --mf-hand-hot:var(--dp-hand-hot,#ffd98c); --mf-danger:var(--dp-danger,#ff5038); --mf-phos:var(--dp-phos,#dfeeff);
  --mf-face:var(--dp-face-label,"Archivo","Instrument Sans",system-ui,sans-serif); --mf-numeral:var(--dp-face-numeral,"Archivo","Instrument Sans",system-ui,sans-serif);
  --mf-body:var(--dp-face-body,"Instrument Sans","Archivo",system-ui,sans-serif); --mf-out:cubic-bezier(.16,1,.3,1); --mf-over:cubic-bezier(.34,1.36,.64,1);
  color:rgb(var(--mf-bone)); font:600 14px/1.25 var(--mf-face); font-stretch:112%; user-select:none; -webkit-user-select:none; -webkit-touch-callout:none; }
#sf-touch-overlay [hidden] { display:none!important; }
#sf-touch-overlay button { font:inherit; font-stretch:inherit; color:inherit; cursor:pointer; -webkit-tap-highlight-color:transparent; }
/* One focus ring for every deck key: the bright Hand-hot inner ring over a dark void halo, so the
   ring clears 3:1 against any scene under the deck (a single bright ring measured 1.7-2.7:1 over
   the lit truss). Same token for every key, never per-key colours. */
#sf-touch-overlay button:focus-visible { outline:2px solid var(--mf-hand-hot)!important; outline-offset:2px!important; box-shadow:0 0 0 7px var(--mf-void,#05070a)!important; transition:box-shadow 0s!important; }
/* Round keys clip a box-shadow to their circle, leaving the outer band's corners showing the scene.
   Paint the same two-tone frame (dark void halo, Hand-hot inner ring) as square layers for them. */
#sf-touch-overlay :is(.mf-power,.mf-boost,.mf-reverse,.mf-mine,.mf-node):focus-visible::before { content:''; position:absolute; inset:-7px; border:7px solid var(--mf-void,#05070a); border-radius:2px; pointer-events:none; }
#sf-touch-overlay :is(.mf-power,.mf-boost,.mf-reverse,.mf-mine,.mf-node):focus-visible::after { content:''; position:absolute; inset:-4px; border:2px solid var(--mf-hand-hot); border-radius:3px; pointer-events:none; }
#sf-touch-overlay .mf-flight { position:absolute; inset:0; pointer-events:none; }
/* shared ring art: a luminous band with a crisp edge (ORRERY weight rule), glass behind for legibility */
#sf-touch-overlay :is(.mf-r-band,.mf-r-edge,.mf-r-plate,.mf-r-glyph,.mf-r-pulse) { fill:none; }
#sf-touch-overlay .mf-r-plate { fill:color-mix(in srgb, var(--mf-void) 50%, transparent); }
#sf-touch-overlay .mf-r-band { stroke:rgb(var(--mf-bone) / .10); stroke-width:7; }
#sf-touch-overlay .mf-r-edge { stroke:rgb(var(--mf-bone) / .58); stroke-width:1.5; }
#sf-touch-overlay .mf-r-glyph { stroke:currentColor; stroke-width:2.6; stroke-linecap:round; }
/* ---- top: status scales + pause ---- */
#sf-touch-overlay .mf-top { z-index:5; position:absolute; top:calc(10px + var(--sf-safe-top,0px)); left:calc(14px + var(--sf-safe-left,0px)); right:calc(12px + var(--sf-safe-right,0px)); display:flex; align-items:flex-start; gap:10px; }
#sf-touch-overlay .mf-status { position:relative; display:flex; align-items:flex-end; gap:8px; width:auto; box-sizing:border-box; padding:5px 9px 6px; text-shadow:0 1px 5px rgb(0 0 0 / .9); background:color-mix(in srgb, var(--mf-void) 72%, transparent); border:1px solid rgb(var(--mf-bone) / .14); clip-path:polygon(0 0, calc(100% - 10px) 0, 100% 10px, 100% 100%, 0 100%); }
#sf-touch-overlay .mf-speed { display:flex; align-items:baseline; gap:8px; flex:none; }
#sf-touch-overlay .mf-speed b { font:250 22px/.9 var(--mf-numeral); font-stretch:100%; letter-spacing:-.02em; font-variant-numeric:tabular-nums lining-nums; color:var(--mf-phos); }
#sf-touch-overlay .mf-speed i { display:none; }
/* MOB-02: one compact row — a small speed numeral and four thin labelled bars, under 36px tall.
   rest light is warm bone (ORRERY §3.3); the label carries the name, so the fills need no per-row hue.
   Low hull/shield alone warm to threat red. */
#sf-touch-overlay .mf-row { display:grid; grid-template-rows:auto 4px; align-items:center; gap:2px; width:48px; min-width:max-content; --k:236 230 216; }
#sf-touch-overlay .mf-row[data-low="1"][data-k="hull"], #sf-touch-overlay .mf-row[data-low="1"][data-k="shield"] { --k:255 80 56; }
#sf-touch-overlay .mf-lab { font:600 14px/1 var(--mf-face); font-stretch:112%; letter-spacing:.05em; text-transform:uppercase; color:rgb(var(--mf-bone) / .78); }
#sf-touch-overlay .mf-row[data-low="1"] .mf-lab { color:rgb(var(--k)); }
#sf-touch-overlay .mf-scale { position:relative; height:4px; background:rgb(var(--mf-bone) / .13); overflow:hidden; }
#sf-touch-overlay .mf-fill { position:absolute; inset:0; transform-origin:0 50%; transform:scaleX(0); background:rgb(var(--k)); }
#sf-touch-overlay .mf-scale::after { content:''; position:absolute; inset:0; background:repeating-linear-gradient(90deg, transparent 0 9px, color-mix(in srgb, var(--mf-void) 85%, transparent) 9px 10px); }
#sf-touch-overlay .mf-pause { pointer-events:auto; touch-action:manipulation; position:relative; margin-left:auto; flex:none; width:calc(52px * var(--mf-scale)); height:calc(52px * var(--mf-scale)); min-width:44px; min-height:44px; padding:0; border:0; background:none; color:rgb(var(--mf-bone)); display:flex; flex-direction:column; align-items:center; justify-content:flex-end; }
#sf-touch-overlay .mf-pause:hover .mf-r-edge { stroke:rgb(var(--mf-bone) / .82); }
#sf-touch-overlay .mf-pause svg { position:absolute; inset:-3px; width:calc(100% + 6px); height:calc(100% + 6px); overflow:visible; }
#sf-touch-overlay .mf-pause:active .mf-r-edge { stroke:var(--mf-phos); }
/* the word sits in the ring's wide band, not its narrow foot: 10px up it crossed the ring line. Condensed 14px keeps the
   phone type rule inside the ring */
#sf-touch-overlay .mf-pause-word { position:relative; z-index:2; font:700 14px/1 var(--mf-face); font-stretch:80%; letter-spacing:.02em; text-transform:uppercase; color:rgb(var(--mf-bone) / .92); margin-bottom:13px; pointer-events:none; }
/* ---- the powers arc: five verbs above the Line, More at its shoulder ---- */
#sf-touch-overlay .mf-arc { position:absolute; z-index:6; right:calc(60px + var(--sf-safe-right,0px)); bottom:calc(222px + var(--sf-safe-bottom,0px)); display:flex; align-items:flex-start; gap:calc(12px * var(--mf-scale)); pointer-events:none; }
#sf-touch-overlay .mf-power { pointer-events:auto; touch-action:manipulation; position:relative; flex:none; box-sizing:border-box; width:calc(56px * var(--mf-scale)); height:calc(56px * var(--mf-scale)); min-width:44px; min-height:44px; display:grid; place-content:center; justify-items:center; gap:1px; padding:2px 2px; border:1px solid rgb(var(--mf-bone) / .34); border-radius:50%; background:color-mix(in srgb, var(--mf-void) 64%, transparent); color:rgb(var(--mf-bone)); }
#sf-touch-overlay .mf-power:nth-child(1) { transform:translateY(calc(22px * var(--mf-scale))); }
#sf-touch-overlay .mf-power:nth-child(2) { transform:translateY(calc(8px * var(--mf-scale))); }
#sf-touch-overlay .mf-power:nth-child(3) { transform:none; }
#sf-touch-overlay .mf-power:nth-child(4) { transform:translateY(calc(8px * var(--mf-scale))); }
#sf-touch-overlay .mf-power:nth-child(5) { transform:translateY(calc(22px * var(--mf-scale))); }
#sf-touch-overlay .mf-power svg { width:calc(16px * var(--mf-scale)); height:calc(16px * var(--mf-scale)); fill:none; stroke:currentColor; stroke-width:1.7; stroke-linecap:round; stroke-linejoin:round; }
/* a power's word must sit inside its round key and keep the phone's 14px type rule: on a 46px ring a 14px SHOVE (49px)
   crossed the ring line. Condensed 14px caps (SHOVE 41px) over a 16px glyph fit the ring's wide band, down to the
   52px keys of a small phone. */
#sf-touch-overlay .mf-power span { font:700 14px/1 var(--mf-face); font-stretch:80%; letter-spacing:0; text-transform:uppercase; white-space:nowrap; text-shadow:0 1px 4px #000; }
#sf-touch-overlay .mf-power:active { background:var(--mf-hand); color:#1c1406; border-color:var(--mf-hand-hot); }
/* "More" is the full control panel: gear, flight and navigation banks the fighting arc omits. */
#sf-touch-overlay .mf-edge { position:absolute; z-index:7; right:0; left:auto; top:calc(-52px * var(--mf-scale)); box-sizing:border-box; width:calc(78px * var(--mf-scale)); height:44px; min-width:44px; min-height:44px; padding:0; border:1px solid rgb(var(--mf-bone) / .34); border-radius:4px; background:color-mix(in srgb, var(--mf-void) 70%, transparent); pointer-events:auto; touch-action:manipulation; color:rgb(var(--mf-bone) / .9); }
#sf-touch-overlay .mf-edge-word { position:static; writing-mode:horizontal-tb; transform:none; font:600 14px/1 var(--mf-face); font-stretch:100%; letter-spacing:.08em; text-transform:uppercase; }
#sf-touch-overlay .mf-edge[aria-expanded="true"] { border-color:var(--mf-hand); color:var(--mf-hand-hot); }
#sf-touch-overlay .mf-edge:hover { border-color:rgb(var(--mf-bone) / .7); }
/* ---- the key cluster: the Line above the gun thumb's rest point ---- */
#sf-touch-overlay .mf-buttons { z-index:6; position:absolute; right:calc(144px + var(--sf-safe-right,0px)); bottom:calc(18px + var(--sf-safe-bottom,0px)); width:calc(92px * var(--mf-scale)); height:calc(196px * var(--mf-scale)); pointer-events:none; }
#sf-touch-overlay .mf-key { pointer-events:auto; touch-action:none; position:absolute; isolation:isolate; display:grid; place-content:center; justify-items:center; gap:3px; padding:0; border:0; background:none; color:rgb(var(--mf-bone)); transition:transform 90ms ease; }
#sf-touch-overlay .mf-key > svg:not([class]) { position:relative; z-index:2; width:calc(28px * var(--mf-scale)); height:calc(28px * var(--mf-scale)); fill:none; stroke:currentColor; stroke-width:1.7; stroke-linecap:round; stroke-linejoin:round; }
#sf-touch-overlay .mf-key-word { position:relative; z-index:2; font:600 14px/1 var(--mf-face); font-stretch:112%; letter-spacing:.06em; text-transform:uppercase; }
/* GUN is the right thumb's rest pad: the whole right side fires, so the seal is quiet until held */
#sf-touch-overlay .mf-gun { position:absolute; right:0; bottom:0; width:calc(84px * var(--mf-scale)); height:calc(84px * var(--mf-scale)); display:grid; place-content:center; justify-items:center; gap:3px; pointer-events:none; color:rgb(var(--mf-bone) / .92); }
#sf-touch-overlay .mf-gun-field { position:absolute; inset:0; z-index:1; border-radius:50%; background:color-mix(in srgb, var(--mf-void) 64%, transparent); border:1px solid rgb(var(--mf-bone) / .42); transition:background 80ms linear, border-color 80ms linear; }
#sf-touch-overlay .mf-gun::before { content:''; position:absolute; inset:-30px; z-index:-1; opacity:0; background:radial-gradient(circle, color-mix(in srgb, var(--mf-hand) 38%, transparent), transparent 66%); transition:opacity 80ms linear; }
#sf-touch-overlay .mf-ping { position:absolute; inset:0; z-index:1; border:2px solid var(--mf-hand-hot); border-radius:50%; opacity:0; pointer-events:none; }
#sf-touch-overlay .mf-gun[data-held="1"] { transform:scale(.95); color:#1c1406; }
#sf-touch-overlay .mf-gun[data-held="1"] .mf-gun-field { background:var(--mf-hand); border-color:var(--mf-hand-hot); }
#sf-touch-overlay .mf-gun[data-held="1"]::before { opacity:1; }
#sf-touch-overlay .mf-gun[data-held="1"] .mf-ping { animation:mf-ping 380ms ease-out; }
#sf-touch-overlay .mf-gun > svg:not([class]) { position:relative; z-index:2; width:calc(28px * var(--mf-scale)); height:calc(28px * var(--mf-scale)); fill:none; stroke:currentColor; stroke-width:1.7; stroke-linecap:round; stroke-linejoin:round; }
#sf-touch-overlay .mf-gun .mf-key-word { position:relative; z-index:2; font:600 14px/1 var(--mf-face); font-stretch:112%; letter-spacing:.06em; text-transform:uppercase; }
#sf-touch-overlay .mf-aimring { position:absolute; left:50%; top:50%; width:calc(100% + 58px); height:calc(100% + 58px); transform:translate(-50%,-50%); overflow:visible; opacity:0; pointer-events:none; transition:opacity 100ms linear; z-index:0; }
#sf-touch-overlay .mf-gun[data-aim="1"] .mf-aimring { opacity:1; }
#sf-touch-overlay .mf-a-edge { fill:none; stroke:rgb(var(--mf-bone) / .42); stroke-width:1.4; stroke-dasharray:2 7; }
#sf-touch-overlay .mf-a-arc { fill:none; stroke:var(--mf-hand-hot); stroke-width:4; stroke-linecap:round; }
/* MINE: a second trigger beside the gun. Held, it runs the mining beam; the thumb slides on it to aim, the gun's grammar in ice */
#sf-touch-overlay .mf-mine { right:calc(84px * var(--mf-scale) + 14px); bottom:0; box-sizing:border-box; width:calc(60px * var(--mf-scale)); height:calc(60px * var(--mf-scale)); min-width:44px; min-height:44px; border:1px solid rgb(var(--mf-bone) / .4); border-radius:50%; background:color-mix(in srgb, var(--mf-void) 64%, transparent); }
#sf-touch-overlay .mf-mine > svg:not([class]) { width:calc(22px * var(--mf-scale)); height:calc(22px * var(--mf-scale)); }
#sf-touch-overlay .mf-mine .mf-key-word { font-stretch:100%; letter-spacing:.04em; }
#sf-touch-overlay .mf-mine[data-held="1"] { transform:scale(.95); background:rgb(var(--mf-ice)); border-color:var(--mf-phos); color:#06121f; }
#sf-touch-overlay .mf-mine[data-aim="1"] .mf-aimring { opacity:1; }
#sf-touch-overlay .mf-mine .mf-a-arc { stroke:rgb(var(--mf-ice)); }
/* LINE: the large ring above the gun thumb; latched, a bead of ice orbits it (data in motion) */
#sf-touch-overlay .mf-tether { right:0; bottom:calc(104px * var(--mf-scale)); width:calc(92px * var(--mf-scale)); height:calc(92px * var(--mf-scale)); padding-bottom:9px; }
#sf-touch-overlay .mf-tether .mf-key-word { letter-spacing:.04em; font-size:14px; font-stretch:100%; }
#sf-touch-overlay .mf-tether > svg:not([class]) { width:calc(24px * var(--mf-scale)); height:calc(24px * var(--mf-scale)); }
#sf-touch-overlay .mf-ring-art { position:absolute; inset:0; width:100%; height:100%; overflow:visible; z-index:0; }
#sf-touch-overlay .mf-pulse { transform-origin:40px 40px; animation:mf-orbit 2.6s linear infinite; animation-play-state:paused; opacity:0; }
#sf-touch-overlay .mf-r-pulse { stroke:rgb(var(--mf-ice)); stroke-width:3.4; stroke-linecap:round; stroke-dasharray:24 190; }
#sf-touch-overlay .mf-tether[data-latched="1"] .mf-pulse { opacity:1; animation-play-state:running; }
#sf-touch-overlay .mf-tether[data-latched="1"] .mf-r-edge { stroke:rgb(var(--mf-ice) / .8); }
#sf-touch-overlay .mf-tether[data-held="1"] { transform:scale(.95); }
#sf-touch-overlay .mf-tether[data-held="1"] .mf-r-edge { stroke:var(--mf-phos); stroke-width:2.2; }
#sf-touch-overlay .mf-tether[data-held="1"] .mf-r-band { stroke:rgb(var(--mf-ice) / .22); }
/* the reel ladder, left of the Line while that thumb is down: slide up to reel in, down to pay out */
#sf-touch-overlay .mf-reel { position:absolute; z-index:4; right:calc(144px + 104px * var(--mf-scale) + 10px + var(--sf-safe-right,0px)); bottom:calc(18px + 78px * var(--mf-scale) + var(--sf-safe-bottom,0px)); width:84px; height:152px; pointer-events:none; }
/* the reel words float over the live scene, not on a plate: a dark halo keeps them whole over a lit truss */
#sf-touch-overlay .mf-reel > i { position:absolute; right:14px; font:700 14px/1 var(--mf-face); font-stretch:100%; font-style:normal; letter-spacing:.06em; text-transform:uppercase; color:rgb(var(--mf-bone)); text-shadow:0 0 2px #000, 0 0 6px #000, 0 1px 10px rgb(0 0 0 / .9); white-space:nowrap; }
#sf-touch-overlay .mf-reel-up { top:0; }
#sf-touch-overlay .mf-reel-down { bottom:0; }
#sf-touch-overlay .mf-reel .mf-reel-rail { position:absolute; right:4px; top:18px; bottom:18px; width:2px; background:rgb(var(--mf-bone) / .3); }
#sf-touch-overlay .mf-reel-rail::before { content:''; position:absolute; right:0; top:0; bottom:0; width:8px; background:repeating-linear-gradient(180deg, rgb(var(--mf-bone) / .45) 0 1px, transparent 1px 12px); }
#sf-touch-overlay .mf-reel-bead { position:absolute; right:-5px; top:calc(100% - 38px + 18px - 6px); width:12px; height:12px; border-radius:50%; background:rgb(var(--mf-ice)); }
/* the aim beam: where the gun thumb's shots will go, drawn from the hull */
#sf-touch-overlay .mf-beam { position:absolute; inset:0; width:100%; height:100%; pointer-events:none; overflow:visible; z-index:3; }
#sf-touch-overlay .mf-beam-bloom { stroke:color-mix(in srgb, var(--mf-hand) 24%, transparent); stroke-width:9; stroke-linecap:round; }
#sf-touch-overlay .mf-beam-core { stroke:var(--mf-hand-hot); stroke-width:1.6; stroke-linecap:round; stroke-dasharray:3 8; }
#sf-touch-overlay .mf-beam-tip { fill:var(--mf-hand-hot); }
#sf-touch-overlay .mf-beam[data-mode="mine"] .mf-beam-bloom { stroke:rgb(var(--mf-ice) / .26); }
#sf-touch-overlay .mf-beam[data-mode="mine"] .mf-beam-core { stroke:rgb(var(--mf-ice)); stroke-dasharray:none; }
#sf-touch-overlay .mf-beam[data-mode="mine"] .mf-beam-tip { fill:rgb(var(--mf-ice)); }
/* BOOST: a tap latch above the left stick's landing area (the left thumb must return to the stick) */
#sf-touch-overlay .mf-boost { position:absolute; z-index:6; left:calc(16px + var(--sf-safe-left,0px)); top:48%; box-sizing:border-box; width:calc(64px * var(--mf-scale)); height:calc(64px * var(--mf-scale)); min-width:44px; min-height:44px; display:grid; place-content:center; justify-items:center; gap:3px; padding:0; border:1px solid rgb(var(--mf-bone) / .4); border-radius:50%; background:color-mix(in srgb, var(--mf-void) 64%, transparent); color:rgb(var(--mf-bone)); pointer-events:auto; touch-action:manipulation; font:600 14px/1 var(--mf-face); font-stretch:100%; letter-spacing:.04em; text-transform:uppercase; }
#sf-touch-overlay .mf-boost svg { width:calc(22px * var(--mf-scale)); height:calc(22px * var(--mf-scale)); fill:none; stroke:currentColor; stroke-width:1.8; stroke-linecap:round; stroke-linejoin:round; }
#sf-touch-overlay .mf-boost[data-on="1"] { background:var(--mf-hand); border-color:var(--mf-hand-hot); color:#1c1406; }
#sf-touch-overlay .mf-boost:hover { border-color:rgb(var(--mf-bone) / .74); }
/* BACK: the engines astern while held. It sits beside Boost, inboard, under the same thumb, with Boost's chevrons turned round */
#sf-touch-overlay .mf-reverse { position:absolute; z-index:6; left:calc(16px + var(--sf-safe-left,0px) + max(44px, 64px * var(--mf-scale)) + 12px); top:48%; box-sizing:border-box; width:calc(64px * var(--mf-scale)); height:calc(64px * var(--mf-scale)); min-width:44px; min-height:44px; display:grid; place-content:center; justify-items:center; gap:3px; padding:0; border:1px solid rgb(var(--mf-bone) / .4); border-radius:50%; background:color-mix(in srgb, var(--mf-void) 64%, transparent); color:rgb(var(--mf-bone)); pointer-events:auto; touch-action:none; font:600 14px/1 var(--mf-face); font-stretch:100%; letter-spacing:.04em; text-transform:uppercase; transition:transform 90ms ease; }
#sf-touch-overlay .mf-reverse svg { width:calc(22px * var(--mf-scale)); height:calc(22px * var(--mf-scale)); fill:none; stroke:currentColor; stroke-width:1.8; stroke-linecap:round; stroke-linejoin:round; }
#sf-touch-overlay .mf-reverse[data-held="1"] { transform:scale(.95); background:var(--mf-hand); border-color:var(--mf-hand-hot); color:#1c1406; }
/* the contextual DOCK key: the deck's verb shape (45-degree cut) in glass with amber ink, above the radar */
#sf-touch-overlay .mf-dock { position:absolute; z-index:7; right:0; left:auto; top:calc(-52px * var(--mf-scale)); isolation:isolate; display:inline-flex; align-items:center; justify-content:center; min-height:50px; min-width:120px; padding:0 22px 0 18px; border:0; background:none; color:var(--mf-hand-hot); pointer-events:auto; touch-action:manipulation; font:800 15px/1 var(--mf-face); font-stretch:125%; letter-spacing:.12em; text-transform:uppercase; animation:mf-key-in 260ms var(--mf-over) both; }
#sf-touch-overlay .mf-dock::before { content:''; position:absolute; inset:0; z-index:-1; background:color-mix(in srgb, var(--mf-void) 78%, transparent); clip-path:polygon(0 0, calc(100% - 14px) 0, 100% 14px, 100% 100%, 0 100%); }
#sf-touch-overlay .mf-dock:hover::before { background:color-mix(in srgb, var(--mf-void) 90%, transparent); }
#sf-touch-overlay .mf-dock:active::before { background:var(--mf-hand); }
#sf-touch-overlay .mf-dock:active { color:#1c1406; }
/* ---- the portrait card: landscape is the only playable frame ---- */
#sf-touch-overlay .mf-portrait { display:none; position:fixed; inset:0; z-index:1200; place-items:center; padding:calc(24px + var(--sf-safe-top,0px)) calc(24px + var(--sf-safe-right,0px)) calc(24px + var(--sf-safe-bottom,0px)) calc(24px + var(--sf-safe-left,0px)); background:var(--mf-void); color:rgb(var(--mf-bone)); pointer-events:auto; touch-action:none; }
@media (orientation:portrait) {
  :root[data-sf-mobile="1"][data-sf-phone="1"][data-sf-mobile-portrait-gate="1"] #sf-touch-overlay .mf-portrait { display:grid; }
}
#sf-touch-overlay .mf-portrait-card { display:grid; justify-items:center; gap:24px; max-width:340px; text-align:center; }
#sf-touch-overlay .mf-portrait-ship { width:min(64vw,260px); height:auto; overflow:visible; }
#sf-touch-overlay .mf-portrait-hull { fill:rgb(var(--mf-bone) / .94); }
#sf-touch-overlay .mf-portrait-wing { fill:rgb(var(--mf-bone) / .58); }
#sf-touch-overlay .mf-portrait-plume { fill:var(--mf-hand); }
#sf-touch-overlay .mf-portrait-title { margin:0; font:600 18px/1.4 var(--mf-body); font-stretch:100%; letter-spacing:.01em; color:rgb(var(--mf-bone)); }
/* ---- the stick: an orrery that powers up under the thumb ---- */
#sf-touch-overlay .mf-stick { position:absolute; left:0; top:0; width:0; height:0; pointer-events:none; --mf-r:74px; --mf-tint:226 220 206; --mf-approach:0; --mf-shift:0px; z-index:4; }
#sf-touch-overlay .mf-stick-svg { position:absolute; width:calc(var(--mf-r) * 3.4); height:calc(var(--mf-r) * 3.4); left:calc(var(--mf-r) * -1.7); top:calc(var(--mf-r) * -1.7); overflow:visible; }
#sf-touch-overlay .mf-stick:not([hidden]) .mf-stick-svg { animation:mf-arrive 300ms var(--mf-over) both; }
#sf-touch-overlay .mf-stick:not([hidden]) .mf-ticks { transform-box:fill-box; transform-origin:center; animation:mf-spin-in 560ms var(--mf-out) both; }
#sf-touch-overlay .mf-stick.is-leaving .mf-stick-svg { animation:mf-leave 190ms ease-in both; }
#sf-touch-overlay .mf-plate { fill:color-mix(in srgb, var(--mf-void) 44%, transparent); }
#sf-touch-overlay .mf-band { fill:none; stroke:rgb(var(--mf-bone) / .1); stroke-width:9; }
#sf-touch-overlay .mf-edge-ring { fill:none; stroke:rgb(var(--mf-bone) / .62); stroke-width:1.8; }
#sf-touch-overlay .mf-tick { fill:none; stroke:rgb(var(--mf-bone) / .4); }
#sf-touch-overlay .mf-tick--major { stroke:rgb(var(--mf-bone) / .74); }
#sf-touch-overlay .mf-boost-dash { fill:none; stroke:rgb(var(--mf-tint)); stroke-width:2.6; opacity:calc(.3 + .6 * var(--mf-approach)); }
#sf-touch-overlay .mf-boost-bloom { fill:none; stroke:rgb(var(--mf-tint) / .3); stroke-width:11; opacity:0; vector-effect:non-scaling-stroke; }
#sf-touch-overlay .mf-boost-lit { fill:none; stroke:rgb(var(--mf-tint)); stroke-width:3.4; opacity:0; vector-effect:non-scaling-stroke; }
/* the circular label renders through the stick svg's 340-unit viewBox at 0.74 px/unit, so 19 units
   is the smallest authoring that still renders >= 14px on screen (the phone type rule) */
#sf-touch-overlay .mf-micro text { font:600 19px var(--mf-face); letter-spacing:.18em; fill:rgb(var(--mf-bone) / .5); }
#sf-touch-overlay .mf-dead { fill:none; stroke:rgb(var(--mf-bone) / .22); stroke-width:1.2; }
#sf-touch-overlay .mf-brake { opacity:0; }
#sf-touch-overlay .mf-brake path { fill:none; stroke:rgb(var(--mf-bone) / .9); stroke-width:3; stroke-linecap:round; stroke-linejoin:round; vector-effect:non-scaling-stroke; }
#sf-touch-overlay .mf-heading { transform:rotate(0deg); }
#sf-touch-overlay .mf-heading path { fill:none; stroke:var(--mf-phos); stroke-width:2.6; stroke-linecap:round; stroke-linejoin:round; vector-effect:non-scaling-stroke; }
#sf-touch-overlay .mf-heading[data-off] { display:none; }
#sf-touch-overlay .mf-lit-bloom { fill:none; stroke:rgb(var(--mf-tint) / .3); stroke-width:13; stroke-linecap:round; vector-effect:non-scaling-stroke; }
#sf-touch-overlay .mf-lit { fill:none; stroke:rgb(var(--mf-tint)); stroke-width:3.6; stroke-linecap:round; vector-effect:non-scaling-stroke; }
#sf-touch-overlay :is(.mf-arm,.mf-arm-bloom,.mf-arm-hot) { stroke-linecap:round; vector-effect:non-scaling-stroke; }
#sf-touch-overlay .mf-arm { stroke:color-mix(in srgb, var(--mf-hand) 42%, transparent); stroke-width:1.6; stroke-dasharray:1 6; }
#sf-touch-overlay .mf-arm-bloom { stroke:color-mix(in srgb, var(--mf-hand) 26%, transparent); stroke-width:9; }
#sf-touch-overlay .mf-arm-hot { stroke:var(--mf-hand); stroke-width:2.6; }
#sf-touch-overlay .mf-bead-bloom { fill:color-mix(in srgb, var(--mf-hand) 26%, transparent); }
#sf-touch-overlay .mf-bead { fill:var(--mf-hand-hot); }
#sf-touch-overlay .mf-pivot { fill:color-mix(in srgb, var(--mf-void) 88%, transparent); stroke:var(--mf-hand); stroke-width:2.2; vector-effect:non-scaling-stroke; }
#sf-touch-overlay .mf-pivot-dot { fill:var(--mf-hand); }
#sf-touch-overlay .mf-stick[data-reach="1"] .mf-edge-ring { stroke:rgb(var(--mf-tint)); stroke-width:2.4; }
#sf-touch-overlay .mf-stick[data-boost="1"] .mf-boost-dash { opacity:0; }
#sf-touch-overlay .mf-stick[data-boost="1"] :is(.mf-boost-lit,.mf-boost-bloom) { opacity:1; }
#sf-touch-overlay .mf-stick[data-boost="1"] .mf-tick--major { stroke:rgb(var(--mf-tint)); }
#sf-touch-overlay .mf-stick[data-brake="1"] .mf-brake { opacity:1; animation:mf-brake-in 360ms var(--mf-out) both; }
#sf-touch-overlay .mf-stick[data-brake="1"] :is(.mf-lit,.mf-lit-bloom,.mf-arm,.mf-arm-bloom) { opacity:0; }
#sf-touch-overlay .mf-stick[data-flick="1"] :is(.mf-lit,.mf-lit-bloom) { animation:mf-flick 190ms ease-out both; }
#sf-touch-overlay .mf-readout { position:absolute; left:calc(-90px + var(--mf-shift)); width:180px; top:calc(var(--mf-r) * 1.62 + 6px); display:grid; justify-items:center; gap:3px; text-align:center; text-shadow:0 1px 6px rgb(0 0 0 / .9); }
/* glass behind the reading, the same treatment the status strip gets, so the number stays legible
   over whatever the world or the HUD is doing behind it (borderless, no filter — flight floor §7) */
#sf-touch-overlay .mf-readout::before { content:''; position:absolute; inset:-10px -18px; z-index:-1; background:radial-gradient(ellipse at 50% 44%, color-mix(in srgb, var(--mf-void) 62%, transparent), transparent 74%); }
#sf-touch-overlay .mf-stick[data-side="above"] .mf-readout { top:auto; bottom:calc(var(--mf-r) * 1.62 + 24px); }
#sf-touch-overlay .mf-stick[data-side="right"] .mf-readout { top:-30px; left:calc(var(--mf-r) * 1.62 + 8px); }
#sf-touch-overlay .mf-stick[data-side="left"] .mf-readout { top:-30px; left:calc(var(--mf-r) * -1.62 - 188px); }
#sf-touch-overlay .mf-num { font:250 40px/.86 var(--mf-numeral); font-stretch:100%; font-variant-numeric:tabular-nums lining-nums; letter-spacing:-.02em; color:rgb(var(--mf-tint)); }
#sf-touch-overlay .mf-unit { font:600 14px/1 var(--mf-face); font-stretch:112%; font-style:normal; letter-spacing:.1em; text-transform:uppercase; color:rgb(var(--mf-bone) / .7); }
#sf-touch-overlay .mf-stick[data-boost="1"] .mf-num, #sf-touch-overlay .mf-stick[data-brake="1"] .mf-num { font:800 25px/1 var(--mf-face); font-stretch:125%; letter-spacing:.08em; }
/* the first-run ghost: where a thumb will make the stick */
#sf-touch-overlay .mf-ghost { position:absolute; left:23%; bottom:calc(108px + var(--sf-safe-bottom,0px)); width:0; height:0; pointer-events:none; animation:mf-breathe 3s ease-in-out infinite; }
#sf-touch-overlay .mf-ghost svg { position:absolute; width:96px; height:96px; left:-48px; top:-48px; overflow:visible; }
#sf-touch-overlay .mf-ghost .mf-band { stroke-width:9; }
#sf-touch-overlay .mf-ghost .mf-edge-ring { stroke:rgb(var(--mf-bone) / .5); }
#sf-touch-overlay .mf-ghost .mf-boost-dash { opacity:.4; }
#sf-touch-overlay .mf-ghost-hand { fill:none; stroke:var(--mf-hand); stroke-width:2.6; stroke-linecap:round; vector-effect:non-scaling-stroke; }
#sf-touch-overlay .mf-ghost-label { position:absolute; width:168px; left:-84px; top:54px; text-align:center; font:500 14px/1.3 var(--mf-body); font-stretch:100%; letter-spacing:.01em; color:rgb(var(--mf-bone) / .88); text-shadow:0 1px 5px #000; }
/* left-handed, the first-flight ghost mirrors into the minimap's corner: at 23% of a 667px phone "Drag here to fly"
   ran onto the radar and its BEACON chip. It never stands nearer the edge than the radar lane (~115px) plus
   half its words (~55px) and a gap. */
#sf-touch-overlay[data-lefty="1"] .mf-ghost { left:auto; right:max(23%, calc(184px + var(--sf-safe-right,0px))); }
/* ---- the wheel: an ORRERY radial menu opening inward from the handle ---- */
#sf-touch-overlay .mf-wheel { position:absolute; inset:0; z-index:7; pointer-events:none; }
#sf-touch-overlay .mf-wheel-panel { display:contents; }
#sf-touch-overlay .mf-wheel-panel-head { display:none; }
:root[data-sf-mobile-wheel="1"] #hud .orr-hud-cluster { display:none!important; }
#sf-touch-overlay .mf-wheel-art { position:absolute; pointer-events:none; animation:mf-wheel-open 280ms var(--mf-out) both; }
/* the half-orbit's glass dissolves toward the handle instead of ending on a hard clipped edge
   (ORRERY glass law: edges are dissolved by a gradient mask, never a border or a raw cut) */
#sf-touch-overlay .mf-wheel[data-orbit="0"][data-side="right"] .mf-wheel-art { -webkit-mask-image:linear-gradient(90deg,#000 0%,#000 58%,transparent 82%); mask-image:linear-gradient(90deg,#000 0%,#000 58%,transparent 82%); }
#sf-touch-overlay .mf-wheel[data-orbit="0"][data-side="left"] .mf-wheel-art { -webkit-mask-image:linear-gradient(90deg,transparent 18%,#000 42%,#000 100%); mask-image:linear-gradient(90deg,transparent 18%,#000 42%,#000 100%); }
#sf-touch-overlay .mf-wheel-svg { width:100%; height:100%; overflow:visible; }
#sf-touch-overlay .mf-w-plate { fill:color-mix(in srgb, var(--mf-void) 66%, transparent); }
#sf-touch-overlay .mf-w-band { fill:none; stroke:rgb(var(--mf-bone) / .09); stroke-width:10; }
#sf-touch-overlay .mf-w-edge { fill:none; stroke:rgb(var(--mf-bone) / .6); stroke-width:1.6; vector-effect:non-scaling-stroke; }
#sf-touch-overlay .mf-w-ticks { fill:none; stroke:rgb(var(--mf-bone) / .42); }
#sf-touch-overlay .mf-w-track { fill:none; stroke:rgb(var(--mf-bone) / .17); stroke-width:1.2; vector-effect:non-scaling-stroke; }
#sf-touch-overlay .mf-w-rule { fill:none; stroke:rgb(var(--mf-bone) / .17); stroke-width:1; vector-effect:non-scaling-stroke; }
#sf-touch-overlay .mf-w-wedge { fill:color-mix(in srgb, var(--mf-hand) 13%, transparent); stroke:color-mix(in srgb, var(--mf-hand) 62%, transparent); stroke-width:1.3; vector-effect:non-scaling-stroke; }
#sf-touch-overlay .mf-w-wedge[data-off] { display:none; }
#sf-touch-overlay .mf-w-hand-bloom { stroke:color-mix(in srgb, var(--mf-hand) 28%, transparent); stroke-width:9; stroke-linecap:round; vector-effect:non-scaling-stroke; }
#sf-touch-overlay .mf-w-hand-core { stroke:var(--mf-hand); stroke-width:2.6; stroke-linecap:round; vector-effect:non-scaling-stroke; }
#sf-touch-overlay .mf-w-hand-bead { fill:var(--mf-hand-hot); }
#sf-touch-overlay .mf-w-hand[data-idle] { opacity:.32; }
#sf-touch-overlay .mf-w-hub { fill:color-mix(in srgb, var(--mf-void) 92%, transparent); stroke:var(--mf-hand); stroke-width:2.2; vector-effect:non-scaling-stroke; }
#sf-touch-overlay .mf-nodes { position:absolute; inset:0; pointer-events:none; }
#sf-touch-overlay .mf-node { position:absolute; pointer-events:auto; touch-action:none; transform:translate(-50%,-50%); width:var(--mf-node-size,56px); min-width:44px; aspect-ratio:1; display:grid; place-content:center; justify-items:center; gap:2px; padding:0; border:0; border-radius:50%; background:rgb(var(--mf-bone) / .075); color:rgb(var(--mf-bone) / .92); animation:mf-node-in 300ms var(--mf-over) both; animation-delay:calc(var(--i, 0) * 32ms + 70ms); transition:background 90ms linear, color 90ms linear; }
#sf-touch-overlay .mf-node svg { width:28px; height:28px; fill:none; stroke:currentColor; stroke-width:1.7; stroke-linecap:round; stroke-linejoin:round; }
#sf-touch-overlay .mf-node span { max-width:96px; font:600 14px/1.05 var(--mf-face); font-stretch:96%; letter-spacing:.01em; text-transform:uppercase; text-align:center; }
/* hybrid devices still hover: the pointer's inspection light lifts what it is over, the pressed and
   selected states stay the stronger registers (snap feedback, never an easing) */
#sf-touch-overlay .mf-node:hover { background:rgb(var(--mf-bone) / .16); }
#sf-touch-overlay .mf-tab { transition:color 90ms linear; }
#sf-touch-overlay .mf-tab:hover { color:rgb(var(--mf-bone) / .92); }
#sf-touch-overlay .mf-node[data-selected="1"] { background:var(--mf-phos); color:#0b141c; transform:translate(-50%,-50%) scale(1.14); box-shadow:0 0 0 2px var(--mf-hand); animation:none; }
#sf-touch-overlay .mf-wheel-top { position:absolute; left:50%; top:calc(132px + var(--sf-safe-top,0px)); transform:translateX(-50%); width:min(96vw,440px); display:grid; gap:4px; justify-items:center; pointer-events:none; }
#sf-touch-overlay .mf-tabs { display:grid; grid-template-columns:repeat(4,minmax(0,1fr)); width:100%; pointer-events:auto; }
/* the phone viewport is the condense case (ORRERY §3.4): tabs hold the width axis at 100 and a
   light track — NAVIGATION must fit its quarter of a 360px row without clipping */
#sf-touch-overlay .mf-tab { position:relative; min-width:0; min-height:44px; padding:0 4px; border:0; background:none; touch-action:manipulation; font:600 14px/1 var(--mf-face); font-stretch:100%; letter-spacing:.03em; text-transform:uppercase; color:rgb(var(--mf-bone) / .64); text-shadow:0 1px 5px #000; }
#sf-touch-overlay .mf-tab[aria-pressed="true"] { color:var(--mf-hand-hot); }
#sf-touch-overlay .mf-tab[aria-pressed="true"]::after { content:''; position:absolute; left:7px; right:7px; bottom:7px; height:2px; background:var(--mf-hand); }
#sf-touch-overlay .mf-pick { display:grid; justify-items:center; gap:3px; max-width:100%; padding:8px 18px 9px; text-align:center; background:color-mix(in srgb, var(--mf-void) 74%, transparent); }
#sf-touch-overlay .mf-pick-name { font:800 18px/1 var(--mf-face); font-stretch:125%; letter-spacing:.05em; text-transform:uppercase; color:rgb(var(--mf-bone)); }
#sf-touch-overlay .mf-wheel[data-choice="0"] .mf-pick-name { font-size:14px; letter-spacing:.16em; color:rgb(var(--mf-bone) / .72); }
#sf-touch-overlay .mf-pick-text { font:500 14px/1.3 var(--mf-body); font-stretch:100%; color:rgb(var(--mf-bone) / .8); }
#sf-touch-overlay .mf-wheel[data-orbit="1"] .mf-pick { padding:6px 14px; }
#sf-touch-overlay .mf-wheel[data-orbit="1"] .mf-pick-name { font-size:16px; }
#sf-touch-overlay .mf-wheel[data-orbit="1"] .mf-pick-text { font-size:14px; line-height:1.3; }
#sf-touch-overlay .mf-wheel[data-pinned="1"] .mf-wheel-art,
#sf-touch-overlay .mf-wheel[data-pinned="1"] .mf-pick,
#sf-touch-overlay .mf-wheel[data-pinned="1"]:not([hidden]) ~ .mf-caption { display:none; }
#sf-touch-overlay .mf-wheel[data-pinned="1"] .mf-wheel-panel {
  position:absolute; left:50%; top:50%; transform:translate(-50%,-50%); display:block;
  box-sizing:border-box; width:min(420px,calc(100vw - 28px)); max-height:calc(100dvh - 32px);
  overflow:auto; overscroll-behavior:contain; touch-action:pan-y; pointer-events:auto;
  border:1px solid var(--dp-rule-hi); border-radius:8px; background:var(--sf-pop-glass,var(--dp-metal-0));
  box-shadow:var(--sf-pop-shadow); color:var(--dp-ink);
}
#sf-touch-overlay .mf-wheel[data-pinned="1"] .mf-wheel-panel-head { display:flex; align-items:center; justify-content:space-between;
  gap:10px; padding:8px 12px; border-bottom:1px solid var(--dp-rule); font:720 17px/1.2 var(--mf-face); }
#sf-touch-overlay .mf-wheel-close { min-height:44px; padding:5px 10px; border:1px solid var(--dp-rule); border-radius:4px;
  background:var(--dp-metal-0); color:inherit; font:620 14px/1.2 var(--mf-face); }
#sf-touch-overlay .mf-wheel[data-pinned="1"] .mf-wheel-top { position:static; transform:none; width:auto; max-width:none;
  margin:0; padding:0 8px; justify-items:stretch; }
#sf-touch-overlay .mf-wheel[data-pinned="1"] .mf-tabs { display:flex; flex-wrap:wrap; gap:0; justify-content:space-evenly; }
#sf-touch-overlay .mf-wheel[data-pinned="1"] .mf-tab { min-width:44px; min-height:44px; padding:6px; text-transform:none; letter-spacing:0; }
#sf-touch-overlay .mf-wheel[data-pinned="1"] .mf-nodes { position:static; display:grid; grid-template-columns:repeat(4,minmax(0,1fr));
  gap:12px; padding:8px 10px 12px; }
#sf-touch-overlay .mf-wheel[data-pinned="1"] .mf-node { position:static; width:auto; min-width:0; min-height:72px; aspect-ratio:auto;
  gap:5px; transform:none; padding:5px 3px; border:1px solid var(--dp-rule); border-radius:5px;
  background:var(--dp-field); animation:none; }
#sf-touch-overlay .mf-wheel[data-pinned="1"] .mf-node svg { width:32px; height:32px; }
#sf-touch-overlay .mf-wheel[data-pinned="1"] .mf-node span { font-weight:650; text-transform:none; text-wrap:balance; }
#sf-touch-overlay .mf-wheel[data-pinned="1"] .mf-node:is(:active,:focus-visible) { border-color:var(--dp-hand); color:var(--dp-hand-hot); }
@media (max-width:350px) {
  #sf-touch-overlay .mf-wheel[data-pinned="1"] .mf-nodes { grid-template-columns:repeat(3,minmax(0,1fr)); }
}
@media (max-height:599px) and (min-aspect-ratio:1/1) {
 /* The caption and bank tabs use the clear column opposite the half-orbit, below status. */
 #sf-touch-overlay .mf-wheel-top {
   top:calc(112px + var(--sf-safe-top,0px)); left:calc(12px + var(--sf-safe-left,0px)); right:auto;
   width:min(200px,calc(100vw - 2 * var(--mf-wheel-r,150px) - 28px - var(--sf-safe-left,0px) - var(--sf-safe-right,0px)));
   max-height:calc(100dvh - 124px - var(--sf-safe-top,0px) - var(--sf-safe-bottom,0px));
   transform:none; gap:8px; grid-template-rows:auto minmax(0,1fr);
 }
 #sf-touch-overlay[data-lefty="1"] .mf-wheel-top { left:auto; right:calc(12px + var(--sf-safe-right,0px)); }
 #sf-touch-overlay .mf-tabs { grid-template-columns:repeat(2,minmax(0,1fr)); overflow-wrap:anywhere; }
 #sf-touch-overlay .mf-tab { font-size:14px; font-stretch:90%; letter-spacing:0; }
 #sf-touch-overlay .mf-pick {
   box-sizing:border-box; width:100%; min-height:0; max-width:100%; padding:6px 10px; justify-self:start;
   overflow-y:auto; overscroll-behavior:contain; touch-action:pan-y; pointer-events:auto;
 }
 #sf-touch-overlay .mf-pick-name { font-size:14px; }
 #sf-touch-overlay .mf-pick-text { font-size:14px; line-height:1.3; }
 /* An active authority notice shares the clear column with the wheel caption. Reserve two
    bounded, scrollable rows below the tabs; neither the warning nor its copy is suppressed. */
 :root[data-sf-mobile-wheel="1"][data-sf-law-critical="1"] #sf-touch-overlay .mf-wheel-top {
   max-height:calc(96px + max(44px,(100dvh - 228px - var(--sf-safe-top,0px) - var(--sf-safe-bottom,0px)) / 2));
 }
 :root[data-sf-mobile-wheel="1"] #ui-root > #sf-sector-law[data-flight-critical="true"]:not([hidden]) {
   top:auto!important; bottom:calc(12px + var(--sf-safe-bottom,0px))!important;
   left:calc(12px + var(--sf-safe-left,0px))!important; right:auto!important;
   width:min(200px,calc(50vw - 124px - var(--sf-safe-left,0px) - var(--sf-safe-right,0px)))!important;
   max-width:min(200px,calc(50vw - 124px - var(--sf-safe-left,0px) - var(--sf-safe-right,0px)))!important;
   max-height:max(44px,calc((100dvh - 228px - var(--sf-safe-top,0px) - var(--sf-safe-bottom,0px)) / 2))!important;
   overflow-y:auto!important; overscroll-behavior:contain; touch-action:pan-y;
   pointer-events:auto!important; visibility:visible!important; opacity:1!important; transform:none!important; text-align:left!important;
 }
 :root[data-sf-mobile-wheel="1"][data-sf-mobile-lefty="1"] #ui-root > #sf-sector-law[data-flight-critical="true"]:not([hidden]) {
   left:auto!important; right:calc(12px + var(--sf-safe-right,0px))!important;
 }
}
/* ---- toast, guide pill, guide dialog ---- */
#sf-touch-overlay :is(.mf-toast, .mf-caption) { position:absolute; z-index:8; left:calc(14px + var(--sf-safe-left,0px)); bottom:calc(18px + 178px * var(--mf-scale) + var(--sf-safe-bottom,0px)); max-width:min(76vw,360px); pointer-events:none; padding:9px 16px 9px 20px; background:color-mix(in srgb, var(--mf-void) 84%, transparent); color:rgb(var(--mf-bone)); font:600 14px/1.3 var(--mf-face); font-stretch:106%; letter-spacing:.03em; text-align:left; animation:mf-key-in 220ms var(--mf-out) both; }
#sf-touch-overlay :is(.mf-toast, .mf-caption)::before { content:''; position:absolute; left:0; top:0; bottom:0; width:3px; background:var(--mf-hand); }
#sf-touch-overlay .mf-caption {
  box-sizing:border-box; left:calc(14px + var(--sf-safe-left,0px)); right:calc(14px + var(--sf-safe-right,0px));
  width:max-content; max-width:min(88vw,420px); margin-inline:auto;
  /* a two-line caption never leaves its last word alone ("reel" under "Tap: latch / throw · hold + slide:") */
  text-wrap:pretty;
}
:root[data-sf-radar-expanded="1"] #sf-touch-overlay :is(.mf-stick, .mf-caption) { visibility:hidden; }
@media (orientation:portrait) {
  #sf-touch-overlay .mf-caption[data-control="stick"] { top:calc(29dvh + var(--sf-safe-top,0px)); bottom:auto; }
  :root[data-sf-mobile-wheel="1"] #sf-touch-overlay .mf-caption { bottom:calc(100px + var(--sf-safe-bottom,0px)); }
  :root[data-sf-mobile-wheel="1"] #ui-root > #sf-sector-law[data-flight-critical="true"]:not([hidden]) {
    top:auto!important; bottom:calc(12px + var(--sf-safe-bottom,0px))!important;
    left:calc(12px + var(--sf-safe-left,0px))!important; right:auto!important;
    width:min(210px,52vw)!important; max-width:52vw!important;
    max-height:calc(17dvh - var(--sf-safe-bottom,0px))!important;
    overflow-y:auto!important; overscroll-behavior:contain; touch-action:pan-y;
    pointer-events:auto!important; visibility:visible!important; opacity:1!important; transform:none!important; text-align:left!important;
  }
  :root[data-sf-mobile-wheel="1"][data-sf-mobile-lefty="1"] #ui-root > #sf-sector-law[data-flight-critical="true"]:not([hidden]) {
    left:auto!important; right:calc(12px + var(--sf-safe-right,0px))!important;
  }
  :root[data-sf-mobile-wheel="1"][data-sf-law-critical="1"] #sf-touch-overlay .mf-caption {
    top:calc(82px + var(--sf-safe-top,0px)); bottom:auto;
  }
}
@media (max-height:599px) and (min-aspect-ratio:1/1) {
  #sf-touch-overlay .mf-caption { bottom:calc(8px + var(--sf-safe-bottom,0px)); max-width:min(48vw,420px); }
}
#sf-touch-overlay .mf-guide-open { position:absolute; z-index:70; bottom:calc(58px + var(--sf-safe-bottom,0px)); right:calc(14px + var(--sf-safe-right,0px)); isolation:isolate; display:inline-flex; align-items:center; gap:8px; min-height:44px; padding:0 18px 0 12px; border:0; border-radius:0; background:none; color:rgb(var(--mf-bone) / .92); pointer-events:auto; touch-action:manipulation; font:600 14px/1 var(--mf-face); font-stretch:112%; letter-spacing:.08em; text-transform:uppercase; }
#sf-touch-overlay .mf-guide-open::before { content:''; position:absolute; inset:0; z-index:-1; background:color-mix(in srgb, var(--mf-void) 80%, transparent); clip-path:polygon(0 0, calc(100% - 10px) 0, 100% 10px, 100% 100%, 0 100%); }
#sf-touch-overlay .mf-guide-open svg { width:20px; height:20px; fill:none; stroke:currentColor; stroke-width:1.7; stroke-linecap:round; stroke-linejoin:round; }
.sf-mobile-guide { background:color-mix(in srgb, var(--dp-void,#05070a) 96%, transparent); color:var(--dp-ink,#e8e2d4); border:0; border-radius:0; max-width:min(520px,calc(100vw - 24px)); max-height:calc(100dvh - 36px); padding:22px 22px 20px; font:400 15px/1.5 var(--dp-face-body,"Instrument Sans",system-ui,sans-serif); overflow:auto; overscroll-behavior:contain; background-image:linear-gradient(var(--dp-ink,#e8e2d4) 0 0),linear-gradient(var(--dp-ink,#e8e2d4) 0 0),linear-gradient(var(--dp-ink,#e8e2d4) 0 0),linear-gradient(var(--dp-ink,#e8e2d4) 0 0),linear-gradient(var(--dp-ink,#e8e2d4) 0 0),linear-gradient(var(--dp-ink,#e8e2d4) 0 0),linear-gradient(var(--dp-ink,#e8e2d4) 0 0),linear-gradient(var(--dp-ink,#e8e2d4) 0 0); background-repeat:no-repeat; background-size:20px 1px,1px 20px,20px 1px,1px 20px,20px 1px,1px 20px,20px 1px,1px 20px; background-position:0 0,0 0,100% 0,100% 0,0 100%,0 100%,100% 100%,100% 100%; }
.sf-mobile-guide::backdrop { background:rgb(var(--dp-veil-ink,8 9 12) / .86); }
.sf-mobile-guide h2 { margin:0 0 14px; font:800 26px/.95 var(--dp-face-display,"Archivo",system-ui,sans-serif); font-stretch:125%; letter-spacing:-.01em; text-transform:uppercase; }
.sf-mobile-guide .mg-list { list-style:none; margin:0 0 12px; padding:0; display:grid; gap:12px; }
.sf-mobile-guide .mg-list li { display:grid; grid-template-columns:28px 1fr; gap:12px; align-items:start; }
.sf-mobile-guide .mg-list svg { width:26px; height:26px; margin-top:2px; fill:none; stroke:color-mix(in srgb, var(--dp-ink,#e8e2d4) 78%, transparent); stroke-width:1.7; stroke-linecap:round; stroke-linejoin:round; }
.sf-mobile-guide .mg-list b { display:block; margin-bottom:1px; font:700 14px/1.2 var(--dp-face-label,"Archivo",system-ui,sans-serif); font-stretch:112%; letter-spacing:.16em; text-transform:uppercase; color:var(--dp-ink,#e8e2d4); }
.sf-mobile-guide .mg-note { margin:0 0 12px; color:color-mix(in srgb, var(--dp-ink,#e8e2d4) 66%, transparent); font-size:14px; }
.sf-mobile-guide label { display:flex; flex-wrap:wrap; align-items:center; justify-content:space-between; gap:10px; min-height:44px; font:600 14px/1.2 var(--dp-face-label,"Archivo",system-ui,sans-serif); font-stretch:112%; letter-spacing:.12em; text-transform:uppercase; color:color-mix(in srgb, var(--dp-ink,#e8e2d4) 82%, transparent); }
.sf-mobile-guide select, .sf-mobile-guide input[type="range"] { min-height:44px; font:500 15px var(--dp-face-body,"Instrument Sans",system-ui,sans-serif); max-width:58%; }
/* 16px: iPhone Safari zooms the whole page when a select under 16px takes focus, and the deck keeps browser zoom on */
.sf-mobile-guide select { background:color-mix(in srgb, var(--dp-ink,#e8e2d4) 8%, transparent); color:var(--dp-ink,#e8e2d4); border:0; padding:0 10px; font-size:16px; }
.sf-mobile-guide .mg-check { justify-content:flex-start; text-transform:none; letter-spacing:.02em; font-weight:500; font-size:14px; }
.sf-mobile-guide .mg-check input { width:22px; height:22px; }
.sf-mobile-guide .mg-ready { position:sticky; bottom:0; z-index:2; isolation:isolate; display:flex; align-items:center; min-height:50px; margin:12px 0 0 auto; padding:0 28px 0 24px; border:0; background:none; color:#1c1406; font:800 15px/1 var(--dp-face-display,"Archivo",system-ui,sans-serif); font-stretch:125%; letter-spacing:.16em; text-transform:uppercase; }
.sf-mobile-guide .mg-ready::before { content:''; position:absolute; inset:0; z-index:-1; background:var(--dp-hand,#f2b950); clip-path:polygon(0 0, calc(100% - 14px) 0, 100% 14px, 100% 100%, 0 100%); }
/* with the wheel open the key cluster and the power arc step back (still live under the other thumb) so the two do not
   fight for the eye; the panel already carries every arc power, and More stays lit as the key that closes it */
:root[data-sf-mobile-wheel="1"] #sf-touch-overlay :is(.mf-buttons,.mf-dock,.mf-power) { opacity:.22; transition:opacity 120ms linear; }
/* the Line thumb is the power thumb: while it holds the Line, the arc steps back and the reel ladder (drawn above the
   arc) reads clear; its Reel in label and rail sit where Pull and Shove stand */
#sf-touch-overlay:has(.mf-reel:not([hidden])) .mf-power { opacity:.22; transition:opacity 120ms linear; }
/* above the arc only while the panel is shut: the panel shares the arc's top layer and must stay over the reel */
:root:not([data-sf-mobile-wheel="1"]) #sf-touch-overlay .mf-reel { z-index:7; }
/* ---- motion: arrivals are springs and spins; reduced motion keeps every state and drops the movement ---- */
@keyframes mf-arrive { from { opacity:0; transform:scale(.74); } to { opacity:1; transform:none; } }
@keyframes mf-leave { to { opacity:0; transform:scale(1.07); } }
@keyframes mf-spin-in { from { transform:rotate(-26deg); opacity:0; } to { transform:none; opacity:1; } }
@keyframes mf-brake-in { from { opacity:0; transform:scale(1.25); } to { opacity:1; transform:none; } }
@keyframes mf-flick { 0% { opacity:1; stroke-width:7; } 100% { opacity:0; } }
@keyframes mf-ping { from { opacity:.9; transform:scale(1); } to { opacity:0; transform:scale(1.5); } }
@keyframes mf-orbit { to { transform:rotate(360deg); } }
@keyframes mf-breathe { 50% { opacity:.42; } }
@keyframes mf-key-in { from { opacity:0; transform:translateY(8px) scale(.94); } to { opacity:1; transform:none; } }
@keyframes mf-wheel-open { from { opacity:0; transform:scale(.86) rotate(-14deg); } to { opacity:1; transform:none; } }
@keyframes mf-node-in { from { opacity:0; transform:translate(-50%,-50%) scale(.6); } to { opacity:1; transform:translate(-50%,-50%); } }
html.sf-reduce-motion #sf-touch-overlay *, html.sf-reduce-motion #sf-touch-overlay *::before, html.sf-reduce-motion #sf-touch-overlay *::after { animation:none!important; transition:none!important; }
 html.sf-reduce-motion #sf-touch-overlay *, html.sf-reduce-motion #sf-touch-overlay *::before, html.sf-reduce-motion #sf-touch-overlay *::after { animation:none!important; transition:none!important; } 
@media (forced-colors:active) { #sf-touch-overlay .mf-gun-field, .sf-mobile-guide .mg-ready::before { background:Highlight; } #sf-touch-overlay :is(.mf-edge-ring,.mf-r-edge,.mf-w-edge) { stroke:ButtonText; } }
/* ---- phone sizing: shorter screens pull the deck in ---- */
@media (max-width:360px) {
 #sf-touch-overlay .mf-tab { font-size:14px; letter-spacing:0; }
 #sf-touch-overlay .mf-wheel[data-orbit="1"] .mf-pick { padding:4px 10px; }
 #sf-touch-overlay .mf-wheel[data-orbit="1"] .mf-pick-name { font-size:14px; }
 #sf-touch-overlay .mf-wheel[data-orbit="1"] .mf-pick-text { font-size:14px; line-height:1.3; }
}
@media (max-height:400px) and (orientation:landscape) {
 #sf-touch-overlay .mf-arc { bottom:calc(208px + var(--sf-safe-bottom,0px)); gap:calc(12px * var(--mf-scale)); }
 #sf-touch-overlay .mf-power { width:calc(54px * var(--mf-scale)); height:calc(54px * var(--mf-scale)); }
 #sf-touch-overlay .mf-edge { top:calc(-52px * var(--mf-scale)); }
 #sf-touch-overlay .mf-buttons { bottom:calc(12px + var(--sf-safe-bottom,0px)); }
 #sf-touch-overlay .mf-tether { bottom:calc(88px * var(--mf-scale)); width:calc(84px * var(--mf-scale)); height:calc(84px * var(--mf-scale)); }
 #sf-touch-overlay .mf-gun { width:calc(74px * var(--mf-scale)); height:calc(74px * var(--mf-scale)); }
 #sf-touch-overlay .mf-mine { right:calc(74px * var(--mf-scale) + 12px); bottom:0; width:calc(56px * var(--mf-scale)); height:calc(56px * var(--mf-scale)); }
 #sf-touch-overlay .mf-reel { bottom:calc(12px + 72px * var(--mf-scale) + var(--sf-safe-bottom,0px)); }
 #sf-touch-overlay .mf-speed b { font-size:20px; }
 #sf-touch-overlay .mf-status { gap:8px; }
 #sf-touch-overlay .mf-ghost { bottom:calc(96px + var(--sf-safe-bottom,0px)); }
 #sf-touch-overlay .mf-ghost svg { width:88px; height:88px; left:-44px; top:-44px; }
 #sf-touch-overlay .mf-ghost-label { top:46px; }
}
/* compact pulls the controls toward their corners without changing the grammar. The powers arc
   is not scaled: scaling it shrank MORE (and the arc keys at small --mf-scale) under the 44px
   touch floor (MOBILE-DECK-4). */
#sf-touch-overlay[data-layout="compact"] .mf-buttons { transform:scale(.9); transform-origin:100% 100%; }
#sf-touch-overlay[data-layout="compact"] .mf-boost { transform:scale(.9); transform-origin:0 50%; }
#sf-touch-overlay[data-layout="compact"] .mf-reverse { transform:scale(.9); transform-origin:0 50%; }
/* ---- left hand: the whole grammar mirrors; Pause stays top right ---- */
#sf-touch-overlay[data-lefty="1"] .mf-arc { right:auto; left:calc(60px + var(--sf-safe-left,0px)); }
/* In lefty the arc mirrors under the top-left objective card; MORE and DOCK ride its inboard
   (right) shoulder, the card's free side, never onto the card. MORE drops 8px onto that shoulder
   so it also clears the centred top tell line there. */
#sf-touch-overlay[data-lefty="1"] .mf-edge { left:auto; right:0; top:calc(-44px * var(--mf-scale)); }
#sf-touch-overlay[data-lefty="1"] .mf-buttons { right:auto; left:calc(144px + var(--sf-safe-left,0px)); }
#sf-touch-overlay[data-lefty="1"] .mf-gun { right:auto; left:0; }
#sf-touch-overlay[data-lefty="1"] .mf-tether { right:auto; left:0; }
#sf-touch-overlay[data-lefty="1"] .mf-boost { left:auto; right:calc(16px + var(--sf-safe-right,0px)); }
#sf-touch-overlay[data-lefty="1"] .mf-reverse { left:auto; right:calc(16px + var(--sf-safe-right,0px) + max(44px, 64px * var(--mf-scale)) + 12px); }
#sf-touch-overlay[data-lefty="1"] .mf-mine { right:auto; left:calc(84px * var(--mf-scale) + 14px); }
#sf-touch-overlay[data-lefty="1"] .mf-dock { left:auto; right:0; }
#sf-touch-overlay[data-lefty="1"] .mf-reel { right:auto; left:calc(144px + 104px * var(--mf-scale) + 10px + var(--sf-safe-left,0px)); }
#sf-touch-overlay[data-lefty="1"] .mf-reel > i { right:auto; left:14px; }
#sf-touch-overlay[data-lefty="1"] .mf-reel .mf-reel-rail { right:auto; left:4px; }
#sf-touch-overlay[data-lefty="1"] .mf-reel-rail::before { right:auto; left:0; }
#sf-touch-overlay[data-lefty="1"] .mf-reel-bead { right:auto; left:-5px; }
#sf-touch-overlay[data-lefty="1"] .mf-toast { left:auto; right:calc(14px + var(--sf-safe-right,0px)); text-align:right; }
#sf-touch-overlay[data-lefty="1"] .mf-toast::before { left:auto; right:0; }
/* The phone radar lives at the bottom-right; the fighting controls sit inboard of it. The desktop
   Chart/Survey keys beside the scope are not thumb-reachable and leave the glass on phones. */
@media (orientation:landscape) {
 html:root[data-sf-mobile="1"][data-sf-mobile-flight="1"] body #hud#hud .sf-rightdock {
   top:auto!important; bottom:calc(12px + var(--sf-safe-bottom,0px))!important;
   right:calc(8px + var(--sf-safe-right,0px))!important; align-items:flex-end;
 }
}
html:root[data-sf-mobile="1"][data-sf-mobile-flight="1"] body #hud#hud .sf-flight-chart__footer { display:none!important; }
/* The objective line is the tap target for its details sheet: keep the invisible control inside it
   (the bench found DETAILS measuring outside the frame when the tracker's position was inherited). */
html:root[data-sf-mobile="1"][data-sf-mobile-flight="1"] body #hud#hud .sf-mission-tracker { position:relative!important; }
html:root[data-sf-mobile="1"][data-sf-mobile-flight="1"] body #hud#hud .sf-mt-details-button {
  position:absolute!important; inset:0!important; width:auto!important; height:auto!important;
  margin:0!important; transform:none!important;
}
`;

/* Narrow-screen adaptations use actual Deckplate/ORRERY hooks; no transforms on the whole app. */
export const SCREEN_CSS = `
/* Landscape phone: the title composition is owned by mobileScreenLayouts (two columns); only the
   wordmark needs a height-aware cap here. */
@media (max-height:520px) and (min-width:560px) {
 :root[data-sf-mobile="1"] #screens#screens > .of-title.orr-title--phone .dp-logotype { font-size:clamp(26px,5.2vw,46px)!important; max-width:100%!important; }
}
@media (max-width:960px), (max-height:540px) and (pointer:coarse) {
 :root[data-sf-mobile="1"] .screen { box-sizing:border-box; max-width:100vw!important; max-height:100dvh!important; min-width:0!important; padding-left:max(14px,env(safe-area-inset-left))!important; padding-right:max(14px,env(safe-area-inset-right))!important; padding-top:max(12px,env(safe-area-inset-top))!important; padding-bottom:max(20px,env(safe-area-inset-bottom))!important; overflow-x:hidden; overflow-y:auto; overscroll-behavior:contain; touch-action:pan-y; }
 :root[data-sf-mobile="1"] .screen :is(button,[role="button"],select,input) { min-height:44px; touch-action:manipulation; }
 :root[data-sf-mobile="1"] .screen :is(input,select,textarea) { font-size:16px!important; }
 :root[data-sf-mobile="1"] .dp-frame__body { min-height:0!important; min-width:0!important; overflow:visible!important; grid-template-columns:minmax(0,1fr)!important; }
 :root[data-sf-mobile="1"] .dp-frame__col { width:100%!important; max-width:100%!important; min-width:0!important; }
 :root[data-sf-mobile="1"] .dp-frame__scroll { max-height:none!important; overflow:visible!important; }
 :root[data-sf-mobile="1"] .of-title-actions :is(ol,ul) { position:relative!important; display:flex!important; flex-direction:column; align-items:stretch; gap:8px; padding:0!important; margin:0!important; width:100%!important; height:auto!important; }
 :root[data-sf-mobile="1"] .of-title-actions li { position:relative!important; transform:none!important; inset:auto!important; width:100%!important; max-width:100%!important; }
 :root[data-sf-mobile="1"] .of-title-actions button { transform:none!important; position:relative!important; width:100%!important; min-height:48px; text-align:left; }
 :root[data-sf-mobile="1"] .of-title-actions canvas { display:none!important; }
 :root[data-sf-mobile="1"] .dp-logotype { max-width:85vw!important; font-size:clamp(32px,10vw,70px)!important; }
 :root[data-sf-mobile="1"] .screen :is(.dp-grid,.sf-grid) { min-width:0; grid-template-columns:repeat(auto-fit,minmax(min(240px,100%),1fr))!important; }
 :root[data-sf-mobile="1"] .screen :is(.dp-copy,.dp-read,.sf-slot-name) { overflow-wrap:anywhere; }
 /* the ESC cue beside every Back is a pseudo-element set with !important in a dozen layouts; two ids outrank them all */
 :root[data-sf-mobile="1"] #screens#screens :is(.sf-back,.gm-close)::after { content:none!important; display:none!important; }
 /* New Game: the hull yard has no ring to stand on in a phone's width, so its three hulls become a row of choices */
 :root[data-sf-mobile="1"] #screens .orr-newgame .orr-turntable { position:static!important; display:block!important; grid-column:1!important; pointer-events:auto!important; z-index:auto!important; height:auto!important; margin:14px 0 0!important; }
 :root[data-sf-mobile="1"] #screens .orr-newgame .orr-turntable::before { content:"Start as"; display:block; margin-bottom:4px; font:600 14px/1 var(--dp-face-label,"Archivo",system-ui,sans-serif); font-stretch:112%; letter-spacing:.18em; text-transform:uppercase; color:rgb(232 226 212 / .62); }
 :root[data-sf-mobile="1"] #screens .orr-newgame .orr-turntable > svg, :root[data-sf-mobile="1"] #screens .orr-newgame .orr-turntable .orr-turntable__art, :root[data-sf-mobile="1"] #screens .orr-newgame .orr-yard__model { display:none!important; }
 :root[data-sf-mobile="1"] #screens .orr-newgame .orr-turntable > .orr-turntable__row { position:static!important; display:flex!important; gap:6px; justify-content:space-between; inset:auto!important; }
 :root[data-sf-mobile="1"] #screens .orr-newgame .orr-turntable > .orr-turntable__row > li { position:static!important; transform:none!important; left:auto!important; top:auto!important; flex:1 1 0; min-width:0; text-align:center; opacity:1!important; }
 :root[data-sf-mobile="1"] #screens .orr-newgame .orr-turntable .k-word[aria-pressed="true"] { color:var(--dp-hand-hot,#ffd98c)!important; }
 /* The station: identity + vitals stay on glass; the tab body scrolls; destinations wrap above Undock.
    Two ids and html:root outrank the layout sheets, which pin these with !important. */
 html:root[data-sf-mobile="1"] body #screens#screens > .sx-berth.orr-station { display:flex!important; flex-direction:column; overflow:hidden!important; grid-template-rows:none!important; height:100%!important; max-height:100dvh!important; }
 html:root[data-sf-mobile="1"] body #screens#screens > .sx-berth.orr-station header.sxb-berth { flex:none!important; height:auto!important; max-height:none!important; }
 html:root[data-sf-mobile="1"] body #screens#screens > .sx-berth.orr-station .dp-frame__body--station { flex:1 1 0!important; min-height:0!important; height:auto!important; overflow-x:hidden!important; overflow-y:auto!important; }
 html:root[data-sf-mobile="1"] body #screens#screens > .sx-berth.orr-station .sx-screen__body { overflow:visible!important; max-height:none!important; height:auto!important; }
 html:root[data-sf-mobile="1"] body #screens#screens > .sx-berth.orr-station footer.sxb-ops { flex:none!important; position:relative!important; bottom:auto; z-index:6; display:flex!important; flex-wrap:wrap!important; align-items:center!important; gap:4px 10px!important; padding:6px 0 calc(8px + env(safe-area-inset-bottom,0px))!important; height:auto!important; background:linear-gradient(0deg,rgb(7 8 10) 62%,rgb(7 8 10 / 0)); }
 html:root[data-sf-mobile="1"] body #screens#screens > .sx-berth.orr-station .of-facility-rail { order:1; width:100%!important; flex:0 0 100%!important; max-width:100%!important; min-width:0!important; overflow:visible!important; height:auto!important; }
 html:root[data-sf-mobile="1"] body #screens#screens > .sx-berth.orr-station .of-facility-rail .sxb-ops__dock { display:block!important; width:100%!important; min-width:0; max-width:100%; }
 html:root[data-sf-mobile="1"] body #screens#screens > .sx-berth.orr-station .of-facility-rail .sx-dock { width:100%!important; flex-wrap:wrap!important; position:relative!important; }
 html:root[data-sf-mobile="1"] body #screens#screens > .sx-berth.orr-station .sx-comms { order:2; margin-left:0!important; }
 html:root[data-sf-mobile="1"] body #screens#screens > .sx-berth.orr-station .sxb-launch-seat { order:3; margin-left:auto; }
 /* Save/Load: a two-column grid with a fixed-height slot strip overran the footer in one column; it is a page here */
 html:root[data-sf-mobile="1"] body #screens#screens > .screen[data-screen="saveLoad"] { display:flex!important; flex-direction:column; gap:18px; overflow-y:auto!important; overflow-x:hidden; }
 html:root[data-sf-mobile="1"] body #screens#screens > .screen[data-screen="saveLoad"] > * { grid-area:auto!important; flex:none; width:100%!important; max-width:100%!important; min-width:0; }
 html:root[data-sf-mobile="1"] body #screens#screens > .screen[data-screen="saveLoad"] > .sf-save-stage { display:none!important; }
 html:root[data-sf-mobile="1"] body #screens#screens > .screen[data-screen="saveLoad"] .sf-save-ledger { order:1; }
 html:root[data-sf-mobile="1"] body #screens#screens > .screen[data-screen="saveLoad"] .orr-film { order:2; min-height:210px!important; height:210px!important; }
 html:root[data-sf-mobile="1"] body #screens#screens > .screen[data-screen="saveLoad"] > footer.k-foot { order:3; }
 /* New Game is a page too: fields, then the hull row, with Back / Launch pinned at the foot while the rest scrolls */
 html:root[data-sf-mobile="1"] body #screens#screens > .screen.orr-newgame { display:flex!important; flex-direction:column; gap:14px; overflow-y:auto!important; overflow-x:hidden; }
 html:root[data-sf-mobile="1"] body #screens#screens > .screen.orr-newgame > * { grid-area:auto!important; flex:none; width:100%!important; max-width:100%!important; min-width:0; }
 html:root[data-sf-mobile="1"] body #screens#screens > .screen.orr-newgame > :is(.k-stage,.orr-ng-pick) { display:none!important; }
 html:root[data-sf-mobile="1"] body #screens#screens > .screen.orr-newgame > .k-hang { height:auto!important; max-height:none!important; overflow:visible!important; }
 html:root[data-sf-mobile="1"] body #screens#screens > .screen.orr-newgame .orr-turntable { position:static!important; min-height:84px!important; height:auto!important; order:3; }
 html:root[data-sf-mobile="1"] body #screens#screens > .screen.orr-newgame > footer.sf-ng-footer { order:4; position:sticky; bottom:0; z-index:5; background:linear-gradient(0deg,rgb(7 8 10 / .96) 80%,rgb(7 8 10 / 0)); padding-bottom:max(8px,env(safe-area-inset-bottom)); }
 html:root[data-sf-mobile="1"] body #screens#screens > .screen.orr-newgame > .k-fine { order:5; }
 /* keyboard legends mean nothing under a thumb */
 :root[data-sf-mobile="1"] .screen :is(.dp-kbd,.sf-pause-foot__keys,.sf-pause-key,.sf-pause-key-verb,.of-title-fs__key) { display:none!important; }
 :root[data-sf-mobile="1"] .screen kbd { display:none!important; }
 :root[data-sf-mobile="1"][data-sf-mobile-flight="1"] #gl-canvas { touch-action:none; }
 :root[data-sf-mobile="1"][data-sf-mobile-flight="1"] :is(.sf-prail,.sf-leftstack,.orr-hud-cluster,.sf-overview,.sf-target) { display:none!important; }
 /* No .sf-pslot[data-rail-lead] phone rule: the desktop rail is hidden above and its lead socket is
    born on the live ORRERY cluster, never here; the phone Telekinesis target is the .mf-power arc. */
 /* the deck has its own DOCK key, so the keyboard-worded prompt goes; alerts and the travel tape clear the status strip */
 :root[data-sf-mobile="1"][data-sf-mobile-flight="1"] .sf-alert--dock { display:none!important; }
 /* One mobile placement contract is defined below, after the desktop adaptation rules (PR #496). Master's
    portrait/landscape radar seating, leftcontext top and rightdock offsets that used to live here are superseded by
    that contract: they carried two ids of specificity and would have out-ranked it. */
 /* the objective tracker lives inside .sf-leftcontext: seat the stack, not the child (a relative
    offset from its flow slot printed it mid-screen). The 46px floor (44px target + border) and 12px padding keep the
    invisible DETAILS stretch (44px) whole inside the card instead of clipped by its overflow,
    and clear the status strip above by the deck's 12px gap. */
 html:root[data-sf-mobile="1"][data-sf-mobile-flight="1"] body #hud#hud .sf-leftcontext > .sf-mission-tracker { position:relative; inset:auto!important; padding:12px!important; min-height:46px!important; margin-top:11px!important; }
 :root[data-sf-mobile="1"][data-sf-mobile-flight="1"] #sf-band-hud { display:none!important; }
 /* the right dock stacks law/intercept and contact cards up from the bottom-right corner, which is the key cluster's:
    on a phone it hangs from under the pause key instead; the radar's accessibility canvas must not eat a thumb */
 :root[data-sf-mobile="1"][data-sf-mobile-flight="1"] .sf-radar-semantic-canvas { pointer-events:none!important; }
 /* the Massline cadence card is a 330px instrument in the mid-left column, where a thumb lives: on a phone it keeps its
    status line and window bar, drops the stat row and hint, and sits under the pause key */
 :root[data-sf-mobile="1"][data-sf-mobile-flight="1"] .ml2-cadence-slot { position:fixed!important; right:auto!important; left:calc(14px + var(--sf-safe-left,0px))!important; top:calc(272px + var(--sf-safe-top,0px))!important; bottom:auto!important; width:min(230px,56vw)!important; }
 :root[data-sf-mobile="1"][data-sf-mobile-flight="1"][data-sf-cadence="1"] .sf-leftcontext { opacity:0!important; pointer-events:none!important; }
 :root[data-sf-mobile="1"][data-sf-mobile-flight="1"] .ml-cadence { width:100%!important; padding:9px 12px 8px!important; }
 :root[data-sf-mobile="1"][data-sf-mobile-flight="1"] .ml-cadence :is(.ml-cadence__stats,.ml-cadence__hint) { display:none!important; }
 :root[data-sf-mobile-wheel="1"] .ml2-cadence-slot { opacity:0!important; }
 /* Placement is owned by mobileFlightLayouts. Information keeps its full polite announcement;
    only a receipt's explicit action captures touch, never its text or its empty lane. */
 :root[data-sf-mobile="1"][data-sf-mobile-flight="1"] #toasts .sf-toast--info { box-sizing:border-box; width:100%; max-width:100%; min-width:0; }
 :root[data-sf-mobile="1"][data-sf-mobile-flight="1"] #toasts .sf-toast--info .sf-toast__text { flex:1; min-width:0; white-space:normal; overflow-wrap:anywhere; }
 /* Receipts remain information, so a touch through their text still starts the flight stick. */
 :root[data-sf-mobile="1"][data-sf-mobile-flight="1"] :is(#toasts,#toasts *) { pointer-events:none!important; }
 :root[data-sf-mobile="1"][data-sf-mobile-flight="1"] #toasts .sf-toast__action { pointer-events:auto!important; min-width:44px; min-height:44px; padding:4px 8px; font-size:14px; }
 :root[data-sf-mobile="1"][data-sf-mobile-flight="1"] #hud :is(.sf-contact-hail__button,.sf-comm-backlog-btn) { min-height:40px; min-width:60px; pointer-events:auto; }
 /* MOB-02: the approach tape keeps its seat under the objective line but caps its desktop width —
    the 264px plate is the largest single furniture rect in landscape. */
 :root[data-sf-mobile="1"][data-sf-mobile-flight="1"] #hud .sf-vtape { left:14px!important; bottom:auto!important; top:calc(96px + var(--sf-safe-top,0px))!important; width:200px!important; }
 /* A narrow tape cannot hold both top-edge labels: LIMIT printed through TOP SPEED (lead look 2026-11-11). The cap
    keeps its tick; the headline (DRIVE COOLDOWN · DISRUPTED) already says why the ceiling is low. */
 :root[data-sf-mobile="1"][data-sf-mobile-flight="1"] #hud .sf-vtape .sf-vtape__caplabel { display:none!important; }
 /* MOB-07: the drive tape's two-row head leaves the quarter-screen rule 0.2% over; 2px less plate above and below keeps every line. */
 :root[data-sf-mobile="1"][data-sf-mobile-flight="1"] #hud .sf-vtape { padding-block:6px!important; }
 /* The tape hangs from the foot of the objective plate (its height changes with the line and the DETAILS key), so the
    two never print through each other. Where anchoring is unavailable the fixed 128px start above still holds. */
 @supports (top:anchor(bottom)) {
 :root[data-sf-mobile="1"][data-sf-mobile-flight="1"] #hud > .sf-leftcontext { anchor-name:--sf-leftcontext; }
 :root[data-sf-mobile="1"][data-sf-mobile-flight="1"] #hud .sf-vtape { position-anchor:--sf-leftcontext; top:calc(anchor(bottom, calc(120px + var(--sf-safe-top,0px))) + 8px)!important; transform-origin:0 0; }
 }
 /* Ordinary flight's camera/Circuits keys are a narrow rail under Pause, clear of the ship scales.
    Authored races keep their map and readings in a compact central instrument. */
 :root[data-sf-mobile="1"][data-sf-mobile-flight="1"] #race-tape { font:500 14px/1.3 var(--dp-face-body,"Instrument Sans",system-ui,sans-serif); background:color-mix(in srgb, var(--dp-void,#05070a) 76%, transparent); padding:6px; }
 :root[data-sf-mobile="1"][data-sf-mobile-flight="1"] #race-tape .race-tape-actions { gap:4px; }
 :root[data-sf-mobile="1"][data-sf-mobile-flight="1"] #race-tape .race-tape-actions .k-word { min-height:44px; border:0; border-bottom:1px solid rgb(232 226 212 / .25); padding:4px 6px; font:inherit; }
 :root[data-sf-mobile="1"][data-sf-mobile-flight="1"] #race-tape[data-compact="true"] .race-tape-actions { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); }
 :root[data-sf-mobile="1"][data-sf-mobile-flight="1"] #race-tape[data-compact="true"] .k-word { min-width:0; padding:4px 1px; white-space:normal; overflow-wrap:normal; }
 :root[data-sf-mobile="1"][data-sf-mobile-flight="1"] #race-tape[data-compact="false"] { top:calc(12px + var(--sf-safe-top,0px)); left:calc(214px + var(--sf-safe-left,0px)); right:calc(78px + var(--sf-safe-right,0px)); width:auto; transform:none; grid-template-columns:64px minmax(0,1fr); max-height:calc(100dvh - 210px); overflow-y:auto; }
 :root[data-sf-mobile-wheel="1"] #race-tape { visibility:hidden; pointer-events:none; }
 :root[data-sf-mobile-wheel="1"] #race-tape * { pointer-events:none; }
}
 :root[data-sf-mobile-wheel="1"] #hud .sf-radar-wrap { display:none!important; }
 /* with the wheel up, every HUD readout that would print through its glass stands down: the tape and
    alarms already do; the objective tracker and the doctrine tells (FLYBY) printed through the pick panel */
 :root[data-sf-mobile-wheel="1"] :is(#hud .sf-vtape,#alerts,#hud .sf-mission-tracker,#hud .sf-tells,#sf-ml2,#toasts) { opacity:0!important; }
@media (max-width:600px) {
 :root[data-sf-mobile="1"] :is(.of-title,.of-pause) { grid-template-columns:1fr!important; grid-template-rows:auto 1fr!important; gap:18px; }
 :root[data-sf-mobile="1"] .dp-frame__head { flex:none; }
}
@media (max-height:500px) {
 /* landscape has the width: the HUD allocator owns the alert lane; the mobile layout supplies
    only a pre-HUD fallback seat. The right dock sits left of the pause key. */
 :root[data-sf-mobile="1"][data-sf-mobile-flight="1"] #race-tape[data-compact="true"] .race-tape-actions { display:flex; }
}
@media (max-width:600px) {
 :root[data-sf-mobile="1"][data-sf-mobile-flight="1"] #race-tape[data-compact="false"] { top:calc(172px + var(--sf-safe-top,0px)); left:14px; right:14px; max-height:calc(100dvh - 372px); }
}

/* Mobile flight lanes use native radar metrics and explicit placement. Fixed children must
   not inherit the desktop dock's containment/transform containing block. */
:root[data-sf-mobile="1"][data-sf-mobile-flight="1"] {
 --sf-mobile-edge: max(90px, calc(20px + var(--mf-cluster-w,160px) * .266));
}
:root[data-sf-mobile="1"][data-sf-mobile-flight="1"] #sf-touch-overlay .mf-status { width:auto; }
/* The Massline cadence card replaces the mission context while it shows (the context fades out under it),
   so it takes the context lane's seat and width in every orientation instead of the old 272px column. */
:root[data-sf-mobile="1"][data-sf-mobile-flight="1"] .ml2-cadence-slot { top:calc(132px + var(--sf-safe-top,0px))!important; width:140px!important; }
:root[data-sf-mobile="1"][data-sf-mobile-lefty="1"][data-sf-mobile-flight="1"] .ml2-cadence-slot { left:auto!important; right:calc(14px + var(--sf-safe-right,0px))!important; }
@media (max-height:500px) and (orientation:landscape) {
 :root[data-sf-mobile="1"][data-sf-mobile-flight="1"] .ml2-cadence-slot { top:calc(158px + var(--sf-safe-top,0px))!important; width:min(280px,calc(50vw - 40px))!important; }
 :root[data-sf-mobile="1"][data-sf-mobile-lefty="1"][data-sf-mobile-flight="1"] .ml2-cadence-slot { left:calc(80px + var(--sf-safe-left,0px))!important; right:auto!important; width:min(280px,calc(50vw - 120px))!important; }
}
@media (max-width:374px) and (orientation:portrait) {
 :root[data-sf-mobile="1"][data-sf-mobile-flight="1"] .ml2-cadence-slot { top:calc(188px + var(--sf-safe-top,0px))!important; width:calc(100vw - 28px - var(--sf-mobile-edge))!important; }
}
/* Opacity alone leaves invisible controls intercepting flight/wheel taps. */
:root[data-sf-mobile-wheel="1"] :is(#alerts,#hud > .sf-leftcontext,#sf-ml2,#toasts) { visibility:hidden!important; pointer-events:none!important; }
:root[data-sf-mobile="1"][data-sf-mobile-flight="1"][data-sf-mobile-wheel="1"] #toasts .sf-toast__action { pointer-events:none!important; }
:root[data-sf-mobile-wheel="1"] #hud .sf-rightdock { visibility:hidden!important; pointer-events:none!important; }
:root[data-sf-mobile-wheel="1"] #hud .sf-rightdock * { pointer-events:none!important; }

`;

export const MOBILE_CSS = FLIGHT_CSS + SCREEN_CSS;
