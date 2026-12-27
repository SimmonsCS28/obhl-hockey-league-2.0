# OBHL for iPhone and Android

Home is the public league overview. My OBHL is the signed-in member overview. The Expo member beta shares the website’s gateway, accounts and league rules. [Phone architecture and UI review](../arch/phone-app.md)

## Try the demo

Open the [shared phone demo](https://oldbuzzardleague--demo.expo.app/account) in Safari or Chrome. Anyone with the link can open it. Both accounts use fictional data and need no password. Use **Account → Sign out** to switch.

- **Try member demo** opens Alex’s North Stars (C) and Foxes (D) schedules, plus a D goalie shift.
- **Try scorekeeper demo** opens Jamie’s Ice Cats (C) and Foxes (D) schedules, plus a separate D scorekeeping shift. Tap **Practice scorekeeping** to start a game, take over in the second period or correct a final. Tap a goal immediately and add names later. Review, finalize, reopen or reset the practice sheet. Changes stay on the device.

For a local copy, use Node 24 from the repository root.

```sh
cd mobile
npm ci
```

Choose how to open the demo.

- **Expo Go on iPhone.** Run `npx expo login` in `mobile/` and finish in the browser. Open Expo Go, tap the profile icon and sign in with the same Expo account. Run `npm start` and scan the QR code with Camera on the same Wi-Fi. If Metro is already running, rescan after signing in. [Expo Go sign-in help](https://docs.expo.dev/troubleshooting/expo-go-sign-in-required/)
- **Expo Go on Android.** Run `npm start` and scan the QR code in Expo Go on the same Wi-Fi. Use an Expo Go release compatible with the SDK in [package.json](package.json). [Expo device setup](https://docs.expo.dev/get-started/start-developing/)
- **Browser without an Expo account.** Run `npm run preview` for a local desktop preview. For a phone on the same Wi-Fi, run `npx expo start --web --lan` and open the computer’s LAN address and displayed port in the phone browser using HTTP.

Once OBHL opens, use the fictional member account to explore the app.

1. Tap **Sign in → Try member demo**. You land on **My OBHL**. Alex’s D goalie shift comes first, followed by both team standings, the latest team result and notices from both leagues.
2. Filter **My OBHL** to D, then open **My Week · Full schedule**. The schedule inherits D. Back restores the personal overview. Home keeps its own public league selection.
3. Open **Standings**, tap a team, then a game. A game has the same detail screen from every entry point.
4. Under League, choose **Browse all leagues → B**. The league-wide notice remains visible with an empty schedule.

## Publish a phone preview

Run these commands in `mobile/` after signing in to Expo with access to [oldbuzzardleague](https://expo.dev/accounts/oldbuzzardleague/projects/obhl-phone). The web alias stays the same after each deployment. Already installed native builds need a new install to pick up changes.

```sh
# First setup on a new computer, using your own organization login
npm ci
npx eas-cli@latest login
npx eas-cli@latest project:info

# Test, export fictional data and update the shared browser link
npm run deploy:demo

# Build new install files when needed
npx eas-cli@latest build --profile preview --platform all
```

- **Android phone** — Open the finished Android build on the phone, download the APK and install it.
- **iPhone Simulator on Mac** — Install Xcode and an iPhone simulator runtime. Run `npx eas-cli@latest build:run -p ios` and select the simulator build.
- **Physical iPhone** — Use Safari or Expo Go now. For an installed internal beta, an Apple Developer team member must configure signing and register the phone using `npx eas-cli@latest device:create`. Then run `npx eas-cli@latest build -p ios --profile iphone`. See [Expo internal distribution](https://docs.expo.dev/build/internal-distribution/).

Both native profiles use the preview identifier `org.oldbuzzardleague.obhl.preview` and force fictional data. Neither submits to a store. The root `.easignore` limits the uploaded files. Include new shared imports there and in Metro as needed. Check the archive with `npx eas-cli@latest build:inspect -p android -s archive -e preview -o /tmp/obhl-archive`.

## Build the Android beta

The `beta` profile signs in to the real league at oldbuzzardhockey.com. It installs as **OBHL Beta** (`org.oldbuzzardleague.obhl.beta`) beside the demo. `app.config.js` stops the build when the gateway address is missing or not HTTPS, because the app would otherwise show fictional data.

```sh
npx eas-cli@latest build --profile beta --platform android
```

Open the finished build on the phone, or send its link to a tester. Anyone with the link can install the app. They still need an OBHL account to see anything personal. The store app uses `org.oldbuzzardleague.obhl`.

## Build for the app stores

The `store` profile makes the public app, **OBHL** (`org.oldbuzzardleague.obhl`), against the real league. Raise the store version in `app.config.js` for each public release. Expo raises the build number itself.

```sh
npx eas-cli@latest build --profile store --platform android
npx eas-cli@latest build --profile store --platform ios
```

Android produces an app bundle, which only Google Play can install. `eas submit --profile store` sends it to Play's internal testing track, never straight to the public. What has to happen before the first release is in the [store checklist](../docs/app-store-checklist.md).

To run a native debug build on an emulator, install Android Studio, set `ANDROID_HOME` and run `npx expo run:android`. On Windows the ninja in the SDK’s CMake fails with “Filename longer than 260 characters”. Run `python -m pip install ninja` (1.12 or later), then add its path to `defaultConfig` in the generated `android/app/build.gradle`: `externalNativeBuild { cmake { arguments "-DCMAKE_MAKE_PROGRAM=C:/path/to/ninja.exe" } }`. Cloud builds are unaffected.

Android 17 asks debug builds for nearby-device access to reach Metro. The beta does not ask.

## Use the local gateway

Set `EXPO_PUBLIC_API_BASE_URL` in ignored `mobile/.env.local` to a reachable gateway ending in `/api/v1`. Restart Metro and reload. Remove the setting to return to the fictional demo. A failed gateway request shows a retry action.

The local review stack uses port 19000. The iOS simulator can use `http://127.0.0.1:19000/api/v1`. Android Emulator can use `localhost` after `adb reverse tcp:19000 tcp:19000`. On a physical phone use a reachable HTTPS development gateway. The browser preview needs same-origin forwarding or an allowed gateway origin. Only put public configuration in Expo variables.

Use [fictional fixture accounts](../arch/README.md#local-fictional-fixture-and-accounts) for local tests. Try `demo.multi` and `demo.scorekeeper`. Account changes such as a preferred league or first-login password update write to the configured gateway.

## Structure and checks

- `src/App.jsx` owns navigation, account state and public selection. `screens.jsx`, `Account.jsx` and `ui.jsx` contain phone views.
- `hockey.mjs` and `member.mjs` handle gateway data and schedule rules. `state.js` handles refresh and `session.js` handles device storage. `demo.mjs` supplies the offline example.
- `theme.mjs` copies the website’s colors from `frontend/src/styles/theme.css` and names the Saira fonts. Use one font family per weight and leave out `fontWeight`, so iPhone and Android draw the same letters. Tests check both.
- `icon.svg` is the source for `icon.png` (iPhone), `icon-foreground.png` (Android and launch screen) and `icon-monochrome.png` (Android themed icons).
- Metro reads pure utilities and the league logo from the sibling frontend. Run builds from a checkout of the monorepo.
- `npm test` runs the phone tests. `npm run bundle` exports both native JavaScript bundles. The Phone app CI job runs both after a clean install.
- Installed builds handle `obhl://game/428` and the preview, live and recap path variants. Substitute a real game ID. Expo Go uses its own development URL. Verify the registered scheme with an installed development build.

Push alerts, shift responses and official scoring remain future work.
