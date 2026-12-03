# OBHL for iPhone and Android

The Expo member beta shares the website’s gateway, accounts and league rules. [Phone architecture and UI review](../arch/phone-app.md)

## Try the demo

From the repository root, use Node 24.

```sh
cd mobile
npm ci
npm start
```

Scan the QR code on the same Wi-Fi with iPhone Camera or the Android Expo Go scanner. Use an Expo Go release compatible with the SDK in [package.json](package.json). For a browser preview run `npm run preview`. [Expo device setup](https://docs.expo.dev/get-started/start-developing/)

1. Tap **Sign in → Try demo member**. Alex’s D goalie game appears above the C feed. Open it, then go back. C stays selected.
2. Open **My Week**, filter to D and open a game. Back restores the filter. Switch to Games for public schedules.
3. Open **Standings**, tap a team, then a game. A game has the same detail screen from every entry point.
4. Under League, choose **Browse all leagues → B**. The league-wide notice remains visible with an empty schedule.

## Use the local gateway

Set `EXPO_PUBLIC_API_BASE_URL` in ignored `mobile/.env.local` to a reachable gateway ending in `/api/v1`. Restart Metro and reload. Remove the setting to return to the fictional demo. A failed gateway request shows a retry action.

The local review stack uses port 19000. The iOS simulator can use `http://127.0.0.1:19000/api/v1`. Android Emulator uses `10.0.2.2` for its host. On a physical phone use a reachable HTTPS development gateway. The browser preview needs same-origin forwarding or an allowed gateway origin. Only put public configuration in Expo variables.

Use [fictional fixture accounts](../arch/README.md#local-fictional-fixture-and-accounts) for local tests. Try `demo.multi` and `demo.scorekeeper`. Account changes such as a preferred league or first-login password update write to the configured gateway.

## Structure and checks

- `src/App.jsx` owns navigation, account state and public selection. `screens.jsx`, `Account.jsx` and `ui.jsx` contain phone views.
- `hockey.mjs` and `member.mjs` handle gateway data and schedule rules. `state.js` handles refresh and `session.js` handles device storage. `demo.mjs` supplies the offline example.
- Metro reads pure utilities and the league logo from the sibling frontend. Run builds from a checkout of the monorepo.
- `npm test` runs the phone tests. `npm run bundle` exports both native JavaScript bundles. The Phone app CI job runs both after a clean install.
- Installed builds handle `obhl://game/428` and the preview, live and recap path variants. Substitute a real game ID. Expo Go uses its own development URL. Verify the registered scheme with an installed development build.

Push alerts, shift responses, scoring and store signing remain future work.
