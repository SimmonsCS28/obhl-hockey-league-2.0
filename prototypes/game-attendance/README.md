# Game attendance

Open a game as a skater and tap **Going** or **Out**. A player sees their own team’s game headcount. Each GM is also a player on their team: they answer for themselves, compare team counts, view the names and replies on their own team, and can answer for a player who texts them. This standalone review app uses two synthetic opponents and two games.

Recordings and screenshots are not kept in the repository, because merged files stay in its history for good. Attach them to the pull request instead.

## Run locally

Use a JDK 17 or later with `java` and `javac` on your PATH. From the repository root, run the following command and open [the local game](http://127.0.0.1:18761/).

```sh
prototypes/game-attendance/scripts/run.sh
```

1. The Herons start with six going for the first game. Five regular skaters replied Going and Pat is a confirmed game-only skater.
2. Tap **Going** as Avery. The Herons reach seven. Refresh to see the saved reply.
3. Open **Demo role**, select **Herons GM**, and choose **Switch role**. You are now Casey, who plays and manages. Avery appears as Going on the private roster. Use **Your attendance** to answer as Casey, and **Answer for a player** to answer for a teammate. The Otters' names and responses stay within their own GM view.
4. Select the second date. It has a separate set of replies. Go Back to recover the first game. Stop with Ctrl+C. Running the same command again keeps the saved responses.

| Setting | Default | Purpose |
| --- | --- | --- |
| `ATTENDANCE_PORT` | `18761` | Port on IPv4 loopback. |
| `ATTENDANCE_NOW` | the real time | Freezes the demo's clock, for example `2026-12-18T17:00:00Z`. |
| `ATTENDANCE_DATA_DIR` | `prototypes/game-attendance/.local-state` | Synthetic seed, game times and saved replies. One process owns the directory at a time. |

An empty data directory starts a new review. Game one begins at 7 pm Central on the following Saturday at Sun Prairie Ice Arena and game two one week later. A skater can change a reply up to scheduled game start. The store atomically replaces its snapshot on each change. To undo a reply before game time, choose another response. To retire this demo, stop the process and remove its dedicated synthetic data directory when you no longer need the saved fixture.

### Reopening a saved season

Players keep the same account ID when the roster order changes. Casey Bell and Morgan Lane use accounts 109 and 209. In a season saved by #125, accounts 108 and 208 belonged to Ash Ellis and Cameron Field. Their historical replies stay in the file and no longer count toward these teams.

Early versions of #131 gave the GMs those same two old IDs, with the same snapshot format. If you answered as a GM in one of those local versions, open your game and answer again before puck drop. The demo preserves the old replies and local inbox records under their original IDs because the file cannot identify which person owned them.

### Preview the emails

The demo never sends email. It shows each person their own messages under **Emails to**. Use one new data directory for both steps, and stop the first run before starting the second.

```sh
# Friday 11 AM Central. Anyone who has not answered gets a reminder: Avery, and Casey as the Herons GM.
ATTENDANCE_NOW=2026-12-18T17:00:00Z ATTENDANCE_DATA_DIR=/tmp/attendance-emails prototypes/game-attendance/scripts/run.sh
# Saturday 5 PM Central, two hours before the game. Tap Out as Avery, then switch to the Herons GM to see the alert.
ATTENDANCE_NOW=2026-12-19T23:00:00Z ATTENDANCE_DATA_DIR=/tmp/attendance-emails prototypes/game-attendance/scripts/run.sh
```

After puck drop, the player can still see their saved reply and the team's headcount. If a tab was left open across puck drop and the player taps a different choice, the page returns to that read-only view, says the change was not saved, and shows the answer that still stands. A GM answering for a player sees the same message. Opening the local game link or the OBHL wordmark takes you to the next scheduled game. When both games have started, it opens the most recent one. Both dates remain available in the schedule.

## Coverage and integration

`src/main/java/com/obhl/attendance/Attendance.java` contains the shared attendance rules. A host passes the authenticated account, one game-team roster and the game's confirmed substitute placements. The core binds the action to the rostered skater, or to a skater on the team the signed-in GM manages. It preserves repeat replies and counts distinct skaters. Goalies, unanswered invitations and Out replies add zero. Goalies do not appear on the GM's list: they do not belong to one team, and the Goalie Coordinator handles their attendance. A skater appears as **No reply** until they choose Going or Out. A blank saved answer, or the retired undecided choice in an older local snapshot, loads as No reply. Confirmed game-only skaters count once, even across duplicate placement input. Seven is the approval threshold for the separate coverage workflow. A rostered player can still say Going after seven have responded.

The shared rules also cover:

- **Roster changes.** A saved reply from someone who has left the roster, or moved to goalie, is ignored. It does not affect teammates, and it counts again if the player returns. A confirmed sub who joins the roster is counted by their own reply.
- **Late Outs.** The GM is alerted when a player goes Out from three hours before the game until puck drop, including as a first answer. GMs are not alerted about changes they made.
- **Reminders.** Each skater without a reply gets one email the day before the game, from 10 AM Central (`REMINDER_TIME`). The demo checks once a minute.

On the real site, send email only after the reply is saved, so a mail failure cannot lose an answer. Record each reminder with the start time it was for, as the demo does, so a moved game sends a new one.

The standalone server, role switcher and fixture live in `src/demo`. The player-substitute prototype can compile the shared Java source directory without including this demo server. Nothing in this project registers production routes or alters league data. Before production, Cole would need to approve the member identity binding, game and roster source, persistent storage and access rules, migration, privacy policy, rollout and rollback. The role switcher is a local simulation. The app accepts local same-origin form submissions and binds the active role to its current browser session and form.

## Website styling

The demo uses the checked-out website's year-round theme. The build reads the actual files beneath `frontend/src` (baseline `0a4117e`). [PublicLayout](../../frontend/src/components/PublicLayout.jsx) supplies the buzzard masthead and wordmark. The player page follows [GamePreview](../../frontend/src/components/public/GamePreview.jsx), with its arena image, gold-underlined hero and dark detail card. The date links use the schedule's chip classes.

The GM view follows the signed-in [Dashboard](../../frontend/src/components/user/Dashboard.jsx), which embeds [GMTeam](../../frontend/src/components/gm/GMTeam.jsx) under Team Management. Its welcome banner, section navigation, roster rows, positions and statuses use the website's CSS. The local menu contains only destinations provided by this prototype. The synthetic role switcher is a review control.

[scripts/package-site.sh](scripts/package-site.sh) packages the current theme tokens, shared primitives, global styles, component styles and images. The stylesheet remains byte-for-byte intact through concatenation. The small local stylesheet handles attendance-specific layout, touch target sizing and the compact header at 320px. [The shared font bundle](../obhl-web-assets/fonts/README.md) serves the website's Saira and Saira Condensed families from this same origin. Changes to the source files flow into the next local run.

## Verify

Run the Java core checks and local HTTP integration tests with a JDK and Python 3.9+.

```sh
prototypes/game-attendance/scripts/test.sh
```

The suite checks roster changes, GMs answering for themselves and for teammates, late-Out alerts, day-before reminders, duplicate submissions, counted and excluded positions, game isolation, private roster visibility, ineligible writers, stale role forms and persistence across a server restart. The dedicated **Game attendance prototype** GitHub Actions job runs the same command on JDK 17. Test fixtures use an ephemeral port and temporary data directory.

The puck-drop regression checks a saved season with one or both games started, a late reply, and the GM view of the locked count. A late tap on Out leaves the saved Going and the seven-skater count intact and tells the player it was not saved, and the following game accepts its own reply.

The optional capture below records a phone screenshot at 390 × 844, a desktop GM screenshot at 1200 × 900 and a silent walkthrough. It also checks a 320px viewport, an above-the-fold 48px Going target, persisted reload, Back navigation, loaded Saira font faces, real bird and hero image, canonical gold accent, and zero external page requests. Native device and production sign-in remain unverified.

For a fresh capture, start the demo with a new `ATTENDANCE_DATA_DIR`. The optional `scripts/capture.cjs` uses Node, Playwright (verified with 1.65.2), Chromium/Chrome, Playwright's video encoder, and ffmpeg on PATH. Make `playwright` resolvable by Node, then run `node prototypes/game-attendance/scripts/capture.cjs`. Set `ATTENDANCE_URL` to the localhost demo if using another port, `ATTENDANCE_CHROME` for an installed Chrome executable and `ATTENDANCE_EVIDENCE` for an alternate output directory. The default, `evidence/`, is ignored by Git. The capture updates only its local synthetic fixture.
