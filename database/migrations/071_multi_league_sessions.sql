-- Session -> league, preserving every existing seasons/player/team/game ID.
-- Apply before starting the new application. Backfill runs once; reruns cannot restore revoked roles.
BEGIN;
CREATE TABLE IF NOT EXISTS obhl_schema_changes (version text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS calendar_sessions (
 id bigserial PRIMARY KEY, code text NOT NULL UNIQUE, name varchar(100) NOT NULL,
 start_date date NOT NULL, end_date date NOT NULL, timezone text NOT NULL DEFAULT 'America/Chicago',
 CHECK (end_date >= start_date)
);
CREATE TABLE IF NOT EXISTS league_definitions (
 id bigserial PRIMARY KEY, code varchar(10) NOT NULL UNIQUE, name varchar(100) NOT NULL
);
INSERT INTO league_definitions(code,name) VALUES ('B','B League'),('C','C League'),('D','D League') ON CONFLICT (code) DO NOTHING;
ALTER TABLE seasons ADD COLUMN IF NOT EXISTS session_id bigint REFERENCES calendar_sessions(id);
ALTER TABLE seasons ADD COLUMN IF NOT EXISTS league_definition_id bigint REFERENCES league_definitions(id);
CREATE UNIQUE INDEX IF NOT EXISTS uq_session_league ON seasons(session_id,league_definition_id) WHERE type='LEAGUE';
CREATE TABLE IF NOT EXISTS people (
 id bigserial PRIMARY KEY, email_lower text UNIQUE, user_id bigint UNIQUE REFERENCES users(id) ON DELETE SET NULL,
 first_name text, last_name text, CHECK(email_lower IS NULL OR email_lower=lower(trim(email_lower)))
);
CREATE TABLE IF NOT EXISTS league_memberships (
 id bigserial PRIMARY KEY, person_id bigint NOT NULL REFERENCES people(id),
 season_id bigint NOT NULL REFERENCES seasons(id), status text NOT NULL DEFAULT 'active',
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(person_id,season_id), CHECK(status IN ('active','inactive'))
);
CREATE TABLE IF NOT EXISTS membership_roles (
 membership_id bigint NOT NULL REFERENCES league_memberships(id), role_code varchar(50) NOT NULL,
 PRIMARY KEY(membership_id,role_code),
 CHECK(role_code IN ('PLAYER','GOALIE','REF','SCOREKEEPER','GM','GOALIE_COORDINATOR','REF_COORDINATOR','SCOREKEEPER_COORDINATOR'))
);
CREATE TABLE IF NOT EXISTS membership_audit (
 id bigserial PRIMARY KEY, membership_id bigint NOT NULL REFERENCES league_memberships(id),
 actor_user_id bigint REFERENCES users(id), previous_value jsonb, new_value jsonb NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS membership_teams (
 membership_id bigint NOT NULL REFERENCES league_memberships(id), team_id bigint NOT NULL REFERENCES teams(id),
 assignment_role text NOT NULL CHECK(assignment_role IN ('PLAYER','GM')), PRIMARY KEY(membership_id,team_id,assignment_role)
);
ALTER TABLE players ADD COLUMN IF NOT EXISTS person_id bigint REFERENCES people(id);
ALTER TABLE player_profiles ADD COLUMN IF NOT EXISTS person_id bigint REFERENCES people(id);
DO $$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM obhl_schema_changes WHERE version='071') THEN
  -- Preserve exact historical labels/dates: never guess that an old combined season meant Fall or Winter.
  INSERT INTO calendar_sessions(code,name,start_date,end_date)
   SELECT 'legacy-'||id,name,start_date,end_date FROM seasons WHERE type='LEAGUE' ON CONFLICT(code) DO NOTHING;
  UPDATE seasons s SET session_id=c.id,league_definition_id=l.id FROM calendar_sessions c,league_definitions l
   WHERE c.code='legacy-'||s.id AND l.code='C' AND s.type='LEAGUE';
  INSERT INTO people(email_lower,user_id,first_name,last_name)
   SELECT lower(trim(email)),id,first_name,last_name FROM users;
  INSERT INTO people(email_lower,first_name,last_name)
   SELECT DISTINCT ON(lower(trim(email))) lower(trim(email)),first_name,last_name FROM players
   WHERE nullif(trim(email),'') IS NOT NULL ORDER BY lower(trim(email)),id DESC ON CONFLICT(email_lower) DO NOTHING;
  UPDATE players p SET person_id=i.id FROM people i WHERE lower(trim(p.email))=i.email_lower;
  -- Email-less historical rows remain distinct instead of being silently collapsed into one person.
  DECLARE rec record; new_id bigint; BEGIN
   FOR rec IN SELECT id,first_name,last_name FROM players WHERE person_id IS NULL LOOP
    INSERT INTO people(first_name,last_name) VALUES(rec.first_name,rec.last_name) RETURNING id INTO new_id;
    UPDATE players SET person_id=new_id WHERE id=rec.id;
   END LOOP;
  END;
  UPDATE player_profiles p SET person_id=i.id FROM people i WHERE p.email_lower=i.email_lower;
  INSERT INTO league_memberships(person_id,season_id)
   SELECT DISTINCT person_id,season_id FROM players WHERE season_id IS NOT NULL ON CONFLICT DO NOTHING;
  INSERT INTO league_memberships(person_id,season_id)
   SELECT p.id,g.season_id FROM season_goalies g JOIN people p ON p.user_id=g.user_id ON CONFLICT DO NOTHING;
  -- Existing staff permissions are grandfathered into the current C competition only, never D or B.
  INSERT INTO league_memberships(person_id,season_id)
   SELECT p.id,s.id FROM people p JOIN users u ON u.id=p.user_id CROSS JOIN seasons s
   WHERE s.type='LEAGUE' AND s.is_active AND EXISTS(SELECT 1 FROM user_roles ur JOIN roles r ON r.id=ur.role_id
     WHERE ur.user_id=u.id AND r.name NOT IN ('ADMIN','USER')) ON CONFLICT DO NOTHING;
  INSERT INTO membership_roles(membership_id,role_code)
   SELECT DISTINCT m.id,'PLAYER' FROM league_memberships m JOIN players p ON p.person_id=m.person_id AND p.season_id=m.season_id ON CONFLICT DO NOTHING;
  INSERT INTO membership_roles(membership_id,role_code)
   SELECT DISTINCT m.id,CASE WHEN r.name='REFEREE' THEN 'REF' ELSE r.name END
   FROM league_memberships m JOIN people p ON p.id=m.person_id JOIN user_roles ur ON ur.user_id=p.user_id
   JOIN roles r ON r.id=ur.role_id JOIN seasons s ON s.id=m.season_id
   WHERE s.type='LEAGUE' AND s.is_active AND r.name IN ('PLAYER','GM','GOALIE','REF','REFEREE','SCOREKEEPER','GOALIE_COORDINATOR','REF_COORDINATOR','SCOREKEEPER_COORDINATOR') ON CONFLICT DO NOTHING;
  INSERT INTO membership_roles(membership_id,role_code)
   SELECT m.id,'GOALIE' FROM season_goalies g JOIN people p ON p.user_id=g.user_id
   JOIN league_memberships m ON m.person_id=p.id AND m.season_id=g.season_id ON CONFLICT DO NOTHING;
  INSERT INTO membership_teams(membership_id,team_id,assignment_role)
   SELECT m.id,p.team_id,'PLAYER' FROM players p JOIN league_memberships m ON m.person_id=p.person_id AND m.season_id=p.season_id
   WHERE p.team_id IS NOT NULL ON CONFLICT DO NOTHING;
  -- is_gm on the player row is reliable; legacy teams.gm_id mixes user and player IDs.
  INSERT INTO membership_teams(membership_id,team_id,assignment_role)
   SELECT m.id,p.team_id,'GM' FROM players p JOIN league_memberships m ON m.person_id=p.person_id AND m.season_id=p.season_id
   WHERE p.team_id IS NOT NULL AND p.is_gm ON CONFLICT DO NOTHING;
  INSERT INTO membership_roles(membership_id,role_code) SELECT membership_id,'GM' FROM membership_teams WHERE assignment_role='GM' ON CONFLICT DO NOTHING;
  INSERT INTO membership_audit(membership_id,new_value)
   SELECT id,jsonb_build_object('source','071 legacy C backfill','status',status) FROM league_memberships;
  INSERT INTO obhl_schema_changes(version) VALUES('071');
 END IF;
END $$;
ALTER TABLE players ALTER COLUMN person_id SET NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uq_player_person_competition ON players(person_id,season_id);
CREATE INDEX IF NOT EXISTS idx_memberships_season ON league_memberships(season_id,status);
-- Reject cross-league associations at the database boundary, including direct-service writes.
CREATE OR REPLACE FUNCTION obhl_check_competition() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE expected bigint; BEGIN
 IF TG_TABLE_NAME='membership_teams' THEN
  SELECT season_id INTO expected FROM league_memberships WHERE id=NEW.membership_id;
  IF expected IS DISTINCT FROM (SELECT season_id FROM teams WHERE id=NEW.team_id) THEN RAISE EXCEPTION 'Team and membership must share a league session'; END IF;
 ELSIF TG_TABLE_NAME='games' THEN
  IF EXISTS(SELECT 1 FROM teams WHERE id IN(NEW.home_team_id,NEW.away_team_id) AND season_id IS DISTINCT FROM NEW.season_id)
   THEN RAISE EXCEPTION 'Both teams must belong to the game league session'; END IF;
 ELSIF TG_TABLE_NAME='players' AND NEW.team_id IS NOT NULL THEN
  IF NEW.season_id IS DISTINCT FROM (SELECT season_id FROM teams WHERE id=NEW.team_id) THEN RAISE EXCEPTION 'Player and team must share a league session'; END IF;
 END IF;
 RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS obhl_membership_team_scope ON membership_teams;
CREATE TRIGGER obhl_membership_team_scope BEFORE INSERT OR UPDATE ON membership_teams FOR EACH ROW EXECUTE FUNCTION obhl_check_competition();
DROP TRIGGER IF EXISTS obhl_game_scope ON games;
CREATE TRIGGER obhl_game_scope BEFORE INSERT OR UPDATE OF season_id,home_team_id,away_team_id ON games FOR EACH ROW EXECUTE FUNCTION obhl_check_competition();
DROP TRIGGER IF EXISTS obhl_player_scope ON players;
CREATE TRIGGER obhl_player_scope BEFORE INSERT OR UPDATE OF season_id,team_id ON players FOR EACH ROW EXECUTE FUNCTION obhl_check_competition();
-- Existing player/account creation paths keep the new identity link without requiring an ingestion rewrite.
CREATE OR REPLACE FUNCTION obhl_link_person() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE pid bigint; mail text; BEGIN
 mail:=nullif(lower(trim(NEW.email)),'');
 IF TG_TABLE_NAME='users' THEN
  INSERT INTO people(email_lower,user_id,first_name,last_name) VALUES(mail,NEW.id,NEW.first_name,NEW.last_name)
   ON CONFLICT(email_lower) DO UPDATE SET user_id=EXCLUDED.user_id
   WHERE people.user_id IS NULL OR people.user_id=EXCLUDED.user_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'This email is already linked to an account'; END IF;
 ELSE
  IF NEW.person_id IS NULL THEN
   IF mail IS NULL THEN INSERT INTO people(first_name,last_name) VALUES(NEW.first_name,NEW.last_name) RETURNING id INTO pid;
   ELSE INSERT INTO people(email_lower,first_name,last_name) VALUES(mail,NEW.first_name,NEW.last_name)
    ON CONFLICT(email_lower) DO UPDATE SET email_lower=EXCLUDED.email_lower RETURNING id INTO pid; END IF;
   NEW.person_id:=pid;
  END IF;
 END IF;
 RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS obhl_user_person ON users;
CREATE TRIGGER obhl_user_person AFTER INSERT ON users FOR EACH ROW EXECUTE FUNCTION obhl_link_person();
DROP TRIGGER IF EXISTS obhl_player_person ON players;
CREATE TRIGGER obhl_player_person BEFORE INSERT ON players FOR EACH ROW EXECUTE FUNCTION obhl_link_person();
CREATE OR REPLACE FUNCTION obhl_player_membership() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE mid bigint; BEGIN
 IF NEW.season_id IS NULL THEN RETURN NEW; END IF;
 INSERT INTO league_memberships(person_id,season_id) VALUES(NEW.person_id,NEW.season_id)
  ON CONFLICT(person_id,season_id) DO UPDATE SET updated_at=now() RETURNING id INTO mid;
 INSERT INTO membership_roles(membership_id,role_code) VALUES(mid,'PLAYER') ON CONFLICT DO NOTHING;
 RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS obhl_player_membership ON players;
CREATE TRIGGER obhl_player_membership AFTER INSERT ON players FOR EACH ROW EXECUTE FUNCTION obhl_player_membership();
-- Validate inherited associations before declaring the upgrade complete.
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM players p JOIN teams t ON t.id=p.team_id WHERE p.season_id IS DISTINCT FROM t.season_id)
 OR EXISTS(SELECT 1 FROM games g JOIN teams t ON t.id IN(g.home_team_id,g.away_team_id) WHERE g.season_id IS DISTINCT FROM t.season_id)
 OR EXISTS(SELECT 1 FROM membership_teams mt JOIN league_memberships m ON m.id=mt.membership_id JOIN teams t ON t.id=mt.team_id WHERE m.season_id IS DISTINCT FROM t.season_id)
 THEN RAISE EXCEPTION 'Existing cross-competition associations require review before migration'; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conname='obhl_league_requires_scope') THEN
  ALTER TABLE seasons ADD CONSTRAINT obhl_league_requires_scope CHECK(type<>'LEAGUE' OR(session_id IS NOT NULL AND league_definition_id IS NOT NULL));
 END IF;
END $$;
-- Old installations used globally unique team names. Names only need to be unique within a competition.
ALTER TABLE teams DROP CONSTRAINT IF EXISTS teams_name_key;
ALTER TABLE teams DROP CONSTRAINT IF EXISTS teams_abbreviation_key;
CREATE UNIQUE INDEX IF NOT EXISTS uq_team_name_competition ON teams(name,season_id);
CREATE UNIQUE INDEX IF NOT EXISTS uq_team_abbreviation_competition ON teams(abbreviation,season_id);
CREATE OR REPLACE FUNCTION obhl_roles_for(account_name text,competition_id bigint) RETURNS TABLE(role_code text)
LANGUAGE sql STABLE AS $$
 SELECT 'USER'::text FROM users WHERE username=account_name AND is_active
 UNION SELECT 'ADMIN'::text FROM users u JOIN user_roles ur ON ur.user_id=u.id JOIN roles r ON r.id=ur.role_id
 WHERE u.username=account_name AND u.is_active AND r.name='ADMIN'
 UNION SELECT r.role_code::text FROM membership_roles r JOIN league_memberships m ON m.id=r.membership_id
 JOIN people p ON p.id=m.person_id JOIN users u ON u.id=p.user_id
 WHERE u.username=account_name AND u.is_active AND m.status='active' AND m.season_id=competition_id
$$;
-- Moving a parent would bypass child insert checks and rewrite historical meaning.
CREATE OR REPLACE FUNCTION obhl_immutable_scope() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF OLD.season_id IS DISTINCT FROM NEW.season_id THEN RAISE EXCEPTION 'League session is immutable; create a new record'; END IF;
 RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS obhl_team_immutable_scope ON teams;
CREATE TRIGGER obhl_team_immutable_scope BEFORE UPDATE OF season_id ON teams FOR EACH ROW EXECUTE FUNCTION obhl_immutable_scope();
DROP TRIGGER IF EXISTS obhl_player_immutable_scope ON players;
CREATE TRIGGER obhl_player_immutable_scope BEFORE UPDATE OF season_id ON players FOR EACH ROW EXECUTE FUNCTION obhl_immutable_scope();
DROP TRIGGER IF EXISTS obhl_membership_immutable_scope ON league_memberships;
CREATE TRIGGER obhl_membership_immutable_scope BEFORE UPDATE OF season_id ON league_memberships FOR EACH ROW EXECUTE FUNCTION obhl_immutable_scope();
COMMIT;
