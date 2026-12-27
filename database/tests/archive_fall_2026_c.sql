-- Run with psql -X -f database/tests/archive_fall_2026_c.sql in a fresh connection.
\set ON_ERROR_STOP on
SET search_path = pg_temp;
SET plpgsql.check_asserts = on;
SET TIME ZONE 'America/Chicago';

CREATE TEMP TABLE calendar_sessions (id bigint PRIMARY KEY, name text);
CREATE TEMP TABLE league_definitions (id bigint PRIMARY KEY, code text UNIQUE);
CREATE TEMP TABLE seasons (id bigint PRIMARY KEY, session_id bigint, league_definition_id bigint,
    type text, status text DEFAULT 'active', is_active boolean DEFAULT true, updated_at timestamp);
CREATE TEMP TABLE teams (id bigint PRIMARY KEY, name text);
CREATE TEMP TABLE games (id bigint PRIMARY KEY, season_id bigint, home_team_id bigint, away_team_id bigint,
    home_score int, away_score int, game_date timestamp, status text, game_type text, playoff_round text,
    forfeit_team_id bigint, ended_in_ot boolean, overtime boolean);
CREATE TEMP TABLE game_events (game_id bigint, event_type text, penalty_minutes int);
CREATE TEMP TABLE season_recaps (season_id bigint PRIMARY KEY, recap_json text, generated_at timestamptz, generated_by bigint);
CREATE TEMP TABLE obhl_schema_changes (version text PRIMARY KEY);

INSERT INTO calendar_sessions VALUES (9, 'Fall 2026'), (10, 'Winter 2027');
INSERT INTO league_definitions VALUES (1, 'B'), (2, 'C'), (3, 'D'), (4, 'D2');
INSERT INTO seasons (id, session_id, league_definition_id, type) VALUES
    (101,9,1,'LEAGUE'), (102,9,2,'LEAGUE'), (103,9,3,'LEAGUE'), (104,9,4,'LEAGUE'),
    (201,10,2,'LEAGUE'), (202,9,2,'TOURNAMENT');
INSERT INTO teams VALUES (11,'Blue'), (12,'Grey');
INSERT INTO games VALUES
    (1,102,11,12,6,4,'2026-12-10 20:00','completed','REGULAR_SEASON',NULL,NULL,false,false),
    (2,102,12,11,4,6,'2026-12-17 20:00','completed','PLAYOFF','FINAL',NULL,true,false),
    (3,102,11,12,1,0,'2026-12-03 20:00','completed','REGULAR_SEASON',NULL,12,false,false),
    (4,102,11,12,9,9,'2026-12-11 20:00','scheduled','REGULAR_SEASON',NULL,NULL,false,false);
INSERT INTO game_events VALUES (1,'penalty',2), (2,'PENALTY',5), (2,'GOAL',NULL), (3,'PENALTY',10);
INSERT INTO season_recaps VALUES (103,'{"seasonId":103}', '2026-12-19 12:00+00',77);

\ir ../migrations/079_archive_fall_2026_c.sql

DO $$
DECLARE
    recap jsonb;
BEGIN
    ASSERT (SELECT status='completed' AND NOT is_active FROM seasons WHERE id=102),
        'Fall C should be completed and inactive';
    ASSERT (SELECT count(*) = 5 FROM seasons WHERE id IN (101,103,104,201,202) AND status='active' AND is_active)
        AND (SELECT array_agg(season_id ORDER BY season_id) = ARRAY[102,103]::bigint[] FROM season_recaps),
        'Fall B, D and D2, other sessions and tournaments should remain outside the archive';
    SELECT recap_json::jsonb INTO STRICT recap FROM season_recaps WHERE season_id=102;
    ASSERT recap @> '{"seasonId":102,"gamesPlayed":2,"scoredGames":2,"totalGoals":20,"forfeits":1,
        "penaltiesRecorded":2,"penaltyMinutes":7,"highestScoringTies":2,"highestScoringGame":{"id":1},
        "champion":{"teamId":11,"teamName":"Blue","byForfeit":false,"finalGame":{"id":2,"overtime":true}}}',
        'The C recap should match eligible games and events';
    ASSERT (SELECT (recap_json::jsonb->>'generatedAt') LIKE '%Z'
                AND (recap_json::jsonb->>'generatedAt')::timestamptz = generated_at AND generated_by IS NULL
            FROM season_recaps WHERE season_id=102), 'Timestamp must identify the same UTC instant';
    ASSERT (SELECT recap_json='{"seasonId":103}' AND generated_at='2026-12-19 12:00+00' AND generated_by=77
            FROM season_recaps WHERE season_id=103), 'Preserve the existing admin publication';
END $$;

CREATE TEMP TABLE first_publication AS SELECT * FROM season_recaps;
UPDATE seasons SET status='active', is_active=true WHERE id=102;
UPDATE games SET home_score=0 WHERE id=1;
\ir ../migrations/079_archive_fall_2026_c.sql

DO $$ BEGIN
    ASSERT (SELECT status='active' AND is_active FROM seasons WHERE id=102), 'Replay should preserve a reopened league';
    ASSERT NOT EXISTS (TABLE first_publication EXCEPT TABLE season_recaps)
        AND NOT EXISTS (TABLE season_recaps EXCEPT TABLE first_publication), 'Replay must preserve all snapshots';
END $$;

-- A Fall C archive also works on an installation with only C League and a prior C publication.
DELETE FROM season_recaps WHERE season_id <> 102;
DELETE FROM seasons WHERE id <> 102;
DELETE FROM obhl_schema_changes WHERE version='079';
UPDATE season_recaps SET generated_by=77 WHERE season_id=102;
\ir ../migrations/079_archive_fall_2026_c.sql
DO $$ BEGIN
    ASSERT (SELECT status='completed' AND NOT is_active FROM seasons WHERE id=102);
    ASSERT (SELECT r.recap_json=p.recap_json AND r.generated_at=p.generated_at AND r.generated_by=77
            FROM season_recaps r JOIN first_publication p USING (season_id) WHERE season_id=102),
        'Archiving should retain a previously published Fall C snapshot';
END $$;
