# Fall 2026 registration import

After the multi-league PR merges, use the six private Fall 2026 exports to provision one profile per person and assign each registration to the right league within Fall. The existing C League upgrade uses migrations 071 and 072. Migration 074 adds D2 to the catalog. Migrations 075 and 076 establish standing league appointments, stable contact updates, league content and saved preferences. Importing real people is a separate operation from applying these migrations.

## Reconciliation baseline

| Fall league | General report | Goalie report | Distinct customer memberships |
| --- | ---: | ---: | ---: |
| B | 32 | 6 | 38 |
| D | 158 | 10 | 165 |
| D2 | 15 | 1 | 16 |
| Total | 205 | 17 | 219 |

The 222 rows contain 217 customer IDs. Two people registered in both D and D2. Three people appear in both D reports. All six files have a customer ID and email on every row. Within this batch each normalized email corresponds to one customer ID. Once all rows are resolved, expect 219 PLAYER assignments and 17 additional GOALIE assignments across those memberships. A local restore is needed to determine how many of the 217 identities already exist in OBHL.

## Import sequence

1. **Select the target.** Resolve Fall 2026 to an approved calendar session and dates. If an existing C session covers that exact period, reuse it. Preserve combined historical C sessions until their dates and meaning are confirmed. Reuse or create one competition per target league in that session. Read the league and track from an explicit file manifest. The D2 goalie export has the general report's columns. Its track comes from the manifest.
2. **Resolve each person and account.** Retain the registration system and customer ID as a unique external key linked to `people.id`. On first import, compare normalized email and identity details against the restored people, profiles and accounts. Hold ambiguous or conflicting links for review. Reuse an existing account, including a C member's login. For a new account, assign the ordinary USER role and a unique, unguessable initial credential and use the site's individual password-setup/reset flow for activation. Suppress outgoing mail during rehearsal.
3. **Generate or link one player profile.** Associate `player_profiles` with the resolved person and account. Carry across supplied name and contact fields to the owning person/account records. Preserve existing profile edits, photos, credentials and contact preferences. A change of league or a future export with a different email must still resolve through the customer-to-person mapping.
4. **Assign Fall memberships and roles.** Key `league_memberships` and `players` by person and competition. Each registrant receives PLAYER. A goalie report also grants GOALIE for its own competition. For a dual-track D registrant, keep the skater's recorded position and the additional goalie role on one membership. Track eligibility for goalie scheduling separately in `season_goalies` once full-time/sub status is confirmed. Additional staff, GM, coordinator or admin assignments require a separate authoritative source. Preserve other leagues, sessions, roles and team assignments.
5. **Resolve registration attributes and teams.** Map Forward/Defense to F/D and goalie-only registrations to G. Preserve buddy requests as free text. Confirm how self-reported Level 1–6 corresponds to the site's rating scale. Ten D general rows are missing position, rating and agreement together. Queue these for review before finalizing their player records. Treat blank or `SIT_DEFAULT` newcomer answers as unknown. Keep registration timestamps separate from session dates. Map external Team ID and Roster Name within the competition. The D general report includes two draft-pool entries and all 15 D2 general entries share a draft pool. Keep pool members unassigned until actual teams are known.
6. **Rehearse, reconcile, then load.** Start with a dry run on a current isolated database restore. Report source rows, matched/new people and profiles, memberships, roles, team mappings and held rows by league. Account for every row, including overlaps. Apply the reviewed batch in a transaction, compare C history and existing account grants with the pre-import baseline, then rerun the same files and a reordered copy. Both reruns should leave IDs, grants and counts unchanged. Test a D/D2 profile, a dual-track D profile, an existing C account if matched, and league-specific schedules and announcements. Take a verified restore point before applying the reconciled batch to the site.

Keep exports, contact details and row-level exception reports outside the repository. Record batch digest, source row references and approved mappings privately so a corrected export can update the same person and competition. The site and PR can report aggregate results.
