# JV Budget App contributor notes

- The product is one invite-only household. Every approved household member has full read/write access to the shared budget and expense records.
- Keep AWS storage private. Never commit tokens, AWS credentials, receipt data, or real family financial data.
- Keep the personal-use MVP cost constrained. Prefer on-device SQLite, OCR, and local notifications; use private S3 record sync. Do not add Lambda or DynamoDB without documenting why a required feature needs them.
- Treat the README as the original architecture handoff. The user's direct decisions in chat take precedence.
- Before opening or pushing a PR, run GitHub Copilot CLI's local `/review`, address actionable findings, and repeat it after material fixes. If the CLI cannot run, do not push or open the PR.
- Before a UI PR, show the user phone-sized screenshots rendered with fictional data and wait for their UI approval. Keep screenshots and demo data out of the production app unless intentionally requested.
