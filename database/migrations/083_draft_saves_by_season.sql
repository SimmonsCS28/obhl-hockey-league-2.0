-- Ties every saved draft to the season it is for, so the draft tool can tell which league it
-- belongs to. Until now a save only carried the season's NAME, and names repeat across leagues.
-- Apply before starting the new application. Safe to run more than once.
BEGIN;

ALTER TABLE draft_saves ADD COLUMN IF NOT EXISTS season_id bigint REFERENCES seasons(id) ON DELETE SET NULL;

UPDATE draft_saves d SET season_id = s.id
  FROM seasons s
 WHERE d.season_id IS NULL
   AND d.draft_data->>'seasonId' ~ '^[0-9]+$'
   AND s.id = (d.draft_data->>'seasonId')::bigint;

-- The oldest saves have no season id inside them. Match those by name, but only when exactly
-- one league season has that name.
UPDATE draft_saves d SET season_id = s.id
  FROM seasons s
 WHERE d.season_id IS NULL AND s.type = 'LEAGUE' AND s.name = d.season_name
   AND (SELECT count(*) FROM seasons x WHERE x.type = 'LEAGUE' AND x.name = d.season_name) = 1;

CREATE INDEX IF NOT EXISTS idx_draft_saves_season ON draft_saves (season_id);

-- 'discarded' is a draft somebody chose to throw away before finishing it. The row is kept.
ALTER TABLE draft_saves DROP CONSTRAINT IF EXISTS draft_saves_status_check;
ALTER TABLE draft_saves ADD CONSTRAINT draft_saves_status_check
    CHECK (status IN ('saved', 'complete', 'discarded'));

COMMENT ON COLUMN draft_saves.season_id IS 'Season this draft is for; its league decides who may run the draft';
COMMENT ON COLUMN draft_saves.status IS 'saved (in progress), complete (finalized) or discarded (thrown away unfinished)';

COMMIT;
