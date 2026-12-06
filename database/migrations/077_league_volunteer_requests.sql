BEGIN;
CREATE TABLE IF NOT EXISTS league_volunteer_requests (
    person_id bigint NOT NULL REFERENCES people(id),
    league_definition_id bigint NOT NULL REFERENCES league_definitions(id),
    role_code text NOT NULL CHECK (role_code IN ('GOALIE','REF','SCOREKEEPER')),
    status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','declined','withdrawn')),
    requested_at timestamptz NOT NULL DEFAULT now(),
    reviewed_by bigint REFERENCES users(id),
    reviewed_at timestamptz,
    PRIMARY KEY (person_id, league_definition_id, role_code)
);
INSERT INTO obhl_schema_changes(version) VALUES ('077') ON CONFLICT DO NOTHING;
COMMIT;
