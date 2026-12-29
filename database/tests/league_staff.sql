-- Run on the fictional multi-league fixture after migrations through 086.
\set ON_ERROR_STOP on
BEGIN;
DO $$
DECLARE
    person bigint; account bigint; c bigint; d bigint; tournament bigint; league bigint;
    registration bigint; roster_team bigint; future bigint; new_session bigint;
BEGIN
    SELECT p.id,u.id INTO STRICT person,account FROM people p JOIN users u ON u.id=p.user_id WHERE u.username='demo.c';
    SELECT p.season_id,p.id,p.team_id,s.league_definition_id INTO STRICT c,registration,roster_team,league
        FROM players p JOIN seasons s ON s.id=p.season_id WHERE p.person_id=person AND s.name='Demo Winter 2026–27 · C';
    SELECT id INTO STRICT d FROM seasons WHERE name='Demo Winter 2026–27 · D';
    PERFORM set_config('obhl.appointment_actor_id',account::text,true);
    INSERT INTO league_roles VALUES(person,league,'SCOREKEEPER');
    IF NOT EXISTS(SELECT FROM league_role_audit WHERE person_id=person AND league_definition_id=league
            AND role_code='SCOREKEEPER' AND change_type='granted' AND actor_user_id=account)
        THEN RAISE EXCEPTION 'Missing appointment grant actor'; END IF;
    INSERT INTO calendar_sessions(code,name,start_date,end_date) VALUES('test-rollover','Test summer','2027-05-01','2027-08-31') RETURNING id INTO new_session;
    INSERT INTO seasons(name,start_date,end_date,type,session_id,league_definition_id)
        VALUES('Summer','2027-05-01','2027-08-31','LEAGUE',new_session,league) RETURNING id INTO future;
    INSERT INTO seasons(name,start_date,end_date,type,session_id,league_definition_id)
        SELECT 'Summer','2027-05-01','2027-08-31','LEAGUE',new_session,league_definition_id FROM seasons WHERE id=d;
    INSERT INTO seasons(name,start_date,end_date,type,league_definition_id)
        VALUES('Cup','2027-07-01','2027-07-03','TOURNAMENT',league) RETURNING id INTO tournament;
    IF EXISTS (SELECT FROM obhl_roles_for('demo.c',d) WHERE role_code='SCOREKEEPER') OR
       NOT EXISTS (SELECT FROM obhl_roles_for('demo.c',future) WHERE role_code='SCOREKEEPER') OR
       NOT EXISTS (SELECT FROM obhl_roles_for('demo.c',tournament) WHERE role_code='SCOREKEEPER')
       THEN RAISE EXCEPTION 'Wrong staff pool'; END IF;
    DELETE FROM league_roles WHERE person_id=person AND league_definition_id=league AND role_code='SCOREKEEPER';
    IF EXISTS (SELECT FROM obhl_roles_for('demo.c',tournament) WHERE role_code='SCOREKEEPER')
       THEN RAISE EXCEPTION 'Tournament kept a revoked role'; END IF;
    IF NOT EXISTS (SELECT FROM league_role_audit WHERE person_id=person AND league_definition_id=league
            AND role_code='SCOREKEEPER' AND change_type='revoked' AND actor_user_id=account)
        THEN RAISE EXCEPTION 'Missing appointment revocation actor'; END IF;
    BEGIN
        UPDATE seasons SET name=(SELECT name FROM seasons WHERE id=c) WHERE id=future;
        RAISE EXCEPTION 'Duplicate season name accepted in same league';
    EXCEPTION WHEN unique_violation THEN NULL;
    END;
    -- Simulate a legacy mismatched id, then issue Hibernate's unchanged-column update.
    ALTER TABLE teams DISABLE TRIGGER obhl_team_gm_assignment;
    UPDATE teams SET gm_id=2147483600 WHERE id=roster_team;
    ALTER TABLE teams ENABLE TRIGGER obhl_team_gm_assignment;
    UPDATE teams SET name=name,gm_id=gm_id WHERE id=roster_team;
    BEGIN
        UPDATE teams SET gm_id=2147483601 WHERE id=roster_team;
        RAISE EXCEPTION 'Invalid changed GM accepted';
    EXCEPTION WHEN raise_exception THEN
        IF SQLERRM <> 'Choose a GM from this team and competition' THEN RAISE; END IF;
    END;
    UPDATE teams SET gm_id=registration WHERE id=roster_team;
    IF NOT EXISTS (SELECT FROM membership_teams mt JOIN league_memberships m ON m.id=mt.membership_id
        WHERE m.person_id=person AND m.season_id=c AND mt.team_id=roster_team AND mt.assignment_role='GM')
        THEN RAISE EXCEPTION 'Drafted GM missing team grant'; END IF;
    UPDATE seasons SET status='completed' WHERE id=c;
    IF EXISTS (SELECT FROM obhl_roles_for('demo.c',c) WHERE role_code='GM')
        THEN RAISE EXCEPTION 'Finished season kept its GM access'; END IF;
    IF NOT EXISTS (SELECT FROM obhl_roles_for('demo.c',c) WHERE role_code='PLAYER')
        THEN RAISE EXCEPTION 'Finished season lost its players'; END IF;
    UPDATE seasons SET status='active' WHERE id=c;
    IF NOT EXISTS (SELECT FROM obhl_roles_for('demo.c',c) WHERE role_code='GM')
        THEN RAISE EXCEPTION 'Reopened season did not restore its GM'; END IF;
    INSERT INTO player_profiles(email_lower,created_at,updated_at,use_photo_avatar) SELECT email_lower,now(),now(),false FROM people WHERE id=person ON CONFLICT DO NOTHING;
    UPDATE users SET email='changed-fixture@example.test' WHERE id=account;
    IF NOT EXISTS (SELECT FROM players WHERE id=registration AND email='changed-fixture@example.test' AND person_id=person)
        OR NOT EXISTS (SELECT FROM people WHERE id=person AND email_lower='changed-fixture@example.test')
        OR NOT EXISTS (SELECT FROM player_profiles WHERE person_id=person AND email_lower='changed-fixture@example.test')
        THEN RAISE EXCEPTION 'Account rename split identity'; END IF;
    DELETE FROM players WHERE id=registration;
    IF EXISTS (SELECT FROM obhl_roles_for('demo.c',c) WHERE role_code IN ('GM','PLAYER'))
        THEN RAISE EXCEPTION 'Deleted registration retained roster authority'; END IF;
END $$;
ROLLBACK;
