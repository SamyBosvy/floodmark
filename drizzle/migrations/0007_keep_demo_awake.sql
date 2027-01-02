-- Keeps the public demo awake: Lovable pauses a database after about 7 days without activity, and a visitor
-- cannot wake it. Projects with a scheduled job are not paused. Once a day, this one clears its own run history
-- older than 30 days. Skipped where pg_cron does not exist (the local test database).
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_available_extensions WHERE name = 'pg_cron') THEN
    CREATE EXTENSION IF NOT EXISTS pg_cron;
    PERFORM cron.schedule(
      'keep-demo-awake',
      '25 3 * * *',
      'DELETE FROM cron.job_run_details WHERE end_time < now() - interval ''30 days'''
    );
  END IF;
END
$$;
