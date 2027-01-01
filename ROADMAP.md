# Duodoro — what to work on next

The prioritised backlog. Tick items off as they ship; update this in the PR
that does the work, not afterwards. Ordered by value; each line names the real
files. Was `ROADMAP.local.md` and gitignored until PR #38 — it is tracked now,
so the file:line references land in diffs and want keeping honest.

Last updated: 2026-09-28. PRs #35–#88 merged. Migrations 016–023 are applied to
production. **020 verified in production**
2026-08-15: RLS on, one SELECT-only policy, zero client write grants, EXECUTE
limited to authenticated/service_role, SECURITY DEFINER with a pinned
search_path. It went in *after* #40 reached main, so there was a window where
the unlock button called a function that did not exist — it failed soft and
nobody had claimed, so the window cost nothing. Nothing has claimed since
either: `premium_grants` is empty, so the round trip is still unproven against
the live database.

**The round trip is now proven against a real database, but not production.**
`server/privilegedWrites.integration.test.js` (this PR) drives migration 020
and 022 end to end — real confirmed users, the real RPCs, the shipping server
modules — and passes: the grant lands in `premium_grants` *and*
`profiles.is_premium`, re-claiming is idempotent, a direct client write to
`premium_grants` is refused, one focus round records two participants once, a
retry is idempotent, a conflicting key is rejected, and only completed rounds
feed the pet total and `get_focus_stats`. Run it with
`cd server && npm run test:integration` after `supabase start`. **This does not
tick the release checklist's production items** — that still needs a real OAuth
account and a browser, and `premium_grants` is still empty in production.

Migration 022 was applied to production and recorded by Supabase as
`20260828021445_atomic_focus_recording` on 2026-08-27. Production verification
confirmed its nullable UUID key, partial unique index, invoker mode, empty
search path, and service-role-only execution. A completed two-account focus is
still a required manual release check; schema inspection is not a substitute
for exercising the deployed client → server → database flow.

~~Open infra issue: `ALLOWED_ORIGIN` missing the www host~~ — **fixed
2026-08-12.** Verified: both `https://duodoro.live` and
`https://www.duodoro.live` now get a matching ACAO from Render.

---

## Done

- [x] Editable companion names: Mochi, Buddy, Ember and Clover defaults; each
      account keeps separate names for each companion in this browser. The room
      HUD shows both people's names, owner-only edits sync live in every phase,
      blank/reset restores the default, and reconnect snapshots retain names.
      Names are validated to 24 Unicode characters, rendered as text, and do not
      change sprite geometry or growth (`CompanionNameEditor.tsx`,
      `useCompanionPreference.ts`, `server/companionNameHandlers.js`,
      `client/e2e-auth/companion-names.spec.ts`; 2026-10-05).
      CI audit follow-up patches the existing `proxy-addr` and `source-map-js`
      transitive dependencies to 2.0.8 and 1.2.2 respectively.

- [x] Petting feedback (2026-12-18). The confirmed companion heart now plays
      on both screens as a pixel hand patting the head twice, then a rising
      heart and one hop in place of the looping jump. Hover and keyboard focus
      preview the hand; the 44px hit box grows away from the owner's avatar.
      The same single reaction, cooldown and error path; reduced motion and
      quiet focus show the hand and heart at rest (`CompanionInteraction.tsx`,
      `lib/petPatSprites.ts`, `globals.css`).

- [x] Account safeguards (2026-12-13). Sign-out errors surface on Home and in
      rooms. Account deletion rechecks the session with Auth and requires OAuth
      within five minutes before discarding pending focus (`accountHandlers.js`).

- [x] Room layout and reactions (2026-12-13). Hearts and stars arc to the
      other player while waves stay above the sender. The desktop lobby uses
      smaller tip and companion bubbles, collapsible presets and header exits.
      Focus settings show help on hover or keyboard focus (`RoomChoice.tsx`,
      `SessionHUD.tsx`, `PixelReactions.tsx`).

- [x] Pixel reactions: room-shared hearts, cheers and waves beside the avatars,
      with server-checked membership and a three-second send cooldown. Sprites
      follow character movement on the shared art grid, use stepped whole-pixel
      motion, and stay static with reduced motion. Reactions expire, clear on
      background/reconnect/leave, and never enter snapshots or focus history
      (`PixelReactions.tsx`, `server/reactionHandlers.js`,
      `client/e2e-auth/pixel-reactions.spec.ts`; 2026-10-04).

- [x] Visible focus/break timer progress: a larger track directly below the
      countdown, phase label and percentage, with 100% reserved for the endpoint.
      It uses the existing server-derived phase progress, restores on resync,
      respects reduced motion, and keeps open-ended Flow focus on elapsed time
      (`TimerProgress.tsx`, `SessionHUD.tsx`, `client/e2e-auth/timer-progress.spec.ts`;
      2026-10-04).

- [x] Session presets: Classic, Deep focus, Quick focus and Flow plus up to five named favorites per account in this browser, with validated storage and a memory fallback. Apply during setup through existing timer preferences; active timers and server-configured Go again retain their behavior (`SessionPresets.tsx`, `useSessionPresets.ts`; 2026-10-06).

- [x] Session intentions: optional room-shared text before focus, live labels
      below each avatar, and owner-only Done/Undo/Carry actions in the round
      recap. Each round freezes its own text; explicit carry prepares the next
      round without inheriting completion. Reconnects restore room state, stale
      actions cannot change a newer round, and interrupted focus keeps its text
      for another attempt. Intentions live with the room, independently of saved
      task/history records (`SessionIntentions.tsx`, `server/intentionHandlers.js`,
      `client/e2e-auth/session-intentions.spec.ts`; 2026-10-04).

- [x] Postcards between accepted friends (2026-12-17). An envelope on Home
      counts unopened cards. Its dialog holds a sealed-until-opened inbox and
      a composer with four original pixel stamps and up to 200 characters or
      6 lines of plain text. Only the recipient can read a card, and every
      access goes through identity-scoped RPCs. Cards persist until dismissed.
      Dismissing erases the text immediately. Sends and dismissals clean up
      dismissed records sent more than seven days ago in batches. Limits are
      20 sends per 24 hours and 5 unopened per friend. Unfriending or deleting either account
      removes the cards (`PostcardMailbox.tsx`, `usePostcards.ts`,
      `20261217090000_partner_postcards.sql`, `supabase/tests/postcards.sql`,
      `client/e2e-auth/postcards.spec.ts`). Apply the migration before
      deploying the client.

- [x] Shared daily focus goals between accepted friends: invite/accept consent, recurring combined target, each person’s saved solo/duo contributions, shared timezone midnight reset, target editing and ending sharing. Home refreshes on tab return/reconnect plus a visible-only 30-second fallback. Unfriending/account deletion removes the goal; pending invitations expose no totals (`SharedDailyGoals.tsx`, `useSharedDailyGoals.ts`, `20261003222833_shared_daily_goals.sql`; 2026-10-03).

- [x] Shared milestone badges on Home: first/10/25/50/100 completed duo rounds and 1/10/25/50 shared hours per partner, next-milestone progress, and honest loading/retry states. Existing participant-scoped completed-duo totals exclude solo/unfinished focus; no separate achievement writes or celebration replay (`SharedMilestones.tsx`, `useSharedMilestones.ts`; 2026-10-07).
- [x] Duo streaks in Milestones together: current and best runs of consecutive local days with a completed, saved round per partner. Today or yesterday keeps the current run; solo, interrupted and other pairs' rounds never count. A read-only, authenticated-only RPC returns the same totals as `get_duo_stats` plus both streaks; the card refreshes at local midnight, and falls back to plain milestones until the migration is applied (`SharedMilestones.tsx`, `useSharedMilestones.ts`, `20261216100000_duo_streaks.sql`; 2026-12-16). Apply the migration before deploying the client.
- [x] Weekly duo recap: completed shared rounds per partner for the local Monday–Sunday week, saved focus contribution toward both companions, explicit loading/retry/empty states, and refresh on tab return/reconnect. Participant-scoped RPC excludes solo focus and private companion totals (`WeeklyDuoRecap.tsx`, `20261006203841_weekly_duo_recap.sql`; 2026-10-06). Apply the migration before deploying the client.

- [x] Round-completion recap from server snapshots: exact Pomodoro/Flow focus duration, per-round saving/saved/pending/unconfirmed status, and persisted local-day progress toward the account’s browser target. Recaps survive reconnect/refresh and stay through Go again; interrupted focus produces no recap. Queued replay updates the matching round without exposing private recording keys (`RoundRecap.tsx`, `useRecapProgress.ts`, `server/session.js`, `server/app.js`; 2026-10-02).

- [x] Home goal synchronization across tabs: owner-filtered live updates, refresh on focus/visibility/online/reconnect, and a visible-only scoped fallback for missed deletions. Refreshes coalesce and cannot roll back successful writes. Open drafts survive remote edits/completion/deletion, with deleted drafts available to copy or cancel (`useTasks.ts`, `TaskSection.tsx`, `client/e2e-auth/goal-sync.spec.ts`; 2026-10-01).

- [x] Home goal editing with the same reusable Save/Cancel and keyboard editor as session notes. Failed saves retain drafts, content-only writes preserve completion, and a phone-width authenticated browser test covers retry, refresh and a Home → My Tasks → Home round trip (`TaskSection.tsx`, `InlineTaskEditor.tsx`, `useTasks.ts`, `client/e2e-auth/home-goals.spec.ts`; 2026-10-01).

- [x] Inline editing for owned session notes and shared goals, with Save/Cancel, Enter/Escape, retryable errors and live partner updates. Content-only writes preserve completion and credit; two-account browser coverage exercises editing before/after completion and refresh (`StickyNote.tsx`, `useStickyNotes.ts`, `client/e2e-auth/shared-goals.spec.ts`; 2026-09-30).

- [x] Shared-goal two-account browser coverage for partner completion, persisted credit after refresh, undo, owner-only edits/deletes and rejected forged credit. Fixed missing verified identity on live joins and reconciled missed goal deletions while Our Goals is visible (`client/e2e-auth/shared-goals.spec.ts`, `useStickyNotes.ts`, `useGameSession.ts`, `server/roomMembershipHandlers.js`; 2026-09-30).

- [x] Restore production dependency audit gates with patched Next.js 16.3.6 / matching lint config and Engine.IO 6.6.11 (`client/package.json`, both package lockfiles; 2026-09-30).

- [x] Authenticated two-account browser gate using local Supabase and the production client: signed-out invite preservation, onboarding, a real five-minute focus, both histories, refresh/reconnect, Go again and scoped cleanup (`client/e2e-auth/`, `client/playwright.auth.config.ts`, `.github/workflows/ci.yml`; 2026-09-30). External OAuth, production deployment and sleeping mobile tabs remain manual release checks.

- [x] Opt-in focus-completion browser notifications for live background-tab rounds in both modes, with permission controls in both account menus and no snapshot/duplicate replay (`focusNotifications.ts`, `FocusNotificationSetting.tsx`, `useGameSession.ts`; 2026-09-29).

- [x] Browser-tab timer using the HUD's server-derived countdown/Flow elapsed time, clear phase labels, immediate tab-return refresh and normal-title restoration (`useGameTitle.ts`, `DuoTimer.tsx`, `useGameSession.ts`; 2026-09-29).
- [x] Optional quiet focus mode, saved per account in this browser: focus keeps timer, intentions and session actions while hiding extra controls; breaks/setup restore the full HUD (2026-10-07).

- [x] Break-finished chime in both timer modes, respecting mute and avoiding snapshot/duplicate replay (2026-09-29).

- [x] Optional gentle break ideas: water, a comfortable stretch, looking away and quiet rest. Opt-in stays per account/browser; hide-for-this-break survives refresh using the server phase timestamp and resets for a new break. No additional timers, sounds, completion requirements or changes to Pomodoro/Flow phases (`BreakActivities.tsx`, `useBreakActivities.ts`; 2026-10-06).

- [x] Daily focus goal on Home, with a browser-saved account target and local-day completed-focus progress (2026-09-29).

- [x] Focus calendar in compact/full stats: private completed-focus totals by local month/day, solo/duo filters, keyboard date navigation, round details and honest loading/retry states. Server day aggregation avoids recent-history and response-row caps (`FocusCalendar.tsx`, `20261007144650_focus_calendar.sql`; 2026-10-07). Apply the migration before client deployment.

- [x] Clear Stop timer / Leave room controls and server-synced completed rounds per room (2026-09-29).

- [x] **5. Mobile game screen** — PR #31, merged
- [x] **6. Silent failures read as data loss** — PR #32, merged
- [x] **7a. Sprite geometry** — PR #33, merged. The objectively-checkable half of 7.
- [x] **1. De-blur** — PR #35, **merged** (rebase, 7 commits on main).
      Whole-pixel transforms everywhere; the rule is in CLAUDE.md and enforced
      by `app/pixelMotion.test.ts`. Confirmed by eye on localhost: characters
      no longer float, walk reads clean.
- [x] **3b. GROUND + ART_PX** — PR #36, **merged** (rebase, 5 commits).
      The mechanical half. The density collapse moved into 7b — see below.

## Post-audit hardening

- [x] Restrict profile function access (2026-12-15). Anonymous callers cannot
      claim usernames. Only database code can call the signup and discriminator
      helpers. `supabase/tests/profile_function_privileges.sql` checks grants,
      signup and signed-in username changes.
- [x] **14a. Socket payload boundary** — PR #48. Payload-bearing events reject
      non-object containers before field access; synchronous exceptions and
      async rejections stay inside the handler. Real-socket regression coverage
      proves malformed events do not stop the process.
- [x] Local traffic baseline (2026-12-13). `server/scripts/localDuoLoad.js`
      checks timer sync, reconnects and room cleanup with 2, 20 and 50 clients.
- [x] Database advisor performance findings (2026-12-16). Migration
      `20261216090000_index_foreign_keys_and_cache_policy_auth.sql` indexes
      `shared_daily_goals.created_by` and `tasks.completed_by`, and the 12
      flagged policies now call `auth.uid()` once per statement through
      `(SELECT auth.uid())`. Predicates, roles and grants are unchanged, and
      every unused index stays. `supabase/tests/policy_performance.sql` checks
      foreign-key index coverage, the policy form and the rows each rewritten
      policy admits. Apply the migration, then rerun the production advisors.
- [x] **14b. Two-person session capacity** — PR #49. A distinct third user is
      rejected server-side, an existing participant can reconnect into a full
      room, and synchronous seat reservations close the concurrent-join race.
      Full rooms stop issuing invitations, and the rejected client clears its
      optimistic room state instead of remaining on an empty game screen.
- [x] **14c. Atomic focus recording** — PR #50. Migration 022 adds the
      service-role-only `record_focus_session` transaction and a unique,
      nullable per-round recording key. The server snapshots one key and one
      payload per focus round, retries transient failures without duplicating
      credit, rejects conflicting key reuse, and drains in-flight writes during
      shutdown. PostgreSQL verification covered first insert, identical retry,
      conflict rejection, participant-FK rollback, grants, invoker mode, and
      the pinned empty search path. **Migration 022 must precede deployment.**
- [x] **14d. Release confidence gate** — PR #51. A blocking Playwright job
      boots the production client and realtime server, then checks health,
      public sign-in entry points, social metadata, framework/browser errors,
      and portrait/landscape phone overflow. Failures retain screenshots,
      video, traces, and an HTML report. `docs/RELEASE_CHECKLIST.md` owns the
      credentialed two-account, live-data, real-device, OAuth, pet-art, and
      link-preview checks that CI cannot honestly prove.
- [x] **14e. Legal trust baseline** — PR #52. Inspectable Terms and Privacy
      pages now sit beside sign-in; authenticated users can review and withdraw
      marketing consent or permanently delete their account and linked data.
      The server accepts only the verified socket identity, removes the legacy
      email-keyed waitlist row, hard-deletes Supabase Auth, and relies on the
      audited foreign-key cascades for application records. Public legal copy
      describes actual processors, retention, deletion, contact, and marketing
      behavior. It remains product-authored and needs jurisdiction-specific
      review by qualified counsel before being treated as legal advice.
- [x] **14f. Production dependency advisories** — PR #54. Next.js moved from
      16.1.6 to the patched 16.3.3 release, React and its types moved to their
      matching patch versions, and compatible lockfile refreshes moved the
      Socket.IO, Engine.IO, `ws`, Express, PostCSS, Sharp, and Nano ID trees
      beyond their reported ranges. Production audits now report zero findings
      in the client, server, and legacy root manifest. Client/server CI fails
      on future high or critical production advisories.
- [x] **14g. Social reads fail visibly** — PR #55. Friend and request reads
      now publish explicit loading, loaded, and retryable failure states, and
      replace both lists atomically only after both queries succeed. The home
      presence summary reports an outage instead of disappearing like an empty
      result and can recover on retry or a realtime change. Accepting a friend
      request must return the updated row, so an RLS-filtered zero-row update
      is no longer treated as success.
- [x] **14h. Reproducible Supabase migrations** — PR #56. The legacy files
      now have canonical timestamp versions, a committed PostgreSQL 17 local
      project rebuilds the entire chain, and CI blocks on reset, schema lint,
      and a 37-assertion pgTAP contract. Production passed the corresponding
      read-only contract check before its 12 schema-present/history-missing
      versions were repaired; repository and production now list the same 22
      versions. `docs/DATABASE_WORKFLOW.md` owns creation, dry-run, deployment,
      verification, and rollback rules going forward.
- [x] **14i. Shareable first-session invites** — PR #57. A participant can
      copy a clean `/join/<token>` URL from the waiting room. Its opaque
      256-bit bearer token expires after 15 minutes, rotates when another link
      is created, is consumed with exactly one new-seat reservation, and never
      exposes the room UUID. The recipient's tab retains the invite across
      OAuth and first-run avatar setup, then redeems it automatically when the
      authenticated socket is ready. Expired, replayed, full-room, and
      non-participant attempts fail visibly.
- [x] **14j. Accessibility baseline** — PR #58. Mobile-hidden and icon-only
      controls retain accessible names; form controls, selection states,
      progress, phase changes, timers, errors, and success notices expose
      native or ARIA semantics. Critical overlays manage initial focus, trap
      Tab, close on Escape, and restore the opener; account popovers also
      support Escape. A global focus-visible ring and reduced-motion rules
      cover the full interface. WCAG A/AA axe scans now block the public
      light/dark surfaces and semantic component scans cover authenticated
      home, friends, account, and invite states. Light and dark semantic color
      tokens meet AA contrast on their application surfaces.
- [x] **14k. Honest companion positioning** — PR #59. Customer-facing Premium,
      Upgrade, and Pro language is replaced by one accurate offer: companion
      access is free with the OAuth-confirmed account email, while marketing is
      separate and optional. Home, session, pet locks, account settings, Terms,
      Privacy, and the release checklist now agree. Internal `is_premium`,
      `premium_grants`, and `claim_premium` names remain stable to avoid a
      cosmetic schema migration.
- [x] Traffic monitoring (2026-12-13). Minute snapshots include handshake
      attempts, refusals, peak transport usage, capacity and resident memory.
      See `server/app.js` and `docs/OBSERVABILITY.md` for warning thresholds.
- [x] **14l. Realtime and RPC observability** — PR #60. The server emits
      privacy-safe structured JSON with opaque correlation references; raw
      identity, tokens, payloads, and arbitrary error messages are excluded.
      Every `record_focus_session` and `total_focus_seconds` attempt reports
      latency, outcome, retry state, and safe error classification. Runtime
      snapshots track connections, rooms, reconnects, rejected joins,
      persistence, presence, protocol failures, and process lifetime. `/health`
      remains liveness while cached, bounded `/ready` reports Supabase
      availability without upstream detail. The operations guide defines alert
      conditions; its external notification destination remains deployment
      configuration.
- [x] **14m. Hydration-safe local greeting** — PR #61. Home renders the stable
      neutral greeting “Hello” on the server, then reads the browser-local hour
      through `useSyncExternalStore` after hydration. A static-render regression
      test proves morning, afternoon, and evening copy cannot enter the server
      markup, while a client test pins the local-time result.
- [x] **14n. Injectable realtime app factory** — PR #62. `server/index.js` is
      now a thin environment and signal bootstrap; `server/app.js` owns one
      isolated HTTP/Socket.IO application instance with explicit `start()` and
      `stop()` lifecycle methods. Importing the factory does not bind a port,
      install process handlers, load service-role credentials, or start metric
      intervals. Probe and teardown tests protect that seam while the existing
      process and real-socket integration tests preserve production behavior.
- [x] **14o. Realtime payload parsers** — PR #63. Every payload-bearing socket
      event delegates field validation and normalization to pure parsers in
      `server/payloadParsers.js`. Avatar and pet allowlists, display-name caps,
      friend-list work bounds, invite-token limits, session references, and
      timer defaults/clamps are unit-tested independently of transport and live
      state. Rate limits and verified-socket authorization retain their original
      ordering, and unknown legacy fields remain ignored for compatibility.
- [x] **14p. Account and social handler services** — PR #64. Presence
      registration, account deletion, bounded online-friend lookup, and invite
      relay now live outside the app factory behind explicit dependencies.
      Direct service tests prove verified socket identity wins over payload
      claims, deletion failure remains retryable, all matching account tabs are
      disconnected, online results require friendship, invite presentation uses
      server-owned room state, and rate limiting still precedes parsing.
- [x] **14q. Phase and pet handler service** — PR #65. Start, flow-finish,
      stop, and companion-change events now live in an injected service outside
      the app factory. Direct tests preserve participant authorization, duplicate
      start rejection, authoritative timer scheduling, open-ended flow safety
      caps, elapsed-time break calculation, recording before round reset, timer
      cleanup, and focus-total-derived pet stages that ignore client claims.
- [x] **14r. Room membership handler service** — PR #66. Room creation,
      share-link issuance, and room admission now live behind explicit service
      dependencies. Direct tests pin server-owned worlds and pet stages,
      participant-only share links, authorization before leaving an existing
      room, synchronous seat reservation and token consumption before database
      reads, reservation cleanup, and reconnect socket/host re-keying.
- [x] **14s. Verified bulk task deletion** — PR #67. Personal-task and
      sticky-note bulk clears now request deleted IDs from Supabase, remove only
      rows the database confirms, and report partial success. RLS-filtered
      partner goals remain visible instead of disappearing from local state;
      hook tests cover partial and zero-row deletion responses.
- [x] **14t. Shared typed Socket.IO contract** — PR #68. One root declaration
      now defines every application event, payload, and acknowledgement for
      both directions. Client sockets and consumers use its generics instead of
      untyped `Socket`, the server app references the same maps, and a parity
      test proves every declared event is emitted and handled on both sides.
      Runtime payload parsing remains mandatory for custom clients.
- [x] **14u. Client connection/resume hook** — PR #69. Socket creation,
      handshake-token refresh, retry state, exhausted-retry recovery, manual
      reconnect, visibility/online handling, resync, and verified rejoin
      snapshots now live in `useSessionConnection`. `useGameSession` retains
      room/game events and actions behind one typed registration callback.
      Existing lifecycle regressions plus direct token-refresh and teardown
      tests protect the extracted boundary.
- [x] **14v. Generated Supabase database types** — PR #70. The browser client
      now carries a schema-generated `Database` contract and supplies it to
      `createClient`, so table writes, RPC arguments, and RPC results are
      checked against the rebuilt migration chain. Small row normalizers keep
      nullable database defaults out of UI state, and CI regenerates the file
      from a fresh local database and rejects schema/type drift.
- [x] **14w. `qs` denial-of-service advisories** — PR #71. The server lockfile
      now resolves Express and body-parser's compatible transitive `qs` range
      to 6.16.0, clearing both moderate advisories without changing Express or
      application code. The server production audit is back to zero findings.
- [x] **14x. Presence, invite, and reload resume** — PRs #72–#74 plus this
      follow-up. A two-account production pass still showed grey dots, refused
      in-app invites with “You can only invite friends,” and left a closed-tab
      player grayed-out in a waiting room. Friend lookup now unwraps a nested
      UUID[] RPC result and confirms via table filters when that parse is
      empty; resume lives in localStorage and returns to the game screen even
      from waiting, instead of treating Focus as “create a new session.”

## Next up (recommended order)

- [x] **33. Friend checks do not queue while disconnected** — Each reload of the
      friend list while the connection was down queued another check, and they all
      went out on reconnect. `useOnlineFriends` now waits for the reconnect and
      asks once. See `useOnlineFriends.test.tsx`.
- [x] **32. A friend check with no answer is asked again** — If the server never
      answered, the friend statuses waited for a reconnect or another change.
      `useOnlineFriends` now asks again as it does after a failed check (30). See
      `useOnlineFriends.test.tsx`.
- [x] **31. Friend statuses work with more than 100 friends** — The server
      refused to check more than 100 friends at once, so someone with 101 saw all
      of them as offline. It now accepts 1,000, which is also the most the app
      loads. See `abuseAdmission.test.js`.
- [x] **30. A failed check does not turn friends offline** — When the server could
      not check who is online, the friends lists showed everyone as offline until
      something else asked again. `useOnlineFriends` now keeps what it knew and
      asks again until it gets an answer, after 15 seconds and then less often.
      Friends it has never checked still show as offline until then. See
      `useOnlineFriends.test.tsx`.
- [x] **29. Leaving during setup drops late room events and pending invites** —
      Clicking Leave while “Setting up…” was in flight could still process an
      already-sent `session_created` or `sync_state`, reviving the left room on
      Home, firing a pending `send_invite`, or letting stale profile presence
      auto-join the room. `useGameSession` now clears `pendingOutboundInvite` on
      leave or join, tags room requests with `requestId` (echoed by the server)
      so abandoned responses are ignored even after starting another room, and
      `DuoTimer` stops auto-resuming from profile presence after leaving. See
      `useGameSession.test.tsx`, `DuoTimer.test.tsx`, and
      `roomMembershipHandlers.test.js`.
- [x] **28. Refused New session keeps the current room** — Pressing “New
      session” used to leave the current room before asking for another, so a
      rate-limited or busy server dropped the user on Home with no room. It now
      asks for the new room directly, letting the server leave the old room (or
      any disconnected grace slot) only after accepting, and restores the
      current or held room if refused. See `DuoTimer.test.tsx`,
      `useGameSession.test.tsx`, and `abuseAdmission.test.js`.
- [x] **27. An unchecked friend is not called offline** — When the server could
      not read the friend list, or was too busy, it answered an invite's check with
      “nobody is online”, and the app said “Your friend may be offline”. It now
      says it could not check, and the app asks the user to try again.
- [x] **26. New session opens a new room** — With a room open, both buttons on
      Home did the same thing: “New session” went back to that room, like “Return
      to session”. It now opens a new room instead (updated in item 28 to keep
      the old room if the server refuses). See `new-session.spec.ts`.
- [x] **25. An invite link opens after a dropped connection** — A link sent just
      as the connection dropped was lost, and the friend stayed on “Setting up…”
      until they reloaded. `useGameSession` now sends it again on reconnect, the
      same way it already did for Focus. The server now closes a
      page's older connection, so its join cannot finish late. See
      `room-opening-recovery.spec.ts` and `abuseAdmission.test.js`.
- [x] **24. An interrupted join no longer uses up an invite link** — A join takes
      the link before it reads the database, and used to keep it if the user never
      got in. `settleShareInvite` in `server/session.js` now gives it back. The
      link also keeps working for the person it let in while they hold their seat,
      in case the reply never reached them. See `abuseAdmission.test.js`.
- [x] **23. Deleting an account cancels its unfinished joins** — A join that
      finished just after its account was deleted could still enter the room, and
      make it three people if someone had taken the freed seat. A create could
      open a room the same way. `removeUserFromLiveSessions` in `server/app.js`
      now abandons both, and ignores new requests while the account's
      connections close. A tab still signing in when the account goes is turned
      away too. See `abuseAdmission.test.js`.
- [x] **22. An interrupted join no longer blocks the retry** — A join holds a seat
      while it reads the database. If the connection dropped or the user left
      first, that held seat made their next join say "Session is full". A user's
      own overlapping joins now share one seat (`reservePlayerSlot` in
      `server/session.js`). A reconnecting player's seat is held too, so a third
      person can't take it while their old connection leaves. See `abuseAdmission.test.js` and `session.test.js`.
- [x] **21. No invite to a closed or full room** — `send_invite` in
      `server/socialHandlers.js` treated a closed room as no room and sent the
      invite anyway; it now refuses. It also checks for a free seat again after the
      friendship check. See `abuseAdmission.test.js` and
      `accountSocialHandlers.test.js`.
- [x] **20. No invite for a room the sender left** — The friendship check takes a
      moment, and leaving during it still sent the invite. `send_invite` in
      `server/socialHandlers.js` now checks again that the sender is in the room.
      See `abuseAdmission.test.js` and `accountSocialHandlers.test.js`.
- [x] **19. A stalled database no longer holds up Focus** — Opening or joining a
      room waits for the user's focus total, and that read had no time limit.
      `server/boundedFetch.js` now ends it after 5 seconds, like the sign-in
      check. The room opens with the total unknown, so the companion keeps the
      usual `grown` size. Joining through a friend's presence card also reads the
      friend list. That has the same limit on each read, and a list that cannot
      be read now says the server is busy, not that the room is private. Sending
      an invite says the same instead of "You can only invite friends". See
      `databaseTimeouts.test.js`.
- [x] **18. Focus no longer sticks on "Setting up…"** — Two causes. Leaving a
      room that was still opening and pressing Focus again was dropped as a repeat
      of the first request; `leave_session` in `server/app.js` now clears it. And
      a request lost to a dropped connection was never sent again, because there
      was no room to rejoin; `useGameSession.ts` now resends it on reconnect. See
      `abuseAdmission.test.js` and `room-opening-recovery.spec.ts`.
- [x] **17. Inviting an offline friend offers a link** — Invite used to open a
      room and then say the friend was offline, leaving the user alone in it.
      `sendInvite` in `useGameSession.ts` now asks the server first, over the
      existing `get_online_friends` event. For an offline friend,
      `InviteLinkDialog.tsx` offers a link, and a room opens only when the user
      asks for one. Copying is a separate tap because Safari can refuse the
      clipboard after a wait. See `offline-friend-invite.spec.ts`. Not checked in
      Safari or on a phone.
- [x] **16. Adding a friend works for a new user** — Four breaks found by driving
      the friends flow with two new accounts. The tag a new user saw and copied was
      the generated one, because each step of the onboarding save merged into the
      profile from the last render; `useAuth.ts` now merges into the latest profile.
      Retrying a failed first save claimed the username a second time and was
      refused; the form now shows the claimed tag. A search that found nobody showed
      a blank panel; it now says so, and accepts `@name#0000`. Invite only appeared
      on hover, so phones never showed it; it is always visible and 44px tall. See
      `useFriendSearch.ts`, `FriendsPanel.tsx`, `FriendsOnlineSection.tsx` and
      `friend-adding.spec.ts`.
- [x] **12b. Companion growth progress and larger levels** — Session controls
      and round recaps show private saved-focus progress, time to the next
      level, and a dismissible milestone after a confirmed completed save.
      Solo and duo focus count; thresholds remain 3 and 15 hours. All four
      companions grow from 7×5 to 11×8 to 15×12 cells at the same scene pixel
      size. Selection survives reloads per account. Failed reads preserve the
      visible stage, and queued saves refresh absolute totals without duplicate
      credit. Compact controls scroll above the standing characters. See
      `CompanionGrowth.tsx`, `useCompanionPreference.ts`, `server/companionGrowth.js`,
      and the authenticated `companion-growth.spec.ts` browser test. Production
      deployment and two-account visual approval remain release checks.
- [x] **12d. Companion accessories** — A sprout, a bow and a crown unlock at
      25 minutes, 3 hours and 15 hours of saved completed focus. That is the
      solo and duo total that already grows companions, so past rounds count
      on the first join. Free. The owner picks one or none under the pet
      picker; locked items stay focusable and say what unlocks them. The
      choice is saved per account in this browser and sent on create, join and
      reconnect. The server derives what is worn from that choice and the saved
      total: no new table or stored unlock. A failed read earns nothing and
      keeps what a known total already earned; a later good read puts the
      saved choice on. Partners and snapshots get only the worn accessory,
      never the choice or the total. `set_pet_accessory` is validated,
      membership-checked and limited to 20 a minute. Each accessory is drawn
      per stage at the scene's art pixel, sits on the skull of the resting
      pose between the ears, and rises until ears or horns hide under a
      quarter of it, so sprites grow upward and feet stay planted. See
      `shared/petAccessories.js`, `server/petAccessoryHandlers.js`,
      `lib/petAccessories.ts` and `PetAccessoryPicker.tsx`. Checked in local
      Chromium against a temporary preview route at desktop, phone and
      landscape sizes. Two real accounts and production remain release checks.
- [x] **12c. Shared garden per partner** — Milestones together grows a pixel
      garden for each partner from the completed duo rounds already loaded
      there: no new requests, writes, currency or penalties. Each saved round
      moves one of 33 flowers from sprout to bud to bloom, and a typed stage
      table adds stepping stones (6), a sapling (10), a pond (15), a shade tree
      (25), a bench (35), a blossom tree (50), a lantern (75) and butterflies
      (100). The garden grows taller instead of rescaling, at a 2, 3 or 4 px
      art pixel chosen by container width. It has a text description and a
      next-unlock hint. See `lib/sharedGarden.ts` and `SharedGarden.tsx`.
      Two-account visual approval remains a release check.

- [x] **15. Go again after a Pomodoro cycle** — After celebration, break, and
      the return animation, both players remain in their room at a ready state.
      Either can start another focus round with Go again; Flowmodoro keeps its
      open-ended cycle. See `server/phaseSequence.js`, `server/phasePetHandlers.js`,
      and `client/src/components/SessionHUD.tsx`. Live two-account verification
      remains on the release checklist.

- [x] **13-open. Break prop density** — this PR. The one sprite drawn a step
      above the scene, reviewed with the owner and **kept that way** rather than
      fixed: dropping it to `artPx` shrinks an approved visual by 25%, and
      redrawing the maps at more cells came out worse than the current art. It
      is a centred focal prop, not part of a world, so its density agrees with
      nothing on screen. What is pinned now is the relationship (it tracks the
      art pixel at both stops) instead of an open question. See item 13.
- [x] **3a. One palette** — PR #76. Every art colour now lives in
      `lib/palette.ts`; the generated material ramps were already what the
      character and scenery art ran on, so the work left was the curated props,
      the UI sprites, and the fixed avatar ink. The eight `HORIZON` colours were
      a second copy of each world's sky and are now derived. No value changed —
      `WorldDecorations.colors.test.tsx` snapshots all eight worlds and proves
      it. `paletteGuard.test.ts` keeps a new literal from creeping back in.
      **Not verified in a browser:** it is a no-op by construction, but nobody
      has looked at a screen.
- [x] **7b-bg. Backgrounds** — PR #37, **merged** (rebase, 12 commits).
      All eight worlds redrawn; every one renders at exactly one art pixel and
      the "known backlog" guard now asserts an empty list. Root cause was not
      draughtsmanship: the hill bands were `preserveAspectRatio="none"` on a
      `w-full` SVG, i.e. *stretched* to ~45x10 per pixel, and MountainDecor
      drew one map at scale 5/6/7/8 in one frame. lofi retired for grocery
      (migration 019). Owner reviewed on localhost: "acceptable".
- [x] **11. Server-set rotating themes** — PR #38, 6 commits. Hourly on the
      :30, derived from the clock in `server/rotation.js` +
      `client/src/lib/rotation.ts`, order reshuffled every 8 slots. The open
      question below is **answered**: kept at one hour (the owner's spec) and
      fixed the daily repeat with the per-cycle shuffle instead of changing the
      interval. Home's picker is now `WorldNowCard`.
- [x] **11b. Weather and ambient soundscapes** — client only. Each world's
      weather comes from `client/src/lib/atmosphere.ts`, a typed registry of
      setting, forecast odds and procedural sound layers. Weather is a pure
      function of world and 20-minute UTC slot, so both people in a room see the
      same rain, snow or fireflies with no server change; clocks a few seconds
      apart can disagree for those seconds at a boundary. Interiors never draw
      precipitation; they dim and, with sound on, hear rain against the glass.
      `WeatherLayer` sits under the characters and HUD, draws stepped
      whole-art-pixel tiles, and holds still for reduced motion and quiet focus.
      Ambient sound is opt-in per device and synthesised with Web Audio in
      `lib/sounds.ts`, under the existing mute; no files or network. Weather is
      on by default and can be turned off per device. **Not verified with two
      real accounts or on a phone**; checked in local Chromium against a
      temporary preview route. The window glass in the cafe and library still
      shows a clear sky while it rains outside.
- [x] **11c. Day and night, and rare moments** — client only, stacked on 11b.
      `lib/atmosphere.ts` adds a 24-minute day (one clock minute per hour) so a
      25-minute focus sees dawn, day, sunset and night. Tints are a linear curve
      of the UTC clock with 90-second turns, so both people see the same sky.
      Outdoor worlds get a sky gradient per tint, stars, the moon in the sun's
      place at night, and a wash over the scenery from `DAYLIGHT` in
      `lib/palette.ts`; cafe and library only dim, and the moon base and grocery
      stay as painted. Moments are rolled per 3-minute slot (one in three):
      shooting stars on clear nights, butterflies on clear days in the forest,
      and a rainbow in the six minutes after rain. Fireflies now wait for dark.
      Quiet focus and reduced motion hold moments back; the weather switch also
      turns the day off. `WeatherLayer` now sits above every decor layer, so
      near trees darken and take rain. Checked in local Chromium against a
      temporary preview route at fixed clock times, desktop and phone sizes.
      **Not verified with two real accounts or on a phone.** The cafe and
      library glass is painted, so it does not darken with the night, and the
      city keeps its painted dusk through the day.
- [x] **7b-char. Characters + pets onto `PixelSprite`** — PR #39, 6 commits.
      Owner reviewed on localhost: pets, walk and sitting all approved.
      Both sprites are layered string maps now (`lib/characterMaps.ts`,
      `lib/petMaps.ts`) composited by `lib/pixelMap.ts`. The avatar blinks;
      pets went 10×11 → 9×7 (0.46× a person → 0.29×). `darken()` is gone —
      see below. Outlines were left one prop away and deliberately not turned
      on; item 4 turned them on, the owner didn't like them, and they came back
      off. `PixelCharacter`/`PetCharacter` still accept the prop.
- [x] **7b-char-idle. Companion idle routines** — Idle companions now stretch
      and yawn, crouch and pounce, and doze with a whole-pixel breath, as well as
      the original blink and fidget. There are six drawn poses for each companion
      and growth stage, laid out side by side in `lib/petIdleArt.ts`, on the
      same grid, palette and ground row. `PET_IDLE_ROUTINES` in `lib/petIdle.ts`
      is the typed sequence: a glance between each longer routine, every pose
      held 150–1500 ms, and a 7–12 s rest between routines. Gating is unchanged
      (waiting, ready and break only; reduced motion and hidden tabs stop it;
      petting and walking interrupt at once). Checked with screenshots of every
      stage and pose from a temporary local route, on desktop and phone sizes.
      **Not checked with two real accounts or by the owner.** A sleeping pose
      still bobs with `pixel-idle` in waiting and ready, because `PetCharacter`
      applies that class to `idle`.
- [x] **2. Premium button on home is a no-op** — PR #40. Wired through, and
      premium is now *grantable at all*: `claim_premium` (migration 020) turns
      it on free in exchange for the OAuth-confirmed email. Feature list is
      down to what exists. Stripe seam is `client/src/lib/billing.ts`.
      **Migration 020 must be applied before the deploy**, or the button
      raises `function claim_premium does not exist`.
- [x] **4. Contact shadow** — PR #41. `PixelSprite` has had an outline pass
      and `Grounded` a contact shadow since #37; what was missing is that
      `GameWorld` draws the characters itself and passed neither, so the two
      things the scene is about were the only two hovering. Shadow extracted
      to `components/ContactShadow.tsx` so the scenery and the characters
      share one recipe.
      **Outlines were tried on the characters and taken back off** at the
      owner's call, 2026-08-15 — see below.
- [x] **4b. Companions play together** — In a connected duo where both
      people have a companion, the pets occasionally head a little pixel ball
      back and forth in the lobby, ready and break phases, using their existing
      jump cycle. No socket traffic: both viewers derive the same games and the
      same initiator from the sorted player IDs and 40-second wall-clock slots,
      so the mirrored views agree. Reduced motion, a hidden tab, a phase or pet
      change, a disconnect or any reaction stops the game, and a missed game is
      never replayed. The ball is `aria-hidden`, ignores taps, stays on the
      scene's art pixel and below the midline (`lib/companionPlay.ts`,
      `hooks/useCompanionPlay.ts`, `components/CompanionPlay.tsx`; 2026-12-18).
      Two-account browser play against a live server was not checked.
- [x] **12. Pets level up and grow** — PR #42. Derived from completed focus
      (`server/petLevel.js` + `client/src/lib/petLevel.ts`, 3h / 15h), same
      two-copy pin as the rotation. Growth is more cells at `ART_PX`: young
      7×5, grown 9×7 (today's art), full 11×9. Stage travels in the slot as
      `petStage`; a client-sent value is ignored. Per user, not per pet.
      Premium stays the pet gate. **Not verified in a browser.**
- [x] **10. Launch surface** — PR #43. `metadataBase` is `https://duodoro.live`,
      so the generated OG/Twitter image is an absolute URL; the extra period
      on the tagline is gone; the duo mark is charcoal/paper instead of
      Tailwind emerald; the install splash uses `#171411` instead of gray-900.
      Copy and colours live in `client/src/lib/site.ts`.
- [x] **8. Emoji purge** — PR #44. `PetPicker` draws `PetCharacter`; friend
      rows and session history use `WorldThumb` (`WorldThumbnail` in a chip);
      PremiumModal opens on a cat instead of 🐾. The emoji fields on
      `PET_OPTIONS` and `WORLDS` went with them. **Not verified in a browser.**
- [x] **9. Pixel-ify the chrome** — this PR. Timer is Pixelify (`font-display`),
      HUD card is a chunky square (`border-b-4`, no blur), icons use square
      caps, waiting slot is a person-sized square, close buttons are
      `CloseIcon`. Root `README.md` covers what the product is and that git
      starts 2026-02-26. **Not verified in a browser.**

## ⚠️ Corrections to this file

Three "defects" originally listed under item 7 were checked against the source
and are **not real**. They have been struck out below. Verify before fixing:

- **Eye centring** — claimed `anime`/`sleepy` centre on 7.5. They don't: the head
  spans columns 3–12, so the axis is 8, and all three styles sit on it. **Now
  enforced** rather than argued — `characterMaps.test.ts` asserts the eye
  midpoint is 8 and that rows 3–11 are shape-symmetric, for every style.
- **"long" hair identical to "bob"** — the *front* layer is identical, but the
  back layer draws side drapes for `long` only (`lib/characterMaps.ts`,
  `HAIR_BACK`). Same fringe, longer sides: reasonable design, not a bug. Also
  enforced now — `characterMaps.test.ts` asserts the two share a fringe and
  differ overall.
- **PALM crown misaligned** — the crown and the trunk's *top* are both centred on
  column 7. The trunk then leans right by design over rows 5–10, which is what
  palm trunks do. Comparing the crown to the trunk's base and calling the
  difference an error mistakes the curve for a defect.

Partially true: **MOON** has **2** always-empty trailing columns, not 3. Cosmetic
bounding-box looseness — `right-[8%]` is off by ~10px at `scale={5}`. Left alone
deliberately; trimming moves the moon and there's no way to check the result
without looking. MOON's *two different palettes* are two different worlds' moon
tints (warm yellow vs lavender) — intentional, not a duplication bug.

---

## 1. De-blur the pixel art  ·  ~30 lines, mechanical, one sitting

Non-integer rotation and sub-pixel positioning resample hard edges into grey
fringe. This is why sprites look blurry **despite** `shapeRendering: crispEdges`
— the renderer is fine, the transforms aren't.

- `client/src/app/globals.css:112-133` — remove the ±1° `rotate()` from the
  character keyframes and the fractional `scaleY(1.05 / 0.92 / 0.96)`. Replace
  squash-and-stretch with integer `translateY` steps.
- `client/src/components/GameWorld.tsx:87` — the ±10° controller swing. Use a
  1-pixel horizontal shuffle or `scaleX(-1)` instead.
- `client/src/hooks/useCharacterPosition.ts:31` — returns
  `calc(${focusProgress * 42}% + 8px)`, animated on `left`, so the sprite sits
  on a fractional pixel and shimmers for the whole focus phase. Move to
  `transform: translateX()` on rounded integer px.
- `client/src/components/GameWorld.tsx:216,249` — `bottom: "calc(19% - 4px)"`,
  also fractional.
- Delete the dead `.pixel-sprite` class (`globals.css:93-96`, zero usages) and
  the no-op `imageRendering: "pixelated"` on `<svg>` elements
  (`PixelCharacter.tsx:220`, `PetCharacter.tsx:179` — it only affects rasters).

**Highest visual-impact-per-line in the codebase.** Do this first.

---

## 2. Premium button on the home screen is a no-op  ·  SHIPPED — PR #40

- `client/src/components/HomeDashboard.tsx:212-219` —
  `onClick={() => setProfileMenuOpen(false)}`. Closes the menu, does nothing
  else. `HomeDashboard`'s props (`:23-40`) have no premium callback at all;
  `DuoTimer` never passes one.
- `client/src/components/SessionTopBar.tsx:43,152-159` — wires it correctly.
  So the in-session path works and the *home* path silently dies. Home is the
  primary monetization surface.
- `client/src/components/PremiumModal.tsx` — the feature list is still mostly
  fiction. "Unlock all world themes" was removed in PR #38 (the rotation left
  nothing to gate). Remaining: "Focus stats & session history" while
  `StatsPanel`/`StatsScreen` are open to all; "Friend session notifications"
  while the Notification API appears nowhere in the codebase; "Exclusive
  premium character skins" while there are none. Only pets are actually gated
  (`PetPicker.tsx:20,34`).

**Shipped in #40.** `onOpenPremium` threaded through, list trimmed to the one
true item, and the bigger thing the audit missed: premium was not merely
unsold, it was **ungrantable**. `is_premium` defaults false, migration 010
revoked the client's write, and nothing else ever set it — so it was false for
all 10 users and pets had never been reachable by anyone, premium or not.

The owner's call was to give it away for a confirmed email address until there
are enough users for Stripe. No confirmation email is sent: all 10 users signed
in with Google or Discord, so `email_confirmed_at` is already set, and our own
link would re-verify something already verified while needing an email provider
this project doesn't have. `claim_premium` reads the address from `auth.users`
inside a `SECURITY DEFINER` function, so the client can't assert it.

Worth being explicit: **this is not a paywall.** Any authenticated user can call
the RPC and get premium. That is the intent until Stripe lands — see
`client/src/lib/billing.ts` for what that will need.

---

## 3. One palette + one pixel unit  ·  SHIPPED (3a + 3b)

The original claim was **146 hardcoded hex literals** in `client/src` against
17 theme tokens, drawn from three different published design systems. All three
of those sources are now gone:

- ~~`PetCharacter.tsx:23-37` — the most-copied Coolors palette, verbatim~~ —
  **gone in PR #39.** Pet colours are one base per animal with `shade()`
  deriving the rest. Characters likewise.
- ~~`lib/uiSprites.ts:16,25` — a *different* Coolors set~~ — **gone in this PR.**
  The four UI palettes moved into `lib/palette.ts` with every other colour.
- ~~`WorldDecorations.tsx` — 77 of the 146~~ — **gone in this PR.** The prop
  palettes (planet, palm, umbrella, bookshelf, lamp, cup, machine, fridge,
  crate, checkout, aisle sign, batten) are curated constants in `palette.ts`;
  the ambient washes (`GLOW`), the café interior (`CAFE_ROOM`) and the water
  (`SEA`) are named groups there too. `Ridge`/`Skyline`/`Shelving` use `INK`
  for their hard blends instead of `"#000000"`.
- `client/src/app/globals.css:10-49` — the warm-paper/charcoal theme tokens.
  Unchanged and deliberately not art: these are UI chrome, not the scene.

**3a — DID NOT go to a Lospec ramp.** `palette.ts` generates its ramps from
one rule (hue rotates toward the ambient shadow as a colour darkens, toward the
light source as it lightens) rather than importing Sweetie-16 or Apollo. That
was a deliberate call: a ramp copied from memory is a ramp nobody verified, and
the generated ramps are already what the character and scenery art is built on.
Swapping to a published ramp later means replacing constants in that one file.
The individual props that are not a material family are curated by hand at the
bottom of the same file, described there.

What "one palette" means now, and is enforced:
- `lib/palette.ts` is the only file that names an art colour.
  `paletteGuard.test.ts` fails if any other non-test source file contains a
  hex, with a short allowlist for UI chrome, brand marks, and data that *is*
  the colour (`avatarData.ts`'s avatar choices and per-world skies;
  `StickyNote`'s note colours).
- A world's sky is `skyStops` + the index of the horizon stop in
  `avatarData.ts`; the CSS gradient and the `HORIZON` distance-blend colour are
  derived from that one list. They used to be written down separately in two
  files and could drift.
- `WorldDecorations.colors.test.tsx` snapshots every colour each world paints.
  This PR's consolidation is A/B proven colour-neutral against the previous
  commit because of it, and a later deliberate recolour has to update it.

*Caveat, still true:* existing users have literal hexes in
`profiles.avatar_config`, so changing `SKIN_COLORS`/`HAIR_COLORS`/
`OUTFIT_COLORS` leaves them permanently off-palette without a nearest-colour
snap on load or a one-time SQL update. This PR changed no avatar colour, so
nobody is off-palette yet; it only decides where a future recolour goes.

**3b — DONE in PR #36, but only half of what this said.** `lib/scene.ts` now
exports `GROUND` and `ART_PX`; characters and pets are on `ART_PX`; `GROUND`
was six literals across three files, not two.

**The density collapse is not mechanical and has moved to 7b.** A sprite's
apparent pixel size *is* its scale, so a 16-cell map at `ART_PX` is a 48px
mountain, not a small-pixelled 128px one. Collapsing the scenery onto one unit
either shrinks it by half to two-thirds, or means redrawing every map at more
cells. Cost table is at the top of `WorldDecorations.tsx`; the worst is
`MOUNTAIN` at 43×27 cells instead of 16×10. **Superseded in practice:** PR #37
paid this off by redrawing every scenery map at more cells; every decor sprite
now renders at `ART_PX` and `WorldDecorations.test.tsx` asserts one density per
world with an empty exemption list.

Also corrected while doing it: the `calc(19% - 4px)` was not "people stand 4px
into the dirt". `bottom` positions the wrapper, and the wrapper's bottom edge
was the *name tag* — so characters floated a label's height **above** the
horizon while trees stood on it. Fixed by taking the tag out of flow. This is
part of item 4's "everyone appears to hover"; the contact shadow, since done,
was the rest.

---

## 4. Contact shadow  ·  SHIPPED (outline reverted)

**Shipped:** every grounded sprite, characters and pets included, now has a
one-art-pixel contact shadow from the shared `ContactShadow` component. That
half of this item was the "everyone appears to hover" complaint and it is done.

**Reverted:** character outlines. They were turned on across all eight worlds
and the owner didn't like the look. Taken back off 2026-08-15; `keylineOn()`
went with them. The scenery keeps its own keylines — those shipped in #37 and
were reviewed and accepted then.

Worth being straight about where this came from: **the owner never asked for
outlines.** It was written into this file by an earlier audit and got built
because the file said to. That is the failure mode the corrections section at
the top exists for — except here the *diagnosis* was right and the
*prescription* was too broad.

**The problem the outline was for is real and is now unsolved.** Contrast of
the worst-case hair colour against the sky at head height, measured:

| world | sky at head | worst hair | contrast |
|---|---|---|---|
| space | `#130840` | Black `#1A1A1A` | **1.06** |
| city | `#16213e` | Black | **1.09** |
| library | `#5d4037` | Brown `#5C3317` | **1.16** |
| grocery | `#cdd4cc` | Blonde | 1.47 |
| beach | `#FFD166` | Blonde | 1.54 |
| cafe | `#e8d5b7` | Blonde | 1.55 |
| forest | `#AEE5D8` | Blonde | 1.59 |
| mountain | `#E0F0FF` | Blonde | 1.91 |

1.00 is invisible. On Space a black-haired avatar's head is at 1.06 against the
air behind it — not a matter of taste, the head is genuinely not there.

Options if it is worth fixing later, cheapest first:

- **Outline on the three dark worlds only.** The five light worlds sit at
  1.47–1.91, low but readable; the outline bought nothing there and cost the
  look everywhere. `keylineOn()` is in this branch's git history.
- **Lift the sky's bottom stop** on space/city/library so the air behind a head
  is lighter. Changes the mood of worlds the owner already approved.
- **Rim-light the head only** — one lighter row along the top of the hair.
  More drawing, no border.
- **Leave it.** Three of eight worlds, two of six hair colours. Real, narrow.

---

## 5. Mobile game screen  ·  SHIPPED — PR #31

- `client/src/components/DuoTimer.tsx:339` — game screen is `h-screen` +
  `overflow-hidden`. On iOS Safari `100vh` exceeds the visible viewport, so the
  bottom of the HUD — including **end session** and **leave session**
  (`SessionHUD.tsx:269-282`) — sits under the browser toolbar, and
  `overflow-hidden` means you cannot scroll to reach it.
- `client/src/app/layout.tsx:48` — `viewportFit: "cover"` is set but there is
  **not one** `env(safe-area-inset-*)` anywhere in `client/src`. Top bar runs
  under the notch, bottom under the home indicator.
- In landscape the HUD card is taller than the viewport and covers the scene
  entirely.
- `client/src/components/GameWorld.tsx` — zero responsive breakpoints, sprites
  at fixed CSS px, so characters are the same 48px on a 360px phone as on a 27"
  monitor. The responsive-sprite half wants item 3b done first.
- `client/src/components/HomeDashboard.tsx:297` — 8 worlds in `grid-cols-4`
  gives 48px-tall thumbnails on a phone.

`Button.tsx` and `AvatarCreator.tsx` already show the touch-target pattern
(`w-11 h-11 sm:w-7 sm:h-7`) — extend it to the HUD.

---

## 6. Silent failures read as data loss

- `client/src/lib/useStats.ts:118-120` — catches every RPC failure into
  `console.error` and leaves the snapshot `EMPTY`.
  `HomeDashboard.tsx:264-270` then renders "Total 0m / This Week 0m / Streak 0d"
  — pixel-identical to a brand-new account. A returning user with a 40-day
  streak and one failed request sees their whole history apparently erased, with
  no error anywhere. `fetchStats(true)` already supports forcing, so a retry is
  cheap.
- `client/src/hooks/useAuth.ts:201-209` — `saveAvatar` never checks the update
  result, yet still calls `setMyAvatar`, caches to localStorage and advances to
  home. A failed write looks like success until you open another device.
  **Fixed in #32; now tested** — `useAuth.mutations.test.tsx` pins the error and
  zero-row-refusal cases (PR #78).
- `client/src/components/DuoTimer.tsx:245-248` — the `display_name` update
  ignores `error` entirely. Contrast `:225-241`, which handles `claim_username`
  errors properly — the pattern is known, just not applied.
- `client/public/sw.js:1-16` — a deliberate no-op passthrough with no app-shell
  cache. An **installed** PWA with no network shows the browser's offline error
  page rather than a Duodoro screen. Cache a minimal shell; never cache socket
  or RPC responses.

Related convention already in CLAUDE.md as of #29: check `error` on reads, not
just writes. This item is the rest of that sweep.

---

## 7. Redraw the scale hierarchy + characters onto `PixelSprite`

The genuine art labour. Deliberately last so it lands on a finished system.

**Scale (judgment):** 3b did not enforce one density on the scenery — it could
not, see above — so 7b now owns both the redraw *and* the collapse. Depth has
to come from sprite *dimensions in art pixels*, not px-per-pixel. Character is
16×24 at `ART_PX` = 48×72px, therefore today:

- a pine tree (`PINE` 12×14 @ scale 4, `WorldDecorations.tsx:463`) is 56px —
  **shorter than a person**, with 33% bigger pixels
- a skyscraper (`BUILDING_TALL` 9×16 @ scale 3, `:597`) is 48px — two-thirds a
  person's height
- a mountain (`MOUNTAIN` 16×10 @ scale 8, `:635`) is 80px — **11% taller than a
  human**
- ~~pets are 20px with pixels ⅔ the character's~~ — **density fixed in PR #36**,
  ~~but they are now 30×33, i.e. a cat 0.46× a person's height~~ — **size fixed
  in PR #39**: redrawn at 9×7, so 27×21 px, 0.29× a person. `size` stayed at
  `ART_PX`

A 16-px-tall person needs a ~28px tree, ~60px tower, ~40px mountain range, plus
explicit far/mid/near variants differing by *value*, not scale.

**Characters (judgment):** `PixelCharacter.tsx` (338 lines) and
`PetCharacter.tsx` (187 lines) are ~90 literal `<rect x= y=>` elements with
inline coordinates — they do **not** use `PixelSprite`. So the two sprites users
look at most can't be palette-swapped, outlined, blinked or given a second idle
frame without editing numbers by hand. Rewrite as layered string maps (`base`,
`hair-back`, `hair-front`, `eyes-open`, `eyes-shut`, `outfit`).

Latent bugs to fix while redrawing:

- ~~`PetCharacter.tsx` cat/rabbit clipped foot~~ — **fixed in PR #33.** Both drew
  a leg at row 10 inside a 10-row viewBox, so each walked on one leg, alternating
  which. All four pets now share an 11-row grid.
- ~~eye centring~~ — **not a real defect.** See corrections at the top.
- ~~`long` hair identical to `bob`~~ — **not a real defect.** See corrections.
- ~~`darken(skinColor, 0.08)` is a naive RGB multiply~~ — **fixed in PR #39.**
  Confirmed: it shifted the deepest skin by 0.016 lightness against 0.071 for
  the palest. `shade()` in `palette.ts` drops lightness by a fixed amount while
  holding chroma; `flush()` derives blush from the skin. Two earlier
  implementations each fixed half of it — blending toward a fixed dark tone
  leaves near-black hair *lighter* than its shadow, and holding HSL saturation
  turns pale skin pink. Both are regression tests now.
- ~~`CUP_PALETTE` H identical to C~~ — **fixed in PR #33**, handle now uses the
  saucer shade.
- ~~`PALM` crown misaligned~~ — **not a real defect.** See corrections.
- `MOON` — 2 always-empty trailing columns. Cosmetic; see corrections.

~~Then add a blink frame every 4–6s and a 2-frame idle.~~ **Blink shipped in
PR #39** (4–6.5s, jittered, 130ms, off under `prefers-reduced-motion`). The
2-frame idle did *not*: `pixel-idle` still carries the whole motion, and a
second body frame on top of it looked busy in the static dump. Worth trying
once someone has watched the current version move.

`PixelCharacter` and `PetCharacter` still accept an `outline` prop and nothing
passes one. That is now deliberate rather than pending — see item 4: it was
turned on across all eight worlds, reviewed, and reverted. The prop stays
because the dark-world legibility problem it was for is real and unfixed, and
a per-world outline is the cheapest way back.

---

## 8. Emoji purge  ·  SHIPPED — this PR

`lib/uiSprites.ts:3` says sprites exist for "anywhere an emoji would break the
pixel-art look" and `Icons.tsx:1` says the set "replaces emoji in UI chrome" —
yet those replacements were unused:

- ~~`PetPicker.tsx` 🐱🐶🐉🐰/🔒~~ — `PetCharacter` at grown, `LockIcon` when
  gated.
- ~~`FriendsPanel` / `FriendsOnlineSection` world emoji~~ — `WorldThumb`, a
  sized `WorldThumbnail`. Same swap in `StatsPanel` / `StatsScreen`, which
  had a three-world emoji table and fell back to 🌍 for grocery/library/cafe.
- ~~`PremiumModal` 🐾~~ — a cat. The old feature-list emoji died in #40 with
  the fiction; this was the last one.

The `emoji` field on `WORLDS` and `PET_OPTIONS` had no remaining callers and
came off. Close buttons still used ✕; that moved to item 9.

**Not verified in a browser.**

---

## 9. Pixel-ify the chrome  ·  SHIPPED — this PR

~~The timer — the largest element in the product — was Geist Mono
(`SessionHUD.tsx`) while Pixelify Sans was already loaded.~~ `hud-timer` is
`font-display`. The HUD card dropped `rounded-2xl backdrop-blur shadow-xl`
for a square `border-2 border-b-4`. Status dots and `Button` sizes lost their
pills. Icons use `strokeLinecap: "square"` / `miter` instead of Feather
rounds. The waiting slot is a person-sized square (`CHAR_W × CHAR_H` at
`ART_PX`), not a dashed circle with "?". Close controls use `CloseIcon`.

A root `README.md` now describes the current product (rotating worlds, email
premium, growing pets) and that git starts on 26 February 2026. The
create-next-app stub in `client/README.md` is a pointer to it.

**Not verified in a browser.**

---

## 10. Launch surface  ·  SHIPPED — PR #43

- ~~no `openGraph.images` and no `metadataBase` → every shared link renders a
  blank card~~ — `metadataBase` is `https://duodoro.live`; `app/opengraph-image.tsx`
  (and `twitter-image.tsx` re-exporting it) is the card. Next fills
  `og:image` from the file convention.
- ~~`app/layout.tsx:40` — typo: `"Focus together, anywhere.."`~~ — one period,
  and the string lives in `lib/site.ts` so layout, the OG alt text, and the
  manifest cannot drift.
- ~~`public/icon.svg` is a placeholder: two white circles on emerald `#10b981`~~
  — same duo mark (two people), now charcoal `#171411` and paper `#f3ede1`.
  `apple-touch-icon.svg` matches, without a rounded rect so iOS does not
  double-round.
- ~~`manifest.webmanifest` sets `theme_color: "#111827"`~~ — `app/manifest.ts`
  reads `DARK_BG` from `lib/site.ts`, same value as the dark viewport
  `themeColor`. The static JSON in `public/` is gone so there is not a second
  copy to forget.

**Not verified:** crawlers (iMessage, Slack, Twitter) have not been shown a
deployed card. The unit tests pin the copy, the origin, and the colours;
whether the PNG *looks* right needs an owner's eye on `/opengraph-image`.

---

## 11. Server-set rotating themes  ·  SHIPPED — PR #38

The owner's call, 2026-08-12: model the theme the way PEAK models its mountain
— one world, chosen by the server, the same for everybody, rotating on a clock.
Home loses its world picker entirely; you press **Focus** and the theme is
whatever the world is currently on.

**Rotation:** every hour, on the **:30**. Not on the hour — the offset is the
point, so the change doesn't land at the same moment as everyone's o'clock
pomodoro boundary.

**Derive it, don't store it.** The active world must be a pure function of wall
clock, so every server instance, every client and every late joiner agree
without coordination and without a round trip:

    index = floor((Date.now() - THIRTY_MIN) / ONE_HOUR) % VALID_WORLDS.length

No DB row, no timer, no broadcast needed to *know* the theme. Nothing to drift,
nothing to resync after a restart — which matters because all session state is
already in memory and dies with the process.

**A session keeps the theme it started with.** Rotation applies to *new*
sessions only. Swapping the scene under two people 20 minutes into a focus
block is a worse experience than a slightly stale theme, and it would also make
`sessions.world_id` ambiguous for the history rows.

Changes this needs:

- `server/index.js:463,492` — `create_session` currently takes `world` from the
  client and validates it against `VALID_WORLDS`. It should stop accepting the
  field and assign the derived one. The validation disappears with the input.
- `client/src/components/HomeDashboard.tsx:297-315` — the 8-world `grid-cols-4`
  picker goes. Replaced by one Focus button; showing "next theme in MM:SS"
  is free, since the client can derive it with the same function.
- Put the derivation in one shared place. It cannot be imported across the two
  packages (`client/` and `server/` are independent npm packages with their own
  lockfiles) so it will be duplicated — keep both copies next to a comment
  naming the other, and cover both with the same table of timestamps.
- `sessions.world_id` and `sessions_world_check` (migration 008) are unaffected;
  the value is still one of the eight. `profiles.current_world_id` likewise.
- Item 2's `PremiumModal` copy must lose "unlock all world themes" — with
  server-set themes there is no per-user world choice left to gate.

~~**Open question for the owner:** eight worlds at one hour each is an
eight-hour cycle, so someone who always focuses at 9am sees the same world
every day.~~ **Answered in #38.** Kept the hour and the :30 as specified, and
shuffled the *order* per cycle instead of changing the interval. A cycle is
still all eight worlds, so the "see everything in eight hours" property holds,
but which eight-hour permutation you get depends on the cycle number — so 9am
moves. A fix-up stops a cycle opening on the world the last one closed with.
Verified uniform across positions over 80k cycles (±2% of 1/8) with zero
boundary repeats.

**What actually shipped, beyond the design above:**

- The shuffle uses an integer hash (`Math.imul` + xor-shift), *not* the
  `Math.sin` seeding in `lib/terrain.ts`. ECMA-262 doesn't require
  transcendentals to be bit-identical across engines; a 1-ULP difference moves
  a rock in the scenery but would put the client and server in different
  worlds.
- `send_invite` also stopped trusting a client-sent `worldId` — the server
  reads it off the session. It was relaying an attacker-controlled world label
  into a full-screen popup on someone else's machine.
- `VALID_WORLDS` is gone from `server/index.js`; `ROTATION_WORLDS` is the one
  list.
- `server/createSession.test.js` is the package's first handler-level test —
  boots the real server on an ephemeral port over a real socket. `PORT=0` works
  now because the boot log prints the *bound* port.

**Not verified:** nothing here has been looked at in a browser. Worth checking
by eye — the countdown ticking on home, and that a session left open across a
:30 keeps its own world rather than swapping under you.

---

## 12. Pets level up and grow  ·  SHIPPED — PR #42

The owner's call after previewing #39: pets earn levels and get **bigger** as
they level. A companion that visibly changes because of hours you actually put
in is the first thing in the product that rewards returning, and it lands on a
pet system that is now cheap to extend.

**Growth is redrawn maps, not a scale multiplier.** This is the whole design
constraint and it is not negotiable — it is the same lesson as the density
collapse in 3b/7b. A sprite's apparent pixel size *is* its scale, so rendering
the 9×7 cat at `size={4}` is not a bigger cat, it is the same cat with bigger
pixels next to a person whose pixels didn't change. Growth means a map with
*more cells* at the same `ART_PX`. Budget three sizes:

| stage | cells | px at ART_PX | vs. a person |
|---|---|---|---|
| young | 7×5 | 21×15 | 0.21× |
| grown (current art, item 12b) | 11×8 | 33×24 | 0.33× |
| full (current art, item 12b) | 15×12 | 45×36 | 0.50× |

Three maps per pet × four pets = twelve, plus two walk frames each. That is the
real cost of this feature and it is mostly drawing. Item 12b increases the
original 0.29×/0.38× sizes at the owner's request, stopping at half the avatar's
height so each level reads clearly without changing art pixel density.

**Derive the level, don't store it.** Same instinct as the rotation (item 11)
and for the same reason — a stored counter is a thing to migrate, resync and
reconcile, and it can disagree with the history it is supposed to summarise.
Total focus minutes already exist in `sessions`/`session_participants`, and
`lib/useStats.ts` already reads them. `level = f(totalFocusMinutes)` needs no
new column, cannot drift, and is automatically right for existing users on the
day it ships — everyone's back catalogue counts.

**What actually shipped, settling the open questions:**

- **Per user, not per pet type.** One number, the `sum(actual_focus)` that
  already exists. Switching cat → dog keeps the size.
- **Partner sees the same animal.** `petStage` travels in the slot;
  `buildSyncPayload` / `player_joined` / `pet_changed` carry it.
  Item 12b sends saved totals privately to their owner for progress; partner
  snapshots still omit totals. A client-sent stage is ignored, same as `world`.
- **Thresholds:** young → grown at **3 hours** (10800 s), grown → full at
  **15 hours** (54000 s). First change is inside a week of two 25-minute
  sessions a day. Both packages pin the same table of seconds.
- Companion access is free; the internal premium field is a legacy name.
- Item 12b refreshes absolute saved totals after successful completed saves,
  including queued retries. Pending/unconfirmed saves do not grant growth.
- Item 12b redraws grown/full maps in `lib/petMaps.ts` with more cells.
  `size` remains the responsive scene art pixel.
- A missing `petStage` (older server) renders as grown, so a client-first
  deploy does not shrink every pet to young.

**Follow-up, shipped after #42:** the focus total is one RPC
(`total_focus_seconds`, migration 021, service_role only) instead of a
PostgREST select of one row per completed session summed in
`server/focusTotal.js`. The old read grew with a user's history, ran on every
create and join, and was silently truncated by the project's API "Max rows"
setting — at the 1000-row default that is ~400 hours, far past the 15-hour
`full` threshold, so it could not have changed anyone's stage. This is
efficiency and hygiene, not a bug that was biting.

**Current verification (item 12b):** a local authenticated browser test captures
all three cat stages on desktop and all four fully grown companions on a phone.
Geometry and palette tests cover every map. Production two-account behavior and
the owner's visual approval remain release checks.

---

## 13. Mobile sprite scaling  ·  SHIPPED (PR #47; break prop decided 2026-09-14)

The scene is a full-bleed background, so a 16x24 character was 48x72 CSS px on
a 360px phone and 48x72 on a 27" monitor. `artPxFor(width, height)` picks
between `ART_PX` (3) and `ART_PX_COMPACT` (2) off the measured scene box, and
`ScenePixel` publishes it so the whole frame moves together — characters, pets,
contact shadows, terrain bands and all eleven decor components.

- **Two stops, both whole numbers.** `ART_PX * 0.75` would put every sprite on
  a fractional pixel, which is the blur this art cannot survive.
- **Thresholds are the ones already in the codebase**: 640 (Tailwind `sm`) and
  520 (the `max-height` query in `globals.css`). The height clause is what makes
  landscape work.
- **An unmeasured box answers desktop.** 0 is what the first frame, jsdom and a
  server render all report.
- `HeroScene` and `AvatarCreator` are deliberately left out: their boxes are
  cards, not viewports, so a 224px-tall card would read as a phone on every
  screen.

**Decided — the break prop's density, 2026-09-14. Keep it one step above the
scene.** `BreakOverlay` has drawn at a hardcoded `scale={4}` against a scene at
3 since long before this PR, and nothing caught it because `GameWorld`'s
density tests only ever looked at the character and pet maps. It now tracks the
scene one step above it (`useArtPx() + 1`), and that is now a decision rather
than an open question.

Both fixes were built and reviewed with the owner:

- **Drop it to `artPx`** — one line, provably one density, shrinks an approved
  desktop visual by 25% (controller 48→36px, cup 32→24px). Ranked below the
  current look.
- **Redraw the maps at more cells** — `CONTROLLER` 16×8 and `CUP` 11×7, which
  hold 48×24 and 33×21 at `artPx`. Drawn, rendered, and rejected: it read worse
  than the current art.

Kept because the prop is a centred focal element on a break screen, not part of
the world. The nineteen scenery sprites had a real defect — two densities in one
frame, compared side by side against a person standing on the same ground. This
one is alone in the middle of the screen with nothing at its scale to disagree
with. `GameWorld.test.tsx` pins the *relationship* (tracks the scene at both
stops) rather than a literal, so a future change to the art pixel carries it.
**Never** fix it by scaling the small map up — that is the same picture with
bigger pixels, which is what the redraw option was for.

**Not verified:** nothing here has been looked at in a browser. The compact
scene in particular needs an owner's eye on a real phone — the tests prove one
density and whole numbers, not that a 32x48 character still reads.

---

## Also worth knowing

- **Free assets:** palettes yes, sprites no. A Lospec ramp is zero bytes, no
  licence risk (CC0 needs no attribution), and hands you the hardest thing to do
  without training. CC0 sprite tilesets are cheap and tiny too, but the avatar
  recolours at runtime from user-chosen hex, which a flat PNG can't do without
  canvas tinting — and dropping an asset artist's characters next to hand-coded
  scenery trades "inconsistent within one style" for "two styles".
- **There are no image assets at all.** `client/public/` holds six SVGs, five of
  which are untouched Next.js starter files (`file.svg`, `globe.svg`,
  `next.svg`, `vercel.svg`, `window.svg`). Every pixel is generated at runtime.
  Nothing mangled the art — there was never an art *system*.
- **Accessibility:** 12 `aria-*` attributes total across ~85 buttons, with
  icon-only controls unlabelled.
- **Test coverage:** ~~`useAuth.ts` is 234 lines gating every screen transition
  and has no tests.~~ **Covered in this PR.** 24 tests across
  `useAuth.bootstrap.test.tsx`, `useAuth.profile.test.tsx`,
  `useAuth.presence.test.tsx` and `useAuth.mutations.test.tsx`, on a shared
  fake in `useAuth.testkit.ts`. Writing them found a real latent bug —
  `refreshProfilePresence` never returned the profile it was typed to return —
  which is fixed in the same PR. The remaining untested hook surface is small;
  the next coverage gaps are the screens, not the hooks.
- **Unverified in the browser:** everything from PRs #26–#30. #35/#36 were
  checked by hand on localhost 2026-08-12 — characters no longer float, walk
  reads clean; pets and the jump/float/controller keyframes were *not* looked
  at (pets are premium-locked, the rest need a two-account session). Still
  worth checking: tick a partner's shared goal and confirm the "✓ by" byline
  sticks; mute mid-jingle then reload; background a session tab 90s and
  confirm you're still in it.
