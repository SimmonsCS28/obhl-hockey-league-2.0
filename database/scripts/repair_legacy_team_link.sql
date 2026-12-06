-- Supply kind=player|game, record_id, old_team_id and new_team_id with psql -v.
-- Run on a restore. Select the correct SAME-SEASON team from the source roster first.
\set ON_ERROR_STOP on
BEGIN;
CREATE TEMP TABLE link_correction (kind text,record_id bigint,old_team_id bigint,new_team_id bigint) ON COMMIT DROP;
INSERT INTO link_correction VALUES (:'kind',:'record_id',:'old_team_id',:'new_team_id');
DO $$
DECLARE c link_correction; changed integer;
BEGIN
    SELECT * INTO STRICT c FROM link_correction;
    IF NOT EXISTS (SELECT FROM teams WHERE id=c.old_team_id) THEN RAISE EXCEPTION 'Unknown original team'; END IF;
    IF c.old_team_id=c.new_team_id THEN RAISE EXCEPTION 'Expected distinct team IDs'; END IF;
    IF c.kind='player' THEN
        UPDATE players p SET team_id=c.new_team_id FROM teams t
        WHERE p.id=c.record_id AND p.team_id=c.old_team_id AND t.id=c.new_team_id AND t.season_id=p.season_id
            AND EXISTS (SELECT FROM teams old WHERE old.id=c.old_team_id AND old.season_id IS DISTINCT FROM p.season_id);
    ELSIF c.kind='game' THEN
        UPDATE games g SET home_team_id=CASE WHEN home_team_id=c.old_team_id THEN c.new_team_id ELSE home_team_id END,
            away_team_id=CASE WHEN away_team_id=c.old_team_id THEN c.new_team_id ELSE away_team_id END,
            forfeit_team_id=CASE WHEN forfeit_team_id=c.old_team_id THEN c.new_team_id ELSE forfeit_team_id END
        FROM teams t WHERE g.id=c.record_id AND EXISTS (SELECT FROM seasons s WHERE s.id=g.season_id AND s.type='TOURNAMENT')
            AND c.old_team_id IN (g.home_team_id,g.away_team_id) AND c.new_team_id NOT IN (g.home_team_id,g.away_team_id)
            AND t.id=c.new_team_id AND t.season_id=g.season_id
            AND EXISTS (SELECT FROM teams old WHERE old.id=c.old_team_id AND old.season_id IS DISTINCT FROM g.season_id);
    ELSE RAISE EXCEPTION 'Unknown correction kind';
    END IF;
    GET DIAGNOSTICS changed=ROW_COUNT;
    IF changed<>1 THEN RAISE EXCEPTION 'Stale mapping or replacement team outside competition'; END IF;
    IF c.kind='game' THEN
        UPDATE game_events SET team_id=c.new_team_id WHERE game_id=c.record_id AND team_id=c.old_team_id;
    END IF;
END $$;
COMMIT;
