import { useState, type ReactNode } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useCan } from '../../app/useCan';
import {
  saveCustomer,
  setCustomerActive,
  DeactivationBlockedError,
} from '../../data/customersWrite';
import { useCustomer } from '../../data/useCustomer';
import { useCustomerLedger } from '../../data/useCustomerLedger';
import { closingBalance, buildLedger, lastBillDate } from '../../lib/customerLedger';
import { sortMerged } from '../../lib/customerMerge';
import {
  canDeactivate,
  isOverLimit,
  storedFieldsOf,
  toFormValues,
  toLocalPhone,
  type Customer,
} from '../../lib/customers';
import { formatDate } from '../../lib/dates';
import { t } from '../../lib/i18n';
import { formatLkr } from '../../lib/money';
import {
  Badge,
  Button,
  Card,
  ConfirmDialog,
  EmptyState,
  PageHeader,
  Spinner,
  StatCard,
  Tabs,
  useToast,
} from '../../ui';
import { CustomerPhoto } from '../../ui/CustomerPhoto';
import { CreditHoldDialog } from './CreditHoldDialog';
import { CustomerFormModal } from './CustomerFormModal';
import { BouncesTab } from './BouncesTab';
import { FollowUpsTab } from './FollowUpsTab';
import { LedgerTab } from './LedgerTab';
import { MapLink } from './MapLink';
import { MergeModal } from './MergeModal';
import { OpeningBalanceModal } from './OpeningBalanceModal';
import { OutstandingTab } from './OutstandingTab';
import { StatusBadge } from './StatusBadge';
import { useCustomerContext } from './useCustomerContext';
import { useCustomerLookups } from './useCustomerLookups';

type Dialog = 'edit' | 'opening' | 'merge' | 'deactivate' | 'reactivate' | 'hold' | null;

function BackLink() {
  return (
    <Link
      to="/customers"
      className="mb-4 inline-block text-sm text-neutral-600 hover:text-neutral-900"
    >
      ← {t('customers.detail.back')}
    </Link>
  );
}

function Detail({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt className="text-xs uppercase tracking-wide text-neutral-500">{label}</dt>
      <dd className="mt-1 text-sm text-neutral-900">{children}</dd>
    </div>
  );
}

export function CustomerDetailPage() {
  const { id = '' } = useParams();
  const context = useCustomerContext();
  const navigate = useNavigate();
  const toast = useToast();
  const state = useCustomer(context.companyId, id);
  const lookups = useCustomerLookups(context.companyId, context.scope);
  const ledger = useCustomerLedger(context.companyId, context.scope, id);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [busy, setBusy] = useState(false);
  const [tab, setTab] = useState('ledger');
  const canManageCredit = useCan('credit.manage');

  if (!context.access.module || !context.access.viewList) {
    return <EmptyState title={t('page.forbidden.title')} description={t('page.forbidden.body')} />;
  }
  if (state.status === 'loading') {
    return (
      <div className="flex justify-center py-24 text-neutral-500">
        <Spinner size="lg" />
      </div>
    );
  }
  if (state.status === 'error') {
    return (
      <>
        <BackLink />
        <EmptyState title={t('customers.detail.error')} description={state.message} />
      </>
    );
  }
  if (state.status === 'missing') {
    return (
      <>
        <BackLink />
        <EmptyState
          title={t('customers.detail.notFoundTitle')}
          description={t('customers.detail.notFoundBody')}
        />
      </>
    );
  }

  const customer = state.value;
  const merged = customer.mergedInto !== '';
  const canWrite = context.access.write;
  const sources = ledger.status === 'ready' ? ledger.sources : [];
  const hasOpening = sources.some((source) => source.kind === 'opening');
  const lastBill = customer.lastBillAt ?? lastBillDate(sources);
  const ledgerBalance = closingBalance(buildLedger(sources));
  const overLimit = isOverLimit(customer);
  const available = customer.creditLimit > 0 ? customer.creditLimit - customer.balance : null;

  const toggleActive = async (active: boolean) => {
    setBusy(true);
    try {
      await setCustomerActive({
        companyId: context.companyId,
        actor: context.actor,
        customer,
        active,
      });
      toast.show(active ? t('customers.reactivate.done') : t('customers.deactivate.done'), {
        tone: 'success',
      });
      setDialog(null);
    } catch (caught) {
      setDialog(null);
      toast.show(
        caught instanceof DeactivationBlockedError
          ? t('customers.deactivate.blocked')
          : t('customers.error.save'),
        { tone: 'error' },
      );
    } finally {
      setBusy(false);
    }
  };

  const holdAction =
    canManageCredit && customer.active && !merged ? (
      <Button variant="secondary" onClick={() => setDialog('hold')}>
        {customer.creditHold ? t('credit.release.open') : t('credit.hold.open')}
      </Button>
    ) : null;

  const actions = canWrite ? (
    <>
      {holdAction}
      {!merged && (
        <Button variant="secondary" onClick={() => setDialog('merge')}>
          {t('customers.merge.open')}
        </Button>
      )}
      {!hasOpening && !merged && ledger.status === 'ready' && (
        <Button variant="secondary" onClick={() => setDialog('opening')}>
          {t('customers.opening.open')}
        </Button>
      )}
      {customer.active ? (
        <Button variant="secondary" onClick={() => setDialog('deactivate')}>
          {t('customers.deactivate.action')}
        </Button>
      ) : (
        !merged && (
          <Button variant="secondary" onClick={() => setDialog('reactivate')}>
            {t('customers.reactivate.action')}
          </Button>
        )
      )}
      <Button onClick={() => setDialog('edit')}>{t('customers.edit')}</Button>
    </>
  ) : (
    holdAction
  );

  return (
    <>
      <BackLink />
      <PageHeader
        title={customer.name}
        description={`${customer.code}${
          lookups.distributorNames.size > 1
            ? ` · ${lookups.distributorNames.get(customer.distributorId) ?? ''}`
            : ''
        }`}
        actions={actions}
      />

      {customer.creditHold && (
        <p className="mb-4 rounded-lg bg-red-50 p-3 text-sm text-red-900" role="status">
          <span className="font-medium">{t('credit.hold.banner')}</span> {customer.creditHoldReason}
          {customer.creditHoldAt && ` · ${formatDate(customer.creditHoldAt)}`}
        </p>
      )}

      {merged && (
        <p className="mb-4 rounded-lg bg-amber-50 p-3 text-sm text-amber-900" role="status">
          {t('customers.merge.mergedInto')}{' '}
          <Link className="font-medium underline" to={`/customers/${customer.mergedInto}`}>
            {t('customers.merge.viewKept')}
          </Link>
        </p>
      )}

      <div className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label={t('customers.detail.balance')}
          value={
            <span className={overLimit ? 'text-red-600' : undefined}>
              {formatLkr(customer.balance)}
            </span>
          }
          hint={
            overLimit
              ? t('customers.detail.overLimit', {
                  amount: formatLkr(customer.balance - customer.creditLimit),
                })
              : t('customers.detail.balanceHint')
          }
        />
        <StatCard
          label={t('customers.detail.creditLimit')}
          value={
            customer.creditLimit === 0 ? t('customers.noLimit') : formatLkr(customer.creditLimit)
          }
          hint={
            available !== null && available >= 0
              ? t('customers.detail.available', { amount: formatLkr(available) })
              : t('customers.detail.creditDays', { count: customer.creditDays })
          }
        />
        <StatCard
          label={t('customers.detail.lastBill')}
          value={lastBill ? formatDate(lastBill) : t('customers.never')}
        />
        <StatCard
          label={t('customers.detail.status')}
          value={<StatusBadge active={customer.active} merged={merged} />}
        />
      </div>

      <div className="mb-6 grid gap-6 lg:grid-cols-3">
        <Card title={t('customers.detail.profile')} className="lg:col-span-2">
          <dl className="grid gap-5 sm:grid-cols-2">
            <Detail label={t('customers.form.ownerName')}>{customer.ownerName || '—'}</Detail>
            <Detail label={t('customers.form.type')}>
              {t(`customers.type.${customer.customerType}`)}
            </Detail>
            <Detail label={t('customers.form.phone')}>
              {customer.phones.length === 0
                ? '—'
                : customer.phones.map((phone) => (
                    <a
                      key={phone}
                      href={`tel:${phone}`}
                      className="mr-3 text-accent-700 hover:underline"
                    >
                      {toLocalPhone(phone)}
                    </a>
                  ))}
            </Detail>
            <Detail label={t('customers.form.area')}>{customer.area || '—'}</Detail>
            <Detail label={t('customers.form.address')}>{customer.address || '—'}</Detail>
            <Detail label={t('customers.form.route')}>
              {lookups.routeNames.get(customer.routeId) ?? '—'}
            </Detail>
            <Detail label={t('customers.form.rep')}>
              {lookups.repNames.get(customer.repId) ?? '—'}
            </Detail>
            <Detail label={t('customers.form.priceList')}>
              {lookups.priceListNames.get(customer.priceListId) ?? '—'}
            </Detail>
            <Detail label={t('customers.form.notes')}>{customer.notes || '—'}</Detail>
          </dl>
        </Card>
        <div className="flex flex-col gap-6">
          <Card title={t('customers.detail.location')}>
            <CustomerPhoto
              companyId={context.companyId}
              customerId={customer.id}
              className="mb-3 max-h-56 w-full"
            />
            {customer.latitude !== null && customer.longitude !== null && (
              <p className="mb-2 text-sm text-neutral-600">
                {customer.latitude}, {customer.longitude}
              </p>
            )}
            <MapLink latitude={customer.latitude} longitude={customer.longitude} />
          </Card>
          {customer.mergedFrom.length > 0 && (
            <Card title={t('customers.detail.mergedFrom')}>
              <ul className="flex flex-col gap-2 text-sm">
                {sortMerged(customer.mergedFrom).map((item) => (
                  <li key={item.id} className="flex flex-wrap items-center gap-2">
                    <Link
                      className="font-medium text-accent-700 hover:underline"
                      to={`/customers/${item.id}`}
                    >
                      {item.name || item.code}
                    </Link>
                    <span className="text-neutral-500">{item.code}</span>
                    {item.at && (
                      <Badge>{t('customers.merge.on', { date: formatDate(item.at) })}</Badge>
                    )}
                  </li>
                ))}
              </ul>
              <p className="mt-3 text-xs text-neutral-500">{t('customers.merge.historyNote')}</p>
            </Card>
          )}
        </div>
      </div>

      <Tabs
        aria-label={t('customers.detail.tabs')}
        value={tab}
        onChange={setTab}
        items={[
          {
            value: 'ledger',
            label: t('customers.detail.ledger'),
            content: (
              <div className="flex flex-col gap-3">
                {ledger.status === 'ready' && ledgerBalance !== customer.balance && (
                  <p className="text-sm text-neutral-500" role="status">
                    {t('customers.ledger.mismatch', {
                      ledger: formatLkr(ledgerBalance),
                      balance: formatLkr(customer.balance),
                    })}
                  </p>
                )}
                <LedgerTab ledger={ledger} />
              </div>
            ),
          },
          {
            value: 'outstanding',
            label: t('customers.detail.outstanding'),
            content: <OutstandingTab ledger={ledger} />,
          },
          {
            value: 'followUps',
            label: t('customers.detail.followUps'),
            content: <FollowUpsTab customer={customer} canWrite={canWrite && !merged} />,
          },
          {
            value: 'bounces',
            label: t('customers.detail.bounces'),
            content: (
              <BouncesTab
                companyId={context.companyId}
                scope={context.scope}
                customerId={customer.id}
              />
            ),
          },
        ]}
      />

      {holdAction && (
        <CreditHoldDialog
          customer={customer}
          open={dialog === 'hold'}
          onClose={() => setDialog(null)}
        />
      )}

      {canWrite && (
        <>
          <CustomerFormModal
            open={dialog === 'edit'}
            onClose={() => setDialog(null)}
            title={t('customers.form.editTitle')}
            submitLabel={t('customers.form.save')}
            initialValues={toFormValues(storedFieldsOf(customer))}
            distributorId={customer.distributorId}
            lookups={lookups}
            onSubmit={(values) =>
              saveCustomer({
                companyId: context.companyId,
                actor: context.actor,
                distributorId: customer.distributorId,
                previous: customer,
                values,
              })
            }
          />
          <OpeningBalanceModal
            companyId={context.companyId}
            actor={context.actor}
            customer={dialog === 'opening' ? customer : null}
            onClose={() => setDialog(null)}
          />
          <MergeModal
            companyId={context.companyId}
            actor={context.actor}
            customer={dialog === 'merge' ? customer : null}
            onClose={() => setDialog(null)}
            onMerged={(keepId) => navigate(`/customers/${keepId}`)}
          />
          <DeactivateDialogs
            customer={customer}
            dialog={dialog}
            busy={busy}
            onConfirm={(active) => void toggleActive(active)}
            onCancel={() => setDialog(null)}
          />
        </>
      )}
    </>
  );
}

function DeactivateDialogs({
  customer,
  dialog,
  busy,
  onConfirm,
  onCancel,
}: {
  customer: Customer;
  dialog: Dialog;
  busy: boolean;
  onConfirm: (active: boolean) => void;
  onCancel: () => void;
}) {
  const blocked = !canDeactivate(customer);
  return (
    <>
      <ConfirmDialog
        open={dialog === 'deactivate'}
        title={t('customers.deactivate.title', { name: customer.name })}
        message={
          blocked
            ? t('customers.deactivate.blockedBody', { amount: formatLkr(customer.balance) })
            : t('customers.deactivate.body')
        }
        confirmLabel={t('customers.deactivate.action')}
        destructive
        loading={busy}
        onConfirm={() => (blocked ? onCancel() : onConfirm(false))}
        onCancel={onCancel}
      />
      <ConfirmDialog
        open={dialog === 'reactivate'}
        title={t('customers.reactivate.title', { name: customer.name })}
        message={t('customers.reactivate.body')}
        confirmLabel={t('customers.reactivate.action')}
        loading={busy}
        onConfirm={() => onConfirm(true)}
        onCancel={onCancel}
      />
    </>
  );
}
