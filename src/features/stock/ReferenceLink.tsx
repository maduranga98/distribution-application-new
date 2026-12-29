import { Link } from 'react-router-dom';
import { t } from '../../lib/i18n';
import type { StockMovement } from '../../lib/productHistory';
import { referencePath } from '../../lib/stock';

/** The source document of a movement: a link when it has a page, else a plain label. */
export function ReferenceLink({ movement }: { movement: StockMovement }) {
  const label = movement.refNo || referenceLabel(movement);
  const path = referencePath(movement.refType, movement.refId);
  if (!path) return <span className="text-neutral-600">{label}</span>;
  return (
    <Link
      to={path}
      onClick={(event) => event.stopPropagation()}
      className="text-accent-700 hover:underline"
    >
      {label}
    </Link>
  );
}

function referenceLabel(movement: StockMovement): string {
  switch (movement.refType) {
    case 'manual':
      return t('stock.ref.manual');
    case 'import':
      return t('stock.ref.import');
    case 'grn':
      return t('stock.ref.grn');
    case 'invoice':
      return t('stock.ref.invoice');
    case 'order':
      return t('stock.ref.order');
    case 'purchase':
      return t('stock.ref.purchase');
    case 'load':
      return t('stock.ref.load');
    default:
      return movement.refId || '—';
  }
}
