# OBHL phone preview

A React Native / Expo starter for iPhone and Android. **Home** shows league news and game highlights. **Games** lists the schedule and final scores. Both use League → Session selectors and pull-to-refresh. The preview is read-only. [Architecture, member flows and release plan](../arch/phone-app.md)

## Try it on a phone

From this worktree, use Node 24 and keep the phone and computer on the same Wi-Fi.

```sh
cd mobile
npm ci
npm start
```

Scan the terminal QR code with the iPhone Camera or the Android Expo Go scanner. Use an Expo Go version compatible with the SDK in [package.json](package.json), or a matching development build. [Expo device instructions](https://docs.expo.dev/get-started/start-developing/)

The **DEMO** label means the app uses fictional games and notices bundled with the app. Switch C to D in Winter. The arena notice stays and the team notice changes. Pick B to see the empty schedule, then C → Summer for a final score.

## Connect to the multi-league gateway

Set `EXPO_PUBLIC_API_BASE_URL` in an ignored `mobile/.env.local` to a reachable gateway URL ending in `/api/v1`. Restart Metro and reload. For the local review stack, an iOS simulator can use `http://127.0.0.1:19000/api/v1`. Android Emulator uses `10.0.2.2` for the host. On a physical phone use a reachable HTTPS development gateway. Loopback on a phone refers to the phone itself. Public Expo settings are bundled with the app.

The preview loads public data whenever that URL is set. A failed request shows Retry. Remove the setting and restart Metro to restore the demo. Sign-in, personal schedules, push and game edits are planned.

## Local checks

```sh
npm test
npm run bundle
```

The tests cover league changes, empty leagues, Central time, scores, announcement text and request failures. The export produces iOS and Android JavaScript bundles under ignored `dist/`. Keep the sibling `frontend/src/utils` directory available to Metro. It provides the same selection and time helpers the website uses.
