# Multi-league data model

The multi-league schema through migration 078 connects each player to a stable identity and each league assignment to a calendar session. The two views below show the competition and membership records used by the multi-league site. For the broader schema through migration 070, see the [December 1 database ERD](https://claude.ai/artifact/3xDgbDARgaEzowPQburzqH).

For the iPhone and Android client, see the [phone app architecture and delivery plan](phone-app.md).

## Data model ERD

### Competitions, games, and announcements

Winter 2026–27 is one calendar session. Running C and D that winter creates two rows in `seasons`, each with its own teams, games, and recap. The API uses the row’s ID as `seasonId`. An announcement can span every session of one league, or reach all of OBHL when its league ID is null.

```mermaid
erDiagram
    league_definitions |o--o{ seasons : offers
    calendar_sessions |o--o{ seasons : groups
    league_definitions |o--o{ announcements : targets
    seasons ||--o{ teams : fields
    seasons ||--o{ games : schedules
    teams ||--o{ games : hosts
    teams ||--o{ games : visits
    seasons ||--o| season_recaps : summarizes
    league_definitions ||--o{ member_polls : publishes
    league_definitions ||--o{ league_rules : governs
    league_definitions ||--o{ rules_sections : organizes
    league_definitions ||--o{ coordinator_notification_prefs : scopes
    league_definitions |o--o{ users : preferred_by

    league_definitions {
        bigint id PK
        varchar code UK
        varchar name
    }
    calendar_sessions {
        bigint id PK
        text code UK
        varchar name
        date start_date
        date end_date
    }
    seasons {
        bigint id PK
        bigint league_definition_id FK
        bigint session_id FK
        varchar type
        boolean is_active
    }
    announcements {
        integer id PK
        bigint league_definition_id FK "NULL means OBHL-wide"
        boolean is_active
        date start_date
        date end_date
    }
    teams {
        bigint id PK
        bigint season_id FK
    }
    games {
        bigint id PK
        bigint season_id FK
        bigint home_team_id FK
        bigint away_team_id FK
    }
    season_recaps {
        bigint season_id PK, FK
    }
```

Both catalog links are required for a `LEAGUE` season. A unique index permits one such competition per league and session. Each tournament season uses its host league’s staff pool. Its calendar session is optional. Both teams in a game must belong to the game's competition. The season links on teams and players are foreign keys. [Competition migration](../database/migrations/071_multi_league_sessions.sql) · [Staff and identity migration](../database/migrations/075_league_staff_and_identity.sql)

### People, memberships, and team assignments

A person who skates in C and officiates in D has two memberships for that winter. Only the D membership carries the referee role. Moving to another league in summer creates another membership and preserves the winter history. A staff-only member can have roles without a player registration.

```mermaid
erDiagram
    users |o--o| people : links
    people ||--o{ league_role_audit : subject
    users |o--o{ league_role_audit : authorizes
    league_definitions ||--o{ league_role_audit : scopes
    people ||--o{ league_roles : holds
    league_definitions ||--o{ league_roles : appoints
    people ||--o{ league_volunteer_requests : submits
    league_definitions ||--o{ league_volunteer_requests : reviews
    league_roles {
        bigint person_id PK, FK
        bigint league_definition_id PK, FK
        text role_code PK
    }
    people ||--o{ league_memberships : holds
    seasons ||--o{ league_memberships : scopes
    league_memberships ||--o{ membership_roles : grants
    league_memberships ||--o{ membership_teams : assigns
    teams ||--o{ membership_teams : receives
    league_memberships ||--o{ membership_audit : records
    users |o--o{ membership_audit : authorizes
    people ||--o{ players : registers
    seasons |o--o{ players : includes
    teams |o--o{ players : rosters
    people |o--o{ player_profiles : links

    people {
        bigint id PK
        bigint user_id FK, UK
        text email_lower UK
    }
    league_memberships {
        bigint id PK
        bigint person_id FK
        bigint season_id FK
        text status
    }
    membership_roles {
        bigint membership_id PK, FK
        varchar role_code PK
    }
    membership_teams {
        bigint membership_id PK, FK
        bigint team_id PK, FK
        text assignment_role PK
    }
    membership_audit {
        bigint id PK
        bigint membership_id FK
        bigint actor_user_id FK
    }
    players {
        bigint id PK
        bigint person_id FK
        bigint season_id FK
        bigint team_id FK
        varchar position
    }
    player_profiles {
        bigint id PK
        bigint person_id FK
    }
```

A unique constraint permits one membership per person and competition. Team assignments must match the membership’s competition. The account-wide administrator role is managed separately from the roles below.

| Entity | Meaning and constraints |
| --- | --- |
| `calendar_sessions` | Unique code, display name, start/end dates, timezone. Names can be Fall, Winter, Summer or another period; no hardcoded season enum. |
| `league_definitions` | Stable B/C/D/D2 codes. A definition alone does not publish a competition. |
| `seasons` | One LEAGUE row per `(session_id, league_definition_id)`. Competition lifecycle stays independent. Tournament seasons retain their separate existing behavior. |
| `people` | Stable person ID across registrations and years. Optional unique account link; historical participants need not have a login. Normalized email helps initial matching, but is not the durable ID. |
| `league_memberships` | Unique `(person_id, season_id)`, active/inactive status. A member can have several rows in a session and different rows next session. |
| `league_roles` | Ongoing goalie, referee, scorekeeper, coordinator and commissioner appointments. They apply to future competitions and tournaments hosted by the same league. An inactive membership suspends access in that competition. |
| `membership_roles` | PLAYER, GOALIE, REF, SCOREKEEPER, GM and the three coordinator roles, each scoped to a membership. ADMIN remains an account-wide role. REFEREE is normalized to REF. GM follows the roster and never needs granting by hand. It stops giving access once the season is completed, which finalizing the league's next draft does (086). |
| `membership_teams` | PLAYER/GM team assignments; database trigger requires the same competition as the membership. |
| `players` | Existing registration/roster rows, now linked to a stable person. One row per person/competition. Position remains on the registration, so the same person can be a C forward and D goalie. |
| `membership_audit` | Initial backfill and subsequent administrator changes, including actor and before/after role/team/status values. |

The old `leagues` table represents legacy season-owned divisions. It is not the new league catalog and is deliberately retained rather than silently changing its meaning.

An account receives an array from `GET /api/v1/me/memberships`, for example:

```json
[
  { "seasonId": 13, "sessionId": 4, "leagueCode": "C", "status": "active", "roles": ["PLAYER"], "teamIds": [20] },
  { "seasonId": 14, "sessionId": 4, "leagueCode": "D", "status": "active", "roles": ["PLAYER", "GOALIE", "REF"], "teamIds": [24] }
]
```

IDs in this example are illustrative. The array is assembled from relational records, not stored as duplicate JSON on `users`. Moving from C in summer to D in winter adds a new membership; it does not overwrite summer history. Deactivate a membership to revoke its permissions without deleting its history.

## Defaults, browsing, and permissions

The public filters show **League** followed by **Session**. Guests and accounts without active memberships see B, C, D and D2. Members initially see their assigned league codes in B → C → D → D2 order. **Browse all leagues** expands those choices, and **My leagues** returns to the assigned list. With no saved eligible competition, the default comes from the member’s active assignments in the newest available active session. Browsing another league grants no team or staff permissions.

Choosing a league keeps the same session if available. B and D2 appear in the full catalog even before they have competitions. Selecting an empty league shows **No sessions** and an empty scoreboard. Its feed still includes OBHL-wide announcements and posts for that league. My Week combines schedules and scores when **All my leagues** is checked. The admin session dropdown also provides access to tournaments.

Home combines live OBHL-wide announcements with posts for the selected league in one feed, newest first. The announcement audience references a stable league definition and applies across sessions. A null audience means OBHL-wide. Migration 072 assigns pre-expansion announcements to C, their original audience. Admins can publish or edit either audience.

Home, schedule, players, teams, standings, seasons/recaps, and the member dashboard use the selected competition ID. The member dashboard requests that ID explicitly instead of asking for a single global active season, and resolves the registration through the stable person/account link rather than matching the current account email. Both C and D can remain active. Draft finalization retires only older sessions of the same league, including overlapping sessions.

The gateway reads effective permissions from PostgreSQL for each authenticated request. Resource IDs determine the competition for existing games, teams and shifts. Collection operations use their explicit league or competition. Conflicting scopes return an error. The public League and Session dropdowns have independent state from the staff workspace. Members can save their preferred league in Account Settings. Stats-service checks current permissions for privileged fields. Game writes pass through the authorized gateway with a backend credential.

Commissioners manage their league’s teams, games, rules, polls and staffing. Global admins administer accounts, grant commissioner appointments and publish OBHL-wide announcements. A GM’s team authority follows the competition roster. B referees are scheduled and paid externally. Tournaments inherit eligibility from their host league and staff are still assigned to each game individually. A current SCOREKEEPER can score and reopen any game in the competition, including a last-minute fill-in. The host LEAGUE_ADMIN and global ADMIN can also score. Returning a live game to scheduled requires one of those admin roles. Referee appointments confer officiating duties only.

Administrators manage memberships from the user editor. Account role controls are limited to USER/ADMIN; staff roles are assigned in the league membership editor. Creating a league competition requires a calendar session and league, with a new-session option in Season Management. The API supports:

- `GET /api/v1/session-catalog` and administrator `POST` to create a session.
- `GET /api/v1/me/memberships` for the signed-in account.
- Administrator `GET /api/v1/users/{userId}/memberships`.
- Administrator `PUT /api/v1/users/{userId}/memberships/{seasonId}` with `status`, `roles`, and `teamIds`.

Membership assignment does not invent registration details or player statistics. Create a registration when the person actually plays; staff-only members can have a membership without a player row. Ingestion will coordinate those operations explicitly.

League-season names are unique within each league. C and D can both call their competition Winter 2027. Migration 078 records existing league appointments as a baseline. Subsequent appointment grants and revocations record the affected person, league, role, time, and the acting account. Direct database changes record the database principal. The migration cannot reconstruct who granted a pre-existing appointment.

## Existing-data migration

`database/migrations/071_multi_league_sessions.sql` is transactional. It:

1. Creates the catalogs and membership tables without changing existing IDs.
2. Gives each old league season a calendar session with its original label and dates, and maps it to C. It does not guess which historical combined season meant Fall/Winter.
3. Links accounts and registrations through normalized email, with a separate identity for each email-less historical registration. Existing ambiguous or duplicate identities must be reviewed; uniqueness errors roll back the transaction instead of silently merging people.
4. Creates memberships from registrations and season goalie rosters. Grandfathers existing staff roles into active C competitions only, never B/D. GM team assignments come from roster `is_gm`, because old `teams.gm_id` has mixed user/player meanings.
5. Adds cross-competition checks for game teams, player teams, and membership team assignments, and prevents reparenting existing teams, registrations, or memberships to another competition.
6. Makes team names/abbreviations unique per competition, allowing a club name to recur next session.
7. Records version 071. Rerunning DDL is safe; the backfill runs once and cannot restore revoked membership roles.

New account/registration inserts link their person and membership through compatibility triggers. Do not change an existing person's identity by bulk matching a new email; a future account merge needs an explicit, audited workflow.

No production database has been changed. Before a production rollout, use a current backup in an isolated restore, review mapping counts and ambiguous identities, run the migration and regression checks, review staff grants, and take a restore point. Reversing the migration after new multi-league writes requires restoring that backup; dropping the new tables would discard membership history.

## Local fictional fixture and accounts

The current isolated demo runs at **http://127.0.0.1:5177**. Its database container is `obhl-multileague-postgres` on loopback port 55432; services use 18000–18003. The existing local stack remains separate.

All fixture accounts use the local-only password **`LocalHockey!26`**. Their fixture email addresses use the reserved `example.test` domain.

| Username | Test scenario |
| --- | --- |
| `demo.c` | Winter C player. Use Browse all leagues to view D. |
| `demo.d` | Winter D player; D is the first-login default. |
| `demo.multi` | Winter C player; Winter D player, goalie and referee. |
| `demo.rotate` | Summer C player, Winter D player; one stable person across sessions. |
| `demo.coordinator` | Winter C scorekeeper coordinator and player; Winter D player only. |
| `demo.scorekeeper` | D scorekeeper with one published game. Use Score another game to cover another D game. |
| `demo.commissioner` | D commissioner who can score D games and approve D volunteers under Assignments. |
| `demo.admin` | Global administrator; can edit session/league memberships. |

The seed adds four C and four D clubs with 12 fictional roster players each, plus the test-account registrations; 12 games in each current competition (six completed, six upcoming); and a historical summer team for the rotating player. Existing demo records remain intact. No preseason is included. No individual leaderboard is added.

Run `scripts/local/seed-multi-league.sh` after applying the numbered migrations through 078. It accepts only a Unix Docker endpoint and the specifically labeled local fixture container. It has a transaction guard and an installation marker: rerunning does not duplicate data, reset passwords, or undo membership edits. Do not include this SQL in migration/deployment jobs.

### Local checks

- Apply the migration to a restored local database; verify existing IDs and historical data.
- `psql -v ON_ERROR_STOP=1 -f database/tests/multi_league.sql` against the isolated fixture. All test changes roll back.
- `python3 scripts/local/check-gm-access.py` finalizes a draft and checks that the new GM gains access and the former GM loses it. It creates a season, so run it last, once per database.
- `python3 scripts/local/check-multi-league.py` tests six logins, membership arrays, C/D dashboards/teams/schedules, and server-side coordinator/staff isolation.
- Frontend: `npm test`, `npm run lint`, `npm run build`.
- Backend services: `./gradlew test bootJar`. The API gateway deployment `.dockerignore` excludes tests, so a Docker build reporting `test NO-SOURCE` is not a test run. Copy or mount test sources into the test runner explicitly.

### Original fixture checks (before the review changes)

185 backend tests (gateway 121, league 11, game 49, stats 4) and 19 frontend tests passed. Frontend lint passed with the existing 14 warnings; the production frontend build passed. PostgreSQL checks rejected cross-league associations, duplicate memberships and case-variant account takeover. HTTP checks covered the six accounts, scoped dashboards/rosters/schedules, forbidden cross-league access, and immediate role revocation/restoration using an existing token.

A second restored database verified that all original columns stayed unchanged for 3 seasons, 6 teams, 188 registrations, 7 games, 174 player-stat records, 8 goalie-stat records, 1 recap, 4 accounts and 5 account-role records. Reapplying the migration preserved a deliberately revoked role. Browser checks covered the D default, C/D switching, D-only staff controls, D schedule and roster, and summer history. Switching between C and D preserves the dashboard filters and refreshes the available staff actions. The announcement feed keeps the shared OBHL notice and switches the league-specific post. [Watch the 15-second demo](../docs/demos/multi-league-filters.mp4)

### Rollout and outstanding work

Rehearse the upgrade on a recent C database restore. The operator must confirm the intended teams for historical records that cross competition boundaries. Logins and contact addresses stay outside the reconciliation report. [Upgrade and verification steps](../docs/multi-league-rollout.md)

Before importing Fall registrations, reconcile customer identities and team mappings, confirm D2 staffing and pay rates, and verify the dry run against league totals. Public volunteer requests require approval from the commissioner of the requested league or a global admin. Approval creates a standing appointment. A pending request grants no scoring or shift access. The import grants a roster role for the specific session. Ongoing staff appointments require a separate source.

## Next steps for standardized ingestion

Migration 074 adds the D2 catalog entry. The first registration batch follows the [Fall 2026 import plan](fall-2026-registration-import.md) after the multi-league PR merges.

Use an explicit target session and league, with a dry-run report before writing anything. Normalize source rows, resolve a stable person, then upsert membership, role, registration, team assignment and optional account invitation in that order. Match by stable external IDs when available; report ambiguous emails/names for review. Never infer a referee/goalie role in another league, never reset a known account password, and never deactivate another league during a roster import. Use a source-file digest plus row key for idempotency, one transaction per approved import, and retain an audit report with created/updated/skipped/rejected counts. No ingestion pipeline is introduced in this stage.
