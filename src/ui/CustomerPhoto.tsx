import { useCustomerPhoto } from '../data/useCustomerPhoto';
import { t } from '../lib/i18n';

type Props = { companyId: string; customerId: string; className?: string };

/** The outlet's picture; renders nothing when there is none. */
export function CustomerPhoto({ companyId, customerId, className = '' }: Props) {
  const url = useCustomerPhoto(companyId, customerId);
  if (!url) return null;
  return (
    <img
      src={url}
      alt={t('customers.detail.photo')}
      className={`rounded-xl border border-neutral-200 object-cover ${className}`}
    />
  );
}
