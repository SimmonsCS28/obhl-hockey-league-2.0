# Multi-league rollout

Merge PR #83 immediately before the agreed maintenance window. It supersedes the service hardening in PR #38. Leave the #38 revert in place. Re-landing #38 separately would duplicate changes to the shared service key, private backend ports, gateway ingress and write authorization. The Compose change makes the deployment workflow stop for manual rollout. Arrange an operator and a restore point before merge.

Use an isolated restore of the current C database before deploying the multi-league services. The stable identity, role tables and competition boundaries are illustrated in the [architecture README](../arch/README.md).

1. Record the deployed schema version and take a restorable backup. Disable outgoing mail on the restore. Run the read-only preflight before migration 071.

   ```sh
   psql "$RESTORED_DB" -X -v ON_ERROR_STOP=1 -f database/scripts/preflight_multi_league.sql
   ```

2. For each cross-season registration, verify its competition and intended team against the original roster. For a tournament game, identify both tournament team records from its bracket. Create missing tournament teams with the league operator before relinking. Review the associated game events, roster and historical stats. Apply one verified mapping at a time on the restore. Substitute IDs from that restore.

   ```sh
   psql "$RESTORED_DB" -X -v kind=player -v record_id="$PLAYER" -v old_team_id="$OLD_TEAM" -v new_team_id="$TEAM" -f database/scripts/repair_legacy_team_link.sql
   psql "$RESTORED_DB" -X -v kind=game -v record_id="$GAME" -v old_team_id="$OLD_TEAM" -v new_team_id="$TEAM" -f database/scripts/repair_legacy_team_link.sql
   ```

3. Resolve duplicate normalized contacts with the registrar using stable account and registration IDs. Preserve dependent statistics before consolidating any records. Rerun the preflight and investigate orphan season IDs or unexpected active competitions. Document approved old and new IDs. Check flagged legacy GM IDs against the roster before changing an appointment. A routine team rename preserves an unchanged historical GM value. On an installation already running multiple leagues, resolve duplicate season names within a league before 078. A league appointment can be carried over while C is between sessions.
4. Apply pending numbered migrations in order through 078 before restarting any service. League-service validates the schema on startup and stats-service reads the role function during requests. Set the same private `INTERNAL_SERVICE_KEY` on the gateway, game, stats and league services. Generate the value with `openssl rand -hex 32`. Update ingress so the public game and stats aliases pass through the gateway. Keep backend ports private.
5. On the local fictional fixture run both rollback-only SQL suites in `database/tests`, then `python3 scripts/local/check-multi-league.py` and `python3 scripts/local/check-game-scoring.py`. The scoring test publishes, unpublishes and clears a fictional assignment. Check that an unassigned D scorekeeper can finalize and reopen a D game, both teams’ standings return to their starting values, and the D commissioner can return the game to scheduled. The same scorekeeper must be denied access to score a C game. Verify a commissioner can edit their own league's rules and polls, and a tournament can draw scorekeepers from its host. Archive a competition that has retained team, registration or membership history. The database rejects deletion while those records reference it. Compare historical counts, sample standings, stable IDs and applicable staff grants with the backup.
6. Schedule a maintenance window, take a fresh restore point, rerun the preflight and apply only reconciled mappings and migrations. Rebuild services with the same configuration used in rehearsal. To roll back before reopening writes, restore the database backup and prior service versions together. An old gateway running against schema 076 or later can recreate the old notification preference uniqueness rule on `(user_id, role)` through Hibernate and break preferences across leagues. Any new writes after reopening require separate reconciliation.

Fall registration provisioning follows approval and merge. [Registration import plan](../arch/fall-2026-registration-import.md)
