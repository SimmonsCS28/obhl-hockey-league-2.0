# Game attendance

Open a game as a skater and tap **Going** or **Out**. A player sees their own team’s game headcount. Each GM can compare team counts and view the names and replies on their own team. This standalone review app uses two synthetic opponents and two games.

[Watch the narrated walkthrough](evidence/review.mp4) · [Captions](evidence/review.srt) · [View the website’s mobile Game Preview on main](evidence/site-reference.png). The reference is from a local build of `0a4117e` with synthetic accounts and the year-round theme. [Original site and attendance screens side by side](evidence/site-comparison.png) · [Browser style measurements](evidence/site-style-check.json).

## Run locally

Use a JDK 17 or later with `java` and `javac` on your PATH. From the repository root, run the following command and open [the local game](http://127.0.0.1:18761/).

```sh
prototypes/game-attendance/scripts/run.sh
```

1. The Herons start with six going for the first game. Five regular skaters replied Going and Pat is a confirmed game-only skater.
2. Tap **Going** as Avery. The Herons reach seven. Refresh to see the saved reply.
3. Open **Demo role**, select **Herons GM**, and choose **Switch role**. Avery appears as Going on the private roster. The Otters' names and responses stay within their own GM view.
4. Select the second date. It has a separate set of replies. Go Back to recover the first game. Stop with Ctrl+C. Running the same command again keeps the saved responses.

| Setting | Default | Purpose |
| --- | --- | --- |
| `ATTENDANCE_PORT` | `18761` | Port on IPv4 loopback. |
| `ATTENDANCE_DATA_DIR` | `prototypes/game-attendance/.local-state` | Synthetic seed, game times and saved replies. One process owns the directory at a time. |

An empty data directory starts a new review. Game one begins at 7 pm Central on the following Saturday at Sun Prairie Ice Arena and game two one week later. A skater can change a reply up to scheduled game start. The store atomically replaces its snapshot on each change. To undo a reply before game time, choose another response. To retire this demo, stop the process and remove its dedicated synthetic data directory when you no longer need the saved fixture.

After puck drop, the player can still see their saved reply and the team's headcount. A tab left open across puck drop returns to that read-only view if the player taps a choice. Opening the local game link or the OBHL wordmark takes you to the next scheduled game. When both games have started, it opens the most recent one. Both dates remain available in the schedule.

## Coverage and integration

`src/main/java/com/obhl/attendance/Attendance.java` contains the shared attendance rules. A host passes the authenticated account, one game-team roster and the game's confirmed substitute placements. The core binds the action to the rostered skater, preserves repeat replies and counts distinct skaters. Goalies, unanswered invitations and Out replies add zero. A skater appears as **No reply** until they choose Going or Out. Older local snapshots convert the retired undecided choice to No reply on load. Confirmed game-only skaters count once, even across duplicate placement input. Seven is the approval threshold for the separate coverage workflow. A rostered player can still say Going after seven have responded.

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

The suite checks duplicate submissions, counted and excluded positions, game isolation, private roster visibility, ineligible writers, stale role forms and persistence across a server restart. The dedicated **Game attendance prototype** GitHub Actions job runs the same command on JDK 17. Test fixtures use an ephemeral port and temporary data directory.

The puck-drop regression checks a saved season with one or both games started, a late reply, and the GM view of the locked count. The phone walkthrough follows a tab left open as the game starts. Avery's late tap on Out leaves Going and the seven-skater count intact. The following game accepts its own reply. [Phone screenshot](evidence/after-puck-drop-phone.png) · [Puck-drop walkthrough](evidence/after-puck-drop.mp4)

[Phone player screenshot](evidence/player-going-phone.png) · [Desktop GM screenshot](evidence/herons-gm-desktop.png) · [Silent browser walkthrough](evidence/attendance-walkthrough.mp4)

The browser recording goes from a six-skater game to seven, switches into the private GM roster, opens the following game, and returns to the saved reply. The phone screenshot was captured at 390 × 844 in Chrome. The desktop browser was 1200 × 900 with a full-page screenshot. The capture also checks a 320px viewport, an above-the-fold 48px Going target, persisted reload, Back navigation, loaded Saira font faces, real bird and hero image, canonical gold accent, and zero external page requests. Native device and production sign-in remain unverified.

For a fresh capture, start the demo with a new `ATTENDANCE_DATA_DIR`. The optional `scripts/capture.cjs` uses Node, Playwright (verified with 1.65.2), Chromium/Chrome, Playwright's video encoder, and ffmpeg on PATH. Make `playwright` resolvable by Node, then run `node prototypes/game-attendance/scripts/capture.cjs`. Set `ATTENDANCE_URL` to the localhost demo if using another port, `ATTENDANCE_CHROME` for an installed Chrome executable and `ATTENDANCE_EVIDENCE` for an alternate output directory. The capture updates only its local synthetic fixture.
