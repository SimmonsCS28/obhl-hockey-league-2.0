-- Game attendance: one saved answer per skater, game and team. No row means no reply.
-- Attendance stays off in a league until app_settings holds attendance_league_<CODE> = 'on'.
BEGIN;
CREATE TABLE IF NOT EXISTS game_attendance (
    game_id bigint NOT NULL REFERENCES games(id) ON DELETE CASCADE,
    -- Part of the key so a player traded to the other team in this game starts again at no reply.
    team_id bigint NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
    player_id bigint NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    reply text NOT NULL CHECK (reply IN ('GOING','OUT')),
    -- The game's Central date when they answered. The answer counts only while the game is on that date.
    game_night date NOT NULL,
    answered_by bigint REFERENCES users(id) ON DELETE SET NULL,
    answered_via text NOT NULL CHECK (answered_via IN ('PLAYER','GM','EMAIL')),
    updated_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (game_id, team_id, player_id)
);
CREATE INDEX IF NOT EXISTS idx_game_attendance_player ON game_attendance(player_id);
INSERT INTO obhl_schema_changes(version) VALUES ('080') ON CONFLICT DO NOTHING;
COMMIT;
