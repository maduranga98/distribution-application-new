import { FieldPath, type CollectionReference } from 'firebase-admin/firestore';
import { logger } from 'firebase-functions/v2';
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import { callable } from '../observe/log';
import { adminDb } from '../admin';
import { parseInput } from '../auth/schemas';
import { auditData } from './audit';
import { requireActivePlatformAdmin } from './guard';
import { companyIdSchema } from './schemas';
import { toJson } from './serialize';
import { defaultBucket, signedReadUrl } from './storage';

const PAGE_SIZE = 500;
const URL_LIFETIME_MS = 15 * 60 * 1000;

export type ExportCompanyResult = {
  /** A private, short-lived download link. */
  url: string;
  path: string;
  expiresAt: string;
  documents: number;
};

type Sink = { write: (chunk: string) => Promise<void>; documents: number };

/**
 * Streams a collection (and every collection nested under its documents) into
 * the file as JSON: `[{"id":"…","data":{…},"collections":{"name":[…]}}, …]`.
 * Documents are read a page at a time, so memory use does not grow with the
 * size of the company.
 */
async function writeCollection(sink: Sink, collection: CollectionReference): Promise<void> {
  await sink.write('[');
  let first = true;
  let last: FirebaseFirestore.QueryDocumentSnapshot | undefined;
  for (;;) {
    let query = collection.orderBy(FieldPath.documentId()).limit(PAGE_SIZE);
    if (last) query = query.startAfter(last);
    const page = await query.get();
    if (page.empty) break;
    const nested = await Promise.all(page.docs.map((doc) => doc.ref.listCollections()));
    for (const [index, doc] of page.docs.entries()) {
      sink.documents += 1;
      await sink.write(
        `${first ? '' : ','}{"id":${JSON.stringify(doc.id)},"data":${JSON.stringify(toJson(doc.data()))}`,
      );
      first = false;
      const children = nested[index] ?? [];
      if (children.length > 0) {
        await sink.write(',"collections":{');
        for (const [position, child] of children.entries()) {
          await sink.write(`${position === 0 ? '' : ','}${JSON.stringify(child.id)}:`);
          await writeCollection(sink, child);
        }
        await sink.write('}');
      }
      await sink.write('}');
    }
    last = page.docs[page.docs.length - 1];
    if (page.size < PAGE_SIZE) break;
  }
  await sink.write(']');
}

/**
 * Platform admins only. Writes every document of the company, with its nested
 * collections, to a private file in Cloud Storage and returns a signed link
 * that works for 15 minutes. Auth accounts and stored files are not included.
 * The file is never publicly readable: storage.rules deny all client access.
 */
export const exportCompanyData = onCall<unknown, Promise<ExportCompanyResult>>(
  { timeoutSeconds: 540, memory: '1GiB' },
  callable('exportCompanyData', async (request) => {
    const actor = await requireActivePlatformAdmin(request);
    const { companyId } = parseInput(companyIdSchema, request.data);

    const db = adminDb();
    const companyRef = db.doc(`companies/${companyId}`);
    const company = await companyRef.get();
    if (!company.exists) throw new HttpsError('not-found', 'Company not found.');

    const exportedAt = new Date();
    const path = `platformExports/${companyId}/${exportedAt.toISOString().replace(/[:.]/g, '-')}.json`;
    const file = defaultBucket().file(path);
    const stream = file.createWriteStream({ contentType: 'application/json', resumable: false });
    const failed = new Promise<never>((_, reject) => stream.once('error', reject));
    const sink: Sink = {
      documents: 0,
      write: (chunk) =>
        Promise.race([
          new Promise<void>((resolve, reject) =>
            stream.write(chunk, (error) => (error ? reject(error) : resolve())),
          ),
          failed,
        ]),
    };

    try {
      await sink.write(
        `{"exportedAt":${JSON.stringify(exportedAt.toISOString())},"companyId":${JSON.stringify(
          companyId,
        )},"company":${JSON.stringify(toJson(company.data()))},"collections":{`,
      );
      const collections = await companyRef.listCollections();
      for (const [index, collection] of collections.entries()) {
        await sink.write(`${index === 0 ? '' : ','}${JSON.stringify(collection.id)}:`);
        await writeCollection(sink, collection);
      }
      await sink.write('}}');
      await Promise.race([new Promise<void>((resolve) => stream.end(resolve)), failed]);
    } catch (error) {
      logger.error('Company export failed', { companyId, error });
      stream.destroy();
      await file.delete({ ignoreNotFound: true }).catch(() => undefined);
      throw new HttpsError('internal', 'The export could not be written.');
    }

    const expires = Date.now() + URL_LIFETIME_MS;
    const url = await signedReadUrl(file, expires);
    await db.collection('platformAuditLog').add(
      auditData({
        what: 'company.export',
        companyId,
        actor,
        detail: { path, documents: sink.documents },
      }),
    );
    return { url, path, expiresAt: new Date(expires).toISOString(), documents: sink.documents };
  }),
);
