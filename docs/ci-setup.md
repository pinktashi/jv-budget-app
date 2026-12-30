# CI setup

The pull request workflow publishes three checks: **App checks**, **AWS identity**, and **Secret scan**. Configure all three as required status checks for the `main` branch after they first appear in GitHub Actions.

## AWS OIDC identity check

The workflow does not store AWS access keys in GitHub. It asks AWS STS to assume a short-lived role using GitHub's OIDC token, then runs `aws sts get-caller-identity`. The CI role needs no AWS service permissions; its trust policy is the access boundary.

In IAM, configure the GitHub OIDC provider if the account does not already have it:

- Provider URL: `https://token.actions.githubusercontent.com`
- Audience: `sts.amazonaws.com`

Create a dedicated role for CI. Its trust relationship should use that provider and restrict `sub` to this repository's pull request workflow. This repository was created after GitHub's July 15, 2026 change, so its default OIDC subject includes immutable numeric organization and repository IDs. In the policy below, replace both ID placeholders with the exact values shown in GitHub's repository OIDC settings (Settings → Actions → OIDC), or retrieve the prefix with `gh api repos/pinktashi/jv-budget-app/actions/oidc/customization/sub --jq .sub_claim_prefix`. Restrict `aud` to `sts.amazonaws.com`:

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Effect": "Allow",
      "Principal": {
        "Federated": "arn:aws:iam::<AWS_ACCOUNT_ID>:oidc-provider/token.actions.githubusercontent.com"
      },
      "Action": "sts:AssumeRoleWithWebIdentity",
      "Condition": {
        "StringEquals": {
          "token.actions.githubusercontent.com:aud": "sts.amazonaws.com",
          "token.actions.githubusercontent.com:sub": "repo:pinktashi@<ORG_ID>/jv-budget-app@<REPO_ID>:pull_request"
        }
      }
    }
  ]
}
```

Do not attach S3, Cognito, or infrastructure deployment permissions to this CI role. The identity check only verifies that OIDC role assumption succeeds. If CI later needs to deploy infrastructure, use a separate role restricted to trusted pushes on `main` and grant only the required deployment permissions.

In the `pinktashi/jv-budget-app` repository, add these **Actions repository variables** (Settings → Secrets and variables → Actions → Variables):

- `AWS_CI_ROLE_ARN`: the ARN of the dedicated CI role, such as `arn:aws:iam::<AWS_ACCOUNT_ID>:role/jv-budget-ci`
- `AWS_REGION`: the AWS region for the account, such as `us-east-1`

These are identifiers, not credentials, so they belong in Variables rather than Secrets. No AWS access key or secret key is needed.

## Require checks before merge

After a workflow run publishes the checks, open Settings → Rules → Rulesets (or Branches → branch protection rules) and require these status checks for `main`:

- `App checks`
- `AWS identity`
- `Secret scan`

The AWS identity check intentionally fails until its IAM OIDC trust relationship and the two repository variables above are configured.

## App tests

The mobile project currently has no dedicated test suite. The app check runs TypeScript validation and ESLint, and it runs `npm test` automatically if a test script is added later.
