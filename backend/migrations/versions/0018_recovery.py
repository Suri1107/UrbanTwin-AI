"""Reconciliation metadata and owner-requested pipeline recovery."""
from alembic import op

revision = "0018_recovery"
down_revision = "0017_hub"
branch_labels = depends_on = None


def upgrade():
    op.execute("""
    ALTER TABLE urban.pipeline_runs
      ADD COLUMN requested_day date,
      ADD COLUMN retry_of bigint REFERENCES urban.pipeline_runs(id),
      ADD COLUMN drift jsonb;
    UPDATE urban.pipeline_runs r SET requested_day=b.requested_day
      FROM bronze.downloads b WHERE r.download_id=b.id;
    CREATE TABLE bronze.dead_letters(
      run_id bigint PRIMARY KEY REFERENCES urban.pipeline_runs(id),
      state text NOT NULL DEFAULT 'open' CHECK(state IN ('open','queued','running','resolved')),
      action text CHECK(action IN ('replay','fetch')),
      attempts integer NOT NULL DEFAULT 0,
      changed timestamptz NOT NULL DEFAULT now(),
      last_run bigint REFERENCES urban.pipeline_runs(id), detail text);
    INSERT INTO bronze.dead_letters(run_id,changed)
      SELECT id,coalesce(finished_at,started_at) FROM urban.pipeline_runs
      WHERE status='failed' OR rejected>0;
    CREATE FUNCTION bronze.capture_failure() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
    BEGIN
      IF NEW.retry_of IS NULL AND (NEW.status='failed' OR NEW.rejected>0) THEN
        INSERT INTO bronze.dead_letters(run_id) VALUES(NEW.id) ON CONFLICT DO NOTHING;
      END IF;
      RETURN NEW;
    END $$;
    CREATE TRIGGER failed_load AFTER INSERT OR UPDATE OF status ON urban.pipeline_runs
      FOR EACH ROW EXECUTE FUNCTION bronze.capture_failure();
    CREATE FUNCTION accounts.request_retry(k text, target bigint, method text) RETURNS boolean
    LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
    BEGIN
      IF NOT accounts.is_owner(k) THEN RETURN NULL; END IF;
      UPDATE bronze.dead_letters q SET state='queued',action=method,changed=now(),detail=NULL
        FROM urban.pipeline_runs r WHERE r.id=q.run_id AND q.run_id=target AND q.state='open'
        AND r.source_id IN ('open-meteo-weather','cams-air')
        AND ((method='replay' AND r.download_id IS NOT NULL)
          OR (method='fetch' AND r.requested_day IS NOT NULL));
      RETURN FOUND;
    END $$;
    REVOKE ALL ON FUNCTION accounts.request_retry(text,bigint,text) FROM PUBLIC;
    DO $$ BEGIN
      IF EXISTS (SELECT FROM pg_roles WHERE rolname='urbantwin_reader') THEN
        GRANT SELECT ON bronze.dead_letters TO urbantwin_reader;
        GRANT EXECUTE ON FUNCTION accounts.request_retry(text,bigint,text) TO urbantwin_reader;
      END IF;
    END $$;
    """)
    from app.pipeline.recovery import WORKER_GRANTS
    op.execute(WORKER_GRANTS)


def downgrade():
    op.execute("""
    DROP FUNCTION accounts.request_retry(text,bigint,text);
    DROP TRIGGER failed_load ON urban.pipeline_runs;
    DROP FUNCTION bronze.capture_failure();
    DROP TABLE bronze.dead_letters;
    ALTER TABLE urban.pipeline_runs DROP COLUMN requested_day,DROP COLUMN retry_of,DROP COLUMN drift;
    """)
