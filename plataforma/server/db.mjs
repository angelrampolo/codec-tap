import pg from 'pg';
export const migration = `CREATE TABLE IF NOT EXISTS listening_sessions (
    id UUID PRIMARY KEY, access_hash TEXT NOT NULL, study_version TEXT NOT NULL,
    consent_version TEXT NOT NULL, profile JSONB NOT NULL, assignment JSONB NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(), expires_at TIMESTAMPTZ NOT NULL DEFAULT now() + interval '7 days'
  );
  CREATE TABLE IF NOT EXISTS listening_responses (
    id UUID PRIMARY KEY, session_id UUID NOT NULL UNIQUE REFERENCES listening_sessions(id),
    payload JSONB NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  );
  ALTER TABLE listening_sessions ADD COLUMN IF NOT EXISTS study_id TEXT;
  ALTER TABLE listening_sessions ADD COLUMN IF NOT EXISTS participant_hash TEXT;
  ALTER TABLE listening_sessions ADD COLUMN IF NOT EXISTS progress JSONB;
  ALTER TABLE listening_sessions ADD COLUMN IF NOT EXISTS progress_revision INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE listening_sessions ADD COLUMN IF NOT EXISTS training_completed BOOLEAN NOT NULL DEFAULT false;
  ALTER TABLE listening_sessions ADD COLUMN IF NOT EXISTS delete_after TIMESTAMPTZ;
  CREATE UNIQUE INDEX IF NOT EXISTS unique_participant_code ON listening_sessions(study_id, study_version, participant_hash) WHERE participant_hash IS NOT NULL;
  CREATE SEQUENCE IF NOT EXISTS listening_assignment_ordinal;
  CREATE TABLE IF NOT EXISTS listening_invitations (study_id TEXT NOT NULL, study_version TEXT NOT NULL, code_hash TEXT NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT now(), PRIMARY KEY (study_id, study_version, code_hash));`;
export async function openDatabase(url) {
  if (!url) return null;
  const pool = new pg.Pool({ connectionString: url, max: 10, connectionTimeoutMillis: 8000 });
  await pool.query(migration);
  return pool;
}
