const { execFileSync } = require('node:child_process');

// Keep the public preview independent of each maintainer's local gateway settings.
execFileSync(
  process.execPath,
  [require.resolve('expo/bin/cli'), 'export', '-p', 'web', '--output-dir', 'dist/preview'],
  {
    stdio: 'inherit',
    env: {
      ...process.env,
      EXPO_NO_DOTENV: '1',
      EXPO_PUBLIC_API_BASE_URL: '',
      EXPO_PUBLIC_OBHL_DEMO: '1',
    },
  },
);
