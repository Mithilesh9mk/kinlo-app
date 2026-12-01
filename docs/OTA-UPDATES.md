# Kinlo OTA updates: log and rollback

Preview updates published with EAS Update. Newest first. Production has never received one of these.

## 2026-12-01: Settle-up streak, calm Sprout, own 10 PM reminder toggle (PR #14)

- Update group: `c763ef26-862f-4c2e-bb7b-5eec089751c7`
  ([dashboard](https://expo.dev/accounts/mithilesh9/projects/kinlo/updates/c763ef26-862f-4c2e-bb7b-5eec089751c7))
- Channel/branch: `preview`, platform android, runtime fingerprint `be3b6cf6` (same as the preview APK).
- Built from commit `9a914a0` (head of PR #14). `android.versionCode` and `android.blockedPermissions` were left out of
  `app.json` only during the publish (never committed) so the fingerprint matches the installed APK. A new preview APK
  built from master makes the permission removals real.
- Rollback target: the 30 Nov update below.

```powershell
npx eas-cli update:republish --group 41df93a3-e0a3-4d12-ae55-bfb8d7ddf005 --destination-branch preview --non-interactive
```

Push itself still needs the Firebase rebuild (`docs/PUSH_SETUP.md`).

## 2026-11-30: Sprout habit loop and 10 PM streak reminder (PR #12)

- Update group: `41df93a3-e0a3-4d12-ae55-bfb8d7ddf005`
  ([dashboard](https://expo.dev/accounts/mithilesh9/projects/kinlo/updates/41df93a3-e0a3-4d12-ae55-bfb8d7ddf005))
- Channel/branch: `preview`, platform android, `fingerprint` runtime (matches the preview APK on the owner's phone).
- Built from commit `0acf34d` (head of PR #12, branch `claude/project-thread-mpiafz`) in a clean worktree on the
  owner's laptop (`Kinlo/kinlo-ota`), not the main clone. 120 tests passed and `npx tsc --noEmit` was clean before publishing.
- Rollback target: the previous preview update, published 24 Nov 2026. Its group id is not recorded in the repo; get it with:

```powershell
npx eas-cli update:list --branch preview --non-interactive
```

Roll back (from the repo root), using that 24 Nov group id:

```powershell
npx eas-cli update:republish --group <24-Nov-group-id> --destination-branch preview --non-interactive
```

(`--branch` cannot be combined with `--group`; use `--destination-branch`.)

Note: the 10 PM reminder schedules a local notification on the phone. After a rollback, a reminder already scheduled
may still fire once, because the older JS does not know to cancel it.
