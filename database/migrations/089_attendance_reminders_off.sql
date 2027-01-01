-- Addresses that asked for no more attendance reminders, in any league or season. Kept by address and
-- not by person, because that is what a mail program's Unsubscribe button is about.
BEGIN;
CREATE TABLE IF NOT EXISTS attendance_reminders_off (
    email_lower text PRIMARY KEY CHECK (email_lower<>'' AND email_lower=lower(trim(email_lower))),
    created_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO obhl_schema_changes(version) VALUES ('089') ON CONFLICT DO NOTHING;
COMMIT;
