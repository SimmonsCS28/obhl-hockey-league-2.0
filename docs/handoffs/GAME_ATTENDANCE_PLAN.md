# Game attendance on the real site: plan

**Status:** proposed 2026-12-16. Cole accepted the four recommended answers on 2026-12-18. Step 1 was built on 2026-12-22, step 2 on 2026-12-26 and step 3 on 2026-12-27. Only the first league is still to be picked, at rollout.
**Builds on:** the demo merged in #131 (`prototypes/game-attendance`) and the identity model from #83.
**Issues:** #120 (attendance), #119 (tracking).

## What people get

- **Players** tap **Going** or **Out** for each upcoming game, on the dashboard they already use. They see how many skaters on their team are going.
- **GMs** see who is going, who is out and who has not answered, plus both teams' headcounts. They can answer for a player on their own team.
- **Reminders:** a player who has not answered gets one email the day before the game, from 10 AM Central.
- **Late Outs:** the GM gets an email when a player goes Out in the last three hours before the game.

## Decisions

Cole accepted all four on 2026-12-18.

1. **Can a player answer straight from the reminder email, without signing in?**
   Yes. The email opens a page with Going and Out for that one game, like the shift confirmation page. Without it, a player who has no account can only answer through their GM.
2. **If a game moves to a different night, do players answer again?**
   Yes. "Going" on Thursday says nothing about Sunday. A new start time on the same night keeps the answers.
3. **If a player goes Out late and then changes back to Going, does the GM get a second email?**
   Yes, but only if the GM was already emailed about the Out. Otherwise the GM looks for a sub they no longer need. The demo does not do this.
4. **Which league goes first?**
   One league for its first two game nights, then the others. The league is picked at rollout; steps 1 to 3 do not depend on it.

**To check before emails go live:** which Resend plan the league is on. [The free plan allows 100 emails a day](https://resend.com/docs/api-reference/rate-limit). Password resets and shift confirmations share that allowance, so one busy reminder day could block them.

## Already decided

- A GM can answer for a player who texts them. The latest answer wins, whoever gave it.
- The opposing GM sees your headcount but not names.
- Goalies are not on the GM's list. The Goalie Coordinator handles them.
- Answers close at the scheduled start. A tap after that says it was not saved and shows the answer that stands.
- The target is seven skaters, from the forfeit rule (League Rules, Game Rules 3).

## Choices this plan makes

- **Admins and league admins** can open any team's list in their league and answer for a player. The existing team check already allows them.
- **A GM is not emailed about a change they made.** If a team has two GMs, the other one is.
- **Tournaments are left out.** Many entrants have no account, and the tournament has its own pages.
- **Subs are a separate decision.** Cole wants players and GMs to discuss them first (2026-12-22). Attendance does not depend on the outcome, and nothing here finds, invites or counts a sub.

## How it fits the site

Everything goes in **api-gateway**, next to teams, accounts and email. The one change elsewhere is in **game-service**, where live scoring works out suspensions. Nothing changes in nginx.

| Need | What already exists |
| --- | --- |
| Which player is signed in | `MembershipService.playerForAccount(username, seasonId)` |
| Does this person manage this team | `MembershipService.canManageTeam(username, teamId)` |
| Which league a request belongs to | `LeagueScopeResolver` reads `/games/{id}` anywhere in the path |
| Email | `EmailService`, with Reply-To set to the person the email is about |
| Emailed links without sign-in | the `/shift-confirm` page and `/api/v1/auth/**` |
| On/off settings | `app_settings`, two keys per league: `attendance_league_<CODE>` and `attendance_emails_<CODE>` = `on` |
| Central time | `utils/gameTime.js` in the frontend |

**New to this codebase:** a background job, the first thing in the backend that runs on a timer. It is `AttendanceEmailService` in api-gateway.

### Who is on the list

Skaters are the active players on the team for that season, with an active league membership, a current `PLAYER` assignment to that team and a position other than `G`. The assignment matters because taking someone off a team in the membership editor keeps their player row. This is read each time, never copied, so a trade or drop takes effect at once. An answer from someone no longer on the team is ignored, and counts again if they return.

### Suspensions

A suspended skater stays on the list but **cannot be marked Going**, by themselves or their GM. They can still say Out. A Going from before the suspension stops counting, and comes back if the suspension is lifted.

Live scoring works these out from the saved penalties, under League Rules 15. Correcting or deleting a penalty corrects the suspension.

| Rule | What happened | How long they sit out |
| --- | --- | --- |
| 15c | Three penalties in a game. A game misconduct is not one of the three. | 1 game |
| 15d | Four penalties across two games in a row | 1 game, not added to 15c |
| 15e | Either of those again in the same season | 3 games, then 5 each time after |
| 15f | Game misconduct | 2 games |
| 15g | Two majors in a game | 3 games |
| 15h | Match penalty | Until the league decides, in every league |
| 15i | A second suspension in a season, not counting 15c to 15e | The rest of that season, in that league |
| 15j | Fighting | Until the league lifts it, in every league |

- **Which games:** the team's next games in the same league that are not postponed or cancelled. Playoff games count. What is left at the end of a season carries into the next one.
- **Two rules in one game:** the longer one applies. Penalties that already cost a suspension are not used toward another.
- **Checking from behind (15a)** ends that game only, unless another rule applies.
- **The league can decide otherwise.** Whoever runs the league sets the number of games, counted from the game where it happened. Zero lifts it. Zero also means it is not held against the player later.

**Not covered:**
- The rules say two games in a row "in which he or she participates". The site does not know who skated, so it uses the team's last game that was played.
- The scorekeeper's choice of penalty type decides. A game misconduct saved as "Misconduct" is not a suspension.
- Goalies are not on the attendance list, so nothing stops the Goalie Coordinator from scheduling a suspended one.
- Tournament suspensions of a set number of games do not carry into league games.

### When a game accepts answers

The game's status is `scheduled`, its start time has not passed, it is a league game in an upcoming or active season, and attendance is on for that league. Postponed, cancelled, started and finished games are closed. So is every game in a cancelled or completed season, even though those games still say `scheduled`.

## Data

**`game_attendance`** (migration 080): one row per game, team and player.

| Column | Notes |
| --- | --- |
| `game_id`, `team_id`, `player_id` | Primary key. Each is deleted with its parent, so removing or regenerating a schedule leaves nothing behind. |
| `reply` | `GOING` or `OUT`. No row means no reply. |
| `game_night` | The game's Central date when they answered. The answer counts only while the game is still on that night (decision 2). |
| `answered_by` | The account that answered. Empty for an emailed link. |
| `answered_via` | `PLAYER`, `GM` or `EMAIL`. |
| `updated_at` | |

Including the team means a player traded to the opponent before a game starts again at No reply.

**`penalty_tracking`** gains five columns (migration 081): `suspension_reason` and `suspended_games` for what the rules say, and `ruled_games`, `ruled_by` and `ruled_at` for what the league decided. A reason with no number of games lasts until the league decides.

**`attendance_emails`** (migration 082): one row per email, written before it is sent.

| Column | Notes |
| --- | --- |
| `kind` | `REMINDER`, `LATE_OUT` or `BACK_IN` (decision 3). |
| `game_id`, `game_night`, `about_player_id` | One reminder per player, game and night, enforced by a unique index. |
| `to_person_id`, `answered_at` | For an alert: which GM, and which answer it is about. One alert per answer and GM, by the same index. Empty for a reminder. |
| `status`, `attempts`, `retry_at`, `sent_at` | `PENDING`, `SENT`, `FAILED` or `SKIPPED`. One that was skipped comes back if it is due again, such as after a suspension is lifted. |

The code in an answer link is not stored. It is worked out from the game, the player and the gateway's signing key, so a retry sends the same link. Changing the signing key makes earlier links stop working. A link works until the night of its game is over, and only while the player is on that team.

Use plain SQL through `JdbcTemplate`, as `MembershipService` does. The gateway runs Hibernate with `ddl-auto=update`, so new entity classes could create these tables before the migration does.

## API

These sit under `/api/v1/attendance`, **not** `/api/v1/games`. Every `GET` under `/api/v1/games` is public, and that path is also caught by the game proxy.

| Request | Who | Result |
| --- | --- | --- |
| `GET /attendance/mine` | Signed-in skater | Their scheduled games from today on, in every league: both teams, time and rink, own answer, team headcount, open or closed. `movedFrom` is the night they answered for, when the game has moved since |
| `PUT /attendance/games/{gameId}/me` | Signed-in skater on either team | Saves their answer |
| `GET /attendance/teams/{teamId}/games` | That team's GM, league admin, admin | Whether attendance is on for the team's league, and its games from today on |
| `GET /attendance/games/{gameId}/teams/{teamId}` | That team's GM, league admin, admin | Both headcounts, and names and answers for this team only |
| `PUT /attendance/games/{gameId}/teams/{teamId}/players/{playerId}` | Same | Saves an answer for that player |
| `GET /attendance/leagues` | Admin | Every league, and whether attendance and its emails are on |
| `PUT /attendance/leagues/{code}` | Admin | Turns attendance on or off for that league. Off turns its emails off too |
| `PUT /attendance/leagues/{code}/emails` | Admin | Turns its emails on or off. Attendance has to be on first |
| `GET` and `POST /auth/attendance` | Anyone with the emailed link | Shows or saves one player's answer for one game |

- Every game comes with `gameNight`, its Central date. Both `PUT`s must send back the `gameNight` the page was showing, with the reply. A new time on the same night is fine. If the game has moved to another night, nothing is saved.
- A late change, or one for another night, returns `409` with the answer that stands, the game's `gameNight` now, and whether it is still `open`.
- A league that is switched off returns no games, and `404` for a single game. A link that does not work is also a `404`, never a `401`, which the site takes as an expired sign-in.
- The permission check comes before the "has it started" check, so a late request cannot reveal a teammate's answer.
- Opening the emailed link only shows the page. Saving needs a tap, because mail scanners open links on their own.
- Two quick taps must not lose an update or send two alerts. Save inside a transaction that locks the player, then reads the game and its season under a lock. A postponement that lands while an answer waits is then always seen.

## Emails

One job runs every 30 seconds:

1. **Write down what is due** and not yet recorded: reminders the day before a game, alerts in its last three hours. This is worked out from the saved answers each time, so saving an answer never waits for an email and a restart misses nothing.
2. **Send what is pending**, alerts first and at most 5 a second. Resend allows 10 a second by default, shared with all other league email.

- Check again just before sending. Skip a reminder if the player has answered or is suspended, and a late-Out alert if they are back to Going or the game has started.
- After a failure, stop and carry on in the next round. Retry that email after 1, 10 and 30 minutes, then mark it `FAILED`.
- Every try of one email carries the same `Idempotency-Key`. If the site stops right after sending, Resend drops the second copy.
- A reply to a GM alert goes to the player. A reply to a reminder does not count as an answer, and the email says so.
- Nothing is sent without a Resend key, or while `FRONTEND_URL` is a localhost address.
- After a restart, unsent reminders still go out that day, up to midnight.
- Players who cannot be reminded show "No email on file" on the GM's list, while the league's emails are on.

## Screens

Designed first, then approved by Cole on 2026-12-26. The brief is `GAME_ATTENDANCE_SCREENS_HANDOFF.md`.

- **Player, dashboard:** a **Your next game** card at the top of the page with Going and Out, so it is on screen when the page opens on a phone. Every row of **My Schedule** has the same two buttons. A player in several leagues sees all their games.
- **GM, Team Management:** a **Game day** card above the roster, opening on the next game: both headcounts, then players grouped into No reply, Out, Going and Suspended, each with a count. Tap a player to answer for them.
- **Admin, Attendance:** two switches per league, one for attendance and one for its emails, both off at first, and the list of suspensions, where an admin records what the league decided. A second suspension shows as out for the rest of the season. A match penalty or a fight waits under "Needs a decision".
- **From a reminder, `/attendance`:** a small page with Going and Out for that one game, without signing in. Opening it saves nothing. It says who it is answering for, in case the email was passed on.

A league with attendance off looks exactly as it did before. Buttons are at least 48px tall, and nothing here scrolls sideways at 320px. Classes start with `attendance-`.

## Build order

Step 1 was its own PR. Steps 2 and 3 share one, at Cole's request. All of it stays switched off until rollout.

### 1. Rules, storage and API

**Built 2026-12-22.** `AttendanceRules`, `AttendanceService`, `AttendanceController` and migration 080. For suspensions: `SuspensionRules` in game-service, `SuspensionService` and `SuspensionController` in the gateway, and migration 081. The demo's reminder and late-Out rules move over in step 3, with the emails that use them.

To check it on the local fictional fixture: `python3 scripts/local/check-attendance.py`. It needs the gateway and game-service running, with the settings at the top of that file. It covers the league switch, who can see and change what, trades, membership edits, moved games, every suspension above from live scoring, the league's decisions, seasons that are over, changes that land while an answer waits, simultaneous taps and late taps. It makes its own leagues, people and games, removes them, and then checks that every table is as it was.

### 2. Player and GM screens

**Built 2026-12-26.** The player and GM parts are in `frontend/src/components/attendance`, the admin page is `AttendanceAdmin`, and all of the wording is in `utils/attendance.js` with its own tests. No migration.

Checked on a local copy with made-up people at 320, 390 and 1280px: every answer and suspension state, a tap that is not saved, a page left open past the start or while the game moves, a player in two leagues, a goalie who is a GM, and the same pages with attendance off compared with the live version.

### 3. Emails

**Built 2026-12-27.** `AttendanceEmailService` is the job, `AttendanceMail` the wording, `AttendanceLinks` and `AttendanceLinkController` the answer link, and migration 082 the table. The page is `AnswerPage`.

The timing rules have tests with fixed times. `check-attendance.py` runs the job for real against a stand-in for Resend: who is reminded and who is not, a mail service that is down, a restart right after sending, a game that moves, links for the wrong player or game, and which GM hears about which change.

**Still to do, with Cole's OK:** send one real copy of each email to Cole's inbox before a league's emails are turned on.

Test with an empty Resend key, or with `RESEND_API_URL` pointed at a stand-in. A copy of the site with a live key and a public `FRONTEND_URL` sends real mail to real members.

### 4. Rollout

1. Deploy with everything off. Steps 1 and 3 each include a migration: back up the database and apply it by hand first. The deploy stops and asks for this.
2. Finish and publish the league's schedule.
3. Turn on screens for the first league. Ask its GMs to try one game.
4. Turn on emails for that league, after the Resend check.
5. Watch two game nights: failed emails, and headcounts against who showed up.
6. Turn on the other leagues.

**To undo:** switch the league off. Answers are kept.

### Later

- **Phone app:** the same endpoints work for it, once #98 is merged.
- **Subs (#121):** only if the league agrees on a rule for them. Confirmed subs would then join the headcount.
- **Remove the demo** and its GitHub check once #123 no longer uses `prototypes/game-attendance`.

## Risks

- **Reminders are the first email sent without a person pressing a button.** The per-league switch, the unique index and the send limit are the safeguards.
- **Too much email.** One reminder per game at most. If members complain, add an opt-out link.
- **Wrong rosters show up as wrong headcounts.** Check the first league's rosters before turning it on.
- **CI has no database**, so it cannot catch a broken migration or query. Steps 1 and 3 need a run against the local test database.
