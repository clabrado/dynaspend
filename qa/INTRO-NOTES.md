# Intro notes (1.2.0 redo: calm, data-forward)

Files: `ui/app/intro/{Intro.tsx,machine.ts,intro.css}`, `ui/app/sound/synth.ts`, tests `ui/app/__tests__/intro.test.tsx`, `sound.test.ts`.
Harness: `node qa/intro-harness/build.mjs && node qa/intro-harness/shots.mjs` -> `qa-shots/intro-*.png`
(playwright-core devDependency; `npx playwright install chromium` once, or set `CHROMIUM=` to a Chrome binary). Look at the frames after every change.

## Props contract
Unchanged: `total, currency, periodLabel, error, synth, disabled, onDone, muted, onMute`. App.tsx needs no change.
`Synth` keeps `unlock()`, `isMuted`, `setMuted()`. Removed `thump() coins() chaChing() rise() bass()`; added `swell() chime() soft()` (App.tsx calls none).
Testids kept: `intro`, `intro-start`, `intro-go`, `intro-skip`, `intro-mute`, `wordmark`. Changed: `slam` -> `spend-figure`.
Start button text: "Open DynaSpend". `Wordmark` export kept (no props now); `odometerCells`, `scramble`, flash exports removed.
CSS is `intro.css` (ds- prefix); it reads the app's `--ds-*` variables with the same values as fallbacks. Old `.cb-intro/.cb-odo/.cb-stamp/.cb-wm-*` rules in app.css stay unused (owner of app.css can delete).

## Timeline (ms after the click; ends at 3850)
0 ruled meter draws left to right, quiet pad swell | 300 REAL period spend counts up (ease-out, 1600 ms) as the bar fills |
1900 figure lands, two-note chime, scale end label | 2400 DynaSpend wordmark + Dynatrace mark (left-to-right reveal), one soft note | 3350 wipe off to the right | 3850 onDone.
Spend not loaded: holds on the meter with a sliding segment and "Measuring spend…"; count and later beats start when it arrives. Error with no spend skips straight in.
No capability data comes through props, so there are no segments: one neutral bar for the period, filled to the real figure. Nothing is invented.
The only number shown is the prop `total` (intermediate values are a smooth interpolation of it, whole units when total >= 1000).

## Rules check
Gesture gate (audio unlocks on the Open DynaSpend click) · Skip button, Esc, Enter (while playing) · mute persisted (`dynaspend.mute.v1`) ·
reduced motion: straight in (machine) plus CSS kill-switch · no flashes · sounds: sine tones only, master gain 0.25, soft limiter, no noise.
Sounds not listened to by a human: only that nodes are created (fake context test). Frames checked at 1280x720 and 390x780.
