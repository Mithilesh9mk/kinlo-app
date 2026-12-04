# Kinlo — Task → File Map

Generated from GRAPH_REPORT.md on 2026-10-15; update when adding files. Open this when the prompt names no file; read only the listed files. Paths are relative to repo root. `[id]`/`(tabs)` are literal folder/file names.

## Screens & flows
| Task keywords | Primary | Related | Gotchas |
|---|---|---|---|
| Onboarding, first-time user, splash, value slides, permissions | `app/onboarding/splash.tsx`, `value.tsx`, `permissions.tsx`, `first-action.tsx` | `app/onboarding/_layout.tsx`, `lib/contactsSync.ts` | Audit in progress: `docs/ONBOARDING_AUDIT.md` |
| Login, signup, Google/email auth, reset password | `app/onboarding/login.tsx`, `reset-password.tsx` | `lib/supabase.ts`, `app/_layout.tsx` | Apple sign-in deferred; Google OAuth unverified |
| Name/profile setup, avatar, contact sync | `app/onboarding/name-setup.tsx`, `avatar.tsx`, `sync.tsx` | `lib/contactsSync.ts`, `components/Avatar.tsx` | name-setup also sends connection-request push |
| Root layout, providers, deep links, share intent | `app/_layout.tsx`, `app/+native-intent.ts` | `components/ErrorBoundary.tsx`, `lib/crashLog.ts` | native-intent routes shared images to `app/finance/share.tsx` |
| Home screen, recent activity, monthly spend | `app/(tabs)/index.tsx` | `lib/balances.ts`, `context/GlobalBalancesContext.tsx` | Uncommitted edits; large file |
| Tab bar | `app/(tabs)/_layout.tsx` | | |
| Profile, streak badge, settings, connection requests | `app/(tabs)/profile.tsx` | `lib/connections.ts`, `lib/legal.ts` | Streak comes from DB trigger (0060) |
| Activity feed, notifications list | `app/activity.tsx` | `lib/activity.ts` | `lib/activity.ts` owns event wording |
| Search | `app/search.tsx` | | |
| Add expense (one screen `app/expense/amount.tsx` → success; Paid by / Split are sheets, More opens picker) | `app/expense/amount.tsx` (compose screen), `components/expense/SplitWithRow.tsx`, `WhoPaidSheet.tsx`, `SplitOptionsSheet.tsx`, `picker.tsx`, `success.tsx`; `details.tsx` and `split.tsx` are redirects to amount; `payer.tsx` dormant | `hooks/usePostExpense.ts` (save, notify, edits), `hooks/useSplitComputation.ts` (shares + validation), `hooks/useExpenseParticipants.ts` (pre-fill, member load, quick picks), `context/ExpenseContext.tsx`, `lib/splitCalculator.ts`, `lib/drafts.ts`, `lib/idempotency.ts`, `app/expense/_layout.tsx` | Save logic lives in `usePostExpense`; money writes need idempotency keys |
| Expense/transaction detail, void, per-person settle | `app/transaction/[id].tsx` | `lib/recalculateSettlements.ts` | |
| Settle up | `app/settle-up.tsx`, `app/settle-success.tsx` | `lib/balances.ts`, `lib/recalculateSettlements.ts` | Settlements display as payments; server caps at remaining debt (0017, 0055) |
| Friends list, add friend | `app/friends/index.tsx`, `components/AddFriendModal.tsx` | `lib/friendFetcher.ts`, `lib/contactsSync.ts` | |
| Friend detail, Send Reminder | `app/friend/[id].tsx` | `lib/debtNudges.ts`, `lib/pushDispatcher.ts` | |
| Connection / placeholder claim requests | `app/connect/[id].tsx` | `lib/connections.ts`, `app/connect/_layout.tsx` | Migrations 0038–0043 |
| Groups list | `app/(tabs)/groups.tsx` | `lib/groups.ts` | |
| Group create | `app/group/create.tsx`, `create-members.tsx` | `lib/groups.ts` (RPC 0033) | |
| Group detail, simplification toggle, members | `app/group/[id].tsx` | `lib/balances.ts`, `app/group/_layout.tsx` | Large, uncommitted edits; toggle logged by 0051 |
| Statement / history feed | `app/statement.tsx` | `lib/offlineCache.ts`, `lib/balances.ts` | Personal/Split vs You Paid/You Owe partitions |
| Personal finance, receipt/screenshot scan | `app/finance/index.tsx`, `entry.tsx`, `[id].tsx`, `share.tsx` | `lib/personalTransactions.ts`, `lib/imagePrep.ts`, `lib/pendingReceiptImage.ts`, `supabase/functions/parse-receipt/index.ts` | Kept separate from split ledger by decision; needs LLM API key secret |
| Monthly budget (setup, Budget screen, daily and tomorrow numbers) | `app/budget/setup.tsx`, `app/budget/index.tsx`, `app/budget/_layout.tsx` | `lib/budget.ts` (pure maths + copy, tests `tests/budget.test.ts`), `lib/budgets.ts` (rows + counted spends, offline fallback), `BUDGET_ENABLED` in `lib/featureFlags.ts`, Profile row in `app/(tabs)/profile.tsx`, Home card `components/BudgetCard.tsx` + `hooks/useBudgetSummary.ts` (takes the Personal Spending card slot in `app/(tabs)/index.tsx` once a budget exists; one-time hint above it), Insights line in `app/(tabs)/analytics.tsx`, migration `0076` (written, NOT applied) | Counts personal + own split shares only (Insights Overall rules); IST days; no red, Sprout unaffected; plan in project files / thread "Plan Kinlo SMS capture and monthly budget" |
| Reminders (recurring bills) | `app/reminders/index.tsx` (screen), `app/reminders/_layout.tsx`, `lib/reminders.ts`, `lib/recurrence.ts` | migration `0053` | |
| Analytics, charts, Pareto | `app/(tabs)/analytics.tsx`, `lib/analytics.ts` | `components/ParetoChart.tsx`, `lib/categories.ts` | Merges ledger + personal_transactions |
| Categories | `lib/categories.ts` | `supabase/migrations/0010_flexible_categories.sql` | |
| Legal, privacy policy, DPDP | `app/legal/[doc].tsx`, `lib/legal.ts` | `app/legal/_layout.tsx` | Text is DRAFT, not legally reviewed |
| Account deletion | `lib/accountDeletion.ts`, `supabase/functions/delete-account/index.ts` | migrations 0044, 0046, 0054, 0056 | Deploy function after editing |
| Sprout (character), growth stage, Show Sprout toggle, friend compare | `components/sprout/SproutFigure.tsx` (look), `Sprout.tsx` (motion), `SproutHomeCard.tsx` (data) + `SproutHero.tsx` (hero UI), `SproutBubble.tsx`, `SproutPlusPop.tsx`, `SproutProgress.tsx`, `SproutJourney.tsx`, `SproutToday.tsx`, `HowSproutGrows.tsx`, `SproutCompare.tsx`; screen `app/sprout.tsx` (hooks + routing) with body `components/sprout/SproutScreenView.tsx` (`SproutStagePanel`, `SproutLevelBlock`, `SproutCheerUp`, `SproutFirstSteps`, `SproutStatTiles`, `SproutDisclosure`; tokens `sproutTheme.ts`; mood chip copy `lib/sprout/moodLabel.ts`, test `tests/sprout-mood-label.test.ts`; spec in project files `audits/sprout-page-design.md`); `lib/sprout/model.ts`, `intent.ts`, `lines.ts` (bubble copy), `useSproutTalk.ts` (bubble + +N moment), `stats.ts` (+ `fetchGate.ts`, shared fetch), `prefs.ts`, `useSprout.ts`, `friends.ts`, `habits.ts` (starter steps, today nudge, milestones, reminder time), `reminder.ts` (10 PM settle-up reminder: own Profile toggle, only with an open balance), `stepRoutes.ts`; expense success Sprout in `app/expense/success.tsx` | `docs/CHARACTER_PLAN.md`, `docs/character/sprout-preview.html`, migration `0074_sprout_stats` (written, NOT applied), tests `tests/sprout-model.test.ts`, `tests/sprout-lines.test.ts`, `tests/sprout-habits.test.ts`, `tests/sprout-fetch-gate.test.ts` | Look is plain Views (no svg lib, OTA fingerprint); money must never influence Sprout; friends see stage/blossoms/points only. 1 Dec: the streak counts settle-up days only (`streakInfo`), and Sprout has no guilt but does have quiet moods (droopy/sad/grumpy after 2+ whole IST days without an intentional action, `quietInfo`; look only, no points lost). A hand-added split or personal expense (`lib/sprout/intent.ts` marks the day in prefs; wired in `useSprout` for success screens and `app/finance/entry.tsx`) or a settle-up lifts it to `revived`; scans, friends and edits do not. the 10 PM reminder fires only when money is open. 23 Nov: levels are ENDLESS (formula past level 10, eras with cosmetics via SproutFigure `era` prop; model.ts `levelInfo`/`thresholdFor`/`eraFor`/`friendLevelFrom`); the Show Sprout row on app/sprout.tsx deep-links to the toggle in `app/(tabs)/profile.tsx` (`?focus=sprout`) |

## Logic & infrastructure
| Task keywords | Primary | Related | Gotchas |
|---|---|---|---|
| Balances / who owes whom | `lib/balances.ts` | `context/GlobalBalancesContext.tsx`, `lib/friendFetcher.ts` | Single source of truth; every screen depends on it |
| Split math (equal/percent/exact) | `lib/splitCalculator.ts` | `context/ExpenseContext.tsx`, migration 0019 | Cents-precise; sums must be exact |
| Settlement rebuild | `lib/recalculateSettlements.ts` | migrations 0003, 0005, 0007, 0016 | Server RPCs do the work |
| Push notifications | `lib/pushDispatcher.ts`, `supabase/functions/push-notify/index.ts`, `hooks/usePushNotifications.ts`, `lib/pushStatus.ts` | `lib/debtNudges.ts`, migration 0047, `docs/PUSH_SETUP.md` | Clears dead Expo tokens; deploy after edit. Push NOT live until FCM credentials exist (see PUSH_SETUP). Hook never prompts for permission |
| Offline cache / banner | `lib/offlineCache.ts`, `components/OfflineBanner.tsx` | Home, Friends, Groups, Statement, Finance screens | Read-only fetches only, never writes |
| Crash reporting | `lib/crashLog.ts`, `components/CrashReportBanner.tsx`, `components/ErrorBoundary.tsx` | `app/_layout.tsx` | Banner is temporary |
| Supabase client | `lib/supabase.ts` | `.env.example` | |
| Drafts | `lib/drafts.ts` | migration 0027 | |

## Shared UI components — HIGH BLAST RADIUS (see CLAUDE.md regression rules)
`components/AnimatedPressable.tsx`, `AppAlert.tsx`, `Toast.tsx`, `Avatar.tsx`, `Skeleton.tsx`, `AnimatedListItem.tsx` — used across hundreds of call sites; never pass `style` as a function where `className` is used.
Others (lower risk): `SwipeableRow.tsx`, `ParetoChart.tsx`, `OfflineBanner.tsx`, `CrashReportBanner.tsx`, `ErrorBoundary.tsx`, `AddFriendModal.tsx`.

## Edge functions (`supabase/functions/`)
`delete-account/index.ts`, `push-notify/index.ts`, `parse-receipt/index.ts` (shared `deno.json`). Local edits do nothing until `supabase functions deploy <name>`.

## Database migrations (`supabase/migrations/`, new numbered file only; 0050 is an intentional gap)
Read the file header before touching a policy. Full list in GRAPH_REPORT.md.
| Topic | Files |
|---|---|
| Schema reconcile, isolation, RLS | `0001_reconcile_schema`, `0002_user_isolation`, `0008_fix_rls_recursion`, `0013_capture_undeclared_objects`, `0024_grant_tidy_and_drop_orphans`, `0030_constraint_hygiene` |
| Settlements & balances | 0003–0007, 0012, 0014, 0016–0018, 0021, 0023, 0048, 0049, 0055 |
| Expenses, splits, multi-payer | 0004, 0009, 0019, 0020, 0022, 0025, 0028, 0015 (void) |
| Groups | 0029, 0031, 0033, 0035, 0051 |
| Activity events | 0032, 0034, 0051, 0058, 0059 |
| Drafts / categories / cleanup | 0010, 0026, 0027 |
| Personal finance, receipts, reminders, streak | 0036, 0037 (receipts bucket), 0053, 0060, 0076 (user_budgets + sms source, written, NOT applied) |
| Phone matching, placeholder merge, connections | 0011, 0038–0043 |
| Account deletion | 0044, 0054, 0056 |
| Rate limits | 0045, 0046, 0047, 0057 |
| Debt nudges | 0052 |

## Not for routine reading
`supabase_schema.sql` (header notes production drift), `check-*.mjs`/`auto-verify.mjs` debug scripts, `docs/PRODUCTION-READINESS.md`, `docs/TASKS.md`.
