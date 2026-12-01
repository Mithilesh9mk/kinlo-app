/**
 * Run with: npx tsx --test tests/invite-message.test.ts
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { inviteForOwedMessage } from '../lib/inviteMessage';
import { getAppDownloadUrl, PREVIEW_APK_URL } from '../lib/appLinks';

test('download url defaults to the preview APK and honours the config value', () => {
  delete process.env.EXPO_PUBLIC_KINLO_DOWNLOAD_URL;
  assert.equal(getAppDownloadUrl(), PREVIEW_APK_URL);
  process.env.EXPO_PUBLIC_KINLO_DOWNLOAD_URL = 'http://insecure.example';
  assert.equal(getAppDownloadUrl(), PREVIEW_APK_URL);
  process.env.EXPO_PUBLIC_KINLO_DOWNLOAD_URL = 'https://play.google.com/store/apps/details?id=x';
  assert.equal(getAppDownloadUrl(), 'https://play.google.com/store/apps/details?id=x');
  delete process.env.EXPO_PUBLIC_KINLO_DOWNLOAD_URL;
});

test('message names the friend, the amount and both links', () => {
  const m = inviteForOwedMessage('Asha Rao', 420, 'https://x/invite/abc', 'https://dl');
  assert.match(m, /^Hi Asha, /);
  assert.match(m, /₹420\.00/);
  assert.match(m, /https:\/\/dl/);
  assert.match(m, /https:\/\/x\/invite\/abc/);
});

test('message without amount or connect link still works', () => {
  const m = inviteForOwedMessage(null, 0, null, 'https://dl');
  assert.ok(!/₹/.test(m));
  assert.match(m, /https:\/\/dl/);
  assert.ok(!/connect with me/.test(m));
});
