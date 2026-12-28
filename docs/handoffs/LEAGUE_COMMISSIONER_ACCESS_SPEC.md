# League Commissioner Access: Spec

**Status:** decided 2026-12-06. Built so far (2026-12-27, with the draft setup wizard):
- **Draft Tool: commissioner only.** This replaces the "C+S" row in section 3. A site admin who is not that league's commissioner cannot run its draft. The rule is `DraftAccessService`, on every `/api/league/draft` and import route.
- **Draft saves are keyed by season id** (migration 083).
- **Gap 1, for the draft only:** a commissioner gets the Admin link and the Draft Tool whichever season is selected, and can add their league's first season there. Their other tools still follow the selected season.
- **Gap 2:** the menu and the page share one rule, `canOpenAdminTool`.
**Builds on:** the multi-league model from PR #83: `league_definitions`, `league_roles`, `competition_roles` and `obhl_roles_for()`.

## Goal

Each league (B, C, D, D2) has its own commissioner. In their own league, a commissioner can:
- create and run seasons;
- set up the schedule;
- run the draft;
- staff and pay games;
- post announcements.

They cannot see or change another league. One **super admin** keeps access to everything in every league, plus the site-wide settings.

## 1. How the system knows who commissions which league

No per-league role names such as `D_LEAGUE_COMMISSIONER` are needed. #83 already stores the league next to the role:

```
league_roles(person_id, league_definition_id, role_code)
  e.g. (Pat, D, 'LEAGUE_ADMIN')  ->  Pat is the D commissioner
```

- A person who runs two leagues has two rows.
- Adding a league needs no new role names or code. Per-league names would repeat what the `league_definition_id` column already records.
- The super admin is the global `ADMIN` role in `user_roles`. `obhl_roles_for()` always includes it, whatever league is involved.

### Appointing a commissioner today (works since #83)

The super admin opens Users & Roles, edits the user, ticks **League admin (commissioner)** next to the league under **League roles**, and saves. The league list there comes from the league catalog, not from seasons, so B, D and D2 can be picked before they have a season. Users are global: one login spans every league. B, D and D2 have no appointments until someone makes them.

Until gap 1 (§4) is fixed, the appointment does nothing while the league has no season. The super admin creates the league's first season. From then on, the commissioner gets the already-scoped tools for that league. In management mode the picker also lists other leagues, and choosing one of those drops their commissioner rights (gap 3).

### How a request gets checked (api-gateway)

1. The JWT only carries the username. League roles are **not** in the token, and they are looked up again on every request.
2. `LeagueScopeResolver` works out which season the request affects. It looks at:
   - ids in the URL: `/games/{id}`, `/teams/{id}`, `/players/{id}`, `/seasons/{id}`, shift and assignment ids;
   - a `seasonId` query parameter on the listed collection routes;
   - for the listed write routes, `seasonId`, `gameId`, `teamId`, `playerId`, `homeTeamId` or `awayTeamId` in the JSON body.
3. `JwtAuthenticationFilter` calls `obhl_roles_for(username, thatSeason)`. That returns `USER`, the global `ADMIN` if held, and the person's `competition_roles` for that season. The view adds `league_roles` rows **only for the season's own league**.
4. So `ROLE_LEAGUE_ADMIN` is granted only when the request touches a season in a league the person commissions. Some examples:
   - The D commissioner editing a D game gets `LEAGUE_ADMIN`.
   - The same person editing a C game does not, and is refused.
   - A request with **no** season it can resolve grants no league roles at all.
   - A request that mixes seasons from two leagues is refused with 400.
5. Some league-level records have no season: rules, polls and staff sign-up. For these, controllers call `MembershipService.managesLeague(username, leagueId)` directly. It checks for a `LEAGUE_ADMIN` row for exactly that league.

The model **fails closed**. Today every tool that is still super-admin-only is refused to commissioners, because it is either hard-coded to `ADMIN` or not scope-resolved. **The real risk is how each tool gets opened up.** Most of the tools below create something that has no season yet, such as a season, an announcement or a calendar session, or they go through the unscoped `/api/league/**` proxy (the draft). Each one needs its own league check written when it is opened.

### Rule for every endpoint opened to commissioners

Each one must pass **one** of these checks. Each must also have a test showing that a commissioner of another league gets **403**.

- **Season-scoped.** The resolver maps the route to a season, either from the path, a `seasonId` parameter or body fields, and the endpoint requires `hasAnyRole('ADMIN','LEAGUE_ADMIN')`. Add any new path to the resolver lists, and to `ScopedControllerRoutesTest`.
- **League-scoped.** `hasRole('ADMIN') or @membershipService.managesLeague(authentication.name, <leagueId>)`.
  - **Create:** the league id comes from the request.
  - **Edit or delete:** it comes from the **stored record**, never the request body. Otherwise a commissioner could move a record from another league into their own.
  - **Move:** a commissioner may not change a record's league. Only the super admin can.

## 2. Decisions (2026-12-06)

| # | Question | Decision |
|---|---|---|
| 1 | Can a commissioner create logins? | **Yes**, for new members joining their league. They **cannot** reset passwords, edit or deactivate accounts. Members use forgot-password. One login spans every league, so account control stays with the super admin. Otherwise a commissioner could reset the super admin's password. |
| 2 | Who runs the Classic tournament? | It is **C only**, so the **C commissioner** runs it, as does the super admin. |
| 3 | Highlights | **Site-wide, super admin only** for now. *This is the default; it was not discussed, so revisit it if needed.* |
| 4 | Calendar sessions (the shared "Winter 2026-27" label) | Commissioners can **create** one when none fits. Only the super admin can **edit or delete** them. |
| 5 | League B staffing | B **schedules and pays goalies and scorekeepers**. There are still no B refs. The B commissioner sees goalie and scorekeeper staffing in Assignments, the Coordinator Console and Staff Pay, but no ref slots, ref coordinator or ref pay. |

## 3. Tool-by-tool access

Legend:
- **C+S**: the commissioner (own league only) and the super admin.
- **S**: super admin only.

### Already commissioner-scoped in #83 (no backend work)

| Tool | Access | Notes |
|---|---|---|
| Live Score Entry | C+S | Any scorekeeper in the league can also score. |
| Game Management (box-score editor) | C+S | |
| Assignments | C+S | Includes approving volunteer sign-ups. |
| Schedule (CSV upload, create and edit games) | C+S | |
| Teams | C+S | Create, rename, delete. |
| Rules Editor | C+S | Uses `managesLeague`. |
| Coordinator Console | C+S, plus coordinators | |
| Member polls | C+S | Uses `managesLeague`. |

### Opened to commissioners (backend work needed)

| Tool | Access | Scope check | Work |
|---|---|---|---|
| Overview, Standings | C+S | Read only | Show them in the commissioner menu. Check that the data calls are season-scoped. |
| Seasons | C+S, own league only | **Create:** `managesLeague(body.leagueDefinitionId)`. **Edit, activate, complete:** the stored season's league. | Season writes are `ADMIN` only in `SecurityConfig` today. A new season has no id yet, so it cannot be season-scoped; it has to be league-scoped. A commissioner cannot change a season's league. Activating already retires only seasons in the same league. |
| Players (registrations) | C+S | Season-scoped through `/players/{id}` and `seasonId`. | Player writes are `ADMIN` only. Bulk registration import needs the target `seasonId` in the request. |
| Draft Tool | C+S | Season-scoped | All of `/api/league/**` is `ADMIN` only and unscoped. Put the draft routes on a path or parameter the resolver can map to a season. Draft saves are matched to seasons **by name**; seasons in different leagues can share a name, so switch the key to season id **before** opening the tool. |
| Tournament Setup, Draft, Schedule | C+S, **C commissioner only** | Season-scoped through the tournament season, which belongs to C. | Tournament writes are `ADMIN` only. Once scoped, only the C commissioner qualifies, because the tournament season belongs to C. |
| Announcements | C+S for their own league. **S** for posts to all leagues (`league_definition_id` NULL). | **Create:** `managesLeague(body.leagueDefinitionId)`, which must not be null. **Edit and delete:** the stored announcement's league. | Writes are `ADMIN` only. |
| Season recap | C+S | Season-scoped | `ADMIN` only today. |
| Goalie import and season goalie roster sync | C+S | Season-scoped | `ADMIN` only today. |
| Staff Pay: season report, finalize, send confirmations, resend, admin-confirm, report download and send | C+S | **Season-scoped.** Add `/admin/staff-pay/{seasonId}` to the resolver, and resolve `/lines/{lineId}` to its season. | The whole controller is `ADMIN` only today. |
| Staff Pay: rates, finance email | **S** | | Rates are shared across leagues. |
| Users & Roles: league staff and coordinator appointments | C+S | `managesLeague(path leagueId)` | A commissioner **cannot** add or remove `LEAGUE_ADMIN` for anyone, including themselves. In B, refs and ref coordinators are already rejected. |
| Users & Roles: season memberships (PLAYER, GM, team links) | C+S | Season-scoped | |
| Users & Roles: create a login | C+S | The new account must be attached to the commissioner's league **in the same request**, as a season membership or a league appointment. | The commissioner cannot set any global role (`ADMIN`, `GM`). Keep the case-insensitive duplicate email and username check. An existing email is rejected, never "taken over". |
| Calendar sessions: create | C+S | Any commissioner | `POST` to the session catalog is `ADMIN` only today. |
| Coordinator Console: B goalie and scorekeeper workflow | C+S | Season-scoped | Confirm that B is excluded only from ref paths, not from goalie or scorekeeper paths. |

### Super admin only

- Holiday Themes, because they change the look of the whole site.
- Highlights, per decision 3.
- The league catalog, and appointing or removing commissioners.
- Announcements to all leagues.
- Staff pay rates and the finance email.
- Account-level user admin: password reset, edit, deactivate, delete, and global roles.
- Player profile and photo edits. One profile spans leagues.
- Calendar sessions: edit or delete.

## 4. Gaps found while checking #83

1. **A commissioner of a league with no seasons cannot get in.** League roles are turned into permissions *per season*. `/me/memberships` and `competition_roles` list a commissioner's league only through its seasons, so the D commissioner has no `LEAGUE_ADMIN` anywhere until a D season exists. As a result:
   - they get no Admin link;
   - they cannot create D's first season.

   The fix is in two parts:
   - (a) Return the leagues a person commissions from `/me/memberships`, or a new `/me/leagues`, whether or not those leagues have seasons. Show the Admin link when that list is not empty.
   - (b) Make season create league-scoped, as in the Seasons row above.
2. **The admin menu is a hard-coded list.** `AdminLayout.jsx` filters the menu, and `AdminDashboard.jsx` repeats the same list to guard tabs. Replace both with one `access: 'commissioner' | 'super'` field on each `NAV` entry, read in both places.
3. **The admin league picker.** In management mode, a commissioner's `SeasonSelector` should list only the leagues they commission. Their league should stay selectable even when it has no seasons yet, so they can create the first one. The super admin keeps the full picker.
4. **Global-admin checks inside tabs.** Each opened tab may check `isAdmin` internally, which means the global admin. Review every opened tab and switch these checks to `isAdmin || commissions(selectedLeague)` where commissioners should have the action.
5. **Goalie pay is not in Staff Pay** for any league. The tool covers refs and scorekeepers only. Decision 5 says B pays goalies; if that pay should go through the tool, adding goalie pay lines is a **separate feature**. Decide whether C goalie pay belongs there too.

## 5. Suggested build order

1. **Foundation:**
   - list commissioned leagues independent of seasons (gap 1a);
   - per-tab `access` in the admin menu and tab guard (gap 2);
   - commissioner-scoped league picker (gap 3).
2. **Seasons:** league-scoped create, scoped edit and activate. This unblocks a new league's commissioner.
3. **Schedule setup:** already scoped, so just verify it end to end as a D commissioner.
4. **Draft:**
   - re-key draft saves by season id;
   - scope the `/api/league/**` draft routes;
   - open Players and registration import.
5. **Announcements, season recap, goalie import and roster sync.**
6. **Users & Roles split:** appointments, memberships, create-login.
7. **Staff Pay split.**
8. **Tournament tabs**, for the C commissioner only.

**Every step:** add 403 tests for a D commissioner on C. Also add a commissioner-on-a-league-without-seasons case for steps 1–2.

## 6. Acceptance checks

These checks use a local fixture with two commissioners: one for C, one for D.

- **D commissioner on D:** can create the first D season. They can then run the schedule upload, draft, announcements and staff pay for it.
- **D commissioner on C:** gets 403 on every opened tool, including:
  - by sending C ids in the body;
  - by editing a C record while claiming D in the body;
  - by mixing a C id and a D id in one request.
- **D commissioner and global settings:** cannot appoint a commissioner, change pay rates, post to all leagues, reset a password, or edit Holiday Themes or Highlights.
- **C commissioner:** can run the Classic tournament tabs. The D commissioner cannot.
- **B commissioner:** sees goalie and scorekeeper staffing and pay, with no ref slots.
- **Super admin:** can still do everything in every league.
