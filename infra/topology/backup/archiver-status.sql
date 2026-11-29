-- Execute locally on DATA as postgres. Capture JSON on the monitoring host, never expose publicly.
SELECT json_build_object(
  'observed_at', extract(epoch FROM clock_timestamp()),
  'archive_mode', current_setting('archive_mode') IN ('on','always'),
  'archive_timeout_seconds', extract(epoch FROM current_setting('archive_timeout')::interval),
  'pending_outbox_seconds', coalesce((SELECT extract(epoch FROM clock_timestamp() - min("CreatedAt")) FROM notification_queue WHERE "Status"='pending' AND "Channel"='system'),0),
  'oldest_ready_seconds', coalesce((SELECT extract(epoch FROM clock_timestamp() - min(modification)) FROM pg_ls_archive_statusdir() WHERE name LIKE '%.ready'),0),
  'failure_after_success', coalesce(last_failed_time > last_archived_time, last_failed_time IS NOT NULL)
) FROM pg_stat_archiver;
