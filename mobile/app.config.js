// app.json is the public demo. The beta and store apps sign in to the real league, and each installs
// beside the others.
const variants = {
  beta: { name: 'OBHL Beta', id: 'org.oldbuzzardleague.obhl.beta' },
  // The stores never allow this ID to change once the app is published.
  store: { name: 'OBHL', id: 'org.oldbuzzardleague.obhl', version: '1.0.0' },
};

module.exports = ({ config }) => {
  const name = process.env.OBHL_VARIANT;
  if (!name) return config;
  const variant = variants[name];
  if (!variant) throw new Error(`Unknown OBHL_VARIANT "${name}".`);
  // Without a gateway the app quietly shows fictional data, which must never ship to members.
  if (
    process.env.EXPO_PUBLIC_OBHL_DEMO === '1' ||
    !/^https:\/\/[^/]+\/api\/v1$/.test(process.env.EXPO_PUBLIC_API_BASE_URL || '')
  )
    throw new Error(`The ${name} app needs EXPO_PUBLIC_API_BASE_URL set to an https gateway ending in /api/v1.`);
  return {
    ...config,
    name: variant.name,
    version: variant.version || config.version,
    ios: {
      ...config.ios,
      bundleIdentifier: variant.id,
      // The app only uses the phone's own HTTPS, so Apple needs no encryption paperwork.
      config: { ...config.ios.config, usesNonExemptEncryption: false },
    },
    android: { ...config.android, package: variant.id },
  };
};
