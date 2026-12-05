# CLAUDE.md: Kinlo

Android app (Expo SDK 56, React Native, expo-router) on Supabase. Keep this file short: it loads on every prompt.

## Navigation & token-saving rules
- NEVER start with `find`, `ls -R`, a full-repo grep or reading a whole folder.
- FIRST open `docs/FILE_MAP.md` (task to file map). If it does not cover the task, use the graph: `graphify query "<question>"`, `graphify explain "<name>"`, `graphify path "<A>" "<B>"`.
- Then read only the files and line ranges you need (`offset`/`limit`). Large screens such as `app/(tabs)/index.tsx` are never read whole.
- Open `graphify-out/GRAPH_REPORT.md` (about 25 KB) only for a broad architecture question. Never `@`-include it.
- Skip unrelated docs, tests and folders. Read tests only for testing work.
- If a file path is ambiguous, ask before searching.
- Put these rules in every subagent prompt that explores code.
- After code changes run `graphify update .` (local, no API cost). The git hook does it on commit where installed.

## Commands (single file first)
- Test one file: `npx tsx --test tests/name.test.ts`
- Test one case: `npx tsx --test --test-name-pattern "case" tests/name.test.ts`
- Typecheck (whole app, no single-file mode): `npx tsc --noEmit`
- Lint: none set up. Do not add ESLint unless asked.
- Run: `npx expo start` (dev client). Native builds and OTA updates run on the owner's laptop with EAS, never from cloud.

## Folder map
- `app/` expo-router screens: `(tabs)/` `index` (home), `groups` (circles), `analytics` (insights), `profile`; `expense/` add-expense flow; `onboarding/`, `budget/`, `finance/`
- `components/` shared UI; `components/expense/` add-expense sheets; `components/sprout/` Sprout character
- `hooks/` save, split and data hooks (`usePostExpense`, `useSplitComputation`)
- `lib/` business logic (balances, budget, SMS parsing, Supabase client)
- `context/` React contexts (expense draft, global balances)
- `modules/` local native modules (`kinlo-sms`, `kinlo-widget`); `plugins/` their config plugins
- `supabase/migrations/` numbered SQL; `supabase/functions/` edge functions; other `supabase/*.sql` are one-off debug scripts, skip them
- `tests/` node tests run with tsx
- `website/` static Kinlo site
- `docs/` FILE_MAP, OTA log, store listing, push setup; `docs/screenshots/` images, skip
- `graphify-out/` local knowledge graph, git-ignored, rebuilt per machine

## Gotchas
- Expo changed in v56: check https://docs.expo.dev/versions/v56.0.0/ before writing Expo code (see `docs/AGENTS.md`).
- Money writes need idempotency keys (`lib/idempotency.ts`). Save logic lives in `hooks/usePostExpense.ts`.
- DB changes go in a new numbered migration only. Never edit an applied one. 0050 is an intentional gap.
- Edge function edits do nothing until `supabase functions deploy <name>`.
- Native code (`modules/`, `plugins/`, new native packages) needs a new APK. An OTA cannot ship it.
- OTA: preview channel only, never production. The runtime fingerprint must match the installed APK: follow the latest entry in `docs/OTA-UPDATES.md`.
- Default branch is `master`. No CI: run the tests for the files you touched before a PR.
- Never merge, deploy, publish an OTA or change download links without the owner asking.
- Never commit `.env` files, keys or tokens.
- In cloud sessions a start-up hook installs graphify and builds the graph in the background (about 20 s). If `graphify` is missing, wait or run `graphify update .`.
