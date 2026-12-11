import { useCallback, useMemo, useRef, useState, type ChangeEvent } from 'react';
import { Link } from 'react-router-dom';
import { fetchCustomers, fetchOpenings } from '../../data/customersRead';
import {
  importCustomers,
  PartialWriteError,
  StaleImportError,
  type Progress,
} from '../../data/customersWrite';
import { NO_FILTERS } from '../../data/useCustomersPage';
import {
  committableRows,
  IMPORT_HEADERS,
  planImport,
  readImportMatrix,
  templateSheets,
  type ImportContext,
  type ImportRow,
} from '../../lib/customerImport';
import type { Customer } from '../../lib/customers';
import { t } from '../../lib/i18n';
import {
  buildWorkbook,
  downloadBytes,
  MAX_SPREADSHEET_BYTES,
  readFirstSheet,
  XLSX_MIME,
} from '../../lib/spreadsheet';
import { Button, Card, ConfirmDialog, EmptyState, PageHeader, Spinner } from '../../ui';
import { ImportPreview } from './ImportPreview';
import { useCustomerContext } from './useCustomerContext';
import { useCustomerLookups, type CustomerLookups } from './useCustomerLookups';

type Loaded = {
  fileName: string;
  rows: ImportRow[];
  existing: Customer[];
  openings: ReadonlyMap<string, number>;
};
type Outcome =
  | { kind: 'done'; created: number; updated: number; openings: number }
  | { kind: 'error'; message: string };

/** The lookups an import resolves codes against, limited to one distributor. */
function importLookups(lookups: CustomerLookups, distributorId: string) {
  return {
    routes: lookups.routes.filter((route) => route.distributorId === distributorId),
    reps: lookups.reps.filter((rep) => rep.distributorId === distributorId),
    priceLists: lookups.priceLists,
  };
}

export function CustomerImportPage() {
  const context = useCustomerContext();
  const lookups = useCustomerLookups(context.companyId, context.scope);
  const input = useRef<HTMLInputElement>(null);
  const [reading, setReading] = useState<string | null>(null);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [progress, setProgress] = useState<Progress | null>(null);
  const [committing, setCommitting] = useState(false);
  const [outcome, setOutcome] = useState<Outcome | null>(null);

  const distributorId = context.creatorId;
  const scoped = useMemo(
    () => (distributorId ? importLookups(lookups, distributorId) : null),
    [lookups, distributorId],
  );

  const buildContext = useCallback(
    (existing: readonly Customer[], openings: ReadonlyMap<string, number>): ImportContext | null =>
      distributorId && scoped
        ? {
            distributorId,
            defaults: { creditDays: context.defaultCreditDays },
            routes: scoped.routes,
            reps: scoped.reps,
            priceLists: scoped.priceLists,
            existing,
            openings,
          }
        : null,
    [distributorId, scoped, context.defaultCreditDays],
  );

  const plan = useMemo(() => {
    if (!loaded) return null;
    const importContext = buildContext(loaded.existing, loaded.openings);
    return importContext ? planImport(loaded.rows, importContext) : null;
  }, [loaded, buildContext]);
  const todo = plan ? committableRows(plan).length : 0;

  if (!context.access.write || !distributorId || !scoped) {
    return <EmptyState title={t('page.forbidden.title')} description={t('page.forbidden.body')} />;
  }

  const readFresh = async () => {
    const scope = { kind: 'distributor' as const, distributorId };
    const [existing, openings] = await Promise.all([
      fetchCustomers(context.companyId, scope, NO_FILTERS),
      fetchOpenings(context.companyId, scope),
    ]);
    return { existing, openings };
  };

  const reset = () => {
    setLoaded(null);
    setFileError(null);
    setOutcome(null);
    setProgress(null);
  };

  const downloadTemplate = async () => {
    downloadBytes(
      'customers.xlsx',
      await buildWorkbook(
        templateSheets({
          routes: scoped.routes.filter((route) => route.active),
          reps: scoped.reps,
          priceLists: scoped.priceLists,
        }),
      ),
      XLSX_MIME,
    );
  };

  const onFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    reset();
    if (!/\.xlsx$/i.test(file.name)) {
      setFileError(t('customers.import.error.wrongType'));
      return;
    }
    if (file.size > MAX_SPREADSHEET_BYTES) {
      setFileError(t('customers.import.error.tooLarge'));
      return;
    }
    setReading(file.name);
    try {
      const result = readImportMatrix(await readFirstSheet(await file.arrayBuffer()));
      if (!result.ok) {
        setFileError(
          result.reason === 'missingColumns'
            ? t('customers.import.error.missingColumns', {
                columns: result.missing.map((field) => IMPORT_HEADERS[field]).join(', '),
              })
            : result.reason === 'tooManyRows'
              ? t('customers.import.error.tooManyRows')
              : t('customers.import.error.empty'),
        );
        return;
      }
      if (result.rows.length === 0) {
        setFileError(t('customers.import.nothing'));
        return;
      }
      const fresh = await readFresh();
      setLoaded({ fileName: file.name, rows: result.rows, ...fresh });
    } catch {
      setFileError(t('customers.import.error.unreadable'));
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
      const result = await importCustomers({
        companyId: context.companyId,
        actor: context.actor,
        distributorId,
        rows: loaded.rows,
        previewed: plan.rows,
        loadContext: async () => {
          const fresh = await readFresh();
          const importContext = buildContext(fresh.existing, fresh.openings);
          if (!importContext) throw new Error('Import context unavailable');
          return importContext;
        },
        onProgress: setProgress,
      });
      setOutcome({ kind: 'done', ...result });
      setLoaded(null);
    } catch (caught) {
      setOutcome({
        kind: 'error',
        message:
          caught instanceof StaleImportError
            ? t('customers.import.stale')
            : caught instanceof PartialWriteError
              ? t('customers.import.partial', { done: caught.rowsDone, total: caught.rowsTotal })
              : t('customers.error.save'),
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
        to="/customers"
        className="mb-4 inline-block text-sm text-neutral-600 hover:text-neutral-900"
      >
        ← {t('customers.import.back')}
      </Link>
      <PageHeader
        title={t('customers.import.title')}
        description={t('customers.import.description')}
      />

      <div className="flex max-w-5xl flex-col gap-6">
        <Card title={t('customers.import.step1')}>
          <div className="flex flex-wrap items-center justify-between gap-4">
            <p className="max-w-xl text-sm text-neutral-600">{t('customers.import.step1Body')}</p>
            <Button
              variant="secondary"
              disabled={lookups.loading}
              onClick={() => void downloadTemplate()}
            >
              {t('customers.import.download')}
            </Button>
          </div>
        </Card>

        <Card title={t('customers.import.step2')}>
          <div className="flex flex-wrap items-center justify-between gap-4">
            <p className="max-w-xl text-sm text-neutral-600">{t('customers.import.step2Body')}</p>
            <input
              ref={input}
              type="file"
              accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
              onChange={(event) => void onFile(event)}
              className="sr-only"
              tabIndex={-1}
              aria-label={t('customers.import.choose')}
            />
            <Button
              variant="secondary"
              disabled={reading !== null || committing || lookups.loading}
              onClick={() => input.current?.click()}
            >
              {loaded ? t('customers.import.chooseAnother') : t('customers.import.choose')}
            </Button>
          </div>
          {reading && (
            <p className="mt-4 flex items-center gap-2 text-sm text-neutral-600" role="status">
              <Spinner size="sm" />
              {t('customers.import.reading', { name: reading })}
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
              title={t('customers.import.done', {
                created: outcome.created,
                updated: outcome.updated,
              })}
              description={
                outcome.openings > 0
                  ? t('customers.import.doneOpenings', { count: outcome.openings })
                  : undefined
              }
              action={
                <Button variant="secondary" onClick={reset}>
                  {t('customers.import.again')}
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
                  {t('customers.import.preview')} · {loaded.fileName}
                </h2>
                <p className="mt-1 text-sm text-neutral-600">
                  {t('customers.import.summary', plan.counts)}
                </p>
                {plan.counts.error > 0 && (
                  <p className="mt-1 text-sm text-amber-700">{t('customers.import.skipNote')}</p>
                )}
              </div>
              <div className="flex items-center gap-3">
                {committing && progress && (
                  <span className="flex items-center gap-2 text-sm text-neutral-600" role="status">
                    <Spinner size="sm" />
                    {t('customers.import.progress', {
                      batch: progress.batch,
                      batches: progress.batches,
                    })}
                  </span>
                )}
                <Button onClick={startCommit} disabled={todo === 0} loading={committing}>
                  {t('customers.import.commit', { count: todo })}
                </Button>
              </div>
            </div>
            <ImportPreview plan={plan} />
          </section>
        )}
      </div>

      <ConfirmDialog
        open={confirming}
        title={t('customers.import.confirmTitle')}
        message={t('customers.import.confirmBody', { count: plan?.counts.update ?? 0 })}
        confirmLabel={t('customers.import.commit', { count: todo })}
        onConfirm={() => void commit()}
        onCancel={() => setConfirming(false)}
      />
    </>
  );
}
