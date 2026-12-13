import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useReadySession } from '../../app/session-context';
import { useCan } from '../../app/useCan';
import { loadingErrorMessage, postLoading, readShortLines, shortLineText, type ShortLine } from '../../data/loadingApi';
import { createLoadingDrafts } from '../../data/loadingWrite';
import { useAttendanceOn, useClosingsOn, useLoadings, useSoldOn } from '../../data/useLoadings';
import { useProducts } from '../../data/useProducts';
import { formatLkr } from '../../lib/money';
import { todayColombo } from '../../lib/dates';
import { t } from '../../lib/i18n';
import {
  BOARD_STATUS_KEYS,
  boardTotals,
  buildBoard,
  buildLines,
  capLines,
  loadAllCandidates,
  type BoardCard,
  type BoardStatus,
  type BoardVehicle,
  type Loading,
} from '../../lib/loading';
import { Badge, Button, Card, ConfirmDialog, EmptyState, Modal, Skeleton, StatCard, useToast } from '../../ui';
import { useLoadingNames } from './useLoadingNames';

const TONES: Record<BoardStatus, 'neutral' | 'accent' | 'success' | 'warning'> = {
  notLoaded: 'neutral',
  loaded: 'accent',
  out: 'warning',
  closed: 'success',
};

type Dialog = 'loadAll' | 'postAll' | null;

type PostOutcome = {
  loading: Loading;
  /** The number it was posted under, or '' when it was not. */
  loadingNo: string;
  short: ShortLine[];
  error: string;
};

type Props = {
  /** The distributor's own id; null for owner and manager, who see every vehicle. */
  distributorId: string | null;
};

/**
 * Today's vehicles as cards: the vehicle, its rep, attendance today, and
 * whether it is not loaded, loaded, out or closed, with the value loaded.
 * 'Load all' makes drafts for the vehicles that were loaded yesterday; 'Post
 * all' posts today's drafts one by one and reports each.
 */
export function LoadingBoard({ distributorId }: Props) {
  const session = useReadySession();
  const toast = useToast();
  const canLoad = useCan('loading.write');
  const canPost = useCan('loading.post');
  const today = todayColombo();
  const names = useLoadingNames(distributorId);
  const loadings = useLoadings(session.companyId, distributorId);
  const products = useProducts(session.companyId);
  const attendance = useAttendanceOn(session.companyId, distributorId, today);
  const closings = useClosingsOn(session.companyId, distributorId, today);
  const sold = useSoldOn(session.companyId, distributorId, today);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [busy, setBusy] = useState(false);
  const [outcomes, setOutcomes] = useState<PostOutcome[] | null>(null);

  const rows = useMemo(() => (loadings.status === 'ready' ? loadings.rows : []), [loadings]);
  const productMap = useMemo(
    () =>
      new Map(
        products.status === 'ready'
          ? products.rows.filter((product) => product.active).map((product) => [product.id, product])
          : [],
      ),
    [products],
  );
  const vehicles = useMemo<BoardVehicle[]>(
    () =>
      names.vehicles.map((vehicle) => ({
        id: vehicle.id,
        registrationNo: vehicle.registrationNo,
        distributorId: vehicle.distributorId,
        repId: vehicle.repId,
        active: vehicle.active,
      })),
    [names.vehicles],
  );

  const attendanceTracked =
    names.company?.settings.attendanceRequired === true ||
    (attendance.status === 'ready' && attendance.rows.length > 0);
  const cards = useMemo(
    () =>
      buildBoard({
        vehicles,
        loadings: rows,
        today,
        soldVehicleIds: new Set(sold.status === 'ready' ? sold.rows : []),
        closedRepIds: new Set(closings.status === 'ready' ? closings.rows : []),
        presentRepIds:
          attendance.status === 'ready' && attendanceTracked ? new Set(attendance.rows) : null,
      }),
    [vehicles, rows, today, sold, closings, attendance, attendanceTracked],
  );
  const totals = useMemo(() => boardTotals(cards), [cards]);
  const candidates = useMemo(() => loadAllCandidates(vehicles, rows, today), [vehicles, rows, today]);
  const drafts = useMemo(
    () => rows.filter((row) => row.status === 'draft' && row.date === today),
    [rows, today],
  );

  const loadingState = loadings.status === 'loading' || names.loading;
  const failure = loadings.status === 'error' ? loadings.message : names.error;

  const runLoadAll = async () => {
    setBusy(true);
    try {
      const inputs = candidates.flatMap(({ vehicle, source }) => {
        const lines = buildLines(
          capLines(source.lines.map((line) => ({ productId: line.productId, qty: line.qty }))),
          productMap,
        );
        if (lines.length === 0 || vehicle.distributorId === null) return [];
        return [
          {
            distributorId: vehicle.distributorId,
            date: today,
            vehicleId: vehicle.id,
            repId: vehicle.repId ?? '',
            lines,
            note: '',
          },
        ];
      });
      const ids = await createLoadingDrafts({
        companyId: session.companyId,
        actor: {
          uid: session.user.uid,
          email: session.user.email,
          displayName: session.user.displayName,
          role: session.role,
        },
        drafts: inputs,
      });
      toast.show(t('loading.board.draftsCreated', { count: ids.length }), { tone: 'success' });
    } catch {
      toast.show(t('loading.board.draftsError'), { tone: 'error' });
    } finally {
      setBusy(false);
      setDialog(null);
    }
  };

  const runPostAll = async () => {
    setBusy(true);
    const done: PostOutcome[] = [];
    for (const draft of drafts) {
      try {
        const result = await postLoading(draft.id);
        done.push({
          loading: draft,
          loadingNo: result.status === 'posted' ? result.loadingNo : '',
          short: readShortLines(result.short),
          error: '',
        });
      } catch (error) {
        done.push({ loading: draft, loadingNo: '', short: [], error: loadingErrorMessage(error) });
      }
    }
    setBusy(false);
    setDialog(null);
    setOutcomes(done);
    const posted = done.filter((outcome) => outcome.loadingNo !== '').length;
    toast.show(t('loading.board.postedCount', { posted, total: done.length }), {
      tone: posted === done.length ? 'success' : 'error',
    });
  };

  return (
    <section aria-label={t('loading.board.title')} className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-neutral-900">{t('loading.board.title')}</h2>
          <p className="text-sm text-neutral-500">{t('loading.board.subtitle')}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {canLoad && (
            <Button
              variant="secondary"
              disabled={candidates.length === 0 || busy}
              onClick={() => setDialog('loadAll')}
            >
              {t('loading.board.loadAll', { count: candidates.length })}
            </Button>
          )}
          {canPost && (
            <Button disabled={drafts.length === 0 || busy} onClick={() => setDialog('postAll')}>
              {t('loading.board.postAll', { count: drafts.length })}
            </Button>
          )}
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <StatCard label={t('loading.board.vehicles')} value={totals.vehicles} loading={loadingState} />
        <StatCard label={t('loading.board.loaded')} value={totals.loaded} loading={loadingState} />
        <StatCard
          label={t('loading.board.value')}
          value={formatLkr(totals.value)}
          loading={loadingState}
        />
      </div>

      {failure ? (
        <p role="alert" className="text-sm text-red-600">
          {failure}
        </p>
      ) : loadingState ? (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4" aria-busy="true">
          {[0, 1, 2, 3].map((key) => (
            <Skeleton key={key} className="h-28 rounded-xl" />
          ))}
        </div>
      ) : cards.length === 0 ? (
        <Card>
          <EmptyState
            title={t('loading.board.empty.title')}
            description={t('loading.board.empty.body')}
          />
        </Card>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {cards.map((card) => (
            <li key={card.vehicleId}>
              <VehicleCard card={card} repName={names.repNames.get(card.repId) ?? ''} canLoad={canLoad} />
            </li>
          ))}
        </ul>
      )}

      <ConfirmDialog
        open={dialog === 'loadAll'}
        title={t('loading.board.loadAllTitle')}
        message={t('loading.board.loadAllBody', { count: candidates.length })}
        confirmLabel={t('loading.board.loadAllConfirm')}
        loading={busy}
        onConfirm={() => void runLoadAll()}
        onCancel={() => setDialog(null)}
      />
      <ConfirmDialog
        open={dialog === 'postAll'}
        title={t('loading.board.postAllTitle')}
        message={t('loading.board.postAllBody', { count: drafts.length })}
        confirmLabel={t('loading.action.post')}
        loading={busy}
        onConfirm={() => void runPostAll()}
        onCancel={() => setDialog(null)}
      />
      <Modal
        open={outcomes !== null}
        onClose={() => setOutcomes(null)}
        title={t('loading.board.resultsTitle')}
        size="lg"
        footer={<Button onClick={() => setOutcomes(null)}>{t('common.close')}</Button>}
      >
        <ul className="divide-y divide-neutral-100 text-sm">
          {(outcomes ?? []).map((outcome) => (
            <li key={outcome.loading.id} className="py-3">
              <p className="font-medium text-neutral-900">
                {names.vehicleNames.get(outcome.loading.vehicleId) ?? outcome.loading.vehicleId}
                {' · '}
                {outcome.loadingNo !== '' ? outcome.loadingNo : t('loading.draftLabel')}
              </p>
              {outcome.loadingNo !== '' ? (
                <p className="text-neutral-500">{t('loading.board.resultPosted')}</p>
              ) : outcome.error !== '' ? (
                <p className="text-red-600">{outcome.error}</p>
              ) : (
                <ul className="list-disc pl-5 text-red-600">
                  {outcome.short.map((line) => {
                    const product = productMap.get(line.productId);
                    return (
                      <li key={line.productId}>
                        {shortLineText(line, product?.packSize ?? 1, product?.baseUnit ?? 'pcs')}
                      </li>
                    );
                  })}
                </ul>
              )}
            </li>
          ))}
        </ul>
      </Modal>
    </section>
  );
}

function VehicleCard({
  card,
  repName,
  canLoad,
}: {
  card: BoardCard;
  repName: string;
  canLoad: boolean;
}) {
  const target = card.loadingId ?? card.draftId;
  const link = target !== null ? `/loading/${target}` : canLoad ? `/loading/new?vehicle=${card.vehicleId}` : null;
  const body = (
    <>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="truncate font-medium text-neutral-900">{card.registrationNo}</p>
          <p className="truncate text-sm text-neutral-500">{repName || t('loading.board.noRep')}</p>
        </div>
        <Badge tone={TONES[card.status]}>{t(BOARD_STATUS_KEYS[card.status])}</Badge>
      </div>
      <div className="mt-4 flex items-end justify-between gap-2 text-sm">
        <div>
          {card.present !== null && (
            <p className={card.present ? 'text-neutral-600' : 'text-amber-700'}>
              {t(card.present ? 'loading.board.present' : 'loading.board.absent')}
            </p>
          )}
          <p className="text-neutral-500">
            {card.loadingNo !== ''
              ? card.loadingNo
              : card.draftId !== null
                ? t('loading.board.draftWaiting')
                : canLoad
                  ? t('loading.board.loadNow')
                  : '—'}
          </p>
        </div>
        <p className="font-semibold tabular-nums">{formatLkr(card.value)}</p>
      </div>
    </>
  );
  const className = 'block rounded-xl border border-neutral-200 bg-white p-4';
  return link ? (
    <Link to={link} className={`${className} transition-colors hover:border-neutral-300 hover:bg-neutral-50`}>
      {body}
    </Link>
  ) : (
    <div className={className}>{body}</div>
  );
}
