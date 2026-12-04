/**
 * Adds the READ_SMS permission to the Android manifest, and only when the
 * build is made with KINLO_SMS=1 (the "preview-sms" EAS profile).
 *
 * Why a flag: Google Play only allows READ_SMS for approved apps. Keeping it
 * behind a flag means the same code can ship a store build without the
 * permission (SMS capture hides itself, see lib/sms/native.ts) while the
 * permission declaration is under review.
 *
 * Only READ_SMS is ever added. Never RECEIVE_SMS, SEND_SMS or READ_PHONE_STATE.
 */
const { withAndroidManifest } = require('@expo/config-plugins');

const READ_SMS = 'android.permission.READ_SMS';

module.exports = function withKinloSms(config) {
  if (process.env.KINLO_SMS !== '1') return config;
  return withAndroidManifest(config, (cfg) => {
    const manifest = cfg.modResults.manifest;
    const perms = manifest['uses-permission'] || (manifest['uses-permission'] = []);
    if (!perms.some((p) => p.$ && p.$['android:name'] === READ_SMS)) {
      perms.push({ $: { 'android:name': READ_SMS } });
    }
    return cfg;
  });
};
