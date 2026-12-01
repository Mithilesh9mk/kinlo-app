# Play Store readiness gaps (1 Dec 2026)

Found by reading the code on the Kinlo branch stack (#14 to #16 plus this one). Nothing here changes production. Run `node website/tools/store-readiness.mjs` for the live status of the config items.

## Domain day: exactly what to fill

| What | Where | Value |
| :--- | :--- | :--- |
| Studio email | `lib/legal.ts` `STUDIO_EMAIL` | `hello@tummytimestudio.com`, only after the mailbox receives mail |
| Web links on | `lib/legal.ts` `WEBSITE_LIVE` | `true` once the site answers |
| Parent links | `lib/legal.ts` `PARENT_SITE_URL` | `https://tummytimestudio.com` once its privacy.html and terms.html are live |
| Site address | `lib/legal.ts` `PUBLIC_WEBSITE_URL` | Change only if not `https://kinlo.tummytimestudio.com` |
| Download link for invites | env `EXPO_PUBLIC_KINLO_DOWNLOAD_URL` | The Play store page, after launch (`lib/appLinks.ts`) |
| Regenerate site | `node website/tools/generate-legal.mjs` | After the edits above, then redeploy |

Privacy URL, deletion URL and terms URL derive from `PUBLIC_WEBSITE_URL`. `CONTACT_MAILTO` derives from `STUDIO_EMAIL`. No other file holds a domain.

## Other gaps

| Gap | Detail | Action |
| :--- | :--- | :--- |
| Push not live | No `googleServicesFile` in `app.json`; 0 users have a push token | Follow `docs/PUSH_SETUP.md`. Listing already avoids push claims |
| Data safety | Answers drafted in `DATA_SAFETY_AND_PRIVACY_LABELS.md` | Confirm the AI-vendor "sharing" question (Anthropic, Google terms) before submitting |
| Merged manifest unchecked | POST_NOTIFICATIONS and library permissions only show in the built AAB | Build with `eas build -p android --profile production`, dump permissions, compare |
| versionCode | `1`, `appVersionSource: local` | Raise on every Play upload |
| Build type | `production` profile has no `buildType`, so it builds an AAB, which Play needs | None |
| iOS camera text | `app.json` `cameraPermission` says photograph a receipt, the app never opens the camera | Remove before any iOS build |
| Orphan and dev screens | `app/onboarding/sync.tsx`, `app/dev/` are in `app/` | Confirm the dev route is not reachable in production |
| Store screenshots | Show test data ("Ok", "Small testing") | Retake with clean data |
| Google sign-in | Not verified on a clean install | Test on the production build; keep `kinlo://` in Supabase redirect URLs |
| Stale docs | README mentions Apple/Google availability | Refresh at launch |
