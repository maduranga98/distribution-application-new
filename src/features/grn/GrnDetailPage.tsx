import { useMemo, useState, type ReactNode } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useReadySession, type ReadySession } from '../../app/session-context';
import { cancelGrn, grnErrorMessage, rejectGrn, sendGrn } from '../../data/grnApi';
import { useGrn } from '../../data/useGrns';
import { formatDateTime } from '../../lib/dates';
import { grnActions, type Grn } from '../../lib/grn';
import { canPrintReceipt, type PrintInput, type PrintKind } from '../../lib/grnPrint';
import { t } from '../../lib/i18n';
import { formatLkr } from '../../lib/money';
import { formatQuantity } from '../../lib/units';
import { Button, Card, ConfirmDialog, EmptyState, PageHeader, Spinner, useToast } from '../../ui';
import { GrnItemsTable } from './GrnItemsTable';
import { GrnStatusBadge } from './GrnStatusBadge';
import { ReasonModal } from './ReasonModal';
import { useGrnNames, type GrnNames } from './useGrnNames';

const linkButton =
  'inline-flex h-10 items-center rounded-lg px-4 text-sm font-medium transition-colors';
const primaryLink = `${linkButton} bg-accent-600 text-white hover:bg-accent-700`;
const secondaryLink = `${linkButton} border border-neutral-300 bg-white text-neutral-900 hover:bg-neutral-50`;

export function GrnDetailPage() {
  const { id = '' } = useParams();
  const session = useReadySession();
  const grn = useGrn(session.companyId, id);
  const names = useGrnNames();

  if (grn.status === 'loading' || names.loading) {
    return (
      <div className="flex justify-center py-24">
        <Spinner />
      </div>
    );
  }
  if (grn.status === 'error' || grn.status === 'missing') {
    return (
      <>
        <PageHeader title={t('grn.title')} />
        <Card>
          <EmptyState
            title={t(grn.status === 'missing' ? 'grn.notFound' : 'grn.loadError')}
            description={grn.status === 'error' ? grn.message : t('grn.notFoundBody')}
            action={
              <Link to="/grn" className={secondaryLink}>
                {t('grn.backToList')}
              </Link>
            }
          />
        </Card>
      </>
    );
  }
  return <GrnDetail grn={grn.value} session={session} names={names} />;
}

type Dialog = 'send' | 'cancel' | 'reject' | null;

function GrnDetail({ grn, session, names }: { grn: Grn; session: ReadySession; names: GrnNames }) {
  const toast = useToast();
  const direct = session.company.mode === 'direct';
  const actions = grnActions(grn, session.role, direct);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [busy, setBusy] = useState(false);

  const distributorName = names.distributors.get(grn.distributorId) ?? '';
  const storeName = names.stores.get(grn.fromStoreId) ?? '';
  const company = names.company;

  const printInput = useMemo<Omit<PrintInput, 'kind'> | null>(() => {
    if (!company) return null;
    const details = names.distributorDetails.get(grn.distributorId);
    return {
      grn,
      company: {
        name: company.name,
        legalName: company.settings.legalName,
        address: company.settings.address,
        phone: company.settings.phone,
        email: company.settings.email,
        vatRegNo: company.settings.vatRegNo,
      },
      distributor: {
        name: distributorName,
        address: details?.address ?? '',
        phone: details?.phone ?? '',
      },
      storeName,
      footer: company.settings.receiptFooter,
    };
  }, [grn, company, names.distributorDetails, distributorName, storeName]);

  const output = async (mode: 'print' | 'download', kind: PrintKind) => {
    if (!printInput) return;
    try {
      // jsPDF is large; it loads only when someone prints.
      const pdf = await import('../../lib/grnPdf');
      const input = { ...printInput, kind };
      if (mode === 'print') pdf.printGrnPdf(input);
      else pdf.downloadGrnPdf(input);
    } catch {
      toast.show(t('grn.print.error'), { tone: 'error' });
    }
  };

  const runSend = async () => {
    setBusy(true);
    try {
      const result = await sendGrn(grn.id);
      toast.show(t('grn.sent', { number: result.grnNo }), { tone: 'success' });
      setDialog(null);
    } catch (error) {
      toast.show(grnErrorMessage(error), { tone: 'error', durationMs: 8000 });
      setDialog(null);
    } finally {
      setBusy(false);
    }
  };

  const runWithReason =
    (
      call: (id: string, reason: string) => Promise<unknown>,
      doneKey: 'grn.cancelled' | 'grn.rejected',
    ) =>
    async (reason: string) => {
      try {
        await call(grn.id, reason);
      } catch (error) {
        throw new Error(grnErrorMessage(error), { cause: error });
      }
      toast.show(t(doneKey), { tone: 'success' });
      setDialog(null);
    };

  const title = grn.grnNo || t('grn.draftLabel');
  const received = grn.status === 'approved';

  return (
    <>
      <PageHeader
        title={title}
        description={t('grn.detail.subtitle', {
          distributor: distributorName || '—',
          store: storeName || '—',
        })}
        actions={
          <>
            <GrnStatusBadge status={grn.status} />
            {actions.canEdit && (
              <Link to={`/grn/${grn.id}/edit`} className={secondaryLink}>
                {t('common.edit')}
              </Link>
            )}
            {actions.canCancel && (
              <Button variant="secondary" onClick={() => setDialog('cancel')}>
                {t('grn.action.cancel')}
              </Button>
            )}
            {actions.canSend && (
              <Button onClick={() => setDialog('send')}>{t('grn.action.send')}</Button>
            )}
            {actions.canReject && (
              <Button variant="secondary" onClick={() => setDialog('reject')}>
                {t('grn.action.reject')}
              </Button>
            )}
            {actions.canReceive && (
              <Link to={`/grn/${grn.id}/receive`} className={primaryLink}>
                {t('grn.action.receive')}
              </Link>
            )}
          </>
        }
      />

      <div className="flex max-w-4xl flex-col gap-4">
        {actions.canReceive && (
          <p className="rounded-xl border border-accent-200 bg-accent-50 px-5 py-4 text-sm text-accent-700">
            {t('grn.detail.waiting')}
          </p>
        )}
        {grn.status === 'rejected' && (
          <Notice tone="danger" title={t('grn.detail.rejectedTitle')} body={grn.rejectReason} />
        )}
        {grn.status === 'cancelled' && (
          <Notice
            tone="warning"
            title={t('grn.detail.cancelledTitle')}
            body={grn.cancelReason || t('grn.detail.noReason')}
          />
        )}

        <Card title={t('grn.section.details')}>
          <dl className="grid gap-x-8 gap-y-4 text-sm sm:grid-cols-2">
            <Fact label={t('grn.field.distributor')} value={distributorName || '—'} />
            <Fact label={t('grn.field.store')} value={storeName || '—'} />
            <Fact label={t('grn.field.vehicle')} value={grn.vehicleNo || '—'} />
            <Fact label={t('grn.field.driver')} value={grn.driverName || '—'} />
            <Fact
              label={t('grn.detail.created')}
              value={
                [grn.createdByName, grn.createdAt ? formatDateTime(grn.createdAt) : '']
                  .filter(Boolean)
                  .join(' · ') || '—'
              }
            />
            <Fact
              label={t('grn.detail.sent')}
              value={grn.sentAt ? formatDateTime(grn.sentAt) : '—'}
            />
            {received && (
              <Fact
                label={t('grn.detail.received')}
                value={
                  grn.autoApproved
                    ? t('grn.detail.autoReceived')
                    : grn.approvedAt
                      ? formatDateTime(grn.approvedAt)
                      : '—'
                }
              />
            )}
            {grn.notes !== '' && (
              <div className="sm:col-span-2">
                <Fact label={t('grn.field.notes')} value={grn.notes} />
              </div>
            )}
          </dl>
        </Card>

        <Card title={t('grn.section.items')} flush>
          <GrnItemsTable grn={grn} />
        </Card>

        {received && grn.discrepancy.hasDiscrepancy && <DiscrepancyCard grn={grn} />}

        {grn.status !== 'draft' && printInput && (
          <Card title={t('grn.section.documents')}>
            <div className="flex flex-wrap gap-2">
              <Button variant="secondary" onClick={() => void output('print', 'grn')}>
                {t('grn.print.printGrn')}
              </Button>
              <Button variant="secondary" onClick={() => void output('download', 'grn')}>
                {t('grn.print.downloadGrn')}
              </Button>
              {canPrintReceipt(grn) && (
                <>
                  <Button variant="secondary" onClick={() => void output('print', 'receipt')}>
                    {t('grn.print.printReceipt')}
                  </Button>
                  <Button variant="secondary" onClick={() => void output('download', 'receipt')}>
                    {t('grn.print.downloadReceipt')}
                  </Button>
                </>
              )}
            </div>
          </Card>
        )}
      </div>

      <ConfirmDialog
        open={dialog === 'send'}
        title={t('grn.confirmSend.title')}
        message={t(direct ? 'grn.confirmSend.bodyDirect' : 'grn.confirmSend.body', {
          count: grn.items.length,
          store: storeName,
          distributor: distributorName,
        })}
        confirmLabel={t('grn.action.send')}
        loading={busy}
        onConfirm={() => void runSend()}
        onCancel={() => setDialog(null)}
      />
      <ReasonModal
        open={dialog === 'cancel'}
        title={t('grn.cancel.title')}
        description={t(grn.status === 'sent' ? 'grn.cancel.bodySent' : 'grn.cancel.bodyDraft')}
        label={t('grn.cancel.reason')}
        confirmLabel={t('grn.cancel.confirm')}
        required={false}
        onClose={() => setDialog(null)}
        onSubmit={runWithReason(cancelGrn, 'grn.cancelled')}
      />
      <ReasonModal
        open={dialog === 'reject'}
        title={t('grn.reject.title')}
        description={t('grn.reject.body')}
        label={t('grn.reject.reason')}
        confirmLabel={t('grn.reject.confirm')}
        required
        onClose={() => setDialog(null)}
        onSubmit={runWithReason(rejectGrn, 'grn.rejected')}
      />
    </>
  );
}

function Fact({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div>
      <dt className="text-neutral-500">{label}</dt>
      <dd className="mt-0.5 font-medium text-neutral-900">{value}</dd>
    </div>
  );
}

function Notice({
  tone,
  title,
  body,
}: {
  tone: 'danger' | 'warning';
  title: string;
  body: string;
}) {
  const palette =
    tone === 'danger'
      ? 'border-red-200 bg-red-50 text-red-800'
      : 'border-amber-200 bg-amber-50 text-amber-900';
  return (
    <div role="status" className={`rounded-xl border px-5 py-4 text-sm ${palette}`}>
      <p className="font-medium">{title}</p>
      {body !== '' && <p className="mt-1">{body}</p>}
    </div>
  );
}

function DiscrepancyCard({ grn }: { grn: Grn }) {
  const d = grn.discrepancy;
  return (
    <Card title={t('grn.section.discrepancy')}>
      <dl className="grid gap-4 text-sm sm:grid-cols-4">
        <Fact label={t('grn.discrepancy.lines')} value={d.shortLines} />
        <Fact
          label={t('grn.discrepancy.returned')}
          value={formatQuantity(d.qtyReturned, 1, 'pcs')}
        />
        <Fact
          label={t('grn.discrepancy.writtenOff')}
          value={formatQuantity(d.qtyWrittenOff, 1, 'pcs')}
        />
        <Fact label={t('grn.discrepancy.value')} value={formatLkr(d.valueShort)} />
      </dl>
    </Card>
  );
}
