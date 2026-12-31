# Duo room

Two users share one room through an invite link, see the same timer, and both get credit for the round.

## Sub-features

- `invite-link` copies a one-use link.
- `invite-join` brings the partner into the same room.
- `duo-sync` shows one phase and clock to both.
- `duo-complete` saves one round with two participants.

## How to get to it (user POV)

- Host: Home, `Focus`, `Copy invite link`.
- Partner: open the link, signed in or signed out.
- A friend can also be invited directly. That path needs an accepted friendship and is not mapped.

## Driving it with verify.mjs

Preconditions:

- Actors `a` and `b` are both on Home with no open room.
- Allow about 7 minutes, because the round runs in real time.

- **Create the link.** Run `v act a click button Focus`, `v act a click button "Copy invite link"` and `v act a text "Invite link copied!"`. The page confirms the copy.
- **Join.** Run `v act b goto "$(v act a clipboard | tail -1)"`, `v act b see button "Start session"`, `v act a text "Verify Beta"`, `v act a storage duodoro:session` and `v act b storage duodoro:session`. The host sees the partner and both room IDs are equal.
- **Start.** Run `v act a click button Pomodoro`, `v act a fill slider Focus 5`, `v act a fill slider Break 1`, `v act a shot duo-ready` and `v act a click button "Start session"`. The timer starts for both.
- **Compare.** Run `v act a see status "Session phase: focus"`, `v act b see status "Session phase: focus"`, `v act a read timer`, `v act b read timer`, `v act a shot duo-focus` and `v act b shot duo-focus`. Both clocks agree within the second or two between the commands.
- **Finish.** Run `v act b see region "Round recap" --timeout 320`, `v act a see region "Round recap"`, `v act a text "Round saved"`, `v act b text "Round saved"`, `v act a shot duo-recap` and `v act b shot duo-recap`. Both recaps say `5:00 focus completed`.
- **Confirm.** Run `v sql "select s.completed, s.actual_focus, count(p.user_id) from public.sessions s join public.session_participants p on p.session_id = s.id group by s.id order by s.started_at desc limit 1"`. The row is completed, `300`, with `2` participants.
- **Leave.** Run `v act b click button "← Leave room"`, `v act a click button "← Leave room"`, `v act b see button Focus` and `v act a see button Focus`. Both are on Home.

## Gotchas

- The app remembers the last mode and settings in each browser. In Flow there are no sliders, so choose `Pomodoro` first.
- Each user has their own sliders. The round uses those of whoever presses `Start session`, so set and start with the same actor.
- A link works once and expires after 15 minutes. Copy a new one for each try.
- If one actor's browser drops, the seat is held for 60 seconds.
- For sync alone, stop after **Compare** and choose `Stop timer`. Report `duo-complete` as skipped.
