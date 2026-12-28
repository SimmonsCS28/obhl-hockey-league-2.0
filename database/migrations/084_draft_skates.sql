-- Draft skates: the ice time before a draft where the GMs rate the players who are new to the league.
-- Apply before starting the new application. Safe to run more than once.
--
-- A skate belongs to a league and not to a season, because the season it is for is often not on the
-- site yet. It stays 'open' until that league's next draft is finalized, which is how the draft
-- setup wizard knows which ratings to offer.
--
-- The two tokens are kept as they are, unlike the draft board's share link, which only keeps a hash.
-- The commissioner has to be able to show the link again at the rink, and to give a GM their own page
-- back when their phone dies. All they open is names, positions and jerseys, never an email.
BEGIN;
CREATE TABLE IF NOT EXISTS draft_skates (
    id bigserial PRIMARY KEY,
    league_definition_id bigint NOT NULL REFERENCES league_definitions(id),
    status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','drafted','discarded')),
    -- The season whose draft came after this skate. Empty until then.
    season_id bigint REFERENCES seasons(id) ON DELETE SET NULL,
    file_name text NOT NULL,
    -- What every GM opens to get a page of their own.
    join_token text NOT NULL UNIQUE,
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_draft_skates_one_open ON draft_skates(league_definition_id) WHERE status = 'open';

-- The jersey is only there to tell people apart on the ice. It never goes to the draft.
CREATE TABLE IF NOT EXISTS draft_skate_rookies (
    id bigserial PRIMARY KEY,
    skate_id bigint NOT NULL REFERENCES draft_skates(id) ON DELETE CASCADE,
    first_name text NOT NULL,
    last_name text NOT NULL,
    email text NOT NULL,
    position text NOT NULL,
    jersey_color text NOT NULL DEFAULT '',
    -- Text, because 0 and 00 are two different jerseys.
    jersey_number text NOT NULL DEFAULT '',
    absent boolean NOT NULL DEFAULT false
);
CREATE INDEX IF NOT EXISTS idx_draft_skate_rookies_skate ON draft_skate_rookies(skate_id);

-- GMs have no account or role for the new season yet, so a name and a token is all there is.
CREATE TABLE IF NOT EXISTS draft_skate_gms (
    id bigserial PRIMARY KEY,
    skate_id bigint NOT NULL REFERENCES draft_skates(id) ON DELETE CASCADE,
    name text NOT NULL,
    token text NOT NULL UNIQUE,
    finalized_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_draft_skate_gms_name ON draft_skate_gms(skate_id, lower(name));

-- One row per GM and rookie, so no GM can write over another one's rating.
CREATE TABLE IF NOT EXISTS draft_skate_ratings (
    gm_id bigint NOT NULL REFERENCES draft_skate_gms(id) ON DELETE CASCADE,
    rookie_id bigint NOT NULL REFERENCES draft_skate_rookies(id) ON DELETE CASCADE,
    rating integer NOT NULL CHECK (rating BETWEEN 1 AND 10),
    PRIMARY KEY (gm_id, rookie_id)
);
CREATE INDEX IF NOT EXISTS idx_draft_skate_ratings_rookie ON draft_skate_ratings(rookie_id);
INSERT INTO obhl_schema_changes(version) VALUES ('084') ON CONFLICT DO NOTHING;
COMMIT;
