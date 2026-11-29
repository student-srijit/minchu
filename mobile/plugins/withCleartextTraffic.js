// Lets the release build talk to a Minchu engine over plain http:// on the local network
// (a laptop at http://192.168.x.x:8000). Remove this plugin once the engine is served over https.
const { withAndroidManifest } = require("expo/config-plugins");

module.exports = function withCleartextTraffic(config) {
  return withAndroidManifest(config, (cfg) => {
    cfg.modResults.manifest.application[0].$["android:usesCleartextTraffic"] = "true";
    return cfg;
  });
};
