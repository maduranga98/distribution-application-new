import type { ReactNode } from 'react';
import { formatDateTime } from '../../lib/dates';
import { t } from '../../lib/i18n';
import { formatLkr } from '../../lib/money';
import type { Product } from '../../lib/products';
import { formatQuantityWithTotal, unitLabel } from '../../lib/units';
import { Card } from '../../ui';

type Props = {
  product: Product;
  categoryName: string;
  brandName: string;
  showCost: boolean;
};

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-4 py-2.5">
      <dt className="text-sm text-neutral-500">{label}</dt>
      <dd className="text-right text-sm text-neutral-900">{children || '—'}</dd>
    </div>
  );
}

export function OverviewTab({ product, categoryName, brandName, showCost }: Props) {
  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <Card title={t('products.overview.details')}>
        {product.imageUrl && (
          <img
            src={product.imageUrl}
            alt={t('products.form.imageAlt')}
            className="mb-4 size-32 rounded-xl border border-neutral-200 object-contain"
          />
        )}
        <dl className="divide-y divide-neutral-100">
          <Row label={t('products.col.code')}>{product.code}</Row>
          <Row label={t('products.col.name')}>{product.name}</Row>
          <Row label={t('products.form.nameSi')}>
            <span lang="si">{product.nameSi}</span>
          </Row>
          <Row label={t('products.col.category')}>{categoryName}</Row>
          <Row label={t('products.col.brand')}>{brandName}</Row>
          <Row label={t('products.col.barcode')}>{product.barcode}</Row>
          <Row label={t('products.col.unit')}>{unitLabel(product.baseUnit)}</Row>
          <Row label={t('products.overview.packing')}>
            {product.packSize > 1
              ? t('products.overview.packingValue', {
                  size: product.packSize,
                  unit: unitLabel(product.baseUnit),
                })
              : t('products.overview.noCase')}
          </Row>
          <Row label={t('products.form.reorderLevel')}>
            {product.reorderLevel > 0
              ? formatQuantityWithTotal(product.reorderLevel, product.packSize, product.baseUnit)
              : ''}
          </Row>
          <Row label={t('products.form.vat')}>
            {product.vatApplicable ? t('products.yes') : t('products.no')}
          </Row>
        </dl>
      </Card>

      <Card title={t('products.overview.prices')}>
        <dl className="divide-y divide-neutral-100">
          {showCost && <Row label={t('products.col.cost')}>{formatLkr(product.cost)}</Row>}
          <Row label={t('products.col.companyPrice')}>{formatLkr(product.companyPrice)}</Row>
          <Row label={t('products.col.distributorPrice')}>
            {formatLkr(product.distributorPrice)}
          </Row>
          <Row label={t('products.col.mrp')}>{formatLkr(product.mrp)}</Row>
        </dl>
        <p className="mt-4 text-sm text-neutral-500">{t('products.overview.perUnit')}</p>
        <dl className="mt-4 divide-y divide-neutral-100 border-t border-neutral-100">
          <Row label={t('products.overview.created')}>
            {product.createdAt ? formatDateTime(product.createdAt) : ''}
          </Row>
          <Row label={t('products.overview.updated')}>
            {product.updatedAt ? formatDateTime(product.updatedAt) : ''}
          </Row>
        </dl>
      </Card>
    </div>
  );
}
