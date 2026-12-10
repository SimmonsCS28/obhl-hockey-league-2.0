# OBHL phone app

The [member beta](../mobile/README.md) uses one Expo and React Native app for iPhone and Android. It builds on the [multi-league model](README.md#data-model-erd) from PR #83. The existing gateway and schema support this release.

## Monorepo boundaries

Keep the phone app in `mobile/`, beside `frontend/`, `backend/` and `database/`. It owns a package file, lockfile, source directory and tests. The website keeps its current build. Metro reads the league logo and the website’s pure [league selection](../frontend/src/utils/leagueSelection.js), [Central time](../frontend/src/utils/gameTime.js) and [standings](../frontend/src/utils/standings.js) helpers directly. A separate workspace manager or shared UI package would add another build step for two clients.

The gateway owns membership, permissions and writes. The phone uses ordinary member credentials. League registration, imports, drafting, bulk schedules and commissioner administration stay on the website.

## Routes and return behavior

A native stack sits above four persistent tabs. The tabs retain scroll position. Home, Games and Standings share a public selection. Sign-in opens My OBHL. Its personal filters carry into My Week and stay independent of public browsing. Opening a detail pushes an ID onto the stack. A cold game link starts with Home underneath so Back has a destination.

```mermaid
flowchart LR
    H["Home · next game and news"] --> G
    S["Games · schedule and results"] --> G
    M["My Week · teams and shifts"] --> G
    R["Standings"] --> T["Team schedule"]
    T --> G["Game by ID"]
    G --> T
    L["Shared game link"] --> G
    G --> P["Practice with team rosters"]
    G --> D["Rink directions"]
    G --> X["Share time, teams, venue and link"]
```

| Destination | Route | Behavior |
| --- | --- | --- |
| Home | `/` | Browse the league overview, games, results and OBHL plus selected-league news. |
| My OBHL | `/me` | Show the member’s next game, simultaneous commitments, team ranks, latest result and notices across their selected memberships. Show each OBHL-wide notice once. |
| Games | `/games` | Browse League → Session, live games, upcoming games, results and schedule changes. Empty leagues retain their announcement audience. |
| Standings | `/standings` | Use the website’s team ranking. Tap a team to see its schedule. |
| My Week | `/week` | Combine team games and staff work. Default to all assigned leagues in the session. A person working and playing one game gets one card. |
| Team | `/team/:seasonId/:id` | Resolve the team inside its competition independently of the current feed. |
| Game | `/game/:id` | Use the same screen from any tab or shared link. Preview, live and recap suffixes also resolve here. |
| Practice | `/practice`, `/practice/:scenario` | Three fictional scorekeeping exercises in demo mode. |
| Game practice | `/game/:id/practice` | Start a separate practice sheet using the game’s two team rosters. |
| Account | `/account` | Sign in, finish required password setup, view memberships, save a preferred league or sign out. Admins get a link to the website’s admin tools. |

Installed builds use the `obhl://` scheme. A share includes readable game details so teammates can see the time and rink even without the app. Public HTTPS links that automatically open an installed app require future Apple and Android domain association.

## Game night

Game cards and shared messages keep the ice sheet when available. Directions always use [Sun Prairie Ice Arena](https://sunprairieice.com/about-us/facility/map-directions/) at 838 Grove Street, Sun Prairie, WI 53590. Native iPhone opens Apple Maps. Android and the browser use Google Maps.

The public demo offers a member and an assigned scorekeeper. All three exercises use fictional Owls and Comets rosters. With the gateway connected, eligible scorekeepers and commissioners can practice from a game in their competition. Global admins can practice across competitions. The assignment determines which shifts appear on My OBHL. A fill-in can open another eligible game through Games.

Practice reads each side’s active season roster from `/players?teamId=…&seasonId=…`. It uses the website’s team colors and period rules. Penalty lengths follow league game rule 14b. A minor starts at 3 minutes on the running clock, and at 2 in overtime or the last 3 minutes of a close third period. Plays reference player IDs so teammates with the same number remain distinct. The roster is a season list and may differ from game-night attendance or substitutes. A connected practice starts at 0–0 and stores its own event history by gateway, user and game on the device. It never changes official scores, player stats or standings. Use **Start over** to clear a sheet. Official scoring will need game-specific eligibility, lineup reconciliation and server authorization on every write.

## Data and connectivity

- A calendar `sessionId` groups competitions. API `seasonId` selects one competition. `leagueDefinitionId` selects the announcement audience across years. The directory comes from `/session-catalog` and `/seasons?type=ALL`. Tournaments stay outside regular public filters.
- Account defaults come from `/me/memberships` and `/me/league-preference`. The phone opens on the same league as the website. A saved preference comes first, then the league of an active membership, then C. Browsing another league changes public filters only.
- My Week combines competition games and teams with membership team IDs, published game roles and `/shifts/my-assignments`. A player missing a team link can fall back to `/user/dashboard`. The app labels partial results. At current league size, direct calls keep the backend simple. Measure request volume for long-serving staff with many historical memberships before adding an aggregate endpoint.
- `/me/memberships` decides whether a saved login is still good. `/auth/profile` answers 400 for an expired token, so the app asks for a new sign-in only when the membership read returns 401.
- Global admin comes from the `roles` in the sign-in token. `/auth/profile` carries no account-wide role. The app reads it only to choose what to show, and the gateway still authorizes every request.
- Native sign-in uses [SecureStore](https://docs.expo.dev/versions/latest/sdk/securestore/) after any required password change. The browser preview uses tab storage. The last complete personal schedule and membership summary are cached by environment and account. Sign-out clears that snapshot. A failed refresh labels the saved schedule with its timestamp. Preferences require connectivity.
- Pull down to refresh. Returning to the foreground refreshes membership and league data. An already-live game refreshes every 30 seconds while its detail is visible. Verify late starts and changes from scheduled to live on real rink connections before wider release.

## One look on both phones

iPhone and Android run the same screens, colors and bundled Saira fonts. The colors come from the website. These settings cover the places where the two systems differ by default.

| Area | Setting |
| --- | --- |
| Text | One font file per weight. Extra Android font padding is off. |
| Screen titles | Centered, with the same slide transition. |
| Keyboard | Forms move above the keyboard on both. Android no longer resizes the window itself. |
| Refresh and pickers | The Android spinner uses the theme. Picker sheets cover the system bars. |
| Launch | An adaptive icon and a dark launch screen that stays until fonts and the saved login are ready. |

## Mobile UI review

The review followed [Apple’s tab bar guidance](https://developer.apple.com/design/human-interface-guidelines/tab-bars), [Apple accessibility guidance](https://developer.apple.com/design/human-interface-guidelines/accessibility) and [Android touch-target guidance](https://developer.android.com/develop/ui/compose/accessibility/api-defaults). The browser exercise used the app’s React Native Web views at 320, 360 and 390 pixels wide with fictional data.

| Finding | Change and evidence |
| --- | --- |
| The first personal game could hide a simultaneous assignment in another league. | A second, labeled shortcut opens the other game in one tap. Tested the C and D fixture and returned to C. |
| A schedule lost the reader’s position when leaving the list. | Persistent tabs and pushed details preserve context. Verified return to a scrolled schedule and a D-only My Week filter. |
| The original bottom labels clipped at phone height. Large text also squeezed the league and home/away labels. | Added safe-area space, taller tabs, flexible team labels and stacked filters at larger native font scales. Native large-text behavior still needs device verification. |
| A stale schedule could look current during a network failure. | Blocked gateway requests after a successful load and verified that My Week showed its saved timestamp. |
| A staff-only member needs a route to a game without a roster row. | Verified the scorekeeper fixture reaches the game from Home and My Week. |

## Before distributing a signed beta

1. Test a real imported account’s required password change on an isolated restore. Check sign-out, role removal, poor reception and resume on both operating systems.
2. Exercise iOS swipe-back, Android system Back, keyboard dismissal, safe areas, largest text sizes, VoiceOver, TalkBack, Maps and sharing on physical phones. Verify cold and warm links with the installed scheme. An Android 17 emulator run on December 9 covered system Back, the keyboard on sign-in and goal entry, 200% text, both navigation bars, Maps, sharing, cold and warm links, a lost connection and an expired login. TalkBack and physical phones are still open.
3. Use league-owned identifiers and signing accounts. The `beta` profile already requires an HTTPS gateway and rejects demo configuration. Do the same for store builds. Use [development builds](https://docs.expo.dev/develop/development-builds/introduction/) followed by TestFlight and Google Play internal testing.
4. Keep v1 responses compatible with the previous installed client. Verify an upgrade, prepare store privacy and account deletion information, and release in stages. CI runs tests and exports both JavaScript bundles. Signing and installation need separate checks.

## Later releases

**Reminders and changes.** Start with cancellations, changed puck drops and assignment reminders. Allow opt-in per league and quiet hours. Record device registrations and delivery events alongside game changes. Deduplicate per event and installation, retire invalid tokens and detach accounts on sign-out. Open the exact game and refresh its state. [Expo notifications](https://docs.expo.dev/push-notifications/overview/)

**Game-night staff.** Add goalie availability and shift responses first. Preserve commissioner approvals and tournament host eligibility. When scoring ships, check current game access through the gateway. League-session scorekeepers can fill in and reopen. Referees have viewing access. Resetting a live game requires the host commissioner or global admin. Rehearse concurrent edits, retries and standings reconciliation on two phones before general use.
