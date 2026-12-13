import { useMemo, useState, type ReactNode } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { useReadySession, type ReadySession } from '../../app/session-context';
import {
  cancelLoading,
  loadingErrorMessage,
  postLoading,
  readShortLines,
  type ShortLine,
} from '../../data/loadingApi';
import { deleteLoadingDraft } from '../../data/loadingWrite';
import { useLoading } from '../../data/useLoadings';
import { useProducts } from '../../data/useProducts';
import { useStockBalances } from '../../data/useStock';
import { formatDateTime, formatShortDate } from '../../lib/dates';
import { t } from '../../lib/i18n';
import {
  loadingActions,
  locationStock,
  type Loading,
} from '../../lib/loading';
import type { LoadingLayout, LoadingPrintInput } from '../../lib/loadingPrint';
import { formatLkr } from '../../lib/money';
import type { Product } from '../../lib/products';
import {
  Button,
  Card,
  ConfirmDialog,
  EmptyState,
  PageHeader,
  Select,
  Spinner,
  useToast,
} from '../../ui';
import { ReasonModal } from '../grn/ReasonModal';
import { LoadingItemsTable } from './LoadingItemsTable';
import { LoadingStatusBadge } from './LoadingStatusBadge';
import { ShortLinesNotice } from './ShortLinesNotice';
import { useLoadingNames, type LoadingNames } from './useLoadingNames';

const linkButton =
  'inline-flex h-10 items-center rounded-lg px-4 text-sm font-medium transition-colors';
const secondaryLink = `${linkButton} border border-neutral-300 bg-white text-neutral-900 hover:bg-neutral-50`;

export function LoadingDetailPage() {
  const { id = '' } = useParams();
  const session = useReadySession();
  const loading = useLoading(session.companyId, id);
  const names = useLoadingNames(session.role === 'distributor' ? session.distributorId : null);

  if (loading.status === 'loading' || names.loading) {
    return (
      <div className="flex justify-center py-24">
        <Spinner />
      </div>
    );
  }
  if (loading.status === 'error' || loading.status === 'missing') {
    return (
      <>
        <PageHeader title={t('loading.title')} />
        <Card>
          <EmptyState
            title={t(loading.status === 'missing' ? 'loading.notFound' : 'loading.loadError')}
            description={loading.status === 'error' ? loading.message : t('loading.notFoundBody')}
            action={
              <Link to="/loading" className={secondaryLink}>
                {t('loading.backToList')}
              </Link>
            }
          />
        </Card>
      </>
    );
  }
  return <LoadingDetail loading={loading.value} session={session} names={names} />;
}

type Dialog = 'post' | 'cancel' | 'discard' | null;

function LoadingDetail({
  loading,
  session,
  names,
}: {
  loading: Loading;
  session: ReadySession;
  names: LoadingNames;
}) {
  const toast = useToast();
  const navigate = useNavigate();
  const location = useLocation();
  const products = useProducts(session.companyId);
  const balances = useStockBalances(
    session.companyId,
    session.role === 'distributor' ? session.distributorId : null,
  );
  const actions = loadingActions(loading, session.role);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [busy, setBusy] = useState(false);
  const [layout, setLayout] = useState<LoadingLayout>('a4');
  const [served, setServed] = useState<ShortLine[]>(() => {
    const state: unknown = location.state;
    return typeof state === 'object' && state !== null && 'short' in state
      ? readShortLines((state as { short: unknown }).short)
      : [];
  });

  const productMap = useMemo<ReadonlyMap<string, Product>>(
    () => new Map(products.status === 'ready' ? products.rows.map((p) => [p.id, p]) : []),
    [products],
  );
  const vehicleName = names.vehicleNames.get(loading.vehicleId) ?? '';
  const repName = names.repNames.get(loading.repId) ?? '';
  const distributorName = names.distributors.get(loading.distributorId) ?? '';
  const company = names.company;

  const printInput = useMemo<LoadingPrintInput | null>(() => {
    if (!company || balances.status !== 'ready') return null;
    const onVehicle = locationStock(balances.rows, loading.vehicleId);
    const info = new Map(
      [...productMap].map(([id, product]) => [
        id,
        { code: product.code, packSize: product.packSize, baseUnit: product.baseUnit },
      ]),
    );
    return {
      loading,
      company: {
        name: company.name,
        legalName: company.settings.legalName,
        address: company.settings.address,
        phone: company.settings.phone,
        email: company.settings.email,
        vatRegNo: company.settings.vatRegNo,
      },
      distributorName,
      vehicleName,
      repName,
      products: info,
      vehicleStock: [...onVehicle]
        .filter(([, qty]) => qty > 0)
        .map(([productId, qty]) => ({
          productId,
          name: productMap.get(productId)?.name ?? productId,
          qty,
        }))
        .sort((a, b) => a.name.localeCompare(b.name)),
      stockAt: new Date(),
      footer: company.settings.receiptFooter,
    };
  }, [company, balances, loading, productMap, distributorName, vehicleName, repName]);

  const output = async (mode: 'print' | 'download') => {
    if (!printInput || !company) return;
    try {
      // jsPDF is large; it loads only when someone prints.
      const pdf = await import('../../lib/loadingPdf');
      const logo = await pdf.loadPdfLogo(company.settings.logoUrl);
      if (mode === 'print') pdf.printLoadingPdf(printInput, layout, logo);
      else pdf.downloadLoadingPdf(printInput, layout, logo);
    } catch {
      toast.show(t('loading.print.error'), { tone: 'error' });
    }
  };

  const runPost = async () => {
    setBusy(true);
    try {
      const result = await postLoading(loading.id);
      if (result.short.length > 0) setServed(result.short);
      else {
        setServed([]);
        toast.show(t('loading.posted', { number: result.loadingNo }), { tone: 'success' });
      }
    } catch (error) {
      toast.show(loadingErrorMessage(error), { tone: 'error', durationMs: 8000 });
    } finally {
      setBusy(false);
      setDialog(null);
    }
  };

  const runDiscard = async () => {
    setBusy(true);
    try {
      await deleteLoadingDraft(session.companyId, loading.id);
      toast.show(t('loading.discarded'), { tone: 'success' });
      navigate('/loading', { replace: true });
    } catch {
      toast.show(t('loading.discardError'), { tone: 'error' });
      setBusy(false);
      setDialog(null);
    }
  };

  const runCancel = async (reason: string) => {
    try {
      await cancelLoading(loading.id, reason);
    } catch (error) {
      throw new Error(loadingErrorMessage(error), { cause: error });
    }
    toast.show(t('loading.cancelled'), { tone: 'success' });
    setDialog(null);
  };

  const title = loading.loadingNo || t('loading.draftLabel');
  const mayDiscard = actions.canEdit;

  return (
    <>
      <PageHeader
        title={title}
        description={t('loading.detail.subtitle', {
          vehicle: vehicleName || '—',
          date: formatShortDate(loading.date),
        })}
        actions={
          <>
            <LoadingStatusBadge status={loading.status} />
            {actions.canEdit && (
              <Link to={`/loading/${loading.id}/edit`} className={secondaryLink}>
                {t('common.edit')}
              </Link>
            )}
            {mayDiscard && (
              <Button variant="secondary" onClick={() => setDialog('discard')}>
                {t('loading.action.discard')}
              </Button>
            )}
            {actions.canCancel && (
              <Button variant="secondary" onClick={() => setDialog('cancel')}>
                {t('loading.action.cancel')}
              </Button>
            )}
            {actions.canPost && (
              <Button onClick={() => setDialog('post')}>{t('loading.action.post')}</Button>
            )}
          </>
        }
      />

      <div className="flex max-w-4xl flex-col gap-4">
        <ShortLinesNotice lines={served} products={productMap} />
        {loading.status === 'cancelled' && (
          <div
            role="status"
            className="rounded-xl border border-amber-200 bg-amber-50 px-5 py-4 text-sm text-amber-900"
          >
            <p className="font-medium">{t('loading.detail.cancelledTitle')}</p>
            <p className="mt-1">{loading.cancelReason || t('loading.detail.noReason')}</p>
          </div>
        )}

        <Card title={t('loading.section.details')}>
          <dl className="grid gap-x-8 gap-y-4 text-sm sm:grid-cols-2">
            <Fact label={t('loading.field.date')} value={formatShortDate(loading.date)} />
            <Fact label={t('loading.field.vehicle')} value={vehicleName || '—'} />
            <Fact label={t('loading.field.rep')} value={repName || '—'} />
            <Fact label={t('loading.field.distributor')} value={distributorName || '—'} />
            <Fact
              label={t('loading.detail.posted')}
              value={loading.postedAt ? formatDateTime(loading.postedAt) : '—'}
            />
            <Fact label={t('loading.summary.value')} value={formatLkr(loading.totalValue)} />
            {loading.note !== '' && (
              <div className="sm:col-span-2">
                <Fact label={t('loading.field.note')} value={loading.note} />
              </div>
            )}
          </dl>
        </Card>

        <Card title={t('loading.section.items')} flush>
          <LoadingItemsTable loading={loading} products={productMap} />
        </Card>

        <Card title={t('loading.section.documents')}>
          <div className="flex flex-wrap items-end gap-2">
            <div className="w-56">
              <Select
                aria-label={t('loading.print.layout')}
                value={layout}
                onChange={(event) => setLayout(event.target.value === 'compact' ? 'compact' : 'a4')}
                options={[
                  { value: 'a4', label: t('loading.print.a4') },
                  { value: 'compact', label: t('loading.print.compact') },
                ]}
              />
            </div>
            <Button variant="secondary" disabled={!printInput} onClick={() => void output('print')}>
              {t('loading.print.print')}
            </Button>
            <Button
              variant="secondary"
              disabled={!printInput}
              onClick={() => void output('download')}
            >
              {t('loading.print.download')}
            </Button>
          </div>
          <p className="mt-3 text-sm text-neutral-500">{t('loading.print.stockNote')}</p>
        </Card>
      </div>

      <ConfirmDialog
        open={dialog === 'post'}
        title={t('loading.confirmPost.title')}
        message={t('loading.confirmPost.body', {
          count: loading.lines.length,
          vehicle: vehicleName,
        })}
        confirmLabel={t('loading.action.post')}
        loading={busy}
        onConfirm={() => void runPost()}
        onCancel={() => setDialog(null)}
      />
      <ConfirmDialog
        open={dialog === 'discard'}
        title={t('loading.discard.title')}
        message={t('loading.discard.body')}
        confirmLabel={t('loading.discard.confirm')}
        destructive
        loading={busy}
        onConfirm={() => void runDiscard()}
        onCancel={() => setDialog(null)}
      />
      <ReasonModal
        open={dialog === 'cancel'}
        title={t('loading.cancel.title')}
        description={t('loading.cancel.body')}
        label={t('loading.cancel.reason')}
        confirmLabel={t('loading.cancel.confirm')}
        required
        onClose={() => setDialog(null)}
        onSubmit={runCancel}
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
