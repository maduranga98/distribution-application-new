import { useEffect, useState } from 'react';
import { doc, onSnapshot } from 'firebase/firestore';
import { db } from '../firebase';

/** The outlet's picture as a data URL, or null when it has none (or it cannot be read). */
export function useCustomerPhoto(companyId: string, customerId: string): string | null {
  const [image, setImage] = useState<{ id: string; url: string } | null>(null);
  useEffect(
    () =>
      onSnapshot(
        doc(db, 'companies', companyId, 'customerPhotos', customerId),
        (snapshot) => {
          const url: unknown = snapshot.get('image');
          setImage(typeof url === 'string' ? { id: customerId, url } : null);
        },
        () => setImage(null),
      ),
    [companyId, customerId],
  );
  return image?.id === customerId ? image.url : null;
}
