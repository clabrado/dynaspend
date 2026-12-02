# Intro rework notes (REWORK.md section 3)

Files: `ui/app/intro/{Intro.tsx,machine.ts,intro.css}`, `ui/app/sound/synth.ts`, tests `ui/app/__tests__/intro.test.tsx`, `sound.test.ts`.
Harness: `node qa/intro-harness/build.mjs && node qa/intro-harness/shots.mjs` -> `qa-shots/intro-*.png`
(uses the playwright-core devDependency; run `npx playwright install chromium` once, or point `CHROMIUM=` at a Chrome binary).

## Props contract
Unchanged: `total, currency, periodLabel, error, synth, disabled, onDone, muted, onMute`. App.tsx needs no change.
`Synth` keeps `unlock()`, `isMuted`, `setMuted()`. Removed `tick()` and `stamp()`; added `thump() coins() chaChing() rise() bass()`
(App.tsx calls none of them). Exports `Wordmark`, `odometerCells` kept. Root testids kept: `intro`, `intro-start`, `intro-go`, `intro-skip`, `intro-mute`, `wordmark`.
Changed: `odometer` testid -> `slam`; `stamp` removed. Start button text is now "Cash in". Intro CSS is in `intro.css` (ds- prefix); the old
`.cb-intro/.cb-odo/.cb-stamp/.cb-wm-*` rules in app.css are now unused and can be deleted by the owner of app.css. Buttons still use `.cb-btn`/`.cb-primary`.

## Timeline (ms after the click; ends at 5500)
0 $ slam + thump + flash | 650 coin cascade + coin sound, blurred scrambling digits | 1700 REAL spend slams in, scramble resolves, cha-ching, flash |
2250 rising tones | 2900 DynaSpend wordmark hit (RGB split), flash | 3800 Dynatrace mark, bass hit, flash | 5000 wipe out | 5500 onDone.
If the spend is not loaded yet the intro holds on the cascade; the number and later cuts start when it arrives. Error with no spend skips straight in.
The scrambling digits before the slam are random decoys, blurred and unlabelled; the labelled number is always the real prop.

## Rules check
Gesture gate (audio unlocks on the Cash in click) · Skip button, Esc, Enter (while playing) · mute persisted (`dynaspend.mute.v1`, existing) ·
reduced motion: straight in (machine) plus CSS kill-switch · flashes: 4 in 5.5 s, min gap 900 ms (test asserts >= 340 ms and never 4 in 1 s) · wipe transition.
Sounds are original synthesis (oscillators + filtered noise, soft limiter, master 0.42 vs 0.16 before). Not listened to by a human: only that nodes are created (fake context test).
