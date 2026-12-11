import { useMemo, useRef, useState, type ChangeEvent } from 'react';
import { Link } from 'react-router-dom';
import { useReadySession } from '../../app/session-context';
import { PartialWriteError, type Progress } from '../../data/commitInChunks';
import { postOpeningStock } from '../../data/stockWrite';
import { useProducts } from '../../data/useProducts';
import { useOpeningMovements } from '../../data/useStock';
import { useStoreList } from '../../data/useStores';
import { t } from '../../lib/i18n';
import {
  OPENING_HEADERS,
  committableOpening,
  openedKey,
  openingTemplateSheets,
  planOpening,
  readOpeningMatrix,
  type OpeningRow,
} from '../../lib/openingImport';
import {
  buildWorkbook,
  downloadBytes,
  MAX_SPREADSHEET_BYTES,
  readFirstSheet,
  XLSX_MIME,
} from '../../lib/spreadsheet';
import {
  Button,
  Card,
  ConfirmDialog,
  EmptyState,
  FormField,
  Input,
  PageHeader,
  Spinner,
} from '../../ui';
import { OpeningPreview } from './OpeningPreview';

type Loaded = { fileName: string; rows: OpeningRow[] };
type Outcome = { kind: 'done'; count: number } | { kind: 'error'; message: string };

export function OpeningImportPage() {
  const session = useReadySession();
  const stores = useStoreList(session.companyId);
  const products = useProducts(session.companyId);
  const opened = useOpeningMovements(session.companyId);
  const input = useRef<HTMLInputElement>(null);
  const [reading, setReading] = useState<string | null>(null);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [reason, setReason] = useState(t('stock.opening.defaultReason'));
  const [reasonError, setReasonError] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [progress, setProgress] = useState<Progress | null>(null);
  const [committing, setCommitting] = useState(false);
  const [outcome, setOutcome] = useState<Outcome | null>(null);

  const ready =
    stores.status === 'ready' && products.status === 'ready' && opened.status === 'ready';
  const plan = useMemo(
    () =>
      loaded &&
      stores.status === 'ready' &&
      products.status === 'ready' &&
      opened.status === 'ready'
        ? planOpening(loaded.rows, {
            stores: stores.rows,
            products: products.rows,
            alreadyOpened: new Set(
              opened.rows
                .filter((movement) => movement.toLocation !== null)
                .map((movement) => openedKey(movement.toLocation ?? '', movement.productId)),
            ),
          })
        : null,
    [loaded, stores, products, opened],
  );
  const todo = plan ? committableOpening(plan) : [];

  const reset = () => {
    setLoaded(null);
    setFileError(null);
    setOutcome(null);
    setProgress(null);
  };

  const downloadTemplate = async () => {
    downloadBytes('opening.xlsx', await buildWorkbook(openingTemplateSheets()), XLSX_MIME);
  };

  const onFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    reset();
    if (!/\.xlsx$/i.test(file.name)) {
      setFileError(t('products.import.error.wrongType'));
      return;
    }
    if (file.size > MAX_SPREADSHEET_BYTES) {
      setFileError(t('products.import.error.tooLarge'));
      return;
    }
    setReading(file.name);
    try {
      const result = readOpeningMatrix(await readFirstSheet(await file.arrayBuffer()));
      if (!result.ok) {
        setFileError(
          result.reason === 'missingColumns'
            ? t('products.import.error.missingColumns', {
                columns: result.missing.map((field) => OPENING_HEADERS[field]).join(', '),
              })
            : result.reason === 'tooManyRows'
              ? t('products.import.error.tooManyRows')
              : t('products.import.error.empty'),
        );
        return;
      }
      if (result.rows.length === 0) {
        setFileError(t('stock.opening.nothing'));
        return;
      }
      setLoaded({ fileName: file.name, rows: result.rows });
    } catch {
      setFileError(t('products.import.error.unreadable'));
    } finally {
      setReading(null);
    }
  };

  const commit = async () => {
    if (!plan) return;
    setConfirming(false);
    setCommitting(true);
    setOutcome(null);
    try {
      const result = await postOpeningStock({
        companyId: session.companyId,
        actor: {
          uid: session.user.uid,
          email: session.user.email,
          displayName: session.user.displayName,
          role: session.role,
        },
        lines: todo.flatMap((row) =>
          row.storeId && row.productId
            ? [{ storeId: row.storeId, productId: row.productId, qty: row.qty }]
            : [],
        ),
        reason,
        onProgress: setProgress,
      });
      setOutcome({ kind: 'done', count: result.count });
      setLoaded(null);
    } catch (caught) {
      setOutcome({
        kind: 'error',
        message:
          caught instanceof PartialWriteError
            ? t('stock.opening.partial', { done: caught.rowsDone, total: caught.rowsTotal })
            : t('stock.opening.saveError'),
      });
    } finally {
      setCommitting(false);
    }
  };

  const startCommit = () => {
    if (reason.trim() === '') {
      setReasonError(true);
      return;
    }
    setReasonError(false);
    setConfirming(true);
  };

  return (
    <>
      <Link
        to="/stock"
        className="mb-4 inline-block text-sm text-neutral-600 hover:text-neutral-900"
      >
        ← {t('stock.opening.back')}
      </Link>
      <PageHeader title={t('stock.opening.title')} description={t('stock.opening.description')} />

      <div className="flex max-w-5xl flex-col gap-6">
        <Card title={t('stock.opening.step1')}>
          <div className="flex flex-wrap items-center justify-between gap-4">
            <p className="max-w-xl text-sm text-neutral-600">{t('stock.opening.step1Body')}</p>
            <Button variant="secondary" onClick={() => void downloadTemplate()}>
              {t('products.import.download')}
            </Button>
          </div>
        </Card>

        <Card title={t('stock.opening.step2')}>
          <div className="flex flex-col gap-5">
            <FormField
              label={t('stock.opening.reason')}
              hint={t('stock.opening.reasonHint')}
              error={reasonError ? t('stock.error.reason') : undefined}
              required
            >
              <Input
                value={reason}
                maxLength={300}
                onChange={(event) => setReason(event.target.value)}
              />
            </FormField>
            <div className="flex flex-wrap items-center justify-between gap-4">
              <p className="max-w-xl text-sm text-neutral-600">{t('stock.opening.step2Body')}</p>
              <input
                ref={input}
                type="file"
                accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                onChange={(event) => void onFile(event)}
                className="sr-only"
                tabIndex={-1}
                aria-label={t('products.import.choose')}
              />
              <Button
                variant="secondary"
                disabled={reading !== null || committing || !ready}
                onClick={() => input.current?.click()}
              >
                {loaded ? t('products.import.chooseAnother') : t('products.import.choose')}
              </Button>
            </div>
          </div>
          {reading && (
            <p className="mt-4 flex items-center gap-2 text-sm text-neutral-600">
              <Spinner size="sm" />
              {t('products.import.reading', { name: reading })}
            </p>
          )}
          {fileError && (
            <p role="alert" className="mt-4 text-sm text-red-600">
              {fileError}
            </p>
          )}
          {!ready &&
            (stores.status === 'error' ||
              products.status === 'error' ||
              opened.status === 'error') && (
              <p role="alert" className="mt-4 text-sm text-red-600">
                {t('stock.opening.loadError')}
              </p>
            )}
        </Card>

        {outcome?.kind === 'done' && (
          <Card>
            <EmptyState
              title={t('stock.opening.done', { count: outcome.count })}
              description={t('stock.opening.doneBody')}
              action={
                <div className="flex gap-2">
                  <Link
                    to="/stock"
                    className="inline-flex h-10 items-center rounded-lg bg-accent-600 px-4 text-sm font-medium text-white hover:bg-accent-700"
                  >
                    {t('stock.opening.viewStock')}
                  </Link>
                  <Button variant="secondary" onClick={reset}>
                    {t('products.import.again')}
                  </Button>
                </div>
              }
            />
          </Card>
        )}
        {outcome?.kind === 'error' && (
          <p role="alert" className="text-sm text-red-600">
            {outcome.message}
          </p>
        )}

        {loaded && plan && (
          <section className="flex flex-col gap-4" aria-labelledby="opening-preview">
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div>
                <h2 id="opening-preview" className="text-sm font-semibold text-neutral-900">
                  {t('products.import.preview')} · {loaded.fileName}
                </h2>
                <p className="mt-1 text-sm text-neutral-600">
                  {t('stock.opening.summary', {
                    valid: plan.valid,
                    errors: plan.errors,
                    units: plan.totalQty,
                  })}
                </p>
                {plan.errors > 0 && (
                  <p className="mt-1 text-sm text-amber-700">{t('stock.opening.skipNote')}</p>
                )}
              </div>
              <div className="flex items-center gap-3">
                {committing && progress && (
                  <span className="flex items-center gap-2 text-sm text-neutral-600" role="status">
                    <Spinner size="sm" />
                    {t('products.import.progress', {
                      batch: progress.batch,
                      batches: progress.batches,
                    })}
                  </span>
                )}
                <Button
                  onClick={startCommit}
                  disabled={todo.length === 0 || committing}
                  loading={committing}
                >
                  {t('stock.opening.commit', { count: todo.length })}
                </Button>
              </div>
            </div>
            <OpeningPreview plan={plan} />
          </section>
        )}
      </div>

      <ConfirmDialog
        open={confirming}
        title={t('stock.opening.confirmTitle', { count: todo.length })}
        message={t('stock.opening.confirmBody')}
        confirmLabel={t('stock.opening.commit', { count: todo.length })}
        onConfirm={() => void commit()}
        onCancel={() => setConfirming(false)}
      />
    </>
  );
}
