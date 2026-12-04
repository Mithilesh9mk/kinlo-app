# Play Store listing — draft text

Set in Play Console (Grow → Store presence → Main store listing), not in the APK.
The name under the icon on the phone stays **Kinlo** (`expo.name` in `app.json`).

## App name (30 characters max)
Kinlo: Split Expenses

## Short description (80 characters max)
Split bills with friends and groups, scan payment screenshots, track spending.

## Full description (draft)
Kinlo makes sharing costs with friends, flatmates and family simple, and keeps your own spending in one place.

SPLIT WITH PEOPLE
• Split an expense with a friend or a whole circle: equally, by exact amounts, by percentage or by shares.
• See who owes whom, and settle up when you are ready.
• "Fewest payments" turns a circle's debts into the smallest number of transfers.
• Repeating expenses: set rent or a subscription to come back every week, month or year.
• Invite a friend who does not have Kinlo yet with a link or a QR code.

TRACK YOUR OWN SPENDING
• Scan a payment screenshot and Kinlo fills in the amount, merchant and date for you. Review it before you save.
• Or add a personal expense by hand in a few seconds.
• Quick-add widget on your Android home screen: Split, Scan or Manual in one tap.

STAY ON TOP OF IT
• Set your own reminders for bills and payments, once or repeating, on your phone.
• An optional 10 PM nudge when you still have an open balance. You can switch it off in Profile.
• Sprout, a small companion that grows as you log expenses. Optional.

BUILT FOR INDIA
• Amounts in rupees, with UPI payment screenshots in mind.

Kinlo Gold raises receipt scans to 125 a month and adds unlimited reminders and CSV statement export. Gold is not for sale yet: for now it is available only with a coupon code. Do not mention a price or a purchase button until billing is live.

> Only list features that have shipped in the build being published. Checked against the code on 1 Dec 2026.
> REMOVED from the earlier draft: "Reminders so nobody has to chase anyone". Reminding a friend sends a push notification, and push delivery is NOT live (no Firebase credentials yet, see `docs/PUSH_SETUP.md`). Add "Remind a friend" and any "get notified when someone adds an expense" line only after step 7 of that file passes.
> Still NOT live, do not list: push alerts for money events, dark mode, Gold purchases, iOS.
> Every claim above traces to code: widget `plugins/withKinloWidget.js`; repeating `app/recurring.tsx`; fewest payments `lib/balances.ts`; invites `lib/friendInvites.ts`; own reminders `lib/personalReminders.ts`; 10 PM nudge `lib/sprout/reminder.ts`; Sprout `app/sprout.tsx`; Gold limits `lib/plan.ts`.

## What's new (first release, 500 characters max)
First release of Kinlo. Split bills with friends and circles, invite friends by link or QR, scan payment screenshots into expenses, track your own spending, set reminders and repeating expenses.

## URLs and contact (keep these in one place: `lib/legal.ts`)
Run `node website/tools/store-readiness.mjs` to see which of these are still placeholders. Full gap list: `docs/store/PLAY_READINESS_GAPS.md`.

| Field | Value |
| :--- | :--- |
| Privacy policy URL | `PUBLIC_PRIVACY_URL` (https://kinlo.tummytimestudio.com/privacy once live) |
| Account deletion URL | `PUBLIC_DELETION_URL` (https://kinlo.tummytimestudio.com/delete-account once live) |
| Terms URL (Apple, optional on Play) | `PUBLIC_TERMS_URL` |
| Website and Apple support URL | `PUBLIC_WEBSITE_URL` |
| Contact email on the listing | `STUDIO_EMAIL` (planned hello@tummytimestudio.com; not live, so it must exist before Play submission) |

## Keywords and tags
- Apple keywords (100 characters, comma separated, if iOS ships): split bills, expenses, shared, friends, roommates, UPI, receipt, budget, reminders
- Play has no keyword field. Choose the category **Finance** or **Productivity** and add tags in the console from its list.

## Before pasting
- Say "free" only for what is free. Gold is not for sale yet.
- Do not claim the app is available on iOS or on Google Play until it is.
- Do not use a price, a rating, a download count or a store badge.

## SMS build variant (use only after the SMS declaration is approved; lead with budgeting)

**Short description (80):** Set a monthly budget, see what you can spend today, split bills with friends.

**Full description opening (replace the first two paragraphs):**
Kinlo helps you stay inside a monthly budget and share costs with friends.

STAY INSIDE YOUR BUDGET
• Set a monthly budget and see what you can spend today and tomorrow.
• Your share of split bills counts too, so the number is honest.
• Optional on Android: Kinlo reads your bank debit messages on your phone and suggests expenses. You confirm each one with a tap, or choose to add them automatically. Messages never leave your phone; only payments you add are saved. Turn it off any time in Profile.

(Then the existing SPLIT WITH PEOPLE, TRACK YOUR OWN SPENDING and STAY ON TOP OF IT blocks.)

> Do not list SMS capture or the budget in the live listing until the build that has them is published. Budget shipped as an OTA on the preview channel on 4 Dec 2026; SMS needs a new APK.
