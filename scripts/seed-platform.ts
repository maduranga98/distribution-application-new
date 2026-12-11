/**
 * Local seed: creates a platform admin and a demo company through the
 * createCompany callable. Emulators only.
 *
 *   npm run emulators          (in one terminal)
 *   npm run seed:platform      (in another)
 *   npm run seed:platform -- --mode direct
 */
import {
  CallableError,
  PROJECT_ID,
  callCallable,
  ensurePlatformAdmin,
  signIn,
} from './emulator-client';

type CreateCompanyResult = {
  companyId: string;
  ownerUid: string;
  ownerEmail: string;
  temporaryPassword: string;
};

const ADMIN_EMAIL = 'platform-admin@example.com';
const ADMIN_PASSWORD = 'Admin-Local-1234';

function readMode(): 'principal' | 'direct' {
  const index = process.argv.indexOf('--mode');
  const value = index >= 0 ? process.argv[index + 1] : 'principal';
  if (value !== 'principal' && value !== 'direct') {
    throw new Error(`--mode must be "principal" or "direct", got "${value}"`);
  }
  return value;
}

async function main(): Promise<void> {
  const mode = readMode();
  console.log(`Seeding emulator project "${PROJECT_ID}" (${mode} company)`);

  await ensurePlatformAdmin(ADMIN_EMAIL, ADMIN_PASSWORD);
  const idToken = await signIn(ADMIN_EMAIL, ADMIN_PASSWORD);

  const suffix = Date.now().toString(36).slice(-4);
  const result = await callCallable<CreateCompanyResult>(
    'createCompany',
    {
      name: mode === 'direct' ? 'Demo Direct Distribution' : 'Demo Foods Lanka',
      mode,
      invoicePrefix: 'DEMO',
      plan: 'standard',
      ownerName: 'Demo Owner',
      ownerEmail: `owner-${suffix}@example.com`,
    },
    idToken,
  );

  console.log('\nPlatform admin');
  console.log(`  email:    ${ADMIN_EMAIL}`);
  console.log(`  password: ${ADMIN_PASSWORD}`);
  console.log('\nDemo company');
  console.log(`  companyId: ${result.companyId}`);
  console.log(`  owner:     ${result.ownerEmail}`);
  console.log(`  password:  ${result.temporaryPassword} (temporary)`);
  console.log('\nSign in at http://localhost:5173 with VITE_USE_EMULATORS=true.');
}

main().catch((error: unknown) => {
  if (error instanceof CallableError) {
    console.error(`createCompany failed: ${error.status} ${error.message}`);
  } else {
    console.error(error);
  }
  console.error('Are the emulators running (npm run emulators)?');
  process.exitCode = 1;
});
