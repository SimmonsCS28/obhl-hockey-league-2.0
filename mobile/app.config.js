// app.json is the public demo. The beta signs in to the real league and installs beside it.
module.exports = ({ config }) => {
  if (process.env.OBHL_VARIANT !== 'beta') return config;
  // Without a gateway the app quietly shows fictional data, which must never ship as the beta.
  if (
    process.env.EXPO_PUBLIC_OBHL_DEMO === '1' ||
    !/^https:\/\/[^/]+\/api\/v1$/.test(process.env.EXPO_PUBLIC_API_BASE_URL || '')
  )
    throw new Error('The beta needs EXPO_PUBLIC_API_BASE_URL set to an https gateway ending in /api/v1.');
  const id = 'org.oldbuzzardleague.obhl.beta';
  return {
    ...config,
    name: 'OBHL Beta',
    ios: { ...config.ios, bundleIdentifier: id },
    android: { ...config.android, package: id },
  };
};
