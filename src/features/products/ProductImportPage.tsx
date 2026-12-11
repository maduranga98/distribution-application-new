import { useMemo, useRef, useState, type ChangeEvent } from 'react';
import { Link } from 'react-router-dom';
import { useReadySession } from '../../app/session-context';
import { PartialWriteError, type Progress } from '../../data/commitInChunks';
import { importProducts, StaleImportError } from '../../data/productsImport';
import { useCatalog, useProducts } from '../../data/useProducts';
import { t } from '../../lib/i18n';
import {
  committableRows,
  IMPORT_HEADERS,
  planImport,
  readImportMatrix,
  templateSheets,
  type ImportRow,
} from '../../lib/productImport';
import {
  buildWorkbook,
  downloadBytes,
  MAX_SPREADSHEET_BYTES,
  readFirstSheet,
  XLSX_MIME,
} from '../../lib/spreadsheet';
import { Button, Card, ConfirmDialog, EmptyState, PageHeader, Spinner } from '../../ui';
import { ImportPreview } from './ImportPreview';

type Loaded = { fileName: string; rows: ImportRow[] };
type Outcome =
  { kind: 'done'; created: number; updated: number } | { kind: 'error'; message: string };

export function ProductImportPage() {
  const session = useReadySession();
  const products = useProducts(session.companyId);
  const categories = useCatalog(session.companyId, 'categories');
  const brands = useCatalog(session.companyId, 'brands');
  const input = useRef<HTMLInputElement>(null);
  const [reading, setReading] = useState<string | null>(null);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [progress, setProgress] = useState<Progress | null>(null);
  const [committing, setCommitting] = useState(false);
  const [outcome, setOutcome] = useState<Outcome | null>(null);

  const ready =
    products.status === 'ready' && categories.status === 'ready' && brands.status === 'ready';
  const plan = useMemo(
    () =>
      loaded &&
      products.status === 'ready' &&
      categories.status === 'ready' &&
      brands.status === 'ready'
        ? planImport(loaded.rows, {
            products: products.rows,
            categories: categories.rows,
            brands: brands.rows,
          })
        : null,
    [loaded, products, categories, brands],
  );
  const todo = plan ? committableRows(plan).length : 0;

  const reset = () => {
    setLoaded(null);
    setFileError(null);
    setOutcome(null);
    setProgress(null);
  };

  const downloadTemplate = async () => {
    downloadBytes('products.xlsx', await buildWorkbook(templateSheets()), XLSX_MIME);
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
      const matrix = await readFirstSheet(await file.arrayBuffer());
      const result = readImportMatrix(matrix);
      if (!result.ok) {
        setFileError(
          result.reason === 'missingColumns'
            ? t('products.import.error.missingColumns', {
                columns: result.missing.map((field) => IMPORT_HEADERS[field]).join(', '),
              })
            : result.reason === 'tooManyRows'
              ? t('products.import.error.tooManyRows')
              : t('products.import.error.empty'),
        );
        return;
      }
      if (result.rows.length === 0) {
        setFileError(t('products.import.nothing'));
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
    if (!loaded || !plan) return;
    setConfirming(false);
    setCommitting(true);
    setOutcome(null);
    try {
      const result = await importProducts({
        companyId: session.companyId,
        actor: {
          uid: session.user.uid,
          email: session.user.email,
          displayName: session.user.displayName,
          role: session.role,
        },
        rows: loaded.rows,
        previewed: plan.rows,
        onProgress: setProgress,
      });
      setOutcome({ kind: 'done', ...result });
      setLoaded(null);
    } catch (caught) {
      setOutcome({
        kind: 'error',
        message:
          caught instanceof StaleImportError
            ? t('products.import.stale')
            : caught instanceof PartialWriteError
              ? t('products.import.partial', { done: caught.rowsDone, total: caught.rowsTotal })
              : t('products.error.save'),
      });
    } finally {
      setCommitting(false);
    }
  };

  const startCommit = () => {
    if (plan && plan.counts.update > 0) setConfirming(true);
    else void commit();
  };

  return (
    <>
      <Link
        to="/products"
        className="mb-4 inline-block text-sm text-neutral-600 hover:text-neutral-900"
      >
        ← {t('products.import.back')}
      </Link>
      <PageHeader
        title={t('products.import.title')}
        description={t('products.import.description')}
      />

      <div className="flex max-w-5xl flex-col gap-6">
        <Card title={t('products.import.step1')}>
          <div className="flex flex-wrap items-center justify-between gap-4">
            <p className="max-w-xl text-sm text-neutral-600">{t('products.import.step1Body')}</p>
            <Button variant="secondary" onClick={() => void downloadTemplate()}>
              {t('products.import.download')}
            </Button>
          </div>
        </Card>

        <Card title={t('products.import.step2')}>
          <div className="flex flex-wrap items-center justify-between gap-4">
            <p className="max-w-xl text-sm text-neutral-600">{t('products.import.step2Body')}</p>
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
        </Card>

        {outcome?.kind === 'done' && (
          <Card>
            <EmptyState
              title={t('products.import.done', {
                created: outcome.created,
                updated: outcome.updated,
              })}
              action={
                <Button variant="secondary" onClick={reset}>
                  {t('products.import.again')}
                </Button>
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
          <section className="flex flex-col gap-4" aria-labelledby="import-preview">
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div>
                <h2 id="import-preview" className="text-sm font-semibold text-neutral-900">
                  {t('products.import.preview')} · {loaded.fileName}
                </h2>
                <p className="mt-1 text-sm text-neutral-600">
                  {t('products.import.summary', plan.counts)}
                </p>
                {(plan.newCategories.length > 0 || plan.newBrands.length > 0) && (
                  <p className="mt-1 text-sm text-neutral-600">
                    {t('products.import.newLists', {
                      categories: plan.newCategories.length,
                      brands: plan.newBrands.length,
                    })}
                  </p>
                )}
                {plan.counts.error > 0 && (
                  <p className="mt-1 text-sm text-amber-700">{t('products.import.skipNote')}</p>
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
                <Button onClick={startCommit} disabled={todo === 0 || !ready} loading={committing}>
                  {t('products.import.commit', { count: todo })}
                </Button>
              </div>
            </div>
            <ImportPreview plan={plan} />
          </section>
        )}
      </div>

      <ConfirmDialog
        open={confirming}
        title={t('products.import.confirmTitle')}
        message={t('products.import.confirmBody', { count: plan?.counts.update ?? 0 })}
        confirmLabel={t('products.import.commit', { count: todo })}
        onConfirm={() => void commit()}
        onCancel={() => setConfirming(false)}
      />
    </>
  );
}
