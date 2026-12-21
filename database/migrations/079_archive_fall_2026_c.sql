-- Archive Fall 2026 C League and freeze its public SeasonRecapService payload.
BEGIN ISOLATION LEVEL REPEATABLE READ;
SET LOCAL TIME ZONE 'UTC';
SET LOCAL DateStyle = 'ISO, YMD';

DO $$
DECLARE
    fall_session bigint;
    competition bigint;
    published_at timestamptz := transaction_timestamp();
BEGIN
    IF EXISTS (SELECT FROM obhl_schema_changes WHERE version = '079') THEN RETURN; END IF;

    -- Scalar lookups reject ambiguous targets. Fixture databases may omit Fall 2026 or C League.
    fall_session := (SELECT id FROM calendar_sessions WHERE name = 'Fall 2026');
    competition := (
        SELECT s.id FROM seasons s JOIN league_definitions l ON l.id = s.league_definition_id
        WHERE s.session_id = fall_session AND s.type = 'LEAGUE' AND l.code = 'C'
        FOR UPDATE OF s
    );
    IF competition IS NULL THEN RETURN; END IF;

    UPDATE seasons SET status = 'completed', is_active = false, updated_at = published_at
    WHERE id = competition AND (status <> 'completed' OR is_active);

    WITH eligible AS (
        SELECT g.*, h.name AS home_name, a.name AS away_name,
               lower(g.status) = 'completed' AS complete,
               g.home_score >= 0 AND g.away_score >= 0 AS scored,
               g.home_score + g.away_score AS goals,
               jsonb_build_object(
                   'id', g.id, 'homeTeamId', coalesce(g.home_team_id, 0),
                   'awayTeamId', coalesce(g.away_team_id, 0), 'homeTeam', h.name, 'awayTeam', a.name,
                   'homeScore', g.home_score, 'awayScore', g.away_score, 'gameDate', g.game_date::text,
                   'status', g.status, 'gameType', g.game_type, 'playoffRound', g.playoff_round,
                   'forfeitTeamId', g.forfeit_team_id,
                   'overtime', coalesce(g.ended_in_ot, false) OR coalesce(g.overtime, false)
               ) AS game_json
        FROM games g
        LEFT JOIN teams h ON h.id = g.home_team_id
        LEFT JOIN teams a ON a.id = g.away_team_id
        WHERE g.season_id = competition AND (g.game_type IS NULL OR g.game_type IN ('REGULAR_SEASON', 'PLAYOFF'))
    ), played AS (
        SELECT * FROM eligible WHERE complete AND forfeit_team_id IS NULL
    ), penalties AS (
        SELECT count(*) AS calls, coalesce(sum(e.penalty_minutes), 0) AS minutes
        FROM game_events e JOIN played p ON p.id = e.game_id WHERE upper(e.event_type) = 'PENALTY'
    ), totals AS (
        SELECT count(*) AS played, count(*) FILTER (WHERE scored) AS scored,
               sum(goals) FILTER (WHERE scored) AS goals FROM played
    ), standout AS (
        SELECT game_json, count(*) OVER (PARTITION BY goals) AS ties FROM played WHERE scored
        ORDER BY goals DESC, game_date, id LIMIT 1
    ), finals AS (
        SELECT *, count(*) OVER () AS final_count FROM eligible
        WHERE game_type = 'PLAYOFF' AND playoff_round = 'FINAL' ORDER BY id LIMIT 1
    ), championship AS (
        SELECT f.*, CASE WHEN final_count = 1 AND complete THEN
            CASE WHEN forfeit_team_id = coalesce(home_team_id, 0) THEN coalesce(away_team_id, 0)
                 WHEN forfeit_team_id = coalesce(away_team_id, 0) THEN coalesce(home_team_id, 0)
                 WHEN forfeit_team_id IS NULL AND scored AND home_score > away_score THEN coalesce(home_team_id, 0)
                 WHEN forfeit_team_id IS NULL AND scored AND away_score > home_score THEN coalesce(away_team_id, 0)
            END END AS winner_id
        FROM finals f
    )
    INSERT INTO season_recaps (season_id, recap_json, generated_at, generated_by)
    SELECT competition, jsonb_build_object(
        'seasonId', competition, 'gamesPlayed', t.played, 'scoredGames', t.scored, 'totalGoals', t.goals,
        'penaltiesRecorded', p.calls, 'penaltyMinutes', p.minutes,
        'forfeits', (SELECT count(*) FROM eligible WHERE complete AND forfeit_team_id IS NOT NULL),
        'champion', CASE WHEN c.winner_id IS NOT NULL THEN jsonb_build_object(
            'teamId', c.winner_id,
            'teamName', coalesce(CASE WHEN c.winner_id = coalesce(c.home_team_id, 0) THEN c.home_name
                                      ELSE c.away_name END, 'Team #' || c.winner_id),
            'finalGame', c.game_json, 'byForfeit', c.forfeit_team_id IS NOT NULL) END,
        'championNote', CASE
            WHEN c.final_count > 1 THEN 'Multiple finals are recorded; a champion could not be determined.'
            WHEN c.winner_id IS NOT NULL THEN NULL
            WHEN c.complete AND (c.scored OR c.forfeit_team_id IS NOT NULL) THEN 'The recorded final has no decisive winner yet.'
            ELSE 'No completed championship final is recorded.' END,
        'highestScoringGame', h.game_json, 'highestScoringTies', coalesce(h.ties, 0),
        'generatedAt', to_char(published_at, 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')
    )::text, published_at, NULL  -- Database publication has no administrator account to attribute.
    FROM totals t CROSS JOIN penalties p
    LEFT JOIN championship c ON true LEFT JOIN standout h ON true
    ON CONFLICT (season_id) DO NOTHING;  -- Preserve an existing publication and its publisher.

    INSERT INTO obhl_schema_changes(version) VALUES ('079');
END $$;
COMMIT;
