/**
 * Player styles: a fresh blue-white look to match the scene illustration. Mounted under <style data-plugin="dsh-xiaoman-sing">; class names all start with sl- and never touch DSH's own styles.
 * Dark text uses navy (--ink), the accent color is sky blue (--sky).
 */

export const CSS = `
.sl-root {
  --ink: #1e3466;
  --ink-2: rgba(30, 52, 102, .62);
  --ink-3: rgba(30, 52, 102, .38);
  --sky: #3d8bff;
  --sky-2: #79c6ff;
  --glass: rgba(255, 255, 255, .58);
  --ease: cubic-bezier(.22, 1, .36, 1);
  position: relative; height: 100%; width: 100%; overflow: hidden; overflow: clip; isolation: isolate;
  color: var(--ink); background: #dcebfb;
  font-family: "HarmonyOS Sans SC", "PingFang SC", "Microsoft YaHei UI", "Microsoft YaHei", system-ui, sans-serif;
  -webkit-font-smoothing: antialiased; container-type: inline-size;
}
:where(.sl-root) button { font: inherit; color: inherit; background: none; border: 0; padding: 0; cursor: pointer; }
/* DSH globally uses a superellipse (squircle) for rounded corners; records and buttons must be perfect circles */
.sl-root, .sl-root *, .sl-root *::before, .sl-root *::after { box-sizing: border-box; corner-shape: round; }

/* Library page background: the small blurred version of the same illustration with a white veil on top */
.sl-libbg { position: absolute; inset: -4%; z-index: -1; background: #dcebfb center / cover no-repeat; }
.sl-libbg::after { content: ''; position: absolute; inset: 0; background: linear-gradient(180deg, rgba(246,250,255,.5), rgba(236,244,255,.72)); }

/* The two views are stacked; switching cross-fades them with a slight offset */
.sl-views { position: absolute; inset: 0; }
.sl-pane { position: absolute; inset: 0; transition: transform .8s var(--ease), opacity .6s var(--ease); }
.sl-view-library .sl-pane-now { transform: scale(1.03); opacity: 0; pointer-events: none; }
.sl-view-now .sl-pane-lib { transform: scale(.98); opacity: 0; pointer-events: none; }

/* ── Now playing: scene ── */
.sl-now { position: absolute; inset: 0; overflow: hidden; }
.sl-scene { position: absolute; inset: 0; overflow: hidden; background: #cfe4fa; }
.sl-scene-world { position: absolute; inset: 0; transform-origin: 45% 55%; will-change: transform; }
.sl-scene-img { position: absolute; max-width: none; user-select: none; -webkit-user-drag: none; }

.sl-beam { position: absolute; pointer-events: none; overflow: hidden; mix-blend-mode: screen;
  -webkit-mask-image: radial-gradient(90% 80% at 35% 0%, #000 15%, transparent 72%); mask-image: radial-gradient(90% 80% at 35% 0%, #000 15%, transparent 72%); }
.sl-beam-rays { position: absolute; inset: -60%; opacity: .55; animation: sl-rays 14s ease-in-out infinite alternate;
  background:
    repeating-linear-gradient(90deg, rgba(255,248,225,0) 0 46px, rgba(255,248,225,.32) 64px, rgba(255,248,225,0) 92px, rgba(255,248,225,0) 150px),
    repeating-linear-gradient(90deg, rgba(255,255,245,0) 0 120px, rgba(255,255,245,.22) 150px, rgba(255,255,245,0) 190px, rgba(255,255,245,0) 260px); }
@keyframes sl-rays { 0% { opacity: .38; translate: -18px 0; } 100% { opacity: .62; translate: 18px 0; } }
.sl-sparkles, .sl-fx { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; }
.sl-living { display: block; }

/* Record on the window sill: the record in the art is not covered (the tonearm is still there); a rotating sheen and grooves are overlaid on it, squashed into a perspective ellipse */
.sl-tt { position: absolute; pointer-events: none; }
.sl-tt-disc { position: absolute; inset: 0; border-radius: 50%; opacity: 0; transition: opacity 1.2s var(--ease); mix-blend-mode: screen;
  -webkit-mask-image: radial-gradient(circle, transparent 0 27%, #000 29% 96%, transparent 99%); mask-image: radial-gradient(circle, transparent 0 27%, #000 29% 96%, transparent 99%);
  background:
    conic-gradient(from 0deg, rgba(255,255,255,0) 0deg, rgba(255,255,255,.38) 14deg, rgba(255,255,255,0) 36deg, rgba(255,255,255,0) 180deg, rgba(255,255,255,.26) 196deg, rgba(255,255,255,0) 220deg),
    repeating-radial-gradient(circle, rgba(255,255,255,.07) 0 1px, rgba(0,0,0,0) 1px 3px);
  animation: sl-spin 1.8s linear infinite; animation-play-state: paused; }
.sl-tt-disc.is-playing { opacity: .55; animation-play-state: running; }
.sl-tt-disc img { display: none; }
@keyframes sl-spin { to { transform: rotate(360deg); } }

/* Window glass: lyrics are mirrored on it */
.sl-glass { position: absolute; container-type: size; pointer-events: auto;
  -webkit-mask-image: linear-gradient(180deg, transparent 0, #000 12%, #000 78%, transparent 100%);
          mask-image: linear-gradient(180deg, transparent 0, #000 12%, #000 78%, transparent 100%); }

/* ── Lyrics (shared) ── */
.sl-lyrics { position: absolute; inset: 0; overflow: hidden; }
.sl-lyrics-track { position: absolute; left: 0; right: 0; top: 0; }
.sl-line { padding: .3em .4em; margin-left: -.4em; border-radius: 12px; cursor: pointer; transform-origin: 0 50%;
  font-weight: 800; line-height: 1.3; word-break: break-word;
  transition-property: transform, opacity, filter; transition-duration: .8s, .55s, .55s; transition-timing-function: var(--ease); will-change: transform; }
.sl-word { white-space: pre-wrap; }
.sl-gap { display: flex; gap: .3em; align-items: center; height: 1.6em; }
.sl-gap span { width: .34em; height: .34em; border-radius: 50%; background: currentColor; opacity: .35; }
.sl-gap.is-current span { animation: sl-breathe 2.2s var(--ease) infinite; }
.sl-gap.is-current span:nth-child(1) { opacity: calc(.35 + .65 * clamp(0, var(--p, 0) * 3, 1)); }
.sl-gap.is-current span:nth-child(2) { opacity: calc(.35 + .65 * clamp(0, var(--p, 0) * 3 - 1, 1)); animation-delay: .15s; }
.sl-gap.is-current span:nth-child(3) { opacity: calc(.35 + .65 * clamp(0, var(--p, 0) * 3 - 2, 1)); animation-delay: .3s; }
@keyframes sl-breathe { 0%, 100% { transform: scale(.85); } 50% { transform: scale(1.15); } }
.sl-lyrics-empty { display: grid; place-items: center; }

/* Lyrics on the glass: white text with a faint blue glow, as if mirrored on the glass */
.sl-lyrics.is-glass { color: #fff; }
/* Leave room on both sides for the glow to spread, otherwise the glow gets cut off in a straight line by the box edge */
.sl-lyrics.is-glass .sl-lyrics-track { padding: 0 22px 0 26px; }
.sl-lyrics.is-glass .sl-line { font-size: clamp(18px, 8.4cqw, 48px); font-weight: 750; letter-spacing: .02em;
  text-shadow: 0 1px 2px rgba(18, 56, 120, .5), 0 0 6px rgba(90, 160, 240, .45); }
.sl-lyrics.is-glass .sl-line:hover { background: rgba(255,255,255,.08); }
/* Current line: glow (white core + blue halo), brightened further by --glow on the beat */
.sl-lyrics.is-glass .sl-line.is-current { filter: drop-shadow(0 0 1.5px rgba(255,255,255,.95)) drop-shadow(0 0 5px rgba(150,210,255,.95)) drop-shadow(0 0 11px rgba(70,150,255,.7)); }
.sl-theme-night .sl-lyrics.is-glass .sl-line { text-shadow: 0 1px 2px rgba(0, 10, 30, .6), 0 0 6px rgba(120, 200, 255, .45); }
.sl-theme-night .sl-lyrics.is-glass .sl-line.is-current { filter: drop-shadow(0 0 1.5px rgba(255,255,255,.95)) drop-shadow(0 0 5px rgba(120,220,255,1)) drop-shadow(0 0 12px rgba(60,160,255,.75)); }
.sl-lyrics.is-glass .sl-line.is-current .sl-word { color: transparent; -webkit-background-clip: text; background-clip: text; text-shadow: none;
  background-image: linear-gradient(90deg, #fff 0, #fff var(--p, 0%), rgba(255,255,255,.5) calc(var(--p, 0%) + 6%), rgba(255,255,255,.5) 100%); }
.sl-lyrics.is-glass .sl-gap span { background: #fff; box-shadow: 0 0 10px rgba(46,120,210,.5); }
.sl-nolyrics { text-align: left; max-width: 92%; color: #fff; text-shadow: 0 1px 2px rgba(18,56,120,.3), 0 0 18px rgba(46,120,210,.45); }
.sl-nolyrics-title { font-size: clamp(22px, 9cqw, 50px); font-weight: 800; line-height: 1.15; }
.sl-nolyrics-sub { margin-top: 10px; font-size: clamp(13px, 3.6cqw, 17px); opacity: .9; }

/* ── Playback card ── */
.sl-back { position: absolute; top: 16px; left: 18px; width: 40px; height: 40px; border-radius: 50%; display: grid; place-items: center; z-index: 3;
  background: rgba(255,255,255,.5); color: var(--ink); backdrop-filter: blur(14px); -webkit-backdrop-filter: blur(14px);
  box-shadow: 0 6px 18px -8px rgba(30,70,140,.5), inset 0 0 0 1px rgba(255,255,255,.7);
  transition: opacity .8s var(--ease), background .2s; }
.sl-back:hover { background: rgba(255,255,255,.8); }
.sl-card { position: absolute; bottom: 4.5%; width: clamp(300px, 30cqw, 380px); z-index: 3; padding: 16px 18px 12px; border-radius: 26px;
  background: var(--glass); backdrop-filter: blur(22px) saturate(1.5); -webkit-backdrop-filter: blur(22px) saturate(1.5);
  box-shadow: 0 24px 60px -24px rgba(26, 72, 150, .5), inset 0 0 0 1px rgba(255,255,255,.75);
  transition: opacity .9s var(--ease), transform .9s var(--ease); }
.sl-card-right { right: 3%; }
.sl-card-left { left: 3%; }
.sl-now.is-idle .sl-card { opacity: 0; transform: translateY(12px); pointer-events: none; }
.sl-now.is-idle .sl-back { opacity: 0; pointer-events: none; }
.sl-now.is-idle { cursor: none; }
.sl-card-head { display: flex; align-items: center; gap: 14px; }
.sl-card-meta { min-width: 0; flex: 1; }
.sl-title { font-size: 17px; font-weight: 750; line-height: 1.3; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.sl-artist { margin-top: 2px; font-size: 12.5px; color: var(--ink-2); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.sl-who { color: var(--ink-3); }
.sl-spectrum { display: block; width: 100%; height: 20px; margin-top: 6px; }

.sl-minidisc { position: relative; width: 74px; height: 74px; flex: none; border-radius: 50%;
  box-shadow: 0 10px 22px -10px rgba(10, 30, 70, .6); }
.sl-minidisc-spin { position: absolute; inset: 0; border-radius: 50%; animation: sl-spin 8s linear infinite; animation-play-state: paused;
  background:
    repeating-radial-gradient(circle, rgba(255,255,255,.05) 0 1px, rgba(0,0,0,0) 1px 2.4px),
    radial-gradient(circle, #23232a 0 38%, #101014 39%, #1b1b20 72%, #09090b 100%); }
.sl-minidisc.is-playing .sl-minidisc-spin { animation-play-state: running; }
.sl-minidisc-label { position: absolute; inset: 27%; border-radius: 50%; overflow: hidden; background: #cfe3fb; color: var(--sky);
  display: grid; place-items: center; box-shadow: 0 0 0 2px rgba(0,0,0,.5); }
.sl-minidisc-label img { width: 100%; height: 100%; object-fit: cover; }
.sl-minidisc::after { content: ''; position: absolute; inset: 0; border-radius: 50%; pointer-events: none;
  background: conic-gradient(from 200deg, rgba(255,255,255,0), rgba(255,255,255,.16) 25deg, rgba(255,255,255,0) 60deg, rgba(255,255,255,0) 180deg, rgba(255,255,255,.1) 210deg, rgba(255,255,255,0) 240deg); }

.sl-progress { margin-top: 12px; }
.sl-bar { height: 16px; display: flex; align-items: center; cursor: pointer; touch-action: none; }
.sl-bar-track { position: relative; width: 100%; height: 5px; border-radius: 99px; background: rgba(30,52,102,.13); overflow: hidden; transition: height .2s var(--ease); }
.sl-bar:hover .sl-bar-track, .sl-bar.is-drag .sl-bar-track { height: 8px; }
.sl-bar-fill { position: absolute; inset: 0; transform-origin: 0 50%; transform: scaleX(0); border-radius: 99px;
  background: linear-gradient(90deg, var(--sky), var(--sky-2)); }
.sl-times { display: flex; justify-content: space-between; font-size: 11.5px; color: var(--ink-2); font-variant-numeric: tabular-nums; }

.sl-controls { display: flex; align-items: center; justify-content: space-between; margin-top: 4px; }
.sl-ctl { width: 40px; height: 40px; border-radius: 50%; display: grid; place-items: center; color: var(--ink);
  transition: transform .2s var(--ease), background .2s, color .2s; position: relative; }
.sl-ctl:hover { background: rgba(30,52,102,.07); }
.sl-ctl:active { transform: scale(.92); }
.sl-small { width: 34px; height: 34px; color: var(--ink-3); }
.sl-small.is-on { color: var(--sky); }
.sl-small.is-on::after { content: ''; position: absolute; bottom: 0; left: 50%; width: 4px; height: 4px; margin-left: -2px; border-radius: 50%; background: var(--sky); }
.sl-play { width: 52px; height: 52px; color: #fff; background: linear-gradient(145deg, #4a9bff, #2f63c9);
  box-shadow: 0 10px 22px -8px rgba(40, 100, 210, .7); }
.sl-play:hover { background: linear-gradient(145deg, #5aa7ff, #3770d6); transform: scale(1.04); }
.sl-play svg { width: 24px; height: 24px; }
.sl-volume { display: flex; align-items: center; gap: 6px; color: var(--ink-3); }
.sl-volume input { -webkit-appearance: none; appearance: none; width: 52px; height: 4px; border-radius: 99px; outline: none; cursor: pointer;
  background: linear-gradient(90deg, var(--sky) var(--v), rgba(30,52,102,.15) var(--v)); }
.sl-volume input::-webkit-slider-thumb { -webkit-appearance: none; width: 12px; height: 12px; border-radius: 50%; background: #fff; box-shadow: 0 1px 4px rgba(20,50,110,.45); }
.sl-error { margin-top: 8px; font-size: 12.5px; color: #b4233a; background: rgba(255,220,225,.7); padding: 6px 10px; border-radius: 10px; }

/* Playlist drawer */
.sl-drawer { position: absolute; top: 16px; bottom: 16px; width: min(360px, calc(100% - 32px)); z-index: 4; display: flex; flex-direction: column;
  border-radius: 26px; padding: 14px 10px 10px 14px; background: rgba(255,255,255,.66); backdrop-filter: blur(24px) saturate(1.5); -webkit-backdrop-filter: blur(24px) saturate(1.5);
  box-shadow: 0 30px 70px -30px rgba(26,72,150,.6), inset 0 0 0 1px rgba(255,255,255,.8);
  transition: transform .6s var(--ease), opacity .45s var(--ease); opacity: 0; pointer-events: none; }
.sl-drawer-right { right: 16px; transform: translateX(30px); }
.sl-drawer-left { left: 16px; transform: translateX(-30px); }
.sl-drawer.is-open { opacity: 1; transform: none; pointer-events: auto; }
.sl-now.is-list .sl-card { opacity: 0; pointer-events: none; transform: translateY(12px); }
.sl-drawer-head { display: flex; align-items: center; justify-content: space-between; padding: 0 2px 8px 4px; }
.sl-drawer-title { font-size: 16px; font-weight: 800; }
.sl-drawer .sl-drawer-search { width: auto; margin: 0 4px 8px 0; height: 36px; }
.sl-drawer-list { flex: 1; overflow-y: auto; padding-right: 4px; scrollbar-width: thin; scrollbar-color: rgba(30,52,102,.25) transparent; }
.sl-row { display: flex; align-items: center; gap: 10px; width: 100%; padding: 6px; border-radius: 14px; text-align: left; transition: background .2s; }
.sl-row:hover { background: rgba(255,255,255,.7); }
.sl-row.is-current { background: rgba(61,139,255,.14); }
.sl-row-cover { width: 56px; height: 35px; border-radius: 8px; object-fit: cover; flex: none; background: rgba(30,52,102,.08); }
.sl-row-text { flex: 1; min-width: 0; display: flex; flex-direction: column; }
.sl-row-title { font-size: 13.5px; font-weight: 650; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.sl-row.is-current .sl-row-title { color: #2f6fe0; }
.sl-row-sub { font-size: 11.5px; color: var(--ink-2); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.sl-row-eq { color: var(--sky); flex: none; padding-right: 4px; }

/* Learn: the pill in the top-right, learn list, toast strip, Bilibili search results, confirm dialog */
.sl-overlay { position: absolute; top: 16px; right: 18px; z-index: 6; display: flex; justify-content: flex-end; pointer-events: none; }
.sl-overlay > * { pointer-events: auto; }
/* Playing page: the playlist drawer and control card are on the right; the learn pill moves to the top-left next to the back button */
.sl-root.sl-view-now .sl-overlay { right: auto; left: 66px; justify-content: flex-start; }
.sl-root.sl-view-now .sl-learnlist { right: auto; left: 0; }
.sl-root:has(.sl-view-now) .sl-overlay, .sl-root.sl-view-now:has(.sl-now.is-idle) .sl-overlay { transition: opacity .8s; }
.sl-root.sl-view-now:has(.sl-now.is-idle) .sl-overlay { opacity: 0; pointer-events: none; }
.sl-pill-wrap { position: relative; }
.sl-pill { display: flex; align-items: center; gap: 8px; height: 38px; padding: 0 14px 0 8px; border-radius: 99px; font-size: 13px; font-weight: 600; color: var(--ink);
  background: rgba(255,255,255,.72); backdrop-filter: blur(18px) saturate(1.4); -webkit-backdrop-filter: blur(18px) saturate(1.4);
  box-shadow: 0 10px 26px -14px rgba(26,72,150,.6), inset 0 0 0 1px rgba(255,255,255,.85); max-width: min(460px, 70vw); }
.sl-pill-quiet { width: 38px; padding: 0; justify-content: center; color: var(--ink-2); }
.sl-pill-fish { width: 26px; height: 26px; border-radius: 50%; display: grid; place-items: center; color: #fff; background: linear-gradient(145deg, #6cc0ff, #3a72de); flex: none; }
.sl-pill.is-busy .sl-pill-fish { animation: sl-swim 1.6s ease-in-out infinite; }
@keyframes sl-swim { 0%, 100% { transform: translateY(0) rotate(-6deg); } 50% { transform: translateY(-2px) rotate(6deg); } }
.sl-pill-text { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; min-width: 0; }
.sl-pill-bar { width: 64px; height: 5px; border-radius: 99px; background: rgba(30,52,102,.12); overflow: hidden; flex: none; }
.sl-pill-bar i, .sl-job-bar i { display: block; height: 100%; border-radius: 99px; background: linear-gradient(90deg, var(--sky), var(--sky-2)); transition: width .8s var(--ease); }
.sl-pill-pct { font-variant-numeric: tabular-nums; color: var(--ink-2); flex: none; }
.sl-pill-more { font-size: 12px; color: var(--sky); flex: none; }
.sl-learnlist { position: absolute; right: 0; top: 46px; width: 340px; max-height: 60vh; overflow-y: auto; padding: 10px; border-radius: 22px;
  background: rgba(255,255,255,.82); backdrop-filter: blur(22px) saturate(1.4); -webkit-backdrop-filter: blur(22px) saturate(1.4);
  box-shadow: 0 24px 60px -24px rgba(26,72,150,.6), inset 0 0 0 1px rgba(255,255,255,.9); }
.sl-learnlist-head { display: flex; align-items: center; justify-content: space-between; font-weight: 800; padding: 2px 4px 6px 6px; }
.sl-learnlist-empty { padding: 16px; text-align: center; color: var(--ink-2); font-size: 13px; }
.sl-job { display: flex; align-items: center; gap: 10px; padding: 7px; border-radius: 14px; }
.sl-job.is-running { background: rgba(61,139,255,.1); }
.sl-job-cover { width: 52px; height: 33px; border-radius: 8px; object-fit: cover; flex: none; background: rgba(30,52,102,.08); }
.sl-job-text { flex: 1; min-width: 0; }
.sl-job-title { font-size: 13.5px; font-weight: 650; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.sl-job-sub { font-size: 11.5px; color: var(--ink-2); margin-top: 1px; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.sl-job.is-failed .sl-job-sub { color: #b4233a; }
.sl-job-bar { height: 4px; margin-top: 5px; border-radius: 99px; background: rgba(30,52,102,.12); overflow: hidden; }
.sl-toast { position: absolute; left: 50%; bottom: 96px; transform: translateX(-50%); z-index: 7; display: flex; align-items: center; gap: 10px;
  padding: 10px 12px 10px 16px; border-radius: 99px; font-size: 14px; font-weight: 600; color: #fff; max-width: min(620px, calc(100% - 32px));
  background: linear-gradient(145deg, rgba(74,155,255,.95), rgba(47,99,201,.95)); box-shadow: 0 18px 40px -16px rgba(30,80,180,.8);
  animation: sl-toast-in .5s var(--ease); }
.sl-toast span { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.sl-toast-btn { flex: none; padding: 5px 12px; border-radius: 99px; background: rgba(255,255,255,.9) !important; color: #2f63c9 !important; font-size: 13px; font-weight: 700; }
@keyframes sl-toast-in { from { opacity: 0; transform: translate(-50%, 10px); } to { opacity: 1; transform: translate(-50%, 0); } }
.sl-local { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; margin: 4px 0 16px; padding: 10px 12px; border-radius: 18px; background: var(--glass); box-shadow: inset 0 0 0 1px rgba(60,120,220,.14); }
.sl-local input { height: 34px; border: 0; border-radius: 10px; padding: 0 12px; font: inherit; font-size: 13px; color: var(--ink); background: rgba(255,255,255,.7); outline: none; }
.sl-local input:first-child { flex: 1 1 360px; min-width: 260px; }
.sl-local input + input { flex: 0 1 210px; }
.sl-local-hint { flex-basis: 100%; font-size: 12px; color: var(--ink-3); }
.sl-theme-night .sl-local { background: rgba(255,255,255,.06); box-shadow: inset 0 0 0 1px rgba(255,255,255,.1); }
.sl-theme-night .sl-local input { background: rgba(255,255,255,.12); color: #e8f2ff; }
.sl-bili-bar { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; margin: 4px 0 16px; padding: 12px 12px 12px 18px;
  border-radius: 20px; background: rgba(255,255,255,.6); box-shadow: inset 0 0 0 1px rgba(255,255,255,.8); font-size: 14px; color: var(--ink-2); }
.sl-bili { margin: 0 0 26px; padding: 16px 18px 20px; border-radius: 24px; background: rgba(255,255,255,.5); box-shadow: inset 0 0 0 1px rgba(255,255,255,.8); }
.sl-bili-head { display: flex; align-items: center; justify-content: space-between; margin-bottom: 10px; }
.sl-bili-warn { font-size: 13px; color: #9a5b00; background: rgba(255,226,170,.6); padding: 8px 12px; border-radius: 12px; margin-bottom: 10px; }
.sl-hit .sl-card-title { white-space: normal; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; line-height: 1.35; height: 2.7em; }
.sl-hit-btn { margin-top: 8px; height: 34px; padding: 0 14px; font-size: 13px; }
.sl-btn[disabled] { opacity: .55; cursor: default; transform: none; }
.sl-modal { position: absolute; inset: 0; z-index: 8; display: grid; place-items: center; background: rgba(20,40,80,.25); backdrop-filter: blur(4px); }
.sl-modal-card { width: min(420px, calc(100% - 32px)); padding: 18px; border-radius: 26px; background: rgba(255,255,255,.92); box-shadow: 0 30px 80px -30px rgba(20,60,140,.7); }
.sl-modal-cover { width: 100%; aspect-ratio: 16 / 9; object-fit: cover; border-radius: 16px; }
.sl-modal-title { margin-top: 12px; font-size: 18px; font-weight: 800; }
.sl-modal-sub { margin-top: 2px; font-size: 12.5px; color: var(--ink-2); }
.sl-field { display: flex; align-items: center; gap: 10px; margin-top: 10px; font-size: 13px; color: var(--ink-2); }
.sl-field span { width: 32px; flex: none; }
.sl-field input { flex: 1; height: 38px; padding: 0 12px; border-radius: 12px; border: 0; outline: none; font: inherit; font-size: 14px; color: var(--ink);
  background: rgba(30,52,102,.06); box-shadow: inset 0 0 0 1px rgba(30,52,102,.08); }
.sl-field input:focus { box-shadow: inset 0 0 0 1.5px var(--sky); }
.sl-modal-actions { display: flex; justify-content: flex-end; gap: 10px; margin-top: 16px; flex-wrap: wrap; }

/* ── Rainy night theme: dark glass, light text ── */
.sl-root.sl-theme-night { --ink: #e9f1ff; --ink-2: rgba(222,234,255,.66); --ink-3: rgba(222,234,255,.4); --sky: #7cc4ff; --sky-2: #a8e0ff;
  --glass: rgba(18, 26, 56, .55); background: #0b1226; }
.sl-theme-night .sl-libbg { background-color: #0b1226; }
.sl-theme-night .sl-libbg::after { background: linear-gradient(180deg, rgba(8,12,30,.55), rgba(8,12,30,.78)); }
.sl-theme-night .sl-lib-head { background: linear-gradient(180deg, rgba(10,16,38,.8), rgba(10,16,38,.3)); }
.sl-theme-night .sl-hero::before { background: linear-gradient(90deg, rgba(10,16,38,0) 30%, rgba(10,16,38,.55) 52%, rgba(10,16,38,.88) 72%); }
.sl-theme-night .sl-hero { box-shadow: 0 30px 60px -34px rgba(0,0,0,.8), inset 0 0 0 1px rgba(160,200,255,.18); }
.sl-theme-night .sl-hero-kicker, .sl-theme-night .sl-btn, .sl-theme-night .sl-search, .sl-theme-night .sl-seg, .sl-theme-night .sl-card-tag {
  background: rgba(30, 42, 84, .7); color: var(--ink); box-shadow: inset 0 0 0 1px rgba(160,200,255,.18); }
.sl-theme-night .sl-btn-primary { background: linear-gradient(145deg, #4a9bff, #2f63c9); color: #fff; }
.sl-theme-night .sl-seg button.is-on { background: #e9f1ff; color: #10162a; }
.sl-theme-night .sl-card-cover { box-shadow: 0 16px 30px -18px rgba(0,0,0,.8), 0 0 0 1px rgba(160,200,255,.14); }
.sl-theme-night .sl-card, .sl-theme-night .sl-drawer, .sl-theme-night .sl-mini, .sl-theme-night .sl-pill, .sl-theme-night .sl-learnlist,
.sl-theme-night .sl-back, .sl-theme-night .sl-bili, .sl-theme-night .sl-bili-bar, .sl-theme-night .sl-modal-card {
  background: rgba(16, 24, 54, .62); box-shadow: 0 24px 60px -24px rgba(0,0,0,.75), inset 0 0 0 1px rgba(160,200,255,.16); color: var(--ink); }
.sl-theme-night .sl-ctl:hover, .sl-theme-night .sl-row:hover { background: rgba(160,200,255,.1); }
.sl-theme-night .sl-row.is-current { background: rgba(124,196,255,.16); }
.sl-theme-night .sl-row.is-current .sl-row-title { color: #9fd6ff; }
.sl-theme-night .sl-bar-track, .sl-theme-night .sl-pill-bar, .sl-theme-night .sl-job-bar { background: rgba(200,220,255,.16); }
.sl-theme-night .sl-field input { background: rgba(160,200,255,.08); color: var(--ink); }
.sl-theme-night .sl-minidisc-label { background: #1a2550; }

/* Learn settings */
.sl-studio-wrap { z-index: 30; }
.sl-studio { width: min(620px, calc(100% - 32px)); max-height: calc(100% - 48px); overflow-y: auto; padding: 20px; border-radius: 26px;
  background: rgba(246,250,255,.94); box-shadow: 0 30px 80px -30px rgba(20,60,140,.7); scrollbar-width: thin; }
.sl-theme-night .sl-studio { background: rgba(16,24,54,.95); }
.sl-studio-head { display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; margin-bottom: 12px; }
.sl-studio-title { font-size: 20px; font-weight: 800; }
.sl-train-head{display:flex;align-items:center;justify-content:space-between;cursor:pointer}.sl-studio-ver{font-size:11px;opacity:.45;font-weight:400;margin-left:6px}
.sl-studio-sub { font-size: 13px; color: var(--ink-2); margin-top: 4px; line-height: 1.5; }
.sl-warn { margin: 0 0 12px; padding: 9px 12px; border-radius: 8px; font-size: 12.5px; line-height: 1.55; background: rgba(226,84,84,.12); color: #c94a4a; border: 1px solid rgba(226,84,84,.25); }
.sl-warn.is-soft { background: rgba(230,168,60,.11); color: #a8741a; border-color: rgba(230,168,60,.28); }
.sl-studio-card { padding: 14px 16px; border-radius: 18px; background: rgba(255,255,255,.7); box-shadow: inset 0 0 0 1px rgba(30,52,102,.08); margin-top: 12px; }
.sl-theme-night .sl-studio-card { background: rgba(30,42,84,.55); box-shadow: inset 0 0 0 1px rgba(160,200,255,.14); }
.sl-studio-h { font-weight: 800; font-size: 15px; margin-bottom: 8px; }
.sl-need { display: flex; align-items: center; gap: 8px; font-size: 14px; padding: 3px 0; }
.sl-need em { margin-left: auto; font-style: normal; color: var(--ink-2); font-size: 12.5px; }
.sl-dot { width: 8px; height: 8px; border-radius: 50%; background: var(--sky); flex: none; }
.sl-dot.is-voice { background: #f0a040; }
.sl-big { width: 100%; justify-content: center; height: 48px; font-size: 15px; margin-top: 12px; }
.sl-studio-err { margin-top: 8px; font-size: 12.5px; color: #b4233a; }
.sl-studio-hint { margin-top: 10px; font-size: 12.5px; color: #9a5b00; background: rgba(255,226,170,.5); padding: 8px 10px; border-radius: 10px; }
.sl-steps { margin-top: 12px; display: grid; gap: 6px; }
.sl-step { position: relative; display: flex; align-items: center; gap: 8px; flex-wrap: wrap; font-size: 13px; color: var(--ink-2); }
.sl-step-dot { width: 10px; height: 10px; border-radius: 50%; background: rgba(30,52,102,.18); flex: none; }
.sl-step.is-done { color: var(--ink); } .sl-step.is-done .sl-step-dot { background: #3cb371; }
.sl-step.is-running { color: var(--ink); } .sl-step.is-running .sl-step-dot { background: var(--sky); animation: sl-breathe 1.2s ease-in-out infinite; }
.sl-step.is-failed { color: #b4233a; } .sl-step.is-failed .sl-step-dot { background: #e0485e; }
.sl-step-detail { color: var(--ink-3); font-size: 12px; }
.sl-step .sl-job-bar { flex-basis: 100%; margin-left: 18px; }
.sl-voices { display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 10px; }
.sl-voice { display: inline-flex; align-items: center; gap: 6px; padding: 7px 12px; border-radius: 99px; font-size: 13px; background: rgba(30,52,102,.06); }
.sl-voice.is-on { background: linear-gradient(145deg, #4a9bff, #2f63c9); color: #fff; }
.sl-voice em { font-style: normal; opacity: .7; }
.sl-drop { display: block; position: relative; padding: 18px; border-radius: 14px; text-align: center; font-size: 13px; color: var(--ink-2); cursor: pointer;
  border: 1.5px dashed rgba(61,139,255,.45); background: rgba(61,139,255,.05); }
.sl-drop input { position: absolute; inset: 0; opacity: 0; cursor: pointer; }
.sl-adv-toggle { margin-top: 14px; font-size: 13px; color: var(--sky); }
.sl-recipes { display: inline-flex; margin-bottom: 4px; }
.sl-chain { display: grid; gap: 8px; margin-top: 10px; }
.sl-link { display: grid; grid-template-columns: 22px 120px 1fr auto; gap: 4px 10px; align-items: center; font-size: 13.5px; }
.sl-link-n { width: 22px; height: 22px; border-radius: 50%; display: grid; place-items: center; font-size: 11.5px; background: rgba(61,139,255,.14); color: var(--sky); font-weight: 700; }
.sl-link-name { font-weight: 650; }
.sl-patch { font-style: normal; font-size: 11px; margin-left: 6px; padding: 1px 6px; border-radius: 99px; background: rgba(240,160,64,.18); color: #b26a00; }
.sl-link-ctl select { width: 100%; height: 32px; border-radius: 10px; border: 0; padding: 0 8px; font: inherit; font-size: 13px; color: var(--ink); background: rgba(30,52,102,.06); }
.sl-link-fixed { color: var(--ink-3); }
.sl-link-why { grid-column: 2 / 5; font-size: 12px; color: var(--ink-3); margin-top: -2px; }
.sl-link-ops { display: flex; gap: 4px; }
.sl-link-ops button { width: 26px; height: 26px; padding: 0; font-size: 12px; }
.sl-chain-add { display: flex; gap: 8px; margin-top: 12px; }
.sl-chain-add select { flex: 1; height: 32px; border-radius: 10px; border: 0; padding: 0 8px; font: inherit; font-size: 13px; color: var(--ink); background: rgba(30,52,102,.06); }
.sl-switch { position: relative; display: inline-block; width: 40px; height: 22px; }
.sl-switch input { opacity: 0; width: 0; height: 0; }
.sl-switch i { position: absolute; inset: 0; border-radius: 99px; background: rgba(30,52,102,.2); transition: background .2s; }
.sl-switch i::after { content: ''; position: absolute; left: 3px; top: 3px; width: 16px; height: 16px; border-radius: 50%; background: #fff; transition: transform .2s var(--ease); }
.sl-switch input:checked + i { background: var(--sky); }
.sl-switch input:checked + i::after { transform: translateX(18px); }
.sl-shelf-row { display: flex; align-items: center; gap: 10px; padding: 8px 0; border-top: 1px solid rgba(30,52,102,.06); }
.sl-shelf-text { flex: 1; min-width: 0; }
.sl-shelf-name { font-weight: 650; font-size: 13.5px; }
.sl-shelf-name em { font-style: normal; font-weight: 400; color: var(--ink-3); font-size: 12px; }
.sl-shelf-note { font-size: 12px; color: var(--ink-2); }
.sl-shelf-ok { font-size: 12.5px; color: #3cb371; flex: none; }
.sl-import { display: flex; gap: 8px; margin-top: 10px; }
.sl-import input { flex: 1; height: 36px; border-radius: 10px; border: 0; padding: 0 10px; font: inherit; font-size: 13px; color: var(--ink); background: rgba(30,52,102,.06); }
.sl-path-row { display: flex; align-items: center; gap: 10px; margin-top: 8px; }
.sl-path-row > span { flex: 0 0 92px; font-size: 12.5px; color: var(--ink-2); }
.sl-path-row input { flex: 1; height: 34px; border-radius: 10px; border: 0; padding: 0 10px; font: inherit; font-size: 12.5px; color: var(--ink); background: rgba(30,52,102,.06); }
.sl-studio-btn { position: relative; height: 36px; padding: 0 14px; min-width: 108px; font-size: 13.5px; border-radius: 12px; }
.sl-badge { position: absolute; top: 4px; right: 6px; width: 8px; height: 8px; border-radius: 50%; background: #f0a040; }

/* The two search pages: songs she can sing / songs on Bilibili */
.sl-tabs { display: flex; gap: 6px; margin: 2px 0 16px; }
.sl-tabs button { height: 36px; padding: 0 16px; border-radius: 99px; font-size: 14px; font-weight: 650; color: var(--ink-2);
  background: rgba(255,255,255,.5); box-shadow: inset 0 0 0 1px rgba(30,52,102,.08); }
.sl-tabs button.is-on { background: var(--ink); color: #fff; box-shadow: none; }
.sl-theme-night .sl-tabs button { background: rgba(30,42,84,.6); }
.sl-theme-night .sl-tabs button.is-on { background: #e9f1ff; color: #10162a; }
.sl-tabs em { font-style: normal; opacity: .6; margin-left: 4px; font-weight: 500; }

/* ── Library ── */
.sl-library { position: absolute; inset: 0; }
.sl-lib-scroll { position: absolute; inset: 0; overflow-y: auto; overflow-x: hidden; padding: 0 clamp(18px, 3.2cqw, 48px);
  scrollbar-width: thin; scrollbar-color: rgba(30,52,102,.25) transparent; }
.sl-lib-head { position: static; display: flex; align-items: center; justify-content: space-between; gap: 16px; flex-wrap: wrap;
  padding: 14px clamp(18px, 3.2cqw, 48px) 14px; margin: 0 calc(-1 * clamp(18px, 3.2cqw, 48px));
  background: linear-gradient(180deg, rgba(240,247,255,.78), rgba(240,247,255,.35)); backdrop-filter: blur(16px) saturate(1.3); -webkit-backdrop-filter: blur(16px) saturate(1.3);
  -webkit-mask-image: linear-gradient(180deg, #000 78%, transparent); mask-image: linear-gradient(180deg, #000 78%, transparent); }
.sl-hero { position: relative; margin: 22px 0 6px; height: clamp(220px, 34cqw, 360px); border-radius: 28px; overflow: hidden;
  background: #cfe4fa 26% 24% / cover no-repeat; box-shadow: 0 30px 60px -34px rgba(20,60,140,.7), inset 0 0 0 1px rgba(255,255,255,.7); }
.sl-hero::before { content: ''; position: absolute; inset: 0;
  background: linear-gradient(90deg, rgba(240,247,255,0) 30%, rgba(240,247,255,.55) 52%, rgba(240,247,255,.88) 72%); }
.sl-hero-text { position: absolute; right: clamp(20px, 5cqw, 64px); top: 50%; transform: translateY(-50%); text-align: left; max-width: 46%; }
.sl-hero-kicker { display: inline-flex; align-items: center; gap: 6px; font-size: 13px; font-weight: 650; color: var(--sky);
  background: rgba(255,255,255,.75); padding: 4px 10px; border-radius: 99px; }
.sl-hero-title { margin-top: 12px; font-size: clamp(22px, 3cqw, 38px); font-weight: 800; letter-spacing: .02em; line-height: 1.2; }
.sl-hero-sub { margin-top: 6px; font-size: 14px; color: var(--ink-2); }
.sl-hero-actions { margin-top: 18px; display: flex; gap: 10px; flex-wrap: wrap; }
.sl-btn { display: inline-flex; align-items: center; gap: 8px; height: 42px; padding: 0 18px; border-radius: 99px; font-size: 14px; font-weight: 650;
  background: rgba(255,255,255,.8); color: var(--ink); box-shadow: 0 8px 20px -12px rgba(30,70,140,.6), inset 0 0 0 1px rgba(30,52,102,.08);
  transition: transform .25s var(--ease), box-shadow .25s; }
.sl-btn:hover { transform: translateY(-1px); }
.sl-btn-primary { background: linear-gradient(145deg, #4a9bff, #2f63c9); color: #fff; box-shadow: 0 12px 24px -10px rgba(40,100,210,.75); }
.sl-lib-title { font-size: 19px; font-weight: 800; }
.sl-brand { display: flex; align-items: center; gap: 12px; }
.sl-brand-mark { width: 46px; height: 46px; border-radius: 15px; display: grid; place-items: center; color: #fff;
  background: linear-gradient(145deg, #6cc0ff, #3a72de); box-shadow: 0 10px 22px -10px rgba(40,100,210,.8); }
.sl-brand-name { font-size: 22px; font-weight: 800; letter-spacing: .02em; }
.sl-brand-sub { font-size: 13px; color: var(--ink-2); margin-top: 2px; }
.sl-lib-tools { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.sl-lib-tools button { position: relative; z-index: 1; }
.sl-lib-tools button, .sl-lib-tools label, .sl-lib-tools input { pointer-events: auto; }
.sl-search { display: flex; align-items: center; gap: 8px; height: 38px; padding: 0 14px; border-radius: 99px; width: 240px;
  background: rgba(255,255,255,.7); box-shadow: inset 0 0 0 1px rgba(30,52,102,.1), 0 6px 16px -10px rgba(30,70,140,.4); color: var(--ink-3); transition: box-shadow .2s; }
.sl-search:focus-within { box-shadow: inset 0 0 0 1.5px var(--sky), 0 6px 16px -10px rgba(30,70,140,.4); }
.sl-search input { flex: 1; min-width: 0; background: none; border: 0; outline: none; color: var(--ink); font: inherit; font-size: 14px; }
.sl-search input::placeholder { color: var(--ink-3); }
.sl-seg { display: flex; padding: 3px; border-radius: 99px; background: rgba(255,255,255,.55); box-shadow: inset 0 0 0 1px rgba(30,52,102,.08); }
.sl-seg button { padding: 6px 14px; border-radius: 99px; font-size: 13px; color: var(--ink-2); transition: background .2s, color .2s; }
.sl-seg button.is-on { background: var(--ink); color: #fff; font-weight: 600; }

.sl-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(180px, 1fr)); gap: 26px 20px; padding-top: 6px; }
.sl-card-item { text-align: left; display: block; min-width: 0; border-radius: 16px; transition: transform .35s var(--ease); }
.sl-card-item:hover { transform: translateY(-4px); }
.sl-card-cover { position: relative; aspect-ratio: 16 / 10; border-radius: 15px; overflow: hidden; background: rgba(255,255,255,.6);
  box-shadow: 0 16px 30px -18px rgba(20,60,130,.6), 0 0 0 1px rgba(255,255,255,.8); }
.sl-card-cover img { width: 100%; height: 100%; object-fit: cover; display: block; transition: transform .6s var(--ease); }
.sl-card-item:hover .sl-card-cover img { transform: scale(1.05); }
.sl-card-blank { width: 100%; height: 100%; display: grid; place-items: center; color: var(--sky);
  background: linear-gradient(135deg, #e6f1ff, #cfe2fb); }
.sl-card-play { position: absolute; right: 10px; bottom: 10px; width: 40px; height: 40px; border-radius: 50%; display: grid; place-items: center;
  background: linear-gradient(145deg, #4a9bff, #2f63c9); color: #fff; box-shadow: 0 8px 20px -6px rgba(30,80,180,.7);
  opacity: 0; transform: translateY(6px) scale(.9); transition: opacity .25s, transform .35s var(--ease); }
.sl-card-item:hover .sl-card-play, .sl-card-item.is-active .sl-card-play { opacity: 1; transform: none; }
.sl-card-tag { position: absolute; left: 8px; top: 8px; font-size: 11px; padding: 2px 8px; border-radius: 99px; background: rgba(255,255,255,.78); color: var(--ink-2); }
.sl-local-modes { display:flex; gap:6px; margin:0 0 8px; }
.sl-local-modes button { padding:4px 12px; border-radius:10px; border:1px solid rgba(130,165,220,.34); background:transparent; color:inherit; font-size:13px; cursor:pointer; }
.sl-local-modes button.is-on { background:#3d6fd8; border-color:#3d6fd8; color:#fff; }
.sl-card-orig { display:inline-block; margin-left:6px; padding:0 6px; border-radius:8px; font-size:11px; line-height:18px; color:#7a8aa8; background:rgba(120,150,200,.14); vertical-align:middle; }
.sl-card-del { position: absolute; right: 6px; top: 6px; width: 22px; height: 22px; border-radius: 50%; display: grid; place-items: center; font-size: 15px; line-height: 1; background: rgba(0,0,0,.45); color: #fff; cursor: pointer; opacity: 0; transition: opacity .15s; }
.sl-card-item:hover .sl-card-del { opacity: 1; }
.sl-card-del:hover { background: rgba(200,60,60,.85); }
.sl-local-browse { flex: 0 0 auto; }
.sl-browse { flex-basis: 100%; margin-top: 4px; border-radius: 12px; background: rgba(255,255,255,.55); box-shadow: inset 0 0 0 1px rgba(60,120,220,.14); padding: 8px 10px; max-height: 260px; overflow: auto; }
.sl-browse-head { display: flex; align-items: center; gap: 8px; margin-bottom: 6px; font-size: 12px; color: var(--ink-2); }
.sl-browse-dir { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.sl-browse-head button {
  font-size: 12px; color: var(--ink); padding: 4px 12px; border-radius: 10px; cursor: pointer; font-weight: 600;
  border: 1px solid rgba(60,120,220,.4); background: rgba(60,120,220,.12);
  position: relative; z-index: 2; min-width: 64px; min-height: 30px; pointer-events: auto;
}
.sl-browse-list { display: flex; flex-direction: column; gap: 1px; }
.sl-browse-item { text-align: left; font-size: 13px; padding: 4px 8px; border-radius: 8px; color: var(--ink); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.sl-browse-item:hover { background: rgba(60,120,220,.12); }
.sl-browse-empty { font-size: 12px; color: var(--ink-3); padding: 4px 8px; }
.sl-browse-head button:hover { background: rgba(60,120,220,.22); }
.sl-browse-head button:active { transform: translateY(1px); }
.sl-theme-night .sl-browse-head button { border-color: rgba(140,190,255,.45); background: rgba(140,190,255,.14); color: #dbeaff; }
.sl-theme-night .sl-browse-head button:hover { background: rgba(140,190,255,.26); }
.sl-browse-jump { flex: 0 1 240px; height: 26px; border-radius: 8px; border: 0; padding: 0 8px; font: inherit; font-size: 12px; color: var(--ink); background: rgba(255,255,255,.7); outline: none; }
.sl-theme-night .sl-browse-jump { background: rgba(255,255,255,.12); color: #e8f2ff; }
.sl-theme-night .sl-browse { background: rgba(255,255,255,.06); }
.sl-card-item.is-active .sl-card-cover { box-shadow: 0 0 0 2.5px var(--sky), 0 16px 30px -18px rgba(20,60,130,.6); }
.sl-card-title { margin-top: 10px; font-size: 14.5px; font-weight: 650; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.sl-card-sub { margin-top: 3px; font-size: 12.5px; color: var(--ink-2); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.sl-eq { display: flex; align-items: flex-end; gap: 2px; height: 14px; }
.sl-eq i { width: 3px; border-radius: 2px; background: currentColor; animation: sl-eq 1s ease-in-out infinite; }
.sl-eq i:nth-child(2) { animation-delay: -.35s; }
.sl-eq i:nth-child(3) { animation-delay: -.7s; }
@keyframes sl-eq { 0%, 100% { height: 30%; } 50% { height: 100%; } }
.sl-empty { padding: 60px 0; text-align: center; color: var(--ink-2); }
.sl-lib-pad { height: 120px; }

.sl-mini { position: absolute; bottom: 18px; left: 50%; transform: translateX(-50%); z-index: 3; width: min(560px, calc(100% - 32px));
  display: flex; flex-direction: column; align-items: stretch; gap: 3px; padding: 8px 10px 5px 8px; border-radius: 22px; cursor: pointer;
  background: rgba(255,255,255,.72); backdrop-filter: blur(22px) saturate(1.4); -webkit-backdrop-filter: blur(22px) saturate(1.4);
  box-shadow: 0 18px 40px -18px rgba(26,72,150,.55), inset 0 0 0 1px rgba(255,255,255,.85); }
.sl-mini-cover { width: 64px; height: 40px; border-radius: 10px; object-fit: cover; flex: none; }
.sl-mini-text { flex: 1; min-width: 0; }
.sl-mini-title { font-size: 14px; font-weight: 650; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.sl-mini-sub { font-size: 12px; color: var(--ink-2); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.sl-mini-row { display: flex; align-items: center; gap: 8px; }
.sl-mini-x { opacity: .5; }
.sl-mini-x:hover { opacity: 1; }
.sl-mini-seek { height: 18px; display: flex; align-items: center; padding: 0 5px; }
.sl-mini-range { width: 100%; height: 18px; margin: 0; padding: 0; cursor: pointer; accent-color: #5aa7ff; }
.sl-play-sm { width: 42px; height: 42px; }
.sl-play-sm svg { width: 20px; height: 20px; }

@container (max-width: 760px) {
  .sl-card { left: 16px; right: 16px; width: auto; bottom: 16px; }
  .sl-volume { display: none; }
}
@media (prefers-reduced-motion: reduce) {
  .sl-tt-disc, .sl-minidisc-spin, .sl-beam-rays { animation: none; }
  .sl-line { transition-duration: 0s !important; }
}

/* Singing-tool card in the chat: follows DSH's text color, layers only via opacity */
.sl-toolcard { display: flex; align-items: flex-start; gap: 10px; margin: 4px 0; padding: 10px 12px; border-radius: 12px;
  background: color-mix(in srgb, currentColor 4%, transparent); box-shadow: inset 0 0 0 1px color-mix(in srgb, currentColor 10%, transparent);
  font-size: 13px; line-height: 1.5; max-width: 560px; }
.sl-toolcard-icon { flex: none; width: 28px; height: 28px; border-radius: 50%; display: grid; place-items: center;
  color: #3f7fe0; background: rgba(63,127,224,.12); }
.sl-toolcard.is-error .sl-toolcard-icon { color: #d0573f; background: rgba(208,87,63,.12); }
.sl-toolcard-body { flex: 1; min-width: 0; }
.sl-toolcard-title { font-weight: 600; }
.sl-toolcard-text { opacity: .7; white-space: pre-wrap; word-break: break-word; }
.sl-toolcard-more { all: unset; cursor: pointer; font-size: 12px; opacity: .55; }
.sl-toolcard-more:hover { opacity: .9; }
.sl-toolcard-go { all: unset; cursor: pointer; flex: none; align-self: center; padding: 5px 12px; border-radius: 99px; font-size: 12.5px; font-weight: 600;
  color: #fff; background: #3f7fe0; }
.sl-toolcard-go:hover { background: #336fce; }
.sl-toolcard-dots::after { content: '…'; animation: sl-dots 1.2s steps(3) infinite; display: inline-block; width: 1em; overflow: hidden; vertical-align: bottom; }
@keyframes sl-dots { from { width: 0; } to { width: 1em; } }
/* ── Pitch editor: a dark workbench that does not follow the day / rainy night themes ── */
.sl-editor { position: absolute; inset: 0; z-index: 40; display: flex; flex-direction: column; background: #0a0f1d; color: #e6edf9; user-select: none; -webkit-user-select: none; -webkit-user-drag: none; }
.sl-editor canvas { -webkit-user-drag: none; }
.sl-ed-top { display: flex; align-items: center; gap: 14px; padding: 12px 16px; border-bottom: 1px solid rgba(255,255,255,.06); }
.sl-ed-back { width: 34px; height: 34px; border-radius: 10px; display: grid; place-items: center; color: #cfd9ec; background: rgba(255,255,255,.06); }
.sl-ed-back svg { transform: rotate(90deg); }
.sl-ed-title { display: flex; align-items: baseline; gap: 10px; min-width: 0; flex: 1; }
.sl-ed-title b { font-size: 16px; font-weight: 700; letter-spacing: .02em; }
.sl-ed-title span { font-size: 14px; color: #9fb0cc; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.sl-ed-key { display: flex; align-items: center; gap: 2px; padding: 3px; border-radius: 12px; background: rgba(255,255,255,.06); }
.sl-ed-key button { width: 30px; height: 30px; border-radius: 9px; font-size: 18px; color: #dbe6f7; }
.sl-ed-key button:hover { background: rgba(255,255,255,.08); }
.sl-ed-key span { min-width: 92px; text-align: center; font-size: 14px; font-weight: 650; }
.sl-ed-key em { display: block; font-style: normal; font-size: 10.5px; font-weight: 500; color: #7fa8d8; margin-top: -1px; }
.sl-ed-save { height: 34px; padding: 0 16px; border-radius: 10px; font-size: 14px; font-weight: 650; color: #fff; background: #3f7fe0; }
.sl-ed-save:disabled { opacity: .5; }
.sl-ed-bar { display: flex; align-items: center; gap: 12px; padding: 10px 16px; flex-wrap: wrap; }
.sl-ed-seg { display: flex; padding: 3px; gap: 2px; border-radius: 11px; background: rgba(255,255,255,.05); }
.sl-ed-seg button { height: 28px; padding: 0 11px; border-radius: 8px; font-size: 12.5px; color: #aebbd3; }
.sl-ed-seg button.is-on { background: rgba(127,190,255,.18); color: #fff; }
.sl-ed-hint { flex: 1 1 180px; min-width: 0; font-size: 12.5px; color: #8ea0bf; text-align: right; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; } /* Even when the hint length changes, keep the toolbar from re-wrapping (so the canvas doesn't jump) */
.sl-ed-main { flex: 1; min-height: 0; display: flex; flex-direction: column; gap: 6px; margin: 0 16px; }
.sl-ed-roll { position: relative; flex: 1; min-height: 0; border-radius: 12px; overflow: hidden; box-shadow: inset 0 0 0 1px rgba(255,255,255,.06); }
.sl-ed-overview { height: 40px; border-radius: 9px; overflow: hidden; box-shadow: inset 0 0 0 1px rgba(255,255,255,.06); cursor: pointer; }
.sl-ed-overview canvas { display: block; touch-action: none; }
.sl-ed-title i { width: 7px; height: 7px; border-radius: 50%; background: #ffb454; align-self: center; flex: none; }
.sl-ed-help { width: 28px; height: 28px; border-radius: 50%; font-size: 13px; font-weight: 700; color: #cfd9ec; background: rgba(255,255,255,.07); }
.sl-ed-help:hover { background: rgba(255,255,255,.14); }
.sl-ed-gap { width: 10px; }
.sl-ed-tune { display: flex; align-items: center; gap: 14px; flex-wrap: wrap; font-size: 12.5px; color: #cfd9ec; }
.sl-ed-tune label { display: flex; align-items: center; gap: 8px; }
.sl-ed-tune input[type=range] { width: 140px; accent-color: #5a9cf0; }
.sl-ed-tune b { min-width: 36px; font-weight: 650; font-variant-numeric: tabular-nums; }
.sl-ed-tune button { height: 30px; padding: 0 12px; border-radius: 9px; font-size: 12.5px; color: #dbe6f7; background: rgba(255,255,255,.07); }
.sl-ed-tune button.is-primary { color: #fff; background: #3f7fe0; }
.sl-ed-keys { position: absolute; inset: 0; z-index: 5; display: grid; place-items: center; background: rgba(4,7,16,.55); }
.sl-ed-keys > div { width: min(560px, calc(100% - 32px)); max-height: calc(100% - 64px); overflow: auto; padding: 20px 22px; border-radius: 14px; background: #121a2e; box-shadow: 0 20px 60px rgba(0,0,0,.5), inset 0 0 0 1px rgba(255,255,255,.07); }
.sl-ed-keys h3 { margin: 0 0 12px; font-size: 15px; }
.sl-ed-keys dl { display: grid; grid-template-columns: max-content 1fr; gap: 8px 16px; margin: 0; font-size: 13px; }
.sl-ed-keys dt { color: #9fc4ff; font-weight: 650; white-space: nowrap; }
.sl-ed-keys dd { margin: 0; color: #cfd9ec; }
.sl-ed-roll canvas { display: block; touch-action: none; }
.sl-ed-legend { position: absolute; right: 12px; bottom: 10px; display: flex; gap: 12px; padding: 6px 10px; border-radius: 9px; font-size: 11.5px; color: #b9c6dc; background: rgba(8,12,24,.72); pointer-events: none; }
.sl-ed-legend i { display: inline-block; width: 14px; height: 3px; border-radius: 2px; margin-right: 5px; vertical-align: middle; }
.sl-ed-legend i.w { background: #fff; }
.sl-ed-legend i.o { background: repeating-linear-gradient(90deg, #ffaa5a 0 3px, transparent 3px 6px); }
.sl-ed-legend i.b { height: 8px; background: rgba(120,190,255,.28); }
.sl-ed-legend i.r { height: 8px; background: rgba(255,120,140,.6); }
.sl-ed-foot { display: flex; align-items: center; gap: 14px; padding: 10px 16px 14px; flex-wrap: wrap; }
.sl-ed-sel { font-size: 12.5px; color: #9fb0cc; font-variant-numeric: tabular-nums; min-width: 150px; }
.sl-ed-actions { display: flex; gap: 6px; flex-wrap: wrap; }
.sl-ed-actions button { height: 30px; padding: 0 12px; border-radius: 9px; font-size: 12.5px; color: #dbe6f7; background: rgba(255,255,255,.07); }
.sl-ed-actions button:hover:not(:disabled) { background: rgba(255,255,255,.12); }
.sl-ed-actions button:disabled { opacity: .35; }
.sl-ed-empty { flex: 1; display: grid; place-content: center; justify-items: center; gap: 14px; color: #b9c6dc; font-size: 14px; }
.sl-studio-btn:active { background: rgba(60,120,220,.42) !important; }
`;
