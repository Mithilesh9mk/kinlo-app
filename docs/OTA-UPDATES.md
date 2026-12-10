# Kinlo OTA updates: log and rollback

Preview updates published with EAS Update. Newest first. Production has never received one of these.

Entries for 1 to 2 Dec marked "Test and `tsc` results were not recorded" were added on 4 Dec from the EAS dashboard (group id, commit, time, runtime) and git history. Expo marks each of their commits as built from a working tree with local changes, consistent with the usual publish-only `app.json` omission. Rollback targets are the update published just before on the `preview` branch.


## 2026-12-05: Soft-lift card and budget period, for the new APK (PRs #75, #77)

- Update group: `ae67967e-f318-426c-b17c-619c13d759b1`
  ([dashboard](https://expo.dev/accounts/mithilesh9/projects/kinlo/updates/ae67967e-f318-426c-b17c-619c13d759b1))
- Channel/branch: `preview`, platform android, runtime `4b2d3f71ebb486e813dde25ee30aac3dfdfb674a`: the new SMS preview APK (EAS build `cc55df54-3409-4ca6-8897-cef62d117907`, commit `555a33c`, includes PR #70's widget). JS only.
- Built from master `9230c81` in a temporary LF clone, `app.json` exactly as committed. The local fingerprint matched the APK runtime this time, so nothing was pinned. `tsc` was clean. Tests were not run. Not checked on a device.
- Why this exists: the two entries below targeted the OLD APK (runtime `2e1dcc0a...`), so a phone on the new APK never received them.
- Rollback: there is no earlier update for this runtime. To pull it, publish master `555a33c` (the APK's own commit) to `preview`.

## 2026-12-05: Personal Spending card soft lift (PR #77)

- Update group: `c4bc05c1-2839-4df8-83a5-5a2f6dd18636`
  ([dashboard](https://expo.dev/accounts/mithilesh9/projects/kinlo/updates/c4bc05c1-2839-4df8-83a5-5a2f6dd18636))
- Channel/branch: `preview`, platform android, runtime `2e1dcc0aaeee21cd07d3ac0df696b1ac835808ac` (SMS preview APK). JS only.
- NOT built from master. Same base as the entries below: `89a0679` plus PR #71, PR #75 and PR #77 (cream card with sage rim, amber label pill, replacing the amber slab), in the temporary LF clone, with `runtimeVersion` pinned in the uncommitted `app.json`. PR #70's JS is still not included.
- `tsc` was clean. Tests were not re-run for this change (budget tests passed for PR #75). Not checked on a device.
- Rollback target: `d1a23ed8-702f-499b-8b66-6018436da1ce` (PR #75 budget period).

```powershell
npx eas-cli update:republish --group d1a23ed8-702f-499b-8b66-6018436da1ce --destination-branch preview --non-interactive
```

## 2026-12-05: Personal Spending card follows the budget period (PR #75)

- Update group: `d1a23ed8-702f-499b-8b66-6018436da1ce`
  ([dashboard](https://expo.dev/accounts/mithilesh9/projects/kinlo/updates/d1a23ed8-702f-499b-8b66-6018436da1ce))
- Channel/branch: `preview`, platform android, runtime `2e1dcc0aaeee21cd07d3ac0df696b1ac835808ac` (SMS preview APK). JS only.
- NOT built from master. Same base as the entry below: `89a0679` plus the PR #71 card change plus the PR #75 change (card total uses the budget start day, IST), in the temporary LF clone, with `runtimeVersion` pinned in the uncommitted `app.json`. PR #70's JS is still not included.
- `tsc` was clean and `tests/budget.test.ts` passed (59). The full suite was not run. Not checked on a device.
- Rollback target: `d99fa8c7-867b-484c-83df-e5a50f87a59f` (PR #71 raised card).

```powershell
npx eas-cli update:republish --group d99fa8c7-867b-484c-83df-e5a50f87a59f --destination-branch preview --non-interactive
```

## 2026-12-05: Raised Personal Spending card on Home (PR #71)

- Update group: `d99fa8c7-867b-484c-83df-e5a50f87a59f`
  ([dashboard](https://expo.dev/accounts/mithilesh9/projects/kinlo/updates/d99fa8c7-867b-484c-83df-e5a50f87a59f))
- Channel/branch: `preview`, platform android, runtime `2e1dcc0aaeee21cd07d3ac0df696b1ac835808ac` (SMS preview APK). JS only.
- NOT built from master. Built from `89a0679` (the PR #68 commit, the last OTA) plus only the PR #71 card change, in a temporary LF clone (deleted after). Master has since gained PR #70 (native widget plugin and bridge), so an update from master would target a different runtime and reach no phone until a new APK is built.
- The local fingerprint never matched the APK's runtime, even at the APK's own commit `f12fb0f`, so `runtimeVersion` in the clone's `app.json` was pinned to `2e1dcc0a...` for this publish. That edit is not committed. EAS reported that runtime on publish.
- `tsc` was clean. Tests were not run. Not checked on a device (no adb on the machine).
- PR #70's JS is not in this update. It ships with the next APK build.
- Rollback target: `5d8214ef-1a87-429a-908d-dcbe360b13c8` (PR #68 split-share switch).

```powershell
npx eas-cli update:republish --group 5d8214ef-1a87-429a-908d-dcbe360b13c8 --destination-branch preview --non-interactive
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

## 2026-12-02: Add expense save edge cases (PR #30)

- Update group: `c810716f-d1ec-4ba9-91e1-c01f92e2aba1`
  ([dashboard](https://expo.dev/accounts/mithilesh9/projects/kinlo/updates/c810716f-d1ec-4ba9-91e1-c01f92e2aba1))
- Channel/branch: `preview`, platform android, runtime `be3b6cf6b59a7e9cda32282114075e26b88bafb0`.
- Built from master commit `e0ed094`. Published 2 Dec 06:51 UTC. Test and `tsc` results were not recorded.
- Rollback target: `fcc294ea-5373-4148-a8b8-11ccd157ceca` (PR #28 + #29).

```powershell
npx eas-cli update:republish --group fcc294ea-5373-4148-a8b8-11ccd157ceca --destination-branch preview --non-interactive
```

## 2026-12-02: Blank screen after Save fix plus refined Add expense look (PR #28 + #29)

- Update group: `fcc294ea-5373-4148-a8b8-11ccd157ceca`
  ([dashboard](https://expo.dev/accounts/mithilesh9/projects/kinlo/updates/fcc294ea-5373-4148-a8b8-11ccd157ceca))
- Channel/branch: `preview`, platform android, runtime `be3b6cf6b59a7e9cda32282114075e26b88bafb0`.
- Built from master commit `56bfcc1`. Published 2 Dec 06:48 UTC. Test and `tsc` results were not recorded.
- Rollback target: `bd954598-07ad-43bf-b62a-1f8090b6d37a` (PR #28 alone).

```powershell
npx eas-cli update:republish --group bd954598-07ad-43bf-b62a-1f8090b6d37a --destination-branch preview --non-interactive
```

## 2026-12-02: Blank screen after Save fix (PR #28)

- Update group: `bd954598-07ad-43bf-b62a-1f8090b6d37a`
  ([dashboard](https://expo.dev/accounts/mithilesh9/projects/kinlo/updates/bd954598-07ad-43bf-b62a-1f8090b6d37a))
- Channel/branch: `preview`, platform android, runtime `be3b6cf6b59a7e9cda32282114075e26b88bafb0`.
- Built from master commit `4310f2f`. Published 2 Dec 06:45 UTC. Test and `tsc` results were not recorded.
- Rollback target: `3a9969e0-9503-41d3-8d5e-beebc2e15e9e` (PR #27 one-screen Add expense).

```powershell
npx eas-cli update:republish --group 3a9969e0-9503-41d3-8d5e-beebc2e15e9e --destination-branch preview --non-interactive
```

## 2026-12-01: One-screen Add expense (PR #27)

- Update group: `3a9969e0-9503-41d3-8d5e-beebc2e15e9e`
  ([dashboard](https://expo.dev/accounts/mithilesh9/projects/kinlo/updates/3a9969e0-9503-41d3-8d5e-beebc2e15e9e))
- Channel/branch: `preview`, platform android, runtime `be3b6cf6b59a7e9cda32282114075e26b88bafb0`.
- Built from master commit `0a0c892`. Published 1 Dec 18:30 UTC. Test and `tsc` results were not recorded.
- Rollback target: `6fdd6637-df29-48a3-a9c3-2091fe73b03e` (PR #25 friendly errors).

```powershell
npx eas-cli update:republish --group 6fdd6637-df29-48a3-a9c3-2091fe73b03e --destination-branch preview --non-interactive
```

## 2026-12-01: Friendly themed errors, never raw server text (PR #25)

- Update group: `6fdd6637-df29-48a3-a9c3-2091fe73b03e`
  ([dashboard](https://expo.dev/accounts/mithilesh9/projects/kinlo/updates/6fdd6637-df29-48a3-a9c3-2091fe73b03e))
- Channel/branch: `preview`, platform android, runtime `be3b6cf6b59a7e9cda32282114075e26b88bafb0`.
- Built from master commit `51dd288` (includes PR #26). Published 1 Dec 18:21 UTC. Test and `tsc` results were not recorded.
- Rollback target: `80e88628-94d1-42c8-8b0a-f760eb86ec11` (PR #26 press squish).

```powershell
npx eas-cli update:republish --group 80e88628-94d1-42c8-8b0a-f760eb86ec11 --destination-branch preview --non-interactive
```

## 2026-12-01: Tab bar: RT-style press squish and pill fade-in (PR #26)

- Update group: `80e88628-94d1-42c8-8b0a-f760eb86ec11`
  ([dashboard](https://expo.dev/accounts/mithilesh9/projects/kinlo/updates/80e88628-94d1-42c8-8b0a-f760eb86ec11))
- Channel/branch: `preview`, platform android, runtime `be3b6cf6b59a7e9cda32282114075e26b88bafb0`.
- Built from master commit `6dffa22`. Published 1 Dec 18:16 UTC. Test and `tsc` results were not recorded.
- Rollback target: `f2983510-6e71-4ce2-89f9-3306c1639753` (PR #24 instant tabs).

```powershell
npx eas-cli update:republish --group f2983510-6e71-4ce2-89f9-3306c1639753 --destination-branch preview --non-interactive
```

## 2026-12-01: Instant tab switching, no skeleton flash, RT-style tab icon bounce and sliding pill (PR #24)

- Update group: `f2983510-6e71-4ce2-89f9-3306c1639753`
  ([dashboard](https://expo.dev/accounts/mithilesh9/projects/kinlo/updates/f2983510-6e71-4ce2-89f9-3306c1639753))
- Channel/branch: `preview`, platform android, runtime `be3b6cf6b59a7e9cda32282114075e26b88bafb0`.
- Built from master commit `468451e`. Published 1 Dec 18:01 UTC. Test and `tsc` results were not recorded.
- Rollback target: `0459e737-64b3-4ee2-897c-be1eb1d92473` (PR #23 smoother tab slide).

```powershell
npx eas-cli update:republish --group 0459e737-64b3-4ee2-897c-be1eb1d92473 --destination-branch preview --non-interactive
```

## 2026-12-01: Smoother tab slide, active-icon pill, opening animation (PR #23)

- Update group: `0459e737-64b3-4ee2-897c-be1eb1d92473`
  ([dashboard](https://expo.dev/accounts/mithilesh9/projects/kinlo/updates/0459e737-64b3-4ee2-897c-be1eb1d92473))
- Channel/branch: `preview`, platform android, runtime `be3b6cf6b59a7e9cda32282114075e26b88bafb0`.
- Built from master commit `234ea0b`. Published 1 Dec 17:38 UTC. Test and `tsc` results were not recorded.
- Rollback target: `cdf1d98d-8f16-4d9f-9cdd-7117c9f0f325` (PR #22 tab icon animation).

```powershell
npx eas-cli update:republish --group cdf1d98d-8f16-4d9f-9cdd-7117c9f0f325 --destination-branch preview --non-interactive
```

## 2026-12-01: Tab bar icon animation and fade between tabs (PR #22)

- Update group: `cdf1d98d-8f16-4d9f-9cdd-7117c9f0f325`
  ([dashboard](https://expo.dev/accounts/mithilesh9/projects/kinlo/updates/cdf1d98d-8f16-4d9f-9cdd-7117c9f0f325))
- Channel/branch: `preview`, platform android, runtime `be3b6cf6b59a7e9cda32282114075e26b88bafb0`.
- Built from master commit `45e44af`. Published 1 Dec 17:23 UTC. Test and `tsc` results were not recorded.
- Rollback target: `06793d78-8b1e-4640-b4a5-54007cadc0b2` (master after PRs #14, #15, #16, #20, #21).

```powershell
npx eas-cli update:republish --group 06793d78-8b1e-4640-b4a5-54007cadc0b2 --destination-branch preview --non-interactive
```

## 2026-12-01: Master after PRs #14, #15, #16, #20, #21 merged

- Update group: `06793d78-8b1e-4640-b4a5-54007cadc0b2`
  ([dashboard](https://expo.dev/accounts/mithilesh9/projects/kinlo/updates/06793d78-8b1e-4640-b4a5-54007cadc0b2))
- Channel/branch: `preview`, platform android, runtime `be3b6cf6b59a7e9cda32282114075e26b88bafb0`.
- Built from master commit `b48a595`. Published 1 Dec 17:21 UTC. Test and `tsc` results were not recorded.
- Rollback target: `7b6c7481-596e-414b-bf6e-f3b2d3fe674a` (PR #20 + #21 translucent tab bar).

```powershell
npx eas-cli update:republish --group 7b6c7481-596e-414b-bf6e-f3b2d3fe674a --destination-branch preview --non-interactive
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

## 2026-12-01: PR #16 cumulative: Add expense, first run, success actions, Home order, Sprout moods

- Update group: `5de2a6c2-d347-402b-b07b-0ac54c0e309d`
  ([dashboard](https://expo.dev/accounts/mithilesh9/projects/kinlo/updates/5de2a6c2-d347-402b-b07b-0ac54c0e309d))
- Channel/branch: `preview`, platform android, runtime `be3b6cf6b59a7e9cda32282114075e26b88bafb0`.
- Built from master commit `0274ecf` (branch `claude/project-thread-wjvu7q`, later merged to master). Published 1 Dec 12:13 UTC. Test and `tsc` results were not recorded.
- Rollback target: `5db4fcc8-9f4f-47eb-a6e5-a8ca33718167` (PR #17 Home order).

```powershell
npx eas-cli update:republish --group 5db4fcc8-9f4f-47eb-a6e5-a8ca33718167 --destination-branch preview --non-interactive
```

## 2026-12-01: PR #16 cumulative, wrong runtime (did not reach phones)

- Update group: `66b04510-ca6f-4dbf-b69d-adf8a77f45dd`
  ([dashboard](https://expo.dev/accounts/mithilesh9/projects/kinlo/updates/66b04510-ca6f-4dbf-b69d-adf8a77f45dd))
- Channel/branch: `preview`, platform android, runtime `95dea4fc...`, which does not match the installed preview APK (`be3b6cf6...`), so no phone loads it.
- Same commit `0274ecf`, published 1 Dec 12:06 UTC. Republished 7 minutes later with the right runtime as `5de2a6c2` (entry above).
- No rollback needed.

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
- Rollback target: `0adaa627-32c8-45a0-999b-b84d06582a6b`, the previous preview update ("Share QR now offers the invite link too", 24 Nov 2026 07:02 UTC, commit `f2f58c8`, which is not in this repo's history).

```powershell
npx eas-cli update:republish --group 0adaa627-32c8-45a0-999b-b84d06582a6b --destination-branch preview --non-interactive
```

(`--branch` cannot be combined with `--group`; use `--destination-branch`.)

Note: the 10 PM reminder schedules a local notification on the phone. After a rollback, a reminder already scheduled
may still fire once, because the older JS does not know to cancel it.
