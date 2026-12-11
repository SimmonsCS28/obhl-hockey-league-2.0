# Game-night walkthroughs

These browser recordings use the league’s dashboard and coordinator styles for one fictional Herons–Otters game, the Java prototype and WebKit. The account changes let one reviewer see what each participant sees. All substitute messages stayed in the local outbox. No league accounts, real email or official scores were used.

| Journey | Watch | Inspect |
| --- | --- | --- |
| A rostered skater chooses Going or Out. An unanswered game shows No reply | [Phone attendance](attendance.mp4) | [Saved RSVP](member-going.png) |
| A GM reviews team attendance, invites exact-rating players across leagues, and both game GMs approve a volunteer after attendance drops below seven | [Team board and approvals](player.mp4) | [GM roster](gm-attendance.png) · [Volunteer invitation](player-invitation.png) · [Approval blocked at seven](seven-blocks-approval.png) · [Review an interested skater](gm-reviews-interest.png) · [Approved for this game](player-confirmed.png) |
| The opposing GM denies a different volunteer. The short team's GM previews, cancels and then deliberately fields that player while forfeiting the game | [Forfeit decision](forfeit.mp4) | [Confirmation and consequences](forfeit-confirmation.png) · [Recorded demo result](forfeit-recorded.png) |
| The assigned goalie reports sick. The first eligible goalie passes and the next accepts | [Goalie coverage](goalie.mp4) | [Coordinator's offer preview](goalie-offer.png) · [Recipient inbox](goalie-inbox.png) |

The member view uses the public league wordmark and Dashboard game card. The GM view uses its Team Management section and roster rows. The coordinator sees the Coordinator Console banner. The installed prototype loads both Saira families locally.

The final run passed 22 checks across 18 workflow actions, with zero unexpected external page requests and zero browser errors. It also confirmed that a rostered member can change attendance after the local forfeit without reversing the result. The [machine-readable results](results.json) list the checked transitions and action names. The server chose the acting person from the selected local session. The browser run restricted page requests to the local fixture. It also checked that the first goalie's sample email could not be read from the second goalie's session.

## Repeat the browser checks

Use JDK 21 and a fresh data directory. Start the server from the repository root in its own terminal.

```sh
export OBHL_SUBS_DATA="$(mktemp -d)"
export OBHL_SUBS_PORT=8765 OBHL_SUBS_OFFER_SECONDS=240
bash backend/api-gateway/gradlew -p prototypes/substitutes run
```

In a second terminal, run the [browser driver](../tests/browser.cjs) with Node 24 and Playwright 1.65.2. The example installs browser tooling in a temporary directory. Installing tooling the first time requires an internet connection. Skip the installation if an equivalent local copy is already available.

```sh
qa="$(mktemp -d)"
npm install --prefix "$qa" --no-audit --no-fund playwright@1.65.2
"$qa/node_modules/.bin/playwright" install webkit
out="$(mktemp -d)"
NODE_PATH="$qa/node_modules" node prototypes/substitutes/tests/browser.cjs http://127.0.0.1:8765 "$out"
```

Use an empty evidence directory and a new server data directory for every full run. The driver saves PNGs, raw WebM recordings and results. Stop the server with Ctrl-C. The MP4s here are silent H.264 exports, slowed to 62.5% of the recorded speed to make the controls easier to follow. The 390 × 844 phone view uses a desktop WebKit viewport. Touch, physical devices, production authentication, mail delivery and live game integration remain untested. See the [prototype README](../README.md) for other limits.
