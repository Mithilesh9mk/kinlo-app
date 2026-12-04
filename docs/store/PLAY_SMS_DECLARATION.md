# Play Console: SMS permission declaration (draft, not submitted)

For the Permissions Declaration Form (Policy, App content, Sensitive permissions, SMS and Call Log). Submit only after the person has tested the SMS build and said ok.

## Permission
`READ_SMS` only. Not RECEIVE_SMS, SEND_SMS, RECEIVE_MMS, READ_CALL_LOG or READ_PHONE_STATE. Added to the manifest only by builds made with `KINLO_SMS=1` (EAS profile `preview-sms`, `plugins/withKinloSms.js`).

## Declared use case
Core functionality: **SMS-based money management** (budgeting). Pick the closest exception shown in the form for financial/budget apps. If the form offers no exact match, choose "Other" and use the text below.

In-app disclosure title: "Let Kinlo suggest your UPI payments" (the separate optional setting is called "Add payments automatically").

## Why the app cannot do this without READ_SMS (form text)
Kinlo is a personal budgeting and expense-splitting app. A user sets a monthly budget and Kinlo shows how much they can spend today and tomorrow. Most of a user's spending happens in other UPI and banking apps, so Kinlo can only keep the budget accurate by reading the bank's debit alert messages on the phone. By default the user confirms every suggested expense with one tap. An optional setting, off until the user turns it on in Personal Spending with its own explanation, adds new payments automatically; each is labelled "Added automatically", appears in a review list, and can be removed. Without READ_SMS the user must type every payment by hand, which is the problem the feature solves.

## How the data is handled (form text)
- Read only when the user opens Kinlo and only after the user taps "Agree and continue" on an in-app disclosure that appears before Android's permission dialog.
- Only messages from bank sender headers that contain a debit word and an amount are used. OTPs, chats and personal messages are dropped on the device.
- Messages are parsed on the device. Message text is never uploaded, logged, stored or shared, and is not used for advertising.
- Only payments the user confirms (or, if the user turns on the optional automatic setting, new payments added automatically) are saved (amount, payee, date, category, source "sms", a one-way hash used to prevent duplicates).
- Off switch in Profile; "Delete expenses added from SMS" removes them; Android 13+: the permission is asked to be revoked when the app closes.

## Demo video (required, to record on the SMS build)
Show in order: 1. Budget set (Profile or Personal Spending). 2. Offer card, "Read all", "Agree and continue". 3. Android permission dialog, Allow. 4. "Payments to add" with a suggestion. 5. "Add as mine", then the budget number changes. Then turn on "Add payments automatically" and show the explanation, an auto-added item labelled "Added automatically", and Remove. 6. Profile switch off and "Delete expenses added from SMS". Voice-over or captions in English.

## Also needed before submission
- Privacy policy live at the public URL with the "Bank and UPI messages" section (text is in `lib/legal.ts`, website copy to follow on Domain day).
- Data safety form: SMS messages collected = No for upload; Financial info (user-entered payments) = Yes, collected, not shared, optional, encrypted in transit, deletable.
- Store listing leads with budgeting (see `docs/PLAY_STORE_LISTING.md`, SMS build section).
- Fallback: ship the same code without `KINLO_SMS=1` while the declaration is in review; SMS UI stays hidden.
