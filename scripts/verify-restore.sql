-- Checks a restored Week database. Read-only. Run it against the restored database only:
--   psql "$RESTORED_URL" -v ON_ERROR_STOP=1 -f scripts/verify-restore.sql
-- Compare the numbers with the source (or with what you expect). Prints counts, never row contents.
\pset footer off
select 'users' as table_name, count(*) as row_count from users
union all select 'tasks', count(*) from tasks
union all select 'access_tokens', count(*) from access_tokens
union all select 'user_rollover_state', count(*) from user_rollover_state
order by table_name;

select max(updated_at) as latest_task_update, max(planned_date) as latest_planned_date from tasks;

-- Must all be 0: tasks or tokens without an owner, tasks whose owner is missing.
select
  (select count(*) from tasks where user_id is null) as tasks_without_owner,
  (select count(*) from access_tokens where user_id is null) as tokens_without_owner,
  (select count(*) from tasks t where not exists (select 1 from users u where u.id = t.user_id)) as orphan_tasks;

-- Migrations recorded in the dump (drizzle writes one row per applied migration). Compare migrations_applied with
-- `ls apps/api/drizzle/*.sql | wc -l`: fewer = the dump is older (db:migrate applies the rest); more = the dump is
-- NEWER than the code, and db:migrate then silently does nothing. Use the matching code version.
select count(*) as migrations_applied, max(created_at) as latest_migration_ms from drizzle.__drizzle_migrations;
