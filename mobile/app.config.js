// app.json is the config; this file only adjusts it for builds that are installed without a paid
// Apple Developer account (STEMBEAT_SIDELOAD=1, see .github/workflows/ios-build.yml).
// A free Apple ID cannot sign the «Sign in with Apple» capability, so that build leaves it out and
// the app signs in with Apple through the web page instead (see isAppleNativeAvailable in lib/auth).
const { withEntitlementsPlist } = require('expo/config-plugins');

module.exports = ({ config }) => {
  const sideload = process.env.STEMBEAT_SIDELOAD === '1';
  if (!sideload) return config;
  const out = {
    ...config,
    ios: { ...config.ios, usesAppleSignIn: false },
    plugins: (config.plugins ?? []).filter(
      (p) => (Array.isArray(p) ? p[0] : p) !== 'expo-apple-authentication',
    ),
    extra: { ...config.extra, sideload: true },
  };
  // Some modules still add the capability on their own; drop it last.
  return withEntitlementsPlist(out, (c) => {
    delete c.modResults['com.apple.developer.applesignin'];
    return c;
  });
};
