-- One record per person, whatever email they use. Until now a new address made a new person, which
-- split somebody's seasons and stats in two.
-- Apply before starting the new application. Safe to run more than once.
--
--   person_emails     addresses somebody used before. A sign-up with one of them finds that person.
--   people_not_same   two people with the same name who are not the same person, so nobody is asked twice.
--   person_joins      what every join moved. There is no undo button, so this is how to take one apart.
BEGIN;

CREATE TABLE IF NOT EXISTS person_emails (
    email_lower text PRIMARY KEY CHECK (email_lower<>'' AND email_lower=lower(trim(email_lower))),
    person_id bigint NOT NULL REFERENCES people(id) ON DELETE CASCADE,
    -- true when somebody said this address is theirs. false when it was only replaced by another one:
    -- that can also be a typing mistake, so those count only for a sign-up under the same name.
    confirmed boolean NOT NULL DEFAULT false,
    added_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_person_emails_person ON person_emails(person_id);

CREATE TABLE IF NOT EXISTS people_not_same (
    person_a bigint NOT NULL REFERENCES people(id) ON DELETE CASCADE,
    person_b bigint NOT NULL REFERENCES people(id) ON DELETE CASCADE,
    decided_by bigint REFERENCES users(id) ON DELETE SET NULL,
    decided_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (person_a,person_b), CHECK (person_a<person_b)
);

CREATE TABLE IF NOT EXISTS person_joins (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    kept_person_id bigint NOT NULL,
    joined_person_id bigint NOT NULL,
    kept_user_id bigint,
    joined_user_id bigint,
    moved jsonb NOT NULL,
    joined_by bigint,
    joined_at timestamptz NOT NULL DEFAULT now()
);

CREATE OR REPLACE FUNCTION obhl_plain_name(first text,last text) RETURNS text LANGUAGE sql IMMUTABLE AS $$
    SELECT regexp_replace(lower(coalesce(first,'')||coalesce(last,'')),'[^[:alnum:]]','','g')
$$;

-- Whose address this is: the one they use now, or one they used before.
CREATE OR REPLACE FUNCTION obhl_person_for(mail text,first text,last text) RETURNS bigint LANGUAGE sql STABLE AS $$
    SELECT coalesce(
        (SELECT id FROM people WHERE email_lower=lower(trim(mail))),
        (SELECT p.id FROM person_emails e JOIN people p ON p.id=e.person_id
          WHERE e.email_lower=lower(trim(mail)) AND (e.confirmed
             OR obhl_plain_name(p.first_name,p.last_name)=obhl_plain_name(first,last)
             OR EXISTS (SELECT FROM players r WHERE r.person_id=p.id
                         AND obhl_plain_name(r.first_name,r.last_name)=obhl_plain_name(first,last)))))
$$;

-- Moves somebody to another address everywhere, and remembers the one they had.
CREATE OR REPLACE FUNCTION obhl_set_person_email(pid bigint,address text,sure boolean DEFAULT false) RETURNS void LANGUAGE plpgsql AS $$
DECLARE
    mail text := nullif(lower(trim(address)),'');
    had text;
BEGIN
    SELECT email_lower INTO STRICT had FROM people WHERE id=pid FOR UPDATE;
    IF mail IS NULL THEN RAISE EXCEPTION 'An email address is needed'; END IF;
    IF EXISTS (SELECT FROM people WHERE email_lower=mail AND id<>pid) THEN
        RAISE EXCEPTION 'Another player record already uses this email' USING ERRCODE='unique_violation';
    END IF;
    DELETE FROM person_emails WHERE email_lower=mail;
    UPDATE people SET email_lower=mail WHERE id=pid AND email_lower IS DISTINCT FROM mail;
    UPDATE player_profiles SET email_lower=mail WHERE person_id=pid AND email_lower<>mail;
    UPDATE players SET email=trim(address) WHERE person_id=pid AND email IS DISTINCT FROM trim(address);
    IF had<>mail THEN
        INSERT INTO person_emails(email_lower,person_id,confirmed) VALUES(had,pid,sure)
            ON CONFLICT (email_lower) DO UPDATE SET person_id=pid,confirmed=person_emails.confirmed OR sure;
    END IF;
END $$;

-- New accounts and new player rows (071). An address somebody used before now leads back to them.
CREATE OR REPLACE FUNCTION obhl_link_person() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    pid bigint;
    mail text := nullif(lower(trim(NEW.email)),'');
    uses text;
BEGIN
    IF TG_TABLE_NAME='users' THEN
        IF mail IS NOT NULL THEN pid := obhl_person_for(mail,NEW.first_name,NEW.last_name); END IF;
        IF pid IS NOT NULL THEN
            UPDATE people SET user_id=NEW.id WHERE id=pid AND (user_id IS NULL OR user_id=NEW.id);
            IF NOT FOUND THEN RAISE EXCEPTION 'This email is already linked to an account'; END IF;
            PERFORM obhl_set_person_email(pid,NEW.email);
            RETURN NEW;
        END IF;
        DELETE FROM person_emails WHERE email_lower=mail;
        INSERT INTO people(email_lower,user_id,first_name,last_name) VALUES(mail,NEW.id,NEW.first_name,NEW.last_name)
            ON CONFLICT(email_lower) DO UPDATE SET user_id=EXCLUDED.user_id
            WHERE people.user_id IS NULL OR people.user_id=EXCLUDED.user_id;
        IF NOT FOUND THEN RAISE EXCEPTION 'This email is already linked to an account'; END IF;
    ELSIF NEW.person_id IS NULL THEN
        IF mail IS NULL THEN
            INSERT INTO people(first_name,last_name) VALUES(NEW.first_name,NEW.last_name) RETURNING id INTO pid;
        ELSE
            pid := obhl_person_for(mail,NEW.first_name,NEW.last_name);
            IF pid IS NULL THEN
                DELETE FROM person_emails WHERE email_lower=mail;
                INSERT INTO people(email_lower,first_name,last_name) VALUES(mail,NEW.first_name,NEW.last_name)
                    ON CONFLICT(email_lower) DO UPDATE SET email_lower=EXCLUDED.email_lower RETURNING id INTO pid;
            ELSE
                -- Accounts and player rows are still matched by address in many places, so every row
                -- of one person carries the address they use now.
                SELECT coalesce(u.email,p.email_lower) INTO uses FROM people p LEFT JOIN users u ON u.id=p.user_id WHERE p.id=pid;
                IF lower(trim(uses))<>mail THEN NEW.email := uses; END IF;
            END IF;
        END IF;
        NEW.person_id := pid;
    END IF;
    RETURN NEW;
END $$;

-- A changed account email (075). An account that was joined into another one has no person any more.
CREATE OR REPLACE FUNCTION obhl_sync_account_email() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE pid bigint;
BEGIN
    SELECT id INTO pid FROM people WHERE user_id=NEW.id;
    IF pid IS NOT NULL THEN PERFORM obhl_set_person_email(pid,NEW.email); END IF;
    RETURN NEW;
END $$;

-- A changed email on one player row, for somebody without an account (075).
CREATE OR REPLACE FUNCTION obhl_registration_email() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    identity_row people;
    new_mail text := nullif(lower(trim(NEW.email)),'');
BEGIN
    SELECT * INTO STRICT identity_row FROM people WHERE id=NEW.person_id FOR UPDATE;
    IF new_mail IS NOT DISTINCT FROM identity_row.email_lower THEN RETURN NEW; END IF;
    IF identity_row.user_id IS NOT NULL THEN
        RAISE EXCEPTION 'Change this member email on the linked account';
    END IF;
    IF new_mail IS NULL THEN RAISE EXCEPTION 'A linked contact address cannot be cleared on a single registration'; END IF;
    IF EXISTS (SELECT FROM people WHERE email_lower=new_mail) THEN
        RAISE EXCEPTION 'Another player record already uses this email' USING ERRCODE='unique_violation';
    END IF;
    DELETE FROM person_emails WHERE email_lower=new_mail;
    UPDATE people SET email_lower=new_mail WHERE id=identity_row.id;
    UPDATE player_profiles SET email_lower=new_mail WHERE person_id=identity_row.id;
    UPDATE players SET email=NEW.email WHERE person_id=identity_row.id AND id<>NEW.id;
    IF identity_row.email_lower IS NOT NULL THEN
        INSERT INTO person_emails(email_lower,person_id) VALUES(identity_row.email_lower,identity_row.id)
            ON CONFLICT (email_lower) DO NOTHING;
    END IF;
    RETURN NEW;
END $$;

-- Somebody said that a sign-up with this address is a person the site already knows. An account keeps
-- its own email, because that is how they sign in. Without an account the newest address wins.
CREATE OR REPLACE FUNCTION obhl_same_person(pid bigint,address text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE
    known people;
    mail text := nullif(lower(trim(address)),'');
BEGIN
    SELECT * INTO STRICT known FROM people WHERE id=pid FOR UPDATE;
    -- An address with a record of its own needs a join, which is for an admin to decide.
    IF mail IS NULL OR EXISTS (SELECT FROM people WHERE email_lower=mail) THEN RETURN; END IF;
    IF known.user_id IS NULL THEN
        PERFORM obhl_set_person_email(pid,address,true);
    ELSE
        INSERT INTO person_emails(email_lower,person_id,confirmed) VALUES(mail,pid,true)
            ON CONFLICT (email_lower) DO UPDATE SET person_id=EXCLUDED.person_id,confirmed=true;
    END IF;
END $$;

-- Pairs worth asking about: the same name, and never in the same season. A record with nothing on it
-- (no season, and no account anybody can use) is left out, because it splits nothing.
CREATE OR REPLACE VIEW possible_same_people AS
WITH named AS (
    SELECT p.id,obhl_plain_name(p.first_name,p.last_name) AS plain FROM people p
     WHERE EXISTS (SELECT FROM players r WHERE r.person_id=p.id)
        OR EXISTS (SELECT FROM users u WHERE u.id=p.user_id AND u.is_active)
)
SELECT a.id AS person_a,b.id AS person_b FROM named a JOIN named b ON b.plain=a.plain AND a.id<b.id
 WHERE a.plain<>''
   AND NOT EXISTS (SELECT FROM people_not_same n WHERE n.person_a=a.id AND n.person_b=b.id)
   AND NOT EXISTS (SELECT FROM players x JOIN players y ON y.season_id=x.season_id WHERE x.person_id=a.id AND y.person_id=b.id);

-- Makes one person out of two. The kept record's name and email stay, and so does its account when it
-- has one. Everything the other one did moves over. All of it happens, or none of it.
CREATE OR REPLACE FUNCTION obhl_join_people(keep bigint,gone bigint,actor bigint) RETURNS void LANGUAGE plpgsql AS $$
DECLARE
    k people;
    g people;
    ku bigint;                -- the account that stays
    gu bigint;                -- the account that is switched off, when both had one
    old_account users;
    address text;
    season text;
    log jsonb;
    m record;
    into_membership bigint;
BEGIN
    IF keep=gone THEN RAISE EXCEPTION 'Choose two different people'; END IF;
    PERFORM FROM people WHERE id IN (keep,gone) ORDER BY id FOR UPDATE;
    SELECT * INTO k FROM people WHERE id=keep;
    SELECT * INTO g FROM people WHERE id=gone;
    IF k.id IS NULL OR g.id IS NULL THEN RAISE EXCEPTION 'One of these two is not there any more'; END IF;

    SELECT s.name INTO season FROM players x JOIN players y ON y.season_id=x.season_id JOIN seasons s ON s.id=x.season_id
     WHERE x.person_id=keep AND y.person_id=gone LIMIT 1;
    IF season IS NOT NULL THEN RAISE EXCEPTION 'Both are on the player list of %, so they cannot be one person',season; END IF;

    ku := coalesce(k.user_id,g.user_id);
    IF k.user_id IS NOT NULL THEN gu := g.user_id; END IF;
    IF gu IS NOT NULL THEN
        IF EXISTS (SELECT FROM user_roles ur JOIN roles r ON r.id=ur.role_id WHERE ur.user_id=gu AND r.name='ADMIN') THEN
            RAISE EXCEPTION 'Keep the one with the admin account';
        END IF;
        IF EXISTS (SELECT FROM games x WHERE ku IN (x.goalie1_id,x.goalie2_id,x.referee1_id,x.referee2_id,x.scorekeeper_id)
                                          AND gu IN (x.goalie1_id,x.goalie2_id,x.referee1_id,x.referee2_id,x.scorekeeper_id))
           OR EXISTS (SELECT FROM shift_assignments x JOIN shift_assignments y ON y.game_id=x.game_id WHERE x.user_id=ku AND y.user_id=gu) THEN
            RAISE EXCEPTION 'Both are working the same game, so they cannot be one person';
        END IF;
        SELECT * INTO old_account FROM users WHERE id=gu FOR UPDATE;
    END IF;
    PERFORM set_config('obhl.appointment_actor_id',coalesce(actor::text,''),true);

    log := jsonb_build_object(
        'person',to_jsonb(g),
        'keptEmail',k.email_lower,
        'account',CASE WHEN gu IS NOT NULL THEN jsonb_build_object('username',old_account.username,'email',old_account.email,'isActive',old_account.is_active) END,
        'players',(SELECT jsonb_agg(jsonb_build_object('id',id,'email',email) ORDER BY id) FROM players WHERE person_id=gone),
        'memberships',(SELECT jsonb_agg(jsonb_build_object('id',x.id,'seasonId',x.season_id,'status',x.status,
            'roles',(SELECT jsonb_agg(role_code) FROM membership_roles WHERE membership_id=x.id),
            'teams',(SELECT jsonb_agg(jsonb_build_object('teamId',team_id,'as',assignment_role)) FROM membership_teams WHERE membership_id=x.id)) ORDER BY x.id)
            FROM league_memberships x WHERE x.person_id=gone),
        'leagueRoles',(SELECT jsonb_agg(jsonb_build_object('league',league_definition_id,'role',role_code)) FROM league_roles WHERE person_id=gone),
        'profiles',(SELECT jsonb_agg(to_jsonb(x)) FROM player_profiles x WHERE x.person_id IN (keep,gone)),
        'games',(SELECT jsonb_agg(jsonb_build_object('id',x.id,'goalie1',x.goalie1_id,'goalie2',x.goalie2_id,'referee1',x.referee1_id,
            'referee2',x.referee2_id,'scorekeeper',x.scorekeeper_id) ORDER BY x.id) FROM games x
            WHERE gu IN (x.goalie1_id,x.goalie2_id,x.referee1_id,x.referee2_id,x.scorekeeper_id)),
        'shifts',(SELECT jsonb_agg(id ORDER BY id) FROM shift_assignments WHERE user_id=gu),
        'seasonGoalies',(SELECT jsonb_agg(to_jsonb(x)) FROM season_goalies x WHERE x.user_id=gu),
        'roles',(SELECT jsonb_agg(r.name) FROM user_roles ur JOIN roles r ON r.id=ur.role_id WHERE ur.user_id=gu));

    -- What belongs to the person.
    UPDATE players SET person_id=keep WHERE person_id=gone;
    FOR m IN SELECT * FROM league_memberships WHERE person_id=gone LOOP
        SELECT id INTO into_membership FROM league_memberships WHERE person_id=keep AND season_id=m.season_id;
        IF into_membership IS NULL THEN
            UPDATE league_memberships SET person_id=keep,updated_at=now() WHERE id=m.id;
        ELSE
            INSERT INTO membership_roles(membership_id,role_code)
                SELECT into_membership,role_code FROM membership_roles WHERE membership_id=m.id ON CONFLICT DO NOTHING;
            INSERT INTO membership_teams(membership_id,team_id,assignment_role)
                SELECT into_membership,team_id,assignment_role FROM membership_teams WHERE membership_id=m.id ON CONFLICT DO NOTHING;
            UPDATE membership_audit SET membership_id=into_membership WHERE membership_id=m.id;
            UPDATE league_memberships SET status='active',updated_at=now() WHERE id=into_membership AND status<>'active' AND m.status='active';
            DELETE FROM membership_roles WHERE membership_id=m.id;
            DELETE FROM membership_teams WHERE membership_id=m.id;
            DELETE FROM league_memberships WHERE id=m.id;
        END IF;
    END LOOP;
    INSERT INTO league_roles(person_id,league_definition_id,role_code)
        SELECT keep,league_definition_id,role_code FROM league_roles WHERE person_id=gone ON CONFLICT DO NOTHING;
    DELETE FROM league_roles WHERE person_id=gone;
    UPDATE league_volunteer_requests v SET person_id=keep WHERE v.person_id=gone AND NOT EXISTS (SELECT FROM league_volunteer_requests o
        WHERE o.person_id=keep AND o.league_definition_id=v.league_definition_id AND o.role_code=v.role_code);
    DELETE FROM league_volunteer_requests WHERE person_id=gone;
    UPDATE attendance_emails v SET to_person_id=keep WHERE v.to_person_id=gone AND NOT EXISTS (SELECT FROM attendance_emails o
        WHERE o.to_person_id=keep AND o.game_id=v.game_id AND o.about_player_id=v.about_player_id AND o.game_night=v.game_night
          AND o.kind=v.kind AND o.answered_at IS NOT DISTINCT FROM v.answered_at);
    DELETE FROM attendance_emails WHERE to_person_id=gone;

    -- One profile card. The kept one wins, and the other fills in what it leaves empty.
    IF EXISTS (SELECT FROM player_profiles WHERE person_id=keep) THEN
        UPDATE player_profiles a SET
            birth_date=coalesce(a.birth_date,b.birth_date),hometown=coalesce(a.hometown,b.hometown),
            height_inches=coalesce(a.height_inches,b.height_inches),weight_lbs=coalesce(a.weight_lbs,b.weight_lbs),
            shoots=coalesce(a.shoots,b.shoots),
            photo_key=CASE WHEN a.photo_key IS NULL THEN b.photo_key ELSE a.photo_key END,
            photo_content_type=CASE WHEN a.photo_key IS NULL THEN b.photo_content_type ELSE a.photo_content_type END,
            photo_size_bytes=CASE WHEN a.photo_key IS NULL THEN b.photo_size_bytes ELSE a.photo_size_bytes END,
            photo_updated_at=CASE WHEN a.photo_key IS NULL THEN b.photo_updated_at ELSE a.photo_updated_at END,
            use_photo_avatar=CASE WHEN a.photo_key IS NULL THEN b.use_photo_avatar ELSE a.use_photo_avatar END
          FROM player_profiles b WHERE a.person_id=keep AND b.person_id=gone;
        DELETE FROM player_profiles WHERE person_id=gone;
    ELSE
        UPDATE player_profiles SET person_id=keep WHERE person_id=gone;
    END IF;
    UPDATE player_profiles SET user_id=ku WHERE person_id=keep AND user_id IS DISTINCT FROM ku;

    -- What belongs to the account: games, shifts, days off, pay. Where both have an entry, the kept one
    -- stays. A pay line that would clash stays on the old account, because it has been paid.
    IF gu IS NOT NULL THEN
        UPDATE games SET
            goalie1_id=CASE WHEN goalie1_id=gu THEN ku ELSE goalie1_id END,goalie2_id=CASE WHEN goalie2_id=gu THEN ku ELSE goalie2_id END,
            scorekeeper_id=CASE WHEN scorekeeper_id=gu THEN ku ELSE scorekeeper_id END
          WHERE gu IN (goalie1_id,goalie2_id,scorekeeper_id);
        UPDATE games SET referee1_id=CASE WHEN referee1_id=gu THEN ku ELSE referee1_id END,
            referee2_id=CASE WHEN referee2_id=gu THEN ku ELSE referee2_id END WHERE gu IN (referee1_id,referee2_id);
        UPDATE shift_assignments SET user_id=ku WHERE user_id=gu;
        UPDATE season_goalies a SET is_fulltime=true FROM season_goalies b
            WHERE a.user_id=ku AND b.user_id=gu AND b.season_id=a.season_id AND b.is_fulltime AND NOT a.is_fulltime;
        UPDATE season_goalies v SET user_id=ku WHERE user_id=gu AND NOT EXISTS (SELECT FROM season_goalies o WHERE o.user_id=ku AND o.season_id=v.season_id);
        DELETE FROM season_goalies WHERE user_id=gu;
        UPDATE goalie_availability v SET user_id=ku WHERE user_id=gu AND NOT EXISTS (SELECT FROM goalie_availability o
            WHERE o.user_id=ku AND o.season_id=v.season_id AND o.game_date=v.game_date);
        DELETE FROM goalie_availability WHERE user_id=gu;
        UPDATE goalie_unavailability SET user_id=ku WHERE user_id=gu;
        UPDATE staff_unavailability v SET user_id=ku WHERE user_id=gu AND NOT EXISTS (SELECT FROM staff_unavailability o
            WHERE o.user_id=ku AND o.role=v.role AND o.unavailable_date=v.unavailable_date);
        DELETE FROM staff_unavailability WHERE user_id=gu;
        UPDATE staff_pay_rates v SET user_id=ku WHERE user_id=gu AND NOT EXISTS (SELECT FROM staff_pay_rates o WHERE o.user_id=ku AND o.role=v.role);
        DELETE FROM staff_pay_rates WHERE user_id=gu;
        UPDATE staff_pay_lines v SET user_id=ku WHERE user_id=gu AND NOT EXISTS (SELECT FROM staff_pay_lines o
            WHERE o.user_id=ku AND o.period_id=v.period_id AND o.role=v.role);
        UPDATE goalie_profiles v SET user_id=ku WHERE user_id=gu AND NOT EXISTS (SELECT FROM goalie_profiles o WHERE o.user_id=ku);
        UPDATE coordinator_notification_prefs v SET user_id=ku WHERE user_id=gu AND NOT EXISTS (SELECT FROM coordinator_notification_prefs o
            WHERE o.user_id=ku AND o.role=v.role AND o.league_definition_id IS NOT DISTINCT FROM v.league_definition_id);
        DELETE FROM coordinator_notification_prefs WHERE user_id=gu;
        UPDATE member_poll_votes v SET user_id=ku WHERE user_id=gu AND NOT EXISTS (SELECT FROM member_poll_votes o WHERE o.user_id=ku AND o.poll_id=v.poll_id);
        DELETE FROM member_poll_votes WHERE user_id=gu;
        UPDATE tournament_draft_entrants SET user_id=ku WHERE user_id=gu;
        UPDATE players SET user_id=ku WHERE user_id=gu;
        UPDATE game_attendance SET answered_by=ku WHERE answered_by=gu;
        UPDATE roles SET created_by=(SELECT username FROM users WHERE id=ku) WHERE created_by=old_account.username;
        INSERT INTO user_roles(user_id,role_id) SELECT ku,ur.role_id FROM user_roles ur JOIN roles r ON r.id=ur.role_id
            WHERE ur.user_id=gu AND r.name<>'GM' ON CONFLICT DO NOTHING;
    END IF;

    -- Both sets of old addresses stay with the one person, and so do the answers about who they are not.
    UPDATE person_emails SET person_id=keep WHERE person_id=gone;
    INSERT INTO people_not_same(person_a,person_b,decided_by,decided_at)
        SELECT least(keep,o.other),greatest(keep,o.other),o.decided_by,o.decided_at FROM (
            SELECT CASE WHEN person_a=gone THEN person_b ELSE person_a END AS other,decided_by,decided_at
              FROM people_not_same WHERE gone IN (person_a,person_b)) o
         WHERE o.other<>keep ON CONFLICT DO NOTHING;
    DELETE FROM people WHERE id=gone;
    IF g.email_lower IS NOT NULL AND g.email_lower IS DISTINCT FROM k.email_lower THEN
        INSERT INTO person_emails(email_lower,person_id,confirmed) VALUES(g.email_lower,keep,true)
            ON CONFLICT (email_lower) DO UPDATE SET person_id=EXCLUDED.person_id,confirmed=true;
    END IF;

    IF gu IS NOT NULL THEN
        -- The row has to stay, because old records still name it. Nobody can sign in to it, and its
        -- address is free again.
        UPDATE users SET is_active=false,username='joined-'||gu,email='joined-'||gu||'@joined.invalid',
            password_reset_token_hash=NULL,password_reset_expires_at=NULL,updated_at=now() WHERE id=gu;
        address := (SELECT email FROM users WHERE id=ku);
    ELSE
        address := coalesce(k.email_lower,g.email_lower);
        UPDATE people SET user_id=ku WHERE id=keep AND user_id IS DISTINCT FROM ku;
        UPDATE users SET email=address,updated_at=now() WHERE id=ku AND lower(trim(email))<>address;
        address := coalesce((SELECT email FROM users WHERE id=ku),address);
    END IF;
    IF address IS NOT NULL THEN PERFORM obhl_set_person_email(keep,address,true); END IF;

    INSERT INTO person_joins(kept_person_id,joined_person_id,kept_user_id,joined_user_id,moved,joined_by)
        VALUES(keep,gone,ku,gu,log,actor);
END $$;

INSERT INTO obhl_schema_changes(version) VALUES ('088') ON CONFLICT DO NOTHING;
COMMIT;
