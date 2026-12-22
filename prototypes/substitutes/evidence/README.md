# Game-night walkthroughs

These browser recordings use the league’s dashboard and coordinator styles for one fictional Herons–Otters game, the Java prototype and local browsers. The account changes let one reviewer see what each participant sees. All substitute messages stayed in the local outbox. No league accounts, real email or official scores were used.

| Journey | Watch | Inspect |
| --- | --- | --- |
| A rostered skater chooses Going or Out. An unanswered game shows No reply | [Phone attendance](attendance.mp4) | [Saved RSVP](member-going.png) |
| A GM reviews team attendance, invites exact-rating players across leagues, and reviews a volunteer who withdraws after the first GM signs. Renewed interest requires two fresh approvals below seven | [Team board, withdrawal and approvals](player.mp4) · [Captions](player.srt) | [GM roster](gm-attendance.png) · [Volunteer invitation](player-invitation.png) · [Approval blocked at seven](seven-blocks-approval.png) · [Withdraw interest](withdraw-interest.png) · [GM sees Passed](gm-withdrawn.png) · [Review an interested skater](gm-reviews-interest.png) · [Approved for this game](player-confirmed.png) |
| The opposing GM denies a different volunteer. The short team's GM previews, cancels and then deliberately fields that player while forfeiting the game | [Forfeit decision](forfeit.mp4) | [Confirmation and consequences](forfeit-confirmation.png) · [Recorded demo result](forfeit-recorded.png) |
| The assigned goalie reports sick. The first goalie passes, the coordinator sees the remaining pool, and the second goalie accepts | [Goalie coverage](goalie.mp4) · [Captions](goalie.srt) | [Offer preview](goalie-offer.png) · [Recipient inbox](goalie-inbox.png) · [Pool after a pass](goalie-after-pass.png) · [Confirmed assignment](goalie-confirmed.png) |

The member view uses the public league wordmark and Dashboard game card. The GM view uses its Team Management section and roster rows. The coordinator sees the Coordinator Console banner. The installed prototype loads both Saira families locally.

The December 15 Chrome run passed 27 checks across 21 workflow actions, with zero unexpected external page requests and zero browser errors. It confirmed the goalie pool and assignment after a pass and acceptance, and that a rostered member can change attendance after the local forfeit without reversing the result. The [machine-readable results](results.json) list the checked transitions and action names. The server chose the acting person from the selected local session. The browser run restricted page requests to the local fixture. It also checked that the first goalie's sample email could not be read from the second goalie's session.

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

To reproduce the December 15 check with an installed Google Chrome, set `OBHL_TEST_BROWSER=chrome` for the driver command. The default is WebKit.

Use an empty evidence directory and a new server data directory for every full run. The driver saves PNGs, raw WebM recordings and results. Stop the server with Ctrl-C. The skater and goalie clips use Chrome, with English captions and slowed playback. The goalie clip and its screenshots came from the December 15 run. The attendance and forfeit clips use WebKit at 62.5% of the recorded speed. The 390 × 844 phone check uses a desktop browser viewport. Touch, physical devices, production authentication, mail delivery and live game integration remain untested. See the [prototype README](../README.md) for other limits.
