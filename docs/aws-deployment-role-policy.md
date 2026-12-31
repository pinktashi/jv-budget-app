# AWS main-branch deployment role

The `Deploy AWS infrastructure` workflow runs on pushes to `main` when the CloudFormation template or workflow changes, and can also be started manually from GitHub Actions. It uses the repository variable `AWS_INFRA_ROLE_ARN` and the existing `AWS_REGION` variable. Its OIDC trust policy must match this immutable subject:

```text
repo:pinktashi@375416388/jv-budget-app@1518236758:ref:refs/heads/main
```

The workflow deploys only the `jv-budget-app` CloudFormation stack. Attach the following identity policy to the role referenced by `AWS_INFRA_ROLE_ARN`. Replace `<AWS_ACCOUNT_ID>` and `<AWS_REGION>` with the account ID and exact region stored in `AWS_REGION`.

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Sid": "ManageOnlyJVBudgetStack",
      "Effect": "Allow",
      "Action": [
        "cloudformation:CreateChangeSet",
        "cloudformation:DeleteChangeSet",
        "cloudformation:DescribeChangeSet",
        "cloudformation:DescribeStackEvents",
        "cloudformation:DescribeStackResources",
        "cloudformation:DescribeStacks",
        "cloudformation:ExecuteChangeSet",
        "cloudformation:ListStackResources"
      ],
      "Resource": "arn:aws:cloudformation:<AWS_REGION>:<AWS_ACCOUNT_ID>:stack/jv-budget-app/*"
    },
    {
      "Sid": "ValidateTemplates",
      "Effect": "Allow",
      "Action": "cloudformation:ValidateTemplate",
      "Resource": "*"
    },
    {
      "Sid": "ManageJVBudgetBucketConfiguration",
      "Effect": "Allow",
      "Action": [
        "s3:CreateBucket",
        "s3:DeleteBucketPolicy",
        "s3:GetBucket*",
        "s3:GetEncryptionConfiguration",
        "s3:ListBucket",
        "s3:PutEncryptionConfiguration",
        "s3:PutBucketOwnershipControls",
        "s3:PutBucketPolicy",
        "s3:PutBucketPublicAccessBlock"
      ],
      "Resource": "arn:aws:s3:::jv-budget-<AWS_ACCOUNT_ID>-<AWS_REGION>"
    },
    {
      "Sid": "CreateTaggedJVBudgetUserPool",
      "Effect": "Allow",
      "Action": "cognito-idp:CreateUserPool",
      "Resource": "*",
      "Condition": {
        "StringEquals": {
          "aws:RequestTag/Project": "jv-budget-app"
        }
      }
    },
    {
      "Sid": "TagJVBudgetUserPool",
      "Effect": "Allow",
      "Action": "cognito-idp:TagResource",
      "Resource": "arn:aws:cognito-idp:<AWS_REGION>:<AWS_ACCOUNT_ID>:userpool/*",
      "Condition": {
        "StringEquals": {
          "aws:RequestTag/Project": "jv-budget-app"
        }
      }
    },
    {
      "Sid": "ManageJVBudgetUserPoolAndClient",
      "Effect": "Allow",
      "Action": [
        "cognito-idp:CreateUserPoolClient",
        "cognito-idp:DescribeUserPool",
        "cognito-idp:DescribeUserPoolClient",
        "cognito-idp:UpdateUserPool",
        "cognito-idp:UpdateUserPoolClient"
      ],
      "Resource": "arn:aws:cognito-idp:<AWS_REGION>:<AWS_ACCOUNT_ID>:userpool/*",
      "Condition": {
        "StringEquals": {
          "aws:ResourceTag/Project": "jv-budget-app"
        }
      }
    },
    {
      "Sid": "CreateTaggedJVBudgetIdentityPool",
      "Effect": "Allow",
      "Action": "cognito-identity:CreateIdentityPool",
      "Resource": "*",
      "Condition": {
        "StringEquals": {
          "aws:RequestTag/Project": "jv-budget-app"
        }
      }
    },
    {
      "Sid": "TagJVBudgetIdentityPool",
      "Effect": "Allow",
      "Action": "cognito-identity:TagResource",
      "Resource": "arn:aws:cognito-identity:<AWS_REGION>:<AWS_ACCOUNT_ID>:identitypool/*",
      "Condition": {
        "StringEquals": {
          "aws:RequestTag/Project": "jv-budget-app"
        }
      }
    },
    {
      "Sid": "ManageJVBudgetIdentityPool",
      "Effect": "Allow",
      "Action": [
        "cognito-identity:DescribeIdentityPool",
        "cognito-identity:GetIdentityPoolRoles",
        "cognito-identity:UpdateIdentityPool"
      ],
      "Resource": "arn:aws:cognito-identity:<AWS_REGION>:<AWS_ACCOUNT_ID>:identitypool/*",
      "Condition": {
        "StringEquals": {
          "aws:ResourceTag/Project": "jv-budget-app"
        }
      }
    },
    {
      "Sid": "AttachHouseholdRoleToIdentityPool",
      "Effect": "Allow",
      "Action": "cognito-identity:SetIdentityPoolRoles",
      "Resource": "*"
    },
    {
      "Sid": "ManageJVBudgetAuthenticatedRole",
      "Effect": "Allow",
      "Action": [
        "iam:CreateRole",
        "iam:DeleteRolePolicy",
        "iam:GetRole",
        "iam:GetRolePolicy",
        "iam:PutRolePolicy",
        "iam:UpdateAssumeRolePolicy"
      ],
      "Resource": "arn:aws:iam::<AWS_ACCOUNT_ID>:role/jv-budget-jv-budget-app-authenticated"
    },
    {
      "Sid": "PassHouseholdRoleOnlyToCognitoIdentity",
      "Effect": "Allow",
      "Action": "iam:PassRole",
      "Resource": "arn:aws:iam::<AWS_ACCOUNT_ID>:role/jv-budget-jv-budget-app-authenticated",
      "Condition": {
        "StringEquals": {
          "iam:PassedToService": "cognito-identity.amazonaws.com"
        }
      }
    }
  ]
}
```

The S3 bucket, user pool, identity pool, and authenticated household role use CloudFormation retention policies to protect household data and accounts from accidental stack deletion or replacement. This role intentionally has no permission to delete those resources. The Cognito `SetIdentityPoolRoles` API does not support resource-level IAM scoping, so that one action uses `Resource: "*"`; the workflow's OIDC trust remains restricted to this repository's `main` branch.

The CloudFormation change-set actions above are scoped to the stack ARN. AWS's [CloudFormation service authorization reference](https://docs.aws.amazon.com/service-authorization/latest/reference/list_cloudformation.html) lists the stack as the required resource type for `CreateChangeSet`, `DescribeChangeSet`, `ExecuteChangeSet`, and `DeleteChangeSet`; their change-set name is a separate condition key.

Do not attach `AdministratorAccess` or `PowerUserAccess` to this role. After the first deployment, the workflow's CloudFormation outputs provide the bucket, User Pool, app client, and Identity Pool IDs needed by the app.
