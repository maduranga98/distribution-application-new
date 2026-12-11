import { useEffect, useState } from 'react';
import type { AuditActor } from '../../data/audit';
import { searchCustomers } from '../../data/customersRead';
import { mergeCustomers } from '../../data/customersWrite';
import { checkMerge } from '../../lib/customerMerge';
import { toLocalPhone, type Customer } from '../../lib/customers';
import { t } from '../../lib/i18n';
import { formatLkr } from '../../lib/money';
import {
  Button,
  ConfirmDialog,
  FormField,
  Input,
  Modal,
  Select,
  Spinner,
  useToast,
} from '../../ui';

type Props = {
  companyId: string;
  actor: AuditActor;
  /** The customer the merge starts from; null keeps the dialog closed. */
  customer: Customer | null;
  onClose: () => void;
  /** Called with the id of the customer that was kept. */
  onMerged: (keepId: string) => void;
};

export function MergeModal({ customer, ...rest }: Props) {
  // Mounted only while open, so the search and choices start fresh every time.
  return customer ? <MergeDialog customer={customer} {...rest} /> : null;
}

function Summary({ customer }: { customer: Customer }) {
  return (
    <div className="flex flex-col gap-1 rounded-lg border border-neutral-200 p-3 text-sm">
      <p className="font-medium text-neutral-900">{customer.name}</p>
      <p className="text-neutral-500">{customer.code}</p>
      <p>{customer.phones.map(toLocalPhone).join(' / ') || '—'}</p>
      <p>{customer.area || '—'}</p>
      <p>{t('customers.merge.balance', { amount: formatLkr(customer.balance) })}</p>
    </div>
  );
}

function MergeDialog({
  companyId,
  actor,
  customer,
  onClose,
  onMerged,
}: Props & { customer: Customer }) {
  const toast = useToast();
  const [text, setText] = useState('');
  const [results, setResults] = useState<Customer[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState(false);
  const [other, setOther] = useState<Customer | null>(null);
  const [keepId, setKeepId] = useState(customer.id);
  const [confirming, setConfirming] = useState(false);
  const [merging, setMerging] = useState(false);

  // Search the whole book of this distributor by name or code, after a short pause.
  useEffect(() => {
    const query = text.trim();
    if (query.length < 2) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      setSearching(true);
      setSearchError(false);
      searchCustomers(
        companyId,
        { kind: 'distributor', distributorId: customer.distributorId },
        query,
      )
        .then((found) => {
          if (!cancelled) setResults(found.filter((item) => item.id !== customer.id));
        })
        .catch(() => {
          if (!cancelled) setSearchError(true);
        })
        .finally(() => {
          if (!cancelled) setSearching(false);
        });
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [text, companyId, customer.id, customer.distributorId]);

  const visibleResults = text.trim().length < 2 ? [] : results;
  const keep = other && keepId === other.id ? other : customer;
  const drop = other && keep.id === customer.id ? other : customer;
  const check = other ? checkMerge(keep, drop) : null;

  const merge = async () => {
    if (!other) return;
    setMerging(true);
    try {
      await mergeCustomers({ companyId, actor, keep, drop });
      toast.show(t('customers.merge.done', { name: keep.name }), { tone: 'success' });
      setConfirming(false);
      onMerged(keep.id);
      onClose();
    } catch {
      setConfirming(false);
      toast.show(t('customers.merge.error'), { tone: 'error' });
    } finally {
      setMerging(false);
    }
  };

  return (
    <>
      <Modal
        open
        onClose={onClose}
        size="lg"
        title={t('customers.merge.title', { name: customer.name })}
        description={t('customers.merge.body')}
        footer={
          <>
            <Button variant="secondary" onClick={onClose}>
              {t('common.cancel')}
            </Button>
            <Button
              variant="danger"
              disabled={!other || !check?.ok}
              onClick={() => setConfirming(true)}
            >
              {t('customers.merge.action')}
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-5">
          <FormField label={t('customers.merge.search')} hint={t('customers.merge.searchHint')}>
            <Input
              type="search"
              value={text}
              onChange={(event) => setText(event.target.value)}
              autoComplete="off"
              autoFocus
            />
          </FormField>

          {searching && (
            <p className="flex items-center gap-2 text-sm text-neutral-600" role="status">
              <Spinner size="sm" />
              {t('customers.merge.searching')}
            </p>
          )}
          {searchError && (
            <p role="alert" className="text-sm text-red-600">
              {t('customers.merge.searchError')}
            </p>
          )}
          {!searching && !searchError && text.trim().length >= 2 && visibleResults.length === 0 && (
            <p className="text-sm text-neutral-500">{t('customers.merge.noMatches')}</p>
          )}
          {visibleResults.length > 0 && (
            <ul className="flex max-h-48 flex-col divide-y divide-neutral-100 overflow-y-auto rounded-lg border border-neutral-200">
              {visibleResults.map((item) => (
                <li key={item.id}>
                  <button
                    type="button"
                    onClick={() => {
                      setOther(item);
                      setKeepId(customer.id);
                    }}
                    aria-pressed={other?.id === item.id}
                    className={`flex w-full items-center justify-between gap-3 px-3 py-2 text-left text-sm hover:bg-neutral-50 ${
                      other?.id === item.id ? 'bg-accent-50' : ''
                    }`}
                  >
                    <span className="font-medium text-neutral-900">{item.name}</span>
                    <span className="text-neutral-500">
                      {item.code} · {item.area || '—'}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}

          {other && (
            <>
              <div className="grid gap-3 sm:grid-cols-2">
                <Summary customer={customer} />
                <Summary customer={other} />
              </div>
              <FormField label={t('customers.merge.keep')}>
                <Select
                  value={keepId}
                  onChange={(event) => setKeepId(event.target.value)}
                  options={[
                    { value: customer.id, label: `${customer.name} (${customer.code})` },
                    { value: other.id, label: `${other.name} (${other.code})` },
                  ]}
                />
              </FormField>
              {check && !check.ok && (
                <p role="alert" className="text-sm text-red-600">
                  {t(`customers.merge.problem.${check.problem}`)}
                </p>
              )}
              <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
                {t('customers.merge.warning', { drop: drop.name, keep: keep.name })}
              </p>
            </>
          )}
        </div>
      </Modal>
      <ConfirmDialog
        open={confirming}
        destructive
        loading={merging}
        title={t('customers.merge.confirmTitle', { drop: drop.name, keep: keep.name })}
        message={t('customers.merge.confirmBody')}
        confirmLabel={t('customers.merge.action')}
        onConfirm={() => void merge()}
        onCancel={() => setConfirming(false)}
      />
    </>
  );
}
