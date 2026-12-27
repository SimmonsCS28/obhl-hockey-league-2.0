# Handoff: game attendance screens

## What we need

Skaters say whether they are **Going** or **Out** for each game. GMs see who has answered and can answer for someone who texts them. The storage and API are built. Nothing is on screen yet.

Please design five surfaces, phone first:

| | Surface | Who sees it | Where |
|---|---|---|---|
| **A** | Going and Out for my games | Skaters | `/dashboard`, in **My Week** |
| **B** | Game day card | GMs | `/dashboard`, top of **Team Management** (also `/gm/team`, same component) |
| **C** | Answer page opened from an email | Skaters, not signed in | New page, like `/shift-confirm` |
| **D** | On and off switches for each league | Admins | New **Attendance** tab in Admin |
| **E** | Who is suspended | Admins | Same tab, below the switches |

A, B, D and E are built first. C ships later with the reminder emails, but uses the same buttons, so please design it now.

## The three problems to solve

1. **On a phone, the answer is off screen.** At 390 × 844, **Your Next Game** starts 861px down the page, below the welcome banner and League Polls. A player who opens the dashboard sees nothing to answer. An unanswered next game has to be visible without scrolling. How is your call. The gold **Action Needed** card that asks officials to confirm a shift is one existing pattern.
2. **"No reply" must look unanswered.** In our demo, Going is a filled gold button before the player has touched anything, so it looks already chosen. With no reply, Going and Out should carry equal weight and neither should look selected.
3. **A GM needs one list, not three cards.** The demo splits headcounts, an "Answer for a player" dropdown, and the roster. The GM should read the list and answer from the player's row.

## Rules that are already decided

- The only answers are **Going** and **Out**. "No reply" means they have not answered. An answer can be switched, but not cleared.
- A tap saves at once. There is no Save button.
- The latest answer wins, whether the player or the GM gave it.
- Answers close at the scheduled start time.
- If a game moves to another night, everyone is asked again. A new time on the same night keeps the answers.
- A **suspended** skater stays on the list but **can't be marked Going**, by themselves or by the GM. They can still say Out. If they said Going before they were suspended, that no longer counts. Suspensions come from the penalties saved in live scoring, so nobody has to enter them here.
- Players see how many skaters on **their own** team are going. They do not see names.
- A GM sees names for their own team and **only a number** for the opponent.
- The number to reach is **7 skaters**. It is not a limit, and a team with fewer can still play. Please don't use the word "forfeit" or suggest a game is off.
- **Goalies are not part of this.** The Goalie Coordinator handles them. They never appear on the GM's list, and a goalie's own games show no buttons.
- **No substitutes.** No "Find a sub" button, link, hint or empty space for one. The league has not agreed a rule for subs.
- When attendance is off for a league, that league's games look exactly as they do today.

## A. Player: My Week

Today's page: `my-week-phone.png`, `my-week-desktop.png`, `my-week-two-leagues-phone.png`. Code: `frontend/src/components/user/Dashboard.jsx` and `Dashboard.css`.

**Your Next Game card.** Add the question, the two buttons, the current answer, and the team's count. This is the main control and takes one tap.

**My Schedule rows.** Each upcoming game can be answered too. A row already holds a date block, matchup, time and rink, and a Preview button. At 390px there is no room for two more 48px buttons beside those, and a player can have ten or more games. One tap is ideal and two is the most. A second line, a chip that opens, or moving Preview are all fine.

The next game is also the first schedule row. If both show the answer, they always match.

### States

| State | What the player needs to understand |
|---|---|
| No reply | They have not answered. Both buttons are equal. |
| Going | They are down as Going, and can switch. |
| Out | They are down as Out, and can switch. |
| Saving | Their tap registered. Usually under a second. |
| Save failed | Nothing changed, what their answer still is, and how to retry. |
| Too late | The game had started, so the tap was not saved, and what their answer still is. Happens when the page was left open. |
| Game moved | They answered before, the night changed, and we are asking again. |
| Moved while the page was open | They tapped for the old night, so nothing was saved. Show the new night and ask again. |
| Suspended, set number of games | Going is not available, why, and when they are back. For example, game 1 of 2 for a game misconduct. |
| Suspended until the league decides | Going is not available, and there is no return date yet. After a match penalty or a fight. |
| No buttons | The person plays goalie in that game, or that league has attendance off. The row looks like today's. |

A player in two leagues sees both leagues' games mixed together, and one league may be off. Please show a schedule with both kinds of row.

### Suggested wording

| Where | Text |
|---|---|
| Question | Are you playing? |
| Count | 5 Comets going |
| Save failed | Couldn't save that. You're still marked Going. |
| Too late, answered | The game has started, so that wasn't saved. You're still marked Going. |
| Too late, never answered | The game has started, so answers are closed. |
| Game moved | This game moved to a new night. Are you still playing? |
| Moved while the page was open | This game is now on Sunday, December 27, so that wasn't saved. Are you playing? |
| Suspended, set number of games | You're suspended for this game: game misconduct on Dec 12. Game 1 of 2. |
| Suspended until the league decides | You're suspended until you've met with the league: match penalty on Dec 12. |
| Reasons, in plain words | Three penalties in one game · Four penalties in two games · Game misconduct · Two major penalties · Match penalty · Fighting · Second suspension this season · League decision |

## B. GM: Game day card

Today's page: `team-phone.png`, `team-desktop.png`. The demo's version: `demo-gm-phone.png`, `demo-gm-desktop.png`. Code: `frontend/src/components/gm/GMTeam.jsx` and `GMTeam.css`.

It sits between the Team Management header and the roster table. On a phone, Team Management starts 1,734px down the page, so consider a **Game Day** link in the sticky section menu.

**What it shows**

1. **Which game.** Opens on the next game. The GM can move to later ones. A season can have ten or more, so a row of date chips has to cope with that.
2. **Both headcounts.** Own team against the 7 it wants, and the opponent's number.
3. **The players**, grouped in this order with a count on each: **No reply**, **Out**, **Going**. C League teams have 13 skaters. B League teams have as few as 7.
4. **Each player:** jersey number (sometimes missing), name, position (Forward or Defense), and their answer.
5. **Who answered,** when it was not the player: "by GM" or "by email". The time of the answer is available if it helps, mainly for a late Out.

**Answering for a player.** The GM taps the row and picks Going or Out. The player then moves to another group, so make it clear where they went. The GM is on the list too and answers for themselves the same way.

### States

| State | Notes |
|---|---|
| Nobody has answered | The usual state early in the week. Every player is under No reply. |
| Mixed, short of 7 | The main one. For example 5 Going, 2 Out, 6 No reply. |
| 7 or more going | Looks settled. People can still answer. |
| Saving, and save failed | For one player's row. |
| Game started | Read-only until the end of that day. Say when answers closed. |
| Tapped too late, or for the old night | Same as the player's version, naming the player. |
| Suspended player | Shown apart from No reply, so the GM doesn't chase them. Shows the reason and which game of how many. Going is not available. |
| Opponent not known yet | Some playoff games are scheduled before both teams are set. |
| No upcoming games | |
| Attendance off | The card is not there at all. |
| No email on file | Marks a player who can't be reminded. Built later, with the emails. |

## C. Answer page from an email

Today's nearest page: `shift-confirm-phone.png`. Code: `frontend/src/components/ConfirmShift.jsx` and `ConfirmShift.css`.

The link is for **one player and one game**, with no sign-in. Opening it saves nothing, because some mail programs open links by themselves. The player has to tap.

Show the player's name, matchup, day, time, rink, current answer, and Going and Out.

States: no reply, already answered, saved, link expired or not valid, game started, game moved to another night, save failed. After saving they can still switch until the game starts. Include one link to sign in and see the rest of their games.

**The donation pop-up opens over pages like this one** for visitors who are not signed in. We will turn it off here.

## D. Admin: Attendance tab

Pattern to follow: `admin-holiday-desktop.png`. Code: `frontend/src/components/admin/HolidayThemesAdmin.jsx` and `HolidayThemesAdmin.css`.

One row for each league (B, C, D and D2 today, and the list can grow), with two switches:

- **Attendance:** members in that league see the buttons right away.
- **Emails:** reminders and GM alerts start going out. Can't be on while Attendance is off.

Both start off. Turning either one on affects real members straight away, so ask for confirmation and name the league. Turning Attendance off hides everything and keeps the saved answers. The Emails switch is built later, so the tab must also work with one switch.

## E. Admin: suspensions

Below the switches, one list for each league. The site works out suspensions by itself. This is where the league sees them and records what it decided.

**Each row:** player, team, the night it happened, the reason, and how much is left ("1 of 2 served", or "Until the league decides"). Put anyone waiting on a decision first, because they stay suspended until someone acts.

**One action: change it.** The admin sets the number of games, counted from the game where it happened, so games already missed count toward it. Zero lifts the suspension. They can also go back to what the rules say. Show when a number came from the league and not the rules.

States: nobody suspended, waiting on a decision, serving, finished (kept until the season ends), changed by the league, saving, save failed.

It affects whether someone can play, so confirm the change and name the player.

## Constraints

- **Don't use the accent colour to mean Going or Out.** Holiday themes change `--obi-accent`. It is red in December and green in March, so a gold Going button would turn red (`my-week-christmas-phone.png`). Use `--obi-success` and `--obi-error`, which stay the same all year.
- **Colour can't be the only signal.** Add a word, an icon or a shape.
- **Use dark text on filled buttons.** Dark on the green or red is about 8:1. The goalie availability buttons lower on the same page use white on red, which is about 3.4:1 and too low. Otherwise they are a similar choice, so the two should look related.
- **Buttons are at least 48px tall**, and nothing scrolls sideways at 320px.
- **Don't rely on hover or tooltips.** Phones have neither.
- **My Week runs to the screen edges on phones today.** That is a bug. Please design with the normal gutter, 18px on phones and 28px on desktop. We'll fix it in the same change.
- **Global button styles leak in.** `frontend/src/index.css` forces `height: 36px`, white text and `border-radius: 4px !important` on every `<button>`. We override it. It only matters if you hand back code.
- **CSS is not scoped.** Start every new class name with `attendance-`.
- **Tokens:** `frontend/src/styles/theme.css`. Headings use Saira Condensed and body text uses Saira. No new tokens should be needed.

## Section tips

The ⓘ beside each heading lists what you can do there: five lines at most, 14 words each. Suggested changes:

- **My Week**, add: "Mark yourself Going or Out for each upcoming game."
- **Team Management** is already at five lines. Add "See who's Going, Out or hasn't answered, and answer for a player." Then combine the jersey, rating and Save lines into "Set jersey numbers and skill ratings, then hit Save Changes."

## Please send back

- A at 390px and 1280px: every state in its table, plus a schedule with mixed rows.
- B at 390px and 1280px: short of 7, nobody answered, 7 or more, game started, and answering for a player.
- C at 390px: no reply, saved, and expired.
- D at 1280px: normal, and the confirmation.
- E at 390px and 1280px: a mixed list, and changing one suspension.
- One 320px check of A and B, and one of A with the Christmas accent (`#EF4B50`).
- Final wording wherever it differs from the suggestions here.
- A short README like past handoffs: measurements, tokens used, and anything that behaves differently from this brief.

## Not part of this

Substitutes, goalies, the phone app, tournament games, email design (they reuse the league's current email layout), and admins opening another team's list.

## About the screenshots

All names, teams and games are made up. The `demo-*` files are an earlier working demo, included for what it does and not how it looks. Its count of 6 includes a sub that was removed from the picture.

---

## For the build, not for Design

- **API:** `backend/api-gateway/.../AttendanceController.java`. `GET /attendance/mine` returns `gameId, teamId, gameNight, open, suspension, reply, going, needed`. `GET /attendance/games/{gameId}/teams/{teamId}` returns `gameNight, open, needed`, both teams' names and counts, and `skaters` with `playerId, firstName, lastName, jerseyNumber, suspension, reply, answeredVia, answeredAt`. Both `PUT`s send `reply` and the `gameNight` on screen. A late change, one for another night, or Going while suspended returns `409` with `reply` (what stands), `gameNight`, `open` and `suspension`.
- **`suspension`** is null, or `reason, night, games, game`. `game` 1 of `games` 2 is the first of two. Both are null until the league decides. Reasons: `THREE_PENALTIES`, `FOUR_IN_TWO_GAMES`, `GAME_MISCONDUCT`, `TWO_MAJORS`, `MATCH_PENALTY`, `FIGHTING`, `SECOND_SUSPENSION`, `LEAGUE_DECISION`.
- **Suspension list:** `GET /suspensions?league=C` returns `gameId, playerId, firstName, lastName, team, night, reason, games, decidedByLeague, served, over`. `PUT /suspensions/games/{gameId}/players/{playerId}` with `games` records a decision; null goes back to the rules.
- **Small additions this design needs:** each skater's `position`, a flag for "answered before the game moved nights", and the admin endpoints for the switches.
- **Closed games:** `profileGames` drops a game from My Week once it starts, so "Too late" only appears on a page that was already open.
- **Edge-to-edge bug:** `.dash-zone { padding: 40px 0 20px }` in `Dashboard.css` cancels the `.obi-container` side padding when both classes are on `#my-week`.
- **Donation pop-up:** `DonatePopup.jsx` opens for every signed-out visitor after 0.9 seconds, unless dismissed on that device before. It covers `/shift-confirm` and `/pay-confirm` today too.
