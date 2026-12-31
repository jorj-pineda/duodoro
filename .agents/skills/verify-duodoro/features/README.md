# Duodoro verification map

How to reach, drive and prove each mapped feature. Read this first, then the feature's file.

## Baseline preconditions

- `v up` succeeded in this checkout and `v doctor` is all `ok`. `v` is defined in [SKILL.md](../SKILL.md).
- The database starts empty. There is no seed data.
- Every recipe except onboarding starts with its actors on Home. Get there with [onboarding](./onboarding.md).

## Driving conventions

- Commands are literal. Run them in order.
- Actor `a` is `Verify Alpha` and actor `b` is `Verify Beta`.
- Each recipe ends with its actors back on Home, so recipes can follow one another.

## Proof and skip reporting

- Keep a capture from before the action and one of the result, plus the `v sql` read.
- Name the entry point you used. Another entry point stays unverified until it is driven too.
- Report a path you could not reach with the command you ran and what was missing.

## Feature entry contract

Each file has an H1 and one paragraph, then four H2 sections in this order: `Sub-features`, `How to get to it (user POV)`, `Driving it with verify.mjs`, `Gotchas`. Driving starts with `Preconditions:` and pairs each user action with a command and its visible result.

## Features

- [Onboarding](./onboarding.md): sign-in state, hero, display name and username.
- [Personal goals](./personal-goals.md): add, edit, complete and delete from Home, and the same list in a room.
- [Focus session](./focus-session.md): solo Pomodoro and Flow, start, stop and leave.
- [Duo room](./duo-room.md): invite link, two synchronized participants and a completed round.
- [Friends](./friends.md): own tag, search, requests and direct room invites.
- [Stats and history](./stats-history.md): totals and session history after a completed round.

## Not mapped yet

Postcards, shared goals and dates, weekly plan, intentions and reflections, companions, account settings. `client/e2e-auth/*.spec.ts` drives these and shows their accessible names.
