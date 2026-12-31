# Personal goals

A user keeps a private list of goals on Home and sees the same list in the notes panel of a room.

## Sub-features

- `goal-add` adds a goal.
- `goal-edit` changes its text.
- `goal-complete` marks it done.
- `goal-delete` removes it.
- `goal-in-room` shows the same goal under `My Tasks` in a room.

## How to get to it (user POV)

- Home, `Today` section, `Goals`.
- In a room, `Notes` in the top bar, then the `My Tasks` tab.

## Driving it with verify.mjs

Preconditions:

- Actor `a` is on Home with no goals.

- **Add.** Run `v act a fill textbox "New goal" "Draft the release notes" --in "region:Personal goals"`, `v act a shot goals-typed`, `v act a click button "Add goal" --in "region:Personal goals"` and `v act a see button "Mark Draft the release notes complete" --in "region:Personal goals"`. The goal appears unchecked.
- **Edit.** Run `v act a click button "Edit goal" --in "region:Personal goals"`, `v act a fill textbox "Edit goal text" "Publish the release notes" --in "region:Personal goals"` and `v act a click button Save --in "region:Personal goals"`. The new text replaces the old.
- **Complete.** Run `v act a click button "Mark Publish the release notes complete" --in "region:Personal goals"` and `v act a see button "Mark Publish the release notes incomplete" --in "region:Personal goals"`. The goal is checked.
- **Confirm.** Run `v act a reload`, `v act a see button "Mark Publish the release notes incomplete" --in "region:Personal goals"`, `v act a shot goals-completed` and `v sql "select content, is_done from public.tasks"`. The goal survives the reload and one row reads `Publish the release notes | t`.
- **Room view.** Run `v act a click button Focus`, `v act a click button "Toggle notes panel"`, `v act a see button "Mark as not done" --in "dialog:SESSION NOTES"`, `v act a shot goals-room`, `v act a click button Close --in "dialog:SESSION NOTES"` and `v act a click button "← Leave room"`. The panel lists the completed goal.
- **Delete.** Run `v act a click button "Delete task" --in "region:Personal goals"`, `v act a gone button "Mark Publish the release notes incomplete" --in "region:Personal goals"`, `v act a reload`, `v act a see textbox "New goal"`, `v act a shot goals-deleted` and `v sql "select count(*) from public.tasks"`. The list is empty and the count is `0`.

## Gotchas

- `Edit goal` and `Delete task` carry no goal text. With several goals they match more than one button and the action fails.
- The buttons have different names in a room: `Mark as not done`, `Edit note`, `Delete note`.
- The change shows before the write finishes. The reload and the `sql` read are the proof.
