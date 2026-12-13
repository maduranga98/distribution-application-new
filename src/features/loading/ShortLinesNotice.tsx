import { shortLineText, type ShortLine } from '../../data/loadingApi';
import { t } from '../../lib/i18n';
import type { Product } from '../../lib/products';

type Props = {
  lines: readonly ShortLine[];
  products: ReadonlyMap<string, Product>;
};

/** The lines the warehouse could not serve when a loading was posted. Nothing was posted. */
export function ShortLinesNotice({ lines, products }: Props) {
  if (lines.length === 0) return null;
  return (
    <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-5 py-4 text-sm text-red-800">
      <p className="font-medium">{t('loading.short.title')}</p>
      <p className="mt-1">{t('loading.short.body')}</p>
      <ul className="mt-2 list-disc pl-5">
        {lines.map((line) => {
          const product = products.get(line.productId);
          return (
            <li key={line.productId}>
              {shortLineText(line, product?.packSize ?? 1, product?.baseUnit ?? 'pcs')}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
