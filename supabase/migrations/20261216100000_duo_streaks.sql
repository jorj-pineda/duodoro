-- Per-partner shared milestone totals plus duo streaks, read-only.
--
-- Totals match get_duo_stats exactly: every completed round the caller shared
-- with that partner. A streak day is a local calendar day (in the caller's
-- timezone) with at least one completed, saved round together. Solo rounds,
-- interrupted rounds and rounds with other partners never count. The current
-- streak stays alive through yesterday, so it only ends after a full missed day.
create function public.get_duo_streaks(tz text default 'UTC')
returns table (
  partner_id uuid,
  partner_name text,
  total_co_focus_time bigint,
  sessions_together bigint,
  current_streak integer,
  best_streak integer
)
language plpgsql stable security definer set search_path = '' as $$
declare
  caller uuid := auth.uid();
  today date;
begin
  if caller is null then raise exception 'Not authenticated' using errcode = '42501'; end if;
  if tz is null or not exists (select 1 from pg_catalog.pg_timezone_names n where n.name = tz) then
    raise exception 'Invalid timezone' using errcode = '22023';
  end if;
  today := (pg_catalog.now() at time zone tz)::date;
  return query
    with shared as (
      select other.user_id as partner, s.actual_focus, s.ended_at
        from public.session_participants mine
        join public.sessions s on s.id = mine.session_id and s.completed
        join public.session_participants other on other.session_id = s.id and other.user_id <> caller
       where mine.user_id = caller
    ), totals as (
      select partner, coalesce(sum(actual_focus), 0)::bigint as seconds, count(*)::bigint as rounds
        from shared group by partner
    ), days as (
      select distinct partner, (ended_at at time zone tz)::date as day
        from shared where ended_at is not null
    ), runs as (
      -- Consecutive days share the same (day - position) anchor.
      select partner, count(*)::integer as run_length, max(day) as last_day
        from (select partner, day, day - (row_number() over (partition by partner order by day))::integer as anchor from days) d
       group by partner, anchor
    ), streaks as (
      select partner, max(run_length) as best_run,
             coalesce(max(run_length) filter (where last_day >= today - 1), 0) as current_run
        from runs group by partner
    )
    select t.partner, coalesce(p.display_name, p.username, 'Unknown'), t.seconds, t.rounds,
           coalesce(st.current_run, 0), coalesce(st.best_run, 0)
      from totals t
      left join streaks st on st.partner = t.partner
      left join public.profiles p on p.id = t.partner
     order by t.seconds desc, t.partner;
end $$;
revoke all on function public.get_duo_streaks(text) from public, anon, service_role;
grant execute on function public.get_duo_streaks(text) to authenticated;
comment on function public.get_duo_streaks(text) is 'Caller-participated completed duo totals and consecutive local shared-day streaks per partner. Read-only; excludes solo, interrupted and other pairs'' rounds.';
