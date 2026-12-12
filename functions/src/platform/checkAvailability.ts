import { onCall } from 'firebase-functions/v2/https';
import { callable } from '../observe/log';
import { adminAuth, adminDb } from '../admin';
import { parseInput } from '../auth/schemas';
import { companyNameKey } from './fields';
import { requireActivePlatformAdmin } from './guard';
import { availabilitySchema } from './schemas';

export type AvailabilityResult = { nameTaken: boolean; emailTaken: boolean };

/**
 * Lets the create-company wizard warn early. createCompany checks both again,
 * so this is a convenience, not the guarantee.
 */
export const checkCompanyAvailability = onCall<unknown, Promise<AvailabilityResult>>(
  callable('checkCompanyAvailability', async (request) => {
    await requireActivePlatformAdmin(request);
    const { name, ownerEmail } = parseInput(availabilitySchema, request.data);

    let nameTaken = false;
    if (name) {
      const key = companyNameKey(name);
      nameTaken = key !== '' && (await adminDb().doc(`platformCompanyNames/${key}`).get()).exists;
    }

    let emailTaken = false;
    if (ownerEmail) {
      try {
        await adminAuth().getUserByEmail(ownerEmail);
        emailTaken = true;
      } catch (error) {
        if ((error as { code?: string }).code !== 'auth/user-not-found') throw error;
      }
    }
    return { nameTaken, emailTaken };
  }),
);
