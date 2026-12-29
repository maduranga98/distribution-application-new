import { httpsCallable } from 'firebase/functions';
import { functions } from '../firebase';
import { signInField } from '../lib/signInName';

type Request = {
  email?: string;
  username?: string;
  displayName: string;
  phone: string | null;
  role: 'distributor';
  distributorId: string;
};

export type DistributorLogin = {
  uid: string;
  email: string;
  /** Shown once; the user must change it at first sign-in. */
  temporaryPassword: string;
};

type Response = DistributorLogin & { role: string };

const callable = httpsCallable<Request, Response>(functions, 'createUser');

/** The username or email already belongs to a user. */
export class LoginExistsError extends Error {
  constructor() {
    super('A user with this sign-in name already exists.');
    this.name = 'LoginExistsError';
  }
}

/**
 * Creates a distributor login through the createUser callable. The company is
 * taken from the caller's claims on the server; only the distributor id is sent.
 */
export async function createDistributorLogin({
  signInName: typed,
  ...input
}: {
  distributorId: string;
  signInName: string;
  displayName: string;
  phone: string | null;
}): Promise<DistributorLogin> {
  try {
    const { data } = await callable({ ...input, ...signInField(typed), role: 'distributor' });
    return { uid: data.uid, email: data.email, temporaryPassword: data.temporaryPassword };
  } catch (error) {
    if (typeof error === 'object' && error !== null && 'code' in error) {
      if ((error as { code: unknown }).code === 'functions/already-exists') {
        throw new LoginExistsError();
      }
    }
    throw error;
  }
}
