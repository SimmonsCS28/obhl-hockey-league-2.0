# OBHL on iPhone and Android

Build one React Native phone app with Expo alongside the existing website. The first member release should answer three questions in one glance. When do I play, where do I go, and has anything changed?

The [runnable starter](../mobile/README.md) is based on the multi-league branch at `03965c3`. It implements public Home and Games with demo or gateway data. The remaining sections describe proposed work. Saturday’s C migration and registration import can proceed independently. The starter requires zero schema changes.

## What a member sees

Use four bottom tabs once membership and standings ship. Open game details from any tab. Preserve the previous screen and its filters on Back. Keep League and Session in that order, local to the screen. Open each selector as a phone-sized list. Avoid a second navigation bar across the top.

| Tab | First screen | Next action |
| --- | --- | --- |
| Home | Signed in, lead with the next personal game across the member’s leagues, labeled with league, opponent, rink and Central time. Guests see the selected league’s next game. Show live games, the latest team result and the selected league’s news. | Open a game or read a notice. Clearly label a personal game from another league. |
| Games | Schedule and scores for the selected league and session, grouped by night. | Open preview, live score or recap. Add to calendar or get directions when venue details are available. |
| Standings | Team records and points, using the website’s ranking and tie rules. | Tap a team for roster and schedule. |
| My Week | One timeline of my games, results and staff commitments in the session. Default to **All my leagues** and allow a single league. Guests get sign-in here. | Confirm a shift, mark availability or open a game. Account preferences live behind the profile button. |

Example. A C skater also keeps goal in D. Their Saturday D game comes first on Home even when C is their preferred news feed. My Week shows both games with league labels. Opening the D game uses its own ID. Returning to Home preserves the C feed. If the player rotates to D only next session, the new membership drives the default.

Keep the existing dark palette, red OBHL wordmark and mint labels. Put scores and rink times in large text. Use a visible Live or Final label, support large system text, and test one-handed navigation and screen readers. Keep registration imports, draft administration, account management and bulk schedule edits on the website for the first release.

## System boundary

```mermaid
flowchart LR
  subgraph Clients
    Phone["Expo / React Native<br/>iPhone and Android"]
    Web["React / Vite website"]
  end
  Shared["Shared league, time and ranking rules"] --> Phone
  Shared --> Web
  Phone -->|HTTPS /api/v1| Gateway["Spring API gateway"]
  Web --> Gateway
  Gateway --> League["League service"]
  Gateway --> Games["Game service"]
  Gateway --> Stats["Stats service"]
  Gateway --> DB[(OBHL PostgreSQL)]
  League --> DB
  Games --> DB
  Stats --> DB
  DB -. future notification events .-> Worker["Delivery worker"]
  Worker -.-> Push["Expo Push / APNs / FCM"]
  Push -.-> Phone
```

The existing gateway owns identity, permissions and writes. Both clients use the [same people, appointments, competitions and games](README.md#data-model-erd). One league of a few hundred additional players fits the existing services. Start with explicit calls per selected competition. Measure My Week on a slow connection before adding an aggregate endpoint.

- **Today** [mobile/hockey.mjs](../mobile/hockey.mjs) takes an explicit competition or league ID. Metro reads the existing pure [league selection](../frontend/src/utils/leagueSelection.js) and [Central time](../frontend/src/utils/gameTime.js) utilities. Phone controls use React Native primitives. Browser routing, CSS, window events and localStorage stay in the web client.
- **As screens grow** split features into games, membership and staffing. Introduce typed response models at the gateway boundary, Expo Router for tabs and game links, and a query cache for refresh and invalidation. Move shared pure functions and their tests into a small common package when both builds need it. Update the web Docker build context in that same change if it needs files outside frontend.
- **Compatibility** keep v1 responses additive while older store builds are installed. Test the previous released client against gateway changes. Keep a server-controlled way to turn off mobile scoring during an incident while public reads continue.

## Existing contracts

All paths below are relative to `/api/v1`. A calendar `sessionId` groups competitions. The API calls a competition ID `seasonId`. A `leagueDefinitionId` identifies a league across years. Never derive any of these from a display name.

| Need | Gateway calls | Phone behavior |
| --- | --- | --- |
| Filters | GET `/session-catalog`, `/seasons?type=ALL` | Exclude tournaments from regular league choices. Preserve the same session when switching if it exists. Empty B or D2 has no games and still has news. |
| Game list and details | GET `/games?seasonId=…`, `/teams?seasonId=…`, `/games/{id}` | Resolve team names by ID. Display times in America/Chicago, including during DST changes. Use the same teams response for standings. |
| Announcements | GET `/announcements?activeOnly=true&leagueDefinitionId=…` | One feed of OBHL-wide and selected-league posts. The starter renders plain text. Add tappable links and accessible formatting before beta. |
| Account | POST `/auth/login`, `/auth/change-password`, `/auth/logout`. GET `/auth/profile` | Support the existing first-login password and security-question flow for imported accounts. Store the completed session in [SecureStore](https://docs.expo.dev/versions/latest/sdk/securestore/). Reauthenticate on expiry. |
| My leagues | GET `/me/memberships`. GET or PUT `/me/league-preference` | Honor an eligible saved selection and preference. Otherwise use active memberships and B → C → D → D2 priority in the active session. Members can browse all. Guests and unassigned accounts see the full catalog. |
| My Week | GET `/user/dashboard?seasonId=…` per relevant competition | Combine results using the [profile game rules](../frontend/src/utils/profileGames.js). Include staffing independently of a player registration. Show partial results if one league fails. |
| Staff | GET and PUT `/goalie/availability`, existing shift and coordinator APIs | Send the competition in the query for reads and in the availability body for writes. Pending volunteers get privileges after commissioner approval. |
| Game operations | GET `/games/{id}/scoring-access` and existing game commands | Check current eligibility when opening a game. The gateway evaluates every write. Reload access on resume or denial. |

Keep public browsing, My Week filters and staff context separate. Cache by environment, account, resource and relevant competition or league ID. Cancel outdated requests when selection changes. Refresh memberships on foreground and after changes. A valid account denied one operation stays signed in. Clear private state on logout or account switch.

## Delivery order

### 1. Public phone preview — started

Try the [demo](../mobile/README.md). Finish game detail, team standings, venue directions and links from announcements. Add automatic refresh while a live game is visible, pause in the background, and show the last successful update. Test empty leagues, rapid C/D switching, historical scores and oversized text on both platforms.

### 2. Member beta — recommended next PR

Build sign-in, required password change, profile, preferred league and My Week. Make this the first TestFlight and Play internal build. Verify one C-only account, one D-only account, a C/D member, a staff-only user and a member changing leagues between sessions. A person should find their next game immediately after login. Opening a D recap must preserve the previously selected C schedule.

Cache just the last successful schedule for poor rink reception. Label stale times and refresh on reconnect. Keep writes online. For a timed-out mutation, fetch current server state before retrying. Show whether the change was confirmed.

### 3. Game changes and reminders

Start with a changed puck drop, a cancellation and an assignment needing confirmation. Ask for notification permission when the member opts into a reminder. Link to the exact game, recheck current access on open and show the latest server state. Offer per-league preferences, quiet hours and a single OBHL-wide notice even for multi-league users.

This is the first proposed database extension. Store installations by account and device with push token, platform, opt-ins, last seen and disabled time. Detach the installation on sign-out or account change. Record an event with the game change in the same transaction. A small worker resolves current recipients, deduplicates by event and installation, retries transient failures and retires invalid tokens from delivery receipts. Keep private details off the lock screen. Test on physical phones using [development builds](https://docs.expo.dev/develop/development-builds/introduction/) and [Expo notifications](https://docs.expo.dev/push-notifications/overview/).

### 4. Staff tools and live scoring

Ship goalie availability and shift responses first. Referees can view games. A scorekeeper can cover any game in their league session, including an unpublished fill-in. Host league commissioners and global admins can also score. Tournament staffing inherits the host pool. Keep returning a live game to scheduled admin-only. Reopening a final is available to eligible scorekeepers.

Pilot scoring with two devices at one rink. Handle concurrent changes, double taps and lost responses before enabling general use. Add server-side version checks and idempotent event submission where needed. Verify finalize and reopen reconcile both teams’ standings exactly once. Keep the web scorer available during the pilot.

## Build and release

1. Add a mobile job to the existing required CI group when integrating this branch. Use Node 24, a clean install, phone tests and both bundle exports. Exercise the web helper tests as well. Keep signing credentials out of PR jobs.
2. Run a device smoke test on an iPhone and a small Android phone. Cover cold launch, background/resume, airplane mode, notification links, account changes, large text, VoiceOver and TalkBack. Record OS and build numbers with failures.
3. Use league-owned Apple and Google developer accounts. Agree on permanent app identifiers, signing owners, staging and production gateway URLs. Create separate preview and production profiles with [EAS Build](https://docs.expo.dev/build/introduction/). Require an explicit HTTPS gateway for distribution and fail release builds if demo mode is selected.
4. Before public distribution, prepare store screenshots, support and privacy links, data disclosures, reviewer access and account deletion handling. Test an upgrade over the previous version. Release in stages and monitor crashes, failed sign-ins and game refresh errors.

A JavaScript bundle check verifies packaging. Signed installation, device behavior and store distribution each need their own verification.
