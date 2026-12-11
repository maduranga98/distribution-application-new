import { httpsCallable } from 'firebase/functions';
import { functions } from '../firebase';

type Request = {
  email: string;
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

/** The email already belongs to a user. */
export class LoginExistsError extends Error {
  constructor() {
    super('A user with this email already exists.');
    this.name = 'LoginExistsError';
  }
}

/**
 * Creates a distributor login through the createUser callable. The company is
 * taken from the caller's claims on the server; only the distributor id is sent.
 */
export async function createDistributorLogin(input: {
  distributorId: string;
  email: string;
  displayName: string;
  phone: string | null;
}): Promise<DistributorLogin> {
  try {
    const { data } = await callable({ ...input, role: 'distributor' });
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
