# Stats and history

A user reviews saved focus: totals, each past session, a calendar and insights.

## Sub-features

- `stats-totals` shows completed focus time and session count.
- `stats-history` lists recent sessions, completed and stopped.
- `stats-detail` opens the full page with calendar, insights and export.

## How to get to it (user POV)

- Home, `Stats` in the top bar.
- In a room, `Stats` in the top bar.
- Press `t` on Home or in a room, once shortcuts are turned on under `Keyboard shortcuts`.
- Home, `Progress` section, for the short totals.

## Driving it with verify.mjs

Preconditions:

- Actor `a` is on Home and has finished [focus session](./focus-session.md), so one round is completed and one is stopped.

- **Open from Home.** Run `v act a click button "Open stats"`, `v act a see dialog Stats`, `v act a read tabpanel personal` and `v act a shot stats-personal`. Sessions counts completed rounds only.
- **History.** Run `v act a click tab history`, `v act a read tabpanel history` and `v act a shot stats-history`. Completed rounds show `✓` and stopped ones `—`.
- **Details.** Run `v act a click button "View detailed stats →"`, `v act a see dialog "Your stats"`, `v act a see region "Focus calendar"`, `v act a shot stats-detail` and `v act a press Escape`. The full page opens, then closes.
- **Confirm.** Run `v sql "select completed, count(*), sum(actual_focus) from public.sessions s join public.session_participants p on p.session_id = s.id join public.profiles u on u.id = p.user_id where u.username = 'verify_alpha' group by completed"`. The completed count matches Sessions.
- **Open from a room.** Run `v act a click button Focus`, `v act a click button "Toggle stats panel"`, `v act a see dialog Stats`, `v act a press Escape`, `v act a click button "← Leave room"` and `v act a see button Focus`. The same panel opens there.

## Gotchas

- Short rounds show as `0m`. Use the `sql` read for seconds, or a 5-minute round for a visible total.
- A stopped round appears in history but adds nothing to the totals.
- Dates and the calendar use the machine's time zone. A round near midnight can land on the other day.
