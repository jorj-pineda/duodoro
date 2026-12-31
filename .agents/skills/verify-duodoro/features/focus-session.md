# Focus session

A user opens a room alone, runs a Pomodoro or an open-ended Flow round, and gets the finished round saved.

## Sub-features

- `solo-start` starts a timer from the chosen settings.
- `solo-stop` ends a round early. It is saved as stopped, not completed.
- `flow-finish` ends a Flow round with `Take break` and shows a saved recap.
- `room-return` goes to Home and back without losing the room.
- `room-leave` closes the room.

## How to get to it (user POV)

- Home, `Focus`, then `Start solo`.
- In a room, press `s`, once shortcuts are turned on under `Keyboard shortcuts`.
- After a finished round, `Go again`.

## Driving it with verify.mjs

Preconditions:

- Actor `a` is on Home with no open room.

- **Open a room.** Run `v act a click button Focus`, `v act a see button "Start solo"`, `v act a see status "Session phase: waiting"` and `v act a shot solo-ready`. The timer is not running.
- **Start a Pomodoro.** Run `v act a click button Pomodoro`, `v act a fill slider Focus 5`, `v act a click button "Start solo"`, `v act a see status "Session phase: focus"` and `v act a read timer`. The timer counts down from `5:00`.
- **Leave it running.** Run `v act a click button "Return to dashboard"`, `v act a see status "Session in progress"`, `v act a click button "Return to session"` and `v act a read timer`. The same round is still counting down.
- **Stop early.** Run `v act a click button "Stop timer"` and `v act a see status "Session phase: waiting"`. The settings return.
- **Start Flow.** Run `v act a click button Flowmodoro`, `v act a click button "Start solo"`, `v act a see status "Session phase: focus"` and `v act a shot solo-flow`. The timer counts up from `0:00`.
- **Finish Flow.** Run `v act a click button "Take break"`, `v act a see region "Round recap"`, `v act a text "Round saved"` and `v act a shot solo-recap`. The recap says `Round 1 complete`.
- **Confirm.** Run `v sql "select completed, actual_focus, focus_duration from public.sessions order by started_at desc limit 2"`. The newest row is completed with a focus duration of `7200`. The one before it is not completed and has `300`.
- **Leave.** Run `v act a click button "Stop timer"`, `v act a click button "← Leave room"` and `v act a see button Focus`. Home returns.

## Gotchas

- The app remembers the last mode and settings in each browser. In Flow there are no sliders, so choose `Pomodoro` first.
- Focus is at least 5 minutes and Break at least 1. A completed Pomodoro takes 5 real minutes. Flow is the fast way to a completed round.
- Known app bug, seen 2026-12-31: every second `Return to dashboard` in a page session bounces straight back into the room, so `room-return` fails on a repeat run. `v act a reload` on Home resets it. Report the failure, and delete this line once the app is fixed.
- `7200` is the Flow safety limit, not a chosen length. `actual_focus` holds the real seconds.
- The `celebration` phase lasts 4 seconds. Look for the recap or the `break` phase instead.
- `Leave room` ends a running round and saves it as stopped.
- The world changes every hour at half past. Do not compare screenshots across that moment.
