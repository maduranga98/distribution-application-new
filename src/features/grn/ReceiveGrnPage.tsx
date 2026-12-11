import { useMemo, useState } from 'react';
import { Link, Navigate, useParams } from 'react-router-dom';
import { useNavigate } from 'react-router-dom';
import { useReadySession } from '../../app/session-context';
import { approveGrn, grnErrorMessage, rejectGrn } from '../../data/grnApi';
import { useGrn } from '../../data/useGrns';
import {
  SHORTAGE_ACTIONS,
  SHORTAGE_ACTION_KEYS,
  MAX_REASON_LENGTH,
  applyReceipt,
  defaultReceipt,
  receiptIssues,
  receivedTotals,
  summariseDiscrepancy,
  toReceiptPayload,
  type Grn,
  type ReceiptEntry,
  type ShortageAction,
} from '../../lib/grn';
import { t } from '../../lib/i18n';
import { formatLkr } from '../../lib/money';
import { formatQuantity } from '../../lib/units';
import {
  Button,
  Card,
  ConfirmDialog,
  EmptyState,
  FormField,
  Input,
  PageHeader,
  QuantityInput,
  Select,
  Spinner,
  useToast,
} from '../../ui';
import { ReasonModal } from './ReasonModal';

/** The distributor's approve screen: count the goods, explain any difference, confirm. */
export function ReceiveGrnPage() {
  const { id = '' } = useParams();
  const session = useReadySession();
  const grn = useGrn(session.companyId, id);

  if (grn.status === 'loading') {
    return (
      <div className="flex justify-center py-24">
        <Spinner />
      </div>
    );
  }
  if (grn.status !== 'ready') {
    return (
      <Card>
        <EmptyState
          title={t(grn.status === 'missing' ? 'grn.notFound' : 'grn.loadError')}
          description={grn.status === 'error' ? grn.message : t('grn.notFoundBody')}
        />
      </Card>
    );
  }
  if (session.role !== 'distributor' || grn.value.status !== 'sent') {
    return <Navigate to={`/grn/${id}`} replace />;
  }
  return <ReceiveForm key={id} grn={grn.value} />;
}

function ReceiveForm({ grn }: { grn: Grn }) {
  const navigate = useNavigate();
  const toast = useToast();
  const [entries, setEntries] = useState<ReceiptEntry[]>(() => defaultReceipt(grn.items));
  const [attempted, setAttempted] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [rejecting, setRejecting] = useState(false);
  const [busy, setBusy] = useState(false);

  const issues = useMemo(() => receiptIssues(grn.items, entries), [grn.items, entries]);
  const counted = useMemo(() => applyReceipt(grn.items, entries), [grn.items, entries]);
  const summary = useMemo(() => summariseDiscrepancy(counted), [counted]);
  const total = useMemo(() => receivedTotals(counted), [counted]);

  const update = (productId: string, change: Partial<ReceiptEntry>) =>
    setEntries((current) =>
      current.map((entry) => (entry.productId === productId ? { ...entry, ...change } : entry)),
    );

  const submit = () => {
    setAttempted(true);
    if (issues.size > 0) {
      toast.show(t('grn.receive.fixIssues'), { tone: 'error' });
      return;
    }
    setConfirm(true);
  };

  const approve = async () => {
    setBusy(true);
    try {
      const result = await approveGrn(grn.id, toReceiptPayload(grn.items, entries));
      toast.show(t(result.alreadyDone ? 'grn.receive.already' : 'grn.receive.done'), {
        tone: 'success',
      });
      navigate(`/grn/${grn.id}`);
    } catch (error) {
      toast.show(grnErrorMessage(error), { tone: 'error', durationMs: 8000 });
      setConfirm(false);
      setBusy(false);
    }
  };

  const reject = async (reason: string) => {
    try {
      await rejectGrn(grn.id, reason);
    } catch (error) {
      throw new Error(grnErrorMessage(error), { cause: error });
    }
    toast.show(t('grn.rejected'), { tone: 'success' });
    navigate(`/grn/${grn.id}`);
  };

  return (
    <>
      <PageHeader
        title={t('grn.receive.title', { number: grn.grnNo })}
        description={t('grn.receive.description')}
        actions={
          <Link
            to={`/grn/${grn.id}`}
            className="inline-flex h-10 items-center rounded-lg border border-neutral-300 bg-white px-4 text-sm font-medium text-neutral-900 hover:bg-neutral-50"
          >
            {t('common.back')}
          </Link>
        }
      />

      <div className="flex max-w-4xl flex-col gap-4">
        <Card
          title={t('grn.section.items')}
          actions={
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setEntries(defaultReceipt(grn.items))}
              disabled={busy}
            >
              {t('grn.receive.allInFull')}
            </Button>
          }
        >
          <ul className="divide-y divide-neutral-100">
            {grn.items.map((item) => {
              const entry = entries.find((candidate) => candidate.productId === item.productId);
              if (!entry) return null;
              const short = entry.qtyReceived < item.qtySent;
              const problems = attempted ? (issues.get(item.productId) ?? []) : [];
              const over = entry.qtyReceived > item.qtySent;
              return (
                <li
                  key={item.productId}
                  className={`grid items-start gap-3 py-4 md:grid-cols-[minmax(0,1fr)_12rem_17rem] ${
                    short ? '-mx-5 bg-amber-50 px-5' : ''
                  }`}
                >
                  <div className="min-w-0">
                    <p className="font-medium text-neutral-900">{item.name}</p>
                    <p className="text-sm text-neutral-500">{item.code}</p>
                  </div>
                  <div className="text-sm">
                    <p className="text-neutral-500">{t('grn.col.sent')}</p>
                    <p className="font-medium tabular-nums">
                      {formatQuantity(item.qtySent, item.packSize, item.baseUnit)}
                    </p>
                  </div>
                  <div className="flex flex-col gap-3">
                    <FormField
                      label={t('grn.col.received')}
                      error={over ? t('grn.receive.error.over') : undefined}
                    >
                      <QuantityInput
                        value={entry.qtyReceived}
                        onChange={(qtyReceived) => update(item.productId, { qtyReceived })}
                        packSize={item.packSize}
                        unit={item.baseUnit}
                      />
                    </FormField>
                    {short && !over && (
                      <>
                        <p className="text-sm font-medium text-red-600">
                          {t('grn.receive.short', {
                            qty: formatQuantity(
                              item.qtySent - entry.qtyReceived,
                              item.packSize,
                              item.baseUnit,
                            ),
                          })}
                        </p>
                        <FormField
                          label={t('grn.receive.reason')}
                          error={
                            problems.includes('reason') ? t('grn.receive.error.reason') : undefined
                          }
                          required
                        >
                          <Input
                            value={entry.reason}
                            maxLength={MAX_REASON_LENGTH}
                            onChange={(event) =>
                              update(item.productId, { reason: event.target.value })
                            }
                          />
                        </FormField>
                        <FormField
                          label={t('grn.receive.action')}
                          error={
                            problems.includes('action') ? t('grn.receive.error.action') : undefined
                          }
                          required
                        >
                          <Select
                            placeholder={t('grn.receive.actionPlaceholder')}
                            options={SHORTAGE_ACTIONS.map((action) => ({
                              value: action,
                              label: t(SHORTAGE_ACTION_KEYS[action]),
                            }))}
                            value={entry.shortageAction}
                            onChange={(event) =>
                              update(item.productId, {
                                shortageAction: event.target.value as ShortageAction | '',
                              })
                            }
                          />
                        </FormField>
                      </>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        </Card>

        <Card title={t('grn.section.summary')}>
          {summary.hasDiscrepancy ? (
            <p role="status" className="text-sm text-amber-800">
              {t('grn.receive.summaryShort', {
                lines: summary.shortLines,
                value: formatLkr(summary.valueShort),
              })}
            </p>
          ) : (
            <p role="status" className="text-sm text-green-700">
              {t('grn.receive.summaryFull')}
            </p>
          )}
          <p className="mt-2 text-sm text-neutral-500">
            {t('grn.receive.receivedValue', { value: formatLkr(total.value) })}
          </p>
        </Card>

        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="secondary" onClick={() => setRejecting(true)} disabled={busy}>
            {t('grn.action.reject')}
          </Button>
          <Button onClick={submit} loading={busy}>
            {t('grn.receive.confirm')}
          </Button>
        </div>
      </div>

      <ConfirmDialog
        open={confirm}
        title={t('grn.receive.confirmTitle')}
        message={t(summary.hasDiscrepancy ? 'grn.receive.confirmShort' : 'grn.receive.confirmFull')}
        confirmLabel={t('grn.receive.confirm')}
        loading={busy}
        onConfirm={() => void approve()}
        onCancel={() => setConfirm(false)}
      />
      <ReasonModal
        open={rejecting}
        title={t('grn.reject.title')}
        description={t('grn.reject.body')}
        label={t('grn.reject.reason')}
        confirmLabel={t('grn.reject.confirm')}
        required
        onClose={() => setRejecting(false)}
        onSubmit={reject}
      />
    </>
  );
}
