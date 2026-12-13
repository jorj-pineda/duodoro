# Realtime observability

The Render realtime process writes one JSON object per application log line.
This is intentionally vendor-neutral: Render can retain and forward stdout and
stderr without the application taking a dependency on a monitoring SDK.

## Privacy boundary

Application logs must not contain raw account IDs, socket IDs, session IDs,
display names, email addresses, bearer tokens, authorization headers, or event
payloads. `server/observability.js` recursively removes fields with those names.
Use `correlationRef()` when events need to be connected across a room, socket,
or account; it emits a stable 12-character SHA-256 reference instead of the
source identifier. Error records include type, database/API code, and HTTP
status, but never `error.message`, which may contain private database detail.

Do not call `console.log`, `console.warn`, or `console.error` directly in server
code. Add a named event through the shared logger and use fixed, low-cardinality
values for outcomes and reasons.

## Probes

- `GET /health` is process liveness only. It does not contact Supabase and
  returns `200 {"ok":true}` whenever Express can answer.
- `GET /ready` is traffic readiness. In production it calls the service-role-only
  `total_focus_seconds` function for the zero UUID, without reading any user's
  history. This catches a reachable database configured with an anon key. The
  probe is cached for five seconds and bounded to two seconds.
  It returns 200 with `database: "ready"`, or 503 with
  `database: "unavailable"`. It never returns the upstream error.
- Without Supabase configuration, local/test mode returns 200 with
  `mode: "development"` and `database: "disabled"`.

Render's health check should continue using `/health` so a transient database
incident does not create a restart loop. Deployment verification and an uptime
monitor should check `/ready` as well.
`.github/workflows/production-check.yml` does this once a day and fails when the
database is unreachable, for example because the free Supabase project paused.

## Signals

The most important events are:

| Event | Meaning |
| --- | --- |
| `supabase_rpc_attempt` | One `record_focus_session` or `total_focus_seconds` attempt, including outcome, duration, attempt number, and retry intent |
| `focus_record_completed` | The completed round was inserted or confirmed idempotent |
| `focus_record_failed` | All persistence attempts failed |
| `focus_record_deferred` | Supabase rejected a round that remains in the durable retry queue |
| `focus_replay_completed` | A queued round was saved or confirmed idempotent and removed |
| `focus_replay_failed` | A queued round remains pending after a retry |
| `focus_queue_write_failed` / `focus_queue_read_failed` | Durable retry storage could not be reached |
| `focus_queue_discarded_for_account_deletion` | Pending rounds containing an account under deletion were removed from the queue |
| `database_readiness_probe` | The cached readiness probe refreshed successfully or failed |
| `authentication_not_started` | A public client connected before it had a token; informational, not an auth failure |
| `authentication_rejected` / `authentication_failed` | A supplied credential was invalid or the verification dependency failed |
| `protocol_payload_rejected` | A malformed inbound Socket.IO payload was refused |
| `protocol_handler_failed` | A contained socket handler threw or rejected |
| `presence_write_failed` | A profile presence update failed instead of being silently discarded |
| `runtime_snapshot` | Once-per-minute counters, gauges, RPC duration aggregates, and process uptime |

Runtime snapshots include connected sockets, active sessions, pending focus
recordings, connections/disconnections, authentication outcomes, session
starts/closes/reconnects, rejected joins, protocol failures, presence failures, focus-record
success/failure, and RPC attempts/retries/outcomes. Durations contain count,
total milliseconds, and maximum milliseconds for the life of that process.
They reset on deploy or restart; `process_starts_total` and `uptime_seconds`
make that boundary explicit.

Before deploying this release, create an Upstash Redis Free database, with
eviction disabled, in a region close to the Render realtime service. Claim it
under an Upstash account rather than using an unclaimed temporary database.
Set `FOCUS_QUEUE_URL` in the Render service's environment to its TLS Redis
connection URL (`rediss://...`), including the credentials. Keep the URL in
Render only. Production refuses to start without the setting. Upstash persists
writes on the free tier, but that tier has no high-availability replica and
is limited to 256 MB and 500,000 commands per month. An inactive free database
can be archived after at least 30 days; an operator must restore it before the
realtime service can start again. A successful queue command is acknowledged
before the database write is attempted.

## Traffic and connection capacity

Each minute, compare `transport_peak` with `transport_limit` in
`runtime_snapshot.metrics.gauges`. The peak includes pending handshakes and
connections spanning the interval. One person may have several tabs open.
`handshake_attempts` and `handshake_rejections` count calls to the admission
guard since the previous snapshot. Origin refusals before admission and Auth
failures after admission are excluded. Compare `process_rss_bytes` with the
host memory limit and check the existing rejection counters for causes.

Route `traffic_pressure` warnings to the log alert destination. A peak at or
above 80% emits one warning. A full interval below 60% emits
`traffic_recovered` and rearms the warning. These thresholds describe
connection slots only. When pressure rises, compare reconnects, rejection
counts, pending saves and RPC latency before adjusting capacity. Check provider
metrics separately for frontend traffic. The server sends no external alerts
by itself.

## Alerts and response

Configure the log destination to alert immediately on either:

- `event = focus_record_failed`; or
- `event = focus_queue_write_failed` or `event = focus_queue_read_failed`; or
- `event = focus_replay_failed` for repeated retries; or
- `event = database_readiness_probe` and `outcome = failure` for two
  consecutive probe refreshes.

Also investigate a sustained rise in `protocol_handler_failures_total`,
`presence_write_failures_total`, or `session_join_rejections_total`, and RPC
latency whose maximum remains materially above its normal baseline.

For a focus-record alert:

1. Use `room_ref` to group the failure with preceding RPC attempts. Do not ask
   for or reconstruct the raw room or account ID from logs.
2. Check `outcome`, `error_code`, `error_status`, `attempt`, and `retrying` on
   `supabase_rpc_attempt`.
3. Check `/ready`. If unavailable, inspect Supabase status and project health.
4. After recovery, complete one designated two-account focus and confirm one
   row—not zero or two—was recorded for that round.

`focus_record_deferred` means the browser will show a pending history message.
Check that `focus_replay_completed` follows after Supabase recovers, then confirm
both participants' histories. `focus_record_failed` with an `unconfirmed`
browser status means both Supabase and Key Value were unavailable; this state
cannot be recovered automatically after a process restart.

Account deletion discards queued rounds containing that account, including a
shared round. The other participant receives an unconfirmed-history warning.
If Key Value cannot be checked and cleared, account deletion returns an error
so identifiers are not left behind in the queue. If the account deletion request
then fails or its response is lost, the queued round remains discarded because
the account may already have been deleted. The process also refuses new focus
writes for that identity until the deletion is retried or the process restarts.

The repository provides alertable events and the response contract. The actual
notification destination (for example, the owner's email or incident service)
must be configured in the connected log platform; no destination or credential
is committed here.
