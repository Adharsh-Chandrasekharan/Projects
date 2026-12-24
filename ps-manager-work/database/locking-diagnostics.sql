/*
  PostgreSQL diagnostics for Supabase.
  Run these statements in Supabase SQL Editor.
*/

-- Active queries and lock waits (requires pg_stat_activity visibility).
SELECT
  pid,
  usename,
  application_name,
  state,
  wait_event_type,
  wait_event,
  query_start,
  now() - query_start AS query_duration,
  query
FROM pg_stat_activity
WHERE datname = current_database()
  AND pid <> pg_backend_pid()
ORDER BY query_start NULLS LAST;

-- Locks that are currently not granted.
SELECT
  locktype,
  relation::regclass AS relation,
  mode,
  granted,
  pid
FROM pg_locks
WHERE NOT granted
ORDER BY pid;
