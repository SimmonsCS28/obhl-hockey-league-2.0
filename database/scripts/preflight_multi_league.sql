-- Run on the pre-expansion restore before migration 071. Outputs IDs only.
\set ON_ERROR_STOP on
BEGIN TRANSACTION READ ONLY;
SELECT p.id AS player_id,p.season_id AS registration_season,t.id AS team_id,t.season_id AS team_season
FROM players p JOIN teams t ON t.id=p.team_id WHERE p.season_id IS DISTINCT FROM t.season_id;
SELECT g.id AS game_id,g.game_type,g.season_id AS game_season,t.id AS team_id,t.season_id AS team_season
FROM games g JOIN teams t ON t.id IN (g.home_team_id,g.away_team_id)
WHERE g.season_id IS DISTINCT FROM t.season_id;
SELECT season_id,array_agg(id ORDER BY id) AS conflicting_registrations FROM players
WHERE nullif(trim(email),'') IS NOT NULL GROUP BY season_id,lower(trim(email)) HAVING count(*)>1;
SELECT array_agg(id ORDER BY id) AS conflicting_accounts FROM users
GROUP BY lower(trim(email)) HAVING count(*) > 1;
SELECT 'teams' AS source,t.id,t.season_id FROM teams t LEFT JOIN seasons s ON s.id=t.season_id
WHERE t.season_id IS NOT NULL AND s.id IS NULL UNION ALL
SELECT 'players',p.id,p.season_id FROM players p LEFT JOIN seasons s ON s.id=p.season_id
WHERE p.season_id IS NOT NULL AND s.id IS NULL;
SELECT count(*) AS active_legacy_leagues FROM seasons WHERE type='LEAGUE' AND is_active;
SELECT t.id AS team_id,t.season_id,t.gm_id FROM teams t JOIN seasons s ON s.id=t.season_id
WHERE s.type='LEAGUE' AND t.gm_id IS NOT NULL AND NOT EXISTS
    (SELECT FROM players p WHERE p.id=t.gm_id AND p.team_id=t.id AND p.season_id=t.season_id);
-- On a partially upgraded restore, check names before installing the 078 index.
SELECT EXISTS (SELECT FROM information_schema.columns WHERE table_schema=current_schema()
    AND table_name='seasons' AND column_name='league_definition_id') AS has_league_catalog \gset
\if :has_league_catalog
SELECT league_definition_id,name,array_agg(id ORDER BY id) AS conflicting_seasons
FROM seasons WHERE type='LEAGUE' GROUP BY league_definition_id,name HAVING count(*)>1;
\endif
COMMIT;
