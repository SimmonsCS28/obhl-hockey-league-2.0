BEGIN;

CREATE TABLE IF NOT EXISTS league_roles (
    person_id bigint NOT NULL REFERENCES people(id),
    league_definition_id bigint NOT NULL REFERENCES league_definitions(id),
    role_code text NOT NULL CHECK (role_code IN ('LEAGUE_ADMIN','GOALIE','REF','SCOREKEEPER',
        'GOALIE_COORDINATOR','REF_COORDINATOR','SCOREKEEPER_COORDINATOR')),
    PRIMARY KEY (person_id,league_definition_id,role_code)
);
-- Before expansion, all global staff appointments belonged to C, including during the offseason.
INSERT INTO league_roles
SELECT p.id,l.id,CASE WHEN r.name='REFEREE' THEN 'REF' ELSE r.name END
FROM people p JOIN user_roles ur ON ur.user_id=p.user_id JOIN roles r ON r.id=ur.role_id
CROSS JOIN league_definitions l
WHERE l.code='C' AND r.name IN ('GOALIE','REF','REFEREE','SCOREKEEPER','REF_COORDINATOR',
    'SCOREKEEPER_COORDINATOR','GOALIE_COORDINATOR')
AND NOT EXISTS (SELECT FROM obhl_schema_changes WHERE version='075')
AND NOT EXISTS (SELECT FROM league_memberships m JOIN membership_audit a ON a.membership_id=m.id
    JOIN seasons s ON s.id=m.season_id WHERE m.person_id=p.id AND s.league_definition_id=l.id
    AND a.actor_user_id IS NOT NULL)
ON CONFLICT DO NOTHING;

-- Remove only untouched grants copied by 071 that now come from a standing appointment.
-- A goalie roster remains independent evidence of eligibility for that session.
DELETE FROM membership_roles mr USING league_memberships m, people p, seasons s, league_roles lr
WHERE mr.membership_id=m.id AND m.person_id=p.id AND m.season_id=s.id
  AND lr.person_id=p.id AND lr.league_definition_id=s.league_definition_id AND lr.role_code=mr.role_code
  AND EXISTS (SELECT FROM membership_audit a WHERE a.membership_id=m.id AND a.new_value->>'source'='071 legacy C backfill')
  AND NOT EXISTS (SELECT FROM membership_audit a WHERE a.membership_id=m.id AND a.actor_user_id IS NOT NULL)
  AND NOT EXISTS (SELECT FROM obhl_schema_changes WHERE version='075')
  AND (mr.role_code<>'GOALIE' OR NOT EXISTS (SELECT FROM season_goalies g WHERE g.user_id=p.user_id AND g.season_id=m.season_id));

-- Return a constraint error to clients on upgraded as well as new databases.
CREATE OR REPLACE FUNCTION obhl_check_competition() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE expected bigint; BEGIN
 IF TG_TABLE_NAME='membership_teams' THEN
  SELECT season_id INTO expected FROM league_memberships WHERE id=NEW.membership_id;
  IF expected IS DISTINCT FROM (SELECT season_id FROM teams WHERE id=NEW.team_id) THEN RAISE EXCEPTION 'Team and membership must share a league session' USING ERRCODE='23514'; END IF;
 ELSIF TG_TABLE_NAME='games' THEN
  IF EXISTS(SELECT 1 FROM teams WHERE id IN(NEW.home_team_id,NEW.away_team_id) AND season_id IS DISTINCT FROM NEW.season_id)
   THEN RAISE EXCEPTION 'Both teams must belong to the game league session' USING ERRCODE='23514'; END IF;
 ELSIF TG_TABLE_NAME='players' AND NEW.team_id IS NOT NULL THEN
  IF NEW.season_id IS DISTINCT FROM (SELECT season_id FROM teams WHERE id=NEW.team_id) THEN RAISE EXCEPTION 'Player and team must share a league session' USING ERRCODE='23514'; END IF;
 END IF;
 RETURN NEW;
END $$;
-- The legacy tournament program was the C League Classic.
UPDATE seasons SET league_definition_id=(SELECT id FROM league_definitions WHERE code='C')
WHERE type='TOURNAMENT' AND league_definition_id IS NULL;

CREATE OR REPLACE VIEW competition_roles AS
SELECT m.person_id, m.season_id, r.role_code::text
FROM league_memberships m JOIN membership_roles r ON r.membership_id=m.id
JOIN seasons s ON s.id=m.season_id LEFT JOIN league_definitions l ON l.id=s.league_definition_id
WHERE m.status='active' AND (l.code IS DISTINCT FROM 'B' OR r.role_code NOT IN ('REF','REF_COORDINATOR'))
UNION
SELECT r.person_id, s.id, r.role_code FROM league_roles r
JOIN seasons s ON s.league_definition_id=r.league_definition_id
JOIN league_definitions l ON l.id=s.league_definition_id
WHERE (l.code<>'B' OR r.role_code NOT IN ('REF','REF_COORDINATOR'))
AND NOT EXISTS (SELECT FROM league_memberships m WHERE m.person_id=r.person_id
    AND m.season_id=s.id AND m.status='inactive');

CREATE OR REPLACE FUNCTION obhl_roles_for(account_name text,competition_id bigint)
RETURNS TABLE(role_code text) LANGUAGE sql STABLE AS $$
    SELECT 'USER'::text FROM users WHERE username=account_name AND is_active
    UNION SELECT 'ADMIN' FROM users u JOIN user_roles ur ON ur.user_id=u.id JOIN roles r ON r.id=ur.role_id
        WHERE u.username=account_name AND u.is_active AND r.name='ADMIN'
    UNION SELECT cr.role_code FROM competition_roles cr JOIN people p ON p.id=cr.person_id
        JOIN users u ON u.id=p.user_id WHERE u.username=account_name AND u.is_active AND cr.season_id=competition_id
$$;

-- A rename follows the stable person ID. Collisions roll the entire account update back.
CREATE OR REPLACE FUNCTION obhl_sync_account_email() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE pid bigint;
BEGIN
    UPDATE people SET email_lower=lower(trim(NEW.email)) WHERE user_id=NEW.id RETURNING id INTO STRICT pid;
    UPDATE player_profiles SET email_lower=lower(trim(NEW.email)) WHERE person_id=pid;
    UPDATE players SET email=trim(NEW.email) WHERE person_id=pid;
    RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS obhl_account_email ON users;
CREATE TRIGGER obhl_account_email AFTER UPDATE OF email ON users
    FOR EACH ROW WHEN (OLD.email IS DISTINCT FROM NEW.email) EXECUTE FUNCTION obhl_sync_account_email();

ALTER TABLE seasons DROP CONSTRAINT IF EXISTS seasons_name_key;
-- Retain uniqueness even on installations where 071 supplied the only index.
DO $$
DECLARE redundant regclass;
BEGIN
    FOREACH redundant IN ARRAY ARRAY[to_regclass('uq_team_name_competition'),to_regclass('uq_team_abbreviation_competition')] LOOP
        IF EXISTS (SELECT FROM pg_index added JOIN pg_index existing
                   ON existing.indrelid=added.indrelid AND existing.indkey=added.indkey
                   WHERE added.indexrelid=redundant AND existing.indexrelid<>redundant AND existing.indisunique
                   AND existing.indisvalid AND existing.indpred IS NULL) THEN
            EXECUTE format('DROP INDEX %s',redundant);
        END IF;
    END LOOP;
END $$;
ALTER TABLE membership_teams DROP CONSTRAINT IF EXISTS membership_teams_team_id_fkey;
ALTER TABLE membership_teams ADD CONSTRAINT membership_teams_team_id_fkey FOREIGN KEY (team_id) REFERENCES teams(id) ON DELETE CASCADE;
DO $$ BEGIN
    IF NOT EXISTS (SELECT FROM pg_constraint WHERE conrelid='teams'::regclass AND contype='f' AND confrelid='seasons'::regclass) THEN
        ALTER TABLE teams ADD CONSTRAINT obhl_team_season_fk FOREIGN KEY (season_id) REFERENCES seasons(id);
    END IF;
    IF NOT EXISTS (SELECT FROM pg_constraint WHERE conrelid='players'::regclass AND contype='f' AND confrelid='seasons'::regclass) THEN
        ALTER TABLE players ADD CONSTRAINT obhl_player_season_fk FOREIGN KEY (season_id) REFERENCES seasons(id);
    END IF;
END $$;

-- New drafts set players.team_id/is_gm, and league team management writes teams.gm_id.
CREATE OR REPLACE FUNCTION obhl_roster_assignment() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE mid bigint;
BEGIN
    IF TG_OP <> 'INSERT' THEN
        SELECT id INTO mid FROM league_memberships WHERE person_id=OLD.person_id AND season_id=OLD.season_id;
        DELETE FROM membership_teams WHERE membership_id=mid AND team_id=OLD.team_id
          AND (assignment_role='PLAYER' OR (OLD.is_gm AND assignment_role='GM'));
        IF OLD.is_gm THEN
            DELETE FROM membership_roles WHERE membership_id=mid AND role_code='GM'
               AND NOT EXISTS (SELECT FROM membership_teams WHERE membership_id=mid AND assignment_role='GM');
        END IF;
        IF TG_OP='DELETE' THEN
            DELETE FROM membership_roles WHERE membership_id=mid AND role_code='PLAYER';
            RETURN OLD;
        END IF;
    END IF;
    IF NEW.team_id IS NULL OR NEW.season_id IS NULL THEN RETURN NEW; END IF;
    SELECT id INTO STRICT mid FROM league_memberships WHERE person_id=NEW.person_id AND season_id=NEW.season_id;
    INSERT INTO membership_teams VALUES(mid,NEW.team_id,'PLAYER') ON CONFLICT DO NOTHING;
    IF NEW.is_gm THEN
        INSERT INTO membership_teams VALUES(mid,NEW.team_id,'GM') ON CONFLICT DO NOTHING;
        INSERT INTO membership_roles VALUES(mid,'GM') ON CONFLICT DO NOTHING;
    END IF;
    RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS obhl_roster_assignment ON players;
CREATE TRIGGER obhl_roster_assignment AFTER INSERT OR DELETE OR UPDATE OF team_id,is_gm ON players
    FOR EACH ROW EXECUTE FUNCTION obhl_roster_assignment();

CREATE OR REPLACE FUNCTION obhl_team_gm_assignment() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF NOT EXISTS (SELECT FROM seasons WHERE id=NEW.season_id AND type='LEAGUE') THEN RETURN NEW; END IF;
    IF TG_OP='UPDATE' AND OLD.gm_id IS DISTINCT FROM NEW.gm_id THEN
        UPDATE players SET is_gm=false WHERE id=OLD.gm_id AND team_id=NEW.id AND season_id=NEW.season_id;
    END IF;
    IF NEW.gm_id IS NOT NULL THEN
        UPDATE players SET is_gm=true WHERE id=NEW.gm_id AND team_id=NEW.id AND season_id=NEW.season_id;
        IF NOT FOUND THEN RAISE EXCEPTION 'Choose a GM from this team and competition'; END IF;
    END IF;
    RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS obhl_team_gm_assignment ON teams;
CREATE TRIGGER obhl_team_gm_assignment AFTER INSERT OR UPDATE OF gm_id ON teams
    FOR EACH ROW EXECUTE FUNCTION obhl_team_gm_assignment();

-- Player profile inserts created by the existing profile editor must follow later email edits too.
CREATE OR REPLACE FUNCTION obhl_profile_person() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    SELECT id INTO NEW.person_id FROM people WHERE email_lower=lower(trim(NEW.email_lower));
    RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS obhl_profile_person ON player_profiles;
CREATE TRIGGER obhl_profile_person BEFORE INSERT OR UPDATE OF email_lower ON player_profiles
    FOR EACH ROW EXECUTE FUNCTION obhl_profile_person();
UPDATE player_profiles pp SET person_id=p.id FROM people p WHERE pp.person_id IS NULL AND p.email_lower=pp.email_lower;

CREATE OR REPLACE FUNCTION obhl_registration_email() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE identity_row people; new_mail text := nullif(lower(trim(NEW.email)),'');
BEGIN
    SELECT * INTO STRICT identity_row FROM people WHERE id=NEW.person_id FOR UPDATE;
    IF new_mail IS NOT DISTINCT FROM identity_row.email_lower THEN RETURN NEW; END IF;
    IF identity_row.user_id IS NOT NULL THEN
        RAISE EXCEPTION 'Change this member email on the linked account';
    END IF;
    IF new_mail IS NULL THEN RAISE EXCEPTION 'A linked contact address cannot be cleared on a single registration'; END IF;
    UPDATE people SET email_lower=new_mail WHERE id=identity_row.id;
    UPDATE player_profiles SET email_lower=new_mail WHERE person_id=identity_row.id;
    UPDATE players SET email=NEW.email WHERE person_id=identity_row.id AND id<>NEW.id;
    RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS obhl_registration_email ON players;
CREATE TRIGGER obhl_registration_email BEFORE UPDATE OF email ON players
    FOR EACH ROW WHEN (NEW.email IS DISTINCT FROM OLD.email) EXECUTE FUNCTION obhl_registration_email();

CREATE OR REPLACE FUNCTION obhl_check_ref_assignment() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF EXISTS (SELECT FROM seasons s JOIN league_definitions l ON l.id=s.league_definition_id
               WHERE s.id=NEW.season_id AND l.code='B')
       AND (NEW.referee1_id IS NOT NULL OR NEW.referee2_id IS NOT NULL)
       THEN RAISE EXCEPTION 'B League referees are scheduled externally'; END IF;
    RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS obhl_ref_assignment ON games;
CREATE TRIGGER obhl_ref_assignment BEFORE INSERT OR UPDATE OF season_id,referee1_id,referee2_id ON games
    FOR EACH ROW EXECUTE FUNCTION obhl_check_ref_assignment();

-- The operational goalie roster is explicitly scoped to a competition.
CREATE OR REPLACE FUNCTION obhl_season_goalie_membership() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE mid bigint;
BEGIN
    INSERT INTO league_memberships(person_id,season_id)
        SELECT id,NEW.season_id FROM people WHERE user_id=NEW.user_id
        ON CONFLICT(person_id,season_id) DO UPDATE SET person_id=EXCLUDED.person_id RETURNING id INTO STRICT mid;
    INSERT INTO membership_roles VALUES(mid,'GOALIE') ON CONFLICT DO NOTHING;
    RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS obhl_goalie_membership ON season_goalies;
CREATE TRIGGER obhl_goalie_membership AFTER INSERT ON season_goalies
    FOR EACH ROW EXECUTE FUNCTION obhl_season_goalie_membership();

INSERT INTO obhl_schema_changes(version) VALUES ('075') ON CONFLICT DO NOTHING;
COMMIT;
