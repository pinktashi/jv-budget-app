# Invite a household member

JV Budget keeps public sign-up disabled because every signed-in member can read and edit the shared household budget.

## Invite through Amazon Cognito

1. In the AWS console, open **Amazon Cognito → User pools → jv-budget-household → Users**.
2. Choose **Create user** and enter the family member's email address. Keep the generated temporary password delivery set to email.
3. Send the invitation. Cognito sends the temporary password to that address.
4. On the member's iPhone or Android device, open JV Budget and enter the invited email and temporary password.
5. The app asks the member to choose a permanent password. On successful sign-in, Cognito Identity Pool issues short-lived credentials for the household's authenticated role and the app syncs the household record from private S3.

There is no public account-creation button in the app. Do not turn on self-registration or add unauthenticated Identity Pool access: the authenticated role grants access to the entire household prefix.

## Build/install notes

- The local SQLite cache works offline. Household sync needs internet access and a signed-in invited user.
- Receipt OCR requires a native iOS or Android build with the ML Kit module linked. It does not work in Expo Go or in the web preview.
- On a Mac with full Xcode installed, connect an iPhone, sign in to Xcode with the owner's Apple Account, then run `npx expo run:ios --device` from `mobile/`. The free Personal Team route needs a fresh install after Apple's 7-day provisioning period.
- `npx expo run:android` needs Android Studio/SDK and a device or emulator. The EAS `preview` profile creates an Android APK for internal installation.
