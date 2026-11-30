# Kinlo OTA updates: log and rollback

Preview updates published with EAS Update. Newest first. Production has never received one of these.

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
