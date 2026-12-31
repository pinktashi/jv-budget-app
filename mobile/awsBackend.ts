import { Amplify } from 'aws-amplify';

const awsRegion = process.env.EXPO_PUBLIC_AWS_REGION?.trim() ?? '';
const userPoolId = process.env.EXPO_PUBLIC_COGNITO_USER_POOL_ID?.trim() ?? '';
const userPoolClientId = process.env.EXPO_PUBLIC_COGNITO_USER_POOL_CLIENT_ID?.trim() ?? '';
const identityPoolId = process.env.EXPO_PUBLIC_COGNITO_IDENTITY_POOL_ID?.trim() ?? '';
const householdBucket = process.env.EXPO_PUBLIC_HOUSEHOLD_BUCKET?.trim() ?? '';
const householdId = process.env.EXPO_PUBLIC_HOUSEHOLD_ID?.trim() || 'primary';

export const awsBackend = {
  awsRegion,
  userPoolId,
  userPoolClientId,
  identityPoolId,
  householdBucket,
  householdId,
  isConfigured: Boolean(awsRegion && userPoolId && userPoolClientId && identityPoolId && householdBucket),
};

export function configureAwsBackend() {
  if (!awsBackend.isConfigured) return false;

  Amplify.configure({
    Auth: {
      Cognito: {
        userPoolId: awsBackend.userPoolId,
        userPoolClientId: awsBackend.userPoolClientId,
        identityPoolId: awsBackend.identityPoolId,
        loginWith: { email: true },
      },
    },
  });

  return true;
}
