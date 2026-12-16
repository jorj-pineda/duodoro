-- Clear the two performance advisor findings that remained in production:
-- unindexed foreign keys and auth_rls_initplan.
--
-- Foreign keys: deleting a profile runs ON DELETE SET NULL on
-- tasks.completed_by and ON DELETE CASCADE on shared_daily_goals.created_by.
-- Without an index on the referencing column, each action scans the whole
-- table.
--
-- Policies: auth.uid() depends only on the request, not on the row. Written
-- bare, PostgreSQL evaluates it for every row the policy checks. Wrapped in a
-- scalar subquery, the planner runs it once per statement as an InitPlan.
-- Each ALTER POLICY below restates the current predicate with only that
-- wrapping changed. Roles, commands, permissiveness and grants stay as they
-- were. profiles_update_own keeps no WITH CHECK, as before.

CREATE INDEX IF NOT EXISTS shared_daily_goals_created_by_idx
  ON public.shared_daily_goals (created_by);

CREATE INDEX IF NOT EXISTS tasks_completed_by_idx
  ON public.tasks (completed_by);

ALTER POLICY "premium_grants_read_own" ON public.premium_grants
  USING (user_id = (SELECT auth.uid()));

ALTER POLICY "friendships_read_own" ON public.friendships
  USING (
    requester_id = (SELECT auth.uid())
    OR addressee_id = (SELECT auth.uid())
  );

ALTER POLICY "friendships_delete" ON public.friendships
  USING (
    requester_id = (SELECT auth.uid())
    OR addressee_id = (SELECT auth.uid())
  );

ALTER POLICY "profiles_insert_own" ON public.profiles
  WITH CHECK ((SELECT auth.uid()) = id);

ALTER POLICY "profiles_update_own" ON public.profiles
  USING ((SELECT auth.uid()) = id);

ALTER POLICY "sp_read_own" ON public.session_participants
  USING (
    user_id = (SELECT auth.uid())
    OR is_session_participant(session_id)
  );

ALTER POLICY "shared_daily_goals_read" ON public.shared_daily_goals
  USING (
    EXISTS (
      SELECT 1
        FROM public.friendships f
       WHERE f.id = shared_daily_goals.friendship_id
         AND f.status = 'accepted'
         AND ((SELECT auth.uid()) = f.requester_id OR (SELECT auth.uid()) = f.addressee_id)
    )
  );

ALTER POLICY "shared_daily_goals_delete" ON public.shared_daily_goals
  USING (
    EXISTS (
      SELECT 1
        FROM public.friendships f
       WHERE f.id = shared_daily_goals.friendship_id
         AND ((SELECT auth.uid()) = f.requester_id OR (SELECT auth.uid()) = f.addressee_id)
    )
  );

ALTER POLICY "tasks_read" ON public.tasks
  USING (
    owner_id = (SELECT auth.uid())
    OR (
      is_shared = true
      AND room_code IS NOT NULL
      AND (
        room_code = (
          SELECT p.current_session_id::text
            FROM public.profiles p
           WHERE p.id = (SELECT auth.uid())
        )
        OR EXISTS (
          SELECT 1
            FROM public.session_participants sp
            JOIN public.sessions s ON s.id = sp.session_id
           WHERE s.room_code = tasks.room_code
             AND sp.user_id = (SELECT auth.uid())
        )
      )
    )
  );

ALTER POLICY "tasks_insert" ON public.tasks
  WITH CHECK (
    owner_id = (SELECT auth.uid())
    AND (
      room_code IS NULL
      OR room_code = (
        SELECT p.current_session_id::text
          FROM public.profiles p
         WHERE p.id = (SELECT auth.uid())
      )
    )
  );

ALTER POLICY "tasks_update" ON public.tasks
  USING (owner_id = (SELECT auth.uid()))
  WITH CHECK (
    owner_id = (SELECT auth.uid())
    AND (
      room_code IS NULL
      OR room_code = (
        SELECT p.current_session_id::text
          FROM public.profiles p
         WHERE p.id = (SELECT auth.uid())
      )
    )
  );

ALTER POLICY "tasks_delete" ON public.tasks
  USING (owner_id = (SELECT auth.uid()));
