import { mapsUrl } from '../../lib/customers';
import { t } from '../../lib/i18n';

type Props = {
  latitude: number | null;
  longitude: number | null;
  className?: string;
};

/** An "Open in Maps" link for a customer's pin; plain text when there is no location. */
export function MapLink({ latitude, longitude, className = '' }: Props) {
  const url = mapsUrl(latitude, longitude);
  if (!url) return <span className="text-neutral-500">{t('customers.map.none')}</span>;
  return (
    <a
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      className={`font-medium text-accent-700 hover:underline ${className}`}
    >
      {t('customers.map.open')}
    </a>
  );
}
