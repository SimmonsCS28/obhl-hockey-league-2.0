-- Fictional, local-only fixture. Run through scripts/local/seed-multi-league.sh.
\set ON_ERROR_STOP on
BEGIN;
DO $$ BEGIN
 IF current_setting('obhl.local_fixture',true) IS DISTINCT FROM 'multi-league' THEN
  RAISE EXCEPTION 'Use the guarded local seed script';
 END IF;
 IF NOT EXISTS(SELECT FROM obhl_schema_changes WHERE version='077') THEN RAISE EXCEPTION 'Apply migrations through 077 first'; END IF;
END $$;
CREATE EXTENSION IF NOT EXISTS pgcrypto;
DO $$
DECLARE cs bigint; c bigint; d bigint; old_c bigint; old_s bigint; uid bigint; pid bigint; mid bigint;
 tid bigint; i int; j int; h bigint; a bigint; account record; member record;
BEGIN
 IF EXISTS(SELECT FROM calendar_sessions WHERE code='local-multi-league-fixture-v1') THEN
  RAISE NOTICE 'Multi-league fixture already installed; no accounts or memberships reset'; RETURN;
 END IF;
 INSERT INTO calendar_sessions(code,name,start_date,end_date) VALUES
 ('local-multi-league-fixture-v1','Winter 2026–27 · Demo','2026-11-01','2027-03-31') RETURNING id INTO cs;
 INSERT INTO seasons(name,start_date,end_date,status,is_active,type,session_id,league_definition_id)
 SELECT 'Demo Winter 2026–27 · '||code,'2026-11-01','2027-03-31','active',true,'LEAGUE',cs,id FROM league_definitions WHERE code IN('C','D');
 SELECT id INTO c FROM seasons WHERE session_id=cs AND league_definition_id=(SELECT id FROM league_definitions WHERE code='C');
 SELECT id INTO d FROM seasons WHERE session_id=cs AND league_definition_id=(SELECT id FROM league_definitions WHERE code='D');
 INSERT INTO calendar_sessions(code,name,start_date,end_date) VALUES('local-demo-summer-2026','Summer 2026 · Demo','2026-06-01','2026-08-31') RETURNING id INTO old_s;
 INSERT INTO seasons(name,start_date,end_date,status,is_active,type,session_id,league_definition_id)
 VALUES('Demo Summer 2026 · C','2026-06-01','2026-08-31','completed',false,'LEAGUE',old_s,(SELECT id FROM league_definitions WHERE code='C')) RETURNING id INTO old_c;
 -- Two independent leagues, with four fictional clubs each. Existing demo seasons stay intact.
 FOR i IN 1..8 LOOP
  INSERT INTO teams(name,abbreviation,season_id,team_color,eliminated)
  VALUES((CASE WHEN i<=4 THEN 'C ' ELSE 'D ' END)||(ARRAY['Comets','Otters','Owls','Foxes'])[(i-1)%4+1]||' · Demo',
   'ML'||i,CASE WHEN i<=4 THEN c ELSE d END,(ARRAY['#0d9488','#f97316','#6366f1','#db2777'])[(i-1)%4+1],false) RETURNING id INTO tid;
  FOR j IN 1..12 LOOP
   INSERT INTO players(team_id,first_name,last_name,jersey_number,position,email,season_id,is_active,is_gm,is_ref)
   VALUES(tid,(ARRAY['Avery','Riley','Morgan','Sam','Alex','Casey','Taylor','Jamie','Jordan','Robin','Blake','Quinn'])[j],
    'Demo '||i,j,CASE WHEN j=12 THEN 'G' WHEN j%3=0 THEN 'D' ELSE 'F' END,'fixture.'||i||'.'||j||'@example.test',CASE WHEN i<=4 THEN c ELSE d END,true,false,false);
  END LOOP;
 END LOOP;
 INSERT INTO teams(name,abbreviation,season_id,team_color,eliminated) VALUES('Summer Comets · Demo','MLS',old_c,'#0d9488',false);
 FOR account IN SELECT * FROM (VALUES
  ('demo.c','Cameron','C Only'),('demo.d','Drew','D Only'),('demo.multi','Morgan','Multi League'),
  ('demo.rotate','Riley','League Switch'),('demo.coordinator','Casey','Coordinator'),('demo.admin','Alex','Admin')) AS x(username,first_name,last_name)
 LOOP
  INSERT INTO users(username,email,password_hash,role,is_active,first_name,last_name,must_change_password)
   VALUES(account.username,account.username||'@example.test',crypt('LocalHockey!26',gen_salt('bf',10)),CASE WHEN account.username='demo.admin' THEN 'ADMIN' ELSE 'USER' END,true,account.first_name,account.last_name,false) RETURNING id INTO uid;
  INSERT INTO user_roles(user_id,role_id) SELECT uid,id FROM roles WHERE name=CASE WHEN account.username='demo.admin' THEN 'ADMIN' ELSE 'USER' END;
 END LOOP;
 FOR member IN SELECT * FROM (VALUES
   ('demo.c',c,'PLAYER'),('demo.d',d,'PLAYER'),('demo.multi',c,'PLAYER'),('demo.multi',d,'PLAYER'),
   ('demo.rotate',old_c,'PLAYER'),('demo.rotate',d,'PLAYER'),('demo.coordinator',c,'PLAYER'),('demo.coordinator',d,'PLAYER')) AS x(username,season_id,role_code)
 LOOP
  SELECT p.id,u.id INTO pid,uid FROM people p JOIN users u ON u.id=p.user_id WHERE u.username=member.username;
  SELECT id INTO tid FROM teams WHERE season_id=member.season_id ORDER BY id LIMIT 1;
  INSERT INTO players(person_id,user_id,team_id,first_name,last_name,jersey_number,position,email,season_id,is_active,is_gm,is_ref)
   SELECT pid,uid,tid,first_name,last_name,25,CASE WHEN member.username='demo.multi' AND member.season_id=d THEN 'G' ELSE 'F' END,email,member.season_id,member.season_id<>old_c,false,member.username='demo.multi' AND member.season_id=d FROM users WHERE id=uid;
 END LOOP;
 INSERT INTO membership_roles(membership_id,role_code)
 SELECT m.id,r.role FROM league_memberships m JOIN people p ON p.id=m.person_id JOIN users u ON u.id=p.user_id
 CROSS JOIN (VALUES('GOALIE'),('REF')) r(role) WHERE u.username='demo.multi' AND m.season_id=d;
 INSERT INTO membership_roles(membership_id,role_code)
 SELECT m.id,'SCOREKEEPER_COORDINATOR' FROM league_memberships m JOIN people p ON p.id=m.person_id JOIN users u ON u.id=p.user_id WHERE u.username='demo.coordinator' AND m.season_id=c;
 INSERT INTO season_goalies(user_id,season_id,is_fulltime,created_at,updated_at) SELECT id,d,true,now(),now() FROM users WHERE username='demo.multi';
 INSERT INTO membership_teams(membership_id,team_id,assignment_role)
 SELECT m.id,p.team_id,'PLAYER' FROM players p JOIN league_memberships m ON m.person_id=p.person_id AND m.season_id=p.season_id
 WHERE p.season_id IN(c,d,old_c) ON CONFLICT DO NOTHING;
 -- Each club has three completed games and three upcoming games.
 FOR i IN 0..11 LOOP
  -- Use explicit pair schedule to avoid repeated/self games.
  SELECT id INTO h FROM teams WHERE season_id=CASE WHEN i<6 THEN c ELSE d END ORDER BY id OFFSET ((ARRAY[0,0,0,1,1,2])[i%6+1]) LIMIT 1;
  SELECT id INTO a FROM teams WHERE season_id=CASE WHEN i<6 THEN c ELSE d END ORDER BY id OFFSET ((ARRAY[1,2,3,2,3,3])[i%6+1]) LIMIT 1;
  INSERT INTO games(season_id,home_team_id,away_team_id,game_date,venue,status,home_score,away_score,week,rink,game_notes)
   VALUES(CASE WHEN i<6 THEN c ELSE d END,h,a,'2026-11-08 19:00'::timestamp+(i%6)*interval '2 days','Demo Ice Center','completed',3+i%3,1+i%2,1,'Rink 1','Fictional local fixture');
  INSERT INTO games(season_id,home_team_id,away_team_id,game_date,venue,status,week,rink,game_notes)
   VALUES(CASE WHEN i<6 THEN c ELSE d END,a,h,'2026-12-12 19:00'::timestamp+(i%6)*interval '2 days','Demo Ice Center','scheduled',2,'Rink 2','Fictional local fixture');
 END LOOP;
 UPDATE teams t SET wins=x.wins,losses=x.losses,points=x.wins*2,goals_for=x.gf,goals_against=x.ga FROM
 (SELECT t2.id,sum(CASE WHEN (g.home_team_id=t2.id AND g.home_score>g.away_score) OR(g.away_team_id=t2.id AND g.away_score>g.home_score) THEN 1 ELSE 0 END)::int wins,
 sum(CASE WHEN (g.home_team_id=t2.id AND g.home_score<g.away_score) OR(g.away_team_id=t2.id AND g.away_score<g.home_score) THEN 1 ELSE 0 END)::int losses,
 sum(CASE WHEN g.home_team_id=t2.id THEN g.home_score ELSE g.away_score END)::int gf,
 sum(CASE WHEN g.home_team_id=t2.id THEN g.away_score ELSE g.home_score END)::int ga
 FROM teams t2 JOIN games g ON t2.id IN(g.home_team_id,g.away_team_id) WHERE t2.season_id IN(c,d) AND g.status='completed' GROUP BY t2.id) x WHERE t.id=x.id;
 INSERT INTO membership_audit(membership_id,new_value) SELECT id,jsonb_build_object('source','local fictional fixture','status',status) FROM league_memberships WHERE season_id IN(c,d,old_c);
END $$;

INSERT INTO announcements(title, content, author_name, is_active, league_definition_id, created_at, updated_at)
SELECT item.title, item.body, 'OBHL demo', true, league.id, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
FROM (VALUES
    (NULL, 'Arena entrance update · Demo', '<p>Use the main arena entrance for all OBHL games.</p>'),
    ('C', 'C League captain check-in · Demo', '<p>C captains meet at the scorer’s table before warmups.</p>'),
    ('D', 'D League jersey pickup · Demo', '<p>D teams can collect jerseys at the rink desk.</p>')
) AS item(code, title, body)
LEFT JOIN league_definitions league ON league.code = item.code
WHERE (item.code IS NULL OR league.id IS NOT NULL)
  AND NOT EXISTS (SELECT 1 FROM announcements a WHERE a.title = item.title AND a.author_name = 'OBHL demo');
-- Install the scoring examples once, including on a previously seeded local fixture.
DO $$
DECLARE competition bigint; league bigint; fixture_game bigint; account record; uid bigint; pid bigint;
BEGIN
    SELECT s.id,s.league_definition_id INTO STRICT competition,league FROM seasons s
    JOIN calendar_sessions c ON c.id=s.session_id JOIN league_definitions l ON l.id=s.league_definition_id
    WHERE c.code='local-multi-league-fixture-v1' AND l.code='D';
    FOR account IN SELECT * FROM (VALUES ('demo.scorekeeper','SCOREKEEPER'),('demo.commissioner','LEAGUE_ADMIN')) AS r(username,role_code) LOOP
        INSERT INTO users(username,email,password_hash,role,is_active,first_name,last_name,must_change_password)
        VALUES(account.username,account.username||'@example.test',crypt('LocalHockey!26',gen_salt('bf')),'USER',true,'Demo',split_part(account.username,'.',2),false)
        ON CONFLICT DO NOTHING RETURNING id INTO uid;
        IF uid IS NULL THEN CONTINUE; END IF;
        INSERT INTO user_roles(user_id,role_id) SELECT uid,id FROM roles WHERE name='USER';
        SELECT id INTO STRICT pid FROM people WHERE user_id=uid;
        INSERT INTO league_roles VALUES(pid,league,account.role_code);
        IF account.role_code='SCOREKEEPER' THEN
            SELECT g.id INTO STRICT fixture_game FROM games g WHERE g.season_id=competition AND g.status='scheduled'
              AND g.scorekeeper_id IS NULL AND NOT EXISTS (SELECT FROM shift_assignments a WHERE a.game_id=g.id AND a.role='SCOREKEEPER')
              ORDER BY g.game_date,g.id LIMIT 1;
            INSERT INTO shift_assignments(game_id,season_id,role,slot,user_id,status,published,created_at,updated_at,responded_at)
              VALUES(fixture_game,competition,'SCOREKEEPER',1,uid,'CONFIRMED',true,now(),now(),now());
            UPDATE games SET scorekeeper_id=uid WHERE id=fixture_game;
        END IF;
    END LOOP;
END $$;
COMMIT;
