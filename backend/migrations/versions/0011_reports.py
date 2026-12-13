"""Private report snapshots and coalesced environment refresh requests."""

from alembic import op

revision = "0011_reports"
down_revision = "0010_copilot"
branch_labels = None
depends_on = None


def upgrade():
    op.execute("""ALTER TABLE urban.reports DROP CONSTRAINT reports_user_id_fkey,
        ADD FOREIGN KEY(user_id) REFERENCES urban.users ON DELETE CASCADE""")
    op.execute("ALTER TABLE environment.refresh ADD COLUMN requested_at timestamptz")
    op.execute("""CREATE FUNCTION accounts.request_refresh(token text) RETURNS boolean
      LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
      BEGIN
        IF NOT EXISTS (SELECT FROM accounts.sessions s JOIN urban.users u ON u.id=s.user_id
           WHERE s.token_hash=token AND s.expires_at>now() AND u.demo_until IS NULL)
        THEN RETURN false; END IF;
        UPDATE environment.refresh SET requested_at=now()
          WHERE requested_at IS NULL AND attempted_at < now()-interval '5 minutes';
        RETURN FOUND;
      END $$""")
    op.execute("""CREATE FUNCTION accounts.save_report(token text, snapshot jsonb) RETURNS bigint
      LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
      INSERT INTO urban.reports(user_id,format,provenance,artifact_uri)
        SELECT user_id,'json',snapshot,'postgresql:urban.reports' FROM accounts.sessions
        WHERE token_hash=token AND expires_at>now() RETURNING id $$""")
    op.execute("""CREATE FUNCTION accounts.get_reports(token text, target bigint) RETURNS jsonb
      LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
      SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY id DESC),'[]') FROM (
        SELECT r.id,r.created_at,CASE WHEN target IS NOT NULL THEN r.provenance END AS snapshot
        FROM urban.reports r JOIN accounts.sessions s USING(user_id)
        WHERE s.token_hash=token AND s.expires_at>now() AND (target IS NULL OR r.id=target)
        ORDER BY r.id DESC LIMIT 100) t $$""")
    op.execute("""REVOKE ALL ON FUNCTION accounts.request_refresh(text),accounts.save_report(text,jsonb),
              accounts.get_reports(text,bigint) FROM PUBLIC""")
    op.execute("""DO $$ BEGIN IF EXISTS(SELECT FROM pg_roles WHERE rolname='urbantwin_reader') THEN
      GRANT EXECUTE ON FUNCTION accounts.request_refresh(text),accounts.save_report(text,jsonb),
        accounts.get_reports(text,bigint) TO urbantwin_reader;
    END IF; END $$""")


def downgrade():
    op.execute(
        "DROP FUNCTION accounts.request_refresh(text),accounts.save_report(text,jsonb),accounts.get_reports(text,bigint)"
    )
    op.execute("ALTER TABLE environment.refresh DROP COLUMN requested_at")
    op.execute("""ALTER TABLE urban.reports DROP CONSTRAINT reports_user_id_fkey,
        ADD FOREIGN KEY(user_id) REFERENCES urban.users""")
