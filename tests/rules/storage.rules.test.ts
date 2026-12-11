import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';
import {
  assertFails,
  assertSucceeds,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import { COMPANY_A, as, createEnv, type UserKey } from './helpers';

let env: RulesTestEnvironment;

const PNG = { contentType: 'image/png' };
const PDF = { contentType: 'application/pdf' };
const bytes = (size: number) => new Uint8Array(size).fill(1);

/** Uploads as a user; UploadTask is thenable, so wrap it in a real promise. */
async function upload(
  key: UserKey,
  path: string,
  size: number,
  metadata: { contentType: string },
): Promise<void> {
  await as(env, key).storage().ref(path).put(bytes(size), metadata);
}

beforeAll(async () => {
  env = await createEnv({ storage: true });
});

afterAll(async () => {
  await env.cleanup();
});

beforeEach(async () => {
  await env.clearStorage();
  await env.withSecurityRulesDisabled(async (context) => {
    const storage = context.storage();
    await storage.ref(`companies/${COMPANY_A}/logo/logo.png`).put(bytes(10), PNG);
    await storage.ref(`companies/${COMPANY_A}/attachments/d1/note.pdf`).put(bytes(10), PDF);
    await storage.ref(`companies/${COMPANY_A}/attachments/d2/note.pdf`).put(bytes(10), PDF);
    await storage.ref(`companies/${COMPANY_A}/attachments/company/memo.pdf`).put(bytes(10), PDF);
  });
});

describe('logos', () => {
  const logo = (name: string) => `companies/${COMPANY_A}/logo/${name}`;

  it('are readable inside the company and not from another company', async () => {
    await assertSucceeds(as(env, 'repA1').storage().ref(logo('logo.png')).getMetadata());
    await assertFails(as(env, 'ownerB').storage().ref(logo('logo.png')).getMetadata());
    await assertFails(env.unauthenticatedContext().storage().ref(logo('logo.png')).getMetadata());
  });

  it('are writable by owner and manager only, as small images', async () => {
    await assertSucceeds(upload('managerA', logo('new.png'), 100, PNG));
    await assertFails(upload('storeA', logo('new2.png'), 100, PNG));
    await assertFails(upload('distributorA1', logo('new3.png'), 100, PNG));
    await assertFails(upload('ownerA', logo('a.svg'), 10, { contentType: 'image/svg+xml' }));
    await assertFails(upload('ownerA', logo('big.png'), 3 * 1024 * 1024, PNG));
  });

  it('cannot be written into another company', async () => {
    await assertFails(upload('ownerB', logo('x.png'), 10, PNG));
  });
});

describe('attachments', () => {
  const file = (scope: string, name: string) =>
    `companies/${COMPANY_A}/attachments/${scope}/${name}`;
  const read = (key: UserKey, path: string) => as(env, key).storage().ref(path).getMetadata();

  it('are scoped to the distributor for distributors and reps', async () => {
    await assertSucceeds(read('distributorA1', file('d1', 'note.pdf')));
    await assertFails(read('distributorA1', file('d2', 'note.pdf')));
    await assertFails(read('distributorA1', file('company', 'memo.pdf')));
    await assertSucceeds(read('repA1', file('d1', 'note.pdf')));
    await assertFails(read('repA1', file('d2', 'note.pdf')));
  });

  it('are open to staff and store users in every scope', async () => {
    await assertSucceeds(read('managerA', file('d2', 'note.pdf')));
    await assertSucceeds(read('storeA', file('company', 'memo.pdf')));
  });

  it('are never readable from another company', async () => {
    await assertFails(read('ownerB', file('d1', 'note.pdf')));
  });

  it('accept new images and PDFs in the allowed scope, never replacements', async () => {
    await assertSucceeds(upload('repA1', file('d1', 'new.png'), 50, PNG));
    await assertFails(upload('repA1', file('d2', 'new.png'), 50, PNG));
    await assertFails(upload('repA1', file('d1', 'note.pdf'), 50, PDF));
    await assertFails(
      upload('repA1', file('d1', 'run.exe'), 50, { contentType: 'application/octet-stream' }),
    );
  });

  it('can be deleted by staff only', async () => {
    await assertFails(as(env, 'repA1').storage().ref(file('d1', 'note.pdf')).delete());
    await assertSucceeds(as(env, 'ownerA').storage().ref(file('d1', 'note.pdf')).delete());
  });
});
