import { v1 } from '@google-cloud/firestore';
import { logger } from 'firebase-functions/v2';
import { defineString } from 'firebase-functions/params';
import { onSchedule } from 'firebase-functions/v2/scheduler';

/**
 * Nightly Firestore export to Cloud Storage: the safety net behind everything
 * else. Restore steps are in docs/BACKUP-RESTORE.md.
 *
 * Setup (once per project, see the README): create the bucket, give the
 * function's service account `roles/datastore.importExportAdmin` and
 * `roles/storage.admin` on that bucket, and optionally set BACKUP_BUCKET.
 */

/** Bucket name; empty means "{project}-firestore-backups". */
const BACKUP_BUCKET = defineString('BACKUP_BUCKET', { default: '' });

/** The date part of an export folder, in Colombo time: 2026-12-12. */
export function backupDate(now: Date): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Colombo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

/** gs://{bucket}/{date}: one folder per night, so an old export is never overwritten. */
export function exportPrefix(bucket: string, now: Date): string {
  const name = bucket.replace(/^gs:\/\//, '').replace(/\/+$/, '');
  if (!/^[a-z0-9][a-z0-9._-]{1,220}[a-z0-9]$/.test(name)) {
    throw new Error(`Invalid backup bucket name: ${bucket}`);
  }
  return `gs://${name}/${backupDate(now)}`;
}

export function resolveBucket(configured: string, projectId: string): string {
  return configured.trim() !== '' ? configured.trim() : `${projectId}-firestore-backups`;
}

export const nightlyFirestoreExport = onSchedule(
  {
    schedule: '0 1 * * *',
    timeZone: 'Asia/Colombo',
    timeoutSeconds: 540,
    retryCount: 1,
  },
  async () => {
    const projectId = process.env.GCLOUD_PROJECT ?? process.env.GOOGLE_CLOUD_PROJECT ?? '';
    if (!projectId) throw new Error('The project id is not available.');
    const outputUriPrefix = exportPrefix(
      resolveBucket(BACKUP_BUCKET.value(), projectId),
      new Date(),
    );

    const client = new v1.FirestoreAdminClient();
    const name = client.databasePath(projectId, '(default)');
    try {
      // The export runs as a long operation inside Firestore; starting it is enough.
      const [operation] = await client.exportDocuments({
        name,
        outputUriPrefix,
        collectionIds: [], // all collections
      });
      logger.info('Firestore export started', {
        fn: 'nightlyFirestoreExport',
        kind: 'schedule',
        outputUriPrefix,
        operation: operation.name ?? '',
      });
    } catch (error) {
      logger.error('Firestore export failed', {
        fn: 'nightlyFirestoreExport',
        kind: 'schedule',
        outputUriPrefix,
        error: error instanceof Error ? error.message : String(error),
      });
      throw error;
    }
  },
);
