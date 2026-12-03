# OBHL for iPhone and Android

Home is the public league overview. My OBHL is the signed-in member overview. The Expo member beta shares the website’s gateway, accounts and league rules. [Phone architecture and UI review](../arch/phone-app.md)

## Try the demo

From the repository root, use Node 24.

```sh
cd mobile
npm ci
```

Choose how to open the demo.

- **Expo Go on iPhone.** Run `npx expo login` in `mobile/` and finish in the browser. Open Expo Go, tap the profile icon and sign in with the same Expo account. Run `npm start` and scan the QR code with Camera on the same Wi-Fi. If Metro is already running, rescan after signing in. [Expo Go sign-in help](https://docs.expo.dev/troubleshooting/expo-go-sign-in-required/)
- **Expo Go on Android.** Run `npm start` and scan the QR code in Expo Go on the same Wi-Fi. Use an Expo Go release compatible with the SDK in [package.json](package.json). [Expo device setup](https://docs.expo.dev/get-started/start-developing/)
- **Browser without an Expo account.** Run `npm run preview` for a local desktop preview. For a phone on the same Wi-Fi, run `npx expo start --web --lan` and open the computer’s LAN address and displayed port in the phone browser using HTTP.

Once OBHL opens, use the fictional member account to explore the app.

1. Tap **Sign in → Try demo member**. You land on **My OBHL**. Alex’s D goalie shift comes first, followed by the C team standing, the latest team result and notices from both leagues.
2. Filter **My OBHL** to D, then open **My Week · Full schedule**. The schedule inherits D. Back restores the personal overview. Home keeps its own public league selection.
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
