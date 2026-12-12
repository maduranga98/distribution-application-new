import { useEffect, useState } from 'react';
import { collection, onSnapshot } from 'firebase/firestore';
import { db } from '../firebase';
import { parsePlatformUser, type PlatformUser } from '../lib/platform';
import type { Loaded } from './useLoad';

/** The platform administrators, live. */
export function usePlatformUsers(): Loaded<PlatformUser[]> {
  const [state, setState] = useState<Loaded<PlatformUser[]>>({ status: 'loading' });

  useEffect(
    () =>
      onSnapshot(
        collection(db, 'platformUsers'),
        (snapshot) =>
          setState({
            status: 'ready',
            value: snapshot.docs.map((doc) => parsePlatformUser(doc.id, doc.data())),
          }),
        (error) => setState({ status: 'error', message: error.message }),
      ),
    [],
  );

  return state;
}
