import { GetObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { fetchAuthSession } from 'aws-amplify/auth';
import { awsBackend } from './awsBackend';
import { emptyHouseholdData, hasHouseholdData, mergeHouseholdData } from './householdSync.mjs';
import type { HouseholdSyncData } from './householdSync.mjs';

type StoredHousehold = {
  schemaVersion: 1 | 2;
  householdId: string;
  updatedAt: string;
  data: HouseholdSyncData;
};

export class HouseholdSyncConflictError extends Error {
  readonly conflicts: string[];
  readonly remoteData: HouseholdSyncData;

  constructor(conflicts: string[], remoteData: HouseholdSyncData) {
    super('A shared household record changed on more than one device.');
    this.name = 'HouseholdSyncConflictError';
    this.conflicts = conflicts;
    this.remoteData = remoteData;
  }
}

export class HouseholdSyncMissingError extends Error {
  constructor() {
    super('The household S3 record is missing. Your local data is still saved on this device.');
    this.name = 'HouseholdSyncMissingError';
  }
}

export class HouseholdSyncBusyError extends Error {
  constructor() {
    super('Another household update kept arriving. Try syncing again in a moment.');
    this.name = 'HouseholdSyncBusyError';
  }
}

function notFound(error: unknown) {
  const candidate = error as { name?: string; $metadata?: { httpStatusCode?: number } };
  return candidate.name === 'NoSuchKey' || candidate.name === 'NotFound';
}

function isPreconditionFailed(error: unknown) {
  const candidate = error as { name?: string; $metadata?: { httpStatusCode?: number } };
  return candidate.name === 'PreconditionFailed' || candidate.$metadata?.httpStatusCode === 412;
}

async function bodyToText(body: unknown): Promise<string> {
  const stream = body as {
    transformToString?: () => Promise<string>;
    text?: () => Promise<string>;
    arrayBuffer?: () => Promise<ArrayBuffer>;
  } | null;
  if (!stream) throw new Error('S3 returned an empty household record.');
  if (stream.transformToString) return stream.transformToString();
  if (stream.text) return stream.text();
  if (stream.arrayBuffer) return new TextDecoder().decode(await stream.arrayBuffer());
  throw new Error('This device cannot read the S3 response body.');
}

async function readRemote(client: S3Client, key: string) {
  try {
    const output = await client.send(new GetObjectCommand({ Bucket: awsBackend.householdBucket, Key: key }));
    if (!output.ETag) throw new Error('The S3 household record has no ETag for safe updates.');
    const parsed = JSON.parse(await bodyToText(output.Body)) as StoredHousehold;
    if ((parsed.schemaVersion !== 1 && parsed.schemaVersion !== 2) || parsed.householdId !== awsBackend.householdId || !parsed.data) {
      throw new Error('The S3 household record has an unsupported format.');
    }
    return { stored: parsed, etag: output.ETag };
  } catch (error) {
    if (notFound(error)) return null;
    throw error;
  }
}

async function writeRemote(client: S3Client, key: string, data: HouseholdSyncData, etag: string | null) {
  const record: StoredHousehold = {
    schemaVersion: data.resetId ? 2 : 1,
    householdId: awsBackend.householdId,
    updatedAt: new Date().toISOString(),
    data,
  };
  await client.send(new PutObjectCommand({
    Bucket: awsBackend.householdBucket,
    Key: key,
    Body: JSON.stringify(record),
    ContentType: 'application/json',
    ...(etag ? { IfMatch: etag } : { IfNoneMatch: '*' }),
  }));
  return data;
}

export async function syncHouseholdData(
  localData: HouseholdSyncData,
  baselineData: HouseholdSyncData | null,
) {
  if (!awsBackend.isConfigured) throw new Error('AWS household settings are not configured for this app build.');
  const session = await fetchAuthSession();
  if (!session.credentials) throw new Error('Sign in again to sync the household.');
  const client = new S3Client({ region: awsBackend.awsRegion, credentials: session.credentials });
  const key = `households/${awsBackend.householdId}/sync/household.json`;
  const empty = emptyHouseholdData();

  try {
    for (let attempt = 0; attempt < 4; attempt += 1) {
      const remote = await readRemote(client, key);
      if (!remote) {
        if (baselineData && hasHouseholdData(baselineData)) throw new HouseholdSyncMissingError();
        if (!hasHouseholdData(localData)) return { data: localData, baselineData: localData, changedRemote: false };
        try {
          await writeRemote(client, key, localData, null);
          return { data: localData, baselineData: localData, changedRemote: true };
        } catch (error) {
          if (isPreconditionFailed(error)) continue;
          throw error;
        }
      }

      const merged = mergeHouseholdData(baselineData ?? empty, localData, remote.stored.data);
      if (merged.conflicts.length) throw new HouseholdSyncConflictError(merged.conflicts, remote.stored.data);
      if (JSON.stringify(merged.data) === JSON.stringify(remote.stored.data)) {
        return { data: merged.data, baselineData: merged.data, changedRemote: false };
      }

      try {
        await writeRemote(client, key, merged.data, remote.etag);
        return { data: merged.data, baselineData: merged.data, changedRemote: true };
      } catch (error) {
        if (isPreconditionFailed(error)) continue;
        throw error;
      }
    }
  } finally {
    client.destroy();
  }

  throw new HouseholdSyncBusyError();
}
