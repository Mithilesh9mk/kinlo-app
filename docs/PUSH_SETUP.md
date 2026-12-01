# Push notification setup (owner steps)

Status on 1 Dec 2026: push is NOT live. The `push-notify` edge function and the rate-limit DB function are deployed, but 0 of 20 users have a `users.push_token`. Root cause: the Android build has no FCM credentials (no `googleServicesFile` in `app.json`), so `getExpoPushTokenAsync` throws and no token is ever saved. The client now logs this and records the last outcome on the device (`lib/pushStatus.ts`), but only you can create the credentials.

Do not claim push in the Play Store listing until step 7 passes.

## What you need

- A Google account that will own the Firebase project.
- Expo account access for the Kinlo project (`eas login`).
- The Android package name: `com.kinlo.app`.

## Steps

1. Create a Firebase project
   - Go to https://console.firebase.google.com and click Add project. Name it "Kinlo". Analytics can stay off.
2. Add the Android app
   - In the project, Add app, Android. Package name: `com.kinlo.app` (must match `android.package` in `app.json` exactly).
   - Download `google-services.json` and place it in the repo root, next to `app.json`.
   - Do NOT commit it if the repo is public. Check `.gitignore`. EAS can take it as a file secret instead: `eas secret:create --scope project --name GOOGLE_SERVICES_JSON --type file --value ./google-services.json` and then point `app.json` at it through `app.config.js` using `process.env.GOOGLE_SERVICES_JSON`. The simple path below assumes the file is in the repo.
3. Create the FCM v1 service account key
   - Firebase console, Project settings, Service accounts, Generate new private key. This downloads a JSON file. Keep it private. Never commit it.
4. Upload the key to EAS
   - Run `eas credentials`, choose Android, the production profile (and `preview` if you build previews), then Google Service Account, Manage your Google Service Account Key for Push Notifications (FCM V1), Set up a Google Service Account Key, and select the JSON from step 3.
5. Point the app at `google-services.json`
   - Only after the file exists in the repo root, add to the `android` block of `app.json`:
     `"googleServicesFile": "./google-services.json"`
   - If you add the line before the file exists, the build fails.
6. Rebuild the APK
   - `eas build --platform android --profile preview` (or your production profile). This is a native change, so an OTA update is not enough. Install the new build on a real phone (push does not work on emulators).
   - Sign in, finish onboarding, and allow notifications when asked. The app registers on every launch when permission is already granted, so an existing user only needs to open the app once on the new build.
7. Verify
   - In the Supabase SQL editor:
     `select count(*) as with_token from public.users where push_token is not null;`
     The count should go up from 0 after step 6. A token looks like `ExponentPushToken[...]`.
   - Then add an expense with a second test account and check that the push arrives.
   - If the count stays 0, open the app with the phone connected (`adb logcat | grep -i "push token"`) and read the error. On the device, the last result is also stored under the key `@kinlo/push/status` (states: registered, no-permission, revoked, error).

## Behaviour to expect after this is live

- The app never asks for notification permission on a cold start. The prompt appears in onboarding (permissions screen), or at the one-time moment after a first logged expense while a balance is open (the 10 PM settle-up reminder).
- If a user later turns notifications off in phone settings, the next launch clears their `push_token`.
- The 10 PM settle-up reminder is a local notification. It does not need Firebase and works today. Pushes for new expenses and payments are the part that needs the steps above.

## Not changed

- `docs/PLAY_STORE_LISTING.md` still treats push as not live. Update it only after step 7 passes.
