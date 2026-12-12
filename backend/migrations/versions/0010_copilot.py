"""Store evidence with each private copilot exchange."""

from alembic import op

revision = "0010_copilot"
down_revision = "0009_simulation"
branch_labels = None
depends_on = None


def upgrade():
    op.execute("""CREATE TABLE accounts.copilot_turns (
        id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        user_id bigint NOT NULL REFERENCES urban.users ON DELETE CASCADE,
        question text NOT NULL, answer jsonb NOT NULL,
        created_at timestamptz NOT NULL DEFAULT clock_timestamp())""")
    op.execute("CREATE INDEX copilot_owner ON accounts.copilot_turns(user_id,id DESC)")
    op.execute("""CREATE FUNCTION accounts.save_turn(token text,q text,a jsonb) RETURNS bigint
        LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
        INSERT INTO accounts.copilot_turns(user_id,question,answer)
        SELECT user_id,q,a FROM accounts.sessions WHERE token_hash=token AND expires_at>now()
        RETURNING id $$""")
    op.execute("""CREATE FUNCTION accounts.read_turns(token text) RETURNS jsonb
        LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
        SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY id),'[]') FROM (
          SELECT c.id,c.created_at,c.question,c.answer FROM accounts.copilot_turns c
          JOIN accounts.sessions s USING(user_id) WHERE s.token_hash=token AND s.expires_at>now()
          ORDER BY c.id DESC LIMIT 50) t $$""")
    op.execute(
        """REVOKE ALL ON FUNCTION accounts.save_turn(text,text,jsonb),accounts.read_turns(text) FROM PUBLIC"""
    )
    op.execute("""DO $$ BEGIN IF EXISTS(SELECT FROM pg_roles WHERE rolname='urbantwin_reader') THEN
        GRANT EXECUTE ON FUNCTION accounts.save_turn(text,text,jsonb),accounts.read_turns(text) TO urbantwin_reader;
        END IF; END $$""")


def downgrade():
    op.execute(
        "DROP FUNCTION accounts.save_turn(text,text,jsonb),accounts.read_turns(text)"
    )
    op.execute("DROP TABLE accounts.copilot_turns")
