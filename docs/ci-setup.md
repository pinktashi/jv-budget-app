# CI setup

The pull request workflow publishes four checks: **App checks**, **Infrastructure checks**, **AWS identity**, and **Secret scan**. Configure all four as required status checks for the `main` branch after they first appear in GitHub Actions.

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
- `Infrastructure checks`
- `AWS identity`
- `Secret scan`

The AWS identity check intentionally fails until its IAM OIDC trust relationship and the two repository variables above are configured.

## Main-branch infrastructure deployment

The `Deploy AWS infrastructure` workflow runs after a push to `main` changes `infra/template.yaml` or the deployment workflow, and supports manual runs through GitHub Actions. It deploys the `jv-budget-app` CloudFormation stack. It uses `AWS_INFRA_ROLE_ARN`, separate from the permissionless PR identity role in `AWS_CI_ROLE_ARN`, plus `AWS_REGION`.

Restrict the deployment role's OIDC trust to this immutable `sub` and the standard STS audience:

```text
repo:pinktashi@375416388/jv-budget-app@1518236758:ref:refs/heads/main
```

Attach the policy in [aws-deployment-role-policy.md](aws-deployment-role-policy.md) to that deployment role. Replace the account and region placeholders. It scopes CloudFormation operations to one stack, the storage policy to the generated JV Budget bucket, and IAM role operations to the Cognito authenticated role. Cognito's `CreateUserPool`, `CreateIdentityPool`, and `SetIdentityPoolRoles` APIs require some account-wide resource permissions; the policy limits these to the exact required actions, and the OIDC trust limits the caller to the `main` deployment workflow.

The infrastructure template creates a private, encrypted S3 bucket; a Cognito User Pool that only permits administrator-created users; a native mobile app client; an authenticated Cognito Identity Pool; and a role limited to the household S3 prefix. The data bucket, pools, and authenticated role are retained on stack deletion or replacement. The workflow does not deploy app code or enable public Cognito registration.

## App tests

The mobile project uses Node's built-in test runner for budget threshold logic. The app check runs `npm test`, TypeScript validation, and ESLint.

The infrastructure check runs the pinned AWS CloudFormation linter against `infra/template.yaml` without needing AWS credentials.
