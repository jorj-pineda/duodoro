# Friends

A user shares their tag, a friend finds it and sends a request, and accepted friends can invite each other into a room.

## Sub-features

- `friend-tag` shows and copies the user's own tag.
- `friend-find` finds a person by tag or part of a username, and says so when nobody matches.
- `friend-accept` turns a request into a friendship.
- `friend-invite` invites an online friend into a room.
- `friend-link` offers an invite link when the friend is offline.

## How to get to it (user POV)

- Home or a room, `Friends` in the top bar. The user's own tag is at the bottom of the panel.
- Home, `Together` section, `Friends online`, for inviting only.

## Driving it with verify.mjs

Preconditions:

- Actors `a` and `b` are both on Home, are not friends and have no open room.

- **Copy the tag.** Run `v act a click button "Open friends"`, `v act a click button "/^@verify_alpha#/"` and `v act a clipboard`. The copied tag matches `v sql "select username, discriminator from public.profiles where username = 'verify_alpha'"`.
- **Search for nobody.** Run `v act b click button "Open friends"`, `v act b click tab find`, `v act b fill textbox "Search for friends" nobody_here`, `v act b click button Go` and `v act b text "/^No one found for/"`. The panel says nobody was found.
- **Find and ask.** Run `v act b fill textbox "Search for friends" "@$(v act a clipboard | tail -1)"`, `v act b click button Go`, `v act b click button "+ Add"`, `v act b text "Sent ✓"` and `v act b press Escape`. The request is sent.
- **Accept.** Run `v act a press Escape`, `v act a click button "Open friends"`, `v act a click tab "/requests/"`, `v act a click button Accept`, `v act a click tab friends`, `v act a see button Invite` and `v act a shot friends-accepted`. The friend's row has a visible `Invite`.
- **Confirm.** Run `v sql "select status from public.friendships"`. The one row is `accepted`.
- **Invite.** Run `v act a click button Invite`, `v act b see dialog "/invited you to focus/"`, `v act b shot friends-invited`, `v act b click button Accept` and `v act b see button "Start session"`. Both are in one room.
- **Leave.** Run `v act a press Escape`, `v act b click button "← Leave room"`, `v act a click button "← Leave room"`, `v act b see button Focus` and `v act a see button Focus`. Both are on Home.

- **Offline link.** Run `v act b goto /privacy`, `v act a click button "Open friends"`, `v act a click button Invite`, `v act a see dialog "Your friend may be offline"`, `v act a shot friends-offline`, `v act a click button "Create link"`, `v act a see dialog "Your invite link is ready"` and `v act a click button "Copy link"`. Then run `v act b goto "$(v act a clipboard | tail -1)"` and `v act b see button "Start session"`. Both are in one room. Repeat **Leave**.

## Gotchas

- The harness runs without Supabase Realtime, so an open panel does not show new requests or friends by itself. Close and open it again.
- Whether a friend is online comes from the server when `Invite` is clicked, not from the dot in the list.
- `see` passes for a button with zero opacity. Look at the PNG to prove a control is visible.
