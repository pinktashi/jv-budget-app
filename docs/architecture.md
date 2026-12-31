# JV Budget App architecture

## Current implementation status

The mobile app uses SQLite for offline budgets, expenses, alerts, and month-by-month budget snapshots. Cognito User Pool sign-in exchanges a signed-in member's token through the Cognito Identity Pool for short-lived AWS credentials. The app reads and conditionally updates one household JSON object in a private S3 prefix, merges independent records, and asks the user to resolve conflicting edits. Receipt photos stay local to each device and are excluded from household sync. The browser preview uses local storage and fictional sample data; it does not connect to Cognito or S3.

## Product shape

JV Budget is an installable iOS and Android app for one household. Each invited family member signs in with an individual Cognito account. All approved members can read and update the same household budgets and expenses; there are no private member-level records in the MVP.

The app title and household display name are editable settings. The app title defaults to “JV BUDGET”; “Oak family household” is fictional preview data. Store both values as household settings so approved members see the same names after sync.

## Cost-constrained MVP

- Expo + React Native + TypeScript for one iOS/Android client.
- SQLite on each device for fast, offline-first reads and edits.
- Cognito User Pool for individual sign-in. Household access is invite-only/admin-provisioned; public self-registration must stay disabled while all authenticated members share the same data.
- Private S3 for shared household records and optional receipt images. Use a household prefix such as `households/<household-id>/...`; the authenticated role is scoped to the one approved household prefix.
- No always-on API, Lambda, or DynamoDB in the first version.
- Receipt OCR, category totals, 80%/overspend threshold calculation, and the persistent in-app Alerts inbox run on the device. OCR uses the native ML Kit text recognition module on iOS and Android; all extracted fields remain editable and must be reviewed before saving.

## Record sync and conflicts

Do not sync or overwrite a live SQLite database file. The app stores individual category and expense records locally and syncs those records to/from S3.

- Give each new expense a random UUID and an immutable object key, so family members can add expenses without overwriting one another.
- Treat edits to shared monthly budgets as mutable records. Read the current S3 ETag and use a conditional write. If the ETag changed, refresh, merge/retry, or show a conflict instead of silently overwriting the other member's change.
- Refresh on sign-in, app foreground, and manual sync. S3 alone does not push updates to a sleeping phone.
- Rebuild SQLite from the household record set when sync applies newer remote records. Keep local unsynced changes until the remote write succeeds.
- Snapshot each category's assigned amount by month. New history begins when the app version with snapshots is installed; budgets from earlier months cannot be reconstructed from the current category amount.

## Invite and first sign-in

Public Cognito self-registration is disabled by design because every authenticated member receives the same household access. An administrator creates each approved member in the Cognito User Pool with the AdminCreateUser flow. The invitee uses the temporary password in the app and chooses a permanent password. Amplify then obtains temporary Identity Pool credentials for the authenticated role; no app user receives permanent AWS keys. The role policy limits S3 access to the configured household prefix.

## Receipt OCR and installation

The app passes a selected or newly captured image URI to native ML Kit. OCR text is parsed locally into a merchant and likely total; the app does not upload receipt images or OCR text to S3. A person reviews and edits the merchant, amount, category, and note before saving. Android/iOS packages need a native rebuild after adding the OCR module; Expo Go cannot load this extra native module.

The Android `preview` EAS profile produces an installable APK. An iPhone direct-install build with a free Apple Personal Team must be built and signed from Xcode on a Mac with the phone connected; Apple provisioning profiles expire after seven days, so the app must be reinstalled periodically. This is a personal testing route rather than a durable household distribution channel.

## Alert behavior

Budget messages appear in the in-app Alerts inbox and on the overview screen. The app does not send OS-level phone notifications, push notifications, or SMS. Alerts are stored as household records and appear on other members' phones after sync.

## Screens in the first UI pass

- Overview: remaining category budget, 80% warning, recent expenses, and monthly spend-vs-budget history.
- Budgets: edit monthly category amounts and add categories.
- Receipt review: select a photo, confirm merchant/amount/category, and save.

Treat budget remaining as unspent budget. Do not label it as savings unless the product also defines and tracks income or savings goals.
