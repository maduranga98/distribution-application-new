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
    await storage.ref(`companies/${COMPANY_A}/stockPhotos/d1/seed.png`).put(bytes(10), PNG);
    await storage.ref(`companies/${COMPANY_A}/stockPhotos/d2/seed.png`).put(bytes(10), PNG);
    await storage.ref(`companies/${COMPANY_A}/expenseReceipts/d1/seed.png`).put(bytes(10), PNG);
    await storage.ref(`companies/${COMPANY_A}/expenseReceipts/d2/seed.png`).put(bytes(10), PNG);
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

describe('product images', () => {
  const image = (name: string) => `companies/${COMPANY_A}/products/${name}`;

  it('are readable by everyone in the company, not by another company', async () => {
    await env.withSecurityRulesDisabled(async (context) => {
      await context.storage().ref(image('p1-1.webp')).put(bytes(10), { contentType: 'image/webp' });
    });
    for (const key of ['ownerA', 'storeA', 'distributorA1', 'repA1'] as const) {
      await assertSucceeds(as(env, key).storage().ref(image('p1-1.webp')).getMetadata());
    }
    await assertFails(as(env, 'ownerB').storage().ref(image('p1-1.webp')).getMetadata());
  });

  it('are uploaded by owner and manager as small images, never replaced', async () => {
    await assertSucceeds(upload('ownerA', image('p1-2.png'), 100, PNG));
    await assertSucceeds(upload('managerA', image('p2-1.png'), 100, PNG));
    await assertFails(upload('ownerA', image('p1-2.png'), 100, PNG));
    await assertFails(upload('storeA', image('p3-1.png'), 100, PNG));
    await assertFails(upload('distributorA1', image('p3-2.png'), 100, PNG));
    await assertFails(upload('ownerA', image('p4.svg'), 10, { contentType: 'image/svg+xml' }));
    await assertFails(upload('ownerA', image('p4.pdf'), 10, PDF));
    await assertFails(upload('ownerA', image('big.png'), 3 * 1024 * 1024, PNG));
    await assertFails(upload('ownerB', image('p5.png'), 10, PNG));
  });

  it('are deleted by staff only', async () => {
    await env.withSecurityRulesDisabled(async (context) => {
      await context.storage().ref(image('p9.png')).put(bytes(10), PNG);
    });
    await assertFails(as(env, 'storeA').storage().ref(image('p9.png')).delete());
    await assertSucceeds(as(env, 'managerA').storage().ref(image('p9.png')).delete());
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

describe('stock photos', () => {
  const photo = (scope: string, name: string) =>
    `companies/${COMPANY_A}/stockPhotos/${scope}/${name}`;
  const read = (key: UserKey, path: string) => as(env, key).storage().ref(path).getMetadata();

  it('can be added by a distributor to its own folder only, as an image', async () => {
    await assertSucceeds(upload('distributorA1', photo('d1', 'new.png'), 100, PNG));
    await assertFails(upload('distributorA1', photo('d2', 'new.png'), 100, PNG));
    await assertFails(upload('distributorA1', photo('company', 'new.png'), 100, PNG));
    await assertFails(upload('distributorA1', photo('d1', 'n.pdf'), 100, PDF));
    await assertFails(upload('distributorA1', photo('d1', 'big.png'), 6 * 1024 * 1024, PNG));
    await assertFails(upload('ownerB', photo('d1', 'b.png'), 100, PNG));
  });

  it('can be added by staff in any folder, and is write-once', async () => {
    await assertSucceeds(upload('ownerA', photo('company', 'o.png'), 100, PNG));
    await assertSucceeds(upload('managerA', photo('d2', 'm.png'), 100, PNG));
    await assertFails(upload('distributorA1', photo('d1', 'seed.png'), 100, PNG));
  });

  it('is read within its scope: the distributor and staff, never another distributor', async () => {
    await assertSucceeds(read('distributorA1', photo('d1', 'seed.png')));
    await assertSucceeds(read('managerA', photo('d2', 'seed.png')));
    await assertFails(read('distributorA1', photo('d2', 'seed.png')));
    await assertFails(read('ownerB', photo('d1', 'seed.png')));
  });

  it('is never deleted by a client', async () => {
    await assertFails(as(env, 'ownerA').storage().ref(photo('d1', 'seed.png')).delete());
    await assertFails(as(env, 'distributorA1').storage().ref(photo('d1', 'seed.png')).delete());
  });
});

describe('expense receipts', () => {
  const receipt = (scope: string, name: string) =>
    `companies/${COMPANY_A}/expenseReceipts/${scope}/${name}`;
  const read = (key: UserKey, path: string) => as(env, key).storage().ref(path).getMetadata();

  it('can be added by a distributor to its own folder only, as an image', async () => {
    await assertSucceeds(upload('distributorA1', receipt('d1', 'new.png'), 100, PNG));
    await assertFails(upload('distributorA1', receipt('d2', 'new.png'), 100, PNG));
    await assertFails(upload('distributorA1', receipt('company', 'new.png'), 100, PNG));
    await assertFails(upload('distributorA1', receipt('d1', 'n.pdf'), 100, PDF));
    await assertFails(upload('distributorA1', receipt('d1', 'big.png'), 6 * 1024 * 1024, PNG));
    await assertFails(upload('ownerB', receipt('d1', 'b.png'), 100, PNG));
  });

  it('is write-once and never deleted by a client', async () => {
    await assertFails(upload('distributorA1', receipt('d1', 'seed.png'), 100, PNG));
    await assertFails(as(env, 'distributorA1').storage().ref(receipt('d1', 'seed.png')).delete());
    await assertFails(as(env, 'ownerA').storage().ref(receipt('d1', 'seed.png')).delete());
  });

  it('is read within its scope: the distributor and staff, never another distributor', async () => {
    await assertSucceeds(read('distributorA1', receipt('d1', 'seed.png')));
    await assertSucceeds(read('managerA', receipt('d2', 'seed.png')));
    await assertFails(read('distributorA1', receipt('d2', 'seed.png')));
    await assertFails(read('ownerB', receipt('d1', 'seed.png')));
  });
});
