-- Run against the local fictional fixture only. Every test mutation rolls back.
\set ON_ERROR_STOP on
BEGIN;
DO $$
DECLARE c bigint; d bigint; cid bigint; did bigint; mid bigint; pid bigint; rejected boolean;
BEGIN
 SELECT s.id INTO c FROM seasons s JOIN league_definitions l ON l.id=s.league_definition_id JOIN calendar_sessions cs ON cs.id=s.session_id WHERE cs.code='local-multi-league-fixture-v1' AND l.code='C';
 SELECT s.id INTO d FROM seasons s JOIN league_definitions l ON l.id=s.league_definition_id JOIN calendar_sessions cs ON cs.id=s.session_id WHERE cs.code='local-multi-league-fixture-v1' AND l.code='D';
 IF c IS NULL OR d IS NULL THEN RAISE EXCEPTION 'Local fixture missing'; END IF;
 IF (SELECT count(*) FROM seasons WHERE id IN(c,d) AND is_active)<>2 THEN RAISE EXCEPTION 'Concurrent leagues must stay active'; END IF;
 IF EXISTS(SELECT FROM obhl_roles_for('demo.multi',c) WHERE role_code IN('REF','GOALIE')) THEN RAISE EXCEPTION 'D roles leaked into C'; END IF;
 IF (SELECT count(*) FROM obhl_roles_for('demo.multi',d) WHERE role_code IN('REF','GOALIE'))<>2 THEN RAISE EXCEPTION 'D roles missing'; END IF;
 IF NOT EXISTS(SELECT FROM obhl_roles_for('demo.admin',d) WHERE role_code='ADMIN') THEN RAISE EXCEPTION 'Global admin missing'; END IF;
 SELECT m.id INTO mid FROM league_memberships m JOIN people p ON p.id=m.person_id JOIN users u ON u.id=p.user_id WHERE u.username='demo.multi' AND m.season_id=d;
 UPDATE league_memberships SET status='inactive' WHERE id=mid;
 IF EXISTS(SELECT FROM obhl_roles_for('demo.multi',d) WHERE role_code IN('REF','GOALIE','PLAYER')) THEN RAISE EXCEPTION 'Inactive membership still authorized'; END IF;
 UPDATE league_memberships SET status='active' WHERE id=mid;
 SELECT min(id) INTO cid FROM teams WHERE season_id=c;
 SELECT min(id) INTO did FROM teams WHERE season_id=d;
 rejected:=false;
 BEGIN INSERT INTO membership_teams VALUES(mid,cid,'PLAYER'); EXCEPTION WHEN raise_exception OR check_violation THEN rejected:=true; END;
 IF NOT rejected THEN RAISE EXCEPTION 'Cross-league membership team accepted'; END IF;
 rejected:=false;
 BEGIN INSERT INTO games(season_id,home_team_id,away_team_id,game_date) VALUES(c,cid,did,now()); EXCEPTION WHEN raise_exception OR check_violation THEN rejected:=true; END;
 IF NOT rejected THEN RAISE EXCEPTION 'Cross-league game accepted'; END IF;
 SELECT id INTO pid FROM players WHERE season_id=d LIMIT 1;
 rejected:=false;
 BEGIN UPDATE players SET team_id=cid WHERE id=pid; EXCEPTION WHEN raise_exception OR check_violation THEN rejected:=true; END;
 IF NOT rejected THEN RAISE EXCEPTION 'Cross-league player accepted'; END IF;
 rejected:=false;
 BEGIN UPDATE teams SET season_id=c WHERE id=did; EXCEPTION WHEN raise_exception OR check_violation THEN rejected:=true; END;
 IF NOT rejected THEN RAISE EXCEPTION 'Team reparenting accepted'; END IF;
 rejected:=false;
 BEGIN INSERT INTO league_memberships(person_id,season_id) SELECT person_id,season_id FROM league_memberships WHERE id=mid; EXCEPTION WHEN unique_violation THEN rejected:=true; END;
 IF NOT rejected THEN RAISE EXCEPTION 'Duplicate membership accepted'; END IF;
 IF (SELECT count(DISTINCT p.person_id) FROM players p JOIN people i ON i.id=p.person_id JOIN users u ON u.id=i.user_id WHERE u.username='demo.rotate')<>1 THEN RAISE EXCEPTION 'Rotating player lost stable identity'; END IF;
 IF (SELECT count(DISTINCT m.season_id) FROM league_memberships m JOIN people p ON p.id=m.person_id JOIN users u ON u.id=p.user_id WHERE u.username='demo.rotate')<>2 THEN RAISE EXCEPTION 'Rotation history missing'; END IF;
 rejected:=false;
 BEGIN INSERT INTO users(username,email,password_hash) VALUES('local-collision-check','DEMO.MULTI@EXAMPLE.TEST','not-a-login'); EXCEPTION WHEN raise_exception OR unique_violation THEN rejected:=true; END;
 IF NOT rejected THEN RAISE EXCEPTION 'Case-variant account took over existing person'; END IF;
 RAISE NOTICE 'PASS: concurrent leagues, scoped roles, inactive membership, global admin, cross-league associations, immutable team scope, uniqueness, stable identity and rotation';
END $$;
ROLLBACK;
