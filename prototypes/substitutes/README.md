# Game attendance and substitute coverage

A local review app for one Herons–Otters game. Each team has its own attendance and skater coverage. Goalie coverage runs independently. The Java worker advances the goalie queue and tracks skater volunteers, approvals, and the projected game result. All demo accounts, records and mailboxes are synthetic.

[Watch the narrated walkthrough](evidence/review.mp4) · [Captions](evidence/review.srt) · [View the signed-in GM dashboard on main](evidence/site-reference.png). The reference is from a local build of `0a4117e` with synthetic accounts and the year-round theme. [Browser style measurements](evidence/site-style-check.json).

## Run

Use JDK 21 (as in the repository CI) and run from the repository root. The first build downloads Gradle dependencies.

```sh
bash backend/api-gateway/gradlew -p prototypes/substitutes run
```

Open [the local game](http://127.0.0.1:8765/). Switch demo accounts to exercise each role, or use separate browser profiles. Each session acts as one person. The account picker is a local review aid.

| Setting | Default | Purpose |
| --- | --- | --- |
| `OBHL_SUBS_PORT` | `8765` | Loopback listener |
| `OBHL_SUBS_DATA` | `build/demo-data` under the module when run through Gradle | Durable state and captured email. Use a new empty directory for a fresh game. Reuse it to test restart recovery. |
| `OBHL_SUBS_OFFER_SECONDS` | `120` | Goalie offer duration in this rehearsal |
| `OBHL_SUBS_GAME_SECONDS` | Tomorrow at 8:15 PM Central on first run | Seconds until puck drop when creating a demo game |

## Player view and GM view

Choose a rostered skater. The game shows two buttons, **Going** and **Out**. Either tap saves immediately. The GM sees the team grouped by Going, Out and No reply.

The demo starts with six confirmed home skaters and five away. Seven is the minimum for deciding whether to use a skater sub. The count includes confirmed roster skaters and accepted game-only skater assignments. Goalies, unanswered RSVPs, unanswered invitations and volunteers waiting on a GM decision contribute zero. A later RSVP can take the team above seven without canceling an existing assignment.

## A skater is needed

1. As either team's GM, open the skater request. The local worker sends availability invitations to **all eligible skaters at the missing player's exact rating and position**. In the example a C League defenseman is rated 6. Eligible 6s in B, C and D all receive the invitation. A 5 in C does not. The GM can find out who is available ahead of a shortage.
2. Switch to an invited skater and answer. A volunteer can use **Withdraw interest** in the same invitation until they are placed or the request closes. Withdrawal clears any GM signatures. Tapping **I’m interested** again starts a fresh review. The two game GMs review the named volunteer once the requesting team is below seven.
3. Each GM approves or denies that individual. Two approvals place the volunteer on the requesting team's game-specific lineup. The worker rechecks attendance and eligibility at the decision. With six going, two volunteers cannot both claim the seventh place.
4. A denial leaves the game outcome alone. The requesting team's GM may choose another volunteer, or explicitly elect to field a volunteer who lacks joint approval. The latter requires a second confirmation naming the player, forfeiting team and winning opponent. The server rechecks the count and eligibility before recording the appearance and the projected forfeit together.
5. Inspect the game outcome. OBHL's forfeit convention is **1–0 to the opponent**. The demo keeps a forfeit appearance distinct from a jointly approved sub. One side cannot record the opponent's forfeit.

## A goalie calls out

1. The assigned goalie reports being out, or the coordinator records the call. The worker opens the affected goalie slot.
2. The worker filters the opted-in goalie pool for known conflicts and ranks by rating fit before league. In this fixture D and B goalies rated 6 rank ahead of a C goalie rated 5. An eligible candidate gets one timed offer at a time.
3. As the offered goalie, open your local email and pass. The next goalie receives an offer automatically. Acceptance fills the goalie slot for this game. Unanswered offers expire even with every tab closed. When the list runs out the coordinator gets an escalation. A goalie never changes the seven-skater count.

On the coordinator’s game sheet, the assigned goalie reads **Open** during the search. The pool drops each goalie who passes or times out. Once a goalie accepts, their name appears in the assignment and the pool closes. The request history still shows earlier offers.

Reviewers can open simulated messages and download email samples. Message delivery, authorizations and decisions are scoped to fictional accounts. The worker uses rules and local storage, with no model or external email account.

## Screenshots and recordings

[Game-night walkthroughs and screenshots](evidence/README.md) cover the skater RSVP, GM dashboard, skater decisions, explicit forfeit and independent goalie requests.

## Verification

From the repository root with Python 3 and the JDK:

```sh
bash backend/api-gateway/gradlew -p prototypes/substitutes test installDist
python3 prototypes/substitutes/checks/acceptance.py \
  prototypes/substitutes/build/install/obhl-substitute-coordinator/bin/obhl-substitute-coordinator
```

## Integration with the existing league app

| Area | Work before live use |
| --- | --- |
| Authentication | Replace the demo account selector with the existing gateway sign-in. Resolve both opponents from the game and require **two distinct current GM team assignments**. The generic team-management check also grants admins access. Use the GM-specific active membership query for these signatures. [MembershipService](../../backend/api-gateway/src/main/java/com/obhl/gateway/service/MembershipService.java) |
| Game and team attendance | Persist RSVP per game, team and person. Bring the single-tap control into the player's existing upcoming game and the GM roster summary. Load the applicable role, sub opt-in, position, recorded rating, restrictions and competing playing/staff assignments across leagues. Handle schedule changes and game cancellations. |
| Skater lineup and official result | Store game-only skaters for the specific team. Make them selectable for goals, assists and penalties on that game sheet while preserving their season roster. Route an explicit forfeit declaration to the scorekeeper and existing game finalization path. This path applies the 1–0 result, the appropriate points policy and skips player-stat aggregation for a forfeit. The local projection never posts a real result. [Score entry](../../frontend/src/components/LiveScoreEntry.jsx) · [GameService](../../backend/game-service/src/main/java/com/obhl/game/service/GameService.java) |
| Sick goalie | Create a single vacancy when the existing committed shift drop completes. Use the real goalie sub pool and game staff publishing path so schedules and dashboards agree. The weekly auto-proposer currently plans assignments for full-time goalies. [CoordinatorService](../../backend/api-gateway/src/main/java/com/obhl/gateway/service/CoordinatorService.java) · [GoalieProposerService](../../backend/api-gateway/src/main/java/com/obhl/gateway/service/GoalieProposerService.java) |
| Durability and email | Move the single-process snapshot to the existing PostgreSQL deployment. Lock the affected game's roster changes, protect assignments across overlapping games, and apply lineup, audit, forfeit election and outbox writes in one transaction. Add tested migrations and rollback for that integration. Process the outbox using the existing gateway mail provider, with safe retries, deduplication, actionable failure status and authenticated responses. [EmailService](../../backend/api-gateway/src/main/java/com/obhl/gateway/service/EmailService.java) |
| Operations | Review offer windows, rating comparability, eligibility, handling a correction to a confirmed forfeit and responsibility for exhausted queues with Cole. Use a scheduled task in the existing stack. No additional hosted AI service is required. |

The isolated prototype uses its own local state. Running it requires no league database migration.
