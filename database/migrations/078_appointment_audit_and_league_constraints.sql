BEGIN;

-- Hibernate includes gm_id in ordinary team edits. Only validate new assignments.
DROP TRIGGER IF EXISTS obhl_team_gm_assignment ON teams;
DROP TRIGGER IF EXISTS obhl_team_gm_insert ON teams;
CREATE TRIGGER obhl_team_gm_insert AFTER INSERT ON teams
    FOR EACH ROW WHEN (NEW.gm_id IS NOT NULL) EXECUTE FUNCTION obhl_team_gm_assignment();
CREATE TRIGGER obhl_team_gm_assignment AFTER UPDATE OF gm_id ON teams
    FOR EACH ROW WHEN (OLD.gm_id IS DISTINCT FROM NEW.gm_id) EXECUTE FUNCTION obhl_team_gm_assignment();

CREATE UNIQUE INDEX IF NOT EXISTS uq_seasons_name_within_league ON seasons(league_definition_id,name) WHERE type='LEAGUE';

CREATE TABLE IF NOT EXISTS league_role_audit (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    person_id bigint NOT NULL,
    league_definition_id bigint NOT NULL,
    role_code text NOT NULL,
    change_type text NOT NULL CHECK (change_type IN ('baseline','granted','revoked')),
    actor_user_id bigint,
    database_actor text NOT NULL DEFAULT current_user,
    changed_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

-- Distinguish appointments already present at upgrade from grants with a known human actor.
INSERT INTO league_role_audit(person_id,league_definition_id,role_code,change_type)
SELECT person_id,league_definition_id,role_code,'baseline' FROM league_roles
WHERE NOT EXISTS (SELECT FROM obhl_schema_changes WHERE version='078');

CREATE OR REPLACE FUNCTION obhl_audit_league_role() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    actor bigint := nullif(current_setting('obhl.appointment_actor_id',true),'')::bigint;
BEGIN
    IF TG_OP='UPDATE' AND OLD IS NOT DISTINCT FROM NEW THEN RETURN NULL; END IF;
    IF TG_OP IN ('UPDATE','DELETE') THEN
        INSERT INTO league_role_audit(person_id,league_definition_id,role_code,change_type,actor_user_id)
        VALUES(OLD.person_id,OLD.league_definition_id,OLD.role_code,'revoked',actor);
    END IF;
    IF TG_OP IN ('INSERT','UPDATE') THEN
        INSERT INTO league_role_audit(person_id,league_definition_id,role_code,change_type,actor_user_id)
        VALUES(NEW.person_id,NEW.league_definition_id,NEW.role_code,'granted',actor);
    END IF;
    RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS obhl_league_role_audit ON league_roles;
CREATE TRIGGER obhl_league_role_audit AFTER INSERT OR DELETE OR UPDATE ON league_roles
    FOR EACH ROW EXECUTE FUNCTION obhl_audit_league_role();

INSERT INTO obhl_schema_changes(version) VALUES ('078') ON CONFLICT DO NOTHING;
COMMIT;
