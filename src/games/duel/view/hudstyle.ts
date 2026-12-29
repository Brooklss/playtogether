/**
 * Look of the Crownbreakers scorebug, live graphics, move list and touch
 * buttons: the same hardware as the platform's menus (brushed metal, sunk LED
 * windows, lit acrylic, silver name straps), small and calm so the fight
 * fills the picture. What moves during a fight moves by transform or opacity
 * only.
 */
export const HUD_CSS = `
.dl-hud { position:absolute; inset:0; pointer-events:none; font-family:var(--font); color:#fff; --el:max(16px, env(safe-area-inset-left)); --er:max(16px, env(safe-area-inset-right)); --p1:#ff2d46; --p2:#4cc4ff; --c1:#c3202f; --c2:#2a7fae; --amber:#ffbd45; --console:var(--brushed) 0 0 / 256px, linear-gradient(180deg, #59616d 0, #343a44 5px, #252a31 60%, #181b20); --con-edge:inset 0 1px 0 rgba(255,255,255,.45), inset 0 0 0 1px rgba(255,255,255,.07), 0 0 0 1px #050608, 0 6px 12px -4px rgba(0,0,0,.75); --lcd:linear-gradient(180deg, #030405, #0d1014); --sunkw:0 0 0 1px #000, 0 1px 0 1px rgba(255,255,255,.16); --plate:var(--brushed) 0 0 / 300px 180px, linear-gradient(180deg, #fcfdfe 0%, #dfe3e8 48%, #bdc5ce 100%); --lit:radial-gradient(ellipse 80% 120% at 50% 125%, #fff6d8, transparent 70%), linear-gradient(180deg, #ffd978, #ffb000 38%, #dd8900); }
.dl-hud button { text-shadow:none; }

/* ---------------------------------------------------------------- scorebug */
.dl-top { position:absolute; left:50%; transform:translateX(-50%); width:min(1090px, calc(100vw - var(--el) - var(--er))); top:max(12px, env(safe-area-inset-top)); display:grid; grid-template-columns:minmax(0,1fr) auto minmax(0,1fr); gap:3px; align-items:start; font-family:var(--display); text-transform:uppercase; }
.dl-side { position:relative; min-width:0; --sc:var(--c1); }
.dl-side.p2 { --sc:var(--c2); }
.dl-con { position:relative; display:flex; gap:6px; height:67px; padding:5px; border-radius:4px; background:var(--console); box-shadow:var(--con-edge); }
.p2 .dl-con { flex-direction:row-reverse; }
.dl-face { position:relative; flex:none; width:57px; overflow:hidden; border-radius:2px; background:linear-gradient(180deg, #8d97a4, #3c444f 70%, #252b33); box-shadow:0 0 0 1px #000; }
.dl-face::after { content:''; position:absolute; inset:0; border-bottom:4px solid var(--sc); background:linear-gradient(120deg, rgba(255,255,255,.24) 0 18%, transparent 40%); }
.p2 .dl-face { transform:scaleX(-1); }
.dl-rig { flex:1; min-width:0; display:flex; flex-direction:column; justify-content:space-between; }
.dl-strap { display:flex; align-items:stretch; height:21px; line-height:21px; white-space:nowrap; min-width:0; }
.p2 .dl-strap { flex-direction:row-reverse; }
.dl-strap b { flex:none; max-width:60%; padding:0 9px; font-size:18px; font-weight:700; letter-spacing:.03em; color:#0c0f14; background:var(--plate); border-left:5px solid var(--sc); overflow:hidden; text-overflow:ellipsis; }
.p2 .dl-strap b { border-left:0; border-right:5px solid var(--sc); }
.dl-strap small { min-width:0; padding:0 9px; font-size:14px; font-weight:500; letter-spacing:.08em; color:#dde2e9; background:#0a0c10; overflow:hidden; text-overflow:ellipsis; }
.dl-strap .tag { flex:none; padding:0 8px; font-size:14px; font-weight:600; letter-spacing:.06em; color:#fff; background:#0a0c10; position:relative; }
.dl-strap .tag::before { content:''; position:absolute; left:0; top:5px; bottom:5px; width:1px; background:rgba(255,255,255,.35); } .p2 .dl-strap .tag::before { left:auto; right:0; }
.dl-lamps { display:flex; align-items:center; gap:7px; flex:none; margin-left:auto; padding:0 4px; }
.p2 .dl-lamps { margin-left:0; margin-right:auto; }
.dl-lamps i { position:relative; width:13px; height:13px; border-radius:50%; background:radial-gradient(circle at 50% 30%, #4a3a1e, #120d06 75%); box-shadow:0 0 0 1.5px #0a0c0f, 0 0 0 2.5px #7d8693; }
.dl-lamps i::after { content:''; position:absolute; inset:0; border-radius:50%; opacity:0; background:radial-gradient(circle at 40% 28%, #fff 0 12%, #ffe6a0 34%, #ffb42a 75%); box-shadow:0 0 7px 1px rgba(255,180,50,.7); }
.dl-lamps i.on::after { opacity:1; }

/* health: a ladder of white lamps behind glass; amber below half, red when it is nearly over */
.dl-bar { position:relative; height:16px; overflow:hidden; border-radius:2px; background:var(--lcd); box-shadow:var(--sunkw); }
.dl-bar div { position:absolute; inset:2px; }
.dl-bar .ghost, .dl-bar .fill { will-change:transform; transform-origin:right center; }
.p2 .dl-bar .ghost, .p2 .dl-bar .fill { transform-origin:left center; }
.dl-bar .off { background:rgba(255,255,255,.09); }
.dl-bar .ghost { background:linear-gradient(180deg, #e8705c, #b32a1c 60%, #84180f); }
.dl-bar .fill { background:linear-gradient(180deg,#c3ffec,#34efbc 38%,#13ba9a); }
.dl-bar.mid .fill { background:linear-gradient(180deg, #fff6dc, #ffc860 45%, #d98f16); }
.dl-bar.low .fill { background:linear-gradient(180deg, #ffd9d2, #f04a40 45%, #b01520); }
.dl-bar .segs { background:repeating-linear-gradient(270deg, transparent 0 9.5%, #080c2959 9.5% 10%); }
.p2 .dl-bar .segs { background:repeating-linear-gradient(90deg, transparent 0 9.5%, #080c2959 9.5% 10%); }
.dl-bar .pane { inset:0; background:linear-gradient(180deg, rgba(255,255,255,.34) 0, rgba(255,255,255,.05) 40%, transparent 41%); }
.dl-warn { position:absolute; inset:0; border-radius:4px; opacity:0; box-shadow:inset 0 0 0 2px #e2323c, inset 0 0 12px 1px rgba(255,40,50,.6); }
.dl-side.low .dl-warn { opacity:1; animation:dllow .6s ease-in-out infinite alternate; }
@keyframes dllow { to { opacity:.2; } }

/* the row under it: Crown meter and the two powers */
.dl-sub { display:flex; align-items:stretch; gap:6px; height:14px; }
.p2 .dl-sub { flex-direction:row-reverse; }
.dl-meter { flex:1 1 0; min-width:0; display:flex; align-items:stretch; position:relative; }
.p2 .dl-meter { flex-direction:row-reverse; }
.dl-meter .cap { flex:none; padding:0 8px 0 1px; font-size:13px; line-height:14px; font-weight:600; letter-spacing:.1em; color:#d6dce4; text-shadow:0 -1px 0 #000; } .p2 .dl-meter .cap { padding:0 1px 0 8px; }
.dl-meter .mb { position:relative; flex:1; min-width:0; margin:2px 0; overflow:hidden; border-radius:1px; background:var(--lcd); box-shadow:var(--sunkw); }
.dl-meter .mb div { position:absolute; inset:2px; }
.dl-meter .mf { background:linear-gradient(180deg, #ffe7ae, #f0a92c 60%, #bd7a0c); transform:scaleX(0); transform-origin:left; will-change:transform; }
.p2 .dl-meter .mf { transform-origin:right; }
.dl-meter .ms { background:repeating-linear-gradient(90deg, transparent 0 4px, #07090c 4px 6px); }
.dl-meter .rdy { position:absolute; inset:0; overflow:hidden; opacity:0; text-align:center; font-size:14px; line-height:14px; font-weight:700; letter-spacing:.09em; color:#1c1000; border-radius:1px; background:var(--lit); box-shadow:inset 0 1px 0 rgba(255,255,255,.8), 0 0 0 1px #000, 0 0 8px rgba(255,176,0,.4); white-space:nowrap; }
.dl-meter .rdy::after { content:''; position:absolute; inset:0 auto 0 0; width:22%; background:linear-gradient(100deg, transparent, rgba(255,255,255,.85) 50%, transparent); transform:translateX(-120%); }
.dl-meter.ready .rdy { opacity:1; } .dl-meter.ready .rdy::after { animation:dlglint 3.2s linear infinite; }
@keyframes dlglint { 35%, 100% { transform:translateX(520%); } }

/* ---------------------------------------------------------------- clock */
.dl-clock { position:relative; width:88px; height:67px; padding:5px; border-radius:4px; background:var(--console); box-shadow:var(--con-edge); text-align:center; }
.dl-clock .win { height:38px; display:grid; place-items:center; border-radius:2px; background:var(--dots), var(--lcd); box-shadow:var(--sunkw); }
.dl-led { display:flex; gap:6px; height:29px; } .dl-led svg { height:100%; width:auto; display:block; overflow:visible; }
.dl-led polygon { fill:rgba(255,190,80,.08); } .dl-led polygon.on { fill:#ffc65a; }
.dl-clock.warn .dl-led polygon.on { fill:#ff9238; } .dl-clock.out .dl-led polygon.on { fill:#ff4a4a; }
.dl-clock .rd { height:19px; font-size:14px; line-height:21px; font-weight:600; letter-spacing:.08em; color:#e3e8ee; text-shadow:0 -1px 0 #000; white-space:nowrap; }
.touch-ui .dl-clock { height:auto; padding-top:50px; }
/* The platform's frame counter: out of the way, bottom right; above the Moves button on touch screens. */
.fps-chip { top:auto; left:auto; right:max(16px, env(safe-area-inset-right)); bottom:16px; transform:none; }
.touch-ui .fps-chip { top:auto; bottom:50px; right:auto; left:50%; transform:translateX(-50%); }

/* The portraits and bright bars remain readable over dark or sunlit stages. */
.dl-top { --console:#0c1031f2; --con-edge:0 0 0 2px #040723,0 5px 0 #02041c91; --plate:#fff; }
.dl-con { border-radius:1px; border-top:2px solid var(--sc); }
.dl-top .dl-strap b { font-weight:800; font-style:italic; }
.dl-top .dl-clock { background:#171c42; border-radius:0; }
.dl-top .dl-clock .win { background:#080922; }
.dl-top .dl-led polygon.on { fill:#ffdc37; }
.dl-top .dl-clock.warn .dl-led polygon.on { fill:#ff8626; }
.dl-top .dl-clock.out .dl-led polygon.on { fill:#ff464e; }
.dl-top .dl-meter .mf { background:#ffdc37; }
.dl-top .dl-lamps i { border-radius:1px; transform:rotate(45deg); }
.dl-top .dl-lamps i::after { border-radius:1px; background:#f6b73c; }
/* ---------------------------------------------------------------- live graphics */
.dl-combo { position:absolute; left:var(--el); top:118px; opacity:0; --sc:var(--c1); font-family:var(--display); text-transform:uppercase; white-space:nowrap; line-height:1; transition:opacity .18s; }
.dl-combo.p2 { left:auto; right:var(--er); --sc:var(--c2); }
.dl-combo.is-up { opacity:1; }
.dl-combo .in { display:flex; box-shadow:0 5px 10px -3px rgba(0,0,0,.7); } .dl-combo.p2 .in { flex-direction:row-reverse; }
.dl-combo .n { display:grid; place-items:center; min-width:48px; height:46px; padding:0 8px 3px; font-weight:700; font-size:42px; letter-spacing:-.01em; font-variant-numeric:tabular-nums; color:#0c0f14; background:var(--plate); border-left:5px solid var(--sc); }
.dl-combo.p2 .n { border-left:0; border-right:5px solid var(--sc); }
.dl-combo .d { display:flex; flex-direction:column; min-width:94px; background:#0a0c10; }
.dl-combo .d span { padding:0 11px; font-weight:700; font-size:17px; line-height:23px; letter-spacing:.07em; }
.dl-combo .d i { padding:0 11px; font-style:normal; font-weight:600; font-size:16px; line-height:22px; letter-spacing:.03em; font-variant-numeric:tabular-nums; color:var(--amber); border-top:1px solid rgba(255,255,255,.18); }
.dl-combo.p2 .d { text-align:right; }
.dl-call { position:absolute; left:0; top:0; visibility:hidden; font-family:var(--display); text-transform:uppercase; white-space:nowrap; }
.dl-call.is-up { visibility:visible; }
.dl-call .clip { overflow:hidden; } .dl-call u { display:block; padding:0 11px 1px 9px; text-decoration:none; font-weight:700; font-size:18px; line-height:24px; letter-spacing:.05em; color:#0c0f14; background:var(--plate); border-left:5px solid var(--sc); --sc:var(--c1); }
.dl-call.p2 u { --sc:var(--c2); border-left:0; border-right:5px solid var(--sc); padding:0 9px 1px 11px; }
.dl-call.dim u { color:#dfe4eb; background:#0a0c10; }

/* ---------------------------------------------------------------- live light, recording frame */
.dl-live { position:absolute; left:var(--el); bottom:max(16px, env(safe-area-inset-bottom)); display:flex; height:22px; font-family:var(--display); font-size:14px; line-height:22px; font-weight:600; letter-spacing:.08em; text-transform:uppercase; border-radius:2px; overflow:hidden; background:#0a0c10; box-shadow:0 0 0 1px rgba(255,255,255,.16); }
.dl-live b { display:flex; align-items:center; gap:6px; padding:0 8px; font-weight:700; background:linear-gradient(180deg, #e02f3d, #a90f1f); } .dl-live b::before { content:''; width:6px; height:6px; border-radius:50%; background:#fff; animation:dllive 2s steps(2, jump-none) infinite; } .dl-live span { padding:0 10px; }
@keyframes dllive { 0% { opacity:1; } 100% { opacity:.25; } }
.touch-ui .dl-live { display:none; }
.dl-rec { position:absolute; inset:96px 26px 24px; opacity:0; transition:opacity .35s; }
.dl-rec.on { opacity:.8; }
.dl-rec i { position:absolute; width:30px; height:30px; border:0 solid #fff; } .dl-rec i:nth-child(1) { left:0; top:0; border-width:1.5px 0 0 1.5px; } .dl-rec i:nth-child(2) { right:0; top:0; border-width:1.5px 1.5px 0 0; } .dl-rec i:nth-child(3) { left:0; bottom:0; border-width:0 0 1.5px 1.5px; } .dl-rec i:nth-child(4) { right:0; bottom:0; border-width:0 1.5px 1.5px 0; }
.dl-rec b { position:absolute; right:16px; bottom:12px; display:flex; align-items:center; gap:8px; font-family:var(--display); font-weight:600; font-size:16px; letter-spacing:.12em; text-shadow:0 1px 2px #000; } .dl-rec b::before { content:''; width:9px; height:9px; border-radius:50%; background:#ff2e3b; }
.touch-ui .dl-rec i:nth-child(3), .touch-ui .dl-rec i:nth-child(4), .touch-ui .dl-rec b { display:none; }
.dl-hud.taping .dl-btns, .dl-hud.taping .dl-live { visibility:hidden; }

/* ---------------------------------------------------------------- buttons, controls hint */
.dl-btns { position:absolute; left:50%; bottom:max(13px, env(safe-area-inset-bottom)); transform:translateX(-50%); display:flex; gap:8px; pointer-events:auto; }
.dl-btns button { min-height:30px; padding:2px 12px; font-family:var(--display); font-weight:600; font-size:16px; letter-spacing:.06em; text-transform:uppercase; }
.dl-btns .dl-key { font-size:13px; } .touch-ui .dl-btns .dl-key { display:none; }
.dl-hint { position:absolute; left:50%; bottom:54px; transform:translateX(-50%); width:min(800px, 94vw); pointer-events:auto; transition:opacity .3s; font-family:var(--display); }
.dl-hint.wait, .dl-hint.gone { opacity:0; pointer-events:none; }
.dl-hint h3 { display:table; margin:0; padding:0 14px 1px; font-size:16px; line-height:24px; font-weight:700; letter-spacing:.08em; color:#0c0f14; text-shadow:none; background:var(--plate); border-left:5px solid var(--game); }
.dl-hint .grid { display:flex; flex-wrap:wrap; gap:2px 18px; padding:7px 14px 8px; background:rgba(8,10,14,.94); font-size:16px; line-height:1.3; font-weight:500; letter-spacing:.02em; }
.dl-hint .grid span { white-space:nowrap; } .dl-hint .grid b { margin-right:7px; font-weight:600; color:var(--amber); text-transform:uppercase; font-size:14px; letter-spacing:.07em; }

/* ---------------------------------------------------------------- move list */
.dl-moves { position:absolute; left:50%; top:50%; transform:translate(-50%,-50%); width:min(1080px, 95vw); max-height:94vh; max-height:94dvh; overflow:auto; scrollbar-width:thin; scrollbar-color:#6a7482 transparent; padding:16px 24px 14px; pointer-events:auto; touch-action:pan-y; display:none; z-index:4; }
.dl-moves.is-up { display:block; }
.dl-moves .cols { display:grid; grid-template-columns:1fr; gap:14px 26px; } .dl-moves .cols.two { grid-template-columns:1fr 1fr; }
.dl-moves .head { display:flex; align-items:stretch; padding-right:96px; font-family:var(--display); text-transform:uppercase; white-space:nowrap; }
.dl-moves h2 { flex:none; margin:0; padding:0 14px 1px; font-weight:700; font-size:25px; line-height:33px; letter-spacing:.02em; color:#0c0f14; background:var(--plate); border-left:6px solid var(--game); }
.dl-moves .style { min-width:0; padding:0 14px; font-size:16px; line-height:34px; font-weight:600; background:#0a0c10; overflow:hidden; text-overflow:ellipsis; } .dl-moves .style b { color:var(--amber); font-weight:600; margin-right:10px; letter-spacing:.05em; } .dl-moves .style em { font-family:var(--font); font-style:normal; font-size:14px; font-weight:500; text-transform:none; color:#cdd4dd; }
.dl-moves .legend { display:flex; flex-wrap:wrap; gap:5px 16px; margin:9px 0 2px; font-size:14px; font-weight:600; } .dl-moves .legend span { display:inline-flex; align-items:center; gap:6px; white-space:nowrap; } .dl-moves .legend .dl-key { font-size:14px; }
.dl-moves .secs { display:grid; grid-template-columns:1fr 1fr; gap:0 22px; } .dl-moves .cols.two .secs { grid-template-columns:1fr; }
.dl-moves h4 { margin:9px 0 3px; font-family:var(--display); font-weight:600; font-size:15px; line-height:1.2; letter-spacing:.13em; text-transform:uppercase; color:#d6dce4; text-shadow:0 -1px 0 #000; }
.dl-moves table { width:100%; border-collapse:collapse; font-size:14px; background:#0b0d11; border-radius:3px; box-shadow:var(--sunk); }
.dl-moves td { padding:4px 0 4px 10px; vertical-align:middle; line-height:1.2; } .dl-moves tr + tr td { border-top:1px solid rgba(255,255,255,.075); }
.dl-moves td b { font-weight:600; } .dl-moves td.k { text-align:right; white-space:nowrap; font-size:13px; line-height:1.55; }
.dl-moves td.d { text-align:right; color:#c5ccd6; font-family:var(--display); font-weight:600; font-size:16px; font-variant-numeric:tabular-nums; width:46px; white-space:nowrap; padding-right:10px; }
.dl-moves tr.ca b { color:var(--amber); }
.dl-moves td small { display:block; color:#b7c0cc; font-size:12.5px; line-height:1.3; } .dl-moves .cols.two td small { display:none; } .dl-moves .cols.two td { padding-top:1px; padding-bottom:1px; font-size:13.5px; } .dl-moves .cols.two h4 { margin-top:7px; }
.dl-moves .both { display:flex; flex-wrap:wrap; gap:5px 22px; margin-top:10px; font-size:13px; color:#c5ccd6; } .dl-moves .both b { color:#fff; margin-right:5px; }
.dl-moves .chip { display:inline-block; padding:0 7px 1px; border-radius:2px; font-family:var(--display); font-weight:600; font-size:14px; line-height:1.35; letter-spacing:.03em; background:#3a4350; color:#fff; white-space:nowrap; box-shadow:inset 0 1px 0 rgba(255,255,255,.25); }
.dl-moves .chip.light { background:#2b5f82; } .dl-moves .chip.heavy { background:#8e3427; } .dl-moves .chip.special { background:#5b4490; } .dl-moves .chip.block { background:#55606f; }
.dl-moves .ctl { margin-top:9px; font-size:13px; color:#b7c0cc; }
.dl-moves .close { position:absolute; right:24px; top:16px; min-height:32px; padding:3px 14px; font-family:var(--display); font-size:16px; letter-spacing:.05em; text-transform:uppercase; }

/* ---------------------------------------------------------------- touch buttons */
.dl-touch { position:absolute; inset:0; pointer-events:none; --tb:74px; --ts:54px; --tg:9px; --st:136px; -webkit-user-select:none; user-select:none; -webkit-touch-callout:none; }
.dl-zone { position:absolute; left:0; bottom:0; width:min(44%, 420px); height:min(62%, 340px); pointer-events:auto; touch-action:none; }
.dl-stick { position:absolute; left:max(20px, env(safe-area-inset-left)); bottom:max(20px, env(safe-area-inset-bottom)); width:var(--st); height:var(--st); border-radius:50%; background:radial-gradient(circle, rgba(8,10,14,.3) 40%, rgba(8,10,14,.6)); border:2px solid rgba(255,255,255,.34); pointer-events:none; }
.dl-knob { position:absolute; left:calc(50% - var(--st) * .2); top:calc(50% - var(--st) * .2); width:calc(var(--st) * .4); height:calc(var(--st) * .4); border-radius:50%; background:radial-gradient(circle at 40% 28%, #fff, #c3cad2 60%, #8b949f); box-shadow:0 3px 9px rgba(0,0,0,.55); }
.dl-arrows, .dl-arrows::before { position:absolute; inset:0; } .dl-arrows::before { content:''; }
.dl-arrows { --a:rgba(255,255,255,.4); background:linear-gradient(var(--al, var(--a)), var(--al, var(--a))) 7px 50% / 5px 20px no-repeat, linear-gradient(var(--ar, var(--a)), var(--ar, var(--a))) calc(100% - 7px) 50% / 5px 20px no-repeat, linear-gradient(var(--au, var(--a)), var(--au, var(--a))) 50% 7px / 20px 5px no-repeat, linear-gradient(var(--ad, var(--a)), var(--ad, var(--a))) 50% calc(100% - 7px) / 20px 5px no-repeat; }
.dl-stick.l { --al:var(--amber); } .dl-stick.r { --ar:var(--amber); } .dl-stick.u { --au:var(--amber); } .dl-stick.d { --ad:var(--amber); }
.dl-tbtns { position:absolute; right:calc(max(16px, env(safe-area-inset-right)) - 8px); bottom:calc(max(16px, env(safe-area-inset-bottom)) - 8px); padding:8px; display:grid; grid-template-columns:var(--ts) var(--tb) var(--tb); grid-template-rows:var(--tb) var(--tb); gap:var(--tg); align-items:center; pointer-events:auto; touch-action:none; }
.dl-tbtn { width:var(--tb); height:var(--tb); display:grid; place-items:center; border-radius:50%; border:1px solid #050608; background:radial-gradient(circle at 45% 25%, rgba(96,106,120,.8), rgba(30,35,43,.78) 75%); box-shadow:inset 0 1px 0 rgba(255,255,255,.45), inset 0 0 0 3px var(--ring, rgba(255,255,255,.28)); color:#fff; font-family:var(--display); font-weight:600; font-size:16px; letter-spacing:.04em; text-transform:uppercase; pointer-events:none; }
.dl-tbtn.light { --ring:#4b9fd0; grid-area:2 / 2; } .dl-tbtn.heavy { --ring:#cf5340; grid-area:2 / 3; } .dl-tbtn.block { --ring:#93a1b4; grid-area:1 / 2; } .dl-tbtn.special { --ring:#8d70cf; grid-area:1 / 3; }
.dl-tbtn.dash, .dl-tbtn.dodge { width:var(--ts); height:var(--ts); font-size:13px; --ring:#c8932c; } .dl-tbtn.dash { grid-area:1 / 1; align-self:end; } .dl-tbtn.dodge { grid-area:2 / 1; align-self:start; margin-top:6px; }
.dl-seam { position:absolute; right:calc(8px + var(--tb) + var(--tg) / 2); transform:translate(50%, 50%); padding:1px 6px 2px; border-radius:9px; border:1px solid #050608; background:#8b6a17; color:#fff; font-family:var(--display); font-weight:700; font-size:12.5px; line-height:15px; letter-spacing:.03em; text-transform:uppercase; pointer-events:none; }
.dl-seam.lh { bottom:4px; transform:translate(50%, 0); } .dl-seam.bs { top:4px; transform:translate(50%, 0); background:#5b4490; }
.dl-stick, .dl-tbtns { transition:opacity .16s; } .dl-stick.thin, .dl-tbtns.thin { opacity:.42; }
.touch-ui .dl-demo { pointer-events:none; }
/* Upright: the Moves button and the counter go above the thumbs. */
/* A side-on fight needs a wide picture: a hint that goes away by itself, for a phone held upright. */
.dl-rotate { display:none; }
@media (max-width: 700px) and (orientation: portrait) {
  .dl-rotate { display:flex; position:absolute; left:50%; top:34%; transform:translateX(-50%); align-items:center; gap:12px; padding:10px 16px; white-space:nowrap; background:rgba(8,10,22,.88); border:1px solid rgba(255,255,255,.28); border-radius:6px; color:#fff; font-family:var(--display); font-weight:600; font-size:15px; letter-spacing:.05em; text-transform:uppercase; pointer-events:none; z-index:6; animation:dlRotateGo 8s ease forwards; }
  .dl-rotate i { display:block; width:18px; height:30px; border:2px solid #fff; border-radius:4px; animation:dlRotateTurn 1.8s ease-in-out infinite; }
}
@keyframes dlRotateGo { 0%, 82% { opacity:1; } 100% { opacity:0; } }
@keyframes dlRotateTurn { 0%, 25% { transform:rotate(0deg); } 60%, 100% { transform:rotate(90deg); } }
@media (max-width: 700px) and (orientation: portrait) { .touch-ui .dl-btns { left:auto; right:14px; bottom:176px; transform:none; } .touch-ui .fps-chip { left:14px; bottom:180px; transform:none; } .touch-ui .dl-demo { bottom:216px; } }
.dl-tbtn.on, .dl-seam.on { background:rgba(214,220,228,.92); color:#0c0f14; } .dl-tbtn.on { transform:scale(.95); }

/* ---------------------------------------------------------------- smaller screens */
@media (max-width: 1120px) { .dl-strap small { display:none; } }
@media (max-width: 1000px) { .dl-hud { --el:max(10px, env(safe-area-inset-left)); --er:max(10px, env(safe-area-inset-right)); } .dl-clock { width:78px; } }
@media (max-width: 700px) {
  .dl-hud { --el:max(6px, env(safe-area-inset-left)); --er:max(6px, env(safe-area-inset-right)); }
  .dl-top { top:max(6px, env(safe-area-inset-top)); gap:2px; }
  .dl-con { height:58px; padding:4px; gap:4px; } .dl-face { width:30px; }
  .dl-strap { height:18px; line-height:18px; } .dl-strap b { max-width:none; flex:0 1 auto; min-width:0; padding:0 5px; font-size:15px; letter-spacing:0; border-width:4px !important; } .dl-strap .tag { display:none; }
  .dl-lamps { gap:4px; padding:0 2px 0 5px; } .p2 .dl-lamps { padding:0 5px 0 2px; } .dl-lamps i { width:9px; height:9px; box-shadow:0 0 0 1px #0a0c0f, 0 0 0 2px #7d8693; }
  .dl-bar { height:14px; } .dl-bar .segs { background:repeating-linear-gradient(270deg, transparent 0 5px, #07090c 5px 6px); } .p2 .dl-bar .segs { background:repeating-linear-gradient(90deg, transparent 0 5px, #07090c 5px 6px); }
  .dl-sub { height:12px; gap:4px; } .dl-meter .cap, .dl-meter .rdy span { display:none; } .dl-meter .rdy { font-size:12px; line-height:12px; letter-spacing:.02em; }
  .dl-clock { width:58px; padding:3px; } .dl-clock .win { height:32px; } .dl-led { height:23px; gap:4px; } .dl-clock .rd { height:16px; font-size:12px; line-height:17px; letter-spacing:.03em; }
  .dl-combo { top:92px; } .dl-combo .n { min-width:40px; height:38px; font-size:34px; padding:0 6px 3px; } .dl-combo .d { min-width:78px; } .dl-combo .d span { font-size:15px; line-height:19px; padding:0 8px; } .dl-combo .d i { font-size:14px; line-height:18px; padding:0 8px; } .dl-call u { font-size:16px; line-height:22px; }
  .dl-hint { bottom:auto; top:160px; } .dl-hint .grid { font-size:15px; gap:2px 13px; padding:7px 10px; } .dl-hint .grid b { font-size:14px; }
  .dl-moves { padding:12px 12px; } .dl-moves .cols.two, .dl-moves .secs { grid-template-columns:1fr; } .dl-moves .head { flex-wrap:wrap; padding-right:0; } .dl-moves .style em { display:none; } .dl-moves h2 { font-size:23px; } .dl-moves .close { right:12px; top:12px; }
  .dl-rec { inset:120px 12px 12px; }
}
@media (max-height: 520px) and (min-width: 560px) {
  .dl-top { top:max(6px, env(safe-area-inset-top)); }
  .dl-con { height:54px; padding:4px; gap:5px; } .dl-face { width:44px; }
  .dl-strap { height:17px; line-height:17px; } .dl-strap b { font-size:15px; padding:0 7px; } .dl-strap .tag { font-size:12px; padding:0 6px; }
  .dl-lamps i { width:10px; height:10px; } .dl-bar { height:13px; } .dl-sub { height:12px; } .dl-meter .cap { font-size:12px; line-height:12px; padding:0 5px 0 1px; } .dl-meter .rdy { font-size:12px; line-height:12px; }
  .dl-clock { width:70px; height:54px; padding:4px; } .dl-clock .win { height:31px; } .dl-led { height:23px; gap:5px; } .dl-clock .rd { height:15px; font-size:12px; line-height:16px; }
  .dl-combo { top:84px; } .dl-combo .n { height:40px; min-width:42px; font-size:36px; } .dl-combo .d { min-width:80px; } .dl-combo .d span { font-size:15px; line-height:20px; } .dl-combo .d i { font-size:14px; line-height:19px; } .dl-call u { font-size:16px; line-height:22px; }
  .dl-hint { bottom:auto; top:70px; width:min(620px, 60vw); } .dl-hint .grid { font-size:14px; gap:1px 13px; padding:5px 10px; } .dl-hint .grid b { font-size:13px; }
  .dl-rec { inset:70px 14px 12px; }
}
@media (max-width: 700px), (max-height: 520px) {
  .dl-touch { --tb:64px; --ts:50px; --tg:8px; --st:120px; } .dl-tbtn { font-size:14.5px; }
}
@media (max-width: 380px) { .dl-touch { --tb:60px; --ts:46px; --tg:7px; --st:112px; } .dl-stick { left:12px; } .dl-tbtns { right:2px; } .dl-tbtn.dash, .dl-tbtn.dodge { font-size:12.5px; } }
.motion-reduced .dl-hud *, .motion-reduced .dl-hud *::before, .motion-reduced .dl-hud *::after { animation:none !important; transition:none !important; }
`;
