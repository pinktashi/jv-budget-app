# JV Budget App architecture

## Current implementation status

The current app is a UI and local persistence prototype. On-device budgets, expenses, and in-app alerts use SQLite; the web preview uses local storage. The infrastructure template and main-branch deployment workflow are being added as a separate step. The app is not connected to Cognito or S3 yet, and invite provisioning, S3 household sync, conflict handling, and cross-device receipt storage are not implemented. Preview household names and member counts are fictional demo content. Do not describe real-device data as shared until authenticated S3 sync is implemented and verified.

## Product shape

JV Budget is an installable iOS and Android app for one household. Each invited family member signs in with an individual Cognito account. All approved members can read and update the same household budgets and expenses; there are no private member-level records in the MVP.

The app title and household display name are editable settings. The app title defaults to “JV BUDGET”; “Oak family household” is fictional preview data. Store both values as household settings so approved members see the same names after sync.

## Cost-constrained MVP

- Expo + React Native + TypeScript for one iOS/Android client.
- SQLite on each device for fast, offline-first reads and edits.
- Cognito User Pool for individual sign-in. Household access is invite-only/admin-provisioned; public self-registration must stay disabled while all authenticated members share the same data.
- Private S3 for shared household records and optional receipt images. Use a household prefix such as `households/<household-id>/...`; the authenticated role is scoped to the one approved household prefix.
- No always-on API, Lambda, or DynamoDB in the first version.
- Receipt OCR, category totals, 80%/overspend threshold calculation, and the persistent in-app Alerts inbox run on the device.

## Record sync and conflicts

Do not sync or overwrite a live SQLite database file. The app stores individual category and expense records locally and syncs those records to/from S3.

- Give each new expense a random UUID and an immutable object key, so family members can add expenses without overwriting one another.
- Treat edits to shared monthly budgets as mutable records. Read the current S3 ETag and use a conditional write. If the ETag changed, refresh, merge/retry, or show a conflict instead of silently overwriting the other member's change.
- Refresh on sign-in, app foreground, and manual sync. S3 alone does not push updates to a sleeping phone.
- Rebuild SQLite from the household record set when sync applies newer remote records. Keep local unsynced changes until the remote write succeeds.

## Alert behavior

Budget messages appear in the in-app Alerts inbox and on the overview screen. The app does not send OS-level phone notifications, push notifications, or SMS. Alerts are stored as household records and appear on other members' phones after sync.

## Screens in the first UI pass

- Overview: remaining category budget, 80% warning, recent expenses, and monthly spend-vs-budget history.
- Budgets: edit monthly category amounts and add categories.
- Receipt review: select a photo, confirm merchant/amount/category, and save.

Treat budget remaining as unspent budget. Do not label it as savings unless the product also defines and tracks income or savings goals.
