import { Link } from 'react-router-dom';
import { t } from '../../lib/i18n';
import type { NegativeLocation } from '../../lib/stock';
import { locationLabel, type LocationNames } from '../../lib/stockLocations';

type Props = { locations: readonly NegativeLocation[]; names: LocationNames };

/** Lists every location holding negative stock, each linking to its movements. */
export function NegativeStockBanner({ locations, names }: Props) {
  if (locations.length === 0) return null;
  return (
    <div role="alert" className="mb-6 rounded-xl border border-red-200 bg-red-50 p-4">
      <p className="text-sm font-semibold text-red-800">
        {t('stock.negative.title', { count: locations.length })}
      </p>
      <p className="mt-1 text-sm text-red-800">{t('stock.negative.body')}</p>
      <ul className="mt-3 flex flex-col gap-1.5 text-sm text-red-800">
        {locations.map((entry) => (
          <li key={entry.location} className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="font-medium">{locationLabel(entry.location, names)}</span>
            <span>
              {t('stock.negative.detail', { products: entry.products, units: entry.shortBy })}
            </span>
            <Link
              to={`/stock/movements?location=${encodeURIComponent(entry.location)}`}
              className="underline underline-offset-2 hover:text-red-900"
            >
              {t('stock.negative.view')}
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
