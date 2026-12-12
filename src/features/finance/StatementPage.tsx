import { useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { financeErrorMessage, recalcPartyBalance } from '../../data/paymentsApi';
import { useCompanySettings } from '../../data/useCompanySettings';
import { useCustomer } from '../../data/useCustomer';
import { useDistributor } from '../../data/useDistributors';
import { usePartySources } from '../../data/useFinanceSources';
import { creditUsagePercent } from '../../lib/balances';
import { startOfMonth, todayColombo } from '../../lib/dates';
import { isPartyType, type PartyType } from '../../lib/financeSources';
import { t } from '../../lib/i18n';
import { formatLkr } from '../../lib/money';
import { buildStatement, groupMovements } from '../../lib/statement';
import { Button, Card, ConfirmDialog, DateRange, EmptyState, PageHeader, Spinner, StatCard, useToast } from '../../ui';
import { AdjustmentModal } from './AdjustmentModal';
import { CreditBar } from './CreditBar';
import { StatementActions } from './StatementActions';
import { StatementTable } from './StatementTable';
import { useFinanceAccess } from './financeAccess';

type Party = {
  type: PartyType;
  id: string;
  code: string;
  name: string;
  address: string;
  phone: string;
  balance: number;
  creditLimit: number;
  distributorId: string;
};

function NotFound() {
  return (
    <Card>
      <EmptyState
        title={t('statement.notFound.title')}
        description={t('statement.notFound.body')}
        action={
          <Link to="/balances" className="text-sm font-medium text-accent-700 hover:underline">
            {t('statement.backToBalances')}
          </Link>
        }
      />
    </Card>
  );
}

export function StatementPage() {
  const { type, id = '' } = useParams();
  const access = useFinanceAccess();
  const partyType = isPartyType(type) ? type : null;
  const allowed = partyType !== null && access.scope !== null && access.canSeeParty(partyType);
  const companyId = allowed ? access.companyId : null;

  const customer = useCustomer(partyType === 'customer' ? companyId : null, id);
  const distributor = useDistributor(partyType === 'distributor' ? companyId : null, id);

  const state = partyType === 'customer' ? customer : distributor;
  if (!allowed || partyType === null || state.status === 'missing') return <NotFound />;
  if (state.status === 'loading') {
    return (
      <div className="flex justify-center py-24">
        <Spinner />
      </div>
    );
  }
  if (state.status === 'error') {
    return (
      <p role="alert" className="text-sm text-red-600">
        {state.message}
      </p>
    );
  }

  const party: Party | null =
    partyType === 'customer' && customer.status === 'ready'
      ? {
          type: 'customer',
          id,
          code: customer.value.code,
          name: customer.value.name,
          address: customer.value.address,
          phone: customer.value.phones[0] ?? '',
          balance: customer.value.balance,
          creditLimit: customer.value.creditLimit,
          distributorId: customer.value.distributorId,
        }
      : partyType === 'distributor' && distributor.status === 'ready'
        ? {
            type: 'distributor',
            id,
            code: distributor.distributor.code,
            name: distributor.distributor.name,
            address: distributor.distributor.address,
            phone: distributor.distributor.phone,
            balance: distributor.distributor.balance,
            creditLimit: distributor.distributor.creditLimit,
            distributorId: id,
          }
        : null;
  if (party === null) return <NotFound />;
  return <StatementView party={party} />;
}

function StatementView({ party }: { party: Party }) {
  const access = useFinanceAccess();
  const toast = useToast();
  const company = useCompanySettings(access.companyId);
  const today = todayColombo();
  const [range, setRange] = useState({ from: startOfMonth(today), to: today });
  const [adjusting, setAdjusting] = useState(false);
  const [recalc, setRecalc] = useState<'ask' | 'busy' | null>(null);
  const [recalcError, setRecalcError] = useState<string | null>(null);

  const sources = usePartySources(access.companyId, access.scope, party.type, party.id);
  const from = range.from || '0000-01-01';
  const to = range.to || today;

  const statement = useMemo(() => {
    if (sources.state.status !== 'ready') return null;
    const movements = groupMovements(party.type, sources.state.value).get(party.id) ?? [];
    return buildStatement(movements, party.balance, from, to);
  }, [sources, party.type, party.id, party.balance, from, to]);

  const settings = company.status === 'ready' ? company.doc : null;
  const usage = creditUsagePercent(party.balance, party.creditLimit);

  const runRecalc = async () => {
    setRecalc('busy');
    setRecalcError(null);
    try {
      const result = await recalcPartyBalance(party.type, party.id);
      toast.show(
        t(result.corrected ? 'statement.recalc.corrected' : 'statement.recalc.same', {
          before: formatLkr(result.before),
          after: formatLkr(result.after),
        }),
        { tone: 'success' },
      );
      setRecalc(null);
      sources.reload();
    } catch (caught) {
      setRecalcError(financeErrorMessage(caught));
      setRecalc('ask');
    }
  };

  return (
    <>
      <PageHeader
        title={t('statement.title')}
        description={`${party.code ? `${party.code} · ` : ''}${party.name}`}
        actions={
          <>
            {access.canRecord && party.type === 'distributor' && (
              <Link
                to={`/payments/new?distributor=${party.id}`}
                className="inline-flex h-10 items-center rounded-lg bg-accent-600 px-4 text-sm font-medium text-white hover:bg-accent-700"
              >
                {t('statement.recordPayment')}
              </Link>
            )}
            {access.canAdjust && (
              <Button variant="secondary" onClick={() => setAdjusting(true)}>
                {t('statement.adjust')}
              </Button>
            )}
            {access.isOwner && (
              <Button variant="ghost" onClick={() => setRecalc('ask')}>
                {t('statement.recalc')}
              </Button>
            )}
          </>
        }
      />
      <div className="mb-4 grid gap-4 sm:grid-cols-3">
        <StatCard label={t('statement.stat.balance')} value={formatLkr(party.balance)} />
        <StatCard
          label={t('statement.stat.creditLimit')}
          value={party.creditLimit > 0 ? formatLkr(party.creditLimit) : '—'}
        />
        <div className="rounded-xl border border-neutral-200 bg-white p-5">
          <p className="text-sm text-neutral-500">{t('statement.stat.usage')}</p>
          <div className="mt-3">
            <CreditBar percent={usage} />
          </div>
        </div>
      </div>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <DateRange value={range} onChange={setRange} />
        {statement && (
          <StatementActions
            logoUrl={settings?.settings.logoUrl ?? ''}
            input={{
              statement,
              partyType: party.type,
              partyName: party.name,
              partyCode: party.code,
              company: {
                name: settings?.name ?? '',
                legalName: settings?.settings.legalName ?? '',
                address: settings?.settings.address ?? '',
                phone: settings?.settings.phone ?? '',
                email: settings?.settings.email ?? '',
                vatRegNo: settings?.settings.vatRegNo ?? '',
              },
            }}
          />
        )}
      </div>
      <Card flush>
        {sources.state.status === 'loading' ? (
          <div className="flex justify-center py-16">
            <Spinner />
          </div>
        ) : sources.state.status === 'error' ? (
          <p role="alert" className="px-5 py-6 text-sm text-red-600">
            {sources.state.message}
          </p>
        ) : statement && statement.lines.length === 0 ? (
          <EmptyState title={t('statement.empty.title')} description={t('statement.empty.body')} />
        ) : statement ? (
          <StatementTable statement={statement} />
        ) : null}
      </Card>
      {sources.state.status === 'ready' && sources.state.value.truncated && (
        <p role="status" className="mt-3 text-sm text-amber-700">
          {t('balances.truncated')}
        </p>
      )}

      <AdjustmentModal
        open={adjusting}
        companyId={access.companyId}
        actor={access.actor}
        partyType={party.type}
        partyId={party.id}
        partyName={party.name}
        distributorId={party.distributorId}
        onClose={() => setAdjusting(false)}
        onSaved={sources.reload}
      />
      <ConfirmDialog
        open={recalc !== null}
        title={t('statement.recalc.title', { name: party.name })}
        message={recalcError ?? t('statement.recalc.body')}
        confirmLabel={t('statement.recalc')}
        loading={recalc === 'busy'}
        onCancel={() => {
          setRecalc(null);
          setRecalcError(null);
        }}
        onConfirm={() => void runRecalc()}
      />
    </>
  );
}
