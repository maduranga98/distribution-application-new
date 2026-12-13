import { useEffect, useState } from 'react';
import { photoUrl } from '../../data/marketReturnsApi';
import { t } from '../../lib/i18n';

/** Thumbnails of stored photos, each opening full size. A photo that cannot load shows a note. */
export function ReturnPhotos({ paths }: { paths: readonly string[] }) {
  const [urls, setUrls] = useState<ReadonlyMap<string, string | null>>(new Map());
  const key = paths.join('|');

  useEffect(() => {
    let cancelled = false;
    const list = key === '' ? [] : key.split('|');
    void Promise.all(
      list.map(async (path) => [path, await photoUrl(path).catch(() => null)] as const),
    ).then((entries) => {
      if (!cancelled) setUrls(new Map(entries));
    });
    return () => {
      cancelled = true;
    };
  }, [key]);

  if (paths.length === 0) {
    return <p className="text-sm text-neutral-500">{t('marketReturns.detail.noPhotos')}</p>;
  }
  return (
    <ul className="flex flex-wrap gap-3">
      {paths.map((path) => {
        const url = urls.get(path);
        return (
          <li key={path} className="h-28 w-28 overflow-hidden rounded-lg border border-neutral-200">
            {url ? (
              <a href={url} target="_blank" rel="noopener noreferrer">
                <img src={url} alt="" className="h-full w-full object-cover" />
              </a>
            ) : (
              <span className="flex h-full items-center justify-center p-2 text-center text-xs text-neutral-500">
                {url === null ? t('marketReturns.detail.photoError') : ''}
              </span>
            )}
          </li>
        );
      })}
    </ul>
  );
}
