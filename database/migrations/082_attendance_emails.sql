-- Attendance emails: one row per email, written before it is sent. Nothing goes out in a league until
-- app_settings holds attendance_emails_<CODE> = 'on' as well as attendance_league_<CODE> = 'on'.
BEGIN;
CREATE TABLE IF NOT EXISTS attendance_emails (
    id bigserial PRIMARY KEY,
    kind text NOT NULL CHECK (kind IN ('REMINDER','LATE_OUT','BACK_IN')),
    game_id bigint NOT NULL REFERENCES games(id) ON DELETE CASCADE,
    -- The game's Central date when this was written. A game that moves to another night asks again.
    game_night date NOT NULL,
    about_player_id bigint NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    -- The manager being told. Empty for a reminder, which goes to the player.
    to_person_id bigint REFERENCES people(id) ON DELETE CASCADE,
    -- Which answer the manager is being told about. Empty for a reminder.
    answered_at timestamptz,
    status text NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','SENT','FAILED','SKIPPED')),
    attempts integer NOT NULL DEFAULT 0,
    retry_at timestamptz NOT NULL DEFAULT now(),
    created_at timestamptz NOT NULL DEFAULT now(),
    sent_at timestamptz,
    CHECK ((kind = 'REMINDER') = (to_person_id IS NULL) AND (kind = 'REMINDER') = (answered_at IS NULL))
);
-- One reminder per player, game and night, and one alert per answer and manager.
CREATE UNIQUE INDEX IF NOT EXISTS idx_attendance_emails_once
    ON attendance_emails(game_id,about_player_id,game_night,kind,to_person_id,answered_at) NULLS NOT DISTINCT;
CREATE INDEX IF NOT EXISTS idx_attendance_emails_pending ON attendance_emails(retry_at) WHERE status = 'PENDING';
INSERT INTO obhl_schema_changes(version) VALUES ('082') ON CONFLICT DO NOTHING;
COMMIT;
