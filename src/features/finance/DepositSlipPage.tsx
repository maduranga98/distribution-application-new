import { useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useChequeDeposit, useDepositCheques } from '../../data/useChequeDeposits';
import { useCompanySettings } from '../../data/useCompanySettings';
import { useDistributors } from '../../data/useDistributors';
import {
  bankLabel,
  slipCsv,
  slipDate,
  slipFileName,
  slipRows,
  slipTotal,
  type ChequeDeposit,
} from '../../lib/cheques';
import { downloadCsv } from '../../lib/csv';
import { loadPdfLogo } from '../../lib/billPdf';
import { downloadDepositPdf, printDepositPdf } from '../../lib/depositPdf';
import type { DepositInput } from '../../lib/depositPrint';
import { t } from '../../lib/i18n';
import { formatLkr } from '../../lib/money';
import { Button, Card, EmptyState, PageHeader, Spinner, useToast } from '../../ui';
import { useFinanceAccess } from './financeAccess';
import { usePartyNames } from './usePartyNames';

/** The printable deposit slip: company header, bank, the cheques and their total. */
export function DepositSlipPage() {
  const { id } = useParams<{ id: string }>();
  const access = useFinanceAccess();
  const deposit = useChequeDeposit(access.companyId, id ?? null);

  if (deposit.status === 'loading') {
    return (
      <div className="flex justify-center py-16">
        <Spinner />
      </div>
    );
  }
  if (deposit.status === 'error') {
    return (
      <p role="alert" className="text-sm text-red-600">
        {deposit.message}
      </p>
    );
  }
  if (deposit.status === 'missing') {
    return (
      <Card>
        <EmptyState title={t('deposit.notFound.title')} description={t('deposit.notFound.body')} />
      </Card>
    );
  }
  return <Slip deposit={deposit.value} />;
}

function Slip({ deposit }: { deposit: ChequeDeposit }) {
  const access = useFinanceAccess();
  const toast = useToast();
  const company = useCompanySettings(access.companyId);
  const distributors = useDistributors(
    access.isDistributor || access.direct ? null : access.companyId,
  );
  const scope = useMemo(
    () => ({ kind: 'distributor' as const, distributorId: deposit.distributorId }),
    [deposit.distributorId],
  );
  const cheques = useDepositCheques(access.companyId, scope, deposit.id);
  const payments = useMemo(() => (cheques.status === 'ready' ? cheques.rows : []), [cheques]);
  const names = usePartyNames(access.companyId, payments, !access.isDistributor);
  const [busy, setBusy] = useState<'print' | 'pdf' | null>(null);

  const settings = company.status === 'ready' ? company.doc : null;
  const distributorName =
    distributors.status === 'ready'
      ? (distributors.distributors.find((row) => row.id === deposit.distributorId)?.name ?? '')
      : '';
  const input: DepositInput = {
    deposit,
    company: {
      name: settings?.name ?? '',
      legalName: settings?.settings.legalName ?? '',
      address: settings?.settings.address ?? '',
      phone: settings?.settings.phone ?? '',
      email: settings?.settings.email ?? '',
      vatRegNo: settings?.settings.vatRegNo ?? '',
    },
    distributorName,
    payments,
    nameOf: names.nameOf,
  };
  const rows = slipRows(payments, names.nameOf);
  const ready = cheques.status === 'ready' && !names.loading;

  const output = async (kind: 'print' | 'pdf') => {
    setBusy(kind);
    try {
      const logo = await loadPdfLogo(settings?.settings.logoUrl ?? '');
      if (kind === 'print') printDepositPdf(input, logo);
      else downloadDepositPdf(input, logo);
    } catch {
      toast.show(t('payments.error.pdf'), { tone: 'error' });
    } finally {
      setBusy(null);
    }
  };

  const exportCsv = () =>
    downloadCsv(
      slipFileName(deposit, 'csv'),
      slipCsv(deposit, rows, {
        depositNo: t('deposit.print.depositNo'),
        bank: t('deposit.print.bank'),
        date: t('deposit.print.date'),
        chequeNo: t('deposit.col.chequeNo'),
        drawer: t('deposit.col.drawer'),
        chequeDate: t('deposit.col.chequeDate'),
        amount: t('deposit.col.amount'),
        total: t('deposit.print.total'),
      }),
    );

  return (
    <>
      <PageHeader
        title={deposit.depositNo}
        description={t('deposit.slip.subtitle', {
          bank: bankLabel(deposit),
          date: slipDate(deposit.date),
        })}
        actions={
          <Link
            to="/payments/cheques"
            className="inline-flex h-10 items-center rounded-lg border border-neutral-300 bg-white px-4 text-sm font-medium text-neutral-900 hover:bg-neutral-50"
          >
            {t('deposit.slip.back')}
          </Link>
        }
      />
      <div className="mb-6 flex flex-wrap items-center gap-2">
        <Button
          loading={busy === 'print'}
          disabled={!ready || busy !== null}
          onClick={() => void output('print')}
        >
          {t('deposit.slip.print')}
        </Button>
        <Button
          variant="secondary"
          loading={busy === 'pdf'}
          disabled={!ready || busy !== null}
          onClick={() => void output('pdf')}
        >
          {t('deposit.slip.pdf')}
        </Button>
        <Button variant="secondary" disabled={!ready || rows.length === 0} onClick={exportCsv}>
          {t('deposit.slip.csv')}
        </Button>
      </div>

      <Card flush>
        {cheques.status === 'error' ? (
          <p role="alert" className="p-6 text-sm text-red-600">
            {cheques.message}
          </p>
        ) : !ready ? (
          <div className="flex justify-center py-12">
            <Spinner />
          </div>
        ) : rows.length === 0 ? (
          <EmptyState
            title={t('deposit.slip.empty.title')}
            description={t('deposit.slip.empty.body')}
          />
        ) : (
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-neutral-200 text-left text-neutral-500">
                <th className="px-6 py-3 font-medium">{t('deposit.col.chequeNo')}</th>
                <th className="px-6 py-3 font-medium">{t('deposit.col.drawer')}</th>
                <th className="px-6 py-3 font-medium">{t('deposit.col.chequeDate')}</th>
                <th className="px-6 py-3 text-right font-medium">{t('deposit.col.amount')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-neutral-100">
              {rows.map((row, index) => (
                <tr key={`${row.chequeNo}-${index}`}>
                  <td className="px-6 py-3 font-medium">{row.chequeNo || '—'}</td>
                  <td className="px-6 py-3">{row.drawer}</td>
                  <td className="px-6 py-3">{slipDate(row.chequeDate)}</td>
                  <td className="px-6 py-3 text-right tabular-nums">{formatLkr(row.amount)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="border-t border-neutral-200 font-semibold">
                <td className="px-6 py-3" colSpan={3}>
                  {t('deposit.print.total')} · {t('deposit.print.count', { count: rows.length })}
                </td>
                <td className="px-6 py-3 text-right tabular-nums">{formatLkr(slipTotal(rows))}</td>
              </tr>
            </tfoot>
          </table>
        )}
      </Card>
    </>
  );
}
