BEGIN;

-- A GM is appointed for one season by its roster (075), so a new GM has access as soon as the draft
-- is finalized. Finalizing also completes the league's earlier seasons, and that now ends the access
-- of the GMs in them. The appointment itself stays, so rosters still show who the GM was, and
-- reopening a season gives its GMs their access back.
CREATE OR REPLACE VIEW competition_roles AS
SELECT m.person_id, m.season_id, r.role_code::text
FROM league_memberships m JOIN membership_roles r ON r.membership_id=m.id
JOIN seasons s ON s.id=m.season_id LEFT JOIN league_definitions l ON l.id=s.league_definition_id
WHERE m.status='active' AND (l.code IS DISTINCT FROM 'B' OR r.role_code NOT IN ('REF','REF_COORDINATOR'))
AND (r.role_code<>'GM' OR s.status NOT IN ('completed','cancelled'))
UNION
SELECT r.person_id, s.id, r.role_code FROM league_roles r
JOIN seasons s ON s.league_definition_id=r.league_definition_id
JOIN league_definitions l ON l.id=s.league_definition_id
WHERE (l.code<>'B' OR r.role_code NOT IN ('REF','REF_COORDINATOR'))
AND NOT EXISTS (SELECT FROM league_memberships m WHERE m.person_id=r.person_id
    AND m.season_id=s.id AND m.status='inactive');

INSERT INTO obhl_schema_changes(version) VALUES ('086') ON CONFLICT DO NOTHING;
COMMIT;
