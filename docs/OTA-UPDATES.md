# Kinlo OTA updates: log and rollback

Preview updates published with EAS Update. Newest first. Production has never received one of these.


## 2026-12-04: Split-share switch in settings (off by default), hint, smoother settings sheet (PR #68)

- Update group: `5d8214ef-1a87-429a-908d-dcbe360b13c8`
  ([dashboard](https://expo.dev/accounts/mithilesh9/projects/kinlo/updates/5d8214ef-1a87-429a-908d-dcbe360b13c8))
- Channel/branch: `preview`, platform android, runtime `2e1dcc0aaeee21cd07d3ac0df696b1ac835808ac` (SMS preview APK; fingerprint checked before publish).
- Built from master commit `89a0679` in a temporary LF clone (deleted after), with `KINLO_SMS=1` and the full `app.json`. Sonnet review first: no blockers. 325 tests passed (7 todo) and `tsc` was clean.
- Note: another session had published PR 68 a minute earlier as `a69a8bdb-09c0-42c8-abf1-3ff175aa3abd`. This update repeats it from master, so the two carry the same change.
- Rollback target (to undo the switch): `94feca5d-042e-4779-9faf-d6838b5467d4` (PRs #65-#67).

```powershell
npx eas-cli update:republish --group 94feca5d-042e-4779-9faf-d6838b5467d4 --destination-branch preview --non-interactive
```

## 2026-12-04: Personal Spending this-month list, filters, All expenses page, split share popup; Statement filter and sort (PRs #65-#67)

- Update group: `94feca5d-042e-4779-9faf-d6838b5467d4`
  ([dashboard](https://expo.dev/accounts/mithilesh9/projects/kinlo/updates/94feca5d-042e-4779-9faf-d6838b5467d4))
- Channel/branch: `preview`, platform android, runtime `2e1dcc0aaeee21cd07d3ac0df696b1ac835808ac` (SMS preview APK; fingerprint checked before publish).
- Built from master commit `863b4c9` in a temporary LF clone (deleted after), with `KINLO_SMS=1` and the full `app.json`. Sonnet review first: no blockers. 322 tests passed (7 todo) and `tsc` was clean.
- Known gap: personal + split share equals the budget's spent figure only when the budget starts on the 1st and the card is on Month.
- Rollback target: `eab54411-7159-4009-bd53-c5c8302b61fc` (PR #63 spend question card).

```powershell
npx eas-cli update:republish --group eab54411-7159-4009-bd53-c5c8302b61fc --destination-branch preview --non-interactive
```

## 2026-12-04: "Thinking of spending something today?" card with Calculate, below At this pace (PR #63)

- Update group: `eab54411-7159-4009-bd53-c5c8302b61fc`
  ([dashboard](https://expo.dev/accounts/mithilesh9/projects/kinlo/updates/eab54411-7159-4009-bd53-c5c8302b61fc))
- Channel/branch: `preview`, platform android, runtime `2e1dcc0aaeee21cd07d3ac0df696b1ac835808ac` (SMS preview APK; fingerprint checked before publish).
- Built from master commit `f416db2` in a temporary LF clone (deleted after), with `KINLO_SMS=1` and the full `app.json`. 305 tests passed (7 todo) and `tsc` was clean.
- Rollback target: `0b2a3ff1-85aa-45b9-b6d4-51698a518c71` (PRs #60, #62 live From tomorrow).

```powershell
npx eas-cli update:republish --group 0b2a3ff1-85aa-45b9-b6d4-51698a518c71 --destination-branch preview --non-interactive
```

## 2026-12-04: Live daily budget and From tomorrow on the card and budget page (PRs #60, #62)

- Update group: `0b2a3ff1-85aa-45b9-b6d4-51698a518c71`
  ([dashboard](https://expo.dev/accounts/mithilesh9/projects/kinlo/updates/0b2a3ff1-85aa-45b9-b6d4-51698a518c71))
- Channel/branch: `preview`, platform android, runtime `2e1dcc0aaeee21cd07d3ac0df696b1ac835808ac` (SMS preview APK; fingerprint checked before publish).
- Built from master commit `5eade69` in a temporary LF clone (deleted after), with `KINLO_SMS=1` and the full `app.json`. Reviewed with Sonnet first: PR #60 alone was held because its From tomorrow equalled the daily budget while under budget; PR #62 fixed that and its own review found no blockers. 305 tests passed (7 todo) and `tsc` was clean.
- Rollback target: `2db0ca18-2689-4e59-b09e-84c2002a4701` (PR #59 daily budget and left today).

```powershell
npx eas-cli update:republish --group 2db0ca18-2689-4e59-b09e-84c2002a4701 --destination-branch preview --non-interactive
```

## 2026-12-04: Daily budget and left today on the card and budget page (PR #59, not yet merged)

- Update group: `2db0ca18-2689-4e59-b09e-84c2002a4701`
  ([dashboard](https://expo.dev/accounts/mithilesh9/projects/kinlo/updates/2db0ca18-2689-4e59-b09e-84c2002a4701))
- Channel/branch: `preview`, platform android, runtime `2e1dcc0aaeee21cd07d3ac0df696b1ac835808ac` (SMS preview APK; fingerprint checked before publish).
- Built from PR #59 head `17876e3` (one commit on top of master `adecfb8`) in a temporary LF clone (deleted after), with `KINLO_SMS=1` and the full `app.json`. Published at the owner's request before merging. 302 tests passed (7 todo) and `tsc` was clean.
- Rollback target: `f63275c0-c009-46c4-b7be-f7cfd34240e9` (Personal Spending redesign, PRs #53-#57).

```powershell
npx eas-cli update:republish --group f63275c0-c009-46c4-b7be-f7cfd34240e9 --destination-branch preview --non-interactive
```

## 2026-12-04: Personal Spending redesign (PRs #53-#57)

- Update group: `f63275c0-c009-46c4-b7be-f7cfd34240e9`
  ([dashboard](https://expo.dev/accounts/mithilesh9/projects/kinlo/updates/f63275c0-c009-46c4-b7be-f7cfd34240e9))
- Channel/branch: `preview`, platform android, runtime `2e1dcc0aaeee21cd07d3ac0df696b1ac835808ac` (the SMS preview APK, build profile `preview-sms`, build `c6882e92`; fingerprint checked before publish).
- Built from master commit `adecfb8` in a temporary LF clone (deleted after), with `KINLO_SMS=1` set. 302 tests passed (7 todo) and `tsc` was clean.
- No `app.json` omission this time: the SMS APK was built with `versionCode` and `blockedPermissions` in `app.json`, so the full file matches its runtime. Leaving them out gives `5e20fb17`, which would not reach that APK.
- Rollback target: `1fd39b42-5cee-4e1f-ad95-0e926df84ea1` (Auto-add setting, payee categories, UX review fixes; the latest update on this runtime just before this one).

```powershell
npx eas-cli update:republish --group 1fd39b42-5cee-4e1f-ad95-0e926df84ea1 --destination-branch preview --non-interactive
```

## 2026-12-04: Auto-add, payee categories, UX review fixes (PRs #49, #50, #51, #52)

- Update group: `1fd39b42-5cee-4e1f-ad95-0e926df84ea1`
  ([dashboard](https://expo.dev/accounts/mithilesh9/projects/kinlo/updates/1fd39b42-5cee-4e1f-ad95-0e926df84ea1))
- Channel/branch: `preview`, platform android, runtime `2e1dcc0aaeee21cd07d3ac0df696b1ac835808ac` (the SMS capture APK). JS only.
- Built from master commit `5b7fd56` in a temporary LF clone (deleted after), `app.json` exactly as committed. 266 tests passed (7 todo) and `tsc` was clean.
- Contents: optional "Add payments automatically" (off by default, review list, Remove, Split instead, one-time "Kinlo added N payments" line), payee-name categories with learning and a one-tap picker, Budget and SMS screen fixes from the UX review, retitled "Let Kinlo suggest your UPI payments".
- Rollback target: `56e8c03c-324f-42f9-ad71-29438ad9d7bd` (Add all as mine).

```powershell
npx eas-cli update:republish --group 56e8c03c-324f-42f9-ad71-29438ad9d7bd --destination-branch preview --non-interactive
```

## 2026-12-04: Add all as mine on Payments to add (PR #48)

- Update group: `56e8c03c-324f-42f9-ad71-29438ad9d7bd`
  ([dashboard](https://expo.dev/accounts/mithilesh9/projects/kinlo/updates/56e8c03c-324f-42f9-ad71-29438ad9d7bd))
- Channel/branch: `preview`, platform android, runtime `2e1dcc0aaeee21cd07d3ac0df696b1ac835808ac` (the SMS capture APK, EAS build `c6882e92-34a2-4ab8-9c22-c083e0d3ac19`). JS only.
- Built from master commit `82d1a90` in a temporary LF clone (deleted after), with `app.json` exactly as committed: the SMS APK was built that way, so the old publish-only omission of `versionCode`/`blockedPermissions` would give the wrong runtime (`5e20fb17...`). 253 tests passed (7 todo) and `tsc` was clean.
- Phones on the older APK (runtime `be3b6cf6...`) do not receive it.
- Rollback: there is no earlier update for this runtime, since the APK already contains everything up to PR #47. To pull this update, publish a new update from master `f12fb0f` (before PR #48) to `preview` with `app.json` as committed.

## 2026-12-04: Monthly budget in Personal Spending (PRs #37, #38, #39, #41)

- Update group: `137c92c1-ffbf-4c3a-9686-0cdf48f0cf85`
  ([dashboard](https://expo.dev/accounts/mithilesh9/projects/kinlo/updates/137c92c1-ffbf-4c3a-9686-0cdf48f0cf85))
- Channel/branch: `preview`, platform android, runtime `be3b6cf6b59a7e9cda32282114075e26b88bafb0` (fingerprint checked). JS only, no native changes.
- Built from master commit `4042f12` in a temporary LF clone (deleted after), with the usual publish-only `app.json` omission. 185 tests passed (7 todo) and `tsc` was clean.
- Database: migration 0076 was already applied to the live Kinlo database before this publish.
- Rollback target: `a8a7ff86-2c13-4865-9058-22d23298cb2f` (PR #33 tab bar above the navigation bar).

```powershell
npx eas-cli update:republish --group a8a7ff86-2c13-4865-9058-22d23298cb2f --destination-branch preview --non-interactive
```

## 2026-12-02: Tab bar lifted above the phone's navigation bar (PR #33)

- Update group: `a8a7ff86-2c13-4865-9058-22d23298cb2f`
  ([dashboard](https://expo.dev/accounts/mithilesh9/projects/kinlo/updates/a8a7ff86-2c13-4865-9058-22d23298cb2f))
- Channel/branch: `preview`, platform android, runtime `be3b6cf6b59a7e9cda32282114075e26b88bafb0` (fingerprint checked).
- Built from master commit `69e5708` in a temporary LF clone (deleted after), with the usual publish-only `app.json` omission. 166 tests passed and `tsc` was clean.
- Rollback target: `b59cb5b3-b998-4706-8522-c25bf84f9cf1` (PR #31 faster screen loads).

```powershell
npx eas-cli update:republish --group b59cb5b3-b998-4706-8522-c25bf84f9cf1 --destination-branch preview --non-interactive
```

## 2026-12-02: Faster screen loads, history and balance refreshes (PR #31)

- Update group: `b59cb5b3-b998-4706-8522-c25bf84f9cf1`
  ([dashboard](https://expo.dev/accounts/mithilesh9/projects/kinlo/updates/b59cb5b3-b998-4706-8522-c25bf84f9cf1))
- Channel/branch: `preview`, platform android, runtime `be3b6cf6b59a7e9cda32282114075e26b88bafb0` (fingerprint checked).
- Built from master commit `53073c9` (includes PR #30) in a temporary LF clone (deleted after), with the usual publish-only `app.json` omission. 166 tests passed and `tsc` was clean.
- Rollback target: `c810716f-d1ec-4ba9-91e1-c01f92e2aba1` (PR #30 Add expense save edge cases, the preview update live just before this one).

```powershell
npx eas-cli update:republish --group c810716f-d1ec-4ba9-91e1-c01f92e2aba1 --destination-branch preview --non-interactive
```

## 2026-12-01: Tab bar back to translucent look, includes Sprout page (PR #20 + #21)

- Update group: `7b6c7481-596e-414b-bf6e-f3b2d3fe674a`
  ([dashboard](https://expo.dev/accounts/mithilesh9/projects/kinlo/updates/7b6c7481-596e-414b-bf6e-f3b2d3fe674a))
- Channel/branch: `preview`, platform android, runtime `be3b6cf6b59a7e9cda32282114075e26b88bafb0` (fingerprint checked). Commit `d3bea41`.
- Rollback target: `7d798bc3-a2dd-4a78-8a6f-1f53e52f5b2c` (Sprout page).

## 2026-12-01: Sprout page redesign (PR #21, includes PR #20 b538ece)

- Update group: `7d798bc3-a2dd-4a78-8a6f-1f53e52f5b2c`
  ([dashboard](https://expo.dev/accounts/mithilesh9/projects/kinlo/updates/7d798bc3-a2dd-4a78-8a6f-1f53e52f5b2c))
- Channel/branch: `preview`, platform android, runtime `be3b6cf6b59a7e9cda32282114075e26b88bafb0`.
- Built from commit `1ea4416` in a temporary LF worktree (deleted after), with the usual publish-only `app.json` omission. 136 tests passed and `tsc` was clean. This eas-cli needs `--environment preview`.
- Rollback target: `3f121e7b-ce2a-458b-a41f-cf619a7e1458` (PR #20 Settle Up menu).

```powershell
npx eas-cli update:republish --group 3f121e7b-ce2a-458b-a41f-cf619a7e1458 --destination-branch preview --non-interactive
```

## 2026-12-01: Settle Up always on Home, + menu, Profile balance card back (PR #20)

- Update group: `3f121e7b-ce2a-458b-a41f-cf619a7e1458`
  ([dashboard](https://expo.dev/accounts/mithilesh9/projects/kinlo/updates/3f121e7b-ce2a-458b-a41f-cf619a7e1458))
- Channel/branch: `preview`, platform android, runtime `be3b6cf6b59a7e9cda32282114075e26b88bafb0` (fingerprint checked). Commit `b538ece`.
- Rollback target: `4c12fd9a-fd77-4750-98ba-5c90b5a04f7c` (circles).

## 2026-12-01: Circles cards back (smaller), what a circle is (PR #20)

- Update group: `4c12fd9a-fd77-4750-98ba-5c90b5a04f7c`
  ([dashboard](https://expo.dev/accounts/mithilesh9/projects/kinlo/updates/4c12fd9a-fd77-4750-98ba-5c90b5a04f7c))
- Channel/branch: `preview`, platform android, runtime `be3b6cf6b59a7e9cda32282114075e26b88bafb0` (fingerprint checked). Commit `a13971e`.
- Rollback target: `42aa3538-5d2d-45d8-a6ee-559c903bf049` (batches B+C).

## 2026-12-01: Audit batches B+C: settle labels, balance-first circle, finish-joining card, opaque tab bar (PR #20)

- Update group: `42aa3538-5d2d-45d8-a6ee-559c903bf049`
  ([dashboard](https://expo.dev/accounts/mithilesh9/projects/kinlo/updates/42aa3538-5d2d-45d8-a6ee-559c903bf049))
- Channel/branch: `preview`, platform android, runtime `be3b6cf6b59a7e9cda32282114075e26b88bafb0` (fingerprint checked before publish).
- Built from commit `869ac33` in a temporary LF worktree, publish-only `app.json` omission. tsc clean, 129 tests passed.
- Rollback target: `652b100c-92a7-489b-a801-e609c26f6347` (batch A).

```powershell
npx eas-cli update:republish --group 652b100c-92a7-489b-a801-e609c26f6347 --destination-branch preview --non-interactive
```

## 2026-12-01: Audit batch A: checklist, Gold coupon path, empty circle, invite dead end, calm milestones (PR #20)

- Update group: `652b100c-92a7-489b-a801-e609c26f6347`
  ([dashboard](https://expo.dev/accounts/mithilesh9/projects/kinlo/updates/652b100c-92a7-489b-a801-e609c26f6347))
- Channel/branch: `preview`, platform android, runtime `be3b6cf6b59a7e9cda32282114075e26b88bafb0`.
- Built from commit `14e7089` in a temporary worktree (deleted after), with the usual publish-only `app.json` omission. The worktree must have LF line endings: a CRLF checkout changed the fingerprint to `895338de` and would not reach installed phones.
- Rollback target: `5de2a6c2-d347-402b-b07b-0ac54c0e309d` (PR #16 cumulative).

```powershell
npx eas-cli update:republish --group 5de2a6c2-d347-402b-b07b-0ac54c0e309d --destination-branch preview --non-interactive
```

## 2026-12-01: Home card order: friends strip, balance, Sprout (PR #17, stacked on #15)

- Update group: `5db4fcc8-9f4f-47eb-a6e5-a8ca33718167`
  ([dashboard](https://expo.dev/accounts/mithilesh9/projects/kinlo/updates/5db4fcc8-9f4f-47eb-a6e5-a8ca33718167))
- Channel/branch: `preview`, platform android, runtime `be3b6cf6b59a7e9cda32282114075e26b88bafb0`.
- Built from commit `e0bd1c2` in `Kinlo/kinlo-ota` (same temporary, uncommitted `app.json` edit as the previous entry). tsc clean, 126 tests passed.
- Rollback target: `e1a9852d-24b0-4f94-b546-b64f59a0efd9` (PR #15).

```powershell
npx eas-cli update:republish --group e1a9852d-24b0-4f94-b546-b64f59a0efd9 --destination-branch preview --non-interactive
```

## 2026-12-01: Reminder opens Add expense, invite with amount owed, balance detail sheet (PR #15, includes #14)

- Update group: `e1a9852d-24b0-4f94-b546-b64f59a0efd9`
  ([dashboard](https://expo.dev/accounts/mithilesh9/projects/kinlo/updates/e1a9852d-24b0-4f94-b546-b64f59a0efd9))
- Channel/branch: `preview`, platform android, runtime `be3b6cf6b59a7e9cda32282114075e26b88bafb0` (matches the installed preview APK).
- Built from commit `a8bf0ce` (head of PR #15, stacked on #14) in `Kinlo/kinlo-ota`. `npx tsc --noEmit` clean, 126 tests passed.
- To match the installed build's runtime, `versionCode` and `blockedPermissions` were removed from `app.json` in the working copy for the publish only, then reverted (not committed).
- Rollback target: PR #14 update `c763ef26-862f-4c2e-bb7b-5eec089751c7` (published just before this one). Older: PR #12 `41df93a3-e0a3-4d12-ae55-bfb8d7ddf005`.

```powershell
npx eas-cli update:republish --group c763ef26-862f-4c2e-bb7b-5eec089751c7 --destination-branch preview --non-interactive
```

Note: a 10 PM reminder already scheduled on a phone keeps its old text and tap target until the app next re-plans it (it re-plans on each Sprout refresh).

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
