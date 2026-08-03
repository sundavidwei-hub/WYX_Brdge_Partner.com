CREATE SCHEMA IF NOT EXISTS clinical;
CREATE SCHEMA IF NOT EXISTS audit;
CREATE SCHEMA IF NOT EXISTS identity;
CREATE SCHEMA IF NOT EXISTS operations;

CREATE TABLE IF NOT EXISTS audit.events (
  event_id uuid PRIMARY KEY,
  occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  actor_id text NOT NULL,
  actor_role text NOT NULL,
  trial_id text NOT NULL,
  region text NOT NULL,
  site_id text,
  subject_id text,
  entity_type text NOT NULL,
  entity_id text NOT NULL,
  action text NOT NULL,
  reason text,
  old_value jsonb,
  new_value jsonb,
  source_ip inet,
  session_id text,
  record_hash text NOT NULL
);

REVOKE UPDATE, DELETE, TRUNCATE ON audit.events FROM PUBLIC;

CREATE OR REPLACE FUNCTION audit.prevent_event_mutation()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'WYX audit events are append-only';
END;
$$;

DROP TRIGGER IF EXISTS immutable_audit_events ON audit.events;
CREATE TRIGGER immutable_audit_events
BEFORE UPDATE OR DELETE ON audit.events
FOR EACH ROW EXECUTE FUNCTION audit.prevent_event_mutation();

CREATE TABLE IF NOT EXISTS operations.backup_registry (
  backup_id uuid PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  region text NOT NULL,
  backup_type text NOT NULL,
  object_name text NOT NULL,
  sha256 text NOT NULL,
  encrypted boolean NOT NULL DEFAULT true,
  verified_at timestamptz,
  restored_at timestamptz,
  restore_result text
);

