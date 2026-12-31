---
name: verify-duodoro
description: "Launch the real Duodoro web app locally and drive it as one or two signed-in users in Chromium, with screenshots, ARIA snapshots and database reads as evidence. Use to prove a client, server, socket or migration change works for a user, to reproduce a UI bug, or to capture before/after evidence."
---

# Verify Duodoro

Duodoro is a Next.js client, a Socket.IO server and Supabase. The surface is the web app. One script runs a disposable copy of all three plus two headless Chromium browsers, actor `a` and actor `b`.

Run everything from the repository root. Define this in each shell call:

```sh
v() { .agents/skills/verify-duodoro/scripts/verify.mjs "$@"; }
```

Read [the feature map](features/README.md) before driving. It holds the recipe for each feature.

## Launch

Needs Docker running, Supabase CLI 2.116.0, Node 22 and Playwright's Chromium (`npx playwright install chromium` in `client/`). `up` installs missing npm dependencies itself.

```sh
v up
```

`up` starts an empty Supabase, applies every migration, builds the client, then starts the server, the client and both browsers. It is ready when every doctor line says `ok` and it prints `Evidence: <dir>`. Give the call a 10-minute timeout: a first run downloads Supabase images.

If `up` fails, read the log it names, then run `v down` before trying again.

| What | Where |
| --- | --- |
| App | `http://127.0.0.1:3400` |
| Socket server | `http://127.0.0.1:3401` |
| Browser debug ports | `3402` (a), `3403` (b) |
| Supabase project `duodoro-verify` | API `56321`, Postgres `56322` |

This is separate from the repository's own `duodoro` stack on 553xx, which may hold local data. Never point the harness at that stack or at a deployed one. No `.env` value for Supabase, the socket URL or Redis is used.

Only one instance fits on a machine. `up` refuses when its ports or its Supabase project are taken. If another checkout owns them, stop and say so. Do not free them yourself.

## Doctor

```sh
v doctor
```

Read-only. Run it first in a new session and whenever something looks wrong. It checks that each process is the one this run started and owns its port, that the build matches the current source, that the server reaches the database, that every migration is applied, and that signed-in actors still have valid sessions.

After editing `client/`, `server/`, `shared/` or `supabase/`, the build check fails. Run `v down` then `v up`.

## Drive

```sh
v signin a                                          # disposable user, real local Auth session
v act a fill textbox "Display name" "Verify Alpha"
v act a click button "Ready to focus →"
v act a see button Focus
v act a aria                                        # what is on screen now
```

`v act <a|b> <verb> ...` performs one action and exits non-zero if it fails, after saving a failure screenshot.

| Verb | Arguments |
| --- | --- |
| `click`, `see`, `gone`, `read` | `<role> <name>` |
| `fill` | `<role> <name> <value>` (sliders too) |
| `text` | `<text>`, waits for visible text |
| `press` | `<key>` |
| `goto` | `<path or app URL>` |
| `reload` | none |
| `aria` | none, prints the ARIA tree |
| `shot` | `<label>`, saves `<label>-<actor>.png` and `.aria.txt` |
| `storage` | `<localStorage key>` |
| `clipboard` | none, prints the copied text |

- Names match exactly. Write `/pattern/` for a regular expression.
- `--in "<role>:<name>"` limits an action to one region or dialog.
- `--timeout <seconds>` replaces the default 15.
- Run `aria` when a name does not match. Do not guess from source.

## Evidence

Everything lands in `test-results/verify-duodoro/evidence/<run id>/`, which git ignores: `actions.log` (every action, query and result), your captures, `server.log` and `client.log`.

A proof needs all of these:

- The real user path: clicks and typing. Never write app state through `storage` or the database.
- A `shot` before the action and one of the resulting state. Open the PNG and look at it.
- The side effect, read separately with `v sql "<select>"`, which is read-only.
- For room features, the result as seen by both actors.

`signin` replaces only the Google/Discord exchange. The session is issued by local Auth and checked normally by the client and server. Say so when a change touches sign-in, because OAuth itself is not covered. Redis recovery (`FOCUS_QUEUE_URL`) is off, as in local development.

## Cleanup

```sh
v down
```

Always run it, also after a failure. It stops only the processes this run started, deletes the `duodoro-verify` containers and volumes, removes the users and credentials with them, and lists the evidence it kept. `client/.next` keeps a build that points at the verification stack, so rebuild before using it for anything else.

If a feature changes how it is reached or named, update its file in `features/` in the same change.
