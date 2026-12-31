# Personal Mobile App: AWS Cognito, Private S3 & GitHub Actions OIDC Architecture

A low-cost, serverless architecture for a personal-use mobile application that authenticates users via **Amazon Cognito**, stores data as JSON files in a private **Amazon S3** bucket, and deploys infrastructure via **GitHub Actions** using **OpenID Connect (OIDC)**—with zero static AWS access keys.

---

## 1. Architecture Overview

By omitting Amazon API Gateway, AWS Lambda, and Amazon DynamoDB, ongoing AWS costs stay minimal (~$0.00–$0.50/month) while keeping all user data strictly private.

```text
[ Mobile App (AWS SDK / Amplify) ]
      │
      ├── 1. Sign In (SRP) ──────────────► [ Cognito User Pool ] (Issues ID, Access, Refresh JWTs)
      │
      ├── 2. Exchange ID Token ──────────► [ Cognito Identity Pool ] (Issues Temp AWS IAM Keys)
      │
      └── 3. Read / Write JSON (SigV4) ──► [ Private Amazon S3 Bucket ] (Scoped to the shared household prefix)
```

---

## 2. Authentication & Data Isolation (Amazon Cognito)

### Cognito User Pool (Login & Directory)
* **Invite-Only Provisioning:** The User Pool is configured with `AllowAdminCreateUserOnly: true`; an administrator creates approved household members with `AdminCreateUser`, then those members set a permanent password and sign in.
* **Zero-Knowledge Password Verification (SRP):** Uses the Secure Remote Password (SRP) protocol so raw passwords are never transmitted over the network; Cognito stores only a salted cryptographic verifier per user.
* **Personal App Lockdown:** Disable public self-registration in the User Pool settings and create your personal user account once via the AWS Console or CLI (`aws cognito-idp admin-create-user`).

### Cognito Identity Pool (AWS Credential Bridge)
* Amazon S3 does not accept Cognito JWTs directly on plain URLs.
* After sign-in, the mobile app passes its Cognito **ID Token** to the **Cognito Identity Pool**, which exchanges it for temporary, 1-hour AWS IAM credentials (`AccessKeyId`, `SecretAccessKey`, `SessionToken`).
* The AWS/Amplify mobile SDK uses these temporary keys to sign `GetObject` / `PutObject` requests via AWS SigV4 and automatically refreshes them using the User Pool Refresh Token.

### Household S3 Access
Every approved household member authenticates with the shared User Pool and assumes the same authenticated IAM Role. The role grants access only to the one household prefix, with no public bucket access:

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Effect": "Allow",
      "Action": [
        "s3:GetObject",
        "s3:PutObject",
        "s3:DeleteObject"
      ],
      "Resource": "arn:aws:s3:::your-private-bucket/households/primary/*"
    }
  ]
}
```

---

## 3. Storage Design & Trade-Offs (JSON on S3)

* **Private by Default:** Keep S3 "Block all public access" enabled; all reads and writes occur via authenticated AWS SDK calls.
* **No Partial Queries/Updates:** Updating a single field requires downloading the full JSON file, modifying it in memory, and re-uploading it. Keep individual JSON files small.
* **Concurrency Protection:** Concurrent writes from multiple devices can overwrite changes unless guarded with S3 `ETag` conditional writes.

---

## 4. CI/CD Infrastructure Deployment (GitHub Actions + OIDC)

Instead of storing permanent AWS access keys in GitHub Secrets, GitHub Actions authenticates via `sts:AssumeRoleWithWebIdentity` using a short-lived, cryptographically signed OIDC JWT.

```text
[ GitHub Actions Runner ]                 [ GitHub OIDC Server ]                 [ AWS STS ]
          │                                         │                                 │
          ├── 1. Request JWT (internal token) ─────►│                                 │
          │◄── 2. Signed OIDC JWT (repo/branch) ────┤                                 │
          │                                         │                                 │
          ├── 3. AssumeRoleWithWebIdentity(JWT) ────┼────────────────────────────────►│
          │                                         │◄── 4. Verifies signature & ─────┤
          │                                         │       checks Trust Policy       │
          │◄── 5. Returns Temp AWS Credentials ─────┼─────────────────────────────────┤
```

### Step 1: Register GitHub OIDC Provider in AWS
* **Provider Type:** OpenID Connect
* **Provider URL:** `https://token.actions.githubusercontent.com`
* **Audience:** `sts.amazonaws.com`

### Step 2: Configure IAM Role Trust Policy
Lock the role strictly to your specific GitHub repository and branch (or GitHub Environment) so external repositories cannot assume it:

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Effect": "Allow",
      "Principal": {
        "Federated": "arn:aws:iam::<YOUR_AWS_ACCOUNT_ID>:oidc-provider/token.actions.githubusercontent.com"
      },
      "Action": "sts:AssumeRoleWithWebIdentity",
      "Condition": {
        "StringEquals": {
          "token.actions.githubusercontent.com:aud": "sts.amazonaws.com",
          "token.actions.githubusercontent.com:sub": "repo:<YOUR_GITHUB_USERNAME>/<YOUR_REPO_NAME>:ref:refs/heads/main"
        }
      }
    }
  ]
}
```

### Step 3: Sample GitHub Actions Workflow (`.github/workflows/deploy.yml`)

```yaml
name: Deploy AWS Infrastructure

on:
  push:
    branches: [ main ]

permissions:
  id-token: write   # Required to request the GitHub OIDC JWT
  contents: read    # Required to checkout repository code

jobs:
  deploy:
    runs-on: ubuntu-latest
    steps:
      - name: Checkout code
        uses: actions/checkout@v4

      - name: Configure AWS Credentials
        uses: aws-actions/configure-aws-credentials@v4
        with:
          role-to-assume: arn:aws:iam::<YOUR_AWS_ACCOUNT_ID>:role/github-actions-deploy-role
          aws-region: us-east-1

      - name: Verify Identity & Deploy Infrastructure
        run: |
          aws sts get-caller-identity
          # Add Terraform, AWS CDK, CloudFormation, or AWS CLI deployment commands here
```

---

## 5. Next Steps Checklist
1. **Bootstrap OIDC Role:** Create the GitHub OIDC provider and `github-actions-deploy-role` in AWS.
2. **Define Infrastructure-as-Code:** Provision the private S3 bucket, Cognito User Pool (self-registration disabled), Cognito Identity Pool, and Authenticated IAM Role.
3. **Integrate Mobile Client:** Configure AWS Amplify or the native AWS SDK in your mobile app to sign in and read/write the shared household prefix, such as `households/primary/data.json`.
